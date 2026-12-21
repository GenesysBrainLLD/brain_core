// The API keys an app's agents present, read in Postgres. Data access only: what a key may do is the kernel's
// (packages/kernel-authorization), what a request presents services/core/src/keys/apiKeys.ts's. `keyHolds` is the one predicate that
// says a key holds -- not revoked, not ended, its project and its app live, its holder not barred, and the project's owner or an
// administrator by a grant given no later than the key was made --, read, never remembered, and taken whole by every read. A key is read
// by its bearer's digest alone, with its client's key's thumbprint, which keyRefused compares with the proof's in memory: the proof's
// thumbprint is no statement's parameter. A commit locks what a killer writes, in its fixed order, and decides with holdsAtCommit at an
// instant read once its locks are held; spaceWriteFactsOfKey.test.ts holds the two forms to one answer. A read takes no lock and writes
// nothing. The instant is the caller's, never the server's now(), and a failure is reduced to a code, since the driver's error carries
// every parameter into any line that prints it.

import { and, eq, exists, gt, isNull, lte, not, or, sql, type AnyColumn, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import type { ExitFamily } from '../../../../packages/masker-wire/src/index.ts';
import { keyOpenAt, type ApiKey, type ApiKeyProof } from '../keys/apiKeys.ts';
import { apiKeys, apps, authenticationBarriers, projectAdmins, projects } from '../schema/index.ts';
import { exitSwitchesColumn, exitSwitchesOf } from './exitSwitches.ts';
import { errorChain } from './postgresError.ts';

/** A key's statement failed, reduced to a code: the first a cause under the failure carries, else none. */
export class ApiKeyStoreFailure extends Error {
    readonly code: string | null;
    constructor(code: string | null) {
        super(`a key's statement failed${code === null ? '' : `: ${code}`}`);
        this.name = 'ApiKeyStoreFailure';
        this.code = code;
    }
}

/** The statement's result, or its failure as an ApiKeyStoreFailure, its parameters left behind. */
async function orFailure<T>(statement: PromiseLike<T>): Promise<T> {
    try {
        return await statement;
    } catch (error) {
        for (const e of errorChain(error)) {
            if (typeof e.code === 'string') throw new ApiKeyStoreFailure(e.code);
        }
        throw new ApiKeyStoreFailure(null);
    }
}

/**
 * The subject administers the live project: its owner, or the holder of a live grant in it -- for a key, given no later than `keyMadeAt`, so
 * that a key does not come back with a grant given again. A tombstoned project is none, as the commit's statement reads it. Correlated to the
 * statement that carries it: the one copy of the rule a key's holder and a job's reader are held to (readIngestJobUnderSession).
 */
export function administersLiveProject(db: Executor, projectId: SQLWrapper, subject: SQLWrapper, keyMadeAt?: AnyColumn) {
    const grant = db.select({ one: sql`1` }).from(projectAdmins)
        .where(and(eq(projectAdmins.projectId, projects.projectId), eq(projectAdmins.subject, sql`${subject}`), isNull(projectAdmins.revokedAt),
            keyMadeAt === undefined ? undefined : lte(projectAdmins.grantedAt, keyMadeAt)));
    return db.select({ one: sql`1` }).from(projects)
        .where(and(eq(projects.projectId, sql`${projectId}`), isNull(projects.deletedAt), or(eq(projects.ownerId, sql`${subject}`), exists(grant))));
}

/**
 * The barrier of the subject `heldBy` stands for: the one written for a subject the session layer mints nothing for,
 * which ends the keys it holds too. The key's column in the request's form, the holder read off the key's row in the
 * commit's.
 */
export function holderBarrier(db: Executor, heldBy: SQLWrapper) {
    return db.select({ one: sql`1` }).from(authenticationBarriers).where(eq(authenticationBarriers.subject, sql`${heldBy}`));
}

/**
 * The key's app is live: not removed. A removal revokes the app's keys in its statement (apps.ts, deleteApp), and a key its
 * snapshot did not see -- one issued, rotated or adopted while it waited, its row not revoked -- holds nowhere all the same: the
 * request's form joins the app live, and the commit's reads it under its lock (spaceWriteFacts.ts, readSpaceWriteFactsOfKeys).
 */
export function appLive(): SQL {
    return isNull(apps.deletedAt);
}

/** Not revoked: the half of the key's own holding a lock can wait for, which names no instant and no key. */
export function keyNotRevoked(): SQL {
    return isNull(apiKeys.revokedAt);
}

/** Not revoked, and not ended at the instant `at`, in epoch milliseconds: the key's own half of holding, which names no key. */
export function keyLiveAt(at: number): SQL {
    return and(keyNotRevoked(), gt(apiKeys.expiresAt, new Date(at))) as SQL;
}

/**
 * A key's own level of the clear, its app's and an mcp_client app's host approval, as one jsonb array, where the key still holds at `at`
 * (keyHolds): none where it does not -- revoked, ended, its holder's grant or its app gone --, which a request in clear reads as withdrawn.
 */
export function heldKeyLevels(db: Executor, projectId: string, keyId: string, at: number) {
    return db.select({ levels: sql`pg_catalog.jsonb_build_array(${apiKeys.clearPolicy}, ${apps.clearPolicy}, ${apps.clearApproval})` }).from(apiKeys)
        .innerJoin(apps, and(eq(apps.projectId, apiKeys.projectId), eq(apps.appId, apiKeys.appId)))
        .where(and(eq(apiKeys.projectId, projectId), eq(apiKeys.keyId, keyId), keyHolds(db, at)));
}

/** The key of the statement's row holds at the instant `at`, its app joined: the request's form of the one rule, which names no key. */
function keyHolds(db: Executor, at: number): SQL {
    return and(
        keyLiveAt(at),
        exists(administersLiveProject(db, apiKeys.projectId, apiKeys.heldBy, apiKeys.createdAt)),
        not(exists(holderBarrier(db, apiKeys.heldBy))),
        appLive(),
    ) as SQL;
}

/** The parts of the rule the commit reads apart, each under the lock its place in the order takes. */
export type KeyPartsAtCommit = {
    /** The creation and the end of the key's row, read not revoked and FOR SHARE, in epoch microseconds; null where no such row is. */
    readonly key: { readonly madeAtMicros: number; readonly endsAtMicros: number } | null;
    /** The holder is the owner of the project, on the project's locked row. */
    readonly holderIsOwner: boolean;
    /** When the holder's live grant in the project was given, on the grant's locked row, in epoch microseconds; null where they hold none. */
    readonly holderGrantedAtMicros: number | null;
    readonly holderBarred: boolean;
    /** The key's app is live, on the app's locked row. */
    readonly appLive: boolean;
};

/**
 * The commit's form of the one rule: whether the key holds at `at`, in epoch milliseconds, an instant read once the
 * statement holds its locks, decided on the parts it locked.
 */
export function holdsAtCommit(parts: KeyPartsAtCommit, at: number): boolean {
    const { key, holderGrantedAtMicros: granted } = parts;
    return key !== null && keyOpenAt(key.endsAtMicros, at) && (parts.holderIsOwner || (granted !== null && granted <= key.madeAtMicros)) && !parts.holderBarred && parts.appLive;
}

/**
 * A key's columns, with its app's level of the clear -- both tables name the column clear_policy, aliased, so that a carrier names each apart
 * --, an mcp_client app's approval of its host for the clear, none for an agent's, and the app's requests a minute over all its keys.
 */
function keyColumns(keyClearPolicy: SQL.Aliased<string>, appClearPolicy: SQL.Aliased<string>, hostApproval: SQL.Aliased<string | null>) {
    return {
        keyId: apiKeys.keyId, projectId: apiKeys.projectId, appId: apiKeys.appId, lineageId: apiKeys.lineageId, heldBy: apiKeys.heldBy,
        spaceIds: apiKeys.spaceIds, readSpaceIds: apiKeys.readSpaceIds, readClearPolicy: apiKeys.readClearPolicy, operations: apiKeys.operations, keyClearPolicy, appClearPolicy,
        hostApproval, expiresAt: apiKeys.expiresAt, appRequestsPerMinute: apps.requestsPerMinute,
    };
}

/**
 * The key the bearer's digest names, whatever its state, as a statement another statement carries: no row, or one, by the digest's
 * unique index; its client's key's thumbprint, which keyRefused compares with the proof's, and whether it holds at the proof's instant,
 * which whatever the carrier reads past the key is joined on: under another client's key, until keyRefused refuses it after the statement.
 */
export function presentedApiKey(db: Executor, proof: ApiKeyProof) {
    return db.select({
        ...keyColumns(sql<string>`${apiKeys.clearPolicy}`.as('key_clear_policy'), sql<string>`${apps.clearPolicy}`.as('app_clear_policy'),
            sql<string | null>`${apps.clearApproval}`.as('host_approval')),
        clientKeyThumbprint: apiKeys.clientKeyThumbprint,
        holds: sql<boolean>`${keyHolds(db, proof.at)}`.as('key_holds'),
    }).from(apiKeys)
        .innerJoin(apps, and(eq(apps.projectId, apiKeys.projectId), eq(apps.appId, apiKeys.appId)))
        .where(eq(apiKeys.tokenHash, proof.tokenHash));
}

/**
 * The key `proof`'s digest names, holding at its instant, as a statement another carries: what a write reads again of the key whose
 * thumbprint its first statement compared with the proof's, a row's thumbprint being its key's for good.
 */
export function liveApiKey(db: Executor, proof: ApiKeyProof) {
    return db.select(keyColumns(sql<string>`${apiKeys.clearPolicy}`.as('key_clear_policy'), sql<string>`${apps.clearPolicy}`.as('app_clear_policy'),
            sql<string | null>`${apps.clearApproval}`.as('host_approval')))
        .from(apiKeys)
        .innerJoin(apps, and(eq(apps.projectId, apiKeys.projectId), eq(apps.appId, apiKeys.appId)))
        .where(and(eq(apiKeys.tokenHash, proof.tokenHash), keyHolds(db, proof.at)));
}

/**
 * Why the key a statement read by the digest alone is none for `proof`, in the outcome's order: bound to another client's key than the
 * proof's, whatever its state -- a stolen bearer's mark, for the outcome's reason and never the wire --, then not holding; null where it
 * holds. The thumbprints compared in memory.
 */
export function keyRefused(read: { readonly keyId: string | null; readonly clientKeyThumbprint: string | null; readonly holds: boolean | null } | undefined, proof: ApiKeyProof): ApiKeyRefusal | null {
    if (read === undefined || read.keyId === null) return 'no_live_key';
    if (read.clientKeyThumbprint !== proof.thumbprint) return 'client_proof_invalid';
    return read.holds === true ? null : 'no_live_key';
}

/** A row presentedApiKey read, as the key it is: a carrier that left out a column of keyColumns throws, its app's rate the one a cast would hide. */
export function apiKeyOf(row: Awaited<ReturnType<typeof liveApiKey>>[number]): ApiKey {
    if (row.appRequestsPerMinute === undefined) throw new TypeError('a key read without its app\'s requests a minute');
    return Object.freeze({
        keyId: row.keyId,
        projectId: row.projectId,
        appId: row.appId,
        lineageId: row.lineageId,
        heldBy: row.heldBy,
        spaceIds: Object.freeze([...row.spaceIds]),
        readSpaceIds: Object.freeze([...row.readSpaceIds]),
        readClear: row.readClearPolicy as ApiKey['readClear'],
        operations: Object.freeze([...row.operations]) as ApiKey['operations'],
        clear: Object.freeze({ app: row.appClearPolicy, key: row.keyClearPolicy, host: row.hostApproval }) as ApiKey['clear'],
        expiresAt: row.expiresAt,
        requestsPerMinute: row.appRequestsPerMinute,
    });
}

/** Why a request's key held nothing, the outcome's: none that holds, or a key bound to another client's key than its proof's. */
export type ApiKeyRefusal = 'no_live_key' | 'client_proof_invalid';

/**
 * A key read with why it is not one: what the route that answers a credential's own state takes, with the families its project's exit
 * switches forbid, the third level of its clear beside its own and its app's, and those they release to a model.
 */
export type ApiKeyRead = { readonly key: ApiKey; readonly forbidden: readonly ExitFamily[]; readonly released: readonly ExitFamily[] } | { readonly key: null; readonly reason: ApiKeyRefusal };

/** The key `proof` names, holding at its instant, or why not, and its project's switches read beside it: one statement, two round trips, no lock. */
export async function readApiKey(db: Executor, proof: ApiKeyProof): Promise<ApiKeyRead> {
    const key = presentedApiKey(db, proof).as('presented_key');
    const [row] = await orFailure(db.select({
        keyId: key.keyId, projectId: key.projectId, appId: key.appId, lineageId: key.lineageId, heldBy: key.heldBy, spaceIds: key.spaceIds, readSpaceIds: key.readSpaceIds, readClearPolicy: key.readClearPolicy,
        operations: key.operations, keyClearPolicy: key.keyClearPolicy, appClearPolicy: key.appClearPolicy, hostApproval: key.hostApproval, expiresAt: key.expiresAt,
        appRequestsPerMinute: key.appRequestsPerMinute, clientKeyThumbprint: key.clientKeyThumbprint, holds: key.holds, switches: exitSwitchesColumn(sql`CASE WHEN ${key.holds} THEN ${key.projectId} END`),
    }).from(key));
    const refusal = keyRefused(row, proof);
    if (row === undefined || refusal !== null) return { key: null, reason: refusal ?? 'no_live_key' };
    return { key: apiKeyOf(row), ...exitSwitchesOf(row.switches) };
}
