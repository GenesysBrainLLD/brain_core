// The whole copy's source on the server (copies.ts): the server's series and its log file asked of psql, then pg_basebackup's archive as
// it streams, how it ended and the points it said, on doubles of both (testing/serverDouble.ts) -- the runner's cluster takes no
// replication from the lessons, and the real one is proven where a server runs. A series not read refuses the copy before it starts.
//
// @lesson -- red where a copy starts on a series not read, where its archive is not pg_basebackup's own, where a failed or stopped
// pg_basebackup passes for done or hides why, where a stop reads as the archive's end, where its words are not kept to their last 8192
// characters, or where the points it said are lost.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { SourceFailed, serverSource } from './copies.ts';
import { DOUBLE } from './testing/serverDouble.ts';

const root = mkdtempSync(join(tmpdir(), 'gb-source-'));
const bins = (roles: readonly string[]): string => {
    const bin = join(root, roles.join('-'));
    mkdirSync(bin, { recursive: true });
    for (const role of roles) {
        writeFileSync(join(bin, role), `#!/bin/sh\nexec "${process.execPath}" "${join(import.meta.dirname, 'testing', 'serverDouble.ts')}" ${role} "$@"\n`, { mode: 0o700 });
    }
    return bin;
};
const both = bins(['psql', 'pg_basebackup']);
const archive = Buffer.concat([Buffer.from('backup_label: START WAL LOCATION: 0/2A000028 (file 00000001000000000000002A)\n'), Buffer.alloc(70_000, 5)]);
writeFileSync(join(root, 'archive'), archive);
const SAID = 'pg_basebackup: initiating base backup\npg_basebackup: write-ahead log start point: 0/2A000028 on timeline 1\n'
    + 'pg_basebackup: write-ahead log end point: 0/2A000100\npg_basebackup: base backup completed\n';
// Each lesson's PATH is its doubles' folder alone, so that a host's own psql or pg_basebackup is never the one run.
const envOf = (bin: string, more: Readonly<Record<string, string>> = {}): NodeJS.ProcessEnv => ({ PATH: bin, TZ: 'UTC',
    [DOUBLE.series]: '7720616102527510011 00000001000000000000002A', [DOUBLE.backup]: join(root, 'archive'), [DOUBLE.backupSaid]: SAID, ...more });
const collect = async (source: AsyncIterable<Buffer>): Promise<Buffer> => { const all: Buffer[] = []; for await (const c of source) all.push(c); return Buffer.concat(all); };
after(() => rmSync(root, { recursive: true, force: true }));

test('@lesson the series and log file asked first, then pg_basebackup\'s archive whole, its points as it said them, done where it ended well', async () => {
    const source = await serverSource('genesysbrain copies', envOf(both));
    assert.deepEqual([source.series, source.firstLog], ['7720616102527510011', '00000001000000000000002A']);
    assert.deepEqual(await collect(source.tar), archive);
    assert.deepEqual(await source.ended, { ok: true, why: '', points: { start: '0/2A000028', timeline: '1', end: '0/2A000100' } });
});

test('@lesson a pg_basebackup that fails, is stopped or is not there: never done, its last words or its signal said', async () => {
    const failed = await serverSource('genesysbrain copies', envOf(both, { [DOUBLE.backupSaid]: 'pg_basebackup: starting\npg_basebackup: error: could not connect\n', [DOUBLE.backupExit]: '1' }));
    await collect(failed.tar);
    assert.deepEqual(await failed.ended, { ok: false, why: 'pg_basebackup ended 1: pg_basebackup: error: could not connect', points: {} });
    const told = join(root, 'stopped-told');
    const stopped = await serverSource('genesysbrain copies', envOf(both, { [DOUBLE.backupExit]: 'stopped', [DOUBLE.backupStarts]: told }));
    const read = collect(stopped.tar);
    const by = Date.now() + 30_000;
    while (!(existsSync(told) && readFileSync(told, 'utf8').includes('waiting'))) {
        assert.ok(Date.now() < by, 'the double never said it waits');
        await new Promise((r) => setTimeout(r, 10));
    }
    const refused = assert.rejects(read, (error: unknown) => error instanceof SourceFailed && error.message === 'the database\'s copy was given up');
    stopped.stop();
    await refused;
    const ended = await stopped.ended;
    assert.deepEqual([ended.ok, ended.why], [false, 'pg_basebackup ended SIGTERM: pg_basebackup: base backup completed']);
    const unread = await serverSource('genesysbrain copies', envOf(both, { [DOUBLE.backupExit]: 'stopped' }));
    unread.stop();
    assert.equal((await unread.ended).ok, false, 'one whose archive nobody reads stops alike');
    const none = await serverSource('genesysbrain copies', envOf(bins(['psql'])));
    const gone = await none.ended;
    assert.deepEqual([gone.ok, gone.points], [false, {}]);
    assert.match(gone.why, /ENOENT/);
});

test('@lesson a series not read refuses the copy before pg_basebackup starts: psql\'s failure in its first words, an answer of another form', async () => {
    await assert.rejects(serverSource('genesysbrain copies', envOf(both, { [DOUBLE.series]: 'psql: error: connection refused\nis the server running?', [DOUBLE.seriesExit]: '2' })),
        (e: unknown) => e instanceof Error && e.message === 'the server\'s series was not read: psql: error: connection refused');
    for (const answer of ['', '7720616102527510011', 'x 00000001000000000000002A', '7720616102527510011 0000000100000000002A', '7720616102527510011 00000001000000000000002a']) {
        await assert.rejects(serverSource('genesysbrain copies', envOf(both, { [DOUBLE.series]: answer })), (e: unknown) => e instanceof Error && e.message === 'the server\'s series was not read', answer);
    }
    await assert.rejects(serverSource('genesysbrain copies', envOf(join(root, 'nowhere'))), /ENOENT/);
});

test('@lesson pg_basebackup\'s words kept to their last 8192 characters: why it failed, its last line within them', async () => {
    const failed = await serverSource('genesysbrain copies', envOf(both, { [DOUBLE.backupSaid]: `pg_basebackup: error: ${'y'.repeat(9000)}`, [DOUBLE.backupExit]: '1' }));
    await collect(failed.tar);
    assert.equal((await failed.ended).why, `pg_basebackup ended 1: ${'y'.repeat(8192)}`);
});
