// @lesson: the first statements read each candidate's membership by one probe of `cluster_members_subject_idx`, the whole key -- the subject, the
// project and the Space -- and the tombstone, and on pages all visible touch no row of the table, whoever asks, at 1, 30 and 50 Spaces, under a
// session and at the edge. The subject is a column of the statement, so the planner chooses on generic estimates: an index by the subject alone
// is taken where most people hold one membership, and reads every membership of a subject of thousands at each Space; one without the tombstone
// reads the row of each Space the person is a member of. The plan is the server's, of the very statement the read sends, its text and its
// parameters taken from the driver, run in two worlds, vacuumed: a subject in every Space of many projects whose Spaces hold hundreds of members,
// and the same subject where everyone else holds one membership. Needs a server, as the other suites here (testing/scratchDatabase.ts).

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { bearerSecretHash, mintBearerSecret } from '../bearer/bearerSecret.ts';
import { PostgresSessionStore } from './authenticationSessions.ts';
import { readEdgeSearchFacts, readSearchFactsUnderSession } from './spaceReadFacts.ts';
import { insertEdgeChild } from './testing/edgeCredentials.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { SESSION_KEY } from '../session/testing/boundClient.ts';

let s: ScratchDatabase;
/** The index a read's probe of a membership answers from. */
const PROBED = 'cluster_members_subject_idx';
const MANY = 'reader-in-many-projects';
const MEMBER = 'member-0';
/** The projects asked about, by their Spaces, each of MEMBERS members; a twentieth of the memberships tombstoned. */
const PROJECTS = [1, 30, 50] as const;
const prj = (spaces: number) => `prj-${spaces}`;
const MEMBERS = 200;
/**
 * SMALL projects of SMALL_SPACES Spaces besides. MANY owns every project and is a member of every Space, 8,081 rows of 24,281: under the
 * 30,000 ANALYZE samples, so the statistics are the whole table's and the plans the same from run to run.
 */
const SMALL = 2_000;
const SMALL_SPACES = 4;
/** The people of one membership each, in the other world: 28,081 rows with MANY's. */
const ONES = 20_000;
const T0 = Date.UTC(2026, 9, 19, 12, 0, 0);

/**
 * A table of core vacuumed and analyzed until every page of it is marked visible to all, which the plans stand on: a vacuum leaves unmarked
 * a page whose rows some snapshot of the database may not see yet, such as one an autovacuum holds beside it, and over such pages an
 * index-only scan costs the planner more than one that goes by the primary key.
 */
async function vacuumed(table: string): Promise<void> {
    for (const end = Date.now() + 30_000; ;) {
        await s.sql.unsafe(`VACUUM (ANALYZE) core.${table}`);
        const [read] = await s.sql<Array<{ pages: number; visible: number }>>`SELECT relpages AS pages, relallvisible AS visible FROM pg_class WHERE oid = ${`core.${table}`}::regclass`;
        if (read!.pages > 0 && read!.visible === read!.pages) return;
        assert.ok(Date.now() < end, `core.${table} vacuumed for thirty seconds, and not all visible: ${JSON.stringify(read)}`);
        await new Promise((resolve) => setTimeout(resolve, 50));
    }
}

before(async () => {
    s = await createScratchDatabase();
    await s.sql`INSERT INTO core.users (subject) SELECT 'member-' || n FROM generate_series(0, ${MEMBERS - 1}) AS n`;
    await s.sql`INSERT INTO core.users (subject) VALUES (${MANY})`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name)
                SELECT p, ${MANY}, 'A project'
                FROM (SELECT 'prj-' || n AS p FROM unnest(${[...PROJECTS]}::int[]) AS n UNION ALL SELECT 'prj-small-' || n FROM generate_series(1, ${SMALL}) AS n) AS projects`;
    // The suite reads no passage: its Spaces are made without their partitions of core.passage_lexicon, which a Space's commit makes
    // holding their locks to its end: the 8,081 Spaces this one statement makes would outrun the server's lock table.
    await s.sql`ALTER TABLE core.clusters DISABLE TRIGGER clusters_lexicon_made`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name)
                SELECT 'prj-' || p, 'space-' || n, 'A Space' FROM unnest(${[...PROJECTS]}::int[]) AS p, generate_series(1, p) AS n
                UNION ALL SELECT 'prj-small-' || p, 'space-' || n, 'A Space' FROM generate_series(1, ${SMALL}) AS p, generate_series(1, ${SMALL_SPACES}) AS n`;
    await s.sql`ALTER TABLE core.clusters ENABLE TRIGGER clusters_lexicon_made`;
    // The projects' members, then MANY in every Space, those projects' last: a read of a subject's rows in their order meets them last.
    await s.sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by, deleted_at, deleted_by)
                SELECT 'prj-' || p, 'space-' || sp, 'member-' || m, ${MANY},
                       CASE WHEN (sp + m) % 20 = 0 THEN now() END, CASE WHEN (sp + m) % 20 = 0 THEN ${MANY} END
                FROM unnest(${[...PROJECTS]}::int[]) AS p, generate_series(1, p) AS sp, generate_series(0, ${MEMBERS - 1}) AS m`;
    await s.sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by)
                SELECT project_id, cluster_id, ${MANY}, ${MANY} FROM core.clusters ORDER BY project_id NOT LIKE 'prj-small-%', project_id, cluster_id`;
    const [counted] = await s.sql`SELECT count(*)::int AS rows, count(*) FILTER (WHERE subject = ${MANY})::int AS many FROM core.cluster_members`;
    assert.deepEqual(counted, { rows: 24_281, many: 8_081 });
    for (const table of ['cluster_members', 'projects', 'clusters']) await vacuumed(table);
});
after(async () => { await s?.drop(); });

