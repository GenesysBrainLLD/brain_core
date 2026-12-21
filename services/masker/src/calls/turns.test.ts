// The model's turns alone (calls/turns.ts): one at once and the rest in order, a full queue refused at once, a waiter whose signal aborts
// out of the queue at its abort and never granted, a turn given back once, the quiet the identity step waits for, at its bound at the
// latest; and the runtime's gate: an ingest's texts one a request, the interactive queue served first, a long document holding a
// question back by the one request in flight, counted, never timed. A page's call paced by its time on a clock the suite moves: its
// requests sent while its time left holds them by those it read, its refusal its own measures name. The server's suite holds them on the wire.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MaskerRefused } from './refusal.ts';
import { NerTimedOut, type NerPort, type NerSpan } from '../ner/port.ts';
import { modelTokens } from '../ner/tokens.ts';
import { atItsEnd, callTime, createRuntimeGate, createTurns, estimateMs, gatedPort, restMs, waitedFor, type CallTime, type RuntimeGate, type Turns } from './turns.ts';
import { within } from '../../../../tools/tests/testing/within.ts';

const refusalOf = (promise: Promise<unknown>) => promise.then(() => 'granted', (error: unknown) => (error instanceof MaskerRefused ? error.code : String(error)));
const settled = async () => { for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve)); };

/** What a take meets, its signal aborted once it waits: granted at once and given back, deadline_passed where it queued, masker_busy. */
const probe = (turns: Turns): Promise<string> => {
    const leave = new AbortController();
    const outcome = refusalOf(turns.take(leave.signal).then((release) => release()));
    leave.abort();
    return outcome;
};

/** Whether the runtime is free: a request granted at once, then given back; one that would wait leaves the gate at its abort. */
const runtimeFree = (gate: RuntimeGate): Promise<boolean> => {
    const leave = new AbortController();
    const outcome = gate.request('interactive', leave.signal).then((release) => { release(); return true; }, () => false);
    leave.abort();
    return outcome;
};

/** A queue's lesson waits on the gate's order: past this it fails, as a gate that serves the wrong queue first would leave it waiting. */
const QUEUE_LESSON_MS = 60_000;

test('one at once, the next in its order, a full queue masker_busy at once, and the permission: a free turn taken at once', async () => {
    const turns = createTurns(1, 2);
    const first = await turns.take(new AbortController().signal);
    const order: string[] = [];
    const second = turns.take(new AbortController().signal).then((release) => { order.push('second'); return release; });
    const third = turns.take(new AbortController().signal).then((release) => { order.push('third'); return release; });
    await settled();
    assert.deepEqual(order, [], 'both wait while the first holds its turn');
    assert.equal(await refusalOf(turns.take(new AbortController().signal)), 'masker_busy', 'the queue full');
    first();
    (await second)();
    (await third)();
    assert.deepEqual(order, ['second', 'third']);
    assert.equal(await probe(turns), 'granted', 'every turn given back');
    const free = await turns.take(new AbortController().signal);
    assert.equal(await probe(turns), 'deadline_passed', 'the free turn held: the next waits');
    free();
});

test('@lesson a waiter whose signal aborts leaves the queue at its abort, deadline_passed, and is never granted: the turn goes to the one after it; an aborted signal takes none', async () => {
    const turns = createTurns(1, 2);
    const holder = await turns.take(new AbortController().signal);
    const expired = new AbortController();
    let expiredOutcome: string | null = null;
    void refusalOf(turns.take(expired.signal)).then((code) => { expiredOutcome = code; });
    let nextRelease: (() => void) | null = null;
    void turns.take(new AbortController().signal).then((release) => { nextRelease = release; });
    expired.abort();
    await settled();
    assert.equal(expiredOutcome, 'deadline_passed', 'refused at its abort, not when a turn frees');
    assert.equal(await probe(turns), 'deadline_passed', 'out of the queue at its abort: the queue of two has room again');
    holder();
    await settled();
    assert.equal(expiredOutcome, 'deadline_passed', 'never granted');
    assert.ok(nextRelease !== null, 'the turn the one after it\'s');
    (nextRelease as unknown as () => void)();
    assert.equal(await refusalOf(turns.take(AbortSignal.abort())), 'deadline_passed', 'an aborted signal');
    assert.equal(await probe(turns), 'granted', 'every turn given back, none taken by the aborted signal');
});

