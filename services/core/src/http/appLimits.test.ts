// An app's rate over all its keys' requests (credentialLimits.ts, takeApp; answers.ts, pastAppRate), through the whole binding over a live
// Postgres: on each route a key takes on the public listener, past its app's requests a minute a request is 429 rate_limited with Retry-After
// once the statement that read the key found it holding, and nothing more is read; two keys of one app share its bucket, another app's keys
// their own, a rate moved refills at the new rate; an app that spent its burst at a process gone takes at one just started its first request,
// then its rate; a key past its own class is refused before its statement, spending nothing of its app's. The sealed routes' is
// tools/sealed/sealedIngestKey.test.ts's. Every value is invented. Needs a server, as the repositories' suites.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { generateReplyKey } from '../../../../packages/client/src/index.ts';
import { projectIdOf, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { apiKeyWorld, type WrittenKey } from '../repositories/testing/apiKeyWorld.ts';
import { API_KEY_OPERATIONS } from '../schema/index.ts';
import { CREDENTIAL_LIMITS, createCredentialLimiter, type CredentialLimiter } from './credentialLimits.ts';
import { servedDeclaration } from './surface.ts';
import { HARNESS_START_MS, rows, startHarness, type Harness, type Reply } from './testing/harness.ts';

let h: Harness;
let keys: ReturnType<typeof apiKeyWorld>;
const WAITS = { timeout: 60_000 };
const PRJ = projectIdOf('app-limits');
const SPACE = spaceIdOf('app-limits');
const CONVERSATION = `/v1/projects/${PRJ}/spaces/${SPACE}/conversations/conv_${'c'.repeat(24)}`;
let limiterNow = 0;
/** A process up an hour on the limiter's clock, past every app's window: an app's bucket it has not seen is full. */
const UP_AN_HOUR = 3_600_000;
/** The limiter the harness holds, whose buckets a lesson replaces: its own clock, and the classes' limits it names. */
let inner = createCredentialLimiter({ now: () => limiterNow, startedAt: limiterNow - UP_AN_HOUR });
const limiter: CredentialLimiter = { take: (credential, limitClass) => inner.take(credential, limitClass), takeApp: (appId, perMinute) => inner.takeApp(appId, perMinute) };

before(async () => {
    h = await startHarness({ limiter });
    const w = rows(h);
    await w.project(PRJ, 'owner');
    await w.space(PRJ, SPACE);
    keys = apiKeyWorld(h.scratch);
    await keys.admin(PRJ, 'admin', 'owner');
});
after(async () => { await h?.close(); });

/** A new app of the project at `perMinute` requests a minute, and a key of it holding every operation in the Space. */
async function appAt(perMinute: number): Promise<{ readonly app: string; readonly key: () => Promise<WrittenKey> }> {
    const app = await keys.app(PRJ);
    await h.scratch.sql`UPDATE core.apps SET requests_per_minute = ${perMinute} WHERE app_id = ${app}`;
    return { app, key: () => keys.key({ projectId: PRJ, appId: app, heldBy: 'admin', spaceIds: [SPACE], operations: [...API_KEY_OPERATIONS], createdAt: new Date(h.clock.now() - 1_000) }) };
}

/** A request of `key`, with its proof, and the statements the server logged for it. */
async function as(key: WrittenKey, method: string, path: string, over: { readonly headers?: Record<string, string>; readonly body?: unknown; readonly endUser?: string } = {}) {
    h.log.clear();
    const reply: Reply = await h.request(method, path, {
        headers: { authorization: `Bearer ${key.bearer}`, ...(over.endUser === undefined ? {} : { 'gb-end-user': over.endUser }), ...over.headers },
        ...(over.body === undefined ? {} : { body: over.body }), proof: { key: key.client.privateJwk },
    });
    return { reply, code: (reply.body as { code?: string } | null)?.code ?? null, statements: h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text)).length };
}

