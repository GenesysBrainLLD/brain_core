// The content's schemas: what an ingest, a search and a conversation carry and answer. On the core the content travels
// sealed (gbenv/1, its payload the masker's to open) and comes back encrypted for the client's reply key, and in clear
// rendered by the masker beside it; at the edge it travels in clear on TLS, with the call's consent beside it. Each is
// the contract its served route keeps: the ingest's, the search's, a conversation's, its turn's and its history's.

import {
    ANSWER_FROM, CLIENT_MEMORY_ID, DAY, DOCUMENT_ID, FACT_NOT_KEPT, RESERVED_MEMORY_ID, NO_ANSWER_ACTIONS, NO_ANSWER_CAUSES, PARTIAL_READ_TOOLS, PARTIAL_READ_WHYS, REPLACES_BECAUSE, RESULT_TAG,
    SEARCH_FIELDS, SEARCH_MOST_FIELDS, SHOWN_ID, SOURCES, THREAD_POSITION_MOST, VERSION_MOST, WRITER, WRITERS_MOST, ZONE_LEAST, ZONE_MOST,
    FIELD_NAME, TYPED_RECORDS_MOST,
} from '../../../masker-wire/src/index.ts';
import { CLEAR_NAMES_MOST, CLEAR_NAME_BYTES, CLEAR_WIDTH, MINTED_SPACE_ID } from '../../../seal/src/formats.ts';
import { z, annotate, annotatedRef, component, exclusive } from '../zod.ts';
import { APP_ID, CONVERSATION_ID, Consent, ConsentMasked, Presentation, TYPE_ID, TagValue } from './common.ts';

/**
 * The memory id a write binds: 32 lowercase hex in a client's form, its first digit 0 to 7 (packages/masker-wire, CLIENT_MEMORY_ID). One of
 * the reserved form, the core's own, is refused, memory_id_reserved; a memory id read in an answer may be of either form.
 */
const ClientMemoryId = annotate(z.string().regex(CLIENT_MEMORY_ID), {
    description: "A client's memory id: 32 lowercase hex, its first digit 0 to 7. An id whose first digit is 8 to f is of the form the core mints its own in, and is refused, 400 memory_id_reserved, nothing of the write written; a client mints a new one in its form (docs/architecture/formats/client.md, \"A memory id\"). "
        + 'A memory written again under its id is its next version and loses its past: a change or a correction kept with its history is a new memory with replaces.',
});

export const IngestProvenance = component('IngestProvenance', annotate(z.strictObject({
    sourceDoc: z.string().regex(/^pdf_[a-f0-9]{16}$/).optional(),
    pageNumber: z.string().regex(/^[1-9][0-9]{0,9}$/).optional(),
    pages: z.string().regex(/^[1-9][0-9]{0,9}(-[1-9][0-9]{0,9})?(,[1-9][0-9]{0,9}(-[1-9][0-9]{0,9})?){0,255}$/).optional(),
    version: z.string().regex(/^[a-f0-9]{32}$/).optional(),
    closes: z.string().regex(/^[a-f0-9]{32}$/).optional(),
    docType: z.literal('pdf').optional(),
}), { description: "What an ingest's provenance may hold: a page, each member of a closed grammar, sourceDoc and pageNumber together, docType beside them; on each page of a document sent whole, pages, the list of its version's pages as runs (1-3,5-8: increasing, apart, 256 at most, the page among them), and version, the version's id, together: the core retires the writer's rows of the document outside the list; on a page sent alone, closes, the id of the version open on its document that the page closes, never beside a version. Of two writes of one page the one the core received last wins, whichever job runs first, and a page sent alone while a version of its document is open is refused, 409 version_open, unless it names that version in closes; and a version declared otherwise than the one a reader sees carries none of its pages, each page of its list it does not write retired at its first commit (docs/architecture/formats/client.md). A connector's item is text a client wrote, which the core's columns would hold as it came and no detector reads: it is refused." }));

/** The next step a page is told where it declares otherwise than the pages of its version: an issue's message, within its 200 characters. */
export const WRITING_OF_A_VERSION = "A version's pages share one declaration: send this page as its version's pages declare it, through the same client, or send "
    + 'the document whole as a new version that declares the new one.';

/** The next step a key alone is told where it declares a person speaking: an issue's message, within its 200 characters. */
export const SPEAKER_OF_A_KEY = "A key alone writes as its app's agent and names no person: send speaker agent, or none; a person's words come under her session, or "
    + 'under the key with GB-End-User naming her.';

/**
 * Who a write says spoke and what it is, as a credential may declare them: the default of each door, and a key alone refused a person; and
 * the speaker's zone. One member each in the sealed payload and in the edge's body, so that every door reads them alike.
 */
const writingAsked = {
    speaker: annotate(z.enum(['person', 'agent']), {
        description: "Who spoke the text: a person, or an agent. A key alone writes as its app's agent: person is refused, 400 invalid_request "
            + "(speaker_undeclarable), which says the next step. A key naming an end user (GB-End-User), a member's session and the REST edge's "
            + "credential, its child (gbe_, edge-rest), write person by default, or agent, which an agent writing under one of them declares: "
            + '"speaker": "agent". An MCP host for its person writes agent by default, or person. The row says it, as declared, to every reader. A '
            + "page declares what its version's other pages declare, its source too: otherwise 400 invalid_request (writing_mismatch), which says the next step.",
    }).optional(),
    source: annotate(z.enum(['document', 'said']), {
        description: 'What the text is: document, a text uploaded, by default, on the sealed route and at the REST edge alike; or said, a statement, '
            + "as the MCP's ingest tools write by default, and as a typed write is unless it says otherwise: its records dated by its receipt. A "
            + "statement said is dated by its receipt, its day in its zone, whatever its text tells of when a thing was seen -- an import of "
            + "observations made earlier stands at the import's day --; the statements of one writer and one speaker are one source where a unit's "
            + "values are told apart by their sources, and none is given a brief or listed among the documents an agent's first context shows. "
            + 'An import of a document -- a report, a log, a file written before -- is written source=document.',
    }).optional(),
    zone: annotate(z.number().int().min(ZONE_LEAST).max(ZONE_MOST), {
        description: "The speaker's zone: her offset from UTC at the write's instant, in whole minutes east of UTC -- UTC+9 is 540, UTC-8 is -480, "
            + `UTC+5:45 is 345 --, from ${ZONE_LEAST} to ${ZONE_MOST}, the offsets in use; else 400 zone_invalid, nothing written. The day a statement `
            + 'said attests, on which its relative times (yesterday, last week) are placed, is its instant\'s date in this zone; with none, its date '
            + "in UTC. The SDKs send the machine's own at each write; never a zone's name, and never read from a text.",
    }).optional(),
};

