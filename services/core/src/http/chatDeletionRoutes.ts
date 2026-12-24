// DELETE /v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}, deleteConversation, and its turn's, deleteMessage: its author's,
// or an administrator's of the project, whom the turn's own gate admits to every Space (readGate.ts, decideSpaces under chat). THE ORDER: from the headers
// alone, a session's or a key's bearer and the proof's presence; then the request's proof in memory and the credential's limit. Then ONE
// statement, the facts, under no lock: the credential, the project, the candidates and the conversation with whether the reader is its author,
// so that a request the gate or the owner check refuses takes no transaction and no counter; then the deletion's transaction
// (repositories/chatDeletions.ts). Once it committed, the masker is told, as every deletion tells it, before the answer: 204; another's
// conversation, or none, 404, as a reader who is not its author nor administers the project finds none; a turn its conversation holds not, 404.
// POST .../messages/{messageId}/forget, forgetFacts: the memories its answer proposed forgotten its asker confirms, the conversation's author
// alone, its body read before any statement; the same facts' statement, then the confirmation's transaction; 200 with what it forgot.

import type { SessionReader } from '../session/sessions.ts';
import { FORGET_MOST, ForgettingAsked } from '../../../../packages/surface/src/schemas/content.ts';
import { deleteConversation, deleteMessage, forgetProposed, type ChatDeleted, type Confirmed } from '../repositories/chatDeletions.ts';
import { failureCode } from '../repositories/postgresError.ts';
import type { MaskerChannel } from '../masker/channel.ts';
import type { DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { answered, conversationCaller, conversationProofs, readConversation, readRefusal } from './conversationRoutes.ts';
import { tell } from './deletionRoutes.ts';
import { internal, refusedSessionOrKey, statementFailure, thrown } from './answers.ts';
import type { CredentialLimiter } from './credentialLimits.ts';
import { invalidRequest, refused, schemaIssues } from './problem.ts';
import { twice } from './bodyStructure.ts';
import { refusedNoRequestProof, type RequestProofVerifier } from './requestProof.ts';
import type { Handler, RouteAnswer, RouteRequest } from './server.ts';

/** What the chat's deletions are made of: the conversations' own, and the channel their tell goes on. */
export type ChatDeletionRouteOptions = {
    readonly database: Pick<DatabaseHandle, 'forRequest'>;
    readonly reader: Pick<SessionReader, 'prove'>;
    readonly verifyRequestProof: RequestProofVerifier;
    readonly masker: Pick<MaskerChannel, 'erasureForget'>;
    readonly now?: () => number;
    readonly limiter?: CredentialLimiter;
};

/** A deletion's failure as its route answers it: a statement's failure 503 by its code, any other thrown. */
function failed(error: unknown): RouteAnswer {
    const code = failureCode(error);
    return code === null ? thrown(error) : statementFailure('ChatDeletionFailure', code);
}

/**
 * The most bytes a confirmation's body holds: twice its largest valid one's, the half past it room for JSON's white space; that body is its ids,
 * as many as an answer proposes, each of a document's 36 characters, every character written as six (\uXXXX, JSON's longest), quoted.
 */
export const FORGETTING_BODY_LIMIT_BYTES = 2 * (12 + FORGET_MOST * (36 * 6 + 3));

/** The most structure its body may hold, twice its largest valid one's: { ids }, two levels, its ids' values and one key. */
export const FORGETTING_BODY_STRUCTURE = twice({ depth: 2, values: FORGET_MOST, keys: 1 });

/** The chat's deletions, by operationId. */
export function createChatDeletionRoutes(options: ChatDeletionRouteOptions): Readonly<Record<'deleteConversation' | 'deleteMessage' | 'forgetFacts', Handler>> {
    const now = options.now ?? Date.now;
    const early = (headers: RouteRequest['headers']): RouteAnswer | null => refusedSessionOrKey(headers) ?? refusedNoRequestProof(headers);
    /** A deletion's route, the conversation's or its turn's: the facts' statement, the owner check, the transaction, the masker told. */
    const routeOf = (message: boolean): Handler => ({
        bodyLimitBytes: 0,
        refuseUnread: early,
        async handle(request: RouteRequest): Promise<RouteAnswer> {
            const refusedEarly = early(request.headers);
            if (refusedEarly !== null) return refusedEarly;
            const caller = conversationCaller(options, request, 'conversation_deletion');
            if (answered(caller)) return caller;
            const proofs = conversationProofs(caller, options.reader, now);
            if (answered(proofs)) return proofs;
            const projectId = request.params.projectId as string;
            const spaceId = request.params.spaceId as string;
            const conversationId = request.params.conversationId as string;
            const db = options.database.forRequest(request.signal);
            const read = await readConversation(db, projectId, caller, proofs, { deletion: { spaceId, conversationId } }, options.limiter);
            if (answered(read)) return read;
            const refusal = readRefusal(read, spaceId, message ? 'deleteMessage' : 'deleteConversation');
            if (refusal !== null || read.credential === null) return refusal ?? internal({ failure: 'no_credential' });
            // Its author, or a subject who owns or administers the project: anyone else finds none, as an author finds another's.
            const project = read.facts.project;
            const administers = read.credential.kind === 'subject' && project !== null && (project.subjectIsOwner || project.subjectIsAdministrator);
            if (read.deletion === null || (!read.deletion.mine && !administers)) return refused('conversation_not_found');
            const asked = {
                projectId, spaceId, conversationId, at: new Date(now()),
                audited: read.deletion.mine || read.credential.kind !== 'subject' ? null : { subject: read.credential.session.subject },
            };
            let deleted: ChatDeleted;
            try {
                deleted = message ? await deleteMessage(db, { ...asked, message: request.params.messageId as string }) : await deleteConversation(db, asked);
            } catch (error) {
                return failed(error);
            }
            if (!deleted.deleted) return refused(message ? 'message_not_found' : 'conversation_not_found');
            await tell(options, request, projectId);
            return { status: 204, outcome: { rows: 1, facts: deleted.facts, retired: deleted.retired } };
        },
    });
    /** A confirmation's route: its body; the facts' statement, its asker the conversation's author alone; the transaction; the masker told where it forgot one. */
    const forgetting: Handler = {
        bodyLimitBytes: FORGETTING_BODY_LIMIT_BYTES,
        bodyStructure: FORGETTING_BODY_STRUCTURE,
        refuseUnread: early,
        async handle(request: RouteRequest): Promise<RouteAnswer> {
            const refusedEarly = early(request.headers);
            if (refusedEarly !== null) return refusedEarly;
            const caller = conversationCaller(options, request, 'conversation_deletion');
            if (answered(caller)) return caller;
            const parsed = ForgettingAsked.safeParse(request.body ?? {});
            if (!parsed.success) return invalidRequest(schemaIssues(parsed.error.issues, request.body ?? {}), 'invalid_body');
            const proofs = conversationProofs(caller, options.reader, now);
            if (answered(proofs)) return proofs;
            const projectId = request.params.projectId as string;
            const spaceId = request.params.spaceId as string;
            const conversationId = request.params.conversationId as string;
            const db = options.database.forRequest(request.signal);
            const read = await readConversation(db, projectId, caller, proofs, { deletion: { spaceId, conversationId } }, options.limiter);
            if (answered(read)) return read;
            const refusal = readRefusal(read, spaceId, 'forgetFacts');
            if (refusal !== null || read.credential === null) return refusal ?? internal({ failure: 'no_credential' });
            // Its asker alone: another reader finds none, an administrator of the project among them.
            if (read.deletion === null || !read.deletion.mine) return refused('conversation_not_found');
            const project = read.facts.project;
            const administers = read.credential.kind === 'subject' && project !== null && (project.subjectIsOwner || project.subjectIsAdministrator);
            const owner = read.credential.kind === 'subject' ? { kind: 'subject', id: read.credential.session.subject } : read.credential.owner!;
            let confirmed: Confirmed;
            try {
                confirmed = await forgetProposed(db, {
                    projectId, spaceId, conversationId, message: request.params.messageId as string, ids: parsed.data.ids, owner, administers, at: new Date(now()),
                });
            } catch (error) {
                return failed(error);
            }
            if (confirmed.found !== 'answer') return refused(confirmed.found === 'no_turn' ? 'message_not_found' : 'answer_retired');
            if (confirmed.forgetting.forgotten.length > 0) await tell(options, request, projectId);
            return {
                status: 200, headers: { 'cache-control': 'no-store' }, body: confirmed.forgetting,
                outcome: { rows: confirmed.forgetting.forgotten.length, facts: confirmed.forgetting.forgotten.length },
            };
        },
    };
    return Object.freeze({ deleteConversation: routeOf(false), deleteMessage: routeOf(true), forgetFacts: forgetting });
}
