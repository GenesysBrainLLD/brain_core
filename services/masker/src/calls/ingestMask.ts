// The call ingest.mask: the envelope admitted, its root and its Space's current
// epoch key opened under its scope, the clear text through mask(), and nothing out but what the core may hold -- the masked text, its
// anchors, ml1_ pairs and URL writings, the family's dictionary and each identity's canonical sealed under the Space's current epoch (gbc/1), the
// identities without their canonicals, the keys of the names the profile leaves in clear, each Tier 3 tag marked personal or not, the
// stamp, F and the digest of the envelope's key. No statement and no table: what it needs arrives in the call, and no value is written
// but through the family's commit. A refusal is one code, never what the model said or the text held: the content past
// its units before a rule or the model reads a word and before the model's turn (calls/turns.ts), the dictionary past MAX_PIECES, and
// mask()'s failures (maskRefusal). A document's page names its session (calls/sessions.ts): its cache, emptied where the project's
// erasure mark moved, serves the second reading, and ends with the page the core marks last. Every masking names the identity's
// published generation the core read, which a name saved does not move, and the stamp carries it (maskedBy.ts); ingestMask.test.ts holds each rule.

import {
    MAX_CONTENT_UNITS, MAX_ENTITY_ANCHORS, MAX_MENTION_LOOKUP_PAIRS, MAX_URL_WRITINGS, LIST_MOST, RECORD_ISSUES_MOST, contractStretches, escapedOffset, recordLines, renderRecords, renderedParts, selectorOf, unescapedLines, valueHolds,
    type ContractStretch, type CopiedMaterial, type IngestMaskAnswer, type IngestMaskRequest, type MaskSession, type RecordIssue, type FieldType, type RecordRefusal, type Tier3Mark, type TypedContract, type ValueStretch, type WireIdentity,
} from '../../../../packages/masker-wire/src/index.ts';
import { parseTags, tagAt, type ParsedTag } from '../../../../packages/gbtag/src/index.ts';
import { encodeBase64url } from '../../../../packages/anchor/src/index.ts';
import { CodecRefused, sealFamilyDictionary, sealRegistryValue, shapeOf, type Random } from '../codec/gbc1.ts';
import type { Clock } from '../custody/cache.ts';
import type { Custody } from '../custody/custody.ts';
import type { SelfWrap } from '../custody/types.ts';
import { admitIngest, type AdmissionContext } from '../envelope/admission.ts';
import { maskedOf, type IngestPayload } from '../envelope/payload.ts';
import { idempotencyFingerprint, idempotencyKeyDigest } from '../envelope/fingerprint.ts';
import { stampText } from '../maskedBy.ts';
import { NerRefused, NerTimedOut, NerUnavailable, type NerPort } from '../ner/port.ts';
import { contentTokens, MAX_MODEL_TOKENS } from '../ner/tokens.ts';
import { type CopiedValue, mask, maskInStretches, MaskInputRefused, type MaskResult } from '../pipeline/mask.ts';
import { productMaskDeps } from '../pipeline/product.ts';
import { keyEntries, type KeysToWrite, readRows } from '../pipeline/recordKeys.ts';
import { forgetTagKeys } from '../tags/keys.ts';
import { maskedTextEntries, recordMacOf } from '../tags/vocabulary.ts';
import { openEpochKeyToSeal, openRootHeld } from './wraps.ts';
import { madeText, madeValues, type MadeValue } from './copies.ts';
import { MaskerRefused, refused } from './refusal.ts';
import type { Sessions } from './sessions.ts';
import { waitedFor, type CallTime, type Turns } from './turns.ts';

export type IngestCallDeps = {
    readonly custody: Custody;
    readonly clock: Clock;
    /** The model's port; the server's gives a page's call one paced by its time (calls/turns.ts, gatedPort). */
    readonly ner: NerPort & { readonly paced?: (time: CallTime) => NerPort };
    readonly random: Random;
    /** The model's turns, the server's one set of them. */
    readonly turns: Turns;
    /** The documents' sessions, the server's one table of them. */
    readonly sessions: Sessions;
    /** A page's call's time, where its server gives one: its requests to the model paced by it, and what it waited for its turn. */
    readonly time?: CallTime;
};

/** What the server's reader made of the wire's request: the wraps' bytes read, and the context as far as it could be. */
export type IngestMaskCall = Omit<IngestMaskRequest, 'context' | 'roots' | 'epochKeys'> & {
    readonly context: AdmissionContext & { readonly currentEpoch: number | undefined };
    readonly roots: readonly SelfWrap[];
    readonly epochKeys: readonly SelfWrap[];
};

