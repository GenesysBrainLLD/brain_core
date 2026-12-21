// The stores of the ingest by document, as the schema shapes them, on a
// database made from the delivered DDL: core.documents, core.passages, core.table_lines, core.written_as_one, the records' contract in
// core.memories and core.record_participants. Every row here is written by hand, so that what is held is what the schema itself admits or refuses, whoever
// the writer: the positive control; each constraint refusing by its own name, the row it refuses admitted with that one constraint dropped,
// a case for each clause of a CHECK and the CHECKs counted from the catalog; the net of a document's commit, each deferred key; a record's
// type version (memories_type_fk); the erasure mark; the erasure by project, by Space and by document; and a job's page or stage
// (core.ingest_jobs) and a derived write's provenance (core.tier3_namespaces). The nets a stage's commit holds are stageNets.test.ts's.
// A document's row at its first stage is checked at the commit against its passages (core.fingerprint_holds), and every row of a stage
// is written after its document's transition (core.written_in_a_transition), as plant() and replaceVersion() write them. Each project's
// catalog holds the base vocabulary (services/core/src/catalog/base-vocabulary.json). Needs a server (testing/scratchDatabase.ts).

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type postgres from 'postgres';
import { BASE_VOCABULARY } from '../catalog/typeContract.ts';
import { recordTypes, SESSION_KNOWN_BOUND } from '../schema/index.ts';
import { spaceKeyOf } from '../search/lexical.ts';
import { postgresError } from './postgresError.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { sourceFingerprint } from './testing/sourceFingerprint.ts';

let s: ScratchDatabase;
const OWNER = 'owner-stores';
const WRITER = 'writer-stores';
/** Two workspaces: a with two Spaces, b with one. */
const A = 'prj-stores-a';
const B = 'prj-stores-b';
const A1 = 'space-a1';
const A2 = 'space-a2';
const B1 = 'space-b1';
const DOC = `doc_${'d'.repeat(32)}`;
const OTHER_DOC = `doc_${'e'.repeat(32)}`;
/** An app's namespace and one of its keys, as a key's write names them: no row of either needed, no key of the queue's naming one. */
const APP_ROW_ID = `app_${'a'.repeat(24)}`;
const KEY_ROW_ID = `key_${'b'.repeat(24)}`;
/**
 * The fingerprints of two sources: the first version's, which its row is written with at its first stage before any passage of it, so
 * the fingerprint of none (core.fingerprint_holds holds a first stage to the passages it commits); and the second version's, of the one
 * passage its first stage writes (replaceVersion).
 */
const F1 = sourceFingerprint([]);
const F2 = sourceFingerprint([{ ordinal: 1, page: 1, isTable: false, text: 'The second version.' }]);
/** The namespaces of the writes the rows name: the page's, which masked the passages, and the brief's derived write, masked from it. */
const PAGE_NS = '5'.repeat(16);
const BRIEF_NS = '6'.repeat(16);
/** What a version's stage 3 wrote of its tables' lines: the one table of plant(), its two lines numbered, one recorded. */
const COVERAGE = { 1: { lines: 2, numbered: 2, recorded: 1 } };
/**
 * What the stage left of the version's records (core.documents.records_residue): two sections, one read, one saturated, a record refused,
 * and a type its schema step refused past the masker's bounds.
 */
const RESIDUE = { sections: 2, unread: 1, saturated: 1, beyondBound: 0, refused: 1, tooLong: 0, dropped: 0, typesAtBound: 0, typesRefused: { too_long: 1 } };
/** What the stage left of the version's brief (core.documents.brief_residue), from stage 2 on: nothing refused, nothing cut. */
const BRIEF_RESIDUE = { unread: 0, dropped: 0, tooLong: 0, bare: 0, cut: 0, said: 0 };
const memoryId = (c: string) => c.repeat(32);
const person = (c: string) => `[PERSON_${c.repeat(16)}]`;
const organization = (c: string) => `[ORGANIZATION_${c.repeat(16)}]`;
const amount = (c: string, counter: number) => `[AMOUNT_${c.repeat(16)}_${counter}]`;
const erasureKey = (c: string) => `ek1_${c.repeat(64)}`;
const pieceKey = (c: string) => `ec1_${c.repeat(64)}`;
const lookupKey = (c: string) => `ml1_${c.repeat(64)}`;
/** A passage naming person a, and the lookup pairs `pairs`: each a key, an anchor and a component, as the passage keeps them. */
const lookedUp = (q: Q, pairs: unknown) => passageRow({ text: `Met ${person('a')}.`, tags: [person('a')], mention_lookup: q.json(pairs as never) });
const pairOf = (anchor: string, over: Row = {}) => ({ key: lookupKey('a'), anchor, component: 'first', ...over });

before(async () => {
    s = await createScratchDatabase();
    await s.sql`INSERT INTO core.users (subject) VALUES (${OWNER})`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${A}, ${OWNER}, 'Stores a'), (${B}, ${OWNER}, 'Stores b')`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${A}, ${A1}, 'Space a1'), (${A}, ${A2}, 'Space a2'), (${B}, ${B1}, 'Space b1')`;
    for (const projectId of [A, B]) await s.db.insert(recordTypes).values(BASE_VOCABULARY.map((t) => ({ ...t, projectId })));
});
after(async () => { await s?.drop(); });

class RolledBack extends Error {}

/** Runs `body` in a transaction that is always rolled back, and hands back what it returned. */
async function rolledBack<T>(body: (tx: postgres.TransactionSql) => Promise<T>): Promise<T> {
    let out: T | undefined;
    await s.sql.begin(async (tx) => {
        out = await body(tx);
        throw new RolledBack();
    }).catch((error: unknown) => { if (!(error instanceof RolledBack)) throw error; });
    return out as T;
}

/** The SQLSTATE and the constraint a refused statement names, or null for one admitted. */
async function refusal(statement: PromiseLike<unknown>): Promise<{ code: string; constraint: string | null } | null> {
    try {
        await statement;
    } catch (error) {
        return postgresError(error) ?? { code: 'not Postgres\'s', constraint: String(error) };
    }
    return null;
}

type Q = postgres.Sql | postgres.TransactionSql;
type Row = Record<string, unknown>;

/** What a version a reader sees holds of its writing, and a document before its first stage holds none of (documents_provenance_chk). */
const WRITTEN: Row = { version_at: new Date('2026-11-30T09:00:00Z'), version_ticket: 1, speaker: 'person', source: 'document' };
/**
 * A writer's document in a Space at its first version, its first stage committed on the source F1 under the project's erasure mark 0:
 * its mark, [version, stage, mark], of its own version and stage, its coverage and residue at stage 3 and its brief's write with a brief, unless the
 * case names them.
 */
const documentRow = (over: Row = {}): Row => {
    const row: Row = {
        project_id: A, cluster_id: A1, document_id: DOC, owner_kind: 'subject', owner_id: WRITER, source_doc: `pdf_${'a'.repeat(16)}`,
        received_version: 1, version: 1, stage: 1, source_fingerprint: F1, ...over,
    };
    return {
        ...row,
        ...Object.fromEntries(Object.entries(WRITTEN).filter(([name]) => !(name in over)).map(([name, value]) => [name, row.stage === 0 ? null : value])),
        ...('erasure_mark' in over ? {} : { erasure_mark: row.stage === 0 ? null : [row.version, row.stage, 0] }),
        ...('coverage' in over ? {} : { coverage: row.stage === 3 ? COVERAGE : null }),
        ...('records_residue' in over ? {} : { records_residue: row.stage === 3 ? RESIDUE : null }),
        ...('brief_residue' in over ? {} : { brief_residue: (row.stage as number) >= 2 ? BRIEF_RESIDUE : null }),
        ...('brief_ns' in over ? {} : { brief_ns: row.brief === undefined || row.brief === null ? null : BRIEF_NS }),
    };
};
/** A passage of the document, named by the key of its document's Space, `space`. */
const passageRow = (over: Row = {}, space = A1): Row => ({
    project_id: A, document_id: DOC, version: 1, ordinal: 1, page: 1, text: 'The first passage.', is_table: false,
    space_key: spaceKeyOf(String(over.project_id ?? A), space), ...over,
});
const lineRow = (over: Row = {}): Row => ({
    project_id: A, document_id: DOC, table_no: 1, line_no: 1, page: 1, ordinal: 2, cells: ['Item', 'Amount'], ...over,
});
const formRow = (over: Row = {}): Row => ({ project_id: A, document_id: DOC, version: 1, long_form: organization('a'), short_form: 'ACME', ...over });
/** The namespace of the write of the records of family `prefix`, which each of them names (memories_tier3_ns_fk). */
const writeOf = (prefix: string) => prefix.repeat(16);
/**
 * A record of the document's first version, resting on its first passage, of the catalog's event at its first version, under its stage 3's
 * mark, naming family a's write.
 */
const recordRow = (over: Row = {}): Row => ({
    project_id: A, cluster_id: A1, memory_id: memoryId('a'), owner_kind: 'subject', owner_id: WRITER, memory_type: 'event', type_version: 1,
    document_id: DOC, document_version: 1, source_fingerprint: F1, passage_ordinal: 1, erasure_mark: 0, tier3_ns: writeOf('a'), ...over,
});
const participantRow = (over: Row = {}): Row => ({
    project_id: A, cluster_id: A1, memory_id: memoryId('a'), ordinal: 1, participant: person('a'), role: 'speaker', ...over,
});
/** The brief's derived write in the project's Space: masked from the page's write, its generating call named; a page's write names neither. */
const namespaceRow = (over: Row = {}): Row => ({
    project_id: A, ns: BRIEF_NS, owner_kind: 'family', cluster_id: A1, memory_id: memoryId('f'), masked_by: 'masker-test', sources: [PAGE_NS],
    generating_call: 'brief:prj-stores-a', ...over,
});
const pageWrite = namespaceRow({ ns: PAGE_NS, sources: [], generating_call: null });
/** The write of the records of family `prefix` in `project`'s Space `space`, of no source. */
const recordsWrite = (project = A, space = A1, prefix = 'a'): Row => namespaceRow({ project_id: project, ns: writeOf(prefix), cluster_id: space,
    memory_id: memoryId(prefix), sources: [], generating_call: null });
/** A job of the queue waiting for a worker: a page, the client's write, with its content and the registry's part, as the route enqueues it. */
const pageJob = (over: Row = {}): Row => ({
    job_id: `job_${'1'.repeat(32)}`, project_id: A, cluster_id: A1, memory_id: memoryId('f'), actor_kind: 'subject', actor_id: WRITER,
    owner_kind: 'subject', owner_id: WRITER, idempotency_key_digest: 'd'.repeat(64), request_fingerprint: 'e'.repeat(64),
    project_incarnation_id: '00000000-0000-4000-8000-000000000001', request: { source: {} }, type_map: {}, sealed: {}, tier3_ns: PAGE_NS,
    state: 'queued', available_at: new Date('2026-11-16T00:00:00Z'),
    // A page of a document has its receipt's ticket; one of none, and a stage, none (ingest_jobs_receipt_ticket_chk).
    receipt_ticket: (over.kind ?? 'page') === 'page' && over.document_id !== undefined && over.document_id !== null ? 1 : null, ...over,
});
/** A page's job finished, its content and the registry's part dropped with it. */
const finishedPage = (over: Row = {}): Row => pageJob({ state: 'succeeded', attempts: 1, finished_at: new Date('2026-11-16T00:01:00Z'),
    outcome: {}, request: null, type_map: null, sealed: null, tier3_ns: null, ...over });
/** A stage of the document's first version waiting for a worker: no content, no registry's part, no mark. */
const stageJob = (over: Row = {}): Row => pageJob({ kind: 'stage', document_id: DOC, document_version: 1, stage: 1, request: null, type_map: null,
    sealed: null, tier3_ns: null, receipt_ticket: (over.stage ?? 1) === 1 ? 1 : null, ...over });

const insertDocument = (q: Q, row: Row) => q`INSERT INTO core.documents ${q(row)}`;
const insertPassage = (q: Q, row: Row) => q`INSERT INTO core.passages ${q(row)}`;
const insertLine = (q: Q, row: Row) => q`INSERT INTO core.table_lines ${q(row)}`;
const insertForm = (q: Q, row: Row) => q`INSERT INTO core.written_as_one ${q(row)}`;
const insertRecord = (q: Q, row: Row) => q`INSERT INTO core.memories ${q(row)}`;
const insertParticipant = (q: Q, row: Row) => q`INSERT INTO core.record_participants ${q(row)}`;
const insertNamespace = (q: Q, row: Row) => q`INSERT INTO core.tier3_namespaces ${q(row)}`;
const insertJob = (q: Q, row: Row) => q`INSERT INTO core.ingest_jobs ${q(row)}`;

/**
 * A document of `project` in `space`, at its first version's third stage, with a row in every store: a passage of text and a passage that
 * is a table with two lines, a form it writes as one, a record resting on the first passage, naming its family's write, and two
 * participants of the record.
 */
async function plant(q: Q, project: string, space: string, document = DOC, prefix = 'a'): Promise<void> {
    await insertDocument(q, documentRow({ project_id: project, cluster_id: space, document_id: document, source_doc: `pdf_${prefix.repeat(16)}`, stage: 3,
        records_mark: 0 }));
    await insertPassage(q, passageRow({ project_id: project, document_id: document }, space));
    await insertPassage(q, passageRow({ project_id: project, document_id: document, ordinal: 2, text: 'Item | Amount', is_table: true }, space));
    await insertLine(q, lineRow({ project_id: project, document_id: document }));
    await insertLine(q, lineRow({ project_id: project, document_id: document, line_no: 2, cells: ['Rent', amount('a', 1)] }));
    await insertForm(q, formRow({ project_id: project, document_id: document }));
    await insertNamespace(q, recordsWrite(project, space, prefix));
    await insertRecord(q, recordRow({ project_id: project, cluster_id: space, document_id: document, memory_id: memoryId(prefix), tier3_ns: writeOf(prefix) }));
    await insertParticipant(q, participantRow({ project_id: project, cluster_id: space, memory_id: memoryId(prefix) }));
    await insertParticipant(q, participantRow({ project_id: project, cluster_id: space, memory_id: memoryId(prefix), ordinal: 2, participant: organization('a'),
        role: 'host' }));
}

/** How many rows of each store `project` holds, by store. */
async function counts(q: Q, project: string): Promise<Record<string, number>> {
    const [row] = await q<Record<string, string>[]>`SELECT
        (SELECT count(*) FROM core.documents WHERE project_id = ${project}) AS documents,
        (SELECT count(*) FROM core.passages WHERE project_id = ${project}) AS passages,
        (SELECT count(*) FROM core.table_lines WHERE project_id = ${project}) AS table_lines,
        (SELECT count(*) FROM core.written_as_one WHERE project_id = ${project}) AS written_as_one,
        (SELECT count(*) FROM core.memories WHERE project_id = ${project}) AS records,
        (SELECT count(*) FROM core.record_participants WHERE project_id = ${project}) AS participants`;
    return Object.fromEntries(Object.entries(row).map(([k, v]) => [k, Number(v)]));
}
const ALL = { documents: 1, passages: 2, table_lines: 2, written_as_one: 1, records: 1, participants: 2 };
const NONE = { documents: 0, passages: 0, table_lines: 0, written_as_one: 0, records: 0, participants: 0 };

// ------------------------------------------------------------------------------------------------ the positive control

