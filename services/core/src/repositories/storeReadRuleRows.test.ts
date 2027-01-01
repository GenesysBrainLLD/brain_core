// The rows every store's read is held to the kernel on (storeReadRule.test.ts, storeReadRulePassages.test.ts, storeReadRuleCounts.test.ts,
// storeReadRuleTools.test.ts, storeReadRuleComputation.test.ts, storeReadRuleFilters.test.ts, storeReadRuleModel.test.ts, which take them from
// here with the test below): a database of its own whose rows cross every condition (testing/readRuleCrossing.ts), each document two passages, three lines
// of two tables and two pairs of forms, each record two participants, each row a source or none, written last first, their ids repeated
// where the keys allow and their CHECKs dropped; every stored row and every fact of the kernel's read off it; the comparison of a read's
// rows with the kernel's answer, each row by its own key in the read's order; and the stores read through their documents, in three
// parts, each crossed with every reader in every scope by a suite of its own for how long they take (crossEveryReader). Invented values
// only; needs a server (testing/scratchDatabase.ts).

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type postgres from 'postgres';
import { MEMORY_READ_REFUSALS, decideMemoryRead, ownedBy, readerNamespace, type StoredMemoryReadFacts } from '../../../../packages/kernel-authorization/src/index.ts';
import { BASE_VOCABULARY } from '../catalog/typeContract.ts';
import { EMBEDDING_SPACE_STAMP } from '../embedding/space.ts';
import { ReadRuleDisagreement } from './statementFailures.ts';
import { EMBEDDING_DIMENSIONS } from '../schema/columns.ts';
import { documents, memories, recordTypes } from '../schema/index.ts';
import { jsonbAsStored } from './jsonbAsStored.ts';
import {
    documentReadFacts, memoryReadFactColumns, memoryReadFacts, readCountedPassages, readCountedTableLines, readDocuments, readNamePairs, readPassages,
    readTableLines, readTraversal, readWrittenAsOne, replacedDocuments, type Page, type StoreRead,
} from './storeReads.ts';
import { LIFECYCLES, LOCATIONS, OWNERS, PUBLICATIONS, READERS, SCOPES } from './testing/readRuleCrossing.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { sourceFingerprint } from './testing/sourceFingerprint.ts';

export let s: ScratchDatabase;
/** The forms every document writes as one: the pair the reads ask for, and another, also asked for beside it, so that the long form orders a document's two. */
export const ASKED = { long: `[ORGANIZATION_${'b'.repeat(16)}]`, short: 'QW' } as const;
export const OTHER = { long: `[ORGANIZATION_${'d'.repeat(16)}]`, short: 'ZX' } as const;
/** Each document's rows, each list in the order it is written: last first. A table's lines are in the passage of the table's number. */
export const ORDINALS = [2, 1] as const;
export const LINES = [[2, 1], [1, 2], [1, 1]] as const;
const PAIRS = [OTHER, ASKED] as const;
/** Each record's participants, in the order they are written, each with its place in the record: the second written is the first place. */
export const PARTICIPANTS = [[`[PERSON_${'c'.repeat(16)}]`, 2], [`[PERSON_${'a'.repeat(16)}]`, 1]] as const;
/** Each document's passages' text, and the fingerprint its first stage stores of them, which the commit holds to them (core.fingerprint_holds). */
export const NAMED = `[PERSON_${'e'.repeat(16)}]`;
/** Another person every passage names, a word of whose name has the key of a word of hers: a candidate, the second step of her names. */
export const KIN = `[PERSON_${'d'.repeat(16)}]`;
const PASSAGE_TEXT = `Quill and ${NAMED}, the parties, and ${KIN}, in a table.`;
/** The partial names' key every passage holds of the persons it names, and every record's unit, which the tools' reads find them by. */
export const NAME_KEY = `ml1_${'5'.repeat(64)}`;
export const UNIT = JSON.stringify(['event', PARTICIPANTS.map(([p]) => p).sort(), { name: 'the meeting' }]);
/** The locations whose records hold a vector: the search for the nearest crosses every other condition there. */
const WITH_VECTORS = 2;
export const VECTOR = `[${Array.from({ length: EMBEDDING_DIMENSIONS }, (_, i) => ((i % 7) + 1) / 8).join(',')}]`;
const FINGERPRINT = sourceFingerprint(ORDINALS.map((ordinal) => ({ ordinal, page: 1, isTable: true, text: PASSAGE_TEXT })));

/** The writes rows name: each document's page's and its brief's, and one each pair of records names. */
export const WRITE_FAMILY = 'f'.repeat(32);
export const KEY_ID = `${'k'.repeat(42)}A`;
/** A namespace, 16 lowercase hex: its kind's digit, then the row's number. */
export const nsOf = (kind: 1 | 2 | 3, n: number) => `${kind}${n.toString(16).padStart(15, '0')}`;
/** A dictionary's one piece, of gbc/1's shape under epoch 0. */
export const PIECE = Buffer.concat([Buffer.from([1]), Buffer.alloc(64)]);
/** Every namespace a row names, the namespaces each document's and each record's rows name, by its key. */
export let NAMESPACES: string[] = [];
export const NS_OF_DOCUMENT = new Map<string, readonly string[]>();
export const NS_OF_RECORD = new Map<string, string>();

