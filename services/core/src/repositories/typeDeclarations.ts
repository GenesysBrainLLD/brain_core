// The types a project's administrators declare, in Postgres (core.record_types): a version of origin 'declared', and a version's state,
// open or closed. A declaration is two statements: its caller with the type it names, the newest version of its id or the type that holds
// its name; then, once the masker read its text, the version written behind the caller's own lock (administration.ts, callerAgain), only
// where the type stands as the first statement read it -- a new type's name held by none, a next version's predecessor still the newest
// -- with its audit line. A state is one statement. The instant is the caller's; a failure is reduced to its code, since the driver's
// error carries every parameter. Lessons: services/core/src/http/typeRoutes.test.ts.

import { sql, type SQL } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import type { TypeContract } from '../catalog/typeContract.ts';
import type { SessionProof } from '../session/ports.ts';
import {
    administrationCallerCte, administrationCallerOf, AGAIN_COLUMNS, CALLER_COLUMNS, callerAgain, instant, writeCallerOf, type AdministrationCaller,
    type AdministrationCallerRow, type WriteCallerRow,
} from './administration.ts';
import type { AdministrationAuditAction } from '../schema/identity-access.ts';
import { versionObject } from './catalogNames.ts';
import { errorChain } from './postgresError.ts';
import { textList } from './registryWrite.ts';
import { carriedOf, carriedParts, type KnownRow, type VetoRow, type WrapRow } from './sealedIngestFacts.ts';

/** A statement of a project's declared types failed, reduced to a code: the first a cause under the failure carries, else none. */
export class TypeStoreFailure extends Error {
    readonly code: string | null;
    constructor(code: string | null) {
        super(`a statement of a project's declared types failed${code === null ? '' : `: ${code}`}`);
        this.name = 'TypeStoreFailure';
        this.code = code;
    }
}

async function rowsOf<T>(db: Executor, statement: SQL): Promise<T[]> {
    try {
        return await db.execute(statement) as unknown as T[];
    } catch (error) {
        for (const e of errorChain(error)) {
            if (typeof e.code === 'string') throw new TypeStoreFailure(e.code);
        }
        throw new TypeStoreFailure(null);
    }
}

/** A version's state: open to new records, or closed to them. */
export type TypeState = 'open' | 'closed';

/** A version of a type as the catalog holds it: its id, its contract, its state, its origin and the class of the write that created it. */
export type StoredVersion = TypeContract & { readonly typeId: string; readonly state: TypeState; readonly createdByClass: string | null };

/** What a declaration names: a type of the catalog by its id, for its next version; or a name, for a new type. */
export type Named = { readonly typeId: string } | { readonly typeName: string };

/**
 * What a declaration's first statement read: its caller; the newest version of the type it names, by its id or by its name; and what the
 * masker's call carries -- the project's roots, the registry's identities, vetoes and generation --, none for a caller that does not administer.
 */
export type DeclarationRead = {
    readonly caller: AdministrationCaller;
    readonly newest: StoredVersion | null;
    readonly carried: Pick<ReturnType<typeof carriedOf>, 'roots' | 'known' | 'vetoes' | 'registryGeneration' | 'maskingProfile'>;
};

/** No job: the carried parts read under a declaration, which names none. */
const NO_JOB = sql`SELECT 1 WHERE false`;

/**
 * The caller of a declaration, the newest version of the type it names -- of its id, or of whichever type holds its name -- and what the
 * masker's call carries, in one statement: none of the two last read for a caller that does not administer the project.
 */
export async function readDeclaration(db: Executor, proof: SessionProof, projectId: string, named: Named): Promise<DeclarationRead> {
    const typeId = 'typeId' in named ? named.typeId : null;
    const typeName = 'typeName' in named ? named.typeName : null;
    const parts = carriedParts(projectId, null, sql`NULL`, NO_JOB);
    const [row] = await rowsOf<AdministrationCallerRow & { newest: StoredVersion | null; roots: WrapRow[] | null; known: KnownRow | null; vetoes: VetoRow | null;
        registryGeneration: unknown; maskingProfile: unknown }>(db, sql`WITH ${administrationCallerCte(db, proof, projectId)}
SELECT ${CALLER_COLUMNS},
    (SELECT ${versionObject('t')} FROM core.record_types t WHERE caller.administers AND t.project_id = ${projectId}
        AND (t.type_id = ${typeId}::pg_catalog.text OR t.type_name = ${typeName}::pg_catalog.text) ORDER BY t.version DESC LIMIT 1) AS "newest",
    CASE WHEN caller.administers THEN ${parts.roots} END AS "roots", CASE WHEN caller.administers THEN ${parts.known} END AS "known",
    CASE WHEN caller.administers THEN ${parts.vetoes} END AS "vetoes", CASE WHEN caller.administers THEN ${parts.registryGeneration} END AS "registryGeneration",
    CASE WHEN caller.administers THEN ${parts.maskingProfile} END AS "maskingProfile"
FROM caller`);
    const carried = carriedOf({
        roots: row?.roots ?? [], epochKeys: [], job: null, known: row?.known ?? [], vetoes: row?.vetoes ?? [], registryGeneration: row?.registryGeneration ?? 0, maskingProfile: row?.maskingProfile ?? null,
        erasureMark: null,
    });
    return { caller: administrationCallerOf(row), newest: row?.newest ?? null, carried };
}

/** A version a declaration writes: its type's id, minted for a new type, its name and number, and its contract, of origin 'declared'. */
export type DeclaredVersion = Omit<TypeContract, 'origin'> & { readonly typeId: string };

/** What a declaration's write came to: its caller, as read again behind their lock, and the version it wrote, or none. */
export type Declaration = { readonly caller: AdministrationCaller; readonly declared: StoredVersion | null };

