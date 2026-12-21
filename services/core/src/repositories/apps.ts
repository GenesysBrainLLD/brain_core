// The apps of a project, read and written in Postgres: the five operations of their CRUD, each one statement, its caller's read
// carried beside its write (administration.ts, administrationCallerCte), so that the route answers its refusals in their order and
// writes on one snapshot, two round trips. Every write is conditioned on the administrator's session (administration.ts,
// ADMINISTERING_CALLER), and the audit row selects from the row written, never beside it: in Postgres a writing CTE runs to its end
// whether its result is read or not. A creation names its operation (services/core/src/http/administrationOperation.ts). A removal is
// a tombstone whose statement revokes the app's keys, locked after the app's row, as a job's commit takes them (spaceWriteFacts.ts,
// readSpaceWriteFactsOfKeys); a key issued, rotated or adopted while the removal waited keeps revoked_at NULL, missed by its count,
// for one statement cannot read what commits during its own wait and one more is past its declared cost; the key holds nowhere, its
// reads reading the app's tombstone. Lessons: services/core/src/http/appRoutes.test.ts. The instant is the caller's; a failure is
// reduced to its code (AppStoreFailure).

import { sql, type SQL } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import type { HostApproval } from '../../../../packages/masker-wire/src/index.ts';
import type { ClearPolicy } from '../keys/apiKeys.ts';
import type { APP_KINDS } from '../schema/identity-access.ts';
import type { SessionProof } from '../session/ports.ts';
import { ADMINISTERING_CALLER, administrationCallerCte, administrationCallerOf, CALLER_COLUMNS, type AdministrationCaller, type AdministrationCallerRow } from './administration.ts';
import { errorChain } from './postgresError.ts';
import { batchAdded } from './stepAsks.ts';

/**
 * An app's statement failed, reduced to a code, for the driver's error carries every parameter: the first a cause under the failure
 * carries, else none.
 */
export class AppStoreFailure extends Error {
    readonly code: string | null;
    constructor(code: string | null) {
        super(`an app's statement failed${code === null ? '' : `: ${code}`}`);
        this.name = 'AppStoreFailure';
        this.code = code;
    }
}

/** The statement's rows, or its failure as an AppStoreFailure, its parameters left behind. */
async function rowsOf<T>(db: Executor, statement: SQL): Promise<T[]> {
    try {
        return await db.execute(statement) as unknown as T[];
    } catch (error) {
        for (const e of errorChain(error)) {
            if (typeof e.code === 'string') throw new AppStoreFailure(e.code);
        }
        throw new AppStoreFailure(null);
    }
}

export type AppKind = typeof APP_KINDS[number];

/** An app as its row holds it. */
export type App = {
    readonly appId: string;
    readonly projectId: string;
    readonly name: string;
    readonly kind: AppKind;
    readonly mcpClientId: string | null;
    readonly clear: ClearPolicy;
    /** For an mcp_client, whether an administrator approved its host for the clear; none for an agent. */
    readonly approval: HostApproval | null;
    readonly requestsPerMinute: number | null;
    readonly revision: number;
    readonly createdAt: Date;
    /** Whether it is removed: a tombstone a creation asked again can still name. */
    readonly removed: boolean;
};

/** An app's row as the statements hand it back: one JSON object, its instants as text. */
const APP_JSON = (alias: string): SQL => sql.raw(`pg_catalog.json_build_object('appId', ${alias}.app_id, 'projectId', ${alias}.project_id, 'name', ${alias}.name,
    'kind', ${alias}.kind, 'mcpClientId', ${alias}.mcp_client_id, 'clear', ${alias}.clear_policy, 'approval', ${alias}.clear_approval, 'requestsPerMinute', ${alias}.requests_per_minute,
    'revision', ${alias}.revision, 'createdAt', ${alias}.created_at, 'removed', ${alias}.deleted_at IS NOT NULL, 'fingerprint', ${alias}.request_fingerprint)`);

type AppJson = Omit<App, 'createdAt'> & { readonly createdAt: string; readonly fingerprint: string };

/** An app's JSON, as the app it is. */
function appOf(json: AppJson): App {
    return Object.freeze({
        appId: json.appId, projectId: json.projectId, name: json.name, kind: json.kind, mcpClientId: json.mcpClientId, clear: json.clear, approval: json.approval,
        requestsPerMinute: json.requestsPerMinute, revision: json.revision, createdAt: new Date(json.createdAt), removed: json.removed,
    });
}

/** The operation a creation names: the digest of its Idempotency-Key and its request's fingerprint. */
export type Operation = { readonly keyDigest: string; readonly fingerprint: string };

/** An app's row named by an operation, and the fingerprint its creation had. */
export type NamedApp = { readonly app: App; readonly fingerprint: string };