/** What a row's write is, or none: each owner's rows of every publication hold each, their document's and its records alike. */
export const WRITINGS = ['document', 'said', null] as const;
/** What a version a reader sees is: one of its two sources, which a version always holds (documents_provenance_chk); a record of no document none. */
const DOCUMENT_WRITINGS = ['document', 'said'] as const;

/**
 * Every document's id, once, and every record's address: the reads below ask for them all. The ids are in the order the database sorts them
 * in: the scan of an index sorts its list each time it starts, once a document in a nested loop, and one in order costs it a single pass.
 */
export let DOCUMENT_IDS: string[] = [];
export const RECORDS: Array<{ clusterId: string; memoryId: string }> = [];
export let documentCount = 0;
let recordCount = 0;

export type DocumentAddress = { projectId: string; clusterId: string; documentId: string };
type RecordAddress = { projectId: string; clusterId: string; memoryId: string };
export const documentKey = (r: DocumentAddress) => JSON.stringify([r.projectId, r.clusterId, r.documentId]);
export const recordKey = (r: RecordAddress) => JSON.stringify([r.projectId, r.clusterId, r.memoryId]);
/** A row's own key: the document or the record it is read through, and what tells it from that one's other rows. */
export const passageKey = (r: DocumentAddress & { ordinal: number }) => JSON.stringify([r.projectId, r.clusterId, r.documentId, r.ordinal]);
export const lineKey = (r: DocumentAddress & { tableNo: number; lineNo: number }) =>
    JSON.stringify([r.projectId, r.clusterId, r.documentId, r.tableNo, r.lineNo]);
export const formKey = (r: DocumentAddress & { longForm: string; shortForm: string }) =>
    JSON.stringify([r.projectId, r.clusterId, r.documentId, r.longForm, r.shortForm]);
export const participantKey = (r: RecordAddress & { ordinal: number; participant: string; role: string }) =>
    JSON.stringify([r.projectId, r.clusterId, r.memoryId, r.ordinal, r.participant, r.role]);

/** A stored row, keyed as a read's row is, with the key of the document or the record it is read through. */
export type Stored = { readonly key: string; readonly parent: string };
/** Every stored row of each store, in the order its read states, and the kernel's facts of every document and record. */
export let STORED: { documents: Stored[]; passages: Stored[]; lines: Stored[]; forms: Array<Stored & { forms: readonly string[] }>; participants: Stored[]; records: Stored[] };
export let FACTS: { documents: Map<string, StoredMemoryReadFacts>; records: Map<string, StoredMemoryReadFacts> };
/** The records that hold a vector, by key. */
export let WITH_A_VECTOR = new Set<string>();

/** An id as a location spells it, the `n`th of its counter: as the schema requires, with a '/', or in decimal digits. */
function spelled(ids: 'hex' | 'slash' | 'decimal', n: number, prefix: string): string {
    if (ids === 'decimal') return (10n ** 31n + BigInt(n)).toString();
    const hex = n.toString(16).padStart(32, '0');
    return ids === 'hex' ? `${prefix}${hex}` : `${prefix}${hex.slice(0, 16)}/${hex.slice(16)}`;
}

/** The rows of the location `at` in columns that list every location's, one location's after another's, as many each. */
function ofLocation(columns: Readonly<Record<string, Array<string | null>>>, at: number): Record<string, Array<string | null>> {
    return Object.fromEntries(Object.entries(columns).map(([name, rows]) => {
        const each = rows.length / LOCATIONS.length;
        return [name, rows.slice(at * each, (at + 1) * each)];
    }));
}

/** Namespaces, each a write's with its dictionary of one piece, in its row's project and Space. */
export async function namespaces(tx: postgres.TransactionSql, projects: readonly string[], clusters: readonly string[], ns: readonly string[]) {
    await tx`
        INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by)
        SELECT p, n, 'family', c, ${WRITE_FAMILY}, 'TEST' FROM unnest(${projects}::text[], ${clusters}::text[], ${ns}::text[]) AS t(p, c, n)`;
    await tx`
        INSERT INTO core.family_tier3_dictionaries (project_id, ns, piece, piece_count, cluster_id, memory_id, ciphertext)
        SELECT p, n, 1, 1, c, ${WRITE_FAMILY}, ${PIECE} FROM unnest(${projects}::text[], ${clusters}::text[], ${ns}::text[]) AS t(p, c, n)`;
}

/**
 * The tables these rows fill brought to rest, vacuumed and analyzed: after every writing, here and in a suite that writes more, so that a
 * visit of autovacuum's, whenever it comes, finds nothing to do and turns no read's plan. On no statistics, or on those of a part of the
 * rows, the planner expects one row where a reader has hundreds and reads another table again for each; and while the last entries of a
 * tag's index wait to be merged, it takes that index for a dearer one than it is.
 */
export async function settled(): Promise<void> {
    await s.sql`VACUUM (ANALYZE) core.documents, core.passages, core.table_lines, core.written_as_one, core.memories, core.record_participants, core.record_vectors,
                    core.tier3_namespaces, core.family_tier3_dictionaries`;
}

