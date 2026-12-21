// What the deletions' runner reads of the canonicals kept past their Spaces at each pass and each look (deletions.ts, nextDeletionDue;
// erasureMaterial.ts, owedKeptCheck and checkKept): none reads a row of a project that owes no check, beside 200,000 canonicals kept by 2,000
// other projects. The suite plans the very statements a pass sends, their text and their parameters taken from the driver as it sends them,
// in a transaction rolled back, which index each reads and how many rows; then again with identity_steps_kept_owed_idx dropped, the reading's
// positive control. Needs a server, as the other suites here (testing/scratchDatabase.ts).

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import type { Database } from '../../../../packages/db/src/index.ts';
import { KEPT_CANONICAL_BYTES } from '../../../../packages/masker-wire/src/index.ts';
import { projectIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { KEEPS } from '../masker/testing/untold.ts';
import { END_USER_KEPT_MS } from '../worker/deletionRunner.ts';
import { nextDeletionDue } from './deletions.ts';
import { checkKept, owedKeptCheck } from './erasureMaterial.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { searchWorld } from './testing/searchWorld.ts';

let s: ScratchDatabase;
const PROJECT = projectIdOf('kept-plan');
/** The other projects, each keeping KEPT_EACH canonicals checked as of every deletion of its texts: 200,000 kept rows, none owed a check. */
const OTHERS = 2_000;
const KEPT_EACH = 100;
/** The canonicals her project keeps. */
const OWN = 3;
const AT = Date.UTC(2026, 11, 10, 12, 0, 0);
const WAITS = { timeout: 300_000 };

before(async () => {
    s = await createScratchDatabase();
    const world = searchWorld(s);
    await world.project(PROJECT, 'TEST-owner');
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) SELECT 'kp-other-' || n, 'TEST-owner', 'TEST Other ' || n FROM generate_series(1, ${OTHERS}::int) AS n`;
    await s.sql`INSERT INTO core.identity_steps (project_id, available_at, deletions, kept_checked) SELECT 'kp-other-' || n, now(), 1, 1 FROM generate_series(1, ${OTHERS}::int) AS n`;
    await s.sql`INSERT INTO core.identity_steps (project_id, available_at, deletions, kept_checked) VALUES (${PROJECT}, now(), 1, 1)`;
    const kept = (project: string | null, count: number, each: number) => s.sql`WITH n AS (SELECT p, k, left(md5(p || '/' || k), 16) AS id FROM generate_series(1, ${count}::int) AS p,
        generate_series(1, ${each}::int) AS k),
    named AS (INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment)
        SELECT coalesce(${project}::text, 'kp-other-' || n.p), n.id, 'name', 'PERSON', n.id || md5(n.id) || left(md5(n.id || '.'), 16) FROM n RETURNING 1)
    INSERT INTO core.entity_canonicals (project_id, entity_id, sealed, checked)
        SELECT coalesce(${project}::text, 'kp-other-' || n.p), n.id, pg_catalog.decode(repeat('ab', ${KEPT_CANONICAL_BYTES}::int), 'hex'), 1 FROM n`;
    await kept(null, OTHERS, KEPT_EACH);
    await kept(PROJECT, 1, OWN);
    await s.sql`ANALYZE core.identity_steps, core.entity_canonicals, core.entity_identity`;
});
after(async () => { await s?.drop(); });

type PlanNode = {
    'Node Type': string; 'Relation Name'?: string; 'Index Name'?: string;
    'Actual Rows': number; 'Actual Loops': number; 'Rows Removed by Filter'?: number; 'Rows Removed by Index Recheck'?: number; Plans?: PlanNode[];
};
/** A statement as the driver sent it: its text and its parameters. */
type Sent = { readonly text: string; readonly params: unknown[] };
/** A scan a statement ran of a table of the kept canonicals: its table, its node, the index it read, the rows it read and those it removed. */
type Scan = { readonly table: string; readonly node: string; readonly index: string | null; readonly rows: number; readonly removed: number };
const TABLES = ['identity_steps', 'entity_canonicals'];

const undone = new Error('undone');
const undoing = (error: unknown) => { if (error !== undone) throw error; };

/** The statements `call` sent on a client of its own that read a table of the kept canonicals, as the driver sent them, in their order. */
async function sending(call: (db: Database) => Promise<unknown>): Promise<Sent[]> {
    const u = new URL(maintenanceUrl());
    u.pathname = `/${s.name}`;
    const sent: Sent[] = [];
    const client = postgres(u.toString(), { max: 1, onnotice: () => {}, debug: (_connection, text, params) => { sent.push({ text, params: [...params] }); } });
    try {
        await call(drizzle(client));
        return sent.filter(({ text }) => /core\.(identity_steps|entity_canonicals)\b/u.test(text));
    } finally {
        await client.end({ timeout: 5 });
    }
}

/** Every scan of a kept canonicals' table the statement ran, in a transaction rolled back, identity_steps_kept_owed_idx dropped first where `dropped`. */
async function scans(statement: Sent, dropped = false): Promise<Scan[]> {
    const found: Scan[] = [];
    await s.sql.begin(async (q) => {
        if (dropped) await q.unsafe('DROP INDEX core.identity_steps_kept_owed_idx');
        const [{ 'QUERY PLAN': [root] }] = await q.unsafe(`EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF, FORMAT JSON) ${statement.text}`, statement.params as never[]);
        const walk = (node: PlanNode) => {
            const table = node['Relation Name'];
            if (table !== undefined && TABLES.includes(table) && /Scan/u.test(node['Node Type']) && node['Actual Loops'] > 0) {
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

/**
 * `statement`, of `what`, reads each table by an index, OWN rows at the most and none removed, but whether any canonical is kept, its first row read alone;
 * the scans of identity_steps that the owed index serves.
 */
async function readByIndexes(what: string, statement: Sent): Promise<Scan[]> {
    const read = await scans(statement);
    assert.deepEqual(read.filter((one) => (one.index === null && one.rows + one.removed > 1) || one.removed > 0 || one.rows > OWN), [], `${what}: no row of another project's read`);
    return read.filter((one) => one.index === 'identity_steps_kept_owed_idx');
}

