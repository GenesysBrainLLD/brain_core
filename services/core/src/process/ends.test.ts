// The ends of the core's two processes. Each as a process of its own, its main run by path: told to stop by either signal, at rest and with
// a request in flight; an error nothing caught, a rejection nothing held and a stdout whose reader has gone; an end past its bound. And the
// two compositions in the suite's process, on a scratch database: the API's drain, the requests past it answered by their code, its pool
// closed; the worker's job handed back, its attempt not counted. Every wait is on what the process writes or answers, never on a clock but
// where a bound is the lesson.
//
// Needs a server: DATABASE_URL, or the pinned one (tools/db-up).

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { request as httpsRequest } from 'node:https';
import { connect, createServer, type Socket } from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import { certify, mintTestAnchor, signRevocation } from '../../../../packages/anchor/src/testing/testAnchor.ts';
import { exchangeProof, generateClientKey, newNonceSalt, requestProof } from '../../../../packages/client/src/index.ts';
import { ADMISSION_TICKET_HEADER, SERVICE_IDENTITY } from '../../../../packages/masker-wire/src/index.ts';
import { testAuthority } from '../../../../packages/masker-wire/src/testing/certificates.ts';
import { MODEL_SETTINGS } from '../../../../packages/model-client/src/index.ts';
import { openaiDouble } from '../../../../packages/model-client/src/testing/openaiDouble.ts';
import { accountServiceDouble } from '../accounts/testing/service.ts';
import { bearerSecretHash, mintBearerSecret } from '../bearer/bearerSecret.ts';
import { ticketKeyOf } from '../http/admissionTicket.ts';
import { REQUEST_DEADLINE_MS } from '../http/server.ts';
import { testTicket } from '../http/testing/admissionTicket.ts';
import { createCoreLogger } from '../log/coreLogger.ts';
import { PostgresSessionStore } from '../repositories/authenticationSessions.ts';
import { enqueueIngestJob, firstStageOf } from '../repositories/testing/maskedJob.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from '../repositories/testing/scratchDatabase.ts';
import { INGEST_WORKER_RELEASE_MS } from '../worker/ingestWorker.ts';
import { API_DRAIN_MS, CUT_MS, startApi } from './api.ts';
import { CORE_SETTINGS } from './names.ts';
import { END_MS, live } from './own.ts';
import { readApiSettings, readWorkerSettings } from './settings.ts';
import { testEnvironment, type TestEnvironment } from './testing/environment.ts';
import { WORKER_DRAIN_MS, startWorker } from './worker.ts';
import { within } from '../../../../tools/tests/testing/within.ts';

process.env.TZ = 'UTC';

const WAITS = { timeout: 60_000 };
let folder = '';
let valid: TestEnvironment;
let s: ScratchDatabase;
before(async () => {
    folder = mkdtempSync(join(tmpdir(), 'gb-ends-'));
    valid = testEnvironment(folder);
    s = await createScratchDatabase();
});
after(async () => {
    await s?.drop();
    rmSync(folder, { recursive: true, force: true });
});

type Line = Readonly<Record<string, unknown>>;
type Ended = { readonly code: number | null; readonly signal: string | null };
type Run = { readonly lines: Line[]; readonly stderr: () => string; readonly child: ReturnType<typeof spawn>; readonly ended: Promise<Ended>; line(message: string): Promise<Line> };

/** A main of the core's as a process, its lines read as they come. */
function run(t: TestContext, argv: readonly string[], environment: Readonly<Record<string, string>> = valid.environment): Run {
    const child = spawn(process.execPath, argv, { env: { ...process.env, ...environment, TZ: 'UTC' }, stdio: ['ignore', 'pipe', 'pipe'] });
    t.after(() => { child.kill('SIGKILL'); });
    const lines: Line[] = [];
    const waiting: Array<() => void> = [];
    let rest = '';
    let stderr = '';
    const tell = () => { for (const look of waiting.splice(0)) look(); };
    child.stdout.on('data', (chunk: Buffer) => {
        const parts = `${rest}${chunk.toString('utf8')}`.split('\n');
        rest = parts.pop() ?? '';
        lines.push(...parts.map((part) => JSON.parse(part) as Line));
        tell();
    });
    child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString('utf8'); });
    const ended = new Promise<Ended>((resolve) => { child.on('close', (code, signal) => { resolve({ code, signal }); tell(); }); });
    return {
        lines, stderr: () => stderr, child, ended,
        line: (message) => new Promise((resolve, reject) => {
            const look = () => {
                const found = lines.find((line) => line.message === message);
                if (found !== undefined) resolve(found);
                else if (child.exitCode !== null || child.signalCode !== null) reject(new Error(`ended before ${message}: ${JSON.stringify(lines)} ${stderr}`));
                else waiting.push(look);
            };
            look();
        }),
    };
}

const main = (name: 'api' | 'worker') => [join(import.meta.dirname, `${name}Main.ts`), valid.file('no-environment', '')];
const api = (t: TestContext, ...preload: string[]) => run(t, [...preload, ...main('api')]);

/** A connection of the suite's to a port, what it was answered, and whether it was closed behind it. */
async function open(port: number): Promise<{ readonly socket: Socket; readonly answered: () => string; until(pattern: RegExp): Promise<string>; readonly closed: Promise<void> }> {
    const socket = connect(port, '127.0.0.1');
    let text = '';
    const waiting: Array<() => void> = [];
    // A byte a character, as a length counts them.
    socket.on('data', (chunk) => {
        text += chunk.toString('latin1');
        for (const look of waiting.splice(0)) look();
    });
    const closed = new Promise<void>((resolve) => { socket.on('close', () => resolve()); });
    socket.on('error', () => {});
    await new Promise<void>((resolve) => { socket.once('connect', resolve); });
    return {
        socket, answered: () => text, closed,
        until: (pattern) => new Promise((resolve, reject) => {
            const look = () => {
                if (pattern.test(text)) resolve(text);
                else waiting.push(look);
            };
            void closed.then(() => (pattern.test(text) ? resolve(text) : reject(new Error(`closed before ${String(pattern)}: ${text}`))));
            look();
        }),
    };
}

/** Whether a new connection to a port is refused. */
const refuses = (port: number): Promise<boolean> => new Promise((resolve) => {
    const socket = connect(port, '127.0.0.1');
    socket.once('connect', () => { socket.destroy(); resolve(false); });
    socket.once('error', () => resolve(true));
});
const untilRefused = async (port: number) => { while (!await refuses(port)) await new Promise((resolve) => { setTimeout(resolve, 10); }); };

