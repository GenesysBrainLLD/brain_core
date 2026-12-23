// What the worker keeps, writes and reads for the account port (services/core/src/accounts/client.ts), each in one statement: the port's one
// row (core.account_port), which one worker holds by a lease while it asks and tells; the standing the account service gives a project,
// written on the project's row; and what each live project holds, and which are gone, as a round of counts tells them. A standing is
// written under the lease alone, so that a worker that lost it, slow at an older page, never writes over what a later one told; the cursor
// is kept after what it covers, and every write here is the same made twice, so that a page applied and not kept is applied again.
// 'inactive' is the operator's own word on a project, which no account service moves.

import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import type { AccountProject, ProjectCounts } from '../accounts/client.ts';
import { clusters, documents, passages } from '../schema/index.ts';
import { instant } from './administration.ts';
import { INGEST_JOBS_CHANNEL } from './ingestJobs.ts';

/** A claim of the port: its lease, how far the changes were applied, which of its two works are due, and when the last whole round of counts began. */
export type AccountPortClaim = {
    readonly leaseId: string;
    readonly cursor: string;
    readonly changesDue: boolean;
    readonly countsDue: boolean;
    /** Epoch milliseconds; null before the first. */
    readonly countedAt: number | null;
};

/**
 * Takes the port at `at` for `leaseMs` where one of its works is due and no other worker holds it, or null; the first claim ever writes the
 * row, both due. A lease past its end is another's to take: its holder is gone, or too slow to write again.
 */
export async function claimAccountPort(db: Executor, at: number, leaseMs: number): Promise<AccountPortClaim | null> {
    const [row] = await db.execute<{ leaseId: string; cursor: string; changesDue: boolean; countsDue: boolean; countedAt: number | null }>(sql`
INSERT INTO core.account_port AS p (port_id, changes_due_at, counts_due_at, lease_id, lease_expires_at)
VALUES (true, ${instant(at)}, ${instant(at)}, pg_catalog.gen_random_uuid(), ${instant(at + leaseMs)})
ON CONFLICT (port_id) DO UPDATE SET lease_id = excluded.lease_id, lease_expires_at = excluded.lease_expires_at
    WHERE LEAST(p.changes_due_at, p.counts_due_at) <= ${instant(at)} AND (p.lease_id IS NULL OR p.lease_expires_at <= ${instant(at)})
RETURNING p.lease_id AS "leaseId", p.cursor, p.changes_due_at <= ${instant(at)} AS "changesDue", p.counts_due_at <= ${instant(at)} AS "countsDue",
    (EXTRACT(epoch FROM p.counted_at) * 1000)::pg_catalog.float8 AS "countedAt"`);
    return row === undefined ? null : { ...row, countedAt: row.countedAt === null ? null : Math.floor(row.countedAt) };
}

/** Keeps `cursor`, what it covers applied, and the lease to `at` and `leaseMs` on: whether the lease still held the port. '' reads the whole state next. */
export async function keepAccountCursor(db: Executor, leaseId: string, cursor: string, at: number, leaseMs: number): Promise<boolean> {
    const rows = await db.execute(sql`UPDATE core.account_port SET cursor = ${cursor}, lease_expires_at = ${instant(at + leaseMs)}
        WHERE lease_id = ${leaseId}::pg_catalog.uuid RETURNING 1`);
    return rows.length === 1;
}

/** When each work is due next, epoch milliseconds, one left out staying as it was; and, once a round of counts was told whole, when that round began. */
export type AccountPortNext = { readonly changesDueAt?: number; readonly countsDueAt?: number; readonly countedAt?: number };

/** Lets the port go with what is due next: whether the lease still held it. */
export async function releaseAccountPort(db: Executor, leaseId: string, next: AccountPortNext): Promise<boolean> {
    const given = (at: number | undefined) => sql`${at === undefined ? null : instant(at)}`;
    const rows = await db.execute(sql`UPDATE core.account_port SET lease_id = NULL, lease_expires_at = NULL,
        changes_due_at = COALESCE(${given(next.changesDueAt)}, changes_due_at), counts_due_at = COALESCE(${given(next.countsDueAt)}, counts_due_at),
        counted_at = COALESCE(${given(next.countedAt)}, counted_at)
        WHERE lease_id = ${leaseId}::pg_catalog.uuid RETURNING 1`);
    return rows.length === 1;
}

/** When a worker may next find the port to take, epoch milliseconds: its earlier work's instant, or its lease's end past it; null before the first claim. */
export async function nextAccountPortDue(db: Executor): Promise<number | null> {
    const [row] = await db.execute<{ due: number }>(sql`SELECT (EXTRACT(epoch FROM GREATEST(LEAST(changes_due_at, counts_due_at), lease_expires_at)) * 1000)::pg_catalog.float8 AS due
        FROM core.account_port`);
    return row === undefined ? null : Math.ceil(row.due);
}

/** What a page's standings came to: the projects suspended, and those active again. */
export type StandingsWritten = { readonly suspended: number; readonly activated: number };

/**
 * Writes the standings a page of changes gives, under the lease that holds the port, or null where it holds it no longer: each on the live
 * project of that id and incarnation alone, the page's last word on it, between 'active' and 'suspended' and never over 'inactive'. A project
 * active again has its queued jobs' first wait forgotten, or a suspension longer than their horizon would end them at their next wait
 * (ingestJobs.ts, waitOrEnd), and the ingest's workers are told, at the commit, to claim them.
 */
