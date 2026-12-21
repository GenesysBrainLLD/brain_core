// A project's inputs of its identities' classes, in Postgres: its administrators' vetoes
// (core.identity_vetoes) and manual links (core.identity_links), each with who said it, when, and the version of the project's inputs it
// was written at, the generation its operation publishes; an unmerge's vetoes marked so, which the removal of its cut deletes. A veto and
// a manual link on one pair do not stand together: a write deletes the other kind on its pair and replaces its own. A write is one
// statement, conditioned on the administrator behind their own lock (callerAgain), its audit line chained to each row it wrote, its
// operation's outcome recorded under its key (core.identity_operations) and a step asked (identitySteps.ts); the read is one statement,
// every input with the type each identity it names was saved under, the version the next write takes, and the current generation's
// state, the roots and the name identities' values the masker computes with, for an operation its caller and the outcome its key names.
// Both run under the project's erasure mark and its lock of identities, which their writer holds first (identityClasses.ts); a failure
// is reduced to its code, since the driver's error carries every parameter.
import { sql, type SQL } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import type { AdministrationAuditAction } from '../schema/index.ts';
import type { AdministrationCaller, SessionProof } from '../session/ports.ts';
import {
    administrationCallerCte, administrationCallerOf, AGAIN_COLUMNS, CALLER_COLUMNS, callerAgain, instant, writeCallerOf, type AdministrationCallerRow, type WriteCallerRow,
} from './administration.ts';
import { errorChain } from './postgresError.ts';
import type { StepIdentity, StepInput, WireWrap } from '../../../../packages/masker-wire/src/index.ts';
import { askedStep } from './stepAsks.ts';
import { textList } from './registryWrite.ts';
import { carried, carriedParts, type WrapRow } from './sealedIngestFacts.ts';

/** A statement of a project's identity inputs failed, reduced to a code: the first a cause under the failure carries, else none. */
export class IdentityInputsFailure extends Error {
    readonly code: string | null;
    constructor(code: string | null) {
        super(`a statement of a project's identity inputs failed${code === null ? '' : `: ${code}`}`);
        this.name = 'IdentityInputsFailure';
        this.code = code;
    }
}

async function rowsOf<T>(db: Executor, statement: SQL): Promise<T[]> {
    try {
        return await db.execute(statement) as unknown as T[];
    } catch (error) {
        for (const e of errorChain(error)) {
            if (typeof e.code === 'string') throw new IdentityInputsFailure(e.code);
        }
        throw new IdentityInputsFailure(null);
    }
}

/** Two identities of a project, the smaller id first. */
export type Pair = readonly [string, string];

/** Wraps as a statement reads them, as the wire carries them. */
export const wires = (rows: readonly WrapRow[]): WireWrap[] => carried(rows).map((w) => ({ purpose: w.purpose as WireWrap['purpose'], space: w.space, counter: w.counter, kid: w.kid, blob: w.blob }));

/** A blob as a statement reads it, in hex, as the wire carries it, in base64url. */
export const blob = (hex: string): string => Buffer.from(hex, 'hex').toString('base64url');

/** A name identity's value as a statement reads it. */
export type ValueRow = { readonly id: string; readonly type: string; readonly space: string; readonly blob: string; readonly wraps: WrapRow[] };

/**
 * The name identities of `projectId` that `ids` names, or every one, as a step's slice and an operation carry them, a CTE and a column of
 * one statement: each with the value of its canonical in its least Space and the wraps of that value's epoch, in the order of its id.
 */
