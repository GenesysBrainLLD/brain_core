// The single-copy invariant `codemap check` reads watches every name the kernel exports, not a fixed list, over a sandbox copy of the tree
// (tools/indexer/testing/driftSandbox.ts): here a name it exports, declared in services/; a name it does not export yet, and the same once it
// does: driftInvariantsFuture.test.ts. The invariant table the generator writes: tools/indexer/driftInvariantsTable.test.ts; the comparison
// before a verdict: driftFresh.test.ts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { generate } from './generate.ts';
import { codemap, ID, ROGUE, sandboxCopy } from './testing/driftSandbox.ts';

test('the single-copy invariant watches every name the kernel exports, not a fixed list', () => {
    // @lesson -- red with the check reading a fixed list of names (usage.ts, kernel-authorization-single-copy): a services/ module
    // declaring a name the kernel exports passes it. --as-is below, each verdict following a regeneration on the line before it: the
    // comparison is driftFresh.test.ts's subject, the names this check reads are this one's.
    const dir = sandboxCopy();
    try {
        writeFileSync(join(dir, ROGUE), 'export function decideSpaceWrite(): boolean { return true; }\n');
        generate(dir, join(dir, 'index'));
        const copy = codemap(dir, 'check', ID, '--as-is');
        assert.equal(copy.status, 1, copy.stdout + copy.stderr);
        assert.match(copy.stdout, /\bFAIL\b/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
