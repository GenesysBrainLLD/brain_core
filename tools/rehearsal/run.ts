// The rehearsal's run (tools/rehearse): its settings read; its counter opened for it, which sends nothing on
// for anyone else; each step of the journey run in its order and timed, a reading of the counter held before it and taken after it; a step
// that throws, a counter that says to stop or cannot be read, or a signal ends the journey. Then, whatever came, what the run made is
// removed (ledger.ts), its processes and its counter ended, what is declared held against what it reached, and its report written. It
// exits 1 on any failed step or check, 2 on settings it cannot use. `--clean-up`: what a run that was killed left, removed by its ledger.

import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { redact, redactJson } from '../../packages/sdk/src/index.ts';
import { invokedAsScript } from '../script.ts';
import { check, type Check } from './checks.ts';
import { ran } from './children.ts';
import { REPO } from './contracts.ts';
import { Halt, RunCounter, controlAt, endHolds, spentBetween, type Control } from './counting.ts';
import { KINDS_NOT_PROVOKED, coverageOf } from './coverage.ts';
import type { Installed } from './doors.ts';
import { LEDGER_FILE, SettingsRefused, settingsOf, type RehearsalSettings } from './environment.ts';
import { installationOf } from './installed.ts';
import { JOURNEY } from './journey.ts';
import { Ledger, WORK_PREFIX, cleanUp, foldersGone, leftOf } from './ledger.ts';
import { Rehearsal, profileOf, type Step } from './rehearsal.ts';
import { outcomeOf, stepOutcome, writeReport, type RunReport, type StepRecord } from './report.ts';

const message = (e: unknown): string => redact(e instanceof Error ? e.message : String(e));

/** What a run is carried by, which a lesson gives its own: the installation, its waits ended by the halt it is given, the counter's control, and where its lines go. */
export type Carried = { readonly installed: (settings: RehearsalSettings, halt: Halt) => Promise<Installed>; readonly control: Control; readonly log: (line: string) => void };

/**
 * Each step in its order, its calls those between the reading taken after the step before it and the one taken after it, so that none
 * falls between two steps; its record added to `records` as it ends, its checks kept whatever came. Once the run is halted, or a step
 * threw, every step after it is recorded not run.
 */
export async function runSteps(steps: readonly Step[], r: Rehearsal, counter: RunCounter, log: (line: string) => void, records: StepRecord[]): Promise<void> {
    let stopped: string | null = null;
    for (const step of steps) {
        stopped ??= r.halt.why;
        if (stopped !== null) {
            records.push({ name: step.name, outcome: 'not run', ms: 0, calls: null, checks: [], error: `not run: ${stopped}` });
            continue;
        }
        const begun = performance.now();
        const before = counter.last;
        const checks: Check[] = [];
        let error: string | undefined;
        try {
            await counter.reading();
            // A failure that reading finds first halts the run before the step acts, not at its first call.
            r.halt.hold();
            await step.run(r, checks);
        } catch (e) {
            error = message(e);
        }
        // A reading that is none halts the run, which says why.
        const after = await counter.reading().catch(() => null);
        const calls = after === null ? null : spentBetween(before, after);
        if (r.halt.why !== null) error ??= r.halt.why;
        const outcome = stepOutcome(checks, error);
        const ms = Math.round(performance.now() - begun);
        records.push({ name: step.name, outcome, ms, calls, checks, ...(error === undefined ? {} : { error }) });
        log(`${outcome === 'passed' ? 'passed' : 'FAILED'}  ${step.name}  (${(ms / 1000).toFixed(1)} s, ${calls === null ? 'its calls unknown' : `${calls.model} model, ${calls.vectors} vectors`}; ${checks.filter((c) => c.ok).length} of ${checks.length} checks)${error === undefined ? '' : `: ${error}`}`);
        if (error !== undefined) stopped = `the step "${step.name}" stopped`;
    }
}

/** How long git is waited for, which reads a few small files of this machine's: past it the commit is unknown, and the run goes on. */
const GIT_MS = 10_000;

