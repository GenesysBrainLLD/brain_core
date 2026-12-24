// The copies themselves, each made for the recipient alone, compressed then sealed (age.ts), under its name in the place: the database's
// log, each file of it as Postgres archives it; the database whole, once a day, as pg_basebackup streams it with no log of its own, which
// the archive holds; the installation's folder, as its operator's tar hands it, less what no copy holds (configuration.ts). Each name says
// only what it is, its series -- the cluster's system identifier, so that a cluster made again starts a series of its own --, a time or a
// log file's, and a folder's version, its database image's tag:
//   <series>/wal/<log file>                       <series>/base/<start stamp>-<first log file>/data, then /done
//   folder/<stamp to the millisecond>-<version>/data, then /done
// Kept as the installation says (prune): a whole copy done before its days goes once a newer one done before them restores their first
// point, and the log before that newer one; a series with no whole copy done before them keeps all, one that wrote nothing in them goes
// whole; of the folder's copies made before the days, the newest alone stays.

import { spawn, type ChildProcess } from 'node:child_process';
import { createHash, createPrivateKey, createPublicKey, type KeyObject } from 'node:crypto';
import { closeSync, openSync, readSync, readdirSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable, type Transform } from 'node:stream';
import { createGunzip, createGzip } from 'node:zlib';
import { COPIES_KEY_TYPE, opened, sealed, sourceOf, whole, type Identity, type Recipient } from './age.ts';
import { CONTROL, FolderRefused, configurationOf, resolvedIn } from './configuration.ts';
import type { Held, Place } from './place.ts';
import { TRAILER, TarRefused, tarEntries, type TarEntry } from './tar.ts';

export { FolderRefused };

export const FORMAT = 'gbcopies/1';
/** A time as the copies' names hold it, to the second, UTC. */
export const stampOf = (at: Date): string => at.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
export const timeOfStamp = (stamp: string): number => Date.parse(stamp.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, '$1-$2-$3T$4:$5:$6Z'));
const DAY_MS = 86_400_000;

/** A folder's copy's time as its name holds it, to the millisecond, UTC: two copies within one second keep a name each. */
export const folderStampOf = (at: Date): string => at.toISOString().replace(/[-:]/g, '');
const timeOfFolderStamp = (stamp: string): number => Date.parse(stamp.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(\.\d{3})?Z$/, '$1-$2-$3T$4:$5:$6$7Z'));

/**
 * A folder's copy as the place holds it: its archive, `data`, then its record, `done`, under folder/<stamp>-<version>, the version its
 * database's image's tag as its kustomization names it (an image tag's own characters, Docker's grammar). A copy named folder/<stamp to the
 * second>, one object with no record, is read whole, of no version. `dataName` names its archive.
 */
export type FolderCopy = {
    readonly folder: string; readonly at: number; readonly version: string | null; readonly dataName: string; readonly data: boolean; readonly done: boolean;
};
const FOLDER_COPY = /^folder\/(\d{8}T\d{6}\.\d{3}Z)-([A-Za-z0-9_][A-Za-z0-9_.-]{0,127})\/(data|done)$/;
const FOLDER_COPY_TO_THE_SECOND = /^folder\/(\d{8}T\d{6}Z)$/;

/** The folder's copies the place holds, oldest first, a tie by their folder's name; each whole where its archive and its record are both held. */
export function folderCopiesOf(held: readonly Held[]): FolderCopy[] {
    const byFolder = new Map<string, FolderCopy>();
    for (const { name } of held) {
        const second = FOLDER_COPY_TO_THE_SECOND.exec(name);
        if (second !== null) {
            byFolder.set(name, { folder: name, at: timeOfFolderStamp(second[1] as string), version: null, dataName: name, data: true, done: true });
            continue;
        }
        const m = FOLDER_COPY.exec(name);
        if (m === null) continue;
        const folder = `folder/${m[1]}-${m[2]}`;
        const seen = byFolder.get(folder) ?? { folder, at: timeOfFolderStamp(m[1] as string), version: m[2] as string, dataName: `${folder}/data`, data: false, done: false };
        byFolder.set(folder, m[3] === 'data' ? { ...seen, data: true } : { ...seen, done: true });
    }
    return [...byFolder.values()].sort((a, b) => a.at - b.at || (a.folder < b.folder ? -1 : 1));
}

/** A log file's name as Postgres archives it: a segment, a timeline's history, a segment's partial last, a whole copy's history. */
export const LOG_FILE = /^[0-9A-F]{24}(\.partial|\.[0-9A-F]{8}\.backup)?$|^[0-9A-F]{8}\.history$/;

/** The series of a cluster's data folder: its system identifier, the first 8 bytes of its control file, little-endian. */
export function seriesOf(dataFolder: string): string {
    const descriptor = openSync(join(dataFolder, 'global', 'pg_control'), 'r');
    try {
        const bytes = Buffer.alloc(8);
        if (readSync(descriptor, bytes, 0, 8, 0) !== 8) throw new Error('the control file is short');
        return bytes.readBigUInt64LE(0).toString();
    } finally {
        closeSync(descriptor);
    }
}

/**
 * A source through a transform, made when first read and read at once, so that a failure of either is its reader's: made sooner, a source
 * that fails before its reader comes fails on a stream nobody hears, which ends the process.
 */
async function* through(source: AsyncIterable<Buffer>, make: () => Transform): AsyncGenerator<Buffer> {
    const out = make();
    const from = Readable.from(source);
    from.on('error', (error) => out.destroy(error));
    yield* from.pipe(out) as AsyncIterable<Buffer>;
}
/** A source compressed at zlib's fastest level, 1, its speed before its size: a choice of our own, fixed in the code. */
export const gzipped = (source: AsyncIterable<Buffer>): AsyncIterable<Buffer> => through(source, () => createGzip({ level: 1 }));
const gunzipped = (source: AsyncIterable<Buffer>): AsyncIterable<Buffer> => through(source, () => createGunzip());

