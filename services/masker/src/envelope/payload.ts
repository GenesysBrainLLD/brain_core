// The payloads in clear inside the envelopes, each read strictly with a bound on its structure, a nesting past the stack a throw of no
// code. An ingest's, `{ memoryId, content, provenance?, publishToSpace?, speaker?, source?, zone?, replaces? }`, or a typed write's, its
// `type` and `records` in place of a content and no provenance: memoryId 32 lowercase hex, content a string, empty only on a page -- one an
// extractor gave no character, which supersedes the page's earlier version (docs/architecture/formats/client.md) --, provenance a page's
// members alone (packages/masker-wire, provenanceTravels); publishToSpace a boolean, kept when true and absent when false, so that F, which
// covers the payload as read (fingerprint.ts), holds the option whichever way a client says it has none; speaker one of SPEAKERS, source one
// of SOURCES. A record's values are its contract's to hold (calls/ingestMask.ts). THE PLACE: a member off its form, `payload_invalid`, is
// refused with where it stands and never with what it holds (offForm), which the sealed door and the edge say in the words of one table
// (packages/surface/src/payloadForms.ts). Two codes of their own, before any detector or the model reads a word: a zone off its bounds
// (isZone), `zone_invalid`; a memory id of the core's reserved form (CLIENT_MEMORY_ID), `memory_id_reserved`, refused again by the core's
// reader (services/core/src/http/ingestBody.ts).
import {
    CLIENT_MEMORY_ID, CURSOR_MOST, DAY, DOCUMENT_ID, FIELD_NAME, MEMORY_ID, PAYLOAD_MAX_CONTAINERS, PAYLOAD_MAX_DEPTH, TYPED_ID, TYPED_RECORDS_MOST, TYPE_VERSION_MOST, type TypedSelector, OPENED_TOOLS, QUESTION_WANTS,
    SEARCH_FIELDS, SEARCH_MOST_FIELDS, SEARCH_MOST_ROWS, TYPE_ID,
    SEARCH_MOST_SPACES, SOURCES, SPEAKERS, TYPE_NAME, WHOLE_LEAST, WHOLE_MOST, WRITER, WRITERS_MOST, fieldsOf, firstItem, firstMember, inside, isReplaces, isSource, isZone, namesPage, planFault,
    provenanceTravels, strangerIn, textsFault, unless, type FormFault, type MaskerRefusal, type OpenedToolName, type PayloadIssueCode, type QuestionWant, type Replaces, type Source, type Speaker, type ToolMember,
} from '../../../../packages/masker-wire/src/index.ts';
import { MINTED_SPACE_ID } from '../../../../packages/seal/src/index.ts';
import { TIER12_TYPES } from '../../../../packages/gbtag/src/index.ts';
import { payloadPlace, type PayloadName } from '../../../../packages/surface/src/payloadForms.ts';
import { readMark } from '../calls/mark.ts';
import { MaskerRefused, refused } from '../calls/refusal.ts';
import { structureWithin } from '../calls/structure.ts';
import { wellFormed } from '../pipeline/mask.ts';

/** The most levels a payload holds: the object and its provenance, and a margin for a refusal to come from the reader. */
export const PAYLOAD_MAX_DEPTH = 32;
/** The most objects and lists a payload holds: a provenance is one. Its content is one string, whatever its length. */
export const PAYLOAD_MAX_CONTAINERS = 4_096;

const strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/** The refusal of a payload at the place `fault` leads to, the payload whole where none does: of what was written there, its place alone. */
export function offForm(of: PayloadName, payload: unknown, fault: FormFault | null, refusal: MaskerRefusal = 'payload_invalid', issue: PayloadIssueCode = 'payload_invalid'): never {
    throw new MaskerRefused(refusal, null, [payloadPlace(of, payload, fault ?? { at: [] }, issue)]);
}

/** Where the first text of a payload that is no well-formed UTF-16 stands, a member's name of the client's own among them; null where each is. */
function illFormed(value: unknown): FormFault | null {
    if (typeof value === 'string') return unless(wellFormed(value));
    if (Array.isArray(value)) return firstItem(value, illFormed);
    return isRecord(value) ? firstMember(value, (held, name) => unless(wellFormed(name)) ?? illFormed(held)) : null;
}

