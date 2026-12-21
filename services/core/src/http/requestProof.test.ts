// The one verifier of a request's proof, through the whole binding over a live Postgres, on the routes that declare it, for a
// session and for an API key alike: a proof refused on each member it signs, before any statement, each with its code on the
// wire; a `jwk` that is not the row's the uniform 401, its reason client_proof_invalid in the outcome, after the one statement;
// accepted repeated within its 60 s, a GET's repeat a new answer (declared, not a defense); no write of a conditioned statement
// with another key's proof, with its control. The proofs are real: the client's package signs the honest ones (packages/client),
// and packages/seal/src/testing/signers.ts the hostile ones a client would not write.
//
// Needs a server: DATABASE_URL, or the pinned one (tools/db-up), as the repositories' suites.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { ADMISSION_TICKET_HEADER, SERVICE_IDENTITY } from '../../../../packages/masker-wire/src/index.ts';
import { sealedFor } from '../repositories/testing/maskedJob.ts';
import { request as httpRequest } from 'node:http';
import { generateClientKey, generateReplyKey, requestProof } from '../../../../packages/client/src/index.ts';
import { configuredOrigins, OriginConfigurationError } from '../../../../packages/seal/src/index.ts';
import { projectIdOf, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { newTestKey, requestProofOf, signedCompact } from '../../../../packages/seal/src/testing/signers.ts';
import { apiKeyWorld, type WrittenKey } from '../repositories/testing/apiKeyWorld.ts';
import { createRequestProofVerifier, refusedNoRequestProof } from './requestProof.ts';
import { CONFIGURED_ORIGINS, ORIGIN, refusal, rows, startHarness, type Harness } from './testing/harness.ts';

let h: Harness;
let keys: ReturnType<typeof apiKeyWorld>;
let app = '';
const CREDENTIAL = '/v1/credentials/current';
const LOGOUT = '/v1/sessions/current';
const WAITS = { timeout: 30_000 };
const PROJECT = projectIdOf('prj');
const SPACE = spaceIdOf('default');

before(async () => {
    h = await startHarness();
    const w = rows(h);
    await w.project(PROJECT, 'owner');
    await w.space(PROJECT, SPACE);
    await w.member(PROJECT, SPACE, 'member');
    keys = apiKeyWorld(h.scratch);
    await keys.admin(PROJECT, 'admin', 'owner');
    app = await keys.app(PROJECT);
});
after(async () => { await h?.close(); });

/** The product's statements since the log was cleared, the driver's own read of the array types aside. */
const statements = () => h.log.statements().map((text) => text.trim()).filter((text) => !/pg_catalog\.pg_type/.test(text));
const seconds = () => Math.floor(h.clock.now() / 1000);

/** A request with the header the suite gives, as it is: the reply, its statements and its outcome. */
async function asked(method: string, target: string, headers: Record<string, string>, init: { readonly body?: string; readonly listener?: 'public' | 'internal' } = {}) {
    h.log.clear();
    const reply = await h.request(method, target, { headers, proof: false, ...(init.body === undefined ? {} : { rawBody: init.body }), ...(init.listener === undefined ? {} : { listener: init.listener }) });
    return { ...reply, statements: statements(), outcome: h.answered.at(-1)?.outcome };
}

/** Each credential a route takes: a session's, and an API key's, each with the key it is bound to in the harness's hands. */
const credentials = async () => {
    const session = await h.bearerFor('member');
    const key: WrittenKey = await keys.key({ projectId: PROJECT, appId: app, heldBy: 'admin', spaceIds: [SPACE], operations: ['ingest'], createdAt: new Date(h.clock.now() - 1_000) });
    h.holdKey(key.bearer, key.client.privateJwk);
    return [['a session', session], ['an API key', key.bearer]] as const;
};

/** The members of the proof of a GET of this suite, by a test's key: what a hostile proof changes one at a time. */
const honest = (bearer: string, target = CREDENTIAL) => ({ method: 'GET', htu: `${ORIGIN}${target}`, iat: seconds(), bearer });

const auth = (bearer: string) => ({ authorization: `Bearer ${bearer}` });

test('no header: 401 client_proof_missing, sign_request, before any statement, for a session and for a key, on each route that declares the proof; with its proof the route answers', WAITS, async () => {
    for (const [what, bearer] of await credentials()) {
        const none = await asked('GET', CREDENTIAL, auth(bearer));
        assert.deepEqual([none.status, none.body, none.statements, none.outcome], [401, refusal('client_proof_missing'), [], { reason: 'client_proof_missing' }], what);
        assert.equal((none.body as { action: string }).action, 'sign_request', what);
        assert.equal(none.headers.get('www-authenticate'), 'Bearer', what);
        const empty = await asked('GET', CREDENTIAL, { ...auth(bearer), 'gb-request-proof': '' });
        assert.deepEqual([empty.status, empty.body, empty.statements], [401, refusal('client_proof_missing'), []], `${what}: an empty header is none`);
        const job = await asked('GET', `/v1/projects/${PROJECT}/jobs/job_${'0'.repeat(32)}`, auth(bearer));
        assert.deepEqual([job.status, job.body, job.statements], [401, refusal('client_proof_missing'), []], `${what}: the job's state`);
        const signed = await h.request('GET', CREDENTIAL, { headers: auth(bearer) });
        assert.equal(signed.status, 200, `${what}: the control`);
    }
    const session = await h.bearerFor('member');
    const logout = await asked('DELETE', LOGOUT, auth(session));
    assert.deepEqual([logout.status, logout.body, logout.statements], [401, refusal('client_proof_missing'), []], 'the logout');
    assert.equal((await h.request('GET', CREDENTIAL, { headers: auth(session) })).status, 200, 'the session alive after a logout with no proof');
});

test('a proof for another request is 401 client_proof_stale before any statement, each member it signs alone: its action sign_request, the response\'s Date the instant it was held to', WAITS, async () => {
    for (const [what, bearer] of await credentials()) {
        const key = await h.keyOf(bearer);
        const sign = (method: string, target: string, options: { headers?: Record<string, string>; origin?: string; iat?: number } = {}) => h.proofFor(bearer, method, target, { key, ...options });
        const cases: Array<[string, string, Record<string, string>]> = [
            ['another method', await sign('HEAD', CREDENTIAL), {}],
            ['another path', await sign('GET', '/v1/credentials/other'), {}],
            ['a query it does not sign', await sign('GET', `${CREDENTIAL}?x=1`), {}],
            ['another bearer', await requestProof(key, { method: 'GET', origin: ORIGIN, target: CREDENTIAL, iat: seconds(), bearer: `gbs_${'B'.repeat(43)}` }), {}],
            ['another origin', await sign('GET', CREDENTIAL, { origin: 'https://evil.example.test' }), {}],
            ['an alias no list names', await sign('GET', CREDENTIAL, { origin: 'https://api.us.suite.example' }), {}],
            ['an Idempotency-Key it does not sign', await sign('GET', CREDENTIAL), { 'idempotency-key': 'TEST-idempotency-key-1' }],
            ['another Idempotency-Key', await sign('GET', CREDENTIAL, { headers: { 'idempotency-key': 'TEST-idempotency-key-2' } }), { 'idempotency-key': 'TEST-idempotency-key-1' }],
            ['an If-Match it does not sign', await sign('GET', CREDENTIAL), { 'if-match': '"7"' }],
            ['another If-Match', await sign('GET', CREDENTIAL, { headers: { 'if-match': '"8"' } }), { 'if-match': '"7"' }],
            ['a GB-End-User it does not sign', await sign('GET', CREDENTIAL), { 'gb-end-user': 'user-1' }],
            ['another GB-End-User', await sign('GET', CREDENTIAL, { headers: { 'gb-end-user': 'user-2' } }), { 'gb-end-user': 'user-1' }],
            ['a header it signs, not sent', await sign('GET', CREDENTIAL, { headers: { 'gb-end-user': 'user-1' } }), {}],
            ['past its 60 s and its 5 of tolerance', await sign('GET', CREDENTIAL, { iat: seconds() - 66 }), {}],
            ['ahead by more than the tolerance', await sign('GET', CREDENTIAL, { iat: seconds() + 6 }), {}],
        ];
        for (const [name, proof, headers] of cases) {
            const reply = await asked('GET', CREDENTIAL, { ...auth(bearer), 'gb-request-proof': proof, ...headers });
            assert.deepEqual([reply.status, reply.body, reply.statements, reply.outcome], [401, refusal('client_proof_stale'), [], { reason: 'client_proof_stale' }], `${what}: ${name}`);
            assert.equal((reply.body as { action: string }).action, 'sign_request', name);
            assert.equal(reply.headers.get('date'), new Date(h.clock.now()).toUTCString(), `${what}: ${name}: the Date a client corrects its clock by`);
        }
        // The controls: within its bounds on either side, and each header signed as it is sent.
        const inBounds = [
            await sign('GET', CREDENTIAL, { iat: seconds() - 65 }), await sign('GET', CREDENTIAL, { iat: seconds() + 5 }),
            await sign('GET', CREDENTIAL, { origin: CONFIGURED_ORIGINS[1] as string }),
        ];
        for (const proof of inBounds) assert.equal((await asked('GET', CREDENTIAL, { ...auth(bearer), 'gb-request-proof': proof })).status, 200, what);
        const effect = { 'idempotency-key': 'TEST-idempotency-key-1', 'if-match': '"7"', 'gb-end-user': 'user-1' };
        assert.equal((await asked('GET', CREDENTIAL, { ...auth(bearer), 'gb-request-proof': await sign('GET', CREDENTIAL, { headers: effect }), ...effect })).status, 200, `${what}: the three signed as sent`);
    }
});

test('the target is compared as received: a slash the boundary takes off for the route is the client\'s to sign, a query too, and HEAD signs its own method', WAITS, async () => {
    const bearer = await h.bearerFor('member');
    const slash = `${CREDENTIAL}/`;
    assert.equal((await asked('GET', slash, { ...auth(bearer), 'gb-request-proof': await h.proofFor(bearer, 'GET', slash) })).status, 200, 'the slash signed: the same route');
    const unsigned = await asked('GET', slash, { ...auth(bearer), 'gb-request-proof': await h.proofFor(bearer, 'GET', CREDENTIAL) });
    assert.deepEqual([unsigned.status, unsigned.body], [401, refusal('client_proof_stale')], 'the path the boundary matched is not the target it received');
    const job = `/v1/projects/${PROJECT}/jobs/job_${'0'.repeat(32)}`;
    const fields = `${job}?fields=state`;
    assert.equal((await asked('GET', fields, { ...auth(bearer), 'gb-request-proof': await h.proofFor(bearer, 'GET', fields) })).status, 404, 'the query signed');
    const another = await asked('GET', `${job}?fields=attempts`, { ...auth(bearer), 'gb-request-proof': await h.proofFor(bearer, 'GET', fields) });
    assert.deepEqual([another.status, another.body], [401, refusal('client_proof_stale')], 'another query');
    const head = await fetch(`${h.server.url}${job}`, { method: 'HEAD', headers: { ...auth(bearer), 'gb-request-proof': await h.proofFor(bearer, 'HEAD', job) } });
    assert.equal(head.status, 404, 'HEAD with its own proof reaches the route');
    const signedAsGet = await fetch(`${h.server.url}${job}`, { method: 'HEAD', headers: { ...auth(bearer), 'gb-request-proof': await h.proofFor(bearer, 'GET', job) } });
    assert.equal(signedAsGet.status, 401, 'a GET\'s proof on a HEAD');
});

test('another authority, even with Host carrying it: refused; the honest proof holds whatever Host and X-Forwarded-* say', WAITS, async (t: TestContext) => {
    const bearer = await h.bearerFor('member');
    const { hostname, port } = new URL(h.server.url);
    const withHost = (host: string, proof: string, extra: Record<string, string> = {}) => new Promise<{ status: number; code: string | undefined }>((resolve, reject) => {
        const request = httpRequest({ hostname, port: Number(port), path: CREDENTIAL, method: 'GET', signal: t.signal, headers: { host, ...auth(bearer), 'gb-request-proof': proof, ...extra } }, (response) => {
            let text = '';
            response.on('data', (d: Buffer) => { text += d.toString('utf8'); });
            response.on('end', () => resolve({ status: response.statusCode as number, code: text === '' ? undefined : (JSON.parse(text) as { code?: string }).code }));
        });
        request.on('error', reject);
        request.end();
    });
    const forwarded = { 'x-forwarded-host': 'evil.example.test', 'x-forwarded-proto': 'http', 'x-forwarded-port': '8080' };
    const relayed = await h.proofFor(bearer, 'GET', CREDENTIAL, { origin: 'https://evil.example.test' });
    assert.deepEqual(await withHost('evil.example.test', relayed), { status: 401, code: 'client_proof_stale' }, 'its authority in Host');
    assert.deepEqual(await withHost('evil.example.test', relayed, forwarded), { status: 401, code: 'client_proof_stale' }, 'and in X-Forwarded-*');
    const direct = await h.proofFor(bearer, 'GET', CREDENTIAL);
    assert.deepEqual(await withHost('evil.example.test', direct, forwarded), { status: 200, code: undefined }, 'the honest proof with another Host: it names the configured origin');
});

test('a proof that does not read, or does not verify with the jwk it carries, is 401 client_proof_invalid before any statement: a private part, a coordinate in a second spelling, another typ, a signature of another key', WAITS, async () => {
    const bearer = await h.bearerFor('member');
    const thief = newTestKey();
    const asThief = (change: Parameters<typeof requestProofOf>[2]) => requestProofOf(thief, honest(bearer), change);
    const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const secondSpelling = `${thief.jwk.x.slice(0, 42)}${ALPHABET[ALPHABET.indexOf(thief.jwk.x.at(-1) as string) ^ 1]}`;
    const cases: Array<[string, string]> = [
        ['no JWS at all', 'not-a-proof'],
        ['a private part in its jwk', asThief({ header: (header) => ({ ...header, jwk: { ...thief.jwk, d: thief.d } }) })],
        ['a coordinate in a second spelling', asThief({ header: (header) => ({ ...header, jwk: { ...thief.jwk, x: secondSpelling } }) })],
        ['a member beside its key', asThief({ header: (header) => ({ ...header, jwk: { ...thief.jwk, kid: 'k' } }) })],
        ['the exchange\'s typ', asThief({ header: (header) => ({ ...header, typ: 'gbexch-proof+jws' }) })],
        ['no jwk', asThief({ header: ({ jwk: _jwk, ...header }) => header })],
        ['alg none', asThief({ header: (header) => ({ ...header, alg: 'none' }) })],
        ['a payload in another spelling', asThief({ payload: (payload) => JSON.stringify(payload, null, 1) })],
        ['no iat', asThief({ payload: ({ iat: _iat, ...payload }) => payload })],
        ['no hh', asThief({ payload: ({ hh: _hh, ...payload }) => payload })],
        ['a member besides', asThief({ payload: (payload) => ({ ...payload, jti: 'x' }) })],
        ['the honest jwk, the thief\'s signature', signedCompact(thief, { alg: 'ES256', jwk: (await h.keyOf(bearer)).publicJwk, typ: 'gbreq-proof+jws' }, JSON.parse(Buffer.from(asThief({}).split('.')[1] as string, 'base64url').toString('utf8')))],
    ];
    for (const [what, proof] of cases) {
        const reply = await asked('GET', CREDENTIAL, { ...auth(bearer), 'gb-request-proof': proof });
        assert.deepEqual([reply.status, reply.body, reply.statements, reply.outcome], [401, refusal('client_proof_invalid'), [], { reason: 'client_proof_invalid' }], what);
        assert.equal((reply.body as { action: string }).action, 'sign_request', what);
    }
});

test('a jwk that is not the row\'s, its proof well signed, is the uniform 401 unauthorized after the one statement, its reason client_proof_invalid in the outcome and never on the wire; the same answer as a session that is not', WAITS, async () => {
    for (const [what, bearer] of await credentials()) {
        const thief = await generateClientKey();
        const stolen = await asked('GET', CREDENTIAL, { ...auth(bearer), 'gb-request-proof': await h.proofFor(bearer, 'GET', CREDENTIAL, { key: thief }) });
        assert.deepEqual([stolen.status, stolen.body, stolen.statements.length, stolen.outcome], [401, refusal('unauthorized'), 1, { reason: 'client_proof_invalid' }], what);
        const job = `/v1/projects/${PROJECT}/jobs/job_${'0'.repeat(32)}`;
        const onJob = await asked('GET', job, { ...auth(bearer), 'gb-request-proof': await h.proofFor(bearer, 'GET', job, { key: thief }) });
        assert.deepEqual([onJob.status, onJob.body, onJob.statements.length, onJob.outcome], [401, refusal('unauthorized'), 1, { reason: 'client_proof_invalid' }], `${what}: the job's state`);
        assert.equal((await h.request('GET', CREDENTIAL, { headers: auth(bearer) })).status, 200, `${what}: the control, its own key`);
    }
    // The wire says nothing of which: a bearer that names nothing, with a proof that verifies, answers the same body and headers.
    const nobody = `gbs_${'C'.repeat(43)}`;
    const absent = await asked('GET', CREDENTIAL, { ...auth(nobody), 'gb-request-proof': await h.proofFor(nobody, 'GET', CREDENTIAL, { key: await generateClientKey() }) });
    assert.deepEqual([absent.status, absent.body, absent.statements.length, absent.outcome], [401, refusal('unauthorized'), 1, { reason: 'no_live_session' }]);
});

test('repeated within its 60 s a proof is accepted, the same request again; a GET\'s repeat is a new answer, the job\'s state of now (declared, no defense); past its window it holds no more', WAITS, async () => {
    const owner = 'repeat';
    const w = rows(h);
    await w.member(PROJECT, SPACE, owner);
    const bearer = await h.bearerFor(owner);
    const accepted = await h.request('POST', '/v1/ingest', {
        service: SERVICE_IDENTITY.masker,
        headers: {
            [ADMISSION_TICKET_HEADER]: await h.ticketFor({ subject: owner, projectId: PROJECT, spaceId: SPACE, idempotencyKey: randomUUID() }),
            'x-memory-project-id': PROJECT, 'x-memory-cluster-id': SPACE,
        },
        body: { source: { type: 'text', content: 'Met [PERSON_0123456789abcdef].', memoryId: `0${'e'.repeat(31)}`, entityAnchors: ['[PERSON_0123456789abcdef]'], epoch: 0 }, sealed: sealedFor(['[PERSON_0123456789abcdef]']) },
    });
    assert.equal(accepted.status, 202, JSON.stringify(accepted.body));
    const { jobId } = accepted.body as { jobId: string };
    const target = `/v1/projects/${PROJECT}/jobs/${jobId}`;
    const captured = await h.proofFor(bearer, 'GET', target);
    const first = await asked('GET', target, { ...auth(bearer), 'gb-request-proof': captured });
    assert.deepEqual([first.status, (first.body as { state: string }).state], [200, 'queued']);
    await h.scratch.sql`UPDATE core.ingest_jobs SET state = 'running', attempts = 1, lease_id = gen_random_uuid(), lease_expires_at = now() + interval '1 minute' WHERE job_id = ${jobId}`;
    h.clock.advance(59_000);
    const repeated = await asked('GET', target, { ...auth(bearer), 'gb-request-proof': captured });
    assert.deepEqual([repeated.status, (repeated.body as { state: string }).state], [200, 'running'], 'the same proof, a new answer');
    h.clock.advance(7_000);
    const late = await asked('GET', target, { ...auth(bearer), 'gb-request-proof': captured });
    assert.deepEqual([late.status, late.body, late.statements], [401, refusal('client_proof_stale'), []], 'past its 60 s and its 5');
    await h.scratch.sql`UPDATE core.ingest_jobs SET state = 'queued', attempts = 0, lease_id = NULL, lease_expires_at = NULL WHERE job_id = ${jobId}`;
});

// What makes the logout repeatable (packages/surface/src/operations/sessions.ts, deleteCurrentSession), the clients sending it again on a
// 503 or a lost answer: asked again it writes nothing, its row as the first left it.
test('no write of the logout with another key\'s proof: 401, the row\'s version the same, still live; with the row\'s key it revokes, asked again 204 and nothing written; a bearer that names nothing 204, as a logout tells nothing', WAITS, async () => {
    const bearer = await h.bearerFor('member');
    const version = async () => (await h.scratch.sql<Array<{ xmin: string; revoked_at: Date | null }>>`SELECT xmin::text, revoked_at FROM core.authentication_sessions WHERE token_hash = encode(sha256(${bearer}::bytea), 'hex')`)[0];
    const before = await version();
    assert.ok(before !== undefined && before.revoked_at === null);
    const thief = await generateClientKey();
    const stolen = await asked('DELETE', LOGOUT, { ...auth(bearer), 'gb-request-proof': await h.proofFor(bearer, 'DELETE', LOGOUT, { key: thief }) });
    assert.deepEqual([stolen.status, stolen.body, stolen.statements.length, stolen.outcome], [401, refusal('unauthorized'), 1, { reason: 'client_proof_invalid' }]);
    assert.deepEqual(await version(), before, 'nothing written: the row\'s version is the same');
    assert.equal((await h.request('GET', CREDENTIAL, { headers: auth(bearer) })).status, 200, 'the session lives');
    // The control: the row's key, the same statement, and it writes.
    const honest = await asked('DELETE', LOGOUT, { ...auth(bearer), 'gb-request-proof': await h.proofFor(bearer, 'DELETE', LOGOUT) });
    assert.deepEqual([honest.status, honest.statements.length, honest.outcome], [204, 1, { revoked: true }]);
    const written = await version();
    assert.notEqual(written?.xmin, before.xmin, 'written');
    const again = await asked('DELETE', LOGOUT, { ...auth(bearer), 'gb-request-proof': await h.proofFor(bearer, 'DELETE', LOGOUT) });
    assert.deepEqual([again.status, again.outcome], [204, { revoked: false }], 'asked twice, the same answer');
    assert.deepEqual(await version(), written, 'asked again, nothing written: the row\'s version and its end as the first left them');
    const afterEnd = await asked('DELETE', LOGOUT, { ...auth(bearer), 'gb-request-proof': await h.proofFor(bearer, 'DELETE', LOGOUT, { key: thief }) });
    assert.deepEqual([afterEnd.status, afterEnd.outcome], [401, { reason: 'client_proof_invalid' }], 'another key on a session already revoked: still not its key');
    const nobody = `gbs_${'D'.repeat(43)}`;
    const absent = await asked('DELETE', LOGOUT, { ...auth(nobody), 'gb-request-proof': await h.proofFor(nobody, 'DELETE', LOGOUT, { key: thief }) });
    assert.deepEqual([absent.status, absent.outcome], [204, { revoked: false }]);
});

test('a session\'s route of a JSON body takes its request proof before the body: none is 401 before the body is read; another body\'s is stale; another key\'s reads nothing, in the one statement', WAITS, async () => {
    const bearer = await h.bearerFor('member');
    const target = '/v1/edge-tokens';
    const headers = { ...auth(bearer), 'content-type': 'application/json' };
    const body = JSON.stringify({ replyKey: (await generateReplyKey()).publicJwk });
    const none = await asked('POST', target, headers, { body });
    assert.deepEqual([none.status, none.body, none.statements, none.outcome], [401, refusal('client_proof_missing'), [], { reason: 'client_proof_missing' }]);
    // Before its body is read: with no proof, a body past the route's structure is never counted; the control, a header there, is.
    const deep = `{"replyKey":${'['.repeat(400)}${']'.repeat(400)}}`;
    const unread = await asked('POST', target, headers, { body: deep });
    assert.deepEqual([unread.status, unread.body, unread.statements], [401, refusal('client_proof_missing'), []], 'no proof: the body not read');
    const read = await asked('POST', target, { ...headers, 'gb-request-proof': 'x' }, { body: deep });
    assert.deepEqual([read.status, read.body, read.statements], [400, refusal('body_too_complex'), []], 'a header: the body read, and refused for its structure');
    const another = await asked('POST', target, { ...headers, 'gb-request-proof': await h.proofFor(bearer, 'POST', target, { body: '{"replyKey":{}}' }) }, { body });
    assert.deepEqual([another.status, another.body, another.statements], [401, refusal('client_proof_stale'), []], 'another body: bh');
    const thief = await generateClientKey();
    const stolen = await asked('POST', target, { ...headers, 'gb-request-proof': await h.proofFor(bearer, 'POST', target, { body, key: thief }) }, { body });
    assert.deepEqual([stolen.status, stolen.body, stolen.statements.length], [401, refusal('unauthorized'), 1], 'another key: the statement finds no session');
    const own = await asked('POST', target, { ...headers, 'gb-request-proof': await h.proofFor(bearer, 'POST', target, { body }) }, { body });
    assert.equal(own.status, 201, JSON.stringify(own.body));
});

test('the verifier is made from the configured origins, each canonical: a composition with another form fails, never a request; no origin at all fails too', () => {
    assert.throws(() => createRequestProofVerifier({ origins: [], now: () => 0 }), OriginConfigurationError);
    assert.throws(() => createRequestProofVerifier({ origins: ['https://API.suite.example'], now: () => 0 }), OriginConfigurationError);
    assert.throws(() => createRequestProofVerifier({ origins: [...CONFIGURED_ORIGINS, 'https://api.suite.example:443'], now: () => 0 }), OriginConfigurationError);
    assert.deepEqual(configuredOrigins(CONFIGURED_ORIGINS), CONFIGURED_ORIGINS);
    assert.equal(refusedNoRequestProof({}) !== null, true);
    assert.equal(refusedNoRequestProof({ 'gb-request-proof': 'x' }), null);
});
