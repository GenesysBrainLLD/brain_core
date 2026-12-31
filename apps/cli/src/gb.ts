// The CLI's process: `gb` (apps/cli/bin/gb runs this module). It runs the CLI once with the process's arguments, environment and
// streams, and exits with its status. SIGINT, SIGTERM and SIGHUP abort what runs -- a wait, a request, a sign-in, a server's or a shell's
// read of its next line -- so that `gb --admin` closes its session before the process ends; the status is then the shell's for the signal,
// 128 and its number. A second one of its kind ends the process at once, as the platform does, and the local MCP server at once whatever its kind.

import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { text } from 'node:stream/consumers';
import { setTimeout as sleep } from 'node:timers/promises';
import { isatty } from 'node:tty';
import { main } from './main.ts';
import { interruption } from './nextLine.ts';

// A terminal is opened by the first read of each stream that is one; and on macOS an open of a terminal whose other end has just closed waits
// for ever. So each is read before a signal is caught, for the hangup that comes with it to end the process, as it ends any.
const OUTPUTS = [process.stdout, process.stderr];
if (isatty(0)) void process.stdin;

const controller = new AbortController();
/** The status of a run whose reader went away: the shell's for SIGPIPE, 128 and 13, which a process ended by it would have. */
const EXIT_PIPE = 141;
/** How long what was written is waited for once a signal came, where nobody may be there to take it: a terminal's, which may have closed, and a server's. */
const LAST_READ_MS = 1_000;
const SIGNALS = { SIGHUP: 1, SIGINT: 2, SIGTERM: 15 } as const;
let caught: number | null = null;
/** Whether what runs is the local MCP server (Io, serves). */
let server = false;
for (const [name, number] of Object.entries(SIGNALS)) {
    process.once(name as keyof typeof SIGNALS, () => {
        if (server && caught !== null) process.exit(128 + number);
        caught = number;
        controller.abort();
    });
}

// A stream whose reader went away (EPIPE) ends what runs as a signal does, so that `gb --admin` still closes its session; a write to it
// after that is dropped, never an error that would end the process before the logout.
let piped = false;
for (const stream of OUTPUTS) {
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
    serves: () => { server = true; },
});
const exitOf = (): number => (caught !== null ? 128 + caught : piped ? EXIT_PIPE : status);
process.exitCode = exitOf();
// What is pending now is nobody's: a read of the stdin a signal interrupted, a connection still being made for a request given up, which the
// platform's fetch holds for ten seconds; never a tool of the keychain's, whose end each run of it waits for (store.ts, runTool). So the
// process ends as soon as what it wrote is out. A pipe's reader is waited for however slow it is, a signal come or not: what it was promised is
// whole. A terminal's is not, nor a server's host: a signal come before that or meanwhile, the process ends a moment after it.
const moment = interruption(controller.signal).then(() => sleep(LAST_READ_MS, false));
const taken = await Promise.all(OUTPUTS.map((stream) => {
    const out = new Promise<boolean>((resolve) => { stream.write('', () => resolve(true)); });
    return server || stream.isTTY === true ? Promise.race([out, moment]) : out;
}));
if (taken.includes(false)) process.exitCode = exitOf();
process.exit();
