// The closing grants of a project, in Postgres (core.closing_grants): writers of the project, apps by their ids or keys by their lineage,
// whose proofs close each other's statements of one type or in one Space, each given by the project's owner or an administrator with who
// and when, and ended by its deletion, which leaves no tombstone. A creation and a deletion are one statement each, the caller's read carried
// beside the write (administration.ts, administrationCallerCte), the write conditioned on the administrator behind their own lock
// (callerAgain), its audit line chained to the row it wrote or deleted; a creation holds, in its statement, each writer to an app of the
// project not removed or to a key's lineage of it, and its scope to a type of the catalog or a live Space, and one that waited on another of
// its operation reads the grant that one made in a statement of its own. The list is one statement. The instant is the caller's; a failure
// is reduced to its code, since the driver's error carries every parameter. Lessons: services/core/src/http/peopleRoutes.test.ts.

import { sql, type SQL } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import type { SessionProof } from '../session/ports.ts';
import {
    administrationCallerCte, administrationCallerOf, AGAIN_COLUMNS, CALLER_COLUMNS, callerAgain, instant, writeCallerOf, type AdministrationCaller,
    type AdministrationCallerRow, type WriteCallerRow,
} from './administration.ts';
import { errorChain } from './postgresError.ts';
import { textList } from './registryWrite.ts';

/** A statement of a project's closing grants failed, reduced to a code: the first a cause under the failure carries, else none. */
export class ClosingGrantStoreFailure extends Error {
    readonly code: string | null;
    constructor(code: string | null) {
        super(`a statement of a project's closing grants failed${code === null ? '' : `: ${code}`}`);
        this.name = 'ClosingGrantStoreFailure';
        this.code = code;
    }
}

/** The statement's rows, or its failure as a ClosingGrantStoreFailure, its parameters left behind. */
async function rowsOf<T>(db: Executor, statement: SQL): Promise<T[]> {
    try {
        return await db.execute(statement) as unknown as T[];
    } catch (error) {
        for (const e of errorChain(error)) {
            if (typeof e.code === 'string') throw new ClosingGrantStoreFailure(e.code);
        }
        throw new ClosingGrantStoreFailure(null);
    }
}

/** A closing grant as its row holds it: its writers, its scope, a type or a Space, and who gave it when. */
export type ClosingGrant = {
    readonly grantId: string;
    readonly writers: readonly string[];
    readonly typeId: string | null;
    readonly spaceId: string | null;
    readonly grantedBy: string;
    readonly grantedAt: Date;
};

/** A grant's row as the statements hand it back: one JSON object, its instant as text, and its creation's fingerprint. */
const GRANT_JSON = (alias: string): SQL => sql.raw(`pg_catalog.json_build_object('grantId', ${alias}.grant_id, 'writers', ${alias}.writers,
    'typeId', ${alias}.type_id, 'spaceId', ${alias}.cluster_id, 'grantedBy', ${alias}.granted_by, 'grantedAt', ${alias}.granted_at, 'fingerprint', ${alias}.request_fingerprint)`);

type GrantJson = Omit<ClosingGrant, 'grantedAt'> & { readonly grantedAt: string; readonly fingerprint: string };

const grantOf = (json: GrantJson): ClosingGrant => Object.freeze({
    grantId: json.grantId, writers: Object.freeze([...json.writers]), typeId: json.typeId, spaceId: json.spaceId, grantedBy: json.grantedBy,
    grantedAt: new Date(json.grantedAt),
});

/** A grant an operation names, and the fingerprint its creation had. */
export type NamedGrant = { readonly grant: ClosingGrant; readonly fingerprint: string };

const named = (json: GrantJson | null | undefined): NamedGrant | null => (json == null ? null : { grant: grantOf(json), fingerprint: json.fingerprint });

/** A new grant, as its creation asks for it: one scope, a type or a Space, the other null. */
export type NewClosingGrant = {
    readonly grantId: string;
    readonly projectId: string;
    readonly writers: readonly string[];
    readonly typeId: string | null;
    readonly spaceId: string | null;
    /** The creation's instant, epoch milliseconds. */
    readonly at: number;
    /** The digest of the creation's Idempotency-Key and its request's fingerprint. */
    readonly operation: { readonly keyDigest: string; readonly fingerprint: string };
};

