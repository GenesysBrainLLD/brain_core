// The restore's choices and its folder (restore.ts): the point an instant of the calendar to the microsecond,
// or the archive's last; the series and its whole copy chosen together by the copy's end; the recovery's settings taken away once
// recovered; the folder's newest whole copy before the point published whole, writing nowhere else, the core's ticket key made anew so
// that every follower's cursor sealed before the point is refused, and a predecessor any of its files still sets said; the plan, read alone.
//
// @lesson -- red where a restore takes a copy made after its point, a part of one, or another series than the one its copy is; where an
// instant off the calendar or finer than the microsecond is taken, or one is cut; where the folder's restore writes through a link or
// outside its target, whatever TAR_OPTIONS says, or into it in part, keeps its old ticket key or says nothing of a predecessor still set in
// any file; where the owner key comes back other than byte for byte; where the plan writes anything or misses what it says; where a refusal
// is no line or hides tar's cause, behind its warnings too, or says it in the host's language; or where a mistyped flag passes.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import {
    chmodSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync,
} from 'node:fs';
import { Agent } from 'node:https';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { COPIES_KEY_TYPE, identityOf, recipientOf, sealed, sourceOf, whole as wholeOf, type Recipient } from './age.ts';
import { copyWhole, folderStampOf, gzipped, wholesOf, type Whole } from './copies.ts';
import { folderPlace, type Place } from './place.ts';
import { pointOf, predecessorIn, recoveredPoint, recoverySettings, restoreMain, seriesNamed, seriesToRestore, wholeFor, withoutRecovery } from './restore.ts';
import { NAMES, placeOf } from './settings.ts';
import { s3Double } from './testing/s3Double.ts';

const whole = (series: string, stamp: string, done: boolean, ended = stamp): Whole => {
    const time = (text: string): number => Date.parse(text.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, '$1-$2-$3T$4:$5:$6Z'));
    return { series, folder: `${series}/base/${stamp}-000000010000000000000001`, stamp, firstLog: '000000010000000000000001', done, at: time(stamp), doneAt: done ? time(ended) : null };
};

/** A lesson's root by its real path: the restore writes in no folder under a symbolic link, as the system's temporary folder is on some hosts. */
const rootOf = (): string => realpathSync(mkdtempSync(join(tmpdir(), 'gb-restore-')));

const keys = (root: string) => {
    const { privateKey, publicKey } = generateKeyPairSync(COPIES_KEY_TYPE);
    writeFileSync(join(root, 'key'), privateKey.export({ type: 'pkcs8', format: 'pem' }) as string, { mode: 0o600 });
    return { recipient: recipientOf(publicKey.export({ type: 'spki', format: 'pem' }) as string), identity: identityOf(privateKey.export({ type: 'pkcs8', format: 'pem' }) as string) };
};

const tarOf = (folder: string, entries: readonly string[] = ['.']): Buffer =>
    spawnSync('tar', ['-c', '-f', '-', '-C', folder, ...entries], { env: { ...process.env, COPYFILE_DISABLE: '1' } }).stdout;

/** A folder's copy as the place holds it (copies.ts, folderCopiesOf): its sealed archive, then its sealed record, under folder/<stamp>-<version>. */
async function folderCopy(place: Place, recipient: Recipient, tar: Buffer, at: string, version = 'TEST1',
    parts: { data?: boolean; done?: boolean; leftOut?: unknown; outside?: unknown } = {}): Promise<string> {
    const name = `folder/${folderStampOf(new Date(at))}-${version}`;
    if (parts.data !== false) await place.putStream(`${name}/data`, sealed(gzipped(sourceOf(tar)), recipient));
    const record = { format: 'gbcopies/1', kind: 'folder', at, version, kustomization: 'kustomization.yaml', leftOut: parts.leftOut ?? [],
        outside: parts.outside ?? [], entries: 1, bytes: tar.length };
    if (parts.done !== false) await place.put(`${name}/done`, await wholeOf(sealed(sourceOf(Buffer.from(JSON.stringify(record))), recipient)));
    return name;
}

/** A whole copy of `series`, begun at `start` and ended at `end`, its record put then as the place dates it. */
async function wholeCopy(place: Place, recipient: Recipient, root: string, series: string, start: string, end: string, ok = true): Promise<string> {
    const { name } = await copyWhole(place, recipient, { series, firstLog: '000000010000000000000001', tar: sourceOf(Buffer.from('x')),
        ended: Promise.resolve({ ok, why: '', points: {} }), stop() {} }, new Date(start), () => new Date(end));
    utimesSync(join(root, name, 'done'), new Date(end), new Date(end));
    return name;
}

type Ran = { code: number; lines: Array<Record<string, unknown>> };
/** The restore run here, its own lines taken from this process's output, through which the test runner's pass on. */
async function run(args: readonly string[], env: NodeJS.ProcessEnv): Promise<Ran> {
    const lines: string[] = [];
    const write = process.stdout.write;
    process.stdout.write = ((chunk: string | Uint8Array, ...rest: unknown[]) => (typeof chunk === 'string' && chunk.startsWith('{"severity":')
        ? lines.push(chunk) > 0 : Reflect.apply(write, process.stdout, [chunk, ...rest]))) as typeof process.stdout.write;
    try {
        return { code: await restoreMain(args, env), lines: lines.map((l) => JSON.parse(l) as Record<string, unknown>) };
    } finally {
        process.stdout.write = write;
    }
}
const refusal = (ran: Ran): unknown => (ran.code === 1 && ran.lines.at(-1)?.['event'] === 'copies_restore_failed' ? ran.lines.at(-1)?.['why'] : `not refused: ${JSON.stringify(ran)}`);

test('@lesson the point: an instant of the calendar in UTC, to the microsecond at most and given to Postgres as written, or the archive\'s last', () => {
    assert.deepEqual(pointOf('2026-12-18T12:00:00Z'), { at: Date.parse('2026-12-18T12:00:00Z'), text: '2026-12-18T12:00:00Z' });
    assert.deepEqual(pointOf('2026-12-18T12:00:00.123999Z'), { at: Date.parse('2026-12-18T12:00:00.123Z'), text: '2026-12-18T12:00:00.123999Z' }, 'its millisecond floored, its text whole');
    assert.equal((pointOf('2028-02-29T23:59:59.5Z') as { at: number }).at, Date.parse('2028-02-29T23:59:59.500Z'), 'a leap year\'s day');
    assert.deepEqual(pointOf('0099-01-01T00:00:00Z'), { at: Date.parse('0099-01-01T00:00:00Z'), text: '0099-01-01T00:00:00Z' }, 'a year under a hundred as written');
    assert.equal(pointOf('latest'), 'latest');
    for (const text of [undefined, '', '2026-12-18 12:00:00', '2026-12-18T12:00:00+01:00', 'yesterday', '2026-12-18T12:00Z']) assert.throws(() => pointOf(text), /no instant in UTC/);
    for (const text of ['2026-02-31T12:00:00Z', '2027-02-29T00:00:00Z', '2026-13-01T00:00:00Z', '2026-12-00T00:00:00Z', '2026-12-18T24:00:00Z', '2026-12-18T12:60:00Z',
        '2026-12-18T12:00:60Z', '0000-01-01T00:00:00Z']) assert.throws(() => pointOf(text), /no instant of the calendar/, text);
    assert.throws(() => pointOf('2026-12-18T12:00:00.1239999Z'), /finer than the microsecond/);
    assert.match(recoverySettings('7001', pointOf('2026-12-18T12:00:00.123999Z'), '/s'), /^recovery_target_time = '2026-12-18 12:00:00\.123999\+00'$/m);
    assert.match(recoverySettings('7001', pointOf('2026-12-18T12:00:00Z'), '/s'), /^recovery_target_time = '2026-12-18 12:00:00\+00'$/m);
});

