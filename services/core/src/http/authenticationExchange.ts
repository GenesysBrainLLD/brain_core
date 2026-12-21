// POST /v1/sessions, the authentication exchange: the provider's token, presented once at a sign-in in the body -- never in
// `Authorization`, which every other route reads as a session's bearer --, verified by the identity port once, and a session of ours
// minted for its subject, bound to the client's key; its bearer answered once, `no-store`, never stored. A request after reads its
// session in the statement it makes anyway, and the provider is asked nothing then. In memory first, so that a
// request that cannot bind costs the provider nothing (400 invalid_request, exchange_key_required, exchange_proof_invalid); then the
// port, once, with its `admit`; then the mint's one transaction, the key in its INSERT. A token or a subject refused is one answer,
// 401 unauthorized, its reason the outcome's. The one module that holds the mint (`session-mint-only-in-the-exchange`, gate 2): it
// hands on its route and nothing of the mint. The body's `use` asks the data plane's session or the administrator's short one; the
// request's signal stops the provider's question, never a begun transaction.

import type { SessionTerminator, TokenVerifier } from '../../../../packages/auth-server/src/index.ts';
import type { DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { decodeBase64url, ecPublicKey, thumbprint } from '../../../../packages/anchor/src/index.ts';
import { NONCE_SALT_BYTES, configuredOrigins, exchangeProofHolds } from '../../../../packages/seal/src/index.ts';
import { SessionExchangeRead } from '../../../../packages/surface/src/index.ts';
import { PostgresSessionStore, SessionStoreFailure } from '../repositories/authenticationSessions.ts';
import { createSessionMint } from '../session/mint.ts';
import { statementFailure, thrown, unauthorized } from './answers.ts';
import { twice } from './bodyStructure.ts';
import { invalidRequest, refused, schemaIssues } from './problem.ts';
import type { Handler, RouteAnswer } from './server.ts';

/** The most bytes the exchange's body may hold: a provider's token is a few kilobytes. */
export const EXCHANGE_BODY_LIMIT_BYTES = 64 * 1024;

/**
 * The most structure the exchange's body may hold, counted before it is parsed (bodyStructure.ts): twice its largest valid shape's,
 * `{ providerToken, clientKey: { kty, crv, x, y }, nonceSalt, proof, closeCompromise, use }` -- two levels, eleven values as that module
 * counts them, ten keys. It reads no bearer, so the budget alone stands before its parse. Provisional.
 */
export const EXCHANGE_BODY_STRUCTURE = twice({ depth: 2, values: 11, keys: 10 });

export type AuthenticationExchangeOptions = {
    /** The product's client: the mint's transaction runs on its pool. */
    readonly database: Pick<DatabaseHandle, 'db'>;
    /** The identity port, asked once per exchange. */
    readonly verifier: TokenVerifier;
    /** The provider's half of the closure of a compromise, asked for a closure alone. */
    readonly terminator: SessionTerminator;
    /** The configured public origins the proof's `htu` is compared with, held to their canonical form here. */
    readonly origins: readonly string[];
    /** The session's lifetime, in seconds: the session layer's default unless the deployment gives another. */
    readonly lifetimeSeconds?: number;
    /** Epoch milliseconds; `Date.now` unless a test gives another. */
    readonly now?: () => number;
};

/** The exchange's route, createSession. A lifetime out of the session layer's bounds fails here, at construction. */
export function createAuthenticationExchange(options: AuthenticationExchangeOptions): Handler {
    const origins = configuredOrigins(options.origins);
    const now = options.now ?? Date.now;
    const mint = createSessionMint({
        verifier: options.verifier,
        terminator: options.terminator,
        store: new PostgresSessionStore(options.database.db),
        ...(options.lifetimeSeconds === undefined ? {} : { lifetimeSeconds: options.lifetimeSeconds }),
        now,
    });
    // The route frozen and its handler too: nothing of the mint can be hung on what the factory returns, on the route or on its
    // handler (authenticationExchange.test.ts holds both).
    const route: Handler = Object.freeze({
        bodyLimitBytes: EXCHANGE_BODY_LIMIT_BYTES,
        bodyStructure: EXCHANGE_BODY_STRUCTURE,
        async handle({ method, target, body, signal }): Promise<RouteAnswer> {
            const parsed = SessionExchangeRead.safeParse(body);
            if (!parsed.success) return invalidRequest(schemaIssues(parsed.error.issues, body), 'invalid_body');
            const { providerToken, clientKey, nonceSalt, proof, closeCompromise, use } = parsed.data;
            if (clientKey === undefined || nonceSalt === undefined || proof === undefined) return refused('exchange_key_required');
            const key = ecPublicKey(clientKey)?.jwk;
            const salt = decodeBase64url(nonceSalt, NONCE_SALT_BYTES);
            if (key === undefined || salt === null || !exchangeProofHolds(proof, { method, target, providerToken, clientKey: key, closeCompromise: closeCompromise === true }, origins, now())) return refused('exchange_proof_invalid');
            try {
                const minted = await mint.mint(providerToken, {
                    binding: { jwk: key, thumbprint: thumbprint(key), nonceSalt: salt },
                    closeCompromise: closeCompromise === true,
                    use: use ?? 'data',
                    signal,
                });
                if (!minted.ok) {
                    return minted.reason === 'exchange_key_required' || minted.reason === 'exchange_key_unbound' || minted.reason === 'exchange_key_not_new'
                        ? refused(minted.reason) : unauthorized(minted.reason);
                }
                const closure = minted.closure === undefined ? {} : { closure: minted.closure };
                return {
                    status: 201,
                    headers: { pragma: 'no-cache' },
                    body: { bearer: minted.token, expiresAt: minted.session.expiresAt.toISOString(), use: minted.session.use, ...closure },
                    outcome: { minted: minted.session.sessionId, use: minted.session.use, ...closure },
                };
            } catch (error) {
                return error instanceof SessionStoreFailure ? statementFailure('SessionStoreFailure', error.code) : thrown(error);
            }
        },
    });
    Object.freeze(route.handle);
    return route;
}
