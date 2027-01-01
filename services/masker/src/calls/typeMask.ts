// The call type.mask: a type a project's administrator declares, its names and texts masked as derived texts of no source
// (pipeline/derived.ts), so that one rule says of every writer of a type -- the schema step's proposals and the administrators'
// declarations -- that a type names no one and holds no value. Its answer is each text's, as derived.mask answers it; the core refuses a
// type where any holds masked material or a name in clear (services/core/src/ingest/document/schemaStep.ts, typeHeld), and tells its writer
// where by the second part of the answer: the stretches read so, by where they stand in the text as it came and as what, never a word. No
// Space, no epoch key, no dictionary: nothing is sealed, nothing written. Its bound refuses before any key: content_too_long. It logs nothing.

import type { TypeMaskAnswer, TypeMaskRequest } from '../../../../packages/masker-wire/src/index.ts';
import type { SelfWrap } from '../custody/types.ts';
import type { NameType } from '../entities.ts';
import { maskDeclared } from '../pipeline/derived.ts';
import type { MaskDeps } from '../pipeline/mask.ts';
import { productMaskDeps } from '../pipeline/product.ts';
import { forgetTagKeys } from '../tags/keys.ts';
import { derivedBound, derivedVocabulary, keptEntries } from './derivedMask.ts';
import { maskRefusal, type IngestCallDeps } from './ingestMask.ts';
import { openRootHeld } from './wraps.ts';

export type TypeMaskCall = Omit<TypeMaskRequest, 'roots'> & { readonly roots: readonly SelfWrap[] };

/** What the call's line reads of a type's masking: counts, never a value. */
export type TypeMaskCounts = {
    readonly texts: number;
    readonly identifierNames: number;
    /** Identifiers that hold masked material, and those that hold a name kept in clear. */
    readonly maskedIdentifiers: number;
    readonly clearIdentifiers: number;
    readonly newTags: number;
    /** The keys of the names kept in clear over the texts: counts, never a key. */
    readonly erasureKeys: number;
    readonly pieceKeys: number;
};

export async function typeMask(call: TypeMaskCall, deps: IngestCallDeps, signal: AbortSignal): Promise<{ readonly answer: TypeMaskAnswer; readonly counts: TypeMaskCounts }> {
    derivedBound(call.derived, undefined);
    const turn = await deps.turns.take(signal);
    try {
        const { keys, generation } = openRootHeld(deps.custody, call.workspace, call.roots);
        try {
            const knownTypes = new Map<string, NameType>(call.knownIdentities.map((k) => [k.id, k.type]));
            const product = productMaskDeps({ keys, ner: deps.ner, random: deps.random, rootGeneration: generation, knownTypes, vetoes: call.vetoes, registryGeneration: call.registryGeneration, profile: call.profile });
            // Its words as the model reads them, an amount it reads with no numeral a value where it reads one in that span alone too: a type's own
            // words -- "a price", "a berth" -- it reads as none there, a sum in any language's words again, in its names as in its texts.
            const maskDeps: MaskDeps = {
                ...product,
                amountsAlone: true,
                findNames: async (port, text, read) => {
                    const spans = await product.findNames(port, text, read);
                    const doubtful = spans.filter((span) => span.category === 'amount' && !/\p{N}/u.test(text.slice(span.start, span.end)));
                    if (doubtful.length === 0) return spans;
                    const again = await port.detect(doubtful.map((span) => text.slice(span.start, span.end)), read);
                    const unread = new Set(doubtful.filter((_, i) => !(again[i] ?? []).some((s) => s.category === 'amount')));
                    return spans.filter((span) => !unread.has(span));
                },
            };
            const { result, read } = await maskDeclared(call.derived, maskDeps, signal).catch((error: unknown) => maskRefusal(error, signal));
            const derived = result.derived.map((d, i) => {
                const entries = derivedVocabulary(keys, d, call.derived[i]!, result.vocabularyOf[i]!);
                return { ...d, vocabulary: entries.vocabulary, keptEntries: keptEntries(keys, d, result.vocabularyOf[i]!, entries) };
            });
            const c = result.counts;
            return {
                answer: { derived, read },
                counts: {
                    texts: c.texts, identifierNames: c.identifiers, maskedIdentifiers: c.holdsMasked, clearIdentifiers: c.holdsClear,
                    newTags: c.masked + c.sharedPieces + c.sharedForms,
                    erasureKeys: new Set(result.derived.flatMap((d) => d.erasureKeys)).size, pieceKeys: new Set(result.derived.flatMap((d) => d.pieceKeys)).size,
                },
            };
        } finally {
            forgetTagKeys(keys);
        }
    } finally {
        turn();
    }
}
