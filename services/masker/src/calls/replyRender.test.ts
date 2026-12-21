// The time of reply.render's frame for a rows result (calls/replyRender.ts): the result opened (codec/result.ts), carried (edge/render.ts,
// handleOf) and laid out (packages/seal/src/frame.ts, slotOf and encodeFrame) by the same steps for every row, whatever rows the result
// chose, so that how long the masker takes to answer tells the core nothing of a value. A machine's time is no property of the code, so
// the lesson counts the work instead: every call of the builtins a layout reaches -- a unit's code units and a value's checks among them --,
// each callback they run, every read of a row's fields, in the worlds of testing/layouts.ts, whose steps tools/work/layout.test.ts counts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeFrame } from '../../../../packages/seal/src/index.ts';
import { counted, watched, type Counts } from '../testing/work.ts';
import { OF, WORLDS, contentOf, layOut, type World } from './testing/layouts.ts';

/** The layout of a rows result's frame as reply.render runs it, its work counted: the result opened, carried, its slot laid out, the frame. */
function layoutWork(world: World): { readonly counts: Counts; readonly carried: number[]; readonly framed: number[]; readonly frame: Uint8Array } {
    const content = contentOf(world);
    const counts: Counts = {};
    const carried: number[] = [];
    const framed: number[] = [];
    const frame = layOut(content, (run) => counted(counts, run), (rows) => watched(rows, carried), (rows) => watched(rows, framed));
    return { counts, carried, framed, frame };
}

// @lesson -- red with a list of the chosen rows made, sorted or counted in a set where a result is opened or laid out (codec/result.ts,
// checkRanks; packages/seal/src/frame.ts, rowsHold), a row checked or written by builtin calls its choice gives (frame.ts, rowsHold,
// writeResult), a row's fields read or carried only where it was chosen (edge/render.ts, handleOf), or a unit decoded or encoded as text, or
// its place looked up in a map or a set, where a result is opened or laid out (packages/seal/src/units.ts) rather than through the units' table.
test('@lesson a rows result\'s frame is laid out by the same builtin calls and reads whatever rows it chose and whatever their units: 1, 100, 1,000 and 2,000 of 2,000, scattered and together; no unit, EUR, ¥ and CHF alternating, no unit beside EUR at scattered places; every builtin call and every row\'s read alike, no unit decoded or encoded as text, and no Map or Set call a row', () => {
    const works = WORLDS.map((world) => ({ world, ...layoutWork(world) }));
    const [one] = works;
    assert.ok(one !== undefined && Object.keys(one.counts).length > 0, 'the control: the counter sees the layout\'s builtins');
    for (const w of works) {
        const what = w.world.name;
        assert.deepEqual(w.counts, one.counts, `${what}: the builtins' calls and callbacks`);
        assert.deepEqual([w.counts['TextDecoder.decode'], w.counts['TextEncoder.encode']], [undefined, 1], `${what}: no unit decoded or encoded as text, the handle's tag alone encoded`);
        assert.deepEqual([w.counts['Map.get'], w.counts['Map.has'], w.counts['Set.has']], [undefined, undefined, 1], `${what}: no Map or Set call a row, the slot's tag alone looked up in its place's set`);
        assert.deepEqual(new Set(w.carried), new Set([w.carried[0]]), `${what}: every row read alike as it is carried`);
        assert.deepEqual(new Set(w.framed), new Set([w.framed[0]]), `${what}: every row read alike as it is laid out`);
        assert.deepEqual([w.carried[0], w.framed[0]], [one.carried[0], one.framed[0]], `${what}: as many reads a row as with one chosen`);
        assert.equal(w.frame.length, one.frame.length, `${what}: one frame's length`);
    }
    // The units copied right: each row chosen read back with its own, a row not chosen with none.
    const read = decodeFrame(layoutWork({ name: 'read back', chosen: 3, units: ['¥', 'CHF', ''] }).frame)?.[0]?.slots[0]?.result as { rows: Array<{ rank: number; unit: string }> } | undefined;
    assert.equal(read?.rows.filter((row) => row.rank > 0).length, 3);
    assert.ok(read?.rows.every((row, i) => row.unit === (row.rank > 0 ? ['¥', 'CHF', ''][i % 3] : '')), 'every row\'s unit its own, none where not chosen');
});

test('the layout\'s time with 1, 100 and 2,000 rows chosen, a diagnostic and not a bound: the machine\'s time is no property of the code', (t) => {
    const contents = [1, 100, OF].map((chosen) => ({ chosen, content: contentOf({ name: `${chosen} chosen`, chosen }) }));
    const samples = new Map<number, number[]>(contents.map((c) => [c.chosen, []]));
    for (let round = 0; round < 41; round++) {
        for (const c of contents) {
            const started = process.hrtime.bigint();
            layOut(c.content);
            if (round > 0) samples.get(c.chosen)?.push(Number(process.hrtime.bigint() - started) / 1_000);
        }
    }
    for (const [chosen, list] of samples) {
        const sorted = [...list].sort((a, b) => a - b);
        t.diagnostic(`${chosen} chosen of ${OF}: median ${(sorted[Math.floor(sorted.length / 2)] as number).toFixed(1)} µs over ${sorted.length} runs`);
    }
});
