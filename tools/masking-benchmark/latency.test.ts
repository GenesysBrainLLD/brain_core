import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    corpusAt, cpuSeconds, latencyControls, nearestRank, OUTSIDE_BOUND, ownOf, processesOf, SAMPLE_MS, seriesVoid, START_MS, stated, timerResolution, voidReasons, windowOf,
    type ProcessCpu, type Sample, type Series,
} from './latency.ts';

const runtime = (cpu: number): ProcessCpu[] => [{ pid: 100, ppid: 1, cpu: 0, command: 'sh' }, { pid: 101, ppid: 100, cpu, command: 'python3.11' }, { pid: 105, ppid: 101, cpu: 0, command: 'python3.11' }];
const other = (pid: number, cpu: number, command = 'mdworker_shared'): ProcessCpu => ({ pid, ppid: 1, cpu, command });
/** A series read from START_MS before its first request, at the first sample's time, its processes idle as that sample holds them, to its last sample. */
const seriesOf = (samples: readonly Sample[], loadBefore = 1) => {
    const start = Array.from({ length: START_MS / SAMPLE_MS }, (_, k) => ({ at: samples[0]!.at - START_MS + k * SAMPLE_MS, processes: samples[0]!.processes }));
    const all = [...start, ...samples];
    return { loadBefore, began: all[0]!.at, firstRequest: samples[0]!.at, ended: all.at(-1)!.at, windows: all.slice(1).map((s, k) => windowOf(all[k]!, s, [100])) } satisfies Series;
};

test('@lesson the latency is judged by what others did, in the series\' start and during it: a series whose load was 1 as it began, 3 at its last request and 1 after its settle, its own processes alone busy, is kept, and an outside process that took more than the bound in a window voids the series, wherever the settle ends; the load before it is data', () => {
    assert.equal(OUTSIDE_BOUND, 2);
    const own = seriesOf([{ at: 0, processes: [...runtime(0), other(200, 5, 'WindowServer')] }, { at: 5_000, processes: [...runtime(65), other(200, 5.1, 'WindowServer')] }]);
    assert.equal(seriesVoid({ ...own, loadAtLastRequest: 3, loadAfterSettle: 1 }), false, 'the series\' own 13 cores are its own, not the machine\'s: the permission');
    assert.ok(own.windows.at(-1)!.own > 12 && own.windows.at(-1)!.outside < 0.1, JSON.stringify(own.windows.at(-1)));
    const outside = seriesOf([{ at: 0, processes: [...runtime(0), other(300, 0)] }, { at: 5_000, processes: [...runtime(65), other(300, 15)] }]);
    assert.deepEqual(voidReasons({ ...outside, loadAtLastRequest: 3, loadAfterSettle: 1 }), ['the other processes took 3.00 cores from 0 to 5000 ms, above 2'], 'an outside process\'s three cores void it');
    assert.equal(seriesVoid(seriesOf([{ at: 0, processes: [...runtime(0), other(300, 0)] }, { at: 5_000, processes: [...runtime(65), other(300, 10)] }])), false, 'two cores of others: at the bound, kept');
    assert.equal(seriesVoid(seriesOf([{ at: 0, processes: [...runtime(0), other(300, 0)] }, { at: 5_000, processes: [...runtime(65), other(300, 10.05)] }])), true, 'past it, void');
    assert.equal(seriesVoid({ ...own, loadBefore: 2.01 }), false, 'begun above a load of 2, the others quiet: kept, the load is data');
    assert.equal(seriesVoid({ ...own, loadBefore: 6.33 }), false, 'a load of 6.33, kept');
    assert.equal(seriesVoid({ ...own, loadBefore: Number.NaN }), false, 'a load not read changes nothing');
});

test('a series\' start is a minute of readings before its first request, judged as the rest of it: another process\'s cores in it void the series, and so does a first request before the minute or past the readings', () => {
    assert.equal(START_MS, 60_000);
    const quiet = seriesOf([{ at: 0, processes: [...runtime(0), other(300, 0)] }, { at: 5_000, processes: [...runtime(65), other(300, 0)] }]);
    assert.equal(quiet.firstRequest - quiet.began, START_MS);
    assert.equal(seriesVoid(quiet), false, 'a minute read, at the bound: kept');
    // Another process started in the start's first window and took 15 seconds of CPU in it, idle after.
    const later = seriesOf([{ at: 0, processes: [...runtime(0), other(300, 15)] }, { at: 5_000, processes: [...runtime(65), other(300, 15)] }]);
    const busyStart = { ...later, windows: [windowOf({ at: -START_MS, processes: runtime(0) }, { at: -START_MS + SAMPLE_MS, processes: [...runtime(0), other(300, 15)] }, [100]), ...later.windows.slice(1)] };
    assert.deepEqual(voidReasons(busyStart), ['the other processes took 3.00 cores from -60000 to -55000 ms, in its start, above 2'], 'three cores of another in the start\'s first window');
    assert.deepEqual(voidReasons({ ...quiet, firstRequest: quiet.began + START_MS - 1 }), ['its first request came 59999 ms after its readings began, its start 60000'], 'a first request a millisecond early');
    assert.equal(seriesVoid({ ...quiet, firstRequest: quiet.ended + 1 }), true, 'a first request past the readings\' last');
    assert.equal(seriesVoid({ ...quiet, firstRequest: Number.NaN }), true, 'a first request not read is no start');
});

