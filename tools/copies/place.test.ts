// The mounted folder's place (place.ts): each copy written beside its name and moved to it, its folders its user's alone, its bytes
// counted; a failed copy leaves nothing, and fails by its first error; what it lists in its names' order, half-written files never among
// them; a name not held is none, and a path that cannot be read is an error, never taken for a name not held.
//
// @lesson -- red where a folder or a copy is another's to read, where a copy in flight is under its name or held back from its file, where
// a failed copy leaves a file or a descriptor, removes its part before its file's open has ended, or fails by another error than its
// source's, its file's or its disk's -- a write its failure cut short among them --, where a list holds a half-written file or comes out
// of order, or where an error of the disk passes for a copy not held.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs, { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync, type PathLike, type RmOptions } from 'node:fs';
import fsPromises from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { folderPlace } from './place.ts';

/**
 * `run` with each removal of a part file passed to `seen` first, through the module place.ts takes rm from
 * (module.syncBuiltinESMExports), and put back after.
 */
async function removing(t: TestContext, seen: (path: string) => Promise<void> | void, run: () => Promise<void>): Promise<void> {
    const real = fsPromises.rm;
    const mocked = t.mock.method(fsPromises, 'rm', (async (path: PathLike, options?: RmOptions) => {
        if (String(path).endsWith('.part')) await seen(String(path));
        return real(path, options);
    }) as typeof real);
    syncBuiltinESMExports();
    try {
        await run();
    } finally {
        mocked.mock.restore();
        syncBuiltinESMExports();
    }
}

