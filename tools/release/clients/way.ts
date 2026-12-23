// One way's lessons run (check.ts): `way.ts <order>`, a process of its own, whose environment and whose two outputs are that way's alone. The
// order names the tree made of the two releases, whether its packages are to be installed first, its suites, and how many of them at once;
// tools/tests/run.ts runs them as it runs the tests, under its bounds and in a group of processes it ends, watched by witness.ts, which
// says this process too, and told by reporter.ts, and its account goes to the file the order names. It ends with its stdin, whoever started
// it gone or done with it, and with it all it started; a signal alone does not end it: one that came as run.ts starts the lessons would
// leave them running.

import { written } from './witness.ts';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FILE_BOUND_S, runFiles } from '../../tests/run.ts';
import { invokedAsScript } from '../../script.ts';

export type Order = {
    readonly tree: string;
    /** Whether the packages its lock names are installed in it first; they are there else. */
    readonly install: boolean;
    readonly suites: readonly string[];
    readonly atOnce: number;
    readonly report: string;
};

/** The packages a tree's lock names, installed in it, none of their own programs run; npm's exit, 1 where a signal ended it. */
function installed(tree: string): Promise<number> {
    const npm = spawn('npm', ['ci', '--prefix', tree, '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: tree, stdio: ['ignore', 'inherit', 'inherit'] });
    // No witness is in it, and it is in no group of the lessons': said here, or nobody could end it once this process has been killed.
    if (npm.pid !== undefined) written({ pid: npm.pid, program: 'npm' });
    // Told to end, it would first put back what its tree held, and wait for what it has asked the network: nobody wants that tree any more.
    process.once('SIGTERM', () => npm.kill('SIGKILL'));
    return new Promise((resolve) => { npm.once('error', () => resolve(1)).once('exit', (code) => resolve(code ?? 1)); });
}

if (invokedAsScript(import.meta.filename)) {
    const { tree, install, suites, atOnce, report } = JSON.parse(readFileSync(String(process.argv[2]), 'utf8')) as Order;
    let ended = false;
    for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) process.on(signal, () => {});
    // Told as the signal run.ts ends on, and on which installed() ends npm.
    process.stdin.on('end', () => {
        ended = true;
        process.emit('SIGTERM');
    }).resume();
    process.exitCode = install ? await installed(tree) : 0;
    if (ended) process.exitCode = 1;
    if (process.exitCode === 0) {
        const account = await runFiles({
            cwd: tree, files: suites, shard: 'release', concurrency: atOnce, boundS: FILE_BOUND_S,
            reporter: join(import.meta.dirname, 'reporter.ts'), preloads: [join(import.meta.dirname, 'witness.ts')],
        });
        writeFileSync(report, JSON.stringify(account));
        process.exitCode = account.exit;
    }
    process.stdin.destroy();
}