test('the host\'s busy cores are kept beside a window, as data: read at both its ends, or not at all', () => {
    const w = windowOf({ at: 0, processes: runtime(0), host: 100 }, { at: 5_000, processes: [...runtime(5), other(400, 2)], host: 110 }, [100]);
    assert.deepEqual([w.own, w.outside, w.host], [1, 0.4, 2], 'ten seconds of the host\'s processors over five: two cores, 0.6 of them no reading of the processes saw');
    assert.equal('host' in windowOf({ at: 0, processes: runtime(0) }, { at: 5_000, processes: runtime(5), host: 110 }, [100]), false);
});

test('a series\' own processes are its roots\' descendants; a process started during a window, or a pid reused, counts whole; a stretch no window read voids the series', () => {
    assert.deepEqual([...ownOf([...runtime(1), other(300, 1), { pid: 106, ppid: 105, cpu: 0, command: 'node' }], [100])].sort(), [100, 101, 105, 106]);
    const started = windowOf({ at: 0, processes: runtime(0) }, { at: 5_000, processes: [...runtime(5), other(400, 12)] }, [100]);
    assert.equal(started.outside, 2.4, 'a process new since the first reading counts its whole CPU');
    const reused = windowOf({ at: 0, processes: [...runtime(0), other(400, 50, 'bird')] }, { at: 5_000, processes: [...runtime(5), other(400, 12, 'mds_stores')] }, [100]);
    assert.equal(reused.outside, 2.4, 'a pid reused by another command counts whole');
    assert.deepEqual(reused.top, [{ command: 'mds_stores', cores: 2.4 }]);
    const three = [0, 5_000, 10_000].map((at, k) => ({ at, processes: runtime(k * 60) }));
    const whole = seriesOf(three);
    assert.equal(seriesVoid(whole), false);
    assert.equal(seriesVoid({ ...whole, windows: whole.windows.slice(1) }), true, 'the first window missing');
    assert.equal(seriesVoid({ ...whole, windows: [] }), true, 'no window');
    assert.equal(seriesVoid(seriesOf([three[0]!, { at: 2 * SAMPLE_MS + 1, processes: runtime(5) }])), true, 'a window longer than twice the readings\' period');
});

test('the latency rule\'s own controls count what was planted, every one', () => {
    const controls = latencyControls();
    assert.deepEqual(controls.filter((c) => c.expected !== c.got), [], JSON.stringify(controls));
    assert.equal(controls.length, 11);
});

test('a reading of the processes: each line its pid, parent, CPU time in seconds and command; a time not read is no number', () => {
    assert.equal(cpuSeconds('41:29.61'), 2489.61);
    assert.equal(cpuSeconds('1945:56.68'), 116756.68);
    assert.equal(cpuSeconds('1:02:03.04'), 3723.04);
    assert.equal(cpuSeconds('2-01:00:00.00'), 176400);
    assert.ok(Number.isNaN(cpuSeconds('-')));
    assert.deepEqual(processesOf('  101   100   0:02.50 /usr/bin/python3 -I server.py\n  junk\n'), [{ pid: 101, ppid: 100, cpu: 2.5, command: '/usr/bin/python3 -I server.py' }]);
});

test('a series is stated by its median and its 95th percentile by nearest rank, and its spread', () => {
    const twenty = Array.from({ length: 20 }, (_, i) => 100 + i);
    assert.equal(nearestRank(twenty, 0.5), 109);
    assert.equal(nearestRank(twenty, 0.95), 118);
    assert.deepEqual(stated([5, 1, 3]), { n: 3, min: 1, median: 3, p95: 5, max: 5, spread: 4 });
    assert.throws(() => nearestRank([], 0.5), RangeError);
});

test('the timer\'s resolution is the smallest positive step between two readings', () => {
    let t = 0;
    const steps = [0, 0, 0.25, 0, 1, 0.5];
    let k = 0;
    assert.equal(timerResolution(() => (t += steps[k++ % steps.length]!), 12), 0.25);
});

test('the calibrator is the corpus cut at exactly the units asked', () => {
    assert.equal(corpusAt(10_000).length, 10_000);
    assert.equal(corpusAt(20_000).length, 20_000);
    assert.ok(corpusAt(20_000).startsWith(corpusAt(10_000)));
});
