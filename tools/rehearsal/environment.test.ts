// The rehearsal's settings (environment.ts): a whole environment read, the names given an address among it, none where that setting is
// unset or empty; each setting missing or wrong refused by its name, every one at once; a secret's file open to others, a program its
// user may not run, and a folder in its place, refused; caps no run could end under refused; and a clean-up's, which takes the folder of
// the run it cleans up after where a run takes one not there yet.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { LEAST, LEDGER_FILE, SETTINGS, SettingsRefused, settingsOf } from './environment.ts';

function environmentOf(t: TestContext): { readonly folder: string; readonly env: NodeJS.ProcessEnv } {
    const folder = mkdtempSync(join(tmpdir(), 'rehearsal-settings-'));
    t.after(() => rmSync(folder, { recursive: true, force: true }));
    writeFileSync(join(folder, 'anchor.json'), '{"principal":{},"recovery":{}}');
    writeFileSync(join(folder, 'ca.pem'), 'TEST');
    writeFileSync(join(folder, 'secret'), 'TEST\n', { mode: 0o600 });
    for (const program of ['python', 'audit']) writeFileSync(join(folder, program), '', { mode: 0o700 });
    return {
        folder,
        env: {
            [SETTINGS.core]: 'https://core.example.invalid', [SETTINGS.edge]: 'https://mcp.example.invalid:8443', [SETTINGS.environment]: 'dev',
            [SETTINGS.anchor]: join(folder, 'anchor.json'), [SETTINGS.issuer]: 'https://id.example.invalid/auth/realms/r', [SETTINGS.appClient]: 'app',
            [SETTINGS.issuerClient]: 'TEST-people', [SETTINGS.issuerSecretFile]: join(folder, 'secret'), [SETTINGS.mcpClient]: 'https://host.example.invalid/client.json',
            [SETTINGS.counter]: 'http://127.0.0.1:19090', [SETTINGS.capModel]: '120', [SETTINGS.capVectors]: '80', [SETTINGS.python]: join(folder, 'python'),
            [SETTINGS.out]: join(folder, 'out'), [SETTINGS.audit]: join(folder, 'audit'),
        },
    };
}

/** The settings `env` is refused by, by their names, each once for each thing wrong with it. */
function refusedIn(env: NodeJS.ProcessEnv, cleaning = false): readonly string[] {
    try {
        settingsOf(env, cleaning);
        return [];
    } catch (e) {
        if (!(e instanceof SettingsRefused)) throw e;
        return e.problems.map((problem) => problem.split(/[: ]/)[0] as string);
    }
}

test('a whole environment is read, an installation of public names and one with a certificate authority of its own', (t) => {
    const { folder, env } = environmentOf(t);
    const settings = settingsOf(env);
    assert.deepEqual([settings.core, settings.edge, settings.caps, settings.caFile, settings.audit, settings.anchor],
        ['https://core.example.invalid', 'https://mcp.example.invalid:8443', { model: 120, vectors: 80 }, null, join(folder, 'audit'), { principal: {}, recovery: {} }]);
    assert.equal(settingsOf({ ...env, [SETTINGS.ca]: join(folder, 'ca.pem') }).caFile, join(folder, 'ca.pem'));
    assert.equal(settingsOf({ ...env, [SETTINGS.ca]: '' }).caFile, null);
    assert.deepEqual([settings.hosts, settingsOf({ ...env, [SETTINGS.hosts]: '' }).hosts], [new Map(), new Map()], 'no names given an address, unset or empty');
    assert.deepEqual(settingsOf({ ...env, [SETTINGS.hosts]: 'Core.Example.Invalid=192.0.2.10,mcp-2.example.invalid=2001:db8::1,id=127.0.0.1' }).hosts,
        new Map([['core.example.invalid', '192.0.2.10'], ['mcp-2.example.invalid', '2001:db8::1'], ['id', '127.0.0.1']]), 'each name in lower case');
    for (const [name, value] of [[SETTINGS.counter, 'https://counter.example.invalid'], [SETTINGS.counter, 'http://localhost:9090'], [SETTINGS.issuer, 'https://id.example.invalid/realms/r'], [SETTINGS.capModel, String(LEAST.model)],
        [SETTINGS.hosts, `${'c.'.repeat(123)}invalid=192.0.2.10`], [SETTINGS.hosts, `${'c'.repeat(63)}.example.invalid=::1`]] as const) {
        assert.deepEqual(refusedIn({ ...env, [name]: value }), [], `${name}=${value}`);
    }
});

test('each setting missing is refused by its name, every one at once', (t) => {
    const { env } = environmentOf(t);
    for (const name of Object.values(SETTINGS).filter((n) => n !== SETTINGS.ca && n !== SETTINGS.hosts)) {
        assert.deepEqual(refusedIn({ ...env, [name]: undefined }), [name]);
        assert.deepEqual(refusedIn({ ...env, [name]: '' }), [name]);
    }
    assert.deepEqual([...refusedIn({})].sort(), Object.values(SETTINGS).filter((n) => n !== SETTINGS.ca && n !== SETTINGS.hosts).sort());
});

