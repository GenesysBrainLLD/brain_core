// The audit's sweep, the worker's maintenance (services/core/src/worker/ingestWorker.ts, its recovery), never a request's: every line past
// its life deleted, the audit log's, the releases' and the deletions', one batch at a time across the three, the oldest end first, on the
// server's clock that stamped that life -- an act's and a deletion's a year from it, a release's the later of that and its destination's days
// with an access request's time, whatever became of its project since (releaseAudits.ts) --, never a change of the project's policy or an
// app's removal, which the project's deletion takes. A line within its life is not among those read for deletion; each table's index on the
// lines' end makes the read a range of it.

import { sql, type SQL } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';

/** Deletes up to `limit` lines past their life, of the audit log, of the releases and of the deletions together, the oldest end first; how many. */
export async function sweepAuditLogs(db: Executor, limit: number): Promise<number> {
    const ended = (table: SQL) => sql`(SELECT e.id, e.expires_at FROM ${table} e WHERE e.expires_at <= pg_catalog.now() ORDER BY e.expires_at LIMIT ${limit})`;
    const [swept] = await db.execute<{ n: number }>(sql`WITH ended AS (
    SELECT 'act'::pg_catalog.text AS line, a.id, a.expires_at FROM ${ended(sql`core.audit_logs`)} a
    UNION ALL SELECT 'release', r.id, r.expires_at FROM ${ended(sql`core.release_audits`)} r
    UNION ALL SELECT 'deletion', d.id, d.expires_at FROM ${ended(sql`core.deletion_audits`)} d
    ORDER BY expires_at LIMIT ${limit}
),
audited AS (DELETE FROM core.audit_logs a USING ended e WHERE e.line = 'act' AND a.id = e.id RETURNING 1),
released AS (DELETE FROM core.release_audits r USING ended e WHERE e.line = 'release' AND r.id = e.id RETURNING 1),
deleted AS (DELETE FROM core.deletion_audits d USING ended e WHERE e.line = 'deletion' AND d.id = e.id RETURNING 1)
SELECT ((SELECT pg_catalog.count(*) FROM audited) + (SELECT pg_catalog.count(*) FROM released) + (SELECT pg_catalog.count(*) FROM deleted))::pg_catalog.int4 AS n`);
    return swept?.n ?? 0;
}
