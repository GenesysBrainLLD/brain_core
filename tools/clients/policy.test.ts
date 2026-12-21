// A project's policy through the CLI and the TypeScript SDK on the real core: its switches read with either session, `gb policy get`;
// set under `gb --admin policy set` and with an administrator's session, a family's exit and a name's release, each change with its audit
// line and the same change asked again with none; a family of no form refused by the core, a member by the core; outside `gb --admin`,
// the data plane's session in the SDK and an agent's key refused before any request. A host's app approved for the clear the same two
// ways, `gb --admin apps update` and updateApp, its line written and none asked again. What each answer costs is the route's
// (services/core/src/http/policyRoute.test.ts, appRoutes.test.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { generateClientKey } from '../../packages/client/src/index.ts';
import { EXIT_FAMILIES, RELEASE_FAMILIES } from '../../packages/masker-wire/src/index.ts';
import { GenesysBrainError, Secret } from '../../packages/sdk/src/index.ts';
import { ok, personMakesWorkspace } from './testing/person.ts';
import { PERSON, clientsWorld, type ClientsWorld } from './testing/world.ts';

type Policy = { readonly projectId: string; readonly families: Readonly<Record<string, string>>; readonly release: Readonly<Record<string, string>> };

/** Every family's exit, the families `forbidden` names forbidden. */
const familiesOf = (...forbidden: string[]) => Object.fromEntries(EXIT_FAMILIES.map((family) => [family, forbidden.includes(family) ? 'forbidden' : 'on_request']));

/** Each name's release, the names `released` names on request. */
const releaseOf = (...released: string[]) => Object.fromEntries(RELEASE_FAMILIES.map((family) => [family, released.includes(family) ? 'on_request' : 'forbidden']));

const codeOf = (run: { readonly stdout: string }) => (JSON.parse(run.stdout) as { code: string }).code;

/** An app's lines of its host's approval: the state before and after, the oldest first. */
const approvals = async (world: ClientsWorld, appId: string) => (await world.h.scratch.sql<Array<{ before_state: string; after_state: string }>>`
    SELECT before_state, after_state FROM core.audit_logs WHERE action = 'host_approval_changed' AND target_doc_path = ${`apps:${appId}`} ORDER BY occurred_at`)
    .map((line) => [line.before_state, line.after_state]);

