// What is left of a writer and the parts that take her jobs and clear her requests (writerRows.ts), read before each part of her account's
// erasure and of an end user's deletion: none reads a job or a request of another writer, on tables past a few pages. The suite plans the very
// statements a writer's parts send, in their order -- their text and their parameters taken from the driver as it sends them, never a copy --
// beside the jobs and the requests of 20,000 other writers and three of hers; reads, run in a transaction rolled back, which index each reads
// and what its filter removes; then runs each again with the indexes dropped, the reading's positive control. Needs a server, as the other
// suites here (testing/scratchDatabase.ts).

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import type { Database } from '../../../../packages/db/src/index.ts';
import { projectIdOf, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { INGEST_QUEUE_BATCH } from '../worker/ingestWorker.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { searchWorld } from './testing/searchWorld.ts';
import { readWriterLeft, WRITER_PARTS, type Writer, writerOf } from './writerRows.ts';
import { TEST_CHANGE_OWNERS } from './testing/changeOwners.ts';

let s: ScratchDatabase;
const PROJECT = projectIdOf('writer-plan');
const SPACE = spaceIdOf('s1');
/** The index a table's rows of a writer are read by. */
const INDEXES: Readonly<Record<string, string>> = { ingest_jobs: 'ingest_jobs_writer_idx', person_requests: 'person_requests_writer_idx' };
/** The jobs and the requests of other writers, one of each a writer: under the 30,000 rows ANALYZE samples, so the statistics are the whole table's and the plans the same from run to run. */
const OTHERS = 20_000;
/** Her own jobs, and her own requests. */
const OWN = 3;
const HER: Writer = writerOf(PROJECT, { kind: 'subject', id: 'TEST-writer-her' }, TEST_CHANGE_OWNERS);
const AT = new Date(Date.UTC(2026, 11, 10, 12, 0, 0));
const WAITS = { timeout: 120_000 };

/** `count` pages of a document ended and requests open of `owner`, or of as many other writers, each its own, where `owner` is null; numbered from `from`. */
async function plant(owner: string | null, from: number, count: number): Promise<void> {
    const writers = s.sql`(SELECT coalesce(${owner}::text, 'TEST-writer-' || n) AS id, n, n || '/' || coalesce(${owner}::text, '') AS seed
        FROM generate_series(${from}::int, ${from + count - 1}::int) AS n) w`;
    await s.sql`INSERT INTO core.ingest_jobs (job_id, project_id, cluster_id, memory_id, actor_kind, actor_id, owner_kind, owner_id, idempotency_key_digest, request_fingerprint,
            project_incarnation_id, state, available_at, finished_at, outcome, document_id, document_version, page_number, erasure_mark, receipt_ticket)
        SELECT 'job_' || md5('job' || w.seed), ${PROJECT}, ${SPACE}, md5('memory' || w.seed), 'subject', w.id, 'subject', w.id, md5('key' || w.seed) || md5('key.' || w.seed),
            md5('fingerprint' || w.seed) || md5('fingerprint.' || w.seed), p.incarnation_id, 'succeeded', ${AT}, ${AT}, '{}'::jsonb, 'doc_' || md5('document' || w.seed), 1, 1, 0, w.n
        FROM ${writers}, core.projects p WHERE p.project_id = ${PROJECT}`;
    await s.sql`INSERT INTO core.person_requests (project_id, request_id, kind, owner_kind, owner_id, asked_digest, asked_at)
        SELECT ${PROJECT}, 'req_' || left(md5('request' || w.seed), 24), 'account', 'subject', w.id, md5('asked' || w.seed) || md5('asked.' || w.seed), ${AT} FROM ${writers}`;
}

before(async () => {
    s = await createScratchDatabase();
    const world = searchWorld(s);
    await world.project(PROJECT, 'TEST-owner');
    await world.space(PROJECT, SPACE);
    // Hers after the others', so that a scan of a whole table meets them last.
    await plant(null, 1, OTHERS);
    await plant(HER.ownerId, OTHERS + 1, OWN);
    await s.sql`ANALYZE core.ingest_jobs, core.person_requests`;
});
after(async () => { await s?.drop(); });

type PlanNode = {
    'Node Type': string; 'Relation Name'?: string; 'Index Name'?: string;
    'Actual Rows': number; 'Actual Loops': number; 'Rows Removed by Filter'?: number; 'Rows Removed by Index Recheck'?: number; Plans?: PlanNode[];
};
/** A statement as the driver sent it: its text and its parameters. */
type Sent = { readonly text: string; readonly params: unknown[] };
/** A scan a statement ran of a writer's table: its table, its node, the index it read, the rows it read and those it removed. */
type Scan = { readonly table: string; readonly node: string; readonly index: string | null; readonly rows: number; readonly removed: number };

const undone = new Error('undone');
const undoing = (error: unknown) => { if (error !== undone) throw error; };

/** What `call` answered, and the one statement of a writer's table it sent on a client of its own, as the driver sent it. */
async function sending<T>(call: (db: Database) => Promise<T>): Promise<{ readonly answer: T; readonly statement: Sent }> {
    const u = new URL(maintenanceUrl());
    u.pathname = `/${s.name}`;
    const sent: Sent[] = [];
    const client = postgres(u.toString(), { max: 1, onnotice: () => {}, debug: (_connection, text, params) => { sent.push({ text, params: [...params] }); } });
    try {
        const answer = await call(drizzle(client));
        const statements = sent.filter(({ text }) => /core\.(ingest_jobs|person_requests)\b/.test(text));
        assert.equal(statements.length, 1, statements.map(({ text }) => text).join('\n'));
        return { answer, statement: statements[0]! };
    } finally {
        await client.end({ timeout: 5 });
    }
}

/** Every scan of a writer's table the statement ran, in a transaction rolled back, the indexes of `dropped` dropped first in it; a scan never run aside. */
async function scans(statement: Sent, dropped: readonly string[] = []): Promise<Scan[]> {
    const found: Scan[] = [];
    await s.sql.begin(async (q) => {
        for (const table of dropped) await q.unsafe(`DROP INDEX core.${INDEXES[table]}`);
        const [{ 'QUERY PLAN': [root] }] = await q.unsafe(`EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF, FORMAT JSON) ${statement.text}`, statement.params as never[]);
        const walk = (node: PlanNode) => {
            const table = node['Relation Name'];
            if (table !== undefined && table in INDEXES && /Scan/.test(node['Node Type']) && node['Actual Loops'] > 0) {
                // A bitmap scan reads the table by the index its child scans.
                const index = node['Index Name'] ?? node.Plans?.find((under) => under['Node Type'] === 'Bitmap Index Scan')?.['Index Name'] ?? null;
                const removed = (node['Rows Removed by Filter'] ?? 0) + (node['Rows Removed by Index Recheck'] ?? 0);
                found.push({ table, node: node['Node Type'], index, rows: node['Actual Rows'] * node['Actual Loops'], removed: removed * node['Actual Loops'] });
            }
            for (const under of node.Plans ?? []) walk(under);
        };
        walk(root.Plan);
        throw undone;
    }).catch(undoing);
    return found;
}

/** `statement`, of `what`, reads her rows of each of `tables` by its index and no row of another writer's, a row by its tid aside; with those indexes dropped, each table whole. */
async function readByIndexes(what: string, statement: Sent, tables: readonly string[]): Promise<void> {
    const read = await scans(statement);
    assert.deepEqual([...new Set(read.filter((one) => one.index === INDEXES[one.table]).map((one) => one.table))].sort(), [...tables].sort(), `${what}: read by the indexes`);
    assert.deepEqual(read.filter((one) => (one.index !== INDEXES[one.table] && one.node !== 'Tid Scan') || one.removed > 0 || one.rows > OWN), [], `${what}: no row of another writer's read`);
    const whole = (await scans(statement, tables)).filter((one) => one.rows + one.removed >= OTHERS).map((one) => one.table);
    assert.deepEqual([...new Set(whole)].sort(), [...tables].sort(), `${what}: the control, without the indexes each table read whole`);
}

// @lesson -- red with ingest_jobs_writer_idx or person_requests_writer_idx out of the schema (writerRows.ts, writerLeft and the parts ingest_jobs and
// person_requests): what is left of a writer, read before each part of hers, and the two parts scan every job and every request of the project.
test('what is left of a writer, read before each part, and the parts that take her jobs and clear her requests read them by their indexes and, beside 20,000 rows of other writers a table, no row of another writer; without the indexes, the tables whole', WAITS, async () => {
    const parts: string[] = [];
    for (let step = 0; step <= Object.keys(WRITER_PARTS).length; step += 1) {
        const left = await sending((db) => readWriterLeft(db, HER));
        // What is left is read part after part, in their order, until the first that holds a row of hers.
        await readByIndexes(`what is left of her, ${left.answer ?? 'nothing'}`, left.statement, left.answer === 'ingest_jobs' ? ['ingest_jobs'] : Object.keys(INDEXES));
        if (left.answer === null) break;
        parts.push(left.answer);
        const part = WRITER_PARTS[left.answer]!;
        const take = await sending((db) => db.transaction(async (tx) => {
            await part.take(tx, HER, AT.getTime(), INGEST_QUEUE_BATCH);
            throw undone;
        }).catch(undoing));
        await readByIndexes(`the part ${left.answer}`, take.statement, [left.answer]);
        await s.db.transaction((tx) => part.take(tx, HER, AT.getTime(), INGEST_QUEUE_BATCH));
    }
    assert.deepEqual(parts, ['ingest_jobs', 'person_requests'], 'the control: her parts, in their order, each taken');
    const [left] = await s.sql`SELECT (SELECT count(*)::int FROM core.ingest_jobs) AS jobs, (SELECT count(*)::int FROM core.person_requests WHERE owner_id IS NOT NULL) AS asked`;
    assert.deepEqual({ ...left }, { jobs: OTHERS, asked: OTHERS }, 'every job of the others kept, and who asked each of their requests');
});
