// When the gold set must run: the change each event names, read on a repository built here commit by commit, and the
// files of it that the rule names -- the masker's closure, the masker's every file, the files that run the job.
//
// Each push's change is made on purpose: a push to a branch, a branch's first push, a push that rewrote its branch, a
// push to main while the branch's main moved on, and what cannot be read -- another event, a pull request's among them,
// a payload that is not one, a commit the checkout does not hold --, which runs the gold set. Each decision with its
// control: the same change against a closure that holds its file and one that does not. And a push on top of one that
// touched the masker, itself touching nothing of it, decided on the branch's whole change, with its control.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { ALWAYS, changeOf, scopeOf, touchedBy } from './scope.ts';

const ZERO = '0'.repeat(40);

/**
 * A repository of its own beside its events' payloads, its git isolated from the user's and the machine's configuration.
 * A commit or a merge takes its date, which decides which of two merge bases git prints first.
 */
function sandbox(): {
    dir: string; git: (...args: string[]) => string; commit: (files: Record<string, string>, message: string, date?: string) => string;
    merge: (sha: string, message: string, date: string) => string; done: () => void;
} {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'gold-scope-')));
    const dir = join(root, 'repo');
    mkdirSync(dir);
    const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com',
        GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com', GIT_AUTHOR_DATE: '2026-10-27T00:00:00Z', GIT_COMMITTER_DATE: '2026-10-27T00:00:00Z' };
    const gitAt = (date: string, args: string[]): string => {
        const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: { ...env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } });
        assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
        return r.stdout.trim();
    };
    const git = (...args: string[]): string => gitAt(env.GIT_COMMITTER_DATE, args);
    git('init', '-q', '-b', 'main');
    const commit = (files: Record<string, string>, message: string, date = env.GIT_COMMITTER_DATE): string => {
        for (const [file, text] of Object.entries(files)) {
            mkdirSync(join(dir, dirname(file)), { recursive: true });
            writeFileSync(join(dir, file), text);
        }
        git('add', '-A');
        gitAt(date, ['commit', '-q', '-m', message]);
        return git('rev-parse', 'HEAD');
    };
    const merge = (sha: string, message: string, date: string): string => {
        gitAt(date, ['merge', '-q', '--no-ff', '-m', message, sha]);
        return git('rev-parse', 'HEAD');
    };
    return { dir, git, commit, merge, done: () => rmSync(root, { recursive: true, force: true }) };
}

let events = 0;
/** The workflow's environment for an event and its payload, the payload written beside the repository, as GitHub writes it outside the checkout. */
function eventEnv(dir: string, name: string, payload: unknown): NodeJS.ProcessEnv {
    const path = join(dir, '..', `event-${(events += 1)}.json`);
    writeFileSync(path, JSON.stringify(payload));
    return { GITHUB_EVENT_NAME: name, GITHUB_EVENT_PATH: path };
}

test('a file of the closure, any file under services/masker/ or packages/gbtag/, and the files that run the job require the gold set; nothing else does', () => {
    const closure = new Set(['services/masker/src/mask.ts', 'packages/relay/src/x.ts']);
    assert.deepEqual(touchedBy(['packages/relay/src/x.ts'], closure), ['packages/relay/src/x.ts'], 'a module outside the masker that it reaches');
    assert.deepEqual(touchedBy(['packages/relay/src/y.ts'], closure), [], 'a module outside the masker that it does not reach');
    for (const file of ['services/masker/ner-runtime/uv.lock', 'services/masker/ner-runtime/model.json', 'services/masker/src/testing/gold/cases.json',
        'packages/gbtag/src/unicodeUnassigned.txt', '.github/workflows/ci.yml', 'tools/gold/real-model.sh', 'tools/node', 'tools/tests/confinement.py']) {
        assert.deepEqual(touchedBy([file], new Set()), [file], file);
    }
    for (const file of ['docs/guide/start-here.md', 'services/core/src/x.ts', 'tools/nodes', 'tools/gold', 'services/maskerx/a.ts', 'packages/gbtagish/a.txt', '.github/workflows/other.yml',
        'tools/tests/confinement.ts', 'tools/tests/confinement.pyc']) {
        assert.deepEqual(touchedBy([file], new Set()), [], file);
    }
    assert.ok(ALWAYS.includes('services/masker/'));
});

