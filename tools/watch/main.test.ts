// The watch's round whole (main.ts), on doubles of each part and the suites' own cluster: every check within its bound where each part
// answers, a part that stops answering its own check past it, said by a code alone, the API's processes counted against those the
// installation runs; the runtimes' and the fill's sidecars; the rounds' cadence in virtual time, and the watch's health by its last round.
//
// @lesson -- red where a round calls an installation well with a part down, its certificate one a client refuses or a process missing, reads
// a part it does not name or skips one it does, the slowest among them, asks a public part by another name or an address otherwise than a
// URL writes it, takes an answer past its bound or of another form, lets a word a part answers into a check or one source's fault into
// another's; where a change is not said or told, a command takes a setting refused or more words, a sidecar answers otherwise than its form or
// does not end when it is told to; where the rounds begin otherwise than a period apart, start to start, or the watch calls itself well with
// no round ended or its last one long past.

import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs, { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { syncBuiltinESMExports } from 'node:module';
import { createServer as createNetServer, type AddressInfo } from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { keyPem, testIdentity, type CertificateTerms } from '../../packages/masker-wire/src/testing/certificates.ts';
import { createScratchDatabase, maintenanceUrl } from '../../services/core/src/repositories/testing/scratchDatabase.ts';
import { WORKER_CHANNELS } from './database.ts';
import { copiesAnswered, copiesStatusOf, every, fillAnswered, healthy, readAll, round, ROUND_LATE_MS } from './main.ts';
import type { WatchSettings } from './settings.ts';
import { DEFAULT_BOUNDS, evaluate, Watcher, type Change, type Check } from './states.ts';
import { closedPort } from './testing/closedPort.ts';
import { trusting } from './testing/trusting.ts';

/** The psql the suites' cluster is read by, the CI's own; the one on the PATH where none is given. */
const PSQL = process.env['GENESYSBRAIN_PSQL'] ?? 'psql';
/** Words a part may answer of its own, in a reason, a body or a failure: none of them may reach a check. */
const REMOTE = 'TEST remote words';

const listen = (server: Server | ReturnType<typeof createNetServer>, at?: string): Promise<number> =>
    new Promise((resolve) => (at === undefined ? server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)) : server.listen(at, () => resolve(0))));
