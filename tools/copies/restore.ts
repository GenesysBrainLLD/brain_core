// The restore, from the copies alone, to a point in time or to the last commit the archive holds:
//   restore plan --to <point>                        what a restore to the point takes, read and written nowhere: the folder's copy and its
//                                                    version, the files it left out, where it sets the ticket key's predecessor, the whole copy and series
//   restore folder --into <folder> --to <point>      the folder as its newest whole copy before the point held it, published whole, the core's
//                                                    ticket key made anew (an issuer's folder, which holds none: --no-ticket-key)
//   restore whole --into <data folder> --to <point>  a cluster whole, beside the product's (an issuer's, --user its superuser), recovered to the
//                                                    point on a socket of its own, promoted and stopped
//   restore data --scratch <folder> --to <point>     the product's cluster recovered so in a scratch folder, its data alone loaded into the
//                                                    installation's database (load.ts), in one transaction
// Each reads the place and the copies' key from the environment (settings.ts), and says on one line what it did or why it stopped.

import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
    closeSync, constants, fchmodSync, fsyncSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync,
    rmSync, writeSync, type Stats,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import type { Identity } from './age.ts';
import { folderCopiesOf, readCopy, wholeRecord, wholesOf, type FolderCopy, type Whole } from './copies.ts';
import { fed, loadData, psqlText, type Pg } from './load.ts';
import { said, whyOf } from './main.ts';
import type { Held, Place } from './place.ts';
import { databaseOf, identityFrom, placeOf } from './settings.ts';
import { tarEntries, type TarEntry } from './tar.ts';

/** A point to restore to: an instant in UTC as the operator gave it, with its millisecond for the copies' times; or the archive's last commit. */
export type Point = { readonly at: number; readonly text: string } | 'latest';

/** An instant as RFC 3339 writes one in UTC, its fraction of any length: pointOf refuses one finer than Postgres keeps. */
const INSTANT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?Z$/;

/**
 * The point a restore is told: `latest`, or an instant of the calendar in UTC, to the microsecond at most -- Postgres's precision --, given
 * to Postgres as it is written. `at` is its millisecond, floored: the copies' times are whole milliseconds, so one at or before `at` is at
 * or before the instant.
 */
export function pointOf(text: string | undefined): Point {
    if (text === 'latest') return 'latest';
    const parts = INSTANT.exec(text ?? '');
    if (text === undefined || parts === null) throw new Error('the point is no instant in UTC, as 2026-12-18T12:00:00Z, nor latest');
    const fields = parts.slice(1, 7).map(Number);
    const fraction = parts[7] ?? '';
    if (fraction.length > 6) throw new Error('the point is finer than the microsecond, which Postgres keeps');
    const [year, month, day, hour, minute, second] = fields as [number, number, number, number, number, number];
    const at = new Date(0);
    at.setUTCFullYear(year, month - 1, day);
    at.setUTCHours(hour, minute, second, Number(fraction.padEnd(3, '0').slice(0, 3)));
    const read = [at.getUTCFullYear(), at.getUTCMonth() + 1, at.getUTCDate(), at.getUTCHours(), at.getUTCMinutes(), at.getUTCSeconds()];
    if (year === 0 || read.some((value, i) => value !== fields[i])) throw new Error('the point is no instant of the calendar');
    return { at: at.getTime(), text };
}

/** When a whole copy ended as the place dates its record; none where the place gives no date. */
const endOf = (w: Whole): number => (w.doneAt === null || Number.isNaN(w.doneAt) ? -Infinity : w.doneAt);

/**
 * The whole copies a point may restore from, the newest end first, of every series: done, begun and ended -- its record put -- at or
 * before the point, so that the series and its copy are chosen together. Of two that ended together, the first listed.
 */
function wholesBefore(wholes: readonly Whole[], point: Point): Whole[] {
    return wholes.filter((w) => w.done && (point === 'latest' || (w.at <= point.at && endOf(w) <= point.at)))
        .map((w, i) => ({ w, i })).sort((a, b) => endOf(b.w) - endOf(a.w) || a.i - b.i).map(({ w }) => w);
}

/**
 * The series to restore: the one named, or else the one of the whole copy that ended last at or before the point -- the cluster the data
 * step loads into is made again, with a series of its own, and the place holds the old one until its days pass.
 */
