// `codemap verify` refuses a stale index as `codemap check` does, and judges the manifests as they are only when told to (`--as-is`); a
// fresh index passed: driftVerify.test.ts. Built in a sandbox copy of the tree (tools/indexer/testing/driftSandbox.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { codemap, ID, ROGUE, sandboxCopy } from './testing/driftSandbox.ts';

test('verify refuses a stale index as check does, and judges it only when told to', () => {
    // @lesson -- red with verify reading the manifests without comparing them with the tree (cli.ts, requireCurrentIndex): with the module
    // below written and not indexed, `check` refuses with exit 3 while `verify` exits 0 and prints
    // `check:kernel-authorization-single-copy pass`.
    const dir = sandboxCopy();
    try {
        writeFileSync(join(dir, ROGUE), 'export function canReadMemory(): boolean { return true; }\n');

        const stale = codemap(dir, 'verify');
        assert.equal(stale.status, 3, 'the same refusal as check, distinct from pass (0) and FAIL (1)');
        assert.equal(stale.stdout, '', 'a refusal prints no verdict row at all');
        assert.match(stale.stderr, /codemap verify: refused/);
        assert.match(stale.stderr, /symbol\.jsonl/, 'the refusal names what differs');

        const asIs = codemap(dir, 'verify', '--as-is');
        assert.match(asIs.stdout, /AS THEY ARE/);
        assert.match(asIs.stdout, new RegExp(`check:${ID}\\s+pass`),
            'the stale manifests still say pass -- that is what --as-is shows');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