before(async () => {
    s = await createScratchDatabase();
    for (const [table, constraint] of [['projects', 'projects_project_id_format'], ['clusters', 'clusters_cluster_id_format'],
        ['documents', 'documents_document_id_chk'], ['documents', 'documents_owner_id_format_chk'],
        // A record names its document's id as its document is spelled, so the form of that id goes with the documents'.
        ['memories', 'memories_memory_id_hex32'], ['memories', 'memories_owner_id_format_chk'], ['memories', 'memories_document_chk']]) {
        await s.sql.unsafe(`ALTER TABLE core.${table} DROP CONSTRAINT ${constraint}`);
    }
    await s.sql`INSERT INTO core.users (subject) VALUES ('subject-a')`;
    for (const projectId of new Set(LOCATIONS.map(([projectId]) => projectId))) {
        await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${projectId}, 'subject-a', 'Read rule')`;
    }
    for (const [projectId, clusterId] of LOCATIONS) {
        await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${projectId}, ${clusterId}, 'A Space')
                    ON CONFLICT DO NOTHING`;
    }
    // Documents: every location, owner and publication; a document's id counted in its project, so that each project spells the same ids.
    const doc: Record<string, Array<string | null>> = { project: [], cluster: [], id: [], ownerKind: [], owner: [], source: [], writing: [], publication: [], pageNs: [], briefNs: [] };
    const nextInProject = new Map<string, number>();
    let source = 1;
    for (const [projectId, clusterId, ids] of LOCATIONS) {
        for (const [o, [ownerKind, ownerId]] of OWNERS.entries()) {
            for (const [p, [, text]] of PUBLICATIONS.entries()) {
                const n = (nextInProject.get(projectId) ?? 0) + 1;
                nextInProject.set(projectId, n);
                const documentId = spelled(ids, n, 'doc_');
                doc.project.push(projectId);
                doc.cluster.push(clusterId);
                doc.id.push(documentId);
                doc.ownerKind.push(ownerKind);
                doc.owner.push(ownerId);
                doc.source.push(`pdf_${(source++).toString(16).padStart(16, '0')}`);
                doc.writing.push(DOCUMENT_WRITINGS[(o + p) % DOCUMENT_WRITINGS.length]!);
                doc.publication.push(text({ projectId, clusterId, ownerId, memoryId: documentId }));
            }
        }
    }
    documentCount = doc.id.length;
    // Each document's page's write and its brief's, each a namespace with its dictionary in the document's Space.
    doc.pageNs = doc.id.map((_, i) => nsOf(1, i));
    doc.briefNs = doc.id.map((_, i) => nsOf(2, i));
    doc.id.forEach((_, i) => NS_OF_DOCUMENT.set(documentKey({ projectId: doc.project[i]!, clusterId: doc.cluster[i]!, documentId: doc.id[i]! }), [doc.pageNs![i]!, doc.briefNs![i]!]));
    // Every document's second stage, its rows written after the transitions, as a stage writes its own
    // (core.written_in_a_transition): its passages, which name its page's write, and its brief, which names its own. Its version's
    // ticket its receipt's, as its first stage commits it (documentStages.ts), so that the lines' read orders them by their receipts.
    // A transaction a location: for each row written, the commit reads the list of the documents its transaction moved, whole, so that one
    // transaction of them all would take a time that grows with their square, where a stage's moves one document.
    for (const at of LOCATIONS.keys()) await s.sql.begin(async (tx) => {
        const d = ofLocation(doc, at);
        await namespaces(tx, [...d.project, ...d.project] as string[], [...d.cluster, ...d.cluster] as string[], [...d.pageNs!, ...d.briefNs!] as string[]);
        await tx`
            INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version, version, stage,
                                        source_fingerprint, erasure_mark, space_publication, brief, brief_ns, brief_residue, source, version_at, received_ticket,
                                        version_ticket, speaker)
            SELECT p, c, d, ok, o, sd, 1, 1, 2, ${FINGERPRINT}, '{1,2,0}', pu::jsonb, '{"title": "A brief"}', b,
                   '{"unread": 0, "dropped": 0, "tooLong": 0, "bare": 0, "cut": 0, "said": 0}', w, now(), tk, tk, 'person'
            FROM (SELECT u.*, pg_catalog.nextval('core.receipt_tickets'::pg_catalog.regclass) AS tk
                  FROM unnest(${d.project}::text[], ${d.cluster}::text[], ${d.id}::text[], ${d.ownerKind}::text[], ${d.owner}::text[],
                              ${d.source}::text[], ${d.publication}::text[], ${d.briefNs}::text[], ${d.writing}::text[]) AS u(p, c, d, ok, o, sd, pu, b, w)) AS t`;
        // Analyzed as soon as there are some: a session keeps the plan it first makes of a key's check, and for a few documents of no
        // statistics that plan reads a project's one by one.
        if (at === 0) await tx`ANALYZE core.documents`;
        // Each document's rows, a statement a row of it, last first: the passages, the lines of its two tables -- two of table 1, one of
        // table 2, so that the line orders a table's lines and the table orders line 2 of table 1 before line 1 of table 2 --, the forms.
        for (const ordinal of ORDINALS) {
            await tx`
                INSERT INTO core.passages (project_id, document_id, version, ordinal, page, text, is_table, tags, mention_lookup, space_key, tier3_ns)
                SELECT p, d, 1, ${ordinal}::int, 1, ${PASSAGE_TEXT}, true, ARRAY[${NAMED}::text, ${KIN}::text],
                       ${tx.json([{ key: NAME_KEY, anchor: NAMED, component: 'surname' }, { key: NAME_KEY, anchor: KIN, component: 'first' }])},
                       pg_catalog.md5(p || '/' || c), n
                FROM unnest(${d.project}::text[], ${d.id}::text[], ${d.cluster}::text[], ${d.pageNs}::text[]) AS t(p, d, c, n)`;
        }
        for (const [tableNo, lineNo] of LINES) {
            await tx`
                INSERT INTO core.table_lines (project_id, document_id, table_no, line_no, page, ordinal, cells)
                SELECT p, d, ${tableNo}::int, ${lineNo}::int, 1, ${tableNo}::int, ARRAY['Quill', 'Wren']::text[]
                FROM unnest(${d.project}::text[], ${d.id}::text[]) AS t(p, d)`;
        }
        for (const pair of PAIRS) {
            await tx`
                INSERT INTO core.written_as_one (project_id, document_id, version, long_form, short_form)
                SELECT p, d, 1, ${pair.long}, ${pair.short}
                FROM unnest(${d.project}::text[], ${d.id}::text[]) AS t(p, d)`;
        }
    });
    // Records: every location, owner, lifecycle and publication, twice, two records of one write; a record's id counted at its location,
    // so that every location spells the same ids.
    const rec: Record<string, Array<string | null>> = {
        project: [], cluster: [], id: [], ownerKind: [], owner: [], deleted: [], claim: [], publication: [], vector: [], ns: [], writing: [], document: [],
    };
    for (const [at, [projectId, clusterId, ids]] of LOCATIONS.entries()) {
        let n = 0;
        for (const [o, [ownerKind, ownerId]] of OWNERS.entries()) {
            for (const [l, lifecycle] of LIFECYCLES.entries()) {
                for (const [p, [, text]] of PUBLICATIONS.entries()) {
                    const first = spelled(ids, ++n, '');
                    const second = spelled(ids, ++n, '');
                    for (const memoryId of [first, second]) {
                        rec.project.push(projectId);
                        rec.cluster.push(clusterId);
                        rec.id.push(memoryId);
                        rec.ownerKind.push(ownerKind);
                        rec.owner.push(ownerId);
                        rec.deleted.push(lifecycle.deletedAt);
                        rec.claim.push(lifecycle.deletionClaim);
                        rec.publication.push(text({ projectId, clusterId, ownerId, memoryId }));
                        rec.vector.push(at < WITH_VECTORS ? VECTOR : null);
                        rec.writing.push(WRITINGS[(o + l + p) % WRITINGS.length]!);
                        // Its document the one of its location, owner and publication, as a typed record rides on its document.
                        rec.document.push(doc.id[(at * OWNERS.length + o) * PUBLICATIONS.length + p]!);
                    }
                }
            }
        }
    }
    recordCount = rec.id.length;
    for (let i = 0; i < recordCount; i++) RECORDS.push({ clusterId: rec.cluster[i]!, memoryId: rec.id[i]! });
    // A write of two records, both naming its one namespace, its dictionary in their Space.
    rec.ns = rec.id.map((_, i) => nsOf(3, Math.floor(i / 2)));
    rec.id.forEach((_, i) => NS_OF_RECORD.set(recordKey({ projectId: rec.project[i]!, clusterId: rec.cluster[i]!, memoryId: rec.id[i]! }), rec.ns![i]!));
    const pairs = rec.id.flatMap((_, i) => (i % 2 === 0 ? [i] : []));
    await s.sql.begin((tx) => namespaces(tx, pairs.map((i) => rec.project[i]!), pairs.map((i) => rec.cluster[i]!), pairs.map((i) => rec.ns![i]!)));
    NAMESPACES = [...NS_OF_DOCUMENT.values()].flat().concat([...new Set(NS_OF_RECORD.values())]);
    // The wraps of each Space's epoch 0, in service: what opens every dictionary of it.
    await s.sql`
        INSERT INTO core.enclave_wraps (project_id, purpose, cluster_id, scope, counter, key_id, ciphertext)
        SELECT DISTINCT p, 2, c, c, 0, ${KEY_ID}, pg_catalog.decode(pg_catalog.repeat('ab', 60), 'hex')
        FROM unnest(${LOCATIONS.map(([projectId]) => projectId)}::text[], ${LOCATIONS.map(([, clusterId]) => clusterId)}::text[]) AS t(p, c)`;
    // Of a type of each project's catalog, each naming its participants, of one unit and one year, a vector where its location has one.
    const event = BASE_VOCABULARY.find((type) => type.typeName === 'event')!;
    await s.db.insert(recordTypes).values([...new Set(LOCATIONS.map(([projectId]) => projectId))].map((projectId) => ({ ...event, projectId })));
    // Every document's third stage, its records and their participants written after the transitions, a transaction a location as above.
    for (const at of LOCATIONS.keys()) await s.sql.begin(async (tx) => {
        const [d, r] = [ofLocation(doc, at), ofLocation(rec, at)];
        await tx`UPDATE core.documents SET stage = 3, erasure_mark = '{1,3,0}', records_mark = 0, coverage = '{}'::jsonb,
                     records_residue = '{"sections": 1, "unread": 0, "saturated": 0, "beyondBound": 0, "refused": 0, "tooLong": 0, "dropped": 0, "typesAtBound": 0, "typesRefused": {}}'::jsonb
                 WHERE project_id = ${LOCATIONS[at]![0]} AND document_id = ANY(${d.id}::text[])`;
        await tx`
            INSERT INTO core.memories (project_id, cluster_id, memory_id, owner_kind, owner_id, memory_type, deleted_at,
                                       deletion_claim, space_publication, type_version, type_id, tags, unit_key, event_period, event_period_label, tier3_ns, source,
                                       document_id, document_version, source_fingerprint, passage_ordinal, erasure_mark)
            SELECT p, c, i, ok, o, 'event', d, cl, pu::jsonb, 1, (SELECT t.type_id FROM core.record_types AS t WHERE t.project_id = p AND t.type_name = 'event'),
                   ${PARTICIPANTS.map(([participant]) => participant).sort()}::text[], ${UNIT}::text::jsonb,
                   '[2023-01-01,2023-12-31]', 'the year', n, w, doc, 1, ${FINGERPRINT}, 1, 0
            FROM unnest(${r.project}::text[], ${r.cluster}::text[], ${r.id}::text[], ${r.ownerKind}::text[],
                        ${r.owner}::text[], ${r.deleted}::timestamptz[], ${r.claim}::text[], ${r.publication}::text[], ${r.ns}::text[], ${r.writing}::text[],
                        ${r.document}::text[])
                 AS t(p, c, i, ok, o, d, cl, pu, n, w, doc)`;
        for (const [participant, ordinal] of PARTICIPANTS) {
            await tx`
                INSERT INTO core.record_participants (project_id, cluster_id, memory_id, ordinal, participant, role)
                SELECT p, c, i, ${ordinal}::int, ${participant}, 'party'
                FROM unnest(${r.project}::text[], ${r.cluster}::text[], ${r.id}::text[]) AS t(p, c, i)`;
        }
    });
    // Each record's row in its Space's partition of the vectors, its vector where its location has one.
    await s.sql`
        INSERT INTO core.record_vectors (space_key, project_id, cluster_id, memory_id, embedding, embedding_model)
        SELECT md5(p || '/' || c), p, c, i, v::extensions.vector, CASE WHEN v IS NULL THEN NULL ELSE ${EMBEDDING_SPACE_STAMP} END
        FROM unnest(${rec.project}::text[], ${rec.cluster}::text[], ${rec.id}::text[], ${rec.vector}::text[]) AS t(p, c, i, v)`;
    await settled();
    // What the reads are held to: the kernel's facts of each document and record, as the reads derive them, read off the tables; and
    // every stored row of each store in the order its read states, the project last, where a read reads one.
    FACTS = {
        documents: new Map((await storedDocuments()).map((r) => [documentKey(r), documentReadFacts(r)])),
        records: new Map((await s.db.select(memoryReadFactColumns).from(memories)).map((r) => [recordKey(r), memoryReadFacts(r)])),
    };
    type Row = DocumentAddress & RecordAddress & { ordinal: number; tableNo: number; lineNo: number; longForm: string; shortForm: string;
        participant: string; role: string };
    const ofDocuments = (rows: readonly Row[], key: (row: Row) => string) => rows.map((r) => ({ key: key(r), parent: documentKey(r) }));
    STORED = {
        documents: ofDocuments(await s.sql<Row[]>`
            SELECT project_id AS "projectId", cluster_id AS "clusterId", document_id AS "documentId"
            FROM core.documents ORDER BY document_id, project_id`, documentKey),
        passages: ofDocuments(await s.sql<Row[]>`
            SELECT p.project_id AS "projectId", d.cluster_id AS "clusterId", p.document_id AS "documentId", p.ordinal
            FROM core.passages p JOIN core.documents d ON d.project_id = p.project_id AND d.document_id = p.document_id
            ORDER BY p.document_id, p.ordinal, p.project_id`, passageKey),
        lines: ofDocuments(await s.sql<Row[]>`
            SELECT l.project_id AS "projectId", d.cluster_id AS "clusterId", l.document_id AS "documentId", l.table_no AS "tableNo",
                   l.line_no AS "lineNo"
            FROM core.table_lines l JOIN core.documents d ON d.project_id = l.project_id AND d.document_id = l.document_id
            ORDER BY l.document_id, l.table_no, l.line_no, l.project_id`, lineKey),
        forms: (await s.sql<Row[]>`
            SELECT f.project_id AS "projectId", d.cluster_id AS "clusterId", f.document_id AS "documentId", f.long_form AS "longForm",
                   f.short_form AS "shortForm"
            FROM core.written_as_one f JOIN core.documents d ON d.project_id = f.project_id AND d.document_id = f.document_id
            ORDER BY f.document_id, f.long_form, f.short_form, f.project_id`)
            .map((r) => ({ key: formKey(r), parent: documentKey(r), forms: [r.longForm, r.shortForm] })),
        participants: (await s.sql<Row[]>`
            SELECT project_id AS "projectId", cluster_id AS "clusterId", memory_id AS "memoryId", ordinal, participant, role
            FROM core.record_participants ORDER BY cluster_id, memory_id, ordinal, project_id`)
            .map((r) => ({ key: participantKey(r), parent: recordKey(r) })),
        records: (await s.sql<Row[]>`
            SELECT project_id AS "projectId", cluster_id AS "clusterId", memory_id AS "memoryId" FROM core.memories ORDER BY cluster_id, memory_id, project_id`)
            .map((r) => ({ key: recordKey(r), parent: recordKey(r) })),
    };
    DOCUMENT_IDS = [...new Set(STORED.documents.map(({ key }) => (JSON.parse(key) as string[])[2]!))];
    WITH_A_VECTOR = new Set((await s.sql<Row[]>`
        SELECT project_id AS "projectId", cluster_id AS "clusterId", memory_id AS "memoryId" FROM core.record_vectors WHERE embedding IS NOT NULL`).map(recordKey));
});

