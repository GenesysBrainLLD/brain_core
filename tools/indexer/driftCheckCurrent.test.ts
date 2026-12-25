// `codemap check` fails on the module the kernel forbids once the tree is indexed with it; refused while the index is stale:
// driftCheckStaleAlone.test.ts. Built in a copy of the tree with no index but the one made here (tools/indexer/testing/driftSandbox.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { generate } from './generate.ts';
import { codemap, ID, inputCopy, ROGUE } from './testing/driftSandbox.ts';

// @lesson -- red with a check that passes an index once it is current, whatever it holds.
test('check fails the module the kernel forbids once the index is current', () => {
    const dir = inputCopy();
    try {
        // A copy of an authorization rule outside the kernel, indexed.
        writeFileSync(join(dir, ROGUE), 'export function canReadMemory(): boolean { return true; }\n');
        generate(dir, join(dir, 'index'));
        const current = codemap(dir, 'check', ID);
        assert.equal(current.status, 1, current.stdout + current.stderr);
        assert.match(current.stdout, /\bFAIL\b/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
