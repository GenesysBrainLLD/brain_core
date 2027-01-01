// The ingest's queue on Postgres (core.ingest_jobs): a job enqueued with its wake-up, claimed by a worker under a lease that ends, and
// finished under that lease alone; what an attempt came to, and whether it runs again, is the worker's (ingestWorker.ts). A job and its
// channel's notification are one statement, so a worker woken at the commit finds the job; a key's job is inserted from the key's row,
// holding at the instant (apiKeys.ts, liveApiKey); its operation is found ON CONFLICT DO UPDATE, since under READ COMMITTED a DO NOTHING
// and a read miss a row another request committed after the snapshot, which DO UPDATE locks and returns. The claim takes a stage's jobs,
// FOR UPDATE SKIP LOCKED, never a held page, which its version's stages end (documentStages.ts); a lease is never renewed, and one past
// its end is taken back, its attempt counted. AND ONLY UNDER THE FENCE: a success is written in its stage's transaction, after the write
// gate, under the lease and the project's live incarnation (succeedInTransaction, fencedJob); any other end under the lease, or by the
// recovery, never a success. The time is the caller's, but a job's arrival and its waits' horizon are the server's clock, one for all
// processes; a failure is the driver's error, which the worker reduces to its code. ingestJobs.test.ts holds the queue.

