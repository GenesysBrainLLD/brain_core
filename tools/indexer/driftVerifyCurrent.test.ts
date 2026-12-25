// `codemap verify` judges the tree once it is indexed again: the module the kernel forbids, written and indexed, fails the single-copy
// check. Its refusal of a stale index: tools/indexer/driftVerify.test.ts. Built in a copy of the
// tree with no index but the one made here (tools/indexer/testing/driftSandbox.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { generate } from './generate.ts';
import { codemap, ID, inputCopy, ROGUE } from './testing/driftSandbox.ts';

test('verify fails the module the kernel forbids once the tree is indexed again', () => {
    const dir = inputCopy();
    try {
        writeFileSync(join(dir, ROGUE), 'export function canReadMemory(): boolean { return true; }\n');
        generate(dir, join(dir, 'index'));
        const current = codemap(dir, 'verify');
        assert.equal(current.status, 1, current.stdout + current.stderr);
        assert.match(current.stdout, new RegExp(`check:${ID}\\s+FAIL`));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
