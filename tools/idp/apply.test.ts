// What tools/idp/apply.ts takes of its environment (settings.ts), and what it does with a setting it cannot use. The core's origin decides
// where a person's code goes, so a deployment must say it, one exact origin; a TEST realm may leave it out, and the environment CI's live
// job gives the script, read off the workflow, is enough for it. A refusal names the setting, never its value, before anything is asked of
// the instance.

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { join } from 'node:path';
import { test } from 'node:test';
import { workflowJobs } from '../tests/testing/workflow.ts';
import { SettingRefused, TEST_CORE_ORIGIN, readApplySettings } from './settings.ts';

const ORIGIN = 'GENESYSBRAIN_IDP_CORE_ORIGIN';
/** A deployment's environment, whole. */
const DEPLOYMENT: Readonly<Record<string, string>> = {
    GENESYSBRAIN_IDP_URL: 'https://provider.example.test', GENESYSBRAIN_IDP_REALM: 'genesysbrain', GENESYSBRAIN_IDP_ADMIN_USERNAME: 'TEST-admin',
    GENESYSBRAIN_IDP_ADMIN_PASSWORD: 'TEST-password', GENESYSBRAIN_IDP_CORE_CLIENT_SECRET: 'TEST-core-secret', [ORIGIN]: 'https://core.example.test',
};
const TEST_REALM = { ...DEPLOYMENT, GENESYSBRAIN_IDP_TEST_CLIENTS: '1', GENESYSBRAIN_IDP_TEST_CLIENT_SECRET: 'TEST-test-secret' };
const without = (environment: Readonly<Record<string, string>>, name: string): Record<string, string> => Object.fromEntries(Object.entries(environment).filter(([held]) => held !== name));

/** Held to a refusal that names `name` and holds none of the environment's values. */
function refused(environment: Readonly<Record<string, string>>, name: string, why: RegExp): void {
    assert.throws(() => readApplySettings(environment), (error: unknown) => {
        assert.ok(error instanceof SettingRefused, String(error));
        assert.ok(error.message.startsWith(`${name} `) && why.test(error.message), error.message);
        for (const value of Object.values(environment)) assert.ok(value.length < 3 || !error.message.includes(value), `a value in: ${error.message}`);
        return true;
    });
}

test('a deployment\'s realm is made with every setting said, the core\'s origin among them; each one missing or empty is refused by its name', () => {
    assert.deepEqual(readApplySettings(DEPLOYMENT), {
        instance: { url: 'https://provider.example.test', realm: 'genesysbrain', adminUsername: 'TEST-admin', adminPassword: 'TEST-password' },
        realm: { coreSecret: 'TEST-core-secret', coreOrigin: 'https://core.example.test', testSecret: null },
    });
    for (const name of Object.keys(DEPLOYMENT)) {
        for (const environment of [without(DEPLOYMENT, name), { ...DEPLOYMENT, [name]: '' }]) refused(environment, name, /is required/);
    }
    // Only `1` makes a realm a TEST one: any other value leaves it a deployment's, its origin required.
    for (const said of ['0', 'true', '']) refused({ ...without(DEPLOYMENT, ORIGIN), GENESYSBRAIN_IDP_TEST_CLIENTS: said }, ORIGIN, /is required/);
    for (const url of ['http://provider.example.test', 'not a url']) refused({ ...DEPLOYMENT, GENESYSBRAIN_IDP_URL: url }, 'GENESYSBRAIN_IDP_URL', /must be https/);
});

test('a TEST realm takes the origin it is told, or one under a name reserved for tests; its TEST clients\' secret it must be told', () => {
    assert.deepEqual(readApplySettings(TEST_REALM).realm, { coreSecret: 'TEST-core-secret', coreOrigin: 'https://core.example.test', testSecret: 'TEST-test-secret' });
    for (const environment of [without(TEST_REALM, ORIGIN), { ...TEST_REALM, [ORIGIN]: '' }]) assert.equal(readApplySettings(environment).realm.coreOrigin, TEST_CORE_ORIGIN);
    assert.ok(new URL(TEST_CORE_ORIGIN).hostname.endsWith('.test'), 'reserved by RFC 6761: nobody can register it');
    refused(without(TEST_REALM, 'GENESYSBRAIN_IDP_TEST_CLIENT_SECRET'), 'GENESYSBRAIN_IDP_TEST_CLIENT_SECRET', /is required/);
});

