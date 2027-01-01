// The ingest's second statement: in ONE statement, so that a route keeps its two round trips, what the masker's call brought is claimed
// and received -- one page of a document, or a set of memories and items, a chat turn's facts with its thread's rows among them. Its
// locks, in this order: the credential read again (actor), its 401 first; the project; the Space FOR SHARE and its epoch; the erasure mark
// FOR SHARE (page_mark), held before every write it guards; a turn's alone, the Space's deletion counter FOR SHARE NOWAIT -- the one
// exception to the fences: a deletion in flight refuses the turn at once --, and its conversation FOR UPDATE, which gives the turn its
// position and its facts' readers; then one claim of every identity proposed, in the ids' order, as the commit's FOR SHARE, so that no two
// statements deadlock. Each document keeps the ingest's own protections: its epoch, the mark, GB006 where its document or memory id moved
// since, its document's fences (GB016), `late`; a memory it replaces read under the writer's rule, GB017 to GB019. Data access only: the
// write gate decided on the first statement's facts. The lessons: maskedIngest.test.ts, documentReceipt.test.ts,
// documentVersionOrder.test.ts, erasureMarkWriters.test.ts, tools/sealed/turnRemember.test.ts, turnRoute.test.ts.

import { randomBytes } from 'node:crypto';
import { and, eq, sql, type SQL } from 'drizzle-orm';
import { ENDED_STATEMENTS, REQUEST_TIME_LEFT, type EndedStatement, type Executor } from '../../../../packages/db/src/index.ts';
import type { DelegatedNamespace, MemoryReader } from '../../../../packages/kernel-authorization/src/index.ts';
import { DOCUMENT_ID, RESERVED_MEMORY_ID, parsePageList, type Replaces, type Source, type Speaker } from '../../../../packages/masker-wire/src/index.ts';
import { itemDocumentId, type SealedMaterial } from '../ingest/contract.ts';
import type { ApiKeyProof } from '../keys/apiKeys.ts';
import { documents, SESSION_KNOWN_BOUND } from '../schema/index.ts';
import type { SessionProof } from '../session/ports.ts';
import { liveApiKey } from './apiKeys.ts';
import { liveSession, subjectLock } from './authenticationSessions.ts';
import { STAGE_ENDS } from './documentStages.ts';
import { epochHolds } from './logoutEpoch.ts';
import {
    INGEST_JOBS_CHANNEL, publicJobState, replacedThere, replacementOf, stageJobId, waitsForOthers, type EnqueuedIngestJob, type PublicJobState,
} from './ingestJobs.ts';
import { errorChain, postgresError } from './postgresError.ts';
import { ErasureMarkMissing, erasureMarkHeld } from './sealedIngestFacts.ts';
import type { ShownRow } from './conversationTurns.ts';
import { classOfType } from './nameTags.ts';
import { promotion, type ProposedIdentity } from './registryWrite.ts';
import { replacedDocuments, versionStamp, type KeptResult } from './storeReads.ts';

/** Who enqueues: the subject the first statement vouched for; or a key, read again off its row in this statement. */
export type MaskedActor =
    /**
     * A subject: `session`, when the write came under one, the proof the first statement read it with. The masker's own form has none,
     * and `logoutOrder` instead: the logout clock as the edge's admission read it, the ticket's `lo`, compared with the subject's epoch.
     */
    | { readonly kind: 'subject'; readonly subject: string; readonly session?: SessionProof; readonly logoutOrder?: number }
    | { readonly kind: 'api_key'; readonly proof: ApiKeyProof; readonly appId: string; readonly owner: DelegatedNamespace };

export type MaskedEnqueue = {
    readonly jobId: string;
    readonly projectId: string;
    readonly clusterId: string;
    readonly memoryId: string;
    readonly actor: MaskedActor;
    readonly idempotencyKeyDigest: string;
    readonly projectIncarnationId: string;
    /** The masked request as the contract reads it, the job's content while it waits or runs. */
    readonly request: Readonly<Record<string, unknown>>;
    readonly sealed: SealedMaterial;
    /** The job's arrival for the queue, on the writer's clock. */
    readonly at: Date;
    /**
     * A page of a writer's document, received as a page of a version of it: its number; of a version, a document sent whole, the
     * version's id and its list in its one spelling; sent alone, no version, `closes` when it names the version open on the document
     * that it closes, and `follows` when its sender said that others of the document come after it. Null, or absent, for any other write.
     */
    readonly page?: null | {
        readonly sourceDoc: string;
        readonly pageNumber: number;
        readonly version: null | { readonly id: string; readonly pages: string };
        readonly closes?: string | null;
        readonly follows?: boolean;
    };
    /** A connector item's write, a document of one page keyed by its item: the item's source and external id. Null, or absent, for any other write. */
    readonly item?: null | { readonly source: string; readonly externalId: string };
    /**
     * The project's erasure mark the route read before the page was masked, a column of its first statement (sealedIngestFacts.ts,
     * edgeAdmission.ts), carried here: what the page's held job names, never a mark read by this statement, after the masking.
     */
    readonly erasureMark: number;
    /** The registry's generation the route read with the vetoes the page was masked with, carried here as the mark is: what the page's held job names. */
    readonly registryGeneration: number;
    /** The receipt's ticket the write's door took in its first statement, before its masking: what orders it against its document's others. */
    readonly receiptTicket: number;
    /**
     * Who the write says spoke and what it is, as its door held them to its credential, and the host that writes it for its person: the page's
     * job's; and its speaker's zone where it names one, which a memory said that is no copy keeps on its receipt, its day read in it.
     */
    readonly writing: { readonly speaker: Speaker; readonly source: Source; readonly host: string | null; readonly zone?: number };
    /**
     * The memory a memory's write replaces, as its request names it (contract.ts) or a turn its fact's (turnRoute.ts), read in the statement under
     * `reader`; none, or absent, for any other.
     */
    readonly replaces?: Replaces | null;
    /**
     * The writer's reader, its read rule's (packages/kernel-authorization): what a memory a write replaces is read under, in the Spaces its
     * request gate admitted (`replacedIn`), given wherever one is named.
     */
    readonly reader?: MemoryReader;
    /** Whether its writer held the project's mandate on the facts its first statement read (administersProject): a subject's alone; absent, none. */
    readonly administered?: boolean;
    /**
     * The Spaces a memory the write replaces is read in: those the writer's request gate admitted of its candidates, on the facts a first
     * statement read; none, or absent, where it names none, and then a memory it names is read as one none holds.
     */
    readonly replacedIn?: readonly string[];
    /** A fact a chat's turn remembered: the conversation and the turn its id is bound to, and whether its speaker asked it published. */
};

/** A member of a write's declaration, in the order a refusal names the first that differs from its version's. */
export const WRITING_MEMBERS = ['speaker', 'source', 'host'] as const;
export type WritingMember = typeof WRITING_MEMBERS[number];

/**
 * What the statement came to; each refusal writes nothing: a commitment, an epoch, a namespace, an open version, a page declaring otherwise
 * than its version, a memory id, an operation's key another request holds; the Space, the key or the session gone since the first
 * statement; a kill of the edge's subject since its admission (maskedIngest.test.ts, documentReceipt.test.ts).
 */
export type MaskedEnqueued =
    | { readonly ok: true; readonly named: EnqueuedIngestJob }
    | { readonly ok: false; readonly refusal: 'entity_collision' | 'tier3_namespace_taken' | 'no_space' | 'no_live_key' | 'no_live_session' | 'begun_before_kill' | 'memory_id_taken' | 'document_deleted' }
    | { readonly ok: false; readonly refusal: ReplacementRefusal }
    | { readonly ok: false; readonly refusal: 'stale_epoch'; readonly currentEpoch: number }
    | { readonly ok: false; readonly refusal: 'version_open'; readonly openVersion: string }
    | { readonly ok: false; readonly refusal: 'writing_mismatch'; readonly member: WritingMember }
    | { readonly ok: false; readonly refusal: 'idempotency_key_reused'; readonly jobId: string };

/**
 * Why a memory a write names as replaced was refused, on a document its writer reads: not a memory, which changes by its own versions; the
 * write's own; or not at the version the write names, which a memory none holds or its writer may not read is too (GB017, GB018, GB019).
 */
export type ReplacementRefusal = 'replaces_not_a_memory' | 'replaces_itself' | 'replaces_version_moved';

/** The statement failed otherwise: its code alone, and how it ended on the server where its request's end or time ended it (packages/db, `settled`). */
export class MaskedEnqueueFailure extends Error {
    readonly code: string | null;
    readonly settled: EndedStatement | null;
    constructor(code: string | null, settled: EndedStatement | null = null) {
        super(`the masked ingest could not be enqueued${code === null ? '' : `: ${code}`}`);
        this.name = 'MaskedEnqueueFailure';
        this.code = code;
        this.settled = settled;
    }
}

/** The refusal the statement raises once its request's time has passed (`late`, statement): nothing of it written. */
const PAST_ITS_TIME = 'GB012';

/** How the statement a failure's chain names ended, where its request ended under it: `late` by its own refusal, else the database client's word, or none. */
const endedOf = (error: unknown): EndedStatement | null => {
    const chain = [...errorChain(error)];
    if (chain.some((e) => e.code === PAST_ITS_TIME)) return 'late';
    return chain.map((e) => (e as { settled?: unknown }).settled).find((settled): settled is EndedStatement => (ENDED_STATEMENTS as readonly unknown[]).includes(settled)) ?? null;
};

const texts = (list: readonly string[]): SQL => sql`${sql.param([...list])}::pg_catalog.text[]`;

/** The actor's CTE, one row or none: its columns the job's. */
function actorPart(db: Executor, input: Pick<MaskedEnqueue, 'actor' | 'projectId'>): SQL {
    const { actor } = input;
    if (actor.kind === 'subject') {
        const row = sql`SELECT 'subject'::pg_catalog.text AS kind, ${actor.subject}::pg_catalog.text AS id, NULL::pg_catalog.text AS key_id,
            'subject'::pg_catalog.text AS owner_kind, ${actor.subject}::pg_catalog.text AS owner_id`;
        if (actor.session !== undefined && actor.logoutOrder !== undefined) throw new TypeError('a subject enqueues under a session or an admission\'s ticket, not both');
        // The edge's: behind the subject's lock, shared, the subject's epoch's row FOR SHARE where its epoch lets the ticket's order
        // mint (THE STATEMENT'S PARTS, actor). The lock in a FROM of its own, so that the rows are locked once it is held.
        if (actor.logoutOrder !== undefined) {
            return sql`${row} FROM (SELECT ${subjectLock(actor.subject, 'mint')}) AS subject_lock, core.logout_epochs e
            WHERE e.subject = ${actor.subject} AND ${epochHolds(sql.raw('e.epoch'), actor.logoutOrder)} FOR SHARE OF e`;
        }
        // The session the first statement read, read again as a key's row is: revoked, closed or ended between the two, it writes nothing.
        if (actor.session === undefined) return row;
        const session = liveSession(db, actor.session).as('live_session');
        return sql`${row} FROM ${session}`;
    }
    const key = liveApiKey(db, actor.proof).as('live_key');
    return sql`SELECT 'api_key'::pg_catalog.text AS kind, ${key.lineageId}::pg_catalog.text AS id, ${key.keyId}::pg_catalog.text AS key_id,
        ${actor.owner.kind}::pg_catalog.text AS owner_kind, ${actor.owner.id}::pg_catalog.text AS owner_id
        FROM ${key} WHERE ${key.appId} = ${actor.appId} AND ${key.projectId} = ${input.projectId}`;
}

/** How many pages a list holds, its runs' lengths summed: what the open version's pages left to admit start from. */
function pagesIn(text: string): number {
    const list = parsePageList(text);
    if (list === null) throw new Error('a version\'s list the contract read is no list');
    return list.reduce((sum, [first, last]) => sum + last - first + 1, 0);
}