test('quiet resolves once no call holds a turn and none waits, and at its bound where one does: the identity step waits no longer', async () => {
    const turns = createTurns(1, 2);
    const byNow = (promise: Promise<void>) => within(promise.then(() => 'resolved'), 200, 'waiting');
    assert.equal(await byNow(turns.quiet(new AbortController().signal)), 'resolved', 'no turn held: at once');
    const release = await turns.take(new AbortController().signal);
    const told = turns.quiet(new AbortController().signal);
    assert.equal(await byNow(told), 'waiting', 'a turn held: not quiet');
    release();
    assert.equal(await byNow(told), 'resolved', 'the turn given back: quiet');
    const held = await turns.take(new AbortController().signal);
    const bound = new AbortController();
    const cut = turns.quiet(bound.signal);
    bound.abort();
    assert.equal(await byNow(cut), 'resolved', 'at its bound, a turn still held');
    assert.equal(await byNow(turns.quiet(bound.signal)), 'resolved', 'a bound already past: at once');
    held();
});

test('a turn is given back once: a second release frees no other', async () => {
    const turns = createTurns(1, 1);
    const release = await turns.take(new AbortController().signal);
    let granted = false;
    const second = turns.take(new AbortController().signal).then((r) => { granted = true; return r; });
    release();
    release();
    (await second)();
    await settled();
    assert.ok(granted);
    const again = await turns.take(new AbortController().signal);
    assert.equal(await probe(turns), 'deadline_passed', 'never below none: one turn taken, the next waits');
    again();
    assert.throws(() => createTurns(0, 1), RangeError);
});

// ---------------------------------------------------------------- the runtime's gate


/** A port whose every request waits until the suite answers it, each request recorded with its texts: what the runtime is asked, in order. */
function heldPort() {
    const requests: Array<{ readonly texts: readonly string[]; readonly answer: () => void }> = [];
    const port: NerPort = {
        identity: { model: 'm', revision: 'r', threshold: 0.5, labels: 'l', runtime: 'held' },
        maxChars: 3000,
        detect: (texts) => new Promise((resolve) => {
            requests.push({ texts, answer: () => resolve(texts.map(() => [{ start: 0, end: 1, type: 'PERSON', category: 'person', score: 0.9 } as NerSpan])) });
        }),
    };
    return { port, requests };
}

test('@lesson a long document does not hold a question back: its texts go one a request, and a question takes the runtime at the next request, counted', { timeout: QUEUE_LESSON_MS }, async () => {
    const gate = createRuntimeGate();
    const { port, requests } = heldPort();
    const ingest = gatedPort(port, gate, 'ingest', 8);
    const interactive = gatedPort(port, gate, 'interactive', 8);
    const windows = Array.from({ length: 9 }, (_, i) => `window ${i}`);
    const document = ingest.detect(windows, new AbortController().signal);
    await settled();
    assert.deepEqual(requests.map((r) => r.texts), [['window 0']], 'one text a request');
    const question = interactive.detect(['who signed?', 'the URLs\' text'], new AbortController().signal);
    await settled();
    assert.deepEqual(requests.map((r) => r.texts), [['window 0']], 'the question waits for the request in flight');
    requests[0]!.answer();
    await settled();
    // The count: of the document's requests, those the runtime read after the question arrived and before the question's -- one, the one in flight.
    assert.deepEqual(requests.map((r) => r.texts), [['window 0'], ['who signed?', 'the URLs\' text']], 'the question next, its texts together');
    requests[1]!.answer();
    assert.equal((await question).length, 2);
    for (let i = 2; i <= 10; i++) {
        await settled();
        requests[i]?.answer();
    }
    assert.equal((await document).length, 9, 'every window answered, each its own');
    assert.equal(requests.filter((r) => r.texts.length === 1 && r.texts[0]!.startsWith('window')).length, 9);
    assert.ok(await runtimeFree(gate), 'every request given back');
});

