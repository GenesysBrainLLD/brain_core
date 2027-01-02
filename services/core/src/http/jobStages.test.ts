// GET /v1/projects/{projectId}/jobs/{jobId}, how far the version of a write has come: beside the write's own end, which its version's first
// stage writes, the stages after it, each once it is queued, by its own job's row -- its state, its end and its outcome --, to whoever may
// read the job and asks for them (?fields=): a session of the subject that wrote, and an API key given ingest alone. None for a write that is
// not in its version: one refused, one that changed nothing, one a later version took in. Each stage run as the worker runs it, on the
// stages' world (repositories/testing/stageWorld.ts), every value invented. Needs a server: DATABASE_URL, or the pinned one (tools/db-up).

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { JOB_FIELDS } from '../../../../packages/masker-wire/src/index.ts';
import { Job } from '../../../../packages/surface/src/index.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { runStageThree } from '../ingest/document/stageThree.ts';
import { runStageTwo } from '../ingest/document/stageTwo.ts';
import { finishIngestJob } from '../repositories/ingestJobs.ts';
import { apiKeyWorld, type WrittenKey } from '../repositories/testing/apiKeyWorld.ts';
import {
    AT, WAITS, claimed, embedder, firstPorts, laterDoubles, laterPorts, receive, stageJob, stageWorld, throughStages, type StageWorld, type StageWrite,
} from '../repositories/testing/stageWorld.ts';
import { JOB_RETRY_AFTER_SECONDS } from './jobRoute.ts';
import { startHarness, type Harness } from './testing/harness.ts';

let h: Harness;
before(async () => {
    h = await startHarness();
    // The stages' instant, which every claim and every end of the lessons is at.
    h.clock.advance(AT.getTime() - h.clock.now());
});
after(async () => { await h?.close(); });

const TENANT = '[PERSON_5e7a1c0d9b2f4a68]';
const hex = (bytes: number): string => randomBytes(bytes).toString('hex');
/** The end of a stage that ended at the stages' instant. */
const ended = AT.toISOString();

/** Who writes and reads the job of the write: `write` is what its write adds, `read` the job as the route answers it, every field of it asked for, or those chosen, or none, null. */
type Reader = { readonly write: Partial<StageWrite>; read(jobId: string, fields?: string | null): Promise<{ readonly job: Record<string, unknown>; readonly retryAfter: string | null; readonly statements: number }> };

const reads = (w: StageWorld, headers: Record<string, string>, key?: WrittenKey): Reader['read'] => async (jobId, fields = JOB_FIELDS.join(',')) => {
    h.log.clear();
    const reply = await h.request('GET', `/v1/projects/${w.projectId}/jobs/${jobId}${fields === null ? '' : `?fields=${fields}`}`, {
        headers, ...(key === undefined ? {} : { proof: { key: key.client.privateJwk } }),
    });
    assert.equal(reply.status, 200, JSON.stringify(reply.body));
    assert.ok(Job.safeParse(reply.body).success, `the declared Job takes it: ${JSON.stringify(reply.body)}`);
    const statements = h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text)).length;
    return { job: reply.body as Record<string, unknown>, retryAfter: reply.headers.get('retry-after'), statements };
};

/** The world's writer, through a session of its own. */
const bySession = async (w: StageWorld): Promise<Reader> => ({ write: {}, read: reads(w, { authorization: `Bearer ${await h.bearerFor(w.writer)}` }) });

/** An agent, by a key given ingest and nothing else. */
async function byKey(w: StageWorld): Promise<Reader> {
    const keys = apiKeyWorld(h.scratch);
    const appId = await keys.app(w.projectId);
    const key = await keys.key({ projectId: w.projectId, appId, heldBy: w.owner, spaceIds: [w.clusterId], operations: ['ingest'], createdAt: new Date(AT.getTime() - 1_000) });
    return { write: { key: { keyId: key.keyId, appId, proof: key.proof(AT.getTime()) } }, read: reads(w, { authorization: `Bearer ${key.bearer}` }, key) };
}

