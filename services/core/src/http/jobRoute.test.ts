// GET /v1/projects/{projectId}/jobs/{jobId}, a job's state, through the whole binding over a live Postgres: the subject that enqueued
// the job reads it, through any session of its own, for as long as its row is kept; a job absent, swept, of another project or of
// another subject is one 404, its body and headers the same; ?fields= chooses among the job's fields, a closed list; Retry-After while
// the job waits; never its body; one statement, its round trips counted cold and warm at the relay, and no call to the identity
// provider. And the ingest's 202 names the route in Location.
// With the API keys: a key with `ingest` reads the jobs of its lineage, an heir its predecessor's, each request with its real proof
// (testing/harness.ts), and one without it is 403; whoever administers the project reads the jobs of its keys and never a subject's; a
// key holds only with its proof, and with none it is 401 before any statement; a key's read costs a session's. What the proof itself
// refuses is services/core/src/http/requestProof.test.ts. Needs a server: DATABASE_URL, or the pinned one (tools/db-up), as the
// repositories' suites.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { ADMISSION_TICKET_HEADER, SERVICE_IDENTITY } from '../../../../packages/masker-wire/src/index.ts';
import { connectDatabase } from '../../../../packages/db/src/index.ts';
import { projectIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { JOB_WAITS, Job } from '../../../../packages/surface/src/index.ts';
import { claimIngestJobsCounting, nextIngestJobDue, type ClaimedStageJob } from '../repositories/ingestJobs.ts';
import { enqueueIngestJob, enqueueIngestJobUnderApiKey, firstStageOf, sealedFor } from '../repositories/testing/maskedJob.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { EMBEDDING_DIMENSIONS } from '../schema/columns.ts';
import { INGEST_JOB_WAITS } from '../schema/index.ts';
import { PostgresSessionStore } from '../repositories/authenticationSessions.ts';
import { apiKeyWorld, newClientKey, type ClientKey, type WrittenKey } from '../repositories/testing/apiKeyWorld.ts';
import { createSessionMint, type SessionMint } from '../session/mint.ts';
import { mintIngestJobId } from './ingestRoute.ts';
import { CREDENTIAL_LIMITS } from './credentialLimits.ts';
import { JOB_RETRY_AFTER_SECONDS } from './jobRoute.ts';
import { boundClient } from '../session/testing/boundClient.ts';
import { refusal, rows, startHarness, type Harness, type HeldKey } from './testing/harness.ts';
import { idempotencyKeyDigest } from './ingestOperation.ts';
import { TEST_CHANGE_OWNERS } from '../repositories/testing/changeOwners.ts';
import { stagedJob } from '../repositories/documentStages.ts';

const PROJECT = projectIdOf('prj');
const OTHER = projectIdOf('other');
const GONE = projectIdOf('gone');

let h: Harness;
const bearers: Record<string, string> = {};
let adminBearer = '';

/** A text ingest's body. */
const PERSON = '[PERSON_0123456789abcdef]';
let nextMemory = 1;
const body = () => ({ source: { type: 'text', content: `Met ${PERSON} yesterday.`, memoryId: (nextMemory++).toString(16).padStart(32, '0'), entityAnchors: [PERSON], epoch: 0 } });

before(async () => {
    h = await startHarness();
    const w = rows(h);
    await w.project(PROJECT, 'owner');
    await w.project(OTHER, 'owner');
    await w.space(PROJECT, 'default');
    await w.space(OTHER, 'default');
    await w.member(PROJECT, 'default', 'member');
    await w.member(PROJECT, 'default', 'colleague');
    await w.member(OTHER, 'default', 'member');
    for (const subject of ['owner', 'member', 'colleague']) bearers[subject] = await h.bearerFor(subject);
    // An administrator of the project by a grant, who reads the jobs of its keys as the owner does, and the holder of the suites' keys.
    await apiKeyWorld(h.scratch).admin(PROJECT, 'admin', 'owner');
    adminBearer = await h.bearerFor('admin');
});
after(async () => { await h?.close(); });

/** The bound of a test that waits on the server. */
const WAITS = { timeout: 30_000 };

/** The product's statements since the log was cleared, the driver's own read of the array types aside. */
const statements = () => h.log.statements().map((text) => text.trim()).filter((text) => !/pg_catalog\.pg_type/.test(text));

/** An ingest through the route, by `subject`, into `prj`: its 202. */
async function ingested(subject: string, projectId = PROJECT) {
    const reply = await h.request('POST', '/v1/ingest', {
        service: SERVICE_IDENTITY.masker,
        headers: await (async (key: string) => ({
            [ADMISSION_TICKET_HEADER]: await h.ticketFor({ subject, projectId, spaceId: 'default', idempotencyKey: key }),
            'x-memory-project-id': projectId, 'x-memory-cluster-id': 'default', 'idempotency-key': key,
        }))(randomUUID()),
        body: { ...body(), sealed: sealedFor([PERSON]) },
    });
    assert.equal(reply.status, 202, JSON.stringify(reply.body));
    return reply;
}

/** A job's state, read by the bearer given, with the log cleared before: the reply and its statements. */
async function read(bearer: string | null, path: string, signal?: AbortSignal) {
    h.log.clear();
    const verified = h.idp.verifyCalls();
    const reply = await h.request('GET', path, { headers: bearer === null ? {} : { authorization: `Bearer ${bearer}` }, ...(signal === undefined ? {} : { signal }) });
    return { ...reply, statements: statements(), verified: h.idp.verifyCalls() - verified, outcome: h.answered.at(-1)?.outcome };
}

const path = (projectId: string, jobId: string) => `/v1/projects/${projectId}/jobs/${jobId}`;

/** What a refusal's answer shows a client: its status, its body, and the headers of ours. */
const shown = (reply: { status: number; headers: Headers; body: unknown }) => ({
    status: reply.status, body: reply.body,
    headers: Object.fromEntries([...reply.headers].filter(([name]) => !['date', 'connection', 'keep-alive'].includes(name))),
});

test('the subject that enqueued a job reads it: 200, every field without ?fields=, Retry-After while it waits; one statement, no call to the identity provider', WAITS, async (t: TestContext) => {
    const accepted = await ingested('member');
    const { jobId } = accepted.body as { jobId: string };
    const location = accepted.headers.get('location');
    assert.equal(location, path(PROJECT, jobId), 'the 202 names the route');
    const reply = await read(bearers.member, location as string, t.signal);
    assert.equal(reply.status, 200, JSON.stringify(reply.body));
    const job = reply.body as Record<string, unknown>;
    assert.deepEqual(Object.keys(job).sort(), ['attempts', 'documentId', 'enqueuedAt', 'jobId', 'kind', 'state', 'version']);
    assert.deepEqual([job.jobId, job.kind, job.state, job.attempts], [jobId, 'ingest', 'queued', 0]);
    assert.ok(Job.safeParse(job).success, 'the declared Job takes it');
    assert.equal(reply.headers.get('retry-after'), String(JOB_RETRY_AFTER_SECONDS));
    assert.equal(reply.headers.get('cache-control'), 'no-store');
    assert.equal(reply.statements.length, 1, reply.statements.join('\n'));
    assert.match(reply.statements[0], /"authentication_sessions"/);
    assert.match(reply.statements[0], /"ingest_jobs"/);
    assert.doesNotMatch(reply.statements[0], /"request"/, 'the job\'s body is not even read');
    assert.equal(reply.verified, 0, 'no verification by the identity provider');
    assert.deepEqual(reply.outcome, { jobId, state: 'queued' });
    // HEAD: the same route and its one statement, its body left out.
    h.log.clear();
    const head = await fetch(`${h.server.url}${location as string}`, {
        method: 'HEAD', headers: { authorization: `Bearer ${bearers.member}`, 'gb-request-proof': await h.proofFor(bearers.member, 'HEAD', location as string) }, signal: t.signal,
    });
    assert.deepEqual([head.status, head.headers.get('retry-after'), await head.text()], [200, String(JOB_RETRY_AFTER_SECONDS), '']);
    assert.equal(statements().length, 1);
});

// @lesson -- red with the page's own row read for its wait (repositories/ingestJobs.ts, jobWaitsOn): the job the 202 names is the write's page, held
// while its version's stage waits, and its client sees a job queued for days and no reason.
test('@lesson a write whose stage waits for the model provider says what it waits on, through the page\'s job its 202 names: a spent quota, a project the provider does not take yet; nothing once the stage is taken', WAITS, async (t: TestContext) => {
    assert.deepEqual([...JOB_WAITS], [...INGEST_JOB_WAITS], 'the surface\'s words are the column\'s');
    const { jobId } = (await ingested('member')).body as { jobId: string };
    const stage = await firstStageOf(h.scratch.db, jobId);
    for (const waitingOn of [...INGEST_JOB_WAITS, null]) {
        await h.scratch.sql`UPDATE core.ingest_jobs SET waiting_on = ${waitingOn} WHERE job_id = ${stage}`;
        const reply = await read(bearers.member, path(PROJECT, jobId), t.signal);
        const body = reply.body as Record<string, unknown>;
        assert.deepEqual([reply.status, body.state, body.waitingOn, 'waitingOn' in body], [200, 'queued', waitingOn ?? undefined, waitingOn !== null]);
        assert.ok(Job.safeParse(body).success, 'the declared Job takes it');
        assert.equal(reply.statements.length, 1, 'read in the job\'s one statement');
    }
    await h.scratch.sql`UPDATE core.ingest_jobs SET waiting_on = 'provider_quota' WHERE job_id = ${stage}`;
    const chosen = await read(bearers.member, `${path(PROJECT, jobId)}?fields=waitingOn`, t.signal);
    assert.deepEqual(chosen.body, { jobId, state: 'queued', waitingOn: 'provider_quota' }, JSON.stringify(chosen.body));
    await h.scratch.sql`UPDATE core.ingest_jobs SET waiting_on = NULL WHERE job_id = ${stage}`;
});

test('?fields= chooses among the job\'s fields, its id and state always; one not among them, or a list outside its grammar, is 400 before any statement', WAITS, async (t: TestContext) => {
    const { jobId } = (await ingested('member')).body as { jobId: string };
    const state = await read(bearers.member, `${path(PROJECT, jobId)}?fields=state`, t.signal);
    assert.deepEqual([state.status, state.body], [200, { jobId, state: 'queued' }]);
    const two = await read(bearers.member, `${path(PROJECT, jobId)}?fields=attempts,enqueuedAt`, t.signal);
    assert.deepEqual(Object.keys(two.body as object).sort(), ['attempts', 'enqueuedAt', 'jobId', 'state']);
    const unfinished = await read(bearers.member, `${path(PROJECT, jobId)}?fields=outcome,finishedAt`, t.signal);
    assert.deepEqual(unfinished.body, { jobId, state: 'queued' }, 'an unfinished job has neither');
    for (const [query, issue] of [
        ['fields=body', { in: 'query', name: 'fields', code: 'unknown_field' }],
        ['fields=request', { in: 'query', name: 'fields', code: 'unknown_field' }],
        ['fields=state,,jobId', { in: 'query', name: 'fields', code: 'malformed_parameter' }],
        ['fields=state&fields=jobId', { in: 'query', name: 'fields', code: 'repeated_parameter' }],
        ['fields=state&state=queued', { in: 'query', name: '', code: 'unknown_parameter', position: 1, message: 'the query\'s pair at place 1, from 0, names no parameter of the operation' }],
    ] as const) {
        const reply = await read(bearers.member, `${path(PROJECT, jobId)}?${query}`, t.signal);
        assert.deepEqual([reply.status, reply.body], [400, refusal('invalid_request', { issues: [issue] })], query);
        assert.deepEqual(reply.statements, [], `${query}: no statement`);
    }
});

/** A name in each of four scripts, of no parameter, tool or flag of the product's, and a value beside it: what no refusal sends back. */
const FOUR_SCRIPTS = ['velmorande', 'тевашорн', '泽瓦洛岚', 'زيفالورن'] as const;

/** Where a text written in a request stands among what the core keeps of it: its logger's lines and its audit's rows. */
async function keptAnywhere(texts: readonly string[]): Promise<string[]> {
    const audit = (await h.scratch.sql<Array<{ row: string }>>`SELECT pg_catalog.to_jsonb(t)::text AS row FROM core.audit_logs t`).map((r) => r.row).join('');
    const kept = { lines: JSON.stringify(h.lines), audit };
    return Object.entries(kept).flatMap(([where, text]) => texts.filter((written) => text.includes(written) || text.includes(encodeURIComponent(written))).map((written) => `${where}: ${written}`));
}

// @lesson -- red with the boundary saying back an undeclared query name of the grammar of ours (services/core/src/http/server.ts, queryParams,
// PARAMETER_NAME): the Latin name came back as written, and a name of another script came back as nothing a client could find.
test('@lesson a query parameter the route does not declare, named with a value in four scripts, is refused by its pair\'s place alone, from 0; a tool the core serves no route of, 404 naming nothing; no line, answer or audit row keeps what was written', WAITS, async (t: TestContext) => {
    const { jobId } = (await ingested('member')).body as { jobId: string };
    for (const name of FOUR_SCRIPTS) {
        const value = `${name}-TEST-value`;
        const reply = await read(bearers.member, `${path(PROJECT, jobId)}?fields=state&${encodeURIComponent(name)}=${encodeURIComponent(value)}`, t.signal);
        const issue = { in: 'query', name: '', code: 'unknown_parameter', position: 1, message: 'the query\'s pair at place 1, from 0, names no parameter of the operation' } as const;
        assert.deepEqual([reply.status, reply.body, reply.statements], [400, refusal('invalid_request', { issues: [issue] }), []], name);
        assert.deepEqual(reply.outcome, { refusal: 'unknown_parameter' }, name);
        const tool = await h.request('POST', `/v1/projects/${PROJECT}/tools/${encodeURIComponent(name)}`, { headers: { authorization: `Bearer ${bearers.member}` }, body: {}, signal: t.signal });
        assert.deepEqual([tool.status, tool.body], [404, refusal('not_found')], `${name}: a tool of no route`);
        for (const answered of [reply.body, tool.body]) assert.ok(![name, value].some((text) => JSON.stringify(answered).includes(text)), `${name}: ${JSON.stringify(answered)}`);
    }
    // Every name at once, each by its own place among the pairs, the declared one between them read as declared.
    const query = FOUR_SCRIPTS.map((name) => `${encodeURIComponent(name)}=1`);
    const all = await read(bearers.member, `${path(PROJECT, jobId)}?${query.slice(0, 2).join('&')}&fields=state&${query.slice(2).join('&')}`, t.signal);
    assert.deepEqual((all.body as { issues: Array<{ position?: number; name: string }> }).issues.map((issue) => [issue.name, issue.position]), [['', 0], ['', 1], ['', 3], ['', 4]]);
    assert.deepEqual(await keptAnywhere(FOUR_SCRIPTS.flatMap((name) => [name, `${name}-TEST-value`])), [], 'nothing written kept');
});

test('a finished job answers its end and its outcome, the worker\'s own, and no Retry-After; through another session of the same subject too', WAITS, async (t: TestContext) => {
    const { jobId } = (await ingested('member')).body as { jobId: string };
    const at = new Date(h.clock.now());
    // The job the 202 names is the write's page, held for its version's stages (the ingest by document): the version's first stage,
    // which the claim takes, ends it. The claim takes the earliest jobs first, the earlier tests' stages among them: this one is among them.
    const stage = await firstStageOf(h.scratch.db, jobId);
    const claimed = (await claimIngestJobsCounting(h.scratch.db, at, 100, new Date(at.getTime() + 60_000))).jobs.find((job) => job.jobId === stage);
    assert.ok(claimed !== undefined && claimed.kind === 'stage', 'the write\'s first stage claimed');
    // The stage as the worker runs it, its vectors a double's.
    const unit = Array.from({ length: EMBEDDING_DIMENSIONS }, (_, i) => (i === 0 ? 1 : 0));
    const ran = await runStageOne({
        db: h.scratch.db, embed: async (texts) => texts.map(() => unit), now: () => at,
        reseal: () => Promise.reject(new Error('no rotation')), readTypeMap: () => Promise.reject(new Error('no correction')),
    }, stagedJob(claimed as ClaimedStageJob, TEST_CHANGE_OWNERS));
    assert.deepEqual(ran, { kind: 'committed', written: 1 });
    const another = await h.bearerFor('member');
    for (const bearer of [bearers.member, another]) {
        const reply = await read(bearer, path(PROJECT, jobId), t.signal);
        assert.equal(reply.status, 200, JSON.stringify(reply.body));
        const job = reply.body as Record<string, unknown>;
        // Its end the stage's, the page never claimed: the passage it holds now.
        assert.deepEqual([job.state, job.attempts, job.outcome, job.finishedAt], ['succeeded', 0, { written: 1 }, at.toISOString()]);
        assert.ok(Job.safeParse(job).success);
        assert.equal(reply.headers.get('retry-after'), null, 'a finished job is not asked about again');
    }
});

test('one 404 for a job absent, swept, of another project or of another subject: the same status, body and headers, after the one statement', WAITS, async (t: TestContext) => {
    const { jobId } = (await ingested('member')).body as { jobId: string };
    const theirs = ((await ingested('colleague')).body as { jobId: string }).jobId;
    const swept = ((await ingested('member')).body as { jobId: string }).jobId;
    await h.scratch.sql`DELETE FROM core.ingest_jobs WHERE job_id = ${swept}`;
    const elsewhere = ((await ingested('member', OTHER)).body as { jobId: string }).jobId;
    const cases = [
        ['a job no row holds', bearers.member, path(PROJECT, `job_${'0'.repeat(32)}`)],
        ['a job swept', bearers.member, path(PROJECT, swept)],
        ['the job named under another project of the subject\'s', bearers.member, path(OTHER, jobId)],
        ['the job named under a project that is not', bearers.member, path(projectIdOf('nowhere'), jobId)],
        ['a job of the same project enqueued by another subject', bearers.member, path(PROJECT, theirs)],
        ['the job read by another member of its Space', bearers.colleague, path(PROJECT, jobId)],
        ['the job read by its project\'s owner', bearers.owner, path(PROJECT, jobId)],
        ['a job of another project, under its own project, read by a stranger to it', bearers.colleague, path(OTHER, elsewhere)],
    ] as const;
    const answers = new Set<string>();
    for (const [what, bearer, target] of cases) {
        const reply = await read(bearer, target, t.signal);
        assert.equal(reply.status, 404, `${what}: ${JSON.stringify(reply.body)}`);
        assert.deepEqual(reply.body, refusal('job_not_found'), what);
        assert.equal(reply.statements.length, 1, `${what}: the one statement`);
        answers.add(JSON.stringify(shown(reply)));
    }
    assert.equal(answers.size, 1, `one answer for all of them: ${[...answers].join('\n')}`);
    // The controls: each job read by the subject that enqueued it, under its own project.
    assert.equal((await read(bearers.member, path(PROJECT, jobId), t.signal)).status, 200);
    assert.equal((await read(bearers.colleague, path(PROJECT, theirs), t.signal)).status, 200);
    assert.equal((await read(bearers.member, path(OTHER, elsewhere), t.signal)).status, 200);
});

test('no live session is one 401 -- no bearer and a provider\'s token before any statement, a bearer of no session after the one --; an edge credential is its own 401', WAITS, async (t: TestContext) => {
    const { jobId } = (await ingested('member')).body as { jobId: string };
    const target = path(PROJECT, jobId);
    // A bearer of a session's shape that names none, with a proof of a key of a client's own: the proof holds, the statement finds nothing.
    const NO_SESSION = `gbs_${'A'.repeat(43)}`;
    h.holdKey(NO_SESSION, newClientKey().privateJwk);
    for (const [what, bearer, reason, sent] of [
        ['no bearer', null, 'no_bearer', 0],
        ['a provider\'s token', await h.idp.token('member'), 'malformed_bearer', 0],
        ['a bearer of no session', NO_SESSION, 'no_live_session', 1],
    ] as const) {
        const reply = await read(bearer, target, t.signal);
        assert.deepEqual([reply.status, reply.body, reply.headers.get('www-authenticate')], [401, refusal('unauthorized'), 'Bearer'], what);
        assert.deepEqual([reply.statements.length, reply.outcome], [sent, { reason }], what);
    }
    const edge = await read(`gbe_${'A'.repeat(43)}`, target, t.signal);
    assert.deepEqual([edge.status, edge.body, edge.statements.length], [401, refusal('unbound_credential_edge_only'), 0]);
    // A session ended: its subject's job is no longer read through it.
    const ending = await h.bearerFor('member');
    assert.equal((await h.request('DELETE', '/v1/sessions/current', { headers: { authorization: `Bearer ${ending}` } })).status, 204);
    const ended = await read(ending, target, t.signal);
    assert.deepEqual([ended.status, ended.outcome], [401, { reason: 'no_live_session' }]);
});

test('the path\'s parameters held to their grammars, before any statement: 400, an issue of the path', WAITS, async (t: TestContext) => {
    for (const [target, name] of [
        [path(PROJECT, 'job_XYZ'), 'jobId'], [path(PROJECT, `job_${'a'.repeat(31)}`), 'jobId'], [path(PROJECT, `JOB_${'a'.repeat(32)}`), 'jobId'],
        [path('p r j', `job_${'a'.repeat(32)}`), 'projectId'], [path('x'.repeat(129), `job_${'a'.repeat(32)}`), 'projectId'],
    ] as const) {
        const reply = await read(bearers.member, target, t.signal);
        assert.deepEqual([reply.status, reply.body], [400, refusal('invalid_request', { issues: [{ in: 'path', name, code: 'malformed_parameter' }] })], target);
        assert.deepEqual(reply.statements, [], `${target}: no statement`);
    }
});

test('the round trips of a job\'s state: one statement, cold on a pool that opens its connection and warm on it after, no call to the identity provider', WAITS, async (t: TestContext) => {
    const counted = await startHarness({ relay: { holding: 'cancel' } });
    t.after(() => counted.close());
    const w = rows(counted);
    await w.project(PROJECT, 'owner');
    await w.space(PROJECT, 'default');
    await w.member(PROJECT, 'default', 'member');
    // The session minted, and the job enqueued, on the suite's own connection: the pool the relay counts has opened none.
    const client = boundClient();
    const minted = await createSessionMint({ verifier: counted.idp.verifier, terminator: counted.idp.terminator, store: new PostgresSessionStore(counted.scratch.db), now: counted.clock.now })
        .mint(await counted.idp.token('member', { claims: { nonce: client.nonce } }), { binding: client.binding });
    assert.ok(minted.ok);
    counted.holdKey(minted.token, { ...client.key.jwk, d: client.key.d });
    const [project] = await counted.scratch.sql<{ incarnation_id: string }[]>`SELECT incarnation_id FROM core.projects WHERE project_id = ${PROJECT}`;
    const jobId = `job_${'c'.repeat(32)}`;
    await enqueueIngestJob(counted.scratch.db, {
        jobId, projectId: PROJECT, clusterId: 'default', memoryId: 'd'.repeat(32), subject: 'member', projectIncarnationId: project.incarnation_id,
        request: body(), idempotencyKeyDigest: 'e'.repeat(64), requestFingerprint: 'f'.repeat(64),
    }, new Date(counted.clock.now()));
    const ask = () => counted.request('GET', path(PROJECT, jobId), { headers: { authorization: `Bearer ${minted.token}` }, signal: t.signal });
    const verified = counted.idp.verifyCalls();
    const measured: Array<{ connections: number; roundTrips: number }> = [];
    for (let i = 0; i < 2; i++) {
        const before = counted.relay!.counts();
        assert.equal((await ask()).status, 200);
        const after = counted.relay!.counts();
        measured.push({ connections: after.connections - before.connections, roundTrips: after.roundTrips - before.roundTrips });
    }
    // What opening a connection costs here, through the same relay: the driver's read of the array types, and the round
    // trips of the cluster's authentication, which its method sets -- none under trust, two under SCRAM, as the CI's
    // service asks (on the remote CI, 5 cold where a cluster that trusts counts 3). A pool of its own, one read of
    // the queue on it cold and again warm: what the opening adds is the difference, whatever the read costs.
    const calibration = connectDatabase(counted.relay!.url, { max: 1 });
    t.after(() => calibration.close());
    const read: number[] = [];
    for (let i = 0; i < 2; i++) {
        const before = counted.relay!.counts().roundTrips;
        await nextIngestJobDue(calibration.db, new Date(counted.clock.now()));
        read.push(counted.relay!.counts().roundTrips - before);
    }
    const opening = read[0] - read[1];
    t.diagnostic(`cold ${JSON.stringify(measured[0])}, warm ${JSON.stringify(measured[1])}, a connection's opening ${opening}`);
    // Cold: the connection opened, as any is, then the statement, unprepared: two. Warm: the statement alone.
    assert.deepEqual(measured, [{ connections: 1, roundTrips: opening + 2 }, { connections: 0, roundTrips: 2 }]);
    assert.equal(counted.idp.verifyCalls(), verified, 'no verification by the identity provider');
});

// ------------------------------------------------------------------------------------------------- an API key

/** A key of the project's app, held by `heldBy`, created at the harness's instant, with `operations`. */
async function keyOf(heldBy: string, operations: Array<'ingest' | 'search'> = ['ingest'], at: Harness = h) {
    const keys = apiKeyWorld(at.scratch);
    const [{ app_id: existing } = { app_id: null }] = await at.scratch.sql<Array<{ app_id: string }>>`SELECT app_id FROM core.apps WHERE project_id = ${PROJECT} LIMIT 1`;
    const app = existing ?? await keys.app(PROJECT);
    return keys.key({ projectId: PROJECT, appId: app, heldBy, spaceIds: ['default'], operations, createdAt: new Date(at.clock.now() - 1_000) });
}

/** An ingest's job enqueued by `key` off its row in its own project, its app's namespace, as a key's route enqueues one: its job's id. */
async function enqueuedBy(key: WrittenKey, at: Harness = h): Promise<string> {
    const sent = body();
    const [{ incarnation_id: incarnation }] = await at.scratch.sql<{ incarnation_id: string }[]>`SELECT incarnation_id FROM core.projects WHERE project_id = ${key.projectId}`;
    const written = await enqueueIngestJobUnderApiKey(at.scratch.db, {
        jobId: mintIngestJobId(), projectId: key.projectId, clusterId: 'default', memoryId: sent.source.memoryId, appId: key.appId, owner: { kind: 'app', id: key.appId },
        idempotencyKeyDigest: idempotencyKeyDigest(randomUUID()), requestFingerprint: 'f'.repeat(64), projectIncarnationId: incarnation, request: sent,
    }, key.proof(at.clock.now()), new Date(at.clock.now()));
    assert.ok(written !== null, 'the key holds');
    return written.jobId;
}

/** A job's state read with `key`, its proof signed by its own client's key unless another is given, or none: the reply and its statements. */
async function readWithKey(key: WrittenKey, target: string, signer: ClientKey | null = key.client) {
    h.log.clear();
    const reply = await h.request('GET', target, { headers: { authorization: `Bearer ${key.bearer}` }, proof: signer === null ? false : { key: signer.privateJwk } });
    return { ...reply, statements: statements(), outcome: h.answered.at(-1)?.outcome };
}


test('an API key with ingest reads the jobs of its lineage, written in its app\'s namespace, and its heir reads them too: one statement, with no lock', WAITS, async () => {
    const key = await keyOf('admin');
    const jobId = await enqueuedBy(key);
    const [row] = await h.scratch.sql<Array<{ actor_kind: string; actor_id: string; key_id: string; owner_kind: string; owner_id: string }>>`
        SELECT actor_kind, actor_id, key_id, owner_kind, owner_id FROM core.ingest_jobs WHERE job_id = ${jobId}`;
    assert.deepEqual(row, { actor_kind: 'api_key', actor_id: key.lineageId, key_id: key.keyId, owner_kind: 'app', owner_id: key.appId });
    const reply = await readWithKey(key, path(PROJECT, jobId));
    assert.equal(reply.status, 200, JSON.stringify(reply.body));
    assert.deepEqual([(reply.body as { jobId: string }).jobId, reply.outcome], [jobId, { jobId, state: 'queued' }]);
    assert.equal(reply.statements.length, 1, reply.statements.join('\n'));
    assert.match(reply.statements[0], /"api_keys"/);
    assert.match(reply.statements[0], /"ingest_jobs"/);
    assert.doesNotMatch(reply.statements[0], /\bfor (share|update|no key update|key share)\b/i);
    const heir = await apiKeyWorld(h.scratch).replace(key, 'rotation', { heldBy: 'admin', spaceIds: ['default'], operations: ['ingest'], createdAt: new Date(h.clock.now()) },
        new Date(h.clock.now() + 60_000));
    assert.equal((await readWithKey(heir, path(PROJECT, jobId))).status, 200, 'the heir reads its predecessor\'s job');
});

test('a key not given ingest is 403 operation_not_permitted, decided before anything about the job, after the one statement', WAITS, async () => {
    const writer = await keyOf('admin');
    const jobId = await enqueuedBy(writer);
    const searchOnly = await keyOf('admin', ['search']);
    for (const target of [path(PROJECT, jobId), path(PROJECT, `job_${'0'.repeat(32)}`)]) {
        const reply = await readWithKey(searchOnly, target);
        assert.deepEqual([reply.status, reply.body, reply.statements.length], [403, refusal('operation_not_permitted'), 1], target);
    }
});

test('one 404 for a key: a session\'s job, another lineage\'s, its own named under another project, the same status and body', WAITS, async () => {
    const key = await keyOf('admin');
    const own = await enqueuedBy(key);
    const anotherLineage = await enqueuedBy(await keyOf('admin'));
    const { jobId: members } = (await ingested('member')).body as { jobId: string };
    for (const [what, target] of [['a session\'s job', path(PROJECT, members)], ['another lineage\'s', path(PROJECT, anotherLineage)],
        ['its own under another project', path(OTHER, own)]] as const) {
        const reply = await readWithKey(key, target);
        assert.deepEqual([reply.status, reply.body, reply.statements.length], [404, refusal('job_not_found'), 1], what);
    }
    assert.equal((await readWithKey(key, path(PROJECT, own))).status, 200, 'the control');
});

// @lesson -- the law of the ids a line holds reads the table's kinds, not where a value comes from: red with a route writing
// the job's id its request's path names, where no row holds it, every other suite stays green. The line names the row's id or
// none: a job's id of the client's choosing is in no line.
test('a job\'s id the request\'s path names reaches no line when no row holds it, by a session and by a key; a job found has its row\'s id on its line', WAITS, async (t: TestContext) => {
    const chosen = `job_${Buffer.from('TEST SECRET 1234').toString('hex')}`;
    const key = await keyOf('admin');
    const absent: Array<{ readonly what: string; readonly reply: () => Promise<{ status: number; body: unknown }> }> = [
        { what: 'a session', reply: () => read(bearers.member, path(PROJECT, chosen), t.signal) },
        { what: 'a key', reply: () => readWithKey(key, path(PROJECT, chosen)) },
    ];
    for (const { what, reply } of absent) {
        const at = h.lines.length;
        const answered = await reply();
        assert.deepEqual([answered.status, answered.body], [404, refusal('job_not_found')], what);
        const written = h.lines.slice(at);
        assert.equal(written.filter((line) => line.message === 'http_answered').length, 1, `${what}: the answer has its line`);
        assert.ok(!JSON.stringify(written).includes(chosen.slice('job_'.length)), `${what}: ${JSON.stringify(written)}`);
    }
    // The permission: a job found, by either, its line naming the row's id, the one its 202 or its write minted.
    const { jobId } = (await ingested('member')).body as { jobId: string };
    const keys = await enqueuedBy(key);
    const found: Array<{ readonly what: string; readonly reply: () => Promise<{ status: number }>; readonly minted: string }> = [
        { what: 'a session', reply: () => read(bearers.member, path(PROJECT, jobId), t.signal), minted: jobId },
        { what: 'a key', reply: () => readWithKey(key, path(PROJECT, keys)), minted: keys },
    ];
    for (const { what, reply, minted } of found) {
        const at = h.lines.length;
        assert.equal((await reply()).status, 200, what);
        const line = h.lines.slice(at).find((one) => one.message === 'http_answered');
        assert.equal((line?.outcome as { jobId?: unknown } | undefined)?.jobId, minted, what);
    }
});

// @lesson -- whoever administers the project reads the jobs of its keys: a rule only a key's job can prove.
test('whoever administers the project reads the jobs of its keys, never a subject\'s; a member reads neither', WAITS, async (t: TestContext) => {
    const key = await keyOf('admin');
    const keys = await enqueuedBy(key);
    const { jobId: members } = (await ingested('member')).body as { jobId: string };
    for (const [who, bearer, target, status] of [
        ['the owner, a key\'s job', bearers.owner, path(PROJECT, keys), 200],
        ['an administrator by a grant, a key\'s job', adminBearer, path(PROJECT, keys), 200],
        ['a member, a key\'s job', bearers.member, path(PROJECT, keys), 404],
        ['the owner, a member\'s job', bearers.owner, path(PROJECT, members), 404],
        ['an administrator by a grant, a member\'s job', adminBearer, path(PROJECT, members), 404],
        ['the owner, a key\'s job under another project', bearers.owner, path(OTHER, keys), 404],
    ] as const) {
        const reply = await read(bearer, target, t.signal);
        assert.equal(reply.status, status, `${who}: ${JSON.stringify(reply.body)}`);
        assert.equal(reply.statements.length, 1, who);
    }
    // The grant revoked: the administrator reads the key's job no more.
    await h.scratch.sql`UPDATE core.project_admins SET revoked_at = granted_at, revoked_by = 'owner' WHERE project_id = ${PROJECT} AND subject = 'admin'`;
    t.after(() => h.scratch.sql`UPDATE core.project_admins SET revoked_at = NULL, revoked_by = NULL WHERE project_id = ${PROJECT} AND subject = 'admin'`);
    assert.equal((await read(adminBearer, path(PROJECT, keys), t.signal)).status, 404);
});

test('a subject whose id is spelled as a key\'s lineage is not that key: neither reads the other\'s job, each reads its own', WAITS, async (t: TestContext) => {
    const key = await keyOf('admin');
    const keysJob = await enqueuedBy(key);
    // A subject of the identity provider whose id is the lineage's, neither the owner nor an administrator, and a job of its own.
    const lookalike = await h.bearerFor(key.lineageId);
    const [project] = await h.scratch.sql<{ incarnation_id: string }[]>`SELECT incarnation_id FROM core.projects WHERE project_id = ${PROJECT}`;
    const subjectsJob = mintIngestJobId();
    await enqueueIngestJob(h.scratch.db, {
        jobId: subjectsJob, projectId: PROJECT, clusterId: 'default', memoryId: 'a'.repeat(32), subject: key.lineageId,
        projectIncarnationId: project.incarnation_id, request: body(), idempotencyKeyDigest: 'b'.repeat(64), requestFingerprint: 'c'.repeat(64),
    }, new Date(h.clock.now()));
    assert.deepEqual({
        theKeyTheSubjects: (await readWithKey(key, path(PROJECT, subjectsJob))).status,
        theSubjectTheKeys: (await read(lookalike, path(PROJECT, keysJob), t.signal)).status,
        theKeyItsOwn: (await readWithKey(key, path(PROJECT, keysJob))).status,
        theSubjectItsOwn: (await read(lookalike, path(PROJECT, subjectsJob), t.signal)).status,
    }, { theKeyTheSubjects: 404, theSubjectTheKeys: 404, theKeyItsOwn: 200, theSubjectItsOwn: 200 });
});

test('a key reads no job outside its own project, whatever a row says of its lineage', WAITS, async () => {
    const key = await keyOf('admin');
    const own = await enqueuedBy(key);
    // A job of the other project naming the key's lineage, as no admission writes one -- the write gate holds a key to
    // its project, and the job's statement inserts in the key's own --, written by hand.
    const [other] = await h.scratch.sql<{ incarnation_id: string }[]>`SELECT incarnation_id FROM core.projects WHERE project_id = ${OTHER}`;
    const stray = mintIngestJobId();
    await h.scratch.sql`INSERT INTO core.ingest_jobs (job_id, project_id, cluster_id, memory_id, actor_kind, actor_id, key_id, owner_kind, owner_id,
                            idempotency_key_digest, request_fingerprint, project_incarnation_id, request, type_map, tier3_ns, sealed, state, attempts, available_at, enqueued_at)
                        VALUES (${stray}, ${OTHER}, 'default', ${'a'.repeat(32)}, 'api_key', ${key.lineageId}, ${key.keyId}, 'app', ${key.appId},
                            ${'d'.repeat(64)}, ${'e'.repeat(64)}, ${other.incarnation_id}, ${h.scratch.sql.json(body())}, '{}'::jsonb, 'cafe0000cafe0000', '{"epoch":0,"dictionary":[],"values":[],"redactedLarge":0}'::jsonb, 'queued', 0,
                            ${new Date(h.clock.now())}, now())`;
    const [stranger, itsOwn] = [await readWithKey(key, path(OTHER, stray)), await readWithKey(key, path(PROJECT, own))];
    assert.deepEqual([stranger.status, stranger.body, itsOwn.status], [404, refusal('job_not_found'), 200]);
});

test('a key\'s job is inserted in its own project alone: the job\'s statement handed another project inserts nothing', WAITS, async () => {
    const key = await keyOf('admin');
    const [other] = await h.scratch.sql<{ incarnation_id: string }[]>`SELECT incarnation_id FROM core.projects WHERE project_id = ${OTHER}`;
    const job = (projectId: string, incarnation: string) => ({
        jobId: mintIngestJobId(), projectId, clusterId: 'default', memoryId: 'b'.repeat(32), appId: key.appId, owner: { kind: 'app' as const, id: key.appId },
        idempotencyKeyDigest: createHash('sha256').update(randomUUID()).digest('hex'), requestFingerprint: 'f'.repeat(64), projectIncarnationId: incarnation, request: body(),
    });
    assert.equal(await enqueueIngestJobUnderApiKey(h.scratch.db, job(OTHER, other.incarnation_id), key.proof(h.clock.now()), new Date(h.clock.now())), null);
    const [prj] = await h.scratch.sql<{ incarnation_id: string }[]>`SELECT incarnation_id FROM core.projects WHERE project_id = ${PROJECT}`;
    assert.notEqual(await enqueueIngestJobUnderApiKey(h.scratch.db, job(PROJECT, prj.incarnation_id), key.proof(h.clock.now()), new Date(h.clock.now())), null, 'the control');
});

test('on a tombstoned project, its owner and its administrators read none of its keys\' jobs, as its keys hold nowhere; a subject still reads its own', WAITS, async (t: TestContext) => {
    const w = rows(h);
    await w.project(GONE, 'owner');
    await w.space(GONE, 'default');
    await w.member(GONE, 'default', 'member');
    const keys = apiKeyWorld(h.scratch);
    await keys.admin(GONE, 'admin', 'owner');
    const key = await keys.key({ projectId: GONE, appId: await keys.app(GONE), heldBy: 'admin', spaceIds: ['default'], operations: ['ingest'],
        createdAt: new Date(h.clock.now() - 1_000) });
    const keysJobId = await enqueuedBy(key);
    const keysJob = path(GONE, keysJobId);
    const { jobId: membersJob } = (await ingested('member', GONE)).body as { jobId: string };
    const seen = async () => ({
        owner: (await read(bearers.owner, keysJob, t.signal)).status,
        administrator: (await read(adminBearer, keysJob, t.signal)).status,
        key: (await readWithKey(key, keysJob)).outcome,
        memberItsOwn: (await read(bearers.member, path(GONE, membersJob), t.signal)).status,
    });
    const live = await seen();
    await h.scratch.sql`UPDATE core.projects SET deleted_at = now() WHERE project_id = ${GONE}`;
    assert.deepEqual({ live, tombstoned: await seen() }, {
        live: { owner: 200, administrator: 200, key: { jobId: keysJobId, state: 'queued' }, memberItsOwn: 200 },
        tombstoned: { owner: 404, administrator: 404, key: { reason: 'no_live_key' }, memberItsOwn: 200 },
    });
});

test('a key holds only with its proof: none is 401 client_proof_missing before any statement; another key\'s proof the uniform 401 after the one, its reason client_proof_invalid; a revoked key and an ended one, no_live_key', WAITS, async () => {
    const key = await keyOf('admin');
    const jobId = await enqueuedBy(key);
    const target = path(PROJECT, jobId);
    const unproved = await readWithKey(key, target, null);
    assert.deepEqual([unproved.status, unproved.body, unproved.statements.length, unproved.outcome], [401, refusal('client_proof_missing'), 0, { reason: 'client_proof_missing' }]);
    const other = await keyOf('admin');
    const stolen = await readWithKey(key, target, other.client);
    assert.deepEqual([stolen.status, stolen.body, stolen.statements.length, stolen.outcome], [401, refusal('unauthorized'), 1, { reason: 'client_proof_invalid' }]);
    const ending = await keyOf('admin');
    const endingJob = await enqueuedBy(ending);
    await h.scratch.sql`UPDATE core.api_keys SET expires_at = ${new Date(h.clock.now())} WHERE key_id = ${ending.keyId}`;
    assert.deepEqual([(await readWithKey(ending, path(PROJECT, endingJob))).outcome], [{ reason: 'no_live_key' }]);
    assert.equal((await readWithKey(key, target)).status, 200, 'the control, before the revocation');
    await apiKeyWorld(h.scratch).revoke(key.keyId, new Date(h.clock.now()));
    assert.deepEqual([(await readWithKey(key, target)).outcome], [{ reason: 'no_live_key' }]);
});

test('a key\'s read of a job costs a session\'s: one statement, cold on a pool that opens its connection and warm on it after', WAITS, async (t: TestContext) => {
    const counted = await startHarness({ relay: { holding: 'cancel' } });
    t.after(() => counted.close());
    const w = rows(counted);
    await w.project(PROJECT, 'owner');
    await w.space(PROJECT, 'default');
    const keys = apiKeyWorld(counted.scratch);
    await keys.admin(PROJECT, 'admin', 'owner');
    // The key, its job and the session written on the suite's own connection: the pool the relay counts has opened none.
    const key = await keyOf('admin', ['ingest'], counted);
    const jobId = await enqueuedBy(key, counted);
    const client = boundClient();
    const minted = await (createSessionMint({ verifier: counted.idp.verifier, terminator: counted.idp.terminator, store: new PostgresSessionStore(counted.scratch.db), now: counted.clock.now }) as SessionMint)
        .mint(await counted.idp.token('owner', { claims: { nonce: client.nonce } }), { binding: client.binding });
    assert.ok(minted.ok);
    counted.holdKey(minted.token, { ...client.key.jwk, d: client.key.d });
    counted.holdKey(key.bearer, key.client.privateJwk);
    const measure = async (headers: Record<string, string>) => {
        const out: Array<{ connections: number; roundTrips: number }> = [];
        for (let i = 0; i < 2; i++) {
            const before = counted.relay!.counts();
            assert.equal((await counted.request('GET', path(PROJECT, jobId), { headers, signal: t.signal })).status, 200);
            const after = counted.relay!.counts();
            out.push({ connections: after.connections - before.connections, roundTrips: after.roundTrips - before.roundTrips });
        }
        return out;
    };
    // The key's read first, which opens the pool's connection: cold, then warm. The session's after it, warm twice; its
    // cold count is the round trips test's above, the same opening and the same two round trips.
    const byKey = await measure({ authorization: `Bearer ${key.bearer}` });
    const bySession = await measure({ authorization: `Bearer ${minted.token}` });
    // What opening a connection costs here, through the same relay, as the round trips test measures it.
    const calibration = connectDatabase(counted.relay!.url, { max: 1 });
    t.after(() => calibration.close());
    const read: number[] = [];
    for (let i = 0; i < 2; i++) {
        const before = counted.relay!.counts().roundTrips;
        await nextIngestJobDue(calibration.db, new Date(counted.clock.now()));
        read.push(counted.relay!.counts().roundTrips - before);
    }
    const opening = read[0] - read[1];
    t.diagnostic(`key ${JSON.stringify(byKey)}, session ${JSON.stringify(bySession)}, a connection's opening ${opening}`);
    assert.deepEqual(byKey, [{ connections: 1, roundTrips: opening + 2 }, { connections: 0, roundTrips: 2 }]);
    assert.deepEqual(bySession, [{ connections: 0, roundTrips: 2 }, { connections: 0, roundTrips: 2 }]);
});

// ------------------------------------------------------------------------------------------------- the limits

test('a credential past its limit is 429 rate_limited with Retry-After, before any statement; another credential is not, and the clock brings it back', WAITS, async (t: TestContext) => {
    const limited = await startHarness();
    t.after(() => limited.close());
    // The harness's limiter is the application's own, on the harness's clock: its job state's burst, at one instant.
    const w = rows(limited);
    await w.project(PROJECT, 'owner');
    await w.space(PROJECT, 'default');
    const owner = await limited.bearerFor('owner');
    const member = await limited.bearerFor('member');
    const target = path(PROJECT, `job_${'0'.repeat(32)}`);
    const get = async (bearer: string) => {
        limited.log.clear();
        const reply = await limited.request('GET', target, { headers: { authorization: `Bearer ${bearer}` }, signal: t.signal });
        return { ...reply, statements: limited.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text)).length };
    };
    for (let i = 0; i < CREDENTIAL_LIMITS.job_state.burst; i++) assert.equal((await get(owner)).status, 404, `request ${i + 1}, within the burst`);
    const refused = await get(owner);
    assert.deepEqual([refused.status, refused.body, refused.headers.get('retry-after'), refused.statements], [429, refusal('rate_limited'), '1', 0]);
    assert.equal((await get(member)).status, 404, 'another credential, its own bucket');
    limited.clock.advance(1_000 / CREDENTIAL_LIMITS.job_state.perSecond);
    assert.equal((await get(owner)).status, 404, 'a token back on the clock');
});

