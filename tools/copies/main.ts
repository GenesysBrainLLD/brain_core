// The copies' command, run in the database's image (deploy/copies, deploy/restore): Postgres's archive and
// restore commands, the sidecar that takes the whole copy each day, keeps the copies' days and measures the log not yet off the machine,
// the folder's copy from its tar, and the restore. Each step says what it did on one JSON line, its severity a LogSeverity's name, never a
// value of the data or a secret; the sidecar's status says a failure by its kind alone (COPY_FAILURES), its line by its words.
//   main.ts archive <path> <file>            archive_command, run in the data folder         exit 0 held, 1 not
//   main.ts fetch <series> <file> <path>     restore_command                                  exit 0 fetched, 1 none, 200 failed
//   main.ts run                              the sidecar: a whole copy a day, the days kept, the measure, its status on its port; exit 0 told to end
//   main.ts whole | prune | status           one whole copy now; the days kept now; what the place holds
//   main.ts folder                           the installation's folder from the tar on its standard input, its outcome kept
//   main.ts restore ...                      the restore (restore.ts)

import { randomBytes } from 'node:crypto';
import { closeSync, openSync, readFileSync, readdirSync, renameSync, rmSync, statSync, statfsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { invokedAsScript } from '../script.ts';
import { SettingRefused } from '../../packages/masker-wire/src/settingFiles.ts';
import {
    FolderRefused, SourceFailed, archiveHistories, archiveLog, copyFolder, copyWhole, fetchLog, folderCopiesOf, orphansOf, prune, seriesOf, serverSeries,
    serverSource, stampOf, wholesOf,
} from './copies.ts';
import type { Place } from './place.ts';
import { StoreQuiet, StoreRefused } from './s3.ts';
import { identityFrom, keptDaysOf, leavesOutOf, placeOf, recipientFrom } from './settings.ts';
import { SAMPLE_MS, Unprotected, serverLog, type Start } from './unprotected.ts';

/** One line of the copies', on the standard output or, for Postgres's two commands, its error, which its log keeps. */
export function said(severity: 'INFO' | 'WARNING' | 'ERROR' | 'ALERT', event: string, fields: Record<string, unknown> = {}, to: NodeJS.WriteStream = process.stdout): void {
    to.write(`${JSON.stringify({ severity, event, ...fields })}\n`);
}

/**
 * Why a step failed, as a line may say it: a setting's name and reason, a store's status and code, or the error's own words -- where it says
 * none, as a connection that tried each address of a name says none, the words of each attempt, else its code or its kind --, never a value.
 * Its words cut at 300 characters: a prudent bound of our own, fixed in the code.
 */
export function whyOf(error: unknown): string {
    if (error instanceof SettingRefused) return `${error.message}`;
    if (!(error instanceof Error)) return 'unknown';
    const words = error.message !== '' ? error.message
        : error instanceof AggregateError && error.errors.length > 0 ? error.errors.map((each: unknown) => whyOf(each)).join('; ')
            : String((error as NodeJS.ErrnoException).code ?? error.name);
    return words.slice(0, 300);
}

/** A step's failure as the status says it, a closed list of the status's format, which the watch reads: by its error's kind (failureOf), never its words. */
export const COPY_FAILURES = ['store_refused', 'store_unreachable', 'store_slow', 'source_failed', 'setting_refused', 'copy_refused', 'other'] as const;
export type CopyFailure = (typeof COPY_FAILURES)[number];

/**
 * The sidecar's status, `GET /status`, as the watch reads it: the series, the running version (GENESYSBRAIN_VERSION, the image's tag), the
 * last turn's end; the newest whole copy and the folder's, the last prune, each one's failure by its code, the copies orphaned; the log not
 * yet archived (pg_wal/archive_status); since when the database holds a commit the place lacks, its age (unprotected.ts); the database's volume.
 */
export type CopiesStatus = {
    readonly series: string | null;
    readonly version: string | null;
    readonly checkedAt: string | null;
    readonly whole: { readonly doneAt: string | null; readonly bytes: number | null; readonly failedAt: string | null; readonly failure: CopyFailure | null; readonly orphans: number };
    readonly folder: { readonly doneAt: string | null; readonly version: string | null; readonly failedAt: string | null; readonly failure: CopyFailure | null; readonly orphans: number };
    readonly prune: { readonly doneAt: string | null; readonly failedAt: string | null; readonly failure: CopyFailure | null; readonly heldBack: boolean };
    readonly archive: { readonly state: 'archiving' | 'off' | 'unread'; readonly waiting: number; readonly oldestAt: string | null };
    /** `atLeast` where its age is a lower bound: the log before its start, the sidecar's first sample or a day back, may hold commits unseen (unprotected.ts). */
    readonly unprotected: { readonly state: 'measured' | 'unknown'; readonly since: string | null; readonly seconds: number | null; readonly atLeast: boolean };
    readonly volume: { readonly bytes: number; readonly free: number } | null;
};

/** The network's codes for a store not reached (libuv's and getaddrinfo's): no way to it, no answer, or a connection lost on the way. */
const UNREACHED: ReadonlySet<string> = new Set(['ECONNREFUSED', 'ECONNRESET', 'ECONNABORTED', 'EHOSTUNREACH', 'EHOSTDOWN', 'ENETUNREACH', 'ENETDOWN', 'ETIMEDOUT',
    'EPIPE', 'ENOTFOUND', 'EAI_AGAIN']);
/** A folder's codes for a write it refuses (POSIX's): its permissions, a disk full or read-only, a path that is no folder. */
const REFUSED: ReadonlySet<string> = new Set(['EACCES', 'EPERM', 'EROFS', 'ENOSPC', 'EDQUOT', 'ENOTDIR', 'EISDIR']);

/** A failure's code, by its error's kind: a setting, the store's answer or silence, a way to it, a source, the folder's copy's refusal. */
export function failureOf(error: unknown): CopyFailure {
    if (error instanceof SettingRefused) return 'setting_refused';
    if (error instanceof StoreRefused) return 'store_refused';
    if (error instanceof StoreQuiet) return 'store_slow';
    if (error instanceof SourceFailed) return 'source_failed';
    if (error instanceof FolderRefused) return 'copy_refused';
    const codes = [error, ...(error instanceof AggregateError ? error.errors : [])].map((each: unknown) => String((each as NodeJS.ErrnoException | null)?.code ?? ''));
    if (codes.some((code) => UNREACHED.has(code))) return 'store_unreachable';
    if (codes.some((code) => REFUSED.has(code))) return 'store_refused';
    return 'other';
}

/**
 * A whole copy is due when the place holds none of the series done, the newest done is a day old, or it was taken
 * on another timeline than the one the server writes now, `log` -- a whole restore's, which holds no copy of its own until it takes one --,
 * a timeline being a log file's first 8 hexadecimal digits, as Postgres names the file.
 */
export const WHOLE_EVERY_MS = 24 * 3_600_000;
export function wholeDue(place: Awaited<ReturnType<Place['list']>>, series: string, log: string, now: number): boolean {
    const newest = wholesOf(place).filter((w) => w.series === series && w.done).at(-1);
    return newest === undefined || now - newest.at >= WHOLE_EVERY_MS || newest.firstLog.slice(0, 8) !== log.slice(0, 8);
}

/** What the sidecar's turns found, each part given whole anew: of the status's, and the newest whole folder copy the place holds. */
export type Turned = {
    series: string | null;
    checkedAt: string | null;
    whole: CopiesStatus['whole'];
    held: { readonly doneAt: string | null; readonly version: string | null; readonly orphans: number };
    prune: CopiesStatus['prune'];
};
export const turnedAnew = (): Turned => ({
    series: null, checkedAt: null, whole: { doneAt: null, bytes: null, failedAt: null, failure: null, orphans: 0 },
    held: { doneAt: null, version: null, orphans: 0 }, prune: { doneAt: null, failedAt: null, failure: null, heldBack: false },
});

/**
 * The setting naming the state folder, as the copies' component sets it (deploy/copies): the folder command's outcome kept there, the
 * prune's, the measure's anchor.
 */
export const STATE_FOLDER = 'GENESYSBRAIN_COPIES_STATE_FOLDER';
/**
 * The state folder's files, of its own format (FolderOutcome; CopiesStatus['prune']; the measure's anchor, anchorOf), which the sidecar
 * alone reads.
 */
export const FOLDER_KEPT = 'folder.json';
export const PRUNE_KEPT = 'prune.json';
export const MEASURE_KEPT = 'measure.json';

function stateFolderOf(env: NodeJS.ProcessEnv): string {
    const folder = env[STATE_FOLDER];
    if (folder === undefined || folder === '') throw new SettingRefused(STATE_FOLDER, 'missing');
    if (!folder.startsWith('/')) throw new SettingRefused(STATE_FOLDER, 'malformed');
    return folder;
}

/**
 * An outcome kept in the state folder: written beside its name, its user's alone, then moved to it, so that a reader finds it whole; the
 * file beside, once made, taken away where its write or its move fails, a full folder's among them.
 */
export function keep(folder: string, file: string, outcome: object): void {
    const beside = join(folder, `.${file}.${randomBytes(6).toString('hex')}`);
    const made = openSync(beside, 'wx', 0o600);
    try {
        try {
            writeFileSync(made, `${JSON.stringify(outcome)}\n`);
        } finally {
            closeSync(made);
        }
        renameSync(beside, join(folder, file));
    } catch (error) {
        rmSync(beside, { force: true });
        throw error;
    }
}

/** A folder command's outcome, as folder.json keeps it: its instant, and the version it copied or its failure's code. */
export type FolderOutcome = { readonly at: string; readonly version: string | null; readonly failure: CopyFailure | null };

const isInstant = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) && !Number.isNaN(Date.parse(value));
const isFailure = (value: unknown): value is CopyFailure => (COPY_FAILURES as readonly unknown[]).includes(value);
const fieldsOf = (value: unknown): Record<string, unknown> => (typeof value === 'object' && value !== null ? value as Record<string, unknown> : {});

