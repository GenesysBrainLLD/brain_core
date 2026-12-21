// A person's requests of the project's administrators about herself (core.person_requests), in Postgres: her erasure, naming one of her
// identities, or her account, a member's alone; or a veto, naming two. WHO ASKS: a member of the project with her session -- its owner, an
// administrator or a member of a live Space (administration.ts, administrationCallerParts) --, in one statement that reads her beside its
// write; or an end user through her app's key, the key read by its digest and her row first (endUsers.ts), then the write under the key read
// again. AN ASKING THAT MAY WRITE a new request holds the project's erasure mark FOR SHARE, refused at once (55P03) where an erasure holds it,
// and writes only where it has not moved (sealedIngestFacts.ts, erasureMarkHeld), so that no request names her after her erasure and none waits
// on one; the same request asked again is the one its statement's snapshot holds (asked_digest), answered with no mark taken. An administrator
// lists and closes.

import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import type { ApiKey, ApiKeyProof } from '../keys/apiKeys.ts';
import type { SessionProof } from '../session/ports.ts';
import {
    administrationCallerCte, administrationCallerOf, AGAIN_COLUMNS, CALLER_COLUMNS, callerAgain, instant, writeCallerOf,
    type AdministrationCaller, type AdministrationCallerRow, type WriteCallerRow,
} from './administration.ts';
import { apiKeyOf, keyRefused, liveApiKey, presentedApiKey, type ApiKeyRefusal } from './apiKeys.ts';
import { namedEndUser } from './endUsers.ts';
import { errorChain } from './postgresError.ts';
import { erasureMarkColumn, erasureMarkHeld } from './sealedIngestFacts.ts';

/** A statement of a person's requests failed, reduced to a code: the first a cause under the failure carries, else none. */
export class PersonRequestFailure extends Error {
    readonly code: string | null;
    constructor(code: string | null) {
        super(`a statement of a person's requests failed${code === null ? '' : `: ${code}`}`);
        this.name = 'PersonRequestFailure';
        this.code = code;
    }
}

async function rowsOf<T>(db: Executor, statement: SQL): Promise<T[]> {
    try {
        return await db.execute(statement) as unknown as T[];
    } catch (error) {
        for (const e of errorChain(error)) {
            if (typeof e.code === 'string') throw new PersonRequestFailure(e.code);
        }
        throw new PersonRequestFailure(null);
    }
}

/** What a person asks of her identities: her erasure, of one; or a veto between two, the smaller first. */
export type AskedOfIdentities = { readonly kind: 'erasure'; readonly identity: string; readonly other: null } | { readonly kind: 'veto'; readonly identity: string; readonly other: string };

/** What a member asks: of her identities, or the erasure of what she wrote, by her account, which she is. */
export type Asked = AskedOfIdentities | { readonly kind: 'account'; readonly identity: null; readonly other: null };

/** A request as its row holds it: nothing of who asked but its kind and id, which the administrators' list alone shows, the id none once an erasure by account or an end user's deletion took it. */
export type PersonRequest = {
    readonly requestId: string; readonly kind: string; readonly identity: string | null; readonly other: string | null; readonly state: string;
    readonly askedAt: Date; readonly closedAt: Date | null; readonly askedBy: { readonly kind: string; readonly id: string | null };
};

type RequestJson = { requestId: string; kind: string; identity: string | null; other: string | null; state: string; askedAt: string; closedAt: string | null; ownerKind: string; ownerId: string | null };

const REQUEST_JSON = (alias: string) => sql.raw(`pg_catalog.json_build_object('requestId', ${alias}.request_id, 'kind', ${alias}.kind, 'identity', ${alias}.identity,
    'other', ${alias}.other, 'state', ${alias}.state, 'askedAt', ${alias}.asked_at, 'closedAt', ${alias}.closed_at, 'ownerKind', ${alias}.owner_kind, 'ownerId', ${alias}.owner_id)`);

const requestOf = (json: RequestJson | null | undefined): PersonRequest | null => (json == null ? null : Object.freeze({
    requestId: json.requestId, kind: json.kind, identity: json.identity, other: json.other, state: json.state, askedAt: new Date(json.askedAt),
    closedAt: json.closedAt === null ? null : new Date(json.closedAt), askedBy: Object.freeze({ kind: json.ownerKind, id: json.ownerId }),
}));

