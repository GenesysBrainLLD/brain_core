// The internal channel masker -> core: what the edge in the masker asks of the core
// on mTLS for a client that does not seal. An admission -- an ingest's, a search's -- hands the SHA-256 of the bearer alone, never the
// bearer, and answers what the masking needs, the caller the edge counts the call against (EdgeCaller) and a
// ticket, the core's word on what it admitted, which the call after it takes in place of the credential: the enqueue, or the search. A job's
// read, a credential's alone and an administrator's list of a project's identities complete it. Nothing here is content or a credential: a
// digest, wraps the core cannot open, the masked text.
// Hand-written readers, as the rest of the package's: the masker reaches no package of node_modules, and each side holds what it reads to
// its shape. The grammars the edge holds a request to before any call -- a job's id, the operation's key, a search's bounds -- are here,
// where the core's surface and the masker both reach: one copy each. A project's id and a Space's it holds to the form the core mints
// (packages/seal, MINTED_PROJECT_ID and MINTED_SPACE_ID), and the channel carries them in its wider grammars, PROJECT_ID and SPACE_ID.

import { TIER12_TYPES, type Tier12Type } from '../../gbtag/src/grammar.ts';
import { VOCABULARY_MOST_ENTRIES, VOCABULARY_MOST_IDS, isVocabularyEntry, isVocabularyId, isVocabularyTypes, vocabularyKeysRoom } from '../../gbtag/src/vocabulary.ts';
import { CLEAR_NAMES_MOST, UUID_V4, holdsRendered } from '../../seal/src/formats.ts';
import {
    CONTINUATION_FORM, QUESTION_WANTS, RESULT_KINDS, RESULT_TAG, isReleasedAnswerMember, isSearchAnswerMember, type QuestionWant, type ReleasedAnswerMember, type ResultKind,
    type SealedResult, type SearchAnswerMember,
} from './answer.ts';
import { CLIENT_MEMORY_ID, DOCUMENT_ID, RESERVED_MEMORY_ID, type Replaces } from './completion.ts';
import type { TypedRecords } from './typed.ts';
import { COPIES_MOST, isCopies, isStrictTag } from './copies.ts';
import { isNameKeyList, isVetoes, type Vetoes } from './identity.ts';
import { isMaskingProfile, type MaskingProfile } from './profile.ts';
import { isWordKeys } from './wordKeys.ts';
import { RELEASE_FAMILIES, TLS_CLEAR, isExitPolicy, isFamilies, isNameRelease, isPresentation, type ExitFamily, type ExitPolicy, type HeldName, type NameRelease, type Presentation } from './policy.ts';

/** Each call's path on the core's internal listener. */
export const EDGE_CORE_PATHS = Object.freeze({
    admission: '/v1/edge/admission',
    job: '/v1/edge/job',
    credential: '/v1/edge/credential',
    spaces: '/v1/edge/spaces',
    ingest: '/v1/ingest',
    searchAdmission: '/v1/edge/search-admission',
    search: '/v1/edge/search',
    identityList: '/v1/edge/identity-list',
} as const);

/** The header the admission's ticket travels in to the call after it, the enqueue or the search, in place of a subject's name: what the core verifies there. */
export const ADMISSION_TICKET_HEADER = 'gb-admission-ticket';

/** A Space's id as the channel carries it, one the edge or the core has read already: what clusters_cluster_id_format admits. */
export const SPACE_ID = /^[A-Za-z0-9_-]{1,128}$/;

/** The most Spaces one search reads, as an envelope names at most; the most rows (the core's ANSWER_K) and the most fields it may be asked for. */
export const SEARCH_MOST_SPACES = 50;
export const SEARCH_MOST_ROWS = 10;
export const SEARCH_MOST_FIELDS = 20;
/**
 * The fields a search's rows may be asked for, by their names, and a job's: closed lists, which every reader of what a client writes holds
 * a request to before the core reads it -- the sealed payload's masker, the edge, both MCPs, the SDKs and the CLI through the surface --,
 * and which each side of the channel holds the other's call to.
 */
export const SEARCH_FIELDS = Object.freeze(['spaceId', 'documentId', 'ordinal', 'page', 'score', 'text', 'isTable', 'brief', 'writtenAt', 'order', 'source', 'speaker', 'mine',
    'app', 'host', 'version', 'day', 'dayIs', 'displaced', 'alsoSaid'] as const);
/**
 * What a search's row says of its writing and of what stands beside its words -- its day, what displaces it, the other days its writer said
 * them --, which every row carries whatever its fields: a closed list of SEARCH_FIELDS.
 */
export const SEARCH_WRITTEN_FIELDS = Object.freeze(['writtenAt', 'order', 'source', 'speaker', 'mine', 'app', 'host', 'version', 'day', 'dayIs', 'displaced', 'alsoSaid'] as const);
/**
 * The members a search's row lists what stands beside its statement in its unit under, a member for each why, in the order a rendering in
 * clear reads them: its unit's other values in front, undecided or not compared; what challenges it; what it challenges.
 */
export const SEARCH_BESIDE = Object.freeze(['undecided', 'not_compared', 'challenged', 'challenges'] as const);

/** The values a row lists beside its statement, in SEARCH_BESIDE's order and each list's: an entry's value, none for one that states none. */
export const besideValuesOf = (row: Readonly<Record<string, unknown>>): Array<string | null> => SEARCH_BESIDE.flatMap((why) => {
    const list = row[why];
    return Array.isArray(list) ? list.map((entry: unknown) => (entry !== null && typeof entry === 'object' && typeof (entry as { value?: unknown }).value === 'string'
        ? (entry as { value: string }).value : null)) : [];
});
export const JOB_FIELDS = Object.freeze(['jobId', 'kind', 'state', 'attempts', 'enqueuedAt', 'finishedAt', 'outcome', 'documentId', 'version', 'laterStages'] as const);

/** Those answered only where `?fields=` names them: a client refuses whole an answer with a member it does not know, and one of the first release knows none of these. */
export const JOB_FIELDS_ASKED = Object.freeze(['laterStages'] as const);

/** The most characters a job's fields hold as `?fields=` writes them, comma separated, each once: what reads the list holds it to before it splits it. */
export const JOB_FIELDS_MAX_CHARACTERS = JOB_FIELDS.join(',').length;

/**
 * Who a write says spoke, and what it is: a person or her agent, a text uploaded or a statement. The core holds each to what the writer's
 * credential may declare and gives the door's default where a write says none (services/core/src/http/ingestWrite.ts, writingOf).
 */
export const SPEAKERS = Object.freeze(['person', 'agent'] as const);
export const SOURCES = Object.freeze(['document', 'said'] as const);
export type Speaker = typeof SPEAKERS[number];
export type Source = typeof SOURCES[number];
/**
 * The speaker's zone: her offset from UTC at the write's or the turn's instant, in whole minutes east of UTC (UTC+9 540, UTC-8 -480), from
 * UTC-12 to UTC+14, the offsets in use: the widest of the IANA time zone database, Etc/GMT+12 and Pacific/Kiritimati. The day a statement
 * said attests is its instant's date there, UTC where a write names none (services/core/src/schema/core-hierarchy.ts, stated_day).
 */
export const ZONE_LEAST = -720;
export const ZONE_MOST = 840;
export const isZone = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= ZONE_LEAST && (value as number) <= ZONE_MOST;
/** The most writers a read narrows to, and their grammar: `mine`, the reader's own rows, or an app by its id. */
export const WRITERS_MOST = 20;
export const WRITER = /^(mine|app_[a-f0-9]{24})$/;
/** Whether a read's writers are 1 to WRITERS_MOST of WRITER's grammar, each once. */
export const isWriters = (list: unknown): list is readonly string[] => Array.isArray(list) && list.length >= 1 && list.length <= WRITERS_MOST
    && list.every((item) => typeof item === 'string' && WRITER.test(item)) && new Set(list).size === list.length;
/** Whether a read's source is one of SOURCES. */
export const isSource = (value: unknown): value is Source => (SOURCES as readonly unknown[]).includes(value);

