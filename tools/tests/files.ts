// The test files a run takes: every *.test.ts under the scanned roots, found on disk.
//
// One copy of the rule, read by the runner (tools/tests/run.ts), by the partition into shards (tools/tests/shards.ts) and by the
// summary that proves the shards ran every file once (tools/tests/summary.ts). The index's roots (tools/indexer/config.ts, SCAN_ROOTS)
// are walked on disk rather than asked of git, so a file just written runs before anybody adds it; no directory is skipped by name; a
// link to a directory below a root is not followed, a link to a file named like a suite is taken, a root that is a link is walked.
// Anything named like a suite that is not a file or a link to one is refused by name, and the run with it -- a directory, which
// node --test would run by its index where a walk into it runs nothing of it, in silence; a link to nothing, or to itself, which
// node --test cannot run; a FIFO, which a reader would wait on; a socket --; and a directory it cannot read refuses the run with the
// system's message.

import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { SCAN_ROOTS } from '../indexer/config.ts';

/** A test file, by its name. */
export const SUITE = /\.test\.ts$/;

/** What an entry is, through a link: a file, or what it is instead, said. */
function what(abs: string): string {
    try {
        const stat = statSync(abs);
        return stat.isFile() ? 'a file' : stat.isDirectory() ? 'a directory' : 'neither a file nor a directory';
    } catch (error) {
        return `a link to nothing it reaches (${(error as NodeJS.ErrnoException).code})`;
    }
}

/**
 * Every test file under the scanned roots, repo-relative with '/', sorted by code unit. A root that is not there
 * holds none, as find prints its complaint and goes on. Throws, naming each on a line of its own, when anything named
 * like a test file is not a file or a link to one.
 */
export function testFiles(repo: string): string[] {
    const found: string[] = [];
    const refused: string[] = [];
    const walk = (rel: string): void => {
        for (const entry of readdirSync(join(repo, rel), { withFileTypes: true })) {
            const path = `${rel}/${entry.name}`;
            if (!SUITE.test(entry.name)) {
                if (entry.isDirectory()) walk(path);
                continue;
            }
            const is = entry.isFile() ? 'a file' : what(join(repo, path));
            if (is === 'a file') found.push(path);
            else refused.push(`${path} is named like a test file and is ${is}: refused, and the run with it, never walked into, read or run (tools/tests/files.ts)`);
        }
    };
    for (const root of SCAN_ROOTS) if (existsSync(join(repo, root))) walk(root);
    if (refused.length > 0) throw new Error(refused.sort().join('\n'));
    return found.sort();
}
