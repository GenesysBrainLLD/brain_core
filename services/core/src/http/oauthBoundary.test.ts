// What the boundary does for the authorization server's endpoints (server.ts), on their own declarations as built
// (testing/refusals.ts, builtSurface): a form read where the declaration takes one, each field once; the refusals of a status the
// declaration answers in OAuth's form held to its schema and written as JSON, the boundary's own 400s in that form too, and a body
// outside it the boundary's 500; a query's parameter the endpoint does not declare ignored; a page written where one is declared,
// with its policy; and the client's address handed to the route. Each beside the answer that passes.

import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequestListener, PAGE_POLICY, startHttpServer, type Handler, type RouteRequest, type StartedServer } from './server.ts';
import { builtSurface, checkRefusal, refusal } from './testing/refusals.ts';

process.env.TZ = 'UTC';

const OPERATIONS = ['oauthAuthorize', 'oauthCallback', 'oauthConsent', 'oauthToken'];
const seen: RouteRequest[] = [];

/** What each staged route answers: set by a test, before it asks. */
let answers: Record<string, (request: RouteRequest) => Awaited<ReturnType<Handler['handle']>>> = {};

const handler = (operationId: string, extra: Partial<Handler> = {}): Handler => ({
    bodyLimitBytes: 0,
    ...extra,
    async handle(request) {
        seen.push(request);
        return (answers[operationId] ?? (() => ({ status: 204 })))(request);
    },
});

const FORM = 'application/x-www-form-urlencoded';
const handlers = {
    oauthAuthorize: handler('oauthAuthorize'),
    oauthCallback: handler('oauthCallback'),
    oauthConsent: handler('oauthConsent', { bodyLimitBytes: 2_048, media: FORM }),
    oauthToken: handler('oauthToken', { bodyLimitBytes: 4_096, media: FORM }),
};

let server: StartedServer;
beforeEach(() => { answers = {}; });
before(async () => {
    server = await startHttpServer(createRequestListener({ plane: 'core', handlers, surface: builtSurface(OPERATIONS) }), { port: 0 });
});
after(async () => { await server?.close(); });

/** A request, its answer read whole: its status, its type, its body parsed when it is JSON, and its headers; every refusal checked as the harness checks one. */
async function ask(method: string, path: string, init: { readonly body?: string; readonly type?: string } = {}) {
    seen.length = 0;
    const response = await fetch(`${server.url}${path}`, {
        method, redirect: 'manual', ...(init.body === undefined ? {} : { body: init.body, headers: { 'content-type': init.type ?? FORM } }),
    });
    const text = await response.text();
    const type = response.headers.get('content-type');
    const body = type?.includes('json') === true ? JSON.parse(text) as unknown : text;
    if (response.status >= 400) checkRefusal(method, path, response.status, type, body);
    return { status: response.status, type, body, headers: response.headers };
}

test("a form is read where the declaration takes one: its fields each once, decoded; a field twice, a body that does not decode or holds a NUL, refused at 400 in OAuth's form; JSON, 415", async () => {
    const ok = await ask('POST', '/oauth/token', { body: 'grant_type=refresh_token&refresh_token=a%2Bb+c&__proto__=x' });
    assert.equal(ok.status, 204);
    const fields = seen[0]?.body as Record<string, string>;
    assert.deepEqual({ ...fields }, Object.fromEntries([['grant_type', 'refresh_token'], ['refresh_token', 'a+b c'], ['__proto__', 'x']]),
        'the control: every field, decoded, a name of an object\'s own members a field like any other');
    assert.equal(Object.getPrototypeOf(fields), null);
    for (const [body, why] of [['grant_type=a&grant_type=b', 'a field twice'], ['grant_type=%ZZ', 'a field that does not decode'], ['code=%00', 'a NUL']] as const) {
        const refused = await ask('POST', '/oauth/token', { body });
        assert.deepEqual([refused.status, refused.type], [400, 'application/json; charset=utf-8'], why);
        assert.equal((refused.body as { error: string }).error, 'invalid_request', why);
        assert.equal(seen.length, 0, `${why}: the route is not reached`);
    }
    const json = await ask('POST', '/oauth/token', { body: '{"grant_type":"refresh_token"}', type: 'application/json' });
    assert.deepEqual([json.status, json.type, (json.body as { code: string }).code], [415, 'application/problem+json', 'unsupported_media_type'], "a status the operation declares no form at: the boundary's problem");
});