export function namedValues(projectId: string, ids: readonly string[] | null): { readonly cte: SQL; readonly column: SQL } {
    const named = ids === null ? sql`` : sql` AND v.entity_id = ANY(${textList(ids)})`;
    return {
        cte: sql`value AS (
    SELECT DISTINCT ON (v.entity_id) v.entity_id, v.cluster_id, v.ciphertext,
        ((pg_catalog.get_byte(v.ciphertext, 1)::pg_catalog.int8 << 24) | (pg_catalog.get_byte(v.ciphertext, 2) << 16) | (pg_catalog.get_byte(v.ciphertext, 3) << 8)
            | pg_catalog.get_byte(v.ciphertext, 4))::pg_catalog.int4 AS epoch
    FROM core.entity_values v WHERE v.project_id = ${projectId}${named} ORDER BY v.entity_id, v.cluster_id
)`,
        column: sql`(SELECT coalesce(pg_catalog.json_agg(pg_catalog.json_build_object('id', e.entity_id, 'type', e.entity_type, 'space', v.cluster_id, 'blob', pg_catalog.encode(v.ciphertext, 'hex'),
        'wraps', (SELECT coalesce(pg_catalog.json_agg(pg_catalog.json_build_array(w.purpose, w.cluster_id, w.counter, w.key_id, pg_catalog.encode(w.ciphertext, 'hex')) ORDER BY w.key_id), '[]'::pg_catalog.json)
            FROM core.enclave_wraps w WHERE w.project_id = ${projectId} AND w.scope = v.cluster_id AND w.counter = v.epoch AND w.purpose IN (2, 4))) ORDER BY e.entity_id), '[]'::pg_catalog.json)
        FROM core.entity_identity e JOIN value v ON v.entity_id = e.entity_id WHERE e.project_id = ${projectId} AND e.entity_class = 'name')`,
    };
}

/** Name identities' values as the wire carries them. */
export const valuesOf = (rows: readonly ValueRow[]): StepIdentity[] =>
    rows.map((i) => ({ id: i.id, type: i.type as StepIdentity['type'], space: i.space, value: blob(i.blob), wraps: wires(i.wraps) }));

/** A project's inputs as the state holds them, in its order (version, then id), and the type each identity named was saved under. */
export type IdentityInputs = {
    readonly types: ReadonlyMap<string, string>;
    /** Each veto, `unmerge` where an unmerge wrote it at its version and no veto was said of its pair since. */
    readonly vetoes: ReadonlyArray<{ readonly a: string; readonly b: string; readonly version: number; readonly unmerge: boolean }>;
    readonly links: ReadonlyArray<{ readonly a: string; readonly b: string; readonly version: number; readonly type: string | null }>;
    /** The version the next write takes: the generation its operation publishes. */
    readonly version: number;
    /** The current generation's sealed state and the judge's runtime it was read under, null where none; and the workspace's roots in service. */
    readonly state: { readonly sealed: string | null; readonly runtime: string | null };
    readonly roots: readonly WireWrap[];
    /** Every name identity of the project with its value, which an operation's keys are computed from; none for a step's inputs. */
    readonly identities: readonly StepIdentity[];
};

type InputsRow = {
    version: string; inputs: Array<['veto' | 'link', string, string, number, string | null, boolean]>; types: Record<string, string>;
    state: string | null; runtime: string | null; roots: WrapRow[]; identities: ValueRow[];
};

/**
 * The read of every input of `projectId`, the type of each identity they name and of each of `named`, the next version, and where `held`
 * the current generation's state and runtime, the workspace's roots and, where that state is, every name identity's value, which its keys
 * are computed from: its CTEs, and its columns.
 */
