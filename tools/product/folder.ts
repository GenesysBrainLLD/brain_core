// A folder of ./tools/up's, held by one run at a time (up.ts).

import { spawnSync } from 'node:child_process';
import { accessSync, appendFileSync, constants, mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';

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
