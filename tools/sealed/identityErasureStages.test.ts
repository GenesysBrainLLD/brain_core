// A person's erasure interleaved with the identity step at each of the step's stages, through the product on the real database (the
// core's runner and the masker's step, a judge's double linking two writings of one surname, the step's inputs handed over in parts):
// its inputs read and its first part sent after her erasure, which the masker refuses; its call at a later pass of the judge, and at a pass
// the judge's runtime holds through the real adapter, closed before her erasure ends; between two of its slices, the step resumed; its
// write waiting on the mark her erasure holds; her erasure's forget reaching the masker once the slice after it has registered its lease,
// and so with a snapshot older than her erasure holding its step of the Spaces a while; and her erasure held between its stores and its
// registry, a step run whole meanwhile. At the end nothing of hers in any archive or kept state, each row opened with the world's root, nor
// in any generation's classes, and another's class computed again whole. Invented names.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { performance } from 'node:perf_hooks';
import { createJudge } from '../../services/masker/src/judge/adapter.ts';
import type { JudgePort } from '../../services/masker/src/judge/port.ts';
import { judgeDouble } from '../../services/masker/src/judge/testing/judgeDouble.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { stepsBefore } from '../../services/core/src/repositories/erasureInventory.ts';
import { reachedBy } from '../../services/core/src/repositories/testing/stageWorld.ts';
import { confirmedErasure } from './testing/erasures.ts';
import { classesOf, naming } from './testing/steps.ts';
import { PROJECT, sealedWorld, type SealedWorld } from './testing/world.ts';

const WAITS = { timeout: 180_000 };
/**
 * The core's bounds of what these lessons hold -- a slice's part or call at the masker, her erasure's call -- set at the lesson's own, past the
 * hold: each holds one across her erasure or a slice's run, which a slow machine makes longer than the core's bound, and means it refused,
 * fenced or answered.
 */
const HELD_PAST = WAITS.timeout;
const NAMES = ['Mara Quill', 'M. Quill', 'Bo Stone', 'B. Stone'];
const PAGES = ['TEST Mara Quill signed the lease with Bo Stone.', 'TEST M. Quill paid the deposit to B. Stone.', 'TEST Bo Stone wrote to Mara Quill.'];

/**
 * A door a lesson holds shut: its first comer waits until `open`, or until its signal aborts it. `reached` resolves once the first comer is
 * there, and fails at once where `attempt`, the work that is to reach it, ends first (reachedBy): a lesson never waits for a door alone.
 */
function door() {
    let arrived = () => {};
    let open = () => {};
    const at = new Promise<void>((resolve) => { arrived = resolve; });
    const shut = new Promise<void>((resolve) => { open = resolve; });
    const wait = async (signal?: AbortSignal) => {
        arrived();
        signal?.throwIfAborted();
        await (signal === undefined ? shut : Promise.race([shut, new Promise<never>((_, reject) => { signal.addEventListener('abort', () => reject(signal.reason), { once: true }); })]));
    };
    return { reached: (attempt: Promise<unknown>, where: string) => reachedBy(at, attempt, where), open, wait };
}

/**
 * A snapshot older than her erasure, held on a connection of the lesson's own as a backend of the cluster may hold one a while, and let go
 * once her erasure's record has said for some polls that it held her step of the Spaces, her erasure not taken again meanwhile nor the
 * world's clock moved: what takes her erasure again, once it is let go, is the world's (testing/erasures.ts).
 */
async function olderSnapshot(t: TestContext, w: SealedWorld): Promise<() => Promise<void>> {
    const holder = await w.h.scratch.sql.reserve();
    let held = true;
    const letGo = async () => {
        if (!held) return;
        held = false;
        try {
            await holder`COMMIT`;
        } finally {
            holder.release();
        }
    };
    t.after(() => letGo().catch(() => {}));
    await holder`BEGIN ISOLATION LEVEL REPEATABLE READ`;
    await holder`SELECT 1`;
    return async () => {
        const at = w.h.clock.now();
        for (let seen = 0; seen < 5;) {
            t.signal.throwIfAborted();
            const [record] = await w.h.scratch.sql<Array<{ step: number; attempts: number; last_failure: string | null }>>`SELECT step::int, attempts,
                last_failure FROM core.person_erasures WHERE project_id = ${PROJECT}`;
            if (record!.last_failure === 'upkeep_pending') {
                seen += 1;
                assert.deepEqual([record!.attempts, w.h.clock.now()], [1, at], 'her erasure not taken again while the snapshot is held, nor the clock moved');
            } else assert.ok(record!.step <= stepsBefore('lexicons'), 'the control: her erasure\'s step of the Spaces held by the snapshot');
            await new Promise((resolve) => { setTimeout(resolve, 20); });
        }
        await letGo();
    };
}

