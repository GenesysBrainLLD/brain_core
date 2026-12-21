// A sealed write through the worker, on the real schema, with the model's and the embedding's doubles and a double of the masker's
// reseal, its version's first stage the job: the map applied before the cut, so that the vectors and the later stages read the winning
// type; GB002, the map read again and the page cut again under the new type, never terminal; the revocation closed at the commit,
// resealed from the retired wrap to the current one, the restarts bounded and the epoch read off the blobs, never the masker's word;
// and a finished page keeping nothing of what was sealed, the masker's count of what it redacted in its outcome.
//
// The rotation is the suite's, by hand on the real tables (testing/maskedJob.ts, rotatedByHand): no code of the core rotates a Space's epoch.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { connectDatabase } from '../../../../packages/db/src/index.ts';
import type { EmbeddingCallOptions, EmbeddingTransport } from '../embedding/transport.ts';
import { embeddingDouble } from '../embedding/testing/transport.ts';
import { blobEpochOf } from '../ingest/contract.ts';
import { BRIEF_CALLER } from '../ingest/document/brief.ts';
import { stageAnswer } from '../ingest/document/testing/stageAnswers.ts';
import { createCoreLogger } from '../log/coreLogger.ts';
import { apiKeyWorld } from '../repositories/testing/apiKeyWorld.ts';
import {
    blobUnder, derivedMaskAsSent, enqueueIngestJob, enqueueIngestJobUnderApiKey, firstStageOf, resealingMasker, rotatedByHand, sealedFor, stagesMasker,
    UNBOUNDED_PLACES,
} from '../repositories/testing/maskedJob.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from '../repositories/testing/scratchDatabase.ts';
import { createIngestWorker, type IngestWorkerOptions, type JobEnded } from './ingestWorker.ts';
import type { EmbeddingsRequest } from '../../../../packages/model-client/src/index.ts';
import { providerDouble, CACHE_ON_NO_FAST, TEST_LINEUP } from '../../../../packages/model-client/src/testing/transport.ts';
import { TEST_CHANGE_OWNERS } from '../repositories/testing/changeOwners.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase(); });
after(async () => { await s?.drop(); });

const WAITS = { timeout: 20_000 };
const T0 = Date.parse('2026-10-31T10:00:00.000Z');
const X = '0123456789abcdef';

let counter = 0;
const hex32 = (n: number) => n.toString(16).padStart(32, '0');

type Project = { readonly projectId: string; readonly clusterId: string; readonly incarnationId: string; readonly owner: string };

