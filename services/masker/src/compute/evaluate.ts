// The semantics of a computation (calls/compute.ts): each operation of the contract over the values its plan names, as the amount reader
// reads them, and over the earlier results it names, opened. Total: every input gives a result -- undefined where the operation is, a mean of
// none, a division by zero, units that do not agree, a condition undefined -- and nothing throws, so that no error tells a value. A value of a
// negative operand is negated; a value unread is left out and counted. A rows result is a mask and an order over its input's places, each
// place's value as read carried on. An earlier result read again is one operand, read whole only where it read all it rests on; a row whose
// test is undecided is not read whole. THE STEPS ARE THE SIZE'S: every place, operand and result is read, tested and carried by the same
// steps whatever it holds and whatever rows the result selects -- a flag a 0 or a 1, a choice an index or a mask, no branch, short-circuit or
// conditional a value, a flag or a unit decides, a rank by one pass in the input's order, a sort by a network its size fixes, a unit by one
// look-up --, so that the steps a computation takes follow its operation and its size alone, as a frame's layout does (packages/seal); the
// engine still reads a value it holds as a whole number by other steps than a fraction.

import type { Comparator } from '../../../../packages/masker-wire/src/index.ts';
import type { ComputationResult, ComputedBoolean, ComputedBranch, ComputedNumber, ComputedRow, ComputedRows } from '../codec/result.ts';
import { CONFLICT, PERCENT, agreeing, combinedStep, combinedUnit, unitOfStep, unitStep, unitsAgree, type AmountReading } from './amounts.ts';
import type { Formed, FormedOperand, FormedPlan, FormedRows } from './plan.ts';

/** What a computation reads its inputs by: an operand's value as read (a tag's, a plain number's, a number's result), an earlier result. */
export type Inputs = { readonly operand: (operand: FormedOperand) => AmountReading; readonly result: (counter: number) => ComputationResult };

/** What a result rests on: how many operands, or rows, and how many of them were not read whole. */
type Counted = { readonly unread: number; readonly all: number };

/** Operands as read, one place each: 1 where read and 0 where not, the value its sign applied (0 where not), its unit's step (none's where not). */
type Readings = { readonly read: Uint8Array; readonly value: Float64Array; readonly step: Uint16Array };

/**
 * A rows input as an operation reads it, place by place: whether each place is a row of the input -- a listed row, an earlier result's
 * selected one -- and its reading (Readings), the places in the input's order -- its rows in theirs, then the places that are none --, what
 * each place carries on into the result, and its rows counted.
 */
type Input = Readings & { readonly of: number; readonly rows: Uint8Array; readonly order: Uint32Array; readonly carried: Readings; readonly counted: Counted };

const NONE: ComputedRow = Object.freeze({ selected: false, rank: 0, read: false, value: 0, unit: '' });
/** A flag's boolean by its 0 or 1; a yes or no's state by 0 undefined, 1 no, 2 yes; a choice's branch by its condition's yes, 1, or not. */
const BOOLEAN: readonly boolean[] = Object.freeze([false, true]);
const STATES: readonly ComputedBoolean['state'][] = Object.freeze(['undefined', 'no', 'yes'] as const);
const BRANCHES: readonly ComputedBranch[] = Object.freeze(['whenFalse', 'whenTrue'] as const);

/** Two numbers, and two texts, held to be chosen between by an index 0 or 1: both stored, the one it names read, no step it decides. */
const NUMBERS = new Float64Array(2);
const TEXTS: string[] = ['', ''];
function pick(index: number, no: number, yes: number): number {
    NUMBERS[0] = no;
    NUMBERS[1] = yes;
    return NUMBERS[index] as number;
}
function pickText(index: number, no: string, yes: string): string {
    TEXTS[0] = no;
    TEXTS[1] = yes;
    return TEXTS[index] as string;
}