/** Whether a write publishes its family to its Space: the sealed payload's member, and the edge's, which the masker reads alike. */
const publishToSpace = () => annotate(z.boolean(), {
    description: "true publishes the family to its Space: the members the Space's read gate admits read its rows beside its writer, where "
        + "without it a key's rows stay in its app's namespace, and a subject's in its own. In the idempotency's fingerprint: the same "
        + 'Idempotency-Key with the other choice is another request, 422. false is the same as none. A family keeps the visibility it was '
        + 'first written with: a rewrite with the other one is refused by its job. Refused, 400 invalid_request (publication_unrepresentable), '
        + "where no publication the read rule reads can name the writer: a key that names an end user (GB-End-User).",
    default: false,
}).optional();

/** The memory a memory's write replaces: the sealed payload's member, and the edge's, which the masker reads alike. */
const replaces = () => annotate(z.strictObject({
    document: annotate(z.string().regex(DOCUMENT_ID), {
        description: "The memory replaced, by the id a search's row (documentId) or a record (document) names it, in any Space its writer reads: "
            + "a memory's; a document or an item its writer reads, which change by their own versions, 422 replaces_not_a_memory; this write's own "
            + "memory, 422 replaces_itself; one its writer does not read, of a Space it may not read or by its rule, not bound, as one none holds.",
    }),
    because: annotate(z.enum(REPLACES_BECAUSE), { description: 'changed: what it said changed since. wrong: it was wrong, and stays visible as corrected.' }),
    version: annotate(z.number().int().min(1).max(VERSION_MOST), {
        description: 'The version of it you read: refused, 409 replaces_version_moved, where that is not the version visible, and where you read no '
            + 'such memory. Without it, the version the core reads at the write is replaced, a rewrite committed since your read among them.',
    }).optional(),
}), {
    description: "The memory this one replaces, whole: a memory of two facts loses both, and a caller that keeps one writes it again. A memory's "
        + 'history lives across memories: remembering a change or a correction writes a new memory with replaces, which keeps the one replaced '
        + "and why it went. Read in its Space, where you may read that Space, under your read rule, with no lock -- the sealed ingest names it "
        + "in GB-Replaces too, which the SDKs send --; the 202 says whether it was bound (replacement), in the same words for a memory none "
        + "holds and one you may not read. It takes effect when this memory's first stage commits, which binds no memory gone by then; asked "
        + "again, the write answers unbound whenever the memory is gone. The replaced memory's deletion, once committed, takes the binding off "
        + 'this memory and its job, but where this write commits after that, its job naming the memory until its first stage, or the deletion '
        + 'ends before it, a first stage committed meanwhile naming it still; a Space\'s purge and an end user\'s deletion take none. Its new '
        + "version or a new memory under its id leaves it naming none a reader sees. A memory's write alone: never beside a provenance. Handing work "
        + "on: a close of an item another wrote, on the item's own day or in another zone, names the version it closes -- a day orders nothing "
        + "within itself --; by a writer with the mandate over the item (the project's administrator, the type's common order, a closing grant "
        + 'naming you) it follows that version whatever the days, checked at the write against the version current then; with none it stands '
        + 'beside it as a challenge.',
}).optional();

/** A typed write's records: each an object of its type's fields by name, each value of its field's kind. */
const TYPED_RECORDS = `1 to ${TYPED_RECORDS_MOST} records of the type's version, each an object of its fields by name: a text for a string, an identifier, `
    + "an entity's name or an amount as written; a number of a magnitude up to 2^53 - 1, none below 10^-6 but zero, its digits masked whatever its sign; a "
    + "date's day; a boolean; a list of texts. A field left out takes its default; a "
    + "required one left out, a value of another kind or a field the type does not hold is 400 records_invalid, its issues each value's path, "
    + "a member the type does not hold by its record's path and its place (position), never a name it does not hold nor a value. A value a "
    + 'write receives as a tag of another write is the value it stands for where its writer may read it, else refused.';

export const IngestPayload = component('IngestPayload', annotate(z.strictObject({
    memoryId: ClientMemoryId,
    content: annotate(z.string(), { description: "What it says; none on a typed write, whose records are its content." }).optional(),
    provenance: IngestProvenance.optional(),
    publishToSpace: publishToSpace(),
    ...writingAsked,
    replaces: replaces(),
    type: annotate(z.strictObject({ id: z.string().regex(TYPE_ID), version: z.int().min(1).max(999_999) }), {
        description: "A typed write's type, a declared version of the catalog by its id and number (listTypes), which the envelope's header names too "
            + '(sel): one the catalog does not hold 404 type_not_found, one no administrator declared 409 type_not_declared, a closed one 409 type_closed, '
            + 'each before the masker. With records, never with content or provenance.',
    }).optional(),
    records: annotate(z.array(z.record(z.string().regex(FIELD_NAME), z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]))).min(1).max(TYPED_RECORDS_MOST), {
        description: TYPED_RECORDS,
    }).optional(),
}), { description: "The payload in clear inside the envelope, strict: the masker refuses any other member (services/masker/src/envelope/payload.ts). Its content is empty only on a page: a page that holds nothing, which stores no row and supersedes the page's earlier version. A typed write carries its type and records in place of a content: prose is its own write." }));

export const EdgeIngestRequest = component('EdgeIngestRequest', annotate(z.strictObject({
    memoryId: ClientMemoryId,
    content: z.string(),
    provenance: IngestProvenance.optional(),
    publishToSpace: publishToSpace(),
    ...writingAsked,
    replaces: replaces(),
    consent: ConsentMasked.optional(),
}), { description: "The edge's ingest body, in clear on TLS: the envelope's payload, with the consent beside it." }));

/**
 * What a read narrows its rows to, on the search and on every tool: conditions more in the statement it makes, which never read a row the
 * read's rule refuses.
 */
export const readFilters = {
    writers: annotate(z.array(z.string().regex(WRITER)).min(1).max(WRITERS_MOST), {
        uniqueItems: true,
        description: `The writers whose rows it reads, 1 to ${WRITERS_MOST}, each once: mine, the rows the read reads as yours, or an app's id, the rows `
            + "of its own namespace, which its keys write; an end user's rows, her agent's among them, are hers. None reads every writer's the read may.",
    }).optional(),
    source: annotate(z.enum(SOURCES), {
        description: 'What the rows it reads are: document, texts uploaded, or said, statements; none reads both. writers [mine] with said reads only what you said.',
    }).optional(),
};

