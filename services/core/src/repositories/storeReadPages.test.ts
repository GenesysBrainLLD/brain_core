// The pages of the stores' reads (storeReads.ts): each read in its order, a total order on its row's key, resumed after the key of the
// last row a page gave or at a row's key, never by an offset; a page holds its rows within its characters, weighed as written, and says
// where the next starts and that none is left on its last; a page read with its counts is one statement, and so is a graph's traversal.
// Seven documents of one writer, each of three passages, a table of three lines and two pairs of forms written as one; five records of
// the catalog, each of three participants, each on a document of its own as a typed record rides on its document. Invented values only.
// Needs a server.
//
// @lesson -- a read answers in pages, each with a key to resume after and a bound on its size, never every row it was asked in one list.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { MemoryReader, MemoryReadScope } from '../../../../packages/kernel-authorization/src/index.ts';
import { BASE_VOCABULARY } from '../catalog/typeContract.ts';
import { recordTypes } from '../schema/index.ts';
import { spaceKeyOf } from '../search/lexical.ts';
import { InvalidCandidateQuery } from './statementFailures.ts';
import {
    readCountedPassages, readCountedRecords, readCountedTableLines, readDocuments, readNamePairs, readPassages, readTableLines, readTraversal, readWrittenAsOne,
    type StoreRead,
} from './storeReads.ts';
import { interleavedClient } from './testing/interleaved.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { sourceFingerprint } from './testing/sourceFingerprint.ts';
import { recordOnDocument } from '../../../../tools/tests/testing/recordDocument.ts';

let s: ScratchDatabase;
const PROJECT = 'prj-pages';
const SPACE = 'space-pages';
const reader: MemoryReader = { kind: 'subject', subject: 'quill' };
const scope: MemoryReadScope = { projectId: PROJECT, clusterIds: [SPACE] };
const read: StoreRead = { reader, scope };
/** The documents' ids, in their order: the third digit counts them, so that an id below the first exists to write between pages. */
const documentId = (n: number) => `doc_${n.toString(16).padStart(2, '0')}${'a'.repeat(30)}`;
const DOCUMENTS = [2, 3, 4, 5, 6, 7, 8].map(documentId);
const recordId = (n: number) => `${n.toString(16).padStart(2, '0')}${'b'.repeat(30)}`;
const RECORDS = [1, 2, 3, 4, 5].map(recordId);
/** The write the records name (memories_tier3_ns_fk). */
const WRITE = 'b'.repeat(16);
/** Each document's passages: the second long, so that a page of few characters holds it alone. */
const PASSAGE_TEXTS = ['Quill and Wren signed the lease.', `The schedule of the lease, ${'with its terms, '.repeat(60)}in full.`, 'Wren paid.'];

/** A document of the writer, at its first stage, with its passages, the lines of its table and its forms, as a stage writes them. */
async function written(id: string): Promise<void> {
    const fingerprint = sourceFingerprint(PASSAGE_TEXTS.map((text, i) => ({ ordinal: i + 1, page: i + 1, isTable: i === 2, text })));
    await s.sql.begin(async (tx) => {
        await tx`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version, version, stage,
                                             source_fingerprint, erasure_mark, version_at, version_ticket, speaker, source)
                 VALUES (${PROJECT}, ${SPACE}, ${id}, 'subject', 'quill', ${`pdf_${id.slice(4, 20)}`}, 1, 1, 1, ${fingerprint}, '{1,1,0}', now(), 1, 'person', 'document')`;
        for (const [i, text] of PASSAGE_TEXTS.entries()) {
            await tx`INSERT INTO core.passages (project_id, document_id, version, ordinal, page, text, is_table, space_key)
                     VALUES (${PROJECT}, ${id}, 1, ${i + 1}, ${i + 1}, ${text}, ${i === 2}, ${spaceKeyOf(PROJECT, SPACE)})`;
        }
        for (const line of [3, 1, 2]) {
            await tx`INSERT INTO core.table_lines (project_id, document_id, table_no, line_no, page, ordinal, cells)
                     VALUES (${PROJECT}, ${id}, 1, ${line}, 3, 3, ${['Wren', `line ${line}`]})`;
        }
        for (const [long, short] of [[`[ORGANIZATION_${'d'.repeat(16)}]`, 'QW'], [`[ORGANIZATION_${'c'.repeat(16)}]`, 'ZX']]) {
            await tx`INSERT INTO core.written_as_one (project_id, document_id, version, long_form, short_form) VALUES (${PROJECT}, ${id}, 1, ${long}, ${short})`;
        }
    });
}