/** What a statement's writes share: one writer's, in one project's Space, under one mark and one generation, its receipt's ticket and its arrival. */
type Head = Pick<MaskedEnqueue, 'projectId' | 'clusterId' | 'actor' | 'erasureMark' | 'registryGeneration' | 'projectIncarnationId' | 'at' | 'reader' | 'administered' | 'replacedIn'> & {
    readonly receiptTicket: number | null;
};

/**
 * A document a statement receives: its job's ids, its request and sealed material, its declaration, a page's or an item's; and, a fact a
 * chat's turn remembered, the conversation and the turn its id is bound to, the private fact a copy publishes, and whether the thread's
 * mark, as the turn's write holds it, keeps it its asker's alone, its request then asking no publication.
 */
export type Received = Pick<MaskedEnqueue, 'jobId' | 'memoryId' | 'idempotencyKeyDigest' | 'request' | 'sealed' | 'writing' | 'page' | 'item' | 'replaces'> & {
    readonly fact?: { readonly conversationId: string; readonly message: string; readonly publishedFrom: string | null; readonly unlessMarked: boolean };
};

/** A document's ids minted for its first receipt: the core's id of it and its session's. */
type Minted = { readonly document: string; readonly session: string };

/** One statement's writes: what they share, a turn's where it writes one, and its documents -- one page, or memories and items, none or more. */
type Writes = { readonly head: Head; readonly turn: TurnWrite | null; readonly documents: readonly Received[] };

/** What a document is to its receipt: a page of a writer's document, a connector item's write, or a memory's. */
function kindOf(d: Pick<Received, 'page' | 'item'>): 'page' | 'item' | 'memory' {
    if (d.page !== null && d.page !== undefined) return 'page';
    return d.item !== null && d.item !== undefined ? 'item' : 'memory';
}

/**
 * The documents received, a row each in the order given (`ord`, from 1): its job's ids, its request and sealed column, its namespace and
 * masker, its document in its writer's Space and the ids minted for its first receipt, a fact's binding, its declaration and page, and
 * the memory it replaces where it names one.
 */
function receivedPart(documents: readonly Received[], minted: readonly Minted[]): SQL {
    const rows = documents.map((d, at) => ({
        ord: at + 1, job_id: d.jobId, memory_id: d.memoryId, key_digest: d.idempotencyKeyDigest, fingerprint: d.sealed.fingerprint, request: d.request,
        unless_marked: d.fact?.unlessMarked ?? false, sealed: { epoch: d.sealed.epoch, dictionary: d.sealed.dictionary, values: d.sealed.values, redactedLarge: d.sealed.redactedLarge },
        ns: d.sealed.namespace, masked_by: d.sealed.maskedBy, kind: kindOf(d), source_doc: documentOf(d), document_id: minted[at]!.document, session_id: minted[at]!.session,
        conversation_id: d.fact?.conversationId ?? null, turn_message: d.fact?.message ?? null, published_from: d.fact?.publishedFrom ?? null,
        speaker: d.writing.speaker, source: d.writing.source, host: d.writing.host, zone: d.writing.zone ?? null, page_number: d.page?.pageNumber ?? 1,
        follows: d.page?.follows === true,
        replaces_document: d.replaces?.document ?? null, replaces_version: d.replaces?.version ?? null, replaces_because: d.replaces?.because ?? null,
    }));
    return sql`,
received AS (
    SELECT r.ord, r.job_id, r.memory_id, r.key_digest, r.fingerprint, r.request, r.unless_marked, r.sealed, r.ns, r.masked_by, r.kind, r.source_doc, r.document_id,
        r.session_id, r.conversation_id, r.turn_message, r.published_from, r.speaker, r.source, r.host, r.zone, r.page_number, r.follows, r.replaces_document,
        r.replaces_version, r.replaces_because
    FROM pg_catalog.jsonb_to_recordset(${JSON.stringify(rows)}::pg_catalog.jsonb) AS r(ord pg_catalog.int4, job_id pg_catalog.text, memory_id pg_catalog.text,
        key_digest pg_catalog.text, fingerprint pg_catalog.text, request pg_catalog.jsonb, unless_marked pg_catalog.bool, sealed pg_catalog.jsonb, ns pg_catalog.text,
        masked_by pg_catalog.text, kind pg_catalog.text, source_doc pg_catalog.text, document_id pg_catalog.text, session_id pg_catalog.text,
        conversation_id pg_catalog.text, turn_message pg_catalog.text, published_from pg_catalog.text, speaker pg_catalog.text, source pg_catalog.text,
        host pg_catalog.text, zone pg_catalog.int4, page_number pg_catalog.int4, follows pg_catalog.bool, replaces_document pg_catalog.text, replaces_version pg_catalog.int4,
        replaces_because pg_catalog.text)
)`;
}

/**
 * The identities the writes propose, each with its write's place (0, a turn's own); the names a fact keeps of the registry's, which it
 * proposes not; and the registry's rows of both as the snapshot holds them.
 */
function proposedPart(projectId: string, turn: TurnWrite | null, documents: readonly Received[]): SQL {
    const rows = [...(turn === null ? [] : turn.turn.identities.map((i) => ({ i, ord: 0 }))), ...documents.flatMap((d, at) => d.sealed.identities.map((i) => ({ i, ord: at + 1 })))]
        .map(({ i, ord }) => ({ ord, entity_id: i.id, entity_class: i.class, entity_type: i.type, commitment: i.commitment, parts_only: i.partsOnly === true, word_keys: i.words ?? [] }));
    const kept = documents.flatMap((d, at) => (d.sealed.kept ?? []).map((k) => ({ ord: at + 1, entity_id: k.id, entity_class: classOfType(k.type) })));
    return sql`,
proposed AS (
    SELECT p.ord, p.entity_id, p.entity_class, p.entity_type, p.commitment, p.parts_only, p.word_keys FROM pg_catalog.jsonb_to_recordset(${JSON.stringify(rows)}::pg_catalog.jsonb)
        AS p(ord pg_catalog.int4, entity_id pg_catalog.text, entity_class pg_catalog.text, entity_type pg_catalog.text, commitment pg_catalog.text, parts_only pg_catalog.bool,
            word_keys pg_catalog.text[])
),
kept AS (
    SELECT k.ord, k.entity_id, k.entity_class FROM pg_catalog.jsonb_to_recordset(${JSON.stringify(kept)}::pg_catalog.jsonb)
        AS k(ord pg_catalog.int4, entity_id pg_catalog.text, entity_class pg_catalog.text)
),
seen AS (
    SELECT e.entity_id, e.entity_class, e.entity_type, e.commitment, e.parts_only FROM core.entity_identity e
    WHERE e.project_id = ${projectId} AND e.entity_id = ANY(${texts([...new Set([...rows, ...kept].map((r) => r.entity_id))])})
)`;
}

/**
 * Each document's request as its job's row names it -- who sent it, its key's digest, its fingerprint -- in one digest, the job's own key
 * with what it was asked, which outlives the job's row; and whether it is a request asked again, its key's job there.
 */
const askedPart = sql`,
asked AS (
    SELECT r.ord, EXISTS (SELECT 1 FROM core.ingest_jobs j WHERE j.actor_kind = actor.kind AND j.actor_id = actor.id AND j.idempotency_key_digest = r.key_digest) AS repeated,
        pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.jsonb_build_array(actor.kind, actor.id, r.key_digest, r.fingerprint)::pg_catalog.text,
            'UTF8')), 'hex') AS digest
    FROM received r, actor
)`;

/**
 * Each document's memory id: its row as the snapshot holds it (`mem_seen`); whether this write may name it, never one of another write's
 * family but the request that bound it, asked again once its job is swept (`mem_decided`); the row written or moved on, GB006 where it moved
 * since (`mem_row`; documentVersionOrder.test.ts). Its refusal, GB008, comes after its key's: a request asked again is answered by its key first.
 */
function memoryPart(head: Head): SQL {
    const { projectId, clusterId } = head;
    return sql`,
mem_seen AS (
    SELECT m.memory_id, m.owner_kind, m.owner_id, m.slot_kind, m.admitted_order, m.request_digest FROM core.memory_ids m
    WHERE m.project_id = ${projectId} AND m.cluster_id = ${clusterId} AND m.memory_id IN (SELECT r.memory_id FROM received r)
),
mem_decided AS (
    SELECT r.ord, s.admitted_order IS NOT NULL AND NOT (s.slot_kind = 'memory' AND r.kind = 'memory'
        AND s.owner_kind = actor.owner_kind AND s.owner_id = actor.owner_id) AND s.request_digest IS DISTINCT FROM q.digest AS refused
    FROM received r JOIN asked q ON q.ord = r.ord CROSS JOIN actor LEFT JOIN mem_seen s ON s.memory_id = r.memory_id
),
mem_row AS (
    INSERT INTO core.memory_ids AS m (project_id, cluster_id, memory_id, owner_kind, owner_id, slot_kind, admitted_order, request_digest, conversation_id, turn_message,
        published_from, published_by_kind, published_by_id)
    SELECT ${projectId}, ${clusterId}, r.memory_id, actor.owner_kind, actor.owner_id, r.kind, 1, q.digest, r.conversation_id, r.turn_message, r.published_from,
        CASE WHEN r.published_from IS NOT NULL THEN actor.kind END, CASE WHEN r.published_from IS NOT NULL THEN actor.id END
    FROM received r JOIN asked q ON q.ord = r.ord JOIN mem_decided d ON d.ord = r.ord CROSS JOIN actor CROSS JOIN epoch_ok CROSS JOIN guard
    WHERE guard.ok AND epoch_ok.ok AND NOT d.refused AND NOT q.repeated
    ORDER BY r.memory_id
    ON CONFLICT (project_id, cluster_id, memory_id) DO UPDATE SET admitted_order = CASE
        WHEN m.admitted_order IS DISTINCT FROM (SELECT s.admitted_order FROM mem_seen s WHERE s.memory_id = m.memory_id) THEN core.raise_gb('GB006', NULL)::pg_catalog.int4
        WHEN m.slot_kind = 'memory' THEN m.admitted_order + 1
        ELSE m.admitted_order END
    RETURNING m.admitted_order
)`;
}

/**
 * The memories the writes replace, read under the writer's rule in the Spaces its gate admitted, no lock (storeReads.ts, replacedDocuments), by
 * a document's id or a turn's fact's id; each binding (`replace_decided`): GB018 if it names its own; GB017 if no memory, GB019 if it names a
 * version not the one read or none is read, a turn's fact not bound instead; bound at the version a reader sees, a fact's at its receipt's.
 */
function replacedPart(db: Executor, head: Head, documents: readonly Received[], facts: boolean): SQL {
    const named = [...new Set(documents.flatMap((d) => (d.replaces === undefined || d.replaces === null ? [] : [d.replaces.document])))];
    if (named.length > 0 && head.reader === undefined) throw new TypeError('a write that replaces a memory reads it under its writer\'s reader, which its door gives');
    const owner = head.actor.kind === 'subject' ? { kind: 'subject', id: head.actor.subject } : head.actor.owner;
    const read = named.length === 0
        ? sql`SELECT NULL::pg_catalog.text AS document_id, NULL::pg_catalog.int4 AS version, NULL::pg_catalog.int4 AS received_version, NULL::pg_catalog.text AS source_doc WHERE false`
        : replacedDocuments(db, {
            reader: head.reader!, scope: { projectId: head.projectId, clusterIds: head.replacedIn ?? [] }, documentIds: named.filter((id) => DOCUMENT_ID.test(id)),
            facts: { spaceId: head.clusterId, owner, ids: facts ? named.filter((id) => RESERVED_MEMORY_ID.test(id)) : [] },
        }).getSQL();
    const [moved, noMemory] = facts ? [sql`false`, sql`false`] : [sql`core.raise_gb('GB019', NULL)`, sql`core.raise_gb('GB017', NULL)`];
    return sql`,
replaced AS (${read}),
replace_decided AS (
    SELECT r.ord, d.document_id, v.version, CASE
        WHEN q.repeated OR m.refused THEN false
        WHEN r.replaces_document = s.document_id THEN core.raise_gb('GB018', NULL)
        WHEN d.document_id IS NULL THEN CASE WHEN r.replaces_version IS NULL THEN false ELSE ${moved} END
        WHEN d.source_doc !~ '^mem_' THEN ${noMemory}
        WHEN r.replaces_version IS NOT NULL AND r.replaces_version <> v.version THEN ${moved}
        ELSE v.version >= 1 END AS bound
    FROM received r JOIN asked q ON q.ord = r.ord JOIN mem_decided m ON m.ord = r.ord
        LEFT JOIN replaced d ON d.document_id = r.replaces_document OR d.source_doc = 'mem_' || r.replaces_document
        CROSS JOIN LATERAL (SELECT CASE WHEN d.document_id = r.replaces_document THEN d.version ELSE d.received_version END AS version) AS v
        LEFT JOIN doc_seen s ON s.source_doc = r.source_doc
)${named.length === 0 || !facts ? sql`` : sql`,
fact_replacements AS (
    SELECT r.memory_id, CASE WHEN rb.bound THEN 'bound' ELSE 'unbound' END AS replacement FROM received r JOIN replace_decided rb ON rb.ord = r.ord
    WHERE r.replaces_because IS NOT NULL
)`}`;
}

