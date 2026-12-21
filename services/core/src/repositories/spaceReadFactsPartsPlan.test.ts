// @lesson: the first statement reads the reader's view's three parts of every candidate Space -- the Space's own, the reader's published and
// unpublished parts in it -- with a join each on the parts' key, never a probe a Space: over a project of many Spaces each part is one scan of
// its key's range. The plan is the server's, of the very statement the read sends under a session, taken from the driver, under Postgres'
// default costs, on a table of parts other projects share. The generations it reads are each Space's own. Needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { bearerSecretHash } from '../bearer/bearerSecret.ts';
import { PostgresSessionStore } from './authenticationSessions.ts';
import { readSearchFactsUnderSession } from './spaceReadFacts.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { SESSION_KEY } from '../session/testing/boundClient.ts';

let s: ScratchDatabase;
const SPACES = 1_000;
const T0 = Date.UTC(2026, 10, 26, 12, 0, 0);
const BEARER = 'p'.repeat(43);
const DEFAULT_COSTS = [
    "SET LOCAL seq_page_cost = 1", "SET LOCAL random_page_cost = 4", "SET LOCAL cpu_tuple_cost = 0.01",
    "SET LOCAL cpu_index_tuple_cost = 0.005", "SET LOCAL cpu_operator_cost = 0.0025", "SET LOCAL effective_cache_size = '4GB'",
    "SET LOCAL work_mem = '4MB'", "SET LOCAL hash_mem_multiplier = 2",
];

before(async () => {
    s = await createScratchDatabase();
    await s.sql`INSERT INTO core.users (subject) VALUES ('owner'), ('reader')`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) SELECT p, 'owner', 'A project'
        FROM (SELECT 'prj' AS p UNION ALL SELECT 'other-' || o FROM generate_series(1, 10) AS o) AS listed`;
    // The suite reads no passage: its Spaces are made without their partitions, which a Space's commit makes holding its locks.
    await s.sql`ALTER TABLE core.clusters DISABLE TRIGGER clusters_lexicon_made`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) SELECT 'prj', 'space-' || i, 'A Space' FROM generate_series(1, ${SPACES}) AS i`;
    await s.sql`ALTER TABLE core.clusters ENABLE TRIGGER clusters_lexicon_made`;
    await s.sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by) VALUES ('prj', 'space-1', 'reader', 'owner')`;
    // Each Space's own part and three writers' two; the reader's two in a tenth of the Spaces; the catalog's; ten other projects' beside.
    await s.sql`INSERT INTO core.vocabulary_parts (project_id, kind, space_id, owner_kind, owner_id, generation)
        SELECT 'prj', 'space', 'space-' || i, '', '', i FROM generate_series(1, ${SPACES}) AS i
        UNION ALL SELECT p, k, 'space-' || i, 'subject', 'writer-' || w, 10 * i + w
            FROM (SELECT 'prj' AS p UNION ALL SELECT 'other-' || o FROM generate_series(1, 10) AS o) AS ps, generate_series(1, ${SPACES}) AS i,
                generate_series(1, 3) AS w, (VALUES ('published'), ('unpublished')) AS kinds(k)
        UNION ALL SELECT 'prj', k, 'space-' || i, 'subject', 'reader', CASE k WHEN 'published' THEN 100_000 ELSE 200_000 END + i
            FROM generate_series(1, ${SPACES}) AS i, (VALUES ('published'), ('unpublished')) AS kinds(k) WHERE i % 10 = 1
        UNION ALL SELECT 'prj', 'catalog', '', '', '', 7`;
    await new PostgresSessionStore(s.db).forSubject('reader', 'mint', (tx) => tx.insert({ use: 'data', key: SESSION_KEY, tokenHash: bearerSecretHash(BEARER),
        createdAt: new Date(T0), expiresAt: new Date(T0 + 3_600_000) }));
    for (const table of ['clusters', 'cluster_members', 'vocabulary_parts', 'projects', 'authentication_sessions']) await s.sql.unsafe(`VACUUM (ANALYZE) core.${table}`);
});
after(async () => { await s?.drop(); });

type PlanNode = { 'Node Type': string; 'Relation Name'?: string; 'Index Name'?: string; 'Actual Loops': number; Plans?: PlanNode[] };

/** The statement the session's read sends, as the driver sends it, and what it read. */
async function sent() {
    const u = new URL(maintenanceUrl());
    u.pathname = `/${s.name}`;
    const statements: Array<{ text: string; params: unknown[] }> = [];
    const client = postgres(u.toString(), { max: 1, onnotice: () => {}, debug: (_connection, text, params) => { statements.push({ text, params: [...params] }); } });
    try {
        const read = await readSearchFactsUnderSession(drizzle(client), { projectId: 'prj' }, { tokenHash: bearerSecretHash(BEARER), at: T0 + 1_000, thumbprint: null });
        const reads = statements.filter((x) => /vocabulary_parts/.test(x.text));
        assert.equal(reads.length, 1, 'one statement');
        return { statement: reads[0]!, read };
    } finally {
        await client.end({ timeout: 5 });
    }
}

test('over a project of many Spaces, the reader\'s view\'s three parts of every Space are each one scan of the parts\' key, never a probe a Space; each generation the Space\'s own', async () => {
    const { statement, read } = await sent();
    const scans: string[] = [];
    await s.sql.begin(async (tx) => {
        for (const set of DEFAULT_COSTS) await tx.unsafe(set);
        const [{ 'QUERY PLAN': [root] }] = await tx.unsafe(`EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF, FORMAT JSON) ${statement.text}`, statement.params as never[]);
        const walk = (node: PlanNode) => {
            if (node['Relation Name'] === 'vocabulary_parts' || node['Index Name']?.startsWith('vocabulary_parts') === true) scans.push(`${node['Node Type']} ${node['Actual Loops']}`);
            for (const child of node.Plans ?? []) walk(child);
        };
        walk(root.Plan as PlanNode);
    });
    assert.ok(scans.length >= 4, JSON.stringify(scans));
    assert.deepEqual(scans.filter((scan) => !scan.endsWith(' 1')), [], `no part read once a Space: ${JSON.stringify(scans)}`);
    assert.ok(read.session !== null);
    const bySpace = new Map(read.carry.view.spaces.map((space) => [space.facts.spaceId, space.generations]));
    assert.equal(bySpace.size, SPACES);
    assert.deepEqual([bySpace.get('space-1'), bySpace.get('space-2'), read.carry.view.catalog], [
        { space: '1', published: '100001', unpublished: '200001' }, { space: '2', published: null, unpublished: null }, '7']);
});
