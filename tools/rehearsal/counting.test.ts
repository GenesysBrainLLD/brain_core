// The run's side of its counter (counting.ts), over a control of the lesson's own and a clock it turns, and over a real counter: a reading
// that is not one, lower than the one before, of another counter or of another run is never a count and halts the run; one lost is asked
// again while the counter would still wait; a call refused or failed halts it, also at a reading of the background's; and the end waits
// for no call to be pending, as long as one may last.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { DEFAULTS } from '../../packages/model-client/src/index.ts';
import { Halt, RunCounter, UnreadCounter, callsHold, controlAt, endHolds, follows, readingOf, spentBetween, type Control } from './counting.ts';
import { LEASE_MS, startCounter, type Counts } from './counter.ts';
import { LEAST } from './environment.ts';
import { brokenOf } from './checks.ts';

const CAPS = { model: 10, vectors: 10 };
const closed = (): Counts => ({
    counter: 'c1', started: '2026-12-17T10:00:00.000Z', run: null, state: 'closed', caps: { model: 120, vectors: 80 }, model: 0, vectors: 0,
    callers: { core: 0, masker: 0, release: 0 }, byFormat: {}, pending: 0, refused: { closed: 0, unread: 0, cap: 0, stopped: 0, no_model_path: 0 }, failed: [],
});
const open = (over: Partial<Counts> = {}): Counts => ({ ...closed(), run: 'r1', state: 'open', caps: CAPS, ...over });
const counted = (model: number, vectors: number, over: Partial<Counts> = {}): Counts =>
    open({ model, vectors, callers: { core: model - 1, masker: vectors, release: 1 }, byFormat: { search_answer: model - 1 }, ...over });

/** A control whose answers a lesson gives one by one, the last of them kept: a value, a status of its own, or a failure of the transport. */
function controlled(answers: ReadonlyArray<unknown>): { control: Control; asked: string[] } {
    const asked: string[] = [];
    const left = [...answers];
    const control: Control = async (route, body) => {
        asked.push(body === undefined ? route : `${route} ${JSON.stringify(body)}`);
        const next = left.length > 1 ? left.shift() : left[0];
        if (next instanceof Error) throw next;
        const given = next as { readonly status?: number; readonly body?: unknown };
        return given !== null && typeof given === 'object' && 'status' in given ? { status: given.status as number, body: given.body } : { status: 200, body: next };
    };
    return { control, asked };
}

/** Every turn of the process's that is due, taken. */
const turns = () => new Promise<void>((resolve) => { setImmediate(resolve); });

/** A clock a pause turns, from some way on; the background's pause ends where the lesson says, so that each lesson reads for itself. */
function clocked() {
    const at = { ms: 7_000 };
    const held: (() => void)[] = [];
    const pause = (ms: number, background?: boolean) => (background === true ? new Promise<void>((resolve) => { held.push(resolve); }) : Promise.resolve().then(() => { at.ms += ms; }));
    return { at, since: () => at.ms - 7_000, now: () => at.ms, pause, background: async () => { held.pop()?.(); await turns(); } };
}

const FAILED = { kind: 'vectors', caller: 'masker', status: 429, why: 'rate_limited' } as const;

const opened = async (answers: ReadonlyArray<unknown>) => {
    const halt = new Halt();
    const clock = clocked();
    const { control, asked } = controlled([closed(), open(), ...answers]);
    return { counter: await RunCounter.open(control, 'r1', CAPS, halt, clock), halt, clock, asked };
};

test('a reading is every member of its form: one missing, of another form or that adds up to nothing is no reading, and no zero', () => {
    assert.deepEqual(readingOf(counted(3, 2)), counted(3, 2));
    for (const none of [null, undefined, [], 'ok', 7, {}]) assert.throws(() => readingOf(none), UnreadCounter, JSON.stringify(none));
    for (const member of Object.keys(closed())) {
        const { [member as 'run']: _gone, ...without } = counted(3, 2);
        assert.throws(() => readingOf(without), UnreadCounter, `without ${member}`);
    }
    const wrong: ReadonlyArray<Partial<Record<keyof Counts, unknown>>> = [
        { model: '3' }, { model: -1 }, { model: 2.5 }, { vectors: null }, { pending: Number.NaN }, { state: 'running' }, { run: '' }, { started: 'today' }, { caps: { model: 10 } },
        { started: 2026 }, { caps: { vectors: 10 } }, { pending: '1' }, { pending: 0.5 },
        { callers: { core: 2, masker: 2 } }, { callers: { core: 9, masker: 2, release: 1 } }, { refused: { cap: 0 } }, { byFormat: { search_answer: 4 } }, { byFormat: { x: -1 } },
        { pending: 6 }, { failed: {} }, ...[{ kind: 'TEST' }, { caller: 'TEST' }, { status: '429' }, { why: '' }].map((of) => ({ failed: [{ ...FAILED, ...of }] })),
    ];
    for (const over of wrong) assert.throws(() => readingOf({ ...counted(3, 2), ...over }), UnreadCounter, JSON.stringify(over));
    for (const status of [429, null]) assert.equal(readingOf(counted(3, 2, { failed: [{ ...FAILED, status }] })).failed.length, 1, 'a call with no answer has no status');
});

