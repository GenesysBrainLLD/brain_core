// Every store of the ingest by document reads under the one read rule (readRule.ts), through its read (storeReads.ts), and these suites
// hold each read to the kernel's decideMemoryRead on the rows of storeReadRuleRows.test.ts, which cross the same conditions
// (testing/readRuleCrossing.ts): they ask the read and the kernel which rows each reader may read in each scope, and fail on the first
// row they answer differently, naming it -- this one the table lines, the forms and the participants, storeReadRulePassages.test.ts the
// documents and their passages, storeReadRuleCounts.test.ts the pages read with their counts. Then the rule's reach in one Space, beside
// its control; a read of the documents and the records asked for; a row the kernel refuses fails a read (`readableRows`); a name a read
// binds that a column cannot hold is refused before it is bound (`checkNames`). Invented values only; needs a server.
// @lesson -- with one passage and one line a document, one participant a record, and rows compared by their document or record, a read
// that returns one row of each, or another order, would pass. @lesson -- red with the reads binding their names unchecked: an unpaired
// surrogate, sent as U+FFFD, read the private document of the subject spelled so; a NUL failed the statement on the server.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { and, sql } from 'drizzle-orm';
import { decideMemoryRead, readInClear, type MemoryReader, type MemoryReadScope, type StoredMemoryReadFacts } from '../../../../packages/kernel-authorization/src/index.ts';
import { documents, memories } from '../schema/index.ts';
import { clearColumn, clearReadBy, readRuleConditions, type ReaderColumns } from './readRule.ts';
import { InvalidCandidateQuery, ReadRuleDisagreement } from './statementFailures.ts';
import {
    DOCUMENT_READ_COLUMNS, MEMORY_READ_COLUMNS, documentFacts, documentReadFacts, memoryReadFactColumns, memoryReadFacts, readDocuments, readLinesAsRows, readNamedWrites,
    decidedMoved, decidedNotWhole, readPassages, readTableLines, readTraversal, readWrittenAsOne, readableRows, replacedDocuments, type MovedFrom, type MovedNow, type StoreRead,
} from './storeReads.ts';
import { READERS, SCOPES } from './testing/readRuleCrossing.ts';
import { sourceFingerprint } from './testing/sourceFingerprint.ts';
import {
    agree, all, allPages, ASKED, crossEveryReader, DOCUMENT_IDS, type DocumentAddress, documentKey, FACTS, LINES_AND_FORMS, NAMED, NAMESPACES, NS_OF_DOCUMENT,
    NS_OF_RECORD, OTHER, participantKey, PARTICIPANTS, participantsOf, recordKey, RECORDS, s, STORED, storedDocuments, THROUGH_DOCUMENTS,
} from './storeReadRuleRows.test.ts';

test('the table lines, the forms and the participants read the rows decideMemoryRead allows, each once and in its order, for every reader in every scope', () =>
    crossEveryReader(LINES_AND_FORMS, { participants: true }));

