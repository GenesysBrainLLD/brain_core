// TEST MATERIAL ONLY. The worlds a computation's lessons run, over 2,000 rows: each family a plan and the worlds it runs in, whatever rows
// it selects and whatever they hold -- filters, orders, aggregates, matches, comparisons, choices and sums, 1, 100, 1,000 and 2,000 selected,
// scattered and together, with no unit, EUR, EUR and CHF, ¥ and CHF, no unit or CHF beside EUR at scattered places, rows not read,
// scattered and together. compute/evaluate.test.ts counts each world's builtin calls and reads, tools/work/computation.test.ts its steps.

import { COMPARATORS } from '../../../../../packages/masker-wire/src/index.ts';
import type { ComputationResult, ComputedBoolean, ComputedRow, ComputedRows } from '../../codec/result.ts';
import { Prng } from '../../testing/corpus/prng.ts';
import { UNREAD, type AmountReading } from '../amounts.ts';
import type { Inputs } from '../evaluate.ts';
import type { Formed, FormedOperand, FormedPlan, FormedRows } from '../plan.ts';

export const OF = 2_000;
const NS = '0123456789abcdef';
const tag = (counter: number): FormedOperand => ({ kind: 'tag', namespace: NS, counter, negative: false });
export const LISTED: FormedRows = { kind: 'listed', values: Array.from({ length: OF }, (_, i) => tag(i + 1)) };
const EARLIER: FormedRows = { kind: 'result', counter: 1, of: OF };

/** The plan as its form reads it: evaluate reads its operation, its result's kind and size. */
export const formed = (plan: FormedPlan, kind: Formed['kind'], of = OF): Formed => ({ plan, kind, of, namespaces: new Set([NS]), handles: new Set([1, 2, 3]), operands: OF });

/** A world: each operand's reading by its counter, from 1; the earlier results by their number. */
export type World = { readonly name: string; readonly readings: readonly AmountReading[]; readonly results?: ReadonlyMap<number, ComputationResult> };

/** A family: a plan and the worlds it runs in, whose work and steps a lesson holds alike. */
export type Family = { readonly name: string; readonly plan: Formed; readonly worlds: readonly World[] };

const read = (value: number, unit = ''): AmountReading => ({ read: true, value, unit });

/** `n` places of a permutation the seed fixes, or the first `n`: the rows a world selects, scattered or together. */
export function placesOf(n: number, seed: string | null): Set<number> {
    const places = Array.from({ length: OF }, (_, i) => i);
    if (seed !== null) {
        const r = new Prng(seed);
        for (let i = places.length - 1; i > 0; i--) {
            const j = r.int(i + 1);
            [places[i], places[j]] = [places[j] as number, places[i] as number];
        }
    }
    return new Set(places.slice(0, n));
}

/** The places a world writes no unit at, beside a unit everywhere else: half the rows, scattered. */
const NO_UNIT = placesOf(OF / 2, 'no unit');

/**
 * An earlier rows result over OF places, `chosen` of the read ones selected and ranked in the order of a permutation, or in their own where
 * `together`, every place read but the `unread`, of the unit `unitAt` names.
 */
function earlierChoosing(chosen: number, unitAt: (at: number) => string, together = false, unread: ReadonlySet<number> = new Set()): ComputedRows {
    const order = [...placesOf(OF, together ? null : `earlier ${chosen}`)].filter((at) => !unread.has(at));
    const rankOf = new Map(order.slice(0, chosen).map((at, i) => [at, i + 1]));
    const rows = Array.from({ length: OF }, (_, at): ComputedRow => (unread.has(at) ? { selected: false, rank: 0, read: false, value: 0, unit: '' }
        : { selected: rankOf.has(at), rank: rankOf.get(at) ?? 0, read: true, value: (at % 7) - 3, unit: unitAt(at) }));
    return { kind: 'rows', unread: unread.size, all: OF, rows };
}