/** The digest of a request, who asked it, its kind and its identities: what the same request asked again finds it by. */
const askedDigest = (ownerKind: SQLWrapper, ownerId: SQLWrapper, asked: Asked): SQL => sql`pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.jsonb_build_array(
    ${ownerKind}::pg_catalog.text, ${ownerId}::pg_catalog.text, ${asked.kind}::pg_catalog.text, ${asked.identity}::pg_catalog.text, ${asked.other}::pg_catalog.text)::pg_catalog.text, 'UTF8')), 'hex')`;

/** Whether the project holds every identity the request names, as the administrators' operations on them read it. */
const identitiesHeld = (projectId: string, asked: AskedOfIdentities): SQL => sql`(EXISTS (SELECT 1 FROM core.entity_identity e WHERE e.project_id = ${projectId} AND e.entity_id = ${asked.identity})
    AND (${asked.other}::pg_catalog.text IS NULL OR EXISTS (SELECT 1 FROM core.entity_identity e WHERE e.project_id = ${projectId} AND e.entity_id = ${asked.other})))`;

/** A request's asking: its project, the id minted for it, what it asks and its instant, the caller's. */
export type Asking = { readonly projectId: string; readonly requestId: string; readonly asked: Asked; readonly at: number };

/**
 * What an asking wrote: the request made, or the one the same request made before; whether the identities and the mark held, and whether
 * the project holds no row of its mark, a broken database (ErasureMarkMissing), never an erasure meanwhile.
 */
export type AskWritten = {
    readonly held: boolean; readonly markHeld: boolean; readonly markMissing: boolean; readonly made: PersonRequest | null; readonly found: PersonRequest | null;
};

/**
 * The CTEs of an asking's write, after its asker's (`asker`: owner_kind, owner_id, one row where it may ask): the identities held, hers none, the same
 * request in the statement's snapshot, and for a new request of identities the project holds alone the mark held FOR SHARE beside the one the
 * snapshot reads, refused at once where an erasure holds it, so that no asking waits behind one; the request written where it held, unmoved.
 */
function askingCtes(asking: Asking): SQL {
    const { projectId, requestId, asked, at } = asking;
    return sql`named AS (SELECT ${asked.kind === 'account' ? sql`true` : identitiesHeld(projectId, asked)} AS held),
digest AS (SELECT a.owner_kind, a.owner_id, ${askedDigest(sql.raw('a.owner_kind'), sql.raw('a.owner_id'), asked)} AS asked FROM asker a),
found AS (SELECT r.* FROM core.person_requests r, digest d WHERE r.project_id = ${projectId} AND r.asked_digest = d.asked),
held AS (SELECT CASE WHEN EXISTS (SELECT 1 FROM asker) AND (SELECT n.held FROM named n) AND NOT EXISTS (SELECT 1 FROM found) THEN ${erasureMarkHeld(projectId, 'refuse')} END AS mark,
    ${erasureMarkColumn(projectId)} AS seen),
made AS (
    INSERT INTO core.person_requests (project_id, request_id, kind, identity, other, owner_kind, owner_id, asked_digest, asked_at)
    SELECT ${projectId}, ${requestId}, ${asked.kind}, ${asked.identity}, ${asked.other}, d.owner_kind, d.owner_id, d.asked, ${instant(at)} FROM digest d, held h
    WHERE h.mark IS NOT NULL AND h.mark = h.seen
    ON CONFLICT (project_id, asked_digest) DO NOTHING
    RETURNING *
)`;
}

/** The asking's own columns, beside its asker's: whether the identities and the mark held, the request made, and the one already there. */
function askingColumns(): SQL {
    return sql`(SELECT n.held FROM named n) AS "held", (SELECT h.mark IS NOT NULL AND h.mark = h.seen FROM held h) AS "markHeld",
    (SELECT h.seen IS NULL FROM held h) AS "markMissing", (SELECT ${REQUEST_JSON('m')} FROM made m) AS "made", (SELECT ${REQUEST_JSON('f')} FROM found f) AS "found"`;
}

