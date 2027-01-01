// The stages' writer of the ingest by document: what a stage of a document's version reads, and the one transaction each stage is -- 1 its
// passages, its tables' lines and its forms; 2 its brief; 3 its records --, each a job of its own in the queue, a later one enqueued in the
// transaction of the one before (enqueueNext): the first commit makes the version readable before its brief and records. Data access
// only: what a stage generates and masks, and which outcome it comes to, is decided in services/core/src/ingest/document/ on what this
// module returns. The protocol, which documentStages.test.ts holds: the project's erasure mark read with the source; the transaction's
// first statement the transition of the document's row, holding the mark and comparing it, its guard in the WHERE (sealedIngestFacts.ts,
// erasureMarkHeld) -- but a third stage's types, inserted before it and rolled back with it --; no row moved told apart by reading again
// (outcomeOf); every other row written after the transition; a first stage's pages taken locked. The commit checks a first stage's
// fingerprint and a record's source whatever the writer wrote, and its write gate lets a credential that stopped holding write no stage.
// READ COMMITTED with explicit row locks, so that each statement reads after the locks before it waited (transactionLevel.test.ts).

import { TransactionRollbackError, and, asc, eq, isNotNull, isNull, lte, notExists, sql, type AnyColumn, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { Database, Executor, Transaction } from '../../../../packages/db/src/index.ts';
import { parseTags } from '../../../../packages/gbtag/src/index.ts';
import type { MaskingProfile, ReplacesBecause, Vetoes } from '../../../../packages/masker-wire/src/index.ts';
import { decideSpaceWrite, type SpaceWriteFacts, type SpaceWriteRefusal } from '../../../../packages/kernel-authorization/src/index.ts';
import { publicationAsked, rejectionOutcome, spacePublicationFor, stageJobOf, type SealedFamily } from '../ingest/contract.ts';
import type { FamilyRegistryWrite, KeyAtCommit, SpaceScope } from '../ingest/ports.ts';
import { TYPES_A_WRITER_CREATES, type CatalogType, type TypeContract } from '../catalog/typeContract.ts';
import { codePoints } from '../ingest/document/derived.ts';
import { keyOpenAt } from '../keys/apiKeys.ts';
import {
    conversationMessages, deletionCounters, documents, ingestJobs, memories, passageLexicon, passages, recordParticipants, recordVectors, tableLines, tier3Namespaces, vocabularyUnits, writtenAsOne,
} from '../schema/index.ts';
import { EMBEDDING_DIMENSIONS } from '../schema/columns.ts';
import { lexicalText, spaceKeyOf } from '../search/lexical.ts';
import {
    IngestJobFenced, LEASE_EXPIRED, fencedJob, finishIngestJob, millisecondsOf, recoverIngestJobStages, succeedInTransaction, waitsForOthers, type ClaimedStageJob,
    type IngestJobFinishUnhonoured, type IngestJobLease, type IngestJobWait, type IngestJobWaited, type Recovered,
} from './ingestJobs.ts';
import type { ChangeOwners } from './changeOwners.ts';
import { NO_TYPES, changeWritten, idListOf, movedRowOf, typesNamed, type ChangedColumn, type ChangeOwner, type MovedRow } from './documentChanges.ts';
import { instantOf } from './instants.ts';
import { jsonbAsStored } from './jsonbAsStored.ts';
import { anyOf } from './listParameter.ts';
import { ATTEMPTS, postgresError, TRIED_AGAIN } from './postgresError.ts';
import { publishedInItsSpace, type ReadFactColumns } from './readRule.ts';
import { askedStepOf, keyed, requestKeyed, STEPS_TOLD, textsCounted } from './stepAsks.ts';
import { claimIdentities, registryCtes, type Claimed, type ProposedIdentity } from './registryWrite.ts';
import { ErasureMarkMissing, carried as wrapsOf, carriedOf, carriedParts, classRoot, erasureMarkColumn, erasureMarkHeld, type CarriedWrap, type WrapRow } from './sealedIngestFacts.ts';
import { profileOfRow } from './maskingProfile.ts';
import { readSpaceWriteFacts, readSpaceWriteFactsOfKeys } from './spaceWriteFacts.ts';
import { contractObject } from './catalogNames.ts';


/** The stages of a version, in their order: its passages, its brief, its records. */
export type StageNumber = 1 | 2 | 3;

/** A stage's job as the claim hands it (ingestJobs.ts), with the owner its document's change row names (changeOwners.ts). */
export type StageJob = ClaimedStageJob & { readonly changeOwner: string };

/**
 * How long a version's brief waits for the pages of its document to stop coming: `quietMs` for the next page, and `longestMs` in all, from when the document has been
 * without a brief as its pages came, so that one is begun though they never stop.
 */
export type BriefWait = { readonly quietMs: number; readonly longestMs: number };

/** A claimed job as its stage runs it, its change row's owner derived by `owners` from the job's namespace, its document's. */
export const stagedJob = (job: ClaimedStageJob, owners: ChangeOwners): StageJob => Object.freeze({ ...job, changeOwner: owners(job.owner) });

/** The document's row as a stage reads it, and the project's erasure mark read on the same snapshot. */
export type StageDocument = {
    readonly receivedVersion: number;
    readonly version: number;
    readonly stage: number;
    readonly sourceFingerprint: string | null;
    readonly erasureMark: readonly number[] | null;
    readonly briefNs: string | null;
    readonly spacePublication: unknown;
    /** What the version is, its records' copy of it (memories.source); who spoke it and its host: its receipt's declaration, every page's. */
    readonly source: string | null;
    readonly speaker: string | null;
    readonly host: string | null;
    /** The project's erasure mark: what the stage names. A project with no row of it is refused where it is read (ErasureMarkMissing). */
    readonly mark: number;
    /** The version sent whole open on the document, its pages still coming (maskedIngest.ts, open): the newest received, whose stage is to come. */
    readonly openVersion: string | null;
    /** The day of its statements and whether it is attested, as its row computes them (core-hierarchy.ts, stated_day, day_attested). */
    readonly statedDay: string | null;
    readonly dayAttested: boolean | null;
    /** Whether the version a reader sees was written under the project's mandate (core.documents.administered): what a version carrying its pages keeps of it. */
    readonly administered: boolean;
    /** The key that wrote the version a reader sees, by its lineage (core.documents.writer_key): what a version carrying its pages keeps of it. */
    readonly writerKey: string | null;
    /** The client's id of the document (core.documents.source_doc): a memory's, `mem_` and its memory id. */
    readonly sourceDoc: string;
    /** A typed write's records in flight, from its stage 1 to its stage 3; none for a text's version. */
    readonly typedRecords: TypedInFlight | null;
    /** The categories the masking of the version a reader sees left in clear (core.documents.masked_off). */
    readonly maskedOff: readonly string[];
    /** Whether a change of the masking profile withheld it (core.documents.withheld_at): no page of it is carried into a version after it. */
    readonly withheld: boolean;
};

/** The document's row and the project's mark, as columns of a stage's one read. */
function documentColumns(projectId: string) {
    return {
        receivedVersion: documents.receivedVersion,
        version: documents.version,
        stage: documents.stage,
        sourceFingerprint: documents.sourceFingerprint,
        erasureMark: documents.erasureMark,
        briefNs: documents.briefNs,
        spacePublication: jsonbAsStored(documents.spacePublication).as('space_publication'),
        source: documents.source,
        speaker: documents.speaker,
        host: documents.host,
        // The mark under no lock, read on the snapshot the stage's source is read on: a column, no statement more -- the route's own
        // column of it, the one copy (sealedIngestFacts.ts, erasureMarkColumn), which names its table by its text: a table's symbol in
        // a template a function returns is an access the index cannot resolve (tools/indexer/tables.ts).
        mark: sql<string | null>`${erasureMarkColumn(projectId)}::pg_catalog.int8`.as('mark'),
        openVersion: documents.openVersion,
        statedDay: documents.statedDay,
        dayAttested: documents.dayAttested,
        administered: documents.administered,
        writerKey: documents.writerKey,
        sourceDoc: documents.sourceDoc,
        typedRecords: jsonbAsStored(documents.typedRecords).as('typed_records'),
        maskedOff: documents.maskedOff,
        withheldAt: documents.withheldAt,
    };
}

function documentOf(row: { receivedVersion: number; version: number; stage: number; sourceFingerprint: string | null; erasureMark: readonly (number | string)[] | null; briefNs: string | null; spacePublication: unknown; source: string | null; speaker: string | null; host: string | null; mark: string | number | null; openVersion: string | null; statedDay: string | null; dayAttested: boolean | null; administered: boolean; writerKey: string | null; sourceDoc: string; typedRecords: unknown;
    maskedOff: readonly string[]; withheldAt: Date | null }): StageDocument {
    // Every read of the mark a stage makes comes here -- its source's, and its transition's outcome's after a hold that found no row.
    if (row.mark === null) throw new ErasureMarkMissing();
    return {
        receivedVersion: row.receivedVersion, version: row.version, stage: row.stage, sourceFingerprint: row.sourceFingerprint,
        erasureMark: row.erasureMark === null ? null : row.erasureMark.map(Number), briefNs: row.briefNs, spacePublication: row.spacePublication, source: row.source,
        speaker: row.speaker, host: row.host, mark: Number(row.mark), openVersion: row.openVersion, statedDay: row.statedDay, dayAttested: row.dayAttested, administered: row.administered, writerKey: row.writerKey, sourceDoc: row.sourceDoc,
        typedRecords: row.typedRecords as TypedInFlight | null, maskedOff: row.maskedOff, withheld: row.withheldAt !== null,
    };
}

/** The columns of a document's row its change row copies, as the statement that moved or read the row returns them (documentChanges.ts, changeWritten). */
export const CHANGED_COLUMNS = {
    projectId: documents.projectId, clusterId: documents.clusterId, documentId: documents.documentId, ownerKind: documents.ownerKind,
    ownerId: documents.ownerId, spacePublication: jsonbAsStored(documents.spacePublication).as('space_publication'), version: documents.version,
    stage: documents.stage, source: documents.source, speaker: documents.speaker, host: documents.host, versionAt: documents.versionAt,
    replacesDocument: documents.replacesDocument,
} satisfies { readonly [K in ChangedColumn]: SQLWrapper };

const theDocument = (job: Pick<StageJob, 'projectId' | 'documentId'>) => and(eq(documents.projectId, job.projectId), eq(documents.documentId, job.documentId));

// ------------------------------------------------------------------------------------------------------------- the first stage's source

/** Who wrote a page, as its job keeps it: a subject, or a key, by its lineage and its own id. */
export type PageWriter = { readonly kind: 'subject' | 'api_key'; readonly actorId: string; readonly keyId: string | null };

/** A writer as one string, the same for every page it wrote: what a stage's refusals of writers are kept by. */
export const writerKey = (writer: PageWriter): string => (writer.kind === 'subject' ? `subject:${writer.actorId}` : `api_key:${writer.keyId}`);

/** A page the route holds for a version, as its page job keeps it (core.ingest_jobs, kind 'page', state 'held'). */
export type HeldPage = {
    readonly jobId: string;
    /** The client's memory id of the page's write: its dictionary's associated data names it. */
    readonly memoryId: string;
    /** The version the page was received into. */
    readonly version: number;
    readonly page: number;
    readonly request: unknown;
    readonly typeMap: Readonly<Record<string, string>>;
    readonly tier3Ns: string;
    readonly sealed: { readonly epoch: number; readonly dictionary: readonly string[]; readonly values: ReadonlyArray<{ readonly id: string; readonly blob: string }>; readonly redactedLarge: number };
    /** The project's erasure mark the route read before the page was masked. */
    readonly erasureMark: number;
    /** Whether a veto published since the page was masked names an identity of the page's (vetoedSince): its first stage refuses it. */
    readonly vetoed: boolean;
    /** The categories the page's masking left in clear, as its write's stamp names them (core.tier3_namespaces.masked_by). */
    readonly maskedOff: readonly string[];
    /** Whether the project's profile masks one of them now (weakerThanProject): its first stage refuses it, as a veto's. */
    readonly weaker: boolean;
    /** The receipt's ticket its door took before its masking: of two writes of a page, the one received later, of the higher ticket, is the page. */
    readonly receiptTicket: number;
    /** The route's version order of it: 0 for a page that named another list of pages than its version was received with, which no version takes. */
    readonly versionOrder: number | null;
    /** Whether its version, sent whole, is over short of its last page, a newer one received before it: no version takes a page of it. */
    readonly over: boolean;
    /** Who wrote it: the credential its stage's commit holds the page to (StageTransaction.gateWriters). */
    readonly writer: PageWriter;
    /** Who it says spoke and what it is, as its door held them, and the host that wrote it; none of a page held without them. */
    readonly writing: PageWriting;
    /** The memory its write replaces, as its second statement bound it (maskedIngest.ts); none where it bound none. */
    readonly replaces: Replacement | null;
    /** Whether its writer held the project's mandate when its write's first statement read its facts (core.ingest_jobs.administered). */
    readonly administered: boolean;
};

/** A memory a write replaces, bound: the core's id of it, the version its writer's rule read -- a reader's, a turn's fact's its receipt's --, and why (core.ingest_jobs.replaces_document). */
export type Replacement = { readonly document: string; readonly version: number; readonly because: ReplacesBecause };

/** A page's writing, as its job keeps it; its version's, on its receipt and its document's row, the declaration every page it holds was written under. */
export type PageWriting = { readonly speaker: string | null; readonly source: string | null; readonly host: string | null };

/** A version's writing as its first stage writes it on its document's row: its receipt's declaration, and the zone its receipt keeps. */
export type VersionWriting = PageWriting & { readonly zone: number | null };

/**
 * A typed write's records in flight on its document's row, from its stage 1 to its stage 3: its selector, each record's values, the passage it
 * cites, its digest, and its place in its write where an erasure took a record before it (storeErasure.ts, leftInPlace); none, every one taken.
 */
export type TypedInFlight = {
    readonly type: { readonly id: string; readonly version: number };
    readonly records: ReadonlyArray<{ readonly fields: Readonly<Record<string, unknown>>; readonly passage: number; readonly mac?: string; readonly place?: number }>;
};

/**
 * Whether a held page's job, `j`, names an identity of a class a veto published since the page was masked keeps apart from another: a veto
 * of a version past the generation the page names (core.ingest_jobs.registry_generation), each side's class at the newest generation, by
 * its root: the vetoes' roots once, the page's identities' roots once.
 */
const vetoedSince = sql`EXISTS (SELECT 1 FROM pg_catalog.jsonb_object_keys(j.type_map) AS t(id) CROSS JOIN LATERAL (${classRoot(sql`j.project_id`, sql`t.id`)}) AS rt
        WHERE rt.root IN (SELECT r.root FROM core.identity_vetoes AS v CROSS JOIN LATERAL (VALUES (v.entity_id), (v.other_id)) AS e(id)
            CROSS JOIN LATERAL (${classRoot(sql`j.project_id`, sql`e.id`)}) AS r
            WHERE v.project_id = j.project_id AND v.input_version > coalesce(j.registry_generation, -1)))`;

/**
 * The categories a page's masking left in clear, off its write's stamp, its profile's (services/masker/src/maskedBy.ts): none where the stamp
 * names no profile. And whether a profile, the categories `off` selects, masks one of them: the project's now, read in the statement that reads the page.
 */
const maskedOffOf = sql`coalesce((SELECT n.masked_by::pg_catalog.jsonb -> 'profile' -> 'off' FROM core.tier3_namespaces AS n
        WHERE n.project_id = j.project_id AND n.ns = j.tier3_ns), '[]'::pg_catalog.jsonb)`;
const weakerThan = (off: SQL): SQL => sql`EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements_text(${maskedOffOf}) AS o(category) WHERE NOT o.category = ANY (${off}))`;
const weakerThanProject = weakerThan(sql`SELECT pg_catalog.unnest(p.masking_off) FROM core.projects AS p WHERE p.project_id = j.project_id`);

/** A table's line as its passage stored it. */
export type StoredLine = { readonly tableNo: number; readonly lineNo: number; readonly cells: readonly string[] };

/** A partial name's lookup pair as a passage keeps it: its key, the person's tag and the name's component (core.mention_lookup_ok). */
export type LookupPair = { readonly key: string; readonly anchor: string; readonly component: 'first' | 'surname' };

/** A passage of the version a reader sees, as a first stage reads it to carry over the pages its version does not bring anew. */
export type StoredPassage = {
    readonly ordinal: number;
    readonly page: number;
    readonly text: string;
    readonly isTable: boolean;
    readonly tier3Ns: string | null;
    readonly tags: readonly string[];
    readonly erasureKeys: readonly string[];
    readonly pieceKeys: readonly string[];
    readonly valueSubjects: unknown;
    readonly mentionLookup: readonly LookupPair[];
    /** The Tier 3 values of its text the masker marked a person's (core.passages.personal_tags). */
    readonly personalTags: readonly string[];
    /** The values of other writes its values copy, and their copies in its text, in one order (core.passages.copied_from, copied_as). */
    readonly copiedFrom: readonly string[];
    readonly copiedAs: readonly string[];
    readonly embedding: readonly number[] | null;
    readonly embeddingModel: string | null;
    readonly lines: readonly StoredLine[];
};

/** A passage's or a record's vector as a stage writes it, with its space's stamp: to its Space's partition, never to the row's own table. */
export type VectorWrite = { readonly vector: readonly number[]; readonly embeddingModel: string };

/** A vector's numbers, refused unless there are as many as the space is wide: a slice of the batch's one array is each passage's own. */
function vectorOfWidth(vector: readonly number[]): readonly number[] {
    if (vector.length !== EMBEDDING_DIMENSIONS) throw new TypeError(`a vector of ${EMBEDDING_DIMENSIONS} numbers, where ${vector.length} were given`);
    return vector;
}

/** A page's write a first stage committed, or the version that retired the page: what no older write of the page replaces. */
export type CommittedWrite = { readonly version: number; readonly ticket: number };

/** What a first stage reads, on one snapshot: the document, the version's receipt, the pages held for it and before it, and the version a reader sees. */
export type StageOneSource = {
    readonly document: StageDocument;
    /**
     * The version's page set, as runs (packages/masker-wire, parsePageList), whether every page of it was admitted or the version closed, whether it was sent
     * whole, under its client's id of it, its declaration and its zone.
     */
    readonly receipt: {
        readonly pages: string; readonly complete: boolean; readonly whole: boolean; readonly speaker: string; readonly source: string; readonly host: string | null;
        readonly zone: number | null;
    } | null;
    /** Every page held for this version or a version before it, the newest write of a page last. */
    readonly held: readonly HeldPage[];
    /** The passages of the version a reader sees, with their lines and vectors, in their order. */
    readonly current: readonly StoredPassage[];
    /** Each page's write a first stage committed last, empty or not, by its number (core.received_pages.write_version, write_ticket). */
    readonly committed: ReadonlyMap<number, CommittedWrite>;
};

/**
 * A passage's vector and its stamp, as one object, from its Space's partition, which the Space's key names: a subquery correlated to the
 * statement's passage, read through the table's builder (THE READS' FORMS, below), the key bound so that no other partition is planned.
 */
function passageVector(db: Executor, spaceKey: string) {
    return db.select({
        vector: sql`pg_catalog.json_build_object('embedding', ${passageLexicon.embedding}::pg_catalog.text, 'embeddingModel', ${passageLexicon.embeddingModel})`,
    }).from(passageLexicon).where(and(eq(passageLexicon.spaceKey, spaceKey), eq(passageLexicon.projectId, passages.projectId),
        eq(passageLexicon.documentId, passages.documentId), eq(passageLexicon.ordinal, passages.ordinal)));
}

/**
 * A table's lines as one aggregate, each [table, line, cells], of the passage of the statement that holds it: a subquery of its own,
 * correlated to that statement's passage, read through the table's builder (THE READS' FORMS, below).
 */
function passageLines(db: Executor) {
    return db.select({
        lines: sql`pg_catalog.json_agg(pg_catalog.json_build_array(${tableLines.tableNo}, ${tableLines.lineNo}, ${tableLines.cells}) ORDER BY ${tableLines.tableNo}, ${tableLines.lineNo})`,
    }).from(tableLines).where(and(eq(tableLines.projectId, passages.projectId), eq(tableLines.documentId, passages.documentId), eq(tableLines.ordinal, passages.ordinal)));
}

// THE READS' FORMS. A stage reads its source in one statement, the document's row and a subquery for each list beside it. A subquery of
// a store of the ingest by document is a statement of the store's table's builder, set in the statement as a value, so that the index
// counts it among the stores' readers (tools/indexer/usage.ts), where SQL text naming a store is refused (coreMemoriesInSqlText.test.ts);
// a subquery of any other table names it by its text under an alias, since a table's symbol inside a template is an access the index
// cannot resolve (tools/indexer/tables.ts).

/**
 * A first stage's source, in one statement: the document's row and the project's mark, the version's receipt, the pages held for
 * the version and for the versions before it, the passages of the version a reader sees, and each page's write committed last, each
 * list an aggregate. Null when no document has the row: erased, or its project gone.
 */
export async function readStageOneSource(db: Executor, job: Pick<StageJob, 'projectId' | 'clusterId' | 'documentId' | 'version'>): Promise<StageOneSource | null> {
    const receipt = sql`(SELECT pg_catalog.json_build_object('pages', r.pages, 'complete', r.complete, 'whole', r.version_id IS NOT NULL, 'speaker', r.speaker,
            'source', r.source, 'host', r.host, 'zone', r.zone)
        FROM core.document_receipts AS r
        WHERE r.project_id = ${job.projectId} AND r.document_id = ${job.documentId} AND r.version = ${job.version}::pg_catalog.int4)`;
    const committed = sql`(SELECT pg_catalog.json_agg(pg_catalog.json_build_array(rp.page_number, rp.write_version, rp.write_ticket)) FROM core.received_pages AS rp
        WHERE rp.project_id = ${job.projectId} AND rp.document_id = ${job.documentId} AND rp.write_version IS NOT NULL)`;
    const held = sql`(SELECT pg_catalog.json_agg(pg_catalog.json_build_object('jobId', j.job_id, 'memoryId', j.memory_id,
            'version', j.document_version, 'page', j.page_number, 'request', j.request, 'typeMap', j.type_map,
            'tier3Ns', j.tier3_ns, 'sealed', j.sealed, 'erasureMark', j.erasure_mark, 'vetoed', ${vetoedSince}, 'receiptTicket', j.receipt_ticket,
            'maskedOff', ${maskedOffOf}, 'weaker', ${weakerThanProject},
            'versionOrder', j.version_order, 'over', (SELECT NOT v.complete FROM core.document_receipts AS v WHERE v.project_id = j.project_id
                AND v.document_id = j.document_id AND v.version = j.document_version), 'writer', pg_catalog.json_build_object('kind', j.actor_kind, 'actorId', j.actor_id, 'keyId', j.key_id),
            'writing', pg_catalog.json_build_object('speaker', j.speaker, 'source', j.source, 'host', j.host),
            'replaces', CASE WHEN j.replaces_document IS NOT NULL THEN pg_catalog.json_build_object('document', j.replaces_document, 'version', j.replaces_version,
                'because', j.replaces_because) END, 'administered', j.administered)
            ORDER BY j.page_number, j.document_version, j.receipt_ticket, j.job_id)
        FROM core.ingest_jobs AS j
        WHERE j.project_id = ${job.projectId} AND j.document_id = ${job.documentId} AND j.kind = 'page'
          AND j.state = 'held' AND j.document_version <= ${job.version}::pg_catalog.int4)`;
    const lines = passageLines(db);
    const vector = passageVector(db, spaceKeyOf(job.projectId, job.clusterId));
    const current = db.select({
        current: sql`pg_catalog.json_agg(pg_catalog.json_build_object('ordinal', ${passages.ordinal}, 'page', ${passages.page}, 'text', ${passages.text},
            'isTable', ${passages.isTable}, 'tier3Ns', ${passages.tier3Ns}, 'tags', ${passages.tags}, 'erasureKeys', ${passages.erasureKeys}, 'pieceKeys', ${passages.pieceKeys},
            'valueSubjects', ${passages.valueSubjects}, 'mentionLookup', ${passages.mentionLookup}, 'personalTags', ${passages.personalTags},
            'copiedFrom', ${passages.copiedFrom}, 'copiedAs', ${passages.copiedAs}, 'vector', (${vector}), 'lines', ${lines})
            ORDER BY ${passages.ordinal})`,
    }).from(passages).where(and(eq(passages.projectId, job.projectId), eq(passages.documentId, job.documentId)));
    const [row] = await db.select({
        ...documentColumns(job.projectId),
        receipt: sql<StageOneSource['receipt']>`${receipt}`.as('receipt'),
        held: sql<HeldPage[] | null>`${held}`.as('held'),
        current: sql<Array<Omit<StoredPassage, 'embedding' | 'embeddingModel' | 'lines'> & {
            vector: { embedding: string | null; embeddingModel: string | null } | null; lines: Array<[number, number, string[]]> | null;
        }> | null>`${current}`.as('current'),
        committed: sql<Array<[number, number, number]> | null>`${committed}`.as('committed'),
    }).from(documents).where(theDocument(job));
    if (row === undefined) return null;
    return {
        document: documentOf(row),
        receipt: row.receipt,
        held: (row.held ?? []).map((page) => ({ ...page, erasureMark: Number(page.erasureMark) })),
        current: (row.current ?? []).map(({ vector: stored, ...p }) => ({
            ...p,
            embedding: stored === null || stored.embedding === null ? null : (JSON.parse(stored.embedding) as number[]),
            embeddingModel: stored?.embeddingModel ?? null,
            lines: (p.lines ?? []).map(([tableNo, lineNo, cells]) => ({ tableNo, lineNo, cells })),
        })),
        committed: new Map((row.committed ?? []).map(([page, version, ticket]) => [page, { version, ticket }])),
    };
}

// ------------------------------------------------------------------------------------------------------------- a later stage's source

/** A wrap as a call to the masker carries it (sealedIngestFacts.ts, CarriedWrap). */
export type StageWrap = CarriedWrap;

/**
 * A write a later stage's source comes from, as the stores keep it: its family, its Space, its dictionary's pieces in their order, and the
 * writes it names in its turn, a derived write's sources.
 */
export type SourceWriteRow = { readonly ns: string; readonly memoryId: string; readonly space: string; readonly pieces: readonly string[]; readonly sources: readonly string[] };

/**
 * What a call to derived.mask carries beside its texts, read with the stage's source on its one snapshot: the Space's current epoch, the
 * roots in service, the wraps of the current epoch and of every epoch -- each source write's dictionary is under one of them, and a
 * Space's epochs are few --, the newest names the registry knows, and the dictionary of each write the version's rows name.
 */
export type DerivedMaterial = {
    readonly currentEpoch: number;
    readonly roots: readonly StageWrap[];
    readonly epochKeys: readonly StageWrap[];
    readonly sourceKeys: readonly StageWrap[];
    readonly known: ReadonlyArray<{ readonly id: string; readonly type: 'PERSON' | 'ORGANIZATION' | 'LOCATION' }>;
    /** The project's vetoes, read beside the generation (sealedIngestFacts.ts, vetoesOf): no join a derived masking makes crosses one. */
    readonly vetoes: Vetoes;
    /** The identity's published generation, read on the same snapshot, which a name saved does not move: what every derived masking names. */
    readonly registryGeneration: number;
    /** The project's masking profile, read on the same snapshot (sealedIngestFacts.ts, profileOf): what every derived masking of the stage runs under. */
    readonly profile: MaskingProfile;
    readonly writes: ReadonlyMap<string, SourceWriteRow>;
};

/** A passage of the version as a later stage reads it: its row, its table's lines, each located in its text, and its page's unit's entries. */
export type VersionPassage = {
    readonly ordinal: number; readonly page: number; readonly text: string; readonly isTable: boolean; readonly tier3Ns: string;
    readonly tags: readonly string[]; readonly erasureKeys: readonly string[]; readonly pieceKeys: readonly string[]; readonly personalTags: readonly string[];
    readonly entries: readonly string[]; readonly unit?: { readonly entries: readonly string[]; readonly uncounted: readonly string[] };
    readonly lines: ReadonlyArray<{ readonly tableNo: number; readonly lineNo: number; readonly cells: readonly string[]; readonly start: number; readonly end: number }>;
};

/**
 * The version's brief, as its stage 2 wrote it on the document's row, the namespace of its derived write, its values marked a person's
 * (core.documents.personal_tags), which a record that copies one never makes nobody's, and who it gave each value to (value_subjects).
 */
export type StoredBrief = { readonly brief: unknown; readonly briefNs: string; readonly personalTags: readonly string[]; readonly valueSubjects: unknown };

/** What a later stage reads, on one snapshot: the document and the mark, the version's passages, its brief, the project's catalog and its switch of the records' extraction at stage 3, and the masker's material. */
export type StageLaterSource = {
    readonly document: StageDocument;
    /** At stage 2, whether a newer version was received that may still be committed, and the brief waits for it (newerToCome). */
    readonly newerToCome: boolean;
    /** The project's switch of the records' extraction (core.projects.record_extraction): on where the project is gone, which no stage writes for. */
    readonly recordExtraction: boolean;
    readonly passages: readonly VersionPassage[];
    readonly brief: StoredBrief | null;
    /** The brief's unit's entries, counted and not: the MAC of its leaves as a source (packages/masker-wire, SourceMacs). */
    readonly briefEntries: readonly string[];
    readonly catalog: readonly CatalogType[];
    /** A typed write's version at stage 3, its records in flight's, read by its id and number; none for a text's version, or at another stage. */
    readonly typedContract: TypeContract | null;
    readonly material: DerivedMaterial;
};

/** A table passage's lines located in its text: its lines are the text's, one a line of it, in their order (cut.ts). */
function located(text: string, lines: ReadonlyArray<readonly [number, number, string[]]>): VersionPassage['lines'] {
    const out: Array<VersionPassage['lines'][number]> = [];
    let start = 0;
    const rows = text.split('\n');
    lines.forEach(([tableNo, lineNo, cells], i) => {
        const end = start + codePoints(rows[i] ?? '');
        out.push({ tableNo, lineNo, cells, start, end });
        start = end + 1;
    });
    return out;
}

/**
 * Whether a version newer than the job's was received that may still be committed, so that a brief written now would be for a version gone: a stage of it is queued
 * or runs -- its first, for the document is still at the job's version --, or a page of it came within `wait.quietMs` and is held for the ones to come. False where
 * none was received, as the document's own row says (`received`, its column of the statement), with no look at the queue; once the document has been without a brief
 * for `wait.longestMs`, by the job's own row; and for a newer version whose pages stopped half way, or whose first stage was refused or failed for good, since the
 * version a reader goes on reading has its brief all the same. Every instant is the server's.
 */
function newerToCome(job: Pick<StageJob, 'projectId' | 'documentId' | 'version'>, wait: BriefWait, received: AnyColumn): SQL {
    const newer = (j: SQL): SQL => sql`${j}.project_id = ${job.projectId} AND ${j}.document_id = ${job.documentId} AND ${j}.document_version > ${job.version}::pg_catalog.int4`;
    return sql`(${received} > ${job.version}::pg_catalog.int4
        AND NOT EXISTS (SELECT 1 FROM core.ingest_jobs AS b WHERE b.job_id = ${stageJobOf(job.documentId, job.version, 2).jobId}
            AND b.waiting_since <= pg_catalog.statement_timestamp() - ${millisecondsOf(wait.longestMs)})
        AND EXISTS (SELECT 1 FROM core.ingest_jobs AS n WHERE ${newer(sql`n`)} AND (n.kind = 'stage' AND n.state IN ('queued', 'running')
            OR n.state = 'held' AND n.enqueued_at > pg_catalog.statement_timestamp() - ${millisecondsOf(wait.quietMs)})))`;
}

/**
 * A later stage's source, in one statement: the document's row and the project's mark; the version's passages with their lines; its
 * brief; at stage 3 the catalog's newest version of each type; and the masker's material (DerivedMaterial) for the writes the version's
 * passages and its brief name; at stage 2, where a brief waits for the pages of its document (`briefWait`), whether it does now (newerToCome).
 * Null when no document has the row, or its version is withheld (core.documents.withheld_at): no model reads it.
 */
export async function readStageLaterSource(db: Executor, job: Pick<StageJob, 'projectId' | 'clusterId' | 'documentId' | 'version' | 'stage'>,
    briefWait?: BriefWait): Promise<StageLaterSource | null> {
    const lines = passageLines(db);
    const ofVersion = and(eq(passages.projectId, job.projectId), eq(passages.documentId, job.documentId), eq(passages.version, job.version));
    const versionPassages = db.select({
        passages: sql`pg_catalog.json_agg(pg_catalog.json_build_object('ordinal', ${passages.ordinal}, 'page', ${passages.page}, 'text', ${passages.text},
            'isTable', ${passages.isTable}, 'tier3Ns', ${passages.tier3Ns}, 'tags', ${passages.tags}, 'erasureKeys', ${passages.erasureKeys}, 'pieceKeys', ${passages.pieceKeys},
            'personalTags', ${passages.personalTags}, 'lines', ${lines})
            ORDER BY ${passages.ordinal})`,
    }).from(passages).where(ofVersion);
    // The brief, of the document's own row in a subquery of its own: the statement's document is the row the subquery's columns name,
    // its table nearer to them than the statement's.
    const brief = db.select({
        brief: sql`pg_catalog.json_build_object('brief', ${documents.brief}, 'briefNs', ${documents.briefNs}, 'personalTags', ${documents.personalTags},
            'valueSubjects', ${documents.valueSubjects})`,
    }).from(documents).where(and(theDocument(job), isNotNull(documents.brief)));
    // The document's units, each page's and the brief's (0), their entries counted and not, each list once: a text's MAC as a source both, in memory.
    const units = db.select({
        units: sql`pg_catalog.json_agg(pg_catalog.json_build_array(${vocabularyUnits.page}, ${vocabularyUnits.entries}, ${vocabularyUnits.uncounted}))`,
    }).from(vocabularyUnits).where(and(eq(vocabularyUnits.projectId, job.projectId), eq(vocabularyUnits.documentId, job.documentId)));
    // At stage 3, the catalog, which the statement reads for a version of prose alone (below): a typed write's records are of their own version.
    const catalog = job.stage === 3 ? sql`(SELECT pg_catalog.json_agg(${contractObject('t', [['createdByKind', 'created_by_kind'],
            ['createdBy', 'created_by'], ['createdByClass', 'created_by_class'], ['state', 'state']], 'json')} ORDER BY t.type_name)
        FROM (SELECT DISTINCT ON (r.type_name) r.* FROM core.record_types AS r WHERE r.project_id = ${job.projectId} ORDER BY r.type_name, r.version DESC) AS t)` : sql`NULL`;
    // A typed write's version, at stage 3: the one its records in flight name, by its id and number, whatever its state since it was admitted.
    const typed = (inFlight: AnyColumn): SQL => (job.stage === 3 ? sql`CASE WHEN ${inFlight} IS NOT NULL THEN (SELECT ${contractObject('t', [], 'json')}
        FROM core.record_types AS t WHERE t.project_id = ${job.projectId} AND t.type_id = ${inFlight} -> 'type' ->> 'id'
            AND t.version = (${inFlight} -> 'type' ->> 'version')::pg_catalog.int4) END` : sql`NULL`);
    // The writes the version's rows name: its passages' pages' and its brief's, each with the writes it names in its turn (its sources).
    const namedByPassages = db.select({ ns: passages.tier3Ns }).from(passages).where(and(ofVersion, isNotNull(passages.tier3Ns)));
    const namedByBrief = db.select({ ns: documents.briefNs }).from(documents).where(and(theDocument(job), isNotNull(documents.briefNs)));
    const writes = sql`(SELECT pg_catalog.json_agg(pg_catalog.json_build_object('ns', w.ns, 'memoryId', w.memory_id, 'space', w.cluster_id, 'pieces', w.pieces,
            'sources', (SELECT t.sources FROM core.tier3_namespaces AS t WHERE t.project_id = ${job.projectId} AND t.ns = w.ns)))
        FROM (SELECT f.ns, f.memory_id, f.cluster_id, pg_catalog.array_agg(pg_catalog.encode(f.ciphertext, 'base64') ORDER BY f.piece) AS pieces
              FROM core.family_tier3_dictionaries AS f WHERE f.project_id = ${job.projectId} AND (f.ns IN ${namedByPassages} OR f.ns IN ${namedByBrief})
              GROUP BY f.ns, f.memory_id, f.cluster_id) AS w)`;
    const spaceEpoch = sql`(SELECT c.current_epoch FROM core.clusters AS c WHERE c.project_id = ${job.projectId} AND c.cluster_id = ${job.clusterId})`;
    const carriedSql = carriedParts(job.projectId, job.clusterId, spaceEpoch, sql`SELECT 1 WHERE false`);
    const sourceKeys = sql`(SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(w.purpose, w.cluster_id, w.counter, w.key_id, pg_catalog.encode(w.ciphertext, 'hex')) ORDER BY w.counter, w.key_id), '[]'::pg_catalog.jsonb)
        FROM core.enclave_wraps AS w WHERE w.project_id = ${job.projectId} AND w.scope = ${job.clusterId} AND w.purpose = 2)`;
    const [row] = await db.select({
        ...documentColumns(job.projectId),
        passages: sql<Array<Omit<VersionPassage, 'lines' | 'entries'> & { lines: Array<[number, number, string[]]> | null }> | null>`${versionPassages}`.as('passages'),
        brief: sql<StoredBrief | null>`${brief}`.as('brief'),
        units: sql<Array<[number, string[], string[]]> | null>`${units}`.as('units'),
        catalog: sql<CatalogType[] | null>`CASE WHEN ${documents.typedRecords} IS NULL THEN ${catalog} END`.as('catalog'),
        typedContract: sql<TypeContract | null>`${typed(documents.typedRecords)}`.as('typed_contract'),
        writes: sql<Array<{ ns: string; memoryId: string; space: string; pieces: string[]; sources: string[] | null }> | null>`${writes}`.as('writes'),
        currentEpoch: sql<number | null>`${spaceEpoch}`.as('current_epoch'),
        roots: carriedSql.roots.as('roots'),
        epochKeys: carriedSql.epochKeys.as('epoch_keys'),
        known: carriedSql.known.as('known'),
        vetoes: carriedSql.vetoes.as('vetoes'),
        registryGeneration: carriedSql.registryGeneration.as('registry_generation'),
        sourceKeys: sql<readonly WrapRow[]>`${sourceKeys}`.as('source_keys'),
        // The project's row read once, by its key: its records' switch and its masking profile.
        project: sql<[boolean, unknown] | null>`(SELECT pg_catalog.jsonb_build_array(p.record_extraction, ${profileOfRow(sql`p.masking_version`, sql`p.masking_off`)})
            FROM core.projects AS p WHERE p.project_id = ${job.projectId})`.as('project'),
        newerToCome: sql<boolean>`${briefWait === undefined ? sql`false` : newerToCome(job, briefWait, documents.receivedVersion)}`.as('newer_to_come'),
    }).from(documents).where(and(theDocument(job), isNull(documents.withheldAt)));
    if (row === undefined) return null;
    const carried = carriedOf({
        roots: row.roots, epochKeys: row.epochKeys, job: null, known: row.known, vetoes: row.vetoes, registryGeneration: row.registryGeneration,
        maskingProfile: row.project?.[1] ?? null, erasureMark: row.mark,
    });
    const entriesOf = new Map((row.units ?? []).map(([page, entries, uncounted]) => [page, [...entries, ...uncounted]]));
    const unitOf = new Map((row.units ?? []).map(([page, entries, uncounted]) => [page, { entries, uncounted }]));
    return {
        document: documentOf(row),
        newerToCome: row.newerToCome,
        recordExtraction: row.project?.[0] ?? true,
        passages: (row.passages ?? []).map((p) => ({ ...p, lines: p.isTable ? located(p.text, p.lines ?? []) : [], entries: entriesOf.get(p.page) ?? [],
            unit: unitOf.get(p.page) ?? { entries: [], uncounted: [] } })),
        brief: row.brief,
        briefEntries: entriesOf.get(0) ?? [],
        catalog: row.catalog ?? [],
        typedContract: row.typedContract,
        material: {
            currentEpoch: row.currentEpoch ?? 0,
            roots: carried.roots,
            epochKeys: carried.epochKeys,
            sourceKeys: wrapsOf(row.sourceKeys),
            known: carried.known,
            vetoes: carried.vetoes,
            registryGeneration: carried.registryGeneration,
            profile: carried.maskingProfile,
            // The pieces in base64url, as the channel carries a blob (sealedIngestFacts.ts, carried).
            writes: new Map((row.writes ?? []).map((w) => [w.ns, {
                ns: w.ns, memoryId: w.memoryId, space: w.space, pieces: w.pieces.map((b64) => Buffer.from(b64, 'base64').toString('base64url')), sources: w.sources ?? [],
            }])),
        },
    };
}

// ------------------------------------------------------------------------------------------------------------- the outcome of no row moved

/**
 * What a transition that moved no row came to, read off the row and the mark now: `done`, its first try committed, the answer lost;
 * `marked`, the mark moved since the stage read it; `moved`, a first stage's row moved since its read, still older than its version,
 * read again; `left`, the guard left the row alone -- a newer version, a stage out of turn, a source replaced -- or the document gone.
 */
export type NoRowMoved = { readonly outcome: 'done' } | { readonly outcome: 'left' } | { readonly outcome: 'marked'; readonly mark: number } | { readonly outcome: 'moved' };

export async function outcomeOf(db: Executor, job: Pick<StageJob, 'projectId' | 'documentId' | 'version' | 'stage'>, named: number): Promise<NoRowMoved> {
    const now = await documentNow(db, job);
    if (now === null) return { outcome: 'left' };
    // A stage done is its version's at its stage or past it: a later stage of it may have moved on since, naming a triple of its own.
    if (now.version === job.version && now.stage >= job.stage && (now.stage > job.stage || now.erasureMark?.[2] === named)) return { outcome: 'done' };
    if (now.mark !== named) return { outcome: 'marked', mark: now.mark };
    // A first stage's version is still the newest the row has received: the row moved under its read, not past it.
    if (job.stage === 1 && now.version < job.version) return { outcome: 'moved' };
    return { outcome: 'left' };
}

/** The document's row and the mark as they are now: the read of a transition's outcome (outcomeOf). Null when no document has the row. */
async function documentNow(db: Executor, job: Pick<StageJob, 'projectId' | 'documentId'>): Promise<StageDocument | null> {
    const [row] = await db.select(documentColumns(job.projectId)).from(documents).where(theDocument(job));
    return row === undefined ? null : documentOf(row);
}

/**
 * The document's row locked FOR NO KEY UPDATE, no mark read: the lock an end of pages takes before any page (finishStagePages,
 * endPagesLeft, endHeldOf), so that it, a transition, which updates the row, and another end are in a line -- and so that a project with
 * no row of its mark, which writes nothing, keeps no other project's pages from their ends. Null when no document has the row.
 */
async function documentLocked(tx: Executor, job: Pick<StageJob, 'projectId' | 'documentId'>):
    Promise<{ readonly version: number; readonly receivedVersion: number; readonly openVersion: string | null } | null> {
    const [row] = await tx.select({ version: documents.version, receivedVersion: documents.receivedVersion, openVersion: documents.openVersion })
        .from(documents).where(theDocument(job)).for('no key update');
    return row ?? null;
}

// ------------------------------------------------------------------------------------------------------------- the transaction

/** A stage refused at its commit, by a refusal that lasts: the job ends refused. */
export class StageRefused extends Error {
    readonly reason: 'credential_revoked' | SpaceWriteRefusal;
    constructor(reason: 'credential_revoked' | SpaceWriteRefusal) {
        super(`the stage was refused at its commit: ${reason}`);
        this.name = 'StageRefused';
        this.reason = reason;
    }
}

/** A stage whose ciphertexts are of an epoch the Space has left: the stage reseals them and commits again. */
export class StageEpochStale extends Error {
    constructor() {
        super('a ciphertext of the stage is of an epoch the Space has left');
        this.name = 'StageEpochStale';
    }
}

/** A writer of pages a first stage takes refused at its commit, kept by `onRefused`: rolled back, the stage reads again without its pages. */
export class StageWritersRefused extends Error {
    constructor() {
        super('a writer of the pages the stage takes was refused at its commit');
        this.name = 'StageWritersRefused';
    }
}

/** The refusals of a version whoever wrote its pages: its project's and its Space's. */
const OF_THE_VERSION: ReadonlySet<StageRefused['reason']> = new Set(['project_not_found', 'project_not_active', 'project_frozen', 'space_not_found', 'space_rekeying']);

/**
 * A contract some of a third stage's records were extracted under, no longer the catalog's under its name: a type it creates whose name
 * another stage took since it read the catalog, or a base type it seeds, its records of it, whose name a type of another origin took. The
 * stage reads again, and generates again those records alone (stageThree.ts).
 */
export class CatalogMoved extends Error {
    constructor() {
        super('a type the stage creates or seeds was written meanwhile under another contract');
        this.name = 'CatalogMoved';
    }
}

/** The writer of the types a stage creates: its write's namespace, by which its bound counts, that write's document and the class it showed. */
export type TypeWriter = { readonly kind: string; readonly id: string; readonly document: string; readonly class: string };

/**
 * What a stage's types' insert came to: the versions inserted; the names of its created types it left, `taken` where a type of the project
 * holds the name, `bound` where its writer's bound left no room.
 */
export type TypesAdmitted = {
    readonly inserted: ReadonlyArray<{ readonly typeName: string; readonly version: number }>;
    readonly taken: readonly string[];
    readonly bound: readonly string[];
};

/**
 * A writer's lock of the catalog of a project for a transaction, a key space of its own beside the identities' and the vocabulary's
 * (identityGenerations.ts, identityLock): one writer's creations of types queue on it, another writer's never wait.
 */
const catalogLock = (projectId: string, writer: Pick<TypeWriter, 'kind' | 'id'>): SQL =>
    sql`SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(pg_catalog.json_build_array('catalog', ${projectId}::pg_catalog.text,
        pg_catalog.json_build_array(${writer.kind}::pg_catalog.text, ${writer.id}::pg_catalog.text))::pg_catalog.text, 0))`;

/**
 * A failure of the stage's database, reduced to what may be logged: the SQLSTATE and the constraint, never the driver's error, whose
 * message carries the statement's parameters -- masked text, ciphertext, vectors --, and for a CHECK violation Postgres puts the whole
 * failing row in its detail.
 */
export class StageStoreFailure extends Error {
    readonly code: string;
    readonly constraint: string | null;
    constructor(code: string, constraint: string | null) {
        super(`stage store failure: SQLSTATE ${code}${constraint ? ` on ${constraint}` : ''}`);
        this.name = 'StageStoreFailure';
        this.code = code;
        this.constraint = constraint;
    }
}

/** What a held page ends with when the version it was sent for will never complete: past its document's horizon, or its document erased. */
export const VERSION_INCOMPLETE = Object.freeze({ failure: 'version_incomplete' as const });

/**
 * What a stage's job and a page a first stage read end in, as their rows keep them: the surface's JobOutcome (packages/surface/src/schemas/jobs.ts),
 * its branches made with these (tools/surface/workerOutcomes.ts). `erased` refuses a page masked before an erasure committed since, which the
 * core, holding no clear text, cannot mask again: the page is the client's to send again, and a first stage of only such pages brings nothing.
 */
export const STAGE_ENDS = {
    written: (written: number) => ({ written }),
    dropped: (written: number, recordsDropped: number) => ({ written, recordsDropped }),
    left: { written: 0, unchanged: 'older_version' },
    done: { written: 0 },
    anotherList: { written: 0, unchanged: 'another_list' },
    erased: { reason: 'masked_before_an_erasure' },
    taken: { written: 0, unchanged: 'erased' }, // A typed write whose every record in flight an erasure took, each of one person alone: its stage 3 writes none.
    vetoed: { reason: 'masked_before_a_veto' }, // A page masked before a veto that names one of its identities: refused at its first stage (stageOne.ts).
    weaker: { reason: 'masked_under_a_weaker_profile' }, // A page whose masking left in clear a category the project's profile masks now: refused at its first stage (stageOne.ts).
    publicationChanged: { reason: 'publication_changed' }, // A version asking another publication than its document's committed one, or two: refused whole at its first stage (stageOne.ts).
} as const;

/** What a page a first stage ends refused ends with: its contract's rejection or its writer's (contract.ts, rejectionOutcome), or its version's publication. */
export type PageRefusal = ReturnType<typeof rejectionOutcome> | typeof STAGE_ENDS.publicationChanged | typeof STAGE_ENDS.vetoed | typeof STAGE_ENDS.weaker;

/** A brief's wait for the next page of its document, as its version's first stage enqueues it: how long, and the version its own replaced, 0 for none. */
export type BriefWaiting = BriefWait & { readonly replaced: number };

/**
 * The two instants of a brief that waits for its document's next page, as columns of its job and the CTE they read. `b` is the brief of the version replaced, where
 * that waited too: a whole version's, which waits for no page, says nothing of how they come.
 *
 * `since`, on the server's clock, is when the document was first without a brief as its pages came: this commit; or `b`'s own, carried on through each brief replaced
 * as it waited or lost once begun, until one is written, or until one begins with `longestMs` past. It goes no further back than `longestMs`: the horizon of a job's
 * waits counts from it too (ingestJobs.ts, waitOrEnd), and `b` may have waited for a spent quota for days. `due` is `quietMs` past `at`, and `at` itself in two cases.
 * Where `longestMs` has passed since: pages that never stop bring a brief as often. And where they come more slowly than the wait, which would only take from a brief
 * the time that they leave it: `slow` is how many of the last two came `quietMs` or more after the one before, by their receipts, a page's being its first stage's
 * arrival, whatever became of it. With one, where `b` is under way, and so lost, or ended less than `quietMs` before; with both, less than `longestMs`. After a longer
 * rest a page waits again: it may be the first of many.
 */
function briefWaiting(tx: Transaction, { documentId, version }: Pick<StageJob, 'documentId' | 'version'>, { quietMs, longestMs, replaced }: BriefWaiting, at: Date) {
    const [now, quiet, longest] = [sql`pg_catalog.statement_timestamp()`, millisecondsOf(quietMs), millisecondsOf(longestMs)];
    const commit = sql`${at.toISOString()}::pg_catalog.timestamptz`;
    const jobOf = (of: number, stage: StageNumber): SQL => sql`${stageJobOf(documentId, of, stage).jobId}::pg_catalog.text`;
    const cte = tx.$with('brief_waiting', { since: sql<Date>`since`, due: sql<Date>`due` }).as(sql`SELECT w.since,
            CASE WHEN w.since <= ${now} - ${longest} OR p.slow > 0 AND (b.state = 'running' OR b.finished_at > ${commit} - CASE p.slow WHEN 2 THEN ${longest} ELSE ${quiet} END)
                THEN ${commit} ELSE ${commit} + ${quiet} END AS due
        FROM (SELECT pg_catalog.count(*) AS slow FROM (VALUES (${jobOf(version, 1)}, ${jobOf(version - 1, 1)}), (${jobOf(version - 1, 1)}, ${jobOf(version - 2, 1)})) AS g (page, before)
            JOIN core.ingest_jobs AS r ON r.job_id = g.page JOIN core.ingest_jobs AS q ON q.job_id = g.before WHERE r.enqueued_at >= q.enqueued_at + ${quiet}) AS p
        LEFT JOIN core.ingest_jobs AS b ON b.job_id = ${jobOf(replaced, 2)} AND b.waiting_since IS NOT NULL
        CROSS JOIN LATERAL (SELECT CASE WHEN b.state = 'queued' OR b.state = 'running' AND b.waiting_since > ${now} - ${longest}
            THEN GREATEST(b.waiting_since, ${now} - ${longest}) ELSE ${now} END AS since) AS w`);
    return { cte, columns: { waitingSince: sql`(SELECT w.since FROM ${cte} AS w)`, availableAt: sql`(SELECT w.due FROM ${cte} AS w)` } };
}

/** The stage's transaction, as `runStage` hands it to the stage's work. */
export class StageTransaction {
    readonly #tx: Transaction;
    readonly #job: StageJob;
    readonly #now: () => Date;
    readonly #again: (kind: 'marked' | 'moved') => never;
    readonly #beforeCommit: Array<() => void> = [];
    /** The row a third stage's transition moved, carried to the statement that writes its first records, which writes its change row (insertRecords). */
    #moved: MovedRow | null = null;
    /** `again` rolls the transaction back for the stage to read again (runStage's); none outside a stage's own transaction. */
    constructor(tx: Transaction, job: StageJob, now: () => Date, again: (kind: 'marked' | 'moved') => never = () => { throw new TypeError('no stage reads again from here'); }) {
        this.#tx = tx;
        this.#job = job;
        this.#now = now;
        this.#again = again;
    }

    get scope(): SpaceScope {
        return { projectId: this.#job.projectId, clusterId: this.#job.clusterId };
    }

    /** The owner the document's change row names, the job's derived, and its publication's copy naming it, as a publication to its Space is made. */
    get #changeOwner(): ChangeOwner {
        const job = this.#job;
        return { namespace: job.owner, id: job.changeOwner, publication: spacePublicationFor(this.scope, { kind: job.owner.kind, id: job.changeOwner }, job.documentId) };
    }

    /**
     * Where a transition moved no row after the stage wrote, that write rolled back for the stage to read again, its version's end read
     * there (endedUnwritten); a mark's row gone refused here, as runStage refuses it (outcomeOf).
     */
    async unmovedAfterWriting(named: number): Promise<never> {
        await outcomeOf(this.#tx, this.#job, named);
        return this.#again('moved');
    }

    /** The mark held in the transition's statement, before the document's row: an erasure that holds it, or came before, is waited for here (sealedIngestFacts.ts, erasureLine). */
    #markHeld(mark: number): SQL {
        return sql`${mark}::pg_catalog.int8 = ${erasureMarkHeld(this.#job.projectId, 'line')}`;
    }

    #triple(stage: StageNumber, mark: number): SQL {
        return sql`ARRAY[${this.#job.version}::pg_catalog.int8, ${stage}::pg_catalog.int8, ${mark}::pg_catalog.int8]`;
    }

    /**
     * The first stage's transition, null when no row moved: the row at the job's version and stage 1, its mark and fingerprint, every masked column reset, its
     * publication the newest write's (readRule.ts, publishedInItsSpace) or as it was (null), its receipt the job's, the completing page's arrival and ticket, its writing
     * and zone, the memory it replaces, `dropped` where it found it gone, its writes' mandate and key. Guarded: a newer version, received, from the row read (`read`).
     */
    async transitionToFirst(mark: number, fingerprint: string, published: boolean | null, read: { readonly version: number; readonly stage: number },
        writing: VersionWriting, replaces: Replacement | null, administered: boolean, writerKey: string | null, typed: TypedInFlight | null = null,
        maskedOff: readonly string[] = [],
    ): Promise<{ readonly briefNs: string | null; readonly dropped: string | null } | null> {
        const job = this.#job;
        const publication = published === null ? {} : { spacePublication: published ? publicationAsked(this.scope, job.owner, job.documentId) : null };
        // The completing page's arrival as the server holds it, to the microsecond: the stage's own job, enqueued in the same statement as that
        // page's, read in this statement, never through a client's clock or a JavaScript Date, which keeps milliseconds alone.
        const receipt = {
            versionAt: sql`(SELECT j.enqueued_at FROM core.ingest_jobs AS j WHERE j.job_id = ${job.jobId}::pg_catalog.text)` as unknown as Date, versionTicket: job.receiptTicket,
        };
        // The brief's derived write the row named before this statement, which it clears: read by a subquery of the statement, on its own
        // snapshot, which never sees the statement's change, so that the replacement retires that write with the version's others. The
        // row moves only from the version and the stage it was read at, so nothing wrote a brief between that snapshot and the row the
        // statement moves: a stage 2 that commits while the statement waits on the row has moved the row's stage, and leaves it alone.
        const before = this.#tx.select({ briefNs: documents.briefNs }).from(documents).where(theDocument(job));
        // The memory it replaces bound where it is there, read once by its key in this statement, the CTE its three columns read: one deleted since
        // the write, its deletion's settling past (storeErasure.ts, bindingsSettled), is bound by none.
        const there = replaces === null ? null : this.#tx.$with('replaced_there').as(this.#tx.select({ there: sql<number>`1`.as('there') }).from(documents)
            .where(and(eq(documents.projectId, job.projectId), eq(documents.documentId, replaces.document))));
        const bound = (value: SQL): SQL | null => (there === null ? null : sql`CASE WHEN EXISTS (SELECT 1 FROM ${there}) THEN ${value} END`);
        const row = this.#tx.$with('moved').as(this.#tx.update(documents).set({
            version: job.version, stage: 1, ...receipt, ...writing, replacesDocument: bound(sql`${replaces?.document ?? null}::pg_catalog.text`) as unknown as string,
            replacesVersion: bound(sql`${replaces?.version ?? null}::pg_catalog.int4`) as unknown as number,
            replacesBecause: bound(sql`${replaces?.because ?? null}::pg_catalog.text`) as unknown as string,
            administered, writerKey, sourceFingerprint: fingerprint, erasureMark: this.#triple(1, mark) as unknown as number[], recordsMark: null,
            brief: null, briefNs: null, documentPeriod: null, documentPeriodLabel: null, issued: null, tags: [], erasureKeys: [], pieceKeys: [], valueSubjects: null, personalTags: [],
            coverage: null, recordsResidue: null, briefResidue: null, typedRecords: typed, maskedOff: [...maskedOff], withheldAt: null,
            ...publication,
        }).where(and(theDocument(job), sql`${documents.version} < ${job.version}::pg_catalog.int4`, sql`${documents.receivedVersion} >= ${job.version}::pg_catalog.int4`,
            eq(documents.version, read.version), eq(documents.stage, read.stage), this.#markHeld(mark)))
            .returning({ ...CHANGED_COLUMNS, briefNs: sql<string | null>`(${before})`.as('brief_ns_before'), bound: sql<boolean>`${documents.replacesDocument} IS NOT NULL`.as('replaces_bound') }));
        // The version's change row in the same statement, as its transition left the document's row: no records yet.
        const changed = changeWritten(this.#tx, row, 'version', NO_TYPES, this.#changeOwner);
        const moved = await this.#tx.with(...(there === null ? [] : [there]), row, changed).select({ briefNs: row.briefNs, bound: row.bound }).from(row);
        if (moved.length !== 1) return null;
        return { briefNs: moved[0]!.briefNs, dropped: replaces !== null && !moved[0]!.bound ? replaces.document : null };
    }

    /**
     * The pages a first stage takes, locked after its transition, each still held and bound as read, else the row moved (`moved`): another first stage's end since
     * the read, which locks the document's row first; a veto since naming one of its identities (vetoedSince), its hold of the mark met by the transition's; the
     * deletion of the memory its write replaced (bindingsTaken); a profile masking what it left in clear, off the project's row held FOR SHARE to the COMMIT (projects.ts).
     */
    async takePages(pages: ReadonlyArray<Pick<HeldPage, 'jobId' | 'replaces'>>, retired: readonly number[]): Promise<void> {
        if (pages.length === 0) return;
        const job = this.#job;
        const jobIds = pages.map((page) => page.jobId);
        // In the same statement, what the version commits of each page on its row: a page it takes, empty or not, by its write's version and
        // ticket; a page it retires outside its list, by its own version and the newest ticket it takes (core.received_pages, write_version).
        const rows = await this.#tx.execute<{ job_id: string; state: string; vetoed: boolean; weaker: boolean; replaces_document: string | null; replaces_version: number | null }>(sql`WITH profile AS MATERIALIZED (
    SELECT p.masking_off FROM core.projects AS p WHERE p.project_id = ${job.projectId} FOR SHARE
),
taken AS (
    SELECT j.job_id, j.state, j.page_number, j.document_version, j.receipt_ticket, ${vetoedSince} AS vetoed,
        ${weakerThan(sql`SELECT pg_catalog.unnest(h.masking_off) FROM profile AS h`)} AS weaker, j.replaces_document, j.replaces_version
    FROM core.ingest_jobs AS j
    WHERE j.job_id = ANY(${sql.param([...jobIds])}::pg_catalog.text[]) ORDER BY j.job_id FOR UPDATE
),
recorded AS (
    INSERT INTO core.received_pages AS rp (project_id, document_id, page_number, version, write_version, write_ticket)
    SELECT ${job.projectId}, ${job.documentId}, t.page_number, 0, t.document_version, t.receipt_ticket FROM taken t
    UNION ALL SELECT ${job.projectId}, ${job.documentId}, r.page, 0, ${job.version}::pg_catalog.int4, m.ticket
    FROM pg_catalog.unnest(${sql.param([...retired])}::pg_catalog.int4[]) AS r(page), (SELECT pg_catalog.max(t.receipt_ticket) AS ticket FROM taken t) AS m
    WHERE m.ticket IS NOT NULL
    ON CONFLICT (project_id, document_id, page_number) DO UPDATE SET write_version = EXCLUDED.write_version, write_ticket = EXCLUDED.write_ticket
)
SELECT t.job_id, t.state, t.vetoed, t.weaker, t.replaces_document, t.replaces_version FROM taken t`);
        const read = new Map(pages.map((page) => [page.jobId, page.replaces]));
        const unbound = (row: typeof rows[number]) => row.replaces_document !== (read.get(row.job_id)?.document ?? null) || row.replaces_version !== (read.get(row.job_id)?.version ?? null);
        if (rows.length !== new Set(jobIds).size || rows.some((row) => row.state !== 'held' || row.vetoed || row.weaker || unbound(row))) this.#again('moved');
    }

    /**
     * A later stage's transition: the row moved from the stage before, in the job's version, on the fingerprint read and naming the mark, with
     * what the stage writes on the row (its brief's residue at 2; its coverage, its records' residue and mark at 3); then a veto past
     * `generation`, the one its masking read, read in a statement of its own once the veto's hold of the mark is waited out (`moved`).
     */
    async transitionToLater(stage: 2 | 3, mark: number, fingerprint: string, columns: Partial<typeof documents.$inferInsert>, generation: number,
        records: 'none' | 'written'): Promise<boolean> {
        const job = this.#job;
        const row = this.#tx.$with('moved').as(this.#tx.update(documents).set({
            ...columns, stage, erasureMark: this.#triple(stage, mark) as unknown as number[], recordsMark: stage === 3 ? sql`${mark}::pg_catalog.int8` as unknown as number : null,
        }).where(and(theDocument(job), eq(documents.version, job.version), eq(documents.stage, stage - 1), eq(documents.sourceFingerprint, fingerprint),
            isNull(documents.withheldAt), this.#markHeld(mark))).returning(CHANGED_COLUMNS));
        // The stage's change row in the same statement, the version holding no record yet; a third stage that writes records writes it with its first
        // ones, from the row moved here, carried (insertRecords).
        const moved = records === 'written' ? await this.#tx.with(row).select({
            projectId: row.projectId, clusterId: row.clusterId, documentId: row.documentId, ownerKind: row.ownerKind, ownerId: row.ownerId,
            published: sql<boolean>`${row.spacePublication} IS NOT NULL`, version: row.version, stage: row.stage, source: row.source, speaker: row.speaker, host: row.host,
            versionAt: sql<string>`${instantOf(row.versionAt)}`, replacesDocument: row.replacesDocument,
        }).from(row) : await this.#tx.with(row, changeWritten(this.#tx, row, 'stage', NO_TYPES, this.#changeOwner)).select({ documentId: row.documentId }).from(row);
        if (moved.length !== 1) return false;
        this.#moved = moved[0] as MovedRow;
        const [vetoed] = await this.#tx.execute<{ since: boolean }>(sql`SELECT EXISTS (SELECT 1 FROM core.identity_vetoes AS v
    WHERE v.project_id = ${job.projectId} AND v.input_version > ${generation}::pg_catalog.int8) AS since`);
        if (vetoed?.since === true) this.#again('moved');
        return true;
    }

    /**
     * The write gate at the commit, on facts read under its locks: a subject's on its own facts; a key's only
     * while the key holds, its end compared again at the transaction's last instant. `epochs` the epochs of the ciphertexts the stage
     * saves, each against the Space's current one: none, and the Space's own is supplied.
     */
    async gate(epochs: readonly number[]): Promise<void> {
        const job = this.#job;
        const decide = (facts: SpaceWriteFacts, key: { readonly caller: Extract<Parameters<typeof decideSpaceWrite>[1], { readonly projectId: string }>['caller'] } | null) => {
            const supplied = epochs.length === 0 ? [facts.cluster?.currentEpoch ?? 0] : [...new Set(epochs)];
            for (const suppliedEpoch of supplied) {
                const decision = decideSpaceWrite(facts, key === null ? { suppliedEpoch }
                    : { suppliedEpoch, caller: key.caller, projectId: job.projectId, spaceId: job.clusterId });
                if (!decision.allowed) {
                    if (decision.reason === 'stale_epoch') throw new StageEpochStale();
                    throw new StageRefused(decision.reason);
                }
            }
        };
        if (job.actorKind === 'subject') {
            decide(await readSpaceWriteFacts(this.#tx, this.scope, job.actorId, true), null);
            return;
        }
        const { facts, keys } = await readSpaceWriteFactsOfKeys(this.#tx, this.scope, [job.keyId!], () => this.#now().getTime());
        const key = keys.get(job.keyId!)!;
        if (!key.holds) throw new StageRefused('credential_revoked');
        decide(facts, { caller: key.caller });
        const { endsAtMicros } = key;
        this.#beforeCommit.push(() => {
            if (!keyOpenAt(endsAtMicros, this.#now().getTime())) throw new StageRefused('credential_revoked');
        });
    }

    /**
     * The write gate of a first stage's pages, each writer on its own credential and all in one statement: the version refused as `gate`
     * refuses it where its project or its Space is, or every writer alike; a writer of pages it takes refused, `onRefused` and
     * StageWritersRefused; a key's end compared again before the COMMIT. The refused writers of pages it does not take, by writerKey.
     */
    async gateWriters(writers: ReadonlyArray<{ readonly writer: PageWriter; readonly takes: boolean }>, epochs: readonly number[],
        onRefused: (writer: PageWriter, reason: StageRefused['reason']) => void): Promise<ReadonlyMap<string, StageRefused['reason']>> {
        const job = this.#job;
        const each = [...new Map(writers.map((one) => [writerKey(one.writer), one])).values()];
        if (each.length === 0) {
            await this.gate(epochs);
            return new Map();
        }
        const subjects = [...new Set(each.filter(({ writer }) => writer.kind === 'subject').map(({ writer }) => writer.actorId))];
        const keyIds = each.flatMap(({ writer }) => (writer.kind === 'api_key' ? [writer.keyId!] : []));
        if (subjects.length + (keyIds.length > 0 ? 1 : 0) !== 1) throw new TypeError('a version is written by one subject, or by keys of one namespace');
        const read = subjects.length === 1 ? { facts: await readSpaceWriteFacts(this.#tx, this.scope, subjects[0]!, true), keys: new Map<string, KeyAtCommit>() }
            : await readSpaceWriteFactsOfKeys(this.#tx, this.scope, keyIds, () => this.#now().getTime());
        const current = read.facts.cluster?.currentEpoch ?? 0;
        const decided = (writer: PageWriter, supplied: readonly number[]): StageRefused['reason'] | 'stale_epoch' | null => {
            const key = writer.kind === 'api_key' ? read.keys.get(writer.keyId!) : undefined;
            if (key !== undefined && !key.holds) return 'credential_revoked';
            for (const suppliedEpoch of supplied) {
                const decision = decideSpaceWrite(read.facts, key?.holds === true ? { suppliedEpoch, caller: key.caller, projectId: job.projectId, spaceId: job.clusterId } : { suppliedEpoch });
                if (!decision.allowed) return decision.reason;
            }
            return null;
        };
        const refused = new Map<string, { readonly writer: PageWriter; readonly takes: boolean; readonly reason: StageRefused['reason'] }>();
        let stale = false;
        for (const { writer, takes } of each) {
            // The epochs compared are the ciphertexts' of the pages it takes; a writer of none is held to its facts alone.
            const reason = decided(writer, takes && epochs.length > 0 ? [...new Set(epochs)] : [current]);
            if (reason === 'stale_epoch') stale = true;
            else if (reason !== null) refused.set(writerKey(writer), { writer, takes, reason });
        }
        const reasons = new Set([...refused.values()].map(({ reason }) => reason));
        const ofTheVersion = [...reasons].find((reason) => OF_THE_VERSION.has(reason));
        if (ofTheVersion !== undefined) throw new StageRefused(ofTheVersion);
        if (refused.size === each.length && reasons.size === 1) throw new StageRefused([...reasons][0]!);
        const takers = [...refused.values()].filter(({ takes }) => takes);
        for (const { writer, reason } of takers) onRefused(writer, reason);
        if (takers.length > 0) throw new StageWritersRefused();
        if (stale) throw new StageEpochStale();
        for (const { writer } of each) {
            const key = writer.kind === 'api_key' ? read.keys.get(writer.keyId!) : undefined;
            if (key === undefined || !key.holds || refused.has(writerKey(writer))) continue;
            const { endsAtMicros } = key;
            this.#beforeCommit.push(() => {
                if (keyOpenAt(endsAtMicros, this.#now().getTime())) return;
                onRefused(writer, 'credential_revoked');
                if (refused.size === each.length - 1 && [...refused.values()].every(({ reason }) => reason === 'credential_revoked')) throw new StageRefused('credential_revoked');
                throw new StageWritersRefused();
            });
        }
        return new Map([...refused].filter(([, { takes }]) => !takes).map(([writerOf, { reason }]) => [writerOf, reason]));
    }

    /**
     * The version before replaced whole, after the first stage's transition: its forms and its passages deleted, their keys taking their lines and the records resting
     * on them, and the namespaces they named returned with `briefNs` for retireNamespaces once the version's own rows are in, and whether a passage it took held a key.
     * Every derived write a later stage saves is named by a row this takes, so that none is left that no row names.
     */
    async replaceVersion(briefNs: string | null): Promise<{ readonly namespaces: string[]; readonly keyed: boolean }> {
        const job = this.#job;
        const recordWrites = await this.#tx.selectDistinct({ ns: memories.tier3Ns }).from(memories)
            .where(and(eq(memories.projectId, job.projectId), eq(memories.documentId, job.documentId)));
        await this.#tx.delete(writtenAsOne).where(and(eq(writtenAsOne.projectId, job.projectId), eq(writtenAsOne.documentId, job.documentId)));
        const passageWrites = await this.#tx.delete(passages).where(and(eq(passages.projectId, job.projectId), eq(passages.documentId, job.documentId)))
            .returning({ ns: passages.tier3Ns, keyed: sql<boolean>`${keyed(passages.erasureKeys, passages.pieceKeys)}` });
        return {
            namespaces: [...new Set([...recordWrites, ...passageWrites, { ns: briefNs }].map((row) => row.ns).filter((ns): ns is string => ns !== null))],
            keyed: passageWrites.some((row) => row.keyed),
        };
    }

    /**
     * The version's passages, each with its vector and the vector's space, in batches the parameters' bound holds; each named by its Space's
     * key, the job's, which the key of its words names it by and passages_version_fk holds to its document's at the commit.
     */
    async insertPassages(rows: ReadonlyArray<Omit<typeof passages.$inferInsert, 'spaceKey'> & VectorWrite>): Promise<void> {
        const job = this.#job;
        const spaceKey = spaceKeyOf(job.projectId, job.clusterId);
        for (const batch of batches(rows, PASSAGE_BATCH)) {
            // In the same statement, each passage's words as BM25 reads them (lexical.ts) and its vector in its Space's partition, with the
            // read facts of the document's row as the transition left it -- its Space, its writer, its publication --, so that no row names others.
            // The vectors one array, each passage's its slice, which the column's assignment cast takes: the statement names no type of pgvector's.
            const words = sql`unnest(${sql.param(batch.map((p) => p.ordinal))}::pg_catalog.int4[],
                ${sql.param(batch.map((p) => lexicalText(p.text)))}::pg_catalog.text[],
                ${sql.param(batch.map((p) => p.embeddingModel))}::pg_catalog.text[]) WITH ORDINALITY AS w (ordinal, lexicon, embedding_model, n)`;
            const width = sql.raw(String(EMBEDDING_DIMENSIONS));
            const vectors = sql`${sql.param(batch.flatMap((p) => vectorOfWidth(p.vector)))}::pg_catalog.float4[]`;
            const lexicon = this.#tx.$with('lexicon').as(this.#tx.insert(passageLexicon).select(this.#tx.select({
                spaceKey: sql<string>`pg_catalog.md5(${documents.projectId} || '/' || ${documents.clusterId})`.as('space_key'),
                projectId: documents.projectId, clusterId: documents.clusterId, documentId: documents.documentId,
                ordinal: sql<number>`w.ordinal`.as('ordinal'), ownerKind: documents.ownerKind, ownerId: documents.ownerId,
                spacePublication: jsonbAsStored(documents.spacePublication).as('space_publication'), lexicon: sql<string>`w.lexicon`.as('lexicon'),
                embeddingModel: sql<string>`w.embedding_model`.as('embedding_model'),
                embedding: sql<number[]>`(${vectors})[(w.n - 1) * ${width} + 1 : w.n * ${width}]`.as('embedding'), source: documents.source,
                withheldAt: documents.withheldAt,
            }).from(documents).innerJoin(words, sql`true`).where(theDocument(job))).returning({ ordinal: passageLexicon.ordinal }));
            await this.#tx.with(lexicon).insert(passages).values(batch.map(({ vector: _vector, embeddingModel: _model, ...passage }) => ({ ...passage, spaceKey })));
        }
    }

    /** The census of the version's tables' lines. */
    async insertTableLines(rows: readonly (typeof tableLines.$inferInsert)[]): Promise<void> {
        for (const batch of batches(rows, LINE_BATCH)) await this.#tx.insert(tableLines).values([...batch]);
    }

    /** The forms the version writes as one. */
    async insertForms(rows: readonly (typeof writtenAsOne.$inferInsert)[]): Promise<void> {
        for (const batch of batches(rows, LINE_BATCH)) await this.#tx.insert(writtenAsOne).values([...batch]);
    }

    /**
     * The version's units replaced in one statement (core.vocabulary_units): its brief's, which its transition cleared, and every page's it
     * does not carry -- one it takes anew, one it retires -- go; each page it takes holds its write's entries, counted and not, and its
     * passages' tags' ids.
     */
    async pagesVocabulary(carried: readonly number[], pages: ReadonlyArray<{ readonly page: number; readonly entries: readonly string[]; readonly uncounted: readonly string[];
        readonly tags: readonly string[] }>): Promise<void> {
        const job = this.#job;
        const gone = this.#tx.$with('gone').as(this.#tx.delete(vocabularyUnits).where(and(eq(vocabularyUnits.projectId, job.projectId), eq(vocabularyUnits.documentId, job.documentId),
            sql`${vocabularyUnits.page} <> ALL(${sql.param([...carried])}::pg_catalog.int4[])`)).returning({ page: vocabularyUnits.page }));
        // The rows read once every unit gone is: the CTE's DELETE done before the first row inserted, which takes a page's key again.
        await this.#tx.with(gone).insert(vocabularyUnits).select(this.#units(pages.map((p) => ({ ...NO_OWNER, document_id: job.documentId, page: p.page, entries: p.entries, uncounted: p.uncounted, ids: idsOf(p.tags) })),
            sql`(SELECT pg_catalog.count(*) FROM ${gone}) >= 0`));
    }

    /** Each kept record's vocabulary and each created type's, in one statement after the records and the catalog's versions it inserted. */
    async recordsVocabulary(records: ReadonlyArray<{ readonly memoryId: string; readonly entries: readonly string[]; readonly uncounted: readonly string[]; readonly tags: readonly string[] }>,
        types: ReadonlyArray<{ readonly typeName: string; readonly version: number; readonly entries: readonly string[]; readonly uncounted: readonly string[] }>): Promise<void> {
        await this.#tx.insert(vocabularyUnits).select(this.#units([
            ...records.map((r) => ({ ...NO_OWNER, cluster_id: this.#job.clusterId, memory_id: r.memoryId, entries: r.entries, uncounted: r.uncounted, ids: idsOf(r.tags) })),
            ...types.map((t) => ({ ...NO_OWNER, type_name: t.typeName, type_version: t.version, entries: t.entries, uncounted: t.uncounted, ids: [] })),
        ]));
    }

    /**
     * Units of the job's project as one parameter, the rows of an INSERT's SELECT, a unit of no entry and no id left out and one whose
     * entries no count counts kept, its texts' MAC as a source: counted at the commit (core.vocabulary_counted). Each takes its audience
     * off its owner's row -- a page's and a brief's document, a record's own --, published by the read rule's clause; a type's has none.
     */
    #units(rows: ReadonlyArray<UnitRow>, after?: SQL) {
        const shown = rows.filter((row) => row.entries.length + row.uncounted.length + row.ids.length > 0);
        const u = sql`pg_catalog.jsonb_to_recordset(${JSON.stringify(shown)}::pg_catalog.jsonb) AS u(document_id pg_catalog.text, page pg_catalog.int4,
            cluster_id pg_catalog.text, memory_id pg_catalog.text, type_name pg_catalog.text, type_version pg_catalog.int4, entries pg_catalog.text[], uncounted pg_catalog.text[],
            ids pg_catalog.text[])`;
        const { projectId } = this.#job;
        return this.#tx.select({
            projectId: sql<string>`${projectId}::pg_catalog.text`.as('project_id'), documentId: sql<string | null>`u.document_id`.as('document_id'),
            page: sql<number | null>`u.page`.as('page'), clusterId: sql<string | null>`u.cluster_id`.as('cluster_id'), memoryId: sql<string | null>`u.memory_id`.as('memory_id'),
            typeName: sql<string | null>`u.type_name`.as('type_name'), typeVersion: sql<number | null>`u.type_version`.as('type_version'),
            entries: sql<string[]>`u.entries`.as('entries'), ids: sql<string[]>`u.ids`.as('ids'), uncounted: sql<string[]>`u.uncounted`.as('uncounted'),
            audienceSpace: sql<string | null>`coalesce(${documents.clusterId}, ${memories.clusterId})`.as('audience_space'),
            audienceOwnerKind: sql<string | null>`coalesce(${documents.ownerKind}, ${memories.ownerKind})`.as('audience_owner_kind'),
            audienceOwnerId: sql<string | null>`coalesce(${documents.ownerId}, ${memories.ownerId})`.as('audience_owner_id'),
            audiencePublished: sql<boolean | null>`CASE WHEN ${documents.documentId} IS NOT NULL THEN ${publishedInItsSpace(UNIT_OWNERS.document)}
                WHEN ${memories.memoryId} IS NOT NULL THEN ${publishedInItsSpace(UNIT_OWNERS.record)} END`.as('audience_published'),
        }).from(u)
            .leftJoin(documents, and(eq(documents.projectId, projectId), sql`${documents.documentId} = u.document_id`))
            .leftJoin(memories, and(eq(memories.projectId, projectId), sql`${memories.clusterId} = u.cluster_id`, sql`${memories.memoryId} = u.memory_id`))
            .where(after);
    }

    /**
     * A write's registry, saved with the stage that commits it (registryWrite.ts): its identities held and their types guarded against
     * the verdict it was masked under (GB004, GB002), each identity's value in the Space, its dictionary, and a page's relations.
     */
    async saveRegistry(memoryId: string, sealed: SealedFamily, page?: FamilyRegistryWrite['page']): Promise<void> {
        const ctes = registryCtes(this.#tx, this.scope, { memoryId, sealed, ...(page === undefined ? {} : { page }) });
        const [identities, typeGuard, newValues, newPieces, newSeen, newWritings] = ctes;
        await this.#tx.with(identities, typeGuard, newValues, newPieces, newSeen, newWritings).select({ ok: sql<boolean>`type_guard.ok` }).from(typeGuard);
    }

    /**
     * The pages a first stage read, finished with it (STAGE_ENDS), each only while still held: each it took, succeeded with the passages its page holds now; each it
     * did not take, succeeded with nothing written and why, or refused -- masked before an erasure committed since, or by its contract as the stage reads it --; each
     * success counting its redactions; each naming the memory its transition found gone (`gone`, transitionToFirst's `dropped`) bound to it no more, its reason kept.
     */
    async finishPages(pages: {
        readonly taken: ReadonlyArray<{ readonly jobId: string; readonly written: number }>; readonly superseded: readonly string[];
        readonly anotherList: readonly string[]; readonly erased: readonly string[];
        readonly refused: ReadonlyArray<{ readonly jobId: string; readonly outcome: PageRefusal }>;
    }, gone: string | null): Promise<number> {
        const at = this.#now();
        // The job's own columns, the statement's SET writing them unqualified, as the update's target reads them.
        const unbound = gone === null ? {} : {
            replacesDocument: sql`CASE WHEN replaces_document = ${gone}::pg_catalog.text THEN NULL ELSE replaces_document END` as unknown as string,
            replacesVersion: sql`CASE WHEN replaces_document = ${gone}::pg_catalog.text THEN NULL ELSE replaces_version END` as unknown as number,
        };
        const clear = { request: null, typeMap: null, tier3Ns: null, sealed: null, finishedAt: at, ...unbound } as const;
        for (const { jobId, written } of pages.taken) {
            await this.#tx.update(ingestJobs).set({ ...clear, state: 'succeeded', outcome: countingRedacted(STAGE_ENDS.written(written)) })
                .where(and(eq(ingestJobs.jobId, jobId), eq(ingestJobs.state, 'held')));
        }
        for (const [end, jobIds] of [[STAGE_ENDS.left, pages.superseded], [STAGE_ENDS.anotherList, pages.anotherList]] as const) {
            if (jobIds.length === 0) continue;
            await this.#tx.update(ingestJobs).set({ ...clear, state: 'succeeded', outcome: countingRedacted(end) })
                .where(and(anyOf(ingestJobs.jobId, jobIds), eq(ingestJobs.state, 'held')));
        }
        // The pages it ended refused, counted off the rows it moved: one another end finished since is not this stage's.
        let refused = 0;
        if (pages.erased.length > 0) {
            refused += (await this.#tx.update(ingestJobs).set({ ...clear, state: 'refused', outcome: STAGE_ENDS.erased })
                .where(and(anyOf(ingestJobs.jobId, pages.erased), eq(ingestJobs.state, 'held'))).returning({ jobId: ingestJobs.jobId })).length;
        }
        for (const { jobId, outcome } of pages.refused) {
            refused += (await this.#tx.update(ingestJobs).set({ ...clear, state: 'refused', outcome })
                .where(and(eq(ingestJobs.jobId, jobId), eq(ingestJobs.state, 'held'))).returning({ jobId: ingestJobs.jobId })).length;
        }
        return refused;
    }

    /**
     * The namespaces no row names any more, retired with their dictionaries: the writes of the rows a replacement or a stage took away.
     * The namespaces' rows locked first, in their order, then deleted where no passage, no record and no brief names them: the lock comes
     * first so that a write that names a namespace, which takes its row's key FOR KEY SHARE, waits for the retirement or is waited for.
     */
    async retireNamespaces(namespaces: readonly string[]): Promise<void> {
        await retireUnnamed(this.#tx, this.#job.projectId, namespaces);
    }

    /**
     * The next stage's job, in this transaction, notified at the commit: the version's next stage runs once this one has committed, and never before; due at once, but for
     * a brief that waits for the next page of its document (`waits`, briefWaiting). Its ids the stage's own (contract.ts, stageJobOf): one an operation, the stage's digest
     * its key and its fingerprint, so that a stage tried again enqueues the next one once. A first stage's counted among the deletions of the project's texts where it
     * took a key (`counted`): the version it replaced, or a page it ended.
     */
    async enqueueNext(next: { readonly jobId: string; readonly memoryId: string; readonly operation: string }, writer?: PageWriter, counted = false,
        waits?: BriefWaiting): Promise<void> {
        const job = this.#job;
        const stage = (job.stage + 1) as StageNumber;
        const at = this.#now();
        // The writer the next stage acts under: a first stage's newest page's, else the job's own.
        const actor = writer ?? { kind: job.actorKind, actorId: job.actorId, keyId: job.keyId };
        const waiting = waits === undefined ? null : briefWaiting(this.#tx, job, waits, at);
        // A first stage's commit puts the version's passages and registry in place, all the identity step reads: it asks for one here.
        const enqueuer = job.stage === 1 ? this.#tx.with(askedStepOf(this.#tx, job.projectId, at, counted), ...(waiting === null ? [] : [waiting.cte])) : this.#tx;
        await enqueuer.insert(ingestJobs).values({
            jobId: next.jobId, projectId: job.projectId, clusterId: job.clusterId, memoryId: next.memoryId, actorKind: actor.kind, actorId: actor.actorId,
            keyId: actor.keyId, ownerKind: job.owner.kind, ownerId: job.owner.id, idempotencyKeyDigest: next.operation,
            requestFingerprint: next.operation, projectIncarnationId: job.projectIncarnationId, state: 'queued', ...(waiting?.columns ?? { availableAt: at }),
            kind: 'stage', documentId: job.documentId, documentVersion: job.version, stage,
        }).onConflictDoNothing({ target: [ingestJobs.actorKind, ingestJobs.actorId, ingestJobs.idempotencyKeyDigest] });
        await this.#tx.execute(job.stage === 1 ? sql`SELECT pg_catalog.pg_notify('core_ingest_jobs', ''), ${STEPS_TOLD}` : sql`SELECT pg_catalog.pg_notify('core_ingest_jobs', '')`);
    }

    /**
     * A derived write saved with the stage that made it: its namespace registered for this job, its provenance the
     * writes the core sent as its source -- what the core read, never what the answer says --, its identities claimed (those the stored
     * rows name: derivedWrite.ts, namedOnly), then its registry, values and dictionary; the claim's verdict returned for the stage to hold.
     */
    async saveDerivedWrite(write: DerivedWriteToSave): Promise<Claimed> {
        const job = this.#job;
        await this.#tx.insert(tier3Namespaces).values({
            projectId: job.projectId, ns: write.namespace, ownerKind: 'family', clusterId: job.clusterId, memoryId: write.memoryId, jobId: job.jobId,
            maskedBy: write.maskedBy, sources: [...write.sources], generatingCall: write.call,
        });
        const verdict = await claimIdentities(this.#tx, job.projectId, write.identities);
        await this.saveRegistry(write.memoryId, {
            namespace: write.namespace, typeMap: verdict.types, epoch: write.epoch, dictionary: write.dictionary, values: write.values, redactedLarge: write.redactedLarge,
        });
        return verdict;
    }

    /**
     * The version's brief and what the brief names, on the document's row, after the stage's transition moved it to stage 2 and in
     * that transaction: the row's masked columns written by the stage that holds them, never in place by another.
     */
    async writeBrief(columns: Pick<typeof documents.$inferInsert, 'brief' | 'briefNs' | 'documentPeriod' | 'documentPeriodLabel' | 'issued' | 'erasureKeys' | 'pieceKeys' | 'valueSubjects'
        | 'personalTags'> & { readonly tags: string[] }, vocabulary: { readonly entries: readonly string[]; readonly uncounted: readonly string[] }): Promise<void> {
        const job = this.#job;
        // In the same statement, the brief's unit: its stored texts' entries and the ids of the tags it names (core.vocabulary_units).
        const unit = this.#tx.$with('unit').as(this.#tx.insert(vocabularyUnits).select(this.#units([{ ...NO_OWNER, document_id: job.documentId, page: 0, ...vocabulary, ids: idsOf(columns.tags) }]))
            .returning({ page: vocabularyUnits.page }));
        const written = await this.#tx.with(unit).update(documents).set(columns).where(and(theDocument(job), eq(documents.version, job.version), eq(documents.stage, 2)))
            .returning({ documentId: documents.documentId });
        if (written.length !== 1) throw new TypeError('a brief written where no stage 2 of the version moved the row');
    }

    /**
     * The types a stage 3 brings: the base vocabulary's it lacks, never counted nor locked for, and those its schema step created, under the
     * writer's lock and within its bound, each handed back where inserted; one created and not inserted by why, its name taken or past the
     * bound (TypesAdmitted). A seeded name the insert leaves is another stage's base type: no declaration takes a base type's name (typeRoutes.ts).
     */
    async insertTypes(seeded: readonly TypeContract[], created: readonly TypeContract[], writer: TypeWriter): Promise<TypesAdmitted> {
        if (seeded.length + created.length === 0) return { inserted: [], taken: [], bound: [] };
        const projectId = this.#job.projectId;
        if (created.length > 0) await this.#tx.execute(catalogLock(projectId, writer));
        const rows = [...seeded.map((t) => ({ ...t, created: false })), ...created.map((t) => ({ ...t, created: true }))].map((t, ord) => ({
            ord, created: t.created, type_name: t.typeName, version: t.version, origin: t.origin, standard: t.standard, description: t.description, fields: t.fields,
            unit_key: t.unitKey, personal_values: t.personalValues, period: t.period, succession: t.succession, subject: t.subject, reference: t.reference,
            common_order: t.commonOrder,
        }));
        // One statement: the seeded rows, and the created ones in their order, as many as the bound leaves after the writer's own types and
        // each only where no type of the project bears its name; a version another stage wrote first left as it is. Each row handed back
        // with whether it was inserted, and a created one left with whether a type held its name -- as the statement read, or committed
        // while it waited on its row -- or the bound left it no room.
        const verdicts = await this.#tx.execute<{ type_name: string; version: number; created: boolean; inserted: boolean; named: boolean }>(sql`WITH r AS (
        SELECT * FROM pg_catalog.jsonb_to_recordset(${JSON.stringify(rows)}::pg_catalog.jsonb) AS x(ord int4, created bool, type_name text, version int4, origin text,
            standard text, description text, fields jsonb, unit_key jsonb, personal_values jsonb, period jsonb, succession text, subject jsonb, reference text,
            common_order bool)),
    mine AS (SELECT pg_catalog.count(DISTINCT t.type_id) AS n FROM core.record_types AS t
        WHERE t.project_id = ${projectId} AND t.created_by_kind = ${writer.kind} AND t.created_by = ${writer.id}),
    named AS (SELECT r.ord FROM r WHERE r.created AND EXISTS (SELECT 1 FROM core.record_types AS t WHERE t.project_id = ${projectId} AND t.type_name = r.type_name)),
    admitted AS (
        SELECT r.* FROM r WHERE NOT r.created
        UNION ALL (SELECT r.* FROM r WHERE r.created AND r.ord NOT IN (SELECT n.ord FROM named AS n)
            ORDER BY r.ord LIMIT GREATEST(0, ${TYPES_A_WRITER_CREATES}::int4 - (SELECT mine.n FROM mine)))),
    inserted AS (INSERT INTO core.record_types (project_id, type_name, version, origin, standard, description, fields, unit_key, personal_values, period, succession,
        subject, reference, common_order, created_by_kind, created_by, created_by_document, created_by_class)
    SELECT ${projectId}, a.type_name, a.version, a.origin, a.standard, a.description, a.fields, a.unit_key, a.personal_values, a.period, a.succession, a.subject,
        a.reference, a.common_order, CASE WHEN a.created THEN ${writer.kind} END, CASE WHEN a.created THEN ${writer.id} END,
        CASE WHEN a.created THEN ${writer.document} END, CASE WHEN a.created THEN ${writer.class} END
    FROM admitted AS a ORDER BY a.ord
    ON CONFLICT (project_id, type_name, version) DO NOTHING
    RETURNING type_name, version)
    SELECT r.type_name, r.version, r.created, EXISTS (SELECT 1 FROM inserted AS i WHERE i.type_name = r.type_name AND i.version = r.version) AS inserted,
        (r.ord IN (SELECT n.ord FROM named AS n) OR r.ord IN (SELECT a.ord FROM admitted AS a)) AS named
    FROM r ORDER BY r.ord`);
        const inserted = verdicts.filter((row) => row.inserted).map((row) => ({ typeName: row.type_name, version: row.version }));
        const left = verdicts.filter((row) => row.created && !row.inserted);
        return { inserted, taken: left.filter((row) => row.named).map((row) => row.type_name), bound: left.filter((row) => !row.named).map((row) => row.type_name) };
    }

    /**
     * The version's records, then their participants, each a row of core.memories and its own rows of core.record_participants, and each record's vector
     * in its Space's partition of core.record_vectors, after its row, which its key names; a lot of RECORD_BATCH a statement, the first writing the change
     * row once, from the row the transition moved, its types read once from the catalog, a relation it shares with its records' insert.
     */
    async insertRecords(records: ReadonlyArray<typeof memories.$inferInsert & VectorWrite>,
        participants: readonly (typeof recordParticipants.$inferInsert)[]): Promise<void> {
        const job = this.#job;
        const lots = [...batches(records, RECORD_BATCH)];
        const [first, ...rest] = lots;
        if (first === undefined) return;
        const types = typesNamed(this.#tx, job.projectId, records);
        const row = movedRowOf(this.#tx, this.#moved!);
        // A lot's records, each under the type id `typeIdOf` gives it: the first lot's read from the types its statement reads, the others' as it handed them back.
        const lotOf = (lot: typeof first, typeIdOf: (record: { readonly memoryType?: string | null; readonly typeVersion?: number | null }) => SQL<string> | string | undefined) =>
            this.#tx.insert(memories).values(lot.map(({ vector: _vector, embeddingModel: _model, ...record }) => ({ ...record, typeId: typeIdOf(record) })));
        const inserted = this.#tx.$with('inserted').as(lotOf(first, (record) => sql<string>`(SELECT y.type_id FROM ${types} AS y
            WHERE y.type_name = ${record.memoryType} AND y.version = ${record.typeVersion}::pg_catalog.int4)`).returning({ memoryId: memories.memoryId }));
        const resolved = await this.#tx.with(types, row, changeWritten(this.#tx, row, 'stage', idListOf(sql`ARRAY(SELECT y.type_id FROM ${types} AS y)`), this.#changeOwner), inserted)
            .select({ typeName: types.typeName, version: types.version, typeId: types.typeId }).from(types);
        const typeIdOf = new Map(resolved.map((t) => [`${t.typeName}\u0000${t.version}`, t.typeId]));
        for (const lot of rest) await lotOf(lot, (record) => typeIdOf.get(`${record.memoryType}\u0000${record.typeVersion}`));
        // Each record's vector after its row, which its key names.
        for (const lot of lots) await this.#tx.insert(recordVectors).values(vectorRows(lot));
        for (const batch of batches(participants, LINE_BATCH)) await this.#tx.insert(recordParticipants).values([...batch]);
    }

    /** Who each Tier 3 value of a passage belongs to, as the stage's extraction read it: the passages of the version this stage holds. */
    async attributePassages(subjects: ReadonlyMap<number, unknown>): Promise<void> {
        const job = this.#job;
        for (const [ordinal, valueSubjects] of subjects) {
            await this.#tx.update(passages).set({ valueSubjects })
                .where(and(eq(passages.projectId, job.projectId), eq(passages.documentId, job.documentId), eq(passages.version, job.version), eq(passages.ordinal, ordinal)));
        }
    }

    /** The checks on time, after the last statement that could wait: a key's end. */
    checkBeforeCommit(): void {
        for (const check of this.#beforeCommit) check();
    }
}

/** The deletions of the texts of `projects` a retirement counts at `at` in its statement, the last of its transaction (stepAsks.ts, textsCounted). */
export type RetiredCounting = { readonly projects: readonly string[]; readonly at: number };

/**
 * The tables whose rows a write's delete takes by its cascade, their keys from core.tier3_namespaces ON DELETE CASCADE (namespaceCascades.test.ts holds them to the
 * catalog): a counting retirement locks those rows before its project's row, in the order its plan reads them, as the cascade does. No order of theirs spares a
 * deadlock: an erasure's reseal takes a write's pieces by key, then needs the write's row, which the retirement holds; a purge takes them where they lie.
 */
export const NAMESPACE_CASCADES: readonly string[] = ['family_tier3_dictionaries', 'seen_together', 'url_writings'];

/**
 * A change of a project's masking profile withholding, as CTEs of the administrator's statement after its `raised` (projects.ts): each version (`withheld`) whose
 * masking left in clear a category the change masks again, its records tombstoned at the statement's instant, their units out of the vocabulary's counts, its
 * pages' writes read (`withheld_writes`), each such Space's deletion counter; its words apart, on their Spaces' partitions alone (withheldWords).
 */
export function withholdingParts(db: Executor): SQL {
    const raised = sql`(SELECT r.project_id FROM raised r)`;
    const withheld = db.update(documents).set({ withheldAt: sql`pg_catalog.statement_timestamp()` as unknown as Date })
        .where(and(eq(documents.projectId, raised), sql`pg_catalog.cardinality(${documents.maskedOff}) > 0`, isNull(documents.withheldAt),
            sql`${documents.maskedOff} OPERATOR(pg_catalog.&&) (SELECT r.masked FROM raised r)`))
        .returning({
            projectId: documents.projectId, clusterId: documents.clusterId, documentId: documents.documentId, version: documents.version, spaceKey: documents.spaceKey,
            withheldAt: documents.withheldAt,
        });
    const records = db.update(memories).set({ withheldAt: sql`(SELECT w.withheld_at FROM withheld w LIMIT 1)` as unknown as Date })
        .where(sql`(${memories.projectId}, ${memories.documentId}, ${memories.documentVersion}) IN (SELECT w.project_id, w.document_id, w.version FROM withheld w)`)
        .returning({ projectId: memories.projectId, clusterId: memories.clusterId, memoryId: memories.memoryId });
    const pageUnits = db.delete(vocabularyUnits).where(and(eq(vocabularyUnits.projectId, raised), isNotNull(vocabularyUnits.documentId),
        sql`${vocabularyUnits.documentId} = ANY (ARRAY(SELECT w.document_id FROM withheld w))`));
    const recordUnits = db.delete(vocabularyUnits).where(and(eq(vocabularyUnits.projectId, raised), isNotNull(vocabularyUnits.memoryId),
        sql`${vocabularyUnits.clusterId} = ANY (ARRAY(SELECT r.cluster_id FROM withheld_records r))`, sql`${vocabularyUnits.memoryId} = ANY (ARRAY(SELECT r.memory_id FROM withheld_records r))`,
        sql`(${vocabularyUnits.clusterId}, ${vocabularyUnits.memoryId}) IN (SELECT r.cluster_id, r.memory_id FROM withheld_records r)`));
    const writes = db.selectDistinct({ ns: passages.tier3Ns }).from(passages).where(and(eq(passages.projectId, raised),
        sql`${passages.documentId} = ANY (ARRAY(SELECT w.document_id FROM withheld w))`, isNotNull(passages.tier3Ns)));
    const counters = db.update(deletionCounters).set({ counter: sql`${deletionCounters.counter} + 1` })
        .where(and(eq(deletionCounters.projectId, raised), sql`${deletionCounters.clusterId} = ANY (ARRAY(SELECT w.cluster_id FROM withheld w))`));
    return sql`,
withheld AS (${withheld.getSQL()}),
withheld_records AS (${records.getSQL()}),
withheld_units AS (${pageUnits.getSQL()}),
withheld_record_units AS (${recordUnits.getSQL()}),
withheld_writes AS (${writes.getSQL()}),
withheld_counters AS (${counters.getSQL()})`;
}

/** A version a change of profile withheld, as its words' rows are keyed: the partition of its Space, and its document. */
export type WithheldVersion = { readonly spaceKey: string; readonly documentId: string };

/**
 * The words of the versions a change of profile withheld (withholdingParts), marked at its statement's instant, `at`, as Postgres wrote it: in a statement
 * of their own, its Spaces' keys given, so that the plan holds their partitions of core.passage_lexicon alone, never another project's or Space's.
 */
export async function withheldWords(tx: Executor, projectId: string, versions: readonly WithheldVersion[], at: string): Promise<void> {
    const spaces = versions.map((v) => v.spaceKey);
    await tx.update(passageLexicon).set({ withheldAt: sql`${at}::pg_catalog.timestamptz` as unknown as Date })
        .where(and(sql`${passageLexicon.spaceKey} = ANY(${sql.param([...new Set(spaces)])}::pg_catalog.text[])`, eq(passageLexicon.projectId, projectId),
            sql`(${passageLexicon.spaceKey}, ${passageLexicon.documentId}) IN (SELECT x.k, x.d FROM ROWS FROM (pg_catalog.unnest(${sql.param(spaces)}::pg_catalog.text[]),
                pg_catalog.unnest(${sql.param(versions.map((v) => v.documentId))}::pg_catalog.text[])) AS x (k, d))`));
}

/**
 * The writes of `namespaces` that no row names any more -- no passage, no record, no brief, no turn --, retired with their dictionaries, and
 * returned in their order. Locked first in their order, then deleted where nothing names them: a write that names a namespace takes its
 * row's key FOR KEY SHARE, and waits for the retirement or is waited for. With `counting`, the deletions it counts, after the rows its delete takes.
 */
export async function retireUnnamed(tx: Transaction, projectId: string, namespaces: readonly string[], counting?: RetiredCounting): Promise<string[]> {
    if (namespaces.length === 0) return [];
    const named = and(eq(tier3Namespaces.projectId, projectId), anyOf(tier3Namespaces.ns, [...new Set(namespaces)]));
    await tx.select({ ns: tier3Namespaces.ns }).from(tier3Namespaces).where(named).orderBy(asc(tier3Namespaces.ns)).for('update');
    const retiring = tx.delete(tier3Namespaces).where(and(named,
        notExists(tx.select({ one: sql`1` }).from(passages).where(and(eq(passages.projectId, tier3Namespaces.projectId), eq(passages.tier3Ns, tier3Namespaces.ns)))),
        notExists(tx.select({ one: sql`1` }).from(memories).where(and(eq(memories.projectId, tier3Namespaces.projectId), eq(memories.tier3Ns, tier3Namespaces.ns)))),
        notExists(tx.select({ one: sql`1` }).from(documents).where(and(eq(documents.projectId, tier3Namespaces.projectId), eq(documents.briefNs, tier3Namespaces.ns)))),
        notExists(tx.select({ one: sql`1` }).from(conversationMessages).where(and(eq(conversationMessages.projectId, tier3Namespaces.projectId), eq(conversationMessages.tier3Ns, tier3Namespaces.ns))))))
        .returning({ ns: tier3Namespaces.ns });
    if (counting === undefined || counting.projects.length === 0) return (await retiring).map((row) => row.ns).sort();
    const held = NAMESPACE_CASCADES.map((table) => sql`${sql.identifier(`${table}_held`)} AS (SELECT 1 FROM core.${sql.identifier(table)} c
    WHERE c.project_id = ${projectId} AND c.ns IN (SELECT r.ns FROM retired r) FOR UPDATE)`);
    const retired = await tx.execute<{ ns: string }>(sql`WITH retired AS (${retiring.getSQL()}),
${sql.join(held, sql`,\n`)},
${textsCounted(counting.projects, counting.at, ['retired', ...NAMESPACE_CASCADES.map((table) => `${table}_held`)])}
SELECT r.ns FROM retired r`);
    return retired.map((row) => row.ns).sort();
}

/** Rows a passages' INSERT carries at most: fourteen columns and a vector's text each, far under a Bind's bound. */
const PASSAGE_BATCH = 500;
/** Rows a lines' or a forms' INSERT carries at most. */
const LINE_BATCH = 2_000;
/** Records a memories' INSERT carries at most: a record's columns and its vector's text each. */
export const RECORD_BATCH = 200;

/** The vectors' rows of a lot of records, each in its Space's partition, named by its record's key. */
const vectorRows = (lot: ReadonlyArray<typeof memories.$inferInsert & VectorWrite>) => lot.map((r) => ({
    spaceKey: spaceKeyOf(r.projectId, r.clusterId), projectId: r.projectId, clusterId: r.clusterId, memoryId: r.memoryId, embeddingModel: r.embeddingModel, embedding: [...r.vector],
}));

/** A unit as its statement's parameter holds it, one owner's key set, the others null (core.vocabulary_units_owner_chk). */
type UnitRow = {
    readonly document_id: string | null; readonly page: number | null; readonly cluster_id: string | null; readonly memory_id: string | null;
    readonly type_name: string | null; readonly type_version: number | null; readonly entries: readonly string[]; readonly uncounted: readonly string[];
    readonly ids: readonly string[];
};
const NO_OWNER = { document_id: null, page: null, cluster_id: null, memory_id: null, type_name: null, type_version: null } as const;

/** The read facts of a unit's owner's row the read rule's publication reads: a document's own, a record's own. */
const UNIT_OWNERS = {
    document: { projectId: documents.projectId, clusterId: documents.clusterId, ownerKind: documents.ownerKind, ownerId: documents.ownerId, spacePublication: documents.spacePublication, id: documents.documentId },
    record: {
        projectId: memories.projectId, clusterId: memories.clusterId, ownerKind: memories.ownerKind, ownerId: memories.ownerId, spacePublication: memories.spacePublication,
        id: memories.memoryId,
    },
} as const satisfies Record<string, ReadFactColumns>;

/** The ids of the Tier 1 and 2 tags of a row's list, each once, in code unit order: what a unit names of its rows' identities. */
export function idsOf(tags: readonly string[]): string[] {
    return [...new Set(tags.flatMap((tag) => parseTags(tag).flatMap((one) => (one.kind === 'tier12' ? [one.id] : []))))].sort();
}

/**
 * A derived write as a stage saves it: the masker's answer to derived.mask, its family, its generating call, and the namespaces of the
 * writes the core sent as its source (services/core/src/ingest/document/derivedWrite.ts).
 */
export type DerivedWriteToSave = {
    readonly namespace: string;
    readonly memoryId: string;
    readonly call: string;
    readonly sources: readonly string[];
    readonly maskedBy: string;
    readonly identities: readonly ProposedIdentity[];
    readonly epoch: number;
    readonly dictionary: readonly Uint8Array[];
    readonly values: ReadonlyArray<{ readonly id: string; readonly blob: Uint8Array }>;
    readonly redactedLarge: number;
};

function* batches<T>(rows: readonly T[], size: number): Generator<readonly T[]> {
    for (let at = 0; at < rows.length; at += size) yield rows.slice(at, at + size);
}

/**
 * What a stage's transaction came to: committed, the work's value; no row moved, and the stage left alone by the guard (`left`) or done
 * by a try before it (`done`), its job ended in that transaction; or the mark moved since the stage read it (`marked`), or a first
 * stage's row moved under its read (`moved`), nothing written, and the stage reads and generates again.
 */
export type StageCommit<T> =
    | { readonly kind: 'committed'; readonly value: T }
    | { readonly kind: 'left' | 'done' }
    | { readonly kind: 'marked' | 'moved' };

/**
 * A stage's work in one transaction, its transition first and the job's success last, by the fence under its lease (succeedInTransaction).
 * No row moved (`work` returning null, outcomeOf) rolls back when `marked` or `moved`, and ends the job with nothing written, under the write
 * gate and its fence, when `left` or `done`. A deadlock or a serialization failure is tried again whole; any other is a StageStoreFailure.
 */
export async function runStage<T extends { readonly written: number; readonly redactedLarge?: number; readonly recordsDropped?: number; readonly pagesRefused?: number;
    readonly taken?: true; }>(db: Database, job: StageJob, now: () => Date, named: number,
    work: (stage: StageTransaction) => Promise<T | null>): Promise<StageCommit<T>> {
    return inStageTransaction<T>(db, async (tx, again) => {
        const stage = new StageTransaction(tx, job, now, again);
        const written = await work(stage);
        if (written !== null) {
            // A first stage's success counts the values past 1,024 bytes the masker redacted of the pages it took, when it redacted any,
            // and the pages it ended refused, when it refused any; a third stage's, the records it dropped, when it dropped any.
            const redacted = written.redactedLarge ?? 0;
            const dropped = written.recordsDropped ?? 0;
            const refused = written.pagesRefused ?? 0;
            const ends = written.taken === true ? STAGE_ENDS.taken : dropped > 0 ? STAGE_ENDS.dropped(written.written, dropped) : STAGE_ENDS.written(written.written);
            await succeedInTransaction(tx, job, { ...ends, ...(redacted > 0 ? { redactedLarge: redacted } : {}), ...(refused > 0 ? { pagesRefused: refused } : {}) }, now());
            stage.checkBeforeCommit();
            return { kind: 'committed', value: written };
        }
        const moved = await outcomeOf(tx, job, named);
        if (moved.outcome === 'marked' || moved.outcome === 'moved') return again(moved.outcome);
        await stage.gate([]);
        await succeedInTransaction(tx, job, STAGE_ENDS[moved.outcome], now());
        stage.checkBeforeCommit();
        return { kind: moved.outcome };
    });
}

/**
 * A stage's job ended with nothing written before any transition -- its document gone, a newer version received and committed, its
 * stage done --, in a transaction of its own, under the write gate and its fence, as runStage ends one whose transition moved no row.
 */
export async function endStageUnwritten(db: Database, job: StageJob, now: () => Date, kind: 'left' | 'done'): Promise<void> {
    await inStageTransaction<never>(db, async (tx) => {
        const stage = new StageTransaction(tx, job, now);
        await stage.gate([]);
        await succeedInTransaction(tx, job, STAGE_ENDS[kind], now());
        stage.checkBeforeCommit();
        return { kind };
    });
}

/**
 * One transaction of a stage's, tried again whole on a deadlock or a serialization failure; `again(kind)` rolls it back as `kind`, for
 * the stage to read again.
 */
async function inStageTransaction<T>(db: Database, work: (tx: Transaction, again: (kind: 'marked' | 'moved') => never) => Promise<StageCommit<T>>): Promise<StageCommit<T>> {
    for (let attempt = 1; ; attempt++) {
        let rolledBack: 'marked' | 'moved' | null = null;
        try {
            return await db.transaction(async (tx) => work(tx, (kind): never => {
                rolledBack = kind;
                return tx.rollback();
            }));
        } catch (error) {
            if (isRollback(error) && rolledBack !== null) return { kind: rolledBack };
            const pg = postgresError(error);
            if (pg === null) throw error;
            if (TRIED_AGAIN.has(pg.code) && attempt < ATTEMPTS) continue;
            throw new StageStoreFailure(pg.code, pg.constraint);
        }
    }
}

/**
 * A first stage's pages ended with no transition, in a transaction of their own under its lease (fencedJob), the document's row locked first (takePages): `erased` and
 * `refused` by their outcomes, a page of `anotherList` a success only after its own writer's gate and under the fence, else refused by its writer's reason; the namespaces
 * ended retired, last, the end counted in that statement where a request held a key (`counted`; retireUnnamed). The version's refusal, if the gate refused it, is returned.
 */
export async function finishStagePages(db: Database, job: StageJob, now: () => Date, pages: {
    readonly erased: readonly string[];
    readonly refused: ReadonlyArray<{ readonly jobId: string; readonly outcome: PageRefusal }>;
    readonly anotherList: ReadonlyArray<{ readonly jobId: string; readonly writer: PageWriter }>;
}, namespaces: readonly string[] = [], counted = false): Promise<{ readonly reason: StageRefused['reason'] } | null> {
    // The version's refusal, and the writers whose key ended before a COMMIT, once known: the transaction rolled back and the pages
    // ended again, refused by them.
    let refusal: StageRefused | null = null;
    const ended = new Map<string, StageRefused['reason']>();
    for (;;) {
        try {
            await db.transaction(async (tx) => {
                const fence = await fencedJob(tx, job);
                if (!fence.held) throw new IngestJobFenced();
                await documentLocked(tx, job);
                const stage = new StageTransaction(tx, job, now);
                const writers = new Map(ended);
                let refused = refusal;
                const gated = pages.anotherList.filter(({ writer }) => !ended.has(writerKey(writer)));
                if (refused === null && gated.length > 0) {
                    try {
                        const gate = await stage.gateWriters(gated.map(({ writer }) => ({ writer, takes: false })), [], (writer, reason) => { ended.set(writerKey(writer), reason); });
                        for (const [writer, reason] of gate) writers.set(writer, reason);
                    } catch (error) {
                        if (!(error instanceof StageRefused)) throw error;
                        refused = error;
                    }
                }
                const reasonOf = (writer: PageWriter) => refused?.reason ?? writers.get(writerKey(writer));
                const succeeding = pages.anotherList.filter(({ writer }) => reasonOf(writer) === undefined);
                // A success is the fence's, after the gate: under the lease and the project's live incarnation, held FOR SHARE.
                if (succeeding.length > 0 && !fence.live) throw new IngestJobFenced();
                const theirs = pages.anotherList.flatMap(({ jobId, writer }) => {
                    const reason = reasonOf(writer);
                    return reason === undefined ? [] : [{ jobId, outcome: rejectionOutcome({ reason }) }];
                });
                await stage.finishPages({ taken: [], superseded: [], anotherList: succeeding.map(({ jobId }) => jobId), erased: pages.erased, refused: [...pages.refused, ...theirs] }, null);
                await retireUnnamed(tx, job.projectId, namespaces, { projects: counted ? [job.projectId] : [], at: now().getTime() });
                stage.checkBeforeCommit();
                refusal = refused;
            });
            return refusal === null ? null : { reason: refusal.reason };
        } catch (error) {
            if (error instanceof StageRefused && refusal === null) {
                refusal = error;
                continue;
            }
            if (error instanceof StageWritersRefused) continue;
            throw error;
        }
    }
}

// ------------------------------------------------------------------------------------------------------------- a first stage's end

/** What an end of a document's pages ended: its project, the writes the pages named, and whether a request it dropped held a key of a name in clear. */
type PagesEnded = { readonly projectId: string; readonly namespaces: readonly string[]; readonly keyed: boolean };

/** What the pages an end moved, `rows`, ended: a held page always names its write (ingest_jobs_sealed_chk), which its end retires. */
const pagesEnded = (projectId: string, rows: ReadonlyArray<{ readonly ns: string | null; readonly keyed: boolean }>): PagesEnded => ({
    projectId, namespaces: rows.flatMap((page) => (page.ns === null ? [] : [page.ns])), keyed: rows.some((page) => page.keyed),
});

/**
 * The writes of the pages `ends` ended retired, each end's in turn once every document's pages are: the last retirement counts the projects whose dropped
 * requests held a key, in their ids' order, in its statement (retireUnnamed), so that no project's row is taken before a document's, a write's or what that
 * cascades to. A project to count has a retirement to count in: its pages' writes.
 */
async function pagesRetired(tx: Transaction, ends: readonly PagesEnded[], at: number): Promise<void> {
    const projects = ends.filter((end) => end.keyed).map((end) => end.projectId);
    const retiring = ends.filter((end) => end.namespaces.length > 0);
    for (const [n, end] of retiring.entries()) await retireUnnamed(tx, end.projectId, end.namespaces, n === retiring.length - 1 ? { projects, at } : undefined);
}

/**
 * THE PAGES A FIRST STAGE LEAVES, ended with it when it ends without its commit, its document's row locked first: none where the row holds this version or a newer, where
 * no row is, or where a version sent whole is open; else each held for this version or one before it that no first stage still to run reads, ended as its own version's
 * stage ended, else as this one, its content dropped. What it ended, whose writes its caller retires (pagesRetired).
 */
async function endPagesLeft(tx: Transaction, stage: { readonly jobId: string; readonly projectId: string; readonly documentId: string; readonly version: number },
    end: IngestJobFinishUnhonoured, at: Date): Promise<PagesEnded> {
    const row = await documentLocked(tx, stage);
    if (row === null || row.version >= stage.version || row.openVersion !== null) return pagesEnded(stage.projectId, []);
    // A first stage still to run that reads the page, its table by its text under an alias: a table's symbol inside a template is an
    // access the index cannot resolve (tools/indexer/tables.ts).
    const readBy = sql`EXISTS (SELECT 1 FROM core.ingest_jobs AS r WHERE r.project_id = ${ingestJobs.projectId} AND r.document_id = ${ingestJobs.documentId}
        AND r.kind = 'stage' AND r.stage = 1 AND r.state IN ('queued', 'running') AND r.job_id <> ${stage.jobId}
        AND r.document_version >= ${ingestJobs.documentVersion} AND r.document_version > ${row.version}::pg_catalog.int4)`;
    const left = tx.$with('left_pages').as(tx.select({ jobId: ingestJobs.jobId, ns: ingestJobs.tier3Ns, pageVersion: sql<number>`${ingestJobs.documentVersion}`.as('page_version'),
        keyed: sql<boolean>`${requestKeyed(ingestJobs.request)}`.as('keyed') })
        .from(ingestJobs).where(and(eq(ingestJobs.projectId, stage.projectId), eq(ingestJobs.documentId, stage.documentId), eq(ingestJobs.kind, 'page'),
            eq(ingestJobs.state, 'held'), lte(ingestJobs.documentVersion, stage.version), sql`NOT ${readBy}`))
        .orderBy(asc(ingestJobs.jobId)).for('update'));
    // The page's own version's first stage, where it ended without its commit: its state and its outcome, which the page ends with. Its
    // version by the pages' CTE's name, written out: a column in the statement's SET is written unqualified (drizzle-orm 0.45.4), and
    // there the subquery's own table would take it, every first stage of the document then its own.
    const ownState = sql`(SELECT o.state FROM core.ingest_jobs AS o WHERE o.project_id = ${stage.projectId} AND o.document_id = ${stage.documentId}
        AND o.kind = 'stage' AND o.stage = 1 AND o.document_version = left_pages.page_version AND o.state IN ('refused', 'failed', 'abandoned') LIMIT 1)`;
    const ownOutcome = sql`(SELECT o.outcome FROM core.ingest_jobs AS o WHERE o.project_id = ${stage.projectId} AND o.document_id = ${stage.documentId}
        AND o.kind = 'stage' AND o.stage = 1 AND o.document_version = left_pages.page_version AND o.state IN ('refused', 'failed', 'abandoned') LIMIT 1)`;
    const ended = await tx.with(left).update(ingestJobs).set({
        state: sql`COALESCE(${ownState}, ${end.state}::pg_catalog.text)`,
        outcome: sql`COALESCE(${ownOutcome}, ${JSON.stringify(end.outcome)}::pg_catalog.jsonb)`,
        finishedAt: at, request: null, typeMap: null, tier3Ns: null, sealed: null,
    }).from(left).where(eq(ingestJobs.jobId, left.jobId)).returning({ ns: left.ns, keyed: left.keyed });
    return pagesEnded(stage.projectId, ended);
}

/** A first stage's job of `job`, as endPagesLeft reads it. */
const firstStage = (job: ClaimedStageJob) => ({ jobId: job.jobId, projectId: job.projectId, documentId: job.documentId, version: job.version });

/**
 * A first stage's job finished without its commit -- refused, failed or abandoned --, under its lease, as ingestJobs.ts's finishIngestJob
 * finishes a job, and in that transaction the pages it leaves that no first stage still to run will read, ended with it (endPagesLeft), their
 * writes retired, counted there where one held a key. False when the lease no longer holds the job, and nothing written. The worker's end of a first stage's attempt (ingestWorker.ts, finish).
 */
export async function finishFirstStage(db: Database, job: ClaimedStageJob, end: IngestJobFinishUnhonoured, at: Date): Promise<boolean> {
    return inTransactionTried(db, async (tx) => {
        if (!(await finishIngestJob(tx, job, end, at))) return false;
        await pagesRetired(tx, [await endPagesLeft(tx, firstStage(job), end, at)], at.getTime());
        return true;
    });
}

/**
 * A first stage's job put back to wait by `put` -- a retry, or a deferral -- or ended by it, failed, its wait past its horizon
 * (ingestJobs.ts, retryIngestJob, deferIngestJob), and, so ended, the pages it leaves with it, in that transaction (endPagesLeft), their writes
 * retired, counted there where one held a key.
 */
export async function waitFirstStage(db: Database, job: ClaimedStageJob, wait: IngestJobWait,
    put: (db: Executor, lease: IngestJobLease, wait: IngestJobWait) => Promise<IngestJobWaited>): Promise<IngestJobWaited> {
    return inTransactionTried(db, async (tx) => {
        const wrote = await put(tx, job, wait);
        if (wrote === 'failed') await pagesRetired(tx, [await endPagesLeft(tx, firstStage(job), { state: 'failed', outcome: wait.pastHorizon }, wait.at)], wait.at.getTime());
        return wrote;
    });
}

/**
 * The queue's recovery, the worker's (ingestJobs.ts, recoverIngestJobStages): its one statement, and in its transaction, for each document whose first stage it failed, its
 * lease ended on its last attempt, the pages that stage leaves, ended with it, lease_expired (endPagesLeft) -- the newest version it failed of each, the documents in their
 * order --; then, once every document's are, their writes retired, the projects whose pages held a key counted in the last retirement (pagesRetired).
 */
export async function recoverStages(db: Database, at: Date, limit: number): Promise<Recovered> {
    return inTransactionTried(db, async (tx) => {
        const recovered = await recoverIngestJobStages(tx, at, limit);
        const newest = new Map<string, (typeof recovered.firstStagesFailed)[number]>();
        for (const stage of recovered.firstStagesFailed) newest.set(`${stage.projectId}\u0000${stage.documentId}`, stage);
        const ends: PagesEnded[] = [];
        for (const stage of newest.values()) ends.push(await endPagesLeft(tx, stage, { state: 'failed', outcome: LEASE_EXPIRED }, at));
        await pagesRetired(tx, ends, at.getTime());
        return Object.freeze({ requeued: recovered.requeued, failed: recovered.failed });
    });
}

// ------------------------------------------------------------------------------------------------------------- the held pages' horizon

/** Where the horizon's find goes on from: past the document it found last, in their order. */
export type HeldPagesAfter = { readonly projectId: string; readonly documentId: string };

/**
 * The held pages of versions that never completed, ended: of the documents whose newest held page came more than `horizonMs` before `at`,
 * those no first stage still to run reads, failed, version_incomplete, their content dropped and their writes retired, and the version open on
 * the document closed with them (endHeldOf); `limit` documents past `after` in their order, each in a transaction of its own, its row locked
 * first. How many it found, and where the next batch begins.
 */
export async function endHeldPastHorizon(db: Database, at: Date, horizonMs: number, limit: number, after: HeldPagesAfter = { projectId: '', documentId: '' }):
    Promise<{ readonly found: number; readonly next: HeldPagesAfter | null }> {
    const before = sql`${new Date(at.getTime() - horizonMs).toISOString()}::pg_catalog.timestamptz`;
    const quiet = await db.select({ projectId: ingestJobs.projectId, documentId: ingestJobs.documentId }).from(ingestJobs)
        .where(and(eq(ingestJobs.kind, 'page'), eq(ingestJobs.state, 'held'), isNotNull(ingestJobs.documentId),
            sql`(${ingestJobs.projectId}, ${ingestJobs.documentId}) > (${after.projectId}::pg_catalog.text, ${after.documentId}::pg_catalog.text)`))
        .groupBy(ingestJobs.projectId, ingestJobs.documentId)
        .having(sql`pg_catalog.max(${ingestJobs.availableAt}) < ${before}`)
        .orderBy(asc(ingestJobs.projectId), asc(ingestJobs.documentId)).limit(limit);
    for (const { projectId, documentId } of quiet) await inTransactionTried(db, (tx) => endHeldOf(tx, { projectId, documentId: documentId! }, at, before));
    const last = quiet.at(-1);
    return { found: quiet.length, next: quiet.length < limit || last === undefined ? null : { projectId: last.projectId, documentId: last.documentId! } };
}

/** The version a document's locked row holds, 0 where no row is: what the first stages still to run are compared with. */
function versionOf(row: { readonly version: number } | null): number {
    return row === null ? 0 : row.version;
}

/**
 * A document's held pages past the horizon, in `tx`: its row locked first, as every end of pages takes it, and the horizon read again; then the version open on it closed,
 * where a page of it ended so or none is left to wait for its others (waitsForOthers), its receipt left incomplete: a page of it that comes after is overtaken, and a receipt
 * that read the version open decides again, the document's order moved on (maskedIngest.ts, GB006); last, the pages' writes retired, where a request it dropped held a key of
 * a name in clear the end counted among the deletions of its project's texts there (pagesRetired).
 */
async function endHeldOf(tx: Transaction, document: { readonly projectId: string; readonly documentId: string }, at: Date, before: SQL): Promise<void> {
    const row = await documentLocked(tx, document);
    const version = versionOf(row);
    const newest = sql`(SELECT pg_catalog.max(h.available_at) FROM core.ingest_jobs AS h WHERE h.project_id = ${document.projectId}
        AND h.document_id = ${document.documentId} AND h.kind = 'page' AND h.state = 'held')`;
    // A first stage still to run that reads the page: queued or running, of a version from the page's on and newer than the row's.
    const readBy = sql`EXISTS (SELECT 1 FROM core.ingest_jobs AS r WHERE r.project_id = ${ingestJobs.projectId} AND r.document_id = ${ingestJobs.documentId}
        AND r.kind = 'stage' AND r.stage = 1 AND r.state IN ('queued', 'running') AND r.document_version >= ${ingestJobs.documentVersion}
        AND r.document_version > ${version}::pg_catalog.int4)`;
    const left = tx.$with('left_pages').as(tx.select({ jobId: ingestJobs.jobId, ns: ingestJobs.tier3Ns, keyed: sql<boolean>`${requestKeyed(ingestJobs.request)}`.as('keyed') })
        .from(ingestJobs).where(and(eq(ingestJobs.projectId, document.projectId), eq(ingestJobs.documentId, document.documentId), eq(ingestJobs.kind, 'page'),
            eq(ingestJobs.state, 'held'), sql`${newest} < ${before}`, sql`NOT ${readBy}`))
        .orderBy(asc(ingestJobs.jobId)).for('update'));
    const ended = await tx.with(left).update(ingestJobs).set({
        state: 'failed', outcome: VERSION_INCOMPLETE, finishedAt: at, request: null, typeMap: null, tier3Ns: null, sealed: null,
    }).from(left).where(eq(ingestJobs.jobId, left.jobId)).returning({ ns: left.ns, keyed: left.keyed, version: ingestJobs.documentVersion });
    if (row !== null && row.openVersion !== null) {
        const endedOfIt = ended.some((page) => page.version === row.receivedVersion);
        const waits = waitsForOthers('h', document.projectId, sql`${document.documentId}::pg_catalog.text`, sql`${row.receivedVersion}::pg_catalog.int4`);
        await tx.update(documents).set({ openVersion: null, openPages: 0, admittedOrder: sql`${documents.admittedOrder} + 1` })
            .where(and(theDocument(document), endedOfIt ? undefined : sql`NOT EXISTS (SELECT 1 FROM core.ingest_jobs AS h WHERE ${waits})`));
    }
    await pagesRetired(tx, [pagesEnded(document.projectId, ended)], at.getTime());
}

/** A transaction of `work`'s, tried again whole on a deadlock or a serialization failure, ATTEMPTS times at most; any other failure as it came. */
async function inTransactionTried<T>(db: Database, work: (tx: Transaction) => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
        try {
            return await db.transaction(work);
        } catch (error) {
            const pg = postgresError(error);
            if (pg !== null && TRIED_AGAIN.has(pg.code) && attempt < ATTEMPTS) continue;
            throw error;
        }
    }
}

/**
 * Drizzle's rollback, thrown by `tx.rollback()` to end the transaction: no failure of the stage's. Told by its class, its name being its
 * parent's, DrizzleError (drizzle-orm 0.45.4, errors.js), so that a stage whose mark moved under it reads again rather than failing its
 * attempt (documentStageMarks.test.ts, between the stage's read and its transition).
 */
function isRollback(error: unknown): boolean {
    return error instanceof TransactionRollbackError;
}

/**
 * A page's success as its row's outcome, with the values its masker redacted past 1,024 bytes where there are any (SucceededOutcome,
 * redactedLarge): the count its seal holds, read in the UPDATE that drops the seal. The seal named by its column, the UPDATE's own row's,
 * since the index reads a table's symbol inside a template as an access it cannot resolve (tools/indexer/tables.ts).
 */
function countingRedacted(outcome: { readonly written: number; readonly unchanged?: 'older_version' | 'another_list' }): SQL<typeof ingestJobs.$inferInsert['outcome']> {
    const redacted = sql`COALESCE((sealed ->> 'redactedLarge')::pg_catalog.int4, 0)`;
    return sql`${JSON.stringify(outcome)}::pg_catalog.jsonb || CASE WHEN ${redacted} > 0 THEN pg_catalog.jsonb_build_object('redactedLarge', ${redacted}) ELSE '{}'::pg_catalog.jsonb END`;
}
