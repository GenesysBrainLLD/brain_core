// A person's erasure by her account, its own step of the erasure (services/core/src/worker/erasureRunner.ts), in Postgres: what she wrote as a
// writer, whom no identity of hers finds. HER ACCOUNT CLOSED first, behind its exclusive lock: where no live project gives her a right, her
// sessions, her hosts' families and her sign-ins in flight ended as a killer ends them, her logout epoch raised past every attempt begun before;
// where one does, nothing, the account being in use there and its epoch what a later mint reads, until the last pass finds that right gone.
// HER ROWS by her namespace (writerRows.ts), a part a transaction under the erasure's lease, until none is left; and again, once every request
// begun before the closing has ended (attemptsOver), those it wrote. HER SIGN-INS' ROWS last, once nothing reads them (sessionsReadUntil), where no
// right was given since: those the closing ended, what those requests left among them, and her epoch, while it is the one the closing raised
// (endAccount). No mark is moved: a stage in flight of a document deleted finds no row to move, and one of another writer's nothing to read again.

import { sql } from 'drizzle-orm';
import type { Database, Executor } from '../../../../packages/db/src/index.ts';
import { instant } from './administration.ts';
import { PostgresSessionStore, sessionReadMs, type SessionReaders } from './authenticationSessions.ts';
import { flowAttemptMs } from './authorizationServer.ts';
import { recordAccountClosed, recordAccountPart, type AccountClosed, type ErasureLease } from './personErasureRecord.ts';
import { erasureRows as rowsOf, PersonErasureFailure } from './personErasures.ts';
import { failureCode, inTransaction } from './postgresError.ts';
import { bindingsSettled } from './storeErasure.ts';
import { readWriterLeft, WRITER_PARTS, type Writer } from './writerRows.ts';

/** The account's sessions, families, flows and codes ended as a killer ends them, where no live project gives it a right: the epoch that raised, none where one does. */
const accountEnded = (db: Database, account: string, now: () => number): Promise<number | null> => new PostgresSessionStore(db).forSubject(account, 'revoke', async (hers) => {
    if (await hers.holdsRight()) return null;
    await hers.revokeAll(now());
    return (await hers.closeFamilies(now(), 'revoked')).epoch;
});

/** The account's closing: the epoch it raised where no live project gives the account a right, kept on the erasure's record with its instant, taken once it committed. */
export async function closeAccount(db: Database, lease: ErasureLease, account: string, now: () => number): Promise<AccountClosed> {
    const epoch = await accountEnded(db, account, now);
    const closed = { at: now(), epoch };
    await recordAccountClosed(db, lease, closed);
    return closed;
}

/** The closing made again where the first found a right of the account's: the new one, on the record in its place, or none where a live project gives it one still. */
export async function closeAccountAgain(db: Database, lease: ErasureLease, account: string, now: () => number): Promise<AccountClosed | null> {
    const epoch = await accountEnded(db, account, now);
    if (epoch === null) return null;
    const closed = { at: now(), epoch };
    await recordAccountClosed(db, lease, closed);
    return closed;
}

/** How the parts of an account are taken: `rows` a part, the erasure's lease held `leaseMs` more at each, by the clock given, until `signal` ends. */
export type AccountParts = { readonly rows: number; readonly leaseMs: number; readonly now: () => number; readonly signal: AbortSignal };

/**
 * Every part of the account's rows taken under `lease`, each in a transaction of its own that reads what is left first and renews the lease
 * last, a memory it deleted settled once committed (storeErasure.ts, bindingsSettled); ended between two parts with the runner's signal. A
 * statement's failure reduced to its code.
 */
export async function takeAccountRows(db: Database, lease: ErasureLease, writer: Writer, parts: AccountParts): Promise<void> {
    for (let more = true; more;) {
        parts.signal.throwIfAborted();
        try {
            let memories: readonly string[] = [];
            more = await inTransaction(db, async (tx) => {
                memories = [];
                const part = await readWriterLeft(tx, writer);
                if (part === null) return false;
                const taken = await WRITER_PARTS[part]!.take(tx, writer, parts.now(), parts.rows, (settled) => { memories = settled; });
                await recordAccountPart(tx, lease, part === 'documents' ? taken : 0, parts.now() + parts.leaseMs);
                return true;
            });
            await bindingsSettled(db, writer.projectId, memories);
        } catch (error) {
            const code = failureCode(error);
            throw code === null ? error : new PersonErasureFailure(code);
        }
    }
}

/**
 * When every attempt of `account` begun before its closing at `closedAt` has ended: a write's, which ends `drainMs` after it, its ticket and its
 * request with it; and a sign-in's at the authorization server, a flow of hers or of no one yet, with the code it may mint and the token request
 * that redeems it (`requestMs`), since a mint reads no epoch as the first. Epoch milliseconds, past by what two replicas' clocks may differ by.
 */
export async function attemptsOver(db: Executor, account: string, closedAt: number, lives: { readonly drainMs: number; readonly requestMs: number; readonly clocksMs: number }): Promise<number> {
    const [row] = await rowsOf<{ ends: string | null }>(db, sql`SELECT pg_catalog.max(f.expires_at)::pg_catalog.text AS ends FROM core.oauth_authorizations f
    WHERE (f.subject IS NULL OR f.subject = ${account}) AND f.created_at <= ${instant(closedAt + lives.clocksMs)}`);
    const written = closedAt + lives.drainMs + lives.clocksMs;
    return row?.ends == null ? written : Math.max(written, Date.parse(row.ends) + flowAttemptMs(lives.requestMs) + lives.clocksMs);
}

/**
 * Until when a row of the sessions of `account` over by its closing at `closedAt`, each at its end or its revocation, is read: a closure of a
 * compromise refuses their keys by it alone (authenticationSessions.ts, sessionReadMs). Epoch milliseconds, 0 where none of them holds a key.
 */
export async function sessionsReadUntil(db: Executor, account: string, closedAt: number, readers: SessionReaders): Promise<number> {
    const [row] = await rowsOf<{ ended: string | null }>(db, sql`SELECT pg_catalog.max(LEAST(s.expires_at, s.revoked_at))::pg_catalog.text AS ended FROM core.authentication_sessions s
    WHERE s.subject = ${account} AND s.minted_key_thumbprint IS NOT NULL AND LEAST(s.expires_at, s.revoked_at) <= ${instant(closedAt + readers.clocksMs)}`);
    return row?.ended == null ? 0 : Date.parse(row.ended) + sessionReadMs(readers);
}

/**
 * What the account's closing ended of its sign-ins deleted at `at`, with what the attempts begun before it left since and the epoch it raised, unless another
 * kill raised that since; nothing where a live project gives the account a right again. What she began since the closing is new, and stays.
 */
export async function endAccount(db: Database, account: string, epoch: number, at: number, readers: SessionReaders): Promise<void> {
    await new PostgresSessionStore(db).forSubject(account, 'revoke', (hers) => hers.endAccount(epoch, at - sessionReadMs(readers)));
}

/** The tables an account's closing and its end write, whose upkeep the erasure's end asks, with those their rows' deletion reaches. */
export const ACCOUNT_ROOTS: readonly string[] = ['authentication_sessions', 'logout_epochs', 'oauth_authorizations', 'oauth_codes', 'oauth_refresh_families'];
