// The runner of the identity steps (identityRunner.ts), on the real database and a double of the masker's identity.step: a pass runs every
// slice due, a step past its budget resumed slice after slice until it publishes, two projects taken in turn; a slice that fails let go
// with its code and paused, the pause doubling with each failure in a row, the step taken again past it; a call the masker never answers
// ended at its bound, or at the runner's close; inputs past a part sent in parts, and past what the masker holds or naming more names
// than a step computes never sent; a runner woken by an ask's notification at its statement's commit; a row an asker holds looked at no
// more often than IDENTITY_LOOK_MS; a pass that failed looking again; and a runner started on a new runtime asking a step of each project
// its runtime did not compute, once, the masker asked its runtime again until it answers. Every id is invented; needs a server.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { connectDatabase, type DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { STEP_INPUTS_MOST_BYTES, STEP_NAMES_MOST, STEP_PART_BYTES, type IdentityStageRequest, type IdentityStepAnswer, type IdentityStepRequest } from '../../../../packages/masker-wire/src/index.ts';
import { MaskerRefused, MaskerUnavailable } from '../masker/channel.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from '../repositories/testing/scratchDatabase.ts';
import { ERASURE_STEPS } from '../repositories/erasureInventory.ts';
import { RETIRED_AFTER_MS } from '../repositories/identityGenerations.ts';
import { askStepsOfOtherRuntimes, claimIdentityStep } from '../repositories/identitySteps.ts';
import { answersHeld, wakes } from '../repositories/testing/held.ts';
import { heldRelay } from '../repositories/testing/heldRelay.ts';
import { askStep } from '../repositories/testing/stepAsk.ts';
import { searchWorld } from '../repositories/testing/searchWorld.ts';
import { IDENTITY_LEASE_MS, IDENTITY_LOOK_MS, IDENTITY_PAUSE_MS, IDENTITY_SLICE_MS, createIdentityRunner, slicesCall, type IdentityRunnerOptions } from './identityRunner.ts';
import { within } from '../../../../tools/tests/testing/within.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const AT = Date.UTC(2026, 10, 16, 12);
let projects = 0;
async function project(): Promise<string> {
    const n = ++projects;
    await searchWorld(s).project(`prj-runner-${n}`, `owner-runner-${n}`);
    return `prj-runner-${n}`;
}
const ask = (projectId: string, at = AT) => askStep(s.db, projectId, at);
const SEALED = Buffer.alloc(93, 3).toString('base64url');
const COUNTS = { pages: 0, nodes: 0, candidates: 0, proposed: 0, pairs: 0, closure: 0, rounds: 1, passes: 0, cached: 0, modelMs: 0, pagesUnread: 0 };
const answer = (done: boolean): IdentityStepAnswer => ({
    fingerprint: 'f'.repeat(64), keys: [], judgments: [], proposals: [], stale: { keys: [], judgments: [], proposals: [] },
    publication: done ? { links: [], state: SEALED, names: [] } : null, counts: COUNTS,
});
const stepOf = async (projectId: string) => (await s.sql<Array<{ requested: number; served: number; attempts: number; last_failure: string | null; available: number }>>`
    SELECT requested::int, served::int, attempts, last_failure, (extract(epoch FROM available_at) * 1000)::float8 AS available FROM core.identity_steps WHERE project_id = ${projectId}`)[0]!;

/** An erasure of `projectId` whose next step is `next`, named by the hex digit `digit`: of an identity of hers, and, where her account's step is the next, of her account. */
const erasureAt = (projectId: string, digit: string, next: typeof ERASURE_STEPS[number]) => s.sql`INSERT INTO core.person_erasures (project_id, erasure_id, generation, identity,
        identities, account, step, confirmed_by, confirmed_at, idempotency_key_digest, request_fingerprint, available_at)
    VALUES (${projectId}, ${`era_${digit.repeat(32)}`}, 0, 'TEST-her', ${s.sql.json(['TEST-her'])}, ${next === 'account' ? 'TEST-account' : null}, ${ERASURE_STEPS.indexOf(next)},
        'owner', now(), ${digit.repeat(64)}, ${'0'.repeat(64)}, now())`;

/** The suite's client, each execute counted, the first `failing` of them refused as a database gone would refuse them. */
function counted(failing = 0) {
    let statements = 0;
    let left = failing;
    const db = new Proxy(s.db, {
        get: (target, key, receiver) => (key !== 'execute' ? Reflect.get(target, key, receiver) : (...args: unknown[]) => {
            statements += 1;
            if (left > 0) { left -= 1; return Promise.reject(new Error('TEST the database is gone')); }
            return Reflect.apply(Reflect.get(target, key, receiver) as (...a: unknown[]) => unknown, target, args);
        }),
    });
    return { database: { db } as DatabaseHandle, statements: () => statements };
}

const until = async (done: () => boolean | Promise<boolean>, ms: number) => {
    for (const end = Date.now() + ms; !(await done()) && Date.now() < end;) await new Promise((resolve) => setTimeout(resolve, 20));
};

/** The judge's runtime of the slices' answers, which the masker's runtime answers unless a lesson gives another. */
const RUNTIME = 'f'.repeat(64);
const runtimeOf = async () => ({ fingerprint: RUNTIME });

/** A runner on the suite's client and a masker whose slices answer `slice`, each call recorded. */
function runner(t: TestContext, slice: (request: IdentityStepRequest, n: number) => IdentityStepAnswer | Promise<IdentityStepAnswer>, now = () => AT + 1_000, database: DatabaseHandle = { db: s.db } as DatabaseHandle,
    identityRuntime: () => Promise<{ readonly fingerprint: string }> = runtimeOf, leaseMs?: number, bounds: { readonly callMs?: number; readonly closeMs?: number } = {}) {
    const calls: Array<{ readonly workspace: string; readonly budgetMs: number }> = [];
    const made = createIdentityRunner({
        database, now, ...(leaseMs === undefined ? {} : { leaseMs }), ...bounds, masker: { identityStep: async (request) => { calls.push({ workspace: request.workspace, budgetMs: request.budgetMs }); return slice(request, calls.length); },
            identityStage: async (part) => { if (part.part !== 0) throw new Error('TEST a part sent'); return { held: 0 }; }, identityRuntime },
    });
    t.after(() => made.close());
    return { runner: made, calls };
}

test('a pass runs every slice due: a step past its budget resumed slice after slice until it publishes, two projects taken in turn', async (t) => {
    await s.sql`DELETE FROM core.identity_steps`;
    const [p1, p2] = [await project(), await project()];
    await ask(p1, AT);
    await ask(p2, AT + 1);
    // Each project's third slice is done.
    const slices = new Map<string, number>();
    let at = AT + 1_000;
    const { runner: r, calls } = runner(t, (request) => {
        const n = (slices.get(request.workspace) ?? 0) + 1;
        slices.set(request.workspace, n);
        return answer(n === 3);
    }, () => (at += 10));
    assert.equal(await r.pass(), 6);
    assert.deepEqual(calls.map((c) => c.workspace), [p1, p2, p1, p2, p1, p2], 'in turn');
    assert.ok(calls.every((c) => c.budgetMs === IDENTITY_SLICE_MS));
    for (const p of [p1, p2]) assert.deepEqual([(await stepOf(p)).requested, (await stepOf(p)).served], [1, 1]);
    assert.equal(await r.pass(), 0, 'nothing left due');
});

