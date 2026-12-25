// The copies (copies.ts, main.ts's turn): a log file archived once, sealed and compressed, and fetched back whole; a whole copy recorded
// done only once its source ended well; the installation's folder copied from its tar, named by its millisecond and version, less what
// the settings name, what its kustomizations give as a key no copy holds and what none holds by content; the days kept, a series' window
// always restorable; the sidecar's turn, a whole copy a day and on each new timeline, its failure said; the timelines' histories archived.
// @lesson -- red where a copy holds a readable byte or is compressed otherwise than at gzip's fastest, where a whole copy is recorded done
// after its source failed or fails before its source has ended, holds its archive past the label's 4 KiB or reads its label past them,
// where whole copies of one start come out of their folders' order, where the folder's copy is not its archive's entries and end, keeps a
// secret the copies keep out however its configuration gives it, copies a form it does not read or leaves out a key of another kind, where
// a series read leaves a descriptor open, where the days kept take away what restores the window's first point or keep a copy past them,
// to the millisecond, or where a timeline's history the place lacks is not archived or a new timeline's whole copy waits for the day.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createPrivateKey, createPublicKey, generateKeyPairSync, generateKeyPairSync as pairOf, randomBytes } from 'node:crypto';
import { linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { MASKER_SECRETS_FORMAT } from '../../services/masker/src/custody/types.ts';
import { guideBlock } from '../deploy/testing/guide.ts';
import { COPIES_KEY_TYPE, identityOf, opened, recipientOf, sourceOf, whole, type Identity } from './age.ts';
import { resolvedIn } from './configuration.ts';
import { FolderRefused, READ_PAST, archiveHistories, archiveLog, copyFolder, copyWhole, fetchLog, folderCopiesOf, heldOutByContent, labelPoints, prune, readCopy, seriesOf, stampOf, timeOfStamp, wholeRecord, wholesOf,
    type WholeSource } from './copies.ts';
import { turn, turnedAnew, waitingOf, wholeDue } from './main.ts';
import { folderPlace, type Held, type Place } from './place.ts';
import { tarEntries } from './tar.ts';

const collect = async <T>(source: AsyncIterable<T>): Promise<T[]> => { const all: T[] = []; for await (const item of source) all.push(item); return all; };

const keys = () => {
    const { privateKey, publicKey } = generateKeyPairSync(COPIES_KEY_TYPE);
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
    return { pem, identity: identityOf(pem), recipient: recipientOf(publicKey.export({ type: 'spki', format: 'pem' }) as string) };
};
const scratch = (): string => mkdtempSync(join(tmpdir(), 'gb-copies-'));
const LOG = '00000001000000000000002A';

test('a log file is archived once, sealed, under its series; fetched back whole; none fetched that the place does not hold', async () => {
    const root = scratch();
    const { identity, recipient } = keys();
    const place = folderPlace(join(root, 'place'), 'gb/');
    try {
        const wal = Buffer.concat([Buffer.from('the canary\'s words in the log '), Buffer.alloc(1 << 20, 7)]);
        writeFileSync(join(root, LOG), wal);
        assert.equal(await archiveLog(place, recipient, '7001', join(root, LOG), LOG), 'archived');
        assert.equal(await archiveLog(place, recipient, '7001', join(root, LOG), LOG), 'held');
        const stored = readFileSync(join(root, 'place', 'gb', '7001', 'wal', LOG));
        assert.equal(stored.includes('canary'), false);
        assert.ok(stored.length < wal.length / 10, 'compressed before it is sealed');
        assert.equal(await fetchLog(place, identity, '7001', LOG, join(root, 'back')), true);
        assert.deepEqual(readFileSync(join(root, 'back')), wal);
        assert.equal(await fetchLog(place, identity, '7001', '00000001000000000000002B', join(root, 'none')), false);
        await assert.rejects(fetchLog(place, keys().identity, '7001', LOG, join(root, 'other')), /recipient/);
        await assert.rejects(archiveLog(place, recipient, '7001', join(root, LOG), '../escape'), /no log file/);
        for (const name of ['00000002.history', `${LOG}.partial`, `${LOG}.00000028.backup`]) assert.equal(await archiveLog(place, recipient, '7001', join(root, LOG), name), 'archived');
    } finally {
        place.close();
        rmSync(root, { recursive: true, force: true });
    }
});

const label = 'START WAL LOCATION: 0/2A000028 (file 00000001000000000000002A)\nCHECKPOINT LOCATION: 0/2A000080\nSTART TIMELINE: 1\n';
const source = (ok: boolean, tar: AsyncIterable<Buffer>): WholeSource & { stopped: boolean } => {
    const s = { series: '7001', firstLog: LOG, tar, stopped: false, ended: Promise.resolve({ ok, why: ok ? '' : 'pg_basebackup ended 1', points: {} }), stop() { s.stopped = true; } };
    return s;
};

test('a whole copy is recorded done once its source ended well, with its start read from its label; never where the source failed', async () => {
    const root = scratch();
    const { identity, recipient } = keys();
    const place = folderPlace(root, '');
    try {
        const started = new Date('2026-12-18T10:00:00Z');
        const done = await copyWhole(place, recipient, source(true, sourceOf(Buffer.from(label.padEnd(9000, '.')))), started, () => new Date('2026-12-18T10:05:00Z'));
        assert.equal(done.name, `7001/base/20261218T100000Z-${LOG}`);
        assert.deepEqual(done.points, { start: '0/2A000028', startLog: LOG, timeline: '1' });
        const record = await wholeRecord(place, identity, done.name);
        assert.equal(record?.['finishedAt'], '2026-12-18T10:05:00.000Z');
        assert.deepEqual(Buffer.concat(await collect(await readCopy(place, identity, `${done.name}/data`) as AsyncIterable<Buffer>)), Buffer.from(label.padEnd(9000, '.')));
        await assert.rejects(copyWhole(place, recipient, source(false, sourceOf(Buffer.from('half'))), new Date('2026-12-19T10:00:00Z'), () => new Date()), /ended badly/);
        assert.deepEqual(wholesOf(await place.list('')).map((w) => [w.stamp, w.done]), [['20261218T100000Z', true], ['20261219T100000Z', false]]);
        const broken = { ...place, putStream: async () => { throw new Error('the place is full'); } } satisfies Place;
        const failing = source(true, sourceOf(Buffer.from('x')));
        await assert.rejects(copyWhole(broken, recipient, failing, new Date(), () => new Date()), /full/);
        assert.equal(failing.stopped, true, 'the source stopped');
    } finally {
        place.close();
        rmSync(root, { recursive: true, force: true });
    }
});

/** The database's image as a kustomization names it, its tag the folder's copy's version. */
const IMAGES = 'images:\n  - { name: genesysbrain/database, newName: localhost/genesysbrain/database, newTag: TESTv1 }\n';

test('the folder\'s copy holds the installation\'s files as its tar gave them, less those named and those no copy holds by content', async () => {
    const root = scratch();
    const { pem, identity, recipient } = keys();
    const place = folderPlace(join(root, 'place'), '');
    const folder = join(root, 'instance');
    const file = (path: string, text: string | Buffer): void => { mkdirSync(join(folder, path, '..'), { recursive: true }); writeFileSync(join(folder, path), text, { mode: 0o600 }); };
    try {
        const tls = pairOf('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
        file('kustomization.yaml', `resources: [../genesysbrain/deploy/kubernetes]\nsecretGenerator:\n  - name: masker-given\n    files:\n`
            + `      - release-key=./secrets/release-key   # the release's own key\n${IMAGES}`);
        file('secrets/model-key', 'TEST provider key\n');
        file('secrets/release-key', 'TEST release provider key\n');
        file('backup/old-model-key', 'TEST provider key\n');
        linkSync(join(folder, 'secrets', 'model-key'), join(folder, 'secrets', 'chat-key'));
        file('secrets/ticket-key', 'TEST ticket key\n');
        // The owner key: 32 random bytes, base64url, which names each row's owner; a byte of it changed would name another.
        const ownerKey = Buffer.from(`${randomBytes(32).toString('base64url')}\n`);
        file('secrets/owner-key', ownerKey);
        file('secrets/channel/core.key', tls);
        file('secrets/masker/test-secrets.json', JSON.stringify({ format: MASKER_SECRETS_FORMAT, keys: {} }));
        file('secrets/masker/test-backup.jwe', 'eyJhbGciOiJFQ0RILUVTIn0..TEST.backup.tag\n');
        file('recovery/test-recovery-key.json', JSON.stringify({ note: 'TEST', jwk: { kty: 'EC', crv: 'P-256', x: 'a', y: 'b', d: 'c' } }));
        file('copies/copies-key', pem);
        file(`deep/${'a'.repeat(120)}/long-named-file`, 'kept whole under a long name\n');
        const tar = spawnSync('tar', ['-c', '-f', '-', '-C', folder, '.'], { maxBuffer: 1 << 26, env: { ...process.env, COPYFILE_DISABLE: '1' } });
        assert.equal(tar.status, 0);
        const at = new Date('2026-12-18T11:00:00Z');
        const done = await copyFolder(place, recipient, sourceOf(tar.stdout), ['secrets/model-key'], at);
        assert.deepEqual([done.name, done.version], ['folder/20261218T110000.000Z-TESTv1', 'TESTv1']);
        // The provider's key under the name the kustomization gives it too, a hard link to it whichever the archive wrote first, a copy of it.
        assert.deepEqual(done.leftOut.map((l) => [l.path, l.why]).sort(), [
            ['backup/old-model-key', 'the bytes of a file left out'],
            ['copies/copies-key', 'the copies\' key'], ['recovery/test-recovery-key.json', 'a private key in JWK'],
            ['secrets/chat-key', 'a link to or from a file left out'],
            ['secrets/masker/test-secrets.json', 'the masker\'s secrets document'], ['secrets/model-key', 'named by the settings'],
            ['secrets/release-key', 'the model provider\'s key, as the kustomization gives it']]);
        const stored = readFileSync(join(root, 'place', done.name, 'data'));
        for (const word of ['TEST', 'ticket', 'resources']) assert.equal(stored.includes(word), false, word);
        // Its record, put after its archive, sealed: what a restore reads before it opens the archive.
        assert.deepEqual(await wholeRecord(place, identity, done.name), { format: 'gbcopies/1', kind: 'folder', at: at.toISOString(), version: 'TESTv1',
            kustomization: 'kustomization.yaml', leftOut: done.leftOut, outside: ['../genesysbrain/deploy/kubernetes'], entries: done.entries, bytes: done.bytes });
        assert.equal(readFileSync(join(root, 'place', done.name, 'done')).includes('TESTv1'), false, 'sealed');
        const back = new Map<string, Buffer>();
        for await (const entry of tarEntries(await readCopy(place, identity, `${done.name}/data`) as AsyncIterable<Buffer>, 1 << 20)) if (entry.type === '0') back.set(entry.path, entry.data);
        assert.deepEqual([...back.keys()].sort(), ['deep/' + 'a'.repeat(120) + '/long-named-file', 'kustomization.yaml', 'secrets/channel/core.key', 'secrets/masker/test-backup.jwe',
            'secrets/owner-key', 'secrets/ticket-key']);
        assert.equal(back.get('secrets/channel/core.key')?.toString(), tls);
        assert.deepEqual(back.get('secrets/owner-key'), ownerKey, 'the owner key byte for byte');
        const extracted = join(root, 'extracted');
        mkdirSync(extracted);
        const untar = spawnSync('tar', ['-x', '-f', '-', '-C', extracted], { input: Buffer.concat(await collect(await readCopy(place, identity, `${done.name}/data`) as AsyncIterable<Buffer>)) });
        assert.equal(untar.status, 0, `no link left to a file left out: ${untar.stderr.toString()}`);
        assert.equal(readFileSync(join(extracted, 'secrets', 'ticket-key'), 'utf8'), 'TEST ticket key\n');
        assert.deepEqual(readFileSync(join(extracted, 'secrets', 'owner-key')), ownerKey);
        const all = spawnSync('tar', ['-c', '-f', '-', '-C', folder, 'kustomization.yaml', 'secrets/model-key', 'secrets/release-key']).stdout;
        await assert.rejects(copyFolder(place, recipient, sourceOf(all), ['kustomization.yaml', 'secrets'], new Date()), /holds nothing/);
    } finally {
        place.close();
        rmSync(root, { recursive: true, force: true });
    }
});

test('what no copy holds by content: the secrets document by its format, any private JWK however deep, the copies\' own key alone', () => {
    const { pem, recipient } = keys();
    assert.equal(MASKER_SECRETS_FORMAT, 'gbsecrets/1');
    assert.equal(heldOutByContent(Buffer.from(`  {"format": "${MASKER_SECRETS_FORMAT}"}`), recipient), 'the masker\'s secrets document');
    assert.equal(heldOutByContent(Buffer.from('{"a":[{"b":{"kty":"OKP","d":"x"}}]}'), recipient), 'a private key in JWK');
    assert.equal(heldOutByContent(Buffer.from('{"kty":"EC","x":"public alone"}'), recipient), null);
    assert.equal(heldOutByContent(Buffer.from(`note\n${pem}`), recipient), 'the copies\' key');
    assert.equal(heldOutByContent(Buffer.from(keys().pem), recipient), null, 'another key of the kind: the installation\'s, kept');
    assert.equal(heldOutByContent(Buffer.from('{not json'), recipient), null);
});

test('@lesson what no copy holds by content, in each form it is written: a mark before JSON, an array, a key in a JSON string, a YAML block, DER', () => {
    const { pem, recipient } = keys();
    const der = createPrivateKey(pem).export({ type: 'pkcs8', format: 'der' });
    const held = (text: string | Buffer): string | null => heldOutByContent(Buffer.from(text), recipient);
    const jwk = '{"kty":"OKP","crv":"X25519","x":"a","d":"b"}';
    assert.deepEqual([held(`${String.fromCharCode(0xfeff)}${jwk}`), held(`[${jwk}]`), held(` [1, {"inner": ${jwk}}]`)], Array(3).fill('a private key in JWK'));
    assert.deepEqual([held(`[{"format": "${MASKER_SECRETS_FORMAT}"}]`), held(`{"kept": {"within": {"format": "${MASKER_SECRETS_FORMAT}"}}}`)], Array(2).fill('the masker\'s secrets document'));
    const yaml = `copies:\n  key: |\n${pem.trim().split('\n').map((line) => `    ${line}`).join('\n')}\n`;
    assert.deepEqual([held(JSON.stringify({ key: pem })), held(yaml), held(pem.replace(/\n/g, '\r\n')), held(der), held(Buffer.concat([Buffer.from('before'), der, Buffer.from('after')]))],
        Array(5).fill('the copies\' key'));
    const other = createPrivateKey(keys().pem).export({ type: 'pkcs8', format: 'der' });
    assert.deepEqual([held(other), held(JSON.stringify({ key: keys().pem })), held('"a JSON string"'), held('42'), held(der.subarray(0, 40))], [null, null, null, null, null]);
    assert.equal(held(Buffer.concat([other, der])), 'the copies\' key', 'its DER after another key\'s of the kind');
    // The secrets document and a private JWK inside another document: a JSON string, a Secret's YAML block.
    const secrets = JSON.stringify({ format: MASKER_SECRETS_FORMAT, keys: {} });
    const recovery = JSON.stringify({ kty: 'EC', crv: 'P-256', x: 'a', y: 'b', d: 'abcdefghijklmnopqrstuvwxyz012345' });
    assert.deepEqual([held(JSON.stringify({ given: secrets })), held(`kind: Secret\nstringData:\n  test-secrets.json: |\n    ${secrets}\n`)], Array(2).fill('the masker\'s secrets document'));
    assert.deepEqual([held(JSON.stringify({ given: recovery })), held(`stringData:\n  key: |\n    kty: EC\n    d: abcdefghijklmnopqrstuvwxyz012345\n`)], Array(2).fill('a private key in JWK'));
    assert.deepEqual([held(JSON.stringify({ given: JSON.stringify({ kty: 'EC', x: 'a', y: 'b' }) })), held('format: gbsecrets/10\n'), held('kty: EC\nd: short\n'),
        held('stringData:\n  key: |\n    d: abcdefghijklmnopqrstuvwxyz012345\n')], [null, null, null, null]);
});

/** An archive's entry as a lesson writes it, in the order it gives: a ustar header of its name, size, type and link, its bytes, their padding. */
const headerOf = (name: string, size: number, type: string, link = ''): Buffer => {
    const b = Buffer.alloc(512);
    b.write(name, 0, 100, 'utf8');
    b.write(link, 157, 100, 'utf8');
    b.write('0000600\0', 100);
    b.write(`${size.toString(8).padStart(11, '0')}\0`, 124);
    b.write('15131232120\0', 136);
    b.write(type, 156, 'latin1');
    b.write('ustar\u000000', 257);
    let sum = 0;
    for (let i = 0; i < 512; i += 1) sum += i >= 148 && i < 156 ? 32 : b[i]!;
    b.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
    return b;
};
const entryOf = (name: string, data: string, type: string, link = ''): Buffer => Buffer.concat([headerOf(name, Buffer.byteLength(data), type, link), Buffer.from(data), Buffer.alloc((512 - (Buffer.byteLength(data) % 512)) % 512)]);

test('@lesson an entry of any kind is read for what no copy holds, not a file\'s alone: a contiguous file holding the copies\' key is left out', async () => {
    const { pem, recipient } = keys();
    const place = memoryPlace([]);
    const tar = Buffer.concat([entryOf('kustomization.yaml', IMAGES, '0'), entryOf('a.env', 'A=1\n', '0'), entryOf('copies/contiguous-key', pem, '7'), Buffer.alloc(1024)]);
    const done = await copyFolder(place, recipient, sourceOf(tar), [], new Date('2026-12-18T11:00:00Z'));
    assert.deepEqual([done.entries, done.leftOut], [2, [{ path: 'copies/contiguous-key', why: 'the copies\' key' }]]);
});

test('@lesson the folder\'s copy: its kustomization found by its name after other files, a file of one byte and its copy left out, its archive\'s entries refused a byte past the bound', async () => {
    const { recipient } = keys();
    const place = memoryPlace([]);
    const tar = Buffer.concat([entryOf('a.env', 'A=1\n', '0'), entryOf('kustomization.yaml', `secretGenerator:\n  - name: core-given\n    files:\n      - model-key=keys/provider\n${IMAGES}`, '0'),
        entryOf('keys/provider', 'TEST provider key\n', '0'), entryOf('flag', 'x', '0'), entryOf('copy-of-flag', 'x', '0'), Buffer.alloc(1024)]);
    const at = new Date('2026-12-18T11:00:00Z');
    const done = await copyFolder(place, recipient, sourceOf(tar), ['flag'], at);
    assert.deepEqual(done.leftOut, [{ path: 'keys/provider', why: 'the model provider\'s key, as the kustomization gives it' },
        { path: 'flag', why: 'named by the settings' }, { path: 'copy-of-flag', why: 'the bytes of a file left out' }]);
    const size = (await collect(tarEntries(sourceOf(tar), 1 << 20))).reduce((n, e) => n + e.blocks.length, 0);
    assert.equal((await copyFolder(place, recipient, sourceOf(tar), [], at, size)).entries, 4, 'all but the provider\'s key, at the bound');
    await assert.rejects(copyFolder(place, recipient, sourceOf(tar), [], at, size - 1), /past its bound/);
});

test('@lesson the folder\'s copy follows the symbolic links of a name it leaves out: a key\'s file, a folder of keys, the kustomization itself, a link or a hard link; a link that leaves the folder reaches nothing, nor a forty-first in a row', async () => {
    const { recipient } = keys();
    const place = memoryPlace([]);
    const at = new Date('2026-12-18T11:00:00Z');
    const tar = Buffer.concat([entryOf('keys/openai', 'TEST provider key\n', '0'), entryOf('secrets/model-key', '', '2', '../keys/openai'),
        entryOf('real-secrets/release', 'TEST release key\n', '0'), entryOf('given', '', '2', 'real-secrets'),
        entryOf('base/kustomization.yaml', `secretGenerator:\n  - name: core-given\n    files:\n      - release-key=given/release\n${IMAGES}`, '0'),
        entryOf('kustomization.yaml', '', '2', './base/kustomization.yaml'), entryOf('away', '', '2', '../../etc'), entryOf('a.env', 'A=1\n', '0'),
        entryOf('null/notes', 'the operator\'s\n', '0'), Buffer.alloc(1024)]);
    assert.deepEqual((await copyFolder(place, recipient, sourceOf(tar), ['secrets/model-key', 'away/passwd'], at)).leftOut, [
        { path: 'keys/openai', why: 'named by the settings' }, { path: 'secrets/model-key', why: 'named by the settings' },
        { path: 'real-secrets/release', why: 'the model provider\'s key, as the kustomization gives it' }]);
    for (const name of ['Kustomization', 'kustomization.yml']) {
        const other = Buffer.concat([entryOf(name, `secretGenerator:\n  - name: core-given\n    files:\n      - model-key=k\n${IMAGES}`, '0'), entryOf('k', 'TEST provider key\n', '0'), Buffer.alloc(1024)]);
        assert.deepEqual((await copyFolder(place, recipient, sourceOf(other), [], at)).leftOut.map((l) => l.path), ['k'], name);
    }
    const hard = Buffer.concat([entryOf('base.yaml', `secretGenerator:\n  - name: core-given\n    files:\n      - model-key=keys/m\n${IMAGES}`, '0'),
        entryOf('kustomization.yaml', '', '1', 'base.yaml'), entryOf('keys/m', 'TEST provider key\n', '0'), Buffer.alloc(1024)]);
    assert.deepEqual((await copyFolder(place, recipient, sourceOf(hard), [], at)).leftOut, [{ path: 'keys/m', why: 'the model provider\'s key, as the kustomization gives it' }],
        'the kustomization a hard link to another file');
    const links = new Map([['a', 'b/c'], ['b', '../x'], ['loop', 'loop'], ['up', '..'], ['abs', '/etc']]);
    assert.deepEqual(['a/d', 'b/c', 'loop/x', 'up/y', 'abs/z', 'kept/path'].map((p) => resolvedIn(links, p)), [null, null, null, null, null, 'kept/path']);
    assert.deepEqual(resolvedIn(new Map([['s', 'r/./t/'], ['r/t', '../u']]), 's/k'), 'u/k', 'a link through a link, each from its own folder');
    const chain = (n: number): Map<string, string> => new Map(Array.from({ length: n }, (_, i) => [`l${i}`, `l${i + 1}`] as const));
    assert.deepEqual([resolvedIn(chain(40), 'l0/k'), resolvedIn(chain(41), 'l0/k')], ['l40/k', null], 'forty links in a row followed, as Linux follows them, a forty-first not');
});

test('@lesson the folder\'s copy follows a hard link either way: the link to a file left out, and the file a link left out names; a hard link to a file kept, and a symbolic link, kept', async () => {
    const { recipient } = keys();
    const place = memoryPlace([]);
    const at = new Date('2026-12-18T11:00:00Z');
    const fileFirst = Buffer.concat([entryOf('kustomization.yaml', IMAGES, '0'), entryOf('secrets/model-key', 'TEST provider key\n', '0'), entryOf('secrets/chat-key', '', '1', 'secrets/model-key'),
        entryOf('a.env', 'A=1\n', '0'), entryOf('b.env', '', '1', 'a.env'), entryOf('c.env', '', '2', 'secrets/model-key'), Buffer.alloc(1024)]);
    assert.deepEqual((await copyFolder(place, recipient, sourceOf(fileFirst), ['secrets/model-key'], at)).leftOut, [
        { path: 'secrets/model-key', why: 'named by the settings' }, { path: 'secrets/chat-key', why: 'a link to or from a file left out' }]);
    const linkNamed = Buffer.concat([entryOf('kustomization.yaml', IMAGES, '0'), entryOf('secrets/chat-key', 'TEST provider key\n', '0'), entryOf('secrets/model-key', '', '1', 'secrets/chat-key'),
        entryOf('a.env', 'A=1\n', '0'), Buffer.alloc(1024)]);
    assert.deepEqual((await copyFolder(place, recipient, sourceOf(linkNamed), ['secrets/model-key'], at)).leftOut, [
        { path: 'secrets/chat-key', why: 'a link to or from a file left out' }, { path: 'secrets/model-key', why: 'named by the settings' }]);
});

/** A folder's archive as a lesson writes it: its kustomization, `more` and the database's image, then each file of `files`, then its end. */
const archiveOf = (more: string, files: Readonly<Record<string, string>> = {}): Buffer => Buffer.concat([entryOf('kustomization.yaml', `${more}${IMAGES}`, '0'),
    ...Object.entries(files).map(([path, data]) => entryOf(path, data, '0')), Buffer.alloc(1024)]);
const AT = new Date('2026-12-18T11:00:00Z');

/** A place in memory that holds what is put in it, and says what was put, in order. */
function heldPlace(): Place & { readonly puts: string[] } {
    const held = new Map<string, Buffer>();
    const puts: string[] = [];
    return {
        where: 'memory', puts,
        put: async (name, bytes) => { puts.push(name); held.set(name, bytes); },
        putStream: async (name, source) => { const bytes = await whole(source); puts.push(name); held.set(name, bytes); return bytes.length; },
        get: async (name) => (held.has(name) ? sourceOf(held.get(name) as Buffer) : null),
        has: async (name) => held.has(name),
        list: async (prefix) => [...held].filter(([name]) => name.startsWith(prefix)).map(([name, bytes]) => ({ name, bytes: bytes.length, modifiedAt: '' })),
        remove: async (name) => { held.delete(name); },
        close: () => undefined,
    };
}

/** The paths a folder's copy holds, each entry's, read back with the copies' key. */
async function filesIn(place: Place, identity: Identity, name: string): Promise<string[]> {
    const files: string[] = [];
    for await (const entry of tarEntries(await readCopy(place, identity, `${name}/data`) as AsyncIterable<Buffer>, 1 << 20)) files.push(entry.path);
    return files.sort();
}

test('@lesson each form a generator gives a key no copy holds by, alone in a kustomization kustomize would apply: a file keyed by its last name, a key over a quoted path of blanks, a path through `.`, `..` and repeated slashes, the masker\'s secrets document; each left out', async () => {
    const { identity, recipient } = keys();
    const files = { 'nested/model-key': 'TEST provider key 1\n', 'nested/file with space': 'TEST provider key 2\n', 'secrets/alt': 'TEST provider key 3\n',
        'secrets/alt2': 'TEST provider key 4\n', 'keys/document': 'eyJURVNUIjoxfQ\n', 'notes.txt': 'the operator\'s\n' };
    const provider = 'the model provider\'s key, as the kustomization gives it';
    for (const [generator, path, why] of [
        ['secretGenerator:\n  - name: core\n    files:\n      - nested/model-key\n', 'nested/model-key', provider],
        ['secretGenerator:\n  - name: masker\n    files:\n      - "release-key=nested/file with space"\n', 'nested/file with space', provider],
        ['configMapGenerator:\n  - name: given\n    files: [model-key=secrets/./alt]\n', 'secrets/alt', provider],
        ['secretGenerator:\n  - name: core\n    files:\n      - model-key=nested//../secrets//alt2\n', 'secrets/alt2', provider],
        ['secretGenerator:\n  - name: masker\n    files: [secrets=keys/document]\n', 'keys/document', 'the masker\'s secrets document, as the kustomization gives it'],
    ] as const) {
        const place = heldPlace();
        const done = await copyFolder(place, recipient, sourceOf(archiveOf(generator, files)), [], AT);
        assert.deepEqual(done.leftOut, [{ path, why }], path);
        assert.deepEqual(await filesIn(place, identity, done.name), ['kustomization.yaml', ...Object.keys(files).filter((p) => p !== path)].sort(), path);
    }
    const notTheMaskers = await copyFolder(heldPlace(), recipient, sourceOf(archiveOf('configMapGenerator:\n  - name: masker\n    files: [secrets=keys/document]\n', files)), [], AT);
    assert.deepEqual(notTheMaskers.leftOut, [], 'a ConfigMap\'s `secrets`, which the masker reads no document from');
});

test('@lesson the kustomizations the root reaches in the folder, each path from its own folder: a resource\'s folder, a component\'s, an env file giving the key left out whole; each resource or component outside it passed over and listed once, from the folder\'s top', async () => {
    const { identity, recipient } = keys();
    const place = heldPlace();
    const tar = Buffer.concat([
        entryOf('kustomization.yaml', 'resources:\n  - ../genesysbrain/deploy/kubernetes\n  - ./overlay/\n  - base\ncomponents: [parts]\n'
            + `secretGenerator:\n  - { name: core, env: core-provider.env }\n  - { name: front, envs: [front.env] }\n${IMAGES}`, '0'),
        entryOf('base', '', '2', '../genesysbrain/deploy/kubernetes'),
        entryOf('overlay/kustomization.yaml', 'resources: [../../genesysbrain/deploy/kubernetes]\ncomponents: [../../genesysbrain/deploy/copies]\n'
            + 'secretGenerator:\n  - name: core\n    behavior: merge\n    files: [model-key=keys/provider]\n', '0'),
        entryOf('overlay/keys/provider', 'TEST provider key\n', '0'),
        entryOf('keys/provider', 'the operator\'s own file of that name\n', '0'),
        entryOf('parts/kustomization.yaml', 'apiVersion: kustomize.config.k8s.io/v1alpha1\nkind: Component\nconfigMapGenerator:\n  - name: extra\n    envs: [given.env]\n', '0'),
        entryOf('parts/given.env', '# the release\nRELEASE_URL=https://release.test\n  release-key=TEST release key\n', '0'),
        entryOf('core-provider.env', 'model-key=TEST provider key 2\n', '0'),
        entryOf('front.env', 'CORE_HOST=core.test\n', '0'),
        Buffer.alloc(1024)]);
    const done = await copyFolder(place, recipient, sourceOf(tar), [], AT);
    assert.deepEqual(done.leftOut, [{ path: 'overlay/keys/provider', why: 'the model provider\'s key, as the kustomization gives it' },
        { path: 'parts/given.env', why: 'an env file giving the model provider\'s key' }, { path: 'core-provider.env', why: 'an env file giving the model provider\'s key' }]);
    assert.deepEqual(await filesIn(place, identity, done.name), ['base', 'front.env', 'keys/provider', 'kustomization.yaml', 'overlay/kustomization.yaml', 'parts/kustomization.yaml']);
    assert.deepEqual((await wholeRecord(place, identity, done.name))?.['outside'], ['../genesysbrain/deploy/kubernetes', 'base', '../genesysbrain/deploy/copies']);
});

test('@lesson a remote target kustomize fetches, a resource\'s or a component\'s -- a URL, a git repository\'s by its scheme, after a `git::`, SCP-like, GitHub\'s without its scheme, in any case --, passed over and listed as written with those outside the folder', async () => {
    const { identity, recipient } = keys();
    const resources = ['https://example.test/org/repo//deploy?ref=v1', 'git::https://example.test/org/repo//base', 'ssh://git@example.test/org/repo//base',
        'file:///srv/repo//base', '../genesysbrain/deploy/kubernetes', 'HTTPS://example.test/notes.yaml'];
    const components = ['git@example.test:org/repo//parts', 'git@example.test/org/repo/parts', 'github.com/org/repo//parts?ref=v1', 'GitHub.com:org/repo/parts'];
    const listed = (paths: readonly string[]): string => paths.map((path) => `  - ${path}\n`).join('');
    const place = heldPlace();
    const done = await copyFolder(place, recipient, sourceOf(archiveOf(`resources:\n${listed(resources)}components:\n${listed(components)}`, { 'notes.txt': 'the operator\'s\n' })), [], AT);
    assert.deepEqual((await wholeRecord(place, identity, done.name))?.['outside'], [...resources, ...components]);
    assert.deepEqual(await filesIn(place, identity, done.name), ['kustomization.yaml', 'notes.txt']);
});

test('@lesson a generator\'s file outside the folder, by its path, an absolute one, a nested kustomization\'s or a link of the folder\'s, is left out as outside it, from the folder\'s top; a link to it in no copy, a folder\'s link kept', async () => {
    const { identity, recipient } = keys();
    const place = heldPlace();
    const tar = Buffer.concat([
        entryOf('kustomization.yaml', 'resources: [overlay]\nsecretGenerator:\n  - name: core\n    files: [model-key=../secrets/model-key, secrets/release-key]\n'
            + `    env: keys/core.env\nconfigMapGenerator:\n  - name: notes\n    files: [notes=/etc//genesysbrain/./notes.txt]\n${IMAGES}`, '0'),
        entryOf('overlay/kustomization.yaml', 'secretGenerator:\n  - name: masker\n    envs: [../../keys/masker.env]\n', '0'),
        entryOf('secrets/release-key', '', '2', '../../vault/release-key'),
        entryOf('keys', '', '2', '../elsewhere'),
        entryOf('notes.txt', 'the operator\'s notes\n', '0'),
        Buffer.alloc(1024)]);
    const done = await copyFolder(place, recipient, sourceOf(tar), [], AT);
    assert.deepEqual(done.leftOut, ['secrets/release-key', '../secrets/model-key', 'keys/core.env', '/etc/genesysbrain/notes.txt', '../keys/masker.env']
        .map((path) => ({ path, why: 'outside the folder' })));
    assert.deepEqual(await filesIn(place, identity, done.name), ['keys', 'kustomization.yaml', 'notes.txt', 'overlay/kustomization.yaml']);
    const record = await wholeRecord(place, identity, done.name);
    assert.deepEqual([record?.['leftOut'], record?.['outside']], [done.leftOut, []]);
});

/** A kustomization whose generator gives the provider's key from secrets/model-key, the way the guide's example does. */
const GIVEN = 'secretGenerator:\n  - name: core\n    files: [model-key=secrets/model-key]\n';

test('@lesson an entry named with a repeated slash is the file a filesystem resolves: the provider\'s key at `secrets//model-key` left out as its generator gives it', async () => {
    const { identity, recipient } = keys();
    const place = heldPlace();
    const done = await copyFolder(place, recipient, sourceOf(archiveOf(GIVEN, { 'secrets//model-key': 'TEST provider key\n', 'notes.txt': 'the operator\'s\n' })), [], AT);
    assert.deepEqual(done.leftOut, [{ path: 'secrets/model-key', why: 'the model provider\'s key, as the kustomization gives it' }]);
    assert.deepEqual(await filesIn(place, identity, done.name), ['kustomization.yaml', 'notes.txt']);
});

test('@lesson an entry named with a `.` part is the file a filesystem resolves: the provider\'s key at `secrets/./model-key` left out as its generator gives it', async () => {
    const { identity, recipient } = keys();
    const place = heldPlace();
    const done = await copyFolder(place, recipient, sourceOf(archiveOf(GIVEN, { 'secrets/./model-key': 'TEST provider key\n', 'notes.txt': 'the operator\'s\n' })), [], AT);
    assert.deepEqual(done.leftOut, [{ path: 'secrets/model-key', why: 'the model provider\'s key, as the kustomization gives it' }]);
    assert.deepEqual(await filesIn(place, identity, done.name), ['kustomization.yaml', 'notes.txt']);
});

test('@lesson a file a generator names that the archive lacks by that very name refused before anything is put: `Secrets/model-key` for `secrets/model-key`, which a folder that ignores case gives kustomize, and an env file so named', async () => {
    const { recipient } = keys();
    for (const [more, files] of [[GIVEN, { 'Secrets/model-key': 'TESTVALUE\n' }], ['secretGenerator:\n  - { name: core, envs: [core.env] }\n', { 'Core.env': 'model-key=TESTVALUE\n' }]] as const) {
        const place = heldPlace();
        const refused = await copyFolder(place, recipient, sourceOf(archiveOf(more, files)), [], AT).then(() => null, (error: unknown) => error);
        assert.ok(refused instanceof FolderRefused, `${more}: ${String(refused)}`);
        assert.equal(refused.message, 'kustomization.yaml: secretGenerator\'s entry 1 names a file the archive does not hold by that name');
        assert.deepEqual(place.puts, [], `${more}: nothing put`);
    }
});

test('@lesson any other path the folder names that the archive lacks by that very name refused before anything is put, as a generator\'s file is: a resource, a resource\'s folder, a base\'s, a component\'s, a patch\'s file, a strategic merge\'s, a JSON patch\'s, a replacement\'s, a URL as a patch\'s file; a strategic merge\'s text of a form not taken as objects, a path then; a folder of no kustomization refused as one', async () => {
    const { recipient } = keys();
    const secret = 'apiVersion: v1\nkind: Secret\nmetadata:\n  name: core\nstringData:\n  model-key: TESTVALUE\n';
    const overlay = { 'overlay/kustomization.yaml': 'secretGenerator:\n  - name: core\n    files: [model-key]\n', 'overlay/model-key': 'TESTVALUE\n' };
    const neither = (where: string): string => `kustomization.yaml: ${where} names neither a file nor a folder the archive holds by that name`;
    const lacks = (where: string): string => `kustomization.yaml: ${where} names a file the archive does not hold by that name`;
    const merge = (entry: string): string => `patchesStrategicMerge:\n  - ${entry}\n`;
    const replacement = '- source: { kind: ConfigMap, name: notes, fieldPath: data.TESTVALUE }\n  targets:\n    - select: { kind: Secret, name: core }\n      fieldPaths: [data.model-key]\n';
    for (const [more, files, why] of [
        ['resources: [Secret.yaml]\n', { 'secret.yaml': secret }, neither('resources\'s entry 1')],
        ['resources: [../genesysbrain/deploy/kubernetes, Overlay]\n', overlay, neither('resources\'s entry 2')],
        ['bases: [overlay/]\nresources: [./Overlay/]\n', overlay, neither('resources\'s entry 1')],
        ['bases: [Overlay]\n', overlay, neither('bases\'s entry 1')],
        ['components: [Overlay]\n', overlay, neither('components\'s entry 1')],
        ['patches:\n  - path: Patch.yaml\n    target: { kind: Secret, name: core }\n', { 'patch.yaml': `- { op: add, path: /data/model-key, value: ${KEY64} }\n` }, lacks('patches\'s entry 1')],
        [merge('Patch.yaml'), { 'patch.yaml': secret }, lacks('patchesStrategicMerge\'s entry 1')],
        ['patchesJson6902:\n  - { target: { kind: Secret, name: core }, path: Ops.json }\n', { 'ops.json': '[{"op": "add", "path": "/data/model-key", "value": "VEVTVA=="}]' },
            lacks('patchesJson6902\'s entry 1')],
        ['replacements:\n  - path: Replacements.yaml\n', { 'replacements.yaml': replacement }, lacks('replacements\'s entry 1')],
        ['patches:\n  - path: https://example.test/TESTVALUE.yaml\n    target: { kind: Secret, name: core }\n', {}, lacks('patches\'s entry 1')],
        [merge('"--- {apiVersion: v1, kind: Secret, metadata: {name: core}, stringData: {model-key: TESTVALUE}}"'), {}, lacks('patchesStrategicMerge\'s entry 1')],
        [merge('"!!map {apiVersion: v1, kind: Secret, metadata: {name: core}, stringData: {model-key: TESTVALUE}}"'), {}, lacks('patchesStrategicMerge\'s entry 1')],
        [merge('"apiVersion: v1\\rkind: Secret\\rmetadata:\\r  name: core\\rstringData:\\r  model-key: TESTVALUE\\r"'), {}, lacks('patchesStrategicMerge\'s entry 1')],
    ] as const) {
        const place = heldPlace();
        const refused = await copyFolder(place, recipient, sourceOf(archiveOf(more, files)), [], AT).then(() => null, (error: unknown) => error);
        assert.ok(refused instanceof FolderRefused, `${more}: ${String(refused)}`);
        assert.equal(refused.message, why, more);
        assert.deepEqual(place.puts, [], `${more}: nothing put`);
    }
    const empty = Buffer.concat([entryOf('kustomization.yaml', `resources: [overlay]\n${IMAGES}`, '0'), entryOf('overlay/', '', '5'), Buffer.alloc(1024)]);
    await assert.rejects(copyFolder(heldPlace(), recipient, sourceOf(empty), [], AT), (error: unknown) => error instanceof FolderRefused && error.message === 'overlay: no kustomization');
});

test('@lesson an entry whose name leaves the folder, through `..` or from the root, refused before anything is put, by its name alone', async () => {
    const { recipient } = keys();
    for (const name of ['secrets/../secrets/model-key', '../model-key', '/secrets/model-key']) {
        const place = heldPlace();
        const refused = await copyFolder(place, recipient, sourceOf(archiveOf(GIVEN, { [name]: 'TESTVALUE\n' })), [], AT).then(() => null, (error: unknown) => error);
        assert.ok(refused instanceof FolderRefused, `${name}: ${String(refused)}`);
        assert.equal(refused.message, `${name}: an entry's name that leaves the folder`);
        assert.deepEqual(place.puts, [], `${name}: nothing put`);
    }
});

test('@lesson a file of a left-out file\'s bytes left out, blanks and line ends at either end aside: the provider\'s key without its newline, with a CRLF or spaces; a file of blanks alone drags none', async () => {
    const { identity, recipient } = keys();
    const place = heldPlace();
    const files = { 'secrets/model-key': 'TEST provider key\n', 'notes/openai.txt': 'TEST provider key', 'notes/crlf.txt': '\r\nTEST provider key\r\n',
        'notes/spaced.txt': '  TEST provider key \t\n', 'notes/other.txt': 'TEST provider key 2\n', 'blank': ' \n', 'notes/newline.txt': '\n' };
    const done = await copyFolder(place, recipient, sourceOf(archiveOf(GIVEN, files)), ['blank'], AT);
    const bytes = (path: string) => ({ path, why: 'the bytes of a file left out' });
    assert.deepEqual(done.leftOut, [{ path: 'secrets/model-key', why: 'the model provider\'s key, as the kustomization gives it' }, bytes('notes/openai.txt'), bytes('notes/crlf.txt'),
        bytes('notes/spaced.txt'), { path: 'blank', why: 'named by the settings' }]);
    assert.deepEqual(await filesIn(place, identity, done.name), ['kustomization.yaml', 'notes/newline.txt', 'notes/other.txt']);
});

test('@lesson what no copy holds by content read in base64 too, a document\'s value as a Secret\'s `data` holds one: the copies\' key as kubectl writes it, the masker\'s secrets document, a private JWK; in a manifest, a patch\'s operation, a folded block', async () => {
    const { identity, pem, recipient } = keys();
    const held = (text: string): string | null => heldOutByContent(Buffer.from(text), recipient);
    const b64 = (text: string): string => Buffer.from(text).toString('base64');
    const secrets = JSON.stringify({ format: MASKER_SECRETS_FORMAT, keys: {} });
    const identityYaml = `apiVersion: v1\nkind: Secret\nmetadata: { name: identity }\ndata:\n  copies.pem: ${b64(pem)}\n`;
    assert.equal(held(identityYaml), 'the copies\' key');
    assert.equal(held(`- { op: add, path: /data/doc, value: ${b64(secrets)} }\n`), 'the masker\'s secrets document');
    const recovery = JSON.stringify({ kty: 'EC', d: 'abcdefghijklmnopqrstuvwxyz012345' });
    assert.equal(held(JSON.stringify({ kind: 'Secret', data: { recovery: b64(recovery) } }, null, '\t')), 'a private key in JWK', 'JSON indented by tabs, which no YAML reads');
    const url = Buffer.from(JSON.stringify({ format: MASKER_SECRETS_FORMAT, keys: {}, note: '???>>>' })).toString('base64url');
    assert.ok(/[-_]/.test(url));
    assert.equal(held(`doc: ${url}\n`), 'the masker\'s secrets document', 'the alphabet of URLs');
    assert.equal(held(`data:\n  key: >-\n${(b64(pem).match(/.{1,60}/g) ?? []).map((line) => `    ${line}`).join('\n')}\n`), 'the copies\' key');
    assert.equal(held(`data:\n  doc: ${b64(b64(secrets))}\n`), 'the masker\'s secrets document');
    assert.deepEqual([held(`data:\n  copies.pem: ${b64(keys().pem)}\n`), held(`data:\n  note: ${b64('TEST')}\n`), held(`data: [${b64(secrets).slice(4)}]\n`)], [null, null, null]);
    const place = heldPlace();
    const done = await copyFolder(place, recipient, sourceOf(archiveOf('resources: [identity.yaml]\n', { 'identity.yaml': identityYaml, 'notes.txt': 'the operator\'s\n' })), [], AT);
    assert.deepEqual(done.leftOut, [{ path: 'identity.yaml', why: 'the copies\' key' }]);
    assert.deepEqual(await filesIn(place, identity, done.name), ['kustomization.yaml', 'notes.txt']);
});

test('@lesson a manifest the configuration reaches that gives a key no copy holds is left out whole: a resource\'s Secret, a list\'s, a patch\'s file, a strategic merge\'s, a JSON patch\'s operations; one that gives none kept', async () => {
    const { recipient } = keys();
    const files = {
        'secret.yaml': 'apiVersion: v1\nkind: Secret\nmetadata: { name: core }\nstringData:\n  model-key: TEST provider key\n',
        'list.yaml': 'apiVersion: v1\nkind: List\nitems:\n  - { apiVersion: v1, kind: Secret, metadata: { name: other }, data: { release-key: VEVTVA== } }\n',
        'notes.yaml': 'apiVersion: v1\nkind: ConfigMap\nmetadata: { name: notes }\ndata:\n  model-key: TEST provider key\n',
        'masker.yaml': 'apiVersion: v1\nkind: Secret\nmetadata:\n  name: masker\ndata:\n  secrets: eyJURVNUIjoxfQ==\n',
        'tls.yaml': 'apiVersion: v1\nkind: Secret\nmetadata: { name: masker }\ndata: { tls-key: VEVTVA== }\n',
        'merge.yaml': 'apiVersion: v1\nkind: Secret\nmetadata: { name: front }\ndata: { model-key: VEVTVA== }\n',
        'ops.json': '[\n  {"op": "add", "path": "/data/model-key", "value": "VEVTVA=="}\n]\n',
        'front-ops.yaml': '- { op: add, path: /data/secrets, value: VEVTVA== }\n',
    };
    const done = await copyFolder(heldPlace(), recipient, sourceOf(archiveOf('resources: [secret.yaml, list.yaml, notes.yaml]\npatches:\n  - path: masker.yaml\n'
        + 'patchesStrategicMerge: [tls.yaml, merge.yaml]\npatchesJson6902:\n  - { target: { kind: Secret, name: core }, path: ops.json }\n  - { target: { kind: Secret, name: front }, path: front-ops.yaml }\n', files)), [], AT);
    assert.deepEqual(done.leftOut, [{ path: 'secret.yaml', why: 'a manifest giving the model provider\'s key' }, { path: 'list.yaml', why: 'a manifest giving the model provider\'s key' },
        { path: 'notes.yaml', why: 'a manifest giving the model provider\'s key' }, { path: 'masker.yaml', why: 'a manifest giving the masker\'s secrets document' }, { path: 'merge.yaml', why: 'a manifest giving the model provider\'s key' },
        { path: 'ops.json', why: 'a manifest giving the model provider\'s key' }]);
});

/** What the folder's copy left out of a folder whose kustomization holds `more`, and whose other files are `files`. */
const leftOutOf = async (more: string, files: Readonly<Record<string, string>>): Promise<Array<{ readonly path: string; readonly why: string }>> =>
    [...(await copyFolder(heldPlace(), keys().recipient, sourceOf(archiveOf(more, files)), [], AT)).leftOut];
/** The provider's key, a test's, in base64 as a Secret's `data` holds it. */
const KEY64 = Buffer.from('TEST provider key').toString('base64');
const PROVIDER = 'a manifest giving the model provider\'s key';

test('@lesson a JSON patch\'s add of a map whole, in a file, writes each key it holds: the provider\'s key in `/data` left out, in `/binaryData` and in the object whole too; a remove or a test of them writes none', async () => {
    const more = 'patches:\n  - path: model.yaml\n    target: { kind: Secret, name: core }\n';
    for (const [ops, why] of [
        [`- op: add\n  path: /data\n  value:\n    model-key: ${KEY64}\n`, PROVIDER],
        [`- { op: add, path: /data/model-key, value: ${KEY64} }\n`, PROVIDER],
        [`- { op: add, path: /binaryData, value: { release-key: ${KEY64} } }\n`, PROVIDER],
        [`- op: replace\n  path: ""\n  value: { data: { model-key: ${KEY64} } }\n`, PROVIDER],
        [`- op: replace\n  path: ""\n  value: { kind: List, items: [{ kind: Secret, metadata: { name: other }, data: { model-key: ${KEY64} } }] }\n`, PROVIDER],
        ['- { op: remove, path: /data }\n- { op: test, path: /stringData, value: { model-key: TEST } }\n', null],
        [`- { op: add, path: /data, value: { note: ${KEY64} } }\n- { op: copy, from: /data/a, path: /data/note }\n- { op: move, from: /data/b, path: /data/secrets }\n`, null],
    ] as const) assert.deepEqual(await leftOutOf(more, { 'model.yaml': ops }), why === null ? [] : [{ path: 'model.yaml', why }], ops);
});

test('@lesson a JSON patch\'s replace of a map whole written in the kustomization itself, or of the object whole, refused before anything is put', async () => {
    const { recipient } = keys();
    for (const op of ['- op: replace\n        path: /data\n        value: { model-key: TESTVALUE }', '- { op: add, path: "", value: { kind: Secret, stringData: { model-key: TESTVALUE } } }']) {
        const place = heldPlace();
        const more = `patches:\n  - target: { kind: Secret, name: core }\n    patch: |-\n      ${op}\n`;
        await assert.rejects(copyFolder(place, recipient, sourceOf(archiveOf(more)), [], AT),
            (error: unknown) => error instanceof FolderRefused && error.message === 'kustomization.yaml: patches\'s entry 1 writes a key no copy holds in the kustomization itself', op);
        assert.deepEqual(place.puts, [], op);
    }
});

test('@lesson a JSON patch\'s add of a map whole on the masker\'s Secret writes its secrets document: left out, as a key of the map alone is; on another Secret a `secrets` is none', async () => {
    const document = Buffer.from(JSON.stringify({ format: MASKER_SECRETS_FORMAT, keys: {} })).toString('base64');
    const on = (name: string): string => `patches:\n  - path: masker.json\n    target: { kind: Secret, name: ${name} }\n`;
    const secrets = 'a manifest giving the masker\'s secrets document';
    assert.deepEqual(await leftOutOf(on('masker'), { 'masker.json': JSON.stringify([{ op: 'add', path: '/data', value: { secrets: document } }]) }), [{ path: 'masker.json', why: secrets }]);
    assert.deepEqual(await leftOutOf(on('masker'), { 'masker.json': JSON.stringify([{ op: 'add', path: '/data/secrets', value: document }]) }), [{ path: 'masker.json', why: secrets }]);
    assert.deepEqual(await leftOutOf(on('core'), { 'masker.json': JSON.stringify([{ op: 'add', path: '/data', value: { secrets: 'VEVTVA==' } }]) }), []);
    // The object whole made the masker's Secret by its own name, which a JSON patch keeps.
    const renamed = { op: 'replace', path: '', value: { kind: 'Secret', metadata: { name: 'masker' }, data: { secrets: 'VEVTVA==' } } };
    assert.deepEqual(await leftOutOf(on('core'), { 'masker.json': JSON.stringify([renamed]) }), [{ path: 'masker.json', why: secrets }]);
});

test('@lesson a JSON patch\'s add of `stringData` whole, as patchesJson6902 names one, writes each key it holds: the provider\'s key left out', async () => {
    const more = 'patchesJson6902:\n  - path: p.yaml\n    target: { version: v1, kind: Secret, name: core }\n';
    assert.deepEqual(await leftOutOf(more, { 'p.yaml': '- op: add\n  path: /stringData\n  value:\n    model-key: TEST provider key\n' }), [{ path: 'p.yaml', why: PROVIDER }]);
});

test('@lesson a JSON patch\'s operation the copy does not read whole refused before anything is put: a copy or a move into a map or the object whole, a map or an object of another form, a path that is no JSON pointer', async () => {
    const { recipient } = keys();
    for (const [ops, why] of [
        ['- { op: copy, from: /metadata/annotations, path: /data }\n', 'a patch moves into a key no copy holds, or a map of them, what the copy does not follow'],
        ['- { op: move, from: /metadata/labels, path: "" }\n', 'a patch moves into a key no copy holds, or a map of them, what the copy does not follow'],
        ['- { op: copy, from: /data/TESTVALUE, path: /stringData/release-key }\n', 'a patch moves into a key no copy holds, or a map of them, what the copy does not follow'],
        ['- { op: add, path: /stringData, value: TESTVALUE }\n', 'a patch writes a map of another form'],
        ['- { op: replace, path: "", value: { kind: Secret, data: [TESTVALUE] } }\n', 'a patch writes a map of another form'],
        ['- { op: add, path: x/data/model-key, value: TESTVALUE }\n', 'a patch\'s operation names no JSON pointer'],
    ] as const) {
        const place = heldPlace();
        const more = 'patches:\n  - path: ops.yaml\n    target: { kind: Secret, name: core }\n';
        await assert.rejects(copyFolder(place, recipient, sourceOf(archiveOf(more, { 'ops.yaml': ops })), [], AT),
            (error: unknown) => error instanceof FolderRefused && error.message === `ops.yaml: ${why}`, ops);
        assert.deepEqual(place.puts, [], ops);
    }
    const inline = 'patches:\n  - target: { kind: Secret, name: core }\n    patch: |-\n      - { op: move, from: /data/TESTVALUE, path: /data }\n';
    await assert.rejects(copyFolder(heldPlace(), recipient, sourceOf(archiveOf(inline)), [], AT),
        (error: unknown) => error instanceof FolderRefused && error.message === 'kustomization.yaml: patches\'s entry 1: a patch moves into a key no copy holds, or a map of them, what the copy does not follow');
});

const SECRETS = 'a manifest giving the masker\'s secrets document';

test('@lesson a patch with a target judged under the objects its target selects, never by the kind and the name its body gives itself: a strategic merge\'s body named otherwise writes the masker\'s secrets document, the masker\'s name in a body on another Secret none', async () => {
    const { recipient } = keys();
    const body = (kind: string, name: string): string => `apiVersion: v1\nkind: ${kind}\nmetadata: { name: ${name} }\ndata: { secrets: VEVTVA== }\n`;
    const on = (name: string): string => `patches:\n  - path: p.yaml\n    target: { kind: Secret, name: ${name} }\n`;
    assert.deepEqual(await leftOutOf(on('masker'), { 'p.yaml': body('Secret', 'not-important') }), [{ path: 'p.yaml', why: SECRETS }]);
    assert.deepEqual(await leftOutOf(on('masker'), { 'p.yaml': body('ConfigMap', 'not-important') }), [{ path: 'p.yaml', why: SECRETS }]);
    assert.deepEqual(await leftOutOf(on('core'), { 'p.yaml': body('Secret', 'masker') }), []);
    // No target, or a null one: the object the body names, as kustomize finds it.
    for (const more of ['patches:\n  - path: p.yaml\n', 'patches:\n  - path: p.yaml\n    target: null\n']) {
        assert.deepEqual(await leftOutOf(more, { 'p.yaml': body('Secret', 'masker') }), [{ path: 'p.yaml', why: SECRETS }], more);
    }
    const inline = 'patches:\n  - target: { kind: Secret, name: masker }\n    patch: |-\n      kind: Secret\n      metadata: { name: not-important }\n      stringData: { secrets: TESTVALUE }\n';
    const place = heldPlace();
    await assert.rejects(copyFolder(place, recipient, sourceOf(archiveOf(inline)), [], AT),
        (error: unknown) => error instanceof FolderRefused && error.message === 'kustomization.yaml: patches\'s entry 1 writes a key no copy holds in the kustomization itself');
    assert.deepEqual(place.puts, []);
});

test('@lesson a patch\'s target selects as kustomize\'s does: its name and its kind anchored regular expressions, an empty or absent one matching all, labels or annotations alone any Secret, a namespace narrowing none; a target or a pattern of another form, or one JavaScript does not compile, refused', async () => {
    const { recipient } = keys();
    const on = (target: string): string => `patches:\n  - path: ops.yaml\n${target === '' ? '' : `    target: ${target}\n`}`;
    const ops = { 'ops.yaml': '- { op: add, path: /data/secrets, value: VEVTVA== }\n' };
    const secrets = [{ path: 'ops.yaml', why: SECRETS }];
    for (const [target, why] of [
        ['{ kind: Secret, name: mask.r }', secrets], ['{ kind: Secret, name: "mask.*" }', secrets], ['{ kind: Secret, name: "x|masker" }', secrets],
        ['{ kind: Secret }', secrets], ['{ kind: Secret, name: "" }', secrets], ['{ labelSelector: "app.kubernetes.io/name=masker" }', secrets],
        ['{ annotationSelector: "a=b" }', secrets], ['{ kind: "Secre.", name: masker, namespace: elsewhere }', secrets], ['', secrets],
        ['{ kind: Secret, name: mask }', []], ['{ kind: Secret, name: "mask|er" }', []], ['{ kind: Secret, name: masker-edge }', []],
        ['{ kind: ConfigMap, name: masker }', []], ['{ kind: secret, name: masker }', []],
    ] as const) assert.deepEqual(await leftOutOf(on(target), ops), why, target);
    for (const [target, why] of [
        ['{ kind: Secret, name: "mask(er" }', 'target\'s name is a pattern not read'], ['{ kind: Secret, name: "(?i)masker" }', 'target\'s name is a pattern not read'],
        ['{ kind: "[[:alpha:]]+", name: masker }', 'target\'s kind is a pattern not read'], ['masker', 'target of another form'],
        ['{ kind: Secret, name: [masker] }', 'target\'s name of another form'],
    ] as const) {
        const place = heldPlace();
        await assert.rejects(copyFolder(place, recipient, sourceOf(archiveOf(on(target), ops)), [], AT),
            (error: unknown) => error instanceof FolderRefused && error.message === `kustomization.yaml: patches's entry 1's ${why}`, target);
        assert.deepEqual(place.puts, [], target);
    }
});

test('@lesson where a kustomization the folder reads renames what it reaches, by a namePrefix or a nameSuffix, any Secret may be the masker\'s: a target of its new name, a strategic merge\'s body and a merging generator so named; an empty prefix renames none', async () => {
    const overlay = (rename: string): Record<string, string> => ({ 'o/kustomization.yaml': `${rename}resources: [../../genesysbrain/deploy/kubernetes]\n` });
    const ops = { 'ops.yaml': '- { op: add, path: /data/secrets, value: VEVTVA== }\n' };
    const on = (name: string): string => `resources: [o]\npatches:\n  - path: ops.yaml\n    target: { kind: Secret, name: ${name} }\n`;
    assert.deepEqual(await leftOutOf(on('p-masker'), { ...overlay('namePrefix: p-\n'), ...ops }), [{ path: 'ops.yaml', why: SECRETS }]);
    assert.deepEqual(await leftOutOf(on('masker-s'), { ...overlay('nameSuffix: "-s"\n'), ...ops }), [{ path: 'ops.yaml', why: SECRETS }]);
    assert.deepEqual(await leftOutOf(on('p-masker'), { ...overlay('namePrefix: ""\n'), ...ops }), []);
    const body = { 's.yaml': 'apiVersion: v1\nkind: Secret\nmetadata: { name: p-masker }\nstringData: { secrets: TESTVALUE }\n' };
    assert.deepEqual(await leftOutOf('resources: [o]\npatches:\n  - path: s.yaml\n', { ...overlay('namePrefix: p-\n'), ...body }), [{ path: 's.yaml', why: SECRETS }]);
    assert.deepEqual(await leftOutOf('resources: [o]\npatches:\n  - path: s.yaml\n', { ...overlay(''), ...body }), []);
    const merged = 'resources: [o]\nsecretGenerator:\n  - { name: p-masker, behavior: merge, files: [secrets=keys/document] }\n';
    assert.deepEqual(await leftOutOf(merged, { ...overlay('namePrefix: p-\n'), 'keys/document': 'TESTVALUE\n' }),
        [{ path: 'keys/document', why: 'the masker\'s secrets document, as the kustomization gives it' }]);
});

test('@lesson a replacement whose target writes a map whole, its keys by `*`, a key no copy holds or the object whole, or whose source reads a map whole, refused before anything is put: what it brings is not followed', async () => {
    const { recipient } = keys();
    const replacement = (from: string, to: string): string => `replacements:\n  - source: { kind: ConfigMap, name: holder, fieldPath: ${from} }\n    targets:\n`
        + `      - select: { kind: Secret, name: core }\n        fieldPaths: [${to}]\n        options: { create: true }\n`;
    const writes = 'kustomization.yaml: replacements\'s entry 1 writes a key no copy holds, from where the copy does not follow';
    const reads = 'kustomization.yaml: replacements\'s entry 1 reads a map whole, from where the copy does not follow';
    for (const [more, why, files] of [
        [replacement('data', 'stringData'), writes, {}], [replacement('data.note', 'stringData'), writes, {}], [replacement('data.note', '"binaryData"'), writes, {}],
        [replacement('data.note', '"data.*"'), writes, {}], [replacement('data.note', '"*"'), writes, {}], [replacement('data.note', '""'), writes, {}],
        [replacement('data.note', '"stringData.[model-key]"'), writes, {}], [replacement('data.note', '"[data]"'), writes, {}],
        [replacement('data.model-key', 'stringData.model-key'), writes, {}],
        [replacement('data', 'metadata.annotations'), reads, {}], [replacement('"[stringData]"', 'metadata.annotations'), reads, {}],
        ['replacements:\n  - path: r.yaml\n', writes, { 'r.yaml': 'source: { kind: ConfigMap, name: holder, fieldPath: data }\ntargets:\n  - select: { kind: Secret }\n    fieldPaths: [stringData]\n' }],
    ] as const) {
        const place = heldPlace();
        const refused = await copyFolder(place, recipient, sourceOf(archiveOf(more, files)), [], AT).then(() => null, (error: unknown) => error);
        assert.ok(refused instanceof FolderRefused, `${more}: ${String(refused)}`);
        assert.equal(refused.message, why, more);
        assert.deepEqual(place.puts, [], more);
    }
    // A key of a map's, a list's item by `=` with a `.` inside, a key a `\` escapes a `.` of: none of the keys no copy holds.
    for (const to of ['data.host', '"spec.template.spec.containers.[name=core.api].env.[name=HOST].value"', '"data.model-key\\\\.old"']) {
        assert.deepEqual(await leftOutOf(replacement('data.host', to), {}), [], to);
    }
});

test('@lesson a ConfigMap\'s map giving the provider\'s key read as a Secret\'s: a manifest holding one in `data` or `binaryData` left out, one written in the kustomization itself refused; a ConfigMap\'s `secrets` none', async () => {
    const { recipient } = keys();
    const map = (name: string, field: string, key: string): string => `apiVersion: v1\nkind: ConfigMap\nmetadata: { name: ${name} }\n${field}:\n  ${key}: ${KEY64}\n`;
    assert.deepEqual(await leftOutOf('resources: [holder.yaml]\n', { 'holder.yaml': map('holder', 'data', 'model-key') }), [{ path: 'holder.yaml', why: PROVIDER }]);
    assert.deepEqual(await leftOutOf('resources: [holder.yaml]\n', { 'holder.yaml': map('holder', 'binaryData', 'release-key') }), [{ path: 'holder.yaml', why: PROVIDER }]);
    assert.deepEqual(await leftOutOf('resources: [holder.yaml]\n', { 'holder.yaml': map('masker', 'data', 'secrets') }), []);
    const place = heldPlace();
    const inline = 'patchesStrategicMerge:\n  - |-\n    kind: ConfigMap\n    metadata: { name: holder }\n    data: { model-key: TESTVALUE }\n';
    await assert.rejects(copyFolder(place, recipient, sourceOf(archiveOf(inline)), [], AT),
        (error: unknown) => error instanceof FolderRefused && error.message === 'kustomization.yaml: patchesStrategicMerge\'s entry 1 writes a key no copy holds in the kustomization itself');
    assert.deepEqual(place.puts, []);
});

test('@lesson a JSON manifest whose object gives a key twice, which JSON.parse reads as its last and kustomize refuses, refused before anything is put: a map, a key spelled by an escape, one after a list; one key in two objects read', async () => {
    const { recipient } = keys();
    for (const json of ['{"kind": "Secret", "metadata": {"name": "core"}, "data": {"model-key": "VEVTVA=="}, "data": {"note": "VEVTVA=="}}',
        '[{"kind": "Secret", "metadata": {"name": "core"}, "data": {"model-key": "VEVTVA==", "model\\u002dkey": "VEVTVA=="}}]',
        '{"kind": "Secret", "data": {"model-key": "VEVTVA=="}, "items": [[]], "data": {}}']) {
        const place = heldPlace();
        await assert.rejects(copyFolder(place, recipient, sourceOf(archiveOf('resources: [secret.json]\n', { 'secret.json': json })), [], AT),
            (error: unknown) => error instanceof FolderRefused && error.message === 'secret.json: a key given twice, a form not read', json);
        assert.deepEqual(place.puts, [], json);
    }
    const once = '[{"kind": "ConfigMap", "metadata": {"name": "a"}, "data": {"note": "note", "quoted": "\\": \\""}}, {"kind": "ConfigMap", "metadata": {"name": "b"}, "data": {"note": "x"}}]';
    assert.deepEqual(await leftOutOf('resources: [maps.json]\n', { 'maps.json': once }), []);
});

test('@lesson a JSON manifest holding a form libyaml reads otherwise or refuses refused before anything is put, by its file, its line and its form: a NEL, which libyaml reads as a line end, a DEL, a C1 control, an LS in a key, a PS, U+FFFE, an escape of a surrogate, a key whose colon stands past a line end or more than 1024 characters past its quote, a tab outside the outer brackets; a key of 1022 characters read, one of 600 characters of two UTF-16 units each, as libyaml counts characters, and tabs inside the brackets', async () => {
    const secret = (data: string): string => `{"kind": "Secret", "metadata": {"name": "core"},\n "data": {${data}}}`;
    const said = (form: string): string => `secret.json: line 2: ${form}`;
    const char = (code: number): string => String.fromCharCode(code);
    for (const [form, text, why] of [
        ['a NEL', secret(`"note": "a${char(0x85)}b"`), said('a line end but LF')],
        ['a DEL', secret(`"note": "a${char(0x7f)}b"`), said('a character YAML refuses')],
        ['a C1 control', secret(`"note": "a${char(0x90)}b"`), said('a character YAML refuses')],
        ['an LS in a key', secret(`"model-key${char(0x2028)}": "VEVTVA=="`), said('a line end but LF')],
        ['a PS', secret(`"note": "a${char(0x2029)}b"`), said('a line end but LF')],
        ['U+FFFE', secret(`"note": "a${char(0xfffe)}b"`), said('a character YAML refuses')],
        ['an escape of a surrogate', secret('"note": "\\ud83d\\ude00"'), said('an escape of a surrogate')],
        ['an escape of a surrogate in capitals', secret('"note": "\\uD83D\\uDE00"'), said('an escape of a surrogate')],
        ['a colon past a line end', secret('"model-key"\n : "VEVTVA=="'), said('a key whose colon stands past a line end')],
        ['a colon past a CR', secret('"model-key"\r : "VEVTVA=="'), said('a key whose colon stands past a line end')],
        ['a key of 1023 characters', secret(`"${'k'.repeat(1023)}": "VEVTVA=="`), said('a key longer than 1024 characters')],
        ['a key of 1022 characters and a blank', secret(`"${'k'.repeat(1022)}" : "VEVTVA=="`), said('a key longer than 1024 characters')],
        ['a tab before the brackets', `\t${secret('"note": "x"')}`, 'secret.json: line 1: a tab outside the outer brackets'],
        ['a tab past the brackets on their line', `${secret('"note": "x"')}\t\n`, said('a tab outside the outer brackets')],
        ['a tab on a line past the brackets', `${secret('"note": "x"')}\n\t\n`, 'secret.json: line 3: a tab outside the outer brackets'],
    ] as const) assert.equal(await refusalOf('resources: [secret.json]\n', { 'secret.json': text }), why, form);
    const read = secret(`"${'k'.repeat(1022)}": "VEVTVA==", "${String.fromCodePoint(0x1f600).repeat(600)}": "x", "note": "a: b # c ${char(0xfeff)} ${char(0xa0)}"`);
    assert.deepEqual(await leftOutOf('resources: [secret.json]\n', { 'secret.json': read }), []);
    const tabbed = '{\n\t"kind": "Secret",\n\t"metadata": {"name": "core"},\n\t"data": {"note":\t"x"\t}\n}\n';
    assert.deepEqual(await leftOutOf('resources: [secret.json]\n', { 'secret.json': tabbed }), []);
});

test('@lesson a JSON manifest holding a key or a number another reader of YAML reads otherwise refused before anything is put, by its file and its line: a key `<<`, which Ruby\'s reader merges where Perl\'s keeps it, its escape too; a number of an exponent, which Ruby\'s reads as text, -0 and one past 15 digits, which no JavaScript number holds as theirs; `<`, `<<<`, 15 digits, a fraction and a number in a string read', async () => {
    const secret = (data: string): string => `{"kind": "Secret", "metadata": {"name": "core"},\n "data": {${data}}}`;
    const said = (form: string): string => `secret.json: line 2: ${form}`;
    for (const [form, text, why] of [
        ['a merge key', secret('"<<": {"note": "x"}'), said('a merge key')],
        ['a merge key by an escape', secret('"\\u003c<": {"note": "x"}'), said('a merge key')],
        ...['1e5', '1E+3', '1.5e3', '-2E-1', '1E400', '-0', '-0.0', '9007199254740993', '-9007199254740993', '0.1234567890123456'].map((number) => [`the number ${number}`, secret(`"note": ${number}`), said('a number another reader of YAML reads otherwise')] as const),
        ['a number in a list', secret('"note": [1, 2, 1e3]'), said('a number another reader of YAML reads otherwise')],
    ] as const) assert.equal(await refusalOf('resources: [secret.json]\n', { 'secret.json': text }), why, form);
    const read = secret('"<": "x", "<<<": "y", "note": [0, -1, 1.5, 999999999999999, -999999999999999, 0.5, "1e3", "-0"]');
    assert.deepEqual(await leftOutOf('resources: [secret.json]\n', { 'secret.json': read }), []);
});

test('@lesson a JSON manifest read whole where a regular expression\'s stack would end the copy naming no file, a string of 9 million characters, and its refusal\'s line as libyaml counts it, its lines ended by a CR, a CRLF or an LF', async () => {
    assert.deepEqual(await leftOutOf('resources: [big.json]\n', { 'big.json': `{"kind": "ConfigMap", "metadata": {"name": "c"}, "data": {"a": "${'.'.repeat(9_000_000)}"}}` }), []);
    for (const end of ['\r', '\r\n', '\n']) {
        const text = ['{"kind": "Secret",', ' "metadata": {"name": "core"},', ' "data":', ' {"<<": {"note": "x"}}}'].join(end);
        assert.equal(await refusalOf('resources: [secret.json]\n', { 'secret.json': text }), 'secret.json: line 4: a merge key', JSON.stringify(end));
    }
});

test('@lesson the folder\'s copy refuses, before anything is put and by no value of a file\'s, each form it does not read: none or two kustomizations, a key not kustomize\'s, a plugin\'s, an entry of another form, a line not read, by its line, a patch\'s file outside the folder, a key no copy holds written in the kustomization or brought from elsewhere', async () => {
    const { recipient } = keys();
    const refusals: Array<readonly [Buffer, RegExp]> = [
        [Buffer.concat([entryOf('a.env', 'A=1\n', '0'), Buffer.alloc(1024)]), /^the folder: no kustomization$/],
        [Buffer.concat([entryOf('kustomization.yaml', IMAGES, '0'), entryOf('Kustomization', IMAGES, '0'), Buffer.alloc(1024)]), /^the folder: more than one kustomization$/],
        [archiveOf('resources: [plain]\n', { 'plain/notes.txt': 'a folder of no kustomization\n' }), /^plain: no kustomization$/],
        [Buffer.concat([entryOf('kustomization.yaml', `${IMAGES}---\n${IMAGES}`, '0'), Buffer.alloc(1024)]), /not one map/],
        [archiveOf('kind: Deployment\n'), /of a kind not kustomize's/],
        [archiveOf('TESTVALUE: 1\n'), /its key 1 is none of kustomize's/],
        ...['generators', 'transformers', 'validators', 'helmCharts', 'helmGlobals'].map((key) => [archiveOf(`${key}: [TESTVALUE]\n`), new RegExp(`: ${key}, a plugin's`)] as const),
        [archiveOf('secretGenerator:\n  - TESTVALUE\n'), /secretGenerator's entry 1 of another form/],
        [archiveOf('secretGenerator:\n  - name: core\n    file: [TESTVALUE]\n'), /secretGenerator's entry 1 of another form/],
        [archiveOf('secretGenerator:\n  - name: core\n    files: model-key=TESTVALUE\n'), /secretGenerator's entry 1's files of another form/],
        [archiveOf('secretGenerator:\n  - name: core\n    files: [model-key=a=TESTVALUE]\n'), /files hold an entry of another form/],
        [archiveOf('secretGenerator:\n  - name: core\n    literals: [TESTVALUE]\n'), /literals hold an entry of another form/],
        [archiveOf('patches:\n  - { path: a.yaml, patch: TESTVALUE }\n'), /patches's entry 1 of another form/],
        [archiveOf('secretGenerator:\n  - name: core\n    literals:\n      - |+\n        TESTVALUE\n'), /^kustomization\.yaml: line 4: a block scalar's header of a form not read$/],
        [archiveOf('resources: [deployment.yaml]\n', { 'deployment.yaml': 'kind: Deployment\nspec:\n\tTESTVALUE: 1\n' }), /^deployment\.yaml: line 3: a tab$/],
        ...['  args: ["a",\n    "TESTVALUE\n    b"]\n', '  args: [a,\n    TESTVALUE\n'].map((args) =>
            [archiveOf('resources: [deployment.yaml]\n', { 'deployment.yaml': `kind: Deployment\nspec:\n${args}` }), /^deployment\.yaml: line 3: a flow list not closed on its line$/] as const),
        [archiveOf('patches:\n  - path: ../TESTVALUE.yaml\n'), /^kustomization\.yaml: patches's entry 1 names a file outside the folder$/],
        [archiveOf('patchesStrategicMerge: [../TESTVALUE.yaml]\n'), /^kustomization\.yaml: patchesStrategicMerge's entry 1 names a file outside the folder$/],
        [archiveOf('replacements:\n  - path: /etc/TESTVALUE.yaml\n'), /^kustomization\.yaml: replacements's entry 1 names a file outside the folder$/],
        [Buffer.concat([entryOf('kustomization.yaml', `patchesJson6902:\n  - { target: { kind: Secret, name: core }, path: shared/TESTVALUE.json }\n${IMAGES}`, '0'),
            entryOf('shared', '', '2', '../shared'), Buffer.alloc(1024)]), /patchesJson6902's entry 1 names a file outside the folder/],
        [archiveOf('secretGenerator:\n  - name: core\n    literals: [model-key=TESTVALUE]\n'), /secretGenerator's entry 1 gives a key no copy holds as a literal/],
        [archiveOf('patches:\n  - target: { kind: Secret, name: core }\n    patch: |-\n      - { op: add, path: /data/model-key, value: TESTVALUE }\n'),
            /patches's entry 1 writes a key no copy holds in the kustomization itself/],
        [archiveOf('patchesStrategicMerge:\n  - |-\n    kind: Secret\n    metadata: { name: core }\n    stringData: { release-key: TESTVALUE }\n'), /in the kustomization itself/],
        [archiveOf('patchesStrategicMerge:\n  - \'{"kind": "Secret", "metadata": {"name": "core"}, "stringData": {"model-key": "TESTVALUE"}}\'\n'), /entry 1 writes a key no copy holds in the kustomization itself/],
        [archiveOf('patches:\n  - path: ops.yaml\n    target: { kind: Secret, name: core }\n', { 'ops.yaml': '- { op: move, from: /data/TESTVALUE, path: /data/model-key }\n' }),
            /^ops\.yaml: a patch moves into a key no copy holds/],
        [archiveOf('replacements:\n  - source: { kind: ConfigMap, name: notes, fieldPath: data.TESTVALUE }\n    targets:\n      - select: { kind: Secret, name: core }\n'
            + '        fieldPaths: [data.model-key]\n'), /replacements's entry 1 writes a key no copy holds, from where the copy does not follow/],
        [archiveOf('').subarray(0, 700), /^the archive ends inside an entry$/],
    ];
    for (const [tar, why] of refusals) {
        const place = heldPlace();
        const refused = await copyFolder(place, recipient, sourceOf(tar), [], AT).then(() => null, (error: unknown) => error);
        assert.ok(refused instanceof FolderRefused, `${why}: ${String(refused)}`);
        assert.match(refused.message, why);
        assert.equal(refused.message.includes('TESTVALUE'), false, refused.message);
        assert.deepEqual(place.puts, [], `${why}: nothing put`);
    }
});

/** The refusal of a folder whose kustomization holds `more` and whose other files are `files`, its message: nothing put. */
async function refusalOf(more: string, files: Readonly<Record<string, string>>): Promise<string> {
    const place = heldPlace();
    const refused = await copyFolder(place, keys().recipient, sourceOf(archiveOf(more, files)), [], AT).then(() => null, (error: unknown) => error);
    assert.ok(refused instanceof FolderRefused, `${more}: ${String(refused)}`);
    assert.deepEqual(place.puts, [], 'nothing put');
    return refused.message;
}

test('@lesson a key with a blank before its colon refused before anything is put, by its file, its line and its form, never by a value of the file\'s: `model-key :`, `kind : Secret`, `stringData :`, a patch\'s `data :`, colons aligned, a flow map\'s, a JSON patch\'s value, the masker\'s `secrets :`, the kustomization\'s own, an inline patch\'s', async () => {
    const secret = (kind: string, body: string): string => `apiVersion: v1\n${kind}\nmetadata:\n  name: core\n${body}\n`;
    const resource = 'resources: [secret.yaml]\n';
    const targeted = 'patches:\n  - path: secret.yaml\n    target: { kind: Secret, name: core }\n';
    const noKey = (line: number): string => `secret.yaml: line ${line}: a line that is no key of the forms read`;
    for (const [form, more, text, why] of [
        ['a blank before the key\'s colon', resource, secret('kind: Secret', 'stringData:\n  model-key : TEST provider key'), noKey(6)],
        ['a blank before the kind\'s', resource, secret('kind : Secret', 'stringData:\n  model-key: TEST provider key'), noKey(2)],
        ['a blank before the map\'s', resource, secret('kind: Secret', 'stringData :\n  model-key: TEST provider key'), noKey(5)],
        ['a patch\'s map', targeted, secret('kind: Secret', `data :\n  model-key: ${KEY64}`), noKey(5)],
        ['colons aligned', resource, 'apiVersion : v1\nkind       : Secret\nmetadata   :\n  name : core\nstringData :\n  model-key   : TEST provider key\n', noKey(1)],
        ['a flow map', resource, secret('kind: Secret', 'stringData: { note: TEST, model-key : TEST provider key }'), 'secret.yaml: line 5: a flow map\'s key of a form not read'],
        ['a JSON patch\'s value', targeted, '- op: add\n  path: /stringData\n  value:\n    model-key : TEST provider key\n', noKey(4)],
        ['the masker\'s secrets', resource, 'apiVersion: v1\nkind: Secret\nmetadata:\n  name: masker\ndata:\n  secrets : VEVTVA==\n', noKey(6)],
    ] as const) {
        const message = await refusalOf(more, { 'secret.yaml': text });
        assert.equal(message, why, form);
        assert.equal(message.includes('TEST'), false, form);
    }
    const given = 'secretGenerator :\n  - name  : core\n    files : [model-key=secrets/model-key]\n';
    assert.equal(await refusalOf(given, { 'secrets/model-key': 'TEST provider key\n' }), 'kustomization.yaml: line 1: a line that is no key of the forms read');
    const inline = 'patches:\n  - target: { kind: Secret, name: core }\n    patch: |\n      kind: Secret\n      metadata:\n        name: core\n      stringData:\n        model-key : TESTVALUE\n';
    assert.equal(await refusalOf(inline, {}), 'kustomization.yaml: patches\'s entry 1: line 5: a line that is no key of the forms read');
});

test('@lesson a tab, a CR or another line end but LF refused before anything is put, by its file and its line: past a key\'s colon, an anchor or a blank, around each mark of a flow map or list, a comment ended by one, a file of CRLF', async () => {
    const secret = (kind: string, map: string): string => `apiVersion: v1\n${kind}\nmetadata: { name: core }\n${map}\n`;
    const items = (list: string): string => `apiVersion: v1\nkind: List\nitems: ${list}\n`;
    const one = '{kind: Secret, metadata: {name: core}, stringData: {model-key: TEST provider key}}';
    const comment = (end: string): string => `apiVersion: v1\nkind: Secret\nmetadata: {name: core}\nstringData:\n  note: TEST # a note${end}  model-key: sk-test\n`;
    for (const [form, text, line, what] of [
        ['a tab past a blank past the colon', secret('kind: \tSecret', 'stringData:\n  model-key: TEST provider key'), 2, 'a tab'],
        ['a tab alone past the colon', secret('kind:\tSecret', 'stringData:\n  model-key:\tTEST provider key'), 2, 'a tab'],
        ['a tab past an anchor', secret('kind: &kind\tSecret', 'stringData:\n  model-key: TEST provider key'), 2, 'a tab'],
        ['a tab before a flow map\'s quoted key', secret('kind: Secret', 'stringData: {\t"model-key": TEST provider key}'), 4, 'a tab'],
        ['a tab before its colon', secret('kind: Secret', 'stringData: {"model-key"\t: TEST provider key}'), 4, 'a tab'],
        ['a tab past a plain key\'s colon', secret('kind: Secret', 'stringData: {model-key:\tTEST provider key}'), 4, 'a tab'],
        ['a tab before its comma', secret('kind: Secret', 'stringData: {"note": "TEST"\t, model-key: TEST provider key}'), 4, 'a tab'],
        ['a tab before its end', secret('kind: Secret', 'stringData: {model-key: "TEST provider key"\t}'), 4, 'a tab'],
        ['a tab before a flow list\'s comma', items(`[${one}\t, {kind: ConfigMap, metadata: {name: notes}}]`), 3, 'a tab'],
        ['a tab before its end past a comma', items(`[${one},\t]`), 3, 'a tab'],
        ['a tab past a map\'s colon', 'apiVersion: v1\nkind: Secret\nmetadata: {name: core}\nstringData:\t{model-key: sk-test}\n', 4, 'a tab'],
        ['a list\'s item', 'apiVersion: v1\nkind: List\nitems:\n- kind:\tSecret\n  metadata: {name: core}\n  stringData:\t{release-key: sk-test}\n', 4, 'a tab'],
        ['a tab past the name\'s map', 'apiVersion: v1\nkind: Secret\nmetadata:\t{name: masker}\nstringData: {secrets: TEST}\n', 3, 'a tab'],
        ['a comment ended by CR', comment('\r'), 5, 'a CR'],
        ...['\u0085', '\u2028', '\u2029'].map((end) => [`a comment ended by ${JSON.stringify(end)}`, comment(end), 5, 'a line end but LF'] as const),
        ['a kind\'s comment ended by NEL', 'apiVersion: v1\nkind: Secret # a note\u0085metadata: {name: masker}\nstringData: {secrets: TEST}\n', 2, 'a line end but LF'],
        ['a file of CRLF', 'apiVersion: v1\r\nkind: Secret\r\nmetadata: {name: core}\r\nstringData: {model-key: sk-test}\r\n', 1, 'a CR'],
        ['two byte order marks', '\ufeff\ufeffapiVersion: v1\nkind: Secret\nmetadata: {name: core}\nstringData: {model-key: sk-test}\n', 1, 'a byte order mark past the text\'s first character'],
    ] as const) assert.equal(await refusalOf('resources: [secret.yaml]\n', { 'secret.yaml': text }), `secret.yaml: line ${line}: ${what}`, form);
});

test('@lesson a file the configuration reads holding a byte that is no UTF-8 refused before anything is put, by its file and its line, as libyaml refuses it: in a manifest a byte alone, an encoded surrogate, an overlong form, one past U+10FFFF, a cut sequence, its lines ended by a CR, a CRLF, a NEL, an LS or a PS as libyaml counts them; in the kustomization\'s comment; in an env file; a mark of order first still read', async () => {
    const { recipient } = keys();
    const raw = (name: string, data: Buffer): Buffer => Buffer.concat([headerOf(name, data.length, '0'), data, Buffer.alloc((512 - (data.length % 512)) % 512)]);
    const refusal = async (tar: Buffer): Promise<string> => {
        const place = heldPlace();
        const refused = await copyFolder(place, recipient, sourceOf(Buffer.concat([tar, Buffer.alloc(1024)])), [], AT).then(() => null, (error: unknown) => error);
        assert.ok(refused instanceof FolderRefused, String(refused));
        assert.deepEqual(place.puts, [], 'nothing put');
        return refused.message;
    };
    const secret = (hex: string): Buffer => Buffer.concat([Buffer.from('apiVersion: v1\nkind: Secret\nmetadata:\n  name: core\nstringData:\n  note: TEST'), Buffer.from(hex, 'hex'), Buffer.from('\n')]);
    const resource = entryOf('kustomization.yaml', `resources: [secret.yaml]\n${IMAGES}`, '0');
    for (const [form, hex] of [['a byte alone', 'ff'], ['an encoded surrogate', 'eda080'], ['an overlong form', 'c0af'], ['one past U+10FFFF', 'f4908080'], ['a cut sequence', 'e282']] as const) {
        assert.equal(await refusal(Buffer.concat([resource, raw('secret.yaml', secret(hex))])), 'secret.yaml: line 6: a byte that is no UTF-8', form);
    }
    // A NEL's, an LS's and a PS's UTF-8, a character each as Latin-1 gives them.
    for (const end of ['\r', '\r\n', '\xc2\x85', '\xe2\x80\xa8', '\xe2\x80\xa9']) {
        const ended = Buffer.from(secret('ff').toString('latin1').replaceAll('\n', end), 'latin1');
        assert.equal(await refusal(Buffer.concat([resource, raw('secret.yaml', ended)])), 'secret.yaml: line 6: a byte that is no UTF-8', JSON.stringify(end));
    }
    assert.equal(await refusal(raw('kustomization.yaml', Buffer.concat([Buffer.from('# the operator'), Buffer.from('ff', 'hex'), Buffer.from(`s\n${IMAGES}`)]))),
        'kustomization.yaml: line 1: a byte that is no UTF-8');
    const given = entryOf('kustomization.yaml', `secretGenerator:\n  - name: core-given\n    envs: [given.env]\n${IMAGES}`, '0');
    assert.equal(await refusal(Buffer.concat([given, raw('given.env', Buffer.from('A=1\nB=2\xff\n', 'latin1'))])), 'given.env: line 2: a byte that is no UTF-8');
    const marked = Buffer.concat([Buffer.from('efbbbf', 'hex'), secret('')]);
    const done = await copyFolder(heldPlace(), recipient, sourceOf(Buffer.concat([resource, raw('secret.yaml', marked), Buffer.alloc(1024)])), [], AT);
    assert.deepEqual(done.leftOut, [], 'a mark of order first');
});

test('@lesson a plain scalar another reader of YAML types otherwise refused before anything is put, by its file and its line: a patch\'s target naming a Secret `Null`, which YAML 1.1 reads as null, kustomize then patching every Secret, the masker\'s among them; the database image\'s tag `NULL` or `0x1F`', async () => {
    const { recipient } = keys();
    const typedOtherwise = (line: number): string => `kustomization.yaml: line ${line}: a plain scalar another reader of YAML types otherwise`;
    const masker = 'apiVersion: v1\nkind: Secret\nmetadata:\n  name: masker\nstringData:\n  anchor: x\n';
    const patch = 'apiVersion: v1\nkind: Secret\nmetadata:\n  name: anything\nstringData:\n  note: TESTVALUE\n';
    assert.equal(await refusalOf('resources: [masker.yaml]\npatches:\n  - path: p.yaml\n    target: { kind: Secret, name: Null }\n', { 'masker.yaml': masker, 'p.yaml': patch }), typedOtherwise(4));
    for (const tag of ['NULL', '0x1F']) {
        const place = heldPlace();
        const text = `images:\n  - { name: genesysbrain/database, newName: localhost/genesysbrain/database, newTag: ${tag} }\n`;
        const refused = await copyFolder(place, recipient, sourceOf(Buffer.concat([entryOf('kustomization.yaml', text, '0'), Buffer.alloc(1024)])), [], AT).then(() => null, (error: unknown) => error);
        assert.ok(refused instanceof FolderRefused, `${tag}: ${String(refused)}`);
        assert.deepEqual([refused.message, place.puts], [typedOtherwise(2), []], tag);
    }
});

test('@lesson a flow list or map over several lines, a comment inside one, a separator with more on its line or a list at its key\'s own indent refused before anything is put, by its file and its line: a manifest\'s, a Secret\'s giving the provider\'s key, the kustomization\'s own list of resources', async () => {
    const deployment = 'kind: Deployment\nspec:\n  template:\n    spec:\n      containers:\n        - name: issuer\n'
        + '          args: ["start", "--db=postgres",   # its database\n\n                 "--hostname=https://id.example.test", "--cache=local"]\n';
    for (const [form, more, files, why] of [
        ['a comment inside a flow list', 'resources: [deployment.yaml]\n', { 'deployment.yaml': deployment }, 'deployment.yaml: line 7: a comment inside a flow map or list'],
        ['a flow map over two lines', 'resources: [secret.yaml]\n', { 'secret.yaml': 'kind: Secret\nmetadata: { name: core }\nstringData: { note: TEST,\n  model-key: TEST provider key }\n' },
            'secret.yaml: line 3: a flow map not closed on its line'],
        ['a flow list closed at its key\'s indent', 'resources: [deployment.yaml]\n', { 'deployment.yaml': 'kind: Deployment\nspec:\n  args: [a,\n  b]\n' },
            'deployment.yaml: line 3: a flow list not closed on its line'],
        ['a flow map opened at a line\'s end', 'resources: [secret.yaml]\n', { 'secret.yaml': 'kind: Secret\nmetadata: { name: core }\nstringData: {\n  model-key: TEST provider key\n}\n' },
            'secret.yaml: line 3: a flow map not closed on its line'],
        ['a separator before a comment', 'resources: [secret.yaml]\n', { 'secret.yaml': 'kind: ConfigMap\nmetadata: { name: notes }\n--- # the second\nkind: Secret\nmetadata: { name: core }\n' },
            'secret.yaml: line 3: a document\'s mark of a form not read'],
        ['a list at its key\'s own indent', 'resources:\n- secret.yaml\n', { 'secret.yaml': 'kind: ConfigMap\n' }, 'kustomization.yaml: line 1: a list at its key\'s own indent'],
        ['the kustomization\'s own list', 'resources: [\n  deployment.yaml\n]\n', { 'deployment.yaml': 'kind: Deployment\n' }, 'kustomization.yaml: line 1: a flow list not closed on its line'],
    ] as const) assert.equal(await refusalOf(more, files), why, form);
});

test('@lesson a resource\'s manifest or a strategic merge\'s file the settings leave out is not read, so that one of a form the reader does not take goes out of the copy rather than stopping it, listed as named by the settings, by its name, its folder\'s or a link\'s; a kustomization, a patch\'s or a replacement\'s file so named still read, its refusal stopping the copy', async () => {
    const { identity, recipient } = keys();
    const refusedForm = '%YAML 1.2\n---\napiVersion: v1\nkind: Secret\nmetadata: { name: core }\nstringData: { model-key: TEST provider key }\n';
    const notes = 'kind: ConfigMap\nmetadata: { name: notes }\ndata: { note: TEST }\n';
    for (const [more, path, leaves] of [['resources: [secret.yaml, notes.yaml]\n', 'secret.yaml', ['secret.yaml']], ['resources: [keys/secret.yaml, notes.yaml]\n', 'keys/secret.yaml', ['keys']],
        ['resources: [notes.yaml]\npatchesStrategicMerge: [secret.yaml]\n', 'secret.yaml', ['secret.yaml']]] as const) {
        const place = heldPlace();
        const done = await copyFolder(place, recipient, sourceOf(archiveOf(more, { [path]: refusedForm, 'notes.yaml': notes })), leaves, AT);
        assert.deepEqual(done.leftOut, [{ path, why: 'named by the settings' }], path);
        assert.deepEqual(await filesIn(place, identity, done.name), ['kustomization.yaml', 'notes.yaml'], path);
    }
    const linked = Buffer.concat([entryOf('kustomization.yaml', `resources: [secret.yaml]\n${IMAGES}`, '0'), entryOf('secret.yaml', '', '2', 'keys/core.yaml'), entryOf('keys/core.yaml', refusedForm, '0'), Buffer.alloc(1024)]);
    const done = await copyFolder(heldPlace(), recipient, sourceOf(linked), ['keys/core.yaml'], AT);
    assert.deepEqual(done.leftOut, [{ path: 'keys/core.yaml', why: 'named by the settings' }], 'through a link');
    for (const [more, files, leaves, why] of [
        ['patches:\n  - path: p.yaml\n    target: { kind: Secret, name: core }\n', { 'p.yaml': refusedForm }, ['p.yaml'], 'p.yaml: line 1: a line that is no key of the forms read'],
        ['replacements:\n  - path: r.yaml\n', { 'r.yaml': '%YAML 1.2\n---\n- source: { kind: ConfigMap, name: notes, fieldPath: data.note }\n' }, ['r.yaml'], 'r.yaml: line 1: a line that is no key of the forms read'],
        ['resources: [overlay]\n', { 'overlay/kustomization.yaml': '%YAML 1.2\n---\nresources: []\n' }, ['overlay'], 'overlay/kustomization.yaml: line 1: a line that is no key of the forms read'],
    ] as const) {
        const place = heldPlace();
        const refused = await copyFolder(place, recipient, sourceOf(archiveOf(more, files)), leaves, AT).then(() => null, (error: unknown) => error);
        assert.ok(refused instanceof FolderRefused, `${more}: ${String(refused)}`);
        assert.equal(refused.message, why, more);
        assert.deepEqual(place.puts, [], `${more}: nothing put`);
    }
});

test('@lesson what no copy holds found in base64 by the text\'s characters alone, whatever its YAML reader makes of the file: the copies\' key in a file of tabs or of CRLF, in a block whose header or a word before it stands on the line above, a list\'s dash alone below a word, in a scalar folded over lines or by escaped line ends, a word and a blank before its first line and blanks past it, a blank line inside it, in a JSON string of a text that does not parse or by JSON\'s escape of a `+` or a `/` before the mark, or a `+` or a `/` out of step with its groups of four, which a character of UTF-8 gives; the shortest mark, 24 characters in base64', () => {
    const { pem, recipient } = keys();
    const lines = Buffer.from(pem).toString('base64').match(/.{1,64}/g) ?? [];
    const secrets = Buffer.from(JSON.stringify({ note: '>>>???', keys: {}, format: MASKER_SECRETS_FORMAT })).toString('base64');
    assert.equal(secrets.slice(12, 20), 'Pj4+Pz8/', 'a `+` and a `/` before the mark');
    assert.equal(heldOutByContent(Buffer.from(JSON.stringify({ data: { doc: secrets } }).replaceAll('+', '\\u002B')), recipient), 'the masker\'s secrets document', 'a `+` by its escape');
    assert.equal(heldOutByContent(Buffer.from(`{"data": {"doc": "${secrets.replaceAll('/', '\\/')}"}, }`), recipient), 'the masker\'s secrets document', 'a `/` by its escape, in a text that does not parse');
    // A text of ASCII gives a `+` or a `/` only at the end of a group of four; a character of UTF-8 gives one inside a group.
    const euro = Buffer.from(JSON.stringify({ note: '?\u20ac', keys: {}, format: MASKER_SECRETS_FORMAT })).toString('base64');
    assert.deepEqual([euro.indexOf('+'), euro.indexOf('/')], [13, -1], 'a `+` at the second character of a group');
    assert.equal(heldOutByContent(Buffer.from(`doc: ${euro}\n`), recipient), 'the masker\'s secrets document', 'a `+` out of step with its groups of four');
    const accent = Buffer.from(JSON.stringify({ note: 'x?\u00e9', keys: {}, format: MASKER_SECRETS_FORMAT })).toString('base64');
    assert.deepEqual([accent.indexOf('+'), accent.indexOf('/')], [-1, 14], 'a `/` at the third character of a group');
    assert.equal(heldOutByContent(Buffer.from(`doc: ${accent}\n`), recipient), 'the masker\'s secrets document', 'a `/` out of step with its groups of four');
    const mark = Buffer.from(`format:${MASKER_SECRETS_FORMAT}`).toString('base64');
    assert.equal(mark.length, 24);
    assert.equal(heldOutByContent(Buffer.from(`doc: ${mark}\n`), recipient), 'the masker\'s secrets document', 'the shortest mark');
    for (const [form, text] of [
        ['a tab for an indent', `data:\n\tcopies.pem: ${lines.join('')}\n`],
        ['CRLF and a tab', `data:\r\n\tkey: |\r\n${lines.map((line) => `\t  ${line}`).join('\r\n')}\r\n`],
        ['a block of `|2-`', `data:\n  key: |2-\n${lines.map((line) => `    ${line}`).join('\n')}\n`],
        ['a word on the line above', `the copies' key, kept here\n${lines.join('\n')}\n`],
        ['a plain scalar over lines', `data:\n  key: ${lines.join('\n    ')}\n`],
        ['escaped line ends in a quoted scalar', `data:\n  key: "${lines.join('\\n')}"\n`],
        ['escaped line ends in a JSON string of a text that does not parse', `{"data": {"key": "${lines.join('\\n')}"}, }`],
        ['a list\'s dash alone above a block', `-\n  ${lines.join('\n  ')}\n`],
        ['a list\'s dash alone below a word', `args:\n  - --key\n  -\n    ${lines.join('\n    ')}\n`],
        ['a word and a blank before its first line, blanks past it', `key ${lines[0]}   \n  ${lines.slice(1).join('\n  ')}\n`],
        ['a blank line inside it', `data:\n  key: |\n    ${lines.slice(0, 2).join('\n    ')}\n\n    ${lines.slice(2).join('\n    ')}\n`],
    ] as const) assert.equal(heldOutByContent(Buffer.from(text), recipient), 'the copies\' key', form);
});

test('@lesson what no copy holds found with each escape of YAML\'s double-quoted scalars and JSON\'s strings read, once and twice, each line end of YAML\'s an LF and the blanks of a line taken out: the copies\' key\'s base64 joined or parted by each, a character of it by its code, a word and an escape before it, a line ending in a backslash, read or not, a character of the last plane; lines joined by a CR, a tab-indented break, a JSON string\'s escape a break folds; the key as PEM by escaped line ends; the masker\'s document and a JWK by an escaped character, their names escaped; an escape neither reads kept as it stands', () => {
    const { pem, recipient } = keys();
    const held = (text: string): string | null => heldOutByContent(Buffer.from(text), recipient);
    const B = '\\';
    const b64 = Buffer.from(pem).toString('base64');
    const parts = (n: number): string[] => b64.match(new RegExp(`.{1,${n}}`, 'g')) ?? [];
    const byCode = (text: string, at: number): string => `${text.slice(0, at)}${B}u00${text.charCodeAt(at).toString(16)}${text.slice(at + 1)}`;
    const quoted = (value: string): string => `data:\n  key: "${value}"\n`;
    const der = createPrivateKey(pem).export({ type: 'pkcs8', format: 'der' });
    const ends = [['NEL', String.fromCharCode(0x85)], ['LS', String.fromCharCode(0x2028)], ['PS', String.fromCharCode(0x2029)]] as const;
    const [first = '', ...rest] = parts(64);
    for (const [form, text] of [
        ...['n', 'r', 'N', 'L', 'P', 'u000a', 'x0a', 'U0000000a'].map((escape) => [`lines joined by \\${escape}`, quoted(parts(64).join(`${B}${escape}`))] as const),
        ...[['LF', '\n'], ['CRLF', '\r\n'], ...ends].map(([name, end]) => [`lines joined by escaped line breaks of ${name} past a word`, quoted(`the key ${parts(64).join(`${B}${end}    `)}`)] as const),
        ...['t', '\t', ' ', '_', 'v', 'f'].map((escape) => [`groups parted by \\${JSON.stringify(escape)}`, quoted(parts(16).join(`${B}${escape}`))] as const),
        ...['0', 'a', 'b', 'e'].map((escape) => [`a word and \\${escape} before it`, quoted(`a word${B}${escape}${b64}`)] as const),
        ['a character by its code', quoted(byCode(b64, 41))],
        ['groups parted by blanks, plain', `data:\n  key: ${parts(16).join(' ')}\n`],
        ['groups parted by blanks, single-quoted', `data:\n  key: '${parts(76).join(' ')}'\n`],
        ['a file of groups parted by blanks', `${parts(64).join(' ')}\n`],
        ['each line ended by a blank', `data:\n  key: ${parts(64).join(' \n    ')}\n`],
        ...ends.map(([name, end]) => [`lines joined by a raw ${name}`, `${parts(64).join(end)}\n`] as const),
        ['the key as PEM by \\u000a, double-quoted', `stringData:\n  copies.pem: "${pem.replace(/\n/g, `${B}u000a`)}"\n`],
        ['the key as PEM by \\u000a, in JSON', JSON.stringify({ stringData: { key: pem } }).replaceAll(`${B}n`, `${B}u000a`)],
        ['lines joined by \\u000a, in JSON', JSON.stringify({ data: { key: parts(64).join('\n') } }).replaceAll(`${B}n`, `${B}u000a`)],
        ['its DER, each `/` as `\\/`, in JSON that does not parse', `{"data": {"key": "${der.toString('base64').replaceAll('/', `${B}/`)}"}, }`],
        ['its DER in base64url', `data:\n  key: ${der.toString('base64url')}\n`],
        ['lines joined by a raw CR past a word', `the key ${parts(64).join('\r')}\n`],
        ['lines joined by \\r past a word', quoted(`the key ${parts(64).join(`${B}r`)}`)],
        ['lines joined by \\\\r, read twice, past a word', quoted(`the key ${parts(64).join(`${B}${B}r`)}`)],
        ['lines joined by escaped line breaks indented by a tab past a word', quoted(`the key ${parts(64).join(`${B}\n\t`)}`)],
        ['a line ending in a backslash before it', `abc${B}\n${parts(64).join('\n')}\n`],
        ['a line ending in a backslash before it, its lines joined by a raw NEL', `abc${B}${ends[0][1]}${parts(64).join(ends[0][1])}\n`],
        ['a backslash read at a line\'s end before it, its lines joined by \\n', quoted(`abc${B}${B}${B}n${parts(64).join(`${B}n`)}`)],
        ['the same, its first line folded by an escaped CRLF', quoted(`abc${B}${B}${B}n${first.slice(0, 30)}${B}\r\n  ${first.slice(30)}${B}n${rest.join(`${B}n`)}`)],
        ['the same, its lines joined by \\u0085', quoted(`abc${B}${B}${B}n${parts(64).join(`${B}u0085`)}`)],
        ['lines joined by a JSON string\'s \\u000a, one folded by an escaped CRLF', quoted(`${first}${B}${B}u00${B}\r\n  0a${rest.join(`${B}${B}u000a`)}`)],
        ['\\U0010FFFF before it', quoted(`${B}U0010FFFF${b64}`)],
    ] as const) assert.equal(held(text), 'the copies\' key', form);
    const secrets = JSON.stringify({ note: 'TEST', keys: {}, format: MASKER_SECRETS_FORMAT });
    const jwk = JSON.stringify({ kty: 'EC', crv: 'P-256', x: 'a', y: 'b', d: 'abcdefghijklmnopqrstuvwxyz012345' });
    const named = (text: string): string => text.replace(/"([a-z])([a-z]*)":/g, (_, first: string, rest: string) => `"${byCode(first, 0)}${rest}":`);
    assert.deepEqual([held(`data:\n  doc: "${byCode(Buffer.from(secrets).toString('base64'), 13)}"\n`), held(`stringData:\n  secrets: |\n    ${named(secrets)}\n`),
        held(`stringData:\n  secrets: ${JSON.stringify(named(secrets))}\n`)], Array(3).fill('the masker\'s secrets document'), 'by a character, in a block, in a JSON string in a quoted scalar');
    assert.deepEqual([held(`data:\n  doc: "${byCode(Buffer.from(jwk).toString('base64'), 13)}"\n`), held(`stringData:\n  key: |\n    ${named(jwk)}\n`)], Array(2).fill('a private key in JWK'));
    assert.deepEqual([held(`note: form${B}qat: gbsecrets/1\n`), held(`note: "${B}UFFFFFFFF"\n`), held(quoted(byCode(Buffer.from(keys().pem).toString('base64'), 41)))], [null, null, null],
        'an escape neither reads, one past U+10FFFF, another key of the kind');
});

test('@lesson the copies\' key as DER found by its bytes as a writer escapes them in a YAML double-quoted scalar or a JSON string, once and twice: each byte by `\\x`, `\\u` or `\\U`; by YAML\'s escapes of one character, its tab\'s by a backslash and a tab too; its line folded at a space, a blank before the line end too, and broken by an escaped line end, of LF, CRLF, CR, NEL, LS or PS, its next line indented by spaces or a tab; its LF byte as an empty line, as YAML reads one, a blank before it too; as JSON writes it, `/` as `\\/` too; JSON\'s in YAML\'s; a backslash no escape follows; its bytes as characters of UTF-8', () => {
    // A key of the kind whose bytes are each one that a writer escapes in its own way, two spaces among them.
    const bytes = [0x07, 0x08, 0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x1b, 0x22, 0x2f, 0x5c, 0x41, 0x85, 0xa0, 0x20, 0x20, 0x00, 0x7f, 0xff, 0x80, 0x01, 0x1f, 0x9f, 0xfe, 0x30, 0x61, 0x5a, 0x2e, 0x2b, 0x2d, 0x3a, 0x23];
    const key = createPrivateKey({ key: Buffer.from(`302e020100300506032b656e04220420${Buffer.from(bytes).toString('hex')}`, 'hex'), format: 'der', type: 'pkcs8' });
    const recipient = recipientOf(createPublicKey(key).export({ type: 'spki', format: 'pem' }) as string);
    const der = key.export({ type: 'pkcs8', format: 'der' });
    const latin1 = der.toString('latin1');
    const B = '\\';
    const hex = (code: number, width: number): string => code.toString(16).padStart(width, '0');
    // A byte as libyaml's emitter writes it, double-quoted: YAML's escape of one character, else `\\x` and two capitals if unprintable.
    const SHORT: Readonly<Record<number, string>> = { 0x00: '0', 0x07: 'a', 0x08: 'b', 0x09: 't', 0x0a: 'n', 0x0b: 'v', 0x0c: 'f', 0x0d: 'r', 0x1b: 'e', 0x22: '"', 0x5c: B, 0x85: 'N', 0xa0: '_' };
    const yaml = (characters: string): string => [...characters].map((character) => {
        const code = character.charCodeAt(0);
        return SHORT[code] !== undefined ? `${B}${SHORT[code]}` : code < 0x20 || code >= 0x7f ? `${B}x${hex(code, 2).toUpperCase()}` : character;
    }).join('');
    const quoted = (value: string): string => `stringData:\n  key: "${value}"\n`;
    // Its two spaces folded as libyaml folds a long line, the first a line end, the second escaped; an escaped line end before `\\x80`.
    const folded = quoted(yaml(latin1).replace('  ', `\n    ${B} `).replace(`${B}x80`, `${B}\n    ${B}x80`));
    const json = JSON.stringify({ stringData: { key: latin1 } });
    for (const [form, written] of [
        ['each byte by \\x', quoted([...der].map((byte) => `${B}x${hex(byte, 2)}`).join(''))],
        ['each byte by \\u, in JSON', `{"stringData": {"key": "${[...der].map((byte) => `${B}u${hex(byte, 4)}`).join('')}"}}`],
        ['each byte by \\U', quoted([...der].map((byte) => `${B}U${hex(byte, 8)}`).join(''))],
        ['as libyaml writes it', quoted(yaml(latin1))],
        ['folded, its lines ended by LF', folded],
        ['folded, its lines ended by CRLF', folded.replaceAll('\n', '\r\n')],
        ['folded, its lines ended by CR', folded.replaceAll('\n', '\r')],
        ['folded, its lines indented by a tab', folded.replaceAll('\n    ', '\n\t')],
        ['its LF byte as an empty line', quoted(yaml(latin1).replace(`${B}n`, '\n\n    '))],
        ['its LF byte as an empty line, a blank before it', quoted(yaml(latin1).replace(`${B}n`, ' \n\n    '))],
        ['its tab byte by a backslash and a tab', quoted(yaml(latin1).replace(`${B}t`, `${B}\t`))],
        ['folded, a blank before its line end', folded.replace(`\n    ${B} `, ` \n    ${B} `)],
        ['folded, its lines ended by an escaped NEL, LS and PS', folded.replace(`${B}\n    ${B}x80`, `${B}\u0085    ${B}x80`).replace(`${B}x9F`, `${B}\u2028    ${B}x9F`).replace(`${B}xFE`, `${B}\u2029    ${B}xFE`)],
        ['as JSON writes it', json],
        ['as JSON writes it, `/` as `\\/`', json.replaceAll('/', `${B}/`)],
        ['JSON\'s string in YAML\'s', quoted(yaml(JSON.stringify(latin1).slice(1, -1)))],
        ['each byte by \\x but a backslash, no escape past it', quoted([...der].map((byte) => byte === 0x5c ? B : `${B}x${hex(byte, 2)}`).join('').replace(`${B}${B}x41`, `${B}A`))],
    ] as const) assert.equal(heldOutByContent(Buffer.from(written), recipient), 'the copies\' key', form);
    assert.equal(heldOutByContent(Buffer.from(latin1, 'utf8'), recipient), 'the copies\' key', 'its bytes as characters of UTF-8');
    assert.equal(heldOutByContent(Buffer.from(quoted(yaml(latin1))), keys().recipient), null, 'another key of the kind');
});

test('@lesson the copies\' key as PEM found by its block where a blank in its line stops each run of base64: from each mark an end follows, to the next mark or that end, as OpenSSL reads it, and by its body\'s characters wherever they stand: a mark above it that no end closed, its own end missing and another key after it, a mark that begins with an end\'s last dashes, another key\'s block before it or after it, an end no mark opened above it or between them, no line end past its end; its lines apart in a folded YAML block, its end missing too; ended by CR CR LF or by CR, a blank and LF, raw or in a JSON string; double-quoted, folded past an escaped line end, an escaped tab in its line; an end in its last line, another below, or at the 254th character of its line; a blank of Unicode\'s, raw or by `\\_` in a double-quoted scalar, a control character, a NUL, a `=` or a `-` inside its line, though OpenSSL reads none of it; the installation\'s key so written kept', () => {
    const { pem, recipient } = keys();
    const other = keys().pem;
    // A blank in its line, and two words above it that a `#` begins: a run of base64 holding its line begins three lines above it, past the
    // three the check decodes a run from, so that only its PEM's readings find it, whatever comes before.
    const spaced = (key: string, blank = ' '): string => key.replace(/\n(.{8})/, `\n$1${blank}`);
    const words = '# kept here\nfor the copies\n';
    const [begin, end] = ['-----BEGIN PRIVATE KEY-----', '-----END PRIVATE KEY-----'];
    // Forms OpenSSL reads, as they stand or as a reader of YAML or JSON gives them, where the view's line ends leave a blank line, a line of
    // 65 characters or an end past a line's start, which OpenSSL's rules of a block's lines refuse.
    const folded = (value: string): string => `key.pem: >\n${value.trimEnd().split('\n').map((line) => `  ${line}`).join('\n\n')}\n`;
    const body = pem.split('\n')[1];
    for (const [form, text] of [
        ['a blank in its line', `${words}${spaced(pem)}`],
        ['a mark above it that no end closed', `${words}${begin}\n${words}${spaced(pem)}`],
        ['its end missing, another key after it', `${words}${spaced(pem).replace(`${end}\n`, '')}${other}`],
        ['its mark beginning with an end\'s last dashes', `${words}${begin}\nabc\n${end}${spaced(pem).slice(5)}`],
        ['another key\'s block before it', `${other}${words}${spaced(pem)}`],
        ['an end no mark opened between another key\'s block and it', `${other}${end}\n${words}${spaced(pem)}`],
        ['an end no mark opened above it', `${end}\n${words}${spaced(pem)}`],
        ['no line end past its end', `${words}${spaced(pem).trimEnd()}`],
        ['the installation\'s key after it', `${words}${spaced(pem)}${other}`],
        ['its lines apart in a folded YAML block', folded(`${words}${spaced(pem)}`)],
        ['its lines apart in a folded YAML block, its end missing, another key after it', folded(`${words}${spaced(pem).replace(`${end}\n`, '')}${other}`)],
        ['its lines ended by CR CR LF', `${words}${spaced(pem)}`.replaceAll('\n', '\r\r\n')],
        ['its lines ended by CR, a blank and LF', `${words}${spaced(pem)}`.replaceAll('\n', '\r \n')],
        ['its lines ended by CR CR LF, in a JSON string', JSON.stringify({ key: `${words}${spaced(pem)}`.replaceAll('\n', '\r\r\n') })],
        ['double-quoted, folded past an escaped line end, an escaped tab in its line', `key: "${words.replaceAll('\n', '\\n')}${begin}\\n\n    ${body.slice(0, 8)}\\t${body.slice(8)}\\n${end}\\n"\n`],
        ['an end in its last line, another below', `${words}${begin}\n${body.slice(0, 8)} ${body.slice(8, 60)}\n${body.slice(60)}${end}\n${end}\n`],
        ['an end at the 254th character of its line', `${words}${begin}\n  ${body.slice(0, 8)}${' '.repeat(188)}${body.slice(8)}${end}\n`],
        // Six OpenSSL reads none of, the key's base64 whole in them all the same: a non-breaking space, written so or by YAML's `\_`, a NUL.
        ['a non-breaking space inside its line', `${words}${spaced(pem, '\u00a0')}`],
        ['its blank by `\\_`, double-quoted', `key: "${`${words}${spaced(pem, '\\_')}`.replaceAll('\n', '\\n')}"\n`],
        ['a NUL inside its line', `${words}${spaced(pem, '\x00')}`],
        ['a control character inside its line', `${words}${spaced(pem, '\x01')}`],
        ['a `=` inside its line', `${words}${spaced(pem, '=')}`],
        ['a `-` inside its line', `${words}${spaced(pem, '-')}`],
    ] as const) assert.equal(heldOutByContent(Buffer.from(text), recipient), 'the copies\' key', form);
    assert.equal(heldOutByContent(Buffer.from(`${words}${spaced(other)}`), recipient), null, 'the installation\'s key so written');
    assert.equal(heldOutByContent(Buffer.from(folded(`${words}${spaced(other)}`)), recipient), null, 'the installation\'s key in a folded YAML block');
});

test('@lesson the copies\' key as `openssl genpkey` writes it found by its PEM\'s body alone, its characters wherever they stand: from each place its base64 begins, its next 64 characters of base64\'s, all else among them taken out: a mark a YAML fold cuts, in a folded block, double-quoted, single-quoted or plain, and as PyYAML and Psych write it at a narrow width; a header OpenSSL passes over, its lines ended by CR CR LF or by CR, a blank and LF, raw or in a JSON string, in a folded block or double-quoted, an end in its last line, its blank line a NEL; padded base64 past it, folded or ended by CR CR LF; another key\'s body before it; a NUL in a line, which OpenSSL reads up to it in each piece of 254 bytes it reads the line in, a value\'s line from past its quote: raw, a CR past it too, an end in its last line, the line read on past its piece, bytes no character is past the NUL, two NULs in two pieces, a NUL at the next line\'s start, a quote and its mark at its line\'s second piece; double-quoted by `\\0` or `\\x00`, its mark or its end cut by a fold, an end in its last line, a fold or a blank line past the NUL, a fold then an empty line, past an escaped line break, an escaped or raw NEL, LS or PS too, a raw NEL and a blank, or one a NEL ends, the NUL\'s line ended by two NELs, two NULs in two pieces, an LS or a PS by `\\L` or `\\P` past the second, its mark\'s line a piece and the NUL in the next, as PyYAML, Psych and YAML::XS write it or the line read on past it, the NUL past its line\'s second piece and two raw NELs ending it, two NULs and a blank and a raw LS or PS or a raw NEL ending the first\'s piece; in a JSON string, read on past its piece, two characters of two bytes past the NUL, its mark\'s line a piece and the NUL in the next, the line read on past it too, two NULs and a raw NEL ending the first\'s piece, a quote past the NUL in its piece, a value\'s second line past a quote, a quote of the value\'s own before the NUL, its piece to the line\'s end, and past both readings\' pieces too, another value\'s NUL on the line, and in one in a double-quoted scalar, a fold past the NUL, two NULs and a NEL by `\\N` ending the first\'s piece; in a YAML document in a double-quoted scalar, a fold then a raw LS or PS and an empty line past the NUL; the installation\'s key so written kept, and a form OpenSSL reads none of, the NUL\'s piece cutting the body: a file of one line, a quote before its NUL', () => {
    const { pem, recipient } = keys();
    const [other, third] = [keys().pem, keys().pem];
    const words = '# kept here\nfor the copies\n';
    const [begin, end] = ['-----BEGIN PRIVATE KEY-----', '-----END PRIVATE KEY-----'];
    // Forms whose text, or value as libyaml or JSON gives it, holds a block of the key's PEM that OpenSSL reads, where neither its marks nor
    // its lines are what the reading by its block takes, and no run of base64 the check decodes holds it whole in step with its groups of four.
    const formsOf = (key: string): Array<readonly [string, string | Buffer]> => {
        const spacedOf = (pem: string): string => `${pem.split('\n')[1]?.slice(0, 8)} ${pem.split('\n')[1]?.slice(8)}`;
        const [body, spaced] = [key.split('\n')[1] ?? '', spacedOf(key)];
        const headed = `${words}${begin}\na\nb\n\n${body}\n${end}\n`;
        // A value as a folded block or a double-quoted scalar lays it out: each run of line ends one more, each line past the first indented.
        const laid = (value: string): string => value.replace(/\n+/g, (ends) => `\n${ends}`).replace(/\n([^\n])/g, '\n  $1');
        const cut = `  -----END PRIVATE\n  KEY-----\n`;
        // A NUL in one of its lines, which OpenSSL reads in pieces of 254 bytes, each up to its first NUL: the rest of its piece holds no
        // character of the key's, the next piece the key's next ones.
        const last = `${body.slice(8, 60)}\n${body.slice(60)}${end}\n${end}\n`;
        return [
            ['its end cut by a fold, in a folded block', `key: >\n  # kept here\n\n  for the copies\n\n  ${begin}\n\n  ${spaced}\n\n${cut}`],
            ['its mark cut by a fold, double-quoted', `key: "# kept here\n\n  for the copies\n\n  -----BEGIN\n  PRIVATE KEY-----\n\n  ${spaced}\n\n  ${end}\n\n  "\n`],
            ['its end cut by a fold, single-quoted', `key: '# kept here\n\n  for the copies\n\n  ${begin}\n\n  ${spaced}\n\n${cut}\n  '\n`],
            ['its end cut by a fold, plain', `key: kept here\n\n  for the copies\n\n  ${begin}\n\n  ${spaced}\n\n${cut}`],
            ['as PyYAML writes it folded at a width of 5', `"key": >\n  # kept\n  here\n\n  for the\n  copies\n\n  -----BEGIN\n  PRIVATE\n  KEY-----\n\n  ${body}\n\n  -----END\n  PRIVATE\n  KEY-----\n`],
            ['as PyYAML writes it single-quoted at a width of 5', `'key': '#\n  kept\n  here\n\n  for the\n  copies\n\n  -----BEGIN\n  PRIVATE\n  KEY-----\n\n  ${body}\n\n  -----END\n  PRIVATE\n  KEY-----\n\n  '\n`],
            ['as PyYAML writes it at a width of 8', `key: '# kept\n  here\n\n  for the\n  copies\n\n  -----BEGIN\n  PRIVATE\n  KEY-----\n\n  ${body}\n\n  -----END\n  PRIVATE\n  KEY-----\n\n  '\n`],
            ['as Psych writes it double-quoted at a width of 5', `---\nkey: "#\n  kept\n  here\\nfor\n  the copies\\n-----BEGIN\n  PRIVATE\n  KEY-----\\n${body}\\n-----END\n  PRIVATE\n  KEY-----\\n "\n`],
            ['a header, its lines ended by CR CR LF', headed.replaceAll('\n', '\r\r\n')],
            ['a header, its lines ended by CR, a blank and LF', headed.replaceAll('\n', '\r \n')],
            ['a header, its lines ended by CR CR LF, in a JSON string', JSON.stringify({ key: headed.replaceAll('\n', '\r\r\n') })],
            ['a header, in a folded block', `key: >\n  ${laid(headed).trimEnd()}\n`],
            ['a header, double-quoted', `key: "${laid(headed)}"\n`],
            ['a header, an end in its last line, another below', `${words}${begin}\na\nb\n\n${body}\nAAAA${end}\n${end}\n`],
            ['a header, its blank line a NEL', `${words}${begin}\na\nb\n\u0085\n${body}\n${end}\n`],
            ['padded base64 past it, in a folded block', `key.pem: >\n  # kept here\n\n  for the copies\n\n  ${begin}\n\n  ${spaced}AA==\n\n  ${end}\n`],
            ['padded base64 past it, its lines ended by CR CR LF', `${words}${begin}\n${spaced}AAA=\n${end}\n`.replaceAll('\n', '\r\r\n')],
            ['another key\'s body before it', `key: >\n  ${begin}\n\n  ${spacedOf(third)}\n\n${cut}\n  # kept here\n\n  for the copies\n\n  ${begin}\n\n  ${spaced}\n\n${cut}`],
            ['a NUL in a line, an end in its last line, another below', `${begin}\n${body.slice(0, 8)}\x00QQQQ\n${last}`],
            ['a NUL in a line, a CR past it, an end in its last line', `${begin}\n${body.slice(0, 8)}\x00QQQQ\rAAAA\n${last}`],
            ['a NUL in a line read on past its piece of 254 bytes, an end in its last line', `${begin}\n${body.slice(0, 8)}\x00${'Q'.repeat(245)}${last}`],
            ['a NUL in a line read on past its piece, bytes no character is past it, an end in its last line', Buffer.concat([Buffer.from(`${begin}\n${body.slice(0, 8)}\x00`), Buffer.alloc(100, 0xff), Buffer.from(`${'Q'.repeat(145)}${last}`)])],
            ['two NULs in a line, each in a piece of 254 bytes, an end in its last line', `${begin}\n${body.slice(0, 8)}\x00${'Q'.repeat(245)}${body.slice(8, 16)}\x00${'Q'.repeat(245)}${body.slice(16, 60)}\n${body.slice(60)}${end}\n${end}\n`],
            ['a NUL in a line and at the next line\'s start, an end in its last line', `${begin}\n${body.slice(0, 8)}\x00QQQQ\n\x00AAAA\n${last}`],
            // A quote in a file's line, which counts its pieces from its first byte all the same, as OpenSSL reads the file.
            ['a NUL in a line past a quote and its mark at its second piece, an end in its last line', `"${'Q'.repeat(253)}${begin}${' '.repeat(227)}${body.slice(0, 8)}\x00${'Q'.repeat(245)}${last}`],
            ['a NUL by `\\0`, its end cut by a fold, double-quoted', `key: "${begin}\\n${body.slice(0, 8)}\\0QQQQ\\n${body.slice(8)}\\n-----END PRIVATE\n  KEY-----\\n"\n`],
            ['a NUL by `\\x00`, its mark cut by a fold, double-quoted', `key: "-----BEGIN\n  PRIVATE KEY-----\\n${body.slice(0, 30)}\\x00AAAA\\n${body.slice(30)}\\n${end}\\n"\n`],
            ['a NUL in a line, an end in its last line, double-quoted', `key: "${begin}\\n${body.slice(0, 8)}\\0QQQQ\\n${body.slice(8, 60)}\\n${body.slice(60)}${end}\\n${end}\\n"\n`],
            ['a NUL in a line, a fold past it, double-quoted', `key: "${begin}\\n${body.slice(0, 8)}\\0\n  QQQQ\\n${body.slice(8)}\\n-----END PRIVATE\n  KEY-----\\n"\n`],
            ['a NUL in a line, a blank line past it, double-quoted', `key: "${begin}\\n${body.slice(0, 8)}\\0QQQQ\n\n  ${body.slice(8)}\\n-----END PRIVATE\n  KEY-----\\n"\n`],
            ['a NUL in a line, a fold then an empty line past it, double-quoted', `key: "${begin}\\n${body.slice(0, 8)}\\0QQQQ\n  AAAA\n\n  ${body.slice(8)}\\n-----END PRIVATE\n  KEY-----\\n"\n`],
            ['a NUL in a line, a fold then an escaped line break and an empty line past it, double-quoted', `key: "${begin}\\n${body.slice(0, 8)}\\0QQQQ\n  AAAA\\\n\n  ${body.slice(8)}\\n-----END PRIVATE\n  KEY-----\\n"\n`],
            ...([['an escaped NEL', '\\\u0085'], ['an escaped LS', '\\\u2028'], ['an escaped PS', '\\\u2029'], ['a NEL', '\u0085'], ['an LS', '\u2028'], ['a PS', '\u2029']] as const).map(([name, brk]) =>
                [`a NUL in a line, a fold then ${name} and an empty line past it, double-quoted`, `key: "${begin}\\n${body.slice(0, 8)}\\0QQQQ\n  AAAA${brk}\n  ${body.slice(8)}\\n-----END PRIVATE\n  KEY-----\\n"\n`] as const),
            ['a NUL in a line, a fold then an empty line a NEL ends past it, double-quoted', `key: "${begin}\\n${body.slice(0, 8)}\\0QQQQ\n  AAAA\n\u0085  ${body.slice(8)}\\n-----END PRIVATE\n  KEY-----\\n"\n`],
            ['a NUL in a line, a fold then a NEL, a blank and an empty line past it, double-quoted', `key: "${begin}\\n${body.slice(0, 8)}\\0QQQQ\n  AAAA\u0085 \n  ${body.slice(8)}\\n-----END PRIVATE\n  KEY-----\\n"\n`],
            // Two NELs, YAML's line breaks, the second an empty line: the NUL's line ends at the first, as libyaml reads it.
            ['a NUL in a line ended by two NELs, double-quoted', `key: "${begin}\\n${body.slice(0, 8)}\\0QQQQ\u0085\u0085  ${body.slice(8)}\\n-----END PRIVATE\n  KEY-----\\n"\n`],
            // An LS or a PS by its escape, three bytes as a reader gives it, in a piece past its NUL: the next piece is the key's only so counted.
            ...([['an LS', 'L'], ['a PS', 'P']] as const).map(([name, letter]) =>
                [`two NULs in a line, each in a piece of 254 bytes, ${name} by \`\\${letter}\` past the second in its piece, double-quoted`, `key: "${begin}\\n${body.slice(0, 8)}\\0${'Q'.repeat(245)}${body.slice(8, 20)}\\0QQQ\\${letter}${'Q'.repeat(235)}${body.slice(20)}\\n-----END PRIVATE\n  KEY-----\\n"\n`] as const),
            // A value's line read in pieces from past the quote that opens it, as its reader gives it: its mark's line a piece, the NUL in the next.
            ['its mark\'s line a piece of 254 bytes, a NUL in the next, as PyYAML, Psych and YAML::XS write it', `key: "${begin}${' '.repeat(227)}${body.slice(0, 8)}\\0${'Q'.repeat(245)}\\n${body.slice(8)}\\n-----END\n  PRIVATE KEY-----\\n"\n`],
            ['its mark\'s line a piece of 254 bytes, a NUL in the next, the line read on past it, double-quoted', `key: "-----BEGIN PRIVATE\n  KEY-----${' '.repeat(227)}${body.slice(0, 8)}\\0${'Q'.repeat(245)}${body.slice(8)}\\n${end}\\n"\n`],
            ['a NUL in a line past its second piece, two raw NELs ending it, double-quoted', `key: "-----BEGIN PRIVATE\n  KEY-----\\n${body.slice(0, 8)}\n  ${'\\ '.repeat(248)}\\0${'Q'.repeat(142)}\u0085\u0085  ${body.slice(8)}\\n-----END PRIVATE\n  KEY-----\\n"\n`],
            // A raw line break ending a NUL's piece, as libyaml gives it: a NEL a space, an LS or a PS itself, the blank before it gone; the
            // second NUL's piece then ends where the key's next characters begin.
            ...([['an LS', '\u2028'], ['a PS', '\u2029']] as const).map(([name, brk]) =>
                [`two NULs in a line, a blank and a raw ${name} ending the first's piece, double-quoted`, `key: "${begin}\\n${body.slice(0, 8)}\\0${'Q'.repeat(242)} ${brk}${body.slice(8, 20)}\\0${'Q'.repeat(241)}${body.slice(20)}\\n-----END PRIVATE\n  KEY-----\\n"\n`] as const),
            ['two NULs in a line, a raw NEL ending the first\'s piece, double-quoted', `key: "${begin}\\n${body.slice(0, 8)}\\0${'Q'.repeat(244)}\u0085${body.slice(8, 20)}\\0${'Q'.repeat(241)}${body.slice(20)}\\n-----END PRIVATE\n  KEY-----\\n"\n`],
            ['a NUL in a line, an end in its last line, in a JSON string', JSON.stringify({ key: `${begin}\n${body.slice(0, 8)}\x00QQQQ\n${last}` })],
            ['a NUL in a line read on past its piece, two characters of two bytes past it, in a JSON string', JSON.stringify({ key: `${begin}\n${body.slice(0, 8)}\x00\u00e9\u00e9${'Q'.repeat(241)}${last}` })],
            // Its mark again past the NUL, where the reading by its block stops; a raw NEL, which a JSON string keeps, two bytes.
            ['its mark\'s line a piece of 254 bytes, a NUL in the next, in a JSON string', JSON.stringify({ key: `${begin}${' '.repeat(227)}${body.slice(0, 8)}\x00${begin}${'Q'.repeat(218)}\n${body.slice(8)}\n${end}\n` })],
            ['its mark\'s line a piece of 254 bytes, a NUL in the next, the line read on past it, in a JSON string', JSON.stringify({ key: `${begin}${' '.repeat(227)}${body.slice(0, 8)}\x00${begin}${'Q'.repeat(218)}${body.slice(8)}\n${end}\n` })],
            ['a quote past the NUL in its piece, in a JSON string', JSON.stringify({ key: `${begin}\n${body.slice(0, 8)}\x00QQ"QQ\n${last}` })],
            // A value's lines as OpenSSL reads them begin at their start, past the quote that opens the value or anywhere the NUL's piece runs to
            // the line's end: a quote on a later line, a quote of the value's own, another value's NUL on the line.
            ['a NUL in a value\'s second line, past a quote and its mark at its second piece, in a JSON string', JSON.stringify({ key: `x\n"${'Q'.repeat(253)}${begin}${' '.repeat(227)}${body.slice(0, 8)}\x00${'Q'.repeat(100)}\r${'Q'.repeat(144)}${body.slice(8)}\n${end}\n` })],
            ['a NUL past a quote of the value\'s own, its piece to the line\'s end, in a JSON string', JSON.stringify({ key: `${'Q'.repeat(20)}"${'Q'.repeat(233)}${begin}${' '.repeat(227)}${body.slice(0, 8)}\x00${'Q'.repeat(50)}\u0085${'Q'.repeat(48)}\n${body.slice(8)}\n${end}\n` })],
            ['a NUL past a quote of the value\'s own, its piece to the line\'s end and past the pieces from the line\'s start and from the quote, in a JSON string', JSON.stringify({ key: `${'Q'.repeat(20)}"${'Q'.repeat(233)}${begin}${' '.repeat(227)}${body.slice(0, 8)}\x00${'Q'.repeat(100)}\u0085${'Q'.repeat(141)}\n${body.slice(8)}\n${end}\n` })],
            ['two NULs in a line, another value\'s NUL before them on the line, in a JSON string', JSON.stringify({ a: 'x\x00y', key: `${begin}${' '.repeat(227)}${body.slice(0, 8)}\x00${'Q'.repeat(99)}\u0085${'Q'.repeat(126)}\x00${'Q'.repeat(17)}\n${body.slice(8)}\n${end}\n` })],
            ['two NULs in a line, a raw NEL ending the first\'s piece, in a JSON string', JSON.stringify({ key: `${begin}\n${body.slice(0, 8)}\x00${begin}${'Q'.repeat(216)}\u0085${body.slice(8, 20)}\x00${'Q'.repeat(241)}${body.slice(20)}\n${end}\n` })],
            ['a NUL in a line, a fold past it, in a JSON string in a double-quoted scalar', `key: "{\\"key\\": \\"${begin}\\\\n${body.slice(0, 8)}\\\\u0000\n  QQQQ\\\\n${body.slice(8, 60)}\\\\n${body.slice(60)}${end}\\\\n${end}\\\\n\\"}"\n`],
            ['two NULs in a line, a NEL by `\\N` ending the first\'s piece, in a JSON string in a double-quoted scalar', `key: "{\\"key\\":\\"${begin}\\\\n${body.slice(0, 8)}\\\\u0000${begin}${'Q'.repeat(216)}\\N${body.slice(8, 20)}\\\\u0000${'Q'.repeat(241)}${body.slice(20)}\\\\n${end}\\\\n\\"}"\n`],
            // A YAML document in a double-quoted scalar, its own scalar's NUL line folded on, then ended by a raw LS or PS the first reading keeps
            // before an LF: read again, that LF a line break and the next line the key's, as the readers give it.
            ...([['an LS', '\u2028'], ['a PS', '\u2029']] as const).map(([name, brk]) =>
                [`a NUL in a line, a fold then ${name} and an empty line past it, in a YAML document in a double-quoted scalar`, `outer: "key: \\"${begin}\\\\n${body.slice(0, 8)}\\\\0QQQQ\\n  AAAA${brk}\n  ${body.slice(8)}\\\\n-----END PRIVATE\\n  KEY-----\\\\n\\"\\n"\n`] as const),
        ];
    };
    const bytesOf = (text: string | Buffer): Buffer => (typeof text === 'string' ? Buffer.from(text) : text);
    for (const [form, text] of formsOf(pem)) assert.equal(heldOutByContent(bytesOf(text), recipient), 'the copies\' key', form);
    for (const [form, text] of formsOf(other)) assert.equal(heldOutByContent(bytesOf(text), recipient), null, `the installation's key, ${form}`);
    // A file's NUL line counted from its first byte, as OpenSSL reads the file: a quote before its NUL moves no piece.
    const [b8, rest] = [pem.split('\n')[1]?.slice(0, 8), pem.split('\n')[1]?.slice(8)];
    assert.equal(heldOutByContent(Buffer.from(`"${b8}\x00${'Q'.repeat(245)}${rest}`), recipient), null, 'a file of one line, a quote before its NUL');
});

test('@lesson the copies\' key as another tool writes it, PKCS#8 of version 1 with its public key, found by its PEM\'s block alone, as OpenSSL reads it: from each mark an end follows, to the next mark or that end: alone, a header OpenSSL passes over before a blank line, in a YAML block, by escaped line ends in a double-quoted scalar, a mark above it that no end closed, its own end missing and another key after it, a mark that begins with an end\'s last dashes, another key\'s block before it or after it, an end no mark opened above it or between them, no line end past its end; and its blank by `\\_` there, a non-breaking space OpenSSL reads none of, which the check\'s scan reads as a blank; the installation\'s key so written kept', () => {
    const { pem, recipient } = keys();
    // Its DER of 83 bytes, which OpenSSL reads as the same key: neither the body the check reads by its characters, which begins as version
    // 0's, nor a DER its bytes or its base64 give, so that only its block gives the key.
    const versionOne = (key: string): string => {
        const der = createPrivateKey(key).export({ type: 'pkcs8', format: 'der' });
        const raw = createPublicKey(key).export({ type: 'spki', format: 'der' }).subarray(-32);
        const one = Buffer.concat([Buffer.from('3051020101', 'hex'), der.subarray(5), Buffer.from('812100', 'hex'), raw]);
        return `-----BEGIN PRIVATE KEY-----\n${one.toString('base64').replace(/.{64}/g, '$&\n')}\n-----END PRIVATE KEY-----\n`;
    };
    const [own, other] = [versionOne(pem), versionOne(keys().pem)];
    const words = '# kept here\nfor the copies\n';
    const [begin, end] = ['-----BEGIN PRIVATE KEY-----', '-----END PRIVATE KEY-----'];
    for (const [form, text] of [
        ['alone', `${words}${own}`],
        ['a header OpenSSL passes over before a blank line', `${words}${own.replace('-----\n', '-----\na\nb\n\n')}`],
        ['in a YAML block', `key: |\n${own.trimEnd().split('\n').map((line) => `  ${line}`).join('\n')}\n`],
        ['by escaped line ends, double-quoted', `key: "${own.replaceAll('\n', '\\n')}"\n`],
        ['a mark above it that no end closed', `${words}${begin}\n${words}${own}`],
        ['its end missing, another key after it', `${words}${own.replace(`${end}\n`, '')}${other}`],
        ['its mark beginning with an end\'s last dashes', `${words}${begin}\nabc\n${end}${own.slice(5)}`],
        ['another key\'s block before it', `${other}${words}${own}`],
        ['an end no mark opened between another key\'s block and it', `${other}${end}\n${words}${own}`],
        ['an end no mark opened above it', `${end}\n${words}${own}`],
        ['no line end past its end', `${words}${own.trimEnd()}`],
        ['the installation\'s key after it', `${words}${own}${other}`],
        // A non-breaking space inside its line, which OpenSSL reads as no blank: found as the check's scan reads YAML's `\_`, a blank.
        ['its blank by `\\_`, double-quoted', `key: "${own.replace(/\n(.{8})/, '\n$1\\_').replaceAll('\n', '\\n')}"\n`],
    ] as const) assert.equal(heldOutByContent(Buffer.from(text), recipient), 'the copies\' key', form);
    assert.equal(heldOutByContent(Buffer.from(`${words}${other}`), recipient), null, 'the installation\'s key so written');
});

test('@lesson the check by content reads a file whole in a time its size bounds, where a regular expression would end the stack or search again past an end never come, the copy failing or waiting with no file named: 1.6 million short lines of base64\'s characters, 60,000 PEM marks with no end or before one end, 30,000 blocks of nothing, 10,000 beginnings of the copies\' key\'s body with no key, 3.5 million empty lines in a row, a backslash before them too, 3.5 million blanks in a row, half a million lines of a NUL past an escape', () => {
    const { recipient } = keys();
    assert.equal(heldOutByContent(Buffer.from('a\n'.repeat(1_600_000)), recipient), null, 'short lines');
    const [begin, end] = ['-----BEGIN PRIVATE KEY-----\n', '-----END PRIVATE KEY-----\n'];
    const bodies = Array.from({ length: 10_000 }, () => `MC4CAQAwBQYDK2VuBCIE${randomBytes(33).toString('base64')}\n`).join('');
    for (const [shape, text] of [['marks with no end', begin.repeat(60_000)], ['marks before one end', `${begin.repeat(60_000)}${end}`], ['blocks of nothing', `${begin}${end}`.repeat(30_000)],
        ['beginnings of the body with no key', bodies], ['empty lines in a row', '\n'.repeat(3_500_000)], ['a backslash and empty lines in a row', `\\${'\n'.repeat(3_500_000)}`],
        ['blanks in a row', ' '.repeat(3_500_000)], ['lines of a NUL past an escape', `\\n${'\x00\n'.repeat(500_000)}`]] as const) {
        const started = performance.now();
        assert.equal(heldOutByContent(Buffer.from(text), recipient), null, shape);
        assert.ok(performance.now() - started < 3000, `${shape} read in ${Math.round(performance.now() - started)} ms`);
    }
});

test('@lesson a file whose base64, nested, gives the check past 16 times its size and 64 KiB refused before anything is put, by its name, where the copy would wait with no file named: 16 levels of 1000 x\'s; named in the settings\' list, left out unread; each text its base64 gives read once, so that a Secret of a values file of 150 certificates, its base64 nested twice, is read whole; the copies\' key four levels down found, four levels of no key, twelve levels of 300 x\'s within 64 KiB more and 2 MB of base64 read whole', async () => {
    const { pem, recipient } = keys();
    const nested = (text: string, levels: number): string => (levels === 0 ? text : nested(Buffer.from(text).toString('base64').replace(/.{76}/g, '$&\n'), levels - 1));
    const deep = nested('x'.repeat(1000), 16);
    const started = performance.now();
    assert.equal(heldOutByContent(Buffer.from(deep), recipient), READ_PAST, 'sixteen levels');
    assert.ok(performance.now() - started < 3000, `sixteen levels read in ${Math.round(performance.now() - started)} ms`);
    assert.equal(await refusalOf('', { 'notes/deep.txt': deep }), 'notes/deep.txt: base64 nested past what the check reads');
    const done = await copyFolder(heldPlace(), recipient, sourceOf(archiveOf('', { 'notes/deep.txt': deep })), ['notes/deep.txt'], AT);
    assert.deepEqual(done.leftOut, [{ path: 'notes/deep.txt', why: 'named by the settings' }]);
    // Each run from each of its first three lines, each text once: the Secret gives the check 7 times its bytes, 19 without the once.
    const fold = (base64: string, indent: string): string => base64.replace(/.{1,76}/g, `${indent}$&\n`);
    const bundle = Array.from({ length: 150 }, () => `-----BEGIN CERTIFICATE-----\n${randomBytes(1300).toString('base64').replace(/.{1,64}/g, '$&\n')}-----END CERTIFICATE-----\n`).join('');
    const values = `caBundle: |\n${fold(Buffer.from(bundle).toString('base64'), '  ')}`;
    const secret = `apiVersion: v1\nkind: Secret\nmetadata:\n  name: values\ndata:\n  values.yaml: |\n${fold(Buffer.from(values).toString('base64'), '    ')}`;
    assert.equal(heldOutByContent(Buffer.from(secret), recipient), null, 'a Secret of a values file of 150 certificates');
    assert.equal(heldOutByContent(Buffer.from(nested(pem, 4)), recipient), 'the copies\' key', 'its key four levels down');
    // Four levels give the check 12 times their bytes, within 64 KiB; twelve of 300 x's 18 times, past 16 times and within 64 KiB more;
    // 2 MB of base64 on one line 0.75 times them, past 64 KiB.
    assert.equal(heldOutByContent(Buffer.from(nested('x'.repeat(1000), 4)), recipient), null, 'four levels of no key');
    assert.equal(heldOutByContent(Buffer.from(nested('x'.repeat(300), 12)), recipient), null, 'twelve levels of 300 x\'s');
    assert.equal(heldOutByContent(Buffer.from(randomBytes(1_500_000).toString('base64')), recipient), null, '2 MB of base64');
});

test('@lesson a manifest nested past 512 levels refused before anything is put, by its file and its line, where the stack would end the copy naming none: a YAML flow list 4300 deep, a JSON list or map 513 deep, at its line; 512 levels, brackets in a string and 600 collections side by side read; a JSON file of the folder 100000 deep read whole for what no copy holds', async () => {
    const yaml = `apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: c\ndata:\n  a: ${'['.repeat(4300)}${']'.repeat(4300)}\n`;
    assert.equal(await refusalOf('resources: [deep.yaml]\n', { 'deep.yaml': yaml }), 'deep.yaml: line 6: a collection nested past 512 levels');
    const json = `{"kind": "ConfigMap", "metadata": {"name": "c"}, "data": {"a": ${'['.repeat(600)}${']'.repeat(600)}}}\n`;
    assert.equal(await refusalOf('resources: [deep.json]\n', { 'deep.json': json }), 'deep.json: line 1: a collection nested past 512 levels');
    // The document's map and its data's hold two levels: 510 more make 512.
    const manifest = (a: string): string => `{"kind": "ConfigMap", "metadata": {"name": "c"}, "data": {"a": ${a}}}\n`;
    const lists = (n: number): string => `${'['.repeat(n)}${']'.repeat(n)}`;
    const maps = (n: number): string => `${'{"a": '.repeat(n)}1${'}'.repeat(n)}`;
    for (const [form, a] of [['512 levels of lists', lists(510)], ['512 levels of maps', maps(510)], ['brackets in a string', `"${'['.repeat(600)}"`],
        ['brackets past an escaped quote', `"\\"${'['.repeat(600)}"`], ['600 lists side by side', `[${Array(600).fill('[]').join(', ')}]`],
        ['600 maps side by side', `[${Array(600).fill('{}').join(', ')}]`]] as const) {
        const done = await copyFolder(heldPlace(), keys().recipient, sourceOf(archiveOf('resources: [deep.json]\n', { 'deep.json': manifest(a) })), [], AT);
        assert.deepEqual(done.leftOut, [], form);
    }
    for (const [form, text, line] of [['513 levels of lists', manifest(lists(511)), 1], ['513 levels of maps', manifest(maps(511)), 1],
        ['on its line', `{\n  "kind": "ConfigMap",\n  "metadata": {"name": "c"},\n  "data": {"a": ${lists(511)}}\n}\n`, 4]] as const) {
        assert.equal(await refusalOf('resources: [deep.json]\n', { 'deep.json': text }), `deep.json: line ${line}: a collection nested past 512 levels`, form);
    }
    const buried = `${'{"a":'.repeat(100000)}{"kty":"OKP","d":"x"}${'}'.repeat(100000)}`;
    assert.equal(heldOutByContent(Buffer.from(buried), keys().recipient), 'a private key in JWK');
});

test('@lesson an archive that gives a name twice refused before anything is put, by that name: the provider\'s key in its first entry, the configuration reading its last, written `./m.yaml` then `m.yaml` or `m.yaml` twice; a folder\'s entry twice', async () => {
    const { recipient } = keys();
    const kustomization = entryOf('./kustomization.yaml', `resources:\n  - m.yaml\n${IMAGES}`, '0');
    const key = 'apiVersion: v1\nkind: Secret\nmetadata:\n  name: core\nstringData:\n  model-key: TEST provider key\n';
    const notes = 'apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: notes\ndata:\n  note: TEST\n';
    for (const [form, entries, name] of [
        ['`./m.yaml` then `m.yaml`', [entryOf('./m.yaml', key, '0'), entryOf('m.yaml', notes, '0')], 'm.yaml'],
        ['`m.yaml` twice', [entryOf('m.yaml', key, '0'), entryOf('m.yaml', notes, '0')], 'm.yaml'],
        ['a folder\'s entry twice', [entryOf('m.yaml', notes, '0'), entryOf('keys/', '', '5'), entryOf('keys/', '', '5')], 'keys'],
    ] as const) {
        const place = heldPlace();
        const refused = await copyFolder(place, recipient, sourceOf(Buffer.concat([kustomization, ...entries, Buffer.alloc(1024)])), [], AT).then(() => null, (error: unknown) => error);
        assert.ok(refused instanceof FolderRefused, `${form}: ${String(refused)}`);
        assert.deepEqual([refused.message, place.puts], [`${name}: a name the archive gives twice`, []], form);
    }
});

test('@lesson a path a kustomization writes holding a control character refused before anything is put, by the kustomization and its entry, so that neither the record nor the log carries one: a generator\'s file outside the folder, a resource outside it or remote, each by an escape of an LS, a NEL, an LF or a PS', async () => {
    const B = '\\';
    for (const [more, where] of [
        [`secretGenerator:\n  - name: x\n    files:\n      - "../outside${B}u2028forged"\n`, 'secretGenerator\'s entry 1'],
        [`resources:\n  - "https://example.invalid/r${B}u0085x"\n`, 'resources\'s entry 1'],
        [`resources:\n  - "../base${B}nforged"\n`, 'resources\'s entry 1'],
        [`resources:\n  - "../base${B}u2029forged"\n`, 'resources\'s entry 1'],
    ] as const) assert.equal(await refusalOf(more, {}), `kustomization.yaml: ${where} names a path holding a control character`, more);
});

test('@lesson an entry whose name or link holds a control character, a line end among them, refused before anything is put, its characters written as escapes in the refusal', async () => {
    const { recipient } = keys();
    for (const [name, link, shown] of [
        ['notes\n.txt', '', 'notes\\u000a.txt'],
        ['a\rb.yaml', '', 'a\\u000db.yaml'],
        ['tab\tname', '', 'tab\\u0009name'],
        ['del\u007f', '', 'del\\u007f'],
        ['nel\u0085', '', 'nel\\u0085'],
        ['ls\u2028x', '', 'ls\\u2028x'],
        ['to-notes', 'notes\n.txt', 'to-notes'],
        ['../notes\n.txt', '', '../notes\\u000a.txt'],
    ] as const) {
        const place = heldPlace();
        const tar = Buffer.concat([entryOf('kustomization.yaml', IMAGES, '0'), entryOf(name, link === '' ? 'TESTVALUE\n' : '', link === '' ? '0' : '2', link), Buffer.alloc(1024)]);
        const refused = await copyFolder(place, recipient, sourceOf(tar), [], AT).then(() => null, (error: unknown) => error);
        assert.ok(refused instanceof FolderRefused, `${JSON.stringify(name)}: ${String(refused)}`);
        assert.equal(refused.message, `${shown}: an entry's name or link holding a control character`);
        assert.deepEqual(place.puts, [], `${JSON.stringify(name)}: nothing put`);
    }
});

test('@lesson the folder\'s copy\'s version, its database image\'s tag: the root\'s, its newTag beside a digest, a reached kustomization\'s where the root gives none, the root\'s first; refused where none gives one, a digest alone names the image, or it is no tag of Docker\'s', async () => {
    const { recipient } = keys();
    const image = (fields: string): string => `images:\n  - { name: genesysbrain/core, newTag: other }\n  - { name: genesysbrain/database, ${fields} }\n`;
    const only = (text: string, more: Buffer[] = []): Buffer => Buffer.concat([entryOf('kustomization.yaml', text, '0'), ...more, Buffer.alloc(1024)]);
    const named = async (tar: Buffer): Promise<string> => (await copyFolder(heldPlace(), recipient, sourceOf(tar), [], AT)).name;
    assert.equal(await named(only(image('newTag: v1.2.3_rc-4'))), 'folder/20261218T110000.000Z-v1.2.3_rc-4');
    assert.equal(await named(only(image(`newTag: v1.2.4, digest: "sha256:${'ab'.repeat(32)}"`))), 'folder/20261218T110000.000Z-v1.2.4');
    const nested = entryOf('base/kustomization.yaml', image('newTag: nested1'), '0');
    assert.equal(await named(only(`resources: [base]\n${image('newName: localhost/genesysbrain/database')}`, [nested])), 'folder/20261218T110000.000Z-nested1');
    assert.equal(await named(only(`resources: [base]\n${image('newTag: root1')}`, [nested])), 'folder/20261218T110000.000Z-root1', 'the root\'s first');
    for (const [text, why] of [[image('newName: localhost/genesysbrain/database'), /no tag of the image genesysbrain\/database/],
        ['resources: [../genesysbrain/deploy/kubernetes]\n', /no tag of the image/], [image('newTag: <tag>'), /not one of Docker's/],
        [image(`newTag: ${'v'.repeat(129)}`), /not one of Docker's/], [image('newTag: .v1'), /not one of Docker's/], [image('newTag: 0755'), /not a string/],
        [image(`digest: "sha256:${'ab'.repeat(32)}"`), /^kustomization\.yaml: the image genesysbrain\/database named by its digest alone, where its newTag must be the tag it was built under/]] as const) {
        const place = heldPlace();
        await assert.rejects(copyFolder(place, recipient, sourceOf(only(text)), [], AT), (error: unknown) => error instanceof FolderRefused && why.test(error.message));
        assert.deepEqual(place.puts, [], String(why));
    }
});

// @lesson -- red with the images' tag taken off the commit alone (deploy/README.md, section 3), so that an installation of a release names no
// release; with one of whoever installs in the release's place, which a restore's clone does not hold; with a tag the folder's copy or a
// restore's `git checkout` does not take; or with a restore's images under the name git gives that day (section 10), another than the folder's
// once the commit has a tag of its own, so that its pods find no image.
test('@lesson the tag the guide builds the images under -- the release\'s own at its tag, git\'s name for a commit past it, the commit\'s twelve digits in a clone with no release\'s tag, whatever tags of their own whoever installs put there -- names the folder\'s copy; git checks the source out by the version read back from that name in a clone of the releases\' tags alone, and a restore builds under that version, whatever tags came since', async () => {
    const root = scratch();
    const { recipient } = keys();
    const [line = ''] = /^TAG=.*$/mu.exec(guideBlock('TAG=$(')) ?? [];
    // The guide for a Mac names what it keeps before an upgrade by the same words.
    const [, onAMac = ''] = /^B="\$GB\/before-\$\(git -C "\$GB\/genesysbrain" (describe .*)\)"; NEW=/mu.exec(readFileSync(join(import.meta.dirname, '../../docs/guide/install-mac.md'), 'utf8')) ?? [];
    assert.equal(`TAG=$(git ${onAMac})`, line);
    const git = (at: string, ...args: string[]): string => {
        const run = spawnSync('git', ['-C', at, '-c', 'user.name=TEST', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args], { encoding: 'utf8' });
        assert.equal(run.status, 0, `git ${args.join(' ')}: ${run.stderr}`);
        return run.stdout.trim();
    };
    const tagIn = (at: string, by = line): string => spawnSync('sh', ['-eu', '-c', `${by}\nprintf %s "$TAG"`], { cwd: at, encoding: 'utf8' }).stdout;
    // The line a restore writes in its place (section 10, step 2).
    const [, restoring = ''] = /^2\. \*\*A host\*\*[^`]*`(TAG=<version>)`/mu.exec(readFileSync(join(import.meta.dirname, '../../deploy/README.md'), 'utf8')) ?? [];
    assert.notEqual(restoring, '', 'the step says the tag its images are built under');
    try {
        const source = join(root, 'source');
        mkdirSync(source);
        git(source, 'init', '-q', '-b', 'main');
        const commit = (text: string): string => {
            writeFileSync(join(source, 'file'), text);
            git(source, 'add', 'file');
            git(source, 'commit', '-q', '-m', text);
            return git(source, 'rev-parse', 'HEAD');
        };
        // Tags of whoever installs beside the releases', annotated: git names a commit by one of these first.
        const own = (at: string, name: string) => git(at, 'tag', '-a', name, '-m', 'TEST');
        const released = commit('TEST the release');
        git(source, 'tag', 'v1.0.1');
        own(source, 'site-build');
        const built: Array<readonly [string, string, string]> = [[source, tagIn(source), released]];
        const past = commit('TEST a commit past it');
        own(source, 'v3-test');
        const tagless = join(root, 'tagless');
        git(root, 'clone', '-q', '--no-tags', source, tagless);
        own(tagless, 'site-build');
        built.push([source, tagIn(source), past], [tagless, tagIn(tagless), past]);
        // A restore's clone: the releases' tags, and none of theirs.
        const fresh = join(root, 'fresh');
        git(root, 'clone', '-q', '--no-tags', source, fresh);
        git(fresh, 'fetch', '-q', '--no-tags', 'origin', 'tag', 'v1.0.1');
        assert.deepEqual(built.map(([, tag]) => tag), ['v1.0.1', `v1.0.1-1-g${past.slice(0, 12)}`, past.slice(0, 12)]);
        // The commit past the release tagged once the images were built: git names it otherwise from then on.
        git(source, 'tag', 'v1.0.2');
        assert.equal(tagIn(source), 'v1.0.2');
        for (const [at, tag, head] of built) {
            const tar = Buffer.concat([entryOf('kustomization.yaml', `images:\n  - { name: genesysbrain/database, newTag: "${tag}" }\n`, '0'), Buffer.alloc(1024)]);
            const { name } = await copyFolder(heldPlace(), recipient, sourceOf(tar), [], AT);
            assert.equal(name, `folder/20261218T110000.000Z-${tag}`);
            const [copy] = folderCopiesOf([`${name}/data`, `${name}/done`].map((held) => ({ name: held, size: 1 }) as unknown as Held));
            assert.equal(copy?.version, tag);
            for (const clone of [at, fresh]) {
                git(clone, 'checkout', '-q', String(copy?.version));
                assert.equal(git(clone, 'rev-parse', 'HEAD'), head, tag);
                assert.equal(tagIn(clone, restoring.replace('<version>', String(copy?.version))), tag);
            }
        }
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson two copies of the folder in one second keep a name each, to the millisecond, each whole: its archive put, then its record', async () => {
    const root = scratch();
    const { recipient } = keys();
    const place = folderPlace(root, '');
    try {
        const first = await copyFolder(place, recipient, sourceOf(archiveOf('')), [], new Date('2026-12-18T12:00:00.100Z'));
        const second = await copyFolder(place, recipient, sourceOf(archiveOf('')), [], new Date('2026-12-18T12:00:00.900Z'));
        assert.deepEqual([first.name, second.name], ['folder/20261218T120000.100Z-TESTv1', 'folder/20261218T120000.900Z-TESTv1']);
        assert.deepEqual(folderCopiesOf(await place.list('')).map((c) => [c.folder, c.at, c.version, c.data, c.done]), [
            [first.name, Date.parse('2026-12-18T12:00:00.100Z'), 'TESTv1', true, true], [second.name, Date.parse('2026-12-18T12:00:00.900Z'), 'TESTv1', true, true]]);
        const held = heldPlace();
        await copyFolder(held, recipient, sourceOf(archiveOf('')), [], AT);
        assert.deepEqual(held.puts, ['folder/20261218T110000.000Z-TESTv1/data', 'folder/20261218T110000.000Z-TESTv1/done']);
    } finally {
        place.close();
        rmSync(root, { recursive: true, force: true });
    }
});

/** A place in memory whose objects carry the times a lesson gives them. */
function memoryPlace(held: Held[]): Place & { removed: string[] } {
    const removed: string[] = [];
    return {
        where: 'memory', removed,
        put: async () => undefined, putStream: async () => 0, get: async () => null, has: async () => false,
        list: async (prefix) => held.filter((h) => h.name.startsWith(prefix) && !removed.includes(h.name)),
        remove: async (name) => { removed.push(name); },
        close: () => undefined,
    };
}
const at = (day: number): string => new Date(Date.UTC(2026, 10, day, 3)).toISOString();
const wal = (n: number): string => `00000001000000000000${n.toString(16).toUpperCase().padStart(4, '0')}`;

test('the days kept: each series\' window restorable from its first point, whole copies and log before it gone, a dead series gone whole', async () => {
    const whole = (series: string, day: number, log: number, done = true): Held[] => {
        const folder = `${series}/base/${stampOf(new Date(Date.UTC(2026, 10, day, 3)))}-${wal(log)}`;
        return [{ name: `${folder}/data`, bytes: 10, modifiedAt: at(day) }, ...(done ? [{ name: `${folder}/done`, bytes: 1, modifiedAt: at(day) }] : [])];
    };
    const logs = (series: string, from: number, to: number): Held[] => Array.from({ length: to - from + 1 }, (_, i) => ({ name: `${series}/wal/${wal(from + i)}`, bytes: 1, modifiedAt: at(1 + Math.floor((from + i) / 10)) }));
    const place = memoryPlace([
        ...whole('7001', 1, 10), ...whole('7001', 2, 20), ...whole('7001', 3, 30), ...whole('7001', 25, 240), ...whole('7001', 26, 250, false), ...whole('7001', 27, 262, false),
        ...logs('7001', 10, 265), { name: '7001/wal/00000002.history', bytes: 1, modifiedAt: at(1) },
        ...whole('6000', 1, 1), ...logs('6000', 1, 5),
        { name: 'folder/20261101T030000Z', bytes: 1, modifiedAt: at(1) }, { name: 'folder/20261102T030000Z', bytes: 1, modifiedAt: at(2) },
        { name: 'folder/20261125T030000Z', bytes: 1, modifiedAt: at(25) },
    ]);
    const pruned = await prune(place, 21, new Date(Date.UTC(2026, 10, 24, 12)));
    const gone = new Set(place.removed);
    assert.equal(gone.has('7001/base/20261103T030000Z-' + wal(30) + '/data'), false, 'the newest whole past the days: it restores the window\'s first point');
    for (const day of [1, 2]) assert.ok(gone.has(`7001/base/202611${String(day).padStart(2, '0')}T030000Z-${wal(day * 10)}/done`), `the whole of day ${day}`);
    assert.ok(gone.has(`7001/wal/${wal(29)}`) && !gone.has(`7001/wal/${wal(30)}`), 'the log before the window\'s first whole alone');
    assert.equal(gone.has('7001/wal/00000002.history'), false);
    assert.ok(gone.has(`7001/base/20261126T030000Z-${wal(250)}/data`) === false, 'a whole not done, under a day old, kept');
    assert.ok(['6000/wal/' + wal(1), `6000/base/20261101T030000Z-${wal(1)}/done`].every((n) => gone.has(n)), 'the dead series whole');
    assert.ok(gone.has('folder/20261101T030000Z') && !gone.has('folder/20261102T030000Z') && !gone.has('folder/20261125T030000Z'), 'the folder\'s copies past the days, but the newest');
    assert.equal(pruned.removed, gone.size);
    const later = memoryPlace([...whole('7001', 25, 240), ...whole('7001', 27, 262, false)]);
    await prune(later, 21, new Date(Date.UTC(2026, 10, 29, 12)));
    assert.deepEqual(later.removed, [`7001/base/20261127T030000Z-${wal(262)}/data`], 'a whole never done, a day after its start');
});

test('a whole copy is due with none done, or a day after the newest; the turn takes it, keeps the days, and says a failure', async () => {
    const listed = (stamp: string, done: boolean): Held[] => [{ name: `7001/base/${stamp}-${LOG}/data`, bytes: 1, modifiedAt: '' }, ...(done ? [{ name: `7001/base/${stamp}-${LOG}/done`, bytes: 1, modifiedAt: '' }] : [])];
    assert.equal(wholeDue([], '7001', LOG, 0), true);
    assert.equal(wholeDue(listed('20261218T100000Z', false), '7001', LOG, timeOfStamp('20261218T110000Z')), true);
    assert.equal(wholeDue(listed('20261218T100000Z', true), '7001', LOG, timeOfStamp('20261219T095959Z')), false);
    assert.equal(wholeDue(listed('20261218T100000Z', true), '7001', LOG, timeOfStamp('20261219T100000Z')), true);
    assert.equal(wholeDue(listed('20261218T100000Z', true), '7002', LOG, timeOfStamp('20261218T110000Z')), true);
    // The server on another timeline than the newest done: due at once; on its own, a later log file of it is not.
    assert.equal(wholeDue(listed('20261218T100000Z', true), '7001', '00000002000000000000002A', timeOfStamp('20261218T110000Z')), true);
    assert.equal(wholeDue(listed('20261218T100000Z', true), '7001', '0000000100000000000000FF', timeOfStamp('20261218T110000Z')), false);
    // A record alone, its archive never put, is no copy done: one is due.
    assert.equal(wholeDue([{ name: `7001/base/20261218T100000Z-${LOG}/done`, bytes: 1, modifiedAt: '' }], '7001', LOG, timeOfStamp('20261218T110000Z')), true);
    const turned = turnedAnew();
    const place = memoryPlace([]);
    let copies = 0;
    const lines: string[] = [];
    const write = process.stdout.write;
    process.stdout.write = ((chunk: string) => { lines.push(String(chunk)); return true; }) as typeof process.stdout.write;
    try {
        await turn(place, turned, async () => ({ series: '7001', log: LOG, copy: async () => { copies += 1; return { bytes: 42 }; } }), 30, () => new Date('2026-12-18T10:00:00Z'));
        assert.equal(copies, 1);
        assert.equal(turned.whole.bytes, 42);
        assert.equal(turned.prune.doneAt, '2026-12-18T10:00:00.000Z');
        const full = Object.assign(new Error('the place is full'), { code: 'ENOSPC' });
        await turn(place, turned, async () => ({ series: '7001', log: LOG, copy: async () => { throw full; } }), 30, () => new Date('2026-12-18T10:10:00Z'));
        assert.equal(turned.whole.failure, 'store_refused');
        assert.equal(turned.whole.failedAt, '2026-12-18T10:10:00.000Z');
    } finally {
        process.stdout.write = write;
    }
    assert.ok(lines.some((l) => JSON.parse(l).severity === 'ALERT' && JSON.parse(l).event === 'copies_whole_failed' && JSON.parse(l).why === 'the place is full'));
});

test('@lesson the days kept by each copy\'s end, as the restore picks one, of the copies\' own names alone, however many they are', async () => {
    const day = 86_400_000;
    const iso = (t: number): string => new Date(t).toISOString();
    const stamp = (t: number): string => stampOf(new Date(t));
    const wal = (n: number): string => `00000001${'0'.repeat(8)}${n.toString(16).toUpperCase().padStart(8, '0')}`;
    // Today's copy began at T, the prune runs a minute later: the edge is 30 days before it. A began 31 days and a minute before T and was
    // done a minute later; B began 30 days and a minute before T, before the edge, and was done an hour later, after it.
    const T = Date.UTC(2026, 11, 18, 3, 0);
    const now = new Date(T + 60_000);
    const [a, b] = [T - 31 * day - 60_000, T - 30 * day - 60_000];
    const old = iso(a - 400 * day);
    const held: Held[] = [
        { name: `7001/wal/${wal(9)}`, bytes: 1, modifiedAt: iso(a - 60_000) },
        { name: `7001/wal/${wal(10)}`, bytes: 1, modifiedAt: iso(a) },
        { name: `7001/base/${stamp(a)}-${wal(10)}/data`, bytes: 1, modifiedAt: iso(a + 30_000) },
        { name: `7001/base/${stamp(a)}-${wal(10)}/done`, bytes: 1, modifiedAt: iso(a + 60_000) },
        { name: `7001/wal/${wal(20)}`, bytes: 1, modifiedAt: iso(b) },
        { name: `7001/base/${stamp(b)}-${wal(20)}/data`, bytes: 1, modifiedAt: iso(b + 1_800_000) },
        { name: `7001/base/${stamp(b)}-${wal(20)}/done`, bytes: 1, modifiedAt: iso(b + 3_600_000) },
        { name: `7001/base/${stamp(T)}-${wal(30)}/data`, bytes: 1, modifiedAt: iso(T + 30_000) },
        { name: `7001/base/${stamp(T)}-${wal(30)}/done`, bytes: 1, modifiedAt: iso(T + 60_000) },
        // A place shared with other files, however old, in folders named as a series is or in a series' own: none of them the copies'.
        { name: '2023/annual-report.pdf', bytes: 1, modifiedAt: old },
        { name: '2023/notes/plan.txt', bytes: 1, modifiedAt: old },
        { name: '6000/notes.txt', bytes: 1, modifiedAt: old },
        { name: '7001/readme.txt', bytes: 1, modifiedAt: old },
        { name: `7001/wal/${wal(1)}.old`, bytes: 1, modifiedAt: old },
    ];
    const place = memoryPlace(held);
    assert.deepEqual(await prune(place, 30, now), { removed: 1, kept: held.length - 1, heldBack: [] });
    assert.deepEqual(place.removed, [`7001/wal/${wal(9)}`], 'A, done before the edge, restores its first point and is kept with its log; B and today\'s are within the days');
    // A series of 200 000 log files, its newest within the days: read whole, past any limit of a call's arguments.
    const many: Held[] = Array.from({ length: 200_000 }, (_, i) => ({ name: `8002/wal/${wal(i + 1)}`, bytes: 1, modifiedAt: iso(now.getTime() - i * 1000) }));
    assert.deepEqual(await prune(memoryPlace(many), 30, now), { removed: 0, kept: 200_000, heldBack: [] });
});

test('the timelines\' histories the data folder holds and the place lacks archived, sealed, once each; none where no data folder is named', async () => {
    const root = scratch();
    const { identity, recipient } = keys();
    const place = folderPlace(join(root, 'place'), 'gb/');
    try {
        const wal = join(root, 'data', 'pg_wal');
        mkdirSync(join(wal, 'archive_status'), { recursive: true });
        const history = (timeline: number): string => `${timeline - 1}\t0/2A000100\tno recovery target specified\n`;
        for (const timeline of [2, 3]) writeFileSync(join(wal, `0000000${timeline}.history`), history(timeline));
        writeFileSync(join(wal, LOG), 'a segment, archived by Postgres itself');
        writeFileSync(join(wal, '00000003.history.tmp'), 'a history being written');
        writeFileSync(join(root, 'two'), history(2));
        assert.equal(await archiveLog(place, recipient, '7001', join(root, 'two'), '00000002.history'), 'archived');
        assert.deepEqual(await archiveHistories(place, recipient, '7001', join(root, 'data')), ['00000003.history'], 'the one the place lacks');
        assert.deepEqual(await archiveHistories(place, recipient, '7001', join(root, 'data')), [], 'and then none');
        assert.deepEqual(readdirSync(join(root, 'place', 'gb', '7001', 'wal')).sort(), ['00000002.history', '00000003.history']);
        assert.equal(readFileSync(join(root, 'place', 'gb', '7001', 'wal', '00000003.history')).includes('recovery'), false, 'sealed');
        assert.equal(await fetchLog(place, identity, '7001', '00000003.history', join(root, 'back')), true);
        assert.equal(readFileSync(join(root, 'back'), 'utf8'), history(3));
        assert.deepEqual([await archiveHistories(place, recipient, '7001', undefined), await archiveHistories(place, recipient, '7001', '')], [[], []]);
    } finally {
        place.close();
        rmSync(root, { recursive: true, force: true });
    }
});

test('a cluster\'s series is its system identifier, the first eight bytes of its control file', () => {
    const root = scratch();
    try {
        mkdirSync(join(root, 'global'));
        const control = Buffer.alloc(64);
        control.writeBigUInt64LE(7720616102527510011n, 0);
        writeFileSync(join(root, 'global', 'pg_control'), control);
        assert.equal(seriesOf(root), '7720616102527510011');
        assert.equal(stampOf(new Date('2026-12-18T10:11:12.345Z')), '20261218T101112Z');
        assert.equal(timeOfStamp('20261218T101112Z'), Date.parse('2026-12-18T10:11:12Z'));
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('a copy read back with another\'s key says nothing, and the place\'s files are its user\'s alone', async () => {
    const root = scratch();
    const { recipient } = keys();
    const place = folderPlace(root, 'p/');
    try {
        await place.putStream('7001/base/x/data', Readable.from([Buffer.from('a'), Buffer.from('b')]));
        await place.put('folder/20261218T110000Z', await whole(sourceOf(Buffer.from('sealed already'))));
        const mode = (path: string): number => spawnSync('stat', [process.platform === 'darwin' ? '-f' : '-c', process.platform === 'darwin' ? '%Lp' : '%a', path]).stdout.toString().trim() === '600' ? 0o600 : -1;
        assert.equal(mode(join(root, 'p', 'folder', '20261218T110000Z')), 0o600);
        assert.deepEqual((await place.list('')).map((h) => h.name).sort(), ['7001/base/x/data', 'folder/20261218T110000Z']);
        await assert.rejects(readCopy(place, keys().identity, 'folder/20261218T110000Z').then((s) => whole(s as AsyncIterable<Buffer>)));
        void recipient;
    } finally {
        place.close();
        rmSync(root, { recursive: true, force: true });
    }
});

test('the archive\'s lag, as the sidecar serves it to the watch: the segments Postgres marks ready and has not archived, and since when the oldest waits', () => {
    const pgdata = mkdtempSync(join(tmpdir(), 'gb-pgdata-'));
    try {
        assert.equal(waitingOf(undefined), null);
        assert.equal(waitingOf(pgdata), null, 'no log folder read: no reading');
        const status = join(pgdata, 'pg_wal', 'archive_status');
        mkdirSync(status, { recursive: true });
        assert.deepEqual(waitingOf(pgdata), { waiting: 0, oldestAt: null });
        for (const [name, at] of [['000000010000000000000003.ready', 1_800_000_000], ['000000010000000000000004.ready', 1_800_000_060], ['000000010000000000000002.done', 1_700_000_000]] as const) {
            writeFileSync(join(status, name), '');
            utimesSync(join(status, name), at, at);
        }
        assert.deepEqual(waitingOf(pgdata), { waiting: 2, oldestAt: new Date(1_800_000_000_000).toISOString() }, 'the archived one\'s mark counts not');
    } finally {
        rmSync(pgdata, { recursive: true, force: true });
    }
});

test('@lesson the days kept at their edges: an object, a whole copy and a folder\'s copy at the edge exactly kept; a series with no whole past them', async () => {
    const now = new Date(Date.UTC(2026, 11, 18, 12));
    const edge = new Date(now.getTime() - 3 * 86_400_000);
    const iso = (t: number): string => new Date(t).toISOString();
    const stamp = (t: number): string => stampOf(new Date(t));
    const day = 86_400_000;
    // Given in no order: a list's order is the place's own.
    const held: Held[] = [
        { name: `8002/base/${stamp(edge.getTime())}-${wal(40)}/data`, bytes: 1, modifiedAt: iso(edge.getTime()) },
        { name: `8002/base/${stamp(edge.getTime())}-${wal(40)}/done`, bytes: 1, modifiedAt: iso(edge.getTime()) },
        { name: `8002/base/${stamp(edge.getTime() - day)}-${wal(30)}/done`, bytes: 1, modifiedAt: iso(edge.getTime() - day) },
        { name: `8002/base/${stamp(edge.getTime() - day)}-${wal(30)}/data`, bytes: 1, modifiedAt: iso(edge.getTime() - day) },
        { name: `8002/base/${stamp(edge.getTime() - 1000)}-${wal(35)}/data`, bytes: 1, modifiedAt: iso(edge.getTime() - 1000) },
        { name: `8002/base/${stamp(now.getTime() - day)}-${wal(60)}/data`, bytes: 1, modifiedAt: iso(now.getTime() - day) },
        { name: `8002/wal/${wal(29)}`, bytes: 1, modifiedAt: iso(edge.getTime() - day) },
        { name: `8002/wal/${wal(31)}`, bytes: 1, modifiedAt: iso(edge.getTime() - day) },
        { name: `9003/base/${stamp(now.getTime() - day)}-${wal(5)}/data`, bytes: 1, modifiedAt: iso(edge.getTime()) },
        { name: `9003/wal/${wal(4)}`, bytes: 1, modifiedAt: iso(edge.getTime()) },
        { name: `folder/${stamp(edge.getTime())}`, bytes: 1, modifiedAt: iso(edge.getTime()) },
        { name: `folder/${stamp(edge.getTime() - 2000)}`, bytes: 1, modifiedAt: iso(edge.getTime() - 2000) },
        { name: `folder/${stamp(edge.getTime() - 4000)}`, bytes: 1, modifiedAt: iso(edge.getTime() - 4000) },
    ];
    const place = memoryPlace(held);
    const pruned = await prune(place, 3, now);
    // The whole at the edge is inside the days: the newest past them is the day before's, which restores the window's first point.
    assert.deepEqual(place.removed.sort(), [`8002/base/${stamp(edge.getTime() - 1000)}-${wal(35)}/data`, `8002/wal/${wal(29)}`, `folder/${stamp(edge.getTime() - 4000)}`].sort());
    assert.deepEqual(pruned, { removed: 3, kept: held.length - 3, heldBack: [] });
    // The whole copy past the days that restores the window's first point is the newest done one: a newer one never done is no such copy.
    const undone = memoryPlace([held[2]!, held[3]!, held[4]!, { name: `8002/wal/${wal(29)}`, bytes: 1, modifiedAt: iso(now.getTime()) }]);
    await prune(undone, 3, now);
    assert.deepEqual(undone.removed.sort(), [`8002/base/${stamp(edge.getTime() - 1000)}-${wal(35)}/data`, `8002/wal/${wal(29)}`].sort());
});

test('@lesson the place\'s whole copies by series and start, done or not, oldest first, a tie by their folder; what a copy reads where none is held', async () => {
    const name = (series: string, stamp: string, last: 'data' | 'done'): Held => ({ name: `${series}/base/${stamp}-${LOG}/${last}`, bytes: 1, modifiedAt: '2026-12-18T00:00:00.000Z' });
    const wholes = wholesOf([name('9', '20261218T020000Z', 'done'), name('10', '20261219T020000Z', 'data'), name('9', '20261218T020000Z', 'data'),
        name('7', '20261218T020000Z', 'data'), { name: '9/wal/' + LOG, bytes: 1, modifiedAt: '' }]);
    assert.deepEqual(wholes.map((w) => [w.folder, w.done]), [[`7/base/20261218T020000Z-${LOG}`, false], [`9/base/20261218T020000Z-${LOG}`, true],
        [`10/base/20261219T020000Z-${LOG}`, false]]);
    const root = scratch();
    const place = folderPlace(root, '');
    const { identity, recipient } = keys();
    try {
        assert.equal(await readCopy(place, identity, 'folder/none'), null);
        assert.equal(await wholeRecord(place, identity, `9/base/20261218T020000Z-${LOG}`), null);
        assert.deepEqual(labelPoints(Buffer.from('no label here')), {});
        assert.deepEqual(labelPoints(Buffer.from(`START WAL LOCATION: 0/2A000028 (file ${LOG})\n`)), { start: '0/2A000028', startLog: LOG });
        // A control file of eight bytes is read; a shorter one is no series.
        mkdirSync(join(root, 'data', 'global'), { recursive: true });
        writeFileSync(join(root, 'data', 'global', 'pg_control'), Buffer.from([1, 0, 0, 0, 0, 0, 0, 0]));
        assert.equal(seriesOf(join(root, 'data')), '1');
        writeFileSync(join(root, 'data', 'global', 'pg_control'), Buffer.from([1, 0, 0, 0]));
        assert.throws(() => seriesOf(join(root, 'data')), /the control file is short/);
        writeFileSync(join(root, 'log'), 'a log');
        await assert.rejects(archiveLog(place, recipient, '7001', join(root, 'log'), 'pg_control'), /no log file's name/);
        await assert.rejects(fetchLog(place, identity, '7001', '../7001/wal/x', join(root, 'back')), /no log file's name/);
        assert.equal(await archiveLog(place, recipient, '7001', join(root, 'log'), '00000002.history'), 'archived', 'a timeline\'s history');
        assert.equal(await fetchLog(place, identity, '7001', '00000002.history', join(root, 'back')), true);
        assert.equal(statSync(join(root, 'back')).mode & 0o777, 0o600);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson a whole copy\'s label read from its first 4 KiB alone, pieces of any size; the points its source said kept; its seconds; the folder\'s entries counted', async () => {
    const root = scratch();
    const place = folderPlace(root, '');
    const { recipient } = keys();
    try {
        // The label's start in the first piece; a timeline line past the first 4 KiB is none of the label's.
        const archive = Buffer.concat([Buffer.from(`START WAL LOCATION: 0/2A000028 (file ${LOG})\n`), Buffer.alloc(4500, 0x2e), Buffer.from('START TIMELINE: 9\n'), Buffer.alloc(2000, 0x2e)]);
        const source: WholeSource = { series: '7001', firstLog: LOG, tar: Readable.from([archive.subarray(0, 1000), archive.subarray(1000, 2000), archive.subarray(2000, 3000),
            archive.subarray(3000, 4000), archive.subarray(4000, 6000), archive.subarray(6000)]), ended: Promise.resolve({ ok: true, why: '', points: { end: '0/2A000100' } }), stop() {} };
        const done = await copyWhole(place, recipient, source, new Date('2026-12-18T10:00:00Z'), () => new Date('2026-12-18T10:30:00Z'));
        assert.deepEqual(done.points, { end: '0/2A000100', start: '0/2A000028', startLog: LOG });
        assert.equal(done.seconds, 1800);
        const folder = join(root, 'installation');
        mkdirSync(folder, { recursive: true });
        writeFileSync(join(folder, 'kustomization.yaml'), IMAGES);
        writeFileSync(join(folder, 'a.env'), 'A=1\n');
        writeFileSync(join(folder, 'settings.json'), '{"d": "the day", "e": 1}');
        const tar = spawnSync('tar', ['-c', '-f', '-', '-C', folder, 'kustomization.yaml', 'a.env', 'settings.json'], { env: { ...process.env, COPYFILE_DISABLE: '1' } }).stdout;
        const copied = await copyFolder(place, recipient, sourceOf(tar), [], new Date('2026-12-18T11:00:00Z'));
        assert.deepEqual([copied.entries, copied.leftOut], [3, []], 'a JSON with a field d but no key type is no key');
        // An entry past 64 MiB: refused at its header.
        const big = Buffer.alloc(512);
        big.write('big', 0);
        big.write('0000644\0', 100);
        big.write(`${(64 * 1024 * 1024 + 1).toString(8).padStart(11, '0')}\0`, 124);
        big.write('0', 156);
        let sum = 0;
        for (let i = 0; i < 512; i += 1) sum += i >= 148 && i < 156 ? 32 : big[i]!;
        big.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
        await assert.rejects(copyFolder(place, recipient, sourceOf(big), [], new Date('2026-12-18T12:00:00Z')), /an entry past its bound/);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson the days kept to the millisecond: a whole copy never done gone a day and a millisecond after its start, a series whose newest object is a millisecond past the days gone whole', async () => {
    const start = Date.UTC(2026, 11, 17, 12);
    const data = `7001/base/${stampOf(new Date(start))}-${wal(40)}/data`;
    const undone = memoryPlace([{ name: data, bytes: 1, modifiedAt: new Date(start).toISOString() }]);
    await prune(undone, 30, new Date(start + 86_400_000 + 1));
    assert.deepEqual(undone.removed, [data]);
    const now = Date.UTC(2026, 11, 18, 12);
    const dead = memoryPlace([{ name: `8002/wal/${wal(1)}`, bytes: 1, modifiedAt: new Date(now - 3 * 86_400_000 - 1).toISOString() }]);
    await prune(dead, 3, new Date(now));
    assert.deepEqual(dead.removed, [`8002/wal/${wal(1)}`]);
});

test('@lesson the days kept never take the one whole copy that restores the window\'s first point for a newer record alone: its archive, its record and its log kept, the lone record a day on gone', async () => {
    // A copy whole on November 12th and its log; on the 14th a record whose archive never came; the days kept on December 18th, 30 of them.
    const file = (n: number): string => n.toString(16).toUpperCase().padStart(24, '0');
    const held: Held[] = [
        { name: `1/base/20261112T000000Z-${file(1)}/data`, bytes: 100, modifiedAt: '2026-11-12T00:20:00.000Z' },
        { name: `1/base/20261112T000000Z-${file(1)}/done`, bytes: 100, modifiedAt: '2026-11-12T00:20:00.000Z' },
        { name: `1/base/20261114T000000Z-${file(3)}/done`, bytes: 100, modifiedAt: '2026-11-14T00:30:00.000Z' },
        { name: `1/wal/${file(1)}`, bytes: 100, modifiedAt: '2026-11-12T00:00:00.000Z' },
        { name: `1/wal/${file(4)}`, bytes: 100, modifiedAt: '2026-12-18T00:00:00.000Z' },
    ];
    const place = memoryPlace(held);
    assert.deepEqual(await prune(place, 30, new Date('2026-12-18T00:00:00Z')), { removed: 1, kept: 4, heldBack: [] });
    assert.deepEqual(place.removed, [`1/base/20261114T000000Z-${file(3)}/done`]);
});

test('@lesson the days kept take nothing of a series whose window no whole copy covers: held back, said by its series, its log and its lone record kept; a copy done at the border covers it', async () => {
    const day = 86_400_000;
    const now = new Date(Date.UTC(2026, 11, 18, 12));
    const edge = now.getTime() - 3 * day;
    const iso = (t: number): string => new Date(t).toISOString();
    const stamp = (t: number): string => stampOf(new Date(t));
    const held: Held[] = [
        // Its log older than the border, a record alone two days past it, its one whole copy done after it.
        { name: `7001/wal/${wal(1)}`, bytes: 1, modifiedAt: iso(edge - day) },
        { name: `7001/base/${stamp(edge - 2 * day)}-${wal(1)}/done`, bytes: 1, modifiedAt: iso(edge - 2 * day) },
        { name: `7001/base/${stamp(edge + 1000)}-${wal(2)}/data`, bytes: 1, modifiedAt: iso(edge + 1000) },
        { name: `7001/base/${stamp(edge + 1000)}-${wal(2)}/done`, bytes: 1, modifiedAt: iso(edge + 2000) },
        // A whole copy done at the border exactly, none past it to take its log away; an archive alone two days on, gone.
        { name: `8002/wal/${wal(1)}`, bytes: 1, modifiedAt: iso(edge - day) },
        { name: `8002/base/${stamp(edge - 1000)}-${wal(1)}/data`, bytes: 1, modifiedAt: iso(edge - 1000) },
        { name: `8002/base/${stamp(edge - 1000)}-${wal(1)}/done`, bytes: 1, modifiedAt: iso(edge) },
        { name: `8002/base/${stamp(edge - 2 * day)}-${wal(1)}/data`, bytes: 1, modifiedAt: iso(edge - 2 * day) },
    ];
    const place = memoryPlace(held);
    assert.deepEqual(await prune(place, 3, now), { removed: 1, kept: held.length - 1, heldBack: ['7001'] });
    assert.deepEqual(place.removed, [`8002/base/${stamp(edge - 2 * day)}-${wal(1)}/data`]);
});

test('@lesson the days kept for the folder\'s copies: each copy\'s two objects together, the newest whole one past the days kept, a copy of the older name among them, a lone object a day on, nothing of another name', async () => {
    const day = 86_400_000;
    const now = new Date(Date.UTC(2026, 11, 18, 12));
    const edge = now.getTime() - 3 * day;
    const iso = (t: number): string => new Date(t).toISOString();
    // A folder copy's name: its instant to the millisecond (YYYYMMDDTHHMMSS.mmmZ), its version.
    const copy = (t: number, version: string, objects: readonly string[]): Held[] =>
        objects.map((object) => ({ name: `folder/${iso(t).replace(/[-:]/g, '')}-${version}/${object}`, bytes: 1, modifiedAt: iso(t) }));
    const gone = [
        { name: `folder/${stampOf(new Date(edge - 3 * day))}`, bytes: 1, modifiedAt: iso(edge - 3 * day) },
        ...copy(edge - 2 * day, 'TEST-1', ['data', 'done']),
        ...copy(edge - day + 1000, 'TEST-3', ['data']),
        ...copy(edge - day + 2000, 'TEST-3', ['done']),
    ];
    const kept = [
        ...copy(edge - day, 'TEST-2', ['data', 'done']),
        ...copy(edge + 1000, 'TEST-4', ['data', 'done']),
        ...copy(now.getTime() - day, 'TEST-5', ['data']),
        { name: 'folder/notes.txt', bytes: 1, modifiedAt: iso(edge - 10 * day) },
        { name: `folder/${iso(edge - 2 * day).replace(/[-:]/g, '')}-TEST-1/notes.txt`, bytes: 1, modifiedAt: iso(edge - 10 * day) },
        { name: `folder/${iso(edge - 2 * day).replace(/[-:]/g, '')}-TEST 1/data`, bytes: 1, modifiedAt: iso(edge - 10 * day) },
    ];
    const place = memoryPlace([...kept, ...gone].reverse());
    assert.deepEqual(await prune(place, 3, now), { removed: gone.length, kept: kept.length, heldBack: [] });
    assert.deepEqual(place.removed.sort(), gone.map((h) => h.name).sort());
});

test('@lesson a whole copy done only with both its objects of one name: a record alone, or an archive alone, none done, its time none', () => {
    const held = (objects: ReadonlyArray<readonly [string, string]>): Held[] =>
        objects.map(([stamp, object]) => ({ name: `7001/base/${stamp}-${LOG}/${object}`, bytes: 1, modifiedAt: '2026-12-18T03:00:00.000Z' }));
    assert.deepEqual(wholesOf(held([['20261218T020000Z', 'done'], ['20261218T010000Z', 'data'], ['20261218T000000Z', 'data'], ['20261218T000000Z', 'done']]))
        .map((w) => [w.stamp, w.done, w.doneAt]), [['20261218T000000Z', true, Date.parse('2026-12-18T03:00:00.000Z')], ['20261218T010000Z', false, null], ['20261218T020000Z', false, null]]);
});

test('@lesson whole copies of one start in their folders\' order, however the place lists them', () => {
    const data = (series: string): Held => ({ name: `${series}/base/20261218T020000Z-${LOG}/data`, bytes: 1, modifiedAt: '2026-12-18T02:00:00.000Z' });
    for (const listed of [[data('7'), data('9')], [data('9'), data('7')]]) assert.deepEqual(wholesOf(listed).map((w) => w.series), ['7', '9']);
});

test('@lesson a whole copy\'s label read from its first 4096 bytes to the byte: a line ending on the 4096th read, one ending on the 4097th not', async () => {
    const { recipient } = keys();
    const place = { ...memoryPlace([]), putStream: async (_name: string, source: AsyncIterable<Buffer>) => (await whole(source)).length } satisfies Place;
    const line = `START WAL LOCATION: 0/2A000028 (file ${LOG})`;
    const endingOn = async (byte: number): Promise<Record<string, string>> => {
        const archive = Buffer.concat([Buffer.alloc(byte - line.length, 0x2e), Buffer.from(line), Buffer.alloc(1000, 0x2e)]);
        const source: WholeSource = { series: '7001', firstLog: LOG, tar: sourceOf(archive), ended: Promise.resolve({ ok: true, why: '', points: {} }), stop() {} };
        return (await copyWhole(place, recipient, source, new Date('2026-12-18T10:00:00Z'), () => new Date('2026-12-18T10:00:01Z'))).points;
    };
    assert.deepEqual(await endingOn(4096), { start: '0/2A000028', startLog: LOG });
    assert.deepEqual(await endingOn(4097), {});
});

test('@lesson a whole copy lets each piece of its archive past its first 4 KiB go as it streams: the label\'s alone held', async () => {
    setFlagsFromString('--expose-gc');
    const collectGarbage = runInNewContext('gc') as () => void;
    const { recipient } = keys();
    const watched: Array<WeakRef<ArrayBufferLike>> = [];
    async function* archive(): AsyncGenerator<Buffer> {
        for (let i = 0; i < 32; i += 1) {
            const piece = Buffer.alloc(64 * 1024, i);
            watched.push(new WeakRef(piece.buffer));
            yield piece;
        }
    }
    let taken: boolean[] = [];
    const place = { ...memoryPlace([]), putStream: async (_name: string, source: AsyncIterable<Buffer>) => {
        const bytes = (await whole(source)).length;
        // Full collections, the event loop turned between them, while the copy is still open: what it still holds of the archive stays.
        for (let turn = 0; turn < 4; turn += 1) {
            collectGarbage();
            await new Promise((resolve) => setImmediate(resolve));
        }
        taken = watched.map((ref) => ref.deref() === undefined);
        return bytes;
    } } satisfies Place;
    await copyWhole(place, recipient, { series: '7001', firstLog: LOG, tar: archive(), ended: Promise.resolve({ ok: true, why: '', points: {} }), stop() {} }, new Date(), () => new Date());
    assert.equal(taken.length, 32);
    assert.deepEqual(taken.slice(1), new Array(31).fill(true), 'every piece past the label\'s let go');
});

test('@lesson a whole copy whose place fails stops its source and says the failure once the source has ended', async () => {
    const { recipient } = keys();
    const broken = { ...memoryPlace([]), putStream: async () => { throw new Error('the place is full'); } } satisfies Place;
    let ended = false;
    let end = (): void => undefined;
    const source: WholeSource = {
        series: '7001', firstLog: LOG, tar: sourceOf(Buffer.from('x')),
        ended: new Promise((resolve) => { end = () => { setTimeout(() => { ended = true; resolve({ ok: false, why: 'pg_basebackup ended SIGTERM', points: {} }); }, 50); }; }),
        stop() { end(); },
    };
    await assert.rejects(copyWhole(broken, recipient, source, new Date(), () => new Date()), /the place is full/);
    assert.equal(ended, true, 'the failure said once its source had ended');
});

test('@lesson a copy compressed at gzip\'s fastest before it is sealed', async () => {
    const root = scratch();
    const { identity, recipient } = keys();
    const place = folderPlace(join(root, 'place'), '');
    try {
        writeFileSync(join(root, LOG), Buffer.alloc(1 << 16, 7));
        await archiveLog(place, recipient, '7001', join(root, LOG), LOG);
        const compressed = await whole(opened(sourceOf(readFileSync(join(root, 'place', '7001', 'wal', LOG))), identity));
        // Its gzip header (RFC 1952): the magic, deflate, and XFL 4, "the fastest algorithm", which zlib writes below its level 2 alone.
        assert.deepEqual([compressed[0], compressed[1], compressed[2], compressed[8]], [0x1f, 0x8b, 8, 4]);
    } finally {
        place.close();
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson the folder\'s copy is its archive\'s entries byte for byte, then the two zero blocks an archive ends with', async () => {
    const root = scratch();
    const { identity, recipient } = keys();
    const place = folderPlace(join(root, 'place'), '');
    try {
        mkdirSync(join(root, 'installation'));
        writeFileSync(join(root, 'installation', 'kustomization.yaml'), IMAGES);
        writeFileSync(join(root, 'installation', 'a.env'), 'A=1\n');
        const tar = spawnSync('tar', ['-c', '-f', '-', '-C', join(root, 'installation'), 'kustomization.yaml', 'a.env'], { env: { ...process.env, COPYFILE_DISABLE: '1' } }).stdout;
        const entries = await collect(tarEntries(sourceOf(tar), 1 << 20));
        const done = await copyFolder(place, recipient, sourceOf(tar), [], new Date('2026-12-18T11:00:00Z'));
        const back = Buffer.concat(await collect(await readCopy(place, identity, `${done.name}/data`) as AsyncIterable<Buffer>));
        assert.deepEqual(back, Buffer.concat([...entries.map((e) => e.blocks), Buffer.alloc(1024)]));
    } finally {
        place.close();
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson a cluster\'s series read, or refused as short, leaves no descriptor open', () => {
    const root = scratch();
    const open = (): number => readdirSync('/dev/fd').length;
    try {
        mkdirSync(join(root, 'global'));
        writeFileSync(join(root, 'global', 'pg_control'), Buffer.alloc(64, 1));
        const before = open();
        for (let i = 0; i < 20; i += 1) seriesOf(root);
        writeFileSync(join(root, 'global', 'pg_control'), Buffer.alloc(4, 1));
        for (let i = 0; i < 20; i += 1) assert.throws(() => seriesOf(root), /the control file is short/);
        assert.ok(open() - before < 10, `${open() - before} descriptors left open by forty reads`);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson the copies\' key by its kind and its public half both: a key of another kind whose public half has the recipient\'s bytes is kept', () => {
    const ec = pairOf('ec', { namedCurve: 'P-256' });
    // An X25519 recipient takes any 32 bytes: here the EC key's own x.
    const x = String(ec.publicKey.export({ format: 'jwk' }).x);
    const recipient = recipientOf(createPublicKey({ key: { kty: 'OKP', crv: 'X25519', x }, format: 'jwk' }).export({ type: 'spki', format: 'pem' }) as string);
    assert.equal(heldOutByContent(Buffer.from(ec.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string), recipient), null);
});