function folderOutcomeOf(value: unknown): FolderOutcome | null {
    const { at, version, failure } = fieldsOf(value);
    if (!isInstant(at)) return null;
    if (failure === null && typeof version === 'string' && version !== '') return { at, version, failure };
    return isFailure(failure) && version === null ? { at, version, failure } : null;
}

/** The measure's anchor (Start, unprotected.ts) as measure.json keeps it: its instant, its position in decimal digits, whether a lower bound. */
function anchorOf(value: unknown): Start | null {
    const { at, position, atLeast } = fieldsOf(value);
    return isInstant(at) && typeof position === 'string' && /^\d+$/.test(position) && typeof atLeast === 'boolean'
        ? { at: Date.parse(at), position: BigInt(position), atLeast } : null;
}

/** The measure's anchor the state folder kept, none where its file is not there, does not read, or is torn or of another form. */
function anchorKept(state: string): Start | null {
    try {
        return anchorOf(JSON.parse(readFileSync(join(state, MEASURE_KEPT), 'utf8')));
    } catch {
        return null;
    }
}

/** The measure's anchor kept whole in the state folder each time it changes: a failure to keep it said once, until one is kept again. */
function anchorKeeper(state: string): (anchor: Start) => void {
    let failing = false;
    return (anchor) => {
        try {
            keep(state, MEASURE_KEPT, { at: new Date(anchor.at).toISOString(), position: String(anchor.position), atLeast: anchor.atLeast });
            failing = false;
        } catch (error) {
            if (!failing) said('ALERT', 'copies_state_unkept', { file: MEASURE_KEPT, why: whyOf(error) });
            failing = true;
        }
    };
}

