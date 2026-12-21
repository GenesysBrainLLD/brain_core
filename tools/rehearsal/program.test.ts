// The rehearsal as it is run, `tools/rehearse`, a process over the settings in its environment and an issuer of the lesson's own over TLS,
// trusted by the settings' authority alone: what it exits with and says where its settings cannot be used, where the installation does not
// let a run start, and where a second signal ends it at once, its ledger left for the clean-up that then takes all of it away.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mintTestAnchor } from '../../packages/anchor/src/testing/testAnchor.ts';
import { testAuthority } from '../../packages/masker-wire/src/testing/certificates.ts';
import { REPO, asJson } from './contracts.ts';
import { startCounter } from './counter.ts';
import { LEDGER_FILE, SETTINGS } from './environment.ts';
import { Ledger } from './ledger.ts';

type Ended = { readonly status: number | null; readonly said: string; readonly failed: string };

/** `tools/rehearse` started over some settings, no other of the process's own: its end, the signals a lesson sends it, and its output left by who reads it. */
function started(settings: NodeJS.ProcessEnv, args: readonly string[] = []): { readonly ended: Promise<Ended>; kill(signal: NodeJS.Signals): void; unheard(): void } {
    const own = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GENESYSBRAIN_REHEARSAL_')));
    const child = spawn(join(REPO, 'tools/rehearse'), args, { env: { ...own, GENESYSBRAIN_NODE_BIN: process.execPath, ...settings }, stdio: ['ignore', 'pipe', 'pipe'] });
    const said = { out: '', err: '' };
    child.stdout.setEncoding('utf8').on('data', (text: string) => { said.out += text; });
    child.stderr.setEncoding('utf8').on('data', (text: string) => { said.err += text; });
    return { ended: new Promise((resolve) => { child.on('close', (status) => resolve({ status, said: said.out, failed: said.err })); }), kill: (signal) => { child.kill(signal); }, unheard: () => { child.stdout.destroy(); } };
}

/** Settings a run can use, of an issuer that answers its discovery document once `open` is set, and of a counter nothing answers for. */
async function settingsIn(t: TestContext): Promise<{ readonly env: NodeJS.ProcessEnv; readonly out: string; readonly issuer: { open: boolean; asked: number } }> {
    const folder = mkdtempSync(join(tmpdir(), 'rehearsal-program-'));
    const authority = testAuthority();
    const { cert, key } = authority.issue('localhost');
    const issuer = { open: true, asked: 0 };
    const server = createServer({ cert, key }, (_request, response) => {
        issuer.asked += 1;
        if (issuer.open) response.end(JSON.stringify({ issuer: realm, authorization_endpoint: `${realm}/auth`, token_endpoint: `${realm}/token` }));
    });
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    const base = `https://localhost:${(server.address() as AddressInfo).port}`;
    const realm = `${base}/realms/TEST`;
    t.after(async () => {
        rmSync(folder, { recursive: true, force: true });
        server.closeAllConnections();
        await new Promise<void>((resolve) => { server.close(() => resolve()); });
    });
    const file = (name: string, text: string, mode = 0o600): string => { writeFileSync(join(folder, name), text, { mode }); return join(folder, name); };
    const out = join(folder, 'out');
    return {
        out, issuer, env: {
            [SETTINGS.core]: base, [SETTINGS.edge]: base, [SETTINGS.environment]: 'dev', [SETTINGS.anchor]: file('anchor.json', JSON.stringify(mintTestAnchor().spec)), [SETTINGS.ca]: file('ca.pem', authority.ca),
            [SETTINGS.issuer]: realm, [SETTINGS.appClient]: 'app', [SETTINGS.issuerClient]: 'people', [SETTINGS.issuerSecretFile]: file('secret', 'TEST-secret-of-the-issuer'), [SETTINGS.mcpClient]: 'https://host.example.invalid/client.json',
            [SETTINGS.counter]: 'http://127.0.0.1:1', [SETTINGS.capModel]: '120', [SETTINGS.capVectors]: '80', [SETTINGS.python]: process.execPath, [SETTINGS.audit]: process.execPath, [SETTINGS.out]: out,
        },
    };
}