/**
 * What a creation's statement came to: its caller, as read again behind their lock; the grant it wrote, or the one its operation named already;
 * the places, from 0, of its writers that are none of the project's, each with its writer; and whether its scope is the project's.
 */
export type ClosingGrantCreation = {
    readonly caller: AdministrationCaller;
    readonly created: ClosingGrant | null;
    readonly named: NamedGrant | null;
    readonly absent: ReadonlyArray<{ readonly writer: string; readonly place: number }>;
    readonly scope: boolean;
};

/**
 * Gives the grant `grant` names, for the administrator the session `proof` names, in one statement: each writer an app of the project not
 * removed or a key's lineage of it -- the first key of the lineage, its own lineage --, and its scope a type of the catalog or a live Space,
 * else nothing; the row and its audit line from the administrator read again; on the operation they named already, nothing, its row read beside.
 */
export async function createClosingGrant(db: Executor, proof: SessionProof, grant: NewClosingGrant): Promise<ClosingGrantCreation> {
    const { projectId, operation } = grant;
    const [row] = await rowsOf<WriteCallerRow & { created: GrantJson | null; named: GrantJson | null; absent: Array<[string, number]> | null; scope: boolean }>(db, sql`WITH ${administrationCallerCte(db, proof, projectId)},
${callerAgain(db, proof, projectId)},
asked AS (SELECT w.writer, w.place FROM pg_catalog.unnest(${textList(grant.writers)}) WITH ORDINALITY AS w(writer, place)),
absent AS (
    SELECT a.writer, a.place FROM asked a
    WHERE NOT EXISTS (SELECT 1 FROM core.apps p WHERE p.app_id = a.writer AND p.project_id = ${projectId} AND p.deleted_at IS NULL)
        AND NOT EXISTS (SELECT 1 FROM core.api_keys k WHERE k.key_id = a.writer AND k.project_id = ${projectId} AND k.lineage_id = k.key_id)
),
scope AS (
    SELECT EXISTS (SELECT 1 FROM core.record_types t WHERE t.project_id = ${projectId} AND t.type_id = ${grant.typeId}::pg_catalog.text)
        OR EXISTS (SELECT 1 FROM core.clusters c WHERE c.project_id = ${projectId} AND c.cluster_id = ${grant.spaceId}::pg_catalog.text AND c.deleted_at IS NULL) AS held
),
ins AS (
    INSERT INTO core.closing_grants AS g (project_id, grant_id, writers, type_id, cluster_id, granted_by, granted_at, idempotency_key_digest, request_fingerprint)
    SELECT ${projectId}, ${grant.grantId}, ${textList(grant.writers)}, ${grant.typeId}::pg_catalog.text, ${grant.spaceId}::pg_catalog.text, admin.subject, ${instant(grant.at)},
        ${operation.keyDigest}, ${operation.fingerprint}
    FROM admin WHERE NOT EXISTS (SELECT 1 FROM absent) AND (SELECT held FROM scope)
    ON CONFLICT (granted_by, idempotency_key_digest) DO NOTHING
    RETURNING g.*
),
audit AS (
    INSERT INTO core.audit_logs (project_id, actor_kind, actor_id, action, target_collection, target_doc_path)
    SELECT i.project_id, 'subject', i.granted_by, 'closing_grant_created', 'closing_grants', 'closing_grants:' || i.grant_id FROM ins i
)
SELECT ${CALLER_COLUMNS}, ${AGAIN_COLUMNS},
    (SELECT ${GRANT_JSON('i')} FROM ins i) AS "created",
    (SELECT ${GRANT_JSON('g')} FROM core.closing_grants g, admin WHERE g.granted_by = admin.subject AND g.idempotency_key_digest = ${operation.keyDigest}) AS "named",
    (SELECT pg_catalog.json_agg(pg_catalog.json_build_array(a.writer, a.place - 1) ORDER BY a.place) FROM absent a) AS "absent",
    (SELECT held FROM scope) AS "scope"
FROM caller`);
    return {
        caller: writeCallerOf(row), created: row?.created == null ? null : grantOf(row.created), named: named(row?.named),
        absent: (row?.absent ?? []).map(([writer, place]) => ({ writer, place })), scope: row?.scope === true,
    };
}

