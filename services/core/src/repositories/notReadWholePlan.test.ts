// What a page of a set says was not read for its records (storeReads.ts, notReadWhole) is read by documents_not_read_whole_idx, which holds those
// documents alone: no row of any other, and, past the bound, no more rows of theirs than it, in one Space and in fifty, where one document is short
// of its records and where every one is, in a table of one project's and of several', with no statistics, as of a table just written, and with fresh
// ones, whatever the read narrows itself to. The suite plans the very statement that the page sends, its text and its parameters taken from the
// driver, over 10,000 documents, under the 30,000 rows ANALYZE samples, so that the statistics are the whole table's and the plans the same from run
// to run; then plans it again with the index dropped, in a transaction rolled back, the reading's positive control: the same words, off the table.
// Every value is invented. Needs a server, as the other suites here (testing/scratchDatabase.ts).

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { sql } from 'drizzle-orm';
import { NOT_WHOLE_COUNTED, WALK_US_MOST, readUnitPage, type NotReadWhole, type StoreRead } from './storeReads.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { sentBy } from './testing/vectorPlans.ts';

const PROJECT = 'prj-short';
const [WRITER, READER] = ['TEST-writer', 'TEST-reader'];
const INDEX = 'documents_not_read_whole_idx';
/** The documents of the table, whosever, and how many of each project's, its first, were sent, each other a memory said. */
const ROWS = 10_000;
const DOCUMENTS = 20;
const WAITS = { timeout: 120_000 };

/** Where the documents are, the table's shared out among the projects one by one, and each project's among its Spaces; and which are short of their records. */
type Shape = { readonly projects: number; readonly spaces: number; readonly short: 'one' | 'every' };

/**
 * A database of ROWS documents at their third stage, published to their Spaces, no statistics of them, and none to come by themselves. Where one is short, a manual
 * of 34 sections of which 26 were not read, the other documents were read whole, and no type was chosen for a memory, its one section unread.
 */
async function planted(t: TestContext, { projects, spaces, short }: Shape): Promise<ScratchDatabase> {
    const s = await createScratchDatabase();
    t.after(() => s.drop());
    await s.sql`ALTER TABLE core.documents SET (autovacuum_enabled = false)`;
    await s.sql.begin(async (q) => {
        // Rows no stage writes: the keys and the triggers that hold a document's row to its stage's transition left off for their one statement.
        await q`SET LOCAL session_replication_role = replica`;
        await q`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version, version, stage, version_at, version_ticket, speaker, source,
                source_fingerprint, erasure_mark, records_mark, coverage, records_residue, brief_residue, space_publication)
            SELECT d.project, d.space, d.id, 'subject', ${WRITER!}, CASE WHEN d.at < ${DOCUMENTS}::int THEN 'pdf_' || left(md5(d.id), 16) ELSE 'mem_' || md5(d.id) END, 1, 1, 3, now(), d.n + 1, 'person',
                CASE WHEN d.at < ${DOCUMENTS}::int THEN 'document' ELSE 'said' END, md5(d.id) || md5(d.id), '{1,3,0}', 0, '{}',
                jsonb_build_object('sections', 1, 'unread', CASE WHEN d.at < ${DOCUMENTS}::int THEN 0 ELSE 1 END, 'saturated', 0, 'beyondBound', 0, 'refused', 0, 'tooLong', 0, 'dropped', 0,
                    'typesAtBound', 0, 'typesRefused', '{}'::jsonb)
                    || CASE WHEN ${short === 'every'}::bool THEN '{"sections": 3, "unread": 1}' WHEN d.at = 0 THEN '{"sections": 34, "unread": 26}' ELSE '{}' END::jsonb,
                '{"unread": 0, "dropped": 0, "tooLong": 0, "bare": 0, "cut": 0, "said": 1}',
                jsonb_build_object('version', 1, 'audience', 'space', 'projectId', d.project, 'clusterId', d.space, 'ownerId', ${WRITER!}::text, 'memoryId', d.id, 'sourceDigest', repeat('c', 64))
            FROM (SELECT n, n / ${projects}::int AS at, CASE WHEN n % ${projects}::int = 0 THEN ${PROJECT} ELSE 'prj-other-' || n % ${projects}::int END AS project,
                'space-' || n / ${projects}::int % ${spaces}::int AS space, 'doc_' || md5(n::text) AS id FROM generate_series(0, ${ROWS - 1}::int) AS n) AS d`;
    });
    return s;
}

/** A page of a type of no record, what is said beside an empty set, in every Space of the shape, narrowed as `filters` says. */
const page = ({ spaces }: Shape, filters: StoreRead['filters']) => (db: Parameters<typeof readUnitPage>[0]) => readUnitPage(db, {
    reader: { kind: 'subject', subject: READER! }, scope: { projectId: PROJECT, clusterIds: Array.from({ length: spaces }, (_, n) => `space-${n}`) },
    ...(filters === undefined ? {} : { filters }), generation: 0, day: '2026-12-11', typeId: 'typ_none', keyFields: [], rows: 1, walkMost: WALK_US_MOST,
});

type PlanNode = {
    'Node Type': string; 'Relation Name'?: string; 'Index Name'?: string; 'Subplan Name'?: string;
    'Actual Rows': number; 'Actual Loops': number; 'Rows Removed by Filter'?: number; 'Rows Removed by Index Recheck'?: number; Plans?: PlanNode[];
};
type Scan = { readonly index: string | null; readonly rows: number };

const undone = new Error('undone');
const undoing = (error: unknown) => { if (error !== undone) throw error; };

