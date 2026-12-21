// The watch's one statement a round on the database: read-only, as the core's role, straight to the database
// and never through the pooler, whose sessions are the requests'. It reads what the worker owes and has not done -- a deletion's mark past
// its kept period, an account's erasure unfinished, the ingest's oldest job ready --, whether the worker listens on each of its channels,
// the statements waiting on a lock, and the log archive's counters; counts and instants alone, never a row's id or value.

import { spawn } from 'node:child_process';
import { failureOf, type Failure } from './probes.ts';

/**
 * How long a mark is kept before its purge, by its kind: the core's DELETION_KEPT_MS for a Space and a project, END_USER_KEPT_MS for an end
 * user (services/core/src/repositories/deletions.ts, services/core/src/worker/deletionRunner.ts; the watch's lesson holds them equal).
 */
export const KEPT_MS = Object.freeze({ spaces: 120_000, projects: 120_000, endUsers: 232_000 });

/** The channels the worker listens on, one connection each (packages/db, `listen`): its ingest, identity steps, deletions, erasures and upkeep. */
export const WORKER_CHANNELS = Object.freeze(['core_ingest_jobs', 'core_identity_steps', 'core_deletions', 'core_erasures', 'core_upkeep']);

const marks = (table: string): string =>
    `(SELECT json_build_object('n', count(*), 'oldest', min(m.deleted_at)) FROM core.${table} m WHERE m.deleted_at IS NOT NULL)`;

/** An unfinished erasure's due instant: its confirmation, or, put off by design for the reads of its account's sessions, that wait's end. */
const ERASURE_DUE = "CASE WHEN e.last_failure = 'requests_in_flight' THEN greatest(e.confirmed_at, e.available_at) ELSE e.confirmed_at END";

/**
 * The round's statement: one row, one JSON object. The statements waiting on a lock are the database's sessions of the watch's role --
 * the core's, whose requests and worker run as it --, by the start of each statement, which the core's statement bound counts from.
 */
export const ROUND = `SELECT json_build_object(
    'now', now(),
    'spaces', ${marks('clusters')},
    'projects', ${marks('projects')},
    'endUsers', ${marks('end_users')},
    'erasures', (SELECT json_build_object('n', count(*), 'oldest', min(${ERASURE_DUE})) FROM core.person_erasures e WHERE e.finished_at IS NULL),
    'queue', (SELECT json_build_object('n', count(*), 'oldest', min(j.available_at)) FROM core.ingest_jobs j WHERE j.state = 'queued' AND j.available_at <= now()),
    'listening', (SELECT coalesce(json_agg(DISTINCT substring(a.query FROM '^LISTEN "([a-z_]+)"$')), '[]'::json) FROM pg_catalog.pg_stat_activity a
        WHERE a.datname = current_database() AND a.query ~ '^LISTEN "[a-z_]+"$'),
    'locks', (SELECT json_build_object('n', count(*), 'oldest', min(a.query_start)) FROM pg_catalog.pg_stat_activity a
        WHERE a.datname = current_database() AND a.wait_event_type = 'Lock'),
    'archiver', (SELECT json_build_object('archived', s.archived_count, 'failed', s.failed_count, 'lastArchivedAt', s.last_archived_time,
        'lastFailedAt', s.last_failed_time) FROM pg_catalog.pg_stat_archiver s),
    'archiving', current_setting('archive_mode') <> 'off'
)`;

export type Marks = { readonly n: number; readonly oldest: string | null };
export type Round = {
    readonly now: string;
    readonly spaces: Marks; readonly projects: Marks; readonly endUsers: Marks;
    readonly erasures: Marks;
    readonly queue: Marks;
    readonly listening: readonly string[];
    /** The statements waiting on a lock: how many, and the oldest's start. */
    readonly locks: Marks;
    readonly archiver: { readonly archived: number; readonly failed: number; readonly lastArchivedAt: string | null; readonly lastFailedAt: string | null };
    readonly archiving: boolean;
};

