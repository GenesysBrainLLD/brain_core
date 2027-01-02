// The tables a Space's making and the upkeep share: those that the keys of a Space's partitions refer to. The commit that makes the partitions
// (core.space_lexicon_made) locks them against whoever writes them, and a vacuum or an index's rebuild holds them against that lock for as long as it
// lasts: a commit that met one would wait for its end, and every writer of theirs behind it. So a making first holds them as the upkeep does, which no
// read and no write waits for: it waits for what the upkeep is doing there, and nothing else begins there until it has ended. Postgres gives a lock in
// the order it is asked for, and every making asks for the first of them first; before whatever it does on any of them the upkeep takes its turn behind
// the makings that are in line there, until there is none (afterSpaces), so that a making that has waited for one target of its waits for no other. A
// vacuum, which leaves nothing behind where it is cut short, gives way to whoever waits for its table but another upkeep (vacuumWaitedFor); a rebuild
// does not, and is waited for.

import { sql, type SQL } from 'drizzle-orm';
import type { Database, Executor, Transaction } from '../../../../packages/db/src/index.ts';
import { PARTITIONED_BY } from '../schema/core-hierarchy.ts';
import { PARTITIONS_REFER_TO } from '../schema/declared.ts';

/**
 * Core's table `table` held by `tx` until it ends, as a vacuum or a rebuild holds it, waited for its session's bound at most: 55P03 past it. A rebuild waits for the end of every snapshot
 * older than its own, and Postgres would break as a deadlock one that waits for this table meanwhile, ending the rebuild: so this waits with no snapshot. A LOCK takes one only to read what
 * its session has not read yet of the table, its name and who may hold it: the statement before it reads them, with no parameter, as one that has any keeps its snapshot until the next, and
 * with no lock on the table, which the drop of a leftover would wait for (indexRebuild.ts).
 */
export async function heldAsUpkeep(tx: Transaction, table: string): Promise<void> {
    await tx.execute(sql.raw(`SELECT pg_catalog.has_table_privilege('core.${table}', 'MAINTAIN')`));
    await tx.execute(sql`LOCK TABLE ONLY ${sql.identifier('core')}.${sql.identifier(table)} IN SHARE UPDATE EXCLUSIVE MODE`);
}

/** What a transaction that makes a Space says it is by, to whoever reads the locks: one of a kind of its own, which everyone is given at once. */
const MAKES_A_SPACE = sql.raw("pg_catalog.pg_try_advisory_xact_lock_shared('core.clusters'::pg_catalog.regclass::pg_catalog.oid::pg_catalog.int4, 0)");

/** The database a lock `l`, a row of pg_locks, is in is this one. */
const HERE = sql`l.database = (SELECT d.oid FROM pg_catalog.pg_database d WHERE d.datname = pg_catalog.current_database())`;

/** The sessions that are making a Space of this database, or waiting to: a select of their pid. */
const MAKING_A_SPACE: SQL = sql`SELECT l.pid FROM pg_catalog.pg_locks l WHERE l.locktype = 'advisory' AND l.classid = 'core.clusters'::pg_catalog.regclass AND l.objid = 0 AND l.objsubid = 2 AND ${HERE}`;

/**
 * The tables that a Space's making locks as it commits held by its transaction `tx`, before anything else of it but to say what it is, each waited for the milliseconds that `timeLeft` says
 * it still has.
 */
export async function heldForSpace(tx: Transaction, timeLeft: () => number): Promise<void> {
    for (const table of PARTITIONS_REFER_TO) {
        await tx.execute(sql`SELECT pg_catalog.set_config('lock_timeout', ${String(Math.max(1, Math.floor(timeLeft())))}, true), ${MAKES_A_SPACE}`);
        await heldAsUpkeep(tx, table);
    }
}

/**
 * The same tables locked by `tx` against whoever writes them, as its commit locks them to make the Space's partitions, before that commit locks the partitioned ones: whoever writes them takes
 * them all in this order, and deletes records before the passages that they rest on, which would take them by their key. A commit that met a stage between the two held what the stage was to ask
 * for next, and everybody else behind them, until Postgres ended one of the two as a deadlock.
 */
export async function lockedForPartitions(tx: Transaction): Promise<void> {
    const tables = PARTITIONS_REFER_TO.map((table) => sql`ONLY ${sql.identifier('core')}.${sql.identifier(table)}`);
    await tx.execute(sql`LOCK TABLE ${sql.join(tables, sql`, `)} IN SHARE ROW EXCLUSIVE MODE`);
}

const oids = (tables: readonly string[]): string => tables.map((table) => `'core.${table}'::pg_catalog.regclass`).join(', ');

/**
 * Whether a transaction of another's, begun `ms` milliseconds ago or more, is at a table which the commit of a Space's making locks, in a mode that it is not to share: in any at all where the table
 * is a partitioned one, and where the keys of the partitions refer to it, in any but a reader's. Another role's, whose beginning the service is not told, as a backup's, counts as begun long ago.
 */
