// A turn's shown rows read again as its first statement reads them (passageSearch.ts, shownRowsColumn), in a statement of their own: what a
// lesson asks of a turn's rows without the turn, its entries as its row keeps them (conversationTurns.ts, ShownRow).

import { sql } from 'drizzle-orm';
import type { Executor } from '../../../../../packages/db/src/index.ts';
import { shownRowsColumn, type ShownFound } from '../passageSearch.ts';

/** The rows `shown` names in `projectId`, each at the version shown, before the kernel decides them (passageSearch.ts, allowedFound). */
export async function shownAgain(db: Executor, projectId: string, shown: readonly unknown[]): Promise<ShownFound[]> {
    const [row] = await db.execute(sql`SELECT ${shownRowsColumn(db, sql`${projectId}::pg_catalog.text`, sql`${JSON.stringify(shown)}::pg_catalog.jsonb`)} AS rows`);
    return (row as { readonly rows: ShownFound[] }).rows;
}
