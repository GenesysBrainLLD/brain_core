// What the watch decides of its readings: each check of a part past its bound or not, and the changes worth a
// line and a mail -- a check past its bound in as many rounds in a row as the bounds ask, or the fewer it asks, again each day it stays so,
// and its return once it is within its bound the rounds in a row they ask of a return. A check a round reads no more is unknown, past its
// bound. A check says its part, its state, its value and its bound: numbers, instants, expected names, an image's version and a failure's
// code, never a row, a name or a request of the product's, nor another word an answer or an error holds. Each bound is compared on the
// integers it reads; what a check shows is rounded toward its alarm's side, so that it never reads within a bound it is past.

import type { CopiesStatus } from '../copies/main.ts';
import { CERTIFICATE_FAILURES, type Answer, type Failure, type Fill, type Gpu } from './probes.ts';
import { KEPT_MS, WORKER_CHANNELS, type Round } from './database.ts';

export type Bounds = {
    /** Rounds in a row a check is past its bound before it is an alert: a part restarted by its own probes is back within them. */
    readonly rounds: number;
    /** Rounds in a row an alert is within its bound before its return: one that flaps, within it fewer in a row, stays an alert. */
    readonly returnRounds: number;
    readonly diskFreeLeast: number;
    readonly memoryFreeLeast: number;
    readonly gpuMemoryMost: number;
    readonly gpuTemperatureMost: number;
    readonly certificateDaysLeast: number;
    /** The most hours since the last whole copy: 26, a whole copy a day and 2 hours of our own for the sidecar's turn and the copy's run. */
    readonly copyAgeMostHours: number;
    /** The most seconds the database's log may wait to be off the machine, told at its first round past: 5 minutes, the copies' objective. */
    readonly unprotectedMostSeconds: number;
    /**
     * The most seconds a mark waits past its kept period: 10 minutes of our own, far past the 2.5 s within which a Space's is purged
     * under a flow of requests and the ingest's stages (measured).
     */
    readonly deletionLateMostSeconds: number;
    readonly erasureMostSeconds: number;
    readonly queueWaitMostSeconds: number;
    /**
     * The most seconds a statement may wait on a lock, from its start: 10 s, half the core's statement bound of 20 s (packages/db,
     * STATEMENT_POLICY), past which a request's statement, a deletion's mark among them, is cancelled.
     */
    readonly lockWaitMostSeconds: number;
    readonly remindHours: number;
};

/**
 * The bounds unless an installation names its own (BOUND_NAMES, settings.ts), prudent defaults of our own: an alert after 2 rounds, its
 * return after 30, a reminder a day; a tenth free of a disk or the memory; a GPU's memory full but 2 %, or 85 °C; 14 days of a certificate;
 * an erasure an hour, a ready job 15 minutes. A whole copy's 26 h, a mark's 10 minutes, the log's 5 minutes and a lock's 10 s: their members'.
 */
export const DEFAULT_BOUNDS: Bounds = Object.freeze({
    rounds: 2, returnRounds: 30, diskFreeLeast: 10, memoryFreeLeast: 10, gpuMemoryMost: 98, gpuTemperatureMost: 85, certificateDaysLeast: 14,
    copyAgeMostHours: 26, unprotectedMostSeconds: 300, deletionLateMostSeconds: 600, erasureMostSeconds: 3_600, queueWaitMostSeconds: 900,
    lockWaitMostSeconds: 10, remindHours: 24,
});

export type Check = {
    /** The check's own name, stable from round to round: `<part>.<what>`. */
    readonly key: string;
    readonly part: string;
    readonly ok: boolean;
    /** What the check read, as a person reads it: a count, a percentage, a duration, a date, an expected name, or a failure's code. */
    readonly value: string;
    /** The bound it was read against. */
    readonly bound: string;
    /** Rounds in a row past its bound that make an alert, where the check asks fewer than the bounds' `rounds`. */
    readonly rounds?: number;
};