/** Every row a paged read gives, page after page from its first, each page handed the key the one before ended on. */
export async function allPages<T, K>(page: (after: never) => Promise<Page<T, K>>): Promise<T[]> {
    const rows: T[] = [];
    let after: K | undefined;
    for (let n = 0; ; n++) {
        assert.ok(n < 10_000, 'a read with no last page');
        const got = await page(after as never);
        rows.push(...got.rows);
        if (got.next === null) return rows;
        after = got.next;
    }
}
/** A page's bounds for a read of every row: its key to resume after, and as many rows as a page holds. */
export const all = (after: never) => ({ after, rows: 1000 });
after(async () => { await s?.drop(); });

/** What a read answers, or the read's failure as the suite's, naming the store, the reader and the scope. */
export async function answered<T>(where: string, run: () => Promise<T>): Promise<T> {
    try {
        return await run();
    } catch (error) {
        if (error instanceof ReadRuleDisagreement) assert.fail(`${where}: the read returned a row the kernel refuses`);
        throw error;
    }
}

/** A key as a failure names it: a Space's id runs to 1500 characters. */
const shown = (key: string | undefined) => (key !== undefined && key.length > 160 ? `${key.slice(0, 160)}...` : String(key));

/**
 * A read's rows against the kernel's answer, row by row: every stored row of a document or a record the kernel allows -- `allowed`, the
 * keys of the documents or records it allows --, returned once, in the order the read states, and no other row. `stored` is every row
 * the read may answer with, in that order. Fails on the first row they answer differently, naming it and its parent's facts.
 */
