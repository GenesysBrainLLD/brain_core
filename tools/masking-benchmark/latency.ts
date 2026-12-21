// What the latency's measures share: the judgement of a series by what the machine's other processes did, the order statistics a series
// is stated by, the timer's resolution, and the texts mask() is timed on; the series are latency.real.ts's, and their numbers this
// machine's at rest, not the deploy's. A SERIES IS VOID when, in any window of its readings, the processes that are not the series' own
// took more than OUTSIDE_BOUND cores of CPU, or when its first request came before START_MS of readings (its start), or when a stretch of
// the series lies in no window. It is judged by what the others did, never by a load average, kept as data: at rest on the machine the
// series are run on, the one-minute load reads 1.65 to 2.19 while every process together takes 0.38 to 1.32 cores; read at the last
// request it holds the series' own threads, and after the series' processes stopped and a settle it misses a load that came and went
// during the series. The series' own processes are the descendants of its roots -- the runner with-runtime.sh, the runtime it starts and
// the command it runs, and a cluster's postmaster the caller names --; every other process is the machine's. A delta is stated beside its
// spread, the largest less the smallest of its runs, and the timer's resolution: a delta inside the spread is no difference.

import { performance } from 'node:perf_hooks';
import { generateCorpus } from '../../services/masker/src/testing/corpus/generate.ts';
import { CORPUS_SEED } from './sets.ts';

/**
 * The most CPU the machine's other processes may take in any window of a series, its start's included, in cores: the work of two runnable
 * threads that are not the series'. A load average cannot tell those from the series' own, and the others' CPU time over a window's wall
 * time can: more than two cores of others' work in a window void the series.
 */
export const OUTSIDE_BOUND = 2;

/** How often the processes' CPU is read during a series, in milliseconds; a window longer than twice it leaves a stretch of the series unread. */
export const SAMPLE_MS = 5_000;

/**
 * How long a series' readings run before its first request, in milliseconds: its start, judged by the same windows and the same bound as the
 * rest of it. A minute, the one-minute load's span; the runtime is up, idle and the series' own, so the start reads the machine's others
 * as the first request will meet them.
 */
export const START_MS = 60_000;

/** One process as a reading of every process gives it: its pid, its parent's, its CPU so far in seconds (user and system), its command. */
export type ProcessCpu = { readonly pid: number; readonly ppid: number; readonly cpu: number; readonly command: string };
/**
 * A reading of every process, at a time of the series' monotonic clock (milliseconds), and the host's processors' busy time so far, in
 * seconds (`os.cpus()`: user, nice, system and interrupts, every processor summed), when read.
 */
export type Sample = { readonly at: number; readonly processes: readonly ProcessCpu[]; readonly host?: number };
/**
 * What the processes took between two readings, in cores: the series' own and the others', and the others that took the most; and, as data,
 * the host's busy cores, of which what neither side holds is what no reading of the processes sees (a process started and ended between two
 * readings, the kernel's own time).
 */
export type Window = {
    readonly from: number; readonly to: number; readonly outside: number; readonly own: number;
    readonly top: ReadonlyArray<{ readonly command: string; readonly cores: number }>; readonly host?: number;
};

/** The pids of a reading that descend from the roots, the roots included: the series' own processes. */
export function ownOf(processes: readonly ProcessCpu[], roots: readonly number[]): Set<number> {
    const children = new Map<number, number[]>();
    for (const p of processes) (children.get(p.ppid) ?? children.set(p.ppid, []).get(p.ppid)!).push(p.pid);
    const own = new Set<number>();
    const todo = [...roots];
    while (todo.length > 0) {
        const pid = todo.pop()!;
        if (own.has(pid)) continue;
        own.add(pid);
        todo.push(...(children.get(pid) ?? []));
    }
    return own;
}

/**
 * What each side took between two readings, in cores: a process's CPU now less its CPU at the first reading, and the whole of it for a process
 * started since (or a pid reused: another command, or less CPU than before). A process started and ended between the two is not seen, nor
 * the kernel's own time, which no reading of the processes holds: the rule's limits, which the host's busy cores, kept beside them, bound.
 */
export function windowOf(before: Sample, after: Sample, roots: readonly number[]): Window {
    const seconds = (after.at - before.at) / 1000;
    const own = ownOf(after.processes, roots);
    const earlier = new Map(before.processes.map((p) => [p.pid, p]));
    let outside = 0;
    let mine = 0;
    const takers: Array<{ command: string; cpu: number }> = [];
    for (const p of after.processes) {
        const e = earlier.get(p.pid);
        const took = e !== undefined && e.command === p.command && e.cpu <= p.cpu ? p.cpu - e.cpu : p.cpu;
        if (own.has(p.pid)) {
            mine += took;
        } else {
            outside += took;
            if (took > 0) takers.push({ command: p.command, cpu: took });
        }
    }
    const top = takers.sort((a, b) => b.cpu - a.cpu).slice(0, 3).map((t) => ({ command: t.command, cores: t.cpu / seconds }));
    const host = before.host !== undefined && after.host !== undefined ? { host: (after.host - before.host) / seconds } : {};
    return { from: before.at, to: after.at, outside: outside / seconds, own: mine / seconds, top, ...host };
}

