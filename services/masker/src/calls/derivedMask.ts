// The call derived.mask: a text a model generated from masked text -- a brief, a type of the catalog, a record -- masked as its source
// was, before the core stores it or sends it to another model. The rules are pipeline/derived.ts's; the request and its members are
// DerivedMaskRequest's (packages/masker-wire). Its answer is a derived write, answered as a family's write is (calls/ingestMask.ts) with
// its provenance beside its stamp; it writes nothing to the registry, whose learning is the core's. Rule 0: of each source write it opens
// the forms alone (openFamilyForms), never the values' pieces nor their sub-key, so that nothing it reads or writes depends on a Tier 3
// value. Its scope is one Space, read from the columns before any key; a dictionary relabelled fails its tag (material_unauthentic)
// before a rule reads a word. Its bounds refuse before any key or work, since the rules read the source whole: content_too_long;
// source_too_large, in the public counts the core packs a source by, so that no value's length moves it; too_many_identities;
// dictionary_too_large. It logs nothing: its counts are the line's. A completion's source is read the same way (calls/completion.ts).

import {
    MAX_ENTITY_ANCHORS, MAX_SOURCE_DICTIONARY_BYTES, MAX_SOURCE_UNITS, MAX_SOURCE_WRITES, derivedNames, derivedProse,
    derivedSourceSize, type DerivedIdentity, type DerivedMaskAnswer, type KnownIdentity, type MaskingProfile, type RecordBinding, type Vetoes,
} from '../../../../packages/masker-wire/src/index.ts';
import { Buffer } from 'node:buffer';
import { timingSafeEqual } from 'node:crypto';
import { encodeBase64url } from '../../../../packages/anchor/src/index.ts';
import { CodecRefused, openFamilyForms, sealFamilyDictionary, sealRegistryValue, type FamilyContext } from '../codec/gbc1.ts';
import type { SelfWrap } from '../custody/types.ts';
import type { DisplayForm, NameType } from '../entities.ts';
import { stampText } from '../maskedBy.ts';
import { maskDerived, type DerivedResult, type DerivedText } from '../pipeline/derived.ts';
import { productMaskDeps } from '../pipeline/product.ts';
import { maskRefusal, withinModelBounds, type IngestCallDeps } from './ingestMask.ts';
import { forgetTagKeys, type TagKeys } from '../tags/keys.ts';
import { clearTextVocabulary, entryOf, maskedTextEntries, phrasesOfMasked, recordMacOf, type TextEntries } from '../tags/vocabulary.ts';
import { piecesOf, sourceKeyring } from './material.ts';
import { refused } from './refusal.ts';
import { openEpochKeyToSeal, openRootHeld } from './wraps.ts';

/** A write the source comes from, as the server's reader made it: its family, namespace and Space, and its dictionary's pieces as stored. */
export type DerivedSourceWriteCall = { readonly memoryId: string; readonly namespace: string; readonly space: string; readonly dictionary: readonly string[] };

export type DerivedMaskCall = {
    readonly workspace: string;
    readonly space: string;
    readonly family: string;
    readonly currentEpoch: number | undefined;
    readonly roots: readonly SelfWrap[];
    readonly epochKeys: readonly SelfWrap[];
    readonly sourceKeys: readonly SelfWrap[];
    readonly knownIdentities: readonly KnownIdentity[];
    /** The project's vetoes the core read beside the generation (packages/masker-wire, Vetoes). */
    readonly vetoes: Vetoes;
    /** The identity's published generation the core named, which a name saved does not move: what the stamp names. */
    readonly registryGeneration: number;
    /** The project's masking profile the core read beside it (packages/masker-wire, MaskingProfile): what the masking runs under and stamps. */
    readonly profile: MaskingProfile;
    readonly call: string;
    /** The source; its context, where there is one, a stretch of one of its texts (the reader's check); each text's MAC, its unit's entries. */
    readonly source: { readonly texts: readonly string[]; readonly writes: readonly DerivedSourceWriteCall[]; readonly context?: string }
        & { readonly macs: ReadonlyArray<readonly string[]>; readonly macOf: readonly number[]; readonly records?: readonly RecordBinding[] };
    readonly derived: readonly DerivedText[];
};

/**
 * What a completion's request adds to the source (calls/completion.ts): the masked question among its texts, the question's forms among
 * its forms -- its values read by nothing. None for a write's.
 */
