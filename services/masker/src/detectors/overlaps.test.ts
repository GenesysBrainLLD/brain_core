import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Prng } from '../testing/corpus/prng.ts';
import { Overlapping } from './overlaps.ts';

type Placed = { readonly start: number; readonly end: number; readonly id: number };

/** Every span asked whether it overlaps the stretch: the search's answer by definition, in the spans' order. */
const everyOne = (byStart: readonly Placed[], stretch: { readonly start: number; readonly end: number }) =>
    byStart.filter((s) => s.start < stretch.end && stretch.start < s.end);

test('the spans a stretch overlaps are every span asked, in order: spans nested, long, touching, on one start, and stretches anywhere', () => {
    const prng = new Prng('the spans a stretch overlaps against every span asked');
    const below = (n: number) => prng.next() % n;
    let found = 0;
    for (let round = 0; round < 3_000; round++) {
        const spans: Placed[] = [];
        for (let k = 0, count = below(40); k < count; k++) {
            const start = below(200);
            // A tenth of them long, as a sum of many digits before short values.
            spans.push({ start, end: start + 1 + (below(10) === 0 ? below(200) : below(6)), id: k });
        }
        spans.sort((a, b) => a.start - b.start || a.id - b.id);
        const overlapping = new Overlapping(spans);
        for (let q = 0; q < 10; q++) {
            const start = below(210);
            const stretch = { start, end: start + 1 + below(12) };
            const got = overlapping.of(stretch);
            assert.deepEqual(got, everyOne(spans, stretch), `${JSON.stringify(spans)} ${JSON.stringify(stretch)}`);
            found += got.length;
        }
    }
    assert.ok(found > 10_000, `the stretches overlapped spans: ${found}`);
    assert.deepEqual(new Overlapping([]).of({ start: 0, end: 5 }), []);
});

test('@lesson a search visits the ranges that reach its stretch, never every span after a long one: a long span before n short ones, each searched, costs n and its logarithm, counted', () => {
    // Each of the n searches visits the ranges that reach its stretch and those above them, never the short spans back to the long one's
    // start: n searches of n steps each would be the square.
    const steps = (n: number) => {
        const spans: Placed[] = [{ start: 0, end: n + 1, id: 0 }];
        for (let k = 0; k < n; k++) spans.push({ start: n + 2 + 3 * k, end: n + 4 + 3 * k, id: k + 1 });
        const overlapping = new Overlapping(spans);
        const work = { steps: 0 };
        for (const s of spans.slice(1)) assert.deepEqual(overlapping.of(s, work), [s]);
        return work.steps;
    };
    for (const n of [512, 2_048]) {
        const [small, large] = [steps(n), steps(4 * n)];
        assert.ok(large <= 5 * small, `${small} steps at ${n}, ${large} at ${4 * n}, ${(large / small).toFixed(2)} times: a square is 16`);
    }
});
