import assert from "node:assert";
import test from "node:test";

process.env.NODE_ENV = "test";

import { createInitialState, syncBlocks } from "acp-kernel";
import type { CompressionBlock, CompressionState, CoreMessage } from "acp-kernel";

// #8362/#8365 id-churn guard: a host upgrade/rebase re-mints every historical
// message id (DSH 0.1.219: h_ content hashes -> uuids). A block stored under
// the legacy namespace then misses the membership check while the wire carries
// no h_ id at all. That is a whole id-space generation change, NOT this block's
// substrate being destroyed — deactivating on it strands the session unfolded
// forever. The guard keeps the block active; a genuine truncation (same id
// namespace, covered ids gone) must still deactivate via the legacy path.

function block(covered: string[]): CompressionBlock {
    return {
        blockId: "b1",
        runId: "r1",
        tier: "t1",
        summary: "folded summary",
        directMessageIds: covered,
        effectiveMessageIds: covered,
        directBlockIds: [],
        compressedTokens: 1000,
        createdAt: 1,
        survivedCount: 1,
        generation: 0,
        active: true,
    } as unknown as CompressionBlock;
}

function stateWith(b: CompressionBlock): CompressionState {
    const state = createInitialState();
    state.blocks = [b];
    return state;
}

function wire(ids: string[]): CoreMessage[] {
    return ids.map((id) => ({ id, contentType: "text", content: `content ${id}` }) as unknown as CoreMessage);
}

test("#8362: legacy h_ block survives a uuid id-space change", () => {
    const b = block(["h_aaa", "h_bbb"]);
    const result = syncBlocks(wire(["u-1", "u-2", "u-3"]), stateWith(b));
    assert.equal(result.state.blocks[0].active, true, "id-space churn must not deactivate the block");
    assert.deepEqual(result.deactivated, []);
});

test("#8362: a real truncation in the same id namespace still deactivates", () => {
    const b = block(["h_aaa", "h_bbb"]);
    const result = syncBlocks(wire(["h_zzz", "h_yyy"]), stateWith(b));
    assert.equal(result.state.blocks[0].active, false, "covered h_ ids gone, surviving ids still h_ — truncation");
    assert.deepEqual(result.deactivated, ["b1"]);
});

test("#8362: covered block still matches its own ids (regression)", () => {
    const b = block(["h_aaa", "h_bbb"]);
    const result = syncBlocks(wire(["h_aaa", "h_bbb", "h_ccc"]), stateWith(b));
    assert.equal(result.state.blocks[0].active, true);
    assert.deepEqual(result.deactivated, []);
});