/** A value's bits, its two words, the high one's index by the platform's order. */
const BITS = new Float64Array(1);
const WORDS = new Uint32Array(BITS.buffer);
const HIGH = +(new Uint8Array(new Uint16Array([1]).buffer)[0] === 1);
const LOW = 1 - HIGH;

/**
 * `value` where `keep` is 1 and 0 where it is 0, its sign turned where `flip` is 1 and dropped from a zero, by its bits: a product of a flag
 * and a number takes a step its zero decides in an engine that checks for -0, a mask none.
 */
function masked(value: number, keep: number, flip: number): number {
    BITS[0] = value;
    const low = WORDS[LOW] as number;
    const high = WORDS[HIGH] as number;
    const nonzero = +(((high & 0x7fffffff) | low) !== 0);
    const mask = -keep;
    WORDS[LOW] = low & mask;
    WORDS[HIGH] = ((high & (0x7fffffff | (nonzero << 31))) ^ ((flip & nonzero) << 31)) & mask;
    return BITS[0] as number;
}

function undefinedNumber(unread: number, all: number): ComputedNumber {
    return { kind: 'number', defined: false, value: 0, unit: '', unread, all };
}

/** A number, defined where `defined` is 1, it is finite and its unit is one, undefined otherwise: both made, whatever it is, one kept. */
function numberOf(defined: number, value: number, unit: string | null, unread: number, all: number): ComputedNumber {
    const kept = defined & +Number.isFinite(value) & +(unit !== null);
    const made: ComputedNumber = { kind: 'number', defined: true, value: value + 0, unit: unit as string, unread, all };
    return [undefinedNumber(unread, all), made][kept] as ComputedNumber;
}

/** Each comparison, 1 where it holds and 0 where not. */
const COMPARE: Readonly<Record<Comparator, (a: number, b: number) => number>> = Object.freeze({
    gt: (a, b) => +(a > b), gte: (a, b) => +(a >= b), lt: (a, b) => +(a < b), lte: (a, b) => +(a <= b), eq: (a, b) => +(a === b), ne: (a, b) => +(a !== b),
});

/** 0 where an operand is read whole -- its value read, `read` 1, and, an earlier result's, that result read all it rests on --, 1 where not. */
function unreadOf(operand: FormedOperand, read: number, inputs: Inputs): number {
    // Which operand is an earlier result is its form's, public: its own count of the unread, 0 for any other.
    const rests = operand.kind === 'result' ? inputs.result(operand.counter).unread : 0;
    return 1 - (read & +(rests === 0));
}

/**
 * Operands read into typed places, every field of each reading read once and no object made of it, a tag's sign applied by its form; and
 * how many were not read whole: a value held in no field a number's shape decides.
 */
function readingsOf(operands: readonly FormedOperand[], inputs: Inputs): Readings & { readonly unread: number } {
    const of = operands.length;
    const read = new Uint8Array(of);
    const value = new Float64Array(of);
    const step = new Uint16Array(of);
    let unread = 0;
    for (let at = 0; at < of; at++) {
        const operand = operands[at] as FormedOperand;
        const { read: isRead, value: itsValue, unit } = inputs.operand(operand);
        const r = +isRead;
        read[at] = r;
        // A tag's sign is its form's, public: turned for a negative one.
        value[at] = masked(itsValue, r, +(operand.kind === 'tag' && operand.negative));
        step[at] = unitStep(unit) & -r;
        unread += unreadOf(operand, r, inputs);
    }
    return { read, value, step, unread };
}

/** A plan's listed rows read place by place, each a row in its place, carrying on its reading. */
function listedOf(values: readonly FormedOperand[], inputs: Inputs): Input {
    const of = values.length;
    const { read, value, step, unread } = readingsOf(values, inputs);
    const order = new Uint32Array(of);
    for (let at = 0; at < of; at++) order[at] = at;
    return { of, rows: new Uint8Array(of).fill(1), read, value, step, order, carried: { read, value, step }, counted: { unread, all: of } };
}

