// An index of core rebuilt over the rows that are there, no write of its table held: the inner pages of a B-tree and the bounds of its leaves are
// copies of keys, and a GIN keeps every value it ever held, which no VACUUM takes once their rows are gone. REINDEX INDEX CONCURRENTLY makes another
// index beside it, from a snapshot of its own, swaps the two and drops the first, waiting as it goes for the transactions that hold the table or a
// snapshot older than its own, and none waits for it. While it runs on a unique index two writes of one key at once may end in a unique violation
// where an ON CONFLICT names it: the client sends such a write again (packages/db, conflictOfARebuild).
//
// Cut short -- its session killed, a disk filled, a transaction that outlasts its wait --, it leaves an index beside, the one it was making or the
// one it replaced: every write keeps it up, and only the tables' owner may drop it, which the service is not. The schema's step, run as the owner
// at each start, does (LEFTOVER_INDEXES). So a rebuild begins only once what it would wait for has ended, and never beside what one before it left:
// a disk it filled it fills once.

import { sql, type SQL } from 'drizzle-orm';
import type { Database } from '../../../../packages/db/src/index.ts';

/** How long a rebuild waits for what it would wait for to end, before it begins: a request's transaction and a stage's are over by then. */
const OTHERS_END_MS = 5_000;

/** How often it looks. */
const LOOK_MS = 50;

/** How the name of an index a rebuild leaves beside another ends, as Postgres gives it: the one it was making, or the one it had replaced. */
const LEFTOVER_NAME = '_cc(new|old)[0-9]*$';

/**
 * Whether the index `x`, a row of pg_class, whose row of pg_index is `i`, is one a rebuild leaves beside another where it is cut short, or makes while it runs: no reader is
 * given it, and no index of the schema's own is named so (writerIndexes.test.ts).
 */
export const isLeftover = (x: SQL, i: SQL): SQL => sql`(NOT ${i}.indisvalid AND ${x}.relname::pg_catalog.text ~ ${sql.raw(`'${LEFTOVER_NAME}'`)})`;

/** The names of those left in core, a Space's partitions' aside, whose own rebuild tidies them (spaceLexicons.ts), in a statement of the owner's (process/schema.ts). */
export const LEFTOVER_INDEXES = `SELECT x.relname AS name FROM pg_catalog.pg_class x JOIN pg_catalog.pg_index i ON i.indexrelid = x.oid
    JOIN pg_catalog.pg_class t ON t.oid = i.indrelid
WHERE t.relnamespace = 'core'::pg_catalog.regnamespace AND NOT t.relispartition AND x.relkind = 'i' AND NOT i.indisvalid AND x.relname ~ '${LEFTOVER_NAME}' ORDER BY 1`;

/** What a rebuild came to: the index rebuilt; gone since, its table or its own; or not begun, something it would wait for still there, or what one cut short left beside it. */
export type IndexRebuild = 'rebuilt' | 'gone' | 'others_held' | 'leftover';

/** The database a lock `l` on a relation is in is this one: two databases may give one id to two relations. */
const HERE = sql`l.database = (SELECT d.oid FROM pg_catalog.pg_database d WHERE d.datname = pg_catalog.current_database())`;

/** Whether the session of the lock `l` runs no vacuum of a table. */
const NO_VACUUM = sql`NOT EXISTS (SELECT 1 FROM pg_catalog.pg_stat_progress_vacuum v WHERE v.pid = l.pid)`;

/**
 * Whether each of the transactions `others`, by its virtual id, has ended, and no other session rebuilds an index of the table `table` -- one whose client is gone runs on,
 * a transaction after another --, waited for OTHERS_END_MS at most.
 */
async function othersEnded(maintenance: Database, table: string, others: readonly string[]): Promise<boolean> {
    for (const until = performance.now() + OTHERS_END_MS; ;) {
        const [row] = await maintenance.execute<{ readonly there: boolean }>(sql`SELECT EXISTS (SELECT 1 FROM pg_catalog.pg_locks l
    WHERE l.virtualtransaction = ANY (${sql.param(others)}::pg_catalog.text[]) OR (l.locktype = 'relation' AND l.relation = ${table}::pg_catalog.oid AND ${HERE}
        AND l.mode = 'ShareUpdateExclusiveLock' AND l.pid IS DISTINCT FROM pg_catalog.pg_backend_pid() AND ${NO_VACUUM})) AS "there"`);
        if (row?.there !== true) return true;
        if (performance.now() >= until) return false;
        await new Promise((resolve) => { setTimeout(resolve, LOOK_MS); });
    }
}

/**
 * The index `index` of core rebuilt on `maintenance`, a client in no transaction. Before it begins, one statement reads whether another rebuild left an
 * index beside it, and every transaction of this database that holds its table or a snapshot, a vacuum's aside, which one waiting for the table ends;
 * then it waits for those to end, and for another rebuild of the table, OTHERS_END_MS at most. What begins after them it waits for as it runs, within its
 * session's bound on a lock.
 */
export async function rebuildIndex(maintenance: Database, index: string): Promise<IndexRebuild> {
    const [found] = await maintenance.execute<{ readonly table: string; readonly leftover: boolean; readonly others: string[] }>(sql`SELECT i.indrelid::pg_catalog.oid::pg_catalog.text AS "table",
    EXISTS (SELECT 1 FROM pg_catalog.pg_index b JOIN pg_catalog.pg_class n ON n.oid = b.indexrelid WHERE b.indrelid = i.indrelid AND ${isLeftover(sql`n`, sql`b`)}
        AND pg_catalog.regexp_replace(n.relname::pg_catalog.text, ${LEFTOVER_NAME}, '') = ${index}::pg_catalog.text) AS "leftover",
    ARRAY(SELECT DISTINCT l.virtualtransaction FROM pg_catalog.pg_locks l LEFT JOIN pg_catalog.pg_stat_activity a ON a.pid = l.pid
        WHERE l.pid IS DISTINCT FROM pg_catalog.pg_backend_pid() AND ${NO_VACUUM} AND ((l.locktype = 'relation' AND l.relation = i.indrelid AND ${HERE})
                OR (a.datname = pg_catalog.current_database() AND a.backend_xmin IS NOT NULL))) AS "others"
FROM pg_catalog.pg_class x JOIN pg_catalog.pg_index i ON i.indexrelid = x.oid
WHERE x.relnamespace = 'core'::pg_catalog.regnamespace AND x.relname = ${index}::pg_catalog.text`);
    if (found === undefined) return 'gone';
    if (found.leftover) return 'leftover';
    if (!await othersEnded(maintenance, found.table, found.others)) return 'others_held';
    await maintenance.execute(sql`REINDEX INDEX CONCURRENTLY ${sql.identifier('core')}.${sql.identifier(index)}`);
    return 'rebuilt';
}