test('a session\'s bearer without its client\'s key spends nothing of the session\'s limit: with another key\'s proof it spends that key\'s, and the holder\'s bucket stays whole', WAITS, async (t: TestContext) => {
    const limited = await startHarness();
    t.after(() => limited.close());
    const w = rows(limited);
    await w.project(PROJECT, 'owner');
    await w.space(PROJECT, 'default');
    await w.member(PROJECT, 'default', 'member');
    const { bearer, key } = await limited.signIn('member');
    const target = path(PROJECT, `job_${'0'.repeat(32)}`);
    const get = async (signer: HeldKey) => {
        const reply = await limited.request('GET', target, { headers: { authorization: `Bearer ${bearer}` }, proof: { key: signer }, signal: t.signal });
        return [reply.status, limited.answered.at(-1)?.outcome];
    };
    const stranger = newClientKey().privateJwk;
    for (let i = 0; i < CREDENTIAL_LIMITS.job_state.burst; i++) assert.deepEqual(await get(stranger), [401, { reason: 'client_proof_invalid' }], `another key ${i + 1}`);
    assert.deepEqual(await get(stranger), [429, { reason: 'rate_limited' }], 'another key, past its own burst');
    assert.deepEqual(await get(key), [404, { refusal: 'job_not_found' }], 'the holder, at the same instant');
});

