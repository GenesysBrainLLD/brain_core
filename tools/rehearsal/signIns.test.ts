// A run's own sign-ins (signIns.ts): a session of a person's through the SDK, on the key her ID token commits to; and an MCP host's
// grant, each address a server names held to the settings' origins before anything is sent there, each redirect to the address and the
// state asked with, each answer to its status. Where one is not, nothing more is sent, and the failure quotes no address's query. And the
// grant renewed as it ends, by its refresh token, each sent once.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROBLEMS, generateClientKey, nonceCommitment, redact } from '../../packages/sdk/src/index.ts';
import { APP_REDIRECT_URI } from '../idp/keycloak.ts';
import { asJson } from './contracts.ts';
import { Halt } from './counting.ts';
import { Reached, SdkDoor, type Requested } from './doors.ts';
import type { RehearsalSettings } from './environment.ts';
import { hostAuthorized, sdkSession } from './signIns.ts';
import { acting } from './testing/acting.ts';
import { bare, halted, person } from './testing/bare.ts';

const CORE = 'https://core.example.invalid';
const EDGE = 'https://mcp.example.invalid';
const MCP_CLIENT = 'https://host.example.invalid/client.json';
const settings = { core: CORE, edge: EDGE, mcpClient: MCP_CLIENT } as RehearsalSettings;
const SECRETS = { state: 'TEST-the-state-cookie', consent: 'TEST-the-consent-cookie', field: 'TEST-the-consent-token', code: 'TEST-the-code-of-a-host', token: 'TEST-the-token-of-a-host', refresh: 'TEST-the-refresh-of-a-host' };

type Served = Record<'edge' | 'server' | 'authorize' | 'callback' | 'consent' | 'token', (state: string) => Partial<Requested>>;

/** An installation that authorizes a host as the core does, one answer of it given by a lesson: and every request it took. */
function authorizing(over: Partial<Served> = {}) {
    const sent: Array<{ readonly url: URL; readonly method: string; readonly body: string; readonly cookie: string | undefined; readonly form: boolean }> = [];
    let state = '';
    const json = (value: unknown): Partial<Requested> => ({ text: JSON.stringify(value) });
    const served: Served = {
        edge: () => json({ resource: `${EDGE}/mcp`, authorization_servers: [CORE] }),
        server: () => json({ issuer: CORE, authorization_endpoint: `${CORE}/oauth/authorize`, token_endpoint: `${CORE}/oauth/token` }),
        authorize: () => ({ status: 302, headers: { location: 'https://id.example.invalid/realms/TEST/auth?state=s', 'set-cookie': [`__Host-gb_state=${SECRETS.state}; Path=/; Secure`] } }),
        callback: () => ({ headers: { 'set-cookie': [`__Host-gb_consent=${SECRETS.consent}; Path=/; Secure`] }, text: `<form><input name="consent_token" value="${SECRETS.field}"></form>` }),
        consent: (state) => ({ status: 302, headers: { location: `${APP_REDIRECT_URI}?${new URLSearchParams({ code: SECRETS.code, state, iss: CORE })}` } }),
        token: () => json({ access_token: SECRETS.token, token_type: 'Bearer', expires_in: 900, refresh_token: SECRETS.refresh }),
        ...over,
    };
    const routes: Readonly<Record<string, keyof Served>> = {
        '/.well-known/oauth-protected-resource/mcp': 'edge', '/.well-known/oauth-authorization-server': 'server', '/oauth/authorize': 'authorize', '/oauth/callback': 'callback', '/oauth/consent': 'consent', '/oauth/token': 'token',
    };
    const returns: string[] = [];
    const installed = bare({
        async https(_what, address, request) {
            const url = new URL(address);
            sent.push({ url, method: request.method ?? 'GET', body: request.body ?? '', cookie: request.headers?.cookie, form: request.headers?.['content-type'] === 'application/x-www-form-urlencoded' });
            if (url.pathname === '/oauth/authorize') state = url.searchParams.get('state') ?? '';
            return { status: 200, headers: {}, text: '', ...served[routes[url.pathname] as keyof Served](state) };
        },
        issuer: { signedIn: async (_person, start, returnsTo) => { returns.push(start, returnsTo); return new URL(`${returnsTo}?code=TEST-core-code&state=s`); } },
    });
    const reached = new Reached();
    return { installed, sent, reached, returns, granted: (halt = new Halt()) => hostAuthorized(installed, halt, settings, person('owner'), reached) };
}

