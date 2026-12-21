// The real model's job's account, and the summary's reading of it (tools/tests/summary.ts). The job (.github/workflows/ci.yml, real-model)
// starts on every run, decides from the change whether the gold sets must run (scope.ts), says which in its log, writes that here with the
// masker's reachable closure it read, and, when it ran the sets through the real model (the list of sets.ts), each set's report: how many
// cases ran, which outcome changed. The summary is red unless the job ran every set whole, but one the tree leaves out as a private dataset
// (tools/privateDatasets.ts), every outcome as pinned, on a change that requires it by the summary's own reading of the change and the
// account's closure, never by the job's word: a job that skipped the sets, ran a part of one, left one out or read the change wrong is red,
// whatever its own result says; a change that requires nothing is green with no set run. What the summary cannot see is a closure the job
// computed short of a module outside the masker: gate 2's law holds that (tools/boundaries.test.ts).
// usage: account.ts scope <account.json>           -- whether the sets must run, written; `required=` to GITHUB_OUTPUT
//        account.ts ran <account.json> <report.json> <exit code>   -- the sets' run, added

import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { invokedAsScript } from '../script.ts';
import { leftOut } from '../privateDatasets.ts';
import { madeBy, type Made } from '../tests/made.ts';
import { changeOf, scopeOf, touchedBy, type Scope } from './scope.ts';
import { GOLD_SETS, type GoldSet } from './sets.ts';

/** The account's file, as the workflow names it in the artifact it uploads and the summary downloads. */
export const ACCOUNT_FILE = 'gold-account.json';

/** What one set's run reported (services/masker/src/testing/gold/run.ts), as the account keeps it. */
export type SetRun = {
    readonly set: string;
    readonly cases: number;
    readonly unchanged: number;
    readonly changed: readonly string[];
    readonly durationMs: number;
};

/** The sets' run: each set's, and the runtime's identity it was read with. */
export type GoldRun = { readonly sets: readonly SetRun[]; readonly identity: unknown };

export type Account = {
    readonly schema: 'gold-account/2';
    readonly made: Made;
    readonly scope: Scope;
    readonly closure: readonly string[];
    readonly ran: boolean;
    readonly report: GoldRun | null;
    readonly exit: number | null;
};

/** The number of a set's cases on disk in `repo`, or null when the set has no cases there. */
export function setCases(repo: string, set: GoldSet): number | null {
    const file = join(repo, set.cases);
    if (!existsSync(file)) return null;
    const cases = JSON.parse(readFileSync(file, 'utf8')) as unknown;
    if (!Array.isArray(cases)) throw new Error(`${set.cases} is no list of cases`);
    return cases.length;
}

