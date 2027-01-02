// The ingest's worker: the jobs the queue holds (services/core/src/repositories/ingestJobs.ts), each a stage of a document's version
// (services/core/src/ingest/document/; its commit, services/core/src/repositories/documentStages.ts, runStage), in the core service's
// worker process, beside its API process. WOKEN BY THE QUEUE, NOT BY A TIMER: a job waits for a
// worker's place, never for a timer, and the one timer is armed for the next instant no notification announces -- a job queued for later, a
// lease's end, a row passed over while another transaction held it, the recovery's deadline --, brought forward and never put off, on
// its own clock, so that neither traffic nor a clock set back delays a recovery. A job's deadline ends its calls before its lease
// ends, so that no job is taken back while its worker still runs it; its commit writes its end in its transaction, so that a commit
// whose answer was lost is followed by none; what it came to keeps codes, never a message, which can hold a statement's parameters.
// What an attempt comes to -- refused, failed for good, deferred uncounted to its horizon, tried again after its pause --, a closing
// worker's hand-back and the lines it writes are ingestWorker.test.ts's lessons, case by case; the bounds are the constants below.

import type { DatabaseHandle, Listening } from '../../../../packages/db/src/index.ts';
import type { WireWrap } from '../../../../packages/masker-wire/src/index.ts';
import { FailedOutcome, type ABANDON_REASONS } from '../../../../packages/surface/src/index.ts';
import type { z } from '../../../../packages/surface/src/zod.ts';
import {
    ModelCallDeferred, ModelCallFailure, ModelCallRetryable, type ProjectRef, JsonCompletion, type JsonLineup, type JsonRequests, type ChatTransport,
} from '../../../../packages/model-client/src/index.ts';
import { FactEmbedder } from '../embedding/factEmbedder.ts';
import type { EmbeddingTransport } from '../embedding/transport.ts';
import type { SealedColumn } from '../ingest/contract.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { PART_LEAD_MS } from '../ingest/document/sectionParts.ts';
import { runStageThree } from '../ingest/document/stageThree.ts';
import { runStageTwo } from '../ingest/document/stageTwo.ts';
import type { CoreLogger } from '../log/coreLogger.ts';
import { factEmbedderLines } from '../log/embedderLines.ts';
import { errorNameOf, failureFields, jobOutcomeFields, poolFields, providerFields } from '../log/fields.ts';
import { WorkCalls, WorkEnded } from '../model/workCalls.ts';
import type { ChangeOwners } from '../repositories/changeOwners.ts';
import { endHeldPastHorizon, finishFirstStage, recoverStages, stagedJob, waitFirstStage, type HeldPage, type HeldPagesAfter } from '../repositories/documentStages.ts';
import {
    INGEST_JOBS_CHANNEL, IngestJobFenced, claimIngestJobsCounting, deferBusyIngestJob, deferIngestJob, finishIngestJob, holdsIngestJob, nextIngestJobDue, readResealWraps, readTypeMap,
    releaseIngestJobs, retryIngestJob, sweepIngestJobs, type ClaimedStageJob, type IngestJobFinish, type IngestJobFinishUnhonoured, type IngestJobLease, type IngestJobOutcome,
} from '../repositories/ingestJobs.ts';
import { sweepAccounts } from '../repositories/accountSweep.ts';
import { sweepAuditLogs } from '../repositories/auditSweep.ts';
import { sweepSignIns } from '../repositories/signInSweep.ts';
import { sweepTombstones } from '../repositories/documentChanges.ts';
import { errorChain } from '../repositories/postgresError.ts';
import { isTransientStatementFailure } from '../repositories/statementFailures.ts';
import { MaskerRefused, MaskerUnavailable, type MaskerChannel } from '../masker/channel.ts';
import { DEADLINE_GRACE_MS, LONGEST_DEADLINE_MS, REQUEST_LIFE_MS } from '../http/server.ts';
import { INGEST_JOB_ATTEMPTS } from '../schema/index.ts';

/** The jobs a worker runs at once. Provisional. */
export const INGEST_WORKER_CONCURRENCY = 20;

/** A job's deadline, from its claim: ten minutes. Provisional. */
export const INGEST_JOB_DEADLINE_MS = 600_000;

/**
 * How long a lease outlives its job's deadline: the commit's transaction, which the deadline does not end -- the client cancels no
 * statement of a transaction --, and the clocks of two processes, which the lease's end is compared on. Provisional.
 */
export const INGEST_JOB_LEASE_MARGIN_MS = 120_000;

/** The pause before the second attempt and before the third: a second, doubling. */
export const INGEST_JOB_RETRY_PAUSES_MS: readonly number[] = Object.freeze([1_000, 2_000]);


/**
 * How long a job that met a spent quota waits where the answer said no `retry-after`, as OpenAI's quota says none:
 * INGEST_JOB_DEFERRAL_PAUSE_MS doubled for each deferral it had before, INGEST_JOB_DEFERRAL_LONGEST_PAUSE_MS at most, so 5, 10, 20 and 40
 * minutes, then an hour each time, a quota looked at less and less often while it lasts. Provisional.
 */
export const INGEST_JOB_DEFERRAL_PAUSE_MS = 300_000;
export const INGEST_JOB_DEFERRAL_LONGEST_PAUSE_MS = 3_600_000;
/** The least a deferred job waits where the answer said a `retry-after`. Provisional. */
export const INGEST_JOB_DEFERRAL_LEAST_MS = 1_000;

/**
 * The deferrals, a busy masker's aside, within which a later stage waits uncounted for a provider that took no call of it where its own text may be why: a 500,
 * which does not say whether the provider is failing or this request fails it, a connection made and dropped, or a rate that the answer says nothing else has
 * passed, the request larger than a whole minute of it. Past them such a failure counts its attempt, so that a text that always meets one ends, failed, at its
 * 39th try. At the pauses between them (awayPauseMs) the 36 last from twelve and a half hours, so that a provider's night of 500s is waited for, to twenty-five.
 * Provisional.
 */
export const INGEST_JOB_DOUBTFUL_DEFERRALS = 36;

/**
 * The longest a job waits for a provider, a week on the database's clock from its first wait, a retry or a deferral: a wait an answer said
 * is kept whole, and one past the horizon ends the job at once, failed (waitPastHorizon), before any date is made of it, so a `retry-after`
 * of 1e13 s, a date no row holds, ends the job, not its attempt unrecorded. Provisional; a worker's `waitHorizonMs`.
 */
export const INGEST_JOB_WAIT_HORIZON_MS = 604_800_000;

/**
 * The longest horizon a worker takes, a century: within it, the date a wait puts a job off to is one a row's timestamp, a Date
 * and the outcome's date-time all hold: a horizon of 9e15 ms would let a wait within it make a date none holds, its attempt ending
 * unrecorded and the job held to its lease's end.
 */