export type Readings = {
    /** Each part's health, by the part's name; the core's API by its processes, each one's answer. */
    readonly health: Readonly<Record<string, Answer | readonly Answer[]>>;
    /**
     * Each certificate's end, by the name the check gives it: a handshake's, or why a client refuses it, a file's, the masker's key
     * certificates'; null where unread.
     */
    readonly certificates: Readonly<Record<string, Answer | null>>;
    readonly memory: Fill | null;
    readonly volumes: Readonly<Record<string, Fill | Failure>>;
    /** The GPUs, where the watch reads them. */
    readonly gpus: { readonly gpus: readonly Gpu[] } | Failure | null;
    readonly round: { readonly round: Round } | Failure;
    /** Each database's copies' status (tools/copies/main.ts), by its name, where the installation makes copies; none where it makes none. */
    readonly copies: Readonly<Record<string, { readonly status: CopiesStatus } | Failure>>;
};

/** A failure as a check says it: its code, a status with its number. */
export const reasonOf = (f: { readonly why?: string; readonly status?: number }): string => (f.why === 'status' ? `status ${f.status ?? 0}` : f.why ?? 'other');

/** A share in tenths of a percent, rounded down where its bound is a least and up where it is a most: its alarm's side. */
const tenths = (part: number, whole: number, up: boolean): number => (whole <= 0 ? 0 : (up ? Math.ceil : Math.floor)((part * 1000) / whole) / 10);
/** A duration in whole seconds, or in tenths of an hour, rounded up: an age against a most. */
const seconds = (ms: number): string => `${Math.ceil(ms / 1000)} s`;
const hours = (ms: number): number => Math.ceil(ms / 360_000) / 10;
/** A size in whole GiB from 1 GiB up, in whole MiB below it. */
const size = (bytes: number): string => (bytes < 2 ** 30 ? `${Math.round(bytes / 2 ** 20)} MiB` : `${Math.round(bytes / 2 ** 30)} GiB`);
const instantMs = (instant: string | null): number | null => (instant === null ? null : Date.parse(instant));

const fill = (key: string, part: string, f: Fill | Failure | null, least: number): Check => {
    const bound = `${least} % free at least`;
    if (f === null || 'why' in f) return { key, part, ok: false, value: f === null ? 'unread' : reasonOf(f), bound };
    // A share of no whole is none.
    const ok = f.bytes > 0 ? f.free * 100 >= least * f.bytes : least === 0;
    return { key, part, ok, value: `${tenths(f.free, f.bytes, false)} % free of ${size(f.bytes)}`, bound };
};