function pruneOutcomeOf(value: unknown): CopiesStatus['prune'] | null {
    const { doneAt, failedAt, failure, heldBack } = fieldsOf(value);
    const instant = (v: unknown): v is string | null => v === null || isInstant(v);
    if (!instant(doneAt) || !instant(failedAt) || typeof heldBack !== 'boolean' || (failure !== null && !isFailure(failure)) || (failure === null) !== (failedAt === null)) return null;
    return { doneAt, failedAt, failure, heldBack };
}

/**
 * A file of the state folder as the sidecar reads it: its outcome; null where none is kept and none ever read; or lost -- unreadable,
 * malformed, or gone once read --, from the first reading that finds it so, never the outcome it held.
 */
export class Kept<T> {
    private readonly path: string;
    private readonly valid: (value: unknown) => T | null;
    private seen = false;
    private lostAt: string | null = null;
    constructor(path: string, valid: (value: unknown) => T | null) {
        this.path = path;
        this.valid = valid;
    }

    read(now: Date): { readonly outcome: T; readonly lostAt?: undefined } | { readonly lostAt: string } | null {
        let text: string | null;
        try {
            text = readFileSync(this.path, 'utf8');
        } catch (error) {
            text = (error as NodeJS.ErrnoException).code === 'ENOENT' ? null : '';
        }
        if (text === null && !this.seen) return null;
        let outcome: T | null = null;
        try {
            outcome = text === null ? null : this.valid(JSON.parse(text));
        } catch {
            outcome = null;
        }
        if (outcome === null) {
            this.lostAt ??= now.toISOString();
            return { lostAt: this.lostAt };
        }
        this.seen = true;
        this.lostAt = null;
        return { outcome };
    }
}