test('a reading follows another only from the same counter, its start, its run and its caps, and with every count as many or more', () => {
    const before = counted(3, 2);
    assert.equal(follows(before, before), true);
    assert.equal(follows(before, counted(4, 2)), true);
    const others: ReadonlyArray<Counts> = [
        { ...before, counter: 'c2' }, { ...before, started: '2026-12-17T10:00:01.000Z' }, { ...before, run: 'r2' }, { ...before, caps: { model: 11, vectors: 10 } }, { ...before, caps: { model: 10, vectors: 11 } },
        { ...before, model: 2 }, { ...before, vectors: 1 }, { ...before, callers: { core: 1, masker: 2, release: 1 } }, { ...before, byFormat: {} },
    ];
    for (const after of others) assert.equal(follows(before, after), false, JSON.stringify(after));
    assert.equal(follows({ ...before, refused: { ...before.refused, cap: 1 } }, before), false);
    assert.equal(follows({ ...before, failed: [FAILED] }, before), false);
    assert.deepEqual(spentBetween(before, counted(5, 4)), { model: 2, vectors: 2, byFormat: { search_answer: 2 } });
    assert.deepEqual(spentBetween(before, counted(5, 4, { byFormat: { search_answer: 2, document_brief: 1 } })).byFormat, { document_brief: 1 }, 'a format first seen between them, and none of one not called again');
});

test('only a counter closed, fresh and not yet any run\'s is opened, and it must say it is open, for this run, under its caps', async () => {
    for (const found of [open(), { ...closed(), state: 'ended' }, { ...closed(), model: 1, callers: { core: 1, masker: 0, release: 0 } }, { ...closed(), refused: { ...closed().refused, closed: 1 } }, { ...closed(), failed: [FAILED] }, null]) {
        const { control, asked } = controlled([found, open()]);
        await assert.rejects(RunCounter.open(control, 'r1', CAPS, new Halt(), clocked()), UnreadCounter, JSON.stringify(found));
        assert.equal(asked.length, 1, 'and is not asked to open');
    }
    for (const answer of [{ status: 409, body: {} }, { ...open(), counter: 'c2' }, { ...open(), run: 'r2' }, { ...open(), state: 'ended' }, closed(), { ...open(), caps: { model: 11, vectors: 10 } }, { ...open(), caps: { model: 10, vectors: 11 } }, counted(1, 0), null]) {
        await assert.rejects(RunCounter.open(controlled([closed(), answer]).control, 'r1', CAPS, new Halt(), clocked()), UnreadCounter, JSON.stringify(answer));
    }
    await assert.rejects(RunCounter.open(controlled([closed(), { status: 409, body: open() }]).control, 'r1', CAPS, new Halt(), clocked()), { message: 'the counter did not open for the run: 409' });
    for (const [caps, said] of [[{ ...LEAST, model: LEAST.model - 1 }, `${LEAST.model - 1} model calls and ${LEAST.vectors} vector`], [{ ...LEAST, vectors: LEAST.vectors - 1 }, `${LEAST.model} model calls and ${LEAST.vectors - 1} vector`]] as const) {
        const { control, asked } = controlled([{ ...closed(), caps }, open()]);
        await assert.rejects(RunCounter.open(control, 'r1', CAPS, new Halt(), clocked()), (e: Error) => e instanceof UnreadCounter && e.message.startsWith(`the counter's own caps, ${said} requests, are under`));
        assert.deepEqual(asked, ['/counts'], 'one no run can end under is not opened');
    }
    assert.equal((await RunCounter.open(controlled([{ ...closed(), caps: LEAST }, open()]).control, 'r1', CAPS, new Halt(), clocked())).last.state, 'open', 'one under which a run just ends is');
    const { counter, halt, asked } = await opened([]);
    assert.deepEqual([counter.last.state, halt.why], ['open', null]);
    assert.deepEqual(asked, ['/counts', `/open ${JSON.stringify({ run: 'r1', caps: CAPS })}`]);
});

