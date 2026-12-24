// What the two commands that take a folder of ./tools/up's share, its start (up.ts) and the renewal of its certificates (renew.ts). THE FOLDER,
// held by one run at a time, whichever of the two. ITS KEYS, TEST material made once, at its first run (testing/material.ts): they alone open
// what its database holds, so a folder that lacks one is refused, and none is made beside that database. THE TERM of the masker's
// certificates, VALIDITY_DAYS from when they were made (services/masker/src/custody/testing/provision.ts): what is said of it before its end,
// near it and past it, each time with the command that certifies the same keys again. No line of these holds a key, or a secret.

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

/** A command of the repository's on a folder, as a shell of any directory takes it. */
export const commandOn = (name: 'up' | 'renew-certificates', folder: string): string => `${inShell(join(REPO, 'tools', name))} ${inShell(folder)}`;

// ---------------------------------------------------------------- held

/** The folders of the models' runtimes the command starts. */
const RUNTIME_NAMES = ['ner', 'judge'] as const;
export type RuntimeName = typeof RUNTIME_NAMES[number];

/** Where the folder's own runtime of a model listens, the runtime's own lock beside it. */
export const socketOf = (folder: string, name: RuntimeName) => join(folder, name, 's');

/** A folder's permissions by which its group or others may put another's file in the place of one of its own. */
const WRITTEN_BY_OTHERS = 0o022;

/** A path as it is once its links are followed, what of it is not there yet left as it is written. */
function followed(path: string): string {
    try {
        return realpathSync(path);
    } catch {
        return dirname(path) === path ? path : join(followed(dirname(path)), basename(path));
    }
}

/** What a process that a run starts, or a run itself, is told by in a list of processes, whatever the checkout's path and the locale. */
const OURS = /tools\/product\/|services\/core\/src\/process\/|services\/masker\//;

/** The processes a folder's mark names that are still there, and ours: a number the system has given another since is not. */
function stillThere(named: string): readonly number[] {
    const pids = new Set(named.split('\n').map(Number));
    const { error, stdout } = spawnSync('ps', ['-A', '-ww', '-o', 'pid=,command='], { encoding: 'utf8', maxBuffer: 64 << 20 });
    if (error !== undefined) throw new UpRefused('no ps to tell whether another run holds the folder: remove its file named running if none does');
    return stdout.split('\n').filter((line) => OURS.test(line)).map((line) => Number.parseInt(line, 10)).filter((pid) => pids.has(pid));
}

/** Whom a mark names, by `read`, as it holds them; '' where it names nobody, a link to nothing among them; null where there is none. */
function namedIn(mark: string, read: (mark: string) => string): string | null {
    try {
        return read(mark);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new UpRefused(`the folder's mark cannot be made or read: remove ${inShell(mark)}`);
        return lstatSync(mark, { throwIfNoEntry: false }) === undefined ? null : '';
    }
}

/** How often a run tries a mark that others make and take away as it does. */
const TRIES = 5;

/**
 * The folder, made for its owner alone, held by one run at a time: its mark, `running`, names `run` -- the command's own process, which a
 * person ends it by --, then this process, a start's keeper or that command itself, then each process it started. What a run cut short left
 * of a mark, or of what a renewal was writing, is taken away. `todo` ends what is said of a folder another run holds: a start says whose it
 * is alone, a line the last release's suites, run on this tree's start before each release (./tools/release-clients), compare whole.
 */
