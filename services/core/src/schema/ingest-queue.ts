// ingest-queue — part of the schema, which is the source.
// Edit the tables here, then run ./tools/emit-ddl: services/core/db/ddl.sql is their
// rendering, and gate 15 refuses a DDL that is not. The ingest's queue is durable in
// Postgres, with no other store.

import { bigint, boolean, check, foreignKey, index, integer, jsonb, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { actorKindIn, holds, notBlank, type ActorKind } from './columns.ts';
import { core } from './schemas.ts';
import { DOCUMENT_SOURCES, DOCUMENT_SPEAKERS, REPLACEMENT_REASONS, clusters, ownerChecks } from './core-hierarchy.ts';
import { KEY_ID } from './identity-access.ts';

/**
 * The most attempts a job is given: three.
 * The worker gives no more, and ingest_jobs_attempts_chk refuses a fourth claim whoever writes it.
 */
export const INGEST_JOB_ATTEMPTS = 3;

/**
 * The states a job is in while it is not finished: waiting for a worker, or held by one under a lease; or, a page of a document's
 * version, held at its receipt for its version's stages, which no worker claims (the ingest by document): the public job answers it
 * queued, no state of the surface's added (services/core/src/repositories/ingestJobs.ts, publicJobState).
 */
export const INGEST_JOB_PENDING_STATES = ['queued', 'running', 'held'] as const;

/**
 * The states a finished job is in: its rows written (a stage's; a page's, by its version's first stage); refused, by a refusal that lasts; failed, its attempts spent or
 * by a failure that lasts; abandoned, its project gone, or another incarnation, when it started.
 */
export const INGEST_JOB_FINISHED_STATES = ['succeeded', 'refused', 'failed', 'abandoned'] as const;

export const INGEST_JOB_STATES = [...INGEST_JOB_PENDING_STATES, ...INGEST_JOB_FINISHED_STATES] as const;

export type IngestJobState = typeof INGEST_JOB_STATES[number];

/**
 * What a job is: a page, a client's write; or a stage of a document's version, 1 its passages, 2 its brief, 3 its records
 * (core.documents).
 */
export const INGEST_JOB_KINDS = ['page', 'stage'] as const;

export type IngestJobKind = typeof INGEST_JOB_KINDS[number];

/**
 * Who enqueues a job: a subject, through a session; or an API key, through its lineage, the first key of its chain of
 * rotations and adoptions, so that a key's heir reads the jobs of the keys before it and finds the job an operation of
 * theirs named.
 */
export const INGEST_JOB_ACTOR_KINDS = ['subject', 'api_key'] as const satisfies readonly ActorKind[];

/** What a job put back waits on at the model provider: its quota or budget, spent; or its taking the project's calls (packages/surface/src/schemas/jobs.ts, JOB_WAITS). */
export const INGEST_JOB_WAITS = ['provider_quota', 'provider_admission'] as const;

export type IngestJobWaitsOn = typeof INGEST_JOB_WAITS[number];

/** A list of states, or of kinds, as a CHECK names it. */
const states = (list: readonly string[]): string => `(${list.map((state) => `'${state}'`).join(',')})`;

/**
 * The ingest's queue: one job an admitted ingestion, kept until the retention's sweep, its content dropped once it finishes
 * (services/core/src/repositories/ingestJobs.ts): a page, held until its version's stages take it, or a stage of a version, which carries
 * none (INGEST_JOB_KINDS).
 */
export const ingestJobs = core.table("ingest_jobs", {
    jobId: holds('id', text("job_id")).notNull().primaryKey(), // PK. 'job_' and 32 lowercase hex from a CSPRNG, minted at the admission: the jobId the 202 hands the client, which names no subject.
    projectId: holds('id', text("project_id")).notNull(), // Half of the composite FK to clusters: the project the job writes into.
    clusterId: holds('id', text("cluster_id")).notNull(), // Half of the composite FK to clusters: the Space the job writes into, the one Space a write names.
    memoryId: holds('id', text("memory_id")).notNull(), // A page's: the client's memory id of its write, which its dictionary's associated data names. A stage's: its version's own, of the core's reserved form (services/core/src/ingest/contract.ts, stageJobOf).
    actorKind: holds('closed', text("actor_kind")).notNull(), // Who enqueued the job: 'subject', a session's, or 'api_key', a key's (INGEST_JOB_ACTOR_KINDS). With actor_id, the actor its operation is unique for and its state is shown to.
    actorId: holds('person', text("actor_id")).notNull(), // The subject the admission's session vouched for, as the session stores it; or the lineage of the key that enqueued the job, never the key's own id, so that its heir finds the job. No FK, as authentication_sessions has none.
    keyId: holds('id', text("key_id")), // The key that enqueued the job, exactly for a key's: the commit reads it FOR SHARE, last, and writes nothing when it no longer holds. No FK: a key is kept when it is revoked, and a job that names one no row holds is refused at its commit.
    ownerKind: holds('closed', text("owner_kind")).notNull(), // The namespace the write's rows are written in, its kind: 'subject' for a session's job, 'app' or 'app_end_user' for a key's (memories.owner_kind).
    ownerId: holds('person', text("owner_id")).notNull(), // The namespace's id: the subject, the key's app, or the app and the end user the request named, as the admission's first statement composed them from her row.
    idempotencyKeyDigest: holds('digest', text("idempotency_key_digest")).notNull(), // The SHA-256 of the client's Idempotency-Key, in lowercase hex, never the key: with the actor, the operation the request named (ingest_jobs_operation_uq), so that the same request asked again names this job (services/core/src/http/ingestOperation.ts).
    requestFingerprint: holds('digest', text("request_fingerprint")).notNull(), // The masker's F, an HMAC-SHA256 under its K_idem of what shapes the job, in lowercase hex; under an API key, the SHA-256 of F and the namespace the key writes in (fingerprintUnder): whether a request naming the operation again is the same request. Kept past the content, and without K_idem it tells nothing of it.
    projectIncarnationId: uuid("project_incarnation_id").notNull(), // The project's incarnation the admission read the facts under: a job whose project is another incarnation by the time it starts, or commits, writes nothing.
    request: holds('written', jsonb("request")), // The body the admission parsed, as it came, read again by the contract when the job starts; masked content, as a memory row holds it. Dropped when the job finishes.
    typeMap: holds('person', jsonb("type_map")), // A page's: the winning type of every identity the request proposed, the claim's verdict, by id: what the first stage reads the masked text with before it cuts it, and the registry compares at its commit. Dropped when the page is ended.
    tier3Ns: holds('id', text("tier3_ns")), // A page's: the namespace the job's statement reserved for this write, which the passages its version's first stage cuts of it name. While the page is held.
    sealed: holds('sealed', jsonb("sealed")), // What the masker sealed for the commit, ciphertext the core cannot open: the dictionary's pieces and each identity's canonical, in base64url, the epoch they are under, the count of values redacted. Dropped when the job finishes.
    versionOrder: integer("version_order"), // A page of a document, the route's statement gave it: the number of the version it was received into (document_version), 0 when it names another list than its version was received with, which it is no page of, or when its document overtook it. Null for a stage, and for a job no route ordered. With receipt_ticket, what a version's first stage reads to tell a page's newest write, 0 marking a page no version takes (services/core/src/ingest/document/stageOne.ts, compose).
    receiptTicket: bigint("receipt_ticket", { mode: 'number' }), // A page of a document: the ticket its request took in its door's first statement, before its masking (core.receipt_tickets): of two writes of one page, the one received later is the newer. A first stage: the ticket of the page whose admission completed its version, enqueued with it at its arrival, which the stage copies onto the document (documents.version_ticket), never none. Null for a later stage, and for a page of no document.
    state: holds('closed', text("state")).$type<IngestJobState>().notNull(), // queued | running | held | succeeded | refused | failed | abandoned (INGEST_JOB_STATES).
    attempts: integer("attempts").notNull().default(0), // The attempts claimed, each counted when a worker takes the job: a lease that expires counts the attempt it ended.
    deferrals: integer("deferrals").notNull().default(0), // The times the job was put back for a model call or the masker refusing for a while, its attempt not counted: a count for the records and, less a busy masker's, for the doubling of a deferral's wait when its answer said none (services/core/src/worker/ingestWorker.ts, pauseMs). No bound of its own: the horizon bounds a job's waits, from waiting_since.
    busyDeferrals: integer("busy_deferrals").notNull().default(0), // Of those, the times a busy masker refused it: what a busy masker's pause doubles on, as a quota's or a budget's doubles on the rest, so that one service's deferrals never lengthen the other's wait (services/core/src/worker/ingestWorker.ts, pauseMs).
    availableAt: timestamp("available_at", { withTimezone: true, mode: 'date' }).notNull(), // When a worker may take it: its arrival, or its arrival again after a failure that may clear and the pause before the next attempt. On the writer's clock, which a test owns.
    waitingSince: timestamp("waiting_since", { withTimezone: true, mode: 'date' }), // When the job was first put back to wait, a retry or a deferral, on the server's clock: stamped by that statement, moved by none after it, null until then. The horizon of its waits counts from it, on the same clock, in the statement that puts the job back again (services/core/src/repositories/ingestJobs.ts, retryIngestJob and deferIngestJob).
    waitingOn: holds('closed', text("waiting_on")), // What the job waits on at the model provider (INGEST_JOB_WAITS), written by the deferral that puts it back and cleared by the claim: what its state's read says of a job queued, and of a page held for the stage that waits. Null for any other wait.
    leaseId: uuid("lease_id"), // The lease the claim that holds the job minted, with the claim: what the worker's every later write of the job names, so that a worker whose lease was taken over writes nothing. Non-null iff running.
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true, mode: 'date' }), // When the lease ends: past it the job is taken back, its attempt counted. Non-null iff running.
    enqueuedAt: timestamp("enqueued_at", { withTimezone: true, mode: 'date' }).notNull().default(sql`now()`), // The job's arrival, on the server's clock at the start of the transaction that inserts it: the queue's order among the jobs available at one instant, whatever the clocks of the processes that enqueued them.
    finishedAt: timestamp("finished_at", { withTimezone: true, mode: 'date' }), // When it finished: what the retention's sweep reads. Non-null iff finished.
    outcome: holds('count', jsonb("outcome")), // What it came to, as an object: a code, a refusal's fields, the rows written and the dates they left out; never content or a model's text. Non-null iff finished.
    // What the ingest by document asks of a job: a page or a stage of a document's version. The route writes every page it admits
    // as a page of a version of its document (services/core/src/repositories/maskedIngest.ts); a page of no document, the kind's default,
    // is a job no route wrote.
    kind: holds('closed', text("kind")).$type<IngestJobKind>().notNull().default("page"), // 'page', the client's write, or 'stage', a stage of a document's version (INGEST_JOB_KINDS).
    documentId: holds('id', text("document_id")), // The document a stage is of, the core's id (core.documents); of a page, the document whose version the page is of, named with the version or not at all.
    documentVersion: integer("document_version"), // That document's version, from 1: the stage's, or the page's.
    stage: integer("stage"), // A stage's: 1 the version's passages, 2 its brief, 3 its records, as core.documents counts them. A page names none.
    erasureMark: bigint("erasure_mark", { mode: 'number' }), // A page's: the project's erasure mark (core.erasure_marks) the route read before the page was masked. A stage holds none: it reads the mark itself before it masks, and names it in its transition (core.documents.erasure_mark).
    registryGeneration: bigint("registry_generation", { mode: 'number' }), // A page's: the registry's generation the route read with the vetoes the page was masked with, so that its first stage refuses a page a veto published since names an identity of (stageOne.ts, compose). A stage holds none; a page of none is held masked before every veto.
    pageNumber: integer("page_number"), // A page's of a document: its page, as its provenance names it, 1 for a memory's write or an item's. A stage names none.
    speaker: holds('closed', text("speaker")), // A page's: who the write says spoke, as its door held it to the credential (DOCUMENT_SPEAKERS), held at its admission to its version's declaration (core.document_receipts), under which alone a first stage takes it (stageOne.ts, compose); a stage names none.
    source: holds('closed', text("source")), // A page's: what the write is (DOCUMENT_SOURCES), read with the speaker; a stage names none.
    host: holds('digest', text("host")), // A page's: the MCP host that wrote it for its person, the HMAC-SHA256 of its OAuth client's id under its project's key, as the edge's ticket carried it; null for any other door.
    replacesDocument: holds('id', text("replaces_document")), // A memory's write that replaces another, bound: that memory by the core's id, as the write's second statement read it under the writer's read rule where the write holds (services/core/src/repositories/maskedIngest.ts), which its version's first stage copies onto the document (core.documents.replaces_document). Kept past the page's end, so that the same request asked again answers that it was bound, until that memory's deletion clears it, its version and its request's (repositories/storeErasure.ts, bindingsTaken).
    replacesVersion: integer("replaces_version"), // The version of it that statement read visible, from 1: with replaces_document or neither.
    replacesBecause: holds('closed', text("replaces_because")), // Why a write names a memory it replaces: 'changed' or 'wrong' (REPLACEMENT_REASONS), kept whether the statement bound it or not, and past the deletion of the memory it bound, so that the same request asked again, whose sealed payload the core reads not, answers as the first time, or unbound once that memory is gone; with every replaces_document.
    administered: boolean("administered").notNull().default(false), // A page's: whether its writer held the project's mandate when the write's first statement read its facts -- a subject, the project's owner or an administrator by a live grant (packages/kernel-authorization, administersProject) --, never a key; its version's first stage reads it (core.documents.administered). A stage's: false.
}, (t) => [
    foreignKey({
        name: "ingest_jobs_cluster_fk",
        columns: [t.projectId, t.clusterId],
        foreignColumns: [clusters.projectId, clusters.clusterId],
    }).onDelete('cascade'), // A Space's deletion, and its project's, takes the Space's jobs and the content they hold with it.
    index("ingest_jobs_family_idx").on(t.projectId, t.clusterId, t.memoryId, t.enqueuedAt), // Leads the FK: a Space's deletion finds its jobs by it, and a write's jobs, its family's, are found by its memory id. A stage is ordered by its transition's guard, never by the claim.
    index("ingest_jobs_queued_idx").on(t.availableAt, t.enqueuedAt, t.jobId).where(sql`state = 'queued'`), // The claim: the jobs a worker may take, the earliest first.
    index("ingest_jobs_turn_idx").on(t.projectId, t.availableAt, t.enqueuedAt, t.jobId).where(sql`state = 'queued' AND kind = 'stage'`), // The claim's turn: the projects holding queued stages, a probe each, and each one's earliest due.
    index("ingest_jobs_first_turn_idx").on(t.projectId, t.availableAt, t.enqueuedAt, t.jobId).where(sql`state = 'queued' AND kind = 'stage' AND stage = 1`), // The same of first stages alone, which a worker claims while later stages hold every place the masker declared: no later stage due read.
    index("ingest_jobs_first_queued_idx").on(t.availableAt, t.enqueuedAt, t.jobId).where(sql`state = 'queued' AND kind = 'stage' AND stage = 1`), // That claim's fill and its count of the jobs passed over, the earliest first stages first, past a backlog of later stages unread.
    index("ingest_jobs_running_idx").on(t.leaseExpiresAt).where(sql`state = 'running'`), // The leases past their end, taken back, and the next one to end.
    index("ingest_jobs_finished_idx").on(t.finishedAt).where(sql`finished_at IS NOT NULL`), // The retention's sweep, the oldest finished first.
    uniqueIndex("ingest_jobs_operation_uq").on(t.actorKind, t.actorId, t.idempotencyKeyDigest), // One job an operation: a key its actor presents again names the job it named the first time, for as long as the row is kept, the request's fingerprint compared (services/core/src/repositories/ingestJobs.ts, enqueueIngestJob). A key's actor is its lineage, so its heir's asking again finds it too.
    index("ingest_jobs_held_idx").on(t.projectId, t.documentId, t.availableAt).where(sql`state = 'held'`), // The pages held for their versions, by document and arrival: the horizon's find of the documents quiet past it, and an erasure's of the held pages naming her.
    index("ingest_jobs_document_idx").on(t.projectId, t.documentId, t.documentVersion).where(sql`document_id IS NOT NULL`), // A version's jobs, its pages' and its stages': a document's jobs alone enter it, a job of no document holding no document_id.
    index("ingest_jobs_requests_idx").on(t.projectId, t.jobId).where(sql`request IS NOT NULL`), // The jobs that still keep their request, a page's not done, by their id: a purge's read of the keys of the project's texts, in lots (repositories/storeErasure.ts, KEY_SOURCES).
    index("ingest_jobs_writer_idx").on(t.projectId, t.ownerKind, t.ownerId), // A writer's jobs, whatever their state or kind: what is left of her (repositories/writerRows.ts, writerLeft), read before each part of her account's erasure and of an end user's deletion, and the part that takes them: no other index leads by the writer.
    index("ingest_jobs_replaces_idx").on(t.projectId, t.replacesDocument).where(sql`replaces_document IS NOT NULL`), // The jobs that bound a memory as the one their write replaces, by that memory, whatever their state: what its deletion clears, and the documents of the held ones it locks with it (repositories/storeErasure.ts, heldWithBinders).
    check("ingest_jobs_job_id_format_chk", sql`job_id ~ '^job_[a-f0-9]{32}$'`), // The id the admission mints: 16 bytes of a CSPRNG in lowercase hex.
    check("ingest_jobs_memory_id_format_chk", sql`memory_id ~ '^[a-f0-9]{32}$'`), // The contract's memory id (services/core/src/ingest/contract.ts, MEMORY_ID).
    check("ingest_jobs_actor_kind_chk", actorKindIn('actor_kind', INGEST_JOB_ACTOR_KINDS)), // INGEST_JOB_ACTOR_KINDS, written from it.
    check("ingest_jobs_actor_chk", sql`(actor_kind = 'api_key') = (key_id IS NOT NULL) AND (actor_kind <> 'subject' OR (${notBlank('actor_id')} AND owner_kind = 'subject' AND owner_id = actor_id)) AND (actor_kind <> 'api_key' OR (owner_kind IN ('app','app_end_user') AND ${sql.raw(`actor_id ~ '^${KEY_ID}$' AND key_id ~ '^${KEY_ID}$'`)}))`), // A subject's job is the subject's, not blank by trim()'s class, in its own namespace; a key's names the key and its lineage, of a key's id's format, and writes in its app's namespace, never a subject's.
    ...ownerChecks('ingest_jobs'), // The namespace's kind among the kernel's, and its id of its kind's format, as memories holds them.
    check("ingest_jobs_idempotency_key_digest_chk", sql`idempotency_key_digest ~ '^[a-f0-9]{64}$'`), // A SHA-256, in lowercase hex: never the key itself.
    check("ingest_jobs_request_fingerprint_chk", sql`request_fingerprint ~ '^[a-f0-9]{64}$'`), // An HMAC-SHA256, in lowercase hex.
    check("ingest_jobs_state_chk", sql.raw(`state IN ${states(INGEST_JOB_STATES)}`)), // INGEST_JOB_STATES, written from it.
    check("ingest_jobs_attempts_chk", sql.raw(`attempts BETWEEN 0 AND ${INGEST_JOB_ATTEMPTS} AND (state IN ('queued','held') OR attempts >= 1 OR (kind = 'page' AND document_id IS NOT NULL)) AND (state <> 'held' OR attempts = 0)`)), // INGEST_JOB_ATTEMPTS at most, written from it; a job that ran or finished was claimed once at least -- but a page of a document, held and never claimed, which its version's first stage ends --, and a held page never.
    check("ingest_jobs_deferrals_chk", sql`deferrals >= 0 AND busy_deferrals BETWEEN 0 AND deferrals`), // Counts, never negative, a busy masker's among all, and no bound: a job's waits are bounded by a time, its horizon, not by their number.
    check("ingest_jobs_waiting_on_chk", sql.raw(`waiting_on IS NULL OR waiting_on IN ${states(INGEST_JOB_WAITS)}`)), // INGEST_JOB_WAITS, written from it.
    check("ingest_jobs_lease_chk", sql`(state = 'running') = (lease_id IS NOT NULL) AND (lease_id IS NULL) = (lease_expires_at IS NULL)`), // A lease while held, and only then.
    check("ingest_jobs_request_chk", sql.raw(`(kind <> 'page' OR (state IN ${states(INGEST_JOB_PENDING_STATES)}) = (request IS NOT NULL)) AND (request IS NULL OR pg_catalog.jsonb_typeof(request) = 'object')`)), // A page's content while the job waits or runs, and only then; a stage carries none (ingest_jobs_stage_chk).
    check("ingest_jobs_sealed_chk", sql.raw(`(kind <> 'page' OR (state IN ${states(INGEST_JOB_PENDING_STATES)}) = (type_map IS NOT NULL)) AND (type_map IS NULL) = (sealed IS NULL) AND (sealed IS NULL) = (tier3_ns IS NULL) AND (tier3_ns IS NULL OR tier3_ns ~ '^[0-9a-f]{16}$') AND (type_map IS NULL OR (pg_catalog.jsonb_typeof(type_map) = 'object' AND pg_catalog.jsonb_typeof(sealed) = 'object'))`)), // The registry's part of a page while it waits or runs, and only then: dropped with its content. A stage carries none (ingest_jobs_stage_chk), and its seal and namespace go with the map.
    check("ingest_jobs_kind_chk", sql.raw(`kind IN ${states(INGEST_JOB_KINDS)}`)), // INGEST_JOB_KINDS, written from it.
    check("ingest_jobs_stage_chk", sql`(kind <> 'stage' OR (document_id IS NOT NULL AND document_version IS NOT NULL AND stage IS NOT NULL AND erasure_mark IS NULL AND page_number IS NULL AND request IS NULL AND type_map IS NULL AND state <> 'held')) AND (kind <> 'page' OR ((document_id IS NULL) = (document_version IS NULL) AND (document_id IS NULL) = (page_number IS NULL) AND (document_id IS NULL) = (erasure_mark IS NULL) AND stage IS NULL)) AND (document_id IS NULL OR document_id ~ '^doc_[a-f0-9]{32}$') AND (document_version IS NULL OR document_version >= 1 OR (kind = 'page' AND document_version = 0 AND version_order = 0 AND state = 'succeeded')) AND (stage IS NULL OR stage BETWEEN 1 AND 3) AND (erasure_mark IS NULL OR erasure_mark >= 0) AND (page_number IS NULL OR page_number >= 1)`), // A stage names its document, its version and its stage, holds no mark and no page, never carries a request or the registry's part, in any state, and is never held: it reads its document's rows, not a request's. A page names its document, its version, its page and the mark read before it was masked, all four or none, and no stage. The core's id of a document, a version from 1 -- 0 for a page its document overtook, ended at its admission --, a stage of the three, a mark from 0, a page from 1.
    check("ingest_jobs_version_order_chk", sql`version_order IS NULL OR version_order >= 0`), // A version's order, 0 for another list or a page overtaken.
    check("ingest_jobs_writing_chk", sql.raw(`(speaker IS NULL OR speaker IN ${states(DOCUMENT_SPEAKERS)}) AND (source IS NULL OR source IN ${states(DOCUMENT_SOURCES)})
        AND (host IS NULL OR host ~ '^[a-f0-9]{64}$') AND (kind <> 'stage' OR (speaker IS NULL AND source IS NULL AND host IS NULL))`)), // DOCUMENT_SPEAKERS and DOCUMENT_SOURCES, written from them, a host an HMAC-SHA256; a page's alone.
    check("ingest_jobs_replaces_chk", sql.raw(`(replaces_document IS NULL) = (replaces_version IS NULL) AND (replaces_document IS NULL OR replaces_because IS NOT NULL) AND (replaces_because IS NULL OR (kind = 'page' AND replaces_because IN ${states(REPLACEMENT_REASONS)})) AND (replaces_document IS NULL OR (replaces_document ~ '^doc_[a-f0-9]{32}$' AND replaces_document IS DISTINCT FROM document_id AND replaces_version >= 1))`)), // A replacement asked by a page, why among REPLACEMENT_REASONS, written from it; bound, with its why, of another document's id and a version from 1, both or neither.
    check("ingest_jobs_administered_chk", sql`NOT administered OR (kind = 'page' AND owner_kind = 'subject')`), // A mandate a page's alone, in a subject's namespace: a key writes in an app's, and never holds one.
    check("ingest_jobs_registry_generation_chk", sql`(kind <> 'stage' OR registry_generation IS NULL) AND (registry_generation IS NULL OR registry_generation >= 0)`), // A page's generation from 0; a stage's none.
    check("ingest_jobs_receipt_ticket_chk", sql`(kind <> 'page' OR (document_id IS NULL) = (receipt_ticket IS NULL)) AND (kind <> 'stage' OR (stage = 1) = (receipt_ticket IS NOT NULL)) AND (receipt_ticket IS NULL OR receipt_ticket >= 1)`), // A page of a document has its ticket, one of none none; a first stage its completing page's, always, a later stage none; a ticket from 1.
    check("ingest_jobs_finished_chk", sql.raw(`(state IN ${states(INGEST_JOB_FINISHED_STATES)}) = (finished_at IS NOT NULL) AND (finished_at IS NULL) = (outcome IS NULL) AND (outcome IS NULL OR pg_catalog.jsonb_typeof(outcome) = 'object')`)), // An outcome once finished, and only then. Its instant is the worker's clock, its arrival the server's: no order between them is held.
]);