test("a host's grant comes of the edge's metadata, the person's sign-in and her consent, each request of it what the protocol asks", async () => {
    const host = authorizing();
    assert.deepEqual(await host.granted(), { resource: `${EDGE}/mcp`, endpoint: `${CORE}/oauth/token`, token: SECRETS.token, refresh: SECRETS.refresh, endsAt: 900_000 });
    assert.deepEqual([...host.reached.operations.keys()], ['getProtectedResourceMetadata', 'getAuthorizationServerMetadata', 'oauthAuthorize', 'oauthCallback', 'oauthConsent', 'oauthToken']);
    assert.deepEqual(host.returns, ['https://id.example.invalid/realms/TEST/auth?state=s', `${CORE}/oauth/callback`], 'she comes back to the core alone');
    const [, , authorize, callback, consent, token] = host.sent;
    const asked = (authorize?.url.searchParams ?? new URLSearchParams());
    assert.deepEqual(['response_type', 'client_id', 'redirect_uri', 'resource', 'scope', 'code_challenge_method'].map((name) => asked.get(name)), ['code', MCP_CLIENT, APP_REDIRECT_URI, `${EDGE}/mcp`, 'genesysbrain', 'S256']);
    assert.equal(callback?.cookie, `__Host-gb_state=${SECRETS.state}`);
    assert.deepEqual(host.sent.map((s) => [s.method, s.form]), [['GET', false], ['GET', false], ['GET', false], ['GET', false], ['POST', true], ['POST', true]]);
    assert.deepEqual([consent?.method, consent?.body, consent?.cookie], ['POST', `consent_token=${SECRETS.field}&decision=approve`, `__Host-gb_consent=${SECRETS.consent}; __Host-gb_state=${SECRETS.state}`]);
    const exchanged = new URLSearchParams(token?.body ?? '');
    assert.deepEqual([exchanged.get('code'), exchanged.get('resource'), exchanged.get('client_id')], [SECRETS.code, `${EDGE}/mcp`, MCP_CLIENT]);
    const verifier = exchanged.get('code_verifier') ?? '';
    assert.equal(Buffer.from(await crypto.subtle.digest('SHA-256', Buffer.from(verifier))).toString('base64url'), asked.get('code_challenge'));
    for (const secret of [...Object.values(SECRETS), verifier, asked.get('state') as string]) assert.equal(redact(`x ${secret} x`), 'x [redacted] x', 'every secret of it known to the process');
});

test('an address a server names that is not at the origin the settings give stops the grant before anything goes there', async () => {
    const json = (value: unknown) => () => ({ text: JSON.stringify(value) });
    const server = { issuer: CORE, authorization_endpoint: `${CORE}/oauth/authorize`, token_endpoint: `${CORE}/oauth/token` };
    const edge = { resource: `${EDGE}/mcp`, authorization_servers: [CORE] };
    for (const [over, why] of [
        [{ edge: json({ ...edge, resource: 'https://other.example.invalid/mcp' }) }, /the edge's resource is not at https:\/\/mcp/], [{ edge: json({ ...edge, resource: undefined }) }, /the edge's resource is not at/],
        ...[['https://other.example.invalid'], undefined].map((authorization_servers) => [{ edge: json({ ...edge, authorization_servers }) }, /authorization server is not the core/] as const), [{ server: json({ ...server, issuer: EDGE }) }, /authorization server is not the core/],
        [{ server: json({ ...server, authorization_endpoint: 'https://other.example.invalid/authorize' }) }, /the authorization endpoint is not at/], [{ server: json({ ...server, token_endpoint: 'https://other.example.invalid/token' }) }, /the token endpoint is not at/],
        [{ server: json({ ...server, token_endpoint: `http://core.example.invalid/oauth/token` }) }, /the token endpoint is not at/],
    ] as const) {
        const host = authorizing(over);
        await assert.rejects(host.granted(), why);
        assert.deepEqual([host.sent.length, host.sent.every((s) => [CORE, EDGE].includes(s.url.origin) && s.body === '')], [2, true], String(why));
    }
});

test("a consent sent back elsewhere, with another state, in another's name or with no code sends no code and no verifier on", async () => {
    const back = (over: object, address = APP_REDIRECT_URI) => (state: string): Partial<Requested> => ({ status: 302, headers: { location: `${address}?${new URLSearchParams({ code: SECRETS.code, state, iss: CORE, ...over })}` } });
    assert.equal((await authorizing({ consent: back({}) }).granted()).token, SECRETS.token);
    for (const consent of [back({}, 'https://other.example.invalid/cb'), back({}, `${APP_REDIRECT_URI}/more`), back({ state: 'other' }), back({ iss: EDGE }), back({ code: '' }), () => ({ status: 302, headers: {} })]) {
        const host = authorizing({ consent });
        const failure = await host.granted().then(() => assert.fail('it was granted'), (e: Error) => e);
        assert.match(failure.message, /did not send the host back/);
        assert.equal(failure.message.includes(SECRETS.code), false);
        assert.equal(host.sent.some((s) => s.url.pathname === '/oauth/token'), false);
    }
});

