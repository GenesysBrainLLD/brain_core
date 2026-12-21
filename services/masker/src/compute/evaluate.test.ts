// The time of a computation (evaluate.ts) and of its result's layout (codec/result.ts, encodeResult): every operation reads, tests, orders
// and lays out each row of its input, and each operand, by the same steps, whatever rows it selects and whatever they hold -- their values,
// their units, whether they were read --, so that how long the masker takes tells the core nothing of a value. A machine's time is no
// property of the code, so the lesson counts the work (testing/work.ts): every builtin call, every callback, every read of a reading's
// fields and of an earlier result's rows, in the worlds of testing/worlds.ts, whose steps tools/work/computation.test.ts counts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeResult } from '../codec/result.ts';
import { counted, watched, type Counts } from '../testing/work.ts';
import { evaluate } from './evaluate.ts';
import type { Formed } from './plan.ts';
import { LISTED, OF, families, formed, inputsOf, placesOf, readingsChoosing, type Family, type World } from './testing/worlds.ts';

/** The work of a computation and of its result's layout in a world, counted: the builtins, each reading's reads, each earlier row's. */
function workOf(plan: Formed, world: World) {
    const counts: Counts = {};
    const readingReads: number[] = [];
    const rowReads: number[] = [];
    const results = new Map([...(world.results ?? [])].map(([n, r]) => [n, r.kind === 'rows' ? { ...r, rows: watched(r.rows, rowReads) } : r]));
    const inputs = inputsOf(watched(world.readings, readingReads), results);
    const content = counted(counts, () => encodeResult(evaluate(plan, inputs), plan.of));
    return { counts, readingReads, rowReads, bytes: content.length };
}

/** A family's worlds: every world's work the first's, no Map or Set call, and every reading and row read alike. */
function sameWork({ name: family, plan, worlds }: Family): void {
    const works = worlds.map((world) => ({ world, ...workOf(plan, world) }));
    const [first] = works;
    assert.ok(first !== undefined && Object.keys(first.counts).length > 0, `${family}: the control, the counter sees the work`);
    for (const w of works) {
        const what = `${family}, ${w.world.name}`;
        assert.deepEqual(w.counts, first.counts, `${what}: the builtins' calls and callbacks`);
        assert.deepEqual([w.counts['Map.get'], w.counts['Map.has'], w.counts['Set.has']], [undefined, undefined, undefined], `${what}: no Map or Set call`);
        assert.ok(new Set(w.readingReads).size <= 1 && new Set(w.rowReads).size <= 1, `${what}: every reading and every earlier row read alike`);
        assert.deepEqual([w.readingReads[0], w.rowReads[0], w.bytes], [first.readingReads[0], first.rowReads[0], first.bytes], `${what}: as many reads as the first world's`);
    }
}

// @lesson -- red with a list of the rows a computation selects made (compute/evaluate.ts, selection), its rows ordered by a sort that compares
// as their values ask, a choice laid over its branch alone, a reading's or a row's fields read only where it is read or selected
// (evaluate.ts, codec/result.ts), or a unit's place looked up in a map or a set (packages/seal/src/units.ts, unitPlace).
test('@lesson a computation over 2,000 rows makes the same builtin calls and reads whatever rows it selects and whatever they hold: filters, orders, aggregates, matches, comparisons, choices and sums, 1, 100, 1,000 and 2,000 selected, scattered and together, with no unit, EUR, EUR and CHF, ¥ and CHF, no unit or CHF beside EUR at scattered places, 100 and 1,000 rows not read, scattered and together; every builtin call and every read alike, and no Map or Set call', () => {
    for (const family of families()) sameWork(family);
});

test('the computation\'s time with 1, 100 and 2,000 rows selected of 2,000, a diagnostic and not a bound: the machine\'s time is no property of the code', (t) => {
    const filter = formed({ op: 'filter', rows: LISTED, cmp: 'gt', threshold: { kind: 'plain', value: 0 } }, 'rows');
    const worlds = [1, 100, OF].map((n) => ({ n, inputs: inputsOf(readingsChoosing(placesOf(n, `filter ${n}`), ['EUR', 'CHF'])) }));
    const samples = new Map<number, number[]>(worlds.map((w) => [w.n, []]));
    for (let round = 0; round < 41; round++) {
        for (const w of worlds) {
            const started = process.hrtime.bigint();
            encodeResult(evaluate(filter, w.inputs), OF);
            if (round > 0) samples.get(w.n)?.push(Number(process.hrtime.bigint() - started) / 1_000);
        }
    }
    for (const [n, list] of samples) {
        const sorted = [...list].sort((a, b) => a - b);
        t.diagnostic(`${n} selected of ${OF}: median ${(sorted[Math.floor(sorted.length / 2)] as number).toFixed(1)} µs over ${sorted.length} runs`);
    }
});