/** The masker's own modules as git tracks them: a closure that leaves one out was computed wrong. */
function maskerModules(repo: string): string[] {
    const r = spawnSync('git', ['-C', repo, 'ls-files', '-z', '--', 'services/masker/'], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ls-files failed in ${repo}`);
    return r.stdout.split('\0').filter((f) => f.endsWith('.ts'));
}

/**
 * The real model's job's account in `dir`, as the summary made by `made` reads it in `repo`: its failures, and what the
 * gold set did, said for the summary's line.
 */
export function goldVerdict(repo: string, dir: string, env: NodeJS.ProcessEnv, made: Made): { failures: string[]; said: string } {
    const red = (failure: string) => ({ failures: [failure], said: '' });
    const file = join(dir, ACCOUNT_FILE);
    if (!existsSync(file)) return red('the real model\'s job left no account: it ended before it wrote one, or never ran');
    let account: Account;
    try {
        account = JSON.parse(readFileSync(file, 'utf8')) as Account;
    } catch (error) {
        return red(`the real model's job's account is not one: ${(error as Error).message}`);
    }
    if (account?.schema !== 'gold-account/2' || !Array.isArray(account.closure) || typeof account.scope !== 'object' || account.scope === null) {
        return red('the real model\'s job\'s account is not one: its schema, its scope or its closure missing');
    }
    const theirs = account.made ?? { commit: null, run: null, attempt: null };
    if (theirs.commit !== made.commit || theirs.run !== made.run || theirs.attempt !== made.attempt) {
        return red(`the real model's job's account was made by commit ${theirs.commit}, run ${theirs.run}, attempt ${theirs.attempt}, `
            + 'not by this summary\'s: refused, and read as none');
    }
    const closure = new Set(account.closure);
    const left = maskerModules(repo).filter((f) => !closure.has(f));
    if (left.length > 0) {
        return red(`the closure the real model's job read leaves out ${left.length} of the masker's own modules, ${left.slice(0, 3).join(', ')}: refused`);
    }
    // Whether the sets are required, read again here: the change this run reads, against the closure the job read -- and
    // the change the job read, when that touched the masker. Main may move between the two checkouts and take the branch,
    // and the change read here is then smaller: read alone, it would pass a job that skipped the gold set, or ran a part of
    // it, on a change that touched the masker. The job's change can only add to what is required, never take from it.
    const change = changeOf(repo, env);
    const touched = change.files === null ? null : touchedBy(change.files, closure);
    const read = Array.isArray(account.scope.files) ? touchedBy(account.scope.files.filter((f) => typeof f === 'string'), closure) : [];
    if (touched !== null && touched.length === 0 && read.length === 0) {
        return { failures: [], said: `the gold sets not run, none of the ${change.files!.length} files changed touching the masker (${change.how})` };
    }
    const why = touched === null ? `no change could be read (${change.how})`
        : touched.length > 0 ? `${touched.length} file(s) of the change touch the masker, ${touched.slice(0, 3).join(', ')}`
            : `${read.length} file(s) of the change the real model's job read touch the masker, ${read.slice(0, 3).join(', ')}`;
    if (!account.scope.required) return red(`the real model's job read the change as touching nothing of the masker, and ${why}: the gold sets were required`);
    // A set the tree leaves out as a private dataset, as the public snapshot does, is not required: said, never counted as run.
    let apart: readonly string[];
    try {
        apart = leftOut(repo);
    } catch (error) {
        return red(`the gold sets were required (${why}), and ${(error as Error).message}`);
    }
    const outside = GOLD_SETS.filter((set) => apart.includes(set.cases)).map((set) => set.name);
    const counts = GOLD_SETS.filter((set) => !apart.includes(set.cases)).map((set) => ({ set, cases: setCases(repo, set) }));
    const none = counts.find((c) => c.cases === null);
    if (none !== undefined) return red(`the gold sets were required (${why}), and the set ${none.set.name} has no cases at ${none.set.cases}`);
    if (!account.ran || account.report === null || !Array.isArray(account.report.sets)) {
        return red(`the gold sets were required (${why}), and the real model's job did not run them`);
    }
    const failures: string[] = [];
    for (const { set, cases } of counts) {
        const run = account.report.sets.find((r) => r.set === set.name);
        if (run === undefined) {
            failures.push(`the real model's job did not run the set ${set.name}`);
            continue;
        }
        if (run.cases !== cases) failures.push(`the real model's job ran ${run.cases} of the set ${set.name}'s ${cases} cases`);
        if (run.changed.length > 0) {
            failures.push(`the real model changed ${run.changed.length} outcome(s) of the set ${set.name}: ${run.changed.slice(0, 10).join(', ')}`);
        }
    }
    if (account.exit !== 0) failures.push(`the gold sets' run exited ${account.exit}`);
    return { failures, said: `the gold sets run through the real model, every outcome as pinned: ${counts.map((c) => `${c.set.name} ${c.cases}`).join(', ')} cases`
        + (outside.length > 0 ? `; ${outside.join(', ')} not run, a private dataset this repository does not hold` : '') };
}

// Run as a script, not when imported, compared as real paths (../script.ts).
if (invokedAsScript(import.meta.filename)) {
    const repo = join(import.meta.dirname, '../..');
    const [verb, accountPath, reportPath, code] = process.argv.slice(2);
    if (verb === 'scope' && accountPath !== undefined) {
        // The closure is the cruise's, which needs the repository's dependencies: the job installs them, the summary,
        // which imports this module for goldVerdict and the account's file alone, does not, so only this verb loads it.
        const { maskerClosure } = await import('../boundaries/maskerClosure.ts');
        const closure = [...(await maskerClosure(repo)).modules];
        const scope = scopeOf(repo, process.env, new Set(closure));
        const account: Account = { schema: 'gold-account/2', made: madeBy(repo, process.env), scope, closure, ran: false, report: null, exit: null };
        writeFileSync(accountPath, `${JSON.stringify(account, null, 1)}\n`);
        process.stdout.write(`gold set: ${scope.reason}\n${scope.touched.map((f) => `  ${f}\n`).join('')}`);
        if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `required=${scope.required}\n`);
    } else if (verb === 'ran' && accountPath !== undefined && reportPath !== undefined && code !== undefined) {
        const account = JSON.parse(readFileSync(accountPath, 'utf8')) as Account;
        type Report = { sets: { set: string; cases: number; unchanged: number; changed: { id: string }[]; identity: unknown; durationMs: number }[] };
        const report = existsSync(reportPath) ? JSON.parse(readFileSync(reportPath, 'utf8')) as Report : null;
        const run: GoldRun | null = report === null ? null : {
            sets: report.sets.map((r) => ({ set: r.set, cases: r.cases, unchanged: r.unchanged, changed: r.changed.map((c) => c.id), durationMs: r.durationMs })),
            identity: report.sets[0]?.identity ?? null,
        };
        writeFileSync(accountPath, `${JSON.stringify({ ...account, ran: run !== null, report: run, exit: Number(code) }, null, 1)}\n`);
        process.stdout.write(run === null ? 'gold sets: no report\n'
            : run.sets.map((r) => `gold set ${r.set}: ${r.cases} cases, ${r.unchanged} as pinned, ${r.changed.length} changed\n`).join(''));
    } else {
        process.stderr.write('usage: account.ts scope <account.json> | account.ts ran <account.json> <report.json> <exit code>\n');
        process.exitCode = 2;
    }
}
