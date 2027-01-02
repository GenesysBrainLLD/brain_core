// The indexes of core that keep who wrote a row past the row: an account, or an app's end user, whom a deletion took for good. Which they are is read
// off the schema's own declarations, the columns that may hold one (schema/columns.ts, WRITER_KINDS; schema/declared.ts), and off the catalog, the indexes whose key
// reads such a column, of the tables that deletion took rows from, its roots' reach by the keys' cascades: no list is kept, and an index added to one of them is
// among them. A document's deletion asks none: whoever wrote it is there.
//
// They are rebuilt in rounds, one a day at the most, since a round reads and writes them whole: begun at the first deletion that takes a writer, or ROUND_MS after the last
// began, for every such deletion by then, one that comes while it runs being the next one's. A round is its indexes' rows among the upkeep's asks (upkeep.ts), each gone once it is
// rebuilt (indexRebuild.ts), and a row a writer, which counts the deletions a round has begun for: made in one transaction, so that a worker that ends loses none and
// begins no other. How many such deletions there have been is read off the asks of their roots, which every release counts, so that those a release that rebuilds nothing made,
// before this one or beside it, are among them.

import { sql, type SQL } from 'drizzle-orm';
import type { Database, Executor } from '../../../../packages/db/src/index.ts';
import { WRITER_KINDS } from '../schema/columns.ts';
import { columnsHolding, type DeclaredColumn } from '../schema/declared.ts';
import { ACCOUNT_ROOTS } from './accountErasure.ts';
import { isLeftover } from './indexRebuild.ts';
import { DOCUMENT_ROOTS } from './storeErasure.ts';
import { dueAt, NO_END_USER_TAKEN, REACHED } from './upkeep.ts';
import { WRITER_ROOTS } from './writerRows.ts';

/** How long after a round began the next may, whatever is asked meanwhile. */
export const ROUND_MS = 24 * 60 * 60_000;

/**
 * A writer, by the name of its row: the columns that may hold one; the roots of the tables its deletion takes rows from; and the roots its deletions are counted by, each with what
 * an ask of it counts. An account's erasure alone asks the tables of an account. An app's end user goes by her own deletion, or with her project's, each of which counts at its last step, and
 * says that it has taken none where it asks before. A project's counts whether it had an end user or none: the step that takes them may have been of a worker of a release that says nothing.
 */
const WRITERS: Readonly<Record<string, { readonly columns: readonly DeclaredColumn[]; readonly roots: readonly string[]; readonly counts: Readonly<Record<string, number>> }>> = {
    account: { columns: columnsHolding(WRITER_KINDS.account), roots: [...WRITER_ROOTS, ...DOCUMENT_ROOTS, ...ACCOUNT_ROOTS], counts: { [ACCOUNT_ROOTS[0]!]: 1 } },
    end_user: { columns: columnsHolding(WRITER_KINDS.endUser), roots: [...WRITER_ROOTS, ...DOCUMENT_ROOTS, 'end_users'], counts: { end_users: 1, projects: 1, [NO_END_USER_TAKEN]: -1 } },
};

/** What an ask of each root counts, a writer at a time. */
const COUNTED = Object.entries(WRITERS).flatMap(([writer, { counts }]) => Object.entries(counts).map(([root, one]) => ({ writer, root, one })));

/** Lists of one length as the rows of as many columns. */
const beside = (...lists: ReadonlyArray<readonly string[]>): SQL =>
    sql`ROWS FROM (${sql.join(lists.map((list) => sql`pg_catalog.unnest(${sql.param(list)}::pg_catalog.text[])`), sql`, `)})`;

/**
 * Two CTEs: `taken`, each writer with the deletions that took one so far, and whether the tables of each have been asked; and `owed`, the writers a deletion took one of since
 * the last round began.
 */
const TAKEN = sql`taken AS (
    SELECT c.writer, COALESCE(pg_catalog.sum(c.one::pg_catalog.int4 * r.asked), 0)::pg_catalog.int8 AS deletions, COALESCE(pg_catalog.bool_and(r.served = r.asked), true) AS reached
    FROM ${beside(COUNTED.map((c) => c.writer), COUNTED.map((c) => c.root), COUNTED.map((c) => String(c.one)))} AS c(writer, root, one)
    LEFT JOIN core.upkeep_asks r ON r.kind = 'root' AND r.target = c.root GROUP BY c.writer
),
owed AS (
    SELECT t.writer FROM taken t LEFT JOIN core.upkeep_asks d ON d.kind = 'round' AND d.target = t.writer WHERE t.deletions > COALESCE(d.asked, 0)
)`;

/**
 * A deletion that took a writer waits for a round, and the tables of every such deletion are asked by then: their vacuums, which take what the writer wrote, come before the indexes, and no
 * ask made since does.
 */