export type Series = {
    /**
     * The series' span on its monotonic clock: its readings' first and last, and its first request, which comes after START_MS of readings;
     * and the windows its readings made, in order.
     */
    readonly began: number;
    readonly firstRequest: number;
    readonly ended: number;
    readonly windows: ReadonlyArray<Pick<Window, 'from' | 'to' | 'outside'>>;
    /**
     * Data, never the verdict: the machine's one-minute load as the series began, before its processes started; at its last request, its
     * own threads in it; and after its processes stopped and a settle.
     */
    readonly loadBefore?: number;
    readonly loadAtLastRequest?: number;
    readonly loadAfterSettle?: number;
};

/** Why a series is void, each reason said; none for a series at rest. */
export function voidReasons(s: Series): string[] {
    const reasons: string[] = [];
    const start = s.firstRequest - s.began;
    if (!(start >= START_MS && s.firstRequest <= s.ended)) reasons.push(`its first request came ${start.toFixed(0)} ms after its readings began, its start ${START_MS}`);
    for (const w of s.windows) {
        if (!(w.outside <= OUTSIDE_BOUND)) reasons.push(`the other processes took ${w.outside.toFixed(2)} cores from ${w.from.toFixed(0)} to ${w.to.toFixed(0)} ms${w.to <= s.firstRequest ? ', in its start' : ''}, above ${OUTSIDE_BOUND}`);
    }
    const read = s.windows.length > 0 && s.windows[0]!.from === s.began && s.windows.at(-1)!.to === s.ended
        && s.windows.every((w, k) => w.to > w.from && w.to - w.from <= 2 * SAMPLE_MS && (k === 0 || w.from === s.windows[k - 1]!.to));
    if (!read) reasons.push('a stretch of the series lies in no window of its readings');
    return reasons;
}

/** Whether the series is void (voidReasons). */
export function seriesVoid(s: Series): boolean {
    return voidReasons(s).length > 0;
}

/**
 * The CPU column of a reading of the processes (`ps -o time`), `[[dd-]hh:]mm:ss.cc`, in seconds; NaN for anything else, which voids the
 * window it falls in (a NaN is never under the bound).
 */
export function cpuSeconds(time: string): number {
    const m = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/.exec(time.trim());
    if (m === null) return Number.NaN;
    return Number(m[1] ?? 0) * 86_400 + Number(m[2] ?? 0) * 3_600 + Number(m[3]) * 60 + Number(m[4]);
}

/** A reading of `ps -axo pid=,ppid=,time=,comm=`, a process a line. */
export function processesOf(ps: string): ProcessCpu[] {
    return ps.split('\n').flatMap((line) => {
        const m = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line);
        return m === null ? [] : [{ pid: Number(m[1]), ppid: Number(m[2]), cpu: cpuSeconds(m[3]!), command: m[4]! }];
    });
}

/**
 * The rule's own controls, planted, run before every series and written beside it, each named by what it holds; a series whose rule does not
 * judge them as planted does not run. Each planted series is read every SAMPLE_MS from its readings' first to two windows past its start, its
 * own processes idle through the start and busy after its first request.
 */