// @lesson -- red with what a record asserts by default another word of the list (ddl.sql, `asserts`'s DEFAULT): the plant's record, written
// with no mark, reads back as a change; red with a mark's null value refused (memories_mark_chk, its value's type): a correction naming a
// field whose wrong value the text names nowhere is refused, as an end's fields would be.
test('the positive control: a document at its first version, a row in every store, every column of the record\'s contract, read back', async () => {
    const read = await rolledBack(async (tx) => {
        await plant(tx, A, A1);
        // A correction beside the plant's record, one wrong value a text and the other none, in a savepoint of its own: a refusal is read back.
        const corrected = await refusal(tx.savepoint((sp) => insertRecord(sp, recordRow({ memory_id: memoryId('b'), asserts: 'corrects',
            mark_fields: sp.json({ name: 'the meeting of May', date: null }) }))));
        // The page's write the passages were masked in, and the brief's derived write, masked from it.
        await insertNamespace(tx, pageWrite);
        await insertNamespace(tx, namespaceRow());
        await tx`UPDATE core.documents SET document_period = '[2021-04-01,2022-03-31]', document_period_label = 'the year ended 31 March 2022',
            brief = ${tx.json({ title: 'A report', kind: 'annual report', parties: [{ tag: organization('a'), role: 'issuer' }] })}, brief_ns = ${BRIEF_NS},
            tags = ${[organization('a')]}, value_subjects = ${tx.json({ [amount('a', 1)]: 'nobody' })}, brief_residue = ${tx.json({ ...BRIEF_RESIDUE, bare: 1, cut: 2 })}
            WHERE project_id = ${A} AND document_id = ${DOC}`;
        await tx`UPDATE core.passages SET tier3_ns = ${PAGE_NS} WHERE project_id = ${A} AND document_id = ${DOC}`;
        await tx`UPDATE core.passages SET tags = ${[person('a'), organization('a')]}, erasure_keys = ${[erasureKey('a')]},
            piece_keys = ${[pieceKey('a'), pieceKey('b')]}, value_subjects = ${tx.json({ [amount('a', 1)]: [person('a'), erasureKey('a')], [amount('a', 2)]: 'unowned' })}
            WHERE project_id = ${A} AND document_id = ${DOC} AND ordinal = 1`;
        await tx`UPDATE core.memories SET type_version = 1, evidence = 'first passage', evidence_span = '[4,17)',
            event_period = '[2021-06-01,2021-06-01]', event_period_label = '1 June 2021', unit_key = ${tx.json(['event', [person('a')], { name: 'the meeting' }])},
            value_subjects = ${tx.json({})}, tags = ${[person('a'), organization('a')]}, erasure_keys = ${[erasureKey('a')]}, piece_keys = ${[pieceKey('a')]}
            WHERE project_id = ${A} AND memory_id = ${memoryId('a')}`;
        await tx`UPDATE core.record_participants SET role_period = '[2019-01-01,)', role_period_label = 'since 2019'
            WHERE project_id = ${A} AND participant = ${person('a')}`;
        await tx`SET CONSTRAINTS ALL IMMEDIATE`;
        const [document] = await tx`SELECT version, stage, document_period::text AS period, brief -> 'title' AS title, tags, brief_ns, coverage, brief_residue
            FROM core.documents WHERE project_id = ${A}`;
        const passages = await tx`SELECT ordinal, is_table, cardinality(piece_keys) AS pieces, value_subjects ->> ${amount('a', 2)} AS second, tier3_ns
            FROM core.passages WHERE project_id = ${A} ORDER BY ordinal`;
        const lines = await tx`SELECT line_no, cells FROM core.table_lines WHERE project_id = ${A} ORDER BY line_no`;
        const [record] = await tx`SELECT event_period::text AS period, evidence_span::text AS span, unit_key -> 2 AS fields, tags FROM core.memories
            WHERE project_id = ${A} AND memory_id = ${memoryId('a')}`;
        const participants = await tx`SELECT participant, role, role_period::text AS period FROM core.record_participants WHERE project_id = ${A} ORDER BY role`;
        const writes = await tx`SELECT ns, sources, generating_call FROM core.tier3_namespaces WHERE project_id = ${A} ORDER BY ns`;
        const marks = await tx`SELECT memory_id, asserts, mark_fields FROM core.memories WHERE project_id = ${A} ORDER BY memory_id`;
        return { document, passages: [...passages], lines: [...lines], record, participants: [...participants], writes: [...writes], corrected, marks: [...marks] };
    });
    assert.deepEqual([read.corrected, read.marks], [null, [{ memory_id: memoryId('a'), asserts: 'states', mark_fields: null },
        { memory_id: memoryId('b'), asserts: 'corrects', mark_fields: { name: 'the meeting of May', date: null } }]], 'each record\'s mark, the plant\'s the default');
    assert.deepEqual(read.document, { version: 1, stage: 3, period: '[2021-04-01,2022-04-01)', title: 'A report', tags: [organization('a')], brief_ns: BRIEF_NS,
        coverage: COVERAGE, brief_residue: { ...BRIEF_RESIDUE, bare: 1, cut: 2 } });
    assert.deepEqual(read.passages, [{ ordinal: 1, is_table: false, pieces: 2, second: 'unowned', tier3_ns: PAGE_NS },
        { ordinal: 2, is_table: true, pieces: 0, second: null, tier3_ns: PAGE_NS }]);
    assert.deepEqual(read.writes, [{ ns: PAGE_NS, sources: [], generating_call: null }, { ns: BRIEF_NS, sources: [PAGE_NS], generating_call: 'brief:prj-stores-a' },
        { ns: writeOf('a'), sources: [], generating_call: null }]);
    assert.deepEqual(read.lines, [{ line_no: 1, cells: ['Item', 'Amount'] }, { line_no: 2, cells: ['Rent', amount('a', 1)] }]);
    assert.deepEqual(read.record, { period: '[2021-06-01,2021-06-02)', span: '[4,17)', fields: { name: 'the meeting' }, tags: [person('a'), organization('a')] });
    assert.deepEqual(read.participants, [
        { participant: organization('a'), role: 'host', period: null },
        { participant: person('a'), role: 'speaker', period: '[2019-01-01,)' },
    ]);
});

// ------------------------------------------------------------------------------------------------ each constraint, by its name

type Case = {
    readonly name: string;
    readonly constraint: string;
    readonly table: string;
    /** Writes, in the case's transaction, the rows the refused row needs, then the row itself. */
    readonly write: (q: Q) => Promise<unknown>;
};

const tooLong = 'x'.repeat(201);
/** A document at its brief's stage, which the brief's period, handles and attribution need. */
const briefed = (q: Q, over: Row = {}): Row => documentRow({ stage: 2, brief: q.json({ title: 'A report' }), ...over });
/** A memory said, the one row whose day its zone moves (core-hierarchy.ts, stated_day). */
const SAID_MEMORY: Row = { source_doc: `mem_${'a'.repeat(32)}`, source: 'said' };
/** A record of no document, so of no version of the catalog (memories_type_version_chk): what no write makes, a suite's alone. */
const ofNoDocument = { document_id: null, document_version: null, source_fingerprint: null, passage_ordinal: null, erasure_mark: null, type_version: null };
/** Each case's row breaks one clause of its constraint and no other constraint, so that a clause taken out of a CHECK lets a case's row
 * through, red here. A row another clause refuses as well holds neither: a clause of a type has a row of another type that the clauses
 * after it would admit -- a brief that is a string, a unit key's participants a string a list of the record's handles contains --, and each
 * list of handles a set by a handle twice. Where a key the CHECK repeats would refuse the row with the CHECK dropped -- a record's document
 * id or passage not of their form, a line's passage at 0 --, the key holds the clause, and it has no case. */
