// The sessions the session layer mints, read and revoked in Postgres. Data access only: when a session is minted, for how long and for which
// subject is the layer's (services/core/src/session/sessions.ts). LIVE, ONCE: the digest presented, not revoked, its end after the instant
// and, under a request's proof, bound to the key that proof verified with (sessionPredicate.ts); the read on its own (`resolve`), the one
// another statement joins (`liveSession`, the first statements of spaceReadFacts.ts among them) and the rotation's UPDATE take it whole. THE
// KEY IS IN THE STATEMENT: for another key's proof it reads nothing and writes nothing, and why the row refused is the outcome's. A REVOCATION
// chooses its rows by what it revokes, ended or not, never by its clock: a revoker's ahead of a reader's would skip a session read live still.
// A check is no round trip of its own where a statement carries it, one probe of the digest's unique index, and writes nothing. The instant is
// the caller's, never the server's now(); the digest is the only form of the bearer sent; a failure is reduced to a code, for the driver's
// error carries every parameter.

import { and, eq, or, sql } from 'drizzle-orm';
import { TOKEN_ADMITTED_AGAIN_SECONDS_MAX } from '../../../../packages/auth-server/src/index.ts';
import type { Executor, Transaction } from '../../../../packages/db/src/index.ts';
import { holdsUnstorableCharacter } from '../ingest/contract.ts';
import { authenticationBarriers, authenticationSessions } from '../schema/index.ts';
import type {
    AccountFollow, AccountFollowed, Delegated, Delegation, FamiliesClosed, FamilyKill, GrantEnded, HostCredentialIssue, HostCredentialIssued, KeyKilled, KeyRotation, KillAsked, MintStanding, NewSession,
    ReplacedUnderLock, Revocation, RevocationActor, Session, SessionKeyBinding, SessionProof, SessionRefusal, SessionStore, SubjectLock, SubjectTransaction,
} from '../session/ports.ts';
import { barrierOf, closeFamiliesOfSubject, deleteGrantsOfSubject, hostCredentialStatement } from './authorizationServer.ts';
import { delegationStatement, killStatement, lockReplacedStatement, revokeHeldKeysStatement } from './delegation.ts';
import { projectsHeldBy } from './discovery.ts';
import { begunBeforeKill, clockValue, logoutOrder } from './logoutEpoch.ts';
import { endGrantStatement, followAccountStatement } from './people.ts';
import { errorChain } from './postgresError.ts';
import { live, liveSession, notRevoked, sessionKeysOf, subjectLock, underAnotherKey } from './sessionPredicate.ts';

export { liveSession, liveSessionOfUse, sessionKeysOf, subjectLock, underAnotherKey } from './sessionPredicate.ts';

/** A session statement failed, reduced to a code: the first a cause under the failure carries, else none. */
export class SessionStoreFailure extends Error {
    readonly code: string | null;
    constructor(code: string | null) {
        super(`a session statement failed${code === null ? '' : `: ${code}`}`);
        this.name = 'SessionStoreFailure';
        this.code = code;
    }
}

/** A failure reduced to its code, so that none of the parameters the driver's error carries goes further. */
function reduced(error: unknown): SessionStoreFailure {
    for (const e of errorChain(error)) {
        if (typeof e.code === 'string') return new SessionStoreFailure(e.code);
    }
    return new SessionStoreFailure(null);
}

/** The statement's result, or its failure as a SessionStoreFailure. */
async function orFailure<T>(statement: PromiseLike<T>): Promise<T> {
    try {
        return await statement;
    } catch (error) {
        throw reduced(error);
    }
}

// A REVOCATION IS STAMPED with its own instant, or with the session's creation where that is later: a process whose clock is behind the one that
// minted a session would write a revocation before the authentication it ends, which authentication_sessions_revoked_at_chk refuses, the
// subject's revocation failing whole for that one row. The stamp chooses no row, and the predicate reads it as present whatever it says. It is sent
// in ISO 8601, a template's parameter having no column's mapping. The logout and a subject's revocation are a statement each, the stamp in its
// chain, so that gate 13's census sees each run (tools/db/sql-census.ts).

