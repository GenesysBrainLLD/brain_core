// `codemap check` and `codemap verify` give no verdict about a tree they have not indexed: every invariant is a query over the committed
// manifests, so a check compares the committed index with a fresh generation first and refuses, 3, where they differ, printing what does;
// `--as-is` judges the bytes as they are and says so. Here the comparison itself, empty on a fresh index and naming what a module changes,
// and `--as-is` stopped by a manifest it cannot read; the invariants the checks read: driftInvariants.test.ts. Each condition is built in
// a sandbox copy of the four scan roots (tools/indexer/testing/driftSandbox.ts), since on a clean tree both print the same.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { buildDb } from './db.ts';
import { indexDrift } from './drift.ts';
import { codemap, ID, ROGUE, sandboxCopy, unreadable } from './testing/driftSandbox.ts';

test('the drift comparison is empty on a fresh index and names what a new module changes', () => {
    const dir = sandboxCopy();
    try {
        assert.deepEqual(indexDrift(dir, join(dir, 'index')), []);
        writeFileSync(join(dir, ROGUE), 'export function canReadMemory(): boolean { return true; }\n');
        const problems = indexDrift(dir, join(dir, 'index')).join('\n');
        assert.match(problems, /module\.jsonl: \+1 -0/);
        assert.match(problems, /symbol\.jsonl: \+1 -0/);
        assert.match(problems, /rogueAuthorization/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('--as-is skips the comparison and not the reading: an unreadable manifest stops it too', (t) => {
    // @lesson -- red with every error reading a manifest taken for an empty table (db.ts, buildDb): with symbol.jsonl at mode 000,
    // `check ... --as-is` prints pass and exits 0, and `verify --as-is` exits 0 with every manifest present -- verdicts over a table
    // nothing read.
    const dir = sandboxCopy();
    const index = join(dir, 'index');
    const manifest = join(index, 'symbol.jsonl');
    try {
        if (!unreadable(t, manifest)) return;
        for (const args of [['check', ID, '--as-is'], ['verify', '--as-is']]) {
            const r = codemap(dir, ...args);
            assert.notEqual(r.status, 0, `${args[0]} --as-is judged a manifest it could not read\n${r.stdout}`);
            assert.equal(r.stdout, '', `${args[0]} --as-is: no verdict row, and no banner announcing one`);
            assert.match(r.stderr, /EACCES/, `${args[0]} --as-is: the cause is named`);
        }
        assert.throws(() => buildDb(index), { code: 'EACCES' });

        // Absent rather than unreadable, it is still an empty table, which verify's inventory
        // names: what separates the two outcomes is the error and nothing else.
        chmodSync(manifest, 0o644);
        rmSync(manifest);
        assert.equal(buildDb(index).prepare('SELECT COUNT(*) AS n FROM symbol').get()?.n, 0);
        const absent = codemap(dir, 'verify', '--as-is');
        assert.equal(absent.status, 1, absent.stdout + absent.stderr);
        assert.match(absent.stderr, /declared manifest is missing: symbol\.jsonl/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
