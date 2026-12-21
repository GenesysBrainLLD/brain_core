// The day order of a page's rows (storeReads.ts, dayOrderOfSet): each row's version's place among the versions of its day that its
// read's set holds, the same on every page of the read, ranked once for the set whatever plan the page's estimate leads to. Six
// documents of one writer, five received on one day -- two pairs at one instant, their tickets the other way to their ids -- and one
// the next, each of three passages, three lines of a table and three records, a typed record riding on its document. Read four rows a page by
// the passages, the lines and the records, on rows no ANALYZE has read yet and once analyzed. Invented values only. Needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { connectDatabase, type Executor } from '../../../../packages/db/src/index.ts';
import { BASE_VOCABULARY } from '../catalog/typeContract.ts';
import { recordTypes } from '../schema/index.ts';
import { spaceKeyOf } from '../search/lexical.ts';
import { readCountedPassages, readCountedRecords, readCountedTableLines, readTraversal, type StoreRead } from './storeReads.ts';
import { heldRelay } from './testing/heldRelay.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { statementLog } from './testing/statementLog.ts';
import { sentAllBy } from './testing/vectorPlans.ts';

let s: ScratchDatabase;
const PROJECT = 'prj-day-order';
const SPACE = 'space-day-order';
const WREN = 'wren';
const read: StoreRead = { reader: { kind: 'subject', subject: WREN }, scope: { projectId: PROJECT, clusterIds: [SPACE] } };
const documentId = (n: number) => `doc_${n.toString(16).padStart(32, '0')}`;
/** Each document's receipt, its instant and ticket, and its place among the versions of its day: of one instant, the lower ticket first. */
const RECEIPTS = [
    { n: 1, at: '2026-11-30T09:00:00Z', ticket: 11, order: 4 },
    { n: 2, at: '2026-11-30T08:00:00Z', ticket: 13, order: 2 },
    { n: 3, at: '2026-11-30T09:00:00Z', ticket: 10, order: 3 },
    { n: 4, at: '2026-11-30T10:00:00Z', ticket: 9, order: 5 },
    { n: 5, at: '2026-11-30T08:00:00Z', ticket: 12, order: 1 },
    { n: 6, at: '2026-12-01T07:00:00Z', ticket: 8, order: 1 },
] as const;
const DOCUMENTS = RECEIPTS.map((r) => documentId(r.n));
const ORDER = new Map<string | null, number>(RECEIPTS.map((r) => [documentId(r.n), r.order] as const));
const PER_DOCUMENT = 3;
/** The identity every record of a document names, which a graph starts from. */
const START = `[PERSON_${'d'.repeat(16)}]`;
/** The write every record names (memories_tier3_ns_fk). */
const WRITE = 'e'.repeat(16);

before(async () => {
    s = await createScratchDatabase();
    await s.sql`INSERT INTO core.users (subject) VALUES (${WREN})`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${PROJECT}, ${WREN}, 'Day order')`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${PROJECT}, ${SPACE}, 'A Space')`;
    await s.db.insert(recordTypes).values(BASE_VOCABULARY.map((t) => ({ ...t, projectId: PROJECT })));
    await s.sql`INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by)
                VALUES (${PROJECT}, ${WRITE}, 'family', ${SPACE}, ${'e'.repeat(32)}, 'TEST')`;
    let last = 0;
    const event = () => ({ project_id: PROJECT, cluster_id: SPACE, memory_id: (++last).toString(16).padStart(32, '0'), owner_kind: 'subject', owner_id: WREN,
        memory_type: 'event', type_version: 1, content: `A meeting, ${last}.`, extracted_fields: s.sql.json({ name: `A meeting ${last}` }), tier3_ns: WRITE });
    // Written last first, so that neither the order they were written in nor their records' ids is their receipts' order.
    for (const receipt of [...RECEIPTS].reverse()) {
        const id = documentId(receipt.n);
        const fingerprint = createHash('sha256').update(id).digest('hex');
        await s.sql`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version)
                    VALUES (${PROJECT}, ${SPACE}, ${id}, 'subject', ${WREN}, ${`pdf_${receipt.n.toString(16).padStart(16, '0')}`}, 1)`;
        await s.sql.begin(async (tx) => {
            await tx`UPDATE core.documents SET version = 1, stage = 3, source_fingerprint = ${fingerprint}, erasure_mark = ${[1, 3, 0]}, records_mark = 0,
                         coverage = ${tx.json({})}, brief_residue = ${tx.json({ unread: 0, dropped: 0, tooLong: 0, bare: 0, cut: 0, said: 0 })},
                         records_residue = ${tx.json({ sections: 1, unread: 0, saturated: 0, beyondBound: 0, refused: 0, tooLong: 0, dropped: 0, typesAtBound: 0, typesRefused: {} })},
                         version_at = ${receipt.at}, version_ticket = ${receipt.ticket}, speaker = 'person', source = 'document'
                     WHERE project_id = ${PROJECT} AND document_id = ${id}`;
            for (let p = 1; p <= PER_DOCUMENT; p++) {
                await tx`INSERT INTO core.passages (project_id, document_id, version, ordinal, page, text, is_table, space_key)
                         VALUES (${PROJECT}, ${id}, 1, ${p}, ${p}, ${`The meeting of the ${p}th.`}, false, ${spaceKeyOf(PROJECT, SPACE)})`;
                await tx`INSERT INTO core.table_lines (project_id, document_id, table_no, line_no, page, ordinal, cells)
                         VALUES (${PROJECT}, ${id}, 1, ${p}, 1, 1, ${['Lot', `line ${p}`]})`;
                const record = event();
                await tx`INSERT INTO core.memories ${tx({ ...record, document_id: id, document_version: 1, source_fingerprint: fingerprint, passage_ordinal: p, erasure_mark: 0 } as never)}`;
                await tx`INSERT INTO core.record_participants (project_id, cluster_id, memory_id, ordinal, participant, role)
                         VALUES (${PROJECT}, ${SPACE}, ${record.memory_id}, 1, ${START}, 'party')`;
            }
        });
    }
});
after(async () => { await s?.drop(); });

