// The payload in clear inside an ingest's envelope, `{ memoryId, content, provenance?, publishToSpace?, speaker?, source?, zone?, replaces? }`,
// or a typed write's, its `type` and `records` in place of a content and no provenance; read strictly with a bound on its structure, a
// nesting past the stack a throw of no code: memoryId 32 lowercase hex, content a string, empty only on a page -- one an extractor gave no
// character, which supersedes the page's earlier version (docs/architecture/formats/client.md) --, provenance a page's members alone (packages/masker-wire,
// provenanceTravels); publishToSpace a boolean, kept when true and absent when false, so that F, which covers the payload as read
// (fingerprint.ts), holds the option whichever way a client says it has none; speaker one of SPEAKERS, source one of SOURCES; any other
// member or shape, `payload_invalid`. A record's values are its contract's to hold (calls/ingestMask.ts). Two codes of their own, before any
// detector or the model reads a word: a zone off its bounds (isZone), `zone_invalid`; a memory id of the core's reserved form
// (CLIENT_MEMORY_ID), `memory_id_reserved`, refused again by the core's reader (services/core/src/http/ingestBody.ts).
import {
    CLIENT_MEMORY_ID, CURSOR_MOST, DAY, DOCUMENT_ID, FIELD_NAME, MEMORY_ID, TYPED_ID, TYPED_RECORDS_MOST, type TypedSelector, OPENED_TOOLS, QUESTION_WANTS, SEARCH_FIELDS, SEARCH_MOST_FIELDS, SEARCH_MOST_ROWS, TYPE_ID,
    SEARCH_MOST_SPACES, SOURCES, SPEAKERS, TYPE_NAME, WHOLE_LEAST, WHOLE_MOST, fieldsOf, isReplaces, isSource, isWriters, isZone, namesPage, planHolds, provenanceTravels, type OpenedToolName,
    type QuestionWant, type Replaces, type Source, type Speaker, type ToolMember,
} from '../../../../packages/masker-wire/src/index.ts';
import { MINTED_SPACE_ID } from '../../../../packages/seal/src/index.ts';
import { TIER12_TYPES } from '../../../../packages/gbtag/src/index.ts';
import { readMark } from '../calls/mark.ts';
import { refused } from '../calls/refusal.ts';
import { structureWithin } from '../calls/structure.ts';

/** The most levels a payload holds: the object and its provenance, and a margin for a refusal to come from the reader. */
export const PAYLOAD_MAX_DEPTH = 32;
/** The most objects and lists a payload holds: a provenance is one. Its content is one string, whatever its length. */
export const PAYLOAD_MAX_CONTAINERS = 4_096;

const MEMBERS: ReadonlySet<string> = new Set(['memoryId', 'content', 'provenance', 'publishToSpace', 'speaker', 'source', 'zone', 'replaces', 'type', 'records']);
const strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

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

/** A record of a typed write: an object of fields, each named as a field is, its values' kinds its contract's to hold. */
const isRecordOfFields = (value: unknown): value is Readonly<Record<string, unknown>> => value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).every((name) => FIELD_NAME.test(name));

/** A typed write's selector as its payload restates it: its type's id and version, exactly. */
const isSelector = (value: unknown): value is TypedSelector => value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).sort().join() === 'id,version' && typeof (value as TypedSelector).id === 'string' && TYPED_ID.test((value as TypedSelector).id)
    && Number.isSafeInteger((value as TypedSelector).version) && (value as TypedSelector).version >= 1 && (value as TypedSelector).version <= 999_999;