/**
 * The sidecar's one turn: what the place holds read again, the timelines' histories it lacks archived (`histories`), its orphans said, a
 * whole copy taken where one is due, then the days kept, their outcome kept in the state folder (`state`) where named. Where none is due, a
 * copy is done within its day on the server's timeline: a failure an earlier turn said, a copy's or a reading's, is cleared.
 */
export async function turn(place: Place, turned: Turned, take: () => Promise<{ series: string; log: string; copy: () => Promise<{ bytes: number }> }>, keptDays: number,
    now: () => Date, histories: (series: string) => Promise<readonly string[]> = async () => [], state: string | null = null): Promise<void> {
    const held = await place.list('');
    const { series, log, copy } = await take();
    turned.series = series;
    const archived = await histories(series);
    if (archived.length > 0) said('INFO', 'copies_histories_archived', { files: archived });
    const orphans = orphansOf(held, now().getTime());
    if (orphans.whole.length + orphans.folder.length > 0) said('ALERT', 'copies_orphans', orphans);
    const newest = wholesOf(held).filter((w) => w.series === series && w.done).at(-1);
    const folder = folderCopiesOf(held).filter((f) => f.data && f.done).at(-1);
    const object = (name: string): (typeof held)[number] | undefined => held.find((h) => h.name === name);
    turned.held = { doneAt: folder === undefined ? null : new Date(folder.at).toISOString(), version: folder?.version ?? null, orphans: orphans.folder.length };
    turned.whole = { ...turned.whole, doneAt: newest === undefined ? null : object(`${newest.folder}/done`)?.modifiedAt ?? null,
        bytes: newest === undefined ? null : object(`${newest.folder}/data`)?.bytes ?? null, orphans: orphans.whole.length };
    if (wholeDue(held, series, log, now().getTime())) {
        try {
            const done = await copy();
            turned.whole = { ...turned.whole, doneAt: now().toISOString(), bytes: done.bytes };
        } catch (error) {
            turned.whole = { ...turned.whole, failedAt: now().toISOString(), failure: failureOf(error) };
            said('ALERT', 'copies_whole_failed', { why: whyOf(error) });
            return;
        }
        try {
            const pruned = await prune(place, keptDays, now());
            turned.prune = { ...turned.prune, doneAt: now().toISOString(), heldBack: pruned.heldBack.length > 0 };
            said('INFO', 'copies_pruned', pruned);
            if (pruned.heldBack.length > 0) said('ALERT', 'copies_prune_held_back', { series: pruned.heldBack });
        } catch (error) {
            turned.prune = { ...turned.prune, failedAt: now().toISOString(), failure: failureOf(error) };
            said('ALERT', 'copies_prune_failed', { why: whyOf(error) });
        }
        if (state !== null) {
            try {
                keep(state, PRUNE_KEPT, turned.prune);
            } catch (error) {
                said('ALERT', 'copies_state_unkept', { file: PRUNE_KEPT, why: whyOf(error) });
            }
        }
    } else {
        turned.whole = { ...turned.whole, failedAt: null, failure: null };
    }
    turned.checkedAt = now().toISOString();
}

/**
 * The server the environment names as a turn reads it, its series and log file alone; and a whole copy of it, its source started only when
 * one is taken. `begun` is then given what gives the copy up: its source stopped, so that the place takes away what it holds of it as of
 * any copy that fails, and its end waited for; one whose archive has all been read goes on, to its record where its source ended well.
 */
