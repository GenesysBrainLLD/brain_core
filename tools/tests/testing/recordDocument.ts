// A typed record as a suite writes it, on a document of its own (core.memories, memories_type_version_chk: a typed record rides on its
// document, the one its third stage wrote it of): the document's receipt, then one transaction that moves the document's row to its third
// stage as a stage's transition does (core.written_in_a_transition), writes one passage of the record's words, the record with the five
// columns of its document, and whatever the suite writes beside it. A memory its writer said, received at `at`, published where the record is.
// The suites' alone, under tools/ as tools/sealed/testing/toolRows.ts: it writes the stores as SQL text, which no module that ships may
// (services/core/src/repositories/coreMemoriesInSqlText.test.ts).

import { createHash } from 'node:crypto';
import { spacePublicationOf } from '../../../packages/kernel-authorization/src/index.ts';
import type { ScratchDatabase } from '../../../services/core/src/repositories/testing/scratchDatabase.ts';

/** The suite's raw client and a transaction of it, as its scratch database hands them: no driver is imported outside the repositories. */
type Sql = ScratchDatabase['sql'];
type TransactionSql = Parameters<Parameters<Sql['begin']>[1]>[0];

/** The passage every such document holds: words of no tag, so that it names nothing its record does not (passages_tags_hold_chk). */
const SAID = 'TEST A memory said, its records its own.';

/** A record's row as the suite writes it: the columns core.memories takes, its own; its document's five added here. */
export type RecordRow = Readonly<Record<string, unknown>> & {
    readonly project_id: string; readonly cluster_id: string; readonly memory_id: string; readonly owner_kind: string; readonly owner_id: string;
    readonly content: string; readonly space_publication?: unknown;
};

/** A record's document's id: the core's form, of the record's project and id, so that the suite finds it again. */
export const documentOfRecord = (projectId: string, memoryId: string): string => `doc_${createHash('md5').update(`${projectId}/${memoryId}`).digest('hex')}`;

/** The document's receipt, its third stage's transition and its passage, then the record and what `beside` writes, in that transaction. */
export async function recordOnDocument(sql: Sql, record: RecordRow, options: {
    readonly at?: Date; readonly ticket?: number; readonly beside?: (tx: TransactionSql) => Promise<void>;
} = {}): Promise<{ readonly documentId: string }> {
    const documentId = documentOfRecord(record.project_id, record.memory_id);
    const fingerprint = createHash('sha256').update(documentId).digest('hex');
    const published = record.space_publication !== null && record.space_publication !== undefined;
    const publication = published ? spacePublicationOf({ projectId: record.project_id, clusterId: record.cluster_id, ownerId: record.owner_id, memoryId: documentId, sourceDigest: fingerprint }) : null;
    await sql`INSERT INTO core.documents ${sql({ project_id: record.project_id, cluster_id: record.cluster_id, document_id: documentId, owner_kind: record.owner_kind,
        owner_id: record.owner_id, source_doc: `mem_${documentId.slice(4)}`, received_version: 1 })}`;
    await sql.begin(async (tx) => {
        await tx`UPDATE core.documents SET version = 1, stage = 3, version_at = ${(options.at ?? new Date(Date.UTC(2026, 10, 16, 12))).toISOString()}::timestamptz,
                     version_ticket = ${options.ticket ?? 1}, speaker = 'person', source = 'said', source_fingerprint = ${fingerprint}, erasure_mark = ${[1, 3, 0]},
                     records_mark = 0, coverage = ${tx.json({})}, space_publication = ${publication === null ? null : tx.json(publication as never)},
                     records_residue = ${tx.json({ sections: 1, unread: 0, saturated: 0, beyondBound: 0, refused: 0, tooLong: 0, dropped: 0, typesAtBound: 0, typesRefused: {} })},
                     brief_residue = ${tx.json({ unread: 0, dropped: 0, tooLong: 0, bare: 0, cut: 0, said: 1 })}
                 WHERE project_id = ${record.project_id} AND document_id = ${documentId}`;
        await tx`INSERT INTO core.passages ${tx({ project_id: record.project_id, document_id: documentId, version: 1, ordinal: 1, page: 1, text: SAID,
            is_table: false, space_key: createHash('md5').update(`${record.project_id}/${record.cluster_id}`).digest('hex') })}`;
        await tx`INSERT INTO core.memories ${tx({ ...record, document_id: documentId, document_version: 1, source_fingerprint: fingerprint, passage_ordinal: 1, erasure_mark: 0 } as never)}`;
        await options.beside?.(tx);
    });
    return { documentId };
}

/**
 * Typed records in bulk, each group of one Space, one writer and one publication on a document of its own, written in its third stage's
 * transaction in batches, and what `beside` writes of each group's records there; an untyped record stays of no document, as the schema
 * holds (memories_document_chk). The groups' documents, in the order their first records come.
 */