/** What the page says, and every scan that it makes of the documents for it, the index dropped first where `dropped`: its index, and the rows it read, those it removed among them. */
async function read(s: ScratchDatabase, shape: Shape, { filters, dropped = false }: { readonly filters?: StoreRead['filters']; readonly dropped?: boolean } = {}): Promise<{ readonly said: NotReadWhole | null; readonly scans: readonly Scan[] }> {
    const statement = await sentBy(s, page(shape, filters));
    let said: NotReadWhole | null = null;
    await s.db.transaction(async (tx) => {
        if (dropped) await tx.execute(sql.raw(`DROP INDEX core.${INDEX}`));
        ({ notWhole: said } = await page(shape, filters)(tx));
        throw undone;
    }).catch(undoing);
    const scans: Scan[] = [];
    await s.sql.begin(async (q) => {
        if (dropped) await q.unsafe(`DROP INDEX core.${INDEX}`);
        const [{ 'QUERY PLAN': [root] }] = await q.unsafe(`EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF, FORMAT JSON) ${statement.sql}`, statement.params as never[]);
        const walk = (node: PlanNode, within: boolean) => {
            const ofTheNote = within || node['Subplan Name'] === 'CTE short';
            if (node['Relation Name'] === 'documents' && node['Actual Loops'] > 0) {
                // A bitmap scan reads the table by the index its child scans.
                const index = node['Index Name'] ?? node.Plans?.find((under) => under['Node Type'] === 'Bitmap Index Scan')?.['Index Name'] ?? null;
                const removed = (node['Rows Removed by Filter'] ?? 0) + (node['Rows Removed by Index Recheck'] ?? 0);
                if (ofTheNote) scans.push({ index, rows: (node['Actual Rows'] + removed) * node['Actual Loops'] });
                else assert.notEqual(node['Node Type'], 'Seq Scan', 'nor is the table read whole for anything else');
            }
            for (const under of node.Plans ?? []) walk(under, ofTheNote);
        };
        walk(root.Plan, false);
        throw undone;
    }).catch(undoing);
    return { said, scans };
}

const statistics = async (s: ScratchDatabase) => (await s.sql<Array<{ kept: boolean }>>`SELECT EXISTS (SELECT FROM pg_catalog.pg_statistic WHERE starelid = 'core.documents'::regclass) AS kept`)[0]!.kept;

// @lesson -- red with documents_not_read_whole_idx out of the schema; with its predicate and the statement's condition two texts, or that condition written as a
// NOT and a <> (schema/core-hierarchy.ts, recordsShort): the first page of every set, and its last, read every document of the Space, whatever there is to say; red
// with its rows sorted before they are counted to the bound (storeReads.ts, notReadWhole), which reads every one that is short.
for (const [what, shape] of [
    ['one Space, one document short', { projects: 1, spaces: 1, short: 'one' }], ['fifty Spaces, one document short', { projects: 1, spaces: 50, short: 'one' }],
    ['one Space, every document short', { projects: 1, spaces: 1, short: 'every' }], ['fifty Spaces, every document short', { projects: 1, spaces: 50, short: 'every' }],
    ['four projects in one table, one document of each short', { projects: 4, spaces: 1, short: 'one' }], ['four projects in one table, every document short', { projects: 4, spaces: 1, short: 'every' }],
] as const satisfies ReadonlyArray<readonly [string, Shape]>) {
    test(`@lesson ${what}: a page reads what was not read whole by its index, with no statistics and with fresh ones, and no row past the bound; without the index, off the table`, WAITS, async (t) => {
        const s = await planted(t, shape);
        const [said, rows] = shape.short === 'every' ? [{ documents: NOT_WHOLE_COUNTED, atLeast: true }, NOT_WHOLE_COUNTED + 1]
            : [{ documents: 1, sections: 34, unread: 26, inPart: 0, first: [`doc_${(await s.sql<Array<{ id: string }>>`SELECT md5('0') AS id`)[0]!.id}`] }, 1];
        for (const fresh of [false, true]) {
            if (fresh) await s.sql`ANALYZE core.documents`;
            assert.equal(await statistics(s), fresh, 'the control: the table\'s statistics');
            assert.deepEqual(await read(s, shape), { said, scans: [{ index: INDEX, rows }] }, fresh ? 'fresh' : 'none');
        }
        const without = await read(s, shape, { dropped: true });
        assert.deepEqual([without.said, without.scans.some((scan) => scan.index === INDEX)], [said, false], 'the control: the same words without the index');
        if (shape.short === 'one') assert.ok(without.scans.reduce((n, scan) => n + scan.rows, 0) >= ROWS / shape.projects, `the control: the project's every document read, ${JSON.stringify(without.scans)}`);
    });
}

// @lesson -- red with the index passed over where the server expects few rows of the read (schema/core-hierarchy.ts, recordsShort): one narrowed to what few documents
// are, such as the documents sent among a project's memories, reads the table whole for them, its index unread.
test('@lesson what narrows a read, its source or its writers, leaves it the index: no row of a document that is not short read', WAITS, async (t) => {
    const shape: Shape = { projects: 1, spaces: 1, short: 'one' };
    const s = await planted(t, shape);
    await s.sql`ANALYZE core.documents`;
    for (const [filters, documents] of [[{ source: 'document' }, 1], [{ source: 'said' }, undefined], [{ writers: ['mine'] }, undefined]] as const) {
        const { said, scans } = await read(s, shape, { filters });
        assert.deepEqual([said?.documents, scans.reduce((n, scan) => n + scan.rows, 0) <= 1], [documents, true], JSON.stringify([filters, scans]));
    }
});
