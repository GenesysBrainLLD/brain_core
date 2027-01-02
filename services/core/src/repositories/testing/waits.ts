// What a lesson reads of the locks its database's backends wait on. A wait it looks for is a lesson's connection's on a lesson's, by the
// name all of them take from the suites' one address (scratchDatabase.ts, maintenanceUrl): an autovacuum's wait, one on a stranger's lock
// and one across two databases are none of it. A lesson that asserts no wait reads the backends it means by their pids, both ways,
// whatever they call themselves: a backend can rename itself. waits.test.ts holds both; tools/census/waitReadings.test.ts every other
// reading.

import type postgres from 'postgres';

/** The application name of the suites' connections to the cluster, the ones a lesson holds its locks on and waits on. */
export const LESSON = 'genesysbrain-lesson';

/** `url` naming its connections as a lesson's own, whose waits and holds are its. */
export const lessonUrl = (url: string): string => {
    const named = new URL(url);
    named.searchParams.set('application_name', LESSON);
    return named.toString();
};

/**
 * A lesson's backend that waits on a lesson's: its pid; the lock it waits for, its kind and, where it names them, its table, its class,
 * object and sub-id; the tables of the rows it holds a tuple's lock of while it waits; its statement's first words; how long it has waited.
 */
export type HeldWaiter = {
    readonly pid: number; readonly event: string; readonly locktype: string; readonly relation: string | null; readonly classid: number | null;
    readonly objid: number | null; readonly objsubid: number | null; readonly tuples: readonly string[]; readonly query: string; readonly waitedMs: number;
};

/**
 * The lesson's backends of `database` that wait on a lock a lesson's backend of `database` holds and waits for no more of, or queued behind
 * one of them on the lock it waits for -- a shared lock asked behind an exclusive one waiting --, as pg_blocking_pids and pg_locks show it.
 */
export async function heldWaiters(sql: postgres.Sql, database: string): Promise<HeldWaiter[]> {
    return [...await sql<HeldWaiter[]>`
        WITH RECURSIVE waiting AS (
            SELECT a.pid, a.wait_event, a.query, a.query_start, l.locktype, l.database, l.relation, l.page, l.tuple, l.virtualxid, l.transactionid,
                l.classid, l.objid, l.objsubid
            FROM pg_catalog.pg_stat_activity AS a
                JOIN LATERAL (SELECT u.* FROM pg_catalog.pg_locks AS u WHERE u.pid = a.pid AND NOT u.granted LIMIT 1) AS l ON true
            WHERE a.datname = ${database} AND a.application_name = ${LESSON} AND a.wait_event_type = 'Lock'
        ), counted AS (
            SELECT w.pid FROM waiting AS w
            WHERE EXISTS (SELECT 1 FROM pg_catalog.pg_stat_activity AS h JOIN pg_catalog.pg_locks AS g ON g.pid = h.pid AND g.granted
                WHERE h.datname = ${database} AND h.application_name = ${LESSON} AND h.pid = ANY (pg_catalog.pg_blocking_pids(w.pid))
                    AND (g.locktype, g.database, g.relation, g.page, g.tuple, g.virtualxid, g.transactionid, g.classid, g.objid, g.objsubid)
                        IS NOT DISTINCT FROM (w.locktype, w.database, w.relation, w.page, w.tuple, w.virtualxid, w.transactionid, w.classid, w.objid, w.objsubid)
                    AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_locks AS q WHERE q.pid = h.pid AND NOT q.granted
                        AND (q.locktype, q.database, q.relation, q.page, q.tuple, q.virtualxid, q.transactionid, q.classid, q.objid, q.objsubid)
                            IS NOT DISTINCT FROM (w.locktype, w.database, w.relation, w.page, w.tuple, w.virtualxid, w.transactionid, w.classid, w.objid, w.objsubid)))
            UNION
            SELECT w.pid FROM waiting AS w JOIN counted AS c ON c.pid = ANY (pg_catalog.pg_blocking_pids(w.pid))
        )
        SELECT w.pid, w.wait_event AS event, w.locktype, w.relation::pg_catalog.regclass::text AS relation, w.classid::int8::pg_catalog.float8 AS classid,
            w.objid::int8::pg_catalog.float8 AS objid, w.objsubid::int AS objsubid,
            ARRAY(SELECT t.relation::pg_catalog.regclass::text FROM pg_catalog.pg_locks AS t WHERE t.pid = w.pid AND t.locktype = 'tuple' AND t.granted
                ORDER BY 1) AS tuples,
            pg_catalog.left(w.query, 120) AS query, (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp() - w.query_start) * 1000)::float8 AS "waitedMs"
        FROM waiting AS w
        WHERE w.pid IN (SELECT c.pid FROM counted AS c)
        ORDER BY w.pid`];
}

/** Of those that wait for a table (heldWaiters), whether each does with a snapshot, which a concurrent rebuild of an index would wait for. */
export async function tableWaitersSnapshots(sql: postgres.Sql, database: string): Promise<boolean[]> {
    const pids = (await heldWaiters(sql, database)).filter(({ locktype }) => locktype === 'relation').map(({ pid }) => pid);
    const rows = await sql<Array<{ held: boolean }>>`SELECT a.backend_xmin IS NOT NULL AS held FROM pg_catalog.pg_stat_activity AS a WHERE a.pid = ANY (${pids}::int4[])`;
    return rows.map(({ held }) => held);
}

/** How many of the lesson's backends of `database` wait on a lock a lesson's backend of `database` holds, or queued behind one that does. */
export const heldWaits = async (sql: postgres.Sql, database: string): Promise<number> => (await heldWaiters(sql, database)).length;

/**
 * Resolves once `n` of the lesson's backends of `database` wait on a lock a lesson's backend holds: a wait provoked, read where the server
 * says it. Fails at once where `work`, what is meant to wait, settles first -- it waited on nothing --, and where the lesson runs out of time.
 */
export async function heldWaitsReach(t: { readonly signal: AbortSignal }, sql: postgres.Sql, database: string, n: number, what: string, work?: Promise<unknown>): Promise<void> {
    let settled = false;
    work?.then(() => { settled = true; }, () => { settled = true; });
    for (;;) {
        const waits = await heldWaits(sql, database);
        if (waits >= n) return;
        if (settled) throw new Error(`it ended without waiting on a lock: ${what}`);
        if (t.signal.aborted) throw new Error(`${waits} backends waited on a lock the lesson holds, not ${n}: ${what}`);
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
}

/** A backend that waits on a lock, and one the server says blocks it. */
export type Wait = { readonly waiter: number; readonly holder: number };

/**
 * The waits of `pids`, both ways and whatever the backends call themselves: each backend that waits on one of them, and each of them that
 * waits on any backend, as pg_blocking_pids shows it. The pairs are what an assertion that the backends it means wait on nothing reads.
 */
export async function waitsOf(sql: postgres.Sql, pids: readonly number[]): Promise<Wait[]> {
    return [...await sql<Wait[]>`
        SELECT a.pid AS waiter, b.pid AS holder
        FROM pg_catalog.pg_stat_activity AS a CROSS JOIN LATERAL pg_catalog.unnest(pg_catalog.pg_blocking_pids(a.pid)) AS b (pid)
        WHERE a.wait_event_type = 'Lock' AND (a.pid = ANY (${pids as number[]}::int4[]) OR b.pid = ANY (${pids as number[]}::int4[]))
        ORDER BY 1, 2`];
}
