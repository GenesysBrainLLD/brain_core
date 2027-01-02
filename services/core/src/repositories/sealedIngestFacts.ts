// The sealed route's first statement: in ONE statement, what the route reads anyway -- the live session with the client's keys, and its
// subject's write facts (spaceWriteFacts.ts) -- and what the call to the masker carries -- the workspace's roots in service, one per kid,
// so that a rotation of K_wrap has no moment in which the masker and the core disagree; the wraps of the Space's current epoch, opaque;
// the job of (subject, key); the newest name identities the registry knows, KNOWN_IDENTITIES_BOUND of them, so that a known name keeps
// its saved type --, and the project's erasure mark, which the page's held job names (erasureMarkOf). Each a sub-SELECT by an index: the
// route's first statement stays two round trips. Under an API key, the other form: the key the bearer's digest names, holding at the
// instant (apiKeys.ts, liveApiKey), with its client's key's JWK, the Space's facts, the job of the key's lineage and the same rest.
// Nothing here decides: the gate's the route's, which refuses a session of no client's key and a key that does not hold.

import { and, eq, exists, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import type { DelegatedNamespace, SpaceWriteFacts } from '../../../../packages/kernel-authorization/src/index.ts';
import { VETOES_CARRIED_MOST, type KnownIdentity, type MaskingProfile, type NamedPage, type TypedContract, type TypedSelector, type Vetoes } from '../../../../packages/masker-wire/src/index.ts';
import { profileColumn, profileOf, profileOfRow } from './maskingProfile.ts';
import type { TypeContract } from '../catalog/typeContract.ts';
import type { SpaceScope } from '../ingest/ports.ts';
import type { ApiKey, ApiKeyProof } from '../keys/apiKeys.ts';
import type { ClientKeyJwk } from '../keys/clientKey.ts';
import { apiKeys, documents, ingestJobs } from '../schema/index.ts';
import type { Session, SessionProof } from '../session/ports.ts';
import { apiKeyOf, keyRefused, presentedApiKey } from './apiKeys.ts';
import { liveSession, sessionKeysOf } from './authenticationSessions.ts';
import { namedEndUser, type NamedEndUser } from './endUsers.ts';
import { publicJobState, replacedThere, replacementOf } from './ingestJobs.ts';
import { jsonbAsStored } from './jsonbAsStored.ts';
import { copiedColumn, type CopiedColumn } from './copiedMaterial.ts';
import { gateCandidates, gateOf, type GateCandidate } from './spaceCandidates.ts';
import { comparable, factParts, factsOf, NO_PROJECT, rowsOrFailure } from './spaceWriteFacts.ts';
import { contractObject } from './catalogNames.ts';
import { writtenKeys, type WrittenKeys } from './writtenKeys.ts';

/** The most name identities a sealed call hands the masker, the newest. Provisional: the statement's size is its cost, and the final benchmark's to move. */
export const KNOWN_IDENTITIES_BOUND = 2_048;

/** A wrap as the core carries it: its columns and its bytes, which it opens never. */
export type CarriedWrap = { readonly purpose: number; readonly space: string | null; readonly counter: number; readonly kid: string; readonly blob: string };

/**
 * The job of the operation's key, and its write's document and version, which a repeated request's line names, none for a write of no
 * document; and whether it bound the memory it names as replaced, none where it names none.
 */
export type NamedJob = {
    readonly jobId: string; readonly requestFingerprint: string; readonly state: string; readonly documentId: string | null; readonly version: number | null;
    readonly replacement: 'bound' | 'unbound' | null;
};

/** The job's columns as a statement reads them (carriedParts). */
type JobRow = readonly [string, string, string, string | null, number | null, 'bound' | 'unbound' | null];

type Known = ReadonlyArray<{ readonly id: string; readonly type: 'PERSON' | 'ORGANIZATION' | 'LOCATION' }>;

/** The session of a page's document as a door's first statement read it: its id, the core's, and whether the page completes the version open on it. */
export type DocumentSession = { readonly id: string; readonly last: boolean };

/**
 * The project's erasure mark as the route's first statement reads it (core.erasure_marks), under no lock: carried past the masker's call
 * to the page's held job, so that its version's stage knows whether an erasure came between the page's masking and its commit. A whole
 * number from 0, as int8 reads; null where the statement read no row, never 0 (ErasureMarkMissing).
 */
export function erasureMarkOf(value: unknown): number | null {
    if (value === null) return null;
    const n = typeof value === 'string' && /^[0-9]+$/.test(value) ? Number(value) : value;
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) throw new TypeError(`the erasure mark read ${String(value)}, no whole number from 0 up`);
    return n;
}

/**
 * A project read with no row of its erasure mark: a broken database, since every project's row is made with it (core.erasure_mark_born).
 * No writer reads it as 0: the route answers 500, a stage fails and an erasure erases nothing, each having written nothing.
 */
export class ErasureMarkMissing extends Error {
    constructor() {
        super('the project holds no row of its erasure mark');
        this.name = 'ErasureMarkMissing';
    }
}

