// A list a statement compares a column with, bound as one parameter: the stages' writer's (documentStages.ts), the erasure's
// (storeErasure.ts) and the stores' reads' (storeReads.ts), one copy of the fragment for all. A parameter an element would make a text
// of every length, each kept by a connection that prepares, and a list of 65,534 ids a statement the driver refuses.

import { sql, type AnyColumn, type SQL } from 'drizzle-orm';

/**
 * A list as one parameter, `column = ANY($n::pg_catalog.text[])`, typed with its schema so that no other schema's type is taken for it.
 * At one element the plan can differ from `=`'s, never the answer.
 */
export function anyOf(column: AnyColumn | SQL, list: readonly string[]) {
    return sql`${column} = ANY(${sql.param([...list])}::pg_catalog.text[])`;
}

/**
 * The same list met by an array column, `column && $n::pg_catalog.text[]`, false for an empty list, which Drizzle's arrayOverlaps refuses.
 * The column's GIN index holds the rows whose list holds an element, `cardinality(column) > 0` (services/core/src/schema/core-hierarchy.ts),
 * and the condition says it too, so that the planner can prove the index's predicate and read it: a row of an empty list shares nothing anyway.
 */
export function overlaps(column: AnyColumn, list: readonly string[]) {
    return sql`(pg_catalog.cardinality(${column}) > 0 AND ${column} && ${sql.param([...list])}::pg_catalog.text[])`;
}