/** An earlier result's places read place by place, its selected ones its rows by rank: every field of every row read once, whatever it holds. */
function earlierOf(result: ComputedRows): Input {
    const of = result.rows.length;
    const rows = new Uint8Array(of);
    const read = new Uint8Array(of);
    const value = new Float64Array(of);
    const step = new Uint16Array(of);
    const order = new Uint32Array(of);
    const carried = { read: new Uint8Array(of), value: new Float64Array(of), step: new Uint16Array(of) };
    let selected = 0;
    for (let at = 0; at < of; at++) selected += +(result.rows[at] as ComputedRow).selected;
    let others = 0;
    for (let at = 0; at < of; at++) {
        const { selected: isSelected, rank: itsRank, read: isRead, value: itsValue, unit: itsUnit } = result.rows[at] as ComputedRow;
        const chosen = +isSelected;
        const its = unitStep(itsUnit);
        const r = chosen & +isRead;
        rows[at] = chosen;
        read[at] = r;
        value[at] = masked(itsValue, r, 0);
        step[at] = its & -r;
        carried.read[at] = +isRead;
        carried.value[at] = itsValue;
        carried.step[at] = its;
        // Its selected rows in their rank's order first, then the others in theirs: one write a place, its index by a mask.
        order[((itsRank - 1) & -chosen) | ((selected + others) & (chosen - 1))] = at;
        others += 1 - chosen;
    }
    return { of, rows, read, value, step, order, carried, counted: { unread: result.unread, all: result.all } };
}

/** A rows input read place by place: a plan's listed rows, or an earlier result's places, by its form. */
const inputOf = (given: FormedRows, inputs: Inputs): Input =>
    (given.kind === 'listed' ? listedOf(given.values, inputs) : earlierOf(inputs.result(given.counter) as ComputedRows));

/** Each place's rank among those `pass` keeps, 1 to their count in the input's order and 0 where it keeps none: one pass, one write a place. */
function ranked(input: Input, pass: Uint8Array): Uint32Array {
    const rank = new Uint32Array(input.of);
    let count = 0;
    for (let k = 0; k < input.of; k++) {
        const at = input.order[k] as number;
        const kept = pass[at] as number;
        count += kept;
        rank[at] = count & -kept;
    }
    return rank;
}

/** A selection: every place carried on, its rank where `rank` gives one, one row written a place; its rows counted, the undecided not read whole. */
function selection(input: Input, rank: Uint32Array, undecided: number): ComputedRows {
    const rows: ComputedRow[] = new Array<ComputedRow>(input.of);
    const { read, value, step } = input.carried;
    for (let at = 0; at < input.of; at++) {
        const r = rank[at] as number;
        rows[at] = { selected: BOOLEAN[+(r !== 0)] as boolean, rank: r, read: BOOLEAN[read[at] as number] as boolean, value: value[at] as number, unit: unitOfStep(step[at] as number) as string };
    }
    return { kind: 'rows', unread: Math.min(input.counted.all, input.counted.unread + undecided), all: input.counted.all, rows };
}

/** A number's sign, 1, -1 or 0 (for 0 and NaN), as two comparisons make it: no branch either way. */
const sign = (x: number): number => +(x > 0) - +(x < 0);

/**
 * The places of `read` ordered by a bitonic network, of comparisons and exchanges its size alone fixes: a read place before one not read,
 * then by value, `direction` 1 ascending and -1 descending, then by `position`. A comparison weighs its three terms' signs into one integer,
 * 4, 2 and 1, so that the first not 0 decides, and an exchange is a mask over the two places: no step a value decides.
 */
