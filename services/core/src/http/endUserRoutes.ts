// createEndUser and deleteEndUser (packages/surface/src/operations/endUsers.ts): an app's end user, minted for the app whose API key asks, and
// deleted by a key of the same app. THE ORDER of both: from the headers alone, a key's bearer, the mint's operation's key and the proof's
// presence, 401, 403 or 400; the request's proof in memory and the key's limit, no statement yet; then ONE statement, the key by its digest
// with the end user (repositories/endUsers.ts), 401 for a key that does not hold, 403 for a key of another project; then ONE that writes under
// the key read again. THE MINT: the end user of the first time 201 again, else the id minted here; lost to another request of the operation,
// or failed with its outcome unknown, the operation read again, a third. THE DELETION: 403 first for a key that may not write, as that one
// statement read it; 404 for an end user the app has not, or deleted already; her row marked, 204, what she wrote the worker's to take
// (worker/deletionRunner.ts). No id is on a line: the outcome holds codes.

import { randomBytes } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import type { DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { END_USER_FORMAT, KEY_OPERATION_OF, keyMayDo } from '../../../../packages/kernel-authorization/src/index.ts';
import { isApiKeyBearer, proveApiKey, type ApiKeyProof } from '../keys/apiKeys.ts';
import { DELETIONS_CHANNEL } from '../repositories/stepAsks.ts';
import {
    EndUserStoreFailure, markEndUserDeleted, readEndUserCreation, readEndUserDeletion, writeEndUser, type EndUser, type EndUserCreationRead,
} from '../repositories/endUsers.ts';
import { internal, pastAppRate, rateLimited, refusedBearer, statementFailure, thrown, unauthorized, unavailable } from './answers.ts';
import { limitedAs, type CredentialLimiter } from './credentialLimits.ts';
import { idempotencyKeyDigest, readIdempotencyKey } from './ingestOperation.ts';
import { refused, type ProblemAnswer } from './problem.ts';
import { refusedNoRequestProof, type RequestProofVerifier } from './requestProof.ts';
import { presentedBearer } from './requestHeaders.ts';
import type { Handler, RouteAnswer, RouteRequest } from './server.ts';

/** An end user's id: 'eu_' and 12 bytes of a CSPRNG in lowercase hex, END_USER_FORMAT, which end_users_end_user_id_format_chk holds. */
export function mintEndUserId(): string {
    return `eu_${randomBytes(12).toString('hex')}`;
}

export type EndUserRouteOptions = {
    /** The product's client: each request reads and writes through its own, ended with the request. */
    readonly database: Pick<DatabaseHandle, 'forRequest'>;
    /** The request proof's verifier, the composition's. */
    readonly verifyRequestProof: RequestProofVerifier;
    /** Epoch milliseconds, the instant the key must hold at: `Date.now` unless a test gives another. */
    readonly now?: () => number;
    /** The limits per credential, this replica's: none, and nothing is limited. */
    readonly limiter?: CredentialLimiter;
    /** The id the mint takes: mintEndUserId, unless a suite gives its own. */
    readonly mintId?: () => string;
};

/** The 401 or 403 of a request that presents no key, from its headers alone: an end user is an app's, which a session never mints. */
export function refusedKeyAlone(headers: IncomingHttpHeaders): ProblemAnswer | null {
    const bearer = presentedBearer(headers);
    if (bearer !== null && isApiKeyBearer(bearer)) return null;
    return refusedBearer(headers) ?? refused('api_key_required');
}

/** An end user as the mint answers it. */
const answerOf = (endUser: EndUser, repeated: boolean): RouteAnswer => ({
    status: 201, body: { endUserId: endUser.endUserId, createdAt: endUser.createdAt.toISOString() }, outcome: { repeated },
});

/** The first statement's refusal of a mint, in its order: a key that does not hold, then a key of another project; none where it may go on. */
function keyRefusal(read: EndUserCreationRead, projectId: string): RouteAnswer | null {
    if (read.key === null) return unauthorized(read.reason);
    return read.key.projectId === projectId ? null : refused('not_a_member');
}

/** The creation of an end user, createEndUser. */
export function createEndUserRoute(options: EndUserRouteOptions): Handler {
    const { database, limiter } = options;
    const now = options.now ?? Date.now;
    const mintId = options.mintId ?? mintEndUserId;
    // From the headers alone, in its order: a key's bearer, the operation's key -- read once, and handed on --, the proof's presence.
    const admitted = (headers: IncomingHttpHeaders): { readonly answer: RouteAnswer } | { readonly key: string } => {
        const key = refusedKeyAlone(headers);
        if (key !== null) return { answer: key };
        const operation = readIdempotencyKey(headers);
        if (!operation.ok) return { answer: refused(operation.reason) };
        const unproven = refusedNoRequestProof(headers);
        return unproven === null ? { key: operation.key } : { answer: unproven };
    };
    return Object.freeze({
        bodyLimitBytes: 0,
        refuseUnread: (headers: IncomingHttpHeaders): RouteAnswer | null => {
            const early = admitted(headers);
            return 'answer' in early ? early.answer : null;
        },
        async handle({ method, target, headers, params, signal, calledWith }: RouteRequest): Promise<RouteAnswer> {
            const operation = admitted(headers);
            if ('answer' in operation) return operation.answer;
            const bearer = presentedBearer(headers) as string;
            const verified = options.verifyRequestProof({ method, target, headers, bearer });
            if ('refusal' in verified) return verified.refusal;
            const limited = limiter?.take(limitedAs(bearer, verified.thumbprint), 'end_user_creation');
            if (limited !== undefined && !limited.ok) return rateLimited(limited.retryAfterSeconds);
            const proof: ApiKeyProof | null = proveApiKey(bearer, verified.thumbprint, now());
            if (proof === null) return unauthorized('malformed_bearer');
            const projectId = params.projectId as string;
            const keyDigest = idempotencyKeyDigest(operation.key);
            const db = database.forRequest(signal);
            const readAgain = async (): Promise<RouteAnswer | null> => {
                const again = await readEndUserCreation(db, proof, keyDigest);
                return keyRefusal(again, projectId) ?? (again.key !== null && again.found !== null ? answerOf(again.found, true) : null);
            };
            let read: EndUserCreationRead;
            try {
                read = await readEndUserCreation(db, proof, keyDigest);
            } catch (error) {
                return error instanceof EndUserStoreFailure ? statementFailure(error.name, error.code) : thrown(error);
            }
            if (read.key !== null) calledWith?.(read.key.keyId);
            const refusal = keyRefusal(read, projectId);
            if (refusal !== null) return refusal;
            const pastApp = read.key === null ? null : pastAppRate(limiter, read.key);
            if (pastApp !== null) return pastApp;
            if (read.key !== null && read.found !== null) return answerOf(read.found, true);
            const endUserId = mintId();
            // An id outside its form is never written: the route's defect, no statement.
            if (!END_USER_FORMAT.test(endUserId)) return internal({ failure: 'end_user_id_outside_its_form' });
            try {
                const written = await writeEndUser(db, proof, { projectId, endUserId, keyDigest });
                if (written.kind === 'created') return answerOf(written.endUser, false);
                // The key held no longer, or another request of the operation wrote first: what holds now, read again.
                return (await readAgain()) ?? unavailable({ failure: written.kind === 'not_admitted' ? 'caller_changed' : 'operation_gone' });
            } catch (error) {
                const code = error instanceof EndUserStoreFailure ? error.code : null;
                try {
                    const again = await readAgain();
                    if (again !== null) return { ...again, outcome: { ...again.outcome, failure: 'EndUserStoreFailure', code } };
                } catch {
                    // the read failed too: the same answer as finding nothing
                }
                return error instanceof EndUserStoreFailure ? unavailable({ failure: 'EndUserStoreFailure', code }) : thrown(error);
            }
        },
    });
}

/** The deletion of an end user, deleteEndUser. */
export function createDeleteEndUserRoute(options: Omit<EndUserRouteOptions, 'mintId'>): Handler {
    const now = options.now ?? Date.now;
    const refusedEarly = (headers: IncomingHttpHeaders): RouteAnswer | null => refusedKeyAlone(headers) ?? refusedNoRequestProof(headers);
    return Object.freeze({
        bodyLimitBytes: 0,
        refuseUnread: refusedEarly,
        async handle(request: RouteRequest): Promise<RouteAnswer> {
            const { method, target, headers, params, signal } = request;
            const early = refusedEarly(headers);
            if (early !== null) return early;
            const bearer = presentedBearer(headers) as string;
            const verified = options.verifyRequestProof({ method, target, headers, bearer });
            if ('refusal' in verified) return verified.refusal;
            const limited = options.limiter?.take(limitedAs(bearer, verified.thumbprint), 'end_user_deletion');
            if (limited !== undefined && !limited.ok) return rateLimited(limited.retryAfterSeconds);
            const proof = proveApiKey(bearer, verified.thumbprint, now());
            if (proof === null) return unauthorized('malformed_bearer');
            const [projectId, endUserId] = [params.projectId as string, params.endUserId as string];
            const db = options.database.forRequest(signal);
            try {
                const read = await readEndUserDeletion(db, proof, endUserId);
                if (read.key === null) return unauthorized(read.reason);
                request.calledWith?.(read.key.keyId);
                const pastApp = pastAppRate(options.limiter, read.key);
                if (pastApp !== null) return pastApp;
                // What she wrote goes with her: a key's write capability is asked, before anything of the project it names, as of any write of its own.
                const { projectId: ofKey, spaceIds, readSpaceIds, operations } = read.key;
                if (!keyMayDo({ kind: 'api_key', projectId: ofKey, spaceIds, readSpaceIds, operations }, KEY_OPERATION_OF.deleteEndUser)) return refused('operation_not_permitted');
                if (ofKey !== projectId) return refused('not_a_member');
                if (!read.minted) return refused('end_user_not_found');
                const marked = await markEndUserDeleted(db, proof, projectId, endUserId, DELETIONS_CHANNEL);
                if (!marked.admitted) return unauthorized('no_live_key');
                // Another deletion of hers came first: her row is none to this one, as to every request.
                if (!marked.deleted) return refused('end_user_not_found');
                return { status: 204, outcome: { rows: 1 } };
            } catch (error) {
                return error instanceof EndUserStoreFailure ? statementFailure(error.name, error.code) : thrown(error);
            }
        },
    });
}
