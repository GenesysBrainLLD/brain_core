// `codemap check` over the whole suite refuses a stale index, as with one check (driftCheckStaleAlone.test.ts): no invariant is judged on
// it. Built in a sandbox copy of the tree (tools/indexer/testing/driftSandbox.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { codemap, ROGUE, sandboxCopy } from './testing/driftSandbox.ts';

// @lesson -- red with the whole suite judged on the committed manifests as they are (drift.ts, the comparison before a verdict): every
// invariant's row printed for a tree that is not the one indexed.
test('check over the whole suite refuses a stale index, with no verdict row', () => {
    const dir = sandboxCopy();
    try {
        writeFileSync(join(dir, ROGUE), 'export function canReadMemory(): boolean { return true; }\n');

        const all = codemap(dir, 'check');
        assert.equal(all.status, 3, all.stdout + all.stderr);
        assert.equal(all.stdout, '');
        assert.match(all.stderr, /refused/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
