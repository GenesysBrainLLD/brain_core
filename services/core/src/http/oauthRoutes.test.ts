// The hosted MCP's authorization server through its routes (oauthRoutes.ts), on the core's harness whose composition serves
// them on its public listener, the identity provider its double and the MCP hosts' documents on an HTTPS server of a TEST authority
// (services/core/src/oauth/testing/authorizationWorld.ts): each of its cases attacked as a sequence beside the sequence that passes.

import { after, before, test } from 'node:test';
import { heldWaiters } from '../repositories/testing/waits.ts';
import assert from 'node:assert/strict';
import { SignInRefused, type ProviderSignIn, type UserStateReader } from '../../../../packages/auth-server/src/index.ts';
import { bearerSecretHash } from '../bearer/bearerSecret.ts';
import { createAddressLimiter } from '../oauth/addressLimits.ts';
import { NOT_IN_A_NAME } from '../oauth/clientMetadata.ts';
import { authorizationQuery, authorizationWorld, hostAt, locationOf, RESOURCE, type AuthorizationWorld, type Host } from '../oauth/testing/authorizationWorld.ts';
import { clientDocument, HOST, OTHER_HOST } from '../oauth/testing/metadataServer.ts';
import { PostgresSessionStore } from '../repositories/authenticationSessions.ts';
import { liveEdgeCredential } from '../repositories/edgeCredential.ts';
import { createSubjectSessions } from '../session/subjectSessions.ts';
import { CONSENT_COOKIE } from './oauthRoutes.ts';
import { RETRY_AFTER_SECONDS } from './problem.ts';
import { DEADLINE_GRACE_MS, PAGE_POLICY, REQUEST_DEADLINE_MS, REQUEST_LIFE_MS } from './server.ts';
import { ORIGIN } from './testing/harness.ts';

process.env.TZ = 'UTC';

/** The renewals the suite holds at the provider's question, until as many as it waits for have asked: null, none held. */
let holding: { readonly count: number; arrived: number; release: () => void; readonly released: Promise<void> } | null = null;

/** The provider's user state, held while `holding` says: the barrier that makes two renewals read their refresh before either mints. */
const held = (inner: UserStateReader): UserStateReader => ({
    async stateOf(subject, options) {
        const hold = holding;
        if (hold !== null) {
            hold.arrived += 1;
            if (hold.arrived === hold.count) hold.release();
            await hold.released;
        }
        return inner.stateOf(subject, options);
    },
});

/** The provider's code exchange held at the return, while `exchanging` is set: until the suite lets it go, or its request's signal ends it. */
let exchanging: { arrived: () => void; readonly released: Promise<void> } | null = null;

/** The server's sign-in at the provider, its exchange held while `exchanging` says: a return past its take, at the provider. */
const exchangeHeld = (inner: ProviderSignIn): ProviderSignIn => ({
    authorizationUrl: (request) => inner.authorizationUrl(request),
    async signedIn(code, request) {
        const hold = exchanging;
        if (hold !== null) {
            hold.arrived();
            // The call as the port makes it: a signal that aborts stops it with its own reason (packages/auth-server/src/signIn.ts).
            const { signal } = request;
            await Promise.race([hold.released, new Promise<never>((_, reject) => {
                if (signal?.aborted === true) reject(signal.reason); else signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
            })]);
        }
        return inner.signedIn(code, request);
    },
});

/** For a world of its own: the provider unreachable at the next exchange, once, where the suite sets it -- and what it arms first. */
let unreachableOnce: (() => void) | null = null;

/** A sign-in whose provider is unreachable once, where `unreachableOnce` says, its exchange held as the shared world's is. */
const unreachableThenHeld = (inner: ProviderSignIn): ProviderSignIn => exchangeHeld({
    authorizationUrl: (request) => inner.authorizationUrl(request),
    async signedIn(code, request) {
        const armed = unreachableOnce;
        if (armed === null) return inner.signedIn(code, request);
        unreachableOnce = null;
        armed();
        throw new SignInRefused('provider_unavailable');
    },
});

let w: AuthorizationWorld;
before(async () => {
    w = await authorizationWorld({ userState: held, signIn: exchangeHeld, limiter: createAddressLimiter({ now: () => 0, limit: { burst: 1_000_000, perSecond: 1 } }) });
});
after(async () => { await w?.close(); });

/** The family a refresh of `subject` belongs to, as its row holds it: why it closed, if it did. */
async function closure(subject: string): Promise<Array<string | null>> {
    const rows = await w.h.scratch.sql<Array<{ reason: string | null }>>`SELECT closed_reason AS reason FROM core.oauth_refresh_families WHERE subject = ${subject} ORDER BY created_at, refresh_family_id`;
    return rows.map((r) => r.reason);
}

/** OAuth's refusal a reply carries: its status and its error, none for a reply with no body. */
const oauthError = (reply: { status: number; body: unknown }) => [reply.status, (reply.body as { error?: string } | undefined)?.error];

/** The product's statements since the log was cleared, the driver's own read of the array types aside. */
const statements = () => w.h.log.statements().map((text) => text.trim()).filter((text) => !/pg_catalog\.pg_type/.test(text));

type Tokens = { readonly access_token: string; readonly token_type: string; readonly expires_in: number; readonly refresh_token: string; readonly scope: string };

/** The credential `token` names, read through the one predicate at the harness's instant, for the hosted MCP's audience. */
const admitted = async (token: string) => (await liveEdgeCredential(w.h.database.db, { tokenHash: bearerSecretHash(token), at: w.h.clock.now(), audience: 'edge-mcp' }))[0] ?? null;

/** A person's whole authorization of a new host, and its code redeemed: the host and the tokens. */
async function minted(subject: string, host: Host = w.host()): Promise<{ readonly host: Host; readonly tokens: Tokens }> {
    const back = await w.authorized(host, subject);
    const reply = await w.redeemed(host, back.searchParams.get('code') as string);
    assert.equal(reply.status, 200, JSON.stringify(reply.body));
    return { host, tokens: reply.body as Tokens };
}