before(async () => {
    s = await createScratchDatabase();
    await s.sql`INSERT INTO core.users (subject) VALUES ('quill')`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${PROJECT}, 'quill', 'Pages')`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${PROJECT}, ${SPACE}, 'A Space')`;
    // Written last first, so that the order they were written in is not the reads'.
    for (const id of [...DOCUMENTS].reverse()) await written(id);
    await s.sql`INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by)
                VALUES (${PROJECT}, ${WRITE}, 'family', ${SPACE}, ${'b'.repeat(32)}, 'TEST')`;
    await s.db.insert(recordTypes).values(BASE_VOCABULARY.map((t) => ({ ...t, projectId: PROJECT })));
    for (const memoryId of [...RECORDS].reverse()) {
        await recordOnDocument(s.sql, { project_id: PROJECT, cluster_id: SPACE, memory_id: memoryId, owner_kind: 'subject', owner_id: 'quill', memory_type: 'event',
            type_version: 1, content: `A meeting, ${memoryId}.`, tier3_ns: WRITE }, {
            beside: async (tx) => {
                for (const ordinal of [3, 1, 2]) {
                    await tx`INSERT INTO core.record_participants (project_id, cluster_id, memory_id, ordinal, participant, role)
                             VALUES (${PROJECT}, ${SPACE}, ${memoryId}, ${ordinal}, ${`[PERSON_${String(ordinal).repeat(16)}]`}, 'party')`;
                }
            },
        });
    }
});
after(async () => { await s?.drop(); });

type Paged = { rows: unknown[]; next: unknown };
/** A read, by its name, as a page of its rows from `after` -- at most `rows` of them, within `characters` -- and each row's key. */
type PagedRead = { name: string; page: (take: { after?: never; at?: never; rows?: number; characters?: number }) => Promise<Paged>; key: (row: never) => unknown };
const READS: PagedRead[] = [
    { name: 'documents', page: (take) => readDocuments(s.db, { ...read, documentIds: DOCUMENTS, take }) as Promise<Paged>, key: (r: { documentId: string }) => [r.documentId] },
    { name: 'passages', page: (take) => readPassages(s.db, { ...read, documentIds: DOCUMENTS, take }) as Promise<Paged>, key: (r: { documentId: string; ordinal: number }) => [r.documentId, r.ordinal] },
    { name: 'table lines', page: (take) => readTableLines(s.db, { ...read, documentIds: DOCUMENTS, take }) as Promise<Paged>,
        key: (r: { documentId: string; tableNo: number; lineNo: number }) => [r.documentId, r.tableNo, r.lineNo] },
    { name: 'forms written as one', page: (take) => readWrittenAsOne(s.db, { ...read, forms: ['QW', 'ZX'], take }) as Promise<Paged>,
        key: (r: { documentId: string; longForm: string; shortForm: string }) => [r.documentId, r.longForm, r.shortForm] },
];

/** Every page of a read from its first, `take` naming each page's bounds, and the keys of the rows each gave. */
async function everyPage(r: PagedRead, take: { rows?: number; characters?: number }): Promise<Array<{ keys: unknown[]; rows: unknown[]; next: unknown }>> {
    const pages: Array<{ keys: unknown[]; rows: unknown[]; next: unknown }> = [];
    let resume: unknown;
    for (let n = 0; n < 200; n++) {
        const page = await r.page({ ...take, ...(resume === undefined ? {} : { after: resume as never }) });
        assert.ok(page !== null && typeof page === 'object' && Array.isArray(page.rows), `${r.name}: the read answers a page, its rows and where the next starts`);
        pages.push({ keys: page.rows.map((row) => r.key(row as never)), rows: page.rows, next: page.next });
        if (page.next === null) return pages;
        resume = page.next;
    }
    assert.fail(`${r.name}: no last page in 200`);
}

