// The writer of a project's identity classes: in one transaction under the project's
// lock of identities, every input of the project read with the current generation's sealed state, the operation's own decided and the
// classes computed by the masker with the function and the scores of the last identity step (identity.classes), so that a manual input
// keeps the step's links and invalidates none of its judgments; the operation's input written, its answer recorded under its key, which
// asked again answers it, writing nothing (identityInputs.ts), a step asked in its statement, and the generation published with the state;
// one that fails publishes nothing. The input's version is the generation it publishes. The lock is taken in a statement of its own, at
// read committed, which the client names in the BEGIN of every transaction that names no level (packages/db/src/index.ts), so that each
// read after it sees the commit of the writer it waited on; the project's erasure mark is held in that statement before it, so that an
// erasure and the writer never cross (identityGenerations.ts, markThenLock).

import { sql } from 'drizzle-orm';
import type { Executor, Transaction } from '../../../../packages/db/src/index.ts';
import { randomUUID } from 'node:crypto';
import { REDACTED } from '../../../../packages/gbtag/src/index.ts';
import {
    MASKER_CALL_MAX_BYTES, NO_ITEMS, STEP_PART_BYTES, type ClassesRefusal, type IdentityClassesAnswer, type IdentityClassesRequest,
} from '../../../../packages/masker-wire/src/index.ts';
import type { MaskerChannel } from '../masker/channel.ts';
import { partsOf } from '../masker/parts.ts';
import type { AdministrationCaller, SessionProof } from '../session/ports.ts';
import { administrationRefusal } from './administration.ts';
import { tagEntity } from './clearMaterial.ts';
import { heldMark, identityLock, markThenLock, publishGeneration } from './identityGenerations.ts';
import {
    IdentityInputsFailure, readIdentityInputs, readOperationInputs, stepInputsOf, writeIdentityInputs, type InputsWrite, type OperationInputs, type Pair,
} from './identityInputs.ts';
import { askedStep } from './stepAsks.ts';
import { errorChain } from './postgresError.ts';
import { textList } from './registryWrite.ts';
import { ErasureMarkMissing, erasureLine } from './sealedIngestFacts.ts';
import { holdsPerson, type PersonErasure } from './storeErasure.ts';

/** The masker's calls that compute the classes of an operation, and of an erasure, with the step's scores: the call, and its parts. */
export type ClassesMasker = Pick<MaskerChannel, 'identityClasses' | 'identityStage'>;

/**
 * The classes call of `request`, whole where it fits in `callBytes`; else its identities sent before it in parts of `partBytes` at the
 * most, under a lease of its own (identity.stage, which puts a step's down), and the call naming the lease and its parts.
 */
async function classesCalled(masker: ClassesMasker, request: Omit<IdentityClassesRequest, 'staged'>, signal: AbortSignal, callBytes: number,
    partBytes: number): Promise<IdentityClassesAnswer> {
    const whole: IdentityClassesRequest = { ...request, staged: null };
    if (Buffer.byteLength(JSON.stringify(whole), 'utf8') <= callBytes) return masker.identityClasses(whole, signal);
    const slice = randomUUID();
    const beside = Buffer.byteLength(JSON.stringify({ workspace: request.workspace, slice, part: 0, ...NO_ITEMS }), 'utf8');
    const parts = partsOf({ identities: request.identities }, Math.min(partBytes + beside, callBytes), beside, callBytes);
    if (parts === null) throw new TypeError('an identity\'s value passes what a call to the masker carries');
    await masker.identityStage({ workspace: request.workspace, slice, part: 0, ...NO_ITEMS }, signal);
    for (const [k, part] of parts.entries()) await masker.identityStage({ workspace: request.workspace, slice, part: k + 1, ...NO_ITEMS, ...part }, signal);
    return masker.identityClasses({ ...request, identities: [], staged: { slice, parts: parts.length } }, signal);
}

/**
 * An operation of a project's administrator on its classes: two identities linked, or vetoed, or members of a class unmerged from the
 * rest of it, or the cut of an unmerge removed, named by the generation it published.
 */
export type ClassesOperation =
    | { readonly kind: 'link'; readonly pair: Pair; readonly type: string | null }
    | { readonly kind: 'veto'; readonly pair: Pair }
    | { readonly kind: 'unmerge'; readonly members: readonly string[] }
    | { readonly kind: 'removal'; readonly unmerge: number };

