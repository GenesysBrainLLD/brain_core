// The identity provider as a person's browser and the CLI meet it, for the clients' suites: an OpenID provider's front on HTTP,
// over the harness's double (services/core/src/session/testing/identityProvider.ts), whose tokens the core's port verifies. The
// authorization code flow of a native app (RFC 8252, OAuth 2.1, OIDC Core 3.1): discovery, the authorization endpoint, a login
// the person posts once and a provider's session after it -- a cookie, in which a later flow is silent, as a live provider is --,
// and the token endpoint, which holds the code to its PKCE verifier (S256), its client and its redirect, and answers an ID token
// carrying the request's nonce. The double has no authorization endpoint; this is it, on 127.0.0.1, in the suite's process.
//
// TEST MATERIAL ONLY: the person's password is a TEST secret of the suite's, the tokens the double's.

import { createHash, randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { AUDIENCE, AUTHORIZATION_URI, type IdentityProvider } from '../../../services/core/src/session/testing/identityProvider.ts';

/** The client the CLI's profile names, as a realm registers a native app: public, no secret. */
export const CLI_CLIENT_ID = 'genesysbrain-cli';

/** One request at the authorization endpoint, as the provider read it. */
export type AuthorizationSeen = {
    readonly clientId: string | null;
    readonly redirectUri: string | null;
    readonly nonce: string | null;
    readonly codeChallengeMethod: string | null;
    readonly scope: string | null;
    /** Every `resource` the request names (RFC 8707), as many times as it does. */
    readonly resources: readonly string[];
    /** Whether a login was asked of the person, or the provider's session answered. */
    readonly interactive: boolean;
};

export type ProviderFront = {
    /** The front's origin, http://127.0.0.1:port: the profile's issuer. */
    readonly url: string;
    /** Every request at the authorization endpoint, in order. */
    readonly authorizations: AuthorizationSeen[];
    /** The discovery documents served: the CLI's flow reads one a sign-in, which tools/clients/cost.test.ts counts. */
    readonly discoveries: () => number;
    /** The logins the person posted: a person signs in once. */
    readonly logins: () => number;
    /** Every request at the token endpoint, refused ones too: its grant and every `resource` it names. */
    readonly tokenRequests: ReadonlyArray<{ readonly grant: string | null; readonly resources: readonly string[] }>;
    /** The refresh tokens given back at the revocation endpoint. */
    readonly revoked: readonly string[];
    /** What a renewal's answer names: the person of the sign-in, another one, or no ID token at all. */
    renewsAs: 'person' | 'another' | 'none';
    /** The codes the token endpoint exchanged. */
    readonly exchanges: () => number;
    /** The provider's sessions ended, as a logout everywhere at the provider ends them: the next flow asks for a login. */
    endSessions(): void;
    /** Another person the provider knows, who logs in with `password`: a second writer on the same profile. */
    person(subject: string, password: string): void;
    close(): Promise<void>;
};

type Pending = { readonly subject: string; readonly clientId: string; readonly redirectUri: string; readonly challenge: string; readonly nonce: string; readonly token: string; readonly scope: string; readonly resource: string | null };

const readBody = (request: IncomingMessage): Promise<string> => new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
});

const s256 = (verifier: string) => createHash('sha256').update(verifier, 'ascii').digest('base64url');

function cookieOf(request: IncomingMessage, name: string): string | null {
    for (const part of (request.headers.cookie ?? '').split(';')) {
        const [key, ...value] = part.trim().split('=');
        if (key === name) return value.join('=');
    }
    return null;
}

/**
 * The front of `idp` for `person`, who logs in with `password`, and for the persons a suite adds; on the port given, or one the system
 * picks. A person sent here by this service's own sign-in, the hosted MCP's, logs in as for the CLI and goes back with the double's code.
 */