// @lesson -- red with the job silent on what follows it, its end the first stage's alone: a reader that waited for it took the write for done
// while its brief and its records were still to come.
for (const [who, reader] of [['its subject\'s session', bySession], ['a key given ingest alone', byKey]] as const) {
    test(`@lesson a write's job says, to ${who}, how far its version has come: each later stage from the commit of the one before it, waiting, running, ended, in one statement`, WAITS, async () => {
        const s = h.scratch;
        const w = await stageWorld(s);
        const { write, read } = await reader(w);
        const doubles = laterDoubles([TENANT]);
        const written = await receive(s, w, { content: `${TENANT} signed the lease of the depot for three years.`, ...write });
        const seen = async () => {
            const { job, retryAfter, statements } = await read(written.jobId);
            assert.equal(statements, 1, 'one statement');
            // Asked again on the write's own end alone: a reader of before that follows the header stops where it did.
            assert.equal(retryAfter, job.state === 'succeeded' ? null : String(JOB_RETRY_AFTER_SECONDS));
            return [job.state, job.laterStages];
        };
        assert.deepEqual(await seen(), ['queued', []], 'received: no later stage has begun');
        const [one] = await claimed(s, [stageJob(written, 1)]);
        assert.deepEqual(await seen(), ['queued', []]);
        assert.equal((await runStageOne(firstPorts(w, s.db, doubles.embed), one!)).kind, 'committed');
        assert.deepEqual(await seen(), ['succeeded', [{ stage: 2, state: 'queued' }]], 'its passages written, its brief waiting');
        const [two] = await claimed(s, [stageJob(written, 2)]);
        assert.deepEqual(await seen(), ['succeeded', [{ stage: 2, state: 'running' }]]);
        assert.equal((await runStageTwo(laterPorts(w, s.db, doubles), two!)).kind, 'committed');
        const brief = { stage: 2, state: 'succeeded', finishedAt: ended, outcome: { written: 1 } };
        assert.deepEqual(await seen(), ['succeeded', [brief, { stage: 3, state: 'queued' }]], 'its brief written, its records waiting');
        const [three] = await claimed(s, [stageJob(written, 3)]);
        assert.equal((await runStageThree(laterPorts(w, s.db, doubles), three!)).kind, 'committed');
        assert.deepEqual(await seen(), ['succeeded', [brief, { stage: 3, state: 'succeeded', finishedAt: ended, outcome: { written: 1 } }]], 'whole');
        // Chosen among the job's fields as any other of them, and answered to nobody who does not name it.
        assert.deepEqual((await read(written.jobId, 'version')).job, { jobId: written.jobId, state: 'succeeded', version: 1 });
        assert.deepEqual((await read(written.jobId, 'laterStages')).job, { jobId: written.jobId, state: 'succeeded', laterStages: [brief, { stage: 3, state: 'succeeded', finishedAt: ended, outcome: { written: 1 } }] });
        const { laterStages: _, ...every } = (await read(written.jobId)).job;
        assert.deepEqual((await read(written.jobId, null)).job, every, 'with none named, every other field');
    });
}

test('@lesson a later stage that ends otherwise is said with its own outcome, and none follows it: failed, refused, abandoned; the write\'s own end the same', WAITS, async () => {
    const s = h.scratch;
    for (const [state, outcome] of [
        ['failed', { failure: 'ModelCallMisconfigured', code: 'invalid_api_key' }], ['refused', { reason: 'masked_before_an_erasure' }], ['abandoned', { reason: 'project_replaced' }],
    ] as const) {
        const w = await stageWorld(s);
        const { read } = await bySession(w);
        const written = await receive(s, w, { content: `${TENANT} signed the lease of the depot for three years.` });
        const two = await throughStages(s, w, written, 2, laterDoubles([TENANT]));
        assert.equal(await finishIngestJob(s.db, two, { state, outcome } as Parameters<typeof finishIngestJob>[2], AT), true);
        const { job } = await read(written.jobId);
        assert.deepEqual([job.state, job.outcome, job.laterStages], ['succeeded', { written: 1 }, [{ stage: 2, state, finishedAt: ended, outcome }]], state);
    }
});