/** The judge's double: two names of one surname one entity, any other two not, each pass `passMs` long; its passes counted, the n-th held at a
 * door, which its call's abort ends as the real adapter's request is. */
function surnames(held: { n: number; door: ReturnType<typeof door> | null }, passMs = 0) {
    const surname = (text: string, n: 1 | 2) => new RegExp(`^Name ${n}: .*?(\\S+)$`, 'mu').exec(text)?.[1];
    const inner = judgeDouble({ score: (text) => (surname(text, 1) === surname(text, 2) ? 0.9 : 0.1) });
    let passes = 0;
    const port: JudgePort = {
        identity: (signal) => inner.identity(signal),
        score: async (text, signal) => {
            passes += 1;
            if (held.door !== null && passes === held.n) await held.door.wait(signal);
            if (passMs > 0) await new Promise((resolve) => setTimeout(resolve, passMs));
            return inner.score(text, signal);
        },
        propose: (text, signal) => inner.propose(text, signal),
    };
    return { port, passes: () => passes };
}

/** Whatever of `hers` any generation's classes still hold: a generation published after her erasure names none of them. */
async function classesNaming(w: SealedWorld, hers: readonly string[]): Promise<number> {
    const [row] = await w.h.scratch.sql<Array<{ n: number }>>`SELECT pg_catalog.count(*)::int AS n FROM core.identity_roots
        WHERE project_id = ${PROJECT} AND (entity_id IN ${w.h.scratch.sql(hers)} OR root_id IN ${w.h.scratch.sql(hers)})`;
    return row!.n;
}

/** A step asked by hand, its cache of judgments emptied so that the judge is asked again. */
async function askStepAgain(w: SealedWorld): Promise<void> {
    await w.h.scratch.sql`DELETE FROM core.identity_judgments WHERE project_id = ${PROJECT}`;
    await w.h.scratch.sql`UPDATE core.identity_steps SET requested = requested + 1 WHERE project_id = ${PROJECT}`;
    await w.h.scratch.sql`SELECT pg_catalog.pg_notify('core_identity_steps', '')`;
}

async function settledWorld(t: TestContext, held: { n: number; door: ReturnType<typeof door> | null }, sliceMs?: number, judgeOf = (port: JudgePort) => port) {
    const judge = surnames(held, sliceMs === undefined ? 0 : 20);
    const w = await sealedWorld(t, { ner: nerDouble({ names: NAMES.map((surface) => ({ surface, category: 'person' as const })) }), judge: judgeOf(judge.port) });
    const session = await w.signIn();
    const worker = await w.worker(t, { stepPartBytes: 4_096, stepStageMs: HELD_PAST, stepCallMs: HELD_PAST, ...(sliceMs === undefined ? {} : { stepSliceMs: sliceMs }) });
    for (const page of PAGES) assert.equal((await w.ingest(session, page)).status, 202);
    await worker.settled();
    const hers = [w.identityOfName('PERSON', 'Mara Quill')];
    assert.ok((await naming(w, hers)).length > 0, 'the control: the step\'s rows name her');
    return { w, worker, hers, judge };
}

/** Nothing of hers left once the erasure and every step it asked are done, and another's class computed again whole. */
async function nothingOfHers(w: SealedWorld, hers: readonly string[]): Promise<void> {
    assert.deepEqual(await naming(w, hers), [], 'nothing of hers in the archives or a kept state');
    assert.equal(await classesNaming(w, hers), 0, 'nor in any generation\'s classes');
    const [stone, b] = [w.identityOfName('PERSON', 'Bo Stone'), w.identityOfName('PERSON', 'B. Stone')];
    assert.equal((await classesOf(w)).filter(([e]) => e === stone || e === b).length, 1, 'another\'s class computed again, whole');
}

