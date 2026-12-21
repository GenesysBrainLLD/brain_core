// TEST MATERIAL ONLY. A hosted MCP's host authorized by the product's authorization server, as an MCP host and a person's browser
// do it against a product ./tools/up turned on: the edge's protected resource read, the authorization asked for the host's document
// (services/core/src/oauth/testing/authorizationWorld.ts, hostAt), the person signed in at the identity provider's front and her
// consent given, the code exchanged for the edge's token. And the one request each step makes, its redirect kept, TLS under the
// authority the folder's material gives. The product's lesson (tools/product/up.test.ts) and the final proof (tools/final-proof/) drive it.

import assert from 'node:assert/strict';
import { request as httpRequest, type IncomingHttpHeaders } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { CONSENT_COOKIE } from '../../../services/core/src/http/oauthRoutes.ts';
import { STATE_COOKIE } from '../../../services/core/src/oauth/stateCookie.ts';
import { authorizationQuery, hostAt } from '../../../services/core/src/oauth/testing/authorizationWorld.ts';
import { HOST, type MetadataWorld } from '../../../services/core/src/oauth/testing/metadataServer.ts';

export type Answer = { readonly status: number; readonly headers: IncomingHttpHeaders; readonly text: string };

/** One request, its redirect kept, its answer whole; TLS under the authority given. */
export const asked = (url: string, init: { readonly method?: string; readonly headers?: Readonly<Record<string, string>>; readonly body?: string; readonly ca?: string } = {}): Promise<Answer> => new Promise((resolve, reject) => {
    const options = { method: init.method ?? 'GET', agent: false, headers: { ...init.headers, ...(init.body === undefined ? {} : { 'content-length': String(Buffer.byteLength(init.body)) }) } };
    const request = url.startsWith('https:') ? httpsRequest(url, { ...options, ca: init.ca }) : httpRequest(url, options);
    request.on('response', (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('error', reject);
        response.on('end', () => resolve({ status: response.statusCode ?? 0, headers: response.headers, text: Buffer.concat(chunks).toString('utf8') }));
    });
    request.on('error', reject);
    request.end(init.body);
});

export const FORM = { 'content-type': 'application/x-www-form-urlencoded' };
export const form = (fields: Readonly<Record<string, string>>) => new URLSearchParams(fields).toString();
export const locationOf = ({ status, headers, text }: Answer): URL => {
    assert.equal(status, 302, text);
    return new URL(String(headers.location));
};

/** Where the product answers: its API's address as a profile connects to it, its edge's origin, and the authority of the edge's TLS. */
export type ProductAt = { readonly api: string; readonly edgeOrigin: string; readonly authority: string };

/**
 * The edge's MCP token of the host whose document `path` of `hosts` serves, the person `person` approving it at the authorization server:
 * the resource the edge's metadata names, and the token the code is exchanged for, a gbe_ of the audience edge-mcp.
 */
export async function hostToken(at: ProductAt, hosts: MetadataWorld, path: string, person: { readonly subject: string; readonly password: string }): Promise<{ readonly resource: string; readonly token: string }> {
    const { api, edgeOrigin, authority } = at;
    const metadata = JSON.parse((await asked(`${edgeOrigin}/.well-known/oauth-protected-resource/mcp`, { ca: authority })).text) as { readonly resource: string; readonly authorization_servers: readonly string[] };
    const server = JSON.parse((await asked(`${api}/.well-known/oauth-authorization-server`)).text) as { readonly issuer: string; readonly authorization_endpoint: string };
    assert.deepEqual([metadata.authorization_servers, metadata.resource], [[server.issuer], `${edgeOrigin}/mcp`]);
    const atApi = (url: string | URL) => `${api}${new URL(url).pathname}${new URL(url).search}`;
    const host = hostAt(hosts, path, [`https://${HOST}/callback`]);
    const authorized = await asked(`${atApi(server.authorization_endpoint)}?${authorizationQuery(host, { resource: metadata.resource })}`);
    const provider = locationOf(authorized);
    // The client's state, which the browser carries in the cookie the authorization set, to the consent's POST.
    const stateCookie = String(authorized.headers['set-cookie']).split(';')[0] as string;
    assert.ok(stateCookie.startsWith(`${STATE_COOKIE}=`), String(authorized.headers['set-cookie']));
    const front = locationOf(await asked(provider.href, { ca: authority }));
    const login = await asked(front.href);
    assert.match(login.text, /<button>/, 'sent by a person\'s browser');
    const returned = locationOf(await asked(new URL('/login', front).href, {
        method: 'POST', headers: FORM, body: form({ authorization: /name="authorization" value="([^"]*)"/.exec(login.text)![1] as string, username: person.subject, password: person.password }),
    }));
    assert.equal(`${returned.origin}${returned.pathname}`, `${server.issuer}/oauth/callback`);
    const page = await asked(atApi(returned));
    const cookie = String(page.headers['set-cookie']).split(';')[0] as string;
    assert.ok(page.status === 200 && cookie.startsWith(`${CONSENT_COOKIE}=`), page.text);
    const approved = locationOf(await asked(`${api}/oauth/consent`, {
        method: 'POST', headers: { ...FORM, cookie: `${cookie}; ${stateCookie}` }, body: form({ consent_token: /name="consent_token" value="([^"]*)"/.exec(page.text)![1] as string, decision: 'approve' }),
    }));
    assert.equal(approved.searchParams.get('state'), host.state, 'the client\'s state, given back');
    const tokens = await asked(`${api}/oauth/token`, { method: 'POST', headers: FORM, body: form({
        grant_type: 'authorization_code', code: approved.searchParams.get('code') ?? '', code_verifier: host.verifier, client_id: host.clientId, redirect_uri: host.redirectUri, resource: metadata.resource,
    }) });
    assert.equal(tokens.status, 200, tokens.text);
    return { resource: metadata.resource, token: (JSON.parse(tokens.text) as { access_token: string }).access_token };
}