test('@lesson the series and its whole copy chosen together, by the copy\'s end: the one that ended last before the point, of any series; the one named', () => {
    const wholes = [whole('7001', '20261201T000000Z', true), whole('7001', '20261210T000000Z', true), whole('8002', '20261215T000000Z', true), whole('8002', '20261217T000000Z', false)];
    assert.equal(seriesToRestore(wholes, undefined, 'latest'), '8002');
    assert.equal(seriesToRestore(wholes, undefined, pointOf('2026-12-12T00:00:00Z')), '7001');
    assert.equal(seriesToRestore(wholes, '7001', 'latest'), '7001');
    assert.throws(() => seriesToRestore(wholes, '8002', pointOf('2026-12-12T00:00:00Z')), /no whole copy of that series done before the point/);
    assert.throws(() => seriesToRestore(wholes, undefined, pointOf('2026-11-30T00:00:00Z')), /no whole copy done before the point/);
    assert.throws(() => seriesToRestore([whole('7001', '20261201T000000Z', false)], undefined, 'latest'), /no whole copy done before the point/);
    // Begun before the point, ended after it: the older series, whose copy ended before it, is the one to restore.
    const crossed = [whole('1', '20261112T000000Z', true, '20261112T002000Z'), whole('2', '20261114T000000Z', true, '20261114T003000Z')];
    assert.equal(seriesToRestore(crossed, undefined, pointOf('2026-11-14T00:05:00Z')), '1');
    assert.equal(seriesToRestore(crossed, undefined, pointOf('2026-11-14T00:30:00Z')), '2', 'ended at the point itself');
    // A long copy of one series begun before a short one of another, and ended after it: by their ends, not their starts.
    const long = [whole('1', '20261110T000000Z', true, '20261110T050000Z'), whole('2', '20261110T010000Z', true, '20261110T011000Z')];
    assert.deepEqual([seriesToRestore(long, undefined, 'latest'), seriesToRestore(long, undefined, pointOf('2026-11-10T03:00:00Z'))], ['1', '2']);
    const at = whole('7001', '20261210T000000Z', true);
    assert.equal(seriesToRestore([at], undefined, pointOf('2026-12-10T00:00:00Z')), '7001', 'begun and ended at the point itself');
    assert.equal(seriesToRestore([whole('8002', '20261215T000000Z', true), at], undefined, 'latest'), '8002', 'the newest, though it comes first');
    assert.equal(seriesToRestore([at, whole('8002', '20261210T000000Z', true)], undefined, 'latest'), '7001', 'of two as new, the first');
    assert.equal(seriesNamed(['data', '--series', '7001'], { GENESYSBRAIN_RESTORE_SERIES: '8002' }), '7001', 'the flag first');
    assert.equal(seriesNamed(['data'], { GENESYSBRAIN_RESTORE_SERIES: '8002' }), '8002', 'then the restore\'s ConfigMap');
    assert.equal(seriesNamed(['data'], { GENESYSBRAIN_RESTORE_SERIES: ' ' }), undefined);
    assert.equal(seriesNamed(['data'], {}), undefined);
});

