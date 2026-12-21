// What only a process owns, for the core's two: its one argument, its signals, its exit code, its stdout. The composition it runs (api.ts,
// worker.ts) is handed the environment, its file, the process's one logger and the signal that tells it to stop, and says the exit code: 0
// once told to stop, 1 refused or failed. A second signal tells nothing new. AN END PAST ITS BOUND is cut: the bound is under a termination
// grace of 30 s.
// AN ERROR NOTHING CAUGHT, a rejection nothing held among them, and A STDOUT WHOSE READER HAS GONE end the process at once: one closed line
// where it can be written -- the stdout's on the stderr --, and exit 1, as the masker's ends too (packages/line-writer, ownTheEnd).

import { join } from 'node:path';
import { ownTheEnd } from '../../../../packages/line-writer/src/index.ts';
import { createCoreLogger, type CoreLogger } from '../log/coreLogger.ts';
import { errorNameOf, failureFields } from '../log/fields.ts';
import { StartRefused, readEnvironmentFile, type ProcessName, type StopSignal } from './names.ts';
import type { Environment } from './settings.ts';

/** The longest an end takes, from the signal: the drain, the hand-back and the connections' close, as ends.test.ts sums them. */
export const END_MS = 27_000;
/** How long an end waits for a start still under way to come, and be ended. */
const STARTING_END_MS = 2_000;

/** What a composition of the core is handed. */
export type Owned = {
    readonly environment: Environment;
    /** The environment's file, read into it, the repository's .env unless the process's argument named another: none for a suite, which hands a record of its own. */
    readonly environmentFile: { readonly path: string; readonly named: boolean } | null;
    readonly logger: CoreLogger;
    /** Aborted when the process is told to stop, its reason the signal's name. */
    readonly told: AbortSignal;
};

/** A composition up: what its start's line holds of it, and its end, its drain the composition's own unless a suite gives another. */
export type Up = { readonly ports?: { readonly publicPort: number; readonly internalPort: number }; close(options?: { readonly drainMs?: number }): Promise<void> };

/** A failure's fields, as a line holds them: its error's name and the class of its code, never its message; none of one that throws as it is read. */
export const failureLine = (error: unknown): Partial<ReturnType<typeof failureFields>> => {
    try {
        return failureFields(errorNameOf(error), (error as { readonly code?: unknown } | null | undefined)?.code);
    } catch {
        return {};
    }
};

/** Resolves after `ms`, holding no process open. */
export const after = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms).unref(); });

/** The environment's file read into the environment, where the process has one; and the database's client's own variables dropped. */
export function readOwnedEnvironment(owned: Owned): void {
    if (owned.environmentFile === null) return;
    readEnvironmentFile(owned.environmentFile.path, owned.environmentFile.named);
    // The database's client reads variables of its own beside its address, a password's among them: none is a setting.
    for (const variable of Object.keys(process.env).filter((each) => each.startsWith('PG'))) delete process.env[variable];
}

/**
 * A composition's life, to its exit code: the environment's file read, then `start`, a setting refused by its name and any other failure by
 * its error's; up until told to stop; its end. Told while it starts, a start that comes within a bound is ended, one that fails is the
 * start's failure as before the signal, and one that does not come -- a database that does not answer -- holds no end.
 */
export async function live(name: ProcessName, owned: Owned, start: () => Promise<Up>): Promise<number> {
    const { logger, told } = owned;
    const since = performance.now();
    const whenTold = new Promise<null>((resolve) => { told.addEventListener('abort', () => resolve(null), { once: true }); });
    let up: Up | null = null;
    try {
        readOwnedEnvironment(owned);
        const starting = start();
        up = await Promise.race([starting, whenTold]);
        if (up === null) {
            up = await Promise.race([starting, after(STARTING_END_MS).then(() => null)]);
            await up?.close();
        } else {
            logger.process('INFO', 'core_started', { process: name, ...up.ports });
            await whenTold;
            await up.close();
        }
    } catch (error) {
        if (error instanceof StartRefused) logger.process('CRITICAL', 'core_start_refused', { process: name, setting: error.setting, reason: error.reason });
        else logger.process('CRITICAL', 'core_failed', { process: name, why: up === null ? 'start' : 'end', ...failureLine(error) });
        return 1;
    }
    logger.process('NOTICE', 'core_stopped', { process: name, signal: told.reason as StopSignal, durationMs: performance.now() - since });
    return 0;
}

/** Runs a composition as this process, to its exit; its end within END_MS unless a suite gives another bound. */
export function ownProcess(name: ProcessName, run: (owned: Owned) => Promise<number>, endMs = END_MS): void {
    const named = process.argv[2];
    const environmentFile = { path: named ?? join(import.meta.dirname, '..', '..', '..', '..', '.env'), named: named !== undefined };
    const end = ownTheEnd((why, error, sink) => {
        createCoreLogger({ sink }).process('CRITICAL', 'core_failed', { process: name, why, ...(error === undefined ? {} : failureLine(error)) });
    }, endMs);
    run({ environment: process.env, environmentFile, logger: createCoreLogger(), told: end.told }).then(end.exit, (error: unknown) => end.fail('uncaught', error));
}