/**
 * A turn's answer as its row keeps it, `answer` its value, where a fact names a memory it replaces: each such fact the reply lists, and its
 * gesture's copy, with whether it was bound (`fact_replacements`), as the reply its route composes after the write says it (turnRoute.ts).
 */
function withReplacements(answer: SQL, input: TurnWrite): SQL {
    if (input.facts.every((f) => f.replaces === undefined || f.replaces === null)) return answer;
    return sql`(SELECT CASE WHEN p.replacement IS NULL OR pg_catalog.jsonb_typeof(b.y -> 'memory' -> 'publication') IS DISTINCT FROM 'object' THEN b.y
        ELSE pg_catalog.jsonb_set(b.y, '{memory,publication,replacement}', pg_catalog.to_jsonb(p.replacement)) END
        FROM (SELECT CASE WHEN pg_catalog.jsonb_typeof(a.x -> 'memory' -> 'remembered') IS DISTINCT FROM 'array' THEN a.x
        ELSE pg_catalog.jsonb_set(a.x, '{memory,remembered}', (SELECT coalesce(pg_catalog.jsonb_agg(CASE WHEN f.replacement IS NULL THEN e.item
            ELSE e.item || pg_catalog.jsonb_build_object('replacement', f.replacement) END ORDER BY e.ord), '[]'::pg_catalog.jsonb)
            FROM pg_catalog.jsonb_array_elements(a.x -> 'memory' -> 'remembered') WITH ORDINALITY AS e(item, ord)
            LEFT JOIN fact_replacements f ON f.memory_id = e.item ->> 'memoryId')) END AS y FROM (SELECT ${answer} AS x) AS a) AS b
        LEFT JOIN fact_replacements p ON p.memory_id = b.y -> 'memory' -> 'publication' ->> 'memoryId')`;
}

/** The first stage of a version, the one the statement that completes the version enqueues (core.ingest_jobs.stage). */
export const FIRST_STAGE = 1;

/** What a page its document overtook ends at, at its admission: nothing written, an older version than one received (packages/surface, older_version). */
export const OVERTAKEN_OUTCOME = Object.freeze({ written: 0, unchanged: 'older_version' } as const);

/**
 * The document a write is received into, in its writer's Space, by its id there (core.documents.source_doc): a PDF's page, the client's
 * id of its document; a connector item's write, its item's (contract.ts, itemDocumentId); a memory's write, `mem_` and its memory id.
 * An item's write that names a page beside it is the item's, as the contract reads them (ingestWrite.ts).
 */
export function documentOf(input: Pick<MaskedEnqueue, 'page' | 'item' | 'memoryId'>): string {
    if (input.page !== null && input.page !== undefined) return input.page.sourceDoc;
    if (input.item !== null && input.item !== undefined) return itemDocumentId(input.item.source, input.item.externalId);
    return `mem_${input.memoryId}`;
}

/** The core's id of a document, minted at its first receipt: `doc_` and 16 bytes of a CSPRNG in lowercase hex, which documents_document_id_chk holds. */
export function mintDocumentId(): string {
    return `doc_${randomBytes(16).toString('hex')}`;
}

/** A document's session's id, minted with the document at its first receipt: 16 bytes of a CSPRNG in lowercase hex (documents_session_chk). */
export function mintSessionId(): string {
    return randomBytes(16).toString('hex');
}

/**
 * A stage's job's ids in SQL, over a document's id and a version's number the statement holds, of the stage given: the TypeScript recipe's
 * (contract.ts, stageJobOf) byte for byte, which a lesson holds (documentReceipt.test.ts).
 */
function stageColumns(documentId: SQL, version: SQL, stage: number): { readonly jobId: SQL; readonly memoryId: SQL; readonly operation: SQL } {
    const sha = (text: SQL) => sql`pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(${text}, 'UTF8')), 'hex')`;
    const of = sql`${documentId} || ' ' || ${version}::pg_catalog.text || ' ' || ${String(stage)}::pg_catalog.text`;
    const family = sha(sql`${documentId} || ':' || ${version}::pg_catalog.text`);
    return {
        jobId: stageJobId(documentId, version, stage),
        // The top bit of the first digit set: 0 to 7 read as 8 to f, the rest as they are (packages/masker-wire, inReservedForm).
        memoryId: sql`pg_catalog.translate(pg_catalog.left(${family}, 1), '01234567', '89abcdef') || pg_catalog.substr(${family}, 2, 31)`,
        operation: sha(sql`'stage ' || ${of}`),
    };
}

/**
 * A document's row as its first receipt writes it, every column of the table in its order, as an INSERT ... SELECT of Drizzle names them
 * all: the receipt's own columns given, and every other the row's state before any stage -- no version a reader sees, no stage, nothing a
 * stage writes --, as the table's defaults hold it. A column the table gains that no value here names refuses every receipt.
 */
function receiptOfDocument(given: Readonly<Record<string, SQL>>): SQL {
    const beforeAnyStage: Readonly<Record<string, SQL>> = {
        version: sql`0`, stage: sql`0`, version_at: sql`NULL`, version_ticket: sql`NULL`, speaker: sql`NULL`, source: sql`NULL`, host: sql`NULL`, zone: sql`NULL`,
        replaces_document: sql`NULL`, replaces_version: sql`NULL`, replaces_because: sql`NULL`, writer_key: sql`NULL`, administered: sql`false`, copied: sql`false`,
        source_fingerprint: sql`NULL`, erasure_mark: sql`NULL`, records_mark: sql`NULL`, coverage: sql`NULL`, records_residue: sql`NULL`,
        space_publication: sql`NULL`, masked_off: sql`'{}'::pg_catalog.text[]`, withheld_at: sql`NULL`, brief: sql`NULL`, brief_ns: sql`NULL`, typed_records: sql`NULL`, brief_residue: sql`NULL`, document_period: sql`NULL`, document_period_label: sql`NULL`, issued: sql`NULL`,
        tags: sql`'{}'::pg_catalog.text[]`, erasure_keys: sql`'{}'::pg_catalog.text[]`, piece_keys: sql`'{}'::pg_catalog.text[]`, value_subjects: sql`NULL`,
        personal_tags: sql`'{}'::pg_catalog.text[]`, created_at: sql`pg_catalog.now()`,
    };
    return sql.join(DOCUMENT_COLUMNS.map((name) => {
        const value = given[name] ?? beforeAnyStage[name];
        if (value === undefined) throw new Error(`a receipt writes no value of the document's column ${name}`);
        return value;
    }), sql`, `);
}

/**
 * core.documents' columns in the table's order (core-hierarchy.ts), the order Drizzle's INSERT ... SELECT names them in, less the generated
 * ones, which it names not: a list of its own, since reading them off the table's symbol would be an access the index cannot
 * resolve; held to the catalog by documentReceipt.test.ts.
 */
export const DOCUMENT_COLUMNS = ['project_id', 'cluster_id', 'document_id', 'owner_kind', 'owner_id', 'source_doc', 'received_version', 'received_ticket', 'admitted_order',
    'open_version', 'open_pages', 'session_id', 'session_known', 'version', 'stage', 'version_at', 'version_ticket', 'speaker', 'source', 'host', 'zone',
    'replaces_document', 'replaces_version', 'replaces_because', 'writer_key', 'administered', 'copied', 'source_fingerprint', 'erasure_mark', 'records_mark', 'coverage', 'records_residue', 'space_publication', 'masked_off', 'withheld_at', 'brief', 'brief_ns', 'typed_records', 'brief_residue', 'document_period',
    'document_period_label', 'issued', 'tags', 'erasure_keys', 'piece_keys', 'value_subjects', 'personal_tags', 'created_at'] as const;

/**
 * The names a page of a document proposed, for its session (core.documents.session_known): the name identities of a page masked under the
 * project's mark and not overtaken, each once, at most SESSION_KNOWN_BOUND; none of a page masked before an erasure or of one overtaken.
 */
const proposedNames = sql`(SELECT coalesce(pg_catalog.array_agg(n.entity_id ORDER BY n.entity_id), '{}'::pg_catalog.text[]) FROM (
    SELECT DISTINCT p.entity_id FROM proposed p WHERE p.entity_class = 'name' AND (SELECT fresh FROM page_mark) AND NOT x.overtaken
    ORDER BY p.entity_id DESC LIMIT ${SESSION_KNOWN_BOUND}::pg_catalog.int8) AS n)`;

/** A session's names with a page's merged in, the page's last: each once, the oldest dropped past SESSION_KNOWN_BOUND. */
const sessionMerged = (held: SQL): SQL => sql`(SELECT coalesce(pg_catalog.array_agg(m.id ORDER BY m.n), '{}'::pg_catalog.text[]) FROM (
    SELECT k.id, k.n FROM (
        SELECT o.id, o.n FROM pg_catalog.unnest(${held}) WITH ORDINALITY AS o(id, n) WHERE NOT (o.id = ANY (excluded.session_known))
        UNION ALL SELECT e.id, ${SESSION_KNOWN_BOUND}::pg_catalog.int8 + e.n FROM pg_catalog.unnest(excluded.session_known) WITH ORDINALITY AS e(id, n)
    ) AS k ORDER BY k.n DESC LIMIT ${SESSION_KNOWN_BOUND}::pg_catalog.int8) AS m)`;

/** The receipt's part as the statement takes it: its CTEs ahead of the claim (`arrival`), and the rest. */
type ReceiptPart = {
    readonly arrival: SQL;
    readonly receipt: SQL;
    /** Its writes no other part reads, in the statement's order: what the statement's last expression runs to their end first. */
    readonly unread: readonly string[];
};

/**
 * The first member of the write's declaration that differs from that of the version whose pages it joins, read off that version's
 * receipt under `alias`: null where none is read, or where they agree. A version mixes no declarations: the row refuses it, GB015.
 */
function differsFrom(writing: Received['writing'], alias: string): SQL {
    const v = sql.raw(alias);
    const { speaker, source, host } = writing;
    return sql`CASE WHEN ${v}.speaker IS NULL THEN NULL WHEN ${v}.speaker <> ${speaker}::pg_catalog.text THEN 'speaker'
        WHEN ${v}.source <> ${source}::pg_catalog.text THEN 'source' WHEN ${v}.host IS DISTINCT FROM ${host}::pg_catalog.text THEN 'host' END`;
}

/**
 * The documents' rows a statement receives as the snapshot holds them (`doc_seen`), each by its source in its writer's Space: read and written
 * (documentRowPart) through the table's symbol, so that the index counts the receipt among the stores' writers (tools/indexer/usage.ts), where
 * SQL text would be seen by none; each builder's text in its CTE as getSQL() gives it, an INSERT in a WITH taking no parentheses.
 */
