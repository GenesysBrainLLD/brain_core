// An app's end users, in Postgres (core.end_users): the mint and the deletion an app's key asks, and the row every request that names one finds
// in the statement it makes first. THE MINT, two statements: the key the bearer's digest names, compared with the proof's thumbprint in
// memory (apiKeys.ts, keyRefused), with the end user its operation minted already; then, where none, the row written under the key read
// again holding (liveApiKey), so that no thumbprint is a statement's parameter and nothing is written for a key that no longer holds. THE
// DELETION, two alike: the key with her row; then her row marked, her app's alone, which the worker purges with what she wrote (deletions.ts).
// THE ROW, namedEndUser: one probe of the table's key, joined in a request's first statement, the end user named, of the key's app and not
// deleted; her namespace is composed from the row it found, and none where it found none. A failure is reduced to its code.

import { and, eq, isNull, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import type { ApiKey, ApiKeyProof } from '../keys/apiKeys.ts';
import { endUsers } from '../schema/index.ts';
import { instant } from './administration.ts';
import { apiKeyOf, keyRefused, liveApiKey, presentedApiKey, type ApiKeyRefusal } from './apiKeys.ts';
import { errorChain } from './postgresError.ts';

/** An end user's statement failed, reduced to a code: the first a cause under the failure carries, else none. */
export class EndUserStoreFailure extends Error {
    readonly code: string | null;
    constructor(code: string | null) {
        super(`an end user's statement failed${code === null ? '' : `: ${code}`}`);
        this.name = 'EndUserStoreFailure';
        this.code = code;
    }
}

async function orFailure<T>(statement: PromiseLike<T>): Promise<T> {
    try {
        return await statement;
    } catch (error) {
        for (const e of errorChain(error)) {
            if (typeof e.code === 'string') throw new EndUserStoreFailure(e.code);
        }
        throw new EndUserStoreFailure(null);
    }
}

/**
 * The end user `endUser` names, minted for the app of the key whose columns `key` names and read only under a key that holds: one probe
 * of the table's key, a LEFT JOIN of the statement a request makes first (`row` on `on`); whether it found her, deleted none, and her
 * namespace's id composed from the row, NULL where none is. Her id is held to END_USER_FORMAT before any statement.
 */
export function namedEndUser(db: Executor, endUser: string, key: { readonly projectId: SQLWrapper; readonly appId: SQLWrapper; readonly holds: SQLWrapper }) {
    const row = db.select({ endUserId: endUsers.endUserId, projectId: endUsers.projectId, appId: endUsers.appId }).from(endUsers)
        .where(and(eq(endUsers.endUserId, endUser), isNull(endUsers.deletedAt))).as('named_end_user');
    return {
        row,
        on: sql`${row.projectId} = ${key.projectId} AND ${row.appId} = ${key.appId} AND ${key.holds}`,
        minted: sql<boolean>`${row.endUserId} IS NOT NULL`,
        ownerId: sql<string | null>`${row.appId} || '/' || ${row.endUserId}`,
    };
}

/** The row of the end user a request names, as its first statement joins it (namedEndUser). */
export type NamedEndUser = ReturnType<typeof namedEndUser>;

/** An end user as the mint answers it. */
export type EndUser = { readonly endUserId: string; readonly createdAt: Date };

/** What the mint's first statement read: no key that holds, and why; or the key, and the end user its operation minted, if any. */
export type EndUserCreationRead = { readonly key: null; readonly reason: ApiKeyRefusal } | { readonly key: ApiKey; readonly found: EndUser | null };

/**
 * The key `proof`'s digest names, held to the proof in memory, and the end user the operation `keyDigest` of its app minted, read only
 * under a key that holds: one statement, by the digest's unique index and end_users_operation_uq. No lock, no write.
 */
export async function readEndUserCreation(db: Executor, proof: ApiKeyProof, keyDigest: string): Promise<EndUserCreationRead> {
    const key = presentedApiKey(db, proof).as('presented_key');
    const [row] = await orFailure(db.select({
        keyId: key.keyId, projectId: key.projectId, appId: key.appId, lineageId: key.lineageId, heldBy: key.heldBy, spaceIds: key.spaceIds, readSpaceIds: key.readSpaceIds, readClearPolicy: key.readClearPolicy,
        operations: key.operations, keyClearPolicy: key.keyClearPolicy, appClearPolicy: key.appClearPolicy, hostApproval: key.hostApproval, expiresAt: key.expiresAt, appRequestsPerMinute: key.appRequestsPerMinute,
        clientKeyThumbprint: key.clientKeyThumbprint, holds: key.holds,
        endUserId: endUsers.endUserId, createdAt: endUsers.createdAt,
    })
        .from(sql`(SELECT 1) AS presented`)
        .leftJoin(key, sql`true`)
        .leftJoin(endUsers, and(eq(endUsers.projectId, key.projectId), eq(endUsers.appId, key.appId), eq(endUsers.idempotencyKeyDigest, keyDigest), sql`${key.holds}`)));
    const refusal = keyRefused(row, proof);
    if (row === undefined || refusal !== null) return { key: null, reason: refusal ?? 'no_live_key' };
    const found = row.endUserId === null || row.createdAt === null ? null : Object.freeze({ endUserId: row.endUserId, createdAt: row.createdAt });
    return { key: apiKeyOf(row as Parameters<typeof apiKeyOf>[0]), found };
}

/** What the mint's write came to: the end user made; the operation found another's row; or the key held no longer. */
export type EndUserWritten = { readonly kind: 'created'; readonly endUser: EndUser } | { readonly kind: 'operation_taken' } | { readonly kind: 'not_admitted' };

/**
 * The end user `endUserId` of the app of the key `proof` names, in the project `projectId`, under the operation `keyDigest`: written
 * only where the key holds at the proof's instant and is of that project, read again by its digest (liveApiKey); nothing where another
 * row holds the operation. One statement.
 */
export async function writeEndUser(db: Executor, proof: ApiKeyProof, input: { readonly projectId: string; readonly endUserId: string; readonly keyDigest: string }): Promise<EndUserWritten> {
    const [row] = await orFailure(db.execute<{ admitted: boolean; made: string | null; created_at: string | Date | null }>(sql`WITH held AS (${liveApiKey(db, proof)}),
made AS (
    INSERT INTO core.end_users (end_user_id, project_id, app_id, idempotency_key_digest)
    SELECT ${input.endUserId}, held.project_id, held.app_id, ${input.keyDigest} FROM held WHERE held.project_id = ${input.projectId}::pg_catalog.text
    ON CONFLICT (project_id, app_id, idempotency_key_digest) DO NOTHING
    RETURNING end_user_id, created_at
)
SELECT EXISTS (SELECT 1 FROM held WHERE held.project_id = ${input.projectId}::pg_catalog.text) AS admitted,
    (SELECT made.end_user_id FROM made) AS made, (SELECT made.created_at FROM made) AS created_at`));
    if (row === undefined || !row.admitted) return { kind: 'not_admitted' };
    if (row.made === null || row.created_at === null) return { kind: 'operation_taken' };
    return { kind: 'created', endUser: Object.freeze({ endUserId: row.made, createdAt: new Date(row.created_at) }) };
}

/** What a deletion's first statement read: no key that holds, and why; or the key, and whether the end user named is its app's, deleted none. */
export type EndUserDeletionRead = { readonly key: null; readonly reason: ApiKeyRefusal } | { readonly key: ApiKey; readonly minted: boolean };

/** The key `proof`'s digest names, held to the proof in memory, with whether its app has the end user `endUserId`: one statement. No lock, no write. */
export async function readEndUserDeletion(db: Executor, proof: ApiKeyProof, endUserId: string): Promise<EndUserDeletionRead> {
    const key = presentedApiKey(db, proof).as('presented_key');
    const named = namedEndUser(db, endUserId, key);
    const [row] = await orFailure(db.select({
        keyId: key.keyId, projectId: key.projectId, appId: key.appId, lineageId: key.lineageId, heldBy: key.heldBy, spaceIds: key.spaceIds, readSpaceIds: key.readSpaceIds, readClearPolicy: key.readClearPolicy,
        operations: key.operations, keyClearPolicy: key.keyClearPolicy, appClearPolicy: key.appClearPolicy, hostApproval: key.hostApproval, expiresAt: key.expiresAt, appRequestsPerMinute: key.appRequestsPerMinute,
        clientKeyThumbprint: key.clientKeyThumbprint, holds: key.holds, minted: named.minted,
    }).from(sql`(SELECT 1) AS presented`).leftJoin(key, sql`true`).leftJoin(named.row, named.on));
    const refusal = keyRefused(row, proof);
    if (row === undefined || refusal !== null) return { key: null, reason: refusal ?? 'no_live_key' };
    return { key: apiKeyOf(row as Parameters<typeof apiKeyOf>[0]), minted: row.minted === true };
}

/** What a deletion's write came to: whether the key held still, of the project, and whether it marked the end user deleted. */
export type EndUserMarked = { readonly admitted: boolean; readonly deleted: boolean };

/**
 * The end user `endUserId` marked deleted at the proof's instant by the key it names, read again holding, of `projectId` and of her app: from its
 * commit no request names her, and her creation's operation is free. Its audit line written beside (core.deletion_audits: the key's lineage, the
 * kind, when), `channel`'s listener told, the worker that purges her. One statement; nothing where she is deleted already.
 */
export async function markEndUserDeleted(db: Executor, proof: ApiKeyProof, projectId: string, endUserId: string, channel: string): Promise<EndUserMarked> {
    const [row] = await orFailure(db.execute<{ admitted: boolean; deleted: number }>(sql`WITH held AS (${liveApiKey(db, proof)}),
gone AS (
    UPDATE core.end_users e SET deleted_at = greatest(${instant(proof.at)}, e.created_at),
        idempotency_key_digest = pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(e.end_user_id, 'UTF8')), 'hex')
    FROM held WHERE held.project_id = ${projectId}::pg_catalog.text AND e.end_user_id = ${endUserId} AND e.project_id = held.project_id AND e.app_id = held.app_id AND e.deleted_at IS NULL
    RETURNING e.project_id
),
audited AS (
    INSERT INTO core.deletion_audits (project_ref, project_incarnation_id, actor_kind, actor_id, kind)
    SELECT p.project_id, p.incarnation_id, 'api_key', held.lineage_id, 'end_user' FROM gone JOIN core.projects p ON p.project_id = gone.project_id, held
    RETURNING 1
)
SELECT EXISTS (SELECT 1 FROM held WHERE held.project_id = ${projectId}::pg_catalog.text) AS "admitted", (SELECT pg_catalog.count(*) FROM gone)::pg_catalog.int4 AS "deleted",
    (SELECT pg_catalog.count(*) FROM (SELECT pg_catalog.pg_notify(${channel}, '') FROM audited) AS n)::pg_catalog.int4 AS "told"`));
    return { admitted: row?.admitted === true, deleted: (row?.deleted ?? 0) > 0 };
}