test('settings it cannot use, and an argument it does not take, end it at once with 2, each said by its name', async (t) => {
    const none = await started({}).ended;
    assert.deepEqual([none.status, none.said], [2, '']);
    for (const name of Object.values(SETTINGS).filter((held) => held !== SETTINGS.ca && held !== SETTINGS.hosts)) assert.ok(none.failed.includes(`${name} is not set`), name);
    const { env, out } = await settingsIn(t);
    for (const args of [['--clean'], ['--clean-up', 'x']]) assert.deepEqual(await started(env, args).ended, { status: 2, said: '', failed: "the rehearsal's settings: tools/rehearse takes --clean-up alone, or nothing\n" });
    assert.deepEqual(await started({ ...env, [SETTINGS.hosts]: 'core.example.invalid' }).ended, {
        status: 2, said: '', failed: `the rehearsal's settings: ${SETTINGS.hosts}: name=address pairs, separated by commas, each address an IPv4 or IPv6 one, are required\n`,
    });
    assert.equal(existsSync(out), false, 'and nothing made');
});

test('an installation whose counter does not answer ends it with 1, its report written, nothing of it left; a clean-up whose issuer is not its own, or whose ledger is none, says why, with 1 too', async (t) => {
    const { env, out, issuer } = await settingsIn(t);
    const { status, said, failed } = await started(env).ended;
    assert.deepEqual([status, said, failed], [1, `failed: its calls unknown; the report in ${out}\n`, '']);
    const report = asJson(JSON.parse(readFileSync(join(out, 'report.json'), 'utf8')));
    assert.deepEqual([report.outcome, report.left, issuer.asked], ['failed', [], 1]);
    const cleaned = await started({ ...env, [SETTINGS.issuer]: `${String(env[SETTINGS.issuer])}x` }, ['--clean-up']).ended;
    assert.deepEqual([cleaned.status, cleaned.said, cleaned.failed], [1, "FAILED   the clean-up: the discovery document names another issuer\nremoved  the run's folder, removed\n", '']);
    const ledger = join(out, LEDGER_FILE);
    writeFileSync(ledger, '{}');
    assert.deepEqual(await started(env, ['--clean-up']).ended, { status: 1, said: '', failed: `the rehearsal stopped: ${ledger} is no ledger of a rehearsal's\n` });
});

test('one whose output nobody reads any more goes on from step to step, and writes its report', async (t) => {
    const { env, out } = await settingsIn(t);
    const nowhere = 'http://127.0.0.1:1/v1';
    const counter = await startCounter({
        upstream: { core: nowhere, masker: nowhere, release: nowhere }, caps: { model: 120, vectors: 80 }, tls: null, host: '127.0.0.1', port: 0, controlHost: '127.0.0.1', controlPort: 0, log: () => {},
    });
    t.after(() => counter.close());
    const run = started({ ...env, [SETTINGS.counter]: `http://127.0.0.1:${counter.controlPort}` });
    run.unheard();
    const { status, failed } = await run.ended;
    const report = asJson(JSON.parse(readFileSync(join(out, 'report.json'), 'utf8')));
    assert.deepEqual([status, failed, report.outcome, report.left, counter.counts().state], [1, '', 'failed', [], 'ended']);
});

test('a second signal ends it at once with 130, its ledger named; the clean-up then takes away what it left, and ends with 0', async (t) => {
    const { env, out, issuer } = await settingsIn(t);
    issuer.open = false;
    const run = started(env);
    while (issuer.asked === 0) await new Promise((resolve) => { setTimeout(resolve, 20); });
    run.kill('SIGINT');
    run.kill('SIGTERM');
    const { status, failed } = await run.ended;
    assert.deepEqual([status, failed], [130, `stopped at once; what the run made is in ${join(out, LEDGER_FILE)}: tools/rehearse --clean-up, under the same settings, removes it\n`]);
    const [folder] = Ledger.read(join(out, LEDGER_FILE)).of('folder');
    assert.equal(existsSync(String(folder?.name)), true);

    issuer.open = true;
    const cleaned = await started(env, ['--clean-up']).ended;
    assert.deepEqual([cleaned.status, cleaned.said, cleaned.failed], [0, "removed  the run's folder, removed\nremoved  the run's folder, removed\n", '']);
    assert.deepEqual([existsSync(String(folder?.name)), Ledger.read(join(out, LEDGER_FILE)).left, readdirSync(out).length], [false, [], 2]);
});