test('@lesson the recovery\'s settings: the archive\'s fetch, promoted, on a socket alone, taken away whole after; where it ended, said apart', () => {
    const settings = recoverySettings('7001', pointOf('2026-12-18T12:00:00Z'), '/tmp/gbr-x', { max_connections: '200' });
    assert.match(settings, /^restore_command = '.+ .*main\.ts fetch 7001 %f "%p"'$/m);
    assert.match(settings, /^recovery_target_action = 'promote'$/m);
    assert.match(settings, /^listen_addresses = ''$/m);
    assert.match(settings, /^archive_mode = 'off'$/m);
    assert.match(settings, /^max_connections = '200'$/m);
    assert.doesNotMatch(recoverySettings('7001', 'latest', '/s'), /recovery_target_time =/);
    const own = 'shared_preload_libraries = \'pg_textsearch\'\n';
    assert.equal(withoutRecovery(own + settings), own);
    assert.equal(withoutRecovery(recoverySettings('7001', 'latest', '/s')), '', 'a cluster whose own settings were empty');
    assert.throws(() => withoutRecovery(own), /none of the restore's settings/);
    assert.throws(() => withoutRecovery(`own = 'x'\n${settings.replace(/# The restore's end\n$/, '')}`), /none of the restore's settings/);
    assert.deepEqual(recoveredPoint('LOG:  recovery stopping before commit of transaction 123, time 2026-12-18 17:02:40.681161+00\n'
        + 'LOG:  redo done\nLOG:  last completed transaction was at log time 2026-12-18 17:02:20.123456+00\n'),
    { lastApplied: '2026-12-18 17:02:20.123456+00', firstLeftOut: '2026-12-18 17:02:40.681161+00' }, 'the last applied and the first left out, apart');
    assert.deepEqual(recoveredPoint('LOG:  recovery stopping after commit of transaction 812, time 2026-12-18 11:59:58.1+00\nLOG:  redo done'),
        { lastApplied: '2026-12-18 11:59:58.1+00', firstLeftOut: null });
    assert.deepEqual(recoveredPoint('LOG:  last completed transaction was at log time 2026-12-18 11:00:01.5+00'), { lastApplied: '2026-12-18 11:00:01.5+00', firstLeftOut: null });
    assert.deepEqual(recoveredPoint('nothing'), { lastApplied: null, firstLeftOut: null });
});

test('@lesson the whole copy a point restores from: the newest of its series ended before it by its record and the place both; never one begun after it', async () => {
    const root = rootOf();
    const { recipient, identity } = keys(root);
    const place = folderPlace(join(root, 'place'), '');
    try {
        const at = (start: string, end: string, series = '7001') => wholeCopy(place, recipient, join(root, 'place'), series, start, end);
        const folder = (stamp: string, series = '7001'): string => `${series}/base/${stamp}-000000010000000000000001`;
        await at('2026-12-10T00:00:00Z', '2026-12-10T00:10:00Z');
        await at('2026-12-11T00:00:00Z', '2026-12-11T00:00:00Z');
        // Begun after the point, its end recorded before it: a clock set back while it ran.
        await at('2026-12-12T00:00:00Z', '2026-12-11T12:00:00Z');
        await at('2026-12-13T00:00:00Z', '2026-12-13T00:10:00Z', '8002');
        await assert.rejects(copyWhole(place, recipient, { series: '7001', firstLog: '000000010000000000000001', tar: sourceOf(Buffer.from('x')),
            ended: Promise.resolve({ ok: false, why: '', points: {} }), stop() {} }, new Date('2026-12-14T00:00:00Z'), () => new Date()), /ended badly/);
        assert.equal((await wholeFor(place, identity, '7001', pointOf('2026-12-10T00:10:00Z'))).folder, folder('20261210T000000Z'), 'ended at the point itself');
        assert.equal((await wholeFor(place, identity, '7001', pointOf('2026-12-11T00:00:00Z'))).folder, folder('20261211T000000Z'), 'begun and ended at it');
        assert.equal((await wholeFor(place, identity, '7001', pointOf('2026-12-11T18:00:00Z'))).folder, folder('20261211T000000Z'), 'never one begun after it');
        assert.equal((await wholeFor(place, identity, '7001', pointOf('2026-12-10T00:09:59.999Z')).catch((e: Error) => e.message)), 'the place holds no whole copy of the series done before the point');
        // Its record put after the point, though it says it ended before: not taken.
        utimesSync(join(root, 'place', folder('20261211T000000Z'), 'done'), new Date('2026-12-11T00:05:00Z'), new Date('2026-12-11T00:05:00Z'));
        assert.equal((await wholeFor(place, identity, '7001', pointOf('2026-12-11T00:01:00Z'))).folder, folder('20261210T000000Z'));
        // A place that lists all it holds whatever the prefix asked, keeps the names read, and has lost a record by the time it is read.
        const read: string[] = [];
        let lost = '';
        const listing: Place = { ...place, list: () => place.list(''), get: async (name) => { read.push(name); return name === lost ? null : place.get(name); } };
        assert.equal((await wholeFor(listing, identity, '7001', 'latest')).folder, folder('20261212T000000Z'), 'its own series, not the newer one');
        assert.deepEqual(read, [`${folder('20261212T000000Z')}/done`], 'the copy never done is not read');
        lost = `${folder('20261212T000000Z')}/done`;
        assert.equal((await wholeFor(listing, identity, '7001', 'latest')).folder, folder('20261211T000000Z'), 'its record taken away since the list');
        assert.equal(wholesOf(await place.list('')).length, 5);
    } finally {
        place.close();
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson the folder\'s copy a point restores: the newest whole one at or before it, to the millisecond; never one in part; an older one to the second read too', async () => {
    const root = rootOf();
    const { recipient } = keys(root);
    const place = folderPlace(join(root, 'place'), '');
    const instance = join(root, 'instance');
    const env = { [NAMES.place]: join(root, 'place'), [NAMES.key]: join(root, 'key') };
    try {
        mkdirSync(join(instance, 'secrets'), { recursive: true });
        writeFileSync(join(instance, 'secrets', 'ticket-key'), 'TEST old ticket key\n', { mode: 0o600 });
        const copyOf = async (words: string, at: string, version: string, parts = {}): Promise<string> => {
            writeFileSync(join(instance, 'core.env'), words);
            return folderCopy(place, recipient, tarOf(instance), at, version, parts);
        };
        await place.putStream('folder/20261217T100000Z', sealed(gzipped(sourceOf(tarOf(instance, ['secrets']))), recipient));
        await copyOf('GENESYSBRAIN_TEST=the first\n', '2026-12-18T12:00:00.100Z', 'v1');
        await copyOf('GENESYSBRAIN_TEST=the second\n', '2026-12-18T12:00:00.900Z', 'v2');
        await copyOf('GENESYSBRAIN_TEST=an archive alone\n', '2026-12-18T12:00:01.000Z', 'v3', { done: false });
        await copyOf('GENESYSBRAIN_TEST=a record alone\n', '2026-12-18T12:00:01.500Z', 'v4', { data: false });
        const restored = async (point: string): Promise<{ ran: Ran; words: string | null }> => {
            const into = join(root, `restored-${point}`);
            const ran = await run(['folder', '--into', into, '--to', point], env);
            return { ran, words: existsSync(join(into, 'core.env')) ? readFileSync(join(into, 'core.env'), 'utf8') : null };
        };
        const first = await restored('2026-12-18T12:00:00.899999Z');
        assert.deepEqual([first.ran.code, first.words, first.ran.lines.at(-1)?.['copy'], first.ran.lines.at(-1)?.['version']],
            [0, 'GENESYSBRAIN_TEST=the first\n', 'folder/20261218T120000.100Z-v1', 'v1'], 'the one made at .900 is after a point at .899999');
        assert.equal((await restored('2026-12-18T12:00:00.900Z')).words, 'GENESYSBRAIN_TEST=the second\n', 'made at the point itself');
        assert.equal((await restored('latest')).words, 'GENESYSBRAIN_TEST=the second\n', 'an archive or a record alone is no copy');
        const older = await restored('2026-12-18T12:00:00.000Z');
        assert.deepEqual([older.ran.code, older.ran.lines.at(-1)?.['copy'], older.ran.lines.at(-1)?.['version']], [0, 'folder/20261217T100000Z', null]);
        assert.equal(refusal(await run(['folder', '--into', join(root, 'none'), '--to', '2026-12-17T09:59:59Z'], env)), 'the place holds no copy of the folder before that point');
    } finally {
        place.close();
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson the folder comes back whole into an empty folder of its user\'s alone, its ticket key made anew and its owner key byte for byte, said on one line', async () => {
    const root = rootOf();
    const { recipient } = keys(root);
    const place = folderPlace(join(root, 'place'), '');
    const instance = join(root, 'instance');
    const env = { [NAMES.place]: join(root, 'place'), [NAMES.key]: join(root, 'key') };
    try {
        mkdirSync(join(instance, 'secrets'), { recursive: true });
        mkdirSync(join(instance, 'keys'));
        writeFileSync(join(instance, 'secrets', 'ticket-key'), 'TEST old ticket key\n', { mode: 0o600 });
        // Another name of the old key's file, a hard link: it keeps the old key, the rename taking the name alone.
        linkSync(join(instance, 'secrets', 'ticket-key'), join(instance, 'keys', 'old-ticket'));
        writeFileSync(join(instance, 'keys', 'ticket'), 'TEST a ticket key elsewhere\n', { mode: 0o600 });
        const ownerKey = Buffer.concat([randomBytes(32), Buffer.from([0, 0xff, 0x0a])]);
        writeFileSync(join(instance, 'secrets', 'owner-key'), ownerKey, { mode: 0o600 });
        writeFileSync(join(instance, 'core.env'), 'GENESYSBRAIN_TEST=the folder\n');
        // Its entries named, none for the folder itself: tar leaves the folder it extracts into as the restore made it.
        await folderCopy(place, recipient, tarOf(instance, ['core.env', 'keys', 'secrets']), '2026-12-17T10:00:00Z');
        assert.equal(refusal(await run(['folder', '--to', 'latest'], env)), 'restore folder names its folder: --into');
        mkdirSync(join(root, 'empty'));
        const ran = await run(['folder', '--into', join(root, 'empty'), '--to', 'latest'], env);
        assert.equal(ran.code, 0);
        assert.deepEqual(Object.keys(ran.lines.at(-1) ?? {}), ['severity', 'event', 'copy', 'version', 'ticketKey', 'seconds']);
        assert.deepEqual([ran.lines.at(-1)?.['event'], ran.lines.at(-1)?.['ticketKey']], ['copies_folder_restored', 'made anew']);
        const key = join(root, 'empty', 'secrets', 'ticket-key');
        assert.match(readFileSync(key, 'utf8'), /^[A-Za-z0-9_-]{43}\n$/);
        assert.equal(statSync(key).mode & 0o777, 0o600);
        assert.equal(readFileSync(join(root, 'empty', 'keys', 'old-ticket'), 'utf8'), 'TEST old ticket key\n', 'its other hard link as it was');
        assert.deepEqual(readFileSync(join(root, 'empty', 'secrets', 'owner-key')), ownerKey, 'the owner key byte for byte');
        assert.equal(readFileSync(join(root, 'empty', 'core.env'), 'utf8'), 'GENESYSBRAIN_TEST=the folder\n');
        assert.equal(refusal(await run(['folder', '--into', join(root, 'empty'), '--to', 'latest'], env)), `${join(root, 'empty')} is not empty`);
        const made = join(root, 'made', 'here');
        assert.equal((await run(['folder', '--into', made, '--to', 'latest', '--ticket-key', 'keys/ticket'], env)).code, 0);
        assert.deepEqual([statSync(made).mode & 0o777, statSync(join(root, 'made')).mode & 0o777], [0o700, 0o700], 'folders of its user\'s alone');
        assert.match(readFileSync(join(made, 'keys', 'ticket'), 'utf8'), /^[A-Za-z0-9_-]{43}\n$/);
        assert.equal(readFileSync(join(made, 'secrets', 'ticket-key'), 'utf8'), 'TEST old ticket key\n', 'the key named made anew, no other');
        assert.equal(refusal(await run(['folder', '--into', join(root, 'none', 'here'), '--to', 'latest', '--ticket-key', 'secrets/none'], env)),
            'the folder holds no ticket key where it was named');
        assert.deepEqual([existsSync(join(root, 'none')), readdirSync(root).filter((n) => n.includes('restoring'))], [false, []], 'refused: no folder made, nothing beside');
    } finally {
        place.close();
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson the folder\'s restore writes nowhere outside its target: a link at the key replaced, never written through; a path out, a folder under a link, refused', async () => {
    const root = rootOf();
    const { recipient } = keys(root);
    const place = folderPlace(join(root, 'place'), '');
    const instance = join(root, 'instance');
    const outside = join(root, 'outside');
    const env = { [NAMES.place]: join(root, 'place'), [NAMES.key]: join(root, 'key') };
    const sentinel = join(outside, 'sentinel');
    try {
        mkdirSync(join(instance, 'secrets'), { recursive: true });
        mkdirSync(outside);
        writeFileSync(sentinel, 'TEST sentinel\n', { mode: 0o644 });
        const before = statSync(sentinel);
        // The folder's ticket key an absolute link to a file outside it, as a folder may hold one.
        symlinkSync(sentinel, join(instance, 'secrets', 'ticket-key'));
        writeFileSync(join(instance, 'core.env'), 'GENESYSBRAIN_TEST=linked\n');
        await folderCopy(place, recipient, tarOf(instance), '2026-12-17T10:00:00Z');
        const untouched = (): void => {
            assert.equal(readFileSync(sentinel, 'utf8'), 'TEST sentinel\n');
            assert.deepEqual([statSync(sentinel).mtimeMs, statSync(sentinel).mode, readdirSync(outside)], [before.mtimeMs, before.mode, ['sentinel']]);
        };
        const into = join(root, 'restored');
        assert.equal((await run(['folder', '--into', into, '--to', 'latest'], env)).code, 0);
        untouched();
        const key = lstatSync(join(into, 'secrets', 'ticket-key'));
        assert.deepEqual([key.isFile(), key.mode & 0o777], [true, 0o600], 'the link replaced by the new key\'s file');
        // A path given that leaves the folder, a flag the restore does not know: refused, nothing written.
        for (const [args, why] of [
            [['--ticket-key', '../outside/sentinel'], '../outside/sentinel is no path inside the folder'],
            [['--ticket-key', sentinel], `${sentinel} is no path inside the folder`],
            [['--ticket-key-previous', '../outside/sentinel'], 'restore folder takes --into <value>, --to <value>, --ticket-key <value>, --no-ticket-key: not --ticket-key-previous'],
        ] as const) {
            assert.equal(refusal(await run(['folder', '--into', join(root, 'refused'), '--to', 'latest', ...args], env)), why);
            untouched();
            assert.equal(existsSync(join(root, 'refused')), false);
        }
        // A target that is, or lies under, a symbolic link.
        mkdirSync(join(root, 'real'));
        symlinkSync(join(root, 'real'), join(root, 'linked'));
        for (const target of [join(root, 'linked'), join(root, 'linked', 'under')]) {
            assert.match(String(refusal(await run(['folder', '--into', target, '--to', 'latest'], env))), /is, or lies under, a symbolic link/);
            assert.deepEqual(readdirSync(join(root, 'real')), []);
        }
        // An archive whose folder is a link out, then a file through it: tar refuses, the target as it was, nothing outside.
        const through = join(root, 'through');
        mkdirSync(join(through, 'secrets'), { recursive: true });
        writeFileSync(join(through, 'secrets', 'ticket-key'), 'TEST through the link\n');
        const linked = join(root, 'linked-secrets');
        mkdirSync(linked);
        symlinkSync(outside, join(linked, 'secrets'));
        const archive = join(root, 'through.tar');
        spawnSync('tar', ['-c', '-f', archive, '-C', linked, 'secrets'], { env: { ...process.env, COPYFILE_DISABLE: '1' } });
        spawnSync('tar', ['-r', '-f', archive, '-C', through, 'secrets/ticket-key'], { env: { ...process.env, COPYFILE_DISABLE: '1' } });
        await folderCopy(place, recipient, readFileSync(archive), '2026-12-18T10:00:00Z');
        assert.match(String(refusal(await run(['folder', '--into', join(root, 'through-restored'), '--to', 'latest'], env))), /^tar refused the copy: /);
        untouched();
        assert.deepEqual([existsSync(join(root, 'through-restored')), readdirSync(root).filter((n) => n.includes('restoring'))], [false, []]);
    } finally {
        place.close();
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson a copy altered past what tar reads: refused once read to its end, the target as it was and nothing left beside it', async () => {
    const root = rootOf();
    const { recipient } = keys(root);
    const place = folderPlace(join(root, 'place'), '');
    const instance = join(root, 'instance');
    const env = { [NAMES.place]: join(root, 'place'), [NAMES.key]: join(root, 'key') };
    try {
        mkdirSync(join(instance, 'secrets'), { recursive: true });
        writeFileSync(join(instance, 'secrets', 'ticket-key'), 'TEST old ticket key\n', { mode: 0o600 });
        // Its archive followed by megabytes tar never reads, in chunks of their own, the copy's very last byte altered.
        const name = await folderCopy(place, recipient, Buffer.concat([tarOf(instance), randomBytes(2 << 20)]), '2026-12-17T10:00:00Z');
        const file = join(root, 'place', name, 'data');
        const copy = readFileSync(file);
        copy[copy.length - 1] = (copy[copy.length - 1] as number) ^ 1;
        writeFileSync(file, copy);
        mkdirSync(join(root, 'empty'));
        assert.equal(refusal(await run(['folder', '--into', join(root, 'empty'), '--to', 'latest'], env)), 'the copy is refused: chunk');
        assert.deepEqual([readdirSync(join(root, 'empty')), readdirSync(root).filter((n) => n.includes('restoring'))], [[], []], 'the target as it was');
    } finally {
        place.close();
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson a predecessor of the ticket key its core.env still sets: the folder restored, then the restore stops saying so, nothing outside touched; one unset or commented, none said', async () => {
    const root = rootOf();
    const { recipient } = keys(root);
    const place = folderPlace(join(root, 'place'), '');
    const instance = join(root, 'instance');
    const env = { [NAMES.place]: join(root, 'place'), [NAMES.key]: join(root, 'key') };
    const sentinel = join(root, 'outside', 'sentinel');
    try {
        mkdirSync(join(instance, 'secrets'), { recursive: true });
        mkdirSync(join(root, 'outside'));
        writeFileSync(sentinel, 'TEST sentinel\n', { mode: 0o644 });
        const before = statSync(sentinel);
        // The ticket key an absolute link to a file outside the folder, its predecessor a relative path to the same.
        symlinkSync(sentinel, join(instance, 'secrets', 'ticket-key'));
        writeFileSync(join(instance, 'secrets', 'ticket-key-previous'), 'TEST older ticket key\n', { mode: 0o600 });
        const restored = async (words: string, at: string): Promise<{ ran: Ran; into: string }> => {
            writeFileSync(join(instance, 'core.env'), words);
            await folderCopy(place, recipient, tarOf(instance), at);
            const into = join(root, `restored-${at}`);
            return { ran: await run(['folder', '--into', into, '--to', at], env), into };
        };
        const set = await restored('GENESYSBRAIN_TEST=one\n  GENESYSBRAIN_CORE_TICKET_KEY_PREVIOUS_FILE=../outside/sentinel\n', '2026-12-17T10:00:00Z');
        assert.deepEqual(set.ran.lines.map((l) => l['event']), ['copies_folder_restored', 'copies_restore_failed']);
        assert.deepEqual([readFileSync(sentinel, 'utf8'), statSync(sentinel).mtimeMs, statSync(sentinel).mode, readdirSync(join(root, 'outside'))],
            ['TEST sentinel\n', before.mtimeMs, before.mode, ['sentinel']], 'every file outside the folder as it was');
        assert.equal(refusal(set.ran), 'the folder\'s core.env sets GENESYSBRAIN_CORE_TICKET_KEY_PREVIOUS_FILE, the ticket key\'s predecessor, which opens every cursor '
            + 'sealed before the point: take the setting, its file and its entry in the core\'s Secret away before the core starts');
        assert.match(readFileSync(join(set.into, 'secrets', 'ticket-key'), 'utf8'), /^[A-Za-z0-9_-]{43}\n$/, 'its key made anew all the same');
        assert.equal(readFileSync(join(set.into, 'secrets', 'ticket-key-previous'), 'utf8'), 'TEST older ticket key\n', 'the operator\'s to take away');
        const unset = await restored('# GENESYSBRAIN_CORE_TICKET_KEY_PREVIOUS_FILE=/run/core/own/ticket-key-previous\nGENESYSBRAIN_CORE_TICKET_KEY_PREVIOUS_FILE=\n', '2026-12-18T10:00:00Z');
        assert.deepEqual([unset.ran.code, unset.ran.lines.map((l) => l['event'])], [0, ['copies_folder_restored']]);
        // Its core.env a link out of the folder: not read, refused, the target as it was.
        writeFileSync(join(root, 'elsewhere.env'), 'GENESYSBRAIN_TEST=elsewhere\n');
        rmSync(join(instance, 'core.env'));
        symlinkSync(join(root, 'elsewhere.env'), join(instance, 'core.env'));
        await folderCopy(place, recipient, tarOf(instance), '2026-12-19T10:00:00Z');
        assert.equal(refusal(await run(['folder', '--into', join(root, 'out'), '--to', 'latest'], env)), 'the folder\'s core.env is a link that leaves it, which the restore does not read');
        assert.equal(existsSync(join(root, 'out')), false);
        assert.deepEqual(predecessorIn('\uFEFFGENESYSBRAIN_CORE_TICKET_KEY_PREVIOUS_FILE=/x\r\n'), [1]);
        assert.deepEqual(predecessorIn('GENESYSBRAIN_CORE_TICKET_KEY_PREVIOUS_FILE\n'), [1], 'a key alone takes its value from the build\'s environment');
        assert.deepEqual(predecessorIn('X_GENESYSBRAIN_CORE_TICKET_KEY_PREVIOUS_FILE=/x\nGENESYSBRAIN_CORE_TICKET_KEY_PREVIOUS_FILE_NOT=/y\n'), []);
    } finally {
        place.close();
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson a predecessor of the ticket key any file of the folder sets -- an env file elsewhere, a literal, a second env file, a patch\'s entry, a file of two names --: the plan says each file and line, the restore stops naming each file; a comment, an empty value, a longer name, a link out: none', async () => {
    const root = rootOf();
    const { recipient } = keys(root);
    const place = folderPlace(join(root, 'place'), '');
    const env = { [NAMES.place]: join(root, 'place'), [NAMES.key]: join(root, 'key') };
    const set = 'GENESYSBRAIN_CORE_TICKET_KEY_PREVIOUS_FILE=/run/core/own/ticket-key-previous';
    const stop = (files: string, verb: string): string => `the folder's ${files} ${verb} GENESYSBRAIN_CORE_TICKET_KEY_PREVIOUS_FILE, the ticket key's predecessor, `
        + 'which opens every cursor sealed before the point: take the setting, its file and its entry in the core\'s Secret away before the core starts';
    const envs = (files: string): string => `configMapGenerator:\n  - { name: core, envs: [${files}] }\n`;
    const patch = 'apiVersion: apps/v1\nkind: Deployment\nmetadata: { name: core, namespace: genesysbrain }\nspec:\n  template:\n    spec:\n      containers:\n'
        + '        - name: api\n          env:\n            - name: GENESYSBRAIN_CORE_TICKET_KEY_PREVIOUS_FILE\n              value: /run/core/own/ticket-key-previous\n';
    try {
        await wholeCopy(place, recipient, join(root, 'place'), '7001', '2026-12-01T00:00:00Z', '2026-12-01T00:10:00Z');
        writeFileSync(join(root, 'outside.env'), `${set}\n`);
        // Each folder's files beside its ticket key, then what else it holds: a second name of a file, a link to a file outside it.
        const cases: Array<[string, Record<string, string>, ((folder: string) => void)?]> = [
            ['Q1 an env file elsewhere', { 'kustomization.yaml': envs('settings/core.env'), 'settings/core.env': `${set}\n` }],
            ['Q2 a literal', { 'kustomization.yaml': `configMapGenerator:\n  - name: core\n    envs: [core.env]\n    literals: [${set}]\n`, 'core.env': 'GENESYSBRAIN_TEST=one\n' }],
            ['Q3 a second env file', { 'kustomization.yaml': envs('core.env, rotation.env'), 'core.env': 'GENESYSBRAIN_TEST=one\n', 'rotation.env': `GENESYSBRAIN_TEST=two\n${set}\n` }],
            ['a patch\'s entry', { 'kustomization.yaml': 'patches:\n  - path: core.yaml\n', 'core.yaml': patch }],
            ['a file of two names', { 'kustomization.yaml': envs('core.env'), 'settings/core.env': `${set}\n` },
                (folder) => linkSync(join(folder, 'settings', 'core.env'), join(folder, 'core.env'))],
            ['none', { 'kustomization.yaml': envs('core.env, rotation.env'), 'core.env': `# ${set}\n`, 'core.yaml': '            # - name: GENESYSBRAIN_CORE_TICKET_KEY_PREVIOUS_FILE\n',
                'rotation.env': `\uFEFF  # ${set}\r\nGENESYSBRAIN_CORE_TICKET_KEY_PREVIOUS_FILE=\r\nX_${set}\nGENESYSBRAIN_CORE_TICKET_KEY_PREVIOUS_FILE_NOT=/x\n` },
            (folder) => symlinkSync(join(root, 'outside.env'), join(folder, 'previous.env'))],
        ];
        const seen: unknown[] = [];
        for (const [i, [label, files, more]] of cases.entries()) {
            const at = `2026-12-1${i}T10:00:00Z`;
            const instance = join(root, `instance-${i}`);
            const into = join(root, `restored-${i}`);
            mkdirSync(join(instance, 'secrets'), { recursive: true });
            writeFileSync(join(instance, 'secrets', 'ticket-key'), 'TEST old ticket key\n', { mode: 0o600 });
            for (const [path, text] of Object.entries(files)) {
                mkdirSync(dirname(join(instance, path)), { recursive: true });
                writeFileSync(join(instance, path), text);
            }
            more?.(instance);
            await folderCopy(place, recipient, tarOf(instance), at);
            const plan = await run(['plan', '--to', at], env);
            const folder = await run(['folder', '--into', into, '--to', at], env);
            seen.push([label, plan.code, plan.lines.find((l) => l['event'] === 'copies_plan_folder_read')?.['predecessor'], folder.code, folder.lines.map((l) => l['event']),
                folder.code === 0 ? null : folder.lines.at(-1)?.['why'], existsSync(into) && /^[A-Za-z0-9_-]{43}\n$/.test(readFileSync(join(into, 'secrets', 'ticket-key'), 'utf8'))]);
        }
        const stopped = ['copies_folder_restored', 'copies_restore_failed'];
        assert.deepEqual(seen, [
            ['Q1 an env file elsewhere', 0, [{ path: 'settings/core.env', line: 1 }], 1, stopped, stop('settings/core.env', 'sets'), true],
            ['Q2 a literal', 0, [{ path: 'kustomization.yaml', line: 4 }], 1, stopped, stop('kustomization.yaml', 'sets'), true],
            ['Q3 a second env file', 0, [{ path: 'rotation.env', line: 2 }], 1, stopped, stop('rotation.env', 'sets'), true],
            ['a patch\'s entry', 0, [{ path: 'core.yaml', line: 10 }], 1, stopped, stop('core.yaml', 'sets'), true],
            ['a file of two names', 0, [{ path: 'core.env', line: 1 }, { path: 'settings/core.env', line: 1 }], 1, stopped, stop('core.env and settings/core.env', 'set'), true],
            ['none', 0, [], 0, ['copies_folder_restored'], null, true],
        ]);
        assert.equal(readFileSync(join(root, 'outside.env'), 'utf8'), `${set}\n`, 'the file outside, which a link reaches, as it was');
    } finally {
        place.close();
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson an issuer\'s folder, which holds no ticket key, comes back with --no-ticket-key and none made; a folder that holds one has it made anew all the same', async () => {
    const root = rootOf();
    const { recipient } = keys(root);
    const place = folderPlace(join(root, 'place'), 'gb/');
    const issuer = join(root, 'issuer');
    try {
        mkdirSync(join(issuer, 'secrets'), { recursive: true });
        writeFileSync(join(issuer, 'secrets', 'db-password'), 'TEST issuer database password\n', { mode: 0o600 });
        writeFileSync(join(issuer, 'keycloak.yaml'), 'kind: TEST\n');
        await folderCopy(place, recipient, tarOf(issuer), '2026-12-17T10:00:00Z');
        const env = { [NAMES.place]: join(root, 'place') + '/gb', [NAMES.key]: join(root, 'key') };
        assert.equal(refusal(await run(['folder', '--into', join(root, 'plain'), '--to', 'latest'], env)), 'the folder holds no ticket key where it was named');
        const ran = await run(['folder', '--into', join(root, 'restored'), '--to', 'latest', '--no-ticket-key'], env);
        assert.deepEqual([ran.code, ran.lines.at(-1)?.['ticketKey']], [0, 'none, as named']);
        assert.equal(readFileSync(join(root, 'restored', 'secrets', 'db-password'), 'utf8'), 'TEST issuer database password\n');
        assert.equal(readFileSync(join(root, 'restored', 'keycloak.yaml'), 'utf8'), 'kind: TEST\n');
        assert.equal(existsSync(join(root, 'restored', 'secrets', 'ticket-key')), false);
        writeFileSync(join(issuer, 'secrets', 'ticket-key'), 'TEST old ticket key\n', { mode: 0o600 });
        await folderCopy(place, recipient, tarOf(issuer), '2026-12-18T10:00:00Z');
        const held = await run(['folder', '--into', join(root, 'installation'), '--to', 'latest', '--no-ticket-key'], env);
        assert.deepEqual([held.code, held.lines.at(-1)?.['ticketKey']], [0, 'made anew']);
        assert.match(readFileSync(join(root, 'installation', 'secrets', 'ticket-key'), 'utf8'), /^[A-Za-z0-9_-]{43}\n$/);
    } finally {
        place.close();
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson the plan: the folder\'s copy and its version from their names, the files it left out and the entries outside it, the predecessor its core.env sets, the whole copy and its series; nothing written', async () => {
    const root = rootOf();
    const { recipient } = keys(root);
    const place = folderPlace(join(root, 'place'), '');
    const instance = join(root, 'instance');
    const env = { [NAMES.place]: join(root, 'place'), [NAMES.key]: join(root, 'key') };
    const files = (folder: string): string[] => readdirSync(folder, { recursive: true, withFileTypes: true })
        .map((e) => { const info = lstatSync(join(e.parentPath, e.name)); return `${join(e.parentPath, e.name)} ${info.size} ${info.mtimeMs}`; }).sort();
    try {
        mkdirSync(join(instance, 'secrets'), { recursive: true });
        writeFileSync(join(instance, 'secrets', 'ticket-key'), 'TEST old ticket key\n', { mode: 0o600 });
        writeFileSync(join(instance, 'core.env'), 'GENESYSBRAIN_CORE_TICKET_KEY_PREVIOUS_FILE=/run/core/own/ticket-key-previous\n');
        const leftOut = [{ path: 'secrets/model-key', why: 'the model provider\'s key' }];
        const outside = ['../source/deploy/kubernetes'];
        await folderCopy(place, recipient, tarOf(instance), '2026-11-14T00:00:00Z', 'abc123', { leftOut, outside });
        await folderCopy(place, recipient, tarOf(instance), '2026-11-14T00:04:00Z', 'def456', { done: false });
        await folderCopy(place, recipient, tarOf(instance), '2026-11-14T00:06:00Z', 'fed789');
        // Two series: the newer begun before the point, ended after it; the older's copy ended before it.
        await wholeCopy(place, recipient, join(root, 'place'), '1', '2026-11-12T00:00:00Z', '2026-11-12T00:20:00Z');
        await wholeCopy(place, recipient, join(root, 'place'), '2', '2026-11-14T00:00:00Z', '2026-11-14T00:30:00Z');
        const held = files(join(root, 'place'));
        // The place read-only: the plan writes nothing there, and nowhere else it is given.
        const modes = [join(root, 'place'), ...readdirSync(join(root, 'place'), { recursive: true }).map((n) => join(root, 'place', String(n)))]
            .map((each) => [each, statSync(each).mode & 0o777, statSync(each).isDirectory()] as const);
        for (const [each, , folder] of modes) chmodSync(each, folder ? 0o500 : 0o400);
        const ran = await run(['plan', '--to', '2026-11-14T00:05:00Z'], env);
        for (const [each, mode] of modes) chmodSync(each, mode);
        assert.equal(ran.code, 0, JSON.stringify(ran.lines));
        assert.deepEqual(ran.lines, [
            { severity: 'INFO', event: 'copies_plan_folder', point: '2026-11-14T00:05:00Z', copy: 'folder/20261114T000000.000Z-abc123', version: 'abc123' },
            { severity: 'INFO', event: 'copies_plan_folder_read', leftOut, outside, predecessor: [{ path: 'core.env', line: 1 }] },
            { severity: 'INFO', event: 'copies_plan_whole', series: '1', copy: '1/base/20261112T000000Z-000000010000000000000001', finishedAt: '2026-11-12T00:20:00.000Z' },
        ]);
        assert.deepEqual(files(join(root, 'place')), held, 'the place as it was');
        const latest = await run(['plan', '--to', 'latest'], env);
        assert.deepEqual(latest.lines.map((l) => [l['version'] ?? l['series'] ?? l['predecessor']]), [['fed789'], [[{ path: 'core.env', line: 1 }]], ['2']]);
        assert.equal(refusal(await run(['plan', '--to', '2026-11-13T00:00:00Z'], env)), 'the place holds no copy of the folder before that point');
    } finally {
        place.close();
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson a refusal is a line and an exit of 1, never a throw: a setting missing, a point or a step unknown, a flag mistyped or lacking its value', async () => {
    const root = rootOf();
    keys(root);
    const env = { [NAMES.place]: join(root, 'place'), [NAMES.key]: join(root, 'key') };
    try {
        assert.equal(refusal(await run(['folder', '--into', join(root, 'x'), '--to', 'latest'], { [NAMES.key]: join(root, 'key') })),
            `the setting ${NAMES.place} is refused: missing`);
        assert.equal(refusal(await run(['folder', '--into', join(root, 'x'), '--to', '2026-02-31T00:00:00Z'], env)), 'the point is no instant of the calendar');
        assert.equal(refusal(await run(['wholes', '--to', 'latest'], env)), 'restore plan | folder | whole | data');
        assert.equal(refusal(await run(['whole', '--scratch', join(root, 'x'), '--to', 'latest'], env)),
            'restore whole takes --into <value>, --to <value>, --series <value>, --user <value>, --database <value>: not --scratch');
        assert.equal(refusal(await run(['data', '--to'], env)), 'restore data takes --scratch <value>, --to <value>, --series <value>: not --to');
        assert.equal(refusal(await run(['folder', '--into', join(root, 'x'), '--to', 'latest', '--no-ticket-kye'], env)),
            'restore folder takes --into <value>, --to <value>, --ticket-key <value>, --no-ticket-key: not --no-ticket-kye');
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson the data step\'s scratch folder, where the cluster is recovered decrypted, emptied whether the step ended well or not, and kept', async () => {
    const root = rootOf();
    keys(root);
    try {
        const folder = join(root, 'place', '7001', 'base', '20261217T100000Z-000000010000000000000001');
        mkdirSync(folder, { recursive: true });
        for (const name of ['data', 'done']) writeFileSync(join(folder, name), 'sealed');
        writeFileSync(join(root, 'target'), 'postgresql://svc_core:TEST@127.0.0.1:1/core\n', { mode: 0o600 });
        const env = { [NAMES.place]: join(root, 'place'), [NAMES.key]: join(root, 'key'), [NAMES.restoreDatabaseUrl]: join(root, 'target'), PATH: process.env['PATH'] };
        const scratch = join(root, 'scratch');
        assert.equal((await run(['data', '--scratch', scratch, '--to', 'latest'], env)).code, 1);
        assert.deepEqual(readdirSync(scratch), [], 'a target that answers not: the scratch folder made, then kept empty');
        writeFileSync(join(scratch, 'an operator\'s file'), 'kept');
        assert.equal(refusal(await run(['data', '--scratch', scratch, '--to', 'latest'], env)), `${scratch} is not empty`);
        assert.equal(readFileSync(join(scratch, 'an operator\'s file'), 'utf8'), 'kept', 'a folder it did not make is left as it was');
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('the folder\'s restore says the seconds it took, to the tenth', async (t) => {
    const root = rootOf();
    const { recipient } = keys(root);
    const place = folderPlace(join(root, 'place'), '');
    const instance = join(root, 'instance');
    const said: string[] = [];
    const write = process.stdout.write;
    try {
        mkdirSync(join(instance, 'secrets'), { recursive: true });
        writeFileSync(join(instance, 'secrets', 'ticket-key'), 'TEST old ticket key\n', { mode: 0o600 });
        await folderCopy(place, recipient, tarOf(instance, ['secrets']), '2026-12-17T10:00:00Z');
        t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-18T12:00:00Z') });
        // The restore's own lines alone are taken: what the test runner sends the same way meanwhile passes on to it.
        process.stdout.write = ((chunk: string | Uint8Array, ...rest: unknown[]) => (typeof chunk === 'string' && chunk.startsWith('{"severity":')
            ? said.push(chunk) > 0 : Reflect.apply(write, process.stdout, [chunk, ...rest]))) as typeof process.stdout.write;
        const restoring = restoreMain(['folder', '--into', join(root, 'restored'), '--to', 'latest'], { [NAMES.place]: join(root, 'place'), [NAMES.key]: join(root, 'key') });
        t.mock.timers.tick(1250);
        assert.equal(await restoring, 0);
        assert.equal(JSON.parse(said.at(-1) as string).seconds, 1.3);
    } finally {
        process.stdout.write = write;
        place.close();
        rmSync(root, { recursive: true, force: true });
    }
});

test('a copy tar refuses: the restore says the first four lines of tar\'s words, of their first 2000 characters, and reads the copy no further; no tar on the host: its line, no crash', async () => {
    const root = rootOf();
    const { recipient } = keys(root);
    const place = folderPlace(join(root, 'place'), '');
    const path = process.env['PATH'] ?? '';
    try {
        // Some megabytes, the copy's very last byte altered: read to its end, the copy is refused.
        const name = await folderCopy(place, recipient, randomBytes(3 << 20), '2026-12-17T10:00:00Z');
        const file = join(root, 'place', name, 'data');
        const copy = readFileSync(file);
        copy[copy.length - 1] = (copy[copy.length - 1] as number) ^ 1;
        writeFileSync(file, copy);
        const env = { [NAMES.place]: join(root, 'place'), [NAMES.key]: join(root, 'key') };
        // A tar that reads nothing: it says its words and ends.
        mkdirSync(join(root, 'bin'));
        writeFileSync(join(root, 'bin', 'tar'), `#!/bin/sh\ncat "${join(root, 'words')}" >&2\nexit 2\n`, { mode: 0o700 });
        process.env['PATH'] = `${join(root, 'bin')}:${path}`;
        writeFileSync(join(root, 'words'), 'tar: TEST the first\ntar: TEST the second\ntar: TEST the third\ntar: TEST the fourth\ntar: TEST its summary\n');
        assert.equal(refusal(await run(['folder', '--into', join(root, 'a'), '--to', 'latest'], env)),
            'tar refused the copy: tar: TEST the first | tar: TEST the second | tar: TEST the third | tar: TEST the fourth');
        const long = `tar: TEST ${'0123456789'.repeat(300)}`;
        writeFileSync(join(root, 'words'), `${long}\ntar: TEST its summary\n`);
        assert.equal(refusal(await run(['folder', '--into', join(root, 'b'), '--to', 'latest'], env)), `tar refused the copy: ${long.slice(0, 2000)}`.slice(0, 300));
        process.env['PATH'] = path;
        mkdirSync(join(root, 'none'));
        const ran = spawnSync(process.execPath, [join(import.meta.dirname, 'main.ts'), 'restore', 'folder', '--into', join(root, 'c'), '--to', 'latest'],
            { env: { ...process.env, ...env, PATH: join(root, 'none') } });
        assert.deepEqual([ran.status, JSON.parse(ran.stdout.toString())], [1, { severity: 'ERROR', event: 'copies_restore_failed', why: 'tar refused the copy: ' }]);
    } finally {
        process.env['PATH'] = path;
        place.close();
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson a copy tar refuses past its warnings -- GNU tar\'s for a keyword it does not know, one an entry of a copy made on a Mac; GNU tar\'s and bsdtar\'s for the leading part taken off a name --: the restore says the cause, past any number of them; a line in like words that says a cause kept', async () => {
    const root = rootOf();
    const { recipient } = keys(root);
    const place = folderPlace(join(root, 'place'), '');
    const path = process.env['PATH'] ?? '';
    try {
        await folderCopy(place, recipient, randomBytes(4096), '2026-12-17T10:00:00Z');
        const env = { [NAMES.place]: join(root, 'place'), [NAMES.key]: join(root, 'key') };
        // A tar that reads nothing: it says its words, then a last line in two writes apart with no line end, and ends.
        mkdirSync(join(root, 'bin'));
        writeFileSync(join(root, 'bin', 'tar'), `#!/bin/sh\ncat "${join(root, 'words')}" >&2\nprintf 'tar: Exiting with failure' >&2\nsleep 0.2\n`
            + `printf ' status due to previous errors' >&2\nexit 2\n`, { mode: 0o700 });
        process.env['PATH'] = `${join(root, 'bin')}:${path}`;
        // GNU tar's for as many entries of a copy made on a Mac: thirty before the cause, past the 2000 characters a refusal reads, ten after,
        // and one in its older quotes.
        const keywords = Array.from({ length: 40 }, (_, i) => `tar: Ignoring unknown extended header keyword 'LIBARCHIVE.xattr.com.example.test${i}'`);
        const cause = 'tar: secrets/ticket-key: Cannot open: No space left on device';
        writeFileSync(join(root, 'words'), [...keywords.slice(0, 30), 'tar: Ignoring unknown extended header keyword `SCHILY.fflags\'',
            'tar: Removing leading `/\' from member names', 'tar: Removing leading `../\' from hard link targets', 'tar: Removing leading \'/\' from member names',
            cause, ...keywords.slice(30), ''].join('\n'));
        assert.equal(refusal(await run(['folder', '--into', join(root, 'a'), '--to', 'latest'], env)),
            `tar refused the copy: ${cause} | tar: Exiting with failure status due to previous errors`);
        // Like words that say a cause: bsdtar's for pax records it cannot read, a warning of its library's that ends it badly (1, here),
        // and two entries' refused, of names that read as the warnings.
        const like = ['tar: Ignoring malformed pax extended attributes', 'tar: Removing leading x from member names: Cannot open: No space left on device',
            'tar: Ignoring unknown extended header keyword \'a/../b: Member name contains \'..\''];
        writeFileSync(join(root, 'words'), [...like, ''].join('\n'));
        assert.equal(refusal(await run(['folder', '--into', join(root, 'b'), '--to', 'latest'], env)),
            `tar refused the copy: ${[...like, 'tar: Exiting with failure status due to previous errors'].join(' | ')}`);
    } finally {
        process.env['PATH'] = path;
        place.close();
        rmSync(root, { recursive: true, force: true });
    }
});

/** An archive's entry as a lesson writes it: a ustar header of its name, mode, size, type and link, then its bytes and their padding. */
const entryOf = (name: string, data: string, type = '0', link = ''): Buffer => {
    const header = Buffer.alloc(512);
    header.write(name, 0, 100, 'utf8');
    header.write(type === '5' ? '0000700\0' : '0000600\0', 100);
    header.write('0000000\0', 108);
    header.write('0000000\0', 116);
    header.write(`${Buffer.byteLength(data).toString(8).padStart(11, '0')}\0`, 124);
    header.write('15131232120\0', 136);
    header.write(type, 156, 'latin1');
    header.write(link, 157, 100, 'utf8');
    header.write('ustar\u000000', 257);
    let sum = 0;
    for (let i = 0; i < 512; i += 1) sum += i >= 148 && i < 156 ? 32 : header[i] as number;
    header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
    return Buffer.concat([header, Buffer.from(data), Buffer.alloc((512 - (Buffer.byteLength(data) % 512)) % 512)]);
};

/**
 * The environment's variables the lesson below sets and puts back: those that name a locale or a language for messages, as the C library
 * and gettext read them, and GNU tar's options.
 */
const tarSettings = (): string[] => Object.keys(process.env).filter((name) => name === 'LANG' || name === 'LANGUAGE' || name.startsWith('LC_') || name === 'TAR_OPTIONS');

test('@lesson a copy tar refuses -- a hard link to an absolute path, a name that leaves the folder, a write through a link it made --: the restore says the entry tar refused, as GNU tar and bsdtar both name it, in the same words where the environment names no locale or one of another language, or gives tar an option that would let the copy through, nothing written outside; the plan reads it all the same', async () => {
    const root = rootOf();
    const { recipient } = keys(root);
    const place = folderPlace(join(root, 'place'), '');
    const env = { [NAMES.place]: join(root, 'place'), [NAMES.key]: join(root, 'key') };
    const outside = join(root, 'outside');
    const path = process.env['PATH'] ?? '';
    const settings = tarSettings().map((name) => [name, process.env[name] as string] as const);
    try {
        mkdirSync(join(outside, 'folder'), { recursive: true });
        writeFileSync(join(outside, 'sentinel'), 'TEST sentinel\n');
        await wholeCopy(place, recipient, join(root, 'place'), '7001', '2026-12-01T00:00:00Z', '2026-12-01T00:10:00Z');
        const key = entryOf('secrets/ticket-key', 'TEST old ticket key\n');
        // Each archive, and what both tars name in their first lines (GNU tar's messages, bsdtar's here): the entry refused, and for a
        // name with `..` their words for it, GNU tar's "Member name contains '..'" and bsdtar's "Path contains '..'".
        const cases: Array<[string, Buffer[], string[]]> = [
            ['a hard link to an absolute path', [entryOf('secrets/', '', '5'), entryOf('secrets/ticket-key', '', '1', join(outside, 'sentinel'))], ['secrets/ticket-key']],
            ['a name that leaves the folder', [key, entryOf('../escape', 'TEST escaped\n')], ['../escape', 'contains \'..\'']],
            ['a write through a link it made', [key, entryOf('out', '', '2', join(outside, 'folder')), entryOf('out/evil', 'TEST through the link\n')], ['out/evil']],
        ];
        for (const [i, [, entries]] of cases.entries()) await folderCopy(place, recipient, Buffer.concat([...entries, Buffer.alloc(1024)]), `2026-12-1${i}T10:00:00Z`);
        // The host's tar, the words of TAR_OPTIONS before its arguments as GNU tar puts them, its words for `..` said in another language
        // where its locale names one, as gettext reads it -- LC_ALL, else LC_MESSAGES, else LANG, else the system's own, French here, as
        // GNU gettext takes it on a Mac (gl_locale_name_default), and LANGUAGE before them but in the C locale --: a double for a GNU tar
        // whose messages are installed in that language, which this host may not have; its runs counted.
        const real = spawnSync('/bin/sh', ['-c', 'command -v tar']).stdout.toString().trim();
        const said = join(root, 'said');
        const ran = join(root, 'ran');
        writeFileSync(ran, '');
        mkdirSync(join(root, 'bin'));
        writeFileSync(join(root, 'bin', 'tar'), ['#!/bin/sh', 'set -f', `printf x >>"${ran}"`, `"${real}" $TAR_OPTIONS "$@" 2>"${said}"`, 'code=$?',
            'locale=${LC_ALL:-${LC_MESSAGES:-${LANG:-fr_FR.UTF-8}}}',
            `case $locale in C|POSIX) cat "${said}" >&2 ;; *) sed "s/contains '\\.\\.'/TEST its words in \${LANGUAGE:-$locale}/" "${said}" >&2 ;; esac`,
            'exit $code', ''].join('\n'), { mode: 0o700 });
        process.env['PATH'] = `${join(root, 'bin')}:${path}`;
        // The third gives tar `-P`, GNU tar's --absolute-names, which bsdtar reads the same: taken, it would let each copy through.
        const environments: Array<[string, Record<string, string>]> = [['no locale', {}],
            ['another language', { LC_ALL: 'de_DE.UTF-8', LC_MESSAGES: 'de_DE.UTF-8', LANG: 'de_DE.UTF-8', LANGUAGE: 'de' }],
            ['an option of tar\'s own', { TAR_OPTIONS: '-P' }]];
        const runs = (): number => readFileSync(ran, 'utf8').length;
        const seen: unknown[] = [];
        for (const [e, [language, setting]] of environments.entries()) {
            for (const name of tarSettings()) delete process.env[name];
            Object.assign(process.env, setting);
            for (const [i, [label, , named]] of cases.entries()) {
                const at = `2026-12-1${i}T10:00:00Z`;
                const plan = await run(['plan', '--to', at], env);
                const into = join(root, `restored-${e}-${i}`);
                const before = runs();
                const why = String(refusal(await run(['folder', '--into', into, '--to', at], env)));
                seen.push([language, label, plan.code, plan.lines[1]?.['predecessor'],
                    why.startsWith('tar refused the copy: ') && named.every((part) => why.includes(part)) ? 'named' : why, existsSync(into),
                    `${runs() - before} run of the tar first on PATH`]);
            }
        }
        assert.deepEqual(seen, environments.flatMap(([language]) => cases.map(([label]) => [language, label, 0, [], 'named', false, '1 run of the tar first on PATH'])));
        assert.deepEqual([readdirSync(outside).sort(), readdirSync(join(outside, 'folder')), readFileSync(join(outside, 'sentinel'), 'utf8'),
            readdirSync(root).filter((n) => n.includes('restoring') || n === 'escape')], [['folder', 'sentinel'], [], 'TEST sentinel\n', []], 'nothing written outside the target');
    } finally {
        process.env['PATH'] = path;
        for (const name of tarSettings()) delete process.env[name];
        for (const [name, value] of settings) process.env[name] = value;
        place.close();
        rmSync(root, { recursive: true, force: true });
    }
});

test('the whole copy\'s archive gone before the restore: its record alone no copy done, the whole restore says so', async () => {
    const root = rootOf();
    const { recipient } = keys(root);
    const place = folderPlace(join(root, 'place'), '');
    try {
        const name = await wholeCopy(place, recipient, join(root, 'place'), '7001', '2026-12-10T00:00:00Z', '2026-12-10T00:10:00Z');
        const env = { [NAMES.place]: join(root, 'place'), [NAMES.key]: join(root, 'key') };
        await place.remove(`${name}/data`);
        assert.equal(refusal(await run(['whole', '--into', join(root, 'restored'), '--to', 'latest'], env)), 'the place holds no whole copy done before the point');
    } finally {
        place.close();
        rmSync(root, { recursive: true, force: true });
    }
});

test('a whole copy\'s archive taken away between the list and its read, as a prune beside the restore takes it: the whole restore says it is gone', async () => {
    const root = rootOf();
    const { recipient } = keys(root);
    const double = await s3Double({ bucket: 'copies', region: 'test-1', credentials: { accessKeyId: 'TESTKEY', secretAccessKey: 'TESTSECRET', sessionToken: null } });
    try {
        writeFileSync(join(root, 'credentials'), '[default]\naws_access_key_id = TESTKEY\naws_secret_access_key = TESTSECRET\n', { mode: 0o600 });
        writeFileSync(join(root, 'ca'), double.ca);
        const env = { [NAMES.place]: 's3://copies/', [NAMES.endpoint]: double.endpoint.toString(), [NAMES.region]: 'test-1', [NAMES.pathStyle]: 'true',
            [NAMES.credentials]: join(root, 'credentials'), [NAMES.ca]: join(root, 'ca'), [NAMES.key]: join(root, 'key') };
        const place = placeOf(env);
        try {
            const { name } = await copyWhole(place, recipient, { series: '7001', firstLog: '000000010000000000000001', tar: sourceOf(Buffer.from('x')),
                ended: Promise.resolve({ ok: true, why: '', points: {} }), stop() {} }, new Date('2026-12-10T00:00:00Z'), () => new Date('2026-12-10T00:10:00Z'));
            // Once the store has answered the list of the series' whole copies, the archive of the one chosen is taken away.
            const push = double.asked.push.bind(double.asked);
            double.asked.push = (...asked) => {
                if (asked.some((a) => a.query.includes('list-type=2') && decodeURIComponent(a.query).includes('prefix=7001/base/'))) setImmediate(() => double.objects.delete(`${name}/data`));
                return push(...asked);
            };
            assert.equal(refusal(await run(['whole', '--into', join(root, 'restored'), '--to', 'latest'], env)), 'the whole copy\'s archive is gone');
        } finally {
            place.close();
        }
    } finally {
        await double.close();
        rmSync(root, { recursive: true, force: true });
    }
});

test('a copy taken away between the list and its read, as a prune beside the restore takes it: the folder\'s restore says it is gone, its connections to the store closed', async (t) => {
    const root = rootOf();
    keys(root);
    const double = await s3Double({ bucket: 'copies', region: 'test-1', credentials: { accessKeyId: 'TESTKEY', secretAccessKey: 'TESTSECRET', sessionToken: null } });
    const connections = t.mock.method(Agent.prototype, 'createConnection');
    try {
        writeFileSync(join(root, 'credentials'), '[default]\naws_access_key_id = TESTKEY\naws_secret_access_key = TESTSECRET\n', { mode: 0o600 });
        writeFileSync(join(root, 'ca'), double.ca);
        const name = 'folder/20261217T100000Z';
        double.objects.set(name, { body: Buffer.from('TEST a copy'), modifiedAt: new Date().toISOString() });
        // Once the store has answered the list, the copy is taken away: the restore's read of it finds none.
        const push = double.asked.push.bind(double.asked);
        double.asked.push = (...asked) => {
            if (asked.some((a) => a.query.includes('list-type=2'))) setImmediate(() => double.objects.delete(name));
            return push(...asked);
        };
        const env = { [NAMES.place]: 's3://copies/', [NAMES.endpoint]: double.endpoint.toString(), [NAMES.region]: 'test-1', [NAMES.pathStyle]: 'true',
            [NAMES.credentials]: join(root, 'credentials'), [NAMES.ca]: join(root, 'ca'), [NAMES.key]: join(root, 'key') };
        assert.equal(refusal(await run(['folder', '--into', join(root, 'restored'), '--to', 'latest'], env)), 'the folder\'s copy is gone');
        assert.ok(connections.mock.calls.length > 0 && connections.mock.calls.every((c) => c.result?.destroyed === true), 'its connections to the store closed');
    } finally {
        await double.close();
        rmSync(root, { recursive: true, force: true });
    }
});
