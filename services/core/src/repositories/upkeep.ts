// The upkeep a deletion, or a person's erasure, asks of the worker once it has committed (core.upkeep_asks): each table of core whose
// rows it took or rewrote vacuumed with its indexes cleaned and analyzed, and each Space whose partitions it touched with its words' index
// rebuilt first, so that no index entry, no statistic and no word of the index keeps what it took. A VACUUM left to choose skips the
// indexes where few rows died and passes a pinned page's dead versions: every one cleans them and waits for the pin (UPKEEP_VACUUM); none
// under a snapshot older than the asks, which keeps them (snapshotsBefore). An ask names its roots, the tables it wrote, and the worker
// reads off the catalog the tables their deletes reach by the keys' cascades and asks them, off the request, whose cost a catalog of many
// Spaces' partitions would grow; a Space's partitions are left to its own ask. A deletion that takes whoever wrote the rows names them too
// (WRITER_TAKEN), and the worker asks each index whose key says who wrote, rebuilt as no VACUUM clears it (writerIndexes.ts). One row a
// target, every ask counted on it, its making drawn once; a run serves the asks its first claim read, their count and newest transaction
// kept on the row while it is put off, so that no ask made since holds it; a target asked during its run due again behind every target due
// at its end; a Space's row gone once every ask of it is served, the upkeep of this table asked with it, so that none of its dead versions,
// index entries or statistics keeps the Space's key.

import { sql, type SQL } from 'drizzle-orm';
import type { Database, Executor } from '../../../../packages/db/src/index.ts';
import { spaceKeyOf } from '../search/lexical.ts';
import type { UPKEEP_FAILURES, UPKEEP_KINDS } from '../schema/upkeep.ts';
import { rebuildIndex } from './indexRebuild.ts';
import { postgresError, putOffBy } from './postgresError.ts';
import { cleanPartitions, rebuildLexicons, snapshotsBefore, UPKEEP_VACUUM } from './spaceLexicons.ts';

/** The channel the upkeep's runner listens on: an ask's statement notifies it at its deletion's commit. */
export const UPKEEP_CHANNEL = 'core_upkeep';

/**
 * The root a deletion asks beside its tables where it took, for good, whoever wrote their rows: an account, by an erasure, or an app's end user. No table is
 * named so (writerIndexes.test.ts); its reach is the indexes that keep them (writerIndexes.ts). Past its tables' names in the order the roots are served in, so
 * that each of those is vacuumed first.
 */
export const WRITER_TAKEN = { account: 'writer_account', endUser: 'writer_end_user' } as const;

/**
 * What a deletion asks: the tables it wrote, each with every table a delete of its rows reaches by cascade, and the writer it took (WRITER_TAKEN); and the
 * Spaces whose partitions it touched.
 */
export type UpkeepAsked = { readonly roots: readonly string[]; readonly spaces: ReadonlyArray<{ readonly projectId: string; readonly clusterId: string }> };

/** A target asked again: one more ask, the newer horizon, its making and its run's asks kept; a target all served due at once again, any other keeping its instant. */
export const ASKED_AGAIN = sql`ON CONFLICT (kind, target) DO UPDATE SET asked = a.asked + 1, horizon = greatest(a.horizon, excluded.horizon),
        available_at = CASE WHEN a.served >= a.asked THEN excluded.available_at ELSE a.available_at END`;

/**
 * An upkeep's ask as a CTE `upkeep_asked` of its deletion's last statement, its rows taken last, after the CTE `after` of it ends where one is: its roots
 * and Spaces, its horizon the asking transaction; the column that notifies the runner; and its asks of Spaces as JSON, each Space's key, its row's
 * making and the row's asks counted with this one, which upkeepOwed reads.
 */
export function upkeepAsk(asked: UpkeepAsked, after?: SQL): { readonly cte: SQL; readonly told: SQL; readonly spaces: SQL } {
    const keys = [...new Set(asked.spaces.map((s) => spaceKeyOf(s.projectId, s.clusterId)))].sort();
    const roots = [...new Set(asked.roots)].sort();
    const first = after === undefined ? sql`` : sql`, (SELECT pg_catalog.count(*) FROM ${after}) AS f`;
    return {
        cte: sql`upkeep_targets AS (
    SELECT 'root'::pg_catalog.text AS kind, r.target FROM pg_catalog.unnest(${sql.param(roots)}::pg_catalog.text[]) AS r(target)
    UNION ALL SELECT 'space', s.key FROM pg_catalog.unnest(${sql.param(keys)}::pg_catalog.text[]) AS s(key)
),
upkeep_asked AS (
    INSERT INTO core.upkeep_asks AS a (kind, target, horizon)
    SELECT u.kind, u.target, pg_catalog.pg_current_xact_id()::pg_catalog.text::pg_catalog.int8 FROM upkeep_targets u ${first} ORDER BY u.kind, u.target
    ${ASKED_AGAIN}
    RETURNING a.kind, a.target, a.made_id, a.asked
)`,
        told: sql`(SELECT pg_catalog.count(*) FROM (SELECT pg_catalog.pg_notify(${UPKEEP_CHANNEL}, '') FROM (SELECT 1 FROM upkeep_asked LIMIT 1) AS one) AS n)`,
        spaces: sql`(SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('target', u.target, 'made', u.made_id, 'asked', u.asked) ORDER BY u.target),
        '[]'::pg_catalog.jsonb) FROM upkeep_asked u WHERE u.kind = 'space')`,
    };
}