test('@lesson the interactive queue is served before the ingest\'s, whatever came first; a request whose signal aborts leaves the gate, never read', { timeout: QUEUE_LESSON_MS }, async () => {
    const gate = createRuntimeGate();
    const holder = await gate.request('ingest', new AbortController().signal);
    const order: string[] = [];
    const waitIngest = gate.request('ingest', new AbortController().signal).then((r) => { order.push('ingest'); return r; });
    const gone = new AbortController();
    let goneOutcome = '';
    void gate.request('interactive', gone.signal).then(() => { goneOutcome = 'granted'; }, (e: unknown) => { goneOutcome = e instanceof NerTimedOut ? 'timed out' : String(e); });
    const waitQuestion = gate.request('interactive', new AbortController().signal).then((r) => { order.push('interactive'); return r; });
    gone.abort();
    await settled();
    assert.equal(goneOutcome, 'timed out', 'out of the gate at its abort');
    holder();
    await settled();
    assert.deepEqual(order, ['interactive'], 'the runtime freed: the question next, no request gone left before it');
    (await waitQuestion)();
    (await waitIngest)();
    assert.deepEqual(order, ['interactive', 'ingest'], 'the question first, though the ingest asked before it');
    assert.equal(goneOutcome, 'timed out', 'never granted');
    await assert.rejects(gate.request('interactive', AbortSignal.abort()), NerTimedOut);
    assert.ok(await runtimeFree(gate), 'every request given back, none taken by the aborted signal');
});

test('the gate changes no answer: each text is answered as the port answers it, in its order', { timeout: QUEUE_LESSON_MS }, async () => {
    const gate = createRuntimeGate();
    const echo: NerPort = {
        identity: { model: 'm', revision: 'r', threshold: 0.5, labels: 'l', runtime: 'echo' },
        maxChars: 3000,
        detect: async (texts) => texts.map((t) => [{ start: 0, end: t.length, type: 'PERSON', category: 'person', score: 0.9 } as NerSpan]),
    };
    const texts = ['a', 'bb', 'ccc', 'dddd'];
    const direct = await echo.detect(texts, new AbortController().signal);
    for (const kind of ['ingest', 'interactive'] as const) assert.deepEqual(await gatedPort(echo, gate, kind, 3).detect(texts, new AbortController().signal), direct);
    assert.throws(() => gatedPort(echo, gate, 'ingest', 0), RangeError);
});

// ---------------------------------------------------------------- a page's call paced by its time

// @lesson -- red with a request's least or most time scaled from another's but as a model's time goes -- never falling as its tokens grow,
// whatever part a request pays alone, nor growing faster than their square --, or from another than the nearest by their ratio (turns.ts,
// estimateMs): a lasting refusal read off an estimate past what the request can take, or a window's estimate taken from a name's.
test('@lesson a request\'s least and most time are estimated from the call\'s request nearest it by the ratio of their tokens: one that holds more at least that time and at most by the square of the ratio, one that holds fewer the other way; none before any', () => {
    assert.equal(estimateMs([], 10), null);
    const read = [{ tokens: 100, ms: 30 }, { tokens: 2_000, ms: 1_000 }];
    assert.deepEqual(estimateMs(read, 1_000), { least: 250, most: 1_000 }, 'fewer tokens: the least by the square, the most the nearest\'s own; the window nearest');
    assert.deepEqual(estimateMs(read, 4_000), { least: 1_000, most: 4_000 }, 'more tokens: the least the nearest\'s own, the most by the square');
    assert.deepEqual(estimateMs(read, 50), { least: 7.5, most: 30 }, 'the name nearest');
    assert.deepEqual(estimateMs(read, 150), { least: 30, most: 30 * 2.25 }, 'up from the nearest, a name\'s');
    // A short request, read in 48 ms that each request pays alone: one six times its tokens takes at least as long, never six times.
    assert.deepEqual(estimateMs([{ tokens: 5, ms: 48 }], 30), { least: 48, most: 48 * 36 });
    assert.deepEqual(estimateMs([{ tokens: 0, ms: 4 }], 0), { least: 4, most: 4 }, 'a text of no token read as one');
});

/** A clock the suite moves, and a port whose every request takes a millisecond a token of its texts on it, each recorded. */
function timedPort() {
    let t = 0;
    const now = () => t;
    const asked: string[] = [];
    const port: NerPort = {
        identity: { model: 'm', revision: 'r', threshold: 0.5, labels: 'l', runtime: 'timed' },
        maxChars: 3000,
        detect: async (texts) => { asked.push(...texts); t += texts.reduce((n, x) => n + modelTokens(x), 0); return texts.map(() => []); },
    };
    return { now, move: (ms: number) => { t += ms; }, port, asked };
}
/** A text of `tokens` tokens of the model, words of one token each and the period. */
const ofTokens = (tokens: number) => `${'1 '.repeat(tokens - 2)}.`;