/** What a search asks beside its question, read by the masker alone on the core's route: the same members on the edge's, in clear. */
const searchAsks = {
    question: z.string().min(1),
    spaces: annotate(z.array(z.string().regex(MINTED_SPACE_ID)).min(1).max(50), { uniqueItems: true, description: "The Spaces read, the envelope's own first." }),
    want: annotate(z.enum(['rows', 'answer', 'reason']), {
        default: 'rows',
        description: 'What the search answers, and what each costs in model calls. rows: the passages nearest the question, one call, its '
            + "vector's. answer: the rows, and an answer in the reply's answer member, from them or, where the memory does not hold it, from "
            + "what the model knows: two calls, the vector's and the answer's, and where the model gives no answer of the memory's on them "
            + "the agent's on the same rows, one a step. reason: the rows, and the agent's "
            + 'answer from its first step: the vector\'s call and one a step, ten steps at the most. The answer\'s call and each step are a '
            + 'completion of the masker, which calls the chat model and masks what it wrote, two calls where its answer is no JSON. Each '
            + 'search the agent makes is one vector and one statement more, its words masked by its step\'s completion. An answer is masked '
            + 'as the rows are, its computed values handles. Where the answer\'s model is shown the names the search marks (clear), its last '
            + 'step is their release: one call of the model the deployment configures for it, no step after it; what that model writes passes '
            + 'the core sealed, the core reading none of it, and reaches you as it wrote it, sealed for your reply key on the sealed route, '
            + 'rendered in the masker\'s TLS at the edge.',
    }).optional(),
    limit: annotate(z.number().int().min(1).max(10), { description: "The rows answered, at most 10: the search's first 10 of its two channels' first 40 each, fused by reciprocal rank." }).optional(),
    fields: annotate(z.array(z.enum(SEARCH_FIELDS)).min(1).max(SEARCH_MOST_FIELDS), { uniqueItems: true, description: "The rows' members answered, of the search's closed list, each once." }).optional(),
    ...readFilters,
    clear: annotate(z.array(z.string().min(1).max(CLEAR_NAME_BYTES)).min(1).max(CLEAR_NAMES_MOST), {
        uniqueItems: true,
        description: `The mark: names, 1 to ${CLEAR_NAMES_MOST}, each once and of ${CLEAR_NAME_BYTES} bytes at the most, that the model writing the answer sees in `
            + "clear at its last step, the direct answer's or the agent's, and that never reach the core, which reads their tags as always. Each a person's, "
            + "an organization's or a place's, written as the documents write it: never an identifier, a card or an amount, 400 clear_refused. Only for an "
            + 'answer or its reason asked in clear, where the deployment configures the model that sees them and the project releases a name\'s '
            + 'family (clear_refused otherwise, its issue saying which). A name is shown only where the reply lets its family out, the project '
            + 'releases it and a row you read in clear, or the question, holds its tag; otherwise it is not shown and is counted, never refused. '
            + 'What that model writes passes the core sealed, the core reading none of it, and reaches you as it wrote it: sealed for your reply '
            + 'key on the sealed route, rendered in the masker\'s TLS at the edge; the answer says how many names it was not shown. Not the '
            + 'consent: the consent is how the reply is rendered to you, the mark what one model is shown.',
    }).optional(),
};

export const SearchPayload = component('SearchPayload', annotate(z.strictObject({
    ...searchAsks,
    pad: annotate(z.string().regex(/^0*$/).max(CLEAR_WIDTH), {
        description: `Zeros the client mints beside clear, never given: clear's JSON and these zeros take ${CLEAR_WIDTH} bytes together, so that the `
            + 'envelope is as long whatever names are marked.',
    }).optional(),
}), {
    description: "The payload in clear inside a search's envelope, read strictly by the masker, which hands back what it asks beside the question.",
}));

export const EdgeSearchRequest = component('EdgeSearchRequest', annotate(z.strictObject({ ...searchAsks, consent: Consent.optional() }), {
    description: "The edge's search body, in clear on TLS, with the consent beside it.",
}));

/**
 * What a row says of its writing, every row whatever its fields: its version's receipt, as the instant on the reader's own row and the day
 * on another's, and its place among that day's rows of the read; what the write is and who spoke, as its version's pages declared them; a
 * record whose document the reader does not read says none. Made afresh for each row that carries it: the search's, the tools' (RowWriting).
 */
export const writtenMembers = (version: z.ZodType) => ({
    writtenAt: annotate(z.string().regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}\.\d{6}Z)?$/).nullable(), {
        description: "Its version's receipt: the instant, in UTC to the microsecond, on the reader's own row (mine); the day, in UTC, on another "
            + "writer's, whose instant never leaves the core; null on a record whose document the reader does not read.",
    }),
    order: annotate(z.number().int().min(1).nullable(), {
        description: "Its version's place among the versions of its day the read holds, from 1, by their receipts: two rows of one day ordered, on "
            + 'every page of the read alike, no ticket shown; null on a record whose document the reader does not read.',
    }),
    source: annotate(z.enum(['document', 'said']).nullable(), {
        description: "What its write is, as its version's pages declared it: a text uploaded (document), or a statement (said); null on a record whose document the reader does not read.",
    }),
    speaker: annotate(z.enum(['person', 'agent']).nullable(), {
        description: "Who spoke it, as its version's pages declared it, each as its credential could: proved agent where a key alone wrote it, "
            + "declared by the writer's client elsewhere; null on a record whose document the reader does not read, but where its namespace is an app's, which proves its agent.",
    }),
    mine: annotate(z.boolean(), { description: "Whether the read admitted it as the reader's own: its namespace, in a Space where the reader reads its own rows." }),
    app: annotate(z.string().regex(APP_ID).nullable(), {
        description: "An agent's row: the app whose key, or whose end user's agent, wrote it. null for a person's row, and on an end user's record whose "
            + 'document the reader does not read.',
    }),
    host: annotate(z.string().regex(/^[a-f0-9]{6}$/).nullable(), {
        description: "The MCP host that wrote it for its person, by six hex digits of the digest of its client's id, never the client's name or address; "
            + "null where no host wrote its version's pages.",
    }),
    version,
});

/** A day of the calendar as a row writes it. */
const DAY_TEXT = /^\d{4}-\d{2}-\d{2}$/;

/** The day a row's statements were made, beside its writing: its document's, as the core reads it once for every reader. */
const dayMembers = () => ({
    day: annotate(z.string().regex(DAY_TEXT).nullable(), {
        description: "The day its document states -- the day it says it was issued, the one day its period covers, or, of a statement said, the day it "
            + "was said in its speaker's zone --, else the day of its version's receipt, which only bounds it; null on a record whose document the reader does not read.",
    }),
    dayIs: annotate(z.enum(['stated', 'bound']).nullable(), { description: 'Whether its document states that day (stated) or its receipt only bounds it (bound).' }),
});

/** A writer's class as a row says it: an agent's app by its id, person, person_agent, or host_ and six hex digits of the host that wrote for its person. */
export const WRITER_CLASS = new RegExp(`^(person|person_agent|host_[a-f0-9]{6})$|${APP_ID.source}`);