/** Each route a key takes that is not sealed, as a client asks it: its end user named where the route reads one. */
const ROUTES: Readonly<Record<string, (key: WrittenKey, endUser: string) => ReturnType<typeof as>>> = {
    getCurrentCredential: (key) => as(key, 'GET', '/v1/credentials/current'),
    listSpaces: (key) => as(key, 'GET', `/v1/projects/${PRJ}/spaces`),
    getJob: (key) => as(key, 'GET', `/v1/projects/${PRJ}/jobs/job_${'a'.repeat(32)}`),
    createEndUser: (key) => as(key, 'POST', `/v1/projects/${PRJ}/end-users`, { headers: { 'idempotency-key': randomUUID() } }),
    deleteEndUser: (key, endUser) => as(key, 'DELETE', `/v1/projects/${PRJ}/end-users/${endUser}`),
    askErasure: (key, endUser) => as(key, 'POST', `/v1/projects/${PRJ}/erasure-requests`, { endUser, body: { identity: 'a'.repeat(16) } }),
    askVeto: (key, endUser) => as(key, 'POST', `/v1/projects/${PRJ}/veto-requests`, { endUser, body: { identity: 'a'.repeat(16), other: 'b'.repeat(16) } }),
    getPersonRequest: (key, endUser) => as(key, 'GET', `/v1/projects/${PRJ}/person-requests/req_${'a'.repeat(24)}`, { endUser }),
    createConversation: (key) => as(key, 'POST', `/v1/projects/${PRJ}/spaces/${SPACE}/conversations`, { headers: { 'idempotency-key': randomUUID() }, body: {} }),
    deleteConversation: (key) => as(key, 'DELETE', CONVERSATION),
    deleteMessage: (key) => as(key, 'DELETE', `${CONVERSATION}/messages/${'4'.repeat(32)}`),
    forgetFacts: (key) => as(key, 'POST', `${CONVERSATION}/messages/${'4'.repeat(32)}/forget`, { body: { ids: [`8${'0'.repeat(31)}`] } }),
    readMaskedHistory: async (key) => as(key, 'POST', `${CONVERSATION}/history/masked`, { body: { replyKey: (await generateReplyKey()).publicJwk } }),
    readChanges: (key) => as(key, 'POST', `/v1/projects/${PRJ}/changes`, { body: { spaces: [SPACE] } }),
    listTypes: (key) => as(key, 'GET', `/v1/projects/${PRJ}/types`),
    listConversations: (key, endUser) => as(key, 'GET', `/v1/projects/${PRJ}/conversations`, { endUser }),
};

// @lesson -- red with the app's rate taken out of any route a key takes (answers.ts, pastAppRate; conversationRoutes.ts, readConversation), or
// taken before the statement that reads the key: that route's keys pass their app's requests a minute.
test('on each route a key takes, past its app\'s requests a minute: 429 rate_limited with Retry-After after the statement that read the key, and nothing more', WAITS, async () => {
    const taking = (servedDeclaration().operations as Array<Record<string, unknown>>).filter((o) => o['x-gb-stability'] !== 'planned' && o['x-gb-sealed'] !== true
        && (o.security as Array<Record<string, unknown>> | undefined ?? []).some((requirement) => 'apiKey' in requirement)).map((o) => String(o.operationId));
    assert.deepEqual(Object.keys(ROUTES).sort(), taking.sort(), 'every route a key takes that is not sealed');
    for (const [operationId, asked] of Object.entries(ROUTES)) {
        const { app, key } = await appAt(1);
        const held = await key();
        const endUser = await keys.endUser(PRJ, app);
        const first = await asked(held, endUser);
        assert.ok(![401, 429].includes(first.reply.status), `${operationId}: ${JSON.stringify(first.reply.body)}`);
        const second = await asked(held, endUser);
        assert.deepEqual([second.reply.status, second.code, second.reply.headers.get('retry-after'), second.statements], [429, 'rate_limited', '60', 1], operationId);
    }
});

// @lesson -- red with the app's bucket keyed by the key or by the route (credentialLimits.ts, takeApp), or its rate read once: two keys of an app
// pass twice its rate, or an app's limit moved keeps its old one.
test('two keys of one app share its bucket on any route, a key of another app has its own, a token comes back at its rate, and a rate moved refills at the new one with no burst anew', WAITS, async () => {
    const { app, key } = await appAt(2);
    const [a, b] = [await key(), await key()];
    const other = await (await appAt(2)).key();
    assert.equal((await ROUTES.listSpaces!(a, '')).reply.status, 200);
    assert.equal((await ROUTES.readChanges!(b, '')).reply.status, 200);
    const past = await ROUTES.getJob!(a, '');
    assert.deepEqual([past.reply.status, past.reply.headers.get('retry-after'), past.statements], [429, '30', 1], 'its third request, of either key');
    assert.equal((await ROUTES.listSpaces!(other, '')).reply.status, 200, 'another app\'s key');
    limiterNow += 30_000;
    assert.equal((await ROUTES.listSpaces!(b, '')).reply.status, 200, 'a token back after 30 s');
    assert.equal((await ROUTES.listSpaces!(a, '')).reply.status, 429);
    await h.scratch.sql`UPDATE core.apps SET requests_per_minute = 60 WHERE app_id = ${app}`;
    const moved = await ROUTES.listSpaces!(a, '');
    assert.deepEqual([moved.reply.status, moved.reply.headers.get('retry-after')], [429, '1'], 'a rate moved: no burst anew');
    limiterNow += 1_000;
    assert.equal((await ROUTES.listSpaces!(a, '')).reply.status, 200, 'a token back after a second at the new rate');
});