test('the core\'s origin is one https origin as the core writes its own, or it is refused, on a TEST realm too: a path, a user, a wildcard, a query, another spelling', () => {
    for (const origin of ['https://core.example.test', 'https://core.example.test:8443', 'https://127.0.0.1:8443']) {
        assert.equal(readApplySettings({ ...DEPLOYMENT, [ORIGIN]: origin }).realm.coreOrigin, origin);
    }
    const wrong: ReadonlyArray<readonly [origin: string, why: RegExp]> = [
        ['http://core.example.test', /its scheme is not https/], ['https://core.example.test/api', /it holds a path/], ['https://core.example.test/oauth/callback', /it holds a path/],
        ['https://core.example.test/', /canonical form/], ['https://someone@core.example.test', /it holds a userinfo/], ['https://someone:word@core.example.test', /it holds a userinfo/],
        ['https://*.example.test', /it holds a wildcard/], ['https://core.example.test/*', /it holds a wildcard/], ['*', /it holds a wildcard/], ['https://core.example.test?a=b', /it holds a query/],
        ['https://core.example.test#a', /it holds a fragment/], ['https://CORE.example.test', /canonical form/], ['https://core.example.test:443', /canonical form/],
        ['https://core.example.test.', /its host ends in a dot/], [' https://core.example.test', /canonical form/], ['https://core.example.test,https://other.example.test', /does not parse|canonical form/],
        ['core.example.test', /does not parse/],
    ];
    for (const environment of [DEPLOYMENT, TEST_REALM]) {
        for (const [origin, why] of wrong) refused({ ...environment, [ORIGIN]: origin }, ORIGIN, why);
    }
});

test('the environment CI\'s live job gives the script is enough for it, and makes a TEST realm', () => {
    const job = workflowJobs(readFileSync(join(import.meta.dirname, '../../.github/workflows/ci.yml'), 'utf8')).get('idp-live') ?? [];
    const given = Object.fromEntries(job.flatMap((line) => {
        const [, name, value = ''] = /^ +(GENESYSBRAIN_IDP_[A-Z_]+): '?([^']*)'?$/.exec(line) ?? [];
        return name === undefined ? [] : [[name, value.startsWith('${{') ? `TEST-${name}` : value]];
    }));
    assert.ok(given.GENESYSBRAIN_IDP_URL !== undefined && given.GENESYSBRAIN_IDP_CORE_CLIENT_SECRET !== undefined, 'the job\'s own names are read');
    const { realm } = readApplySettings(given);
    assert.deepEqual([realm.testSecret, realm.coreOrigin], ['TEST-GENESYSBRAIN_IDP_TEST_CLIENT_SECRET', given[ORIGIN] ?? TEST_CORE_ORIGIN]);
});

test('the script ends on a setting it cannot use, 2 its status, the setting named and no value of it, before it asks the instance anything', async () => {
    let reached = 0;
    const server = createServer((socket) => { reached += 1; socket.destroy(); });
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    const instance = { GENESYSBRAIN_IDP_URL: `https://127.0.0.1:${(server.address() as AddressInfo).port}` };
    const ran = (environment: Readonly<Record<string, string>>) => new Promise<{ readonly status: unknown; readonly stdout: string; readonly stderr: string }>((resolve) => {
        execFile(process.execPath, [join(import.meta.dirname, 'apply.ts')], { env: { PATH: process.env.PATH, TZ: 'UTC', ...environment, ...instance } },
            (error, stdout, stderr) => resolve({ status: error === null ? 0 : error.code, stdout, stderr }));
    });
    try {
        assert.deepEqual(await ran(without(DEPLOYMENT, ORIGIN)), { status: 2, stdout: '', stderr: `tools/idp/apply.ts: ${ORIGIN} is required (deploy/README.md, section 1)\n` });
        const wrong = await ran({ ...DEPLOYMENT, [ORIGIN]: 'https://someone:word@core.example.test' });
        assert.deepEqual([wrong.status, wrong.stdout, wrong.stderr.includes(ORIGIN), wrong.stderr.includes('word')], [2, '', true, false]);
        assert.equal(reached, 0);
        const { status, stdout } = await ran(DEPLOYMENT);
        assert.deepEqual([status, stdout, reached > 0], [1, '', true], 'the control: told all of it, the script asks the instance, which hangs up');
    } finally {
        server.close();
    }
});