import { and, asc, eq, exists, gt, inArray, isNotNull, isNull, lt, lte, notInArray, or, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { QueryBuilder } from 'drizzle-orm/pg-core';
import type { Executor, Transaction } from '../../../../packages/db/src/index.ts';
import type { Namespace, NamespaceKind } from '../../../../packages/kernel-authorization/src/index.ts';
import { AbandonedOutcome, FailedOutcome, RefusedOutcome, SucceededOutcome, type FinishedJob, type JobOutcome } from '../../../../packages/surface/src/index.ts';
import type { z } from '../../../../packages/surface/src/zod.ts';
import type { ApiKey, ApiKeyProof } from '../keys/apiKeys.ts';
import { INGEST_JOB_ATTEMPTS, INGEST_JOB_PENDING_STATES, documents, enclaveWraps, entityIdentity, ingestJobs, projects, clusters, type IngestJobState } from '../schema/index.ts';
import type { Session, SessionProof, SessionRefusal } from '../session/ports.ts';
import { administersLiveProject, apiKeyOf, keyRefused, presentedApiKey, type ApiKeyRefusal } from './apiKeys.ts';
import { liveSession, underAnotherKey } from './authenticationSessions.ts';
import { jsonbAsStored } from './jsonbAsStored.ts';
import { anyOf } from './listParameter.ts';
import { errorChain, postgresError } from './postgresError.ts';

/** The channel a job's enqueueing notifies, and every worker listens on. */
export const INGEST_JOBS_CHANNEL = 'core_ingest_jobs';

/** A job's state as the surface answers it (packages/surface, JOB_STATES): every state of the queue's but a held page's. */
export type PublicJobState = Exclude<IngestJobState, 'held'>;

/**
 * A job's state as every reader of the surface answers it, in the statement that reads the job (the job's route, the edge's job read,
 * sealedIngestFacts.ts's carriedParts, the enqueue's answer): a page held for its version's stages is queued to whoever reads it, so
 * that the surface gains no state; every other state as it is. The one copy of the rule.
 */
export const publicJobState = (state: SQLWrapper): SQL<PublicJobState> => sql<PublicJobState>`CASE WHEN ${state} = 'held' THEN 'queued' ELSE ${state} END`;

/**
 * Of the jobs under the alias `h`, a page of a version open on its document that waits there for the version's others: held for its first stage, or refused as it was admitted
 * or by an erasure, whose sender goes on with the others, its row there for a finished job's day. With none, a week has ended what was held for the version, and it is over:
 * completed by the pages left, it would be read without the first ones (maskedIngest.ts, pageReceiptPart; documentStages.ts, endHeldOf). The one copy of the rule.
 */
export const waitsForOthers = (h: string, projectId: string, documentId: SQLWrapper, version: SQLWrapper): SQL => {
    const of = (column: string) => sql.raw(`${h}.${column}`);
    return sql`${of('project_id')} = ${projectId}::pg_catalog.text AND ${of('document_id')} = ${documentId} AND ${of('document_version')} = ${version}
        AND ${of('kind')} = 'page' AND ${of('state')} IN ('held', 'refused')`;
};

/** A builder of statements with no client of its own: what replacedThere reads, in whatever statement holds it. */
const STATEMENT = new QueryBuilder();

/**
 * Whether the memory a job's row, under the alias `j`, of the project `projectId`, bound is there, read by its key: a write that names one answered by it
 * (replacementOf), one deleted since the write, whose deletion's settling the write may have escaped (storeErasure.ts, bindingsSettled), answered unbound.
 */
export function replacedThere(j: SQL, projectId: string | SQLWrapper | null): SQL<boolean> {
    const there = STATEMENT.select({ there: sql`1` }).from(documents).where(and(eq(documents.projectId, projectId as string), sql`${documents.documentId} = ${j}.replaces_document`));
    return sql<boolean>`EXISTS ${there}`;
}

/**
 * What a write's job answers of the memory it names as replaced, as its row under the alias `j` keeps it: bound where it bound one and, of a request that
 * names one, where that one is there (`there`, replacedThere); unbound where it bound none or it is gone; none where it names none -- the same words the
 * first time and asked again, a memory none holds and one its writer may not read alike. The one copy.
 */
export const replacementOf = (j: SQL, there: SQL<boolean> | null): SQL<'bound' | 'unbound' | null> =>
    sql<'bound' | 'unbound' | null>`CASE WHEN ${j}.replaces_document IS NULL THEN CASE WHEN ${j}.replaces_because IS NOT NULL THEN 'unbound' END
    WHEN ${there ?? sql`true`} THEN 'bound' ELSE 'unbound' END`;

/**
 * What enqueueing came to: the job the operation names, the request's fingerprint it holds, whether this statement wrote it, and its
 * state now, as the surface answers it -- queued for a page held at its receipt, refused for one masked before an erasure, whatever it
 * has come to for one the operation named already.
 */
export type EnqueuedIngestJob = {
    readonly jobId: string; readonly requestFingerprint: string; readonly enqueued: boolean; readonly state: PublicJobState;
    /** The job's document, the core's id, and its version, 0 where a newer version overtook it; null for a job of no document. */
    readonly documentId: string | null; readonly version: number | null;
    /** Of a write that names a memory it replaces: whether the core bound it, in the same words for a memory none holds and one its writer may not read. */
    readonly replacement?: 'bound' | 'unbound';
};

/** A job's lease: the job, and the claim that holds it. Every write of a running job names one. */
export type IngestJobLease = { readonly jobId: string; readonly leaseId: string };

/** The project a claimed job writes into, as the claim read it: its incarnation, null when no live project has its id. */
export type ProjectNow = { readonly incarnationId: string } | null;

/**
 * A stage's job a worker claimed, of the ingest by document: the version of a document it is a stage of, and the stage; who
 * enqueued the version and the namespace it writes in, as a page's job holds them; its lease, and its project now. It carries no
 * request: a stage reads its source from the stores (services/core/src/repositories/documentStages.ts).
 */
export type ClaimedStageJob = IngestJobLease & {
    readonly kind: 'stage';
    readonly projectId: string;
    readonly clusterId: string;
    readonly memoryId: string;
    readonly actorKind: 'subject' | 'api_key';
    readonly actorId: string;
    readonly keyId: string | null;
    readonly owner: Namespace;
    readonly projectIncarnationId: string;
    readonly documentId: string;
    readonly version: number;
    readonly stage: 1 | 2 | 3;
    readonly attempt: number;
    readonly deferrals: number;
    /** Of its deferrals, a busy masker's: what that masker's pause doubles on, the others' on the rest. */
    readonly busyDeferrals: number;
    readonly leaseExpiresAt: Date;
    readonly enqueuedAt: Date;
    /** A first stage's: the receipt ticket of the page whose admission completed its version, enqueued with it; null where none is held. */
    readonly receiptTicket: number | null;
    readonly project: ProjectNow;
    /** Whether the job's Space was live when the claim read it: one marked deleted since its write is none, its stage run no more. */
    readonly spaceLive: boolean;
};

/** The states a job finishes in. */
export type FinishedState = Exclude<IngestJobState, typeof INGEST_JOB_PENDING_STATES[number]>;

/**
 * What a finished job came to, as its row keeps it: the surface's JobOutcome (packages/surface/src/schemas/jobs.ts), one
 * branch a finished state -- the rows written and the dates their rows left out, a refusal's reason and fields, a
 * failure's name and code, an abandonment's reason --, never content. The job's route answers it as it is.
 */
export type IngestJobOutcome = z.infer<typeof JobOutcome>;

/** A job finished: its state and its outcome, the outcome of the state's own branch. */
export type IngestJobFinish = FinishedJob;

/**
 * The schema of each finished state's outcome, the surface's (packages/surface/src/schemas/jobs.ts): what the job's route
 * answers of the row, so what the row may hold.
 */
const OUTCOME_OF_STATE = { succeeded: SucceededOutcome, refused: RefusedOutcome, failed: FailedOutcome, abandoned: AbandonedOutcome } as const;

/** A finished job's outcome that its state's schema refuses: a defect of the writer, which writes nothing then. */
export class UndeclaredJobOutcome extends Error {
    readonly state: FinishedState;
    constructor(state: FinishedState, where: readonly string[]) {
        super(`a ${state} outcome its schema refuses, at ${where.join(', ')}: nothing is written`);
        this.name = 'UndeclaredJobOutcome';
        this.state = state;
    }
}

/**
 * The outcome `finish` holds, if its state's schema takes it, or UndeclaredJobOutcome: every outcome the worker writes is
 * held to the surface's schema before it is written, whatever its type let through -- an object that is not a literal
 * where it is passed is not refused a member its type does not name. The schema's issues by where, never their values.
 */
function declaredOutcome(state: FinishedState, outcome: unknown): IngestJobOutcome {
    const parsed = OUTCOME_OF_STATE[state].safeParse(outcome);
    if (!parsed.success) throw new UndeclaredJobOutcome(state, parsed.error.issues.map((issue) => `/${issue.path.map(String).join('/')}`));
    return outcome as IngestJobOutcome;
}

/**
 * The queue's channel notified, as a column of a statement: one notification, whatever the statement wrote. It carries nothing: the
 * channel is the database's, and any session may listen on it.
 */
const notify = sql`pg_catalog.pg_notify(${INGEST_JOBS_CHANNEL}, '')`;

/**
 * What a claim came to: the jobs it took, and how many it passed over -- jobs available at its instant that another
 * transaction held, or that one committed since the claim's snapshot, so that it did not take them. Read when the claim
 * took fewer jobs than it could: a claim that took its whole batch is made again anyway. And where its next turn starts.
 */
export type IngestClaim = {
    readonly jobs: readonly ClaimedStageJob[];
    readonly passedOver: number;
    /** The project its turn's walk last claimed for, or the walk's last where it claimed none, '' for none: the next claim's walk starts after it. */
    readonly after: string;
};

/** The projects a claim's turn walks at most, a probe each: 16, or 4 a place where the claim has more than four. */
export const CLAIM_WALK_LEAST = 16;
export const CLAIM_WALK_PER_PLACE = 4;

/**
 * The claim's turn, a common table expression of its statement that its choice and its pointer both read, so that it is walked once: the projects holding
 * queued stage jobs after `after`, then from the first up to it, `most` at most, each found by one probe of ingest_jobs_turn_idx, in that order, its `place`;
 * with `firstStages`, those holding queued first stages, by ingest_jobs_first_turn_idx.
 */
function turnOf(db: Executor, after: string, most: number, firstStages: boolean) {
    const queued = sql`j.state = 'queued' AND j.kind = 'stage'${firstStages ? sql` AND j.stage = 1` : sql``}`;
    const walked = sql`(SELECT pg_catalog.count(*) FROM after_it)`;
    return db.$with('turn', { projectId: sql<string>`project_id`, place: sql<number>`place` }).as(sql`WITH RECURSIVE after_it(project_id, n) AS (
        (SELECT j.project_id, 1 FROM core.ingest_jobs j WHERE ${queued} AND j.project_id > ${after} ORDER BY j.project_id LIMIT 1)
        UNION ALL
        SELECT p.project_id, a.n + 1 FROM after_it a CROSS JOIN LATERAL (SELECT j.project_id FROM core.ingest_jobs j WHERE ${queued} AND j.project_id > a.project_id
            ORDER BY j.project_id LIMIT 1) p WHERE a.n < ${most}
    ), from_start(project_id, n) AS (
        (SELECT j.project_id, 1 FROM core.ingest_jobs j WHERE ${queued} AND j.project_id <= ${after} AND ${walked} < ${most} ORDER BY j.project_id LIMIT 1)
        UNION ALL
        SELECT p.project_id, s.n + 1 FROM from_start s CROSS JOIN LATERAL (SELECT j.project_id FROM core.ingest_jobs j WHERE ${queued} AND j.project_id > s.project_id
            AND j.project_id <= ${after} ORDER BY j.project_id LIMIT 1) p WHERE s.n + ${walked} < ${most}
    )
    SELECT project_id, n AS place FROM after_it UNION ALL SELECT project_id, n + ${walked} FROM from_start`);
}

type Turn = ReturnType<typeof turnOf>;

/**
 * Where the next turn starts, a column of the claim's: the walk's last project the turn locked a job of, `next`'s; where
 * it locked none, the walk's last, so that projects of jobs not yet due are passed; '' where it walked none. The fill never moves it.
 */
function pointerOf(next: { readonly jobId: SQLWrapper } & SQLWrapper, turn: Turn): SQL<string> {
    return sql<string>`COALESCE((SELECT w.project_id FROM ${turn} w ORDER BY EXISTS (SELECT 1 FROM ${next} n
        JOIN core.ingest_jobs t ON t.job_id = n.job_id WHERE t.project_id = w.project_id) DESC, w.place DESC LIMIT 1), '')`;
}

/**
 * Claims up to `limit` stage jobs due at `at`, leased to `leaseExpiresAt`, attempts counted -- none another worker holds, nor a page's --, with their projects'
 * incarnations: the turn's first, each project walked after `after` its first before any one's second, then the earliest; counting
 * those passed over, so that a worker that took fewer looks again. With `firstStages`, first stages alone: what a worker claims past the masker's places.
 */
export async function claimIngestJobsCounting(db: Executor, at: Date, limit: number, leaseExpiresAt: Date, after = '', firstStages = false): Promise<IngestClaim> {
    if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError(`a claim takes one job at least: ${limit}`);
    const most = Math.max(CLAIM_WALK_LEAST, CLAIM_WALK_PER_PLACE * limit);
    const due = sql`${at.toISOString()}::pg_catalog.timestamptz`;
    // First stages alone, each read by an index of queued first stages (ingest_jobs_first_turn_idx, ingest_jobs_first_queued_idx), never past the later ones due.
    const stages = firstStages ? [eq(ingestJobs.stage, 1)] : [];
    // The turn's choice, read with no lock: each walked project's due jobs, `limit` at most, by one probe of its index; ranked so that every
    // project's first comes before any project's second, the walk's order between them.
    const turn = turnOf(db, after, most, firstStages);
    const choice = sql`SELECT c.job_id FROM ${turn} w CROSS JOIN LATERAL (SELECT j.job_id, pg_catalog.row_number() OVER (ORDER BY j.available_at, j.enqueued_at, j.job_id) AS nth
            FROM core.ingest_jobs j WHERE j.project_id = w.project_id AND j.state = 'queued' AND j.kind = 'stage' AND j.available_at <= ${due}${firstStages ? sql` AND j.stage = 1` : sql``}
            ORDER BY j.available_at, j.enqueued_at, j.job_id LIMIT ${limit}) c
        ORDER BY c.nth, w.place LIMIT ${limit}`;
    // The lock names no table: the statement that takes it reads the queue alone, and Postgres refuses a relation named
    // with its schema in FOR UPDATE OF, as Drizzle writes one. The project is read in what the claim returns.
    const next = db.$with('next').as(db.select({ jobId: ingestJobs.jobId }).from(ingestJobs)
        .where(and(sql`${ingestJobs.jobId} = ANY (ARRAY(${choice}))`, eq(ingestJobs.state, 'queued'), eq(ingestJobs.kind, 'stage'), lte(ingestJobs.availableAt, at)))
        .for('update', { skipLocked: true }));
    // The places the turn left -- its walk short of due jobs, or its choice held by another --, filled earliest first, past what it locked.
    const filled = db.$with('filled').as(db.select({ jobId: ingestJobs.jobId }).from(ingestJobs)
        .where(and(eq(ingestJobs.state, 'queued'), eq(ingestJobs.kind, 'stage'), lte(ingestJobs.availableAt, at),
            sql`NOT EXISTS (SELECT 1 FROM ${next} WHERE ${next.jobId} = ${ingestJobs.jobId})`, ...stages))
        .orderBy(asc(ingestJobs.availableAt), asc(ingestJobs.enqueuedAt), asc(ingestJobs.jobId))
        .limit(sql`${limit} - (SELECT pg_catalog.count(*) FROM ${next})` as unknown as number)
        .for('update', { skipLocked: true }));
    const picked = db.$with('picked').as(db.select({ jobId: next.jobId }).from(next).unionAll(db.select({ jobId: filled.jobId }).from(filled)));
    const liveProject = and(eq(projects.projectId, ingestJobs.projectId), isNull(projects.deletedAt));
    const claimed = db.$with('claimed').as(db.update(ingestJobs).set({
        state: 'running',
        attempts: sql`${ingestJobs.attempts} + 1`,
        leaseId: sql`pg_catalog.gen_random_uuid()`,
        leaseExpiresAt,
    // The jobs picked read by the key too, an array: their count no plan estimates, the fill's limit being computed, so that the update reads
    // them alone, never the queue whole.
    }).from(picked)
        .where(and(eq(ingestJobs.jobId, picked.jobId), sql`${ingestJobs.jobId} = ANY (ARRAY(SELECT ${picked.jobId} FROM ${picked}))`, eq(ingestJobs.state, 'queued')))
        .returning({
            jobId: ingestJobs.jobId,
            leaseId: ingestJobs.leaseId,
            projectId: ingestJobs.projectId,
            clusterId: ingestJobs.clusterId,
            memoryId: ingestJobs.memoryId,
            actorKind: ingestJobs.actorKind,
            actorId: ingestJobs.actorId,
            keyId: ingestJobs.keyId,
            ownerKind: ingestJobs.ownerKind,
            ownerId: ingestJobs.ownerId,
            projectIncarnationId: ingestJobs.projectIncarnationId,
            documentId: ingestJobs.documentId,
            documentVersion: ingestJobs.documentVersion,
            stage: ingestJobs.stage,
            attempt: ingestJobs.attempts,
            deferrals: ingestJobs.deferrals,
            busyDeferrals: ingestJobs.busyDeferrals,
            leaseExpiresAt: ingestJobs.leaseExpiresAt,
            enqueuedAt: ingestJobs.enqueuedAt,
            receiptTicket: ingestJobs.receiptTicket,
            projectIncarnationNow: sql<string | null>`(${db.select({ incarnationId: projects.incarnationId }).from(projects).where(liveProject)})`
                .as('project_incarnation_now'),
            spaceLiveNow: sql<boolean>`EXISTS (SELECT 1 FROM core.clusters c WHERE c.project_id = ${ingestJobs.projectId}
                AND c.cluster_id = ${ingestJobs.clusterId} AND c.deleted_at IS NULL)`.as('space_live_now'),
        }));
    // What the claim passed over: the jobs `next`'s rule makes available, written again in the chain that reads them, as the statement's
    // one snapshot holds them, less the ones it locked, which still read as queued here and are left out by their ids. A claim that took
    // fewer than `limit` read every row the rule let through: what is left is what another transaction held -- an operation asked again,
    // another worker's claim -- or changed since the snapshot. Counted to `limit` at most, on the rows the claim read already.
    const passed = db.$with('passed').as(db.select({ passedOver: sql<number>`count(*)::int`.as('passed_over'), after: pointerOf(next, turn).as('after') })
        .from(db.select({ jobId: ingestJobs.jobId }).from(ingestJobs)
            .where(and(eq(ingestJobs.state, 'queued'), eq(ingestJobs.kind, 'stage'), lte(ingestJobs.availableAt, at),
                sql`NOT EXISTS (SELECT 1 FROM ${picked} WHERE ${picked.jobId} = ${ingestJobs.jobId})`, ...stages))
            .limit(limit)
            .as('held')));
    // One row at least, whatever the claim took: the count's and the next turn's start, with the jobs claimed beside it, each on a row of its own.
    const rows = await db.with(turn, next, filled, picked, claimed, passed).select({
        passedOver: passed.passedOver,
        after: passed.after,
        jobId: claimed.jobId,
        leaseId: claimed.leaseId,
        projectId: claimed.projectId,
        clusterId: claimed.clusterId,
        memoryId: claimed.memoryId,
        actorKind: claimed.actorKind,
        actorId: claimed.actorId,
        keyId: claimed.keyId,
        ownerKind: claimed.ownerKind,
        ownerId: claimed.ownerId,
        projectIncarnationId: claimed.projectIncarnationId,
        documentId: claimed.documentId,
        documentVersion: claimed.documentVersion,
        stage: claimed.stage,
        attempt: claimed.attempt,
        deferrals: claimed.deferrals,
        busyDeferrals: claimed.busyDeferrals,
        leaseExpiresAt: claimed.leaseExpiresAt,
        enqueuedAt: claimed.enqueuedAt,
        receiptTicket: claimed.receiptTicket,
        projectIncarnationNow: claimed.projectIncarnationNow,
        spaceLiveNow: claimed.spaceLiveNow,
    }).from(passed).leftJoin(claimed, sql`true`);
    const jobs = rows.filter((r) => r.jobId !== null).map((r): ClaimedStageJob => Object.freeze({
        kind: 'stage',
        jobId: r.jobId!,
        leaseId: r.leaseId!,
        projectId: r.projectId!,
        clusterId: r.clusterId!,
        memoryId: r.memoryId!,
        actorKind: r.actorKind! as ClaimedStageJob['actorKind'],
        actorId: r.actorId!,
        keyId: r.keyId,
        owner: Object.freeze({ kind: r.ownerKind! as NamespaceKind, id: r.ownerId! }),
        projectIncarnationId: r.projectIncarnationId!,
        documentId: r.documentId!,
        version: r.documentVersion!,
        stage: r.stage! as 1 | 2 | 3,
        attempt: r.attempt!,
        deferrals: r.deferrals!,
        busyDeferrals: r.busyDeferrals!,
        leaseExpiresAt: r.leaseExpiresAt!,
        enqueuedAt: r.enqueuedAt!,
        receiptTicket: r.receiptTicket,
        project: r.projectIncarnationNow === null ? null : Object.freeze({ incarnationId: r.projectIncarnationNow }),
        spaceLive: r.spaceLiveNow === true,
    }));
    return Object.freeze({ jobs: Object.freeze(jobs), passedOver: rows[0]?.passedOver ?? 0, after: rows[0]?.after ?? '' });
}

/** The job's row while its lease holds it. */
function heldBy(lease: IngestJobLease) {
    return and(eq(ingestJobs.jobId, lease.jobId), eq(ingestJobs.leaseId, lease.leaseId), eq(ingestJobs.state, 'running'));
}

/** A job finished in any state but a success: what `finishIngestJob` writes. */
export type IngestJobFinishUnhonoured = Exclude<IngestJobFinish, { readonly state: 'succeeded' }>;

/**
 * A success handed to a writer that may not write it -- `finishIngestJob`, which writes none: a job's success is its stage's
 * transaction's, its key held there --: a defect of the caller, and nothing is written.
 */
export class SuccessOutsideTheFence extends Error {
    constructor() {
        super('a job succeeds through its own fence alone, succeedInTransaction: nothing is written');
        this.name = 'SuccessOutsideTheFence';
    }
}

/**
 * Finishes a job its lease holds, at `at`, refused, failed or abandoned: its state, its outcome, its content dropped; false once the
 * lease no longer holds it. Never a success, whatever a caller's type let through, since a success passes a stage's commit's checks
 * (succeedInTransaction): SuccessOutsideTheFence, and UndeclaredJobOutcome for an outcome its state's schema refuses, nothing sent.
 */
export async function finishIngestJob(db: Executor, lease: IngestJobLease, finish: IngestJobFinishUnhonoured, at: Date): Promise<boolean> {
    if ((finish as IngestJobFinish).state === 'succeeded') throw new SuccessOutsideTheFence();
    const outcome = declaredOutcome(finish.state, finish.outcome);
    const finished = db.$with('finished').as(db.update(ingestJobs).set({
        state: finish.state, outcome, finishedAt: at, request: null, typeMap: null, tier3Ns: null, sealed: null, leaseId: null, leaseExpiresAt: null,
    }).where(heldBy(lease)).returning({ jobId: ingestJobs.jobId }));
    const rows = await db.with(finished).select({ jobId: finished.jobId }).from(finished);
    return rows.length === 1;
}

/** Why the job's success was not written in the commit's transaction: its lease is another's, or its project another incarnation. */
export class IngestJobFenced extends Error {
    constructor() {
        super('the job is no longer held by this lease, or its project is no longer the incarnation it was admitted under');
        this.name = 'IngestJobFenced';
    }
}

/**
 * The fence's condition on the job's row a statement writes: its project is the live incarnation the job was admitted under, its row
 * held FOR SHARE until the transaction ends and read in its last version, so that a deletion or a replacement committed during the wait
 * is seen, and one after it waits for the job's end (succeedInTransaction).
 */
function admittedProjectLive(db: Executor) {
    return exists(db.select({ one: sql`1` }).from(projects).where(and(eq(projects.projectId, ingestJobs.projectId),
        eq(projects.incarnationId, ingestJobs.projectIncarnationId), isNull(projects.deletedAt))).for('share'));
}

/**
 * The fence read with no write of the job's, in the transaction `tx` of a stage that ends its pages with no transition
 * (documentStages.ts, finishStagePages): whether the lease still holds the job, its row locked FOR UPDATE so that the recovery waits, and
 * its project the live incarnation, held FOR SHARE as a commit's fence holds it: what a page's success is written under. One statement.
 */
export async function fencedJob(tx: Transaction, lease: IngestJobLease): Promise<{ readonly held: boolean; readonly live: boolean }> {
    const rows = await tx.select({ live: sql<boolean>`${admittedProjectLive(tx)}` }).from(ingestJobs).where(heldBy(lease)).for('update');
    return { held: rows.length === 1, live: rows[0]?.live === true };
}

/**
 * The job's success, written in its stage's transaction `tx`, while its lease holds it and its project is the live incarnation it was
 * admitted under, which the stage holds FOR SHARE until the commit. Throws IngestJobFenced otherwise, so that the stage written in the
 * transaction rolls back with it, and UndeclaredJobOutcome, before any statement, for an outcome the success's schema refuses.
 */
export async function succeedInTransaction(tx: Transaction, lease: IngestJobLease, outcome: z.infer<typeof SucceededOutcome>, at: Date): Promise<void> {
    const finished = tx.$with('finished').as(tx.update(ingestJobs).set({
        state: 'succeeded', outcome: declaredOutcome('succeeded', outcome), finishedAt: at, request: null, typeMap: null, tier3Ns: null, sealed: null, leaseId: null, leaseExpiresAt: null,
    }).where(and(heldBy(lease), admittedProjectLive(tx))).returning({ jobId: ingestJobs.jobId }));
    const rows = await tx.with(finished).select({ jobId: finished.jobId }).from(finished);
    if (rows.length !== 1) throw new IngestJobFenced();
}

/**
 * A wait a job is put back for, a retry's, a deferral's or that of a brief not begun, as the worker decided it (services/core/src/worker/ingestWorker.ts):
 * `waitMs` past `at`, on the worker's clock as every instant the claim compares; against the horizon, `horizonMs` past the job's first wait, on the
 * server's. A wait that would carry the job past its horizon ends it, failed at `at`, with `pastHorizon`, the worker's outcome for it.
 */
export type IngestJobWait = {
    readonly at: Date;
    readonly waitMs: number;
    readonly horizonMs: number;
    readonly pastHorizon: z.infer<typeof FailedOutcome>;
};

/**
 * What a job put back to wait came to: the state its statement wrote -- queued, or failed past its horizon --, or null when
 * the lease no longer holds it.
 */
export type IngestJobWaited = 'queued' | 'failed' | null;

/** `ms` milliseconds, an interval of a statement's parameter: a number of the caller's, whole or not. */
export const millisecondsOf = (ms: number) => sql`(${ms}::pg_catalog.float8 * interval '1 millisecond')`;

/**
 * The one statement that puts a job its lease holds back to wait -- a retry, its attempt counted; a deferral, its deferral counted
 * instead; or a brief not begun, neither counted -- or ends it failed past its horizon, its lease let go either way. The horizon is the server's
 * clock: the job's first wait (`first_wait`), which the row keeps, and a wait that ends at the horizon is kept. Nothing is notified: the worker
 * wakes itself for it.
 */
async function waitOrEnd(db: Executor, lease: IngestJobLease, wait: IngestJobWait, kind: 'retry' | 'deferral' | 'busy' | 'unbegun'): Promise<IngestJobWaited> {
    const outcome = declaredOutcome('failed', wait.pastHorizon);
    const availableAt = new Date(wait.at.getTime() + wait.waitMs);
    const first = db.$with('first_wait').as(db.select({
        jobId: ingestJobs.jobId,
        since: sql<Date>`COALESCE(${ingestJobs.waitingSince}, pg_catalog.statement_timestamp())`.as('since'),
    }).from(ingestJobs).where(heldBy(lease)));
    const past = sql`(pg_catalog.statement_timestamp() + ${millisecondsOf(wait.waitMs)} > ${first.since} + ${millisecondsOf(wait.horizonMs)})`;
    const waited = db.$with('waited').as(db.update(ingestJobs).set({
        state: sql<IngestJobState>`CASE WHEN ${past} THEN 'failed' ELSE 'queued' END`,
        ...(kind === 'retry' ? {} : { attempts: sql`CASE WHEN ${past} THEN ${ingestJobs.attempts} ELSE ${ingestJobs.attempts} - 1 END` }),
        ...(kind === 'deferral' || kind === 'busy' ? { deferrals: sql`CASE WHEN ${past} THEN ${ingestJobs.deferrals} ELSE ${ingestJobs.deferrals} + 1 END` } : {}),
        ...(kind === 'busy' ? { busyDeferrals: sql`CASE WHEN ${past} THEN ${ingestJobs.busyDeferrals} ELSE ${ingestJobs.busyDeferrals} + 1 END` } : {}),
        availableAt: sql`CASE WHEN ${past} THEN ${ingestJobs.availableAt} ELSE ${availableAt.toISOString()}::pg_catalog.timestamptz END`,
        waitingSince: sql`${first.since}`,
        finishedAt: sql`CASE WHEN ${past} THEN ${wait.at.toISOString()}::pg_catalog.timestamptz END`,
        outcome: sql`CASE WHEN ${past} THEN ${JSON.stringify(outcome)}::pg_catalog.jsonb END`,
        request: sql`CASE WHEN ${past} THEN NULL ELSE ${ingestJobs.request} END`,
        typeMap: sql`CASE WHEN ${past} THEN NULL ELSE ${ingestJobs.typeMap} END`,
        tier3Ns: sql`CASE WHEN ${past} THEN NULL ELSE ${ingestJobs.tier3Ns} END`,
        sealed: sql`CASE WHEN ${past} THEN NULL ELSE ${ingestJobs.sealed} END`,
        leaseId: null,
        leaseExpiresAt: null,
    }).from(first).where(and(eq(ingestJobs.jobId, first.jobId), heldBy(lease))).returning({ state: ingestJobs.state }));
    const rows = await db.with(first, waited).select({ state: waited.state }).from(waited);
    return rows.length === 1 ? rows[0].state as Exclude<IngestJobWaited, null> : null;
}

/**
 * Puts a job its lease holds back in the queue, its attempt counted, available `wait.waitMs` past `wait.at`; or ends it,
 * failed, when that wait would carry it past its horizon (waitOrEnd). One statement.
 */
export async function retryIngestJob(db: Executor, lease: IngestJobLease, wait: IngestJobWait): Promise<IngestJobWaited> {
    return waitOrEnd(db, lease, wait, 'retry');
}

/**
 * Puts a job its lease holds back in the queue, available `wait.waitMs` past `wait.at`, its deferral counted and not its attempt: a
 * refusal that resolves later -- a quota, a budget, a busy masker -- waited for without spending an attempt, as long as its horizon lets
 * it; or ends it, failed, its counts as they were, when that wait would carry it past (waitOrEnd). One statement.
 */
export async function deferIngestJob(db: Executor, lease: IngestJobLease, wait: IngestJobWait): Promise<IngestJobWaited> {
    return waitOrEnd(db, lease, wait, 'deferral');
}

/** Puts a job its lease holds back as deferIngestJob does, for a busy masker: its busy deferral counted besides, which that masker's pause doubles on. */
export async function deferBusyIngestJob(db: Executor, lease: IngestJobLease, wait: IngestJobWait): Promise<IngestJobWaited> {
    return waitOrEnd(db, lease, wait, 'busy');
}

/**
 * Puts a brief's job its lease holds back in the queue, not begun, available `wait.waitMs` past `wait.at`: a newer version of its document may still replace its
 * own (documentStages.ts, newerToCome). Neither its attempt nor a deferral is counted, so that a refusal it meets later waits as it would have; its first wait is
 * kept, which its longest counts from (waitOrEnd). One statement.
 */
export async function putOffIngestJob(db: Executor, lease: IngestJobLease, wait: IngestJobWait): Promise<IngestJobWaited> {
    return waitOrEnd(db, lease, wait, 'unbegun');
}

/**
 * Hands the jobs these leases still hold back to the queue in one statement, available at `at`, attempts uncounted, the channel notified for another worker: a
 * closing worker's every job at once, on a connection its pool's statements cannot hold (ingestWorker.ts). Each job matched with its own lease, pair by pair;
 * one another transaction holds passed over, left to it and its lease. The leases handed back.
 */
export async function releaseIngestJobs(db: Executor, leases: readonly IngestJobLease[], at: Date): Promise<ReadonlySet<string>> {
    const held = db.$with('held').as(db.select({ jobId: ingestJobs.jobId, leaseId: ingestJobs.leaseId }).from(ingestJobs)
        .where(and(eq(ingestJobs.state, 'running'), anyOf(ingestJobs.jobId, leases.map((lease) => lease.jobId)),
            sql`(${ingestJobs.jobId}, ${ingestJobs.leaseId}::pg_catalog.text) IN (SELECT x.j, x.l FROM ROWS FROM (pg_catalog.unnest(${sql.param(leases.map((lease) => lease.jobId))}::pg_catalog.text[]),
                pg_catalog.unnest(${sql.param(leases.map((lease) => lease.leaseId))}::pg_catalog.text[])) AS x (j, l))`))
        .for('update', { skipLocked: true }));
    const released = db.$with('released').as(db.update(ingestJobs).set({
        state: 'queued', attempts: sql`${ingestJobs.attempts} - 1`, availableAt: at, leaseId: null, leaseExpiresAt: null,
    }).where(inArray(ingestJobs.jobId, db.select({ jobId: held.jobId }).from(held))).returning({ jobId: ingestJobs.jobId }));
    const rows = await db.with(held, released).select({ leaseId: held.leaseId, woken: notify }).from(released).innerJoin(held, eq(held.jobId, released.jobId));
    return new Set(rows.flatMap((row) => (row.leaseId === null ? [] : [row.leaseId])));
}

/** What the recovery did: the jobs whose lease had ended, put back in the queue or, their attempts spent, failed. */
export type Recovered = { readonly requeued: number; readonly failed: number };

/**
 * What the recovery did, and the first stages it failed, each by its job, its document and its version: the pages they leave held,
 * which the stages' writer ends in the recovery's transaction (documentStages.ts, recoverStages).
 */
export type RecoveredStages = Recovered & {
    readonly firstStagesFailed: ReadonlyArray<{ readonly jobId: string; readonly projectId: string; readonly documentId: string; readonly version: number }>;
};

/** What a job whose lease ended on its last attempt came to. */
export const LEASE_EXPIRED: z.infer<typeof FailedOutcome> = Object.freeze({ failure: 'lease_expired' });

/**
 * The recovery's one statement: up to `limit` jobs whose lease had ended at `at` taken back, queued at once or failed where the attempt that
 * ended was the last, the channel notified when one is put back, rows another statement holds passed over to the next recovery; and the first
 * stages it failed (RecoveredStages), whose held pages the worker's recovery ends in its transaction (documentStages.ts, recoverStages).
 */
export async function recoverIngestJobStages(db: Executor, at: Date, limit: number): Promise<RecoveredStages> {
    const spent = sql`${ingestJobs.attempts} >= ${INGEST_JOB_ATTEMPTS}`;
    const ended = db.select({ jobId: ingestJobs.jobId }).from(ingestJobs)
        .where(and(eq(ingestJobs.state, 'running'), lte(ingestJobs.leaseExpiresAt, at)))
        .orderBy(asc(ingestJobs.leaseExpiresAt)).limit(limit).for('update', { skipLocked: true });
    const recovered = db.$with('recovered').as(db.update(ingestJobs).set({
        state: sql<IngestJobState>`CASE WHEN ${spent} THEN 'failed' ELSE 'queued' END`,
        availableAt: sql`CASE WHEN ${spent} THEN ${ingestJobs.availableAt} ELSE ${at.toISOString()}::pg_catalog.timestamptz END`,
        finishedAt: sql`CASE WHEN ${spent} THEN ${at.toISOString()}::pg_catalog.timestamptz END`,
        outcome: sql`CASE WHEN ${spent} THEN ${JSON.stringify(LEASE_EXPIRED)}::pg_catalog.jsonb END`,
        request: sql`CASE WHEN ${spent} THEN NULL ELSE ${ingestJobs.request} END`,
        typeMap: sql`CASE WHEN ${spent} THEN NULL ELSE ${ingestJobs.typeMap} END`,
        tier3Ns: sql`CASE WHEN ${spent} THEN NULL ELSE ${ingestJobs.tier3Ns} END`,
        sealed: sql`CASE WHEN ${spent} THEN NULL ELSE ${ingestJobs.sealed} END`,
        leaseId: null,
        leaseExpiresAt: null,
    }).where(sql`${ingestJobs.jobId} IN (${ended})`).returning({
        jobId: ingestJobs.jobId, state: ingestJobs.state, kind: ingestJobs.kind, stage: ingestJobs.stage, projectId: ingestJobs.projectId,
        documentId: ingestJobs.documentId, documentVersion: ingestJobs.documentVersion,
    }));
    const firstFailed = sql`${recovered.state} = 'failed' AND ${recovered.kind} = 'stage' AND ${recovered.stage} = 1`;
    const [counts] = await db.with(recovered).select({
        requeued: sql<number>`count(*) FILTER (WHERE ${recovered.state} = 'queued')::int`,
        failed: sql<number>`count(*) FILTER (WHERE ${recovered.state} = 'failed')::int`,
        firstStagesFailed: sql<Array<{ jobId: string; projectId: string; documentId: string; version: number }>>`COALESCE(pg_catalog.json_agg(pg_catalog.json_build_object(
            'jobId', ${recovered.jobId}, 'projectId', ${recovered.projectId}, 'documentId', ${recovered.documentId}, 'version', ${recovered.documentVersion})
            ORDER BY ${recovered.projectId}, ${recovered.documentId}, ${recovered.documentVersion}) FILTER (WHERE ${firstFailed}), '[]'::pg_catalog.json)`,
        // A job put back is claimable.
        woken: sql`CASE WHEN count(*) FILTER (WHERE ${recovered.state} = 'queued') > 0 THEN ${notify} END`,
    }).from(recovered);
    return Object.freeze({ requeued: counts?.requeued ?? 0, failed: counts?.failed ?? 0, firstStagesFailed: Object.freeze(counts?.firstStagesFailed ?? []) });
}

/** Deletes up to `limit` jobs finished before `before`, the oldest first; how many. */
export async function sweepIngestJobs(db: Executor, before: Date, limit: number): Promise<number> {
    const old = db.select({ jobId: ingestJobs.jobId }).from(ingestJobs)
        .where(and(isNotNull(ingestJobs.finishedAt), lt(ingestJobs.finishedAt, before)))
        .orderBy(asc(ingestJobs.finishedAt)).limit(limit);
    const rows = await db.delete(ingestJobs).where(sql`${ingestJobs.jobId} IN (${old})`).returning({ jobId: ingestJobs.jobId });
    return rows.length;
}

/** What of the queue falls due next that no notification announces: the first job queued for later, and the first lease to end; null for none. */
export type QueueDue = { readonly queued: Date | null; readonly leaseEnd: Date | null };

/**
 * What falls due next after `at`: a job queued for later -- a failure's pause, or a brief that waits for the next page of its document --, and a lease's
 * end after `leasesEndedAfter` -- the instant of the last recovery, which took back every lease ended by then that it could, or `at` when none is given.
 * One statement.
 */
export async function nextIngestJobDue(db: Executor, at: Date, leasesEndedAfter: Date = at): Promise<QueueDue> {
    // A lease the last recovery passed over, its row held by another transaction, is not due again: the next recovery takes it back, at the
    // latest after its interval, where a worker that read it as due would re-arm its timer at once, some 1,400 transactions a second while
    // the row is held. A lease ended since that recovery is due, though its end is past by the clock that arms the timer, so that one ended
    // between the recovery's reading of the clock and the arming is not left to the next interval.
    const queued = db.select({ due: ingestJobs.availableAt, lease: sql<boolean>`false`.as('lease') }).from(ingestJobs)
        .where(and(eq(ingestJobs.state, 'queued'), gt(ingestJobs.availableAt, at))).orderBy(asc(ingestJobs.availableAt)).limit(1);
    const leased = db.select({ due: sql<Date>`${ingestJobs.leaseExpiresAt}`.mapWith(ingestJobs.availableAt), lease: sql<boolean>`true`.as('lease') }).from(ingestJobs)
        .where(and(eq(ingestJobs.state, 'running'), gt(ingestJobs.leaseExpiresAt, leasesEndedAfter))).orderBy(asc(ingestJobs.leaseExpiresAt)).limit(1);
    const rows = await queued.unionAll(leased);
    const dueOf = (lease: boolean): Date | null => rows.find((row) => row.lease === lease)?.due ?? null;
    return { queued: dueOf(false), leaseEnd: dueOf(true) };
}

/**
 * The winning types the registry holds now for the identities of a job's map: what a first stage reads again after GB002, and a later
 * stage as soon as derived.mask answers (derivedWrite.ts, THE REGISTRY'S TYPES). One statement, on those paths alone. An identity the
 * registry does not hold is left out: the value's foreign key refuses the commit, 23503, the writer's error, never a GB002. Of `whole`, the ids
 * a write proposes whole, one it holds of parts alone is left out too: that write's claim gives it the write's type (registryWrite.ts, promotion).
 */
export async function readTypeMap(db: Executor, projectId: string, ids: readonly string[], whole: readonly string[] = []): Promise<Readonly<Record<string, string>>> {
    if (ids.length === 0) return {};
    const rows = await db.select({ id: entityIdentity.entityId, type: entityIdentity.entityType }).from(entityIdentity)
        .where(and(eq(entityIdentity.projectId, projectId), inArray(entityIdentity.entityId, [...ids]),
            whole.length === 0 ? undefined : or(eq(entityIdentity.partsOnly, false), notInArray(entityIdentity.entityId, [...whole]))));
    return Object.fromEntries(rows.map((row) => [row.id, row.type]));
}

/** A wrap as the worker carries it to the masker for a reseal (packages/masker-wire), its row's columns and its bytes. */
export type ResealWrap = { readonly purpose: number; readonly clusterId: string | null; readonly counter: number; readonly keyId: string; readonly ciphertext: Uint8Array };

/** What a commit's refusal for an epoch needs read: the Space's epoch now, and the wraps of the epoch the job's ciphertexts are under and of the current one. */
export type ResealWraps = { readonly currentEpoch: number; readonly from: readonly ResealWrap[]; readonly to: readonly ResealWrap[] } | null;

/**
 * The Space's current epoch, every wrap of `fromEpoch` in whichever purpose it holds now -- 4 once retired --, and every wrap of the
 * current epoch, purpose 2: one statement, on a commit's refusal for an epoch alone. Null when the table holds no such pair: a defect the
 * job fails on, never an epoch written under a wrap that is not the current one's.
 */
export async function readResealWraps(db: Executor, projectId: string, clusterId: string, fromEpoch: number): Promise<ResealWraps> {
    // Every wrap, one per kid of K_wrap, as the route's first statement carries them, and the masker opens the one it holds: with the
    // newest alone, a rotation of K_wrap in progress would fail for good a job whose route, in the same state, passes.
    const rows = await db.select({
        currentEpoch: clusters.currentEpoch, purpose: enclaveWraps.purpose, clusterId: enclaveWraps.clusterId, counter: enclaveWraps.counter, keyId: enclaveWraps.keyId,
        ciphertext: enclaveWraps.ciphertext,
    }).from(clusters).innerJoin(enclaveWraps, and(eq(enclaveWraps.projectId, clusters.projectId), eq(enclaveWraps.scope, clusters.clusterId),
        sql`(${enclaveWraps.counter} = ${fromEpoch}::pg_catalog.int4 OR (${enclaveWraps.counter} = ${clusters.currentEpoch} AND ${enclaveWraps.purpose} = 2))`))
        .where(and(eq(clusters.projectId, projectId), eq(clusters.clusterId, clusterId), isNull(clusters.deletedAt)))
        .orderBy(sql`${enclaveWraps.createdAt} DESC`);
    const current = rows[0]?.currentEpoch;
    if (current === undefined) return null;
    const of = (row: (typeof rows)[number]): ResealWrap => ({ purpose: row.purpose, clusterId: row.clusterId, counter: row.counter, keyId: row.keyId, ciphertext: new Uint8Array(row.ciphertext) });
    const from = rows.filter((row) => row.counter === fromEpoch);
    const to = rows.filter((row) => row.counter === current && row.purpose === 2);
    return from.length === 0 || to.length === 0 ? null : { currentEpoch: current, from: from.map(of), to: to.map(of) };
}

/** A job as the worker reads it again when an attempt's end is uncertain: whether its lease still holds it. */
export async function holdsIngestJob(db: Executor, lease: IngestJobLease): Promise<boolean> {
    const rows = await db.select({ jobId: ingestJobs.jobId }).from(ingestJobs).where(heldBy(lease));
    return rows.length === 1;
}

// A JOB'S STATE, AS ITS ROUTE READS IT (services/core/src/http/jobRoute.ts): ONE statement, the request's credential and the job's own row
// by its key, never its request; one absent, swept, of another project or of an actor the credential does not see reads as no job. Under a
// session, the subject's own jobs and, while it administers the project, its keys' -- so that whoever administers it can verify what its
// agents wrote --, never another subject's, a member's private ingests; under a key, its lineage's in its own project, so that an heir
// finds the job an operation of theirs named.

/**
 * A job's state could not be read, reduced to a code: the first a cause under the failure carries, the driver's for a
 * connection or Postgres' SQLSTATE, else none. Never the driver's error, whose message carries the statement's parameters.
 */
export class IngestJobReadFailure extends Error {
    readonly code: string | null;
    constructor(code: string | null) {
        super(`the job's state could not be read${code === null ? '' : `: ${code}`}`);
        this.name = 'IngestJobReadFailure';
        this.code = code;
    }
}

/** A stage of a version that follows its first, as its own job's row says it: its number, its state, and once it has finished its end and its outcome. */
export type LaterStageView = { readonly stage: number; readonly state: PublicJobState; readonly finishedAt: Date | null; readonly outcome: IngestJobOutcome | null };

/**
 * A stage's job's id in SQL, over a document's id and a version's number the statement holds, of the stage given: the TypeScript recipe's
 * (contract.ts, stageJobOf) byte for byte, which a lesson holds (documentReceipt.test.ts).
 */
export const stageJobId = (documentId: SQLWrapper, version: SQLWrapper, stage: number): SQL<string> => sql<string>`'job_' || pg_catalog.left(pg_catalog.encode(pg_catalog.sha256(
    pg_catalog.convert_to('stage job ' || ${documentId} || ' ' || ${version}::pg_catalog.text || ' ' || ${String(stage)}::pg_catalog.text, 'UTF8')), 'hex'), 32)`;

/** The stages that follow a version's first, whose end is its pages' own: its brief, then its records (documentStages.ts). */
const LATER_STAGES = [2, 3] as const;

/**
 * The later stages of a version whose jobs are there, by their ids, which its document's id and its number make: null for a job of no
 * document, and for a version with none yet. A scalar of the statement that holds the two and the project, two probes of the key. A
 * stage's job is enqueued by the commit of the one before it, so that none is missing between two of them; it may wait queued, as a brief does.
 */
const laterStages = (projectId: SQLWrapper, documentId: SQLWrapper, version: SQLWrapper): SQL =>
    sql`(SELECT pg_catalog.json_agg(pg_catalog.json_build_array(l.stage, ${publicJobState(sql`l.state`)}, l.finished_at, l.outcome) ORDER BY l.stage) FROM core.ingest_jobs AS l
        WHERE l.job_id IN (${sql.join(LATER_STAGES.map((stage) => stageJobId(documentId, version, stage)), sql`, `)}) AND l.project_id = ${projectId})`;

/** The job a read names, of the project named; and whether it asks how far the later stages of the job's version have come. */
export type JobAsked = { readonly projectId: string; readonly jobId: string; readonly laterStages?: boolean };

/** The later stages' column of the statement that reads a job, where they are asked for alone: any other read of a job makes none of their probes. */
export const laterStagesAsked = (asked: JobAsked): { readonly laterStages: SQL.Aliased } | Record<never, never> => (asked.laterStages === true
    ? { laterStages: laterStages(ingestJobs.projectId, ingestJobs.documentId, ingestJobs.documentVersion).as('later_stages') } : {});

/** The later stages of such a statement's row, as a job's view holds them: null where they were not asked for. */
export const laterStagesOf = (row: object): readonly LaterStageView[] | null => {
    if (!('laterStages' in row)) return null;
    const rows = row.laterStages as ReadonlyArray<readonly [number, PublicJobState, string | null, IngestJobOutcome | null]> | null;
    return Object.freeze((rows ?? []).map(([stage, state, finishedAt, outcome]) => Object.freeze({ stage, state, finishedAt: finishedAt === null ? null : new Date(finishedAt), outcome })));
};

/** A job as its route answers it: never its request; its state the surface's (publicJobState). */
export type IngestJobView = {
    readonly jobId: string;
    readonly state: PublicJobState;
    readonly attempts: number;
    readonly enqueuedAt: Date;
    /** Exactly when the job has finished, with its outcome. */
    readonly finishedAt: Date | null;
    readonly outcome: IngestJobOutcome | null;
    /** The document a page was received into, the core's id, and the version received, 0 where a newer one overtook it; none for a job of no document. */
    readonly documentId: string | null;
    readonly version: number | null;
    /** The later stages of that version whose jobs are there, one that waits among them: null where the read did not ask for them. */
    readonly laterStages: readonly LaterStageView[] | null;
};

/**
 * Which jobs a subject sees, the one copy of the rule: its own, and those of the project's keys while it administers the project, which
 * is live (apiKeys.ts, administersLiveProject). `subject` is a column of the statement that carries it, a session's or an edge
 * credential's (edgeAdmission.ts), and `job` the job's columns, which the statement's own chain names.
 */
export function jobSeenBy(db: Executor, subject: SQLWrapper, job: { readonly actorKind: SQLWrapper; readonly actorId: SQLWrapper; readonly projectId: SQLWrapper }): SQL {
    return sql`((${job.actorKind} = 'subject' AND ${job.actorId} = ${subject})
                OR (${job.actorKind} = 'api_key' AND ${exists(administersLiveProject(db, job.projectId, subject))}))`;
}

/** What the read found: no live session under the proof's key, and why, the outcome's; or the session, and the job, none for one it does not see. */
export type IngestJobUnderSession =
    | { readonly session: null; readonly reason: SessionRefusal }
    | { readonly session: Session; readonly job: IngestJobView | null };

/**
 * The session `proof` names, live at its instant, and the job `jobId` of the project `projectId` it sees: its subject's own, or one of
 * the project's keys' while the subject administers the project, which is live (apiKeys.ts, administersLiveProject, the rule a key's
 * holder is held to: a tombstoned project's administrator reads none of its keys' jobs, as its keys hold nowhere). One statement.
 */
export async function readIngestJobUnderSession(
    db: Executor, target: JobAsked, proof: SessionProof,
): Promise<IngestJobUnderSession> {
    const session = liveSession(db, proof).as('live_session');
    let rows;
    try {
        rows = await db.select({
            sessionId: session.sessionId,
            sessionSubject: session.subject,
            sessionExpiresAt: session.expiresAt,
            sessionUse: session.use,
            jobId: ingestJobs.jobId,
            state: publicJobState(ingestJobs.state),
            attempts: ingestJobs.attempts,
            enqueuedAt: ingestJobs.enqueuedAt,
            finishedAt: ingestJobs.finishedAt,
            outcome: jsonbAsStored(ingestJobs.outcome).as('outcome'),
            documentId: ingestJobs.documentId,
            documentVersion: ingestJobs.documentVersion,
            ...laterStagesAsked(target),
            anotherKey: underAnotherKey(db, proof, sql`${session.sessionId} IS NULL`),
        }).from(sql`(SELECT 1) AS presented`).leftJoin(session, sql`true`).leftJoin(ingestJobs, and(
            eq(ingestJobs.jobId, target.jobId),
            eq(ingestJobs.projectId, target.projectId),
            jobSeenBy(db, session.subject, { actorKind: ingestJobs.actorKind, actorId: ingestJobs.actorId, projectId: ingestJobs.projectId }),
        ));
    } catch (error) {
        let code: string | null = null;
        for (const e of errorChain(error)) {
            if (typeof e.code === 'string') {
                code = e.code;
                break;
            }
        }
        throw new IngestJobReadFailure(code);
    }
    const [row] = rows;
    if (row === undefined || row.sessionId === null || row.sessionSubject === null || row.sessionExpiresAt === null || row.sessionUse === null) {
        return { session: null, reason: row?.anotherKey === true ? 'client_proof_invalid' : 'no_live_session' };
    }
    const vouched: Session = Object.freeze({ sessionId: row.sessionId, subject: row.sessionSubject, expiresAt: row.sessionExpiresAt, use: row.sessionUse as Session['use'] });
    if (row.jobId === null || row.state === null || row.attempts === null || row.enqueuedAt === null) return { session: vouched, job: null };
    return {
        session: vouched,
        job: Object.freeze({
            jobId: row.jobId, state: row.state, attempts: row.attempts, enqueuedAt: row.enqueuedAt, finishedAt: row.finishedAt,
            outcome: row.outcome as IngestJobOutcome | null, documentId: row.documentId, version: row.documentVersion, laterStages: laterStagesOf(row),
        }),
    };
}

/** What the read under a key found: no key that holds, and why, the outcome's; or the key, and the job of its lineage, none for one it does not see. */
export type IngestJobUnderApiKey =
    | { readonly key: null; readonly reason: ApiKeyRefusal }
    | { readonly key: ApiKey; readonly job: IngestJobView | null };

/**
 * The key the bearer's digest names, held to the proof in memory (keyRefused), and the job `jobId` of the project `projectId` its lineage
 * enqueued, read under a key that holds: one statement. Whether the key may read it -- `ingest` -- is the kernel's to decide on the key it returns.
 */
export async function readIngestJobUnderApiKey(
    db: Executor, target: JobAsked, proof: ApiKeyProof,
): Promise<IngestJobUnderApiKey> {
    const key = presentedApiKey(db, proof).as('presented_key');
    let rows;
    try {
        rows = await db.select({
            keyId: key.keyId,
            keyProjectId: key.projectId,
            appId: key.appId,
            lineageId: key.lineageId,
            heldBy: key.heldBy,
            keySpaceIds: key.spaceIds, readSpaceIds: key.readSpaceIds, readClearPolicy: key.readClearPolicy,
            operations: key.operations,
            keyClearPolicy: key.keyClearPolicy,
            appClearPolicy: key.appClearPolicy, hostApproval: key.hostApproval,
            expiresAt: key.expiresAt, appRequestsPerMinute: key.appRequestsPerMinute,
            jobId: ingestJobs.jobId,
            state: publicJobState(ingestJobs.state),
            attempts: ingestJobs.attempts,
            enqueuedAt: ingestJobs.enqueuedAt,
            finishedAt: ingestJobs.finishedAt,
            outcome: jsonbAsStored(ingestJobs.outcome).as('outcome'),
            documentId: ingestJobs.documentId,
            documentVersion: ingestJobs.documentVersion,
            ...laterStagesAsked(target),
            clientKeyThumbprint: key.clientKeyThumbprint,
            holds: key.holds,
        }).from(sql`(SELECT 1) AS presented`).leftJoin(key, sql`true`).leftJoin(ingestJobs, and(
            sql`${key.holds}`,
            eq(ingestJobs.jobId, target.jobId),
            eq(ingestJobs.projectId, target.projectId),
            // The key's own project: a job of another project is none of its, whatever a row says of its lineage.
            eq(key.projectId, target.projectId),
            eq(ingestJobs.actorKind, 'api_key'),
            eq(ingestJobs.actorId, key.lineageId),
        ));
    } catch (error) {
        let code: string | null = null;
        for (const e of errorChain(error)) {
            if (typeof e.code === 'string') {
                code = e.code;
                break;
            }
        }
        throw new IngestJobReadFailure(code);
    }
    const [row] = rows;
    const refusal = keyRefused(row, proof);
    if (row === undefined || refusal !== null) return { key: null, reason: refusal ?? 'no_live_key' };
    const held = apiKeyOf({ ...row, projectId: row.keyProjectId, spaceIds: row.keySpaceIds } as Parameters<typeof apiKeyOf>[0]);
    if (row.jobId === null || row.state === null || row.attempts === null || row.enqueuedAt === null) return { key: held, job: null };
    return {
        key: held,
        job: Object.freeze({
            jobId: row.jobId, state: row.state, attempts: row.attempts, enqueuedAt: row.enqueuedAt, finishedAt: row.finishedAt,
            outcome: row.outcome as IngestJobOutcome | null, documentId: row.documentId, version: row.documentVersion, laterStages: laterStagesOf(row),
        }),
    };
}