export async function writeStandings(db: Executor, leaseId: string, told: ReadonlyArray<AccountProject & { readonly standing: 'active' | 'suspended' }>): Promise<StandingsWritten | null> {
    const last = [...new Map(told.map((each) => [`${each.project}.${each.incarnation}`, each])).values()];
    const [row] = await db.execute<{ held: boolean; suspended: number; activated: number }>(sql`WITH held AS (
    SELECT a.port_id FROM core.account_port a WHERE a.lease_id = ${leaseId}::pg_catalog.uuid FOR SHARE
),
told AS (
    SELECT t.project_id, t.incarnation_id, t.standing FROM held CROSS JOIN ROWS FROM (pg_catalog.unnest(${sql.param(last.map((each) => each.project))}::pg_catalog.text[]),
        pg_catalog.unnest(${sql.param(last.map((each) => each.incarnation))}::pg_catalog.uuid[]), pg_catalog.unnest(${sql.param(last.map((each) => each.standing))}::pg_catalog.text[])) AS t(project_id, incarnation_id, standing)
),
locked AS (
    SELECT p.project_id, t.standing FROM told t JOIN core.projects p ON p.project_id = t.project_id AND p.incarnation_id = t.incarnation_id
    WHERE p.deleted_at IS NULL AND p.status = CASE t.standing WHEN 'active' THEN 'suspended' ELSE 'active' END
    ORDER BY p.project_id FOR NO KEY UPDATE OF p
),
moved AS (
    UPDATE core.projects p SET status = l.standing FROM locked l WHERE p.project_id = l.project_id RETURNING p.project_id, p.status
),
waits AS (
    UPDATE core.ingest_jobs j SET waiting_since = NULL FROM moved m
    WHERE m.status = 'active' AND j.project_id = m.project_id AND j.state = 'queued' AND j.waiting_since IS NOT NULL
    RETURNING 1
)
SELECT EXISTS (SELECT 1 FROM held) AS held, (SELECT pg_catalog.count(*) FROM moved WHERE status = 'suspended')::pg_catalog.int4 AS suspended,
    (SELECT pg_catalog.count(*) FROM moved WHERE status = 'active')::pg_catalog.int4 AS activated,
    CASE WHEN EXISTS (SELECT 1 FROM moved WHERE status = 'active') THEN pg_catalog.pg_notify(${INGEST_JOBS_CHANNEL}, '') END AS woken`);
    return row?.held === true ? { suspended: row.suspended, activated: row.activated } : null;
}

/**
 * What the live projects past `after`, '' for the first, hold, in their ids' order, `limit` at most, whatever their standing: their live
 * Spaces, those Spaces' documents, and the bytes in UTF-8 of the masked text a reader sees of them, their passages'.
 */
export async function readProjectCounts(db: Executor, after: string, limit: number): Promise<ProjectCounts[]> {
    // The stores through their symbols, so that the index counts these reads (document-stores-read-by-their-reads-and-written-by-the-erasure):
    // of a document its Space, of a passage its length, never a text.
    const inLiveSpace = and(eq(clusters.projectId, documents.projectId), eq(clusters.clusterId, documents.clusterId), isNull(clusters.deletedAt));
    const documentsHeld = db.select({ n: sql`pg_catalog.count(*)` }).from(documents).innerJoin(clusters, inLiveSpace).where(eq(documents.projectId, sql`p.project_id`));
    const bytesHeld = db.select({ n: sql`COALESCE(pg_catalog.sum(pg_catalog.octet_length(${passages.text})), 0)` }).from(passages)
        .innerJoin(documents, and(eq(documents.projectId, passages.projectId), eq(documents.documentId, passages.documentId)))
        .innerJoin(clusters, inLiveSpace).where(eq(passages.projectId, sql`p.project_id`));
    return [...await db.execute<ProjectCounts>(sql`WITH page AS (
    SELECT p.project_id, p.incarnation_id FROM core.projects p WHERE p.deleted_at IS NULL AND p.project_id > ${after} ORDER BY p.project_id LIMIT ${limit}
)
SELECT p.project_id AS project, p.incarnation_id AS incarnation,
    (SELECT pg_catalog.count(*) FROM core.clusters c WHERE c.project_id = p.project_id AND c.deleted_at IS NULL)::pg_catalog.int4 AS spaces,
    ${documentsHeld}::pg_catalog.int4 AS documents, ${bytesHeld}::pg_catalog.float8 AS bytes
FROM page p ORDER BY p.project_id`)];
}

/** How long before a round's beginning a project gone is told again at the next: a deletion that began before it and committed after its read. */
export const GONE_AGAIN_MS = 3_600_000;

/** A project gone, and the line of its deletion, by which the next page goes on. */
export type ProjectGone = AccountProject & { readonly line: string };

/**
 * The projects deleted since the round of counts that began at `since` -- GONE_AGAIN_MS before it, or every one whose line is kept where no
 * round was told whole --, whoever deleted them, past the line `after`, null for the first, `limit` at most. Read from the deletions' lines,
 * which outlive the project's rows by a year, a range of their end's index, a year and never less past the act.
 */
export async function readProjectsGone(db: Executor, since: number | null, after: string | null, limit: number): Promise<ProjectGone[]> {
    const from = since === null ? sql`'-infinity'::pg_catalog.timestamptz` : instant(since - GONE_AGAIN_MS);
    return [...await db.execute<ProjectGone>(sql`SELECT d.project_ref AS project, d.project_incarnation_id AS incarnation, d.id AS line FROM core.deletion_audits d
        WHERE d.kind = 'project' AND d.occurred_at >= ${from} AND d.expires_at >= ${from} + interval '364 days' AND (${after}::pg_catalog.uuid IS NULL OR d.id > ${after}::pg_catalog.uuid)
        ORDER BY d.id LIMIT ${limit}`)];
}