const HEAD = 'POST /v1/sessions HTTP/1.1\r\nHost: api\r\nContent-Type: application/json\r\nContent-Length: 2\r\n';

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    test(`told to stop by ${signal} at rest, twice: exit 0, one line that says so, nothing on the stderr; the port let go`, WAITS, async (t) => {
        const process_ = api(t);
        const { publicPort } = await process_.line('core_started');
        const since = performance.now();
        process_.child.kill(signal);
        process_.child.kill(signal);
        assert.deepEqual(await process_.ended, { code: 0, signal: null });
        assert.ok(performance.now() - since < API_DRAIN_MS / 2, 'at once: the drain is for what is in flight');
        const stopped = process_.lines.filter(({ message }) => message === 'core_stopped');
        assert.deepEqual(stopped.map((line) => [line.process, line.signal]), [['api', signal]]);
        assert.ok(Number(stopped[0]?.durationMs) >= 0 && await refuses(Number(publicPort)));
        assert.equal(process_.stderr(), '');
    });
}

test('told to stop with a request in flight, its body half come: no connection is taken more, the request is answered, its connection closed behind it, then exit 0', WAITS, async (t) => {
    const process_ = api(t);
    const port = Number((await process_.line('core_started')).publicPort);
    const flying = await open(port);
    flying.socket.write(`${HEAD}\r\n{`);
    // A request that came whole after it, answered: the first one's head was read by then.
    const whole = await open(port);
    whole.socket.write('GET /v1/openapi.json HTTP/1.1\r\nHost: api\r\n\r\n');
    await whole.until(/^HTTP\/1\.1 200 /);
    process_.child.kill('SIGTERM');
    await untilRefused(port);
    // Told again, by either: nothing new.
    process_.child.kill('SIGTERM');
    process_.child.kill('SIGINT');
    flying.socket.write('}');
    const answer = await flying.until(/\r\n\r\n\{.*\}$/s);
    assert.match(answer, /^HTTP\/1\.1 400 [^]*connection: close[^]*"code":"invalid_request"/i);
    await Promise.all([flying.closed, whole.closed]);
    assert.deepEqual(await process_.ended, { code: 0, signal: null });
    assert.equal(process_.stderr(), '');
});

test('a request whose head ends after the stop, on a connection kept: refused by its code as one past its deadline, 503 and when to ask again, its body still to come 408, its connection closed; never its route\'s answer', WAITS, async (t) => {
    const process_ = api(t);
    const port = Number((await process_.line('core_started')).publicPort);
    // Two whose heads have begun, and one in flight, so that the process is there to be asked.
    const bare = await open(port);
    bare.socket.write('GET /v1/openapi.json HTTP/1.1\r\nHost: api\r\n');
    const withBody = await open(port);
    withBody.socket.write(HEAD);
    const flying = await open(port);
    flying.socket.write(`${HEAD}\r\n{`);
    const whole = await open(port);
    whole.socket.write('GET /v1/openapi.json HTTP/1.1\r\nHost: api\r\n\r\n');
    await whole.until(/^HTTP\/1\.1 200 /);
    process_.child.kill('SIGTERM');
    await untilRefused(port);
    bare.socket.write('\r\n');
    assert.match(await bare.until(/\r\n\r\n\{.*\}$/s), /^HTTP\/1\.1 503 (?=[^]*connection: close)(?=[^]*retry-after: 5)[^]*"code":"deadline_exceeded"/i);
    withBody.socket.write('\r\n');
    assert.match(await withBody.until(/\r\n\r\n\{.*\}$/s), /^HTTP\/1\.1 408 (?=[^]*connection: close)[^]*"code":"request_timeout"/i);
    flying.socket.write('}');
    assert.match(await flying.until(/\r\n\r\n\{.*\}$/s), /^HTTP\/1\.1 400 /);
    assert.deepEqual(await process_.ended, { code: 0, signal: null });
});

/** Run by a preload, at a signal no process of the core's handles: what throws past every catch, its message the suite's mark. */
const THROWS = (how: string) => `data:text/javascript,${encodeURIComponent(`process.on('SIGUSR2', () => { ${how.replaceAll('MARK', '"MARK of the error"')} });`)}`;

for (const [what, how, named] of [
    ['an error nothing caught', 'throw new TypeError(MARK);', 'TypeError'],
    ['a rejection nothing held', 'Promise.reject(new RangeError(MARK));', 'RangeError'],
    ['a throw of no error', 'throw MARK;', 'string'],
    ['an error nothing caught and a rejection nothing held, one behind the other', 'Promise.reject(new RangeError(MARK)); throw new TypeError(MARK);', 'TypeError'],
    ['an error that throws as its code is read', 'throw Object.defineProperty(new Error(MARK), "code", { get() { throw new Error(MARK); } });', undefined],
] as const) {
    test(`${what} ends the process: one closed line with its name, exit 1, no message and no stack`, WAITS, async (t) => {
        const process_ = api(t, '--import', THROWS(how));
        await process_.line('core_started');
        process_.child.kill('SIGUSR2');
        assert.deepEqual(await process_.ended, { code: 1, signal: null });
        const [, failed, ...more] = process_.lines;
        assert.deepEqual([failed?.severity, failed?.message, failed?.process, failed?.why, failed?.failure, more], ['CRITICAL', 'core_failed', 'api', 'uncaught', named, []]);
        assert.ok(!`${JSON.stringify(process_.lines)}${process_.stderr()}`.includes('MARK of the error'));
        assert.equal(process_.stderr(), '');
    });
}

test('a stdout whose reader has gone ends the process at its next line: one closed line on the stderr, exit 1', WAITS, async (t) => {
    const process_ = api(t);
    const port = Number((await process_.line('core_started')).publicPort);
    process_.child.stdout?.destroy();
    const asked = await open(port);
    asked.socket.write('GET /v1/openapi.json HTTP/1.1\r\nHost: api\r\n\r\n');
    assert.deepEqual(await process_.ended, { code: 1, signal: null });
    const said = process_.stderr().split('\n').filter((line) => line !== '').map((line) => JSON.parse(line) as Line);
    assert.deepEqual(said.map(({ severity, message, process: name, why, codeClass }) => [severity, message, name, why, codeClass]), [['CRITICAL', 'core_failed', 'api', 'stdout', 'connection']]);
});

test('a stdout whose reader has gone at rest: told to stop, its last line finds none, one closed line on the stderr, exit 1', WAITS, async (t) => {
    const process_ = api(t);
    await process_.line('core_started');
    process_.child.stdout?.destroy();
    process_.child.kill('SIGTERM');
    assert.deepEqual(await process_.ended, { code: 1, signal: null });
    assert.deepEqual(process_.stderr().trim().split('\n').map((line) => (JSON.parse(line) as Line).why), ['stdout']);
});

