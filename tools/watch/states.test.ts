// What the watch decides (states.ts): each check against its bound, on either side of it, and the changes told -- an alert once a check is
// past its bound the rounds in a row the bounds ask, or the fewer it asks, a reminder each day it stays so, its return after the rounds they
// ask of one -- each saying its part, its state, its value and its bound, and nothing of the product's data.
//
// @lesson -- red where a check is called within its bound past it or past it within, by a unit of what it reads, a certificate a client
// refuses held to its days alone, or shows a value that reads within a bound it is past; where an alert is told at a part's first failed
// round or again each round and not each day, or its return at its first round within its bound; where a check a round stops reading keeps
// its last green, or the driver's is not read every round; where the copies' folder, archive, orphans or log off the machine go unsaid, the
// log past its bound told later than its first round or a lower bound of its age read as the age; where a check says anything but counts,
// durations, dates, expected names and a failure's code.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CopiesStatus } from '../copies/main.ts';
import { KEPT_MS, ROUND, WORKER_CHANNELS, type Round } from './database.ts';
import type { Answer } from './probes.ts';
import { DEFAULT_BOUNDS, evaluate, Watcher, type Check, type Readings } from './states.ts';

const NOW = Date.parse('2026-12-18T12:00:00Z');
const ago = (ms: number): string => new Date(NOW - ms).toISOString();
const GIB = 2 ** 30;

const round = (over: Partial<Round> = {}): Round => ({
    now: new Date(NOW).toISOString(),
    spaces: { n: 0, oldest: null }, projects: { n: 0, oldest: null }, endUsers: { n: 0, oldest: null },
    erasures: { n: 0, oldest: null }, queue: { n: 0, oldest: null }, listening: [...WORKER_CHANNELS], locks: { n: 0, oldest: null },
    archiver: { archived: 10, failed: 0, lastArchivedAt: ago(60_000), lastFailedAt: null }, archiving: true, ...over,
});

type StatusOver = { [K in keyof CopiesStatus]?: CopiesStatus[K] extends object | null ? Partial<NonNullable<CopiesStatus[K]>> | null : CopiesStatus[K] };
/** A copies' status of a well installation (tools/copies/main.ts, CopiesStatus), each part of it as the lesson gives it. */
const status = (over: StatusOver = {}): CopiesStatus => {
    const well: CopiesStatus = {
        series: '7449', version: '1.2.3', checkedAt: ago(60_000),
        whole: { doneAt: ago(3_600_000), bytes: 1_000, failedAt: null, failure: null, orphans: 0 },
        folder: { doneAt: ago(7_200_000), version: '1.2.3', failedAt: null, failure: null, orphans: 0 },
        prune: { doneAt: ago(3_600_000), failedAt: null, failure: null, heldBack: false },
        archive: { state: 'archiving', waiting: 0, oldestAt: null },
        unprotected: { state: 'measured', since: ago(20_000), seconds: 20, atLeast: false },
        volume: { bytes: 10 * GIB, free: 5 * GIB },
    };
    const parts = Object.fromEntries(Object.entries(over).map(([key, value]) => [key,
        value !== null && typeof value === 'object' ? { ...(well[key as keyof CopiesStatus] as object), ...value } : value]));
    return { ...well, ...parts } as CopiesStatus;
};

const readings = (over: Partial<Readings> = {}): Readings => ({
    health: { core: [{ ok: true }, { ok: true }], masker: { ok: true } },
    certificates: { front: { ok: true, expiresAt: new Date(NOW + 30 * 86_400_000).toISOString() } },
    memory: { bytes: 64 * GIB, free: 32 * GIB },
    volumes: { node: { bytes: 100 * GIB, free: 50 * GIB }, database: { bytes: 10 * GIB, free: 5 * GIB } },
    gpus: { gpus: [{ index: 0, name: 'TEST GPU', memoryUsed: 900, memoryTotal: 1000, temperature: 50, utilization: 10 }] },
    round: { round: round() },
    copies: { database: { status: status() } },
    ...over,
});

const byKey = (checks: readonly Check[]): Record<string, Check> => Object.fromEntries(checks.map((c) => [c.key, c]));
const read = (over: Partial<Readings>, bounds = DEFAULT_BOUNDS): Record<string, Check> => byKey(evaluate(readings(over), bounds, NOW));
const state = (over: Partial<Readings>, key: string): boolean | undefined => read(over)[key]?.ok;
const copies = (over: StatusOver) => ({ copies: { database: { status: status(over) } } });