function seenPart(db: Executor, head: Head): SQL {
    const writerIs = sql`${documents.ownerKind} = (SELECT owner_kind FROM actor) AND ${documents.ownerId} = (SELECT owner_id FROM actor)`;
    return db.select({
        documentId: documents.documentId, admittedOrder: documents.admittedOrder, receivedVersion: documents.receivedVersion, receivedTicket: documents.receivedTicket,
        openVersion: documents.openVersion, openPages: documents.openPages, sourceDoc: documents.sourceDoc,
    }).from(documents).where(and(eq(documents.projectId, head.projectId), eq(documents.clusterId, head.clusterId),
        sql`${documents.sourceDoc} IN (SELECT r.source_doc FROM received r)`, writerIs)).getSQL();
}

/**
 * Each document's row written back on its lock (`document_row`): at its first receipt with every column (receiptOfDocument), its ids minted;
 * else its order, versions, ticket, open version and session's names moved on -- GB006 where a receipt came since the snapshot, GB005 where
 * it refuses a page sent alone, GB015 a page declaring otherwise than its version. None for a request asked again.
 */
function documentRowPart(db: Executor, head: Head, sessionKnown: SQL): SQL {
    const { projectId, clusterId } = head;
    const decision = (column: 'refused' | 'differs') => sql`(SELECT x.${sql.raw(column)} FROM decided x JOIN received r ON r.ord = x.ord WHERE r.source_doc = excluded.source_doc)`;
    return db.insert(documents).select(sql`SELECT ${receiptOfDocument({
        project_id: sql`${projectId}::pg_catalog.text`, cluster_id: sql`${clusterId}::pg_catalog.text`, document_id: sql`r.document_id`,
        owner_kind: sql`actor.owner_kind`, owner_id: sql`actor.owner_id`, source_doc: sql`r.source_doc`, received_version: sql`x.received`,
        received_ticket: sql`x.received_ticket`, admitted_order: sql`1`, open_version: sql`x.open_version`, open_pages: sql`x.open_pages`,
        session_id: sql`r.session_id`, session_known: sessionKnown, copied: sql`r.published_from IS NOT NULL`,
    })} FROM received r JOIN decided x ON x.ord = r.ord CROSS JOIN actor CROSS JOIN epoch_ok CROSS JOIN guard
    WHERE guard.ok AND epoch_ok.ok AND NOT x.repeated ORDER BY r.source_doc`).onConflictDoUpdate({
        target: [documents.projectId, documents.clusterId, documents.ownerKind, documents.ownerId, documents.sourceDoc],
        set: {
            admittedOrder: sql`CASE
            WHEN ${documents.admittedOrder} IS DISTINCT FROM (SELECT s.admitted_order FROM doc_seen s WHERE s.source_doc = excluded.source_doc)
            THEN core.raise_gb('GB006', NULL)::pg_catalog.int4
            WHEN ${decision('refused')} THEN core.raise_gb('GB005', ${documents.openVersion})::pg_catalog.int4
            WHEN ${decision('differs')} IS NOT NULL THEN core.raise_gb('GB015', ${decision('differs')})::pg_catalog.int4
            ELSE ${documents.admittedOrder} + 1 END`,
            receivedVersion: sql`excluded.received_version`, receivedTicket: sql`excluded.received_ticket`, openVersion: sql`excluded.open_version`,
            openPages: sql`excluded.open_pages`, sessionKnown: sessionMerged(sql`${documents.sessionKnown}`),
        },
    }).returning({ documentId: documents.documentId, admittedOrder: documents.admittedOrder, sourceDoc: documents.sourceDoc, copied: documents.copied }).getSQL();
}

/**
 * Memories' and connector items' receipts, each a version of its document of one page, complete at once, overtaken nothing of it received:
 * each decided on the snapshot (`doc_seen`, `decided`) and written back on its row (`document_row`), GB006 where it moved since, then held
 * to its source's fence (`placed`), GB016 where it refuses; only once the claim and the epoch passed.
 */
function setReceiptPart(db: Executor, head: Head): ReceiptPart {
    const { projectId, clusterId } = head;
    const ticket = sql`${head.receiptTicket}::pg_catalog.int8`;
    const fence = sql`${projectId}::pg_catalog.text, ${clusterId}::pg_catalog.text, (SELECT owner_kind FROM actor), (SELECT owner_id FROM actor),
            r.source_doc, ${ticket}, NULL::pg_catalog.text`;
    return {
        arrival: sql`,
doc_seen AS (${seenPart(db, head)}),
arrival AS (
    SELECT r.ord, ${ticket} < coalesce(s.received_ticket, 0) AS overtaken FROM received r LEFT JOIN doc_seen s ON s.source_doc = r.source_doc
)`,
        receipt: sql`,
decided AS (
    SELECT r.ord, false AS refused, NULL::pg_catalog.text AS differs, q.repeated, NOT a.overtaken AS new_version, NOT a.overtaken AS same_list,
        CASE WHEN NOT a.overtaken THEN coalesce(s.received_version, 0) + 1 END AS version,
        CASE WHEN a.overtaken THEN s.received_version ELSE coalesce(s.received_version, 0) + 1 END AS received,
        CASE WHEN a.overtaken THEN s.open_version END AS open_version, CASE WHEN a.overtaken THEN s.open_pages ELSE 0 END AS open_pages, NOT a.overtaken AS completes,
        CASE WHEN a.overtaken THEN s.received_ticket ELSE ${ticket} END AS received_ticket, a.overtaken, a.overtaken AS fenceable, s.document_id AS seen_document
    FROM received r JOIN arrival a ON a.ord = r.ord JOIN asked q ON q.ord = r.ord LEFT JOIN doc_seen s ON s.source_doc = r.source_doc
),
document_row AS (${documentRowPart(db, head, sql`'{}'::pg_catalog.text[]`)}),
placed AS (
    SELECT x.ord, d.document_id, d.admitted_order, x.version, CASE WHEN x.same_list THEN x.version ELSE 0 END AS version_order, x.completes, d.copied
    FROM document_row d JOIN received r ON r.source_doc = d.source_doc JOIN decided x ON x.ord = r.ord
    WHERE CASE WHEN x.seen_document <> d.document_id THEN core.raise_gb('GB006', NULL)
        WHEN CASE WHEN d.document_id = r.document_id THEN core.document_fenced(${fence})
            WHEN x.fenceable THEN core.document_fence_refuses(${fence}) ELSE false END
        THEN core.raise_gb('GB016', NULL) ELSE true END
),
receipt_row AS (
    INSERT INTO core.document_receipts (project_id, document_id, version, version_id, pages, complete, speaker, source, host, zone)
    SELECT ${projectId}, p.document_id, p.version, NULL::pg_catalog.text, '1'::pg_catalog.text, p.completes, r.speaker, r.source, r.host,
        CASE WHEN r.kind = 'memory' AND r.source = 'said' AND NOT p.copied THEN r.zone END
    FROM placed p JOIN decided x ON x.ord = p.ord JOIN received r ON r.ord = p.ord WHERE x.new_version
    RETURNING version
)`,
        unread: ['mem_row', 'receipt_row'],
    };
}

/**
 * A page's receipt, its statement's one document, its place 1: received as a page of a version of its document, decided on the snapshot
 * (`doc_seen`, `decided`) -- a version open, GB005 for a page sent alone during one; complete; GB015 for a page declaring otherwise than
 * its version -- and written back on its row (`document_row`), GB006 when it moved since; only once the claim and the epoch passed.
 */
