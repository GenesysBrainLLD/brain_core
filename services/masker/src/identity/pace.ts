// The paces of the work a call does between its passes of a model, or with none: how long it works before it yields to the questions, which
// the identity step, the classes' operations and a person's erasure all keep; and the identity step's own (step.ts), how many mentions a part
// reads and how many items a sort places between two of them, with the sort that paces itself so. Apart from the views and the pages, which
// both pace by them.

import { Units, mergeSorted, paced } from '../../../../packages/identity-classes/src/paced.ts';

/** The longest a call works between two yields to the questions, in milliseconds of its clock. */
export const YIELD_MS = 10;

/** What a call yields to the questions by: its clock, and a wait resolved once no interactive call holds or waits for its turn, or once `bound` aborts first. */
export type QuestionsFirst = { readonly clock: () => number; readonly yieldToQuestions: (bound: AbortSignal) => Promise<void> };

/**
 * The pace of a call's work, awaited between two of its pieces: past YIELD_MS of its clock since it last yielded, it yields to the questions;
 * its signal aborted -- its client gone, or a person's erasure of its workspace --, it ends the call there, nothing more of it read.
 */
export function questionsPace(deps: QuestionsFirst, signal: AbortSignal): () => Promise<void> {
    let breathed = deps.clock();
    return async () => {
        signal.throwIfAborted();
        if (deps.clock() - breathed < YIELD_MS) return;
        await new Promise<void>((resolve) => { setImmediate(resolve); });
        await deps.yieldToQuestions(signal);
        breathed = deps.clock();
    };
}

/** The mentions read between two of the views' paces: each put under its name, then its window, its digest and its words. */
export const PACE_MENTIONS = 512;

/** The items a sort places between two of its paces: a pass of a merge sort places each item once, so n of them take ceil(log2 n) passes. */
export const PACE_PLACED = 4_096;

/**
 * `items` in `order`, as a stable sort puts them, `pace` awaited every PACE_PLACED items placed: a node's windows, or a project's nodes, by
 * the thousand sorted in one call held the event loop for tens of milliseconds (the queue's yields, step.ts).
 */
export async function pacedSort<T>(items: readonly T[], order: (a: T, b: T) => number, pace: () => Promise<void>): Promise<T[]> {
    return paced(mergeSorted(items, order, new Units(PACE_PLACED)), pace);
}