function inputsRead(projectId: string, named: readonly string[], held = true): { readonly ctes: SQL; readonly columns: SQL } {
    const values = namedValues(projectId, null);
    return {
        ctes: sql`inputs AS (
    SELECT 'veto' AS kind, v.entity_id, v.other_id, v.input_version, NULL::pg_catalog.text AS class_type, v.unmerge FROM core.identity_vetoes v WHERE v.project_id = ${projectId}
    UNION ALL
    SELECT 'link', l.entity_id, l.other_id, l.input_version, l.class_type, false FROM core.identity_links l WHERE l.project_id = ${projectId}
),
named AS (
    SELECT i.entity_id AS id FROM inputs i UNION SELECT i.other_id FROM inputs i UNION SELECT n.id FROM pg_catalog.unnest(${textList(named)}) AS n(id)
)${held ? sql`,
${values.cte}` : sql``}`,
        columns: sql`(SELECT COALESCE(pg_catalog.max(g.generation), 0) + 1 FROM core.identity_generations g WHERE g.project_id = ${projectId})::pg_catalog.text AS version,
    (SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(i.kind, i.entity_id, i.other_id, i.input_version, i.class_type, i.unmerge)
        ORDER BY i.input_version, i.entity_id, i.other_id, i.kind), '[]'::pg_catalog.jsonb) FROM inputs i) AS inputs,
    (SELECT COALESCE(pg_catalog.jsonb_object_agg(e.entity_id, e.entity_type), '{}'::pg_catalog.jsonb)
        FROM named n JOIN core.entity_identity e ON e.project_id = ${projectId} AND e.entity_id = n.id) AS types,
    ${held ? sql`(SELECT pg_catalog.encode(g.state, 'hex') FROM core.identity_generations g WHERE g.project_id = ${projectId} ORDER BY g.generation DESC LIMIT 1) AS state,
    (SELECT g.runtime FROM core.identity_generations g WHERE g.project_id = ${projectId} ORDER BY g.generation DESC LIMIT 1) AS runtime,
    ${carriedParts(projectId, null, null, sql`SELECT NULL WHERE false`).roots} AS roots,
    CASE WHEN (SELECT g.state IS NOT NULL FROM core.identity_generations g WHERE g.project_id = ${projectId} ORDER BY g.generation DESC LIMIT 1)
        THEN ${values.column} ELSE '[]'::pg_catalog.json END AS identities`
        : sql`NULL::pg_catalog.text AS state, NULL::pg_catalog.text AS runtime, '[]'::pg_catalog.jsonb AS roots, '[]'::pg_catalog.json AS identities`}`,
    };
}

function inputsOf(row: InputsRow): IdentityInputs {
    return {
        types: new Map(Object.entries(row.types)),
        vetoes: row.inputs.filter(([kind]) => kind === 'veto').map(([, a, b, version, , unmerge]) => ({ a, b, version, unmerge })),
        links: row.inputs.filter(([kind]) => kind === 'link').map(([, a, b, version, type]) => ({ a, b, version, type })),
        version: Number(row.version),
        state: { sealed: row.state === null ? null : blob(row.state), runtime: row.runtime },
        roots: wires(row.roots), identities: valuesOf(row.identities),
    };
}

/** The inputs as the masker's call carries them, in the state's order. */
export const stepInputsOf = (inputs: IdentityInputs): StepInput[] => [
    ...inputs.vetoes.map((v) => ({ kind: 'veto' as const, a: v.a, b: v.b, version: v.version, type: null, unmerge: v.unmerge })),
    ...inputs.links.map((l) => ({ kind: 'link' as const, a: l.a, b: l.b, version: l.version, type: l.type, unmerge: false })),
].sort((x, y) => x.version - y.version || (x.a < y.a ? -1 : x.a > y.a ? 1 : x.b < y.b ? -1 : x.b > y.b ? 1 : x.kind < y.kind ? -1 : 1));

/**
 * Every input of `projectId` in one statement, and the type of each identity they name and of each of `named`: an id of `named` the
 * project holds no identity under has no type.
 */
export async function readIdentityInputs(db: Executor, projectId: string, named: readonly string[]): Promise<IdentityInputs> {
    const read = inputsRead(projectId, named);
    const [row] = await rowsOf<InputsRow>(db, sql`WITH ${read.ctes}
SELECT ${read.columns}`);
    return inputsOf(row!);
}

/** The inputs of `projectId` a step computes from and fingerprints, the types they name and the generation it publishes, in one statement. */
export async function readStepInputsOf(db: Executor, projectId: string): Promise<{ readonly types: ReadonlyMap<string, string>; readonly inputs: StepInput[]; readonly version: number }> {
    const read = inputsRead(projectId, [], false);
    const [row] = await rowsOf<InputsRow>(db, sql`WITH ${read.ctes}
SELECT ${read.columns}`);
    const inputs = inputsOf(row!);
    return { types: inputs.types, inputs: stepInputsOf(inputs), version: inputs.version };
}

/** An operation's outcome its key names: the fingerprint of the request that recorded it, and what it answered. */
export type OperationFound = { readonly fingerprint: string; readonly outcome: Readonly<Record<string, unknown>> };

