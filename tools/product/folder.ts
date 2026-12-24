// A folder of ./tools/up's, as its start takes it (up.ts). THE FOLDER, held by one run at a time. ITS KEYS, TEST material made once, at its first run (testing/material.ts): they alone open
// what its database holds, so a folder that lacks one is refused, and none is made beside that database.

import { spawnSync } from 'node:child_process';
import { accessSync, appendFileSync, constants, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { compileAnchor, parseCertificate, type AnchorSpec } from '../../packages/anchor/src/index.ts';
import { parseSecrets, type SecretsDocument } from '../../services/masker/src/custody/secretStore.ts';
import type { DevCertified } from '../../services/masker/src/custody/testing/provision.ts';

const REPO = join(import.meta.dirname, '..', '..');

/** What ends a command of a folder's with a line of its own, and no stack. */
export class UpRefused extends Error {}

/** An argument as a shell takes it whole. */
export const inShell = (text: string): string => (/^[\w@%+=:,./-]+$/.test(text) ? text : `'${text.replaceAll('\'', '\'\\\'\'')}'`);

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
function stillThere(marked: string): readonly number[] {
    const pids = new Set(marked.split('\n').map(Number));
    const { error, stdout } = spawnSync('ps', ['-A', '-ww', '-o', 'pid=,command='], { encoding: 'utf8', maxBuffer: 64 << 20 });
    if (error !== undefined) throw new UpRefused('no ps to tell whether another run holds the folder: remove its file named running if none does');
    return stdout.split('\n').filter((line) => OURS.test(line)).map((line) => Number.parseInt(line, 10)).filter((pid) => pids.has(pid));
}

/**
 * The folder, made for its owner alone, held by one run at a time: its mark names `run` -- the command's own process, which a person ends it
 * by --, then this process, a start's keeper or that command itself, then each process it started.
 */
export function held(path: string, run: number): { readonly folder: string; readonly started: (pid: number) => void; free(): void } {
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
    const takenAway = (paths: readonly string[]) => { for (const path of paths) rmSync(path, { force: true }); };
    // A mark of a run that is gone is taken away, and the folder asked for again; one that comes back each time is none this makes.
    for (let attempt = 0; attempt < 3; attempt++) {
        try {
            writeFileSync(mark, `${run}\n${process.pid}\n`, { flag: 'wx', mode: 0o600 });
            return {
                folder, started: (pid) => appendFileSync(mark, `${pid}\n`),
                free: () => takenAway([...RUNTIME_NAMES.flatMap((name) => [socketOf(folder, name), `${socketOf(folder, name)}.lock`]), mark]),
            };
        } catch {
            // there already, or not to be made: read below
        }
        let marked = '';
        try {
            marked = readFileSync(mark, 'utf8');
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') break;
        }
        const there = stillThere(marked);
        const [holder, keeper] = marked.split('\n').map((line) => Number.parseInt(line, 10));
        if (there.includes(holder as number)) throw new UpRefused(`the folder is another run's, process ${holder}'s`);
        if (there.includes(keeper as number)) throw new UpRefused(`the folder's run is ending, its keeper process ${keeper}'s: run again once it has`);
        if (there.length > 0) throw new UpRefused(`a run of the folder was killed, and left its processes: kill ${there.join(' ')}`);
        rmSync(mark, { force: true });
    }
    throw new UpRefused(`the folder's mark cannot be made or read: remove ${inShell(mark)}`);
}

// ---------------------------------------------------------------- its keys

/** Where a folder's material is. */
export const materialIn = (folder: string, ...path: readonly string[]) => join(folder, 'material', ...path);

/** Whether a folder's keys are to be made: it has none yet, and names no database whose rows others would open. */
export const isFirstRun = (folder: string): boolean => !['material', 'database', 'database-url'].some((name) => existsSync(join(folder, name)));

/** The masker's secrets, its anchor, which clients read too, and the certificates the core serves them. */
export const CERTIFIED = Object.freeze({ secrets: 'masker/test-secrets.json', anchor: 'masker/test-anchor.json', served: 'core/masker-certificates.json' });

/** The files of its material every start hands its processes. */
const HANDED = Object.freeze([
    ...Object.values(CERTIFIED), 'core/ticket-key', 'core/owner-key',
    'channel/ca.pem', 'channel/core.pem', 'channel/core.key', 'channel/masker.pem', 'channel/masker.key', 'localhost/edge.pem', 'localhost/edge.key',
]);

/** Those a start hands over besides where a double stands for the identity provider, and for the models. */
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
    + `database holds, so none are made anew: put ${materialIn(folder)} back from a copy of the folder, whatever its day, since they never change; a new installation takes another folder`);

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
