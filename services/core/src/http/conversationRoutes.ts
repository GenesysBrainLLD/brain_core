// POST /v1/projects/{projectId}/spaces/{spaceId}/conversations, createConversation: a conversation in the Space, its author's, which its
// turns (sendMessage) read and remember in. THE ORDER: from the headers alone, a session's or a key's bearer, the operation's key and the
// proof's presence; then the request's proof in memory, the credential's limit and the body, 400, no statement yet. Then ONE statement:
// the credential, the project, the candidates and the conversation the operation made (repositories/spaceReadFacts.ts); the kernel's
// request gate on the path's Space, in memory, as a turn's (operation chat); the same request again answered by its row, 201, another 422;
// else the id minted here and ONE statement writing it under the credential read again and the Space held (repositories/conversations.ts).
// Lost to another request of the operation, or failed with its outcome unknown, the operation read again. No id is on a line.

import { createHash, randomBytes } from 'node:crypto';
import type { DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { END_USER_FORMAT, KEY_OPERATION_OF, keyCallerOf, type SpaceReadCaller } from '../../../../packages/kernel-authorization/src/index.ts';
import { MINTED_CONVERSATION_ID } from '../../../../packages/seal/src/formats.ts';
import { ConversationAsked } from '../../../../packages/surface/src/schemas/content.ts';
import { isApiKeyBearer, proveApiKey } from '../keys/apiKeys.ts';
import { ConversationStoreFailure, writeConversation, type ConversationMade, type ConversationWrite } from '../repositories/conversations.ts';
import {
    SpaceReadFactsFailure, epochless, readConversationUnderApiKey, readConversationUnderSession, type ConversationRead, type ConversationReadOf,
} from '../repositories/spaceReadFacts.ts';
import type { SessionReader } from '../session/sessions.ts';
import { internal, pastAppRate, rateLimited, refusedSessionOrKey, statementFailure, thrown, unauthorized, unavailable } from './answers.ts';
import { twice } from './bodyStructure.ts';
import { limitedAs, type CredentialLimiter, type LimitClass } from './credentialLimits.ts';
import { idempotencyKeyDigest, readIdempotencyKey } from './ingestOperation.ts';
import { invalidRequest, refused, schemaIssues } from './problem.ts';
import { decideSpaces } from './readGate.ts';
import { refusedNoRequestProof, type RequestProofVerifier } from './requestProof.ts';
import { presentedBearer } from './requestHeaders.ts';
import type { Handler, RouteAnswer, RouteRequest } from './server.ts';

/** A conversation's id: conv_ and 12 bytes of a CSPRNG in lowercase hex, the form conversations_conversation_id_format_chk holds. */
export function mintConversationId(): string {
    return `conv_${randomBytes(12).toString('hex')}`;
}

/**
 * The most bytes a creation's body holds: twice its largest valid one's, as its structure's bound below, the half past it room for the white
 * space JSON admits. That body is both choices false, each character of their names written as six (\uXXXX, JSON's longest), 115 bytes.
 */
export const CONVERSATION_BODY_LIMIT_BYTES = 2 * 115;

/** The most structure its body may hold, twice its largest valid one's: { private, offRecord }, one level, two values, two keys. */
export const CONVERSATION_BODY_STRUCTURE = twice({ depth: 1, values: 2, keys: 2 });

export type ConversationRouteOptions = {
    readonly database: Pick<DatabaseHandle, 'forRequest'>;
    readonly reader: Pick<SessionReader, 'prove'>;
    readonly verifyRequestProof: RequestProofVerifier;
    readonly now?: () => number;
    readonly limiter?: CredentialLimiter;
    /** The id the creation mints: mintConversationId, unless a suite gives its own. */
    readonly mintId?: () => string;
};

/** What the operation asked, in one spelling: its Space and its body's two choices. */
function fingerprintOf(spaceId: string, asked: { readonly private: boolean; readonly offRecord: boolean }): string {
    return createHash('sha256').update(JSON.stringify(['createConversation', spaceId, asked.private, asked.offRecord])).digest('hex');
}

const answerOf = (made: Pick<ConversationMade, 'conversationId' | 'spaceId' | 'private' | 'offRecord' | 'createdAt'>, repeated: boolean): RouteAnswer => ({
    status: 201,
    body: { conversationId: made.conversationId, spaceId: made.spaceId, private: made.private, offRecord: made.offRecord, createdAt: made.createdAt.toISOString() },
    outcome: { repeated },
});

/** The operation's row as the creation answers it: the same request, 201 again; another under the key, 422; none, null. */
function foundAnswer(made: ConversationMade | null, fingerprint: string): RouteAnswer | null {
    if (made === null) return null;
    return made.fingerprint === fingerprint ? answerOf(made, true) : refused('idempotency_key_reused');
}

/**
 * A conversation's first statement's refusal, in its order: the credential, a session of the data plane, the end user a key names, the
 * gate on the Space for what the route's call asks of a key.
 */
export function readRefusal(read: ConversationRead, spaceId: string, call: 'createConversation' | 'deleteConversation' | 'deleteMessage' | 'forgetFacts' | 'readMaskedHistory' | 'listConversations'): RouteAnswer | null {
    if (read.credential === null) return unauthorized(read.reason);
    const { credential } = read;
    let caller: SpaceReadCaller;
    if (credential.kind === 'subject') {
        if (credential.session.use !== 'data') return refused('data_session_required');
        caller = { kind: 'subject', subject: credential.session.subject };
    } else {
        if (credential.owner === null) return refused('end_user_not_found');
        const { key } = credential;
        // A request in an end user's name reads her rows alone, in the key's write cone alone, as a sealed read does (sealedRead.ts).
        caller = keyCallerOf(key, credential.owner.kind);
    }
    const candidates = { spaces: read.spaces.map(epochless), catalog: null };
    const decided = decideSpaces({ facts: read.facts, candidates, caller, operation: KEY_OPERATION_OF[call], callsNoModel: call === 'readMaskedHistory' || call === 'listConversations' }, [spaceId]);
    return decided.admitted ? null : decided.answer;
}

/**
 * What a conversation's route verified of its caller before its own work: the bearer, whether a key, the end user it names, the proof's key;
 * and what a key found holding is told to (RouteRequest.calledWith).
 */
export type ConversationCaller = {
    readonly bearer: string; readonly keyed: boolean; readonly endUser: string | undefined; readonly thumbprint: string; readonly calledWith: RouteRequest['calledWith'];
};

/**
 * A conversation's route's caller, one copy for its creation and its masked history, before any statement: the end user a key alone names,
 * of its form; the request's proof; the credential's burst of `limitClass`.
 */
export function conversationCaller(options: Pick<ConversationRouteOptions, 'verifyRequestProof' | 'limiter'>, request: RouteRequest, limitClass: LimitClass): ConversationCaller | RouteAnswer {
    const { method, target, headers, bytes } = request;
    const bearer = presentedBearer(headers) as string;
    const keyed = isApiKeyBearer(bearer);
    const endUser = headers['gb-end-user'];
    if (endUser !== undefined && !keyed) return invalidRequest([{ in: 'header', name: 'gb-end-user', code: 'end_user_of_a_key' }]);
    if (endUser !== undefined && (typeof endUser !== 'string' || !END_USER_FORMAT.test(endUser))) return invalidRequest([{ in: 'header', name: 'gb-end-user', code: 'malformed_end_user' }]);
    const verified = options.verifyRequestProof({ method, target, headers, bearer, ...(bytes === undefined ? {} : { bytes }) });
    if ('refusal' in verified) return verified.refusal;
    const limited = options.limiter?.take(limitedAs(bearer, verified.thumbprint), limitClass);
    if (limited !== undefined && !limited.ok) return rateLimited(limited.retryAfterSeconds);
    return { bearer, keyed, endUser: endUser as string | undefined, thumbprint: verified.thumbprint, calledWith: request.calledWith };
}

/** A caller's proofs: the key's, held to its proof, or the session's; none of a bearer of neither, 401 malformed_bearer. */
export function conversationProofs(caller: ConversationCaller, reader: Pick<SessionReader, 'prove'>, now: () => number):
    { readonly keyProof: ReturnType<typeof proveApiKey>; readonly sessionProof: ReturnType<SessionReader['prove']> } | RouteAnswer {
    const keyProof = caller.keyed ? proveApiKey(caller.bearer, caller.thumbprint, now()) : null;
    const sessionProof = caller.keyed ? null : reader.prove(caller.bearer, caller.thumbprint);
    return keyProof === null && sessionProof === null ? unauthorized('malformed_bearer') : { keyProof, sessionProof };
}

/** A conversation's first statement under the caller's key or session, `of` what it reads beside the credential; it throws as its repository does. */
export function conversationRead(db: Parameters<typeof readConversationUnderSession>[0], projectId: string, caller: ConversationCaller,
    proofs: Exclude<ReturnType<typeof conversationProofs>, RouteAnswer>, of: ConversationReadOf): Promise<ConversationRead> {
    return proofs.keyProof !== null
        ? readConversationUnderApiKey(db, { projectId, ...(caller.endUser === undefined ? {} : { endUser: caller.endUser }) }, proofs.keyProof, of)
        : readConversationUnderSession(db, { projectId }, proofs.sessionProof!, of);
}

/** The same statement, its failure answered: a statement's failure 503 by its name and code, any other thrown; a key's past its app's rate, 429. */
export async function readConversation(db: Parameters<typeof readConversationUnderSession>[0], projectId: string, caller: ConversationCaller,
    proofs: Exclude<ReturnType<typeof conversationProofs>, RouteAnswer>, of: ConversationReadOf, limiter: CredentialLimiter | undefined): Promise<ConversationRead | RouteAnswer> {
    let read: ConversationRead;
    try {
        read = await conversationRead(db, projectId, caller, proofs, of);
    } catch (error) {
        return error instanceof SpaceReadFactsFailure ? statementFailure(error.name, error.code) : thrown(error);
    }
    if (read.credential?.kind !== 'api_key') return read;
    caller.calledWith?.(read.credential.key.keyId);
    return pastAppRate(limiter, read.credential.key) ?? read;
}

/** Whether a step's result is the route's answer, a refusal it ends on. */
export const answered = (value: object): value is RouteAnswer => 'status' in value;

/** The creation of a conversation, createConversation. */
export function createConversationRoute(options: ConversationRouteOptions): Handler {
    const { database, reader } = options;
    const now = options.now ?? Date.now;
    const mintId = options.mintId ?? mintConversationId;
    const early = (headers: RouteRequest['headers']): RouteAnswer | null => {
        const credential = refusedSessionOrKey(headers);
        if (credential !== null) return credential;
        const key = readIdempotencyKey(headers);
        if (!key.ok) return refused(key.reason);
        return refusedNoRequestProof(headers);
    };
    return Object.freeze({
        bodyLimitBytes: CONVERSATION_BODY_LIMIT_BYTES,
        bodyStructure: CONVERSATION_BODY_STRUCTURE,
        refuseUnread: early,
        async handle(request: RouteRequest): Promise<RouteAnswer> {
            const { headers, body, params, signal } = request;
            const refusedEarly = early(headers);
            if (refusedEarly !== null) return refusedEarly;
            const caller = conversationCaller(options, request, 'conversation_creation');
            if (answered(caller)) return caller;
            const parsed = ConversationAsked.safeParse(body ?? {});
            if (!parsed.success) return invalidRequest(schemaIssues(parsed.error.issues, body ?? {}), 'invalid_body');
            const asked = { private: parsed.data.private ?? false, offRecord: parsed.data.offRecord ?? false };
            const operation = readIdempotencyKey(headers);
            if (!operation.ok) return refused(operation.reason);
            const keyDigest = idempotencyKeyDigest(operation.key);
            const projectId = params.projectId as string;
            const spaceId = params.spaceId as string;
            const fingerprint = fingerprintOf(spaceId, asked);
            const proofs = conversationProofs(caller, reader, now);
            if (answered(proofs)) return proofs;
            const { keyProof, sessionProof } = proofs;
            const db = database.forRequest(signal);
            const readOnce = (): Promise<ConversationRead> => conversationRead(db, projectId, caller, proofs, { made: keyDigest });
            const read = await readConversation(db, projectId, caller, proofs, { made: keyDigest }, options.limiter);
            if (answered(read)) return read;
            const refusal = readRefusal(read, spaceId, 'createConversation');
            if (refusal !== null || read.credential === null) return refusal ?? internal({ failure: 'no_credential' });
            const found = foundAnswer(read.made, fingerprint);
            if (found !== null) return found;
            const conversationId = mintId();
            // An id outside its form is never written: the route's defect, no statement.
            if (!MINTED_CONVERSATION_ID.test(conversationId)) return internal({ failure: 'conversation_id_outside_its_form' });
            const credential: ConversationWrite['credential'] = read.credential.kind === 'api_key'
                ? { kind: 'api_key', proof: keyProof!, owner: read.credential.owner! }
                : { kind: 'subject', proof: sessionProof! };
            const readAgain = async (): Promise<RouteAnswer | null> => {
                const again = await readOnce();
                return readRefusal(again, spaceId, 'createConversation') ?? foundAnswer(again.credential === null ? null : again.made, fingerprint);
            };
            try {
                const written = await writeConversation(db, { projectId, spaceId, conversationId, credential, keyDigest, fingerprint, ...asked });
                if (written.kind === 'created') return answerOf({ conversationId, spaceId, ...asked, createdAt: written.createdAt }, false);
                return (await readAgain()) ?? unavailable({ failure: written.kind === 'not_admitted' ? 'caller_changed' : 'operation_gone' });
            } catch (error) {
                const code = error instanceof ConversationStoreFailure ? error.code : null;
                try {
                    const again = await readAgain();
                    if (again !== null) return { ...again, outcome: { ...again.outcome, failure: 'ConversationStoreFailure', code } };
                } catch {
                    // the read failed too: the same answer as finding nothing
                }
                return error instanceof ConversationStoreFailure ? unavailable({ failure: 'ConversationStoreFailure', code }) : thrown(error);
            }
        },
    });
}
