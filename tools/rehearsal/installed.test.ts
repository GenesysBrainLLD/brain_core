// What carries a run's doors to an installation (installed.ts), against a server of the lesson's own over TLS and programs of its own: a
// request as a program makes it, its redirect kept; the SDK's client on its credential; the CLI, the Python door and the operator's reader
// as processes, one that cannot start a failure of its call and of nothing else; the names the settings give an address, looked up there
// by this process and told the Python door, and none where they give none; and the run's keychain, its password in no process's
// arguments. Whatever fails says what was asked and the system's code, never an address, its query or a command line.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import dns from 'node:dns';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:https';
import { syncBuiltinESMExports } from 'node:module';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getCACertificates, setDefaultCACertificates } from 'node:tls';
import { testAuthority } from '../../packages/masker-wire/src/testing/certificates.ts';
import { exportClientKey, generateClientKey, redact } from '../../packages/sdk/src/index.ts';
import { Halt } from './counting.ts';
import type { Installed } from './doors.ts';
import type { RehearsalSettings } from './environment.ts';
import { installationOf } from './installed.ts';

type Heard = { readonly method: string; readonly url: string; readonly headers: NodeJS.Dict<string | string[]>; readonly body: string };
const WAIT = { ms: 20_000 };

/** An installation's issuer and a server that answers as a lesson says, under a certificate the process is told to trust; its settings over the programs given; the halt of its waits. */
async function installed(t: TestContext, over: Partial<RehearsalSettings> = {}, halt = new Halt()): Promise<{ readonly doors: Installed; readonly base: string; readonly heard: Heard[]; readonly folder: string; readonly server: Server }> {
    const folder = mkdtempSync(join(tmpdir(), 'rehearsal-installed-'));
    const authority = testAuthority();
    const { cert, key } = authority.issue('localhost');
    const trusted = getCACertificates('default');
    setDefaultCACertificates([...trusted, authority.ca]);
    const lookups = [dns.lookup, dns.promises.lookup] as const;
    const heard: Heard[] = [];
    let base = '';
    const server = createServer({ cert, key }, (request, response) => {
        const chunks: Buffer[] = [];
        request.on('data', (chunk: Buffer) => chunks.push(chunk));
        request.on('end', () => {
            heard.push({ method: request.method ?? '', url: request.url ?? '', headers: request.headers, body: Buffer.concat(chunks).toString('utf8') });
            if (request.url?.endsWith('openid-configuration')) {
                const at = `${base}/realms/TEST`;
                response.end(JSON.stringify({ issuer: at, authorization_endpoint: `${at}/auth`, token_endpoint: `${at}/token` }));
            } else if (request.url === '/moved') response.writeHead(302, { location: '/elsewhere', 'set-cookie': ['a=1', 'b=2'] }).end('kept');
            else if (request.url?.startsWith('/never') !== true) response.end('answered');
        });
    });
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    base = `https://localhost:${(server.address() as AddressInfo).port}`;
    t.after(async () => {
        setDefaultCACertificates(trusted);
        [dns.lookup, dns.promises.lookup] = lookups;
        syncBuiltinESMExports();
        rmSync(folder, { recursive: true, force: true });
        server.closeAllConnections();
        await new Promise<void>((resolve) => { server.close(() => resolve()); });
    });
    const settings = { core: base, environment: 'dev', anchor: {}, issuer: `${base}/realms/TEST`, issuerClient: 'TEST-people', issuerSecretFile: join(folder, 'secret'), appClient: 'app', caFile: null, hosts: new Map(), python: process.execPath, audit: join(folder, 'audit'), ...over };
    return { doors: await installationOf(settings as unknown as RehearsalSettings, halt), base, heard, folder, server };
}

test('a request goes as a program makes it, with the headers given and no origin, and its redirect and its cookies come back unfollowed', async (t) => {
    const { doors, base, heard } = await installed(t);
    const moved = await doors.https('TEST', `${base}/moved`, { method: 'POST', body: 'a=£', headers: { 'x-given': 'yes' }, ...WAIT });
    assert.deepEqual([moved.status, moved.text, moved.headers.location, moved.headers['set-cookie']], [302, 'kept', '/elsewhere', ['a=1', 'b=2']]);
    const { method, headers, body } = heard.at(-1) as Heard;
    assert.deepEqual([method, body, Object.keys(headers).sort(), headers['content-length']], ['POST', 'a=£', ['connection', 'content-length', 'host', 'x-given'], '4']);
    assert.equal((await doors.https('TEST', `${base}/plain`, WAIT)).text, 'answered');
});

