// A Node child a suite runs and waits for, under a bound of its own. One that did not end by itself -- its bound reached, a signal
// from elsewhere, a spawn that failed -- has no exit code, and an assertion on the code reads null and says nothing more: so its
// suite fails here instead, naming the signal, the error and the time. A child takes the heap its file's process was given
// (tools/tests/run.ts, HEAP_ARGUMENT): the indexer's check of the whole tree holds as much as its suite, where Node alone gives a
// process 2 GB on a machine under 15 GB, as the remote runner is.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

/**
 * A child's bound. While a child runs, its test's process waits on it and none of that process's timers fires, the test's own bound
 * among them (tools/tests/run.ts, TEST_TIMEOUT_MS): a child past this is ended here and named, within the bound of its file.
 */
export const CHILD_MS = 120_000;

/** The heap its file's process was given, none where it was given none: a child is given it too. */
const HEAP: readonly string[] = process.execArgv.filter((a) => a.startsWith('--max-old-space-size='));

/** What a child that ended by itself left: its exit code and what it printed. */
export type Ran = { readonly status: number; readonly stdout: string; readonly stderr: string };

/** Node on `args`, from `cwd` with `env`, waited for until it ends or `boundMs` has passed. */
export function ranToItsEnd(args: readonly string[], options: { readonly cwd?: string; readonly env: NodeJS.ProcessEnv; readonly boundMs?: number }): Ran {
    const { cwd, env, boundMs = CHILD_MS } = options;
    const started = performance.now();
    const ran = spawnSync(process.execPath, [...HEAP, ...args], { cwd, env, encoding: 'utf8', timeout: boundMs });
    const ms = Math.round(performance.now() - started);
    if (ran.status === null) {
        const error = ran.error === undefined ? 'none' : `${(ran.error as NodeJS.ErrnoException).code} (${ran.error.message})`;
        assert.fail(`node ${args.join(' ')}: no exit code after ${ms} ms of ${boundMs}, signal ${ran.signal}, error ${error}\n${ran.stderr ?? ''}`);
    }
    return { status: ran.status, stdout: ran.stdout, stderr: ran.stderr };
}