/**
 * Writes the version `version` declares, for the administrator the session `proof` names, in one statement: the row, its audit line and its
 * texts' vocabulary from the administrator read again, open, of origin 'declared'; only where the type stands as the first statement read
 * it -- a version 1 whose name no type holds, or a later one whose predecessor is the newest of its id --, else nothing.
 */
export async function declareVersion(db: Executor, proof: SessionProof, projectId: string, version: DeclaredVersion, at: number,
    vocabulary: { readonly entries: readonly string[]; readonly uncounted: readonly string[] }): Promise<Declaration> {
    const json = (value: unknown): SQL => sql`${JSON.stringify(value)}::pg_catalog.jsonb`;
    const [row] = await rowsOf<WriteCallerRow & { declared: StoredVersion | null }>(db, sql`WITH ${administrationCallerCte(db, proof, projectId)},
${callerAgain(db, proof, projectId)},
standing AS (
    SELECT CASE WHEN ${version.version}::pg_catalog.int4 = 1
        THEN NOT EXISTS (SELECT 1 FROM core.record_types t WHERE t.project_id = ${projectId} AND t.type_name = ${version.typeName})
        ELSE (SELECT pg_catalog.max(t.version) FROM core.record_types t WHERE t.project_id = ${projectId} AND t.type_id = ${version.typeId})
            = ${version.version - 1}::pg_catalog.int4 END AS held
),
ins AS (
    INSERT INTO core.record_types AS t (project_id, type_name, version, type_id, origin, standard, description, fields, unit_key, personal_values, period,
        succession, subject, reference, common_order, state, created_at)
    SELECT ${projectId}, ${version.typeName}, ${version.version}::pg_catalog.int4, ${version.typeId}, 'declared', ${version.standard}::pg_catalog.text,
        ${version.description}, ${json(version.fields)}, ${json(version.unitKey)}, ${json(version.personalValues)},
        ${version.period === null ? sql`NULL::pg_catalog.jsonb` : json(version.period)}, ${version.succession}, ${json(version.subject)},
        ${version.reference}::pg_catalog.text, ${version.commonOrder}, 'open', ${instant(at)}
    FROM admin WHERE (SELECT held FROM standing)
    ON CONFLICT DO NOTHING
    RETURNING t.*
),
audit AS (
    INSERT INTO core.audit_logs (project_id, actor_kind, actor_id, action, target_collection, target_doc_path)
    SELECT i.project_id, 'subject', admin.subject, 'type_declared', 'record_types', 'record_types:' || i.type_id || ':' || i.version FROM ins i, admin
),
units AS (
    INSERT INTO core.vocabulary_units (project_id, type_name, type_version, entries, uncounted)
    SELECT i.project_id, i.type_name, i.version, ${textList(vocabulary.entries)}, ${textList(vocabulary.uncounted)} FROM ins i
    WHERE pg_catalog.cardinality(${textList(vocabulary.entries)}) + pg_catalog.cardinality(${textList(vocabulary.uncounted)}) > 0
)
SELECT ${CALLER_COLUMNS}, ${AGAIN_COLUMNS}, (SELECT ${versionObject('i')} FROM ins i) AS "declared"
FROM caller`);
    return { caller: writeCallerOf(row), declared: row?.declared ?? null };
}

/** What a state's statement came to: its caller, as read again behind their lock, and the version as it stands, or none of that id and number. */
export type StateSet = { readonly caller: AdministrationCaller; readonly version: StoredVersion | null };

/** The audit's act of each state a version is set to, written whole from the typed list, as every act of the log is (auditActions.test.ts). */
const STATE_ACTS: Readonly<Record<TypeState, AdministrationAuditAction>> = { open: 'type_open', closed: 'type_closed' };

/**
 * Sets the state of the version `version` of the type `typeId`, for the administrator the session `proof` names, in one statement: the row, locked
 * FOR UPDATE at its newest, so that a turn resting on it that writes meanwhile is refused or reads the state set (maskedIngest.ts, turnHeadPart), and
 * its audit line from the administrator read again; a version already in that state is answered as it stands, its audit line written and its row not.
 */
export async function setTypeState(db: Executor, proof: SessionProof, projectId: string, typeId: string, version: number, state: TypeState): Promise<StateSet> {
    const [row] = await rowsOf<WriteCallerRow & { version: StoredVersion | null }>(db, sql`WITH ${administrationCallerCte(db, proof, projectId)},
${callerAgain(db, proof, projectId)},
found AS (
    SELECT t.*, admin.subject AS set_by FROM core.record_types AS t, admin
    WHERE t.project_id = ${projectId} AND t.type_id = ${typeId} AND t.version = ${version}::pg_catalog.int4 FOR UPDATE OF t
),
moved AS (
    UPDATE core.record_types AS t SET state = ${state} FROM found f
    WHERE t.project_id = f.project_id AND t.type_id = f.type_id AND t.version = f.version AND f.state IS DISTINCT FROM ${state}
    RETURNING t.*
),
audit AS (
    INSERT INTO core.audit_logs (project_id, actor_kind, actor_id, action, target_collection, target_doc_path)
    SELECT f.project_id, 'subject', f.set_by, ${STATE_ACTS[state]}, 'record_types', 'record_types:' || f.type_id || ':' || f.version FROM found f
)
SELECT ${CALLER_COLUMNS}, ${AGAIN_COLUMNS}, coalesce((SELECT ${versionObject('m')} FROM moved m), (SELECT ${versionObject('f')} FROM found f)) AS "version"
FROM caller`);
    return { caller: writeCallerOf(row), version: row?.version ?? null };
}
