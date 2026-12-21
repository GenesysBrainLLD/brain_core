// @lesson: under a session, the first statement reads each Space's membership by one probe of its key, and the grant once a request: it does not
// depend on the Space, and is a join. The session's subject is a column of the statement, so its planner chooses on generic estimates, and a
// table of a few thousand memberships is one it could read whole and hash. The plan is the server's, of the very statement the read sends,
// taken from the driver as it sends it, run under Postgres' default costs, in two worlds: 3,000 memberships in 30 Spaces and 6,000 grants
// elsewhere; and a subject who administers 2,000 projects among 10,000 subjects of one grant each. A subject in thousands of Spaces is
// spaceReadFactsPlan.test.ts's. Needs a server, as the other suites here (testing/scratchDatabase.ts).

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import postgres from 'postgres';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { bearerSecretHash } from '../bearer/bearerSecret.ts';
import { PostgresSessionStore } from './authenticationSessions.ts';
import { readEdgeSearchFacts, readSearchFactsUnderApiKey, readSearchFactsUnderSession } from './spaceReadFacts.ts';
import { apiKeyWorld } from './testing/apiKeyWorld.ts';
import { insertEdgeChild } from './testing/edgeCredentials.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { SESSION_KEY } from '../session/testing/boundClient.ts';

let s: ScratchDatabase;
const SPACES = 30;
const MEMBERS = 100;
const GRANTED_PROJECTS = 1_200;
const T0 = Date.UTC(2026, 9, 19, 12, 0, 0);
const BEARER = 'b'.repeat(43);
const DEAD = 'd'.repeat(43);

/** Postgres 17's defaults for what a plan here is costed on, set in the transaction that plans it. */
const DEFAULT_COSTS = [
    "SET LOCAL seq_page_cost = 1", "SET LOCAL random_page_cost = 4", "SET LOCAL cpu_tuple_cost = 0.01",
    "SET LOCAL cpu_index_tuple_cost = 0.005", "SET LOCAL cpu_operator_cost = 0.0025", "SET LOCAL effective_cache_size = '4GB'",
    "SET LOCAL work_mem = '4MB'", "SET LOCAL hash_mem_multiplier = 2",
];

