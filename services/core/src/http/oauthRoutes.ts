// The hosted MCP's authorization server, in the core (packages/surface/src/operations/oauth.ts): its metadata, the authorization endpoint
// (OAuth 2.1's code with PKCE S256, RFC 8707's resource, RFC 9207's iss, Client ID Metadata Documents), the provider's return, the consent
// page and its approval, and the token endpoint (oauth/tokens.ts), on the core's public listener. Every refusal before the person has signed
// in is 400 to the user agent, never redirected: any https host is a client by its metadata document, so a redirect then would make this
// server an open redirector. The client's state never reaches the flow's row: the browser carries it in a cookie the core seals for it
// (oauth/stateCookie.ts), which names the flow by the digest of the state sent the provider, so that the approval holds it, the consent
// page's token and its cookie to one flow in its one statement. A decision whose statement may have run, its answer lost, is 500: run, it
// ended its flow, and no retry decides it. The order of the refusals and what each answers are the lessons' (oauthRoutes.test.ts,
// oauthState.test.ts, oauthKillers.test.ts).

import type { IncomingHttpHeaders } from 'node:http';
import { SignInRefused, type ProviderSignIn, type UserStateReader } from '../../../../packages/auth-server/src/index.ts';
import type { DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { bearerSecretHash, mintBearerSecret } from '../bearer/bearerSecret.ts';
import { createAddressLimiter, type AddressLimiter } from '../oauth/addressLimits.ts';
import { clientIdProblem, createMetadataFetch, type MetadataFetch } from '../oauth/clientMetadata.ts';
import { consentPage } from '../oauth/consentPage.ts';
import { readRedirect, sameResource } from '../oauth/redirects.ts';
import type { AuthorizationRefusal, OAuthErrorCode } from '../oauth/refusals.ts';
import { openState, sealState, STATE_COOKIE, type StateKey } from '../oauth/stateCookie.ts';
import { createTokenEndpoint, s256, SCOPE } from '../oauth/tokens.ts';
import { AuthorizationStoreFailure, decideAuthorization, insertAuthorization, recordSignIn, releaseProviderReturn, takeProviderReturn } from '../repositories/authorizationServer.ts';
import { PostgresSessionStore, SessionStoreFailure } from '../repositories/authenticationSessions.ts';
import type { SessionStore } from '../session/ports.ts';
import { OAUTH_AUTHORIZATION_LIFETIME_SECONDS } from '../schema/index.ts';
import { storableSubject } from '../session/sessions.ts';
import { isConnectionFailure } from '../repositories/statementFailures.ts';
import { internal, rateLimited, statementFailure, thrown, unavailable } from './answers.ts';
import { REQUEST_LIFE_MS, type Handler, type RouteAnswer } from './server.ts';

/** The consent page's cookie: the page's own session, which its approval's POST must carry beside its token; `__Host-`, as the state's. */
export const CONSENT_COOKIE = '__Host-gb_consent';

/**
 * The seconds a provider's return asks its retry to wait when its take or its release failed: past the life of the request that may
 * have taken the flow (REQUEST_LIFE_MS), counted from the take's instant, which comes before the failure, and past its last millisecond
 * -- the take is strictly past it --, so that the retry takes the flow whether the statement ran or not.
 */
const RETURN_RETRY_AFTER_SECONDS = Math.ceil((REQUEST_LIFE_MS + 1) / 1000);

/** The consent operation's path, where the page's form posts. */
const CONSENT_PATH = '/oauth/consent';

/** What both cookies of a flow are set with: a `__Host-` cookie's own, the whole origin's path, no domain, Secure. */
const COOKIE_ATTRIBUTES = 'Path=/; HttpOnly; Secure; SameSite=Strict';

/** The most bytes of the consent's form and of a token request's. */
export const CONSENT_BODY_LIMIT_BYTES = 2_048;
export const TOKEN_BODY_LIMIT_BYTES = 8_192;

/** An S256 challenge: the SHA-256 of a verifier, 43 characters of base64url. */
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;

export type AuthorizationServerOptions = {
    /** The product's client: a request's reads and writes on its own, the mint's transaction on the pool. */
    readonly database: Pick<DatabaseHandle, 'db' | 'forRequest'>;
    /** The authorization server's issuer, an https origin: what its metadata says, and the iss of every authorization response. */
    readonly issuer: string;
    /** The hosted MCP's URI (RFC 8707): the one resource this server grants. */
    readonly resource: string;
    /** The key the client's state is sealed under for the browser, derived from the admission tickets' (oauth/stateCookie.ts, stateKeyOf). */
    readonly stateKey: StateKey;
    /** The identity port's sign-in at the provider, and its user's state by subject. */
    readonly signIn: ProviderSignIn;
    readonly userState: UserStateReader;
    /** The fetch of a client's metadata document: the system's resolver and TLS unless a suite hands its own. */
    readonly fetchMetadata?: MetadataFetch;
    /** The limit per address of the authorization endpoint: the provisional one on the clock unless given. */
    readonly limiter?: AddressLimiter;
    /** The store whose subject's transaction mints: the product's on the pool unless a suite hands one that stops inside it. */
    readonly store?: Pick<SessionStore, 'forSubject'>;
    /** Epoch milliseconds: `Date.now` unless a test gives another. */
    readonly now?: () => number;
};

/** The authorization server's operations, by their operationId. */
export type AuthorizationServerRoutes = {
    readonly getAuthorizationServerMetadata: Handler;
    readonly oauthAuthorize: Handler;
    readonly oauthCallback: Handler;
    readonly oauthConsent: Handler;
    readonly oauthToken: Handler;
};

/** OAuth's refusal in its own form, at `status`, the line's reason beside it. */
function oauthRefused(status: 400 | 401, error: OAuthErrorCode, refusal: AuthorizationRefusal, headers?: Readonly<Record<string, string>>): RouteAnswer {
    return { status, body: { error }, ...(headers === undefined ? {} : { headers }), outcome: { refusal } };
}

/** The browser sent to `uri` with `parameters`, those that are null left out. */
function redirected(uri: string, parameters: Readonly<Record<string, string | null>>, outcome: Readonly<Record<string, unknown>>): RouteAnswer {
    const url = new URL(uri);
    for (const [name, value] of Object.entries(parameters)) if (value !== null) url.searchParams.set(name, value);
    return { status: 302, headers: { location: url.toString() }, outcome };
}

/**
 * RFC 6265's white space around a cookie's name and value, a space or a tab: a name a browser holds no `__Host-` cookie of keeps the rest.
 * The end's run tried where it begins alone: tried from each of its places, a long run costs its length squared.
 */
const COOKIE_SPACE = /^[ \t]+|(?<=[^ \t])[ \t]+$/g;

/** The value of the cookie `name` among a request's, its name compared as the browser holds it, or null. */
function cookieOf(headers: IncomingHttpHeaders, name: string): string | null {
    for (const part of (headers.cookie ?? '').split(';')) {
        const at = part.indexOf('=');
        if (at !== -1 && part.slice(0, at).replace(COOKIE_SPACE, '') === name) return part.slice(at + 1).replace(COOKIE_SPACE, '');
    }
    return null;
}

/**
 * A store's failure as a route answers it: 503 when a retry may answer, after `retryAfterSeconds` where the statement holds a retry back
 * longer than the boundary's; 500 otherwise; anything else by its name.
 */
function failed(error: unknown, retryAfterSeconds?: number): RouteAnswer {
    if (error instanceof AuthorizationStoreFailure) return statementFailure('AuthorizationStoreFailure', error.code, retryAfterSeconds);
    if (error instanceof SessionStoreFailure) return statementFailure('SessionStoreFailure', error.code, retryAfterSeconds);
    return thrown(error);
}

/** A store's failure no retry answers: 500, its code in the outcome alone; anything else by its name. */
function failedForGood(error: unknown): RouteAnswer {
    return error instanceof AuthorizationStoreFailure ? internal({ failure: 'AuthorizationStoreFailure', code: error.code }) : thrown(error);
}

export function createAuthorizationServerRoutes(options: AuthorizationServerOptions): AuthorizationServerRoutes {
    const issuer = new URL(options.issuer);
    if (issuer.protocol !== 'https:' || issuer.origin !== options.issuer) throw new TypeError('an authorization server\'s issuer is an https origin, written as a URL writes it');
    const resourceUrl = new URL(options.resource);
    if (resourceUrl.protocol !== 'https:' || resourceUrl.hash !== '') throw new TypeError("the hosted MCP's resource is an https URI with no fragment (RFC 8707)");
    const now = options.now ?? Date.now;
    const { database, signIn, resource, stateKey } = options;
    const iss = options.issuer;
    const fetchMetadata = options.fetchMetadata ?? createMetadataFetch();
    const limiter = options.limiter ?? createAddressLimiter({ now });
    const tokens = createTokenEndpoint({
        forRequest: (signal) => database.forRequest(signal), store: options.store ?? new PostgresSessionStore(database.db), userState: options.userState, resource, now,
    });
    const metadata = Object.freeze({
        issuer: iss, authorization_endpoint: `${iss}/oauth/authorize`, token_endpoint: `${iss}/oauth/token`,
        response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none'], scopes_supported: [SCOPE],
        client_id_metadata_document_supported: true, authorization_response_iss_parameter_supported: true,
    });

    const routes: AuthorizationServerRoutes = {
        getAuthorizationServerMetadata: {
            bodyLimitBytes: 0,
            async handle(): Promise<RouteAnswer> {
                return { status: 200, body: metadata };
            },
        },
        oauthAuthorize: {
            bodyLimitBytes: 0,
            async handle({ query, address, signal }): Promise<RouteAnswer> {
                const taken = limiter.take(address ?? 'no address');
                if (!taken.ok) return rateLimited(taken.retryAfterSeconds);
                const clientId = query.client_id;
                if (clientId === undefined || clientIdProblem(clientId) !== null) return oauthRefused(400, 'invalid_client', 'cimd_client_id_invalid');
                const redirectUri = query.redirect_uri;
                if (redirectUri === undefined) return oauthRefused(400, 'invalid_request', 'redirect_missing');
                const fetched = await fetchMetadata(clientId);
                if (!fetched.ok) return oauthRefused(400, 'invalid_client', fetched.reason);
                const redirect = readRedirect(redirectUri, clientId, fetched.metadata.redirectUris);
                if (!redirect.ok) return oauthRefused(400, 'invalid_request', redirect.reason);
                // No refusal is redirected before the person has signed in, as the file's head says: each is 400 to the user agent.
                const state = query.state ?? null;
                if (query.response_type !== 'code') return oauthRefused(400, 'unsupported_response_type', 'unsupported_response_type');
                if (query.code_challenge === undefined) return oauthRefused(400, 'invalid_request', 'pkce_required');
                if (query.code_challenge_method !== 'S256') return oauthRefused(400, 'invalid_request', 'pkce_method_refused');
                if (!CHALLENGE.test(query.code_challenge)) return oauthRefused(400, 'invalid_request', 'pkce_malformed');
                if (query.resource === undefined || !sameResource(query.resource, resource)) return oauthRefused(400, 'invalid_target', 'invalid_target');
                if (query.scope !== undefined && query.scope !== SCOPE) return oauthRefused(400, 'invalid_scope', 'invalid_scope');
                // This server's own sign-in at the provider: its state, its nonce, its PKCE verifier, the flow's alone.
                const providerState = mintBearerSecret();
                const providerNonce = mintBearerSecret();
                const providerCodeVerifier = mintBearerSecret();
                const stateHash = bearerSecretHash(providerState);
                const at = now();
                try {
                    await insertAuthorization(database.forRequest(signal), {
                        clientId, clientName: fetched.metadata.clientName, redirectUri, redirectClass: redirect.redirectClass, resource, scope: SCOPE,
                        codeChallenge: query.code_challenge, stateHash, providerCodeVerifier, providerNonce, at,
                    });
                } catch (error) {
                    return failed(error);
                }
                // The client's state for the browser alone, sealed to this flow and its life: the consent's POST carries it back.
                const sealed = sealState(stateKey, { stateHash, state, endsAtMs: at + OAUTH_AUTHORIZATION_LIFETIME_SECONDS * 1000 });
                return {
                    status: 302,
                    headers: {
                        location: signIn.authorizationUrl({ state: providerState, nonce: providerNonce, codeChallenge: s256(providerCodeVerifier) }),
                        'set-cookie': `${STATE_COOKIE}=${sealed}; Max-Age=${OAUTH_AUTHORIZATION_LIFETIME_SECONDS}; ${COOKIE_ATTRIBUTES}`,
                    },
                };
            },
        },
        oauthCallback: {
            bodyLimitBytes: 0,
            async handle({ query, signal }): Promise<RouteAnswer> {
                if (query.state === undefined) return oauthRefused(400, 'invalid_request', 'state_unknown');
                // Whether the provider has redeemed the return's code: past that, a failure is one no retry answers.
                let redeemed = false;
                try {
                    const flow = await takeProviderReturn(database.forRequest(signal), bearerSecretHash(query.state), now(), REQUEST_LIFE_MS);
                    if (flow === null) return oauthRefused(400, 'invalid_request', 'state_unknown');
                    // Nothing of the client's is redirected to here either: the person has not signed in.
                    if (query.error !== undefined || query.code === undefined) return oauthRefused(400, 'access_denied', 'provider_refused');
                    let subject: string;
                    try {
                        subject = (await signIn.signedIn(query.code, { codeVerifier: flow.providerCodeVerifier, nonce: flow.providerNonce, iss: query.iss ?? null, signal })).subject;
                    } catch (error) {
                        if (!(error instanceof SignInRefused)) throw error;
                        if (error.reason !== 'provider_unavailable') return oauthRefused(400, 'access_denied', 'provider_refused');
                        // The provider not asked: the state given back, so that the retry the 503 asks for takes the flow again.
                        await releaseProviderReturn(database.forRequest(signal), flow.authorizationId);
                        return unavailable({ refusal: 'provider_unavailable' });
                    }
                    redeemed = true;
                    if (!storableSubject(subject)) return oauthRefused(400, 'access_denied', 'subject_not_storable');
                    const consentToken = mintBearerSecret();
                    const cookie = mintBearerSecret();
                    const written = await recordSignIn(database.forRequest(signal), {
                        authorizationId: flow.authorizationId, subject, consentTokenHash: bearerSecretHash(consentToken), consentCookieHash: bearerSecretHash(cookie), at: now(),
                    });
                    if (!written) return oauthRefused(400, 'invalid_request', 'state_unknown');
                    const redirectHost = new URL(flow.redirectUri).host;
                    return {
                        status: 200, media: 'text/html',
                        bytes: consentPage({ clientName: flow.clientName, redirectClass: flow.redirectClass, redirectHost, localhost: new URL(flow.redirectUri).hostname === 'localhost', consentToken, action: CONSENT_PATH }),
                        headers: { 'set-cookie': `${CONSENT_COOKIE}=${cookie}; ${COOKIE_ATTRIBUTES}` },
                    };
                } catch (error) {
                    return redeemed ? failedForGood(error) : failed(error, RETURN_RETRY_AFTER_SECONDS);
                }
            },
        },
        oauthConsent: {
            bodyLimitBytes: CONSENT_BODY_LIMIT_BYTES,
            media: 'application/x-www-form-urlencoded',
            async handle({ body, headers, signal }): Promise<RouteAnswer> {
                const form = body as Readonly<Record<string, string>>;
                const cookie = cookieOf(headers, CONSENT_COOKIE);
                const token = form.consent_token;
                if (token === undefined || cookie === null || (form.decision !== 'approve' && form.decision !== 'deny')) return oauthRefused(400, 'invalid_request', 'consent_unknown');
                // The client's state, opened in memory before any statement: the flow it names is the one the decision must end.
                const opened = openState(stateKey, cookieOf(headers, STATE_COOKIE), now());
                if (!opened.ok) return oauthRefused(400, 'invalid_request', opened.reason);
                const approve = form.decision === 'approve';
                const code = approve ? mintBearerSecret() : null;
                try {
                    const decided = await decideAuthorization(database.forRequest(signal), {
                        consentTokenHash: bearerSecretHash(token), consentCookieHash: bearerSecretHash(cookie), stateHash: opened.stateHash, at: now(),
                        decision: code === null ? { approve: false } : { approve: true, codeHash: bearerSecretHash(code) },
                    });
                    if (decided === null) return oauthRefused(400, 'invalid_request', 'consent_unknown');
                    // The page's cookie ended; the state's ends with its flow's life, and opens to a flow decided already, which decides nothing.
                    const ended = { 'set-cookie': `${CONSENT_COOKIE}=; Max-Age=0; ${COOKIE_ATTRIBUTES}` };
                    const answer = code === null
                        ? redirected(decided.redirectUri, { error: 'access_denied', state: opened.state, iss }, { refusal: 'consent_denied' })
                        : redirected(decided.redirectUri, { code, state: opened.state, iss }, {});
                    return { ...answer, headers: { ...answer.headers, ...ended } };
                } catch (error) {
                    // Run, the decision ended its flow: under the connection's failure it may have run, and no retry decides it (the file's head).
                    return error instanceof AuthorizationStoreFailure && isConnectionFailure(error.code) ? failedForGood(error) : failed(error);
                }
            },
        },
        oauthToken: {
            bodyLimitBytes: TOKEN_BODY_LIMIT_BYTES,
            media: 'application/x-www-form-urlencoded',
            async handle({ body, headers, signal }): Promise<RouteAnswer> {
                // A public client never authenticates: one that does is answered as OAuth answers a client authentication it cannot take.
                if (headers.authorization !== undefined) return oauthRefused(401, 'invalid_client', 'client_authenticated', { 'www-authenticate': 'Basic realm="genesysbrain"' });
                try {
                    const granted = await tokens.grant(body as Readonly<Record<string, string>>, signal);
                    if (granted.ok) return { status: 200, body: granted.tokens, outcome: {} };
                    if (granted.status === 503) return unavailable({ refusal: granted.refusal });
                    return oauthRefused(400, granted.error, granted.refusal);
                } catch (error) {
                    return failed(error);
                }
            },
        },
    };
    for (const route of Object.values(routes)) Object.freeze(route);
    return Object.freeze(routes);
}