export function seriesToRestore(wholes: readonly Whole[], named: string | undefined, point: Point): string {
    const newest = wholesBefore(wholes, point).find((w) => named === undefined || w.series === named);
    if (newest === undefined) throw new Error(named === undefined ? 'the place holds no whole copy done before the point' : 'the place holds no whole copy of that series done before the point');
    return newest.series;
}

/** The series a restore is told to take: by `--series`, else by GENESYSBRAIN_RESTORE_SERIES (the restore's ConfigMap), else none. */
export function seriesNamed(args: readonly string[], env: NodeJS.ProcessEnv): string | undefined {
    const named = flag(args, '--series') ?? env['GENESYSBRAIN_RESTORE_SERIES'];
    return named === undefined || named.trim() === '' ? undefined : named.trim();
}

/** The whole copy of the series a point restores from: the newest that ended before it, its record read and saying so too. */
export async function wholeFor(place: Place, identity: Identity, series: string, point: Point): Promise<{ folder: string; record: Record<string, unknown> }> {
    for (const w of wholesBefore(wholesOf(await place.list(`${series}/base/`)), point).filter((c) => c.series === series)) {
        const record = await wholeRecord(place, identity, w.folder);
        if (record !== null && (point === 'latest' || Date.parse(String(record['finishedAt'])) <= point.at)) return { folder: w.folder, record };
    }
    throw new Error('the place holds no whole copy of the series done before the point');
}

/** The folder's copy a point restores: of the whole ones, archive and record (copies.ts), the newest made at or before the point. */
function folderFor(held: readonly Held[], point: Point): FolderCopy {
    const chosen = folderCopiesOf(held).filter((c) => c.data && c.done && (point === 'latest' || c.at <= point.at)).at(-1);
    if (chosen === undefined) throw new Error('the place holds no copy of the folder before that point');
    return chosen;
}