const renewal = (host: Host, refresh: string, extra: Readonly<Record<string, string>> = {}) => w.token({ grant_type: 'refresh_token', refresh_token: refresh, client_id: host.clientId, ...extra });

test("the metadata: RFC 8414's members the specifications require, the issuer the configured origin, PKCE S256 alone, Client ID Metadata Documents, iss in the response; no statement", async () => {
    w.h.log.clear();
    const reply = await w.h.request('GET', '/.well-known/oauth-authorization-server');
    assert.equal(reply.status, 200);
    assert.deepEqual(reply.body, {
        issuer: ORIGIN, authorization_endpoint: `${ORIGIN}/oauth/authorize`, token_endpoint: `${ORIGIN}/oauth/token`, response_types_supported: ['code'],
        grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'],
        scopes_supported: ['genesysbrain'], client_id_metadata_document_supported: true, authorization_response_iss_parameter_supported: true,
    });
    assert.deepEqual(w.h.log.statements().filter((s) => !/pg_catalog\.pg_type/.test(s)), []);
});

test('the honest host: authorized, the person signed in at the provider, the consent page approved, the code redeemed, renewed; each gbe_ admitted through its family', async () => {
    const host = w.host();
    const asked = await w.authorize(authorizationQuery(host));
    assert.equal(asked.status, 302, JSON.stringify(asked.body));
    const page = await w.signedIn(locationOf(asked), 'alice-TEST');
    assert.equal(page.status, 200, JSON.stringify(page.body));
    assert.equal(page.headers.get('content-security-policy'), PAGE_POLICY);
    const { token, cookie, html } = w.pageOf(page);
    assert.match(html, /<strong>TEST host<\/strong>, at mcp-host\.suite\.example,/);
    const approved = await w.consent({ consent_token: token, decision: 'approve' }, cookie);
    assert.equal(approved.status, 302);
    const back = locationOf(approved);
    assert.equal(`${back.origin}${back.pathname}`, host.redirectUri);
    assert.deepEqual([back.searchParams.get('state'), back.searchParams.get('iss')], [host.state, ORIGIN]);
    const redeemed = await w.redeemed(host, back.searchParams.get('code') as string);
    assert.equal(redeemed.status, 200, JSON.stringify(redeemed.body));
    const tokens = redeemed.body as Tokens;
    assert.equal(redeemed.headers.get('cache-control'), 'no-store');
    assert.deepEqual([tokens.token_type, tokens.expires_in, tokens.scope, tokens.access_token.startsWith('gbe_'), tokens.refresh_token.startsWith('gbr_')], ['Bearer', 900, 'genesysbrain', true, true]);
    const credential = await admitted(tokens.access_token);
    assert.deepEqual(credential && { subject: credential.subject, clientId: credential.clientId, redirectClass: credential.redirectClass, resource: credential.resource },
        { subject: 'alice-TEST', clientId: host.clientId, redirectClass: 'https', resource: RESOURCE });
    w.h.clock.advance(60_000);
    const renewed = await renewal(host, tokens.refresh_token);
    assert.equal(renewed.status, 200, JSON.stringify(renewed.body));
    const next = renewed.body as Tokens;
    assert.ok(await admitted(next.access_token));
    assert.notEqual(next.refresh_token, tokens.refresh_token, 'the refresh rotated');
    assert.equal(w.hosts.asked.filter((p) => p !== '/').length > 0, true);
});

test("PKCE is mandatory and S256 alone: no challenge, plain, no method, a malformed challenge, each 400 invalid_request to the user agent, never redirected; at the token endpoint another verifier consumes nothing", async () => {
    const host = w.host();
    for (const [changes, why] of [
        [{ code_challenge: undefined }, 'no challenge'], [{ code_challenge_method: 'plain' }, 'plain'], [{ code_challenge_method: undefined }, 'no method'],
        [{ code_challenge: 'short' }, 'a malformed challenge'], [{ code_challenge_method: 's256' }, 'another spelling'],
    ] as const) {
        const reply = await w.authorize(authorizationQuery(host, changes));
        assert.deepEqual([...oauthError(reply), reply.headers.get('location')], [400, 'invalid_request', null], why);
    }
    const ok = locationOf(await w.authorize(authorizationQuery(host)));
    assert.equal(`${ok.origin}${ok.pathname}`, 'https://issuer.session-suite.example/authorize', 'the control: S256 goes on to the provider');
    // The code, redeemed with another verifier: refused, and nothing consumed -- the right one then redeems it.
    const code = (await w.authorized(host, 'pkce-TEST')).searchParams.get('code') as string;
    const wrong = await w.token({ grant_type: 'authorization_code', code, code_verifier: `${host.verifier.slice(0, -1)}X`, client_id: host.clientId, redirect_uri: host.redirectUri, resource: RESOURCE });
    assert.deepEqual(oauthError(wrong), [400, 'invalid_grant']);
    const missing = await w.token({ grant_type: 'authorization_code', code, client_id: host.clientId, redirect_uri: host.redirectUri, resource: RESOURCE });
    assert.deepEqual(oauthError(missing), [400, 'invalid_request']);
    assert.equal((await w.redeemed(host, code)).status, 200, 'the control: the verifier of the challenge');
});

test('a redirect the document does not list, or an HTTPS one on another host than the client id\'s, is answered 400 to the user agent, never redirected; at the token endpoint another redirect consumes nothing', async () => {
    const host = hostAt(w.hosts, '/redirects.json', [`https://${HOST}/callback`, `https://${OTHER_HOST}/callback`]);
    for (const [redirect, why] of [[`https://${HOST}/other`, 'unregistered'], [`https://${OTHER_HOST}/callback`, 'another host, registered']] as const) {
        const reply = await w.authorize(authorizationQuery({ ...host, redirectUri: redirect }));
        assert.deepEqual([...oauthError(reply), reply.headers.get('location')], [400, 'invalid_request', null], why);
    }
    const code = (await w.authorized(host, 'redirect-TEST')).searchParams.get('code') as string;
    const other = await w.token({ grant_type: 'authorization_code', code, code_verifier: host.verifier, client_id: host.clientId, redirect_uri: `https://${HOST}/other`, resource: RESOURCE });
    assert.deepEqual(oauthError(other), [400, 'invalid_grant']);
    assert.equal((await w.redeemed(host, code)).status, 200, 'the control: the redirect the code was sent to');
});