/** Each check of a round's readings, at `now`, against the bounds. */
export function evaluate(readings: Readings, bounds: Bounds, now: number): Check[] {
    const checks: Check[] = [];
    for (const [part, answer] of Object.entries(readings.health)) {
        const answers = Array.isArray(answer) ? answer as readonly Answer[] : [answer as Answer];
        const up = answers.filter((a) => a.ok).length;
        const failing = answers.find((a) => !a.ok);
        checks.push({
            key: `${part}.health`, part, ok: answers.length > 0 && up === answers.length,
            value: answers.length === 0 ? 'no process found' : failing === undefined ? (answers.length === 1 ? 'answers' : `${up} of ${answers.length} answer`)
                : `${up} of ${answers.length} answer; ${reasonOf(failing)}`,
            bound: answers.length > 1 ? 'every process answers' : 'answers',
        });
    }
    const least = bounds.certificateDaysLeast;
    for (const [name, answer] of Object.entries(readings.certificates)) {
        const bound = `${least} days left at least`;
        if (answer?.expiresAt === undefined) {
            checks.push({ key: `${name}.certificate`, part: name, ok: false, value: answer === null ? 'unknown' : reasonOf(answer), bound });
            continue;
        }
        const left = Date.parse(answer.expiresAt) - now;
        const days = `${Math.floor(left / 86_400_000)} days left, until ${answer.expiresAt.slice(0, 10)}`;
        // One a client refuses is past its bound whatever its days, why before them.
        const refused = CERTIFICATE_FAILURES.some((why) => why === answer.why);
        checks.push({ key: `${name}.certificate`, part: name, ok: !refused && left >= least * 86_400_000, value: refused ? `${reasonOf(answer)}; ${days}` : days, bound });
    }
    checks.push(fill('host.memory', 'host', readings.memory, bounds.memoryFreeLeast));
    for (const [name, f] of Object.entries(readings.volumes)) checks.push(fill(`host.disk.${name}`, 'host', f, bounds.diskFreeLeast));
    if (readings.gpus !== null) {
        const driver = { key: 'host.gpu', part: 'host', bound: 'the driver answers' };
        if ('why' in readings.gpus) {
            checks.push({ ...driver, ok: false, value: reasonOf(readings.gpus) });
        } else {
            checks.push({ ...driver, ok: true, value: 'answers' });
            for (const gpu of readings.gpus.gpus) {
                checks.push({ key: `host.gpu.${gpu.index}.memory`, part: 'host', ok: gpu.memoryUsed * 100 <= bounds.gpuMemoryMost * gpu.memoryTotal,
                    value: `${tenths(gpu.memoryUsed, gpu.memoryTotal, true)} % used of ${gpu.memoryTotal} MiB`, bound: `${bounds.gpuMemoryMost} % at most` });
                checks.push({ key: `host.gpu.${gpu.index}.temperature`, part: 'host', ok: gpu.temperature <= bounds.gpuTemperatureMost, value: `${gpu.temperature} °C`, bound: `${bounds.gpuTemperatureMost} °C at most` });
            }
        }
    }
    checks.push(...roundChecks(readings.round, bounds, now));
    for (const [name, read] of Object.entries(readings.copies)) checks.push(...copiesChecks(name, read, bounds, now));
    return checks;
}

function roundChecks(read: Readings['round'], bounds: Bounds, now: number): Check[] {
    if ('why' in read) return [{ key: 'database.health', part: 'database', ok: false, value: reasonOf(read), bound: 'answers the watch\'s read' }];
    const r = read.round;
    const at = Date.parse(r.now) || now;
    const checks: Check[] = [{ key: 'database.health', part: 'database', ok: true, value: 'answers', bound: 'answers the watch\'s read' }];
    const late = bounds.deletionLateMostSeconds * 1000;
    for (const kind of ['spaces', 'projects', 'endUsers'] as const) {
        const m = r[kind];
        const waited = m.oldest === null ? 0 : at - Date.parse(m.oldest);
        checks.push({
            key: `deletions.${kind}`, part: 'worker', ok: waited - KEPT_MS[kind] <= late,
            value: m.n === 0 ? 'none marked' : `${m.n} marked, the oldest marked ${seconds(waited)} ago`,
            bound: `purged within ${seconds(KEPT_MS[kind] + late)} of its mark`,
        });
    }
    const erasure = r.erasures.oldest === null ? 0 : at - Date.parse(r.erasures.oldest);
    checks.push({ key: 'deletions.erasures', part: 'worker', ok: erasure <= bounds.erasureMostSeconds * 1000,
        value: r.erasures.n === 0 ? 'none unfinished' : erasure <= 0 ? `${r.erasures.n} unfinished, none due yet` : `${r.erasures.n} unfinished, the oldest due ${seconds(erasure)} ago`,
        bound: `finished within ${seconds(bounds.erasureMostSeconds * 1000)} of its due` });
    const queued = r.queue.oldest === null ? 0 : at - Date.parse(r.queue.oldest);
    checks.push({ key: 'worker.queue', part: 'worker', ok: queued <= bounds.queueWaitMostSeconds * 1000,
        value: r.queue.n === 0 ? 'no job waiting' : `${r.queue.n} ready, the oldest waiting ${seconds(queued)}`, bound: `taken within ${seconds(bounds.queueWaitMostSeconds * 1000)}` });
    const locked = r.locks.oldest === null ? 0 : at - Date.parse(r.locks.oldest);
    checks.push({ key: 'database.locks', part: 'database', ok: locked <= bounds.lockWaitMostSeconds * 1000,
        value: r.locks.n === 0 ? 'none waiting' : `${r.locks.n} waiting on a lock, the oldest begun ${seconds(locked)} ago`, bound: `begun within ${seconds(bounds.lockWaitMostSeconds * 1000)}` });
    const missing = WORKER_CHANNELS.filter((channel) => !r.listening.includes(channel));
    checks.push({ key: 'worker.health', part: 'worker', ok: missing.length === 0,
        value: missing.length === 0 ? 'listens on its channels' : `not listening on ${missing.join(', ')}`, bound: 'listens on each of its channels' });
    if (r.archiving) {
        const failing = r.archiver.lastFailedAt !== null && (r.archiver.lastArchivedAt === null || Date.parse(r.archiver.lastFailedAt) > Date.parse(r.archiver.lastArchivedAt));
        checks.push({ key: 'copies.archive', part: 'copies', ok: !failing,
            value: failing ? `failing since ${r.archiver.lastFailedAt}, ${r.archiver.failed} failures counted` : `${r.archiver.archived} archived`, bound: 'the last attempt archived' });
    }
    return checks;
}