export type Joined = { readonly texts: readonly string[]; readonly forms: readonly DisplayForm[] };

/** What the call's line reads of a derived masking: counts, never a value. */
export type DerivedMaskCounts = {
    readonly texts: number;
    readonly identifierNames: number;
    readonly sourceWrites: number;
    readonly sourceForms: number;
    readonly keptTags: number;
    readonly inventedTags: number;
    readonly nameForms: number;
    readonly namePieces: number;
    readonly sourceClear: number;
    readonly newTags: number;
    /** Identifiers that hold masked material, and those that hold a name kept in clear. */
    readonly maskedIdentifiers: number;
    readonly clearIdentifiers: number;
    readonly alone: number;
    readonly identities: number;
    readonly tier3: number;
    readonly forms: number;
    readonly pieces: number;
    readonly known: number;
    readonly redactedLarge: number;
    /** The keys of the names kept in clear over the derived texts, the identities only parts made, the personal values: counts, never a key. */
    readonly erasureKeys: number;
    readonly pieceKeys: number;
    readonly partIdentities: number;
    readonly personalValues: number;
    /** The entries of the derived texts' vocabularies, each text's counted once. */
    readonly vocabularyEntries: number;
};

/**
 * A derived text's vocabulary, as the core stores the text, but what only its source shows (vocabularyOf): prose, the entries of its masked
 * text with each stretch rule 2 keeps on the source's word a stop, the ids of its tags, and apart its long words' entries; a list, those of
 * the identifiers that hold neither masked material nor anything rule 2 keeps, each read as written, as the core stores one (no tag, no id).
 */
export function derivedVocabulary(keys: TagKeys, answered: DerivedResult['derived'][number], given: DerivedText, of: string | readonly boolean[]): TextEntries {
    if ('masked' in answered) return maskedTextEntries(keys, typeof of === 'string' ? of : answered.masked);
    const names = 'identifiers' in given ? given.identifiers : [];
    const entries = new Set<string>();
    answered.identifiers.forEach((_, i) => {
        if (Array.isArray(of) && of[i] === true) for (const entry of clearTextVocabulary(keys, names[i]!).entries) entries.add(entry);
    });
    return { vocabulary: { entries: [...entries].sort(), ids: [] }, uncounted: [] };
}

/**
 * The entries of a derived prose text its vocabulary leaves out: of the phrases rule 2 keeps, and of every long word. With the vocabulary,
 * every phrase and every word of the text as the core stores it, so that the text, read as a later call's source, is authenticated whole
 * (SourceMacs). The text read again only where it keeps something: else its own reading holds them.
 */
export function keptEntries(keys: TagKeys, answered: DerivedResult['derived'][number], of: string | readonly boolean[], read: TextEntries): string[] {
    if (!('masked' in answered)) return [];
    const whole = typeof of !== 'string' || of === answered.masked ? read : maskedTextEntries(keys, answered.masked);
    const counted = new Set(read.vocabulary.entries);
    return [...new Set([...whole.vocabulary.entries.filter((entry) => !counted.has(entry)), ...whole.uncounted])].sort();
}

/**
 * Every source text's phrases and long words, each an entry its unit's MAC lists, every word whatever its length: one with none is of a text
 * the core changed -- a name in clear added, which rule 2 would keep, or any word --, and the call is refused before any rule reads a word,
 * source_unauthentic. The entries vouch for the phrases and the long words alone, never for a tag or an id.
 */
export function authenticated(source: Pick<DerivedMaskCall['source'], 'texts' | 'macs' | 'macOf' | 'records'>, keys: TagKeys): void {
    const vouched = source.macs.map((entries) => new Set(entries));
    const made = new Map<string, string>();
    const bound = new Map((source.records ?? []).map((record) => [record.at, record] as [number, RecordBinding]));
    source.texts.forEach((text, i) => {
        // A typed record's lines by its own digest alone, over its record: another record's words or tags, or its lines in another order, are none of it.
        const record = bound.get(i);
        if (record !== undefined) {
            if (!timingSafeEqual(Buffer.from(recordMacOf(keys, record, text)), Buffer.from(record.mac))) refused('source_unauthentic');
            return;
        }
        const entries = vouched[source.macOf[i] as number] as ReadonlySet<string>;
        const { phrases, longWords } = phrasesOfMasked(text);
        for (const phrase of [...phrases, ...longWords]) {
            const entry = made.get(phrase) ?? entryOf(keys, phrase);
            made.set(phrase, entry);
            if (!entries.has(entry)) refused('source_unauthentic');
        }
    });
}

