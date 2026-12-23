// The one schedule of the worker's runners of queued work (schedule.ts), with a listening double and setTimeout mocked: a pass asked while
// one runs is run once it ends; a notification while the timer is armed is not lost; an instant due already is looked at after the first
// pause, never at once; a pass that fails is taken again after its pause, doubling in a row; a close ends the listening, the timer and the
// pass in flight; one of no channel runs its first pass as it starts. The deletions', the upkeep's, an erasure's and the account port's
// runners each hand it their work (deletionRunner.ts, upkeepRunner.ts, erasureRunner.ts, accountRunner.ts). No server.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { createSchedule } from './schedule.ts';

const PAUSE = { first: 5_000, most: 600_000 } as const;
const NOW = 1_000_000;

/** Every promise settled that can be before the next turn of the loop. */
const settled = () => new Promise<void>((resolve) => setImmediate(resolve));

/** A listening double, its notification the lesson's to send, and every timer the schedule sets: its delay, its callback, whether cleared. */
function world(t: TestContext) {
    const timers: Array<{ readonly ms: number; readonly fire: () => void; cleared: boolean }> = [];
    t.mock.method(globalThis, 'setTimeout', ((fire: () => void, ms: number) => {
        const timer = { ms, fire, cleared: false };
        timers.push(timer);
        return timer;
    }) as unknown as typeof setTimeout);
    t.mock.method(globalThis, 'clearTimeout', ((timer?: { cleared: boolean }) => {
        if (timer !== undefined) timer.cleared = true;
    }) as unknown as typeof clearTimeout);
    const heard: { notify: () => void; stopped: boolean } = { notify: () => assert.fail('not listening'), stopped: false };
    const database = {
        listen: async (_channel: string, handlers: { readonly onNotify: () => void }) => {
            heard.notify = handlers.onNotify;
            return { stop: async () => { heard.stopped = true; } };
        },
    } as unknown as DatabaseHandle;
    return { database, heard, live: () => timers.filter((timer) => !timer.cleared) };
}

/** A gate a double waits on until the lesson opens it. */
function gate() {
    let open!: () => void;
    const shut = new Promise<void>((resolve) => { open = resolve; });
    return { shut, open };
}

// @lesson -- red with a pass asked while one runs dropped (schedule.ts, pass, again): the second asking returns the first's count and
// its work is never looked at.
test('a pass asked while one runs is run once it ends, both askings answered by that loop', async (t) => {
    const w = world(t);
    const first = gate();
    let calls = 0;
    const schedule = createSchedule({
        database: w.database, channel: 'test', now: () => NOW, pause: PAUSE, nextDue: async () => null,
        passOnce: async () => {
            calls += 1;
            if (calls === 1) await first.shut;
            return 1;
        },
    });
    const one = schedule.pass();
    await settled();
    const two = schedule.pass();
    first.open();
    assert.deepEqual([await one, await two, calls], [2, 2, 2], 'the second asking run once the first ended, in its loop');
});

// @lesson -- red with the timer armed after the loop (schedule.ts, pass, arm): a notification told while the next instant due is being
// read sets its flag once the loop has ended, and the work it told of waits for another.
test('a notification told while the timer is being armed runs the pass again', async (t) => {
    const w = world(t);
    const reading = gate();
    let calls = 0;
    let reads = 0;
    const schedule = createSchedule({
        database: w.database, channel: 'test', now: () => NOW, pause: PAUSE,
        passOnce: async () => { calls += 1; return 0; },
        nextDue: async () => {
            reads += 1;
            if (reads === 1) await reading.shut;
            return null;
        },
    });
    await schedule.start();
    const passing = schedule.pass();
    await settled();
    assert.deepEqual([calls, reads], [1, 1], 'the control: the pass ran, its timer being armed');
    w.heard.notify();
    reading.open();
    await passing;
    assert.deepEqual([calls, reads], [2, 2], 'the notification ran the pass again, and the timer was armed after it');
});

// @lesson -- red with an instant due already armed at once (schedule.ts, arm): the timer fired at 0 ms on work another runner held, and
// each pass armed it at once again.
test('an instant due already is looked at after the first pause, never at once; one ahead, at its instant; none, no timer', async (t) => {
    const w = world(t);
    let due: number | null = NOW - 1;
    const schedule = createSchedule({ database: w.database, channel: 'test', now: () => NOW, pause: PAUSE, passOnce: async () => 0, nextDue: async () => due });
    await schedule.pass();
    assert.deepEqual(w.live().map((timer) => timer.ms), [PAUSE.first], 'due already: after the first pause');
    due = NOW + 1_234;
    await schedule.pass();
    assert.deepEqual(w.live().map((timer) => timer.ms), [1_234], 'due ahead: at its instant, the timer before cleared');
    due = null;
    await schedule.pass();
    assert.deepEqual(w.live(), [], 'nothing due: no timer');
});

