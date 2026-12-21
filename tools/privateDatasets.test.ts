// The private datasets (privateDatasets.ts): a tree holds all of them or none. On trees of its own: no list, none declared; none held,
// every one left out; some held, refused, naming those left out; all held, none; a path whose stat is denied, held. And this repository:
// it holds all of them or none, saying which, its list each path once, sorted, from the root and inside it. A lesson that reads a commit
// the tree does not hold is skipped where the tree leaves the private datasets out, and runs where it holds them.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { historyLeftOut, leftOut, PRIVATE_LIST, privatePaths } from './privateDatasets.ts';

// @lesson -- red with a tree that holds some private datasets and not others read as either side (a case lost unseen, or a lesson of
// the snapshot red), with a path whose stat is denied read as absent (a closed tree refused), or with a tree with no list refused.
test('a tree holds every private dataset or none: no list, none; none held, every one left out; some, refused; all, none left out; a denied stat, held', () => {
    const dir = mkdtempSync(join(tmpdir(), 'private-datasets-'));
    const closed = join(dir, 'sets/closed');
    try {
        assert.deepEqual([privatePaths(dir), leftOut(dir)], [[], []], 'no list: none declared');
        mkdirSync(join(dir, 'tools'));
        mkdirSync(closed, { recursive: true });
        writeFileSync(join(dir, PRIVATE_LIST), 'sets/a.json\nsets/closed/b.json\n');
        assert.deepEqual(privatePaths(dir), ['sets/a.json', 'sets/closed/b.json']);
        assert.deepEqual(leftOut(dir), ['sets/a.json', 'sets/closed/b.json'], 'none held: every one left out');
        writeFileSync(join(dir, 'sets/a.json'), '[]\n');
        assert.throws(() => leftOut(dir), /holds 1 of the 2 private datasets tools\/privateDatasets\.txt lists, and not sets\/closed\/b\.json: a tree holds all of them/);
        writeFileSync(join(closed, 'b.json'), '[]\n');
        assert.deepEqual(leftOut(dir), [], 'all held: none left out');
        // Its folder closed, the stat of b.json is denied to this user: held, never read as absent.
        chmodSync(closed, 0o000);
        assert.deepEqual(leftOut(dir), [], 'a denied stat: held');
        rmSync(join(dir, 'sets/a.json'));
        assert.throws(() => leftOut(dir), /holds 1 of the 2 private datasets tools\/privateDatasets\.txt lists, and not sets\/a\.json: /);
    } finally {
        if (existsSync(closed)) chmodSync(closed, 0o755);
        rmSync(dir, { recursive: true, force: true });
    }
});

test('this repository holds every private dataset or none, and its list names each once, sorted, a path from the root inside it', (t) => {
    const paths = privatePaths();
    assert.ok(paths.length > 0, 'a list');
    assert.deepEqual(paths, [...new Set(paths)].sort(), 'each once, sorted');
    for (const path of paths) assert.ok(/^[^/\s][^\s]*$/.test(path) && !path.split('/').some((part) => part === '..' || part === '.' || part === ''), path);
    const out = leftOut();
    t.diagnostic(out.length === 0 ? `this tree holds the ${paths.length} private datasets` : `this tree leaves out the ${paths.length} private datasets`);
});

// @lesson -- red with a lesson that reads the private repository's history skipped where the tree holds the private datasets (a case lost
// unseen), or run where it leaves them out and the commit is not there (the public snapshot's lessons red).
test('a commit the tree does not hold skips its lesson where the tree leaves the private datasets out; where it holds them, it never does', () => {
    const dir = mkdtempSync(join(tmpdir(), 'private-history-'));
    const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com',
        GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' };
    const git = (...args: string[]) => {
        const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', env });
        assert.equal(r.status, 0, r.stderr);
        return r.stdout.trim();
    };
    try {
        git('init', '-q');
        mkdirSync(join(dir, 'tools'));
        writeFileSync(join(dir, PRIVATE_LIST), 'a.json\n');
        git('add', '-A');
        git('commit', '-q', '-m', 'one');
        const head = git('rev-parse', 'HEAD');
        const absent = '0123456789abcdef0123456789abcdef01234567';
        const skipped: string[] = [];
        const t = { skip: (why?: string) => { skipped.push(why ?? ''); } };
        assert.equal(historyLeftOut(t, [head], dir), false, 'a commit the tree holds');
        assert.equal(historyLeftOut(t, [head, absent], dir), true);
        assert.deepEqual(skipped, ['commit 01234567 is of the private repository\'s history, which the public snapshot does not hold: this lesson runs where it is']);
        writeFileSync(join(dir, 'a.json'), '[]\n');
        assert.equal(historyLeftOut(t, [absent], dir), false, 'the tree holds the private datasets: the lesson runs, a commit missing its own failure');
        assert.equal(skipped.length, 1);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
