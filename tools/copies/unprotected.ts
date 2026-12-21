// How long the database has held a commit not yet off the machine, as the copies' sidecar measures it for the five minutes the watch holds
// it to. Each sample reads, in one statement, the server's snapshot of its transactions, then its insert position, with its instant,
// and the end of the last segment of its timeline its archive took, by pg_stat_archiver's last file or the newest pg_wal/archive_status
// marks done. A sample after which a transaction holding an XID ended starts a measure from the sample before, its log at most at its own
// position: the alert up to a sample early, never late; log with no commit starts none. The first sample since the sidecar started starts
// one too, a lower bound from its instant or the closing of the oldest segment waiting, the log before it of commits unseen. A start goes
// once the place holds its log: at or below that end, or past it by records of the next segment, read in pg_wal, none ending a transaction.
// Those older than a day make one, a lower bound. Unknown where psql fails or the newest sample is older than two samples' time. The oldest
// start, the measure's anchor, goes to its keeper each time it changes; a restart reads it back where the first sample since is later,
// holds its log and reads an end.

import { closeSync, openSync, readSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { CopiesStatus } from './main.ts';
import { asked } from './copies.ts';

/** The time between two samples: a thirtieth of the five minutes, the measure's own precision. */
export const SAMPLE_MS = 10_000;
/** How long starts are kept: a day, the whole copies' own period, past which a measure says a day at least. */
export const KEPT_MS = 24 * 3_600_000;
/** A segment's long page header (the log's format, PostgreSQL's xlog_internal.h, SizeOfXLogLongPHD): a position just past it holds no record of its segment. */
const LONG_PAGE_HEADER = 40n;
/**
 * The log's layout (PostgreSQL's xlog_internal.h and xlogrecord.h): a page header's flags, its rest of a record and its long header; a
 * page's short header and a record's header, in bytes, and its manager's byte in it (xl_rmid); RM_XACT_ID (rmgrlist.h), the manager of
 * every commit, abort and prepare.
 */
const FIRST_IS_CONTRECORD = 0x0001;
const LONG_HEADER = 0x0002;
const SHORT_PAGE_HEADER = 24;
const RECORD_HEADER = 24;
const MANAGER = 17;
const TRANSACTIONS = 1;
/** How much of a segment's head a sample reads at most: a mebibyte, a prudent bound of our own on a read each sample. */
const OPENING_BYTES = 1 << 20;

/** The server's transactions as `pg_current_snapshot()` gives them: its xmin, its xmax, the top-level transactions in progress. */
export type Snapshot = { readonly xmin: bigint; readonly xmax: bigint; readonly running: readonly bigint[] };

/** The head of a segment as a sample reads it in pg_wal: the segment's start, and its bytes from there, as far as the server flushed them. */
export type Opening = { readonly start: bigint; readonly bytes: Buffer };

/**
 * What one sample reads of the server: its instant (ms), its snapshot, its insert position, its timeline (a log file's first 8 hexadecimal
 * digits), the last file it archived and the newest segment it marks done, whether it archives, its segments' size, the head of the segment
 * past the newest archived.
 */
export type ServerLog = {
    readonly at: number; readonly snapshot: Snapshot; readonly position: bigint; readonly timeline: string; readonly archived: string | null;
    readonly done: string | null; readonly archiving: boolean; readonly segmentBytes: bigint; readonly opening: Opening | null;
};

/** A position of the log as Postgres writes one (`X/Y`, hexadecimal): its byte. */
export function positionOf(lsn: string): bigint {
    const m = /^([0-9A-F]{1,8})\/([0-9A-F]{1,8})$/.exec(lsn);
    if (m === null) throw new Error('no position of the log');
    return (BigInt(`0x${m[1]}`) << 32n) + BigInt(`0x${m[2]}`);
}

/** Where the log a file of it ends, a segment's end; null for a timeline's history, a partial segment or a backup's label, which end none. */
export function archivedEndOf(file: string | null, segmentBytes: bigint): bigint | null {
    if (file === null || !/^[0-9A-F]{24}$/.test(file)) return null;
    return (BigInt(`0x${file.slice(8, 16)}`) * (0x1_0000_0000n / segmentBytes) + BigInt(`0x${file.slice(16, 24)}`) + 1n) * segmentBytes;
}

/** Where the newest of the files a timeline's log ends: the files of another timeline, or that are no segment, end none. */
export function newestEndOf(files: readonly (string | null)[], timeline: string, segmentBytes: bigint): bigint | null {
    let newest: bigint | null = null;
    for (const file of files) {
        const end = file !== null && file.startsWith(timeline) ? archivedEndOf(file, segmentBytes) : null;
        if (end !== null && (newest === null || end > newest)) newest = end;
    }
    return newest;
}

/**
 * Whether a segment's log from its long page header up to `upTo` bytes, read from its start, ends no transaction: each page the segment's
 * own by its header's address, the first opening with no rest of a record, each record whole and none the transactions' manager's, its
 * header split across a page where Postgres splits it, the last ending at `upTo`.
 */
export function endsNoTransaction(head: Buffer, start: bigint, upTo: number, segmentBytes: bigint): boolean {
    if (head.length < Number(LONG_PAGE_HEADER) || upTo > head.length) return false;
    const block = head.readUInt32LE(36);
    // The rest of a record the page at `at` opens with, 0 for none; null where its header is not the segment's own page there, long at the
    // segment's start alone, or flags a rest of no length.
    const restAt = (at: number): number | null => {
        if (at + SHORT_PAGE_HEADER > head.length) return null;
        const info = head.readUInt16LE(at + 2);
        if (head.readBigUInt64LE(at + 8) !== start + BigInt(at) || ((info & LONG_HEADER) !== 0) !== (at === 0)) return null;
        const rest = head.readUInt32LE(at + 16);
        return (info & FIRST_IS_CONTRECORD) === 0 ? 0 : rest === 0 ? null : rest;
    };
    if (block < 1024 || (block & (block - 1)) !== 0 || BigInt(head.readUInt32LE(32)) !== segmentBytes || restAt(0) !== 0) return false;
    let at = Number(LONG_PAGE_HEADER);
    while (at < upTo) {
        // A record starts at any 8-aligned place with its length there; where fewer than its header's 24 bytes are left on the page, 8 or
        // 16, the header goes on past the next page's header, its manager with it.
        const manager = at + MANAGER + (block - (at % block) < RECORD_HEADER ? SHORT_PAGE_HEADER : 0);
        if (manager >= head.length) return false;
        let left = head.readUInt32LE(at);
        if (left < RECORD_HEADER || head.readUInt8(manager) === TRANSACTIONS) return false;
        // The record page after page, each page it goes on in opening with its rest.
        while (left > block - (at % block)) {
            left -= block - (at % block);
            at += block - (at % block);
            if (restAt(at) !== left) return false;
            at += SHORT_PAGE_HEADER;
        }
        at = Math.ceil((at + left) / 8) * 8;
        if (at % block === 0 && at < upTo) {
            if (restAt(at) !== 0) return false;
            at += SHORT_PAGE_HEADER;
        }
    }
    return at === upTo;
}

/**
 * The head of the segment past the newest of the timeline's files archived, read in the data folder (PGDATA) up to the position the server
 * flushed, a mebibyte at most; null where none is read.
 */
export function openingOf(pgdata: string | undefined, timeline: string, files: readonly (string | null)[], flushed: bigint, segmentBytes: bigint): Opening | null {
    const start = newestEndOf(files, timeline, segmentBytes);
    if (pgdata === undefined || pgdata === '' || start === null || flushed <= start) return null;
    const perId = 0x1_0000_0000n / segmentBytes;
    const hex = (n: bigint): string => n.toString(16).toUpperCase().padStart(8, '0');
    const bytes = Buffer.alloc(flushed - start < BigInt(OPENING_BYTES) ? Number(flushed - start) : OPENING_BYTES);
    try {
        const file = openSync(join(pgdata, 'pg_wal', `${timeline}${hex(start / segmentBytes / perId)}${hex((start / segmentBytes) % perId)}`), 'r');
        try {
            return { start, bytes: bytes.subarray(0, readSync(file, bytes, 0, bytes.length, 0)) };
        } finally {
            closeSync(file);
        }
    } catch {
        return null;
    }
}

/** A snapshot as Postgres writes one (`xmin:xmax:xip,...`, decimal digits). */
export function snapshotOf(text: string): Snapshot {
    const m = /^(\d{1,20}):(\d{1,20}):((?:\d{1,20}(?:,\d{1,20})*)?)$/.exec(text);
    if (m === null) throw new Error('no snapshot of the server');
    return { xmin: BigInt(m[1] as string), xmax: BigInt(m[2] as string), running: m[3] === '' ? [] : (m[3] as string).split(',').map(BigInt) };
}

/**
 * Whether a transaction holding an XID ended between two snapshots: one in progress at the first and not at the second, or one at or past
 * the first's xmax and below the second's not in progress at the second. An abort, or a subtransaction's XID, which no snapshot lists,
 * counts as one, early; XIDs gone back, another server's, count as one.
 */
export function ended(before: Snapshot, after: Snapshot): boolean {
    if (after.xmax < before.xmax) return true;
    const now = new Set(after.running);
    if (before.running.some((xid) => !now.has(xid))) return true;
    return BigInt(after.running.filter((xid) => xid >= before.xmax).length) < after.xmax - before.xmax;
}

/**
 * The newest segment the server marks archived in its data folder (`pg_wal/archive_status`, a `.done` file each), by its name alone, the
 * highest timeline's first; null where none is marked or the folder is not named or read.
 */
export function doneOf(pgdata: string | undefined): string | null {
    if (pgdata === undefined || pgdata === '') return null;
    try {
        const done = readdirSync(join(pgdata, 'pg_wal', 'archive_status')).filter((name) => /^[0-9A-F]{24}\.done$/.test(name)).sort();
        return done.length === 0 ? null : (done.at(-1) as string).slice(0, 24);
    } catch {
        return null;
    }
}

/**
 * One sample of the server the environment names, read by psql within half a sample's time, its data folder's marks (PGDATA) beside. The
 * snapshot is the statement's own, which Postgres takes as the statement starts, before it reads any of its values: a commit it shows
 * ended has its record before the position read after it.
 */
export async function serverLog(env: NodeJS.ProcessEnv): Promise<ServerLog> {
    const answer = await asked('SELECT floor(extract(epoch FROM now()) * 1000)::bigint, pg_current_snapshot(), pg_current_wal_insert_lsn(), '
        + 'pg_current_wal_flush_lsn(), pg_walfile_name(pg_current_wal_insert_lsn()), coalesce(last_archived_wal, \'\'), current_setting(\'archive_mode\'), '
        + '(SELECT setting FROM pg_settings WHERE name = \'wal_segment_size\') FROM pg_stat_archiver', env, 'the server\'s log', SAMPLE_MS / 2);
    const [at, snapshot, lsn, flushed, file, archived, mode, segment] = answer.split('|');
    if (!/^\d+$/.test(at ?? '') || !/^[0-9A-F]{24}$/.test(file ?? '') || !/^(on|off|always)$/.test(mode ?? '') || !/^\d+$/.test(segment ?? '')) {
        throw new Error('the server\'s log was not read');
    }
    const timeline = (file as string).slice(0, 8);
    const last = archived === '' ? null : archived ?? null;
    const done = doneOf(env['PGDATA']);
    const segmentBytes = BigInt(segment as string);
    return { at: Number(at), snapshot: snapshotOf(snapshot ?? ''), position: positionOf(lsn ?? ''), timeline, archived: last, done, archiving: mode !== 'off',
        segmentBytes, opening: openingOf(env['PGDATA'], timeline, [last, done], positionOf(flushed ?? ''), segmentBytes) };
}

/** Where a measure starts: its instant (ms), a position of the log at or past its own, and whether log of commits unseen went before it. */
export type Start = { readonly at: number; readonly position: bigint; readonly atLeast: boolean };

/** The sidecar's measure: its starts whose log the place lacks, its last sample's instant and snapshot, the furthest end archived it saw. */
export class Unprotected {
    private starts: Start[] = [];
    private last: { readonly at: number; readonly snapshot: Snapshot } | null = null;
    private archivedEnd: bigint | null = null;
    private failing = false;
    private archiving: boolean | null = null;
    private kept: Start | null;
    private readonly keep: (anchor: Start) => void;

    /** A measure that starts from the anchor a restart read back, where one is, and hands each anchor of its own to `keep`. */
    constructor(kept: Start | null = null, keep: (anchor: Start) => void = () => undefined) {
        this.kept = kept;
        this.keep = keep;
    }

    /** A sample taken, or null where the server could not be read. */
    took(log: ServerLog | null): void {
        this.failing = log === null;
        if (log === null) return;
        this.archiving = log.archiving;
        // The end archived only grows, read of the server's own timeline: an older one's segment, past where the server's left it, ends none
        // of its log; a backup's label or a history archived last hides no segment the server marks done.
        const end = newestEndOf([log.archived, log.done], log.timeline, log.segmentBytes);
        if (end !== null && (this.archivedEnd === null || end > this.archivedEnd)) this.archivedEnd = end;
        const anchor = this.starts[0];
        const last = this.last;
        this.last = { at: log.at, snapshot: log.snapshot };
        if (last === null) {
            // The first sample since the sidecar started: the anchor a restart read back where this sample does not belie it -- taken before
            // it, of log it holds, else another server's -- and reads an end, with none its log perhaps in the place; then its own start, a
            // lower bound, the log before it of commits it never saw.
            const kept = this.kept;
            this.kept = null;
            if (kept !== null && kept.at < log.at && kept.position <= log.position && this.archivedEnd !== null) this.starts.push(kept);
            this.starts.push({ at: log.at, position: log.position, atLeast: true });
        } else if (ended(last.snapshot, log.snapshot)) {
            // A transaction ended since the last sample: after the last one's snapshot, its record before this one's position.
            this.starts.push({ at: last.at, position: log.position, atLeast: false });
        }
        // A start goes once the place holds its log; those older than a day make one, a day old, a lower bound.
        this.starts = this.starts.filter((start) => !this.inPlace(start.position, log));
        const old = this.starts.filter((start) => start.at < log.at - KEPT_MS);
        if (old.length > 0) this.starts.splice(0, old.length, { at: log.at - KEPT_MS, position: (old.at(-1) as Start).position, atLeast: true });
        const oldest = this.starts[0];
        if (oldest !== undefined && oldest !== anchor) this.keep(oldest);
    }

    /** Whether the server archives, as its last reading said; null where none said it. */
    archives(): boolean | null {
        return this.archiving;
    }

    /**
     * The measure at `now`, the oldest segment waiting for the archive closed at `waiting` (ms) where one waits: since when the database
     * holds a commit the place lacks, its age in whole seconds, rounded up, and whether it is a lower bound, log of commits unseen before it.
     */
    at(now: number, waiting: number | null = null): CopiesStatus['unprotected'] {
        if (this.failing || this.last === null || now - this.last.at > 2 * SAMPLE_MS) return { state: 'unknown', since: null, seconds: null, atLeast: false };
        const oldest = this.starts[0];
        if (oldest === undefined) return { state: 'measured', since: null, seconds: 0, atLeast: false };
        // A lower bound starts at the closing of the oldest segment waiting where it closed before: commits unseen may be in its log.
        const since = oldest.atLeast ? Math.min(oldest.at, waiting ?? oldest.at) : oldest.at;
        return { state: 'measured', since: new Date(since).toISOString(), seconds: Math.max(0, Math.ceil((now - since) / 1000)), atLeast: oldest.atLeast };
    }

    /**
     * Whether the place holds the log up to a position: at or below the end archived, to the page header, or past it by records of the
     * segment that opens there, as the sample read it, none ending a transaction -- a standby snapshot, a checkpoint, a page written whole.
     */
    private inPlace(position: bigint, log: ServerLog): boolean {
        const end = this.archivedEnd;
        if (end === null) return false;
        if (position <= end + LONG_PAGE_HEADER) return true;
        const opening = log.opening;
        return opening !== null && opening.start === end && endsNoTransaction(opening.bytes, end, Number(position - end), log.segmentBytes);
    }
}