/** OF readings, those of `chosen` read as 1 and the others as -1, all of `unit` or of the two units alternating; `unread` places not read. */
export function readingsChoosing(chosen: Set<number>, units: readonly string[], unread: Set<number> = new Set()): AmountReading[] {
    return Array.from({ length: OF }, (_, at) => (unread.has(at) ? UNREAD : read(chosen.has(at) ? 1 : -1, units[at % units.length] as string)));
}

/** Readings with no unit at the places of NO_UNIT, their values kept. */
const noUnitAtScattered = (readings: readonly AmountReading[]): AmountReading[] => readings.map((r, at) => (r.read && NO_UNIT.has(at) ? read(r.value) : r));

/**
 * A world's inputs: each operand by its reading, given as the lesson reads them -- watched or not --, the earlier results by their number,
 * each from an array, so that reading an input calls no Map.
 */
export function inputsOf(readings: readonly AmountReading[], results: ReadonlyMap<number, ComputationResult> = new Map()): Inputs {
    const numbered: ComputationResult[] = [];
    for (const [n, r] of results) numbered[n] = r;
    return {
        operand: (o) => (o.kind === 'tag' ? readings[o.counter - 1] as AmountReading : o.kind === 'plain' ? read(o.value) : UNREAD),
        result(counter) {
            return numbered[counter] as ComputationResult;
        },
    };
}