/** What a creation that met another of its operation in flight reads again: its caller, and the grant the operation names. */
export type ClosingGrantOperationRead = { readonly caller: AdministrationCaller; readonly named: NamedGrant | null };

/**
 * The grant the operation `keyDigest` of `subject` names, read with its caller -- the session `proof` names and its facts in `projectId` --
 * in one statement: what a creation that met another of its operation in flight reads, outside the snapshot that did not see that one's row.
 */
export async function readClosingGrantOperation(db: Executor, proof: SessionProof, projectId: string, subject: string, keyDigest: string): Promise<ClosingGrantOperationRead> {
    const [row] = await rowsOf<AdministrationCallerRow & { named: GrantJson | null }>(db, sql`WITH ${administrationCallerCte(db, proof, projectId)}
SELECT ${CALLER_COLUMNS},
    (SELECT ${GRANT_JSON('g')} FROM core.closing_grants g WHERE g.granted_by = ${subject} AND g.idempotency_key_digest = ${keyDigest}) AS "named"
FROM caller`);
    return { caller: administrationCallerOf(row), named: named(row?.named) };
}

/** A page of a project's grants, in the order of their ids; null for a caller that administers nothing, which reads none. */
export type ClosingGrantsPage = { readonly caller: AdministrationCaller; readonly grants: readonly ClosingGrant[] | null };

/** The grants of `projectId` after the id `after`, `limit` of them at most, read with the caller in one statement: none for a caller that does not administer it. */
export async function listClosingGrants(db: Executor, proof: SessionProof, projectId: string, after: string | null, limit: number): Promise<ClosingGrantsPage> {
    const from = after ?? '';
    const [row] = await rowsOf<AdministrationCallerRow & { page: GrantJson[] | null }>(db, sql`WITH ${administrationCallerCte(db, proof, projectId)}
SELECT ${CALLER_COLUMNS},
    (SELECT pg_catalog.json_agg(${GRANT_JSON('g')} ORDER BY g.grant_id) FROM (
        SELECT * FROM core.closing_grants p WHERE p.project_id = ${projectId} AND p.grant_id > ${from} ORDER BY p.grant_id LIMIT ${limit}
    ) g WHERE caller.administers) AS "page"
FROM caller`);
    const caller = administrationCallerOf(row);
    return { caller, grants: caller.session === null || !caller.administers ? null : (row?.page ?? []).map(grantOf) };
}

/** What a deletion's statement came to: its caller, as read again behind their lock, and whether it deleted the grant. */
export type ClosingGrantDeletion = { readonly caller: AdministrationCaller; readonly deleted: boolean };

/**
 * Deletes the grant `grantId` of `projectId`, for the administrator the session `proof` names, in one statement: the row from the
 * administrator read again behind their lock, its audit line from the row deleted; nothing where the project holds no such grant.
 */
export async function deleteClosingGrant(db: Executor, proof: SessionProof, projectId: string, grantId: string): Promise<ClosingGrantDeletion> {
    const [row] = await rowsOf<WriteCallerRow & { deleted: number }>(db, sql`WITH ${administrationCallerCte(db, proof, projectId)},
${callerAgain(db, proof, projectId)},
gone AS (
    DELETE FROM core.closing_grants g USING admin WHERE g.project_id = ${projectId} AND g.grant_id = ${grantId}
    RETURNING g.project_id, g.grant_id, admin.subject AS deleted_by
),
audit AS (
    INSERT INTO core.audit_logs (project_id, actor_kind, actor_id, action, target_collection, target_doc_path)
    SELECT w.project_id, 'subject', w.deleted_by, 'closing_grant_deleted', 'closing_grants', 'closing_grants:' || w.grant_id FROM gone w
)
SELECT ${CALLER_COLUMNS}, ${AGAIN_COLUMNS}, (SELECT pg_catalog.count(*) FROM gone)::pg_catalog.int4 AS "deleted"
FROM caller`);
    return { caller: writeCallerOf(row), deleted: (row?.deleted ?? 0) > 0 };
}