test('@lesson every check within its bounds where the installation is well; each on either side of its bound where it is not', () => {
    const all = evaluate(readings(), DEFAULT_BOUNDS, NOW);
    assert.deepEqual(all.filter((c) => !c.ok), [], 'a well installation: no check past its bound');
    assert.deepEqual(all.map((c) => c.key).sort(), ['copies.archive', 'copies.database.archive', 'copies.database.folder', 'copies.database.health', 'copies.database.orphans',
        'copies.database.prune', 'copies.database.unprotected', 'copies.database.whole', 'core.health', 'database.health', 'database.locks', 'deletions.endUsers',
        'deletions.erasures', 'deletions.projects', 'deletions.spaces', 'front.certificate', 'host.disk.database', 'host.disk.node', 'host.gpu', 'host.gpu.0.memory',
        'host.gpu.0.temperature', 'host.memory', 'masker.health', 'worker.health', 'worker.queue']);
    // A part: every process answers, or it is down.
    assert.equal(state({ health: { core: [{ ok: true }, { ok: false, why: 'refused' }] } }, 'core.health'), false);
    assert.equal(state({ health: { core: [] } }, 'core.health'), false, 'no process found is down');
    assert.equal(state({ volumes: { node: { why: 'unresolved' } } }, 'host.disk.node'), false);
    assert.equal(state({ copies: {} }, 'host.disk.database'), true, 'the database\'s volume read with no copies too');
    assert.equal(state({ gpus: { why: 'unresolved' } }, 'host.gpu'), false);
    assert.equal(state({ certificates: { issuer: { ok: false, why: 'refused' } } }, 'issuer.certificate'), false);
    assert.equal(state({ certificates: { 'masker-keys': null } }, 'masker-keys.certificate'), false, 'a certificate not read is unknown, never left unsaid');
    // The copies: a whole copy within 26 h and none failed since; the last prune done; each database's by its name.
    assert.equal(state(copies({ whole: { doneAt: null } }), 'copies.database.whole'), false, 'none done yet');
    assert.equal(state(copies({ whole: { failedAt: ago(60_000), failure: 'store_refused' } }), 'copies.database.whole'), false, 'one failed since the last done');
    assert.equal(state(copies({ whole: { doneAt: ago(60_000), failedAt: ago(3_600_000), failure: 'store_slow' } }), 'copies.database.whole'), true, 'one done since the last failed');
    assert.equal(state(copies({ prune: { doneAt: ago(60_000), failedAt: ago(3_600_000), failure: 'store_refused' } }), 'copies.database.prune'), true, 'one done since the last failed');
    assert.equal(state(copies({ prune: { doneAt: ago(3_600_000), failedAt: ago(60_000), failure: 'store_refused' } }), 'copies.database.prune'), false, 'one failed since the last done');
    assert.equal(state(copies({ prune: { doneAt: null, failedAt: ago(60_000), failure: 'other' } }), 'copies.database.prune'), false, 'one failed, none done');
    assert.equal(state(copies({ prune: { doneAt: null } }), 'copies.database.prune'), true, 'none tried yet');
    assert.equal(state({ copies: { database: { why: 'refused' } } }, 'copies.database.health'), false);
    assert.equal(state({ copies: {} }, 'copies.database.whole'), undefined, 'an installation that makes no copy has no copies\' check');
    const both = read({ copies: { database: { status: status() }, issuer: { why: 'refused' } } });
    assert.deepEqual([both['copies.database.whole']?.ok, both['copies.issuer.health']?.ok, both['copies.issuer.whole']], [true, false, undefined]);
    const archiver = (lastArchivedAt: string | null, lastFailedAt: string | null) => ({ round: { round: round({ archiver: { archived: 1, failed: 1, lastArchivedAt, lastFailedAt } }) } });
    assert.equal(state(archiver(ago(1_000), ago(2_000)), 'copies.archive'), true);
    assert.equal(state(archiver(ago(2_000), ago(1_000)), 'copies.archive'), false);
    assert.equal(state({ round: { round: round({ archiving: false }) } }, 'copies.archive'), undefined, 'no archive, no check of it');
});