const WAITED_FOR = sql`EXISTS (SELECT 1 FROM owed) AND (SELECT pg_catalog.bool_and(t.reached) FROM taken t)`;

/** At `at`, a round's instant that a worker whose clock was wrong set: a day further ahead than any other may be. No round waits for it. */
const setAhead = (round: string, at: number): SQL => sql`${sql.raw(round)}.available_at > ${dueAt(at + 2 * ROUND_MS)}`;

/** The instant the next round may begin, as `at` is now, epoch milliseconds, long past where none has; none where no deletion waits for one. */
export async function nextRound(db: Executor, at: number): Promise<number | null> {
    const [row] = await db.execute<{ due: string | null }>(sql`WITH ${TAKEN}
SELECT (SELECT COALESCE(pg_catalog.max(d.available_at), 'epoch'::pg_catalog.timestamptz) FROM core.upkeep_asks d WHERE d.kind = 'round' AND NOT ${setAhead('d', at)})::pg_catalog.text AS due
WHERE ${WAITED_FOR}`);
    return row?.due == null ? null : new Date(row.due).getTime();
}

/**
 * A round begun at `at`, where one is due: every deletion that took a writer so far counted, the next one's instant set, and each index that may keep a writer of a deletion no round
 * had begun for asked, due at `at`, its horizon this transaction. Of two workers at once the second waits for the first, and begins none.
 */
export async function beginRound(db: Database, at: number): Promise<void> {
    const due = await nextRound(db, at);
    if (due === null || due > at) return;
    await db.transaction(async (tx) => {
        const begun = await tx.execute<{ writer: string }>(sql`WITH ${TAKEN},
begun AS (
    INSERT INTO core.upkeep_asks AS a (kind, target, asked, served, horizon, available_at)
    SELECT 'round', t.writer, t.deletions, t.deletions, pg_catalog.pg_current_xact_id()::pg_catalog.text::pg_catalog.int8, ${dueAt(at + ROUND_MS)} FROM taken t
    WHERE ${WAITED_FOR} ORDER BY t.writer
    ON CONFLICT (kind, target) DO UPDATE SET asked = excluded.asked, served = excluded.served, horizon = excluded.horizon, available_at = excluded.available_at
        WHERE a.available_at <= ${dueAt(at)} OR ${setAhead('a', at)}
    RETURNING a.target
)
SELECT b.target AS writer FROM begun b JOIN owed o ON o.writer = b.target ORDER BY 1`);
        for (const { writer } of begun) await askWriterIndexes(tx, writer, at);
    });
}

/**
 * The indexes that may keep the writer `writer`, each asked of the round begun at `at`: of the tables its deletions' roots reach, each whose key, or the expression it is made
 * of, reads a column that may hold one; none that a rebuild left beside another. One that another writer, or a round before, still waits for serves both: its horizon the newer, its
 * asks counted both as asked and as served, as a release that knows no round must find them (schema/upkeep.ts), and a rebuild that began before this one ends it for neither. It is due at `at`
 * then, whatever it was put off to.
 */
async function askWriterIndexes(tx: Executor, writer: string, at: number): Promise<void> {
    const { columns, roots } = WRITERS[writer]!;
    await tx.execute(sql`WITH RECURSIVE ${REACHED(sql`k.relname = ANY (${sql.param(roots)}::pg_catalog.text[])`)},
says AS (SELECT * FROM ${beside(columns.map((c) => c.table), columns.map((c) => c.column))} AS w(tab, col))
INSERT INTO core.upkeep_asks AS a (kind, target, served, horizon, available_at)
SELECT DISTINCT 'index', x.relname::pg_catalog.text, 1, pg_catalog.pg_current_xact_id()::pg_catalog.text::pg_catalog.int8, ${dueAt(at)} FROM reached r
JOIN pg_catalog.pg_class t ON t.oid = r.rel JOIN pg_catalog.pg_index i ON i.indrelid = t.oid JOIN pg_catalog.pg_class x ON x.oid = i.indexrelid
JOIN says s ON s.tab = t.relname JOIN pg_catalog.pg_attribute c ON c.attrelid = t.oid AND c.attname = s.col
WHERE NOT ${isLeftover(sql`x`, sql`i`)} AND (c.attnum = ANY (i.indkey::pg_catalog.int2[])
    OR (i.indexprs IS NOT NULL AND EXISTS (SELECT 1 FROM pg_catalog.pg_depend d WHERE d.classid = 'pg_catalog.pg_class'::pg_catalog.regclass AND d.objid = x.oid
        AND d.refclassid = 'pg_catalog.pg_class'::pg_catalog.regclass AND d.refobjid = t.oid AND d.refobjsubid = c.attnum)))
ORDER BY 2
ON CONFLICT (kind, target) DO UPDATE SET asked = a.asked + 1, served = a.served + 1, horizon = excluded.horizon, available_at = excluded.available_at`);
}