/**
 * Whether an ask of `asks`, upkeepAsk's `spaces` as kept, waits for its upkeep: its row of that making still there and served below that count.
 * The claim that fixed a run's count reaching it read the row after the ask's commit -- the ask holds the row to it, and claimUpkeep skips a held
 * row --, so that run waited for every snapshot older; a row gone was served whole, that count among its asks. An ask made since is none.
 */
export function upkeepOwed(asks: SQL): SQL {
    return sql`EXISTS (SELECT 1 FROM pg_catalog.jsonb_to_recordset(${asks}) AS k(target pg_catalog.text, made pg_catalog.uuid, asked pg_catalog.int8)
    JOIN core.upkeep_asks a ON a.kind = 'space' AND a.target = k.target AND a.made_id = k.made WHERE a.served < k.asked)`;
}

/** An upkeep's ask as a statement of its own, the last of its deletion's transaction, with what its caller carries `beside` it: how many targets it asked. */
export async function askUpkeep(tx: Executor, asked: UpkeepAsked, beside: SQL | null = null): Promise<number> {
    const ask = upkeepAsk(asked);
    const [row] = await tx.execute<{ asked: number }>(sql`WITH ${ask.cte}${beside === null ? sql`` : sql`, ${beside}`}
SELECT (SELECT pg_catalog.count(*) FROM upkeep_asked)::pg_catalog.int4 AS "asked", ${ask.told} AS "told"`);
    return row?.asked ?? 0;
}

/**
 * An upkeep a runner holds: its target, and whether it is an index, to be rebuilt; the asks its run serves and their newest transaction, no snapshot
 * older than which may be left -- both as the run's first claim read them --, its attempts so far, and the instant it was claimed at, which a root's
 * reach is due at.
 */
export type UpkeepClaim = {
    readonly kind: typeof UPKEEP_KINDS[number]; readonly at: number; readonly target: string; readonly index: boolean; readonly asked: number; readonly horizon: string;
    readonly attempts: number; readonly leaseId: string;
};

const iso = (at: number): string => new Date(at).toISOString();

/** An instant, epoch milliseconds, as a statement writes one. */
export const dueAt = (at: number): SQL => sql`${iso(at)}::pg_catalog.timestamptz`;

/** Whether the ask `ask`, a row of the asks by its name in the statement, names an index of core, by the catalog: a table and an index have no name in common. */
const anIndex = (ask: string): SQL => sql.raw(`(${ask}.kind = 'table' AND EXISTS (SELECT 1 FROM pg_catalog.pg_class x
        WHERE x.relnamespace = 'core'::pg_catalog.regnamespace AND x.relname = ${ask}.target AND x.relkind = 'i'))`);

/**
 * The due upkeep asked longest ago that no runner holds, taken under the lease `leaseId` to `at + leaseMs`, with the asks its run serves: the
 * count and the newest asking transaction its first claim read, kept by a claim after a put-off or a lease taken over; of an index, every ask made so
 * far, its rebuild waiting for none of their snapshots. No index while a runner holds another: of two rebuilds of one table at once Postgres ends the
 * one it finds waiting, as a deadlock, and leaves its index beside. The indexes' rows are locked to read that, so that of two runners that claim at once
 * the second reads what the first has taken. None where none is due.
 */
