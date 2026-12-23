// What the clients cost: a client adds no request to an operation. Each step of the agent's scenario through the CLI, counted on the
// socket -- the core's requests, the provider's (its discovery document among them, one a sign-in), the browser's, and on the relay
// the statements, the round trips and the connections, with the masker's calls -- makes the operation's own requests and only these
// besides, each with its reason: the core's description read before a sign-in, which names the account service where there is one; the
// administrator's session minted and closed around an administrator's command; and the masker's
// certificates read before the first seal, once: a later run seals to the ones the CLI kept, verified again. And the costs, through
// the clients: the sealed ingest 2 statements, 4 round trips and 1 call to the masker; a job's state 1 statement and 2 round trips; a
// key 0 more than a session; the issue of a key 5 statements and 8 round trips, the CLI's run of it the exchange's and the logout's
// statements more and nothing else; an edge credential, `gb auth edge-token`, 1 statement and 2 round trips, the reply's encryption
// no request more.
// Warm: a first request opens the connections the pool keeps.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateClientKey } from '../../packages/client/src/index.ts';
import { Secret, type Credential } from '../../packages/sdk/src/index.ts';
import { ok } from './testing/person.ts';
import { PERSON, clientsWorld, type ClientsWorld } from './testing/world.ts';

type Cost = {
    readonly core: readonly string[];
    readonly provider: { readonly discovery: number; readonly authorize: number; readonly login: number; readonly token: number };
    readonly browser: number;
    readonly statements: number;
    readonly roundTrips: number;
    readonly connections: number;
    readonly mask: number;
};

const statements = (world: ClientsWorld) => world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text));
const browserRuns = (world: ClientsWorld) => {
    try {
        return readFileSync(world.browserLog, 'utf8').split('\n').filter((line) => line.endsWith('/authorize')).length;
    } catch {
        return 0;
    }
};

/** What `step` cost, on the socket and on the relay: each request the core answered, by its method and its path's shape. */
async function costOf<T>(world: ClientsWorld, step: () => Promise<T>): Promise<{ readonly value: T; readonly cost: Cost }> {
    const relay = world.h.relay!;
    const before = relay.counts();
    world.h.log.clear();
    const answered = world.h.answered.length;
    const at = {
        discovery: world.provider.discoveries(), authorize: world.provider.authorizations.length, login: world.provider.logins(), token: world.provider.exchanges(),
        browser: browserRuns(world), mask: world.calls.mask,
    };
    const value = await step();
    const after = relay.counts();
    const core = world.h.answered.slice(answered).map((a) => `${a.method} ${(a.path ?? '?').replace(/\/(prj|space|app|key|job)_[A-Za-z0-9]+/g, '/{$1}')}`);
    return {
        value,
        cost: {
            core,
            provider: {
                discovery: world.provider.discoveries() - at.discovery, authorize: world.provider.authorizations.length - at.authorize,
                login: world.provider.logins() - at.login, token: world.provider.exchanges() - at.token,
            },
            browser: browserRuns(world) - at.browser,
            statements: statements(world).length,
            roundTrips: after.roundTrips - before.roundTrips,
            connections: after.connections - before.connections,
            mask: world.calls.mask - at.mask,
        },
    };
}

const ADMIN_FRAME = ['POST /v1/sessions', 'DELETE /v1/sessions/current'];