test('an error nothing caught while the end drains, a connection\'s as any other: one closed line with its name and its class, exit 1', WAITS, async (t) => {
    for (const [how, failure, codeClass] of [
        ['Promise.reject(Object.assign(new Error(MARK), { code: "CONNECTION_DESTROYED" }));', 'Error', 'connection'],
        ['throw Object.assign(new Error(MARK), { code: "ECONNRESET" });', 'Error', 'connection'], ['throw new TypeError(MARK);', 'TypeError', 'none'],
    ] as const) {
        const failing = api(t, '--import', THROWS(how));
        const port = Number((await failing.line('core_started')).publicPort);
        const held = await open(port);
        held.socket.write(`${HEAD}\r\n{`);
        const beside = await open(port);
        beside.socket.write('GET /v1/openapi.json HTTP/1.1\r\nHost: api\r\n\r\n');
        await beside.until(/^HTTP\/1\.1 200 /);
        failing.child.kill('SIGTERM');
        await untilRefused(port);
        failing.child.kill('SIGUSR2');
        assert.deepEqual(await failing.ended, { code: 1, signal: null }, how);
        const ends = failing.lines.filter(({ message }) => message === 'core_failed' || message === 'core_stopped');
        assert.deepEqual(ends.map(({ message, why, failure: name, codeClass: of }) => [message, why, name, of]), [['core_failed', 'uncaught', failure, codeClass]], how);
        assert.equal(failing.lines.at(-1), ends[0], how);
        assert.ok(!`${JSON.stringify(failing.lines)}${failing.stderr()}`.includes('MARK of the error') && failing.stderr() === '', how);
    }
});

/** A message of Postgres's protocol, as a server sends one. */
const frame = (type: string, body: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(body.length + 4);
    return Buffer.concat([Buffer.from(type), length, body]);
};

/** A server that takes a client in and says it is ready, then answers nothing: the client's first read, its array types, waits on it. */
async function silentAfterReady(t: TestContext): Promise<{ readonly url: string; readonly asked: Promise<void> }> {
    let asked: () => void = () => {};
    const askedOnce = new Promise<void>((resolve) => { asked = resolve; });
    const server = createServer((socket) => {
        socket.on('error', () => {});
        socket.once('data', () => {
            socket.write(Buffer.concat([frame('R', Buffer.alloc(4)), frame('Z', Buffer.from('I'))]));
            socket.on('data', (chunk: Buffer) => { if (chunk.includes('typarray')) asked(); });
        });
    });
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    t.after(() => { server.close(); });
    return { url: `postgresql://svc_core:TEST@127.0.0.1:${(server.address() as { readonly port: number }).port}/silent`, asked: askedOnce };
}

test('a connection whose read of its array types waits, ended by the pool\'s close as an end closes it: the driver\'s read it rejects is the close\'s, the process goes on; a rejection nothing holds beside it, a connection\'s too, ends the process all the same', WAITS, async (t) => {
    const database = join(import.meta.dirname, '..', '..', '..', '..', 'packages', 'db', 'src', 'index.ts');
    const closing = (beside: boolean) => `const { connectDatabase } = await import(${JSON.stringify(database)});
const pool = connectDatabase(process.argv[1], { max: 1 });
pool.db.execute('SELECT 1').catch(() => {});
process.once('SIGUSR2', async () => {
    const closed = pool.close();
    ${beside ? 'Promise.reject(Object.assign(new RangeError("beside the close"), { code: "CONNECTION_DESTROYED" }));' : ''}
    await closed;
    process.stdout.write('closed\\n');
});`;
    const ran = await Promise.all([false, true].map(async (beside) => {
        const { url, asked } = await silentAfterReady(t);
        const child = spawn(process.execPath, ['--input-type=module', '-e', closing(beside), url], { stdio: ['ignore', 'pipe', 'pipe'] });
        t.after(() => { child.kill('SIGKILL'); });
        let [out, err] = ['', ''];
        child.stdout.on('data', (chunk: Buffer) => { out += chunk.toString('utf8'); });
        child.stderr.on('data', (chunk: Buffer) => { err += chunk.toString('utf8'); });
        const ended = new Promise<number | null>((resolve) => { child.on('close', (code) => resolve(code)); });
        await asked;
        child.kill('SIGUSR2');
        return { code: await ended, out, err };
    }));
    assert.deepEqual([ran[0]?.code, ran[0]?.out, ran[0]?.err], [0, 'closed\n', ''], 'the close\'s own');
    assert.equal(ran[1]?.code, 1, 'beside it');
    assert.match(ran[1]?.err ?? '', /RangeError: beside the close/);
});

test('answers ended and not yet out at the stop, their reader slow: whole all the same, and those read behind them answered', WAITS, async () => {
    const up = await startApi(readApiSettings(valid.environment), logger().logger);
    const asked = 'GET /v1/openapi.json HTTP/1.1\r\nHost: api\r\n\r\n';
    const slow = await open(up.ports.publicPort);
    slow.socket.pause();
    slow.socket.write(asked.repeat(24));
    // Asked after them, on a connection of its own, and answered: theirs were read by then.
    const beside = await open(up.ports.publicPort);
    beside.socket.write(asked.replace('\r\n\r\n', '\r\nConnection: close\r\n\r\n'));
    await beside.closed;
    const closing = up.close();
    assert.ok(await refuses(up.ports.publicPort));
    slow.socket.resume();
    await Promise.all([slow.closed, closing]);
    const answers: Array<readonly [string, boolean]> = [];
    for (let rest = slow.answered(); rest !== '';) {
        const [head, length] = /^HTTP\/1\.1 \d{3} [^]*?\r\ncontent-length: (\d+)\r\n[^]*?\r\n\r\n/i.exec(rest) ?? ['', '0'];
        answers.push([head.slice(9, 12), head !== '' && rest.length >= head.length + Number(length)]);
        rest = head === '' ? '' : rest.slice(head.length + Number(length));
    }
    assert.equal(answers.filter(([status, whole]) => whole && (status === '200' || status === '503')).length, 24, JSON.stringify(answers));
    assert.equal(answers[0]?.[0], '200');
});

test('an IPv6 host: its listener up, its port said', async (t) => {
    if (!Object.values(networkInterfaces()).flat().some((each) => each?.address === '::1')) return t.skip('no ::1 on this machine');
    const up = await startApi(readApiSettings({ ...valid.environment, [CORE_SETTINGS.publicHost]: '::1', [CORE_SETTINGS.internalHost]: '::1' }), logger().logger);
    t.after(() => up.close());
    assert.ok(up.ports.publicPort > 0 && up.ports.internalPort > 0);
    await new Promise<void>((resolve, reject) => { connect(up.ports.publicPort, '::1').once('error', reject).once('connect', function (this: Socket) { this.destroy(); resolve(); }); });
});

