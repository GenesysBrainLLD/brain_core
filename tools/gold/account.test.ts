// The summary's reading of the real model's job's account: green when the job ran every set of the list whole, every
// outcome as pinned, on a change that requires it, or on a change that requires nothing; red, saying why, when there is
// no account, when it is another run's, when its closure leaves out a module of the masker, when the job read the
// change wrong, did not run the sets, left one out, ran a part of one, saw an outcome change or exited otherwise. Whether
// the sets are required is read again on the change the summary reads: the job's word is never enough. A set the tree leaves out as a
// private dataset is said, not required; a tree that holds some private datasets and not others is red. And the job's own verb that
// adds the sets' run to its account, as the workflow calls it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import type { Made } from '../tests/made.ts';
import { ACCOUNT_FILE, goldVerdict, type Account } from './account.ts';
import { scopeOf } from './scope.ts';
import { goldSet } from './sets.ts';

const REPO = join(import.meta.dirname, '../..');

function git(dir: string, ...args: string[]): string {
    const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com',
        GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com', GIT_AUTHOR_DATE: '2026-10-27T00:00:00Z', GIT_COMMITTER_DATE: '2026-10-27T00:00:00Z' };
    const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', env });
    assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
    return r.stdout.trim();
}

function write(dir: string, file: string, text: string): void {
    mkdirSync(join(dir, dirname(file)), { recursive: true });
    writeFileSync(join(dir, file), text);
}

/**
 * A repository with two modules of the masker and the sets of the list -- the gold set of three cases, the detection
 * set's dev part of two and its held-out part of one --, a first commit on main and two on a branch -- one that touches
 * the masker, one that touches docs alone --, a branch of docs alone, and the events that push each.
 */
function sandbox() {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'gold-account-')));
    const dir = join(root, 'repo');
    mkdirSync(dir);
    git(dir, 'init', '-q', '-b', 'main');
    write(dir, 'services/masker/src/a.ts', 'export const a = 1;\n');
    write(dir, 'services/masker/src/b.ts', 'export const b = 1;\n');
    write(dir, goldSet('gold').cases, JSON.stringify([{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }]));
    write(dir, goldSet('detection-dev').cases, JSON.stringify([{ id: 'd1' }, { id: 'd2' }]));
    write(dir, goldSet('detection-held-out').cases, JSON.stringify([{ id: 'h1' }]));
    write(dir, 'docs/d.md', 'd\n');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'A');
    const a = git(dir, 'rev-parse', 'HEAD');
    git(dir, 'update-ref', 'refs/remotes/origin/main', a);
    git(dir, 'checkout', '-q', '-b', 'quiet');
    write(dir, 'docs/e.md', 'e\n');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'docs alone');
    const quiet = git(dir, 'rev-parse', 'HEAD');
    git(dir, 'checkout', '-q', '-b', 'b', a);
    write(dir, 'services/masker/src/a.ts', 'export const a = 2;\n');
    git(dir, 'commit', '-q', '-am', 'masker');
    const masker = git(dir, 'rev-parse', 'HEAD');
    write(dir, 'docs/d.md', 'd2\n');
    git(dir, 'commit', '-q', '-am', 'docs');
    const docs = git(dir, 'rev-parse', 'HEAD');
    let events = 0;
    const event = (name: string, payload: unknown): NodeJS.ProcessEnv => {
        const path = join(root, `event-${(events += 1)}.json`);
        writeFileSync(path, JSON.stringify(payload));
        return { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: name, GITHUB_EVENT_PATH: path, GITHUB_RUN_ID: '7', GITHUB_RUN_ATTEMPT: '1' };
    };
    const accounts = join(root, 'accounts');
    mkdirSync(accounts);
    return {
        root, dir, accounts,
        // The masker's change pushed, then the docs' change pushed on top of it: each read from the branch's merge base
        // with main, both require the gold set; the branch of docs alone does not.
        maskerPush: event('push', { ref: 'refs/heads/b', before: a, after: masker }),
        docsPush: event('push', { ref: 'refs/heads/b', before: masker, after: docs }),
        quietPush: event('push', { ref: 'refs/heads/quiet', before: a, after: quiet }),
        unreadable: event('workflow_dispatch', {}),
        main: a, docs,
        done: () => rmSync(root, { recursive: true, force: true }),
    };
}