export const INGEST_JOB_WAIT_HORIZON_LONGEST_MS = 3_155_760_000_000;

/**
 * How long a document's held pages wait for its next page before they end, failed, version_incomplete, unless a first stage still to run
 * reads them: a week. Provisional, for the final benchmark; a worker's option (`heldPageHorizonMs`).
 */
export const HELD_PAGE_HORIZON_MS = 604_800_000;

/**
 * How long a finished job is kept, its content dropped, before the sweep deletes it: an operation's window, its key answered with the
 * job while its row is kept. The sweep keeps INGEST_JOB_LEASE_MARGIN_MS more, what two workers' clocks may differ by, as the lease's end
 * does: a sweeper ahead of the job's worker would delete the row early, and a retry then be a second job. Provisional.
 */
export const INGEST_JOBS_RETENTION_MS = 86_400_000;

/**
 * The most time between two recoveries of a worker, each with its sweep: a bound, not the queue's dispatch. The recovery's
 * deadline is an instant this far past the last recovery, which no wake moves, while the database answers; the timer
 * counts it on its own clock. Provisional.
 */
export const INGEST_QUEUE_SWEEP_INTERVAL_MS = 300_000;

/** The most rows one statement of the recovery takes back, and one of its sweeps deletes, the sign-ins' from each table: each runs again until none is left. */
export const INGEST_QUEUE_BATCH = 1_000;

/**
 * The most lots of accounts one recovery reads, of INGEST_QUEUE_BATCH each, the next going on from there: no recovery reads the whole of a
 * large table, and a worker up for an hour has read 240,000. Provisional.
 */
export const ACCOUNT_SWEEP_LOTS = 20;

/**
 * What an attempt that ends at `endsAt` has left at `now`, on a clock that counts fractions: whole milliseconds, never more than is
 * left, as the model client reads a budget (packages/model-client, a whole number).
 */
export function timeLeftMs(endsAt: number, now: number): number {
    return Math.floor(endsAt - now);
}

/**
 * How long a closing worker lets its pass and its jobs run before it ends them and hands them back. Provisional: with
 * INGEST_WORKER_RELEASE_MS, and the client's close of a connection a statement still holds (5 s), under a termination
 * grace of 30 s.
 */
export const INGEST_WORKER_DRAIN_MS = 20_000;

/**
 * The first pause after a pass that could not claim or arm -- a claim rejected, a database not answering --, doubling to
 * the sweep's interval; and the shortest after a pass that passed over a job another transaction held. Provisional.
 */
export const INGEST_QUEUE_RETRY_PAUSE_MS = 1_000;

/**
 * How long a closing worker waits, once it has ended its jobs, for each to hand its job back: a job whose commit is still
 * in flight, which ending its signal does not stop, is left to its lease past it, so that a COMMIT the network lost holds
 * no closing worker as long as its connection takes to give up. Provisional.
 */
export const INGEST_WORKER_RELEASE_MS = 2_000;

/** Arms a timer that calls `fire` after `ms`, and returns what disarms it; setTimeout's unless a test drives its own. */
export type WorkerTimer = (ms: number, fire: () => void) => () => void;

export const WORKER_SYSTEM_TIMER: WorkerTimer = (ms, fire) => {
    const timer = setTimeout(fire, ms);
    return () => clearTimeout(timer);
};

/** The wraps a reseal needs are not there: the failure of the attempt, never a ciphertext left under the wrong epoch. */
export class ResealWrapsMissing extends Error {
    constructor() {
        super('the wraps of the epochs a reseal goes between are not there');
        this.name = 'ResealWrapsMissing';
    }
}

/** What a job's signal aborts with when its deadline passes. */
export class JobDeadlineExceeded extends Error {
    constructor(deadlineMs: number) {
        super(`the job's deadline of ${deadlineMs} ms passed`);
        this.name = 'JobDeadlineExceeded';
    }
}

/** What a job's signal aborts with when its worker closes before the job ended: with the leases the close's one statement handed back. */
export class WorkerClosing extends Error {
    readonly handedBack: Promise<ReadonlySet<string>>;

    constructor(handedBack: Promise<ReadonlySet<string>>) {
        super('the worker closed before the job ended');
        this.name = 'WorkerClosing';
        this.handedBack = handedBack;
    }
}

/**
 * What an attempt came to, told to `onEnded`: the job's end, its being tried again or handed back; nothing written, its lease
 * lost -- the job another worker's, or finished by the commit whose answer was lost --; or the job's own write failed, the job
 * held until its lease ends and the recovery takes it back.
 */
export type JobEnded = {
    readonly jobId: string;
    readonly attempt: number;
    readonly state: 'succeeded' | 'refused' | 'failed' | 'abandoned' | 'retried' | 'deferred' | 'released' | 'lease_lost' | 'unrecorded';
    readonly outcome?: IngestJobOutcome;
};

/**
 * What an attempt's line alone says, beside what the attempt came to: what the call of the models' provider that ended it came to, or that left a part
 * of its version's records unread, where one did; and, of a third stage that left any so, the version's sections, those unread and those read in part.
 */
type LineAlone = { provider?: ReturnType<typeof providerFields>; sections?: number; unread?: number; inPart?: number };

export type IngestWorkerOptions = {
    /** The worker's own client: its pool, its statements, its listening; closed by its caller, after the worker. */
    readonly database: DatabaseHandle;
    /**
     * The internal channel to the masker: `epoch.reseal`, for a page's ciphertexts brought to the Space's current epoch; and
     * `derived.mask`, for what a stage's model generates, masked as its source was before the stage stores it
     * (services/core/src/ingest/document/derived.ts).
     */
    readonly masker: Pick<MaskerChannel, 'epochReseal' | 'derivedMask' | 'places'>;
    /**
     * The model's transport, the lineup that names a model for each purpose, and how the settings say a call is sent -- whether the
     * address takes the provider's cache fields, the purposes sent in the Fast tier (packages/model-client/src/json.ts, requestsOf) --,
     * each the settings'.
     */
    readonly models: { readonly transport: ChatTransport; readonly lineup: JsonLineup; readonly requests: JsonRequests };
    /** The embedding's transport, and its model as the address names it (packages/model-client, the settings' embedding model). */
    readonly embeddings: { readonly transport: EmbeddingTransport; readonly embeddingModelName: string };
    /** The owners the stages' change rows name, under the core's owner key (repositories/changeOwners.ts). */
    readonly changeOwners: ChangeOwners;
    readonly concurrency?: number;
    readonly jobDeadlineMs?: number;
    readonly leaseMarginMs?: number;
    readonly retentionMs?: number;
    /** INGEST_JOB_WAIT_HORIZON_MS unless given. */
    readonly waitHorizonMs?: number;
    /** HELD_PAGE_HORIZON_MS unless given. */
    readonly heldPageHorizonMs?: number;
    readonly sweepIntervalMs?: number;
    /** Epoch milliseconds: the queue's instants and the stages' stamps. `Date.now` unless given. */
    readonly now?: () => number;
    /** WORKER_SYSTEM_TIMER unless a test drives its own. */
    readonly timer?: WorkerTimer;
    /**
     * The timer's own clock, milliseconds that only go forward: `performance.now` unless given, the clock setTimeout counts
     * on; a test that drives its own timer gives its own. The one timer's firing is compared on it, never on `now`.
     */
    readonly timerNow?: () => number;
    /** A number in [0, 1), the draw of a pause before a provider that took no call is asked again (awayPauseMs): `Math.random` unless a test gives its own. */
    readonly random?: () => number;
    /** Told of each attempt's end; what it throws is its own: the usage counter's hook and the chat's. */
    readonly onEnded?: (ended: JobEnded) => void;
    /** The process's central logger, whose lines ingestWorker.test.ts's lessons hold: none, and nothing is written. */
    readonly logger?: CoreLogger;
};