test('what the database\'s client reads of the environment by itself is no setting: a variable of its own changes no start', WAITS, async (t) => {
    const process_ = run(t, main('api'), { ...valid.environment, PGTARGETSESSIONATTRS: 'none', PGPASSWORD: 'none' });
    await process_.line('core_started');
    process_.child.kill('SIGTERM');
    assert.deepEqual(await process_.ended, { code: 0, signal: null });
});

test('the ends\' parts add up to less than the bound that cuts them, the pool\'s close with a statement still held 5 s of them (packages/db)', () => {
    for (const parts of [[API_DRAIN_MS, CUT_MS], [WORKER_DRAIN_MS, INGEST_WORKER_RELEASE_MS]]) assert.ok(parts.reduce((sum, part) => sum + part, 5_000) < END_MS, String(parts));
});

test('a stderr whose reader has gone ends nothing: the process answers on, and ends when told', WAITS, async (t) => {
    const process_ = api(t, '--import', THROWS('process.stderr.write(MARK);'));
    const port = Number((await process_.line('core_started')).publicPort);
    process_.child.stderr?.destroy();
    process_.child.kill('SIGUSR2');
    for (let i = 0; i < 2; i++) {
        const asked = await open(port);
        asked.socket.write('GET /v1/openapi.json HTTP/1.1\r\nHost: api\r\nConnection: close\r\n\r\n');
        await asked.until(/^HTTP\/1\.1 200 /);
        await asked.closed;
    }
    process_.child.kill('SIGTERM');
    assert.deepEqual(await process_.ended, { code: 0, signal: null });
});

test('a main reads the environment file its argument names, the environment holding none of it', WAITS, async (t) => {
    const file = valid.file('environment', Object.entries(valid.environment).map(([name, value]) => `${name}=${value}\n`).join(''));
    const process_ = run(t, [join(import.meta.dirname, 'apiMain.ts'), file], {});
    await process_.line('core_started');
    process_.child.kill('SIGTERM');
    assert.deepEqual(await process_.ended, { code: 0, signal: null });
    const worker = run(t, [join(import.meta.dirname, 'workerMain.ts'), file], {});
    assert.deepEqual(await worker.ended, { code: 1, signal: null });
    assert.deepEqual(worker.lines.map(({ message, codeClass }) => [message, codeClass]), [['core_failed', 'connection']], 'past its settings, at the database');
    const none = run(t, [join(import.meta.dirname, 'workerMain.ts'), join(folder, 'none')], valid.environment);
    assert.deepEqual(await none.ended, { code: 1, signal: null });
    assert.deepEqual(none.lines.map(({ message, setting, reason }) => [message, setting, reason]), [['core_start_refused', '.env', 'unreadable']], 'one that is not there');
});

test('a port another process holds: refused by its setting\'s name, exit 1', WAITS, async (t) => {
    const holder = createServer();
    await new Promise<void>((resolve) => { holder.listen(0, '127.0.0.1', resolve); });
    t.after(() => { holder.close(); });
    const { port } = holder.address() as { readonly port: number };
    for (const setting of [CORE_SETTINGS.publicPort, CORE_SETTINGS.internalPort]) {
        const refused = run(t, main('api'), { ...valid.environment, [setting]: String(port) });
        assert.deepEqual(await refused.ended, { code: 1, signal: null });
        assert.deepEqual(refused.lines.map((line) => [line.message, line.setting, line.reason]), [['core_start_refused', setting, 'address_in_use']]);
        assert.equal(refused.stderr(), '');
    }
});

test('an end past its bound is cut: one closed line, exit 1', WAITS, async (t) => {
    const script = `import { ownProcess } from ${JSON.stringify(join(import.meta.dirname, 'own.ts'))};
        ownProcess('worker', ({ logger }) => { logger.process('INFO', 'core_started', { process: 'worker' }); setInterval(() => {}, 1_000); return new Promise(() => {}); }, 200);`;
    const process_ = run(t, ['--input-type=module', '-e', script]);
    await process_.line('core_started');
    process_.child.kill('SIGTERM');
    assert.deepEqual(await process_.ended, { code: 1, signal: null });
    assert.deepEqual(process_.lines.slice(1).map(({ message, process: name, why }) => [message, name, why]), [['core_failed', 'worker', 'end']]);
});

test('the last lines are out before the process is, however many its reader has still to take', WAITS, async (t) => {
    const script = `import { ownProcess } from ${JSON.stringify(join(import.meta.dirname, 'own.ts'))};
        ownProcess('worker', async ({ logger }) => {
            for (let i = 0; i < 4_000; i++) logger.process('INFO', 'core_started', { process: 'worker' });
            process.stderr.write('written');
            return 0;
        });`;
    const process_ = run(t, ['--input-type=module', '-e', script]);
    // Read once all of them are written: or, where a pipe's writes wait for its reader, a moment after the first.
    process_.child.stdout?.pause();
    await within(once(process_.child.stderr!, 'data'), 2_000, undefined);
    process_.child.stdout?.resume();
    assert.deepEqual([await process_.ended, process_.lines.length], [{ code: 0, signal: null }, 4_000]);
});

test('a reader that takes no last line keeps no process', WAITS, async (t) => {
    const script = `import { ownProcess } from ${JSON.stringify(join(import.meta.dirname, 'own.ts'))};
        const { write } = process.stdout;
        process.stdout.write = (text, told) => (text === '' ? false : write.call(process.stdout, text, told));
        setInterval(() => {}, 1_000);
        ownProcess('worker', async ({ logger }) => {
            logger.process('INFO', 'core_started', { process: 'worker' });
            setTimeout(() => { throw new Error('once it is on its way out'); }, 100);
            return 0;
        });`;
    const process_ = run(t, ['--input-type=module', '-e', script]);
    assert.deepEqual(await process_.ended, { code: 0, signal: null });
    assert.deepEqual(process_.lines.map(({ message }) => message), ['core_started'], 'and what fails by then is no second end');
});

test('a composition whose end fails: one closed line that says so, exit 1; one that comes up once it is told to stop is ended all the same', WAITS, async () => {
    const owned = (told: AbortSignal) => {
        const { lines, logger: writes } = logger();
        return { lines, owned: { environment: {}, environmentFile: null, logger: writes, told } };
    };
    const failing = new AbortController();
    const first = owned(failing.signal);
    const ended = live('api', first.owned, async () => ({ ports: { publicPort: 1, internalPort: 2 }, close: () => Promise.reject(new TypeError('MARK')) }));
    await Promise.resolve();
    failing.abort('SIGTERM');
    assert.equal(await ended, 1);
    assert.deepEqual(first.lines.at(-1)?.message, 'core_failed', JSON.stringify(first.lines));
    assert.deepEqual([first.lines.at(-1)?.why, first.lines.at(-1)?.failure], ['end', 'TypeError']);
    const late = new AbortController();
    const second = owned(late.signal);
    let closed = 0;
    let come: () => void = () => {};
    const whole = live('worker', second.owned, () => new Promise((resolve) => { come = () => resolve({ close: async () => { closed += 1; } }); }));
    late.abort('SIGINT');
    come();
    assert.deepEqual([await whole, closed, second.lines.map(({ message, signal }) => [message, signal])], [0, 1, [['core_stopped', 'SIGINT']]]);
});

