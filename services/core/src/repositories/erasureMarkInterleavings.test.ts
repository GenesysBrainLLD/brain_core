// The writers under the project's erasure mark, interleaved at random (erasureMarkWriters.test.ts holds each order alone): in each run, a
// project of its own, two Spaces and a few documents, erased before or at its first erasure; pages masked under the mark read before
// their masking and sent through the route's statement, an erasure of her, and two workers running the stages, each step after a random
// yield of a few milliseconds, on the product's client. The erasure's masker double, called in its transaction once the mark has moved
// and while it holds it, for a type changed since it read ahead (catalogChanged), reads what of hers stands then, on another connection:
// whatever of hers a writer older than the erasure leaves past it is the run's red. Then the queue is drained. @lesson -- in no run is a
// row of hers left by a writer older than the erasure, a deadlock left unretried or a page lost; the counts of what the runs met are the
// suite's diagnostics. Needs a server.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { inClientForm } from '../../../../packages/masker-wire/src/index.ts';
import { BASE_VOCABULARY } from '../catalog/typeContract.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { runStageThree } from '../ingest/document/stageThree.ts';
import { runStageTwo } from '../ingest/document/stageTwo.ts';
import { recordTypes } from '../schema/index.ts';
import { finishFirstStage, stagedJob } from './documentStages.ts';
import { TEST_CHANGE_OWNERS } from './testing/changeOwners.ts';
import { claimIngestJobsCounting, finishIngestJob, type ClaimedStageJob, type IngestJobFinishUnhonoured } from './ingestJobs.ts';
import { enqueueMaskedIngest, MaskedEnqueueFailure, type MaskedEnqueue } from './maskedIngest.ts';
import { isTransientStatementFailure } from './statementFailures.ts';
import { erasePerson, type ClearFormsRewrite } from './storeErasure.ts';
import { receiptTicketOf, sealedFor } from './testing/maskedJob.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { searchWorld } from './testing/searchWorld.ts';
import { AT, LEASE, catalogChanged, embedder, firstPorts, laterDoubles, laterPorts, stageWorld, type LaterDoubles, type StageWorld } from './testing/stageWorld.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

/** The runs, each its own seed. */
const RUNS = 240;
const SEED = 0x22051;
const BOUND = { timeout: 340_000 };

/** Hers: the identity her documents name before a run, each page's own besides; his; nobody's. A key of hers, so that the erasure asks the masker. */
const HER = `[PERSON_${'a1'.repeat(8)}]`;
const HIM = `[PERSON_${'b2'.repeat(8)}]`;
const NOBODY = `[PERSON_${'d4'.repeat(8)}]`;
const HER_KEY = `ek1_${'e5'.repeat(16)}`;

/** A seeded generator, mulberry32: a run is told by its seed. */
function random(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let x = Math.imul(a ^ (a >>> 15), 1 | a);
        x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
        return ((x ^ (x >>> 14)) >>> 0) / 4_294_967_296;
    };
}
const hexOf = (next: () => number, chars: number) => Array.from({ length: chars }, () => Math.floor(next() * 16).toString(16)).join('');
const yieldFor = (next: () => number) => new Promise<void>((resolve) => setTimeout(resolve, Math.floor(next() * 4)));

/** What the runs met, summed: the suite's diagnostics. */
const met = { erasedBefore: 0, firstErasure: 0, pages: 0, stale: 0, claimedBefore: 0, retried40001: 0, retried40P01: 0, erasuresTriedAgain: 0, stages: 0, stagesTriedAgain: 0, sessionsLeft: 0 };

/** The project's mark as the route's first statement reads it, before the masking, in the row its project was made with. */
const markNow = async (w: StageWorld) => Number((await s.sql<{ mark: string }[]>`SELECT mark FROM core.erasure_marks WHERE project_id = ${w.projectId}`)[0]!.mark);