/** The masking of a payload read: a text of it that the masking cannot take (pipeline/mask.ts, MaskInputRefused) refused at its place. */
export async function maskedOf<T>(of: PayloadName, payload: unknown, masking: Promise<T>): Promise<T> {
    try {
        return await masking;
    } catch (error) {
        if (error instanceof MaskerRefused && error.code === 'mask_input_refused' && error.issues === null) return offForm(of, payload, illFormed(payload), error.code, error.code);
        throw error;
    }
}

/** A payload's bytes as an object of its members, within its bound, or the refusal of it whole. */
function objectOf(of: PayloadName, bytes: Uint8Array): Readonly<Record<string, unknown>> {
    let value: unknown;
    try {
        value = structureWithin(bytes, PAYLOAD_MAX_DEPTH, PAYLOAD_MAX_CONTAINERS) ? JSON.parse(strict.decode(bytes)) : undefined;
    } catch {
        value = undefined;
    }
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return offForm(of, value, null);
    return value as Readonly<Record<string, unknown>>;
}

/** The first of a payload's members off its form, each read in its order, as its fault or none. */
const firstOf = (...faults: ReadonlyArray<readonly [string, () => FormFault | null]>): FormFault | null => {
    for (const [member, off] of faults) {
        const fault = inside(member, off());
        if (fault !== null) return fault;
    }
    return null;
};

/** An optional member's: absent, it holds. */
const given = (value: unknown, holds: (value: unknown) => boolean) => (): FormFault | null => unless(value === undefined || holds(value));

const isSpeaker = (value: unknown): boolean => (SPEAKERS as readonly unknown[]).includes(value);

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => value !== null && typeof value === 'object' && !Array.isArray(value);

const MEMBERS: ReadonlySet<string> = new Set(['memoryId', 'content', 'provenance', 'publishToSpace', 'speaker', 'source', 'zone', 'replaces', 'type', 'records']);

export type IngestPayload = {
    readonly memoryId: string;
    readonly content: string;
    readonly provenance?: Readonly<Record<string, unknown>>;
    /** The writer's option to publish the family to its Space: present when it is asked for, never false. */
    readonly publishToSpace?: true;
    /** Who the write says spoke, and what it is, as written: the core holds each to the credential and gives the door's default. */
    readonly speaker?: Speaker;
    readonly source?: Source;
    /** The speaker's zone at the write's instant, minutes east of UTC (isZone): the day a statement said attests is its date there. */
    readonly zone?: number;
    /** The memory it replaces, a memory's write alone: a page changes by its document's own versions. */
    readonly replaces?: Replaces;
    /**
     * A typed write's selector and its records, each a field's values in clear, in place of a content: held to the type's contract where
     * it is masked (calls/ingestMask.ts); its content, then, the text its records render, made there and nowhere read before.
     */
    readonly typed?: { readonly type: TypedSelector; readonly records: ReadonlyArray<Readonly<Record<string, unknown>>> };
};

/** A typed write's records: 1 to TYPED_RECORDS_MOST objects of fields, each named as a field is, its values' kinds its contract's to hold. */
const recordsFault = (records: unknown): FormFault | null => (!Array.isArray(records) || records.length < 1 || records.length > TYPED_RECORDS_MOST ? unless(false)
    : firstItem(records, (record) => (isRecord(record) ? strangerIn(record, (name) => FIELD_NAME.test(name)) : unless(false))));

/** An object of a closed form, off it at a member it does not take, or whole. */
const closedFault = (value: unknown, takes: readonly string[], holds: (value: unknown) => boolean): FormFault | null =>
    (isRecord(value) ? strangerIn(value, (name) => takes.includes(name)) : null) ?? unless(holds(value));

/** A typed write's selector as its payload restates it: its type's id and version, exactly. */
const isSelector = (value: unknown): value is TypedSelector => isRecord(value)
    && Object.keys(value).sort().join() === 'id,version' && typeof value.id === 'string' && TYPED_ID.test(value.id)
    && Number.isSafeInteger(value.version) && (value.version as number) >= 1 && (value.version as number) <= TYPE_VERSION_MOST;