/** The commit a repository stands at, as git says it there: that of the clients the run drives, of the one it runs from. */
export const commitOf = (repository: string): Promise<string> => ran('git', 'git', ['-C', repository, 'rev-parse', 'HEAD'], { env: { PATH: process.env.PATH }, ms: GIT_MS })
    .then((out) => out.stdout.trim() || 'unknown', () => 'unknown');

/**
 * Stops from outside, until the returned function is called: the first SIGINT or SIGTERM calls `stop` with why, the run's calls and waits
 * ending at once, its clean-up and its report still made; a second one calls `exit`, its ledger left for a clean-up of its own.
 */
export function listenForStops(stop: (why: string) => void, exit: () => void): () => void {
    let signals = 0;
    const onSignal = (signal: NodeJS.Signals) => {
        signals += 1;
        if (signals > 1) exit();
        else stop(`the run was stopped by ${signal}`);
    };
    process.on('SIGINT', onSignal);
    process.on('SIGTERM', onSignal);
    return () => { process.removeListener('SIGINT', onSignal); process.removeListener('SIGTERM', onSignal); };
}

/** A folder of the run's own below the system's temporary one, in the ledger before it is made. */
function workIn(ledger: Ledger): string {
    const work = join(realpathSync(tmpdir()), `${WORK_PREFIX}${ledger.run}-${randomBytes(4).toString('hex')}`);
    ledger.put({ kind: 'folder', name: work });
    mkdirSync(work, { mode: 0o700 });
    return work;
}

/** The browser the CLI opens an address with: this checkout's (browser.ts), as a program of one argument. */
function browserIn(work: string): string {
    const browser = join(work, 'browser');
    writeFileSync(browser, `#!/bin/sh\nexec "${process.execPath}" "${join(REPO, 'tools/rehearsal/browser.ts')}" "$@"\n`, { mode: 0o700 });
    return browser;
}

/** What a clean-up that could not start, or go on, comes to: why, the folders gone all the same, and what stays. */
const cutShort = (ledger: Ledger) => (e: unknown): { readonly checks: readonly Check[]; readonly left: readonly string[] } => ({ checks: [check('the clean-up', { done: false }, message(e)), ...foldersGone(ledger)], left: leftOf(ledger) });

