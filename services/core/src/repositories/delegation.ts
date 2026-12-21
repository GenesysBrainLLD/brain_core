// The delegation's statements (session/ports.ts, THE DELEGATION): the writes of API keys behind the subject's lock, which the subject's
// transaction runs, and the reads and the one-statement writes of the keys' routes beside them. An issue, a rotation and an adoption are one
// INSERT ... SELECT each, from the administrator's session read again, the holder not barred, and its source locked; every other write of
// the statement is chained to it, since a writing CTE runs to its end whether read or not. The operation is the unique index on the holder
// and the digest of its Idempotency-Key, and a key is replaced once by the unique index on `replaces`. A killer's statement reads its
// caller again, revokes from it, and returns it as that snapshot holds it, for the refusal a rollback answers. A key's revocation is what
// holds, its row's or its app's removal's where that came first (KEY_JSON): a key committed while its app's removal waited keeps
// revoked_at NULL and holds nowhere (apps.ts). The instant is the caller's, never the server's now(), a revocation's the key's creation
// where that is later; a failure is reduced to its code and the constraint it names. Lessons: delegation.test.ts, delegationKillers.test.ts.

import { sql, type SQL } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import type { ApiKeyOperation, ClearPolicy } from '../keys/apiKeys.ts';
import type { AdministrationAuditAction } from '../schema/index.ts';
import type { Delegated, Delegation, KeyKilled, KeyRecord, KillAsked, ReplacedKey, ReplacedUnderLock, RevocationActor, SessionProof, SpacesGone } from '../session/ports.ts';
import { ADMINISTERING_CALLER, administrationCallerCte, administrationCallerOf, administratorOf, CALLER_COLUMNS, type AdministrationCaller, type AdministrationCallerRow } from './administration.ts';
import { heldThrough, type CredentialColumns, type HoldingFamilyColumns } from './edgeCredential.ts';
import { postgresError } from './postgresError.ts';

/** A statement of the delegation failed, reduced to its code and the constraint it names, never its parameters. */
export class DelegationStoreFailure extends Error {
    readonly code: string | null;
    readonly constraint: string | null;
    constructor(code: string | null, constraint: string | null) {
        super(`a statement of the delegation failed${code === null ? '' : `: ${code}`}${constraint === null ? '' : ` (${constraint})`}`);
        this.name = 'DelegationStoreFailure';
        this.code = code;
        this.constraint = constraint;
    }
}

/** The statement's rows, or its failure as a DelegationStoreFailure. */
async function rowsOf<T>(db: Executor, statement: SQL): Promise<T[]> {
    try {
        return await db.execute(statement) as unknown as T[];
    } catch (error) {
        const failure = postgresError(error);
        throw new DelegationStoreFailure(failure?.code ?? null, failure?.constraint ?? null);
    }
}

const iso = (at: number): string => new Date(at).toISOString();
const texts = (list: readonly string[]): SQL => sql`${sql.param([...list])}::pg_catalog.text[]`;

/**
 * The live Spaces of the project among `spaces`, a list of text, as one set, their rows read once for them all. `held`, those rows held FOR
 * SHARE to the commit, so that a Space's deletion, which marks the row first, waits for the key written and then revokes it, or is waited
 * for, the key refused; taken in the order of their ids, whatever the cone's and the plan's: one stopped on a Space holds those before it.
 */
const liveSpaces = (projectId: string, spaces: SQL, held: boolean): SQL => sql`SELECT c.cluster_id FROM core.clusters c
    WHERE c.project_id = ${projectId} AND c.cluster_id = ANY(${spaces}) AND c.deleted_at IS NULL${held ? sql` ORDER BY c.cluster_id FOR SHARE OF c` : sql``}`;

/**
 * The positions, from 0 and ascending, of the Spaces of `spaces` -- one of an issue's cones or the write cone a replacement inherits -- that
 * are no live Space of the project, as JSON; NULL where every one is: the live set read once, each position looked for in it.
 */
const spacesGone = (projectId: string, spaces: SQL, held = false): SQL => sql`(WITH live AS MATERIALIZED (${liveSpaces(projectId, spaces, held)})
    SELECT pg_catalog.json_agg(n.at - 1 ORDER BY n.at) FROM pg_catalog.unnest(${spaces}) WITH ORDINALITY AS n(space_id, at)
    WHERE NOT EXISTS (SELECT 1 FROM live l WHERE l.cluster_id = n.space_id))`;