export function held(path: string, run: number, todo: string = ''): { readonly folder: string; readonly started: (pid: number) => void; free(): void } {
    const within = relative(REPO, followed(resolve(path)));
    if (within !== '..' && !within.startsWith(`..${sep}`)) throw new UpRefused('the folder is in the repository, whose gates and commits would take its TEST keys: give one elsewhere');
    let folder: string;
    try {
        mkdirSync(path, { recursive: true, mode: 0o700 });
        folder = realpathSync(path);
        accessSync(folder, constants.W_OK | constants.X_OK);
    } catch (error) {
        throw new UpRefused(`the folder cannot be made, or written in: ${(error as NodeJS.ErrnoException).code}`);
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
            throw new UpRefused(`the folder cannot be made, or written in: ${(error as NodeJS.ErrnoException).code}`);
        }
    };
    /** Refuses the folder where one of those a mark names is there still. */
    const refuseThere = (named: string): void => {
        const there = stillThere(named);
        const [holder, keeper] = named.split('\n').map((line) => Number.parseInt(line, 10));
        if (there.includes(holder as number)) throw new UpRefused(`the folder is another run's, process ${holder}'s${todo}`);
        if (there.includes(keeper as number)) throw new UpRefused(`the folder's run is ending, its keeper process ${keeper}'s: run again once it has`);
        if (there.length > 0) throw new UpRefused(`a run of the folder was killed, and left its processes: kill ${there.join(' ')}`);
    };
    const others = () => new UpRefused('other runs take the folder and leave it, one after the other: run again once they have ended');
    /**
     * Makes `taking` this run's own: a link to nothing whose text names the run, there whole or not at all. One whose run is gone gives its
     * place, by a move, to that of the run that has made `<taking>.taking` its own in the same way, which one run at a time has: so the mark of
     * a run that is there is taken away by no other, whichever is stopped or cut short, and one cut short keeps no other out.
     */
    const take = (taking: string): void => {
        const next = `${taking}.taking`;
        for (let time = 0; time < TRIES; time++) {
            if (made(() => symlinkSync(names, taking))) return;
            const named = namedIn(taking, readlinkSync);
            if (named === null) continue;
            refuseThere(named);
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
            refuseThere(named);
            remove([mark]);
        }
        if (!made(() => writeFileSync(mark, names, { flag: 'wx', mode: 0o600 }))) throw others();
    } finally {
        remove([taking]);
    }
    remove(Object.values(CERTIFIED).map((file) => renewingOf(folder, file)));
    return {
        folder, started: (pid) => appendFileSync(mark, `${pid}\n`),
        free: () => remove([...RUNTIME_NAMES.flatMap((name) => [socketOf(folder, name), `${socketOf(folder, name)}.lock`]), mark]),
    };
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

/** Refuses a folder whose material lacks one of these files. */
export function refuseMissing(folder: string, files: readonly string[] = HANDED): void {
    const missing = files.find((file) => !existsSync(materialIn(folder, file)));
    if (missing !== undefined) throw notWhole(folder, missing, 'is not there');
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

/** How long before their end a start warns of it, in seconds: two weeks. */
const WARNED_S = 14 * 86_400;

/** An instant given in seconds since the Unix epoch, for a person and for a program. */
export const said = (instant: number): string => new Date(instant * 1000).toISOString().replace(/^(.+)T(.+)\.000Z$/, '$1 at $2 UTC');

/** What a start of `folder` says at `now` of certificates that hold until `until`, both in seconds since the Unix epoch. */
export function termSaid(folder: string, until: number, now: number): string {
    const renewal = commandOn('renew-certificates', folder);
    if (now >= until) return `the masker's certificates ended on ${said(until)}, and nothing starts on them; all that the folder and its database hold is there: run ${renewal}, then start it again`;
    if (until - now <= WARNED_S) return `WARNING: the masker's certificates end on ${said(until)}, within two weeks, and the product stops then: stop it, with Ctrl-C, run ${renewal}, and start it again`;
    return `the masker's certificates hold until ${said(until)}, and the product stops then: before that day, stop it, with Ctrl-C, and run ${renewal}`;
}

/**
 * What a line of the masker's asks of whoever runs `folder`, its certificates holding until `until`: where it says that no certificate stands
 * for a key of its, at its start or as it runs; null for any other line.
 */
export function uncertifiedSaid(folder: string, until: number, line: string): string | null {
    if (!/"message":"masker_certificates_failed"|"refusal":"masker_key_uncertified"/.test(line)) return null;
    const { reason = 'unsaid' } = JSON.parse(line) as { readonly reason?: string };
    if (reason === 'anchor_expired') return termSaid(folder, until, until);
    const renewal = commandOn('renew-certificates', folder);
    if (reason === 'anchor_not_yet_valid') return `the masker's certificates begin on a later day than this machine's clock says: set the clock right or, where it is right, run ${renewal}; then start it again`;
    return `the masker's certificates are not those of its keys and its anchor (${reason}): run ${renewal}, then start it again`;
}