const atItsTables = (ms: number): SQL => sql`SELECT EXISTS (SELECT 1 FROM pg_catalog.pg_locks l
    LEFT JOIN pg_catalog.pg_stat_activity a ON a.pid = l.pid AND a.xact_start > pg_catalog.clock_timestamp() - pg_catalog.make_interval(secs => ${sql.raw((ms / 1_000).toFixed(3))})
    WHERE a.pid IS NULL AND l.locktype = 'relation' AND l.granted AND ${HERE} AND l.pid <> pg_catalog.pg_backend_pid() AND (l.relation IN (${sql.raw(oids(Object.keys(PARTITIONED_BY)))})
        OR l.relation IN (${sql.raw(oids(PARTITIONS_REFER_TO))}) AND l.mode NOT IN ('AccessShareLock', 'RowShareLock'))) AS "there"`;

/**
 * Whoever has been at those tables for `ms` milliseconds or more waited for by `tx`, which holds them as the upkeep does, and in nobody's way: no lock is asked for meanwhile, so that nobody waits
 * behind it while a long search goes on, or a backup. Whether none is there any more; not where `timeLeft`, in milliseconds, is over.
 */
export async function othersGone(tx: Transaction, timeLeft: () => number, ms: number): Promise<boolean> {
    for (;;) {
        const [row] = await tx.execute<{ readonly there: boolean }>(atItsTables(ms));
        if (row?.there !== true) return true;
        if (timeLeft() <= 0) return false;
        await new Promise((resolve) => { setTimeout(resolve, LINE_LOOK_MS); });
        // A transaction keeps to its end what it has read of the sessions: given up, or whoever came since the first look would have a beginning that this one is not told.
        await tx.execute(sql`SELECT pg_catalog.pg_stat_clear_snapshot()`);
    }
}

/** Whether a vacuum of core's table `table` is one that a Space's making may wait for. */
export const sharedWithSpaces = (table: string): boolean => PARTITIONS_REFER_TO.includes(table);

/**
 * The longest that the upkeep lets the Spaces made one upon another go before its next target, from its first turn: as long as a request lasts (http/server.ts, REQUEST_DEADLINE_MS), so that whoever
 * waited for the target before has been made by then, or refused.
 */
export const SPACES_FIRST_MS = 20_000;

/** How long after its turn the upkeep looks at the line again: the next of a process is in it by then, and one that was refused a table is back. */
const LINE_LOOK_MS = 50;

/**
 * Before an upkeep of core's table `table` on `maintenance`, a client in no transaction: where the table is one that the makings of Spaces hold, its turn taken behind those in line, and
 * again until none is there or `longestMs` are over, since a process puts its makings in line a few at a time (creations.ts, placeInLine).
 */
export async function afterSpaces(maintenance: Database, table: string, longestMs: number = SPACES_FIRST_MS): Promise<void> {
    if (!sharedWithSpaces(table)) return;
    for (let until = Infinity; performance.now() < until;) {
        const [row] = await maintenance.execute<{ readonly inLine: boolean }>(sql`SELECT EXISTS (${MAKING_A_SPACE}) AS "inLine"`);
        if (row?.inLine !== true) return;
        await maintenance.transaction((tx) => heldAsUpkeep(tx, PARTITIONS_REFER_TO[0]!));
        until = Math.min(until, performance.now() + longestMs);
        await new Promise((resolve) => { setTimeout(resolve, LINE_LOOK_MS); });
    }
}

/**
 * Whether anybody waits for core's table `table`, which the session `pid` vacuums: a Space's making, or whoever asks for it in a mode that holds its writes behind; not another upkeep, which
 * waits for its turn. Where `cut`, the vacuum is cut short for them. Nobody does where the session holds the table no more; it is given no other statement until this has answered.
 */
export async function vacuumWaitedFor(db: Executor, pid: number, table: string, cut: boolean): Promise<boolean> {
    const rows = await db.execute(sql`WITH locks AS MATERIALIZED (
    SELECT l.pid, l.granted, l.mode FROM pg_catalog.pg_locks l WHERE l.locktype = 'relation' AND l.relation = pg_catalog.to_regclass(pg_catalog.format('core.%I', ${table}::pg_catalog.text))
        AND ${HERE}
)
SELECT CASE WHEN ${cut}::pg_catalog.bool THEN pg_catalog.pg_cancel_backend(h.pid) END AS cut
FROM (SELECT DISTINCT l.pid FROM locks l WHERE l.pid = ${pid} AND l.granted AND l.mode = 'ShareUpdateExclusiveLock') AS h
WHERE EXISTS (SELECT 1 FROM locks w WHERE NOT w.granted AND (w.mode <> 'ShareUpdateExclusiveLock' OR w.pid IN (${MAKING_A_SPACE})))`);
    return rows.length > 0;
}
