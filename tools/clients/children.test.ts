// What a process the CLI starts for a purpose of its own is handed of the CLI's environment
// (apps/cli/src/children.ts): the browser that `gb auth login` and `gb --admin` open on the provider's page lives on past the command,
// and whatever it runs reads its environment, so none of the credentials the CLI reads may reach it. Through a $BROWSER that records the
// environment it was handed, every such variable set in the CLI's: none handed, and the world's other variables handed, the control.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { childEnvironment, CREDENTIAL_VARIABLES } from '../../apps/cli/src/children.ts';
import { ok } from './testing/person.ts';
import { clientsWorld, REPO } from './testing/world.ts';

/** The variables of the CLI's environment its sources read that are no credential: its clock, its profile's name, and a key's app. */
const NOT_CREDENTIALS = ['GB_NOW', 'GB_PROFILE', 'GB_APP'];

/** The lines of a credentials file that name no secret: the key's id, its project and its app, and a session's person's digest. */
const FILE_METADATA = ['GB_KEY_ID', 'GB_PROJECT', 'GB_APP', 'GB_PERSON'];

/** Every module of the CLI below `dir`, its text. */
function cliModules(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? cliModules(join(dir, name)) : name.endsWith('.ts') ? [readFileSync(join(dir, name), 'utf8')] : []));
}

test('childEnvironment: the CLI\'s environment without a credential, a copy, every other variable as it was', () => {
    const env = { PATH: '/usr/bin', HOME: '/home/TEST', GB_NOW: '1', GB_PROFILE: 'default', GB_TEST_BROWSER_USER: 'person', GB_KEY_ID: 'key_TEST', ...Object.fromEntries(CREDENTIAL_VARIABLES.map((name) => [name, `TEST-${name}`])) };
    const before = { ...env };
    const handed = childEnvironment(env);
    assert.deepEqual(handed, { PATH: '/usr/bin', HOME: '/home/TEST', GB_NOW: '1', GB_PROFILE: 'default', GB_TEST_BROWSER_USER: 'person', GB_KEY_ID: 'key_TEST' });
    assert.deepEqual(env, before, 'the CLI\'s own environment untouched');
    assert.notEqual(handed, env);
    assert.deepEqual(childEnvironment({ PATH: '/usr/bin', GB_API_KEY: undefined }), { PATH: '/usr/bin' });
});

test('every variable of the CLI\'s environment its sources read, and every line of a credentials file, is a credential never handed to a child or one named as none', () => {
    const sources = cliModules(join(REPO, 'apps', 'cli', 'src'));
    const read = new Set(sources.flatMap((text) => [...text.matchAll(/\benv(?:\.|\[['"])(GB_[A-Z_]+)/g)].map((m) => m[1]!)));
    const filed = new Set(sources.flatMap((text) => [...text.matchAll(/[`'"](GB_[A-Z_]+)=/g)].map((m) => m[1]!)));
    // The positive controls: the reading finds the variables a CI hands, and the lines a credentials file holds.
    for (const name of ['GB_API_KEY', 'GB_CLIENT_KEY', 'GB_CREDENTIALS', 'GB_NOW']) assert.ok(read.has(name), `${name} read by the CLI`);
    for (const name of ['GB_API_KEY', 'GB_SESSION', 'GB_CLIENT_KEY', 'GB_LOCAL_SECRET']) assert.ok(filed.has(name), `${name} a line of a file`);
    for (const name of read) assert.ok(CREDENTIAL_VARIABLES.includes(name) || NOT_CREDENTIALS.includes(name), `${name}: a credential, or named as none`);
    for (const name of filed) assert.ok(CREDENTIAL_VARIABLES.includes(name) || FILE_METADATA.includes(name), `${name}: a secret of a file, or named as none`);
});

test('the browser the CLI opens is handed no credential of the CLI\'s environment, for gb auth login and for gb --admin; the rest of it handed, the control', async (t) => {
    const world = await clientsWorld(t);
    ok(await world.gb(world.profileArgs()), 'gb profile add');
    const records = join(world.home, 'browser-environments');
    mkdirSync(records);
    const recording = join(world.home, 'recording-browser');
    writeFileSync(recording, `#!/bin/sh\n/usr/bin/env > "${records}/$$"\nexec "${world.env().BROWSER!}" "$@"\n`, { mode: 0o700 });
    const canaries: Readonly<Record<string, string>> = {
        GB_API_KEY: 'TEST-canary-api-key', GB_CLIENT_KEY: 'TEST-canary-client-key', GB_CREDENTIALS: join(world.home, 'TEST-canary.env'),
        GB_SESSION: 'TEST-canary-session', GB_LOCAL_SECRET: 'TEST-canary-local-secret', GB_ACCOUNT_TOKEN: 'TEST-canary-account-token',
    };
    const env = { BROWSER: recording, ...canaries };
    ok(await world.gb(['auth', 'login', ...(world.keychain === null ? ['--out', join(world.home, 'session.env')] : [])], { env }), 'gb auth login');
    ok(await world.gb(['--admin', 'projects', 'create', 'TEST-project'], { env }), 'gb --admin projects create');
    const handed = readdirSync(records).map((name) => readFileSync(join(records, name), 'utf8'));
    assert.equal(handed.length, 2, 'a browser opened for each command');
    for (const text of handed) {
        const names = new Set(text.split('\n').map((line) => line.split('=')[0]));
        for (const [name, value] of Object.entries(canaries)) {
            assert.equal(names.has(name), false, `${name} handed to the browser`);
            assert.equal(text.includes(value), false, `${name}'s value handed to the browser`);
        }
        assert.ok(names.has('GB_TEST_BROWSER_USER') && names.has('HOME') && names.has('PATH'), 'the control: the rest of the environment handed');
    }
});