type Row = { readonly documentId: string | null; readonly dayOrder: number | null };
type Read = { readonly name: string; readonly page: (db: Executor, after: unknown) => Promise<{ readonly rows: readonly Row[]; readonly next: unknown }> };
/** The three reads whose rows say their day order, four rows a page. */
const READS: readonly Read[] = [
    { name: 'passages', page: (db, at) => readCountedPassages(db, { ...read, documentIds: DOCUMENTS, take: { rows: 4, after: at as never } }) },
    { name: 'lines', page: (db, at) => readCountedTableLines(db, { ...read, documentIds: DOCUMENTS, take: { rows: 4, after: at as never } }) },
    { name: 'records', page: (db, at) => readCountedRecords(db, { ...read, typeName: 'event', documents: true, take: { rows: 4, after: at as never } }) },
];

/** Every page of a read, from its first, each its rows. */
async function everyPage(r: Read): Promise<Array<readonly Row[]>> {
    const pages: Array<readonly Row[]> = [];
    let at: unknown;
    do {
        const page = await r.page(s.db, at);
        pages.push(page.rows);
        at = page.next;
    } while (at !== null && pages.length < 20);
    return pages;
}

// @lesson -- red with a day's versions ranked by their instants alone, or their tickets the other way (storeReads.ts, dayOrderOver), or
// ranked among a page's rows (dayOrderOfSet given the page): two versions of one instant took one place, or the next page began again.
test('@lesson a row\'s day order is its version\'s place among the versions of its day its read\'s set holds, receipt then ticket: the same on every page, a document\'s rows on two pages alike', async () => {
    for (const r of READS) {
        const pages = await everyPage(r);
        const rows = pages.flat();
        assert.deepEqual(rows.map((row) => [row.documentId, row.dayOrder]), rows.map((row) => [row.documentId, ORDER.get(row.documentId)]), r.name);
        assert.deepEqual(DOCUMENTS.map((d) => rows.filter((row) => row.documentId === d).length), DOCUMENTS.map(() => PER_DOCUMENT), `${r.name}: every row once`);
        assert.ok(DOCUMENTS.filter((d) => pages.filter((page) => page.some((row) => row.documentId === d)).length > 1).length >= 2, `${r.name}: documents on two pages`);
    }
});

type Planned = { readonly 'Node Type'?: string; readonly 'Parent Relationship'?: string; readonly 'Actual Loops'?: number; readonly 'Actual Rows'?: number;
    readonly Output?: readonly string[]; readonly Plans?: readonly Planned[] };
const nodes = (node: Planned): Planned[] => [node, ...(node.Plans ?? []).flatMap(nodes)];
/** A window whose rows carry a day's rank: the one that ranks, below any window that passes the rank on. */
const ranks = (node: Planned) => node['Node Type'] === 'WindowAgg' && (node.Output ?? []).some((output) => output.includes('dense_rank'));