test('each push\'s change: a push to a branch -- its first, one on top, one that rewrote it -- from its merge base with main, a push to main from main before', () => {
    const s = sandbox();
    try {
        const a = s.commit({ 'services/masker/src/mask.ts': 'a', 'packages/relay/src/x.ts': 'x', 'docs/d.md': 'd' }, 'A');
        s.git('update-ref', 'refs/remotes/origin/main', a);
        s.git('checkout', '-q', '-b', 'b');
        const b1 = s.commit({ 'docs/d.md': 'd1' }, 'B1');
        const b2 = s.commit({ 'packages/relay/src/x.ts': 'x2' }, 'B2');
        const b3 = s.commit({ 'services/masker/ner-runtime/uv.lock': 'lock' }, 'B3');
        const closure = new Set(['services/masker/src/mask.ts', 'packages/relay/src/x.ts']);
        const push = (before: string, after: string, extra: object = {}) => eventEnv(s.dir, 'push', { ref: 'refs/heads/b', before, after, ...extra });

        const HOW = 'a push to a branch, from its merge base with main';
        const docs = scopeOf(s.dir, push(a, b1), closure);
        assert.deepEqual([docs.required, docs.base, docs.files, docs.how], [false, a, ['docs/d.md'], HOW]);
        const reached = scopeOf(s.dir, push(b1, b2), closure);
        assert.deepEqual([reached.required, reached.base, reached.files, reached.touched], [true, a, ['docs/d.md', 'packages/relay/src/x.ts'], ['packages/relay/src/x.ts']]);
        assert.equal(scopeOf(s.dir, push(b1, b2), new Set()).required, false, 'the control: the same change, its file outside the closure');
        assert.deepEqual(scopeOf(s.dir, push(b2, b3), new Set()).touched, ['services/masker/ner-runtime/uv.lock']);

        for (const first of [push(ZERO, b1), push(a, b1, { created: true })]) {
            const scope = scopeOf(s.dir, first, closure);
            assert.deepEqual([scope.base, scope.files, scope.required, scope.how], [a, ['docs/d.md'], false, HOW], 'a branch\'s first push');
        }
        assert.equal(scopeOf(s.dir, push(ZERO, b3), new Set()).required, true, 'a first push carries every commit since main');

        // A push that rewrote its branch: the commit before is no ancestor of the one after, or not in the checkout.
        s.git('checkout', '-q', '-b', 'c', a);
        const c = s.commit({ 'services/masker/src/mask.ts': 'c' }, 'C');
        for (const before of [c, 'f'.repeat(40)]) {
            const scope = scopeOf(s.dir, push(before, b1), closure);
            assert.deepEqual([scope.base, scope.files, scope.how], [a, ['docs/d.md'], HOW], 'a push that rewrote its branch');
        }

        // main moves on; a push to main reads from main before.
        s.git('checkout', '-q', 'main');
        const m = s.commit({ 'services/masker/src/z.ts': 'z' }, 'M');
        const onMain = scopeOf(s.dir, eventEnv(s.dir, 'push', { ref: 'refs/heads/main', before: a, after: m }), new Set());
        assert.deepEqual([onMain.required, onMain.files, onMain.how], [true, ['services/masker/src/z.ts'], 'a push to main, from the commit main held before']);

        // A rename is both its paths: on main, read from main before.
        renameSync(join(s.dir, 'packages/relay/src/x.ts'), join(s.dir, 'packages/relay/src/y.ts'));
        const r = s.commit({}, 'R');
        const renamed = eventEnv(s.dir, 'push', { ref: 'refs/heads/main', before: m, after: r });
        assert.deepEqual(changeOf(s.dir, renamed).files, ['packages/relay/src/x.ts', 'packages/relay/src/y.ts']);
        assert.equal(scopeOf(s.dir, renamed, closure).required, true);
    } finally {
        s.done();
    }
});