export async function claimUpkeep(db: Executor, at: number, leaseId: string, leaseMs: number): Promise<UpkeepClaim | null> {
    const [row] = await db.execute<{ kind: UpkeepClaim['kind']; target: string; index: boolean; asked: string; horizon: string; attempts: number }>(sql`UPDATE core.upkeep_asks a
    SET lease_id = ${leaseId}::pg_catalog.uuid, lease_expires_at = ${iso(at + leaseMs)}::pg_catalog.timestamptz,
        run_asked = CASE WHEN a.run_asked IS NULL OR ${anIndex('a')} THEN a.asked ELSE a.run_asked END,
        run_horizon = CASE WHEN a.run_horizon IS NULL OR ${anIndex('a')} THEN a.horizon ELSE a.run_horizon END
    WHERE (a.kind, a.target) = (SELECT d.kind, d.target FROM core.upkeep_asks d
        WHERE d.asked > d.served AND d.available_at <= ${iso(at)}::pg_catalog.timestamptz
            AND (d.lease_expires_at IS NULL OR d.lease_expires_at <= ${iso(at)}::pg_catalog.timestamptz)
            AND NOT (${anIndex('d')} AND EXISTS (
                WITH indexes AS (SELECT r.lease_expires_at FROM core.upkeep_asks r WHERE ${anIndex('r')} ORDER BY r.target FOR UPDATE)
                SELECT 1 FROM indexes WHERE indexes.lease_expires_at > ${iso(at)}::pg_catalog.timestamptz))
        ORDER BY d.available_at, d.kind, d.target LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING a.kind, a.target, ${anIndex('a')} AS index, a.run_asked::pg_catalog.text AS asked, a.run_horizon::pg_catalog.text AS horizon, a.attempts`);
    return row === undefined ? null : { kind: row.kind, at, target: row.target, index: row.index, asked: Number(row.asked), horizon: row.horizon, attempts: row.attempts, leaseId };
}

/** The lease of `claim` held to `until`, renewed while its run lasts: whether it still held the target; nothing where another runner took it. */
export async function renewUpkeep(db: Executor, claim: UpkeepClaim, until: number): Promise<boolean> {
    const rows = await db.execute(sql`UPDATE core.upkeep_asks SET lease_expires_at = ${iso(until)}::pg_catalog.timestamptz
    WHERE kind = ${claim.kind} AND target = ${claim.target} AND lease_id = ${claim.leaseId}::pg_catalog.uuid RETURNING 1 AS held`);
    return rows.length > 0;
}

/**
 * The upkeep served, one statement, at `at`: a Space's row whose every ask the claim served goes, and this table's upkeep is asked, due at `at`,
 * told at its commit, for the row's dead versions, index entries and statistics; any other row counts its run's asks served and lets them go, one
 * asked meanwhile, which the delete waits for, keeping it due again at `at` behind every target due before. Nothing where another runner took its lease.
 */
export async function endUpkeep(db: Executor, claim: UpkeepClaim, at: number): Promise<void> {
    const held = sql`kind = ${claim.kind} AND target = ${claim.target} AND lease_id = ${claim.leaseId}::pg_catalog.uuid`;
    await db.execute(sql`WITH gone AS (DELETE FROM core.upkeep_asks WHERE ${held} AND kind = 'space' AND asked = ${claim.asked}::pg_catalog.int8 RETURNING 1),
asks_upkept AS (
    INSERT INTO core.upkeep_asks AS a (kind, target, horizon, available_at)
    SELECT 'table', 'upkeep_asks', pg_catalog.pg_current_xact_id()::pg_catalog.text::pg_catalog.int8, ${iso(at)}::pg_catalog.timestamptz FROM (SELECT 1 FROM gone LIMIT 1) AS one
    ${ASKED_AGAIN}
    RETURNING 1
),
ended AS (
    UPDATE core.upkeep_asks SET served = greatest(served, ${claim.asked}::pg_catalog.int8), available_at = ${iso(at)}::pg_catalog.timestamptz, attempts = 0,
        last_failure = NULL, lease_id = NULL, lease_expires_at = NULL, run_asked = NULL, run_horizon = NULL
    WHERE ${held} AND NOT EXISTS (SELECT 1 FROM gone)
    RETURNING 1
)
SELECT (SELECT pg_catalog.count(*) FROM (SELECT pg_catalog.pg_notify(${UPKEEP_CHANNEL}, '') FROM asks_upkept) AS n) AS told`);
}

/** The upkeep put off by `failure`, due again at `availableAt`, its lease let go, its run's asks kept for its next claim; nothing where another runner took it. */
export async function releaseUpkeep(db: Executor, claim: UpkeepClaim, failure: typeof UPKEEP_FAILURES[number], availableAt: number): Promise<void> {
    await db.execute(sql`UPDATE core.upkeep_asks SET attempts = attempts + 1, last_failure = ${failure}, available_at = ${iso(availableAt)}::pg_catalog.timestamptz,
    lease_id = NULL, lease_expires_at = NULL
    WHERE kind = ${claim.kind} AND target = ${claim.target} AND lease_id = ${claim.leaseId}::pg_catalog.uuid`);
}

/** The earliest instant an upkeep is due, its lease's end where one holds it, and an index's the end of any index's; none where every ask is served. */
export async function nextUpkeepDue(db: Executor): Promise<number | null> {
    const [row] = await db.execute<{ due: string | null }>(sql`SELECT pg_catalog.min(greatest(a.available_at, coalesce(a.lease_expires_at, a.available_at),
        CASE WHEN ${anIndex('a')} THEN (SELECT pg_catalog.max(r.lease_expires_at) FROM core.upkeep_asks r WHERE ${anIndex('r')}) END))::pg_catalog.text AS due
    FROM core.upkeep_asks a WHERE a.asked > a.served`);
    return row?.due == null ? null : new Date(row.due).getTime();
}

