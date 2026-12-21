// The cost suites' helper (cost.ts): a reading that did not see its clock move is red, never green -- with its clock
// held still, every bound alone would stay green -- and a call that reads a text is read at both lengths for as long,
// its ratio linear.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertBounded, assertLinear, assertLinearAwaited, costsOf, FLOOR_MS, READING_MS } from './cost.ts';

test('@lesson a clock that does not move is red on any machine: held still, or moving a microsecond a reading however many calls it holds', (t) => {
    assert.equal(READING_MS, 5);
    assert.equal(FLOOR_MS, READING_MS / 10);
    // The process's clock the helper reads (processMs), stepped by the test: how long thousands of calls of nothing take
    // is the machine's, under the floor on one core and past it on another, or under V8's interpreter alone. Held still, a
    // reading is red at sixteen calls; moving one microsecond a reading, whatever the calls between its two readings of
    // the clock, it is red at the floor.
    let step = 0;
    let now = 0;
    t.mock.method(process, 'cpuUsage', () => {
        now += step;
        return { user: now, system: 0 };
    });
    // Each of the helper's two checks by its own message, so that neither covers for the other unseen.
    const red: ReadonlyArray<readonly [number, RegExp]> = [
        [0, /the process's clock read 0 over \d+ calls: it does not move/],
        [1, /the process's clock read 0\.001 ms over \d+ calls, under the floor of 0\.5: it did not move as they ran/],
    ];
    for (const [micros, message] of red) {
        step = micros;
        const clock = `a clock moving ${micros} microseconds a reading`;
        assert.throws(() => assertBounded('a call of nothing', () => undefined, null, 100), message, clock);
        assert.throws(() => assertLinear('a call of nothing', () => undefined, () => null, 18_000, 100), message, clock);
    }
});

test('a call that reads a text is read at both lengths for READING_MS each, its ratio linear and its cost the mean of the calls', () => {
    const reverse = (text: string) => [...text].reverse().join('');
    assertLinear('a text reversed', reverse, (length) => 'x'.repeat(length), 18_000, 100);
    const { quarter, whole } = costsOf(reverse, (length) => 'x'.repeat(length), 18_000);
    assert.ok(quarter > 0 && whole > quarter, `${quarter} and ${whole}`);
});

test('a ratio past the limit is read once more: what a burst of other work did to one reading does not stand, and a square reads it again', async (t) => {
    // The process's clock the helper reads (processMs), moved by the calls alone: a linear call by its text's length, the
    // square by the length's square, so that their ratios are 4 and 16 whatever the machine and its load. Each reading
    // makes its two texts: the first reading's calls are the square, the second's linear.
    let work = 0;
    t.mock.method(process, 'cpuUsage', () => ({ user: work, system: 0 }));
    const linear = (text: string) => { work += text.length; };
    const square = (text: string) => { work += text.length ** 2; };
    let made = 0;
    const make = (length: number) => { made += 1; return 'x'.repeat(length); };
    const squareOnce = (text: string) => (made <= 2 ? square(text) : linear(text));
    const helpers: ReadonlyArray<readonly [string, (label: string, run: (text: string) => void, length: number) => Promise<void>]> = [
        ['assertLinear', async (label, run, length) => assertLinear(label, run, make, length, Infinity)],
        ['assertLinearAwaited', (label, run, length) => assertLinearAwaited(label, async (text: string) => run(text), make, length, Infinity)],
    ];
    for (const [helper, read] of helpers) {
        made = 0;
        await read(`its square once, by ${helper}`, squareOnce, 2_000);
        assert.equal(made, 4, `${helper}: read twice`);
        made = 0;
        await assert.rejects(read(`its square twice, by ${helper}`, square, 2_000), /where a linear cost is 4 times and a quadratic one 16/);
        assert.equal(made, 4, `${helper}: and red only then`);
        // A linear cost is read once: the second reading is for what is past the limit alone.
        made = 0;
        await read(`a linear cost, by ${helper}`, linear, 18_000);
        assert.equal(made, 2, `${helper}: read once`);
    }
});

test('a call that is awaited is read by the same count: linear green, its square red, a clock held still red', async (t) => {
    const reverse = async (text: string) => [...text].reverse().join('');
    await assertLinearAwaited('a text reversed, awaited', reverse, (length) => 'x'.repeat(length), 18_000, 100);
    let sink = 0;
    const square = async (text: string) => {
        for (let i = 0; i < text.length; i++) for (let k = 0; k < text.length; k++) sink += text.charCodeAt(k) & i;
        return sink;
    };
    await assert.rejects(() => assertLinearAwaited('its square, awaited', square, (length) => 'x'.repeat(length), 2_000, 10_000), /where a linear cost is 4 times and a quadratic one 16/);
    t.mock.method(process, 'cpuUsage', () => ({ user: 0, system: 0 }));
    await assert.rejects(() => assertLinearAwaited('a call of nothing', async () => undefined, () => null, 18_000, 100), /it does not move/);
});
