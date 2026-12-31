// The agent's scenario, end to end through the
// CLI, on the real core and the real tables, the masker's real server and the worker (tools/clients/testing/world.ts). A person signs
// in once, at the provider, through the browser the CLI opens; makes a project, a Space, an app and a key for the agent, each under
// `gb --admin`, whose flows the provider's session answers without a login; and from then on the agent works alone: it ingests,
// sealed, with the key, and follows its job to its end, with no browser and no secret in anything it reads.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { clientsWorld } from './testing/world.ts';

const SECRET_FORMS = /gb[ske]_[A-Za-z0-9_-]{20,}/;

test('a person signs in once and makes a project, an app and a key; the agent then ingests sealed and reads its job, with no browser and no secret in its output', async (t) => {
    const world = await clientsWorld(t);
    const profile = await world.gb(world.profileArgs());
    assert.equal(profile.status, 0, profile.stdout + profile.stderr);

    // Where the system has no keychain the suite can make (the CI's runners), each secret goes to a file at 0600 the agent's runs name.
    const keychain = world.keychain !== null;
    const login = await world.gb(['auth', 'login', ...(keychain ? [] : ['--out', join(world.home, 'session.env')])]);
    assert.equal(login.status, 0, login.stdout + login.stderr);
    const session = JSON.parse(login.stdout) as Record<string, unknown>;
    assert.equal(session.use, 'data');
    assert.equal((session.stored as { kind: string }).kind, keychain ? 'keychain' : 'file-0600');
    assert.doesNotMatch(login.stdout + login.stderr, SECRET_FORMS);
    assert.equal(world.provider.logins(), 1);

    const project = await world.gb(['--admin', 'projects', 'create', 'TEST-project']);
    assert.equal(project.status, 0, project.stdout + project.stderr);
    const projectId = (JSON.parse(project.stdout) as { projectId: string }).projectId;
    assert.match(projectId, /^prj_[a-f0-9]{24}$/);
    assert.equal(world.provider.logins(), 1, 'the administrator\'s flow is silent: the provider\'s session answers it');
    const space = await world.gb(['--admin', 'spaces', 'create', 'notes', '--project', projectId]);
    assert.equal(space.status, 0, space.stdout + space.stderr);
    const spaceId = (JSON.parse(space.stdout) as { spaceId: string }).spaceId;
    const app = await world.gb(['--admin', 'apps', 'create', 'TEST-agent', '--kind', 'agent', '--project', projectId]);
    assert.equal(app.status, 0, app.stdout + app.stderr);
    const appId = (JSON.parse(app.stdout) as { appId: string }).appId;
    const init = await world.gb(['init', '--project', projectId, '--app', appId, '--space', spaceId]);
    assert.equal(init.status, 0, init.stdout + init.stderr);
    const credentials = join(world.home, 'agent.env');
    const key = await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', ...(keychain ? [] : ['--out', credentials])]);
    assert.equal(key.status, 0, key.stdout + key.stderr);
    const issued = JSON.parse(key.stdout) as Record<string, unknown>;
    assert.equal(issued.appId, appId);
    assert.deepEqual(issued.spaces, [spaceId]);
    assert.equal(issued.secretShown, true);
    assert.equal(issued.apiKey, undefined, 'the projection omits the secret');
    assert.doesNotMatch(key.stdout + key.stderr, SECRET_FORMS);
    assert.equal(world.provider.logins(), 1, 'one login, every later flow silent');
    const browsed = readFileSync(world.browserLog, 'utf8');

    // The agent, from here on alone: no browser, no flag the manifest gives; its key the keychain's, or the file's a CI is given.
    const agent = keychain ? {} : { env: { GB_CREDENTIALS: credentials } };
    const worker = await world.worker(t);
    const ingest = await world.gb(['memories', 'ingest', '--file', '-'], { ...agent, stdin: 'Met Ada Lovelace in London about the TEST engine.' });
    assert.equal(ingest.status, 0, ingest.stdout + ingest.stderr);
    const accepted = JSON.parse(ingest.stdout) as { jobId: string; state: string; status: string };
    assert.equal(accepted.status, 'Accepted');
    await worker.ended(1);
    const job = await world.gb(['jobs', 'get', accepted.jobId, '--wait'], agent);
    assert.equal(job.status, 0, job.stdout + job.stderr);
    assert.equal((JSON.parse(job.stdout) as { state: string }).state, 'succeeded');
    const state = await world.gb(['jobs', 'get', accepted.jobId, '--fields', 'state'], agent);
    assert.deepEqual(JSON.parse(state.stdout), { jobId: accepted.jobId, state: 'succeeded' });
    for (const run of [ingest, job, state]) assert.doesNotMatch(run.stdout + run.stderr, SECRET_FORMS);
    assert.equal(readFileSync(world.browserLog, 'utf8'), browsed, 'no browser opened in the agent\'s run');
    assert.equal(world.provider.authorizations.length, keychain ? 2 : 5, 'the person\'s sign-in, and the administrator\'s: one where a keychain keeps it, one a command where none does');
    assert.ok(existsSync(world.browserLog));
});
