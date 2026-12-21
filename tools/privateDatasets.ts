// The datasets kept privately -- the detection set's held-out part, and the files that hold texts taken from outside --: the private
// repository holds them, its public snapshot leaves them out, and privateDatasets.txt lists their paths, one a line, from the
// repository's root. A tree holds all of them or none: all, and every lesson and benchmark runs on them; none, as the public snapshot,
// and a lesson that needs one is skipped, saying so (services/masker/src/testing/detection/closedRead.ts); some and not others is
// refused, naming them, so that no case is lost unseen. A path whose reading is denied is there; only its absence is absence. A tree with
// no list, as a lesson's own, declares none. The snapshot, one commit with no parent, holds none of the private repository's history
// either: a lesson that reads a commit of it is skipped there.

import { spawnSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The list, from the repository's root. */
export const PRIVATE_LIST = 'tools/privateDatasets.txt';

/** The root of the repository this module is in. */
export const REPOSITORY = join(import.meta.dirname, '..');

/** The private datasets' paths the tree at `repo` lists, or none where it holds no list. */
export function privatePaths(repo: string = REPOSITORY): string[] {
    let text: string;
    try {
        text = readFileSync(join(repo, PRIVATE_LIST), 'utf8');
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
        throw error;
    }
    return text.split('\n').filter((line) => line !== '');
}

/** Whether `path` is there: a path whose stat is denied is, and only ENOENT or ENOTDIR says it is not. */
function there(path: string): boolean {
    try {
        lstatSync(path);
        return true;
    } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        return code !== 'ENOENT' && code !== 'ENOTDIR';
    }
}

/**
 * The private datasets the tree at `repo` leaves out: none where it holds every one, as the private repository does; every one where it
 * holds none, as the public snapshot does. A tree that holds some and not others throws, naming those it lacks.
 */
export function leftOut(repo: string = REPOSITORY): string[] {
    const paths = privatePaths(repo);
    const absent = paths.filter((path) => !there(join(repo, path)));
    if (absent.length === 0 || absent.length === paths.length) return absent;
    throw new Error(`the tree at ${repo} holds ${paths.length - absent.length} of the ${paths.length} private datasets ${PRIVATE_LIST} lists, and not `
        + `${absent.join(', ')}: a tree holds all of them, as the private repository does, or none, as its public snapshot does`);
}

/**
 * Whether a lesson that reads `commits` is skipped, saying so on `t`: where the tree at `repo` leaves the private datasets out, as the public
 * snapshot does, and one of them is not a commit it holds. Where the tree holds them, a commit missing is the lesson's failure.
 */
export function historyLeftOut(t: { skip(message?: string): void }, commits: readonly string[], repo: string = REPOSITORY): boolean {
    if (leftOut(repo).length === 0) return false;
    const missing = commits.find((commit) => spawnSync('git', ['-C', repo, 'cat-file', '-e', `${commit}^{commit}`], { stdio: 'ignore' }).status !== 0);
    if (missing === undefined) return false;
    t.skip(`commit ${missing.slice(0, 8)} is of the private repository's history, which the public snapshot does not hold: this lesson runs where it is`);
    return true;
}
