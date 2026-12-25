// The computation's reads (services/core/src/answer/private.ts) and the writes the rows a reader may read name, held to the kernel's
// decideMemoryRead, row by row, for every reader in every scope, on the rows of storeReadRuleRows.test.ts: a suite apart from
// storeReadRuleTools.test.ts, for how long the readers and the scopes take.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decideMemoryRead, type StoredMemoryReadFacts } from '../../../../packages/kernel-authorization/src/index.ts';
import { readLinesAsRows, readNamedWrites, type StoreRead } from './storeReads.ts';
import { READERS, SCOPES } from './testing/readRuleCrossing.ts';
import {
    agree, answered, DOCUMENT_IDS, type DocumentAddress, documentCount, documentKey, FACTS, KEY_ID, lineKey, NAMESPACES, NS_OF_DOCUMENT, NS_OF_RECORD, nsOf,
    PIECE, s, STORED, WRITE_FAMILY,
} from './storeReadRuleRows.test.ts';

// The computation's reads (services/core/src/answer/private.ts), on the same rows: the lines as rows -- every document's line of the
// column named, the kernel's documents' alone; of one unit all its documents value alike, the latest stated; a column no table names,
// every table counted --; and the writes the rows a reader may read name -- each document's page's and brief's, each record's family's,
// read where the kernel allows any row that names it, each dictionary whole, and the wraps of its Space's epoch.
test('the computation\'s reads hold to decideMemoryRead, row by row, for every reader in every scope', async () => {
    // A line of the column named in each document, in their documents' receipt order, as a computation takes them.
    const stored = await s.sql<Array<DocumentAddress & { ticket: string; attested: boolean }>>`
        SELECT project_id AS "projectId", cluster_id AS "clusterId", document_id AS "documentId", received_ticket::text AS ticket, day_stated AS attested FROM core.documents`;
    const tickets = new Map(stored.map((r) => [documentKey(r), BigInt(r.ticket)]));
    // A document whose row states its day (day_stated): none here, every one a PDF's page of no day of issue, so that receipts order them.
    const dated = new Set(stored.filter((r) => r.attested).map(documentKey));
    const parentOf = new Map(STORED.lines.map((row) => [row.key, row.parent]));
    const eligible = STORED.lines.filter((row) => row.key.endsWith(',1,2]'))
        .sort((a, b) => { const x = tickets.get(a.parent)!; const y = tickets.get(b.parent)!; return x < y ? -1 : x > y ? 1 : 0; });
    assert.equal(eligible.length, documentCount, 'a line of the column named in each document, past its table\'s first');
    let crossed = 0;
    for (const [readerName, reader] of READERS) {
        for (const scope of SCOPES) {
            const read: StoreRead = { reader, scope };
            const at = `${readerName} in ${JSON.stringify(scope)}`;
            const allowedOf = (facts: ReadonlyMap<string, StoredMemoryReadFacts>) =>
                new Set([...facts].filter(([, row]) => decideMemoryRead(row, reader, scope).readable).map(([key]) => key));
            const documentsAllowed = allowedOf(FACTS.documents);
            const recordsAllowed = allowedOf(FACTS.records);
            if (documentsAllowed.size > 0 && recordsAllowed.size > 0) crossed += 1;
            const lines = await answered(`lines as rows: ${at}`, () => readLinesAsRows(s.db, { day: '2026-11-19', ...read, documentIds: DOCUMENT_IDS, value: { names: [' WREN '] } }));
            agree(`lines as rows: ${at}`, lines.rows.map(lineKey), eligible, documentsAllowed, FACTS.documents);
            assert.ok(lines.rows.every((row) => row.value === 'Wren' && row.unit === null && JSON.stringify(row.labels) === '["Quill"]'), `lines' cells: ${at}`);
            const { matched, beside, ...counted } = lines.counts;
            assert.equal(beside, null, 'none beside them: a read that is told of nothing asks none');
            assert.deepEqual({ ...counted }, { taken: documentsAllowed.size, repeated: 0, later: 0, tablesWithout: 0, otherShape: 0, headsWithout: null, statedTwice: null, unitsStatedTwice: 0,
                labelledTwice: null, unitsLabelledTwice: 0 },
                `lines' counts: ${at}`);
            // The documents of the lines read, by their versions: the rule's alone.
            const allowedIds = new Set([...FACTS.documents].filter(([key]) => documentsAllowed.has(key)).map(([, facts]) => facts.memoryId));
            assert.deepEqual(new Set((matched ?? []).map(([documentId]) => documentId)), allowedIds, `lines' documents: ${at}`);
            // Of one unit, every document's line of one value: the one kept is its latest stated, of the latest day its row states, then of the
            // document received last, the last of those lines in receipt order (answer/private.test.ts holds the rule of proof).
            const unit = await answered(`lines of a unit: ${at}`, () => readLinesAsRows(s.db, { day: '2026-11-19', ...read, documentIds: DOCUMENT_IDS, value: { position: -1 }, unit: { names: ['quill'] } }));
            const keys = lines.rows.map(lineKey);
            const ofADay = keys.filter((key) => dated.has(parentOf.get(key)!));
            const last = (ofADay.length > 0 ? ofADay : keys).at(-1);
            assert.deepEqual(unit.rows.map(lineKey), last === undefined ? [] : [last], `the lines of a unit: ${at}`);
            assert.deepEqual([unit.counts.taken, unit.counts.repeated], [Math.min(1, documentsAllowed.size), Math.max(0, documentsAllowed.size - 1)], `a unit's counts: ${at}`);
            const none = await readLinesAsRows(s.db, { day: '2026-11-19', ...read, documentIds: DOCUMENT_IDS, value: { names: ['nobody'] }, saidIn: true });
            assert.deepEqual([none.rows.length, none.counts.tablesWithout, none.counts.headsWithout?.map((h) => h.head) ?? null],
                [0, documentsAllowed.size, documentsAllowed.size === 0 ? null : Array.from({ length: Math.min(4, documentsAllowed.size) }, () => ['Quill', 'Wren'])],
                `a column no table names: ${at}`);
            // Each first line's writer, a document's the kernel allows.
            const writers = new Set([...documentsAllowed].map((key) => FACTS.documents.get(key)!).map((f) => `${f.ownerKind} ${f.ownerId}`));
            assert.ok((none.counts.headsWithout ?? []).every((h) => writers.has(`${h.saidIn![3]} ${h.saidIn![4]}`)), `the first lines' writers: ${at}`);
            // The writes: of each namespace a row the kernel allows names, its dictionary and the wraps of its Space's epoch.
            const named = await answered(`the writes rows name: ${at}`, () => readNamedWrites(s.db, { ...read, namespaces: [...NAMESPACES, nsOf(1, 99_999)] }));
            const expected = new Set([...[...documentsAllowed].flatMap((key) => NS_OF_DOCUMENT.get(key)!), ...[...recordsAllowed].map((key) => NS_OF_RECORD.get(key)!)]);
            assert.deepEqual(named.writes.map((w) => w.namespace).sort(), [...expected].sort(), `the writes rows name: ${at}`);
            assert.ok(named.writes.every((w) => scope.clusterIds.includes(w.space) && w.memoryId === WRITE_FAMILY && w.dictionary.length === 1
                && w.dictionary[0] === PIECE.toString('base64url')), `the writes' dictionaries: ${at}`);
            assert.deepEqual(named.sourceKeys.map((k) => `${k.purpose}/${k.space}/${k.counter}/${k.kid}`).sort(),
                [...new Set(named.writes.map((w) => `2/${w.space}/0/${KEY_ID}`))].sort(), `the wraps: ${at}`);
        }
    }
    assert.ok(crossed > 5, 'not vacuous: readers read documents and records in scopes');
});