test('a request with no answer says what was asked and why in a code, never its address: out of its time, stopped, refused by the system or untrusted', async (t) => {
    const { doors, base } = await installed(t);
    const halt = new AbortController();
    setTimeout(() => halt.abort(), 50).unref();
    const begun = performance.now();
    const closed = `https://localhost:1/x?code=TEST-code-in-a-query`;
    for (const [url, wait, why] of [
        [`${base}/never?code=TEST-code-in-a-query`, { ms: 50 }, 'TEST: no answer, its time over'], [`${base}/never?code=TEST-code-in-a-query`, { ms: 600_000, signal: halt.signal }, 'TEST: no answer, the run stopped'], [closed, WAIT, 'TEST: no answer, ECONNREFUSED'],
    ] as const) await assert.rejects(doors.https('TEST', url, wait), { message: why });
    assert.ok(performance.now() - begun < 10_000);
    setDefaultCACertificates([]);
    await assert.rejects(doors.https('TEST', `${base}/plain?code=TEST-code-in-a-query`, WAIT), { message: 'TEST: no answer, SELF_SIGNED_CERT_IN_CHAIN' });
});

test('a wait lasts its time, or ends as soon as the run is halted, saying why, and leaves nothing waiting; a clean-up after the halt waits again', async (t) => {
    const halt = new Halt();
    const { doors: { clock } } = await installed(t, {}, halt);
    const timers = () => process.getActiveResourcesInfo().filter((name) => name === 'Timeout').length;
    const begun = performance.now();
    assert.ok(Math.abs(clock.now() - Date.now()) < 1_000);
    await clock.sleep(50);
    assert.ok(performance.now() - begun >= 49, 'its time');
    const before = timers();
    const waiting = clock.sleep(600_000);
    halt.stop('TEST stopped');
    await assert.rejects(waiting, { message: 'TEST stopped' });
    await assert.rejects(clock.sleep(600_000), { message: 'TEST stopped' }, 'nor does one begin');
    assert.ok(timers() <= before && performance.now() - begun < 10_000);
    halt.cleaning = true;
    await clock.sleep(1);
});

test("the SDK's client calls on the credential it is given, and without one sends nothing that needs one", async (t) => {
    const { doors, heard } = await installed(t, { anchor: undefined });
    const credential = { kind: 'apiKey', bearer: 'TEST-the-bearer-of-a-key', clientKey: await generateClientKey() } as const;
    const listed = (one: typeof credential | null) => doors.client(one).call('listSpaces', { projectId: `prj_${'0'.repeat(24)}` }, { signal: AbortSignal.timeout(20_000) });
    await assert.rejects(listed(null), { code: 'credential_missing' });
    await assert.rejects(listed(credential));
    assert.deepEqual([...new Set(heard.filter((h) => !h.url.endsWith('openid-configuration')).map((h) => h.headers.authorization))], ['Bearer TEST-the-bearer-of-a-key']);
});

test("the CLI, the Python door and the operator's reader run as processes of this checkout's, and one that does not start, or ends ill, is its own call's failure", async (t) => {
    // No interpreter at its path: a name in a folder of the lesson's own, which nothing else makes.
    const own = mkdtempSync(join(tmpdir(), 'gb-installed-'));
    t.after(() => rmSync(own, { recursive: true, force: true }));
    const { doors, folder } = await installed(t, { python: join(own, 'TEST-no-interpreter') });
    const version = await doors.gb(['--version'], { env: { PATH: '/usr/bin:/bin', HOME: folder }, cwd: folder, stdin: '', ...WAIT });
    assert.equal(version.status, 0);
    await assert.rejects(doors.gb(['auth', 'login', '--out', '/TEST/owner.session'], { env: {}, cwd: join(folder, 'none'), stdin: '', ...WAIT }), { message: 'gb auth login did not start: ENOENT' });
    await assert.rejects(doors.python().ask('{}', WAIT), { message: 'the Python door did not start: ENOENT' });
    await assert.rejects(doors.audits('prj_x', WAIT), { message: "the operator's reader of the audits did not start: ENOENT" });
    writeFileSync(join(folder, 'audit'), '#!/bin/sh\nif [ "$1" = prj_x ]; then echo "{\\"id\\":\\"$1\\",\\"home\\":\\"$HOME\\"}"; else echo TEST-said >&2; exit 3; fi\n');
    chmodSync(join(folder, 'audit'), 0o700);
    assert.deepEqual(JSON.parse(await doors.audits('prj_x', WAIT)), { id: 'prj_x', home: process.env.HOME }, "the operator's program, where the operator's own settings are");
    await assert.rejects(doors.audits('prj_y', WAIT), { message: "the operator's reader of the audits ended with 3" });
});

test("the run's own process looks each name the settings give an address up there once it has the installation", async (t) => {
    await installed(t, { hosts: new Map([['core.example.invalid', '192.0.2.10'], ['id.example.invalid', '2001:db8::1']]) });
    assert.deepEqual(await dns.promises.lookup('Core.Example.Invalid', { all: true }), [{ address: '192.0.2.10', family: 4 }]);
    assert.deepEqual(await dns.promises.lookup('id.example.invalid'), { address: '2001:db8::1', family: 6 });
});

test("the run's own process keeps Node's own lookups where the settings give no name an address", async (t) => {
    const [lookup, promised] = [dns.lookup, dns.promises.lookup];
    await installed(t);
    assert.ok(dns.lookup === lookup && dns.promises.lookup === promised);
});

