// `codemap check` judges a stale index only when told to: `--as-is` judges the committed manifests as they are and says so in what it
// prints, and once the tree is indexed again the check fails on the module it forbids. Its refusals of a stale index without it:
// tools/indexer/driftCheck.test.ts. Built in a sandbox copy of the tree (tools/indexer/testing/driftSandbox.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { generate } from './generate.ts';
import { codemap, ID, ROGUE, sandboxCopy } from './testing/driftSandbox.ts';

// @lesson -- red with `--as-is` comparing as a check does, or printing what it judges as if it were current (drift.ts, the comparison it
// skips): the bytes as they are refused, or passed with no word that they are; and with a check that passes an index once it is current.
test('check judges a stale index only when told to, saying so, and fails once it is current', () => {
    const dir = sandboxCopy();
    try {
        // A copy of an authorization rule outside the kernel, written and not yet indexed.
        writeFileSync(join(dir, ROGUE), 'export function canReadMemory(): boolean { return true; }\n');

        // --as-is judges the bytes as they are, and says so in the output it prints.
        const asIs = codemap(dir, 'check', ID, '--as-is');
        assert.equal(asIs.status, 0, 'the stale manifests still say pass -- that is what --as-is shows');
        assert.match(asIs.stdout, /AS THEY ARE/);

        generate(dir, join(dir, 'index'));
        const current = codemap(dir, 'check', ID);
        assert.equal(current.status, 1, current.stdout + current.stderr);
        assert.match(current.stdout, /\bFAIL\b/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
