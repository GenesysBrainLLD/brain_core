// An index of core rebuilt over the rows that are there, no write of its table held: the inner pages of a B-tree and the bounds of its leaves are
// copies of keys, and a GIN keeps every value it ever held, which no VACUUM takes once their rows are gone. REINDEX INDEX CONCURRENTLY makes another
// index beside it, from a snapshot of its own, swaps the two and drops the first, waiting as it goes for the transactions that hold the table or a
// snapshot older than its own; no read and no write waits for it, and a Space's making does (spaceReservation.ts). While it runs on a unique index two
// writes of one key at once may end in a unique violation where an ON CONFLICT names it: the client sends such a write again (packages/db,
// conflictOfARebuild).
//
// Cut short -- its session killed, a disk filled, a transaction that outlasts its wait --, it leaves an index beside, the one it was making or the
// one it replaced: every write keeps it up, it may hold what the rebuild was to take, and only the tables' owner may drop it, which the service is
// not. So a rebuild begins only once what it would wait for has ended, and never beside what one before it left: a disk it filled it fills once. That
// goes first, by a function of the owner's (core.index_leftover_dropped), which waits for a moment for whoever is at the table, a read or a write, as a
// drop must; refused, the rebuild is put off with it, and both are taken again.

import { sql, type SQL } from 'drizzle-orm';
import type { Database } from '../../../../packages/db/src/index.ts';
import { afterSpaces, heldAsUpkeep, sharedWithSpaces } from './spaceReservation.ts';

/** How long a rebuild waits for what it would wait for to end, before it begins: a request's transaction and a stage's are over by then. */
const OTHERS_END_MS = 5_000;

/**
 * How long a rebuild on a table that a Space's making waits for waits, each time, for a transaction begun after it that holds the table or a snapshot, in the place of its session's bound: every such
 * making waits as long, and the transactions of requests and stages are over by then.
 */
const SHARED_WAIT_MS = 60_000;

/** How often it looks. */
const LOOK_MS = 50;

/** How the name of an index a rebuild leaves beside another ends, as Postgres gives it: the one it was making, or the one it had replaced. */
const LEFTOVER_NAME = '_cc(new|old)[0-9]*$';

/**
 * Whether the index `x`, a row of pg_class, whose row of pg_index is `i`, is one a rebuild leaves beside another where it is cut short, or makes while it runs: no reader is
 * given it, and no index of the schema's own is named so (writerIndexes.test.ts). As core.index_leftover_dropped says it, which drops no other.
 */
export const isLeftover = (x: SQL, i: SQL): SQL => sql`(NOT ${i}.indisvalid AND ${x}.relname::pg_catalog.text ~ ${sql.raw(`'${LEFTOVER_NAME}'`)})`;

/**
 * What a rebuild came to: the index rebuilt; gone since, its table or its own; or not begun, something it would wait for still there, or what one cut short left on its
 * table held by whoever was at it.
 */
export type IndexRebuild = 'rebuilt' | 'gone' | 'others_held' | 'leftover_held';

/** The database a lock `l` on a relation is in is this one: two databases may give one id to two relations. */
const HERE = sql`l.database = (SELECT d.oid FROM pg_catalog.pg_database d WHERE d.datname = pg_catalog.current_database())`;

/**
 * Whether each of the transactions `others`, by its virtual id, has ended, and no other session makes or rebuilds an index of core's table `table` -- one whose client is gone runs on,
 * a transaction after another --, waited for OTHERS_END_MS at most.
 */
async function othersEnded(maintenance: Database, table: string, others: readonly string[]): Promise<boolean> {
    for (const until = performance.now() + OTHERS_END_MS; ;) {
        const [row] = await maintenance.execute<{ readonly there: boolean }>(sql`SELECT EXISTS (SELECT 1 FROM pg_catalog.pg_locks l
    WHERE l.virtualtransaction = ANY (${sql.param(others)}::pg_catalog.text[]) OR (l.locktype = 'relation' AND l.relation = pg_catalog.to_regclass(pg_catalog.format('core.%I', ${table}::pg_catalog.text)) AND ${HERE}
        AND l.pid IN (SELECT v.pid FROM pg_catalog.pg_stat_progress_create_index v))) AS "there"`);
        if (row?.there !== true) return true;
        if (performance.now() >= until) return false;
        await new Promise((resolve) => { setTimeout(resolve, LOOK_MS); });
    }
}