function network(read: Uint8Array, value: Float64Array, position: Uint32Array, direction: number): Uint32Array {
    const size = read.length;
    // Every bit set where values order descending: a sign turned by it, as by `direction`.
    const turned = -(+(direction < 0));
    const sorted = new Uint32Array(size);
    for (let k = 0; k < size; k++) sorted[k] = k;
    for (let span = 2; span <= size; span *= 2) {
        for (let half = span >> 1; half > 0; half >>= 1) {
            for (let i = 0; i < size; i++) {
                const j = i ^ half;
                if (j <= i) continue;
                const a = sorted[i] as number;
                const b = sorted[j] as number;
                const valued = (sign((value[a] as number) - (value[b] as number)) ^ turned) - turned;
                const after = (sign((read[b] as number) - (read[a] as number)) << 2) + (valued << 1) + sign((position[a] as number) - (position[b] as number));
                // Ascending where `i & span` is 0, descending elsewhere, a sign turned by a mask; every bit of `mask` set where they change places.
                const down = -(+((i & span) !== 0));
                const mask = -(+(((after ^ down) - down) > 0));
                const moved = (a ^ b) & mask;
                sorted[i] = a ^ moved;
                sorted[j] = b ^ moved;
            }
        }
    }
    return sorted;
}

/**
 * The read rows ordered by value, a tie kept in the input's order, the first `most` ranked, none where their units do not agree: a bitonic
 * network over the input's places, padded to a power of two, of comparisons and exchanges its size alone fixes, then one pass of ranks.
 */
function byValue(input: Input, descending: boolean, most: number): ComputedRows {
    let size = 1;
    while (size < input.of) size *= 2;
    const position = new Uint32Array(size);
    for (let k = 0; k < size; k++) position[k < input.of ? (input.order[k] as number) : k] = k;
    const read = new Uint8Array(size);
    read.set(input.read);
    const value = new Float64Array(size);
    value.set(input.value);
    const sorted = network(read, value, position, descending ? -1 : 1);
    const agree = agreeing(input.step);
    const rank = new Uint32Array(input.of);
    let reads = 0;
    for (let k = 0; k < input.of; k++) {
        const at = sorted[k] as number;
        reads += input.read[at] as number;
        rank[at] = (k + 1) & -((input.read[at] as number) & agree & +(k < most));
    }
    return selection(input, rank, reads & (agree - 1));
}

/** An arithmetic over the plan's operands, every operand read and counted in, in its order: those read summed, multiplied, the least, the most. */
function arithmetic(plan: Extract<FormedPlan, { values: readonly FormedOperand[] }>, inputs: Inputs): ComputedNumber {
    const all = plan.values.length;
    const { read: reads, value: values, step: steps, unread } = readingsOf(plan.values, inputs);
    const op = plan.op;
    let read = 0;
    let sum = 0;
    let rest = 0;
    let product = 1;
    let least = Number.POSITIVE_INFINITY;
    let most = Number.NEGATIVE_INFINITY;
    for (let at = 0; at < all; at++) {
        const r = reads[at] as number;
        const v = values[at] as number;
        read += r;
        sum += v;
        // What a difference takes from its first operand: every later one read, the first's place public.
        rest += pick(+(at > 0), 0, v);
        // The product, the least and the most each for its own operation alone, which is public.
        if (op === 'product') product *= pick(r, 1, v);
        if (op === 'min') least = pick(r & +(v < least), least, v);
        if (op === 'max') most = pick(r & +(v > most), most, v);
    }
    const held = combinedStep(steps);
    const agree = +(held !== CONFLICT);
    const unit = unitOfStep(held);
    const any = +(read > 0);
    switch (op) {
        case 'sum': return numberOf(any, sum, unit, unread, all);
        case 'mean': return numberOf(any, sum / read, unit, unread, all);
        case 'min': return numberOf(any, least, unit, unread, all);
        case 'max': return numberOf(any, most, unit, unread, all);
        case 'product': return numberOf(any, product, unit, unread, all);
        case 'difference': return numberOf(reads[0] as number, (values[0] as number) - rest, unit, unread, all);
        case 'abs': return numberOf(any, Math.abs(sum), unit, unread, all);
        case 'ratio': {
            const [a, b] = [values[0] as number, values[1] as number];
            // The first's unit where the second writes none, none where both write one, by their steps.
            const over = +((steps[1] as number) === 0);
            const ratioUnit = unitOfStep(held * over + CONFLICT * (1 - agree) * (1 - over));
            return numberOf((reads[0] as number) & (reads[1] as number) & +(b !== 0), a / b, ratioUnit, unread, all);
        }
        case 'percent_change': {
            const [a, b] = [values[0] as number, values[1] as number];
            const change = ((b - a) / Math.abs(a)) * 100;
            return numberOf((reads[0] as number) & (reads[1] as number) & +(a !== 0), change, unitOfStep(PERCENT + (CONFLICT - PERCENT) * (1 - agree)), unread, all);
        }
    }
}