test('her erasure after a slice\'s read and its mark\'s check, its first part sent after her erasure: the masker refuses it, holds nothing of hers, and the slice is put back', WAITS, async (t) => {
    // @lesson -- red with a part of a lease not held taken as a registration (services/masker/src/calls/identityStage.ts, stage): a first part
    // that comes after her erasure makes its slice's staging anew, and the masker holds sealed writes of pages that name her, up to STAGED_MS.
    const { w, worker, hers } = await settledWorld(t, { n: 0, door: null });
    const { runner } = await confirmedErasure(t, w, hers, { callMs: HELD_PAST });
    const parts = door();
    let late: { readonly slice: string; readonly writes: number } | null = null;
    const answered: Array<{ readonly slice: string; readonly part: number; readonly answer: unknown }> = [];
    // Its first part, held past its mark's check, not its lease's registration, which comes before its read.
    w.hooks.beforeStage = async (request) => { if (request.part === 1 && late === null) { late = { slice: request.slice, writes: request.writes.length }; await parts.wait(); } };
    w.hooks.onStaged = (request, answer) => { answered.push({ slice: request.slice, part: request.part, answer }); };
    await askStepAgain(w);
    const stepping = worker.settled();
    await parts.reached(stepping, 'its first part\'s door');
    assert.equal(await runner.pass(), 1, 'her erasure, whole, while the slice holds its inputs');
    parts.open();
    await stepping;
    await worker.settled();
    const { slice, writes } = late!;
    assert.ok(writes > 0, 'the control: the part carries the sealed writes of her pages');
    assert.deepEqual(answered.filter((a) => a.slice === slice && a.part > 0).map((a) => a.answer), [{ refusal: 'step_parts_missing' }], 'refused, and none of its later parts sent');
    await nothingOfHers(w, hers);
});

test('her erasure while the slice\'s call waits on a pass the judge\'s runtime holds, through the real adapter: the request\'s connection closed, and her slice ended, before her erasure ends', WAITS, async (t) => {
    // @lesson -- red with a request in flight left to run to its own bound whatever its call's signal says (services/masker/src/judge/adapter.ts,
    // ask): the runtime reads her names on, and her slice waits on it; and red with her erasure answered once it has aborted her slice, its end
    // not waited for (services/masker/src/server/server.ts, erasure.forget's staging.ended): the slice works on past the erasure's end. The
    // runtime's own end of its pass is server_test.py's; its time after the erasure's end is the real runtime's, measured by no lesson.
    const held: { text: string | null; at: number; closedAt: number | null } = { text: null, at: 0, closedAt: null };
    let reached = () => {};
    const reaching = new Promise<void>((resolve) => { reached = resolve; });
    const runtime = http.createServer((req, res) => {
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        // Held, never answered: a pass that does not end while the lesson runs, its connection's end the masker's.
        req.on('end', () => { [held.text, held.at] = [Buffer.concat(chunks).toString('utf8'), performance.now()]; res.on('close', () => { held.closedAt = performance.now(); }); reached(); });
    });
    await new Promise<void>((resolve) => { runtime.listen(0, '127.0.0.1', resolve); });
    t.after(async () => { runtime.closeAllConnections(); await new Promise((resolve) => { runtime.close(resolve); }); });
    let routing = false;
    let sliceEnded: number | null = null;
    const { w, worker, hers } = await settledWorld(t, { n: 0, door: null }, undefined, (inner) => {
        let real: JudgePort | null = null;
        return {
            identity: (signal) => inner.identity(signal), propose: (text, signal) => inner.propose(text, signal),
            score: async (text, signal) => {
                if (!routing || !text.includes('Mara Quill')) return inner.score(text, signal);
                real ??= createJudge({ endpoint: { port: (runtime.address() as { port: number }).port }, fingerprint: (await inner.identity(signal)).fingerprint, timeoutMs: HELD_PAST });
                try {
                    return await real.score(text, signal);
                } finally {
                    // Her slice's work after the abort, 200 ms of it, as a slice of many names has: her erasure waits for its end.
                    if (signal.aborted) { await new Promise((resolve) => { setTimeout(resolve, 200); }); sliceEnded = performance.now(); }
                }
            },
        };
    });
    const { runner } = await confirmedErasure(t, w, hers, { callMs: HELD_PAST });
    let forgetAt: number | null = null;
    w.hooks.beforeErasureForget = async () => { forgetAt ??= performance.now(); };
    routing = true;
    await askStepAgain(w);
    const stepping = worker.settled();
    await reachedBy(reaching, stepping, 'the judge\'s runtime');
    assert.ok(held.text?.includes('Mara Quill'), 'the control: the runtime holds a pass that reads her name');
    const erasing = runner.pass();
    // The pass closed within moments of her forget, whatever the adapter's own bound: one left to run on never closes, and her erasure never ends.
    while (held.closedAt === null && (forgetAt === null || performance.now() - forgetAt < 10_000)) {
        t.signal.throwIfAborted();
        await new Promise((resolve) => { setTimeout(resolve, 20); });
    }
    assert.ok(forgetAt !== null && held.closedAt !== null && held.closedAt - forgetAt < 10_000, 'the pass\'s connection closed within 10 s of her forget');
    assert.equal(await erasing, 1);
    const ended = performance.now();
    assert.ok(held.closedAt !== null && held.closedAt <= ended, 'the pass\'s connection closed by the masker before her erasure ended');
    assert.ok(sliceEnded !== null && sliceEnded <= ended, 'her slice ended, its work after the abort done, before her erasure ended');
    t.diagnostic(`the pass closed ${Math.round(ended - held.closedAt)} ms before her erasure ended, ${Math.round(held.closedAt - held.at)} ms after it reached the runtime; her slice ended ${Math.round(ended - sliceEnded)} ms before`);
    routing = false;
    await stepping;
    await worker.settled();
    await nothingOfHers(w, hers);
});