// @lesson -- red with a page's requests sent whatever the time its call has left, weighed one at a time, a refusal read off a constant or off
// the time left alone, its waits or a budget its caller shortened counted as its own work, or a request sent with no time left (turns.ts,
// gatedPort, restMs, outOfTime): a page past its budget sent to its last request, or one a call reads refused for good.
test('@lesson a page\'s call sends a request only where its time left holds the least of it and the requests it has left, by those it read: else content_too_slow where its own work and those pass the most its route gives a call, deadline_passed where its waits or a shortened budget took the time; none with no time left', async () => {
    const never = new AbortController().signal;
    const texts = Array.from({ length: 4 }, () => ofTokens(1_000));
    // At rest: one request read, a thousand milliseconds; the three left would end past the budget of 3,500, the next alone within it.
    {
        const { now, port, asked } = timedPort();
        const time = callTime(now, 3_500, 3_500);
        const refusal = await gatedPort(port, createRuntimeGate(), 'ingest', 1).paced(time).detect(texts, never).then(() => 'read', (e: unknown) => (e instanceof MaskerRefused ? e.code : String(e)));
        assert.deepEqual([refusal, asked.length], ['content_too_slow', 1], 'its own work and the requests it has left pass the budget: refused at its first read');
    }
    // The control: a budget that holds them all, every request read.
    {
        const { now, port, asked } = timedPort();
        const answers = await gatedPort(port, createRuntimeGate(), 'ingest', 1).paced(callTime(now, 5_000, 5_000)).detect(texts, never);
        assert.deepEqual([answers.length, asked.length], [4, 4]);
    }
    // Behind another call's request for 2,000 milliseconds, a budget of 5,500 that holds its own 4,000: one request read, the three left
    // past the time the wait left.
    {
        const { now, move, port, asked } = timedPort();
        const gate = createRuntimeGate();
        const held = await gate.request('interactive', never);
        const time = callTime(now, 5_500, 5_500);
        const page = gatedPort(port, gate, 'ingest', 1).paced(time).detect(texts, never).then(() => 'read', (e: unknown) => (e instanceof MaskerRefused ? e.code : String(e)));
        await settled();
        move(2_000);
        held();
        assert.deepEqual([await page, asked.length, time.waited], ['deadline_passed', 1, 2_000], 'its waits no work of its own');
    }
    // The least of the rest by the requests read, a request of `size` texts each; none before one is read.
    assert.deepEqual([restMs([{ tokens: 1_000, ms: 500 }], [1_000, 1_000, 500], 1), restMs([{ tokens: 2_000, ms: 900 }], [1_000, 1_000, 500], 2), restMs([], [1_000], 1)], [1_125, 956.25, null]);
    // With no time left, no request is sent, a first one too: its own work past its budget, content_too_slow; its waits, deadline_passed.
    for (const [waited, said] of [[0, 'content_too_slow'], [400, 'deadline_passed']] as const) {
        const { now, move, port, asked } = timedPort();
        const time = callTime(now, 1_000, 1_000);
        move(1_200);
        time.waited = waited;
        const refusal = await gatedPort(port, createRuntimeGate(), 'ingest', 1).paced(time).detect(texts, never).then(() => 'read', (e: unknown) => (e instanceof MaskerRefused ? e.code : String(e)));
        assert.deepEqual([refusal, asked.length], [said, 0], `${waited} ms waited`);
    }
    // A budget its route's caller shortened, 17,000 of the 19,000 its route gives a full call: twelve requests of 1,500 ms, its own work within
    // the full budget, deadline_passed; given 19,000, read.
    const twelve = Array.from({ length: 12 }, () => ofTokens(1_500));
    for (const [budget, said] of [[19_000, 'read'], [17_000, 'deadline_passed']] as const) {
        const { now, port } = timedPort();
        const time = callTime(now, budget, budget, 19_000);
        const outcome = await gatedPort(port, createRuntimeGate(), 'ingest', 1).paced(time).detect(twelve, never).then(() => 'read', (e: unknown) => (e instanceof MaskerRefused ? e.code : String(e)));
        assert.deepEqual([outcome, time.fullMs], [said, 19_000], `given ${budget}`);
    }
});