/** A step's last outcome as a check says it: failed after its last done, or done, how long ago. */
const outcome = (doneAt: string | null, failedAt: string | null, failure: string | null, now: number): { failed: boolean; done: number | null; value: string } => {
    const done = instantMs(doneAt);
    const failed = failedAt !== null && (done === null || (instantMs(failedAt) as number) > done);
    return { failed, done, value: failed ? `failed at ${failedAt}: ${failure ?? 'other'}` : done === null ? 'none done' : `done ${hours(now - done)} h ago` };
};

function copiesChecks(name: string, read: Readings['copies'][string], bounds: Bounds, now: number): Check[] {
    const key = (what: string): string => `copies.${name}.${what}`;
    if ('why' in read) return [{ key: key('health'), part: 'copies', ok: false, value: reasonOf(read), bound: 'its status answers' }];
    const s = read.status;
    const checks: Check[] = [{ key: key('health'), part: 'copies', ok: true, value: 'answers', bound: 'its status answers' }];
    const whole = outcome(s.whole.doneAt, s.whole.failedAt, s.whole.failure, now);
    checks.push({ key: key('whole'), part: 'copies', ok: !whole.failed && whole.done !== null && now - whole.done <= bounds.copyAgeMostHours * 3_600_000,
        value: whole.value, bound: `one done within ${bounds.copyAgeMostHours} h` });
    // The folder's copy, taken after each change of the installation's folder: one whole, none failed since, of the version that runs.
    const folder = outcome(s.folder.doneAt, s.folder.failedAt, s.folder.failure, now);
    const versions = s.folder.version === null ? 'its version unknown' : s.version === null ? 'the running version unknown'
        : s.folder.version === s.version ? `of the running version ${s.version}` : `of version ${s.folder.version}, the running ${s.version}`;
    checks.push({ key: key('folder'), part: 'copies', ok: !folder.failed && folder.done !== null && s.folder.version !== null && s.folder.version === s.version,
        value: folder.failed || folder.done === null ? folder.value : `${folder.value}, ${versions}`, bound: 'one done of the running version, none failed since' });
    // The days kept, pruned after each whole copy: a prune that failed is past its bound until one is done after it.
    const prune = outcome(s.prune.doneAt, s.prune.failedAt, s.prune.failure, now);
    checks.push({ key: key('prune'), part: 'copies', ok: !prune.failed, value: `${prune.done === null && !prune.failed ? 'none tried' : prune.value}${s.prune.heldBack ? ', held back' : ''}`,
        bound: 'the last prune done' });
    checks.push({ key: key('archive'), part: 'copies', ok: s.archive.state === 'archiving',
        value: s.archive.state === 'archiving' ? `archiving, ${s.archive.waiting} waiting` : s.archive.state, bound: 'the server archives its log, its queue read' });
    const orphans = s.whole.orphans + s.folder.orphans;
    checks.push({ key: key('orphans'), part: 'copies', ok: orphans === 0,
        value: orphans === 0 ? 'none' : `${s.whole.orphans} of the whole copies, ${s.folder.orphans} of the folder's`, bound: 'none' });
    // The age of the oldest log not off the machine: past its bound, told at its first round, for a commit it holds may be lost meanwhile;
    // a lower bound -- its start's log not in the place, as at a new pod's start -- said so, and told past its bound as any.
    const most = bounds.unprotectedMostSeconds;
    const age = s.unprotected.state === 'measured' ? s.unprotected.seconds : null;
    const past = age !== null && age > most;
    const least = s.unprotected.atLeast;
    checks.push({ key: key('unprotected'), part: 'copies', ok: age !== null && !past,
        value: age === null ? 'unknown' : s.unprotected.since === null ? 'all off the machine'
            : `not off the machine for ${least ? 'at least ' : ''}${Math.ceil(age)} s, since ${s.unprotected.since}${least ? ' or earlier' : ''}`,
        bound: `off the machine within ${most} s`, ...(past ? { rounds: 1 } : {}) });
    return checks;
}

