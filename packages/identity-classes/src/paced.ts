// Work written once that holds its caller's event loop only as long as the caller chooses: a generator whose every `yield` is a
// checkpoint, reached every PACE_UNITS units of its work, run by `paced` with the caller's pace awaited at each checkpoint for the masker's
// identity step, which yields to the questions between two (services/masker/src/identity/step.ts); the lessons run it at once too
// (testing/whole.ts), the same result to the bit. A list put in order is such work: a stable merge sort, Array.prototype.sort's order for
// the same comparator, a unit each item it places.

/** A computation written as a generator: each `yield` a checkpoint, its return value its result. */
export type Work<T> = Generator<void, T, void>;

/**
 * The units of work between two checkpoints: an input read, an identity's or a pair's turn of a loop, an item a sort places; few enough
 * that a run of the costliest, a scored pair tested for acceptance, takes a small part of the identity step's YIELD_MS.
 */
export const PACE_UNITS = 1_024;

/** A computation's count of its units, shared by its parts, so that a part too small for a checkpoint of its own adds to the next. */
export class Units {
    #count = 0;
    readonly #every: number;

    constructor(every: number = PACE_UNITS) {
        this.#every = every;
    }

    /** Counts `n` units a helper spent where it cannot yield; the loop that called it reaches the checkpoint. */
    count(n: number): void {
        this.#count += n;
    }

    /** Counts `n` units: true once `every` of them are counted since the last true, the checkpoint then due. */
    spent(n: number): boolean {
        this.#count += n;
        if (this.#count < this.#every) return false;
        this.#count = 0;
        return true;
    }
}
// Frozen, as every class a masking decision reads (tools/boundaries/policyObjects.test.ts): no caller changes how a computation counts.
Object.freeze(Units.prototype);
Object.freeze(Units);

/** The work run with `pace` awaited at each of its checkpoints. */
export async function paced<T>(work: Work<T>, pace: () => Promise<void>): Promise<T> {
    for (;;) {
        const step = work.next();
        if (step.done === true) return step.value;
        await pace();
    }
}

/** Two strings by their UTF-16 code units: the order Array.prototype.sort gives strings with no comparator. */
export const ascending = (x: string, y: string): number => (x < y ? -1 : x > y ? 1 : 0);

/** `items` in `order` as a stable sort puts them: each pass of the merge places every item once, ceil(log2 n) passes, a unit an item placed. */
export function* mergeSorted<T>(items: readonly T[], order: (a: T, b: T) => number, units: Units = new Units()): Work<T[]> {
    let from = [...items];
    let into = new Array<T>(from.length);
    for (let width = 1; width < from.length; width *= 2) {
        for (let low = 0; low < from.length; low += 2 * width) {
            const middle = Math.min(low + width, from.length);
            const high = Math.min(low + 2 * width, from.length);
            let [i, j, k] = [low, middle, low];
            while (i < middle && j < high) {
                into[k++] = order(from[j]!, from[i]!) < 0 ? from[j++]! : from[i++]!;
                if (units.spent(1)) yield;
            }
            while (i < middle) {
                into[k++] = from[i++]!;
                if (units.spent(1)) yield;
            }
            while (j < high) {
                into[k++] = from[j++]!;
                if (units.spent(1)) yield;
            }
        }
        [from, into] = [into, from];
    }
    return from;
}

/** `f` of each of `items`, in their order, an item it gives undefined for left out: a unit an item. */
export function* collected<T, U>(items: Iterable<T>, f: (item: T) => U | undefined, units: Units = new Units()): Work<U[]> {
    const out: U[] = [];
    for (const item of items) {
        const value = f(item);
        if (value !== undefined) out.push(value);
        if (units.spent(1)) yield;
    }
    return out;
}