/** Every family of the lessons: each operation of the contract, over worlds that differ in what it selects and what its rows hold alone. */
export function families(): Family[] {
    const out: Family[] = [];
    const filter = formed({ op: 'filter', rows: LISTED, cmp: 'gt', threshold: { kind: 'plain', value: 0 } }, 'rows');
    out.push({ name: 'a filter of listed rows', plan: filter, worlds: [
        ...[1, 100, 1_000, OF].map((n) => ({ name: `${n} selected`, readings: readingsChoosing(placesOf(n, `filter ${n}`), ['']) })),
        ...[100, 1_000].map((n) => ({ name: `${n} together`, readings: readingsChoosing(placesOf(n, null), ['']) })),
        { name: '100 of EUR', readings: readingsChoosing(placesOf(100, 'filter 100'), ['EUR']) },
        { name: '100 of EUR and CHF', readings: readingsChoosing(placesOf(100, 'filter 100'), ['EUR', 'CHF']) },
        { name: '100 of ¥ and CHF', readings: readingsChoosing(placesOf(100, 'filter 100'), ['¥', 'CHF']) },
        { name: '100 of EUR, no unit at scattered places', readings: noUnitAtScattered(readingsChoosing(placesOf(100, 'filter 100'), ['EUR'])) },
        { name: '100 not read', readings: readingsChoosing(placesOf(100, 'filter 100'), [''], placesOf(100, 'unread')) },
        { name: '1000 not read', readings: readingsChoosing(placesOf(100, 'filter 100'), [''], placesOf(1_000, 'unread')) },
        { name: '1000 not read together', readings: readingsChoosing(placesOf(100, 'filter 100'), [''], placesOf(1_000, null)) },
        { name: 'all but one not read', readings: readingsChoosing(placesOf(1, 'filter 1'), [''], placesOf(OF - 1, 'unread')) },
    ] });
    // The threshold an amount of EUR, read last: a row of another currency is undecided, at scattered places or together.
    const byAmount = formed({ op: 'filter', rows: LISTED, cmp: 'gt', threshold: tag(OF + 1) }, 'rows');
    const over = (readings: readonly AmountReading[]) => [...readings, read(0, 'EUR')];
    out.push({ name: 'a filter of listed rows by an amount of EUR', plan: byAmount, worlds: [
        { name: '100 of EUR', readings: over(readingsChoosing(placesOf(100, 'filter 100'), ['EUR'])) },
        { name: '100 of EUR and CHF', readings: over(readingsChoosing(placesOf(100, 'filter 100'), ['EUR', 'CHF'])) },
        { name: '100 of EUR, CHF at scattered places', readings: over(readingsChoosing(placesOf(100, 'filter 100'), ['EUR']).map((r, at) => (NO_UNIT.has(at) ? read(r.value, 'CHF') : r))) },
        { name: '100 of EUR, CHF together', readings: over(readingsChoosing(placesOf(100, 'filter 100'), ['EUR']).map((r, at) => (at < OF / 2 ? read(r.value, 'CHF') : r))) },
    ] });
    const none = readingsChoosing(new Set(), ['']);
    for (const op of ['filter', 'aggregate'] as const) {
        const plan = op === 'filter' ? formed({ op, rows: EARLIER, cmp: 'gte', threshold: { kind: 'plain', value: 0 } }, 'rows') : formed({ op, fn: 'sum', rows: EARLIER }, 'number');
        const earlier = (name: string, result: ComputedRows): World => ({ name, readings: none, results: new Map([[1, result]]) });
        out.push({ name: `a ${op} of an earlier result`, plan, worlds: [
            ...[1, 100, 1_000, OF].flatMap((n) => ['', 'EUR'].map((unit) => earlier(`${n} selected of ${unit === '' ? 'no unit' : unit}`, earlierChoosing(n, () => unit)))),
            earlier('1000 selected together', earlierChoosing(1_000, () => '', true)),
            earlier('100 selected of EUR, no unit at scattered places', earlierChoosing(100, (at) => (NO_UNIT.has(at) ? '' : 'EUR'))),
            earlier('100 selected, 1000 not read', earlierChoosing(100, () => '', false, placesOf(1_000, 'unread'))),
            earlier('100 selected, 1000 not read together', earlierChoosing(100, () => '', false, placesOf(1_000, null))),
        ] });
    }
    const values = (order: 'ascending' | 'descending' | 'scattered' | 'equal', units: readonly string[]) => {
        const r = new Prng(`values ${order}`);
        return Array.from({ length: OF }, (_, at) => read(order === 'ascending' ? at : order === 'descending' ? OF - at : order === 'equal' ? 5 : r.int(1_000), units[at % units.length] as string));
    };
    const unreadAt = (readings: readonly AmountReading[], places: Set<number>) => readings.map((r, at) => (places.has(at) ? UNREAD : r));
    const orders = ['ascending', 'descending', 'scattered', 'equal'] as const;
    for (const [name, plan] of [
        ['a top 100', formed({ op: 'top', rows: LISTED, n: 100 }, 'rows')], ['a bottom 1', formed({ op: 'bottom', rows: LISTED, n: 1 }, 'rows')],
        ['an argmax', formed({ op: 'argmax', rows: LISTED }, 'rows')], ['a sort', formed({ op: 'sort', rows: LISTED, order: 'desc' }, 'rows')],
    ] as const) {
        out.push({ name, plan, worlds: [
            ...orders.map((order) => ({ name: `values ${order}`, readings: values(order, ['EUR']) })),
            { name: 'one row of CHF among EUR', readings: values('scattered', ['EUR', ...Array<string>(OF - 1).fill('EUR')]).map((r, at) => (at === 7 ? read(r.value, 'CHF') : r)) },
            { name: 'no unit beside EUR at scattered places', readings: noUnitAtScattered(values('scattered', ['EUR'])) },
            { name: '100 not read', readings: unreadAt(values('scattered', ['EUR']), placesOf(100, 'unread')) },
            { name: '1000 not read', readings: unreadAt(values('scattered', ['EUR']), placesOf(1_000, 'unread')) },
            { name: '1000 not read together', readings: unreadAt(values('scattered', ['EUR']), placesOf(1_000, null)) },
        ] });
    }
    for (const fn of ['sum', 'mean', 'min', 'max', 'count'] as const) {
        const reading = (places: Set<number>) => values('scattered', ['EUR']).map((r, at) => (places.has(at) ? r : UNREAD));
        out.push({ name: `an aggregate ${fn} of listed rows`, plan: formed({ op: 'aggregate', fn, rows: LISTED }, 'number'), worlds: [
            ...[1, 100, 1_000, OF].map((n) => ({ name: `${n} read`, readings: reading(placesOf(n, `read ${n}`)) })),
            { name: '1000 read together', readings: reading(placesOf(1_000, null)) },
            { name: 'all read, no unit beside EUR at scattered places', readings: noUnitAtScattered(reading(placesOf(OF, null))) },
        ] });
    }
    for (const op of ['sum', 'min', 'max', 'product', 'difference'] as const) {
        const reading = (places: Set<number>) => values('scattered', ['USD', '$']).map((r, at) => (places.has(at) ? r : UNREAD));
        out.push({ name: `an arithmetic ${op}`, plan: formed({ op, values: LISTED.kind === 'listed' ? LISTED.values : [] }, 'number'), worlds: [
            ...[1, 100, 1_000, OF].map((n) => ({ name: `${n} read`, readings: reading(placesOf(n, `operands ${n}`)) })),
            { name: '1000 read together', readings: reading(placesOf(1_000, null)) },
            { name: 'all read, no unit beside USD and $ at scattered places', readings: noUnitAtScattered(reading(placesOf(OF, null))) },
        ] });
    }
    const right: FormedRows = { kind: 'listed', values: Array.from({ length: 20 }, (_, i) => tag(OF - 20 + i + 1)) };
    const left: FormedRows = { kind: 'listed', values: Array.from({ length: OF - 20 }, (_, i) => tag(i + 1)) };
    const matching = (places: Set<number>) => Array.from({ length: OF }, (_, at) => (at >= OF - 20 ? read(at === OF - 20 ? 1 : 1e9 + at, 'EUR') : read(places.has(at) ? 1 : 2, 'EUR')));
    out.push({ name: 'a match', plan: formed({ op: 'match', left, right }, 'rows', OF - 20), worlds: [
        ...[1, 100, 1_000, OF - 20].map((n) => ({ name: `${n} matched`, readings: matching(placesOf(n, `match ${n}`)) })),
        { name: '1000 matched together', readings: matching(placesOf(1_000, null)) },
    ] });
    for (const cmp of COMPARATORS) {
        out.push({ name: `a comparison ${cmp}`, plan: formed({ op: 'compare', a: tag(1), cmp, b: tag(2) }, 'boolean', 2), worlds: [
            { name: 'the first less', readings: [read(1, 'EUR'), read(2, 'EUR')] }, { name: 'equal', readings: [read(2, 'EUR'), read(2, 'EUR')] },
            { name: 'the first more', readings: [read(3), read(2, 'EUR')] }, { name: 'the first not read', readings: [UNREAD, read(2, 'EUR')] },
            { name: 'units that disagree', readings: [read(1, 'EUR'), read(2, 'CHF')] },
        ] });
    }
    const condition = (state: ComputedBoolean['state']) => ({ kind: 'boolean', state, unread: 0, all: 2 }) as const;
    const choices: ReadonlyArray<readonly [Formed['kind'], ComputationResult, ComputationResult]> = [
        ['rows', earlierChoosing(1, () => 'EUR'), earlierChoosing(OF, () => '')],
        ['number', { kind: 'number', defined: true, value: 7, unit: 'EUR', unread: 0, all: 2 }, { kind: 'number', defined: false, value: 0, unit: '', unread: 1, all: 2 }],
        ['boolean', condition('yes'), condition('undefined')],
    ];
    for (const [kind, whenTrue, whenFalse] of choices) {
        const choice = formed({ op: 'choose', condition: 3, whenTrue: 1, whenFalse: 2 }, kind, kind === 'rows' ? OF : 2);
        out.push({ name: `a choice of ${kind}`, plan: choice, worlds: (['yes', 'no', 'undefined'] as const).map((state) => ({
            name: `its condition ${state}`, readings: none, results: new Map<number, ComputationResult>([[1, whenTrue], [2, whenFalse], [3, condition(state)]]),
        })) });
    }
    return out;
}
