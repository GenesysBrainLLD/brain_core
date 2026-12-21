// The rehearsal's report, in the folder its settings name: report.json, whole, and report.md, to read -- each step with its outcome, its
// time, its calls to the model and its checks, each with the conditions that did not hold; the run's calls at its end; the installation,
// its build where a caller can read one; what is declared and what the run reached; the refusals' kinds no caller brings about, each with
// why; its clean-up, and what stays with how to remove it. What is not known is said unknown, never a zero. Every secret the process knows
// is struck out of it as it is written (packages/sdk, redactJson).

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { redactJson } from '../../packages/sdk/src/index.ts';
import { brokenOf, type Check } from './checks.ts';
import type { CounterCaps } from './counter.ts';

export type StepCalls = { readonly model: number; readonly vectors: number; readonly byFormat: Readonly<Record<string, number>> };

export type StepRecord = {
    readonly name: string;
    readonly outcome: 'passed' | 'failed' | 'not run';
    readonly ms: number;
    /** The step's calls between two readings of one counter, or null where one of the two is missing. */
    readonly calls: StepCalls | null;
    readonly checks: readonly Check[];
    readonly error?: string;
};

export type RunReport = {
    readonly run: string;
    readonly started: string;
    readonly ended: string;
    readonly outcome: 'passed' | 'failed';
    readonly installation: Readonly<Record<string, unknown>>;
    readonly caps: CounterCaps;
    readonly calls: StepCalls | null;
    /** The run's calls at its end: within its caps, each caller's, none pending. */
    readonly budget: Check;
    readonly steps: readonly StepRecord[];
    readonly coverage: readonly Check[];
    /** The refusals' kinds no caller brings about on a live installation, each with why: said, not checked. */
    readonly notProvoked: Readonly<Record<string, string>>;
    readonly cleanup: readonly Check[];
    /** What the run made and could not remove, each with how to. */
    readonly left: readonly string[];
};

/** A step's outcome: passed only where it ended, checked something, and each check held. */
export const stepOutcome = (checks: readonly Check[], error: string | undefined): 'passed' | 'failed' => (error === undefined && checks.length > 0 && checks.every((c) => c.ok) ? 'passed' : 'failed');

/** A run's outcome: passed only where every step passed, and its coverage, its budget and its clean-up held, nothing left. */
export function outcomeOf(report: Pick<RunReport, 'steps' | 'coverage' | 'budget' | 'cleanup' | 'left'>): 'passed' | 'failed' {
    const steps = report.steps.length > 0 && report.steps.every((s) => s.outcome === 'passed' && stepOutcome(s.checks, s.error) === 'passed' && s.calls !== null);
    const after = report.budget.ok && report.coverage.length > 0 && report.coverage.every((c) => c.ok) && report.cleanup.length > 0 && report.cleanup.every((c) => c.ok);
    return steps && after && report.left.length === 0 ? 'passed' : 'failed';
}

const cell = (text: string) => text.replaceAll('|', '\\|').replaceAll('\n', ' ');
const callsOf = (calls: StepCalls | null, kind: 'model' | 'vectors') => (calls === null ? 'unknown' : String(calls[kind]));

/** One check as a reader reads it: held with what was seen, or failed by the conditions that did not hold. */
export function lineOf(c: Check): string {
    const seen = c.seen === '' ? '' : ` (${cell(c.seen).slice(0, 400)})`;
    return c.ok ? `- held: ${c.what}${seen}` : `- FAILED: ${c.what}: not so: ${brokenOf(c).join('; ') || 'nothing was held'}${seen}`;
}

/** The report as a reader reads it. */
export function markdownOf(report: RunReport): string {
    const lines = [
        `# Rehearsal ${report.run}: ${report.outcome}`, '',
        `${report.started} to ${report.ended}. Calls: ${callsOf(report.calls, 'model')} of ${report.caps.model} to the model, ${callsOf(report.calls, 'vectors')} of ${report.caps.vectors} for vectors.`, '',
        lineOf(report.budget), '',
        '## The installation', '', '```json', JSON.stringify(report.installation, null, 2), '```', '',
        '## The steps', '', '| Step | Outcome | Seconds | Model | Vectors | Checks |', '|---|---|---|---|---|---|',
        ...report.steps.map((s) => `| ${cell(s.name)} | ${s.outcome} | ${(s.ms / 1000).toFixed(1)} | ${callsOf(s.calls, 'model')} | ${callsOf(s.calls, 'vectors')} | ${s.checks.filter((c) => c.ok).length} of ${s.checks.length} |`),
        '',
    ];
    for (const step of report.steps) {
        lines.push(`### ${step.name}`, '');
        if (step.error !== undefined) lines.push(`Stopped: ${step.error}`, '');
        lines.push(...step.checks.map(lineOf));
        if (step.calls !== null && Object.keys(step.calls.byFormat).length > 0) lines.push(`- calls by format: ${Object.entries(step.calls.byFormat).map(([f, n]) => `${f} ${n}`).join(', ')}`);
        lines.push('');
    }
    lines.push('## Coverage', '', ...report.coverage.map(lineOf), '');
    lines.push("## The refusals' kinds no caller brings about", '', ...Object.entries(report.notProvoked).map(([kind, why]) => `- ${kind}: ${why}`), '');
    lines.push('## Clean-up', '', ...report.cleanup.map(lineOf), '');
    lines.push(...(report.left.length === 0 ? ['Nothing the run made is left.'] : ['Left, to remove by hand or by `tools/rehearse --clean-up`:', '', ...report.left.map((entry) => `- ${entry}`)]), '');
    return lines.join('\n');
}

/** The report written in `out`, every secret the process knows struck out of it. */
export function writeReport(out: string, report: RunReport): void {
    const shown = redactJson(report) as RunReport;
    mkdirSync(out, { recursive: true, mode: 0o700 });
    writeFileSync(join(out, 'report.json'), `${JSON.stringify(shown, null, 2)}\n`, { mode: 0o600 });
    writeFileSync(join(out, 'report.md'), markdownOf(shown), { mode: 0o600 });
}
