// POST /v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/history/masked, readMaskedHistory: a page of a conversation's
// thread, masked as it stands, encrypted by the core for the reply key the body names (gbcrep/1), no call to the masker. THE ORDER: from the
// headers alone, a session's or a key's bearer and the proof's presence; then the request's proof in memory, the credential's limit, the
// body's reply key and the page's bounds, 400, no statement yet. Then ONE statement: the credential, the project, the candidates, whether
// the conversation is the reader's own and its page, held to it in SQL (repositories/spaceReadFacts.ts, conversationTurns.ts); the
// kernel's request gate on the path's Space, in memory, for a history (operation history). Another's conversation reads as none, 404. A
// released answer is its thread's note alone: what it was answered goes to its reader sealed, which a masked page never opens.

import type { DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { keyCallerOf } from '../../../../packages/kernel-authorization/src/index.ts';
import { PAGE_UNSAID, isHistoryCursor } from '../../../../packages/masker-wire/src/index.ts';
import { encryptReply, readReplyKey } from '../../../../packages/seal/src/index.ts';
import { ReplyKeyBodyRead } from '../../../../packages/surface/src/index.ts';
import type { HistoryRead, HistoryRow } from '../repositories/conversationTurns.ts';
import { mayListCatalog } from '../search/readerView.ts';
import type { SessionReader } from '../session/sessions.ts';
import { internal, refusedSessionOrKey } from './answers.ts';
import { twice } from './bodyStructure.ts';
import { answered, conversationCaller, conversationProofs, readConversation, readRefusal } from './conversationRoutes.ts';
import type { CredentialLimiter } from './credentialLimits.ts';
import { invalidRequest, refused, schemaIssues } from './problem.ts';
import { REQUEST_PROOF_HEADER, refusedNoRequestProof, type RequestProofVerifier } from './requestProof.ts';
import type { Handler, RouteAnswer, RouteRequest } from './server.ts';

/** The most bytes a masked history's body holds: a reply key of some 126 bytes and its member's name, as an edge token's. */
export const MASKED_HISTORY_BODY_LIMIT_BYTES = 1024;

/** The most structure its body may hold, twice its one valid shape's: { replyKey: { kty, crv, x, y } } -- two levels, six values, five keys. */
export const MASKED_HISTORY_BODY_STRUCTURE = twice({ depth: 2, values: 6, keys: 5 });

export type HistoryRouteOptions = {
    readonly database: Pick<DatabaseHandle, 'forRequest'>;
    readonly reader: Pick<SessionReader, 'prove'>;
    readonly verifyRequestProof: RequestProofVerifier;
    readonly now?: () => number;
    readonly limiter?: CredentialLimiter;
};

/** A message as a page shows it (MaskedMessagePage): its place, its role, a turn's speaker, when it was written, its text, its answer and what its turn remembered. */
export type PageMessage = Readonly<Record<string, unknown>>;

/** What a reader who may not list the catalog reads in place of an answer resting on a version of it, in a page and in a later turn's prompt. */
export const CATALOG_WITHHELD = "This answer rests on the project's catalog, which this reader may not list.";

/**
 * Whether an answer is withheld from a reader who may not list the catalog: one resting on a version of it, or a released one among whose candidates a
 * version stands, whichever it rests on, which of them it picked its release's own.
 */
export function unlistable(row: HistoryRow): boolean {
    const member = (row.answer as { readonly member?: { readonly released?: { readonly restsOn?: readonly object[] } } } | null)?.member;
    return row.catalog || (member?.released?.restsOn ?? []).some((candidate) => 'typeId' in candidate);
}

/**
 * A message of a page as its thread keeps it: a turn's text and speaker, a turn of rows's memory; an answer's text, its member and what its turn remembered, a
 * released answer its page does not open its note alone, `opened` the member of each it opens. To a reader who may not list the catalog (`lists`), an answer on a
 * version of it is CATALOG_WITHHELD, no member, no memory (its offered facts), and a released answer unlistable its note alone, as one its page does not open.
 */
export function pageMessage(row: HistoryRow, opened: boolean, lists: boolean): PageMessage {
    const kept = (row.answer ?? {}) as { readonly member?: Readonly<Record<string, unknown>>; readonly memory?: unknown };
    const withheld = !lists && unlistable(row);
    const answer = kept.member === undefined || ('released' in kept.member && !opened) || withheld ? {} : { answer: kept.member };
    return {
        position: row.position, role: row.role, ...(row.speaker === null ? {} : { speaker: row.speaker }), writtenAt: row.writtenAt, text: withheld && row.catalog ? CATALOG_WITHHELD : row.text,
        ...answer, ...(kept.memory === undefined || withheld ? {} : { memory: kept.memory }),
    };
}

/** A page's plaintext, as MaskedMessagePage says it: its messages, and the cursor of the next page, none where none follows. */
export const pageOf = (read: HistoryRead, messages: readonly PageMessage[]) => ({
    data: messages, nextCursor: read.more ? String(read.messages.at(-1)!.position) : null,
});

/** A cursor no page wrote (isHistoryCursor), 400 invalid_request before any statement: its issue invalid_cursor, as every list's. */
const notACursor = () => invalidRequest([{ in: 'query', name: 'cursor', code: 'invalid_cursor' }]);

/** What the route refuses from its headers alone, before its body: a bearer of no session's or key's shape, a request with no proof. */
const refusedUnread = (headers: RouteRequest['headers']): RouteAnswer | null => refusedSessionOrKey(headers) ?? refusedNoRequestProof(headers);

/** A conversation's masked history, readMaskedHistory. */
export function createMaskedHistoryRoute(options: HistoryRouteOptions): Handler {
    const { database, reader } = options;
    const now = options.now ?? Date.now;
    return Object.freeze({
        bodyLimitBytes: MASKED_HISTORY_BODY_LIMIT_BYTES,
        bodyStructure: MASKED_HISTORY_BODY_STRUCTURE,
        refuseUnread: refusedUnread,
        async handle(request: RouteRequest): Promise<RouteAnswer> {
            const { headers, body, params, query, signal } = request;
            const early = refusedUnread(headers);
            if (early !== null) return early;
            const caller = conversationCaller(options, request, 'search');
            if (answered(caller)) return caller;
            const parsed = ReplyKeyBodyRead.safeParse(body ?? {});
            if (!parsed.success) return invalidRequest(schemaIssues(parsed.error.issues, body ?? {}), 'invalid_body');
            const replyKey = readReplyKey(parsed.data.replyKey, caller.thumbprint);
            if (replyKey === null) return refused('reply_key_invalid');
            if (query.cursor !== undefined && !isHistoryCursor(query.cursor)) return notACursor();
            const limit = query.limit === undefined ? PAGE_UNSAID : Number(query.limit);
            const projectId = params.projectId as string;
            const spaceId = params.spaceId as string;
            const of = { history: { spaceId, conversationId: params.conversationId as string, after: query.cursor === undefined ? 0 : Number(query.cursor), limit, clear: false } };
            const proofs = conversationProofs(caller, reader, now);
            if (answered(proofs)) return proofs;
            const read = await readConversation(database.forRequest(signal), projectId, caller, proofs, of, options.limiter);
            if (answered(read)) return read;
            const refusal = readRefusal(read, spaceId, 'readMaskedHistory');
            if (refusal !== null || read.credential === null) return refusal ?? internal({ failure: 'no_credential' });
            const history = read.history;
            if (history === null) return internal({ failure: 'no_history_read' });
            // Another's conversation reads as none: its author's alone.
            if (!history.mine) return refused('conversation_not_found');
            // An answer resting on a version of the catalog shown to a reader who may list it alone, as listTypes' gate reads it (mayListCatalog).
            const lists = read.credential.kind === 'subject' || mayListCatalog(keyCallerOf(read.credential.key, read.credential.owner!.kind));
            const plaintext = JSON.stringify(pageOf(history, history.messages.map((row) => pageMessage(row, false, lists))));
            const reply = encryptReply({ replyKey, operationId: 'readMaskedHistory', proof: String(headers[REQUEST_PROOF_HEADER]), plaintext });
            return { status: 200, headers: { 'cache-control': 'no-store' }, body: { reply }, outcome: { rows: history.messages.length } };
        },
    });
}
