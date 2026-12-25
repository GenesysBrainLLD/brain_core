// `codemap check` with one check refuses a stale index, with no verdict row; over the whole suite: driftCheckStaleWhole.test.ts; a fresh
// one passed: driftCheck.test.ts. Built in a sandbox copy of the tree (tools/indexer/testing/driftSandbox.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { codemap, ID, ROGUE, sandboxCopy } from './testing/driftSandbox.ts';

// @lesson -- red with `check` judging the committed manifests as they are (drift.ts, the comparison before a verdict): a module the
// kernel forbids, written and not indexed, passes the one-copy check.
test('check refuses a stale index, with no verdict row, and names what differs', () => {
    const dir = sandboxCopy();
    try {
        // A copy of an authorization rule outside the kernel, written and not yet indexed: the condition of the defect.
        writeFileSync(join(dir, ROGUE), 'export function canReadMemory(): boolean { return true; }\n');

        const stale = codemap(dir, 'check', ID);
        assert.equal(stale.status, 3, 'a stale index is a refusal, distinct from pass (0) and FAIL (1)');
        assert.equal(stale.stdout, '', 'a refusal prints no verdict row at all');
        assert.match(stale.stderr, /refused/);
        assert.match(stale.stderr, /symbol\.jsonl/, 'the refusal names what differs');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
