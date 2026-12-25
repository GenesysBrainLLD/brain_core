// `codemap check` gives no verdict about a tree it has not indexed: here a fresh index passed; a stale one refused, alone and over the
// whole suite: driftCheckStaleAlone.test.ts and driftCheckStaleWhole.test.ts. A check id it does not know and a comparison that could not
// run: driftCheckRefusals.test.ts; judging a stale index on request: driftCheckAsIs.test.ts; the verdict once it is current:
// driftCheckCurrent.test.ts. Built in a sandbox copy of the tree (tools/indexer/testing/driftSandbox.ts), since on a clean tree a check
// that compares and one that does not print the same; that copy's index is the tree's committed one, byte for byte, here too.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { codemap, ID, sandboxCopy } from './testing/driftSandbox.ts';

test('check passes a fresh index', () => {
    const dir = sandboxCopy();
    try {
        const fresh = codemap(dir, 'check', ID);
        assert.equal(fresh.status, 0, fresh.stderr);
        assert.match(fresh.stdout, /\bpass\b/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

const REPO = join(import.meta.dirname, '../..');

/** The tables of the index under `root`, by name. */
const tables = (root: string): string[] => readdirSync(join(root, 'index')).filter((name) => name.endsWith('.jsonl')).sort();

// @lesson -- red with a copy that leaves out a file the indexer finds (testing/treeCopy.ts, rootTargets): a file at the root a module
// requires, .dependency-cruiser.cjs, which tools/boundaries.test.ts reads -- its edge and its lesson's cover gone from the copy's index.
test('the copy\'s index is the tree\'s committed one, byte for byte, every table', () => {
    const dir = sandboxCopy();
    try {
        assert.deepEqual(tables(dir), tables(REPO), 'the same tables');
        for (const table of tables(REPO)) {
            const [copy, tree] = [readFileSync(join(dir, 'index', table), 'utf8'), readFileSync(join(REPO, 'index', table), 'utf8')];
            if (copy === tree) continue;
            const [ours, theirs] = [new Set(copy.split('\n')), new Set(tree.split('\n'))];
            assert.fail(`${table}: the tree's rows the copy lacks ${JSON.stringify([...theirs].filter((row) => !ours.has(row)).slice(0, 3))}, `
                + `the copy's the tree lacks ${JSON.stringify([...ours].filter((row) => !theirs.has(row)).slice(0, 3))}`);
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
