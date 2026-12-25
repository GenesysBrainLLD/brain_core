// The comparison of the committed index with a fresh generation names what a new module changes, each manifest with its rows; empty on a
// fresh index: driftFresh.test.ts. Built in a sandbox copy of the tree (tools/indexer/testing/driftSandbox.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { indexDrift } from './drift.ts';
import { ROGUE, sandboxCopy } from './testing/driftSandbox.ts';

test('the drift comparison names what a new module changes', () => {
    const dir = sandboxCopy();
    try {
        writeFileSync(join(dir, ROGUE), 'export function canReadMemory(): boolean { return true; }\n');
        const problems = indexDrift(dir, join(dir, 'index')).join('\n');
        assert.match(problems, /module\.jsonl: \+1 -0/);
        assert.match(problems, /symbol\.jsonl: \+1 -0/);
        assert.match(problems, /rogueAuthorization/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
