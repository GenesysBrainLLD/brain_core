// The sandbox the suites of `codemap check` and `codemap verify` on a stale index build their conditions in: a copy of what the indexer
// reads of the tree (treeCopy.ts), indexed once a suite rather than once a test, each test
// taking a copy of it with its index, which holds no absolute path; and the CLI run on it. Each `check` and `verify` without --as-is
// compares the index with a generation of its own, the CLI's to make.

import type { TestContext } from 'node:test';
import { accessSync, chmodSync, constants, cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { generate } from '../generate.ts';
import { ranToItsEnd } from './child.ts';
import { copyWhatTheIndexerReads } from './treeCopy.ts';

const REPO = join(import.meta.dirname, '../../..');
const CLI = join(REPO, 'tools/indexer/cli.ts');
export const ROGUE = 'services/core/src/rogueAuthorization.ts';
export const ID = 'kernel-authorization-single-copy';

/**
 * The copy each sandbox of this process is copied from, indexed; removed when the process exits, but not when a signal ends
 * it -- an interrupted run leaves it in the system's temporary directory, as it leaves the copy its test was using.
 */
let indexed: string | undefined;

/** What the indexer reads of the tree, copied (treeCopy.ts), with the index generate() writes of it. */
export function sandboxCopy(): string {
    if (indexed === undefined) {
        const copy = mkdtempSync(join(tmpdir(), 'codemap-check-indexed-'));
        process.once('exit', () => rmSync(copy, { recursive: true, force: true }));
        copyWhatTheIndexerReads(REPO, copy);
        generate(copy, join(copy, 'index'));
        indexed = copy;
    }
    const dir = mkdtempSync(join(tmpdir(), 'codemap-check-'));
    cpSync(indexed, dir, { recursive: true });
    return dir;
}

/** What the indexer reads of the tree, copied, with no index: for a suite that generates its own before the CLI reads one. */
export function inputCopy(): string {
    const dir = mkdtempSync(join(tmpdir(), 'codemap-check-'));
    copyWhatTheIndexerReads(REPO, dir);
    return dir;
}

/** The CLI on a sandbox, with `env` laid over the environment this suite runs in. */
export function codemapWith(env: Record<string, string>, dir: string, ...args: string[]) {
    return ranToItsEnd([CLI, ...args], { env: { ...process.env, CODEMAP_REPO: dir, CODEMAP_INDEX: join(dir, 'index'), ...env } });
}

export function codemap(dir: string, ...args: string[]) {
    return codemapWith({}, dir, ...args);
}

/**
 * Puts `file` at mode 000 and answers whether it is now unreadable. A user who can still
 * read it cannot build the condition, so the test reports itself skipped with that reason
 * instead of passing or failing for another cause.
 */
export function unreadable(t: TestContext, file: string): boolean {
    chmodSync(file, 0o000);
    try {
        accessSync(file, constants.R_OK);
    } catch {
        return true;
    }
    t.skip('this user reads a file at mode 000, so the condition cannot be built here');
    return false;
}
