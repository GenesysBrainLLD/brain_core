// A read's filters, held to the kernel on the rows of storeReadRuleRows.test.ts: for every reader in every scope, each filter alone and
// with another narrows the rule's rows of the documents and of the records to the rows the kernel admits that it names -- `mine` the
// rows the kernel marks the reader's own, an app the rows of its own namespace, a source the rows of that source -- and reads no other;
// `mine` alone is the rule's own arm, which judges no row's publication; and a graph's traversal narrows its records alike, in its one
// statement. Invented values only; needs a server.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { and } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
    decideMemoryRead, ownSpacesOf, publishedSpacesOf, readerNamespace, type MemoryReader, type MemoryReadScope, type StoredMemoryReadFacts,
} from '../../../../packages/kernel-authorization/src/index.ts';
import { documents, memories } from '../schema/index.ts';
import { MINE, readRuleConditions, type ReadFilters } from './readRule.ts';
import { DOCUMENT_READ_COLUMNS, MEMORY_READ_COLUMNS, documentFacts, documentReadFacts, memoryReadFactColumns, memoryReadFacts, readTraversal } from './storeReads.ts';
import { READERS, SCOPES } from './testing/readRuleCrossing.ts';
import { PARTICIPANTS, s } from './storeReadRuleRows.test.ts';

const APP = `app_${'a'.repeat(24)}`;
const OTHER_APP = `app_${'c'.repeat(24)}`;
/** Each filter alone, and with another: the writers by each arm and by both, an app no row is of, each source. */
const FILTERS: readonly ReadFilters[] = [
    { writers: [MINE] }, { writers: [APP] }, { writers: [OTHER_APP] }, { writers: [MINE, APP] }, { source: 'document' }, { source: 'said' },
    { writers: [MINE], source: 'said' }, { writers: [APP, OTHER_APP], source: 'document' },
];

type Row = { readonly key: string; readonly ownerKind: string; readonly ownerId: string; readonly source: string | null };

/** Whether a row the kernel admits as `as` passes a read's filters, as the filters say: the arms of its writers, any; its source. */
function passes(row: Row, as: 'own' | 'space_published', filters: ReadFilters): boolean {
    const writers = filters.writers === undefined
        || filters.writers.some((writer) => (writer === MINE ? as === 'own' : row.ownerKind === 'app' && row.ownerId === writer));
    return writers && (filters.source === undefined || row.source === filters.source);
}

/** Each store's rows the rule's statement reads under `filters`, keyed as `keyOf` keys them. */
const STORES = {
    documents: async (reader: MemoryReader, scope: MemoryReadScope, filters: ReadFilters) => (await s.db.select(documentFacts).from(documents)
        .where(and(...readRuleConditions(DOCUMENT_READ_COLUMNS, reader, scope, filters)))).map((row) => keyOf('documents', row)),
    records: async (reader: MemoryReader, scope: MemoryReadScope, filters: ReadFilters) => (await s.db.select(memoryReadFactColumns).from(memories)
        .where(and(...readRuleConditions(MEMORY_READ_COLUMNS, reader, scope, filters)))).map((row) => keyOf('records', row)),
} as const;

const keyOf = (store: keyof typeof STORES, row: Readonly<Record<string, unknown>>) =>
    JSON.stringify([row.projectId, row.clusterId, store === 'documents' ? row.documentId : row.memoryId]);

/** A store's rows read under `filters` against the kernel's on every row of the store, each filter's rows read and held back counted. */
async function crossed(store: keyof typeof STORES, reader: MemoryReader, scope: MemoryReadScope, filters: ReadFilters,
    every: ReadonlyArray<Row & { readonly facts: StoredMemoryReadFacts }>, met: Map<string, { read: number; narrowed: number }>) {
    const read = (await STORES[store](reader, scope, filters)).sort();
    const expected: string[] = [];
    let narrowed = 0;
    for (const row of every) {
        const decision = decideMemoryRead(row.facts, reader, scope);
        if (!decision.readable) continue;
        if (passes(row, decision.as, filters)) expected.push(row.key);
        else narrowed += 1;
    }
    assert.deepEqual(read, expected.sort(), `${store}, ${JSON.stringify(filters)}, ${JSON.stringify(reader).slice(0, 120)} in ${JSON.stringify(scope).slice(0, 120)}`);
    const seen = met.get(JSON.stringify(filters)) ?? { read: 0, narrowed: 0 };
    met.set(JSON.stringify(filters), { read: seen.read + expected.length, narrowed: seen.narrowed + narrowed });
}

