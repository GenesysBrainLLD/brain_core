// The identity bench on the real model, run by hand and never by the CI's runner, which takes *.test.ts alone: every
// project of one side of the corpus's split, the development's unless GB_IDENTITY_SIDE names the test's, through the product, in each
// order, a world of its own; then the report, the times apart from it, and the verdict against the recorded base, which a test run
// never has. A red verdict fails the run. Given the briefs written apart (GB_IDENTITY_SUMMARIES), the measurement on derived text too,
// in a file of its own that no base reads. Needs a server (DATABASE_URL) and the runtime started (run.sh starts it).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { loadavg } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { performance } from 'node:perf_hooks';
import { createJudge } from '../../services/masker/src/judge/adapter.ts';
import { createNer } from '../../services/masker/src/ner/adapter.ts';
import { readProject, sideOf, sideProjects } from './corpus.ts';
import { runBriefs } from './summaries.ts';
import { memoJudge, type JudgeSpent } from './judgeMemo.ts';
import { driveProject, type Order, type ProjectRun } from './drive.ts';
import { absences } from './form.ts';
import { baseOf, baseText, corpusHash, corpusTruth, orderReport, reportText, type OrderReport, type Report } from './report.ts';
import { pairedBoot } from './score.ts';
import { atBranchPoint, thresholds, verdictOf, verdictText } from './verdict.ts';

const env = (name: string): string => {
    const value = process.env[name];
    if (value === undefined || value === '') throw new Error(`${name} is not set`);
    return value;
};
const CORPUS = env('GB_IDENTITY_CORPUS');
const OUT = env('GB_IDENTITY_OUT');
const SOCKET = env('GB_BENCH_SOCKET');
const ORDERS = (process.env.GB_IDENTITY_ORDERS ?? 'forward,reversed').split(',') as Order[];
if (ORDERS.length === 0 || ORDERS.some((o) => o !== 'forward' && o !== 'reversed')) throw new Error('GB_IDENTITY_ORDERS is forward, reversed or both');
const ONLY = process.env.GB_IDENTITY_ONLY?.split(',') ?? null;
const BASE = process.env.GB_IDENTITY_BASE ?? join(import.meta.dirname, 'base.json');
const RECORD = process.env.GB_IDENTITY_RECORD ?? null;
// The side of the split read, refused before any project runs where a test run would be judged against a base or record one.
const SIDE = sideOf(process.env.GB_IDENTITY_SIDE, { base: BASE, record: RECORD });
const SUMMARIES = runBriefs(process.env.GB_IDENTITY_SUMMARIES, { base: BASE, record: RECORD });
mkdirSync(OUT, { recursive: true });

const ner = createNer({ endpoint: { socketPath: SOCKET }, runtime: env('GB_BENCH_RUNTIME'), timeoutMs: 600_000 });
const ids = sideProjects(CORPUS, SIDE).filter((p) => ONLY === null || ONLY.includes(p));
const projects = ids.map((id) => readProject(CORPUS, id, SIDE));
// The judge's runtime where run.sh started one, its answers kept in GB_JUDGE_MEMO across the worlds; a run with none keeps no step, its
// classes the manual links'.
const JUDGE_SOCKET = process.env.GB_JUDGE_SOCKET ?? null;
const spent: JudgeSpent = { asked: 0, answered: 0, ms: 0, scores: new Set() };
// The threshold the step reads in place of the runtime's, where GB_JUDGE_THRESHOLD names one: the same answers, under another threshold.
const THRESHOLD = process.env.GB_JUDGE_THRESHOLD === undefined ? null : Number(process.env.GB_JUDGE_THRESHOLD);
if (THRESHOLD !== null && !(THRESHOLD >= 0 && THRESHOLD <= 1)) throw new Error(`GB_JUDGE_THRESHOLD is a number from 0 to 1: ${process.env.GB_JUDGE_THRESHOLD}`);
const judge = JUDGE_SOCKET === null ? undefined
    : memoJudge(createJudge({ endpoint: { socketPath: JUDGE_SOCKET }, fingerprint: env('GB_JUDGE_FINGERPRINT'), timeoutMs: 600_000 }), env('GB_JUDGE_MEMO'), spent, THRESHOLD);