/**
 * The same grammar with any class, a later release's among them, words each begun by a letter, alone or before an id, six hex digits at least:
 * what a client holds a writer to (widerForms.ts).
 */
export const ANY_WRITER = /^[a-z][a-z0-9]*(?:_[a-z][a-z0-9]*)*(?:_[a-f0-9]{6,})?$/;

/** What stands beside a row's statement in its unit, as one list of the row's: the field, the value as stored, its document and record, day, writer. */
const besideMember = (what: string) => annotate(z.array(z.strictObject({
    field: annotate(z.string().nullable(), { description: 'The field it states, `_state` the state itself.' }),
    value: annotate(z.string().nullable(), { description: 'Its value, masked as stored; null for an end, or for a replacing memory read whole.' }),
    by: annotate(z.string().regex(DOCUMENT_ID), { description: 'The document its statement stands in.' }),
    record: annotate(z.array(z.string()).length(2), { description: 'Its record, its Space and its id; none for a replacing memory read whole.' }).optional(),
    day: annotate(z.string().regex(DAY_TEXT).nullable(), { description: "Its statement's day." }),
    writer: annotate(z.string().regex(WRITER_CLASS), { description: "Its writer's class, as `displaced` says it." }),
})), { description: what }).optional();

/** What renders a name beside a row that the write named does not hold (services/masker/src/edge/render.ts, valuesOf). */
const ELSE_A_NAME = 'else, a name or an identifier, by the first writing of the same Space, of those the reply reads in clear, that holds it';

export const SearchRow = component('SearchRow', annotate(z.strictObject({
    ...writtenMembers(annotate(z.number().int().min(1), { description: "Its document's version the row is of." })),
    ...dayMembers(),
    displaced: annotate(z.strictObject({
        by: annotate(z.string().regex(DOCUMENT_ID), { description: 'The document of the statement that displaces it.' }),
        day: annotate(z.string().regex(DAY_TEXT), { description: 'The day that statement displaces it from.' }),
        writer: annotate(z.string().regex(WRITER_CLASS), {
            description: "That statement's writer's class: an agent's app by its id, person, person_agent, or host_ and six hex digits of the host that wrote for its person.",
        }),
        now: annotate(z.string(), { description: "That statement's own words, masked as stored: the passage it rests on, or a replacing memory's first." }),
    }).nullable(), {
        description: "What displaces it for its reader at the day of the request, by its reader's rule alone: a statement that closed each of its records, or a memory "
            + "that replaces its own by its writer, under the project's mandate or a grant; null where none does. What stands beside that statement in its unit, "
            + "the row lists as its own (undecided, not_compared, challenged, challenges).",
    }),
    alsoSaid: annotate(z.array(z.strictObject({ documentId: z.string().regex(DOCUMENT_ID), ordinal: z.number().int().min(1), ...dayMembers() })), {
        description: 'Every other passage its writer wrote its very words in, the search found and its reader reads, each with its day: one row for them all.',
    }),
    undecided: besideMember('Its unit\'s other values in front, read off its sources whether or not their rows were found: none proved over its own; '
        + 'and each end of its field known only by the day the memory received it that no source orders against its own, its value null: its own may '
        + 'have ended or may still hold.'),
    not_compared: besideMember('Its unit\'s other values in front that are two writes\' amounts, addresses or dates of birth, which are never compared.'),
    challenged: besideMember('A statement that would close its own but has not the mandate: its own still stands.'),
    challenges: besideMember('A statement its own would close but has not the mandate to: that one still stands.'),
    spaceId: z.string().optional(),
    documentId: z.string().optional(),
    ordinal: z.number().int().min(1).optional(),
    page: z.number().int().min(1).optional(),
    score: annotate(z.number(), { description: 'Its reciprocal rank fusion of the two channels, words and vectors: higher first.' }).optional(),
    text: z.string().optional(),
    isTable: z.boolean().optional(),
    brief: annotate(z.looseObject({}).nullable(), { description: "Its document's brief, masked as stored; null before it is written." }).optional(),
    values: annotate(z.array(TagValue), {
        description: `Rendered in clear: each distinct tag of its text, in the order they first stand, beside its value or why it stays a tag, by the page's write the text was masked in, ${ELSE_A_NAME}.`,
    }).optional(),
    briefValues: annotate(z.array(TagValue), {
        description: `Rendered in clear: each distinct tag of its brief beside its value or why it stays a tag, by the brief's own write, ${ELSE_A_NAME}; a Tier 3 value by the write of the row's page too.`,
    }).optional(),
    nowValues: annotate(z.array(TagValue), {
        description: `Rendered in clear, of a displaced row: each distinct tag of the words of what displaces it beside its value or why it stays a tag, by the write that passage was masked in, ${ELSE_A_NAME}.`,
    }).optional(),
    besideValues: annotate(z.array(TagValue), {
        description: 'Rendered in clear, of a row that lists a value beside its statement (undecided, not_compared, challenged, challenges): each distinct tag of those values, '
            + `in the order they first stand, beside its value or why it stays a tag, each by the write its record was masked in, ${ELSE_A_NAME}; a Tier 3 value by the write of the page its record rests on too.`,
    }).optional(),
}), { description: 'A passage the search found, masked as stored: its Space, its document and place, its score, its text and its document\'s brief, as `fields` keeps them, and its writing, always; rendered in clear -- at the edge by the masker, on the sealed path by the client from the masker\'s rendering --, the values beside their tags.' }));

export const RestingRow = component('RestingRow', annotate(exclusive([
    z.strictObject({ documentId: z.string(), ordinal: z.number().int().min(1) }),
    z.strictObject({ spaceId: z.string(), recordId: z.string() }),
    z.strictObject({ documentId: z.string(), table: z.number().int().min(1), line: z.number().int().min(1) }),
    z.strictObject({ documentId: z.string() }),
    z.strictObject({ typeId: z.string().regex(TYPE_ID), version: z.number().int().min(1).max(999_999) }),
    z.strictObject({ step: z.number().int().min(1) }),
]), {
    description: "A row an answer rests on: a passage by its document and ordinal, a record by its Space and id, a table's line by its document, table and line; a "
        + "document by its id alone, where the answer rests on what the agent's first context lists of it -- its title, its kind, its period, its day -- or a "
        + "reply showed of its brief; a version of the project's catalog by its type's id and its number, as listTypes lists it, where the answer rests on what "
        + "that context lists of it -- its type, its origin, who created it, its state; or a computation the agent's step answered in clear, by that step.",
}));

