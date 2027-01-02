// The tables a Space's making and the upkeep share: those that the keys of a Space's partitions refer to. The commit that makes the partitions
// (core.space_lexicon_made) locks them against whoever writes them, and a vacuum or an index's rebuild holds them against that lock for as long as it
// lasts: a commit that met one would wait for its end, and every writer of theirs behind it. So a making first holds them as the upkeep does, which no
// read and no write waits for: it waits for what the upkeep is doing there, and nothing else begins there until it has ended. Postgres gives a lock in
// the order it is asked for, and every making asks for the first of them first; the upkeep passes by that one before whatever it does on any of them
// (afterSpaces), so that a making that has waited for one target of its waits for no other. A vacuum, which leaves nothing behind where it is cut short,
// gives way to whoever waits for its table (vacuumGivenUp); a rebuild does not, and is waited for.

import { sql } from 'drizzle-orm';
import type { Database, Executor, Transaction } from '../../../../packages/db/src/index.ts';
import { PARTITIONS_REFER_TO } from '../schema/declared.ts';

/**
 * Core's table `table` held by `tx` until it ends, as a vacuum or a rebuild holds it; waited for `waitMs` at most, or for its session's bound where none is given: 55P03 past it. A rebuild
 * waits for the end of every snapshot older than its own, and Postgres would break as a deadlock one that waits for this table meanwhile, ending the rebuild: so this waits with no snapshot.
 * A LOCK takes one only to read what its session has not read yet of the table, its name and who may hold it: the statement before it reads them, with no parameter, as one that has any
 * keeps its snapshot until the next, and with no lock on the table, which the drop of a leftover would wait for (indexRebuild.ts).
 */
export async function heldAsUpkeep(tx: Transaction, table: string, waitMs: number | null = null): Promise<void> {
    if (waitMs !== null) await tx.execute(sql`SELECT pg_catalog.set_config('lock_timeout', ${String(Math.max(1, Math.floor(waitMs)))}, true)`);
    await tx.execute(sql.raw(`SELECT pg_catalog.has_table_privilege('core.${table}', 'MAINTAIN')`));
    await tx.execute(sql`LOCK TABLE ONLY ${sql.identifier('core')}.${sql.identifier(table)} IN SHARE UPDATE EXCLUSIVE MODE`);
}

/** The tables that a Space's making locks as it commits held by its transaction `tx`, before anything else of it, each waited for the milliseconds that `timeLeft` says it still has. */
export async function heldForSpace(tx: Transaction, timeLeft: () => number): Promise<void> {
    for (const table of PARTITIONS_REFER_TO) await heldAsUpkeep(tx, table, timeLeft());
}

/** Before an upkeep of core's table `table` on `maintenance`, a client in no transaction: every making of a Space that waited for the one before ended, where the table is one they hold. */
export async function afterSpaces(maintenance: Database, table: string): Promise<void> {
    if (PARTITIONS_REFER_TO.includes(table)) await maintenance.transaction((tx) => heldAsUpkeep(tx, PARTITIONS_REFER_TO[0]!));
}

/** Whether a vacuum of core's table `table` is one that a Space's making may wait for. */
export const sharedWithSpaces = (table: string): boolean => PARTITIONS_REFER_TO.includes(table);

/**
 * The vacuum that the session `pid` runs on core's table `table` cut short, where somebody has waited for the table for `patienceMs`: whether it was. Nothing where the session holds it no
 * more; the session is given no other statement until this has answered.
 */
export async function vacuumGivenUp(db: Executor, pid: number, table: string, patienceMs: number): Promise<boolean> {
    const rows = await db.execute(sql`WITH locks AS MATERIALIZED (
    SELECT l.pid, l.granted, l.mode, l.waitstart FROM pg_catalog.pg_locks l WHERE l.locktype = 'relation' AND l.relation = pg_catalog.to_regclass(pg_catalog.format('core.%I', ${table}::pg_catalog.text))
        AND l.database = (SELECT d.oid FROM pg_catalog.pg_database d WHERE d.datname = pg_catalog.current_database())
)
SELECT pg_catalog.pg_cancel_backend(h.pid) AS cut FROM (SELECT DISTINCT l.pid FROM locks l WHERE l.pid = ${pid} AND l.granted AND l.mode = 'ShareUpdateExclusiveLock') AS h
WHERE EXISTS (SELECT 1 FROM locks w WHERE NOT w.granted AND w.waitstart <= pg_catalog.clock_timestamp() - ${`${patienceMs} milliseconds`}::pg_catalog.interval)`);
    return rows.length > 0;
}