// The configuration measured, which the report and a base say: the judge's fingerprint and the threshold its step reads, or no judge.
const configured = judge === undefined ? null : await judge.identity(AbortSignal.timeout(600_000));
const JUDGE = configured === null ? null : { fingerprint: configured.fingerprint, threshold: configured.threshold };
const { truth: allTruth } = corpusTruth(CORPUS, projects);
// The thresholds and the base read before any project runs: either one that lacks what the form declares refuses the run, by name.
const LINES = thresholds();
// This process's pid and its runner's, beside the socket: the scratch databases it makes are named with its pid, so a run told to
// stop drops them and no other (run.sh).
writeFileSync(join(dirname(SOCKET), 'bench.pid'), `${process.pid} ${process.ppid}\n`);
const base = BASE === 'none' || ONLY !== null ? null : JSON.parse(readFileSync(BASE, 'utf8')) as Report;
const lacking = base === null ? [] : absences('base', base, ids);
if (lacking.length > 0) throw new Error(`the base is refused: ${lacking.join('; ')}`);
const runs: Record<Order, ProjectRun[]> = { forward: [], reversed: [] };
const ROOT = join(import.meta.dirname, '..', '..');
const git = (...args: string[]): string => execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8' }).trim();

/** The bench's own code: every .ts and .sh of its folder and its thresholds, by name, as each run's report names it. */
function benchHash(dir: string): string {
    const sha256 = (data: Buffer): string => createHash('sha256').update(data).digest('hex');
    const h = createHash('sha256');
    for (const name of readdirSync(dir).filter((n) => /\.(ts|sh)$/u.test(n) || n === 'thresholds.json').sort()) h.update(`${name}\u0000${sha256(readFileSync(join(dir, name)))}\n`);
    return h.digest('hex');
}

// The commit measured, whether its tree held changes of its own outside this folder (a planted change runs on a commit it is not), the
// bench's own code, which may stand beside a commit that holds another of it or none: its hash says which (benchHash); and its judge.
const OUTSIDE = ['--', '.', `:(exclude)${relative(ROOT, import.meta.dirname)}`];
const HEAD = {
    commit: git('rev-parse', 'HEAD'), clean: git('status', '--porcelain', '--untracked-files=no', ...OUTSIDE) === '', bench: benchHash(import.meta.dirname), judge: JUDGE,
};
const started = performance.now();
const loadBefore = loadavg()[0]!;
let runtimeKb = 0;

/** The runtime's resident memory, in KB: the process whose command line names this run's socket. */
function runtimeRss(): number {
    try {
        const pids = execFileSync('pgrep', ['-f', SOCKET], { encoding: 'utf8' }).trim().split('\n').filter(Boolean);
        return Math.max(0, ...pids.map((pid) => Number(execFileSync('ps', ['-o', 'rss=', '-p', pid], { encoding: 'utf8' }).trim()) || 0));
    } catch {
        return 0;
    }
}

const judged: Record<Order, Array<{ readonly project: string; readonly asked: number; readonly answered: number; readonly ms: number }>> = { forward: [], reversed: [] };
for (const order of ORDERS) {
    for (const project of projects) {
        test(`${project.id}, ${order}`, { timeout: 4 * 3_600_000 }, async (t) => {
            const before = { ...spent };
            runs[order].push(await driveProject(t, project, order, {
                ner, truth: allTruth, ...(judge === undefined ? {} : { judge, scores: spent.scores }), ...(SUMMARIES === null ? {} : { summaries: SUMMARIES.get(project.id) ?? new Map() }),
            }));
            judged[order].push({ project: project.id, asked: spent.asked - before.asked, answered: spent.answered - before.answered, ms: Math.round(spent.ms - before.ms) });
            runtimeKb = Math.max(runtimeKb, runtimeRss());
        });
    }
}

