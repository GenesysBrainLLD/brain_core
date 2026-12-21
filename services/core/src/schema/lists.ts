// The list rule: the CHECK every array column of this schema carries. A list here is a list as JavaScript holds
// one, since every reader and writer but SQL goes through the driver, which holds no other shape: one of two dimensions, `{{a,b}}`, comes
// back as a list of lists, and one whose subscripts do not start at 1, `[0:1]={a,b}`, without them. SQL makes either without trying --
// array_fill() with a lower bound, an assignment to subscript 0 -- and a CHECK that reads a list could not tell: `= ANY` is true through a
// second dimension, and NULL on a NULL element, which passes. So each array column carries this one CHECK, named for its table and column:
// the empty list, by a term of its own, since array_ndims() of an empty list is NULL and a CHECK passes on NULL; or one dimension,
// subscripts from 1, and no NULL element. A NULL list is no list: whether a column may hold none is its NOT NULL's to say.
//
// services/core/src/schema/listColumns.test.ts refuses an array column without it and holds its form; tools/db/lists.sql writes each
// shape into every array column and reads what refused it.

import { getTableName, sql } from 'drizzle-orm';
import { check, type PgColumn } from 'drizzle-orm/pg-core';

/** The list rule's CHECK on the array column `column`, named `<table>_<column>_list_ck`. */
export function listCheck(column: PgColumn) {
    return check(`${getTableName(column.table)}_${column.name}_list_ck`,
        sql`cardinality(${column}) = 0 OR (array_ndims(${column}) = 1 AND array_lower(${column}, 1) = 1 AND num_nulls(VARIADIC ${column}) = 0)`);
}
