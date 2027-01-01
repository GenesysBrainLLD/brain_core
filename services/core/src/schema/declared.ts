// What the tables declare their columns to hold (columns.ts, holds), read across the whole schema: a column added to one of them is among its kind's
// with no list to keep.

import { is } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { kindOf, type ColumnKind } from './columns.ts';
import * as schema from './index.ts';

/** A column by its table's name and its own. */
export type DeclaredColumn = { readonly table: string; readonly column: string };

/** The columns declared to hold one of `kinds`. */
export const columnsHolding = (kinds: readonly ColumnKind[]): readonly DeclaredColumn[] => Object.values(schema).filter((value) => is(value, PgTable)).flatMap((value) => {
    const { name, columns } = getTableConfig(value);
    return columns.filter((column) => (kinds as readonly unknown[]).includes(kindOf(column))).map((column) => ({ table: name, column: column.name }));
});