type PlanNode = {
    'Node Type': string; 'Relation Name'?: string; 'Index Name'?: string; 'Index Cond'?: string;
    'Actual Rows': number; 'Actual Loops': number; 'Heap Fetches'?: number; 'Rows Removed by Filter'?: number; 'Rows Removed by Index Recheck'?: number; Plans?: PlanNode[];
};
type Read = { node: string; index: string | null; cond: string; rows: number; removed: number; loops: number; heap: number | null };
type Statement = { readonly text: string; readonly params: unknown[] };

/** The statements under a live session of `subject` and at the edge for its child, as the driver sends them for this project. */
async function statementsOf(projectId: string, subject: string): Promise<ReadonlyArray<readonly [string, Statement]>> {
    const u = new URL(maintenanceUrl());
    u.pathname = `/${s.name}`;
    const sent: Statement[] = [];
    const client = postgres(u.toString(), { max: 1, onnotice: () => {}, debug: (_connection, text, params) => { sent.push({ text, params: [...params] }); } });
    const [session, child] = [bearerSecretHash(mintBearerSecret()), bearerSecretHash(`gbe_${mintBearerSecret()}`)];
    // Both stay, so that the statements planned below find them live, as they were sent.
    const sessionId = await new PostgresSessionStore(s.db).forSubject(subject, 'mint', (tx) => tx.insert({ use: 'data', key: SESSION_KEY, tokenHash: session, createdAt: new Date(T0), expiresAt: new Date(T0 + 3_600_000) }));
    await insertEdgeChild(s.db, sessionId, { tokenHash: child, subject, createdAt: new Date(T0), expiresAt: new Date(T0 + 900_000) });
    try {
        const db = drizzle(client);
        assert.ok((await readSearchFactsUnderSession(db, { projectId }, { tokenHash: session, at: T0 + 1_000, thumbprint: null })).session !== null);
        assert.ok((await readEdgeSearchFacts(db, { projectId }, { tokenHash: child, at: T0 + 1_000, audience: 'edge-rest' })).credential !== null);
    } finally {
        await client.end({ timeout: 5 });
    }
    const reads = sent.filter((x) => /cluster_members/.test(x.text));
    assert.equal(reads.length, 2, 'one statement each');
    return [['a session', reads[0]!], ['the edge', reads[1]!]];
}

/** Every scan of core.cluster_members the statement ran, with what it read; on `run`, the suite's connection by default. */
async function membershipReads(statement: Statement, run: Pick<ScratchDatabase['sql'], 'unsafe'> = s.sql): Promise<Read[]> {
    const [{ 'QUERY PLAN': [root] }] = await run.unsafe(`EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, TIMING OFF, FORMAT JSON) ${statement.text}`, statement.params as never[]);
    const reads: Read[] = [];
    const walk = (node: PlanNode) => {
        if (node['Relation Name'] === 'cluster_members') {
            reads.push({
                node: node['Node Type'], index: node['Index Name'] ?? node.Plans?.find((child) => child['Node Type'] === 'Bitmap Index Scan')?.['Index Name'] ?? null,
                cond: node['Index Cond'] ?? '',
                rows: node['Actual Rows'] * node['Actual Loops'],
                removed: ((node['Rows Removed by Filter'] ?? 0) + (node['Rows Removed by Index Recheck'] ?? 0)) * node['Actual Loops'],
                loops: node['Actual Loops'], heap: node['Heap Fetches'] ?? null,
            });
        }
        for (const child of node.Plans ?? []) walk(child);
    };
    walk(root.Plan as PlanNode);
    return reads;
}

class RolledBack extends Error {}

/** The same reads after `changes`, in a transaction rolled back, so that what they change stays for what follows. */
async function membershipReadsAfter(statement: Statement, changes: readonly string[]): Promise<Read[]> {
    let reads: Read[] | undefined;
    await s.sql.begin(async (tx) => {
        for (const change of changes) await tx.unsafe(change);
        reads = await membershipReads(statement, tx);
        throw new RolledBack();
    }).catch((error: unknown) => { if (!(error instanceof RolledBack)) throw error; });
    assert.ok(reads !== undefined);
    return reads;
}

/** The reads are one scan, a probe a Space of the index alone, no row of the table fetched, none of another thrown away: the server's counts are a loop's mean, rounded. */
function probesTheIndex(reads: readonly Read[], spaces: number, rows: number, what: string): void {
    const said = `${what}: ${JSON.stringify(reads)}`;
    assert.deepEqual(reads.map((r) => [r.node, r.index, r.loops, r.rows, r.removed, r.heap]), [['Index Only Scan', PROBED, spaces, rows, 0, 0]], said);
    for (const column of ['project_id', 'cluster_id', 'subject', 'deleted_at']) assert.match(reads[0]!.cond, new RegExp(`\\b${column}\\b`), said);
}