test('@lesson each bound compared on what it reads, a unit either side: a share of a size, a GPU\'s memory and heat, days, hours and seconds', () => {
    const MIB = 2 ** 20;
    // The disks and the memory: a tenth free, 999 of 10,000 bytes past it, as 9.9 % and never 10 %.
    const disk = (bytes: number, free: number) => read({ volumes: { node: { bytes, free } } })['host.disk.node'];
    assert.deepEqual([disk(10_000, 1_000)?.ok, disk(10_000, 1_000)?.value], [true, '10 % free of 0 MiB']);
    assert.deepEqual([disk(10_000, 999)?.ok, disk(10_000, 999)?.value], [false, '9.9 % free of 0 MiB'], 'a byte under a tenth');
    assert.deepEqual([disk(100 * GIB, 10 * GIB)?.ok, disk(100 * GIB, 10 * GIB - 1)?.ok, disk(100 * GIB, 10 * GIB - 1)?.value], [true, false, '9.9 % free of 100 GiB']);
    const memory = (free: number) => read({ memory: { bytes: 64 * GIB, free } })['host.memory'];
    assert.deepEqual([memory(64 * GIB / 10 + 1)?.ok, memory(Math.floor(64 * GIB / 10))?.ok], [true, false], '6.4 GiB is a byte under a tenth of 64');
    // A GPU's memory in use to 98 %, a MiB over it past; its heat to 85 °C.
    const gpu = (memoryUsed: number, memoryTotal: number, temperature = 50) => read({ gpus: { gpus: [{ index: 0, name: 'G', memoryUsed, memoryTotal, temperature, utilization: 0 }] } });
    assert.deepEqual([gpu(9_800, 10_000)['host.gpu.0.memory']?.ok, gpu(9_801, 10_000)['host.gpu.0.memory']?.ok], [true, false]);
    assert.equal(gpu(9_801, 10_000)['host.gpu.0.memory']?.value, '98.1 % used of 10000 MiB', 'a used share rounded up: never 98 % past 98');
    assert.equal(gpu(24_001, 24_490)['host.gpu.0.memory']?.value, '98.1 % used of 24490 MiB');
    assert.deepEqual([gpu(1, 1000, 85)['host.gpu.0.temperature']?.ok, gpu(1, 1000, 86)['host.gpu.0.temperature']?.ok], [true, false]);
    // A certificate: 14 days left at least, to the millisecond.
    const certificate = (ms: number) => read({ certificates: { front: { ok: true, expiresAt: new Date(NOW + ms).toISOString() } } })['front.certificate'];
    assert.deepEqual([certificate(14 * 86_400_000)?.ok, certificate(14 * 86_400_000 - 1)?.ok, certificate(14 * 86_400_000 - 1)?.value?.startsWith('13 days')], [true, false, true]);
    // A whole copy within 26 h, to the millisecond, its age rounded up.
    const whole = (ms: number) => read(copies({ whole: { doneAt: ago(ms) } }))['copies.database.whole'];
    assert.deepEqual([whole(26 * 3_600_000)?.ok, whole(26 * 3_600_000 + 1)?.ok, whole(26 * 3_600_000 + 1)?.value], [true, false, 'done 26.1 h ago']);
    // Seconds: a deletion's mark, an erasure, a ready job, a statement waiting on a lock, each to the millisecond, shown rounded up.
    const late = DEFAULT_BOUNDS.deletionLateMostSeconds * 1000;
    for (const kind of ['spaces', 'projects', 'endUsers'] as const) {
        const marked = (ms: number) => read({ round: { round: round({ [kind]: { n: 2, oldest: ago(ms) } }) } })[`deletions.${kind}`];
        assert.equal(marked(KEPT_MS[kind] + late)?.ok, true, kind);
        assert.deepEqual([marked(KEPT_MS[kind] + late + 1)?.ok, marked(KEPT_MS[kind] + late + 1)?.value], [false, `2 marked, the oldest marked ${(KEPT_MS[kind] + late) / 1000 + 1} s ago`], kind);
    }
    const timed = (field: 'erasures' | 'queue' | 'locks', key: string, most: number) => {
        const at = (ms: number) => read({ round: { round: round({ [field]: { n: 1, oldest: ago(ms) } }) } })[key];
        assert.deepEqual([at(most)?.ok, at(most + 1)?.ok], [true, false], key);
        assert.match(at(most + 1)?.value ?? '', new RegExp(` ${most / 1000 + 1} s`), key);
    };
    timed('erasures', 'deletions.erasures', 3_600_000);
    // An erasure put off by design, its due still ahead: within its bound, and said so.
    const ahead = read({ round: { round: round({ erasures: { n: 2, oldest: ago(-1_800_000) } }) } })['deletions.erasures'];
    assert.deepEqual([ahead?.ok, ahead?.value], [true, '2 unfinished, none due yet']);
    timed('queue', 'worker.queue', 900_000);
    timed('locks', 'database.locks', 10_000);
    // The log off the machine within 300 s, a second over past.
    const unprotected = (seconds: number) => read(copies({ unprotected: { state: 'measured', since: ago(seconds * 1000), seconds } }))['copies.database.unprotected'];
    assert.deepEqual([unprotected(300)?.ok, unprotected(300.001)?.ok, unprotected(301)?.ok, unprotected(300.001)?.value], [true, false, false, `not off the machine for 301 s, since ${ago(300_001)}`]);
});