/** What the call's line reads of a masking: counts, never a value. */
export type IngestMaskCounts = {
    readonly identities: number;
    readonly tier3: number;
    readonly forms: number;
    readonly pieces: number;
    readonly proposed: number;
    readonly known: number;
    readonly redactedLarge: number;
    /** What stays in clear for the masking's own rules: a name that lost to a value, a value of no canonical. */
    readonly residue: number;
    readonly emptyCanonical: number;
    /** The keys of the names the profile left in clear, and the Tier 3 tags a person's by their category: counts, never a key. */
    readonly erasureKeys: number;
    readonly pieceKeys: number;
    readonly personalValues: number;
    /** The texts the second reading asked, and how many went to the model: the rest the document's session's cache answered. */
    readonly secondTexts: number;
    readonly secondSent: number;
    /** The masked text's vocabulary: its entries and its ids. */
    readonly vocabularyEntries: number;
    readonly vocabularyIds: number;
};

/**
 * What the engine says of a pattern whose backtrack stack ran out on a text this long, the card's on "1 " past 6 million characters,
 * the same at every try: so a refusal that lasts, where a throw would be the route's 503 to try again for ever.
 */
const STACK_EXHAUSTED = 'Maximum call stack size exceeded';

/** What mask() rejects with, as the channel says it. An abort anywhere is the call's budget run out; the model's own timeout is the adapter's. A derived text's masking reads it too (calls/derivedMask.ts). */
export function maskRefusal(error: unknown, signal: AbortSignal): never {
    if (error instanceof RangeError && error.message === STACK_EXHAUSTED) refused('content_too_complex');
    if (error instanceof MaskInputRefused) refused('mask_input_refused');
    if (error instanceof NerRefused) refused('ner_refused');
    if (signal.aborted) refused('deadline_passed');
    if (error instanceof NerTimedOut) refused('ner_timeout');
    if (error instanceof NerUnavailable) refused('ner_unavailable');
    throw error;
}

/** Whether a write's lists pass what a row holds (packages/masker-wire): its anchors, its persons' lookup pairs, its URLs' writings. */
export function pastWriteBounds(result: Pick<MaskResult, 'anchors' | 'mentionLookup' | 'urlWritings'>): boolean {
    return result.anchors.length > MAX_ENTITY_ANCHORS || result.mentionLookup.length > MAX_MENTION_LOOKUP_PAIRS || result.urlWritings.length > MAX_URL_WRITINGS;
}

/**
 * A write's identities as the wire names them, each one's value sealed under the Space's epoch for its entity: what every write the masker
 * seals carries beside its dictionary -- a page's, a turn's, a fact's --, prepared in one place.
 */
export function sealedIdentities(key: Uint8Array, epoch: number, scope: { readonly workspace: string; readonly space: string },
    identities: ReadonlyArray<Omit<WireIdentity, 'partsOnly'> & { readonly canonical: string; readonly unsettled?: true }>, random: Random): { readonly identities: WireIdentity[]; readonly values: Array<{ readonly id: string; readonly blob: string }> } {
    return {
        identities: identities.map((i) => ({ id: i.id, class: i.class, type: i.type, commitment: i.commitment, ...(i.words === undefined ? {} : { words: i.words }),
            ...(i.unsettled === true ? { partsOnly: true as const } : {}) })),
        values: identities.map((i) => ({ id: i.id, blob: encodeBase64url(sealRegistryValue(key, epoch, { ...scope, entity: i.id }, i.canonical, random)) })),
    };
}

/**
 * The dictionary's pieces, its forms then its values (docs/architecture/formats/codec.md), each as wide as the page's masked text makes it, or the refusal that
 * lasts: a page whose tags stand so often that their slots pass MAX_PIECES pieces is dictionary_too_large, whatever its values say.
 */
export function sealDictionary(result: MaskResult, key: Uint8Array, epoch: number, scope: { readonly workspace: string; readonly space: string; readonly family: string }, random: Random): Uint8Array[] {
    try {
        return sealFamilyDictionary(key, epoch, { ...scope, namespace: result.namespace }, result.dictionary, shapeOf([result.masked], result.namespace, true), random);
    } catch (error) {
        if (error instanceof CodecRefused && error.code === 'too_many_pieces') refused('dictionary_too_large');
        throw error;
    }
}

