// The routes of a person's requests (packages/surface/src/operations/personRequests.ts): askErasure, askVeto and getPersonRequest, a member's
// with her session or an end user's through her app's key, and listPersonRequests and closePersonRequest, an administrator's. Before any
// statement: the bearer, GB-End-User -- a key's alone, of the minted form, which a key's request names --, the request's proof, an asking's
// limit, its credential's in memory, and the body; then the statements of repositories/personRequests.ts, each refusal a problem, the
// project's before the member's, in the request's read gate's order (packages/kernel-authorization, spaceRead.ts), which none of them asks.
// No identity, subject or id is on a line: the outcome holds codes and whether the request was there.

import { randomBytes } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import type { DatabaseHandle, Executor } from '../../../../packages/db/src/index.ts';
import { END_USER_FORMAT } from '../../../../packages/kernel-authorization/src/index.ts';
import { ErasureRequest, PersonRequestClosure, VetoRequest } from '../../../../packages/surface/src/index.ts';
import { isApiKeyBearer, proveApiKey, type ApiKeyProof } from '../keys/apiKeys.ts';
import { AdministrationReadFailure, type AdministrationCaller } from '../repositories/administration.ts';
import { PostgresSessionStore } from '../repositories/authenticationSessions.ts';
import {
    askAsMember, askUnderKey, closePersonRequest, listPersonRequests, PersonRequestFailure, readAskUnderKey, readRequestAsMember, readRequestUnderKey,
    type Asked, type AskWritten, type PersonRequest,
} from '../repositories/personRequests.ts';
import type { SessionProof } from '../session/ports.ts';
import { createSessionReader } from '../session/sessions.ts';
import { callerRefused, provenRequest, refusedUnread, type AdministrationRouteOptions } from './administrationRoute.ts';
import { internal, pastAppRate, rateLimited, refusedSessionOrKey, statementFailure, thrown, unauthorized, unavailable } from './answers.ts';
import { limitedAs, type CredentialLimiter } from './credentialLimits.ts';
import { twice } from './bodyStructure.ts';
import { invalidRequest, refused, schemaIssues, type BodyIssue } from './problem.ts';
import { refusedNoRequestProof, type RequestProofVerifier } from './requestProof.ts';
import { presentedBearer } from './requestHeaders.ts';
import type { Handler, RouteAnswer, RouteRequest } from './server.ts';

/** The most bytes a request's body may hold: two ids, each character written as six, and their members. */
export const ASK_BODY_LIMIT_BYTES = 1024;
const ASK_STRUCTURE = twice({ depth: 1, values: 2, keys: 2 });

/** A request's id: 'req_' and 12 bytes of a CSPRNG in lowercase hex, which person_requests_request_id_chk holds. */
export const mintPersonRequestId = (): string => `req_${randomBytes(12).toString('hex')}`;

/** A request's id as a path or a cursor names it. */
const REQUEST_ID = /^req_[a-f0-9]{24}$/;

export type PersonRequestRouteOptions = AdministrationRouteOptions & {
    readonly verifyRequestProof: RequestProofVerifier;
    readonly database: Pick<DatabaseHandle, 'forRequest'>;
    /** The id an asking takes: mintPersonRequestId, unless a suite gives its own. */
    readonly mintId?: () => string;
    /** The limits per credential, this replica's: none, and nothing is limited. */
    readonly limiter?: CredentialLimiter;
};

/** A request as the person reads it. */
const requestAnswer = (request: PersonRequest): Record<string, unknown> => ({
    requestId: request.requestId, kind: request.kind, identity: request.identity, other: request.other, state: request.state,
    askedAt: request.askedAt.toISOString(), closedAt: request.closedAt?.toISOString() ?? null,
});