function pageReceiptPart(db: Executor, head: Head, doc: Received, page: NonNullable<MaskedEnqueue['page']>): ReceiptPart {
    const { projectId, clusterId } = head;
    const repeated = sql`(SELECT q.repeated FROM asked q)`;
    const sourceDoc = page.sourceDoc;
    const ticket = sql`${head.receiptTicket}::pg_catalog.int8`;
    const whole = page.version;
    // The document as the statement finds it, its open version, the newest received, read as none where no page of it waits for the others: the
    // week's end closes such a version (documentStages.ts, endHeldOf), or left it open where the server that ran it was of 1.0.x. Asked where one is open alone.
    const docSeen = sql`,
doc_seen AS (
    SELECT s.document_id, s.admitted_order, s.received_version, s.received_ticket, s.source_doc,
        CASE WHEN w.waits THEN s.open_version END AS open_version, CASE WHEN w.waits THEN s.open_pages ELSE 0 END AS open_pages
    FROM (${seenPart(db, head)}) AS s LEFT JOIN LATERAL (
        SELECT true AS waits FROM core.ingest_jobs AS h WHERE s.open_version IS NOT NULL AND ${waitsForOthers('h', projectId, sql`s.document_id`, sql`s.received_version`)} LIMIT 1
    ) AS w ON true
)`;
    // Read ahead of the claim: whether the document overtook the write, so that such a write claims, receives and holds nothing. Of a version not
    // received, and of a page sent alone: its ticket is below the newest received version's first page's. Of a version received: it is short of its
    // last page and open no more -- a newer version was received, or a week passed with no page held for it. Of either: it is recorded so.
    const arrival = whole === null ? sql`${docSeen},
arrival AS (
    SELECT 1::pg_catalog.int4 AS ord, ${ticket} < coalesce(s.received_ticket, 0) AS overtaken FROM (SELECT 1) AS one LEFT JOIN doc_seen s ON true
)` : sql`${docSeen},
known AS (
    SELECT r.version, r.pages, r.complete, r.speaker, r.source, r.host FROM core.document_receipts r, doc_seen s
    WHERE r.project_id = ${projectId} AND r.document_id = s.document_id AND r.version_id = ${whole.id}
),
overtaken_seen AS (
    SELECT 1 FROM core.overtaken_versions o, doc_seen s WHERE o.project_id = ${projectId} AND o.document_id = s.document_id AND o.version_id = ${whole.id}
),
arrival AS (
    SELECT 1::pg_catalog.int4 AS ord, EXISTS (SELECT 1 FROM overtaken_seen) OR CASE WHEN k.version IS NULL THEN ${ticket} < coalesce(s.received_ticket, 0)
        ELSE NOT k.complete AND s.open_version IS DISTINCT FROM ${whole.id} END AS overtaken
    FROM (SELECT 1) AS one LEFT JOIN doc_seen s ON true LEFT JOIN known k ON true
)`;
    // The page's job and its version's first stage are written from its row written back (documentRowPart): none for a request asked again.
    const documentRow = (decided: SQL) => {
        // The row `decided` read deleted under the upsert, which then made the source anew: decided again, GB006. Then the source's fence,
        // GB016 where it refuses: a source made anew reads it on a snapshot taken after its insert (core.document_fenced); a document that is
        // there, on the statement's (core.document_fence_refuses), which holds every deletion of the source, each committed before the row was
        // made, and only where a fence can refuse the write (`fenceable`): older than the document's newest version, or of a version it holds not.
        const fence = sql`${projectId}::pg_catalog.text, ${clusterId}::pg_catalog.text, (SELECT owner_kind FROM actor), (SELECT owner_id FROM actor),
            ${sourceDoc}::pg_catalog.text, ${ticket}, ${whole?.id ?? null}::pg_catalog.text`;
        return sql`,
decided AS (SELECT 1::pg_catalog.int4 AS ord, d.* FROM (${decided}) AS d),
document_row AS (${documentRowPart(db, head, proposedNames)}),
placed AS (
    SELECT 1::pg_catalog.int4 AS ord, r.document_id, r.admitted_order, x.version, CASE WHEN x.same_list THEN x.version ELSE 0 END AS version_order, x.completes
    FROM document_row r, decided x
    WHERE CASE WHEN (SELECT s.document_id FROM doc_seen s) <> r.document_id THEN core.raise_gb('GB006', NULL)
        WHEN CASE WHEN r.document_id = (SELECT rc.document_id FROM received rc) THEN core.document_fenced(${fence})
            WHEN x.fenceable THEN core.document_fence_refuses(${fence}) ELSE false END
        THEN core.raise_gb('GB016', NULL) ELSE true END
)`;
    };
    // A new version's receipt, its page set as `pages` says, and its declaration, the write's: no zone, which moves no day of a version of pages.
    const { speaker, source, host } = doc.writing;
    const receiptRow = (versionId: string | null, pages: SQL) => sql`,
receipt_row AS (
    INSERT INTO core.document_receipts (project_id, document_id, version, version_id, pages, complete, speaker, source, host)
    SELECT ${projectId}, p.document_id, p.version, ${versionId}::pg_catalog.text, ${pages}, p.completes,
        ${speaker}::pg_catalog.text, ${source}::pg_catalog.text, ${host}::pg_catalog.text FROM placed p, decided x WHERE x.new_version
    RETURNING version
)`;
    // A version no later page of which is taken: one never received, which its document overtook, or one a page sent alone closed.
    const overtakenRow = (versionId: SQL, when: SQL) => sql`,
overtaken_row AS (
    INSERT INTO core.overtaken_versions (project_id, document_id, version_id)
    SELECT ${projectId}, p.document_id, ${versionId} FROM placed p, decided x WHERE ${when}
    ON CONFLICT (project_id, document_id, version_id) DO NOTHING
    RETURNING version_id
)`;
    if (page.version === null) {
        // A page sent alone: a version of its own, complete at once, its set that of the newest version received before it that a reader gets or
        // may get -- complete, or the one open that it closes, never one over short of its last page -- with its page added, as runs (the runs read
        // off that receipt, the page one more, and those that touch or meet joined). It closes the open version it names, with what it has, and
        // records it so, for its late pages; any other open version refuses it, but where the page is overtaken, older than that version.
        const closes = page.closes ?? null;
        return { arrival, receipt: sql`,
newest AS (
    SELECT n.* FROM doc_seen s CROSS JOIN LATERAL (
        SELECT r.pages, r.speaker, r.source, r.host FROM core.document_receipts r
        WHERE r.project_id = ${projectId} AND r.document_id = s.document_id AND (r.complete OR r.version_id = s.open_version) ORDER BY r.version DESC LIMIT 1
    ) AS n
),
merged AS (
    SELECT pg_catalog.string_agg(CASE WHEN m.first = m.last THEN m.first::pg_catalog.text ELSE m.first::pg_catalog.text || '-' || m.last::pg_catalog.text END, ','
        ORDER BY m.first) AS pages
    FROM (
        SELECT pg_catalog.min(i.first) AS first, pg_catalog.max(i.last) AS last FROM (
            SELECT b.first, b.last, pg_catalog.sum(b.starts) OVER (ORDER BY b.first, b.last) AS island FROM (
                SELECT r.first, r.last, CASE WHEN r.first <= pg_catalog.max(r.last) OVER (ORDER BY r.first, r.last ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) + 1
                    THEN 0 ELSE 1 END AS starts
                FROM (
                    SELECT pg_catalog.split_part(run, '-', 1)::pg_catalog.int8 AS first,
                        coalesce(NULLIF(pg_catalog.split_part(run, '-', 2), ''), pg_catalog.split_part(run, '-', 1))::pg_catalog.int8 AS last
                    FROM newest, pg_catalog.unnest(pg_catalog.string_to_array(newest.pages, ',')) AS run
                    UNION ALL SELECT ${page.pageNumber}::pg_catalog.int8, ${page.pageNumber}::pg_catalog.int8
                ) AS r
            ) AS b
        ) AS i GROUP BY i.island
    ) AS m
)${documentRow(sql`
    SELECT NOT a.overtaken AND s.open_version IS NOT NULL AND s.open_version IS DISTINCT FROM ${closes}::pg_catalog.text AS refused, ${repeated} AS repeated,
        NOT a.overtaken AS new_version, NOT a.overtaken AS same_list,
        CASE WHEN NOT a.overtaken THEN coalesce(s.received_version, 0) + 1 END AS version,
        CASE WHEN a.overtaken THEN s.received_version ELSE coalesce(s.received_version, 0) + 1 END AS received,
        CASE WHEN a.overtaken THEN s.open_version END AS open_version, CASE WHEN a.overtaken THEN s.open_pages ELSE 0 END AS open_pages, NOT a.overtaken AS completes,
        CASE WHEN NOT a.overtaken AND s.open_version = ${closes}::pg_catalog.text THEN s.open_version END AS closed,
        CASE WHEN a.overtaken THEN s.received_ticket ELSE ${ticket} END AS received_ticket, a.overtaken,
        CASE WHEN NOT a.overtaken THEN ${differsFrom(doc.writing, 'n')} END AS differs, a.overtaken AS fenceable
    FROM arrival a LEFT JOIN doc_seen s ON true LEFT JOIN newest n ON true`)}${receiptRow(null, sql`(SELECT pages FROM merged)`)},
completed_row AS (
    UPDATE core.document_receipts AS r SET complete = true FROM placed p, decided x
    WHERE x.closed IS NOT NULL AND r.project_id = ${projectId} AND r.document_id = p.document_id AND r.version_id = x.closed
    RETURNING r.version
)${overtakenRow(sql`x.closed`, sql`x.closed IS NOT NULL`)}`, unread: ['mem_row', 'receipt_row', 'completed_row', 'overtaken_row'] };
    }
    // A page of a version sent whole: of the version its id names, received now when it is new -- open while a page of its list is left,
    // complete at once when its list is one page --, else the receipt as it is; counted once while that version is open, its last page
    // completing it; naming another list than the version was received with, no page of it, counted nothing; overtaken before its version was
    // received, the version recorded so.
    const { id, pages } = page.version;
    const size = pagesIn(pages);
    return { arrival, receipt: sql`,
page_seen AS (
    SELECT p.version FROM core.received_pages p, doc_seen s
    WHERE p.project_id = ${projectId} AND p.document_id = s.document_id AND p.page_number = ${page.pageNumber}::pg_catalog.int4
)${documentRow(sql`
    SELECT false AS refused, ${repeated} AS repeated, c.known IS NULL AND NOT c.overtaken AS new_version, NOT c.overtaken AND (c.known IS NULL OR c.same) AS same_list,
        CASE WHEN NOT c.overtaken THEN coalesce(c.known, c.received + 1) END AS version,
        CASE WHEN c.known IS NULL AND NOT c.overtaken THEN c.received + 1 ELSE c.received END AS received,
        CASE
            WHEN c.overtaken THEN c.open_version
            WHEN c.known IS NULL THEN CASE WHEN ${size}::pg_catalog.int4 > 1 THEN ${id}::pg_catalog.text END
            WHEN c.counted AND c.open_pages = 1 THEN NULL
            ELSE c.open_version END AS open_version,
        CASE WHEN c.overtaken THEN c.open_pages WHEN c.known IS NULL THEN ${size}::pg_catalog.int4 - 1 WHEN c.counted THEN c.open_pages - 1 ELSE c.open_pages END AS open_pages,
        CASE WHEN c.overtaken THEN false WHEN c.known IS NULL THEN ${size}::pg_catalog.int4 = 1 ELSE c.counted AND c.open_pages = 1 END AS completes,
        CASE WHEN c.known IS NULL AND NOT c.overtaken THEN ${ticket} ELSE c.received_ticket END AS received_ticket, c.overtaken, c.known, c.differs,
        (c.known IS NULL OR ${ticket} < coalesce(c.received_ticket, 0)) AS fenceable
    FROM (
        SELECT k.version AS known, k.pages = ${pages} AS same, coalesce(s.received_version, 0) AS received, s.open_version, coalesce(s.open_pages, 0) AS open_pages,
            s.received_ticket, a.overtaken, CASE WHEN NOT a.overtaken AND k.pages = ${pages} THEN ${differsFrom(doc.writing, 'k')} END AS differs,
            coalesce(k.version IS NOT NULL AND s.open_version = ${id} AND k.pages = ${pages} AND coalesce(ps.version, 0) < k.version, false) AS counted
        FROM arrival a LEFT JOIN doc_seen s ON true LEFT JOIN known k ON true LEFT JOIN page_seen ps ON true
    ) AS c`)}${receiptRow(id, sql`${pages}::pg_catalog.text`)},
completed_row AS (
    UPDATE core.document_receipts AS r SET complete = true FROM placed p, decided x
    WHERE NOT x.new_version AND x.completes AND r.project_id = ${projectId} AND r.document_id = p.document_id AND r.version = p.version
    RETURNING r.version
),
page_row AS (
    INSERT INTO core.received_pages AS rp (project_id, document_id, page_number, version)
    SELECT ${projectId}, p.document_id, ${page.pageNumber}::pg_catalog.int4, p.version FROM placed p, decided x WHERE x.same_list
    ON CONFLICT (project_id, document_id, page_number) DO UPDATE SET version = GREATEST(rp.version, EXCLUDED.version)
    RETURNING rp.page_number
)${overtakenRow(sql`${id}::pg_catalog.text`, sql`x.overtaken AND x.known IS NULL`)}`, unread: ['mem_row', 'receipt_row', 'completed_row', 'page_row', 'overtaken_row'] };
}

/** A statement's receipts: a page's, the statement's one document; memories' and items', a set of none or more. */
function receiptPart(db: Executor, head: Head, documents: readonly Received[]): ReceiptPart {
    if (documents.every((d) => kindOf(d) !== 'page')) return setReceiptPart(db, head);
    const [only] = documents;
    if (documents.length !== 1 || only?.page === null || only?.page === undefined) throw new TypeError('a page is received alone, the statement\'s one document');
    return pageReceiptPart(db, head, only, only.page);
}

/**
 * One claim of every identity the writes propose, each once, a whole reading of a name before one in part, in the ids' order, as the commit's
 * FOR SHARE, so that no two statements deadlock: claimed where its write holds and its document overtook it not, one held in part by a whole one
 * alone (registryWrite.ts, promotion); then the guard, GB001 where a proposal is another identity's, or a name a fact keeps of the registry's is
 * no identity of its class there: its type may have moved since its source was written.
 */
function claimPart(projectId: string, holds: SQL, guardFrom: SQL): SQL {
    const claimable = (alias: string) => sql`${holds} AND NOT EXISTS (SELECT 1 FROM arrival a WHERE a.ord = ${sql.raw(alias)}.ord AND a.overtaken)`;
    return sql`,
claimed AS (
    INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment, parts_only, word_keys)
    SELECT DISTINCT ON (p.entity_id) ${projectId}::pg_catalog.text, p.entity_id, p.entity_class, p.entity_type, p.commitment, p.parts_only, p.word_keys FROM proposed p
    WHERE (NOT EXISTS (SELECT 1 FROM seen s WHERE s.entity_id = p.entity_id)
        OR EXISTS (SELECT 1 FROM seen s WHERE s.entity_id = p.entity_id AND s.parts_only AND NOT p.parts_only)) AND ${claimable('p')}
    ORDER BY p.entity_id, p.parts_only, p.ord
    ON CONFLICT (project_id, entity_id) DO UPDATE SET ${promotion}
    RETURNING entity_id, entity_class, entity_type, commitment
),
verdict AS (
    SELECT entity_id, entity_class, entity_type, commitment FROM seen s WHERE NOT EXISTS (SELECT 1 FROM claimed c WHERE c.entity_id = s.entity_id)
    UNION ALL SELECT entity_id, entity_class, entity_type, commitment FROM claimed
),
guard AS (
    SELECT CASE WHEN EXISTS (
        SELECT entity_id, commitment FROM proposed p WHERE (${claimable('p')}) OR EXISTS (SELECT 1 FROM seen s WHERE s.entity_id = p.entity_id)
        EXCEPT SELECT entity_id, commitment FROM verdict
    ) OR EXISTS (
        SELECT entity_id, entity_class FROM kept k WHERE ${claimable('k')}
        EXCEPT SELECT entity_id, entity_class FROM verdict
    ) THEN core.raise_gb('GB001', NULL) ELSE true END AS ok
    FROM ${guardFrom}
)`;
}

/**
 * A turn's own locks, after the mark: the catalog's versions its answer rests on, where any, FOR KEY SHARE NOWAIT (55P03 where a deletion holds one as its candidate), each stamp (versionStamp) its
 * first context's; the Space's deletion counter FOR SHARE NOWAIT, its value read first; its conversation FOR UPDATE, its position, its mark and its generation, which every retirement of an answer
 * of it moves (derivedAnswers.ts, walkOf), its first statement's; `fresh` where all hold, which every write reads. A write that moves nothing a stamp reads, a writer's rows', refuses none.
 */
