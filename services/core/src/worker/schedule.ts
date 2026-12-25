// The one schedule of the worker's runners of queued work -- the deletions' (deletionRunner.ts), the upkeep's (upkeepRunner.ts), a person's
// erasure's (erasureRunner.ts) and the account port's (accountRunner.ts) --, each with its own work: woken by its channel at a commit that
// asks it, where it has one, at its start and by its one timer at the next instant due, it runs a pass. A pass asked while one runs is run
// once it ends, so that no notification is lost; the timer is armed inside the loop, after each pass, so that none told while it is armed
// is lost either; an instant due already that the pass did not take is looked at again after a pause, never at once; a pass that fails is
// taken again after its pause, doubling in a row.

import type { DatabaseHandle, Listening } from '../../../../packages/db/src/index.ts';
import { WORKER_SYSTEM_TIMER, type WorkerTimer } from './ingestWorker.ts';

/** A pause: its first, doubling at each time in a row up to its last, epoch milliseconds. */
export type Pause = { readonly first: number; readonly most: number };

/** The pause after `times` in a row, from 1: the first, doubled at each, up to the last. */
export const pauseAfter = (pause: Pause, times: number): number => Math.min(pause.first * 2 ** Math.max(0, times - 1), pause.most);

export type ScheduleOptions = {
    /** The worker's own client, for the listening. */
    readonly database: DatabaseHandle;
    /** The channel a commit that asks the work notifies; none where no commit asks it, and the timer alone wakes it. */
    readonly channel?: string;
    /** Epoch milliseconds. */
    readonly now: () => number;
    /** WORKER_SYSTEM_TIMER unless a test drives its own. */
    readonly timer?: WorkerTimer;
    /** The pause after a pass that failed; its first is how long the timer waits for an instant due already that the pass did not take. */
    readonly pause: Pause;
    /** A pass's work, which stops once `closed` says so: how much it did. */
    readonly passOnce: (closed: () => boolean) => Promise<number>;
    /** The next instant the work is due, epoch milliseconds; none where nothing is. */
    readonly nextDue: () => Promise<number | null>;
    /** What a close ends besides the listening and the timer, before the pass in flight is awaited. */
    readonly onClose?: () => void;
    /** Told of each pass that failed, once whatever asked it: its error, the failed passes in a row, and the pause before the next. */
    readonly failed?: (error: unknown, failedPasses: number, pauseMs: number) => void;
};

export type Schedule = {
    /** Listens on the channel; its first notification, the listening's own, runs a pass. With no channel, it runs one at once. */
    start(): Promise<void>;
    /** A pass, its timer armed after it; one asked while another runs is that one's, run again once it ends. */
    pass(): Promise<number>;
    /** Stops the listening and the timer, and ends the pass in flight. */
    close(): Promise<void>;
};

export function createSchedule(options: ScheduleOptions): Schedule {
    const { database, channel, now, timer = WORKER_SYSTEM_TIMER, pause, passOnce, nextDue } = options;
    let listening: Listening | null = null;
    let disarm: () => void = () => {};
    let running: Promise<number> | null = null;
    let again = false;
    let closed = false;
    let failures = 0;
    const isClosed = () => closed;

    function wakeIn(ms: number | null): void {
        disarm();
        disarm = ms === null || closed ? () => {} : timer(ms, wake);
    }

    async function arm(): Promise<void> {
        const due = await nextDue();
        const left = due === null ? null : due - now();
        wakeIn(left === null ? null : left > 0 ? left : pause.first);
    }

    async function pass(): Promise<number> {
        if (running !== null) {
            again = true;
            return running;
        }
        running = (async () => {
            let done = 0;
            try {
                do {
                    again = false;
                    done += await passOnce(isClosed);
                    if (!closed) await arm();
                } while (again && !closed);
                failures = 0;
            } catch (error) {
                // Counted here, once a pass, however many askings wait on it.
                failures += 1;
                options.failed?.(error, failures, pauseAfter(pause, failures));
                throw error;
            } finally {
                running = null;
            }
            return done;
        })();
        return running;
    }

    function wake(): void {
        pass().catch(() => {
            // The work stays where it is: the pass is taken again after its pause, or at the next notification.
            wakeIn(pauseAfter(pause, failures));
        });
    }

    return Object.freeze({
        async start(): Promise<void> {
            if (channel === undefined) wake();
            else listening = await database.listen(channel, { onNotify: wake, onListen: wake });
        },
        pass,
        async close(): Promise<void> {
            closed = true;
            wakeIn(null);
            options.onClose?.();
            await listening?.stop();
            await running?.catch(() => 0);
        },
    });
}