export type SealedIngestFacts =
    | { readonly session: null }
    | {
        readonly session: Session;
        readonly facts: SpaceWriteFacts;
        readonly incarnationId: string | null;
        readonly roots: readonly CarriedWrap[];
        readonly epochKeys: readonly CarriedWrap[];
        readonly job: NamedJob | null;
        readonly known: ReadonlyArray<{ readonly id: string; readonly type: 'PERSON' | 'ORGANIZATION' | 'LOCATION' }>;
        /** The project's vetoes, read beside its generation (vetoesOf). */
        readonly vetoes: Vetoes;
        /** The project's registry's generation, read with the known identities (registryGenerationOf). */
        readonly registryGeneration: number;
        /** The project's masking profile, read beside it (profileOf): what the masking runs under. */
        readonly maskingProfile: MaskingProfile;
        /** The project's erasure mark, read before the masking (erasureMarkOf): null where no project was read, or for a broken database. */
        readonly erasureMark: number | null;
        /** The receipt's ticket the statement took, before the masking; null where a job has the key (ticketOf). */
        readonly receiptTicket: number | null;
        /** The session of the document the request's page names, where the core holds it; none for no page named (sessionColumn). */
        readonly documentSession: DocumentSession | null;
        /**
         * The writer's candidate of the Space of the memory the write names as replaced, its document (spaceCandidates.ts): the request gate
         * decides it, and the memory is read in it where admitted. None, null, for a write that names none; empty where no such document is.
         */
        readonly candidates: readonly GateCandidate[] | null;
        /** The version a typed write's selector names, read where no job names the operation; none of a write of no selector, or of one it names none. */
        readonly typed: SelectedVersion | null;
        /** What the write's copied tags read where no job names it (copiedMaterial.ts): none of a write that declares none. */
        readonly copied: CopiedColumn | null;
    };

export type WrapRow = readonly [number, string | null, number, string, string];

/** The wraps as the statement read them, their bytes in hex, in the base64url the channel carries. */
export const carried = (rows: readonly WrapRow[]): readonly CarriedWrap[] => rows.map(([purpose, space, counter, kid, hex]) => ({ purpose, space, counter, kid, blob: Buffer.from(hex, 'hex').toString('base64url') }));

export type KnownRow = ReadonlyArray<readonly [string, 'PERSON' | 'ORGANIZATION' | 'LOCATION', (readonly string[])?]>;

/** A known name as a masking is handed it: its id, its saved type, and a person's name's word keys where its claim proposed any. */
export const knownOfRow = ([id, type, words]: KnownRow[number]): KnownIdentity => ({ id, type, ...(type === 'PERSON' && (words ?? []).length > 0 ? { words: words! } : {}) });

/** The project's vetoes as a statement reads them: each pair, the smaller id first, VETOES_CARRIED_MOST and one more at most. */
export type VetoRow = ReadonlyArray<readonly [string, string]>;

/** The vetoes a statement read as a masking carries them: past VETOES_CARRIED_MOST, said so and none carried (packages/masker-wire, Vetoes). */
export function vetoesOf(rows: VetoRow): Vetoes {
    return rows.length > VETOES_CARRIED_MOST ? { pairs: [], past: true } : { pairs: rows.map(([a, b]): readonly [string, string] => [a, b]), past: false };
}

/**
 * The receipt's ticket a door's first statement took (core.receipt_tickets, int8), before any masking: a whole number from 1, or null where it
 * took none -- the operation's key names a job already, or no credential holds. What orders a document's versions (maskedIngest.ts).
 */
export function ticketOf(value: unknown): number | null {
    if (value === null || value === undefined) return null;
    const n = typeof value === 'string' && /^[0-9]+$/.test(value) ? Number(value) : value;
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 1) throw new TypeError(`the receipt's ticket read ${String(value)}, no whole number from 1 up`);
    return n;
}

/** The next receipt's ticket as a column of a door's first statement, taken where `takes` holds: a credential that holds, and no job of its key. */
export const ticketColumn = (takes: SQL): SQL<string | null> =>
    sql<string | null>`CASE WHEN ${takes} THEN pg_catalog.nextval('core.receipt_tickets'::pg_catalog.regclass) END`;

/** The columns of a job that a door's first statement reads of the one its operation names. */
export const NAMED_JOB = Object.freeze({
    jobId: ingestJobs.jobId, requestFingerprint: ingestJobs.requestFingerprint, state: ingestJobs.state, documentId: ingestJobs.documentId,
    documentVersion: ingestJobs.documentVersion, replacesDocument: ingestJobs.replacesDocument, replacesBecause: ingestJobs.replacesBecause,
});

/** A lateral of a first statement's FROM that reads one job at the most by NAMED_JOB's columns, with the subquery of it that the statement's columns ask. */
export const jobNamed = <Row extends Readonly<Record<keyof typeof NAMED_JOB, SQLWrapper>>>(row: Row) => ({
    row,
    job: sql`SELECT ${row.jobId} AS job_id, ${row.requestFingerprint} AS request_fingerprint, ${row.state} AS state, ${row.documentId} AS document_id,
        ${row.documentVersion} AS document_version, ${row.replacesDocument} AS replaces_document, ${row.replacesBecause} AS replaces_because WHERE ${row.jobId} IS NOT NULL`,
});