export function latencyControls(): Array<{ readonly name: string; readonly expected: number; readonly got: number }> {
    const own = (cpu: number): ProcessCpu[] => [{ pid: 100, ppid: 1, cpu: 0, command: 'sh' }, { pid: 101, ppid: 100, cpu, command: 'python3.11' }, { pid: 102, ppid: 100, cpu: cpu / 10, command: 'node' }];
    const quiet = (cpu: number): ProcessCpu => ({ pid: 200, ppid: 1, cpu, command: 'WindowServer' });
    const busy = (cpu: number): ProcessCpu => ({ pid: 300, ppid: 1, cpu, command: 'mdworker_shared' });
    const child = (cpu: number): ProcessCpu => ({ pid: 103, ppid: 100, cpu, command: 'postgres' });
    // A reading every SAMPLE_MS, from 0 to two windows past the start: the series' own 14.3 cores after its first request, the others' quiet
    // 0.04 throughout, and what each control adds.
    const times = Array.from({ length: START_MS / SAMPLE_MS + 3 }, (_, k) => k * SAMPLE_MS);
    const readings = (others: (t: number) => ProcessCpu[]): Sample[] =>
        times.map((t) => ({ at: t, processes: [...own(Math.max(0, t - START_MS) * 0.013), quiet(10 + t / 25_000), ...others(t)] }));
    const series = (samples: readonly Sample[], firstRequest: number): Series => ({
        began: samples[0]!.at, firstRequest, ended: samples.at(-1)!.at, windows: samples.slice(1).map((s, k) => windowOf(samples[k]!, s, [100])), loadBefore: 1, loadAtLastRequest: 3, loadAfterSettle: 1,
    });
    // The first request a little after the start, as the series' own wait gives it.
    const first = START_MS + 2_345;
    const ownOnly = series(readings(() => []), first);
    const outside = series(readings((t) => [busy(t > START_MS ? 15 : 0)]), first);
    const outsideInStart = series(readings((t) => [busy(t >= START_MS / 2 ? 15 : 0)]), first);
    const startedInside = series(readings((t) => (t > START_MS ? [child((t - START_MS) * 0.003)] : [])), first);
    const reused = series(readings((t) => [busy(t === 0 ? 20 : 15)]), first);
    const gap = { ...ownOnly, windows: ownOnly.windows.map((w, k) => (k === ownOnly.windows.length - 1 ? { ...w, from: w.from + 1_000 } : w)) };
    return [
        { name: 'a series whose readings hold its own processes alone is kept, begun at 1, its last request at 3, after its settle at 1', expected: 0, got: Number(seriesVoid(ownOnly)) },
        { name: 'a series begun under a load of 6.33, its start read quiet, is kept: the load is data', expected: 0, got: Number(seriesVoid({ ...ownOnly, loadBefore: 6.33 })) },
        { name: 'a series in whose readings another process took three cores of a window is void', expected: 1, got: Number(seriesVoid(outside)) },
        { name: 'a series in whose start another process took three cores of a window is void', expected: 1, got: Number(seriesVoid(outsideInStart)) },
        { name: 'a series whose first request came before a minute of readings is void', expected: 1, got: Number(seriesVoid({ ...ownOnly, firstRequest: START_MS - 1 })) },
        { name: 'a series whose first request came at a minute of readings is kept', expected: 0, got: Number(seriesVoid({ ...ownOnly, firstRequest: START_MS })) },
        { name: 'a series a stretch of which no window read is void', expected: 1, got: Number(seriesVoid({ ...ownOnly, windows: ownOnly.windows.slice(1) })) },
        { name: 'a series whose last stretch no window read is void', expected: 1, got: Number(seriesVoid({ ...ownOnly, windows: ownOnly.windows.slice(0, -1) })) },
        { name: 'a series with a stretch between two of its windows unread is void', expected: 1, got: Number(seriesVoid(gap)) },
        { name: 'a process of the series started during a window is its own, however much it took', expected: 0, got: Number(seriesVoid(startedInside)) },
        { name: 'a pid another process of the same command reused, with less CPU than before, is counted whole', expected: 1, got: Number(seriesVoid(reused)) },
    ];
}

/** The q-th quantile by nearest rank: the smallest value with at least q of the values at or under it. */
export function nearestRank(values: readonly number[], q: number): number {
    if (values.length === 0) throw new RangeError('no values');
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)]!;
}

export type Stated = { readonly n: number; readonly min: number; readonly median: number; readonly p95: number; readonly max: number; readonly spread: number };

export function stated(values: readonly number[]): Stated {
    const sorted = [...values].sort((a, b) => a - b);
    return { n: sorted.length, min: sorted[0]!, median: nearestRank(sorted, 0.5), p95: nearestRank(sorted, 0.95), max: sorted.at(-1)!, spread: sorted.at(-1)! - sorted[0]! };
}

/** The smallest positive step the clock gives between two readings, over `samples` readings. */
export function timerResolution(now: () => number = () => performance.now(), samples = 100_000): number {
    let smallest = Number.POSITIVE_INFINITY;
    let last = now();
    for (let i = 0; i < samples; i++) {
        const t = now();
        if (t > last && t - last < smallest) smallest = t - last;
        last = t;
    }
    return smallest;
}

/** The corpus joined, cut at exactly n UTF-16 units, never inside a surrogate pair: the calibrator's text. */
export function corpusAt(n: number): string {
    let text = '';
    for (const doc of generateCorpus(CORPUS_SEED)) {
        if (text.length >= n + 1) break;
        text += `${doc.text}\n\n`;
    }
    let cut = text.slice(0, n);
    const last = cut.charCodeAt(cut.length - 1);
    if (last >= 0xd800 && last <= 0xdbff) cut = `${cut.slice(0, -1)}x`;
    if (cut.length !== n) throw new Error(`the corpus is shorter than ${n}`);
    return cut;
}