export async function ingestMask(call: IngestMaskCall, deps: IngestCallDeps, signal: AbortSignal): Promise<{ readonly answer: IngestMaskAnswer; readonly counts: IngestMaskCounts }> {
    const admitted = admitIngest(call, { custody: deps.custody, clock: deps.clock });
    return maskWithoutEnvelope({
        workspace: admitted.workspace, space: admitted.space, idempotencyKey: admitted.idempotencyKey, operation: admitted.header.op, payload: admitted.payload, copies: admitted.copies,
        roots: call.roots, epochKeys: call.epochKeys, currentEpoch: call.context.currentEpoch, knownIdentities: call.knownIdentities, vetoes: call.vetoes,
        registryGeneration: call.registryGeneration, profile: call.profile, ...(call.session === undefined ? {} : { session: call.session }),
        ...(call.contract === undefined ? {} : { contract: call.contract }),
        ...(call.copied === undefined ? {} : { copied: call.copied }),
    }, deps, signal);
}

/** A masking's input, an envelope's or the edge's: the scope, the key, the operation and the payload, and what the core carried for them. */
export type MaskingInput = {
    readonly workspace: string;
    readonly space: string;
    readonly idempotencyKey: string;
    readonly operation: string;
    readonly payload: IngestPayload;
    /**
     * The tags the payload copies, read off its body once -- held to the envelope's header (admission.ts), named to the core's admission by
     * the edge (edge/work.ts) --, never the client's word alone: what madeWrite makes values of, reading no tag of the payload again.
     */
    readonly copies: readonly string[];
    readonly roots: readonly SelfWrap[];
    readonly epochKeys: readonly SelfWrap[];
    readonly currentEpoch: number | undefined;
    readonly knownIdentities: IngestMaskCall['knownIdentities'];
    /** The project's vetoes the core read beside the generation (packages/masker-wire, Vetoes). */
    readonly vetoes: IngestMaskCall['vetoes'];
    /** The identity's published generation the core named, which a name saved does not move: what the stamp names. */
    readonly registryGeneration: number;
    /** The project's masking profile the core handed the call: what the masking runs under and stamps. */
    readonly profile: IngestMaskCall['profile'];
    /** The document's session the write is a page of; none, the write is masked alone. */
    readonly session?: MaskSession;
    /** A typed write's contract, its version's the core read by the header's selector; none for a text. */
    readonly contract?: TypedContract;
    /** What the core read for the tags the write copies (packages/masker-wire, copies.ts); none, a tag it holds is made no value. */
    readonly copied?: CopiedMaterial;
};

/** Where a made value stands in a text of the write: its stretch, the tag it was, and whether that is a Tier 3 tag's. */
type Made = { readonly start: number; readonly end: number; readonly tag: string; readonly tier3: boolean };

/**
 * A write with each tag it copies made its value (calls/copies.ts): its content, or its records with each string and list item so made,
 * and where each made value stands, by the record's place, its field and its part, 0 for a value that is no list; else tag_not_readable,
 * a typed write's issues each path whose value holds a tag none was made for, never a value.
 */
function madeWrite(input: MaskingInput, custody: Custody): {
    readonly content: string; readonly records: Array<Readonly<Record<string, unknown>>> | null; readonly made: ReadonlyMap<string, readonly Made[]>;
} {
    const { content, typed } = input.payload;
    const tags = input.copies;
    if (tags.length === 0) return { content, records: typed === undefined ? null : [...typed.records], made: new Map() };
    const { values, unread } = madeValues(tags, input.copied, custody, input.workspace);
    if (unread.length > 0) {
        const kept = new Set(unread);
        const holds = (text: unknown): boolean => typeof text === 'string' && parseTags(text).some((t) => kept.has(text.slice(t.start, t.end)));
        const declared = new Set(input.contract?.fields.map((field) => field.name));
        const issues = (typed?.records ?? []).flatMap((record, i) => Object.entries(record).flatMap(([field, value], place) => (Array.isArray(value)
            ? value.flatMap((item, k) => (holds(item) ? [memberRefused(i, place, field, declared, 'copied_tag', k)] : []))
            : holds(value) ? [memberRefused(i, place, field, declared, 'copied_tag')] : [])));
        throw new MaskerRefused('tag_not_readable', null, issues.length === 0 ? null : issues.slice(0, RECORD_ISSUES_MOST));
    }
    const made = new Map<string, readonly Made[]>();
    const madeOf = (text: string, at: string, values: ReadonlyMap<string, MadeValue>): string => {
        const out = madeText(text, values);
        if (out.made.length > 0) made.set(at, out.made);
        return out.text;
    };
    const records = typed === undefined ? null : typed.records.map((record, i) => Object.fromEntries(Object.entries(record).map(([field, value]) => [field,
        typeof value === 'string' ? madeOf(value, `${i}/${field}/0`, values)
            : Array.isArray(value) ? value.map((item, k) => (typeof item === 'string' ? madeOf(item, `${i}/${field}/${k}`, values) : item)) : value])));
    return { content: madeOf(content, 'content', values), records, made };
}