test("a route's refusal at a status its declaration answers in OAuth's form is written in it; a body outside the form is the boundary's 500; a problem at that status is written as OAuth's invalid_request", async () => {
    answers = { oauthToken: () => ({ status: 400, body: { error: 'invalid_grant', error_description: 'TEST' }, outcome: { refusal: 'invalid_request' } }) };
    const grant = await ask('POST', '/oauth/token', { body: 'grant_type=authorization_code' });
    assert.deepEqual([grant.status, grant.type, grant.body, grant.headers.get('cache-control')], [400, 'application/json; charset=utf-8', { error: 'invalid_grant', error_description: 'TEST' }, 'no-store']);
    answers = { oauthToken: () => ({ status: 401, headers: { 'www-authenticate': 'Basic realm="genesysbrain"' }, body: { error: 'invalid_client' } }) };
    const client = await ask('POST', '/oauth/token', { body: 'grant_type=authorization_code' });
    assert.deepEqual([client.status, client.body, client.headers.get('www-authenticate')], [401, { error: 'invalid_client' }, 'Basic realm="genesysbrain"']);
    for (const outside of [{ error: 'not_a_code' }, { error: 'invalid_grant', detail: 'a member the form has not' }, { error: 'invalid_grant', error_description: 'x'.repeat(201) }]) {
        answers = { oauthToken: () => ({ status: 400, body: outside }) };
        const refused = await ask('POST', '/oauth/token', { body: 'grant_type=authorization_code' });
        assert.deepEqual([refused.status, refused.type, (refused.body as { code: string }).code], [500, 'application/problem+json', 'internal'], JSON.stringify(outside));
    }
    answers = { oauthAuthorize: () => ({ status: 400, body: refusal('invalid_request') }) };
    const own = await ask('GET', '/oauth/authorize?client_id=x');
    assert.deepEqual([own.status, own.type, own.body], [400, 'application/json; charset=utf-8', { error: 'invalid_request', error_description: 'Invalid request' }]);
});

test("an OAuth endpoint ignores a query's parameter it does not declare, and still reads the ones it does, each once", async () => {
    const asked = await ask('GET', '/oauth/authorize?state=TEST&prompt=consent&unknown=1');
    assert.equal(asked.status, 204);
    assert.deepEqual({ ...seen[0]?.query }, { state: 'TEST' }, 'the declared parameter read, the others ignored');
    const twice = await ask('GET', '/oauth/authorize?state=a&state=b');
    assert.deepEqual([twice.status, twice.type, (twice.body as { error: string }).error], [400, 'application/json; charset=utf-8', 'invalid_request'], 'a parameter twice is refused, in its form');
    const control = await ask('GET', '/oauth/authorize?state=%7F');
    assert.equal(control.status, 400, 'a declared parameter outside its grammar is refused');
});

test('a page is written where the declaration has one, with a policy that loads nothing and lets no page frame it; elsewhere it is the boundary\'s 500', async () => {
    const html = Buffer.from('<!doctype html><title>TEST</title>', 'utf8');
    answers = { oauthCallback: () => ({ status: 200, media: 'text/html', bytes: html, headers: { 'set-cookie': 'gb_consent=TEST; Path=/oauth; HttpOnly; Secure; SameSite=Strict' } }) };
    const page = await ask('GET', '/oauth/callback?state=TEST');
    assert.deepEqual([page.status, page.type, page.body], [200, 'text/html; charset=utf-8', html.toString('utf8')]);
    assert.equal(page.headers.get('content-security-policy'), PAGE_POLICY);
    assert.match(PAGE_POLICY, /frame-ancestors 'none'/);
    assert.deepEqual([page.headers.get('x-frame-options'), page.headers.get('referrer-policy'), page.headers.get('cache-control'), page.headers.get('x-content-type-options')],
        ['DENY', 'no-referrer', 'no-store', 'nosniff']);
    answers = { oauthToken: () => ({ status: 200, media: 'text/html', bytes: html }) };
    const undeclared = await ask('POST', '/oauth/token', { body: 'grant_type=authorization_code' });
    assert.deepEqual([undeclared.status, (undeclared.body as { code: string }).code, undeclared.headers.get('content-security-policy')], [500, 'internal', null]);
    answers = { oauthToken: () => ({ status: 200, body: { access_token: 'TEST', token_type: 'Bearer', expires_in: 1, refresh_token: 'TEST', scope: 'genesysbrain' } }) };
    const control = await ask('POST', '/oauth/token', { body: 'grant_type=authorization_code' });
    assert.deepEqual([control.status, control.type], [200, 'application/json; charset=utf-8'], 'the control: JSON, as declared');
});

test("the route is handed its client's address, the socket's", async () => {
    await ask('GET', '/oauth/authorize');
    assert.equal(seen[0]?.address, '127.0.0.1');
});

test('a form is read where the declaration takes one, and only there: refused at construction otherwise', () => {
    const surface = builtSurface(OPERATIONS);
    assert.throws(() => createRequestListener({ plane: 'core', surface, handlers: { ...handlers, oauthToken: handler('oauthToken', { bodyLimitBytes: 4_096, bodyStructure: { depth: 4, values: 64, keys: 64 } }) } }),
        /oauthToken: a form is read where its declaration takes one/);
    assert.throws(() => createRequestListener({ plane: 'core', surface, handlers: { ...handlers, oauthAuthorize: handler('oauthAuthorize', { bodyLimitBytes: 1_024, media: FORM }) } }),
        /oauthAuthorize: a form is read where its declaration takes one/);
    assert.doesNotThrow(() => createRequestListener({ plane: 'core', surface, handlers }), 'the control');
});
