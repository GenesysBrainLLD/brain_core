// Who makes a run's account: one copy, for the runner that writes it (tools/tests/run.ts) and the summary that takes
// none but its own run's (tools/tests/summary.ts). Node's modules alone: the summary's job installs no dependency.

import { spawnSync } from 'node:child_process';

/** The commit a run tested, and the workflow run and attempt it is part of, outside GitHub none. */
export type Made = { readonly commit: string | null; readonly run: string | null; readonly attempt: string | null };

/**
 * Who makes a run's account in `repo`: the commit its checkout holds, and the workflow run and attempt GitHub names in
 * every job of one (GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT). The shards' jobs and the summary's are of one run and attempt,
 * and check out one commit.
 */
export function madeBy(repo: string, env: NodeJS.ProcessEnv): Made {
    const head = spawnSync('git', ['-C', repo, 'rev-parse', '--verify', '--quiet', 'HEAD'], { encoding: 'utf8' });
    return {
        commit: head.status === 0 ? head.stdout.trim() : null, run: env.GITHUB_RUN_ID || null, attempt: env.GITHUB_RUN_ATTEMPT || null,
    };
}