// @lesson -- red with identity_steps_kept_owed_idx out of the schema, or with what a project is owed read off its kept rows (deletions.ts, nextDeletionDue,
// owed; erasureMaterial.ts, owedKeptCheck): each pass and each look, every DELETION_KEPT_MS while a name is kept, reads every kept row of the deployment.
test('a pass with no project owed a check, and a check of the one owed, read the canonicals kept and the projects owed by their indexes, beside 200,000 rows kept by 2,000 other projects, and no row of another project; without the owed index, every project\'s row', WAITS, async () => {
    const due = await sending((db) => nextDeletionDue(db, END_USER_KEPT_MS));
    const walk = await sending((db) => owedKeptCheck(db, '', AT));
    assert.deepEqual([due.length, walk.length], [1, 1], 'the control: one statement each');
    for (const [what, statement] of [['the read of what is due', due[0]!], ['the walk', walk[0]!]] as const) {
        assert.deepEqual((await readByIndexes(`${what}, none owed`, statement)).map((one) => one.rows), [0], `${what}: by the owed index, none read`);
        const whole = (await scans(statement, true)).filter((one) => one.table === 'identity_steps').map((one) => one.rows + one.removed);
        assert.ok(whole.some((rows) => rows >= OTHERS), `${what}: the control, without the owed index every project's row read (${JSON.stringify(whole)})`);
    }
    await s.sql`UPDATE core.identity_steps SET deletions = 2 WHERE project_id = ${PROJECT}`;
    const owed = await owedKeptCheck(s.db, '', AT);
    assert.deepEqual(owed, { projectId: PROJECT, deletions: '2', attempts: 0 }, 'the control: hers owed');
    for (const [what, statement] of [['the read of what is due', due[0]!], ['the walk', walk[0]!]] as const) {
        assert.deepEqual((await readByIndexes(`${what}, hers owed`, statement)).map((one) => one.rows), [1], `${what}: hers alone read`);
    }
    const checked = await sending((db) => db.transaction(async (tx) => {
        while ((await checkKept(tx as unknown as Database, KEEPS, owed!)).checked > 0);
        throw undone;
    }).catch(undoing));
    assert.equal(checked.length, 5, `the control: its read and its stamp of the names held, then the read that finds none left, its row held and written ${checked.map(({ text }) => text.slice(0, 60)).join(' | ')}`);
    for (const [i, statement] of checked.entries()) await readByIndexes(`the check's statement ${i + 1}`, statement);
});