// @lesson -- red with each arm taken out of the rule's SQL (readRule.ts, armsOf, readRuleConditions) alone: `mine` read as the reader's
// namespace in every Space it reads, its read cone's rows among them; an app's rows by their id with no kind, a subject spelled as the
// app's id among them; the source unread.
test('@lesson a read\'s filters narrow the rule\'s rows to the writers and the source they name, alone and together, for every reader in every scope: mine the kernel\'s own mark, an app its own namespace\'s rows; never a row the rule refuses', async () => {
    const documentRows = (await s.db.select({ ...documentFacts, source: documents.source }).from(documents))
        .map((row) => ({ key: keyOf('documents', row), ownerKind: row.ownerKind, ownerId: row.ownerId, source: row.source, facts: documentReadFacts(row) }));
    const recordRows = (await s.db.select({ ...memoryReadFactColumns, source: memories.source }).from(memories))
        .map((row) => ({ key: keyOf('records', row), ownerKind: row.ownerKind, ownerId: row.ownerId, source: row.source, facts: memoryReadFacts(row) }));
    const met = new Map<string, { read: number; narrowed: number }>();
    for (const [, reader] of READERS) {
        for (const scope of SCOPES) {
            for (const filters of FILTERS) {
                await crossed('documents', reader, scope, filters, documentRows, met);
                await crossed('records', reader, scope, filters, recordRows, met);
            }
        }
    }
    // Not vacuous: each filter but the app's no row is of read rows and held back others the rule admits.
    for (const filters of FILTERS) {
        const seen = met.get(JSON.stringify(filters))!;
        const none = filters.writers?.length === 1 && filters.writers[0] === OTHER_APP;
        assert.ok(seen.narrowed > 0 && (none ? seen.read === 0 : seen.read > 0), `${JSON.stringify(filters)}: ${JSON.stringify(seen)}`);
    }
});

// @lesson -- red with `mine` alone read under the rule's two arms, then narrowed to the own one (readRule.ts, armsOf): each row's
// publication judged for nothing and the reader's namespace bound twice, which the crossing above cannot see, the rows being the same.
test('@lesson a read narrowed to mine alone is the rule\'s own arm under its common bounds, the reader\'s namespace bound once and no row\'s publication judged, for every reader in every scope; an app named beside it keeps both arms', () => {
    const dialect = new PgDialect();
    let judged = 0;
    for (const [name, reader] of READERS) {
        for (const scope of SCOPES) {
            const { id } = readerNamespace(reader);
            const [own, published] = [ownSpacesOf(reader, scope.clusterIds).length > 0, publishedSpacesOf(reader, scope.clusterIds).length > 0];
            for (const [store, columns, publication] of [
                ['documents', DOCUMENT_READ_COLUMNS, documents.spacePublication.name], ['records', MEMORY_READ_COLUMNS, memories.spacePublication.name],
            ] as const) {
                const shape = (filters: ReadFilters) => dialect.sqlToQuery(and(...readRuleConditions(columns, reader, scope, filters))!);
                const at = `${store}, ${name} in ${JSON.stringify(scope).slice(0, 120)}`;
                for (const filters of [{ writers: [MINE] }, { writers: [MINE], source: 'said' }] as const) {
                    const { sql: text, params } = shape(filters);
                    assert.ok(!text.includes(publication), `${at}, ${JSON.stringify(filters)}: ${text}`);
                    assert.equal(params.filter((param) => param === id).length, own ? 1 : 0, `${at}, ${JSON.stringify(filters)}: ${JSON.stringify(params)}`);
                }
                assert.equal(shape({ writers: [MINE, APP] }).sql.includes(publication), published, `${at}: an app beside mine`);
                if (own && published) judged += 1;
            }
        }
    }
    assert.ok(judged > 0, 'not vacuous: readers of both arms, whose rule judges a publication beside their own rows');
});

// @lesson -- red with the traversal's rule written without the read's filters (storeReads.ts, readTraversal): a graph narrowed to its
// reader's own records read every writer's, two steps deep.
test('@lesson a graph\'s traversal narrows to the writers and the source its read names, at every step of its one statement, for every reader in every scope', async () => {
    const records = (await s.db.select({ ...memoryReadFactColumns, source: memories.source }).from(memories))
        .map((row) => ({ key: keyOf('records', row), ownerKind: row.ownerKind, ownerId: row.ownerId, source: row.source, facts: memoryReadFacts(row) }));
    const [first, second] = PARTICIPANTS.map(([participant]) => participant).sort() as [string, string];
    let met = 0;
    // The reader's own and an app's of a source: each arm in the rule of each step; every arm alone is crossed above, on the rule's SQL.
    for (const [, reader] of READERS) {
        for (const scope of SCOPES) {
            for (const filters of [{ writers: [MINE] }, { writers: [APP], source: 'document' }] as const) {
                const walked = await readTraversal(s.db, { reader, scope, filters, start: first, depth: 2, forms: [second], cap: 100_000, participants: PARTICIPANTS.length });
                const expected = records.filter((row) => {
                    const decision = decideMemoryRead(row.facts, reader, scope);
                    return decision.readable && passes(row, decision.as, filters);
                }).map((row) => row.key).sort();
                assert.deepEqual(walked.rows.map((row) => keyOf('records', row)).sort(), expected, `${JSON.stringify(filters)}, ${JSON.stringify(reader).slice(0, 120)} in ${JSON.stringify(scope).slice(0, 120)}`);
                met += expected.length;
            }
        }
    }
    assert.ok(met > 0, 'not vacuous');
});