/** An attempt's line's severity: what lasts or is lost is a failure, a refusal or another try a notice, a success its line. */
const ATTEMPT_SEVERITY = Object.freeze({
    succeeded: 'INFO', refused: 'NOTICE', abandoned: 'NOTICE', retried: 'NOTICE', deferred: 'NOTICE', released: 'NOTICE', lease_lost: 'WARNING', failed: 'ERROR',
    unrecorded: 'ERROR',
} as const satisfies Record<JobEnded['state'], string>);

/** A failure's fields, as a line holds them: its error's name and the class of the code it carries (failureOf). */
const failureLine = (error: unknown) => {
    const { code } = failureOf(error);
    return failureFields(errorNameOf(error), code);
};

export type IngestWorker = {
    /** Listens on the queue's channel, and claims what the queue holds. */
    start(): Promise<void>;
    /**
     * Stops listening and claiming, lets its pass and its jobs run `drainMs` (INGEST_WORKER_DRAIN_MS), then ends the rest and
     * hands them back, waiting INGEST_WORKER_RELEASE_MS more for them.
     */
    close(options?: { readonly drainMs?: number }): Promise<void>;
};

/** A job abandoned, as a finished job keeps it: its reason, one of the surface's, and nothing else. */
export type Abandoned = Extract<IngestJobFinish, { readonly state: 'abandoned' }>;

/** A job abandoned for `reason`. The worker's every abandonment is made here, and the gate holds what it makes to the surface. */
export function abandoned(reason: typeof ABANDON_REASONS[number]): Abandoned {
    return { state: 'abandoned', outcome: { reason } };
}

/**
 * A claimed job abandoned because its project is not the one it was admitted for, or null: read off what the claim read of it --
 * gone, or another incarnation. Whether the project takes writes is the kernel's, at the stage's commit, one copy of the rule
 * (ingestWorker.test.ts, "a stage whose project is gone, or another incarnation").
 */
export function abandonedAtClaim(job: Pick<ClaimedStageJob, 'project' | 'projectIncarnationId'>): Abandoned | null {
    if (job.project === null) return abandoned('project_gone');
    if (job.project.incarnationId !== job.projectIncarnationId) return abandoned('project_replaced');
    return null;
}

/** A job whose stage's commit the fence refused, its project another incarnation since the claim (IngestJobFenced). */
export function abandonedAtCommit(): Abandoned {
    return abandoned('project_replaced');
}

/** The failure of an attempt its deadline ended: the deadline's, never the error the attempt was ended with. */
export function deadlineExceeded(): z.infer<typeof FailedOutcome> {
    return { failure: 'deadline_exceeded' };
}

/**
 * The end of a job whose wait would carry it past its horizon: `wait_past_horizon`, with `until`, the date it would have waited until (the
 * worker's instant and the wait an answer said) as the surface's date-time holds it; with none where that is no date: past what a Date
 * holds, as a `retry-after` of 1e13 s makes, or past the year 9999, which no four-digit date-time writes and the outcome's schema refuses.
 */
export function waitPastHorizon(untilMs: number): z.infer<typeof FailedOutcome> {
    const until = new Date(untilMs);
    const dated = Number.isNaN(until.getTime()) ? null : { failure: 'wait_past_horizon', until: until.toISOString() };
    return dated !== null && FailedOutcome.safeParse(dated).success ? dated : { failure: 'wait_past_horizon' };
}

/** A failure, as a finished job keeps it: its name and the code it carries, never its message. */
export function failureOf(error: unknown): z.infer<typeof FailedOutcome> {
    let code: string | null = null;
    for (const e of errorChain(error)) {
        if (typeof e.code === 'string') {
            code = e.code;
            break;
        }
    }
    const name = error instanceof Error ? error.name : typeof error;
    return code === null ? { failure: name } : { failure: name, code };
}

/**
 * Whether a failure lasts, so that a retry would meet it again: a model call refused for good, its credential or its scope refused, or
 * its tenant being erased, or a statement the database refused for itself; not a failure after the client's attempts, which may clear,
 * nor a refusal for a while, which the worker defers.
 */
export function lasting(error: unknown): boolean {
    if (error instanceof ModelCallFailure) return error.outcome === 'refused' || error.outcome === 'configuration' || error.outcome === 'stop';
    const code = failureOf(error).code;
    // A session its server ended, idle in its transaction past the policy's bound -- the network holding a statement of
    // a stage's commit --: the attempt's failure, not the job's (packages/db/src/index.ts, STATEMENT_POLICY).
    if (code === '25P03') return false;
    return typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code) && !isTransientStatementFailure(code);
}

/**
 * Whether the masker refused busy -- its model's turns all taken, or its staged parts past their bytes (services/masker/src/calls/turns.ts,
 * identityStage.ts) --: a refusal for a while, which the worker defers by its own pause (pauseMs), so that a busy masker spends no attempt.
 */
export function maskerBusy(error: unknown): boolean {
    for (const e of errorChain(error)) if (e instanceof MaskerRefused && e.refusal === 'masker_busy') return true;
    return false;
}

/**
 * The longest wait the answers behind a failure said, or null: the most `retryAfterMs` a ModelCallFailure in the error or its causes
 * carries (errorChain), a quota's or a 429's or 503's the client ended its call on rather than wait inside it (packages/model-client,
 * LONGEST_WAIT_MS). A negative or non-number value is none; one past the horizon, Infinity too, ends the job (waitPastHorizon).
 */