test('a key\'s bearer without its client\'s key spends nothing of the key\'s limit: with no proof it is refused before the limit, with another key\'s proof it spends that key\'s', WAITS, async (t: TestContext) => {
    const limited = await startHarness();
    t.after(() => limited.close());
    const w = rows(limited);
    await w.project(PROJECT, 'owner');
    await w.space(PROJECT, 'default');
    const keys = apiKeyWorld(limited.scratch);
    await keys.admin(PROJECT, 'admin', 'owner');
    const key = await keyOf('admin', ['ingest'], limited);
    const target = path(PROJECT, `job_${'0'.repeat(32)}`);
    const get = async (signer: ClientKey | null) => {
        const reply = await limited.request('GET', target, { headers: { authorization: `Bearer ${key.bearer}` }, proof: signer === null ? false : { key: signer.privateJwk }, signal: t.signal });
        return [reply.status, limited.answered.at(-1)?.outcome];
    };
    // The bearer alone, past the burst: each refused before the limit, client_proof_missing.
    for (let i = 0; i <= CREDENTIAL_LIMITS.job_state.burst; i++) assert.deepEqual(await get(null), [401, { reason: 'client_proof_missing' }], `unproved ${i + 1}`);
    // Another client's key, past the burst: its own bucket, spent.
    const stranger = newClientKey();
    for (let i = 0; i < CREDENTIAL_LIMITS.job_state.burst; i++) assert.deepEqual(await get(stranger), [401, { reason: 'client_proof_invalid' }], `another key ${i + 1}`);
    assert.deepEqual(await get(stranger), [429, { reason: 'rate_limited' }], 'another key, past its own burst');
    // The holder, with its own proof, at the same instant: its bucket whole.
    assert.deepEqual(await get(key.client), [404, { refusal: 'job_not_found' }]);
});