/** Whether `list` is 1 to `most` names of `set`, each once. */
export const fieldsOf = (list: unknown, set: readonly string[], most: number): list is readonly string[] => Array.isArray(list) && list.length >= 1
    && list.length <= most && list.every((field) => typeof field === 'string' && set.includes(field)) && new Set(list).size === list.length;

/** A job's id: 'job_' and 32 lowercase hex, 16 bytes of a CSPRNG (services/core/src/schema/ingest-queue.ts). */
export const JOB_ID = /^job_[a-f0-9]{32}$/;

/**
 * The operation's key: a lowercase UUIDv4, the form our clients mint (packages/seal, UUID_V4), bare or as a structured field's string
 * (RFC 8941, in double quotes), the key the first group or the second. The one copy the core's routes and the edge read.
 */
export const IDEMPOTENCY_KEY = new RegExp(`^(?:"(${UUID_V4.source.slice(1, -1)})"|(${UUID_V4.source.slice(1, -1)}))$`);

/**
 * The prefixes of the bearers, by credential: a session's and a key's, bound to a client's key and held at the
 * core alone with their proofs; an edge credential's, unbound, held at the edge alone. The one copy: the core's constants are these
 * (services/core/src/session/sessions.ts, keys/apiKeys.ts, http/requestHeaders.ts), and the edge refuses a bound one by its prefix.
 */
export const BEARER_PREFIXES = Object.freeze({ session: 'gbs_', apiKey: 'gbk_', edge: 'gbe_' } as const);

/** A bearer's secret after its prefix: 32 bytes of a CSPRNG in base64url, unpadded, 43 characters (services/core/src/bearer/bearerSecret.ts). */
export const BEARER_SECRET = /^[A-Za-z0-9_-]{43}$/;

/** The Authorization field of a bearer (RFC 6750): the scheme in any case, one space or more, the bearer. The one reading, the core's and the edge's. */
export const BEARER_AUTHORIZATION = /^bearer +(.+)$/i;

/** A SHA-256, in lowercase hex: a bearer's, a key's. */
export const SHA256_HEX = /^[a-f0-9]{64}$/;

/** The edge's audiences: the REST edge's credential, a session's child, and the hosted MCP's, its authorization server's. */
export const EDGE_AUDIENCES = Object.freeze(['edge-rest', 'edge-mcp'] as const);
export type EdgeAudience = typeof EDGE_AUDIENCES[number];

/** A wrap as the core carries it, opaque to it: the masker opens the one whose kid it holds (calls/wraps.ts). */
export type EdgeWrap = { readonly purpose: number; readonly space: string | null; readonly counter: number; readonly kid: string; readonly blob: string };

/**
 * A key of its operation that a call of the hosted MCP's may have been written under, by its SHA-256, and what the id of its memory may have been
 * made of there, the call's own time's first: each drawn of the call under a key of the masker's (services/masker/src/edge/mcp/sameCall.ts), and for
 * no caller, whom the masker does not know before the core has read the credential. What is stored is made of them for the caller (callersOwn).
 */
export type EdgeCallKey = { readonly keyDigest: string; readonly memories: readonly string[] };

/** The most keys an admission names one call by: its own time's and the time before's, for each of sixteen keys of the masker's ring at the most. */
export const CALL_KEYS_MOST = 32;
/** The most ids a call's memory may have under one of its keys: the two that share it. */
const CALL_MEMORIES_MOST = 2;

/** What each thing drawn of a call is, as the text that makes it its caller's opens (callersOwn). */
export const CALLERS_OWN = Object.freeze({ key: 'gbcall/1 operation', memory: 'gbcall/1 memory' } as const);

/**
 * The text whose SHA-256 is the caller's own of what was drawn of a call for none, so that no two callers share an operation's key or a memory: what it
 * is, what was drawn, the host's client id and the subject, a line each, of which the last alone may hold a line's end, so that it reads one way. The core
 * digests it in the statement that reads the credential (services/core/src/repositories/edgeAdmission.ts), from what it read there and nothing it was told;
 * the masker, from the caller that the core's answer names, for the memory's id.
 */
export const callersOwn = (what: keyof typeof CALLERS_OWN, drawn: string, { subject, host }: Pick<EdgeCaller, 'subject' | 'host'>): string => `${CALLERS_OWN[what]}\n${drawn}\n${host ?? ''}\n${subject}`;

/**
 * What an admission names its ingest's operation by: its client's key, by its SHA-256; or, a call of the hosted MCP's, whose host gives none, every key that
 * the same call may have been written under, its own the first, which the core answers for together: the job of whichever it was written under, or none.
 */
export type EdgeOperation = { readonly idempotencyKeyDigest: string; readonly sameCall?: undefined } | { readonly sameCall: readonly EdgeCallKey[]; readonly idempotencyKeyDigest?: undefined };

export type EdgeAdmitRequest = EdgeOperation & {
    readonly credentialDigest: string;
    readonly audience: EdgeAudience;
    readonly projectId: string;
    readonly spaceId: string;
    readonly operation: 'ingest';
    /** On the edge's admission again of one request, after the enqueue refused it and wrote nothing: the first admission's ticket, whose receipt the core keeps. */
    readonly priorTicket?: string;
    /** The page the payload's provenance names, read in clear by the edge: what the core reads the document's session by. */
    readonly page?: { readonly sourceDoc: string; readonly pageNumber: number; readonly version?: string };
    /** The memory the payload names as replaced, its document, read in clear by the edge: what the core reads its writer's candidate of its Space for. */
    readonly replaces?: string;
    /** The tags the payload holds, read in clear by the edge, each once (copies.ts): what the core reads a writing its subject reads in clear for. */
    readonly copies?: readonly string[];
};

/**
 * The most characters of an admission's ticket the edge hands back: the base64url of its claims at their longest -- a subject of the 2,048
 * bytes a session holds at the most, none of them one JSON escapes, the tags it copies at theirs, COPIES_MOST of 33 characters, each quoted
 * and a comma after it, and 1 KiB for the others, a project's and a Space's id at their bounds among them --, with its form and its MAC
 * (services/core/src/http/admissionTicket.ts; its longest minted by edgeRoutes.test.ts).
 */
export const MAX_TICKET_CHARACTERS = Math.ceil((2048 + COPIES_MOST * 36 + 1024) * 4 / 3) + 64;

/** The job of the operation's key, when the subject has one: what a retry compares its fingerprint with. */
export type EdgeNamedJob = {
    readonly jobId: string; readonly requestFingerprint: string; readonly state: string;
    /** The write's document and the version it was received into, 0 where overtaken, which the retry's 202 names as the first's. */
    readonly documentId?: string; readonly version?: number;
    /** Whether it bound the memory it names as replaced, which the retry's 202 names as the first's; none where it names none. */
    readonly replacement?: Replacement;
};

/** What a write's 202 says of the memory it names as replaced: bound, or not, in the same words for a memory none holds and one its writer may not read. */
export type Replacement = 'bound' | 'unbound';

/**
 * Who a call counts against at the edge, as the core names it from what its statement read: the subject; the limit the core keeps, an
 * MCP host's app's alone, or none; and the host, its family's client id, whose own bucket counts the call when its app keeps no limit,
 * none for a REST child, which takes its subject's.
 */
export type EdgeCaller = {
    readonly subject: string;
    readonly limits: { readonly appId: string; readonly requestsPerMinute: number } | null;
    readonly host: string | null;
};

export type EdgeAdmitAnswer = EdgeCaller & {
    readonly ticket: string;
    /** The ticket's end, in epoch seconds. */
    readonly ticketExpiresAt: number;
    readonly currentEpoch: number;
    readonly roots: readonly EdgeWrap[];
    readonly epochKeys: readonly EdgeWrap[];
    readonly knownIdentities: ReadonlyArray<{ readonly id: string; readonly type: string }>;
    /** The project's vetoes the admission read beside the generation (identity.ts, Vetoes): no join the edge's masking makes crosses one. */
    readonly vetoes: Vetoes;
    /** The registry's generation the admission read (index.ts, RegistryGeneration): what the edge's masking stamps. */
    readonly registryGeneration: number;
    /** The project's masking profile the admission read beside it (profile.ts): what the edge's masking runs under and stamps. */
    readonly profile: MaskingProfile;
    readonly job: EdgeNamedJob | null;
    /** The session of the document the request's page is of, where the core holds the document already: what its masking names (index.ts, MaskSession). */
    readonly session?: { readonly id: string; readonly erasureMark: number; readonly last?: true };
    /** What the admission read for the tags the request copies, where no job names it (copies.ts): what the edge's masking makes them its values by. */
    readonly copied?: CopiedMaterial;
};