test('@lesson every read pages by its row\'s key: page after page each row once, in the read\'s order, the last page alone with none left', async () => {
    for (const r of READS) {
        const whole = await everyPage(r, { rows: 1000 });
        assert.equal(whole.length, 1, `${r.name}: one page holds them all`);
        const all = whole[0]!.keys;
        assert.ok(all.length >= 5, `${r.name}: rows enough to page`);
        const pages = await everyPage(r, { rows: 2 });
        assert.deepEqual(pages.flatMap((p) => p.keys), all, `${r.name}: the pages give every row once, in the read's order`);
        for (const [at, page] of pages.entries()) {
            assert.ok(page.keys.length <= 2, `${r.name}: a page of 2 rows`);
            if (at < pages.length - 1) assert.deepEqual(page.next, page.keys[page.keys.length - 1], `${r.name}: a page resumes after its last row`);
            else assert.equal(page.next, null, `${r.name}: the last page says none is left`);
        }
        assert.ok(pages.slice(0, -1).every((p) => p.next !== null), `${r.name}: no page before the last says none is left`);
    }
});

test('@lesson a document written, then one erased, before the page\'s end between two pages neither repeats a document nor skips one', async () => {
    const first = await readDocuments(s.db, { ...read, documentIds: [...DOCUMENTS, documentId(1)], take: { rows: 2 } });
    assert.deepEqual(first.rows.map((r) => r.documentId), DOCUMENTS.slice(0, 2));
    // A document whose id comes before every one read: an offset would give the page's last row again.
    await written(documentId(1));
    try {
        const second = await readDocuments(s.db, { ...read, documentIds: [...DOCUMENTS, documentId(1)], take: { rows: 2, after: first.next! } });
        assert.deepEqual(second.rows.map((r) => r.documentId), DOCUMENTS.slice(2, 4), 'resumed after the last row read, none repeated');
        // A document read before erased: an offset would skip the next.
        await s.sql`DELETE FROM core.documents WHERE project_id = ${PROJECT} AND document_id = ${DOCUMENTS[0]!}`;
        const third = await readDocuments(s.db, { ...read, documentIds: [...DOCUMENTS, documentId(1)], take: { rows: 2, after: second.next! } });
        assert.deepEqual(third.rows.map((r) => r.documentId), DOCUMENTS.slice(4, 6), 'resumed after the last row read, none skipped');
    } finally {
        await s.sql`DELETE FROM core.documents WHERE project_id = ${PROJECT} AND document_id = ${documentId(1)}`;
        if ((await s.sql`SELECT 1 FROM core.documents WHERE document_id = ${DOCUMENTS[0]!}`).length === 0) await written(DOCUMENTS[0]!);
    }
});

test('@lesson a page holds its rows within its characters, weighed as written: the row that would pass them starts the next page whole', async () => {
    const r = READS.find((x) => x.name === 'passages')!;
    const whole = (await everyPage(r, { rows: 1000 }))[0]!;
    const weight = (row: unknown) => JSON.stringify(row).length;
    const long = Math.max(...whole.rows.map(weight));
    const at = (ordinal: number) => weight(whole.rows.find((row) => (row as { ordinal: number }).ordinal === ordinal));
    // A cap that holds a document's last passage and the next one's first, and less than the long one, which comes alone and whole.
    const cap = at(3) + at(1);
    assert.ok(long > cap);
    const pages = await everyPage(r, { rows: 1000, characters: cap });
    assert.deepEqual(pages.flatMap((p) => p.keys), whole.keys, 'every row once, in order');
    assert.deepEqual(pages.flatMap((p) => p.rows), whole.rows, 'no row cut');
    for (const page of pages) {
        const held = page.rows.reduce<number>((n, row) => n + weight(row), 0);
        assert.ok(page.rows.length === 1 || held <= cap, `a page of ${page.rows.length} rows weighs ${held}, past ${cap}`);
    }
    assert.ok(pages.some((p) => p.rows.length === 1 && weight(p.rows[0]) > cap), 'the long row came alone');
    assert.ok(pages.some((p) => p.rows.length === 2), 'two short rows came on one page');
});

