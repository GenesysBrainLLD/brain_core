// The reading of the held-out part through closedRead (closedRead.ts): a reading denied -- EACCES, EPERM -- skips the lesson, saying why,
// and gives null, as does a private dataset absent from a tree that holds none of them; any other failure is the lesson's, thrown, a private
// dataset absent beside others held among them; a reading that succeeds gives what it read. On readings of its own: errors made to order, a
// file of its own at mode 000, as the part is where its reading is denied, and trees of its own with their list of private datasets.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { accessSync, chmodSync, constants, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { closedRead } from './closedRead.ts';

/** A lesson's context that records the skips asked of it. */
function context(): { readonly t: TestContext; readonly skipped: string[] } {
    const skipped: string[] = [];
    return { t: { skip: (why?: string) => { skipped.push(why ?? ''); } } as unknown as TestContext, skipped };
}

/** A reading that fails with `code`, as the file system throws, or with none. */
const failing = (code: string | undefined) => (): never => {
    throw Object.assign(new Error(`TEST ${code ?? 'no code'}`), code === undefined ? {} : { code });
};

const why = (code: string) => `the held-out part's reading is denied here (${code}): its lessons run where it can be read`;

// @lesson -- red with closedRead skipping every failure (a reading that fails for another cause passed as skipped), with it skipping none
// (each suite that reads the part red where its reading is denied), or with EPERM taken for the lesson's failure.
test('a reading denied skips the lesson saying why and gives null; any other failure is the lesson\'s; a reading that succeeds gives what it read', (lesson) => {
    for (const code of ['EACCES', 'EPERM']) {
        const { t, skipped } = context();
        let got: unknown;
        assert.doesNotThrow(() => { got = closedRead(t, failing(code)); }, `${code}: denied, never the lesson's failure`);
        assert.equal(got, null, code);
        assert.deepEqual(skipped, [why(code)]);
    }
    for (const code of ['ENOENT', 'EISDIR', undefined]) {
        const { t, skipped } = context();
        assert.throws(() => closedRead(t, failing(code)), { message: `TEST ${code ?? 'no code'}` });
        assert.deepEqual(skipped, [], `${code ?? 'no code'}: the lesson's failure, nothing skipped`);
    }
    const read = context();
    assert.deepEqual(closedRead(read.t, () => ({ cases: 1 })), { cases: 1 });
    assert.deepEqual(read.skipped, []);
    // The control: a file at mode 000, read where this user cannot read it, is denied as the part is.
    const dir = mkdtempSync(join(tmpdir(), 'closed-read-'));
    try {
        const file = join(dir, 'closed.json');
        writeFileSync(file, '[]\n');
        chmodSync(file, 0o000);
        let readable = true;
        try { accessSync(file, constants.R_OK); } catch { readable = false; }
        if (readable) {
            lesson.diagnostic('this user reads a file at mode 000: the control of a real denial cannot be made here');
            return;
        }
        const denied = context();
        assert.equal(closedRead(denied.t, () => readFileSync(file, 'utf8')), null);
        assert.deepEqual(denied.skipped, [why('EACCES')]);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

// @lesson -- red with closedRead skipping a private dataset's absence where the tree holds others (a case lost unseen), with it failing the
// lesson where the tree holds none of them (the public snapshot's lessons red), or with it skipping the absence of a file no list names.
test('a private dataset absent from a tree that holds none skips the lesson saying so; absent beside one held, it fails, as an absent file no list names does', () => {
    const dir = mkdtempSync(join(tmpdir(), 'closed-read-tree-'));
    try {
        mkdirSync(join(dir, 'tools'));
        writeFileSync(join(dir, 'tools/privateDatasets.txt'), 'a.json\nb.json\n');
        const reading = (file: string) => () => readFileSync(join(dir, file), 'utf8');
        const none = context();
        assert.equal(closedRead(none.t, reading('a.json'), dir), null);
        assert.deepEqual(none.skipped, ['a.json is a private dataset this repository does not hold (tools/privateDatasets.txt): its lessons run where the private datasets are']);
        const unlisted = context();
        assert.throws(() => closedRead(unlisted.t, reading('c.json'), dir), { code: 'ENOENT' });
        writeFileSync(join(dir, 'b.json'), '[]\n');
        const partial = context();
        assert.throws(() => closedRead(partial.t, reading('a.json'), dir), /holds 1 of the 2 private datasets tools\/privateDatasets\.txt lists, and not a\.json: /);
        assert.deepEqual([unlisted.skipped, partial.skipped], [[], []], 'never skipped');
        writeFileSync(join(dir, 'a.json'), '[1]\n');
        const whole = context();
        assert.equal(closedRead(whole.t, reading('a.json'), dir), '[1]\n');
        assert.deepEqual(whole.skipped, []);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
