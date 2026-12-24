// The chat's conversations (services/core/src/schema/conversations.ts), as createConversation makes them (http/conversationRoutes.ts):
// the conversation an operation made, a column of the creation's first statement (spaceReadFacts.ts), and the creation's one write,
// conditioned on the credential read again and on the Space live, held FOR SHARE as every write into it holds it, so that its deletion
// waits for it. The operation is the actor and its key's digest, unique: a request asked again finds its row, never a second one.

import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { DelegatedNamespace } from '../../../../packages/kernel-authorization/src/index.ts';
import type { Executor } from '../../../../packages/db/src/index.ts';
import type { ApiKeyProof } from '../keys/apiKeys.ts';
import type { SessionProof } from '../session/ports.ts';
import { liveApiKey } from './apiKeys.ts';
import { errorChain } from './postgresError.ts';
import { liveSession } from './sessionPredicate.ts';

/** A conversation as its creation answers it, and as the operation that made it reads it again. */
export type ConversationMade = {
    readonly conversationId: string;
    readonly spaceId: string;
    readonly private: boolean;
    readonly offRecord: boolean;
    readonly fingerprint: string;
    readonly createdAt: Date;
};

/** The statement failed: its code alone, never the driver's message, which carries its parameters. */
export class ConversationStoreFailure extends Error {
    readonly code: string | null;
    constructor(code: string | null) {
        super(`the conversation could not be read or written${code === null ? '' : `: ${code}`}`);
        this.name = 'ConversationStoreFailure';
        this.code = code;
    }
}

async function rowsOr<T>(statement: PromiseLike<T>): Promise<T> {
    try {
        return await statement;
    } catch (error) {
        throw new ConversationStoreFailure([...errorChain(error)].map((e) => e.code).find((code): code is string => typeof code === 'string') ?? null);
    }
}

/** The conversation the operation of `actor` under `keyDigest` made, as a column of the statement that reads its actor: a JSON object, or null. */
export function madeConversation(actor: { readonly kind: 'subject' | 'api_key'; readonly id: SQLWrapper }, keyDigest: string): SQL<MadeRow | null> {
    return sql<MadeRow | null>`(SELECT pg_catalog.jsonb_build_object('conversationId', c.conversation_id, 'spaceId', c.cluster_id, 'private', c.private,
        'offRecord', c.off_record, 'fingerprint', c.creation_fingerprint, 'createdAt', c.created_at)
        FROM core.conversations c WHERE c.actor_kind = ${actor.kind}::pg_catalog.text AND c.actor_id = ${actor.id} AND c.creation_key_digest = ${keyDigest}::pg_catalog.text)`;
}

/** A made conversation as its column holds it. */
export type MadeRow = { readonly conversationId: string; readonly spaceId: string; readonly private: boolean; readonly offRecord: boolean; readonly fingerprint: string; readonly createdAt: string };

export function madeOf(row: MadeRow | null): ConversationMade | null {
    return row === null ? null : { ...row, createdAt: new Date(row.createdAt) };
}

/** A conversation as its author's list shows it (listConversations): what its creation answered, and the place of its thread's last message. */
export type ListedConversation = {
    readonly conversationId: string;
    readonly spaceId: string;
    readonly private: boolean;
    readonly offRecord: boolean;
    readonly createdAt: string;
    readonly lastPosition: number;
};

/** A page of the list asked: the conversations after one's id, as many as the limit and one more, which says whether another page follows. */
export type ConversationListAsk = { readonly after: string | null; readonly limit: number };