/**
 * The marks of a masking whose made Tier 3 values each stand masked as one tag of the write's own: that tag copies the one it was made of,
 * a person's as another write's value is held (calls/facts.ts), each source copied once and each tag copying one -- the erasure's lineage.
 */
function copyingMarks(marks: readonly Tier3Mark[], namespace: string, made: readonly Made[], masked: ReadonlyArray<string | null>): Tier3Mark[] {
    const copies = new Map<string, string>();
    const sources = new Set<string>();
    made.forEach((value, i) => {
        const slice = masked[i];
        const tag = slice === null || slice === undefined ? null : tagAt(slice, 0);
        if (!value.tier3 || tag === null || tag.end !== slice!.length || tag.kind !== 'tier3' || tag.namespace !== namespace) return;
        if (copies.has(slice!) || sources.has(value.tag)) return;
        copies.set(slice!, value.tag);
        sources.add(value.tag);
    });
    return marks.map((mark) => (copies.has(mark.tag) ? { tag: mark.tag, personal: true, copies: copies.get(mark.tag)! } : mark));
}

/**
 * A record's member as a refusal names it (RecordRefusal): a field its contract declares by its name, a list's item by its place after it;
 * any other member by its record's path and its place among the record's members, never as written, as every refusal names an
 * unknown name.
 */
function memberRefused(i: number, place: number, member: string, declared: { has(name: string): boolean }, code: RecordIssue, item?: number): RecordRefusal {
    if (!declared.has(member)) return { path: `/records/${i}`, code, position: place };
    return { path: item === undefined ? `/records/${i}/${member}` : `/records/${i}/${member}/${item}`, code };
}

/**
 * A typed write's records held to their contract, its fields' defaults taken where a record leaves one out: each value of its field's kind,
 * each required field stated, no field the contract does not hold; else records_invalid, each refused value's path and why, never the value.
 */
export function heldRecords(records: ReadonlyArray<Readonly<Record<string, unknown>>>, contract: TypedContract): Array<Readonly<Record<string, unknown>>> {
    const issues: RecordRefusal[] = [];
    const named = new Map(contract.fields.map((field) => [field.name, field] as const));
    const held = records.map((record, i) => {
        for (const [place, name] of Object.keys(record).entries()) if (!named.has(name)) issues.push(memberRefused(i, place, name, named, 'unknown_field'));
        const out: Record<string, unknown> = {};
        for (const field of contract.fields) {
            if (Object.hasOwn(record, field.name)) {
                if (valueHolds(field.type, record[field.name])) out[field.name] = record[field.name];
                else issues.push({ path: `/records/${i}/${field.name}`, code: 'kind' });
            } else if (field.required) issues.push({ path: `/records/${i}/${field.name}`, code: 'required' });
            else if (field.default !== undefined) out[field.name] = field.default;
        }
        // A record its defaults leave with no line -- no value, or an empty list alone -- states nothing: refused by its ordinal.
        if (recordLines(out, contract.fields).text === '' && !issues.some((issue) => issue.path === `/records/${i}` || issue.path.startsWith(`/records/${i}/`))) issues.push({ path: `/records/${i}`, code: 'empty' });
        return out;
    });
    if (issues.length > 0) throw new MaskerRefused('records_invalid', null, issues.slice(0, RECORD_ISSUES_MOST));
    return held;
}

/**
 * A typed write's records as its masking wrote them, and where each starts in the masked text: each value its own stretch of it, which no
 * tag crosses, what stands around a value being the contract's and no reading's (pipeline/spans.ts, besideWords); a number or a boolean the
 * masking left as written kept of its kind. The masked text is their rendering.
 */