/** An instant as JSON writes Postgres's timestamptz and JavaScript's Date: ISO 8601 with its zone, to the nanosecond at most. */
const INSTANT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d{1,9})?(Z|[+-](\d{2}):(\d{2}))$/;
/** An instant of its form and of the calendar: its day in its month, its hour, minute and second, and its zone's, each in its range. */
export function isInstant(value: unknown): value is string {
    const m = typeof value === 'string' ? INSTANT.exec(value) : null;
    if (m === null) return false;
    const [year, month, day, hour, minute, second] = m.slice(1, 7).map(Number) as [number, number, number, number, number, number];
    const zone = m[9] === undefined ? true : Number(m[9]) <= 23 && Number(m[10]) <= 59;
    return month >= 1 && month <= 12 && day >= 1 && day <= new Date(Date.UTC(year, month, 0)).getUTCDate() && hour <= 23 && minute <= 59 && second <= 59 && zone;
}
const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const isMarks = (value: unknown): value is Marks => {
    const m = value as Partial<Marks> | null;
    return typeof m === 'object' && m !== null && isCount(m.n) && (m.oldest === null || isInstant(m.oldest));
};

/** The round's answer of its form, each count a whole number, each instant one, the channels names; else none. */
export function roundOf(value: unknown): Round | null {
    const r = value as Partial<Record<keyof Round, unknown>> | null;
    if (typeof r !== 'object' || r === null || !isInstant(r.now) || typeof r.archiving !== 'boolean') return null;
    if (![r.spaces, r.projects, r.endUsers, r.erasures, r.queue, r.locks].every(isMarks)) return null;
    if (!Array.isArray(r.listening) || !r.listening.every((channel) => typeof channel === 'string')) return null;
    const a = r.archiver as Partial<Round['archiver']> | null;
    if (typeof a !== 'object' || a === null || !isCount(a.archived) || !isCount(a.failed)) return null;
    if (!(a.lastArchivedAt === null || isInstant(a.lastArchivedAt)) || !(a.lastFailedAt === null || isInstant(a.lastFailedAt))) return null;
    return r as Round;
}

/**
 * libpq's environment for the round: read-only sessions, a short connection and statement bound, 5 s each, and a lock's of 1 s -- prudent
 * bounds of our own, fixed in the code --, and no file of psql's own read.
 */
export function roundEnv(pg: Readonly<Record<string, string>>, base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
    return {
        PATH: base['PATH'], TZ: 'UTC', ...pg, PGCONNECT_TIMEOUT: '5', PGAPPNAME: 'genesysbrain-watch',
        PGOPTIONS: '-c default_transaction_read_only=on -c statement_timeout=5000 -c lock_timeout=1000',
    };
}

/**
 * psql's failure by libpq's own messages, which it writes in the C locale the round's environment leaves it (roundEnv names none): a bound
 * reached, a host or a socket that names nothing, a connection or a role refused, a handshake, a connection closed; else its exit status.
 */
export function psqlFailure(stderr: string, code: number | null): Failure {
    if (/timeout expired|canceling statement due to (statement|lock) timeout/.test(stderr)) return { why: 'timeout' };
    if (/could not translate host name|No such file or directory/.test(stderr)) return { why: 'unresolved' };
    if (/Connection refused|authentication failed|no password supplied|pg_hba\.conf|(role|database) "[^"]*" does not exist/.test(stderr)) return { why: 'refused' };
    if (/SSL|GSSAPI/.test(stderr)) return { why: 'tls' };
    if (/server closed the connection unexpectedly|terminating connection/.test(stderr)) return { why: 'closed' };
    return code === null ? { why: 'other' } : { why: 'status', status: code };
}

/**
 * The round read by psql, or why there is none: killed at its bound, 10 s, the connection's and the statement's 5 s together (roundEnv),
 * its failure, or an answer not of the round's form.
 */
export function readRound(pg: Readonly<Record<string, string>>, psql = 'psql', ms = 10_000): Promise<{ round: Round } | Failure> {
    return new Promise((resolve) => {
        const child = spawn(psql, ['-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-c', ROUND], { env: roundEnv(pg), stdio: ['ignore', 'pipe', 'pipe'] });
        let out = '';
        let err = '';
        let killed = false;
        const timer = setTimeout(() => { killed = true; child.kill('SIGKILL'); }, ms);
        child.stdout.on('data', (chunk: Buffer) => { out += chunk.toString('utf8'); });
        child.stderr.on('data', (chunk: Buffer) => { err += chunk.toString('utf8'); });
        child.on('error', (error) => { clearTimeout(timer); resolve(failureOf(error)); });
        child.on('close', (code) => {
            clearTimeout(timer);
            if (killed) { resolve({ why: 'timeout' }); return; }
            if (code !== 0) { resolve(psqlFailure(err, code)); return; }
            let round: Round | null = null;
            try {
                round = roundOf(JSON.parse(out.trim()));
            } catch {
                round = null;
            }
            resolve(round === null ? { why: 'malformed' } : { round });
        });
    });
}
