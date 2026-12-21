// The logout's epoch: the SQL every door of it shares, one copy each, so that no mint compares and no kill raises by a predicate of its own.
// THE ORDER (`logoutOrder`), what an attempt keeps, read before the provider is asked -- the exchange's statement, the authorization
// server's flow in its INSERT, the edge's admission, its ticket's `lo` --: a committed value of a row, never an application replica's clock.
// THE RAISE, the killers' step's, behind the subject's exclusive lock after its delete of the subject's codes (authorizationServer.ts,
// closeFamiliesOfSubject): the clock advanced by one, the subject's epoch set to it, the greater kept, so that no statement lowers an epoch;
// `epochOf`, read before it, the epoch a closure of a compromise compares its order with. THE COMPARISON (`epochHolds`): an attempt begun
// before a kill whose commit it never saw mints nothing. The mints read it behind the subject's lock (`begunBeforeKill`); the edge's
// enqueue, behind the same lock shared, on the epoch's row FOR SHARE (maskedIngest.ts), which a kill updates: its snapshot is taken before
// it waits for the kill, and the row's lock reads the row again once that wait is over. The admission writes that row where its snapshot
// holds none (`epochRowWritten`), so that the enqueue always has one, waiting only for another first writer of it to commit.

import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';

/** The logout clock as a statement reads it: its one row's counter, 0 before the first kill writes it, as int8. A column of the statement that carries it. */
export const logoutOrder = (): SQL<string | number> => sql<string | number>`coalesce((SELECT k.value FROM core.logout_clock k WHERE k.clock_id), 0)::pg_catalog.int8`;

/** A value of the logout clock as the driver hands it back -- text for an int8, or a number --, held to a whole number from 0 up. */
export function clockValue(value: unknown): number {
    const n = typeof value === 'string' && /^[0-9]+$/.test(value) ? Number(value) : value;
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) throw new TypeError(`the logout clock read ${String(value)}, no whole number from 0 up`);
    return n;
}

/** `subject`'s epoch as the statement's snapshot holds it, 0 for none, as int8: read in a kill's step before its raise, the epoch that raise finds. */
export const epochOf = (subject: string): SQL<string | number> =>
    sql<string | number>`coalesce((SELECT e.epoch FROM core.logout_epochs e WHERE e.subject = ${subject}), 0)::pg_catalog.int8`;

/** Whether an epoch lets an attempt of `order` mint: at or below its order. The one comparison of the logout's epoch. */
export const epochHolds = (epoch: SQLWrapper, order: SQLWrapper | number): SQL<boolean> => sql<boolean>`${epoch} <= ${order}::pg_catalog.int8`;

/** Whether an attempt of `order` began before a kill of `subject` whose commit it never saw: an epoch of the subject that does not let it mint. */
export const begunBeforeKill = (subject: SQLWrapper | string, order: SQLWrapper | number): SQL<boolean> =>
    sql<boolean>`EXISTS (SELECT 1 FROM core.logout_epochs e WHERE e.subject = ${subject} AND NOT (${epochHolds(sql.raw('e.epoch'), order)}))`;

/**
 * The edge's admission's CTE: the subject of `credential`, the live credential's CTE this and the statement's FROM both read, given its
 * epoch's row at 0 where the statement's snapshot holds none, ON CONFLICT DO NOTHING -- one write at a subject's first admission, never
 * over a row that is there, no wait on a kill that updates one --. Its text written whole, which every admission builds: no row returned.
 */
export function epochRowWritten(db: Executor, credential: { readonly subject: SQLWrapper } & SQLWrapper) {
    // The epochs' subject named `held_subject` inside the NOT EXISTS: a credential's subject that Drizzle renders bare -- a field of a
    // subquery's own, aliased -- would there name the epochs' own column, and the row would go unwritten once any subject has one.
    return db.$with('logout_epoch_row', {}).as(sql`INSERT INTO core.logout_epochs (subject, epoch) SELECT ${credential.subject}, 0 FROM ${credential}
        WHERE NOT EXISTS (SELECT 1 FROM core.logout_epochs AS e (held_subject) WHERE e.held_subject = ${credential.subject})
        ON CONFLICT DO NOTHING`);
}
