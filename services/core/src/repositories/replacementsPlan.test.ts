// What names a memory replaced, which a deletion of it locks and clears (storeErasure.ts, heldWithBinders and bindingsTaken): the lock of the
// documents bound to the memory a deletion takes and the clearing of every job that bound it read them by the replacements' two indexes, on
// tables past a few pages. The suite plans the very statements a document's deletion sends -- their text and their parameters taken from the
// driver as it sends them, its transaction rolled back -- beside 20,000 documents and 20,000 jobs of the project, one in ten bound to another;
// reads, run in a transaction rolled back, which index each reads and how many rows; then runs each again with the two indexes dropped, the
// reading's positive control. Needs a server, as the other suites here (testing/scratchDatabase.ts).

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import type { Database } from '../../../../packages/db/src/index.ts';
import { projectIdOf, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { bindingsSettled, eraseDocument } from './storeErasure.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { searchWorld } from './testing/searchWorld.ts';

let s: ScratchDatabase;
const PROJECT = projectIdOf('replaced');
const SPACE = spaceIdOf('s1');
const WRITER = 'TEST-writer';
/** The indexes the replacements are read by. */
const INDEXES: Readonly<Record<string, string>> = { documents: 'documents_replaces_idx', ingest_jobs: 'ingest_jobs_replaces_idx' };
/** The project's other documents and jobs: under the 30,000 rows ANALYZE samples, so the statistics are the whole table's and the plans the same from run to run. */
const OTHERS = 20_000;
const AT = new Date(Date.UTC(2026, 11, 12, 12, 0, 0));
const WAITS = { timeout: 120_000 };
const documentOf = (n: number | string) => `doc_${n.toString(16).padStart(32, '0')}`;
/** The memory deleted and a document replacing it, among the others, whose job bound it too. */
const [REPLACED, REPLACING] = [documentOf(0xa1), documentOf(0xb2)];

/**
 * `count` documents of memories, from `from`, each one in ten replacing the document ten before it, of no passage, and as many jobs, one in ten
 * bound alike: rows no stage writes, the triggers that hold a document's row to its stage's transition left off for their one statement.
 */
async function plant(from: number, count: number): Promise<void> {
    await s.sql.begin(async (q) => {
        await q`SET LOCAL session_replication_role = replica`;
        await q`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version, version, stage, version_at,
                version_ticket, speaker, source, source_fingerprint, erasure_mark, replaces_document, replaces_version, replaces_because)
            SELECT ${PROJECT}, ${SPACE}, 'doc_' || lpad(to_hex(n), 32, '0'), 'subject', ${WRITER}, 'mem_' || md5('memory' || n), 1, 1, 1, ${AT}, 1, 'person', 'said',
                pg_catalog.encode(pg_catalog.sha256(''::bytea), 'hex'), '{1,1,0}', CASE WHEN n % 10 = 0 AND n > 10 THEN 'doc_' || lpad(to_hex(n - 10), 32, '0') END, CASE WHEN n % 10 = 0 AND n > 10 THEN 1 END,
                CASE WHEN n % 10 = 0 AND n > 10 THEN 'changed' END
            FROM generate_series(${from}::int, ${from + count - 1}::int) AS n`;
    });
    await s.sql`INSERT INTO core.ingest_jobs (job_id, project_id, cluster_id, memory_id, actor_kind, actor_id, owner_kind, owner_id, idempotency_key_digest, request_fingerprint,
            project_incarnation_id, state, available_at, finished_at, outcome, document_id, document_version, page_number, erasure_mark, receipt_ticket,
            replaces_document, replaces_version, replaces_because)
        SELECT 'job_' || md5('job' || n), ${PROJECT}, ${SPACE}, md5('memory' || n), 'subject', ${WRITER}, 'subject', ${WRITER}, md5('key' || n) || md5('key.' || n),
            md5('fingerprint' || n) || md5('fingerprint.' || n), p.incarnation_id, 'succeeded', ${AT}, ${AT}, '{}'::jsonb, 'doc_' || lpad(to_hex(n), 32, '0'), 1, 1, 0, n,
            CASE WHEN n % 10 = 0 AND n > 10 THEN 'doc_' || lpad(to_hex(n - 10), 32, '0') END, CASE WHEN n % 10 = 0 AND n > 10 THEN 1 END,
            CASE WHEN n % 10 = 0 AND n > 10 THEN 'changed' END
        FROM generate_series(${from}::int, ${from + count - 1}::int) AS n, core.projects p WHERE p.project_id = ${PROJECT}`;
}

before(async () => {
    s = await createScratchDatabase();
    const world = searchWorld(s);
    await world.project(PROJECT, 'TEST-owner');
    await world.space(PROJECT, SPACE);
    await world.member(PROJECT, SPACE, WRITER);
    await plant(1, OTHERS);
    await s.sql`UPDATE core.documents SET replaces_document = ${REPLACED}, replaces_version = 1, replaces_because = 'changed' WHERE document_id = ${REPLACING}`;
    await s.sql`UPDATE core.ingest_jobs SET replaces_document = ${REPLACED}, replaces_version = 1, replaces_because = 'changed' WHERE document_id = ${REPLACING}`;
    await s.sql`ANALYZE core.documents, core.ingest_jobs`;
});
after(async () => { await s?.drop(); });

type PlanNode = {
    'Node Type': string; 'Relation Name'?: string; 'Index Name'?: string;
    'Actual Rows': number; 'Actual Loops': number; 'Rows Removed by Filter'?: number; 'Rows Removed by Index Recheck'?: number; Plans?: PlanNode[];
};
type Sent = { readonly text: string; readonly params: unknown[] };
type Scan = { readonly table: string; readonly index: string | null; readonly rows: number };

const undone = new Error('undone');
const undoing = (error: unknown) => { if (error !== undone) throw error; };

/** The statements `run` sends on a client of its own, as the driver sent them, every transaction of it rolled back. */
async function sends(run: (db: Database) => Promise<unknown>): Promise<Sent[]> {
    const u = new URL(maintenanceUrl());
    u.pathname = `/${s.name}`;
    const sent: Sent[] = [];
    const client = postgres(u.toString(), { max: 1, onnotice: () => {}, debug: (_connection, text, params) => { sent.push({ text, params: [...params] }); } });
    try {
        const db = drizzle(client) as unknown as Database;
        const rolledBack = new Proxy(db, {
            get: (target, key) => (key === 'transaction'
                ? (run: Parameters<Database['transaction']>[0]) => target.transaction(async (tx) => { await run(tx); throw undone; })
                : Reflect.get(target, key, target)),
        });
        await run(rolledBack).catch(undoing);
        return sent;
    } finally {
        await client.end({ timeout: 5 });
    }
}

/** Every scan of the two tables the statement ran, in a transaction rolled back, the two indexes dropped first in it where `dropped`; a scan never run aside. */
async function scans(statement: Sent, dropped = false): Promise<Scan[]> {
    const found: Scan[] = [];
    await s.sql.begin(async (q) => {
        if (dropped) for (const index of Object.values(INDEXES)) await q.unsafe(`DROP INDEX core.${index}`);
        const [{ 'QUERY PLAN': [root] }] = await q.unsafe(`EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF, FORMAT JSON) ${statement.text}`, statement.params as never[]);
        const walk = (node: PlanNode) => {
            const table = node['Relation Name'];
            if (table !== undefined && table in INDEXES && /Scan/.test(node['Node Type']) && node['Actual Loops'] > 0) {
                const index = node['Index Name'] ?? node.Plans?.find((under) => under['Node Type'] === 'Bitmap Index Scan')?.['Index Name'] ?? null;
                const removed = (node['Rows Removed by Filter'] ?? 0) + (node['Rows Removed by Index Recheck'] ?? 0);
                found.push({ table, index, rows: (node['Actual Rows'] + removed) * node['Actual Loops'] });
            }
            for (const under of node.Plans ?? []) walk(under);
        };
        walk(root.Plan);
        throw undone;
    }).catch(undoing);
    return found;
}

// @lesson -- red with documents_replaces_idx or ingest_jobs_replaces_idx out of the schema, or the lock of the bound documents written with its
// arms in one filter (storeErasure.ts, heldWithBinders): the lock of a document's deletion, the clearing of what names it and the settling once it
// has committed (bindingsSettled) read every document and every job of the project.
test('a document\'s deletion locks the documents bound to it, clears every job that bound it and settles them by the replacements\' indexes, beside 20,000 documents and jobs, one in ten bound to another; without the indexes, the tables whole', WAITS, async () => {
    const sent = [...await sends((db) => eraseDocument(db, { projectId: PROJECT, documentId: REPLACED })),
        ...await sends((db) => db.transaction(async (tx) => { await bindingsSettled(tx, PROJECT, [REPLACED]); throw undone; }))];
    const statements: ReadonlyArray<readonly [string, RegExp, readonly string[]]> = [
        ['the lock of the documents bound to it', /"taken_set"(?![\s\S]*settled_rows)/u, ['documents', 'ingest_jobs']], ['the clearing of what names it', /unbound_jobs AS \(/u, ['ingest_jobs']],
        ['the settling once committed', /settled_jobs AS \(/u, ['documents', 'ingest_jobs']],
    ];
    for (const [what, mark, tables] of statements) {
        const statement = sent.filter(({ text }) => mark.test(text));
        assert.equal(statement.length, 1, `${what}: sent once`);
        const read = await scans(statement[0]!);
        const indexed = new Set(read.filter((one) => one.index === INDEXES[one.table]).map((one) => one.table));
        assert.deepEqual(tables.filter((table) => !indexed.has(table)), [], `${what}: by the replacements' indexes`);
        assert.deepEqual(read.filter((one) => one.rows > 2), [], `${what}: no row read it does not name`);
        const whole = (await scans(statement[0]!, true)).filter((one) => one.rows >= OTHERS).map((one) => one.table);
        assert.ok(whole.length > 0, `${what}, the control: without the indexes a table read whole`);
    }
});
