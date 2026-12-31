// @lesson: the claim reads the queue by its indexes alone, however many jobs are due: its turn's walk a probe of an index a project, and the
// jobs it picked updated by their key, never through a scan of the queue whole, which the fill's computed limit -- left to an estimate, a tenth
// of the jobs due -- would otherwise bring the update's join to. And the read of a job is probes of the queue's key, its version's later stages
// among them, which a client that waits asks every few seconds. The plan is the server's, of the very statement the claim or the read sends,
// its text and its parameters taken from the driver, run and rolled back, on 200 projects of 50 due jobs each. Needs a server, as the other
// suites here.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { bearerSecretHash, mintBearerSecret } from '../bearer/bearerSecret.ts';
import { SESSION_KEY } from '../session/testing/boundClient.ts';
import { PostgresSessionStore } from './authenticationSessions.ts';
import { claimIngestJobsCounting, readIngestJobUnderSession } from './ingestJobs.ts';
import { enqueueIngestJob, firstStageOf } from './testing/maskedJob.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { searchWorld } from './testing/searchWorld.ts';

let s: ScratchDatabase;
const PROJECTS = 200;
const JOBS = 50;
const AT = new Date('2026-12-13T12:00:00Z');
/** The write the queue is cloned off: a page's job of its project's owner, its version received. */
const TEMPLATE = `job_${'0'.repeat(31)}1`;

before(async () => {
    s = await createScratchDatabase({ client: 'product' });
    const w = searchWorld(s);
    await w.project('prj_plan_0000', 'owner-plan');
    await w.space('prj_plan_0000', 'default');
    const [{ incarnation_id: incarnation }] = await s.sql<Array<{ incarnation_id: string }>>`SELECT incarnation_id FROM core.projects WHERE project_id = 'prj_plan_0000'`;
    const template = { jobId: TEMPLATE, projectId: 'prj_plan_0000', clusterId: 'default', memoryId: `${'0'.repeat(31)}1`, subject: 'owner-plan',
        projectIncarnationId: incarnation!, request: { source: { type: 'text' as const, content: 'TEST masked content' } }, idempotencyKeyDigest: 'a'.repeat(64),
        requestFingerprint: 'b'.repeat(64) };
    await enqueueIngestJob(s.db, template, new Date('2026-12-13T00:00:00Z'));
    const stage = await firstStageOf(s.db, template.jobId);
    // Each project's stages cloned off the template's, every key its own; the template's put off past the claims' instant.
    await s.sql`INSERT INTO core.users (subject) SELECT 'owner-plan-' || i FROM pg_catalog.generate_series(1, ${PROJECTS}::int) AS i`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name)
        SELECT 'prj_plan_' || pg_catalog.lpad(i::text, 4, '0'), 'owner-plan-' || i, 'TEST' FROM pg_catalog.generate_series(1, ${PROJECTS}::int) AS i`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name)
        SELECT 'prj_plan_' || pg_catalog.lpad(i::text, 4, '0'), 'default', 'Default' FROM pg_catalog.generate_series(1, ${PROJECTS}::int) AS i`;
    await s.sql`INSERT INTO core.ingest_jobs SELECT (pg_catalog.jsonb_populate_record(NULL::core.ingest_jobs, pg_catalog.to_jsonb(j) || pg_catalog.jsonb_build_object(
            'job_id', 'job_' || pg_catalog.md5(p.i::text || '/' || k::text), 'project_id', 'prj_plan_' || pg_catalog.lpad(p.i::text, 4, '0'),
            'memory_id', pg_catalog.md5('m' || p.i::text || '/' || k::text),
            'idempotency_key_digest', pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p.i::text || '/' || k::text, 'UTF8')), 'hex'),
            'available_at', '2026-12-13T01:00:00Z'::timestamptz, 'enqueued_at', '2026-12-13T00:00:00Z'::timestamptz + (k || ' ms')::interval))).*
        FROM core.ingest_jobs j, pg_catalog.generate_series(1, ${PROJECTS}::int) AS p (i), pg_catalog.generate_series(1, ${JOBS}::int) AS k WHERE j.job_id = ${stage}`;
    await s.sql`UPDATE core.ingest_jobs SET available_at = '2027-12-13T00:00:00Z' WHERE job_id = ${stage}`;
    await s.sql.unsafe('VACUUM ANALYZE core.ingest_jobs');
});
after(async () => { await s?.drop(); });

type PlanNode = {
    readonly 'Node Type': string; readonly 'Relation Name'?: string; readonly 'Actual Rows'?: number; readonly 'Actual Loops'?: number;
    readonly 'Rows Removed by Filter'?: number; readonly 'Rows Removed by Index Recheck'?: number; readonly Plans?: readonly PlanNode[];
};

/** The claim's statement of `places` as the driver sends it, its turn starting past the hundredth project; with `firstStages`, of first stages alone. */
async function claimSent(places: number, firstStages = false): Promise<{ readonly text: string; readonly params: unknown[] }> {
    const u = new URL(maintenanceUrl());
    u.pathname = `/${s.name}`;
    const sent: Array<{ text: string; params: unknown[] }> = [];
    const client = postgres(u.toString(), { max: 1, onnotice: () => {}, debug: (_connection, text, params) => { sent.push({ text, params: [...params] }); } });
    try {
        await drizzle(client).transaction(async (tx) => {
            assert.equal((await claimIngestJobsCounting(tx, AT, places, new Date(AT.getTime() + 600_000), 'prj_plan_0100', firstStages)).jobs.length, places);
            tx.rollback();
        }).catch((error: unknown) => { if (!/Rollback/i.test(String((error as Error)?.message))) throw error; });
    } finally {
        await client.end({ timeout: 5 });
    }
    const claims = sent.filter((statement) => /^with "turn" as/i.test(statement.text.trim()));
    assert.equal(claims.length, 1, 'one statement');
    return claims[0]!;
}