test('her erasure while the slice\'s call waits at a later pass of the judge: nothing of hers left, nothing published after her', WAITS, async (t) => {
    const held = { n: 0, door: null as ReturnType<typeof door> | null };
    const { w, worker, hers, judge } = await settledWorld(t, held);
    const { runner } = await confirmedErasure(t, w, hers, { callMs: HELD_PAST });
    held.door = door();
    held.n = judge.passes() + 3;
    await askStepAgain(w);
    const stepping = worker.settled();
    await held.door.reached(stepping, 'the judge\'s door');
    assert.equal(await runner.pass(), 1);
    held.door.open();
    await stepping;
    await worker.settled();
    await nothingOfHers(w, hers);
});

test('her erasure between two slices of a step resumed past its budget: the next slice reads her erased, nothing published after her', WAITS, async (t) => {
    const { w, worker, hers } = await settledWorld(t, { n: 0, door: null }, 50);
    const { runner } = await confirmedErasure(t, w, hers, { callMs: HELD_PAST });
    const next = door();
    let resumed = false;
    let held = false;
    w.hooks.onSlice = (_request, answer) => { if (answer.publication === null) resumed = true; };
    w.hooks.beforeStage = async () => { if (resumed && !held) { held = true; await next.wait(); } };
    await askStepAgain(w);
    const stepping = worker.settled();
    await next.reached(stepping, 'its next slice\'s door');
    assert.equal(await runner.pass(), 1);
    next.open();
    await stepping;
    await worker.settled();
    await nothingOfHers(w, hers);
});

test('a slice\'s write waiting on the mark her erasure holds is fenced at its end, and computed again without her', WAITS, async (t) => {
    const { w, worker, hers } = await settledWorld(t, { n: 0, door: null });
    const { runner } = await confirmedErasure(t, w, hers, { callMs: HELD_PAST });
    const archives = door();
    w.hooks.beforeArchives = async () => { await archives.wait(); };
    const erasing = runner.pass();
    await archives.reached(erasing, 'the archives\' door');
    // Her registry's step holds the mark, moved and not committed, while a slice reads before it and writes after it.
    let answered = () => {};
    const sliceAnswered = new Promise<void>((resolve) => { answered = resolve; });
    w.hooks.onSlice = () => { answered(); };
    try {
        await askStepAgain(w);
        const stepping = worker.settled();
        await reachedBy(sliceAnswered, stepping, 'a slice answered while her erasure holds the mark');
        archives.open();
        assert.equal(await erasing, 1);
        await stepping;
        await worker.settled();
        await nothingOfHers(w, hers);
    } finally {
        archives.open();
    }
});