/**
 * Whether nothing that a rebuild cut short left is on core's table `table` any more: each dropped, in one transaction that holds the table as a rebuild does, so that none of them
 * is an index somebody is making, and a vacuum of the server's own gives the table up; one refused keeps those after it.
 */
async function leftoversDropped(maintenance: Database, table: string): Promise<boolean> {
    return maintenance.transaction(async (tx) => {
        await heldAsUpkeep(tx, table);
        const leftovers = await tx.execute<{ readonly name: string }>(sql`SELECT n.relname::pg_catalog.text AS "name" FROM pg_catalog.pg_index b JOIN pg_catalog.pg_class n ON n.oid = b.indexrelid
    WHERE b.indrelid = pg_catalog.to_regclass(pg_catalog.format('core.%I', ${table}::pg_catalog.text)) AND ${isLeftover(sql`n`, sql`b`)} ORDER BY 1`);
        for (const { name } of leftovers) {
            const [row] = await tx.execute<{ readonly dropped: boolean }>(sql`SELECT core.index_leftover_dropped(${name}::pg_catalog.text) AS "dropped"`);
            if (row?.dropped !== true) return false;
        }
        return true;
    });
}

/**
 * The index `index` of core rebuilt on `maintenance`, a client in no transaction. Before it begins, one statement reads every transaction of this database
 * that holds its table or a snapshot, a vacuum's aside, which one waiting for the table ends; then it waits for those to end, and for another rebuild of
 * the table, OTHERS_END_MS at most; then what rebuilds cut short left on the table goes, those who are at it by then having come since. What begins after
 * them the rebuild waits for as it runs, within its session's bound on a lock, or SHARED_WAIT_MS.
 */
export async function rebuildIndex(maintenance: Database, index: string): Promise<IndexRebuild> {
    const [found] = await maintenance.execute<{ readonly table: string; readonly others: string[] }>(sql`SELECT t.relname::pg_catalog.text AS "table",
    ARRAY(SELECT DISTINCT l.virtualtransaction FROM pg_catalog.pg_locks l LEFT JOIN pg_catalog.pg_stat_activity a ON a.pid = l.pid
        WHERE l.pid IS DISTINCT FROM pg_catalog.pg_backend_pid() AND l.pid NOT IN (SELECT v.pid FROM pg_catalog.pg_stat_progress_vacuum v) AND ((l.locktype = 'relation' AND l.relation = i.indrelid AND ${HERE})
                OR (a.datname = pg_catalog.current_database() AND a.backend_xmin IS NOT NULL))) AS "others"
FROM pg_catalog.pg_class x JOIN pg_catalog.pg_index i ON i.indexrelid = x.oid JOIN pg_catalog.pg_class t ON t.oid = i.indrelid
WHERE x.relnamespace = 'core'::pg_catalog.regnamespace AND x.relname = ${index}::pg_catalog.text`);
    if (found === undefined) return 'gone';
    await afterSpaces(maintenance, found.table);
    if (!await othersEnded(maintenance, found.table, found.others)) return 'others_held';
    if (!await leftoversDropped(maintenance, found.table)) return 'leftover_held';
    if (sharedWithSpaces(found.table)) await maintenance.execute(sql.raw(`SELECT pg_catalog.set_config('lock_timeout', '${SHARED_WAIT_MS}', false)`));
    await maintenance.execute(sql`REINDEX INDEX CONCURRENTLY ${sql.identifier('core')}.${sql.identifier(index)}`);
    return 'rebuilt';
}
