// The latency's series on the real model, by hand and alone on the machine, never by the CI's runner: `GB_BENCH_SOCKET=<socket>
// GB_BENCH_RUNTIME='<runtime string>' GB_BENCH_OUT=<dir> GB_BENCH_SERIES=<series> GB_BENCH_TAG=<tag> ./tools/node --test
// tools/masking-benchmark/latency.real.ts`. mask: mask() as the server composes it, texts by size and by class; route: the sealed route end
// to end, a chat-sized text and a page at the content's bound, each in a world of its own, then its retry and the text under a new key;
// document: the builder's three documents of 100 pages through the client; question: a question through the search route on a contract of
// GB_BENCH_PAGES pages (30), the identity step idle (GB_BENCH_STEP=off), asking the judge all along (on) or asked again beside each question
// (warm); load: GB_BENCH_CLIENTS (4) clients at once beside the step at rest, kept working, or asked by documents ingested meanwhile. Each
// writes <dir>/latency-<series>-<tag>.jsonl: the timer's resolution; the CPU of its own (GB_BENCH_ROOT's and GB_BENCH_OWN_PIDS' descendants)
// and of the machine's others every SAMPLE_MS, from START_MS before the first request, the host's busy cores beside; the judgement
// (latency.ts, voidReasons). The one-minute load at its start and at its end is data.

import { test } from 'node:test';
import { execFile } from 'node:child_process';
import { appendFileSync, mkdirSync } from 'node:fs';
import { cpus, loadavg } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { performance } from 'node:perf_hooks';
import { randomUUID } from 'node:crypto';
import { envelopeProof, generateReplyKey, ingestDocument, type DocumentRequest } from '../../packages/client/src/index.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import type { JudgePort } from '../../services/masker/src/judge/port.ts';
import { createNer } from '../../services/masker/src/ner/adapter.ts';
import { PROJECT, SEARCH_TARGET, SPACE, newMemoryId, sealedWorld } from '../sealed/testing/world.ts';
import { classPages, goldLike } from './sets.ts';
import { builderDocument } from './documents.ts';
import { corpusAt, latencyControls, processesOf, SAMPLE_MS, START_MS, timerResolution, voidReasons, windowOf, type Sample, type Window } from './latency.ts';
import { measure } from './measure.ts';

const env = (name: string): string => {
    const value = process.env[name];
    if (value === undefined || value === '') throw new Error(`${name} is not set`);
    return value;
};
const OUT = env('GB_BENCH_OUT');
const SERIES = env('GB_BENCH_SERIES');
const TAG = env('GB_BENCH_TAG');
mkdirSync(OUT, { recursive: true });
const FILE = join(OUT, `latency-${SERIES}-${TAG}.jsonl`);
const write = (row: Record<string, unknown>) => appendFileSync(FILE, `${JSON.stringify({ series: SERIES, tag: TAG, ...row })}\n`);
const ner = createNer({ endpoint: { socketPath: env('GB_BENCH_SOCKET') }, runtime: env('GB_BENCH_RUNTIME'), timeoutMs: 600_000 });

/**
 * The judge the step asks, each of its passes timed from its request to its answer: the step's real work, which a question's time beside it
 * is read against, in milliseconds of overlap, and not the queue's rows read after its answer.
 */
function timed(judge: JudgePort) {
    const ended: Array<readonly [number, number]> = [];
    const running = new Set<{ readonly from: number }>();
    const around = async <T>(run: () => Promise<T>): Promise<T> => {
        const pass = { from: performance.now() };
        running.add(pass);
        try { return await run(); } finally { running.delete(pass); ended.push([pass.from, performance.now()]); }
    };
    return {
        judge: { identity: (signal) => judge.identity(signal), score: (text, signal) => around(() => judge.score(text, signal)), propose: (text, signal) => around(() => judge.propose(text, signal)) } as JudgePort,
        workingMs: (from: number, to: number) => Math.round(ended.reduce((n, [a, b]) => n + Math.max(0, Math.min(b, to) - Math.max(a, from)), 0)
            + [...running].reduce((n, p) => n + Math.max(0, to - Math.max(p.from, from)), 0)),
    };
}