test('each setting of another form is refused by its name alone, and what it held is not said', (t) => {
    const { folder, env } = environmentOf(t);
    writeFileSync(join(folder, 'broken.json'), '{');
    for (const [name, value] of [
        [SETTINGS.core, 'https://core.example.invalid/v1'], [SETTINGS.core, 'http://core.example.invalid'], [SETTINGS.core, 'https://core.example.invalid/'], [SETTINGS.core, 'https://user@core.example.invalid'],
        [SETTINGS.edge, 'http://mcp.example.invalid'], [SETTINGS.environment, 'production'], [SETTINGS.anchor, 'anchor.json'], [SETTINGS.anchor, join(folder, 'none.json')], [SETTINGS.anchor, folder],
        [SETTINGS.anchor, join(folder, 'broken.json')], [SETTINGS.ca, join(folder, 'none.pem')], [SETTINGS.issuer, 'https://id.example.invalid/'], [SETTINGS.issuer, 'http://id.example.invalid/realms/r'],
        [SETTINGS.issuer, 'https://id.example.invalid/realms/r/'], [SETTINGS.issuer, 'https://id.example.invalid/realms/r?x=1'],
        [SETTINGS.issuer, 'https://ID.example.invalid/realms/r'], [SETTINGS.issuer, 'https://id.example.invalid/a/../realms/r'], [SETTINGS.issuer, 'https://id example.invalid/realms/r'],
        [SETTINGS.mcpClient, 'http://host.example.invalid/c.json'], [SETTINGS.mcpClient, 'https://host.example.invalid'],
        [SETTINGS.counter, 'http://127.0.0.1:19090/counts'], [SETTINGS.counter, 'http://counter.example.invalid:9090'], [SETTINGS.counter, 'http://127.0.0.1:99999'], [SETTINGS.capModel, '1e3'], [SETTINGS.capModel, '0'],
        [SETTINGS.capModel, String(LEAST.model - 1)], [SETTINGS.capVectors, String(LEAST.vectors - 1)], [SETTINGS.capVectors, '-80'], [SETTINGS.capVectors, '8'.repeat(20)], [SETTINGS.python, 'python'], [SETTINGS.python, folder],
        [SETTINGS.audit, 'kubectl exec audit'], [SETTINGS.issuerSecretFile, folder], [SETTINGS.out, folder], [SETTINGS.out, 'out'],
    ] as const) assert.deepEqual(refusedIn({ ...env, [name]: value }), [name], `${name}=${value}`);
    const here = relative(process.cwd(), join(folder, 'python'));
    assert.deepEqual(refusedIn({ ...env, [SETTINGS.python]: here }), [SETTINGS.python], 'a path from where the run happens to be, its file there');
    assert.throws(() => settingsOf({ ...env, [SETTINGS.issuer]: 'https://user:TEST-PASSWORD@id.example.invalid/realms/r' }), (e: Error) => !e.message.includes('TEST-PASSWORD'));
    for (const value of [
        'core.example.invalid', 'core.example.invalid=', '=192.0.2.10', 'core.example.invalid=192.0.2.10,', ',core.example.invalid=192.0.2.10', 'a.invalid=192.0.2.1,,b.invalid=192.0.2.2',
        'core.example.invalid=192.0.2.10,CORE.example.invalid=192.0.2.11', 'core_1.example.invalid=192.0.2.10', '-core.example.invalid=192.0.2.10', 'core-.example.invalid=192.0.2.10',
        'core..example.invalid=192.0.2.10', 'core.example.invalid.=192.0.2.10', `${'c'.repeat(64)}.invalid=192.0.2.10`, `${'c.'.repeat(126)}invalid=192.0.2.10`, '192.0.2.1=192.0.2.10',
        '\u212Aeycloak.example.invalid=192.0.2.10', 'core.example.invalid =192.0.2.10', 'core.example.invalid=core.internal', 'core.example.invalid=192.0.2.256',
        'core.example.invalid=[2001:db8::1]', 'core.example.invalid=192.0.2.10:443', 'core.example.invalid= 192.0.2.10', 'core.example.invalid=192.0.2.10=x',
    ]) assert.deepEqual(refusedIn({ ...env, [SETTINGS.hosts]: value }), [SETTINGS.hosts], value);
    assert.throws(() => settingsOf({ ...env, [SETTINGS.hosts]: 'TEST-name.invalid=192.0.2.1,TEST-name.invalid=192.0.2.2' }), (e: Error) => !/TEST-name|192\.0\.2/.test(e.message));
});

test("a secret's file others may read, and a program its user may not run, are refused", (t) => {
    const { folder, env } = environmentOf(t);
    for (const mode of [0o640, 0o604, 0o620]) {
        chmodSync(join(folder, 'secret'), mode);
        assert.deepEqual(refusedIn(env), [SETTINGS.issuerSecretFile], mode.toString(8));
    }
    chmodSync(join(folder, 'secret'), 0o600);
    for (const [name, file] of [[SETTINGS.audit, 'audit'], [SETTINGS.python, 'python']] as const) {
        chmodSync(join(folder, file), 0o600);
        assert.deepEqual(refusedIn(env), [name]);
        chmodSync(join(folder, file), 0o700);
    }
});

test("a clean-up takes the folder of the run it cleans up after, with its ledger in it, and a run never one that is there", (t) => {
    const { folder, env } = environmentOf(t);
    assert.deepEqual(refusedIn(env, true), [SETTINGS.out], 'no such run');
    mkdirSync(join(folder, 'out'));
    assert.deepEqual(refusedIn(env, true), [SETTINGS.out], 'a folder with no ledger');
    writeFileSync(join(folder, 'out', LEDGER_FILE), '{}');
    assert.deepEqual(refusedIn(env, true), []);
    assert.deepEqual(refusedIn({ ...env, [SETTINGS.out]: relative(process.cwd(), join(folder, 'out')) }, true), [SETTINGS.out], 'a path from where it happens to be');
    assert.deepEqual(refusedIn({ ...env, [SETTINGS.out]: '' }, true), [SETTINGS.out]);
    assert.deepEqual(refusedIn(env), [SETTINGS.out]);
});
