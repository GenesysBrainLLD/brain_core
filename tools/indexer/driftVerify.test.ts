// `codemap verify` passes a fresh index; it refuses a stale one as `codemap check` does, and judges the manifests as they are only when told
// to (`--as-is`): driftVerifyStale.test.ts. Its verdict once the tree is indexed again: tools/indexer/driftVerifyCurrent.test.ts. Built in a
// sandbox copy of the tree (tools/indexer/testing/driftSandbox.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';

import { codemap, sandboxCopy } from './testing/driftSandbox.ts';

test('verify passes a fresh index', () => {
    const dir = sandboxCopy();
    try {
        const fresh = codemap(dir, 'verify');
        assert.equal(fresh.status, 0, fresh.stdout + fresh.stderr);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