/** The Spaces of `spaces` that are live Spaces of the project, in their order: the read cone an heir inherits, a Space gone since dropped. */
const spacesLive = (projectId: string, spaces: SQL): SQL => sql`ARRAY(WITH live AS MATERIALIZED (${liveSpaces(projectId, spaces, false)})
    SELECT n.space_id FROM pg_catalog.unnest(${spaces}) WITH ORDINALITY AS n(space_id, at)
    WHERE EXISTS (SELECT 1 FROM live l WHERE l.cluster_id = n.space_id) ORDER BY n.at)`;

/**
 * A key's row as one JSON object, never its digest: what every statement here hands back of a key. Its revocation, the one copy every
 * read of a key takes: the earlier of its row's and, where its app is removed, the removal's -- at the later of the removal and the key's
 * creation, as the removal stamps the keys it revokes --; one probe of the app's row by its unique index, no statement more.
 */
const KEY_JSON = (alias: string): SQL => sql.raw(`pg_catalog.json_build_object('keyId', ${alias}.key_id, 'projectId', ${alias}.project_id,
    'appId', ${alias}.app_id, 'name', ${alias}.name, 'spaceIds', ${alias}.space_ids, 'readSpaceIds', ${alias}.read_space_ids, 'operations', ${alias}.operations,
    'clear', ${alias}.clear_policy, 'readClear', ${alias}.read_clear_policy,
    'clientKeyThumbprint', ${alias}.client_key_thumbprint, 'heldBy', ${alias}.held_by, 'createdAt', ${alias}.created_at, 'expiresAt', ${alias}.expires_at,
    'revokedAt', least(${alias}.revoked_at, (SELECT greatest(ra.deleted_at, ${alias}.created_at) FROM core.apps ra
        WHERE ra.project_id = ${alias}.project_id AND ra.app_id = ${alias}.app_id AND ra.deleted_at IS NOT NULL)),
    'replaces', ${alias}.replaces, 'replaceKind', ${alias}.replace_kind, 'lineageId', ${alias}.lineage_id,
    'fingerprint', ${alias}.request_fingerprint)`);

type KeyJson = Omit<KeyRecord, 'createdAt' | 'expiresAt' | 'revokedAt'> & { readonly createdAt: string; readonly expiresAt: string; readonly revokedAt: string | null; readonly fingerprint: string };

/** A key's JSON as the record it is. */
export function keyOf(json: KeyJson): KeyRecord {
    return Object.freeze({
        keyId: json.keyId, projectId: json.projectId, appId: json.appId, name: json.name, spaceIds: Object.freeze([...json.spaceIds]),
        readSpaceIds: Object.freeze([...json.readSpaceIds]), operations: Object.freeze([...json.operations]) as readonly ApiKeyOperation[],
        clear: json.clear as ClearPolicy, readClear: json.readClear as ClearPolicy, clientKeyThumbprint: json.clientKeyThumbprint,
        heldBy: json.heldBy, createdAt: new Date(json.createdAt), expiresAt: new Date(json.expiresAt), revokedAt: json.revokedAt === null ? null : new Date(json.revokedAt),
        replaces: json.replaces, replaceKind: json.replaceKind, lineageId: json.lineageId,
    });
}

type ReplacedJson = { readonly keyId: string; readonly expiresAt: string; readonly revokedAt: string | null; readonly readSpaceIds: readonly string[] };
const replacedOf = (json: ReplacedJson): ReplacedKey => Object.freeze({
    keyId: json.keyId, expiresAt: new Date(json.expiresAt), revokedAt: json.revokedAt === null ? null : new Date(json.revokedAt), readSpaceIds: Object.freeze([...json.readSpaceIds]),
});

/** A replaced key as one JSON object: what ReplacedJson reads. */
const REPLACED_JSON = (alias: string): SQL => sql.raw(`pg_catalog.json_build_object('keyId', ${alias}.key_id, 'expiresAt', ${alias}.expires_at,
    'revokedAt', ${alias}.revoked_at, 'readSpaceIds', ${alias}.read_space_ids)`);

/**
 * The instant a key the subject `subject` holds would be made at, at `at`: its holder's grant where it is given later than the instant, the
 * owner of the project holding none, else the instant -- a key is made no earlier than its holder's grant, whatever two replicas' clocks say.
 */
const madeAtOf = (projectId: string, subject: SQL, at: number): SQL => sql`coalesce((SELECT g.granted_at FROM core.project_admins g
        WHERE g.project_id = ${projectId} AND g.subject = ${subject} AND g.granted_at > ${iso(at)}::pg_catalog.timestamptz
            AND NOT EXISTS (SELECT 1 FROM core.projects o WHERE o.project_id = g.project_id AND o.owner_id = g.subject)), ${iso(at)}::pg_catalog.timestamptz)`;

/** The audit action of each kind of delegation. */
const DELEGATION_ACTIONS: Readonly<Record<Delegation['kind'], AdministrationAuditAction>> = { issue: 'api_key_issued', rotation: 'api_key_rotated', adoption: 'api_key_adopted' };