test('a reader of another Space reads none of a Space\'s rows in any store, and reading that Space reads them', async () => {
    const reader: MemoryReader = { kind: 'subject', subject: 'subject-b' };
    const there: MemoryReadScope = { projectId: 'prj', clusterIds: ['space-1'] };
    const elsewhere: MemoryReadScope = { projectId: 'prj', clusterIds: ['space-2'] };
    const inSpace = (r: { projectId: string; clusterId: string }) => r.projectId === 'prj' && r.clusterId === 'space-1';
    const documentIds = (await storedDocuments()).filter(inSpace).map((r) => r.documentId);
    const records = RECORDS.filter((r) => r.clusterId === 'space-1');
    assert.ok(documentIds.length > 0 && records.length > 0);
    const owners = (rows: ReadonlyArray<{ ownerKind: string; ownerId: string }>) => new Set(rows.map((r) => `${r.ownerKind}:${r.ownerId}`));
    for (const { store, run } of THROUGH_DOCUMENTS) {
        assert.deepEqual(await run({ reader, scope: elsewhere }, documentIds), [], `${store}: read from another Space`);
        const read = await run({ reader, scope: there }, documentIds);
        assert.ok(read.length > 0 && read.every(inSpace), `${store}: read from its Space`);
    }
    // The computation's reads: the lines as rows, and the writes the rows name, none of them read from another Space.
    assert.deepEqual((await readLinesAsRows(s.db, { day: '2026-11-19', reader, scope: elsewhere, documentIds, value: { names: ['Wren'] } })).rows, [], 'lines as rows: read from another Space');
    const inThere = await readLinesAsRows(s.db, { day: '2026-11-19', reader, scope: there, documentIds, value: { names: ['Wren'] } });
    assert.ok(inThere.rows.length > 0 && inThere.rows.every(inSpace), 'lines as rows: read from their Space');
    const ofTheSpace = (keyed: ReadonlyMap<string, string | readonly string[]>) => [...keyed].flatMap(([key, ns]) => {
        const [projectId, clusterId] = JSON.parse(key) as [string, string];
        return inSpace({ projectId, clusterId }) ? [ns].flat() : [];
    });
    const namespacesOfTheSpace = [...ofTheSpace(NS_OF_DOCUMENT), ...new Set(ofTheSpace(NS_OF_RECORD))];
    assert.deepEqual((await readNamedWrites(s.db, { reader, scope: elsewhere, namespaces: namespacesOfTheSpace })).writes, [], 'the writes rows name: read from another Space');
    const writes = await readNamedWrites(s.db, { reader, scope: there, namespaces: namespacesOfTheSpace });
    assert.ok(writes.writes.length > 0 && writes.writes.every((w) => w.space === 'space-1'), 'the writes rows name: read from their Space');
    // The participants, and the documents again with the owners they were read as: the reader's own rows and the rows published there.
    assert.deepEqual((await participantsOf({ reader, scope: elsewhere })).filter(inSpace), [], 'participants: read from another Space');
    const participants = await participantsOf({ reader, scope: there });
    assert.ok(participants.length > 0 && participants.every(inSpace), 'participants: read from their Space');
    for (const rows of [participants, await allPages((after) => readDocuments(s.db, { reader, scope: there, documentIds, take: all(after) }))]) {
        const read = owners(rows);
        assert.ok(read.has('subject:subject-b') && read.size > 1, `the reader's own rows and others' published there: ${[...read].join(', ')}`);
    }
});

test('a read answers of the documents and the records it is asked for, every row of each, and of no other', async () => {
    const reader: MemoryReader = { kind: 'subject', subject: 'subject-b' };
    const scope: MemoryReadScope = { projectId: 'prj', clusterIds: ['space-1'] };
    const readable = await allPages((after) => readDocuments(s.db, { reader, scope, documentIds: DOCUMENT_IDS, take: all(after) }));
    assert.ok(readable.length > 1);
    const one = readable[0]!;
    // The stores read by document, asked for one: each of its rows, once, in the read's order, whatever their number; and asked for all
    // the reader reads, last first: in the read's order still, which no crossing tells from its list's, the same there. The forms are
    // read by form.
    for (const { store, run, stored } of THROUGH_DOCUMENTS.filter(({ store }) => !store.startsWith('forms'))) {
        agree(`${store}, one document asked for`, (await run({ reader, scope }, [one.documentId])).map((r) => r.key), stored(),
            new Set([documentKey(one)]), FACTS.documents);
        agree(`${store}, asked for last first`, (await run({ reader, scope }, readable.map((r) => r.documentId).reverse())).map((r) => r.key), stored(),
            new Set(readable.map(documentKey)), FACTS.documents);
        assert.deepEqual(await run({ reader, scope }, []), [], `${store}: none asked for`);
    }
    // The forms: the pair asked for by either of its forms, alone, once a document; none for a form no document writes.
    for (const [form, pair] of [[ASKED.long, ASKED], [ASKED.short, ASKED], [OTHER.long, OTHER], [OTHER.short, OTHER]] as const) {
        const rows: Array<DocumentAddress & { longForm: string; shortForm: string }> = await allPages((after: never) =>
            readWrittenAsOne(s.db, { reader, scope, forms: [form], take: all(after) }));
        assert.deepEqual(rows.map(documentKey), readable.map(documentKey), form);
        assert.ok(rows.every((r) => r.longForm === pair.long && r.shortForm === pair.short), form);
    }
    assert.deepEqual((await readWrittenAsOne(s.db, { reader, scope, forms: ['NONE'] })).rows, []);
    // The records a traversal reaches from a participant, each with every participant of its own, once, in the read's order; of none, none.
    const every = await participantsOf({ reader, scope });
    assert.ok(every.length > 1);
    const first = every[0]!;
    const ofOne = { reader, scope, start: PARTICIPANTS.find(([, ordinal]) => ordinal === 1)![0], depth: 1, cap: 1, participants: PARTICIPANTS.length };
    const asked = (await readTraversal(s.db, ofOne)).rows.flatMap((r) => (r.participants ?? []).map((p, i) => ({ ...r, ...p, ordinal: i + 1 })));
    agree('participants, one record read', asked.map(participantKey), STORED.participants, new Set([recordKey(first)]), FACTS.records);
    assert.deepEqual((await readTraversal(s.db, { ...ofOne, start: NAMED })).rows, [], 'a tag no record lists');
});