function turnHeadPart(input: TurnWrite): SQL {
    const { projectId, clusterId, conversationId } = input;
    const stamped = Object.entries(input.stamps);
    const of = (version: string) => version.slice(0, version.lastIndexOf(':'));
    const numberOf = (version: string) => Number(version.slice(version.lastIndexOf(':') + 1));
    const versions = stamped.length === 0 ? { held: sql``, same: sql`` } : {
        held: sql`,
held_versions AS (
    SELECT t.type_id || ':' || t.version::pg_catalog.text || '@' || ${versionStamp('t')} AS held FROM core.record_types t, page_mark
    WHERE t.project_id = ${projectId} AND (t.type_id, t.version) IN (SELECT x.type_id, x.version FROM ROWS FROM (
        pg_catalog.unnest(${sql.param(stamped.map(([v]) => of(v)))}::pg_catalog.text[]), pg_catalog.unnest(${sql.param(stamped.map(([v]) => numberOf(v)))}::pg_catalog.int4[])) AS x(type_id, version))
    ORDER BY t.type_id, t.version FOR KEY SHARE OF t NOWAIT
)`,
        same: sql` AND (SELECT pg_catalog.count(*) FROM held_versions h WHERE h.held = ANY(${sql.param(stamped.map(([v, stamp]) => `${v}@${stamp}`))}::pg_catalog.text[]))
        = ${stamped.length}::pg_catalog.int8`,
    };
    return sql`${versions.held},
held_counter AS (
    SELECT d.counter = ${input.deletionCounter}::pg_catalog.int8${versions.same} AS same
    FROM core.deletion_counters d, page_mark WHERE d.project_id = ${projectId} AND d.cluster_id = ${clusterId} FOR SHARE OF d NOWAIT
),
thread AS (
    SELECT c.last_position, c.agent_text, (${input.generation}::pg_catalog.int8 IS NULL OR c.generation = ${input.generation}::pg_catalog.int8) AS current
    FROM core.conversations c, held_counter, actor
    WHERE c.project_id = ${projectId} AND c.cluster_id = ${clusterId} AND c.conversation_id = ${conversationId}
        AND c.owner_kind = actor.owner_kind AND c.owner_id = actor.owner_id FOR UPDATE OF c
),
fresh AS (
    SELECT true AS ok FROM page_mark, held_counter, thread WHERE page_mark.fresh AND held_counter.same AND thread.current
)`;
}

/** A turn's rows, under `guard`: its namespace, values and pieces, its message and its answer's at the thread's next positions, the thread moved on. */
function turnRowsPart(input: TurnWrite): SQL {
    const { projectId, clusterId, conversationId, turn, answer } = input;
    const { values } = turn;
    const messages = answer === null ? [turn] : [turn, answer];
    const rows = (pick: (m: ThreadMessage) => string) => texts(messages.map(pick));
    const lists = (pick: (m: ThreadMessage) => readonly string[]) => sql`${JSON.stringify(messages.map(pick))}::pg_catalog.jsonb`;
    return sql`,
turn_ns AS (
    INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by)
    SELECT ${projectId}, ${turn.namespace}, 'message', ${clusterId}, ${turn.familyId}, ${turn.maskedBy} FROM guard WHERE guard.ok
    RETURNING ns
),
turn_values AS (
    INSERT INTO core.entity_values (project_id, cluster_id, entity_id, ciphertext)
    SELECT ${projectId}, ${clusterId}, v.id, pg_catalog.decode(v.blob, 'base64') FROM guard,
        ROWS FROM (pg_catalog.unnest(${texts(values.map((v) => v.id))}), pg_catalog.unnest(${texts(values.map((v) => base64Of(v.blob)))})) AS v(id, blob)
    WHERE guard.ok ORDER BY v.id
    ON CONFLICT (project_id, cluster_id, entity_id) DO NOTHING
    RETURNING entity_id
),
turn_pieces AS (
    INSERT INTO core.family_tier3_dictionaries (project_id, ns, piece, piece_count, cluster_id, memory_id, ciphertext)
    SELECT ${projectId}, n.ns, p.ord::pg_catalog.int2, ${turn.dictionary.length}::pg_catalog.int2, ${clusterId}, ${turn.familyId}, pg_catalog.decode(p.blob, 'base64')
    FROM turn_ns n, pg_catalog.unnest(${texts(turn.dictionary.map(base64Of))}) WITH ORDINALITY AS p(blob, ord)
    RETURNING piece
),
message_rows AS (
    INSERT INTO core.conversation_messages (project_id, cluster_id, conversation_id, position, role, family_id, speaker, actor_kind, actor_id, idempotency_key_digest,
        request_fingerprint, shown, text, entries, tags, erasure_keys, piece_keys, mention_lookup, value_subjects, tier3_ns, answer, results, released, source_writes, source_versions,
        source_facts, source_types)
    SELECT ${projectId}, ${clusterId}, ${conversationId}, t.last_position + m.ord::pg_catalog.int4, m.role, m.family_id,
        CASE WHEN m.role = 'turn' THEN ${input.speaker}::pg_catalog.text END, CASE WHEN m.role = 'turn' THEN a.kind END, CASE WHEN m.role = 'turn' THEN a.id END,
        CASE WHEN m.role = 'turn' THEN ${input.keyDigest}::pg_catalog.text END, CASE WHEN m.role = 'turn' THEN ${turn.fingerprint}::pg_catalog.text END,
        CASE WHEN m.role = 'turn' THEN ${JSON.stringify(turn.shown)}::pg_catalog.jsonb END, m.text,
        ARRAY(SELECT pg_catalog.jsonb_array_elements_text(${lists((m) => m.entries)} -> (m.ord::pg_catalog.int4 - 1))),
        ARRAY(SELECT pg_catalog.jsonb_array_elements_text(${lists((m) => m.tags)} -> (m.ord::pg_catalog.int4 - 1))),
        ARRAY(SELECT pg_catalog.jsonb_array_elements_text(${lists((m) => m.erasureKeys)} -> (m.ord::pg_catalog.int4 - 1))),
        ARRAY(SELECT pg_catalog.jsonb_array_elements_text(${lists((m) => m.pieceKeys)} -> (m.ord::pg_catalog.int4 - 1))),
        ${JSON.stringify(messages.map((m) => m.mentionLookup ?? []))}::pg_catalog.jsonb -> (m.ord::pg_catalog.int4 - 1),
        NULLIF(${JSON.stringify(messages.map((m) => m.valueSubjects ?? null))}::pg_catalog.jsonb -> (m.ord::pg_catalog.int4 - 1), 'null'::pg_catalog.jsonb),
        CASE WHEN m.role = 'turn' THEN n.ns END,
        ${withReplacements(sql`CASE WHEN m.role = 'answer' AND t.agent_text AND ${input.markedAnswer !== undefined}::pg_catalog.bool THEN ${JSON.stringify(input.markedAnswer ?? null)}::pg_catalog.jsonb
            ELSE NULLIF(${JSON.stringify(messages.map((m) => m.answer ?? null))}::pg_catalog.jsonb -> (m.ord::pg_catalog.int4 - 1), 'null'::pg_catalog.jsonb) END`, input)},
        CASE WHEN m.results <> '' THEN m.results::pg_catalog.jsonb END, CASE WHEN m.released <> '' THEN pg_catalog.decode(m.released, 'base64') END,
        ARRAY(SELECT pg_catalog.jsonb_array_elements_text(${lists((m) => m.sources?.writes ?? [])} -> (m.ord::pg_catalog.int4 - 1))),
        ARRAY(SELECT pg_catalog.jsonb_array_elements_text(${lists((m) => m.sources?.versions ?? [])} -> (m.ord::pg_catalog.int4 - 1))),
        ARRAY(SELECT pg_catalog.jsonb_array_elements_text(${lists((m) => m.sources?.facts ?? [])} -> (m.ord::pg_catalog.int4 - 1))),
        ARRAY(SELECT pg_catalog.jsonb_array_elements_text(${lists((m) => m.sources?.types ?? [])} -> (m.ord::pg_catalog.int4 - 1)))
    FROM turn_ns n, thread t, actor a,
        ROWS FROM (pg_catalog.unnest(${rows((m) => m.role)}), pg_catalog.unnest(${rows((m) => m.familyId)}), pg_catalog.unnest(${rows((m) => m.text)}),
            pg_catalog.unnest(${rows((m) => (m.results === undefined ? '' : JSON.stringify(m.results)))}), pg_catalog.unnest(${rows((m) => (m.released === undefined ? '' : base64Of(m.released)))}))
            WITH ORDINALITY AS m(role, family_id, text, results, released, ord)
    RETURNING position
),
moved AS (
    UPDATE core.conversations AS c SET last_position = c.last_position + ${messages.length}::pg_catalog.int4, agent_text = c.agent_text OR ${input.agentText}::pg_catalog.bool
    FROM (SELECT count(*) AS written FROM message_rows) AS w
    WHERE w.written = ${messages.length} AND c.project_id = ${projectId} AND c.cluster_id = ${clusterId} AND c.conversation_id = ${conversationId}
    RETURNING c.last_position
)`;
}