/**
 * The source of a delegation's INSERT, one row or none: the app live and the scope the request names, for an issue; the key a rotation
 * replaces, held by the caller, of the app the request names, live; the key an adoption replaces, live. Beside it, by cone, the Spaces of the
 * new key that are no live Space of the project (`spaces_gone`, `read_spaces_gone`): the INSERT writes none while one is.
 */
function sourceOf(d: Delegation): SQL {
    const instant = iso(d.at);
    if (d.kind === 'issue') {
        return sql`SELECT p.app_id, ${texts(d.spaceIds)} AS space_ids, ${texts(d.readSpaceIds)} AS read_space_ids, ${texts(d.operations)} AS operations,
        ${d.clear}::pg_catalog.text AS clear_policy, ${d.readClear}::pg_catalog.text AS read_clear_policy,
        ${iso(d.expiresAt)}::pg_catalog.timestamptz AS expires_at, NULL::pg_catalog.text AS replaces, NULL::pg_catalog.text AS replace_kind,
        ${d.keyId}::pg_catalog.text AS lineage_id, ${spacesGone(d.projectId, texts(d.spaceIds), true)} AS spaces_gone,
        ${spacesGone(d.projectId, texts(d.readSpaceIds))} AS read_spaces_gone
    FROM core.apps p WHERE p.project_id = ${d.projectId} AND p.app_id = ${d.appId} AND p.deleted_at IS NULL
    FOR SHARE`;
    }
    // The heir inherits its predecessor's app, cones, operations and levels, and its lineage (a rotation's scope is the old key's;
    // another scope is another key, of a lineage of its own), its read cone without a Space gone since. A rotation's end is its own.
    const expiresAt = d.kind === 'rotation' ? sql`${iso(d.expiresAt)}::pg_catalog.timestamptz` : sql`o.expires_at`;
    const rotation = d.kind === 'rotation' ? sql` AND o.app_id = ${d.appId} AND o.held_by = (SELECT h.subject FROM holder h)` : sql``;
    return sql`SELECT o.app_id, o.space_ids, ${spacesLive(d.projectId, sql`o.read_space_ids`)} AS read_space_ids, o.operations, o.clear_policy,
        o.read_clear_policy, ${expiresAt} AS expires_at, o.key_id AS replaces, ${d.kind}::pg_catalog.text AS replace_kind, o.lineage_id,
        ${spacesGone(d.projectId, sql`o.space_ids`, true)} AS spaces_gone, NULL::pg_catalog.json AS read_spaces_gone
    FROM core.api_keys o JOIN core.apps p ON p.project_id = o.project_id AND p.app_id = o.app_id AND p.deleted_at IS NULL
    WHERE o.key_id = ${d.replaces} AND o.project_id = ${d.projectId} AND o.revoked_at IS NULL AND o.expires_at > ${instant}::pg_catalog.timestamptz${rotation}
    FOR NO KEY UPDATE OF o`;
}

/**
 * The Spaces gone, where they are the one reason the INSERT wrote nothing, so that the route refuses by them in the order every refusal
 * keeps: its holder holds, the key it replaces is live, no heir replaced it (a rotation's read under the lock says so already), its end
 * comes after the holder's grant, and its operation made no key. The probes past the first condition run only where Spaces are gone.
 */
function spacesRefusedPart(d: Delegation): SQL {
    const heir = d.kind === 'adoption' ? sql`WHEN EXISTS (SELECT 1 FROM core.api_keys r WHERE r.replaces = s.replaces) THEN NULL ` : sql``;
    return sql`(SELECT (SELECT CASE WHEN (s.spaces_gone IS NULL AND s.read_spaces_gone IS NULL) OR s.expires_at <= h.made_at THEN NULL ${heir}
        WHEN EXISTS (SELECT 1 FROM core.api_keys k WHERE k.held_by = h.subject AND k.idempotency_key_digest = ${d.operation.keyDigest}) THEN NULL
        ELSE pg_catalog.json_build_object('spaces', s.spaces_gone, 'readSpaces', s.read_spaces_gone) END FROM source s) FROM holder h)`;
}

/**
 * The key a replacement leaves behind, chained to the heir written: a rotation shortens it to the overlap's end, never past its own -- a
 * key rotated in the instant of its issue ends a microsecond after it, as the lifetime's CHECK asks --, or revokes it where the overlap
 * ends before its creation, which its holder's grant may put ahead; an adoption revokes it at the instant. Nothing for an issue.
 */