test('a worker whose database does not answer: its start\'s failure by its code, exit 1, no value in its line; told to stop while it starts, exit 0; told so and its start then refused, the start\'s failure, exit 1', WAITS, async (t) => {
    const refused = run(t, main('worker'));
    assert.deepEqual(await refused.ended, { code: 1, signal: null });
    assert.deepEqual(refused.lines.map(({ message, why, codeClass, transient }) => [message, why, codeClass, transient]), [['core_failed', 'start', 'connection', true]]);
    assert.ok(!`${JSON.stringify(refused.lines)}${refused.stderr()}`.includes(valid.mark));
    // A server that takes the connection and says nothing: the start waits for it, and the stop does not wait for the start.
    const taken: Socket[] = [];
    const silent = createServer((socket) => { taken.push(socket); });
    await new Promise<void>((resolve) => { silent.listen(0, '127.0.0.1', resolve); });
    t.after(() => { for (const socket of taken) socket.destroy(); silent.close(); });
    const reached = new Promise<void>((resolve) => { silent.once('connection', () => resolve()); });
    const { port } = silent.address() as { readonly port: number };
    const mine = testEnvironment(mkdtempSync(join(folder, 'silent-')), `postgresql://svc_core:MARK@127.0.0.1:${port}/MARK`);
    const starting = run(t, main('worker'), mine.environment);
    await reached;
    starting.child.kill('SIGTERM');
    assert.deepEqual(await starting.ended, { code: 0, signal: null });
    assert.deepEqual(starting.lines.map(({ message }) => message), ['core_stopped']);
    // And one that refuses its password once it is told to stop: the start's failure, told or not.
    let told: () => void = () => {};
    const stopped = new Promise<void>((resolve) => { told = resolve; });
    const fields = ['SFATAL', 'VFATAL', 'C28P01', 'Mpassword authentication failed'].map((field) => Buffer.from(`${field}\0`));
    const refusing = createServer((socket) => {
        taken.push(socket);
        socket.on('error', () => {});
        socket.once('data', () => { void stopped.then(() => socket.write(frame('E', Buffer.concat([...fields, Buffer.alloc(1)])))); });
    });
    await new Promise<void>((resolve) => { refusing.listen(0, '127.0.0.1', resolve); });
    t.after(() => { refusing.close(); });
    const asked = new Promise<void>((resolve) => { refusing.once('connection', () => resolve()); });
    const late = testEnvironment(mkdtempSync(join(folder, 'refusing-')), `postgresql://svc_core:MARK@127.0.0.1:${(refusing.address() as { readonly port: number }).port}/MARK`);
    const failing = run(t, main('worker'), late.environment);
    await asked;
    failing.child.kill('SIGTERM');
    told();
    assert.deepEqual(await failing.ended, { code: 1, signal: null });
    assert.deepEqual(failing.lines.map(({ message, why, codeClass }) => [message, why, codeClass]), [['core_failed', 'start', '28']]);
});