export function answeredWaitMs(error: unknown): number | null {
    let longest: number | null = null;
    for (const e of errorChain(error)) {
        if (!(e instanceof ModelCallFailure)) continue;
        const wait = e.retryAfterMs;
        if (typeof wait === 'number' && wait >= 0) longest = Math.max(longest ?? 0, wait);
    }
    return longest;
}

/**
 * A deferral's wait where no answer said one: `base` doubled for each of the `count` deferrals of its kind before it, an hour at most. Three callers: a quota's,
 * from five minutes, and a provider's that took no call (awayPauseMs), both on the deferrals but a busy masker's; and a busy masker's, from a retry's first pause
 * on those alone (failed), so that one service's deferrals never lengthen the other's wait, and a masker that stays full has a stage's paid calls asked less and
 * less often.
 */
export const pauseMs = (base: number, count: number): number => Math.min(INGEST_JOB_DEFERRAL_LONGEST_PAUSE_MS, base * 2 ** count);

/**
 * The pause before a later stage asks again a provider that took none of its calls, after `count` deferrals but a busy masker's: from a retry's first, doubling to an
 * hour, and drawn in its upper half by `draw`, a number in [0, 1). So the stages that one outage or one rate put off together come back apart: all at one instant,
 * those past the provider's rate would be refused together each time they came, and it would stand idle between.
 */
export const awayPauseMs = (count: number, draw: number): number => Math.ceil(pauseMs(INGEST_JOB_RETRY_PAUSES_MS[0]!, count) * (1 + draw) / 2);

/**
 * The worker, its waits bounded by a time, not a count of deferrals, since a deferral counts no attempt: a budget that opens again at
 * the end of a day, a week or a month is waited for, and a provider away for a night; the one count is of the failures that a text may cause
 * itself (INGEST_JOB_DOUBTFUL_DEFERRALS). A process that ends all the same leaves its jobs to their leases, and must be started again by the
 * deploy.
 */