// @lesson -- red with the redirect classed off the URL a parser reads, the form a row holds unread (redirects.ts, readRedirect, ROW_FORM):
// one its client's document registers, which the query's grammar admits -- printable ASCII and the space --, is written, and the table's
// CHECK refuses the row the endpoint writes: 23514, a 500.
test('@lesson a redirect its document registers byte for byte that no row can hold -- its scheme in capitals, a space -- is 400 redirect_unsafe to the user agent, and no statement; the honest redirect 302 and its one statement', async () => {
    const unsafe = [`HTTPS://${HOST}/callback`, 'http://127.0.0.1/c b'];
    const host = hostAt(w.hosts, '/unsafe-redirects.json', [`https://${HOST}/callback`, ...unsafe]);
    for (const redirectUri of unsafe) {
        w.h.log.clear();
        const reply = await w.authorize(authorizationQuery({ ...host, redirectUri }));
        assert.deepEqual([...oauthError(reply), reply.headers.get('location'), w.h.answered.at(-1)?.outcome], [400, 'invalid_request', null, { refusal: 'redirect_unsafe' }], redirectUri);
        assert.deepEqual(statements(), [], `${redirectUri}: no statement`);
    }
    w.h.log.clear();
    assert.equal((await w.authorize(authorizationQuery(host))).status, 302, 'the control: the honest redirect');
    assert.deepEqual(statements().map((text) => (text.split(/\s+/)[0] as string).toLowerCase()), ['insert'], 'and its one statement');
});

test('a client id this server cannot trust is answered 400 invalid_client to the user agent: not https, its document of an address refused, of another id; nothing written', async () => {
    const host = w.host();
    w.h.log.clear();
    const notHttps = await w.authorize(authorizationQuery({ ...host, clientId: host.clientId.replace('https:', 'http:') }));
    assert.deepEqual([...oauthError(notHttps), notHttps.headers.get('location')], [400, 'invalid_client', null]);
    w.hosts.names.set(HOST, ['93.184.215.14', '169.254.169.254']);
    try {
        const metadataAddress = await w.authorize(authorizationQuery(host));
        assert.deepEqual([...oauthError(metadataAddress), metadataAddress.headers.get('location')], [400, 'invalid_client', null]);
    } finally {
        w.hosts.names.set(HOST, ['93.184.215.14']);
    }
    w.hosts.paths.set('/impostor.json', { document: clientDocument(host.clientId, [host.redirectUri]) });
    const impostor = await w.authorize(authorizationQuery({ ...host, clientId: w.hosts.clientId('/impostor.json') }));
    assert.deepEqual(oauthError(impostor), [400, 'invalid_client']);
    assert.deepEqual(w.h.log.statements().filter((s) => /oauth_authorizations/.test(s)), [], 'nothing written');
    assert.equal((await w.authorize(authorizationQuery(host))).status, 302, 'the control');
});

// @lesson -- red with the route's rule of a client's name (clientMetadata.ts, NOT_IN_A_NAME) narrower than the table's [[:cntrl:]]
// (oauth_authorizations_client_name_chk), a tab, a line feed or a carriage return let through: a name the route takes is then a row the table
// refuses, a 500. Postgres reads that class as C0 and C1 whatever the cluster's locale: the lesson compares the two at every code point.
test('@lesson a client\'s name is held to the table\'s own class, C0 and C1: the route\'s rule the cluster\'s [[:cntrl:]] at every code point; a control refused 400 cimd_document_invalid, nothing written, a tab, a line feed and a carriage return among them; a line or a paragraph separator taken, 302 and its one statement', async (t) => {
    // The cluster's class at every code point a text holds -- no NUL, no surrogate --, in one statement; the route's rule at each.
    const [row] = await w.h.scratch.sql<Array<{ points: number[] | null }>>`
        SELECT pg_catalog.array_agg(c ORDER BY c) AS points FROM pg_catalog.generate_series(1, 1114111) AS c
        WHERE (c < 55296 OR c > 57343) AND pg_catalog.chr(c) ~ '[[:cntrl:]]'`;
    const inClass = new Set(row?.points ?? []);
    const apart: number[] = [];
    for (let point = 1; point <= 0x10ffff; point += 1) {
        if (point >= 0xd800 && point <= 0xdfff) continue;
        if (NOT_IN_A_NAME.test(String.fromCodePoint(point)) !== inClass.has(point)) apart.push(point);
    }
    const hex = (point: number) => `U+${point.toString(16).toUpperCase().padStart(4, '0')}`;
    t.diagnostic(`this cluster's [[:cntrl:]]: ${inClass.size} code points, ${[...inClass].map(hex).join(' ')}`);
    assert.deepEqual(apart.slice(0, 16).map(hex), [], "the route's rule is the cluster's [[:cntrl:]] at every code point");
    assert.equal(NOT_IN_A_NAME.test('\u0000'), true, 'NUL, which no text holds, refused as well');
    for (const [character, why, taken] of [['\u0007', 'a bell', false], ['\u0009', 'a tab', false], ['\u000a', 'a line feed', false], ['\u000d', 'a carriage return', false],
        ['\u007f', 'a delete', false], ['\u0085', 'a next line', false], ['\u009f', 'the last C1 control', false], ['\u2028', 'a line separator', true], ['\u2029', 'a paragraph separator', true]] as const) {
        const path = `/name-${why.replaceAll(' ', '-')}.json`;
        const host = hostAt(w.hosts, path, [`https://${HOST}/callback`]);
        w.hosts.paths.set(path, { document: clientDocument(host.clientId, [host.redirectUri], { client_name: `TEST${character}host` }) });
        w.h.log.clear();
        const reply = await w.authorize(authorizationQuery(host));
        if (taken) {
            assert.equal(reply.status, 302, `${why}: taken`);
            assert.deepEqual(statements().map((text) => (text.split(/\s+/)[0] as string).toLowerCase()), ['insert'], `${why}: its one statement, a row the table holds`);
        } else {
            assert.deepEqual([...oauthError(reply), reply.headers.has('location'), w.h.answered.at(-1)?.outcome], [400, 'invalid_client', false, { refusal: 'cimd_document_invalid' }], why);
            assert.deepEqual(statements(), [], `${why}: nothing written`);
        }
    }
});