function replacedPart(d: Delegation): SQL {
    if (d.kind === 'issue') return sql``;
    const write = d.kind === 'rotation'
        ? sql`expires_at = greatest(least(o.expires_at, ${iso(d.overlapEndsAt)}::pg_catalog.timestamptz), o.created_at + interval '1 microsecond'),
        revoked_at = CASE WHEN ${iso(d.overlapEndsAt)}::pg_catalog.timestamptz < o.created_at THEN o.created_at END`
        : sql`revoked_at = greatest(${iso(d.at)}::pg_catalog.timestamptz, o.created_at)`;
    return sql`,
replaced AS (
    UPDATE core.api_keys o SET ${write} FROM ins i WHERE o.key_id = i.replaces
    RETURNING o.key_id, o.expires_at, o.revoked_at, o.read_space_ids
)`;
}

/**
 * The delegation's one statement, behind the holder's shared lock: the new key, from the administrator's session read again, the holder not
 * barred, and its source; the key it replaces shortened or revoked from it; its audit line from it. A key is made no earlier than its holder's
 * grant (apiKeys.ts, administersLiveProject), whatever two replicas' clocks say; with an end no later, none (`ended`); nor of a Space gone.
 */
export async function delegationStatement(tx: Executor, d: Delegation): Promise<Delegated> {
    const statement = sql`WITH admin AS (${administratorOf(tx, d.proof, d.projectId)}),
holder AS MATERIALIZED (
    SELECT a.subject, ${madeAtOf(d.projectId, sql`a.subject`, d.at)} AS made_at
    FROM admin a WHERE NOT EXISTS (SELECT 1 FROM core.authentication_barriers b WHERE b.subject = a.subject)
),
source AS (
    ${sourceOf(d)}
),
ins AS (
    INSERT INTO core.api_keys (key_id, project_id, app_id, token_hash, client_key_jwk, client_key_thumbprint, space_ids, read_space_ids, operations,
        clear_policy, read_clear_policy, name, held_by, created_at, expires_at, replaces, replace_kind, lineage_id, idempotency_key_digest, request_fingerprint)
    SELECT ${d.keyId}, ${d.projectId}, s.app_id, ${d.tokenHash}, ${JSON.stringify(d.clientKey.jwk)}::pg_catalog.jsonb, ${d.clientKey.thumbprint}, s.space_ids,
        s.read_space_ids, s.operations, s.clear_policy, s.read_clear_policy, ${d.kind === 'adoption' ? null : d.name}::pg_catalog.text, h.subject, h.made_at,
        s.expires_at, s.replaces, s.replace_kind, s.lineage_id, ${d.operation.keyDigest}, ${d.operation.fingerprint}
    FROM holder h, source s WHERE s.expires_at > h.made_at AND s.spaces_gone IS NULL AND s.read_spaces_gone IS NULL
    ON CONFLICT (held_by, idempotency_key_digest) DO NOTHING
    RETURNING *
)${replacedPart(d)},
audit AS (
    INSERT INTO core.audit_logs (project_id, actor_kind, actor_id, action, target_collection, target_doc_path)
    SELECT i.project_id, 'subject', i.held_by, ${DELEGATION_ACTIONS[d.kind]}, 'api_keys', 'api_keys:' || i.key_id FROM ins i
    RETURNING id
)
SELECT (SELECT ${KEY_JSON('i')} FROM ins i) AS "written",
    ${d.kind === 'issue' ? sql`NULL::pg_catalog.json` : sql`(SELECT ${REPLACED_JSON('r')} FROM replaced r)`} AS "replaced",
    (SELECT (SELECT s.expires_at <= h.made_at FROM source s) FROM holder h) AS "ended",
    ${spacesRefusedPart(d)} AS "spacesGone"`;
    const [row] = await rowsOf<{ written: KeyJson | null; replaced: ReplacedJson | null; ended: boolean | null; spacesGone: SpacesGone | null }>(tx, statement);
    if (row?.written == null) return { written: null, ended: row?.ended === true, spacesGone: row?.spacesGone ?? null };
    return { written: keyOf(row.written), replaced: row.replaced == null ? null : replacedOf(row.replaced) };
}

/**
 * A rotation's first step behind the holder's shared lock: its caller read again; the key it replaces locked FOR NO KEY UPDATE, its end read
 * after this lock, once its write cone's live Spaces are held FOR SHARE, as a Space's deletion takes them, the
 * Space before its keys; the heir that replaced it, and the key the rotation's own operation made already, if it did.
 */
