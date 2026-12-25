// A manifest gone from the committed index is reported missing by the comparison; regenerating repairs it: driftMissingRegenerated.test.ts.
// What separates it from a manifest that is there and cannot be read (tools/indexer/driftUnreadable.test.ts) is the error and nothing
// else. Built in a sandbox copy of the tree (tools/indexer/testing/driftSandbox.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';

import { indexDrift } from './drift.ts';
import { sandboxCopy } from './testing/driftSandbox.ts';

test('a manifest gone is reported missing', () => {
    const dir = sandboxCopy();
    const index = join(dir, 'index');
    try {
        rmSync(join(index, 'symbol.jsonl'));
        assert.deepEqual(indexDrift(dir, index), ['  symbol.jsonl: missing from the committed index']);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
