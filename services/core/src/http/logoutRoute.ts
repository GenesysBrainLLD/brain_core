// DELETE /v1/sessions/current: the logout of the session the request presents, under its request's proof. Its session is revoked, unless
// it was already, whether or not it has ended on this layer's clock (services/core/src/session/sessions.ts, `logout`), and the answer is
// 204 either way: a logout asked twice, or of a session that ended, leaves what the first left, and tells the holder of a bearer nothing
// about it a 401 would not. A request that presents no bearer of a session's shape is 401 unauthorized, the reason its outcome's, and one
// that presents an edge credential 401 unbound_credential_edge_only (answers.ts, refusedBearer), before its statement; and its proof is
// verified in memory before it too (requestProof.ts). ONE STATEMENT, on the request's own client, ended with the request,
// ITS UPDATE CONDITIONED ON THE PROOF'S KEY: a bearer taken without its key writes nothing, and is answered the uniform 401, its reason
// client_proof_invalid in the outcome. The other operations on a subject's sessions -- a logout everywhere, a barrier, a readmission
// (services/core/src/session/subjectSessions.ts) -- are the account's and never a request's: `account-operations-off-the-request-path`
// (.dependency-cruiser.cjs, gate 2) refuses this module, and every module of the binding but an account route's, an import of them.

import type { DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { PostgresSessionStore, SessionStoreFailure } from '../repositories/authenticationSessions.ts';
import { createSessionReader } from '../session/sessions.ts';
import { presentedBearer } from './requestHeaders.ts';
import { refusedBearer, statementFailure, thrown, unauthorized } from './answers.ts';
import type { RequestProofVerifier } from './requestProof.ts';
import type { Handler, RouteAnswer } from './server.ts';

export type LogoutRouteOptions = {
    readonly database: Pick<DatabaseHandle, 'forRequest'>;
    /** The request proof's verifier, the composition's. */
    readonly verifyRequestProof: RequestProofVerifier;
    /** Epoch milliseconds; `Date.now` unless a test gives another. */
    readonly now?: () => number;
};

/** The logout's route, deleteCurrentSession. */
export function createLogoutRoute(options: LogoutRouteOptions): Handler {
    return Object.freeze({
        bodyLimitBytes: 0,
        async handle({ method, target, headers, bytes, signal }): Promise<RouteAnswer> {
            const refused = refusedBearer(headers);
            if (refused !== null) return refused;
            const bearer = presentedBearer(headers) as string;
            const verified = options.verifyRequestProof({ method, target, headers, bearer, ...(bytes === undefined ? {} : { bytes }) });
            if ('refusal' in verified) return verified.refusal;
            const reader = createSessionReader({
                store: new PostgresSessionStore(options.database.forRequest(signal)),
                ...(options.now === undefined ? {} : { now: options.now }),
            });
            try {
                const logout = await reader.logout(bearer, verified.thumbprint);
                if (logout === 'another_key') return unauthorized('client_proof_invalid');
                return { status: 204, outcome: { revoked: logout === 'revoked' } };
            } catch (error) {
                return error instanceof SessionStoreFailure ? statementFailure('SessionStoreFailure', error.code) : thrown(error);
            }
        },
    });
}