test('the report, and the verdict against the base', () => {
    const orders: Partial<Record<Order, OrderReport>> = {};
    const { truth, questionTruth } = corpusTruth(CORPUS, projects);
    for (const o of ORDERS) orders[o] = orderReport(ids, truth, questionTruth, runs[o]);
    const report: Report = {
        head: HEAD,
        corpus: {
            side: SIDE, projects: projects.length, documents: projects.reduce((n, p) => n + p.documents.length, 0),
            pages: projects.reduce((n, p) => n + p.documents.reduce((m, d) => m + d.pages.length, 0), 0),
            questions: projects.reduce((n, p) => n + p.questions.length, 0), sha256: corpusHash(CORPUS, ids),
        },
        orders,
    };
    writeFileSync(join(OUT, 'report.json'), reportText(report));
    // The reads, so that every count can be made again without the model: offsets, identities, their types and a question's reach, no text.
    writeFileSync(join(OUT, 'reads.jsonl'), ORDERS.flatMap((o) => runs[o].flatMap((r) => [...r.pages, ...r.questions].map((x) => JSON.stringify({
        order: o, project: x.project, doc: x.doc, page: x.page, spans: x.spans.map((sp) => [sp.start, sp.end, sp.identity, sp.type ?? null, sp.reaches ?? null, sp.node ?? null]) })))).join('\n') + '\n');
    const sum = (o: Order, k: keyof ProjectRun['ms']) => Math.round(runs[o].reduce((n, r) => n + r.ms[k], 0));
    writeFileSync(join(OUT, 'times.json'), reportText({
        ms: Math.round(performance.now() - started), load_before: loadBefore, load_after: loadavg()[0],
        bench_max_rss_kb: process.resourceUsage().maxRSS, runtime_max_rss_kb: runtimeKb,
        orders: Object.fromEntries(ORDERS.map((o) => [o, {
            world: sum(o, 'world'), ingest: sum(o, 'ingest'), stages: sum(o, 'stages'), read: sum(o, 'read'), questions: sum(o, 'questions'), model: sum(o, 'model'),
            by_project: Object.fromEntries(runs[o].map((r) => [r.project, Math.round(r.ms.world + r.ms.ingest + r.ms.stages + r.ms.read + r.ms.questions)])),
        }])),
    }));
    // The identity step's, by order and project: its replay and its work, and of the judge's passes those the model answered, with its time.
    if (judge !== undefined) {
        writeFileSync(join(OUT, 'step.json'), reportText(Object.fromEntries(ORDERS.map((o) => [o, runs[o].map((r) => ({
            project: r.project, documents: r.counts.documents ?? 0, replay: r.replay, ...r.step, model: judged[o].find((j) => j.project === r.project) ?? null,
        }))]))));
    }
    // The measurement on derived text, by order and project: what the briefs' names came to, what each first completion would leave out.
    if (SUMMARIES !== null) writeFileSync(join(OUT, 'derived.json'), reportText({ head: HEAD, orders: Object.fromEntries(ORDERS.map((o) => [o, runs[o].map((r) => ({ project: r.project, ...r.derived }))])) }));
    if (RECORD !== null) writeFileSync(RECORD, baseText(baseOf({ head: HEAD, corpus: report.corpus, orders })));
    if (base === null) return;
    const verdict = verdictOf(base, report, LINES, atBranchPoint(ROOT, base.head, HEAD.commit));
    const paired = Object.fromEntries(ORDERS.filter((o) => base.orders[o] !== undefined)
        .map((o) => [o, pairedBoot(base.orders[o]!.measures.by_project, orders[o]!.measures.by_project, ids)]));
    writeFileSync(join(OUT, 'verdict.json'), reportText({ ...verdict, paired }));
    writeFileSync(join(OUT, 'verdict.txt'), verdictText(verdict));
    process.stdout.write(verdictText(verdict));
    assert.ok(verdict.green, 'the verdict against the base is red');
});