export type EdgeJobRequest = {
    readonly credentialDigest: string;
    readonly audience: EdgeAudience;
    readonly projectId: string;
    readonly jobId: string;
    /** The fields asked for, jobId and state always; none, all of them. */
    readonly fields?: readonly string[];
};

/** The job read's answer: the job, and its caller, the host's app's limit the app's in the job's project. */
export type EdgeJobAnswer = EdgeCaller & {
    /** The job as the core's job route answers it (packages/surface, Job): its fields, never its body. */
    readonly job: Readonly<Record<string, unknown>>;
    /** While the job waits or runs: the seconds before asking again. */
    readonly retryAfterSeconds?: number;
};

/**
 * The credential's read, the hosted MCP's alone: the SHA-256 of the bearer and its audience, edge-mcp. Its answer, the credential live, is
 * its caller alone, the limit the strictest of the host's apps among the projects its subject owns: the read names no project.
 */
export type EdgeCredentialRequest = { readonly credentialDigest: string; readonly audience: 'edge-mcp' };
export type EdgeCredentialAnswer = EdgeCaller;

/**
 * The read of the Spaces a credential's person may read in a project; its answer, the list as the core's route answers it -- each Space its
 * id, its name and its project's release of names --, and its caller.
 */
export type EdgeSpacesRequest = { readonly credentialDigest: string; readonly audience: EdgeAudience; readonly projectId: string };
export type EdgeSpacesAnswer = EdgeCaller & { readonly data: ReadonlyArray<{ readonly spaceId: string; readonly name: string; readonly release: NameRelease }> };

/**
 * A page's bounds as a list's query writes them, the surface's (Limit, Cursor) and the edge's one copy: its size, 1 to PAGE_MOST,
 * PAGE_UNSAID where none is said; its cursor, PAGE_CURSOR_MOST characters at most.
 */
export const PAGE_MOST = 100;
export const PAGE_UNSAID = 25;
export const PAGE_CURSOR_MOST = 512;

/** The most pairs the judge is unsure of a list's rendering holds: as many identities as a page of a list (the surface's Limit). */
export const LIST_PAIRS_MOST = PAGE_MOST;

/** A list of identities' cursor as its page writes it, nextCursor: the id of its last identity. Any other is one no list wrote. */
export const IDENTITY_CURSOR = /^[0-9a-f]{16}$/u;

/** The last place a thread's message may take: core.conversation_messages.position is an int4. */
export const THREAD_POSITION_MOST = 2_147_483_647;

/**
 * Whether `value` is a conversation's history's cursor as its page writes it, nextCursor: the place of its last message, in decimal with no
 * leading zero, 1 to THREAD_POSITION_MOST. Any other is one no page wrote.
 */
export const isHistoryCursor = (value: unknown): value is string => typeof value === 'string' && /^[1-9][0-9]{0,9}$/u.test(value) && Number(value) <= THREAD_POSITION_MOST;

/**
 * The read of a project's identities by its administrator, the REST edge's alone: the bearer's SHA-256 and its audience, the project, the
 * page's size and cursor as the query wrote them, none where it wrote none, whether it is asked in clear, and how many pairs, 0 masked.
 */
export type EdgeIdentityListRequest = {
    readonly credentialDigest: string;
    readonly audience: 'edge-rest';
    readonly projectId: string;
    readonly limit: number | null;
    readonly cursor: string | null;
    readonly clear: boolean;
    readonly pairs: number;
};

/** An identity of a list's page as the core holds it (packages/surface, ListedIdentity), no name among it, and how many form slots it renders. */
export type EdgeListedIdentity = {
    readonly identity: string; readonly type: Tier12Type; readonly tag: string; readonly root: string; readonly members: readonly string[];
    readonly documents: number; readonly passages: number; readonly writings: number; readonly forms: number;
};

/**
 * A list's page masked (packages/surface, IdentityList): the generation, its identities by id, the next page's cursor, how many records of
 * pairs its rendering holds, the request's presentation.
 */
export type EdgeIdentityPage = {
    readonly generation: number; readonly data: readonly EdgeListedIdentity[]; readonly nextCursor: string | null; readonly pairs: number; readonly presentation: Presentation;
};

/**
 * What the pairs the judge is unsure of are read off, as the sealed call carries it (index.ts, IdentityListRequest): the newest generation's
 * sealed state, the workspace's roots it opens under, the pairs an administrator gave an input on, and each name identity's first writing.
 */
export type EdgeListPairs = {
    readonly state: string; readonly roots: readonly EdgeWrap[]; readonly inputs: ReadonlyArray<readonly [string, string]>;
    readonly firsts: ReadonlyArray<readonly [string, string]>;
};

/**
 * The list's answer: its caller; the page masked; for each identity of the page in its order, the namespaces of the writings its form slots
 * are read from, one a slot; the material its rendering opens, no row among it, where the levels the core read again let a family out; and
 * what its pairs are read off, where it renders pairs a state keeps.
 */
export type EdgeIdentityListAnswer = EdgeCaller & {
    readonly page: EdgeIdentityPage;
    readonly forms: ReadonlyArray<readonly string[]>;
    readonly rendering: ClearRendering | null;
    readonly pairs: EdgeListPairs | null;
};

/** The search's admission: the bearer's SHA-256, the audience its route admits, the project and the Spaces the question reads, in its order. */
export type EdgeSearchAdmitRequest = { readonly credentialDigest: string; readonly audience: EdgeAudience; readonly projectId: string; readonly spaceIds: readonly string[] };

/** A project's vocabulary summary, as index.ts's VocabularySummary: the entries, their keys' and the ids its stored texts show, and the ids' letters. */
export type EdgeVocabulary = { readonly entries: readonly string[]; readonly keys: readonly string[]; readonly ids: readonly string[]; readonly types: string };

/** The search's admission answered: its caller, the ticket that names the read the gate admitted, and what the question's masking carries. */
export type EdgeSearchAdmitAnswer = EdgeCaller & {
    readonly ticket: string;
    /** The ticket's end, in epoch seconds. */
    readonly ticketExpiresAt: number;
    /** The first Space's current epoch: what an answer's continuation binds, as question.mask's context names it. */
    readonly currentEpoch: number;
    readonly roots: readonly EdgeWrap[];
    readonly knownIdentities: ReadonlyArray<{ readonly id: string; readonly type: string }>;
    readonly vetoes: Vetoes;
    readonly registryGeneration: number;
    /** The project's masking profile the admission read (profile.ts): what the question's masking runs under and stamps. */
    readonly profile: MaskingProfile;
    /** Read once the gate admitted the read, in a statement of its own. */
    readonly vocabulary: EdgeVocabulary;
    /** The policy the admission's statement read (policy.ts): the project's switches, and for an MCP host its app's level and its approval. */
    readonly policy: ExitPolicy;
};

/**
 * What an answer's agent carries into each masking it asks, as the search's admission handed it to the masker: its roots, the names the
 * registry knows and the project's vetoes. The published generation the admission read is its ticket's, which the core reads under its own MAC.
 */
export type EdgeSearchCarry = {
    readonly roots: readonly EdgeWrap[];
    readonly knownIdentities: ReadonlyArray<{ readonly id: string; readonly type: 'PERSON' | 'ORGANIZATION' | 'LOCATION' }>;
    readonly vetoes: Vetoes;
};

/**
 * The search, its ticket in ADMISSION_TICKET_HEADER: the project and the Spaces the request named, its masked question and its names' keys,
 * its rows' bound and fields, what it wants; for an answer or its reason the continuation the masker sealed for the request and what its
 * maskings carry, each null for rows; and, for a request in clear whose admission let a family out, those families: null otherwise.
 */
