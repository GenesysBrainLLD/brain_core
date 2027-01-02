// A job's state and what it came to: the shapes the job's route answers (GET /v1/projects/{projectId}/jobs/{jobId}) and the ingest's
// 202 points at, and the ones the worker writes. The worker's outcome is typed by these schemas (IngestJobFinish,
// services/core/src/repositories/ingestJobs.ts), so that the row and the wire hold one shape, and the gate validates an outcome of
// each of the worker's branches against them (tools/surface/workerOutcomes.ts).
//
// NEVER A MESSAGE, NEVER CONTENT: an outcome holds counts, codes and a refusal's fields -- a contract's issues by their JSON Pointers,
// a failure by its name and its code --, never a message, which can hold a statement and its parameters. The write gate's refusals
// are the kernel's, imported; the job's states and attempts are the queue's (services/core/src/schema/ingest-queue.ts) and the
// contract's refusals the contract's (services/core/src/ingest/contract.ts), which a package does not import: the gate holds those
// to these.

import { SPACE_WRITE_REFUSALS } from '../../../kernel-authorization/src/index.ts';
import { z, annotate, component, exclusive } from '../zod.ts';
import { JOB_ID } from './common.ts';

/** A job's states: waiting for a worker, held by one, and the four it finishes in. */
export const JOB_STATES = ['queued', 'running', 'succeeded', 'refused', 'failed', 'abandoned'] as const;
export type JobState = typeof JOB_STATES[number];

/** The states a job finishes in, each with its outcome. */
export const FINISHED_JOB_STATES = ['succeeded', 'refused', 'failed', 'abandoned'] as const;

/** Why a job was abandoned when it started or committed: its project gone, or another incarnation of it. */
export const ABANDON_REASONS = ['project_gone', 'project_replaced'] as const;

/**
 * Why a page's job, or a stage's of its version, succeeded with nothing written (services/core/src/repositories/documentStages.ts, STAGE_ENDS):
 * a newer write took its page or its stage, by the order of receipt, never of the commits, its version was over before it came, or its document
 * was deleted or withheld before the stage (`older_version`), it names another list of pages than its version's (`another_list`), or an erasure took every record a typed write
 * held in flight (`erased`).
 */
export const UNCHANGED_REASONS = ['older_version', 'another_list', 'erased'] as const;
export type UnchangedReason = typeof UNCHANGED_REASONS[number];

const count = (minimum: number) => z.number().int().min(minimum);

export const SucceededOutcome = component('SucceededOutcome', annotate(z.strictObject({
    written: count(0),
    redactedLarge: annotate(count(1), { description: 'The values past 1,024 bytes the masker redacted, never truncated and never left in clear.' }).optional(),
    recordsDropped: annotate(count(1), {
        description: "A version's third stage: the records its model answered that it did not write, each dropped by a rule of a record's -- "
            + 'one that cites no passage of its section, of a type not given, with no statement, past the bound of a section, or refused at a '
            + 'bound or for a value of another write --, counted beside the records written.',
    }).optional(),
    pagesRefused: annotate(count(1), {
        description: "A version's first stage: the pages it read and ended refused -- masked before an erasure, refused by their contract, or by "
            + "their own writer's credential at its commit --, counted beside the rows written; each page's reason is on its own job.",
    }).optional(),
    unchanged: annotate(z.enum(UNCHANGED_REASONS), {
        description: "A page's job, or a stage's of its document's version, that left the rows as they were, and why: older_version, a newer "
            + 'write of its page, received after it, took them, or a newer version of its document took the stage, or one received after it overtook it, the order of receipt deciding, '
            + 'never the order of the commits, or its own version was over before it came, or the document was deleted, or withheld from its readers, before the stage; another_list, it names another list of pages than its version was received with; erased, a typed '
            + "write's third stage, every record it held went before it with the erasure of the one person each was of, as a written one goes.",
    }).optional(),
}), { description: 'succeeded: the rows written, counted, the values redacted, the records a stage dropped, the pages a stage refused, and a page or a stage left unchanged.' }));

export const RefusalInvalidRequest = component('RefusalInvalidRequest', annotate(z.strictObject({
    reason: z.literal('invalid_request'),
    paths: annotate(z.array(z.string()), { description: "The contract's issues, each by its JSON Pointer (RFC 6901) into the body; never their messages." }),
}), { description: 'invalid_request: the body the job was admitted with no longer passes the contract; or, by no path, that of another page of its version, sent whole and refused whole.' }));

export const RefusalUnsupportedField = component('RefusalUnsupportedField', annotate(z.strictObject({
    reason: z.literal('unsupported_field'),
    field: z.string(),
}), { description: 'unsupported_field: a field the route takes no more, by its name.' }));