/** A page's one statement as it ran: its plan's nodes, each with how many times it ran. */
async function ran(r: Read, at: unknown): Promise<Planned[]> {
    const sent = await sentAllBy(s, (db) => r.page(db, at));
    assert.equal(sent.length, 1, `${r.name}: one statement`);
    const [row] = await s.sql.unsafe(`EXPLAIN (ANALYZE, VERBOSE, COSTS OFF, TIMING OFF, SUMMARY OFF, FORMAT JSON) ${sent[0]!.sql}`, [...sent[0]!.params] as never[]);
    return nodes((row!['QUERY PLAN'] as Array<{ Plan: Planned }>)[0]!.Plan);
}

// @lesson -- red with a row's day order read by a subquery of each row (storeReads.ts, dayOrderOf), the set's orders joined to the page, or
// ranked over the set's rows (dayOrderOfSet given them): the window runs again for each row, or the set is read again for it, where the
// planner estimates the page at a row, or the window ranks every row of the set where its documents are enough.
test('@lesson a page\'s day orders are ranked once for its read\'s set, a document once: one run of the window over the set\'s documents and no subquery of a row that reads the set, on rows no ANALYZE has read yet and once analyzed', async () => {
    // Each page's runs of the day's window, its rows a run, and the runs of the subqueries that rank the set or read it run again for a row.
    const ranked: Array<readonly [string, readonly number[], readonly number[], readonly number[]]> = [];
    for (const analyzed of [false, true]) {
        if (analyzed) await s.sql`ANALYZE core.documents, core.passages, core.table_lines, core.memories`;
        for (const r of READS) {
            const next = (await r.page(s.db, undefined)).next;
            for (const [page, at] of [['first', undefined], ['next', next]] as const) {
                const plan = await ran(r, at);
                const windows = plan.filter((n) => ranks(n) && !nodes(n).slice(1).some(ranks));
                const perRow = plan.filter((n) => n['Parent Relationship'] === 'SubPlan' && n['Actual Loops']! > 1
                    && nodes(n).some((m) => m['Node Type'] === 'WindowAgg' || m['Node Type'] === 'CTE Scan'));
                ranked.push([`${r.name}, its ${page} page, ${analyzed ? 'analyzed' : 'no ANALYZE'}`, windows.map((n) => n['Actual Loops']!), windows.map((n) => n['Actual Rows']!),
                    perRow.map((n) => n['Actual Loops']!)]);
            }
        }
    }
    assert.deepEqual(ranked.filter(([, loops, rows, perRow]) => loops.length !== 1 || loops[0] !== 1 || rows[0] !== DOCUMENTS.length || perRow.length > 0), []);
    assert.equal(ranked.length, 2 * READS.length * 2);
});

// @lesson -- red with the graph's records reading their documents' day orders by a join the planner runs as a nested loop (storeReads.ts,
// readTraversal, `numbered`): the day's window ran again for each record the graph kept.
test('@lesson a graph ranks the day of its records\' documents once, whatever the records it keeps: one run of the window over its documents', async () => {
    const sent = await sentAllBy(s, (db) => readTraversal(db, { ...read, start: START, depth: 1, cap: 60, participants: 2 }));
    const statement = sent.at(-1)!;
    const [row] = await s.sql.unsafe(`EXPLAIN (ANALYZE, VERBOSE, COSTS OFF, TIMING OFF, SUMMARY OFF, FORMAT JSON) ${statement.sql}`, [...statement.params] as never[]);
    const plan = nodes((row!['QUERY PLAN'] as Array<{ Plan: Planned }>)[0]!.Plan);
    const windows = plan.filter((n) => ranks(n) && !nodes(n).slice(1).some(ranks));
    assert.deepEqual([windows.map((n) => n['Actual Loops']), windows.map((n) => n['Actual Rows'])], [[1], [DOCUMENTS.length]], 'one run, a row each document');
});

// @lesson -- red with a page's day orders read in a statement of their own, or the set's receipts sent to the client to be ranked there.
test('@lesson a page of each read, its rows\' day orders with it, is one statement and two round trips through the product\'s client', async () => {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const log = await statementLog(url.toString());
    const relay = await heldRelay(log.url);
    const product = connectDatabase(relay.url, { max: 1 });
    try {
        await product.db.execute(sql`SELECT 1`);
        for (const r of READS) {
            log.clear();
            const trips = relay.counts().roundTrips;
            await r.page(product.db, undefined);
            assert.deepEqual({ statements: log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text)).length, roundTrips: relay.counts().roundTrips - trips },
                { statements: 1, roundTrips: 2 }, r.name);
        }
    } finally {
        await product.close();
        await relay.close();
        await log.close();
    }
});
