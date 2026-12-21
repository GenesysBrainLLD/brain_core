// What a service's process owns of its end, one copy for the core's two processes (services/core/src/process/own.ts) and the masker's
// (services/masker/src/server/main.ts): SIGTERM and SIGINT tell it to stop, a second telling nothing new, but one a listener of the
// process held before -- a preload's, as ./tools/up's takes the masker's SIGINT, so that a Ctrl-C to its whole group ends the core
// before the masker it asks -- is left to that listener; an error nothing caught, a rejection nothing held among them, and a stdout
// whose reader has gone end it at once, one closed line where it can be written -- the stdout's on the stderr -- and exit 1; and its
// exit waits for its last lines to be out, within a bound. The line is the service's own, of its own table of events; no line, no
// exit and no stream says an error's message or its stack.

import type { LineSink } from './writer.ts';

/** The signals a process is told to stop with. */
export const STOP_SIGNALS = Object.freeze(['SIGTERM', 'SIGINT'] as const);
export type StopSignal = typeof STOP_SIGNALS[number];

/** Why a process ends failed, of what it owns: an error nothing caught, its stdout gone, an end past its bound. */
export const OWNED_FAILURES = Object.freeze(['uncaught', 'stdout', 'end'] as const);
export type OwnedFailure = typeof OWNED_FAILURES[number];

/** How long the last lines may take to leave the process: a reader that takes none keeps no process. */
const FLUSH_MS = 1_000;

export type OwnedEnd = {
    /** Aborted when the process is told to stop, its reason the signal's name. */
    readonly told: AbortSignal;
    /** Exits with `code` once the lines written are out, or past their bound. */
    exit(code: number): void;
    /** The closed line of `why`, then exit 1; nothing once an exit has begun. */
    fail(why: OwnedFailure, error?: unknown): void;
};

/**
 * Takes this process's end. `said` writes the service's closed line of a failure on the sink it is handed, the stderr for a stdout gone;
 * an end past `endMs` after a signal, where a bound is given, is the failure `end`.
 */
export function ownTheEnd(said: (why: OwnedFailure, error: unknown, sink: LineSink) => void, endMs?: number): OwnedEnd {
    const told = new AbortController();
    let exiting = false;
    const gone = (error: unknown) => {
        said('stdout', error, process.stderr);
        process.exit(1);
    };
    const exit = (code: number) => {
        exiting = true;
        setTimeout(() => process.exit(code), FLUSH_MS);
        process.stdout.write('', (error) => (error ? gone(error) : process.exit(code)));
    };
    const fail = (why: OwnedFailure, error?: unknown) => {
        if (exiting) return;
        said(why, error, process.stdout);
        exit(1);
    };
    // A rejection nothing holds is an uncaught error too, as Node hands it here, and so is a stdout's, during an end and before it.
    process.on('uncaughtException', (error) => fail('uncaught', error));
    process.stderr.on('error', () => {});
    for (const signal of STOP_SIGNALS.filter((held) => process.listenerCount(held) === 0)) {
        process.on(signal, () => {
            told.abort(signal);
            if (endMs !== undefined) setTimeout(() => fail('end'), endMs).unref();
        });
    }
    return { told: told.signal, exit, fail };
}
