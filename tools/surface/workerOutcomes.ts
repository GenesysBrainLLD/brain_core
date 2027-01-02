// The worker's outcomes the gate holds the job's schema to (tools/surface/rules.ts, checkJob and checkOutcome): the code's closed
// sets, read from the code, and an outcome of each branch the worker and the stages' writer write, made by the functions they write
// it with -- `failureOf`, `deadlineExceeded`, `waitPastHorizon`, LEASE_EXPIRED, `abandonedAtClaim`, `abandonedAtCommit`, STAGE_ENDS
// (services/core/src/repositories/documentStages.ts), `rejectionOutcome` (services/core/src/ingest/contract.ts), `besideIt`
// (services/core/src/ingest/document/stageOne.ts), a StageRefused's reason --, so that the gate validates what the worker writes and not a copy of it; each negative case, an outcome no branch writes,
// is held refused. The closed sets are the queue's (services/core/src/schema/ingest-queue.ts); REJECTION_STATUS, which the type makes
// total, with the stages' writer's own refusals (STAGE_ENDS); and the surface's ABANDON_REASONS, which is the worker's type, so that
// the compiler holds the worker to the declaration. Every row of the job's table is written through the queue's repository, which
// holds each outcome to its state's schema before it writes it (services/core/src/repositories/ingestJobs.ts, declaredOutcome): the
// type, then the row.

import { ABANDON_REASONS } from '../../packages/surface/src/index.ts';
import { REJECTION_STATUS, rejectionOutcome } from '../../services/core/src/ingest/contract.ts';
import { besideIt } from '../../services/core/src/ingest/document/stageOne.ts';
import { STAGE_ENDS, StageRefused, VERSION_INCOMPLETE } from '../../services/core/src/repositories/documentStages.ts';
import { LEASE_EXPIRED } from '../../services/core/src/repositories/ingestJobs.ts';
import { INGEST_JOB_ATTEMPTS, INGEST_JOB_FINISHED_STATES, INGEST_JOB_PENDING_STATES } from '../../services/core/src/schema/ingest-queue.ts';
import {
    abandonedAtClaim, abandonedAtCommit, deadlineExceeded, failureOf, waitPastHorizon, type Abandoned,
} from '../../services/core/src/worker/ingestWorker.ts';
import type { Json } from './jsonSchema.ts';
import type { WorkerOutcomes } from './rules.ts';

const WORKER = 'services/core/src/worker/ingestWorker.ts';
const STAGES = 'services/core/src/repositories/documentStages.ts';
const STAGE_ONE = 'services/core/src/ingest/document/stageOne.ts';
const MEMORY_ID = '0f1e2d3c4b5a69788796a5b4c3d2e1f0';
/** The incarnation a job was admitted under, and another, the project's after a replacement. */
const INCARNATION = '8f6b0c3e-3d1a-4c55-9a40-1b2c3d4e5f60';
const ANOTHER_INCARNATION = '1e2f3a4b-5c6d-4e7f-8a9b-0c1d2e3f4a5b';
/** The worker's instant a job's wait past its horizon is counted from. */
const WAITED_FROM = Date.parse('2026-10-20T10:00:00.000Z');

/**
 * A stage the write gate refused at its commit, as the stage ends it and the worker writes it: its StageRefused's reason
 * (services/core/src/ingest/document/stageOne.ts, stageTwo.ts, stageThree.ts, `{ reason: error.reason }`).
 */
const stageRefusal = (id: string, reason: ConstructorParameters<typeof StageRefused>[0]) =>
    ({ id, state: 'refused', site: `${STAGES}, StageTransaction.gate and StageRefused`, outcome: { reason: new StageRefused(reason).reason } as Json });

/** A failure as the worker writes it, by `failureOf`: an error of `name`, with its `code` when it carries one. */
const failure = (id: string, name: string, code?: string) => {
    const error = Object.assign(new Error('a message the outcome never holds'), { name, ...(code === undefined ? {} : { code }) });
    return { id, state: 'failed', site: `${WORKER}, failureOf`, outcome: failureOf(error) as Json };
};

/** An abandonment as the worker writes it, by `abandonedAtClaim` or `abandonedAtCommit`. */
const abandonment = (id: string, site: string, finish: Abandoned | null) => {
    if (finish === null) throw new Error(`${id}: the worker abandons no such job`);
    return { id, state: finish.state, site, outcome: finish.outcome as Json };
};