export const PartialRead = component('PartialRead', annotate(z.strictObject({
    step: annotate(z.number().int().min(0), {
        description: "The agent's step that made the read; 0, the request's first search, its first context's list of documents (tool records) or of the "
            + 'catalog\'s versions (tool records, call {"catalog": true}), or its first context\'s summary of an entity.',
    }),
    tool: z.enum(PARTIAL_READ_TOOLS),
    why: annotate(z.enum(PARTIAL_READ_WHYS), {
        description: 'not_complete: a list or a graph no reply of which said "complete" from its first page; cut: an identity\'s summary that leaves a part of a '
            + 'list out, a first context\'s list of documents or of the catalog\'s versions where the reader may read more than it lists, or a computation whose reply shows a part of its '
            + 'rows; ranked: a search, which shows the nearest alone.',
    }),
    call: annotate(z.looseObject({}), { description: "The read's call, masked, its cursor aside: the set to read on, for a list, a graph, a summary or a computation." }).optional(),
}), { description: 'A read an answer rests on that did not read its set whole.' }));

export const StatedLine = component('StatedLine', annotate(z.strictObject({
    documentId: z.string(), table: z.number().int().min(1), line: z.number().int().min(1),
    value: annotate(z.string().nullable(), { description: "The value's cell as the line writes it, masked, whatever it holds: an amount's tag, a plain number or another text." }),
    day: annotate(z.string().regex(DAY).nullable(), { description: 'The day its document states: the day it says it was issued, else the one day it covers, else a statement\'s own; null where it states none.' }),
}), { description: 'A value of a unit stated twice: the line that states it last, its document, its table and its line, its value and its document\'s day.' }));

export const UnitStatedTwice = component('UnitStatedTwice', annotate(z.strictObject({
    unit: annotate(z.string(), { description: "The unit's text as its line writes it, masked." }),
    values: annotate(z.array(StatedLine).min(2), { description: 'Each value its lines give, by the line that states it last, the latest stated first: the computation took none of them.' }),
    valuesTotal: annotate(z.number().int().min(3), { description: 'How many values its lines give, where more than shown.' }).optional(),
}), {
    description: 'A unit whose lines give values no proof orders on the computation\'s day, in a computation the answer rests on: two documents\' values stand beside '
        + 'each other until the period one of them covers, after the other\'s, has passed. Decided on the value\'s cell as the store holds it, masked, '
        + 'the spaces around it and its case aside, so two amounts\' tags differ whatever their values; each value given with its document and its day.',
}));

export const SearchAnswer = component('SearchAnswer', annotate(z.strictObject({
    want: z.enum(['answer', 'reason']),
    text: annotate(z.string(), { description: 'The answer, masked as the rows are: their tags as stored, a computed value its handle.' }),
    stated: annotate(z.boolean(), {
        description: 'True where the model said the answer comes from the memory and the rows it rests on are ones the search showed, or the handles it '
            + 'cites name computations that read the memory: lines of its tables, a value a read showed, or an earlier such result. False '
            + 'otherwise: the text answers from what the model knows from its training, or says it does not know, resting on no row; or, where no '
            + 'answer came, noAnswer says why. Never read off the text.',
    }),
    from: annotate(z.enum(ANSWER_FROM), {
        description: 'Where an answer came, where its model says it comes from: memory, the rows it rests on or the handles it cites, exactly where '
            + 'stated is true; knowledge, what the model knows from its training; unknown, that it does not know. Absent where no answer came.',
    }).optional(),
    complete: annotate(z.boolean(), {
        description: 'True where the answer rests on a read of the memory and every read it rests on read its set whole, in the tools\' own words: the reads that '
            + 'showed its rows -- a computation answered in clear on lines, cited by its step, among them -- and the tagged values its text writes, and those its '
            + 'handles\' computations took their lines or values from. An answer that rests on none of these rests on every read of its request, the first search '
            + 'and every computation among them, and is never complete. False otherwise too: a direct answer, which rests on the first search alone, and an '
            + 'answer the memory does not state. Never the model\'s word.',
    }),
    partialReads: annotate(z.array(PartialRead), { description: 'The reads the answer rests on that did not read their set whole, each set once, by the first read of it; none where it rests on no read.' }),
    reasoned: annotate(z.boolean(), { description: 'Whether the agent answered: always for reason; for answer, where the rows did not state it.' }),
    steps: annotate(z.number().int().min(0), { description: "The agent's steps, each one completion of the masker's; 0 for a direct answer." }),
    restsOn: z.array(RestingRow),
    handles: annotate(z.array(z.string().regex(RESULT_TAG)), { description: "The handles the text cites, each a computation's of this request, its value sealed by the masker." }),
    unitsStatedTwice: annotate(z.array(UnitStatedTwice).min(1), { description: 'Each unit stated twice that the computations the answer rests on show in their replies; absent where none.' }).optional(),
    unitsStatedTwiceTotal: annotate(z.number().int().min(2), {
        description: 'How many such units the computations count, where more than they show: those given and, for each set of lines a computation read, '
            + 'those it counted past them, so that two reads of other filters that share lines count a unit in each. Only beside unitsStatedTwice, and more than '
            + 'the units it gives.',
    }).optional(),
    values: annotate(z.array(TagValue), {
        description: 'Rendered in clear: each distinct tag and handle of its text, in the order they first stand, beside its value or why it stays a tag: a name '
            + 'by the first row it rests on that holds it, else as the question, or a page, a brief or a record the reader reads, wrote it; a Tier 3 value '
            + 'by the question\'s writing, or by the one that a row the reader reads names as its own; a handle by its result, whole, what it did not read '
            + 'said, one not defined beside what it read and its branch, where every family its plan read may leave.',
    }).optional(),
    noAnswer: annotate(z.strictObject({
        cause: annotate(z.enum(NO_ANSWER_CAUSES), {
            description: 'The one check that ended the answer. model_declined: the model declined the question; time_ran_out: the request\'s time ran '
                + 'out before an answer; no_usable_step: the model\'s last step held no answer that could be read; no_supported_answer: the model said its '
                + 'answer came from the memory, and no row the search showed nor a computation that read the memory holds it up; unheld_forms: the model\'s '
                + 'answer wrote a tag or a computation\'s handle that nothing it read or computed holds, or a tag copied wrong. None is a word on the memory.',
        }),
        action: annotate(z.enum([...new Set(Object.values(NO_ANSWER_ACTIONS))] as [string, ...string[]]), {
            description: 'What to do next, as a problem\'s action: fix_request, the question asked in other words, where the model declined it; retry, the '
                + 'same search asked again. The rows the search found are in the reply.',
        }),
    }), { description: 'Where no answer came: why, and what to do next, which the text says in words; absent where an answer came.' }).optional(),
    marksUnused: annotate(z.number().int().min(0).max(CLEAR_NAMES_MOST), {
        description: 'Where the search marked names (clear): how many the model that wrote the answer was not shown, those that tie to no tag of '
            + "the rows it read, whose family the policy keeps masked, or all of them where no step showed it any. Never which.",
    }).optional(),
    part: annotate(z.strictObject({
        tags: annotate(z.array(z.string()).min(1), { uniqueItems: true, description: "Each distinct tag of the prompt the direct answer's model was shown, in the order they first stand: the slots of the rendering's part place." }),
    }), {
        description: "Where the search marked names (clear) and the model shown them at the direct answer came to no answer of the whole question, the "
            + 'agent reading on for it: the place beside the answer where the masker seals what that model found of the question, or nothing, for the '
            + 'reply key; the core reads none of it. Rendered in clear, it gives way to releasedPart.',
    }).optional(),
    releasedPart: annotate(z.strictObject({
        from: annotate(z.enum(['memory', 'knowledge']), { description: 'Where what it found comes from, as its model says: the rows shown it, or what it knows.' }),
        text: annotate(z.string().min(1), { description: 'What the model shown the marked names found of the question, as it wrote it.' }),
        values: annotate(z.array(TagValue), { description: 'Each distinct tag of its text, in the order they first stand, beside its value or why it stays a tag.' }),
    }), {
        description: 'Rendered in clear, where the model shown the marked names at the direct answer found part of the question: what it found, beside '
            + 'the answer the agent read on to; absent where it found none.',
    }).optional(),
}), { description: "The answer member of a search's reply where it asked for an answer or its reason: what the core wrote, masked, its handles where computed values stand; rendered in clear, the values beside them." }));