export type EdgeSearchRequest = {
    readonly projectId: string;
    readonly spaceIds: readonly string[];
    readonly question: string;
    /** The masked question's names' keys (services/masker/src/identity/names.ts), each once: the classes a generation publishes them for. */
    readonly nameKeys: readonly string[];
    readonly limit: number | null;
    readonly fields: readonly string[] | null;
    readonly want: QuestionWant;
    readonly continuation: string | null;
    readonly carry: EdgeSearchCarry | null;
    readonly clear: readonly ExitFamily[] | null;
    /** The writers and the source the read narrows to, none where the request names none. */
    readonly writers: readonly string[] | null;
    readonly source: string | null;
    /** How many names the request's mark holds, never one of them: 0 where it marks none, and for rows. The continuation seals them. */
    readonly marks: number;
};

/** A writing a rendering opens: its namespace, its family and its Space, its dictionary's associated data, and the dictionary's pieces as stored, in order. */
export type ClearWriting = { readonly namespace: string; readonly family: string; readonly space: string; readonly pieces: readonly string[] };

/**
 * A row's writings, by their namespaces: its text's, the page's write it was masked in, and its brief's, none where it names none; the
 * passage's whose words displace it and, for each value beside it (besideValuesOf), its record's (ClearBesideWriting), where the clear takes
 * those too. A row the clear does not take -- read through a key's read cone under its forbidden level -- is none whole: the masker renders it held.
 */
export type ClearRowWritings = {
    readonly space: string; readonly text: string | null; readonly brief: string | null; readonly now: { readonly space: string; readonly writing: string | null } | null;
    readonly beside: readonly ClearBesideWriting[];
} | null;

/** The writes a value beside a row is rendered by: its record's own, and the page's the record rests on, whose values it may hold; none where none. A name neither holds is another writing's (ClearRendering). */
export type ClearBesideWriting = { readonly space: string; readonly writing: string | null; readonly also: string | null } | null;

/** A row an answer rests on, by its writing: its Space and the namespace of the write it was masked in; none for a step, or a row the reader no longer reads. */
export type ClearCitedRow = { readonly space: string; readonly writing: string | null } | null;

/**
 * What an answer's rendering reads beside its rows': each row it rests on in its order; the results its handles name, as the masker sealed
 * them, of those whose every write the reader still reads; and the card tags of its text a row the reader still reads holds.
 */
export type ClearAnswerRendering = {
    readonly cited: readonly ClearCitedRow[]; readonly results: readonly SealedResult[]; readonly cards: readonly string[];
    /** The workspace's roots in service, wrapped for the masker: a tag its masking of the answer wrote for a form two names share is known again by them. */
    readonly roots?: readonly EdgeWrap[];
};

/**
 * What the core hands the masker to render a request in clear, read in the statement that reads its rows or follows its model: the levels
 * again, a row found or none; each row's writings; each readable writing, once; the wraps of their epochs, those its results are sealed
 * under among them; the id of the audit line released to be rendered, none where no family left; for an answer, what it rests on.
 */
export type ClearRendering = {
    readonly policy: ExitPolicy;
    readonly rows: readonly ClearRowWritings[];
    /** In the order of their namespaces: a name no row's own writing holds renders as the first that holds it. */
    readonly writings: readonly ClearWriting[];
    readonly wraps: readonly EdgeWrap[];
    /** Of the names the rendered texts write, each whose tag does not say its type (HeldName), once. */
    readonly names: readonly HeldName[];
    readonly released: string | null;
    readonly answer?: ClearAnswerRendering;
};

/**
 * A released answer a thread kept (gbc/1, kind 7, base64url), beside what it is bound to: the id of the answer, the id of the turn it
 * answers, its conversation's owner (`kind:id` of the namespace it is its author's in) and the families its release showed.
 */
export type KeptReleased = {
    readonly answer: string; readonly blob: string; readonly message: string; readonly owner: string; readonly families: readonly ExitFamily[];
};

/**
 * A message of a history's page as its rendering reads it: a turn, or a note its page does not open, by its own write's writing, none for a
 * note; an answer as a turn asked again renders it, by what it rests on and the writings its own names read alone (`writings`, of the
 * page's), the kind and size of each handle its member names, and, released, the answer its thread kept.
 */
export type HistoryMessageRendering =
    | { readonly text: string | null }
    | {
        readonly answer: ClearAnswerRendering;
        readonly writings: readonly string[];
        readonly handles: ReadonlyArray<{ readonly handle: string; readonly kind: ResultKind; readonly of: number }>;
        readonly kept?: KeptReleased;
    };

/**
 * What the core hands the masker to render a history's page in clear (readHistory), read in the statement after its first: the levels again,
 * each readable writing once and the wraps of their epochs, those its results and its released answers are sealed under among them, the
 * audit line's id, none where no family left; and each message's own, in the page's order (HistoryMessageRendering).
 */
export type HistoryRendering = {
    readonly policy: ExitPolicy;
    readonly writings: readonly ClearWriting[];
    readonly wraps: readonly EdgeWrap[];
    readonly names: readonly HeldName[];
    readonly released: string | null;
    readonly messages: readonly HistoryMessageRendering[];
};

/**
 * The search's rows, masked as stored, the fields asked, at most the limit; for an answer or its reason the answer member, as the core wrote
 * it; and, for a request in clear, what its rendering reads.
 */
export type EdgeSearchAnswer = {
    readonly data: ReadonlyArray<Readonly<Record<string, unknown>>>;
    readonly partial: boolean;
    readonly answer?: SearchAnswerMember | ReleasedAnswerMember;
    readonly rendering?: ClearRendering;
    /** Where the answer is released: what came of it, sealed for the masker's edge (gbrel/1), which the core carries and cannot open. */
    readonly released?: string;
};

/** The enqueue's answer, the job: the masked route's 202. */
export type EdgeEnqueued = {
    readonly status: 'Accepted'; readonly jobId: string; readonly state: string; readonly repeated: boolean; readonly documentId?: string; readonly version?: number;
    readonly replacement?: Replacement;
};

/** What a masking answered and the core's masked contract reads: the members of the masker's IngestMaskAnswer it carries. */
export type MaskedAnswer = {
    readonly masked: string;
    /** A chat's fact's: the names it keeps of the registry's (packages/masker-wire, RememberedFact). */
    readonly kept?: ReadonlyArray<{ readonly id: string; readonly type: string }>;
    readonly vocabulary: { readonly entries: readonly string[] };
    readonly uncountedEntries: readonly string[];
    readonly namespace: string;
    readonly anchors: readonly string[];
    readonly mentionLookup: readonly unknown[];
    readonly urlWritings: ReadonlyArray<{ readonly writing: string; readonly inPlaceOf: string }>;
    readonly identities: readonly unknown[];
    readonly dictionary: readonly string[];
    readonly values: readonly unknown[];
    readonly erasureKeys: readonly string[];
    readonly pieceKeys: readonly string[];
    readonly tier3Tags: ReadonlyArray<{ readonly tag: string; readonly personal: boolean; readonly copies?: string }>;
    readonly epoch: number;
    readonly maskedBy: string;
    readonly fingerprint: string;
    readonly redactedLarge: number;
    readonly request: {
        readonly memoryId: string; readonly metadata?: Readonly<Record<string, unknown>>; readonly publishToSpace?: true; readonly speaker?: string; readonly source?: string;
        readonly zone?: number; readonly replaces?: Replaces; readonly typed?: TypedRecords;
    };
};

/**
 * What a masking brought, as the masked route's body (the masked contract, services/core/src/ingest/contract.ts): the one copy, which the sealed
 * route builds from the masker's answer and the edge from its own masking. A list the answer holds empty is no member of the body. Of
 * the page's vocabulary, its entries alone, and apart those no count counts: the ids of its tags are the core's to read off its rows.
 */
