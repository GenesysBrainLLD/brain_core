// `codemap check` refuses before any verdict what it cannot judge: a check id it does not know, before any indexing; and a comparison
// that could not run -- its temporary directory gone, a generator that throws --, told apart from a stale index. A stale index's refusals:
// tools/indexer/driftCheck.test.ts. Built in a sandbox copy of the tree (tools/indexer/testing/driftSandbox.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { codemap, codemapWith, ID, ROGUE, sandboxCopy } from './testing/driftSandbox.ts';

test('an unknown check id is a usage error before any indexing', () => {
    // @lesson -- red with the id judged after the comparison: on a stale index the comparison refuses first, 3, where the guard answers
    // 2 before anything is generated; a fresh index, which the comparison passes, prints 2 either way and tells the two orders not apart.
    const dir = sandboxCopy();
    try {
        writeFileSync(join(dir, ROGUE), 'export function canReadMemory(): boolean { return true; }\n');
        const r = codemap(dir, 'check', 'no-such-invariant');
        assert.equal(r.status, 2, r.stderr);
        assert.match(r.stderr, /unknown check/);
        assert.doesNotMatch(r.stderr, /refused/, 'the id was judged before the index was');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a comparison that could not run is told apart from a stale index', () => {
    // @lesson -- red with every failure of the comparison read as a stale index: exit 3 and "Run ./tools/codemap-generate" said of a
    // CURRENT index when TMPDIR names a directory that does not exist, where regenerating changes no byte and the next check refuses again.
    const dir = sandboxCopy();
    try {
        const nowhere = { TMPDIR: join(dir, 'no-such-directory') };
        for (const args of [['check', ID], ['verify']]) {
            const r = codemapWith(nowhere, dir, ...args);
            assert.equal(r.status, 4, `${args[0]}: neither current nor stale is known\n${r.stderr}`);
            assert.equal(r.stdout, '', `${args[0]}: no verdict row either way`);
            assert.match(r.stderr, /ENOENT/, `${args[0]}: the cause is named`);
            assert.doesNotMatch(r.stderr, /codemap-generate|refused/,
                `${args[0]}: regenerating repairs nothing here, so it is not advised`);
        }
        // The control: this index IS current.
        assert.equal(codemap(dir, 'check', ID).status, 0);

        // A generator that throws -- here on a rule prefix whose directory is gone -- is the
        // same outcome, and the temp directory it was writing into is still removed.
        rmSync(join(dir, 'services/masker'), { recursive: true });
        const scratch = join(dir, 'scratch');
        mkdirSync(scratch);
        const dead = codemapWith({ TMPDIR: scratch }, dir, 'check', ID);
        assert.equal(dead.status, 4, dead.stderr);
        assert.match(dead.stderr, /rule prefix/);
        assert.doesNotMatch(dead.stderr, /codemap-generate|refused/);
        assert.deepEqual(readdirSync(scratch), [], 'a failed generation leaves no temp directory behind');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