// @lesson -- red with a bucket a process has not seen full at its start (credentialLimits.ts, unseenTokens): an app that spent its burst at a
// process gone, its project's requests then sent to one started again, passed its rate by a burst anew.
test('an app that spent its burst at a process gone, its project\'s requests at one just started: its first request through, then 429 at its rate; one window after, an app it has not seen whole', WAITS, async () => {
    const { key } = await appAt(2);
    const [a, b] = [await key(), await key()];
    const spent = [await ROUTES.listSpaces!(a, ''), await ROUTES.listSpaces!(b, ''), await ROUTES.listSpaces!(a, '')];
    assert.deepEqual(spent.map((each) => each.reply.status), [200, 200, 429], 'the control: its burst of 2, spent at the process before');
    inner = createCredentialLimiter({ now: () => limiterNow });
    assert.equal((await ROUTES.listSpaces!(b, '')).reply.status, 200, 'its first request at the process started again');
    const past = await ROUTES.listSpaces!(a, '');
    assert.deepEqual([past.reply.status, past.reply.headers.get('retry-after')], [429, '30'], 'then its rate, no burst anew');
    limiterNow += 60_000;
    const fresh = await (await appAt(2)).key();
    assert.deepEqual([(await ROUTES.listSpaces!(fresh, '')).reply.status, (await ROUTES.listSpaces!(fresh, '')).reply.status, (await ROUTES.listSpaces!(fresh, '')).reply.status],
        [200, 200, 429], 'one window after the start: an app it has not seen takes its whole burst');
    inner = createCredentialLimiter({ now: () => limiterNow, startedAt: limiterNow - UP_AN_HOUR });
});

// @lesson -- red with the app's bucket taken before the key's own class (answers.ts, pastAppRate, after the statement): a key past its own
// limit spends its app's, and its app's other keys are refused for it.
test('a key past its own class is refused before its statement and spends nothing of its app\'s: the app\'s other key goes on', WAITS, async () => {
    inner = createCredentialLimiter({ now: () => limiterNow, startedAt: limiterNow - UP_AN_HOUR, limits: { ...CREDENTIAL_LIMITS, job_state: { burst: 1, perSecond: 1 / 60 } } });
    const { key } = await appAt(2);
    const [a, b] = [await key(), await key()];
    assert.equal((await ROUTES.getJob!(a, '')).reply.status, 404);
    const own = await ROUTES.getJob!(a, '');
    assert.deepEqual([own.reply.status, own.statements], [429, 0], 'its own class, before its statement');
    assert.equal((await ROUTES.listSpaces!(b, '')).reply.status, 200, 'the app\'s second token, the other key\'s');
    const app = await ROUTES.listSpaces!(b, '');
    assert.deepEqual([app.reply.status, app.statements], [429, 1], 'the app\'s bucket, after the statement');
});

// @lesson -- red with the process's start the composition is given left out of its limits (application.ts, startedAt): a process started at
// an instant took an app's whole burst at it, or one up an hour refused it.
test('the composition\'s limits know nothing of an app before the start it is given: at a process started at the instant, an app\'s second request at 2 a minute refused; at one up an hour, its burst taken', WAITS, async () => {
    for (const [startedAt, statuses] of [[HARNESS_START_MS, [200, 429]], [undefined, [200, 200]]] as const) {
        const started = await startHarness(startedAt === undefined ? {} : { startedAt });
        try {
            const w = rows(started);
            await w.project(PRJ, 'owner');
            await w.space(PRJ, SPACE);
            const world = apiKeyWorld(started.scratch);
            await world.admin(PRJ, 'admin', 'owner');
            const app = await world.app(PRJ);
            await started.scratch.sql`UPDATE core.apps SET requests_per_minute = 2 WHERE app_id = ${app}`;
            const key = await world.key({ projectId: PRJ, appId: app, heldBy: 'admin', spaceIds: [SPACE], operations: [...API_KEY_OPERATIONS], createdAt: new Date(started.clock.now() - 1_000) });
            const ask = () => started.request('GET', `/v1/projects/${PRJ}/spaces`, { headers: { authorization: `Bearer ${key.bearer}` }, proof: { key: key.client.privateJwk } });
            assert.deepEqual([(await ask()).status, (await ask()).status], statuses, startedAt === undefined ? 'the harness\'s, up an hour' : 'started at the instant');
        } finally {
            await started.close();
        }
    }
});