test('the resource is the hosted MCP\'s, its scheme and host in any case; another is 400 invalid_target; a scope but genesysbrain invalid_scope; a response type but code unsupported_response_type; each to the user agent, never redirected', async () => {
    const host = w.host();
    const refusedHere = async (changes: Readonly<Record<string, string | undefined>>) => {
        const reply = await w.authorize(authorizationQuery(host, changes));
        return [...oauthError(reply), reply.headers.get('location')];
    };
    assert.deepEqual(await refusedHere({ resource: 'https://edge.suite.example/other' }), [400, 'invalid_target', null]);
    assert.deepEqual(await refusedHere({ resource: undefined }), [400, 'invalid_target', null]);
    assert.deepEqual(await refusedHere({ scope: 'openid' }), [400, 'invalid_scope', null]);
    assert.deepEqual(await refusedHere({ response_type: 'token' }), [400, 'unsupported_response_type', null]);
    const upper = locationOf(await w.authorize(authorizationQuery(host, { resource: 'HTTPS://EDGE.SUITE.EXAMPLE/mcp' })));
    assert.equal(upper.hostname, 'issuer.session-suite.example', 'the control: the scheme and the host in capitals');
});

test('the code is consumed once: presented again with its verifier it is refused and closes the family it made, whose gbe_ and refresh then hold nowhere', async () => {
    const { host, tokens } = await minted('code-once-TEST');
    assert.ok(await admitted(tokens.access_token), 'the control');
    const code = (await w.authorized(host, 'code-once-TEST')).searchParams.get('code') as string;
    const first = await w.redeemed(host, code);
    assert.equal(first.status, 200);
    const again = await w.redeemed(host, code);
    assert.deepEqual(oauthError(again), [400, 'invalid_grant']);
    assert.equal(await admitted((first.body as Tokens).access_token), null, "the first redemption's gbe_ refused once its family is closed");
    assert.deepEqual(oauthError(await renewal(host, (first.body as Tokens).refresh_token)), [400, 'invalid_grant']);
    assert.deepEqual((await closure('code-once-TEST')).sort(), [null, 'reuse'], 'the family the code made closed, the other family of the subject untouched');
});

test('a sequential reuse: the refresh renewed, then presented again, closes its family; the heir\'s refresh and every gbe_ of it then hold nowhere', async () => {
    const { host, tokens } = await minted('reuse-TEST');
    const renewed = await renewal(host, tokens.refresh_token);
    assert.equal(renewed.status, 200);
    const reuse = await renewal(host, tokens.refresh_token);
    assert.deepEqual(oauthError(reuse), [400, 'invalid_grant']);
    assert.deepEqual(await closure('reuse-TEST'), ['reuse']);
    for (const token of [tokens.access_token, (renewed.body as Tokens).access_token]) assert.equal(await admitted(token), null);
    assert.deepEqual(oauthError(await renewal(host, (renewed.body as Tokens).refresh_token)), [400, 'invalid_grant']);
});

test('two renewals with one refresh, both past the provider before either mints: one consumes, the other closes the family, and the winner\'s gbe_ and refresh hold nowhere', async () => {
    const { host, tokens } = await minted('race-TEST');
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    holding = { count: 2, arrived: 0, release, released };
    let answers: Array<Awaited<ReturnType<typeof renewal>>>;
    try {
        answers = await Promise.all([renewal(host, tokens.refresh_token), renewal(host, tokens.refresh_token)]);
    } finally {
        holding = null;
    }
    const statuses = answers.map((a) => a.status).sort();
    assert.deepEqual(statuses, [200, 400], 'one consumes, the other is refused');
    const winner = answers.find((a) => a.status === 200)?.body as Tokens;
    assert.deepEqual(oauthError(answers.find((a) => a.status === 400) as { status: number; body: unknown }), [400, 'invalid_grant']);
    assert.deepEqual(await closure('race-TEST'), ['reuse'], 'the loser closed the family');
    assert.equal(await admitted(winner.access_token), null, "the winner's gbe_ refused once its family is closed");
    assert.deepEqual(oauthError(await renewal(host, winner.refresh_token)), [400, 'invalid_grant']);
});

test('what a family was authorized with never changes: a refresh with another client id refused, consuming and closing nothing; with another resource, invalid_target; the control renews', async () => {
    const { host, tokens } = await minted('immutables-TEST');
    const other = w.host();
    assert.deepEqual(oauthError(await renewal(other, tokens.refresh_token)), [400, 'invalid_grant'], 'another client id');
    assert.deepEqual(oauthError(await renewal(host, tokens.refresh_token, { resource: 'https://edge.suite.example/other' })), [400, 'invalid_target'], 'another resource');
    assert.deepEqual(oauthError(await renewal(host, tokens.refresh_token, { scope: 'openid' })), [400, 'invalid_scope'], 'another scope');
    assert.deepEqual(await closure('immutables-TEST'), [null], 'nothing closed');
    const renewed = await renewal(host, tokens.refresh_token, { resource: RESOURCE });
    assert.equal(renewed.status, 200, 'the control: the same client, the resource named as granted');
    const credential = await admitted((renewed.body as Tokens).access_token);
    assert.deepEqual([credential?.clientId, credential?.resource], [host.clientId, RESOURCE]);
});