test('a row the kernel refuses fails the read, never answers it', () => {
    const read: StoreRead = { reader: { kind: 'subject', subject: 'subject-b' }, scope: { projectId: 'prj', clusterIds: ['space-1'] } };
    const own = { projectId: 'prj', clusterId: 'space-1', documentId: `doc_${'1'.repeat(32)}`, ownerKind: 'subject', ownerId: 'subject-b', spacePublication: null };
    assert.deepEqual(readableRows([own], documentReadFacts, read), [{ ...own, mine: true }], 'admitted as its reader\'s own, the kernel\'s mark');
    for (const refused of [{ ...own, clusterId: 'space-2' }, { ...own, ownerId: 'subject-a' }, { ...own, projectId: 'prj-other' }]) {
        assert.throws(() => readableRows([own, refused], documentReadFacts, read), ReadRuleDisagreement, JSON.stringify(refused));
    }
});

// @lesson -- red with what holds now handed on as its statement read it (storeReads.ts, decidedMoved): a value of a record its reader may not read, let
// through by a rule written wrong in the statement, told to the model.
test('@lesson each value that holds now in the place of one that no longer does, and each other statement that says so, is decided again by the kernel, with its mark: one its reader may not read fails the read', () => {
    const read: StoreRead = { reader: { kind: 'subject', subject: 'subject-b' }, scope: { projectId: 'prj', clusterIds: ['space-1'] } };
    const now: MovedNow = { value: 'room 9', day: '2026-11-21', bound: false, by: `doc_${'1'.repeat(32)}`, sourceDoc: null, version: 1, record: 'r'.repeat(32), ordinal: 1, projectId: 'prj', clusterId: 'space-1',
        ownerKind: 'subject', ownerId: 'subject-b', spacePublication: null, speaker: 'person', host: null, saidIn: null };
    const told = (values: readonly MovedNow[], rests?: readonly MovedFrom[]) => decidedMoved([{ field: 'office', value: 'room 4', now: values, since: null, notCompared: false, never: false, ended: null, rests: rests ?? [], displacing: false, fact: null }], read);
    assert.deepEqual(told([now]).map((m) => m.now), [[{ ...now, mine: true }]]);
    assert.throws(() => told([now, { ...now, ownerId: 'subject-a' }]), ReadRuleDisagreement);
    // And each other statement that says so: a record, or a memory that replaces another, by its document's facts.
    const { value: _v, day: _d, bound: _b, ...from } = now;
    assert.deepEqual(told([now], [from, { ...from, record: null, ordinal: null }]).map((m) => m.rests), [[{ ...from, mine: true }, { ...from, record: null, ordinal: null, mine: true }]]);
    for (const refused of [{ ...from, ownerId: 'subject-a' }, { ...from, record: null, ordinal: null, clusterId: 'space-2' }]) assert.throws(() => told([], [refused]), ReadRuleDisagreement);
});

// @lesson -- red with the documents a page names as not read whole handed on as its statement read them (storeReads.ts, decidedNotWhole).
test('@lesson each document a page names as not read whole is decided again by the kernel: one its reader may not read fails the read', () => {
    const read: StoreRead = { reader: { kind: 'subject', subject: 'subject-b' }, scope: { projectId: 'prj', clusterIds: ['space-1'] } };
    const own = { projectId: 'prj', clusterId: 'space-1', documentId: `doc_${'1'.repeat(32)}`, ownerKind: 'subject', ownerId: 'subject-b', spacePublication: null };
    const told = (...first: ReadonlyArray<typeof own>) => decidedNotWhole({ documents: 7, sections: 60, unread: 9, inPart: 2, first }, read);
    assert.deepEqual(told(own), { documents: 7, sections: 60, unread: 9, inPart: 2, first: [own.documentId] });
    for (const refused of [{ ...own, clusterId: 'space-2' }, { ...own, ownerId: 'subject-a' }]) assert.throws(() => told(own, refused), ReadRuleDisagreement);
    assert.deepEqual([decidedNotWhole(null, read), decidedNotWhole({ documents: 1_000, atLeast: true }, read)], [null, { documents: 1_000, atLeast: true }]);
});