const lstatOf = (path: string): Stats | null => {
    try {
        return lstatSync(path);
    } catch (error) {
        if (['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) return null;
        throw error;
    }
};

/** A folder the restore writes, by its absolute path: refused where it is or lies under a symbolic link, or where it is no folder. */
function unlinked(path: string): string {
    const absolute = resolve(path);
    let existing = absolute;
    while (lstatOf(existing) === null) existing = dirname(existing);
    let real = '';
    try {
        real = realpathSync(existing);
    } catch {
        // A link that reaches nothing: a link all the same.
    }
    if (real !== existing) throw new Error(`${absolute} is, or lies under, a symbolic link: the restore writes in a folder named by its real path`);
    if (existing === absolute && !(lstatOf(absolute) as Stats).isDirectory()) throw new Error(`${absolute} is no folder`);
    return absolute;
}

/** An empty folder of its user's alone, made where there is none; refused where it holds anything. */
function emptyFolder(path: string): void {
    if (lstatOf(path) !== null && readdirSync(path).length > 0) throw new Error(`${path} is not empty`);
    mkdirSync(path, { recursive: true, mode: 0o700 });
}

/** The folders on the way to `folder` that are missing, made, its user's alone; those made, the outermost first. */
function madeUpTo(folder: string): string[] {
    const missing: string[] = [];
    for (let at = folder; lstatOf(at) === null; at = dirname(at)) missing.unshift(at);
    for (const each of missing) mkdirSync(each, { mode: 0o700 });
    return missing;
}

/** A folder's entries flushed, so that a rename into it outlives the host's stop. */
function synced(folder: string): void {
    const descriptor = openSync(folder, 'r');
    try {
        fsyncSync(descriptor);
    } finally {
        closeSync(descriptor);
    }
}

/** A file the restore writes, `flags` beside: opened without following a link, its user's alone where it makes it. */
function writtenIn(path: string, text: string, flags: number): void {
    const descriptor = openSync(path, constants.O_WRONLY | constants.O_CREAT | constants.O_NOFOLLOW | flags, 0o600);
    try {
        writeSync(descriptor, text);
    } finally {
        closeSync(descriptor);
    }
}

/** A file the restore reads in a folder it made, opened without following a link. */
function readIn(path: string): string {
    const descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
        return readFileSync(descriptor, 'utf8');
    } finally {
        closeSync(descriptor);
    }
}

/**
 * Tar's lines that warn and give no cause, in their words in the C locale as GNU tar's sources write them (xheader.c, names.c) and
 * bsdtar's (tar/util.c): GNU tar's for each keyword it does not know, as macOS's tar writes one an extended attribute of a file -- a copy
 * keeps the archive as its operator's tar wrote it --, and either's for the leading part it takes off a name.
 */
const NO_CAUSE = /^\S+: (?:Ignoring unknown extended header keyword [`'][^']*'|Removing leading .+ from (?:member names|hard link targets))$/;

/**
 * A copy's archive handed to the host's tar, which extracts it into `into` -- refusing, as GNU tar and bsdtar do by default, a name that
 * leaves it or a write through a link --, then read to its end: a copy cut short or altered past what tar read is refused all the same.
 * A refusal: tar's first four lines but NO_CAUSE's, of their first 2000 characters -- the entry, why, a summary --: prudent bounds, our own.
 */
async function extracted(source: AsyncIterable<Buffer>, into: string): Promise<void> {
    const pieces = source[Symbol.asyncIterator]();
    // Read through its own iterator, which the feed's end leaves open, so that its rest is read after tar.
    const rest: AsyncIterable<Buffer> = { [Symbol.asyncIterator]: () => ({ next: () => pieces.next() }) };
    // PATH and the C locale alone, nothing else of the operator's: no TAR_OPTIONS, whose words GNU tar reads before its own and which could
    // turn its refusals off; and tar's words the same on any host, whatever language its own messages are installed in.
    const tar = spawn('tar', ['-x', '-f', '-', '-C', into], { stdio: ['pipe', 'ignore', 'pipe'], env: { PATH: process.env['PATH'], LC_ALL: 'C' } });
    // Its lines taken as they come, a line cut between two reads joined first: no number of warnings pushes the cause past the bound.
    let said = '';
    let line = '';
    const kept = (text: string): void => { if (!NO_CAUSE.test(text)) said = `${said}${text}\n`.slice(0, 2000); };
    tar.stderr.on('data', (d: Buffer) => {
        const lines = `${line}${d.toString()}`.split('\n');
        line = (lines.pop() ?? '').slice(0, 2000);
        for (const each of lines) kept(each);
    });
    let over = false;
    const ended = new Promise<number>((done) => {
        tar.on('close', (code) => { over = true; done(code ?? 1); });
        tar.on('error', () => { over = true; done(127); });
    });
    try {
        await fed(tar.stdin, rest, ended, () => over);
        if ((await ended) !== 0) {
            kept(line);
            throw new Error(`tar refused the copy: ${said.trim().split('\n').slice(0, 4).join(' | ')}`);
        }
    } catch (error) {
        await ended;
        await pieces.return?.().catch(() => undefined);
        throw error;
    }
    while ((await pieces.next()).done !== true);
}

/** A path the restore writes in the folder, as given: refused where it leaves the folder or names the folder itself. */
function insideFolder(name: string): string {
    const parts = name.split('/').filter((p) => p !== '' && p !== '.');
    if (name.startsWith('/') || parts.length === 0 || parts.includes('..')) throw new Error(`${name} is no path inside the folder`);
    return parts.join('/');
}

/**
 * The core's ticket key made anew at `name` in `folder`, where the folder holds one: written exclusively, its user's alone, in its folder,
 * each folder on the way a folder and no link, then renamed over the old, which replaces a link or a hard link at its name and nothing it
 * reaches. False where the folder holds none there. Its 32 random bytes are the core's least (TICKET_KEY_LEAST_BYTES).
 */
function keyMadeAnew(folder: string, name: string): boolean {
    const parts = name.split('/');
    let at = folder;
    for (const part of parts.slice(0, -1)) {
        at = join(at, part);
        const info = lstatOf(at);
        if (info === null) return false;
        if (!info.isDirectory()) throw new Error(`the way to ${name} passes through a link or a file, which the restore writes through none`);
    }
    const path = join(at, parts.at(-1) as string);
    const held = lstatOf(path);
    if (held === null) return false;
    if (held.isDirectory()) throw new Error(`${name} is a folder, no ticket key`);
    const made = join(at, `.${parts.at(-1) as string}.${randomBytes(6).toString('hex')}`);
    const descriptor = openSync(made, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
    try {
        fchmodSync(descriptor, 0o600);
        writeSync(descriptor, `${randomBytes(32).toString('base64url')}\n`);
        fsyncSync(descriptor);
    } finally {
        closeSync(descriptor);
    }
    renameSync(made, path);
    return true;
}

/** The setting that names the ticket key's predecessor, as the core reads it (services/core/src/process/names.ts). */
const PREDECESSOR = 'GENESYSBRAIN_CORE_TICKET_KEY_PREVIOUS_FILE';
/** The setting named whole, inside no longer name of letters, digits and underscores: that is another setting, as `X_<its name>`. */
const NAMED = new RegExp(`(?<![A-Za-z0-9_])${PREDECESSOR}(?![A-Za-z0-9_])`);

/** A line of the folder that sets the ticket key's predecessor: its file, by its path from the folder's top, and its number, from 1. */
export type PredecessorLine = { readonly path: string; readonly line: number };

/**
 * The lines, from 1, on which a file of the folder sets the ticket key's predecessor, in any form -- an env file's, a literal's, a patch's
 * entry --: each that names it but a comment, `#` first past its blanks (a byte-order mark among them), and an env file's line of an empty
 * value, `GENESYSBRAIN_CORE_TICKET_KEY_PREVIOUS_FILE=`, which the core takes as none (services/core/src/process/settings.ts).
 */
export function predecessorIn(text: string): number[] {
    return text.split(/\r?\n/).flatMap((raw, at) => {
        const line = raw.trimStart();
        return line.startsWith('#') || line === `${PREDECESSOR}=` || !NAMED.test(line) ? [] : [at + 1];
    });
}

/** The files of a folder the restore made, by their paths from its top, each folder in it walked: a link, to a file or a folder, is none. */
function filesIn(folder: string, under = ''): string[] {
    return readdirSync(join(folder, under), { withFileTypes: true })
        .flatMap((entry) => (entry.isDirectory() ? filesIn(folder, join(under, entry.name)) : entry.isFile() ? [join(under, entry.name)] : []));
}

/**
 * Where the folder's files set the ticket key's predecessor (predecessorIn), each read where the folder holds it and through no link -- what
 * a link reaches in the folder is read by its own path --; its core.env refused where it is a link that leaves the folder, read by none.
 */
function predecessorsIn(folder: string): PredecessorLine[] {
    const coreEnv = join(folder, 'core.env');
    if (lstatOf(coreEnv) !== null) {
        let real = '';
        try {
            real = realpathSync(coreEnv);
        } catch {
            // A link that reaches nothing: read nowhere.
        }
        if (!real.startsWith(`${realpathSync(folder)}/`)) throw new Error('the folder\'s core.env is a link that leaves it, which the restore does not read');
    }
    return filesIn(folder).sort().flatMap((path) => predecessorIn(readIn(join(folder, path))).map((line) => ({ path, line })));
}

/**
 * The folder's restore: its copy extracted in a folder of the restore's alone beside the target and read to its end, its ticket key made
 * anew there, then moved whole to the target by one rename; a failure leaves the target as it was. A predecessor any of its files still
 * sets stops the restore once the folder is there, each such file named, for the operator to take away.
 */
async function restoreFolder(place: Place, identity: Identity, args: readonly string[], point: Point, started: number): Promise<number> {
    const named = flag(args, '--into');
    if (named === undefined) throw new Error('restore folder names its folder: --into');
    const into = unlinked(named);
    if (lstatOf(into) !== null && readdirSync(into).length > 0) throw new Error(`${into} is not empty`);
    const ticketKey = insideFolder(flag(args, '--ticket-key') ?? 'secrets/ticket-key');
    const copy = folderFor(await place.list('folder/'), point);
    const archive = await readCopy(place, identity, copy.dataName);
    if (archive === null) throw new Error('the folder\'s copy is gone');
    const made = madeUpTo(dirname(into));
    const beside = mkdtempSync(join(dirname(into), `.${basename(into)}.restoring-`));
    let key: boolean;
    let predecessor: PredecessorLine[];
    try {
        await extracted(archive, beside);
        key = keyMadeAnew(beside, ticketKey);
        if (!key && !args.includes('--no-ticket-key')) throw new Error('the folder holds no ticket key where it was named');
        predecessor = predecessorsIn(beside);
        renameSync(beside, into);
        synced(dirname(into));
    } catch (error) {
        rmSync(beside, { recursive: true, force: true });
        for (const folder of made.reverse()) {
            try {
                rmdirSync(folder);
            } catch {
                // Another wrote in it meanwhile: it stays, and the restore's own failure is said.
            }
        }
        throw error;
    }
    said('INFO', 'copies_folder_restored', { copy: copy.folder, version: copy.version, ticketKey: key ? 'made anew' : 'none, as named', seconds: seconds(started, Date.now()) });
    if (predecessor.length === 0) return 0;
    const files = [...new Set(predecessor.map((each) => each.path))];
    said('ERROR', 'copies_restore_failed', { why: `the folder's ${files.join(' and ')} ${files.length > 1 ? 'set' : 'sets'} ${PREDECESSOR}, the ticket key's `
        + 'predecessor, which opens every cursor sealed before the point: take the setting, its file and its entry in the core\'s Secret away before the core starts' });
    return 1;
}

/**
 * Where the files of a folder's copy set the ticket key's predecessor, as predecessorsIn reads the folder restored: each entry of its
 * archive, a hard link's its file's -- a link's and a folder's hold none --, read in memory to the archive's end.
 */
async function predecessorsOf(archive: AsyncIterable<Buffer>): Promise<PredecessorLine[]> {
    const pieces = archive[Symbol.asyncIterator]();
    const entries = new Map<string, TarEntry>();
    try {
        for await (const entry of tarEntries({ [Symbol.asyncIterator]: () => ({ next: () => pieces.next() }) }, FOLDER_ENTRY_MOST)) entries.set(entry.path, entry);
        while ((await pieces.next()).done !== true);
    } finally {
        await pieces.return?.().catch(() => undefined);
    }
    return [...entries.keys()].sort().flatMap((path) => {
        const entry = entries.get(path) as TarEntry;
        const file = entry.type === '1' ? entries.get(entry.link) : entry;
        return predecessorIn(file?.data.toString('utf8') ?? '').map((line) => ({ path, line }));
    });
}

/** The most of one entry of a folder's archive the plan reads, as the folder's copy reads it (copies.ts). */
const FOLDER_ENTRY_MOST = 64 * 1024 * 1024;

/**
 * What a restore to the point takes, read with the copies' key and written nowhere, on three lines: the folder's copy and its version, by
 * their names; what its record left out, files to place again and entries outside the folder to take at the version, and where its files
 * set the ticket key's predecessor; the whole copy and its series. An older copy, to the second, holds neither version nor record: null.
 */
async function plan(place: Place, identity: Identity, point: Point, named: string | undefined): Promise<number> {
    const held = await place.list('');
    const copy = folderFor(held, point);
    said('INFO', 'copies_plan_folder', { point: point === 'latest' ? point : point.text, copy: copy.folder, version: copy.version });
    const record = copy.version === null ? null : await wholeRecord(place, identity, copy.folder);
    const archive = await readCopy(place, identity, copy.dataName);
    if (archive === null) throw new Error('the folder\'s copy is gone');
    const listed: unknown = record?.['leftOut'];
    const leftOut = Array.isArray(listed) ? listed.map((e: Record<string, unknown>) => ({ path: String(e['path']), why: String(e['why']) })) : null;
    const beside: unknown = record?.['outside'];
    said('INFO', 'copies_plan_folder_read', { leftOut, outside: Array.isArray(beside) ? beside : null, predecessor: await predecessorsOf(archive) });
    const series = seriesToRestore(wholesOf(held), named, point);
    const { folder, record: done } = await wholeFor(place, identity, series, point);
    said('INFO', 'copies_plan_whole', { series, copy: folder, finishedAt: done['finishedAt'] });
    return 0;
}

const quoted = (text: string): string => `'${text.replace(/'/g, '\'\'')}'`;
const MAIN = resolve(import.meta.dirname, 'main.ts');
/** Where the settings the restore adds to a cluster begin and end, so that it takes them away whole once the cluster is recovered. */
const OPENED = '# The restore\'s, from the copies (tools/copies/restore.ts): taken away once recovered\n';
const CLOSED = '# The restore\'s end\n';

/**
 * The settings a cluster's start reads to recover to the point, its log fetched from the place, then promoted; on a socket of its own and
 * no TCP, its port Postgres's default, 5432, naming the socket's file alone.
 */
export function recoverySettings(series: string, point: Point, socket: string, extra: Readonly<Record<string, string>> = {}): string {
    const settings: Record<string, string> = {
        restore_command: `${process.execPath} ${MAIN} fetch ${series} %f "%p"`,
        recovery_target_timeline: 'latest',
        recovery_target_action: 'promote',
        ...(point === 'latest' ? {} : { recovery_target_time: point.text.replace('T', ' ').replace(/Z$/, '+00') }),
        listen_addresses: '', unix_socket_directories: socket, port: '5432', archive_mode: 'off', hot_standby: 'off',
        ...extra,
    };
    return `\n${OPENED}${Object.entries(settings).map(([k, v]) => `${k} = ${quoted(v)}`).join('\n')}\n${CLOSED}`;
}

/** A cluster's settings without the restore's. */
export function withoutRecovery(text: string): string {
    const from = text.indexOf(`\n${OPENED}`);
    const to = text.indexOf(CLOSED);
    if (from < 0 || to < from) throw new Error('the cluster holds none of the restore\'s settings');
    return text.slice(0, from) + text.slice(to + CLOSED.length);
}

/** A cluster's files from its whole copy, read to its end, set to recover to the point at its next start; written through no link. */
async function restoreCluster(place: Place, identity: Identity, series: string, point: Point, into: string, socket: string,
    extra: Readonly<Record<string, string>> = {}): Promise<{ folder: string }> {
    const { folder } = await wholeFor(place, identity, series, point);
    emptyFolder(into);
    const archive = await readCopy(place, identity, `${folder}/data`);
    if (archive === null) throw new Error('the whole copy\'s archive is gone');
    await extracted(archive, into);
    writtenIn(join(into, 'recovery.signal'), '', constants.O_TRUNC);
    writtenIn(join(into, 'postgresql.auto.conf'), recoverySettings(series, point, socket, extra), constants.O_APPEND);
    return { folder };
}

const flag = (args: readonly string[], name: string): string | undefined => {
    const at = args.indexOf(name);
    return at < 0 ? undefined : args[at + 1];
};
const seconds = (from: number, to: number): number => Math.round((to - from) / 100) / 10;

/** Each step's flags: those that take a value, and those that stand alone. */
const STEPS: Readonly<Record<string, { readonly values: readonly string[]; readonly alone: readonly string[] }>> = {
    plan: { values: ['--to', '--series'], alone: [] },
    folder: { values: ['--into', '--to', '--ticket-key'], alone: ['--no-ticket-key'] },
    whole: { values: ['--into', '--to', '--series', '--user', '--database'], alone: [] },
    data: { values: ['--scratch', '--to', '--series'], alone: [] },
};

/** The step's arguments, refused where one is not its own or a flag lacks its value: a flag mistyped is never passed over. */
function checkedArguments(args: readonly string[]): void {
    const [what, ...rest] = args;
    const step = STEPS[what ?? ''];
    if (step === undefined) throw new Error(`restore ${Object.keys(STEPS).join(' | ')}`);
    for (let at = 0; at < rest.length; at += 1) {
        const name = rest[at] as string;
        if (step.alone.includes(name)) continue;
        if (!step.values.includes(name) || at + 1 >= rest.length) {
            throw new Error(`restore ${what} takes ${[...step.values.map((v) => `${v} <value>`), ...step.alone].join(', ')}: not ${name}`);
        }
        at += 1;
    }
}

/** Where a recovery ended, as the server's log says it: the last commit it applied, and the first it left out, each where the log names one. */
export function recoveredPoint(log: string): { readonly lastApplied: string | null; readonly firstLeftOut: string | null } {
    const time = '(\\d{4}-[0-9: .+-]+)';
    const found = (pattern: string): string | null => new RegExp(pattern).exec(log)?.[1]?.trim() ?? null;
    return {
        lastApplied: found(`last completed transaction was at log time ${time}`) ?? found(`recovery stopping after commit of transaction \\d+, time ${time}`),
        firstLeftOut: found(`recovery stopping before commit of transaction \\d+, time ${time}`),
    };
}

/** The clock a recovery waits by: the system's, or a lesson's, whose time is its own. */
export type Clock = { readonly now: () => number; readonly sleep: (ms: number) => Promise<void> };
const SYSTEM_CLOCK: Clock = { now: () => Date.now(), sleep: (ms) => new Promise((done) => setTimeout(done, ms)) };

/**
 * The longest a recovering cluster may go without progress -- no word in its log, no change in its answer -- before the restore stops it:
 * a prudent bound of our own, fixed in the code, past the store's longest try at one log file (s3.ts: three tries, each ended by 120 s
 * without a byte).
 */
const QUIET_MOST_MS = 10 * 60_000;
/**
 * The longest a cluster takes to end once its fast shutdown is asked, before it is killed: a prudent bound of our own, fixed in the code,
 * for a large cluster's last checkpoint.
 */
const STOP_MOST_MS = 5 * 60_000;

/**
 * pg_isready on the cluster's socket, each ask within 3 s, pg_isready's own default: ready (0), or not yet -- starting (1), no answer
 * (2) --; any other end, or no start, refused with it.
 */
async function readiness(pg: Pg): Promise<'ready' | 'starting' | 'silent'> {
    const ended = await new Promise<string | number>((done) => {
        const child = spawn('pg_isready', ['--quiet', `--host=${pg['PGHOST'] ?? ''}`, `--port=${pg['PGPORT'] ?? ''}`, `--username=${pg['PGUSER'] ?? ''}`,
            `--dbname=${pg['PGDATABASE'] ?? ''}`, '--timeout=3'], { stdio: 'ignore' });
        child.on('error', (error: NodeJS.ErrnoException) => done(`not started: ${error.code ?? error.message}`));
        child.on('close', (code, signal) => done(code ?? `ended by ${signal ?? 'a signal'}`));
    });
    if (ended === 0) return 'ready';
    if (ended === 1) return 'starting';
    if (ended === 2) return 'silent';
    throw new Error(`pg_isready on the cluster's socket: ${ended}`);
}

/**
 * A cluster started on its folder, on the socket its settings name, recovered and promoted: its connection, where its recovery ended, its
 * stop. Asked each second, a period of our own fixed in the code, by pg_isready, then as `user`, its superuser: a refusal -- psql's, or a
 * program missing -- stops it at once, as does a recovery without progress for QUIET_MOST_MS; the cluster is stopped whatever the end.
 */
export async function recovered(data: string, socket: string, database: string, user: string, clock: Clock = SYSTEM_CLOCK)
    : Promise<{ pg: Pg; point: ReturnType<typeof recoveredPoint>; stop: () => Promise<void> }> {
    const server = spawn('postgres', ['-D', data], { stdio: ['ignore', 'ignore', 'pipe'] });
    let log = '';
    let moved = clock.now();
    // Its log's last 262144 characters kept, for where its recovery ended, and its last four lines said where the cluster ends before it:
    // prudent bounds of our own, fixed in the code.
    server.stderr.on('data', (d: Buffer) => { log = `${log}${d.toString()}`.slice(-262144); moved = clock.now(); });
    let over = false;
    let why = '';
    const ended = new Promise<void>((done) => {
        server.on('error', (error: NodeJS.ErrnoException) => { why ||= `postgres not started: ${error.code ?? error.message}`; over = true; done(); });
        server.on('close', () => { over = true; done(); });
    });
    const stop = async (): Promise<void> => {
        if (!over) server.kill('SIGINT');
        for (let waited = 0; !over && waited < STOP_MOST_MS; waited += 1000) await Promise.race([ended, clock.sleep(1000)]);
        if (!over) server.kill('SIGKILL');
        await ended;
    };
    // The socket and the port recoverySettings gives the cluster.
    const pg: Pg = { PGHOST: socket, PGPORT: '5432', PGDATABASE: database, PGUSER: user, PGPASSWORD: '' };
    try {
        for (let seen = ''; ;) {
            await Promise.race([ended, clock.sleep(1000)]);
            if (over) throw new Error(`the cluster ended before its recovery: ${why || log.trim().split('\n').slice(-4).join(' | ')}`);
            const state = await readiness(pg);
            if (state === 'ready') {
                const answer = await psqlText(pg, 'SELECT pg_catalog.pg_is_in_recovery()').catch((error: unknown) => {
                    throw new Error(`the cluster refuses the restore's connection as ${user} to ${database} (--user names its superuser): ${(error as Error).message}`);
                });
                if (answer === 'f') return { pg, point: recoveredPoint(log), stop };
            }
            if (state !== seen) moved = clock.now();
            seen = state;
            if (clock.now() - moved >= QUIET_MOST_MS) {
                throw new Error(`the cluster made no progress in ${QUIET_MOST_MS / 60_000} minutes, its log silent and pg_isready saying ${state}`);
            }
        }
    } catch (error) {
        await stop();
        throw error;
    }
}

/** A folder for a cluster's socket, in the system's temporary folder, whose path a socket's address must hold (some 100 bytes). */
const socketFolder = (): string => mkdtempSync(join(tmpdir(), 'gbr-'));

export async function restoreMain(args: readonly string[], env: NodeJS.ProcessEnv): Promise<number> {
    const started = Date.now();
    let place: Place | null = null;
    try {
        checkedArguments(args);
        const [what] = args;
        const point = pointOf(flag(args, '--to'));
        place = placeOf(env);
        const identity = identityFrom(env);
        if (what === 'plan') return await plan(place, identity, point, seriesNamed(args, env));
        if (what === 'folder') return await restoreFolder(place, identity, args, point, started);
        const series = seriesToRestore(wholesOf(await place.list('')), seriesNamed(args, env), point);
        const asked = point === 'latest' ? point : point.text;
        if (what === 'whole') {
            const named = flag(args, '--into');
            if (named === undefined) throw new Error('restore whole names its data folder: --into');
            const into = unlinked(named);
            const socket = socketFolder();
            try {
                const { folder } = await restoreCluster(place, identity, series, point, into, socket);
                const fetched = Date.now();
                const cluster = await recovered(into, socket, flag(args, '--database') ?? 'postgres', flag(args, '--user') ?? 'postgres');
                await cluster.stop();
                const settings = join(into, 'postgresql.auto.conf');
                writtenIn(settings, withoutRecovery(readIn(settings)), constants.O_TRUNC);
                said('INFO', 'copies_whole_restored', { series, copy: folder, point: { asked, ...cluster.point },
                    seconds: { fetched: seconds(started, fetched), recovered: seconds(fetched, Date.now()) } });
            } finally {
                rmSync(socket, { recursive: true, force: true });
            }
            return 0;
        }
        const named = flag(args, '--scratch');
        if (named === undefined) throw new Error('restore data names its scratch folder: --scratch');
        const scratch = unlinked(named);
        const target = databaseOf(env);
        emptyFolder(scratch);
        // The cluster recovered there holds the data decrypted: what is in the folder goes once the step ends, whether it ended well or
        // not; the folder stays, as it may be a mount.
        try {
            await restoreData(place, identity, series, point, scratch, target, started, asked);
        } finally {
            if (lstatOf(scratch) !== null) for (const name of readdirSync(scratch)) rmSync(join(scratch, name), { recursive: true, force: true });
        }
        return 0;
    } catch (error) {
        said('ERROR', 'copies_restore_failed', { why: whyOf(error) });
        return 1;
    } finally {
        place?.close();
    }
}

/** The data step in its scratch folder: the cluster recovered to the point there, on a socket of its own, and its data loaded into the target. */
async function restoreData(place: Place, identity: Identity, series: string, point: Point, scratch: string, target: Readonly<Record<string, string>>,
    started: number, asked: string): Promise<void> {
    const socket = socketFolder();
    try {
        const shown = (name: string): Promise<string> => psqlText(target, `SHOW ${name}`);
        const extra: Record<string, string> = {};
        for (const name of ['shared_preload_libraries', 'max_connections', 'max_locks_per_transaction', 'max_worker_processes', 'max_wal_senders',
            'max_prepared_transactions']) extra[name] = await shown(name);
        const { folder } = await restoreCluster(place, identity, series, point, join(scratch, 'data'), socket, extra);
        const fetched = Date.now();
        const cluster = await recovered(join(scratch, 'data'), socket, target['PGDATABASE'] as string, 'postgres');
        const recoveredAt = Date.now();
        try {
            const loaded = await loadData(cluster.pg, target);
            said('INFO', 'copies_data_restored', { series, copy: folder, point: { asked, ...cluster.point }, tables: loaded.tables, rows: loaded.rows,
                seconds: { fetched: seconds(started, fetched), recovered: seconds(fetched, recoveredAt), loaded: seconds(recoveredAt, Date.now()) } });
        } finally {
            await cluster.stop();
        }
    } finally {
        rmSync(socket, { recursive: true, force: true });
    }
}