// @lesson -- red with what says where a row's words are written weighed with the row (storeReads.ts, paged's `weighed`): a page of fewer rows than its characters
// hold as a client reads them, its cursor moved, for what no reply shows.
test('@lesson a page weighs its rows without what says where their words are written, read or not: the write of a passage, of a line and of its table\'s first, of a form and the version it is read off, of a name\'s pair and who spoke it, of a record', async () => {
    const PERSON = `[PERSON_${'e'.repeat(16)}]`;
    await s.sql`UPDATE core.passages SET tags = ${[PERSON]}, mention_lookup = ${s.sql.json([{ key: `ml1_${'f'.repeat(64)}`, anchor: PERSON, component: 'surname' }])} WHERE project_id = ${PROJECT} AND ordinal = 1`;
    type Rows = Promise<{ readonly rows: readonly object[] }>;
    const beside = ['participants', 'participantsOfRecord', 'classRoles', 'standing', 'moved', 'named', 'document', 'saidIn', 'recordVersion', 'write'];
    const reads: ReadonlyArray<readonly [name: string, aside: readonly string[], page: (take: { readonly rows: number; readonly characters?: number }) => Rows]> = [
        ['passages', ['write'], (take) => readPassages(s.db, { ...read, documentIds: DOCUMENTS, take })],
        ['passages with their count', ['write'], (take) => readCountedPassages(s.db, { ...read, documentIds: DOCUMENTS, take })],
        ['lines', ['write', 'headWrite'], (take) => readCountedTableLines(s.db, { ...read, documentIds: DOCUMENTS, saidIn: true, take })],
        ['forms', ['write', 'version'], (take) => readWrittenAsOne(s.db, { ...read, forms: ['QW', 'ZX'], saidIn: true, take })],
        ['the pairs of a name', ['write', 'version', 'speaker'], (take) => readNamePairs(s.db, { ...read, tag: PERSON, take })],
        ['records', beside, (take) => readCountedRecords(s.db, { ...read, typeName: 'event', documents: true, take })],
    ];
    for (const [name, aside, page] of reads) {
        const { rows } = await page({ rows: 1_000 });
        assert.ok(rows.length > 3 && aside.some((member) => member in rows[0]!), `the control: ${name}: ${rows.length} rows`);
        const weight = rows.slice(0, 3).reduce((n, row) => n + JSON.stringify(Object.fromEntries(Object.entries(row).filter(([member]) => !aside.includes(member)))).length, 0);
        assert.deepEqual([(await page({ rows: 1_000, characters: weight })).rows.length, (await page({ rows: 1_000, characters: weight - 1 })).rows.length], [3, 2], `${name}: three rows of ${weight} characters`);
    }
});

test('@lesson a page resumes after a key of its own read alone: a key of another shape, or holding what a column cannot store, is refused', async () => {
    for (const [what, after] of [['a key of another read', ['doc']], ['a place that is no whole number', [DOCUMENTS[0], 1.5]],
        ['a document holding a NUL', ['doc_\u0000', 1]], ['a key that is no list', 'doc']] as const) {
        await assert.rejects(readPassages(s.db, { ...read, documentIds: DOCUMENTS, take: { after: after as never } }), InvalidCandidateQuery, what);
    }
    await assert.rejects(readPassages(s.db, { ...read, documentIds: DOCUMENTS, take: { rows: 0 } }), InvalidCandidateQuery, 'a page of no row');
    await assert.rejects(readPassages(s.db, { ...read, documentIds: DOCUMENTS, take: { rows: 1001 } }), InvalidCandidateQuery, 'a page past the most');
});

test('@lesson a page starts at a row\'s key, that row first, as it starts after one; a key it no longer holds starts it at the next row', async () => {
    for (const r of READS) {
        const all = (await everyPage(r, { rows: 1000 }))[0]!.keys;
        const middle = Math.floor(all.length / 2);
        const at = await r.page({ at: all[middle] as never, rows: 2 });
        assert.deepEqual(at.rows.map((row) => r.key(row as never)), all.slice(middle, middle + 2), `${r.name}: at a key, that row first`);
        assert.deepEqual(at.next, all[middle + 1], `${r.name}: and it resumes after its last row`);
    }
    // A passage's key between two the store holds: the next one first.
    const page = await readPassages(s.db, { ...read, documentIds: DOCUMENTS, take: { at: [DOCUMENTS[1]!, 0], rows: 1 } });
    assert.deepEqual(page.rows.map((r) => [r.documentId, r.ordinal]), [[DOCUMENTS[1], 1]]);
    await assert.rejects(readPassages(s.db, { ...read, documentIds: DOCUMENTS, take: { after: [DOCUMENTS[0]!, 1], at: [DOCUMENTS[0]!, 1] } }), InvalidCandidateQuery,
        'a page starts after a key or at one');
});