test('@lesson a version a newer one overtakes says so of its stage, and the newer write\'s job says the stages of its own version', WAITS, async () => {
    const s = h.scratch;
    const w = await stageWorld(s);
    const { read } = await bySession(w);
    const doubles = laterDoubles([TENANT]);
    const first = await receive(s, w, { content: `${TENANT} signed the lease of the depot for three years.` });
    const late = await throughStages(s, w, first, 2, doubles);
    const second = await receive(s, w, { content: `${TENANT} renewed the lease of the depot.`, memoryId: first.memoryId });
    assert.deepEqual([second.documentId, second.version], [first.documentId, 2], 'the control: the next version of the same document');
    const [one] = await claimed(s, [stageJob(second, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, embedder()), one!)).kind, 'committed');
    assert.deepEqual(await runStageTwo(laterPorts(w, s.db, doubles), late), { kind: 'left' }, 'the first version\'s brief, overtaken');
    assert.deepEqual((await read(first.jobId)).job.laterStages, [{ stage: 2, state: 'succeeded', finishedAt: ended, outcome: { written: 0, unchanged: 'older_version' } }]);
    assert.deepEqual((await read(second.jobId)).job.laterStages, [{ stage: 2, state: 'queued' }]);
});

// @lesson -- red with the version's stages said of every page received into it: a page refused, or one whose write changed nothing, would read
// as followed by a brief and records that are its version's other pages', none of it in them.
test('@lesson a write that is not in its version names none of its stages, though the version has them: a page refused beside one written; a page a newer write of it overtook', WAITS, async () => {
    const s = h.scratch;
    const w = await stageWorld(s);
    const { read } = await bySession(w);
    const sourceDoc = `pdf_${hex(8)}`;
    const one = await receive(s, w, { content: 'The depot is let from the first of March.', page: { sourceDoc, number: 1 } });
    const two = await receive(s, w, { content: 'The rent is due on the first of each month.', page: { sourceDoc, number: 2 } });
    // Two pages each sent alone, page two held with an anchor past its length's bound: its contract refuses it as the first stage reads both.
    await s.sql`UPDATE core.ingest_jobs SET request = pg_catalog.jsonb_set(request, '{source,entityAnchors}', pg_catalog.to_jsonb(ARRAY[${`[ORG_${'a'.repeat(251)}]`}::pg_catalog.text]))
        WHERE job_id = ${two.jobId}`;
    const [stage] = await claimed(s, [stageJob(two, 1), stageJob(one, 1)]);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), stage!), { kind: 'committed', written: 1, pagesRefused: 1 });
    const [kept, refused] = [(await read(one.jobId)).job, (await read(two.jobId)).job];
    const [next] = await s.sql<Array<{ state: string }>>`SELECT state FROM core.ingest_jobs WHERE project_id = ${w.projectId} AND document_version = 2 AND kind = 'stage' AND stage = 2`;
    assert.deepEqual([kept.state, next?.state], ['succeeded', 'queued'], 'the control: page one written by the version page two was received into, whose next stage is to come');
    assert.deepEqual([refused.state, refused.version, refused.laterStages], ['refused', 2, []]);

    // A page written twice before its stage reads it, each a version of its own: the later write's stage takes both, and the earlier changed
    // nothing.
    const again = await stageWorld(s);
    const reader = await bySession(again);
    const alone = { sourceDoc: `pdf_${hex(8)}`, number: 1 };
    const earlier = await receive(s, again, { content: 'TEST Page one of the lease.', page: alone });
    const later = await receive(s, again, { content: 'TEST Page one of the lease, corrected.', page: alone });
    const stages = await claimed(s, [stageJob(earlier, 1), stageJob(later, 1)]);
    assert.equal((await runStageOne(firstPorts(again, s.db, embedder()), stages[1]!)).kind, 'committed');
    const [over, now] = [(await reader.read(earlier.jobId)).job, (await reader.read(later.jobId)).job];
    assert.deepEqual([over.state, over.outcome, over.laterStages], ['succeeded', { written: 0, unchanged: 'older_version' }, []]);
    assert.deepEqual([now.state, now.version, now.laterStages], ['succeeded', later.version, [{ stage: 2, state: 'queued' }]]);
});
