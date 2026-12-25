// GET /v1/projects/{projectId}/conversations, listConversations: the conversations whose author asks, a page by their ids: a person's by her
// data session, an app's by its key, an end user's by a key naming her. THE ORDER: from the headers alone, a session's or a key's bearer;
// then the request's proof in memory, the credential's limit, a search's, and the cursor, 400, no statement yet. Then ONE statement: the
// credential, the project, the candidates and the author's own page (repositories/spaceReadFacts.ts); the kernel's request gate on each
// candidate, in memory, for a history (operation history): a conversation of a Space it does not admit is left out, and the page goes on
// past it. No text of a thread is read, so no reply key and no call to the masker.

import type { DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { KEY_OPERATION_OF, keyCallerOf, type SpaceReadCaller } from '../../../../packages/kernel-authorization/src/index.ts';
import { PAGE_UNSAID } from '../../../../packages/masker-wire/src/index.ts';
import { MINTED_CONVERSATION_ID } from '../../../../packages/seal/src/formats.ts';
import type { ConversationRead } from '../repositories/spaceReadFacts.ts';
import { admittedSpaces } from '../search/readerView.ts';
import type { SessionReader } from '../session/sessions.ts';
import { refusedSessionOrKey } from './answers.ts';
import { answered, conversationCaller, conversationProofs, readConversation, readRefusal } from './conversationRoutes.ts';
import type { CredentialLimiter } from './credentialLimits.ts';
import { invalidRequest, refused } from './problem.ts';
import type { RequestProofVerifier } from './requestProof.ts';
import type { Handler, RouteAnswer } from './server.ts';

export type ConversationListOptions = {
    readonly database: Pick<DatabaseHandle, 'forRequest'>;
    readonly reader: Pick<SessionReader, 'prove'>;
    readonly verifyRequestProof: RequestProofVerifier;
    readonly now?: () => number;
    readonly limiter?: CredentialLimiter;
};

/** A read that holds, its page kept to the Spaces the gate admits its caller to; none admitted, the gate's own refusal of the first candidate. */
function listAnswer(read: Extract<ConversationRead, { readonly facts: unknown }>, limit: number): RouteAnswer {
    const { credential, facts, spaces } = read;
    if (credential.kind === 'subject' && credential.session.use !== 'data') return refused('data_session_required');
    if (credential.kind === 'api_key' && credential.owner === null) return refused('end_user_not_found');
    if (facts.project === null) return refused('project_not_found');
    const caller: SpaceReadCaller = credential.kind === 'subject' ? { kind: 'subject', subject: credential.session.subject } : keyCallerOf(credential.key, credential.owner!.kind);
    const admitted = new Set(admittedSpaces(facts, spaces, caller, KEY_OPERATION_OF.listConversations, true).map((candidate) => candidate.facts.spaceId));
    const [first] = spaces;
    if (admitted.size === 0) return (first === undefined ? null : readRefusal(read, first.facts.spaceId, 'listConversations')) ?? refused('not_a_member');
    const rows = read.listed ?? [];
    const page = rows.slice(0, limit);
    const data = page.filter((row) => admitted.has(row.spaceId));
    // The cursor is the last one read, shown or not, so that a page of none is not the end.
    return { status: 200, headers: { 'cache-control': 'no-store' }, body: { data, nextCursor: rows.length > limit ? page.at(-1)!.conversationId : null }, outcome: { rows: data.length } };
}

/** The list of its caller's conversations, listConversations. */
export function createConversationListRoute(options: ConversationListOptions): Handler {
    const now = options.now ?? Date.now;
    return Object.freeze({
        bodyLimitBytes: 0,
        async handle(request): Promise<RouteAnswer> {
            const { headers, params, query, signal } = request;
            const early = refusedSessionOrKey(headers);
            if (early !== null) return early;
            const caller = conversationCaller(options, request, 'search');
            if (answered(caller)) return caller;
            const after = query.cursor ?? null;
            if (after !== null && !MINTED_CONVERSATION_ID.test(after)) return invalidRequest([{ in: 'query', name: 'cursor', code: 'invalid_cursor' }]);
            const limit = query.limit === undefined ? PAGE_UNSAID : Number(query.limit);
            const proofs = conversationProofs(caller, options.reader, now);
            if (answered(proofs)) return proofs;
            const read = await readConversation(options.database.forRequest(signal), params.projectId as string, caller, proofs, { list: { after, limit } }, options.limiter);
            if (answered(read)) return read;
            return read.credential === null ? readRefusal(read, '', 'listConversations')! : listAnswer(read, limit);
        },
    });
}
