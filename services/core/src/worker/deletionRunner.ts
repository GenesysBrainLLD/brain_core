// The runner of the deletions, in the worker's process: each end user marked deleted has what she wrote deleted, then
// her row, each Space marked deleted its rows, and each project marked deleted its Spaces and then its own rows, in steps
// (repositories/deletions.ts), each a transaction on the worker's pool under its statement bound, a document or INGEST_QUEUE_BATCH rows of one
// table at most, each once DELETION_KEPT_MS has passed since its mark, END_USER_KEPT_MS an end user's; a Space's names no live Space holds
// too, each kept by the masker before its last value goes while a text keys it, and let go once none does. The marks are what it works from:
// woken by its channel at a deletion's commit, at its start and by its one timer at the next mark due, it deletes what is due; a mark whose step
// fails is put off on its row until its pause has passed, doubling at each failure in a row. While a name is kept, it looks every DELETION_KEPT_MS.
// And each project's day's batch of the identities a deletion found born of what it took, once it falls due (identityRetirement.ts).

import type { DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { deletedRow, DELETION_KEPT_MS, earliestDue, failureOf, nextDeletionDue, purgeEndUserStep, purgeProjectStep, purgeSpaceStep, PurgeStepFailure, putOffPurge } from '../repositories/deletions.ts';
import { DELETIONS_CHANNEL } from '../repositories/stepAsks.ts';
import { checkKept, owedKeptCheck, putOffKeptCheck, type KeepNames } from '../repositories/erasureMaterial.ts';
import { owedRetirement, putOffRetirement, retireBatch, type RetirementMasker } from '../repositories/identityRetirement.ts';
import { DEADLINE_GRACE_MS, LONGEST_DEADLINE_MS, REQUEST_LIFE_MS } from '../http/server.ts';
import type { MaskerChannel } from '../masker/channel.ts';
import { ERASURE_CALL_MS, ERASURE_PAUSE_MS } from './erasureRunner.ts';
import { IDENTITY_LEASE_MS } from './identityRunner.ts';
import { INGEST_JOB_LEASE_MARGIN_MS, INGEST_QUEUE_BATCH } from './ingestWorker.ts';
import { createSchedule, pauseAfter } from './schedule.ts';
import type { CoreLogger } from '../log/coreLogger.ts';
import { codeClassOf, errorNameOf, failureFields } from '../log/fields.ts';
import { failureCode } from '../repositories/postgresError.ts';

/** The pause after a mark's step failed, or a pass: the erasure's (erasureRunner.ts), its first, doubling at each failure in a row up to its last. */
const DELETION_PAUSE_MS = ERASURE_PAUSE_MS;

/**
 * How long an end user marked deleted keeps what she wrote: her mark is stamped at its request's start and read from its commit on, a request's
 * life later at the most, and one that read her row before that commit writes in her name until its own end, as late as the longest deadline a
 * route gives, by any replica's clock; a purge before it would leave what that one wrote, with no row that names her to find it by.
 */
export const END_USER_KEPT_MS = REQUEST_LIFE_MS + LONGEST_DEADLINE_MS + DEADLINE_GRACE_MS + INGEST_JOB_LEASE_MARGIN_MS;

/** How long a call to the masker lasts at the most, a tell's that a pass's deletions committed or a purge's of its names: the erasure's (erasureRunner.ts). */
const MASKER_MS = ERASURE_CALL_MS;

/**
 * How long after a tell of a project the next one waits: a slice's lease. A tell puts down the slice of its identity step in flight, and an app
 * that deletes its end users one after another, each purged at an instant of its own, would put down every one.
 */
export const TOLD_AGAIN_MS = IDENTITY_LEASE_MS;

export type DeletionRunnerOptions = {
    /** The worker's own pool: its listening, and every step; closed by its caller, after the runner. */
    readonly database: DatabaseHandle;
    /** The masker's forgetting, told of each project an end user's documents went from; and its keeping of the names a Space held last, in parts. */
    readonly masker: Pick<MaskerChannel, 'erasureForget' | 'erasureKeep' | 'erasureKeepPart'> & RetirementMasker;
    /** Epoch milliseconds: the instant a mark is due against and an identity step is asked at. `Date.now` unless given. */
    readonly now?: () => number;
    /** The worker's lines: a step put off writes one (work_put_off), nothing of its mark. */
    readonly logger?: CoreLogger;
    /** How long a call to the masker lasts at the most: MASKER_MS unless given (a lesson's). */
    readonly maskerMs?: number;
};

export type DeletionRunner = {
    /** Listens on the deletions' channel, and deletes what the marks hold. */
    start(): Promise<void>;
    /** Every end user, Space and project due deleted with its rows, a step at a time, and the timer armed for the next due: how many of their own rows it deleted. */
    pass(): Promise<number>;
    /** Stops listening and its timer, and ends the pass in flight. */
    close(): Promise<void>;
};

export function createDeletionRunner(options: DeletionRunnerOptions): DeletionRunner {
    const { database, masker } = options;
    const db = database.db;
    const now = options.now ?? Date.now;
    const ended = new AbortController();
    // The projects an end user's documents went from, or whose batch retired an identity, the masker is to be told of; and, of each told, until when it is not told again.
    const emptied = new Set<string>();
    const quiet = new Map<string, number>();

    const maskerMs = options.maskerMs ?? MASKER_MS;
    /** The signal of a call to the masker: its time out, or the runner's end. */
    const asking = (): AbortSignal => AbortSignal.any([ended.signal, AbortSignal.timeout(maskerMs)]);
    /** A batch's calls of the masker, each ended at its own time out or at the runner's end, as a person's erasure bounds each (erasureRunner.ts, bounded). */
    const within = (signal: AbortSignal): AbortSignal => AbortSignal.any([signal, AbortSignal.timeout(maskerMs)]);
    const retiring: RetirementMasker = {
        erasureHandles: (request, signal) => masker.erasureHandles(request, within(signal), undefined, maskerMs),
        identityClasses: (request, signal) => masker.identityClasses(request, within(signal), undefined, maskerMs),
        identityStage: (request, signal) => masker.identityStage(request, within(signal), undefined, maskerMs),
        identityArchives: (request, signal) => masker.identityArchives(request, within(signal), undefined, maskerMs),
    };

    const keep: KeepNames = {
        part: (request) => masker.erasureKeepPart(request, asking(), undefined, maskerMs),
        kept: (request) => masker.erasureKeep(request, asking(), undefined, maskerMs),
    };
    const endUserStep = (at: number) => purgeEndUserStep(db, at, INGEST_QUEUE_BATCH, END_USER_KEPT_MS);
    const spaceStep = (at: number) => purgeSpaceStep(db, at, INGEST_QUEUE_BATCH, keep);
    const projectStep = (at: number) => purgeProjectStep(db, at, INGEST_QUEUE_BATCH);

    /**
     * The masker told of each project an end user's documents went from, once for all that went since its last tell, TOLD_AGAIN_MS after that one:
     * no cache of it keeps a span of them longer. One that fails, or is owed at the runner's end, is no failure: a session it keeps ends at its idle end.
     */
    async function tell(): Promise<void> {
        for (const [workspace, until] of quiet) if (until <= now()) quiet.delete(workspace);
        for (const workspace of [...emptied].filter((one) => !quiet.has(one))) {
            emptied.delete(workspace);
            quiet.set(workspace, now() + TOLD_AGAIN_MS);
            await masker.erasureForget({ workspace }, asking(), undefined, maskerMs).catch(() => undefined);
        }
    }

    /** The next instant a mark is due, a tell, or, while a name is kept, a look at what deletions owe it, DELETION_KEPT_MS on: what a Space's deletion leaves waits as long. */
    async function nextDue(): Promise<number | null> {
        const marks = await nextDeletionDue(db, END_USER_KEPT_MS);
        const due = [earliestDue(marks), marks.kept ? now() + DELETION_KEPT_MS : null].reduce<number | null>((next, at) => (at === null ? next : Math.min(next ?? Infinity, at)), null);
        return [...emptied].reduce<number | null>((next, workspace) => Math.min(next ?? Infinity, quiet.get(workspace) ?? now()), due);
    }

    /**
     * Each project owed a check of the canonicals it keeps, once a pass and in their order, a call's at a time (erasureMaterial.ts, checkKept), as of the
     * deletions counted when it is taken, so that one counted meanwhile is the next pass's; a check that fails put off on its project's row for its pause,
     * doubling at each failure in a row, said in a line, and the next project's taken.
     */
    async function check(closed: () => boolean): Promise<void> {
        for (let owed = await owedKeptCheck(db, '', now()); owed !== null && !closed(); owed = await owedKeptCheck(db, owed.projectId, now())) {
            try {
                while (!closed() && (await checkKept(db, keep, owed)).checked > 0);
            } catch (error) {
                if (closed()) return;
                const pauseMs = pauseAfter(DELETION_PAUSE_MS, owed.attempts + 1);
                await putOffKeptCheck(db, owed.projectId, now() + pauseMs);
                options.logger?.process('WARNING', 'work_put_off', {
                    work: 'kept_names', reason: failureOf(error, failureCode(error)), codeClass: codeClassOf(failureCode(error)), attempts: owed.attempts + 1, pauseMs,
                });
            }
        }
    }

    /**
     * Each project whose batch of identities is due, once a pass and in their order (identityRetirement.ts, retireBatch), the masker told of one a
     * part of which retired any, a later part's failure aside; one that fails put off on its project's row for its pause, doubling at each failure
     * in a row, said in a line, and the next taken.
     */
    async function retire(closed: () => boolean): Promise<void> {
        for (let owed = await owedRetirement(db, '', new Date(now())); owed !== null && !closed(); owed = await owedRetirement(db, owed.projectId, new Date(now()))) {
            try {
                await retireBatch(db, retiring, owed, new Date(now()), ended.signal, () => emptied.add(owed.projectId));
            } catch (error) {
                if (closed()) return;
                const pauseMs = pauseAfter(DELETION_PAUSE_MS, owed.attempts + 1);
                await putOffRetirement(db, owed.projectId, new Date(now() + pauseMs));
                options.logger?.process('WARNING', 'work_put_off', {
                    work: 'retiring_identities', reason: failureOf(error, failureCode(error)), codeClass: codeClassOf(failureCode(error)), attempts: owed.attempts + 1, pauseMs,
                });
            }
        }
    }

    /**
     * Every end user's step, every Space's and every project's due, a mark whose step fails put off for its pause, so that none holds up the others;
     * then the checks of the names kept, where one is owed, the batches of identities due, and the tells due. The kinds due are read first, in the one
     * statement the timer reads: a kind none of whose marks is due is not claimed, nor a check none of whose names is owed one, nor a batch not due.
     */
    async function passOnce(closed: () => boolean): Promise<number> {
        let purged = 0;
        const due = await nextDeletionDue(db, END_USER_KEPT_MS);
        for (const [step, at] of [[endUserStep, due.endUsers], [spaceStep, due.spaces], [projectStep, due.projects]] as const) {
            if (at === null || at > now()) continue;
            while (!closed()) {
                try {
                    const done = await step(now());
                    if (done === null) break;
                    if (deletedRow(done)) purged += 1;
                    if (step === endUserStep && done.deleted === 'documents') emptied.add(done.projectId);
                } catch (error) {
                    if (!(error instanceof PurgeStepFailure)) throw error;
                    // A step the runner's own end stopped, its call to the masker aborted, is no failure of its mark: the next runner takes it at once.
                    if (closed()) break;
                    const pauseMs = pauseAfter(DELETION_PAUSE_MS, error.attempts + 1);
                    await putOffPurge(db, error, now() + pauseMs);
                    options.logger?.process('WARNING', 'work_put_off', {
                        work: error.mark.endUserId !== null ? 'end_user_deletion' : error.mark.spaceId === null ? 'project_deletion' : 'space_deletion', reason: error.failure,
                        codeClass: codeClassOf(failureCode(error)),
                        attempts: error.attempts + 1, pauseMs,
                    });
                }
            }
        }
        if (due.owed) await check(closed);
        if (due.retiring !== null && due.retiring <= now()) await retire(closed);
        await tell();
        return purged;
    }

    return createSchedule({
        database, channel: DELETIONS_CHANNEL, now, pause: DELETION_PAUSE_MS, passOnce, nextDue, onClose: () => ended.abort(),
        failed: (error, failedPasses, pauseMs) => options.logger?.process('WARNING', 'work_pass_failed', { work: 'deletions', ...failureFields(errorNameOf(error), failureCode(error)), failedPasses, pauseMs }),
    });
}