for (const snapshot of ['', ', a snapshot older than her erasure holding its step of the Spaces a while'] as const) {
    test(`her erasure's forget reaching the masker once the slice computed again without her has registered its lease${snapshot}: that slice put back at once, never a failure, and the next computed without her`, WAITS, async (t) => {
        // @lesson -- red with a refusal after her erasure's forget taken for a failure (identityRunner.ts): the forget, sent after its commit,
        // puts down the lease of the slice registered since, and the runner pauses the step where the mark has not moved since that slice's read.
        // @lesson -- red with the world's clock left short of her erasure's recorded retry (testing/erasures.ts): a snapshot older than her
        // erasure holds its step of the Spaces a while, and her erasure, put off again at each pass, is red at passedUntil's bound.
        const { w, worker, hers } = await settledWorld(t, { n: 0, door: null });
        const { runner } = await confirmedErasure(t, w, hers, { callMs: HELD_PAST });
        const letGo = snapshot === '' ? null : await olderSnapshot(t, w);
        const [archives, forget, second] = [door(), door(), door()];
        w.hooks.beforeArchives = async () => { await archives.wait(); };
        w.hooks.beforeErasureForget = async () => { await forget.wait(); };
        const erasing = runner.pass();
        await archives.reached(erasing, 'the archives\' door');
        // The first slice reads her and is answered while her erasure holds the mark; the second, claimed once the first's write is fenced, is
        // held before its first part, its lease registered, until her erasure's forget has gone to the masker and her erasure has ended.
        let answered = () => {};
        const answering = new Promise<void>((resolve) => { answered = resolve; });
        w.hooks.onSlice = () => { answered(); };
        const leases: string[] = [];
        const refused: Array<{ readonly slice: string; readonly part: number; readonly answer: unknown }> = [];
        w.hooks.beforeStage = async (request) => {
            if (request.part === 0 && !leases.includes(request.slice)) leases.push(request.slice);
            if (request.slice === leases[1] && request.part === 1) await second.wait();
        };
        w.hooks.onStaged = (request, answer) => { if ('refusal' in answer) refused.push({ slice: request.slice, part: request.part, answer }); };
        await askStepAgain(w);
        const stepping = worker.settled();
        await reachedBy(answering, stepping, 'the first slice\'s answer');
        archives.open();
        await letGo?.();
        await Promise.all([forget.reached(erasing, 'her forget\'s door'), second.reached(stepping, 'the second slice\'s door')]);
        forget.open();
        const erased = await erasing;
        second.open();
        assert.equal(erased, 1, 'her erasure taken once, whatever put it off');
        await stepping;
        await worker.settled();
        assert.deepEqual(refused, [{ slice: leases[1], part: 1, answer: { refusal: 'step_parts_missing' } }], 'the control: her forget put down the second slice\'s lease');
        assert.equal(leases.length, 3, 'a third slice computed the step');
        const [step] = await w.h.scratch.sql<Array<{ open: boolean; attempts: number; last_failure: string | null }>>`
            SELECT requested > served AS open, attempts, last_failure FROM core.identity_steps WHERE project_id = ${PROJECT}`;
        assert.deepEqual([step!.open, step!.attempts, step!.last_failure], [false, 0, null], 'served, no failure counted');
        await nothingOfHers(w, hers);
    });
}

test('her erasure held between its stores and its registry, a step run whole meanwhile: at its end nothing of hers, nothing published after her', WAITS, async (t) => {
    const { w, worker, hers } = await settledWorld(t, { n: 0, door: null });
    const registry = door();
    const { runner } = await confirmedErasure(t, w, hers, { between: () => registry.wait(), callMs: HELD_PAST });
    const erasing = runner.pass();
    await registry.reached(erasing, 'the registry\'s door');
    await askStepAgain(w);
    await worker.settled();
    registry.open();
    assert.equal(await erasing, 1);
    await worker.settled();
    await nothingOfHers(w, hers);
});
