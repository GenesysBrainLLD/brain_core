// The runner of the upkeep a deletion or a person's erasure asks (repositories/upkeep.ts), in the worker's process: each target due taken
// under a lease, one at a time, served on the upkeep's own connection -- its statements bounded by UPKEEP_STATEMENTS rather than a
// request's, a run's bound and a lock's apart, an index's rebuild by UPKEEP_REBUILD -- and its asks counted served, a root's reach asked
// before the tables it reaches are taken, and the round of the indexes that keep whoever a deletion took begun once those of every such
// deletion are (repositories/writerIndexes.ts); one a snapshot older than its asks holds, a statement past its bound or a lock held puts off,
// let go and taken again after its pause. A vacuum that a Space's making waits for is given up so (repositories/spaceReservation.ts).
// The lease is short and renewed on the pool while a run lasts, so that a runner gone leaves its target to another soon after. Woken by
// its channel at an ask's commit and at its start, and by its one timer, at the next target's instant or the next round's.

import { randomUUID } from 'node:crypto';
import { STATEMENT_POLICY, type DatabaseHandle } from '../../../../packages/db/src/index.ts';
import {
    boundMaintenance, claimUpkeep, endUpkeep, nextUpkeepDue, releaseUpkeep, renewUpkeep, runUpkeep, UPKEEP_CHANNEL, type UpkeepBounds, type UpkeepClaim, type UpkeepRun,
} from '../repositories/upkeep.ts';
import { sharedWithSpaces, vacuumWaitedFor } from '../repositories/spaceReservation.ts';
import { beginRound, nextRound } from '../repositories/writerIndexes.ts';
import { ERASURE_PAUSE_MS } from './erasureRunner.ts';
import { INGEST_JOB_LEASE_MARGIN_MS, WORKER_SYSTEM_TIMER, type WorkerTimer } from './ingestWorker.ts';
import { createSchedule, pauseAfter } from './schedule.ts';
import type { CoreLogger } from '../log/coreLogger.ts';
import { codeClassOf, errorNameOf, failureFields } from '../log/fields.ts';
import { failureCode } from '../repositories/postgresError.ts';

/** The pause after an attempt put off, or a pass that failed: the erasure's (erasureRunner.ts), its first, doubling up to its last. */
const UPKEEP_PAUSE_MS = ERASURE_PAUSE_MS;

/** The longest a statement of the upkeep runs on its own connection, a rebuild of a Space's index or a vacuum: past the largest Space's. Provisional. */
export const UPKEEP_RUN_MS = 15 * 60_000;

/**
 * The longest a statement of the upkeep waits for a lock: its first pause, since a wait past the pause a target put off takes holds the
 * connection for nothing the pause would not give; above the server's deadlock_timeout, a second unless set, past which an autovacuum
 * holding the table is cancelled for a VACUUM that waits, so that the upkeep loses no turn to one. A lock held past it puts the target off.
 */
export const UPKEEP_LOCK_MS = UPKEEP_PAUSE_MS.first;

/** How often the server looks whether the worker is still there while it vacuums: a worker gone holds a table, and whoever waits for it, no longer than that. */
const UPKEEP_CLIENT_CHECK_MS = 1_000;

/** The upkeep's own bounds, set on its connection before each run (repositories/upkeep.ts, boundMaintenance): a statement's run, and its wait for a lock apart. */
export const UPKEEP_STATEMENTS: UpkeepBounds = Object.freeze({ statementTimeoutMs: UPKEEP_RUN_MS, lockTimeoutMs: UPKEEP_LOCK_MS, clientCheckMs: UPKEEP_CLIENT_CHECK_MS });

/**
 * The bounds of an index's rebuild (repositories/indexRebuild.ts): none on its run, whose length is its table's, a cut costing an index left beside, nor where its
 * worker is gone; on each wait, for a transaction begun after it that holds its table or a snapshot, a run's, the writes going on meanwhile, or less on a table that Spaces' makings wait for.
 */
export const UPKEEP_REBUILD: UpkeepBounds = Object.freeze({ statementTimeoutMs: 0, lockTimeoutMs: UPKEEP_RUN_MS, clientCheckMs: 0 });

/** How often a runner looks whether somebody waits for the table it vacuums, where a Space's making may. */
const UPKEEP_LOOK_MS = 250;

/**
 * How long a table being vacuumed is waited for, by one or by one after another, before the vacuum is given up: a moment at the first attempt, doubling at each one put off, so that a vacuum
 * of some seconds comes to its end though Spaces are made all the while; at the most well within a request's life, so that no making is refused for one.
 */
export const UPKEEP_PATIENCE_MS = { first: 250, most: 8_000 } as const;

/** The pool's bound on a statement (packages/db, STATEMENT_POLICY), a renewal's: the longest one waits on the server before it ends. */
const POOL_STATEMENT_MS = STATEMENT_POLICY.statementTimeoutMs!;

/** How often a runner renews the lease of the target it runs, on the pool: the pool's bound, so that a renewal has ended before the next. */
export const UPKEEP_RENEWAL_MS = POOL_STATEMENT_MS;

/**
 * How long a lease holds a target from its claim or its last renewal: a renewal's period, its statement's bound and the margin two
 * workers' clocks are declared to differ by (INGEST_JOB_LEASE_MARGIN_MS), so that a lease renewed in time never ends on another runner's
 * clock, and a runner gone leaves its target to another that long after its last renewal.
 */