export const ReleasedCandidates = component('ReleasedCandidates', annotate(z.strictObject({
    tags: annotate(z.array(z.string()), { uniqueItems: true, description: "Each distinct tag and handle of the prompt the answer's model was shown, in the order they first stand: the slots of the rendering's released place." }),
    restsOn: annotate(z.array(RestingRow), { uniqueItems: true, description: 'Every row the answer may rest on: each a reply showed, but a brief, and each computation answered in clear, by its step.' }),
    partialReads: annotate(z.array(PartialRead), { uniqueItems: true, description: 'Every read of the request that did not read its set whole, each set once, by its first read.' }),
    unitsStatedTwice: annotate(z.array(UnitStatedTwice), { uniqueItems: true, description: 'Every unit stated twice that a read or a computation of the request names.' }),
    handles: annotate(z.array(z.string().regex(RESULT_TAG)), { uniqueItems: true, description: "The handles of the request's computations its prompt showed, each among tags." }),
}), { description: 'What an answer whose model was shown marked names may rest on and hold, listed by the core before any value opened: its rendering picks among them.' }));

export const ReleasedSearchAnswer = component('ReleasedSearchAnswer', annotate(z.strictObject({
    want: z.enum(['answer', 'reason']),
    reasoned: annotate(z.boolean(), { description: 'Whether the agent answered: always for reason; for answer, where the rows did not state it.' }),
    steps: annotate(z.number().int().min(0), { description: "The agent's steps; 0 for a direct answer." }),
    marksUnused: annotate(z.number().int().min(0).max(CLEAR_NAMES_MOST), { description: 'How many of the names the search marked the model that wrote the answer was not shown. Never which.' }),
    released: annotatedRef(ReleasedCandidates, { description: 'What the answer may rest on and hold: the rendering says what it picks of them.' }),
}), {
    description: "The answer member of the encrypted reply's plaintext where a model was shown the names the search marked: what the core wrote of it, "
        + "which holds none of what that model wrote. Its text, where it comes from and what it rests on are sealed by the masker for "
        + "the reply key, in the rendering's released place (gbreply/1); the client opens them into a SearchAnswer, the text as the model wrote it.",
}));

export const SearchResult = component('SearchResult', annotate(z.looseObject({
    data: z.array(SearchRow),
    partial: z.boolean(),
    presentation: Presentation,
    answer: annotate(exclusive([SearchAnswer, ReleasedSearchAnswer]), {
        description: 'Where the search asked for an answer or its reason: the answer, beside the rows found; in the plaintext of a reply whose answer a '
            + 'model wrote once shown the names the search marked, its released member, which the client opens into the answer.',
    }).optional(),
}), { description: "A search's rows, and its answer where one was asked: on the core the plaintext of the encrypted reply (gbcrep/1), its rendering in clear beside it (gbreply/1); at the edge the answer on TLS." }));

export const ConversationAsked = component('ConversationAsked', annotate(z.strictObject({
    private: annotate(z.boolean(), {
        default: false,
        description: "true keeps every fact its turns remember to its author alone, none published to the Space's members; false publishes "
            + 'each where the credential may publish, as an ingest that asks it does.',
    }).optional(),
    offRecord: annotate(z.boolean(), {
        default: false,
        description: 'true: its turns remember nothing, whatever a turn says: the model is offered no tool to remember, and every reply says so.',
    }).optional(),
}), { description: "What a conversation is created with: its two choices of what its turns remember, its body's only members." }));

export const Conversation = component('Conversation', annotate(z.strictObject({
    conversationId: z.string().regex(CONVERSATION_ID),
    spaceId: z.string().regex(MINTED_SPACE_ID),
    private: z.boolean(),
    offRecord: z.boolean(),
    createdAt: z.iso.datetime(),
}), { description: 'A conversation, its author\'s alone: its id, the Space its turns read and remember in, its two choices, and when it was created.' }));

/** A conversation as its author's list shows it: no word of its thread, which its history alone gives. */
export const ListedConversation = component('ListedConversation', annotate(z.looseObject({
    ...Conversation.shape,
    lastPosition: annotate(z.number().int().min(0).max(THREAD_POSITION_MOST), {
        description: "The place of its thread's last message, 0 where it never had one: a message deleted since keeps its place, so a thread can hold fewer.",
    }),
}), { description: "A conversation of the caller's own list: what its creation answered, and how far its thread goes." }));

export const ConversationPage = component('ConversationPage', annotate(z.looseObject({
    data: z.array(ListedConversation),
    nextCursor: z.string().nullable(),
}), { description: "A page of the caller's own conversations, by their ids. One of a Space the caller reads no longer is left out, so that a page can hold fewer than asked, none too, with another after it: only a null nextCursor ends the list." }));

export const ChatPayload = component('ChatPayload', annotate(z.strictObject({
    text: annotate(z.string().min(1), {
        description: "The turn: what its speaker says, as written, in clear inside the envelope alone. The masker masks it once, for the thread "
            + "and for the question its search reads; a text past the masker's bound is 413 content_too_long.",
    }),
    speaker: annotate(z.enum(['person', 'agent']), {
        description: "Who says it, as an ingest's speaker: a member's session and a key naming an end user a person unless said, a key alone its "
            + "app's agent, never a person (400 invalid_request, issue speaker_undeclarable).",
    }).optional(),
    clear: searchAsks.clear,
    pad: annotate(z.string().regex(/^0*$/).max(CLEAR_WIDTH), {
        description: `Zeros the client mints beside clear, never given: clear's JSON and these zeros take ${CLEAR_WIDTH} bytes together, so that the `
            + 'envelope is as long whatever names are marked.',
    }).optional(),
}), {
    description: "The payload in clear inside a turn's envelope (op chat), read strictly by the masker: what is said and by whom, and the names "
        + "its answer's model is shown. Its conversation, its Space, its own id (msg) and what it wants (want) are the envelope's header's.",
}));