/** One log file archived: its copy put once, the archive's command answered done where the place holds it already. */
export async function archiveLog(place: Place, recipient: Recipient, series: string, path: string, file: string): Promise<'archived' | 'held'> {
    if (!LOG_FILE.test(file)) throw new Error('no log file\'s name');
    const name = `${series}/wal/${file}`;
    if (await place.has(name)) return 'held';
    await place.put(name, await whole(sealed(gzipped(sourceOf(await readFile(path))), recipient)));
    return 'archived';
}

/**
 * The timelines' histories the data folder holds and the place lacks, archived: Postgres marks a restore's for the archive only where it
 * archives then (restore.ts), and a later restore follows the newest timeline, and promotes to one none has had, by them alone.
 */
export async function archiveHistories(place: Place, recipient: Recipient, series: string, dataFolder: string | undefined): Promise<string[]> {
    if (dataFolder === undefined || dataFolder === '') return [];
    const folder = join(dataFolder, 'pg_wal');
    const archived: string[] = [];
    for (const file of readdirSync(folder).filter((name) => /^[0-9A-F]{8}\.history$/.test(name)).sort()) {
        if (await archiveLog(place, recipient, series, join(folder, file), file) === 'archived') archived.push(file);
    }
    return archived;
}

/** One log file fetched for a restore, written where Postgres asks; false where the place holds none by that name. */
export async function fetchLog(place: Place, identity: Identity, series: string, file: string, path: string): Promise<boolean> {
    if (!LOG_FILE.test(file)) throw new Error('no log file\'s name');
    const stored = await place.get(`${series}/wal/${file}`);
    if (stored === null) return false;
    writeFileSync(path, await whole(gunzipped(opened(stored, identity))), { mode: 0o600 });
    return true;
}

/** A failure of what a copy reads the server by -- psql, pg_basebackup --: not started, refused, or ended badly; its words its programs'. */
export class SourceFailed extends Error {}

/** A program started here, ended with this process as it exits: a sidecar told to end in the middle of a copy leaves none of its own on. */
function started<C extends ChildProcess>(child: C): C {
    const end = () => { child.kill(); };
    process.once('exit', end);
    child.once('close', () => { process.off('exit', end); });
    return child;
}

/**
 * The one line psql answers to `sql` on the server the environment names (PGHOST, PGPORT, PGUSER), `what` naming it in a failure, which
 * says psql's first line; within `most` ms where it is given, psql stopped past them.
 */
export function asked(sql: string, env: NodeJS.ProcessEnv, what: string, most?: number): Promise<string> {
    return new Promise<string>((resolve, reject) => {
        const psql = started(spawn('psql', ['-X', '-A', '-t', '-q', '-v', 'ON_ERROR_STOP=1', '-d', 'postgres', '-c', sql],
            { env, stdio: ['ignore', 'pipe', 'pipe'], ...(most === undefined ? {} : { timeout: most, killSignal: 'SIGKILL' as const }) }));
        let out = '';
        let err = '';
        psql.stdout.on('data', (d: Buffer) => { out += d.toString(); });
        psql.stderr.on('data', (d: Buffer) => { err += d.toString(); });
        psql.on('error', (error) => reject(new SourceFailed(`${what} was not read: ${error.message}`)));
        psql.on('close', (code, signal) => (code === 0 ? resolve(out.trim())
            : reject(new SourceFailed(`${what} was not read: ${err.trim().split('\n')[0] || `psql ended ${signal ?? code}`}`))));
    });
}

/** What a whole copy's source hands: the series, the log file the server writes as it starts, the archive, and how it ended. */
export type WholeSource = {
    readonly series: string;
    readonly firstLog: string;
    readonly tar: AsyncIterable<Buffer>;
    readonly ended: Promise<{ readonly ok: boolean; readonly why: string; readonly points: Readonly<Record<string, string>> }>;
    /** The source ended before its time: its archive fails for its reader, never ends as a whole one does. */
    stop(): void;
};
export type WholeDone = { readonly name: string; readonly bytes: number; readonly seconds: number; readonly points: Readonly<Record<string, string>> };

/** Where a whole copy's archive says its recovery starts: its first entry, backup_label, as the server writes it. */
export function labelPoints(head: Buffer): Record<string, string> {
    const text = head.toString('latin1');
    const start = /START WAL LOCATION: (\S+) \(file ([0-9A-F]{24})\)/.exec(text);
    const timeline = /START TIMELINE: (\d+)/.exec(text);
    return { ...(start === null ? {} : { start: start[1] as string, startLog: start[2] as string }), ...(timeline === null ? {} : { timeline: timeline[1] as string }) };
}

/** The pieces of `source`, its first `most` bytes kept in `head` as they pass. */
async function* tapped(source: AsyncIterable<Buffer>, head: Buffer[], most: number): AsyncGenerator<Buffer> {
    let held = 0;
    for await (const piece of source) {
        if (held < most) {
            head.push(piece.subarray(0, most - held));
            held += Math.min(piece.length, most - held);
        }
        yield piece;
    }
}

/**
 * A whole copy: the archive put as it streams, then its record, `done`, put once the source ended well; nothing recorded else. Its first
 * 4 KiB kept for labelPoints, past a tar header's 512 bytes and backup_label's few lines: a prudent bound of our own, fixed in the code.
 */