test('@lesson a push on top of one that touched the masker, itself touching nothing of it, runs the gold set on the branch\'s whole change; a branch that touches nothing of it, not', () => {
    // A push to a branch reads from its merge base with main, never from the commit the branch held before: the docs pushed on top
    // of the masker's change, after a push that may have left it red, still run the gold set.
    const s = sandbox();
    try {
        const a = s.commit({ 'services/masker/src/mask.ts': 'a', 'docs/d.md': 'd' }, 'A');
        s.git('update-ref', 'refs/remotes/origin/main', a);
        s.git('checkout', '-q', '-b', 'b');
        const masker = s.commit({ 'services/masker/src/mask.ts': 'a2' }, 'the masker');
        const docs = s.commit({ 'docs/d.md': 'd2' }, 'docs on top');
        const push = scopeOf(s.dir, eventEnv(s.dir, 'push', { ref: 'refs/heads/b', before: masker, after: docs }), new Set());
        assert.deepEqual([push.required, push.base, push.files, push.touched], [true, a, ['docs/d.md', 'services/masker/src/mask.ts'], ['services/masker/src/mask.ts']]);
        // The control, the permission: a branch whose whole change touches nothing of the masker.
        s.git('checkout', '-q', '-b', 'quiet', a);
        const one = s.commit({ 'docs/d.md': 'd3' }, 'docs');
        const two = s.commit({ 'docs/e.md': 'e' }, 'more docs');
        const quiet = scopeOf(s.dir, eventEnv(s.dir, 'push', { ref: 'refs/heads/quiet', before: one, after: two }), new Set());
        assert.deepEqual([quiet.required, quiet.base, quiet.files], [false, a, ['docs/d.md', 'docs/e.md']]);
        assert.match(quiet.reason, /^none of the 2 files changed touches the masker \(a push to a branch, from its merge base with main\): the gold set does not run$/);
    } finally {
        s.done();
    }
});

test('@lesson main named whole: a branch or a tag named origin/main is never read for it', () => {
    // "origin/main" alone is a tag of that name, then a branch of that name, before main's remote-tracking ref: a branch
    // so named read its change from itself, no file at all, and a tag on the masker's commit hid it from a push on top.
    const s = sandbox();
    try {
        const a = s.commit({ 'services/masker/src/mask.ts': 'a', 'docs/d.md': 'd' }, 'A');
        s.git('update-ref', 'refs/remotes/origin/main', a);
        s.git('checkout', '-q', '-b', 'origin/main');
        const x1 = s.commit({ 'docs/x1.md': 'x' }, 'X1');
        const x2 = s.commit({ 'services/masker/src/mask.ts': 'x2' }, 'X2');
        const named = scopeOf(s.dir, eventEnv(s.dir, 'push', { ref: 'refs/heads/origin/main', before: x1, after: x2 }), new Set());
        assert.deepEqual([named.required, named.base, named.files], [true, a, ['docs/x1.md', 'services/masker/src/mask.ts']]);
        s.git('tag', 'origin/main', x2);
        s.git('checkout', '-q', '-b', 'b', x2);
        const d = s.commit({ 'docs/d.md': 'd2' }, 'docs on top');
        const tagged = scopeOf(s.dir, eventEnv(s.dir, 'push', { ref: 'refs/heads/b', before: x2, after: d }), new Set());
        assert.deepEqual([tagged.required, tagged.base, tagged.files], [true, a, ['docs/d.md', 'docs/x1.md', 'services/masker/src/mask.ts']]);
    } finally {
        s.done();
    }
});