/** A page sent alone of `doc`, in its Space, naming `tags`, masked under `mark`. */
async function pageOf(w: StageWorld, doc: { readonly sourceDoc: string; readonly clusterId: string }, tags: readonly string[], mark: number, id: string): Promise<MaskedEnqueue> {
    const memoryId = inClientForm(id);
    return {
        writing: { speaker: 'person', source: 'document', host: null }, jobId: `job_${id}`, projectId: w.projectId, clusterId: doc.clusterId, memoryId, actor: { kind: 'subject', subject: w.writer },
        idempotencyKeyDigest: id + id, projectIncarnationId: w.incarnation, at: AT, sealed: sealedFor(tags), erasureMark: mark, registryGeneration: 0, receiptTicket: await receiptTicketOf(s.db),
        request: { source: { type: 'text', content: `TEST A page that names ${tags.join(' and ')}.`, memoryId, entityAnchors: [...tags],
            pageMetadata: { sourceDoc: doc.sourceDoc, pageNumber: 1, docType: 'pdf' } } },
        page: { sourceDoc: doc.sourceDoc, pageNumber: 1, version: null, closes: null },
    };
}

/**
 * A stage's job run to its end on the suite's client, as the worker ends it (ingestWorker.ts): refused under its lease, a first stage's
 * pages it leaves with it, any other end its transaction's; tried again where it failed for a conflict, as the queue tries a job again.
 */
async function runStage(w: StageWorld, doubles: LaterDoubles, job: ClaimedStageJob): Promise<void> {
    const staged = stagedJob(job, TEST_CHANGE_OWNERS);
    for (let attempt = 1; ; attempt++) {
        try {
            const outcome = job.stage === 1 ? await runStageOne(firstPorts(w, s.db, doubles.embed), staged)
                : job.stage === 2 ? await runStageTwo(laterPorts(w, s.db, doubles), staged) : await runStageThree(laterPorts(w, s.db, doubles), staged);
            if (outcome.kind === 'refused') {
                const end = { state: 'refused', outcome: outcome.outcome } as IngestJobFinishUnhonoured;
                assert.ok(job.stage === 1 ? await finishFirstStage(s.db, job, end, AT) : await finishIngestJob(s.db, job, end, AT), 'the refused job ended under its lease');
            }
            met.stages += 1;
            return;
        } catch (error) {
            const code = (error as { code?: unknown }).code;
            if (typeof code !== 'string' || !isTransientStatementFailure(code) || attempt >= 5) throw error;
            met.stagesTriedAgain += 1;
        }
    }
}

