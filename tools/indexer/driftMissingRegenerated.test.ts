// A manifest gone from the committed index, reported missing (driftMissing.test.ts), is repaired by regenerating: every manifest there
// again, byte for byte what a generation of the same tree wrote. Built in a sandbox copy of the tree
// (tools/indexer/testing/driftSandbox.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { generate } from './generate.ts';
import { sandboxCopy } from './testing/driftSandbox.ts';

test('a manifest gone is repaired by regenerating', () => {
    const [dir, whole] = [sandboxCopy(), sandboxCopy()];
    const [index, before] = [join(dir, 'index'), join(whole, 'index')];
    try {
        rmSync(join(index, 'symbol.jsonl'));
        assert.ok(!existsSync(join(index, 'symbol.jsonl')), 'the control: the manifest is gone');
        generate(dir, index);
        assert.deepEqual(readdirSync(index).sort(), readdirSync(before).sort(), 'the same manifests');
        for (const name of readdirSync(before)) {
            assert.ok(readFileSync(join(index, name)).equals(readFileSync(join(before, name))), `${name}: the bytes of the first generation`);
        }
    } finally {
        for (const copy of [dir, whole]) rmSync(copy, { recursive: true, force: true });
    }
});