/** Why an operation published nothing, by its problem; `caller` the caller read again, for a write its administrator could no longer make. */
export class ClassesRefused extends Error {
    readonly code: 'caller' | 'idempotency_key_reused' | 'generation_moved' | 'identity_not_found' | 'link_across_veto' | 'class_too_large' | 'link_type' | 'not_one_class'
        | 'unmerge_not_found';
    readonly caller: AdministrationCaller | null;
    constructor(code: ClassesRefused['code'], caller: AdministrationCaller | null = null) {
        super(`the operation on the classes was refused: ${code}`);
        this.name = 'ClassesRefused';
        this.code = code;
        this.caller = caller;
    }
}

/** A class an operation leaves, by its root, its type and its members in order. */
export type IdentityClass = IdentityClassesAnswer['classes'][number];

/** What an operation leaves: the generation it published, the classes of the identities it named, and the manual links refused among them. */
export type ClassesAnswer = {
    readonly generation: number;
    readonly classes: readonly IdentityClass[];
    readonly refused: readonly ClassesRefusal[];
    /** Where its key's outcome was answered again, nothing written. */
    readonly repeated?: true;
};

/** The request an operation is asked by: the digest of its Idempotency-Key, its fingerprint, and the generation its caller read, where it names one. */
export type ClassesRequest = { readonly keyDigest: string; readonly fingerprint: string; readonly generation: number | null };

/** An operation its key names already: its caller, read again with it, refused first; then its outcome for the same request, another refused. */
function foundAgain(read: OperationInputs, request: ClassesRequest): ClassesAnswer | null {
    if (read.found === null) return null;
    if (administrationRefusal(read.caller, 'admin') !== null) throw new ClassesRefused('caller', read.caller);
    if (read.found.fingerprint !== request.fingerprint) throw new ClassesRefused('idempotency_key_reused');
    return { ...(read.found.outcome as ClassesAnswer), repeated: true };
}

/** The operation as the masker's call carries it: a pair the smaller id first, an unmerge's members each once in order. */
const wireOf = (operation: ClassesOperation, named: readonly string[]): IdentityClassesRequest['operation'] =>
    operation.kind === 'unmerge' ? { kind: 'unmerge', members: named } : operation.kind === 'removal' ? operation : { ...operation, pair: [named[0]!, named[1]!] };

/** The identities an operation names, each once, in order, a removal's none. */
const namedBy = (operation: ClassesOperation): string[] =>
    [...new Set(operation.kind === 'unmerge' ? operation.members : operation.kind === 'removal' ? [] : operation.pair)].sort();

const ACTION: Record<ClassesOperation['kind'], InputsWrite['action']> = {
    link: 'identities_linked', veto: 'identities_vetoed', unmerge: 'identities_unmerged', removal: 'identities_unmerge_removed',
};

/**
 * The operation `operation` of the administrator the session `proof` names on `projectId`'s classes at `at`, asked by `request`, in one
 * transaction: its classes computed by the masker, its input written and the classes published, or ClassesRefused and nothing written;
 * the outcome its key names already, nothing written. `pair` holds two identities.
 */
export async function writeClasses(db: Executor, masker: ClassesMasker, proof: SessionProof, projectId: string, operation: ClassesOperation, request: ClassesRequest,
    at: number, signal: AbortSignal = new AbortController().signal, callBytes = MASKER_CALL_MAX_BYTES, partBytes = STEP_PART_BYTES): Promise<ClassesAnswer> {
    if ((operation.kind === 'link' || operation.kind === 'veto') && operation.pair[0] === operation.pair[1]) throw new RangeError('a pair names two identities');
    if (operation.kind === 'unmerge' && operation.members.length === 0) throw new RangeError('an unmerge names one member at least');
    if (operation.kind === 'removal' && !(Number.isSafeInteger(operation.unmerge) && operation.unmerge >= 1)) throw new RangeError('an unmerge is named by its generation');
    return db.transaction(async (tx) => {
        // An operation that writes a veto, a veto's or an unmerge's, holds the mark alone: a write masked before it waits, and its stage reads it.
        heldMark(await tx.execute<{ mark: string }>(markThenLock(projectId, sql``, operation.kind === 'veto' || operation.kind === 'unmerge' ? 'alone' : 'shared')));
        const named = namedBy(operation);
        const read = await readOperationInputs(tx, proof, projectId, named, request.keyDigest);
        const again = foundAgain(read, request);
        if (again !== null) return again;
        const { inputs } = read;
        // The generation its caller read, the project's current one, or nothing written: the version is the next.
        if (request.generation !== null && request.generation !== inputs.version - 1) throw new ClassesRefused('generation_moved');
        if (named.some((id) => !inputs.types.has(id))) throw new ClassesRefused('identity_not_found');
        const answer = await classesCalled(masker, {
            workspace: projectId, roots: inputs.roots, state: inputs.state.sealed, types: [...inputs.types].map(([id, type]) => ({ id, type })),
            inputs: stepInputsOf(inputs), version: inputs.version, operation: wireOf(operation, named), identities: inputs.identities,
        }, signal, callBytes, partBytes);
        if (answer.refusal !== null) throw new ClassesRefused(answer.refusal);
        const outcome: ClassesAnswer = { generation: inputs.version, classes: answer.classes, refused: answer.refused };
        const write: InputsWrite = { action: ACTION[operation.kind], vetoes: answer.write.vetoes, link: answer.write.link, lifted: answer.write.lifted };
        const written = await writeIdentityInputs(tx, proof, projectId, write, at, inputs.version, { keyDigest: request.keyDigest, fingerprint: request.fingerprint, outcome });
        if (!written.admitted) throw new ClassesRefused('caller', written.caller);
        await publishGeneration(tx, projectId, answer.links, { inputsFingerprint: null, runtime: inputs.state.runtime, state: answer.state },
            { at: inputs.version, keys: answer.names });
        return outcome;
    });
}