test('a name a read binds that a column cannot hold is refused before it is bound', async () => {
    // A private document of a subject whose id holds U+FFFD, a character a subject's id may hold; its owner reads it.
    const scope: MemoryReadScope = { projectId: 'prj', clusterIds: ['space-1'] };
    const documentId = `doc_${'f'.repeat(32)}`;
    // At its first stage, of no passage: the fingerprint of none.
    await s.sql`
        INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version, version, stage,
                                    source_fingerprint, erasure_mark, version_at, version_ticket, speaker, source)
        VALUES ('prj', 'space-1', ${documentId}, 'subject', ${'quill\uFFFD'}, ${`pdf_${'f'.repeat(16)}`}, 1, 1, 1, ${sourceFingerprint([])}, '{1,1,0}', now(), 1, 'person', 'document')`;
    try {
        const owner = (await readDocuments(s.db, { reader: { kind: 'subject', subject: 'quill\uFFFD' }, scope, documentIds: [documentId] })).rows;
        assert.deepEqual(owner.map((r) => r.documentId), [documentId]);
        // Another subject, whose id holds an unpaired surrogate, which the driver would send as U+FFFD: the statement would compare
        // the owner's name, the kernel another. And a NUL, which Postgres refuses, in every name a read binds; and a record missing.
        const lone: StoreRead = { reader: { kind: 'subject', subject: 'quill\uD800' }, scope };
        const read: StoreRead = { reader: { kind: 'subject', subject: 'subject-b' }, scope };
        for (const [what, run] of [
            ['the documents, by a subject of an unpaired surrogate', () => readDocuments(s.db, { ...lone, documentIds: [documentId] })],
            ['the passages, by that subject', () => readPassages(s.db, { ...lone, documentIds: [documentId] })],
            ['the table lines, by that subject', () => readTableLines(s.db, { ...lone, documentIds: [documentId] })],
            ['the forms, by that subject', () => readWrittenAsOne(s.db, { ...lone, forms: [ASKED.long] })],
            ['the graph\'s traversal, by that subject', () => readTraversal(s.db, { ...lone, start: NAMED, depth: 1, cap: 1, participants: 1 })],
            ['a document id holding a NUL', () => readDocuments(s.db, { ...read, documentIds: ['doc_\u0000'] })],
            ['a document id holding a NUL, of the passages', () => readPassages(s.db, { ...read, documentIds: ['doc_\u0000'] })],
            ['a document id holding a NUL, of the table lines', () => readTableLines(s.db, { ...read, documentIds: ['doc_\u0000'] })],
            ['a form holding a NUL', () => readWrittenAsOne(s.db, { ...read, forms: ['Q\u0000W'] })],
            ['a traversal\'s start holding a NUL', () => readTraversal(s.db, { ...read, start: '[PERSON_\u0000]', depth: 1, cap: 1, participants: 1 })],
            ['a traversal\'s form holding a NUL', () => readTraversal(s.db, { ...read, start: NAMED, forms: ['Q\u0000W'], depth: 1, cap: 1, participants: 1 })],
            ['a Space of the read holding a NUL', () => readDocuments(s.db, { ...read, scope: { projectId: 'prj', clusterIds: ['space\u0000'] }, documentIds: [documentId] })],
            ['a form missing from the list', () => readTraversal(s.db, { ...read, start: NAMED, forms: Array(1), depth: 1, cap: 1, participants: 1 })],
            ['a traversal of no step', () => readTraversal(s.db, { ...read, start: NAMED, depth: 0, cap: 1, participants: 1 })],
            ['a traversal past its most steps', () => readTraversal(s.db, { ...read, start: NAMED, depth: 5, cap: 1, participants: 1 })],
            ['the lines as rows, by that subject', () => readLinesAsRows(s.db, { day: '2026-11-19', ...lone, documentIds: [documentId], value: { names: ['Wren'] } })],
            ['a column\'s name holding a NUL, of the lines as rows', () => readLinesAsRows(s.db, { day: '2026-11-19', ...read, value: { names: ['We\u0000n'] } })],
            ['a column named by no name, of the lines as rows', () => readLinesAsRows(s.db, { day: '2026-11-19', ...read, value: { names: [] } })],
            ['a column at the place 0, of the lines as rows', () => readLinesAsRows(s.db, { day: '2026-11-19', ...read, value: { position: 0 } })],
            ['the writes rows name, by that subject', () => readNamedWrites(s.db, { ...lone, namespaces: NAMESPACES.slice(0, 1) })],
            ['a namespace holding a NUL', () => readNamedWrites(s.db, { ...read, namespaces: ['a\u0000'] })],
            ['the documents a write replaces, by that subject', async () => replacedDocuments(s.db, { ...lone, documentIds: [documentId] })],
            ['a document id holding a NUL, of the documents a write replaces', async () => replacedDocuments(s.db, { ...read, documentIds: ['doc_\u0000'] })],
        ] as const) {
            await assert.rejects(run, InvalidCandidateQuery, what);
        }
    } finally {
        await s.sql`DELETE FROM core.documents WHERE project_id = 'prj' AND document_id = ${documentId}`;
    }
});