export type Change = { readonly kind: 'alert' | 'reminder' | 'recovered'; readonly check: Check; readonly since: string };

type Held = { failing: number; passing: number; alerted: boolean; since: number; told: number; last: Check };

/** The checks' history, round to round: what changed enough to be told. */
export class Watcher {
    readonly #held = new Map<string, Held>();
    readonly bounds: Bounds;
    constructor(bounds: Bounds) {
        this.bounds = bounds;
    }

    /**
     * The changes a round's checks make, at `now`. An alert's rounds within its bound count toward its return, each round past it begins
     * the count again, and its first round past its bound stays its since. A check an earlier round held and this one lacks is unknown,
     * past its bound.
     */
    observe(checks: readonly Check[], now: number): Change[] {
        const read = new Set(checks.map((check) => check.key));
        const unknown = [...this.#held.values()].filter((h) => !read.has(h.last.key))
            .map((h): Check => ({ key: h.last.key, part: h.last.part, ok: false, value: 'unknown', bound: h.last.bound }));
        const changes: Change[] = [];
        for (const check of [...checks, ...unknown]) {
            const held = this.#held.get(check.key) ?? { failing: 0, passing: 0, alerted: false, since: now, told: 0, last: check };
            held.last = check;
            if (check.ok) {
                held.failing = 0;
                if (held.alerted && ++held.passing >= this.bounds.returnRounds) {
                    held.alerted = false;
                    changes.push({ kind: 'recovered', check, since: new Date(held.since).toISOString() });
                }
            } else {
                held.passing = 0;
                if (held.failing === 0 && !held.alerted) held.since = now;
                held.failing += 1;
                if (!held.alerted && held.failing >= Math.min(check.rounds ?? this.bounds.rounds, this.bounds.rounds)) {
                    held.alerted = true;
                    held.told = now;
                    changes.push({ kind: 'alert', check, since: new Date(held.since).toISOString() });
                } else if (held.alerted && now - held.told >= this.bounds.remindHours * 3_600_000) {
                    held.told = now;
                    changes.push({ kind: 'reminder', check, since: new Date(held.since).toISOString() });
                }
            }
            this.#held.set(check.key, held);
        }
        return changes;
    }

    /** Every check as last read, each with whether it is an alert now -- one within its bound again until its return -- and since when. */
    state(): Array<Check & { readonly alert: boolean; readonly since: string | null }> {
        return [...this.#held.values()].map((h) => ({ ...h.last, alert: h.alerted, since: h.alerted || !h.last.ok ? new Date(h.since).toISOString() : null }))
            .sort((a, b) => a.key.localeCompare(b.key));
    }
}