/** A new app, as its creation asks for it. */
export type NewApp = {
    readonly appId: string;
    readonly projectId: string;
    readonly name: string;
    readonly kind: AppKind;
    readonly mcpClientId: string | null;
    readonly clear: ClearPolicy;
    readonly requestsPerMinute: number | null;
    /** The creation's instant, epoch milliseconds. */
    readonly at: number;
    readonly operation: Operation;
};

/** What a creation's statement came to: its caller, the app it created, or the one its operation named already. */
export type AppCreation = { readonly caller: AdministrationCaller; readonly created: App | null; readonly named: NamedApp | null };

const named = (json: AppJson | null): NamedApp | null => (json === null ? null : { app: appOf(json), fingerprint: json.fingerprint });

type CallerRow = AdministrationCallerRow;

/**
 * An administrator's audit line of an act on an app, chained to the rows `from` names: none written, none audited. Stamped as it is
 * written, after any change of the app's row it waited for, as an approval's line is, so that the two order alike; its year from that
 * instant. A removal's keeps the level and an MCP host's approval the app had, `<level>` or `<level> <approval>`, for the project's life.
 */
function auditOf(action: 'app_created' | 'app_updated' | 'app_deleted', from: string, actor: string): SQL {
    const [before, end] = action === 'app_deleted'
        ? ["w.clear_policy || coalesce(' ' || w.clear_approval, '')", "'infinity'::pg_catalog.timestamptz"] : ['NULL', "l.at + interval '365 days'"];
    return sql.raw(`audit AS (
    INSERT INTO core.audit_logs (project_id, actor_kind, actor_id, action, target_collection, target_doc_path, before_state, occurred_at, expires_at)
    SELECT l.project_id, 'subject', l.actor_id, '${action}', 'apps', 'apps:' || l.app_id, l.before_state, l.at, ${end}
    FROM (SELECT w.project_id, w.app_id, ${actor} AS actor_id, ${before} AS before_state, pg_catalog.clock_timestamp() AS at FROM ${from} w OFFSET 0) l
    RETURNING id
)`);
}

/**
 * Creates the app `app` names, for the administrator the session `proof` names, in one statement: inserted from its administrator, or
 * nothing; on the operation the creator named already, nothing, and the row it names read beside.
 */
export async function createApp(db: Executor, proof: SessionProof, app: NewApp): Promise<AppCreation> {
    const statement = sql`WITH ${administrationCallerCte(db, proof, app.projectId)},
admin AS (${ADMINISTERING_CALLER}),
ins AS (
    INSERT INTO core.apps (app_id, project_id, name, kind, mcp_client_id, requests_per_minute, clear_policy, clear_approval, created_at, created_by, idempotency_key_digest,
        request_fingerprint)
    SELECT ${app.appId}, ${app.projectId}, ${app.name}, ${app.kind}, ${app.mcpClientId}::pg_catalog.text, ${app.requestsPerMinute}::pg_catalog.int4, ${app.clear},
        ${app.kind === 'mcp_client' ? 'unverified' : null}::pg_catalog.text, ${new Date(app.at).toISOString()}::pg_catalog.timestamptz, admin.subject,
        ${app.operation.keyDigest}, ${app.operation.fingerprint}
    FROM admin
    ON CONFLICT (created_by, idempotency_key_digest) DO NOTHING
    RETURNING *
),
${auditOf('app_created', 'ins', 'w.created_by')}
SELECT ${CALLER_COLUMNS},
    (SELECT ${APP_JSON('i')} FROM ins i) AS "created",
    (SELECT ${APP_JSON('a')} FROM core.apps a, admin WHERE a.created_by = admin.subject AND a.idempotency_key_digest = ${app.operation.keyDigest}) AS "named"
FROM caller`;
    const [row] = await rowsOf<CallerRow & { created: AppJson | null; named: AppJson | null }>(db, statement);
    return { caller: administrationCallerOf(row), created: row?.created == null ? null : appOf(row.created), named: named(row?.named ?? null) };
}

/** What a creation that met another of its operation in flight reads again: its caller, as the creation's statement read it, and the app the operation names. */
export type AppOperationRead = { readonly caller: AdministrationCaller; readonly named: NamedApp | null };

/**
 * The app the operation `keyDigest` of `subject` names, read with its caller -- the session `proof` names and its facts in
 * `projectId`, the caller's CTE the creation's statement carries -- in one statement: what a creation that met another of its
 * operation in flight reads, outside the snapshot that did not see the winner's row. No lock, no write.
 */
export async function readAppOperation(db: Executor, proof: SessionProof, projectId: string, subject: string, keyDigest: string): Promise<AppOperationRead> {
    const [row] = await rowsOf<CallerRow & { named: AppJson | null }>(db, sql`WITH ${administrationCallerCte(db, proof, projectId)}
SELECT ${CALLER_COLUMNS},
    (SELECT ${APP_JSON('a')} FROM core.apps a WHERE a.created_by = ${subject} AND a.idempotency_key_digest = ${keyDigest}) AS "named"
FROM caller`);
    return { caller: administrationCallerOf(row), named: named(row?.named ?? null) };
}

