// @lesson: the admission of a call of the hosted MCP's, which its host gives no key (edgeAdmission.ts, calledJob): every key the same call may have been
// written under is the credential's caller's once the statement has read her, and is probed once by the jobs' operation index, whatever the queue holds; the
// first that names a job whose memory is the call's there is the call's, and no other caller's with the very same keys, nor another write's under one of
// them; and a request admitted again keeps the receipt's ticket of its first admission alone. The plan is the server's, of the very statement the read
// sends, its text and its parameters taken from the driver. Needs a server, as the other suites here (testing/scratchDatabase.ts).

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { CALL_KEYS_MOST, callersOwn, inClientForm, type EdgeCallKey } from '../../../../packages/masker-wire/src/index.ts';
import { bearerSecretHash, mintBearerSecret, type BearerSecretHash } from '../bearer/bearerSecret.ts';
import { readEdgeAdmission, type EdgeAdmissionFacts, type PriorAdmission } from './edgeAdmission.ts';
import { insertEdgeMcpToken, insertRefreshFamily, TEST_CLIENT_ID } from './testing/edgeCredentials.ts';
import { enqueueIngestJob } from './testing/maskedJob.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { searchWorld } from './testing/searchWorld.ts';

let s: ScratchDatabase;
const PROJECT = 'prj_call';
const SPACE = 'default';
/** A subject as an identity provider may name one: quotes, a backslash, a line's end and letters past ASCII, which the digest reads as written. */
const SUBJECT = 'member "é" \\ of\nTEST';
const ANOTHER = 'another-member';
const ANOTHER_CLIENT = 'https://another-host.suite.example/client.json';
const T0 = Date.UTC(2026, 9, 19, 12, 0, 0);
const AT = T0 + 1_000;
const JOBS = 4_000;

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');
const drawn = () => randomBytes(16).toString('hex');
/** A key of a call's as the masker names it, and what the core stores of it and of a memory of it for a caller. */
const keyOf = (memories: readonly string[] = [drawn()]): EdgeCallKey => ({ keyDigest: sha256(drawn()), memories });
const stored = ({ keyDigest }: EdgeCallKey, memory: string, subject = SUBJECT, host = TEST_CLIENT_ID) =>
    ({ digest: sha256(callersOwn('key', keyDigest, { subject, host })), memoryId: inClientForm(sha256(callersOwn('memory', memory, { subject, host })).slice(0, 32)) });

let incarnation: string;
async function token(subject: string, clientId = TEST_CLIENT_ID): Promise<BearerSecretHash> {
    const tokenHash = bearerSecretHash(`gbe_${mintBearerSecret()}`);
    const family = await insertRefreshFamily(s.db, { subject, createdAt: new Date(T0), expiresAt: new Date(T0 + 86_400_000), clientId });
    await insertEdgeMcpToken(s.db, family, { tokenHash, subject, createdAt: new Date(T0), expiresAt: new Date(T0 + 900_000) });
    return tokenHash;
}
/** A job written under a key and a memory's id as stored; its id. */
async function job({ digest, memoryId }: { readonly digest: string; readonly memoryId: string }, subject = SUBJECT): Promise<string> {
    const jobId = `job_${drawn()}`;
    await enqueueIngestJob(s.db, { jobId, projectId: PROJECT, clusterId: SPACE, memoryId, subject, projectIncarnationId: incarnation, request: { source: { type: 'text' as const, content: 'TEST masked content' } },
        idempotencyKeyDigest: digest, requestFingerprint: 'b'.repeat(64) }, new Date(T0));
    return jobId;
}

before(async () => {
    s = await createScratchDatabase({ client: 'product' });
    const w = searchWorld(s);
    await w.project(PROJECT, 'owner-call');
    await w.space(PROJECT, SPACE);
    for (const subject of [SUBJECT, ANOTHER]) await w.member(PROJECT, SPACE, subject);
    const [row] = await s.sql<Array<{ incarnation_id: string }>>`SELECT incarnation_id FROM core.projects WHERE project_id = ${PROJECT}`;
    incarnation = row!.incarnation_id;
    // A day of one person's writes, whose jobs the index parts by their keys alone.
    const template = await job({ digest: 'a'.repeat(64), memoryId: '0'.repeat(32) });
    await s.sql`INSERT INTO core.ingest_jobs SELECT (pg_catalog.jsonb_populate_record(NULL::core.ingest_jobs, pg_catalog.to_jsonb(j) || pg_catalog.jsonb_build_object(
            'job_id', 'job_' || pg_catalog.md5(i::text), 'memory_id', '0' || pg_catalog.substr(pg_catalog.md5('m' || i::text), 2),
            'idempotency_key_digest', pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(i::text, 'UTF8')), 'hex')))).*
        FROM core.ingest_jobs j, pg_catalog.generate_series(1, ${JOBS}::int) AS i WHERE j.job_id = ${template}`;
    await s.sql.unsafe('VACUUM ANALYZE core.ingest_jobs');
});
after(async () => { await s?.drop(); });

