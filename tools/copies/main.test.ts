// The copies' command (main.ts) as Postgres, an operator and the watch run it, on a folder or a store for a place: the archive's command,
// held once and failing by its exit; the restore's fetch, its three exits; the folder's copy from its tar, its outcome kept for the
// sidecar; what the place holds; the days kept; a whole copy where the server does not answer; and the sidecar: its status (CopiesStatus)
// served whole, each failure by its code, the running version, the folder's copy and the prune as their kept outcomes say, the log not yet
// in the place measured (unprotected.ts), the turn's reading of the place, its orphans said, and its end once told to.
//
// @lesson -- red where Postgres would take a log file for archived that is not, where a fetch's three exits are confused, where a refusal
// says a value, where a command given more than it takes does anything, where the status leaves out a part, says an error's words or an
// old success for a lost outcome, where the measure comes late or hides that it may, stays within on a place too slow, or is not unknown
// when stale, where the sidecar starts with no recipient or state folder, where the turn takes an orphan for a copy done or leaves it
// unsaid, or where the sidecar told to end goes on, or leaves a part of a copy in the place or a program of its own running.

import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcessByStdio } from 'node:child_process';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import fs, { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';
import { test, type TestContext } from 'node:test';
import { pathToFileURL } from 'node:url';
import { SettingRefused } from '../../packages/masker-wire/src/settingFiles.ts';
import { maintenanceUrl } from '../db/check.ts';
import { within } from '../tests/testing/within.ts';
import { COPIES_KEY_TYPE, recipientOf } from './age.ts';
import { FolderRefused, SERIES_MOST_MS, SourceFailed, archiveHistories, archiveLog, asked, folderStampOf, orphansOf, serverSeries, stampOf, wholesOf } from './copies.ts';
import { COPY_FAILURES, archiveOf, failureOf, servesUntilTold, sidecarOf, statusOf, turn, turnedAnew, wholeNow, whyOf, type CopiesStatus, type CopyFailure } from './main.ts';
import { bucketPlace, type Held, type Place } from './place.ts';
import { StoreQuiet, StoreRefused, type Credentials } from './s3.ts';
import { placeOf, recipientFrom } from './settings.ts';
import { s3Double } from './testing/s3Double.ts';
import { DOUBLE } from './testing/serverDouble.ts';
import { KEPT_MS, SAMPLE_MS, Unprotected, archivedEndOf, doneOf, ended, endsNoTransaction, openingOf, positionOf, serverLog, snapshotOf, type Opening, type ServerLog, type Snapshot } from './unprotected.ts';

const MAIN = join(import.meta.dirname, 'main.ts');
const LOG = '00000001000000000000002A';
const SERIES = '7720616102527510011';
const STATE = 'GENESYSBRAIN_COPIES_STATE_FOLDER';

/** A place's root, a cluster's data folder holding its control file and a log file, the copies' two keys, each its user's alone, a state folder. */
function world(): { root: string; env: NodeJS.ProcessEnv; data: string; otherKey: string; state: string } {
    const root = mkdtempSync(join(tmpdir(), 'gb-copies-main-'));
    const file = (name: string, text: string | Buffer): string => {
        writeFileSync(join(root, name), text);
        chmodSync(join(root, name), 0o600);
        return join(root, name);
    };
    const pair = generateKeyPairSync(COPIES_KEY_TYPE);
    const other = generateKeyPairSync(COPIES_KEY_TYPE);
    const data = join(root, 'data');
    mkdirSync(join(data, 'global'), { recursive: true });
    mkdirSync(join(data, 'pg_wal', 'archive_status'), { recursive: true });
    const control = Buffer.alloc(64);
    control.writeBigUInt64LE(BigInt(SERIES), 0);
    writeFileSync(join(data, 'global', 'pg_control'), control);
    writeFileSync(join(data, 'pg_wal', LOG), Buffer.concat([Buffer.from('the canary\'s words in the log '), Buffer.alloc(1 << 16, 3)]));
    const state = join(root, 'state');
    mkdirSync(state, { mode: 0o700 });
    const env: NodeJS.ProcessEnv = {
        PATH: process.env['PATH'], TZ: 'UTC',
        GENESYSBRAIN_COPIES_PLACE: join(root, 'place'),
        GENESYSBRAIN_COPIES_RECIPIENT_FILE: file('recipient', pair.publicKey.export({ type: 'spki', format: 'pem' }) as string),
        GENESYSBRAIN_COPIES_KEY_FILE: file('copies-key', pair.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string),
        [STATE]: state,
    };
    return { root, env, data, state, otherKey: file('other-key', other.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string) };
}

/** What the psql double says: a server refusing the connection, in words a lesson knows. */
const PSQL_REFUSED = 'psql: error: TEST the server refused the connection';
/** A psql that fails as a server refusing it makes it fail, alone in a folder of its own: a lesson's PATH, so no other psql answers. */
function failingPsql(root: string): string {
    const bin = join(root, 'failing-psql');
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, 'psql'), `#!/bin/sh\necho '${PSQL_REFUSED}' >&2\nexit 2\n`, { mode: 0o700 });
    return bin;
}

type Ran = { code: number | null; out: string; err: string };
const run = (args: readonly string[], env: NodeJS.ProcessEnv, options: { cwd?: string; input?: Buffer } = {}): Ran => {
    const r = spawnSync(process.execPath, [MAIN, ...args], { env, cwd: options.cwd, input: options.input, timeout: 60_000 });
    return { code: r.status, out: r.stdout.toString(), err: r.stderr.toString() };
};
const lines = (text: string): Array<Record<string, unknown>> => text.split('\n').filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);
const freePort = (): Promise<number> => new Promise<number>((resolve) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => { const p = (s.address() as AddressInfo).port; s.close(() => resolve(p)); });
});

type Sidecar = ChildProcessByStdio<null, Readable, Readable>;
/** What the sidecar says, each line handed to `take` once it is whole, however its pipe cuts it. */
const hearing = (child: Sidecar, take: (line: Record<string, unknown>) => void): void => {
    createInterface({ input: child.stdout }).on('line', (line) => { if (line !== '') take(JSON.parse(line) as Record<string, unknown>); });
};

/** The sidecar's lines until each of `events` is said; a failure where it ends first or past `ms`, so that its lesson still stops it. */
function saidUntil(child: Sidecar, events: readonly string[], ms = 30_000): Promise<Array<Record<string, unknown>>> {
    const said: Array<Record<string, unknown>> = [];
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`the sidecar said ${JSON.stringify(said)} in ${ms} ms`)), ms);
        hearing(child, (line) => {
            said.push(line);
            if (events.every((event) => said.some((l) => l['event'] === event))) { clearTimeout(timer); resolve(said); }
        });
        child.on('exit', (code) => { clearTimeout(timer); reject(new Error(`the sidecar ended: ${code}`)); });
    });
}

/** The lines `act` said on the standard output, as the sidecar says them. */
async function saidBy(act: () => Promise<unknown>): Promise<Array<Record<string, unknown>>> {
    const out: string[] = [];
    const write = process.stdout.write;
    process.stdout.write = ((chunk: string) => { out.push(String(chunk)); return true; }) as typeof process.stdout.write;
    try {
        await act();
    } finally {
        process.stdout.write = write;
    }
    return out.flatMap((l) => { try { return [JSON.parse(l) as Record<string, unknown>]; } catch { return []; } });
}