/**
 * The job a door's operation names, read once in its first statement, a lateral of its FROM by ingest_jobs_operation_uq: its row, and `job`, a
 * subquery of that row alone, empty where none, which every column that asks whether a job names the operation reads with no probe more.
 */
export const namedJob = (db: Executor, actorKind: 'subject' | 'api_key', actorId: SQLWrapper, idempotencyKeyDigest: string) => jobNamed(db.select(NAMED_JOB).from(ingestJobs)
    .where(and(eq(ingestJobs.actorKind, actorKind), sql`${ingestJobs.actorId} = ${actorId}`, eq(ingestJobs.idempotencyKeyDigest, idempotencyKeyDigest))).as('named_job'));

/**
 * A typed write's version as its first statement reads it: its contract whole, as its third stage reads it, its state, and how its type's rows
 * write their key (writtenKeys.ts); none of a selector that names none.
 */
export type SelectedVersion = TypeContract & { readonly state: string; readonly written: WrittenKeys };

/**
 * The version a typed write's selector names, a column of its first statement: one probe of record_types_id_uq, read only where no job names the
 * operation, which a retry matches by its fingerprint whatever the version's state since; NULL with no selector.
 */
export const selectedColumn = (projectId: SQLWrapper | string | null, selected: TypedSelector | null, job: SQL): SQL<SelectedVersion | null> => (selected === null ? sql`NULL::pg_catalog.jsonb`
    : sql<SelectedVersion | null>`(SELECT ${contractObject('t', [['state', 'state']])} || pg_catalog.jsonb_build_object('written', ${writtenKeys('t')})
        FROM core.record_types t WHERE t.project_id = ${projectId}::pg_catalog.text AND t.type_id = ${selected.id} AND t.version = ${selected.version}::pg_catalog.int4
        AND NOT EXISTS (${job}))`);

/** The registry's generation as a statement reads it (core.identity_generations, int8): a whole number from 0, a project that published none at 0. */
export function registryGenerationOf(value: unknown): number {
    const n = typeof value === 'string' && /^[0-9]+$/.test(value) ? Number(value) : value;
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) throw new TypeError(`the registry's generation read ${String(value)}, no whole number from 0 up`);
    return n;
}

/** The project's newest generation as a column of a statement: NULL where it published none. */
const newestGeneration = (projectId: string | null | SQLWrapper): SQL =>
    sql`(SELECT pg_catalog.max(g.generation) FROM core.identity_generations g WHERE g.project_id = ${projectId}::pg_catalog.text)`;

/**
 * The root of the class of `identity` at the project's newest generation, one column `root`: the identity itself where no generation links
 * it (core.identity_roots, by its key). Each identity has one, so that two classes are one where their roots are.
 */
export const classRoot = (projectId: string | null | SQLWrapper, identity: SQL): SQL =>
    sql`SELECT COALESCE((SELECT r.root_id FROM core.identity_roots r WHERE r.project_id = ${projectId}::pg_catalog.text
        AND r.generation = ${newestGeneration(projectId)} AND r.entity_id = ${identity}), ${identity}) AS root`;

/** The members of the class whose root is `root` at the newest generation, the root first, one column `id` (by the root's index). */
export const rootMembers = (projectId: string | null | SQLWrapper, root: SQL): SQL =>
    sql`SELECT ${root} AS id UNION ALL SELECT r.entity_id FROM core.identity_roots r WHERE r.project_id = ${projectId}::pg_catalog.text
        AND r.generation = ${newestGeneration(projectId)} AND r.root_id = ${root}`;

/** The project's newest name identities, each with its saved type, and with a person's name's word keys where `words`, which a write's masking reads not. */
const knownNames = (projectId: string | null | SQLWrapper, job: SQL, words: boolean) => sql<KnownRow>`(SELECT coalesce(pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_array(k.entity_id, k.entity_type${words ? sql`, k.word_keys` : sql``})), '[]'::pg_catalog.jsonb) FROM (
    SELECT e.entity_id, e.entity_type${words ? sql`, e.word_keys` : sql``} FROM core.entity_identity e
    WHERE e.project_id = ${projectId} AND e.entity_class = 'name' AND NOT e.parts_only AND NOT EXISTS (${job})
    ORDER BY e.created_at DESC LIMIT ${KNOWN_IDENTITIES_BOUND}) k)`;

/**
 * What the call to the masker carries, one copy for both forms and the edge's admission (edgeAdmission.ts), each a sub-SELECT by an index: the workspace's
 * roots in service; the current epoch's wraps; the operation's job, its state the surface's and its replacement, the memory it bound read where its request
 * names one (`replaced`; ingestJobs.ts); the newest name identities when no job names the operation; and, carried past the call, its erasure mark (erasureMarkOf).
 */