/** A command of main.ts run to its end, or ended at 10 s: its exit code, its lines, and what it wrote on stderr. */
const command = (args: readonly string[], env: Record<string, string>): Promise<{ code: number | null; lines: Array<Record<string, unknown>>; stderr: string }> => new Promise((resolve) => {
    const child = spawn(process.execPath, [join(import.meta.dirname, 'main.ts'), ...args], { env: { PATH: process.env['PATH'], TZ: 'UTC', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => { out += chunk.toString(); });
    child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString(); });
    const timer = setTimeout(() => child.kill(), 10_000);
    child.on('close', (code) => {
        clearTimeout(timer);
        resolve({ code, lines: out.split('\n').filter(Boolean).map((line) => JSON.parse(line) as Record<string, unknown>), stderr });
    });
});
/** A port the loopback had free a moment ago, for a command that takes no port 0. */
const freePort = (): Promise<number> => new Promise((resolve) => {
    const server = createNetServer();
    server.listen(0, '127.0.0.1', () => { const port = (server.address() as AddressInfo).port; server.close(() => resolve(port)); });
});
/** One of main.ts's sidecars, started with `env` alone and ended after the lesson, and the fields of its line saying it started. */
async function sidecar(t: TestContext, name: 'runtimes' | 'fill', env: Record<string, string>): Promise<{ child: ChildProcess; line: Record<string, unknown> }> {
    const child = spawn(process.execPath, [join(import.meta.dirname, 'main.ts'), name], { env: { PATH: process.env['PATH'], TZ: 'UTC', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    t.after(() => { child.kill(); });
    const line = await new Promise<Record<string, unknown>>((resolve, reject) => {
        let out = '';
        child.stdout.on('data', (chunk: Buffer) => {
            out += chunk.toString();
            const found = out.split('\n').slice(0, -1).find((l) => l.includes(`watch_${name}_started`));
            if (found !== undefined) resolve(JSON.parse(found) as Record<string, unknown>);
        });
        child.on('exit', (code) => reject(new Error(`the sidecar ended: ${code}`)));
    });
    return { child, line };
}
/** A folder of the lesson's own, removed after it. */
function folderOf(t: TestContext): string {
    const dir = mkdtempSync(join(tmpdir(), 'gbw-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    return dir;
}
/** Settings that name no part; the database's socket in a folder of the lesson's own, where none listens: its read fails at once, on any host. */
const nothingNamed = (dir: string): WatchSettings => ({
    installation: 'TEST', everyMs: 60_000, statusPort: 0, database: { PGHOST: dir, PGPORT: '5432', PGDATABASE: 'none', PGUSER: 'none' },
    corePods: null, corePort: 8080, coreProcesses: 1, maskerEdge: null, runtimes: null, pooler: null, front: null, copies: [],
    certificateFiles: [], volumes: [], fills: [], gpu: false, coreHost: null, edgeHost: null, issuer: null, bounds: DEFAULT_BOUNDS,
});
/** A round's checks by their keys, at the watch's clock. */
const checksOf = (readings: Awaited<ReturnType<typeof readAll>>): Record<string, Check> =>
    Object.fromEntries(evaluate(readings, DEFAULT_BOUNDS, Date.now()).map((c) => [c.key, c]));
/** A round's values by their checks' keys. */
const valuesOf = (readings: Awaited<ReturnType<typeof readAll>>): Record<string, string> =>
    Object.fromEntries(evaluate(readings, DEFAULT_BOUNDS, Date.now()).map((c) => [c.key, c.value]));
/** A copies' status as its sidecar serves it (tools/copies/main.ts), at `now`: each step done within its bound, of the running version. */
const copiesStatus = (now: number, over: Record<string, unknown> = {}): Record<string, unknown> => {
    const at = (ms: number): string => new Date(now - ms).toISOString();
    return {
        series: 'series-1', version: '1.2.3', checkedAt: at(0), whole: { doneAt: at(3_500_000), bytes: 1_000, failedAt: null, failure: null, orphans: 0 },
        folder: { doneAt: at(7_100_000), version: '1.2.3', failedAt: null, failure: null, orphans: 0 }, prune: { doneAt: at(3_500_000), failedAt: null, failure: null, heldBack: false },
        archive: { state: 'archiving', waiting: 0, oldestAt: null }, unprotected: { state: 'measured', since: at(20_000), seconds: 20, atLeast: false }, volume: { bytes: 1_000, free: 500 }, ...over,
    };
};
/** The round's one row as psql answers it: nothing owed, no lock waited on, the worker on each channel. */
const wellRound = (): Record<string, unknown> => {
    const none = { n: 0, oldest: null };
    return { now: new Date().toISOString(), spaces: none, projects: none, endUsers: none, erasures: none, queue: none, locks: none, listening: WORKER_CHANNELS,
        archiver: { archived: 0, failed: 0, lastArchivedAt: null, lastFailedAt: null }, archiving: false };
};

test('@lesson a round: each part within its bound where each answers; one stopped, one of the API\'s processes missing, or a database not there, past it by its code', { timeout: 60_000 }, async (t) => {
    const scratch = await createScratchDatabase();
    const core = createServer((_q, r) => r.writeHead(200, { 'content-type': 'application/json' }).end('{"certificates":[]}'));
    const issuer = createServer((q, r) => r.writeHead(q.url === '/.well-known/openid-configuration' ? 200 : 404).end('{}'));
    const pooler = createNetServer((socket) => socket.on('data', () => socket.write('N')));
    const runtimes = createServer((_q, r) => r.writeHead(200).end(JSON.stringify({ ner: { ok: true, status: 200 }, judge: { ok: true, status: 200 } })));
    const [corePort, issuerPort, poolerPort, runtimesPort] = [await listen(core), await listen(issuer), await listen(pooler), await listen(runtimes)];
    try {
        const url = new URL(maintenanceUrl());
        const settings: WatchSettings = {
            installation: 'TEST', everyMs: 60_000, statusPort: 0,
            database: { PGHOST: url.hostname, PGPORT: url.port || '5432', PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password), PGDATABASE: scratch.name },
            corePods: '127.0.0.1', corePort, coreProcesses: 1, maskerEdge: null, runtimes: `http://127.0.0.1:${runtimesPort}/`,
            pooler: { host: '127.0.0.1', port: poolerPort }, front: null, copies: [], certificateFiles: [], volumes: [['scratch', tmpdir()]], fills: [], gpu: false,
            coreHost: null, edgeHost: null, issuer: `http://127.0.0.1:${issuerPort}`, bounds: DEFAULT_BOUNDS,
        };
        const read = async (s: WatchSettings) => checksOf(await readAll(s, PSQL));
        const well = await read(settings);
        for (const key of ['core.health', 'issuer.health', 'pooler.health', 'ner.health', 'judge.health', 'database.health', 'deletions.endUsers', 'worker.queue', 'database.locks']) {
            assert.equal(well[key]?.ok, true, `${key}: ${well[key]?.value}`);
        }
        assert.equal(well['worker.health']?.ok, false, 'no worker listens on the suites\' cluster');
        assert.equal(well['host.disk.scratch']?.ok !== undefined, true);
        // One of two processes the installation runs found at no address; then the pooler stopped, asked at a port nothing answers; then a
        // database the cluster does not hold.
        assert.equal((await read({ ...settings, coreProcesses: 2 }))['core.health']?.value, '1 of 2 answer; unresolved');
        const down = await read({ ...settings, pooler: { host: '127.0.0.1', port: await closedPort(t) } });
        assert.deepEqual([down['pooler.health']?.ok, down['pooler.health']?.value], [false, '0 of 1 answer; refused']);
        const unread = await read({ ...settings, database: { ...settings.database, PGDATABASE: 'genesysbrain_repository_test_none' } });
        assert.deepEqual([unread['database.health']?.ok, unread['database.health']?.value], [false, 'refused']);
    } finally {
        for (const server of [core, issuer, runtimes]) server.close();
        pooler.close();
        await scratch.drop();
    }
});

test('@lesson the runtimes\' sidecar answers each runtime\'s health from its own socket, at each ask', { timeout: 30_000 }, async (t) => {
    const dir = folderOf(t);
    const statuses = { ner: 200, judge: 503 };
    const servers = (['ner', 'judge'] as const).map((name) => createServer((_q, r) => r.writeHead(statuses[name]).end()));
    await Promise.all(servers.map((server, i) => listen(server, join(dir, `${['ner', 'judge'][i]}.sock`))));
    const port = await freePort();
    try {
        await sidecar(t, 'runtimes', { GENESYSBRAIN_WATCH_RUNTIMES_PORT: String(port), GENESYSBRAIN_MASKER_NER_SOCKET: join(dir, 'ner.sock'), GENESYSBRAIN_MASKER_JUDGE_SOCKET: join(dir, 'judge.sock') });
        const ask = async () => (await fetch(`http://127.0.0.1:${port}/`)).json();
        assert.deepEqual(await ask(), { ner: { ok: true, status: 200 }, judge: { ok: false, status: 503, why: 'status' } });
        statuses.judge = 200;
        statuses.ner = 500;
        assert.deepEqual(await ask(), { ner: { ok: false, status: 500, why: 'status' }, judge: { ok: true, status: 200 } });
        assert.equal((await fetch(`http://127.0.0.1:${port}/other`)).status, 404);
    } finally {
        for (const server of servers) server.close();
    }
});

test('@lesson the fill\'s sidecar serves its volume\'s fill alone; a round reads it as the volume\'s, and its absence as past its bound, refused', { timeout: 30_000 }, async (t) => {
    const dir = folderOf(t);
    const { line } = await sidecar(t, 'fill', { GENESYSBRAIN_WATCH_FILL_PORT: '0', GENESYSBRAIN_WATCH_FILL_PATH: dir });
    const url = `http://127.0.0.1:${Number(line['port'])}/`;
    const answer = await (await fetch(url)).json() as Record<string, unknown>;
    assert.deepEqual(Object.keys(answer).sort(), ['bytes', 'free'], 'its fill, nothing of what the volume holds');
    assert.equal((await fetch(`${url}other`)).status, 404);
    const read = async (at: string) => checksOf(await readAll({ ...nothingNamed(dir), fills: [['database', at]] }))['host.disk.database'];
    assert.match((await read(url))?.value ?? '', /% free of \d+ GiB$/);
    // Its absence: a fill asked at a port nothing answers.
    const gone = await read(`http://127.0.0.1:${await closedPort(t)}/`);
    assert.deepEqual([gone?.ok, gone?.value], [false, 'refused']);
});

// The kernel gives a container's first process no signal it does not ask for: one that ends here by the signal's own action would there go on.
// The database's image names SIGINT, as Postgres's own does, and SIGTERM is what any other is told by.
test('@lesson each sidecar ends by itself once told to, by either signal, so that the pod it stands in never waits for it', { timeout: 30_000 }, async (t) => {
    const dir = folderOf(t);
    const sockets = { GENESYSBRAIN_MASKER_NER_SOCKET: join(dir, 'ner.sock'), GENESYSBRAIN_MASKER_JUDGE_SOCKET: join(dir, 'judge.sock') };
    for (const signal of ['SIGINT', 'SIGTERM'] as const) {
        for (const [name, env] of [['runtimes', { ...sockets, GENESYSBRAIN_WATCH_RUNTIMES_PORT: String(await freePort()) }], ['fill', { GENESYSBRAIN_WATCH_FILL_PORT: '0', GENESYSBRAIN_WATCH_FILL_PATH: dir }]] as const) {
            const { child } = await sidecar(t, name, env);
            const ended = new Promise((resolve) => { child.on('exit', (code, by) => resolve({ code, by })); });
            child.kill(signal);
            assert.deepEqual(await ended, { code: 0, by: null }, `${name}, ${signal}`);
        }
    }
});

test('@lesson each database\'s copies read by its name: one that answers its status, each step its own check; one that does not, its health alone, past its bound', { timeout: 30_000 }, async (t) => {
    const now = Date.now();
    const failedAt = new Date(now).toISOString();
    const body = JSON.stringify(copiesStatus(now, { prune: { doneAt: null, failedAt, failure: 'store_refused', heldBack: false } }));
    const server = createServer((q, r) => (q.url === '/status' ? r.writeHead(200).end(body) : r.writeHead(404).end()));
    const port = await listen(server);
    try {
        const readings = await readAll({ ...nothingNamed(folderOf(t)), copies: [['database', `http://127.0.0.1:${port}/status`], ['issuer', `http://127.0.0.1:${port}/other`]] });
        const copies = evaluate(readings, DEFAULT_BOUNDS, Date.now()).filter((c) => c.key.startsWith('copies.'));
        assert.deepEqual(Object.fromEntries(copies.map((c) => [c.key, [c.ok, c.value]])), {
            'copies.database.health': [true, 'answers'], 'copies.database.whole': [true, 'done 1 h ago'],
            'copies.database.folder': [true, 'done 2 h ago, of the running version 1.2.3'], 'copies.database.prune': [false, `failed at ${failedAt}: store_refused`],
            'copies.database.archive': [true, 'archiving, 0 waiting'], 'copies.database.orphans': [true, 'none'],
            'copies.database.unprotected': [true, `not off the machine for 20 s, since ${new Date(now - 20_000).toISOString()}`], 'copies.issuer.health': [false, 'status 404'],
        });
    } finally {
        server.close();
    }
});

test('@lesson a copies\' status read of its form alone: each instant one, each count whole, each version a tag, each state its own; a failure not of the sidecar\'s codes other; any other form malformed', () => {
    const well = copiesStatus(Date.parse('2026-12-18T12:00:00.000Z'));
    const step = (name: string, over: Record<string, unknown>) => ({ ...well, [name]: { ...(well[name] as Record<string, unknown>), ...over } });
    assert.deepEqual(copiesStatusOf(well), well);
    assert.deepEqual(copiesStatusOf({ ...well, volume: null })?.volume, null);
    assert.deepEqual(copiesStatusOf(step('whole', { failedAt: '2026-12-18T12:00:00.000Z', failure: REMOTE }))?.whole.failure, 'other');
    assert.deepEqual(copiesStatusOf(step('folder', { failedAt: '2026-12-18T12:00:00.000Z', failure: 'store_slow' }))?.folder.failure, 'store_slow');
    assert.equal(copiesStatusOf(step('unprotected', { atLeast: true }))?.unprotected.atLeast, true, 'a lower bound said');
    const unformed: Array<[string, unknown]> = [
        ['an instant of no calendar', { ...well, checkedAt: '2026-02-31T12:00:00Z' }], ['an instant of words', step('whole', { doneAt: REMOTE })],
        ['a count below none', step('folder', { orphans: -1 })], ['a count not whole', step('whole', { bytes: 1.5 })],
        ['a version of words', { ...well, version: REMOTE }], ['a version past a tag\'s 128 characters', step('folder', { version: 'v'.repeat(129) })],
        ['an archive\'s state of its own', step('archive', { state: 'archived' })], ['a log\'s state of its own', step('unprotected', { state: 'lost' })],
        ['seconds below none', step('unprotected', { seconds: -1 })], ['a held back not a boolean', step('prune', { heldBack: 'yes' })],
        ['a lower bound not a boolean', step('unprotected', { atLeast: 'yes' })], ['a lower bound missing', step('unprotected', { atLeast: undefined })],
        ['a volume of another form', { ...well, volume: 5 }], ['a field missing', { ...well, archive: { state: 'archiving', waiting: 0 } }],
        ['a step missing', { ...well, prune: undefined }], ['no object', null], ['a list', []], ['words', REMOTE],
    ];
    for (const [what, value] of unformed) assert.equal(copiesStatusOf(value), null, what);
    assert.deepEqual(copiesAnswered({ ok: true, status: 200, body: JSON.stringify(well) }), { status: well });
    assert.deepEqual(copiesAnswered({ ok: true, status: 200, body: null }), { why: 'too_large' });
    assert.deepEqual(copiesAnswered({ ok: true, status: 200, body: 'null' }), { why: 'malformed' });
    assert.deepEqual(copiesAnswered({ ok: true, status: 200, body: REMOTE }), { why: 'malformed' });
    assert.deepEqual(copiesAnswered({ ok: false, status: 503, why: 'status' }), { why: 'status', status: 503 });
});

test('@lesson each runtime\'s health as its sidecar answers it, a failure by its code alone and any other word other; a runtime it does not answer, or a sidecar not at 200, down by the sidecar\'s own', { timeout: 30_000 }, async (t) => {
    let answer = { status: 200, body: '' };
    const sidecarDouble = createServer((_q, r) => r.writeHead(answer.status, { 'content-type': 'application/json' }).end(answer.body));
    const [port, gone] = [await listen(sidecarDouble), await closedPort(t)];
    const none: WatchSettings = { ...nothingNamed(folderOf(t)), runtimes: `http://127.0.0.1:${port}/` };
    const health = async (status: number, body: unknown, runtimes = none.runtimes) => {
        answer = { status, body: JSON.stringify(body) };
        const values = valuesOf(await readAll({ ...none, runtimes }));
        return ['ner', 'judge'].map((runtime) => values[`${runtime}.health`]);
    };
    try {
        const other = '0 of 1 answer; other';
        assert.deepEqual(await health(200, { ner: { ok: false, why: REMOTE }, judge: { ok: false } }), [other, other]);
        assert.deepEqual(await health(200, { ner: { ok: false, status: REMOTE }, judge: { ok: false, status: 99 } }), [other, other], 'a status of no HTTP\'s');
        assert.deepEqual(await health(200, { ner: { ok: false, why: 'timeout' }, judge: { ok: false, status: 503 } }), ['0 of 1 answer; timeout', '0 of 1 answer; status 503']);
        const malformed = '0 of 1 answer; malformed';
        assert.deepEqual(await health(200, { ner: { ok: 'yes' } }), [malformed, malformed], 'an ok not of its form, a runtime not answered');
        const both = { ner: { ok: true, status: 200 }, judge: { ok: true, status: 200 } };
        assert.deepEqual(await health(200, both), ['answers', 'answers']);
        const refused = '0 of 1 answer; status 503';
        assert.deepEqual(await health(503, both), [refused, refused], 'the same body, not at 200: no answer of the runtimes');
        const down = '0 of 1 answer; refused';
        assert.deepEqual(await health(200, both, `http://127.0.0.1:${gone}/`), [down, down]);
    } finally {
        sidecarDouble.close();
    }
});

test('@lesson the public parts asked by their public names: the masker\'s edge by its own, the front by the core\'s and the edge\'s; over plain HTTP no certificate read', { timeout: 30_000 }, async (t) => {
    const seen: string[] = [];
    const server = createServer((q, r) => { seen.push(`${q.headers.host} ${q.url}`); r.writeHead(200).end('{}'); });
    const base = `http://127.0.0.1:${await listen(server)}`;
    try {
        const values = valuesOf(await readAll({ ...nothingNamed(folderOf(t)), maskerEdge: `${base}/ready`, front: `${base}/`, issuer: base, coreHost: 'core.test', edgeHost: 'edge.test' }));
        assert.deepEqual(seen.sort(), [
            '127.0.0.1 /.well-known/openid-configuration', 'core.test /v1/masker/certificates', 'edge.test /.well-known/oauth-protected-resource/mcp', 'edge.test /ready',
        ]);
        assert.deepEqual(['masker.health', 'front.health', 'issuer.health'].map((key) => values[key]), ['answers', '2 of 2 answer', 'answers']);
        assert.deepEqual(Object.keys(values).filter((key) => key.endsWith('.certificate')), [], 'no handshake, no certificate');
    } finally {
        server.close();
    }
});

test('@lesson a handshake\'s certificate read over TLS: the masker\'s edge\'s, the front\'s by the core\'s name alone, the issuer\'s; an issuer over https that does not answer, refused', { timeout: 30_000 }, async (t) => {
    const seen: string[] = [];
    const authority = testIdentity({ commonName: 'TEST round authority' });
    trusting(t, authority);
    const under = (commonName: string, terms: Partial<CertificateTerms>) => {
        const identity = testIdentity({ commonName, issuer: authority, ...terms });
        return { key: keyPem(identity), cert: identity.certificate };
    };
    // Each name's certificate where the handshake asks it, the address's where it asks none, each with an end of its own.
    const server = createHttpsServer(under('TEST round address', { ipAddress: '127.0.0.1', notAfter: '310506070809Z' }), (q, r) => { seen.push(`${q.headers.host} ${q.url}`); r.writeHead(200).end('{}'); });
    server.addContext('core.test', under('TEST round core', { dnsName: 'core.test', notAfter: '320607080910Z' }));
    server.addContext('edge.test', under('TEST round edge', { dnsName: 'edge.test', notAfter: '330708091011Z' }));
    const [port, gone] = [await listen(server), await closedPort(t)];
    const base = `https://127.0.0.1:${port}`;
    const none = nothingNamed(folderOf(t));
    const read = async (s: WatchSettings) => {
        seen.length = 0;
        const values = valuesOf(await readAll(s));
        return { values, seen: seen.sort() };
    };
    try {
        const byCore = await read({ ...none, maskerEdge: `${base}/ready`, front: `${base}/`, issuer: base, coreHost: 'core.test' });
        assert.deepEqual(byCore.seen, ['127.0.0.1 /.well-known/openid-configuration', '127.0.0.1 /ready', 'core.test /v1/masker/certificates']);
        assert.equal(byCore.values['front.health'], 'answers');
        for (const [part, end] of [['edge', '2031-05-06'], ['front', '2032-06-07'], ['issuer', '2031-05-06']] as const) assert.match(byCore.values[`${part}.certificate`] ?? '', new RegExp(`^\\d+ days left, until ${end}$`), part);
        // The front asked by the edge's name alone, whose certificate is not the core's; an issuer over https whose port is closed.
        const byEdge = await read({ ...none, maskerEdge: `${base}/ready`, front: `${base}/`, issuer: `https://127.0.0.1:${gone}`, edgeHost: 'edge.test' });
        assert.deepEqual(byEdge.seen, ['edge.test /.well-known/oauth-protected-resource/mcp', 'edge.test /ready']);
        assert.match(byEdge.values['edge.certificate'] ?? '', /^\d+ days left, until 2033-07-08$/, 'the edge\'s by its own name');
        assert.equal(byEdge.values['front.certificate'], undefined);
        assert.equal(byEdge.values['issuer.certificate'], 'refused');
    } finally {
        server.close();
    }
});

test('@lesson a part whose certificate a client refuses is down, and its certificate past its bound: the masker\'s edge held to its public name, or to its address where it is given none, the front to both its names, the issuer to its own', { timeout: 30_000 }, async (t) => {
    const authority = testIdentity({ commonName: 'TEST refused authority' });
    const own = testIdentity({ commonName: 'TEST refused address', ipAddress: '127.0.0.1', issuer: authority, notAfter: '310506070809Z' });
    const server = createHttpsServer({ key: keyPem(own), cert: own.certificate }, (_q, r) => r.writeHead(200).end('{}'));
    const base = `https://127.0.0.1:${await listen(server)}`;
    t.after(() => { server.close(); });
    const settings: WatchSettings = { ...nothingNamed(folderOf(t)), maskerEdge: `${base}/ready`, front: `${base}/`, issuer: base, coreHost: 'core.test' };
    const read = async (edgeHost: string | null) => {
        const checks = checksOf(await readAll({ ...settings, edgeHost }));
        return Object.fromEntries(['masker.health', 'edge.certificate', 'front.health', 'front.certificate', 'issuer.health', 'issuer.certificate']
            .map((key) => [key, [checks[key]?.ok, checks[key]?.value.replace(/\d+ days/, 'N days')]]));
    };
    const [unknown, name, days] = ['certificate_authority', 'certificate_name', 'N days left, until 2031-05-06'];
    assert.deepEqual(await read('edge.test'), {
        'masker.health': [false, `0 of 1 answer; ${unknown}`], 'edge.certificate': [false, unknown], 'front.health': [false, `0 of 2 answer; ${unknown}`],
        'front.certificate': [false, unknown], 'issuer.health': [false, `0 of 1 answer; ${unknown}`], 'issuer.certificate': [false, unknown],
    }, 'of an authority the watch does not trust');
    trusting(t, authority);
    assert.deepEqual(await read('edge.test'), {
        'masker.health': [false, `0 of 1 answer; ${name}`], 'edge.certificate': [false, `${name}; ${days}`], 'front.health': [false, `0 of 2 answer; ${name}`],
        'front.certificate': [false, `${name}; ${days}`], 'issuer.health': [true, 'answers'], 'issuer.certificate': [true, days],
    }, 'the certificate of the address alone, asked by two names it does not hold');
    const byAddress = await read(null);
    assert.deepEqual([byAddress['masker.health'], byAddress['edge.certificate']], [[true, 'answers'], [true, days]]);
});

test('@lesson an authority of the installation\'s own is trusted once the watch is given it at its start by NODE_EXTRA_CA_CERTS; until then its certificates are refused, whatever NODE_TLS_REJECT_UNAUTHORIZED says', { timeout: 30_000 }, async (t) => {
    const dir = folderOf(t);
    const authority = testIdentity({ commonName: 'TEST installation authority' });
    const edge = testIdentity({ commonName: 'TEST installation edge', dnsName: 'edge.test', issuer: authority, notAfter: '310506070809Z' });
    const server = createHttpsServer({ key: keyPem(edge), cert: `${edge.certificate}${authority.certificate}` }, (_q, r) => r.writeHead(200).end());
    const port = await listen(server);
    t.after(() => { server.close(); });
    writeFileSync(join(dir, 'authorities.pem'), authority.certificate);
    writeFileSync(join(dir, 'database-url'), 'postgresql://watch@127.0.0.1/genesysbrain\n', { mode: 0o600 });
    const once = async (env: Record<string, string>) => {
        const { lines } = await command(['once'], { GENESYSBRAIN_WATCH_DATABASE_URL_FILE: join(dir, 'database-url'), GENESYSBRAIN_WATCH_DATABASE_HOST: dir,
            GENESYSBRAIN_WATCH_GPU: 'off', GENESYSBRAIN_WATCH_MASKER_EDGE: `https://127.0.0.1:${port}/`, EDGE_HOST: 'edge.test', ...env });
        return ['masker.health', 'edge.certificate'].map((key) => lines.find((l) => l['key'] === key)).map((l) => [l?.['ok'], String(l?.['value']).replace(/\d+ days/, 'N days')]);
    };
    const [alone, unverified, given] = await Promise.all([once({}), once({ NODE_TLS_REJECT_UNAUTHORIZED: '0' }), once({ NODE_EXTRA_CA_CERTS: join(dir, 'authorities.pem') })]);
    const refused = [[false, '0 of 1 answer; certificate_authority'], [false, 'certificate_authority']];
    assert.deepEqual([alone, unverified, given], [refused, refused, [[true, 'answers'], [true, 'N days left, until 2031-05-06']]]);
});

test('@lesson a part that answers other than 200 is none whatever its body, its status said; one that does not answer refused; a status of no form malformed, a volume not there unresolved, the key certificates unknown where no process answers; a certificates\' file read', { timeout: 30_000 }, async (t) => {
    const dir = folderOf(t);
    const identity = testIdentity({ commonName: 'TEST files', notAfter: '310506070809Z' });
    writeFileSync(join(dir, 'chain.pem'), identity.certificate);
    const bodies: Record<string, string> = {
        '/v1/masker/certificates': JSON.stringify({ certificates: [`${Buffer.from(JSON.stringify({ exp: 2_000_000_000 })).toString('base64url')}.c2ln`] }),
        '/status': JSON.stringify(copiesStatus(Date.now())),
        '/fill': JSON.stringify({ bytes: 100, free: 50 }),
    };
    let status = 503;
    const server = createServer((q, r) => r.writeHead(status, { 'content-type': 'application/json' }).end(bodies[q.url ?? ''] ?? ''));
    const [port, gone] = [await listen(server), await closedPort(t)];
    const base = `http://127.0.0.1:${port}`;
    try {
        const values = valuesOf(await readAll({
            ...nothingNamed(dir), corePods: '127.0.0.1', corePort: port, copies: [['database', `${base}/status`], ['issuer', `http://127.0.0.1:${gone}/status`]],
            fills: [['database', `${base}/fill`]], volumes: [['unmounted', join(dir, 'a volume not mounted')]], certificateFiles: [['files', join(dir, 'chain.pem')]],
        }));
        assert.deepEqual(['core.health', 'copies.database.health', 'host.disk.database', 'copies.issuer.health', 'host.disk.unmounted', 'masker-keys.certificate'].map((key) => values[key]),
            ['0 of 1 answer; status 503', 'status 503', 'status 503', 'refused', 'unresolved', 'unknown']);
        assert.match(values['files.certificate'] ?? '', /days left, until 2031-05-06$/);
        status = 200;
        bodies['/status'] = 'not json';
        const unformed = checksOf(await readAll({ ...nothingNamed(dir), copies: [['database', `${base}/status`]] }))['copies.database.health'];
        assert.deepEqual([unformed?.ok, unformed?.value], [false, 'malformed']);
    } finally {
        server.close();
    }
});

test('@lesson each answer read to its own bound: the key certificates\' document to 256 KiB, a copies\' status to 64 KiB, the runtimes\' and a fill\'s to 4 KiB; a byte past it too large', { timeout: 30_000 }, async (t) => {
    const forms: Record<string, readonly [unknown, number]> = {
        '/v1/masker/certificates': [{ certificates: [`${Buffer.from(JSON.stringify({ exp: 2_000_000_000 })).toString('base64url')}.c2ln`] }, 262_144],
        '/status': [copiesStatus(Date.now()), 65_536],
        '/runtimes': [{ ner: { ok: true }, judge: { ok: true } }, 4_096],
        '/fill': [{ bytes: 100, free: 50 }, 4_096],
    };
    // Each form's JSON as long as its bound, or `past` bytes longer: spaces before its last brace, which a body cut at the bound loses.
    let past = 0;
    const server = createServer((q, r) => {
        const [value, bound] = forms[q.url as string] as readonly [unknown, number];
        const text = JSON.stringify(value);
        r.writeHead(200, { 'content-type': 'application/json' }).end(`${text.slice(0, -1)}${' '.repeat(bound + past - text.length)}}`);
    });
    const port = await listen(server);
    const base = `http://127.0.0.1:${port}`;
    const settings: WatchSettings = {
        ...nothingNamed(folderOf(t)), corePods: '127.0.0.1', corePort: port, runtimes: `${base}/runtimes`, copies: [['database', `${base}/status`]], fills: [['database', `${base}/fill`]],
    };
    const keys = ['masker-keys.certificate', 'copies.database.health', 'ner.health', 'host.disk.database'];
    try {
        const within = valuesOf(await readAll(settings));
        assert.match(within['masker-keys.certificate'] ?? '', /days left, until 2033-05-18$/);
        assert.deepEqual(keys.slice(1).map((key) => within[key]), ['answers', 'answers', '50 % free of 0 MiB']);
        past = 1;
        const over = valuesOf(await readAll(settings));
        assert.deepEqual(keys.map((key) => over[key]), ['too_large', 'too_large', '0 of 1 answer; too_large', 'too_large']);
    } finally {
        server.close();
    }
});

test('@lesson no word a part answers reaches a check: each source answering words of its own where its form takes a reason, or a body of no form, said by a code alone', { timeout: 30_000 }, async (t) => {
    const dir = folderOf(t);
    const now = Date.now();
    const failedAt = new Date(now).toISOString();
    // Each part's double answers the words where it can: a status's reason, a body, a failure, a driver's and psql's output, a file.
    const answers: Record<string, readonly [number, string]> = {
        '/v1/masker/certificates': [200, JSON.stringify({ certificates: [REMOTE] })],
        '/runtimes': [200, JSON.stringify({ ner: { ok: false, why: REMOTE }, judge: { ok: false, status: REMOTE } })],
        '/status': [200, JSON.stringify(copiesStatus(now, { series: REMOTE, whole: { doneAt: null, bytes: null, failedAt, failure: REMOTE, orphans: 0 } }))],
        '/fill': [200, JSON.stringify({ why: REMOTE })],
        '/words': [200, REMOTE],
    };
    const server = createServer((q, r) => {
        const [status, body] = answers[q.url ?? ''] ?? [500, REMOTE];
        r.writeHead(status, REMOTE).end(body);
    });
    const pooler = createNetServer((socket) => socket.on('data', () => socket.end(REMOTE)));
    const [port, poolerPort] = [await listen(server), await listen(pooler)];
    const base = `http://127.0.0.1:${port}`;
    const say = `#!/bin/sh\necho '${REMOTE}'\necho '${REMOTE}' >&2\n`;
    writeFileSync(join(dir, 'nvidia-smi'), say, { mode: 0o700 });
    writeFileSync(join(dir, 'psql'), `${say}exit 2\n`, { mode: 0o700 });
    writeFileSync(join(dir, 'words.pem'), REMOTE);
    const path = process.env['PATH'];
    process.env['PATH'] = `${dir}:${path}`;
    try {
        const checks = evaluate(await readAll({
            ...nothingNamed(dir), corePods: '127.0.0.1', corePort: port, coreProcesses: 2, maskerEdge: `${base}/edge`, runtimes: `${base}/runtimes`, pooler: { host: '127.0.0.1', port: poolerPort },
            front: `${base}/front`, coreHost: 'core.test', edgeHost: 'edge.test', issuer: `${base}/issuer`, copies: [['database', `${base}/status`], ['issuer', `${base}/words`]],
            certificateFiles: [['words', join(dir, 'words.pem')]], fills: [['database', `${base}/fill`], ['other', `${base}/words`]], gpu: true,
        }, join(dir, 'psql')), DEFAULT_BOUNDS, now);
        const text = JSON.stringify(checks);
        assert.ok(!text.includes('remote') && !text.includes('TEST'), text);
        const values = Object.fromEntries(checks.map((c) => [c.key, c.value]));
        const keys = ['core.health', 'masker-keys.certificate', 'masker.health', 'front.health', 'issuer.health', 'ner.health', 'judge.health', 'pooler.health',
            'words.certificate', 'host.gpu', 'database.health', 'copies.database.whole', 'copies.issuer.health', 'host.disk.database', 'host.disk.other'];
        assert.deepEqual(keys.map((key) => values[key]), ['1 of 2 answer; unresolved', 'malformed', '0 of 1 answer; status 500', '0 of 2 answer; status 500',
            '0 of 1 answer; status 500', '0 of 1 answer; other', '0 of 1 answer; other', '0 of 1 answer; malformed', 'malformed', 'malformed', 'status 2',
            `failed at ${failedAt}: other`, 'malformed', 'other', 'malformed']);
    } finally {
        process.env['PATH'] = path;
        server.close();
        pooler.close();
    }
});

test('@lesson one source of no form and another past its bound in one round: each its own check past its bound, told; every other part read, within its own', { timeout: 30_000 }, async (t) => {
    const dir = folderOf(t);
    writeFileSync(join(dir, 'psql'), `#!/bin/sh\nprintf '%s\\n' '${JSON.stringify(wellRound())}'\n`, { mode: 0o700 });
    const server = createServer((q, r) => r.writeHead(200, { 'content-type': 'application/json' }).end(q.url === '/status' ? 'null' : q.url === '/fill' ? '{"bytes":100,"free":5}' : '{}'));
    const base = `http://127.0.0.1:${await listen(server)}`;
    const bounds = { ...DEFAULT_BOUNDS, rounds: 1 };
    try {
        const settings: WatchSettings = { ...nothingNamed(dir), maskerEdge: `${base}/edge`, copies: [['database', `${base}/status`]], fills: [['database', `${base}/fill`]], bounds };
        // The host's memory aside: read on Linux alone, it is no part of this round's lesson.
        const checks = evaluate(await readAll(settings, join(dir, 'psql')), bounds, Date.now()).filter((c) => c.key !== 'host.memory');
        const changes = new Watcher(bounds).observe(checks, Date.now());
        assert.deepEqual(changes.map((c) => `${c.kind} ${c.check.key}: ${c.check.value}`), ['alert host.disk.database: 5 % free of 0 MiB', 'alert copies.database.health: malformed']);
        assert.deepEqual(checks.filter((c) => c.ok).map((c) => c.key), ['masker.health', 'database.health', 'deletions.spaces', 'deletions.projects', 'deletions.endUsers',
            'deletions.erasures', 'worker.queue', 'database.locks', 'worker.health']);
    } finally {
        server.close();
    }
});

test('@lesson a round reads what the installation names and nothing more: no part it does not name, the GPUs only where it has them, as their driver answers; the host\'s memory as its kernel counts it', { timeout: 30_000 }, async (t) => {
    const dir = folderOf(t);
    writeFileSync(join(dir, 'nvidia-smi'), '#!/bin/sh\necho \'0, TEST GPU, 100, 1000, 40, 0\'\n', { mode: 0o700 });
    const path = process.env['PATH'];
    process.env['PATH'] = `${dir}:${path}`;
    // A host's /proc/meminfo, given through the module the round reads it by (module.syncBuiltinESMExports), and put back after.
    const real = fs.readFileSync;
    const meminfo = ((file: fs.PathOrFileDescriptor, options?: Parameters<typeof real>[1]) =>
        (file === '/proc/meminfo' ? 'MemTotal:        2097152 kB\nMemFree:             100 kB\nMemAvailable:     524288 kB\n' : real(file, options))) as typeof real;
    Object.assign(fs, { readFileSync: meminfo });
    syncBuiltinESMExports();
    const none = nothingNamed(dir);
    try {
        const nothing = evaluate(await readAll(none), DEFAULT_BOUNDS, Date.now());
        assert.deepEqual(nothing.map((c) => c.key).sort(), ['database.health', 'host.memory'], 'no part named, none read');
        assert.equal(nothing.find((c) => c.key === 'host.memory')?.value, '25 % free of 2 GiB');
        const gpus = evaluate(await readAll({ ...none, gpu: true }), DEFAULT_BOUNDS, Date.now()).filter((c) => c.key.startsWith('host.gpu'));
        assert.deepEqual(gpus.map((c) => [c.key, c.value]), [['host.gpu', 'answers'], ['host.gpu.0.memory', '10 % used of 1000 MiB'], ['host.gpu.0.temperature', '40 °C']]);
    } finally {
        Object.assign(fs, { readFileSync: real });
        syncBuiltinESMExports();
        process.env['PATH'] = path;
    }
});

test('@lesson a round waits for each part it names, the slowest too', { timeout: 30_000 }, async (t) => {
    const slow = createServer((_q, r) => { setTimeout(() => r.writeHead(200, { 'content-type': 'application/json' }).end('{"bytes":100,"free":50}'), 1_000); });
    const port = await listen(slow);
    try {
        const values = valuesOf(await readAll({ ...nothingNamed(folderOf(t)), fills: [['database', `http://127.0.0.1:${port}/`]] }));
        assert.equal(values['host.disk.database'], '50 % free of 0 MiB', 'read a second after the database\'s failure, which comes at once');
    } finally {
        slow.close();
    }
});

test('@lesson a round says each change on its line, an alert a warning and its return a notice, and hands its tell the changes it made each round, a round of none none', { timeout: 30_000 }, async (t) => {
    const dir = folderOf(t);
    const volume = join(dir, 'volume');
    mkdirSync(volume);
    const bounds = { ...DEFAULT_BOUNDS, rounds: 1, returnRounds: 1, diskFreeLeast: 0, memoryFreeLeast: 0 };
    const settings: WatchSettings = { ...nothingNamed(dir), volumes: [['scratch', volume]], bounds };
    const watcher = new Watcher(bounds);
    const told: string[][] = [];
    const tell = async (changes: readonly Change[]) => { told.push(changes.map((c) => `${c.kind} ${c.check.key}`)); };
    const at = (minute: number) => () => Date.parse('2026-12-18T12:00:00.000Z') + minute * 60_000;
    // The round's lines kept, anything else written as it is (the runner's own reports among them).
    const lines: Array<Record<string, unknown>> = [];
    const write = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: string | Uint8Array, ...rest: never[]) => {
        if (typeof chunk !== 'string' || !chunk.startsWith('{"severity"')) return write(chunk, ...rest);
        lines.push(JSON.parse(chunk) as Record<string, unknown>);
        return true;
    }) as typeof process.stdout.write;
    try {
        await round(settings, watcher, tell, at(0)); // the database unread, and the memory where the host has no /proc/meminfo: alerts
        rmSync(volume, { recursive: true });
        await round(settings, watcher, tell, at(1)); // the volume gone: its alert alone
        await round(settings, watcher, tell, at(2)); // nothing different
        mkdirSync(volume);
        await round(settings, watcher, tell, at(3)); // the volume back: its return
    } finally {
        process.stdout.write = write;
    }
    assert.equal(told.length, 4, 'the tell each round, a round of no change too: what a tell keeps goes then');
    assert.ok(told[0]?.includes('alert database.health'), JSON.stringify(told[0]));
    assert.deepEqual(told.slice(1), [['alert host.disk.scratch'], [], ['recovered host.disk.scratch']]);
    const scratch = lines.filter((line) => line['key'] === 'host.disk.scratch');
    assert.deepEqual(scratch.map((line) => [line['severity'], line['event'], line['since']]),
        [['WARNING', 'watch_alert', '2026-12-18T12:01:00.000Z'], ['INFO', 'watch_recovered', '2026-12-18T12:01:00.000Z']]);
    assert.equal(scratch[0]?.['value'], 'unresolved', 'a volume not there, by its code');
    assert.deepEqual(Object.keys(scratch[0] ?? {}), ['severity', 'event', 'key', 'part', 'value', 'bound', 'since']);
});

test('@lesson an API process at an IPv6 address is asked at it, the address in brackets as a URL writes it', {
    timeout: 30_000, skip: Object.values(networkInterfaces()).flat().some((i) => i?.address === '::1') ? false : 'this machine\'s loopback has no IPv6 address',
}, async (t) => {
    const core = createServer((_q, r) => r.writeHead(200, { 'content-type': 'application/json' }).end('{"certificates":[]}'));
    const corePort = await new Promise<number>((resolve) => core.listen(0, '::1', () => resolve((core.address() as AddressInfo).port)));
    try {
        const health = checksOf(await readAll({ ...nothingNamed(folderOf(t)), corePods: '::1', corePort }))['core.health'];
        assert.deepEqual([health?.ok, health?.value], [true, 'answers']);
    } finally {
        core.close();
    }
});

test('@lesson each command refuses a setting by its name and exits 1, the sidecars\' ports taken by their defaults and at their edges; no command, another, or one given more words, the usage and 2', { timeout: 120_000 }, async () => {
    const refused = (setting: string, reason: string) => ({ code: 1, lines: [{ severity: 'ERROR', event: 'watch_failed', why: `the setting ${setting} is refused: ${reason}` }], stderr: '' });
    const check = async (args: string[], env: Record<string, string>, expected: unknown) => assert.deepEqual(await command(args, env), expected, `${args.join(' ')} ${JSON.stringify(env)}`);
    // The runtimes' sidecar: its port's default and edges taken, its sockets then asked for, an empty one none.
    const ner = refused('GENESYSBRAIN_MASKER_NER_SOCKET', 'missing');
    await check(['runtimes'], {}, ner);
    for (const port of ['1', '65535']) await check(['runtimes'], { GENESYSBRAIN_WATCH_RUNTIMES_PORT: port }, ner);
    for (const port of ['0', '65536', 'x']) await check(['runtimes'], { GENESYSBRAIN_WATCH_RUNTIMES_PORT: port }, refused('GENESYSBRAIN_WATCH_RUNTIMES_PORT', 'malformed'));
    await check(['runtimes'], { GENESYSBRAIN_MASKER_NER_SOCKET: '' }, ner);
    // The fill's sidecar: its port's default and edges taken, its folder then asked for, absolute.
    const folder = refused('GENESYSBRAIN_WATCH_FILL_PATH', 'missing');
    await check(['fill'], {}, folder);
    for (const port of ['0', '65535']) await check(['fill'], { GENESYSBRAIN_WATCH_FILL_PORT: port }, folder);
    for (const port of ['-1', '65536', 'x']) await check(['fill'], { GENESYSBRAIN_WATCH_FILL_PORT: port }, refused('GENESYSBRAIN_WATCH_FILL_PORT', 'malformed'));
    await check(['fill'], { GENESYSBRAIN_WATCH_FILL_PORT: '0', GENESYSBRAIN_WATCH_FILL_PATH: 'data' }, refused('GENESYSBRAIN_WATCH_FILL_PATH', 'malformed'));
    // The watch's own commands read its settings first.
    for (const name of ['run', 'once', 'mail-test']) await check([name], {}, refused('GENESYSBRAIN_WATCH_DATABASE_URL_FILE', 'missing'));
    const usage = { code: 2, lines: [], stderr: 'usage: main.ts run | once | runtimes | fill | mail-test\n' };
    for (const args of [[], ['watch'], ...['run', 'once', 'runtimes', 'fill', 'mail-test'].map((name) => [name, 'now'])]) await check(args, {}, usage);
});

test('@lesson the runtimes\' sidecar answers 200 and JSON, the one answer the watch\'s probe takes, a runtime whose socket is not there down by its code', { timeout: 30_000 }, async (t) => {
    const dir = folderOf(t);
    const port = await freePort();
    await sidecar(t, 'runtimes', { GENESYSBRAIN_WATCH_RUNTIMES_PORT: String(port), GENESYSBRAIN_MASKER_NER_SOCKET: join(dir, 'ner.sock'), GENESYSBRAIN_MASKER_JUDGE_SOCKET: join(dir, 'judge.sock') });
    const answer = await fetch(`http://127.0.0.1:${port}/`);
    assert.deepEqual([answer.status, answer.headers.get('content-type'), await answer.json()], [200, 'application/json', { ner: { ok: false, why: 'unresolved' }, judge: { ok: false, why: 'unresolved' } }]);
});

test('@lesson a fill at its edges: a volume full, one all free, the least size taken; a free below none or not a number, or no fill\'s form, malformed; a failure by its code, any other word other, the sidecar\'s own where its folder is not there', { timeout: 30_000 }, async (t) => {
    for (const [bytes, free] of [[1, 0], [100, 0], [100, 100]]) assert.deepEqual(fillAnswered({ bytes, free }), { bytes, free });
    for (const value of [{ bytes: 100, free: 101 }, { bytes: 0, free: 0 }, { bytes: '100', free: 5 }, { bytes: 100, free: -1 }, { bytes: 100, free: '5' }, { bytes: 1.5, free: 1 }, REMOTE, null, []]) {
        assert.deepEqual(fillAnswered(value), { why: 'malformed' }, JSON.stringify(value));
    }
    assert.deepEqual(fillAnswered({ why: 'unresolved' }), { why: 'unresolved' });
    assert.deepEqual(fillAnswered({ why: REMOTE }), { why: 'other' });
    const dir = folderOf(t);
    const { line } = await sidecar(t, 'fill', { GENESYSBRAIN_WATCH_FILL_PORT: '0', GENESYSBRAIN_WATCH_FILL_PATH: join(dir, 'volume') });
    const url = `http://127.0.0.1:${Number(line['port'])}/`;
    assert.deepEqual(await (await fetch(url)).json(), { why: 'unresolved' });
    const disk = checksOf(await readAll({ ...nothingNamed(dir), fills: [['database', url]] }))['host.disk.database'];
    assert.deepEqual([disk?.ok, disk?.value], [false, 'unresolved']);
});

test('@lesson once says each check on its line, a notice where it is within its bound, a warning where past, and exits 1 where one is past', { timeout: 30_000 }, async (t) => {
    const dir = folderOf(t);
    const edge = createServer((_q, r) => r.writeHead(200).end());
    const edgePort = await listen(edge);
    try {
        // The database's socket in the lesson's folder, where none listens: its check past its bound, the masker's edge within.
        writeFileSync(join(dir, 'database-url'), 'postgresql://watch@127.0.0.1/genesysbrain\n', { mode: 0o600 });
        const { code, lines } = await command(['once'], { GENESYSBRAIN_WATCH_DATABASE_URL_FILE: join(dir, 'database-url'), GENESYSBRAIN_WATCH_DATABASE_HOST: dir,
            GENESYSBRAIN_WATCH_GPU: 'off', GENESYSBRAIN_WATCH_MASKER_EDGE: `http://127.0.0.1:${edgePort}/` });
        assert.deepEqual(lines.find((l) => l['key'] === 'masker.health'), { severity: 'INFO', event: 'watch_check', key: 'masker.health', part: 'masker', ok: true, value: 'answers', bound: 'answers' });
        assert.deepEqual(lines.filter((l) => l['key'] === 'database.health').map((l) => [l['severity'], l['event'], l['ok'], l['value'], l['bound']]),
            [['WARNING', 'watch_check', false, 'unresolved', 'answers the watch\'s read']]);
        for (const line of lines) assert.equal(line['severity'], line['ok'] === true ? 'INFO' : 'WARNING', String(line['key']));
        assert.equal(code, 1);
    } finally {
        edge.close();
    }
});

test('@lesson once exits 0 where every check is within its bound: the round psql reads owing nothing, the worker on each channel, the host\'s memory with no least asked', { skip: process.platform !== 'linux' && 'the host\'s memory is read from /proc/meminfo, Linux\'s', timeout: 30_000 }, async (t) => {
    const dir = folderOf(t);
    // A psql of the lesson's own, the one the command finds on its PATH: the round's one row.
    writeFileSync(join(dir, 'psql'), `#!/bin/sh\nprintf '%s\\n' '${JSON.stringify(wellRound())}'\n`, { mode: 0o700 });
    writeFileSync(join(dir, 'database-url'), 'postgresql://watch@127.0.0.1/genesysbrain\n', { mode: 0o600 });
    const { code, lines } = await command(['once'], { PATH: dir, GENESYSBRAIN_WATCH_DATABASE_URL_FILE: join(dir, 'database-url'), GENESYSBRAIN_WATCH_GPU: 'off', GENESYSBRAIN_WATCH_MEMORY_FREE_LEAST_PERCENT: '0' });
    assert.deepEqual(lines.map((l) => [l['key'], l['ok']]), [['host.memory', true], ['database.health', true], ['deletions.spaces', true], ['deletions.projects', true],
        ['deletions.endUsers', true], ['deletions.erasures', true], ['worker.queue', true], ['database.locks', true], ['worker.health', true]]);
    assert.equal(code, 0);
});

test('@lesson the rounds begin a period apart, start to start, however long each lasts, and a second at least after the last ended; in virtual time', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });
    const starts: number[] = [];
    const lasting = [2_000, 15_000, 0, 9_500];
    void every(10_000, async () => {
        starts.push(Date.now());
        await new Promise((resolve) => setTimeout(resolve, lasting[starts.length - 1] ?? 0));
    });
    // The clock moved half a second at a time, each round's own continuations let run between.
    for (let ms = 0; ms < 50_000; ms += 500) {
        await new Promise((resolve) => setImmediate(resolve));
        t.mock.timers.tick(500);
    }
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(starts, [0, 10_000, 26_000, 36_000, 46_500]);
});