export async function wholeNow(place: Place, env: NodeJS.ProcessEnv,
    begun: (giveUp: () => Promise<unknown>) => void = () => undefined): Promise<{ series: string; log: string; copy: () => Promise<{ bytes: number }> }> {
    const { series, log } = await serverSeries(env);
    return {
        series,
        log,
        copy: async () => {
            const startedAt = new Date();
            const recipient = recipientFrom(env);
            const source = await serverSource(`genesysbrain copy ${stampOf(startedAt)}`, env);
            const copying = copyWhole(place, recipient, source, startedAt, () => new Date());
            begun(() => {
                source.stop();
                return copying;
            });
            const done = await copying;
            said('INFO', 'copies_whole_done', { name: done.name, bytes: done.bytes, seconds: done.seconds, points: done.points });
            return done;
        },
    };
}

/**
 * The pause between two of the sidecar's turns, so that a whole copy starts within it of being due, a turn's own time aside: a prudent
 * period of our own, fixed in the code.
 */
const TURN_MS = 10 * 60_000;

/**
 * The log's segments Postgres holds for its archive and has not archived yet, read where it marks them (`pg_wal/archive_status`, a `.ready`
 * file each): how many, and since when the oldest waits. Null where the data folder is not named or not read. Listed, then each read: one
 * gone in between, its archive done and its mark renamed, waits no more.
 */
export function waitingOf(pgdata: string | undefined): { waiting: number; oldestAt: string | null } | null {
    if (pgdata === undefined || pgdata === '') return null;
    try {
        const folder = join(pgdata, 'pg_wal', 'archive_status');
        const times = readdirSync(folder).filter((name) => name.endsWith('.ready')).flatMap((name) => {
            try {
                return [statSync(join(folder, name)).mtimeMs];
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
                throw error;
            }
        });
        return { waiting: times.length, oldestAt: times.length === 0 ? null : new Date(Math.min(...times)).toISOString() };
    } catch {
        return null;
    }
}

/** The archive as the status says it: unread where its folder is not read, off where the server's last reading says it archives nothing. */
export function archiveOf(pgdata: string | undefined, archives: boolean | null): CopiesStatus['archive'] {
    const waiting = waitingOf(pgdata);
    if (waiting === null) return { state: 'unread', waiting: 0, oldestAt: null };
    return { state: archives === false ? 'off' : 'archiving', ...waiting };
}

/** The sidecar as it runs: its state folder, its turns' findings, the folder command's outcome as it reads it, its measure, what it reads. */
export type Sidecar = {
    readonly state: string; readonly turned: Turned; readonly folder: Kept<FolderOutcome>; readonly measure: Unprotected;
    readonly version: string | null; readonly pgdata: string | undefined; readonly data: string | undefined;
};

/**
 * The sidecar the environment names, what its state folder kept read back: the prune's outcome, an unreadable one a failure, never a
 * success; the measure's anchor, which a torn or foreign file gives none, so that the measure starts as a new pod's.
 */
export function sidecarOf(env: NodeJS.ProcessEnv, now: Date): Sidecar {
    const state = stateFolderOf(env);
    const turned = turnedAnew();
    const before = new Kept(join(state, PRUNE_KEPT), pruneOutcomeOf).read(now);
    if (before !== null) turned.prune = before.lostAt === undefined ? before.outcome : { doneAt: null, failedAt: before.lostAt, failure: 'other', heldBack: false };
    const measure = new Unprotected(anchorKept(state), anchorKeeper(state));
    const version = env['GENESYSBRAIN_VERSION'];
    return { state, turned, folder: new Kept(join(state, FOLDER_KEPT), folderOutcomeOf), measure, version: version === undefined || version === '' ? null : version,
        pgdata: env['PGDATA'], data: env['GENESYSBRAIN_COPIES_DATA_FOLDER'] };
}

/**
 * The sidecar's status at an instant. The folder's: the outcome its command kept, else the newest whole folder copy the place holds -- a
 * failure kept, or its file lost, said by its code beside that copy. The measure, by the closing of the oldest segment waiting for the
 * archive too. The database's volume, read at each ask where it is named.
 */