/** A request as the administrators list it, with who asked: a member by her subject, an end user by her id and her app, or neither's id once it was taken. */
const entryAnswer = (request: PersonRequest): Record<string, unknown> => {
    const { kind, id } = request.askedBy;
    const [appId, endUserId] = kind === 'app_end_user' && id !== null ? id.split('/') : [];
    const askedBy = kind !== 'app_end_user' ? { kind: 'member', id } : id === null ? { kind: 'end_user', id } : { kind: 'end_user', id: endUserId, appId };
    return { ...requestAnswer(request), askedBy };
};

/** A statement's failure as a route answers it. */
function failed(error: unknown): RouteAnswer {
    if (error instanceof PersonRequestFailure || error instanceof AdministrationReadFailure) return statementFailure(error.name, error.code);
    return thrown(error);
}

/** GB-End-User as a request of the person's routes holds it: a key's alone, of the minted form, which a key's request names. */
function endUserOf(headers: IncomingHttpHeaders, keyed: boolean): { readonly endUser: string | null } | { readonly answer: RouteAnswer } {
    const named = headers['gb-end-user'];
    const issue = (code: 'end_user_of_a_key' | 'malformed_end_user' | 'end_user_required') => ({ answer: invalidRequest([{ in: 'header', name: 'gb-end-user', code }]) });
    if (named !== undefined && !keyed) return issue('end_user_of_a_key');
    if (named !== undefined && (typeof named !== 'string' || !END_USER_FORMAT.test(named))) return issue('malformed_end_user');
    if (keyed && named === undefined) return issue('end_user_required');
    return { endUser: (named as string | undefined) ?? null };
}

/** What a body asks: an erasure, of one identity or of her account, or a veto between two, the smaller first; or the 400 of one that asks none. */
function askedOf(operation: 'erasure' | 'veto', body: unknown): { readonly asked: Asked } | { readonly answer: RouteAnswer } {
    if (operation === 'erasure') {
        const parsed = ErasureRequest.safeParse(body ?? {});
        if (!parsed.success) return { answer: invalidRequest(schemaIssues(parsed.error.issues, body ?? {}), 'invalid_body') };
        const { identity } = parsed.data;
        return { asked: identity === undefined ? { kind: 'account', identity: null, other: null } : { kind: 'erasure', identity, other: null } };
    }
    const parsed = VetoRequest.safeParse(body ?? {});
    if (!parsed.success) return { answer: invalidRequest(schemaIssues(parsed.error.issues, body ?? {}), 'invalid_body') };
    const { identity, other } = parsed.data;
    if (identity === other) return { answer: invalidRequest([{ path: '/other', code: 'same_identity', message: 'Two identities: the other is another' } satisfies BodyIssue], 'invalid_body') };
    return { asked: { kind: 'veto', identity: identity < other ? identity : other, other: identity < other ? other : identity } };
}

/** A member's caller as an asking or a reading refuses it: no session, no project, no member of it, in that order. */
function memberRefused(caller: AdministrationCaller, member: boolean): RouteAnswer | null {
    if (caller.session === null) return unauthorized(caller.reason);
    if (!caller.projectLive) return refused('project_not_found');
    return member && !caller.administers && !caller.member ? refused('not_a_member') : null;
}

/**
 * What an asking wrote, as the route answers it: a refusal of the identities; the request already there, an erasure under way or not; a
 * project with no row of its mark, as every writer of a person's rows answers it, or an erasure meanwhile; the request made, or none.
 */
function writtenAnswer(written: AskWritten): RouteAnswer | null {
    if (!written.held) return refused('identity_not_found');
    if (written.found !== null) return { status: 201, body: requestAnswer(written.found), outcome: { repeated: true } };
    if (written.markMissing) return internal({ failure: 'ErasureMarkMissing' });
    if (!written.markHeld) return unavailable({ failure: 'erasure_meanwhile' });
    if (written.made !== null) return { status: 201, body: requestAnswer(written.made), outcome: { repeated: false } };
    return null;
}

/** A request held from itself alone: its client, instant and credential, as a limit keys it, with a key's proof and end user, or a session's proof; or its refusal. */
type Proven =
    | { readonly answer: RouteAnswer }
    | { readonly db: Executor; readonly at: number; readonly credential: string; readonly key: { readonly proof: ApiKeyProof; readonly endUser: string } }
    | { readonly db: Executor; readonly at: number; readonly credential: string; readonly session: SessionProof };

