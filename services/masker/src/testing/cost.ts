// What a call costs, read as the CPU time its process spends on it, never with the wall clock, which a loaded machine decides: the
// process's time, brought up to date when it is read (a thread's own is, on Linux, at the scheduler's events alone, and a short call
// reads 0), V8's threads in it, each test file a process of its own. A load still reaches it, so a reading is made long against it: the
// least, over ROUNDS rounds, of READING_MS of calls at each input, the inputs read in turn and their calls counted again where a reading
// ran short, each opening elsewhere in the young generation (shiftCollections), so that a collection falls at other places of a call
// each round. Read so: linear, a length's cost under LINEAR_RATIO times its quarter's, which a quadratic term passes once past about
// twice the linear part; bounded, under a bound, so that a linear cost multiplied is red too, once past the bound; alike, two inputs
// within ALIKE_RATIO of each other. A ratio past its limit is read once more before it is red, and a clock that does not move is red:
// nothing read over STILL_CALLS calls, or a least reading under FLOOR_MS.

import assert from 'node:assert/strict';

/** The CPU time this process has spent, its user and system time, in milliseconds; no other process's. */
export function processMs(): number {
    const { user, system } = process.cpuUsage();
    return (user + system) / 1000;
}

/** How many rounds a cost is the least of. */
export const ROUNDS = 7;
/** Four times the length costs four times as much when the cost is linear, and sixteen times when it is quadratic. */
export const LINEAR_RATIO = 8;
/** The least time one reading lasts: a call faster than this is read several times in a row. */
export const READING_MS = 5;
/**
 * A least reading shorter than this has not seen the process's clock move as its calls ran: under a load, a reading lasts down to
 * four times less than when its calls were counted, and is read again (leastReadings), never ten.
 */
export const FLOOR_MS = READING_MS / 10;
/** How many calls a reading of nothing may hold before the clock is held still: each call of these suites reads a text. */
const STILL_CALLS = 16;
const MOST_CALLS = 1 << 16;

/** A reading to make: `calls` calls in a row on the input of this index; its answer is the time they took, in milliseconds of the process. */
type Reading = { readonly input: number; readonly calls: number };

/** Where the rounds of garbage stand, and what keeps a round from being read away. */
let shifted = 0;
const garbage: unknown[] = [null];
/** Garbage of another size before each reading, up to a third of a semi-space, on no reading's clock: the head says why. */
function shiftCollections(): void {
    shifted = (shifted + 1) % 7;
    for (let i = 0; i < shifted * 30_000; i++) garbage[0] = [i];
}

/** The time `calls` calls of `run` on `input` take in a row, in milliseconds of the process. */
function reading<T>(run: (input: T) => unknown, input: T, calls: number): number {
    shiftCollections();
    const started = processMs();
    for (let i = 0; i < calls; i++) run(input);
    return processMs() - started;
}

/** The same, each call awaited: what a promise's turns cost is the call's, on the process's clock. */
async function readingAwaited<T>(run: (input: T) => Promise<unknown>, input: T, calls: number): Promise<number> {
    shiftCollections();
    const started = processMs();
    for (let i = 0; i < calls; i++) await run(input);
    return processMs() - started;
}

/**
 * How many calls of the input of this index one reading takes to last READING_MS: grown from one call until two readings in
 * a row last that long, so that a call V8 compiles faster after the first readings -- five times, measured -- grows them
 * again; red where the clock is still.
 */
function* callsFor(input: number): Generator<Reading, number, number> {
    let calls = 1;
    for (let settled = 0; settled < 2;) {
        const spent: number = yield { input, calls };
        if (spent >= READING_MS || calls >= MOST_CALLS) {
            settled++;
            continue;
        }
        assert.ok(spent > 0 || calls < STILL_CALLS, `the process's clock read 0 over ${calls} calls: it does not move`);
        settled = 0;
        calls = Math.min(MOST_CALLS, spent > 0 ? Math.max(2 * calls, Math.ceil((calls * READING_MS) / spent)) : 2 * calls);
    }
    return calls;
}

/**
 * The cost of one call on each of `count` inputs, in ms of its process: the least of ROUNDS readings of each, read in turn, each READING_MS
 * of calls, grown and every input read again, twice at most, where a least reading lasted under half that; under FLOOR_MS, red. Its driver
 * makes the readings it asks for, so that one count holds for a call that returns and one that is awaited.
 */
function* leastReadings(count: number): Generator<Reading, number[], number> {
    const calls: number[] = [];
    for (let k = 0; k < count; k++) calls.push(yield* callsFor(k));
    for (let again = 0; ; again++) {
        const least = calls.map(() => Infinity);
        for (let round = 0; round < ROUNDS; round++) {
            for (let k = 0; k < count; k++) least[k] = Math.min(least[k]!, yield { input: k, calls: calls[k]! });
        }
        if (again === 2 || least.every((l) => l >= READING_MS / 2)) {
            return least.map((l, k) => {
                assert.ok(l >= FLOOR_MS, `the process's clock read ${l.toFixed(3)} ms over ${calls[k]} calls, under the floor of ${FLOOR_MS}: it did not move as they ran`);
                return l / calls[k]!;
            });
        }
        least.forEach((l, k) => { if (l < READING_MS / 2) calls[k] = Math.min(MOST_CALLS, Math.ceil((calls[k]! * READING_MS) / Math.max(l, FLOOR_MS))); });
    }
}

/** The readings made as they are asked, of a call that returns. */
function driven<T>(count: Generator<Reading, number[], number>, run: (input: T) => unknown, inputs: readonly T[]): number[] {
    let step = count.next();
    while (!step.done) step = count.next(reading(run, inputs[step.value.input]!, step.value.calls));
    return step.value;
}