export async function providerFront(idp: IdentityProvider, person: { readonly subject: string; readonly password: string }, options: { readonly port?: number } = {}): Promise<ProviderFront> {
    const passwords = new Map<string, string>([[person.subject, person.password]]);
    const authorizations: AuthorizationSeen[] = [];
    const codes = new Map<string, Pending>();
    // Each refresh token taken once, as a public client's is (OAuth 2.1, 4.3.1).
    const refreshes = new Map<string, Pending>();
    const tokenRequests: Array<{ readonly grant: string | null; readonly resources: readonly string[] }> = [];
    const revoked: string[] = [];
    const renewal: { as: ProviderFront['renewsAs'] } = { as: 'person' };
    // The provider's sessions, by their cookie: the subject and the token of their last sign-in, which a silent flow renews.
    const sessions = new Map<string, { readonly subject: string; token: string | null }>();
    let discoveries = 0;
    let logins = 0;
    let exchanges = 0;
    let origin = '';

    const redirectWithCode = async (response: ServerResponse, query: URLSearchParams, subject: string, session: { token: string | null }, cookie?: string) => {
        const setCookie = cookie === undefined ? {} : { 'set-cookie': `gb_provider=${cookie}; HttpOnly; Path=/` };
        if (query.get('client_id') === AUDIENCE) {
            response.writeHead(302, { location: idp.authorize(`${AUTHORIZATION_URI}?${query}`, subject), ...setCookie });
            response.end();
            return true;
        }
        const nonce = query.get('nonce') ?? '';
        const claims = { nonce };
        const token = session.token === null ? await idp.token(subject, { claims }) : await idp.silent(session.token, { claims });
        if (token === null) return false;
        session.token = token;
        const code = randomBytes(24).toString('base64url');
        codes.set(code, {
            subject, clientId: query.get('client_id') ?? '', redirectUri: query.get('redirect_uri') ?? '', challenge: query.get('code_challenge') ?? '', nonce, token, scope: query.get('scope') ?? '', resource: query.get('resource'),
        });
        const target = new URL(query.get('redirect_uri') ?? '');
        target.searchParams.set('code', code);
        const state = query.get('state');
        if (state !== null) target.searchParams.set('state', state);
        response.writeHead(302, { location: target.toString(), ...setCookie });
        response.end();
        return true;
    };

    const handle = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
        const url = new URL(request.url ?? '/', origin);
        if (request.method === 'GET' && url.pathname === '/.well-known/openid-configuration') {
            discoveries += 1;
            response.writeHead(200, { 'content-type': 'application/json' });
            response.end(JSON.stringify({
                issuer: origin, authorization_endpoint: `${origin}/authorize`, token_endpoint: `${origin}/token`, jwks_uri: `${origin}/jwks`,
                response_types_supported: ['code'], subject_types_supported: ['public'], id_token_signing_alg_values_supported: ['ES256'],
                code_challenge_methods_supported: ['S256'], grant_types_supported: ['authorization_code', 'refresh_token'], revocation_endpoint: `${origin}/revoke`, token_endpoint_auth_methods_supported: ['none'],
            }));
            return;
        }
        if (request.method === 'GET' && url.pathname === '/authorize') {
            const query = url.searchParams;
            const sid = cookieOf(request, 'gb_provider');
            const session = sid === null ? undefined : sessions.get(sid);
            authorizations.push({
                clientId: query.get('client_id'), redirectUri: query.get('redirect_uri'), nonce: query.get('nonce'), codeChallengeMethod: query.get('code_challenge_method'),
                scope: query.get('scope'), resources: query.getAll('resource'),
                interactive: session === undefined,
            });
            if (query.get('response_type') !== 'code' || query.get('code_challenge_method') !== 'S256' || ![CLI_CLIENT_ID, AUDIENCE].includes(query.get('client_id') ?? '')) {
                response.writeHead(400, { 'content-type': 'text/plain' });
                response.end('the authorization request is not a code flow of the CLI with PKCE S256');
                return;
            }
            if (session !== undefined && await redirectWithCode(response, query, session.subject, session)) return;
            // No provider's session: the login page, its form carrying the authorization request back, sent by its button as a browser sends one.
            response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
            response.end(`<!doctype html><title>TEST identity provider</title><form method="post" action="/login"><input type="hidden" name="authorization" value="${encodeURIComponent(query.toString())}">`
                + '<p><label>Subject <input name="username" autofocus></label><p><label>Password <input name="password" type="password"></label><p><button>Sign in</button></form>');
            return;
        }
        if (request.method === 'POST' && url.pathname === '/login') {
            const form = new URLSearchParams(await readBody(request));
            const subject = form.get('username') ?? '';
            if (!passwords.has(subject) || form.get('password') !== passwords.get(subject)) {
                response.writeHead(401, { 'content-type': 'text/plain' });
                response.end('wrong username or password');
                return;
            }
            logins += 1;
            const sid = randomBytes(18).toString('base64url');
            const session = { subject, token: null as string | null };
            sessions.set(sid, session);
            const query = new URLSearchParams(decodeURIComponent(form.get('authorization') ?? ''));
            if (!await redirectWithCode(response, query, subject, session, sid)) {
                response.writeHead(403, { 'content-type': 'text/plain' });
                response.end('the provider refused the sign-in');
            }
            return;
        }
        if (request.method === 'POST' && url.pathname === '/token') {
            const form = new URLSearchParams(await readBody(request));
            tokenRequests.push({ grant: form.get('grant_type'), resources: form.getAll('resource') });
            const answered = (grant: Pending, idToken: string | null) => {
                const refresh = grant.scope.split(' ').includes('offline_access') ? `TEST-refresh-${randomBytes(12).toString('hex')}` : null;
                if (refresh !== null) refreshes.set(refresh, grant);
                response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
                response.end(JSON.stringify({
                    access_token: `TEST-access-${randomBytes(12).toString('hex')}`, token_type: 'Bearer', expires_in: 300, scope: grant.scope,
                    ...(idToken === null ? {} : { id_token: idToken }), ...(refresh === null ? {} : { refresh_token: refresh }),
                }));
            };
            const code = form.get('code') ?? '';
            const pending = codes.get(code);
            codes.delete(code);
            const fail = (error: string) => {
                response.writeHead(400, { 'content-type': 'application/json' });
                response.end(JSON.stringify({ error }));
            };
            if (form.get('grant_type') === 'refresh_token') {
                const presented = form.get('refresh_token') ?? '';
                const grant = refreshes.get(presented);
                refreshes.delete(presented);
                if (grant === undefined || form.get('client_id') !== grant.clientId || (form.get('resource') ?? grant.resource) !== grant.resource) return fail('invalid_grant');
                return answered(grant, renewal.as === 'none' ? null : renewal.as === 'person' ? grant.token : await idp.token(`${grant.subject}-another`, { claims: { nonce: grant.nonce } }));
            }
            if (form.get('grant_type') !== 'authorization_code' || pending === undefined) return fail('invalid_grant');
            if (form.get('client_id') !== pending.clientId || form.get('redirect_uri') !== pending.redirectUri) return fail('invalid_grant');
            if (s256(form.get('code_verifier') ?? '') !== pending.challenge) return fail('invalid_grant');
            exchanges += 1;
            return answered(pending, pending.token);
        }
        if (request.method === 'POST' && url.pathname === '/revoke') {
            const form = new URLSearchParams(await readBody(request));
            const given = form.get('token') ?? '';
            if (refreshes.delete(given)) revoked.push(given);
            response.writeHead(200);
            response.end();
            return;
        }
        response.writeHead(404, { 'content-type': 'text/plain' });
        response.end('no such endpoint');
    };

    const server: Server = createServer((request, response) => {
        handle(request, response).catch((error: unknown) => {
            if (!response.headersSent) response.writeHead(500, { 'content-type': 'text/plain' });
            response.end(String((error as Error).message ?? error));
        });
    });
    await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(options.port ?? 0, '127.0.0.1', resolve);
    });
    origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    return {
        url: origin, authorizations, tokenRequests, revoked,
        get renewsAs() { return renewal.as; },
        set renewsAs(as) { renewal.as = as; },
        discoveries: () => discoveries, logins: () => logins, exchanges: () => exchanges,
        endSessions: () => { sessions.clear(); },
        person: (subject, password) => { passwords.set(subject, password); },
        close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }),
    };
}
