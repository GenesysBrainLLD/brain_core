// The single-copy invariant reads the kernel's names off the package rather than a longer list: a name it does not export yet is nobody's,
// and is watched from the regeneration that indexes it in the package; a name it exports already: driftInvariants.test.ts. Built in a
// copy of what the indexer reads (tools/indexer/testing/driftSandbox.ts, inputCopy), its two indexes the suite's own regenerations.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { generate } from './generate.ts';
import { codemap, ID, inputCopy, ROGUE } from './testing/driftSandbox.ts';

test('the single-copy invariant watches a name the kernel does not export yet from the regeneration that indexes it in the package', () => {
    // --as-is below, each verdict following a regeneration on the line before it, as in driftInvariants.test.ts.
    const dir = inputCopy();
    try {
        // Read off the package rather than a longer list: a name it does not export yet is nobody's, and it is watched from the
        // regeneration that indexes it in the package.
        writeFileSync(join(dir, ROGUE), 'export function decideFutureRule(): boolean { return true; }\n');
        generate(dir, join(dir, 'index'));
        assert.equal(codemap(dir, 'check', ID, '--as-is').status, 0, 'not a kernel name yet');
        writeFileSync(join(dir, 'packages/kernel-authorization/src/futureRule.ts'),
            'export function decideFutureRule(): boolean { return false; }\n');
        generate(dir, join(dir, 'index'));
        assert.equal(codemap(dir, 'check', ID, '--as-is').status, 1, 'a kernel name from now on');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
