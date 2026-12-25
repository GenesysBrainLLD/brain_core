// The CLI's identity barrier: the one module of the app that knows which library talks to the provider -- oidc-client-ts, the one the
// client rule names (.dependency-cruiser.cjs, oidc-only-behind-the-client-barrier) -- and the provider itself only by the issuer and
// the client the profile names, so that another provider is a change of the profile, not of the code. A native app's authorization code
// flow (RFC 8252; OAuth 2.1; OIDC Core 3.1): PKCE with S256, which the library makes, a redirect to a port of 127.0.0.1 opened for the
// one request, the system's browser, and the nonce the caller gives, the commitment to the client's key. It answers the ID token, which
// the core verifies, and its issuer and subject as the library decoded them, the writer a document's plan is bound to: a name, never a
// verification. A session of the core's that ends is signed in again. WHERE THE INSTALLATION HAS AN ACCOUNT SERVICE the one sign-in asks
// for its tokens too, the service's address the resource (RFC 8707), and these alone are renewed. A SIGN-IN THAT DOES NOT FINISH is refused by
// its cause, `restart_login`, in the CLI's words and the fields it admits -- a code an RFC registers, a system's code --, never a
// library's message, a provider's text or the issuer's address, which quote what the CLI was handed.

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { ErrorResponse, InMemoryWebStorage, OidcClient, WebStorageStateStore } from 'oidc-client-ts';
import { GenesysBrainError, refusedHere } from '../../../../packages/sdk/src/index.ts';
import { failureOf } from '../output.ts';

/** The path of the loopback redirect, as the realm registers the CLI's: `http://127.0.0.1:<port>/callback`. */
export const CALLBACK_PATH = '/callback';

/** How long the flow waits for the browser's redirect before it gives up, in milliseconds. */
export const SIGN_IN_WAIT_MS = 300_000;

/**
 * The errors a provider names a refusal of the flow by, the registered ones: the authorization endpoint's (RFC 6749 4.1.2.1; OIDC Core
 * 3.1.2.6) and the token endpoint's (RFC 6749 5.2). A refusal says one of them as it came, and any other text as none of them.
 */
export const SIGN_IN_ERRORS: ReadonlySet<string> = new Set([
    'invalid_request', 'unauthorized_client', 'access_denied', 'unsupported_response_type', 'invalid_scope', 'server_error', 'temporarily_unavailable',
    'interaction_required', 'login_required', 'account_selection_required', 'consent_required', 'invalid_request_uri', 'invalid_request_object',
    'request_not_supported', 'request_uri_not_supported', 'registration_not_supported', 'invalid_client', 'invalid_grant', 'unsupported_grant_type',
]);

export type SignIn = {
    /** The provider's issuer URL, the profile's: its discovery document is there. */
    readonly issuer: string;
    /** The CLI's public client at the provider, the profile's. */
    readonly clientId: string;
    /** The nonce the ID token must carry: the commitment to the client's key. */
    readonly nonce: string;
    /** Opens the authorization URL in the system's browser, or hands it to the person: the CLI's. */
    readonly open: (url: string) => Promise<void> | void;
    readonly signal?: AbortSignal;
    /** The account service's tokens asked with the ID token: its address, as the core's description writes it, and whether they may be renewed. */
    readonly account?: { readonly resource: string; readonly renewed: boolean; readonly now: () => number };
};

/** The tokens a sign-in gave for the account service, as the keychain holds them. Never printed. */
export type AccountTokens = {
    readonly format: 'gb-account-tokens/1';
    readonly access: string;
    /** Null where the provider gave none: the sign-in is made again at the access token's end. */
    readonly refresh: string | null;
    /** The access token's end, in milliseconds since the epoch. */
    readonly expiresAt: number;
    /** The address the tokens are for, byte for byte as the sign-in named it. */
    readonly resource: string;
    /** The person's subject at the provider, which a renewal's answer must name again. */
    readonly subject: string;
};

/** A sign-in the flow did not finish, `why` the CLI's words of its cause: `restart_login`, exit 3, its step to sign in again. */
const notFinished = (why: string): GenesysBrainError => refusedHere('restart_login', 'restart_login', 'The sign-in did not finish', why);

/** A provider's error as a refusal names it: a registered one as it came, any other text as none of them. */
const registered = (error: unknown): string => (typeof error === 'string' && SIGN_IN_ERRORS.has(error) ? error : 'an error no RFC registers');

/**
 * A failure of the library's as a refusal names it: the provider's error, registered, where it answered one; any other by the system's
 * code where it carries one (output.ts, failureOf) -- the discovery's or the exchange's request that did not reach the provider.
 */
function libraryFailure(error: unknown): string {
    if (error instanceof ErrorResponse) return `the provider answered an error: ${registered(error.error)}`;
    const failed = failureOf(error);
    return `the provider could not be reached, or answered otherwise than the flow asks${failed === null ? '' : `: ${failed}`}`;
}

/** The library's client of the provider, its resource on the authorization and on the token request alike. */
const clientFor = (at: Pick<SignIn, 'issuer' | 'clientId'>, redirectUri: string, scope: string, resource: string | undefined): OidcClient => new OidcClient({
    authority: at.issuer, client_id: at.clientId, redirect_uri: redirectUri, response_type: 'code', scope, ...(resource === undefined ? {} : { resource, extraTokenParams: { resource } }),
    stateStore: new WebStorageStateStore({ store: new InMemoryWebStorage() }), loadUserInfo: false,
});