test('@lesson the archive\'s command: exit 0 once the file is held, again where it is held already, 1 where it is not; its line on the error', () => {
    const { root, env, data } = world();
    try {
        const first = run(['archive', `pg_wal/${LOG}`, LOG], env, { cwd: data });
        assert.deepEqual([first.code, first.out, first.err], [0, '', '']);
        const stored = readFileSync(join(root, 'place', SERIES, 'wal', LOG));
        assert.equal(stored.includes('canary'), false, 'sealed, under the cluster\'s series');
        const again = run(['archive', `pg_wal/${LOG}`, LOG], env, { cwd: data });
        assert.equal(again.code, 0);
        assert.deepEqual(lines(again.err).map((l) => [l['severity'], l['event'], l['file']]), [['INFO', 'copies_log_held', LOG]]);
        // A place that cannot be written, and a place not named: exit 1, the setting or the failure said, Postgres keeping the file.
        writeFileSync(join(root, 'a-file'), '');
        for (const [place, why] of [[join(root, 'a-file', 'place'), /ENOTDIR|not a directory/], [undefined, /GENESYSBRAIN_COPIES_PLACE/]] as const) {
            const failed = run(['archive', `pg_wal/${LOG}`, '00000001000000000000002B'], { ...env, GENESYSBRAIN_COPIES_PLACE: place }, { cwd: data });
            assert.equal(failed.code, 1, String(place));
            const [line] = lines(failed.err);
            assert.deepEqual([line?.['severity'], line?.['event'], line?.['file']], ['ERROR', 'copies_log_failed', '00000001000000000000002B']);
            assert.match(String(line?.['why']), why);
        }
        assert.equal(run(['archive', `pg_wal/${LOG}`], env, { cwd: data }).code, 2, 'a file to archive and its name, or the usage');
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson the restore\'s fetch: exit 0 with the file written, 1 where the place holds none, 200 where it cannot be read', () => {
    const { root, env, data, otherKey } = world();
    try {
        assert.equal(run(['archive', `pg_wal/${LOG}`, LOG], env, { cwd: data }).code, 0);
        const fetched = run(['fetch', SERIES, LOG, join(root, 'back')], env);
        assert.equal(fetched.code, 0);
        assert.deepEqual(readFileSync(join(root, 'back')), readFileSync(join(data, 'pg_wal', LOG)));
        const none = run(['fetch', SERIES, '00000001000000000000002B', join(root, 'none')], env);
        assert.deepEqual([none.code, existsSync(join(root, 'none'))], [1, false], 'none held: the end of the archive, no error');
        const unread = run(['fetch', SERIES, LOG, join(root, 'other')], { ...env, GENESYSBRAIN_COPIES_KEY_FILE: otherKey });
        assert.equal(unread.code, 200, 'a copy another key cannot read stops the recovery');
        assert.deepEqual(lines(unread.err).map((l) => [l['severity'], l['event']]), [['ERROR', 'copies_fetch_failed']]);
        assert.equal(run(['fetch', SERIES, LOG], env).code, 2);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson the folder\'s copy from its tar, its version and its outcome kept for the sidecar; what the place holds, the days kept; a whole copy where no server answers fails by its exit', () => {
    const { root, env, state } = world();
    try {
        const folder = join(root, 'installation');
        mkdirSync(join(folder, 'secrets'), { recursive: true });
        writeFileSync(join(folder, 'kustomization.yaml'), 'images:\n  - name: genesysbrain/database\n    newTag: TEST-9.3.1\n');
        writeFileSync(join(folder, 'core.env'), 'GENESYSBRAIN_CORE_POOL_SIZE=10\n');
        writeFileSync(join(folder, 'notes.txt'), 'the operator\'s\n');
        writeFileSync(join(folder, 'secrets', 'model-key'), 'TESTMODELKEY\n');
        const tar = spawnSync('tar', ['-C', folder, '-cf', '-', '.']).stdout;
        const copied = run(['folder'], { ...env, GENESYSBRAIN_COPIES_FOLDER_LEAVES_OUT: 'notes.txt' }, { input: tar });
        assert.equal(copied.code, 0, copied.out);
        const [done, ...more] = lines(copied.out);
        assert.deepEqual([done?.['severity'], done?.['event'], done?.['version'], more], ['INFO', 'copies_folder_done', 'TEST-9.3.1', []]);
        assert.deepEqual((done?.['leftOut'] as Array<{ path: string }>).map((l) => l.path).sort(), ['notes.txt', 'secrets/model-key']);
        assert.equal(copied.out.includes('TESTMODELKEY'), false);
        // Its outcome where the sidecar reads it: the copy's instant, as its name holds it, and its version; the file its user's alone.
        const kept = JSON.parse(readFileSync(join(state, 'folder.json'), 'utf8')) as { at: string };
        assert.deepEqual(kept, { at: kept.at, version: 'TEST-9.3.1', failure: null });
        assert.equal(done?.['name'], `folder/${folderStampOf(new Date(kept.at))}-TEST-9.3.1`);
        assert.equal(statSync(join(state, 'folder.json')).mode & 0o777, 0o600);
        assert.deepEqual(statusOf(sidecarOf(env, new Date()), new Date()).folder, { doneAt: kept.at, version: 'TEST-9.3.1', failedAt: null, failure: null, orphans: 0 });
        const status = run(['status'], env);
        assert.equal(status.code, 0);
        const said = lines(status.out);
        assert.deepEqual(said.filter((l) => l['event'] === 'copies_folder_held'), [{ severity: 'INFO', event: 'copies_folder_held', name: done?.['name'], version: 'TEST-9.3.1', done: true }]);
        const held = said.find((l) => l['event'] === 'copies_held');
        assert.deepEqual([held?.['objects'], held?.['place']], [2, join(root, 'place')], 'its archive and its record');
        const sizes = ['data', 'done'].map((object) => statSync(join(root, 'place', String(done?.['name']), object)).size);
        assert.equal(held?.['bytes'], sizes[0]! + sizes[1]!, 'its bytes the place\'s');
        const pruned = run(['prune'], env);
        assert.deepEqual([pruned.code, lines(pruned.out)], [0, [{ severity: 'INFO', event: 'copies_pruned', removed: 0, kept: 2, heldBack: [] }]]);
        const whole = run(['whole'], { ...env, PATH: failingPsql(root) });
        assert.equal(whole.code, 1);
        assert.deepEqual(lines(whole.out), [{ severity: 'ERROR', event: 'copies_failed', why: `the server's series was not read: ${PSQL_REFUSED}` }]);
        const usage = run(['other'], env);
        assert.deepEqual([usage.code, usage.err.startsWith('usage: main.ts archive')], [2, true]);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson the folder command keeps a failure by its code, its words on its line alone; refused before anything where no state folder is named', () => {
    const { root, env, state } = world();
    try {
        const folder = join(root, 'installation');
        mkdirSync(folder);
        writeFileSync(join(folder, 'kustomization.yaml'), 'images:\n  - name: genesysbrain/database\n    newTag: TEST-9.3.1\n');
        const tar = spawnSync('tar', ['-C', folder, '-cf', '-', '.']).stdout;
        for (const [named, why] of [[undefined, 'missing'], ['state', 'malformed']] as const) {
            const refused = run(['folder'], { ...env, [STATE]: named }, { input: tar });
            assert.deepEqual([refused.code, lines(refused.out)], [1, [{ severity: 'ERROR', event: 'copies_failed', why: `the setting ${STATE} is refused: ${why}` }]]);
        }
        assert.deepEqual([existsSync(join(root, 'place')), existsSync(join(state, 'folder.json'))], [false, false], 'nothing copied, nothing kept');
        writeFileSync(join(root, 'a-file'), '');
        writeFileSync(join(folder, 'other.yaml'), 'kind: ConfigMap\n');
        const unversioned = spawnSync('tar', ['-C', folder, '-cf', '-', 'other.yaml']).stdout;
        for (const [given, input, failure, words] of [
            [{ GENESYSBRAIN_COPIES_RECIPIENT_FILE: join(root, 'none') }, tar, 'setting_refused', /GENESYSBRAIN_COPIES_RECIPIENT_FILE/],
            [{ GENESYSBRAIN_COPIES_PLACE: join(root, 'a-file', 'place') }, tar, 'store_refused', /ENOTDIR|not a directory/],
            [{}, unversioned, 'copy_refused', /./],
        ] as const) {
            const failed = run(['folder'], { ...env, ...given }, { input });
            assert.equal(failed.code, 1, failure);
            const [line, ...more] = lines(failed.out);
            assert.deepEqual([line?.['severity'], line?.['event'], more], ['ERROR', 'copies_folder_failed', []], failure);
            assert.match(String(line?.['why']), words);
            const kept = JSON.parse(readFileSync(join(state, 'folder.json'), 'utf8')) as Record<string, unknown>;
            assert.deepEqual(kept, { at: kept['at'], version: null, failure }, 'its code alone, never its words');
            assert.ok(!Number.isNaN(Date.parse(String(kept['at']))));
        }
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson the sidecar serves its status, every part of it: a failed turn by its code and said as an alert, the measure unknown where psql fails, the running version', { timeout: 60_000 }, async () => {
    const { root, env, data } = world();
    const refused = run(['run'], { ...env, GENESYSBRAIN_COPIES_STATUS_PORT: '0' });
    assert.equal(refused.code, 1);
    assert.match(String(lines(refused.out)[0]?.['why']), /GENESYSBRAIN_COPIES_STATUS_PORT/);
    const port = await freePort();
    writeFileSync(join(data, 'pg_wal', 'archive_status', `${LOG}.ready`), '');
    const child = spawn(process.execPath, [MAIN, 'run'], {
        env: { ...env, PATH: failingPsql(root), GENESYSBRAIN_COPIES_STATUS_PORT: String(port), GENESYSBRAIN_COPIES_DATA_FOLDER: data, PGDATA: data, GENESYSBRAIN_VERSION: 'TEST-9.3.1' },
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    try {
        const said = await saidUntil(child, ['copies_turn_failed', 'copies_measure_failed']);
        assert.deepEqual(said.map((l) => `${l['severity']} ${l['event']}`).sort(), ['ALERT copies_measure_failed', 'ALERT copies_turn_failed', 'INFO copies_started']);
        assert.equal(said.find((l) => l['event'] === 'copies_turn_failed')?.['why'], `the server's series was not read: ${PSQL_REFUSED}`);
        assert.equal(said.find((l) => l['event'] === 'copies_measure_failed')?.['why'], `the server's log was not read: ${PSQL_REFUSED}`);
        const status = await (await fetch(`http://127.0.0.1:${port}/status`)).json() as CopiesStatus;
        assert.deepEqual(Object.keys(status).sort(), ['archive', 'checkedAt', 'folder', 'prune', 'series', 'unprotected', 'version', 'volume', 'whole']);
        assert.deepEqual([status.series, status.version, status.checkedAt], [null, 'TEST-9.3.1', null]);
        assert.deepEqual(status.whole, { doneAt: null, bytes: null, failedAt: status.whole.failedAt, failure: 'source_failed', orphans: 0 });
        assert.ok(!Number.isNaN(Date.parse(String(status.whole.failedAt))));
        assert.deepEqual(status.folder, { doneAt: null, version: null, failedAt: null, failure: null, orphans: 0 });
        assert.deepEqual(status.prune, { doneAt: null, failedAt: null, failure: null, heldBack: false });
        assert.deepEqual(status.archive, { state: 'archiving', waiting: 1, oldestAt: status.archive.oldestAt });
        assert.deepEqual(status.unprotected, { state: 'unknown', since: null, seconds: null, atLeast: false });
        assert.ok((status.volume?.bytes ?? 0) > 0, 'the data folder\'s volume read');
        assert.equal(JSON.stringify(status).includes('TEST the server'), false, 'a failure by its code, never its words');
        const other = await fetch(`http://127.0.0.1:${port}/other`);
        assert.deepEqual([other.status, await other.text()], [404, '{}']);
    } finally {
        child.kill();
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson a failure\'s code by its error\'s kind, never its words: a setting, the store\'s refusal or silence, no way to it, a source, the folder\'s copy, else other', () => {
    const coded = (code: string): Error => Object.assign(new Error(`TEST ${code}`), { code });
    const cases: Array<readonly [unknown, CopyFailure]> = [
        [new SettingRefused('GENESYSBRAIN_COPIES_PLACE', 'missing'), 'setting_refused'],
        [new StoreRefused(503, 'SlowDown', 'TEST the put'), 'store_refused'],
        [new StoreRefused(403, 'AccessDenied', 'TEST the put'), 'store_refused'],
        [new StoreQuiet('the store went quiet'), 'store_slow'],
        [new SourceFailed('TEST the server\'s series was not read'), 'source_failed'],
        [new FolderRefused('TEST the folder names no version'), 'copy_refused'],
        ...['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH', 'EPIPE'].map((code) => [coded(code), 'store_unreachable'] as const),
        [new AggregateError([coded('ECONNREFUSED'), coded('ENETUNREACH')], ''), 'store_unreachable'],
        ...['EACCES', 'EPERM', 'EROFS', 'ENOSPC', 'ENOTDIR'].map((code) => [coded(code), 'store_refused'] as const),
        [new Error('TEST store_unreachable ECONNREFUSED'), 'other'],
        [coded('ENOENT'), 'other'],
        ['TEST store_slow', 'other'],
        [null, 'other'],
    ];
    for (const [error, code] of cases) assert.equal(failureOf(error), code, String(error));
    assert.ok(cases.every(([, code]) => COPY_FAILURES.includes(code)));
});

test('@lesson the sidecar\'s folder status: the outcome its command kept, else the place\'s newest whole copy; a failure kept, or its file lost, by its code beside it, never the success before', () => {
    const state = mkdtempSync(join(tmpdir(), 'gb-copies-state-'));
    try {
        const T = Date.UTC(2026, 11, 18, 12);
        const sidecar = sidecarOf({ [STATE]: state, GENESYSBRAIN_VERSION: 'TEST-2' }, new Date(T));
        sidecar.turned.held = { doneAt: '2026-12-17T10:00:00.000Z', version: 'TEST-1', orphans: 1 };
        const folderAt = (t: number): CopiesStatus['folder'] => statusOf(sidecar, new Date(t)).folder;
        const place = { doneAt: '2026-12-17T10:00:00.000Z', version: 'TEST-1', orphans: 1 };
        const kept = (outcome: unknown): void => writeFileSync(join(state, 'folder.json'), typeof outcome === 'string' ? outcome : JSON.stringify(outcome));
        assert.deepEqual(folderAt(T), { ...place, failedAt: null, failure: null }, 'none kept: the place\'s');
        kept({ at: '2026-12-18T10:00:00.000Z', version: 'TEST-2', failure: null });
        assert.deepEqual(folderAt(T), { doneAt: '2026-12-18T10:00:00.000Z', version: 'TEST-2', failedAt: null, failure: null, orphans: 1 });
        kept({ at: '2026-12-18T11:00:00.000Z', version: null, failure: 'store_unreachable' });
        assert.deepEqual(folderAt(T), { ...place, failedAt: '2026-12-18T11:00:00.000Z', failure: 'store_unreachable' });
        // Lost -- unreadable, of another form, or gone once read --, from the reading that first found it so.
        for (const lost of ['TEST not JSON', { at: '2026-12-18T11:00:00Z', version: 'TEST-2', failure: null }, { at: '2026-12-18T11:00:00.000Z', version: '', failure: null },
            { at: '2026-12-18T11:00:00.000Z', version: null, failure: 'TEST the store refused' }, { at: '2026-12-18T11:00:00.000Z', version: 'TEST-2', failure: 'other' }, null]) {
            kept({ at: '2026-12-18T10:00:00.000Z', version: 'TEST-2', failure: null });
            assert.equal(folderAt(T).failure, null);
            if (lost === null) rmSync(join(state, 'folder.json'));
            else kept(lost);
            assert.deepEqual(folderAt(T + 1), { ...place, failedAt: new Date(T + 1).toISOString(), failure: 'other' }, JSON.stringify(lost));
            assert.deepEqual(folderAt(T + 2), { ...place, failedAt: new Date(T + 1).toISOString(), failure: 'other' }, 'from the first reading that found it so');
        }
        // The running version: GENESYSBRAIN_VERSION's, none where it is empty or unset.
        assert.equal(statusOf(sidecar, new Date(T)).version, 'TEST-2');
        for (const version of ['', undefined]) assert.equal(statusOf(sidecarOf({ [STATE]: state, GENESYSBRAIN_VERSION: version }, new Date(T)), new Date(T)).version, null);
        // No state folder, or one not absolute: refused by its name.
        assert.throws(() => sidecarOf({}, new Date(T)), (e: unknown) => e instanceof SettingRefused && e.message === `the setting ${STATE} is refused: missing`);
        assert.throws(() => sidecarOf({ [STATE]: 'state' }, new Date(T)), (e: unknown) => e instanceof SettingRefused && e.message === `the setting ${STATE} is refused: malformed`);
    } finally {
        rmSync(state, { recursive: true, force: true });
    }
});

test('@lesson the archive as the status says it: unread where its folder is not read, off where the server says it archives nothing, else archiving', () => {
    const pgdata = mkdtempSync(join(tmpdir(), 'gb-pgdata-'));
    try {
        const unread = { state: 'unread', waiting: 0, oldestAt: null };
        assert.deepEqual([archiveOf(pgdata, true), archiveOf(undefined, true), archiveOf('', false)], [unread, unread, unread]);
        mkdirSync(join(pgdata, 'pg_wal', 'archive_status'), { recursive: true });
        writeFileSync(join(pgdata, 'pg_wal', 'archive_status', `${LOG}.ready`), '');
        assert.deepEqual([archiveOf(pgdata, false).state, archiveOf(pgdata, true).state, archiveOf(pgdata, null).state], ['off', 'archiving', 'archiving']);
        assert.equal(archiveOf(pgdata, false).waiting, 1);
    } finally {
        rmSync(pgdata, { recursive: true, force: true });
    }
});

test('@lesson a segment the archiver marks done between the folder\'s list and the read of its mark waits no more: the others counted, the archive not unread; a mark not read for another cause, unread', () => {
    const pgdata = mkdtempSync(join(tmpdir(), 'gb-pgdata-'));
    // Node's own module object, whose functions the named imports follow once synced (node:module, syncBuiltinESMExports).
    const builtin = fs as { statSync: typeof fs.statSync };
    const realStat = fs.statSync;
    try {
        const marks = join(pgdata, 'pg_wal', 'archive_status');
        mkdirSync(marks, { recursive: true });
        const ready = (n: number): string => join(marks, `0000000100000000000000${n.toString(16).toUpperCase()}.ready`);
        for (const n of [0x21, 0x22, 0x23]) {
            writeFileSync(ready(n), '');
            utimesSync(ready(n), n, n);
        }
        // The archiver renames the oldest's mark as the reading reaches it, after the list named it.
        builtin.statSync = ((path: string, options?: never) => {
            if (path === ready(0x21)) renameSync(ready(0x21), ready(0x21).replace(/\.ready$/, '.done'));
            return realStat(path, options);
        }) as typeof fs.statSync;
        syncBuiltinESMExports();
        assert.deepEqual(archiveOf(pgdata, true), { state: 'archiving', waiting: 2, oldestAt: new Date(0x22 * 1000).toISOString() });
        // A mark there but not read, its folder's permissions for one: the archive unread.
        builtin.statSync = ((path: string, options?: never) => {
            if (path === ready(0x22)) throw Object.assign(new Error('TEST permission denied'), { code: 'EACCES' });
            return realStat(path, options);
        }) as typeof fs.statSync;
        syncBuiltinESMExports();
        assert.deepEqual(archiveOf(pgdata, true), { state: 'unread', waiting: 0, oldestAt: null });
    } finally {
        builtin.statSync = realStat;
        syncBuiltinESMExports();
        rmSync(pgdata, { recursive: true, force: true });
    }
});

test('@lesson the prune\'s outcome kept in the state folder at each turn that prunes, read back as the sidecar starts: a failure by its code, an unreadable one a failure, never a success', async () => {
    const state = mkdtempSync(join(tmpdir(), 'gb-copies-state-'));
    try {
        const held: Held[] = [];
        const place = { where: 'memory', list: async () => [...held], remove: async () => { throw Object.assign(new Error('TEST socket hang up'), { code: 'ECONNRESET' }); } } as unknown as Place;
        const take = async () => ({ series: SERIES, log: LOG, copy: async () => ({ bytes: 7 }) });
        const turned = turnedAnew();
        await saidBy(() => turn(place, turned, take, 30, () => new Date('2026-12-18T12:00:00Z'), async () => [], state));
        const done = { doneAt: '2026-12-18T12:00:00.000Z', failedAt: null, failure: null, heldBack: false };
        assert.deepEqual([turned.prune, JSON.parse(readFileSync(join(state, 'prune.json'), 'utf8'))], [done, done]);
        assert.equal(statSync(join(state, 'prune.json')).mode & 0o777, 0o600);
        assert.deepEqual(sidecarOf({ [STATE]: state }, new Date('2026-12-18T12:05:00Z')).turned.prune, done, 'a restart keeps it');
        // A dead series' log the store will not let go: the failure kept by its code, beside the earlier success.
        held.push({ name: `9/wal/${LOG}`, bytes: 1, modifiedAt: '2026-01-01T00:00:00.000Z' });
        await saidBy(() => turn(place, turned, take, 30, () => new Date('2026-12-19T12:00:00Z'), async () => [], state));
        const failed = { doneAt: '2026-12-18T12:00:00.000Z', failedAt: '2026-12-19T12:00:00.000Z', failure: 'store_unreachable', heldBack: false };
        assert.deepEqual(sidecarOf({ [STATE]: state }, new Date('2026-12-19T12:05:00Z')).turned.prune, failed);
        // Unreadable: a failure from the sidecar's start; none kept: none said.
        writeFileSync(join(state, 'prune.json'), '{"doneAt": "TEST"}');
        assert.deepEqual(sidecarOf({ [STATE]: state }, new Date('2026-12-20T00:00:00Z')).turned.prune, { doneAt: null, failedAt: '2026-12-20T00:00:00.000Z', failure: 'other', heldBack: false });
        rmSync(join(state, 'prune.json'));
        assert.deepEqual(sidecarOf({ [STATE]: state }, new Date('2026-12-20T00:00:00Z')).turned.prune, turnedAnew().prune);
        // A state folder the turn cannot write: said, the outcome still served.
        const unkept = await saidBy(() => turn(place, turned, take, 30, () => new Date('2026-12-20T12:00:00Z'), async () => [], join(state, 'none')));
        assert.deepEqual(unkept.filter((l) => l['event'] === 'copies_state_unkept').map((l) => [l['severity'], l['file']]), [['ALERT', 'prune.json']]);
        assert.equal(turned.prune.failedAt, '2026-12-20T12:00:00.000Z');
    } finally {
        rmSync(state, { recursive: true, force: true });
    }
});

test('@lesson the turn reads the place: the newest whole copy done and its bytes, the folder\'s newest whole copy and its version, the orphans counted and said; a failed pruning said by its code', async () => {
    const held: Held[] = [
        { name: 'folder/20261217T100000Z', bytes: 1, modifiedAt: '2026-12-17T10:00:00.000Z' },
        { name: 'folder/20261218T080000.000Z-TEST-1/data', bytes: 1, modifiedAt: '2026-12-18T08:00:01.000Z' },
        { name: 'folder/20261218T080000.000Z-TEST-1/done', bytes: 1, modifiedAt: '2026-12-18T08:00:02.000Z' },
        // A folder's copy in flight, its archive alone within its day; a record alone, an orphan at once.
        { name: 'folder/20261218T090000.000Z-TEST-2/data', bytes: 1, modifiedAt: '2026-12-18T09:00:01.000Z' },
        { name: 'folder/20261218T093000.000Z-TEST-3/done', bytes: 1, modifiedAt: '2026-12-18T09:30:02.000Z' },
        { name: `${SERIES}/base/20261218T020000Z-${LOG}/data`, bytes: 4096, modifiedAt: '2026-12-18T02:10:00.000Z' },
        { name: `${SERIES}/base/20261218T020000Z-${LOG}/done`, bytes: 1, modifiedAt: '2026-12-18T02:20:00.000Z' },
        // A whole copy's record alone, newer: no copy done; another series' archive alone, two days on: an orphan.
        { name: `${SERIES}/base/20261218T050000Z-${LOG}/done`, bytes: 1, modifiedAt: '2026-12-18T05:20:00.000Z' },
        { name: `9/base/20261216T050000Z-${LOG}/data`, bytes: 1, modifiedAt: '2026-12-16T05:20:00.000Z' },
    ];
    const place = { where: 'memory', list: async () => [...held], remove: async () => { throw new StoreRefused(403, 'AccessDenied', 'TEST the deletion'); } } as unknown as Place;
    const turned = turnedAnew();
    let copies = 0;
    const copy = async () => { copies += 1; return { bytes: 7 }; };
    // An earlier turn that read neither the place nor the server: its failure kept until a turn finds a whole copy done within its day.
    turned.whole = { ...turned.whole, failedAt: '2026-12-18T11:50:00.000Z', failure: 'store_unreachable' };
    const first = await saidBy(() => turn(place, turned, async () => ({ series: SERIES, log: LOG, copy }), 30, () => new Date('2026-12-18T12:00:00Z')));
    assert.equal(copies, 0, 'the series\' own newest done, within its day: none taken');
    assert.deepEqual(turned.whole, { doneAt: '2026-12-18T02:20:00.000Z', bytes: 4096, failedAt: null, failure: null, orphans: 2 });
    assert.deepEqual(turned.held, { doneAt: '2026-12-18T08:00:00.000Z', version: 'TEST-1', orphans: 1 });
    assert.deepEqual([turned.series, turned.checkedAt], [SERIES, '2026-12-18T12:00:00.000Z']);
    assert.deepEqual(first, [{ severity: 'ALERT', event: 'copies_orphans', whole: [`9/base/20261216T050000Z-${LOG}`, `${SERIES}/base/20261218T050000Z-${LOG}`],
        folder: ['folder/20261218T093000.000Z-TEST-3'] }]);
    // A day past the newest: a copy taken, then the days kept, whose failure is said and kept apart from the copy's, by its code.
    const second = await saidBy(() => turn(place, turned, async () => ({ series: SERIES, log: LOG, copy }), 1, () => new Date('2026-12-19T03:00:00Z')));
    assert.deepEqual([copies, turned.whole.bytes, turned.whole.doneAt, turned.whole.failedAt], [1, 7, '2026-12-19T03:00:00.000Z', null]);
    assert.deepEqual(turned.prune, { doneAt: null, failedAt: '2026-12-19T03:00:00.000Z', failure: 'store_refused', heldBack: false });
    assert.ok(second.some((l) => l['severity'] === 'ALERT' && l['event'] === 'copies_prune_failed' && String(l['why']).includes('AccessDenied')));
    // Why a step failed, as a line says it: a setting by its name, an error's words cut at 300, nothing of another kind.
    assert.equal(whyOf(new SettingRefused('GENESYSBRAIN_COPIES_PLACE', 'missing')), 'the setting GENESYSBRAIN_COPIES_PLACE is refused: missing');
    assert.equal(whyOf(new Error('x'.repeat(400))).length, 300);
    assert.equal(whyOf('TESTVALUE'), 'unknown');
    // An error of no words: a connection's attempts, each its own; else its code; else its kind.
    const refused = Object.assign(new Error('connect ECONNREFUSED 192.0.2.1:443'), { code: 'ECONNREFUSED' });
    assert.equal(whyOf(Object.assign(new AggregateError([refused, new Error('connect ENETUNREACH 2001:db8::1:443')], ''), { code: 'ECONNREFUSED' })),
        'connect ECONNREFUSED 192.0.2.1:443; connect ENETUNREACH 2001:db8::1:443');
    assert.deepEqual([whyOf(Object.assign(new Error(''), { code: 'ETIMEDOUT' })), whyOf(new Error('')), whyOf(new AggregateError([], ''))], ['ETIMEDOUT', 'Error', 'AggregateError']);
    assert.equal(whyOf(new AggregateError([refused], '')), 'connect ECONNREFUSED 192.0.2.1:443', 'one attempt\'s words');
});

test('@lesson a whole copy\'s record alone is no copy done: the turn takes one at once, two hours on, and counts the orphan and says it', async () => {
    const now = new Date('2026-12-18T12:00:00.900Z');
    const alone = '123/base/20261218T100000Z-000000010000000000000001';
    const place = { where: 'memory', list: async () => [{ name: `${alone}/done`, bytes: 20, modifiedAt: new Date(now.getTime() - 7_200_000).toISOString() }], remove: async () => undefined } as unknown as Place;
    const turned = turnedAnew();
    let started = false;
    const said = await saidBy(() => turn(place, turned, async () => ({ series: '123', log: '000000010000000000000004', copy: async () => { started = true; return { bytes: 10 }; } }), 30, () => now));
    assert.equal(started, true);
    assert.deepEqual(turned.whole, { doneAt: now.toISOString(), bytes: 10, failedAt: null, failure: null, orphans: 1 });
    assert.deepEqual(said.filter((l) => l['event'] === 'copies_orphans'), [{ severity: 'ALERT', event: 'copies_orphans', whole: [alone], folder: [] }]);
});

test('@lesson the copies orphaned: a record alone at once, an archive alone a day and a millisecond on, never at a day exactly, the whole copies\' and the folder\'s', () => {
    const now = Date.UTC(2026, 11, 18, 12);
    const day = 86_400_000;
    const whole = (t: number, object: string): Held => ({ name: `${SERIES}/base/${stampOf(new Date(t))}-${LOG}/${object}`, bytes: 1, modifiedAt: new Date(t).toISOString() });
    const folder = (t: number, object: string): Held => ({ name: `folder/${folderStampOf(new Date(t))}-TEST-1/${object}`, bytes: 1, modifiedAt: new Date(t).toISOString() });
    const none = { whole: [], folder: [] };
    const archives = [whole(now - day, 'data'), folder(now - day, 'data')];
    assert.deepEqual(orphansOf(archives, now), none, 'a day exactly: its record may still come');
    assert.deepEqual(orphansOf(archives, now + 1), { whole: [`${SERIES}/base/${stampOf(new Date(now - day))}-${LOG}`], folder: [`folder/${folderStampOf(new Date(now - day))}-TEST-1`] });
    assert.deepEqual(orphansOf([whole(now - 1000, 'done'), folder(now - 1, 'done')], now),
        { whole: [`${SERIES}/base/${stampOf(new Date(now - 1000))}-${LOG}`], folder: [`folder/${folderStampOf(new Date(now - 1))}-TEST-1`] }, 'a record alone at once');
    const both = [whole(now - 5 * day, 'data'), whole(now - 5 * day, 'done'), folder(now - 5 * day, 'data'), folder(now - 5 * day, 'done')];
    assert.deepEqual(orphansOf([...both, { name: `folder/${stampOf(new Date(now - 5 * day))}`, bytes: 1, modifiedAt: new Date(now - 5 * day).toISOString() }], now), none,
        'each copy whole, the older name\'s of one object among them');
});

test('@lesson the turn says the timelines\' histories it archived, each by its name, and no such line where it archived none', async () => {
    const place = { where: 'memory', list: async () => [], remove: async () => undefined } as unknown as Place;
    const turned = turnedAnew();
    const copy = async () => ({ bytes: 7 });
    const said = await saidBy(async () => {
        await turn(place, turned, async () => ({ series: SERIES, log: LOG, copy }), 30, () => new Date('2026-12-19T03:00:00Z'), async () => ['00000002.history']);
        await turn(place, turned, async () => ({ series: SERIES, log: LOG, copy }), 30, () => new Date('2026-12-19T03:10:00Z'), async () => []);
    });
    assert.deepEqual(said.filter((l) => l['event'] === 'copies_histories_archived'), [{ severity: 'INFO', event: 'copies_histories_archived', files: ['00000002.history'] }]);
});

test('@lesson a setting\'s refusal said whole, however long its name: the cut at 300 is an error\'s own words alone', () => {
    const refusal = new SettingRefused(`GENESYSBRAIN_${'A'.repeat(300)}`, 'missing');
    assert.equal(whyOf(refusal), refusal.message);
    assert.ok(whyOf(refusal).length > 300);
});

test('@lesson the turn on a place with no folder copy and a whole copy in flight: no folder copy said null, the newest done alone, a pruning done said', async () => {
    const held: Held[] = [
        { name: `${SERIES}/base/20261218T020000Z-${LOG}/data`, bytes: 1, modifiedAt: '2026-12-18T02:10:00.000Z' },
        { name: `${SERIES}/base/20261218T020000Z-${LOG}/done`, bytes: 1, modifiedAt: '2026-12-18T02:20:00.000Z' },
        { name: `${SERIES}/base/20261218T110000Z-${LOG}/data`, bytes: 1, modifiedAt: '2026-12-18T11:30:00.000Z' },
    ];
    const place = { where: 'memory', list: async () => [...held], remove: async () => undefined } as unknown as Place;
    const turned = turnedAnew();
    const copy = async () => ({ bytes: 7 });
    const first = await saidBy(() => turn(place, turned, async () => ({ series: SERIES, log: LOG, copy }), 30, () => new Date('2026-12-18T12:00:00Z')));
    assert.deepEqual([turned.whole.doneAt, turned.whole.orphans, turned.held, first], ['2026-12-18T02:20:00.000Z', 0, { doneAt: null, version: null, orphans: 0 }, []],
        'a whole copy in flight is none done, and no orphan within its day');
    const said = await saidBy(() => turn(place, turned, async () => ({ series: SERIES, log: LOG, copy }), 30, () => new Date('2026-12-19T03:00:00Z')));
    assert.deepEqual([turned.whole.doneAt, turned.prune.doneAt, turned.held.doneAt], ['2026-12-19T03:00:00.000Z', '2026-12-19T03:00:00.000Z', null]);
    assert.deepEqual(said, [{ severity: 'INFO', event: 'copies_pruned', removed: 0, kept: 3, heldBack: [] }]);
});

test('@lesson a whole copy on doubles of psql and pg_basebackup: its line with its name, bytes, seconds and points; the status says each whole copy, done or not', () => {
    const { root, env } = world();
    try {
        const bin = join(root, 'bin');
        mkdirSync(bin);
        for (const role of ['psql', 'pg_basebackup']) {
            writeFileSync(join(bin, role), `#!/bin/sh\nexec "${process.execPath}" "${join(import.meta.dirname, 'testing', 'serverDouble.ts')}" ${role} "$@"\n`, { mode: 0o700 });
        }
        writeFileSync(join(root, 'archive'), Buffer.concat([Buffer.from(`START WAL LOCATION: 0/2A000028 (file ${LOG})\n`), Buffer.alloc(1 << 16, 5)]));
        const whole = run(['whole'], { ...env, PATH: `${bin}:${env['PATH'] ?? ''}`, [DOUBLE.series]: `${SERIES} ${LOG}`, [DOUBLE.backup]: join(root, 'archive'),
            [DOUBLE.backupSaid]: 'pg_basebackup: write-ahead log start point: 0/2A000028 on timeline 1\npg_basebackup: write-ahead log end point: 0/2A000100\n' });
        assert.equal(whole.code, 0, whole.err);
        const [done, ...more] = lines(whole.out);
        assert.deepEqual([done?.['severity'], done?.['event'], done?.['points'], more],
            ['INFO', 'copies_whole_done', { start: '0/2A000028', timeline: '1', end: '0/2A000100', startLog: LOG }, []]);
        assert.match(String(done?.['name']), new RegExp(`^${SERIES}/base/\\d{8}T\\d{6}Z-${LOG}$`));
        assert.ok(Number(done?.['bytes']) > 0 && Number.isInteger(done?.['seconds']));
        // A whole copy begun and never done beside it: the status says both, each by its folder, oldest first.
        mkdirSync(join(root, 'place', SERIES, 'base', `20200101T020000Z-${LOG}`), { recursive: true });
        writeFileSync(join(root, 'place', SERIES, 'base', `20200101T020000Z-${LOG}`, 'data'), 'half');
        const status = run(['status'], env);
        assert.deepEqual(lines(status.out).filter((l) => l['event'] === 'copies_whole_held').map((l) => [l['name'], l['done']]),
            [[`${SERIES}/base/20200101T020000Z-${LOG}`, false], [done?.['name'], true]]);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson the sidecar\'s turns start no pg_basebackup while no whole copy is due: the series asked alone, one started for the copy due and read whole', async () => {
    const { root, env, data } = world();
    try {
        const bin = join(root, 'bin');
        mkdirSync(bin);
        for (const role of ['psql', 'pg_basebackup']) {
            writeFileSync(join(bin, role), `#!/bin/sh\nexec "${process.execPath}" "${join(import.meta.dirname, 'testing', 'serverDouble.ts')}" ${role} "$@"\n`, { mode: 0o700 });
        }
        writeFileSync(join(root, 'archive'), Buffer.concat([Buffer.from(`START WAL LOCATION: 0/2A000028 (file ${LOG})\n`), Buffer.alloc(1 << 16, 5)]));
        const starts = join(root, 'starts');
        const served: NodeJS.ProcessEnv = { ...env, PATH: `${bin}:${env['PATH'] ?? ''}`, [DOUBLE.series]: `${SERIES} ${LOG}`, [DOUBLE.backup]: join(root, 'archive'),
            [DOUBLE.backupSaid]: 'pg_basebackup: write-ahead log start point: 0/2A000028 on timeline 1\n', [DOUBLE.backupStarts]: starts };
        const place = placeOf(served);
        const folder = join(root, 'place', SERIES, 'base', `20261218T110000Z-${LOG}`);
        mkdirSync(folder, { recursive: true });
        for (const name of ['data', 'done']) writeFileSync(join(folder, name), 'sealed');
        const turned = turnedAnew();
        for (const minute of [0, 10, 20, 30]) await turn(place, turned, () => wholeNow(place, served), 30, () => new Date(Date.UTC(2026, 11, 18, 12, minute)));
        assert.deepEqual([existsSync(starts), turned.series, turned.whole.bytes, turned.checkedAt], [false, SERIES, 6, '2026-12-18T12:30:00.000Z'],
            'four turns within the day of the newest done: the series asked, no pg_basebackup started, its archive\'s bytes the place\'s');
        await turn(place, turned, () => wholeNow(place, served), 30, () => new Date('2026-12-19T12:00:00Z'));
        assert.deepEqual(readFileSync(starts, 'utf8').split('\n').filter(Boolean), ['started'], 'a day past it: one started, for the copy due');
        const newest = wholesOf(await place.list('')).at(-1);
        assert.notEqual(newest?.folder, `${SERIES}/base/20261218T110000Z-${LOG}`);
        assert.equal(turned.whole.bytes, statSync(join(root, 'place', `${newest?.folder}/data`)).size, 'its archive read whole into the copy');
        // The cluster restored whole, now on a timeline of its own: its history archived at the next turn, once, and a whole copy taken on it
        // at once, the day of the newest done not waited for.
        writeFileSync(join(data, 'pg_wal', '00000002.history'), '1\t0/2A000100\tno recovery target specified\n');
        const onTwo: NodeJS.ProcessEnv = { ...served, [DOUBLE.series]: `${SERIES} 00000002000000000000002B` };
        const histories = (series: string) => archiveHistories(place, recipientFrom(served), series, data);
        await turn(place, turned, () => wholeNow(place, onTwo), 30, () => new Date('2026-12-19T12:10:00Z'), histories);
        await turn(place, turned, () => wholeNow(place, onTwo), 30, () => new Date('2026-12-19T12:20:00Z'), histories);
        assert.deepEqual(readFileSync(starts, 'utf8').split('\n').filter(Boolean), ['started', 'started'], 'one more, for the timeline\'s first copy, then none');
        assert.ok(existsSync(join(root, 'place', SERIES, 'wal', '00000002.history')), 'the timeline\'s history archived');
        // A copy due whose recipient cannot be read: refused before its source starts, no pg_basebackup left holding a sender for it.
        await assert.rejects((await wholeNow(place, { ...onTwo, GENESYSBRAIN_COPIES_RECIPIENT_FILE: join(root, 'no-recipient') })).copy(), /GENESYSBRAIN_COPIES_RECIPIENT_FILE/);
        await new Promise((resolve) => setTimeout(resolve, 1_500));
        assert.equal(readFileSync(starts, 'utf8').split('\n').filter(Boolean).length, 2, 'none started for a copy refused, a second and a half on');
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson the sidecar\'s own turn archives the timeline\'s history PGDATA holds: its line, its name, the place holding it sealed', async () => {
    const { root, env, data } = world();
    const bin = join(root, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'psql'), `#!/bin/sh\nexec "${process.execPath}" "${join(import.meta.dirname, 'testing', 'serverDouble.ts')}" psql "$@"\n`, { mode: 0o700 });
    writeFileSync(join(data, 'pg_wal', '00000002.history'), '1\t0/2A000100\tno recovery target specified\n');
    // The server on timeline 2, its copy done an hour ago: no whole copy due, the turn's history its one work.
    const folder = join(root, 'place', SERIES, 'base', `${stampOf(new Date(Date.now() - 3_600_000))}-00000002000000000000002B`);
    mkdirSync(folder, { recursive: true });
    for (const name of ['data', 'done']) writeFileSync(join(folder, name), 'sealed');
    const port = await freePort();
    // The double's psql answers the series; the measure's statement it hands on, to a psql that fails.
    const child = spawn(process.execPath, [MAIN, 'run'], {
        env: { ...env, PATH: `${bin}:${env['PATH'] ?? ''}`, [DOUBLE.series]: `${SERIES} 00000002000000000000002B`, [DOUBLE.psql]: join(failingPsql(root), 'psql'),
            GENESYSBRAIN_COPIES_STATUS_PORT: String(port), PGDATA: data },
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    try {
        const said: Array<Record<string, unknown>> = [];
        hearing(child, (line) => { said.push(line); });
        // The turn's end read off its status, its next ten minutes on; then a moment for a line in flight.
        for (let tries = 0; ; tries += 1) {
            assert.ok(tries < 300 && child.exitCode === null, 'the sidecar ended its first turn within a minute, still running');
            const status: Record<string, unknown> = await fetch(`http://127.0.0.1:${port}/status`).then(async (r) => await r.json() as Record<string, unknown>, () => ({}));
            if (typeof status['checkedAt'] === 'string') break;
            await new Promise((resolve) => setTimeout(resolve, 200));
        }
        await new Promise((resolve) => setTimeout(resolve, 300));
        assert.deepEqual(said.filter((l) => l['event'] !== 'copies_measure_failed'), [said[0], { severity: 'INFO', event: 'copies_histories_archived', files: ['00000002.history'] }]);
        const held = readFileSync(join(root, 'place', SERIES, 'wal', '00000002.history'));
        assert.ok(held.length > 0 && !held.includes('no recovery target'), 'the history in the place, sealed');
    } finally {
        child.kill();
        rmSync(root, { recursive: true, force: true });
    }
});

/**
 * The sidecar on the server's doubles, each of which writes down its process and what it is: psql answers the series alone, and waits at the
 * measure's sample; pg_basebackup hands `archive`, then waits for its stop, or ends well. Past the lesson `t`, whatever its end, each sidecar
 * and what it started are stopped, then `root`, where they are written down, is removed.
 */
function onDoubles(t: TestContext, root: string, env: NodeJS.ProcessEnv, archive: Buffer) {
    const [bin, doubles, starts] = ['bin', 'doubles', 'starts'].map((name) => join(root, name)) as [string, string, string];
    mkdirSync(bin);
    const written = (what: string) => `echo "$$ ${what}" >> "${doubles}"`;
    const double = (role: string) => `exec "${process.execPath}" "${join(import.meta.dirname, 'testing', 'serverDouble.ts')}" ${role} "$@"`;
    writeFileSync(join(bin, 'psql'), `#!/bin/sh\ncase "$*" in *pg_control_system*) ${written('series')}; ${double('psql')};; esac\n${written('sample')}\nexec sleep 60\n`, { mode: 0o700 });
    writeFileSync(join(bin, 'pg_basebackup'), `#!/bin/sh\n${written('backup')}\n${double('pg_basebackup')}\n`, { mode: 0o700 });
    writeFileSync(join(root, 'archive'), archive);
    const read = (path: string): string => (existsSync(path) ? readFileSync(path, 'utf8') : '');
    const signalled = (pid: number, signal: NodeJS.Signals | 0): boolean => { try { return process.kill(pid, signal); } catch { return false; } };
    /** The doubles going on, what each is by its process. */
    const goingOn = (): Map<number, string> => new Map(read(doubles).split('\n').filter(Boolean).map((line) => line.split(' ') as [string, string])
        .map(([pid, what]) => [Number(pid), what] as const).filter(([pid]) => signalled(pid, 0)));
    const sidecars: Array<{ readonly child: Sidecar; readonly ended: Promise<unknown> }> = [];
    t.after(async () => {
        // The sidecars first, which start the others.
        for (const { child } of sidecars) child.kill('SIGKILL');
        await Promise.all(sidecars.map(({ ended }) => ended));
        for (const pid of goingOn().keys()) signalled(pid, 'SIGKILL');
        rmSync(root, { recursive: true, force: true });
    });
    const reached = async (what: string, is: () => boolean) => {
        for (const until = Date.now() + 20_000; !is(); await new Promise((resolve) => { setTimeout(resolve, 20); })) assert.ok(Date.now() < until, what);
    };
    const sidecar = async (backupExit: '0' | 'stopped') => {
        const child = spawn(process.execPath, [MAIN, 'run'], { env: { ...env, PATH: `${bin}:${env['PATH'] ?? ''}`, GENESYSBRAIN_COPIES_STATUS_PORT: String(await freePort()),
            [DOUBLE.series]: `${SERIES} ${LOG}`, [DOUBLE.backup]: join(root, 'archive'), [DOUBLE.backupStarts]: starts, [DOUBLE.backupExit]: backupExit },
        stdio: ['ignore', 'pipe', 'pipe'] });
        const ended = new Promise<unknown>((resolve) => { child.on('close', (code, by) => { resolve({ code, by }); }); });
        sidecars.push({ child, ended });
        const said: string[] = [];
        hearing(child, (line) => { said.push(String(line['event'])); });
        return { child, ended, said };
    };
    const copying = async (middle: string, is: () => boolean) => {
        const started = await sidecar('stopped');
        await reached(`its pg_basebackup going on, a psql at the measure's sample, and ${middle}`, () => {
            const on = [...goingOn().values()];
            return on.includes('backup') && on.includes('sample') && is();
        });
        return started;
    };
    const told = async ({ child, ended, said }: Awaited<ReturnType<typeof sidecar>>, signal: NodeJS.Signals, when: string, most = 5_000) => {
        child.kill(signal);
        assert.deepEqual(await within(ended, most, `going on ${most} ms after it was told to end`), { code: 0, by: null }, `${when}, ${signal}`);
        assert.ok(!said.includes('copies_whole_failed'), `${when}, ${signal}: told to end, it says no failure`);
        await reached(`${when}, ${signal}: what it started ended with it`, () => goingOn().size === 0);
    };
    return { sidecar, copying, handed: () => read(starts) === 'started\nwaiting\n', told, anew: () => { for (const made of [doubles, starts]) rmSync(made); } };
}

// The kernel gives a container's first process no signal it does not ask for: one that ends here by the signal's own action would there go on.
// The database's image names SIGINT, as Postgres's own does, and SIGTERM is what any other is told by.
test('@lesson the sidecar ends by itself once told to, by either signal, and what it started with it: in the middle of a whole copy, nothing of it left and no failure said; between two turns, the one its next start took done', { timeout: 120_000 }, async (t) => {
    const { root, env } = world();
    const { sidecar, copying, handed, told, anew } = onDoubles(t, root, env, Buffer.concat([Buffer.from(`START WAL LOCATION: 0/2A000028 (file ${LOG})\n`), Buffer.alloc(1 << 20, 5)]));
    const place = join(root, 'place');
    const files = () => (existsSync(place) ? readdirSync(place, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => entry.name) : []);
    for (const signal of ['SIGINT', 'SIGTERM'] as const) {
        const cut = await copying('its archive handed, written beside its name', () => handed() && /^data\.[0-9a-f]{12}\.part$/.test(files().join()));
        await told(cut, signal, 'in the middle of a whole copy');
        assert.deepEqual(files(), [], 'nothing of it left');
        const next = await sidecar('0');
        await saidUntil(next.child, ['copies_whole_done', 'copies_pruned']);
        await told(next, signal, 'between two turns');
        assert.deepEqual(lines(run(['status'], env).out).filter((l) => l['event'] === 'copies_whole_held').map((l) => l['done']), [true]);
        rmSync(place, { recursive: true });
        anew();
    }
});

// @lesson -- red with another bound of what a sidecar told to end gives up first (GIVEN_UP_MS), which the lesson below, on a store that never
// answers, leaves room about: on the lesson's own clock, at its millisecond.
test('@lesson told to end, a sidecar waits for what it gives up first ten seconds at the most, by either signal', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const ends = t.mock.method(process, 'exit', (() => undefined) as () => never);
    const held = new Map((['SIGINT', 'SIGTERM'] as const).map((signal) => [signal, process.listeners(signal)]));
    void servesUntilTold(() => new Promise(() => {}));
    for (const [signal, before] of held) {
        const [told, ...more] = process.listeners(signal).filter((listener) => !before.includes(listener));
        assert.ok(told !== undefined && more.length === 0, `it asks for ${signal}`);
        process.removeListener(signal, told);
        ends.mock.resetCalls();
        told(signal);
        t.mock.timers.tick(9_999);
        assert.equal(ends.mock.callCount(), 0, `${signal}: still waiting a millisecond before`);
        t.mock.timers.tick(1);
        assert.deepEqual(ends.mock.calls.map((call) => call.arguments), [[0]], signal);
    }
});

test('@lesson the sidecar told to end in the middle of a whole copy to a bucket: its upload aborted, once the part it sends is answered; ended all the same where the store does not answer', { timeout: 120_000 }, async (t) => {
    // Past the 32 MiB of one part, of bytes gzip does not make fewer.
    const archive = randomBytes(40 << 20);
    const credentials: Credentials = { accessKeyId: 'TESTKEY', secretAccessKey: 'TESTSECRET', sessionToken: null };
    const cut = async (signal: NodeJS.Signals, store: 'quick' | 'slow' | 'silent', most: number) => {
        const { root, env } = world();
        const double = await s3Double({ bucket: 'copies', region: 'test-1', credentials });
        if (store !== 'quick') double.holdPuts();
        writeFileSync(join(root, 'ca'), double.ca);
        writeFileSync(join(root, 'credentials'), `[default]\naws_access_key_id = ${credentials.accessKeyId}\naws_secret_access_key = ${credentials.secretAccessKey}\n`, { mode: 0o600 });
        const { copying, handed, told } = onDoubles(t, root, { ...env, GENESYSBRAIN_COPIES_PLACE: 's3://copies/gb', GENESYSBRAIN_COPIES_S3_ENDPOINT: double.endpoint.href,
            GENESYSBRAIN_COPIES_S3_REGION: 'test-1', GENESYSBRAIN_COPIES_S3_PATH_STYLE: 'true', GENESYSBRAIN_COPIES_S3_CREDENTIALS_FILE: join(root, 'credentials'),
            GENESYSBRAIN_COPIES_S3_CA_FILE: join(root, 'ca') }, archive);
        const parts = () => [...double.uploads.values()].map((upload) => upload.size);
        try {
            const sidecar = await copying('its first part sent', () => (store === 'quick' ? handed() && parts().join() === '1' : parts().join() === '0'));
            if (store === 'slow') void double.held().then((answer) => { setTimeout(answer, 1_000); });
            await told(sidecar, signal, `its store ${store}`, most);
            assert.deepEqual([parts(), double.objects.size], [store === 'silent' ? [0] : [], 0], `its store ${store}`);
        } finally {
            await double.close();
        }
    };
    await Promise.all([cut('SIGTERM', 'quick', 5_000), cut('SIGINT', 'slow', 5_000), cut('SIGTERM', 'silent', 15_000)]);
});

test('@lesson each command of no argument, given one: the usage and exit 2, nothing done', () => {
    const { root, env } = world();
    try {
        for (const command of ['folder', 'whole', 'prune', 'status', 'run']) {
            const ran = run([command, 'more'], { ...env, PATH: failingPsql(join(root, command)) }, { input: Buffer.alloc(0) });
            assert.deepEqual([ran.code, ran.out, ran.err.startsWith('usage: main.ts archive')], [2, '', true], command);
        }
        assert.deepEqual([existsSync(join(root, 'place')), existsSync(join(root, 'state', 'folder.json'))], [false, false], 'the place never written, no outcome kept');
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson the sidecar\'s port at its edges: 1 and 65535 taken, 65536 and a port not whole refused by the setting\'s name', () => {
    const { root, env } = world();
    try {
        // No place named: a port taken goes on to the place's refusal, and nothing is ever served.
        for (const [port, why] of [['1', 'GENESYSBRAIN_COPIES_PLACE is refused: missing'], ['65535', 'GENESYSBRAIN_COPIES_PLACE is refused: missing'],
            ['65536', 'GENESYSBRAIN_COPIES_STATUS_PORT is refused: malformed'], ['1.5', 'GENESYSBRAIN_COPIES_STATUS_PORT is refused: malformed']] as const) {
            const ran = run(['run'], { ...env, GENESYSBRAIN_COPIES_PLACE: undefined, GENESYSBRAIN_COPIES_STATUS_PORT: port });
            assert.deepEqual([ran.code, lines(ran.out).map((l) => [l['event'], l['why']])], [1, [['copies_failed', `the setting ${why}`]]], port);
        }
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson the sidecar with no recipient, or no state folder, never starts: exit 1, the setting named, nothing served', () => {
    const { root, env } = world();
    try {
        for (const unset of ['GENESYSBRAIN_COPIES_RECIPIENT_FILE', STATE]) {
            // A port of its range, the deployment's (deploy/copies/database.yaml), never bound: the sidecar ends before it would serve.
            const ran = spawnSync(process.execPath, [MAIN, 'run'], { env: { ...env, PATH: failingPsql(join(root, unset)), [unset]: undefined, GENESYSBRAIN_COPIES_STATUS_PORT: '9187' },
                timeout: 20_000 });
            assert.deepEqual([ran.status, lines(ran.stdout.toString()).map((l) => [l['event'], l['why']])], [1, [['copies_failed', `the setting ${unset} is refused: missing`]]]);
        }
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson the sidecar\'s status where its data folder or PGDATA is named empty or not at all: 200, no volume, the archive unread, never the folder it runs in', { timeout: 60_000 }, async () => {
    const { root, env, data } = world();
    writeFileSync(join(data, 'pg_wal', 'archive_status', `${LOG}.ready`), '');
    try {
        for (const named of [{ PGDATA: '' }, { GENESYSBRAIN_COPIES_DATA_FOLDER: '' }]) {
            const port = await freePort();
            // Run in the cluster's data folder, whose log marks a reading of an empty path would find.
            const child = spawn(process.execPath, [MAIN, 'run'], {
                cwd: data, env: { ...env, PATH: failingPsql(join(root, Object.keys(named)[0] as string)), GENESYSBRAIN_COPIES_STATUS_PORT: String(port), ...named },
                stdio: ['ignore', 'pipe', 'pipe'],
            });
            try {
                await saidUntil(child, ['copies_started']);
                const answer = await fetch(`http://127.0.0.1:${port}/status`);
                const status = await answer.json() as CopiesStatus;
                assert.deepEqual([answer.status, status.volume, status.archive], [200, null, { state: 'unread', waiting: 0, oldestAt: null }], JSON.stringify(named));
            } finally {
                child.kill();
            }
        }
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

const CREDENTIALS: Credentials = { accessKeyId: 'TESTKEY', secretAccessKey: 'TEST secret of the double', sessionToken: null };
const SEGMENT = 16n * 1024n * 1024n;
/** A segment's file name on timeline 1, of 16 MiB segments, by its number. */
const segmentFile = (segno: number): string => `00000001${[Math.floor(segno / 256), segno % 256].map((n) => n.toString(16).toUpperCase().padStart(8, '0')).join('')}`;
/** A snapshot of a server whose transactions each end within the second they start, by its instant (ms): XIDs of its seconds. */
const endedBy = (at: number): Snapshot => ({ xmin: BigInt(Math.floor(at / 1000)), xmax: BigInt(Math.floor(at / 1000)), running: [] });
/**
 * A sample of the server as the sidecar reads one, on timeline 1, archiving, of 16 MiB segments, no segment marked done unless said, a
 * transaction ended since any sample before unless said.
 */
const serverAt = (at: number, position: bigint, archived: string | null, more: Partial<ServerLog> = {}): ServerLog =>
    ({ at, snapshot: endedBy(at), position, timeline: '00000001', archived, done: null, archiving: true, segmentBytes: SEGMENT, opening: null, ...more });

const WAL_SEGMENT = Number(SEGMENT);
const WAL_PAGE = 8192;

/**
 * A server's log as Postgres lays it out (xlog_internal.h, xlogrecord.h), of 16 MiB segments and 8 kB pages: each page's header, a long one
 * at a segment's start, the rest of a record a page opens with by its flag and length; each record where the last ended, its header split
 * across pages where fewer than its 24 bytes are left. Each segment's first mebibyte kept, as its file in pg_wal holds it; the split ones.
 */
class WalDouble {
    insert: number;
    readonly split: number[] = [];
    private readonly heads = new Map<number, Buffer>();

    constructor(segno: number) {
        this.header(segno * WAL_SEGMENT, 0);
        this.insert = segno * WAL_SEGMENT + 40;
    }

    /** A record written: where it starts and ends, the segments it closed. */
    write(length: number, rmid: number, xid: number): { start: number; end: number; closed: number[] } {
        const closed: number[] = [];
        const start = this.insert;
        const room = WAL_PAGE - (start % WAL_PAGE);
        let at = start;
        let left = length;
        while (left > WAL_PAGE - (at % WAL_PAGE)) {
            left -= WAL_PAGE - (at % WAL_PAGE);
            at = this.page(at + WAL_PAGE - (at % WAL_PAGE), left, closed);
        }
        // Its header's length, XID and manager (xl_tot_len, xl_xid, xl_rmid) where they fall: what of it the page holds there, 8 bytes at
        // least, the rest past the next page's header.
        const header = Buffer.alloc(24);
        header.writeUInt32LE(length, 0);
        header.writeUInt32LE(xid, 4);
        header.writeUInt8(rmid, 17);
        this.put(start, header.subarray(0, Math.min(room, 24)));
        if (room < 24) {
            this.split.push(start);
            this.put(start + room + ((start + room) % WAL_SEGMENT === 0 ? 40 : 24), header.subarray(room));
        }
        const end = at + left;
        const next = Math.ceil(end / 8) * 8;
        this.insert = next % WAL_PAGE === 0 ? this.page(next, 0, closed) : next;
        return { start, end, closed };
    }

    /** A switch: its record, the next segment open past its long header; the segment it closed. */
    switched(): number {
        const segno = Math.floor(this.write(24, 0, 0).start / WAL_SEGMENT);
        this.header((segno + 1) * WAL_SEGMENT, 0);
        this.insert = (segno + 1) * WAL_SEGMENT + 40;
        return segno;
    }

    /** A segment's head as a sample reads it, `upTo` bytes from its start at most; null where it is not kept. */
    head(start: number, upTo: number): Buffer | null {
        const head = this.heads.get(start / WAL_SEGMENT);
        return head === undefined ? null : Buffer.from(head.subarray(0, Math.max(0, Math.min(head.length, upTo))));
    }

    /** The heads of the segments before one let go. */
    forget(before: number): void {
        for (const segno of [...this.heads.keys()]) if (segno < before) this.heads.delete(segno);
    }

    private put(at: number, bytes: Buffer): void {
        const head = this.heads.get(Math.floor(at / WAL_SEGMENT));
        if (head !== undefined && (at % WAL_SEGMENT) + bytes.length <= head.length) bytes.copy(head, at % WAL_SEGMENT);
    }

    private page(at: number, rest: number, closed: number[]): number {
        if (at % WAL_SEGMENT === 0) closed.push(at / WAL_SEGMENT - 1);
        this.header(at, rest);
        return at + (at % WAL_SEGMENT === 0 ? 40 : 24);
    }

    private header(at: number, rest: number): void {
        const segno = Math.floor(at / WAL_SEGMENT);
        if (at % WAL_SEGMENT === 0) this.heads.set(segno, Buffer.alloc(1 << 20));
        const head = this.heads.get(segno);
        const off = at % WAL_SEGMENT;
        if (head === undefined || off + 24 > head.length) return;
        head.writeUInt16LE(0xD116, off);
        head.writeUInt16LE((off === 0 ? 2 : 0) | (rest > 0 ? 1 : 0), off + 2);
        head.writeUInt32LE(1, off + 4);
        head.writeBigUInt64LE(BigInt(at), off + 8);
        head.writeUInt32LE(rest, off + 16);
        if (off === 0) {
            head.writeBigUInt64LE(BigInt(SERIES), 24);
            head.writeUInt32LE(WAL_SEGMENT, 32);
            head.writeUInt32LE(WAL_PAGE, 36);
        }
    }
}

/** mulberry32, a small seeded generator of full period: a lesson's choices the same at each run. */
function mulberry32(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let x = Math.imul(a ^ (a >>> 15), a | 1);
        x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
        return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
}

test('@lesson the measure on a place slow to take each segment: past 300 s and the status says so, never late, at most a sample early; a place that takes each at once, within', { timeout: 120_000 }, async () => {
    const root = mkdtempSync(join(tmpdir(), 'gb-copies-measure-'));
    const double = await s3Double({ bucket: 'copies', region: 'test-1', credentials: CREDENTIALS });
    const place = bucketPlace({ endpoint: double.endpoint, region: 'test-1', bucket: 'copies', pathStyle: true, credentials: CREDENTIALS, ca: double.ca }, 'gb/');
    const recipient = recipientOf(generateKeyPairSync(COPIES_KEY_TYPE).publicKey.export({ type: 'spki', format: 'pem' }) as string);
    writeFileSync(join(root, 'segment'), 'a segment of the log');
    double.holdPuts();
    try {
        const T0 = Date.UTC(2026, 11, 18, 12);
        // The server writes 3/8 of a segment each sample's 10 s, commits ending all through it, each sample after one, a segment closed each
        // 26.7 s; its archiver sends its closed segments one at a time through the place, each answered `takes` ms of the lesson's clock after
        // it is sent, each run a series of its own.
        const measured = async (series: string, takes: number, steps: number): Promise<Array<{ trueMs: number; told: CopiesStatus['unprotected'] }>> => {
            const sidecar = sidecarOf({ [STATE]: root }, new Date(T0));
            const written = SEGMENT * 3n / 8n;
            let archived = -1;
            let sending: { segno: number; since: number; done: Promise<unknown>; go: Promise<() => void> } | null = null;
            const seen: Array<{ trueMs: number; told: CopiesStatus['unprotected'] }> = [];
            for (let step = 0; step <= steps; step += 1) {
                const now = T0 + step * SAMPLE_MS;
                const position = BigInt(step) * written;
                for (;;) {
                    if (sending !== null && now - sending.since >= takes) {
                        (await sending.go)();
                        await sending.done;
                        archived = sending.segno;
                        sending = null;
                    }
                    if (sending !== null || BigInt(archived + 2) * SEGMENT > position) break;
                    const file = segmentFile(archived + 1);
                    sending = { segno: archived + 1, since: now, done: archiveLog(place, recipient, series, join(root, 'segment'), file), go: double.held() };
                }
                sidecar.measure.took(serverAt(now, position, archived < 0 ? null : segmentFile(archived)));
                const end = Number(BigInt(archived + 1) * SEGMENT);
                seen.push({ trueMs: Number(position) <= end ? 0 : now - (T0 + end / Number(written) * SAMPLE_MS), told: statusOf(sidecar, new Date(now)).unprotected });
            }
            if (sending !== null) {
                (await sending.go)();
                await sending.done;
            }
            return seen;
        };
        for (const [takes, seen] of [[50_000, await measured('7001', 50_000, 100)], [0, await measured('7002', 0, 100)]] as const) {
            for (const { trueMs, told } of seen) {
                assert.equal(told.state, 'measured');
                const ms = (told.seconds ?? -1) * 1000;
                assert.ok(trueMs <= ms && ms < trueMs + SAMPLE_MS + 1000, `${takes}: ${trueMs} ms of log not in the place told ${told.seconds} s`);
            }
            const most = Math.max(...seen.map((s) => s.told.seconds ?? 0));
            if (takes > 0) assert.ok(most > 300, `a place slow to take each segment: ${most} s`);
            else assert.ok(most <= 30, `a place that takes each at once: ${most} s`);
        }
        assert.ok(double.objects.size > 20, 'each segment through the place');
    } finally {
        place.close();
        await double.close();
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson the measure at a sample\'s edges: a position past the archived end by its page header on the archived side, a byte more not; unknown when stale or not read; a day kept at most', () => {
    const T = Date.UTC(2026, 11, 18, 12);
    const file = segmentFile(5);
    const end = archivedEndOf(file, SEGMENT) as bigint;
    assert.equal(end, 6n * SEGMENT);
    const told = (positions: readonly bigint[], knownFrom: number): Unprotected => {
        const measure = new Unprotected();
        positions.forEach((position, i) => measure.took(serverAt(T + i * SAMPLE_MS, position, i >= knownFrom ? file : null)));
        return measure;
    };
    // Three samples, the end known at the third: the second's log archived where it sits within the next segment's long page header.
    assert.deepEqual(told([end - 100n, end + 40n, end + 4096n], 2).at(T + 2 * SAMPLE_MS), { state: 'measured', since: new Date(T + SAMPLE_MS).toISOString(), seconds: 10, atLeast: false });
    assert.deepEqual(told([end - 100n, end + 41n, end + 4096n], 2).at(T + 2 * SAMPLE_MS), { state: 'measured', since: new Date(T).toISOString(), seconds: 20, atLeast: false });
    assert.equal(told([end - 100n, end + 41n, end + 4096n], 2).at(T + 2 * SAMPLE_MS + 1).seconds, 21, 'rounded up to the second');
    // None at or below the end: the oldest kept, a lower bound; every one: none.
    assert.deepEqual(told([end + 41n, end + 4096n], 0).at(T + SAMPLE_MS), { state: 'measured', since: new Date(T).toISOString(), seconds: 10, atLeast: true });
    assert.deepEqual(told([end - 100n, end + 40n], 1).at(T + SAMPLE_MS), { state: 'measured', since: null, seconds: 0, atLeast: false });
    // A lower bound starts at the closing of the oldest segment waiting where it closed before the oldest kept, to the millisecond.
    const waited = (closed: number | null) => told([end + 41n, end + 4096n], 0).at(T + SAMPLE_MS, closed).since;
    assert.deepEqual([waited(T - 1), waited(T), waited(T + 1), waited(null)], [new Date(T - 1).toISOString(), ...Array(3).fill(new Date(T).toISOString())]);
    // Stale past two samples' time, to the millisecond; not read: unknown until a reading comes back; none yet: unknown.
    const unknown = { state: 'unknown', since: null, seconds: null, atLeast: false };
    const fresh = told([end - 100n, end + 4096n], 0);
    assert.equal(fresh.at(T + 3 * SAMPLE_MS).state, 'measured');
    assert.deepEqual(fresh.at(T + 3 * SAMPLE_MS + 1), unknown);
    fresh.took(null);
    assert.deepEqual(fresh.at(T + SAMPLE_MS), unknown);
    fresh.took(serverAt(T + 2 * SAMPLE_MS, end + 8192n, null, { archiving: false }));
    assert.deepEqual([fresh.at(T + 2 * SAMPLE_MS).state, fresh.archives()], ['measured', false]);
    assert.deepEqual([new Unprotected().at(T), new Unprotected().archives()], [unknown, null]);
    // A timeline's history archived last: the end seen kept.
    const history = told([end - 100n], 0);
    history.took(serverAt(T + SAMPLE_MS, end + 20n, '00000002.history'));
    assert.deepEqual(history.at(T + SAMPLE_MS), { state: 'measured', since: null, seconds: 0, atLeast: false });
    // A server whose archive takes nothing for a day and a minute: a day at least, its samples kept for a day alone.
    const stuck = new Unprotected();
    const steps = (KEPT_MS + 60_000) / SAMPLE_MS;
    for (let i = 0; i <= steps; i += 1) stuck.took(serverAt(T + i * SAMPLE_MS, BigInt(i + 1) * 4096n, null));
    assert.deepEqual(stuck.at(T + steps * SAMPLE_MS), { state: 'measured', since: new Date(T + steps * SAMPLE_MS - KEPT_MS).toISOString(), seconds: KEPT_MS / 1000, atLeast: true });
    // A position as Postgres writes one; where a file of the log ends, by the segments' size; a history, a partial or a label ends none.
    assert.deepEqual([positionOf('0/14E8210'), positionOf('1/0'), positionOf('FFFFFFFF/FFFFFFFF')], [0x14E8210n, 1n << 32n, (1n << 64n) - 1n]);
    assert.throws(() => positionOf('TEST'), /no position of the log/);
    assert.deepEqual([archivedEndOf('000000010000000100000002', SEGMENT), archivedEndOf('000000010000000100000002', 1n << 30n)], [259n * SEGMENT, 7n << 30n]);
    for (const other of ['00000002.history', `${file}.partial`, `${file}.00000028.backup`, null]) assert.equal(archivedEndOf(other, SEGMENT), null, String(other));
});

test('@lesson a transaction\'s end told from two snapshots of the server: one in progress then and not now, or one at or past the first\'s xmax and below the second\'s not in progress now; none where all go on; XIDs gone back, one; a snapshot as Postgres writes one', () => {
    assert.deepEqual(snapshotOf('1230:1230:'), { xmin: 1230n, xmax: 1230n, running: [] });
    assert.deepEqual(snapshotOf('4294967296:4294967302:4294967296,4294967300'), { xmin: 1n << 32n, xmax: (1n << 32n) + 6n, running: [1n << 32n, (1n << 32n) + 4n] });
    for (const text of ['', '1230:1230', '1230:1230:,', '1230:1230:1,', 'a:b:', '-1:2:', '1230:1230: 1']) assert.throws(() => snapshotOf(text), /no snapshot/, text);
    // In turn: all go on; 100 ended; 102 ended, xmin kept; 106 ended past the first's xmax, 105 going on; 105 and 106 both assigned since and
    // in progress, as a snapshot would name them; XIDs gone back.
    const told = (before: string, after: string): boolean => ended(snapshotOf(before), snapshotOf(after));
    assert.deepEqual([told('100:105:100,102', '100:105:100,102'), told('100:105:100,102', '102:105:102'), told('100:105:100,102', '100:105:100'),
        told('100:105:100', '100:107:100,105'), told('100:105:', '100:107:105,106'), told('100:105:', '90:95:')], [false, true, true, true, false, true]);
});

test('@lesson commits alone start a measure: log no transaction ended in measures none however much of it the server writes; a sample after a commit starts one from the sample before, up to a sample early, never late, a segment waiting no earlier', () => {
    const T0 = Date.UTC(2026, 11, 19, 3);
    const end = archivedEndOf(segmentFile(0x10), SEGMENT) as bigint;
    const none = { state: 'measured', since: null, seconds: 0, atLeast: false };
    const measure = new Unprotected();
    // Its archive at segment 0x10, its first sample at the next one's page header; then 40 samples, 256 KiB more each -- a vacuum, a
    // checkpoint, pages written for hint bits --, transaction 6990 in progress throughout, none ended.
    const sample = (s: number, snapshot: string, position = end + 40n + BigInt(s) * 262_144n, archived = 0x10): void =>
        measure.took(serverAt(T0 + s * SAMPLE_MS, position, segmentFile(archived), { snapshot: snapshotOf(snapshot) }));
    for (let s = 0; s <= 40; s += 1) sample(s, '6990:7000:6990');
    assert.deepEqual(measure.at(T0 + 40 * SAMPLE_MS), none);
    // Transaction 6990 commits within the next 10 s: the measure from the sample before, whatever segment waits; more log, the same start.
    sample(41, '7000:7000:');
    const since = new Date(T0 + 40 * SAMPLE_MS).toISOString();
    assert.deepEqual([measure.at(T0 + 41 * SAMPLE_MS), measure.at(T0 + 41 * SAMPLE_MS, T0).since], [{ state: 'measured', since, seconds: 10, atLeast: false }, since]);
    sample(42, '7000:7000:');
    assert.deepEqual(measure.at(T0 + 42 * SAMPLE_MS), { state: 'measured', since, seconds: 20, atLeast: false });
    // The place takes the segment its log is in: none.
    sample(43, '7000:7000:', end + SEGMENT + 40n, 0x11);
    assert.deepEqual(measure.at(T0 + 43 * SAMPLE_MS), none);
});

test('@lesson a segment\'s head read as ending no transaction: records of other managers, whole, page after page, up to the position; a commit\'s or an abort\'s among them, a page not the segment\'s own, a head opening with a record\'s rest, a record cut short or a position within one, ending one', () => {
    const at = 0x15 * WAL_SEGMENT;
    const told = (records: ReadonlyArray<readonly [number, number]>, change: (head: Buffer) => void = () => undefined, upTo?: number): boolean => {
        const wal = new WalDouble(0x15);
        for (const [length, rmid] of records) wal.write(length, rmid, 0);
        const head = wal.head(at, 1 << 20) as Buffer;
        change(head);
        return endsNoTransaction(head, BigInt(at), upTo ?? wal.insert - at, SEGMENT);
    };
    // A standby snapshot and a checkpoint (managers 8 and 0); then pages written whole for hints (0) and heap records (10), across pages;
    // one after a record ending at a page's end.
    assert.equal(told([[56, 8], [120, 0]]), true);
    assert.equal(told([[56, 8], [8_218, 0], [180, 10], [20_000, 10], [8_130, 0], [24, 8]]), true);
    assert.equal(told([[8_152, 10], [56, 8]]), true);
    // A page of no size; a commit's or an abort's record among them (manager 1).
    assert.equal(told([[56, 8], [120, 0]], (h) => h.writeUInt32LE(0, 36)), false);
    assert.equal(told([[56, 8], [120, 1], [120, 0]]), false);
    // Not the segment's own: the first page's address another's, as a recycled file's, or a later page's; no long header; another size.
    for (const change of [(h: Buffer) => h.writeBigUInt64LE(0n, 8), (h: Buffer) => h.writeBigUInt64LE(0n, WAL_PAGE + 8), (h: Buffer) => h.writeUInt16LE(0, 2),
        (h: Buffer) => h.writeUInt32LE(1 << 20, 32), (h: Buffer) => h.writeUInt32LE(3000, 36)]) assert.equal(told([[56, 8], [20_000, 10]], change), false, String(change));
    // Opening with a record's rest; a later page's rest of a record not the record's; a record shorter than a header, the next one after it.
    assert.deepEqual([told([[56, 8]], (h) => h.writeUInt16LE(3, 2)), told([[56, 8]], (h) => { h.writeUInt16LE(3, 2); h.writeUInt32LE(16, 16); })], [false, false]);
    assert.equal(told([[56, 8], [20_000, 10]], (h) => h.writeUInt32LE(1, WAL_PAGE + 16)), false);
    assert.equal(told([[16, 8], [40, 8]]), false);
    // A position within a record, past what was read; just past the long header, nothing to read.
    assert.deepEqual([told([[56, 8], [120, 0]], undefined, 104), told([[56, 8]], undefined, (1 << 20) + 8), told([], undefined, 40)], [false, false, true]);
});

test('@lesson a record\'s header split across a page as Postgres splits it, 8 or 16 bytes left on its page: its length there, its manager past the next page\'s header, the next page\'s rest what is left of it; another manager\'s read and the walk on past it; a commit\'s ending one, never before its start, as where its header has 24 left; a head cut through it, one, never a throw', () => {
    const at = 0x15 * WAL_SEGMENT;
    const laid = (records: ReadonlyArray<readonly [number, number]>): WalDouble => {
        const wal = new WalDouble(0x15);
        for (const [length, rmid] of records) wal.write(length, rmid, 0);
        return wal;
    };
    const told = (records: ReadonlyArray<readonly [number, number]>, change: (head: Buffer) => void = () => undefined, upTo?: number): boolean => {
        const wal = laid(records);
        const head = wal.head(at, 1 << 20) as Buffer;
        change(head);
        return endsNoTransaction(head, BigInt(at), upTo ?? wal.insert - at, SEGMENT);
    };
    // A standby snapshot (manager 8) or a commit (1) with 8 and 16 bytes left on the first page, after a heap record (10), and on the third,
    // after a snapshot and a record over two pages (0): the snapshot read, the walk on past it across pages; the commit ends one, the log up
    // to it none.
    for (const [before, left] of [[[[8_144, 10]], 8], [[[8_136, 10]], 16], [[[56, 8], [24_424, 0]], 8], [[[56, 8], [24_416, 0]], 16]] as const) {
        const wal = laid([...before, [56, 8]]);
        const start = (wal.split[0] ?? at) - at;
        assert.deepEqual([wal.split.length, WAL_PAGE - (start % WAL_PAGE)], [1, left], 'its header split');
        assert.deepEqual([told([...before, [56, 8]]), told([...before, [56, 8], [20_000, 10], [120, 0]]), told([...before, [56, 1]]), told([...before, [56, 1]], undefined, start)],
            [true, true, false, true], String(start));
    }
    // 24 bytes left: the header whole on its page, the record going on past the next page's header; a commit's ends one there too.
    assert.deepEqual([told([[8_128, 10], [56, 8]]), told([[8_128, 10], [56, 1]]), laid([[8_128, 10], [56, 1]]).split], [true, false, []]);
    // The next page's rest not what is left of the split record: its whole length; none, as if the record ended on its page.
    assert.deepEqual([told([[8_136, 10], [56, 8]], (h) => h.writeUInt32LE(56, WAL_PAGE + 16)),
        told([[8_136, 10], [56, 8]], (h) => { h.writeUInt16LE(0, WAL_PAGE + 2); h.writeUInt32LE(0, WAL_PAGE + 16); })], [false, false]);
    // The head cut at each byte through the split record, the position at the cut: one, never a throw.
    const wal = laid([[8_136, 10], [56, 8]]);
    const head = wal.head(at, 1 << 20) as Buffer;
    const start = (wal.split[0] as number) - at;
    const cuts = Array.from({ length: wal.insert - at - start - 1 }, (_, i) => start + 1 + i);
    assert.deepEqual([cuts.length, cuts.filter((cut) => endsNoTransaction(head.subarray(0, cut), BigInt(at), cut, SEGMENT))], [79, []]);
});

test('@lesson the head of the segment past the newest archived, of the server\'s timeline, read in its data folder up to the position it flushed, a mebibyte at most; none where the folder, the file or an end is not there, or nothing is flushed past it', () => {
    const root = mkdtempSync(join(tmpdir(), 'gb-copies-opening-'));
    try {
        mkdirSync(join(root, 'pg_wal'));
        const head = Buffer.from(Array.from({ length: (1 << 20) + 4096 }, (_, i) => (i * 7) % 251));
        writeFileSync(join(root, 'pg_wal', segmentFile(0x15)), head);
        const start = 0x15n * SEGMENT;
        const read = (files: ReadonlyArray<string | null>, flushed: bigint, timeline: string, pgdata: string | undefined): Buffer | null | undefined => {
            const opening = openingOf(pgdata, timeline, files, flushed, SEGMENT);
            return opening === null ? null : opening.start === start ? opening.bytes : undefined;
        };
        assert.deepEqual(read([segmentFile(0x13), segmentFile(0x14)], start + 5000n, '00000001', root), head.subarray(0, 5000));
        assert.deepEqual(read([`${segmentFile(0x14)}.00000028.backup`, segmentFile(0x14)], start + 2n * 1_048_576n, '00000001', root), head.subarray(0, 1 << 20));
        for (const [files, flushed, timeline, pgdata] of [[[segmentFile(0x14)], start, '00000001', root], [[segmentFile(0x14)], start + 5000n, '00000002', root],
            [[segmentFile(0x15)], start + SEGMENT + 5000n, '00000001', root], [[segmentFile(0x14)], start + 5000n, '00000001', undefined],
            [[segmentFile(0x14)], start + 5000n, '00000001', ''], [[null, '00000002.history'], start + 5000n, '00000001', root]] as const) {
            assert.equal(read(files, flushed, timeline, pgdata), null, JSON.stringify([files, String(flushed), timeline, pgdata]));
        }
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson a commit\'s start past a switch, the next segment opening with a standby snapshot and a checkpoint: in the place with the segment before, by the next one\'s head; kept where that head ends a transaction, is not read that far, or is another segment\'s', () => {
    const T0 = Date.UTC(2026, 11, 19, 3);
    // Segment 0x14 holds a commit after the first sample; then its switch, and 0x15 opens with a standby snapshot and a checkpoint before
    // the second sample, which follows the commit; 0x14 archived by then.
    const heads = [8, 1].map((manager) => {
        const wal = new WalDouble(0x15);
        wal.write(56, 8, 0);
        wal.write(120, manager, manager === 1 ? 1234 : 0);
        return wal;
    });
    const [snapshots, withCommit] = heads as [WalDouble, WalDouble];
    const at = 0x15 * WAL_SEGMENT;
    const told = (opening: Opening | null): CopiesStatus['unprotected'] => {
        const measure = new Unprotected();
        measure.took(serverAt(T0, 0x14n * SEGMENT + 4096n, segmentFile(0x13)));
        measure.took(serverAt(T0 + SAMPLE_MS, BigInt(snapshots.insert), segmentFile(0x14), { opening }));
        return measure.at(T0 + SAMPLE_MS);
    };
    const head = snapshots.head(at, 1 << 20) as Buffer;
    assert.deepEqual(told({ start: BigInt(at), bytes: head }), { state: 'measured', since: null, seconds: 0, atLeast: false });
    const kept = { state: 'measured', since: new Date(T0).toISOString(), seconds: 10, atLeast: false };
    assert.deepEqual([told(null), told({ start: BigInt(at), bytes: withCommit.head(at, 1 << 20) as Buffer }), told({ start: BigInt(at), bytes: head.subarray(0, snapshots.insert - at - 8) }),
        told({ start: BigInt(at) + SEGMENT, bytes: head })], [kept, kept, kept, kept]);
});

test('@lesson the measure against a log written as a server writes it -- standby snapshots and checkpoints between commits, segments opening with one, loads writing rows across a switch, record headers split across pages, a place down eight minutes, a whole copy --: never late, at most a sample and a second early; idle after the copy, none', () => {
    // A server of archive_timeout 240 s, checkpoint_timeout 300 s spread over 270 s, its background writer's standby snapshot each 15 s where
    // important log came since its last, its log flushed each 200 ms and at each commit; its archiver 100 ms a segment, the place down from
    // the 40th minute to the 48th; transactions 5 to 40 s apart, one in eight holding its row 30 to 90 s, one in ten aborted; batches each 10
    // to 20 minutes, 2 to 5 minutes long, a row of 60 to 200 bytes each 1 to 5 ms, a commit each 4 to 8 s; a whole copy at the 110th minute,
    // idle after it. The true age, the oldest transaction's end, commit or abort, whose record the place lacks.
    const random = mulberry32(20261219);
    const rows = mulberry32(20261220);
    const T0 = Date.UTC(2026, 11, 19, 3);
    const MINUTE = 60_000;
    const plan: Array<{ begin: number; finish: number; abort: boolean; load: boolean }> = [];
    for (let at = 20_000; at < 110 * MINUTE; at += 5_000 + Math.floor(random() * 35_000)) {
        plan.push({ begin: at, finish: at + (random() < 1 / 8 ? 30_000 + Math.floor(random() * 60_000) : Math.floor(random() * 3_000)), abort: random() < 0.1, load: false });
    }
    for (let at = MINUTE + Math.floor(rows() * 9 * MINUTE); at < 100 * MINUTE; at += 10 * MINUTE + Math.floor(rows() * 10 * MINUTE)) {
        for (let begin = at, until = at + 120_000 + Math.floor(rows() * 180_000); begin < until; begin = (plan.at(-1) as { finish: number }).finish + 1) {
            plan.push({ begin, finish: begin + 4_000 + Math.floor(rows() * 4_000), abort: false, load: true });
        }
    }
    plan.sort((a, b) => a.begin - b.begin);
    const wal = new WalDouble(0x10);
    const measure = new Unprotected();
    const xacts: Array<{ xid: number; begin: number; end: number | null; recordEnd: number | null }> = [];
    const finishing = plan.map((x, i) => ({ ...x, i })).sort((a, b) => a.finish - b.finish || a.i - b.i);
    let begun = 0;
    let finished = 0;
    let flushed = wal.insert;
    let lastImportant = -1;
    let lastSnapshot = { at: -Infinity, end: Infinity };
    let lastSwitch = { at: 0, start: 0x10 * WAL_SEGMENT };
    let checkpoint = { next: 300_000, doneAt: null as number | null, redo: 0, record: -1 };
    const queue: Array<{ name: string; segno: number | null; closedAt: number }> = [];
    let archiving: { until: number } | null = null;
    let last: string | null = segmentFile(0x0F);
    const done = new Set<number>([0x0F]);
    let archivedEnd = 0x10 * WAL_SEGMENT;
    let label: string | null = null;
    const loads: Array<{ xid: number; next: number; finish: number }> = [];
    const commits: number[] = [];
    const shapes = { opening: 0, checkpoints: 0, straddles: 0, splitPast: 0, past300: 0, idle: 0, idleNone: 0 };
    const written = (at: number, length: number, rmid: number, xid: number, important: boolean): { start: number; end: number } => {
        const record = wal.write(length, rmid, xid);
        if (record.start % WAL_SEGMENT === 40 && (rmid === 8 || rmid === 0)) shapes.opening += 1;
        if (important) lastImportant = record.start;
        for (const segno of record.closed) closed(at, segno);
        return record;
    };
    const closed = (at: number, segno: number): void => {
        queue.push({ name: segmentFile(segno), segno, closedAt: at });
        lastSwitch = { at, start: (segno + 1) * WAL_SEGMENT };
        flushed = Math.max(flushed, (segno + 1) * WAL_SEGMENT);
    };
    const switched = (at: number, important: boolean): number => {
        const start = wal.insert;
        const segno = wal.switched();
        if (important) lastImportant = start;
        closed(at, segno);
        return segno;
    };
    const standby = (at: number): number => written(at, 50 + 4 * xacts.filter((x) => x.end === null || x.end > at).length, 8, 0, false).end;
    const checkpointed = (at: number): void => {
        standby(at);
        checkpoint.record = written(at, 114, 0, 0, true).start;
        if (xacts.length > 0 && at < 110 * MINUTE) shapes.checkpoints += 1;
        for (const segno of [...done]) if (segno < Math.floor(checkpoint.redo / WAL_SEGMENT)) done.delete(segno);
    };
    let previous = -Infinity;
    for (let t = 0; t <= 125 * MINUTE; t += 1) {
        while (begun < plan.length && (plan[begun] as { begin: number }).begin === t) {
            const { finish, load } = plan[begun] as { finish: number; load: boolean };
            xacts.push({ xid: 1000 + begun, begin: t, end: null, recordEnd: null });
            written(t, 100 + Math.floor(random() * 200), 10, 1000 + begun, true);
            if (load) loads.push({ xid: 1000 + begun, next: t + 1 + Math.floor(rows() * 5), finish });
            begun += 1;
        }
        for (const load of loads) {
            if (load.next !== t || t >= load.finish) continue;
            written(t, 60 + Math.floor(rows() * 141), 10, load.xid, true);
            load.next = t + 1 + Math.floor(rows() * 5);
        }
        while (finished < finishing.length && (finishing[finished] as { finish: number }).finish === t) {
            const x = finishing[finished] as { i: number; abort: boolean };
            const xact = xacts[x.i] as { xid: number; end: number | null; recordEnd: number | null };
            const record = written(t, x.abort ? 40 : 48 + 8 * Math.floor(random() * 6), 1, xact.xid, true);
            commits.push(record.start);
            xact.recordEnd = record.end;
            xact.end = t + 2;
            const held = loads.findIndex((load) => load.xid === xact.xid);
            if (held >= 0) loads.splice(held, 1);
            flushed = Math.max(flushed, wal.insert);
            finished += 1;
        }
        if (t % 200 === 0) flushed = wal.insert;
        if (t % 1000 === 500 && t >= lastSnapshot.at + 15_000 && lastSnapshot.end <= lastImportant) lastSnapshot = { at: t, end: standby(t) };
        if (t - lastSwitch.at >= 240_000) {
            if (lastImportant >= lastSwitch.start) switched(t, false);
            lastSwitch = { ...lastSwitch, at: t };
        }
        if (t === checkpoint.next) {
            checkpoint.next = t + 300_000;
            if (lastImportant !== checkpoint.record) checkpoint = { ...checkpoint, doneAt: t + 270_000, redo: wal.insert };
        }
        if (t === checkpoint.doneAt) {
            checkpoint.doneAt = null;
            checkpointed(t);
        }
        if (t === 110 * MINUTE) {
            switched(t, true);
            checkpoint = { ...checkpoint, next: t + 300_000, doneAt: null, redo: wal.insert };
            label = `${segmentFile(Math.floor(wal.insert / WAL_SEGMENT))}.${(wal.insert % WAL_SEGMENT).toString(16).toUpperCase().padStart(8, '0')}.backup`;
            checkpointed(t);
        }
        if (t === 110 * MINUTE + 40_000) {
            written(t, 32, 0, 0, true);
            switched(t, true);
            queue.push({ name: label as string, segno: null, closedAt: t });
        }
        const down = t >= 40 * MINUTE && t < 48 * MINUTE + 37_000;
        if (archiving !== null && archiving.until === t && !down) {
            const file = queue.shift() as { name: string; segno: number | null };
            last = file.name;
            if (file.segno !== null) {
                done.add(file.segno);
                archivedEnd = (file.segno + 1) * WAL_SEGMENT;
                wal.forget(file.segno);
            }
            archiving = null;
        }
        if (archiving === null && queue.length > 0 && !down) archiving = { until: t + ((queue[0] as { segno: number | null }).segno === null ? 70 : 100) };
        if (archiving !== null && down) archiving = null;
        if (t % SAMPLE_MS !== 3300) continue;
        // The sample: the snapshot, then the position, the archive as the server and its marks say it, the head past the end they give.
        const ended = xacts.filter((x) => x.end !== null && x.end <= t);
        const xmax = BigInt(Math.max(999, ...ended.map((x) => x.xid)) + 1);
        const running = xacts.filter((x) => (x.end === null || x.end > t) && BigInt(x.xid) < xmax).map((x) => BigInt(x.xid));
        const newestDone = done.size === 0 ? null : segmentFile(Math.max(...done));
        const ends = [last, newestDone].map((f) => archivedEndOf(f, SEGMENT)).filter((e): e is bigint => e !== null);
        const start = ends.length === 0 ? null : Number(ends.reduce((a, b) => (a > b ? a : b)));
        const bytes = start === null || flushed <= start ? null : wal.head(start, flushed - start);
        measure.took(serverAt(T0 + t, BigInt(wal.insert), last, { snapshot: { xmin: running[0] ?? xmax, xmax, running }, done: newestDone,
            opening: bytes === null ? null : { start: BigInt(start as number), bytes } }));
        const waiting = queue.length === 0 ? null : T0 + (queue[0] as { closedAt: number }).closedAt;
        const told = measure.at(T0 + t, waiting);
        const pending = ended.filter((x) => (x.recordEnd as number) > archivedEnd);
        const trueMs = pending.length === 0 ? 0 : t - Math.min(...pending.map((x) => x.end as number));
        const toldMs = (told.seconds ?? -1) * 1000;
        assert.ok(told.state === 'measured' && !told.atLeast && trueMs <= toldMs && toldMs < trueMs + SAMPLE_MS + 1000,
            `at ${t} ms: ${trueMs} ms of a transaction's end the place lacks told ${JSON.stringify(told)}`);
        for (const x of ended) {
            if ((x.end as number) > previous && Math.floor((x.recordEnd as number) / WAL_SEGMENT) < Math.floor(wal.insert / WAL_SEGMENT) && wal.insert % WAL_SEGMENT > 40) {
                // A commit's sample past its switch; a header split in the next segment before its position, no transaction's record before it.
                shapes.straddles += 1;
                const opened = Math.floor(wal.insert / WAL_SEGMENT) * WAL_SEGMENT;
                const until = Math.min(wal.insert, commits.find((c) => c > opened) ?? Infinity);
                if (wal.split.some((s) => s > opened && s < until)) shapes.splitPast += 1;
            }
        }
        if (toldMs > 300_000) shapes.past300 += 1;
        if (t > 110 * MINUTE + 41_000) {
            shapes.idle += 1;
            shapes.idleNone += told.since === null ? 1 : 0;
        }
        previous = t;
    }
    // Each shape the measure meets, met, headers split with 8 and 16 bytes left among them; the alert where the place is down; none once the
    // copy is in the place, the server idle.
    const split = [8, 16].map((left) => wal.split.filter((s) => WAL_PAGE - (s % WAL_PAGE) === left).length);
    assert.ok(shapes.opening > 0 && shapes.checkpoints > 0 && shapes.straddles > 0 && shapes.splitPast > 0 && shapes.past300 > 0 && split.every((n) => n > 0),
        JSON.stringify({ ...shapes, split }));
    assert.ok(shapes.idle > 80 && shapes.idleNone === shapes.idle, JSON.stringify(shapes));
});

test('@lesson the archived end read too from the newest segment the server marks done, of its own timeline: idle after a whole copy whose label it archived last, none, the sidecar on through the copy or started after it; another timeline\'s segment ends none of its log', () => {
    const T0 = Date.UTC(2026, 11, 19, 3);
    const none = { state: 'measured', since: null, seconds: 0, atLeast: false };
    // The server commits in segment 0x14, 0x13 its last archived; a whole copy starts at 0x14's byte 0x28 and ends with its switch: the
    // segment archived, then the copy's label, the last file archived; the server idle since, at the next segment's page header.
    const label = `${segmentFile(0x14)}.00000028.backup`;
    const idle = (archivedEndOf(segmentFile(0x14), SEGMENT) as bigint) + 40n;
    const on = new Unprotected();
    for (let s = 0; s < 6; s += 1) on.took(serverAt(T0 + s * SAMPLE_MS, 0x14n * SEGMENT + BigInt(s + 1) * 65_536n, segmentFile(0x13)));
    const after = new Unprotected();
    for (let s = 6; s <= 46; s += 1) {
        const sample = serverAt(T0 + s * SAMPLE_MS, idle, label, { done: segmentFile(0x14), snapshot: endedBy(T0 + 5 * SAMPLE_MS) });
        on.took(sample);
        after.took(sample);
    }
    assert.deepEqual([on.at(T0 + 46 * SAMPLE_MS), after.at(T0 + 46 * SAMPLE_MS)], [none, none]);
    // Promoted to timeline 2 within segment 0x15, the segments of timeline 1 it restored marked done, 0x16 among them, or one of them its
    // last file: none ends its log; its own segment 0x15 done, the log in it archived.
    const second = (segno: number): string => `00000002${segmentFile(segno).slice(8)}`;
    const promoted = new Unprotected();
    const position = 0x15n * SEGMENT + 0x10_0000n;
    promoted.took(serverAt(T0, position, '00000002.history', { timeline: '00000002', done: segmentFile(0x16) }));
    promoted.took(serverAt(T0 + SAMPLE_MS, position, segmentFile(0x16), { timeline: '00000002' }));
    assert.deepEqual(promoted.at(T0 + SAMPLE_MS), { state: 'measured', since: new Date(T0).toISOString(), seconds: 10, atLeast: true });
    promoted.took(serverAt(T0 + 2 * SAMPLE_MS, position, '00000002.history', { timeline: '00000002', done: second(0x15) }));
    assert.deepEqual(promoted.at(T0 + 2 * SAMPLE_MS), none);
});

test('@lesson the newest segment the server marks done, by its marks\' names alone: a label\'s, a history\'s, a partial\'s or a waiting segment\'s mark none; no folder, an empty one, or none named, none, never the folder it runs in', () => {
    const root = mkdtempSync(join(tmpdir(), 'gb-copies-done-'));
    try {
        const marks = join(root, 'pg_wal', 'archive_status');
        mkdirSync(marks, { recursive: true });
        assert.equal(doneOf(root), null, 'no mark');
        for (const name of [`${segmentFile(0x13)}.done`, `${segmentFile(0x14)}.done`, `${segmentFile(0x14)}.00000028.backup.done`, '00000002.history.done',
            `${segmentFile(0x15)}.ready`, `${segmentFile(0x16)}.partial.done`, `${segmentFile(0x1A).toLowerCase()}.done`, `${segmentFile(0x1B)}.done.TEST`]) {
            writeFileSync(join(marks, name), '');
        }
        assert.equal(doneOf(root), segmentFile(0x14));
        assert.deepEqual([doneOf(undefined), doneOf(join(root, 'none'))], [null, null]);
        // Named empty, run in a data folder whose marks a reading of an empty path would find.
        const script = `import { doneOf } from ${JSON.stringify(pathToFileURL(join(import.meta.dirname, 'unprotected.ts')).href)};\nconsole.log(String(doneOf('')));`;
        const ran = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: root, encoding: 'utf8', timeout: 60_000 });
        assert.deepEqual([ran.status, ran.stdout.trim()], [0, 'null'], ran.stderr);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson a new pod\'s sidecar on an archive thirty segments behind: at its first sample the age of the oldest segment waiting, a lower bound, until a sample\'s log is in the place', () => {
    const root = mkdtempSync(join(tmpdir(), 'gb-copies-behind-'));
    try {
        const ready = join(root, 'pgdata', 'pg_wal', 'archive_status');
        mkdirSync(ready, { recursive: true });
        const T0 = Date.UTC(2026, 11, 19, 3);
        // Segment 0x10 the last archived; the thirty after it, two minutes each, the first opened an hour before the sidecar's start, waiting.
        const closedAt = (i: number): number => T0 - 3_600_000 + i * 120_000;
        const mark = (i: number, kind: string): string => join(ready, `${segmentFile(0x10 + i)}.${kind}`);
        for (let i = 1; i <= 30; i += 1) {
            writeFileSync(mark(i, 'ready'), '');
            utimesSync(mark(i, 'ready'), closedAt(i) / 1000, closedAt(i) / 1000);
        }
        const sidecar = sidecarOf({ [STATE]: root, PGDATA: join(root, 'pgdata') }, new Date(T0));
        const open = archivedEndOf(segmentFile(0x10 + 30), SEGMENT) as bigint;
        const sample = (s: number, position: bigint, archived: number): void =>
            sidecar.measure.took(serverAt(T0 + s * SAMPLE_MS, position, segmentFile(0x10 + archived)));
        const told = (ms: number): CopiesStatus['unprotected'] => statusOf(sidecar, new Date(T0 + ms)).unprotected;
        // Its first sample, in the segment open since the thirtieth closed: the first waiting's closing, 3481 s, two minutes short of the truth.
        sample(0, open + 4096n, 0);
        assert.deepEqual(told(1000), { state: 'measured', since: new Date(closedAt(1)).toISOString(), seconds: 3481, atLeast: true });
        // 300 s on, the place still taking nothing: the same start.
        for (let s = 1; s <= 30; s += 1) sample(s, open + BigInt(s + 1) * 4096n, 0);
        assert.deepEqual(told(300_000), { state: 'measured', since: new Date(closedAt(1)).toISOString(), seconds: 3780, atLeast: true });
        // The place takes twenty: the start follows the oldest still waiting.
        for (let i = 1; i <= 20; i += 1) renameSync(mark(i, 'ready'), mark(i, 'done'));
        sample(31, open + 32n * 4096n, 20);
        assert.deepEqual(told(310_000), { state: 'measured', since: new Date(closedAt(21)).toISOString(), seconds: 1390, atLeast: true });
        // Then the rest and the segment the samples sit in: their newest the start, its log in the place, no bound said.
        for (let i = 21; i <= 30; i += 1) renameSync(mark(i, 'ready'), mark(i, 'done'));
        sample(32, open + SEGMENT + 4096n, 31);
        assert.deepEqual(told(320_000), { state: 'measured', since: new Date(T0 + 310_000).toISOString(), seconds: 10, atLeast: false });
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson a restart of the sidecar\'s container measures on from the anchor its state folder kept while the place lacks its log, as one that never restarted; where the place holds it, at the restart or before a sample since, or no end is read, as a new pod, never early', () => {
    const root = mkdtempSync(join(tmpdir(), 'gb-copies-restart-'));
    try {
        const T0 = Date.UTC(2026, 11, 19, 3);
        const end = archivedEndOf(segmentFile(0x10), SEGMENT) as bigint;
        const folder = (name: string): string => mkdtempSync(join(root, `${name}-`));
        const log = (ms: number, position: bigint, archived: string): ServerLog => serverAt(T0 + ms, position, archived);
        const told = (sidecar: ReturnType<typeof sidecarOf>, ms: number): CopiesStatus['unprotected'] => statusOf(sidecar, new Date(T0 + ms)).unprotected;
        // Two sidecars read one server, 4 KiB written a sample, its place holding segment 0x10 and taking no more; the one's container restarts
        // at the tenth sample and reads the server again at the twelfth, the samples between lost: as the other from then on.
        const on = sidecarOf({ [STATE]: folder('on') }, new Date(T0));
        const state = folder('restarted');
        let restarted = sidecarOf({ [STATE]: state }, new Date(T0));
        for (let s = 0; s <= 40; s += 1) {
            const sample = log(s * SAMPLE_MS, end + BigInt(s + 1) * 4096n, segmentFile(0x10));
            on.measure.took(sample);
            if (s === 10) restarted = sidecarOf({ [STATE]: state }, new Date(sample.at));
            if (s === 10 || s === 11) continue;
            restarted.measure.took(sample);
            if (s >= 12) assert.deepEqual(told(restarted, s * SAMPLE_MS), told(on, s * SAMPLE_MS), `sample ${s}`);
        }
        assert.deepEqual(told(on, 400_000), { state: 'measured', since: new Date(T0).toISOString(), seconds: 400, atLeast: true });
        // Its anchor's log in the place, the sidecar back an hour on, the place having taken on meanwhile, or no end read, a backup's label
        // the last file archived and no segment marked done: its first sample the start, a lower bound, never the anchor.
        for (const archived of [segmentFile(0x20), `${segmentFile(0x20)}.00000028.backup`]) {
            const back = folder('back');
            sidecarOf({ [STATE]: back }, new Date(T0)).measure.took(log(0, end + 4096n, segmentFile(0x10)));
            assert.equal(JSON.parse(readFileSync(join(back, 'measure.json'), 'utf8')).position, String(end + 4096n), 'an anchor kept');
            const later = sidecarOf({ [STATE]: back }, new Date(T0 + 3_600_000));
            later.measure.took(log(3_600_000, (archivedEndOf(segmentFile(0x20), SEGMENT) as bigint) + 4096n, archived));
            assert.deepEqual(told(later, 3_600_000), { state: 'measured', since: new Date(T0 + 3_600_000).toISOString(), seconds: 0, atLeast: true }, archived);
        }
        // Its anchor's log not in the place, then taken before any sample's since: the samples between lost, the first since the start, a
        // lower bound, until one of theirs is in the place.
        const taken = folder('taken');
        sidecarOf({ [STATE]: taken }, new Date(T0)).measure.took(log(0, end + 4096n, segmentFile(0x10)));
        const again = sidecarOf({ [STATE]: taken }, new Date(T0 + 120_000));
        again.measure.took(log(120_000, end + SEGMENT + 4096n, segmentFile(0x10)));
        assert.deepEqual(told(again, 120_000), { state: 'measured', since: new Date(T0).toISOString(), seconds: 120, atLeast: true }, 'read back');
        again.measure.took(log(130_000, end + SEGMENT + 8192n, segmentFile(0x11)));
        assert.deepEqual(told(again, 130_000), { state: 'measured', since: new Date(T0 + 120_000).toISOString(), seconds: 10, atLeast: true }, 'its log taken');
        again.measure.took(log(140_000, end + 2n * SEGMENT + 4096n, segmentFile(0x12)));
        assert.deepEqual(told(again, 140_000), { state: 'measured', since: new Date(T0 + 130_000).toISOString(), seconds: 10, atLeast: false }, 'a sample since in the place');
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson the measure\'s anchor kept whole in the state folder, written as it changes alone, with whether it is a lower bound; a torn or foreign one, or one whose log the place holds, read as none, the measure a new pod\'s', () => {
    const root = mkdtempSync(join(tmpdir(), 'gb-copies-anchor-'));
    try {
        const T0 = Date.UTC(2026, 11, 19, 3);
        const end = archivedEndOf(segmentFile(0x10), SEGMENT) as bigint;
        const log = (s: number, position: bigint, archived = 0x10): ServerLog => serverAt(T0 + s * SAMPLE_MS, position, segmentFile(archived));
        const kept = join(root, 'measure.json');
        // Written beside its name, then moved to it: a file the name was a hard link to keeps its bytes; the anchor's user's alone. The first
        // sample's start, a lower bound, its log not in the place.
        writeFileSync(join(root, 'witness'), 'TEST the witness');
        linkSync(join(root, 'witness'), kept);
        const sidecar = sidecarOf({ [STATE]: root }, new Date(T0));
        sidecar.measure.took(log(0, end + 4096n));
        assert.equal(readFileSync(join(root, 'witness'), 'utf8'), 'TEST the witness');
        assert.deepEqual(JSON.parse(readFileSync(kept, 'utf8')), { at: new Date(T0).toISOString(), position: String(end + 4096n), atLeast: true });
        assert.deepEqual([statSync(kept).mode & 0o777, readdirSync(root).sort()], [0o600, ['measure.json', 'witness']], 'nothing left beside it');
        // A commit's start after it leaves the anchor and its file; the place taking the log of both moves them to the next commit's start.
        const ino = statSync(kept).ino;
        sidecar.measure.took(log(1, end + 8192n));
        assert.equal(statSync(kept).ino, ino, 'the anchor as it was');
        sidecar.measure.took(log(2, end + SEGMENT + 4096n, 0x11));
        assert.deepEqual([statSync(kept).ino !== ino, JSON.parse(readFileSync(kept, 'utf8'))],
            [true, { at: new Date(T0 + SAMPLE_MS).toISOString(), position: String(end + SEGMENT + 4096n), atLeast: false }]);
        // Torn, of another form, another server's -- taken at or after the first sample since, or of log past it --, or of log the place holds
        // by the end that sample reads, to the page header: a new pod's measure, its first sample kept in its place. The least position past
        // it, 0x12000029, decimal digits in hex.
        const first = log(10, end + SEGMENT + 4096n, 0x11);
        const past = end + SEGMENT + 41n;
        const before = (ms: number): string => new Date(first.at - ms).toISOString();
        const anchor = (at: string, position: unknown, atLeast: unknown = true): string => JSON.stringify({ at, position, atLeast });
        for (const text of [`{"at":"2026-12-19T01:00:00.000Z","position":"${past}`, '', 'null', '[]', anchor('2026-12-19T01:00:00Z', String(past)),
            anchor(before(7_200_000), Number(past)), anchor(before(7_200_000), `-${past}`), anchor(before(7_200_000), `0x${past.toString(16)}`),
            JSON.stringify({ at: before(7_200_000), position: String(past) }), anchor(before(7_200_000), String(past), 'true'),
            JSON.stringify({ doneAt: before(7_200_000), failedAt: null, failure: null, heldBack: false }), anchor(before(0), String(past)),
            anchor(before(-1), String(past)), anchor(before(7_200_000), String(first.position + 1n)), anchor(before(7_200_000), String(past - 1n))]) {
            writeFileSync(kept, text);
            const restarted = sidecarOf({ [STATE]: root }, new Date(first.at));
            restarted.measure.took(first);
            assert.deepEqual(statusOf(restarted, new Date(first.at)).unprotected, { state: 'measured', since: before(0), seconds: 0, atLeast: true }, text);
            assert.deepEqual(JSON.parse(readFileSync(kept, 'utf8')), { at: before(0), position: String(first.position), atLeast: true }, `${text} kept over`);
        }
        // Read back a millisecond before the first sample since, of log a byte past the page header, or of the very log it holds; a lower
        // bound as it was kept, or a commit's start.
        for (const [text, told] of [[anchor(before(1), String(past)), { state: 'measured', since: before(1), seconds: 1, atLeast: true }],
            [anchor(before(7_200_000), String(first.position)), { state: 'measured', since: before(7_200_000), seconds: 7200, atLeast: true }],
            [anchor(before(60_000), String(past), false), { state: 'measured', since: before(60_000), seconds: 60, atLeast: false }]] as const) {
            writeFileSync(kept, text);
            const restarted = sidecarOf({ [STATE]: root }, new Date(first.at));
            restarted.measure.took(first);
            assert.deepEqual(statusOf(restarted, new Date(first.at)).unprotected, told, text);
        }
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson an anchor the state folder does not take said once, by its file and why, until one is kept again; the measure goes on', async () => {
    const root = mkdtempSync(join(tmpdir(), 'gb-copies-unkept-'));
    try {
        const state = join(root, 'state');
        mkdirSync(state);
        const T0 = Date.UTC(2026, 11, 19, 3);
        const sidecar = sidecarOf({ [STATE]: state }, new Date(T0));
        // Each sample's start in the place by the next, each sample the anchor anew; the folder made a file in its place, then a folder again.
        let s = 0;
        const sample = (): void => { sidecar.measure.took(serverAt(T0 + s * SAMPLE_MS, (0x11n + BigInt(s)) * SEGMENT + 4096n, segmentFile(0x10 + s))); s += 1; };
        const broken = (): void => { rmSync(state, { recursive: true, force: true }); writeFileSync(state, 'TEST no folder'); };
        const mended = (): void => { rmSync(state, { force: true }); mkdirSync(state); };
        const said = await saidBy(async () => {
            sample();
            broken();
            sample();
            sample();
            mended();
            sample();
            broken();
            sample();
        });
        assert.deepEqual(said.map((l) => [l['severity'], l['event'], l['file']]), [['ALERT', 'copies_state_unkept', 'measure.json'], ['ALERT', 'copies_state_unkept', 'measure.json']]);
        assert.match(String(said[0]?.['why']), /ENOTDIR|not a directory/);
        assert.deepEqual(statusOf(sidecar, new Date(T0 + (s - 1) * SAMPLE_MS)).unprotected,
            { state: 'measured', since: new Date(T0 + (s - 2) * SAMPLE_MS).toISOString(), seconds: 10, atLeast: false }, 'the measure goes on');
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson an outcome whose write the state folder refuses past its start, as a full folder does, leaves no file beside its name and fails', () => {
    const root = mkdtempSync(join(tmpdir(), 'gb-copies-keep-'));
    try {
        // A file size limit of nothing (POSIX's RLIMIT_FSIZE, `ulimit -f 0`, its signal ignored): the file made, its first byte refused.
        const script = `import { keep } from ${JSON.stringify(pathToFileURL(MAIN).href)};\n`
            + 'try { keep(process.argv[1], \'measure.json\', { at: \'TEST\' }); console.log(\'kept\'); } catch (error) { console.log(error.code); }';
        const limited = spawnSync('/bin/sh', ['-c', 'trap "" XFSZ; ulimit -f 0; exec "$0" --input-type=module -e "$1" "$2"', process.execPath, script, root],
            { encoding: 'utf8', timeout: 60_000 });
        assert.deepEqual([limited.status, limited.stdout.trim(), readdirSync(root)], [0, 'EFBIG', []], limited.stderr);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson a sample of the cluster the lessons run on, by psql as the sidecar reads it: its instant, its snapshot, its insert position, its timeline, its segments\' size, whether it archives, the newest segment its data folder marks done', async () => {
    const url = new URL(maintenanceUrl());
    const psql = process.env['GENESYSBRAIN_PSQL'];
    const root = mkdtempSync(join(tmpdir(), 'gb-copies-sample-'));
    try {
        // A data folder of the lesson's own beside the cluster, its one mark the segment 0x2A's.
        mkdirSync(join(root, 'pg_wal', 'archive_status'), { recursive: true });
        writeFileSync(join(root, 'pg_wal', 'archive_status', `${LOG}.done`), '');
        const env: NodeJS.ProcessEnv = { PATH: psql === undefined ? process.env['PATH'] : `${dirname(psql)}:${process.env['PATH'] ?? ''}`, PGHOST: url.hostname,
            PGPORT: url.port === '' ? '5432' : url.port, PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password), PGDATA: root };
        const before = Date.now();
        const log = await serverLog(env);
        const later = await serverLog(env);
        assert.ok(Math.abs(log.at - before) < 60_000, 'the server\'s clock, the sidecar\'s own');
        assert.ok(log.position > 0n && later.position >= log.position);
        assert.ok(log.segmentBytes >= 1n << 20n && (log.segmentBytes & (log.segmentBytes - 1n)) === 0n, 'a power of two, 1 MiB at least');
        assert.equal(log.archiving, await asked('SHOW archive_mode', env, 'the archive\'s mode') !== 'off');
        assert.ok(log.archived === null || /^[0-9A-F]{24}/.test(log.archived));
        assert.equal(log.timeline, (await asked('SELECT pg_walfile_name(pg_current_wal_insert_lsn())', env, 'the server\'s timeline')).slice(0, 8));
        assert.match(log.timeline, /^[0-9A-F]{8}$/);
        assert.equal(log.done, LOG);
        // Its snapshot, and a transaction holding an XID committed between two samples, told ended by the later.
        assert.ok(log.snapshot.xmin <= log.snapshot.xmax && log.snapshot.running.every((xid) => xid >= log.snapshot.xmin && xid < log.snapshot.xmax));
        const xid = BigInt(await asked('SELECT txid_current()', env, 'TEST a transaction'));
        const after = await serverLog(env);
        assert.ok(ended(later.snapshot, after.snapshot) && xid < after.snapshot.xmax && !after.snapshot.running.includes(xid), String(xid));
        // The head of the segment that holds the last byte the cluster flushed -- flushed as far as a segment's end, it may have none yet in
        // the next --, its predecessor marked done in a data folder of the lesson's own, a file of its own in that segment's place: read from
        // its start, as far as the cluster flushed, a mebibyte at most.
        const flushed = async (): Promise<bigint> => positionOf(await asked('SELECT pg_current_wal_flush_lsn()', env, 'TEST the flushed position'));
        const flushedBefore = await flushed();
        const segno = (flushedBefore - 1n) / log.segmentBytes;
        const perId = 0x1_0000_0000n / log.segmentBytes;
        const fileOf = (n: bigint): string => `${log.timeline}${[n / perId, n % perId].map((v) => v.toString(16).toUpperCase().padStart(8, '0')).join('')}`;
        const data = join(root, 'flushed');
        mkdirSync(join(data, 'pg_wal', 'archive_status'), { recursive: true });
        writeFileSync(join(data, 'pg_wal', 'archive_status', `${fileOf(segno - 1n)}.done`), '');
        const head = Buffer.from(Array.from({ length: (1 << 20) + 4096 }, (_, i) => (i * 13) % 251));
        writeFileSync(join(data, 'pg_wal', fileOf(segno)), head);
        const sample = await serverLog({ ...env, PGDATA: data });
        const start = segno * log.segmentBytes;
        const least = Math.min(1 << 20, Number(flushedBefore - start));
        const most = Math.min(1 << 20, Number(await flushed() - start));
        assert.ok(sample.opening !== null && sample.opening.start === start && sample.opening.bytes.length >= least && sample.opening.bytes.length <= most
            && sample.opening.bytes.equals(head.subarray(0, sample.opening.bytes.length)), `${least} to ${most} bytes: ${sample.opening?.bytes.length}`);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson a psql that never answers, read within a bound: stopped past it, the reading a source\'s failure; the measure\'s read within half a sample, a turn\'s series within its own', async () => {
    const root = mkdtempSync(join(tmpdir(), 'copies-silent-'));
    try {
        const bin = join(root, 'silent-psql');
        mkdirSync(bin);
        writeFileSync(join(bin, 'psql'), '#!/bin/sh\nexec sleep 30\n', { mode: 0o700 });
        const env = { PATH: `${bin}:${process.env['PATH'] ?? ''}` };
        const timed = async (reading: Promise<unknown>): Promise<{ error: unknown; ms: number }> => {
            const started = Date.now();
            const error = await within(reading.then(() => null, (refused: unknown) => refused), 3 * SAMPLE_MS, new Error('TEST no bound'));
            return { error, ms: Date.now() - started };
        };
        const kept = process.listenerCount('exit');
        const [short, measure, series] = await Promise.all([timed(asked('SELECT 1', env, 'TEST a reading', 300)), timed(serverLog(env)), timed(serverSeries(env))]);
        assert.equal(process.listenerCount('exit'), kept, 'nothing kept of a program that has ended');
        assert.ok(series.error instanceof SourceFailed && series.error.message === 'the server\'s series was not read: psql ended SIGKILL', String(series.error));
        assert.ok(series.ms >= SERIES_MOST_MS - 10 && series.ms < SERIES_MOST_MS + SAMPLE_MS, `${series.ms} ms`);
        assert.ok(short.error instanceof SourceFailed && short.error.message === 'TEST a reading was not read: psql ended SIGKILL', String(short.error));
        assert.ok(short.ms < SAMPLE_MS / 2, `${short.ms} ms`);
        assert.ok(measure.error instanceof SourceFailed && measure.error.message === 'the server\'s log was not read: psql ended SIGKILL', String(measure.error));
        assert.ok(measure.ms >= SAMPLE_MS / 2 - 10 && measure.ms < SAMPLE_MS, `${measure.ms} ms`);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});
