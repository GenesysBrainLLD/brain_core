// The test files a run takes are find's over the scanned roots, and only one module decides them: tools/tests/files.ts, which
// the runner, the partition into shards and the summary all read.
//
// These hold it to find, the oracle here: on this tree, the same files; and in a sandbox, the cases a walk could settle otherwise
// than find -- a root that is not there, a directory reached through a link, a suite that is a link, a name that only looks like
// a suite. And to where it parts from find, on purpose: a directory named like a suite, which find prints and node --test would
// run by its index, is refused by name, and so is anything else so named that is not a file or a link to one; a root that is a
// link is walked, where find does not follow it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
import { join } from 'node:path';

import { testFiles } from './files.ts';

const REPO = join(import.meta.dirname, '../..');

/** The oracle: `find services packages apps tools -name '*.test.ts'`, its output whatever its exit. */
function found(dir: string): string[] {
    const r = spawnSync('find', ['services', 'packages', 'apps', 'tools', '-name', '*.test.ts'], { cwd: dir, encoding: 'utf8' });
    return r.stdout.split('\n').filter(Boolean).sort();
}

test('on this tree the files are find\'s, each once, in code-unit order, this one among them', () => {
    const files = testFiles(REPO);
    assert.deepEqual(files, found(REPO));
    assert.equal(new Set(files).size, files.length);
    assert.deepEqual(files, [...files].sort());
    assert.ok(files.includes('tools/tests/files.test.ts'));
});

test('a root that is not there holds none; a linked directory is not walked; a linked suite is taken; a near name is not', () => {
    const dir = mkdtempSync(join(tmpdir(), 'test-files-'));
    try {
        mkdirSync(join(dir, 'services/a/b'), { recursive: true });
        mkdirSync(join(dir, 'tools'));
        mkdirSync(join(dir, 'elsewhere'));
        for (const f of ['services/a/b/deep.test.ts', 'services/a/x.test.ts.orig', 'services/a/test.ts', 'services/a/x.test.tsx',
            'services/a/x.spec.ts', 'elsewhere/outside.test.ts']) writeFileSync(join(dir, f), '');
        symlinkSync(join(dir, 'elsewhere'), join(dir, 'tools/linked'));
        symlinkSync(join(dir, 'elsewhere/outside.test.ts'), join(dir, 'tools/link.test.ts'));
        const files = testFiles(dir);
        assert.deepEqual(files, ['services/a/b/deep.test.ts', 'tools/link.test.ts']);
        assert.deepEqual(files, found(dir), 'as find has it, packages and apps missing');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

/** What testFiles says of an entry named like a test file that is not a file. */
const refusal = (path: string, is: string): string =>
    `${path} is named like a test file and is ${is}: refused, and the run with it, never walked into, read or run (tools/tests/files.ts)`;

test('anything named like a suite that is not a file or a link to one is refused by name, though find takes it: a directory, a link to one, to nothing, to itself, a FIFO', () => {
    const dir = mkdtempSync(join(tmpdir(), 'test-files-'));
    try {
        mkdirSync(join(dir, 'services/odd.test.ts'), { recursive: true });
        mkdirSync(join(dir, 'tools/a/deep.test.ts/inner.test.ts'), { recursive: true });
        mkdirSync(join(dir, 'elsewhere'));
        for (const f of ['services/a.test.ts', 'services/odd.test.ts/index.js', 'tools/a/deep.test.ts/inner.test.ts/x.test.ts', 'elsewhere/target.ts']) {
            writeFileSync(join(dir, f), '');
        }
        symlinkSync(join(dir, 'elsewhere'), join(dir, 'tools/linked.test.ts'));
        symlinkSync(join(dir, 'nowhere.test.ts'), join(dir, 'tools/dangling.test.ts'));
        symlinkSync('loop.test.ts', join(dir, 'tools/loop.test.ts'));
        symlinkSync(join(dir, 'elsewhere/target.ts'), join(dir, 'tools/to-a-file.test.ts'));
        assert.equal(spawnSync('mkfifo', [join(dir, 'services/fifo.test.ts')]).status, 0);
        // find prints every one of them by its name, and goes into the directories.
        assert.deepEqual(found(dir), ['services/a.test.ts', 'services/fifo.test.ts', 'services/odd.test.ts', 'tools/a/deep.test.ts',
            'tools/a/deep.test.ts/inner.test.ts', 'tools/a/deep.test.ts/inner.test.ts/x.test.ts', 'tools/dangling.test.ts', 'tools/linked.test.ts',
            'tools/loop.test.ts', 'tools/to-a-file.test.ts']);
        assert.throws(() => testFiles(dir), (error: Error) => {
            assert.equal(error.message, [
                refusal('services/fifo.test.ts', 'neither a file nor a directory'), refusal('services/odd.test.ts', 'a directory'),
                refusal('tools/a/deep.test.ts', 'a directory'), refusal('tools/dangling.test.ts', 'a link to nothing it reaches (ENOENT)'),
                refusal('tools/linked.test.ts', 'a directory'), refusal('tools/loop.test.ts', 'a link to nothing it reaches (ELOOP)'),
            ].join('\n'));
            return true;
        });
        for (const f of ['services/odd.test.ts', 'tools/a', 'tools/linked.test.ts', 'tools/dangling.test.ts', 'tools/loop.test.ts', 'services/fifo.test.ts']) {
            rmSync(join(dir, f), { recursive: true });
        }
        assert.deepEqual(testFiles(dir), ['services/a.test.ts', 'tools/to-a-file.test.ts'], 'once they are gone, the rest as find has it');
        assert.deepEqual(testFiles(dir), found(dir));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a root that is a link is walked, where find does not follow it: a file added, none lost', () => {
    const dir = mkdtempSync(join(tmpdir(), 'test-files-'));
    try {
        mkdirSync(join(dir, 'services'));
        mkdirSync(join(dir, 'outside'));
        writeFileSync(join(dir, 'services/a.test.ts'), '');
        writeFileSync(join(dir, 'outside/b.test.ts'), '');
        symlinkSync(join(dir, 'outside'), join(dir, 'packages'));
        assert.deepEqual(found(dir), ['services/a.test.ts']);
        assert.deepEqual(testFiles(dir), ['packages/b.test.ts', 'services/a.test.ts']);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a socket named like a suite is refused by name, as a FIFO is: neither is a file', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'test-files-'));
    const server = createServer();
    try {
        mkdirSync(join(dir, 'services'));
        writeFileSync(join(dir, 'services/a.test.ts'), '');
        await new Promise<void>((resolve) => server.listen(join(dir, 'services/sock.test.ts'), resolve));
        assert.deepEqual(found(dir), ['services/a.test.ts', 'services/sock.test.ts']);
        assert.throws(() => testFiles(dir), { message: refusal('services/sock.test.ts', 'neither a file nor a directory') });
    } finally {
        await new Promise((resolve) => server.close(resolve));
        rmSync(dir, { recursive: true, force: true });
    }
});