export async function copyWhole(place: Place, recipient: Recipient, source: WholeSource, startedAt: Date, now: () => Date): Promise<WholeDone> {
    const folder = `${source.series}/base/${stampOf(startedAt)}-${source.firstLog}`;
    const head: Buffer[] = [];
    let bytes: number;
    try {
        bytes = await place.putStream(`${folder}/data`, sealed(gzipped(tapped(source.tar, head, 4096)), recipient));
    } catch (error) {
        source.stop();
        await source.ended.catch(() => undefined);
        throw error;
    }
    const ended = await source.ended;
    if (!ended.ok) throw new SourceFailed(`the database's copy ended badly: ${ended.why}`);
    const finishedAt = now();
    const points = { ...ended.points, ...labelPoints(Buffer.concat(head)) };
    const record = { format: FORMAT, kind: 'whole', series: source.series, startedAt: startedAt.toISOString(), finishedAt: finishedAt.toISOString(), bytes, points };
    await place.put(`${folder}/done`, await whole(sealed(sourceOf(Buffer.from(JSON.stringify(record))), recipient)));
    return { name: folder, bytes, seconds: Math.round((finishedAt.getTime() - startedAt.getTime()) / 1000), points };
}

/** How long a turn waits for the server's series: a prudent bound of our own, fixed in the code, past which the turn is a source's failure. */
export const SERIES_MOST_MS = 10_000;

/**
 * The server's series and the log file it writes now, asked of psql on the server the environment names (PGHOST, PGPORT, PGUSER): all a
 * turn of the sidecar reads of it to know whether a whole copy is due. A turn with none due starts no pg_basebackup: one started and never
 * read would hold one of the server's few senders of its log, and ask a checkpoint, until it ended.
 */
export async function serverSeries(env: NodeJS.ProcessEnv): Promise<{ readonly series: string; readonly log: string }> {
    const answer = await asked('SELECT system_identifier || \' \' || pg_walfile_name(pg_current_wal_lsn()) FROM pg_control_system()', env, 'the server\'s series', SERIES_MOST_MS);
    const [series, log] = answer.split(' ');
    if (series === undefined || log === undefined || !/^\d+$/.test(series) || !LOG_FILE.test(log)) throw new SourceFailed('the server\'s series was not read');
    return { series, log };
}

/**
 * The whole copy's source on that server: its series and log file asked first, then pg_basebackup started, its archive read by the copy;
 * the last 8192 characters of its words kept, for its points and its failure: a prudent bound of our own, fixed in the code.
 */
export async function serverSource(label: string, env: NodeJS.ProcessEnv): Promise<WholeSource> {
    const { series, log: firstLog } = await serverSeries(env);
    const child = started(spawn('pg_basebackup', ['-d', 'dbname=postgres', '-D', '-', '-F', 't', '-X', 'none', '-l', label, '-v'], { env, stdio: ['ignore', 'pipe', 'pipe'] }));
    let said = '';
    child.stderr.on('data', (d: Buffer) => { said = `${said}${d.toString()}`.slice(-8192); });
    const ended = new Promise<{ ok: boolean; why: string; points: Record<string, string> }>((resolve) => {
        child.on('error', (error) => resolve({ ok: false, why: error.message, points: {} }));
        child.on('close', (code, signal) => {
            const points = Object.fromEntries([...said.matchAll(/write-ahead log (start|end) point: (\S+)(?: on timeline (\d+))?/g)]
                .flatMap(([, which, lsn, timeline]) => [[which as string, lsn as string], ...(timeline === undefined ? [] : [['timeline', timeline]])]));
            resolve({ ok: code === 0, why: code === 0 ? '' : `pg_basebackup ended ${signal ?? code}: ${said.trim().split('\n').at(-1) ?? ''}`, points });
        });
    });
    // The archive's failure is its reader's, and no one's where none reads it: never an error no one listens to, which ends the process.
    child.stdout.on('error', () => undefined);
    const stop = (): void => {
        child.stdout.destroy(new SourceFailed('the database\'s copy was given up'));
        child.kill('SIGTERM');
    };
    return { series, firstLog, tar: child.stdout, ended, stop };
}

/** The copies' key as PKCS#8 holds it, the 16 bytes before its own 32: an X25519 private key's DER. */
const COPIES_KEY_DER = Buffer.from('302e020100300506032b656e04220420', 'hex');
/** The base64 each body of the copies' key's PEM begins with, as `openssl genpkey` writes it: the 20 characters of its DER's first 15 bytes. */
const COPIES_KEY_BODY = COPIES_KEY_DER.subarray(0, 15).toString('base64');

/** Whether the key `made` gives is the copies' own: of their kind, its public half the recipient's bytes; false where none is made. */
function isCopiesKey(made: () => KeyObject, recipient: Recipient): boolean {
    try {
        const key = made();
        return key.asymmetricKeyType === COPIES_KEY_TYPE && Buffer.from(String(createPublicKey(key).export({ format: 'jwk' }).x), 'base64url').equals(recipient.raw);
    } catch {
        return false;
    }
}

/** A text with each line end of YAML's an LF: a CRLF, a CR, a NEL, an LS, a PS. */
const lf = (text: string): string => text.replace(/\r\n?|[\u0085\u2028\u2029]/g, '\n');
/**
 * An escape of YAML's double-quoted scalars, JSON's strings' among them: of a character by its code, up to U+10FFFF; of a line break with
 * the next line's indent; or of one character.
 */