/**
 * The most a turn's answer proposes forgotten, and so a confirmation takes: the fusion's passages, its rows and their copies, each channel's K
 * (2 * CHANNEL_K); what displaces each row (ANSWER_K); one fact a character of its thread's window (THREAD_CHARACTERS); and, within what is
 * left, each document its model names that stands beside a row or states what holds now in the place of a row's value.
 * services/core/src/http/turnThread.test.ts holds it to them.
 */
export const FORGET_MOST = 2 * 40 + 10 + 6_000;

/** What its asker does about the documents a turn's answer left out past FORGET_MOST: one sentence, every reply's. */
export const FORGET_LEFT_OUT_STEP = 'Confirm in one call those it proposes that you mean to forget (forgetFacts), then ask in a new turn (sendMessage) to forget '
    + 'those it left out, which its answer proposes anew.';

/** What a turn remembered, as its reply says it and its thread keeps it: a turn's reply, and the history's messages. */
export const TurnMemory = component('TurnMemory', annotate(z.strictObject({
    offered: annotate(z.boolean(), { description: 'Whether the model was offered the remember tool: never for rows, nor in a conversation off the record.' }),
    offRecord: annotate(z.literal(true), { description: 'The conversation is off the record: nothing it says is remembered, whatever a turn asks.' }).optional(),
    remembered: annotate(z.array(z.strictObject({
        memoryId: annotate(z.string().regex(RESERVED_MEMORY_ID), { description: "The fact's memory, an id of the core's reserved form, bound to this turn." }),
        text: annotate(z.string(), { description: 'The fact as written, masked as the reply is: what is remembered, in its speaker\'s words.' }),
        published: annotate(z.boolean(), { description: "Whether the Space's members read it, as a published document; else its asker alone." }),
        readers: z.enum(['members', 'you']),
        keptPrivate: annotate(z.enum(['private', 'agent_text', 'end_user']), {
            description: "Why it is its asker's alone: the conversation is private; a model answering its thread, in this turn or an earlier one, was shown an "
                + "agent's text -- what an agent wrote, in a row, a document's brief, a type its write created or a tool's reply, a key's own words aside -- or an "
                + "agent's turn; an end user's facts are never published.",
        }).optional(),
        ifPublished: annotate(z.literal('members'), { description: "Who would read it, published by its asker's gesture, a later turn whose pub names it: the Space's members." }).optional(),
        replaces: annotate(z.strictObject({ document: z.string().regex(SHOWN_ID), because: z.enum(REPLACES_BECAUSE) }), {
            description: "The memory it replaces, whole, by the id its turn showed it by: a row's document, or a fact's id as its thread listed it "
                + 'kept. wrong, it corrects it, which stays visible as corrected; changed, it changed since. A fact of it that still holds is written '
                + 'again, an item of its own.',
        }).optional(),
        replacement: annotate(z.enum(['bound', 'unbound']), {
            description: "Whether its write bound the memory it replaces, at the version the turn showed it at -- a fact's, its one -- read under the "
                + "asker's rule at the write; unbound in the same words for a memory none holds, one the asker may not read, one the turn did not "
                + 'show, one written again since, and a document that is no memory.',
        }).optional(),
    })), { description: 'Each fact the turn remembered, a memory of its own whose stages the worker runs; one that corrects or changes a memory names it.' }),
    publication: annotate(z.strictObject({
        memoryId: annotate(z.string().regex(RESERVED_MEMORY_ID), { description: "The copy's memory, bound to this turn, read by the Space's members." }),
        from: annotate(z.string().regex(RESERVED_MEMORY_ID), { description: 'The private fact its pub named, which stays its asker\'s beside it.' }),
        text: annotate(z.string(), { description: 'The copy as written, masked as the reply is.' }),
        readers: z.literal('members'),
        replaces: annotate(z.strictObject({ document: z.string().regex(SHOWN_ID), because: z.enum(REPLACES_BECAUSE) }), {
            description: 'The memory the private fact replaces, as its turn named it, by the id that turn showed it by, which the copy replaces for '
                + 'the Space\'s members too.',
        }).optional(),
        replacement: annotate(z.enum(['bound', 'unbound']), {
            description: "Whether the copy's write bound it, at the version the private fact's write bound, read under the asker's rule at this "
                + "turn, in the same words as a fact's: unbound where the private fact's write bound none.",
        }).optional(),
    }), { description: "The fact this turn's gesture published: written again, marked as published by this turn's credential." }).optional(),
    notKept: annotate(z.array(z.strictObject({
        place: annotate(z.number().int().min(1).max(4294967295), { description: "Its place among the facts the turn's model wrote, from 1, each list after the one before it." }),
        why: annotate(z.enum([...FACT_NOT_KEPT, 'not_permitted', 'space_rekeying']), {
            description: "Why it was not kept: a word or a value of it its speaker did not say -- offered to her, kept where the model names beside "
                + 'it, at her next turn, words of that turn --; an item of no form, or a fact of no words; its words refused for what they hold, as a '
                + 'masking refuses a text; a tag or a handle no '
                + 'source shows; more names than a write holds, or a dictionary past its pieces; a credential that may not write memory; a Space mid-rekey.',
        }),
        text: annotate(z.string(), { description: 'The fact as written, masked as the reply is, where it is offered or was refused whole.' }).optional(),
    })), { description: 'Each fact the model wrote that was not kept, by its place, and why.' }).optional(),
    forget: annotate(z.array(z.strictObject({
        id: annotate(z.string(), {
            description: "A memory its model proposes forgotten, by the id the turn showed it by: a fact's id as its thread lists it kept, or a document's "
                + "-- a row's, a copy of a row's words, what displaces a row, one beside a row, one that states what holds now in the place of a row's "
                + "value --, a fact's id where its thread lists that document.",
        }),
        text: annotate(z.string(), {
            description: "What it says, as the turn showed it, masked as the reply is: a fact's text, a row's -- each copy's its row's --, the words of what "
                + 'displaces a row; of a document beside a row, the value it stands with, or where it states none its field and why as the row lists it; '
                + "of one that states what holds now in the place of a row's value, the value that holds now.",
        }),
        forgetBy: annotate(z.enum(['you', 'its_author_or_an_administrator']), {
            description: "Who may forget it: you, where it is yours or you own or administer the project; else its author, the project's owner or an "
                + "administrator, whom a confirmation of yours refuses not_permitted. A copy's is its row's: one writer wrote both.",
        }),
    })), {
        description: `The memories its model proposes forgotten, of those its thread or its rows showed it, as its asker asked, ${FORGET_MOST} at the most: `
            + 'the facts its thread lists it names; each row it names with the same writer\'s copies of its words that the search found, which its '
            + 'model is never shown -- a copy the search did not find is not proposed, and stays --; what it names that displaces a row; then each '
            + 'document it names that stands beside a row or states what holds now in the place of a row\'s value, in its order, those past the bound '
            + 'left out (forgetLeftOut). An id stands once, with the text of the first of these that it is. A document of pages may be among them: its '
            + 'confirmation answers not_found, since only a memory is forgotten so. The turn deletes none; its asker\'s client deletes those she '
            + 'confirms, forgetFacts, every one in one call, a row\'s copies with it: the confirmation that forgets one retires this answer, which '
            + 'rested on them, and a later confirmation of it answers answer_retired. A document only an agent\'s tool showed is not proposed.',
    }).optional(),
    forgetLeftOut: annotate(z.strictObject({
        count: annotate(z.number().int().min(1), { description: `How many documents its model named past the ${FORGET_MOST} memories the answer proposes.` }),
        nextStep: annotate(z.literal(FORGET_LEFT_OUT_STEP), { description: 'What to do about them.' }),
    }), { description: 'Where its model named more than the answer proposes: how many documents it left out, and the next step.' }).optional(),
}), {
    description: "What the turn remembered: our model's answers never are; each fact is its speaker's, a turn its release answered as any "
        + "other: kept by its masked completions, before the release and, where the release says the turn asks what none kept, after.",
}));