/** The routes of a person's requests, by operationId. */
export function createPersonRequestRoutes(options: PersonRequestRouteOptions): Readonly<Record<'askErasure' | 'askVeto' | 'getPersonRequest' | 'listPersonRequests' | 'closePersonRequest', Handler>> {
    const now = options.now ?? Date.now;
    const mintId = options.mintId ?? mintPersonRequestId;

    /** The bearer, GB-End-User and the request's proof, from the request alone: a session's proof or a key's, or the refusal. */
    function proven(request: RouteRequest): Proven {
        const early = refusedSessionOrKey(request.headers);
        if (early !== null) return { answer: early };
        const bearer = presentedBearer(request.headers) as string;
        const keyed = isApiKeyBearer(bearer);
        const named = endUserOf(request.headers, keyed);
        if ('answer' in named) return named;
        const verified = options.verifyRequestProof({
            method: request.method, target: request.target, headers: request.headers, bearer, ...(request.bytes === undefined ? {} : { bytes: request.bytes }),
        });
        if ('refusal' in verified) return { answer: verified.refusal };
        const at = now();
        const db = options.database.forRequest(request.signal);
        const credential = limitedAs(bearer, verified.thumbprint);
        if (keyed) {
            const proof = proveApiKey(bearer, verified.thumbprint, at);
            return proof === null ? { answer: unauthorized('malformed_bearer') } : { db, at, credential, key: { proof, endUser: named.endUser as string } };
        }
        const proof = createSessionReader({ store: new PostgresSessionStore(db), now: () => at }).prove(bearer, verified.thumbprint);
        return proof === null ? { answer: unauthorized('malformed_bearer') } : { db, at, credential, session: proof };
    }

    const asking = (operation: 'erasure' | 'veto'): Handler => ({
        bodyLimitBytes: ASK_BODY_LIMIT_BYTES,
        bodyStructure: ASK_STRUCTURE,
        refuseUnread: (headers) => refusedSessionOrKey(headers) ?? refusedNoRequestProof(headers),
        async handle(request) {
            const by = proven(request);
            if ('answer' in by) return by.answer;
            // Limited as the credential its proof verified, in memory: an asking past its limit costs no statement and holds no mark.
            const limited = options.limiter?.take(by.credential, 'person_request');
            if (limited !== undefined && !limited.ok) return rateLimited(limited.retryAfterSeconds);
            const what = askedOf(operation, request.body);
            if ('answer' in what) return what.answer;
            const { asked } = what;
            const projectId = request.params.projectId as string;
            const input = { projectId, requestId: mintId(), asked, at: by.at };
            try {
                if ('session' in by) {
                    // Asked once more where another asking of it was met in flight, its row then read.
                    for (let attempt = 0; attempt < 2; attempt++) {
                        const written = await askAsMember(by.db, by.session, input);
                        const refusal = memberRefused(written.caller, true);
                        if (refusal !== null) return refusal;
                        const answer = writtenAnswer(written);
                        if (answer !== null) return answer;
                    }
                    return unavailable({ failure: 'operation_gone' });
                }
                if (asked.kind === 'account') {
                    return invalidRequest([{ path: '/account', code: 'account_of_a_member', message: "A member's account, with her session: an end user has none" } satisfies BodyIssue], 'invalid_body');
                }
                const read = await readAskUnderKey(by.db, by.key.proof, by.key.endUser, projectId, asked);
                if (read.key === null) return unauthorized(read.reason);
                request.calledWith?.(read.key.keyId);
                const pastApp = pastAppRate(options.limiter, read.key);
                if (pastApp !== null) return pastApp;
                if (read.key.projectId !== projectId) return refused('not_a_member');
                if (!read.endUserMinted) return refused('end_user_not_found');
                if (!read.held) return refused('identity_not_found');
                if (read.found !== null) return { status: 201, body: requestAnswer(read.found), outcome: { repeated: true } };
                for (let attempt = 0; attempt < 2; attempt++) {
                    const written = await askUnderKey(by.db, by.key.proof, by.key.endUser, input);
                    if (!written.admitted) return unauthorized('no_live_key');
                    if (!written.endUserMinted) return refused('end_user_not_found');
                    const answer = writtenAnswer(written);
                    if (answer !== null) return answer;
                }
                return unavailable({ failure: 'operation_gone' });
            } catch (error) {
                return failed(error);
            }
        },
    });

    return Object.freeze({
        askErasure: asking('erasure'),
        askVeto: asking('veto'),
        getPersonRequest: {
            bodyLimitBytes: 0,
            async handle(request) {
                const by = proven(request);
                if ('answer' in by) return by.answer;
                const projectId = request.params.projectId as string;
                const requestId = request.params.requestId as string;
                const missing = refused('person_request_not_found');
                try {
                    if ('session' in by) {
                        const read = await readRequestAsMember(by.db, by.session, projectId, requestId);
                        const refusal = memberRefused(read.caller, false);
                        if (refusal !== null) return refusal;
                        return read.request === null ? missing : { status: 200, body: requestAnswer(read.request) };
                    }
                    const read = await readRequestUnderKey(by.db, by.key.proof, by.key.endUser, projectId, requestId);
                    if (read.key === null) return unauthorized(read.reason);
                    request.calledWith?.(read.key.keyId);
                    const pastApp = pastAppRate(options.limiter, read.key);
                    if (pastApp !== null) return pastApp;
                    if (read.key.projectId !== projectId) return refused('not_a_member');
                    if (!read.endUserMinted) return refused('end_user_not_found');
                    return read.request === null ? missing : { status: 200, body: requestAnswer(read.request) };
                } catch (error) {
                    return failed(error);
                }
            },
        },
        listPersonRequests: {
            bodyLimitBytes: 0,
            async handle(request) {
                const by = provenRequest(request, options);
                if ('refusal' in by) return by.refusal;
                const after = request.query.cursor ?? null;
                const noSuchCursor = () => invalidRequest([{ in: 'query', name: 'cursor', code: 'invalid_cursor' }]);
                if (after !== null && !REQUEST_ID.test(after)) return noSuchCursor();
                const limit = request.query.limit === undefined ? 25 : Number(request.query.limit);
                try {
                    const page = await listPersonRequests(by.db, by.proof, request.params.projectId as string, after, limit);
                    const refusal = callerRefused(page.caller, 'any');
                    if (refusal !== null) return refusal;
                    if (!page.known) return noSuchCursor();
                    return {
                        status: 200, body: { data: page.entries.map(entryAnswer), nextCursor: page.more ? page.entries.at(-1)?.requestId ?? null : null },
                        outcome: { rows: page.entries.length },
                    };
                } catch (error) {
                    return failed(error);
                }
            },
        },
        closePersonRequest: {
            bodyLimitBytes: ASK_BODY_LIMIT_BYTES,
            bodyStructure: ASK_STRUCTURE,
            refuseUnread: refusedUnread,
            async handle(request) {
                const by = provenRequest(request, options);
                if ('refusal' in by) return by.refusal;
                const parsed = PersonRequestClosure.safeParse(request.body ?? {});
                if (!parsed.success) return invalidRequest(schemaIssues(parsed.error.issues, request.body ?? {}), 'invalid_body');
                try {
                    const done = await closePersonRequest(by.db, by.proof, request.params.projectId as string, parsed.data.requestId, parsed.data.outcome, by.at);
                    const refusal = callerRefused(done.caller, 'admin');
                    if (refusal !== null) return refusal;
                    if (done.closed !== null) return { status: 200, body: requestAnswer(done.closed), outcome: { rows: 1 } };
                    if (done.found === null) return refused('person_request_not_found');
                    return refused('person_request_closed');
                } catch (error) {
                    return failed(error);
                }
            },
        },
    });
}

