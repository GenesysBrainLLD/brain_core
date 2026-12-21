// Gates 4 and 5+6 share one fresh generation of the tree (tools/ci): `codemap drift --keep <dir>` leaves the generation it compared with,
// and the digest of the tree it was made of beside it, and `codemap verify --fresh <dir>` compares the committed index with it instead of
// generating the tree again -- refused where the two differ, as on a generation of its own, and given no verdict where the directory holds
// no whole generation, or one of another tree. Read on trees and indexes of their own.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { RULE_TABLES } from './config.ts';
import { compareGiven, compareIndex, TREE_DIGEST, treeDigest } from './drift.ts';
import { TABLES } from './emit.ts';
import { ranToItsEnd } from './testing/child.ts';

const REPO = join(import.meta.dirname, '../..');
const CLI = join(REPO, 'tools/indexer/cli.ts');

/** An index of its own: every manifest TABLES declares, each a row of its name, but those `leave` names; `change` written into one. */
function manifests(dir: string, change: string | null = null, leave: readonly string[] = []): string {
    mkdirSync(dir, { recursive: true });
    for (const t of TABLES) if (!leave.includes(t)) writeFileSync(join(dir, `${t}.jsonl`), `{"table":"${t}"}\n${t === TABLES[0] && change !== null ? `${change}\n` : ''}`);
    return dir;
}