// THE SUBJECT'S LOCK, AND THE BARRIER. A missing barrier cannot be locked, so each `forSubject` transaction first takes an advisory lock
// keyed by the subject (sessionPredicate.ts, subjectLock: the edge's enqueue and the people's writes take it in their own statement) -- shared to
// mint, exclusive to revoke and to kill -- at READ COMMITTED, the level the product's client names in its BEGIN (packages/db), each statement's
// snapshot taken after the wait: a mint and a revocation, either first, leave no session live beside a barrier, and a kill commits at least as
// durably as `local`, so no logout clock value is handed out twice.

/**
 * A kill's transaction's commit made at least as durable as `local`, the server's setting kept where it asks more: never lower than
 * the server's -- `remote_apply` stays -- and no wait for a standby it does not ask for (THE SUBJECT'S LOCK, above).
 */
const durableCommit = sql`pg_catalog.set_config('synchronous_commit', CASE pg_catalog.current_setting('synchronous_commit') WHEN 'off' THEN 'local' ELSE pg_catalog.current_setting('synchronous_commit') END, true)`;

/**
 * A killer's step asked of a transaction that holds the subject's lock shared: refused before any statement. A killer that took
 * the shared lock would not wait for an issue in flight, nor be waited for by the next, and the key that issue inserted would
 * outlive it.
 */
export class KillerWithoutExclusiveLock extends Error {
    readonly step: string;
    constructor(step: string) {
        super(`${step} is a killer's step, which runs behind the subject's exclusive lock alone`);
        this.name = 'KillerWithoutExclusiveLock';
        this.step = step;
    }
}

class PostgresSubjectTransaction implements SubjectTransaction {
    readonly #tx: Transaction;
    readonly #subject: string;
    readonly #lock: SubjectLock;

    constructor(tx: Transaction, subject: string, lock: SubjectLock) {
        this.#tx = tx;
        this.#subject = subject;
        this.#lock = lock;
    }

    /** The lock this transaction took first, read off a field no caller writes: a step is never told it holds another. */
    get lock(): SubjectLock {
        return this.#lock;
    }

    /** Refuses a killer's step in a transaction whose lock is not the exclusive one: the census of the killers reads this call first in each. */
    #exclusive(step: string): void {
        if (this.#lock !== 'revoke') throw new KillerWithoutExclusiveLock(step);
    }