function maskedRecords(held: ReadonlyArray<Readonly<Record<string, unknown>>>, contract: TypedContract, stretches: ReturnType<typeof renderRecords>['stretches'],
    masked: ReadonlyArray<string | null>): { readonly records: Array<Readonly<Record<string, unknown>>>; readonly at: readonly number[] } {
    let at = 0;
    const records = held.map((record, i) => {
        const own: Record<string, unknown> = {};
        for (const field of contract.fields) {
            if (!Object.hasOwn(record, field.name)) continue;
            const parts = stretches[i]!.filter((s) => s.field === field.name).map(() => masked[at++]!);
            const value = record[field.name];
            // Each value as it was written, its rendering's continuation taken (unescapedLines).
            const read = parts.map(unescapedLines);
            own[field.name] = Array.isArray(value) ? read : typeof value === 'string' || parts[0] !== renderedParts(value)[0] ? read[0] : value;
        }
        return own;
    });
    return { records, at: renderRecords(contract.typeName, records, contract.fields).starts };
}

/**
 * Whether a text holds the bounds a question, a derived write and a completion keep, its units and the model's tokens as written
 * (MAX_MODEL_TOKENS, what one call's masking was measured for). A page is bounded by its units alone: the model reads it in its windows
 * (ner/windows.ts), the masking reads it whole, and its call's time bounds the rest (calls/turns.ts).
 */
export const withinModelBounds = (text: string): boolean => text.length <= MAX_CONTENT_UNITS && contentTokens(text) <= MAX_MODEL_TOKENS;

/**
 * The masking itself, with no envelope: the content's bound, the model's turn, and the work in it, a text it cannot take refused by its
 * member. The envelope's call admits its envelope first; the edge (services/masker/src/edge/) reads its clear body on TLS under the
 * request's scope.
 */
export const maskWithoutEnvelope = (input: MaskingInput, deps: IngestCallDeps, signal: AbortSignal): Promise<{ readonly answer: IngestMaskAnswer; readonly counts: IngestMaskCounts }> =>
    maskedOf('ingest', input.payload.typed === undefined ? { content: input.payload.content } : { records: input.payload.typed.records }, maskedWrite(input, deps, signal));

async function maskedWrite(input: MaskingInput, deps: IngestCallDeps, signal: AbortSignal): Promise<{ readonly answer: IngestMaskAnswer; readonly counts: IngestMaskCounts }> {
    const { typed } = input.payload;
    // A typed write: its contract the one its header's selector named, its records held to it, its content the text they render.
    if (typed !== undefined && (input.contract === undefined || input.contract.typeId !== typed.type.id || input.contract.version !== typed.type.version)) refused('selector_mismatch');
    // A list past its bound refused by its field's path before any copy in it is read, as its contract refuses it after (valueHolds).
    const declared = new Set(input.contract?.fields.map((field) => field.name));
    const long = (typed?.records ?? []).flatMap((record, i) => Object.entries(record).flatMap(([field, value], place) => (Array.isArray(value) && value.length > LIST_MOST
        ? [memberRefused(i, place, field, declared, 'kind')] : [])));
    if (long.length > 0) throw new MaskerRefused('records_invalid', null, long.slice(0, RECORD_ISSUES_MOST));
    // The tags the write copies made their values, or the write refused, before its records are held to their contract or its text bounded.
    const made = madeWrite(input, deps.custody);
    const held = made.records === null ? null : heldRecords(made.records, input.contract!);
    const rendered = held === null ? null : renderRecords(input.contract!.typeName, held, input.contract!.fields);
    const content = rendered?.text ?? made.content;
    if (content.length > MAX_CONTENT_UNITS) refused('content_too_long');
    const turn = await waitedFor(deps.time, () => deps.turns.take(signal));
    try {
        return await masking(input, deps, signal, held === null || rendered === null ? null : { held, rendered, contract: input.contract! }, { content, made: made.made });
    } finally {
        turn();
    }
}

/**
 * Each value of a typed write by its record's parts as renderRecords wrote them, in their order: a field's value or a list's item, its place
 * in the list, and its path, as a refusal names it.
 */
function valuesOf(typed: Typed): Array<{ readonly part: ValueStretch; readonly i: number; readonly j: number; readonly value: unknown; readonly path: string }> {
    return typed.rendered.stretches.flatMap((parts, i) => {
        const seen = new Map<string, number>();
        return parts.map((part) => {
            const j = seen.get(part.field) ?? 0;
            seen.set(part.field, j + 1);
            const value = typed.held[i]![part.field];
            return { part, i, j, value, path: Array.isArray(value) ? `/records/${i}/${part.field}/${j}` : `/records/${i}/${part.field}` };
        });
    });
}

/**
 * The stretches of the made values in the text the masking reads, each with what it was made of: a content's where it stands; a typed
 * write's in its part (valuesOf), with its path.
 */