/** A page of a project's apps, in the order of their ids, after `cursor`; null for a caller that administers nothing, which reads none. */
export type AppsPage = { readonly caller: AdministrationCaller; readonly apps: readonly App[] | null };

/** The live apps of `projectId` after `after`, `limit` of them at most, read with the caller in one statement: none read for a caller that does not administer it. */
export async function listApps(db: Executor, proof: SessionProof, projectId: string, after: string | null, limit: number): Promise<AppsPage> {
    const [row] = await rowsOf<CallerRow & { page: AppJson[] | null }>(db, sql`WITH ${administrationCallerCte(db, proof, projectId)}
SELECT ${CALLER_COLUMNS},
    (SELECT pg_catalog.json_agg(${APP_JSON('a')} ORDER BY a.app_id) FROM (
        SELECT * FROM core.apps p WHERE p.project_id = ${projectId} AND p.deleted_at IS NULL AND p.app_id > ${after ?? ''}
        ORDER BY p.app_id LIMIT ${limit}
    ) a WHERE caller.administers) AS "page"
FROM caller`);
    const caller = administrationCallerOf(row);
    return { caller, apps: caller.session === null || !caller.administers ? null : (row?.page ?? []).map(appOf) };
}

/** An app read with its caller in one statement: null where it is absent, removed, of another project, or the caller administers nothing. */
export async function getApp(db: Executor, proof: SessionProof, projectId: string, appId: string): Promise<{ readonly caller: AdministrationCaller; readonly app: App | null }> {
    const [row] = await rowsOf<CallerRow & { app: AppJson | null }>(db, sql`WITH ${administrationCallerCte(db, proof, projectId)}
SELECT ${CALLER_COLUMNS},
    (SELECT ${APP_JSON('a')} FROM core.apps a WHERE a.project_id = ${projectId} AND a.app_id = ${appId} AND a.deleted_at IS NULL AND caller.administers) AS "app"
FROM caller`);
    return { caller: administrationCallerOf(row), app: row?.app == null ? null : appOf(row.app) };
}

/**
 * What an update changes: each member given, the others left; `limits` given sets the limit, or takes it away; `approval`, an
 * mcp_client's alone, its host's approval for the clear.
 */
export type AppPatch = {
    readonly name?: string;
    readonly clear?: ClearPolicy;
    readonly limits?: { readonly requestsPerMinute: number | null };
    readonly approval?: HostApproval;
};

/**
 * What an update's statement came to: its caller, the app updated, or the revision the app has now -- null for no live app --, and
 * whether the approval it asked for named an agent's app, which has no host to approve.
 */
export type AppUpdate = { readonly caller: AdministrationCaller; readonly updated: App | null; readonly currentRevision: number | null; readonly noHost: boolean };

/**
 * Updates the live app `appId` of `projectId` at `revision` (any for null, If-Match's `*`), its revision one more, for the administrator the session `proof` names,
 * in one statement: its row taken first, the name and the approval it replaces read there after any write it waited for -- a name changed counted, its project's row
 * last (stepAsks.ts), an approval's line where it changes --; an agent's app approved, nothing; else the app's revision and kind now, read FOR SHARE.
 */