/** A failure of the writer's statements, reduced to its code, as the inputs' statements reduce theirs. */
export function classesFailure(error: unknown): IdentityInputsFailure {
    if (error instanceof IdentityInputsFailure) return error;
    for (const e of errorChain(error)) {
        if (typeof e.code === 'string') return new IdentityInputsFailure(e.code);
    }
    return new IdentityInputsFailure(null);
}

/** A step of a person's erasure that met a row of the stores still holding her, a writer older than its mark's: the stores' step runs again. */
export class StoresHoldHer extends Error {
    constructor() {
        super('a row of the stores still holds the person erased');
        this.name = 'StoresHoldHer';
    }
}

/** What the erasure of a person's identities did, in counts: the generation it published without her, and the rows it took. */
export type IdentitiesErased = {
    readonly generation: number;
    readonly identities: number;
    /** The rows of the classes she joined, in every generation kept. */
    readonly classRows: number;
    /** The audit lines of a link or a veto of hers, her ids in them written [REDACTED]: the act, its actor and its instant stay. */
    readonly auditLines: number;
    /** The lines of the releases that showed a tag of hers, her tags in them written [REDACTED] once: the release, who, when and where stay. */
    readonly releaseLines: number;
    /** The destinations those releases showed her names to, read before her tags were written [REDACTED], each day's once. */
    readonly recipients: readonly ErasureRecipient[];
    /** The outcomes of the operations on the classes that name her, each deleted with its request's fingerprint. */
    readonly outcomes: number;
};

/** The rows of an archive her erasure reads in one statement: its memory bounded whatever the archive holds. */
export const ARCHIVE_PAGE_ROWS = 10_000;

/** A destination a release showed her names to, on a day, and how many of that day's releases did (core.release_audits): what her erasure tells who asks. */
export type ErasureRecipient = { readonly destination: string; readonly day: string; readonly releases: number };

/**
 * The record of her erasure beside her identities': held first, so that no other runner takes it while the transaction lives, and kept last, with
 * the generation published and the destinations her names were shown to; and what else holds them, read under the mark beside the stores.
 */
export type IdentitiesOnRecord = {
    readonly hold?: (tx: Transaction) => Promise<void>;
    readonly holds?: (tx: Transaction) => Promise<boolean>;
    readonly keep: (tx: Transaction, generation: number, recipients: readonly ErasureRecipient[]) => Promise<void>;
};

/** What her erasure took of the stores, for the identity step's archives: the passages it rewrote and the writes it touched or retired. */
export type ErasedSources = { readonly passages: ReadonlyArray<{ readonly document: string; readonly ordinal: number }>; readonly writes: readonly string[] };

/**
 * Her identities erased in one transaction, the mark moved, then the lock: StoresHoldHer where a store still holds her; else her classes
 * and their keys, ids in audit lines and tags in release lines ([REDACTED]) and in her requests (cleared), outcomes, identities,
 * archives' rows and every kept state taken, the manual links' classes published with the others' types alone, a step asked, which reads
 * the scores again; `record` held first, and last told the generation published (identityErasure.test.ts; her requests, erasureRunner.test.ts). */