export async function lockReplacedStatement(tx: Executor, subject: string, proof: SessionProof, projectId: string, keyId: string, keyDigest: string): Promise<ReplacedUnderLock> {
    const [row] = await rowsOf<{ callerOk: boolean; key: KeyJson | null; heir: string | null; operation: KeyJson | null }>(tx, sql`SELECT
    EXISTS (${administratorOf(tx, proof, projectId)}) AS "callerOk",
    (SELECT ${KEY_JSON('o')} FROM core.api_keys o WHERE o.key_id = ${keyId} AND o.project_id = ${projectId}
        AND (SELECT pg_catalog.count(*) FROM (${liveSpaces(projectId, sql`o.space_ids`, true)}) AS w) >= 0
        FOR NO KEY UPDATE) AS "key",
    (SELECT h.key_id FROM core.api_keys h WHERE h.replaces = ${keyId}) AS "heir",
    (SELECT ${KEY_JSON('k')} FROM core.api_keys k WHERE k.held_by = ${subject} AND k.idempotency_key_digest = ${keyDigest}) AS "operation"`);
    return {
        callerOk: row?.callerOk === true,
        key: row?.key == null ? null : keyOf(row.key),
        heir: row?.heir ?? null,
        operationKey: row?.operation == null ? null : { key: keyOf(row.operation), fingerprint: row.operation.fingerprint },
    };
}

/**
 * The killer's common statement, behind the exclusive lock of `subject`: the caller read again, and the revocation of `subject`'s keys in
 * the project chained to it, in one snapshot; an audit line of the caller's naming the holder off the keys revoked, only beside them, so a
 * subject no key holds is written nowhere. What the re-read came to, to commit on or roll back, and the caller as that snapshot holds it.
 */
export async function killStatement(tx: Executor, subject: string, kill: KillAsked): Promise<KeyKilled> {
    const [row] = await rowsOf<AdministrationCallerRow & { callerOk: number; keysRevoked: number }>(tx, sql`WITH ${administrationCallerCte(tx, kill.proof, kill.projectId)},
eligible AS (${administratorOf(tx, kill.proof, kill.projectId)}),
k AS (
    UPDATE core.api_keys k SET revoked_at = greatest(${iso(kill.at)}::pg_catalog.timestamptz, k.created_at)
    WHERE k.key_id IN (SELECT o.key_id FROM core.api_keys o WHERE o.project_id = ${kill.projectId} AND o.held_by = ${subject} AND o.revoked_at IS NULL
        AND EXISTS (SELECT 1 FROM eligible) ORDER BY o.key_id FOR UPDATE)
    RETURNING k.key_id, k.held_by
),
audit AS (
    INSERT INTO core.audit_logs (project_id, actor_kind, actor_id, action, target_collection, target_doc_path)
    SELECT DISTINCT ${kill.projectId}, 'subject', e.subject, 'api_keys_revoked_held_by', 'api_keys', 'api_keys:held_by:' || r.held_by FROM eligible e, k r
    RETURNING id
)
SELECT ${CALLER_COLUMNS}, (SELECT pg_catalog.count(*) FROM eligible)::pg_catalog.int4 AS "callerOk",
    (SELECT pg_catalog.count(*) FROM k)::pg_catalog.int4 AS "keysRevoked"
FROM caller`);
    return { callerOk: (row?.callerOk ?? 0) > 0, caller: administrationCallerOf(row), keysRevoked: row?.keysRevoked ?? 0 };
}

/**
 * Every key `subject` holds, in every project, not revoked yet, revoked at `at`, behind the subject's exclusive lock: the bar's and
 * the closure of a compromise's half on keys; an audit line of `actor`'s for each project whose keys it revoked. How many keys.
 */
export async function revokeHeldKeysStatement(tx: Executor, subject: string, at: number, actor: RevocationActor): Promise<number> {
    // The keys locked in their ids' order, as a commit's read locks them (spaceWriteFacts.ts, readSpaceWriteFactsOfKeys): never a deadlock.
    const [row] = await rowsOf<{ revoked: number }>(tx, sql`WITH k AS (
    UPDATE core.api_keys k SET revoked_at = greatest(${iso(at)}::pg_catalog.timestamptz, k.created_at)
    WHERE k.key_id IN (SELECT o.key_id FROM core.api_keys o WHERE o.held_by = ${subject} AND o.revoked_at IS NULL ORDER BY o.key_id FOR UPDATE)
    RETURNING k.key_id, k.project_id
),
audit AS (
    INSERT INTO core.audit_logs (project_id, actor_kind, actor_id, action, target_collection, target_doc_path)
    SELECT DISTINCT k.project_id, ${actor.kind}, ${actor.id}, 'api_keys_revoked_held_by', 'api_keys', ${`api_keys:held_by:${subject}`} FROM k
    RETURNING id
)
SELECT (SELECT pg_catalog.count(*) FROM k)::pg_catalog.int4 AS "revoked"`);
    return row?.revoked ?? 0;
}