// @lesson -- red with the least of a request that holds more tokens than one read scaled up by their ratio (turns.ts, estimateMs): every
// request paying a part alone, a short one read first makes each longer one after it seem to take several times its time, and a page a call
// reads is refused for good.
test('@lesson a page whose short request is read before longer ones is weighed by that request\'s time for each, never more: every request paying a part alone, a page its call reads is read', async () => {
    let t = 0;
    const asked: string[] = [];
    const port: NerPort = {
        identity: { model: 'm', revision: 'r', threshold: 0.5, labels: 'l', runtime: 'timed' },
        maxChars: 3000,
        detect: async (texts) => { asked.push(...texts); t += texts.reduce((n, x) => n + 48 + modelTokens(x), 0); return texts.map(() => []); },
    };
    // A name's run of 5 tokens, 53 ms, then twenty of 30, 78 ms each: 1,613 ms of the call's 2,000.
    const texts = [ofTokens(5), ...Array.from({ length: 20 }, () => ofTokens(30))];
    const outcome = await gatedPort(port, createRuntimeGate(), 'ingest', 1).paced(callTime(() => t, 2_000, 2_000)).detect(texts, new AbortController().signal)
        .then((answers) => answers.length, (e: unknown) => (e instanceof MaskerRefused ? e.code : String(e)));
    assert.deepEqual([outcome, asked.length, t], [21, 21, 1_613]);
});

// @lesson -- red with a grant that queued left unmarked, an immediate one marked, or a wait counted that queued behind none (turns.ts,
// waitedFor): a call at rest told it waited, and a busy one told its page is too slow.
test('@lesson a turn and the runtime granted behind another are marked, at once not; a call counts the waits that queued, and waits while it asks', async () => {
    const never = new AbortController().signal;
    let t = 0;
    const time = callTime(() => t, 10_000, 10_000);
    const turns = createTurns(1, 1);
    const first = await waitedFor(time, () => turns.take(never));
    assert.deepEqual([first.queued, time.waited, time.waiting], [undefined, 0, false], 'at once: no wait');
    const second = waitedFor(time, () => turns.take(never));
    await settled();
    assert.equal(time.waiting, true, 'waiting while it asks');
    t += 700;
    first();
    const granted = await second;
    assert.deepEqual([granted.queued, time.waited, time.waiting], [true, 700, false]);
    granted();
    const gate = createRuntimeGate();
    const held = await gate.request('ingest', never);
    assert.equal(held.queued, undefined);
    const behind = gate.request('ingest', never);
    held();
    assert.equal((await behind).queued, true);
});

// @lesson -- red with a call's end answered content_too_slow where it waits, where its waits or a shortened budget hold what it lacks, or
// where it holds its first request or one past what its reads say (turns.ts, atItsEnd): a stalled runtime, or a busy one, told its page is
// too slow for good; or with one answered deadline_passed where its own work and what it still needs pass its full budget, by milliseconds too.
test('@lesson at its end a call answers content_too_slow where its own work and the least still to do reach its route\'s full budget, deadline_passed where its waits or a shorter budget hold the rest, where it waits, or where it holds its first request or one past what its reads say', async () => {
    const t = 10_000;
    const at = (state: Partial<CallTime>, budget = 10_000, full = budget) => atItsEnd({ ...callTime(() => t, 10_000, budget, full), ...state });
    // No request at the model: its own work alone; a wait, a budget of 9,000 of 10,000, a wait still going.
    assert.deepEqual([at({}), at({ waited: 3 }), at({}, 9_000, 10_000), at({ waiting: true })], ['content_too_slow', 'deadline_passed', 'deadline_passed', 'deadline_passed']);
    // A request at the model, its least 3,000, its most 3,000: its first, of no estimate; one within its most whose least is not done, its own
    // work and that rest past the full budget, by a millisecond's budget too; one past its most.
    const within = { sent: 8_000, leastMs: 3_000, mostMs: 3_000, afterMs: 0 };
    assert.deepEqual([at({ flight: { ...within, mostMs: null } }), at({ flight: within }), at({ flight: within }, 9_999, 10_000), at({ flight: { ...within, sent: 6_000 } })],
        ['deadline_passed', 'content_too_slow', 'content_too_slow', 'deadline_passed']);
    // Its waits hold what the request and those after it still need: 400 ms waited, 300 left to do. A request past its least, the requests
    // after it still to do past a budget 500 ms short.
    assert.equal(at({ waited: 400, flight: { sent: 9_800, leastMs: 300, mostMs: 600, afterMs: 200 } }), 'deadline_passed');
    assert.equal(at({ flight: { sent: 9_500, leastMs: 400, mostMs: 600, afterMs: 600 } }, 9_500, 10_000), 'content_too_slow');
    // A paced call's second request in flight 300 ms of the 1,000 its first says it can take, its first answered: the page's own work.
    let clock = 0;
    let read = 0;
    const port: NerPort = {
        identity: { model: 'm', revision: 'r', threshold: 0.5, labels: 'l', runtime: 'held' },
        maxChars: 3000,
        detect: (texts) => (read++ === 0 ? (clock += 1_000, Promise.resolve(texts.map(() => []))) : new Promise(() => {})),
    };
    const time = callTime(() => clock, 2_000, 2_000);
    void gatedPort(port, createRuntimeGate(), 'ingest', 1).paced(time).detect([ofTokens(1_000), ofTokens(1_000)], new AbortController().signal);
    await settled();
    clock += 300;
    assert.deepEqual([read, time.flight?.leastMs, time.flight?.mostMs, atItsEnd(time)], [2, 1_000, 1_000, 'content_too_slow'], 'within what its first request says');
});

