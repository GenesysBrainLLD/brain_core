// The invariant table the generator writes says fail for the check a tree breaks and pass for every other, over a sandbox copy of the four
// scan roots (tools/indexer/testing/driftSandbox.ts). The single-copy invariant's own names: tools/indexer/driftInvariants.test.ts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { generate } from './generate.ts';
import { ID, ROGUE, sandboxCopy } from './testing/driftSandbox.ts';
import { CHECKS } from './usage.ts';

test('the invariant table the generator writes says fail for the check a tree breaks, and pass for every other', () => {
    // @lesson -- red with the generator writing every invariant as passing (generate.ts, the invariant table): a lesson that reads the
    // checks alone, never the table it writes, stays green.
    const dir = sandboxCopy();
    const index = join(dir, 'index');
    const statuses = () => readFileSync(join(index, 'invariant.jsonl'), 'utf8').split('\n').filter(Boolean)
        .map((line) => JSON.parse(line) as { check_command: string; status: string })
        .map((row) => [row.check_command.replace('./tools/codemap check ', ''), row.status]);
    try {
        const before = statuses();
        assert.deepEqual(before.map(([id]) => id).sort(), CHECKS.map((c) => c.id).sort(), 'a row for each check');
        assert.deepEqual(before.filter(([, status]) => status !== 'pass'), [], 'the control: the copy as it is passes every check');
        writeFileSync(join(dir, ROGUE), 'export function canReadMemory(): boolean { return true; }\n');
        generate(dir, index);
        assert.deepEqual(statuses(), before.map(([id]) => [id, id === ID ? 'fail' : 'pass']), `${ID} broken, and it alone`);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