type PlanNode = {
    readonly 'Node Type': string; readonly 'Relation Name'?: string; readonly 'Index Name'?: string; readonly 'Actual Loops': number; readonly 'Actual Rows': number;
    readonly 'Rows Removed by Filter'?: number; readonly 'Sort Key'?: readonly string[]; readonly Plans?: readonly PlanNode[];
};

/** Each scan of the jobs a plan holds: by what, how many times, and the rows it met. */
function scansOf({ Plan }: { readonly Plan: PlanNode }): ReadonlyArray<readonly unknown[]> {
    const own = Plan['Relation Name'] === 'ingest_jobs' ? [[Plan['Node Type'], Plan['Index Name'] ?? null, Plan['Actual Loops'], (Plan['Actual Rows'] + (Plan['Rows Removed by Filter'] ?? 0)) * Plan['Actual Loops']]] : [];
    return [...own, ...(Plan.Plans ?? []).flatMap((node) => scansOf({ Plan: node }))];
}

/** What each sort of a plan goes by. */
const sortsOf = (node: PlanNode): ReadonlyArray<readonly string[]> => [...(node['Sort Key'] === undefined ? [] : [node['Sort Key']]), ...(node.Plans ?? []).flatMap(sortsOf)];

/** What an admission by `keys` read, by one statement, and each scan of the jobs and each sort that its plan holds. */
async function admitted(tokenHash: BearerSecretHash, keys: readonly EdgeCallKey[], prior: PriorAdmission | null = null) {
    const u = new URL(maintenanceUrl());
    u.pathname = `/${s.name}`;
    const sent: Array<{ text: string; params: unknown[] }> = [];
    const client = postgres(u.toString(), { max: 1, onnotice: () => {}, debug: (_connection, text, params) => { sent.push({ text, params: [...params] }); } });
    try {
        const read: EdgeAdmissionFacts = await readEdgeAdmission(drizzle(client), { projectId: PROJECT, clusterId: SPACE }, { tokenHash, at: AT, audience: 'edge-mcp' }, keys, prior);
        const statements = sent.filter((x) => !/pg_catalog\.pg_type/.test(x.text));
        assert.equal(statements.length, 1, 'one statement');
        assert.ok(read.credential !== null);
        // Planned on the client that sent it, whose JSON drizzle leaves as it sends it.
        const [{ 'QUERY PLAN': [root] }] = await client.unsafe(`EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF, FORMAT JSON) ${statements[0]!.text}`, statements[0]!.params as never[]) as unknown as
            Array<{ 'QUERY PLAN': [{ Plan: PlanNode }] | string }>;
        const plan = (typeof root === 'string' ? JSON.parse(root) : root) as { readonly Plan: PlanNode };
        return { read, scans: scansOf(plan), sorts: sortsOf(plan.Plan) };
    } finally {
        await client.end({ timeout: 5 });
    }
}

// @lesson -- red with the jobs joined to the keys by a scan of the queue, or read once for each column that asks (edgeAdmission.ts, calledJob).
test('@lesson an admission by a call\'s keys probes the jobs\' operation index once a key, among thousands of jobs of hers, and reads no other row of them: one key, two, six, and as many as an admission names', async () => {
    const hers = await token(SUBJECT);
    for (const count of [1, 2, 6, CALL_KEYS_MOST]) {
        const keys = Array.from({ length: count }, () => keyOf([drawn(), drawn()]));
        const none = await admitted(hers, keys);
        assert.deepEqual([none.read.credential !== null && none.read.job, none.scans], [null, [['Index Scan', 'ingest_jobs_operation_uq', count, 0]]], `${count} keys, no job of any`);
        const last = keys.at(-1)!;
        const jobId = await job(stored(last, last.memories[1]!));
        const found = await admitted(hers, keys);
        assert.ok(found.read.credential !== null);
        assert.deepEqual([found.read.job?.jobId, found.scans.length, found.scans[0]!.slice(0, 3)], [jobId, 1, ['Index Scan', 'ingest_jobs_operation_uq', count]], `${count} keys, the last one's job`);
    }
});