/** The series' own processes' roots: with-runtime.sh's process, and a cluster's postmaster for the series that need a server. */
const ROOTS = [Number(env('GB_BENCH_ROOT')), ...(process.env.GB_BENCH_OWN_PIDS ?? '').split(',').filter((p) => p !== '').map(Number)];
if (ROOTS.some((pid) => !Number.isInteger(pid) || pid <= 0)) throw new Error(`the series' roots are pids: ${JSON.stringify(ROOTS)}`);
if (SERIES !== 'mask' && process.env.GB_BENCH_OWN_PIDS === undefined) throw new Error('a series with a server names its cluster\'s postmaster in GB_BENCH_OWN_PIDS: its processes are the series\' own');

const ps = promisify(execFile);
/**
 * A reading of every process: its pid, parent, CPU time and command (latency.ts, processesOf), on the series' clock; and the host's processors'
 * busy time so far, read with the clock, data beside the windows.
 */
async function reading(): Promise<Sample> {
    const { stdout } = await ps('ps', ['-axo', 'pid=,ppid=,time=,comm='], { maxBuffer: 16 * 1024 * 1024 });
    const host = cpus().reduce((n, c) => n + c.times.user + c.times.nice + c.times.sys + c.times.irq, 0) / 1000;
    return { at: performance.now(), processes: processesOf(stdout), host };
}

/** Reads every process every SAMPLE_MS, a window between each two readings written as it closes; `stop` reads once more and gives them all. */
async function sampler(onWindow: (w: Window) => void): Promise<{ readonly began: number; readonly stop: () => Promise<{ readonly ended: number; readonly windows: Window[] }> }> {
    let last = await reading();
    const began = last.at;
    const windows: Window[] = [];
    let queue: Promise<void> = Promise.resolve();
    const close = async () => {
        const now = await reading();
        const w = windowOf(last, now, ROOTS);
        windows.push(w);
        onWindow(w);
        last = now;
    };
    // Unreferenced: a series that throws ends its process, the readings with it, rather than a timer keeping it alive.
    const timer = setInterval(() => { queue = queue.then(close); }, SAMPLE_MS);
    timer.unref();
    return {
        began,
        stop: async () => {
            clearInterval(timer);
            await queue;
            await close();
            return { ended: last.at, windows };
        },
    };
}

/** The texts mask() is timed on: by size, from a sentence to the content's bound, and by class. */
function maskTexts(): Array<{ readonly name: string; readonly text: string }> {
    const gold = [...goldLike('gold').cases].sort((a, b) => a.text.length - b.text.length || (a.id < b.id ? -1 : 1));
    const pages = classPages();
    const page = (cls: string) => pages.find((p) => p.class === cls)?.text;
    return [
        { name: 'chat: the gold set\'s median case', text: gold[gold.length >> 1]!.text },
        { name: 'contract page', text: builderDocument('contract', 100).pages[1]! },
        { name: 'statement page', text: builderDocument('statement', 100).pages[1]! },
        { name: 'report page', text: builderDocument('report', 100).pages[1]! },
        { name: 'corpus 10000 (calibrator)', text: corpusAt(10_000) },
        { name: 'corpus 20000, the bound (calibrator)', text: corpusAt(20_000) },
        ...(['cjk-coarse', 'csv-sheet-header', 'tier3-scripts'] as const).flatMap((cls) => (page(cls) === undefined ? [] : [{ name: `class ${cls}`, text: page(cls)! }])),
    ];
}