export function carriedParts(projectId: string | null | SQLWrapper, clusterId: string | null, spaceEpoch: unknown, job: SQL, replaced = false, profile?: SQL<unknown>) {
    return {
        roots: sql<readonly WrapRow[]>`(SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(w.purpose, w.cluster_id, w.counter, w.key_id, pg_catalog.encode(w.ciphertext, 'hex')) ORDER BY w.counter DESC, w.key_id), '[]'::pg_catalog.jsonb)
            FROM core.enclave_wraps w WHERE w.project_id = ${projectId} AND w.scope = '' AND w.purpose = 1)`,
        epochKeys: sql<readonly WrapRow[]>`(SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(w.purpose, w.cluster_id, w.counter, w.key_id, pg_catalog.encode(w.ciphertext, 'hex')) ORDER BY w.key_id), '[]'::pg_catalog.jsonb)
            FROM core.enclave_wraps w WHERE w.project_id = ${projectId} AND w.scope = ${clusterId} AND w.purpose = 2 AND w.counter = (${spaceEpoch}))`,
        job: sql<JobRow | null>`(SELECT pg_catalog.jsonb_build_array(j.job_id, j.request_fingerprint, ${publicJobState(sql.raw('j.state'))}, j.document_id, j.document_version,
            ${replacementOf(sql.raw('j'), replaced ? replacedThere(sql.raw('j'), projectId) : null)})
            FROM (${job}) j)`,
        known: knownNames(projectId, job, false),
        // A turn's, which reads its words as a question's (the masker's question.ts, questionDeps): each person with its name's word keys.
        knownWithWords: knownNames(projectId, job, true),
        // The project's vetoes, each as the pairs of its two classes' members at the newest generation, since a veto holds between classes
        // (packages/identity-classes): one more than a call carries at most, of as many vetoes, so that a project past them is said so
        // (vetoesOf). Two roots once, each pair once. Read beside the generation its operation publishes with it; none where a job names it.
        vetoes: sql<VetoRow>`(SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(LEAST(p.x COLLATE "C", p.y COLLATE "C"), GREATEST(p.x COLLATE "C", p.y COLLATE "C"))), '[]'::pg_catalog.jsonb) FROM (
            SELECT x.id AS x, y.id AS y FROM (SELECT DISTINCT LEAST(a.root, b.root) AS a, GREATEST(a.root, b.root) AS b FROM (
                SELECT v.entity_id, v.other_id FROM core.identity_vetoes v WHERE v.project_id = ${projectId} AND NOT EXISTS (${job}) LIMIT ${VETOES_CARRIED_MOST + 1}) AS v
                CROSS JOIN LATERAL (${classRoot(projectId, sql`v.entity_id`)}) AS a CROSS JOIN LATERAL (${classRoot(projectId, sql`v.other_id`)}) AS b) AS c
            CROSS JOIN LATERAL (${rootMembers(projectId, sql`c.a`)}) AS x CROSS JOIN LATERAL (${rootMembers(projectId, sql`c.b`)}) AS y
            WHERE c.a <> c.b OR x.id < y.id
            LIMIT ${VETOES_CARRIED_MOST + 1}) p)`,
        registryGeneration: registryGenerationColumn(projectId),
        // The statement's own read of the project's row where it makes one (profileOfRow), a read by the key only where it makes none.
        maskingProfile: profile ?? profileColumn(projectId),
        erasureMark: erasureMarkColumn(projectId),
    };
}

/** The registry's published generation, the newest of the project (identityGenerations.ts), as a column: what a request fixes its view on, by the key. */
export const registryGenerationColumn = (projectId: string | null | SQLWrapper): SQL<string> =>
    sql<string>`COALESCE((SELECT pg_catalog.max(g.generation) FROM core.identity_generations g WHERE g.project_id = ${projectId}::pg_catalog.text), 0)`;

/** The project's erasure mark as a column of a statement, the one copy (erasureMarkOf reads it): under no lock, NULL where no row is read. */
export const erasureMarkColumn = (projectId: string | null | SQLWrapper): SQL<string | null> =>
    sql<string | null>`(SELECT m.mark FROM core.erasure_marks m WHERE m.project_id = ${projectId}::pg_catalog.text)`;

/**
 * THE ERASURES' LINE, its one copy: the project's advisory lock, which an erasure takes whole and a writer of the worker's, a stage or a slice of the
 * identity step, shared, each before the mark's row and to its end. A row held FOR SHARE is shared past an update that waits; this lock is granted in
 * the order asked: an erasure waits for the writers already in line, those after it wait for it. No request takes it.
 */
export const erasureLine = (projectId: string | SQLWrapper, place: 'whole' | 'shared'): SQL =>
    sql`pg_catalog.${sql.raw(place === 'whole' ? 'pg_advisory_xact_lock' : 'pg_advisory_xact_lock_shared')}(pg_catalog.hashtextextended(pg_catalog.json_build_array('erasure', ${projectId}::pg_catalog.text)::pg_catalog.text, 0)) IS NOT NULL`;

