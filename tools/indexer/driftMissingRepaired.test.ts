// A manifest gone from the committed index, reported missing (driftMissing.test.ts), is repaired by regenerating. Built in a sandbox copy
// of the tree (tools/indexer/testing/driftSandbox.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { indexDrift } from './drift.ts';
import { generate } from './generate.ts';
import { sandboxCopy } from './testing/driftSandbox.ts';

test('a manifest gone is repaired by regenerating', () => {
    const dir = sandboxCopy();
    const index = join(dir, 'index');
    try {
        rmSync(join(index, 'symbol.jsonl'));
        assert.ok(!existsSync(join(index, 'symbol.jsonl')), 'the control: the manifest is gone');
        generate(dir, index);
        assert.deepEqual(indexDrift(dir, index), []);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