test(`latency: ${SERIES} at ${TAG}`, { timeout: 4 * 3_600_000 }, async (t) => {
    const controls = latencyControls();
    if (controls.some((c) => c.expected !== c.got)) throw new Error(`the latency rule's controls are not as planted, no series runs: ${JSON.stringify(controls)}`);
    const loadBefore = process.env.GB_BENCH_LOAD_BEFORE === undefined ? loadavg()[0]! : Number(process.env.GB_BENCH_LOAD_BEFORE);
    write({ event: 'start', load: loadavg(), loadBefore, roots: ROOTS, resolutionMs: timerResolution(), startMs: START_MS, at: new Date().toISOString(), controls });
    const readings = await sampler((w) => write({ event: 'window', ...w }));
    // The series' start (latency.ts, START_MS): the machine's others read before the first request, the runtime up and idle.
    while (performance.now() - readings.began < START_MS) await new Promise((resolve) => setTimeout(resolve, 250));
    const firstRequest = performance.now();
    write({ event: 'first request', at: firstRequest, afterMs: firstRequest - readings.began, load: loadavg() });
    if (SERIES === 'mask') {
        for (const { name, text } of maskTexts()) {
            for (let run = 0; run <= 3; run++) {
                const t0 = performance.now();
                const m = await measure(text, ner, { id: `latency/${name}`, clock: () => performance.now() });
                const ms = performance.now() - t0;
                write({ text: name, units: text.length, run: run === 0 ? 'warm-up' : run, ms, refused: m.refused, timings: m.timings, proposed: m.result?.counts.proposed ?? null });
            }
        }
    } else if (SERIES === 'route') {
        const texts: Array<[string, string, number]> = [['chat: the gold set\'s median case', maskTexts()[0]!.text, 40], ['page at the bound: corpus 20000', corpusAt(20_000), 20]];
        for (const [name, text, runs] of texts) {
            for (let run = 0; run <= runs; run++) {
                await t.test(`${name}, run ${run}`, async (st) => {
                    const world = await sealedWorld(st, { ner });
                    const session = await world.signIn();
                    const send = async (memoryId: string, idempotencyKey: string) => {
                        const before = world.ner.calls.length;
                        const t0 = performance.now();
                        const answer = await world.ingest(session, text, { memoryId, idempotencyKey });
                        const ms = performance.now() - t0;
                        const calls = world.ner.calls.slice(before);
                        return { ms, answer, detect: calls.filter((c) => c.kind === 'detect').length };
                    };
                    const memoryId = newMemoryId();
                    const idempotencyKey = randomUUID();
                    const first = await send(memoryId, idempotencyKey);
                    const retry = await send(memoryId, idempotencyKey);
                    const known = await send(newMemoryId(), randomUUID());
                    write({
                        text: name, units: text.length, run: run === 0 ? 'warm-up' : run,
                        firstMs: first.ms, firstStatus: first.answer.status, firstDetect: first.detect,
                        retryMs: retry.ms, retryStatus: retry.answer.status, repeated: retry.answer.body.repeated ?? null, retryDetect: retry.detect,
                        knownMs: known.ms, knownStatus: known.answer.status, knownDetect: known.detect,
                        maskCalls: world.calls.mask, fingerprintCalls: world.calls.fingerprint,
                    });
                });
            }
        }
    } else if (SERIES === 'document') {
        for (const kind of ['contract', 'statement', 'report'] as const) {
            const doc = builderDocument(kind, 100);
            const world = await sealedWorld(t, { ner });
            const session = await world.signIn();
            const sends: number[] = [];
            const statuses: number[] = [];
            const transport = async (request: DocumentRequest) => {
                const t0 = performance.now();
                const response = await fetch(`${world.server.url}${request.target}`, { method: request.method, headers: request.headers, body: request.body });
                const text = await response.text();
                sends.push(performance.now() - t0);
                statuses.push(response.status);
                return { status: response.status, headers: response.headers, body: text === '' ? {} : JSON.parse(text) as unknown };
            };
            const t0 = performance.now();
            await ingestDocument({
                origin: ORIGIN, projectId: PROJECT, spaceId: SPACE, bearer: session.bearer, clientKey: session.key, ingressKey: world.ingress,
                sourceDoc: doc.sourceDoc, pages: doc.pages, send: transport, wait: async (ms) => { world.h.clock.advance(ms); }, now: world.h.clock.now,
            });
            write({ document: doc.name, pages: doc.pages.length, units: doc.pages.reduce((n, p) => n + p.length, 0), documentMs: performance.now() - t0, pageMs: sends, statuses: [...new Set(statuses)] });
        }
    } else if (SERIES === 'question') {
        const step = env('GB_BENCH_STEP');
        if (step !== 'on' && step !== 'off' && step !== 'warm') throw new Error(`GB_BENCH_STEP: ${step} is none of on, warm and off`);
        // The judge's client where its runtime runs: a tree with none, as the base's at its branch point, runs the step off alone.
        const socket = process.env.GB_JUDGE_SOCKET;
        const judge = socket === undefined ? undefined : timed((await import('../../services/masker/src/judge/adapter.ts'))
            .createJudge({ endpoint: { socketPath: socket }, fingerprint: env('GB_JUDGE_FINGERPRINT'), timeoutMs: 600_000 }));
        if (step !== 'off' && judge === undefined) throw new Error('the step on or warm needs the judge\'s runtime: GB_JUDGE_SOCKET');
        const world = await sealedWorld(t, { ner, ...(judge === undefined ? {} : { judge: judge.judge }) });
        const session = await world.signIn();
        const worker = await world.worker(t);
        const doc = builderDocument('contract', Number(process.env.GB_BENCH_PAGES ?? 30));
        for (const page of doc.pages) await world.ingest(session, page);
        await worker.settled();
        const names = [...new Set(doc.known.filter((k) => k.type === 'PERSON').map((k) => k.surface))];
        // The base's tree has no step: its questions run with none.
        const steps = (await world.h.scratch.sql<Array<{ steps: boolean }>>`SELECT to_regclass('core.identity_steps') IS NOT NULL AS steps`)[0]!.steps;
        const stepRuns = async () => steps && (await world.h.scratch.sql<Array<{ open: boolean }>>`SELECT coalesce(bool_or(requested > served), false) AS open FROM core.identity_steps`)[0]!.open;
        if (step === 'on') {
            await world.h.scratch.sql`DELETE FROM core.identity_judgments WHERE project_id = ${PROJECT}`;
            await world.h.scratch.sql`UPDATE core.identity_steps SET requested = requested + 1 WHERE project_id = ${PROJECT}`;
            await world.h.scratch.sql`SELECT pg_notify('core_identity_steps', '')`;
        }
        // On: kept working to the last question, as the load's series keeps it, so that a step that ends before the questions do -- a
        // GPU's on a contract of 30 pages ends at the twentieth -- leaves none of them without one: its judgments forgotten, asked again.
        let done = false;
        const keeper = (async () => {
            while (!done && step === 'on') {
                if (!(await stepRuns())) {
                    await world.h.scratch.sql`DELETE FROM core.identity_judgments WHERE project_id = ${PROJECT}`;
                    await world.h.scratch.sql`UPDATE core.identity_steps SET requested = requested + 1, available_at = ${new Date(world.h.clock.now())} WHERE project_id = ${PROJECT}`;
                    await world.h.scratch.sql`SELECT pg_notify('core_identity_steps', '')`;
                }
                await new Promise((resolve) => setTimeout(resolve, 200));
            }
        })();
        for (let run = 0; run <= 40; run++) {
            // Warm: the step asked again beside each question, its judgments kept, a slice of its cache's readings alone.
            if (step === 'warm') {
                await world.h.scratch.sql`UPDATE core.identity_steps SET requested = requested + 1 WHERE project_id = ${PROJECT}`;
                await world.h.scratch.sql`SELECT pg_notify('core_identity_steps', '')`;
            }
            const question = `What did ${names[run % names.length]} sign, and when?`;
            const replyKey = await generateReplyKey();
            const envelope = await world.seal(session.bearer, { question, spaces: [SPACE], want: 'rows' }, { operation: 'search', idempotencyKey: undefined, replyKey: replyKey.publicJwk as never });
            const proof = await envelopeProof(session.key, envelope, { origin: ORIGIN, target: SEARCH_TARGET });
            const t0 = performance.now();
            const answer = await world.post({ bearer: session.bearer, envelope, proof, target: SEARCH_TARGET, idempotencyKey: null });
            const t1 = performance.now();
            write({ question: run === 0 ? 'warm-up' : run, step, ms: t1 - t0, status: answer.status, stepWorkingMs: judge?.workingMs(t0, t1) ?? 0 });
        }
        done = true;
        await keeper;
        await worker.settled();
    } else if (SERIES === 'load') {
        // GB_BENCH_CLIENTS clients asking at once, each a session of its own, beside the step at rest (off), kept working (on), or asked by
        // documents ingested meanwhile (ingest); each question's client, time and status, and the judge's passes' time beside it.
        const step = env('GB_BENCH_STEP');
        if (step !== 'off' && step !== 'on' && step !== 'ingest') throw new Error(`GB_BENCH_STEP: ${step} is none of off, on and ingest`);
        const clients = Number(process.env.GB_BENCH_CLIENTS ?? 4);
        const judge = timed((await import('../../services/masker/src/judge/adapter.ts'))
            .createJudge({ endpoint: { socketPath: env('GB_JUDGE_SOCKET') }, fingerprint: env('GB_JUDGE_FINGERPRINT'), timeoutMs: 600_000 }));
        const world = await sealedWorld(t, { ner, judge: judge.judge });
        const sessions = await Promise.all(Array.from({ length: clients }, () => world.signIn()));
        const worker = await world.worker(t);
        const doc = builderDocument('contract', Number(process.env.GB_BENCH_PAGES ?? 30));
        for (const page of doc.pages) await world.ingest(sessions[0]!, page);
        await worker.settled();
        const names = [...new Set(doc.known.filter((k) => k.type === 'PERSON').map((k) => k.surface))];
        const stepRuns = async () => (await world.h.scratch.sql<Array<{ open: boolean }>>`SELECT coalesce(bool_or(requested > served), false) AS open FROM core.identity_steps`)[0]!.open;
        let done = false;
        // Kept working: whenever it has served its asks, its judgments forgotten and a step asked again, due at once.
        const keeper = (async () => {
            while (!done && step === 'on') {
                if (!(await stepRuns())) {
                    await world.h.scratch.sql`DELETE FROM core.identity_judgments WHERE project_id = ${PROJECT}`;
                    await world.h.scratch.sql`UPDATE core.identity_steps SET requested = requested + 1, available_at = ${new Date(world.h.clock.now())} WHERE project_id = ${PROJECT}`;
                    await world.h.scratch.sql`SELECT pg_notify('core_identity_steps', '')`;
                }
                await new Promise((resolve) => setTimeout(resolve, 200));
            }
        })();
        const ingesting = (async () => {
            if (step !== 'ingest') return;
            for (const page of builderDocument('statement', Number(process.env.GB_BENCH_PAGES ?? 30)).pages) {
                if (done) break;
                await world.ingest(sessions[0]!, page);
            }
        })();
        const asking = async (client: number) => {
            const session = sessions[client]!;
            for (let run = 0; run <= 25; run++) {
                const question = `What did ${names[(run + client) % names.length]} sign, and when?`;
                const replyKey = await generateReplyKey();
                const envelope = await world.seal(session.bearer, { question, spaces: [SPACE], want: 'rows' }, { operation: 'search', idempotencyKey: undefined, replyKey: replyKey.publicJwk as never });
                const proof = await envelopeProof(session.key, envelope, { origin: ORIGIN, target: SEARCH_TARGET });
                const t0 = performance.now();
                const answer = await world.post({ bearer: session.bearer, envelope, proof, target: SEARCH_TARGET, idempotencyKey: null });
                const t1 = performance.now();
                write({ client, question: run === 0 ? 'warm-up' : run, step, ms: t1 - t0, status: answer.status, stepWorkingMs: judge.workingMs(t0, t1) });
            }
        };
        await Promise.all(sessions.map((_, client) => asking(client)));
        done = true;
        await keeper;
        await ingesting;
        await worker.settled();
    } else {
        throw new Error(`GB_BENCH_SERIES: ${SERIES} is no series`);
    }
    const loadAtLastRequest = loadavg()[0]!;
    const { ended, windows } = await readings.stop();
    const reasons = voidReasons({ loadBefore, began: readings.began, firstRequest, ended, windows, loadAtLastRequest });
    const inStart = windows.filter((w) => w.to <= firstRequest);
    write({
        event: 'end', load: loadavg(), loadAtLastRequest, at: new Date().toISOString(), windows: windows.length, mostOutside: Math.max(...windows.map((w) => w.outside)),
        startWindows: inStart.length, mostOutsideInStart: Math.max(...inStart.map((w) => w.outside)),
        mostUnseen: Math.max(...windows.map((w) => (w.host === undefined ? Number.NaN : w.host - w.own - w.outside))), void: reasons.length > 0, reasons,
    });
});