const CASES: Case[] = [
    // core.documents
    { name: 'a document id not of the core\'s form', constraint: 'documents_document_id_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ document_id: 'doc_123' })) },
    // A typed write's records in flight on a memory's document alone, its stages 1 and 2: a PDF's document holds none.
    { name: 'a typed write\'s records on a PDF\'s document', constraint: 'documents_typed_records_chk', table: 'documents',
        write: (q) => insertDocument(q, documentRow({ typed_records: q.json({ type: { id: `typ_${'a'.repeat(24)}`, version: 1 }, records: [], at: [] }) })) },
    // Its stage 3 writes the records and clears them: a memory's document past it holds none; and they are one object, its type and its records.
    { name: 'a typed write\'s records past its stage 2', constraint: 'documents_typed_records_chk', table: 'documents',
        write: (q) => insertDocument(q, documentRow({ ...SAID_MEMORY, stage: 3, records_mark: 0, brief: q.json({ title: 'A report' }),
            typed_records: q.json({ type: { id: `typ_${'a'.repeat(24)}`, version: 1 }, records: [], at: [] }) })) },
    { name: 'a typed write\'s records that are no object', constraint: 'documents_typed_records_chk', table: 'documents',
        write: (q) => insertDocument(q, documentRow({ ...SAID_MEMORY, typed_records: q.json([]) })) },
    { name: 'a typed write\'s records before its first stage', constraint: 'documents_typed_records_chk', table: 'documents',
        write: (q) => insertDocument(q, documentRow({ source_doc: SAID_MEMORY.source_doc, version: 0, stage: 0, source_fingerprint: null, erasure_mark: null,
            typed_records: q.json({ type: { id: `typ_${'a'.repeat(24)}`, version: 1 }, records: [], at: [] }) })) },
    { name: 'a client\'s id that is no PDF document\'s', constraint: 'documents_source_doc_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ source_doc: 'report.pdf' })) },
    // The receipt's forms of a document of one page (maskedIngest.ts, documentOf): a memory's id, an item's digest.
    { name: 'a memory\'s document of no memory id', constraint: 'documents_source_doc_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ source_doc: `mem_${'a'.repeat(31)}` })) },
    { name: 'an item\'s document of no digest', constraint: 'documents_source_doc_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ source_doc: `itm_${'A'.repeat(32)}` })) },
    // The receipt's order of admission, on the document's row.
    { name: 'no page admitted', constraint: 'documents_admission_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ admitted_order: 0 })) },
    { name: 'a received ticket 0', constraint: 'documents_received_ticket_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ received_ticket: 0 })) },
    // A version a reader sees holds its receipt, its instant with its ticket, and its writing, of the lists, a host's digest; a document
    // before its first stage none of them.
    { name: 'a receipt\'s instant with no ticket', constraint: 'documents_version_at_chk', table: 'documents',
        write: (q) => insertDocument(q, documentRow({ version_at: new Date('2026-11-16T00:00:00Z'), version_ticket: null })) },
    { name: 'a version a reader sees with no receipt', constraint: 'documents_version_at_chk', table: 'documents',
        write: (q) => insertDocument(q, documentRow({ version_at: null, version_ticket: null })) },
    { name: 'a version a reader sees with no speaker', constraint: 'documents_provenance_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ speaker: null })) },
    { name: 'a version a reader sees with no source', constraint: 'documents_provenance_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ source: null })) },
    { name: 'a writing before a first stage', constraint: 'documents_provenance_chk', table: 'documents',
        write: (q) => insertDocument(q, documentRow({ version: 0, stage: 0, source_fingerprint: null, erasure_mark: null, speaker: 'person' })) },
    { name: 'a host before a first stage', constraint: 'documents_provenance_chk', table: 'documents',
        write: (q) => insertDocument(q, documentRow({ version: 0, stage: 0, source_fingerprint: null, erasure_mark: null, host: 'a'.repeat(64) })) },
    { name: 'a receipt\'s ticket 0', constraint: 'documents_version_at_chk', table: 'documents',
        write: (q) => insertDocument(q, documentRow({ version_at: new Date('2026-11-16T00:00:00Z'), version_ticket: 0 })) },
    { name: 'a receipt of no version a reader sees', constraint: 'documents_version_at_chk', table: 'documents',
        write: (q) => insertDocument(q, documentRow({ version: 0, stage: 0, source_fingerprint: null, erasure_mark: null, version_at: new Date('2026-11-16T00:00:00Z'), version_ticket: 1 })) },
    { name: 'a speaker of no list', constraint: 'documents_provenance_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ speaker: 'robot' })) },
    { name: 'a source of no list', constraint: 'documents_provenance_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ source: 'upload' })) },
    { name: 'a host of no digest\'s form', constraint: 'documents_provenance_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ host: 'a'.repeat(63) })) },
    // A speaker's zone within the offsets in use, kept by a memory said that is no copy alone, the one row whose day it moves.
    { name: 'a zone past UTC+14', constraint: 'documents_provenance_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ ...SAID_MEMORY, zone: 841 })) },
    { name: 'a zone past UTC-12', constraint: 'documents_provenance_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ ...SAID_MEMORY, zone: -721 })) },
    { name: 'a zone before a first stage', constraint: 'documents_provenance_chk', table: 'documents',
        write: (q) => insertDocument(q, documentRow({ version: 0, stage: 0, source_fingerprint: null, erasure_mark: null, zone: 540 })) },
    { name: 'a memory\'s zone before a first stage', constraint: 'documents_provenance_chk', table: 'documents',
        write: (q) => insertDocument(q, documentRow({ source_doc: SAID_MEMORY.source_doc, version: 0, stage: 0, source_fingerprint: null, erasure_mark: null, zone: 540 })) },
    { name: 'a document\'s zone', constraint: 'documents_provenance_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ zone: 540 })) },
    { name: 'a page declared said with a zone', constraint: 'documents_provenance_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ source: 'said', zone: 540 })) },
    { name: 'a memory declared a document with a zone', constraint: 'documents_provenance_chk', table: 'documents',
        write: (q) => insertDocument(q, documentRow({ ...SAID_MEMORY, source: 'document', zone: 540 })) },
    { name: 'a copy\'s zone', constraint: 'documents_provenance_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ ...SAID_MEMORY, copied: true, zone: 540 })) },
    // A mandate from a first stage on, and a subject's namespace's alone.
    { name: 'a mandate before a first stage', constraint: 'documents_administered_chk', table: 'documents',
        write: (q) => insertDocument(q, documentRow({ stage: 0, version: 0, source_fingerprint: null, administered: true })) },
    { name: 'an app\'s document of a mandate', constraint: 'documents_administered_chk', table: 'documents',
        write: (q) => insertDocument(q, documentRow({ owner_kind: 'app', owner_id: APP_ROW_ID, administered: true })) },
    { name: 'a copy that is no memory\'s', constraint: 'documents_copied_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ copied: true })) },
    // The key that wrote a version a reader sees, by its lineage's form, on an app's namespace or its end user's.
    { name: 'a writer\'s key before a first stage', constraint: 'documents_writer_key_chk', table: 'documents',
        write: (q) => insertDocument(q, documentRow({ owner_kind: 'app', owner_id: APP_ROW_ID, stage: 0, version: 0, source_fingerprint: null, writer_key: KEY_ROW_ID })) },
    { name: 'a subject\'s document of a writer\'s key', constraint: 'documents_writer_key_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ writer_key: KEY_ROW_ID })) },
    { name: 'a writer\'s key of no key\'s form', constraint: 'documents_writer_key_chk', table: 'documents',
        write: (q) => insertDocument(q, documentRow({ owner_kind: 'app', owner_id: APP_ROW_ID, writer_key: 'key_123' })) },
    // The memory a memory's version replaces: named whole or not at all, from a first stage on, another document's id, a version from 1, a reason of the list.
    ...([
        ['a replaced memory with no version', { replaces_version: null }], ['a replaced version with no memory', { replaces_document: null, replaces_because: null }],
        ['a replaced memory with no reason', { replaces_because: null }], ['a reason with no memory replaced', { replaces_document: null, replaces_version: null }],
        ['a replacement before a first stage', { stage: 0, version: 0, source_fingerprint: null }], ['a document no memory replacing one', { source_doc: `pdf_${'a'.repeat(16)}` }],
        ['a replaced memory of no id\'s form', { replaces_document: 'doc_123' }], ['a memory replacing itself', { replaces_document: DOC }],
        ['a replaced version 0', { replaces_version: 0 }], ['a reason of no list', { replaces_because: 'outdated' }],
    ] as const).map(([name, over]) => ({ name, constraint: 'documents_replaces_chk', table: 'documents',
        write: (q: Q) => insertDocument(q, documentRow({ source_doc: `mem_${'b'.repeat(32)}`, replaces_document: OTHER_DOC, replaces_version: 1, replaces_because: 'changed', ...over })) })),
    // The document's session: its id of its form, its names a set of identities' ids within the bound.
    { name: 'a session id in capitals', constraint: 'documents_session_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ session_id: 'A'.repeat(32) })) },
    { name: 'a session id one digit short', constraint: 'documents_session_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ session_id: 'a'.repeat(31) })) },
    { name: 'a session\'s name of 15 hex', constraint: 'documents_session_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ session_known: ['a'.repeat(15)] })) },
    { name: 'a session\'s name twice', constraint: 'documents_session_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ session_known: ['a'.repeat(16), 'a'.repeat(16)] })) },
    { name: 'a session past its bound', constraint: 'documents_session_chk', table: 'documents',
        write: (q) => insertDocument(q, documentRow({ session_known: Array.from({ length: SESSION_KNOWN_BOUND + 1 }, (_, i) => i.toString(16).padStart(16, '0')) })) },
    { name: 'a version open with no page left', constraint: 'documents_admission_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ open_version: 'b'.repeat(32), open_pages: 0 })) },
    { name: 'pages left of no version open', constraint: 'documents_admission_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ open_pages: 1 })) },
    { name: 'pages left below 0', constraint: 'documents_admission_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ open_pages: -1 })) },
    { name: 'an open version of no version\'s id', constraint: 'documents_admission_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ open_version: 'B'.repeat(32), open_pages: 1 })) },
    { name: 'a version open on a memory\'s document', constraint: 'documents_admission_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ source_doc: `mem_${'a'.repeat(32)}`, open_version: 'b'.repeat(32), open_pages: 1 })) },
    { name: 'a document never received', constraint: 'documents_version_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ received_version: 0, version: 0, stage: 0, source_fingerprint: null, erasure_mark: null })) },
    { name: 'a version seen that was never received', constraint: 'documents_version_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ version: 2 })) },
    { name: 'a version below 0', constraint: 'documents_version_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ version: -1 })) },
    { name: 'a stage with no version', constraint: 'documents_version_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ version: 0 })) },
    { name: 'a version with no stage', constraint: 'documents_version_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 0, source_fingerprint: null, erasure_mark: null })) },
    { name: 'a stage past the third', constraint: 'documents_version_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 4 })) },
    { name: 'a stage below 0', constraint: 'documents_version_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: -1 })) },
    { name: 'a first stage with no fingerprint', constraint: 'documents_fingerprint_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ source_fingerprint: null })) },
    { name: 'a fingerprint before any stage', constraint: 'documents_fingerprint_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ version: 0, stage: 0, erasure_mark: null })) },
    // The erasure mark a stage names, and its records'.
    { name: 'a first stage that names no erasure mark', constraint: 'documents_marks_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ erasure_mark: null })) },
    { name: 'an erasure mark before any stage', constraint: 'documents_marks_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ version: 0, stage: 0, source_fingerprint: null, erasure_mark: [0, 0, 0] })) },
    { name: 'a category its masking left in clear that is none', constraint: 'documents_masked_off_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ masked_off: ['town'] })) },
    { name: 'a version withheld before any stage', constraint: 'documents_withheld_chk', table: 'documents',
        write: (q) => insertDocument(q, documentRow({ version: 0, stage: 0, source_fingerprint: null, erasure_mark: null, speaker: null, source: null, version_at: null, version_ticket: null, withheld_at: new Date('2026-12-15T00:00:00Z') })) },
    { name: 'an erasure mark below 0', constraint: 'documents_marks_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ erasure_mark: [1, 1, -1] })) },
    // A transition that names no mark keeps the last transition's, of another stage or another version.
    { name: 'an erasure mark of another stage', constraint: 'documents_marks_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 2, erasure_mark: [1, 1, 0] })) },
    { name: 'an erasure mark of another version', constraint: 'documents_marks_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ erasure_mark: [2, 1, 0] })) },
    { name: 'an erasure mark of two numbers', constraint: 'documents_marks_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ erasure_mark: [1, 1] })) },
    { name: 'an erasure mark of four numbers', constraint: 'documents_marks_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ erasure_mark: [1, 1, 0, 0] })) },
    { name: 'the records\' mark before the third stage', constraint: 'documents_marks_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 2, records_mark: 0 })) },
    { name: 'a third stage with no records\' mark', constraint: 'documents_marks_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 3 })) },
    { name: 'the records\' mark other than the third stage\'s', constraint: 'documents_marks_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 3, records_mark: 1 })) },
    { name: 'a fingerprint in capitals', constraint: 'documents_fingerprint_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ source_fingerprint: 'A'.repeat(64) })) },
    { name: 'a brief before its stage', constraint: 'documents_brief_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ brief: q.json({ title: 'A report' }) })) },
    { name: 'a brief with a key no brief has', constraint: 'documents_brief_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { brief: q.json({ title: 'A report', author: 'someone' }) })) },
    { name: 'a brief that is a list', constraint: 'documents_brief_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { brief: q.json(['A report']) })) },
    // A list less the brief's keys is a list, never '{}': the brief's type is held by a scalar, which the keys' difference raises on, so the
    // CHECK asks the type first, in a CASE, which no order of evaluation changes.
    { name: 'a brief that is a string', constraint: 'documents_brief_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { brief: q.json('A report') })) },
    { name: 'a period with no brief', constraint: 'documents_brief_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ document_period: '[2021-01-01,2021-12-31]', document_period_label: 'the year 2021' })) },
    { name: 'a day of issue with no brief', constraint: 'documents_brief_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ issued: '2022-05-03' })) },
    { name: 'a tag with no brief', constraint: 'documents_brief_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ tags: [organization('a')] })) },
    { name: 'an erasure key with no brief', constraint: 'documents_brief_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ erasure_keys: [erasureKey('a')] })) },
    { name: 'a piece\'s key with no brief', constraint: 'documents_brief_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ piece_keys: [pieceKey('a')] })) },
    { name: 'an attribution with no brief', constraint: 'documents_brief_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ value_subjects: q.json({ [amount('a', 1)]: 'nobody' }) })) },
    { name: 'a personal mark with no brief', constraint: 'documents_brief_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ personal_tags: [amount('a', 1)] })) },
    { name: 'a period\'s label with no period', constraint: 'documents_period_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { document_period_label: '2022' })) },
    { name: 'a period that is empty', constraint: 'documents_period_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { document_period: 'empty', document_period_label: 'none' })) },
    { name: 'a period from minus infinity', constraint: 'documents_period_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { document_period: '[-infinity,2022-12-31]', document_period_label: 'until 2022' })) },
    { name: 'a period to infinity', constraint: 'documents_period_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { document_period: '[2022-01-01,infinity)', document_period_label: 'from 2022' })) },
    { name: 'a period\'s label of no characters', constraint: 'documents_period_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { document_period: '[2022-01-01,2022-12-31]', document_period_label: '' })) },
    { name: 'a period\'s label of 201 characters', constraint: 'documents_period_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { document_period: '[2022-01-01,2022-12-31]', document_period_label: tooLong })) },
    { name: 'a value\'s tag among the tags', constraint: 'documents_handles_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { tags: [amount('a', 1)] })) },
    { name: 'a tag twice', constraint: 'documents_handles_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { tags: [person('a'), person('a')] })) },
    { name: 'a lookup key among the erasure keys', constraint: 'documents_handles_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { erasure_keys: [`ml1_${'a'.repeat(64)}`] })) },
    { name: 'a piece\'s key among the erasure keys', constraint: 'documents_handles_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { erasure_keys: [pieceKey('a')] })) },
    { name: 'an erasure key of 63 hex', constraint: 'documents_handles_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { erasure_keys: [`ek1_${'a'.repeat(63)}`] })) },
    { name: 'an erasure key twice', constraint: 'documents_handles_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { erasure_keys: [erasureKey('a'), erasureKey('a')] })) },
    { name: 'an erasure key among the pieces\' keys', constraint: 'documents_handles_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { piece_keys: [erasureKey('a')] })) },
    { name: 'a piece\'s key twice', constraint: 'documents_handles_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { piece_keys: [pieceKey('a'), pieceKey('a')] })) },
    { name: 'a value attributed to someone', constraint: 'documents_value_subjects_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { value_subjects: q.json({ [amount('a', 1)]: 'someone' }) })) },
    // The brief's values marked a person's, each a Tier 3 tag once, as a passage's are.
    { name: 'a person\'s tag among the brief\'s personal marks', constraint: 'documents_personal_tags_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { personal_tags: [person('a')] })) },
    { name: 'a brief\'s personal mark of counter 0', constraint: 'documents_personal_tags_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { personal_tags: [`[DOB_${'a'.repeat(16)}_0]`] })) },
    { name: 'a brief\'s personal mark twice', constraint: 'documents_personal_tags_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { personal_tags: [amount('a', 1), amount('a', 1)] })) },
    { name: 'a value\'s subject the brief\'s handles leave out', constraint: 'documents_value_subjects_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { tags: [person('a')], value_subjects: q.json({ [amount('a', 1)]: [person('b')] }) })) },
    { name: 'a writer of a kind no namespace has', constraint: 'documents_owner_kind_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ owner_kind: 'robot' })) },
    { name: 'an app\'s writer with no app\'s id', constraint: 'documents_owner_id_format_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ owner_kind: 'app', owner_id: 'not-an-app' })) },
    { name: 'an app\'s end user with no app\'s id', constraint: 'documents_owner_id_format_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ owner_kind: 'app_end_user', owner_id: 'not-an-app/end-user' })) },
    // The brief's derived write, named with the brief.
    { name: 'a brief that names no write', constraint: 'documents_brief_ns_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { brief_ns: null })) },
    { name: 'a write named with no brief', constraint: 'documents_brief_ns_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ brief_ns: BRIEF_NS })) },
    { name: 'a brief\'s write of 17 hex', constraint: 'documents_brief_ns_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { brief_ns: '6'.repeat(17) })) },
    { name: 'a brief\'s write in capitals', constraint: 'documents_brief_ns_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { brief_ns: 'A'.repeat(16) })) },
    // The rows' coverage, with stage 3 and only then: each rule of its shape, a CASE's branch each.
    { name: 'a third stage with no coverage', constraint: 'documents_coverage_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 3, records_mark: 0, coverage: null })) },
    { name: 'a coverage before the third stage', constraint: 'documents_coverage_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 2, coverage: COVERAGE })) },
    { name: 'a coverage that is a list', constraint: 'documents_coverage_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 3, records_mark: 0, coverage: q.json([]) })) },
    { name: 'a coverage keyed by no table\'s number', constraint: 'documents_coverage_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 3, records_mark: 0, coverage: q.json({ 0: { lines: 0, numbered: 0, recorded: 0 } }) })) },
    { name: 'a table\'s number past an integer', constraint: 'documents_coverage_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 3, records_mark: 0, coverage: q.json({ 2147483648: { lines: 0, numbered: 0, recorded: 0 } }) })) },
    { name: 'a table\'s coverage that is no object', constraint: 'documents_coverage_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 3, records_mark: 0, coverage: q.json({ 1: 2 }) })) },
    { name: 'a count of another name', constraint: 'documents_coverage_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 3, records_mark: 0, coverage: q.json({ 1: { lines: 2, numbered: 2, recorded: 1, rows: 2 } }) })) },
    { name: 'a count that is no number', constraint: 'documents_coverage_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 3, records_mark: 0, coverage: q.json({ 1: { lines: '2', numbered: 2, recorded: 1 } }) })) },
    { name: 'a count that is no integer', constraint: 'documents_coverage_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 3, records_mark: 0, coverage: q.json({ 1: { lines: 2.5, numbered: 2, recorded: 1 } }) })) },
    { name: 'a count below 0', constraint: 'documents_coverage_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 3, records_mark: 0, coverage: q.json({ 1: { lines: 2, numbered: -1, recorded: 1 } }) })) },
    { name: 'a count past an integer', constraint: 'documents_coverage_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 3, records_mark: 0, coverage: q.json({ 1: { lines: 2147483648, numbered: 2, recorded: 1 } }) })) },
    { name: 'a count left out', constraint: 'documents_coverage_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 3, records_mark: 0, coverage: q.json({ 1: { lines: 2, numbered: 2 } }) })) },
    { name: 'more lines recorded than the table has', constraint: 'documents_coverage_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 3, records_mark: 0, coverage: q.json({ 1: { lines: 2, numbered: 2, recorded: 3 } }) })) },
    { name: 'more lines numbered than the table has', constraint: 'documents_coverage_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 3, records_mark: 0, coverage: q.json({ 1: { lines: 2, numbered: 3, recorded: 1 } }) })) },
    // The records' residue, with stage 3 and only then (stageThree.ts, RecordsResidue): each rule of its shape, a CASE's branch each.
    { name: 'a third stage with no residue', constraint: 'documents_records_residue_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 3, records_mark: 0, records_residue: null })) },
    { name: 'a residue before the third stage', constraint: 'documents_records_residue_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 2, records_residue: q.json(RESIDUE) })) },
    { name: 'a residue that is a list', constraint: 'documents_records_residue_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 3, records_mark: 0, records_residue: q.json([]) })) },
    { name: 'a residue with a count left out', constraint: 'documents_records_residue_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 3, records_mark: 0, records_residue: q.json({ ...RESIDUE, dropped: undefined }) })) },
    { name: 'a residue with a count of another name', constraint: 'documents_records_residue_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 3, records_mark: 0, records_residue: q.json({ ...RESIDUE, kept: 2 }) })) },
    { name: 'a residue\'s count that is no number', constraint: 'documents_records_residue_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 3, records_mark: 0, records_residue: q.json({ ...RESIDUE, refused: '1' }) })) },
    { name: 'a residue\'s count that is no integer', constraint: 'documents_records_residue_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 3, records_mark: 0, records_residue: q.json({ ...RESIDUE, tooLong: 1.5 }) })) },
    { name: 'a residue\'s count below 0', constraint: 'documents_records_residue_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 3, records_mark: 0, records_residue: q.json({ ...RESIDUE, dropped: -1 }) })) },
    { name: 'a residue\'s count past an integer', constraint: 'documents_records_residue_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 3, records_mark: 0, records_residue: q.json({ ...RESIDUE, beyondBound: 2147483648 }) })) },
    { name: 'more sections unread than the version has', constraint: 'documents_records_residue_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 3, records_mark: 0, records_residue: q.json({ ...RESIDUE, unread: 3 }) })) },
    { name: 'more sections saturated than the stage read', constraint: 'documents_records_residue_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 3, records_mark: 0, records_residue: q.json({ ...RESIDUE, saturated: 2 }) })) },
    { name: 'a writer\'s bound marked past one', constraint: 'documents_records_residue_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 3, records_mark: 0, records_residue: q.json({ ...RESIDUE, typesAtBound: 2 }) })) },
    // Its schema step's refusals, by why: an object of counts from 1 under the closed list's names alone.
    { name: 'a residue with no types refused', constraint: 'documents_records_residue_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 3, records_mark: 0, records_residue: q.json({ ...RESIDUE, typesRefused: undefined }) })) },
    { name: 'types refused as a list', constraint: 'documents_records_residue_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 3, records_mark: 0, records_residue: q.json({ ...RESIDUE, typesRefused: ['too_long'] }) })) },
    { name: 'a type refused by no refusal\'s name', constraint: 'documents_records_residue_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 3, records_mark: 0, records_residue: q.json({ ...RESIDUE, typesRefused: { test_too_wide: 1 } }) })) },
    { name: 'a refusal\'s count that is no number', constraint: 'documents_records_residue_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 3, records_mark: 0, records_residue: q.json({ ...RESIDUE, typesRefused: { too_long: '1' } }) })) },
    { name: 'a refusal\'s count that is no integer', constraint: 'documents_records_residue_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 3, records_mark: 0, records_residue: q.json({ ...RESIDUE, typesRefused: { too_long: 1.5 } }) })) },
    { name: 'a refusal counted 0', constraint: 'documents_records_residue_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 3, records_mark: 0, records_residue: q.json({ ...RESIDUE, typesRefused: { too_long: 0 } }) })) },
    { name: 'a refusal\'s count past an integer', constraint: 'documents_records_residue_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 3, records_mark: 0, records_residue: q.json({ ...RESIDUE, typesRefused: { too_long: 2147483648 } }) })) },
    // The brief's residue, from stage 2 on (brief.ts, BriefResidue): each rule of its shape, a CASE's branch each, and of its counts' meaning.
    { name: 'a second stage with no brief residue', constraint: 'documents_brief_residue_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 2, brief_residue: null })) },
    { name: 'a third stage with no brief residue', constraint: 'documents_brief_residue_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 3, records_mark: 0, brief_residue: null })) },
    { name: 'a brief residue before the second stage', constraint: 'documents_brief_residue_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ brief_residue: q.json(BRIEF_RESIDUE) })) },
    { name: 'a brief residue that is a list', constraint: 'documents_brief_residue_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { brief_residue: q.json([]) })) },
    { name: 'a brief residue with a count left out', constraint: 'documents_brief_residue_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { brief_residue: q.json({ ...BRIEF_RESIDUE, cut: undefined }) })) },
    { name: 'a brief residue with its said count left out', constraint: 'documents_brief_residue_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { brief_residue: q.json({ ...BRIEF_RESIDUE, said: undefined }) })) },
    { name: 'a brief residue with a count of another name', constraint: 'documents_brief_residue_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { brief_residue: q.json({ ...BRIEF_RESIDUE, kept: 1 }) })) },
    { name: 'a brief residue\'s count that is no number', constraint: 'documents_brief_residue_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { brief_residue: q.json({ ...BRIEF_RESIDUE, cut: '1' }) })) },
    { name: 'a brief residue\'s count that is no integer', constraint: 'documents_brief_residue_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { brief_residue: q.json({ ...BRIEF_RESIDUE, cut: 1.5 }) })) },
    { name: 'a brief residue\'s count below 0', constraint: 'documents_brief_residue_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { brief_residue: q.json({ ...BRIEF_RESIDUE, cut: -1 }) })) },
    { name: 'a brief residue\'s count past an integer', constraint: 'documents_brief_residue_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { brief_residue: q.json({ ...BRIEF_RESIDUE, cut: 2147483648 }) })) },
    { name: 'a brief masked bare twice', constraint: 'documents_brief_residue_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { brief_residue: q.json({ ...BRIEF_RESIDUE, bare: 2 }) })) },
    { name: 'a brief refused for two reasons', constraint: 'documents_brief_residue_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 2, brief_residue: q.json({ ...BRIEF_RESIDUE, unread: 1, tooLong: 1 }) })) },
    { name: 'a brief stored and refused', constraint: 'documents_brief_residue_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { brief_residue: q.json({ ...BRIEF_RESIDUE, dropped: 1 }) })) },
    { name: 'a brief stored of a memory said', constraint: 'documents_brief_residue_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { brief_residue: q.json({ ...BRIEF_RESIDUE, said: 1 }) })) },
    { name: 'a brief not asked, said, and refused', constraint: 'documents_brief_residue_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 2, brief_residue: q.json({ ...BRIEF_RESIDUE, said: 1, unread: 1 }) })) },
    { name: 'entries cut of no brief stored', constraint: 'documents_brief_residue_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 2, brief_residue: q.json({ ...BRIEF_RESIDUE, cut: 1 }) })) },
    { name: 'a brief masked bare of no brief stored', constraint: 'documents_brief_residue_chk', table: 'documents', write: (q) => insertDocument(q, documentRow({ stage: 2, brief_residue: q.json({ ...BRIEF_RESIDUE, bare: 1 }) })) },
    // The identities a brief and its period's label name, each among the tags.
    { name: 'a brief naming a tag its tags lack', constraint: 'documents_tags_hold_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { brief: q.json({ title: `The minutes of ${person('a')}` }) })) },
    { name: 'a period\'s label naming a tag the tags lack', constraint: 'documents_tags_hold_chk', table: 'documents', write: (q) => insertDocument(q, briefed(q, { document_period: '[2021-01-01,2021-12-31]', document_period_label: `the year ${person('a')} chaired` })) },
    // core.passages
    { name: 'a passage at place 0', constraint: 'passages_place_chk', table: 'passages', write: (q) => insertPassage(q, passageRow({ ordinal: 0 })) },
    { name: 'a passage of version 0', constraint: 'passages_place_chk', table: 'passages', write: (q) => insertPassage(q, passageRow({ version: 0 })) },
    { name: 'a passage on page 0', constraint: 'passages_place_chk', table: 'passages', write: (q) => insertPassage(q, passageRow({ page: 0 })) },
    { name: 'a passage with no text', constraint: 'passages_text_chk', table: 'passages', write: (q) => insertPassage(q, passageRow({ text: '' })) },
    { name: 'a passage of 20,001 characters', constraint: 'passages_text_chk', table: 'passages', write: (q) => insertPassage(q, passageRow({ text: 'x'.repeat(20001) })) },
    { name: 'a card\'s digits among the tags', constraint: 'passages_handles_chk', table: 'passages', write: (q) => insertPassage(q, passageRow({ tags: ['[CARD_*1234]'] })) },
    { name: 'a piece\'s key among a passage\'s erasure keys', constraint: 'passages_handles_chk', table: 'passages', write: (q) => insertPassage(q, passageRow({ erasure_keys: [pieceKey('a')] })) },
    { name: 'an erasure key among a passage\'s pieces\' keys', constraint: 'passages_handles_chk', table: 'passages', write: (q) => insertPassage(q, passageRow({ piece_keys: [erasureKey('a')] })) },
    { name: 'a tag twice in a passage', constraint: 'passages_handles_chk', table: 'passages', write: (q) => insertPassage(q, passageRow({ tags: [person('a'), person('a')] })) },
    { name: 'an erasure key twice in a passage', constraint: 'passages_handles_chk', table: 'passages', write: (q) => insertPassage(q, passageRow({ erasure_keys: [erasureKey('a'), erasureKey('a')] })) },
    { name: 'a piece\'s key twice in a passage', constraint: 'passages_handles_chk', table: 'passages', write: (q) => insertPassage(q, passageRow({ piece_keys: [pieceKey('a'), pieceKey('a')] })) },
    { name: 'an organization as a value\'s subject', constraint: 'passages_value_subjects_chk', table: 'passages', write: (q) => insertPassage(q, passageRow({ tags: [organization('a')], value_subjects: q.json({ [amount('a', 1)]: [organization('a')] }) })) },
    { name: 'a person in clear the passage\'s keys leave out', constraint: 'passages_value_subjects_chk', table: 'passages', write: (q) => insertPassage(q, passageRow({ erasure_keys: [erasureKey('a')], value_subjects: q.json({ [amount('a', 1)]: [erasureKey('b')] }) })) },
    // The page's write a passage names, and the identities its text names, each among its tags.
    { name: 'a passage\'s write of 15 hex', constraint: 'passages_tier3_ns_chk', table: 'passages', write: (q) => insertPassage(q, passageRow({ tier3_ns: '5'.repeat(15) })) },
    { name: 'a passage\'s write in capitals', constraint: 'passages_tier3_ns_chk', table: 'passages', write: (q) => insertPassage(q, passageRow({ tier3_ns: 'F'.repeat(16) })) },
    { name: 'a passage naming a tag its tags lack', constraint: 'passages_tags_hold_chk', table: 'passages', write: (q) => insertPassage(q, passageRow({ text: `Met ${person('a')}.`, tags: [person('b')] })) },
    { name: 'lookup pairs as no list', constraint: 'passages_mention_lookup_chk', table: 'passages', write: (q) => insertPassage(q, lookedUp(q, {})) },
    { name: 'a lookup pair whose person the tags lack', constraint: 'passages_mention_lookup_chk', table: 'passages', write: (q) => insertPassage(q, lookedUp(q, [pairOf(person('b'))])) },
    { name: 'a lookup pair of an organization', constraint: 'passages_mention_lookup_chk', table: 'passages', write: (q) => insertPassage(q, passageRow({ text: `Met ${organization('a')}.`, tags: [organization('a')], mention_lookup: q.json([pairOf(organization('a'))]) })) },
    { name: 'a lookup key of 63 hex', constraint: 'passages_mention_lookup_chk', table: 'passages', write: (q) => insertPassage(q, lookedUp(q, [pairOf(person('a'), { key: `ml1_${'a'.repeat(63)}` })])) },
    { name: 'a lookup pair of no name\'s component', constraint: 'passages_mention_lookup_chk', table: 'passages', write: (q) => insertPassage(q, lookedUp(q, [pairOf(person('a'), { component: 'middle' })])) },
    { name: 'a lookup pair with a member more', constraint: 'passages_mention_lookup_chk', table: 'passages', write: (q) => insertPassage(q, lookedUp(q, [pairOf(person('a'), { version: 1 })])) },
    { name: 'a lookup pair twice', constraint: 'passages_mention_lookup_chk', table: 'passages', write: (q) => insertPassage(q, lookedUp(q, [pairOf(person('a')), pairOf(person('a'))])) },
    { name: '1,025 lookup pairs', constraint: 'passages_mention_lookup_chk', table: 'passages', write: (q) => insertPassage(q, lookedUp(q, Array.from({ length: 1025 }, (_, i) => pairOf(person('a'), { key: `ml1_${i.toString(16).padStart(64, '0')}` })))) },
    { name: 'a person\'s tag among a passage\'s personal tags', constraint: 'passages_personal_tags_chk', table: 'passages', write: (q) => insertPassage(q, passageRow({ personal_tags: [person('a')] })) },
    { name: 'a personal tag of counter 0', constraint: 'passages_personal_tags_chk', table: 'passages', write: (q) => insertPassage(q, passageRow({ personal_tags: [`[DOB_${'a'.repeat(16)}_0]`] })) },
    { name: 'a personal tag twice in a passage', constraint: 'passages_personal_tags_chk', table: 'passages', write: (q) => insertPassage(q, passageRow({ personal_tags: [amount('a', 1), amount('a', 1)] })) },
    // The values a passage copies of other writes, and its copies: two sets of Tier 3 tags, as many in each.
    { name: 'a person\'s tag as a value copied', constraint: 'passages_copies_chk', table: 'passages', write: (q) => insertPassage(q, passageRow({ copied_from: [person('b')], copied_as: [amount('a', 1)] })) },
    { name: 'a person\'s tag as a copy', constraint: 'passages_copies_chk', table: 'passages', write: (q) => insertPassage(q, passageRow({ copied_from: [amount('b', 1)], copied_as: [person('a')] })) },
    { name: 'a value copied twice', constraint: 'passages_copies_chk', table: 'passages', write: (q) => insertPassage(q, passageRow({ copied_from: [amount('b', 1), amount('b', 1)], copied_as: [amount('a', 1), amount('a', 2)] })) },
    { name: 'one copy of two values', constraint: 'passages_copies_chk', table: 'passages', write: (q) => insertPassage(q, passageRow({ copied_from: [amount('b', 1), amount('b', 2)], copied_as: [amount('a', 1), amount('a', 1)] })) },
    { name: 'a value copied with no copy', constraint: 'passages_copies_chk', table: 'passages', write: (q) => insertPassage(q, passageRow({ copied_from: [amount('b', 1)] })) },
    // core.table_lines, on a passage of their own
    { name: 'a line at 0', constraint: 'table_lines_place_chk', table: 'table_lines', write: async (q) => { await insertPassage(q, passageRow({ ordinal: 2 })); return insertLine(q, lineRow({ line_no: 0 })); } },
    { name: 'a table at 0', constraint: 'table_lines_place_chk', table: 'table_lines', write: async (q) => { await insertPassage(q, passageRow({ ordinal: 2 })); return insertLine(q, lineRow({ table_no: 0 })); } },
    { name: 'a line on page 0', constraint: 'table_lines_place_chk', table: 'table_lines', write: async (q) => { await insertPassage(q, passageRow({ ordinal: 2 })); return insertLine(q, lineRow({ page: 0 })); } },
    { name: 'a line of no cells', constraint: 'table_lines_cells_chk', table: 'table_lines', write: async (q) => { await insertPassage(q, passageRow({ ordinal: 2 })); return insertLine(q, lineRow({ cells: [] })); } },
    { name: 'a line of 201 cells', constraint: 'table_lines_cells_chk', table: 'table_lines', write: async (q) => { await insertPassage(q, passageRow({ ordinal: 2 })); return insertLine(q, lineRow({ cells: Array.from({ length: 201 }, (_, i) => String(i)) })); } },
    // core.written_as_one
    { name: 'a pair of version 0', constraint: 'written_as_one_forms_chk', table: 'written_as_one', write: (q) => insertForm(q, formRow({ version: 0 })) },
    { name: 'an e-mail\'s tag as the long form', constraint: 'written_as_one_forms_chk', table: 'written_as_one', write: (q) => insertForm(q, formRow({ long_form: `[EMAIL_${'a'.repeat(16)}]` })) },
    { name: 'a person written as one with an organization', constraint: 'written_as_one_forms_chk', table: 'written_as_one', write: (q) => insertForm(q, formRow({ long_form: person('b'), short_form: organization('c') })) },
    { name: 'a short form of 1 character', constraint: 'written_as_one_forms_chk', table: 'written_as_one', write: (q) => insertForm(q, formRow({ short_form: 'A' })) },
    { name: 'a short form of 11 characters', constraint: 'written_as_one_forms_chk', table: 'written_as_one', write: (q) => insertForm(q, formRow({ short_form: 'ABCDEFGHIJK' })) },
    { name: 'a short form with a space', constraint: 'written_as_one_forms_chk', table: 'written_as_one', write: (q) => insertForm(q, formRow({ short_form: 'AC ME' })) },
    { name: 'a short form with a tab', constraint: 'written_as_one_forms_chk', table: 'written_as_one', write: (q) => insertForm(q, formRow({ short_form: 'AC\tME' })) },
    { name: 'a short form with a bracket', constraint: 'written_as_one_forms_chk', table: 'written_as_one', write: (q) => insertForm(q, formRow({ short_form: 'AC]ME' })) },
    { name: 'a short form with a no-break space', constraint: 'written_as_one_forms_chk', table: 'written_as_one', write: (q) => insertForm(q, formRow({ short_form: 'AC\u00a0ME' })) },
    { name: 'a short form with a line separator', constraint: 'written_as_one_forms_chk', table: 'written_as_one', write: (q) => insertForm(q, formRow({ short_form: 'AC\u2028ME' })) },
    { name: 'a short form with a zero-width space', constraint: 'written_as_one_forms_chk', table: 'written_as_one', write: (q) => insertForm(q, formRow({ short_form: 'AC\u200bME' })) },
    { name: 'a short form with a right-to-left override', constraint: 'written_as_one_forms_chk', table: 'written_as_one', write: (q) => insertForm(q, formRow({ short_form: 'AC\u202eME' })) },
    { name: 'a short form with a tag character', constraint: 'written_as_one_forms_chk', table: 'written_as_one', write: (q) => insertForm(q, formRow({ short_form: 'AC\u{e0041}ME' })) },
    // Default-ignorable code points outside Cf, which a reader is not shown either: a grapheme joiner, a Hangul filler, a variation
    // selector and one of the supplement's.
    { name: 'a short form with a grapheme joiner', constraint: 'written_as_one_forms_chk', table: 'written_as_one', write: (q) => insertForm(q, formRow({ short_form: 'AC\u034fME' })) },
    { name: 'a short form with a Hangul filler', constraint: 'written_as_one_forms_chk', table: 'written_as_one', write: (q) => insertForm(q, formRow({ short_form: 'AC\u3164ME' })) },
    { name: 'a short form with a variation selector', constraint: 'written_as_one_forms_chk', table: 'written_as_one', write: (q) => insertForm(q, formRow({ short_form: 'AC\ufe0fME' })) },
    { name: 'a short form with a variation selector of the supplement', constraint: 'written_as_one_forms_chk', table: 'written_as_one', write: (q) => insertForm(q, formRow({ short_form: 'AC\u{e0100}ME' })) },
    { name: 'a name written as one with itself', constraint: 'written_as_one_forms_chk', table: 'written_as_one', write: (q) => insertForm(q, formRow({ short_form: organization('a') })) },
    // core.memories, the record's contract, on a document and a passage of their own
    { name: 'a document with no version, source or passage', constraint: 'memories_document_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ document_version: null, source_fingerprint: null, passage_ordinal: null })) },
    { name: 'a passage with no document', constraint: 'memories_document_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ document_id: null, document_version: null, source_fingerprint: null, type_version: null })) },
    { name: 'a document\'s version 0', constraint: 'memories_document_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ document_version: 0 })) },
    { name: 'a source\'s fingerprint in capitals', constraint: 'memories_document_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ source_fingerprint: 'A'.repeat(64) })) },
    { name: 'a record of a document of no type\'s version', constraint: 'memories_document_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ type_version: null })) },
    { name: 'a record of a document that names no erasure mark', constraint: 'memories_document_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ erasure_mark: null })) },
    { name: 'a record\'s erasure mark below 0', constraint: 'memories_document_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ erasure_mark: -1 })) },
    { name: 'evidence of no passage', constraint: 'memories_evidence_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ ...ofNoDocument, evidence: 'words' })) },
    { name: 'evidence of no words', constraint: 'memories_evidence_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ evidence: '' })) },
    { name: 'evidence of 2,001 characters', constraint: 'memories_evidence_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ evidence: 'x'.repeat(2001) })) },
    { name: 'a span of no evidence', constraint: 'memories_evidence_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ evidence_span: '[0,5)' })) },
    { name: 'a span that is empty', constraint: 'memories_evidence_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ evidence: 'words', evidence_span: 'empty' })) },
    { name: 'a span with no start', constraint: 'memories_evidence_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ evidence: 'words', evidence_span: '(,5)' })) },
    { name: 'a span with no end', constraint: 'memories_evidence_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ evidence: 'words', evidence_span: '[3,)' })) },
    { name: 'a span before the passage\'s start', constraint: 'memories_evidence_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ evidence: 'words', evidence_span: '[-5,0)' })) },
    { name: 'a span of another length than its evidence', constraint: 'memories_evidence_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ evidence: 'words', evidence_span: '[0,1000000)' })) },
    { name: 'an event period\'s label with no period', constraint: 'memories_event_period_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ event_period_label: 'June 2021' })) },
    { name: 'an event period that is empty', constraint: 'memories_event_period_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ event_period: 'empty', event_period_label: 'none' })) },
    { name: 'an event period from minus infinity', constraint: 'memories_event_period_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ event_period: '[-infinity,2021-06-01]', event_period_label: 'until June 2021' })) },
    { name: 'an event period to infinity', constraint: 'memories_event_period_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ event_period: '[2021-06-01,infinity)', event_period_label: 'from June 2021' })) },
    { name: 'an event period\'s label of no characters', constraint: 'memories_event_period_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ event_period: '[2021-06-01,2021-06-01]', event_period_label: '' })) },
    { name: 'an event period\'s label of 201 characters', constraint: 'memories_event_period_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ event_period: '[2021-06-01,2021-06-01]', event_period_label: tooLong })) },
    // A tombstone's type is NULL, which memories_type_fk does not check (MATCH SIMPLE): the CHECK alone refuses its version 0.
    { name: 'a type version 0', constraint: 'memories_type_version_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ ...ofNoDocument, type_version: 0, memory_type: null, deleted_at: new Date('2026-10-01T00:00:00Z') })) },
    { name: 'a type id of another form', constraint: 'memories_type_version_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ type_id: 'typ_ABC' })) },
    { name: 'a type id with no version', constraint: 'memories_type_version_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ ...ofNoDocument, type_version: null, type_id: `typ_${'a'.repeat(24)}`, memory_type: null, deleted_at: new Date('2026-10-01T00:00:00Z') })) },
    // A typed record rides on its document: a version of the catalog on a record of none.
    { name: 'a type version of no document', constraint: 'memories_type_version_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ ...ofNoDocument, type_version: 1 })) },
    // A typed record's place and digest: a place past three digits, a digest of another length, and either on a record of no type version.
    { name: 'a record\'s digest of 42 characters', constraint: 'memories_record_mac_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ record_mac: `0:${'A'.repeat(42)}` })) },
    { name: 'a record\'s place of four digits', constraint: 'memories_record_mac_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ record_mac: '1000:' })) },
    { name: 'a record\'s digest on a record of no type version', constraint: 'memories_record_mac_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ ...ofNoDocument, type_version: null, record_mac: '0:' })) },
    { name: 'a unit key with no type version', constraint: 'memories_unit_key_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ ...ofNoDocument, type_version: null, unit_key: q.json(['event', [], {}]) })) },
    { name: 'a unit key that is an object', constraint: 'memories_unit_key_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ unit_key: q.json({ type: 'event' }) })) },
    { name: 'a unit key of two parts', constraint: 'memories_unit_key_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ unit_key: q.json(['event', []]) })) },
    { name: 'a unit key whose type is JSON\'s null', constraint: 'memories_unit_key_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ unit_key: q.json([null, [], {}]) })) },
    { name: 'a unit key whose type is true', constraint: 'memories_unit_key_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ unit_key: q.json([true, [], {}]) })) },
    // Its text is the type's name: the type of the element, not its text, refuses it.
    { name: 'a unit key whose type is true, of a type named true', constraint: 'memories_unit_key_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ memory_type: 'true', unit_key: q.json([true, [], {}]) })) },
    { name: 'a unit key of another type', constraint: 'memories_unit_key_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ unit_key: q.json(['finding', [], {}]) })) },
    { name: 'a unit key whose participants are an object', constraint: 'memories_unit_key_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ unit_key: q.json(['event', {}, {}]) })) },
    // A list of the record's handles contains a string it holds, where it contains no object: the participants' type alone refuses this.
    { name: 'a unit key whose participants are a string, a tag the record holds', constraint: 'memories_unit_key_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ tags: [person('a')], unit_key: q.json(['event', person('a'), {}]) })) },
    { name: 'a unit key whose fields are a list', constraint: 'memories_unit_key_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ unit_key: q.json(['event', [], []]) })) },
    // A person in clear, by an erasure key: a person's tag the handles leave out is refused before, by memories_tags_hold_chk, first by
    // name, the unit key being one of the record's texts.
    { name: 'a unit key naming a participant the record\'s handles leave out', constraint: 'memories_unit_key_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ tags: [person('a')], unit_key: q.json(['event', [person('a'), erasureKey('b')], {}]) })) },
    { name: 'a unit key of 2,049 bytes and more', constraint: 'memories_unit_key_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ unit_key: q.json(['event', [], { name: 'x'.repeat(2048) }]) })) },
    // One unit, one key: the participants in code point order, each once (core.ascending_set).
    { name: 'a unit key\'s participants out of their order', constraint: 'memories_unit_key_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ tags: [person('a'), person('b')], unit_key: q.json(['event', [person('b'), person('a')], {}]) })) },
    { name: 'a unit key\'s participant twice', constraint: 'memories_unit_key_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ tags: [person('a')], unit_key: q.json(['event', [person('a'), person('a')], {}]) })) },
    { name: 'a unit key\'s field of no field\'s name', constraint: 'memories_unit_key_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ unit_key: q.json(['event', [], { 'The name': 'x' }]) })) },
    { name: 'a unit key of 65 fields', constraint: 'memories_unit_key_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ unit_key: q.json(['event', [], Object.fromEntries(Array.from({ length: 65 }, (_, i) => [`f${i}`, 'x']))]) })) },
    { name: 'an address\'s tag among the tags', constraint: 'memories_handles_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ tags: [`[ADDRESS_${'a'.repeat(16)}_1]`] })) },
    { name: 'a piece\'s key among a record\'s erasure keys', constraint: 'memories_handles_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ erasure_keys: [pieceKey('a')] })) },
    { name: 'an erasure key among a record\'s pieces\' keys', constraint: 'memories_handles_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ piece_keys: [erasureKey('a')] })) },
    { name: 'a tag twice in a record', constraint: 'memories_handles_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ tags: [person('a'), person('a')] })) },
    { name: 'an erasure key twice in a record', constraint: 'memories_handles_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ erasure_keys: [erasureKey('a'), erasureKey('a')] })) },
    { name: 'a piece\'s key twice in a record', constraint: 'memories_handles_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ piece_keys: [pieceKey('a'), pieceKey('a')] })) },
    { name: 'a value with no subject', constraint: 'memories_value_subjects_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ value_subjects: q.json({ [amount('a', 1)]: [] }) })) },
    { name: 'a value\'s subject the record\'s handles leave out', constraint: 'memories_value_subjects_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ tags: [person('b')], value_subjects: q.json({ [amount('a', 1)]: [person('a')] }) })) },
    // The identities a record of a document names, in each of its texts, each among its tags.
    { name: 'a record\'s evidence naming a tag its tags lack', constraint: 'memories_tags_hold_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ evidence: `${person('a')} spoke`, tags: [person('b')] })) },
    { name: 'a record\'s statement naming a tag its tags lack', constraint: 'memories_tags_hold_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ content: `${person('a')} spoke at the meeting.` })) },
    { name: 'a record\'s period\'s label naming a tag its tags lack', constraint: 'memories_tags_hold_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ event_period: '[2021-06-01,2021-06-01]', event_period_label: `the day ${person('a')} spoke` })) },
    { name: 'a record\'s fields naming a tag its tags lack', constraint: 'memories_tags_hold_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ extracted_fields: q.json({ speaker: person('a') }) })) },
    { name: 'a record\'s unit key\'s field naming a tag its tags lack', constraint: 'memories_tags_hold_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ unit_key: q.json(['event', [], { name: `the talk of ${person('a')}` }]) })) },
    { name: 'a record\'s correction\'s wrong value naming a tag its tags lack', constraint: 'memories_tags_hold_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ asserts: 'corrects', mark_fields: q.json({ chair: person('a') }) })) },
    // A record's mark: one of its words; the fields of an end or a correction alone, an object of names of the catalog's form, each a text or null.
    { name: 'a record that asserts a word of no mark', constraint: 'memories_mark_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ asserts: 'denies' })) },
    { name: 'a record stating, with fields', constraint: 'memories_mark_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ asserts: 'states', mark_fields: q.json({}) })) },
    { name: 'an end with no fields at all', constraint: 'memories_mark_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ asserts: 'ends' })) },
    { name: 'a correction\'s fields as a list', constraint: 'memories_mark_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ asserts: 'corrects', mark_fields: q.json(['chair']) })) },
    { name: 'a correction\'s field of no name\'s form', constraint: 'memories_mark_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ asserts: 'corrects', mark_fields: q.json({ 'The Chair': 'x' }) })) },
    { name: 'a correction\'s wrong value a number', constraint: 'memories_mark_chk', table: 'memories', write: (q) => insertRecord(q, recordRow({ asserts: 'corrects', mark_fields: q.json({ amount: 7 }) })) },
    // core.record_participants, of a record of their own
    { name: 'a participant row at place 0', constraint: 'record_participants_ordinal_chk', table: 'record_participants', write: async (q) => { await insertRecord(q, recordRow()); return insertParticipant(q, participantRow({ ordinal: 0 })); } },
    { name: 'a lookup key as a participant', constraint: 'record_participants_participant_chk', table: 'record_participants', write: async (q) => { await insertRecord(q, recordRow()); return insertParticipant(q, participantRow({ participant: `ml1_${'a'.repeat(64)}` })); } },
    { name: 'an erasure key of 63 hex as a participant', constraint: 'record_participants_participant_chk', table: 'record_participants', write: async (q) => { await insertRecord(q, recordRow()); return insertParticipant(q, participantRow({ participant: `ek1_${'a'.repeat(63)}` })); } },
    { name: 'a name in clear as a participant', constraint: 'record_participants_participant_chk', table: 'record_participants', write: async (q) => { await insertRecord(q, recordRow()); return insertParticipant(q, participantRow({ participant: 'Avery Quill' })); } },
    { name: 'a role of no words', constraint: 'record_participants_role_chk', table: 'record_participants', write: async (q) => { await insertRecord(q, recordRow()); return insertParticipant(q, participantRow({ role: '' })); } },
    { name: 'a role of 201 characters', constraint: 'record_participants_role_chk', table: 'record_participants', write: async (q) => { await insertRecord(q, recordRow()); return insertParticipant(q, participantRow({ role: tooLong })); } },
    { name: 'a role\'s period with no label', constraint: 'record_participants_period_chk', table: 'record_participants', write: async (q) => { await insertRecord(q, recordRow()); return insertParticipant(q, participantRow({ role_period: '[2019-01-01,)' })); } },
    { name: 'a role\'s period that is empty', constraint: 'record_participants_period_chk', table: 'record_participants', write: async (q) => { await insertRecord(q, recordRow()); return insertParticipant(q, participantRow({ role_period: 'empty', role_period_label: 'never' })); } },
    { name: 'a role\'s period from minus infinity', constraint: 'record_participants_period_chk', table: 'record_participants', write: async (q) => { await insertRecord(q, recordRow()); return insertParticipant(q, participantRow({ role_period: '[-infinity,2019-01-01)', role_period_label: 'until 2019' })); } },
    { name: 'a role\'s period to infinity', constraint: 'record_participants_period_chk', table: 'record_participants', write: async (q) => { await insertRecord(q, recordRow()); return insertParticipant(q, participantRow({ role_period: '[2019-01-01,infinity)', role_period_label: 'since 2019' })); } },
    { name: 'a role\'s period\'s label of no characters', constraint: 'record_participants_period_chk', table: 'record_participants', write: async (q) => { await insertRecord(q, recordRow()); return insertParticipant(q, participantRow({ role_period: '[2019-01-01,)', role_period_label: '' })); } },
    { name: 'a role\'s period\'s label of 201 characters', constraint: 'record_participants_period_chk', table: 'record_participants', write: async (q) => { await insertRecord(q, recordRow()); return insertParticipant(q, participantRow({ role_period: '[2019-01-01,)', role_period_label: tooLong })); } },
    // core.erasure_marks
    { name: 'an erasure mark below 0', constraint: 'erasure_marks_mark_chk', table: 'erasure_marks', write: (q) => q`UPDATE core.erasure_marks SET mark = -1 WHERE project_id = ${A}` },
    // core.tier3_namespaces, a derived write's provenance: its sources a set of namespaces, never its own, and its call, both or neither.
    { name: 'a source of 15 hex', constraint: 'tier3_namespaces_sources_chk', table: 'tier3_namespaces', write: (q) => insertNamespace(q, namespaceRow({ sources: ['5'.repeat(15)] })) },
    { name: 'a source in capitals', constraint: 'tier3_namespaces_sources_chk', table: 'tier3_namespaces', write: (q) => insertNamespace(q, namespaceRow({ sources: ['F'.repeat(16)] })) },
    { name: 'a source twice', constraint: 'tier3_namespaces_sources_chk', table: 'tier3_namespaces', write: (q) => insertNamespace(q, namespaceRow({ sources: [PAGE_NS, PAGE_NS] })) },
    { name: 'a write among its own sources', constraint: 'tier3_namespaces_sources_chk', table: 'tier3_namespaces', write: (q) => insertNamespace(q, namespaceRow({ sources: [PAGE_NS, BRIEF_NS] })) },
    { name: 'sources with no generating call', constraint: 'tier3_namespaces_provenance_chk', table: 'tier3_namespaces', write: (q) => insertNamespace(q, namespaceRow({ generating_call: null })) },
    { name: 'a generating call with no source', constraint: 'tier3_namespaces_provenance_chk', table: 'tier3_namespaces', write: (q) => insertNamespace(q, namespaceRow({ sources: [] })) },
    { name: 'a generating call of no call\'s grammar', constraint: 'tier3_namespaces_provenance_chk', table: 'tier3_namespaces', write: (q) => insertNamespace(q, namespaceRow({ generating_call: '.brief' })) },
    { name: 'a generating call of 129 characters', constraint: 'tier3_namespaces_provenance_chk', table: 'tier3_namespaces', write: (q) => insertNamespace(q, namespaceRow({ generating_call: 'b'.repeat(129) })) },
    // core.ingest_jobs, a page or a stage of a document's version.
    { name: 'a job of a kind no job has', constraint: 'ingest_jobs_kind_chk', table: 'ingest_jobs', write: (q) => insertJob(q, pageJob({ kind: 'record' })) },
    { name: 'a stage of no document', constraint: 'ingest_jobs_stage_chk', table: 'ingest_jobs', write: (q) => insertJob(q, stageJob({ document_id: null })) },
    { name: 'a stage of no version', constraint: 'ingest_jobs_stage_chk', table: 'ingest_jobs', write: (q) => insertJob(q, stageJob({ document_version: null })) },
    { name: 'a stage that names no stage', constraint: 'ingest_jobs_stage_chk', table: 'ingest_jobs', write: (q) => insertJob(q, stageJob({ stage: null })) },
    { name: 'a stage holding an erasure mark', constraint: 'ingest_jobs_stage_chk', table: 'ingest_jobs', write: (q) => insertJob(q, stageJob({ erasure_mark: 0 })) },
    { name: 'a stage carrying a request', constraint: 'ingest_jobs_stage_chk', table: 'ingest_jobs', write: (q) => insertJob(q, stageJob({ request: {} })) },
    { name: 'a stage carrying the registry\'s part', constraint: 'ingest_jobs_stage_chk', table: 'ingest_jobs', write: (q) => insertJob(q, stageJob({ type_map: {}, sealed: {}, tier3_ns: PAGE_NS })) },
    { name: 'a page of a document and no version', constraint: 'ingest_jobs_stage_chk', table: 'ingest_jobs', write: (q) => insertJob(q, pageJob({ document_id: DOC })) },
    { name: 'a page of a version and no document', constraint: 'ingest_jobs_stage_chk', table: 'ingest_jobs', write: (q) => insertJob(q, pageJob({ document_version: 1 })) },
    { name: 'a page that names a stage', constraint: 'ingest_jobs_stage_chk', table: 'ingest_jobs', write: (q) => insertJob(q, pageJob({ stage: 1 })) },
    // A job that finished was claimed once at least, but a page of a document, held and never claimed, which its version's first stage ends.
    { name: 'a stage finished never claimed', constraint: 'ingest_jobs_attempts_chk', table: 'ingest_jobs',
        write: (q) => insertJob(q, stageJob({ state: 'succeeded', attempts: 0, finished_at: new Date('2026-11-16T00:01:00Z'), outcome: { written: 0 } })) },
    { name: 'a page of no document finished never claimed', constraint: 'ingest_jobs_attempts_chk', table: 'ingest_jobs', write: (q) => insertJob(q, finishedPage({ attempts: 0 })) },
    { name: 'a job\'s document not of the core\'s form', constraint: 'ingest_jobs_stage_chk', table: 'ingest_jobs', write: (q) => insertJob(q, stageJob({ document_id: 'doc_123' })) },
    { name: 'a job\'s version 0', constraint: 'ingest_jobs_stage_chk', table: 'ingest_jobs', write: (q) => insertJob(q, stageJob({ document_version: 0 })) },
    { name: 'a stage 0', constraint: 'ingest_jobs_stage_chk', table: 'ingest_jobs', write: (q) => insertJob(q, stageJob({ stage: 0 })) },
    { name: 'a stage past the third', constraint: 'ingest_jobs_stage_chk', table: 'ingest_jobs', write: (q) => insertJob(q, stageJob({ stage: 4 })) },
    { name: 'a page\'s erasure mark below 0', constraint: 'ingest_jobs_stage_chk', table: 'ingest_jobs', write: (q) => insertJob(q, pageJob({ document_id: DOC, document_version: 1, page_number: 1, erasure_mark: -1 })) },
    // A page of a document's version, held at its receipt: its document, its version, its page and its mark, all four or none.
    { name: 'a page of a document and no page', constraint: 'ingest_jobs_stage_chk', table: 'ingest_jobs', write: (q) => insertJob(q, pageJob({ document_id: DOC, document_version: 1, erasure_mark: 0, state: 'held' })) },
    { name: 'a page of a document and no mark', constraint: 'ingest_jobs_stage_chk', table: 'ingest_jobs', write: (q) => insertJob(q, pageJob({ document_id: DOC, document_version: 1, page_number: 1, state: 'held' })) },
    { name: 'a page numbered of no document', constraint: 'ingest_jobs_stage_chk', table: 'ingest_jobs', write: (q) => insertJob(q, pageJob({ page_number: 1 })) },
    // A page its document overtook, ended at its admission, of version 0; no other page, and no stage, of one.
    { name: 'a page of version 0 held', constraint: 'ingest_jobs_stage_chk', table: 'ingest_jobs', write: (q) => insertJob(q, pageJob({ document_id: DOC, document_version: 0, version_order: 0, page_number: 1, erasure_mark: 0, state: 'held' })) },
    { name: 'a page of version 0 of a version\'s order', constraint: 'ingest_jobs_stage_chk', table: 'ingest_jobs',
        write: (q) => insertJob(q, finishedPage({ attempts: 0, document_id: DOC, document_version: 0, version_order: 1, page_number: 1, erasure_mark: 0 })) },
    // A page's receipt's ticket: a page of a document has one, a page of none and a stage none, and a ticket is from 1.
    { name: 'a page of a document with no ticket', constraint: 'ingest_jobs_receipt_ticket_chk', table: 'ingest_jobs',
        write: (q) => insertJob(q, pageJob({ document_id: DOC, document_version: 1, page_number: 1, erasure_mark: 0, state: 'held', receipt_ticket: null })) },
    { name: 'a ticket of a page of no document', constraint: 'ingest_jobs_receipt_ticket_chk', table: 'ingest_jobs', write: (q) => insertJob(q, pageJob({ receipt_ticket: 1 })) },
    { name: 'a later stage\'s ticket', constraint: 'ingest_jobs_receipt_ticket_chk', table: 'ingest_jobs', write: (q) => insertJob(q, stageJob({ stage: 2, receipt_ticket: 1 })) },
    { name: 'a first stage with no ticket', constraint: 'ingest_jobs_receipt_ticket_chk', table: 'ingest_jobs', write: (q) => insertJob(q, stageJob({ receipt_ticket: null })) },
    { name: 'a ticket 0', constraint: 'ingest_jobs_receipt_ticket_chk', table: 'ingest_jobs',
        write: (q) => insertJob(q, pageJob({ document_id: DOC, document_version: 1, page_number: 1, erasure_mark: 0, state: 'held', receipt_ticket: 0 })) },
    // A page's writing, of the lists and a host's digest; a stage names none.
    { name: 'a job\'s speaker of no list', constraint: 'ingest_jobs_writing_chk', table: 'ingest_jobs', write: (q) => insertJob(q, pageJob({ speaker: 'robot' })) },
    { name: 'a job\'s host of no digest\'s form', constraint: 'ingest_jobs_writing_chk', table: 'ingest_jobs', write: (q) => insertJob(q, pageJob({ host: 'A'.repeat(64) })) },
    { name: 'a stage\'s source', constraint: 'ingest_jobs_writing_chk', table: 'ingest_jobs', write: (q) => insertJob(q, stageJob({ source: 'said' })) },
    // A replacement a page asked, its reason of the list; bound, with its reason, another document's id and a version from 1, both or neither.
    ...([
        ['a job\'s replaced memory with no version', { replaces_version: null }], ['a job\'s replaced version with no memory', { replaces_document: null }],
        ['a job\'s replaced memory with no reason', { replaces_because: null }], ['a job\'s reason of no list', { replaces_because: 'outdated' }],
        ['a job\'s replaced memory of no id\'s form', { replaces_document: 'doc_123' }], ['a job replacing its own document', { replaces_document: DOC }],
        ['a job\'s replaced version 0', { replaces_version: 0 }],
    ] as const).map(([name, over]) => ({ name, constraint: 'ingest_jobs_replaces_chk', table: 'ingest_jobs',
        write: (q: Q) => insertJob(q, pageJob({ document_id: DOC, document_version: 1, page_number: 1, erasure_mark: 0, state: 'held', replaces_document: OTHER_DOC,
            replaces_version: 1, replaces_because: 'wrong', ...over })) })),
    { name: 'a stage\'s reason to replace', constraint: 'ingest_jobs_replaces_chk', table: 'ingest_jobs', write: (q) => insertJob(q, stageJob({ replaces_because: 'changed' })) },
    // A mandate a page's alone, and a subject's.
    { name: 'a stage of a mandate', constraint: 'ingest_jobs_administered_chk', table: 'ingest_jobs', write: (q) => insertJob(q, stageJob({ administered: true })) },
    { name: 'a key\'s page of a mandate', constraint: 'ingest_jobs_administered_chk', table: 'ingest_jobs',
        write: (q) => insertJob(q, pageJob({ actor_kind: 'api_key', actor_id: KEY_ROW_ID, key_id: KEY_ROW_ID, owner_kind: 'app', owner_id: APP_ROW_ID, administered: true })) },
    // The registry's generation a page was masked under, from 0; a stage names none.
    { name: 'a stage\'s generation', constraint: 'ingest_jobs_registry_generation_chk', table: 'ingest_jobs', write: (q) => insertJob(q, stageJob({ registry_generation: 0 })) },
    { name: 'a generation below 0', constraint: 'ingest_jobs_registry_generation_chk', table: 'ingest_jobs', write: (q) => insertJob(q, pageJob({ registry_generation: -1 })) },
    { name: 'a mark of no document', constraint: 'ingest_jobs_stage_chk', table: 'ingest_jobs', write: (q) => insertJob(q, pageJob({ erasure_mark: 0 })) },
    { name: 'a page numbered 0', constraint: 'ingest_jobs_stage_chk', table: 'ingest_jobs', write: (q) => insertJob(q, pageJob({ document_id: DOC, document_version: 1, page_number: 0, erasure_mark: 0, state: 'held' })) },
    { name: 'a stage naming a page', constraint: 'ingest_jobs_stage_chk', table: 'ingest_jobs', write: (q) => insertJob(q, stageJob({ page_number: 1 })) },
    { name: 'a stage held', constraint: 'ingest_jobs_stage_chk', table: 'ingest_jobs', write: (q) => insertJob(q, stageJob({ state: 'held' })) },
    // What a page holds while it waits or runs, and drops when it ends: asked of a page alone.
    { name: 'a page waiting with no request', constraint: 'ingest_jobs_request_chk', table: 'ingest_jobs', write: (q) => insertJob(q, pageJob({ request: null })) },
    { name: 'a finished page keeping its request', constraint: 'ingest_jobs_request_chk', table: 'ingest_jobs', write: (q) => insertJob(q, finishedPage({ request: {} })) },
    { name: 'a request that is no object', constraint: 'ingest_jobs_request_chk', table: 'ingest_jobs', write: (q) => insertJob(q, pageJob({ request: q.json([]) })) },
    { name: 'a page waiting with no registry\'s part', constraint: 'ingest_jobs_sealed_chk', table: 'ingest_jobs', write: (q) => insertJob(q, pageJob({ type_map: null, sealed: null, tier3_ns: null })) },
    { name: 'a finished page keeping the registry\'s part', constraint: 'ingest_jobs_sealed_chk', table: 'ingest_jobs', write: (q) => insertJob(q, finishedPage({ type_map: {}, sealed: {}, tier3_ns: PAGE_NS })) },
    { name: 'a type map with no seal', constraint: 'ingest_jobs_sealed_chk', table: 'ingest_jobs', write: (q) => insertJob(q, pageJob({ sealed: null })) },
    { name: 'a seal with no namespace', constraint: 'ingest_jobs_sealed_chk', table: 'ingest_jobs', write: (q) => insertJob(q, pageJob({ tier3_ns: null })) },
    { name: 'a job\'s namespace of 15 hex', constraint: 'ingest_jobs_sealed_chk', table: 'ingest_jobs', write: (q) => insertJob(q, pageJob({ tier3_ns: '5'.repeat(15) })) },
    { name: 'a type map that is a list', constraint: 'ingest_jobs_sealed_chk', table: 'ingest_jobs', write: (q) => insertJob(q, pageJob({ type_map: q.json([]) })) },
    { name: 'a seal that is a list', constraint: 'ingest_jobs_sealed_chk', table: 'ingest_jobs', write: (q) => insertJob(q, pageJob({ sealed: q.json([]) })) },
];

/** The rows a case's row hangs from: the document, its passage and the write its record names, for a record or a participant. */
async function parents(q: Q, table: string): Promise<void> {
    if (table === 'memories' || table === 'record_participants') {
        await insertDocument(q, documentRow());
        await insertPassage(q, passageRow());
        await insertNamespace(q, recordsWrite());
    }
}

/** The record's contract in core.memories: the table's last columns, in their order. */
const CONTRACT = ['type_version', 'type_id', 'document_id', 'document_version', 'source_fingerprint', 'passage_ordinal', 'evidence', 'evidence_span',
    'event_period', 'event_period_label', 'unit_key', 'value_subjects', 'tags', 'erasure_keys', 'piece_keys', 'erasure_mark', 'asserts', 'record_mac', 'mark_fields'];
/** The columns of two tables beside the stores whose CHECKs the cases hold: a job's page or stage, a page's number among them (core.ingest_jobs), a derived write's provenance (core.tier3_namespaces). */
const IR2 = {
    ingest_jobs: ['kind', 'document_id', 'document_version', 'stage', 'erasure_mark', 'page_number', 'replaces_document', 'replaces_version', 'replaces_because'],
    tier3_namespaces: ['sources', 'generating_call'],
};

test('each constraint refuses by its own name, and the row it refuses is admitted with that constraint dropped', async () => {
    // The loop's own count, so that a loop over nothing cannot pass: every case of the list, each constraint of the stores at least once.
    assert.equal(CASES.length, 364);
    const columns = await s.sql<{ name: string }[]>`SELECT attname AS name FROM pg_catalog.pg_attribute
        WHERE attrelid = 'core.memories'::regclass AND attnum > 0 AND NOT attisdropped ORDER BY attnum DESC LIMIT ${CONTRACT.length}`;
    assert.deepEqual(columns.map((c) => c.name).reverse(), CONTRACT, 'the record\'s contract is the table\'s last nineteen columns');
    // The stores' CHECKs, of core.memories those that read a column of the contract, and of the queue and the namespaces those that read a
    // column of a job's page or stage or of a derived write's provenance, read from the catalog: a CHECK added to any is a constraint no
    // case holds, red here. The list rule's CHECKs are tools/db/lists.sql's, which writes every array column of the schema.
    const reads = (table: string, names: readonly string[]) => s.sql`(c.conrelid = ${`core.${table}`}::regclass AND EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a
        WHERE a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey) AND a.attname = ANY (${names}::text[])))`;
    const constraints = await s.sql<{ name: string }[]>`SELECT c.conname AS name FROM pg_catalog.pg_constraint c
        WHERE c.contype = 'c' AND c.conname !~ '_list_ck$'
          AND (c.conrelid IN ('core.documents'::regclass, 'core.passages'::regclass, 'core.table_lines'::regclass,
                              'core.written_as_one'::regclass, 'core.record_participants'::regclass, 'core.erasure_marks'::regclass)
               OR ${reads('memories', CONTRACT)} OR ${reads('ingest_jobs', IR2.ingest_jobs)} OR ${reads('tier3_namespaces', IR2.tier3_namespaces)})`;
    assert.deepEqual([...new Set(CASES.map((c) => c.constraint))].sort(), constraints.map((c) => c.name).sort());
    const wrong: string[] = [];
    for (const c of CASES) {
        const refused = await rolledBack(async (tx) => { await parents(tx, c.table); return refusal(c.write(tx)); });
        if (refused?.code !== '23514' || refused.constraint !== c.constraint) {
            wrong.push(`${c.name}: refused by ${JSON.stringify(refused)}, not 23514 ${c.constraint}`);
            continue;
        }
        const admitted = await rolledBack(async (tx) => {
            await tx.unsafe(`ALTER TABLE core.${c.table} DROP CONSTRAINT ${c.constraint}`);
            await parents(tx, c.table);
            return refusal(c.write(tx));
        });
        if (admitted !== null) wrong.push(`${c.name}: with ${c.constraint} dropped, refused by ${JSON.stringify(admitted)}`);
    }
    assert.deepEqual(wrong, []);
});

// @lesson -- red with a document's day read by each reader its own way, one reading a one-day period as its day and another its receipt,
// a statement's day another by the reader. Computed of the row once (core-hierarchy.ts, stated_day, day_stated, day_attested), which
// nothing writes; red with a one-day period's day attested, a page declared said or a copy: only an issued day and a memory said are; red
// with the readers' day stated a receipt, or a one-day period's day a bound; red with the zone left out: a memory said's UTC day.
test('@lesson the day of a document\'s statements is computed of its row once: the day it says it was issued; else a one-day period\'s day, stated, never attested; else its version\'s receipt, the day itself for a memory said, in its speaker\'s zone, UTC where none, a bound in UTC for a document or a copy', async () => {
    const dayOf = (row: (q: Q) => Row) => rolledBack(async (tx) => {
        await parents(tx, 'documents');
        await insertDocument(tx, row(tx));
        const [read] = await tx<Array<{ day: string | null; attested: boolean | null }>>`SELECT stated_day::text AS day, day_attested AS attested FROM core.documents WHERE document_id = ${DOC}`;
        return [read!.day, read!.attested];
    });
    // Received late in a day west of UTC: a document's day is its receipt's in UTC, the next one, which only bounds the day it was written; it
    // keeps no zone, a page declared said and a copy neither (documents_provenance_chk).
    assert.deepEqual(await dayOf(() => documentRow({ version_at: new Date('2026-11-30T23:30:00-02:00') })), ['2026-12-01', false]);
    assert.deepEqual(await dayOf(() => documentRow({ source: 'said', version_at: new Date('2026-11-30T23:30:00-02:00') })), ['2026-12-01', false], 'a page declared said, the same');
    assert.deepEqual(await dayOf(() => documentRow({ ...SAID_MEMORY, copied: true, version_at: new Date('2026-11-30T23:30:00-02:00') })), ['2026-12-01', false], 'a copy of a memory said, the same');
    const memory = SAID_MEMORY;
    assert.deepEqual(await dayOf(() => documentRow(memory)), ['2026-11-30', true], 'a memory said: a statement\'s writtenAt');
    // Said at 09:00Z: the day before ten hours west of UTC, the same day fourteen hours east, at 23:00 there; a day of issue all the same its own.
    assert.deepEqual(await dayOf(() => documentRow({ ...memory, zone: -600 })), ['2026-11-29', true], 'a memory said ten hours west of UTC');
    assert.deepEqual(await dayOf(() => documentRow({ ...memory, zone: 840 })), ['2026-11-30', true], 'a memory said fourteen hours east of UTC');
    assert.deepEqual(await dayOf((q) => briefed(q, { ...memory, issued: '2022-05-03', zone: -600 })), ['2022-05-03', true], 'a day of issue, whatever the zone');
    assert.deepEqual(await dayOf(() => documentRow({ source: 'said' })), ['2026-11-30', false], 'a page declared said: a document, its receipt a bound');
    assert.deepEqual(await dayOf((q) => briefed(q, { issued: '2022-05-03' })), ['2022-05-03', true], 'the day it says it was issued');
    assert.deepEqual(await dayOf((q) => briefed(q, { issued: '2022-05-03', source: 'said' })), ['2022-05-03', true]);
    // A one-day period with no day of issue reads as the day stated, a bound like a receipt; one beside a day of issue, or of two days, never.
    assert.deepEqual(await dayOf((q) => briefed(q, { document_period: '[2022-05-03,2022-05-04)', document_period_label: 'the meeting' })), ['2022-05-03', false], 'a one-day period');
    assert.deepEqual(await dayOf((q) => briefed(q, { document_period: '[2022-05-03,2022-05-04)', issued: '2022-05-10', document_period_label: 'the meeting' })), ['2022-05-10', true]);
    assert.deepEqual(await dayOf((q) => briefed(q, { document_period: '[2022-05-03,2022-05-05)', document_period_label: 'the meeting' })), ['2026-11-30', false], 'two days: the receipt');
    assert.deepEqual(await dayOf((q) => briefed(q, { document_period: '[2022-05-03,)', document_period_label: 'the meeting' })), ['2026-11-30', false], 'an open period: the receipt');
    assert.deepEqual(await dayOf(() => documentRow({ stage: 0, version: 0, source_fingerprint: null })), [null, null], 'no version, no day');
    // A gesture's copy: its receipt only bounds the day its words were said. What the readers read beside: whether the row states its day.
    assert.deepEqual(await dayOf(() => documentRow({ ...memory, copied: true })), ['2026-11-30', false], 'a copy');
    const statedOf = (row: (q: Q) => Row) => rolledBack(async (tx) => {
        await parents(tx, 'documents');
        await insertDocument(tx, row(tx));
        return (await tx<Array<{ stated: boolean | null }>>`SELECT day_stated AS stated FROM core.documents WHERE document_id = ${DOC}`)[0]!.stated;
    });
    const label = 'the meeting';
    assert.deepEqual(await Promise.all([() => documentRow(memory), () => documentRow({ ...memory, copied: true }), () => documentRow({ source: 'said' }),
        (q: Q) => briefed(q, { issued: '2022-05-03' }), (q: Q) => briefed(q, { document_period: '[2022-05-03,2022-05-04)', document_period_label: label }),
        (q: Q) => briefed(q, { document_period: '[2022-05-03,2022-05-05)', document_period_label: label }), () => documentRow({ stage: 0, version: 0, source_fingerprint: null }),
    ].map(statedOf)), [true, false, false, true, true, false, null]);
    // Computed alone: no writer names it (428C9).
    for (const column of ['stated_day', 'day_stated', 'day_attested']) {
        const written = await rolledBack(async (tx) => { await parents(tx, 'documents'); return refusal(insertDocument(tx, documentRow({ [column]: column === 'stated_day' ? '2022-01-01' : true }))); });
        assert.equal(written?.code, '428C9', column);
    }
});

test('a name\'s forms: a person\'s, an organization\'s and a place\'s tag each written as one with a form of its own type or a word in clear', async () => {
    const place = (c: string) => `[LOCATION_${c.repeat(16)}]`;
    const pairs = [[person('a'), person('b')], [organization('a'), 'ACME'], [place('a'), place('b')], [place('a'), 'NYC'], [organization('a'), 'ÖBB']];
    const refused = await rolledBack(async (tx) => {
        await insertDocument(tx, documentRow());
        const out = [];
        for (const [long, short] of pairs) out.push(await refusal(insertForm(tx, formRow({ long_form: long, short_form: short }))));
        return out;
    });
    assert.deepEqual(refused, pairs.map(() => null));
});

test('a writer\'s document is one row in its Space: a second receipt of it is its next version, never a second row', async () => {
    const second = await rolledBack(async (tx) => {
        await insertDocument(tx, documentRow());
        return refusal(insertDocument(tx, documentRow({ document_id: OTHER_DOC })));
    });
    assert.deepEqual(second, { code: '23505', constraint: 'documents_source_uq' });
    // The same client's id is another writer's document, or the same writer's in another Space.
    const others = await rolledBack(async (tx) => {
        await insertDocument(tx, documentRow());
        return [await refusal(insertDocument(tx, documentRow({ document_id: OTHER_DOC, owner_id: 'writer-other' }))),
            await refusal(insertDocument(tx, documentRow({ document_id: `doc_${'f'.repeat(32)}`, cluster_id: A2 })))];
    });
    assert.deepEqual(others, [null, null]);
});

// ------------------------------------------------------------------------------------------------ the net of a document's commit

/**
 * Replaces the document's version with version 2 on the source F2, as a version's first stage does: in the transaction it is given, its
 * transition first, then the version before deleted and its own passage written.
 */
async function replaceVersion(q: Q, project = A, document = DOC): Promise<void> {
    await q`UPDATE core.documents SET received_version = 2, version = 2, stage = 1, source_fingerprint = ${F2}, erasure_mark = '{2,1,0}', records_mark = NULL,
            coverage = NULL, records_residue = NULL, brief = NULL, brief_ns = NULL, brief_residue = NULL, document_period = NULL, document_period_label = NULL, tags = '{}', erasure_keys = '{}',
            piece_keys = '{}', value_subjects = NULL
            WHERE project_id = ${project} AND document_id = ${document}`;
    await q`DELETE FROM core.written_as_one WHERE project_id = ${project} AND document_id = ${document}`;
    await q`DELETE FROM core.passages WHERE project_id = ${project} AND document_id = ${document}`;
    await insertPassage(q, passageRow({ project_id: project, document_id: document, version: 2, text: 'The second version.' }));
}

test('a version\'s first stage replaces the version before whole: its passages, their lines, their records and the record\'s participants go in its transaction', async () => {
    const after = await rolledBack(async (tx) => {
        await plant(tx, A, A1);
        await tx`SET CONSTRAINTS ALL IMMEDIATE`;
        await tx`SET CONSTRAINTS ALL DEFERRED`;
        await replaceVersion(tx);
        await tx`SET CONSTRAINTS ALL IMMEDIATE`;
        return counts(tx, A);
    });
    assert.deepEqual(after, { documents: 1, passages: 1, table_lines: 0, written_as_one: 0, records: 0, participants: 0 });
});

/** A refusal at the commit, as SET CONSTRAINTS ... IMMEDIATE checks what the commit would: the late write's, in a version replaced. */
async function lateWrite(write: (q: Q) => Promise<unknown>, dropped?: { table: string; constraint: string }) {
    return rolledBack(async (tx) => {
        await plant(tx, A, A1);
        await replaceVersion(tx);
        await tx`SET CONSTRAINTS ALL IMMEDIATE`;
        if (dropped) await tx.unsafe(`ALTER TABLE core.${dropped.table} DROP CONSTRAINT ${dropped.constraint}`);
        await tx`SET CONSTRAINTS ALL DEFERRED`;
        await write(tx);
        return refusal(tx`SET CONSTRAINTS ALL IMMEDIATE`);
    });
}

test('the net: a record of a version replaced, of another source, of another writer or of another Space is refused at the commit; seen red with the key dropped', async () => {
    const replaced = (q: Q) => insertRecord(q, recordRow({ memory_id: memoryId('b') }));
    const otherSource = (q: Q) => insertRecord(q, recordRow({ memory_id: memoryId('b'), document_version: 2 }));
    const otherWriter = (q: Q) => insertRecord(q, recordRow({ memory_id: memoryId('b'), document_version: 2, source_fingerprint: F2, owner_id: 'writer-other' }));
    const otherSpace = (q: Q) => insertRecord(q, recordRow({ memory_id: memoryId('b'), document_version: 2, source_fingerprint: F2, cluster_id: A2 }));
    const net = { code: '23503', constraint: 'memories_source_fk' };
    assert.deepEqual(await lateWrite(replaced), net, 'a record of version 1, its source F1');
    assert.deepEqual(await lateWrite(otherSource), net, 'a record of version 2 on F1');
    assert.deepEqual(await lateWrite(otherWriter), net, 'a record of version 2 on F2, of another writer');
    assert.deepEqual(await lateWrite(otherSpace), net, 'a record of version 2 on F2, in another Space');
    // A record commits with its version's third stage, under the mark that stage named: the positive control writes the stage first.
    const third = (q: Q) => q`UPDATE core.documents SET stage = 3, erasure_mark = '{2,3,0}', records_mark = 0, coverage = '{}', records_residue = ${q.json(RESIDUE)},
        brief_residue = ${q.json(BRIEF_RESIDUE)}
        WHERE project_id = ${A} AND document_id = ${DOC}`;
    const fresh = async (q: Q) => { await third(q); return insertRecord(q, recordRow({ memory_id: memoryId('b'), document_version: 2, source_fingerprint: F2 })); };
    assert.equal(await lateWrite(fresh), null, 'the positive control: a record of version 2 on F2, of its writer and Space, at its third stage, commits');
    const noThird = (q: Q) => insertRecord(q, recordRow({ memory_id: memoryId('b'), document_version: 2, source_fingerprint: F2 }));
    const otherMark = async (q: Q) => { await third(q); return insertRecord(q, recordRow({ memory_id: memoryId('b'), document_version: 2, source_fingerprint: F2, erasure_mark: 1 })); };
    assert.deepEqual(await lateWrite(noThird), net, 'a record of version 2 on F2 before its third stage');
    assert.deepEqual(await lateWrite(otherMark), net, 'a record of version 2 on F2 under another mark than its third stage named');
    for (const write of [noThird, otherMark]) {
        assert.equal(await lateWrite(write, { table: 'memories', constraint: 'memories_source_fk' }), null, 'seen red: with the net dropped, it commits');
    }
    for (const write of [replaced, otherSource, otherWriter, otherSpace]) {
        assert.equal(await lateWrite(write, { table: 'memories', constraint: 'memories_source_fk' }), null, 'seen red: with the net dropped, it commits');
    }
});

test('the net: a passage and a form of a version replaced are refused at the commit; seen red with each key dropped', async () => {
    const passage = (q: Q) => insertPassage(q, passageRow({ ordinal: 3, text: 'A late passage of version 1.' }));
    const form = (q: Q) => insertForm(q, formRow({ short_form: 'ACM' }));
    assert.deepEqual(await lateWrite(passage), { code: '23503', constraint: 'passages_version_fk' });
    assert.deepEqual(await lateWrite(form), { code: '23503', constraint: 'written_as_one_version_fk' });
    assert.equal(await lateWrite(passage, { table: 'passages', constraint: 'passages_version_fk' }), null);
    assert.equal(await lateWrite(form, { table: 'written_as_one', constraint: 'written_as_one_version_fk' }), null);
});

// ------------------------------------------------------------------------------------------------ the erasure mark

/** The project's erasure mark moved as an erasure moves it (storeErasure.ts): one more, in the row its project was made with. */
const moveMark = (q: Q, project = A) => q`UPDATE core.erasure_marks SET mark = mark + 1 WHERE project_id = ${project} RETURNING mark`;

/** A stage's transition of the document's first version to `stage` that names no mark: its row's triple left as the last transition wrote it. */
const transition = (q: Q, stage: number) => q`UPDATE core.documents SET stage = ${stage}, brief_residue = ${q.json(BRIEF_RESIDUE)} WHERE project_id = ${A} AND document_id = ${DOC}`;

/**
 * What the commit says of `body`, in a savepoint, as SET CONSTRAINTS ... IMMEDIATE runs the deferred checks: null, or its SQLSTATE and
 * its hint, or the constraint that refused it.
 */
async function atItsCommit(tx: postgres.TransactionSql, body: (q: Q) => Promise<unknown>): Promise<string | null> {
    try {
        await tx.savepoint(async (sp) => {
            await sp`SET CONSTRAINTS ALL DEFERRED`;
            await body(sp);
            await sp`SET CONSTRAINTS ALL IMMEDIATE`;
        });
    } catch (error) {
        const e = error as { code?: string; hint?: string; constraint_name?: string };
        return `${e.code} ${e.hint ?? e.constraint_name ?? ''}`.trim();
    }
    return null;
}

test('a stage that names no mark is refused at its statement, though an earlier stage started again after an erasure has named the mark anew; seen red with the triple\'s check dropped', async () => {
    // The document masked whole at its receipt, under the project's mark 0; an erasure moves it to 1; the first stage, started again,
    // reads 1 and commits; the second stage, masked before the erasure, names no mark. Its row's triple is the first stage's, [1, 1, 1],
    // the project's mark among it: of another stage, which documents_marks_chk refuses.
    const sequence = (dropped: boolean) => rolledBack(async (tx) => {
        if (dropped) await tx`ALTER TABLE core.documents DROP CONSTRAINT documents_marks_chk`;
        await insertDocument(tx, documentRow({ version: 0, stage: 0, source_fingerprint: null, erasure_mark: null }));
        await moveMark(tx);
        const firstStage = await atItsCommit(tx, (q) => q`UPDATE core.documents SET version = 1, stage = 1, source_fingerprint = ${F1},
            erasure_mark = ${[1, 1, 1]}, version_at = now(), version_ticket = 1, speaker = 'person', source = 'document' WHERE project_id = ${A} AND document_id = ${DOC}`);
        return { firstStage, forgets: await atItsCommit(tx, (q) => transition(q, 2)) };
    });
    assert.deepEqual(await sequence(false), { firstStage: null, forgets: '23514 documents_marks_chk' });
    assert.deepEqual(await sequence(true), { firstStage: null, forgets: null },
        'seen red: with the check dropped, the stage that names none keeps the restarted stage\'s mark, and commits');
});

test('a text, a label and a unit key an erasure rewrites are bounded by its measure: each [REDACTED] counts as one, so that a value at its bound is admitted rewritten', async () => {
    const R = '[REDACTED]';
    /** `n` characters by the erasure's measure, ten of them placeholders: 90 characters longer than it counts. */
    const counted = (n: number) => `${'x'.repeat(n - 10)}${R.repeat(10)}`;
    const verdicts = await rolledBack(async (tx) => {
        await insertDocument(tx, briefed(tx));
        await insertPassage(tx, passageRow());
        await insertNamespace(tx, recordsWrite());
        await insertRecord(tx, recordRow());
        const out: Record<string, string | null> = {};
        const at = async (name: string, write: (q: Q) => PromiseLike<unknown>) => {
            try {
                await tx.savepoint((sp) => write(sp));
                out[name] = null;
            } catch (error) {
                out[name] = postgresError(error)?.constraint ?? String(error);
            }
        };
        for (const [n, bound] of [[200, 'at'], [201, 'past']] as const) {
            await at(`label ${bound}`, (q) => q`UPDATE core.documents SET document_period = '[2022-01-01,2022-12-31]', document_period_label = ${counted(n)}
                WHERE project_id = ${A}`);
            await at(`role ${bound}`, (q) => insertParticipant(q, participantRow({ ordinal: n, role: counted(n) })));
            await at(`role label ${bound}`, (q) => insertParticipant(q, participantRow({ ordinal: 1000 + n, role: 'host', role_period: '[2019-01-01,)',
                role_period_label: counted(n) })));
            await at(`event label ${bound}`, (q) => q`UPDATE core.memories SET event_period = '[2021-06-01,2021-06-01]', event_period_label = ${counted(n)}
                WHERE project_id = ${A}`);
        }
        for (const [n, bound] of [[2000, 'at'], [2001, 'past']] as const) {
            await at(`evidence ${bound}`, (q) => q`UPDATE core.memories SET evidence = ${counted(n)} WHERE project_id = ${A}`);
        }
        for (const [n, bound] of [[20000, 'at'], [20001, 'past']] as const) {
            await at(`passage ${bound}`, (q) => q`UPDATE core.passages SET text = ${counted(n)} WHERE project_id = ${A}`);
        }
        // A unit key whose value holds placeholders: 2,048 bytes by the measure, the participants' "[]" and the values' list's brackets and
        // quotes among them, raw 90 more; one more refused.
        const key = (q: Q, n: number) => q.json(['event', [], { name: counted(n) }]);
        await at('unit key at', (q) => q`UPDATE core.memories SET unit_key = ${key(q, 2048 - 2 - 4)} WHERE project_id = ${A}`);
        await at('unit key past', (q) => q`UPDATE core.memories SET unit_key = ${key(q, 2048 - 2 - 4 + 1)} WHERE project_id = ${A}`);
        return out;
    });
    assert.deepEqual(verdicts, {
        'label at': null, 'role at': null, 'role label at': null, 'event label at': null,
        'label past': 'documents_period_chk', 'role past': 'record_participants_role_chk', 'role label past': 'record_participants_period_chk',
        'event label past': 'memories_event_period_chk', 'evidence at': null, 'evidence past': 'memories_evidence_chk',
        'passage at': null, 'passage past': 'passages_text_chk', 'unit key at': null, 'unit key past': 'memories_unit_key_chk',
    });
});

test('a unit key\'s participants are written one way: in code point order, each once (core.ascending_set)', async () => {
    const written = await rolledBack(async (tx) => {
        await parents(tx, 'memories');
        const out = [];
        for (const [i, participants] of [[], [person('a')], [person('a'), person('b')], [erasureKey('a'), person('a'), person('b')]].entries()) {
            out.push(await tx.savepoint((sp) => insertRecord(sp, recordRow({ memory_id: memoryId(String(i)), tags: [person('a'), person('b')],
                erasure_keys: [erasureKey('a')], unit_key: sp.json(['event', participants, { name: 'the meeting' }]) }))).then(() => null, (error: unknown) => postgresError(error)));
        }
        return out;
    });
    // A tag's bracket comes before an erasure key's e in code point order, whatever the database's collation would say.
    assert.deepEqual(written, [null, null, null, { code: '23514', constraint: 'memories_unit_key_chk' }]);
    const [{ ok }] = await s.sql`SELECT core.ascending_set(${s.sql.json([person('a'), person('b'), erasureKey('a')])}) AS ok`;
    assert.equal(ok, true);
});

test('a record of a document rests on a passage of it: one citing no passage is refused as it is written; seen red with the key dropped', async () => {
    const cite = (dropped: boolean) => rolledBack(async (tx) => {
        if (dropped) await tx`ALTER TABLE core.memories DROP CONSTRAINT memories_passage_fk`;
        await plant(tx, A, A1);
        return refusal(insertRecord(tx, recordRow({ memory_id: memoryId('b'), passage_ordinal: 9 })));
    });
    assert.deepEqual(await cite(false), { code: '23503', constraint: 'memories_passage_fk' });
    assert.equal(await cite(true), null);
});

test('a record whose lists of handles are empty calls no function of the handles\' CHECK and enters no index of handles; one that holds a handle does both', async () => {
    const indexes = ['documents', 'passages', 'memories'].flatMap((t) => ['tags', 'erasure_keys', 'piece_keys'].map((c) => `${t}_${c}_idx`));
    const defs = await s.sql<{ indexname: string; indexdef: string }[]>`SELECT indexname, indexdef FROM pg_catalog.pg_indexes
        WHERE schemaname = 'core' AND indexname = ANY(${[...indexes, 'memories_document_idx']}) ORDER BY indexname`;
    assert.equal(defs.length, indexes.length + 1);
    for (const d of defs) {
        assert.match(d.indexdef, d.indexname === 'memories_document_idx' ? / WHERE \(document_id IS NOT NULL\)$/ : / WHERE \(cardinality\(\w+\) > 0\)$/, d.indexname);
    }
    // The calls of the handles' functions in the transaction, counted by the server for a function of a procedural language: the
    // tags' holding among them, which a record of no document never asks.
    const calls = (q: Q) => q<{ n: number }[]>`SELECT coalesce(sum(calls), 0)::int AS n FROM pg_catalog.pg_stat_xact_user_functions
        WHERE schemaname = 'core' AND funcname IN ('all_distinct', 'all_match', 'value_subjects_ok', 'tags_hold')`.then(([row]) => row.n);
    const counted = await rolledBack(async (tx) => {
        await tx`SET LOCAL track_functions = 'pl'`;
        const none = ofNoDocument;
        await insertNamespace(tx, recordsWrite());
        const at0 = await calls(tx);
        await insertRecord(tx, recordRow({ ...none }));
        const at1 = await calls(tx);
        await insertRecord(tx, recordRow({ ...none, memory_id: memoryId('b'), tags: [person('a')] }));
        const at2 = await calls(tx);
        await insertRecord(tx, recordRow({ ...none, memory_id: memoryId('c'), value_subjects: tx.json({ [amount('a', 1)]: 'nobody' }) }));
        const at3 = await calls(tx);
        return { empty: at1 - at0, oneList: at2 - at1, attributed: at3 - at2 };
    });
    // Its tags' set and grammar, two calls; the two empty lists and no attribution, none; an attribution, its form's one call.
    assert.deepEqual(counted, { empty: 0, oneList: 2, attributed: 1 });
});

test('a record of the catalog names a version of a type the catalog holds, which is not deleted under it, and a project\'s delete takes both in either order; seen red with the key dropped', async () => {
    /** What the commit says of `body`'s writes, as SET CONSTRAINTS ... IMMEDIATE checks them, with the key dropped first or not. */
    const atCommit = (body: (tx: postgres.TransactionSql) => Promise<unknown>, dropped = false) => rolledBack(async (tx) => {
        if (dropped) await tx`ALTER TABLE core.memories DROP CONSTRAINT memories_type_fk`;
        await plant(tx, A, A1);
        await tx`SET CONSTRAINTS ALL IMMEDIATE`;
        await tx`SET CONSTRAINTS ALL DEFERRED`;
        return refusal((async () => { await body(tx); await tx`SET CONSTRAINTS ALL IMMEDIATE`; })());
    });
    const named = (version: number) => (tx: postgres.TransactionSql) =>
        tx`UPDATE core.memories SET type_version = ${version} WHERE project_id = ${A} AND memory_id = ${memoryId('a')}`;
    assert.equal(await atCommit(named(1)), null, 'event, version 1, which the catalog holds');
    assert.deepEqual(await atCommit(named(2)), { code: '23503', constraint: 'memories_type_fk' }, 'event, version 2, which it does not');
    assert.equal(await atCommit(named(2), true), null, 'seen red: with the key dropped, the record names a version no catalog holds');
    // A record of no document names a type and no version: the key, MATCH SIMPLE, checks nothing, whatever its type is called.
    assert.equal(await atCommit((tx) => insertRecord(tx, recordRow({ ...ofNoDocument, memory_id: memoryId('b'), memory_type: 'a_type_of_no_catalog',
        type_version: null }))), null);
    const versionGone = (tx: postgres.TransactionSql) => tx`DELETE FROM core.record_types WHERE project_id = ${A} AND type_name = 'event' AND version = 1`;
    assert.deepEqual(await atCommit(versionGone), { code: '23503', constraint: 'memories_type_fk' }, 'the version a record names, deleted');
    assert.equal(await atCommit(versionGone, true), null, 'seen red: with the key dropped, the version goes from under its record');
    // A project's delete reaches the catalog and the records through two cascades, which Postgres runs in the order of their triggers'
    // names, an order nothing declared holds: the version may go before the record that names it, in one transaction. Checked at the
    // commit, the key sees both gone; checked at the statement's end, it refuses the version's delete before the record's comes.
    const versionFirst = async (tx: postgres.TransactionSql) => {
        await versionGone(tx);
        await tx`DELETE FROM core.memories WHERE project_id = ${A}`;
    };
    assert.equal(await atCommit(versionFirst), null, 'the version, then its record, in one transaction');
    const immediate = await rolledBack(async (tx) => {
        await plant(tx, A, A1);
        await tx`SET CONSTRAINTS core.memories_type_fk IMMEDIATE`;
        return refusal(versionFirst(tx));
    });
    assert.deepEqual(immediate, { code: '23503', constraint: 'memories_type_fk' }, 'seen red: checked at the statement\'s end, the version\'s delete is refused');
    const project = await rolledBack(async (tx) => {
        await plant(tx, A, A1);
        const refused = await refusal((async () => {
            await tx`DELETE FROM core.projects WHERE project_id = ${A}`;
            await tx`SET CONSTRAINTS ALL IMMEDIATE`;
        })());
        const [left] = await tx`SELECT (SELECT count(*) FROM core.record_types WHERE project_id = ${A})::int AS types,
            (SELECT count(*) FROM core.memories WHERE project_id = ${A})::int AS records`;
        return { refused, types: left.types, records: left.records };
    });
    assert.deepEqual(project, { refused: null, types: 0, records: 0 }, 'a project\'s delete takes its catalog and its records in one statement');
});

// A record that named no write would hold forms no dictionary shows and no erasure reseals: the column refuses it, whoever writes it.
test('a record names the write that produced it: one of no namespace, of a document or of none, is refused as it is written (23502)', async () => {
    const written = (over: Row) => rolledBack(async (tx) => {
        await plant(tx, A, A1);
        try {
            await insertRecord(tx, recordRow({ memory_id: memoryId('b'), tier3_ns: null, ...over }));
            return 'admitted';
        } catch (error) {
            const e = error as { code?: string; table_name?: string; column_name?: string };
            return `${e.code} ${e.table_name}.${e.column_name}`;
        }
    });
    assert.equal(await written({}), '23502 memories.tier3_ns', 'a record of the document');
    assert.equal(await written(ofNoDocument), '23502 memories.tier3_ns', 'a record of no document');
});

// A record that says nothing of what it asserts is read by no rule of the marks, and memories_mark_chk admits it, its list reading a NULL as
// unknown: the column refuses it, whoever writes it. @lesson -- red with the column's NOT NULL taken out (ddl.sql, `asserts`): admitted.
test('a record says what it asserts: one of no mark is refused as it is written (23502)', async () => {
    const written = await rolledBack(async (tx) => {
        await plant(tx, A, A1);
        try {
            await insertRecord(tx, recordRow({ memory_id: memoryId('b'), asserts: null }));
            return 'admitted';
        } catch (error) {
            const e = error as { code?: string; table_name?: string; column_name?: string };
            return `${e.code} ${e.table_name}.${e.column_name}`;
        }
    });
    assert.equal(written, '23502 memories.asserts');
});

test('a namespace a row names is not retired from under it, checked at the commit, and goes with its project in either order; seen red checked at the statement\'s end', async () => {
    const NS = 'c'.repeat(16);
    const named = async (tx: postgres.TransactionSql) => {
        await plant(tx, A, A1);
        await tx`INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, job_id, masked_by)
                 VALUES (${A}, ${NS}, 'family', ${A1}, ${memoryId('a')}, ${`job_${'1'.repeat(32)}`}, 'masker-test')`;
        await tx`UPDATE core.memories SET tier3_ns = ${NS} WHERE project_id = ${A}`;
        await tx`SET CONSTRAINTS ALL IMMEDIATE`;
        await tx`SET CONSTRAINTS ALL DEFERRED`;
    };
    const retired = (tx: postgres.TransactionSql) => tx`DELETE FROM core.tier3_namespaces WHERE project_id = ${A} AND ns = ${NS}`;
    const alone = await rolledBack(async (tx) => {
        await named(tx);
        return refusal((async () => { await retired(tx); await tx`SET CONSTRAINTS ALL IMMEDIATE`; })());
    });
    assert.deepEqual(alone, { code: '23503', constraint: 'memories_tier3_ns_fk' }, 'a namespace a row names, retired');
    const first = (checked: 'commit' | 'statement') => rolledBack(async (tx) => {
        await named(tx);
        if (checked === 'statement') await tx`SET CONSTRAINTS core.memories_tier3_ns_fk IMMEDIATE`;
        return refusal((async () => {
            await retired(tx);
            await tx`DELETE FROM core.memories WHERE project_id = ${A}`;
            await tx`SET CONSTRAINTS ALL IMMEDIATE`;
        })());
    });
    assert.equal(await first('commit'), null, 'the namespace, then its rows, in one transaction');
    assert.deepEqual(await first('statement'), { code: '23503', constraint: 'memories_tier3_ns_fk' }, 'seen red: checked at the statement\'s end');
});

test('the write a passage names, and the derived write a brief names, are not retired from under them, checked at the commit, and go with their project in either order; seen red with each key dropped, and checked at the statement\'s end', async () => {
    // The writes' two keys, as memories_tier3_ns_fk: a passage names the page's write it was masked in, a brief its derived write.
    const named = async (tx: postgres.TransactionSql) => {
        await plant(tx, A, A1);
        await insertNamespace(tx, pageWrite);
        await insertNamespace(tx, namespaceRow());
        await tx`UPDATE core.passages SET tier3_ns = ${PAGE_NS} WHERE project_id = ${A}`;
        await tx`UPDATE core.documents SET brief = ${tx.json({ title: 'A report' })}, brief_ns = ${BRIEF_NS} WHERE project_id = ${A}`;
        await tx`SET CONSTRAINTS ALL IMMEDIATE`;
        await tx`SET CONSTRAINTS ALL DEFERRED`;
    };
    const retired = (tx: postgres.TransactionSql, ns: string) => tx`DELETE FROM core.tier3_namespaces WHERE project_id = ${A} AND ns = ${ns}`;
    for (const [ns, key, table] of [[PAGE_NS, 'passages_tier3_ns_fk', 'passages'], [BRIEF_NS, 'documents_brief_ns_fk', 'documents']] as const) {
        const alone = (dropped: boolean) => rolledBack(async (tx) => {
            await named(tx);
            if (dropped) await tx.unsafe(`ALTER TABLE core.${table} DROP CONSTRAINT ${key}`);
            return refusal((async () => { await retired(tx, ns); await tx`SET CONSTRAINTS ALL IMMEDIATE`; })());
        });
        assert.deepEqual(await alone(false), { code: '23503', constraint: key }, `${key}: a write a row names, retired`);
        assert.equal(await alone(true), null, `${key}: seen red, the key dropped, the write goes from under its row`);
        // A project's deletion takes the namespaces and the rows in one statement, by two cascades whose triggers run in an order nothing
        // declared holds: at the commit, both are gone whichever came first; checked at the statement's end, the namespace's went first.
        const deleted = (checked: 'commit' | 'statement') => rolledBack(async (tx) => {
            await named(tx);
            if (checked === 'statement') await tx.unsafe(`SET CONSTRAINTS core.${key} IMMEDIATE`);
            const refused = await refusal((async () => {
                await retired(tx, ns);
                await tx`DELETE FROM core.projects WHERE project_id = ${A}`;
                await tx`SET CONSTRAINTS ALL IMMEDIATE`;
            })());
            return { refused, left: refused === null ? await counts(tx, A) : null };
        });
        assert.deepEqual(await deleted('commit'), { refused: null, left: NONE }, `${key}: the write, then its project, in one transaction`);
        assert.deepEqual((await deleted('statement')).refused, { code: '23503', constraint: key }, `${key}: seen red, checked at the statement's end`);
    }
});

// ------------------------------------------------------------------------------------------------ the erasure by project, Space, document

/** Every store's rows of a, and of b and of a's second Space, after `erase` ran in a transaction where `drop` was dropped first. */
async function erased(erase: (q: Q) => Promise<unknown>, drop?: { table: string; constraint: string }) {
    return rolledBack(async (tx) => {
        if (drop) await tx.unsafe(`ALTER TABLE core.${drop.table} DROP CONSTRAINT ${drop.constraint}`);
        await plant(tx, A, A1);
        await plant(tx, A, A2, OTHER_DOC, 'b');
        await plant(tx, B, B1, `doc_${'c'.repeat(32)}`, 'c');
        await erase(tx);
        await tx`SET CONSTRAINTS ALL IMMEDIATE`;
        const inA2 = await tx`SELECT count(*)::int AS n FROM core.documents WHERE project_id = ${A} AND cluster_id = ${A2}`;
        return { a: await counts(tx, A), b: await counts(tx, B), a2: inA2[0].n };
    });
}

test('the erasure by project: a project\'s delete takes every store\'s rows of it and leaves another project\'s; seen red with the key on the way dropped', async () => {
    const deleteProject = (q: Q) => q`DELETE FROM core.projects WHERE project_id = ${A}`;
    assert.deepEqual(await erased(deleteProject), { a: NONE, b: ALL, a2: 0 });
    // The documents reach the project through their Space: without that key the document and its own rows outlive the project; the records,
    // which reach it through their own Space too, and their participants, go.
    assert.deepEqual(await erased(deleteProject, { table: 'documents', constraint: 'documents_cluster_fk' }),
        { a: { documents: 2, passages: 4, table_lines: 4, written_as_one: 2, records: 0, participants: 0 }, b: ALL, a2: 1 });
    // The row of the erasure mark each project was made with goes with its project.
    const marks = await rolledBack(async (tx) => {
        const before = (await tx`SELECT project_id FROM core.erasure_marks ORDER BY project_id`).map((r) => r.project_id);
        await deleteProject(tx);
        return [before, (await tx`SELECT project_id FROM core.erasure_marks ORDER BY project_id`).map((r) => r.project_id)];
    });
    assert.deepEqual(marks, [[A, B], [B]]);
});

test('the erasure by Space: a Space\'s delete takes its documents and every row of them, and leaves the project\'s other Space; seen red with the key dropped', async () => {
    const deleteSpace = (q: Q) => q`DELETE FROM core.clusters WHERE project_id = ${A} AND cluster_id = ${A1}`;
    assert.deepEqual(await erased(deleteSpace), { a: ALL, b: ALL, a2: 1 });
    assert.deepEqual(await erased(deleteSpace, { table: 'documents', constraint: 'documents_cluster_fk' }),
        { a: { documents: 2, passages: 4, table_lines: 4, written_as_one: 2, records: 1, participants: 2 }, b: ALL, a2: 1 });
});

test('the erasure by document: a document\'s delete takes its passages, their lines, its forms, its records and their participants; seen red with each key dropped', async () => {
    const deleteDocument = (q: Q) => q`DELETE FROM core.documents WHERE project_id = ${A} AND document_id = ${DOC}`;
    assert.deepEqual(await erased(deleteDocument), { a: ALL, b: ALL, a2: 1 });
    const left = async (drop: { table: string; constraint: string }) => (await erased(deleteDocument, drop)).a;
    // Each key dropped leaves its own store's rows of the document, and those that hang from them alone: a record reaches its document
    // by the net as well as by its passage, and goes with the document whichever is left.
    assert.deepEqual(await left({ table: 'passages', constraint: 'passages_version_fk' }),
        { documents: 1, passages: 4, table_lines: 4, written_as_one: 1, records: 1, participants: 2 });
    assert.deepEqual(await left({ table: 'table_lines', constraint: 'table_lines_passage_fk' }),
        { documents: 1, passages: 2, table_lines: 4, written_as_one: 1, records: 1, participants: 2 });
    assert.deepEqual(await left({ table: 'written_as_one', constraint: 'written_as_one_version_fk' }),
        { documents: 1, passages: 2, table_lines: 2, written_as_one: 2, records: 1, participants: 2 });
    assert.deepEqual(await left({ table: 'record_participants', constraint: 'record_participants_record_fk' }),
        { documents: 1, passages: 2, table_lines: 2, written_as_one: 1, records: 1, participants: 4 });
});
