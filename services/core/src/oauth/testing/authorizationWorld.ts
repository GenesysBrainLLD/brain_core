// TEST MATERIAL ONLY. The authorization server as its suites drive it: the core's harness (services/core/src/http/testing/
// harness.ts), whose composition serves the server's operations on its public listener, the identity provider its double -- the
// port's own sign-in and user state built against it, its authorization endpoint the browser's stop --, and the MCP hosts'
// documents on an HTTPS server of a TEST authority on the loopback (metadataServer.ts), every name resolved by the suite. And the person's browser, as a
// sequence of requests a suite reads at each step: the authorization request, the provider's sign-in, the provider's return and
// its consent page, the page's approval, the client's redirect; then the host's token requests in their forms. The browser keeps
// each flow's state's cookie, set at its authorization request, and posts it with that flow's page's cookie: each flow a browser of its
// own. One browser holds one cookie of each name, the last set, which a lesson of two flows in one browser passes (oauthState.test.ts).

import type { ProviderSignIn, UserStateReader } from '../../../../../packages/auth-server/src/index.ts';
import { CONSENT_COOKIE, type AuthorizationServerOptions } from '../../http/oauthRoutes.ts';
import { STATE_COOKIE } from '../stateCookie.ts';
import { startHarness, type Harness, type HarnessOptions, type Reply } from '../../http/testing/harness.ts';
import { TEST_RESOURCE } from '../../repositories/testing/edgeCredentials.ts';
import { AUTHORIZATION_URI } from '../../session/testing/identityProvider.ts';
import type { AddressLimiter } from '../addressLimits.ts';
import { createMetadataFetch } from '../clientMetadata.ts';
import { s256 } from '../tokens.ts';
import { clientDocument, HOST, metadataWorld, type MetadataWorld } from './metadataServer.ts';

/** The hosted MCP's URI, the resource the server grants: the harness's. */
export const RESOURCE = TEST_RESOURCE;

/** A host as a suite drives one: its client id, the redirect it names, its PKCE verifier, its state. */
export type Host = { readonly clientId: string; readonly redirectUri: string; readonly verifier: string; readonly state: string };

/** A host whose document at `path` lists `redirectUris`, naming the first unless told. */
export function hostAt(world: MetadataWorld, path: string, redirectUris: readonly string[], redirectUri = redirectUris[0] as string): Host {
    const clientId = world.clientId(path);
    world.paths.set(path, { document: clientDocument(clientId, redirectUris) });
    return { clientId, redirectUri, verifier: `TEST-verifier-${path.replace(/[^a-z0-9]/gi, '')}-${'v'.repeat(43)}`.slice(0, 64), state: `TEST-state-${path}` };
}

/** The authorization request's query of `host`, as an MCP host asks it, with `changes` (undefined drops a parameter). */
export function authorizationQuery(host: Host, changes: Readonly<Record<string, string | undefined>> = {}): string {
    const query = new URLSearchParams();
    const parameters: Record<string, string | undefined> = {
        response_type: 'code', client_id: host.clientId, redirect_uri: host.redirectUri, code_challenge: s256(host.verifier), code_challenge_method: 'S256',
        resource: RESOURCE, scope: 'genesysbrain', state: host.state, ...changes,
    };
    for (const [name, value] of Object.entries(parameters)) if (value !== undefined) query.set(name, value);
    return query.toString();
}

/** Where a redirect's answer sends the browser, parsed. */
export const locationOf = (reply: Reply): URL => new URL(reply.headers.get('location') ?? 'about:blank');

export type AuthorizationWorld = {
    readonly h: Harness;
    readonly hosts: MetadataWorld;
    /** A host of a document on HOST at `path`, its redirect its own HTTPS one, a loopback one listed beside it. */
    host(path?: string): Host;
    /** GET /oauth/authorize, the redirect kept. */
    authorize(query: string): Promise<Reply>;
    /** The browser at the provider, signed in as `subject`, and back at the server's callback: the provider's return's answer. */
    signedIn(providerLocation: URL, subject: string): Promise<Reply>;
    /** The consent page's token and cookie, read off its answer, and the state's cookie its flow's authorization request set. */
    pageOf(page: Reply): { readonly token: string; readonly cookie: string; readonly html: string; readonly state: string | null };
    /** The page's form posted, with the cookie given and the state's cookie of its flow unless one is given (null: none), the redirect kept. */
    consent(form: Readonly<Record<string, string>>, cookie: string | null, state?: string | null): Promise<Reply>;
    /** A person's whole authorization of `host`, approved: the client's redirect, with its code. */
    authorized(host: Host, subject: string): Promise<URL>;
    /** A token request in its form. */
    token(form: Readonly<Record<string, string>>, headers?: Readonly<Record<string, string>>): Promise<Reply>;
    /** A code of `host` redeemed whole: the token response. */
    redeemed(host: Host, code: string): Promise<Reply>;
    close(): Promise<void>;
};