/** The scratch database's address as a composition is handed it: the suite's own role, which a setting would refuse. */
const scratchUrl = (application?: string) => {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    if (application !== undefined) url.searchParams.set('application_name', application);
    return url.toString();
};
const logger = () => {
    const lines: Line[] = [];
    return { lines, logger: createCoreLogger({ sink: { write: (text: string) => { lines.push(JSON.parse(text) as Line); } } }) };
};
/** How many sessions of the scratch database pg_stat_activity says so of, but the suite's own, which last asked this. */
const sessions = async (where: string): Promise<number> => {
    const [row] = await s.sql.unsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM pg_catalog.pg_stat_activity WHERE datname = '${s.name}' AND query NOT LIKE '%pg_stat_activity%' AND ${where}`);
    return row?.n ?? 0;
};
const until = async (t: TestContext, holds: () => Promise<boolean>): Promise<void> => {
    while (!await holds()) {
        if (t.signal.aborted) throw new Error('the test ran out of time');
        await new Promise((resolve) => { setTimeout(resolve, 10); });
    }
};
/** What the API's internal listener answers the masker, its status. */
const askedByMasker = (port: number, path: string, headers: Readonly<Record<string, string>>, body: unknown): Promise<number> => new Promise((resolve, reject) => {
    const request = httpsRequest({
        host: '127.0.0.1', port, method: 'POST', path, agent: false, ...valid.authority.issue(SERVICE_IDENTITY.masker), ca: valid.authority.ca, checkServerIdentity: () => undefined,
        headers: { ...headers, 'content-type': 'application/json' },
    }, (answer) => {
        resolve(answer.statusCode ?? 0);
        answer.resume();
    });
    request.on('error', reject);
    request.end(JSON.stringify(body));
});
/** A request whose one statement reads core.oauth_refresh_tokens, and asks no credential before it. */
const FORM = `grant_type=refresh_token&refresh_token=${'A'.repeat(43)}&client_id=${encodeURIComponent('https://host.example/client.json')}`;
const TOKEN = `POST /oauth/token HTTP/1.1\r\nHost: api\r\nContent-Type: application/x-www-form-urlencoded\r\nContent-Length: ${FORM.length}\r\n\r\n${FORM}`;

test('the API\'s drain, a request held by a lock on the table its statement reads: let go within it, answered by its route; past it, its statement ended and the request answered 503 deadline_exceeded; the pool closed after either', WAITS, async (t) => {
    const settings = { ...readApiSettings(valid.environment), database: { url: scratchUrl(), max: 3 } };
    for (const [drainMs, letGo, status, problem] of [[20_000, true, 400, undefined], [100, false, 503, 'deadline_exceeded']] as const) {
        const { lines, logger: writes } = logger();
        const up = await startApi(settings, writes);
        const lock = await s.sql.reserve();
        try {
            await lock`BEGIN`;
            await lock`LOCK TABLE core.oauth_refresh_tokens IN ACCESS EXCLUSIVE MODE`;
            const held = await open(up.ports.publicPort);
            held.socket.write(TOKEN);
            await until(t, async () => await sessions("wait_event_type = 'Lock' AND query LIKE '%oauth_refresh_tokens%'") === 1);
            const since = performance.now();
            const closing = up.close({ drainMs });
            assert.ok(await refuses(up.ports.publicPort), 'no connection is taken more');
            if (letGo) await lock`ROLLBACK`;
            assert.match(await held.until(/\r\n\r\n\{.*\}$/s), new RegExp(`^HTTP/1\\.1 ${status} [^]*connection: close`, 'i'));
            await closing;
            assert.ok(performance.now() - since < API_DRAIN_MS / 2, 'ended by the drain given, not by the request\'s own deadline');
            assert.deepEqual(lines.map(({ message, operation, status: answered, problem: code }) => [message, operation, answered, code]), [['http_answered', 'oauthToken', status, problem]]);
        } finally {
            await lock`ROLLBACK`.catch(() => {});
            lock.release();
        }
        // A backend takes its own moment to go once its connection has closed.
        await until(t, async () => await sessions("query LIKE '%oauth_refresh_tokens%' AND query NOT LIKE 'LOCK%'") === 0);
    }
});

test('requests read behind one held at the stop, and one come after it on the same connection: each answered in its turn, refused as past its deadline, the connection closed behind the last', WAITS, async (t) => {
    const up = await startApi({ ...readApiSettings(valid.environment), database: { url: scratchUrl(), max: 2 } }, logger().logger);
    const lock = await s.sql.reserve();
    try {
        await lock`BEGIN`;
        await lock`LOCK TABLE core.oauth_refresh_tokens IN ACCESS EXCLUSIVE MODE`;
        const behind = 'GET /v1/openapi.json HTTP/1.1\r\nHost: api\r\n\r\n';
        const held = await open(up.ports.publicPort);
        held.socket.write(`${TOKEN}${behind}`);
        await until(t, async () => await sessions("wait_event_type = 'Lock' AND query LIKE '%oauth_refresh_tokens%'") === 1);
        const closing = up.close();
        held.socket.write(behind);
        // Read by now: the connection that comes after it is refused, and that refusal is after its bytes.
        assert.ok(await refuses(up.ports.publicPort));
        await lock`ROLLBACK`;
        await held.closed;
        const answers = [...held.answered().matchAll(/HTTP\/1\.1 (\d{3}) [^]*?\r\n\r\n/g)];
        assert.deepEqual(answers.map(([head, status]) => [status, /^connection: close/im.test(head)]), [['400', false], ['503', false], ['503', true]], held.answered());
        await closing;
    } finally {
        await lock`ROLLBACK`.catch(() => {});
        lock.release();
        await up.close().catch(() => {});
    }
});

test('the API\'s pool opens as many connections as its setting says and no more: six requests held by a lock, all answered by two', WAITS, async (t) => {
    const up = await startApi({ ...readApiSettings(valid.environment), database: { url: scratchUrl(), max: 2 } }, logger().logger);
    const lock = await s.sql.reserve();
    try {
        await lock`BEGIN`;
        await lock`LOCK TABLE core.oauth_refresh_tokens IN ACCESS EXCLUSIVE MODE`;
        const held = await Promise.all(Array.from({ length: 6 }, () => open(up.ports.publicPort)));
        for (const { socket } of held) socket.write(TOKEN);
        await until(t, async () => await sessions("wait_event_type = 'Lock' AND query LIKE '%oauth_refresh_tokens%'") >= 2);
        await lock`ROLLBACK`;
        for (const each of held) assert.match(await each.until(/\r\n\r\n\{.*\}$/s), /^HTTP\/1\.1 400 /);
        assert.equal(await sessions("query LIKE '%oauth_refresh_tokens%' AND query NOT LIKE 'LOCK%'"), 2);
    } finally {
        await lock`ROLLBACK`.catch(() => {});
        lock.release();
        await up.close();
    }
});

test('the API verifies an admission\'s ticket with the key of its setting\'s file: one of that key goes past it, to its body, and one of another is no ticket', WAITS, async (t) => {
    const settings = readApiSettings(valid.environment);
    const up = await startApi(settings, logger().logger);
    t.after(() => up.close());
    const idempotencyKey = randomUUID();
    const asked = (bytes: Uint8Array) => {
        const ticket = testTicket({ subject: 'person', projectId: 'prj_ends', spaceId: 'default', idempotencyKey, incarnationId: 'a'.repeat(32), nowMs: Date.now(), key: ticketKeyOf(bytes) });
        return askedByMasker(up.ports.internalPort, '/v1/ingest', { [ADMISSION_TICKET_HEADER]: ticket, 'x-memory-project-id': 'prj_ends', 'x-memory-cluster-id': 'default' }, {});
    };
    assert.deepEqual([await asked(settings.ticketKey), await asked(randomBytes(32))], [400, 401]);
});

test('the masker\'s certificates\' document served as its file holds it, its root\'s revocations among them', WAITS, async () => {
    const anchor = mintTestAnchor();
    const now = Math.floor(Date.now() / 1000);
    const certificate = certify(anchor.principal, generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey, { env: 'dev', use: 'ingress-p256', ver: 1, nbf: now - 60, exp: now + 3_600 });
    const document = { certificates: [certificate], rootRevocations: [signRevocation(anchor.recovery, mintTestAnchor().principal.kid)] };
    const environment = { ...valid.environment, [CORE_SETTINGS.maskerCertificatesFile]: valid.file('revoked.json', JSON.stringify(document), 0o644) };
    const up = await startApi(readApiSettings(environment), logger().logger);
    try {
        const answer = await fetch(`http://127.0.0.1:${up.ports.publicPort}/v1/masker/certificates`);
        assert.equal(answer.status, 200);
        assert.deepEqual(await answer.json(), document);
    } finally {
        await up.close({ drainMs: 0 });
    }
});

test('an authorities\' file whose certificates nothing parts: each is the channel\'s, the masker answered under the last', WAITS, async (t) => {
    const ca = valid.file('authorities', `${testAuthority('another').ca.trim()}${valid.authority.ca.trim()}`, 0o644);
    const up = await startApi(readApiSettings({ ...valid.environment, [CORE_SETTINGS.tlsCaFile]: ca }), logger().logger);
    t.after(() => up.close());
    assert.equal(await askedByMasker(up.ports.internalPort, '/v1/nowhere', {}, {}), 404);
});