// @lesson -- red with gate 4's comparison refusing a generation that lacks a table (drift.ts, compareIndex): the table the generator no
// longer emits, which gate 4 reports as a difference, came out of `codemap drift` as an uncaught throw and its stack.
test('the comparison with a fresh generation already made: none where it is the committed index, a line where it differs or lacks a table; one handed over, a throw where it is no whole generation', () => {
    const root = mkdtempSync(join(tmpdir(), 'fresh-shared-'));
    try {
        const committed = manifests(join(root, 'index'));
        assert.deepEqual(compareIndex(committed, manifests(join(root, 'same'))), []);
        const differs = compareIndex(committed, manifests(join(root, 'other'), '{"row":"TEST new"}'));
        assert.deepEqual(differs.slice(0, 2), [`  ${TABLES[0]}.jsonl: +1 -0`, '    + {"row":"TEST new"}']);
        const part = manifests(join(root, 'part'), null, [TABLES[1]!]);
        assert.deepEqual(compareIndex(committed, part), [`  ${TABLES[1]}.jsonl: the generator no longer emits this table`]);
        assert.throws(() => compareGiven(committed, part, root), new RegExp(`holds no whole generation: ${TABLES[1]}\\.jsonl missing`));
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

// @lesson -- red with verify reading --fresh as current without comparing (cli.ts, requireCurrentIndex): handed a generation the committed
// index is not, gate 5+6 would judge a stale index, gate 4's red beside it the only sign.
test('verify --fresh refuses a committed index the given generation is not, exit 3, and gives no verdict on a directory with no whole generation, exit 4', () => {
    const root = mkdtempSync(join(tmpdir(), 'fresh-shared-cli-'));
    try {
        writeFileSync(join(root, 'tsconfig.json'), '{}\n');
        const env = { ...process.env, CODEMAP_REPO: root, CODEMAP_INDEX: manifests(join(root, 'index')) };
        const other = manifests(join(root, 'other'), '{"row":"TEST new"}');
        writeFileSync(join(other, TREE_DIGEST), `${treeDigest(root)}\n`);
        const stale = ranToItsEnd([CLI, 'verify', '--fresh', other], { env });
        assert.equal(stale.status, 3, stale.stdout + stale.stderr);
        assert.equal(stale.stdout, '', 'a refusal prints no verdict row');
        assert.match(stale.stderr, /codemap verify: refused/);
        mkdirSync(join(root, 'tools'));
        writeFileSync(join(root, 'tools/added.ts'), 'export const added = 1;\n');
        const another = ranToItsEnd([CLI, 'verify', '--fresh', other], { env });
        assert.equal(another.status, 4, another.stdout + another.stderr);
        assert.match(another.stderr, /holds a generation of another tree than .* holds now/);
        const none = ranToItsEnd([CLI, 'verify', '--fresh', join(root, 'nothing')], { env });
        assert.equal(none.status, 4, none.stdout + none.stderr);
        assert.match(none.stderr, /holds no whole generation/);
        const named = ranToItsEnd([CLI, 'verify', '--fresh'], { env });
        assert.equal(named.status, 2, 'the control: --fresh names a directory or is refused');
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

// @lesson -- red with a generation handed over that answers for any tree (drift.ts, compareGiven): kept, then a module added and the
// committed index as old as the generation, `verify --fresh` judged the index current, exit 0. Gate 4 keeps the digest (indexDrift), which
// every run of the gates holds: gate 5+6 refuses a generation that names no tree.
test('a generation handed over answers for the tree it was made of: one of another tree since, or of none, is refused', () => {
    const root = mkdtempSync(join(tmpdir(), 'fresh-shared-tree-'));
    try {
        writeFileSync(join(root, 'tsconfig.json'), '{}\n');
        mkdirSync(join(root, 'tools'));
        writeFileSync(join(root, 'tools/a.ts'), 'export const a = 1;\n');
        const [committed, kept] = [manifests(join(root, 'index')), manifests(join(root, 'kept'))];
        writeFileSync(join(kept, TREE_DIGEST), `${treeDigest(root)}\n`);
        assert.deepEqual(compareGiven(committed, kept, root), [], 'the control: the tree it was made of, the index it describes');
        writeFileSync(join(root, 'tools/b.ts'), 'export const b = 2;\n');
        assert.throws(() => compareGiven(committed, kept, root), /holds a generation of another tree than .* holds now: made before a change since/, 'a module added since');
        rmSync(join(root, 'tools/b.ts'));
        writeFileSync(join(root, 'tools/a.ts'), 'export const a = 3;\n');
        assert.throws(() => compareGiven(committed, kept, root), /another tree/, 'a module changed since');
        writeFileSync(join(root, 'tools/a.ts'), 'export const a = 1;\n');
        writeFileSync(join(root, 'root.cjs'), 'module.exports = 1;\n');
        assert.throws(() => compareGiven(committed, kept, root), /another tree/, 'a file at the root added since');
        rmSync(join(root, 'root.cjs'));
        writeFileSync(join(root, 'tsconfig.json'), '{"compilerOptions": {}}\n');
        assert.throws(() => compareGiven(committed, kept, root), /another tree/, 'tsconfig.json changed since');
        writeFileSync(join(root, 'tsconfig.json'), '{}\n');
        renameSync(join(root, 'tools/a.ts'), join(root, 'tools/renamed.ts'));
        assert.throws(() => compareGiven(committed, kept, root), /another tree/, 'a module moved since, its text the same');
        renameSync(join(root, 'tools/renamed.ts'), join(root, 'tools/a.ts'));
        const prefix = RULE_TABLES.flatMap(([, rules]) => rules.map(([p]) => p)).find((p) => p.endsWith('/') && !p.startsWith('tools/'))!;
        mkdirSync(join(root, prefix), { recursive: true });
        assert.throws(() => compareGiven(committed, kept, root), /another tree/, `a directory a rule prefix names made since, ${prefix}`);
        rmSync(join(root, prefix.split('/')[0]!), { recursive: true });
        assert.deepEqual(compareGiven(committed, kept, root), [], 'the control: the same tree again');
        rmSync(join(kept, TREE_DIGEST));
        assert.throws(() => compareGiven(committed, kept, root), /names no tree it was made of/);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('the CI hands gate 5+6 the generation gate 4 kept, one directory of its own, removed after them', () => {
    const ci = readFileSync(join(REPO, 'tools/ci'), 'utf8');
    assert.match(ci, /^ {2}fresh=\$\(mktemp -d\)\n {2}run "gate 4 {2}index matches the tree" +"\$DIR\/tools\/codemap" drift --keep "\$fresh"\n {2}run "gate 5\+6 {2}index queries and invariants" +"\$DIR\/tools\/codemap" verify --fresh "\$fresh"\n {2}rm -rf "\$fresh"$/m);
});
