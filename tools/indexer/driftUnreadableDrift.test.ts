// The comparison of a manifest that is there and cannot be read throws the reading's error, never "missing": the CLI's verdict on it is
// driftUnreadable.test.ts's. Built in a sandbox copy of the tree (tools/indexer/testing/driftSandbox.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';

import { indexDrift } from './drift.ts';
import { sandboxCopy, unreadable } from './testing/driftSandbox.ts';

test('the comparison of a manifest that is there and cannot be read throws its reading\'s error', (t) => {
    const dir = sandboxCopy();
    const index = join(dir, 'index');
    const manifest = join(index, 'symbol.jsonl');
    try {
        if (!unreadable(t, manifest)) return;
        assert.throws(() => indexDrift(dir, index), { code: 'EACCES' });
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