test('@lesson the copies\' folder, archive, orphans and log off the machine each said: a folder of another version or none, an archive not read or off, an orphan, a log past its bound or unmeasured', () => {
    const folder = (over: StatusOver) => read(copies(over))['copies.database.folder'];
    assert.deepEqual([folder({})?.ok, folder({})?.value], [true, 'done 2 h ago, of the running version 1.2.3']);
    assert.deepEqual([folder({ folder: { doneAt: null, version: null } })?.ok, folder({ folder: { doneAt: null, version: null } })?.value], [false, 'none done'], 'no whole folder copy');
    const failed = folder({ folder: { failedAt: ago(60_000), failure: 'copy_refused' } });
    assert.deepEqual([failed?.ok, failed?.value], [false, `failed at ${ago(60_000)}: copy_refused`], 'its last attempt failed after it');
    assert.equal(folder({ folder: { doneAt: ago(60_000), failedAt: ago(3_600_000), failure: 'store_slow' } })?.ok, true, 'one done after the last failed');
    const other = folder({ version: '1.2.4' });
    assert.deepEqual([other?.ok, other?.value], [false, 'done 2 h ago, of version 1.2.3, the running 1.2.4'], 'of another version than the one that runs');
    assert.deepEqual([folder({ folder: { version: null } })?.ok, folder({ folder: { version: null } })?.value], [false, 'done 2 h ago, its version unknown'], 'an older copy, of no version');
    assert.deepEqual([folder({ version: null })?.ok, folder({ version: null })?.value], [false, 'done 2 h ago, the running version unknown']);
    const archive = (state: 'archiving' | 'off' | 'unread') => read(copies({ archive: { state, waiting: 3 } }))['copies.database.archive'];
    assert.deepEqual([archive('archiving')?.ok, archive('archiving')?.value, archive('unread')?.ok, archive('unread')?.value, archive('off')?.ok], [true, 'archiving, 3 waiting', false, 'unread', false]);
    const orphans = (whole: number, folders: number) => read(copies({ whole: { orphans: whole }, folder: { orphans: folders } }))['copies.database.orphans'];
    assert.deepEqual([orphans(0, 0)?.ok, orphans(1, 0)?.ok, orphans(0, 1)?.ok, orphans(2, 1)?.value], [true, false, false, '2 of the whole copies, 1 of the folder\'s']);
    const log = (unprotected: StatusOver['unprotected']) => read(copies({ unprotected }))['copies.database.unprotected'];
    assert.deepEqual([log({ since: null, seconds: 0 })?.ok, log({ since: null, seconds: 0 })?.value], [true, 'all off the machine']);
    assert.deepEqual([log({ state: 'unknown', since: null, seconds: null })?.ok, log({ state: 'unknown', since: null, seconds: null })?.value], [false, 'unknown']);
    assert.equal(log({ state: 'unknown', since: null, seconds: null })?.rounds, undefined, 'unmeasured: the rounds every check asks');
    assert.equal(log({ seconds: 301 })?.rounds, 1, 'past its bound: told at its first round');
    assert.equal(read(copies({ prune: { heldBack: true } }))['copies.database.prune']?.value, 'done 1 h ago, held back');
});

test('@lesson the log past its bound is told at its first round, an unknown one at the bounds\' rounds; a check asks no more rounds than the bounds\'', () => {
    const watcher = new Watcher(DEFAULT_BOUNDS);
    const log = (seconds: number | null) => evaluate(readings(copies({ unprotected: seconds === null ? { state: 'unknown', since: null, seconds: null } : { since: ago(seconds * 1000), seconds } })),
        DEFAULT_BOUNDS, NOW).filter((c) => c.key === 'copies.database.unprotected');
    assert.deepEqual(watcher.observe(log(20), NOW), []);
    assert.deepEqual(watcher.observe(log(301), NOW + 60_000).map((c) => [c.kind, c.check.key]), [['alert', 'copies.database.unprotected']], 'its first round past');
    const unknown = new Watcher(DEFAULT_BOUNDS);
    assert.deepEqual(unknown.observe(log(null), NOW), [], 'unmeasured one round: a sidecar starting again');
    assert.deepEqual(unknown.observe(log(null), NOW + 60_000).map((c) => c.kind), ['alert']);
    const patient = new Watcher({ ...DEFAULT_BOUNDS, rounds: 1 });
    const past = { key: 'TEST.past', part: 'TEST', ok: false, value: '1', bound: '0', rounds: 5 };
    assert.deepEqual(patient.observe([past], NOW).map((c) => c.kind), ['alert'], 'a check asking more rounds than the bounds\' asks the bounds\'');
});

test('@lesson a lower bound of the log\'s age said so, at least and since then or earlier, and told past its bound at its first round as a measure is', () => {
    const told = (seconds: number, atLeast: boolean) => evaluate(readings(copies({ unprotected: { state: 'measured', since: ago(seconds * 1000), seconds, atLeast } })), DEFAULT_BOUNDS, NOW)
        .filter((c) => c.key === 'copies.database.unprotected');
    // A new pod's sidecar on an archive an hour behind: the oldest segment waiting closed 3481 s ago, the log the place lacks older still.
    const [behind] = told(3481, true);
    assert.deepEqual([behind?.ok, behind?.value, behind?.rounds], [false, `not off the machine for at least 3481 s, since ${ago(3_481_000)} or earlier`, 1]);
    assert.deepEqual(new Watcher(DEFAULT_BOUNDS).observe(told(3481, true), NOW).map((c) => [c.kind, c.check.value]), [['alert', behind?.value]], 'its first round');
    const [within] = told(20, true);
    assert.deepEqual([within?.ok, within?.value, within?.rounds], [true, `not off the machine for at least 20 s, since ${ago(20_000)} or earlier`, undefined]);
    // A measure whose start's log is in the place says neither.
    assert.deepEqual(told(301, false).map((c) => [c.ok, c.value]), [[false, `not off the machine for 301 s, since ${ago(301_000)}`]]);
});