type AskRow = { held: boolean | null; markHeld: boolean | null; markMissing: boolean | null; made: RequestJson | null; found: RequestJson | null };
const askWrittenOf = (row: AskRow | undefined): AskWritten => ({
    held: row?.held === true, markHeld: row?.markHeld === true, markMissing: row?.markMissing === true, made: requestOf(row?.made), found: requestOf(row?.found),
});

/**
 * A member's asking, one statement: her session `proof` names and her facts in the project, read beside the write; the request written
 * where she is a member of the live project, the identities are the project's and the mark held. Her caller's refusal the route's.
 */
export async function askAsMember(db: Executor, proof: SessionProof, asking: Asking): Promise<{ readonly caller: AdministrationCaller } & AskWritten> {
    const [row] = await rowsOf<AdministrationCallerRow & AskRow>(db, sql`WITH ${administrationCallerCte(db, proof, asking.projectId)},
asker AS (SELECT 'subject'::pg_catalog.text AS owner_kind, c.subject AS owner_id FROM caller c WHERE c.session_id IS NOT NULL AND c.project_live AND (c.administers OR c.member)),
${askingCtes(asking)}
SELECT ${CALLER_COLUMNS}, ${askingColumns()} FROM caller`);
    return { caller: administrationCallerOf(row), ...askWrittenOf(row) };
}

/** What an end user's asking read first: no key that holds, and why; or the key, whether she is its app's, and what the write would find. */
export type AskReadUnderKey =
    | { readonly key: null; readonly reason: ApiKeyRefusal }
    | { readonly key: ApiKey; readonly endUserMinted: boolean; readonly held: boolean; readonly found: PersonRequest | null };

/**
 * An end user's asking, its first statement: the key `proof`'s digest names, held to the proof in memory; her row of the key's app; and,
 * under a key that holds, whether the identities are the project's and the request she asked already. No lock, no write.
 */
export async function readAskUnderKey(db: Executor, proof: ApiKeyProof, endUser: string, projectId: string, asked: AskedOfIdentities): Promise<AskReadUnderKey> {
    const key = presentedApiKey(db, proof).as('presented_key');
    const named = namedEndUser(db, endUser, key);
    const found = sql`(SELECT ${REQUEST_JSON('r')} FROM core.person_requests r WHERE r.project_id = ${projectId}
        AND r.asked_digest = ${askedDigest(sql`'app_end_user'`, named.ownerId, asked)})`;
    let row;
    try {
        [row] = await db.select({
            keyId: key.keyId, projectId: key.projectId, appId: key.appId, lineageId: key.lineageId, heldBy: key.heldBy, spaceIds: key.spaceIds, readSpaceIds: key.readSpaceIds, readClearPolicy: key.readClearPolicy,
            operations: key.operations, keyClearPolicy: key.keyClearPolicy, appClearPolicy: key.appClearPolicy, hostApproval: key.hostApproval, expiresAt: key.expiresAt, appRequestsPerMinute: key.appRequestsPerMinute,
            clientKeyThumbprint: key.clientKeyThumbprint, holds: key.holds,
            endUserMinted: named.minted,
            held: sql<boolean | null>`CASE WHEN ${key.holds} THEN ${identitiesHeld(projectId, asked)} END`,
            found: sql<RequestJson | null>`CASE WHEN ${key.holds} THEN ${found} END`,
        }).from(sql`(SELECT 1) AS presented`).leftJoin(key, sql`true`).leftJoin(named.row, named.on);
    } catch (error) {
        for (const e of errorChain(error)) if (typeof e.code === 'string') throw new PersonRequestFailure(e.code);
        throw new PersonRequestFailure(null);
    }
    const refusal = keyRefused(row, proof);
    if (row === undefined || refusal !== null) return { key: null, reason: refusal ?? 'no_live_key' };
    return { key: apiKeyOf(row as Parameters<typeof apiKeyOf>[0]), endUserMinted: row.endUserMinted === true, held: row.held === true, found: requestOf(row.found) };
}