before(async () => {
    s = await createScratchDatabase();
    await s.sql`INSERT INTO core.users (subject) SELECT 'member-' || n FROM generate_series(0, ${MEMBERS - 1}) AS n`;
    await s.sql`INSERT INTO core.users (subject) VALUES ('owner')`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name)
                SELECT p, 'owner', 'A project'
                FROM (SELECT 'prj-large' AS p UNION ALL SELECT 'prj-small-' || n FROM generate_series(1, ${GRANTED_PROJECTS}) AS n) AS listed`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name)
                SELECT 'prj-large', 'space-' || n, 'A Space' FROM generate_series(1, ${SPACES}) AS n`;
    await s.sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by)
                SELECT 'prj-large', 'space-' || sp, 'member-' || m, 'owner'
                FROM generate_series(1, ${SPACES}) AS sp, generate_series(0, ${MEMBERS - 1}) AS m`;
    await s.sql`INSERT INTO core.project_admins (project_id, subject, granted_by)
                SELECT 'prj-small-' || p, 'member-' || m, 'owner' FROM generate_series(1, ${GRANTED_PROJECTS}) AS p, generate_series(0, 4) AS m`;
    const store = new PostgresSessionStore(s.db);
    await store.forSubject('member-7', 'mint', (tx) => tx.insert({ use: 'data', key: SESSION_KEY, tokenHash: bearerSecretHash(BEARER), createdAt: new Date(T0), expiresAt: new Date(T0 + 3_600_000) }));
    await store.forSubject('member-8', 'mint', (tx) => tx.insert({ use: 'data', key: SESSION_KEY, tokenHash: bearerSecretHash(DEAD), createdAt: new Date(T0 - 7_200_000), expiresAt: new Date(T0 - 3_600_000) }));
    const [counted] = await s.sql`SELECT (SELECT count(*) FROM core.cluster_members)::int AS memberships, (SELECT count(*) FROM core.project_admins)::int AS grants`;
    assert.deepEqual(counted, { memberships: SPACES * MEMBERS, grants: GRANTED_PROJECTS * 5 });
    await analyze(s);
});
after(async () => { await s?.drop(); });

async function analyze(database: ScratchDatabase): Promise<void> {
    for (const table of ['cluster_members', 'project_admins', 'projects', 'clusters', 'authentication_sessions']) await database.sql.unsafe(`VACUUM (ANALYZE) core.${table}`);
}

type PlanNode = { 'Node Type': string; 'Relation Name'?: string; 'Index Name'?: string; 'Actual Loops': number; Plans?: PlanNode[] };

/** The text and the parameters `read` sends, as the driver sends them: one statement. */
async function sentBy(database: ScratchDatabase, read: (db: PostgresJsDatabase) => Promise<unknown>): Promise<{ text: string; params: unknown[] }> {
    const u = new URL(maintenanceUrl());
    u.pathname = `/${database.name}`;
    const sent: Array<{ text: string; params: unknown[] }> = [];
    const client = postgres(u.toString(), { max: 1, onnotice: () => {}, debug: (_connection, text, params) => { sent.push({ text, params: [...params] }); } });
    try {
        await read(drizzle(client));
    } finally {
        await client.end({ timeout: 5 });
    }
    const reads = sent.filter((x) => /vocabulary_parts/.test(x.text));
    assert.equal(reads.length, 1, 'one statement');
    return reads[0];
}

/** What readSearchFactsUnderSession sends for the bearer. */
const statementOf = (database: ScratchDatabase, bearer: string) => sentBy(database, (db) => readSearchFactsUnderSession(db, { projectId: 'prj-large' },
    { tokenHash: bearerSecretHash(bearer), at: T0 + 1_000, thumbprint: null }));

/** The statement's plan, run, under DEFAULT_COSTS: every scan of `tables`, as `table node index loops`. */
async function scans(database: ScratchDatabase, text: string, params: unknown[],
    tables: readonly string[] = ['project_admins', 'cluster_members']): Promise<string[]> {
    const out: string[] = [];
    await database.sql.begin(async (tx) => {
        for (const set of DEFAULT_COSTS) await tx.unsafe(set);
        const [{ 'QUERY PLAN': [root] }] = await tx.unsafe(`EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF, FORMAT JSON) ${text}`, params as never[]);
        const walk = (node: PlanNode) => {
            if (node['Relation Name'] !== undefined && tables.includes(node['Relation Name'])) {
                out.push(`${node['Relation Name']} ${node['Node Type']} ${node['Index Name'] ?? '-'} ${node['Actual Loops']}`);
            }
            for (const child of node.Plans ?? []) walk(child);
        };
        walk(root.Plan as PlanNode);
    });
    return out.sort();
}

test('under a live session, each Space\'s membership is a probe of an index and the grant one probe', async () => {
    const statement = await statementOf(s, BEARER);
    assert.deepEqual(await scans(s, statement.text, statement.params), [
        `cluster_members Index Only Scan cluster_members_subject_idx ${SPACES}`,
        'project_admins Index Scan project_admins_pk 1',
    ]);
});

test('under a session that is not live, the statement returns no row and reads no project, no grant and no membership', async () => {
    const tables = ['projects', 'project_admins', 'cluster_members', 'clusters'];
    const dead = await statementOf(s, DEAD);
    const unread = await scans(s, dead.text, dead.params, tables);
    assert.deepEqual(unread.map((line) => line.split(' ')[0]).filter((t, i, all) => all.indexOf(t) === i), ['cluster_members', 'clusters', 'project_admins', 'projects']);
    assert.deepEqual(unread.filter((line) => !line.endsWith(' 0')), [], unread.join('; '));
    assert.equal((await s.sql.unsafe(dead.text, dead.params as never[])).length, 0);
    // The control, the same walk over a live session's statement: each table read.
    const live = await statementOf(s, BEARER);
    assert.deepEqual((await scans(s, live.text, live.params, tables)).filter((line) => line.endsWith(' 0')), []);
    assert.equal((await s.sql.unsafe(live.text, live.params as never[])).length, 1);
});

test('under a key and under an edge\'s credential that do not hold, the statement reads no project; under ones that hold, it does', async () => {
    const at = T0 + 1_000;
    const [{ session_id: mother }] = await s.sql`SELECT session_id FROM core.authentication_sessions WHERE token_hash = ${bearerSecretHash(BEARER)}`;
    const child = bearerSecretHash('c'.repeat(43));
    await insertEdgeChild(s.db, mother as string, { tokenHash: child, subject: 'member-7', createdAt: new Date(T0), expiresAt: new Date(T0 + 900_000) });
    const keys = apiKeyWorld(s);
    const key = await keys.key({ projectId: 'prj-large', appId: await keys.app('prj-large'), heldBy: 'owner', spaceIds: ['space-1'], operations: ['search'], createdAt: new Date(T0) });
    const none = bearerSecretHash(DEAD);
    for (const [what, holds, read] of [
        ['a key', false, (db) => readSearchFactsUnderApiKey(db, { projectId: 'prj-large' }, { tokenHash: none, at, thumbprint: key.client.thumbprint })],
        ['a key', true, (db) => readSearchFactsUnderApiKey(db, { projectId: 'prj-large' }, key.proof(at))],
        ['an edge\'s credential', false, (db) => readEdgeSearchFacts(db, { projectId: 'prj-large' }, { tokenHash: none, at, audience: 'edge-rest' })],
        ['an edge\'s credential', true, (db) => readEdgeSearchFacts(db, { projectId: 'prj-large' }, { tokenHash: child, at, audience: 'edge-rest' })],
    ] as ReadonlyArray<readonly [string, boolean, (db: PostgresJsDatabase) => Promise<unknown>]>) {
        const { text, params } = await sentBy(s, read);
        const projects = await scans(s, text, params, ['projects']);
        assert.ok(projects.length > 0);
        assert.equal(projects.some((line) => !line.endsWith(' 0')), holds, `${what}, ${holds ? 'held' : 'not held'}: ${projects.join('; ')}`);
    }
});

test('a subject who administers many projects, among subjects who hold one grant each: the grant is read once a request, each Space\'s membership once a Space', async () => {
    const SUBJECTS = 10_000;
    const ADMINISTERED = 2_000;
    const MANY = 'administrator-of-many';
    const many = await createScratchDatabase();
    try {
        await many.sql`INSERT INTO core.users (subject) SELECT 'subject-' || n FROM generate_series(1, ${SUBJECTS}) AS n`;
        await many.sql`INSERT INTO core.users (subject) VALUES (${MANY})`;
        await many.sql`INSERT INTO core.projects (project_id, owner_id, project_name)
                       SELECT p, 'subject-1', 'A project'
                       FROM (SELECT 'prj-large' AS p UNION ALL SELECT 'prj-' || n FROM generate_series(1, ${SUBJECTS}) AS n) AS listed`;
        await many.sql`INSERT INTO core.project_admins (project_id, subject, granted_by)
                       SELECT 'prj-' || n, 'subject-' || n, 'subject-1' FROM generate_series(1, ${SUBJECTS}) AS n
                       UNION ALL SELECT 'prj-' || n, ${MANY}, 'subject-1' FROM generate_series(1, ${ADMINISTERED}) AS n`;
        await many.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) SELECT 'prj-large', 'space-' || n, 'A Space' FROM generate_series(1, 50) AS n`;
        await many.sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by)
                       SELECT 'prj-large', 'space-' || n, ${MANY}, 'subject-1' FROM generate_series(1, 50) AS n`;
        await new PostgresSessionStore(many.db).forSubject(MANY, 'mint', (tx) => tx.insert({ use: 'data', key: SESSION_KEY, tokenHash: bearerSecretHash(BEARER), createdAt: new Date(T0), expiresAt: new Date(T0 + 3_600_000) }));
        await analyze(many);
        const statement = await statementOf(many, BEARER);
        const read = await scans(many, statement.text, statement.params);
        const grant = read.filter((line) => line.startsWith('project_admins '));
        assert.equal(grant.length, 1, read.join('; '));
        assert.match(grant[0], /^project_admins (Index Scan|Index Only Scan|Bitmap Heap Scan) \S+ 1$/, read.join('; '));
        // The control, in the same plan: the membership, which depends on the Space, read at most once a Space -- its 50 rows, a page,
        // read once a Space or once in all, which is what the planner takes on a table that small whose subjects it samples none of.
        const membership = read.filter((line) => line.startsWith('cluster_members ')).map((line) => Number(line.split(' ').at(-1)));
        assert.ok(membership.length === 1 && membership[0]! >= 1 && membership[0]! <= 50, read.join('; '));
    } finally {
        await many.drop();
    }
});