test("a document that gains a loopback after the approval and goes back to all HTTPS promotes no family born with the loopback; the renewal reads no document", async () => {
    const path = '/loopback-born.json';
    const loopback = hostAt(w.hosts, path, [`https://${HOST}/callback`, 'http://127.0.0.1/callback'], 'http://127.0.0.1:49152/callback');
    const { tokens } = await minted('loopback-born-TEST', loopback);
    assert.equal((await admitted(tokens.access_token))?.redirectClass, 'loopback');
    // The document back to all HTTPS: the family keeps its class, and the renewal fetches nothing.
    w.hosts.paths.set(path, { document: clientDocument(loopback.clientId, [`https://${HOST}/callback`]) });
    const asked = w.hosts.asked.length;
    const renewed = await renewal(loopback, tokens.refresh_token);
    assert.equal(renewed.status, 200);
    assert.equal((await admitted((renewed.body as Tokens).access_token))?.redirectClass, 'loopback', 'the class the family was born with');
    assert.equal(w.hosts.asked.length, asked, 'no document read at a renewal');
    // The control: a family born on HTTPS is of its class; one born after the document gained the loopback, on HTTPS too.
    const https = hostAt(w.hosts, '/https-born.json', [`https://${HOST}/callback`]);
    const born = await minted('https-born-TEST', https);
    w.hosts.paths.set('/https-born.json', { document: clientDocument(https.clientId, [`https://${HOST}/callback`, 'http://127.0.0.1/callback']) });
    const after = await renewal(https, born.tokens.refresh_token);
    assert.equal((await admitted((after.body as Tokens).access_token))?.redirectClass, 'https');
});

test('a loopback redirect is accepted on any port, the page naming a program of this computer; localhost accepted and warned of', async () => {
    const port = 50_000 + Math.floor(w.h.clock.now() % 10_000);
    const loopback = hostAt(w.hosts, '/native.json', ['http://127.0.0.1/callback', 'http://localhost/callback'], `http://127.0.0.1:${port}/callback`);
    const asked = await w.authorize(authorizationQuery(loopback));
    assert.equal(asked.status, 302);
    const page = w.pageOf(await w.signedIn(locationOf(asked), 'native-TEST'));
    assert.match(page.html, /A program on this computer that presents itself as <strong>TEST host<\/strong>/);
    assert.doesNotMatch(page.html, /localhost/, 'the control: no warning for 127.0.0.1');
    const localhost = { ...loopback, redirectUri: 'http://localhost:4321/callback' };
    const warned = w.pageOf(await w.signedIn(locationOf(await w.authorize(authorizationQuery(localhost))), 'native-TEST'));
    assert.match(warned.html, /Warning:<\/strong> it asks to be sent back to localhost/);
});

test("the consent page loads nothing, lets no page frame it, shows no content; its approval needs the page's token and its cookie together (CSRF), and a denial sends access_denied", async () => {
    const host = w.host();
    const page = await w.signedIn(locationOf(await w.authorize(authorizationQuery(host))), 'consent-TEST');
    assert.equal(page.headers.get('content-security-policy'), PAGE_POLICY);
    assert.match(PAGE_POLICY, /frame-ancestors 'none'/);
    assert.equal(page.headers.get('x-frame-options'), 'DENY');
    const set = page.headers.getSetCookie().find((c) => c.startsWith(`${CONSENT_COOKIE}=`));
    assert.match(set ?? '', /; Path=\/; HttpOnly; Secure; SameSite=Strict$/);
    const { token, cookie, html } = w.pageOf(page);
    assert.doesNotMatch(html, /<script|<img|<link|<style|src=/i, 'nothing loaded');
    // A page of another site posts the form without the cookie, or with a cookie of another flow: nothing minted.
    assert.deepEqual(oauthError(await w.consent({ consent_token: token, decision: 'approve' }, null)), [400, 'invalid_request']);
    const other = w.pageOf(await w.signedIn(locationOf(await w.authorize(authorizationQuery(w.host()))), 'consent-TEST'));
    assert.deepEqual(oauthError(await w.consent({ consent_token: token, decision: 'approve' }, other.cookie)), [400, 'invalid_request']);
    const [{ codes }] = await w.h.scratch.sql<Array<{ codes: number }>>`SELECT count(*)::int AS codes FROM core.oauth_codes WHERE subject = 'consent-TEST'`;
    assert.equal(codes, 0);
    const denied = locationOf(await w.consent({ consent_token: other.token, decision: 'deny' }, other.cookie));
    assert.deepEqual([denied.searchParams.get('error'), denied.searchParams.get('code')], ['access_denied', null]);
    const approved = locationOf(await w.consent({ consent_token: token, decision: 'approve' }, cookie));
    assert.ok(approved.searchParams.get('code'), 'the control: the token and its cookie');
    assert.deepEqual(oauthError(await w.consent({ consent_token: token, decision: 'approve' }, cookie)), [400, 'invalid_request'], 'decided once');
});

test("the provider's return: a state of no flow, or used once already, is 400; a sign-in the provider refused is 400 access_denied to the user agent, never redirected", async () => {
    const host = w.host();
    const provider = locationOf(await w.authorize(authorizationQuery(host)));
    const back = new URL(w.h.idp.authorize(provider.href, 'return-TEST'));
    const first = await w.h.request('GET', `${back.pathname}${back.search}`, { redirect: 'manual' });
    assert.equal(first.status, 200, 'the control');
    assert.deepEqual(oauthError(await w.h.request('GET', `${back.pathname}${back.search}`, { redirect: 'manual' })), [400, 'invalid_request'], 'the state once');
    assert.deepEqual(oauthError(await w.h.request('GET', '/oauth/callback?state=TEST-no-flow&code=x', { redirect: 'manual' })), [400, 'invalid_request']);
    w.h.idp.disable('return-disabled-TEST');
    try {
        const refused = await w.signedIn(locationOf(await w.authorize(authorizationQuery(host))), 'return-disabled-TEST');
        assert.deepEqual([...oauthError(refused), refused.headers.get('location')], [400, 'access_denied', null]);
    } finally {
        w.h.idp.enable('return-disabled-TEST');
    }
});