function madeStretches(made: ReadonlyMap<string, readonly Made[]>, typed: Typed | null): Array<Made & { readonly path?: string }> {
    if (typed === null) return [...made.get('content') ?? []];
    return valuesOf(typed).flatMap(({ part, i, j, value, path }) => {
        // Its interval in its value, mapped to its rendering's (escapedLines): two units more for each line's end before it.
        const text = Array.isArray(value) ? String(value[j]) : typeof value === 'string' ? value : '';
        return (made.get(`${i}/${part.field}/${j}`) ?? []).map((m) => ({ ...m, start: part.start + escapedOffset(text, m.start), end: part.start + escapedOffset(text, m.end), path }));
    });
}

/** The word by which a record's writer names itself in its key: the core's own, which reads it there in any case (storeReads.ts, keysSelf). */
const SELF = 'self';

/**
 * What a typed write's text writes that is nobody's datum: its contract's words, and `self` in a field of the key. Under a tag, two writers' words
 * of themselves would be one thing's.
 */
const wordsOf = (typed: Typed): ContractStretch[] => [...contractStretches(typed.rendered), ...valuesOf(typed).flatMap(({ part, j, value }): ContractStretch[] => {
    const written = Array.isArray(value) ? value[j] : value;
    return typed.contract.key?.some(({ field }) => field === part.field) === true && typeof written === 'string' && written.trim() === SELF
        ? [{ start: part.start, end: part.end, inValue: true }] : [];
})];

/** The kinds of field that hold words: a number, a sum, a day and a yes or no hold none, whatever they write. */
const OF_WORDS: ReadonlySet<FieldType> = new Set<FieldType>(['string', 'entity', 'identifier', 'list']);

/**
 * What a typed write's key is written by (pipeline/recordKeys.ts): each value of its fields once, with its places in the text the masking reads,
 * the type's rows' own, and where the records' values of words stand. Left as its record reads it, a value that a copied tag made, one whose lines
 * its rendering marks, and SELF, which in another case may be a surname.
 */
function keysOf(typed: Typed, copied: ReadonlyArray<{ readonly start: number; readonly end: number }>, rows: KeysToWrite['rows']): KeysToWrite {
    const values = new Map<string, { readonly field: string; readonly value: string; readonly at: number[] }>();
    for (const { part, j, value } of valuesOf(typed)) {
        const written = typed.rendered.text.slice(part.start, part.end);
        if (!rows.has(part.field) || written !== (Array.isArray(value) ? value[j] : value) || written.trim().toLowerCase() === SELF
            || copied.some((c) => c.start < part.end && c.end > part.start)) continue;
        const place = `${part.field}: ${written}`;
        const known = values.get(place) ?? { field: part.field, value: written, at: [] };
        values.set(place, known);
        known.at.push(part.start);
    }
    const kinds = new Map(typed.contract.fields.map((field) => [field.name, field.type]));
    const words = valuesOf(typed).flatMap(({ part }) => (OF_WORDS.has(kinds.get(part.field)!) ? [{ start: part.start, end: part.end, key: rows.has(part.field) }] : []));
    return { values: [...values.values()], rows, words };
}

/** A tag's type, of a name or of a value; none of a card's or of a person pending. */
const typeOf = (tag: ParsedTag): string | null => (tag.kind === 'tier12' || tag.kind === 'tier3' ? tag.type : null);

/**
 * Whether a made value stands masked again where it stood: one tag of its type, a Tier 3 value's of the write's namespace as every one a
 * masking writes, which copies it (copyingMarks), or its identity's under the type its project holds it under by now, `known`, or this write
 * gives it; or a name inside one name of its type or of that one, a longer name read whole. Else some is in clear.
 */
function maskedAgain(value: Made, masked: string | null, within: string | null, known: ReadonlyMap<string, string>): boolean {
    const of = tagAt(value.tag, 0)!;
    const one = masked === null ? null : tagAt(masked, 0);
    if (one !== null && one.end === masked!.length && (typeOf(one) === typeOf(of) || (one.kind === 'tier12' && of.kind === 'tier12' && one.id === of.id))) return true;
    const holding = within === null ? null : tagAt(within, 0);
    return of.kind === 'tier12' && holding !== null && [typeOf(of), known.get(of.id)].includes(typeOf(holding) ?? undefined);
}

/** A typed write's records held to their contract, and the text they render with each value's stretch. */
type Typed = { readonly held: ReadonlyArray<Readonly<Record<string, unknown>>>; readonly rendered: ReturnType<typeof renderRecords>; readonly contract: TypedContract };