/** A payload's bytes as the contract reads them, or the refusal. */
export function readIngestPayload(bytes: Uint8Array): IngestPayload {
    if (!structureWithin(bytes, PAYLOAD_MAX_DEPTH, PAYLOAD_MAX_CONTAINERS)) refused('payload_invalid');
    let value: unknown;
    try {
        value = JSON.parse(strict.decode(bytes));
    } catch {
        refused('payload_invalid');
    }
    if (value === null || typeof value !== 'object' || Array.isArray(value)) refused('payload_invalid');
    const payload = value as Record<string, unknown>;
    if (Object.keys(payload).some((member) => !MEMBERS.has(member))) refused('payload_invalid');
    const { memoryId, content, provenance, publishToSpace, speaker, source, zone, replaces, type, records } = payload;
    // A typed write carries records alone, its selector beside them, and no provenance: prose is its own write, and a page its document's.
    const typed = type !== undefined || records !== undefined;
    if (typed && (content !== undefined || provenance !== undefined || !isSelector(type) || !Array.isArray(records) || records.length < 1
        || records.length > TYPED_RECORDS_MOST || !records.every(isRecordOfFields))) refused('payload_invalid');
    if (typeof memoryId !== 'string' || !MEMORY_ID.test(memoryId) || (!typed && typeof content !== 'string')) refused('payload_invalid');
    if (publishToSpace !== undefined && typeof publishToSpace !== 'boolean') refused('payload_invalid');
    if (speaker !== undefined && !(SPEAKERS as readonly unknown[]).includes(speaker)) refused('payload_invalid');
    if (source !== undefined && !(SOURCES as readonly unknown[]).includes(source)) refused('payload_invalid');
    if (provenance !== undefined && !provenanceTravels(provenance)) refused('payload_invalid');
    if (replaces !== undefined && (!isReplaces(replaces) || provenance !== undefined)) refused('payload_invalid');
    if (!typed && content === '' && !namesPage(provenance as Readonly<Record<string, unknown>> | undefined)) refused('payload_invalid');
    if (zone !== undefined && !isZone(zone)) refused('zone_invalid');
    if (!CLIENT_MEMORY_ID.test(memoryId)) refused('memory_id_reserved');
    return Object.freeze({
        memoryId, content: typed ? '' : content as string, ...(provenance === undefined ? {} : { provenance: provenance as Readonly<Record<string, unknown>> }),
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
 * payload_invalid, fields_invalid for its fields, which the core says to the client by the member alone, or clear_invalid for its mark.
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

/** A list of `most` names at most, at least one, each of `form` and once. */
const namesList = (list: unknown, most: number, form: RegExp): list is string[] => Array.isArray(list) && list.length >= 1 && list.length <= most
    && list.every((item) => typeof item === 'string' && form.test(item)) && new Set(list).size === list.length;

/** On the sealed door a mark comes with its pad, which keeps the envelope one width; at the edge, on TLS, alone. */
export function readQuestionPayload(bytes: Uint8Array, door: 'sealed' | 'edge' = 'sealed'): QuestionPayload {
    if (!structureWithin(bytes, PAYLOAD_MAX_DEPTH, PAYLOAD_MAX_CONTAINERS)) refused('payload_invalid');
    let value: unknown;
    try {
        value = JSON.parse(strict.decode(bytes));
    } catch {
        refused('payload_invalid');
    }
    if (value === null || typeof value !== 'object' || Array.isArray(value)) refused('payload_invalid');
    const payload = value as Record<string, unknown>;
    if (Object.keys(payload).some((member) => !QUESTION_MEMBERS.has(member))) refused('payload_invalid');
    const { question, spaces, want, limit, fields, writers, source, clear, pad } = payload;
    if (typeof question !== 'string' || question === '') refused('payload_invalid');
    if (!namesList(spaces, SEARCH_MOST_SPACES, MINTED_SPACE_ID)) refused('payload_invalid');
    if (want !== undefined && !(QUESTION_WANTS as readonly unknown[]).includes(want)) refused('payload_invalid');
    if (limit !== undefined && !(Number.isSafeInteger(limit) && (limit as number) >= 1 && (limit as number) <= SEARCH_MOST_ROWS)) refused('payload_invalid');
    if (fields !== undefined && !fieldsOf(fields, SEARCH_FIELDS, SEARCH_MOST_FIELDS)) refused('fields_invalid');
    if ((writers !== undefined && !isWriters(writers)) || (source !== undefined && !isSource(source))) refused('payload_invalid');
    const marked = readMark(clear, pad, door === 'sealed' && clear !== undefined);
    return Object.freeze({
        question, spaces: Object.freeze([...spaces]),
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
    if (!structureWithin(bytes, PAYLOAD_MAX_DEPTH, PAYLOAD_MAX_CONTAINERS)) refused('payload_invalid');
    let value: unknown;
    try {
        value = JSON.parse(strict.decode(bytes));
    } catch {
        refused('payload_invalid');
    }
    if (value === null || typeof value !== 'object' || Array.isArray(value)) refused('payload_invalid');
    const payload = value as Record<string, unknown>;
    if (Object.keys(payload).some((member) => !CHAT_MEMBERS.has(member))) refused('payload_invalid');
    const { text, speaker, clear, pad } = payload;
    if (typeof text !== 'string' || text === '') refused('payload_invalid');
    if (speaker !== undefined && !(SPEAKERS as readonly unknown[]).includes(speaker)) refused('payload_invalid');
    const marked = readMark(clear, pad, clear !== undefined);
    return Object.freeze({ text, ...(speaker === undefined ? {} : { speaker: speaker as Speaker }), ...(marked === undefined ? {} : { clear: marked }) });
}

/** A history's payload, read strictly: an object of no member, its page its header's (packages/seal, CONVERSATION_OPTIONS); any member refused. */
export function readHistoryPayload(bytes: Uint8Array): void {
    if (!structureWithin(bytes, PAYLOAD_MAX_DEPTH, PAYLOAD_MAX_CONTAINERS)) refused('payload_invalid');
    let value: unknown;
    try {
        value = JSON.parse(strict.decode(bytes));
    } catch {
        refused('payload_invalid');
    }
    if (value === null || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length > 0) refused('payload_invalid');
}

/**
 * An opened tool's payload (packages/masker-wire/src/tools.ts), read strictly with an ingest's bound on its structure: its Spaces, as a
 * question's, and its call's members, those its entry names alone, the required ones present, each held to its kind (toolMemberHolds), so
 * that what passes as written holds no text and an identity is one text. What each means is the tool's to read in the core, by name.
 */
export type ToolPayload = { readonly spaces: readonly string[]; readonly call: Readonly<Record<string, unknown>> };

const isText = (value: unknown): value is string => typeof value === 'string';
const isTexts = (value: unknown, form?: RegExp): boolean => Array.isArray(value) && value.length >= 1 && value.every((item) => isText(item) && (form === undefined || form.test(item)));
const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => value !== null && typeof value === 'object' && !Array.isArray(value);
const isNumber = (value: unknown): boolean => typeof value === 'number' && Number.isFinite(value);
const isWhole = (value: unknown, least: number): boolean => Number.isSafeInteger(value) && (value as number) >= least && (value as number) <= WHOLE_MOST;
/** A cursor's text: a Space of the call's, a record's id, a document's, a part's digest, an identity's tag -- the keys the replies write. */
const TIER12_TAG = new RegExp(`^\\[(?:${TIER12_TYPES.join('|')})_[0-9a-f]{16}\\]$`);
const DIGEST = /^[0-9a-f]{16}$/;
const cursorText = (text: string, spaces: readonly string[]): boolean => spaces.includes(text) || MEMORY_ID.test(text) || DOCUMENT_ID.test(text) || DIGEST.test(text)
    || TIER12_TAG.test(text) || TYPE_ID.test(text);
/** A field's value, or a filter's of no name of its own: a text, which the masker masks, or a number. */
const isValue = (value: unknown): boolean => isText(value) || isNumber(value);

/** Whether a member's value is of its kind and grammar: the call's Spaces the ones a cursor may name. */
export function toolMemberHolds(value: unknown, member: ToolMember, spaces: readonly string[]): boolean {
    switch (member.kind) {
        case 'identity': case 'words': return isText(value);
        case 'wordsOrList': return isText(value) || isTexts(value);
        case 'document': return isText(value) && DOCUMENT_ID.test(value);
        case 'documents': return (isText(value) && DOCUMENT_ID.test(value)) || isTexts(value, DOCUMENT_ID);
        case 'type': return isText(value) && TYPE_NAME.test(value);
        case 'whole': return isWhole(value, member.least ?? 1);
        case 'wholes': return isWhole(value, member.least ?? 1) || (Array.isArray(value) && value.length >= 1 && value.every((item) => isWhole(item, member.least ?? 1)));
        case 'period': return (isText(value) && DAY.test(value)) || (Array.isArray(value) && value.length === 2 && isTexts(value, DAY));
        case 'choice': return isText(value) && (member.choices ?? []).includes(value);
        case 'cursor': return Array.isArray(value) && value.length >= 1 && value.length <= CURSOR_MOST
            && value.every((item) => (Number.isSafeInteger(item) && (item as number) >= WHOLE_LEAST && (item as number) <= WHOLE_MOST) || (isText(item) && cursorText(item, spaces)));
        case 'record': return Array.isArray(value) && value.length === 2 && isText(value[0]) && spaces.includes(value[0]) && isText(value[1]) && MEMORY_ID.test(value[1]);
        case 'fieldValues': return isRecord(value) && Object.entries(value).every(([name, held]) => FIELD_NAME.test(name) && isValue(held));
        case 'contains': return isText(value) || isTexts(value) || toolMemberHolds(value, { kind: 'fieldValues', description: '' }, spaces);
        case 'cells': return isRecord(value) && Object.values(value).every((held) => isValue(held) || isTexts(held));
        case 'filters': {
            const filters = member.filters ?? {};
            return isRecord(value) && Object.entries(value).every(([name, held]) => (Object.hasOwn(filters, name)
                ? toolMemberHolds(held, filters[name]!, spaces) : FIELD_NAME.test(name) && isValue(held)));
        }
        case 'plan': return planHolds(value);
        case 'writers': return isWriters(value);
    }
}

export function readToolPayload(tool: OpenedToolName, bytes: Uint8Array): ToolPayload {
    if (!structureWithin(bytes, PAYLOAD_MAX_DEPTH, PAYLOAD_MAX_CONTAINERS)) refused('payload_invalid');
    let value: unknown;
    try {
        value = JSON.parse(strict.decode(bytes));
    } catch {
        refused('payload_invalid');
    }
    if (value === null || typeof value !== 'object' || Array.isArray(value)) refused('payload_invalid');
    const payload = value as Record<string, unknown>;
    const members = OPENED_TOOLS[tool].members as Readonly<Record<string, ToolMember>>;
    if (Object.keys(payload).some((member) => member !== 'spaces' && !Object.hasOwn(members, member))) refused('payload_invalid');
    if (Object.entries(members).some(([member, spec]) => spec.required === true && payload[member] === undefined)) refused('payload_invalid');
    if (!namesList(payload.spaces, SEARCH_MOST_SPACES, MINTED_SPACE_ID)) refused('payload_invalid');
    const { spaces, ...call } = payload;
    if (Object.entries(call).some(([member, held]) => !toolMemberHolds(held, members[member]!, spaces as string[]))) refused('payload_invalid');
    return Object.freeze({ spaces: Object.freeze([...spaces as string[]]), call: Object.freeze(call) });
}
