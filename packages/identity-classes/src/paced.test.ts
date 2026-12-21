// Work written once and run whole or paced (paced.ts), on invented lists: the merge sort's order, Array.prototype.sort's for the same
// comparator at every size and through ties; a checkpoint every PACE_UNITS units, the pace awaited at each; one count of units shared
// by the parts of a computation; and the same result whole or paced.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PACE_UNITS, Units, ascending, collected, mergeSorted, paced, type Work } from './paced.ts';
import { whole } from './testing/whole.ts';

/** A small generator of the same stream for the same seed. */
function stream(seed: number): () => number {
    let s = seed >>> 0;
    return () => { s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0; s ^= s >>> 12; return (s >>> 0) / 0x1_0000_0000; };
}

test('the merge sort puts items as Array.prototype.sort does for the same comparator: at every size, through ties, by one key or several', () => {
    const next = stream(77);
    type Item = { readonly score: number; readonly x: string; readonly place: number };
    const orders: ReadonlyArray<readonly [string, (a: Item, b: Item) => number]> = [
        ['a score with ties', (a, b) => b.score - a.score],
        ['an id with ties', (a, b) => ascending(a.x, b.x)],
        ['a score, then an id', (a, b) => b.score - a.score || ascending(a.x, b.x)],
    ];
    for (const size of [...Array.from({ length: 70 }, (_, n) => n), 1_023, 1_024, 1_025, 5_000]) {
        const items = Array.from({ length: size }, (_, place) => ({ score: Math.floor(next() * 7) / 7, x: String.fromCharCode(97 + Math.floor(next() * 5)), place }));
        for (const [what, order] of orders) assert.deepEqual(whole(mergeSorted(items, order)), [...items].sort(order), `${what}, ${size} items`);
    }
    const words = Array.from({ length: 3_000 }, () => Math.floor(next() * 1e6).toString(36));
    assert.deepEqual(whole(mergeSorted(words, ascending)), [...words].sort(), 'strings, as a sort with no comparator puts them');
});

test('work paced awaits its pace at each checkpoint and gives what it gives whole: a merge sort of n items, a checkpoint every PACE_UNITS of its n times ceil(log2 n) placements', async () => {
    const items = Array.from({ length: 9_000 }, (_, i) => (i * 7_919) % 9_001);
    let paces = 0;
    const sorted = await paced(mergeSorted(items, (a, b) => a - b), async () => { paces += 1; });
    assert.deepEqual(sorted, whole(mergeSorted(items, (a, b) => a - b)));
    assert.equal(paces, Math.floor((items.length * Math.ceil(Math.log2(items.length))) / PACE_UNITS));
});

test('collected gives what its function gives of each item in order, an item it gives undefined for left out, a checkpoint every PACE_UNITS items', async () => {
    const items = new Set(Array.from({ length: 3 * PACE_UNITS + 5 }, (_, i) => i));
    let paces = 0;
    const odd = await paced(collected(items, (i) => (i % 2 === 1 ? `n${i}` : undefined)), async () => { paces += 1; });
    assert.deepEqual(odd, [...items].filter((i) => i % 2 === 1).map((i) => `n${i}`));
    assert.equal(paces, 3);
});

test('a count of units shared by the parts of one work reaches its checkpoint across them: parts too small for one of their own still pace', () => {
    // @lesson -- a count of each part's own lets a computation of many small parts, a sort of each identity's partners, run whole between
    // two checkpoints however many parts it has.
    function* parts(units: () => Units): Work<number> {
        let placed = 0;
        for (let k = 0; k < 2 * PACE_UNITS; k++) placed += (yield* mergeSorted([3, 1, 2], (a, b) => a - b, units())).length;
        return placed;
    }
    const checkpoints = (work: Work<number>) => {
        let n = 0;
        for (let step = work.next(); step.done !== true; step = work.next()) n += 1;
        return n;
    };
    const shared = new Units();
    // Three items take two passes, six placements a part.
    assert.equal(checkpoints(parts(() => shared)), Math.floor((2 * PACE_UNITS * 6) / PACE_UNITS));
    assert.equal(checkpoints(parts(() => new Units())), 0, 'a count of each part\'s own reaches no checkpoint');
});