/** The account the job writes on `env`'s change, the sets' run added as `ran` says. */
function jobAccount(dir: string, env: NodeJS.ProcessEnv, made: Made, closure: string[], ran: Partial<Pick<Account, 'ran' | 'report' | 'exit'>>): Account {
    return { schema: 'gold-account/2', made, scope: scopeOf(dir, env, new Set(closure)), closure, ran: false, report: null, exit: null, ...ran };
}

const CLOSURE = ['services/masker/src/a.ts', 'services/masker/src/b.ts'];
const SETS_WHOLE = [
    { set: 'gold', cases: 3, unchanged: 3, changed: [], durationMs: 1 },
    { set: 'detection-dev', cases: 2, unchanged: 2, changed: [], durationMs: 1 },
    { set: 'detection-held-out', cases: 1, unchanged: 1, changed: [], durationMs: 1 },
];
const RAN_WHOLE = { ran: true, report: { sets: SETS_WHOLE, identity: {} }, exit: 0 };
/** The sets' run with one set's run changed as `change` says, or left out where it gives null. */
const ranWith = (name: string, change: Record<string, unknown> | null, exit = 0) => ({
    ran: true, exit,
    report: { identity: {}, sets: SETS_WHOLE.flatMap((r) => (r.set !== name ? [r] : change === null ? [] : [{ ...r, ...change }])) },
});

