// What the two commands that take a folder of ./tools/up's share, its start (up.ts) and the renewal of its certificates (renew.ts). THE FOLDER,
// held by one run at a time, whichever of the two. ITS KEYS, TEST material made once, at its first run (testing/material.ts): they alone open
// what its database holds, so a folder that lacks one is refused, and none is made beside that database. THE TERM of the masker's
// certificates, VALIDITY_DAYS from when they were made (services/masker/src/custody/testing/provision.ts): what is said of it before its end,
// near it and past it, each time with the command that certifies the same keys again. And WHAT THE SYSTEM REFUSES of its files, told by the
// file and what to do, by whichever process of a run meets it. No line of these holds a key, or a secret.

import { spawnSync } from 'node:child_process';
import { accessSync, appendFileSync, constants, existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { USES, compileAnchor, parseCertificate, type AnchorSpec } from '../../packages/anchor/src/index.ts';
import { parseSecrets, type SecretsDocument } from '../../services/masker/src/custody/secretStore.ts';
import type { DevCertified } from '../../services/masker/src/custody/testing/provision.ts';

const REPO = join(import.meta.dirname, '..', '..');

/** What ends a command of a folder's with a line of its own, and no stack. */
export class UpRefused extends Error {}

/** An argument as a shell takes it whole. */
export const inShell = (text: string): string => (/^[\w@%+=:,./-]+$/.test(text) ? text : `'${text.replaceAll('\'', '\'\\\'\'')}'`);

/** The command that renews a folder's certificates, as a shell of any directory takes it. */
const renewalOf = (folder: string): string => `${inShell(join(REPO, 'tools', 'renew-certificates'))} ${inShell(folder)}`;

/** A path as it is once its links are followed, what of it is not there yet left as it is written. */
function followed(path: string): string {
    try {
        return realpathSync(path);
    } catch {
        return dirname(path) === path ? path : join(followed(dirname(path)), basename(path));
    }
}

/** Whether a path, its links followed, is a place's or the place itself. */
function isIn(place: string, path: string): boolean {
    const within = relative(place, path);
    return within !== '..' && !within.startsWith(`..${sep}`);
}

// ---------------------------------------------------------------- what the system refuses of its files

/** The codes of a disk with no room, or of a person's share of one. */
const FULL: readonly string[] = ['ENOSPC', 'EDQUOT'];
/** Those of a file whose permissions keep it from whoever asks. */
const CLOSED: readonly string[] = ['EACCES', 'EPERM'];

const full = (where: string) => new UpRefused(`the disk is full, and nothing can be written in ${where}: make room, then run this again`);

/** The refusal of a folder that cannot be made, or in which nothing can be written. */
function unwritable(error: unknown): UpRefused {
    const { code = '' } = error as NodeJS.ErrnoException;
    return FULL.includes(code) ? full('the folder') : new UpRefused(`the folder cannot be made, or written in: ${code}: ${CLOSED.includes(code)
        ? 'where it is there, chmod 700 it as its owner, else give the path of one where you may make it' : 'give a folder, or the path of one where it can be made'}, then run this again`);
}

/**
 * The refusal of what ends a command of a folder's: its own, or the system's of a file of the folder, by the file's path and its code; null
 * for anything else. A full disk is one wherever it is met: the system names no file where it is a text that has no room.
 */
export function refusalOf(error: unknown, folder: string): UpRefused | null {
    if (error instanceof UpRefused) return error;
    const { code = '', path } = error as NodeJS.ErrnoException;
    const elsewhere = path !== undefined && !isIn(followed(resolve(folder)), path);
    if (FULL.includes(code)) return full(elsewhere ? inShell(dirname(path)) : 'the folder');
    if (path === undefined || elsewhere) return null;
    return new UpRefused(`${path} cannot be read or written: ${code}: ${CLOSED.includes(code)
        ? `chmod -R u+rwX ${inShell(folder)}, as the folder's owner` : 'put that right, or put the folder back from its latest copy'}, then run this again`);
}

/** What a command of a folder's says of what ended it: its refusal, or the stack of what is none. */
export const endedBy = (error: unknown, folder: string): string => refusalOf(error, folder)?.message ?? (error as Error).stack ?? String(error);

/** Keeps a line in a file of the folder's, its owner's alone: a run cut short, or a full disk, leaves the one that was there. */
export function keepIn(file: string, line: string): void {
    const making = `${file}.making`;
    try {
        writeFileSync(making, `${line}\n`, { mode: 0o600 });
        renameSync(making, file);
    } catch (error) {
        rmSync(making, { force: true });
        throw error;
    }
}

// ---------------------------------------------------------------- held

/** A folder's permissions by which its group or others may put another's file in the place of one of its own. */
const WRITTEN_BY_OTHERS = 0o022;

/** What a process that a run starts, or a run itself, is told by in a list of processes, whatever the checkout's path and the locale. */
const OURS = /tools\/product\/|services\/core\/src\/process\/|services\/masker\//;

/** What a person is told where nothing but a mark in the way says that a run holds the folder, and only they can tell. */
const byHand = (mark: string): string => `make sure that no product runs on the folder, in any terminal, then remove ${inShell(mark)}, and run this again`;

/** The command that prints where a process runs: what a folder it was given by a relative path is relative to. */
const whereItRuns = (pid: number): string => (process.platform === 'linux' ? `readlink /proc/${pid}/cwd` : `lsof -a -p ${pid} -d cwd`);

/**
 * How a person tells whose a process is, by commands that show nothing it holds of its environment, where a database's password may be: of a
 * run's own two, what it was given and where it runs; of the processes it starts, not every one of which is given the folder on its command
 * line, those whose environment names `folder`, by their numbers alone.
 */
const givenTo = (pid: number): string => `ps -ww -p ${pid} -o command= prints the folder it was given, and ${whereItRuns(pid)} where it runs, which a relative one starts from`;
const ownOf = (folder: string, pids: readonly number[]): string => `for p in ${pids.join(' ')}; do ps eww $p | grep -qF ${inShell(`${folder}/`)} && echo $p; done`;

/**
 * The processes `mark` names, as it holds them, that the system lists among ours: a number it has given since to a process of another command
 * is none of them, one given to another folder's run is. Refused where its list tells nothing: no ps, one that fails, or whose list lacks
 * this very process.
 */
function stillThere(mark: string, named: string): readonly number[] {
    const { status, stdout } = spawnSync('ps', ['-A', '-ww', '-o', 'pid=,command='], { encoding: 'utf8', maxBuffer: 64 << 20 });
    const listed = status === 0 ? stdout.split('\n').map((line) => ({ pid: Number.parseInt(line, 10), ours: OURS.test(line) })) : [];
    if (!listed.some(({ pid }) => pid === process.pid)) throw new UpRefused(`ps does not list what runs on this machine, so nothing tells whether a product runs on the folder: once it does, run this again; or ${byHand(mark)}`);
    const pids = new Set(named.split('\n').map(Number));
    return listed.filter(({ pid, ours }) => ours && pids.has(pid)).map(({ pid }) => pid);
}

/** Whom a mark names, by `read`, as it holds them; '' where it names nobody, a link to nothing among them; null where there is none. */
function namedIn(mark: string, read: (mark: string) => string): string | null {
    try {
        return read(mark);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new UpRefused(`the folder's mark cannot be made or read: ${byHand(mark)}`);
        return lstatSync(mark, { throwIfNoEntry: false }) === undefined ? null : '';
    }
}

/** How often a run tries a mark that others make and take away as it does. */
const TRIES = 5;

/**
 * The folder, made for its owner alone, held by one run at a time: its mark, `running`, names `run` -- the command's own process, which a
 * person ends it by --, then this process, a start's keeper or that command itself, then each process it started. What a run cut short left
 * of a mark, or of what a renewal was writing, is taken away.
 */
export function held(path: string, run: number): { readonly folder: string; readonly started: (pid: number) => void; free(): void } {
    if (isIn(REPO, followed(resolve(path)))) throw new UpRefused('the folder is in the repository, whose gates and commits would take its TEST keys: give one elsewhere');
    let folder: string;
    try {
        mkdirSync(path, { recursive: true, mode: 0o700 });
        folder = realpathSync(path);
        accessSync(folder, constants.W_OK | constants.X_OK);
    } catch (error) {
        throw unwritable(error);
    }
    if ((statSync(folder).mode & WRITTEN_BY_OTHERS) !== 0) throw new UpRefused(`others may write in the folder, where its keys are: chmod 700 ${inShell(folder)}`);
    const mark = join(folder, 'running');
    const names = `${run}\n${process.pid}\n`;
    const remove = (paths: readonly string[]) => { for (const path of paths) rmSync(path, { force: true }); };
    /** Makes a mark by `make`, and says whether it did: not where there is one. */
    const made = (make: () => void): boolean => {
        try {
            make();
            return true;
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;
            throw unwritable(error);
        }
    };
    /** Refuses the folder where one of those a mark names, as it holds them, is there still. */
    const refuseThere = (of: string, named: string): void => {
        const there = stillThere(of, named);
        const [holder, keeper] = named.split('\n').map((line) => Number.parseInt(line, 10)) as [number, number];
        // A number outlives its process: the run of another folder may have it by now.
        const whose = (pid: number) => `${givenTo(pid)}: where that is not this one, another folder's run took the number: ${byHand(of)}`;
        if (there.includes(holder)) throw new UpRefused(`the folder is another run's, process ${holder}'s: stop it, with Ctrl-C in its terminal, and run this again. ${whose(holder)}`);
        if (there.includes(keeper)) throw new UpRefused(`the folder's run is ending, its keeper process ${keeper}'s: run again once it has. ${whose(keeper)}`);
        if (there.length > 0) {
            throw new UpRefused(`a run of the folder was killed, and processes it named are there still: ${there.join(' ')}. ${ownOf(folder, there)} prints the numbers of those that are its own: kill those, and run this again; `
                + `where it prints none, other runs took their numbers: ${byHand(of)}`);
        }
    };
    const others = () => new UpRefused('other runs take the folder and leave it, one after the other: run again once they have ended');
    /**
     * Makes `taking` this run's own: a link to nothing whose text names the run, there whole or not at all. One whose run is gone gives its
     * place, by a move, to that of the run that has made `<taking>.taking` its own in the same way, which one run at a time has: so, as far as
     * the system's list tells who is there, the mark of a run that is there is taken away by no other, whichever is stopped or cut short, and
     * one cut short keeps no other out.
     */
    const take = (taking: string): void => {
        const next = `${taking}.taking`;
        for (let time = 0; time < TRIES; time++) {
            if (made(() => symlinkSync(names, taking))) return;
            const named = namedIn(taking, readlinkSync);
            if (named === null) continue;
            refuseThere(taking, named);
            take(next);
            if (namedIn(taking, readlinkSync) === named && made(() => renameSync(next, taking))) return;
            remove([next]);
        }
        throw others();
    };
    // The folder's mark is read, taken away and made by one run at a time, the one whose `running.taking` is there; but a run of 1.0.0 or of
    // 1.0.1 asks for none, and may make the mark at any moment: it is never written over.
    const taking = `${mark}.taking`;
    take(taking);
    try {
        const named = namedIn(mark, (path) => readFileSync(path, 'utf8'));
        if (named !== null) {
            refuseThere(mark, named);
            remove([mark]);
        }
        if (!made(() => writeFileSync(mark, names, { flag: 'wx', mode: 0o600 }))) throw others();
    } finally {
        remove([taking]);
    }
    remove(Object.values(CERTIFIED).map((file) => renewingOf(folder, file)));
    return { folder, started: (pid) => appendFileSync(mark, `${pid}\n`), free: () => remove([mark]) };
}

// ---------------------------------------------------------------- its keys

/** Where a folder's material is. */
export const materialIn = (folder: string, ...path: readonly string[]) => join(folder, 'material', ...path);

/** Whether a folder's keys are to be made: it has none yet, and names no database whose rows others would open. */
export const isFirstRun = (folder: string): boolean => !['material', 'database', 'database-url'].some((name) => existsSync(join(folder, name)));

/** The masker's secrets, its anchor, which clients read too, and the certificates the core serves them: what a renewal writes. */
export const CERTIFIED = Object.freeze({ secrets: 'masker/test-secrets.json', anchor: 'masker/test-anchor.json', served: 'core/masker-certificates.json' });

/** Where a renewal writes a file of the material's, before it takes the place of the one there. */
export const renewingOf = (folder: string, file: string): string => `${materialIn(folder, file)}.renewing`;

/** The files of its material every start hands its processes. */
const HANDED = Object.freeze([
    ...Object.values(CERTIFIED), 'core/ticket-key', 'core/owner-key',
    'channel/ca.pem', 'channel/core.pem', 'channel/core.key', 'channel/masker.pem', 'channel/masker.key', 'localhost/edge.pem', 'localhost/edge.key',
]);

/**
 * Those a start hands over besides where a double stands for the identity provider, and for the models. Not localhost/ca.pem, which the core
 * trusts the identity provider's double by: without it the product comes up, and its API answers.
 */
export const HANDED_FOR = Object.freeze({
    identity: ['core/identity-client-secret', 'provider/person.json', 'localhost/provider.pem', 'localhost/provider.key'],
    models: ['core/models-key'],
});

/** Certificates as a file lists them, one at the least, each a certificate's text. */
function listed(certificates: readonly string[]): readonly string[] {
    if (certificates.length === 0) throw new TypeError('no certificate');
    for (const certificate of certificates) parseCertificate(certificate);
    return certificates;
}

/** The refusal of a folder whose material is not what its first run made, by the file that shows it, and what to do. */
export const notWhole = (folder: string, file: string, why: string) => new UpRefused(`the folder's material is not as ./tools/up made it: ${materialIn(folder, file)} ${why}. Its keys alone open what the folder's `
    + `database holds, so none are made anew: put ${materialIn(folder)} back from the latest copy of the folder, then make its core/ticket-key anew, as docs/guide/install-mac.md says; a new installation takes another folder`);

/** Refuses a folder whose material lacks one of these files, or keeps one from the processes that read it. */
export function refuseMissing(folder: string, files: readonly string[] = HANDED): void {
    for (const file of files) {
        try {
            accessSync(materialIn(folder, file), constants.R_OK);
        } catch (error) {
            throw CLOSED.includes((error as NodeJS.ErrnoException).code ?? '') ? error : notWhole(folder, file, 'is not there');
        }
    }
}

/** What certifies the masker's keys in a folder's material; or its refusal, where a file every start hands its processes is missing, or one of these three is no such file. */
export function certifiedIn(folder: string): DevCertified {
    refuseMissing(folder);
    const read = <T>(file: string, as: (text: string) => T): T => {
        try {
            return as(readFileSync(materialIn(folder, file), 'utf8'));
        } catch {
            throw notWhole(folder, file, 'cannot be read as what it is');
        }
    };
    return {
        secrets: read(CERTIFIED.secrets, (text) => {
            listed(parseSecrets(text).certificates);
            return JSON.parse(text) as SecretsDocument;
        }),
        anchor: read(CERTIFIED.anchor, (text) => {
            const anchor = JSON.parse(text) as AnchorSpec;
            compileAnchor(anchor);
            return anchor;
        }),
        served: read(CERTIFIED.served, (text) => listed((JSON.parse(text) as { readonly certificates: readonly string[] }).certificates)),
    };
}

// ---------------------------------------------------------------- their term

/**
 * Until when the masker's keys in service are certified, in seconds since the Unix epoch: the first of their ends, each key's the last of its
 * certificates', in the masker's own file and in what the core serves, whose terms a renewal cut short leaves apart.
 */
export function certifiedUntil({ secrets, served }: DevCertified): number {
    const inService = USES.flatMap((use) => secrets.keys[use]).filter(({ state }) => state === 'in_service');
    return Math.min(...[secrets.certificates, served].flatMap((certificates) => {
        const bodies = certificates.map((certificate) => parseCertificate(certificate).body);
        return inService.map(({ kid }) => bodies.filter((body) => body.kid === kid).map(({ exp }) => exp)).filter((ends) => ends.length > 0).map((ends) => Math.max(...ends));
    }));
}

const DAY_S = 86_400;
/** How long before their end a start warns of it, in seconds: two weeks. */
const WARNED_S = 14 * DAY_S;

/** An instant given in seconds since the Unix epoch, for a person and for a program. */
export const said = (instant: number): string => new Date(instant * 1000).toISOString().replace(/^(.+)T(.+)\.000Z$/, '$1 at $2 UTC');

/** What a start of `folder` says at `now` of certificates that hold until `until`, both in seconds since the Unix epoch. */
export function termSaid(folder: string, until: number, now: number): string {
    const renewal = renewalOf(folder);
    if (now >= until) return `the masker's certificates ended on ${said(until)}, and nothing starts on them; all that the folder and its database hold is there: run ${renewal}, then start it again`;
    if (until - now <= WARNED_S) return `WARNING: the masker's certificates end on ${said(until)}, within two weeks, and the product stops then: stop it, with Ctrl-C, run ${renewal}, and start it again`;
    return `the masker's certificates hold until ${said(until)}, and the product stops then: before that day, stop it, with Ctrl-C, and run ${renewal}`;
}

/** How often a product that is on looks whether its warning is due: by the machine's clock, which goes on while a Mac sleeps, as a timer does not. */
const LOOKED_AT_MS = 3_600_000;

/**
 * Says by `say` what a start says of the term (termSaid); then its warning, once a day, from two weeks before `until` to that end, for as
 * long as the process that asks is there: its timer keeps none alive.
 */
export function saidDaily(folder: string, until: number, say: (line: string) => void): void {
    const now = () => Math.floor(Date.now() / 1000);
    /** Says it, and answers when it is next to be said. */
    const told = (at: number): number => {
        say(termSaid(folder, until, at));
        return at < until - WARNED_S ? until - WARNED_S : at + DAY_S;
    };
    let next = told(now());
    setInterval(() => {
        const at = now();
        if (at >= next && at < until) next = told(at);
    }, LOOKED_AT_MS).unref();
}

/**
 * What a line of the masker's asks of whoever runs `folder`, its certificates holding until `until`: where it says that no certificate stands
 * for a key of its, at its start or as it runs; null for any other line.
 */
export function uncertifiedSaid(folder: string, until: number, line: string): string | null {
    if (!/"message":"masker_certificates_failed"|"refusal":"masker_key_uncertified"/.test(line)) return null;
    const { reason = 'unsaid' } = JSON.parse(line) as { readonly reason?: string };
    if (reason === 'anchor_expired') return termSaid(folder, until, until);
    const renewal = renewalOf(folder);
    if (reason === 'anchor_not_yet_valid') return `the masker's certificates begin on a later day than this machine's clock says: set the clock right or, where it is right, run ${renewal}; then start it again`;
    return `the masker's certificates are not those of its keys and its anchor (${reason}): run ${renewal}, then start it again`;
}