/**
 * THE MARK'S RULE, its one copy: every writer of a person's rows holds its project's row of the mark FOR SHARE, with this column, before any row it
 * writes, but a third stage's types, inserted first and rolled back where its transition finds the mark moved -- in the erasures' line, the worker's --; a
 * veto's writer holds it `alone` (an erasure waited for, or `refuse`d, 55P03), a keeping of names alone in the line whole, unmoved; each erasure moves
 * it first, to its end; NULL, no row, is refused (ErasureMarkMissing). By its text: tables.ts. */
export const erasureMarkHeld = (projectId: string | SQLWrapper, during: 'line' | 'wait' | 'refuse' = 'wait', hold: 'shared' | 'alone' = 'shared'): SQL<string | null> =>
    sql<string | null>`(SELECT m.mark FROM core.erasure_marks AS m WHERE m.project_id = ${projectId}::pg_catalog.text${during === 'line' ? sql` AND ${erasureLine(projectId, hold === 'alone' ? 'whole' : 'shared')}` : sql``} FOR ${sql.raw(hold === 'alone' ? 'NO KEY UPDATE' : 'SHARE')}${sql.raw(during === 'refuse' ? ' NOWAIT' : '')})`;

/** A session as a door's statement reads it: its id, whether the page completes the open version, and the names its document's pages proposed. */
export type SessionRow = readonly [string, boolean, KnownRow];

/** The writer whose document a page names: its namespace's kind and id, as core.documents' owner columns hold them. */
export type DocumentOwner = { readonly kind: string | SQLWrapper; readonly id: string | SQLWrapper };

/**
 * The session of the writer's document `page` names, a column of a door's first statement, read only where no job names the operation:
 * one row by documents_source_uq, none where the core holds no such document yet. `last` where the page is the one its version open on the
 * document lacks; the names its pages proposed (session_known) as the registry holds them now, newest first, none born of its parts alone.
 */
export function sessionColumn(db: Executor, page: NamedPage | null, at: { readonly projectId: string | null | SQLWrapper; readonly clusterId: string | null; readonly owner: DocumentOwner }, job: SQL): SQL<SessionRow | null> {
    if (page === null) return sql<null>`NULL::pg_catalog.jsonb`;
    // `last` compares the open version with the page's, false for a page sent alone, whose version is null. The field is one SQL in another:
    // a single table's select list names its columns bare, which in the sub-selects below would name their own tables' (21000).
    const read = db.select({
        session: sql`${sql`pg_catalog.jsonb_build_array(${documents.sessionId}, coalesce(${documents.openVersion} = ${page.version}::pg_catalog.text AND ${documents.openPages} = 1
            AND coalesce((SELECT rp.version FROM core.received_pages rp WHERE rp.project_id = ${documents.projectId} AND rp.document_id = ${documents.documentId}
                AND rp.page_number = ${page.pageNumber}::pg_catalog.int4), 0) < (SELECT r.version FROM core.document_receipts r
                WHERE r.project_id = ${documents.projectId} AND r.document_id = ${documents.documentId} AND r.version_id = ${page.version}::pg_catalog.text), false),
            (SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(e.entity_id, e.entity_type) ORDER BY k.n DESC), '[]'::pg_catalog.jsonb)
                FROM pg_catalog.unnest(${documents.sessionKnown}) WITH ORDINALITY AS k(id, n)
                JOIN core.entity_identity e ON e.project_id = ${documents.projectId} AND e.entity_id = k.id AND e.entity_class = 'name' AND NOT e.parts_only))`}`,
    }).from(documents).where(and(
        sql`${documents.projectId} = ${at.projectId}::pg_catalog.text`, sql`${documents.clusterId} = ${at.clusterId}::pg_catalog.text`,
        sql`${documents.ownerKind} = ${at.owner.kind}::pg_catalog.text`, sql`${documents.ownerId} = ${at.owner.id}::pg_catalog.text`,
        eq(documents.sourceDoc, page.sourceDoc), sql`NOT EXISTS (${job})`,
    ));
    return sql<SessionRow | null>`(${read})`;
}

/** The session a statement read, none where it read no document; and its names, as the known identities' row reads them. */
export function readSession(row: SessionRow | null): { readonly session: DocumentSession | null; readonly known: Known } {
    if (row === null) return { session: null, known: [] };
    return { session: Object.freeze({ id: row[0], last: row[1] }), known: row[2].map(([id, type]) => ({ id, type })) };
}

/**
 * The identities a masking is handed: the names the page's document's pages proposed first, then the project's newest, each once, at most
 * KNOWN_IDENTITIES_BOUND, so that a document's names outlive the project's newer ones in what its later pages are masked against.
 */
export function knownWithSession(session: Known, project: Known): Known {
    const seen = new Set<string>();
    const out: Array<Known[number]> = [];
    for (const identity of [...session, ...project]) {
        if (out.length === KNOWN_IDENTITIES_BOUND) break;
        if (seen.has(identity.id)) continue;
        seen.add(identity.id);
        out.push(identity);
    }
    return out;
}