test('a reading lost is asked again while the counter would still wait for one, and halts the run past that', async () => {
    const lost = new TypeError('TEST the tunnel went');
    const again = await opened([lost, lost, counted(1, 0)]);
    assert.equal((await again.counter.reading()).model, 1);
    assert.equal(again.halt.why, null);
    const gone = await opened([lost]);
    const under = gone.halt.hold();
    await assert.rejects(gone.counter.reading(), UnreadCounter);
    assert.match(String(gone.halt.why), /^the counter could not be read for 15 s$/);
    assert.equal(gone.clock.since(), LEASE_MS, 'as long as the counter waits, and no longer');
    assert.equal(under.aborted, true, 'what is under way ends with it');
    assert.throws(() => gone.halt.hold(), /could not be read/);
    gone.halt.cleaning = true;
    assert.equal(gone.halt.hold().aborted, false, 'and the clean-up still calls');
    gone.halt.stop('TEST another reason');
    assert.match(String(gone.halt.why), /could not be read/, 'the first reason stays');
});

test('readings asked at once are taken one after another, each held against the one before', async () => {
    let under = 0;
    const answers = [counted(1, 0), counted(2, 0), counted(3, 0)];
    const { control } = controlled([closed(), open()]);
    const one: Control = async (route, body) => {
        if (!route.startsWith('/counts?')) return control(route, body);
        assert.equal(under++, 0, 'one at a time');
        await turns();
        under -= 1;
        return { status: 200, body: answers.shift() };
    };
    const counter = await RunCounter.open(one, 'r1', CAPS, new Halt(), clocked());
    assert.deepEqual((await Promise.all([counter.reading(), counter.reading(), counter.reading()])).map((c) => c.model), [1, 2, 3]);
});

test('between a step\'s own readings the background takes its, which halt the run too; it takes none after one that failed, nor after the end', async () => {
    const { counter, halt, asked, clock } = await opened([counted(1, 0), counted(2, 0, { failed: [FAILED] }), null]);
    await clock.background();
    assert.deepEqual([counter.last.model, halt.why], [1, null]);
    await clock.background();
    assert.match(String(halt.why), /failed masker vectors 429 rate_limited/);
    for (let n = 0; n < 3; n++) await clock.background();
    assert.equal(asked.length, 5, 'the third is none: no other is asked');
    const ended = await opened([counted(1, 1), counted(1, 1), counted(1, 1, { state: 'ended' })]);
    assert.equal((await ended.counter.end())?.state, 'ended');
    const then = ended.asked.length;
    for (let n = 0; n < 2; n++) await ended.clock.background();
    assert.equal(ended.asked.length, then);
});

test('a reading that is none, or of another counter, or lower, halts the run at once', async () => {
    for (const next of [null, { status: 502, body: null }, { ...counted(1, 0), model: '1' }, { ...open(), counter: 'c2' }, { ...open(), run: 'r2' }]) {
        const { counter, halt, clock } = await opened([next]);
        await assert.rejects(counter.reading(), UnreadCounter, JSON.stringify(next));
        assert.notEqual(halt.why, null);
        assert.equal(clock.since(), 0, 'no other reading is waited for');
    }
    const { counter, halt } = await opened([counted(3, 0), counted(2, 0)]);
    await counter.reading();
    await assert.rejects(counter.reading(), UnreadCounter);
    assert.match(String(halt.why), /counts fewer/);
});

test('a call refused at the counter, failed, or past a cap halts the run at the reading that shows it', async () => {
    for (const [next, seen] of [[counted(1, 1, { failed: [FAILED] }), /failed masker vectors 429 rate_limited/], [counted(1, 1, { refused: { ...closed().refused, unread: 1 } }), /refused unread 1/],
        [counted(11, 1), /11 of 10 model calls/]] as const) {
        const { counter, halt } = await opened([next]);
        await counter.reading();
        assert.match(String(halt.why), seen);
    }
});

test('the end waits for no call to be pending, ends the counter for good, and reads it once more', async () => {
    const { counter, asked, halt } = await opened([counted(2, 1, { pending: 1 }), counted(2, 1, { pending: 1 }), counted(2, 1), {}, counted(2, 1, { state: 'ended' })]);
    const last = await counter.end();
    assert.deepEqual(asked.slice(2), ['/counts?run=r1', '/counts?run=r1', '/counts?run=r1', '/end {"run":"r1"}', '/counts?run=r1']);
    assert.equal(last?.state, 'ended');
    assert.equal(halt.why, null);
    const unread = await opened([null]);
    assert.equal(await unread.counter.end(), null);
    const never = await opened([counted(1, 0, { pending: 1 })]);
    assert.equal((await never.counter.settled()).pending, 1);
    assert.ok(never.clock.since() > DEFAULTS.timeoutMs && never.clock.since() < DEFAULTS.timeoutMs + LEASE_MS, "as long as the product's own client waits for an answer");
});

