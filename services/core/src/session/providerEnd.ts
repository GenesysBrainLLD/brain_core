// The provider's half of ending a subject's sessions, as the two callers that end them read it: a logout everywhere
// (subjectSessions.ts) and the closure of a compromise (mint.ts). Each asks the provider first, outside any transaction, and
// does its own half whatever the provider answered, so an answer here is a value to report, and an error no reason names
// waits until that half is done. The core's and not the identity port's: the port publishes the terminator, and what its
// callers make of an answer is theirs.

import { SessionTerminationFailed, type SessionTerminator, type SessionsEnded, type TerminationFailureReason } from '../../../../packages/auth-server/src/index.ts';

/** What a caller reports of the provider's half, and an error no reason names, which the caller throws once its own half is done. */
export type ProviderEnd = { readonly provider: SessionsEnded | TerminationFailureReason; readonly unexpected: { readonly error: unknown } | null };

/** The provider asked to end `subject`'s sessions, whatever it answers: our half comes after it, and is always done. */
export async function endAtProvider(terminator: SessionTerminator, subject: string): Promise<ProviderEnd> {
    try {
        return { provider: await terminator.endSessions(subject), unexpected: null };
    } catch (error) {
        return error instanceof SessionTerminationFailed
            ? { provider: error.reason, unexpected: null }
            : { provider: 'termination_unavailable', unexpected: { error } };
    }
}