/** One run, by its seed: what it found of hers past the erasure, else nothing. */
async function run(t: TestContext, seed: number): Promise<void> {
    const next = random(seed);
    const w = await stageWorld(s);
    await searchWorld(s).space(w.projectId, 'other');
    await searchWorld(s).member(w.projectId, 'other', w.writer);
    await s.db.insert(recordTypes).values(BASE_VOCABULARY.map((type) => ({ ...type, projectId: w.projectId })));
    const doubles = laterDoubles([HER, HIM]);
    const docs = Array.from({ length: 2 + Math.floor(next() * 2) }, (_, i) => ({ sourceDoc: `pdf_${hexOf(next, 16)}`, clusterId: i % 2 === 0 ? w.clusterId : 'other' }));
    const erasedBefore = next() < 0.5;
    met[erasedBefore ? 'erasedBefore' : 'firstErasure'] += 1;
    if (erasedBefore) {
        // An erasure before the run, and her first document staged: one the erasure locks. Else the run's erasure is the project's first.
        assert.equal((await erasePerson(s.db, { projectId: w.projectId, tags: [NOBODY], erasureKeys: [], pieceKeys: [] }, async () => [])).mark, 1);
        const staged = await pageOf(w, docs[0]!, [HER, HIM], 1, hexOf(next, 32));
        assert.ok((await enqueueMaskedIngest(s.db, staged)).ok);
        const [first] = (await claimIngestJobsCounting(s.db, AT, 1, LEASE)).jobs;
        await runStage(w, doubles, first!);
    }
    // The pages before the erasure, each naming an identity of hers of its own: what the erasure erases.
    const before = Array.from({ length: 2 + Math.floor(next() * 3) }, () => ({ doc: docs[Math.floor(next() * docs.length)]!, her: `[PERSON_${hexOf(next, 16)}]`, delay: next() }));
    const beforeIds = before.map((page) => page.her.slice('[PERSON_'.length, -1));
    const stand = { registry: new Set<string>(), sessions: new Set<string>() };
    // The masker the erasure asks once it has moved the mark: what of hers stands then, read on another connection, the last attempt's.
    const masker: ClearFormsRewrite = async (texts) => {
        const registry = await s.sql<{ id: string }[]>`SELECT entity_id AS id FROM core.entity_identity WHERE project_id = ${w.projectId} AND entity_id = ANY(${beforeIds})`;
        const sessions = await s.sql<{ at: string }[]>`SELECT d.document_id || ' ' || x.id AS at FROM core.documents d, pg_catalog.unnest(d.session_known) AS x(id)
            WHERE d.project_id = ${w.projectId} AND x.id = ANY(${beforeIds})`;
        stand.registry = new Set(registry.map((r) => r.id));
        stand.sessions = new Set(sessions.map((r) => r.at));
        return texts.map(({ text }) => ({ text, pieceKeys: [], entries: [] }));
    };
    const sent: string[] = [];
    /** A page as a client sends it: masked under the mark read before its masking, sent again, masked anew, where its write may be tried again. */
    const send = async (page: { readonly doc: { readonly sourceDoc: string; readonly clusterId: string }; readonly her: string; readonly delay: number }) => {
        let tags = [page.her, HIM];
        for (let attempt = 1; ; attempt++) {
            const mark = await markNow(w);
            await yieldFor(next);
            const input = await pageOf(w, page.doc, tags, mark, hexOf(next, 32));
            try {
                const answer = await enqueueMaskedIngest(s.db, input);
                assert.ok(answer.ok, JSON.stringify(answer));
                sent.push(input.jobId);
                met.pages += 1;
                if (!answer.named.enqueued) throw new Error('a page taken for another');
                return;
            } catch (error) {
                if (!(error instanceof MaskedEnqueueFailure) || error.code === null || !isTransientStatementFailure(error.code) || attempt >= 5) throw error;
                if (error.code === '40001') met.retried40001 += 1;
                if (error.code === '40P01') met.retried40P01 += 1;
                // Masked anew after an erasure: her name another identity, the masker's registry no longer holding hers.
                tags = [`[PERSON_${hexOf(next, 16)}]`, HIM];
            }
        }
    };
    const erasure = (async () => {
        await yieldFor(next);
        await yieldFor(next);
        const report = await erasePerson(catalogChanged(s, w.projectId), { projectId: w.projectId, tags: [HER, ...before.map((page) => page.her)], erasureKeys: [HER_KEY], pieceKeys: [] }, masker);
        if (report.attempts > 1) met.erasuresTriedAgain += 1;
        return report;
    })();
    let done = false;
    const worker = async () => {
        while (!done) {
            const jobs = (await claimIngestJobsCounting(s.db, AT, 1, LEASE)).jobs;
            if (jobs.length === 0) { await yieldFor(next); continue; }
            await yieldFor(next);
            await runStage(w, doubles, jobs[0]!);
        }
    };
    const workers = [worker(), worker()];
    // A Space's row held a few milliseconds, as a rotation's update holds it: a statement of that Space waits on it, past an erasure.
    const rotation = (async () => {
        await yieldFor(next);
        const space = docs[Math.floor(next() * docs.length)]!.clusterId;
        const pause = 1 + Math.floor(next() * 12);
        await s.sql.begin(async (q) => {
            await q`SELECT 1 FROM core.clusters WHERE project_id = ${w.projectId} AND cluster_id = ${space} FOR NO KEY UPDATE`;
            await new Promise((resolve) => setTimeout(resolve, pause));
        });
    })();
    const pages = before.map(async (page) => { if (page.delay < 0.5) await yieldFor(next); await send(page); });
    await Promise.all([erasure, rotation, ...pages]);
    // A page after the erasure, masked under the mark it left: claimed as any.
    await send({ doc: docs[0]!, her: `[PERSON_${hexOf(next, 16)}]`, delay: 0 });
    done = true;
    await Promise.all(workers);
    for (let jobs = (await claimIngestJobsCounting(s.db, AT, 4, LEASE)).jobs; jobs.length > 0; jobs = (await claimIngestJobsCounting(s.db, AT, 4, LEASE)).jobs) {
        for (const job of jobs) await runStage(w, doubles, job);
    }
    const why = `run ${seed}`;
    // No row of hers a writer older than the erasure left past it: her identities and her session's names as they stood once the mark
    // moved, or none; and none of the other stores naming her.
    const registry = (await s.sql<{ id: string }[]>`SELECT entity_id AS id FROM core.entity_identity WHERE project_id = ${w.projectId} AND entity_id = ANY(${beforeIds})`).map((r) => r.id);
    assert.deepEqual(registry.filter((id) => !stand.registry.has(id)), [], `${why}: an identity of hers claimed past the erasure`);
    const sessions = (await s.sql<{ at: string }[]>`SELECT d.document_id || ' ' || x.id AS at FROM core.documents d, pg_catalog.unnest(d.session_known) AS x(id)
        WHERE d.project_id = ${w.projectId} AND x.id = ANY(${beforeIds})`).map((r) => r.at);
    assert.deepEqual(sessions.filter((at) => !stand.sessions.has(at)), [], `${why}: a name of hers merged into a session past the erasure`);
    met.sessionsLeft += sessions.length;
    const herText = beforeIds.join('|');
    const stores = await s.sql<{ store: string; n: number }[]>`SELECT * FROM (
        SELECT 'passages' AS store, count(*)::int AS n FROM core.passages x WHERE x.project_id = ${w.projectId} AND x::text ~ ${herText}
        UNION ALL SELECT 'table_lines', count(*)::int FROM core.table_lines x WHERE x.project_id = ${w.projectId} AND x::text ~ ${herText}
        UNION ALL SELECT 'written_as_one', count(*)::int FROM core.written_as_one x WHERE x.project_id = ${w.projectId} AND x::text ~ ${herText}
        UNION ALL SELECT 'memories', count(*)::int FROM core.memories x WHERE x.project_id = ${w.projectId} AND x::text ~ ${herText}
        UNION ALL SELECT 'record_participants', count(*)::int FROM core.record_participants x WHERE x.project_id = ${w.projectId} AND x::text ~ ${herText}
        UNION ALL SELECT 'vocabulary_units', count(*)::int FROM core.vocabulary_units x WHERE x.project_id = ${w.projectId} AND x::text ~ ${herText}
        UNION ALL SELECT 'documents', count(*)::int FROM core.documents x WHERE x.project_id = ${w.projectId}
            AND (x.tags::text || coalesce(x.brief::text, '') || x.personal_tags::text || coalesce(x.value_subjects::text, '')) ~ ${herText}
        UNION ALL SELECT 'ingest_jobs', count(*)::int FROM core.ingest_jobs x WHERE x.project_id = ${w.projectId}
            AND (coalesce(x.request::text, '') || coalesce(x.type_map::text, '')) ~ ${herText}) AS found WHERE n > 0`;
    assert.deepEqual([...stores], [], `${why}: a store naming her past the erasure`);
    // No page lost: each the client sent ended -- taken, or refused --, and nothing is left to run.
    const ends = await s.sql<{ job_id: string; state: string }[]>`SELECT job_id, state FROM core.ingest_jobs WHERE job_id = ANY(${sent})`;
    assert.equal(ends.length, sent.length, `${why}: a page's job gone`);
    assert.deepEqual([...ends].filter((job) => !['succeeded', 'refused'].includes(job.state)), [], `${why}: a page not ended`);
    const left = await s.sql`SELECT job_id, kind, state FROM core.ingest_jobs WHERE project_id = ${w.projectId} AND state IN ('held', 'queued', 'running')`;
    assert.deepEqual([...left], [], `${why}: a job left to run`);
    met.stale += (await s.sql`SELECT 1 FROM core.ingest_jobs WHERE job_id = ANY(${sent}) AND outcome ->> 'reason' = 'masked_before_an_erasure'`).length;
    met.claimedBefore += stand.registry.size;
    t.signal.throwIfAborted();
}

test(`${RUNS} runs of pages, stages and an erasure of her, interleaved at random: no row of hers left by a writer older than the erasure, no deadlock left unretried, no page lost`, BOUND, async (t) => {
    const deadlocks = async () => Number((await s.sql<{ n: string }[]>`SELECT deadlocks AS n FROM pg_catalog.pg_stat_database WHERE datname = ${s.name}`)[0]?.n ?? 0);
    const before = await deadlocks();
    for (let i = 0; i < RUNS; i++) await run(t, SEED + i);
    t.diagnostic(`what the runs met: ${JSON.stringify({ ...met, deadlocksTheServerBroke: await deadlocks() - before })}`);
    assert.ok(met.erasedBefore > 0 && met.firstErasure > 0 && met.stale > 0,
        `projects erased before and projects at their first erasure run, pages masked before an erasure met: ${JSON.stringify(met)}`);
});