/** The project's audit lines of a changed switch, an exit's or a release's. */
const lines = async (world: ClientsWorld, projectId: string) => Number((await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.audit_logs
    WHERE project_id = ${projectId} AND action IN ('exit_switch_changed', 'release_switch_changed')`)[0]!.n);

// @lesson -- red with the generated clients' table emitted before the release (tools/clients/generate.ts, packages/sdk/src/generated.ts):
// `gb policy set --release` refused by the CLI as no flag of its command, before any request. And red with the families a change required
// (packages/surface/src/schemas/keys.ts, PolicyUpdate): a release alone refused before any request, `--families '{}'` beside it to pass.
test('@lesson the policy through gb: read with the person\'s session, set under gb --admin -- a family\'s exit, a name\'s release alone -- with its audit line and asked again with none; refused by the core for a family of no form, and outside gb --admin before any request', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, person } = await personMakesWorkspace(world);
    assert.deepEqual(ok<Policy>(await world.gb(['policy', 'get'], person), 'gb policy get'), { projectId, families: familiesOf(), release: releaseOf() });
    const answered = world.h.answered.length;
    const outside = await world.gb(['policy', 'set', '--families', '{"EMAIL":"forbidden"}'], person);
    assert.deepEqual([outside.status, codeOf(outside)], [3, 'admin_session_required']);
    assert.equal(world.h.answered.length, answered, 'no request reached the core');
    assert.deepEqual(ok<Policy>(await world.gb(['--admin', 'policy', 'set', '--families', '{"EMAIL":"forbidden","PHONE":"forbidden"}']), 'gb --admin policy set'),
        { projectId, families: familiesOf('EMAIL', 'PHONE'), release: releaseOf() });
    assert.equal(await lines(world, projectId), 2);
    assert.deepEqual(ok<Policy>(await world.gb(['--admin', 'policy', 'set', '--families', '{"EMAIL":"forbidden"}']), 'gb --admin policy set, again'),
        { projectId, families: familiesOf('EMAIL', 'PHONE'), release: releaseOf() });
    assert.equal(await lines(world, projectId), 2, 'asked again, no line');
    assert.deepEqual(ok<Policy>(await world.gb(['--admin', 'policy', 'set', '--release', '{"PERSON":"on_request"}']), 'gb --admin policy set --release'),
        { projectId, families: familiesOf('EMAIL', 'PHONE'), release: releaseOf('PERSON') });
    assert.equal(await lines(world, projectId), 3, 'a release, its line');
    assert.deepEqual(ok<Policy>(await world.gb(['--admin', 'policy', 'get']), 'gb --admin policy get'), { projectId, families: familiesOf('EMAIL', 'PHONE'), release: releaseOf('PERSON') });
    const unknown = await world.gb(['--admin', 'policy', 'set', '--families', '{"NAME":"forbidden"}']);
    assert.deepEqual([unknown.status, codeOf(unknown)], [2, 'invalid_request'], 'a family of no form');
    const unreleased = await world.gb(['--admin', 'policy', 'set', '--release', '{"EMAIL":"on_request"}']);
    assert.deepEqual([unreleased.status, codeOf(unreleased)], [2, 'invalid_request'], 'a release of a family that is no name\'s');
    assert.equal(await lines(world, projectId), 3, 'nothing written');
});

test('the policy through the TypeScript SDK: read and set under an administrator\'s session, read under the data plane\'s; a member refused by the core; the data plane\'s change and an agent\'s key refused before any request', async (t) => {
    const world = await clientsWorld(t);
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    const admin = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' });
    const { projectId } = await admin.createProject({ name: 'TEST-project' });
    const { spaceId } = await admin.createSpace({ projectId, name: 'notes' });
    assert.deepEqual(await admin.getPolicy({ projectId }), { projectId, families: familiesOf(), release: releaseOf() });
    assert.deepEqual(await admin.putPolicy({ projectId, families: { DOB: 'forbidden', AMOUNT: 'forbidden' }, release: { LOCATION: 'on_request' } }),
        { projectId, families: familiesOf('AMOUNT', 'DOB'), release: releaseOf('LOCATION') });
    assert.equal(await lines(world, projectId), 3);
    const signedIn = await world.h.signIn(PERSON);
    const data = world.sdk({ kind: 'session', bearer: signedIn.bearer, clientKey: signedIn.key, use: 'data' });
    assert.deepEqual(await data.getPolicy({ projectId }), { projectId, families: familiesOf('AMOUNT', 'DOB'), release: releaseOf('LOCATION') }, 'the data plane\'s session reads it');
    const refusedBy = (code: string) => (error: unknown) => error instanceof GenesysBrainError && error.code === code;
    await admin.addMember({ projectId, spaceId, subject: 'sdk-member' });
    const member = await world.h.signIn('sdk-member', { use: 'admin' });
    await assert.rejects(world.sdk({ kind: 'session', bearer: member.bearer, clientKey: member.key, use: 'admin' }).putPolicy({ projectId, families: { DOB: 'on_request' } }),
        refusedBy('operation_not_permitted'), 'a member');
    const answered = world.h.answered.length;
    await assert.rejects(data.putPolicy({ projectId, families: { DOB: 'on_request' } }), refusedBy('admin_session_required'));
    const agent = { kind: 'apiKey' as const, bearer: new Secret(`gbk_TEST${randomBytes(30).toString('base64url')}`), clientKey: await generateClientKey() };
    await assert.rejects(world.sdk(agent).getPolicy({ projectId }), refusedBy('key_not_accepted'));
    assert.equal(world.h.answered.length, answered, 'no request reached the core');
    assert.equal(await lines(world, projectId), 3, 'nothing written');
});

test('a host\'s app approved for the clear through gb --admin apps update and the TypeScript SDK\'s updateApp: approved, its line; asked again, none; taken back, its line; an agent\'s app refused by the core', async (t) => {
    const world = await clientsWorld(t);
    const { projectId } = await personMakesWorkspace(world);
    const host = ok<{ appId: string; approval: string }>(await world.gb(['--admin', 'apps', 'create', 'TEST-host', '--kind', 'mcp_client', '--mcp-client-id',
        'https://host.suite.example/client.json', '--project', projectId]), 'gb --admin apps create');
    assert.equal(host.approval, 'unverified');
    const approved = ok<{ approval: string }>(await world.gb(['--admin', 'apps', 'update', host.appId, '--if-match', '*', '--approval', 'approved', '--project', projectId]),
        'gb --admin apps update --approval approved');
    assert.equal(approved.approval, 'approved');
    ok(await world.gb(['--admin', 'apps', 'update', host.appId, '--if-match', '*', '--approval', 'approved', '--project', projectId]), 'asked again');
    assert.deepEqual(await approvals(world, host.appId), [['unverified', 'approved']]);
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    const admin = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' });
    const back = await admin.updateApp({ projectId, appId: host.appId, ifMatch: '*', approval: 'unverified' });
    assert.equal((back as { approval: string }).approval, 'unverified');
    assert.deepEqual(await approvals(world, host.appId), [['unverified', 'approved'], ['approved', 'unverified']]);
    const agent = await admin.createApp({ projectId, name: 'TEST-agent-two', kind: 'agent' });
    await assert.rejects(admin.updateApp({ projectId, appId: (agent as { appId: string }).appId, ifMatch: '*', approval: 'approved' }),
        (error: unknown) => error instanceof GenesysBrainError && error.code === 'invalid_request', 'an agent has no host');
});
