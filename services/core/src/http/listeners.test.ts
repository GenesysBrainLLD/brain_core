// The core's two listeners, each a plane of the surface (services/core/src/http/application.ts), and the description
// the public one serves: the public listener answers 404 to the internal routes as to any path it does not have, the
// internal one serves them and answers 404 to the public ones; each serves exactly its plane's operations, as the
// declaration projected on the units built says them; GET /v1/openapi.json answers the committed served document, byte
// for byte, which describes those routes and no requirement a later unit brings.
//
// Needs a server: DATABASE_URL, or the pinned one (tools/db-up), as the repositories' suites.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { join } from 'node:path';
import { OPENED_TOOL_NAMES, toolOperationId } from '../../../../packages/masker-wire/src/tools.ts';
import { projectIdOf, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { SessionExchangeBound } from '../../../../packages/surface/src/index.ts';
import { servedDeclaration, servedDescription } from './surface.ts';
import { createSurfaceRoute } from './surfaceRoute.ts';
import { refusal, startHarness, type Harness, type Listener } from './testing/harness.ts';

let h: Harness;
before(async () => { h = await startHarness(); });
after(async () => { await h?.close(); });

const WAITS = { timeout: 30_000 };

const REPO = join(import.meta.dirname, '..', '..', '..', '..');
const COMMITTED = readFileSync(join(REPO, 'packages/surface/emitted/openapi-served.json'));
const PROJECT = projectIdOf('prj');

/** The product's statements since the log was cleared, the driver's own read of the array types aside. */
const statements = () => h.log.statements().map((text) => text.trim()).filter((text) => !/pg_catalog\.pg_type/.test(text));

type Served = { readonly operationId: string; readonly method: string; readonly path: string; readonly plane: string };

/** The operations the core's two listeners serve, by plane, as the boundary compiles them: the edge's plane is the masker's (tools/edge/). */
const SERVED: readonly Served[] = (servedDeclaration().operations as Array<Record<string, unknown>>)
    .filter((o) => o['x-gb-stability'] !== 'planned' && o['x-gb-plane'] !== 'edge')
    .map((o) => ({ operationId: String(o.operationId), method: String(o.method).toUpperCase(), path: String(o.path), plane: String(o['x-gb-plane']) }));

/** A path of the template, its parameters each a value of its grammar. */
const concrete = (template: string) => template.replace('{projectId}', PROJECT).replace('{jobId}', `job_${'a'.repeat(32)}`).replace('{spaceId}', spaceIdOf('s1'))
    .replace('{appId}', `app_${'a'.repeat(24)}`).replace('{keyId}', `key_${'a'.repeat(24)}`).replace('{erasureId}', `era_${'a'.repeat(32)}`)
    .replace('{requestId}', `req_${'a'.repeat(24)}`).replace('{documentId}', `doc_${'a'.repeat(32)}`).replace('{endUserId}', `eu_${'a'.repeat(24)}`).replace('{conversationId}', `conv_${'a'.repeat(24)}`)
    .replace('{grantId}', `grt_${'a'.repeat(24)}`).replace('{typeId}', `typ_${'a'.repeat(24)}`);

const listenerOfPlane = (plane: string): Listener => (plane === 'internal' ? 'internal' : 'public');

test('the public listener answers 404 to the internal routes, whatever the method, as to any path it does not have, before any statement', WAITS, async (t: TestContext) => {
    const internal = SERVED.filter((o) => o.plane === 'internal');
    assert.deepEqual(internal.map((o) => `${o.method} ${o.path}`).sort(), [
        'POST /v1/edge/admission', 'POST /v1/edge/credential', 'POST /v1/edge/identity-list', 'POST /v1/edge/job', 'POST /v1/edge/search', 'POST /v1/edge/search-admission',
        'POST /v1/edge/spaces', 'POST /v1/ingest',
    ]);
    for (const o of internal) {
        for (const method of [o.method, 'OPTIONS', 'GET']) {
            h.log.clear();
            const reply = await h.request(method, o.path, { listener: 'public', headers: { authorization: `Bearer gbs_${'A'.repeat(43)}` }, signal: t.signal });
            assert.deepEqual([reply.status, reply.body], [404, refusal('not_found')], `${method} ${o.path}`);
            assert.deepEqual(statements(), [], `${method} ${o.path}: no statement`);
        }
    }
});

test('the internal listener serves the internal routes, and answers 404 to the public ones', WAITS, async (t: TestContext) => {
    // Served: refused for its peer by the route, which only a listener that has the route answers -- the masked ingest's and the search's
    // refusal of their channel, under a ticket, a code of its own (answers.ts, channelRefused).
    for (const [path, code] of [['/v1/edge/admission', 'unauthorized'], ['/v1/edge/credential', 'unauthorized'], ['/v1/edge/job', 'unauthorized'],
        ['/v1/edge/search-admission', 'unauthorized'], ['/v1/edge/search', 'channel_refused'], ['/v1/edge/spaces', 'unauthorized'], ['/v1/edge/identity-list', 'unauthorized'],
        ['/v1/ingest', 'channel_refused']] as const) {
        const reply = await h.request('POST', path, { listener: 'internal', body: {}, signal: t.signal });
        assert.deepEqual([reply.status, reply.body], [401, refusal(code)], path);
    }
    for (const o of SERVED.filter((each) => each.plane !== 'internal')) {
        const reply = await h.request(o.method, concrete(o.path), { listener: 'internal', signal: t.signal });
        assert.deepEqual([reply.status, reply.body], [404, refusal('not_found')], `${o.method} ${o.path}`);
    }
});

test('each listener serves exactly its plane\'s operations: OPTIONS on each operation\'s path names its method there, and the other listener has no such path', WAITS, async (t: TestContext) => {
    assert.deepEqual(SERVED.map((o) => `${o.plane} ${o.operationId}`).sort(), [
        'core addAdministrator', 'core addMember', 'core adoptKey', 'core createApp', 'core createEdgeToken', 'core createKey', 'core createProject',
        'core createSession', 'core createSpace', 'core deleteApp', 'core deleteConversation', 'core deleteCurrentSession', 'core deleteDocument', 'core deleteEndUser', 'core deleteMessage', 'core forgetFacts',
        'core deleteProject', 'core deleteSpace', 'core getApp', 'core getAuthorizationServerMetadata',
        'core getCurrentCredential', 'core getJob', 'core getKey', 'core getMaskerCertificates', 'core getSurface', 'core ingestMemory',
        'core listAdministrators', 'core listApps', 'core listIdentities', 'core listKeys', 'core listMembers', 'core listProjects', 'core listSpaces', 'core oauthAuthorize', 'core oauthCallback',
        'core oauthConsent', 'core oauthToken', 'core removeAdministrator', 'core removeMember', 'core revokeKey', 'core revokeKeysHeldBy',
        'core rotateClientKey', 'core search', 'core updateApp', 'core updateProject', 'core linkIdentities', 'core vetoIdentities', 'core unmergeIdentities',
        'core removeUnmerge', 'core proposeErasure', 'core confirmErasure', 'core getErasure', 'core getErasureRecipients', 'core createEndUser', 'core askErasure', 'core askVeto',
        'core getPersonRequest', 'core listPersonRequests', 'core closePersonRequest', 'core getPolicy', 'core putPolicy', 'core createConversation', 'core listConversations', 'core sendMessage', 'core readHistory', 'core readMaskedHistory', 'core readChanges',
        'core createClosingGrant', 'core listClosingGrants', 'core deleteClosingGrant', 'core declareType', 'core closeType', 'core listTypes', 'internal internalEdgeAdmit', 'internal internalEdgeAdmitSearch', 'internal internalEdgeCredential', 'internal internalEdgeGetJob', 'internal internalEdgeListSpaces',
        'internal internalEdgeSearch', 'internal internalEdgeListIdentities', 'internal internalIngestMasked', ...OPENED_TOOL_NAMES.map((name) => `core ${toolOperationId(name)}`),
    ].sort());
    for (const o of SERVED) {
        const own = await h.request('OPTIONS', concrete(o.path), { listener: listenerOfPlane(o.plane), signal: t.signal });
        assert.equal(own.status, 204, `${o.operationId}`);
        assert.ok((own.headers.get('allow') ?? '').split(', ').includes(o.method), `${o.operationId}: ${own.headers.get('allow')}`);
        const other = await h.request('OPTIONS', concrete(o.path), { listener: o.plane === 'internal' ? 'public' : 'internal', signal: t.signal });
        assert.equal(other.status, 404, `${o.operationId} on the other listener`);
    }
});

test('GET /v1/openapi.json answers the committed served document, byte for byte, with an ETag of its SHA-256; no statement, no credential', WAITS, async (t: TestContext) => {
    h.log.clear();
    const response = await fetch(`${h.server.url}/v1/openapi.json`, { signal: t.signal });
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal(response.status, 200);
    assert.ok(bytes.equals(COMMITTED), 'the committed emission, byte for byte');
    assert.equal(response.headers.get('etag'), `"${createHash('sha256').update(COMMITTED).digest('base64url')}"`);
    assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
    assert.deepEqual(statements(), []);
});

test('GET /v1/openapi.json of an installation whose account service people reach: the committed document and that service\'s address on its root, nothing else moved, under an ETag of its own', async () => {
    const url = 'https://api.accounts.example/people';
    const told = servedDescription(url);
    const { 'x-gb-accounts': accounts, ...rest } = JSON.parse(Buffer.from(told.bytes).toString('utf8')) as Record<string, unknown>;
    assert.deepEqual([accounts, rest], [{ url }, JSON.parse(COMMITTED.toString('utf8'))]);
    assert.equal(told.etag, `"${createHash('sha256').update(told.bytes).digest('base64url')}"`);
    const answer = await createSurfaceRoute(url).handle({} as never);
    assert.deepEqual([answer.bytes, answer.headers?.etag], [told.bytes, told.etag]);
    assert.ok(Buffer.from(servedDescription(null).bytes).equals(COMMITTED), 'told of none, the committed document still');
});

/** What a raw connection to the public listener reads once it has written `bytes`, until the server closes it; ended with its test. */
function publicExchange(t: TestContext, bytes: string): Promise<string> {
    const { hostname, port } = new URL(h.server.url);
    return new Promise<string>((resolve, reject) => {
        let out = '';
        const socket = connect(Number(port), hostname, () => socket.write(bytes));
        const ended = () => {
            socket.destroy();
            reject(new Error('the test ran out of time waiting for the connection to close'));
        };
        t.signal.addEventListener('abort', ended, { once: true });
        socket.on('data', (d) => { out += d.toString('latin1'); });
        socket.on('error', () => {});
        socket.on('close', () => {
            t.signal.removeEventListener('abort', ended);
            resolve(out);
        });
    });
}

// @lesson -- red with a logout pipelined behind a body the description does not read handed to its route, its answer never
// sent: the route and the session here the real ones, and what is measured the logout's effect, not a handler's call.
test('a logout read behind a body the description does not read reaches no route, by its length or in chunks: its session stays alive, and nothing is sent; with an empty body the logout is served, and the session ends', WAITS, async (t: TestContext) => {
    const logout = async (bearer: string) => `DELETE /v1/sessions/current HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer ${bearer}\r\nGB-Request-Proof: ${await h.proofFor(bearer, 'DELETE', '/v1/sessions/current')}\r\nConnection: close\r\n\r\n`;
    // A session alive answers a job it has not 404, its own job's 404; an ended one, 401.
    const job = `/v1/projects/${PROJECT}/jobs/job_${'a'.repeat(32)}`;
    const statusFor = async (bearer: string) => (await h.request('GET', job, { headers: { authorization: `Bearer ${bearer}` }, signal: t.signal })).status;
    const statusLines = (out: string) => [...out.matchAll(/HTTP\/1\.1 (\d{3}) /g)].map((match) => match[1]);
    for (const [what, framing, body] of [
        ['by its length', 'Content-Length: 5', 'hello'],
        ['in chunks', 'Transfer-Encoding: chunked', '5\r\nhello\r\n0\r\n\r\n'],
    ] as const) {
        const bearer = await h.bearerFor(`pipelined-${framing.split(':')[0].toLowerCase()}`);
        assert.equal(await statusFor(bearer), 404, `${what}: the session alive before`);
        h.log.clear();
        const answeredBefore = h.answered.length;
        const out = await publicExchange(t, `GET /v1/openapi.json HTTP/1.1\r\nHost: x\r\n${framing}\r\n\r\n${body}${await logout(bearer)}`);
        assert.deepEqual(statusLines(out), ['200'], `${what}: the description answered, the connection closed`);
        assert.equal(await statusFor(bearer), 404, `${what}: the session alive after`);
        assert.equal(statements().length, 1, `${what}: the job's statement alone, no logout's: ${JSON.stringify(statements())}`);
        assert.deepEqual(h.answered.slice(answeredBefore).map((a) => `${a.method} ${a.path} ${a.status}`), ['GET /v1/openapi.json 200', `GET ${job} 404`], what);
    }
    // The control: an empty body, and the logout behind it is served, its statement sent and its session ended.
    const bearer = await h.bearerFor('pipelined-control');
    assert.equal(await statusFor(bearer), 404, 'the control\'s session alive before');
    h.log.clear();
    const out = await publicExchange(t, `GET /v1/openapi.json HTTP/1.1\r\nHost: x\r\nContent-Length: 0\r\n\r\n${await logout(bearer)}`);
    assert.deepEqual(statusLines(out), ['200', '204']);
    assert.equal(statements().length, 1, 'the logout\'s statement');
    assert.equal(await statusFor(bearer), 401, 'the control\'s session ended');
});

// @lesson -- red with Node answering an HTTP/1.1 request with no Host itself and closing the connection without telling the
// listener, so that the logout read behind it is handed to its route, told 503 when the close cancels its statement in time,
// and 204, its session revoked, when it does not.
test('a logout read behind a request with no Host reaches no route: refused 400, its connection closed, and the session it names alive; with its Host, the logout is served and the session ends', WAITS, async (t: TestContext) => {
    const logout = async (bearer: string) => `DELETE /v1/sessions/current HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer ${bearer}\r\nGB-Request-Proof: ${await h.proofFor(bearer, 'DELETE', '/v1/sessions/current')}\r\nConnection: close\r\n\r\n`;
    const job = `/v1/projects/${PROJECT}/jobs/job_${'a'.repeat(32)}`;
    const statusFor = async (bearer: string) => (await h.request('GET', job, { headers: { authorization: `Bearer ${bearer}` }, signal: t.signal })).status;
    const statusLines = (out: string) => [...out.matchAll(/HTTP\/1\.1 (\d{3}) /g)].map((match) => match[1]);
    const bearer = await h.bearerFor('pipelined-no-host');
    assert.equal(await statusFor(bearer), 404, 'the session alive before');
    h.log.clear();
    const answeredBefore = h.answered.length;
    const out = await publicExchange(t, `GET /v1/openapi.json HTTP/1.1\r\n\r\n${await logout(bearer)}`);
    assert.deepEqual(statusLines(out), ['400']);
    assert.deepEqual(h.answered.slice(answeredBefore).map((a) => `${a.method} ${a.path} ${a.status}`), ['GET /v1/openapi.json 400'], 'the logout answered by none');
    assert.equal(await statusFor(bearer), 404, 'the session alive after');
    assert.equal(statements().length, 1, `the job's statement alone, no logout's: ${JSON.stringify(statements())}`);
    // The control: the first request with its Host, and the logout behind it served, its session ended.
    const ended = await h.bearerFor('pipelined-no-host-control');
    const served = await publicExchange(t, `GET /v1/openapi.json HTTP/1.1\r\nHost: x\r\n\r\n${await logout(ended)}`);
    assert.deepEqual(statusLines(served), ['200', '204']);
    assert.equal(await statusFor(ended), 401, 'the control\'s session ended');
});

// @lesson -- red with the real logout behind OPTIONS over HTTP/1.0 kept alive -- a 204 with no length, after which Node closes
// the connection -- handed to its route: its session revoked with no answer on the wire when the close comes after its
// statement, told 503 when it cancels it.
test('a logout read behind an answer Node closes the connection after reaches no route: its session alive, nothing told of it; over HTTP/1.1 the logout is served and the session ends', WAITS, async (t: TestContext) => {
    const logout = async (bearer: string) => `DELETE /v1/sessions/current HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer ${bearer}\r\nGB-Request-Proof: ${await h.proofFor(bearer, 'DELETE', '/v1/sessions/current')}\r\nConnection: close\r\n\r\n`;
    const job = `/v1/projects/${PROJECT}/jobs/job_${'a'.repeat(32)}`;
    const statusFor = async (bearer: string) => (await h.request('GET', job, { headers: { authorization: `Bearer ${bearer}` }, signal: t.signal })).status;
    const statusLines = (out: string) => [...out.matchAll(/HTTP\/1\.1 (\d{3}) /g)].map((match) => match[1]);
    const bearer = await h.bearerFor('pipelined-http10');
    assert.equal(await statusFor(bearer), 404, 'the session alive before');
    h.log.clear();
    const answeredBefore = h.answered.length;
    const out = await publicExchange(t, `OPTIONS /v1/openapi.json HTTP/1.0\r\nConnection: keep-alive\r\n\r\n${await logout(bearer)}`);
    assert.deepEqual(statusLines(out), ['204']);
    assert.match(out, /\r\nconnection: close\r\n/i, 'Node\'s own close');
    assert.equal(await statusFor(bearer), 404, 'the session alive after');
    assert.equal(statements().length, 1, `the job's statement alone, no logout's: ${JSON.stringify(statements())}`);
    assert.deepEqual(h.answered.slice(answeredBefore).map((a) => `${a.method} ${a.path} ${a.status}`), ['OPTIONS /v1/openapi.json 204', `GET ${job} 404`], 'the logout answered by none');
    // The logout itself over HTTP/1.0 kept alive, its 204 with no length, its route's answer written once its statement has
    // run: served, its session ended, and the logout behind it reaches no route, its session alive.
    const first = await h.bearerFor('pipelined-http10-first');
    const second = await h.bearerFor('pipelined-http10-second');
    h.log.clear();
    const toldBefore = h.answered.length;
    const both = await publicExchange(t, `DELETE /v1/sessions/current HTTP/1.0\r\nConnection: keep-alive\r\nAuthorization: Bearer ${first}\r\nGB-Request-Proof: ${await h.proofFor(first, 'DELETE', '/v1/sessions/current')}\r\n\r\n${await logout(second)}`);
    assert.deepEqual(statusLines(both), ['204']);
    assert.match(both, /\r\nconnection: close\r\n/i, 'Node\'s own close');
    assert.equal(statements().length, 1, `the first logout's statement alone: ${JSON.stringify(statements())}`);
    assert.equal(await statusFor(first), 401, 'the first session ended');
    assert.equal(await statusFor(second), 404, 'the second session alive');
    // What discriminates: the second logout neither called nor told -- the close, had it run, would mostly cancel its
    // statement, and its session would stay alive all the same.
    assert.deepEqual(h.answered.slice(toldBefore).map((a) => `${a.method} ${a.path} ${a.status}`),
        ['DELETE /v1/sessions/current 204', `GET ${job} 401`, `GET ${job} 404`], 'the second logout answered by none');
    // The control: the same OPTIONS over HTTP/1.1, and the logout behind it served, its session ended.
    const ended = await h.bearerFor('pipelined-http10-control');
    const served = await publicExchange(t, `OPTIONS /v1/openapi.json HTTP/1.1\r\nHost: x\r\n\r\n${await logout(ended)}`);
    assert.deepEqual(statusLines(served), ['204', '204']);
    assert.equal(await statusFor(ended), 401, 'the control\'s session ended');
});

type Document = {
    paths: Record<string, Record<string, { parameters?: Array<{ $ref?: string; name?: string }>; security?: Array<Record<string, unknown>> }>>;
    components: {
        schemas: Record<string, { properties?: object; required?: string[]; additionalProperties?: boolean }>;
        parameters?: Record<string, { name: string }>;
        securitySchemes?: Record<string, unknown>;
    };
};

test('the served document describes the public listener\'s routes and nothing a later unit brings: its operations, the exchange\'s bound body with its use, the request\'s proof where a bound credential goes, the envelope\'s on the sealed route; the API key where the routes take one', () => {
    const document = JSON.parse(COMMITTED.toString('utf8')) as Document;
    const operations = Object.entries(document.paths).flatMap(([path, item]) => Object.entries(item)
        .filter(([key]) => ['get', 'post', 'put', 'patch', 'delete'].includes(key)).map(([method, operation]) => ({ route: `${method.toUpperCase()} ${path}`, operation })));
    assert.deepEqual(operations.map((o) => o.route).sort(), SERVED.filter((o) => o.plane === 'core').map((o) => `${o.method} ${o.path}`).sort());
    // The request's proof on every route a bound credential goes, none but the rotation's, whose proofs are in its body, and the sealed
    // routes', whose proof is their envelope's; the API key's scheme, and its requirement on the routes that take a key -- the job's state,
    // the current credential, the Spaces' list, the sealed ingest, the search and its tools, the feed, a conversation, their list, its turn, its history and their deletions, an
    // end user's mint and deletion, a person's requests and their state -- and on no other: an administration's route takes its session.
    const taking = (proof: string) => operations.filter((o) => (o.operation.parameters ?? []).some((p) => (p.name ?? document.components.parameters?.[String(p.$ref).split('/').pop() as string]?.name) === proof)).map((o) => o.route).sort();
    assert.deepEqual(taking('GB-Request-Proof'), [
        'DELETE /v1/projects/{projectId}', 'DELETE /v1/projects/{projectId}/apps/{appId}', 'DELETE /v1/projects/{projectId}/closing-grants/{grantId}',
        'DELETE /v1/projects/{projectId}/end-users/{endUserId}', 'DELETE /v1/projects/{projectId}/keys/{keyId}',
        'DELETE /v1/projects/{projectId}/spaces/{spaceId}', 'DELETE /v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}',
        'DELETE /v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/messages/{messageId}',
        'DELETE /v1/projects/{projectId}/spaces/{spaceId}/documents/{documentId}', 'DELETE /v1/sessions/current',
        'GET /v1/credentials/current', 'GET /v1/projects', 'GET /v1/projects/{projectId}/administrators', 'GET /v1/projects/{projectId}/apps',
        'GET /v1/projects/{projectId}/apps/{appId}', 'GET /v1/projects/{projectId}/closing-grants', 'GET /v1/projects/{projectId}/conversations', 'GET /v1/projects/{projectId}/erasures/{erasureId}',
        'GET /v1/projects/{projectId}/erasures/{erasureId}/recipients',
        'GET /v1/projects/{projectId}/jobs/{jobId}',
        'GET /v1/projects/{projectId}/keys', 'GET /v1/projects/{projectId}/keys/{keyId}', 'GET /v1/projects/{projectId}/person-requests',
        'GET /v1/projects/{projectId}/person-requests/{requestId}', 'GET /v1/projects/{projectId}/policy', 'GET /v1/projects/{projectId}/spaces',
        'GET /v1/projects/{projectId}/spaces/{spaceId}/members', 'GET /v1/projects/{projectId}/types', 'PATCH /v1/projects/{projectId}', 'PATCH /v1/projects/{projectId}/apps/{appId}',
        'POST /v1/edge-tokens', 'POST /v1/projects', 'POST /v1/projects/{projectId}/administrator-removals', 'POST /v1/projects/{projectId}/administrators',
        'POST /v1/projects/{projectId}/apps', 'POST /v1/projects/{projectId}/changes', 'POST /v1/projects/{projectId}/closing-grants', 'POST /v1/projects/{projectId}/end-users',
        'POST /v1/projects/{projectId}/erasure-proposals',
        'POST /v1/projects/{projectId}/erasure-requests', 'POST /v1/projects/{projectId}/erasures', 'POST /v1/projects/{projectId}/identity-links',
        'POST /v1/projects/{projectId}/identity-lists', 'POST /v1/projects/{projectId}/identity-unmerge-removals', 'POST /v1/projects/{projectId}/identity-unmerges', 'POST /v1/projects/{projectId}/identity-vetoes',
        'POST /v1/projects/{projectId}/key-revocations', 'POST /v1/projects/{projectId}/keys', 'POST /v1/projects/{projectId}/keys/{keyId}/adoptions',
        'POST /v1/projects/{projectId}/person-request-closures', 'POST /v1/projects/{projectId}/spaces', 'POST /v1/projects/{projectId}/spaces/{spaceId}/conversations',
        'POST /v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/history/masked',
        'POST /v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/messages/{messageId}/forget', 'POST /v1/projects/{projectId}/spaces/{spaceId}/member-removals',
        'POST /v1/projects/{projectId}/spaces/{spaceId}/members', 'POST /v1/projects/{projectId}/types', 'POST /v1/projects/{projectId}/types/{typeId}/state',
        'POST /v1/projects/{projectId}/veto-requests', 'PUT /v1/projects/{projectId}/policy',
    ]);
    // The opened tools' routes, one a tool, sealed as the search, a key taking them as it takes the search.
    const tools = OPENED_TOOL_NAMES.map((name) => `POST /v1/projects/{projectId}/tools/${name.replaceAll('_', '-')}`);
    assert.deepEqual(taking('GB-Envelope-Proof'), ['POST /v1/projects/{projectId}/search', 'POST /v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/history',
        'POST /v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/messages', 'POST /v1/projects/{projectId}/spaces/{spaceId}/memories', ...tools].sort());
    assert.ok('apiKey' in (document.components.securitySchemes ?? {}), 'the API key\'s scheme');
    assert.deepEqual(operations.filter((o) => (o.operation.security ?? []).some((requirement) => 'apiKey' in requirement)).map((o) => o.route).sort(),
        ['DELETE /v1/projects/{projectId}/end-users/{endUserId}', 'DELETE /v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}',
            'DELETE /v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/messages/{messageId}', 'GET /v1/credentials/current', 'GET /v1/projects/{projectId}/conversations', 'GET /v1/projects/{projectId}/jobs/{jobId}', 'GET /v1/projects/{projectId}/types', 'GET /v1/projects/{projectId}/person-requests/{requestId}', 'GET /v1/projects/{projectId}/spaces',
            'POST /v1/projects/{projectId}/changes', 'POST /v1/projects/{projectId}/end-users', 'POST /v1/projects/{projectId}/erasure-requests', 'POST /v1/projects/{projectId}/search',
            'POST /v1/projects/{projectId}/spaces/{spaceId}/conversations', 'POST /v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/messages',
            'POST /v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/history',
            'POST /v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/history/masked',
            'POST /v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/messages/{messageId}/forget', 'POST /v1/projects/{projectId}/spaces/{spaceId}/memories', 'POST /v1/projects/{projectId}/veto-requests', ...tools].sort());
    // The exchange's body, as the route reads it: the surface's schema of today, and the session's use.
    const exchange = document.components.schemas.SessionExchange;
    assert.deepEqual([Object.keys(exchange.properties ?? {}).sort(), exchange.required, exchange.additionalProperties],
        [[...Object.keys(SessionExchangeBound.shape), 'use'].sort(), ['providerToken', 'clientKey', 'nonceSalt', 'proof'], false]);
    assert.deepEqual(Object.keys(document.components.schemas.SessionCreated.properties ?? {}).sort(), ['bearer', 'closure', 'expiresAt', 'use']);
});