test('@lesson the driver\'s check read every round: past its bound two rounds in a row an alert, its return once it answers thirty rounds in a row', () => {
    const watcher = new Watcher(DEFAULT_BOUNDS);
    const told: string[] = [];
    for (let i = 0; i < 32; i++) {
        const checks = evaluate(readings(i < 2 ? { gpus: { why: 'unresolved' } } : {}), DEFAULT_BOUNDS, NOW + i * 60_000);
        for (const change of watcher.observe(checks, NOW + i * 60_000)) told.push(`${i + 1} ${change.kind} ${change.check.key} ${change.check.value}`);
    }
    assert.deepEqual(told, ['2 alert host.gpu unresolved', '32 recovered host.gpu answers'], 'the driver failing two rounds, then answering thirty');
    assert.deepEqual(watcher.state().filter((c) => c.alert), []);
});

test('@lesson a check a round reads no more is unknown, past its bound: an alert at the bounds\' rounds, never its last green; back once read again', () => {
    const watcher = new Watcher(DEFAULT_BOUNDS);
    const checks = (over: Partial<Readings>) => evaluate(readings(over), DEFAULT_BOUNDS, NOW);
    watcher.observe(checks({}), NOW);
    // The driver fails: its GPUs are read no more, nor the certificate a part stops serving.
    const failing = checks({ gpus: { why: 'timeout' }, certificates: {} });
    assert.deepEqual(watcher.observe(failing, NOW + 60_000), [], 'one round: a part restarting');
    const alerts = watcher.observe(failing, NOW + 120_000);
    assert.deepEqual(alerts.map((c) => [c.check.key, c.check.value]), [['host.gpu', 'timeout'], ['front.certificate', 'unknown'], ['host.gpu.0.memory', 'unknown'], ['host.gpu.0.temperature', 'unknown']]);
    const shown = Object.fromEntries(watcher.state().map((c) => [c.key, [c.ok, c.value, c.alert]]));
    assert.deepEqual(shown['host.gpu.0.memory'], [false, 'unknown', true], 'its last green not kept');
    assert.deepEqual(alerts.find((c) => c.check.key === 'front.certificate')?.check.bound, '14 days left at least', 'its bound kept');
    for (let n = 3; n < 33; n++) watcher.observe(checks({}), NOW + n * 60_000);
    assert.deepEqual(watcher.state().filter((c) => c.alert), [], 'each back within its bound thirty rounds in a row');
});

test('@lesson an alert is told once a check is past its bound two rounds in a row, again a day after, and its return once it is within it thirty rounds in a row', () => {
    const watcher = new Watcher(DEFAULT_BOUNDS);
    const down: Check = { key: 'core.health', part: 'core', ok: false, value: '0 of 1 answer; refused', bound: 'answers' };
    const up: Check = { ...down, ok: true, value: 'answers' };
    assert.deepEqual(watcher.observe([down], NOW), [], 'a first failed round: a part restarting by its own probes');
    assert.deepEqual(watcher.state().map((c) => [c.ok, c.alert, c.since]), [[false, false, new Date(NOW).toISOString()]], 'past its bound since then, no alert yet');
    assert.deepEqual(watcher.observe([up], NOW + 60_000), [], 'back within the rounds: nothing told');
    assert.deepEqual(watcher.observe([down], NOW + 120_000), []);
    const alert = watcher.observe([down], NOW + 180_000);
    const since = new Date(NOW + 120_000).toISOString();
    assert.deepEqual(alert.map((c) => [c.kind, c.since]), [['alert', since]], 'since its first failed round');
    assert.deepEqual(watcher.observe([down], NOW + 240_000), [], 'told once, not each round');
    assert.deepEqual(watcher.observe([down], NOW + 180_000 + 24 * 3_600_000).map((c) => c.kind), ['reminder']);
    assert.deepEqual(watcher.observe([up], NOW + 25 * 3_600_000), [], 'within its bound one round: no return yet');
    assert.deepEqual(watcher.state().map((c) => [c.key, c.ok, c.alert, c.since]), [['core.health', true, true, since]], 'an alert still, since its first failed round');
    assert.deepEqual(watcher.observe([down], NOW + 25 * 3_600_000 + 60_000), [], 'past it again: the same alert, nothing told');
    for (let n = 2; n <= 30; n++) assert.deepEqual(watcher.observe([up], NOW + 25 * 3_600_000 + n * 60_000), [], `${n - 1} rounds within it: no return`);
    assert.deepEqual(watcher.observe([up], NOW + 25 * 3_600_000 + 31 * 60_000).map((c) => [c.kind, c.since]), [['recovered', since]], 'thirty rounds within it in a row');
    assert.deepEqual(watcher.observe([up], NOW + 26 * 3_600_000), []);
    assert.deepEqual(watcher.state().map((c) => [c.key, c.ok, c.alert, c.since]), [['core.health', true, false, null]]);
});