/**
 * An end user's asking, its write: under the key `proof` names read again holding (liveApiKey), of the project, her row of its app, not deleted
 * since, the request written where the identities are the project's and the mark held. One statement.
 */
export async function askUnderKey(db: Executor, proof: ApiKeyProof, endUser: string, asking: Asking): Promise<{ readonly admitted: boolean; readonly endUserMinted: boolean } & AskWritten> {
    const [row] = await rowsOf<AskRow & { admitted: boolean; minted: boolean }>(db, sql`WITH held_key AS (${liveApiKey(db, proof)}),
asker AS (
    SELECT 'app_end_user'::pg_catalog.text AS owner_kind, e.app_id || '/' || e.end_user_id AS owner_id FROM held_key k
    JOIN core.end_users e ON e.end_user_id = ${endUser}::pg_catalog.text AND e.project_id = k.project_id AND e.app_id = k.app_id AND e.deleted_at IS NULL
    WHERE k.project_id = ${asking.projectId}::pg_catalog.text
),
${askingCtes(asking)}
SELECT EXISTS (SELECT 1 FROM held_key k WHERE k.project_id = ${asking.projectId}::pg_catalog.text) AS "admitted", EXISTS (SELECT 1 FROM asker) AS "minted", ${askingColumns()}`);
    return { admitted: row?.admitted === true, endUserMinted: row?.minted === true, ...askWrittenOf(row) };
}

/** A request the person reads, a member's by her session: her caller, and the request of the project she asked, none of another's. */
export async function readRequestAsMember(db: Executor, proof: SessionProof, projectId: string, requestId: string): Promise<{ readonly caller: AdministrationCaller; readonly request: PersonRequest | null }> {
    const [row] = await rowsOf<AdministrationCallerRow & { found: RequestJson | null }>(db, sql`WITH ${administrationCallerCte(db, proof, projectId)}
SELECT ${CALLER_COLUMNS}, (SELECT ${REQUEST_JSON('r')} FROM core.person_requests r WHERE r.project_id = ${projectId} AND r.request_id = ${requestId}
    AND r.owner_kind = 'subject' AND r.owner_id = caller.subject) AS "found"
FROM caller`);
    return { caller: administrationCallerOf(row), request: requestOf(row?.found) };
}

/** A request an end user reads through her app's key: the key by its digest, held to the proof in memory, her row, and her request, one statement. */
export async function readRequestUnderKey(db: Executor, proof: ApiKeyProof, endUser: string, projectId: string, requestId: string): Promise<
    { readonly key: null; readonly reason: ApiKeyRefusal } | { readonly key: ApiKey; readonly endUserMinted: boolean; readonly request: PersonRequest | null }> {
    const key = presentedApiKey(db, proof).as('presented_key');
    const named = namedEndUser(db, endUser, key);
    let row;
    try {
        [row] = await db.select({
            keyId: key.keyId, projectId: key.projectId, appId: key.appId, lineageId: key.lineageId, heldBy: key.heldBy, spaceIds: key.spaceIds, readSpaceIds: key.readSpaceIds, readClearPolicy: key.readClearPolicy,
            operations: key.operations, keyClearPolicy: key.keyClearPolicy, appClearPolicy: key.appClearPolicy, hostApproval: key.hostApproval, expiresAt: key.expiresAt, appRequestsPerMinute: key.appRequestsPerMinute,
            clientKeyThumbprint: key.clientKeyThumbprint, holds: key.holds,
            endUserMinted: named.minted,
            found: sql<RequestJson | null>`(SELECT ${REQUEST_JSON('r')} FROM core.person_requests r WHERE r.project_id = ${projectId} AND r.request_id = ${requestId}
                AND r.owner_kind = 'app_end_user' AND r.owner_id = ${named.ownerId})`,
        }).from(sql`(SELECT 1) AS presented`).leftJoin(key, sql`true`).leftJoin(named.row, named.on);
    } catch (error) {
        for (const e of errorChain(error)) if (typeof e.code === 'string') throw new PersonRequestFailure(e.code);
        throw new PersonRequestFailure(null);
    }
    const refusal = keyRefused(row, proof);
    if (row === undefined || refusal !== null) return { key: null, reason: refusal ?? 'no_live_key' };
    return { key: apiKeyOf(row as Parameters<typeof apiKeyOf>[0]), endUserMinted: row.endUserMinted === true, request: requestOf(row.found) };
}