export function agree(where: string, returned: readonly string[], stored: readonly Stored[], allowed: ReadonlySet<string>,
    facts: ReadonlyMap<string, StoredMemoryReadFacts>) {
    const keys = new Set<string>();
    for (const key of returned) {
        if (keys.has(key)) assert.fail(`${where}: a row is returned more than once: ${shown(key)}`);
        keys.add(key);
    }
    for (const row of stored) {
        if (keys.has(row.key) !== allowed.has(row.parent)) {
            const { spacePublication, ...rest } = facts.get(row.parent)!;
            assert.fail(`${where}: the read says ${keys.has(row.key)}, the kernel ${allowed.has(row.parent)}, for the row ${shown(row.key)} of `
                + `${JSON.stringify({ ...rest, clusterId: shown(rest.clusterId), ownerId: rest.ownerId.slice(0, 24), spacePublication })}`);
        }
    }
    // Every row the kernel allows is returned once, so a row more is one the store does not hold: a join that made it.
    const expected = stored.filter((row) => allowed.has(row.parent)).map((row) => row.key);
    assert.equal(returned.length, expected.length, `${where}: a row returned that the store does not hold`);
    const at = returned.findIndex((key, i) => key !== expected[i]);
    assert.equal(at, -1, `${where}: a row out of the read's order: ${shown(returned[at])} where ${shown(expected[at])} comes`);
}