test('@lesson a check says counts, durations, dates, expected names and a failure\'s code: the round reads no row\'s id or text, the readings carry none', () => {
    // The round's statement names the marks' instants and counts alone, and of pg_stat_activity the channel of a LISTEN and a wait's kind.
    for (const column of ['project_id', 'end_user_id', 'cluster_id', 'name', 'subject', 'email', 'identity', 'account', 'request', 'report']) {
        assert.equal(new RegExp(`\\b[a-z]\\.${column}\\b`).test(ROUND), false, column);
    }
    assert.match(ROUND, /substring\(a\.query FROM '\^LISTEN "\(\[a-z_\]\+\)"\$'\)/);
    assert.match(ROUND, /min\(a\.query_start\)[^)]*\) FROM pg_catalog\.pg_stat_activity a\s+WHERE a\.datname = current_database\(\) AND a\.wait_event_type = 'Lock'/);
    const checks = evaluate(readings({
        health: { core: [{ ok: false, why: 'refused' }], issuer: { ok: false, status: 502, why: 'status' } },
        round: { round: round({ endUsers: { n: 3, oldest: ago(2 * 3_600_000) }, listening: [] }) },
        copies: { database: { status: status({ whole: { failedAt: ago(60_000), failure: 'store_unreachable' }, version: '1.2.4', unprotected: { since: ago(400_000), seconds: 400 } }) } },
    }), DEFAULT_BOUNDS, NOW);
    for (const check of checks) {
        assert.match(`${check.value} | ${check.bound}`, /^[A-Za-z0-9 .,:;%°_()'\-|]*$/, `${check.key}: ${check.value}`);
    }
});

test('@lesson a certificate a client refuses is past its bound whatever its days, said by why, before its days where its end is known; one it takes is held to its days alone, whatever its part answers under it', () => {
    const expiresAt = new Date(NOW + 300 * 86_400_000).toISOString();
    const certificate = (answer: Answer, bounds = DEFAULT_BOUNDS) => {
        const check = read({ certificates: { edge: answer } }, bounds)['edge.certificate'];
        return [check?.ok, check?.value, check?.bound];
    };
    const [days, bound] = ['300 days left, until 2027-10-14', '14 days left at least'];
    for (const why of ['certificate_expired', 'certificate_not_yet_valid', 'certificate_name', 'certificate_authority', 'certificate_refused'] as const) {
        assert.deepEqual(certificate({ ok: false, why }), [false, why, bound]);
        assert.deepEqual(certificate({ ok: false, why, expiresAt }), [false, `${why}; ${days}`, bound]);
        assert.deepEqual(certificate({ ok: false, why, expiresAt }, { ...DEFAULT_BOUNDS, certificateDaysLeast: 0 }), [false, `${why}; ${days}`, '0 days left at least'], 'its days within any bound');
    }
    for (const answer of [{ ok: true }, { ok: false, why: 'status', status: 503 }, { ok: false, why: 'reset' }, { ok: false, why: 'timeout' }] as const) {
        assert.deepEqual(certificate({ ...answer, expiresAt }), [true, days, bound], JSON.stringify(answer));
    }
});

test('@lesson each check says what it read and its bound as a person reads them: a well installation\'s processes, days to a date, a share of a size, seconds', () => {
    const said = Object.fromEntries(evaluate(readings(), DEFAULT_BOUNDS, NOW).map((c) => [c.key, `${c.value} | ${c.bound}`]));
    assert.deepEqual(said, {
        'core.health': '2 of 2 answer | every process answers',
        'masker.health': 'answers | answers',
        'front.certificate': '30 days left, until 2027-01-17 | 14 days left at least',
        'host.memory': '50 % free of 64 GiB | 10 % free at least',
        'host.disk.node': '50 % free of 100 GiB | 10 % free at least',
        'host.disk.database': '50 % free of 10 GiB | 10 % free at least',
        'host.gpu': 'answers | the driver answers',
        'host.gpu.0.memory': '90 % used of 1000 MiB | 98 % at most',
        'host.gpu.0.temperature': '50 °C | 85 °C at most',
        'database.health': 'answers | answers the watch\'s read',
        'deletions.spaces': 'none marked | purged within 720 s of its mark',
        'deletions.projects': 'none marked | purged within 720 s of its mark',
        'deletions.endUsers': 'none marked | purged within 832 s of its mark',
        'deletions.erasures': 'none unfinished | finished within 3600 s of its due',
        'worker.queue': 'no job waiting | taken within 900 s',
        'database.locks': 'none waiting | begun within 10 s',
        'worker.health': 'listens on its channels | listens on each of its channels',
        'copies.archive': '10 archived | the last attempt archived',
        'copies.database.health': 'answers | its status answers',
        'copies.database.whole': 'done 1 h ago | one done within 26 h',
        'copies.database.folder': 'done 2 h ago, of the running version 1.2.3 | one done of the running version, none failed since',
        'copies.database.prune': 'done 1 h ago | the last prune done',
        'copies.database.archive': 'archiving, 0 waiting | the server archives its log, its queue read',
        'copies.database.orphans': 'none | none',
        'copies.database.unprotected': `not off the machine for 20 s, since ${ago(20_000)} | off the machine within 300 s`,
    });
});