export const RefusalZoneInvalid = component('RefusalZoneInvalid', annotate(z.strictObject({
    reason: z.literal('zone_invalid'),
}), { description: "zone_invalid: the speaker's zone the job was admitted with is no longer within the contract's bounds." }));

export const RefusalSpaceWrite = component('RefusalSpaceWrite', annotate(z.strictObject({
    reason: z.enum(SPACE_WRITE_REFUSALS),
}), { description: "The write gate at a stage's commit: the writer may no longer write into the Space, or the Space is not as the job found it. A page of a version sent whole is refused with the version, by that of another page's writer." }));

export const RefusalCredentialRevoked = component('RefusalCredentialRevoked', annotate(z.strictObject({
    reason: z.literal('credential_revoked'),
}), { description: "credential_revoked: the key that enqueued the job no longer holds at its stage's commit, or its holder is no longer an administrator; or so it is of the key of another page of its version, sent whole and refused whole." }));

export const RefusalMaskedBeforeAnErasure = component('RefusalMaskedBeforeAnErasure', annotate(z.strictObject({
    reason: z.literal('masked_before_an_erasure'),
}), {
    description: "masked_before_an_erasure: the page was masked before an erasure of a person in its project committed, and the core, which holds no clear text, cannot mask it again: the page is the client's to send again. Of a version sent whole, this page or another of its pages was: the version is refused whole, the document stays as it was, and the whole file is the client's to send again, unless a newer edition has been written since.",
}));

export const RefusalMaskedBeforeAVeto = component('RefusalMaskedBeforeAVeto', annotate(z.strictObject({
    reason: z.literal('masked_before_a_veto'),
}), {
    description: "masked_before_a_veto: the page was masked before an administrator's veto of two identities, one of them the page's, committed in its project, and the core, which holds no clear text, cannot mask it again: the page is the client's to send again, its masking then honouring the veto. Of a version sent whole, this page or another of its pages was: the version is refused whole, the document stays as it was, and the whole file is the client's to send again, unless a newer edition has been written since.",
}));

export const RefusalMaskedUnderAWeakerProfile = component('RefusalMaskedUnderAWeakerProfile', annotate(z.strictObject({
    reason: z.literal('masked_under_a_weaker_profile'),
}), {
    description: "masked_under_a_weaker_profile: the page was masked under a masking profile that left in clear a category its project's profile "
        + 'masks now, and the core, which holds no clear text, cannot mask it again: the page is the client\'s to send again, masked under the '
        + "profile then. Refused at its version's first stage, before any model reads it; its page in the version a reader sees stays as it was. Of a version "
        + "sent whole, this page or another of its pages was: the version is refused whole, the document stays as it was, and the whole file is the client's to send again, unless a newer edition has been written since.",
}));

export const RefusalPublicationChanged = component('RefusalPublicationChanged', annotate(z.strictObject({
    reason: z.literal('publication_changed'),
}), {
    description: "publication_changed: the page's version asked another publication to its Space than its document's committed versions have, or its pages asked two: the version is refused whole at its first stage, and the document stays as it was. So is a page alone, where a newer write of it was refused and it asked another than the version written in its place. A document's publication is chosen by its first version.",
}));

export const RefusedOutcome = component('RefusedOutcome', annotate(exclusive([
    RefusalInvalidRequest,
    RefusalUnsupportedField,
    RefusalZoneInvalid,
    RefusalSpaceWrite,
    RefusalCredentialRevoked,
    RefusalMaskedBeforeAnErasure,
    RefusalMaskedBeforeAVeto,
    RefusalMaskedUnderAWeakerProfile,
    RefusalPublicationChanged,
]), { description: 'refused: a refusal that lasts, by its reason in a closed set, with its own fields.' }));

export const FailedOutcome = component('FailedOutcome', annotate(z.strictObject({
    failure: annotate(z.string(), {
        description: "The failure's name: an error's, deadline_exceeded, lease_expired, wait_past_horizon, or version_incomplete -- a page held for a "
            + 'version that never completed, ended past its document\'s horizon or with its document.',
    }),
    code: annotate(z.string(), { description: 'The code the failure carries, an SQLSTATE for instance.' }).optional(),
    until: annotate(z.iso.datetime(), {
        description: 'For wait_past_horizon: the date the job would have waited until, from the wait an answer said, when a date-time holds it.',
    }).optional(),
}), { description: 'failed: the attempts spent, a failure that lasts, or a wait that would carry the job past its horizon; its name and its code, never its message.' }));

export const AbandonedOutcome = component('AbandonedOutcome', annotate(z.strictObject({
    reason: z.enum(ABANDON_REASONS),
}), { description: 'abandoned: the project is gone, or is another incarnation than the one the job was admitted under.' }));