/** A payload's bytes as the contract reads them, or the refusal. */
export function readIngestPayload(bytes: Uint8Array): IngestPayload {
    const payload = objectOf('ingest', bytes);
    const { memoryId, content, provenance, publishToSpace, speaker, source, zone, replaces, type, records } = payload;
    // A typed write carries records alone, its selector beside them, and no provenance: prose is its own write, and a page its document's.
    const typed = type !== undefined || records !== undefined;
    const fault = strangerIn(payload, (member) => MEMBERS.has(member)) ?? firstOf(
        ['type', () => (typed ? closedFault(type, ['id', 'version'], isSelector) ?? unless(content === undefined && provenance === undefined) : null)],
        ['records', () => (typed ? recordsFault(records) : null)],
        ['memoryId', () => unless(typeof memoryId === 'string' && MEMORY_ID.test(memoryId))],
        ['content', () => unless(typed || typeof content === 'string')],
        ['publishToSpace', given(publishToSpace, (value) => typeof value === 'boolean')],
        ['speaker', given(speaker, isSpeaker)],
        ['source', given(source, isSource)],
        ['provenance', given(provenance, provenanceTravels)],
        ['replaces', () => (replaces === undefined ? null : closedFault(replaces, ['document', 'because', 'version'], isReplaces) ?? unless(provenance === undefined))],
        ['content', () => unless(typed || content !== '' || namesPage(provenance as Readonly<Record<string, unknown>> | undefined))],
    );
    if (fault !== null) offForm('ingest', payload, fault);
    if (zone !== undefined && !isZone(zone)) refused('zone_invalid');
    if (!CLIENT_MEMORY_ID.test(memoryId as string)) refused('memory_id_reserved');
    return Object.freeze({
        memoryId: memoryId as string, content: typed ? '' : content as string, ...(provenance === undefined ? {} : { provenance: provenance as Readonly<Record<string, unknown>> }),
        ...(publishToSpace === true ? { publishToSpace: true as const } : {}),
        ...(speaker === undefined ? {} : { speaker: speaker as Speaker }), ...(source === undefined ? {} : { source: source as Source }),
        ...(zone === undefined ? {} : { zone }),
        ...(replaces === undefined ? {} : { replaces: replaces as Replaces }),
        ...(typed ? { typed: { type: type as TypedSelector, records: records as Array<Readonly<Record<string, unknown>>> } } : {}),
    });
}

const QUESTION_MEMBERS: ReadonlySet<string> = new Set(['question', 'spaces', 'want', 'limit', 'fields', 'writers', 'source', 'clear', 'pad']);

/**
 * A question's payload, read strictly with an ingest's bound on its structure: `question`, as its asker wrote it, not empty; the Spaces it
 * reads, what else it asks and the names it marks (calls/mark.ts). No member names the asker: who asks is the core's to say. Else
 * payload_invalid, fields_invalid for its fields, each with its place, or clear_invalid for its mark.
 */
export type QuestionPayload = {
    readonly question: string;
    /** The Spaces it reads, the envelope's own first, and what else it asks, in the wire's grammars (isQuestionSearchOptions): the admission defaults the rest. */
    readonly spaces: readonly string[];
    readonly want?: QuestionWant;
    readonly limit?: number;
    readonly fields?: readonly string[];
    /** The writers and the source it narrows its read to (WRITER, SOURCES), each a condition more in the rule's statement. */
    readonly writers?: readonly string[];
    readonly source?: Source;
    /** The names its asker marks, as written: the continuation seals them, and no answer to the core holds one. */
    readonly clear?: readonly string[];
};