/** The account service's tokens off a token answer; one with no access token or no end is no answer of the flow's. A renewal that names no next refresh token keeps `refresh`. */
function tokensOf(answer: { readonly access_token?: string; readonly refresh_token?: string; readonly expires_in?: number }, resource: string, subject: string, refresh: string | null, now: () => number): AccountTokens {
    if (typeof answer.access_token !== 'string' || answer.access_token === '' || typeof answer.expires_in !== 'number') throw notFinished('the provider answered no access token for the account service, or one with no end');
    return { format: 'gb-account-tokens/1', access: answer.access_token, refresh: answer.refresh_token ?? refresh, expiresAt: now() + answer.expires_in * 1000, resource, subject };
}

/** The account service's tokens renewed by their refresh token, which the provider takes once; refused, the person signs in again. */
export async function renewThroughProvider({ issuer, clientId, tokens, now }: Pick<SignIn, 'issuer' | 'clientId'> & { readonly tokens: AccountTokens; readonly now: () => number }): Promise<AccountTokens> {
    try {
        const client = clientFor({ issuer, clientId }, `http://127.0.0.1${CALLBACK_PATH}`, 'openid email offline_access', tokens.resource);
        const answer = await client.useRefreshToken({
            resource: tokens.resource, timeoutInSeconds: 30,
            state: { refresh_token: tokens.refresh!, session_state: null, profile: { sub: tokens.subject, iss: issuer, aud: clientId, exp: 0, iat: 0 } },
        });
        // The library holds an ID token's person to a kept ID token alone, and none is kept: held here to the sign-in's.
        if (answer.profile.sub !== tokens.subject) throw notFinished('the provider renewed the account service\'s tokens for another person');
        return tokensOf(answer, tokens.resource, tokens.subject, tokens.refresh, now);
    } catch (error) {
        if (error instanceof GenesysBrainError) throw error;
        throw notFinished(libraryFailure(error));
    }
}

/** A refresh token given up at the provider, where it takes one back: the tokens it gave end with it. */
export async function revokeThroughProvider({ issuer, clientId, refresh }: Pick<SignIn, 'issuer' | 'clientId'> & { readonly refresh: string }): Promise<void> {
    try {
        await clientFor({ issuer, clientId }, `http://127.0.0.1${CALLBACK_PATH}`, 'openid', undefined).revokeToken(refresh, 'refresh_token');
    } catch (error) {
        throw notFinished(libraryFailure(error));
    }
}

/** The authorization code flow, to its ID token, and the issuer and the subject it names. */
export async function signInThroughProvider(request: SignIn): Promise<{ readonly idToken: string; readonly issuer: string; readonly subject: string; readonly account: AccountTokens | null }> {
    let answered: ((url: string) => void) | null = null;
    let failed: ((error: Error) => void) | null = null;
    const redirected = new Promise<string>((resolve, reject) => { answered = resolve; failed = reject; });
    const server = createServer((incoming: IncomingMessage, response: ServerResponse) => {
        const url = new URL(incoming.url ?? '/', 'http://127.0.0.1');
        if (incoming.method !== 'GET' || url.pathname !== CALLBACK_PATH) {
            response.writeHead(404, { 'content-type': 'text/plain' });
            response.end('not found');
            return;
        }
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        response.end('<!doctype html><title>GenesysBrain</title><p>Signed in: this window may be closed.</p>');
        answered?.(`http://127.0.0.1:${(server.address() as { port: number }).port}${incoming.url ?? ''}`);
    });
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    const timer = setTimeout(() => failed?.(notFinished(`the browser did not come back to the CLI within ${SIGN_IN_WAIT_MS / 1000} seconds`)), SIGN_IN_WAIT_MS);
    const abort = () => failed?.(notFinished('the sign-in was interrupted'));
    request.signal?.addEventListener('abort', abort, { once: true });
    try {
        const redirectUri = `http://127.0.0.1:${(server.address() as { port: number }).port}${CALLBACK_PATH}`;
        const { account } = request;
        const scope = account === undefined ? 'openid' : `openid email${account.renewed ? ' offline_access' : ''}`;
        const client = clientFor(request, redirectUri, scope, account?.resource);
        const signin = await client.createSigninRequest({ nonce: request.nonce });
        await request.open(signin.url);
        const back = await redirected;
        const params = new URL(back).searchParams;
        if (params.has('error')) throw notFinished(`the provider refused the sign-in: ${registered(params.get('error'))}`);
        const response = await client.processSigninResponse(back);
        if (typeof response.id_token !== 'string' || response.id_token === '') throw notFinished('the provider answered no ID token');
        const { iss, sub } = response.profile as { readonly iss?: unknown; readonly sub?: unknown };
        if (typeof iss !== 'string' || iss === '' || typeof sub !== 'string' || sub === '') throw notFinished('the provider\'s ID token names no issuer or no subject');
        return { idToken: response.id_token, issuer: iss, subject: sub, account: account === undefined ? null : tokensOf(response, account.resource, sub, null, account.now) };
    } catch (error) {
        if (error instanceof GenesysBrainError) throw error;
        throw notFinished(libraryFailure(error));
    } finally {
        clearTimeout(timer);
        request.signal?.removeEventListener('abort', abort);
        server.closeAllConnections();
        await new Promise<void>((resolve) => { server.close(() => resolve()); });
    }
}