const ESCAPE = /\\(?:x([0-9A-Fa-f]{2})|u([0-9A-Fa-f]{4})|U(00(?:0[0-9A-Fa-f]|10)[0-9A-Fa-f]{4})|\n[ \t]*|([\s\S]))/g;
/** What each escape of one character stands for in a value: YAML's and JSON's, a backslash and a tab, a NEL, a non-breaking space, an LS and a PS. */
const EXACT: Readonly<Record<string, string>> = {
    0: '\0', a: '\x07', b: '\b', t: '\t', '\t': '\t', n: '\n', v: '\v', f: '\f', r: '\r', e: '\x1b', ' ': ' ', '"': '"', '/': '/', '\\': '\\', N: '\x85', _: '\xa0',
    L: '\u2028', P: '\u2029',
};
/** What each escape of one character stands for to the scan: each line end of YAML's an LF, its non-breaking space a space. */
const ESCAPED: Readonly<Record<string, string>> = { ...EXACT, N: '\n', _: ' ', L: '\n', P: '\n' };
/**
 * A text of LF line ends with each escape read as what it stands for, an escaped line break with the next line's indent as nothing, and
 * one neither YAML nor JSON reads kept as it stands.
 */
const unescaped = (text: string): string => text.replace(ESCAPE, (escape: string, x?: string, u?: string, U?: string, one?: string) => {
    const code = x ?? u ?? U;
    return code !== undefined ? String.fromCodePoint(Number.parseInt(code, 16)) : one === undefined ? '' : ESCAPED[one] ?? escape;
});

/** The line breaks of a run of blanks and line breaks, as YAML keeps an empty line's: an LF, a NEL's an LF, an LS or a PS itself. */
const breaksIn = (run: string): string => run.replace(/[ \t]/g, '').replace(/\x85/g, '\n');
/** A text's characters as a JSON string gives them: each escape of a character by its code or of one character read, YAML's too. */
const asJson = (text: string): string => text.replace(/\\(?:x([0-9A-Fa-f]{2})|u([0-9A-Fa-f]{4})|U(00(?:0[0-9A-Fa-f]|10)[0-9A-Fa-f]{4})|([\s\S]))/g,
    (match: string, x?: string, u?: string, U?: string, one?: string) => {
        const code = x ?? u ?? U;
        return code !== undefined ? String.fromCodePoint(Number.parseInt(code, 16)) : EXACT[one as string] ?? match;
    });
/**
 * A text's characters as a YAML double-quoted scalar gives them: its CRs an LF, each escape read; a line break -- an LF, a NEL, an LS or a
 * PS -- and the blanks before it, or one escaped, with the next lines' indent, folded as libyaml folds it, each empty line past it its break.
 */
const asYaml = (text: string): string => text.replace(/\r\n?/g, '\n').replace(
    /\\(?:x([0-9A-Fa-f]{2})|u([0-9A-Fa-f]{4})|U(00(?:0[0-9A-Fa-f]|10)[0-9A-Fa-f]{4})|[\n\x85\u2028\u2029]([ \t\n\x85\u2028\u2029]*)|([\s\S]))|[ \t]*([\n\x85\u2028\u2029])([ \t\n\x85\u2028\u2029]*)|[ \t]+/g,
    (match: string, x?: string, u?: string, U?: string, escaped?: string, one?: string, broken?: string, folded?: string) => {
        const code = x ?? u ?? U;
        if (code !== undefined) return String.fromCodePoint(Number.parseInt(code, 16));
        if (escaped !== undefined) return breaksIn(escaped);
        // An LS or a PS stays, the breaks of the empty lines past it after it; an LF or a NEL is a space, or those breaks alone.
        if (broken !== undefined) return broken === '\u2028' || broken === '\u2029' ? broken + breaksIn(folded as string) : breaksIn(folded as string) || ' ';
        return one === undefined ? match : EXACT[one] ?? match;
    });

/** A text as it stands, and its characters as a JSON string and a YAML double-quoted scalar give them, read once and twice: each once. */
function valuesOf(text: string): string[] {
    const once = [asJson(text), asYaml(text)];
    return [...new Set([text, ...once, ...once.flatMap((value) => [asJson(value), asYaml(value)])])];
}

/** A text as it stands and with its escapes read once and twice -- a JSON string's in a YAML scalar's --, each line end of YAML's an LF. */
function viewsOf(text: string): string[] {
    const once = lf(unescaped(lf(text)));
    return [...new Set([lf(text), once, lf(unescaped(once))])];
}

/** Whether a character's code is base64's, its URL form's among them. */
const isBase64 = (code: number): boolean => (code >= 0x30 && code <= 0x39) || (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a) || code === 0x2b || code === 0x2f || code === 0x5f || code === 0x2d;

/**
 * Each run of base64's characters in a view across the line ends that fold it: a word of them, each next one past blanks, a line end and
 * any blank lines, then its `=`s. By a scan of its characters: a regular expression's backtracking would end the stack past a million lines.
 */
function runsIn(view: string): string[] {
    const runs: string[] = [];
    const word = (at: number): boolean => isBase64(view.charCodeAt(at));
    for (let at = 0; at < view.length;) {
        if (!word(at)) {
            at += 1;
            continue;
        }
        const start = at;
        for (;;) {
            while (word(at)) at += 1;
            let next = at;
            while (next < view.length && view[next] !== '\n' && /\s/.test(view[next] as string)) next += 1;
            if (view[next] !== '\n') break;
            while (/\s/.test(view[next] ?? '')) next += 1;
            if (!word(next)) break;
            at = next;
        }
        while (view[at] === '=') at += 1;
        runs.push(view.slice(start, at));
    }
    return runs;
}

/**
 * Each block of a private key's PEM in a view: from each mark an end follows, to the next mark or that end, an end put where a mark cuts
 * it, as OpenSSL decodes a block's lines up to their first dash. By a scan of the marks, in a time the view's size bounds.
 */
