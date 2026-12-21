// The steps of a computation (services/masker/src/compute/evaluate.ts) and of its result's layout (codec/result.ts, encodeResult) in the
// worlds whose work the masker's lesson counts (compute/testing/worlds.ts, compute/evaluate.test.ts): every range of every function they
// run, an expression's arms among them, taken as often whatever rows a plan selects and whatever they hold, so that no step a value, a flag
// or a unit decides moves the time the core waits, the ranks' check a result's opening shares among them (codec/result.ts, checkRanks).

import { test } from 'node:test';
import assert from 'node:assert/strict';
// First of the modules: the steps are counted from its load, before the modules it counts compile (blocks.ts).
import { blockCounts } from './blocks.ts';
import { COMPARATORS } from '../../packages/masker-wire/src/index.ts';
import { encodeResult } from '../../services/masker/src/codec/result.ts';
import { evaluate } from '../../services/masker/src/compute/evaluate.ts';
import { families, inputsOf } from '../../services/masker/src/compute/testing/worlds.ts';

/** The modules whose steps a computation and its result's layout run, counted. */
const STEPPED = ['compute/evaluate.ts', 'compute/amounts.ts', 'codec/result.ts', 'seal/src/units.ts'];

/** Every function a computation and its result's layout run, each counted by every range V8 counts, an expression's arms among them. */
const WHOLE = [
    'evaluate', 'inputOf', 'listedOf', 'earlierOf', 'readingsOf', 'unreadOf', 'pick', 'pickText', 'masked', 'ranked', 'selection', 'byValue', 'network',
    'sign', 'arithmetic', 'aggregate', 'chosenRows', 'numberOf', 'undefinedNumber', ...COMPARATORS,
    'unitStep', 'unitsAgree', 'combinedStep', 'combinedUnit', 'unitOfStep', 'agreeing',
    'encodeResult', 'counts', 'unit', 'branch', 'stateOf', 'markOf', 'placeOf', 'countsOf', 'valueOf', 'isCount', 'resultContentBytes', 'resultBodyBytes',
    'unitPlace', 'readText', 'keyOf', 'placeWhere', 'checkRanks', 'bit',
];

// @lesson -- red with a step a value, a flag or a unit decides in a computation or its result's layout: an arm of a conditional or a
// short-circuit -- a row's pass or read flag made 0 or 1 by one, an unread operand's value or unit chosen by one (compute/evaluate.ts), a
// unit's step (compute/amounts.ts, unitStep), a row's or a number's byte (codec/result.ts, encodeResult) --, a loop's turn -- an order's
// network left when its rows are in order, a match left at its first equal row --, or a function they run not counted whole.
test('@lesson a computation over 2,000 rows takes the same steps whatever rows it selects and whatever they hold: filters, orders, aggregates, matches, comparisons, choices and sums, 1, 100, 1,000 and 2,000 selected, scattered and together, with no unit, EUR, EUR and CHF, ¥ and CHF, no unit or CHF beside EUR at scattered places, 100 and 1,000 rows not read, scattered and together; every range of every function it and its layout run as often, an expression\'s arms among them', () => {
    const ran = new Set<string>();
    for (const { name: family, plan, worlds } of families()) {
        const runs = worlds.map((world) => {
            const inputs = inputsOf(world.readings, world.results);
            return { world, ...blockCounts(STEPPED, () => encodeResult(evaluate(plan, inputs), plan.of), WHOLE) };
        });
        const [first] = runs;
        assert.ok(first !== undefined && first.blocks.length > 0, `${family}: the control, the counter sees the steps`);
        for (const run of runs) {
            assert.deepEqual(run.blocks, first.blocks, `${family}, ${run.world.name}: every range of every function as often`);
            for (const line of run.blocks) if (!line.endsWith(' 0')) ran.add(line.split(' ')[1] as string);
        }
    }
    assert.deepEqual([...ran].filter((name) => !WHOLE.includes(name)), [], 'every function that ran counted whole');
    assert.deepEqual(WHOLE.filter((name) => !ran.has(name)), [], 'the control: every function counted whole ran and was counted');
});