export function statusOf(sidecar: Sidecar, now: Date): CopiesStatus {
    const { turned, measure } = sidecar;
    const kept = sidecar.folder.read(now);
    const outcome = kept === null || kept.lostAt !== undefined ? null : kept.outcome;
    const folder = outcome !== null && outcome.failure === null
        ? { doneAt: outcome.at, version: outcome.version, failedAt: null, failure: null }
        : { doneAt: turned.held.doneAt, version: turned.held.version, failedAt: outcome?.at ?? kept?.lostAt ?? null, failure: outcome?.failure ?? (kept === null ? null : 'other' as const) };
    let volume: CopiesStatus['volume'] = null;
    if (sidecar.data !== undefined && sidecar.data !== '') {
        try {
            const fs = statfsSync(sidecar.data);
            volume = { bytes: fs.blocks * fs.bsize, free: fs.bavail * fs.bsize };
        } catch {
            volume = null;
        }
    }
    const archive = archiveOf(sidecar.pgdata, measure.archives());
    return {
        series: turned.series, version: sidecar.version, checkedAt: turned.checkedAt, whole: turned.whole, folder: { ...folder, orphans: turned.held.orphans },
        prune: turned.prune, archive, unprotected: measure.at(now.getTime(), archive.oldestAt === null ? null : Date.parse(archive.oldestAt)), volume,
    };
}

/** The measure's samples, one each SAMPLE_MS however long a reading takes; a failure to read the server said once, until a reading comes back. */
async function sampled(measure: Unprotected, env: NodeJS.ProcessEnv): Promise<never> {
    for (let failing = false; ;) {
        const started = Date.now();
        try {
            measure.took(await serverLog(env));
            if (failing) said('INFO', 'copies_measure_read');
            failing = false;
        } catch (error) {
            measure.took(null);
            if (!failing) said('ALERT', 'copies_measure_failed', { why: whyOf(error) });
            failing = true;
        }
        await new Promise((resolve) => setTimeout(resolve, Math.max(0, started + SAMPLE_MS - Date.now())));
    }
}

/**
 * How long a sidecar told to end waits for what it gives up first, as for a bucket's answer: a prudent bound of our own, fixed in the code,
 * within the half minute Kubernetes gives a pod that names no grace of its own, as the database's. No bound of ours ends a call on a file
 * that the system does not return, as on a mounted disk that does not answer: Node waits for it as it exits, up to the pod's grace.
 */
const GIVEN_UP_MS = 10_000;

/**
 * A sidecar serves until it is told to end, then ends at once, whatever it is at, but for `first`, what it gives up before it does, waited
 * for GIVEN_UP_MS at most. As the first process of its container the kernel gives it no signal it does not ask for: asking for none, it
 * would keep the pod it stands in, the masker's or the database's, for the whole of its grace each time the pod ends. It is told by the
 * signal its image names: the database's, Postgres's own, names SIGINT; one that names none, SIGTERM.
 */
export const servesUntilTold = (first: () => Promise<unknown> = async () => undefined): Promise<number> => new Promise(() => {
    const end = () => { process.exit(0); };
    for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => {
        setTimeout(end, GIVEN_UP_MS);
        void first().finally(end);
    });
});