export function maskedIngestBody(answer: MaskedAnswer): Readonly<Record<string, unknown>> {
    return {
        source: {
            type: 'text', content: answer.masked, memoryId: answer.request.memoryId, entityAnchors: answer.anchors, epoch: answer.epoch,
            ...(answer.mentionLookup.length === 0 ? {} : { mentionLookupV1: answer.mentionLookup }),
            ...(answer.urlWritings.length === 0 ? {} : { urlWritingsV1: answer.urlWritings.map(({ writing, inPlaceOf }) => ({ writing, inPlaceOf })) }),
            ...(answer.erasureKeys.length === 0 ? {} : { erasureKeys: answer.erasureKeys }),
            ...(answer.pieceKeys.length === 0 ? {} : { pieceKeys: answer.pieceKeys }),
            ...(answer.tier3Tags.length === 0 ? {} : { tier3Tags: answer.tier3Tags.map(({ tag, personal, copies }) => (copies === undefined ? { tag, personal } : { tag, personal, copies })) }),
            ...(answer.vocabulary.entries.length === 0 ? {} : { vocabulary: [...answer.vocabulary.entries] }),
            ...(answer.uncountedEntries.length === 0 ? {} : { uncounted: [...answer.uncountedEntries] }),
        },
        ...(answer.request.metadata === undefined ? {} : { metadata: answer.request.metadata }),
        ...(answer.request.publishToSpace === true ? { publishToSpace: true } : {}),
        ...(answer.request.speaker === undefined && answer.request.source === undefined && answer.request.zone === undefined ? {} : { writing: {
            ...(answer.request.speaker === undefined ? {} : { speaker: answer.request.speaker }), ...(answer.request.source === undefined ? {} : { source: answer.request.source }),
            ...(answer.request.zone === undefined ? {} : { zone: answer.request.zone }),
        } }),
        ...(answer.request.replaces === undefined ? {} : { replaces: answer.request.replaces }),
        ...(answer.request.typed === undefined ? {} : { typed: answer.request.typed }),
        sealed: {
            identities: answer.identities, namespace: answer.namespace, dictionary: answer.dictionary, values: answer.values, epoch: answer.epoch,
            maskedBy: answer.maskedBy, fingerprint: answer.fingerprint, redactedLarge: answer.redactedLarge,
            ...(answer.kept === undefined || answer.kept.length === 0 ? {} : { kept: answer.kept }),
        },
    };
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => value !== null && typeof value === 'object' && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string';
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const isDigest = (value: unknown): value is string => typeof value === 'string' && SHA256_HEX.test(value);
/** An app's id as a key the edge counts by, and reads nothing else of: printable ASCII, at most 64 characters (the core's id is shorter). */
const isAppKey = (value: unknown): value is string => typeof value === 'string' && /^[!-~]{1,64}$/.test(value);
/** A host's client id as a key the edge counts by, and reads nothing else of: printable ASCII, at most 2,048 characters (the core's bound on it). */
const isHostKey = (value: unknown): value is string => typeof value === 'string' && /^[!-~]{1,2048}$/.test(value);
const isAudience = (value: unknown): value is EdgeAudience => (EDGE_AUDIENCES as readonly unknown[]).includes(value);
/** An object of exactly these members, the optional ones aside. */
const holdsExactly = (value: Readonly<Record<string, unknown>>, required: readonly string[], optional: readonly string[] = []) =>
    required.every((name) => Object.hasOwn(value, name)) && Object.keys(value).every((name) => required.includes(name) || optional.includes(name));
const isWrap = (value: unknown): value is EdgeWrap => isRecord(value) && holdsExactly(value, ['purpose', 'space', 'counter', 'kid', 'blob'])
    && isCount(value.purpose) && (value.space === null || isText(value.space)) && isCount(value.counter) && isText(value.kid) && isText(value.blob);
/** A caller's members as the masker reads them, in an answer that carries them: a subject, an app's limit or none, a host or none, no limit without a host. */
const isCaller = (body: Readonly<Record<string, unknown>>): boolean => {
    const { limits, host } = body;
    return isText(body.subject) && (host === null || isHostKey(host)) && (limits === null || (host !== null && isRecord(limits)
        && holdsExactly(limits, ['appId', 'requestsPerMinute']) && isAppKey(limits.appId) && isCount(limits.requestsPerMinute) && limits.requestsPerMinute >= 1));
};

/** A page's shape on the admission's request, its members' grammars the core's reader's (index.ts, readDocumentPage). */
const isPageShape = (value: unknown): boolean => isRecord(value) && holdsExactly(value, ['sourceDoc', 'pageNumber'], ['version'])
    && isText(value.sourceDoc) && isCount(value.pageNumber) && (value.version === undefined || isText(value.version));

/** What a memory's id is drawn of a call as: 16 bytes in lowercase hex. */
const DRAWN = /^[a-f0-9]{32}$/;
/** The keys a call may have been written under: one at least, each once, with the ids its memory may have there. */
const isCallKeys = (value: unknown): value is readonly EdgeCallKey[] => Array.isArray(value) && value.length >= 1 && value.length <= CALL_KEYS_MOST
    && value.every((key) => isRecord(key) && holdsExactly(key, ['keyDigest', 'memories']) && isDigest(key.keyDigest) && isNames(key.memories, CALL_MEMORIES_MOST, DRAWN))
    && new Set(value.map((key) => (key as EdgeCallKey).keyDigest)).size === value.length;

/** The admission's request as the core reads it: a digest of each, the audience, a scope of the grammars, the ingest; its key's digest, or the hosted MCP's call's keys, never both. */
export function isEdgeAdmitRequest(body: unknown): body is EdgeAdmitRequest {
    if (!isRecord(body)) return false;
    const called = body.audience === 'edge-mcp' && body.sameCall !== undefined;
    return holdsExactly(body, ['credentialDigest', 'audience', 'projectId', 'spaceId', 'operation', called ? 'sameCall' : 'idempotencyKeyDigest'], ['priorTicket', 'page', 'replaces', 'copies'])
        && isDigest(body.credentialDigest) && isAudience(body.audience) && isText(body.projectId) && isText(body.spaceId) && SPACE_ID.test(body.spaceId)
        && body.operation === 'ingest' && (called ? isCallKeys(body.sameCall) : isDigest(body.idempotencyKeyDigest))
        && (body.priorTicket === undefined || (isText(body.priorTicket) && /^[A-Za-z0-9._-]+$/.test(body.priorTicket) && body.priorTicket.length <= MAX_TICKET_CHARACTERS))
        && (body.page === undefined || isPageShape(body.page)) && (body.replaces === undefined || (isText(body.replaces) && DOCUMENT_ID.test(body.replaces) && body.page === undefined))
        && (body.copies === undefined || isCopies(body.copies));
}

/** A session's shape on the admission's answer, its id's grammar the masker's reader's (services/masker/src/server/readers.ts, sessionOf). */
const isSessionShape = (value: unknown): boolean => isRecord(value) && holdsExactly(value, ['id', 'erasureMark'], ['last'])
    && isText(value.id) && isCount(value.erasureMark) && (value.last === undefined || value.last === true);

/** The admission's answer as the masker reads it: a member missing or of another shape is the channel failing, never a value. */
export function isEdgeAdmitAnswer(body: unknown): body is EdgeAdmitAnswer {
    if (!isRecord(body) || !holdsExactly(body, ['subject', 'ticket', 'ticketExpiresAt', 'currentEpoch', 'roots', 'epochKeys', 'knownIdentities', 'vetoes', 'registryGeneration', 'profile', 'job', 'limits', 'host'], ['session', 'copied'])) return false;
    const { job } = body;
    return isCaller(body) && isText(body.ticket) && isCount(body.ticketExpiresAt) && isCount(body.currentEpoch) && isCount(body.registryGeneration) && isMaskingProfile(body.profile)
        && Array.isArray(body.roots) && body.roots.every(isWrap) && Array.isArray(body.epochKeys) && body.epochKeys.every(isWrap)
        && Array.isArray(body.knownIdentities) && body.knownIdentities.every((k) => isRecord(k) && isText(k.id) && isText(k.type)) && isVetoes(body.vetoes)
        && (job === null || (isRecord(job) && isText(job.jobId) && isText(job.requestFingerprint) && isText(job.state) && isNamedDocument(job) && isReplacementSaid(job)))
        && (body.session === undefined || isSessionShape(body.session)) && (body.copied === undefined || isCopiedMaterial(body.copied));
}

/** The job read's request as the core reads it. */
export function isEdgeJobRequest(body: unknown): body is EdgeJobRequest {
    return isRecord(body) && holdsExactly(body, ['credentialDigest', 'audience', 'projectId', 'jobId'], ['fields'])
        && isDigest(body.credentialDigest) && isAudience(body.audience) && isText(body.projectId) && isText(body.jobId) && JOB_ID.test(body.jobId)
        && (body.fields === undefined || fieldsOf(body.fields, JOB_FIELDS, JOB_FIELDS.length));
}

/** The job read's answer as the masker reads it: a job of an id and a state at least, and its caller. */
export function isEdgeJobAnswer(body: unknown): body is EdgeJobAnswer {
    return isRecord(body) && holdsExactly(body, ['job', 'subject', 'limits', 'host'], ['retryAfterSeconds']) && isCaller(body) && isRecord(body.job)
        && isText(body.job.jobId) && isText(body.job.state) && (body.retryAfterSeconds === undefined || isCount(body.retryAfterSeconds));
}

/** The credential's read as the core reads it: the hosted MCP's audience, no other. */
export function isEdgeCredentialRequest(body: unknown): body is EdgeCredentialRequest {
    return isRecord(body) && holdsExactly(body, ['credentialDigest', 'audience']) && isDigest(body.credentialDigest) && body.audience === 'edge-mcp';
}

/** The credential's answer as the masker reads it: its caller, nothing else. */
export function isEdgeCredentialAnswer(body: unknown): body is EdgeCredentialAnswer {
    return isRecord(body) && holdsExactly(body, ['subject', 'limits', 'host']) && isCaller(body);
}

/** The read of the Spaces as the core reads it. */
export function isEdgeSpacesRequest(body: unknown): body is EdgeSpacesRequest {
    return isRecord(body) && holdsExactly(body, ['credentialDigest', 'audience', 'projectId']) && isDigest(body.credentialDigest) && isAudience(body.audience)
        && isText(body.projectId);
}

/** The Spaces' answer as the masker reads it: each Space its id, its name and its project's release of names, and its caller. */
export function isEdgeSpacesAnswer(body: unknown): body is EdgeSpacesAnswer {
    return isRecord(body) && holdsExactly(body, ['data', 'subject', 'limits', 'host']) && isCaller(body) && Array.isArray(body.data)
        && body.data.every((space) => isRecord(space) && holdsExactly(space, ['spaceId', 'name', 'release']) && isText(space.spaceId) && SPACE_ID.test(space.spaceId)
            && isText(space.name) && isNameRelease(space.release));
}

/**
 * The list's request as the core reads it: a digest, the REST edge's audience alone, a project, a page's size and a cursor a list writes or
 * none, whether in clear, and how many pairs, up to LIST_PAIRS_MOST, none asked masked.
 */
export function isEdgeIdentityListRequest(body: unknown): body is EdgeIdentityListRequest {
    return isRecord(body) && holdsExactly(body, ['credentialDigest', 'audience', 'projectId', 'limit', 'cursor', 'clear', 'pairs']) && isDigest(body.credentialDigest)
        && body.audience === 'edge-rest' && isText(body.projectId) && (body.limit === null || (isCount(body.limit) && body.limit >= 1 && body.limit <= PAGE_MOST))
        && (body.cursor === null || (isText(body.cursor) && IDENTITY_CURSOR.test(body.cursor))) && typeof body.clear === 'boolean'
        && isCount(body.pairs) && body.pairs <= LIST_PAIRS_MOST && (body.clear || body.pairs === 0);
}

const TIER12: ReadonlySet<unknown> = new Set(TIER12_TYPES);

/** An identity of a list's page as the masker reads it: its id, its class's root and members of 16 hex, a Tier 1 or 2 type, its tag theirs, its counts. */
const isListedIdentity = (value: unknown): value is EdgeListedIdentity => isRecord(value)
    && holdsExactly(value, ['identity', 'type', 'tag', 'root', 'members', 'documents', 'passages', 'writings', 'forms']) && isText(value.identity)
    && HEX16.test(value.identity) && TIER12.has(value.type) && value.tag === `[${String(value.type)}_${value.identity}]` && isText(value.root) && HEX16.test(value.root)
    && Array.isArray(value.members) && value.members.every((member) => isText(member) && HEX16.test(member)) && isCount(value.documents) && isCount(value.passages)
    && isCount(value.writings) && isCount(value.forms);

/** Two identities' ids, each of 16 lowercase hex, the smaller first where `ordered`: an input's pair, or a first's id and namespace. */
const isIdPair = (value: unknown, ordered: boolean): value is readonly [string, string] => Array.isArray(value) && value.length === 2
    && value.every((id) => isText(id) && HEX16.test(id)) && (!ordered || value[0] < value[1]);

/**
 * What a list's pairs are read off as the masker reads it: a state of a blob's text, the roots' wraps, the inputs' pairs each the smaller
 * id first, and each name identity's first writing once, a namespace among `read`, those of the writings the rendering hands.
 */
function isListPairs(value: unknown, read: ReadonlySet<string>): value is EdgeListPairs {
    if (!isRecord(value) || !holdsExactly(value, ['state', 'roots', 'inputs', 'firsts'])) return false;
    const { roots, inputs, firsts } = value;
    return isBlobText(value.state) && Array.isArray(roots) && roots.length >= 1 && roots.every(isWrap) && Array.isArray(inputs) && inputs.every((pair) => isIdPair(pair, true))
        && Array.isArray(firsts) && firsts.every((first) => isIdPair(first, false) && read.has(first[1])) && new Set(firsts.map(([id]) => id)).size === firsts.length;
}

/**
 * The list's answer to a request of `asked` pairs as the masker reads it: its caller; a page of its shape and bound, each identity its
 * members exactly, none a rendering gives; for each identity a namespace a form slot, no slot unrendered; a rendering of no row exactly
 * where its presentation renders it; and its pairs' material where it renders the pairs asked, its page's count those, 0 otherwise.
 */
export function isEdgeIdentityListAnswer(body: unknown, asked: number): body is EdgeIdentityListAnswer {
    if (!isRecord(body) || !holdsExactly(body, ['subject', 'limits', 'host', 'page', 'forms', 'rendering', 'pairs']) || !isCaller(body)) return false;
    const { page, forms, rendering, pairs } = body;
    if (!isRecord(page) || !holdsExactly(page, ['generation', 'data', 'nextCursor', 'pairs', 'presentation']) || !isCount(page.generation) || !Array.isArray(page.data)
        || page.data.length > PAGE_MOST || !page.data.every(isListedIdentity) || (page.nextCursor !== null && !(isText(page.nextCursor) && HEX16.test(page.nextCursor)))
        || !isPresentation(page.presentation, TLS_CLEAR)) return false;
    const rendered = (page.presentation as Presentation).effective === TLS_CLEAR;
    const slots = (page.data as readonly EdgeListedIdentity[]).map((identity) => identity.forms);
    if (!(Array.isArray(forms) && forms.length === slots.length && (rendered || slots.every((count) => count === 0))
        && forms.every((list, at) => Array.isArray(list) && list.length === slots[at] && list.every((namespace) => isText(namespace) && HEX16.test(namespace)))
        && (rendered ? isClearRendering(rendering, [], undefined) : rendering === null))) return false;
    const read = new Set(rendered ? (rendering as ClearRendering).writings.map((writing) => writing.namespace) : []);
    return pairs === null ? page.pairs === 0 : rendered && asked > 0 && page.pairs === asked && isListPairs(pairs, read);
}

/** A write's document and version as a job or a 202 names them: both or neither, a document's id of the core's form and a version from 0. */
const isNamedDocument = (value: Readonly<Record<string, unknown>>): boolean => (value.documentId === undefined && value.version === undefined)
    || (isText(value.documentId) && /^doc_[a-f0-9]{32}$/u.test(value.documentId) && isCount(value.version));

/** A replacement's word on a 202 or a job, where it says one. */
const isReplacementSaid = (value: Readonly<Record<string, unknown>>): boolean => value.replacement === undefined || value.replacement === 'bound' || value.replacement === 'unbound';

/** The enqueue's 202 as the masker reads it. */
export function isEdgeEnqueued(body: unknown): body is EdgeEnqueued {
    return isRecord(body) && body.status === 'Accepted' && isText(body.jobId) && JOB_ID.test(body.jobId) && isText(body.state) && typeof body.repeated === 'boolean'
        && isNamedDocument(body) && isReplacementSaid(body);
}

/** A list of `most` names at most, at least one, each of `form` and once. */
const isNames = (list: unknown, most: number, form: RegExp): list is readonly string[] => Array.isArray(list) && list.length >= 1 && list.length <= most
    && list.every((item) => typeof item === 'string' && form.test(item)) && new Set(list).size === list.length;

/** The search's admission as the core reads it: a digest, the audience, a project, and the Spaces of a search's grammar and bound. */
export function isEdgeSearchAdmitRequest(body: unknown): body is EdgeSearchAdmitRequest {
    return isRecord(body) && holdsExactly(body, ['credentialDigest', 'audience', 'projectId', 'spaceIds']) && isDigest(body.credentialDigest)
        && isAudience(body.audience) && isText(body.projectId) && isNames(body.spaceIds, SEARCH_MOST_SPACES, SPACE_ID);
}

/** A vocabulary's list: within its bound, each of its grammar and once. */
const isVocabularyList = (list: unknown, most: number, form: (value: unknown) => boolean): list is readonly unknown[] => Array.isArray(list) && list.length <= most
    && list.every(form) && new Set(list).size === list.length;

/** The search's admission answered, as the masker reads it: a member missing or of another shape is the channel failing, never a value. */
export function isEdgeSearchAdmitAnswer(body: unknown): body is EdgeSearchAdmitAnswer {
    if (!isRecord(body) || !holdsExactly(body, ['subject', 'limits', 'host', 'ticket', 'ticketExpiresAt', 'currentEpoch', 'roots', 'knownIdentities', 'vetoes', 'registryGeneration', 'profile', 'vocabulary', 'policy'])) return false;
    const { vocabulary } = body;
    return isCaller(body) && isText(body.ticket) && isCount(body.ticketExpiresAt) && isCount(body.currentEpoch) && isCount(body.registryGeneration) && isMaskingProfile(body.profile)
        && Array.isArray(body.roots) && body.roots.every(isWrap)
        && Array.isArray(body.knownIdentities) && body.knownIdentities.every((k) => isRecord(k) && isText(k.id) && isText(k.type)) && isVetoes(body.vetoes)
        && isExitPolicy(body.policy) && isRecord(vocabulary) && holdsExactly(vocabulary, ['entries', 'keys', 'ids', 'types'])
        && isVocabularyList(vocabulary.entries, VOCABULARY_MOST_ENTRIES, isVocabularyEntry) && isVocabularyList(vocabulary.keys, vocabularyKeysRoom(vocabulary.entries.length), isVocabularyEntry)
        && isVocabularyList(vocabulary.ids, VOCABULARY_MOST_IDS, isVocabularyId) && isVocabularyTypes(vocabulary.types, vocabulary.ids.length);
}

const NAME_TYPES: ReadonlySet<unknown> = new Set(['PERSON', 'ORGANIZATION', 'LOCATION']);

/**
 * What an answer's maskings carry, as the core reads it: wraps, known names of an id of 16 hex and a name's type, a person's with its name's
 * word keys where its claim gave any (wordKeys.ts), and vetoes; no member more.
 */
const isCarry = (value: unknown): value is EdgeSearchCarry => isRecord(value) && holdsExactly(value, ['roots', 'knownIdentities', 'vetoes'])
    && Array.isArray(value.roots) && value.roots.every(isWrap) && Array.isArray(value.knownIdentities)
    && value.knownIdentities.every((k) => isRecord(k) && holdsExactly(k, ['id', 'type'], ['words']) && isText(k.id) && /^[0-9a-f]{16}$/.test(k.id) && NAME_TYPES.has(k.type)
        && (k.words === undefined || (k.type === 'PERSON' && isWordKeys(k.words))))
    && isVetoes(value.vetoes);

/** Families of the exit, one at least, each once, in their order. */
const isFamilyList = (list: unknown): list is readonly ExitFamily[] => isFamilies(list) && list.length >= 1;

/**
 * The search as the core reads it: a project, Spaces, a masked question not empty, the bound and fields of a search's grammars, what it
 * wants; a continuation of its form and a carry for an answer or its reason, and neither for rows; the families of a request in clear, or none.
 */
export function isEdgeSearchRequest(body: unknown): body is EdgeSearchRequest {
    if (!isRecord(body) || !holdsExactly(body, ['projectId', 'spaceIds', 'question', 'nameKeys', 'limit', 'fields', 'want', 'continuation', 'carry', 'clear', 'writers', 'source', 'marks'])) {
        return false;
    }
    const answering = body.want === 'answer' || body.want === 'reason';
    return isText(body.projectId) && isNames(body.spaceIds, SEARCH_MOST_SPACES, SPACE_ID) && isText(body.question) && body.question !== '' && isNameKeyList(body.nameKeys)
        && (body.limit === null || (isCount(body.limit) && body.limit >= 1 && body.limit <= SEARCH_MOST_ROWS))
        && (body.fields === null || fieldsOf(body.fields, SEARCH_FIELDS, SEARCH_MOST_FIELDS)) && (QUESTION_WANTS as readonly unknown[]).includes(body.want)
        && (answering ? isText(body.continuation) && CONTINUATION_FORM.test(body.continuation) && isCarry(body.carry) : body.continuation === null && body.carry === null)
        && (body.clear === null || isFamilyList(body.clear)) && (body.writers === null || isWriters(body.writers)) && (body.source === null || isSource(body.source))
        && isCount(body.marks) && body.marks <= CLEAR_NAMES_MOST && (answering || body.marks === 0);
}

const HEX16 = /^[0-9a-f]{16}$/;
/** A blob's text as the core carries it, base64url. */
const isBlobText = (value: unknown): value is string => isText(value) && /^[A-Za-z0-9_-]+$/.test(value);
const isWriting = (value: unknown): value is ClearWriting => isRecord(value) && holdsExactly(value, ['namespace', 'family', 'space', 'pieces'])
    && isText(value.namespace) && HEX16.test(value.namespace) && isText(value.family) && isText(value.space) && SPACE_ID.test(value.space)
    && Array.isArray(value.pieces) && value.pieces.length >= 1 && value.pieces.every(isBlobText);
const isNamespaceOrNone = (value: unknown): boolean => value === null || (isText(value) && HEX16.test(value));
const isRowWritings = (value: unknown): value is ClearRowWritings => value === null || (isRecord(value) && holdsExactly(value, ['space', 'text', 'brief', 'now', 'beside'])
    && isText(value.space) && SPACE_ID.test(value.space) && isNamespaceOrNone(value.text) && isNamespaceOrNone(value.brief) && (value.now === null || isCited(value.now))
    && Array.isArray(value.beside) && value.beside.every(isBesideWriting));
const isBesideWriting = (value: unknown): value is ClearBesideWriting => value === null || (isRecord(value) && holdsExactly(value, ['space', 'writing', 'also'])
    && isText(value.space) && SPACE_ID.test(value.space) && isNamespaceOrNone(value.writing) && isNamespaceOrNone(value.also));

const isCited = (value: unknown): value is ClearCitedRow => value === null || (isRecord(value) && holdsExactly(value, ['space', 'writing'])
    && isText(value.space) && SPACE_ID.test(value.space) && isNamespaceOrNone(value.writing));
const isResult = (value: unknown): value is SealedResult => isRecord(value) && holdsExactly(value, ['handle', 'kind', 'of', 'families', 'sealed'])
    && isText(value.handle) && RESULT_TAG.test(value.handle) && (RESULT_KINDS as readonly unknown[]).includes(value.kind) && isCount(value.of)
    && isFamilies(value.families) && isBlobText(value.sealed);
/** An audit line's id, as the database mints one: a UUID in lowercase. */
const AUDIT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * A rendering as the masker reads it: the levels, the writings of the result `rows` one a row, one for each value beside it, the writings
 * each once and the wraps, of their shapes, an audit line's id or none; for an answer (`answer`) a row cited for each row its member rests
 * on, its handles' results and the card tags its text holds, each once; for rows, none.
 */
export function isClearRendering(value: unknown, rows: ReadonlyArray<Readonly<Record<string, unknown>>>, answer: SearchAnswerMember | undefined): value is ClearRendering {
    if (!isRecord(value) || !holdsExactly(value, ['policy', 'rows', 'writings', 'wraps', 'names', 'released', ...(answer === undefined ? [] : ['answer'])])) return false;
    return isExitPolicy(value.policy) && Array.isArray(value.rows) && value.rows.length === rows.length && value.rows.every(isRowWritings) && isMaterial(value)
        && (value.rows as readonly ClearRowWritings[]).every((row, at) => row === null || row.beside.length === besideValuesOf(rows[at]!).length)
        && (answer === undefined || isAnswerRendering(value.answer, answer));
}

/**
 * What the core read for a write's copied tags (copies.ts), as the ingest's call carries it: each tag beside the namespace of a writing that
 * holds it of a row the writer reads in clear, none where it reads none; the writings, their Spaces' wraps and the writer's levels of the
 * clear -- the project's switches, a key's and its app's, an MCP client's host --, read as a rendering reads them (masker's edge/render.ts).
 */
export type CopiedMaterial = {
    readonly holders: ReadonlyArray<readonly [string, string]>;
    readonly writings: readonly ClearWriting[];
    readonly wraps: readonly EdgeWrap[];
    readonly policy: ExitPolicy;
};

/**
 * A write's copied material as the core carries it (copies.ts): the levels, the writings each once and the wraps, and each holder a tag
 * once, COPIES_MOST at the most, beside the namespace of one of the writings.
 */
export function isCopiedMaterial(value: unknown): value is CopiedMaterial {
    if (!isRecord(value) || !holdsExactly(value, ['holders', 'writings', 'wraps', 'policy']) || !isExitPolicy(value.policy) || !isMaterial({ ...value, names: [], released: null })) return false;
    const namespaces = new Set((value.writings as readonly ClearWriting[]).map((w) => w.namespace));
    const holders = value.holders;
    return Array.isArray(holders) && holders.length <= COPIES_MOST && new Set(holders.map((h) => (Array.isArray(h) ? h[0] : null))).size === holders.length
        && holders.every((h) => Array.isArray(h) && h.length === 2 && isStrictTag(h[0]) && isText(h[1]) && namespaces.has(h[1]));
}

/** A name beside the type its project holds it under, or none. */
const isHeldName = (value: unknown): value is HeldName => Array.isArray(value) && value.length === 2 && isText(value[0]) && HEX16.test(value[0])
    && (value[1] === null || NAME_TYPES.has(value[1]));

/** A rendering's material: the writings, each once, the wraps, the names whose tags do not say their types, each once, an audit line's id or none. */
const isMaterial = (value: Readonly<Record<string, unknown>>): boolean => Array.isArray(value.writings) && value.writings.every(isWriting)
    && new Set(value.writings.map((w) => (w as ClearWriting).namespace)).size === value.writings.length && Array.isArray(value.wraps) && value.wraps.every(isWrap)
    && Array.isArray(value.names) && value.names.every(isHeldName) && new Set(value.names.map(([id]: HeldName) => id)).size === value.names.length
    && (value.released === null || (isText(value.released) && AUDIT_ID.test(value.released)));

/** An answer's rendering, of `answer`'s: a row cited for each row it rests on, its handles' results, the card tags its text holds, each once. */
function isAnswerRendering(value: unknown, answer: SearchAnswerMember): value is ClearAnswerRendering {
    return isRecord(value) && holdsExactly(value, ['cited', 'results', 'cards'], ['roots']) && Array.isArray(value.cited) && value.cited.length === answer.restsOn.length
        && (value.roots === undefined || (Array.isArray(value.roots) && value.roots.length > 0 && value.roots.every(isWrap)))
        && value.cited.every(isCited) && Array.isArray(value.results) && value.results.every(isResult)
        && value.results.every((r) => answer.handles.includes((r as SealedResult).handle))
        && Array.isArray(value.cards) && value.cards.every((card) => isText(card) && answer.text.includes(card)) && new Set(value.cards).size === value.cards.length;
}

/**
 * A history's rendering as the masker reads it, of its page's messages, each `cited` by its member as its rendering is -- a masked answer by
 * itself, a released one by its candidates (releasedCited) -- or none: the levels, the material, and each message's own, in the page's
 * order, an answer's of its shape, a released one beside the answer its thread kept, a message of no member its writing's namespace or none.
 */
export function isHistoryRendering(value: unknown, messages: ReadonlyArray<{ readonly cited: SearchAnswerMember | null; readonly released: boolean }>): value is HistoryRendering {
    if (!isRecord(value) || !holdsExactly(value, ['policy', 'writings', 'wraps', 'names', 'released', 'messages']) || !isExitPolicy(value.policy) || !isMaterial(value)) return false;
    const held = new Set((value.writings as readonly ClearWriting[]).map((w) => w.namespace));
    const rendered = value.messages;
    return Array.isArray(rendered) && rendered.length === messages.length && rendered.every((item, at) => {
        const { cited, released } = messages[at]!;
        if (!isRecord(item)) return false;
        if (cited === null) return holdsExactly(item, ['text']) && isNamespaceOrNone(item.text);
        return holdsExactly(item, ['answer', 'writings', 'handles', ...(released ? ['kept'] : [])]) && isAnswerRendering(item.answer, cited)
            && Array.isArray(item.writings) && item.writings.every((ns) => typeof ns === 'string' && held.has(ns)) && new Set(item.writings).size === item.writings.length
            && (!released || isKeptReleased(item.kept));
    });
}

/**
 * A released answer a thread kept, as the core hands it (KeptReleased): the answer's id of the reserved form, its blob, the id of the turn
 * it answers of a client's form, its owner a text, and the families its release showed, names' families each once in their order.
 */
export const isKeptReleased = (value: unknown): value is KeptReleased => isRecord(value) && holdsExactly(value, ['answer', 'blob', 'message', 'owner', 'families'])
    && isText(value.answer) && RESERVED_MEMORY_ID.test(value.answer) && isBlobText(value.blob) && isText(value.message) && CLIENT_MEMORY_ID.test(value.message)
    && isText(value.owner) && value.owner !== '' && isFamilies(value.families) && value.families.length > 0
    && (value.families as readonly string[]).every((family) => (RELEASE_FAMILIES as readonly string[]).includes(family));

/**
 * The search's answer as the masker reads it: its rows, objects, at most a search's bound; whether it is partial; an answer member of its
 * shape; a rendering of its shape exactly where asked in clear; and nothing only a rendering gives, at any depth (holdsRendered).
 */
export function isEdgeSearchAnswer(body: unknown, clear: boolean): body is EdgeSearchAnswer {
    if (!isRecord(body)) return false;
    // A released answer comes asked in clear alone, its part sealed beside it, its rendering cited by its candidates.
    const released = clear && isReleasedAnswerMember(body.answer);
    const cited = released ? releasedCited(body.answer as ReleasedAnswerMember) : body.answer as SearchAnswerMember | undefined;
    return holdsExactly(body, ['data', 'partial', ...(clear ? ['rendering'] : []), ...(released ? ['released'] : [])], ['answer']) && Array.isArray(body.data)
        && body.data.length <= SEARCH_MOST_ROWS && body.data.every(isRecord) && !holdsRendered(body) && typeof body.partial === 'boolean'
        && (body.answer === undefined || released || isSearchAnswerMember(body.answer))
        && (!released || (isText(body.released) && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(body.released)))
        && (!clear || isClearRendering(body.rendering, body.data as ReadonlyArray<Readonly<Record<string, unknown>>>, cited));
}

/**
 * What a released answer's rendering is cited by, as a masked answer's rows, handles and text cite it: its candidate rows, its candidate
 * handles, and its tags, the text its model may write them in.
 */
export function releasedCited(member: ReleasedAnswerMember): SearchAnswerMember {
    return {
        want: member.want, text: member.released.tags.join(' '), stated: false, complete: false, partialReads: [], reasoned: member.reasoned, steps: member.steps,
        restsOn: member.released.restsOn, handles: member.released.handles,
    };
}