/** On the sealed door a mark comes with its pad, which keeps the envelope one width; at the edge, on TLS, alone. */
export function readQuestionPayload(bytes: Uint8Array, door: 'sealed' | 'edge' = 'sealed'): QuestionPayload {
    const payload = objectOf('search', bytes);
    const { question, spaces, want, limit, fields, writers, source, clear, pad } = payload;
    const fault = strangerIn(payload, (member) => QUESTION_MEMBERS.has(member)) ?? firstOf(
        ['question', () => unless(typeof question === 'string' && question !== '')],
        ['spaces', () => textsFault(spaces, SEARCH_MOST_SPACES, MINTED_SPACE_ID)],
        ['want', given(want, (value) => (QUESTION_WANTS as readonly unknown[]).includes(value))],
        ['limit', given(limit, (value) => Number.isSafeInteger(value) && (value as number) >= 1 && (value as number) <= SEARCH_MOST_ROWS)],
    );
    if (fault !== null) offForm('search', payload, fault);
    if (fields !== undefined && !fieldsOf(fields, SEARCH_FIELDS, SEARCH_MOST_FIELDS)) offForm('search', payload, { at: ['fields'] }, 'fields_invalid', 'fields_invalid');
    const narrowed = firstOf(['writers', () => (writers === undefined ? null : textsFault(writers, WRITERS_MOST, WRITER))], ['source', given(source, isSource)]);
    if (narrowed !== null) offForm('search', payload, narrowed);
    const marked = readMark(clear, pad, door === 'sealed' && clear !== undefined);
    return Object.freeze({
        question: question as string, spaces: Object.freeze([...spaces as string[]]),
        ...(want === undefined ? {} : { want: want as QuestionWant }), ...(limit === undefined ? {} : { limit: limit as number }),
        ...(fields === undefined ? {} : { fields: Object.freeze([...fields as string[]]) }),
        ...(writers === undefined ? {} : { writers: Object.freeze([...writers as string[]]) }), ...(source === undefined ? {} : { source: source as Source }),
        ...(marked === undefined ? {} : { clear: marked }),
    });
}

const CHAT_MEMBERS: ReadonlySet<string> = new Set(['text', 'speaker', 'clear', 'pad']);

/**
 * A turn's payload, read strictly with an ingest's bound on its structure: its text, as its speaker wrote it, not empty; who it says spoke,
 * as an ingest's speaker; and the names it marks (calls/mark.ts), with their pad. What it wants is its header's, which the core reads.
 */
export type ChatPayload = { readonly text: string; readonly speaker?: Speaker; readonly clear?: readonly string[] };

export function readChatPayload(bytes: Uint8Array): ChatPayload {
    const payload = objectOf('chat', bytes);
    const { text, speaker, clear, pad } = payload;
    const fault = strangerIn(payload, (member) => CHAT_MEMBERS.has(member))
        ?? firstOf(['text', () => unless(typeof text === 'string' && text !== '')], ['speaker', given(speaker, isSpeaker)]);
    if (fault !== null) offForm('chat', payload, fault);
    const marked = readMark(clear, pad, clear !== undefined);
    return Object.freeze({ text: text as string, ...(speaker === undefined ? {} : { speaker: speaker as Speaker }), ...(marked === undefined ? {} : { clear: marked }) });
}

/** A history's payload, read strictly: an object of no member, its page its header's (packages/seal, CONVERSATION_OPTIONS); any member refused. */
export function readHistoryPayload(bytes: Uint8Array): void {
    const payload = objectOf('history', bytes);
    const fault = strangerIn(payload, () => false);
    if (fault !== null) offForm('history', payload, fault);
}

/**
 * An opened tool's payload (packages/masker-wire/src/tools.ts), read strictly with an ingest's bound on its structure: its Spaces, as a
 * question's, and its call's members, those its entry names alone, the required ones present, each held to its kind (toolMemberFault), so
 * that what passes as written holds no text and an identity is one text. What each means is the tool's to read in the core, by name.
 */
export type ToolPayload = { readonly spaces: readonly string[]; readonly call: Readonly<Record<string, unknown>> };

const isText = (value: unknown): value is string => typeof value === 'string';
const isNumber = (value: unknown): boolean => typeof value === 'number' && Number.isFinite(value);
const isWhole = (value: unknown, least: number): boolean => Number.isSafeInteger(value) && (value as number) >= least && (value as number) <= WHOLE_MOST;
/** A cursor's text: a Space of the call's, a record's id, a document's, a part's digest, an identity's tag -- the keys the replies write. */
const TIER12_TAG = new RegExp(`^\\[(?:${TIER12_TYPES.join('|')})_[0-9a-f]{16}\\]$`);
const DIGEST = /^[0-9a-f]{16}$/;
const cursorText = (text: string, spaces: readonly string[]): boolean => spaces.includes(text) || MEMORY_ID.test(text) || DOCUMENT_ID.test(text) || DIGEST.test(text)
    || TIER12_TAG.test(text) || TYPE_ID.test(text);
