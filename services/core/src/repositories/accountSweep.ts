// The accounts' sweep, the worker's maintenance (services/core/src/worker/ingestWorker.ts, its recovery), never a request's: an account's row
// (core.users) deleted once no row names it -- a project it owns, a grant, a membership or a key it holds, in force, ended, or of a project
// marked deleted and not purged yet. What else keeps its subject names no row and stays: a logout's epoch, a barrier, the sign-ins' rows, the
// audits' lines, a creation's receipt. READ WITHOUT A LOCK, READ AGAIN BEHIND THE TABLE'S: a right's statement writes the account's row ON
// CONFLICT DO NOTHING, which leaves the one it finds unlocked until its foreign key's check, at the statement's end, and a row deleted between
// the two would refuse the right (23503). That write, whatever it finds, holds the table ROW EXCLUSIVE to its commit: the weakest mode that
// meets it and itself, two workers', is SHARE ROW EXCLUSIVE, under which every read and every key's check pass. NO RIGHT WAITS LONG: the lock
// is asked NOWAIT, since a right would queue behind the sweep's own wait; a row another transaction holds is passed over; few rows go at once;
// and a session left idle with the lock, its worker gone, is ended in seconds.

import { sql, type SQL } from 'drizzle-orm';
import type { Database } from '../../../../packages/db/src/index.ts';
import { failureCode, inTransaction } from './postgresError.ts';

/** The most rows a lot deletes: what a right asked meanwhile waits for, some milliseconds. */
export const ACCOUNTS_AT_ONCE = 100;

/** What a lot of the sweep came to. */
export type AccountsSwept = {
    /** The subject the next lot starts after; '', which is no subject, past the last account: the next starts from the first. */
    readonly next: string;
    /** Whether another transaction held the table: nothing was deleted, and `next` starts the same lot again. */
    readonly held: boolean;
};

/**
 * Whether no row names the account `subject`: each foreign key onto core.users (accountSweep.test.ts holds them to the schema's), looked for by
 * a probe of its index -- OFFSET 0 --, where the server may read the key's table whole, to look the lot's accounts up in it.
 */
const unnamed = (subject: SQL): SQL => sql`NOT EXISTS (SELECT 1 FROM core.cluster_members n WHERE n.subject = ${subject} OFFSET 0)
        AND NOT EXISTS (SELECT 1 FROM core.project_admins n WHERE n.subject = ${subject} OFFSET 0)
        AND NOT EXISTS (SELECT 1 FROM core.projects n WHERE n.owner_id = ${subject} OFFSET 0)
        AND NOT EXISTS (SELECT 1 FROM core.api_keys n WHERE n.held_by = ${subject} OFFSET 0)`;

/**
 * A lot: the accounts after `after` read in their subjects' order, up to `limit`, and those no row names deleted, the first ACCOUNTS_AT_ONCE of
 * them, the next lot starting after the last of those. One transaction, READ COMMITTED: a worker that closes ends it whole, and the deletion,
 * once the lock is had, reads again under a snapshot of its own.
 */
export async function sweepAccounts(db: Database, after: string, limit: number): Promise<AccountsSwept> {
    try {
        return await inTransaction(db, async (tx) => {
            const lot = await tx.execute<{ subject: string; unnamed: boolean }>(sql`SELECT a.subject, ${unnamed(sql`a.subject`)} AS "unnamed"
FROM core.users a WHERE a.subject > ${after} ORDER BY a.subject LIMIT ${limit}`);
            const found = lot.filter((account) => account.unnamed).map((account) => account.subject);
            const going = found.slice(0, ACCOUNTS_AT_ONCE);
            if (going.length > 0) {
                // A worker gone with the lock, no word of it to the server, would hold every right for the session's own bound, a minute, each refused
                // at its statement's, twenty seconds: ended in five, a right waits for that long and is given.
                await tx.execute(sql`SET LOCAL idle_in_transaction_session_timeout = '5s'`);
                await tx.execute(sql`LOCK TABLE core.users IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
                await tx.execute(sql`DELETE FROM core.users a WHERE a.subject = ANY (ARRAY(SELECT u.subject FROM core.users u
    WHERE u.subject = ANY (${sql.param(going)}::pg_catalog.text[]) AND ${unnamed(sql`u.subject`)} FOR UPDATE SKIP LOCKED))`);
            }
            if (going.length < found.length) return { next: going[going.length - 1], held: false };
            return { next: lot.length < limit ? '' : lot[lot.length - 1].subject, held: false };
        });
    } catch (error) {
        if (failureCode(error) === '55P03') return { next: after, held: true };
        throw error;
    }
}
