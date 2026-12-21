// TEST MATERIAL ONLY. The sequences the logout's epoch is proved on: an attempt's points and a kill's, each behind a gate a suite
// opens in a sequence's order, never a clock. A point is a step of the product's own -- a statement, the provider asked, a
// transaction --, its gate before it and its end after it; the driver opens one point and waits for its end before it opens the
// next, or for its side to finish, when a side stops early (the provider refused, the admission found the credential dead): its
// later points are never reached, and opening them is nothing.

/** A point of a sequence: its gate, which the driver opens, and its end, which its step signals once it has run. */
export type Point = {
    readonly opened: Promise<void>;
    open(): void;
    readonly ended: Promise<void>;
    end(): void;
};

export function point(): Point {
    let open!: () => void;
    let end!: () => void;
    const opened = new Promise<void>((resolve) => { open = resolve; });
    const ended = new Promise<void>((resolve) => { end = resolve; });
    return { opened, open, ended, end };
}

/** A step of the product's behind `at`: it waits for the point's gate, runs, and ends the point whether it returned or threw. */
export async function at<T>(p: Point, step: () => Promise<T>): Promise<T> {
    await p.opened;
    try {
        return await step();
    } finally {
        p.end();
    }
}

/** Every order of two sides' points that keeps each side's own order: the merges of `a` and `k`, C(a + k, k) of them. */
export function interleavings<N extends string>(a: readonly N[], k: readonly N[]): N[][] {
    if (a.length === 0) return [[...k]];
    if (k.length === 0) return [[...a]];
    const [a0, ...aRest] = a as [N, ...N[]];
    const [k0, ...kRest] = k as [N, ...N[]];
    return [...interleavings(aRest, k).map((rest) => [a0, ...rest]), ...interleavings(a, kRest).map((rest) => [k0, ...rest])];
}

/**
 * Runs a sequence: each point opened in its order, the next opened once it has ended or its side has finished -- `sides` maps a point
 * to the promise of the side that owns it. Before a point, `before` may act in the suite's own name (a person signing in again).
 */
export async function drive<N extends string>(sequence: readonly N[], points: Readonly<Record<N, Point>>, sides: Readonly<Record<N, Promise<unknown>>>,
    before?: (name: N) => Promise<void>): Promise<void> {
    for (const name of sequence) {
        await before?.(name);
        points[name].open();
        await Promise.race([points[name].ended, sides[name].then(() => undefined, () => undefined)]);
    }
}

/** A sequence as a line reads it. */
export const named = (sequence: readonly string[]): string => sequence.join(' ');