function pemsIn(view: string): string[] {
    const [begin, end] = ['-----BEGIN PRIVATE KEY-----', '-----END PRIVATE KEY-----'];
    const blocks: string[] = [];
    for (let from = view.indexOf(begin), to = view.indexOf(end, from + 1); from !== -1 && to !== -1;) {
        const next = view.indexOf(begin, from + 1);
        if (next !== -1 && next < to) blocks.push(`${view.slice(from, next).trimEnd()}\n${end}`);
        else {
            blocks.push(view.slice(from, to + end.length));
            to = view.indexOf(end, next + 1);
        }
        from = next;
    }
    return blocks;
}

/**
 * Each body the copies' key's PEM may have in a text, by its characters alone: from each place their base64 begins, its next 64 of base64's,
 * each other character among them taken out, a line end, a blank or a dash; a mark's or a header's letters stay, before it or past it.
 */
function bodiesIn(text: string): string[] {
    const characters = text.replace(/[^A-Za-z0-9+/]/g, '');
    const bodies: string[] = [];
    for (let at = characters.indexOf(COPIES_KEY_BODY); at !== -1; at = characters.indexOf(COPIES_KEY_BODY, at + 1)) bodies.push(characters.slice(at, at + 64));
    return bodies;
}

/**
 * The characters OpenSSL reads a PEM's lines with from bytes: each line in pieces of 254 bytes, as BIO_gets reads it, each piece up to its
 * first NUL; from the line's start, or from past its last quote before its first NUL, where a value opens. In a time the size bounds.
 */
function toNul(bytes: Buffer, value: boolean): string {
    const kept = Buffer.alloc(bytes.length);
    let [length, from, line, end] = [0, 0, 0, 0];
    for (let nul = bytes.indexOf(0); nul !== -1; nul = bytes.indexOf(0, from)) {
        if (nul >= end) {
            line = bytes.lastIndexOf(0x0a, nul) + 1;
            if (value) line += bytes.subarray(line, nul).lastIndexOf(0x22) + 1;
            end = bytes.indexOf(0x0a, nul) + 1 || bytes.length;
        }
        length += bytes.copy(kept, length, from, nul);
        from = Math.min(line + (Math.floor((nul - line) / 254) + 1) * 254, end);
    }
    length += bytes.copy(kept, length, from);
    return kept.toString('latin1', 0, length);
}

/**
 * The base64 views of a text may hold, by their characters alone: each run of base64's characters across the line ends that fold it, in
 * each view and in each with its lines' blanks taken out, from each of its first three lines, a word before them passed over; 24 characters
 * at least, the base64 of 18 bytes, the shortest text a check finds (`format:gbsecrets/1`).
 */
function base64In(views: readonly string[]): string[] {
    const scanned = new Set(views.flatMap((view) => [view, view.replace(/[^\S\n]+/g, '')]));
    return [...new Set([...scanned].flatMap((view) => runsIn(view).flatMap((run) => {
        const lines = run.split(/\s+/);
        return lines.slice(0, 3).map((_, from) => lines.slice(from).join('')).filter((candidate) => candidate.length >= 24);
    })))];
}

/**
 * Why a file of the installation's folder is held out of every copy by what it holds, whatever its name; null where it is not: the masker's
 * secrets document or a private JWK at any depth of a JSON document, the copies' own key as PEM or DER; each in a JSON string or a YAML scalar,
 * its escapes read or not, and in base64 too, as a Secret's `data` holds one. Others are named in the settings.
 */
export function heldOutByContent(data: Buffer, recipient: Recipient): string | null {
    // The bytes its base64 gives the check, each run from each of its first three lines, each text once, nested within it too: 16 times its
    // size and 64 KiB at most, so that no nesting makes the check's time grow past what its size bounds; past them READ_PAST, which the
    // folder's copy refuses. A bound of ours, fixed in the code: a Secret's keys and certificates, nested twice, give it below half of it.
    return heldOutWithin(data, recipient, { decoded: 16 * data.length + 64 * 1024, read: new Set() });
}

/** The check's answer for a file it reads only in part, its base64 nested past the bound: the folder's copy refuses it by its name. */
export const READ_PAST = 'base64 nested past what the check reads';

/**
 * heldOutByContent's answer for `data`, its base64's bytes read only while the bound `left` holds: past it, READ_PAST. Each text its
 * base64 gives is read once in a file's check, by its digest in `left.read`: a nest's levels give the same ones again from each line.
 */