/** What the carried parts read, as the route hands them on. */
export function carriedOf(row: {
    readonly roots: readonly WrapRow[]; readonly epochKeys: readonly WrapRow[]; readonly job: JobRow | null; readonly known: KnownRow; readonly vetoes: VetoRow;
    readonly registryGeneration: unknown; readonly maskingProfile: unknown; readonly erasureMark: unknown;
}) {
    return {
        roots: carried(row.roots),
        epochKeys: carried(row.epochKeys),
        job: row.job === null ? null : { jobId: row.job[0], requestFingerprint: row.job[1], state: row.job[2], documentId: row.job[3], version: row.job[4], replacement: row.job[5] },
        known: row.known.map(knownOfRow),
        vetoes: vetoesOf(row.vetoes),
        registryGeneration: registryGenerationOf(row.registryGeneration),
        maskingProfile: profileOf(row.maskingProfile),
        erasureMark: erasureMarkOf(row.erasureMark),
    };
}

/**
 * The Space of the document a write names as replaced, by its id in the statement's project, `project`: the one candidate of its writer's a
 * first statement reads (spaceCandidates.ts), which the request gate decides. No reader is handed the row: the write's second statement reads
 * the memory under its writer's rule in that Space, where the gate admits it (maskedIngest.ts, replacedPart).
 */
export function replacedSpaceOf(db: Executor, project: SQLWrapper, documentId: string) {
    return db.select({ space: documents.clusterId }).from(documents).where(and(eq(documents.projectId, project), eq(documents.documentId, documentId)));
}

/**
 * The session `proof` names, its keys, its subject's write facts in the Space, and what a call to the masker carries, in one statement. No
 * live session, no row: nothing past it is read. Its proof's thumbprint is null, the sealed route's: the proof of an envelope names its key
 * by a kid, and is verified in memory against the keys this returns.
 */
export async function readSealedIngestFacts(
    db: Executor, scope: SpaceScope, proof: SessionProof, idempotencyKeyDigest: string, page: NamedPage | null = null, replaces: string | null = null,
    selected: TypedSelector | null = null, copies: readonly string[] = [],
): Promise<SealedIngestFacts> {
    const session = liveSession(db, proof).as('live_session');
    const projectId = comparable(scope.projectId);
    const clusterId = comparable(scope.clusterId);
    const { live, grant, spaceState, spaceEpoch, membership } = factParts(db, projectId, clusterId, session.subject, false);
    const operationJob = namedJob(db, 'subject', session.subject, idempotencyKeyDigest);
    const { job } = operationJob;
    const parts = carriedParts(projectId, clusterId, spaceEpoch, job, replaces !== null, profileOfRow(live.maskingVersion, live.maskingOff));
    const [row] = await rowsOrFailure(db.select({
        sessionId: session.sessionId,
        sessionSubject: session.subject,
        sessionExpiresAt: session.expiresAt,
        sessionUse: session.use,
        profile: session.profile,
        clientKeyJwk: session.clientKeyJwk,
        clientKeyThumbprint: session.clientKeyThumbprint,
        previousKeyJwk: session.previousKeyJwk,
        previousKeyThumbprint: session.previousKeyThumbprint,
        previousKeyUntil: session.previousKeyUntil,
        incarnationId: live.incarnationId,
        status: live.status,
        state: live.state,
        subjectIsOwner: sql<boolean>`coalesce(${live.ownerId} = ${session.subject}, false)`,
        subjectIsAdministrator: sql<boolean>`${exists(grant)}`,
        spaceState: sql<string | null>`${spaceState}`,
        currentEpoch: sql<number | null>`${spaceEpoch}`,
        subjectIsMember: sql<boolean>`${exists(membership)}`,
        roots: parts.roots,
        epochKeys: parts.epochKeys,
        job: parts.job,
        known: parts.known,
        vetoes: parts.vetoes,
        registryGeneration: parts.registryGeneration,
        maskingProfile: parts.maskingProfile,
        erasureMark: parts.erasureMark,
        // The session's row is the statement's FROM: a ticket for every request of a live session whose key names no job yet.
        receiptTicket: ticketColumn(sql`NOT EXISTS (${job})`),
        documentSession: sessionColumn(db, page, { projectId, clusterId, owner: { kind: 'subject', id: session.subject } }, job),
        ...(replaces === null ? {} : { candidates: gateCandidates(db, { subject: session.subject }, live.projectId, replacedSpaceOf(db, live.projectId, replaces)) }),
        selected: selectedColumn(projectId, selected, job),
        copied: copiedColumn(db, live.projectId, { kind: 'subject', subject: session.subject }, copies, job),
    })
        .from(session)
        .leftJoin(live, sql`true`)
        .leftJoinLateral(operationJob.row, sql`true`));
    if (row === undefined) return { session: null };
    const vouched: Session = Object.freeze({ sessionId: row.sessionId, subject: row.sessionSubject, expiresAt: row.sessionExpiresAt, use: row.sessionUse as Session['use'], key: sessionKeysOf(row) });
    const { roots, epochKeys, job: job_, known: newest, vetoes, registryGeneration, maskingProfile, erasureMark } = carriedOf(row);
    const receiptTicket = ticketOf(row.receiptTicket);
    const { session: documentSession, known: proposed } = readSession(row.documentSession);
    const known = knownWithSession(proposed, newest);
    const candidates = replaces === null ? null : gateOf((row as { candidates?: Parameters<typeof gateOf>[0] }).candidates ?? null);
    const typed = row.selected;
    const copied = row.copied;
    if (row.status === null || row.state === null || row.incarnationId === null) {
        return {
            session: vouched, facts: NO_PROJECT, incarnationId: null, roots, epochKeys, job: job_, known, vetoes, registryGeneration, maskingProfile, erasureMark, receiptTicket, documentSession,
            candidates, typed, copied,
        };
    }
    return {
        session: vouched,
        facts: factsOf({
            status: row.status, state: row.state, subjectIsOwner: row.subjectIsOwner, subjectIsAdministrator: row.subjectIsAdministrator,
            spaceState: row.spaceState, currentEpoch: row.currentEpoch, subjectIsMember: row.subjectIsMember,
        }),
        incarnationId: row.incarnationId, roots, epochKeys, job: job_, known, vetoes, registryGeneration, maskingProfile, erasureMark, receiptTicket, documentSession, candidates, typed,
        copied,
    };
}

