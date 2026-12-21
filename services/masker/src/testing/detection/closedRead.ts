// The held-out part of the detection set is closed where its reading is denied -- its mode, a sandbox's rule --, and out of a tree that
// leaves the private datasets out, as the public snapshot does (tools/privateDatasets.ts): every suite that reads it reads it through here,
// its lesson skipped, saying so, where the reading is denied or the file is so left out, and no suite fails for it. Any other failure of
// the reading is the lesson's, a private dataset missing from a tree that holds others among them. tools/census/closedReaders.test.ts holds
// every reading of the part to this.

import type { TestContext } from 'node:test';
import { relative, sep } from 'node:path';
import { leftOut, REPOSITORY } from '../../../../../tools/privateDatasets.ts';

/**
 * What `read` returns, or null where it was denied the file or the file is a private dataset the tree at `repo` leaves out, `t` skipped
 * with why: its lessons run where the file can be read. A private dataset missing from a tree that holds others throws (leftOut).
 */
export function closedRead<T>(t: TestContext, read: () => T, repo: string = REPOSITORY): T | null {
    try {
        return read();
    } catch (error) {
        const { code, path } = error as NodeJS.ErrnoException;
        if (code === 'EACCES' || code === 'EPERM') {
            t.skip(`the held-out part's reading is denied here (${code}): its lessons run where it can be read`);
            return null;
        }
        const file = path === undefined ? null : relative(repo, path).split(sep).join('/');
        if (code !== 'ENOENT' || file === null || !leftOut(repo).includes(file)) throw error;
        t.skip(`${file} is a private dataset this repository does not hold (tools/privateDatasets.txt): its lessons run where the private datasets are`);
        return null;
    }
}