// @lesson -- red with the provider's return's take ended only where the route gives it back (authorizationServer.ts, takeProviderReturn,
// `requestLifeMs`): an error of the provider's call that is no refusal -- the request's deadline aborting it -- leaves the flow taken, so that
// the retry the boundary's 503 asks for finds its state used: 400 state_unknown, and the person's authorization is lost.
test("@lesson a return its request's deadline ended at the provider, before the provider redeemed its code, is taken again once that request's life is past: the boundary's 503, then the same return signs in; a second return while the first is in flight is refused", async () => {
    /** A flow of `subject` sent to the provider and back: the path of its return, the provider's code in it. */
    const returnOf = async (subject: string) => {
        const back = new URL(w.h.idp.authorize(locationOf(await w.authorize(authorizationQuery(w.host()))).href, subject));
        return `${back.pathname}${back.search}`;
    };
    const callback = (path: string) => w.h.request('GET', path, { redirect: 'manual' });
    /**
     * The return of `path` sent, its exchange held at the provider: once it is there -- or answered first, a return refused before the
     * provider, which this tells and does not wait on --, the reply to come and what lets it go.
     */
    const heldAtProvider = async (path: string) => {
        let arrived!: () => void;
        const there = new Promise<void>((resolve) => { arrived = resolve; });
        let release!: () => void;
        exchanging = { arrived, released: new Promise<void>((resolve) => { release = resolve; }) };
        const reply = callback(path);
        const reached = await Promise.race([there.then(() => 'at the provider'), reply.then((answer) => `answered ${answer.status}`)]);
        exchanging = null;
        assert.equal(reached, 'at the provider', 'the return takes the flow and asks the provider');
        return { reply, release };
    };
    // The control: a return in flight at the provider, no deadline, the clock where it was: a second return of its state is refused.
    const inFlight = await returnOf('return-in-flight-TEST');
    const control = await heldAtProvider(inFlight);
    const second = await callback(inFlight);
    assert.deepEqual([...oauthError(second), w.h.answered.at(-1)?.outcome], [400, 'invalid_request', { refusal: 'state_unknown' }], 'a second return while the first is in flight');
    control.release();
    assert.equal((await control.reply).status, 200, 'the first, let go, signs in');
    // A return held at the provider, its request's deadline fired on the boundary's timer: the boundary's 503.
    const interrupted = await returnOf('return-deadline-TEST');
    const deadline = await heldAtProvider(interrupted);
    w.h.timer.fireAll();
    const reply = await deadline.reply;
    assert.deepEqual([reply.status, (reply.body as { code?: string }).code, reply.headers.get('retry-after')], [503, 'deadline_exceeded', '5']);
    // Within the request's life by the server's clock, to its last instant, the flow is still that request's; past it, the retry
    // takes the flow again, asks the provider, and signs in.
    assert.deepEqual(oauthError(await callback(interrupted)), [400, 'invalid_request'], "within its request's life");
    w.h.clock.advance(REQUEST_DEADLINE_MS + DEADLINE_GRACE_MS);
    assert.deepEqual(oauthError(await callback(interrupted)), [400, 'invalid_request'], "at its request's life's last instant");
    w.h.clock.advance(1);
    const retried = await callback(interrupted);
    assert.equal(retried.status, 200, JSON.stringify(retried.body));
    assert.match(w.pageOf(retried).html, /<strong>TEST host<\/strong>/, 'the consent page');
});

/** A reply's status, its code, its Retry-After and the outcome the boundary logged for it, in a world of the suite's. */
const answered = (world: AuthorizationWorld, reply: { readonly status: number; readonly body: unknown; readonly headers: Headers }) =>
    [reply.status, (reply.body as { code?: string }).code, reply.headers.get('retry-after'), world.h.answered.at(-1)?.outcome];

// @lesson -- red with a failure reduced to Postgres's SQLSTATE alone (authorizationServer.ts, reduced): a connection lost under a statement, its
// answer gone on the network, is code null, a 500 with no Retry-After; and red with the return's retry asked for after the boundary's 5 s
// (oauthRoutes.ts, RETURN_RETRY_AFTER_SECONDS): the flow is the first request's for that request's whole life, and the retry finds it taken.
test("@lesson a provider's return whose take's or release's answer is lost is 503, its Retry-After past the request's life, the flow that request's until then: the retry at its Retry-After signs in", async (t) => {
    // A world of its own, its client's connections through the relay that can lose an answer, its provider unreachable once where asked.
    const lossy = await authorizationWorld({ signIn: unreachableThenHeld, harness: { relay: { holding: 'cancel' } } });
    t.after(() => lossy.close());
    const relay = lossy.h.relay!;
    const returnOf = async (subject: string) => {
        const host = lossy.host();
        const back = new URL(lossy.h.idp.authorize(locationOf(await lossy.authorize(authorizationQuery(host))).href, subject));
        return { host, path: `${back.pathname}${back.search}` };
    };
    const callback = (path: string) => lossy.h.request('GET', path, { redirect: 'manual' });
    const lost = [503, 'unavailable', String(Math.ceil((REQUEST_LIFE_MS + 1) / 1000)), { failure: 'AuthorizationStoreFailure', code: 'CONNECTION_CLOSED' }];
    // The take's answer holds the flow's client id: the relay loses the next answer that holds it, its session closed.
    const taken = await returnOf('return-lost-TEST');
    const lostTake = relay.loseNextAnswer(taken.host.clientId);
    const first = await callback(taken.path);
    await lostTake;
    assert.deepEqual(answered(lossy, first), lost, 'the take');
    assert.deepEqual(oauthError(await callback(taken.path)), [400, 'invalid_request'], "within that request's life, the flow its");
    lossy.h.clock.advance(Number(first.headers.get('retry-after')) * 1000);
    const retried = await callback(taken.path);
    assert.equal(retried.status, 200, JSON.stringify(retried.body));
    assert.match(lossy.pageOf(retried).html, /<strong>TEST host<\/strong>/, 'the take: the retry at its Retry-After, the consent page');
    // The provider unreachable, the flow given back: the release's answer -- an UPDATE's, the first once the take's has passed -- lost.
    const released = await returnOf('release-lost-TEST');
    const lostRelease = new Promise<void>((resolve) => { unreachableOnce = () => { void relay.loseNextAnswer('UPDATE 1\u0000').then(resolve); }; });
    const unreachable = await callback(released.path);
    await lostRelease;
    assert.deepEqual(answered(lossy, unreachable), lost, 'the release');
    lossy.h.clock.advance(Number(unreachable.headers.get('retry-after')) * 1000);
    const back = await callback(released.path);
    assert.equal(back.status, 200, `the release: the retry at its Retry-After, the provider back: ${JSON.stringify(back.body)}`);
});