export async function eraseIdentities(db: Executor, masker: Pick<MaskerChannel, 'identityClasses' | 'identityStage' | 'identityArchives'>, erasure: PersonErasure, ids: readonly string[],
    sources: ErasedSources, record: IdentitiesOnRecord, signal: AbortSignal = new AbortController().signal, partBytes = STEP_PART_BYTES,
    pageRows = ARCHIVE_PAGE_ROWS, callBytes = MASKER_CALL_MAX_BYTES): Promise<IdentitiesErased> {
    const { projectId } = erasure;
    return db.transaction(async (tx) => {
        await record.hold?.(tx);
        const [moved] = await tx.execute<{ mark: string; at: Date }>(sql`UPDATE core.erasure_marks SET mark = mark + 1 WHERE project_id = ${projectId} AND ${erasureLine(projectId, 'whole')}
RETURNING mark, pg_catalog.statement_timestamp() AS at`);
        if (moved === undefined) throw new ErasureMarkMissing();
        await tx.execute(sql`SELECT ${identityLock(projectId)}`);
        if (await holdsPerson(tx, erasure) || await record.holds?.(tx) === true) throw new StoresHoldHer();
        const hers = sql`(SELECT h.id FROM pg_catalog.unnest(${textList(ids)}) AS h(id))`;
        const part = (n: number) => sql`pg_catalog.split_part(a.target_doc_path, ':', ${n}::pg_catalog.int4)`;
        const [taken] = await tx.execute<{ class_rows: number; audit_lines: number; release_lines: number; outcomes: number; recipients: ErasureRecipient[] }>(sql`WITH joined AS (
    SELECT r.generation, r.root_id FROM core.identity_roots r WHERE r.project_id = ${projectId} AND r.entity_id IN ${hers}
    UNION SELECT r.generation, r.root_id FROM core.identity_roots r WHERE r.project_id = ${projectId} AND r.root_id IN ${hers}
),
dissolved AS (
    DELETE FROM core.identity_roots r USING joined j WHERE r.project_id = ${projectId} AND r.generation = j.generation AND r.root_id = j.root_id RETURNING 1
),
unnamed AS (
    DELETE FROM core.identity_names n USING joined j WHERE n.project_id = ${projectId} AND n.generation = j.generation AND n.entity_id = j.root_id RETURNING 1
),
audited AS (
    UPDATE core.audit_logs a SET target_doc_path = a.target_collection || ':' || CASE WHEN ${part(2)} IN ${hers} THEN '[REDACTED]' ELSE ${part(2)} END
        || ':' || CASE WHEN ${part(3)} IN ${hers} THEN '[REDACTED]' ELSE ${part(3)} END
    WHERE a.project_id = ${projectId} AND a.target_collection IN ('identity_links', 'identity_vetoes') AND (${part(2)} IN ${hers} OR ${part(3)} IN ${hers})
    RETURNING 1
),
recipients AS (
    SELECT r.destination, pg_catalog.to_char(r.occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, pg_catalog.count(*)::pg_catalog.int4 AS releases FROM core.release_audits r
    WHERE r.project_ref = ${projectId} AND EXISTS (SELECT 1 FROM pg_catalog.unnest(r.tags) AS t (tag) WHERE ${tagEntity(sql`t.tag`)} IN ${hers})
    GROUP BY r.destination, 2
),
released AS (
    UPDATE core.release_audits r SET tags = pg_catalog.array_append(ARRAY(SELECT t.tag FROM pg_catalog.unnest(r.tags) WITH ORDINALITY AS t (tag, n)
        WHERE t.tag <> ${REDACTED} AND ${tagEntity(sql`t.tag`)} NOT IN ${hers} ORDER BY t.n), ${REDACTED}::pg_catalog.text)
    WHERE r.project_ref = ${projectId} AND EXISTS (SELECT 1 FROM pg_catalog.unnest(r.tags) AS t (tag) WHERE ${tagEntity(sql`t.tag`)} IN ${hers})
    RETURNING 1
),
forgotten AS (
    DELETE FROM core.identity_operations o WHERE o.project_id = ${projectId} AND (
        EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(o.outcome -> 'classes') c, pg_catalog.jsonb_array_elements_text(c -> 'members') m(id) WHERE m.id IN ${hers})
        OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(o.outcome -> 'refused') r WHERE r ->> 'a' IN ${hers} OR r ->> 'b' IN ${hers}))
    RETURNING 1
),
asked AS (
    UPDATE core.person_requests r SET identity = CASE WHEN r.identity IN ${hers} THEN NULL ELSE r.identity END,
        other = CASE WHEN r.other IN ${hers} THEN NULL ELSE r.other END, asked_digest = NULL
    WHERE r.project_id = ${projectId} AND (r.identity IN ${hers} OR r.other IN ${hers})
)
SELECT (SELECT pg_catalog.count(*) FROM dissolved)::pg_catalog.int4 AS class_rows, (SELECT pg_catalog.count(*) FROM audited)::pg_catalog.int4 AS audit_lines,
    (SELECT pg_catalog.count(*) FROM released)::pg_catalog.int4 AS release_lines,
    (SELECT pg_catalog.count(*) FROM forgotten)::pg_catalog.int4 AS outcomes,
    (SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('destination', c.destination, 'day', c.day, 'releases', c.releases) ORDER BY c.day, c.destination),
        '[]'::pg_catalog.jsonb) FROM recipients c) AS recipients`);
        const gone = await tx.execute(sql`DELETE FROM core.entity_identity WHERE project_id = ${projectId} AND entity_id IN ${hers} RETURNING entity_id`);
        const inputs = await readIdentityInputs(tx, projectId, []);
        // The archives a page of rows at a time, each page a part at a time, the masker naming each part's rows of hers: an archive of any
        // size is read and erased, each part's rows within `partBytes` beside what every call carries of her, and the call within `callBytes`.
        const asked = { workspace: projectId, roots: inputs.roots, identities: [...ids], passages: sources.passages, writes: sources.writes };
        const beside = Buffer.byteLength(JSON.stringify({ ...asked, keys: [], judgments: [], proposals: [] }), 'utf8');
        const archived = { keys: [] as string[], judgments: [] as string[], proposals: [] as string[] };
        for (const [list, table] of [['keys', sql`core.identity_keys`], ['judgments', sql`core.identity_judgments`], ['proposals', sql`core.identity_proposals`]] as const) {
            for (let after = '', more = true; more;) {
                const page = await tx.execute<{ key: string; sealed: Uint8Array }>(sql`SELECT a.key, a.sealed FROM ${table} a WHERE a.project_id = ${projectId} AND a.key > ${after}
ORDER BY a.key LIMIT ${pageRows}`);
                const rows = page.map((r) => ({ key: r.key, sealed: Buffer.from(r.sealed).toString('base64url') }));
                const parts = partsOf({ keys: [], judgments: [], proposals: [], [list]: rows }, Math.min(partBytes + beside, callBytes), beside, callBytes);
                if (parts === null) throw new TypeError('an archive\'s row passes what a call to the masker carries');
                for (const part of rows.length === 0 ? [] : parts) archived[list].push(...(await masker.identityArchives({ ...asked, ...part }, signal))[list]);
                [after, more] = [page.at(-1)?.key ?? after, page.length === pageRows];
            }
        }
        const classes = await classesCalled(masker, {
            workspace: projectId, roots: inputs.roots, state: inputs.state.sealed, types: [...inputs.types].map(([id, type]) => ({ id, type })),
            inputs: stepInputsOf(inputs), version: inputs.version, operation: { kind: 'erasure', identities: [...ids] }, identities: inputs.identities,
        }, signal, callBytes, partBytes);
        // Her rows of the archives, and every kept generation's state, which names her pairs; a step asked, which computes her project again, her ids
        // taken out of its day's batch.
        const stepAsked = askedStep(projectId, new Date(moved.at).getTime(), { erased: ids });
        await tx.execute(sql`WITH judged AS (DELETE FROM core.identity_judgments j WHERE j.project_id = ${projectId} AND j.key = ANY(${textList(archived.judgments)}) RETURNING 1),
proposed AS (DELETE FROM core.identity_proposals p WHERE p.project_id = ${projectId} AND p.key = ANY(${textList(archived.proposals)}) RETURNING 1),
indexed AS (DELETE FROM core.identity_keys k WHERE k.project_id = ${projectId} AND k.key = ANY(${textList(archived.keys)}) RETURNING 1),
cleared AS (UPDATE core.identity_generations g SET state = NULL, inputs_fingerprint = NULL WHERE g.project_id = ${projectId}
    AND (g.state IS NOT NULL OR g.inputs_fingerprint IS NOT NULL) RETURNING 1),
${stepAsked.cte}
SELECT (SELECT pg_catalog.count(*) FROM judged) + (SELECT pg_catalog.count(*) FROM proposed) + (SELECT pg_catalog.count(*) FROM indexed) AS rows,
    (SELECT pg_catalog.count(*) FROM cleared) AS states, ${stepAsked.told} AS told`);
        const generation = await publishGeneration(tx, projectId, classes.links, { inputsFingerprint: null, runtime: inputs.state.runtime, state: classes.state },
            { at: inputs.version, keys: classes.names });
        const recipients = taken?.recipients ?? [];
        await record.keep(tx, generation, recipients);
        return { generation, identities: gone.length, classRows: taken?.class_rows ?? 0, auditLines: taken?.audit_lines ?? 0, releaseLines: taken?.release_lines ?? 0,
            outcomes: taken?.outcomes ?? 0, recipients };
    });
}
