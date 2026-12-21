// The operations on a subject's sessions: a logout everywhere, a barrier to the next mint, a readmission. For the account's
// paths and never a request's: a module of its own, so that a rule can say so (`account-operations-off-the-request-path`,
// .dependency-cruiser.cjs, gate 2) where sessions.ts, the read interface a request is handed, is imported by every request path.
//
// A LOGOUT EVERYWHERE ENDS THE SUBJECT'S SESSIONS AT THE PROVIDER TOO, or a token issued before it stays active there, and the
// exchange, which asks the provider, would mint again with it. The provider first, outside any transaction
// (packages/db/src/index.ts), then ours whatever it answered: ours is the half this service can always do, and the answer goes to
// the caller, which owns a retry. So a mint admitted after the provider's end is refused there, one that inserts before our
// revocation commits is revoked by it, and one admitted before the end that would write after our commit is refused by the
// logout's epoch, which our transaction raises past every attempt begun before it, as the bar does; a readmission never lowers it.

import type { SessionTerminator, SessionsEnded, TerminationFailureReason } from '../../../../packages/auth-server/src/index.ts';
import { endAtProvider } from './providerEnd.ts';
import type { RevocationActor, SessionStore } from './ports.ts';
import { sessionClock, storableSubject } from './sessions.ts';

export type SubjectSessionsOptions = {
    /** The store's transaction of a subject's sessions, and its readmission. */
    readonly store: Pick<SessionStore, 'forSubject' | 'readmit'>;
    /** The identity port's terminator: a logout everywhere ends the subject's sessions at the provider through it. */
    readonly terminator: SessionTerminator;
    /** Epoch milliseconds; `Date.now` unless a test gives another. */
    readonly now?: () => number;
};

/**
 * What a logout everywhere did: the rows of ours it closed, and what the provider answered -- its sessions of the subject
 * ended, no such subject there, the failure's reason, or not asked, for a subject no session can be stored for.
 */
export type LogoutEverywhere = {
    readonly revoked: number;
    readonly provider: SessionsEnded | TerminationFailureReason | 'not_asked';
};

/**
 * A revocation of the subject and a barrier take the subject's lock exclusively (ports.ts, SubjectLock): a mint in flight either
 * holds it first, commits first and is revoked, or waits and comes after. A readmission is one DELETE, ordered by the barrier's row.
 * For a subject no session can be stored for (`storableSubject`), each answers that it found nothing, and sends nothing.
 */
export type SubjectSessions = {
    /**
     * A logout everywhere: the subject's sessions at the provider ended, then every session of `subject` here not
     * revoked yet, revoked, ended or not, and every refresh family of an MCP host closed in the same transaction, and the
     * next authentication free to mint -- with a new token, since the provider holds the old ones inactive.
     */
    revokeSubject(subject: string): Promise<LogoutEverywhere>;
    /**
     * A disabled account, a deletion: the subject barred, so that no mint leaves a session live until readmitSubject, whatever
     * the provider holds, which is not asked; and in the same transaction its sessions, its API keys in every project, audited
     * as `by`, and its MCP hosts' refresh families ended, none back with the readmission. How many sessions it closed.
     */
    barSubject(subject: string, by?: RevocationActor): Promise<number>;
    /** The barrier lifted, by an explicit readmission: whether there was one. The sessions it closed stay revoked. */
    readmitSubject(subject: string): Promise<boolean>;
};

/** Who a bar no operator names is audited as, in the projects whose keys it revoked: the deploy's own act. */
export const BAR_ACTOR: RevocationActor = Object.freeze({ kind: 'system', id: 'bar' });

export function createSubjectSessions(options: SubjectSessionsOptions): SubjectSessions {
    const { store, terminator } = options;
    const instant = sessionClock(options.now);
    return Object.freeze({
        async revokeSubject(subject: string): Promise<LogoutEverywhere> {
            const at = instant();
            if (!storableSubject(subject)) return Object.freeze({ revoked: 0, provider: 'not_asked' as const });
            const { provider, unexpected } = await endAtProvider(terminator, subject);
            const revoked = await store.forSubject(subject, 'revoke', async (tx) => {
                const sessions = await tx.revokeAll(at);
                await tx.closeFamilies(at, 'revoked');
                return sessions;
            });
            if (unexpected !== null) throw unexpected.error;
            return Object.freeze({ revoked, provider });
        },
        async barSubject(subject: string, by: RevocationActor = BAR_ACTOR): Promise<number> {
            const at = instant();
            if (!storableSubject(subject)) return 0;
            return store.forSubject(subject, 'revoke', async (tx) => {
                await tx.bar(at);
                const sessions = await tx.revokeAll(at);
                await tx.revokeKeys(at, by);
                await tx.closeFamilies(at, 'barred');
                return sessions;
            });
        },
        async readmitSubject(subject: string): Promise<boolean> {
            if (!storableSubject(subject)) return false;
            return store.readmit(subject);
        },
    });
}