/** What an operation's read came to: the inputs, its caller as the read's snapshot has them, and the outcome its key names, none where it names none. */
export type OperationInputs = { readonly inputs: IdentityInputs; readonly caller: AdministrationCaller; readonly found: OperationFound | null };

/**
 * The inputs of `projectId` as readIdentityInputs reads them, for the operation of the session `proof` names under the digest
 * `keyDigest`, in one statement: its caller, and the outcome recorded under its administrator and that digest.
 */
export async function readOperationInputs(db: Executor, proof: SessionProof, projectId: string, named: readonly string[], keyDigest: string): Promise<OperationInputs> {
    const read = inputsRead(projectId, named);
    const [row] = await rowsOf<InputsRow & AdministrationCallerRow & { found: OperationFound | null }>(db, sql`WITH ${administrationCallerCte(db, proof, projectId)},
${read.ctes}
SELECT ${read.columns}, ${CALLER_COLUMNS},
    (SELECT pg_catalog.jsonb_build_object('fingerprint', o.request_fingerprint, 'outcome', o.outcome) FROM core.identity_operations o
        WHERE o.project_id = ${projectId} AND o.said_by = caller.subject AND o.idempotency_key_digest = ${keyDigest}) AS found
FROM caller`);
    return { inputs: inputsOf(row!), caller: administrationCallerOf(row), found: row?.found ?? null };
}

/**
 * How long an operation's outcome is kept from its record: a day, as long as a finished job answers its key (the ingest worker's
 * INGEST_JOBS_RETENTION_MS, held equal by identityInputs.test.ts), on the database's clock alone, the record's and the cut's.
 */
export const OPERATION_KEPT_MS = 86_400_000;

/** What an operation records beside its inputs: the digest of its Idempotency-Key, its request's fingerprint, and what it answers. */
export type OperationRecord = { readonly keyDigest: string; readonly fingerprint: string; readonly outcome: Readonly<Record<string, unknown>> };

/**
 * What one operation writes: vetoes, each replacing a link on its pair, an unmerge's marked so; or a link replacing a veto on its own; or
 * the vetoes it lifts deleted, an unmerge's; the act its audit names.
 */
export type InputsWrite = {
    readonly action: Extract<AdministrationAuditAction, 'identities_linked' | 'identities_vetoed' | 'identities_unmerged' | 'identities_unmerge_removed'>;
    readonly vetoes: readonly Pair[];
    readonly link: { readonly pair: Pair; readonly type: string | null } | null;
    readonly lifted: readonly Pair[];
};

/** What a write came to: its caller, as read again behind their lock, whether that caller administers, and how many inputs it wrote. */
export type InputsWritten = { readonly caller: AdministrationCaller; readonly admitted: boolean; readonly written: number };

/**
 * Writes `write` for `projectId` at `at`, at `version`, for the administrator the session `proof` names, in one statement: each input
 * replacing what was said of its pair, an audit line a row written, and `record` under the operation's key, the project's outcomes
 * recorded OPERATION_KEPT_MS before deleted. Nothing where the caller is no administrator.
 */