test('the run\'s calls at its end: each condition alone turns them red, and no reading is red', () => {
    const last = counted(2, 1, { state: 'ended' });
    const said = endHolds(last);
    assert.deepEqual([said.ok, said.seen], [true, '2 of 10 model calls, 1 of 10 vector requests; core 1, masker 1, release 1; ended, 0 pending']);
    assert.equal(callsHold('the calls', counted(12, 10, { caps: { model: 12, vectors: 10 } })).ok, true, 'as many as the caps');
    const broken: ReadonlyArray<readonly [Counts | null, readonly string[]]> = [
        [null, ['the counter read at the end']],
        [{ ...last, model: 12, caps: CAPS }, ['within the cap of model calls']],
        [{ ...last, vectors: 11 }, ['within the cap of vector requests']],
        [{ ...last, refused: { ...last.refused, cap: 1 } }, ['none refused at the counter']],
        [{ ...last, failed: [FAILED] }, ['none failed']],
        [{ ...last, state: 'open' }, ['the counter ended']],
        [{ ...last, pending: 1 }, ['no call pending']],
        [{ ...last, callers: { core: 0, masker: 1, release: 1 } }, ["a call of the core's counted"]],
        [{ ...last, callers: { core: 1, masker: 0, release: 1 } }, ["a call of the masker's counted"]],
        [{ ...last, callers: { core: 1, masker: 1, release: 0 } }, ["a call of the release's counted"]],
        [{ ...last, model: 0 }, ['model calls counted']],
        [{ ...last, vectors: 0 }, ['vector requests counted']],
    ];
    for (const [now, conditions] of broken) assert.deepEqual(brokenOf(endHolds(now)), conditions);
    const stopped = { ...last, refused: { ...last.refused, cap: 2, unread: 1 }, failed: [FAILED, { ...FAILED, status: null, why: 'caller_left' }] };
    assert.equal(callsHold('the calls', stopped).seen, '2 of 10 model calls, 1 of 10 vector requests; refused unread 1, cap 2; failed masker vectors 429 rate_limited, masker vectors null caller_left');
});

test('over a real counter: read in the background it sends calls on, each counted; ended, it sends none', async (t) => {
    const upstream = Buffer.from(JSON.stringify({ object: 'list', model: 'text-embedding-3-large', data: [{ index: 0, embedding: Array.from({ length: 4 }, () => 0.5) }], usage: {} }));
    let answer = () => {};
    const provider = createServer((request, response) => { request.resume().on('end', () => { answer = () => { response.writeHead(200, { 'content-type': 'application/json' }).end(upstream); }; }); });
    await once(provider.listen(0, '127.0.0.1'), 'listening');
    const origin = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
    const relay = await startCounter({ upstream: { core: origin, masker: origin, release: origin }, caps: { model: 120, vectors: 80 }, tls: null, host: '127.0.0.1', port: 0, controlHost: '127.0.0.1', controlPort: 0, log: () => {} });
    t.after(async () => { await relay.close(); provider.close(); provider.closeAllConnections(); });
    const timers = () => process.getActiveResourcesInfo().filter((name) => name === 'Timeout').length;
    const halt = new Halt();
    const before = timers();
    const counter = await RunCounter.open(controlAt(`http://127.0.0.1:${relay.controlPort}`), 'r1', { model: 200, vectors: 2 }, halt);
    assert.equal(timers(), before, 'the background keeps no process alive');
    assert.deepEqual(counter.last.caps, { model: 120, vectors: 2 }, "the lower of the counter's own and the run's");
    const asking = fetch(`http://127.0.0.1:${relay.port}/masker/v1/embeddings`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'text-embedding-3-large', input: ['TEST'], dimensions: 4 }) });
    while (relay.counts().pending === 0) await turns();
    const settled = counter.settled();
    while (timers() === before) await turns();
    answer();
    const asked = await asking;
    await asked.arrayBuffer();
    assert.equal(asked.status, 200);
    assert.deepEqual([(await settled).vectors, (await settled).pending], [1, 0], 'waited for, its answer still to come');
    assert.equal(halt.why, null);
    const last = await counter.end();
    assert.deepEqual([last?.state, last?.vectors, last?.callers.masker], ['ended', 1, 1]);
    const late = await fetch(`http://127.0.0.1:${relay.port}/core/v1/chat/completions`, { method: 'POST', body: '{}' });
    assert.equal(late.status, 400);
    await late.arrayBuffer();
});
