// What a read costs in rows of a store, counted inside the one transaction it runs in (pg_stat_xact_user_tables): the rows its scans
// read and those its indexes fetched, what a lesson holds a read's statements to where a time would be the machine's. The counters also hold
// what the connection read before and has not yet reported, so the count is their growth while `run` runs. Its plans read by index, as at
// scale, so that a small world's table read whole at each step does not hide what a step reads.

import { sql } from 'drizzle-orm';
import type { Executor } from '../../../../../packages/db/src/index.ts';

/** `run` inside a transaction of `db`, its value and the rows of core.memories the transaction read while it ran. */
export const memoriesRead = <T>(db: Executor, run: (tx: Executor) => Promise<T>): Promise<{ readonly value: T; readonly read: number }> => rowsRead(db, 'memories', run);

/** `run` inside a transaction of `db`, its value and the rows of a store the transaction read while it ran. */
export async function rowsRead<T>(db: Executor, store: 'memories' | 'documents', run: (tx: Executor) => Promise<T>): Promise<{ readonly value: T; readonly read: number }> {
    return db.transaction(async (tx) => {
        await tx.execute(sql`SET LOCAL enable_seqscan = off`);
        const counted = async () => {
            const [row] = await tx.execute(sql`SELECT (COALESCE(t.seq_tup_read, 0) + COALESCE(t.idx_tup_fetch, 0))::pg_catalog.int8 AS n
                FROM pg_catalog.pg_stat_xact_user_tables AS t WHERE t.schemaname = 'core' AND t.relname = ${store}`);
            return Number((row as { readonly n: number | string } | undefined)?.n ?? 0);
        };
        const before = await counted();
        const value = await run(tx as unknown as Executor);
        return { value, read: (await counted()) - before };
    });
}