export const storedDocuments = () => s.db.select({
    projectId: documents.projectId,
    clusterId: documents.clusterId,
    documentId: documents.documentId,
    ownerKind: documents.ownerKind,
    ownerId: documents.ownerId,
    spacePublication: jsonbAsStored(documents.spacePublication),
    withheldAt: documents.withheldAt,
}).from(documents);

/** A read's rows, each with its own key. */
type Keyed = DocumentAddress & { readonly key: string };
const keyed = <R extends DocumentAddress>(rows: readonly R[], key: (row: R) => string): Array<R & { key: string }> =>
    rows.map((row) => ({ ...row, key: key(row) }));

/** A store read through its documents: its read, its rows keyed, of the documents asked for; and the stored rows it may answer with. */
export type ThroughDocuments = {
    readonly store: string;
    readonly run: (read: StoreRead, documentIds: readonly string[]) => Promise<Keyed[]>;
    readonly stored: () => readonly Stored[];
};

/** The documents and their passages: the documents' own rows, the passages, those naming a person, and her names' two steps. */
export const DOCUMENTS_AND_PASSAGES: readonly ThroughDocuments[] = [
    { store: 'documents', run: async (read, documentIds) => keyed(await allPages((after) => readDocuments(s.db, { ...read, documentIds, take: all(after) })), documentKey),
        stored: () => STORED.documents },
    { store: 'passages', run: async (read, documentIds) => keyed(await allPages((after) => readPassages(s.db, { ...read, documentIds, take: all(after) })), passageKey),
        stored: () => STORED.passages },
    // The documents a write names as replaced, which its second statement reads in no order of its own (maskedIngest.ts): taken in the stored rows'.
    { store: 'the documents a write names as replaced', run: async (read, documentIds) => {
        const at = new Map(STORED.documents.map((row, i) => [row.key, i]));
        const rows = await replacedDocuments(s.db, { ...read, documentIds });
        return keyed([...rows].sort((a, b) => (at.get(documentKey(a)) ?? -1) - (at.get(documentKey(b)) ?? -1)), documentKey);
    }, stored: () => STORED.documents },
    { store: 'passages naming a person', run: async (read, documentIds) => keyed(await allPages((after) => readPassages(s.db, { ...read, documentIds, tag: NAMED, take: all(after) })),
        passageKey), stored: () => STORED.passages },
    // Her names' two steps of one read: the passages that hold her partial names, then those that hold another person's under her keys.
    ...[1, 2].map((step) => ({
        store: step === 1 ? 'the passages that hold a person\'s partial names' : 'the passages that hold a key of hers, of another person\'s name',
        run: async (read: StoreRead, documentIds: readonly string[]) => keyed((await allPages((after) => readNamePairs(s.db, { ...read, tag: NAMED, take: all(after) })))
            .filter((r) => r.step === step && documentIds.includes(r.documentId)), passageKey),
        stored: () => STORED.passages,
    })),
];
/** The pages read with their counts, in one statement: of the passages naming a person, and of the table lines. */
export const COUNTED_PAGES: readonly ThroughDocuments[] = [
    { store: 'passages naming a person, each page with its count', run: async (read, documentIds) => keyed(await allPages((after) =>
        readCountedPassages(s.db, { ...read, documentIds, tag: NAMED, take: all(after) })), passageKey), stored: () => STORED.passages },
    { store: 'table lines, each page with its counts', run: async (read, documentIds) => keyed(await allPages((after) =>
        readCountedTableLines(s.db, { ...read, documentIds, take: all(after) })), lineKey), stored: () => STORED.lines },
];
/** The table lines, those holding a word, and the forms the documents write as one, read by form. */
export const LINES_AND_FORMS: readonly ThroughDocuments[] = [
    { store: 'table lines', run: async (read, documentIds) => keyed(await allPages((after) => readTableLines(s.db, { ...read, documentIds, take: all(after) })), lineKey),
        stored: () => STORED.lines },
    { store: 'table lines holding a word, one of two, and a cell under its column', run: async (read, documentIds) => keyed(await allPages((after) =>
        readTableLines(s.db, { ...read, documentIds, containsAll: ['quill'], containsAny: ['WREN', 'nobody'], take: all(after) })), lineKey), stored: () => STORED.lines },
    ...[[ASKED.long], [ASKED.short], [ASKED.long, OTHER.short]].map((forms: readonly string[]) => ({
        store: `forms written as one with ${forms.join(' or ')}`,
        run: (read: StoreRead, documentIds: readonly string[]) => formsOf(read, forms, documentIds),
        stored: () => STORED.forms.filter((row) => row.forms.some((form) => forms.includes(form))),
    })),
];
/** Every store read through its documents. */
export const THROUGH_DOCUMENTS: readonly ThroughDocuments[] = [...DOCUMENTS_AND_PASSAGES, ...COUNTED_PAGES, ...LINES_AND_FORMS];