test('past the drain a request whose route does not end -- at the provider\'s key set, which no request\'s signal stops -- is answered by the boundary alone before the process goes on to its pool', WAITS, async (t) => {
    let asking: () => void = () => {};
    const asked = new Promise<void>((resolve) => { asking = resolve; });
    t.mock.method(globalThis, 'fetch', () => {
        asking();
        return new Promise(() => {});
    });
    const { lines, logger: writes } = logger();
    const settings = readApiSettings(valid.environment);
    const up = await startApi(settings, writes);
    const segment = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const providerToken = `${segment({ alg: 'ES256', kid: 'ends' })}.${segment({})}.${Buffer.alloc(64).toString('base64url')}`;
    const key = await generateClientKey();
    const proof = await exchangeProof(key, { origin: String(settings.publicOrigins[0]), iat: Math.floor(Date.now() / 1000), providerToken });
    const body = JSON.stringify({ providerToken, clientKey: key.publicJwk, nonceSalt: newNonceSalt(), proof });
    const held = await open(up.ports.publicPort);
    held.socket.write(`POST /v1/sessions HTTP/1.1\r\nHost: api\r\nContent-Type: application/json\r\nContent-Length: ${body.length}\r\n\r\n${body}`);
    await asked;
    await up.close({ drainMs: 50 });
    assert.deepEqual(lines.map(({ message, operation, status, problem }) => [message, operation, status, problem]), [['http_answered', 'createSession', 503, 'deadline_exceeded']]);
    await held.until(/^HTTP\/1\.1 503 [^]*"code":"deadline_exceeded"/);
});

test('a request answered leaves no deadline armed behind it', WAITS, async (t) => {
    const up = await startApi(readApiSettings(valid.environment), logger().logger);
    t.after(() => up.close());
    const [set, cleared] = [t.mock.method(globalThis, 'setTimeout'), t.mock.method(globalThis, 'clearTimeout')];
    const asked = await open(up.ports.publicPort);
    asked.socket.write('GET /v1/openapi.json HTTP/1.1\r\nHost: api\r\nConnection: close\r\n\r\n');
    await asked.closed;
    const armed = set.mock.calls.filter((call) => call.arguments[1] === REQUEST_DEADLINE_MS).map(({ result }) => result);
    assert.ok(armed.length > 0 && armed.every((timer) => cleared.mock.calls.some((call) => call.arguments[0] === timer)), `${armed.length} armed`);
});

// @lesson -- red with the worker starting no runner of the deletions or of their upkeep (worker.ts, startWorker): a Space whose mark is due
// and an upkeep asked are left as they are, nothing listening on their channels.
test('the worker listens for the deletions and for their upkeep: a Space\'s mark due and an upkeep asked, each told on its channel, are served', WAITS, async (t) => {
    const settings = { ...readWorkerSettings(valid.environment), database: { url: scratchUrl('ends-deletions'), max: 3 } };
    await s.sql`INSERT INTO core.users (subject) VALUES ('owner-ends-deletions')`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES ('prj_ends_deletions', 'owner-ends-deletions', 'Ends')`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES ('prj_ends_deletions', 'gone', 'Gone')`;
    const { logger: writes } = logger();
    const up = await startWorker(settings, writes);
    t.after(() => up.close({ drainMs: 50 }));
    // Marked past its due once the worker listens, so that only the channel's notification can wake it for the mark.
    await s.sql`UPDATE core.clusters SET deleted_at = now() - interval '1 hour' WHERE project_id = 'prj_ends_deletions' AND cluster_id = 'gone'`;
    await s.sql`SELECT pg_catalog.pg_notify('core_deletions', '')`;
    await until(t, async () => (await s.sql`SELECT 1 FROM core.clusters WHERE project_id = 'prj_ends_deletions'`).length === 0);
    await s.sql`INSERT INTO core.upkeep_asks (kind, target, horizon) VALUES ('table', 'audit_logs', 0)
        ON CONFLICT (kind, target) DO UPDATE SET asked = core.upkeep_asks.asked + 1, available_at = now()`;
    await s.sql`SELECT pg_catalog.pg_notify('core_upkeep', '')`;
    await until(t, async () => (await s.sql`SELECT 1 FROM core.upkeep_asks WHERE kind = 'table' AND target = 'audit_logs' AND asked > served`).length === 0);
});

// @lesson -- red with the API made without the account service its settings name (api.ts, startApi): projects created with nobody asked.
test('the API with the account port on asks the service for a project\'s place, by its key, and answers its refusal; with it off, it asks nobody', WAITS, async (t) => {
    const double = await accountServiceDouble(() => ({ status: 409, body: { error: { code: 'plan_limit', message: 'x' } } }));
    t.after(() => double.close());
    const key = await generateClientKey();
    const bearer = `gbs_${mintBearerSecret()}`;
    await new PostgresSessionStore(s.db).forSubject('creator-ends', 'mint', (tx) => tx.insert({
        use: 'admin', key: { jwk: key.publicJwk, thumbprint: key.thumbprint }, tokenHash: bearerSecretHash(bearer), createdAt: new Date(Date.now() - 1_000), expiresAt: new Date(Date.now() + 600_000),
    }));
    const answers: unknown[] = [];
    for (const on of [true, false]) {
        const settings = readApiSettings({ ...valid.environment, ...(on ? { [CORE_SETTINGS.accountsUrl]: double.service.baseUrl, [CORE_SETTINGS.accountsKeyFile]: valid.file('api-accounts-key', `${double.service.key}\n`) } : {}) });
        const up = await startApi({ ...settings, database: { url: scratchUrl('ends-api-accounts'), max: 2 } }, logger().logger);
        t.after(() => up.close());
        const [target, body, headers] = ['/v1/projects', JSON.stringify({ name: 'Ends' }), { 'content-type': 'application/json', 'idempotency-key': randomUUID() }];
        const proof = await requestProof(key, { method: 'POST', origin: String(settings.publicOrigins[0]), target, iat: Math.floor(Date.now() / 1000), bearer, body, headers });
        const answer = await fetch(`http://127.0.0.1:${up.ports.publicPort}${target}`, { method: 'POST', body, headers: { ...headers, authorization: `Bearer ${bearer}`, 'gb-request-proof': proof } });
        answers.push([(await answer.json() as { code: string }).code, double.asked.map(({ method, authorization }) => [method, authorization])]);
    }
    // With the port off it goes on to the masker, which this suite has none of, the service asked no more than the once.
    const once = [['PUT', `Bearer ${double.service.key}`]];
    assert.deepEqual(answers, [['plan_limit', once], ['masker_unavailable', once]]);
});