export type AuthorizationWorldOptions = {
    readonly harness?: HarnessOptions;
    readonly limiter?: AddressLimiter;
    /** The provider's user state as the server asks it: the double's unless a suite wraps it. */
    readonly userState?: (inner: UserStateReader) => UserStateReader;
    /** The server's sign-in at the provider, its code exchanged at the provider's return: the double's unless a suite wraps it. */
    readonly signIn?: (inner: ProviderSignIn) => ProviderSignIn;
    readonly store?: AuthorizationServerOptions['store'];
};

export async function authorizationWorld(options: AuthorizationWorldOptions = {}): Promise<AuthorizationWorld> {
    const hosts = await metadataWorld();
    let h: Harness;
    try {
        h = await startHarness({
            ...options.harness,
            authorizationServer: {
                fetchMetadata: createMetadataFetch({ resolver: hosts.resolver, connector: hosts.connector }),
                ...(options.userState === undefined ? {} : { userState: options.userState }), ...(options.signIn === undefined ? {} : { signIn: options.signIn }),
                ...(options.limiter === undefined ? {} : { limiter: options.limiter }), ...(options.store === undefined ? {} : { store: options.store }),
            },
        });
    } catch (error) {
        await hosts.close();
        throw error;
    }
    const FORM = { 'content-type': 'application/x-www-form-urlencoded' };
    let made = 0;
    // The browser's state cookies: each authorization's by the state it sent the provider, then by its page, then by the page's cookie.
    const stateOfProvider = new Map<string, string>();
    const stateOfPage = new WeakMap<Reply, string>();
    const stateOfConsent = new Map<string, string>();
    const cookieOf = (reply: Reply, name: string): string | null => {
        const set = reply.headers.getSetCookie().find((c) => c.startsWith(`${name}=`));
        return set === undefined ? null : (set.split(';')[0] as string).slice(name.length + 1);
    };
    const world: AuthorizationWorld = {
        h, hosts,
        host(path = `/client-${++made}.json`) {
            return hostAt(hosts, path, [`https://${HOST}/callback`, 'http://127.0.0.1/callback']);
        },
        async authorize(query) {
            const asked = await h.request('GET', `/oauth/authorize?${query}`, { redirect: 'manual' });
            const state = cookieOf(asked, STATE_COOKIE);
            const provider = asked.headers.get('location');
            if (state !== null && provider !== null) stateOfProvider.set(new URL(provider).searchParams.get('state') ?? '', state);
            return asked;
        },
        async signedIn(providerLocation, subject) {
            if (`${providerLocation.origin}${providerLocation.pathname}` !== AUTHORIZATION_URI) throw new Error(`the browser was sent to ${providerLocation.href}, not the provider`);
            const back = new URL(h.idp.authorize(providerLocation.href, subject));
            const page = await h.request('GET', `${back.pathname}${back.search}`, { redirect: 'manual' });
            const state = stateOfProvider.get(providerLocation.searchParams.get('state') ?? '');
            if (state !== undefined) stateOfPage.set(page, state);
            return page;
        },
        pageOf(page) {
            const html = String(page.body);
            const token = /name="consent_token" value="([^"]*)"/.exec(html)?.[1];
            const cookie = cookieOf(page, CONSENT_COOKIE);
            if (token === undefined || cookie === null) throw new Error(`no consent page: ${page.status} ${html.slice(0, 200)}`);
            const state = stateOfPage.get(page) ?? null;
            if (state !== null) stateOfConsent.set(cookie, state);
            return { token, cookie, html, state };
        },
        consent: (form, cookie, state = cookie === null ? null : stateOfConsent.get(cookie) ?? null) => h.request('POST', '/oauth/consent', {
            redirect: 'manual', rawBody: new URLSearchParams(form).toString(),
            headers: { ...FORM, ...(cookie === null && state === null ? {} : { cookie: [cookie === null ? [] : [`${CONSENT_COOKIE}=${cookie}`], state === null ? [] : [`${STATE_COOKIE}=${state}`]].flat().join('; ') }) },
        }),
        async authorized(host, subject) {
            const asked = await world.authorize(authorizationQuery(host));
            if (asked.status !== 302) throw new Error(`the authorization answered ${asked.status}: ${JSON.stringify(asked.body)}`);
            const page = world.pageOf(await world.signedIn(locationOf(asked), subject));
            const approved = await world.consent({ consent_token: page.token, decision: 'approve' }, page.cookie);
            if (approved.status !== 302) throw new Error(`the approval answered ${approved.status}: ${JSON.stringify(approved.body)}`);
            return locationOf(approved);
        },
        token: (form, headers = {}) => h.request('POST', '/oauth/token', { rawBody: new URLSearchParams(form).toString(), headers: { ...FORM, ...headers } }),
        redeemed: (host, code) => world.token({ grant_type: 'authorization_code', code, code_verifier: host.verifier, client_id: host.clientId, redirect_uri: host.redirectUri, resource: RESOURCE }),
        async close() {
            await hosts.close();
            await h.close();
        },
    };
    return world;
}