async function project(epoch = 0): Promise<Project> {
    const n = ++counter;
    const projectId = `prj_sealed${n}`;
    const owner = `owner-sealed${n}`;
    await s.sql`INSERT INTO core.users (subject) VALUES (${owner})`;
    const [{ incarnation_id: incarnationId }] = await s.sql<{ incarnation_id: string }[]>`
        INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${projectId}, ${owner}, ${`Project ${n}`}) RETURNING incarnation_id`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name, current_epoch) VALUES (${projectId}, 'default', 'Default Space', ${epoch})`;
    return { projectId, clusterId: 'default', incarnationId, owner };
}

/** A write of a request whose tag is `[proposed_x]`, its identity already won by `winner` when they differ: the write, and its version's first stage. */
async function jobOf(p: Project, options: { readonly proposed?: string; readonly winner?: string; readonly epoch?: number } = {}) {
    const n = ++counter;
    const proposed = options.proposed ?? 'PERSON';
    const epoch = options.epoch ?? 0;
    const tag = `[${proposed}_${X}]`;
    if (options.winner !== undefined && options.winner !== proposed) {
        // The identity the first writer claimed, under the same commitment; its write and its version's stage taken away.
        const first = sealedFor([`[${options.winner}_${X}]`], { epoch });
        const seed = { jobId: `job_${hex32(n + 100_000)}`, projectId: p.projectId, clusterId: p.clusterId, memoryId: hex32(n + 100_000), subject: p.owner, projectIncarnationId: p.incarnationId,
            request: { source: {} }, idempotencyKeyDigest: `a${hex32(n)}${hex32(n)}`.slice(0, 64), requestFingerprint: 'e'.repeat(64), sealed: first };
        await enqueueIngestJob(s.db, seed, new Date(T0));
        await s.sql`DELETE FROM core.ingest_jobs WHERE project_id = ${p.projectId}`;
    }
    const memoryId = hex32(n);
    const job = {
        jobId: `job_${hex32(n)}`, projectId: p.projectId, clusterId: p.clusterId, memoryId, subject: p.owner, projectIncarnationId: p.incarnationId,
        request: { source: { type: 'text', content: `Met ${tag} yesterday, and [PERSONA_${X}] is no tag.`, memoryId, entityAnchors: [tag], epoch } },
        idempotencyKeyDigest: `b${hex32(n)}${hex32(n)}`.slice(0, 64), requestFingerprint: 'f'.repeat(64),
        sealed: sealedFor([tag], { epoch }),
    };
    await enqueueIngestJob(s.db, job, new Date(T0));
    return { ...job, stage: await firstStageOf(s.db, job.jobId) };
}

/** The models' double: the later stages answered as the suites answer them (stageAnswers.ts), the brief's prompts kept. */
function models() {
    const briefs: string[] = [];
    const transport = providerDouble((sent) => {
        if (sent.caller.startsWith(BRIEF_CALLER)) briefs.push(sent.prompt);
        return stageAnswer(sent.caller);
    });
    return { transport, briefs };
}

/** The vectors' double: every text embedded, each request of a first stage's passages kept, `onPassages` run once it has come and before it is answered. */
function vectors(onPassages: (request: number) => Promise<void> | void = () => {}) {
    const passages: string[][] = [];
    const base = embeddingDouble();
    const transport: EmbeddingTransport = {
        async embeddings(request: EmbeddingsRequest, options: EmbeddingCallOptions) {
            if (options.caller.startsWith('PassageEmbedding_')) {
                passages.push([...request.input]);
                await onPassages(passages.length);
            }
            return base.embeddings(request, options);
        },
    };
    return { transport, passages };
}

/** A worker on its own client: its endings told to the suite; its masker the stages' (stagesMasker) unless given. */
async function worker(t: TestContext, options: Partial<IngestWorkerOptions> = {}) {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const database = connectDatabase(url.toString(), { max: 4 });
    const endings: JobEnded[] = [];
    const told: Array<() => void> = [];
    const timers: Array<() => void> = [];
    const lines: Array<Record<string, unknown>> = [];
    const w = createIngestWorker({ changeOwners: TEST_CHANGE_OWNERS,
        database,
        masker: stagesMasker(),
        models: { transport: models().transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST },
        embeddings: { transport: embeddingDouble(), embeddingModelName: 'text-embedding-3-large' },
        now: () => T0,
        timer: (_ms, fire) => { timers.push(fire); return () => {}; },
        logger: createCoreLogger({ sink: { write: (text: string) => { lines.push(JSON.parse(text) as Record<string, unknown>); } }, now: () => T0 }),
        onEnded: (ended) => { endings.push(ended); for (const resolve of told.splice(0)) resolve(); },
        ...options,
    });
    t.after(async () => {
        let closed = false;
        const closing = w.close({ drainMs: 1 }).finally(() => { closed = true; });
        for (let tick = 0; !closed && tick < 400; tick++) {
            for (const fire of timers.splice(0)) fire();
            await new Promise((resolve) => setTimeout(resolve, 5));
        }
        await database.close();
        await closing;
    });
    await w.start();
    return {
        endings, lines,
        ended: async (n: number) => {
            while (endings.length < n) {
                if (t.signal.aborted) throw new Error(`the test ran out of time waiting for ${n} endings`);
                await new Promise<void>((resolve) => { told.push(resolve); t.signal.addEventListener('abort', () => resolve(), { once: true }); });
            }
        },
    };
}

/** A worker's masker that reseals, its derived maskings handed back as sent: the reseal's calls kept. */
function resealing() {
    const reseal = resealingMasker();
    return { calls: reseal.calls, epochReseal: reseal.epochReseal, derivedMask: derivedMaskAsSent().derivedMask, ...UNBOUNDED_PLACES };
}

const passagesOf = (p: Project) => s.sql<Array<{ text: string; tags: string[]; tier3_ns: string }>>`
    SELECT text, tags, tier3_ns FROM core.passages WHERE project_id = ${p.projectId} ORDER BY ordinal`;
const blobsOf = async (p: Project) => ({
    pieces: (await s.sql<Array<{ ciphertext: Buffer }>>`SELECT ciphertext FROM core.family_tier3_dictionaries WHERE project_id = ${p.projectId}`).map((row) => blobEpochOf(row.ciphertext)),
    values: (await s.sql<Array<{ ciphertext: Buffer }>>`SELECT ciphertext FROM core.entity_values WHERE project_id = ${p.projectId}`).map((row) => blobEpochOf(row.ciphertext)),
});
const finishedOf = async (jobId: string) => (await s.sql<Array<{ state: string; outcome: unknown; request: unknown; type_map: unknown; tier3_ns: unknown; sealed: unknown }>>`
    SELECT state, outcome, request, type_map, tier3_ns, sealed FROM core.ingest_jobs WHERE job_id = ${jobId}`)[0]!;
const emptyQueue = () => s.sql`DELETE FROM core.ingest_jobs`;

// ------------------------------------------------------------------------------------------------ the map, before the cut

test('the map is applied before the first stage cuts the page: the vectors\' double and the later stages\' model receive the winning type, on real tags alone, and the passage holds it', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const embedded = vectors();
    const m = models();
    const job = await jobOf(p, { proposed: 'PERSON', winner: 'ORGANIZATION' });
    const w = await worker(t, { models: { transport: m.transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST }, embeddings: { transport: embedded.transport, embeddingModelName: 'text-embedding-3-large' } });
    await w.ended(3);
    assert.deepEqual(w.endings.map((ended) => ended.state), ['succeeded', 'succeeded', 'succeeded'], JSON.stringify(w.endings));
    const winner = `[ORGANIZATION_${X}]`;
    const sent = JSON.stringify(embedded.passages);
    assert.ok(embedded.passages.length === 1 && sent.includes(winner) && !sent.includes(`[PERSON_${X}]`), `the passage's vector's text holds the winner: ${sent.slice(0, 300)}`);
    assert.ok(m.briefs.length === 1 && m.briefs[0]!.includes(winner) && !m.briefs[0]!.includes(`[PERSON_${X}]`), 'the brief\'s model read the winner');
    const [passage] = await passagesOf(p);
    assert.deepEqual([passage!.tags, passage!.text.includes(winner)], [[winner], true]);
    assert.ok(passage!.text.includes(`[PERSONA_${X}]`), 'a text that is no tag of the grammar left as it is');
    assert.deepEqual([(await finishedOf(job.jobId)).state, (await finishedOf(job.stage)).state], ['succeeded', 'succeeded']);
});

// ------------------------------------------------------------------------------------------------ GB002

test('a correction while the first stage runs is GB002, not terminal: the map read again, the page cut again under the new type and its vectors asked again, the stage written in its one attempt', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const embedded = vectors(async (request) => {
        if (request === 1) await s.sql`UPDATE core.entity_identity SET entity_type = 'ORGANIZATION', type_version = 2 WHERE project_id = ${p.projectId} AND entity_id = ${X}`;
    });
    const job = await jobOf(p);
    const w = await worker(t, { embeddings: { transport: embedded.transport, embeddingModelName: 'text-embedding-3-large' } });
    await w.ended(1);
    assert.deepEqual(w.endings[0], { jobId: job.stage, attempt: 1, state: 'succeeded', outcome: { written: 1 } }, 'in one attempt of the queue');
    assert.equal(embedded.passages.length, 2, 'the page cut again, under the new type');
    assert.ok(embedded.passages[0]![0]!.includes(`[PERSON_${X}]`) && embedded.passages[1]![0]!.includes(`[ORGANIZATION_${X}]`));
    assert.deepEqual((await passagesOf(p))[0]!.tags, [`[ORGANIZATION_${X}]`]);
});

test('the type changing at every cut, the map read again at each of the stage\'s restarts and still not the registry\'s: the attempt\'s failure, which the queue tries again, never a refusal that lasts, nothing written', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const types = ['ORGANIZATION', 'LOCATION', 'PERSON'];
    let moved = 0;
    const embedded = vectors(async () => {
        await s.sql`UPDATE core.entity_identity SET entity_type = ${types[moved++ % types.length]!}, type_version = type_version + 1 WHERE project_id = ${p.projectId} AND entity_id = ${X}`;
    });
    const job = await jobOf(p);
    const w = await worker(t, { embeddings: { transport: embedded.transport, embeddingModelName: 'text-embedding-3-large' } });
    await w.ended(1);
    assert.deepEqual(w.endings, [{ jobId: job.stage, attempt: 1, state: 'retried', outcome: { failure: 'StageKeptMoving' } }]);
    assert.equal(embedded.passages.length, 3, 'the first cut, and one at each restart: the stage\'s restarts bounded');
    assert.equal((await passagesOf(p)).length, 0);
    assert.equal((await finishedOf(job.jobId)).state, 'held', 'the page held for the stage\'s next attempt');
});

// ------------------------------------------------------------------------------------------------ the revocation, closed at the commit

test('a rotation at the first commit and while its reseal is on its way, a correction while the second is: the first stage\'s restarts bounded in its attempt whatever moved -- two reseals and a correction --, then the attempt\'s failure, which the queue tries again, nothing written', WAITS, async (t) => {
    await emptyQueue();
    const p = await project(0);
    const job = await jobOf(p);
    let epoch = 0;
    const rotate = async () => { await rotatedByHand(s.sql, p.projectId, p.clusterId, epoch, epoch + 1); epoch += 1; };
    const correct = () => s.sql`UPDATE core.entity_identity SET entity_type = 'ORGANIZATION', type_version = type_version + 1 WHERE project_id = ${p.projectId} AND entity_id = ${X}`;
    const embedded = vectors(async () => { await rotate(); });
    const real = resealingMasker();
    let reseals = 0;
    // Under each reseal, the commit that follows: stale again on the first, a correction on the second.
    const masker = { ...derivedMaskAsSent(), epochReseal: async (request: Parameters<typeof real.epochReseal>[0]) => {
        reseals += 1;
        const answer = await real.epochReseal(request);
        if (reseals === 1) await rotate(); else await correct();
        return answer;
    } };
    const w = await worker(t, { masker, embeddings: { transport: embedded.transport, embeddingModelName: 'text-embedding-3-large' } });
    await w.ended(1);
    assert.equal(reseals, 2, 'a reseal at each commit refused for its epoch, and the third commit refused for the correction: three restarts in the attempt');
    assert.equal(embedded.passages.length, 1, 'its vectors asked once: no restart asks for a vector of a text it has one of');
    assert.deepEqual(w.endings, [{ jobId: job.stage, attempt: 1, state: 'retried', outcome: { failure: 'StageKeptMoving' } }]);
    assert.equal((await passagesOf(p)).length, 0);
});

test('a reseal that does not answer the same columns but the epoch is the attempt\'s failure, and nothing of it is written: a masker that loses a value never has a stage succeed without it', WAITS, async (t) => {
    await emptyQueue();
    const p = await project(0);
    await jobOf(p);
    await rotatedByHand(s.sql, p.projectId, p.clusterId, 0, 1);
    const blob = Buffer.from(blobUnder(1)).toString('base64url');
    for (const [name, answer] of [['a value lost', { epoch: 1, dictionary: [blob], values: [] }], ['another epoch', { epoch: 0, dictionary: [blob], values: [{ id: X, blob }] }], ['a piece lost', { epoch: 1, dictionary: [], values: [{ id: X, blob }] }], ['another identity', { epoch: 1, dictionary: [blob], values: [{ id: 'f'.repeat(16), blob }] }]] as const) {
        await t.test(name, WAITS, async (sub) => {
            await s.sql`UPDATE core.ingest_jobs SET state = 'queued', attempts = 0, lease_id = NULL, lease_expires_at = NULL, available_at = ${new Date(T0).toISOString()}::timestamptz
                        WHERE project_id = ${p.projectId} AND kind = 'stage'`;
            const w = await worker(sub, { masker: { ...derivedMaskAsSent(), epochReseal: async () => answer as never } });
            await w.ended(1);
            assert.deepEqual(w.endings.map((ending) => [ending.state, (ending.outcome as { failure?: string }).failure]), [['retried', 'MaskerUnavailable']]);
            assert.equal((await passagesOf(p)).length, 0);
        });
    }
});

// @lesson -- red with the passages' vectors asked again when the first stage reads its source and composes again after a reseal: a
// rotation pays every vector of the version twice, though a passage's tags, text and vector depend on no epoch.
test('a rotation after the write was received: the stage\'s commit refuses, epoch.reseal from the retired wrap to the current, the stage writes under the new epoch; its vectors not asked again', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const job = await jobOf(p);
    await rotatedByHand(s.sql, p.projectId, p.clusterId, 0, 1);
    const embedded = vectors();
    const masker = resealing();
    const w = await worker(t, { masker, embeddings: { transport: embedded.transport, embeddingModelName: 'text-embedding-3-large' } });
    await w.ended(3);
    assert.deepEqual(w.endings[0], { jobId: job.stage, attempt: 1, state: 'succeeded', outcome: { written: 1 } });
    assert.equal(embedded.passages.length, 1, 'no vector asked again: tags, text and vectors do not depend on the epoch');
    assert.equal(masker.calls.length, 1);
    const [call] = masker.calls;
    assert.deepEqual([call!.workspace, call!.space, call!.family, call!.namespace, call!.currentEpoch], [p.projectId, p.clusterId, job.memoryId, job.sealed.namespace, 1]);
    assert.deepEqual([call!.from.map((w) => [w.purpose, w.counter]), call!.to.map((w) => [w.purpose, w.counter])], [[[4, 0]], [[2, 1]]], 'from the retired wrap, to the current one');
    const blobs = await blobsOf(p);
    assert.deepEqual([[...new Set(blobs.pieces)], blobs.values], [[1], [1]], 'under the new epoch, in the header of every blob: the page\'s, and the later stages\' derived writes\'');
});

test('past a byte: a write at an epoch of 300, the Space at 301, resealed and written', WAITS, async (t) => {
    await emptyQueue();
    const p = await project(300);
    const job = await jobOf(p, { epoch: 300 });
    await rotatedByHand(s.sql, p.projectId, p.clusterId, 300, 301);
    const w = await worker(t, { masker: resealing() });
    await w.ended(3);
    assert.deepEqual(w.endings[0], { jobId: job.stage, attempt: 1, state: 'succeeded', outcome: { written: 1 } });
    const blobs = await blobsOf(p);
    assert.deepEqual([[...new Set(blobs.pieces)], blobs.values], [[301], [301]]);
});

test('past a byte: the Space rotating again while each reseal is on its way, the stage\'s restarts bounded, three reseals, then the attempt\'s failure, which the queue tries again; nothing written', WAITS, async (t) => {
    await emptyQueue();
    const p = await project(300);
    const job = await jobOf(p, { epoch: 300 });
    let epoch = 300;
    const rotate = async () => { await rotatedByHand(s.sql, p.projectId, p.clusterId, epoch, epoch + 1); epoch += 1; };
    await rotate();
    // The Space rotates again while each reseal is on its way: every commit finds an epoch past its ciphertexts'.
    const calls: number[] = [];
    const real = resealingMasker();
    const masker = { ...derivedMaskAsSent(), epochReseal: async (request: Parameters<typeof real.epochReseal>[0]) => {
        calls.push(request.currentEpoch);
        const answer = await real.epochReseal(request);
        await rotate();
        return answer;
    } };
    const w = await worker(t, { masker });
    await w.ended(1);
    assert.deepEqual(calls, [301, 302, 303], 'a reseal at each of the stage\'s commits, past a byte');
    assert.deepEqual(w.endings, [{ jobId: job.stage, attempt: 1, state: 'retried', outcome: { failure: 'StageKeptMoving' } }]);
    assert.equal((await passagesOf(p)).length, 0);
    const row = await finishedOf(job.stage);
    assert.deepEqual([row.state, row.outcome], ['queued', null], 'tried again by the queue');
    const line = w.lines.find((one) => one.message === 'job_attempt_ended');
    assert.deepEqual([line?.jobId, line?.state], [job.stage, 'retried'], 'the attempt\'s line, its job\'s');
});

test('a reseal with no wrap to go to is the attempt\'s failure, never a blob under the wrong epoch', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const job = await jobOf(p);
    await s.sql`UPDATE core.clusters SET current_epoch = 1 WHERE project_id = ${p.projectId} AND cluster_id = ${p.clusterId}`;
    const masker = resealing();
    const w = await worker(t, { masker });
    await w.ended(1);
    assert.deepEqual(w.endings, [{ jobId: job.stage, attempt: 1, state: 'retried', outcome: { failure: 'ResealWrapsMissing' } }]);
    assert.equal(masker.calls.length, 0);
    assert.equal((await passagesOf(p)).length, 0);
});

test('a masker that answers under another epoch than the current is caught by the commit: its epoch is read off the blobs, and the stage writes nothing under it', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const job = await jobOf(p);
    await rotatedByHand(s.sql, p.projectId, p.clusterId, 0, 1);
    // The answer says 1 and its blobs are under 0: the comparison is of what is written.
    let reseals = 0;
    const lying = { ...derivedMaskAsSent(), epochReseal: async () => {
        reseals += 1;
        return { epoch: 1, dictionary: [Buffer.from(blobUnder(0)).toString('base64url')], values: [{ id: X, blob: Buffer.from(blobUnder(0)).toString('base64url') }] };
    } };
    const w = await worker(t, { masker: lying });
    await w.ended(1);
    assert.deepEqual(w.endings, [{ jobId: job.stage, attempt: 1, state: 'retried', outcome: { failure: 'StageKeptMoving' } }]);
    assert.equal(reseals, 3, 'every commit refused for the epoch its blobs say');
    assert.deepEqual([(await passagesOf(p)).length, (await blobsOf(p)).pieces], [0, []]);
});

// ------------------------------------------------------------------------------------------------ what a finished page keeps

// @lesson -- red with the pages the first stage takes ended with the passages each holds and nothing of what the masker counted: the
// values past 1,024 bytes it redacted, which a page's outcome tells its client, are told to no one.
test('a page counts what the masker redacted, a key\'s as a subject\'s: its outcome as its version\'s first stage ends it', WAITS, async (t) => {
    await s.sql`DELETE FROM core.ingest_jobs`;
    const p = await project(0);
    const keys = apiKeyWorld(s);
    const appId = await keys.app(p.projectId);
    const key = await keys.key({ projectId: p.projectId, appId, heldBy: p.owner, spaceIds: [p.clusterId], operations: ['ingest'], createdAt: new Date(T0 - 1_000) });
    const tag = `[PERSON_${X}]`;
    const n = ++counter;
    const sealed = () => sealedFor([tag], { epoch: 0, redactedLarge: 1 });
    const requestOf = (memoryId: string) => ({ source: { type: 'text', content: `Met ${tag}.`, memoryId, entityAnchors: [tag], epoch: 0 } });
    const [ofSubject, ofKey] = [hex32(n + 900), hex32(n + 901)];
    await enqueueIngestJob(s.db, { jobId: `job_${ofSubject}`, projectId: p.projectId, clusterId: p.clusterId, memoryId: ofSubject, subject: p.owner, projectIncarnationId: p.incarnationId,
        request: requestOf(ofSubject), idempotencyKeyDigest: `a${hex32(n)}${hex32(n)}`.slice(0, 64), requestFingerprint: 'f'.repeat(64), sealed: sealed() }, new Date(T0));
    const named = await enqueueIngestJobUnderApiKey(s.db, { jobId: `job_${ofKey}`, projectId: p.projectId, clusterId: p.clusterId, memoryId: ofKey, projectIncarnationId: p.incarnationId,
        request: requestOf(ofKey), idempotencyKeyDigest: `d${hex32(n)}${hex32(n)}`.slice(0, 64), requestFingerprint: 'f'.repeat(64), sealed: sealed(), appId, owner: { kind: 'app', id: appId } } as never, key.proof(T0), new Date(T0));
    assert.ok(named?.enqueued);
    const w = await worker(t);
    await w.ended(6);
    assert.deepEqual(w.endings.map((ended) => ended.state), Array.from({ length: 6 }, () => 'succeeded'), JSON.stringify(w.endings));
    const jobs = await s.sql<Array<{ actor_kind: string; state: string; outcome: unknown }>>`SELECT actor_kind, state, outcome FROM core.ingest_jobs WHERE job_id = ANY(${[`job_${ofSubject}`, `job_${ofKey}`]}) ORDER BY actor_kind`;
    assert.deepEqual(jobs.map((job) => [job.actor_kind, job.state, job.outcome]), [
        ['api_key', 'succeeded', { written: 1, redactedLarge: 1 }],
        ['subject', 'succeeded', { written: 1, redactedLarge: 1 }],
    ]);
});

test('a finished page keeps none of what was sealed: its request, its map, its namespace\'s name and its blobs NULL; the passage and the dictionary hold them', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const job = await jobOf(p);
    const w = await worker(t);
    await w.ended(3);
    const row = await finishedOf(job.jobId);
    assert.deepEqual([row.state, row.request, row.type_map, row.tier3_ns, row.sealed], ['succeeded', null, null, null, null]);
    assert.equal((await passagesOf(p))[0]!.tier3_ns, job.sealed.namespace);
    const [{ n }] = await s.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.family_tier3_dictionaries WHERE project_id = ${p.projectId} AND ns = ${job.sealed.namespace}`;
    assert.equal(n, 1, 'the page\'s dictionary, saved by its stage');
});