test('the worker with the account port on asks its changes and tells its counts as it starts, by its key; with it off, it keeps nothing of the port', WAITS, async (t) => {
    const double = await accountServiceDouble((asked) => (asked.method === 'GET' ? { status: 200, body: { cursor: 'c-1', more: false, projects: [], people: [] } } : { status: 204 }));
    t.after(() => double.close());
    const kept = async () => [...await s.sql<Array<{ cursor: string }>>`SELECT cursor FROM core.account_port WHERE counted_at IS NOT NULL`];
    const off = await startWorker({ ...readWorkerSettings(valid.environment), database: { url: scratchUrl('ends-accounts-off'), max: 3 } }, logger().logger);
    await off.close({ drainMs: 50 });
    assert.deepEqual([...await s.sql`SELECT 1 FROM core.account_port`], []);
    const environment = { ...valid.environment, [CORE_SETTINGS.accountsUrl]: double.service.baseUrl, [CORE_SETTINGS.accountsKeyFile]: valid.file('accounts-key', `${double.service.key}\n`) };
    const up = await startWorker({ ...readWorkerSettings(environment), database: { url: scratchUrl('ends-accounts'), max: 3 } }, logger().logger);
    t.after(() => up.close({ drainMs: 50 }));
    await until(t, async () => (await kept()).length === 1);
    assert.deepEqual([await kept(), double.asked.map(({ method, authorization }) => [method, authorization])], [[{ cursor: 'c-1' }], [['GET', `Bearer ${double.service.key}`], ['POST', `Bearer ${double.service.key}`]]]);
});

// @lesson -- red with the runners' ends awaited one after another (worker.ts, startWorker's close): the runners end at once, so that an
// upkeep's pass waiting on a lock keeps no other runner's end behind it, the ingest's hand-back of its jobs among them.
test('the worker\'s end while the upkeep\'s pass waits on a lock: the job waiting on the models handed back past its drain all the same, the lock still held', WAITS, async (t) => {
    const double = await openaiDouble(() => ({ hang: true }));
    t.after(() => double.close());
    const environment = { ...valid.environment, [MODEL_SETTINGS.baseUrl]: double.url };
    const settings = { ...readWorkerSettings(environment), database: { url: scratchUrl('ends-held'), max: 3 } };
    await s.sql`INSERT INTO core.users (subject) VALUES ('owner-ends-held')`;
    const [project] = await s.sql<Array<{ incarnation_id: string }>>`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES ('prj_ends_held', 'owner-ends-held', 'Ends') RETURNING incarnation_id`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name, current_epoch) VALUES ('prj_ends_held', 'default', 'Default Space', 0)`;
    const memoryId = '2'.padStart(32, '0');
    await enqueueIngestJob(s.db, {
        jobId: `job_${memoryId}`, projectId: 'prj_ends_held', clusterId: 'default', memoryId, subject: 'owner-ends-held', projectIncarnationId: project!.incarnation_id,
        request: { source: { type: 'text', content: 'The lease of the TEST depot.', memoryId, entityAnchors: [], epoch: 0 } },
        idempotencyKeyDigest: 'c'.repeat(64), requestFingerprint: 'e'.repeat(64),
    }, new Date());
    const stage = await firstStageOf(s.db, `job_${memoryId}`);
    const { logger: writes } = logger();
    const up = await startWorker(settings, writes);
    await double.arrived(1);
    // The upkeep's table held by this suite; an upkeep asked, and its pass's claim waiting on the lock.
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    t.after(() => release());
    let taken!: () => void;
    const lockTaken = new Promise<void>((resolve) => { taken = resolve; });
    const holder = s.sql.begin(async (tx) => {
        await tx.unsafe('LOCK TABLE core.upkeep_asks IN ACCESS EXCLUSIVE MODE');
        taken();
        await released;
    });
    await lockTaken;
    await s.sql`SELECT pg_catalog.pg_notify('core_upkeep', '')`;
    await until(t, async () => (await s.sql`SELECT 1 FROM pg_stat_activity WHERE application_name = 'ends-held' AND wait_event_type = 'Lock'`).length > 0);
    const closing = up.close({ drainMs: 50 });
    const handedBack = async () => (await s.sql<Array<{ state: string }>>`SELECT state FROM core.ingest_jobs WHERE job_id = ${stage}`)[0]!.state === 'queued';
    for (const until5s = Date.now() + 5_000; !(await handedBack()) && Date.now() < until5s;) await new Promise((resolve) => setTimeout(resolve, 20));
    const back = await handedBack();
    release();
    await holder;
    await closing;
    assert.ok(back, 'handed back while the lock still held the upkeep\'s pass');
    const [job] = await s.sql<Array<{ state: string; attempts: number }>>`SELECT state, attempts FROM core.ingest_jobs WHERE job_id = ${stage}`;
    assert.deepEqual(job, { state: 'queued', attempts: 0 });
    // Its job taken out of the queue the lessons after share.
    await s.sql`DELETE FROM core.ingest_jobs WHERE project_id = 'prj_ends_held'`;
});

test('the worker\'s end, its first stage waiting on the models: past its drain the job is handed back, queued, its attempt not counted, the next worker\'s to take; the pool and the listening closed', WAITS, async (t) => {
    const double = await openaiDouble(() => ({ hang: true }));
    t.after(() => double.close());
    const environment = { ...valid.environment, [MODEL_SETTINGS.baseUrl]: double.url };
    const settings = { ...readWorkerSettings(environment), database: { url: scratchUrl('ends'), max: 3 } };
    await s.sql`INSERT INTO core.users (subject) VALUES ('owner-ends')`;
    const [project] = await s.sql<Array<{ incarnation_id: string }>>`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES ('prj_ends', 'owner-ends', 'Ends') RETURNING incarnation_id`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name, current_epoch) VALUES ('prj_ends', 'default', 'Default Space', 0)`;
    const memoryId = '1'.padStart(32, '0');
    await enqueueIngestJob(s.db, {
        jobId: `job_${memoryId}`, projectId: 'prj_ends', clusterId: 'default', memoryId, subject: 'owner-ends', projectIncarnationId: project!.incarnation_id,
        request: { source: { type: 'text', content: 'The lease of the TEST depot.', memoryId, entityAnchors: [], epoch: 0 } },
        idempotencyKeyDigest: 'b'.repeat(64), requestFingerprint: 'f'.repeat(64),
    }, new Date());
    const stage = await firstStageOf(s.db, `job_${memoryId}`);
    const { lines, logger: writes } = logger();
    const up = await startWorker(settings, writes);
    await double.arrived(1);
    assert.ok(await sessions("application_name = 'ends'") >= 2, 'its pool, and its listening');
    await up.close({ drainMs: 50 });
    const [job] = await s.sql<Array<{ state: string; attempts: number; lease_id: string | null }>>`SELECT state, attempts, lease_id FROM core.ingest_jobs WHERE job_id = ${stage}`;
    assert.deepEqual(job, { state: 'queued', attempts: 0, lease_id: null }, JSON.stringify(lines));
    assert.deepEqual(lines.filter(({ message }) => message === 'job_attempt_ended').map(({ state }) => state), ['released']);
    await until(t, async () => await sessions("application_name = 'ends'") === 0);
});