test('@lesson a check past its bound says how: the processes answering and the first one\'s failure, a reading\'s code, what waits and the oldest\'s age, the channels not listened, the last failure', () => {
    const values = Object.fromEntries(evaluate(readings({
        health: { core: [{ ok: true }, { ok: false, why: 'refused' }], issuer: { ok: false, status: 502, why: 'status' }, ner: { ok: false, why: 'malformed' }, front: [] },
        certificates: { issuer: { ok: false, why: 'tls' }, 'masker-keys': null },
        memory: null,
        volumes: { node: { why: 'unresolved' } },
        gpus: { why: 'status', status: 9 },
        round: { round: round({
            spaces: { n: 2, oldest: ago(721_000) }, erasures: { n: 1, oldest: ago(3_601_000) }, queue: { n: 4, oldest: ago(901_000) }, locks: { n: 2, oldest: ago(12_000) },
            listening: WORKER_CHANNELS.slice(1), archiver: { archived: 1, failed: 3, lastArchivedAt: ago(2_000), lastFailedAt: ago(1_000) },
        }) },
        copies: {
            database: { status: status({ whole: { failedAt: ago(60_000), failure: 'store_slow' }, prune: { doneAt: ago(7_200_000), failedAt: ago(120_000), failure: 'store_refused' } }) },
            issuer: { why: 'too_large' },
        },
    }), DEFAULT_BOUNDS, NOW).map((c) => [c.key, c.value]));
    assert.deepEqual(values, {
        'core.health': '1 of 2 answer; refused', 'issuer.health': '0 of 1 answer; status 502', 'ner.health': '0 of 1 answer; malformed', 'front.health': 'no process found',
        'issuer.certificate': 'tls', 'masker-keys.certificate': 'unknown', 'host.memory': 'unread', 'host.disk.node': 'unresolved', 'host.gpu': 'status 9',
        'database.health': 'answers', 'deletions.spaces': '2 marked, the oldest marked 721 s ago', 'deletions.projects': 'none marked', 'deletions.endUsers': 'none marked',
        'deletions.erasures': '1 unfinished, the oldest due 3601 s ago', 'worker.queue': '4 ready, the oldest waiting 901 s',
        'database.locks': '2 waiting on a lock, the oldest begun 12 s ago',
        'worker.health': `not listening on ${WORKER_CHANNELS[0]}`, 'copies.archive': `failing since ${ago(1_000)}, 3 failures counted`,
        'copies.database.health': 'answers', 'copies.database.whole': `failed at ${ago(60_000)}: store_slow`,
        'copies.database.folder': 'done 2 h ago, of the running version 1.2.3', 'copies.database.prune': `failed at ${ago(120_000)}: store_refused`,
        'copies.database.archive': 'archiving, 0 waiting', 'copies.database.orphans': 'none', 'copies.database.unprotected': `not off the machine for 20 s, since ${ago(20_000)}`,
        'copies.issuer.health': 'too_large',
    });
});

test('@lesson each check on either side of its bound to the millisecond; a failure and a success at one instant on the success\'s side, an archive never tried within, one failed from its first try past', () => {
    assert.equal(state({ round: { round: round({ queue: { n: 4, oldest: ago(900_001) } }) } }, 'worker.queue'), false);
    assert.equal(state(copies({ whole: { doneAt: ago(26 * 3_600_000 + 1) } }), 'copies.database.whole'), false);
    assert.equal(state(copies({ whole: { doneAt: ago(60_000), failedAt: ago(60_000), failure: 'store_slow' } }), 'copies.database.whole'), true, 'failed and done at one instant: the last done');
    assert.equal(state(copies({ prune: { doneAt: ago(60_000), failedAt: ago(60_000), failure: 'store_refused' } }), 'copies.database.prune'), true, 'a prune failed and one done at one instant');
    assert.equal(state(copies({ prune: { doneAt: ago(60_000), failedAt: ago(59_999), failure: 'store_refused' } }), 'copies.database.prune'), false, 'one failed a millisecond after the last done');
    assert.equal(state(copies({ folder: { doneAt: ago(60_000), failedAt: ago(59_999), failure: 'copy_refused' } }), 'copies.database.folder'), false, 'a folder\'s copy failed a millisecond after the last done');
    const archiver = (lastArchivedAt: string | null, lastFailedAt: string | null) =>
        ({ round: { round: round({ archiver: { archived: lastArchivedAt === null ? 0 : 1, failed: lastFailedAt === null ? 0 : 1, lastArchivedAt, lastFailedAt } }) } });
    assert.equal(state(archiver(ago(1_000), ago(1_000)), 'copies.archive'), true, 'failed and archived at one instant: the last archived');
    assert.equal(state(archiver(null, null), 'copies.archive'), true, 'none tried yet');
    assert.equal(state(archiver(null, ago(1_000)), 'copies.archive'), false, 'failing from its first try');
});

