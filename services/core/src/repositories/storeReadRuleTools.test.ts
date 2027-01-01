// The reads past the stores' own -- the search's tools' and an agent's first context --, and the counts beside them, held to the kernel's
// decideMemoryRead, row by row, for every reader in every scope, on the rows of storeReadRuleRows.test.ts: a suite apart from
// storeReadRule.test.ts and storeReadRuleComputation.test.ts, for how long the readers and the scopes take.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decideMemoryRead, readInClear, type StoredMemoryReadFacts } from '../../../../packages/kernel-authorization/src/index.ts';
import { BASE_VOCABULARY } from '../catalog/typeContract.ts';
import { EMBEDDING_SPACE_STAMP } from '../embedding/space.ts';
import { CONTEXT_DOCUMENTS } from '../../../../packages/masker-wire/src/index.ts';
import {
    NOT_WHOLE_NAMED, RECORD_SEARCH_K, WALK_US_MOST, readCountedPassages, readCountedRecords, readCountedTableLines, readAgentContext, readPassagePlaces, readRecordPlaces, readRoles,
    readSearchSource, readTraversal, readUnitPage, searchRecords, type StoreRead,
} from './storeReads.ts';
import { READERS, SCOPES } from './testing/readRuleCrossing.ts';
import {
    agree, all, allPages, answered, DOCUMENT_IDS, documentKey, FACTS, lineKey, LINES, NAMED, ORDINALS, participantKey, PARTICIPANTS, passageKey, recordKey,
    RECORDS, s, STORED, VECTOR, WITH_A_VECTOR,
} from './storeReadRuleRows.test.ts';