/** Why a delegation wrote nothing, read after zero rows: the caller, the operation, the key replaced and its heir, the app. */
export type DelegationAfter = {
    readonly caller: AdministrationCaller;
    /** The key the request's operation made already, with its fingerprint, and the key that key replaced, as it is now. */
    readonly operation: { readonly key: KeyRecord; readonly fingerprint: string; readonly replaced: ReplacedKey | null } | null;
    /** The key the request names to replace, if it is the project's, and the heir that replaced it, if one did. */
    readonly replaced: KeyRecord | null;
    readonly heir: string | null;
    readonly appLive: boolean;
};

/**
 * Why a delegation wrote nothing, in one statement, the error branch's alone: the caller read again, the key the operation named,
 * the key to replace and its heir, the app. `replaces` and `appId` null where the request named none.
 */
export async function readDelegationAfter(db: Executor, proof: SessionProof, projectId: string, keyDigest: string, replaces: string | null, appId: string | null): Promise<DelegationAfter> {
    const [row] = await rowsOf<AdministrationCallerRow & { operation: KeyJson | null; operationReplaced: ReplacedJson | null; replaced: KeyJson | null; heir: string | null; appLive: boolean }>(db,
        sql`WITH ${administrationCallerCte(db, proof, projectId)}
SELECT ${CALLER_COLUMNS},
    (SELECT ${KEY_JSON('k')} FROM core.api_keys k WHERE k.held_by = caller.subject AND k.idempotency_key_digest = ${keyDigest}) AS "operation",
    (SELECT ${REPLACED_JSON('r')} FROM core.api_keys k
        JOIN core.api_keys r ON r.key_id = k.replaces WHERE k.held_by = caller.subject AND k.idempotency_key_digest = ${keyDigest}) AS "operationReplaced",
    (SELECT ${KEY_JSON('o')} FROM core.api_keys o WHERE o.key_id = ${replaces}::pg_catalog.text AND o.project_id = ${projectId}) AS "replaced",
    (SELECT h.key_id FROM core.api_keys h WHERE h.replaces = ${replaces}::pg_catalog.text) AS "heir",
    EXISTS (SELECT 1 FROM core.apps p WHERE p.project_id = ${projectId} AND p.app_id = ${appId}::pg_catalog.text AND p.deleted_at IS NULL) AS "appLive"
FROM caller`);
    return {
        caller: administrationCallerOf(row),
        operation: row?.operation == null ? null : { key: keyOf(row.operation), fingerprint: row.operation.fingerprint, replaced: row.operationReplaced == null ? null : replacedOf(row.operationReplaced) },
        replaced: row?.replaced == null ? null : keyOf(row.replaced),
        heir: row?.heir ?? null,
        appLive: row?.appLive === true,
    };
}

/**
 * A dry run of a key's creation, as its one statement reads it: what a delegation's read after reads -- the caller, the key its operation made
 * already, the key a rotation replaces and its heir, the app --, by cone the positions of the request's Spaces gone, and the instant the key
 * would be made at, its holder's grant to come.
 */
export type KeyAsked = DelegationAfter & { readonly spacesGone: SpacesGone; readonly madeAt: number };

/**
 * What a key's dry run reads, in the one statement it makes, as its issue's or its rotation's write and the read after it read them, so that
 * it is answered as that write would be, in its order -- the operation asked again, the key replaced, the app, the end, the Spaces -- and
 * writes nothing. `replaces` null for an issue; `at` the instant its end is held to.
 */
export async function readKeyAsked(db: Executor, proof: SessionProof, projectId: string, ask: {
    readonly appId: string; readonly spaceIds: readonly string[]; readonly readSpaceIds: readonly string[]; readonly keyDigest: string; readonly replaces: string | null;
    readonly at: number;
}): Promise<KeyAsked> {
    const [row] = await rowsOf<AdministrationCallerRow & {
        operation: KeyJson | null; replaced: KeyJson | null; heir: string | null; appLive: boolean; spacesGone: number[] | null; readSpacesGone: number[] | null;
        madeAt: Date | string;
    }>(db, sql`WITH ${administrationCallerCte(db, proof, projectId)}
SELECT ${CALLER_COLUMNS},
    (SELECT ${KEY_JSON('k')} FROM core.api_keys k WHERE k.held_by = caller.subject AND k.idempotency_key_digest = ${ask.keyDigest}) AS "operation",
    (SELECT ${KEY_JSON('o')} FROM core.api_keys o WHERE o.key_id = ${ask.replaces}::pg_catalog.text AND o.project_id = ${projectId}) AS "replaced",
    (SELECT h.key_id FROM core.api_keys h WHERE h.replaces = ${ask.replaces}::pg_catalog.text) AS "heir",
    EXISTS (SELECT 1 FROM core.apps p WHERE p.project_id = ${projectId} AND p.app_id = ${ask.appId} AND p.deleted_at IS NULL) AS "appLive",
    ${spacesGone(projectId, texts(ask.spaceIds))} AS "spacesGone",
    ${spacesGone(projectId, texts(ask.readSpaceIds))} AS "readSpacesGone",
    ${madeAtOf(projectId, sql`caller.subject`, ask.at)} AS "madeAt"
FROM caller`);
    return {
        caller: administrationCallerOf(row),
        operation: row?.operation == null ? null : { key: keyOf(row.operation), fingerprint: row.operation.fingerprint, replaced: null },
        replaced: row?.replaced == null ? null : keyOf(row.replaced),
        heir: row?.heir ?? null,
        appLive: row?.appLive === true,
        spacesGone: { spaces: row?.spacesGone ?? null, readSpaces: row?.readSpacesGone ?? null },
        madeAt: row === undefined ? ask.at : new Date(row.madeAt).getTime(),
    };
}

