// A server's instant as a row hands it to a reader: rendered by the server, never through a JavaScript Date.

import { sql, type SQLWrapper } from 'drizzle-orm';

/**
 * A receipt's instant as a row carries it: ISO 8601 in UTC to the microsecond, rendered by the server, so that no JavaScript Date, which
 * holds milliseconds alone, comes between the server's instant and what its writer reads (search/written.ts); its day its first ten.
 */
export const instantOf = (at: SQLWrapper) => sql<string | null>`pg_catalog.to_char(${at} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