function heldOutWithin(data: Buffer, recipient: Recipient, left: { decoded: number; readonly read: Set<string> }): string | null {
    const text = data.toString('utf8').replace(/^\uFEFF/, '');
    if (/^\s*[[{]/.test(text)) {
        let parsed: unknown;
        try {
            parsed = JSON.parse(text);
        } catch {
            parsed = null;
        }
        // Each object and list the document holds, from an explicit stack, so that no depth of it exhausts the call's.
        const anywhere = (value: unknown, is: (held: Record<string, unknown>) => boolean): boolean => {
            for (const stack = [value]; stack.length > 0;) {
                const held = stack.pop();
                if (held === null || typeof held !== 'object') continue;
                if (is(held as Record<string, unknown>)) return true;
                for (const inner of Object.values(held)) stack.push(inner);
            }
            return false;
        };
        if (anywhere(parsed, (held) => held['format'] === 'gbsecrets/1')) return 'the masker\'s secrets document';
        if (anywhere(parsed, (held) => typeof held['kty'] === 'string' && typeof held['d'] === 'string')) return 'a private key in JWK';
    }
    // The two inside another document -- a JSON string, a YAML block --, by their marks: the secrets' format; a JWK's kind and private part,
    // 16 characters at least, below the 43 of a 32-byte key's, the shortest: a bound of our own, fixed in the code.
    const views = viewsOf(text);
    for (const view of views) {
        if (/["']?format["']?\s*:\s*["']?gbsecrets\/1(?![0-9])/.test(view)) return 'the masker\'s secrets document';
        if (/["']?kty["']?\s*:/.test(view) && /(?:^|[\s{,])["']?d["']?\s*:\s*["']?[A-Za-z0-9_-]{16,}/m.test(view)) return 'a private key in JWK';
    }
    for (const pem of new Set(views.flatMap(pemsIn))) {
        if (isCopiesKey(() => createPrivateKey(pem.split('\n').map((line) => line.trim()).join('\n')), recipient)) return 'the copies\' key';
    }
    // Its PEM's body by its characters, in the file's text and in each value: each as it stands and, where it holds a NUL, read as OpenSSL reads
    // a PEM's lines: the file's from its bytes; a value's from its characters, whose lines may begin at their start or past a quote, and each
    // line cut at its NUL, as OpenSSL reads a line whose NUL is in its last piece.
    const values = valuesOf(text);
    const nulled = (value: string): string[] => [toNul(Buffer.from(value), false), toNul(Buffer.from(value), true), value.replace(/\0[^\n]*/g, '')];
    const texts = new Set([...values, text.includes('\0') ? toNul(data, false) : text, ...values.slice(1).flatMap((value) => (value.includes('\0') ? nulled(value) : []))]);
    for (const body of new Set([...texts].flatMap(bodiesIn))) {
        if (isCopiesKey(() => createPrivateKey({ key: Buffer.from(body, 'base64'), format: 'der', type: 'pkcs8' }), recipient)) return 'the copies\' key';
    }
    // Its DER by the file's bytes, and by each value's characters as Latin-1 gives them.
    for (const bytes of [data, ...values.map((characters) => Buffer.from(characters, 'latin1'))]) {
        for (let at = bytes.indexOf(COPIES_KEY_DER); at >= 0; at = bytes.indexOf(COPIES_KEY_DER, at + 1)) {
            const der = bytes.subarray(at, at + COPIES_KEY_DER.length + 32);
            if (isCopiesKey(() => createPrivateKey({ key: der, format: 'der', type: 'pkcs8' }), recipient)) return 'the copies\' key';
        }
    }
    // The file whole or a document's value in base64, as a Secret's `data` holds one, wherever a view holds it: its bytes read the same way.
    for (const value of base64In(views)) {
        const decoded = Buffer.from(value, 'base64');
        const digest = createHash('sha256').update(decoded).digest('base64');
        if (left.read.has(digest)) continue;
        left.read.add(digest);
        left.decoded -= decoded.length;
        if (left.decoded < 0) return READ_PAST;
        const why = heldOutWithin(decoded, recipient, left);
        if (why !== null) return why;
    }
    return null;
}

export type FolderDone = {
    readonly name: string; readonly entries: number; readonly bytes: number; readonly leftOut: ReadonlyArray<{ readonly path: string; readonly why: string }>; readonly version: string;
};

/**
 * The most of an installation folder's archive read: it is held whole while what it leaves out is found. A prudent bound of our own, fixed
 * in the code.
 */
const FOLDER_MOST = 256 * 1024 * 1024;

/** The bytes a blank, a tab or a line end begins or ends with taken off. */
function trimmed(data: Buffer): Buffer {
    const blank = (byte: number | undefined): boolean => byte === 0x20 || byte === 0x09 || byte === 0x0a || byte === 0x0d;
    let start = 0;
    let end = data.length;
    while (start < end && blank(data[start])) start += 1;
    while (end > start && blank(data[end - 1])) end -= 1;
    return data.subarray(start, end);
}

/** A name with each control character written as its escape, `\u000a` for an LF. */
const escaped = (name: string): string => name.replace(new RegExp(CONTROL.source, 'g'), (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);

/** Why a path is left out, by its own name or a folder's it lies in; null where none of `whys` names it. */
function whyIn(whys: ReadonlyMap<string, string>, path: string): string | null {
    for (let at = path; at !== ''; at = at.slice(0, Math.max(0, at.lastIndexOf('/')))) {
        const why = whys.get(at);
        if (why !== undefined) return why;
    }
    return null;
}

/**
 * The installation's folder copied from its tar, each entry its own bytes, less those the settings name or its configuration leaves out
 * (configuration.ts), each with what its links reach, those held out by content, a hard link to or from any and any file of their bytes:
 * its archive read whole first, at most `most` bytes, put, then its record, with what is outside the folder; refused (FolderRefused) first.
 */
export async function copyFolder(place: Place, recipient: Recipient, source: AsyncIterable<Buffer>, leavesOut: readonly string[], at: Date, most = FOLDER_MOST): Promise<FolderDone> {
    const all: TarEntry[] = [];
    let read = 0;
    try {
        // Each entry 64 MiB at most: a prudent bound of our own, fixed in the code.
        for await (const entry of tarEntries(source, 64 * 1024 * 1024)) {
            read += entry.blocks.length;
            if (read > most) throw new FolderRefused('the folder\'s archive is past its bound');
            all.push(entry);
        }
    } catch (error) {
        throw error instanceof TarRefused ? new FolderRefused(error.message) : error;
    }
    // An entry's name or link holding a control character, a line end among them, which a record's or a log's line would carry: refused,
    // its characters written as escapes in the refusal.
    const controlled = all.find((entry) => CONTROL.test(entry.path) || CONTROL.test(entry.link));
    if (controlled !== undefined) throw new FolderRefused(`${escaped(controlled.path)}: an entry's name or link holding a control character`);
    // A name that leaves the folder -- through `..`, which the restore's tar refuses, or from the root, which tar extracts under another --:
    // no tar of a folder writes one.
    const away = all.find((entry) => entry.path.startsWith('/') || entry.path.split('/').includes('..'));
    if (away !== undefined) throw new FolderRefused(`${away.path}: an entry's name that leaves the folder`);
    // A name the archive gives twice -- a tar appended to --, which the configuration reads as its last entry while the copy would keep
    // each: no tar of a folder writes one.
    const seen = new Set<string>();
    const twice = all.find((entry) => seen.size === seen.add(entry.path).size);
    if (twice !== undefined) throw new FolderRefused(`${twice.path}: a name the archive gives twice`);
    const links = new Map(all.filter((e) => e.type === '2').map((e) => [e.path, e.link] as const));
    // Each name the settings leave out, and the file or folder it reaches through the folder's symbolic links.
    const bySettings = new Map(leavesOut.flatMap((p) => [p, resolvedIn(links, p) ?? '']).filter((p) => p !== '').map((p) => [p, 'named by the settings'] as const));
    const configuration = configurationOf(all, (real) => whyIn(bySettings, real) !== null);
    const name = `folder/${folderStampOf(at)}-${configuration.version}`;
    if (!FOLDER_COPY.test(`${name}/data`)) throw new FolderRefused(`${configuration.kustomization}: the database image's tag is not one of Docker's`);
    const why = new Map<string, string>();
    for (const entry of all) {
        const reason = whyIn(bySettings, entry.path) ?? whyIn(configuration.leftOut, entry.path) ?? heldOutByContent(entry.data, recipient);
        // A file the check reads only in part, neither copied nor left out unread: refused by its name, which the settings' list may leave out.
        if (reason === READ_PAST) throw new FolderRefused(`${entry.path}: ${reason}`);
        if (reason !== null) why.set(entry.path, reason);
    }
    // Each file's bytes with blanks and line ends at both ends taken off, as one secret is written with or without them; one of blanks alone none.
    const digests = new Map(all.map((e) => [e, trimmed(e.data)] as const).filter(([, bytes]) => bytes.length > 0)
        .map(([e, bytes]) => [e, createHash('sha256').update(bytes).digest('hex')] as const));
    for (let grown = true; grown;) {
        grown = false;
        const gone = all.filter((e) => why.has(e.path));
        const bytes = new Set(gone.flatMap((e) => digests.get(e) ?? []));
        for (const entry of all.filter((e) => !why.has(e.path))) {
            const linked = (entry.type === '1' && why.has(entry.link)) || gone.some((g) => g.type === '1' && g.link === entry.path);
            const digest = digests.get(entry);
            if (!linked && (digest === undefined || !bytes.has(digest))) continue;
            why.set(entry.path, linked ? 'a link to or from a file left out' : 'the bytes of a file left out');
            grown = true;
        }
    }
    const kept = all.filter((e) => !why.has(e.path));
    if (kept.length === 0) throw new FolderRefused('the folder\'s archive holds nothing to copy');
    async function* blocks(): AsyncGenerator<Buffer> {
        for (const entry of kept) yield entry.blocks;
        yield TRAILER;
    }
    const bytes = await place.putStream(`${name}/data`, sealed(gzipped(blocks()), recipient));
    const leftOut = [...all.filter((e) => why.has(e.path)).map((e) => ({ path: e.path, why: why.get(e.path) as string })), ...configuration.filesOutside];
    const { version, kustomization, outside } = configuration;
    const record = { format: FORMAT, kind: 'folder', at: at.toISOString(), version, kustomization, leftOut, outside, entries: kept.length, bytes };
    await place.put(`${name}/done`, await whole(sealed(sourceOf(Buffer.from(JSON.stringify(record))), recipient)));
    return { name, entries: kept.length, bytes, leftOut, version };
}

/** A copy read back whole, as the restore and the guide's checks read it: decrypted, decompressed. */
export async function readCopy(place: Place, identity: Identity, name: string): Promise<AsyncIterable<Buffer> | null> {
    const stored = await place.get(name);
    return stored === null ? null : gunzipped(opened(stored, identity));
}

/** A whole copy's record, read with the copies' key. */
export async function wholeRecord(place: Place, identity: Identity, folder: string): Promise<Record<string, any> | null> {
    const stored = await place.get(`${folder}/done`);
    return stored === null ? null : JSON.parse((await whole(opened(stored, identity))).toString('utf8')) as Record<string, any>;
}

export type Whole = {
    readonly series: string; readonly folder: string; readonly stamp: string; readonly firstLog: string; readonly at: number;
    /** Whether both its objects are held, its archive and its record, of one name: a copy restores from no other. */
    readonly done: boolean;
    /** When its record was put, as the place dates it: the copy restores from then on. NaN where the place gives no date, null where not done. */
    readonly doneAt: number | null;
};

/** A whole copy's objects as the place holds them: its archive, and its record's date as the place gives it, null where it holds none. */
type WholeObjects = Omit<Whole, 'done' | 'doneAt'> & { readonly data: boolean; readonly record: number | null };

function wholeObjectsOf(held: readonly Held[]): WholeObjects[] {
    const byFolder = new Map<string, WholeObjects>();
    for (const { name, modifiedAt } of held) {
        const m = /^(\d+)\/base\/(\d{8}T\d{6}Z)-([0-9A-F]{24})\/(data|done)$/.exec(name);
        if (m === null) continue;
        const folder = `${m[1]}/base/${m[2]}-${m[3]}`;
        const seen = byFolder.get(folder) ?? { series: m[1] as string, folder, stamp: m[2] as string, firstLog: m[3] as string, at: timeOfStamp(m[2] as string), data: false, record: null };
        byFolder.set(folder, m[4] === 'done' ? { ...seen, record: Date.parse(modifiedAt) } : { ...seen, data: true });
    }
    return [...byFolder.values()].sort((a, b) => a.at - b.at || (a.folder < b.folder ? -1 : 1));
}

/** The whole copies the place holds, each by its series and its start, done or not, oldest first. */
export function wholesOf(held: readonly Held[]): Whole[] {
    return wholeObjectsOf(held).map(({ data, record, ...w }) => ({ ...w, done: data && record !== null, doneAt: data ? record : null }));
}

/** A whole copy's one object held where the other is not -- an orphan's, or a copy's whose record is still to come --; null where both are. */
const aloneOf = (w: WholeObjects): 'data' | 'done' | null => (w.record === null ? 'data' : w.data ? null : 'done');

/**
 * Whether a copy begun at `at` is more than a day old at `now`: a copy's one object is an orphan's then, its other never to come. A
 * prudent bound of our own, fixed in the code.
 */
const aDayOn = (at: number, now: number): boolean => now - at > DAY_MS;

/** A folder's copy's objects the place holds: its archive and its record, or its one object for a copy named to the second. */
const objectsOf = (copy: FolderCopy): string[] => (copy.dataName === copy.folder ? [copy.folder]
    : [...(copy.data ? [copy.dataName] : []), ...(copy.done ? [`${copy.folder}/done`] : [])]);

/**
 * The copies the place holds with one of their two objects alone, whole copies' and the folder's, by their folder's name: a record without
 * its archive at once, as nothing restores from it; an archive without its record once a day on.
 */
export function orphansOf(held: readonly Held[], now: number): { readonly whole: string[]; readonly folder: string[] } {
    const orphan = (alone: 'data' | 'done' | null, at: number): boolean => alone === 'done' || (alone === 'data' && aDayOn(at, now));
    return {
        whole: wholeObjectsOf(held).filter((w) => orphan(aloneOf(w), w.at)).map((w) => w.folder),
        folder: folderCopiesOf(held).filter((f) => orphan(f.data === f.done ? null : f.data ? 'data' : 'done', f.at)).map((f) => f.folder),
    };
}

/** What a prune took away and kept, and the series whose window no whole copy covers, of which it took nothing. */
export type Pruned = { readonly removed: number; readonly kept: number; readonly heldBack: readonly string[] };

/**
 * A name the copies give, a series' log file or whole copy, or a folder's copy (folderCopiesOf), to the millisecond with its version or
 * to the second: nothing else of a place shared with other files is the copies' to take away.
 */
const COPY_NAME = new RegExp('^(?:\\d+/(?:wal/(?:[0-9A-F]{24}(?:\\.partial|\\.[0-9A-F]{8}\\.backup)?|[0-9A-F]{8}\\.history)|base/\\d{8}T\\d{6}Z-[0-9A-F]{24}/(?:data|done))'
    + '|folder/(?:\\d{8}T\\d{6}\\.\\d{3}Z-[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}/(?:data|done)|\\d{8}T\\d{6}Z))$');

/**
 * The copies past their days taken away, of their own names alone: of a series, the whole copies older than its newest done by the border,
 * by its record's time as the restore picks one, and the log older than that one's; of the folder's, those older than its newest whole one
 * past the days, both objects together; a copy's lone object a day on; a dead series whole. A timeline's history is kept with its series.
 */
export async function prune(place: Place, keptDays: number, now: Date): Promise<Pruned> {
    const held = await place.list('');
    const edge = now.getTime() - keptDays * DAY_MS;
    const doomed = new Set<string>();
    const heldBack: string[] = [];
    const ours = held.filter((h) => COPY_NAME.test(h.name));
    const logs = ours.filter((h) => !h.name.startsWith('folder/'));
    for (const series of new Set(logs.map((h) => h.name.split('/')[0] as string))) {
        const own = logs.filter((h) => h.name.startsWith(`${series}/`));
        if (own.reduce((newest, h) => Math.max(newest, Date.parse(h.modifiedAt)), -Infinity) < edge) { own.forEach((h) => doomed.add(h.name)); continue; }
        const wholes = wholesOf(own);
        // A file older than the border and no whole copy done by it: the window is not restorable from what is held, so nothing of it goes.
        if (!wholes.some((w) => w.done && (w.doneAt as number) <= edge) && own.some((h) => Date.parse(h.modifiedAt) < edge)) {
            heldBack.push(series);
            continue;
        }
        for (const w of wholeObjectsOf(own)) {
            const alone = aloneOf(w);
            if (alone !== null && aDayOn(w.at, now.getTime())) doomed.add(`${w.folder}/${alone}`);
        }
        const past = wholes.filter((w) => w.done && (w.doneAt as number) < edge);
        const cutoff = past.at(-1);
        if (cutoff === undefined) continue;
        for (const w of past.slice(0, -1)) [`${w.folder}/data`, `${w.folder}/done`].forEach((n) => doomed.add(n));
        for (const h of own) {
            const file = /^\d+\/wal\/([0-9A-F]{24})(\.partial|\.[0-9A-F]{8}\.backup)?$/.exec(h.name);
            if (file !== null && (file[1] as string) < cutoff.firstLog) doomed.add(h.name);
        }
    }
    const folders = folderCopiesOf(ours);
    for (const f of folders.filter((c) => c.data && c.done && c.at < edge).slice(0, -1)) objectsOf(f).forEach((n) => doomed.add(n));
    for (const f of folders.filter((c) => c.data !== c.done && aDayOn(c.at, now.getTime()))) objectsOf(f).forEach((n) => doomed.add(n));
    for (const name of doomed) await place.remove(name);
    return { removed: doomed.size, kept: held.length - doomed.size, heldBack };
}