/**
 * The text a derived write's prose and its identifiers hold at the most, counted on the texts as written, the context with the prose. The
 * model reads each tag as a form, which can be longer than the tag: what it reads past this bound the call's budget stops.
 */
export function derivedBound(derived: readonly DerivedText[], context: string | undefined): void {
    // What the model reads of the prose and of the names, as the wire measures them, the core packing its writes by the same.
    const prose = derivedProse(context, derived.flatMap((d) => ('text' in d ? [d.text] : [])));
    const names = derivedNames(derived.flatMap((d) => ('identifiers' in d ? d.identifiers : [])));
    for (const text of [prose, names]) if (!withinModelBounds(text)) refused('content_too_long');
}

/**
 * The source's bounds before any key or work, the counts the core packs a source by: its texts' units, a request's question among them, and
 * its writes; and its dictionaries' bytes, read off their base64url texts, never decoded here, a guard no source within those counts reaches.
 */
export function sourceBound(source: Pick<DerivedMaskCall['source'], 'texts' | 'writes'>, joined: Joined): void {
    const { units, writes, dictionaryBytes } = derivedSourceSize({ texts: [...source.texts, ...joined.texts], writes: source.writes });
    if (units > MAX_SOURCE_UNITS || writes > MAX_SOURCE_WRITES || dictionaryBytes > MAX_SOURCE_DICTIONARY_BYTES) refused('source_too_large');
}

/**
 * The material's scope before any key: one Space, the call's -- every source write, every wrap that opens one and every wrap to seal with.
 * Another Space's write, with its own Space's wraps, would put its forms in this Space's dictionary, where an entity of that Space alone
 * must never rehydrate, even on a call of a core in error. A source of several Spaces is a completion's alone.
 */
function scoped(call: DerivedMaskCall): void {
    if (call.source.writes.some((w) => w.space !== call.space) || call.epochKeys.some((w) => w.space !== call.space) || call.sourceKeys.some((w) => w.space !== call.space)) refused('material_scope_mismatch');
}

/**
 * Every form of each source write, its values' pieces never opened -- a derived write's sources named beside it, whose forms it does not copy
 * --: each write under the wrap of its Space and of its pieces' epoch, a key a call opens once. A form past its family's cap, held as too_long,
 * is no form to find: such a name is the model's reading's to tag.
 */
export function sourceForms(call: SourceCall, deps: Pick<IngestCallDeps, 'custody'>): DisplayForm[] {
    return sourceOpened(call, deps, (key, context, bytes) => openFamilyForms(key, context, bytes).flatMap((f) => (f.form === null ? [] : [{ id: f.id, form: f.form }])));
}

/** What a call names of its source: its workspace, the keys of its Spaces and its writes. */
export type SourceCall = Pick<DerivedMaskCall, 'workspace' | 'sourceKeys'> & { readonly source: Pick<DerivedMaskCall['source'], 'writes'> };

/** What `open` reads of each source write's dictionary, under its Space's key, the keys forgotten after; a dictionary of no form, material_unauthentic. */
export function sourceOpened<T>(call: SourceCall, deps: Pick<IngestCallDeps, 'custody'>,
    open: (key: Uint8Array, context: FamilyContext, bytes: readonly Uint8Array[], write: DerivedSourceWriteCall) => readonly T[]): T[] {
    const keyring = sourceKeyring(deps.custody, call.workspace, call.sourceKeys);
    try {
        const opened: T[] = [];
        for (const write of call.source.writes) {
            const { bytes, epoch } = piecesOf(write.dictionary);
            const key = keyring.keyOf(write.space, epoch);
            try {
                opened.push(...open(key, { workspace: call.workspace, space: write.space, family: write.memoryId, namespace: write.namespace }, bytes, write));
            } catch (error) {
                if (error instanceof CodecRefused) refused('material_unauthentic');
                throw error;
            }
        }
        return opened;
    } finally {
        keyring.forget();
    }
}

export async function derivedMask(call: DerivedMaskCall, deps: IngestCallDeps, signal: AbortSignal): Promise<{ readonly answer: DerivedMaskAnswer; readonly counts: DerivedMaskCounts }> {
    scoped(call);
    derivedBound(call.derived, call.source.context);
    sourceBound(call.source, { texts: [], forms: [] });
    const turn = await deps.turns.take(signal);
    try {
        return await masking(call, deps, signal);
    } finally {
        turn();
    }
}