export async function writeIdentityInputs(db: Executor, proof: SessionProof, projectId: string, write: InputsWrite, at: number, version: number, record: OperationRecord): Promise<InputsWritten> {
    const link = write.link;
    // The inputs are the step's too: an administrator's operation asks for one, which computes the classes again with them.
    const asked = askedStep(projectId, at, { when: sql`EXISTS (SELECT 1 FROM admin)` });
    const [row] = await rowsOf<WriteCallerRow & { admitted: boolean; written: number }>(db, sql`WITH ${administrationCallerCte(db, proof, projectId)},
${callerAgain(db, proof, projectId)},
pairs AS (
    SELECT p.a, p.b FROM ROWS FROM (pg_catalog.unnest(${textList(write.vetoes.map(([a]) => a))}), pg_catalog.unnest(${textList(write.vetoes.map(([, b]) => b))})) AS p(a, b)
),
unlinked AS (
    DELETE FROM core.identity_links l USING pairs p, admin WHERE l.project_id = ${projectId} AND l.entity_id = p.a AND l.other_id = p.b
),
vetoed AS (
    INSERT INTO core.identity_vetoes AS v (project_id, entity_id, other_id, vetoed_by, vetoed_at, input_version, unmerge)
    SELECT ${projectId}, p.a, p.b, admin.subject, ${instant(at)}, ${version}::pg_catalog.int8, ${write.action === 'identities_unmerged'}::pg_catalog.bool FROM pairs p, admin
    ON CONFLICT (project_id, entity_id, other_id) DO UPDATE SET vetoed_by = excluded.vetoed_by, vetoed_at = excluded.vetoed_at, input_version = excluded.input_version,
        unmerge = excluded.unmerge
    RETURNING v.project_id, v.entity_id, v.other_id, v.vetoed_by AS said_by, 'identity_vetoes' AS collection
),
lifts AS (
    SELECT p.a, p.b FROM ROWS FROM (pg_catalog.unnest(${textList(write.lifted.map(([a]) => a))}), pg_catalog.unnest(${textList(write.lifted.map(([, b]) => b))})) AS p(a, b)
),
lifted AS (
    DELETE FROM core.identity_vetoes v USING lifts p, admin WHERE v.project_id = ${projectId} AND v.entity_id = p.a AND v.other_id = p.b
    RETURNING v.project_id, v.entity_id, v.other_id, admin.subject AS said_by, 'identity_vetoes' AS collection
),
pair AS (SELECT ${link?.pair[0] ?? null}::pg_catalog.text AS a, ${link?.pair[1] ?? null}::pg_catalog.text AS b, ${link?.type ?? null}::pg_catalog.text AS class_type),
unvetoed AS (
    DELETE FROM core.identity_vetoes v USING pair p, admin WHERE v.project_id = ${projectId} AND v.entity_id = p.a AND v.other_id = p.b
),
linked AS (
    INSERT INTO core.identity_links AS l (project_id, entity_id, other_id, class_type, linked_by, linked_at, input_version)
    SELECT ${projectId}, p.a, p.b, p.class_type, admin.subject, ${instant(at)}, ${version}::pg_catalog.int8 FROM pair p, admin WHERE p.a IS NOT NULL
    ON CONFLICT (project_id, entity_id, other_id) DO UPDATE SET class_type = excluded.class_type, linked_by = excluded.linked_by, linked_at = excluded.linked_at,
        input_version = excluded.input_version
    RETURNING l.project_id, l.entity_id, l.other_id, l.linked_by AS said_by, 'identity_links' AS collection
),
audit AS (
    INSERT INTO core.audit_logs (project_id, actor_kind, actor_id, action, target_collection, target_doc_path)
    SELECT w.project_id, 'subject', w.said_by, ${write.action}, w.collection, w.collection || ':' || w.entity_id || ':' || w.other_id
    FROM (SELECT * FROM vetoed UNION ALL SELECT * FROM linked UNION ALL SELECT * FROM lifted) w
),
recorded AS (
    INSERT INTO core.identity_operations (project_id, said_by, idempotency_key_digest, request_fingerprint, outcome, recorded_at)
    SELECT ${projectId}, admin.subject, ${record.keyDigest}, ${record.fingerprint}, ${JSON.stringify(record.outcome)}::pg_catalog.jsonb, pg_catalog.statement_timestamp()
    FROM admin
),
forgotten AS (
    DELETE FROM core.identity_operations o USING admin
    WHERE o.project_id = ${projectId} AND o.recorded_at < pg_catalog.statement_timestamp() - ${OPERATION_KEPT_MS}::pg_catalog.int8 * '1 millisecond'::pg_catalog.interval
),
${asked.cte}
SELECT ${CALLER_COLUMNS}, ${AGAIN_COLUMNS}, EXISTS (SELECT 1 FROM admin) AS admitted, ${asked.told} AS told,
    ((SELECT pg_catalog.count(*) FROM vetoed) + (SELECT pg_catalog.count(*) FROM linked) + (SELECT pg_catalog.count(*) FROM lifted))::pg_catalog.int4 AS written
FROM caller`);
    return { caller: writeCallerOf(row), admitted: row?.admitted === true, written: row?.written ?? 0 };
}