export const UPKEEP_LEASE_MS = UPKEEP_RENEWAL_MS + POOL_STATEMENT_MS + INGEST_JOB_LEASE_MARGIN_MS;

export type UpkeepRunnerOptions = {
    /** The worker's own client: its claims, its renewals, its listening; closed by its caller, after the runner. */
    readonly database: DatabaseHandle;
    /** The upkeep's own connection, which the vacuums and the rebuilds run on, bounded by UPKEEP_STATEMENTS and UPKEEP_REBUILD; `database` where none is given. */
    readonly maintenance?: DatabaseHandle;
    /** Epoch milliseconds: the leases' instants. `Date.now` unless given. */
    readonly now?: () => number;
    /** The renewals' and the schedule's timer: WORKER_SYSTEM_TIMER unless a test drives its own. */
    readonly timer?: WorkerTimer;
    /** The worker's lines: a target put off writes one (work_put_off), nothing of the target. */
    readonly logger?: CoreLogger;
};

export type UpkeepRunner = {
    /** Listens on the upkeep's channel, and serves what is due. */
    start(): Promise<void>;
    /** Every target due served or put off, one at a time, a root's reach asked first: how many tables, indexes and Spaces it served. */
    pass(): Promise<number>;
    /** Stops listening and its timer, and ends the pass in flight. */
    close(): Promise<void>;
};

export function createUpkeepRunner(options: UpkeepRunnerOptions): UpkeepRunner {
    const { database } = options;
    const db = database.db;
    const maintenance = (options.maintenance ?? database).db;
    const now = options.now ?? Date.now;
    const timer = options.timer ?? WORKER_SYSTEM_TIMER;

    /** `work` every `ms`, one that fails done again at the next, until it says that it is over or what this returns ends it, the one in flight awaited. */
    function every(ms: number, work: () => Promise<boolean>): () => Promise<void> {
        let ended = false;
        let inFlight: Promise<void> = Promise.resolve();
        const turn = (): void => {
            inFlight = work().catch(() => false).then((over) => {
                if (!over && !ended) disarm = timer(ms, turn);
            });
        };
        let disarm = timer(ms, turn);
        return async () => {
            ended = true;
            disarm();
            await inFlight;
        };
    }

    /** The lease of `claim` renewed every UPKEEP_RENEWAL_MS, a lost one no more: one not renewed in time holds a period past the renewal before. */
    const renewing = (claim: UpkeepClaim) => every(UPKEEP_RENEWAL_MS, async () => !await renewUpkeep(db, claim, now() + UPKEEP_LEASE_MS));

    /** The run of `claim` on the upkeep's own connection, its own bounds first; on the pool's where there is none, under the pool's. A vacuum given up to whoever waits is put off as a lock held is. */
    async function runOf(claim: UpkeepClaim): Promise<UpkeepRun> {
        if (options.maintenance === undefined) return runUpkeep(maintenance, claim);
        const pid = await boundMaintenance(maintenance, claim.kind === 'index' ? UPKEEP_REBUILD : UPKEEP_STATEMENTS);
        if (claim.kind !== 'table' || !sharedWithSpaces(claim.target)) return runUpkeep(maintenance, claim);
        const patienceMs = pauseAfter(UPKEEP_PATIENCE_MS, claim.attempts + 1);
        let waitedMs = 0;
        let givenUp = false;
        const looked = every(UPKEEP_LOOK_MS, async () => {
            const enough = waitedMs >= patienceMs;
            const waited = await vacuumWaitedFor(db, pid, claim.target, enough);
            if (waited) waitedMs += UPKEEP_LOOK_MS;
            return (givenUp = enough && waited);
        });
        try {
            const run = await runUpkeep(maintenance, claim);
            return givenUp && run === 'statement_bound' ? 'lock_held' : run;
        } finally {
            await looked();
        }
    }

    async function passOnce(closed: () => boolean): Promise<number> {
        let served = 0;
        while (!closed()) {
            await beginRound(db, now());
            const claim = await claimUpkeep(db, now(), randomUUID(), UPKEEP_LEASE_MS);
            if (claim === null) break;
            const renewed = renewing(claim);
            let run;
            let thrown: unknown;
            try {
                run = await runOf(claim);
            } catch (error) {
                run = 'statement' as const;
                thrown = error;
            } finally {
                await renewed();
            }
            if (run === 'served') {
                await endUpkeep(db, claim, now());
                if (claim.kind !== 'root') served += 1;
            } else {
                const pauseMs = pauseAfter(UPKEEP_PAUSE_MS, claim.attempts + 1);
                await releaseUpkeep(db, claim, run, now() + pauseMs);
                options.logger?.process('WARNING', 'work_put_off', {
                    work: `upkeep_${claim.kind}`, reason: run, codeClass: codeClassOf(failureCode(thrown)), attempts: claim.attempts + 1, pauseMs,
                });
            }
        }
        return served;
    }

    /** The next instant a target is due or a round may begin. */
    async function nextDue(): Promise<number | null> {
        const instants = [await nextUpkeepDue(db), await nextRound(db, now())].filter((at) => at !== null);
        return instants.length === 0 ? null : Math.min(...instants);
    }

    return createSchedule({
        database, channel: UPKEEP_CHANNEL, now, timer: options.timer, pause: UPKEEP_PAUSE_MS, passOnce, nextDue,
        failed: (error, failedPasses, pauseMs) => options.logger?.process('WARNING', 'work_pass_failed', { work: 'upkeep', ...failureFields(errorNameOf(error), failureCode(error)), failedPasses, pauseMs }),
    });
}