// @lesson -- red with the runtime's turn given back where its call stops waiting rather than where the runtime ends the request, or a call
// that waits for the request past its own end (turns.ts, gatedPort): the runtime, which reads a request to its end whatever its caller does,
// handed the next request beside it, its wait counted as that page's own work; or a turn held past its call's end.
test('@lesson a call stops waiting for its request at its end, NerTimedOut at once, and the runtime\'s turn is held until the runtime has ended that request: the next call\'s request waits for it at the gate, a wait of its own counted, and is sent once it ends', async () => {
    let t = 0;
    const now = () => t;
    const sent: string[] = [];
    let end: () => void = () => {};
    const port: NerPort = {
        identity: { model: 'm', revision: 'r', threshold: 0.5, labels: 'l', runtime: 'held' },
        maxChars: 3000,
        detect: (texts) => { sent.push(...texts); return new Promise((resolve) => { end = () => resolve(texts.map(() => [])); }); },
    };
    const gate = createRuntimeGate();
    const first = new AbortController();
    const firstTime = callTime(now, 10_000, 10_000);
    const firstCall = gatedPort(port, gate, 'ingest', 1).paced(firstTime).detect(['one'], first.signal).then(() => 'read', (e: unknown) => String(e));
    await settled();
    first.abort();
    assert.match(await Promise.race([firstCall, settled().then(() => 'still waiting')]), /NerTimedOut/u, 'the call stops waiting at its end');
    const nextTime = callTime(now, 10_000, 10_000);
    const nextCall = gatedPort(port, gate, 'ingest', 1).paced(nextTime).detect(['two'], new AbortController().signal);
    await settled();
    assert.deepEqual([sent, nextTime.waiting], [['one'], true], 'the next request waits at the gate while the runtime ends the first');
    t += 700;
    end();
    await settled();
    assert.deepEqual([sent, nextTime.waited], [['one', 'two'], 700], 'sent once it ends, the wait counted as its own');
    end();
    await nextCall;
});

// @lesson -- red with the port handed a signal its call never aborts (turns.ts, gatedPort): a port that ends its request at its call's end,
// as one held by a stalled reading does, never told so, the runtime's turn held for ever and every later call's request waiting behind it.
test('@lesson the port is handed its call\'s signal: a request its port ends at the call\'s end gives the runtime\'s turn back then, and the next call\'s request is sent', async () => {
    const sent: string[] = [];
    const port: NerPort = {
        identity: { model: 'm', revision: 'r', threshold: 0.5, labels: 'l', runtime: 'held' },
        maxChars: 3000,
        detect: (texts, signal) => {
            sent.push(...texts);
            if (texts[0] !== 'held') return Promise.resolve(texts.map(() => []));
            return new Promise((_, reject) => signal.addEventListener('abort', () => reject(new NerTimedOut()), { once: true }));
        },
    };
    const gate = createRuntimeGate();
    const first = new AbortController();
    const held = gatedPort(port, gate, 'ingest', 1).detect(['held'], first.signal).then(() => 'read', (e: unknown) => String(e));
    await settled();
    first.abort();
    assert.match(await held, /NerTimedOut/u);
    const next = gatedPort(port, gate, 'ingest', 1).detect(['next'], new AbortController().signal).then(() => 'read');
    assert.deepEqual([await Promise.race([next, settled().then(() => 'waiting')]), sent], ['read', ['held', 'next']], 'the runtime\'s turn back at the call\'s end');
});