export const ForgettingAsked = component('ForgettingAsked', annotate(z.strictObject({
    ids: annotate(z.array(z.string().max(36)).min(1).max(FORGET_MOST), {
        description: "The ids its answer proposed forgotten (TurnMemory.forget) its asker confirms, each as the answer named it, every one she means "
            + 'to forget in this one call: once a confirmation forgot one, the proposing answer is retired with what it rested on, and a later '
            + 'confirmation of it answers 410 answer_retired, its other ids forgotten only by asking again in a new turn. Those it named not are '
            + 'not_proposed, nothing of them read.',
    }),
}), { description: "A confirmation of the memories a turn's answer proposed forgotten, every one its asker means to forget at once." }));

export const Forgetting = component('Forgetting', annotate(z.strictObject({
    forgotten: annotate(z.array(z.string()), { description: 'The ids forgotten: each memory deleted with every answer derived from it, in any thread.' }),
    notForgotten: annotate(z.array(z.strictObject({
        id: z.string(),
        why: annotate(z.enum(['not_proposed', 'not_found', 'not_permitted']), {
            description: "not_proposed, an id the answer did not propose; not_found, no memory of the Space under it, a document of pages among them; "
                + "not_permitted, another's, which its author, the project's owner or an administrator forgets.",
        }),
    })), { description: 'The ids not forgotten, each with why.' }),
}), {
    description: 'What a confirmation forgot, and what it did not. Where it forgot one, the answer that proposed them is retired with it, and a '
        + 'later confirmation of that proposal answers 410 answer_retired.',
}));

export const ChatResult = component('ChatResult', annotate(z.looseObject({
    conversationId: z.string().regex(CONVERSATION_ID),
    message: annotate(z.string().regex(CLIENT_MEMORY_ID), { description: "The turn's own id, its envelope's msg." }),
    data: z.array(SearchRow),
    partial: z.boolean(),
    presentation: Presentation,
    answer: annotate(exclusive([SearchAnswer, ReleasedSearchAnswer]), {
        description: "Where the turn wants an answer or its reason: the answer, as a search's, in the plaintext of a reply whose answer a model "
            + 'wrote once shown the names the turn marked, its released member. Asked again with its key, the answer as stored.',
    }).optional(),
    memory: TurnMemory,
}), { description: "A turn's reply: its conversation and its id, the rows its search found and its answer where one was asked; the plaintext of the encrypted reply (gbcrep/1), its rendering in clear beside it (gbreply/1)." }));

/** A message of a conversation's thread as a page of its history shows it, its text and its answer masked as the thread keeps them. */
export const MaskedMessage = component('MaskedMessage', annotate(z.strictObject({
    position: annotate(z.number().int().min(1).max(THREAD_POSITION_MOST), { description: "Its place in the thread, from 1: the conversation's order." }),
    role: annotate(z.enum(['turn', 'answer']), { description: "A turn its speaker sent, or our model's answer to the turn before it." }),
    speaker: annotate(z.enum(['person', 'agent']), { description: "A turn's: who it says spoke, as its envelope's payload declared it." }).optional(),
    writtenAt: annotate(z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/), {
        description: "When its turn's write committed, in UTC to the microsecond: the conversation is its reader's own.",
    }),
    text: annotate(z.string(), {
        description: "Its text, masked as the thread keeps it: a turn's values under its write's tags, an answer's as its completion masked them; a "
            + "released answer's, the thread's note, what it was answered sealed for its reader alone.",
    }),
    answer: annotate(exclusive([SearchAnswer, ReleasedSearchAnswer]), {
        description: "An answer's member, as its reply held it; a released answer's, only where a page in clear opens it.",
    }).optional(),
    memory: annotatedRef(TurnMemory, { description: "What its turn remembered, as its reply said it: on an answer, and on a turn of rows, which no answer follows." }).optional(),
}), { description: "A message of a conversation's thread, as its history shows it." }));

/** A history's page: the thread's messages after the cursor's, by their place, as many as the limit at the most, and the next page's cursor. */
const historyPage = {
    data: annotate(z.array(MaskedMessage), { description: "The thread's messages after the cursor's, by their place, as many as the limit at the most." }),
    nextCursor: annotate(z.string().nullable(), { description: "The next page's cursor, the last message's place: none where no message follows." }),
};

export const MaskedMessagePage = component('MaskedMessagePage', annotate(z.strictObject(historyPage), {
    description: 'A page of the masked history: the plaintext of the encrypted reply of readMaskedHistory (gbcrep/1).',
}));

export const HistoryResult = component('HistoryResult', annotate(z.strictObject({ ...historyPage, presentation: Presentation }), {
    description: "A page of the history asked under its envelope: the plaintext of the encrypted reply of readHistory (gbcrep/1), its messages masked "
        + "as the thread keeps them and its presentation; rendered in clear, the masker's rendering beside it (gbreply/1), each message's values "
        + 'beside its tags and each released answer it opens.',
}));

export const HistoryPayload = component('HistoryPayload', annotate(z.strictObject({}), {
    description: "The payload in clear inside a history's envelope, read strictly by the masker: none of its own, the page its header's (lim, cur).",
}));
