// The answers the routes share, each a problem of the table (services/core/src/http/problem.ts): the 401s of a
// credential, one 503 for every failure a retry may answer, one for the model provider's refusal of the installation, which no retry
// ends, one 500 for every other. Each carries its reasons in its outcome, which never reaches the wire
// (services/core/src/http/server.ts, `RouteAnswer.outcome`).
//
// THE 401s (packages/surface/src/problems.ts says the rule). A refusal decided from the request alone is a code of its
// own: an edge credential, `gbe_`, presented to the core is unbound_credential_edge_only, which says where it holds. One
// that depends on what the store holds -- no live session for the bearer: absent, ended, revoked, barred -- is the one
// `unauthorized`, its reason the outcome's (naming which check a client failed is reconnaissance);
// and so is a request with no bearer, or one of no credential's shape, which the store is never asked about. The reason
// is one the central logger lists (services/core/src/log/events.ts, UNAUTHORIZED_REASONS): another does not compile.

import type { IncomingHttpHeaders } from 'node:http';
import type { AccountsUnavailable } from '../accounts/client.ts';
import { ModelCallFailure } from '../../../../packages/model-client/src/index.ts';
import { PROJECT_READ_ONLY, QUESTION_REFUSED, QUOTA_SPENT } from '../../../../packages/surface/src/index.ts';
import type { Unread } from '../embedding/queryEmbedder.ts';
import { isApiKeyBearer, type ApiKey } from '../keys/apiKeys.ts';
import type { UnauthorizedReason } from '../log/events.ts';
import type { CredentialWithdrawn } from '../repositories/clearMaterial.ts';
import { isTransientStatementFailure } from '../repositories/statementFailures.ts';
import { isSessionBearer } from '../session/sessions.ts';
import type { CredentialLimiter } from './credentialLimits.ts';
import { problem, refused, type ProblemAnswer } from './problem.ts';
import { EDGE_CREDENTIAL_PREFIX, presentedBearer } from './requestHeaders.ts';
import { RETRY_AFTER_SECONDS } from './server.ts';

const CHALLENGE = { 'www-authenticate': 'Bearer' };

/**
 * The 401 of a proof the request alone refuses: a code of its own, whatever the state,
 * the same word in its outcome. A stale proof's answer carries the Date it was held to, `at`, by which a client with its
 * clock ahead corrects it.
 */
export function refusedProof(code: 'client_proof_missing' | 'client_proof_stale' | 'client_proof_invalid', at?: number): ProblemAnswer {
    const headers = code === 'client_proof_stale' && at !== undefined ? { ...CHALLENGE, date: new Date(at).toUTCString() } : CHALLENGE;
    return { ...problem(code, {}, headers), outcome: { reason: code } };
}

/**
 * The 401 of the masker's channel at the masked ingest, decided from the request alone (ingestRoute.ts): the peer's identity not the
 * masker's, or the admission's ticket absent, not the core's MAC, past its end or another request's -- a code of its own, so that the
 * edge tells a channel that failed, which it answers 503, from a credential that died since its admission, the one `unauthorized`.
 */
export function channelRefused(reason: 'no_service_identity' | 'no_ticket' | 'ticket_forged' | 'ticket_expired' | 'ticket_scope'): ProblemAnswer {
    return { ...problem('channel_refused', {}, CHALLENGE), outcome: { reason } };
}

/** The 401 of a rotation that lacks one of its proofs, decided from its body alone: a code of its own, with the challenge. */
export function refusedRotation(code: 'rotation_requires_old_key_proof' | 'rotation_new_key_unproven'): ProblemAnswer {
    return { ...problem(code, {}, CHALLENGE), outcome: { refusal: code } };
}

/** One answer for every request that presents no live session: the reasons are its outcome's, never the caller's. */
export function unauthorized(reason: UnauthorizedReason): ProblemAnswer {
    return { ...problem('unauthorized', {}, CHALLENGE), outcome: { reason } };
}

