// What the tables declare, read across the whole schema, with no list to keep: the columns that hold a kind (columns.ts, holds), one added to a table
// among its kind's; and the tables that the keys of the partitioned ones refer to.

import { getTableName, is } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { kindOf, type ColumnKind } from './columns.ts';
import * as schema from './index.ts';

/** Every table of the schema, as Drizzle reads it. */
const TABLES = Object.values(schema).filter((value) => is(value, PgTable)).map((value) => getTableConfig(value));

/** A column by its table's name and its own. */
export type DeclaredColumn = { readonly table: string; readonly column: string };

/** The columns declared to hold one of `kinds`. */
export const columnsHolding = (kinds: readonly ColumnKind[]): readonly DeclaredColumn[] => TABLES.flatMap(({ name, columns }) =>
    columns.filter((column) => (kinds as readonly unknown[]).includes(kindOf(column))).map((column) => ({ table: name, column: column.name })));

/** The tables that the keys of the partitioned tables (PARTITIONED_BY) refer to, in order: what the making of a partition locks besides its parents. */
export const PARTITIONS_REFER_TO: readonly string[] = [...new Set(TABLES.filter(({ name }) => Object.hasOwn(schema.PARTITIONED_BY, name))
    .flatMap(({ foreignKeys }) => foreignKeys.map((key) => getTableName(key.reference().foreignTable))))].sort();