/**
 * A key's revocation, its caller read beside it: how many keys of its lineage not ended at its instant it revoked, whether the key is the
 * project's at all, and whether its lineage moved while the statement waited -- an heir committed, a key revoked or shortened by another --,
 * nothing then written.
 */
export type KeyRevocationRead = { readonly caller: AdministrationCaller; readonly revoked: number; readonly present: boolean; readonly moved: boolean };

/**
 * The revocation of the key `keyId` of `projectId` at `at` and of every key of its app and lineage not revoked yet, one a clock ended among
 * them, for the administrator `proof` names, in one statement: rows locked in key order, counted with an audit line where not ended at `at`;
 * where another write changed a row of the lineage while it waited, it writes nothing, and says so.
 */
export async function revokeKeyStatement(db: Executor, proof: SessionProof, projectId: string, keyId: string, at: number): Promise<KeyRevocationRead> {
    const of = sql.raw(`o.project_id = l.project_id AND o.app_id = l.app_id AND o.lineage_id = l.lineage_id AND o.revoked_at IS NULL`);
    const [row] = await rowsOf<AdministrationCallerRow & { revoked: number; present: boolean; moved: boolean | null }>(db, sql`WITH ${administrationCallerCte(db, proof, projectId)},
admin AS (${ADMINISTERING_CALLER}),
lineage AS (
    SELECT n.project_id, n.app_id, n.lineage_id FROM core.api_keys n WHERE n.key_id = ${keyId} AND n.project_id = ${projectId} AND EXISTS (SELECT 1 FROM admin)
),
seen AS (SELECT o.key_id, o.ctid AS place FROM core.api_keys o JOIN lineage l ON ${of}),
held AS MATERIALIZED (SELECT o.key_id, o.ctid AS place FROM core.api_keys o JOIN lineage l ON ${of} ORDER BY o.key_id FOR NO KEY UPDATE OF o),
moved AS MATERIALIZED (SELECT EXISTS ((SELECT s.key_id, s.place FROM seen s) EXCEPT (SELECT h.key_id, h.place FROM held h)) AS moved),
rev AS (
    UPDATE core.api_keys k SET revoked_at = greatest(${iso(at)}::pg_catalog.timestamptz, k.created_at)
    FROM held h, admin, moved m
    WHERE k.key_id = h.key_id AND NOT m.moved
    RETURNING k.key_id, k.project_id, admin.subject AS revoked_by, k.expires_at > ${iso(at)}::pg_catalog.timestamptz AS holding
),
audit AS (
    INSERT INTO core.audit_logs (project_id, actor_kind, actor_id, action, target_collection, target_doc_path)
    SELECT r.project_id, 'subject', r.revoked_by, 'api_key_revoked', 'api_keys', 'api_keys:' || r.key_id FROM rev r WHERE r.holding
    RETURNING id
)
SELECT ${CALLER_COLUMNS}, (SELECT pg_catalog.count(*) FROM rev WHERE rev.holding)::pg_catalog.int4 AS "revoked",
    EXISTS (SELECT 1 FROM core.api_keys k WHERE k.key_id = ${keyId} AND k.project_id = ${projectId}) AS "present",
    (SELECT m.moved FROM moved m) AS "moved"
FROM caller`);
    return { caller: administrationCallerOf(row), revoked: row?.revoked ?? 0, present: row?.present === true, moved: row?.moved === true };
}

/**
 * A page of a project's keys, in the order of their ids, after `after`, `limit` of them at most, read with the caller in one
 * statement: none read for a caller that does not administer it. Each revoked as KEY_JSON says what holds: a key of a removed app
 * revoked, whatever its row says.
 */