    async barred(): Promise<boolean> {
        const rows = await orFailure(this.#tx.select({ subject: authenticationBarriers.subject })
            .from(authenticationBarriers)
            .where(eq(authenticationBarriers.subject, this.#subject)));
        return rows.length > 0;
    }

    async standing(order: number): Promise<MintStanding> {
        // One statement, the barrier's read and the epoch's, after the lock: a kill that committed first is read, one that waits
        // revokes what this inserts.
        const [row] = await orFailure(this.#tx.select({
            barred: sql<boolean>`EXISTS (${barrierOf(this.#subject)})`,
            begunBeforeKill: begunBeforeKill(this.#subject, order),
        }).from(sql`(SELECT 1) AS presented`));
        if (row?.barred === true) return 'barred';
        return row?.begunBeforeKill === true ? 'begun_before_kill' : 'free';
    }

    async holdsKey(thumbprint: string): Promise<boolean> {
        const rows = await orFailure(this.#tx.select({ sessionId: authenticationSessions.sessionId })
            .from(authenticationSessions)
            .where(holdingKey(this.#subject, thumbprint))
            .limit(1));
        return rows.length > 0;
    }

    async insert(session: NewSession): Promise<string> {
        const [row] = await orFailure(this.#tx.insert(authenticationSessions).values({
            tokenHash: session.tokenHash,
            subject: this.#subject,
            createdAt: session.createdAt,
            expiresAt: session.expiresAt,
            profile: 'bound',
            sessionUse: session.use,
            clientKeyJwk: session.key.jwk,
            clientKeyThumbprint: session.key.thumbprint,
            mintedKeyThumbprint: session.key.thumbprint,
        }).returning({ sessionId: authenticationSessions.sessionId }));
        if (row === undefined) throw new SessionStoreFailure(null);
        return row.sessionId;
    }

    async bar(at: number): Promise<boolean> {
        this.#exclusive('bar');
        const rows = await orFailure(this.#tx.insert(authenticationBarriers)
            .values({ subject: this.#subject, barredAt: new Date(at) })
            .onConflictDoNothing()
            .returning({ subject: authenticationBarriers.subject }));
        return rows.length > 0;
    }

    async revokeAll(at: number): Promise<number> {
        this.#exclusive('revokeAll');
        const rows = await orFailure(this.#tx.update(authenticationSessions)
            .set({ revokedAt: sql`greatest(${new Date(at).toISOString()}::pg_catalog.timestamptz, ${authenticationSessions.createdAt})` })
            .where(and(eq(authenticationSessions.subject, this.#subject), notRevoked()))
            .returning({ sessionId: authenticationSessions.sessionId }));
        return rows.length;
    }


    async revokeKeys(at: number, actor: RevocationActor): Promise<number> {
        this.#exclusive('revokeKeys');
        return revokeHeldKeysStatement(this.#tx, this.#subject, at, actor);
    }

    async kill(kill: KillAsked): Promise<KeyKilled> {
        this.#exclusive('kill');
        return killStatement(this.#tx, this.#subject, kill);
    }

    async endGrant(end: KillAsked): Promise<GrantEnded> {
        this.#exclusive('endGrant');
        return endGrantStatement(this.#tx, this.#subject, end);
    }

    async followAccount(follow: AccountFollow): Promise<AccountFollowed | null> {
        this.#exclusive('followAccount');
        return followAccountStatement(this.#tx, this.#subject, follow);
    }

    async lockReplaced(proof: SessionProof, projectId: string, keyId: string, keyDigest: string): Promise<ReplacedUnderLock> {
        return lockReplacedStatement(this.#tx, this.#subject, proof, projectId, keyId, keyDigest);
    }

    async delegate(delegation: Delegation): Promise<Delegated> {
        return delegationStatement(this.#tx, delegation);
    }

    async issueHostCredential(issue: HostCredentialIssue): Promise<HostCredentialIssued> {
        return hostCredentialStatement(this.#tx, this.#subject, issue);
    }

    async closeFamilies(at: number, reason: FamilyKill, order?: number): Promise<FamiliesClosed> {
        this.#exclusive('closeFamilies');
        return closeFamiliesOfSubject(this.#tx, this.#subject, at, reason, order ?? null);
    }

    async holdsRight(): Promise<boolean> {
        const [row] = await orFailure(this.#tx.execute<{ held: boolean }>(sql`SELECT ${rightOf(this.#tx, this.#subject)} AS held`));
        return row?.held === true;
    }

    async endAccount(epoch: number, endedBy: number): Promise<boolean> {
        this.#exclusive('endAccount');
        if (await this.holdsRight()) return false;
        await deleteGrantsOfSubject(this.#tx, this.#subject, epoch);
        await orFailure(this.#tx.delete(authenticationSessions).where(and(eq(authenticationSessions.subject, this.#subject),
            sql`least(${authenticationSessions.expiresAt}, ${authenticationSessions.revokedAt}) <= ${new Date(endedBy).toISOString()}::pg_catalog.timestamptz`)));
        await orFailure(this.#tx.execute(sql`DELETE FROM core.logout_epochs e WHERE e.subject = ${this.#subject} AND e.epoch = ${epoch}::pg_catalog.int8`));
        return true;
    }
}

/** What may read a session's row past its end, in milliseconds: the longest request's life, and what two replicas' clocks may differ by. */
export type SessionReaders = { readonly longestMs: number; readonly clocksMs: number };

/**
 * How long past its end a session's row is read: by the closure of a compromise, which refuses a key it was minted under or held while the
 * provider's token for that key may be admitted again (session/mint.ts), and by the request that asks it, or one under the session.
 */
export const sessionReadMs = ({ longestMs, clocksMs }: SessionReaders): number => TOKEN_ADMITTED_AGAIN_SECONDS_MAX * 1_000 + longestMs + clocksMs;

/** Whether a live project gives `subject` a right, by the rule the discovery sees a project by (discovery.ts, projectsHeldBy). */
const rightOf = (db: Executor, subject: string) => sql`EXISTS (SELECT 1 FROM core.projects r WHERE r.deleted_at IS NULL
    AND r.project_id IN (${projectsHeldBy(db, sql`${subject}`)}))`;

/** The rows of a subject that were minted under a key or hold it, whatever became of them: the closure's rule, in one place. */
function holdingKey(subject: string, thumbprint: string) {
    return and(eq(authenticationSessions.subject, subject), or(
        eq(authenticationSessions.mintedKeyThumbprint, thumbprint),
        eq(authenticationSessions.clientKeyThumbprint, thumbprint),
        eq(authenticationSessions.previousKeyThumbprint, thumbprint),
    ));
}

export class PostgresSessionStore implements SessionStore {
    readonly #db: Executor;

    constructor(db: Executor) {
        this.#db = db;
    }

    async forSubject<T>(subject: string, lock: SubjectLock, work: (tx: SubjectTransaction) => Promise<T>): Promise<T> {
        // A subject no row can hold has no session: the session layer never sends one (sessions.ts, mint.ts), and sent,
        // a NUL fails the statement where an unpaired surrogate would compare as another subject.
        if (holdsUnstorableCharacter(subject)) throw new TypeError('a subject no row can hold has no sessions, and is sent to no statement');
        // A failure of the work's own steps comes out as the step reduced it; one of the BEGIN, the lock or the COMMIT is
        // reduced here; anything else the work throws is its caller's, and comes out as it was thrown.
        const passed = new Set<unknown>();
        try {
            return await this.#db.transaction(async (tx) => {
                if (lock === 'mint') {
                    await tx.execute(sql`select ${subjectLock(subject, 'mint')}`);
                } else {
                    // A kill's commit flushed before any other transaction sees it (THE SUBJECT'S LOCK, above): `local` where the server
                    // says `off`, the server's own otherwise, for this transaction alone.
                    await tx.execute(sql`select ${subjectLock(subject, 'revoke')}, ${durableCommit} as durable`);
                }
                try {
                    return await work(new PostgresSubjectTransaction(tx, subject, lock));
                } catch (error) {
                    passed.add(error);
                    throw error;
                }
            });
        } catch (error) {
            if (passed.has(error)) throw error;
            throw reduced(error);
        }
    }

    async resolve(proof: SessionProof): Promise<Session | SessionRefusal> {
        // A row of its own whatever it finds, so that a statement that finds no session for this key can say why: the
        // session's columns, each NULL when the left join finds none, beside the probe of another key.
        const session = liveSession(this.#db, proof).as('live_session');
        const [row] = await orFailure(this.#db.select({
            sessionId: session.sessionId,
            subject: session.subject,
            expiresAt: session.expiresAt,
            use: session.use,
            profile: session.profile,
            clientKeyJwk: sql<unknown>`${session.clientKeyJwk}`.as('session_client_key_jwk'),
            clientKeyThumbprint: session.clientKeyThumbprint,
            previousKeyJwk: sql<unknown>`${session.previousKeyJwk}`.as('session_previous_key_jwk'),
            previousKeyThumbprint: session.previousKeyThumbprint,
            previousKeyUntil: session.previousKeyUntil,
            anotherKey: underAnotherKey(this.#db, proof, sql`${session.sessionId} IS NULL`),
        }).from(sql`(SELECT 1) AS presented`).leftJoin(session, sql`true`));
        if (row === undefined || row.sessionId === null || row.subject === null || row.expiresAt === null || row.use === null || row.profile === null) {
            return row?.anotherKey === true ? 'client_proof_invalid' : 'no_live_session';
        }
        return Object.freeze({ sessionId: row.sessionId, subject: row.subject, expiresAt: row.expiresAt, use: row.use as Session['use'], key: sessionKeysOf({ ...row, profile: row.profile }) });
    }

    async revoke(proof: SessionProof): Promise<Revocation> {
        // One statement. What a sub-statement of a WITH reads is the snapshot before its siblings' writes, so the probe of
        // another key reads the row as it stands whatever the UPDATE does, and the UPDATE, conditioned on the proof's key,
        // writes nothing for another.
        const closed = this.#db.$with('closed').as(this.#db.update(authenticationSessions)
            .set({ revokedAt: sql`greatest(${new Date(proof.at).toISOString()}::pg_catalog.timestamptz, ${authenticationSessions.createdAt})` })
            .where(and(eq(authenticationSessions.tokenHash, proof.tokenHash), notRevoked(),
                proof.thumbprint === null ? undefined : eq(authenticationSessions.clientKeyThumbprint, proof.thumbprint)))
            .returning({ sessionId: authenticationSessions.sessionId }));
        const [row] = await orFailure(this.#db.with(closed).select({
            revoked: sql<boolean>`EXISTS (SELECT 1 FROM ${closed})`,
            anotherKey: underAnotherKey(this.#db, proof, sql`NOT EXISTS (SELECT 1 FROM ${closed})`),
        }).from(sql`(SELECT 1) AS presented`));
        return Object.freeze({ revoked: row?.revoked === true, anotherKey: row?.anotherKey === true });
    }

    async rotateKey(proof: SessionProof, next: SessionKeyBinding, previousUntil: number): Promise<KeyRotation> {
        // One statement, conditioned on the old key's thumbprint in the one predicate: the row moves to the new key and the
        // old one becomes its previous, read from the row by the UPDATE itself, or nothing is written.
        const moved = this.#db.$with('moved').as(this.#db.update(authenticationSessions)
            .set({
                clientKeyJwk: next.jwk,
                clientKeyThumbprint: next.thumbprint,
                previousKeyJwk: sql`${authenticationSessions.clientKeyJwk}`,
                previousKeyThumbprint: sql`${authenticationSessions.clientKeyThumbprint}`,
                previousKeyUntil: new Date(previousUntil),
            })
            .where(live(proof))
            .returning({ sessionId: authenticationSessions.sessionId }));
        const [row] = await orFailure(this.#db.with(moved).select({
            rotated: sql<boolean>`EXISTS (SELECT 1 FROM ${moved})`,
            anotherKey: underAnotherKey(this.#db, proof, sql`NOT EXISTS (SELECT 1 FROM ${moved})`),
        }).from(sql`(SELECT 1) AS presented`));
        if (row?.rotated === true) return Object.freeze({ rotated: true as const });
        return Object.freeze({ rotated: false as const, reason: row?.anotherKey === true ? 'client_proof_invalid' as const : 'no_live_session' as const });
    }

    async holdsKey(subject: string, thumbprint: string): Promise<boolean> {
        const rows = await orFailure(this.#db.select({ sessionId: authenticationSessions.sessionId })
            .from(authenticationSessions)
            .where(holdingKey(subject, thumbprint))
            .limit(1));
        return rows.length > 0;
    }

    async logoutOrder(): Promise<number> {
        const [row] = await orFailure(this.#db.select({ order: logoutOrder() }).from(sql`(SELECT 1) AS presented`));
        return clockValue(row?.order);
    }

    async readmit(subject: string): Promise<boolean> {
        if (holdsUnstorableCharacter(subject)) return false;
        const rows = await orFailure(this.#db.delete(authenticationBarriers)
            .where(eq(authenticationBarriers.subject, subject))
            .returning({ subject: authenticationBarriers.subject }));
        return rows.length > 0;
    }
}