/**
 * What an upkeep's run came to: served, or put off by a snapshot older than its asks -- for a Space, than the leftover index of a rebuild cut short
 * its tidy kept; for an index, than its rebuild, or a transaction that holds its table --, a statement past its bound, a lock held, or, for an index,
 * what a rebuild cut short left beside it, which the schema's step drops at the next start.
 */
export type UpkeepRun = 'served' | 'snapshot_held' | 'statement_bound' | 'lock_held' | 'statement';

/** The tables of core a delete of a row of the roots `named`, a predicate on pg_class `k`, reaches by the keys' cascades, the roots' own among them: a CTE, recursive. */
export const REACHED = (named: SQL): SQL => sql`reached(rel) AS (
    SELECT k.oid FROM pg_catalog.pg_class k WHERE k.relnamespace = 'core'::pg_catalog.regnamespace AND ${named}
    UNION
    SELECT c.conrelid FROM pg_catalog.pg_constraint c JOIN reached r ON c.confrelid = r.rel
    WHERE c.contype = 'f' AND c.confdeltype IN ('c', 'n') AND c.conparentid = 0
)`;

/**
 * A root's reach asked at its horizon, due at its claim: every table of core its deletes reach by the keys' cascades, read off the catalog --
 * the root's own among them, never a partition, whose Space's ask is its own --, each a target of its own, one ask more where one is.
 */
async function askReach(db: Executor, claim: UpkeepClaim): Promise<void> {
    await db.execute(sql`WITH RECURSIVE ${REACHED(sql`k.relname = ${claim.target}::pg_catalog.text`)}
INSERT INTO core.upkeep_asks AS a (kind, target, horizon, available_at)
SELECT 'table', k.relname::pg_catalog.text, ${claim.horizon}::pg_catalog.int8, ${dueAt(claim.at)} FROM reached r
JOIN pg_catalog.pg_class k ON k.oid = r.rel WHERE k.relkind = 'r' AND NOT k.relispartition ORDER BY 2
${ASKED_AGAIN}`);
}

/**
 * The upkeep's own bounds set on its session, a connection of its own (process/settings.ts, connectMaintenance), one statement before each
 * run: never at the connection's start, which a pooler counts every client's the same as (deploy/kubernetes/pooler.ini), its reset taking
 * them back once the connection is gone.
 */
export async function boundMaintenance(maintenance: Database, bounds: { readonly statementTimeoutMs: number; readonly lockTimeoutMs: number }): Promise<void> {
    await maintenance.execute(sql`SELECT pg_catalog.set_config('statement_timeout', ${String(bounds.statementTimeoutMs)}, false),
        pg_catalog.set_config('lock_timeout', ${String(bounds.lockTimeoutMs)}, false)`);
}

/**
 * The upkeep `claim` holds, on the maintenance's client `maintenance`: a root's reach asked; an index rebuilt (indexRebuild.ts); once no snapshot older
 * than its asks is there, a table vacuumed by the upkeep's vacuum (UPKEEP_VACUUM), or a Space's words' index rebuilt and its two partitions so vacuumed;
 * a table, an index or a Space gone since served; a lock held (55P03), a statement past its bound, or a transaction older than a Space's kept leftover
 * put off.
 */
export async function runUpkeep(maintenance: Database, claim: UpkeepClaim): Promise<UpkeepRun> {
    if (claim.kind === 'root') {
        await askReach(maintenance, claim);
        return 'served';
    }
    if (!claim.index && await snapshotsBefore(maintenance, claim.horizon)) return 'snapshot_held';
    try {
        if (claim.index) {
            const rebuild = await rebuildIndex(maintenance, claim.target);
            if (rebuild === 'others_held') return 'snapshot_held';
            if (rebuild === 'leftover') return 'statement';
        } else if (claim.kind === 'space') {
            const rebuild = await rebuildLexicons(maintenance, [claim.target]);
            if (rebuild.putOff.length > 0) return 'snapshot_held';
            if (rebuild.held.length > 0) return 'statement_bound';
            if ((await cleanPartitions(maintenance, [claim.target])).held.length > 0) return 'statement_bound';
        } else {
            await maintenance.execute(sql`${UPKEEP_VACUUM} ${sql.identifier('core')}.${sql.identifier(claim.target)}`);
        }
        return 'served';
    } catch (error) {
        const code = postgresError(error)?.code;
        if (code === '42P01') return 'served';
        const by = putOffBy(code);
        if (by === 'statement') throw error;
        return by;
    }
}