/** The page of the conversations of `owner`'s namespace in the project, by their ids, as the column of the statement that reads its caller: none of a caller of no namespace. */
export function listColumns(projectId: SQLWrapper, owner: { readonly kind: string | SQLWrapper; readonly id: string | SQLWrapper }, ask: ConversationListAsk) {
    return { listed: sql<readonly ListedConversation[]>`(SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('conversationId', c.conversation_id, 'spaceId', c.cluster_id,
        'private', c.private, 'offRecord', c.off_record, 'createdAt', pg_catalog.to_char(c.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'lastPosition', c.last_position) ORDER BY c.conversation_id), '[]'::pg_catalog.jsonb)
        FROM (SELECT l.conversation_id, l.cluster_id, l.private, l.off_record, l.created_at, l.last_position FROM core.conversations l
            WHERE l.project_id = ${projectId} AND l.owner_kind = ${owner.kind}::pg_catalog.text AND l.owner_id = ${owner.id}::pg_catalog.text${ask.after === null ? sql`` : sql` AND l.conversation_id > ${ask.after}::pg_catalog.text`}
            ORDER BY l.conversation_id LIMIT ${ask.limit + 1}::pg_catalog.int4) c)` };
}

/** What a creation writes, and under whom: the credential its first statement read, read again here. */
export type ConversationWrite = {
    readonly projectId: string;
    readonly spaceId: string;
    readonly conversationId: string;
    readonly credential: { readonly kind: 'subject'; readonly proof: SessionProof } | { readonly kind: 'api_key'; readonly proof: ApiKeyProof; readonly owner: DelegatedNamespace };
    readonly keyDigest: string;
    readonly fingerprint: string;
    readonly private: boolean;
    readonly offRecord: boolean;
};

/** The row written, or why none was: the credential gone or the Space gone since the first statement, or another request of the operation first. */
export type ConversationWritten = { readonly kind: 'created'; readonly createdAt: Date } | { readonly kind: 'not_admitted' } | { readonly kind: 'operation_taken' };

/**
 * The creation's write, one statement: the credential read again (a session live and bound to the proof's key, or a key that holds), the
 * Space live and held FOR SHARE, then the row; on the operation's conflict nothing, which the route answers by reading the operation again.
 */
export async function writeConversation(db: Executor, input: ConversationWrite): Promise<ConversationWritten> {
    const { credential } = input;
    let actor: SQL;
    if (credential.kind === 'subject') {
        const session = liveSession(db, credential.proof).as('live_session');
        actor = sql`SELECT 'subject'::pg_catalog.text AS kind, ${session.subject}::pg_catalog.text AS id, 'subject'::pg_catalog.text AS owner_kind,
            ${session.subject}::pg_catalog.text AS owner_id FROM ${session}`;
    } else {
        const key = liveApiKey(db, credential.proof).as('live_key');
        actor = sql`SELECT 'api_key'::pg_catalog.text AS kind, ${key.lineageId}::pg_catalog.text AS id, ${credential.owner.kind}::pg_catalog.text AS owner_kind,
            ${credential.owner.id}::pg_catalog.text AS owner_id FROM ${key} WHERE ${key.projectId} = ${input.projectId}`;
    }
    const rows = await rowsOr(db.execute(sql`WITH actor AS (${actor}),
space AS (
    SELECT 1 FROM core.clusters WHERE project_id = ${input.projectId} AND cluster_id = ${input.spaceId} AND deleted_at IS NULL AND EXISTS (SELECT 1 FROM actor) FOR SHARE
),
written AS (
    INSERT INTO core.conversations (project_id, cluster_id, conversation_id, actor_kind, actor_id, owner_kind, owner_id, creation_key_digest, creation_fingerprint,
        private, off_record)
    SELECT ${input.projectId}, ${input.spaceId}, ${input.conversationId}, a.kind, a.id, a.owner_kind, a.owner_id, ${input.keyDigest}, ${input.fingerprint},
        ${input.private}, ${input.offRecord}
    FROM actor a, space
    ON CONFLICT (actor_kind, actor_id, creation_key_digest) DO NOTHING
    RETURNING created_at
)
SELECT (SELECT created_at FROM written) AS "createdAt", EXISTS (SELECT 1 FROM space) AS admitted`)) as unknown as ReadonlyArray<{ readonly createdAt: string | Date | null; readonly admitted: boolean }>;
    const [row] = rows;
    if (row === undefined || !row.admitted) return { kind: 'not_admitted' };
    return row.createdAt === null ? { kind: 'operation_taken' } : { kind: 'created', createdAt: new Date(row.createdAt) };
}