test('each step of the agent\'s scenario through the CLI makes its operation\'s requests and, besides them, only those it has a reason for', async (t) => {
    const world = await clientsWorld(t);
    const keychain = world.keychain !== null;
    const credentials = join(world.home, 'agent.env');
    const agent = keychain ? {} : { env: { GB_CREDENTIALS: credentials } };
    // Warm: the pool's connections opened by a request before the first counted one.
    await world.h.signIn(PERSON);
    const steps: Array<{ readonly step: string; readonly cost: Cost }> = [];
    const run = async <T>(step: string, args: string[], options: Parameters<ClientsWorld['gb']>[1] = {}) => {
        const { value, cost } = await costOf(world, () => world.gb(args, options));
        steps.push({ step, cost });
        return ok<T>(value, step);
    };
    await run('gb profile add', world.profileArgs());
    await run('gb auth login', ['auth', 'login', ...(keychain ? [] : ['--out', join(world.home, 'session.env')])]);
    await run('gb auth edge-token', ['auth', 'edge-token', ...(keychain ? [] : ['--out', join(world.home, 'edge.header')])], keychain ? {} : { env: { GB_CREDENTIALS: join(world.home, 'session.env') } });
    const { projectId } = await run<{ projectId: string }>('gb --admin projects create', ['--admin', 'projects', 'create', 'TEST-project']);
    const { spaceId } = await run<{ spaceId: string }>('gb --admin spaces create', ['--admin', 'spaces', 'create', 'notes', '--project', projectId]);
    const { appId } = await run<{ appId: string }>('gb --admin apps create', ['--admin', 'apps', 'create', 'TEST-agent', '--kind', 'agent', '--project', projectId]);
    await run('gb init', ['init', '--project', projectId, '--app', appId, '--space', spaceId]);
    await run('gb --admin auth status', ['--admin', 'auth', 'status']);
    await run('gb --admin keys create', ['--admin', 'keys', 'create', '--operations', 'ingest', ...(keychain ? [] : ['--out', credentials])]);
    const worker = await world.worker(t);
    const accepted = await run<{ jobId: string }>('gb memories ingest', ['memories', 'ingest', '--content', 'TEST: Ada met Charles in London.'], agent);
    await run('gb memories ingest, again', ['memories', 'ingest', '--content', 'TEST: Ada met Charles in Paris.'], agent);
    await worker.ended(2);
    await run('gb jobs get --wait', ['jobs', 'get', accepted.jobId, '--wait'], agent);
    await run('gb jobs get --fields state', ['jobs', 'get', accepted.jobId, '--fields', 'state'], agent);
    await run('gb auth status', ['auth', 'status'], agent);
    t.diagnostic(`costs ${JSON.stringify(steps)}`);

    const of = (step: string) => steps.find((s) => s.step === step)!.cost;
    const silent = { discovery: 1, authorize: 1, login: 0, token: 1 };
    assert.deepEqual(of('gb profile add').core, []);
    assert.deepEqual(of('gb init').core, []);
    assert.deepEqual([of('gb auth login').core, of('gb auth login').provider, of('gb auth login').browser], [['GET /v1/openapi.json', 'POST /v1/sessions'], { discovery: 1, authorize: 1, login: 1, token: 1 }, 1],
        'the core\'s description read first, which says whether the sign-in is for an account service too');
    for (const [step, own] of [['gb --admin projects create', 'POST /v1/projects'], ['gb --admin spaces create', 'POST /v1/projects/{prj}/spaces'],
        ['gb --admin apps create', 'POST /v1/projects/{prj}/apps'], ['gb --admin auth status', 'GET /v1/credentials/current'], ['gb --admin keys create', 'POST /v1/projects/{prj}/keys']] as const) {
        assert.deepEqual(of(step).core, [ADMIN_FRAME[0], own, ADMIN_FRAME[1]], `${step}: its operation inside the administrator's session's mint and close`);
        assert.deepEqual([of(step).provider, of(step).browser], [silent, 1], `${step}: a flow the provider's session answers, no login`);
    }
    // An edge credential: its one request, 1 statement and 2 round trips, the reply encrypted for the key the CLI minted at no cost more.
    assert.deepEqual([of('gb auth edge-token').core, of('gb auth edge-token').statements, of('gb auth edge-token').roundTrips, of('gb auth edge-token').mask],
        [['POST /v1/edge-tokens'], 1, 2, 0]);
    for (const step of ['gb auth edge-token', 'gb memories ingest', 'gb memories ingest, again', 'gb jobs get --wait', 'gb jobs get --fields state', 'gb auth status']) {
        assert.deepEqual([of(step).provider, of(step).browser], [{ discovery: 0, authorize: 0, login: 0, token: 0 }, 0], `${step}: the agent's run, no provider and no browser`);
    }
    // The sealed ingest: the certificates read before the first seal, then the operation at its own cost; the next run seals to
    // the certificates the first kept, verified again, and makes the operation's request alone.
    assert.deepEqual(of('gb memories ingest').core, ['GET /v1/masker/certificates', 'POST /v1/projects/{prj}/spaces/{space}/memories']);
    assert.deepEqual(of('gb memories ingest, again').core, ['POST /v1/projects/{prj}/spaces/{space}/memories']);
    for (const step of ['gb memories ingest', 'gb memories ingest, again']) {
        assert.deepEqual([of(step).statements, of(step).roundTrips, of(step).mask], [2, 4, 1], step);
    }
    // A job's state: one request, 1 statement and 2 round trips, with a key; --wait on a job already ended reads once.
    for (const step of ['gb jobs get --fields state', 'gb jobs get --wait']) {
        assert.deepEqual([of(step).core, of(step).statements, of(step).roundTrips], [['GET /v1/projects/{prj}/jobs/{job}'], 1, 2], step);
    }
    // The issue of a key: 5 statements and 8 round trips of its own, the administrator's frame's besides, as auth status measures it.
    const frame = { statements: of('gb --admin auth status').statements - of('gb auth status').statements, roundTrips: of('gb --admin auth status').roundTrips - of('gb auth status').roundTrips };
    assert.deepEqual([of('gb --admin keys create').statements - frame.statements, of('gb --admin keys create').roundTrips - frame.roundTrips], [5, 8]);
    for (const { step, cost } of steps) assert.equal(cost.connections, 0, `${step}: no new connection to the database`);
});