/**
 * A request in clear whose credential was withdrawn while it ran (clearMaterial.ts, CredentialWithdrawn): refused as its next request is, a
 * key or a session no longer live 401, a Space its subject no longer reads 403 not_a_member, nothing handed on.
 */
export function withdrawn(error: CredentialWithdrawn): ProblemAnswer {
    return error.reason === 'not_a_member' ? refused('not_a_member') : unauthorized(error.reason);
}

/**
 * The 401 of a route that reads a session, from its headers alone (server.ts, Handler.refuseUnread): no bearer, an edge credential, or
 * none of a session's shape (services/core/src/session/sessions.ts, isSessionBearer); null for one of the shape, which the route proves
 * in its first statement. Neither a statement nor a parse of the body before it: a parse costs what the body's structure holds.
 */
export function refusedBearer(headers: IncomingHttpHeaders): ProblemAnswer | null {
    return refusedCredential(headers, false);
}

/**
 * The 401 of a route that takes a session or an API key, from its headers alone: as refusedBearer, and a key's bearer,
 * `gbk_` and its secret (services/core/src/keys/apiKeys.ts, isApiKeyBearer), let through as a session's is. A key's bearer
 * presented to a route that takes a session alone is of no session's shape: refusedBearer answers it 401.
 */
export function refusedSessionOrKey(headers: IncomingHttpHeaders): ProblemAnswer | null {
    return refusedCredential(headers, true);
}

/** The 401 of a credential the edge alone takes: by its prefix before the body, or on a sealed route by its row's profile. */
export function edgeCredentialOnly(): ProblemAnswer {
    return { ...problem('unbound_credential_edge_only', {}, CHALLENGE), outcome: { reason: 'edge_credential' } };
}

function refusedCredential(headers: IncomingHttpHeaders, keys: boolean): ProblemAnswer | null {
    const bearer = presentedBearer(headers);
    if (bearer === null) return unauthorized('no_bearer');
    if (bearer.startsWith(EDGE_CREDENTIAL_PREFIX)) return edgeCredentialOnly();
    return isSessionBearer(bearer) || (keys && isApiKeyBearer(bearer)) ? null : unauthorized('malformed_bearer');
}

/** A credential past its limit in this replica (credentialLimits.ts): 429, with the seconds until it may ask again. */
export function rateLimited(retryAfterSeconds: number): ProblemAnswer {
    return { ...problem('rate_limited', {}, { 'retry-after': String(retryAfterSeconds) }), outcome: { reason: 'rate_limited' } };
}

/** A key's request past its app's rate, taken once the statement that read the key found it holding (credentialLimits.ts, takeApp): 429; else none. */
export function pastAppRate(limiter: CredentialLimiter | undefined, key: Pick<ApiKey, 'appId' | 'requestsPerMinute'>): ProblemAnswer | null {
    const taken = limiter?.takeApp(key.appId, key.requestsPerMinute);
    return taken === undefined || taken.ok ? null : rateLimited(taken.retryAfterSeconds);
}

/** The answer for a failure a retry may answer: 503, with the seconds to wait, the boundary's unless the route's own are longer. */
export function unavailable(outcome: Readonly<Record<string, unknown>>, retryAfterSeconds: number = RETRY_AFTER_SECONDS): ProblemAnswer {
    return { ...problem('unavailable', {}, { 'retry-after': String(retryAfterSeconds) }), outcome };
}

/** The masker cannot be asked, or its model: the ingest of a clear text stops, a retry may answer. */
export function maskerUnavailable(refusal: string): ProblemAnswer {
    return { ...problem('masker_unavailable', {}, { 'retry-after': String(RETRY_AFTER_SECONDS) }), outcome: { refusal } };
}

/** The account service did not answer as its contract says: a creation asks it nothing twice and writes nothing, a retry may answer. */
export function accountsUnavailable({ reason, status }: AccountsUnavailable): ProblemAnswer {
    return { ...problem('accounts_unavailable', {}, { 'retry-after': String(RETRY_AFTER_SECONDS) }), outcome: { refusal: 'accounts_unavailable', accountsAnswer: reason, ...(status === null ? {} : { status }) } };
}

