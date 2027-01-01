// upkeep -- part of the schema, which is the source. Edit the table here, then run ./tools/emit-ddl: services/core/db/ddl.sql is its
// rendering. What a deletion asks of the worker once it has committed, one row a table it wrote, a table of core, an index that kept whom it
// took or a Space's partitions, which every deletion's asks share -- a count of the asks, the count the last upkeep served, the newest asking transaction, and the asks a
// run serves with their newest transaction, fixed at its first claim, no snapshot older than which is left when it runs
// (repositories/upkeep.ts).

import { sql } from 'drizzle-orm';
import { bigint, check, index, integer, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { holds } from './columns.ts';
import { core } from './schemas.ts';

/**
 * What an upkeep serves: a table a deletion wrote, its root, whose reach by the keys' cascades is asked in turn, or the writer it took for good (upkeep.ts,
 * WRITER_TAKEN), whose indexes are; a table of core, vacuumed and analyzed, or an index of one, rebuilt; or a Space's partitions, by its key, its words' index
 * rebuilt first.
 */
export const UPKEEP_KINDS = ['root', 'table', 'space'] as const;

/**
 * The codes an upkeep is put off by, the last one kept on its row: a snapshot older than its asks, a statement past its bound, a lock its
 * own connection waited for past its bound (upkeepRunner.ts, UPKEEP_LOCK_MS), another, or an index a rebuild cut short left beside the one asked.
 */
export const UPKEEP_FAILURES = ['snapshot_held', 'statement_bound', 'lock_held', 'statement'] as const;

const list = (values: readonly string[]) => `(${values.map((v) => `'${v}'`).join(',')})`;

export const upkeepAsks = core.table("upkeep_asks", {
    kind: holds('closed', text("kind")).notNull(), // Half of the key: UPKEEP_KINDS.
    target: holds('key', text("target")).notNull(), // Half of the key: a name in core -- a root's, a table's to vacuum or an index's to rebuild --, a writer taken, or a Space's key, 32 lowercase hex.
    asked: bigint("asked", { mode: 'number' }).notNull().default(1), // The asks so far, one a deletion's transaction.
    served: bigint("served", { mode: 'number' }).notNull().default(0), // The asks the last upkeep served: due while below asked.
    madeId: uuid("made_id").notNull().default(sql`gen_random_uuid()`), // The row's making, drawn at its first ask and kept by every ask after: a row gone once served whole is made again by a later ask, its counts from 1, under another, so that an erasure reads its own ask against its own row (repositories/upkeep.ts, upkeepOwed).
    horizon: bigint("horizon", { mode: 'number' }).notNull(), // The newest asking transaction, pg_current_xact_id, in 64 bits: what a run's first claim fixes as the run's horizon.
    runAsked: bigint("run_asked", { mode: 'number' }), // The asks its run serves: asked as the run's first claim read it, kept while the run is put off or its lease is taken over, none between runs; an ask made since waits for the next run (repositories/upkeep.ts, claimUpkeep).
    runHorizon: bigint("run_horizon", { mode: 'number' }), // The newest transaction of those asks, horizon as that claim read it, fixed with them: the run waits for every snapshot older than it, whatever is asked since.
    availableAt: timestamp("available_at", { withTimezone: true, mode: 'date' }).notNull().default(sql`now()`), // When a runner may take it: its ask, an attempt's pause after it, or its last run's end, behind every target due before.
    attempts: integer("attempts").notNull().default(0), // The attempts put off since the last served, each counted when it ends.
    lastFailure: holds('closed', text("last_failure")), // What put the last attempt off (UPKEEP_FAILURES), none since the last served.
    leaseId: uuid("lease_id"), // The lease of the runner that holds it: one whose lease was taken over writes nothing.
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true, mode: 'date' }), // When the lease ends: past it another runner takes it.
}, (t) => [
    primaryKey({ name: "upkeep_asks_pk", columns: [t.kind, t.target] }), // One row a table, an index or a Space, whatever its deletions.
    index("upkeep_asks_due_idx").on(t.availableAt).where(sql`asked > served`), // The runner's claim: the rows due, the oldest first.
    check("upkeep_asks_kind_enum", sql.raw(`kind IN ${list(UPKEEP_KINDS)}`)), // UPKEEP_KINDS, written from it.
    check("upkeep_asks_target_chk", sql`(kind IN ('root', 'table') AND target ~ '^[a-z][a-z0-9_]{0,62}$') OR (kind = 'space' AND target ~ '^[a-f0-9]{32}$')`), // A table's name, an index's or a writer taken's, or a Space's key.
    check("upkeep_asks_counts_chk", sql`served >= 0 AND served <= asked AND attempts >= 0`), // An upkeep serves no ask not made.
    check("upkeep_asks_run_chk", sql`(run_asked IS NULL) = (run_horizon IS NULL) AND (run_asked IS NULL OR (run_asked > served AND run_asked <= asked))`), // A run's asks and their horizon together, asks made and not served.
    check("upkeep_asks_failure_chk", sql.raw(`last_failure IS NULL OR last_failure IN ${list(UPKEEP_FAILURES)}`)), // UPKEEP_FAILURES, written from it.
    check("upkeep_asks_lease_chk", sql`(lease_id IS NULL) = (lease_expires_at IS NULL)`), // A lease and its end together.
]);