export async function recordsOnDocuments(sql: Sql, records: readonly RecordRow[], options: {
    readonly at?: Date; readonly beside?: (tx: TransactionSql, records: readonly RecordRow[]) => Promise<void>;
} = {}): Promise<readonly string[]> {
    const groups = new Map<string, RecordRow[]>();
    const alone: RecordRow[] = [];
    for (const record of records) {
        if (record.type_version === null || record.type_version === undefined) { alone.push(record); continue; }
        const key = [record.project_id, record.cluster_id, record.owner_kind, record.owner_id, record.space_publication !== null && record.space_publication !== undefined].join(' ');
        groups.set(key, [...(groups.get(key) ?? []), record]);
    }
    for (let at = 0; at < alone.length; at += 500) {
        await sql`INSERT INTO core.memories ${sql(alone.slice(at, at + 500) as never)}`;
        await options.beside?.(sql as unknown as TransactionSql, alone.slice(at, at + 500));
    }
    const documents: string[] = [];
    for (const [key, group] of groups) {
        const first = group[0]!;
        // Of its group and its first record, so that a suite writing a group's records in several calls writes a document each.
        const documentId = `doc_${createHash('md5').update(`${key} ${first.memory_id}`).digest('hex')}`;
        const fingerprint = createHash('sha256').update(documentId).digest('hex');
        const published = first.space_publication !== null && first.space_publication !== undefined;
        const publication = published ? spacePublicationOf({ projectId: first.project_id, clusterId: first.cluster_id, ownerId: first.owner_id, memoryId: documentId, sourceDigest: fingerprint }) : null;
        await sql`INSERT INTO core.documents ${sql({ project_id: first.project_id, cluster_id: first.cluster_id, document_id: documentId, owner_kind: first.owner_kind,
            owner_id: first.owner_id, source_doc: `mem_${documentId.slice(4)}`, received_version: 1 })}`;
        await sql.begin(async (tx) => {
            await tx`UPDATE core.documents SET version = 1, stage = 3, version_at = ${(options.at ?? new Date(Date.UTC(2026, 10, 16, 12))).toISOString()}::timestamptz,
                         version_ticket = 1, speaker = 'person', source = 'said', source_fingerprint = ${fingerprint}, erasure_mark = ${[1, 3, 0]},
                         records_mark = 0, coverage = ${tx.json({})}, space_publication = ${publication === null ? null : tx.json(publication as never)},
                         records_residue = ${tx.json({ sections: 1, unread: 0, saturated: 0, beyondBound: 0, refused: 0, tooLong: 0, dropped: 0, typesAtBound: 0, typesRefused: {} })},
                         brief_residue = ${tx.json({ unread: 0, dropped: 0, tooLong: 0, bare: 0, cut: 0, said: 1 })}
                     WHERE project_id = ${first.project_id} AND document_id = ${documentId}`;
            await tx`INSERT INTO core.passages ${tx({ project_id: first.project_id, document_id: documentId, version: 1, ordinal: 1, page: 1, text: SAID,
                is_table: false, space_key: createHash('md5').update(`${first.project_id}/${first.cluster_id}`).digest('hex') })}`;
            const rows = group.map((record) => ({ ...record, document_id: documentId, document_version: 1, source_fingerprint: fingerprint, passage_ordinal: 1, erasure_mark: 0 }));
            for (let at = 0; at < rows.length; at += 500) await tx`INSERT INTO core.memories ${tx(rows.slice(at, at + 500) as never)}`;
            await options.beside?.(tx, group);
        });
        documents.push(documentId);
    }
    return documents;
}

/** What a record of a document names of it (memories_source_fk): its id, version 1, its source's fingerprint, passage 1, mark 0. */
export type DocumentColumns = { readonly document_id: string; readonly document_version: 1; readonly source_fingerprint: string; readonly passage_ordinal: 1; readonly erasure_mark: 0 };

/**
 * A writer's memory said of a Space at its third stage, `key` naming it, published where `published` is, its speaker a person unless named: its
 * receipt, then the transaction that moves it and in which `write` writes its records, handed the columns each names of it.
 */
export async function documentAtThirdStage(sql: Sql, owner: { readonly projectId: string; readonly clusterId: string; readonly ownerKind: string; readonly ownerId: string },
    key: string, options: { readonly published: boolean; readonly speaker?: 'person' | 'agent' }, write: (tx: TransactionSql, columns: DocumentColumns) => Promise<void>): Promise<string> {
    const documentId = `doc_${createHash('md5').update(key).digest('hex')}`;
    const fingerprint = createHash('sha256').update(documentId).digest('hex');
    const publication = options.published ? spacePublicationOf({ projectId: owner.projectId, clusterId: owner.clusterId, ownerId: owner.ownerId, memoryId: documentId, sourceDigest: fingerprint }) : null;
    await sql`INSERT INTO core.documents ${sql({ project_id: owner.projectId, cluster_id: owner.clusterId, document_id: documentId, owner_kind: owner.ownerKind,
        owner_id: owner.ownerId, source_doc: `mem_${documentId.slice(4)}`, received_version: 1 })}`;
    await sql.begin(async (tx) => {
        await tx`UPDATE core.documents SET version = 1, stage = 3, version_at = '2026-11-16T12:00:00Z', version_ticket = 1, speaker = ${options.speaker ?? 'person'}, source = 'said',
                     source_fingerprint = ${fingerprint}, erasure_mark = ${[1, 3, 0]}, records_mark = 0, coverage = ${tx.json({})},
                     space_publication = ${publication === null ? null : tx.json(publication as never)},
                     records_residue = ${tx.json({ sections: 1, unread: 0, saturated: 0, beyondBound: 0, refused: 0, tooLong: 0, dropped: 0, typesAtBound: 0, typesRefused: {} })},
                     brief_residue = ${tx.json({ unread: 0, dropped: 0, tooLong: 0, bare: 0, cut: 0, said: 1 })}
                 WHERE project_id = ${owner.projectId} AND document_id = ${documentId}`;
        await tx`INSERT INTO core.passages ${tx({ project_id: owner.projectId, document_id: documentId, version: 1, ordinal: 1, page: 1, text: SAID,
            is_table: false, space_key: createHash('md5').update(`${owner.projectId}/${owner.clusterId}`).digest('hex') })}`;
        await write(tx, { document_id: documentId, document_version: 1, source_fingerprint: fingerprint, passage_ordinal: 1, erasure_mark: 0 });
    });
    return documentId;
}