// @lesson -- red with a sign-in's or a decision's lost answer told as a 503 (oauthRoutes.ts, failedForGood): the statement run, the provider's code is
// spent and the flow signed in, or the flow ended and its code minted, and the retry a 503 asks for is refused 400, as a state or a page no one knows.
test("@lesson a sign-in's or a decision's answer lost is 500, no Retry-After: the statement ran and no retry gets past it, the person starting again from the client; a decision the server cancelled ran nothing, 503, and its retry decides (the control)", async (t) => {
    const lossy = await authorizationWorld({ signIn: unreachableThenHeld, harness: { relay: { holding: 'cancel' } } });
    t.after(() => lossy.close());
    const relay = lossy.h.relay!;
    const lost = [500, 'internal', null, { failure: 'AuthorizationStoreFailure', code: 'CONNECTION_CLOSED' }];
    // The sign-in: its return held at the provider, past the take; then its answer -- an UPDATE's, the first once let go -- lost.
    const host = lossy.host();
    const back = new URL(lossy.h.idp.authorize(locationOf(await lossy.authorize(authorizationQuery(host))).href, 'sign-in-lost-TEST'));
    const path = `${back.pathname}${back.search}`;
    let arrived!: () => void;
    const atProvider = new Promise<void>((resolve) => { arrived = resolve; });
    let release!: () => void;
    exchanging = { arrived, released: new Promise<void>((resolve) => { release = resolve; }) };
    const pending = lossy.h.request('GET', path, { redirect: 'manual' });
    await atProvider;
    exchanging = null;
    const lostSignIn = relay.loseNextAnswer('UPDATE 1\u0000');
    release();
    const signIn = await pending;
    await lostSignIn;
    assert.deepEqual(answered(lossy, signIn), lost, 'the sign-in');
    const [flow] = await lossy.h.scratch.sql<Array<{ signed: boolean }>>`SELECT signed_in_at IS NOT NULL AS signed FROM core.oauth_authorizations WHERE client_id = ${host.clientId}`;
    assert.equal(flow?.signed, true, 'the sign-in ran');
    assert.deepEqual(oauthError(await lossy.h.request('GET', path, { redirect: 'manual' })), [400, 'invalid_request'], 'the sign-in: a retry at once');
    lossy.h.clock.advance(REQUEST_LIFE_MS + 1);
    assert.deepEqual(oauthError(await lossy.h.request('GET', path, { redirect: 'manual' })), [400, 'invalid_request'], "the sign-in: a retry past the request's life");
    // The decision: its answer holds the client's redirect (its RETURNING), lost once the server ran it.
    const decider = lossy.host();
    const page = lossy.pageOf(await lossy.signedIn(locationOf(await lossy.authorize(authorizationQuery(decider))), 'decision-lost-TEST'));
    const lostDecision = relay.loseNextAnswer(decider.redirectUri);
    const decided = await lossy.consent({ consent_token: page.token, decision: 'approve' }, page.cookie);
    await lostDecision;
    assert.deepEqual(answered(lossy, decided), lost, 'the decision');
    const [codes] = await lossy.h.scratch.sql<Array<{ n: number }>>`SELECT pg_catalog.count(*)::pg_catalog.int4 AS n FROM core.oauth_codes WHERE client_id = ${decider.clientId}`;
    assert.equal(codes?.n, 1, 'the decision ran: its code minted');
    assert.deepEqual(oauthError(await lossy.consent({ consent_token: page.token, decision: 'approve' }, page.cookie)), [400, 'invalid_request'], 'the decision: its retry');
    // The control: a decision held behind the suite's lock on its flow, its wait read on the server, then cancelled by the server.
    const control = lossy.host();
    const held = lossy.pageOf(await lossy.signedIn(locationOf(await lossy.authorize(authorizationQuery(control))), 'decision-cancelled-TEST'));
    let unlock!: () => void;
    const unlocked = new Promise<void>((resolve) => { unlock = resolve; });
    let locked!: () => void;
    const taken = new Promise<void>((resolve) => { locked = resolve; });
    const lock = lossy.h.scratch.sql.begin(async (tx) => {
        await tx`SELECT 1 FROM core.oauth_authorizations WHERE client_id = ${control.clientId} FOR UPDATE`;
        locked();
        await unlocked;
    });
    await taken;
    const cancelled = await (async () => {
        try {
            const deciding = lossy.consent({ consent_token: held.token, decision: 'approve' }, held.cookie);
            let settled = false;
            deciding.then(() => { settled = true; }, () => { settled = true; });
            for (;;) {
                const waiting = await heldWaiters(lossy.h.scratch.sql, lossy.h.scratch.name);
                if (waiting.length > 0) {
                    await lossy.h.scratch.sql`SELECT pg_catalog.pg_cancel_backend(${waiting[0]!.pid}::pg_catalog.int4)`;
                    break;
                }
                if (settled) throw new Error('the decision answered without waiting on its flow');
                if (t.signal.aborted) throw new Error("the test ran out of time waiting for the decision's wait");
            }
            return await deciding;
        } finally {
            unlock();
            await lock;
        }
    })();
    assert.deepEqual(answered(lossy, cancelled), [503, 'unavailable', String(RETRY_AFTER_SECONDS), { failure: 'AuthorizationStoreFailure', code: '57014' }], 'the control: cancelled');
    const decidedAgain = await lossy.consent({ consent_token: held.token, decision: 'approve' }, held.cookie);
    assert.equal(decidedAgain.status, 302, `the control: its retry decides: ${JSON.stringify(decidedAgain.body)}`);
    assert.notEqual(locationOf(decidedAgain).searchParams.get('code'), null, 'the control: the code sent to the client');
});