/** The schema of each finished state's outcome: what x-gb-outcome-by-state names. */
const OUTCOME_BY_STATE = {
    succeeded: '#/components/schemas/SucceededOutcome',
    refused: '#/components/schemas/RefusedOutcome',
    failed: '#/components/schemas/FailedOutcome',
    abandoned: '#/components/schemas/AbandonedOutcome',
} as const satisfies Record<typeof FINISHED_JOB_STATES[number], string>;

export const JobOutcome = component('JobOutcome', annotate(exclusive([SucceededOutcome, RefusedOutcome, FailedOutcome, AbandonedOutcome]), {
    description: "The worker's outcome as the job's row holds it once the job finished: one branch a finished state, each closed.",
    'x-gb-outcome-by-state': OUTCOME_BY_STATE,
}));

/** The document a page was received into and the version: what a writer cites, which the job, swept after a day, never outlives. */
const documentNamed = {
    documentId: annotate(z.string().regex(/^doc_[a-f0-9]{32}$/), { description: "The core's id of the document the write was received into, as every row of it names it." }),
    version: annotate(z.number().int().min(0), {
        description: 'The version of the document the write was received into, from 1; 0 where none took it, a newer one received before it or its own over, which no reader will see.',
    }),
};

/** A stage of the write's version that follows its first, which writes its passages and whose end is the write's own job's. */
export const LaterStage = component('LaterStage', annotate(z.strictObject({
    stage: annotate(z.number().int().min(2).max(3), { description: 'Which: 2, its brief; 3, its records. A change of the feed numbers them so (readChanges).' }),
    state: z.enum(JOB_STATES),
    finishedAt: z.iso.datetime().optional(),
    outcome: JobOutcome.optional(),
}), { description: 'A later stage of a version of a document, as its own job stands: its end and its outcome exactly when it has finished.' }));

export const Job = component('Job', annotate(z.strictObject({
    jobId: z.string().regex(JOB_ID),
    kind: z.literal('ingest').optional(),
    state: z.enum(JOB_STATES),
    attempts: z.number().int().min(0).max(3).optional(),
    enqueuedAt: z.iso.datetime().optional(),
    finishedAt: z.iso.datetime().optional(),
    outcome: JobOutcome.optional(),
    documentId: documentNamed.documentId.optional(),
    version: documentNamed.version.optional(),
    laterStages: annotate(z.array(LaterStage).max(2), {
        description: "Where ?fields= names it, the stages of that version after the first, the job's own, in their order, each once the one before it has ended, "
            + 'queued until it begins: the brief, of a page that says others follow it (GB-Pages-Follow), for five minutes, unless the next page\'s version takes '
            + 'its place before. The version is whole once the third has succeeded; none follows one that has ended otherwise, or that a newer version overtook. '
            + 'None where the write is not in the version, refused, failed or unchanged, or where the version after it took it in.',
    }).optional(),
}), {
    description: 'A job, from its row: jobId and state always, the others chosen with ?fields=, all of them but laterStages without it; '
        + 'finishedAt and outcome exactly when the job has finished; documentId, version and laterStages where it is a page of a document. '
        + 'Never its body, which the row holds while the job waits or runs.',
}));

/** The 202's members whatever it names of a document. */
const accepted = {
    status: annotate(z.literal('Accepted'), { description: "The 202's status." }),
    jobId: z.string().regex(JOB_ID),
    state: z.enum(JOB_STATES),
    repeated: annotate(z.boolean(), { description: 'True for an operation asked again: the job is the first time\'s, and nothing was enqueued.' }),
    replacement: annotate(z.enum(['bound', 'unbound']), {
        description: 'Of a write that names a memory it replaces (replaces) alone: whether the core bound it, read under the writer\'s read rule at '
            + 'the write; unbound in the same words for a memory none holds and one the writer may not read. A replacement bound takes effect '
            + 'when the replacing memory\'s first stage commits; once the memory it replaces is deleted, the write asked again answers unbound, '
            + 'whenever it was made.',
    }).optional(),
};

/** A member the 202 of a write of no document never holds: its document and its version come together, or not at all. */
const absent = z.never().optional();

export const JobAccepted = component('JobAccepted', annotate(exclusive([
    z.looseObject({ ...accepted, ...documentNamed }),
    z.looseObject({ ...accepted, documentId: absent, version: absent }),
]), {
    description: 'An ingest accepted: its job, which Location names, and its state now; the document it was received into and the version, both '
        + 'or neither, which outlive the job, kept a day.',
}));

/** A finished job, its state and its outcome, as the worker writes it and the route answers it. */
export type FinishedJob =
    | { readonly state: 'succeeded'; readonly outcome: z.infer<typeof SucceededOutcome> }
    | { readonly state: 'refused'; readonly outcome: z.infer<typeof RefusedOutcome> }
    | { readonly state: 'failed'; readonly outcome: z.infer<typeof FailedOutcome> }
    | { readonly state: 'abandoned'; readonly outcome: z.infer<typeof AbandonedOutcome> };