test('the costs through the TypeScript SDK: the sealed ingest, a job\'s state with a key and with a session, the issue of a key', async (t) => {
    const world = await clientsWorld(t);
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    const admin = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' });
    const project = await admin.createProject({ name: 'TEST-project' });
    const space = await admin.createSpace({ projectId: project.projectId, name: 'notes' });
    const app = await admin.createApp({ projectId: project.projectId, name: 'TEST-agent', kind: 'agent' });
    if (!('appId' in app)) throw new Error('a dry run where an app was asked');
    const appId = String(app.appId);
    const issueKey = async () => admin.createKey({ projectId: project.projectId, appId, spaces: [space.spaceId], operations: ['ingest'], clientKey: await generateClientKey() });
    await issueKey();
    const issue = await costOf(world, issueKey);
    assert.deepEqual([issue.cost.core, issue.cost.statements, issue.cost.roundTrips], [['POST /v1/projects/{prj}/keys'], 5, 8], 'the issue of a key');
    const agentKey = await generateClientKey();
    const issued = await admin.createKey({ projectId: project.projectId, appId, spaces: [space.spaceId], operations: ['ingest'], clientKey: agentKey });
    if (!('apiKey' in issued) || !(issued.apiKey instanceof Secret)) throw new Error('no secret in the issue');
    const agent = world.sdk({ kind: 'apiKey', bearer: issued.apiKey, clientKey: agentKey } satisfies Credential);
    const content = 'TEST: Ada met Charles in London.';
    await agent.ingestMemory({ projectId: project.projectId, spaceId: space.spaceId, content });
    const ingest = await costOf(world, () => agent.ingestMemory({ projectId: project.projectId, spaceId: space.spaceId, content }));
    assert.deepEqual([ingest.cost.core, ingest.cost.statements, ingest.cost.roundTrips, ingest.cost.mask], [['POST /v1/projects/{prj}/spaces/{space}/memories'], 2, 4, 1],
        'the sealed ingest, the certificates read once already by this client');
    const byKey = await costOf(world, () => agent.getJob({ projectId: project.projectId, jobId: ingest.value.jobId, fields: 'state' }));
    const data = await world.h.signIn(PERSON);
    const bySession = await costOf(world, () => world.sdk({ kind: 'session', bearer: data.bearer, clientKey: data.key, use: 'data' })
        .getJob({ projectId: project.projectId, jobId: ingest.value.jobId, fields: 'state' }));
    assert.deepEqual([byKey.cost.core, byKey.cost.statements, byKey.cost.roundTrips], [['GET /v1/projects/{prj}/jobs/{job}'], 1, 2], 'a job\'s state with a key');
    assert.deepEqual([bySession.cost.statements, bySession.cost.roundTrips], [byKey.cost.statements, byKey.cost.roundTrips], 'a key 0 more than a session');
    t.diagnostic(`costs ${JSON.stringify({ issue: issue.cost, ingest: ingest.cost, byKey: byKey.cost, bySession: bySession.cost })}`);
});