/** The readings made as they are asked, of a call that is awaited. */
async function drivenAwaited<T>(count: Generator<Reading, number[], number>, run: (input: T) => Promise<unknown>, inputs: readonly T[]): Promise<number[]> {
    let step = count.next();
    while (!step.done) step = count.next(await readingAwaited(run, inputs[step.value.input]!, step.value.calls));
    return step.value;
}

/**
 * The cost of one call of `run` on `input`, in milliseconds of its process: the least of ROUNDS readings, after a first
 * call; or, when the reading after the first call is past `stopAboveMs`, that reading alone, so that a cost that grows
 * with the run's every split is red in two calls rather than nine.
 */
export function costOf<T>(run: (input: T) => unknown, input: T, stopAboveMs = Infinity): number {
    // The first call compiles: V8 runs a pattern in its interpreter at first.
    run(input);
    const once = reading(run, input, 1);
    if (once > stopAboveMs) return once;
    return driven(leastReadings(1), run, [input])[0]!;
}

/**
 * The costs of one call of `run` on each of `inputs`, in milliseconds of its process: each read for READING_MS at least,
 * the inputs in turn in each of ROUNDS rounds, each the least of its readings, after a first call of each.
 */
export function costsOfEach<T>(run: (input: T) => unknown, inputs: readonly T[]): number[] {
    for (const input of inputs) run(input);
    return driven(leastReadings(inputs.length), run, inputs);
}

/** The costs of one call of `run` on `make(length / 4)` and on `make(length)`, read as costsOfEach reads them. */
export function costsOf<T>(run: (input: T) => unknown, make: (length: number) => T, length: number): { readonly quarter: number; readonly whole: number } {
    const [quarter, whole] = costsOfEach(run, [make(length / 4), make(length)]);
    return { quarter: quarter!, whole: whole! };
}

/**
 * `run` reads `make(length)` in time linear in the length: its cost there under LINEAR_RATIO times its cost at a
 * quarter of the length, and under `boundMs`.
 */
export function assertLinear<T>(label: string, run: (input: T) => unknown, make: (length: number) => T, length: number, boundMs: number): void {
    let { quarter, whole } = costsOf(run, make, length);
    if (whole >= LINEAR_RATIO * quarter) ({ quarter, whole } = costsOf(run, make, length));
    assertCosts(label, quarter, whole, length, boundMs);
}

/** costsOf of a call that is awaited. */
async function costsOfAwaited<T>(run: (input: T) => Promise<unknown>, make: (length: number) => T, length: number): Promise<{ readonly quarter: number; readonly whole: number }> {
    const quarter = make(length / 4);
    const whole = make(length);
    await run(quarter);
    await run(whole);
    const [q, w] = await drivenAwaited(leastReadings(2), run, [quarter, whole]);
    return { quarter: q!, whole: w! };
}

/** assertLinear of a call that is awaited: mask(), whose model is a promise even on the NER's double. */
export async function assertLinearAwaited<T>(label: string, run: (input: T) => Promise<unknown>, make: (length: number) => T, length: number, boundMs: number): Promise<void> {
    let { quarter, whole } = await costsOfAwaited(run, make, length);
    if (whole >= LINEAR_RATIO * quarter) ({ quarter, whole } = await costsOfAwaited(run, make, length));
    assertCosts(label, quarter, whole, length, boundMs);
}

function assertCosts(label: string, quarter: number, whole: number, length: number, boundMs: number): void {
    assert.ok(whole < LINEAR_RATIO * quarter, `${label}: ${whole.toFixed(2)} ms at ${length} characters, ${(whole / quarter).toFixed(1)} times `
        + `its ${quarter.toFixed(3)} ms at ${length / 4}, where a linear cost is 4 times and a quadratic one 16`);
    assert.ok(whole < boundMs, `${label}: ${whole.toFixed(1)} ms of its process at ${length} characters, past the bound of ${boundMs}`);
}

/** Two costs alike are 1 times each other: twice that, as LINEAR_RATIO is twice a linear cost's 4. */
export const ALIKE_RATIO = 2;

/**
 * `run` costs alike on two inputs of the same public size, whatever else they hold: each cost under ALIKE_RATIO times the
 * other, read again once where it is past it, and each under `boundMs`.
 */
export function assertAlike<T>(label: string, run: (input: T) => unknown, inputs: readonly [T, T], boundMs: number): void {
    let [a, b] = costsOfEach(run, inputs) as [number, number];
    if (Math.max(a, b) >= ALIKE_RATIO * Math.min(a, b)) [a, b] = costsOfEach(run, inputs) as [number, number];
    assert.ok(Math.max(a, b) < ALIKE_RATIO * Math.min(a, b), `${label}: ${a.toFixed(3)} ms against ${b.toFixed(3)} ms, ${(Math.max(a, b) / Math.min(a, b)).toFixed(2)} `
        + `times apart, where costs alike are under ${ALIKE_RATIO}`);
    assert.ok(Math.max(a, b) < boundMs, `${label}: ${Math.max(a, b).toFixed(1)} ms of its process, past the bound of ${boundMs}`);
}

/**
 * `run` reads `input` in under `boundMs` of its process: a text of a fixed length, or one whose cost is known not to be
 * linear and is bounded alone. A reading four times past the bound ends the count: under a load, one reading of a call grows 6.5 times
 * at most, and the costliest text the suites bound alone takes 14 ms at rest.
 */
export function assertBounded<T>(label: string, run: (input: T) => unknown, input: T, boundMs: number): void {
    const cost = costOf(run, input, 4 * boundMs);
    assert.ok(cost < boundMs, `${label}: ${cost.toFixed(1)} ms of its process, past the bound of ${boundMs}`);
}