/** An aggregate of an input's rows, every place counted in, in the input's order: those read summed, the least and the most. */
function aggregate(fn: Extract<FormedPlan, { op: 'aggregate' }>['fn'], input: Input): ComputedNumber {
    const { unread, all } = input.counted;
    let rows = 0;
    let read = 0;
    let sum = 0;
    let least = Number.POSITIVE_INFINITY;
    let most = Number.NEGATIVE_INFINITY;
    for (let k = 0; k < input.of; k++) {
        const at = input.order[k] as number;
        const r = input.read[at] as number;
        const v = input.value[at] as number;
        rows += input.rows[at] as number;
        read += r;
        sum += v;
        // The least and the most each for its own aggregate alone, which is public.
        if (fn === 'min') least = pick(r & +(v < least), least, v);
        if (fn === 'max') most = pick(r & +(v > most), most, v);
    }
    const unit = combinedUnit(input.step);
    const any = +(read > 0);
    switch (fn) {
        case 'count': return numberOf(1, rows, '', unread, all);
        case 'sum': return numberOf(+(rows === 0) | any, sum, unit, unread, all);
        case 'mean': return numberOf(any, sum / read, unit, unread, all);
        case 'min': return numberOf(any, least, unit, unread, all);
        case 'max': return numberOf(any, most, unit, unread, all);
    }
}

/**
 * A choice's rows: each place of its size taken from the branch its condition chose, `onYes` 1 its yes, or none where `kept` is 0, its
 * condition undefined; both branches' rows read at every place, every field once, each field chosen by a mask, one row written a place.
 */
function chosenRows(of: number, yes: ComputedRows, no: ComputedRows, kept: number, onYes: number): ComputedRow[] {
    const rows: ComputedRow[] = new Array<ComputedRow>(of);
    const onNo = 1 - onYes;
    for (let at = 0; at < of; at++) {
        const { selected: s1, rank: r1, read: d1, value: v1, unit: u1 } = yes.rows[at] ?? NONE;
        const { selected: s2, rank: r2, read: d2, value: v2, unit: u2 } = no.rows[at] ?? NONE;
        rows[at] = {
            selected: BOOLEAN[kept & ((onYes & +s1) | (onNo & +s2))] as boolean, rank: ((r1 & -onYes) | (r2 & -onNo)) & -kept,
            read: BOOLEAN[kept & ((onYes & +d1) | (onNo & +d2))] as boolean, value: pick(kept, 0, pick(onYes, v2, v1)),
            unit: pickText(kept, '', pickText(onYes, u2, u1)),
        };
    }
    return rows;
}