async function masking(call: DerivedMaskCall, deps: IngestCallDeps, signal: AbortSignal): Promise<{ readonly answer: DerivedMaskAnswer; readonly counts: DerivedMaskCounts }> {
    const { workspace, space, family } = call;
    const { keys, generation } = openRootHeld(deps.custody, workspace, call.roots);
    try {
        authenticated(call.source, keys);
        const { key, epoch } = openEpochKeyToSeal(deps.custody, workspace, space, call.epochKeys, call.currentEpoch);
        try {
            const forms = sourceForms(call, deps);
            const knownTypes = new Map<string, NameType>(call.knownIdentities.map((k) => [k.id, k.type]));
            const texts = call.source.texts;
            const result: DerivedResult = await maskDerived({ texts, forms, ...(call.source.context === undefined ? {} : { context: call.source.context }) }, call.derived,
                productMaskDeps({ keys, ner: deps.ner, random: deps.random, rootGeneration: generation, knownTypes, vetoes: call.vetoes, registryGeneration: call.registryGeneration, profile: call.profile }),
                signal).catch((error: unknown) => maskRefusal(error, signal));
            if (result.anchors.length > MAX_ENTITY_ANCHORS) refused('too_many_identities');
            let pieces: Uint8Array[] = [];
            try {
                pieces = sealFamilyDictionary(key, epoch, { workspace, space, family, namespace: result.namespace }, result.dictionary, result.shape, deps.random);
            } catch (error) {
                // Any refusal of the codec at the seal is the call's, of the closed set, never a failure of the masker's (codec/refusal.ts):
                // the derived write's own writings are bound before it (pipeline/derived.ts), the pieces' count is met here.
                if (error instanceof CodecRefused) refused('dictionary_too_large');
                throw error;
            }
            const values = result.identities.map((identity) => ({
                id: identity.id,
                blob: encodeBase64url(sealRegistryValue(key, epoch, { workspace, space, entity: identity.id }, identity.canonical, deps.random)),
            }));
            const identities: DerivedIdentity[] = result.identities.map((i) => ({ id: i.id, class: i.class, type: i.type, commitment: i.commitment, partsOnly: i.partsOnly,
                ...(i.words === undefined ? {} : { words: i.words }) }));
            const answer: DerivedMaskAnswer = {
                derived: result.derived.map((d, i) => {
                    const read = derivedVocabulary(keys, d, call.derived[i]!, result.vocabularyOf[i]!);
                    return { ...d, vocabulary: read.vocabulary, keptEntries: keptEntries(keys, d, result.vocabularyOf[i]!, read) };
                }),
                namespace: result.namespace,
                anchors: result.anchors,
                identities,
                tier3Tags: result.tier3Tags,
                dictionary: pieces.map((piece) => encodeBase64url(piece)),
                values,
                epoch,
                maskedBy: stampText(result.maskedBy),
                provenance: { call: call.call, sources: call.source.writes.map((w) => ({ memoryId: w.memoryId, namespace: w.namespace })) },
                redactedLarge: result.counts.redactedLarge,
            };
            const c = result.counts;
            return {
                answer,
                counts: {
                    texts: c.texts, identifierNames: c.identifiers, sourceWrites: call.source.writes.length, sourceForms: forms.length, keptTags: c.kept,
                    inventedTags: c.invented, nameForms: c.matched, namePieces: c.pieces, sourceClear: c.sourceClear, newTags: c.masked + c.sharedPieces + c.sharedForms,
                    maskedIdentifiers: c.holdsMasked, clearIdentifiers: c.holdsClear, alone: c.alone, identities: identities.length, tier3: result.dictionary.tier3.length,
                    forms: result.dictionary.forms.length, pieces: pieces.length, known: knownTypes.size, redactedLarge: c.redactedLarge,
                    erasureKeys: new Set(result.derived.flatMap((d) => d.erasureKeys)).size, pieceKeys: new Set(result.derived.flatMap((d) => d.pieceKeys)).size,
                    partIdentities: identities.filter((i) => i.partsOnly).length, personalValues: result.tier3Tags.filter((m) => m.personal).length,
                    vocabularyEntries: answer.derived.reduce((n, d) => n + d.vocabulary.entries.length, 0),
                },
            };
        } finally {
            key.fill(0);
        }
    } finally {
        forgetTagKeys(keys);
    }
}