// @lesson -- red with the generations from before a deletion looked at once no step is due alone (identityRunner.ts, passOnce): while another project's step
// is resumed or asked again and again, they stay, and with them the classes and the name keys read off a deleted document.
test('the generations from before a deletion go between two slices of another project, whose step may never be done', async (t) => {
    await s.sql`DELETE FROM core.identity_steps`;
    const [deleted, busy] = [await project(), await project()];
    const generations = async () => (await s.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.identity_generations WHERE project_id = ${deleted}`)[0]!.n;
    const { runner: publishing } = runner(t, () => answer(true));
    for (let n = 0; n < 2; n += 1) {
        await ask(deleted);
        assert.equal(await publishing.pass(), 1);
    }
    await s.sql`UPDATE core.identity_steps SET deletion_ask = served WHERE project_id = ${deleted}`;
    await s.sql`UPDATE core.identity_generations SET published_at = published_at - ${RETIRED_AFTER_MS + 1_000}::pg_catalog.int8 * '1 millisecond'::pg_catalog.interval WHERE project_id = ${deleted}`;
    await ask(busy);
    const kept: number[] = [];
    let at = AT + 1_000;
    const { runner: r } = runner(t, async (_request, n) => { kept.push(await generations()); return answer(n === 3); }, () => (at += 10));
    assert.equal(await r.pass(), 3);
    assert.deepEqual(kept, [2, 1, 1], 'gone by the second slice');
});

// @lesson -- red with the generations from before a deletion looked for at each pass, due or not (identityRunner.ts, arm): every wake cost a transaction more.
test('a pass with nothing due reads the queue twice, its claim and the next instant due, and opens no transaction', async (t) => {
    await s.sql`DELETE FROM core.identity_steps`;
    const { database, statements } = counted();
    let transactions = 0;
    const db = new Proxy(database.db, { get: (target, key, receiver) => { if (key === 'transaction') transactions += 1; return Reflect.get(target, key, receiver) as unknown; } });
    const { runner: r } = runner(t, () => answer(true), () => AT + 1_000, { db } as DatabaseHandle);
    await r.pass();
    const before = statements();
    assert.equal(await r.pass(), 0);
    assert.deepEqual([statements() - before, transactions], [2, 0]);
});

// @lesson -- red with the next instant due read with a parameter, the runner's clock or a constant (identitySteps.ts, nextStepDue): the client asks the types of a
// statement's parameters before it sends them, a round trip more at every pass of every worker.
test('a whole pass with nothing due, its timer armed, costs two statements and three round trips: its claim\'s two, and one for the next instant due, whether generations wait to go or none do', async (t) => {
    await s.sql`DELETE FROM core.identity_steps`;
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const relay = await heldRelay(url.toString());
    t.after(() => relay.close());
    const database = connectDatabase(relay.url, { max: 1 });
    t.after(() => database.close());
    // A lease longer than the generations' wait, so that the timer armed is that wait's and not the runtime's read again.
    const { runner: r } = runner(t, () => answer(true), () => AT + 1_000, database, runtimeOf, 2 * RETIRED_AFTER_MS);
    const cost = async () => {
        const before = relay.counts();
        assert.equal(await r.pass(), 0);
        const after = relay.counts();
        return [after.roundTrips - before.roundTrips, after.connections - before.connections];
    };
    await r.pass();
    const idle = await cost();
    const waiting = await project();
    await ask(waiting);
    const { runner: publishing } = runner(t, () => answer(true));
    assert.equal(await publishing.pass(), 1);
    await s.sql`UPDATE core.identity_steps SET deletion_ask = served WHERE project_id = ${waiting}`;
    const timers = await wakes(t, async () => { assert.deepEqual([idle, await cost()], [[3, 0], [3, 0]]); });
    assert.ok(timers.length === 1 && timers[0]! > RETIRED_AFTER_MS - 60_000 && timers[0]! <= RETIRED_AFTER_MS, `the control: the generations' wait armed, ${timers.join()} ms`);
});

// @lesson -- red with the timer a suite gives left unused, one left armed beside the next, or one a close leaves armed (identityRunner.ts, arm, close).
test('a runner given a timer arms it alone, for the next step due, the one before it disarmed, and disarms it as it closes', async (t) => {
    await s.sql`DELETE FROM core.identity_steps`;
    await ask(await project(), AT + 60_000);
    const [delays, armed]: [number[], Set<number>] = [[], new Set()];
    const made = createIdentityRunner({
        database: { db: s.db } as DatabaseHandle, now: () => AT, masker: { identityStep: () => assert.fail('no step is due'), identityStage: () => assert.fail('no step is due'), identityRuntime: runtimeOf },
        timer: (ms) => {
            const n = delays.push(ms);
            armed.add(n);
            return () => { armed.delete(n); };
        },
    });
    t.after(() => made.close());
    const machine = await wakes(t, async () => { assert.deepEqual([await made.pass(), await made.pass()], [0, 0]); });
    assert.deepEqual([delays, armed.size, machine], [[60_000, 60_000], 1, []]);
    await made.close();
    assert.equal(armed.size, 0, 'disarmed by the close');
});

// @lesson -- red with a retirement that fails looked at again at once (identityRunner.ts, arm): a statement past its bound ran again ten times a second.
test('the generations from before a deletion that cannot be deleted are looked at again after the first pause, the steps\' slices run meanwhile', async (t) => {
    await s.sql`DELETE FROM core.identity_steps`;
    const [stuck, other] = [await project(), await project()];
    const { runner: r } = runner(t, () => answer(true));
    for (let n = 0; n < 2; n += 1) {
        await ask(stuck);
        assert.equal(await r.pass(), 1);
    }
    await s.sql`UPDATE core.identity_steps SET deletion_ask = served WHERE project_id = ${stuck}`;
    await s.sql`UPDATE core.identity_generations SET published_at = published_at - ${RETIRED_AFTER_MS + 1_000}::pg_catalog.int8 * '1 millisecond'::pg_catalog.interval WHERE project_id = ${stuck}`;
    await s.sql.unsafe(`CREATE FUNCTION core.lesson_kept() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF OLD.project_id = '${stuck}' THEN RAISE EXCEPTION 'TEST bound' USING ERRCODE = '57014'; END IF; RETURN OLD; END $$;
        CREATE TRIGGER lesson_kept BEFORE DELETE ON core.identity_generations FOR EACH ROW EXECUTE FUNCTION core.lesson_kept()`);
    t.after(() => s.sql.unsafe('DROP TRIGGER IF EXISTS lesson_kept ON core.identity_generations; DROP FUNCTION IF EXISTS core.lesson_kept()'));
    await ask(other);
    let ran = -1;
    assert.deepEqual(await wakes(t, async () => { ran = await r.pass(); }), [IDENTITY_PAUSE_MS.first]);
    assert.deepEqual([ran, (await stepOf(other)).served], [1, 1]);
});

test('a slice that fails is let go with its code, paused, the pause doubling with each failure in a row; past it the step is taken again', async (t) => {
    await s.sql`DELETE FROM core.identity_steps`;
    const p = await project();
    await ask(p);
    let at = AT + 1_000;
    const failures = [new MaskerUnavailable(), new MaskerRefused('judge_unavailable'), new MaskerRefused('material_unauthentic')];
    const { runner: r } = runner(t, (_request, n) => {
        if (n <= failures.length) throw failures[n - 1];
        return answer(true);
    }, () => at);
    const seen: Array<[number, string | null, number]> = [];
    for (let k = 0; k < failures.length; k++) {
        assert.equal(await r.pass(), 1);
        const step = await stepOf(p);
        seen.push([step.attempts, step.last_failure, step.available - at]);
        at = step.available;
    }
    assert.deepEqual(seen, [[1, 'masker_unavailable', IDENTITY_PAUSE_MS.first], [2, 'judge_unavailable', 2 * IDENTITY_PAUSE_MS.first], [3, 'masker_refused', 4 * IDENTITY_PAUSE_MS.first]]);
    assert.equal(await r.pass(), 1);
    assert.deepEqual([(await stepOf(p)).attempts, (await stepOf(p)).last_failure, (await stepOf(p)).served], [0, null, 1], 'published, its failures cleared');
});

/** A call the masker took and never answers, its node gone after it read it: ended by its signal alone, as the channel ends a call aborted. */
const unanswered = (signal: AbortSignal): Promise<never> => new Promise<never>((_resolve, reject) => {
    if (signal.aborted) reject(new MaskerUnavailable());
    else signal.addEventListener('abort', () => reject(new MaskerUnavailable()), { once: true });
});

/** A project whose step is asked, its inputs twelve rows of its archive, some 200 bytes each: sent in parts of 900 bytes. */
async function inParts(): Promise<string> {
    const p = await project();
    for (let k = 1; k <= 12; k += 1) await s.sql`INSERT INTO core.identity_judgments (project_id, key, sealed) VALUES (${p}, ${k.toString(16).padStart(64, '0')}, ${Buffer.alloc(93, k)})`;
    await ask(p);
    return p;
}

/** Where a slice's masker goes silent: its lease's registration, the second part of its inputs, or its call. */
const STOPS = ['the first part', 'a later part', 'the call'] as const;
type Stop = typeof STOPS[number];

/** The suite's bounds of a call that hands the masker a part, and of any other call. */
const [STAGE_MS, CALL_MS] = [150, 250];

/** A masker silent at `stop()`, answering every other call at once: each call's budget recorded, and the reason the silent one ended with. */
function silentAt(stop: () => Stop | null) {
    const budgets = new Set<string>();
    const ended: Array<readonly [Stop, string]> = [];
    let heard!: () => void;
    const inFlight = new Promise<void>((resolve) => { heard = resolve; });
    const silent = (at: Stop, signal: AbortSignal): Promise<never> => {
        signal.addEventListener('abort', () => { ended.push([at, (signal.reason as Error).name]); }, { once: true });
        heard();
        return unanswered(signal);
    };
    const masker: IdentityRunnerOptions['masker'] = {
        identityStage: async (part, signal, _traceId, budgetMs) => {
            budgets.add(`stage ${budgetMs}`);
            const at = part.part === 0 ? 'the first part' : part.part === 2 ? 'a later part' : null;
            return at !== null && at === stop() ? silent(at, signal) : { held: part.part };
        },
        identityStep: async (_request, signal, _traceId, budgetMs) => {
            budgets.add(`step ${budgetMs}`);
            return stop() === 'the call' ? silent('the call', signal) : answer(true);
        },
        identityRuntime: async (_request, _signal, _traceId, budgetMs) => {
            budgets.add(`runtime ${budgetMs}`);
            return { fingerprint: RUNTIME };
        },
    };
    return { masker, budgets, ended, inFlight };
}

// @lesson -- red with a call of a slice that the runner's end alone ends (identityRunner.ts, bounded, createIdentityRunner): a masker that takes the slice's first
// part, a later part or its call and never answers, its node gone after it read it, holds the pass for good, the step leased with no failure on it.
test('a masker that takes a slice\'s first part, a later part or its call and never answers ends the slice at that call\'s bound as masker_unavailable, put off for its pause and taken again at it', async (t) => {
    await s.sql`DELETE FROM core.identity_steps`;
    const p = await inParts();
    let [stop, at]: [Stop | null, number] = [null, AT + 1_000];
    const { masker, budgets, ended } = silentAt(() => stop);
    const made = createIdentityRunner({ database: { db: s.db } as DatabaseHandle, masker, now: () => at, timer: () => () => {}, partBytes: 900, stageMs: STAGE_MS, callMs: CALL_MS });
    t.after(() => made.close());
    for (const [k, silent] of STOPS.entries()) {
        stop = silent;
        assert.equal(await within(made.pass(), 10_000, null), 1, `the pass settles, the masker silent at ${silent}`);
        const step = await stepOf(p);
        assert.deepEqual([step.attempts, step.last_failure, step.available - at], [k + 1, 'masker_unavailable', IDENTITY_PAUSE_MS.first * 2 ** k], `${silent}: put off for its pause`);
        at = step.available - 1;
        assert.equal(await made.pass(), 0, `${silent}: not taken again before its pause`);
        at = step.available;
    }
    stop = null;
    assert.equal(await made.pass(), 1);
    assert.deepEqual(ended, STOPS.map((silent) => [silent, 'TimeoutError']), 'each ended at its bound');
    assert.deepEqual(budgets, new Set([`stage ${STAGE_MS}`, `step ${CALL_MS}`, `runtime ${CALL_MS}`]), 'each call given its bound as its budget');
    const published = await stepOf(p);
    assert.deepEqual([published.served, published.attempts, published.last_failure], [1, 0, null], 'answering, the step publishes');
});

// @lesson -- red with a call of a slice that its bound alone ends (identityRunner.ts, bounded): a runner closed while the masker holds that call waits for its
// bound, and the worker's stop with it.
test('a runner closed while the masker holds a slice\'s first part, a later part or its call ends that call at once, before its bound, and counts no failure of the slice', async (t) => {
    for (const silent of STOPS) {
        await s.sql`DELETE FROM core.identity_steps`;
        const p = await inParts();
        const { masker, ended, inFlight } = silentAt(() => silent);
        const made = createIdentityRunner({ database: { db: s.db } as DatabaseHandle, masker, now: () => AT + 1_000, timer: () => () => {}, partBytes: 900 });
        t.after(() => made.close());
        const passing = made.pass();
        await inFlight;
        await made.close();
        assert.deepEqual([await passing, ended], [1, [[silent, 'AbortError']]], `${silent}: ended by the runner's end`);
        const step = await stepOf(p);
        assert.deepEqual([step.attempts, step.last_failure], [0, null], `${silent}: no failure of the slice`);
    }
});

test('a runner that listens is woken by an ask\'s notification, at its statement\'s commit, and runs the step', async (t) => {
    await s.sql`DELETE FROM core.identity_steps`;
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const listening = connectDatabase(url.toString(), { max: 2 });
    t.after(() => listening.close());
    let served!: () => void;
    const ran = new Promise<void>((resolve) => { served = resolve; });
    const { runner: r } = runner(t, () => { served(); return answer(true); }, () => AT + 1_000, listening);
    await r.start();
    const p = await project();
    await ask(p);
    await ran;
    await r.close();
    assert.equal((await stepOf(p)).served, 1);
});

test('a step whose inputs pass a part is sent in parts the masker holds before its call, which names them and carries none; end to end they are its inputs', async (t) => {
    await s.sql`DELETE FROM core.identity_steps`;
    const p = await project();
    for (let k = 1; k <= 12; k += 1) await s.sql`INSERT INTO core.identity_judgments (project_id, key, sealed) VALUES (${p}, ${k.toString(16).padStart(64, '0')}, ${Buffer.alloc(93, k)})`;
    await ask(p);
    const staged: IdentityStageRequest[] = [];
    let called: IdentityStepRequest | null = null;
    const made = createIdentityRunner({
        database: { db: s.db } as DatabaseHandle, now: () => AT + 1_000, partBytes: 900,
        masker: {
            identityStage: async (part) => { staged.push(part); return { held: staged.length }; },
            identityStep: async (request) => { called = request; return answer(true); }, identityRuntime: runtimeOf,
        },
    });
    t.after(() => made.close());
    assert.equal(await made.pass(), 1);
    const call = called as IdentityStepRequest | null;
    const [lease, ...parts] = staged;
    assert.deepEqual([lease?.part, lease?.slice, lease?.judgments.length], [0, call?.staged.slice, 0], 'its lease registered first, carrying nothing');
    staged.splice(0, 1);
    assert.ok(parts.length >= 3, 'twelve rows of some 200 bytes in parts of 900');
    assert.deepEqual(staged.map((x) => x.part), staged.map((_, k) => k + 1));
    assert.ok(staged.every((x) => x.workspace === p && x.slice === call?.staged?.slice && Buffer.byteLength(JSON.stringify(x), 'utf8') <= 900));
    assert.deepEqual([call?.staged?.parts, call?.judgments.length, call?.documents.length], [staged.length, 0, 0], 'the call names its parts and carries no list');
    const keys = (await s.sql<Array<{ key: string }>>`SELECT key FROM core.identity_judgments WHERE project_id = ${p} ORDER BY key`).map((r) => r.key);
    assert.deepEqual(staged.flatMap((x) => x.judgments.map((r) => r.key)), keys, 'the parts\' rows end to end, each once, in order');
    assert.equal((await stepOf(p)).served, 1, 'published');
});

test('a slice whose read an erasure overtakes while its parts are sent sends no part more nor its call, and is put back at once: the next reads again and publishes', async (t) => {
    await s.sql`DELETE FROM core.identity_steps`;
    const p = await project();
    for (let k = 1; k <= 12; k += 1) await s.sql`INSERT INTO core.identity_judgments (project_id, key, sealed) VALUES (${p}, ${k.toString(16).padStart(64, '0')}, ${Buffer.alloc(93, k)})`;
    await ask(p);
    const staged: IdentityStageRequest[] = [];
    const calls: IdentityStepRequest[] = [];
    const made = createIdentityRunner({
        database: { db: s.db } as DatabaseHandle, now: () => AT + 1_000, partBytes: 900,
        masker: {
            identityStage: async (part) => {
                if (part.part === 0) return { held: 0 };
                staged.push(part);
                // Her erasure commits while the first part is held.
                if (staged.length === 1) await s.sql`UPDATE core.erasure_marks SET mark = mark + 1 WHERE project_id = ${p}`;
                return { held: staged.length };
            },
            identityStep: async (request) => { calls.push(request); return answer(true); }, identityRuntime: runtimeOf,
        },
    });
    t.after(() => made.close());
    assert.equal(await made.pass(), 2);
    const first = staged[0]!.slice;
    assert.equal(staged.filter((x) => x.slice === first).length, 1, 'no part after the erasure');
    assert.deepEqual(calls.map((c) => c.staged?.slice === first), [false], 'its call never sent; the next slice\'s alone');
    const step = await stepOf(p);
    assert.deepEqual([step.served, step.attempts, step.last_failure], [1, 0, null]);
});

// @lesson -- red with the lease taken once at the claim (identityRunner.ts; repositories/identitySteps.ts, leaseAgain): a slice whose parts
// outlast its lease is taken by another runner while it still sends them; red with a lease another runner took read as held: the slice
// sends its parts and its call for a step no longer its own; red with no count before the call of a slice of no part whose read outlasts
// the lease: another runner takes the step while its call works.
test('@lesson a slice\'s lease is counted again before each part it sends and before its call, a slice of no part\'s where its claim\'s lease leaves that call no room: no other runner takes a slice that works past its first lease, and one whose step another took sends no part more nor its call', async (t) => {
    await s.sql`DELETE FROM core.identity_steps`;
    const p = await project();
    for (let k = 1; k <= 12; k += 1) await s.sql`INSERT INTO core.identity_judgments (project_id, key, sealed) VALUES (${p}, ${k.toString(16).padStart(64, '0')}, ${Buffer.alloc(93, k)})`;
    await ask(p);
    const LEASE = 10_000;
    // A part's bound, a call's and its write's, within the lease.
    const BOUNDS = { stageMs: 1_000, callMs: 2_000, closeMs: 1_000 };
    let at = AT + 1_000;
    // Another runner looks for the step while each part and the call are held, three quarters of a lease after the last.
    const others: boolean[] = [];
    const later = async () => { at += LEASE * 0.75; others.push((await claimIdentityStep(s.db, at, LEASE)) !== null); };
    const staged: IdentityStageRequest[] = [];
    const made = createIdentityRunner({
        database: { db: s.db } as DatabaseHandle, now: () => at, partBytes: 900, leaseMs: LEASE, ...BOUNDS,
        masker: {
            identityStage: async (part) => { if (part.part > 0) staged.push(part); await later(); return { held: staged.length }; },
            identityStep: async () => { await later(); return answer(true); }, identityRuntime: runtimeOf,
        },
    });
    t.after(() => made.close());
    assert.equal(await made.pass(), 1);
    assert.ok(staged.length >= 3 && others.length === staged.length + 2, 'the control: parts and a call past the first lease, each looked for');
    assert.deepEqual(others, others.map(() => false), 'no other runner takes the slice while it works');
    assert.equal((await stepOf(p)).served, 1, 'its work published');
    // A step another runner took meanwhile: the slice stops at its next part.
    await ask(p, at);
    const [sent, calls] = [[] as IdentityStageRequest[], [] as IdentityStepRequest[]];
    const taken = createIdentityRunner({
        database: { db: s.db } as DatabaseHandle, now: () => at, partBytes: 900, leaseMs: LEASE, ...BOUNDS,
        masker: {
            identityStage: async (part) => {
                if (part.part === 0) return { held: 0 };
                sent.push(part);
                if (sent.length === 1) await s.sql`UPDATE core.identity_steps SET lease_id = pg_catalog.gen_random_uuid() WHERE project_id = ${p}`;
                return { held: sent.length };
            },
            identityStep: async (request) => { calls.push(request); return answer(true); }, identityRuntime: runtimeOf,
        },
    });
    t.after(() => taken.close());
    await taken.pass();
    assert.deepEqual([sent.length, calls.length], [1, 0], 'no part after the one it sent, and no call');
    // A slice of no part, its registration and its call each three quarters of a lease long: its lease counted again before its call.
    await s.sql`DELETE FROM core.identity_steps`;
    const q = await project();
    await ask(q, at);
    const [looked, parts] = [[] as boolean[], [] as number[]];
    const look = async () => { at += LEASE * 0.75; looked.push((await claimIdentityStep(s.db, at, LEASE)) !== null); };
    const none = createIdentityRunner({
        database: { db: s.db } as DatabaseHandle, now: () => at, partBytes: 900, leaseMs: LEASE, ...BOUNDS,
        masker: { identityStage: async (part) => { parts.push(part.part); await look(); return { held: 0 }; }, identityStep: async () => { await look(); return answer(true); },
            identityRuntime: runtimeOf },
    });
    t.after(() => none.close());
    assert.equal(await none.pass(), 1);
    assert.deepEqual([parts, looked], [[0], [false, false]], 'its registration alone staged; no other runner takes it');
});

/** The statement renewing a slice's lease (identitySteps.ts, leaseAgain), by what it writes. */
const RENEWAL = 'SET lease_expires_at';

// @lesson -- red with a renewal's reply read whenever it comes (identityRunner.ts, renewed): a reply past a lease, the slice calls the masker
// on a lease another runner may take; red with it waited for unbounded: one that never comes holds the slice; red with a renewal counting a
// lease alone, or less what follows: the call outlasts it, or a call's bound past the lease ends every slice; red with a late slice put back
// with no pause: its pass takes it again; red with a slice of no part renewed whatever its claim's lease covers: a statement more.
test('@lesson a renewal counts the lease past what follows its reply, the part or the call and its write, and waits for that reply a lease at the most: one later, or none, ends the slice there, no part nor call sent, its step let go as its lease lost; a slice of no part its claim\'s lease covers renews nothing', async (t) => {
    const LEASE = 10_000;
    const BOUNDS = { stageMs: 1_000, callMs: 2_000, closeMs: 1_000 };
    let at = AT + 1_000;
    // Each renewal's answer handed back on the clock `late` past its sending from the slice's `nth` on; its registration `taking` long; its
    // call checked against the lease the database holds then, which must outlast it and its write.
    const slice = async (parts: boolean, late: number, nth = 1, taking = 0, callMs = BOUNDS.callMs) => {
        await s.sql`DELETE FROM core.identity_steps`;
        await s.sql`DELETE FROM core.identity_judgments`;
        const p = await project();
        if (parts) for (let k = 1; k <= 12; k += 1) await s.sql`INSERT INTO core.identity_judgments (project_id, key, sealed) VALUES (${p}, ${k.toString(16).padStart(64, '0')}, ${Buffer.alloc(93, k)})`;
        await ask(p, at);
        let [renewals, covered] = [0, true];
        const [sent, calls] = [[] as number[], [] as number[]];
        const made = createIdentityRunner({
            database: { db: answersHeld(s.db, RENEWAL, async () => { renewals += 1; if (renewals >= nth) at += late; }) } as DatabaseHandle,
            now: () => at, partBytes: 900, leaseMs: LEASE, ...BOUNDS, callMs,
            masker: {
                identityStage: async (part) => { if (part.part === 0) at += taking; else sent.push(part.part); return { held: sent.length }; },
                identityStep: async () => {
                    calls.push(1);
                    const [row] = await s.sql<Array<{ until: Date }>>`SELECT lease_expires_at AS until FROM core.identity_steps WHERE project_id = ${p}`;
                    covered = covered && row!.until.getTime() >= at + callMs + BOUNDS.closeMs;
                    return answer(true);
                },
                identityRuntime: runtimeOf,
            },
        });
        t.after(() => made.close());
        // A pass that takes its step again and again, as one let go with no pause, is closed at its bound and said so.
        if (await within(made.pass(), 10_000, 'working') === 'working') return made.close().then(() => 'still working');
        const free = (await s.sql<Array<{ free: boolean }>>`SELECT lease_id IS NULL AS free FROM core.identity_steps WHERE project_id = ${p}`)[0]!.free;
        const step = await stepOf(p);
        return { parts: sent.length, calls: calls.length, renewals, covered, free, served: step.served, failure: step.last_failure };
    };
    const need = BOUNDS.callMs + BOUNDS.closeMs;
    const served = { covered: true, free: true, served: 1, failure: null };
    const lost = { calls: 0, covered: true, free: true, served: 0, failure: 'lease_lost' };
    assert.deepEqual(await slice(false, 0), { parts: 0, calls: 1, renewals: 0, ...served }, 'no part, its claim\'s lease covering its call: no renewal');
    const spent = LEASE - need + 1;
    assert.deepEqual(await slice(false, LEASE + 1, 1, spent), { parts: 0, renewals: 1, ...lost }, 'no part, its registration past the claim\'s room: the reply past a lease');
    assert.deepEqual(await slice(false, LEASE, 1, spent), { parts: 0, calls: 1, renewals: 1, ...served }, 'the control: the reply a lease after it, the call covered');
    assert.deepEqual(await slice(false, 0, 1, 0, LEASE), { parts: 0, calls: 1, renewals: 1, ...served }, 'a call\'s bound past the lease, counted again past it');
    const many = await slice(true, 0);
    assert.ok(typeof many !== 'string' && many.parts >= 3 && many.calls === 1 && many.covered, 'the control: a slice of parts, each renewal on time');
    assert.deepEqual(await slice(true, LEASE + 1, many.parts + 1), { parts: many.parts, renewals: many.parts + 1, ...lost }, 'its parts sent, the reply before its call past a lease');
    assert.deepEqual(await slice(true, LEASE + 1), { parts: 0, renewals: 1, ...lost }, 'the reply before its first part past a lease');
    assert.deepEqual(await slice(true, LEASE), { parts: many.parts, calls: 1, renewals: many.parts + 1, ...served }, 'the control: each reply a lease after it');
    // A reply that never comes, in real time: the slice ends a lease after it, and its step is another runner's to take after its pause.
    await s.sql`DELETE FROM core.identity_steps`;
    const q = await project();
    for (let k = 1; k <= 12; k += 1) await s.sql`INSERT INTO core.identity_judgments (project_id, key, sealed) VALUES (${q}, ${k.toString(16).padStart(64, '0')}, ${Buffer.alloc(93, k)})`;
    await ask(q, at);
    const ROOM = { leaseMs: 900, stageMs: 100, callMs: 200, closeMs: 100 };
    // Every reply held until the lesson ends, then each given back at once, so that its runner closes whatever it came to.
    const held: Array<() => void> = [];
    let ended = false;
    const [staged, calls] = [[] as number[], [] as number[]];
    const started = Date.now();
    const stuck = createIdentityRunner({
        database: { db: answersHeld(s.db, RENEWAL, () => (ended ? Promise.resolve() : new Promise<void>((resolve) => { held.push(() => resolve()); }))) } as DatabaseHandle,
        now: () => at, partBytes: 900, ...ROOM,
        masker: { identityStage: async (part) => { if (part.part > 0) staged.push(part.part); return { held: staged.length }; },
            identityStep: async () => { calls.push(1); return answer(true); }, identityRuntime: runtimeOf },
    });
    t.after(() => { ended = true; for (const go of held) go(); return stuck.close(); });
    const came = await within(stuck.pass().then(() => 'ended'), 3_000, 'waiting');
    const waited = Date.now() - started;
    assert.deepEqual([came, staged.length, calls.length, held.length], ['ended', 0, 0, 1], 'the slice ended, no part nor call, the renewal still unanswered');
    assert.ok(waited >= ROOM.leaseMs - 50 && waited < ROOM.leaseMs + 600, `the slice ended a lease after its renewal: ${waited} ms`);
    assert.deepEqual([(await stepOf(q)).last_failure, await claimIdentityStep(s.db, at + IDENTITY_PAUSE_MS.first, LEASE) !== null], ['lease_lost', true],
        'let go, another runner takes the step after its pause');
});

test('a part whose lease the masker no longer holds is put back at once where an erasure\'s or a deletion\'s forget may have put it down -- an erasure\'s still to come at the claim, once at its mark, whichever step comes before it since the mark last moved, or its commit between the claim and the read; a deletion\'s whose ask the claim serves --, and a failure where none may have', async (t) => {
    // @lesson -- an erasure's forget comes after its commit, and put down the lease of a slice whose read came after that commit: the mark
    // had not moved since that read, and the runner took the refusal for a failure, the step paused. No step moves the mark past her
    // identities' own, the account's and the Spaces', which may wait for minutes, among them; a forget before that one is none of an erasure's.
    // And red with a deletion's forget, told after the commit that asked the step, taken for a failure (identitySteps.ts, claimIdentityStep).
    const seen: Array<[string, number, number, number, string | null]> = [];
    const cases = [['forget', 'first'], ['forget', 'every'], ['account', 'first'], ['lexicons', 'first'], ['dictionaries', 'first'], ['registry', 'first'], ['committed after the claim', 'first'], ['none', 'first'],
        ['a deletion\'s ask unserved', 'first'], ['a deletion\'s ask served', 'first']] as const;
    for (const [erasure, refused] of cases) {
        await s.sql`DELETE FROM core.identity_steps`;
        const p = await project();
        for (let k = 1; k <= 12; k += 1) await s.sql`INSERT INTO core.identity_judgments (project_id, key, sealed) VALUES (${p}, ${k.toString(16).padStart(64, '0')}, ${Buffer.alloc(93, k)})`;
        // An erasure of the project, the step named its next.
        if (!['committed after the claim', 'none', 'a deletion\'s ask unserved', 'a deletion\'s ask served'].includes(erasure)) await erasureAt(p, 'a', erasure as typeof ERASURE_STEPS[number]);
        await ask(p);
        // A deletion's ask, as a deletion's last statement writes it: the step's ask the deletion's; or one a slice served, another asked after it.
        if (erasure === 'a deletion\'s ask unserved') await s.sql`UPDATE core.identity_steps SET deletion_ask = requested WHERE project_id = ${p}`;
        if (erasure === 'a deletion\'s ask served') {
            await s.sql`UPDATE core.identity_steps SET requested = requested + 1, served = served + 1, deletion_ask = served + 1 WHERE project_id = ${p}`;
        }
        const leases: string[] = [];
        const made = createIdentityRunner({
            database: { db: s.db } as DatabaseHandle, now: () => AT + 1_000, partBytes: 900,
            masker: {
                identityStage: async (part) => {
                    if (part.part === 0) {
                        leases.push(part.slice);
                        // Her erasure commits once the first slice's lease is registered, before its read.
                        if (erasure === 'committed after the claim' && leases.length === 1) await s.sql`UPDATE core.erasure_marks SET mark = mark + 1 WHERE project_id = ${p}`;
                        return { held: 0 };
                    }
                    // The first slice's lease put down after its read, as a forget puts it down; or every slice's, as a masker that holds none.
                    if (refused === 'every' || part.slice === leases[0]) throw new MaskerRefused('step_parts_missing');
                    return { held: part.part };
                },
                identityStep: async () => answer(true), identityRuntime: runtimeOf,
            },
        });
        t.after(() => made.close());
        const slices = await made.pass();
        const step = await stepOf(p);
        seen.push([`${erasure}, ${refused} refused`, slices, step.served, step.attempts, step.last_failure]);
    }
    assert.deepEqual(seen, [
        ['forget, first refused', 2, 1, 0, null], ['forget, every refused', 2, 0, 1, 'masker_refused'], ['account, first refused', 2, 1, 0, null],
        ['lexicons, first refused', 2, 1, 0, null], ['dictionaries, first refused', 2, 1, 0, null], ['registry, first refused', 1, 0, 1, 'masker_refused'],
        ['committed after the claim, first refused', 2, 1, 0, null], ['none, first refused', 1, 0, 1, 'masker_refused'],
        ['a deletion\'s ask unserved, first refused', 2, 1, 0, null], ['a deletion\'s ask served, first refused', 1, 1, 1, 'masker_refused'],
    ], 'put back at once, and computed again by the next slice, where an erasure\'s or a deletion\'s forget may have put the lease down, once at its mark; else a failure');
});

test('two claims within one erasure\'s forget put one slice back at once, the other and each refused after it a failure; a later mark puts one back again; a slice served lets the credit go, and the next refused within that forget is put back at once', async (t) => {
    // @lesson -- red with the credit kept past the end of its slice (identityRunner.ts, forgetTaken): a long-lived runner holds an entry
    // for every project it ever put a slice back for at an erasure's forget, never let go.
    await s.sql`DELETE FROM core.identity_steps`;
    const p = await project();
    for (let k = 1; k <= 12; k += 1) await s.sql`INSERT INTO core.identity_judgments (project_id, key, sealed) VALUES (${p}, ${k.toString(16).padStart(64, '0')}, ${Buffer.alloc(93, k)})`;
    // An erasure of the project whose mark has moved, its masker's forget its next step, the whole lesson long.
    await erasureAt(p, '1', 'forget');
    await ask(p);
    // Every slice's part refused, as a forget puts its lease down, but the fifth's and the seventh's, by the order of their leases.
    const leases: string[] = [];
    let at = AT + 1_000;
    const made = createIdentityRunner({
        database: { db: s.db } as DatabaseHandle, now: () => at, partBytes: 900,
        masker: {
            identityStage: async (part) => {
                if (part.part === 0) {
                    leases.push(part.slice);
                    return { held: 0 };
                }
                if (![5, 7].includes(leases.indexOf(part.slice) + 1)) throw new MaskerRefused('step_parts_missing');
                return { held: part.part };
            },
            identityStep: async () => answer(true), identityRuntime: runtimeOf,
        },
    });
    t.after(() => made.close());
    // A pass at the step's next instant, and what it came to: its slices, the ask served, the failures in a row and the last one's code.
    const seen: Array<[number, number, number, string | null]> = [];
    const passed = async () => {
        at = Math.max(at, (await stepOf(p)).available);
        const slices = await made.pass();
        const step = await stepOf(p);
        seen.push([slices, step.served, step.attempts, step.last_failure]);
    };
    await passed();
    await passed();
    // A later erasure: the mark moved again, its forget still to come.
    await s.sql`UPDATE core.erasure_marks SET mark = mark + 1 WHERE project_id = ${p}`;
    await erasureAt(p, '2', 'forget');
    await passed();
    await ask(p, at);
    await passed();
    assert.deepEqual(seen, [[2, 0, 1, 'masker_refused'], [1, 0, 2, 'masker_refused'], [2, 1, 0, null], [2, 2, 0, null]],
        'one put back at once and the next a failure, the slice after them a failure too; at the later mark one put back and the next served; then one put back again');
});

test('a step whose inputs pass what the masker holds is let go as too large, paused the longest, and the masker asked for none of them: counted before its read, or measured after it', async (t) => {
    await s.sql`DELETE FROM core.identity_steps`;
    const [counted, measured] = [await project(), await project()];
    // Its archive's two rows pass the bound before anything is read; the other's request, of no row, once it is read.
    for (let k = 1; k <= 2; k += 1) await s.sql`INSERT INTO core.identity_judgments (project_id, key, sealed) VALUES (${counted}, ${k.toString(16).padStart(64, '0')}, ${Buffer.alloc(93, k)})`;
    await ask(counted);
    await ask(measured);
    const at = AT + 1_000;
    const asked = async () => { throw new Error('TEST the masker asked'); };
    // Asked nothing but the lease's registration, which carries nothing of the project.
    const registered = async (part: IdentityStageRequest) => (part.part === 0 ? { held: 0 } : asked());
    const made = createIdentityRunner({
        database: { db: s.db } as DatabaseHandle, now: () => at, inputsBytes: 100, masker: { identityStep: asked, identityStage: registered, identityRuntime: runtimeOf },
    });
    t.after(() => made.close());
    assert.equal(await made.pass(), 2);
    for (const p of [counted, measured]) {
        const step = await stepOf(p);
        assert.deepEqual([step.attempts, step.last_failure, step.available - at, step.served], [1, 'too_large', IDENTITY_PAUSE_MS.most, 0], p);
    }
});

test('a slice whose inputs name more than STEP_NAMES_MOST names is not sent, as one past the bytes the masker holds; one of as many is', () => {
    // @lesson -- past some tens of thousands of names a step's heap passes the masker's and its work before its first pass, which no budget
    // cuts, its call's deadline: 2.9 GB and 7.1 s at 40,000 names on the Mac mini.
    const identity = (n: number) => ({ id: n.toString(16).padStart(16, '0'), type: 'PERSON' as const, space: 'space-names', value: 'AAAA', wraps: [] });
    const request = { workspace: 'prj-names', roots: [], documents: [], writes: [], passages: [], types: [], inputs: [], keys: [], judgments: [], proposals: [], budgetMs: 1, generation: 1 };
    const names = Array.from({ length: STEP_NAMES_MOST + 1 }, (_, n) => identity(n + 1));
    assert.equal(slicesCall({ ...request, identities: names }, 'lease-names', STEP_PART_BYTES, STEP_INPUTS_MOST_BYTES), null, 'one name more: not sent');
    const sent = slicesCall({ ...request, identities: names.slice(1) }, 'lease-names', STEP_PART_BYTES, STEP_INPUTS_MOST_BYTES);
    assert.equal(sent?.parts.flatMap((part) => part.identities).length, STEP_NAMES_MOST, 'as many: sent, in its parts');
});

test('a step due whose row an asker holds is looked at again every IDENTITY_LOOK_MS, never back to back, and taken once the asker commits', async (t) => {
    await s.sql`DELETE FROM core.identity_steps`;
    const p = await project();
    await ask(p);
    const db = counted();
    let ran = 0;
    const { runner: r } = runner(t, () => { ran += 1; return answer(true); }, () => AT + 1_000, db.database);
    let locked!: () => void;
    let commit!: () => void;
    const held = new Promise<void>((resolve) => { locked = resolve; });
    const committing = new Promise<void>((resolve) => { commit = resolve; });
    const asker = s.sql.begin(async (q) => {
        await q`UPDATE core.identity_steps SET requested = requested + 1 WHERE project_id = ${p}`;
        locked();
        await committing;
    });
    await held;
    assert.equal(await r.pass(), 0, 'the row held, nothing claimed');
    const before = db.statements();
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    const looked = db.statements() - before;
    commit();
    await asker;
    await until(() => ran > 0, 2_000);
    assert.ok(looked <= 2 * (1_000 / IDENTITY_LOOK_MS) + 2, `${looked} statements in a second`);
    assert.equal(ran, 1, 'taken once the asker committed');
});

test('a pass that fails before any slice, its database gone, looks again after the first pause and takes the step due', async (t) => {
    await s.sql`DELETE FROM core.identity_steps`;
    const p = await project();
    await ask(p);
    // The ask of the other runtimes' steps, the claim and the read of the next step due all refused: no timer is armed but the pause's.
    const db = counted(3);
    let ran = 0;
    const { runner: r } = runner(t, () => { ran += 1; return answer(true); }, () => AT + 1_000, db.database);
    await assert.rejects(r.pass());
    await until(async () => (await stepOf(p)).served > 0, IDENTITY_PAUSE_MS.first + 2_000);
    assert.deepEqual([ran, (await stepOf(p)).served], [1, 1]);
});

/** A project of its own, its newest generation computed under `runtime` (null: an operation's alone), its asks served; none, no generation. */
async function servedUnder(runtime: string | null | undefined): Promise<string> {
    const p = await project();
    if (runtime === undefined) return p;
    await s.sql`INSERT INTO core.identity_generations (project_id, generation, published_at, erasure_mark, runtime) VALUES (${p}, 1, ${new Date(AT)}, 0, ${runtime})`;
    await s.sql`INSERT INTO core.identity_steps (project_id, requested, served, available_at) VALUES (${p}, 1, 1, ${new Date(AT)})`;
    return p;
}

/** A project of no generation holding a name's identity, as a page masked before any step leaves it. */
async function holdingAName(): Promise<string> {
    const p = await servedUnder(undefined);
    const id = 'e'.repeat(16);
    await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${p}, ${id}, 'name', 'PERSON', ${id.repeat(4)})`;
    return p;
}

test('a runner started on a new runtime asks, once, a step of each project its runtime did not compute, and publishes it under its own', async (t) => {
    await s.sql`DELETE FROM core.identity_steps`;
    const [other, own, manual] = [await servedUnder('a'.repeat(64)), await servedUnder(RUNTIME), await servedUnder(null)];
    const [unpublished, empty, pending] = [await holdingAName(), await servedUnder(undefined), await servedUnder('a'.repeat(64))];
    await ask(pending);
    const { runner: r, calls } = runner(t, () => answer(true));
    assert.equal(await r.pass(), 4);
    assert.deepEqual(calls.map((c) => c.workspace).sort(), [other, manual, unpublished, pending].sort(),
        'another runtime\'s, the manual links\' alone and a project of a name and no generation; neither its own nor one of nothing');
    const newest = await s.sql<Array<{ runtime: string }>>`SELECT DISTINCT ON (project_id) runtime FROM core.identity_generations
        WHERE project_id IN ${s.sql([other, manual, unpublished])} ORDER BY project_id, generation DESC`;
    assert.deepEqual(newest.map((g) => g.runtime), [RUNTIME, RUNTIME, RUNTIME]);
    assert.equal(await r.pass(), 0, 'asked once: a pass after it asks nothing more');
    const steps = await s.sql<Array<{ project_id: string; requested: number }>>`SELECT project_id, requested::int FROM core.identity_steps
        WHERE project_id IN ${s.sql([other, own, manual, unpublished, empty, pending])} ORDER BY project_id`;
    assert.deepEqual(new Map(steps.map((x) => [x.project_id, x.requested])), new Map([[other, 2], [own, 1], [manual, 2], [unpublished, 1], [pending, 2]]),
        'a step asked and not served asked no more');
});

test('a runner\'s start asks the projects it owes a bounded number a statement, in the order of their ids, each asked once whatever the bound', async () => {
    await s.sql`DELETE FROM core.identity_steps`;
    const owed = [await servedUnder('a'.repeat(64)), await servedUnder(null), await holdingAName(), await servedUnder('a'.repeat(64)), await servedUnder('a'.repeat(64))];
    const [{ n }] = await s.sql<Array<{ n: number }>>`SELECT pg_catalog.count(*)::int AS n FROM core.projects`;
    const db = counted();
    const asked = await askStepsOfOtherRuntimes(db.database.db, RUNTIME, AT, 2);
    assert.equal(db.statements(), Math.floor(n / 2) + 1, 'two projects a statement, the last finding fewer or none');
    assert.ok(asked >= owed.length);
    const steps = await s.sql<Array<{ project_id: string; requested: number }>>`SELECT project_id, requested::int FROM core.identity_steps WHERE project_id IN ${s.sql(owed)}`;
    assert.deepEqual(new Map(steps.map((x) => [x.project_id, x.requested])), new Map(owed.map((p, i) => [p, i === 2 ? 1 : 2])));
    // Its projects go, their asks with them: no start after this one owes them.
    await s.sql`DELETE FROM core.projects WHERE project_id IN ${s.sql(owed)}`;
});

test('a runner\'s start waits for the masker to say the judge\'s runtime and resolves once the steps it owes are asked', async (t) => {
    await s.sql`DELETE FROM core.identity_steps`;
    const [other, own] = [await servedUnder('a'.repeat(64)), await servedUnder(RUNTIME)];
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const listening = connectDatabase(url.toString(), { max: 2 });
    t.after(() => listening.close());
    let release!: () => void;
    const said = new Promise<void>((resolve) => { release = resolve; });
    const { runner: r } = runner(t, () => answer(true), () => AT + 1_000, listening, async () => { await said; return { fingerprint: RUNTIME }; });
    let started = false;
    const starting = r.start().then(() => { started = true; });
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal(started, false, 'the start waits for the runtime');
    release();
    await starting;
    assert.deepEqual([(await stepOf(other)).requested, (await stepOf(own)).requested], [2, 1], 'asked when the start resolves, the other runtime\'s alone');
    await until(async () => (await stepOf(other)).served === 2, 5_000);
    await r.close();
    const [newest] = await s.sql<Array<{ runtime: string }>>`SELECT runtime FROM core.identity_generations WHERE project_id = ${other} ORDER BY generation DESC LIMIT 1`;
    assert.equal(newest!.runtime, RUNTIME);
});

test('a runner\'s start whose masker never says the runtime goes on at its deadline and listens; one closed while it waits listens to nothing', async (t) => {
    let listens = 0;
    const database = { db: s.db, listen: async () => { listens += 1; return { stop: async () => {} }; } } as unknown as DatabaseHandle;
    const masker = { identityStep: async () => answer(true), identityStage: async () => ({ held: 1 }), identityRuntime: (_request: unknown, signal: AbortSignal) => unanswered(signal) };
    const late = createIdentityRunner({ database, masker, now: () => AT + 1_000, callMs: 300 });
    t.after(() => late.close());
    const bounded = await within(late.start().then(() => true), 5_000, false);
    assert.deepEqual([bounded, listens], [true, 1], 'the start gone on past the runtime\'s deadline, and listening');
    const closed = createIdentityRunner({ database, masker, now: () => AT + 1_000 });
    const starting = closed.start();
    await closed.close();
    await starting;
    assert.equal(listens, 1, 'a runner closed while its start waited listens to nothing');
});

// @lesson -- red with the judge's runtime read once, at the runner's start (identityRunner.ts, wakeOthers, passOnce): the projects of the
// runtime before are asked a step within a lease's time of a masker started again on another, the worker running on.
test('a runner reads the judge\'s runtime again a lease\'s time after it last read it, idle or not, and asks a step of each project of the one before only where it changed', async (t) => {
    await s.sql`DELETE FROM core.identity_steps`;
    const before = await servedUnder(RUNTIME);
    let said = RUNTIME;
    let read = 0;
    let at = AT;
    const { database, statements } = counted();
    const delays: number[] = [];
    const made = createIdentityRunner({
        database: { ...database, listen: async () => ({ stop: async () => {} }) } as DatabaseHandle, now: () => at,
        masker: { identityStep: async () => answer(true), identityStage: async () => ({ held: 0 }), identityRuntime: async () => { read += 1; return { fingerprint: said }; } },
        timer: (ms) => { delays.push(ms); return () => {}; },
    });
    t.after(() => made.close());
    await made.start();
    // What the lessons before left asked, judged: then nothing is due.
    while (await made.pass() > 0);
    assert.deepEqual([read, delays.at(-1)], [1, IDENTITY_LEASE_MS], 'read at its start; idle, its timer armed a lease\'s time after');
    at += IDENTITY_LEASE_MS;
    const quiet = statements();
    assert.equal(await made.pass(), 0);
    assert.deepEqual([read, statements() - quiet, (await stepOf(before)).requested], [2, 2, 1], 'read again and the same: no step asked, nor its statement');
    // Its masker started again on another runtime: read within a lease's time, and the project of the one before asked a step.
    said = 'e'.repeat(64);
    at += IDENTITY_LEASE_MS - 1;
    assert.equal(await made.pass(), 0);
    assert.equal(read, 2, 'not before its time');
    at += 1;
    assert.ok(await made.pass() >= 1);
    assert.deepEqual([read, (await stepOf(before)).requested], [3, 2], 'read again, another: the project of the one before asked');
});

// @lesson -- red with a read of the judge's runtime that failed leaving the instant of the one before (identityRunner.ts, wakeOthers): a
// masker that stops answering is asked again at the first pause after the read that failed, never at each look.
test('a masker that stops saying the judge\'s runtime, after it said one, is asked again after the first pause, never at each look', async (t) => {
    await s.sql`DELETE FROM core.identity_steps`;
    let read = 0;
    let failing = false;
    let at = AT;
    const delays: number[] = [];
    const made = createIdentityRunner({
        database: { db: s.db, listen: async () => ({ stop: async () => {} }) } as unknown as DatabaseHandle, now: () => at,
        masker: { identityStep: async () => answer(true), identityStage: async () => ({ held: 0 }), identityRuntime: async () => {
            read += 1;
            if (failing) throw new MaskerRefused('judge_unavailable');
            return { fingerprint: RUNTIME };
        } },
        timer: (ms) => { delays.push(ms); return () => {}; },
    });
    t.after(() => made.close());
    await made.start();
    while (await made.pass() > 0);
    assert.equal(read, 1);
    failing = true;
    at += IDENTITY_LEASE_MS;
    assert.equal(await made.pass(), 0);
    assert.deepEqual([read, delays.at(-1)], [2, IDENTITY_PAUSE_MS.first], 'read and failed: armed the first pause after it');
    at += IDENTITY_PAUSE_MS.first - 1;
    assert.equal(await made.pass(), 0);
    assert.equal(read, 2, 'not before its pause');
    at += 1;
    failing = false;
    assert.equal(await made.pass(), 0);
    assert.deepEqual([read, delays.at(-1)], [3, IDENTITY_LEASE_MS], 'read again, and a lease\'s time after that');
});

// @lesson -- red with the judge's runtime asked again before the first pause after a first read that failed (identityRunner.ts, passOnce,
// askAt): a masker whose judge is down at the worker's start is asked at every wake, each notification a call.
test('a masker that cannot say the judge\'s runtime at the first read is asked again at the first pause -- not at 0 nor at 1,999 ms, whatever the wakes between -- and the steps are asked then', async (t) => {
    await s.sql`DELETE FROM core.identity_steps`;
    const other = await servedUnder('a'.repeat(64));
    let asked = 0;
    let at = AT + 1_000;
    const { runner: r, calls } = runner(t, () => answer(true), () => at, { db: s.db } as DatabaseHandle, async () => {
        asked += 1;
        if (asked === 1) throw new MaskerRefused('judge_unavailable');
        return { fingerprint: RUNTIME };
    });
    assert.deepEqual(await Promise.all([r.pass(), r.pass(), r.pass()]), [0, 0, 0], 'its runtime unknown, no step asked yet');
    assert.equal(asked, 1, 'three wakes at once at 0 ms: one read');
    at += IDENTITY_PAUSE_MS.first - 1;
    assert.deepEqual(await Promise.all([r.pass(), r.pass()]), [0, 0]);
    assert.equal(asked, 1, 'not at 1,999 ms');
    at += 1;
    assert.ok(await r.pass() >= 1);
    assert.deepEqual([asked, calls.map((c) => c.workspace)], [2, [other]], 'at 2,000 ms: read, and the steps of the runtime before asked');
});

// @lesson -- red with the judge's runtime read at a pass's start alone (identityRunner.ts, passOnce): a queue that stayed full kept a masker
// started again on another runtime unread past a lease's time.
test('a queue that stays full past a lease\'s time reads the judge\'s runtime again within the pass, at its deadline, never before', async (t) => {
    await s.sql`DELETE FROM core.identity_steps`;
    const [p1, p2] = [await project(), await project()];
    await ask(p1, AT);
    await ask(p2, AT + 1);
    const slices = new Map<string, number>();
    let at = AT + 1_000;
    const reads: number[] = [];
    const leaseMs = 1_000;
    // Its call and its write inside its claim's lease, so that no slice renews it: its reads alone are timed, on no clock but its own.
    const { runner: r } = runner(t, (request) => {
        const n = (slices.get(request.workspace) ?? 0) + 1;
        slices.set(request.workspace, n);
        at += 400;
        return answer(n === 3);
    }, () => at, { db: s.db } as DatabaseHandle, async () => { reads.push(at - AT); return { fingerprint: RUNTIME }; }, leaseMs, { callMs: 400, closeMs: 100 });
    assert.equal(await r.pass(), 6);
    assert.deepEqual(reads, [1_000, 2_200, 3_400], 'at the pass\'s start, then at the first slice a lease\'s time after each read');
});
