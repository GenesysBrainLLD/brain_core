// The measures a computation's call is held to, one copy for both sides: the core counts a call of compute or plan.compute by them
// before it reads a write and before it calls the masker (services/core/src/answer/private.ts), and the masker refuses a call past them
// before any key (services/masker/src/calls/compute.ts, materialWithin). A call is counted in public measures alone -- the writes its
// tags name, each's dictionary as stored, a length its write's shape alone sizes, the continuation at its longest, its other members as
// sent --, so that no value's length moves whether a computation answers (rule 0). The bounds are this package's (index.ts).

import { MAX_CONTINUATION_CHARS } from './answer.ts';
import { bodyBytesOf, derivedSourceSize } from './derivedBounds.ts';

/**
 * A computation's call in public counts, whatever its writes' values: the writes it carries, and no fewer bytes than its body takes as
 * the channel writes it -- each write as stored, with its ids; the continuation at its longest, whose length follows the values its
 * question or plan holds; the call's other members as they are.
 */
export function computeCallCount(call: { readonly continuation: string; readonly writes: ReadonlyArray<{ readonly dictionary: readonly string[] }> }): {
    readonly writes: number; readonly bodyBytes: number;
} {
    let bodyBytes = bodyBytesOf({ ...call, continuation: '', writes: [] }) - 1 + MAX_CONTINUATION_CHARS;
    for (const write of call.writes) bodyBytes += bodyBytesOf(write);
    return { writes: call.writes.length, bodyBytes };
}

/** A computation's writes as the masker bounds them: how many, and their dictionaries' bytes, read off their pieces' texts, never decoded. */
export function computeMaterialSize(writes: ReadonlyArray<{ readonly dictionary: readonly string[] }>): { readonly writes: number; readonly dictionaryBytes: number } {
    return { writes: writes.length, dictionaryBytes: derivedSourceSize({ texts: [], writes }).dictionaryBytes };
}
