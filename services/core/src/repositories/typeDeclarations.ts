// The types a project's administrators declare, in Postgres (core.record_types): a version of origin 'declared'; a version's state, open or
// closed; and whether typed writes alone fill a type, or texts too. A declaration is two statements: its caller with the type it names, the
// newest version of its id or the type that holds its name; then, once the masker read its text, the version written behind the caller's own
// lock (administration.ts, callerAgain), only where the type stands as the first statement read it -- a new type's name held by none, a next
// version's predecessor still the newest -- with its audit line. A state is one statement. WHO FILLS A TYPE is the type's and no version's:
// every version of its id holds the one choice, so that whoever reads a version reads the type's. A version declared takes the newest's, unless it
// gives its own, which the versions before it then take; and a choice changed with no version is written to them all. The two take turns on the
// type's lock, and the second reads what the first committed: a version declared as the choice changes holds the choice that stands, and a choice asked
// for is compared with that one, never with one read before the lock. The instant is the caller's; a failure is reduced to its code, since the driver's
// error carries every parameter. Lessons: services/core/src/http/typeRoutes.test.ts.

import { sql, type SQL } from 'drizzle-orm';
import type { Database, Executor } from '../../../../packages/db/src/index.ts';
import type { TypeContract } from '../catalog/typeContract.ts';
import type { SessionProof } from '../session/ports.ts';
import {
    administrationCallerCte, administrationCallerOf, administrationRefusal, AGAIN_COLUMNS, CALLER_COLUMNS, callerAgain, instant, writeCallerOf,
    type AdministrationCaller, type AdministrationCallerRow, type WriteCallerRow,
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

/** A version of a type as the catalog holds it: its id, its contract, its state, whether typed writes alone fill its type, its origin and the class of the write that created it. */
export type StoredVersion = TypeContract & { readonly typeId: string; readonly state: TypeState; readonly typedWritesOnly: boolean; readonly createdByClass: string | null };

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

/** A type's lock for a transaction, by its id, a key space of its own beside the catalog's (documentStages.ts, catalogLock): what declares its versions and what changes who fills it. */
const typeLock = (projectId: string, typeId: string): SQL => sql`pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(pg_catalog.json_build_array('type',
    ${projectId}::pg_catalog.text, ${typeId}::pg_catalog.text)::pg_catalog.text, 0))`;

/** The audit's act of a type left to typed writes alone, or filled by texts too, `closed` saying which, each written whole from the typed list. */
const textsAct = (closed: SQL): SQL => {
    const acts: readonly [AdministrationAuditAction, AdministrationAuditAction] = ['type_closed_to_texts', 'type_open_to_texts'];
    return sql`CASE WHEN ${closed} THEN ${acts[0]} ELSE ${acts[1]} END`;
};

/**
 * Writes the version `version` declares, for the administrator the session `proof` names, in one statement: the row, its audit line and its
 * texts' vocabulary from the administrator read again, open, of origin 'declared'; only where the type stands as the first statement read
 * it -- a version 1 whose name no type holds, or a later one whose predecessor is the newest of its id --, else nothing. Whether typed writes
 * alone fill the type is what it gives, on every version of the type's then, each locked FOR UPDATE in their order as setTypeWriters locks them and for
 * the same turns, or with none given what the newest holds; a change has its own audit line.
 */
export async function declareVersion(db: Executor, proof: SessionProof, projectId: string, version: DeclaredVersion, at: number,
    vocabulary: { readonly entries: readonly string[]; readonly uncounted: readonly string[] }, typedWritesOnly?: boolean): Promise<Declaration> {
    const json = (value: unknown): SQL => sql`${JSON.stringify(value)}::pg_catalog.jsonb`;
    // The newest version's choice, its row read at its last version once the type's lock is taken: whoever changed it meanwhile has committed.
    const held = sql`coalesce((SELECT b.typed_writes_only FROM before b WHERE b.version = ${version.version - 1}::pg_catalog.int4), false)`;
    const locked = typedWritesOnly === undefined ? sql`AND t.version = ${version.version - 1}::pg_catalog.int4 FOR SHARE OF t` : sql`ORDER BY t.version FOR UPDATE OF t`;
    const [row] = await rowsOf<WriteCallerRow & { declared: StoredVersion | null }>(db, sql`WITH ${administrationCallerCte(db, proof, projectId)},
${callerAgain(db, proof, projectId)},
standing AS (
    SELECT CASE WHEN ${version.version}::pg_catalog.int4 = 1
        THEN NOT EXISTS (SELECT 1 FROM core.record_types t WHERE t.project_id = ${projectId} AND t.type_name = ${version.typeName})
        ELSE (SELECT pg_catalog.max(t.version) FROM core.record_types t WHERE t.project_id = ${projectId} AND t.type_id = ${version.typeId})
            = ${version.version - 1}::pg_catalog.int4 END AS held
),
in_turn AS MATERIALIZED (SELECT a.subject, ${typeLock(projectId, version.typeId)} AS taken FROM admin a),
before AS MATERIALIZED (
    SELECT t.version, t.typed_writes_only FROM in_turn, core.record_types AS t WHERE t.project_id = ${projectId} AND t.type_id = ${version.typeId} ${locked}
),
ins AS (
    INSERT INTO core.record_types AS t (project_id, type_name, version, type_id, origin, standard, description, fields, unit_key, personal_values, period,
        succession, subject, reference, common_order, state, created_at, typed_writes_only)
    SELECT ${projectId}, ${version.typeName}, ${version.version}::pg_catalog.int4, ${version.typeId}, 'declared', ${version.standard}::pg_catalog.text,
        ${version.description}, ${json(version.fields)}, ${json(version.unitKey)}, ${json(version.personalValues)},
        ${version.period === null ? sql`NULL::pg_catalog.jsonb` : json(version.period)}, ${version.succession}, ${json(version.subject)},
        ${version.reference}::pg_catalog.text, ${version.commonOrder}, 'open', ${instant(at)}, coalesce(${typedWritesOnly ?? null}::pg_catalog.bool, ${held})
    FROM in_turn WHERE (SELECT held FROM standing)
    ON CONFLICT DO NOTHING
    RETURNING t.*
),
alike AS (
    UPDATE core.record_types AS t SET typed_writes_only = i.typed_writes_only FROM ins i, before b
    WHERE t.project_id = i.project_id AND t.type_id = i.type_id AND t.version = b.version AND b.typed_writes_only <> i.typed_writes_only
),
audit AS (
    INSERT INTO core.audit_logs (project_id, actor_kind, actor_id, action, target_collection, target_doc_path)
    SELECT i.project_id, 'subject', admin.subject, 'type_declared', 'record_types', 'record_types:' || i.type_id || ':' || i.version FROM ins i, admin
    UNION ALL SELECT i.project_id, 'subject', admin.subject, ${textsAct(sql`i.typed_writes_only`)}, 'record_types', 'record_types:' || i.type_id FROM ins i, admin
        WHERE i.typed_writes_only <> ${held}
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

/** What a change of a type with no version came to: its caller, as read again behind their lock, and the version as it stands, or none of that id and number. */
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

/** What a change of who fills a type came to, beside a state's: the origin of the type's newest version, null for no such type; where it is not declared, nothing is written. */
export type WritersSet = StateSet & { readonly origin: TypeContract['origin'] | null };

/**
 * Sets whether typed writes alone fill the type `typeId`, on every version of it, for the administrator the session `proof` names, in one transaction: the
 * administrator read again behind their lock with the type's lock taken; then every version of the type as it stands then, locked FOR UPDATE as setTypeState
 * locks one, and for the same turns, held to what is asked and written where it differs, an audit line for the choice where it changes. `of` says what else is
 * asked: with the state of a version, which is set too, its audit line written; of a declaration made again, only while the version it is of is the newest, the
 * one the caller read before; or nothing. Nothing is written of a type whose newest version no administrator declared, nor where that version is not there, or
 * no more the newest. Answered: the version named, or the newest, as it stands once written.
 */
export async function setTypeWriters(db: Database, proof: SessionProof, projectId: string, typeId: string, typedWritesOnly: boolean,
    of: { readonly version: number; readonly state: TypeState } | { readonly newest: number } | null): Promise<WritersSet> {
    const only = sql`${typedWritesOnly}::pg_catalog.bool`;
    const { version, state } = of !== null && 'state' in of ? of : { version: null, state: undefined };
    const named = of !== null && 'newest' in of ? sql`n.version = ${of.newest}::pg_catalog.int4 AND f.version = n.version` : sql`f.version = coalesce(${version}::pg_catalog.int4, n.version)`;
    // A version's state where it is the one named and a state is given, else its own, as it is once locked: another administrator's, committed meanwhile.
    const stateSet = state === undefined ? sql`f.state` : sql`CASE WHEN f.version = a.version THEN ${state} ELSE f.state END`;
    return db.transaction(async (tx): Promise<WritersSet> => {
        const [row] = await rowsOf<WriteCallerRow>(tx, sql`WITH ${administrationCallerCte(tx, proof, projectId)},
${callerAgain(tx, proof, projectId)},
in_turn AS MATERIALIZED (SELECT a.subject, ${typeLock(projectId, typeId)} AS taken FROM admin a)
SELECT ${CALLER_COLUMNS}, ${AGAIN_COLUMNS}, (SELECT t.subject FROM in_turn t) AS "inTurn"
FROM caller`);
        const caller = writeCallerOf(row);
        if (caller.session === null || administrationRefusal(caller, 'admin') !== null) return { caller, version: null, origin: null };
        const line = (act: SQL, path: SQL, where: SQL): SQL => sql`SELECT a.project_id, 'subject', ${caller.session.subject}, ${act}, 'record_types', ${path} FROM asked a WHERE ${where}`;
        const [set] = await rowsOf<{ version: StoredVersion | null; origin: TypeContract['origin'] | null }>(tx, sql`WITH found AS MATERIALIZED (
    SELECT t.* FROM core.record_types AS t WHERE t.project_id = ${projectId} AND t.type_id = ${typeId} ORDER BY t.version FOR UPDATE OF t
),
newest AS (SELECT f.version, f.origin FROM found f ORDER BY f.version DESC LIMIT 1),
asked AS (SELECT f.* FROM found f, newest n WHERE n.origin = 'declared' AND ${named}),
moved AS (
    UPDATE core.record_types AS t SET typed_writes_only = ${only}, state = ${stateSet} FROM found f, asked a
    WHERE t.project_id = f.project_id AND t.type_id = f.type_id AND t.version = f.version AND (f.typed_writes_only <> ${only} OR f.state <> ${stateSet})
    RETURNING t.*
),
audit AS (
    INSERT INTO core.audit_logs (project_id, actor_kind, actor_id, action, target_collection, target_doc_path)
    ${line(textsAct(only), sql`'record_types:' || a.type_id`, sql`EXISTS (SELECT 1 FROM found f WHERE f.typed_writes_only <> ${only})`)}${state === undefined ? sql`` : sql`
    UNION ALL ${line(sql`${STATE_ACTS[state]}`, sql`'record_types:' || a.type_id || ':' || a.version`, sql`true`)}`}
)
SELECT coalesce((SELECT ${versionObject('m')} FROM moved m, asked a WHERE m.version = a.version), (SELECT ${versionObject('a')} FROM asked a)) AS "version",
    (SELECT n.origin FROM newest n) AS "origin"`);
        return { caller, version: set?.version ?? null, origin: set?.origin ?? null };
    });
}