/** A field's value, or a filter's of no name of its own: a text, which the masker masks, or a number. */
const isValue = (value: unknown): boolean => isText(value) || isNumber(value);

/** A list, one item at the least, each as `one` holds it: off as a list, or at its first item off the form. */
const listFault = (value: unknown, one: (item: unknown) => boolean): FormFault | null =>
    (!Array.isArray(value) || value.length < 1 ? unless(false) : firstItem(value, (item) => unless(one(item))));
/** One value of a form, or a list of them. */
const oneOrList = (value: unknown, one: (item: unknown) => boolean): FormFault | null => (one(value) ? null : listFault(value, one));
/** A field's value a field, each field named as the catalog names one. */
const fieldsFault = (value: unknown): FormFault | null => (isRecord(value) ? strangerIn(value, (name) => FIELD_NAME.test(name)) ?? firstMember(value, (held) => unless(isValue(held))) : unless(false));

/** Where a member's value is off its kind and grammar, the call's Spaces the ones a cursor may name; null where it holds. */
export function toolMemberFault(value: unknown, member: ToolMember, spaces: readonly string[]): FormFault | null {
    switch (member.kind) {
        case 'identity': case 'words': return unless(isText(value));
        case 'wordsOrList': return oneOrList(value, isText);
        case 'document': return unless(isText(value) && DOCUMENT_ID.test(value));
        case 'documents': return oneOrList(value, (item) => isText(item) && DOCUMENT_ID.test(item));
        case 'type': return unless(isText(value) && TYPE_NAME.test(value));
        case 'whole': return unless(isWhole(value, member.least ?? 1));
        case 'wholes': return oneOrList(value, (item) => isWhole(item, member.least ?? 1));
        case 'period': return Array.isArray(value) && value.length !== 2 ? unless(false) : oneOrList(value, (item) => isText(item) && DAY.test(item));
        case 'choice': return unless(isText(value) && (member.choices ?? []).includes(value));
        case 'cursor': return Array.isArray(value) && value.length > CURSOR_MOST ? unless(false)
            : listFault(value, (item) => (Number.isSafeInteger(item) && (item as number) >= WHOLE_LEAST && (item as number) <= WHOLE_MOST) || (isText(item) && cursorText(item, spaces)));
        case 'record': return unless(Array.isArray(value) && value.length === 2 && isText(value[0]) && spaces.includes(value[0]) && isText(value[1]) && MEMORY_ID.test(value[1]));
        case 'fieldValues': return fieldsFault(value);
        case 'contains': return isRecord(value) ? fieldsFault(value) : oneOrList(value, isText);
        case 'cells': return isRecord(value) ? firstMember(value, (held) => (isValue(held) ? null : listFault(held, isText))) : unless(false);
        case 'filters': {
            const filters = member.filters ?? {};
            return !isRecord(value) ? unless(false) : strangerIn(value, (name) => Object.hasOwn(filters, name) || FIELD_NAME.test(name))
                ?? firstMember(value, (held, name) => (Object.hasOwn(filters, name) ? toolMemberFault(held, filters[name]!, spaces) : unless(isValue(held))));
        }
        case 'plan': return planFault(value);
        case 'writers': return textsFault(value, WRITERS_MOST, WRITER);
    }
}

export function readToolPayload(tool: OpenedToolName, bytes: Uint8Array): ToolPayload {
    const payload = objectOf(tool, bytes);
    const members = OPENED_TOOLS[tool].members as Readonly<Record<string, ToolMember>>;
    const { spaces, ...call } = payload;
    const missing = Object.entries(members).find(([member, spec]) => spec.required === true && payload[member] === undefined);
    const fault = strangerIn(payload, (member) => member === 'spaces' || Object.hasOwn(members, member))
        ?? (missing === undefined ? null : { at: [missing[0]] })
        ?? inside('spaces', textsFault(spaces, SEARCH_MOST_SPACES, MINTED_SPACE_ID))
        ?? firstMember(call, (held, member) => toolMemberFault(held, members[member]!, spaces as string[]));
    if (fault !== null) offForm(tool, payload, fault);
    return Object.freeze({ spaces: Object.freeze([...spaces as string[]]), call: Object.freeze(call) });
}