/** The whole statement: its text is one template, so that its order is read in one place. */
function statement(db: Executor, writes: Writes): SQL {
    const { head, turn, documents } = writes;
    const { projectId, clusterId } = head;
    const minted = documents.map(() => ({ document: mintDocumentId(), session: mintSessionId() }));
    const parts = receiptPart(db, head, documents);
    const epochs = [...(turn === null ? [] : [turn.epoch]), ...documents.map((d) => d.sealed.epoch)];
    // What its writes hold on: a turn's, its own locks all held (`fresh`), its facts with it; an ingest's, its credential and its mark,
    // the job of a document erased or overtaken written all the same, claiming and keeping nothing.
    const holds = turn === null ? sql`EXISTS (SELECT 1 FROM epoch_ok) AND EXISTS (SELECT 1 FROM actor) AND (SELECT fresh FROM page_mark)` : sql`EXISTS (SELECT 1 FROM fresh)`;
    const guardFrom = turn === null ? sql`page_mark WHERE EXISTS (SELECT 1 FROM actor)` : sql`fresh`;
    const stage = stageColumns(sql.raw('p.document_id'), sql.raw('p.version'), FIRST_STAGE);
    const at = sql`${head.at.toISOString()}::pg_catalog.timestamptz`;
    const ticket = sql`${head.receiptTicket}::pg_catalog.int8`;
    // A fact the thread's mark, as the turn's write holds it under the conversation's lock, keeps its asker's alone: its request asks no publication.
    const request = turn === null ? sql`r.request`
        : sql`CASE WHEN r.unless_marked AND (SELECT t.agent_text FROM thread t) THEN r.request - 'publishToSpace'::pg_catalog.text ELSE r.request END`;
    // `late`, the last expression, once every write has run and holds its locks -- those no part reads run first --: past the time its
    // request had when sent (REQUEST_TIME_LEFT), it refuses the statement whole where it wrote a job, a turn's with its facts, GB012; no
    // time (''), none. After it, its keys' checks lock rows it holds; what may wait is its commit's: the NOTIFY queue, the flush, a standby.
    const unread = [...parts.unread, ...(turn === null ? [] : ['turn_values', 'turn_pieces', 'moved'])];
    const written = sql.join([...unread].reverse().map((cte) => sql`(SELECT count(*) FROM ${sql.raw(cte)})`), sql` + `);
    const late = sql`CASE WHEN ${written} < 0 THEN NULL
        WHEN j.job_id IS NOT NULL AND pg_catalog.clock_timestamp() > pg_catalog.statement_timestamp()
            + NULLIF(${REQUEST_TIME_LEFT}::pg_catalog.text, '')::pg_catalog.int8 * '1 millisecond'::pg_catalog.interval
        THEN core.raise_gb('GB012', NULL) END`;
    // The replacement a job answers: one this statement wrote, as the read of its write found it (replace_decided); one a request asked again
    // holds, its memory read again by its key (ingestJobs.ts, replacedThere).
    const turned = turn === null ? sql`` : sql`EXISTS (SELECT 1 FROM space) AS spaced, (SELECT fresh FROM page_mark) AS fresh, (SELECT same FROM held_counter) AS same,
    EXISTS (SELECT 1 FROM thread) AS threaded, (SELECT current FROM thread) AS current, (SELECT agent_text FROM thread) AS marked, (SELECT pg_catalog.min(position) FROM message_rows) AS position,
    (SELECT count(*) FROM turn_values) + (SELECT count(*) FROM turn_pieces) AS sealed, (SELECT last_position FROM moved) AS moved, `;
    // The project's erasure mark held after the credential, the project and the Space -- page_mark reads epoch_ok -- and before every write
    // it guards -- guard reads page_mark, every write reads guard --: an erasure in flight waited for and the mark it left read, a page masked
    // under an older one claiming nothing and keeping nothing, its job refused at once as its first stage would refuse it, its receipt's
    // columns alone (sealedIngestFacts.ts, erasureMarkHeld); no row held, no page_mark, nothing written (`unmarked`).
    return sql`WITH actor AS (${actorPart(db, head)}),
project_row AS (
    SELECT 1 FROM core.projects WHERE project_id = ${projectId} FOR KEY SHARE
),
space AS (
    SELECT current_epoch FROM core.clusters
    WHERE project_id = ${projectId} AND cluster_id = ${clusterId} AND deleted_at IS NULL AND EXISTS (SELECT 1 FROM project_row) FOR SHARE
),
epoch_ok AS (
    SELECT CASE WHEN NOT current_epoch = ALL (${texts(epochs.map(String))}::pg_catalog.int4[]) THEN core.raise_gb('GB003', current_epoch::pg_catalog.text) ELSE true END AS ok
    FROM space WHERE EXISTS (SELECT 1 FROM actor)
)${receivedPart(documents, minted)}${proposedPart(projectId, turn, documents)},
page_mark AS (
    SELECT ${head.erasureMark}::pg_catalog.int8 = h.mark AS fresh
    FROM (SELECT ${erasureMarkHeld(projectId)}::pg_catalog.int8 AS mark FROM epoch_ok) AS h WHERE h.mark IS NOT NULL
)${turn === null ? sql`` : turnHeadPart(turn)}${askedPart}${parts.arrival}${claimPart(projectId, holds, guardFrom)}${memoryPart(head)}${parts.receipt}${replacedPart(db, head, documents, turn !== null)}${turn === null ? sql`` : turnRowsPart(turn)},
job_row AS (
    INSERT INTO core.ingest_jobs (job_id, project_id, cluster_id, memory_id, actor_kind, actor_id, key_id, owner_kind, owner_id, idempotency_key_digest,
        request_fingerprint, project_incarnation_id, request, type_map, tier3_ns, sealed, version_order, receipt_ticket, state, attempts, available_at,
        waiting_since, finished_at, outcome, kind, document_id, document_version, page_number, erasure_mark, registry_generation, speaker, source, host, replaces_document,
        replaces_version, replaces_because, administered)
    SELECT r.job_id, ${projectId}, ${clusterId}, r.memory_id, actor.kind, actor.id, actor.key_id, actor.owner_kind, actor.owner_id, r.key_digest,
        r.fingerprint, ${head.projectIncarnationId}::pg_catalog.uuid, CASE WHEN o.holds THEN ${request} END,
        CASE WHEN o.holds THEN (SELECT coalesce(pg_catalog.jsonb_object_agg(v.entity_id, v.entity_type), '{}'::pg_catalog.jsonb) FROM verdict v
            WHERE v.entity_id IN (SELECT q.entity_id FROM proposed q WHERE q.ord = r.ord UNION ALL SELECT k.entity_id FROM kept k WHERE k.ord = r.ord)) END,
        CASE WHEN o.holds THEN r.ns END, CASE WHEN o.holds THEN r.sealed END,
        p.version_order, CASE WHEN p.document_id IS NOT NULL THEN ${ticket} END,
        CASE WHEN o.over THEN 'succeeded' WHEN o.erased THEN 'refused' ELSE 'held' END, 0, ${at},
        CASE WHEN r.follows THEN pg_catalog.statement_timestamp() END, CASE WHEN NOT o.holds THEN ${at} END,
        CASE WHEN o.over THEN ${JSON.stringify(OVERTAKEN_OUTCOME)}::pg_catalog.jsonb WHEN o.erased THEN ${JSON.stringify(STAGE_ENDS.erased)}::pg_catalog.jsonb END,
        'page', p.document_id, CASE WHEN o.over THEN 0 ELSE p.version END, CASE WHEN p.document_id IS NOT NULL THEN r.page_number END,
        CASE WHEN p.document_id IS NOT NULL THEN ${head.erasureMark}::pg_catalog.int8 END,
        CASE WHEN p.document_id IS NOT NULL THEN ${head.registryGeneration}::pg_catalog.int8 END,
        r.speaker, r.source, r.host, CASE WHEN o.holds AND rb.bound THEN rb.document_id END, CASE WHEN o.holds AND rb.bound THEN rb.version END, r.replaces_because,
        ${head.administered === true && head.actor.kind === 'subject'}::pg_catalog.bool
    FROM received r CROSS JOIN actor CROSS JOIN epoch_ok CROSS JOIN guard LEFT JOIN placed p ON p.ord = r.ord JOIN replace_decided rb ON rb.ord = r.ord
        CROSS JOIN LATERAL (SELECT p.document_id IS NOT NULL AND coalesce((SELECT w.overtaken FROM arrival w WHERE w.ord = r.ord), false) AS over) AS a
        CROSS JOIN LATERAL (SELECT p.document_id IS NOT NULL AND NOT a.over AND NOT (SELECT fresh FROM page_mark) AS erased) AS e
        CROSS JOIN LATERAL (SELECT a.over, e.erased, NOT a.over AND NOT e.erased AS holds) AS o
    WHERE guard.ok AND epoch_ok.ok
    ORDER BY r.ord
    ON CONFLICT (actor_kind, actor_id, idempotency_key_digest) DO UPDATE SET idempotency_key_digest = EXCLUDED.idempotency_key_digest
    RETURNING job_id, request_fingerprint, state, document_id, document_version, idempotency_key_digest, replaces_document, replaces_because
),
stage_row AS (
    INSERT INTO core.ingest_jobs (job_id, project_id, cluster_id, memory_id, actor_kind, actor_id, key_id, owner_kind, owner_id, idempotency_key_digest,
        request_fingerprint, project_incarnation_id, state, attempts, available_at, kind, document_id, document_version, stage, receipt_ticket)
    SELECT ${stage.jobId}, ${projectId}, ${clusterId}, ${stage.memoryId}, actor.kind, actor.id, actor.key_id, actor.owner_kind, actor.owner_id, ${stage.operation},
        ${stage.operation}, ${head.projectIncarnationId}::pg_catalog.uuid, 'queued', 0, ${at},
        'stage', p.document_id, p.version, ${FIRST_STAGE}::pg_catalog.int4, ${ticket}
    FROM actor, placed p WHERE p.completes
    ON CONFLICT (actor_kind, actor_id, idempotency_key_digest) DO NOTHING
    RETURNING job_id
),
ns_row AS (
    INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, job_id, masked_by)
    SELECT ${projectId}, r.ns, 'family', ${clusterId}, r.memory_id, j.job_id, r.masked_by FROM job_row j JOIN received r ON r.job_id = j.job_id WHERE j.state = 'held'
    RETURNING ns
)
SELECT ${turned} j.job_id AS "jobId", r.memory_id AS "memoryId", j.request_fingerprint AS "requestFingerprint", ${publicJobState(sql.raw('j.state'))} AS state,
    j.document_id AS "documentId", j.document_version AS "documentVersion", ${replacementOf(sql.raw('j'), documents.some((d) => d.replaces !== undefined && d.replaces !== null) ? sql`(j.job_id = r.job_id OR ${replacedThere(sql.raw('j'), projectId)})` : null)} AS replacement,
    CASE WHEN j.request_fingerprint <> r.fingerprint THEN core.raise_gb('GB007', j.job_id)
        WHEN j.job_id = r.job_id AND d.refused THEN core.raise_gb('GB008', NULL) END AS refused,
    CASE WHEN EXISTS (SELECT 1 FROM job_row q WHERE q.state = 'queued') OR EXISTS (SELECT 1 FROM stage_row) THEN pg_catalog.pg_notify(${INGEST_JOBS_CHANNEL}, '') END AS woken,
    (SELECT count(*) FROM ns_row) AS reserved,
    (SELECT count(*) FROM actor) AS actors,
    EXISTS (SELECT 1 FROM space) AND NOT EXISTS (SELECT 1 FROM page_mark) AS unmarked,
    ${late} AS late
FROM (SELECT 1) AS one LEFT JOIN (received r LEFT JOIN job_row j ON j.idempotency_key_digest = r.key_digest LEFT JOIN mem_decided d ON d.ord = r.ord) ON true
ORDER BY r.ord`;
}

/**
 * The most times the statement runs for one request: once, and again for each GB006, another receipt of the same document -- a page, an
 * item's write, a memory's -- or a write under the same memory id, admitted while this one was being decided. Past it the request is
 * answered as a failure that may clear, 40001, which the route answers 503 retryable.
 */
export const MAX_ENQUEUE_ATTEMPTS = 3;

/** What a statement refused by its error: each writes nothing, the statement taken back whole. */
type StatementRefusal =
    | { readonly ok: false; readonly refusal: 'entity_collision' | 'memory_id_taken' | 'document_deleted' | 'tier3_namespace_taken' | 'no_space' | ReplacementRefusal }
    | { readonly ok: false; readonly refusal: 'operation_taken' } | { readonly ok: false; readonly refusal: 'message_taken' }
    | { readonly ok: false; readonly refusal: 'stale_epoch'; readonly currentEpoch: number }
    | { readonly ok: false; readonly refusal: 'version_open'; readonly openVersion: string }
    | { readonly ok: false; readonly refusal: 'writing_mismatch'; readonly member: WritingMember }
    | { readonly ok: false; readonly refusal: 'idempotency_key_reused'; readonly jobId: string };

/**
 * A statement's error as a refusal: an identity's collision, an epoch moved, an open version, a page declaring otherwise, an operation's key
 * or a memory id another request holds, a document's fence, a memory replaced that may not be, a namespace taken, the Space gone, another
 * turn of the thread's operation or under its id committed first; none for any other error.
 */
function refusalOf(error: unknown): StatementRefusal | null {
    const failure = postgresError(error);
    const hint = () => [...errorChain(error)].map((e) => (e as { hint?: unknown }).hint).find((h) => typeof h === 'string');
    if (failure?.code === 'GB001') return { ok: false, refusal: 'entity_collision' };
    if (failure?.code === 'GB003') return { ok: false, refusal: 'stale_epoch', currentEpoch: Number(hint()) };
    if (failure?.code === 'GB005') return { ok: false, refusal: 'version_open', openVersion: String(hint()) };
    const member = failure?.code === 'GB015' ? WRITING_MEMBERS.find((m) => m === hint()) : undefined;
    if (member !== undefined) return { ok: false, refusal: 'writing_mismatch', member };
    if (failure?.code === 'GB007') return { ok: false, refusal: 'idempotency_key_reused', jobId: String(hint()) };
    if (failure?.code === 'GB008') return { ok: false, refusal: 'memory_id_taken' };
    if (failure?.code === 'GB016') return { ok: false, refusal: 'document_deleted' };
    if (failure?.code === 'GB017') return { ok: false, refusal: 'replaces_not_a_memory' };
    if (failure?.code === 'GB018') return { ok: false, refusal: 'replaces_itself' };
    if (failure?.code === 'GB019') return { ok: false, refusal: 'replaces_version_moved' };
    if (failure?.code === '23505' && failure.constraint === 'tier3_namespaces_pk') return { ok: false, refusal: 'tier3_namespace_taken' };
    if (failure?.code === '23505' && failure.constraint === 'conversation_messages_operation_uq') return { ok: false, refusal: 'operation_taken' };
    if (failure?.code === '23505' && failure.constraint === 'conversation_messages_family_uq') return { ok: false, refusal: 'message_taken' };
    if (failure?.code === '23503' && (failure.constraint === 'ingest_jobs_cluster_fk' || failure.constraint === 'documents_cluster_fk')) return { ok: false, refusal: 'no_space' };
    return null;
}