/**
 * Every record's participants, as a traversal from the participant every record lists first reads them beside each record it keeps, each
 * with its place: their first PARTICIPANTS.length, in their order, every one of a record.
 */
export async function participantsOf(read: StoreRead) {
    const first = PARTICIPANTS.find(([, ordinal]) => ordinal === 1)![0];
    const { rows } = await readTraversal(s.db, { ...read, start: first, depth: 1, cap: 100_000, participants: PARTICIPANTS.length });
    assert.ok(rows.every((r) => r.participantsOfRecord === PARTICIPANTS.length), 'every participant of a record shown');
    return rows.flatMap((r) => (r.participants ?? []).map((p, i) => ({ ...r, ...p, ordinal: i + 1 })));
}

/** The forms written as one with a form of `forms`, of the documents asked for: the read asks for forms, never documents. */
async function formsOf(read: StoreRead, forms: readonly string[], documentIds: readonly string[]) {
    const asked = new Set(documentIds);
    return keyed((await allPages((after) => readWrittenAsOne(s.db, { ...read, forms, take: all(after) }))).filter((r) => asked.has(r.documentId)), formKey);
}

/**
 * Each store of `stores` read for every reader in every scope, every document asked for, and with `participants` the participants of
 * every record, read beside each record a traversal from their first reaches: each read's rows held to the kernel's answer, row by row
 * (agree), and the kernel's answers held not vacuous.
 */
