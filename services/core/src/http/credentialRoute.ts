// GET /v1/credentials/current: who calls, and what it may do (its answer's schema, Credential). For a session: its kind, its own subject --
// which names its person to an administrator --, whether its row binds it to a client's key, its end, and its use, the data plane's or the
// administrator's. For an API key, each off its row and never its holder: its kind, that it is bound, its id, app, project, two cones and
// operations, the clear its levels allow family by family and with its read cone's level, its project's release of names, its end, lineage.
//
// ONE STATEMENT, no lock and no write: the session read on its own (session/sessions.ts, resolve), or the key with its project's
// switches (repositories/apiKeys.ts, readApiKey), each conditioned on the key the request's proof verified with. No bearer of either
// shape, or an edge credential, is 401 before it (answers.ts, refusedSessionOrKey), as is a proof the request alone refuses
// (requestProof.ts); a credential past its limit in this replica is 429 rate_limited before it, once its proof verified
// (credentialLimits.ts, limitedAs).

import type { DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { familyExits, nameRelease, type ExitFamily } from '../../../../packages/masker-wire/src/index.ts';
import { isApiKeyBearer, proveApiKey, type ApiKey } from '../keys/apiKeys.ts';
import { ApiKeyStoreFailure, readApiKey } from '../repositories/apiKeys.ts';
import { PostgresSessionStore, SessionStoreFailure } from '../repositories/authenticationSessions.ts';
import { createSessionReader } from '../session/sessions.ts';
import { pastAppRate, rateLimited, refusedSessionOrKey, statementFailure, thrown, unauthorized } from './answers.ts';
import { limitedAs, type CredentialLimiter } from './credentialLimits.ts';
import type { RequestProofVerifier } from './requestProof.ts';
import { presentedBearer } from './requestHeaders.ts';
import type { Handler, RouteAnswer } from './server.ts';

export type CredentialRouteOptions = {
    /** The product's client: each request reads through its own, ended with the request. */
    readonly database: Pick<DatabaseHandle, 'forRequest'>;
    /** Epoch milliseconds, the instant a session or a key must hold at: `Date.now` unless given. */
    readonly now?: () => number;
    /** The request proof's verifier, the composition's. */
    readonly verifyRequestProof: RequestProofVerifier;
    /** The limits per credential, this replica's: none, and nothing is limited. */
    readonly limiter?: CredentialLimiter;
};

/**
 * A key as the answer shows it, never its holder nor its secret: its clear the levels' intersection, family by family -- its own, its app's,
 * an mcp_client app's host approval and its project's switches --, forbidden where no family may leave in clear; its read cone's, that clear
 * met with the cone's own level, so that what the cone reads is said held where either holds it; and its project's release of each name.
 */
function keyAnswer(key: ApiKey, { forbidden, released }: { readonly forbidden: readonly ExitFamily[]; readonly released: readonly ExitFamily[] }): Record<string, unknown> {
    const families = familyExits({ forbidden, key: key.clear.key, app: key.clear.app, host: key.clear.host });
    const clear = Object.values(families).some((family) => family.exit === 'on_request') ? 'on_request' : 'forbidden';
    return {
        kind: 'api_key',
        bound: true,
        keyId: key.keyId,
        appId: key.appId,
        projectId: key.projectId,
        spaces: [...key.spaceIds],
        readSpaces: [...key.readSpaceIds],
        operations: [...key.operations],
        clear,
        readClear: clear === 'on_request' && key.readClear === 'on_request' ? 'on_request' : 'forbidden',
        families,
        release: nameRelease(released),
        expiresAt: key.expiresAt.toISOString(),
        lineageId: key.lineageId,
        sessionUse: null,
    };
}

/** The current credential's route, getCurrentCredential. */
export function createCredentialRoute(options: CredentialRouteOptions): Handler {
    const now = options.now ?? Date.now;
    return Object.freeze({
        bodyLimitBytes: 0,
        async handle({ method, target, headers, bytes, signal, calledWith }): Promise<RouteAnswer> {
            const refusedEarly = refusedSessionOrKey(headers);
            if (refusedEarly !== null) return refusedEarly;
            const bearer = presentedBearer(headers) as string;
            const verified = options.verifyRequestProof({ method, target, headers, bearer, ...(bytes === undefined ? {} : { bytes }) });
            if ('refusal' in verified) return verified.refusal;
            const { thumbprint } = verified;
            // Limited as the credential and the client's key its proof verified with, once it verified.
            const limited = options.limiter?.take(limitedAs(bearer, thumbprint), 'credential');
            if (limited !== undefined && !limited.ok) return rateLimited(limited.retryAfterSeconds);
            if (isApiKeyBearer(bearer)) {
                const proof = proveApiKey(bearer, thumbprint, now());
                if (proof === null) return unauthorized('malformed_bearer');
                let read;
                try {
                    read = await readApiKey(options.database.forRequest(signal), proof);
                } catch (error) {
                    return error instanceof ApiKeyStoreFailure ? statementFailure(error.name, error.code) : thrown(error);
                }
                if (read.key === null) return unauthorized(read.reason);
                calledWith?.(read.key.keyId);
                const pastApp = pastAppRate(options.limiter, read.key);
                if (pastApp !== null) return pastApp;
                return { status: 200, body: keyAnswer(read.key, read), outcome: { kind: 'api_key', keyId: read.key.keyId } };
            }
            const reader = createSessionReader({ store: new PostgresSessionStore(options.database.forRequest(signal)), now });
            let resolved;
            try {
                resolved = await reader.resolve(bearer, thumbprint);
            } catch (error) {
                return error instanceof SessionStoreFailure ? statementFailure(error.name, error.code) : thrown(error);
            }
            if (!resolved.ok) return unauthorized(resolved.reason);
            return {
                status: 200,
                body: {
                    kind: 'session', subject: resolved.session.subject, bound: resolved.session.key?.profile === 'bound',
                    expiresAt: resolved.session.expiresAt.toISOString(), sessionUse: resolved.session.use,
                },
                outcome: { kind: 'session' },
            };
        },
    });
}