test('@lesson a copy written whole, its folders and itself its user\'s alone, its bytes counted; a failed one leaves nothing', { timeout: 10_000 }, async () => {
    const root = mkdtempSync(join(tmpdir(), 'gb-place-'));
    const place = folderPlace(root, 'gb/');
    try {
        const bytes = await place.putStream('7001/wal/000000010000000000000001', (async function* () { yield Buffer.alloc(3); yield Buffer.alloc(4); })());
        assert.equal(bytes, 7);
        assert.equal(statSync(join(root, 'gb', '7001', 'wal')).mode & 0o777, 0o700);
        assert.equal(statSync(join(root, 'gb', '7001', 'wal', '000000010000000000000001')).mode & 0o777, 0o600);
        await assert.rejects(place.putStream('7001/wal/broken', (async function* () { yield Buffer.alloc(1); throw new Error('the source failed'); })()), /the source failed/);
        assert.deepEqual(readdirSync(join(root, 'gb', '7001', 'wal')), ['000000010000000000000001'], 'no part of the failed copy');
        // A folder its user may not write to: the write's own error, not a later one.
        mkdirSync(join(root, 'gb', 'shut'), { mode: 0o500 });
        if (process.getuid?.() !== 0) await assert.rejects(place.put('shut/x', Buffer.from('x')), /EACCES/);
        chmodSync(join(root, 'gb', 'shut'), 0o700);
        await place.remove('folder/never');
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson a list in its names\' order, no half-written file in it; a name not held is none; a path not read is an error', async () => {
    const root = mkdtempSync(join(tmpdir(), 'gb-place-'));
    const place = folderPlace(root, '');
    try {
        const names = Array.from({ length: 24 }, (_, i) => `7001/wal/${((i * 7919) % 97).toString(16).padStart(24, '0')}`);
        for (const name of names) await place.put(name, Buffer.from(name));
        writeFileSync(join(root, '7001', 'wal', `${names[0]}.1a2b3c.part`.slice('7001/wal/'.length)), 'half');
        assert.deepEqual((await place.list('7001/')).map((h) => h.name), [...names].sort());
        assert.deepEqual(await place.list('8002/'), [], 'a series never copied');
        assert.equal(await place.get('7001/wal/none'), null);
        assert.equal(await place.has('7001/wal/none'), false);
        writeFileSync(join(root, 'file'), 'not a folder');
        await assert.rejects(place.list('file/'), /ENOTDIR/);
        await assert.rejects(place.get('file/x'), /ENOTDIR/);
        await assert.rejects(place.has('file/x'), /ENOTDIR/);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson a copy in flight: beside its name as the name, 12 hex digits and .part, each piece in the file before the next is asked, under its name once whole', async () => {
    const root = mkdtempSync(join(tmpdir(), 'gb-place-'));
    const place = folderPlace(root, '');
    try {
        const folder = join(root, '7001', 'wal');
        const piece = Buffer.alloc(256 * 1024, 1);
        const seen: Array<[string, number]> = [];
        const bytes = await place.putStream('7001/wal/000000010000000000000001', (async function* () {
            for (let i = 0; i < 3; i += 1) {
                if (i > 0) {
                    const names = readdirSync(folder);
                    seen.push([names.join(','), names.length === 1 ? statSync(join(folder, names[0] as string)).size : -1]);
                }
                yield piece;
            }
        })());
        assert.equal(bytes, 3 * piece.length);
        assert.equal(seen.length, 2);
        for (const [i, [names, size]] of seen.entries()) {
            assert.match(names, /^000000010000000000000001\.[0-9a-f]{12}\.part$/, 'beside its name, never under it before it is whole');
            assert.equal(size, (i + 1) * piece.length, 'the pieces given so far in the file before the next is asked');
        }
        assert.deepEqual(readdirSync(folder), ['000000010000000000000001']);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson a copy leaves no descriptor open behind it, whole or failed; a failed one no part file, though its file was open', async () => {
    const root = mkdtempSync(join(tmpdir(), 'gb-place-'));
    const place = folderPlace(root, '');
    const opened = (): number => readdirSync('/dev/fd').length;
    try {
        await place.put('7001/wal/000000010000000000000001', Buffer.from('a'));
        const before = opened();
        await place.put('7001/wal/000000010000000000000002', Buffer.from('b'));
        assert.equal(opened(), before, 'the file and its folder closed once flushed');
        const folder = join(root, '7001', 'wal');
        await assert.rejects(place.putStream('7001/wal/000000010000000000000003', (async function* () {
            yield Buffer.from('c');
            while (!readdirSync(folder).some((n) => n.endsWith('.part'))) await new Promise((r) => setTimeout(r, 5));
            throw new Error('the source failed');
        })()), /the source failed/);
        await new Promise((r) => setTimeout(r, 50));
        assert.deepEqual([readdirSync(folder), opened()], [['000000010000000000000001', '000000010000000000000002'], before], 'its file closed and gone');
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson a source that fails before its file is open: the copy fails by the source\'s error, its part removed once the open has made it, never before, none left', { timeout: 10_000 }, async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'gb-place-'));
    const place = folderPlace(root, '');
    const found: boolean[] = [];
    try {
        await removing(t, (path) => { found.push(existsSync(path)); }, async () => {
            // The source fails as its second piece is asked, before the stream has even asked for its file's open.
            await assert.rejects(place.putStream('7001/wal/broken', (async function* () { yield Buffer.alloc(1); throw new Error('the source failed'); })()), /the source failed/);
        });
        assert.deepEqual(found, [true], 'its part removed once, after its open made the file');
        assert.deepEqual(readdirSync(join(root, '7001', 'wal')), [], 'no part left');
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson a source that fails while a piece\'s write is under way, the stream not drained: the copy fails by the source\'s error, never by the write it cut short', { timeout: 10_000 }, async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'gb-place-'));
    const place = folderPlace(root, '');
    // The piece's write held unanswered until the source has failed, then its file's close seen, through the module the file's stream
    // writes and closes by, and put back after: the stream destroyed with its write in flight, as a slow disk leaves it.
    const piece = Buffer.from('TEST a piece in flight');
    let file: unknown = null;
    let asked = (): void => {};
    const writeAsked = new Promise<void>((resolve) => { asked = resolve; });
    let shut = (): void => {};
    const fileClosed = new Promise<void>((resolve) => { shut = resolve; });
    let answer: (() => void) | null = null;
    let released = false;
    const release = (): void => {
        if (released) return;
        released = true;
        answer?.();
    };
    const [write, close] = [fs.write, fs.close] as unknown as [(...args: unknown[]) => void, (...args: unknown[]) => void];
    const writing = t.mock.method(fs, 'write', ((...args: unknown[]) => {
        const done = args.pop() as (...answered: unknown[]) => void;
        if (!(Buffer.isBuffer(args[1]) && args[1].equals(piece))) return write.call(fs, ...args, done);
        file = args[0];
        asked();
        return write.call(fs, ...args, (...answered: unknown[]) => {
            answer = () => done(...answered);
            if (released) answer();
        });
    }) as never);
    const closing = t.mock.method(fs, 'close', ((...args: unknown[]) => {
        const done = args.pop() as (...answered: unknown[]) => void;
        return close.call(fs, ...args, (...answered: unknown[]) => {
            done(...answered);
            if (args[0] === file) shut();
        });
    }) as never);
    try {
        // Each removal waits for the write the failure cut short to be answered and its file closed, as a slow disk orders them: a copy
        // that removed its part at once would see that write's error first.
        await removing(t, async () => {
            release();
            await fileClosed;
            await new Promise((resolve) => setImmediate(resolve));
        }, async () => {
            await assert.rejects(place.putStream('7001/wal/broken', (async function* () {
                yield piece;
                await writeAsked;
                setImmediate(release);
                throw new Error('the source failed');
            })()), /the source failed/);
        });
        assert.deepEqual(readdirSync(join(root, '7001', 'wal')), [], 'no part left');
    } finally {
        writing.mock.restore();
        closing.mock.restore();
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson a folder that refuses the file, then a source that fails too: the copy fails by the file\'s own error, not the source\'s', { timeout: 10_000 }, async () => {
    const root = mkdtempSync(join(tmpdir(), 'gb-place-'));
    const place = folderPlace(root, '');
    try {
        mkdirSync(join(root, 'shut'), { mode: 0o500 });
        const failing = (async function* () {
            yield Buffer.from('x');
            await new Promise((r) => setTimeout(r, 300));
            throw new Error('the source failed');
        })();
        if (process.getuid?.() !== 0) await assert.rejects(place.putStream('shut/x', failing), /EACCES/);
    } finally {
        chmodSync(join(root, 'shut'), 0o700);
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson a disk that refuses a copy\'s bytes, between its pieces or at its end: the copy fails by that error, nothing under its name, no part left', () => {
    const root = mkdtempSync(join(tmpdir(), 'gb-place-'));
    try {
        // A process whose files may not pass a few KiB, as a full disk refuses them: Node ignores SIGXFSZ, so the write fails EFBIG.
        const script = `
            import { readdirSync } from 'node:fs';
            import { folderPlace } from ${JSON.stringify(join(import.meta.dirname, 'place.ts'))};
            const place = folderPlace(${JSON.stringify(root)}, '');
            const piece = Buffer.alloc(12 * 1024, 1);
            const outcome = (name, source) => place.putStream(name, source).then((bytes) => 'whole ' + bytes, (error) => error.code);
            const slow = await outcome('a/slow', (async function* () { yield piece; await new Promise((r) => setTimeout(r, 300)); yield piece; })());
            const fast = await outcome('a/fast', (async function* () { yield piece; })());
            process.stdout.write(JSON.stringify([slow, fast, readdirSync(${JSON.stringify(join(root, 'a'))})]));
        `;
        const ran = spawnSync('/bin/sh', ['-c', 'ulimit -f 8 && exec "$0" --input-type=module -e "$1"', process.execPath, script], { encoding: 'utf8', timeout: 30_000 });
        assert.deepEqual(JSON.parse(ran.stdout === '' ? 'null' : ran.stdout), ['EFBIG', 'EFBIG', []], ran.stderr);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson a list in its names\' order where a folder\'s name begins a file\'s: the file whose next character sorts before the slash first, as a bucket lists them', async () => {
    const root = mkdtempSync(join(tmpdir(), 'gb-place-'));
    const place = folderPlace(root, '');
    try {
        for (const name of ['folder/20261218T100000Z', 'folder-old', 'folder.note']) await place.put(name, Buffer.from(name));
        assert.deepEqual((await place.list('')).map((h) => h.name), ['folder-old', 'folder.note', 'folder/20261218T100000Z']);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});