/** The rehearsal, run whole: its report, written, and returned; a line a step on the standard output. */
export async function rehearse(settings: RehearsalSettings, carried: Carried, steps: readonly Step[] = JOURNEY): Promise<RunReport> {
    const started = new Date().toISOString();
    const run = `${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;
    mkdirSync(settings.out, { mode: 0o700 });
    const ledger = Ledger.begun(join(settings.out, LEDGER_FILE), run);
    const halt = new Halt();
    const quiet = listenForStops((why) => halt.stop(why), () => {
        process.stderr.write(`stopped at once; what the run made is in ${join(settings.out, LEDGER_FILE)}: tools/rehearse --clean-up, under the same settings, removes it\n`);
        process.exit(130);
    });
    const records: StepRecord[] = [];
    const held: { counter: RunCounter | null; r: Rehearsal | null } = { counter: null, r: null };
    try {
        const work = workIn(ledger);
        const installed = await carried.installed(settings, halt);
        const r = new Rehearsal({ settings, installed, halt, ledger, work, run, browser: browserIn(work) });
        held.r = r;
        r.made.versions.clients = await commitOf(REPO);
        held.counter = await RunCounter.open(carried.control, run, settings.caps, halt);
        await runSteps(steps, r, held.counter, carried.log, records);
    } catch (e) {
        records.push({ name: "the run's start", outcome: 'failed', ms: 0, calls: null, checks: [], error: message(e) });
    }
    for (const step of steps.filter((s) => !records.some((record) => record.name === s.name))) records.push({ name: step.name, outcome: 'not run', ms: 0, calls: null, checks: [], error: "not run: the run's start failed" });
    // What the run made goes, whatever came, whatever halted it; then its processes, and the counter, which sends nothing on after it.
    halt.cleaning = true;
    const { r, counter } = held;
    const { checks: cleanup, left } = r === null ? { checks: foldersGone(ledger), left: leftOf(ledger) }
        : await cleanUp({ ledger, installed: r.installed, cli: r.cli, folder: r.work }).catch(cutShort(ledger));
    await r?.closed();
    const last = counter === null ? null : await counter.end();
    // The caps the run was held to: the counter's own, where they are lower than the settings'.
    const caps = counter?.last.caps ?? settings.caps;
    const part = { steps: records, budget: endHolds(last), coverage: r === null ? [] : coverageOf(r.reached, r.made.refusals), cleanup, left };
    const report: RunReport = {
        run, started, ended: new Date().toISOString(), outcome: outcomeOf(part),
        installation: {
            core: settings.core, edge: settings.edge, issuer: settings.issuer, environment: settings.environment, versions: r?.made.versions ?? {},
            build: 'unknown: the documents the installation serves name its release alone, and nothing it answers the commit its images were built from',
        },
        // The counter was opened with nothing counted: what it counts at its end is the run's.
        caps, calls: last === null ? null : { model: last.model, vectors: last.vectors, byFormat: last.byFormat }, notProvoked: KINDS_NOT_PROVOKED, ...part,
    };
    writeReport(settings.out, report);
    quiet();
    const spent = report.calls === null ? 'its calls unknown' : `${report.calls.model} of ${caps.model} model calls, ${report.calls.vectors} of ${caps.vectors} vector requests`;
    carried.log(`${report.outcome}: ${spent}; the report in ${settings.out}`);
    for (const entry of left) carried.log(`left: ${entry}`);
    return report;
}

/** What a run left, by the ledger in the folder the settings name, removed through doors of the clean-up's own: whether nothing stays. */
export async function cleanedUp(settings: RehearsalSettings, carried: Pick<Carried, 'installed' | 'log'>): Promise<boolean> {
    const ledger = Ledger.read(join(settings.out, LEDGER_FILE));
    const begun = async () => {
        const [work, halt] = [workIn(ledger), new Halt()];
        const installed = await carried.installed(settings, halt);
        const r = new Rehearsal({ settings, installed, halt, ledger, work, run: ledger.run, browser: browserIn(work) });
        r.ok(await r.cli.gb(profileOf(settings)), 'the profile');
        return cleanUp({ ledger, installed, cli: r.cli, folder: work });
    };
    const { checks, left } = await begun().catch(cutShort(ledger));
    for (const c of checks) carried.log(`${c.ok ? 'removed' : 'FAILED '}  ${c.what}${c.seen === '' ? '' : `: ${c.seen}`}`);
    for (const entry of left) carried.log(`left: ${entry}`);
    writeFileSync(join(settings.out, `clean-up-${Date.now().toString(36)}.json`), `${JSON.stringify(redactJson({ run: ledger.run, ended: new Date().toISOString(), checks, left }), null, 2)}\n`, { mode: 0o600 });
    return checks.every((c) => c.ok);
}

if (invokedAsScript(import.meta.filename)) {
    // A reader of the output that went (a pipe's other end, closed by the same Ctrl-C) leaves the run going, its report still written.
    process.stdout.on('error', () => {});
    const given = process.argv.slice(2);
    const cleaning = given.length === 1 && given[0] === '--clean-up';
    const log = (line: string) => { process.stdout.write(`${redact(line)}\n`); };
    try {
        if (given.length > 0 && !cleaning) throw new SettingsRefused(['tools/rehearse takes --clean-up alone, or nothing']);
        const settings = settingsOf(process.env, cleaning);
        const held = cleaning ? await cleanedUp(settings, { installed: installationOf, log }) : (await rehearse(settings, { installed: installationOf, control: controlAt(settings.counter), log })).outcome === 'passed';
        process.exit(held ? 0 : 1);
    } catch (e) {
        process.stderr.write(`${e instanceof SettingsRefused ? e.message : `the rehearsal stopped: ${message(e)}`}\n`);
        process.exit(e instanceof SettingsRefused ? 2 : 1);
    }
}