// @lesson -- red with the clear's predicate (readRule.ts, clearRows) written apart from the kernel's twin (readInClear): a read cone's row
// marked the clear's under its forbidden level, or a reader's own row held back.
test('@lesson the clear\'s predicate is the kernel\'s twin on every document and record the rule admits, for every reader -- each key\'s read cone at both levels -- in every scope', async () => {
    const readers = READERS.flatMap(([name, reader]): Array<readonly [string, MemoryReader]> => (reader.kind === 'delegated_namespace'
        ? [[`${name}, forbidden`, { ...reader, readClear: 'forbidden' }], [`${name}, on request`, { ...reader, readClear: 'on_request' }]] : [[name, reader]]));
    const met = { clear: 0, held: 0 };
    const held = (at: string, rows: ReadonlyArray<{ readonly clear: boolean }>, facts: (row: never) => StoredMemoryReadFacts, reader: MemoryReader, scope: MemoryReadScope) => {
        for (const row of rows) {
            const decision = decideMemoryRead(facts(row as never), reader, scope);
            assert.ok(decision.readable, at);
            assert.equal(row.clear, readInClear(decision, reader), at);
            met[row.clear ? 'clear' : 'held'] += 1;
        }
    };
    for (const [name, reader] of readers) {
        for (const scope of SCOPES) {
            const at = `${name} in ${JSON.stringify(scope).slice(0, 120)}`;
            held(at, await s.db.select({ ...documentFacts, clear: clearColumn(DOCUMENT_READ_COLUMNS, reader, scope.clusterIds) }).from(documents)
                .where(and(...readRuleConditions(DOCUMENT_READ_COLUMNS, reader, scope))), documentReadFacts as (row: never) => StoredMemoryReadFacts, reader, scope);
            held(at, await s.db.select({ ...memoryReadFactColumns, clear: clearColumn(MEMORY_READ_COLUMNS, reader, scope.clusterIds) }).from(memories)
                .where(and(...readRuleConditions(MEMORY_READ_COLUMNS, reader, scope))), memoryReadFacts as (row: never) => StoredMemoryReadFacts, reader, scope);
        }
    }
    assert.ok(met.clear > 0 && met.held > 0, `not vacuous: ${JSON.stringify(met)}`);
});

// @lesson -- red with the clear read of a reader its statement reads (readRule.ts, clearReadBy) written apart from the kernel's: a read
// cone's row the clear's under its forbidden level, an end user's request reading what is published, a reader of no namespace reading any.
test('@lesson the clear read of a reader its statement reads as columns is the kernel\'s on every document in its own Space, for every reader -- each key\'s read cone at both levels', async () => {
    const readers = READERS.flatMap(([name, reader]): Array<readonly [string, MemoryReader]> => (reader.kind === 'delegated_namespace'
        ? [[`${name}, forbidden`, { ...reader, readClear: 'forbidden' }], [`${name}, on request`, { ...reader, readClear: 'on_request' }]] : [[name, reader]]));
    const text = (value: string) => sql`${value}::pg_catalog.text`;
    const texts = (values: readonly string[]) => sql`ARRAY[${sql.join(values.map(text), sql`, `)}]::pg_catalog.text[]`;
    const columnsOf = (reader: MemoryReader): ReaderColumns => (reader.kind === 'subject' ? { kind: 'subject', subject: text(reader.subject) } : {
        kind: 'key', ownerKind: text(reader.namespace.kind), ownerId: text(reader.namespace.id), spaceIds: texts(reader.spaceIds),
        readSpaceIds: texts(reader.readSpaceIds), readClear: text(reader.readClear),
    });
    const met = { own: 0, published: 0, held: 0 };
    for (const [name, reader] of readers) {
        for (const row of await s.db.select({ ...documentFacts, clear: clearReadBy(DOCUMENT_READ_COLUMNS, columnsOf(reader)) }).from(documents)) {
            const facts = documentReadFacts(row);
            const decision = decideMemoryRead(facts, reader, { projectId: facts.projectId, clusterIds: [facts.clusterId] });
            const clear = decision.readable && readInClear(decision, reader);
            assert.equal(row.clear, clear, `${name}: ${JSON.stringify(facts).slice(0, 200)}`);
            met[!clear ? 'held' : decision.as === 'own' ? 'own' : 'published'] += 1;
        }
    }
    assert.ok(met.own > 0 && met.published > 0 && met.held > 0, `not vacuous: ${JSON.stringify(met)}`);
});