export function createIngestWorker(options: IngestWorkerOptions): IngestWorker {
    const { database } = options;
    const concurrency = options.concurrency ?? INGEST_WORKER_CONCURRENCY;
    const deadlineMs = options.jobDeadlineMs ?? INGEST_JOB_DEADLINE_MS;
    const marginMs = options.leaseMarginMs ?? INGEST_JOB_LEASE_MARGIN_MS;
    const leaseMs = deadlineMs + marginMs;
    const retentionMs = options.retentionMs ?? INGEST_JOBS_RETENTION_MS;
    const horizonMs = options.waitHorizonMs ?? INGEST_JOB_WAIT_HORIZON_MS;
    const heldPageHorizonMs = options.heldPageHorizonMs ?? HELD_PAGE_HORIZON_MS;
    const sweepIntervalMs = options.sweepIntervalMs ?? INGEST_QUEUE_SWEEP_INTERVAL_MS;
    for (const [name, value] of [
        ['concurrency', concurrency], ['deadline', deadlineMs], ['lease', leaseMs], ['retention', retentionMs], ['wait horizon', horizonMs],
        ['held pages\' horizon', heldPageHorizonMs], ['sweep interval', sweepIntervalMs],
    ] as const) {
        if (!Number.isSafeInteger(value) || value < 1) throw new TypeError(`a worker's ${name} is a whole number, at least one: ${value}`);
    }
    if (horizonMs > INGEST_JOB_WAIT_HORIZON_LONGEST_MS) throw new TypeError(`a worker's wait horizon is a century at most: ${horizonMs}`);
    const now = options.now ?? Date.now;
    const timer = options.timer ?? WORKER_SYSTEM_TIMER;
    const timerNow = options.timerNow ?? (() => performance.now());
    const random = options.random ?? Math.random;
    const at = () => new Date(now());
    const model = new JsonCompletion(options.models.transport, options.models.lineup, options.models.requests);
    // An embedder of the worker's own, never the search's, whose queries would wait behind every stage's texts.
    const embedder = new FactEmbedder({
        transport: options.embeddings.transport, embeddingModelName: options.embeddings.embeddingModelName, ...factEmbedderLines(options.logger),
    });
    const { logger } = options;
    let listened = false;

    // Keyed by the lease, one a claim: a job this worker claims again while an attempt of its own still runs -- its lease
    // ended under a stalled process -- is two attempts, each counted and each ended on its own.
    const inFlight = new Map<string, { readonly lease: IngestJobLease; readonly controller: AbortController; readonly done: Promise<void>; readonly masking: boolean }>();
    let listening: Listening | null = null;
    let closing = false;
    let passing: Promise<void> | null = null;
    let again = false;
    let failedPasses = 0;
    // When the first of the passes in a row that took fewer jobs than they could and passed over one another transaction
    // held came, on the timer's own clock; null after any other pass, which ends the row (pass).
    let heldSince: number | null = null;
    // The project each kind of claim's last turn walked to, in this worker's memory alone: its next claim of that kind walks the projects after it
    // (ingestJobs.ts). A claim of first stages alone walks those that hold one, and leaves the turn of every stage where it was.
    const turnAfter = { any: '', first: '' };
    // The instant the last recovery took back the leases ended by then: a lease ended since is due, whatever the clock
    // that arms the timer reads. Before any recovery, every running lease is (the epoch, within a timestamp's range).
    let recoveredAt: Date = new Date(0);
    // The recovery's deadline, on the worker's clock: the latest instant the next recovery comes, whatever falls due
    // before it and whatever wakes the worker meanwhile. The recovery alone moves it -- an interval past one that ran, a
    // pause past one that failed --, a wake never: armed from the present at every pass, the traffic of other families
    // would put the recovery off for as long as it lasts, and with it a lease the recovery passed over, its row held.
    let recoveryDueAt = 0;
    let failedRecoveries = 0;
    // When the last recovery ended the leases past their end, on the timer's own clock, which no clock set back stops: what a firing for a pass alone is held to (armAt).
    let recoveredOn = 0;
    // Where the accounts' sweep goes on from, past this subject, in this worker's memory alone: '' for the first account, as at its start.
    let accountsAfter = '';
    // When the one timer fires, on the timer's own clock; null when none is armed.
    let firesAt: number | null = null;
    let disarm: () => void = () => {};

    const told = (job: ClaimedStageJob, ended: JobEnded, started: number, alone: LineAlone) => {
        try {
            options.onEnded?.(Object.freeze(ended));
        } catch {
            // its own
        }
        try {
            // The stage's document, version and stage, as its claim read them: what its version's pages' 202 lines name too.
            logger?.process(ATTEMPT_SEVERITY[ended.state], 'job_attempt_ended', {
                jobId: ended.jobId, documentId: job.documentId, version: job.version, stage: job.stage, attempt: ended.attempt, state: ended.state, durationMs: timerNow() - started,
                ...(ended.outcome === undefined ? {} : { outcome: { ...jobOutcomeFields(ended.outcome), ...alone } }), pool: poolFields(database.connections()),
            });
        } catch {
            // a clock or a pool that threw: no line
        }
    };

    /** A pass of the queue: as many jobs claimed as there are places; then the timer armed for what falls due next. */
    async function pass(): Promise<void> {
        // A pass ends the row of held passes unless it ends as one of them: every place taken, a full claim, a failure,
        // or nothing passed over, and the next held job starts a row of its own: a row that outlived a busy worker would
        // make a new hold's first pause the busy time's, up to the recovery's deadline.
        const since = heldSince;
        heldSince = null;
        // A later stage pays its model's calls, then masks what they made in the masker's turn of the ingest's class (derivedWrite.ts), which a masker
        // past its places refuses busy: the claim takes no more than the places it declared (masker-wire, PLACES_HEADER), one before it declared any, less
        // the later stages in flight, each holding one from its claim to its end. A first stage takes no turn there, holds none, and is claimed past them.
        const masking = [...inFlight.values()].filter((each) => each.masking).length;
        const room = concurrency - inFlight.size;
        // One place of the worker's own kept for first stages however many the masker declares, a worker of one place keeping none: later stages never
        // fill its room, so that a masker that hangs past its places holds no first stage back.
        const places = Math.min(options.masker.places() ?? 1, Math.max(1, concurrency - 1)) - masking;
        // Every place taken: the end of a job wakes the next pass, and the recovery still comes at its deadline.
        if (room <= 0) {
            armAt(recoveryDueAt);
            return;
        }
        // The masker's places all held: first stages alone, to the worker's room, on their own turn.
        const free = places > 0 ? Math.min(room, places) : room;
        const kind = places > 0 ? 'any' : 'first';
        const instant = at();
        const { jobs: claimed, passedOver, after } = await claimIngestJobsCounting(database.db, instant, free, new Date(instant.getTime() + leaseMs), turnAfter[kind], kind === 'first');
        turnAfter[kind] = after;
        // A page is held for its version's stages and never claimed (services/core/src/repositories/maskedIngest.ts): every job a
        // claim takes is a stage's.
        for (const job of claimed) {
            if (closing) await releaseIngestJobs(database.db, [job], at());
            else start(job);
        }
        // A full claim may have left jobs behind it: claim again.
        if (claimed.length === free) {
            again = true;
            armAt(recoveryDueAt);
            return;
        }
        // Fewer than its places, and a job passed over, which another transaction held: whatever holds it may let it go
        // without a word to the channel, so the worker looks again after a pause (heldPause).
        const row = passedOver === 0 ? null : since ?? timerNow();
        await arm(row, instant);
        heldSince = row;
    }

    /**
     * The timer, armed for the next instant something falls due past the claim's (`claimed`), so that a job that fell due while the claim ran is found, at the
     * latest the recovery's deadline; while the recoveries fail, for that deadline alone, their pause, or a lease due at once, which only a recovery takes back,
     * would arm it at a millisecond again and again; and after a pass that passed over a held job, for its pause, when that comes first. A job queued for later
     * wants a pass alone.
     */
    async function arm(held: number | null, claimed: Date): Promise<void> {
        const due = await nextIngestJobDue(database.db, claimed, recoveredAt);
        if (closing) return;
        const instantOf = (date: Date | null) => (date === null || failedRecoveries > 0 ? Number.POSITIVE_INFINITY : date.getTime());
        const queued = instantOf(due.queued);
        const recovery = Math.min(recoveryDueAt, instantOf(due.leaseEnd), held === null ? Number.POSITIVE_INFINITY : now() + heldPause(held));
        armAt(Math.min(queued, recovery), queued < recovery);
    }

    /** A pause of a pass or a recovery that looks again, the `times`-th in a row: a second, doubling to the sweep's interval. */
    function doubling(times: number): number {
        return Math.min(sweepIntervalMs, INGEST_QUEUE_RETRY_PAUSE_MS * 2 ** (times - 1));
    }

    /**
     * The pause after a pass that passed over a held job: as long as the row of held passes has lasted since its first (`since`), on the
     * timer's clock, from a second to the sweep's interval -- 1, 2, 4 s and on, other wakes lengthening nothing --, so that a job let go is
     * taken within the row's time or a second, where a pause doubled at every pass would wait 128 s after three other jobs' burst.
     */
    function heldPause(since: number): number {
        return Math.min(sweepIntervalMs, Math.max(INGEST_QUEUE_RETRY_PAUSE_MS, timerNow() - since));
    }

    /**
     * The one timer, armed for `instant` unless it fires earlier already: a wake may bring it forward, an arming that would fire later is
     * refused. Its delay is held to the sweep's interval and its firing compared on the timer's own clock, for a clock set back puts every
     * instant further off. When it fires: the recovery, then a pass; or a pass alone for a job queued for later (`passAlone`), so that each brief that
     * waited for its document's next page brings no recovery and no sweep with it, unless an interval has passed on that clock with none.
     */
    function armAt(instant: number, passAlone = false): void {
        if (closing) return;
        const delay = Math.min(sweepIntervalMs, Math.max(1, instant - now()));
        const fires = timerNow() + delay;
        if (firesAt !== null && firesAt < fires) return;
        disarm();
        firesAt = fires;
        disarm = timer(delay, () => {
            firesAt = null;
            disarm = () => {};
            if (passAlone && timerNow() - recoveredOn < sweepIntervalMs) wake();
            else void recover().finally(wake);
        });
    }

    /**
     * The leases past their end taken back, a first stage failed so ending the pages it leaves (recoverStages); the held pages past their document's horizon
     * ended (endHeldPastHorizon); then, deleted a batch at a time until none is left, the jobs past their retention, the audit's lines past their life (sweepAuditLogs),
     * the sign-ins' rows nothing reads any more (sweepSignIns), the tombstones past their keep (sweepTombstones); and some lots of the accounts' rows swept (sweepAccounts).
     */
    async function recover(): Promise<void> {
        if (closing) return;
        const instant = at();
        try {
            for (;;) {
                const { requeued, failed } = await recoverStages(database.db, instant, INGEST_QUEUE_BATCH);
                if (closing || requeued + failed < INGEST_QUEUE_BATCH) break;
            }
        } catch (error) {
            // The database could not be reached: the recovery comes again after a pause that doubles from a second to its
            // interval, the timer armed for it by the pass that follows.
            failedRecoveries += 1;
            recoveryDueAt = now() + doubling(failedRecoveries);
            logger?.process('WARNING', 'queue_recovery_failed', { ...failureLine(error), failedRecoveries, pauseMs: doubling(failedRecoveries) });
            return;
        }
        failedRecoveries = 0;
        recoveredAt = instant;
        recoveredOn = timerNow();
        recoveryDueAt = instant.getTime() + sweepIntervalMs;
        try {
            let after: HeldPagesAfter | null = { projectId: '', documentId: '' };
            while (after !== null && !closing) after = (await endHeldPastHorizon(database.db, instant, heldPageHorizonMs, INGEST_QUEUE_BATCH, after)).next;
        } catch (error) {
            // What it left, the next recovery ends.
            logger?.process('WARNING', 'queue_held_horizon_failed', failureLine(error));
        }
        try {
            const before = new Date(now() - retentionMs - marginMs);
            for (;;) {
                const swept = await sweepIngestJobs(database.db, before, INGEST_QUEUE_BATCH);
                if (closing || swept < INGEST_QUEUE_BATCH) break;
            }
        } catch (error) {
            // What it left, the next recovery's sweep deletes.
            logger?.process('WARNING', 'queue_sweep_failed', failureLine(error));
        }
        try {
            for (;;) {
                const swept = await sweepAuditLogs(database.db, INGEST_QUEUE_BATCH);
                if (closing || swept < INGEST_QUEUE_BATCH) break;
            }
        } catch (error) {
            // What it left, the next recovery's sweep deletes.
            logger?.process('WARNING', 'audit_sweep_failed', failureLine(error));
        }
        try {
            const readers = { requestMs: REQUEST_LIFE_MS, longestMs: LONGEST_DEADLINE_MS + DEADLINE_GRACE_MS, clocksMs: marginMs };
            // To a statement that finds none: a row another named is the next one's, whatever the last one filled.
            for (;;) {
                const swept = await sweepSignIns(database.db, instant.getTime(), readers, INGEST_QUEUE_BATCH);
                if (closing || swept === 0) break;
            }
        } catch (error) {
            // What it left, the next recovery's sweep deletes.
            logger?.process('WARNING', 'sign_in_sweep_failed', failureLine(error));
        }
        try {
            for (;;) {
                const swept = await sweepTombstones(database.db, INGEST_QUEUE_BATCH);
                if (closing || swept < INGEST_QUEUE_BATCH) break;
            }
        } catch (error) {
            // What it left, the next recovery's sweep deletes.
            logger?.process('WARNING', 'tombstone_sweep_failed', failureLine(error));
        }
        try {
            for (let lots = 0; lots < ACCOUNT_SWEEP_LOTS; lots += 1) {
                const swept = await sweepAccounts(database.db, accountsAfter, INGEST_QUEUE_BATCH);
                accountsAfter = swept.next;
                if (closing || swept.held || swept.next === '') break;
            }
        } catch (error) {
            // The lot it failed at, the next recovery's sweep reads again.
            logger?.process('WARNING', 'account_sweep_failed', failureLine(error));
        }
    }

    /** One pass at a time; a wake during a pass makes another after it. */
    function wake(): void {
        if (closing) return;
        if (passing !== null) {
            again = true;
            return;
        }
        passing = pass().then(() => { failedPasses = 0; }, (error: unknown) => {
            // The claim or the next instant could not be read: look again after a pause that doubles from a second to the
            // sweep's interval, as waiting the whole interval would leave a claim's whole batch behind, or at the recovery's
            // deadline when it comes first.
            failedPasses += 1;
            const due = Math.min(recoveryDueAt, now() + doubling(failedPasses));
            armAt(due);
            logger?.process('WARNING', 'queue_pass_failed', { ...failureLine(error), failedPasses, pauseMs: Math.max(0, due - now()) });
        }).finally(() => {
            passing = null;
            if (again) {
                again = false;
                wake();
            }
        });
    }

    function start(job: ClaimedStageJob): void {
        const controller = new AbortController();
        const done = run(job, controller).finally(() => {
            inFlight.delete(job.leaseId);
            wake();
        });
        inFlight.set(job.leaseId, { lease: job, controller, done, masking: job.stage !== 1 });
    }

    async function run(job: ClaimedStageJob, controller: AbortController): Promise<void> {
        const started = timerNow();
        const disarmDeadline = timer(deadlineMs, () => controller.abort(new JobDeadlineExceeded(deadlineMs)));
        const alone: LineAlone = {};
        try {
            told(job, await attempt(job, controller.signal, started + deadlineMs, alone), started, alone);
        } catch (error) {
            // A write of the job's own failed: it stays held until its lease ends, and the recovery takes it back.
            told(job, { jobId: job.jobId, attempt: job.attempt, state: 'unrecorded', outcome: failureOf(error) }, started, alone);
        } finally {
            disarmDeadline();
            // The attempt ended: every call of it still in flight ends with it, and none starts (WorkCalls). Disarmed and not
            // aborted, a job's end would leave its other calls running, and a node could start after its stop.
            controller.abort(new WorkEnded());
        }
    }

    /**
     * Finishes the job under its lease, refused, failed or abandoned, and says what came of it: a first stage's with the pages it leaves
     * (documentStages.ts, finishFirstStage).
     */
    async function finish(job: ClaimedStageJob, end: IngestJobFinishUnhonoured): Promise<JobEnded> {
        const held = job.stage === 1 ? await finishFirstStage(database.db, job, end, at()) : await finishIngestJob(database.db, job, end, at());
        return held ? { jobId: job.jobId, attempt: job.attempt, state: end.state, outcome: end.outcome }
            : { jobId: job.jobId, attempt: job.attempt, state: 'lease_lost' };
    }

    /** A held page's ciphertexts brought to the Space's current epoch by the masker, in memory alone: a next attempt starts from the row again. */
    async function resealed(job: ClaimedStageJob, page: HeldPage, signal: AbortSignal): Promise<SealedColumn> {
        const { sealed } = page;
        const wraps = await readResealWraps(database.forRequest(signal), job.projectId, job.clusterId, sealed.epoch);
        if (wraps === null) throw new ResealWrapsMissing();
        const wire = (wrap: NonNullable<typeof wraps>['from'][number]): WireWrap => ({
            purpose: wrap.purpose as WireWrap['purpose'], space: wrap.clusterId, counter: wrap.counter, kid: wrap.keyId, blob: Buffer.from(wrap.ciphertext).toString('base64url'),
        });
        const answer = await options.masker.epochReseal({
            workspace: job.projectId, space: job.clusterId, family: page.memoryId, namespace: page.tier3Ns, currentEpoch: wraps.currentEpoch,
            from: wraps.from.map(wire), to: wraps.to.map(wire), dictionary: sealed.dictionary, values: sealed.values,
        }, signal);
        // The same columns but the epoch, or the masker lost something: nothing else it answered is written, as a route holds its first answer (SealedMaterialSchema).
        const same = answer.epoch === wraps.currentEpoch && answer.dictionary.length === sealed.dictionary.length && answer.values.length === sealed.values.length
            && answer.values.every((value, index) => value.id === sealed.values[index]?.id);
        if (!same) throw new MaskerUnavailable();
        return { epoch: answer.epoch, dictionary: answer.dictionary, values: answer.values, redactedLarge: sealed.redactedLarge };
    }

    /**
     * A stage of a document's version: its project as the claim read it, then the stage's own attempt (services/core/src/ingest/document/),
     * and what it came to, under its lease: its success by its commit's fence, in the stage's own transaction under the write gate
     * (documentStages.ts, runStage), a refusal that lasts, or a failure, tried again or ended. What its line alone says is put in `alone`.
     */
    async function attempt(job: ClaimedStageJob, signal: AbortSignal, endsAt: number, alone: LineAlone): Promise<JobEnded> {
        const gone = abandonedAtClaim(job);
        if (gone !== null) return finish(job, gone);
        // A Space marked deleted since the write: its stage refused before any call that would hand its text out, as its commit would refuse it.
        if (!job.spaceLive) return finish(job, { state: 'refused', outcome: { reason: 'space_not_found' } } as IngestJobFinishUnhonoured);
        const db = database.forRequest(signal);
        // Every model call and every embeddings request of the stage carries its project, as a gateway in front of the model wants it
        // (packages/model-client, ProjectRef): its id and the incarnation it was admitted under, both in the job's row. And every one
        // is the attempt's, held to one rule (services/core/src/model/workCalls.ts): none starts after the attempt's first failure, a
        // stop or a configuration aborts the ones in flight, and the attempt ends with the most binding of them all.
        const project: ProjectRef = { id: job.projectId, incarnation: job.projectIncarnationId };
        const calls = new WorkCalls('job', { signal });
        // Every model call of the stage its attempt's: its signals, its failure told to the attempt, the most binding of all ending it,
        // and the time the attempt has left where its own budget is shorter, so that no answer the deadline has time for is cut, on a
        // slower model, by a budget fixed for a faster one, every attempt alike. One whose caller goes on past its failure, a part of a third
        // stage's sections (sectionParts.ts), has the budget its caller gives, and is told of the attempt only where it binds its other calls.
        const generating = {
            completeJson: async (call: Parameters<JsonCompletion['completeJson']>[0]) => {
                const goesOn = call.callerGoesOn === true;
                try {
                    return await calls.made(() => model.completeJson({
                        ...call, timeoutMs: goesOn ? call.timeoutMs : Math.max(call.timeoutMs ?? 0, timeLeftMs(endsAt, timerNow())), project, signal: calls.signal, closed: calls.closed,
                    }));
                } catch (error) {
                    if (error instanceof ModelCallFailure && !(goesOn && calls.absorbs(error))) calls.fail(error);
                    throw error;
                }
            },
        };
        // Each stage's vectors under the caller of what they are of: a first stage's passages; a third stage's records. A second stage
        // embeds nothing.
        const embed = (caller: string) => (texts: readonly string[]) => embedder.embedTexts(texts, job.projectId, caller, { calls, project });
        const later = { db, model: generating, masker: options.masker, project, signal, now: at };
        const third = {
            ...later, embedRecords: embed('RecordEmbedding'), leftMs: (share: number) => timeLeftMs(endsAt - deadlineMs * share, timerNow()),
            pause: (ms: number, ended: AbortSignal) => pausedFor(ms, AbortSignal.any([signal, ended])), leadMs: options.models.requests.cacheBreakpoints ? PART_LEAD_MS : 0,
        };
        try {
            const staged = stagedJob(job, options.changeOwners);
            const outcome = staged.stage === 1
                ? await runStageOne({
                    db,
                    embed: embed('PassageEmbedding'),
                    reseal: (page) => resealed(job, page, signal),
                    readTypeMap: (ids) => readTypeMap(db, job.projectId, ids),
                    now: at,
                }, staged)
                : staged.stage === 2 ? await runStageTwo(later, staged)
                    : await runStageThree(third, staged);
            if (outcome.kind === 'refused') return await finish(job, { state: 'refused', outcome: outcome.outcome } as IngestJobFinishUnhonoured);
            if (outcome.kind === 'committed' && outcome.unread !== undefined) {
                const { failure, ...left } = outcome.unread;
                Object.assign(alone, left, failure === null ? {} : { provider: providerFields(failure) });
            }
            // Ended in the stage's transaction, by its fence: what it wrote, or nothing and why.
            const written = outcome.kind === 'committed' ? { written: outcome.written, ...(outcome.redactedLarge === undefined ? {} : { redactedLarge: outcome.redactedLarge }),
                ...(outcome.recordsDropped === undefined ? {} : { recordsDropped: outcome.recordsDropped }), ...(outcome.pagesRefused === undefined ? {} : { pagesRefused: outcome.pagesRefused }) }
                : outcome.kind === 'left' ? { written: 0, unchanged: 'older_version' as const } : { written: 0 };
            return { jobId: job.jobId, attempt: job.attempt, state: 'succeeded', outcome: written };
        } catch (error) {
            // The attempt's most binding failure among its calls', whichever rejected first (WorkCalls).
            const binding = calls.failure ?? error;
            if (binding instanceof ModelCallFailure && !(signal.reason instanceof WorkerClosing)) alone.provider = providerFields(binding);
            return failed(job, binding, signal, calls);
        }
    }

    /** A wait on the worker's timer, cut by `signal`, whose reason it rejects with. */
    function pausedFor(ms: number, signal: AbortSignal): Promise<void> {
        return new Promise((resolve, reject) => {
            if (signal.aborted) return reject(signal.reason);
            const cut = () => {
                disarm();
                reject(signal.reason);
            };
            const disarm = timer(ms, () => {
                signal.removeEventListener('abort', cut);
                resolve();
            });
            signal.addEventListener('abort', cut, { once: true });
        });
    }

    /** What an attempt that `error` ended comes to, the most binding failure of its `calls` where one came to any: its job's end, or its being put back to wait. */
    async function failed(job: ClaimedStageJob, error: unknown, signal: AbortSignal, calls: WorkCalls): Promise<JobEnded> {
        if (error instanceof IngestJobFenced) {
            // The stage's commit rolled back. Still held by this lease, the job's project is another incarnation now.
            if (await holdsIngestJob(database.db, job)) return finish(job, abandonedAtCommit());
            return { jobId: job.jobId, attempt: job.attempt, state: 'lease_lost' };
        }
        if (signal.aborted && signal.reason instanceof WorkerClosing) {
            // Handed back by the close's one statement; else, passed over while a transaction of its own held it, now that it has ended.
            const back = (await signal.reason.handedBack).has(job.leaseId) || (await releaseIngestJobs(database.db, [job], at())).has(job.leaseId);
            return { jobId: job.jobId, attempt: job.attempt, state: back ? 'released' : 'lease_lost' };
        }
        // The job's deadline decides only where no call of the job came to a failure of its own: one that did -- a refusal that
        // lasts, a quota --, before the deadline overtook the calls the job then waited for, is the attempt's, as it would be had
        // the job not waited for them.
        const deadline = signal.aborted && signal.reason instanceof JobDeadlineExceeded && !(error instanceof ModelCallFailure);
        if (!deadline && error instanceof ModelCallDeferred) return deferred(job, error, calls.deferralUnsaid);
        if (!deadline && maskerBusy(error)) return putBack(job, pauseMs(INGEST_JOB_RETRY_PAUSES_MS[0]!, job.busyDeferrals), failureOf(error), deferBusyIngestJob, 'deferred');
        const outcome = deadline ? deadlineExceeded() : failureOf(error);
        // A later stage none of whose calls the provider took has paid for nothing, and its write was answered long since: it waits for the provider as it waits for a
        // quota, its attempt not counted, within its horizon; where its own text may be why, within INGEST_JOB_DOUBTFUL_DEFERRALS besides. An attempt that may have paid
        // for a call counts, so that a provider that answers some calls and refuses others is paid for no more attempts than a job has; and so does a first stage's,
        // whose end whoever wrote waits for.
        const untaken = job.stage !== 1 && !calls.taken && error instanceof ModelCallRetryable;
        const waits = job.deferrals - job.busyDeferrals;
        const counted = !(untaken && (error.away || waits < INGEST_JOB_DOUBTFUL_DEFERRALS));
        if (counted && ((!deadline && lasting(error)) || job.attempt >= INGEST_JOB_ATTEMPTS)) return finish(job, { state: 'failed', outcome });
        // The pause before the job is tried again, or the wait an answer behind the failure said when it is longer, whole: a call the
        // client ended at once, its wait past what it waits inside one, has its job back no sooner than that wait.
        const pause = untaken ? awayPauseMs(waits, random()) : INGEST_JOB_RETRY_PAUSES_MS[Math.min(job.attempt, INGEST_JOB_RETRY_PAUSES_MS.length) - 1]!;
        const waitMs = Math.max(pause, answeredWaitMs(error) ?? 0);
        return counted ? putBack(job, waitMs, outcome, retryIngestJob, 'retried') : putBack(job, waitMs, outcome, deferIngestJob, 'deferred');
    }

    /**
     * A model call refused for a while: the job back in the queue, its attempt not counted, available once the answer's wait has passed,
     * whole, INGEST_JOB_DEFERRAL_LEAST_MS at least; where it, or another deferral of the attempt's calls, said none (`unsaid`,
     * WorkCalls.deferralUnsaid), after its deferrals' doubling pause so far, a busy masker's left out (pauseMs). Within the horizon.
     */
    async function deferred(job: ClaimedStageJob, error: unknown, unsaid: boolean): Promise<JobEnded> {
        const answered = answeredWaitMs(error);
        const pause = answered === null || unsaid ? pauseMs(INGEST_JOB_DEFERRAL_PAUSE_MS, job.deferrals - job.busyDeferrals) : 0;
        const waitMs = Math.max(answered ?? 0, pause, INGEST_JOB_DEFERRAL_LEAST_MS);
        return putBack(job, waitMs, failureOf(error), deferIngestJob, 'deferred');
    }

    /**
     * The job put back to wait `waitMs`, whole, by `put` -- a retry, its attempt counted, or a deferral, not --, its outcome `outcome`;
     * or ended, failed, when the wait would carry it past its horizon: in `put`'s own statement, on the database's clock, or here, in the
     * finish's one statement, for a wait longer than the horizon, which never reaches the database nor makes a row's date.
     */
    async function putBack(
        job: ClaimedStageJob, waitMs: number, outcome: z.infer<typeof FailedOutcome>, put: typeof retryIngestJob, waiting: 'retried' | 'deferred',
    ): Promise<JobEnded> {
        const from = now();
        const pastHorizon = waitPastHorizon(from + waitMs);
        if (waitMs > horizonMs) return finish(job, { state: 'failed', outcome: pastHorizon });
        const wait = { at: new Date(from), waitMs, horizonMs, pastHorizon };
        // A first stage ended so, past its horizon, ends with it the pages it leaves (documentStages.ts, waitFirstStage).
        const wrote = job.stage === 1 ? await waitFirstStage(database.db, job, wait, put) : await put(database.db, job, wait);
        if (wrote === 'failed') return { jobId: job.jobId, attempt: job.attempt, state: 'failed', outcome: pastHorizon };
        return { jobId: job.jobId, attempt: job.attempt, state: wrote === 'queued' ? waiting : 'lease_lost', outcome };
    }

    return Object.freeze({
        async start(): Promise<void> {
            if (listening !== null || closing) throw new Error('a worker starts once');
            recoveryDueAt = now() + sweepIntervalMs;
            recoveredOn = timerNow();
            const onListen = () => {
                wake();
                logger?.process(listened ? 'NOTICE' : 'INFO', 'queue_listening', { resumed: listened });
                listened = true;
            };
            listening = await database.listen(INGEST_JOBS_CHANNEL, { onNotify: wake, onListen });
            wake();
        },
        async close(closeOptions: { readonly drainMs?: number } = {}): Promise<void> {
            closing = true;
            disarm();
            firesAt = null;
            // One drain for the pass in flight and the jobs: a claim the network holds keeps no close waiting past it.
            let disarmDrain: () => void = () => {};
            const drained = new Promise<void>((resolve) => { disarmDrain = timer(closeOptions.drainMs ?? INGEST_WORKER_DRAIN_MS, resolve); });
            await listening?.stop();
            await Promise.race([passing ?? Promise.resolve(), drained]);
            const all = [...inFlight.values()];
            if (all.length > 0) await Promise.race([Promise.all(all.map((each) => each.done)), drained]);
            disarmDrain();
            if (all.length > 0) {
                // Every job still held handed back by one statement, on a connection of its own: a pool whose every connection waits on a
                // lock keeps none of them back.
                const leases = [...inFlight.values()].map((each) => each.lease);
                const handedBack = database.aside((db) => releaseIngestJobs(db, leases, at())).catch(() => new Set<string>());
                for (const each of inFlight.values()) each.controller.abort(new WorkerClosing(handedBack));
                let disarmRelease: () => void = () => {};
                const released = new Promise<void>((resolve) => { disarmRelease = timer(INGEST_WORKER_RELEASE_MS, resolve); });
                await Promise.race([Promise.all(all.map((each) => each.done)), released]);
                disarmRelease();
            }
        },
    });
}