export async function crossEveryReader(stores: readonly ThroughDocuments[], { participants = false }: { readonly participants?: boolean } = {}): Promise<void> {
    const seen = { documents: { as: new Set<string>(), reasons: new Set<string>() }, records: { as: new Set<string>(), reasons: new Set<string>() } };
    const coned = new Map<string, Set<string>>();
    /** What became of a key's own rows: read as its own, read as published, or refused, and why. */
    const keysOwn = new Set<string>();
    for (const [readerName, reader] of READERS) {
        const cone = reader.kind === 'delegated_namespace' && reader.namespace.kind === 'app' && reader.readSpaceIds.length > 0 ? new Set<string>() : null;
        if (cone !== null) coned.set(readerName, cone);
        for (const scope of SCOPES) {
            const read: StoreRead = { reader, scope };
            const at = `${readerName} in ${JSON.stringify(scope)}`;
            const allowed = (facts: ReadonlyMap<string, StoredMemoryReadFacts>, into: typeof seen.documents) => {
                const keys = new Set<string>();
                for (const [key, row] of facts) {
                    const decision = decideMemoryRead(row, reader, scope);
                    if (decision.readable) { keys.add(key); into.as.add(decision.as); } else into.reasons.add(decision.reason);
                    cone?.add(decision.readable ? decision.as : decision.reason);
                    if (reader.kind === 'delegated_namespace' && ownedBy(row, readerNamespace(reader))) keysOwn.add(decision.readable ? decision.as : decision.reason);
                }
                return keys;
            };
            const documentsAllowed = allowed(FACTS.documents, seen.documents);
            for (const { store, run, stored } of stores) {
                const rows = await answered(`${store}: ${at}`, () => run(read, DOCUMENT_IDS));
                agree(`${store}: ${at}`, rows.map((r) => r.key), stored(), documentsAllowed, FACTS.documents);
            }
            if (!participants) continue;
            const recordsAllowed = allowed(FACTS.records, seen.records);
            const rows = await answered(`participants: ${at}`, () => participantsOf(read));
            agree(`participants: ${at}`, rows.map(participantKey), STORED.participants, recordsAllowed, FACTS.records);
        }
    }
    // Not vacuous: both answers were given, for both reasons a row is readable, and every refusal was met -- for a document, every
    // refusal but the tombstone's, since a document is deleted, never tombstoned; each key's read cone read a published row and was
    // refused one in a Space of the read it does not name; and a key's own rows were read as its own in its write cone, and outside it
    // the private refused and, in its read cone, the published read as published.
    for (const [readerName, met] of coned) {
        assert.ok(met.has('space_published') && met.has('published_outside_the_read_spaces'), `${readerName}: ${[...met].sort().join(', ')}`);
    }
    assert.deepEqual([...keysOwn].filter((met) => ['own', 'space_published', 'private_outside_the_write_spaces'].includes(met)).sort(),
        ['own', 'private_outside_the_write_spaces', 'space_published'], [...keysOwn].sort().join(', '));
    assert.deepEqual([...seen.documents.as].sort(), ['own', 'space_published']);
    assert.deepEqual([...seen.documents.reasons].sort(), MEMORY_READ_REFUSALS.filter((reason) => reason !== 'memory_deleted').sort());
    if (!participants) return;
    assert.deepEqual([...seen.records.as].sort(), ['own', 'space_published']);
    assert.deepEqual([...seen.records.reasons].sort(), [...MEMORY_READ_REFUSALS].sort());
}

test('the fixture crosses every condition: each location, owner and publication for a document, and each lifecycle too for a record', async () => {
    assert.equal(documentCount, LOCATIONS.length * OWNERS.length * PUBLICATIONS.length);
    assert.equal(recordCount, LOCATIONS.length * OWNERS.length * LIFECYCLES.length * PUBLICATIONS.length * 2);
    const [counts] = await s.sql`
        SELECT (SELECT count(*) FROM core.documents)::int AS documents, (SELECT count(*) FROM core.passages)::int AS passages,
               (SELECT count(*) FROM core.table_lines)::int AS lines, (SELECT count(*) FROM core.written_as_one)::int AS forms,
               (SELECT count(*) FROM core.memories)::int AS records, (SELECT count(*) FROM core.record_participants)::int AS participants`;
    assert.deepEqual({ ...counts }, {
        documents: documentCount, passages: ORDINALS.length * documentCount, lines: LINES.length * documentCount,
        forms: PAIRS.length * documentCount, records: recordCount, participants: PARTICIPANTS.length * recordCount,
    });
    assert.deepEqual([FACTS.documents.size, FACTS.records.size], [documentCount, recordCount]);
    // The ids repeat where the keys allow it: a document's in more than one project, a record's at more than one location.
    assert.ok(DOCUMENT_IDS.length < documentCount, 'a document id is spelled in two projects');
    assert.ok(new Set(RECORDS.map((r) => r.memoryId)).size < recordCount, 'a record id is spelled at two locations');
});