/** The computation's result: its content, of the kind and the size the plan's form fixed. */
export function evaluate(formed: Formed, inputs: Inputs): ComputationResult {
    const plan = formed.plan;
    switch (plan.op) {
        case 'filter': {
            const input = inputOf(plan.rows, inputs);
            const threshold = readingsOf([plan.threshold], inputs);
            const whole = 1 - threshold.unread;
            const held = threshold.read[0] as number;
            const bound = threshold.value[0] as number;
            const step = threshold.step[0] as number;
            const test = COMPARE[plan.cmp];
            const pass = new Uint8Array(input.of);
            let read = 0;
            let undecided = 0;
            for (let at = 0; at < input.of; at++) {
                const r = input.read[at] as number;
                const decided = r & held & unitsAgree(input.step[at] as number, step);
                pass[at] = decided & test(input.value[at] as number, bound);
                read += r;
                undecided += r - decided;
            }
            return selection(input, ranked(input, pass), (undecided & -whole) | (read & (whole - 1)));
        }
        case 'top':
        case 'bottom': return byValue(inputOf(plan.rows, inputs), plan.op === 'top', plan.n);
        case 'argmax':
        case 'argmin': return byValue(inputOf(plan.rows, inputs), plan.op === 'argmax', 1);
        case 'sort': {
            const input = inputOf(plan.rows, inputs);
            return byValue(input, plan.order === 'desc', input.of);
        }
        case 'aggregate': return aggregate(plan.fn, inputOf(plan.rows, inputs));
        case 'compare': {
            const { read, value, step, unread } = readingsOf([plan.a, plan.b], inputs);
            const defined = (read[0] as number) & (read[1] as number) & agreeing(step);
            const state = STATES[defined * (1 + COMPARE[plan.cmp](value[0] as number, value[1] as number))] as ComputedBoolean['state'];
            return { kind: 'boolean', state, unread, all: 2 };
        }
        case 'choose': {
            const condition = inputs.result(plan.condition) as ComputedBoolean;
            const [yes, no] = [inputs.result(plan.whenTrue), inputs.result(plan.whenFalse)];
            const kept = +(condition.state !== 'undefined');
            const onYes = +(condition.state === 'yes');
            const branch = BRANCHES[onYes] as ComputedBranch;
            const taken = [no, yes][onYes] as ComputationResult;
            const whole = +(condition.unread === 0);
            // Both answers made, whatever the condition, the kept one by its index: an undefined condition takes no step of its own.
            if (formed.kind === 'rows') {
                // A choice names its branch, a rows choice's places read against that branch's input, laid over the larger of the two; the
                // mark is sealed, its byte fixed. It reads no row whole past a partial condition.
                const rows = chosenRows(formed.of, yes as ComputedRows, no as ComputedRows, kept, onYes);
                const none: ComputedRows = { kind: 'rows', unread: formed.of, all: formed.of, rows };
                const chosen: ComputedRows = { kind: 'rows', rows, branch, unread: (taken.unread & -whole) | (taken.all & (whole - 1)), all: taken.all };
                return [none, chosen][kept] as ComputedRows;
            }
            // A number or a yes or no chosen rests on its condition too: its counts added.
            const [unread, all] = [taken.unread + condition.unread, taken.all + condition.all];
            if (formed.kind === 'number') {
                const { defined, value, unit } = taken as ComputedNumber;
                return [undefinedNumber(condition.unread, condition.all), { kind: 'number', defined, value, unit, unread, all, branch }][kept] as ComputedNumber;
            }
            const none: ComputedBoolean = { kind: 'boolean', state: 'undefined', unread: condition.unread, all: condition.all };
            return [none, { kind: 'boolean', state: (taken as ComputedBoolean).state, unread, all, branch }][kept] as ComputedBoolean;
        }
        case 'match': {
            const left = inputOf(plan.left, inputs);
            const right = inputOf(plan.right, inputs);
            const pass = new Uint8Array(left.of);
            let read = 0;
            for (let i = 0; i < left.of; i++) {
                const v = left.value[i] as number;
                const s = left.step[i] as number;
                let matched = 0;
                for (let j = 0; j < right.of; j++) matched |= (right.read[j] as number) & +((right.value[j] as number) === v) & unitsAgree(right.step[j] as number, s);
                pass[i] = (left.read[i] as number) & matched;
                read += left.read[i] as number;
            }
            return selection(left, ranked(left, pass), read & -(+(right.counted.unread !== 0)));
        }
        default: return arithmetic(plan, inputs);
    }
}