async function main(args: readonly string[], env: NodeJS.ProcessEnv): Promise<number> {
    const [command, ...rest] = args;
    if (command === 'archive' && rest.length === 2) {
        try {
            const place = placeOf(env);
            const held = await archiveLog(place, recipientFrom(env), seriesOf('.'), rest[0] as string, rest[1] as string);
            place.close();
            if (held === 'held') said('INFO', 'copies_log_held', { file: rest[1] }, process.stderr);
            return 0;
        } catch (error) {
            said('ERROR', 'copies_log_failed', { file: rest[1], why: whyOf(error) }, process.stderr);
            return 1;
        }
    }
    if (command === 'fetch' && rest.length === 3) {
        try {
            const place = placeOf(env);
            const fetched = await fetchLog(place, identityFrom(env), rest[0] as string, rest[1] as string, rest[2] as string);
            place.close();
            return fetched ? 0 : 1;
        } catch (error) {
            said('ERROR', 'copies_fetch_failed', { file: rest[1], why: whyOf(error) }, process.stderr);
            // Past 125: Postgres takes it for its restore command's failure and stops recovering, never for a file the archive lacks.
            return 200;
        }
    }
    if (command === 'folder' && rest.length === 0) {
        // Refused first where the sidecar could not read its outcome; any failure past that kept by its code, its words on its line alone.
        const state = stateFolderOf(env);
        const at = new Date();
        let place: Place | null = null;
        let outcome: FolderOutcome;
        try {
            place = placeOf(env);
            const done = await copyFolder(place, recipientFrom(env), process.stdin as AsyncIterable<Buffer>, leavesOutOf(env), at);
            said('INFO', 'copies_folder_done', { name: done.name, version: done.version, entries: done.entries, bytes: done.bytes, leftOut: done.leftOut });
            outcome = { at: at.toISOString(), version: done.version, failure: null };
        } catch (error) {
            said('ERROR', 'copies_folder_failed', { why: whyOf(error) });
            outcome = { at: at.toISOString(), version: null, failure: failureOf(error) };
        } finally {
            place?.close();
        }
        keep(state, FOLDER_KEPT, outcome);
        return outcome.failure === null ? 0 : 1;
    }
    if (command === 'whole' && rest.length === 0) {
        const place = placeOf(env);
        await (await wholeNow(place, env)).copy();
        place.close();
        return 0;
    }
    if (command === 'prune' && rest.length === 0) {
        const place = placeOf(env);
        const pruned = await prune(place, keptDaysOf(env), new Date());
        place.close();
        said('INFO', 'copies_pruned', pruned);
        if (pruned.heldBack.length > 0) said('ALERT', 'copies_prune_held_back', { series: pruned.heldBack });
        return 0;
    }
    if (command === 'status' && rest.length === 0) {
        const place = placeOf(env);
        const held = await place.list('');
        place.close();
        for (const w of wholesOf(held)) said('INFO', 'copies_whole_held', { name: w.folder, done: w.done });
        for (const f of folderCopiesOf(held)) said('INFO', 'copies_folder_held', { name: f.folder, version: f.version, done: f.data && f.done });
        said('INFO', 'copies_held', { place: place.where, objects: held.length, bytes: held.reduce((n, h) => n + h.bytes, 0) });
        return 0;
    }
    if (command === 'run' && rest.length === 0) {
        // Told in the middle of a whole copy, it gives it up and ends as the copy does, before the turn says a failure that is none: the next
        // start's first turn takes one anew, one being due still. A copy whose archive was all read by then goes on to its record: it is whole,
        // and no other is taken until one is due. In the middle of a pruning, it leaves the rest to the next whole copy's.
        let giveUp = async (): Promise<unknown> => undefined;
        void servesUntilTold(() => giveUp());
        // The status's port, of TCP's range: deploy/copies gives 9187.
        const port = Number(env['GENESYSBRAIN_COPIES_STATUS_PORT']);
        if (!Number.isInteger(port) || port < 1 || port > 65535) throw new SettingRefused('GENESYSBRAIN_COPIES_STATUS_PORT', 'malformed');
        const place = placeOf(env);
        const recipient = recipientFrom(env);
        const keptDays = keptDaysOf(env);
        const sidecar = sidecarOf(env, new Date());
        createServer((request, response) => {
            response.writeHead(request.url === '/status' ? 200 : 404, { 'content-type': 'application/json' });
            response.end(request.url === '/status' ? JSON.stringify(statusOf(sidecar, new Date())) : '{}');
        }).listen(port);
        said('INFO', 'copies_started', { place: place.where, keptDays });
        void sampled(sidecar.measure, env);
        for (;;) {
            await turn(place, sidecar.turned, () => wholeNow(place, env, (by) => { giveUp = by; }), keptDays, () => new Date(), (series) => archiveHistories(place, recipient, series, env['PGDATA']),
                sidecar.state).catch((error: unknown) => {
                sidecar.turned.whole = { ...sidecar.turned.whole, failedAt: new Date().toISOString(), failure: failureOf(error) };
                said('ALERT', 'copies_turn_failed', { why: whyOf(error) });
            });
            await new Promise((resolve) => setTimeout(resolve, TURN_MS));
        }
    }
    if (command === 'restore') {
        const { restoreMain } = await import('./restore.ts');
        return restoreMain(rest, env);
    }
    process.stderr.write('usage: main.ts archive <path> <file> | fetch <series> <file> <path> | run | whole | prune | status | folder | restore ...\n');
    return 2;
}

if (invokedAsScript(import.meta.filename)) {
    main(process.argv.slice(2), process.env).then((code) => { process.exitCode = code; }, (error: unknown) => {
        said('ERROR', 'copies_failed', { why: whyOf(error) });
        process.exitCode = 1;
    });
}