// @lesson -- red with the host, or the subject, left out of what the statement makes of a key or of a memory (edgeAdmission.ts, ownOf), or written otherwise than
// the masker writes it (packages/masker-wire/src/edge.ts, callersOwn); or with the caller's word taken for it.
test('@lesson the keys and the memory of a call are its caller\'s as her credential names her, whoever asks with the same ones: her other token finds her job; her other host and another person find none, and would write under other digests; each the SHA-256 of the one text, whatever her subject holds', async () => {
    const key = keyOf();
    const jobId = await job(stored(key, key.memories[0]!));
    for (const [what, tokenHash, subject, host, expected] of [
        ['her token', await token(SUBJECT), SUBJECT, TEST_CLIENT_ID, jobId], ['another of hers by the same host', await token(SUBJECT), SUBJECT, TEST_CLIENT_ID, jobId],
        ['hers by another host', await token(SUBJECT, ANOTHER_CLIENT), SUBJECT, ANOTHER_CLIENT, undefined], ['another person\'s', await token(ANOTHER), ANOTHER, TEST_CLIENT_ID, undefined],
    ] as const) {
        const { read } = await admitted(tokenHash, [key]);
        assert.ok(read.credential !== null);
        assert.deepEqual([read.credential.subject, read.credential.family?.clientId, read.job?.jobId, read.operationKey], [subject, host, expected, stored(key, '', subject, host).digest], what);
    }
});

// @lesson -- red with a job taken for the call's by its key alone (edgeAdmission.ts, calledJob): the same arguments ten minutes before, written under a key that the
// call still looks under, hold its write back; with a ticket taken beside the call's job, or none beside another's; or with the
// later of two jobs given, or whichever the plan meets first.
test('@lesson of a call\'s keys, the first that names a job of its memory there gives it, and takes no receipt\'s ticket; a job of another memory under one of them is another write\'s: none given, and a ticket taken', async () => {
    const hers = await token(SUBJECT);
    const [memory, before] = [drawn(), drawn()];
    const [own, last] = [keyOf([memory, drawn()]), keyOf([memory])];
    await job(stored(last, before));
    const another = (await admitted(hers, [own, last])).read;
    assert.ok(another.credential !== null);
    assert.ok(another.job === null && another.receiptTicket !== null, 'the key of the time before names the write of the time before that');
    const [first, second] = [keyOf([memory]), keyOf([memory])];
    const [jobFirst] = [await job(stored(first, memory)), await job(stored(second, memory))];
    const { read: given, sorts } = await admitted(hers, [own, first, second]);
    assert.ok(given.credential !== null);
    assert.deepEqual([given.job?.jobId, given.receiptTicket, given.operationKey], [jobFirst, null, stored(own, memory).digest]);
    assert.ok(sorts.some(([by]) => by === 'c.at'), 'the first by the call\'s own order, whatever order the keys are probed in');
});

// @lesson -- red with the prior ticket's key left out of the statement (edgeAdmission.ts, readEdgeAdmission): a request given the receipt of another of hers, whose
// order it then takes.
test('@lesson a call admitted again keeps the receipt of its own first admission alone: no ticket taken where the prior one is hers and of this call\'s key; one of her another call\'s, of another person\'s, or none, and it takes its own', async () => {
    const hers = await token(SUBJECT);
    const key = keyOf();
    const { digest } = stored(key, '');
    const takes = async (prior: PriorAdmission | null) => {
        const { read } = await admitted(hers, [key, keyOf()], prior);
        assert.ok(read.credential !== null);
        return read.receiptTicket !== null;
    };
    assert.deepEqual([await takes({ subject: SUBJECT, keyDigest: digest }), await takes({ subject: SUBJECT, keyDigest: stored(keyOf(), '').digest }), await takes({ subject: ANOTHER, keyDigest: digest }), await takes(null)],
        [false, true, true, true]);
});