test('@lesson a page read with its counts is one statement, so of one snapshot: lines, passages, records and a graph\'s traversal, each with theirs', async () => {
    const statements: string[] = [];
    const answered: unknown[][][] = [];
    const client = interleavedClient(s, async (statement, rows) => { statements.push(statement); answered.push(rows as unknown[][]); });
    // The counts stand on one row of what the statement returns, whatever its rows: the first column of the counts, null on every other.
    const countedOnce = (rows: number) => assert.deepEqual([answered.at(-1)!.length, answered.at(-1)!.filter((row) => row[0] !== null).length], [rows, 1],
        'the counts on one row alone');
    try {
        const lines = await readCountedTableLines(client.db, { ...read, documentIds: DOCUMENTS, take: { rows: 5 } });
        assert.equal(statements.length, 1, 'the lines, their counts and the next page\'s start: one statement');
        countedOnce(6);
        assert.deepEqual([lines.rows.length, lines.next !== null, { ...lines.counts }], [5, true, { ...(await readCountedTableLines(s.db, { ...read, documentIds: DOCUMENTS })).counts }]);
        statements.length = 0;
        const records = await readCountedRecords(client.db, { ...read, typeName: 'agreement' });
        assert.equal(statements.length, 1, 'the records, their counts and the next page\'s start: one statement');
        assert.deepEqual([records.rows, records.counts.matching], [[], 0], 'records of a type none is of, none of them read');
        statements.length = 0;
        const named = await readCountedPassages(client.db, { ...read, documentIds: DOCUMENTS, take: { rows: 4 } });
        assert.equal(statements.length, 1, 'the passages, their count and the next page\'s start: one statement');
        countedOnce(5);
        assert.deepEqual([named.rows.length, named.next !== null, named.counts.matching], [4, true, DOCUMENTS.length * PASSAGE_TEXTS.length]);
        statements.length = 0;
        const traversal = { ...read, start: `[PERSON_${'1'.repeat(16)}]`, depth: 2, cap: 2, participants: 2 };
        const none = await readTraversal(client.db, { ...traversal, start: `[PERSON_${'9'.repeat(16)}]` });
        assert.equal(statements.length, 1, 'a traversal\'s records, their participants and its counts: one statement');
        assert.deepEqual([none.rows, { ...none.counts }], [[], { levels: [{ from: 1, cut: null }, { from: 0, cut: null }], undated: 0, reached: 0, forms: null,
            places: { passages: 0, records: 0 } }], 'from an identity no record names, none of them kept');
        // The fixture's five records of the catalog: a page of three of them and a step through their first participant.
        {
            const kept = await readCountedRecords(client.db, { ...read, typeName: 'event', take: { rows: 3 } });
            countedOnce(4);
            assert.deepEqual([kept.rows.length, kept.counts.matching], [3, RECORDS.length]);
            statements.length = 0;
            const reached = await readTraversal(client.db, traversal);
            assert.equal(statements.length, 1, 'a traversal of two steps: one statement');
            countedOnce(4);
            // The cap of two cuts each identity: the first two records through the first participant, the next two through the two others,
            // each record with its first two participants in their order, the third counted.
            const participant = (n: number) => `[PERSON_${String(n).repeat(16)}]`;
            const [one, two, three] = [participant(1), participant(2), participant(3)];
            assert.deepEqual(reached.rows.map((r) => [r.level, r.memoryId, r.via, r.participants?.map((p) => p.participant), r.participantsOfRecord]),
                [[1, RECORDS[0], [one], [one, two], 3], [1, RECORDS[1], [one], [one, two], 3], [2, RECORDS[2], [two, three], [one, two], 3], [2, RECORDS[3], [two, three], [one, two], 3]]);
            assert.deepEqual([reached.counts.levels, reached.counts.reached], [[{ from: 1, cut: [{ entity: one, records: 5, after: [SPACE, RECORDS[1]] }] },
                { from: 2, cut: [{ entity: two, records: 3, after: [SPACE, RECORDS[3]] }, { entity: three, records: 3, after: [SPACE, RECORDS[3]] }] }], 2]);
        }
    } finally {
        await client.close();
    }
});
