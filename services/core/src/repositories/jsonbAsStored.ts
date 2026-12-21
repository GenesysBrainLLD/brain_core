// A jsonb column as it is stored, parsed once.
//
// Drizzle's postgres-js adapter replaces the driver's jsonb serializer and leaves its parser
// (drizzle-orm/postgres-js/driver.js), and the jsonb column type parses again any string it is
// handed (drizzle-orm/pg-core/columns/jsonb.js). A column selected through its table symbol is
// therefore parsed twice: a stored JSON string whose text is itself JSON reads back as the value
// that text encodes -- the string '{"version":1,...}' as the object, the string 'null' as null.
// A rule that decides on such a read decides on a value nobody stored. A jsonb column a rule
// reads is selected through this instead, which hands over the driver's single parse.

import { sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

export function jsonbAsStored(column: AnyPgColumn) {
    return sql<unknown>`${column}`;
}