// The reads the search's tools make of the records and through them, on the same rows: the records of a type naming a participant, their
// counts and what each leaves out as unknown, the roles they write, their standings, a graph's traversal and its counts, a tag's places, a
// filter of lines and its counts, each page with its counts in one statement too, and the nearest records, which hold a vector at two
// locations. A count is held where no row is: equal to the number of rows the kernel allows; a step is cut after the rule, so that a
// reader's first record is the one it keeps.
test('every read and every count of the tools holds to decideMemoryRead, row by row, for every reader in every scope', async () => {
    const [first, second] = PARTICIPANTS.map(([participant]) => participant).sort() as [string, string];
    const year = { from: '2023-03-01', to: '2023-03-31' };
    const today = '2026-11-19';
    // Each record's document, which a typed record rides on: what a tag's places count its records by.
    const documentOf = new Map((await s.sql<Array<{ project_id: string; cluster_id: string; memory_id: string; document_id: string }>>`
        SELECT project_id, cluster_id, memory_id, document_id FROM core.memories`).map((r) => [recordKey({ projectId: r.project_id, clusterId: r.cluster_id, memoryId: r.memory_id }), r.document_id]));
    let crossed = 0;
    for (const [readerName, reader] of READERS) {
        for (const scope of SCOPES) {
            const read: StoreRead = { reader, scope };
            const at = `${readerName} in ${JSON.stringify(scope)}`;
            const allowedOf = (facts: ReadonlyMap<string, StoredMemoryReadFacts>) =>
                new Set([...facts].filter(([, row]) => decideMemoryRead(row, reader, scope).readable).map(([key]) => key));
            const records = allowedOf(FACTS.records);
            const documentsAllowed = allowedOf(FACTS.documents);
            if (records.size > 0) crossed += 1;
            const filter = { typeName: 'event', participant: first, eventIn: year, today };
            // The page and its counts, of one statement: the rows the kernel allows, and as many counted.
            const counted = await answered(`records: ${at}`, () => allPages((after) => readCountedRecords(s.db, { ...read, ...filter, take: all(after) })));
            agree(`records: ${at}`, counted.map(recordKey), STORED.records, records, FACTS.records);
            const expected = { matching: records.size, unknownEvent: 0, unknownDocument: 0, unknownRole: 0, mentionedOnly: 0 };
            assert.deepEqual({ ...(await readCountedRecords(s.db, { ...read, ...filter })).counts }, expected, `counts of records: ${at}`);
            // Of no document and no role's period: each record unknown to the two filters, counted as the kernel allows it.
            const { counts: unknown } = await readCountedRecords(s.db, { ...read, typeName: 'event', documentIn: year, roleIn: year, today });
            assert.deepEqual([unknown.matching, unknown.unknownDocument, unknown.unknownRole], [0, records.size, records.size], `unknown counts: ${at}`);
            const roles = await readRoles(s.db, { ...read, typeName: 'event', participant: first, saidIn: true });
            assert.deepEqual({ ...roles, roles: roles.roles.map(({ role, records: n }) => ({ role, records: n })) },
                records.size === 0 ? { roles: [], total: 0 } : { roles: [{ role: 'party', records: records.size }], total: 1 }, `roles: ${at}`);
            // Each role's writers, the namespaces of the records the kernel allows alone.
            const namespaceOf = (w: { readonly ownerKind: string; readonly ownerId: string }) => `${w.ownerKind} ${w.ownerId}`;
            assert.deepEqual(new Set(roles.roles.flatMap((r) => r.writers.map(namespaceOf))), new Set([...records].map((key) => namespaceOf(FACTS.records.get(key)!))),
                `roles' writers: ${at}`);
            assert.ok(roles.roles.every((r) => r.saidIn !== null && r.writers.some((w) => namespaceOf(w) === `${r.saidIn![3]} ${r.saidIn![4]}`)), `the record that writes each role, one of theirs: ${at}`);
            // Each record's standing in its unit, read with its page: the same rows, each marked.
            const marked = await answered(`standings: ${at}`, () => allPages((after) => readCountedRecords(s.db, { ...read, ...filter, standingsAt: today, take: all(after) })));
            assert.deepEqual([marked.map(recordKey), marked.every((row) => typeof row.standing?.[0] === 'string')], [counted.map(recordKey), true], `standings: ${at}`);
            // A traversal from one participant, the other its form: each record reached once through the first, with its two participants in
            // their order, every one through the form too, each kept; the second step reaches the other participant and reads no record again.
            const traversal = { ...read, start: first, depth: 2, forms: [second], at: year, today, participants: PARTICIPANTS.length };
            const whole = await answered(`a traversal: ${at}`, () => readTraversal(s.db, { ...traversal, cap: 100_000 }));
            const distinct = whole.rows.map(recordKey);
            agree(`a traversal: ${at}`, distinct, STORED.records, records, FACTS.records);
            agree(`a traversal's participants: ${at}`, whole.rows.flatMap((r) => (r.participants ?? []).map((p, i) => participantKey({ ...r, ...p, ordinal: i + 1 }))),
                STORED.participants, records, FACTS.records);
            const n = records.size;
            assert.deepEqual([whole.rows.every((r) => r.level === 1 && r.participantsOfRecord === PARTICIPANTS.length), { ...whole.counts }],
                [true, { levels: [{ from: 1, cut: null }, { from: n === 0 ? 0 : 1, cut: null }], undated: 0, reached: n === 0 ? 0 : 1,
                    forms: n === 0 ? null : [{ tag: second, records: n, readHere: n }], places: n === 0 ? { passages: 0, records: 0 } : null }], `a traversal's counts: ${at}`);
            // At a cap of one, each identity's first record, its degree counted and the record cut after, after the rule: the first through the
            // first participant, the next, the first not read, through the other, and the form's first, the one read.
            const after = (key: string | undefined) => (key === undefined ? undefined : (JSON.parse(key) as string[]).slice(1));
            const capped = await answered(`a traversal of one: ${at}`, () => readTraversal(s.db, { ...traversal, cap: 1 }));
            assert.deepEqual([capped.rows.map((r) => [r.level, recordKey(r)]), { ...capped.counts }], [distinct.slice(0, 2).map((key, i) => [i + 1, key]), {
                levels: [{ from: 1, cut: n > 1 ? [{ entity: first, records: n, after: after(distinct[0]) }] : null },
                    { from: n === 0 ? 0 : 1, cut: n > 2 ? [{ entity: second, records: n - 1, after: after(distinct[1]) }] : null }],
                undated: 0, reached: n === 0 ? 0 : 1, forms: n === 0 ? null : [{ tag: second, records: n, readHere: 1 }], places: n === 0 ? { passages: 0, records: 0 } : null,
            }], `a traversal of one: ${at}`);
            // Where it keeps none, the start's places: a participant's records under a role none holds, a person's passages the documents name.
            const unrelated = await readTraversal(s.db, { ...read, start: first, depth: 1, roles: ['nobody'], cap: 1, participants: 1 });
            const named = await readTraversal(s.db, { ...read, start: NAMED, depth: 1, cap: 1, participants: 1 });
            assert.deepEqual([unrelated.rows, unrelated.counts.places, named.rows, named.counts.places],
                [[], { passages: 0, records: n }, [], { passages: ORDINALS.length * documentsAllowed.size, records: 0 }], `a traversal's places: ${at}`);
            // A tag's places: the passages naming it by document, the records naming it, counted.
            const places = await answered(`places: ${at}`, () => allPages((after) => readPassagePlaces(s.db, { ...read, tags: [NAMED], take: all(after) })));
            agree(`places: ${at}`, places.map(documentKey), STORED.documents, documentsAllowed, FACTS.documents);
            assert.ok(places.every((p) => p.passages === ORDINALS.length && p.tag === NAMED), `places: ${at}`);
            assert.equal((await readCountedPassages(s.db, { ...read, tag: NAMED })).counts.matching, ORDINALS.length * documentsAllowed.size, `passages counted: ${at}`);
            const byDocument = new Map<string, number>();
            for (const key of records) byDocument.set(documentOf.get(key)!, (byDocument.get(documentOf.get(key)!) ?? 0) + 1);
            // A tag's records counted by document, as a map: each document once, its count, in whatever order the cluster's collation reads
            // the documents.
            const placed = (await allPages((after) => readRecordPlaces(s.db, { ...read, tags: [first], take: all(after) }))).map((r) => ({ ...r }));
            assert.deepEqual([placed.length, new Set(placed.map((r) => r.documentId)).size, new Map(placed.map((r) => [r.documentId, r.records])), placed.every((r) => r.tag === first)],
                [byDocument.size, byDocument.size, byDocument, true], `records' places: ${at}`);
            // The lines and their counts, of one statement: the lines the kernel allows; and the counts of a cell under its column, the
            // table's first line read beside each line, under the rule.
            const countedLines = await answered(`counted lines: ${at}`, () => allPages((after) => readCountedTableLines(s.db, { ...read, take: all(after) })));
            agree(`counted lines: ${at}`, countedLines.map(lineKey), STORED.lines, documentsAllowed, FACTS.documents);
            const linesExpected = { named: LINES.length * documentsAllowed.size, matching: documentsAllowed.size, tablesWithout: 0, otherShape: 0,
                headsWithout: null, anyLine: documentsAllowed.size > 0 };
            assert.deepEqual({ ...(await readCountedTableLines(s.db, { ...read, cells: [{ column: ' wren ', texts: ['WREN'] }] })).counts }, linesExpected,
                `lines: ${at}`);
            // The nearest: as many as the kernel allows of those that hold a vector, at most K, none twice.
            const nearest = await answered(`nearest: ${at}`, () => searchRecords(s.db, { ...read, vector: JSON.parse(VECTOR) as number[], embeddingModel: EMBEDDING_SPACE_STAMP,
                day: new Date().toISOString().slice(0, 10), generation: 0 }));
            const keys = nearest.map(recordKey);
            const withVector = [...records].filter((key) => WITH_A_VECTOR.has(key));
            assert.equal(new Set(keys).size, keys.length, `nearest: ${at}: none twice`);
            assert.ok(keys.every((key) => records.has(key) && WITH_A_VECTOR.has(key)), `nearest: ${at}`);
            assert.equal(keys.length, Math.min(RECORD_SEARCH_K, withVector.length), `nearest: ${at}`);
        }
    }
    assert.ok(crossed > 5, 'not vacuous: readers read records in scopes');
});

