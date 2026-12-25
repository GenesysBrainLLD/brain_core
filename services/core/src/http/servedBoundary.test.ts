// The boundary on the routes the core serves -- the declaration projected on the units built, both listeners --, each route's handler
// this suite's own, which counts its calls: requests no route of the core should see. An Expect other than 100-continue, on each
// operation served: 417 expectation_failed, a problem of the table, and no handler called; the same request expecting 100-continue
// asked for its body and handed to its handler, twelve requests. A pipelined logout: a body the description does not read, the logout
// behind it in the same write -- the description answered, the connection closed, the logout's handler never called --, framed by its
// length and in chunks; with an empty body, both served; the same behind a request with no Host, and behind an answer Node closes the
// connection after. No database: what the real logout does, behind such an answer and not, is services/core/src/http/listeners.test.ts's.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { OPENED_TOOL_NAMES, toolOperationId } from '../../../../packages/masker-wire/src/tools.ts';
import { projectIdOf, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { createRequestListener, startHttpServer, type Handler, type ListenerPlane, type StartedServer } from './server.ts';
import { servedDeclaration } from './surface.ts';
import { refusal } from './testing/refusals.ts';

process.env.TZ = 'UTC';

type Served = { readonly operationId: string; readonly method: string; readonly path: string; readonly plane: ListenerPlane; readonly form: boolean };

/** The form an OAuth endpoint's declaration takes, which a handler reads where the declaration does and only there. */
const FORM = 'application/x-www-form-urlencoded';

/** The operations each of the core's two listeners serves, as the boundary compiles them: the edge's plane is the masker's (tools/edge/). */
const SERVED: readonly Served[] = (servedDeclaration().operations as Array<Record<string, unknown>>)
    .filter((o) => o['x-gb-stability'] !== 'planned' && o['x-gb-plane'] !== 'edge')
    .map((o) => ({
        operationId: String(o.operationId), method: String(o.method).toUpperCase(), path: String(o.path), plane: o['x-gb-plane'] as ListenerPlane,
        form: Object.hasOwn(((o.requestBody as { content?: object } | undefined)?.content ?? {}), FORM),
    }));

/** A path of the template, its parameters each a value of its grammar. */
const concrete = (template: string) => template.replace('{projectId}', projectIdOf('prj')).replace('{jobId}', `job_${'a'.repeat(32)}`).replace('{spaceId}', spaceIdOf('s1'))
    .replace('{appId}', `app_${'a'.repeat(24)}`).replace('{keyId}', `key_${'a'.repeat(24)}`).replace('{erasureId}', `era_${'a'.repeat(32)}`)
    .replace('{requestId}', `req_${'a'.repeat(24)}`).replace('{documentId}', `doc_${'a'.repeat(32)}`).replace('{endUserId}', `eu_${'a'.repeat(24)}`).replace('{conversationId}', `conv_${'a'.repeat(24)}`)
    .replace('{messageId}', '4'.repeat(32))
    .replace('{grantId}', `grt_${'a'.repeat(24)}`).replace('{typeId}', `typ_${'a'.repeat(24)}`);

/** Every handler call, by operationId, in order. */
const called: string[] = [];

/**
 * A handler for each operation of `plane`, which records its call and answers 200 with the operation's id: a POST's reads
 * a body, as the core's do, a form where its declaration takes one, and a GET's or a DELETE's none, as the description's, the
 * job's state's and the logout's.
 */
function counting(plane: ListenerPlane): Record<string, Handler> {
    return Object.fromEntries(SERVED.filter((o) => o.plane === plane).map((o) => [o.operationId, {
        bodyLimitBytes: o.method === 'POST' ? 128 : 0,
        ...(o.form ? { media: FORM } : { bodyStructure: { depth: 8, values: 64, keys: 32 } }),
        async handle() {
            called.push(o.operationId);
            return { status: 200, body: { id: o.operationId } };
        },
    } satisfies Handler]));
}

const servers = new Map<ListenerPlane, StartedServer>();
before(async () => {
    for (const plane of ['core', 'internal'] as const) servers.set(plane, await startHttpServer(createRequestListener({ plane, handlers: counting(plane) }), { port: 0 }));
});
after(async () => {
    for (const server of servers.values()) await server.close();
});

const WAITS = { timeout: 20_000 };

/** What a raw connection to the listener of `plane` reads once it has written `bytes`, until the server closes it; ended with its test. */
function exchange(t: TestContext, plane: ListenerPlane, bytes: string): Promise<string> {
    const { hostname, port } = new URL((servers.get(plane) as StartedServer).url);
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

/** The status of every answer read, in order. */
const statusLines = (out: string) => [...out.matchAll(/HTTP\/1\.1 (\d{3}) /g)].map((match) => match[1]);

// @lesson -- red with Node answering an Expect other than 100-continue itself, 417 and bare, on every route the core
// serves: twelve requests.
test('an Expect other than 100-continue, on each operation served, is 417 expectation_failed and calls no handler; the same request expecting 100-continue is asked for its body and handed to its handler', WAITS, async (t: TestContext) => {
    assert.deepEqual(SERVED.map((o) => o.operationId).sort(), [
        'addAdministrator', 'addMember', 'adoptKey', 'createApp', 'createConversation', 'createEdgeToken', 'createKey', 'createProject', 'createSession', 'createSpace', 'deleteApp',
        'deleteConversation', 'deleteCurrentSession', 'deleteDocument', 'deleteEndUser', 'deleteMessage', 'deleteProject', 'deleteSpace', 'forgetFacts', 'getApp', 'getAuthorizationServerMetadata', 'getCurrentCredential', 'getJob', 'getKey', 'getMaskerCertificates', 'getSurface',
        'ingestMemory', 'internalEdgeAdmit', 'internalEdgeAdmitSearch', 'internalEdgeCredential', 'internalEdgeGetJob', 'internalEdgeListIdentities', 'internalEdgeListSpaces',
        'internalEdgeSearch', 'internalIngestMasked', 'listAdministrators', 'listApps', 'listKeys', 'listMembers', 'listProjects', 'listSpaces', 'oauthAuthorize', 'oauthCallback', 'oauthConsent', 'oauthToken',
        'removeAdministrator', 'removeMember', 'revokeKey', 'revokeKeysHeldBy', 'rotateClientKey', 'search', 'sendMessage', 'readChanges', 'readHistory', 'readMaskedHistory', 'updateApp', 'updateProject',
        'linkIdentities', 'vetoIdentities', 'unmergeIdentities', 'removeUnmerge', 'listIdentities', 'proposeErasure', 'confirmErasure', 'getErasure', 'getErasureRecipients', 'createEndUser', 'askErasure',
        'askVeto', 'getPersonRequest', 'listPersonRequests', 'closePersonRequest', 'getPolicy', 'putPolicy', 'createClosingGrant', 'listClosingGrants', 'deleteClosingGrant',
        'declareType', 'closeType', 'listTypes', 'listConversations',
        ...OPENED_TOOL_NAMES.map(toolOperationId),
    ].sort());
    let requests = 0;
    for (const o of SERVED) {
        const head = `${o.method} ${concrete(o.path)} HTTP/1.1\r\nHost: x\r\n`;
        const before = called.length;
        const refused = await exchange(t, o.plane, `${head}Expect: unsupported\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`);
        requests += 1;
        const [lines, body] = refused.split('\r\n\r\n');
        assert.deepEqual(statusLines(refused), ['417'], o.operationId);
        assert.match(lines, /\r\ncontent-type: application\/problem\+json\r\n/i, o.operationId);
        assert.deepEqual(JSON.parse(body), refusal('expectation_failed'), o.operationId);
        assert.equal(called.length, before, `${o.operationId}: no handler called`);
        // The control: only the Expect changed.
        const asked = await exchange(t, o.plane, `${head}Expect: 100-continue\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`);
        requests += 1;
        assert.deepEqual(statusLines(asked), ['100', '200'], `${o.operationId}, 100-continue`);
        assert.deepEqual(called.slice(before), [o.operationId], `${o.operationId}, 100-continue: its handler called once`);
    }
    // Two requests an operation served, on the core's two listeners: eighty-one operations, and one an opened tool.
    assert.equal(requests, 2 * (81 + OPENED_TOOL_NAMES.length));
});

// @lesson -- red with the logout's handler called behind GET /v1/openapi.json with a body of five bytes and, in the same
// write, DELETE /v1/sessions/current, framed by its length or in chunks.
test('a pipelined logout: behind a body the description does not read, by its length or in chunks, the logout\'s handler is never called; with an empty body, both are', WAITS, async (t: TestContext) => {
    const logout = 'DELETE /v1/sessions/current HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n';
    for (const [what, framing, body] of [
        ['by its length', 'Content-Length: 5', 'hello'],
        ['in chunks', 'Transfer-Encoding: chunked', '5\r\nhello\r\n0\r\n\r\n'],
    ] as const) {
        const before = called.length;
        const out = await exchange(t, 'core', `GET /v1/openapi.json HTTP/1.1\r\nHost: x\r\n${framing}\r\n\r\n${body}${logout}`);
        assert.deepEqual(statusLines(out), ['200'], what);
        assert.deepEqual(called.slice(before), ['getSurface'], `${what}: the description's handler alone`);
    }
    // The control: an empty body; two requests, two answers, two handlers.
    const before = called.length;
    const out = await exchange(t, 'core', `GET /v1/openapi.json HTTP/1.1\r\nHost: x\r\nContent-Length: 0\r\n\r\n${logout}`);
    assert.deepEqual(statusLines(out), ['200', '200']);
    assert.deepEqual(called.slice(before), ['getSurface', 'deleteCurrentSession']);
});

// @lesson -- red with Node answering an HTTP/1.1 request with no Host itself, 400 and Connection: close, never telling the
// listener, so that the request read behind it -- the logout, the internal ingest -- has no turn before it and is handed to
// its handler.
test('a request with no Host is refused before any handler, and the request read behind it reaches none, on both listeners', WAITS, async (t: TestContext) => {
    const cases: ReadonlyArray<readonly [ListenerPlane, string, string]> = [
        ['core', 'GET /v1/openapi.json HTTP/1.1\r\n\r\n', 'DELETE /v1/sessions/current HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'],
        ['internal', 'POST /v1/edge/admission HTTP/1.1\r\nContent-Type: application/json\r\nContent-Length: 2\r\n\r\n{}',
            'POST /v1/ingest HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}'],
    ];
    for (const [plane, first, behind] of cases) {
        const before = called.length;
        const out = await exchange(t, plane, first + behind);
        assert.deepEqual(statusLines(out), ['400'], plane);
        assert.deepEqual(JSON.parse(out.split('\r\n\r\n')[1]), refusal('invalid_request', { issues: [{ in: 'header', name: 'host', code: 'no_host' }] }), plane);
        assert.deepEqual(called.slice(before), [], `${plane}: no handler called, the one behind's neither`);
        // The control: the same first request with its Host, and both are handed to their handlers.
        const hosted = await exchange(t, plane, first.replace(' HTTP/1.1\r\n', ' HTTP/1.1\r\nHost: x\r\n') + behind);
        assert.deepEqual(statusLines(hosted), ['200', '200'], `${plane}, hosted`);
        assert.equal(called.length - before, 2, `${plane}, hosted: both handlers`);
    }
});

// @lesson -- red with the logout read behind OPTIONS over HTTP/1.0 kept alive handed to its handler: a 204 with no length,
// which Node answers with its own Connection: close, closing the connection after.
test('behind an answer Node closes the connection after -- OPTIONS over HTTP/1.0 kept alive, a 204 with no length -- no handler is called, on both listeners; over HTTP/1.1 the request behind is handed to its handler', WAITS, async (t: TestContext) => {
    const cases: ReadonlyArray<readonly [ListenerPlane, string, string]> = [
        ['core', 'OPTIONS /v1/openapi.json', 'DELETE /v1/sessions/current HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'],
        ['internal', 'OPTIONS /v1/edge/admission', 'POST /v1/ingest HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}'],
    ];
    for (const [plane, options, behind] of cases) {
        const before = called.length;
        const out = await exchange(t, plane, `${options} HTTP/1.0\r\nConnection: keep-alive\r\n\r\n${behind}`);
        assert.deepEqual(statusLines(out), ['204'], plane);
        assert.match(out, /\r\nconnection: close\r\n/i, `${plane}: Node's own close`);
        assert.deepEqual(called.slice(before), [], `${plane}: no handler called`);
        // The control: the same OPTIONS over HTTP/1.1, and the request behind is handed to its handler.
        const kept = await exchange(t, plane, `${options} HTTP/1.1\r\nHost: x\r\n\r\n${behind}`);
        assert.deepEqual(statusLines(kept), ['204', '200'], `${plane}, HTTP/1.1`);
        assert.equal(called.length - before, 1, `${plane}, HTTP/1.1: the handler behind called`);
    }
});