test('@lesson a share of no whole is none, of the least whole all; a size under a GiB in MiB; an age in tenths of an hour, rounded up; a failure with none done told whatever its instant; an installation\'s own bound said', () => {
    assert.deepEqual([read({ volumes: { node: { bytes: 0, free: 0 } } })['host.disk.node']?.value, read({ volumes: { node: { bytes: 0, free: 0 } } })['host.disk.node']?.ok], ['0 % free of 0 MiB', false]);
    assert.equal(read({ volumes: { node: { bytes: 0, free: 0 } } }, { ...DEFAULT_BOUNDS, diskFreeLeast: 0 })['host.disk.node']?.ok, true, 'none asked of none');
    const MIB = 2 ** 20;
    const volume = (bytes: number, free: number) => read({ volumes: { node: { bytes, free } } })['host.disk.node']?.value;
    assert.deepEqual([volume(512 * MIB, 36 * MIB), volume(GIB - MIB, 0), volume(GIB, 0), volume(GIB + 600 * MIB, 0)],
        ['7 % free of 512 MiB', '0 % free of 1023 MiB', '0 % free of 1 GiB', '0 % free of 2 GiB'], 'whole MiB under a GiB, whole GiB from it up');
    assert.equal(read({ memory: { bytes: 768 * MIB, free: 384 * MIB } })['host.memory']?.value, '50 % free of 768 MiB');
    const gpu = read({ gpus: { gpus: [{ index: 0, name: 'G', memoryUsed: 1, memoryTotal: 1, temperature: 50, utilization: 0 }] } })['host.gpu.0.memory'];
    assert.deepEqual([gpu?.ok, gpu?.value], [false, '100 % used of 1 MiB']);
    const whole = (doneAt: string | null, failedAt: string | null) => read(copies({ whole: { doneAt, failedAt, failure: null } }))['copies.database.whole']?.value;
    assert.equal(whole(ago(93 * 60_000), null), 'done 1.6 h ago');
    assert.equal(whole(ago(91 * 60_000), null), 'done 1.6 h ago', 'rounded up, toward its bound');
    assert.equal(whole(null, ago(60_000)), `failed at ${ago(60_000)}: other`);
    const prune = (doneAt: string | null) => read(copies({ prune: { doneAt } }))['copies.database.prune']?.value;
    assert.equal(prune(ago(93 * 60_000)), 'done 1.6 h ago');
    assert.equal(read({}, { ...DEFAULT_BOUNDS, unprotectedMostSeconds: 600 })['copies.database.unprotected']?.bound, 'off the machine within 600 s');
    assert.equal(read({}, { ...DEFAULT_BOUNDS, lockWaitMostSeconds: 15 })['database.locks']?.bound, 'begun within 15 s');
});

test('@lesson the round\'s ages by the database\'s own clock, the watch\'s clock apart from it; the watch\'s own where the round\'s instant does not read', () => {
    const queue = (now: string, oldest: string) => byKey(evaluate(readings({ round: { round: round({ now, queue: { n: 4, oldest } }) } }), DEFAULT_BOUNDS, NOW))['worker.queue'];
    const behind = queue(ago(600_000), ago(600_000 + 900_000));
    assert.deepEqual([behind?.ok, behind?.value], [true, '4 ready, the oldest waiting 900 s'], 'the database\'s clock ten minutes behind the watch\'s');
    const unread = queue('', ago(60_000));
    assert.deepEqual([unread?.ok, unread?.value], [true, '4 ready, the oldest waiting 60 s']);
});

test('@lesson a reminder each day an alert stays, not each round after one; the state says since when each check is past its bound, and nothing of one within', () => {
    const watcher = new Watcher(DEFAULT_BOUNDS);
    const down: Check = { key: 'core.health', part: 'core', ok: false, value: '0 of 1 answer; refused', bound: 'answers' };
    const well: Check = { key: 'masker.health', part: 'masker', ok: true, value: 'answers', bound: 'answers' };
    const day = 24 * 3_600_000;
    assert.deepEqual(watcher.observe([down, well], NOW), []);
    assert.deepEqual(watcher.observe([down, well], NOW + 60_000).map((c) => c.kind), ['alert']);
    assert.deepEqual(watcher.observe([down, well], NOW + 60_000 + day).map((c) => c.kind), ['reminder']);
    assert.deepEqual(watcher.observe([down, well], NOW + 120_000 + day), [], 'the round after a reminder: nothing told');
    assert.deepEqual(watcher.observe([down, well], NOW + 60_000 + 2 * day).map((c) => c.kind), ['reminder'], 'a day after the last reminder');
    assert.deepEqual(watcher.state().map((c) => [c.key, c.alert, c.since]), [['core.health', true, new Date(NOW).toISOString()], ['masker.health', false, null]]);
});