/**
 * A statement run, again where a document's receipts or a memory id moved under its decision (GB006), past MAX_ENQUEUE_ATTEMPTS a failure
 * that may clear, 40001: its rows, or its refusal. Rejects with MaskedEnqueueFailure for any other error.
 */
async function executed(db: Executor, writes: Writes): Promise<{ readonly rows: ReadonlyArray<Record<string, unknown>> } | StatementRefusal> {
    for (let attempt = 1; ; attempt++) {
        try {
            return { rows: await db.execute(statement(db, writes)) as unknown as ReadonlyArray<Record<string, unknown>> };
        } catch (error) {
            const failure = postgresError(error);
            if (failure?.code === 'GB006') {
                if (attempt < MAX_ENQUEUE_ATTEMPTS) continue;
                throw new MaskedEnqueueFailure('40001');
            }
            // Past its request's time, nothing written: answered as its request's end is, the time its own.
            if (failure?.code === PAST_ITS_TIME) throw new MaskedEnqueueFailure('57014', 'late');
            // A copy of the private fact another turn's gesture wrote first: a failure that clears, asked again its first statement finds the copy.
            if (failure?.code === '23505' && failure.constraint === 'memory_ids_published_from_uq') throw new MaskedEnqueueFailure('40001');
            const refusal = refusalOf(error);
            if (refusal !== null) return refusal;
            throw new MaskedEnqueueFailure(failure?.code ?? null, endedOf(error));
        }
    }
}

/** What a statement's jobs name, held to their forms: the mark and the generation read before the masking, the receipt's ticket taken before it. */
function heldTo(head: Head): void {
    if (!Number.isSafeInteger(head.erasureMark) || head.erasureMark < 0) throw new TypeError('the erasure mark a page names is a whole number from 0, read before it was masked');
    if (!Number.isSafeInteger(head.registryGeneration) || head.registryGeneration < 0) throw new TypeError('the generation a page names is a whole number from 0, read before it was masked');
    if (head.receiptTicket === null || !Number.isSafeInteger(head.receiptTicket) || head.receiptTicket < 1) {
        throw new TypeError('the receipt\'s ticket a write names is a whole number from 1, taken before it was masked');
    }
}

/**
 * Claims, reserves, compares, receives and enqueues in one statement, run again when the document's receipts or the memory id's moved under
 * its decision (GB006). Rejects with MaskedEnqueueFailure for anything but the refusals the statement can come to.
 */
export async function enqueueMaskedIngest(db: Executor, input: MaskedEnqueue): Promise<MaskedEnqueued> {
    heldTo(input);
    const ran = await executed(db, { head: input, turn: null, documents: [input] });
    if (!('rows' in ran)) {
        // A thread's refusals, which a statement that writes no turn never comes to.
        if (ran.refusal === 'operation_taken' || ran.refusal === 'message_taken') throw new MaskedEnqueueFailure('23505');
        return ran;
    }
    const [row] = ran.rows;
    if (row === undefined || row.jobId === null) {
        // No job: the credential that stopped holding, or, with one that holds, the Space.
        if (Number(row?.actors) === 0) {
            return { ok: false, refusal: input.actor.kind === 'api_key' ? 'no_live_key' : input.actor.logoutOrder !== undefined ? 'begun_before_kill' : 'no_live_session' };
        }
        // The Space read, and no row of the project's mark to hold: a broken database, nothing written.
        if (row?.unmarked === true) throw new ErasureMarkMissing();
        return { ok: false, refusal: 'no_space' };
    }
    const jobId = row.jobId as string;
    const documentId = typeof row.documentId === 'string' ? row.documentId : null;
    return { ok: true, named: Object.freeze({
        jobId, requestFingerprint: row.requestFingerprint as string, enqueued: jobId === input.jobId, state: row.state as PublicJobState,
        documentId, version: documentId === null ? null : Number(row.documentVersion),
        ...(row.replacement === null ? {} : { replacement: row.replacement as 'bound' | 'unbound' }),
    }) };
}

/**
 * A thread's write of one message, as a turn's statement writes it (writeTurn): its text, its vocabulary's entries, its handles; for a
 * turn, its write's namespace, sealed dictionary, identities and their sealed values; for an answer, its member, the results its handles
 * name with what each computation read, and, released, its answer sealed (gbc/1, kind 7), base64url.
 */
export type ThreadMessage = {
    readonly role: 'turn' | 'answer';
    readonly familyId: string;
    readonly text: string;
    readonly entries: readonly string[];
    readonly tags: readonly string[];
    readonly erasureKeys: readonly string[];
    readonly pieceKeys: readonly string[];
    readonly answer?: Readonly<Record<string, unknown>>;
    readonly results?: readonly KeptResult[];
    readonly released?: string;
    /** A turn's: the lookup pairs of the persons it names, each its key, its person's tag and its component, as a passage keeps them. */
    readonly mentionLookup?: ReadonlyArray<{ readonly key: string; readonly anchor: string; readonly component: 'first' | 'surname' }>;
    /** A turn's: who each value its write marked a person's belongs to, as a page's passage holds it (ingest/document/subjects.ts, writtenAttribution). */
    readonly valueSubjects?: Readonly<Record<string, unknown>> | null;
    /**
     * An answer's sources: the namespaces of the writes its completions were shown, the documents' versions its reads saw of what they were shown, then
     * those its replies alone showed words of or counted a line of (turnRoute.ts, answerMessage), the facts its thread listed them, and the catalog's versions it rests on.
     */
    readonly sources?: { readonly writes: readonly string[]; readonly versions: readonly string[]; readonly facts: readonly string[]; readonly types: readonly string[] };
};

/** A turn's write: its thread's rows, the turn's write's sealed material, and what its first statement read that this one holds and compares. */
export type TurnWrite = {
    readonly projectId: string;
    readonly clusterId: string;
    readonly conversationId: string;
    readonly actor: MaskedActor;
    readonly keyDigest: string;
    readonly speaker: Speaker;
    /** The epoch every ciphertext of the turn's write is under, which the Space's must still be. */
    readonly epoch: number;
    /** The project's erasure mark and the Space's deletion counter as the first statement read them, before the masking. */
    readonly erasureMark: number;
    readonly deletionCounter: number;
    /**
     * The stamp of each version of the catalog its answer rests on (TYPE_VERSION), its row's as the first context read it: a deletion of any
     * Space withdraws a version or rewrites it, which no counter of this Space moves.
     */
    readonly stamps: Readonly<Record<string, string>>;
    /**
     * Its thread's generation as its first statement read it, where its answer read the thread: a retirement of an answer of the thread moved it since
     * (derivedAnswers.ts, walkOf), nothing is written. None for a turn of rows, which reads no thread.
     */
    readonly generation: number | null;
    readonly turn: ThreadMessage & {
        readonly namespace: string; readonly maskedBy: string; readonly dictionary: readonly string[]; readonly values: ReadonlyArray<{ readonly id: string; readonly blob: string }>;
        readonly identities: readonly ProposedIdentity[];
        /** F of what the turn asked, and the rows its reply shows: what the turn asked again under its key is compared by and reads again. */
        readonly fingerprint: string; readonly shown: readonly ShownRow[];
    };
    /** Its answer, none for a turn that asked for rows. */
    readonly answer: ThreadMessage | null;
    /**
     * Its answer's member and memory where the thread's mark, as this write holds it, keeps a fact of it private that the mark its first
     * statement read published: the row the write keeps then. None where the mark decides none.
     */
    readonly markedAnswer?: Readonly<Record<string, unknown>>;
    /** Whether the turn showed its model an agent's text: its conversation's flag set, every fact remembered after it its asker's alone. */
    readonly agentText: boolean;
    /** Each fact its answer remembered, and the copy its asker's gesture publishes, as the ingest receives a memory: none, one or more. */
    readonly facts: readonly Received[];
    /** Who the turn reads as, its read rule's: what a memory a fact replaces is read under. */
    readonly reader?: MemoryReader;
    /** The Spaces its reader's request gate admitted, its first statement's: where a memory a fact replaces is read. */
    readonly replacedIn?: readonly string[];
    /** Whether its writer held the project's mandate on the facts its first statement read (administersProject): what its facts' jobs keep. */
    readonly administered?: boolean;
    /** What their jobs name: the project's incarnation, the registry's generation, the receipt's ticket its first statement took, the arrival. */
    readonly projectIncarnationId: string; readonly registryGeneration: number; readonly receiptTicket: number | null; readonly at: Date;
};

/** What the turn's write came to: its turn's place, or why nothing was written -- a refusal only a document comes to, its fact's. */
export type TurnWritten =
    | { readonly ok: true; readonly position: number; readonly marked: boolean; readonly replacements: Readonly<Record<string, 'bound' | 'unbound'>> }
    | {
        readonly ok: false;
        readonly refusal: 'no_live_key' | 'no_live_session' | 'no_space' | 'no_conversation' | 'mark_moved' | 'deletion_meanwhile' | 'entity_collision' | 'operation_taken'
            | 'message_taken' | 'tier3_namespace_taken';
    }
    | { readonly ok: false; readonly refusal: 'stale_epoch'; readonly currentEpoch: number }
    | { readonly ok: false; readonly refusal: 'fact_refused'; readonly fact: 'memory_id_taken' | 'document_deleted' | 'version_open' | 'writing_mismatch' | 'idempotency_key_reused' | ReplacementRefusal };

/**
 * A turn's write, ONE statement (statement): its rows and its answer's, each fact and a copy published as the ingest receives a memory,
 * their readers decided on the thread's mark the write holds; nothing moved since its first statement -- the mark, the deletion counter,
 * the epoch, the thread's owner -- nor since its first context -- the versions its answer rests on --, else nothing is written.
 */
export async function writeTurn(db: Executor, input: TurnWrite): Promise<TurnWritten> {
    if (input.facts.length > 0) heldTo(input);
    const ran = await executed(db, { head: input, turn: input, documents: input.facts });
    if (!('rows' in ran)) {
        switch (ran.refusal) {
            case 'entity_collision': case 'operation_taken': case 'message_taken': case 'no_space': case 'tier3_namespace_taken': return { ok: false, refusal: ran.refusal };
            case 'stale_epoch': return ran;
            default: return { ok: false, refusal: 'fact_refused', fact: ran.refusal };
        }
    }
    const [row] = ran.rows;
    if (row === undefined || Number(row.actors) === 0) return { ok: false, refusal: input.actor.kind === 'api_key' ? 'no_live_key' : 'no_live_session' };
    if (row.spaced !== true) return { ok: false, refusal: 'no_space' };
    if (row.fresh === null) throw new ErasureMarkMissing();
    if (row.fresh !== true) return { ok: false, refusal: 'mark_moved' };
    if (row.same !== true) return { ok: false, refusal: 'deletion_meanwhile' };
    if (row.threaded !== true) return { ok: false, refusal: 'no_conversation' };
    if (row.current !== true) return { ok: false, refusal: 'deletion_meanwhile' };
    if (row.position === null || row.moved === null) return { ok: false, refusal: 'operation_taken' };
    // Each fact that names a memory it replaces, by its id, as its job holds it: whether it was bound.
    const replacements = Object.fromEntries(ran.rows.filter((r) => r.replacement === 'bound' || r.replacement === 'unbound').map((r) => [String(r.memoryId), r.replacement as 'bound' | 'unbound']));
    return { ok: true, position: Number(row.position), marked: row.marked === true, replacements };
}

/** A blob of the masker's answer, base64url, in the base64 Postgres decodes. */
const base64Of = (blob: string): string => Buffer.from(blob, 'base64url').toString('base64');