// An agent's reads (storeReads.ts) on the same rows: its first context -- the documents it lists, the first CONTEXT_DOCUMENTS by id, how many
// there are, their lines and the records of each type counted, a statement said none of them (unsaid) -- and its search's source -- the
// passages asked, a table line's passage, the briefs, the records --, each held to the kernel for every reader in every scope.
test('every read of an agent and every count of its first context holds to decideMemoryRead, row by row, for every reader in every scope, its first context listing no statement said', async () => {
    const said = new Set((await s.sql<Array<{ project_id: string; cluster_id: string; document_id: string }>>`
        SELECT project_id, cluster_id, document_id FROM core.documents WHERE source = 'said'`).map((r) => documentKey({ projectId: r.project_id, clusterId: r.cluster_id, documentId: r.document_id })));
    let saidAside = 0;
    const asked = {
        passages: DOCUMENT_IDS.flatMap((documentId) => ORDINALS.map((ordinal) => ({ documentId, ordinal }))),
        lines: DOCUMENT_IDS.flatMap((documentId) => LINES.map(([tableNo, lineNo]) => ({ documentId, tableNo, lineNo }))),
        briefs: DOCUMENT_IDS, records: RECORDS,
    };
    let crossed = 0;
    const clearSeen = new Set<boolean>();
    for (const [readerName, reader] of READERS) {
        for (const scope of SCOPES) {
            const read: StoreRead = { reader, scope };
            const at = `${readerName} in ${JSON.stringify(scope)}`;
            const allowedOf = (facts: ReadonlyMap<string, StoredMemoryReadFacts>) =>
                new Set([...facts].filter(([, row]) => decideMemoryRead(row, reader, scope).readable).map(([key]) => key));
            const documentsAllowed = allowedOf(FACTS.documents);
            const recordsAllowed = allowedOf(FACTS.records);
            if (documentsAllowed.size > 0 && recordsAllowed.size > 0) crossed += 1;
            const context = await answered(`first context: ${at}`, () => readAgentContext(s.db, { ...read, space: scope.clusterIds[0] ?? 'space-1', lists: true }));
            const listable = new Set([...documentsAllowed].filter((key) => !said.has(key)));
            saidAside += documentsAllowed.size - listable.size;
            const listed = STORED.documents.filter((row) => listable.has(row.parent)).slice(0, CONTEXT_DOCUMENTS).map((row) => row.key);
            assert.deepEqual(context.documents.map(documentKey), listed, `first context's documents: ${at}`);
            assert.deepEqual([context.documentsTotal, context.lines], [listable.size, LINES.length * listable.size], `first context's counts: ${at}`);
            assert.deepEqual(context.types.map((t) => [t.typeName, t.records, t.description]),
                [['event', recordsAllowed.size, BASE_VOCABULARY.find((type) => type.typeName === 'event')!.description]], `first context's catalog: ${at}`);
            const source = await answered(`search's source: ${at}`, () => readSearchSource(s.db, { ...read, ...asked }));
            // A document's id is one in its project: its Space is the fact's of that id in the scope's project.
            const spaceOf = (documentId: string) => [...FACTS.documents.values()].find((f) => f.projectId === scope.projectId && f.memoryId === documentId)?.clusterId ?? '';
            const ofDocument = (documentId: string) => ({ projectId: scope.projectId, clusterId: spaceOf(documentId), documentId });
            const passageKeys = source.passages.map((p) => passageKey({ ...ofDocument(p.documentId), ordinal: p.ordinal }));
            agree(`search's source's passages: ${at}`, passageKeys, STORED.passages, documentsAllowed, FACTS.documents);
            assert.equal(source.lines.length, LINES.length * documentsAllowed.size, `search's source's lines, each with its passage: ${at}`);
            agree(`search's source's briefs: ${at}`, source.briefs.map((b) => documentKey(ofDocument(b.documentId))), STORED.documents, documentsAllowed, FACTS.documents);
            agree(`search's source's records: ${at}`, source.records.map((r) => recordKey({ ...r, projectId: scope.projectId })), STORED.records, recordsAllowed, FACTS.records);
            // @lesson -- red with an agent's read taken in clear whatever its reader reads it as (storeReads.ts, readSearchSource): a release's
            // tie reads a row a reading cone alone holds, and a marked name is shown a model whatever the level its issuer gave the key.
            const clearOf = (facts: StoredMemoryReadFacts | undefined) => {
                const decision = facts === undefined ? null : decideMemoryRead(facts, reader, scope);
                return decision !== null && decision.readable && readInClear(decision, reader);
            };
            const documentClear = (documentId: string) => clearOf(FACTS.documents.get(documentKey(ofDocument(documentId))));
            const inClear = [...source.passages.map((p) => [p.clear, documentClear(p.documentId)]), ...source.briefs.map((b) => [b.clear, documentClear(b.documentId)]),
                ...source.records.map((r) => [r.clear, clearOf(FACTS.records.get(recordKey({ ...r, projectId: scope.projectId })))])];
            assert.deepEqual(inClear.map(([read]) => read), inClear.map(([, kernel]) => kernel), `search's source in clear as the kernel reads it: ${at}`);
            for (const [read] of inClear) clearSeen.add(read as boolean);
        }
    }
    assert.deepEqual([...clearSeen].sort(), [false, true], 'not vacuous: rows read in clear and rows not');
    assert.ok(crossed > 5 && saidAside > 0, 'not vacuous: readers read documents and records in scopes, statements said among what they may read');
});