test('the summary reads the job\'s account: green on every set whole and as pinned, or on a change that requires nothing; red, saying why, on every other account', () => {
    const s = sandbox();
    try {
        const made = (env: NodeJS.ProcessEnv): Made => ({ commit: git(s.dir, 'rev-parse', 'HEAD'), run: env.GITHUB_RUN_ID!, attempt: env.GITHUB_RUN_ATTEMPT! });
        const read = (env: NodeJS.ProcessEnv, account: Account | string | null) => {
            rmSync(join(s.accounts, ACCOUNT_FILE), { force: true });
            if (account !== null) writeFileSync(join(s.accounts, ACCOUNT_FILE), typeof account === 'string' ? account : JSON.stringify(account));
            return goldVerdict(s.dir, s.accounts, env, made(env));
        };
        const env = s.maskerPush;
        git(s.dir, 'checkout', '-q', 'HEAD~1');
        const m = made(env);

        const whole = read(env, jobAccount(s.dir, env, m, CLOSURE, RAN_WHOLE));
        assert.deepEqual(whole, { failures: [], said: 'the gold sets run through the real model, every outcome as pinned: gold 3, detection-dev 2, detection-held-out 1 cases' });

        const reds: Array<[string, Account | string | null, RegExp]> = [
            ['no account', null, /^the real model's job left no account: it ended before it wrote one, or never ran$/],
            ['no JSON', '{', /^the real model's job's account is not one: /],
            ['no closure', JSON.stringify({ ...jobAccount(s.dir, env, m, CLOSURE, RAN_WHOLE), closure: undefined }), /its schema, its scope or its closure missing$/],
            ['another run', jobAccount(s.dir, env, { ...m, run: '8' }, CLOSURE, RAN_WHOLE), /was made by commit .*, run 8, attempt 1, not by this summary's: refused, and read as none$/],
            ['another attempt', jobAccount(s.dir, env, { ...m, attempt: '2' }, CLOSURE, RAN_WHOLE), /attempt 2, not by this summary's/],
            ['a closure short of the masker', jobAccount(s.dir, env, m, ['services/masker/src/a.ts'], RAN_WHOLE), /leaves out 1 of the masker's own modules, services\/masker\/src\/b\.ts: refused$/],
            ['not run', jobAccount(s.dir, env, m, CLOSURE, {}), /^the gold sets were required \(1 file\(s\) of the change touch the masker, services\/masker\/src\/a\.ts\), and the real model's job did not run them$/],
            ['a part', jobAccount(s.dir, env, m, CLOSURE, ranWith('gold', { cases: 2 })), /^the real model's job ran 2 of the set gold's 3 cases$/],
            ['a part of the held-out part', jobAccount(s.dir, env, m, CLOSURE, ranWith('detection-held-out', { cases: 0 })), /^the real model's job ran 0 of the set detection-held-out's 1 cases$/],
            ['a set left out', jobAccount(s.dir, env, m, CLOSURE, ranWith('detection-held-out', null)), /^the real model's job did not run the set detection-held-out$/],
            ['a change', jobAccount(s.dir, env, m, CLOSURE, ranWith('gold', { changed: ['c2'] }, 1)), /^the real model changed 1 outcome\(s\) of the set gold: c2$/],
            ['a change of the dev part', jobAccount(s.dir, env, m, CLOSURE, ranWith('detection-dev', { changed: ['d1'] }, 1)), /^the real model changed 1 outcome\(s\) of the set detection-dev: d1$/],
            ['another exit', jobAccount(s.dir, env, m, CLOSURE, { ...RAN_WHOLE, exit: 2 }), /^the gold sets' run exited 2$/],
        ];
        for (const [what, account, why] of reds) {
            const { failures } = read(env, account);
            assert.ok(failures.length > 0 && why.test(failures[0]!), `${what}: ${JSON.stringify(failures)}`);
        }

        // The job read the change wrong: an account that says the change touches nothing, on one that touches the masker.
        const wrong = jobAccount(s.dir, s.quietPush, m, CLOSURE, {});
        assert.equal(wrong.scope.required, false);
        assert.match(read(env, wrong).failures[0]!, /^the real model's job read the change as touching nothing of the masker, and 1 file\(s\) of the change touch the masker/);

        // The docs pushed on top of the masker's change, read from the branch's merge base with main, its whole change, and
        // not from the commit the branch held before, which would leave the masker's change out: the gold set required, red
        // unless the job ran it whole.
        git(s.dir, 'checkout', '-q', 'b');
        const docs = s.docsPush;
        assert.match(read(docs, jobAccount(s.dir, docs, made(docs), CLOSURE, {})).failures[0]!,
            /^the gold sets were required \(1 file\(s\) of the change touch the masker, services\/masker\/src\/a\.ts\), and the real model's job did not run them$/);
        assert.deepEqual(read(docs, jobAccount(s.dir, docs, made(docs), CLOSURE, RAN_WHOLE)).failures, []);

        // Main took the branch between the job's checkout and the summary's: the change read here is empty, the job's
        // touched the masker -- required all the same, red unless the job ran the gold set whole.
        const before = jobAccount(s.dir, docs, made(docs), CLOSURE, {});
        const beforeWhole = jobAccount(s.dir, docs, made(docs), CLOSURE, RAN_WHOLE);
        git(s.dir, 'update-ref', 'refs/remotes/origin/main', s.docs);
        assert.match(read(docs, before).failures[0]!,
            /^the gold sets were required \(1 file\(s\) of the change the real model's job read touch the masker, services\/masker\/src\/a\.ts\), and the real model's job did not run them$/);
        assert.deepEqual(read(docs, beforeWhole).failures, []);
        git(s.dir, 'update-ref', 'refs/remotes/origin/main', s.main);

        // A change that requires nothing: green with the gold set not run, and the account still read.
        git(s.dir, 'checkout', '-q', 'quiet');
        const nothing = s.quietPush;
        const quiet = read(nothing, jobAccount(s.dir, nothing, made(nothing), CLOSURE, {}));
        assert.deepEqual(quiet, { failures: [], said: 'the gold sets not run, none of the 1 files changed touching the masker (a push to a branch, from its merge base with main)' });
        assert.match(read(nothing, null).failures[0]!, /left no account/, 'no account is red even then');

        // A change that cannot be read requires it.
        assert.match(read(s.unreadable, jobAccount(s.dir, s.unreadable, made(s.unreadable), CLOSURE, {})).failures[0]!, /^the gold sets were required \(no change could be read/);
        assert.deepEqual(read(s.unreadable, jobAccount(s.dir, s.unreadable, made(s.unreadable), CLOSURE, RAN_WHOLE)).failures, []);

        // The held-out part a private dataset of the tree's list (tools/privateDatasets.ts): held with the others, required as every set is;
        // left out with every one, as the public snapshot is, not run and said; left out beside another held, red, naming it.
        const required = () => read(s.unreadable, jobAccount(s.dir, s.unreadable, made(s.unreadable), CLOSURE, ranWith('detection-held-out', null)));
        write(s.dir, 'tools/privateDatasets.txt', `${goldSet('detection-held-out').cases}\ntools/elsewhere.json\n`);
        write(s.dir, 'tools/elsewhere.json', '[]');
        assert.match(required().failures[0]!, /^the real model's job did not run the set detection-held-out$/);
        rmSync(join(s.dir, goldSet('detection-held-out').cases));
        assert.match(required().failures[0]!, /^the gold sets were required \(no change could be read .*\), and the tree at .* holds 1 of the 2 private datasets tools\/privateDatasets\.txt lists, and not services\/masker\/src\/testing\/detection\/held-out\.json: /);
        rmSync(join(s.dir, 'tools/elsewhere.json'));
        assert.deepEqual(required(), { failures: [], said: 'the gold sets run through the real model, every outcome as pinned: gold 3, detection-dev 2 cases; '
            + 'detection-held-out not run, a private dataset this repository does not hold' });
        rmSync(join(s.dir, 'tools/privateDatasets.txt'));
        write(s.dir, goldSet('detection-held-out').cases, JSON.stringify([{ id: 'h1' }]));

        // A set with no cases on disk, on a change that requires the sets: the held-out part, then the gold set.
        rmSync(join(s.dir, goldSet('detection-held-out').cases));
        assert.match(read(s.unreadable, jobAccount(s.dir, s.unreadable, made(s.unreadable), CLOSURE, RAN_WHOLE)).failures[0]!,
            /and the set detection-held-out has no cases at services\/masker\/src\/testing\/detection\/held-out\.json$/);
        rmSync(join(s.dir, goldSet('gold').cases));
        assert.match(read(s.unreadable, jobAccount(s.dir, s.unreadable, made(s.unreadable), CLOSURE, RAN_WHOLE)).failures[0]!,
            /and the set gold has no cases at services\/masker\/src\/testing\/gold\/cases\.json$/);
    } finally {
        s.done();
    }
});

test('the job\'s verb adds the sets\' run to its account as the workflow calls it: each set\'s report summed up, its exit kept; no report, not run', () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'gold-ran-')));
    try {
        const start: Account = { schema: 'gold-account/2', made: { commit: null, run: null, attempt: null },
            scope: { event: 'push', how: 'h', base: null, head: null, files: [], required: true, reason: 'r', touched: [] }, closure: [], ran: false, report: null, exit: null };
        const accountPath = join(root, 'gold-account.json');
        const reportPath = join(root, 'gold-report.json');
        const ran = (code: string) => spawnSync(join(REPO, 'tools/node'), [join(REPO, 'tools/gold/account.ts'), 'ran', accountPath, reportPath, code], { encoding: 'utf8' });
        writeFileSync(accountPath, JSON.stringify(start));
        writeFileSync(reportPath, JSON.stringify({ schema: 'gold-report/3', sets: [
            { set: 'gold', identity: { runtime: 'x' }, cases: 4, unchanged: 3, changed: [{ id: 'c4', expected: {}, got: {} }], durationMs: 12 },
            { set: 'detection-dev', identity: { runtime: 'x' }, cases: 2, unchanged: 2, changed: [], durationMs: 5 },
        ] }));
        const one = ran('1');
        assert.equal(one.status, 0, one.stderr);
        assert.equal(one.stdout, 'gold set gold: 4 cases, 3 as pinned, 1 changed\ngold set detection-dev: 2 cases, 2 as pinned, 0 changed\n');
        const after = JSON.parse(readFileSync(accountPath, 'utf8')) as Account;
        assert.deepEqual([after.ran, after.report, after.exit], [true, { identity: { runtime: 'x' }, sets: [
            { set: 'gold', cases: 4, unchanged: 3, changed: ['c4'], durationMs: 12 },
            { set: 'detection-dev', cases: 2, unchanged: 2, changed: [], durationMs: 5 },
        ] }, 1]);
        rmSync(reportPath);
        writeFileSync(accountPath, JSON.stringify(start));
        const none = ran('2');
        assert.equal(none.stdout, 'gold sets: no report\n');
        assert.deepEqual((({ ran: r, report, exit }) => [r, report, exit])(JSON.parse(readFileSync(accountPath, 'utf8')) as Account), [false, null, 2]);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});