/**
 * The masker's work on a call ran out of the budget the route gave it, or the route had none left to give: the deadline's 503, a retry may answer,
 * never the masker's absence. The outcome names the refusal; the boundary's own deadline names `deadline`.
 */
export function maskerDeadline(refusal: string): ProblemAnswer {
    return { ...problem('deadline_exceeded', {}, { 'retry-after': String(RETRY_AFTER_SECONDS) }), outcome: { refusal } };
}

/** The answer for any other failure: 500, and nothing of it on the wire. */
export function internal(outcome: Readonly<Record<string, unknown>>): ProblemAnswer {
    return { ...problem('internal'), outcome };
}

/**
 * A statement's failure reduced to its code, as a route answers it: 503 when a retry may answer, after `retryAfterSeconds` where the
 * statement holds a retry back longer than the boundary's; 500 otherwise.
 */
export function statementFailure(name: string, code: string | null, retryAfterSeconds: number = RETRY_AFTER_SECONDS): ProblemAnswer {
    const outcome = { failure: name, code };
    return isTransientStatementFailure(code) ? unavailable(outcome, retryAfterSeconds) : internal(outcome);
}

/**
 * The model's gateway does not take a project's calls: `status` is the project's as it was read then, null where it is gone. Of an active one it
 * learns within seconds, and the request is to be asked again; of any other it learned before the request's own gate did.
 */
export class ProjectNotAdmitted extends Error {
    readonly status: string | null;
    constructor(status: string | null, options?: ErrorOptions) {
        super("the model's gateway does not take the project's calls", options);
        this.name = 'ProjectNotAdmitted';
        this.status = status;
    }
}

/** A project the model's gateway does not take, as the request's gate answers one that is not active or gone; an active one 503, to be asked again. */
function notAdmitted({ name, status }: ProjectNotAdmitted): ProblemAnswer {
    const outcome = { failure: name };
    if (status === 'active') return unavailable(outcome);
    if (status === null) return refused('project_not_found', {}, outcome);
    return refused('project_not_active', status === 'read_only' ? { detail: PROJECT_READ_ONLY } : {}, outcome);
}

/**
 * A question with no vector to search by. Where its model may yet give one -- a rate, an overload, a timeout, a quota spent, an answer that held
 * none --, 503 to be asked again. Where the provider refuses the installation's key, its scope, its address or its account, which no wait ends,
 * model_provider_refused: whoever runs the installation puts it right. Another lasting refusal keeps the wait's code, as 1.x promises for a
 * case that has one, its detail saying who may end it, and so does a spent quota. Why is the line's alone, the provider's status and code (log/events.ts, `provider`).
 */
export function noVector(unread: Unread | null, failure = 'no_vector'): ProblemAnswer {
    if (unread === null) return unavailable({ failure });
    const { outcome, status, code } = unread;
    const why = { failure, provider: { outcome, ...(status === null ? {} : { status }), ...(code === null ? {} : { code }) } };
    if (outcome === 'configuration' || outcome === 'stop') return { ...problem('model_provider_refused'), outcome: why };
    const answer = unavailable(why);
    const detail = outcome === 'refused' ? QUESTION_REFUSED : outcome === 'deferred' ? QUOTA_SPENT : null;
    return detail === null ? answer : { ...answer, body: { ...answer.body, detail } };
}

/** Whatever else a route met, by its name alone; a model's refusal that ends the request -- a question's, or its answer's own searches' -- as noVector answers it, and a project its gateway does not take. */
export function thrown(error: unknown): ProblemAnswer {
    if (error instanceof ProjectNotAdmitted) return notAdmitted(error);
    if (error instanceof ModelCallFailure) return noVector(error, error.name);
    return internal({ failure: (error as Error | null)?.name ?? typeof error });
}
