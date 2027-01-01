// The indexes of core that keep who wrote a row past the row: an account, or an app's end user, whom a deletion took for good. Which they are is read
// off the schema's own declarations, the columns that may hold one (schema/columns.ts, WRITER_KINDS), and off the catalog, the indexes whose key
// reads such a column, of the tables that deletion took rows from, its roots' reach by the keys' cascades: no list is kept, and an index added to one of them is
// among them. Each is asked of the upkeep by its own name and rebuilt (indexRebuild.ts). A document's deletion asks none: whoever wrote it is there.

import { is, sql, type SQL } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import type { Executor } from '../../../../packages/db/src/index.ts';
import { kindOf, WRITER_KINDS } from '../schema/columns.ts';
import * as schema from '../schema/index.ts';
import { ACCOUNT_ROOTS } from './accountErasure.ts';
import { isLeftover } from './indexRebuild.ts';
import { DOCUMENT_ROOTS } from './storeErasure.ts';
import { ASKED_AGAIN, dueAt, REACHED, WRITER_TAKEN, type UpkeepClaim } from './upkeep.ts';
import { WRITER_ROOTS } from './writerRows.ts';

type Column = { readonly table: string; readonly column: string };

/** The columns of the schema declared of one of `kinds`, each with its table. */
const columnsOf = (kinds: readonly unknown[]): readonly Column[] => Object.values(schema).filter((value) => is(value, PgTable)).flatMap((value) => {
    const { name, columns } = getTableConfig(value);
    return columns.filter((column) => kinds.includes(kindOf(column))).map((column) => ({ table: name, column: column.name }));
});

/**
 * A writer taken, by the root its deletion asks the upkeep of (upkeep.ts, WRITER_TAKEN): the columns that may hold one; the roots of the tables that deletion
 * took rows from; and the roots a release before these asked where such a deletion may have been made: an account's erasure and any other person's alike, an
 * end user's deletion, and a project's, whose apps' end users went with it.
 */
const TAKEN: Readonly<Record<string, { readonly columns: readonly Column[]; readonly roots: readonly string[]; readonly before: readonly string[] }>> = {
    [WRITER_TAKEN.account]: { columns: columnsOf(WRITER_KINDS.account), roots: [...WRITER_ROOTS, ...DOCUMENT_ROOTS, ...ACCOUNT_ROOTS], before: ACCOUNT_ROOTS },
    [WRITER_TAKEN.endUser]: { columns: columnsOf(WRITER_KINDS.endUser), roots: [...WRITER_ROOTS, ...DOCUMENT_ROOTS, 'end_users'], before: ['end_users', 'projects'] },
};

/** Two lists of one length as the rows of two columns. */
const beside = (left: readonly string[], right: readonly string[]): SQL =>
    sql`ROWS FROM (pg_catalog.unnest(${sql.param(left)}::pg_catalog.text[]), pg_catalog.unnest(${sql.param(right)}::pg_catalog.text[]))`;

/** Whether `claim` is a writer's taken, whose reach is the indexes that keep them rather than the tables its name reaches. */
export const ofAWriter = (claim: UpkeepClaim): boolean => claim.kind === 'root' && claim.target in TAKEN;

/**
 * The indexes that keep whom the deletions `claim` serves took, each asked as a target of its own at the claim's horizon, due at it: of the tables those
 * deletions' roots reach, each whose key, or the expression it is made of, reads a column that may hold such a writer; none that a rebuild left beside another.
 */
export async function askWriterIndexes(db: Executor, claim: UpkeepClaim): Promise<void> {
    const { columns, roots } = TAKEN[claim.target]!;
    await db.execute(sql`WITH RECURSIVE ${REACHED(sql`k.relname = ANY (${sql.param(roots)}::pg_catalog.text[])`)},
says AS (SELECT * FROM ${beside(columns.map((c) => c.table), columns.map((c) => c.column))} AS w(tab, col))
INSERT INTO core.upkeep_asks AS a (kind, target, horizon, available_at)
SELECT DISTINCT 'table', x.relname::pg_catalog.text, ${claim.horizon}::pg_catalog.int8, ${dueAt(claim.at)} FROM reached r
JOIN pg_catalog.pg_class t ON t.oid = r.rel JOIN pg_catalog.pg_index i ON i.indrelid = t.oid JOIN pg_catalog.pg_class x ON x.oid = i.indexrelid
JOIN says s ON s.tab = t.relname JOIN pg_catalog.pg_attribute c ON c.attrelid = t.oid AND c.attname = s.col
WHERE t.relkind = 'r' AND NOT t.relispartition AND NOT ${isLeftover(sql`x`, sql`i`)} AND (c.attnum = ANY (i.indkey::pg_catalog.int2[])
    OR (i.indexprs IS NOT NULL AND EXISTS (SELECT 1 FROM pg_catalog.pg_depend d WHERE d.classid = 'pg_catalog.pg_class'::pg_catalog.regclass AND d.objid = x.oid
        AND d.refclassid = 'pg_catalog.pg_class'::pg_catalog.regclass AND d.refobjid = t.oid AND d.refobjsubid = c.attnum)))
ORDER BY 2
${ASKED_AGAIN}`);
}

/**
 * The writers taken before a release asked for these indexes, asked once a database: each root of WRITER_TAKEN no row holds yet given its row, an ask to serve
 * where the asks the releases before left say that such a deletion may have been made, and none where none was. The row is what says that it is done.
 */
export async function askWritersTakenBefore(db: Executor): Promise<void> {
    const taken = Object.entries(TAKEN).flatMap(([target, { before }]) => before.map((root) => ({ target, root })));
    await db.execute(sql`INSERT INTO core.upkeep_asks (kind, target, horizon, served)
SELECT 'root', t.target, pg_catalog.pg_current_xact_id()::pg_catalog.text::pg_catalog.int8, CASE WHEN pg_catalog.count(b.target) > 0 THEN 0 ELSE 1 END
FROM ${beside(taken.map((t) => t.target), taken.map((t) => t.root))} AS t(target, root)
LEFT JOIN core.upkeep_asks b ON b.kind = 'root' AND b.target = t.root
GROUP BY t.target ORDER BY t.target
ON CONFLICT (kind, target) DO NOTHING`);
}