test('@lesson a criss-cross history: the change is the files from every merge base, whichever git prints first', () => {
    // The branch merged main, main merged an earlier commit of the branch, and the branch then undid a masker change
    // that came from main: two merge bases, and the diff from the one git printed first held no file of the masker.
    for (const branchFirst of [true, false]) {
        const s = sandbox();
        try {
            s.commit({ 'services/masker/src/mask.ts': 'a', 'docs/d.md': 'd' }, 'M0', '2026-10-27T00:00:00Z');
            s.git('checkout', '-q', '-b', 'b');
            const b1 = s.commit({ 'docs/b.md': 'b' }, 'B1', branchFirst ? '2026-10-27T02:00:00Z' : '2026-10-27T01:00:00Z');
            s.git('checkout', '-q', 'main');
            const m1 = s.commit({ 'services/masker/src/mask.ts': 'Y' }, 'M1', branchFirst ? '2026-10-27T01:00:00Z' : '2026-10-27T02:00:00Z');
            s.git('checkout', '-q', 'b');
            const b2 = s.merge(m1, 'B2: main into b', '2026-10-27T03:00:00Z');
            s.git('checkout', '-q', 'main');
            const m2 = s.merge(b1, 'M2: b into main', '2026-10-27T04:00:00Z');
            s.git('update-ref', 'refs/remotes/origin/main', m2);
            s.git('checkout', '-q', 'b');
            const b3 = s.commit({ 'services/masker/src/mask.ts': 'a' }, 'B3', '2026-10-27T05:00:00Z');
            assert.equal(s.git('merge-base', '--all', m2, b3).split('\n').length, 2, 'two merge bases');
            const push = scopeOf(s.dir, eventEnv(s.dir, 'push', { ref: 'refs/heads/b', before: b2, after: b3 }), new Set());
            assert.equal(push.required, true, `${branchFirst} ${push.how}`);
            assert.ok(push.touched.includes('services/masker/src/mask.ts'), `${branchFirst} ${JSON.stringify(push.files)}`);
        } finally {
            s.done();
        }
    }
});

test('what cannot be read runs the gold set: another event, a pull request\'s among them, a payload that is not one, a commit the checkout does not hold, a push to main that is no fast-forward', () => {
    const s = sandbox();
    try {
        const a = s.commit({ 'docs/d.md': 'd' }, 'A');
        const b = s.commit({ 'docs/d.md': 'd2' }, 'B');
        const absent = 'e'.repeat(40);
        const cases: Array<[NodeJS.ProcessEnv, string]> = [
            [eventEnv(s.dir, 'workflow_dispatch', {}), 'the event "workflow_dispatch", which names no change this reads'],
            [{ GITHUB_EVENT_NAME: 'push', GITHUB_EVENT_PATH: join(s.dir, 'absent.json') }, 'the event\'s payload could not be read'],
            [{ GITHUB_EVENT_NAME: 'push' }, 'the event\'s payload could not be read'],
            [eventEnv(s.dir, 'push', { ref: 'refs/heads/b', before: a, after: absent }), 'the commit pushed is not in the checkout'],
            [eventEnv(s.dir, 'pull_request', { pull_request: { base: { sha: a }, head: { sha: b } } }), 'the event "pull_request", which names no change this reads'],
            [eventEnv(s.dir, 'push', { ref: 'refs/heads/main', before: b, after: a }), 'a push to main whose commit before is not its ancestor here'],
            [eventEnv(s.dir, 'push', { ref: 'refs/heads/b', before: ZERO, after: b }), 'a push to a branch, from its merge base with main: no merge base in the checkout'],
            [eventEnv(s.dir, 'push', { ref: 'refs/heads/b', before: a, after: b }), 'a push to a branch, from its merge base with main: no merge base in the checkout'],
        ];
        for (const [env, how] of cases) {
            const scope = scopeOf(s.dir, env, new Set());
            assert.deepEqual([scope.required, scope.files, scope.how], [true, null, how], how);
            assert.match(scope.reason, /^no change could be read \(.*\): the gold set runs$/);
        }
        // The control: a change it can read, touching nothing, does not run it -- once main is in the checkout.
        s.git('update-ref', 'refs/remotes/origin/main', a);
        assert.equal(scopeOf(s.dir, eventEnv(s.dir, 'push', { ref: 'refs/heads/b', before: a, after: b }), new Set()).required, false);
    } finally {
        s.done();
    }
});