test('a user disabled at the provider is refused at the next renewal, and at a redemption; enabled again, renews: the provider asked once a mint', async () => {
    const { host, tokens } = await minted('disabled-TEST');
    const asked = w.h.idp.userStates();
    w.h.idp.disable('disabled-TEST');
    assert.deepEqual(oauthError(await renewal(host, tokens.refresh_token)), [400, 'invalid_grant']);
    assert.equal(w.h.idp.userStates(), asked + 1, 'asked at the renewal');
    assert.deepEqual(await closure('disabled-TEST'), [null], 'a disable is a state, not an end: nothing closed, nothing consumed');
    w.h.idp.enable('disabled-TEST');
    const renewed = await renewal(host, tokens.refresh_token);
    assert.equal(renewed.status, 200, 'the control');
    assert.equal(w.h.idp.userStates(), asked + 2);
});

test('the barrier, revokeSubject and the closure of a compromise close the families: their gbe_ and refresh then hold nowhere; another subject\'s untouched', async () => {
    const subjects = createSubjectSessions({ store: new PostgresSessionStore(w.h.database.db), terminator: w.h.idp.terminator, now: w.h.clock.now });
    const barred = await minted('barred-TEST');
    const revoked = await minted('revoked-TEST');
    const other = await minted('bystander-TEST');
    await subjects.barSubject('barred-TEST');
    w.h.idp.create('revoked-TEST');
    await subjects.revokeSubject('revoked-TEST');
    assert.deepEqual([await closure('barred-TEST'), await closure('revoked-TEST'), await closure('bystander-TEST')], [['barred'], ['revoked'], [null]]);
    for (const { tokens } of [barred, revoked]) assert.equal(await admitted(tokens.access_token), null);
    for (const { host, tokens } of [barred, revoked]) assert.deepEqual(oauthError(await renewal(host, tokens.refresh_token)), [400, 'invalid_grant']);
    assert.ok(await admitted(other.tokens.access_token), 'the control');
    assert.equal((await renewal(other.host, other.tokens.refresh_token)).status, 200);
    // The closure of a compromise (the exchange's closeCompromise) closes the subject's families too, whose gbe_ then holds nowhere.
    const compromised = await minted('compromise-TEST');
    await w.h.signIn('compromise-TEST', { closeCompromise: true });
    assert.deepEqual(await closure('compromise-TEST'), ['compromise']);
    assert.equal(await admitted(compromised.tokens.access_token), null);
    // And a barred subject's code, its provider's sign-in still good, mints nothing: the statement reads the barrier.
    const host = w.host();
    const code = (await w.authorized(host, 'barred-TEST')).searchParams.get('code') as string;
    assert.deepEqual(oauthError(await w.redeemed(host, code)), [400, 'invalid_grant']);
    assert.deepEqual(await closure('barred-TEST'), ['barred'], 'no family made');
});

test('the authorization endpoint is limited per address before the fetch: past its limit, 429 rate_limited with Retry-After, and no document fetched', async (t) => {
    const limited = await authorizationWorld({ limiter: createAddressLimiter({ now: () => 0, limit: { burst: 2, perSecond: 1 / 60 } }) });
    t.after(() => limited.close());
    const host = hostAt(limited.hosts, '/limited.json', [`https://${HOST}/callback`]);
    for (let i = 0; i < 2; i++) assert.equal((await limited.authorize(authorizationQuery(host))).status, 302, 'the control: within the limit');
    const asked = limited.hosts.asked.length;
    const refused = await limited.authorize(authorizationQuery(host));
    assert.deepEqual([refused.status, (refused.body as { code: string }).code, refused.headers.get('retry-after')], [429, 'rate_limited', '60']);
    assert.equal(limited.hosts.asked.length, asked, 'no document fetched past the limit');
});

test('the token endpoint: a client that authenticates is invalid_client, 401; no grant type invalid_request; another unsupported_grant_type; each in OAuth\'s form', async () => {
    const authenticated = await w.token({ grant_type: 'refresh_token', refresh_token: 'x', client_id: 'y' }, { authorization: 'Basic dGVzdDp0ZXN0' });
    assert.deepEqual([...oauthError(authenticated), authenticated.headers.get('www-authenticate')], [401, 'invalid_client', 'Basic realm="genesysbrain"']);
    assert.deepEqual(oauthError(await w.token({ code: 'x' })), [400, 'invalid_request']);
    assert.deepEqual(oauthError(await w.token({ grant_type: 'password' })), [400, 'unsupported_grant_type']);
    assert.deepEqual(oauthError(await w.token({ grant_type: 'refresh_token', refresh_token: 'gbr_TEST-no-such', client_id: 'https://x.example/c.json' })), [400, 'invalid_grant']);
});

test("a gbe_ never outlives its family: minted a minute before the family's end, it ends with it", async () => {
    const { host, tokens } = await minted('family-end-TEST');
    const now = w.h.clock.now();
    await w.h.scratch.sql`UPDATE core.oauth_refresh_families SET expires_at = ${new Date(now + 60_000)} WHERE subject = 'family-end-TEST'`;
    const renewed = await renewal(host, tokens.refresh_token);
    assert.equal(renewed.status, 200);
    assert.equal((renewed.body as Tokens).expires_in, 60);
    const credential = await admitted((renewed.body as Tokens).access_token);
    assert.equal(credential?.expiresAt.getTime(), now + 60_000);
});