export async function updateApp(db: Executor, proof: SessionProof, projectId: string, appId: string, revision: number | null, patch: AppPatch): Promise<AppUpdate> {
    const limitsGiven = patch.limits !== undefined;
    const approval = patch.approval ?? null;
    const renamed = batchAdded(projectId, sql`pg_catalog.statement_timestamp()`, sql`SELECT NULL::pg_catalog.text WHERE false`,
        { deletion: false, counted: sql`EXISTS (SELECT 1 FROM upd u WHERE u.name IS DISTINCT FROM u.name_before)`, after: ['upd', 'audit', 'approved'] });
    const [row] = await rowsOf<CallerRow & { updated: AppJson | null; current: { readonly revision: number; readonly host: boolean } | null }>(db, sql`WITH ${administrationCallerCte(db, proof, projectId)},
admin AS (${ADMINISTERING_CALLER}),
held AS (
    SELECT a.app_id, a.kind, a.name, a.clear_approval FROM core.apps a
    WHERE a.project_id = ${projectId} AND a.app_id = ${appId} AND a.deleted_at IS NULL AND (${revision}::pg_catalog.int4 IS NULL OR a.revision = ${revision}::pg_catalog.int4)
        AND EXISTS (SELECT 1 FROM admin)
    FOR NO KEY UPDATE
),
upd AS (
    UPDATE core.apps a SET name = coalesce(${patch.name ?? null}::pg_catalog.text, a.name), clear_policy = coalesce(${patch.clear ?? null}::pg_catalog.text, a.clear_policy),
        requests_per_minute = CASE WHEN ${limitsGiven}::pg_catalog.bool THEN ${patch.limits?.requestsPerMinute ?? null}::pg_catalog.int4 ELSE a.requests_per_minute END,
        clear_approval = coalesce(${approval}::pg_catalog.text, a.clear_approval), revision = a.revision + 1
    FROM admin, held h
    WHERE a.project_id = ${projectId} AND a.app_id = ${appId} AND a.app_id = h.app_id AND (${approval}::pg_catalog.text IS NULL OR h.kind = 'mcp_client')
    RETURNING a.*, admin.subject AS updated_by, h.name AS name_before, h.clear_approval AS approval_before
),
${auditOf('app_updated', 'upd', 'w.updated_by')},
approved AS (
    INSERT INTO core.audit_logs (project_id, actor_kind, actor_id, action, target_collection, target_doc_path, before_state, after_state, occurred_at, expires_at)
    SELECT u.project_id, 'subject', u.updated_by, 'host_approval_changed', 'apps', 'apps:' || u.app_id, u.approval_before, u.clear_approval,
        pg_catalog.clock_timestamp(), 'infinity'::pg_catalog.timestamptz
    FROM upd u WHERE u.clear_approval <> u.approval_before
    RETURNING id
),
${renamed.cte}
SELECT ${CALLER_COLUMNS},
    (SELECT ${APP_JSON('u')} FROM upd u) AS "updated",
    (SELECT pg_catalog.json_build_object('revision', a.revision, 'host', a.kind = 'mcp_client') FROM core.apps a WHERE a.project_id = ${projectId} AND a.app_id = ${appId}
        AND a.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM upd) AND EXISTS (SELECT 1 FROM admin) FOR SHARE) AS "current"
FROM caller`);
    const current = row?.current ?? null;
    return {
        caller: administrationCallerOf(row), updated: row?.updated == null ? null : appOf(row.updated), currentRevision: current?.revision ?? null,
        noHost: approval !== null && current !== null && !current.host,
    };
}

/** What a removal's statement came to: its caller; whether it removed the app now, how many of its keys it revoked, and whether the app is the project's at all. */
export type AppRemoval = { readonly caller: AdministrationCaller; readonly removed: boolean; readonly keysRevoked: number; readonly present: boolean };

/**
 * Removes the live app `appId` of `projectId` at `at`, epoch milliseconds, for the administrator the session `proof` names, and
 * revokes its keys, in one statement: the tombstone from its administrator, the keys from the tombstone, the audit from the tombstone.
 * The keys its snapshot sees: one committed while it waited keeps its row unrevoked, and is read revoked (the module's header).
 */
export async function deleteApp(db: Executor, proof: SessionProof, projectId: string, appId: string, at: number): Promise<AppRemoval> {
    const instant = new Date(at).toISOString();
    const [row] = await rowsOf<CallerRow & { removed: number; revoked: number; present: boolean }>(db, sql`WITH ${administrationCallerCte(db, proof, projectId)},
admin AS (${ADMINISTERING_CALLER}),
gone AS (
    UPDATE core.apps a SET deleted_at = greatest(${instant}::pg_catalog.timestamptz, a.created_at), deleted_by = admin.subject
    FROM admin
    WHERE a.project_id = ${projectId} AND a.app_id = ${appId} AND a.deleted_at IS NULL
    RETURNING a.project_id, a.app_id, a.deleted_by, a.clear_policy, a.clear_approval
),
revoked AS (
    UPDATE core.api_keys k SET revoked_at = greatest(${instant}::pg_catalog.timestamptz, k.created_at)
    WHERE k.key_id IN (SELECT o.key_id FROM core.api_keys o WHERE o.revoked_at IS NULL
        AND EXISTS (SELECT 1 FROM gone g WHERE g.project_id = o.project_id AND g.app_id = o.app_id) ORDER BY o.key_id FOR UPDATE)
    RETURNING k.key_id
),
${auditOf('app_deleted', 'gone', 'w.deleted_by')}
SELECT ${CALLER_COLUMNS},
    (SELECT pg_catalog.count(*) FROM gone)::pg_catalog.int4 AS "removed",
    (SELECT pg_catalog.count(*) FROM revoked)::pg_catalog.int4 AS "revoked",
    EXISTS (SELECT 1 FROM core.apps a WHERE a.project_id = ${projectId} AND a.app_id = ${appId}) AS "present"
FROM caller`);
    return { caller: administrationCallerOf(row), removed: (row?.removed ?? 0) > 0, keysRevoked: row?.revoked ?? 0, present: row?.present === true };
}