// The documents not read whole that a page of units is told beside (storeReads.ts, notReadWhole), on the same rows, two sections of each document's three left: as many
// as the kernel allows, with their sections, and the first of them by id, each decided again. Red with the count outside the rule, under the records' facts, or under a part of it.
test('the documents a page of units says were not read whole are those decideMemoryRead allows, for every reader in every scope', async () => {
    await s.sql`UPDATE core.documents SET records_residue = records_residue || '{"sections": 3, "unread": 1, "saturated": 1}' WHERE stage = 3`;
    const types = new Map((await s.sql<Array<{ project_id: string; type_id: string }>>`SELECT project_id, type_id FROM core.record_types WHERE type_name = 'event'`).map((r) => [r.project_id, r.type_id]));
    let crossed = 0;
    for (const [readerName, reader] of READERS) {
        for (const scope of SCOPES) {
            const at = `${readerName} in ${JSON.stringify(scope)}`;
            const allowed = STORED.documents.filter(({ key }) => decideMemoryRead(FACTS.documents.get(key)!, reader, scope).readable);
            if (allowed.length > 0) crossed += 1;
            const { notWhole } = await readUnitPage(s.db, { reader, scope, generation: 0, day: '2026-11-19', typeId: types.get(scope.projectId) ?? 'typ_none', keyFields: [], rows: 1, walkMost: WALK_US_MOST });
            const first = allowed.slice(0, NOT_WHOLE_NAMED).map(({ key }) => (JSON.parse(key) as string[])[2]);
            assert.deepEqual(notWhole, allowed.length === 0 ? null : { documents: allowed.length, sections: 3 * allowed.length, unread: allowed.length, inPart: allowed.length, first }, at);
        }
    }
    assert.ok(crossed > 5, 'not vacuous: readers read documents in scopes');
});