export const WORKER_OUTCOMES: WorkerOutcomes = {
    closedSets: {
        // A page held for its version's stages is answered queued (services/core/src/repositories/ingestJobs.ts, publicJobState): the
        // surface's pending states are the queue's others.
        pendingStates: INGEST_JOB_PENDING_STATES.filter((state) => state !== 'held'),
        finishedStates: [...INGEST_JOB_FINISHED_STATES],
        maxAttempts: INGEST_JOB_ATTEMPTS,
        abandonReasons: [...ABANDON_REASONS],
        // Every reason of an IngestRejection, and the stages' writer's own: a page masked before an erasure or before a veto, or under a
        // profile weaker than its project's, a version's publication changed.
        refusalReasons: [...Object.keys(REJECTION_STATUS), STAGE_ENDS.erased.reason, STAGE_ENDS.vetoed.reason, STAGE_ENDS.weaker.reason, STAGE_ENDS.publicationChanged.reason].sort(),
    },
    branches: [
        abandonment('abandoned-project-gone', `${WORKER}, abandonedAtClaim`, abandonedAtClaim({ project: null, projectIncarnationId: INCARNATION })),
        abandonment('abandoned-project-replaced-at-claim', `${WORKER}, abandonedAtClaim`,
            abandonedAtClaim({ project: { incarnationId: ANOTHER_INCARNATION }, projectIncarnationId: INCARNATION })),
        abandonment('abandoned-project-replaced-at-commit', `${WORKER}, abandonedAtCommit`, abandonedAtCommit()),
        // A page its contract refuses as the first stage reads it -- a bound tightened since its receipt --, by its rejection
        // (services/core/src/ingest/contract.ts, rejectionOutcome); the other pages of a version sent whole, refused with it, by no place in
        // a body that is not theirs; and the stage, where no page of it was taken.
        { id: 'refused-invalid-request', state: 'refused', site: `${STAGE_ONE}, compose and rejectionOutcome`, outcome: rejectionOutcome({ reason: 'invalid_request', issues: [
            { path: '/source/content', code: 'too_small', message: 'String must contain at least 1 character(s)' },
            { path: '/source/memoryId', code: 'invalid_string', message: 'a memory id is 32 lowercase hex' },
        ] }) as Json },
        { id: 'refused-unsupported-field', state: 'refused', site: `${STAGE_ONE}, compose and rejectionOutcome`, outcome: rejectionOutcome({ reason: 'unsupported_field', field: 'source.hints' }) as Json },
        { id: 'refused-with-its-version', state: 'refused', site: `${STAGE_ONE}, compose and besideIt`, outcome: besideIt({ reason: 'unsupported_field', field: 'source.hints' }) as Json },
        // The write gate at a stage's commit.
        stageRefusal('refused-operation-not-permitted', 'operation_not_permitted'),
        stageRefusal('refused-project-not-found', 'project_not_found'),
        stageRefusal('refused-not-a-member', 'not_a_member'),
        stageRefusal('refused-project-not-active', 'project_not_active'),
        stageRefusal('refused-project-frozen', 'project_frozen'),
        stageRefusal('refused-space-not-found', 'space_not_found'),
        stageRefusal('refused-space-rekeying', 'space_rekeying'),
        stageRefusal('refused-credential-revoked', 'credential_revoked'),
        failure('failed-lasting-with-code', 'StageStoreFailure', '23514'),
        failure('failed-lasting-without-code', 'ModelCallRefused'),
        { id: 'failed-deadline-on-the-last-attempt', state: 'failed', site: `${WORKER}, deadlineExceeded`, outcome: deadlineExceeded() as Json },
        // A wait an answer said that would carry the job past its horizon: eight days, with its date; 1e16 ms, a date no Date holds, with none.
        { id: 'failed-wait-past-horizon', state: 'failed', site: `${WORKER}, waitPastHorizon`, outcome: waitPastHorizon(WAITED_FROM + 8 * 86_400_000) as Json },
        { id: 'failed-wait-past-horizon-no-date', state: 'failed', site: `${WORKER}, waitPastHorizon`, outcome: waitPastHorizon(WAITED_FROM + 1e16) as Json },
        { id: 'failed-lease-expired', state: 'failed', site: 'services/core/src/repositories/ingestJobs.ts, LEASE_EXPIRED', outcome: { ...LEASE_EXPIRED } },
        // A page held for a version that never completed: past its document's horizon, or its document erased.
        { id: 'failed-version-incomplete', state: 'failed', site: `${STAGES}, endHeldPastHorizon (storeErasure.ts, eraseDocument)`, outcome: { ...VERSION_INCOMPLETE } },
        // A stage of a document's version, ended in its own transaction by the stages' writer: committed, the rows it wrote; its
        // transition refused by the guard, or the stage ended before any transition -- a newer version took its document, a stage out of
        // its turn, its document gone --, older_version; its stage done by a try before it, nothing written.
        { id: 'succeeded-written', state: 'succeeded', site: `${STAGES}, runStage`, outcome: STAGE_ENDS.written(3) },
        // A third stage that dropped records its model answered -- one citing no passage of its section, among the others -- counts them.
        { id: 'succeeded-records-dropped', state: 'succeeded', site: `${STAGES}, runStage`, outcome: STAGE_ENDS.dropped(3, 2) },
        { id: 'succeeded-stage-left', state: 'succeeded', site: `${STAGES}, runStage and endStageUnwritten`, outcome: STAGE_ENDS.left },
        { id: 'succeeded-stage-done', state: 'succeeded', site: `${STAGES}, runStage and endStageUnwritten`, outcome: STAGE_ENDS.done },
        { id: 'succeeded-records-taken', state: 'succeeded', site: `${STAGES}, runStage`, outcome: STAGE_ENDS.taken },
        // A page a first stage read, ended by it: taken, its passages written, and the values past 1,024 bytes its masker redacted
        // counted; an older write of its page, or a page outside the version's set, older_version; a write that
        // named another list of pages than its version was received with; and one masked before an erasure that has committed since, refused.
        { id: 'succeeded-page-taken', state: 'succeeded', site: `${STAGES}, StageTransaction.finishPages`, outcome: STAGE_ENDS.written(2) },
        { id: 'succeeded-redacted-large', state: 'succeeded', site: `${STAGES}, StageTransaction.finishPages and countingRedacted`, outcome: { ...STAGE_ENDS.written(1), redactedLarge: 2 } },
        // A first stage that committed and ended pages it read refused -- masked before an erasure, by their contract, or by their own
        // writer's credential at its commit --, counted (runStage, pagesRefused).
        { id: 'succeeded-pages-refused', state: 'succeeded', site: `${STAGES}, runStage and StageTransaction.finishPages`, outcome: { ...STAGE_ENDS.written(2), pagesRefused: 1 } },
        { id: 'succeeded-page-superseded', state: 'succeeded', site: `${STAGES}, StageTransaction.finishPages`, outcome: STAGE_ENDS.left },
        { id: 'succeeded-page-another-list', state: 'succeeded', site: `${STAGES}, StageTransaction.finishPages`, outcome: STAGE_ENDS.anotherList },
        { id: 'refused-page-masked-before-an-erasure', state: 'refused', site: `${STAGES}, StageTransaction.finishPages`, outcome: STAGE_ENDS.erased },
        // A first stage every page of which was masked before an erasure, which brings nothing (services/core/src/ingest/document/
        // stageOne.ts): the worker ends it refused with the stage's reason, `{ reason }` of what the stage came to.
        { id: 'refused-stage-masked-before-an-erasure', state: 'refused', site: `${WORKER}, attempt`, outcome: { reason: STAGE_ENDS.erased.reason } },
        // A page masked before a veto that names one of its identities, refused alone at its first stage, the client's to send again
        // (stageOne.ts, compose); and the stage, where every page of it was.
        { id: 'refused-page-masked-before-a-veto', state: 'refused', site: `${STAGE_ONE}, compose`, outcome: STAGE_ENDS.vetoed },
        { id: 'refused-stage-masked-before-a-veto', state: 'refused', site: `${WORKER}, attempt`, outcome: { reason: STAGE_ENDS.vetoed.reason } },
        { id: 'refused-page-masked-under-a-weaker-profile', state: 'refused', site: `${STAGE_ONE}, compose`, outcome: STAGE_ENDS.weaker },
        { id: 'refused-stage-masked-under-a-weaker-profile', state: 'refused', site: `${WORKER}, attempt`, outcome: { reason: STAGE_ENDS.weaker.reason } },
        // A version that asks another publication than its document's committed one, or two (stageOne.ts): each page it would take, and its stage;
        // and a page's write under a refused one, asking another than the version (compose).
        { id: 'refused-page-publication-changed', state: 'refused', site: `${STAGES}, finishStagePages`, outcome: STAGE_ENDS.publicationChanged },
        { id: 'refused-stage-publication-changed', state: 'refused', site: `${WORKER}, attempt`, outcome: { reason: STAGE_ENDS.publicationChanged.reason } },
        // A stage's failure, the worker's: what it read kept moving under it past its restarts, or its database refused it.
        failure('failed-stage-kept-moving', 'StageKeptMoving'),
        failure('failed-stage-store-failure', 'StageStoreFailure', 'GB011'),
    ],
    negative: [
        { id: 'issues-instead-of-paths', state: 'refused', outcome: { reason: 'invalid_request', issues: [{ code: 'too_small', path: '/source/content' }] }, why: 'the worker writes paths, never issues' },
        { id: 'reason-that-does-not-exist', state: 'refused', outcome: { reason: 'not_a_reason' }, why: 'a reason outside the closed set' },
        { id: 'reason-by-its-retired-name', state: 'refused', outcome: { reason: 'cluster_not_found' }, why: 'another name of the reason the row holds, space_not_found' },
        { id: 'extra-property', state: 'refused', outcome: { message: 'the key was revoked', reason: 'credential_revoked' }, why: 'a message, which the row never holds' },
        { id: 'paths-as-objects', state: 'refused', outcome: { paths: [{ path: '/source/content' }], reason: 'invalid_request' }, why: 'paths are not strings' },
        { id: 'epoch-in-a-refusal', state: 'refused', outcome: { currentEpoch: 3, reason: 'space_rekeying' }, why: 'a stage\'s refusal is its reason alone: the epoch is the route\'s to answer, never a job\'s' },
        // Refusals no stage writes: a family past its bound, and an extracted fact's.
        { id: 'family-too-large', state: 'refused', outcome: { reason: 'family_too_large', size: 501 }, why: 'a family\'s bound, which no stage writes' },
        { id: 'invalid-extracted-fact', state: 'refused', outcome: { detail: 'embedding_model', reason: 'invalid_extracted_fact' }, why: 'an extracted fact\'s refusal, which no stage writes' },
        { id: 'written-negative', state: 'succeeded', outcome: { written: -1 }, why: 'a negative count' },
        { id: 'partial-temporal-index', state: 'succeeded', outcome: { partialTemporalIndex: { criterion: 'first_in_visit_order', datesPerFact: 256, facts: 1, omittedDates: 4 }, written: 2 }, why: 'the dates a row left out, which no stage writes' },
        { id: 'failed-with-a-message', state: 'failed', outcome: { failure: 'Error', message: 'connect ECONNREFUSED 10.0.0.7:5432' }, why: 'an error\'s message, which can carry the statement and its parameters' },
        { id: 'until-as-milliseconds', state: 'failed', outcome: { failure: 'wait_past_horizon', until: 1_761_559_200_000 }, why: 'a date as a number, where the outcome holds a date-time' },
        { id: 'abandoned-another-reason', state: 'abandoned', outcome: { reason: 'project_frozen' }, why: 'an abandonment the worker does not write' },
        // A member beside the declared ones, on each finished state: refused and failed have theirs above.
        { id: 'succeeded-with-a-member-more', state: 'succeeded', outcome: { memoryIds: [MEMORY_ID], written: 1 }, why: 'the rows\' ids, which the row never holds: a success is its counts' },
        { id: 'abandoned-with-a-member-more', state: 'abandoned', outcome: { detail: 'the project was deleted', reason: 'project_gone' }, why: 'a text beside the reason, which the row never holds' },
        { id: 'refused-without-reason', state: 'refused', outcome: { paths: ['/source/content'] }, why: 'a refusal names its reason' },
        { id: 'unchanged-another-reason', state: 'succeeded', outcome: { unchanged: 'no_node', written: 0 }, why: 'a reason no stage writes: a page or a stage left unchanged is older_version, another_list or erased' },
    ],
};
