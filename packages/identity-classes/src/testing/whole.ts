// Work run to its end at once (paced.ts), for the lessons that compute in one go what the masker computes paced, and hold the two equal
// to the bit: a key's, a pair's or a sort's work, the classes, the classes an operation settles and its outcome. The product runs every
// Work paced, its pace awaited at each checkpoint.

import { classesWork, type ClassInputs, type ClassParameters, type Classes } from '../classes.ts';
import { operationOutcomeWork, settledWork, type OperationInputs, type OperationOutcome } from '../operation.ts';
import type { Work } from '../paced.ts';

/** The work run to its end at once. */
export function whole<T>(work: Work<T>): T {
    for (;;) {
        const step = work.next();
        if (step.done === true) return step.value;
    }
}

/** The classes of a project's identities, at once (classes.ts). */
export const classesOf = (input: ClassInputs, p: ClassParameters): Classes => whole(classesWork(input, p));

/** The classes of the inputs with the scores, each pair the closure names and no step judged read as not the same, at once (operation.ts). */
export const settled = (input: ClassInputs, threshold: number): Classes => whole(settledWork(input, threshold));

/** An operation's write and the classes after it, or its refusal, at once (operation.ts). */
export const operationOutcome = (o: OperationInputs): OperationOutcome => whole(operationOutcomeWork(o));