// @lesson -- red with the timer a suite gives left unused (schedule.ts, wakeIn): the machine's time wakes a runner a suite passes by its own clock.
test('a schedule given a timer arms it alone, one at a time, and disarms it as it closes', async (t) => {
    const w = world(t);
    const [delays, armed]: [number[], Set<number>] = [[], new Set()];
    const schedule = createSchedule({
        database: w.database, channel: 'test', now: () => NOW, pause: PAUSE, passOnce: async () => 0, nextDue: async () => NOW + 1_234,
        timer: (ms) => {
            const n = delays.push(ms);
            armed.add(n);
            return () => { armed.delete(n); };
        },
    });
    await schedule.pass();
    await schedule.pass();
    assert.deepEqual([delays, armed.size, w.live().map((timer) => timer.ms)], [[1_234, 1_234], 1, []], 'the timer given, the one before it disarmed; none of the machine\'s');
    await schedule.close();
    assert.equal(armed.size, 0, 'disarmed by the close');
});

// @lesson -- red with a failed pass's pause not doubled (schedule.ts, wake, failures): the third try came after the first pause again;
// red with the count kept past a pass that ended (pass, failures = 0): the next failure waited four pauses.
test('a pass that fails is taken again after its pause, doubling at each failure in a row, and its count ends with a pass that ends', async (t) => {
    const w = world(t);
    let calls = 0;
    const schedule = createSchedule({
        database: w.database, channel: 'test', now: () => NOW, pause: PAUSE, nextDue: async () => null,
        passOnce: async () => {
            calls += 1;
            if (calls !== 3) throw new Error('TEST the database gone');
            return 1;
        },
    });
    await schedule.start();
    w.heard.notify();
    await settled();
    assert.deepEqual(w.live().map((timer) => timer.ms), [PAUSE.first], 'the first failure: its first pause');
    w.live()[0]!.fire();
    await settled();
    assert.deepEqual(w.live().map((timer) => timer.ms), [2 * PAUSE.first], 'the second in a row: doubled');
    w.live()[0]!.fire();
    await settled();
    assert.deepEqual([calls, w.live()], [3, []], 'the third ended: nothing due, no timer');
    w.heard.notify();
    await settled();
    assert.deepEqual(w.live().map((timer) => timer.ms), [PAUSE.first], 'a failure after a pass that ended: the first pause again');
});

// @lesson -- red with a failure counted at each asking that waits on the pass (schedule.ts, pass, failures): a pass asked three times that
// fails once is taken again after four times its first pause; red with a failure told at each asking (failed): three lines for one.
test('a pass that fails counts once and is told once, however many askings wait on it', async (t) => {
    const w = world(t);
    const failing = gate();
    let calls = 0;
    const told: Array<[number, number]> = [];
    const schedule = createSchedule({
        database: w.database, channel: 'test', now: () => NOW, pause: PAUSE, nextDue: async () => null,
        passOnce: async () => {
            calls += 1;
            await failing.shut;
            throw new Error('TEST the database gone');
        },
        failed: (_error, failedPasses, pauseMs) => { told.push([failedPasses, pauseMs]); },
    });
    await schedule.start();
    w.heard.notify();
    await settled();
    w.heard.notify();
    w.heard.notify();
    failing.open();
    await settled();
    await settled();
    assert.deepEqual([calls, told, w.live().map((timer) => timer.ms)], [1, [[1, PAUSE.first]], [PAUSE.first]], 'one pass, one failure told, its first pause');
});

// @lesson -- red with a close that leaves its timer (schedule.ts, close): a pass ran after the runner closed.
test('a close stops the listening, clears the timer, ends what it is told to and waits for the pass in flight', async (t) => {
    const w = world(t);
    const inFlight = gate();
    let ended = false;
    let calls = 0;
    const schedule = createSchedule({
        database: w.database, channel: 'test', now: () => NOW, pause: PAUSE, nextDue: async () => NOW + 60_000, onClose: () => { ended = true; },
        passOnce: async (closed) => {
            calls += 1;
            if (calls === 2) await inFlight.shut;
            return closed() ? 0 : 1;
        },
    });
    await schedule.start();
    await schedule.pass();
    assert.equal(w.live().length, 1, 'the control: a timer armed');
    const passing = schedule.pass();
    await settled();
    const closing = schedule.close();
    inFlight.open();
    await closing;
    assert.deepEqual([w.heard.stopped, ended, w.live(), await passing], [true, true, [], 0], 'listening stopped, told, no timer, the pass ended closed');
});

test('a schedule of no channel listens on none: a pass as it starts, then its timer\'s, and none once closed', async (t) => {
    const w = world(t);
    let calls = 0;
    const schedule = createSchedule({ database: w.database, now: () => NOW, pause: PAUSE, passOnce: async () => { calls += 1; return 0; }, nextDue: async () => NOW + 1_234 });
    await schedule.start();
    await settled();
    assert.throws(w.heard.notify, /not listening/);
    assert.deepEqual([calls, w.live().map((timer) => timer.ms)], [1, [1_234]]);
    w.live()[0]!.fire();
    await settled();
    assert.equal(calls, 2, 'the timer\'s');
    await schedule.close();
    assert.deepEqual(w.live(), []);
});