/** The call's work in its turn: the root and the epoch key opened, the text masked, the dictionary and the values sealed. */
async function masking(input: MaskingInput, deps: IngestCallDeps, signal: AbortSignal, typed: Typed | null,
    write: { readonly content: string; readonly made: ReadonlyMap<string, readonly Made[]> }): Promise<{ readonly answer: IngestMaskAnswer; readonly counts: IngestMaskCounts }> {
    const { workspace, space, idempotencyKey, payload } = input;
    const { keys, generation } = openRootHeld(deps.custody, workspace, input.roots);
    try {
        const { key, epoch } = openEpochKeyToSeal(deps.custody, workspace, space, input.epochKeys, input.currentEpoch);
        try {
            const knownTypes = new Map(input.knownIdentities.map((k) => [k.id, k.type]));
            // The session's cache, in the model's turn: emptied first where the project's erasure mark moved since the session's last page.
            const secondary = input.session === undefined ? undefined : deps.sessions.take(workspace, space, input.session);
            const ner = deps.time === undefined || deps.ner.paced === undefined ? deps.ner : deps.ner.paced(deps.time);
            const maskDeps = productMaskDeps({
                keys, ner, random: deps.random, rootGeneration: generation, knownTypes, vetoes: input.vetoes, registryGeneration: input.registryGeneration, profile: input.profile,
                ...(secondary === undefined ? {} : { secondary }),
            });
            // A typed write's text masked once, each value its stretch of it: the records the answer carries are the masked text's own parts.
            // Each made value a stretch too, its interval one span of its tag's type, or of the one its project holds its name under by now, in the one
            // masking, whatever the words glued to it read as (pipeline/spans.ts, withCopies): where a Tier 3 value stands as one tag of the write's, that tag copies it.
            const fields = typed === null ? [] : typed.rendered.stretches.flat();
            const copied = madeStretches(write.made, typed);
            const intervals = copied.flatMap((value): CopiedValue[] => {
                const of = tagAt(value.tag, 0);
                if (of?.kind === 'tier3') return [{ start: value.start, end: value.end, type: of.type }];
                return of?.kind === 'tier12' ? [{ start: value.start, end: value.end, type: knownTypes.get(of.id) ?? of.type, id: of.id }] : [];
            });
            const rows = new Map((typed?.contract.key ?? []).map((key) => [key.field, readRows(keys, key)]));
            const stretched = typed === null && copied.length === 0 ? null
                : await maskInStretches(write.content, [...fields, ...copied], maskDeps, signal, intervals, typed === null ? [] : wordsOf(typed),
                    typed === null ? undefined : keysOf(typed, copied, rows)).catch((error: unknown) => maskRefusal(error, signal));
            const result = stretched?.result ?? await mask(write.content, maskDeps, signal).catch((error: unknown) => maskRefusal(error, signal));
            // A made value the masking does not write as one tag of its type or its identity -- an identifier its tag's identity proves no reading of; one a
            // rule's value crosses -- would stand in clear in a Space whose readers may not read it so, its lineage lost; two copied tags it
            // writes as one tag, one value of two writes, would have a copy that names one alone, which an erasure of the other's leaves: the
            // write is refused, each typed path, no value.
            const at = (k: number) => stretched!.masked[fields.length + k]!;
            const kept = copied.map((value, k) => maskedAgain(value, at(k), stretched!.within[fields.length + k]!, knownTypes));
            const sources = new Map<string, Set<string>>();
            const made = new Map<string, number>();
            copied.forEach((value, k) => {
                if (!value.tier3 || !kept[k]) return;
                sources.set(at(k)!, new Set([...sources.get(at(k)!) ?? [], value.tag]));
                made.set(at(k)!, (made.get(at(k)!) ?? 0) + 1);
            });
            // A copy's tag that stands where no copy was made too -- the writer's own value, written in clear, alike -- names one lineage for two:
            // an erasure of its source would take the writer's own value with it.
            const standing = new Map([...made.keys()].map((tag) => [tag, result.masked.split(tag).length - 1] as const));
            const unmasked = copied.filter((value, k) => !kept[k] || (value.tier3 && (sources.get(at(k)!)!.size > 1 || standing.get(at(k)!)! > made.get(at(k)!)!)));
            if (unmasked.length > 0) {
                const paths = [...new Set(unmasked.flatMap((value) => (value.path === undefined ? [] : [value.path])))];
                throw new MaskerRefused('copy_not_masked', null, paths.length === 0 ? null : paths.slice(0, RECORD_ISSUES_MOST).map((path) => ({ path, code: 'copied_tag' as const })));
            }
            // What the text's own masking hides and no tag of the write's stands for: the write refused, by the path of each value it runs over.
            const crossed = typed === null ? [] : valuesOf(typed).filter((_, k) => stretched!.crossed[k]).map(({ path }) => path);
            if (crossed.length > 0) throw new MaskerRefused('records_invalid', null, crossed.slice(0, RECORD_ISSUES_MOST).map((path) => ({ path, code: 'crossed' as const })));
            const records = typed === null || stretched === null ? null : maskedRecords(typed.held, typed.contract, typed.rendered.stretches, stretched.masked.slice(0, fields.length));
            // Past the lists a row holds, before a key seals anything or a byte is carried back for the core's contract to refuse.
            if (pastWriteBounds(result)) refused('too_many_identities');
            const pieces = sealDictionary(result, key, epoch, { workspace, space, family: payload.memoryId }, deps.random);
            const { identities, values } = sealedIdentities(key, epoch, { workspace, space }, result.identities, deps.random);
            const { vocabulary, uncounted } = maskedTextEntries(keys, result.masked);
            // What its rows hold in each field of their key, beside what its text shows; a line that says it in words is counted no more.
            const { entries, lines } = keyEntries(keys, typed?.contract.typeName ?? '', rows, typed?.held ?? [], records?.records ?? [], (value) => renderedParts(value)[0]!);
            const [counted, said] = [false, true].map((of) => vocabulary.entries.filter((entry) => lines.has(entry) === of)) as [string[], string[]];
            const answer: IngestMaskAnswer = {
                masked: result.masked,
                vocabulary: { ...vocabulary, entries: [...counted, ...entries].sort() },
                uncountedEntries: [...uncounted, ...said].sort(),
                namespace: result.namespace,
                anchors: result.anchors,
                mentionLookup: result.mentionLookup,
                urlWritings: result.urlWritings,
                identities,
                dictionary: pieces.map((piece) => encodeBase64url(piece)),
                values,
                erasureKeys: result.erasureKeys,
                pieceKeys: result.pieceKeys,
                tier3Tags: copied.length === 0 ? result.tier3Tags : copyingMarks(result.tier3Tags, result.namespace, copied, stretched!.masked.slice(fields.length)),
                epoch,
                maskedBy: stampText(result.maskedBy),
                fingerprint: idempotencyFingerprint(keys.idem, { idempotencyKey, workspace, space, operation: input.operation, payload }),
                idempotencyKeyDigest: idempotencyKeyDigest(idempotencyKey),
                request: {
                    memoryId: payload.memoryId, ...(payload.provenance === undefined ? {} : { metadata: payload.provenance }),
                    ...(payload.publishToSpace === true ? { publishToSpace: true as const } : {}),
                    ...(payload.speaker === undefined ? {} : { speaker: payload.speaker }), ...(payload.source === undefined ? {} : { source: payload.source }),
                    ...(payload.zone === undefined ? {} : { zone: payload.zone }), ...(payload.replaces === undefined ? {} : { replaces: payload.replaces }),
                    ...(typed === null || records === null ? {} : { typed: { type: payload.typed!.type, records: records.records, at: records.at,
                        macs: records.records.map((record, ordinal) => recordMacOf(keys, { space, write: result.namespace, ordinal,
                            version: selectorOf(typed.contract.typeId, typed.contract.version) }, recordLines(record, typed.contract.fields).text)) } }),
                },
                redactedLarge: result.counts.redactedLarge,
            };
            // The document's last page answered: its session ends, its cache with it.
            if (input.session?.last === true) deps.sessions.end(workspace, space, input.session.id);
            return {
                answer,
                counts: {
                    identities: identities.length, tier3: result.dictionary.tier3.length, forms: result.dictionary.forms.length, pieces: pieces.length,
                    proposed: result.counts.proposed, known: knownTypes.size, redactedLarge: result.counts.redactedLarge,
                    residue: result.counts.residue, emptyCanonical: result.counts.emptyCanonical, erasureKeys: result.erasureKeys.length,
                    pieceKeys: result.pieceKeys.length, personalValues: result.tier3Tags.filter((m) => m.personal).length,
                    secondTexts: result.counts.secondTexts, secondSent: result.counts.secondSent,
                    vocabularyEntries: vocabulary.entries.length, vocabularyIds: vocabulary.ids.length,
                },
            };
        } finally {
            key.fill(0);
        }
    } finally {
        forgetTagKeys(keys);
    }
}