export async function listKeysStatement(db: Executor, proof: SessionProof, projectId: string, after: string | null, limit: number): Promise<{ readonly caller: AdministrationCaller; readonly keys: readonly KeyRecord[] | null }> {
    const [row] = await rowsOf<AdministrationCallerRow & { page: KeyJson[] | null }>(db, sql`WITH ${administrationCallerCte(db, proof, projectId)}
SELECT ${CALLER_COLUMNS},
    (SELECT pg_catalog.json_agg(${KEY_JSON('k')} ORDER BY k.key_id) FROM (
        SELECT * FROM core.api_keys p WHERE p.project_id = ${projectId} AND p.key_id > ${after ?? ''} ORDER BY p.key_id LIMIT ${limit}
    ) k WHERE caller.administers) AS "page"
FROM caller`);
    const caller = administrationCallerOf(row);
    return { caller, keys: caller.session === null || !caller.administers ? null : (row?.page ?? []).map(keyOf) };
}

/**
 * A key of the project, revoked or not -- revoked as KEY_JSON says what holds, a key of a removed app whatever its row says --,
 * read with the caller in one statement; null where it is not the project's or the caller administers nothing.
 */
export async function getKeyStatement(db: Executor, proof: SessionProof, projectId: string, keyId: string): Promise<{ readonly caller: AdministrationCaller; readonly key: KeyRecord | null }> {
    const [row] = await rowsOf<AdministrationCallerRow & { key: KeyJson | null }>(db, sql`WITH ${administrationCallerCte(db, proof, projectId)}
SELECT ${CALLER_COLUMNS},
    (SELECT ${KEY_JSON('k')} FROM core.api_keys k WHERE k.key_id = ${keyId} AND k.project_id = ${projectId} AND caller.administers) AS "key"
FROM caller`);
    return { caller: administrationCallerOf(row), key: row?.key == null ? null : keyOf(row.key) };
}

/** What the operator's bar left for a subject, read again after its commit: the barrier, the live sessions, the keys not revoked, the refresh families open. */
export type BarAccount = { readonly barriers: number; readonly liveSessions: number; readonly keysNotRevoked: number; readonly familiesOpen: number };

/** A session's row and its family's under the aliases of the account's statement, as the one predicate reads them. */
const ACCOUNT_CREDENTIAL: CredentialColumns = { audience: sql.raw('s.audience'), subject: sql.raw('s.subject'), parentSessionId: sql.raw('s.parent_session_id') };
const ACCOUNT_FAMILY: HoldingFamilyColumns = { subject: sql.raw('f.subject'), closedAt: sql.raw('f.closed_at'), expiresAt: sql.raw('f.expires_at'), renewedAt: sql.raw('f.renewed_at') };

/**
 * What the bar left for `subject`, at `at`, in one statement: its barrier; its sessions live at `at` -- a bound one by its row, an edge credential by
 * its row and the one predicate (edgeCredential.ts, heldThrough), so that a child minted while the bar revoked its mother, its row unrevoked, fails
 * no bar that held --; the keys it holds not revoked, in every project; its refresh families not closed, live or not: one left is the killer's miss.
 */
export async function readBarAccount(db: Executor, subject: string, at: number): Promise<BarAccount> {
    const [row] = await rowsOf<{ barriers: number; liveSessions: number; keysNotRevoked: number; familiesOpen: number }>(db, sql`SELECT
    (SELECT pg_catalog.count(*) FROM core.authentication_barriers b WHERE b.subject = ${subject})::pg_catalog.int4 AS "barriers",
    (SELECT pg_catalog.count(*) FROM core.authentication_sessions s LEFT JOIN core.oauth_refresh_families f ON f.refresh_family_id = s.refresh_family_id
        WHERE s.subject = ${subject} AND s.revoked_at IS NULL AND s.expires_at > ${iso(at)}::pg_catalog.timestamptz
        AND (s.profile = 'bound' OR ${heldThrough(ACCOUNT_CREDENTIAL, ACCOUNT_FAMILY, at)}))::pg_catalog.int4 AS "liveSessions",
    (SELECT pg_catalog.count(*) FROM core.api_keys k WHERE k.held_by = ${subject} AND k.revoked_at IS NULL)::pg_catalog.int4 AS "keysNotRevoked",
    (SELECT pg_catalog.count(*) FROM core.oauth_refresh_families f WHERE f.subject = ${subject} AND f.closed_at IS NULL)::pg_catalog.int4 AS "familiesOpen"`);
    return { barriers: row?.barriers ?? 0, liveSessions: row?.liveSessions ?? 0, keysNotRevoked: row?.keysNotRevoked ?? 0, familiesOpen: row?.familiesOpen ?? 0 };
}