for (const [under, caFile, ca, hosts] of [
    ["the system's authorities", null, 'none', {}], ["an authority of the installation's own", '/TEST/ca.pem', '/TEST/ca.pem', {}],
    ["an authority of the installation's own, its names at the addresses given", '/TEST/ca.pem', '/TEST/ca.pem', { 'core.example.invalid': '192.0.2.10', 'id.example.invalid': '2001:db8::1' }],
] as const) {
    test(`the Python door is told where the installation is, before it is asked anything, and trusts ${under}`, async (t) => {
        const folder = mkdtempSync(join(tmpdir(), 'rehearsal-python-'));
        t.after(() => rmSync(folder, { recursive: true, force: true }));
        const program = join(folder, 'python');
        writeFileSync(program, '#!/bin/sh\nread -r first\nwhile read -r line; do printf \'{"args":"%s","first":%s,"ca":"%s","path":"%s"}\\n\' "$*" "$first" "${SSL_CERT_FILE-none}" "$PATH"; done\n');
        chmodSync(program, 0o700);
        const { doors, base } = await installed(t, { python: program, caFile, hosts: new Map(Object.entries(hosts)) });
        const python = doors.python();
        const first = { endpoint: base, environment: 'dev', anchor: {}, ...(Object.keys(hosts).length === 0 ? {} : { hosts }) };
        assert.deepEqual(JSON.parse(await python.ask('TEST', WAIT)), { args: `-I -B ${join(import.meta.dirname, 'python.py')}`, first, ca, path: process.env.PATH });
        await python.close();
    });
}

test("the run's keychain is made with its password on the program's input alone, known to the process as a secret; none is made where the system has none of a file", async (t) => {
    const { doors, folder } = await installed(t);
    const path = join(folder, 'TEST.keychain-db');
    writeFileSync(path, '');
    const started: Array<{ readonly command: string; readonly args: readonly string[]; input: string }> = [];
    const { spawn } = childProcess;
    let program = 'cat';
    const platform = Object.getOwnPropertyDescriptor(process, 'platform') as PropertyDescriptor;
    const on = (name: string) => Object.defineProperty(process, 'platform', { ...platform, value: name });
    childProcess.spawn = ((command: string, args: readonly string[], options: childProcess.SpawnOptions) => {
        const child = spawn('/bin/sh', ['-c', program], options);
        const one = { command, args, input: '' };
        started.push(one);
        const end = child.stdin?.end.bind(child.stdin);
        if (child.stdin !== null && end !== undefined) child.stdin.end = ((text: string) => { one.input = text; return end(text); }) as typeof child.stdin.end;
        return child;
    }) as typeof spawn;
    syncBuiltinESMExports();
    try {
        on('linux');
        assert.equal(await doors.keychain.made(path, WAIT), false);
        assert.equal(started.length, 0);
        on('darwin');
        assert.equal(await doors.keychain.made(path, WAIT), true);
        const [made] = started;
        const password = /create-keychain -p (\S+) /.exec(made?.input ?? '')?.[1] ?? '';
        assert.deepEqual([made?.command, made?.args, password.length, redact(password)], ['/usr/bin/security', ['-i'], 32, '[redacted]']);
        assert.equal(await doors.keychain.gone(path, WAIT), false, 'a keychain whose file is still there is not gone');
        rmSync(path);
        assert.equal(await doors.keychain.gone(path, WAIT), true);
        assert.deepEqual(started.slice(1).map((s) => s.args), [['delete-keychain', path], ['delete-keychain', path]]);
        await assert.rejects(doors.keychain.made(path, WAIT), /the run's keychain was not made: exit 0/, 'one whose file is not there was not made');
        writeFileSync(path, 'kych');
        program = 'cat; exit 3';
        await assert.rejects(doors.keychain.made(path, WAIT), /the run's keychain was not made: exit 3/, 'nor one the system refused');
        const clientKey = await generateClientKey({ extractable: true });
        const kept = { format: 'gb-credential/1', kind: 'session', bearer: 'TEST-the-bearer-of-a-session', clientKey: await exportClientKey(clientKey), use: 'data' };
        program = `echo ${Buffer.from(JSON.stringify(kept)).toString('base64url')}`;
        const session = await doors.keychain.session(path, 'rehearsal');
        assert.deepEqual([session?.kind, session?.use, session?.bearer, session?.clientKey.thumbprint], ['session', 'data', kept.bearer, clientKey.thumbprint]);
        assert.deepEqual([redact(kept.bearer), redact(kept.clientKey), started.at(-1)?.args.includes('rehearsal/session')], ['[redacted]', '[redacted]', true]);
        program = 'exit 44';
        assert.equal(await doors.keychain.session(path, 'rehearsal'), null, 'none kept there');
    } finally {
        Object.defineProperty(process, 'platform', platform);
        childProcess.spawn = spawn;
        syncBuiltinESMExports();
    }
});