/** What the key's form read: no key that holds, and why, for the outcome; or the key with its client's key, and what the call carries. */
export type SealedIngestFactsUnderKey =
    | { readonly key: null; readonly reason: 'no_live_key' | 'client_proof_invalid' }
    | {
        readonly key: ApiKey;
        /** The client's key the key's row binds: the one the envelope's proof verifies with, or none does. */
        readonly clientKey: { readonly jwk: ClientKeyJwk; readonly thumbprint: string };
        readonly facts: SpaceWriteFacts;
        readonly incarnationId: string | null;
        readonly roots: readonly CarriedWrap[];
        readonly epochKeys: readonly CarriedWrap[];
        readonly job: NamedJob | null;
        readonly known: ReadonlyArray<{ readonly id: string; readonly type: 'PERSON' | 'ORGANIZATION' | 'LOCATION' }>;
        /** The project's vetoes, read beside its generation (vetoesOf). */
        readonly vetoes: Vetoes;
        /** The project's registry's generation, read with the known identities (registryGenerationOf). */
        readonly registryGeneration: number;
        /** The project's masking profile, read beside it (profileOf): what the masking runs under. */
        readonly maskingProfile: MaskingProfile;
        /** The project's erasure mark, read before the masking (erasureMarkOf): null where no project was read, or for a broken database. */
        readonly erasureMark: number | null;
        /** The receipt's ticket the statement took, before the masking; null where a job has the key (ticketOf). */
        readonly receiptTicket: number | null;
        /** The session of the document the request's page names, where the core holds it; none for no page named (sessionColumn). */
        readonly documentSession: DocumentSession | null;
        /** The namespace the statement composed (keyOwner), which the key writes in: none where no row of the key's app holds the end user named. */
        readonly owner: DelegatedNamespace | null;
        /**
         * The writer's candidate of the Space of the memory the write names as replaced, its document (spaceCandidates.ts): the request gate
         * decides it, and the memory is read in it where admitted. None, null, for a write that names none; empty where no such document is.
         */
        readonly candidates: readonly GateCandidate[] | null;
        /** The version a typed write's selector names, read where no job names the operation; none of a write of no selector, or of one it names none. */
        readonly typed: SelectedVersion | null;
        /** What the write's copied tags read where no job names it (copiedMaterial.ts): none of a write that declares none. */
        readonly copied: CopiedColumn | null;
    };

/**
 * A key's writer as a statement composes it from the key's row and the end user's row it joined (endUsers.ts, namedEndUser): its app's
 * namespace, or its end user's; none, NULL, where the statement found no row of hers. The one composition: the statement's own parts read
 * it, and the route carries what it returns (ownerRead) to the reader, the writer and the job.
 */
export function keyOwner(appId: SQLWrapper, endUser: NamedEndUser | null): DocumentOwner {
    return endUser === null ? { kind: 'app', id: appId } : { kind: 'app_end_user', id: endUser.ownerId };
}

/** The namespace keyOwner composed, as the statement returned its id: none where it read no row of hers. */
export function ownerRead(endUser: NamedEndUser | null, ownerId: string | null): DelegatedNamespace | null {
    return ownerId === null ? null : Object.freeze({ kind: endUser === null ? 'app' : 'app_end_user', id: ownerId });
}

/**
 * One statement: the key the bearer's digest names, with its client's key, compared with the envelope proof's kid in memory (keyRefused), the
 * write facts of the Space `scope` names, the row of the end user the request names, of the key's app, and what a call to the masker carries,
 * the project joined only under a key that holds and every part read by the joined project's id: under none, nothing past the key is read.
 */
