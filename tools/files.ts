// The file list the text gates scan: tracked AND untracked-but-not-ignored. Not a bare `git ls-files`, which lists the index alone: a
// file just written would be exempt from every gate until it is staged -- the window it is most likely to be wrong in --, each gate
// printing a clean verdict and a file count over a set it had not looked at. `--exclude-standard` stays: without it the list reaches
// node_modules and build output, and a gate red on a build artifact is a gate somebody switches off. tools/files.test.ts pins both
// halves, driving each gate's own enumerator, so that a gate that stops delegating fails it too.

import { execFileSync } from 'node:child_process';

/**
 * Every path git knows about and does not ignore, sorted, each one once: `--cached` lists a path once per index stage, so during an
 * unresolved merge a conflicted file comes back two or three times, and every finding inside it would be reported that many times.
 * `-z`, for git quotes a path that holds a byte above 0x7f, and a quoted name ends in a quote, not in its extension.
 */
export function repoFiles(repo: string): string[] {
    const out = execFileSync(
        'git',
        ['-C', repo, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'],
        { encoding: 'utf8', maxBuffer: 64 << 20 },
    );
    return [...new Set(out.split('\0').filter(Boolean))].sort();
}