/** The claim's plan of `places` as the server ran it, rolled back: each scan of the queue with the rows it read, returned and dropped, over its loops. */
const queueReads = async (places: number, firstStages = false) => readsOf(await claimSent(places, firstStages));

/** A statement's plan as the server ran it, rolled back: each scan of the queue with the rows it read, returned and dropped, over its loops. */
async function readsOf(statement: { readonly text: string; readonly params: unknown[] }): Promise<Array<readonly [string, number]>> {
    const plan = await s.sql.begin(async (tx) => {
        const [{ 'QUERY PLAN': [root] }] = await tx.unsafe(`EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF, FORMAT JSON) ${statement.text}`, statement.params as never[]) as unknown as
            Array<{ 'QUERY PLAN': [{ Plan: PlanNode }] }>;
        throw Object.assign(new Error('the statement planned, rolled back'), { plan: root.Plan });
    }).catch((error: { plan?: PlanNode }) => { if (error.plan === undefined) throw error; return error.plan; });
    const reads: Array<readonly [string, number]> = [];
    const walk = (node: PlanNode) => {
        if (node['Relation Name'] === 'ingest_jobs') {
            reads.push([node['Node Type'], ((node['Actual Rows'] ?? 0) + (node['Rows Removed by Filter'] ?? 0) + (node['Rows Removed by Index Recheck'] ?? 0)) * (node['Actual Loops'] ?? 1)]);
        }
        for (const child of node.Plans ?? []) walk(child);
    };
    walk(plan);
    return reads;
}

test('the claim, at 1, 8 and 20 places over 10,000 due jobs, reads the queue by its indexes: no read of core.ingest_jobs reaches a quarter of it', async () => {
    for (const places of [1, 8, 20]) {
        const reads = await queueReads(places);
        assert.ok(reads.length > 0, `${places}: the control, the queue read`);
        assert.deepEqual(reads.filter(([, rows]) => rows > (PROJECTS * JOBS) / 4), [], `${places} place(s): ${JSON.stringify(reads)}`);
    }
});

// The same queue, each project's 49 earliest jobs made later stages and its last a first stage: a backlog of later stages due ahead of every first
// stage, as when a busy masker's places are all held. @lesson -- red with the claim of first stages alone reading the queue by an index that holds
// later stages too (ingestJobs.ts, claimIngestJobsCounting, `firstStages`; ingest_jobs_first_turn_idx, ingest_jobs_first_queued_idx): its turn,
// its fill and its count of the jobs passed over each read the backlog whole before a first stage.
test('the claim of first stages alone, at 1, 8 and 20 places past a backlog of 9,800 later stages due before them, reads no later stage: no read reaches a quarter of the queue', async () => {
    await s.sql`UPDATE core.ingest_jobs SET stage = 2, receipt_ticket = NULL WHERE kind = 'stage' AND project_id <> 'prj_plan_0000'
        AND enqueued_at < ${new Date(Date.parse('2026-12-13T00:00:00Z') + JOBS)}`;
    await s.sql.unsafe('VACUUM ANALYZE core.ingest_jobs');
    for (const places of [1, 8, 20]) {
        const reads = await queueReads(places, true);
        assert.ok(reads.length > 0, `${places}: the control, the queue read`);
        assert.deepEqual(reads.filter(([, rows]) => rows > (PROJECTS * JOBS) / 4), [], `${places} place(s): ${JSON.stringify(reads)}`);
    }
});

// @lesson -- red with a version's later stages found by its document and its version, which no index of the queue leads to: each read of a job,
// one every two seconds of every client that waits, walked the queue whole.
// Red too with a read that did not ask for them making their probes (laterStagesAsked).
test('@lesson the read of a job over the same queue is one probe of its key; with its version\'s later stages asked for, probes of its key alone, a row each at the most', async () => {
    const tokenHash = bearerSecretHash(`gbs_${mintBearerSecret()}`);
    await new PostgresSessionStore(s.db).forSubject('owner-plan', 'mint', (tx) => tx.insert({ use: 'data', key: SESSION_KEY, tokenHash, createdAt: AT, expiresAt: new Date(AT.getTime() + 600_000) }));
    const u = new URL(maintenanceUrl());
    u.pathname = `/${s.name}`;
    const sent: Array<{ text: string; params: unknown[] }> = [];
    const client = postgres(u.toString(), { max: 1, onnotice: () => {}, debug: (_connection, text, params) => { sent.push({ text, params: [...params] }); } });
    try {
        for (const laterStages of [false, true]) {
            const read = await readIngestJobUnderSession(drizzle(client), { projectId: 'prj_plan_0000', jobId: TEMPLATE, laterStages }, { tokenHash, at: AT.getTime() + 1_000, thumbprint: SESSION_KEY.thumbprint });
            assert.deepEqual([read.session !== null && read.job?.jobId, read.session !== null && read.job?.laterStages], [TEMPLATE, laterStages ? [] : null], 'the control: the job read');
        }
    } finally {
        await client.end({ timeout: 5 });
    }
    const statements = sent.filter(({ text }) => /"ingest_jobs"/.test(text));
    assert.equal(statements.length, 2, 'one statement each');
    const [alone, asked] = [await readsOf(statements[0]!), await readsOf(statements[1]!)];
    assert.equal(alone.length, 1, `the job's own row alone: ${JSON.stringify(alone)}`);
    assert.ok(asked.length >= 2, 'the control: the job\'s own row, and its version\'s stages');
    assert.deepEqual([...alone, ...asked].filter(([, rows]) => rows > 1), [], JSON.stringify([alone, asked]));
});