test('the index holds the whole key, the subject first, and the tombstone last', async () => {
    const [{ definition }] = await s.sql<{ definition: string }[]>`SELECT pg_get_indexdef(${`core.${PROBED}`}::regclass) AS definition`;
    assert.equal(definition, `CREATE INDEX ${PROBED} ON core.cluster_members USING btree (subject, project_id, cluster_id, deleted_at)`);
});

for (const spaces of PROJECTS) {
    test(`${spaces} Space(s): one probe of the index a Space and no row of the table, for a subject in many projects, an ordinary member and a subject with no row, under a session and at the edge`, async () => {
        await s.sql`INSERT INTO core.users (subject) VALUES ('nobody') ON CONFLICT DO NOTHING`;
        for (const [subject, rows] of [[MANY, spaces], [MEMBER, spaces], ['nobody', 0]] as const) {
            for (const [what, statement] of await statementsOf(prj(spaces), subject)) probesTheIndex(await membershipReads(statement), spaces, rows, `${what}, ${subject}`);
        }
    });
}

test('the controls: the tombstone not in the index, each row of the member is read off the table; no index on the key, the table is', async () => {
    const [[, statement]] = await statementsOf(prj(30), MANY);
    const without = await membershipReadsAfter(statement, [`DROP INDEX core.${PROBED}`, `CREATE INDEX ${PROBED} ON core.cluster_members (subject, project_id, cluster_id)`]);
    assert.deepEqual(without.map((r) => [r.node, r.loops, r.rows, r.heap]), [['Index Scan', 30, 30, null]], JSON.stringify(without));
    const none = await membershipReadsAfter(statement, ['ALTER TABLE core.cluster_members DROP CONSTRAINT cluster_members_pk', `DROP INDEX core.${PROBED}`]);
    assert.ok(none.reduce((read, r) => read + r.rows + r.removed, 0) > 30 * MEMBERS, JSON.stringify(none));
});

test('where everyone else holds one membership: the same probe for a subject of thousands; the control, an index by the subject alone, reads each of the subject\'s memberships', async () => {
    await s.sql`DELETE FROM core.cluster_members WHERE subject <> ${MANY}`;
    await s.sql`INSERT INTO core.users (subject) SELECT 'one-' || n FROM generate_series(1, ${ONES}) AS n`;
    await s.sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by)
                SELECT 'prj-small-' || 1 + n % ${SMALL}, 'space-' || 1 + n % ${SMALL_SPACES}, 'one-' || n, ${MANY} FROM generate_series(1, ${ONES}) AS n`;
    await vacuumed('cluster_members');
    for (const spaces of PROJECTS) {
        for (const [what, statement] of await statementsOf(prj(spaces), MANY)) probesTheIndex(await membershipReads(statement), spaces, spaces, what);
    }
    const [[, statement]] = await statementsOf(prj(30), MANY);
    // Only the subject's index left to the probe: the primary key, which the planner otherwise takes, dropped with the probed one.
    const alone = await membershipReadsAfter(statement, ['ALTER TABLE core.cluster_members DROP CONSTRAINT cluster_members_pk', `DROP INDEX core.${PROBED}`,
        'CREATE INDEX cluster_members_subject_alone ON core.cluster_members (subject)']);
    assert.deepEqual(alone.map((r) => r.index), ['cluster_members_subject_alone'], JSON.stringify(alone));
    const [{ memberships }] = await s.sql<Array<{ memberships: number }>>`SELECT count(*)::int AS memberships FROM core.cluster_members WHERE subject = ${MANY}`;
    assert.ok(memberships > 30 * SMALL / 10 && alone.reduce((read, r) => read + r.rows + r.removed, 0) >= memberships, JSON.stringify({ memberships, alone }));
});

test('a removal leaves the probe no member: the tombstone is read off the index, with the row, and an add again reads the person back', async () => {
    const spaceId = 'space-1';
    const held = async () => {
        const [[, statement]] = await statementsOf(prj(1), MANY);
        const [row] = await s.sql.unsafe(statement.text, statement.params as never[]);
        return (Object.values(row!).find((value) => Array.isArray(value) && value.some((c) => Array.isArray(c) && c[0] === spaceId)) as unknown[][]).map((c) => c[1]);
    };
    assert.deepEqual(await held(), [true]);
    await s.sql`UPDATE core.cluster_members SET deleted_at = now(), deleted_by = ${MANY} WHERE project_id = ${prj(1)} AND cluster_id = ${spaceId} AND subject = ${MANY}`;
    assert.deepEqual(await held(), [false]);
    await s.sql`UPDATE core.cluster_members SET deleted_at = NULL, deleted_by = NULL WHERE project_id = ${prj(1)} AND cluster_id = ${spaceId} AND subject = ${MANY}`;
    assert.deepEqual(await held(), [true]);
});
