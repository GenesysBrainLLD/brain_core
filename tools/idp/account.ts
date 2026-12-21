// The live identity provider's job's account, and the summary's reading of it (tools/tests/summary.ts). The job
// (.github/workflows/ci.yml, idp-live) starts on every run. It decides from the change whether the oracle must run
// (scope.ts), says which in its log, writes that here with the closure it read, and, when it ran the oracle, the oracle's
// report: how many of its results agreed, by name. The summary is red unless the job ran the whole table -- the realms read
// back, every scenario, the time scenarios among them, without which a double renewing a session past its hour stays
// green --, every result agreeing, on a change that requires it by the summary's own reading of the change and of a closure
// of its own, never by the job's word: a job that skipped the oracle, ran a part of the table or read the change wrong is
// red, whatever its own result says; a change that requires nothing is green with the oracle not run.
// usage: account.ts scope <account.json>                          -- the scope, written; `required=` to GITHUB_OUTPUT
//        account.ts ran <account.json> <report.json> <exit code>    -- the oracle's run, added

import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { changeOf } from '../gold/scope.ts';
import { invokedAsScript } from '../script.ts';
import { madeBy, type Made } from '../tests/made.ts';
import { oracleResultNames } from './scenarios.ts';
import { idpClosure, idpScopeOf, idpTouchedBy, type IdpScope } from './scope.ts';

/** The account's file, as the workflow names it in the artifact it uploads and the summary downloads. */
export const ACCOUNT_FILE = 'idp-account.json';

/** What the oracle reported (oracle.ts), as the account keeps it: no token, no secret, the results by name. */
export type IdpRun = {
    readonly agreeing: number;
    readonly total: number;
    readonly results: ReadonlyArray<{ readonly name: string; readonly agrees: boolean }>;
    readonly timeScenariosSeconds: number;
};

export type IdpAccount = {
    readonly schema: 'idp-account/1';
    readonly made: Made;
    readonly scope: IdpScope;
    readonly closure: readonly string[];
    readonly ran: boolean;
    readonly report: IdpRun | null;
    readonly exit: number | null;
};

/**
 * The live identity provider's job's account in `dir`, as the summary made by `made` reads it in `repo`: its failures,
 * and what the oracle did, said for the summary's line.
 */
export function idpVerdict(repo: string, dir: string, env: NodeJS.ProcessEnv, made: Made): { failures: string[]; said: string } {
    const red = (failure: string) => ({ failures: [failure], said: '' });
    const file = join(dir, ACCOUNT_FILE);
    if (!existsSync(file)) return red('the live identity provider\'s job left no account: it ended before it wrote one, or never ran');
    let account: IdpAccount;
    try {
        account = JSON.parse(readFileSync(file, 'utf8')) as IdpAccount;
    } catch (error) {
        return red(`the live identity provider's job's account is not one: ${(error as Error).message}`);
    }
    if (account?.schema !== 'idp-account/1' || typeof account.scope !== 'object' || account.scope === null) {
        return red('the live identity provider\'s job\'s account is not one: its schema or its scope missing');
    }
    const theirs = account.made ?? { commit: null, run: null, attempt: null };
    if (theirs.commit !== made.commit || theirs.run !== made.run || theirs.attempt !== made.attempt) {
        return red(`the live identity provider's job's account was made by commit ${theirs.commit}, run ${theirs.run}, attempt ${theirs.attempt}, `
            + 'not by this summary\'s: refused, and read as none');
    }
    // Whether the oracle is required, read again here: the change this run reads, against the closure this summary reads --
    // and the change the job read, which may hold more if main moved between the two checkouts. The job's can only add to
    // what is required.
    const closure = new Set(idpClosure(repo).modules);
    const change = changeOf(repo, env);
    const touched = change.files === null ? null : idpTouchedBy(change.files, closure);
    const read = Array.isArray(account.scope.files) ? idpTouchedBy(account.scope.files.filter((f) => typeof f === 'string'), closure) : [];
    if (touched !== null && touched.length === 0 && read.length === 0) {
        return { failures: [], said: `the live identity provider not run, none of the ${change.files!.length} files changed reaching its oracle (${change.how})` };
    }
    const why = touched === null ? `no change could be read (${change.how})`
        : touched.length > 0 ? `${touched.length} file(s) of the change reach its oracle, ${touched.slice(0, 3).join(', ')}`
            : `${read.length} file(s) of the change the job read reach its oracle, ${read.slice(0, 3).join(', ')}`;
    if (!account.scope.required) return red(`the live identity provider's job read the change as reaching nothing of its oracle, and ${why}: the oracle was required`);
    if (!account.ran || account.report === null) return red(`the live identity provider's oracle was required (${why}), and the job did not run it`);
    const failures: string[] = [];
    const results = new Map((account.report.results ?? []).map((r) => [r.name, r.agrees]));
    const expected = oracleResultNames();
    const missing = expected.filter((name) => !results.has(name));
    if (missing.length > 0) failures.push(`the live identity provider's oracle left out ${missing.length} of the table's ${expected.length} results: ${missing.slice(0, 3).join('; ')}`);
    const differing = [...results].filter(([, agrees]) => !agrees).map(([name]) => name);
    if (differing.length > 0) failures.push(`the live identity provider differs from the table on ${differing.length} result(s): ${differing.slice(0, 3).join('; ')}`);
    if (account.exit !== 0) failures.push(`the live identity provider's oracle exited ${account.exit}`);
    return { failures, said: `the live identity provider run, ${expected.length} results of the table agreeing, the time scenarios in ${account.report.timeScenariosSeconds} s` };
}

// Run as a script, not when imported, compared as real paths (../script.ts).
if (invokedAsScript(import.meta.filename)) {
    const repo = join(import.meta.dirname, '../..');
    const [verb, accountPath, reportPath, code] = process.argv.slice(2);
    if (verb === 'scope' && accountPath !== undefined) {
        const closure = idpClosure(repo).modules;
        const scope = idpScopeOf(repo, process.env, new Set(closure));
        const account: IdpAccount = { schema: 'idp-account/1', made: madeBy(repo, process.env), scope, closure, ran: false, report: null, exit: null };
        writeFileSync(accountPath, `${JSON.stringify(account, null, 1)}\n`);
        process.stdout.write(`live identity provider: ${scope.reason}\n${scope.touched.map((f) => `  ${f}\n`).join('')}`);
        if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `required=${scope.required}\n`);
    } else if (verb === 'ran' && accountPath !== undefined && reportPath !== undefined && code !== undefined) {
        const account = JSON.parse(readFileSync(accountPath, 'utf8')) as IdpAccount;
        type Report = { agreeing: number; total: number; scenarios: Array<{ name: string; agrees: boolean }>; timeScenariosSeconds: number };
        const report = existsSync(reportPath) ? JSON.parse(readFileSync(reportPath, 'utf8')) as Report : null;
        const run: IdpRun | null = report === null ? null : {
            agreeing: report.agreeing, total: report.total, results: report.scenarios.map((r) => ({ name: r.name, agrees: r.agrees })),
            timeScenariosSeconds: report.timeScenariosSeconds,
        };
        writeFileSync(accountPath, `${JSON.stringify({ ...account, ran: run !== null, report: run, exit: Number(code) }, null, 1)}\n`);
        process.stdout.write(run === null ? 'live identity provider: no report\n' : `live identity provider: ${run.agreeing} of ${run.total} results agree\n`);
    } else {
        process.stderr.write('usage: account.ts scope <account.json> | account.ts ran <account.json> <report.json> <exit code>\n');
        process.exitCode = 2;
    }
}