test('@lesson the watch is well while its last round ended within its period and a minute more; with none ended, or a millisecond past, it is not', () => {
    assert.equal(ROUND_LATE_MS, 60_000);
    const [ended, everyMs] = [Date.parse('2026-12-18T12:00:00.000Z'), 60_000];
    assert.equal(healthy(null, ended, everyMs), false, 'no round ended yet');
    assert.equal(healthy(ended, ended, everyMs), true);
    assert.equal(healthy(ended, ended + everyMs + ROUND_LATE_MS, everyMs), true);
    assert.equal(healthy(ended, ended + everyMs + ROUND_LATE_MS + 1, everyMs), false);
    assert.equal(healthy(ended, ended + 3_600_000 + ROUND_LATE_MS, 3_600_000), true, 'an installation\'s own period');
});

test('@lesson run serves its checks at /status and its health at /health, 503 until a round has ended and 200 once one has, and nothing else', { timeout: 60_000 }, async (t) => {
    const dir = folderOf(t);
    // The masker's edge down, its answer held until the lesson has asked the watch's health once: the first round cannot end sooner.
    let release = (): void => {};
    const held = new Promise<void>((resolve) => { release = () => resolve(); });
    const edge = createServer((_q, r) => { void held.then(() => r.writeHead(503).end()); });
    const [edgePort, statusPort] = [await listen(edge), await freePort()];
    writeFileSync(join(dir, 'database-url'), 'postgresql://watch@127.0.0.1/genesysbrain\n', { mode: 0o600 });
    const child = spawn(process.execPath, [join(import.meta.dirname, 'main.ts'), 'run'], {
        env: { PATH: process.env['PATH'], TZ: 'UTC', GENESYSBRAIN_WATCH_DATABASE_URL_FILE: join(dir, 'database-url'), GENESYSBRAIN_WATCH_DATABASE_HOST: dir, GENESYSBRAIN_WATCH_GPU: 'off',
            GENESYSBRAIN_WATCH_INSTALLATION: 'TEST', GENESYSBRAIN_WATCH_STATUS_PORT: String(statusPort), GENESYSBRAIN_WATCH_EVERY_SECONDS: '10', GENESYSBRAIN_WATCH_ROUNDS: '1',
            GENESYSBRAIN_WATCH_MASKER_EDGE: `http://127.0.0.1:${edgePort}/` },
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    child.stdout.on('data', (chunk: Buffer) => { out += chunk.toString(); });
    const line = async (event: string, key?: string): Promise<Record<string, unknown>> => {
        for (const until = Date.now() + 15_000; Date.now() < until;) {
            const found = out.split('\n').slice(0, -1).map((l) => JSON.parse(l) as Record<string, unknown>).find((l) => l['event'] === event && (key === undefined || l['key'] === key));
            if (found !== undefined) return found;
            await new Promise((resolve) => setTimeout(resolve, 50));
        }
        throw new Error(`no ${event} line`);
    };
    const ask = (path: string) => fetch(`http://127.0.0.1:${statusPort}${path}`, { signal: AbortSignal.timeout(5_000) });
    try {
        assert.deepEqual(await line('watch_started'), { severity: 'INFO', event: 'watch_started', installation: 'TEST', everySeconds: 10, bounds: { ...DEFAULT_BOUNDS, rounds: 1 } });
        const first = await ask('/health');
        assert.deepEqual([first.status, await first.text()], [503, ''], 'no round ended yet');
        release();
        await line('watch_alert', 'masker.health');
        const status = await ask('/status');
        assert.deepEqual([status.status, status.headers.get('content-type')], [200, 'application/json']);
        const { installation, checks } = await status.json() as { installation: string; checks: Array<Record<string, unknown>> };
        assert.deepEqual([installation, checks.filter((c) => c['key'] === 'masker.health').map((c) => [c['ok'], c['value'], c['alert']])], ['TEST', [[false, '0 of 1 answer; status 503', true]]]);
        const health = await ask('/health');
        assert.deepEqual([health.status, await health.text()], [200, '']);
        assert.equal((await ask('/other')).status, 404);
    } finally {
        release();
        child.kill();
        edge.closeAllConnections();
        edge.close();
    }
});
