// `codemap check` judges a stale index only when told to: `--as-is` judges the committed manifests as they are and says so in what it
// prints. Its refusals of a stale index without it: tools/indexer/driftCheckStaleAlone.test.ts; its verdict once the tree is indexed
// again: driftCheckCurrent.test.ts. Built in a sandbox copy of the tree (tools/indexer/testing/driftSandbox.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { codemap, ID, ROGUE, sandboxCopy } from './testing/driftSandbox.ts';

// @lesson -- red with `--as-is` comparing as a check does, or printing what it judges as if it were current (drift.ts, the comparison it
// skips): the bytes as they are refused, or passed with no word that they are.
test('check judges a stale index only when told to, saying so', () => {
    const dir = sandboxCopy();
    try {
        // A copy of an authorization rule outside the kernel, written and not yet indexed.
        writeFileSync(join(dir, ROGUE), 'export function canReadMemory(): boolean { return true; }\n');

        const asIs = codemap(dir, 'check', ID, '--as-is');
        assert.equal(asIs.status, 0, 'the stale manifests still say pass -- that is what --as-is shows');
        assert.match(asIs.stdout, /AS THEY ARE/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
