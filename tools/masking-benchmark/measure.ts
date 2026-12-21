// One text through the masker as its server composes it for the sealed ingest (services/masker/src/calls/ingestMask.ts): the content's
// admission by its units, then mask() with productMaskDeps -- the model's windows, the known types --, then the route's bounds of what a
// row holds (pastWriteBounds). maskDetailed() is mask()'s own composition with the spans over the clear text beside it, which the measures
// read; the product's call never does. Read beside it, changing nothing: the model's readings of the page as the windows gave them before
// any stage, from the product's one call of findNames on the page, kept by a function around it and mapped from the escaped text to the
// clear one by the escape's own inverse. The keys are the suites' test keys unless a caller gives its own -- the documents' reading gives
// the route's root keys (documents.real.ts) -- and a write's Tier 3 namespace a function of the text's id, so a run is the same at every
// run; no count reads either. A clock is passed only by the latency's measure, for where the time goes (MaskDeps.clock).

import { createHash } from 'node:crypto';
import { MAX_CONTENT_UNITS, NO_VETOES } from '../../packages/masker-wire/src/index.ts';
import { pastWriteBounds } from '../../services/masker/src/calls/ingestMask.ts';
import { DEFAULT_PROFILE, profileStamp, type Profile } from '../../services/masker/src/categories.ts';
import type { NameType } from '../../services/masker/src/entities.ts';
import type { NerPort, NerSpan } from '../../services/masker/src/ner/port.ts';
import { type ClearName, maskDetailed, MaskInputRefused, type MaskDeps, type MaskedSpan, type MaskResult, type MaskTimings } from '../../services/masker/src/pipeline/mask.ts';
import { productMaskDeps } from '../../services/masker/src/pipeline/product.ts';
import type { SecondaryCache } from '../../services/masker/src/pipeline/secondaryCache.ts';
import { unescapeLiterals } from '../../packages/gbtag/src/index.ts';
import type { TagKeys } from '../../services/masker/src/tags/keys.ts';
import { TEST_KEYS } from '../../services/masker/src/tags/testing/testKeys.ts';

/** What the sealed route answers instead of a masking: the content's bounds, the input, the identities' bounds. */
export type Refusal = 'content_too_long' | 'mask_input_refused' | 'too_many_identities';

export type Masking = {
    readonly text: string;
    /** The route's refusal of this text, or null: a refused text is no masking, counted apart and never scored. */
    readonly refused: Refusal | null;
    /** mask()'s result; null when the text was refused before the model read it. */
    readonly result: MaskResult | null;
    /** The spans of the final masking, over the clear text, each with its tag. */
    readonly spans: readonly MaskedSpan[];
    /** The model's spans over the clear text, as the windows gave them (every reading, two of one stretch both), before the gates; in order. */
    readonly model: readonly NerSpan[];
    readonly timings: MaskTimings | null;
    /** The names the write leaves in clear, by the ids of their canonicals: the identity's measures alone read them (pipeline/mask.ts). */
    readonly clearNames: readonly ClearName[];
};

export type MeasureOptions = {
    /** The text's id: its Tier 3 namespace is drawn from it. */
    readonly id: string;
    readonly clock?: () => number;
    /**
     * The identities known before this text and their types, keyed by their ids under `keys`: what the sealed route hands the masker of a
     * document's earlier pages (documents.real.ts gives the route's own).
     */
    readonly knownTypes?: ReadonlyMap<string, NameType>;
    /** The tag keys the identities are keyed under: the suites' TEST keys, or the route's own where a reading compares with the route. */
    readonly keys?: TagKeys;
    /** A project's privacy profile, to measure what it leaves in clear; none, the default the product runs. */
    readonly profile?: Profile;
    /** The cache of the document's session the text is a page of, as the call takes it (services/masker/src/calls/sessions.ts); none, alone. */
    readonly secondary?: SecondaryCache;
    /** The registry's generation the known types were read at, which the stamp carries; none, null. */
    readonly registryGeneration?: number;
};

/** A write's namespace bytes, a function of the text's id alone. */
const seeded = (id: string) => (n: number) => new Uint8Array(createHash('sha256').update(`namespace/${id}`).digest().subarray(0, n));

/** An offset of the escaped text as one of the clear text: the escape's inverse of what stands before it. */
function clearOffset(escaped: string, at: number): number {
    return unescapeLiterals(escaped.slice(0, at)).length;
}

export async function measure(text: string, ner: NerPort, options: MeasureOptions): Promise<Masking> {
    const none = { result: null, spans: [], model: [], timings: null, clearNames: [] };
    if (text.length > MAX_CONTENT_UNITS) return { text, refused: 'content_too_long', ...none };
    const product = productMaskDeps({
        keys: options.keys ?? TEST_KEYS, ner, random: seeded(options.id), rootGeneration: 0, knownTypes: options.knownTypes ?? new Map(), vetoes: NO_VETOES,
        profile: profileStamp(options.profile ?? DEFAULT_PROFILE), ...(options.secondary === undefined ? {} : { secondary: options.secondary }),
        ...(options.registryGeneration === undefined ? {} : { registryGeneration: options.registryGeneration }),
    });
    let given = '';
    let found: readonly NerSpan[] = [];
    const deps: MaskDeps = {
        ...product,
        findNames: async (port, escaped, signal) => {
            given = escaped;
            found = await product.findNames(port, escaped, signal);
            return found;
        },
        ...(options.clock === undefined ? {} : { clock: options.clock }),
    };
    let detailed: Awaited<ReturnType<typeof maskDetailed>>;
    try {
        detailed = await maskDetailed(text, deps, new AbortController().signal);
    } catch (error) {
        if (error instanceof MaskInputRefused) return { text, refused: 'mask_input_refused', ...none };
        throw error;
    }
    const model = given === text ? found : found.map((s) => ({ ...s, start: clearOffset(given, s.start), end: clearOffset(given, s.end) }));
    const { result, spans, timings, clearNames } = detailed;
    return { text, refused: routeRefusal(result), result, spans, model, timings, clearNames };
}

/** The route's refusal of a masking past what a row holds -- its anchors, its persons' lookup pairs, its URLs' writings --, by its own bound. */
export const routeRefusal = (result: Pick<MaskResult, 'anchors' | 'mentionLookup' | 'urlWritings'>): Refusal | null => (pastWriteBounds(result) ? 'too_many_identities' : null);
