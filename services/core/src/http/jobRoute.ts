// GET /v1/projects/{projectId}/jobs/{jobId}: a job's state, as the surface declares it (packages/surface/src/operations/jobs.ts,
// getJob). The ingest's 202 names it in Location (services/core/src/http/ingestRoute.ts): the client that was answered 202, or whose
// 202 was lost and asked again with the same key, reads here what its job came to. WHO SEES IT, AND FOR HOW LONG: the subject whose
// session enqueued the job, through any live session of its own, while the job's row is kept, a day at least past its end, the window
// of the operation's key (services/core/src/worker/ingestWorker.ts, INGEST_JOBS_RETENTION_MS); whoever administers the project, through
// a session, the jobs of its API keys too, never a subject's; an API key given `ingest`, the jobs of its lineage, the keys before it in
// its chain of rotations and adoptions included (403 operation_not_permitted otherwise, the kernel's keyMayDo, before anything about the
// job). A job absent, swept, of another project or of an actor the credential does not see is the same 404 job_not_found, its body
// and its headers one: whether a job id is someone else's is not told.

import type { DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { KEY_OPERATION_OF, keyMayDo } from '../../../../packages/kernel-authorization/src/index.ts';
import { isApiKeyBearer, proveApiKey } from '../keys/apiKeys.ts';
import { IngestJobReadFailure, readIngestJobUnderApiKey, readIngestJobUnderSession, type IngestJobView } from '../repositories/ingestJobs.ts';
import type { SessionReader } from '../session/sessions.ts';
import { pastAppRate, rateLimited, refusedSessionOrKey, statementFailure, thrown, unauthorized } from './answers.ts';
import { limitedAs, type CredentialLimiter } from './credentialLimits.ts';
import { refused } from './problem.ts';
import type { RequestProofVerifier } from './requestProof.ts';
import { presentedBearer } from './requestHeaders.ts';
import type { Handler, RouteAnswer } from './server.ts';

/** The seconds a client is asked to wait before it asks again about a job that waits or runs. Provisional. */
export const JOB_RETRY_AFTER_SECONDS = 2;

/** Where a job's state is read: the route's path for the job, which the ingest's 202 hands back in Location. */
export function jobLocation(projectId: string, jobId: string): string {
    return `/v1/projects/${encodeURIComponent(projectId)}/jobs/${encodeURIComponent(jobId)}`;
}

/** Whether the write a job is of went into its version, or still may: the later stages are that version's. One refused, one that failed and
 * one that changed nothing are in none, whatever the version came to by its other pages. */
const inItsVersion = ({ state, outcome }: IngestJobView): boolean => state === 'queued' || state === 'running' || (state === 'succeeded' && !(outcome !== null && 'unchanged' in outcome));

/** Whether a read's `?fields=` asks for the later stages, which its statement reads then alone. */
export const asksLaterStages = (fields: readonly string[] | null): boolean => fields?.includes('laterStages') ?? false;

/** The job's fields, each from its row, the edge's job read's too (edgeRoutes.ts): its id and state always; its kind, attempts, arrival,
 * once finished its end and its outcome, the worker's own by state (packages/surface/src/schemas/jobs.ts, JobOutcome), and a page's
 * document and the version it was received into, 0 where its document overtook it; and, where the read asked for them, that version's later
 * stages, each from its own job's row. `?fields=` chooses among them (x-gb-fields, a closed list the boundary holds a request to); without it
 * all of them but the later stages (x-gb-fields-asked). Never the job's body, which the route's statement does not read. */
export function jobAnswer(job: IngestJobView, fields: readonly string[] | null): Record<string, unknown> {
    const all: Record<string, unknown> = {
        jobId: job.jobId,
        kind: 'ingest',
        state: job.state,
        attempts: job.attempts,
        enqueuedAt: job.enqueuedAt.toISOString(),
        ...(job.finishedAt === null ? {} : { finishedAt: job.finishedAt.toISOString() }),
        ...(job.outcome === null ? {} : { outcome: job.outcome }),
        ...(job.documentId === null ? {} : {
            documentId: job.documentId, version: job.version,
            ...(job.laterStages === null ? {} : {
                laterStages: (inItsVersion(job) ? job.laterStages : []).map(({ stage, state, finishedAt, outcome }) => ({
                    stage, state, ...(finishedAt === null ? {} : { finishedAt: finishedAt.toISOString() }), ...(outcome === null ? {} : { outcome }),
                })),
            }),
        }),
    };
    if (fields === null) return all;
    const chosen = new Set(['jobId', 'state', ...fields]);
    return Object.fromEntries(Object.entries(all).filter(([field]) => chosen.has(field)));
}

export type JobRouteOptions = {
    /** The product's client: each request reads through its own, ended with the request. */
    readonly database: Pick<DatabaseHandle, 'forRequest'>;
    /** The session layer's read interface: its proof alone, which the job's statement carries. */
    readonly reader: Pick<SessionReader, 'prove'>;
    /** Epoch milliseconds, the instant a key must hold at: `Date.now` unless given. */
    readonly now?: () => number;
    /** The request proof's verifier, the composition's. */
    readonly verifyRequestProof: RequestProofVerifier;
    /** The limits per credential, this replica's: none, and nothing is limited. */
    readonly limiter?: CredentialLimiter;
};

/** A job read, as the route answers it: 200 with its fields, and Retry-After while it waits or runs. */
function answered(job: IngestJobView, fields: readonly string[] | null): RouteAnswer {
    const waiting = job.state === 'queued' || job.state === 'running';
    return {
        status: 200,
        ...(waiting ? { headers: { 'retry-after': String(JOB_RETRY_AFTER_SECONDS) } } : {}),
        body: jobAnswer(job, fields),
        outcome: { jobId: job.jobId, state: job.state },
    };
}

/** The job's state's route, getJob, in one statement: the credential and the job together (readIngestJobUnderSession,
 * readIngestJobUnderApiKey), conditioned on the key the request's proof verified with, no call to the identity provider, its round
 * trips counted on the server's log (services/core/src/http/jobRoute.test.ts). A request with no bearer of a session's or key's shape,
 * or an edge credential, is 401 before it (answers.ts, refusedSessionOrKey), as is a proof the request alone refuses (requestProof.ts); a
 * credential that does not hold, or a `jwk` that is not its row's, is 401 unauthorized, the reason the outcome's. */
export function createJobRoute(options: JobRouteOptions): Handler {
    const { database, reader } = options;
    const now = options.now ?? Date.now;
    return Object.freeze({
        bodyLimitBytes: 0,
        async handle({ method, target: url, headers, bytes, params, fields, signal, calledWith }): Promise<RouteAnswer> {
            const refusedEarly = refusedSessionOrKey(headers);
            if (refusedEarly !== null) return refusedEarly;
            const bearer = presentedBearer(headers) as string;
            const verified = options.verifyRequestProof({ method, target: url, headers, bearer, ...(bytes === undefined ? {} : { bytes }) });
            if ('refusal' in verified) return verified.refusal;
            const { thumbprint } = verified;
            // Limited as the credential and the client's key its proof verified with, once it verified, before any statement: 429
            // rate_limited past its limit in this replica, a job's state being what an agent polls (credentialLimits.ts, limitedAs).
            const limited = options.limiter?.take(limitedAs(bearer, thumbprint), 'job_state');
            if (limited !== undefined && !limited.ok) return rateLimited(limited.retryAfterSeconds);
            const target = { projectId: params.projectId, jobId: params.jobId, laterStages: asksLaterStages(fields) };
            if (isApiKeyBearer(bearer)) {
                const keyProof = proveApiKey(bearer, thumbprint, now());
                if (keyProof === null) return unauthorized('malformed_bearer');
                let underKey;
                try {
                    underKey = await readIngestJobUnderApiKey(database.forRequest(signal), target, keyProof);
                } catch (error) {
                    return error instanceof IngestJobReadFailure ? statementFailure(error.name, error.code) : thrown(error);
                }
                if (underKey.key === null) return unauthorized(underKey.reason);
                const { key } = underKey;
                calledWith?.(key.keyId);
                const pastApp = pastAppRate(options.limiter, key);
                if (pastApp !== null) return pastApp;
                if (!keyMayDo({ kind: 'api_key', projectId: key.projectId, spaceIds: key.spaceIds, readSpaceIds: key.readSpaceIds, operations: key.operations }, KEY_OPERATION_OF.getJob)) {
                    return refused('operation_not_permitted');
                }
                return underKey.job === null ? refused('job_not_found') : answered(underKey.job, fields);
            }
            const proof = reader.prove(bearer, thumbprint);
            if (proof === null) return unauthorized('malformed_bearer');
            let read;
            try {
                read = await readIngestJobUnderSession(database.forRequest(signal), target, proof);
            } catch (error) {
                return error instanceof IngestJobReadFailure ? statementFailure(error.name, error.code) : thrown(error);
            }
            if (read.session === null) return unauthorized(read.reason);
            // The data plane's session alone: an administrator's is refused whatever the job, read in the statement the route
            // makes anyway.
            if (read.session.use !== 'data') return refused('data_session_required');
            return read.job === null ? refused('job_not_found') : answered(read.job, fields);
        },
    });
}
