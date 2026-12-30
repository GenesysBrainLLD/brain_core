// The CLI's process: `gb` (apps/cli/bin/gb runs this module). It runs the CLI once with the process's arguments, environment and
// streams, and exits with its status. SIGINT, SIGTERM and SIGHUP abort what runs -- a wait, a request, a sign-in -- so that `gb
// --admin` closes its session before the process ends; the status is then the shell's for the signal, 128 and its number.

import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { text } from 'node:stream/consumers';
import { main } from './main.ts';

const controller = new AbortController();
/** The status of a run whose reader went away: the shell's for SIGPIPE, 128 and 13, which a process ended by it would have. */
const EXIT_PIPE = 141;
const SIGNALS = { SIGHUP: 1, SIGINT: 2, SIGTERM: 15 } as const;
let caught: number | null = null;
for (const [name, number] of Object.entries(SIGNALS)) {
    process.once(name as keyof typeof SIGNALS, () => {
        caught = number;
        controller.abort();
    });
}

// A stream whose reader went away (EPIPE) ends what runs as a signal does, so that `gb --admin` still closes its session; a write to it
// after that is dropped, never an error that would end the process before the logout.
let piped = false;
for (const stream of [process.stdout, process.stderr]) {
    stream.on('error', (error: NodeJS.ErrnoException) => {
        if (error.code !== 'EPIPE') throw error;
        piped = true;
        controller.abort();
    });
}

const status = await main({
    argv: process.argv.slice(2), env: process.env, cwd: process.cwd(), platform: process.platform, signal: controller.signal,
    streams: {
        out: (chunk) => { if (!process.stdout.destroyed) process.stdout.write(chunk); },
        err: (chunk) => { if (!process.stderr.destroyed) process.stderr.write(chunk); },
    },
    stdin: () => text(process.stdin),
    read: (path) => readFileSync(path),
    lines: () => createInterface({ input: process.stdin, crlfDelay: Infinity }),
    input: () => process.stdin,
    terminal: {
        out: process.stdout.isTTY === true, outColumns: process.stdout.isTTY === true ? process.stdout.columns : null,
        errColumns: process.stderr.isTTY === true ? process.stderr.columns : null,
    },
});
process.exitCode = caught !== null ? 128 + caught : piped ? EXIT_PIPE : status;
// What is pending now is nobody's: a read of the stdin a signal interrupted, a connection still being made for a request given up, which the
// platform's fetch holds for ten seconds; never a tool of the keychain's, whose end each run of it waits for (store.ts, runTool). So the process
// ends as soon as what it wrote is out.
await Promise.all([process.stdout, process.stderr].map((stream) => new Promise<void>((resolve) => { stream.write('', () => resolve()); })));
process.exit();