/** A page of the project's open requests: its caller, whether the request it starts after is one of the project's, its entries, whether more follow. */
export type RequestsPage = { readonly caller: AdministrationCaller; readonly known: boolean; readonly entries: readonly PersonRequest[]; readonly more: boolean };

/**
 * The open requests of `projectId`, oldest first, `limit` at most after the request `after`, for whoever administers it: one statement, its
 * caller read beside, nothing for one who does not.
 */
export async function listPersonRequests(db: Executor, proof: SessionProof, projectId: string, after: string | null, limit: number): Promise<RequestsPage> {
    const [row] = await rowsOf<AdministrationCallerRow & { known: boolean; page: RequestJson[] | null }>(db, sql`WITH ${administrationCallerCte(db, proof, projectId)},
start AS (SELECT s.asked_at, s.request_id FROM core.person_requests s WHERE s.project_id = ${projectId} AND s.request_id = ${after}::pg_catalog.text)
SELECT ${CALLER_COLUMNS}, (${after}::pg_catalog.text IS NULL OR EXISTS (SELECT 1 FROM start)) AS "known",
    (SELECT pg_catalog.json_agg(${REQUEST_JSON('p')} ORDER BY p.asked_at, p.request_id) FROM (
        SELECT r.* FROM core.person_requests r, caller c WHERE r.project_id = ${projectId} AND r.state = 'open' AND c.administers
            AND (${after}::pg_catalog.text IS NULL OR (r.asked_at, r.request_id) > (SELECT s.asked_at, s.request_id FROM start s))
        ORDER BY r.asked_at, r.request_id LIMIT ${limit + 1}
    ) p) AS "page"
FROM caller`);
    const read = (row?.page ?? []).map(requestOf).filter((request): request is PersonRequest => request !== null);
    return { caller: administrationCallerOf(row), known: row?.known === true, entries: read.slice(0, limit), more: read.length > limit };
}

/** What a closure came to: its caller, the request closed now, and the request as it stands, none where the project holds no such request. */
export type RequestClosed = { readonly caller: AdministrationCaller; readonly closed: PersonRequest | null; readonly found: PersonRequest | null };

/**
 * Closes the open request `requestId`, done or refused, for the administrator the session `proof` names, behind their own lock (callerAgain),
 * with its audit line chained to the row it closed, which names the request and never her: one statement. Its instant is never before
 * its asking's, which another replica's clock may have stamped later.
 */
export async function closePersonRequest(db: Executor, proof: SessionProof, projectId: string, requestId: string, outcome: 'done' | 'refused', at: number): Promise<RequestClosed> {
    const [row] = await rowsOf<WriteCallerRow & { closed: RequestJson | null; found: RequestJson | null }>(db, sql`WITH ${administrationCallerCte(db, proof, projectId)},
${callerAgain(db, proof, projectId)},
closed AS (
    UPDATE core.person_requests r SET state = ${outcome}, closed_by = admin.subject, closed_at = greatest(${instant(at)}, r.asked_at)
    FROM admin WHERE r.project_id = ${projectId} AND r.request_id = ${requestId} AND r.state = 'open'
    RETURNING r.*
),
audit AS (
    INSERT INTO core.audit_logs (project_id, actor_kind, actor_id, action, target_collection, target_doc_path)
    SELECT w.project_id, 'subject', w.closed_by, 'person_request_closed', 'person_requests', 'person_requests:' || w.request_id FROM closed w
    RETURNING id
)
SELECT ${CALLER_COLUMNS}, ${AGAIN_COLUMNS}, (SELECT ${REQUEST_JSON('w')} FROM closed w) AS "closed",
    (SELECT ${REQUEST_JSON('r')} FROM core.person_requests r WHERE r.project_id = ${projectId} AND r.request_id = ${requestId} AND caller.administers) AS "found"
FROM caller`);
    return { caller: writeCallerOf(row), closed: requestOf(row?.closed), found: requestOf(row?.found) };
}