export async function readSealedIngestFactsUnderApiKey(
    db: Executor, scope: SpaceScope, proof: ApiKeyProof, idempotencyKeyDigest: string, page: NamedPage | null = null, endUser?: string, replaces: string | null = null,
    selected: TypedSelector | null = null, copies: readonly string[] = [],
): Promise<SealedIngestFactsUnderKey> {
    const key = presentedApiKey(db, proof).as('presented_key');
    const clusterId = comparable(scope.clusterId);
    const { live, spaceState, spaceEpoch } = factParts(db, comparable(scope.projectId), clusterId, null, false);
    const operationJob = namedJob(db, 'api_key', key.lineageId, idempotencyKeyDigest);
    const { job } = operationJob;
    const parts = carriedParts(live.projectId, clusterId, spaceEpoch, job, replaces !== null, profileOfRow(live.maskingVersion, live.maskingOff));
    // The client's key off the key's own row, by its id: the row presentedApiKey found, its jsonb as stored (jsonbAsStored.ts).
    const clientKey = db.select({ jwk: jsonbAsStored(apiKeys.clientKeyJwk) }).from(apiKeys).where(eq(apiKeys.keyId, key.keyId));
    const named = endUser === undefined ? null : namedEndUser(db, endUser, key);
    const owner = keyOwner(key.appId, named);
    const read = db.select({
        keyId: key.keyId,
        projectId: key.projectId,
        appId: key.appId,
        lineageId: key.lineageId,
        heldBy: key.heldBy,
        spaceIds: key.spaceIds,
        readSpaceIds: key.readSpaceIds, readClearPolicy: key.readClearPolicy,
        operations: key.operations,
        keyClearPolicy: key.keyClearPolicy,
        appClearPolicy: key.appClearPolicy, hostApproval: key.hostApproval,
        expiresAt: key.expiresAt, appRequestsPerMinute: key.appRequestsPerMinute,
        clientKeyThumbprint: key.clientKeyThumbprint,
        holds: key.holds,
        clientKeyJwk: sql<ClientKeyJwk | null>`(${clientKey})`,
        incarnationId: live.incarnationId,
        status: live.status,
        state: live.state,
        spaceState: sql<string | null>`${spaceState}`,
        currentEpoch: sql<number | null>`${spaceEpoch}`,
        roots: parts.roots,
        epochKeys: parts.epochKeys,
        job: parts.job,
        known: parts.known,
        vetoes: parts.vetoes,
        registryGeneration: parts.registryGeneration,
        maskingProfile: parts.maskingProfile,
        erasureMark: parts.erasureMark,
        receiptTicket: ticketColumn(sql`${key.holds} AND NOT EXISTS (${job})`),
        documentSession: sessionColumn(db, page, { projectId: live.projectId, clusterId, owner }, job),
        ownerId: sql<string | null>`${owner.id}`,
        ...(replaces === null ? {} : {
            candidates: gateCandidates(db, { keySpaces: key.spaceIds, keyReadSpaces: key.readSpaceIds }, live.projectId, replacedSpaceOf(db, live.projectId, replaces)),
        }),
        selected: selectedColumn(live.projectId, selected, job),
        copied: copiedColumn(db, live.projectId, {
            kind: 'key', ownerKind: sql`${owner.kind}::pg_catalog.text`, ownerId: sql`${owner.id}`, spaceIds: key.spaceIds, readSpaceIds: key.readSpaceIds,
            readClear: key.readClearPolicy,
        }, copies, job),
    })
        .from(sql`(SELECT 1) AS presented`)
        .leftJoin(key, sql`true`)
        .leftJoin(live, sql`${key.holds}`)
        .leftJoinLateral(operationJob.row, sql`true`);
    const [row] = await rowsOrFailure(named === null ? read : read.leftJoin(named.row, named.on));
    const refusal = keyRefused(row, proof);
    if (row === undefined || refusal !== null || row.clientKeyJwk === null || row.clientKeyThumbprint === null) return { key: null, reason: refusal ?? 'no_live_key' };
    const held = apiKeyOf(row as Parameters<typeof apiKeyOf>[0]);
    // The row's JWK, a P-256 public key and nothing else (api_keys_client_key_jwk_chk), and its thumbprint, which keyRefused held the proof's to.
    const client = { jwk: row.clientKeyJwk, thumbprint: row.clientKeyThumbprint };
    const carried = carriedOf(row);
    const { session: documentSession, known: proposed } = readSession(row.documentSession);
    const carriedRow = {
        ...carried, known: knownWithSession(proposed, carried.known), receiptTicket: ticketOf(row.receiptTicket), documentSession, owner: ownerRead(named, row.ownerId),
        candidates: replaces === null ? null : gateOf((row as { candidates?: Parameters<typeof gateOf>[0] }).candidates ?? null), typed: row.selected,
        copied: row.copied,
    };
    if (row.status === null || row.state === null || row.incarnationId === null) return { key: held, clientKey: client, facts: NO_PROJECT, incarnationId: null, ...carriedRow };
    return {
        key: held,
        clientKey: client,
        facts: factsOf({
            status: row.status, state: row.state, subjectIsOwner: false, subjectIsAdministrator: false,
            spaceState: row.spaceState, currentEpoch: row.currentEpoch, subjectIsMember: false,
        }),
        incarnationId: row.incarnationId,
        ...carriedRow,
    };
}