test("an answer of another status, with no cookie, no consent to give or no bearer stops the grant, and says what was asked, never an address's query", async () => {
    for (const [over, why] of [
        [{ authorize: () => ({ status: 400 }) }, /^the authorization: answered 400$/], [{ authorize: () => ({ status: 302, headers: { location: 'https://id.example.invalid/' } }) }, /set no __Host-gb_state cookie/],
        [{ callback: () => ({ status: 403 }) }, /^the core's callback: answered 403$/], [{ callback: () => ({ headers: { 'set-cookie': `__Host-gb_consent=${SECRETS.consent}` }, text: '<p>' }) }, /served no consent/],
        [{ consent: () => ({ status: 200 }) }, /^her consent: answered 200$/], [{ token: () => ({ status: 400, text: SECRETS.code }) }, /^the token endpoint: answered 400$/],
        ...[{ access_token: undefined }, { token_type: 'mac' }, { expires_in: undefined }, { refresh_token: undefined }].map((wrong) => [{
            token: () => ({ text: JSON.stringify({ access_token: 'x', token_type: 'Bearer', expires_in: 900, refresh_token: 'y', ...wrong }) }),
        }, /answered no bearer/] as const),
    ] as const) await assert.rejects(authorizing(over).granted(), { message: why });
    const stopped = authorizing();
    await assert.rejects(stopped.granted(halted()), /TEST stopped/);
    assert.equal(stopped.sent.length, 0);
});

test("a host's grant is renewed as it would end within a call, by its refresh token, each sent once, and the call goes with the next bearer", async (t) => {
    const forms: string[] = [];
    const bearers: string[] = [];
    let renewed = 0;
    const host = { resource: `${EDGE}/mcp`, endpoint: `${CORE}/oauth/token`, token: 'TEST-bearer-0', refresh: 'TEST-refresh-0', endsAt: 900_000 };
    const { r, at } = acting(t, { host }, {
        async https(_what, address, request) {
            if (address === `${CORE}/oauth/token`) {
                forms.push(request.body ?? '');
                renewed += 1;
                return { status: 200, headers: {}, text: JSON.stringify({ access_token: `TEST-bearer-${renewed}`, token_type: 'Bearer', expires_in: 900, refresh_token: `TEST-refresh-${renewed}` }) };
            }
            bearers.push(request.headers?.authorization ?? '');
            return { status: 200, headers: {}, text: JSON.stringify({ jsonrpc: '2.0', id: asJson(JSON.parse(request.body ?? '')).id, result: { tools: [] } }) };
        },
    }, settings);
    for (const ms of [0, 599_000, 600_000, 601_000, 1_300_000]) {
        at.ms = ms;
        await r.hosted.rpc('tools/list', {});
    }
    assert.deepEqual(bearers, ['TEST-bearer-0', 'TEST-bearer-0', 'TEST-bearer-1', 'TEST-bearer-1', 'TEST-bearer-2'].map((b) => `Bearer ${b}`));
    assert.deepEqual(forms.map((f) => Object.fromEntries(new URLSearchParams(f))), [0, 1].map((n) => ({ grant_type: 'refresh_token', refresh_token: `TEST-refresh-${n}`, client_id: MCP_CLIENT, resource: `${EDGE}/mcp` })));
});

test("a session through the SDK is asked with her ID token on the key it commits to, of the use asked, and a refusal gives no credential", async () => {
    const asked: Array<Readonly<Record<string, unknown>>> = [];
    const nonces: string[] = [];
    const opened = async (answer: () => unknown, bound?: Awaited<ReturnType<typeof generateClientKey>>) => {
        const client = { call: async (_operation: string, input: object) => { asked.push(asJson(input)); return answer(); } };
        const installed = bare({ client: () => client as never, issuer: { idToken: async (_person, nonce) => { nonces.push(nonce); return 'TEST-id-token'; } } });
        return sdkSession(installed, new SdkDoor(installed, new Halt(), new Reached()), person('owner'), 'admin', bound);
    };
    const session = await opened(() => ({ bearer: 'gbs_TEST', use: 'admin', expiresAt: '2026-12-17T12:00:00.000Z' }));
    assert.deepEqual([session.refused, session.credential?.kind, session.credential?.bearer, session.credential?.clientKey === asked[0]?.clientKey, asked[0]?.use, asked[0]?.providerToken], [null, 'session', 'gbs_TEST', true, 'admin', 'TEST-id-token']);
    const problem = { code: 'client_proof_invalid', status: PROBLEMS.client_proof_invalid.status, action: PROBLEMS.client_proof_invalid.action };
    const bound = await generateClientKey();
    const refused = await opened(() => { throw Object.assign(new Error('TEST'), { toProblem: () => problem }); }, bound);
    assert.deepEqual([refused.refused, refused.credential], [problem, null]);
    assert.notEqual(asked[1]?.clientKey, bound, 'the session is asked on a key of its own, which her token does not commit to');
    const commitments = [asked[0]?.clientKey, bound].map((key, i) => nonceCommitment((key as typeof bound).thumbprint, asked[i]?.nonceSalt as never));
    assert.deepEqual(nonces, await Promise.all(commitments), 'her token commits to the key the session is asked on, and to another where one is given');
});
