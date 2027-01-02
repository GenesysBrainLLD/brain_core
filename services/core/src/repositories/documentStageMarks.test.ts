// The erasure mark and the guard of a document's stages as sequences (documentStages.ts): each order between a stage and an erasure of a
// person, run for real on two connections on a database made from the delivered DDL -- the stage held at its port's call after its read, or
// at its COMMIT by a relay; the erasure on the other (storeErasure.ts, erasePerson) --, for stages 1, 2 and 3 each. Which end a stage's
// transaction came to is read off its client (testing/stageWorld.ts, watched). None of the four altered forms documentStages.test.ts names
// turns a lesson here red: each keeps the mark's hold and its comparison in the transition. @lesson -- a stage rolled back as `marked` is
// told by drizzle's rollback class, never by its name, its parent's (documentStages.ts, isRollback).
//
// The persons are invented, as every value here: she is erased, he stays; an erasure of a person no row names moves the mark alone.
// Waits are provoked and read where the server says them, never slept on. Needs a server, as the other suites here.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { REDACTED } from '../../../../packages/gbtag/src/index.ts';
import { renderRecords } from '../../../../packages/masker-wire/src/index.ts';
import { BASE_VOCABULARY } from '../catalog/typeContract.ts';
import { BRIEF_CALLER } from '../ingest/document/brief.ts';
import { SCHEMA_CALLER } from '../ingest/document/schemaStep.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { runStageThree } from '../ingest/document/stageThree.ts';
import { runStageTwo } from '../ingest/document/stageTwo.ts';
import { INGEST_JOB_ATTEMPTS } from '../schema/ingest-queue.ts';
import { recordTypes } from '../schema/index.ts';
import { endHeldPastHorizon, recoverStages } from './documentStages.ts';
import { claimIngestJobsCounting } from './ingestJobs.ts';
import { ErasureMarkMissing } from './sealedIngestFacts.ts';
import { erasePerson, type ClearFormsRewrite, type PersonErasureReport } from './storeErasure.ts';
import { receiptTicketOf } from './testing/maskedJob.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import {
    AT, LATER, LEASE, WAITS, catalogChanged, claimed, embedder, firstPorts, laterDoubles, laterPorts, lockWaits, markTaken, reachedBy, receive, relayed, stageJob,
    stageWorld, throughStages, watched, type LaterDoubles, type Received, type StageWorld,
} from './testing/stageWorld.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

/** She is erased; he stays; nobody is named by any row. */
const HER = `[PERSON_${'a1'.repeat(8)}]`;
const HIM = `[PERSON_${'b2'.repeat(8)}]`;
const NOBODY = `[PERSON_${'d4'.repeat(8)}]`;
const PERSONS = [HER, HIM];

/** A document of one page: a passage that names her, one that names him, and a table. */
const MINUTES = `TEST Minutes of the meeting, which ${HER} chaired.\n\nTEST ${HIM} kept the record.\n\nItem | Amount\nRent | 1200`;
const CHAIRED = `TEST Minutes of the meeting, which ${HER} chaired.`;

const hex = (bytes: number) => randomBytes(bytes).toString('hex');

/** The masker, which an erasure by tags alone never asks: she is erased by her tag. */
const noMasker: ClearFormsRewrite = async () => { throw new Error('the masker is asked nothing: she is erased by her tag'); };

/** A person erased from the world's project, by her tag. */
const erase = (w: StageWorld, tag: string): Promise<PersonErasureReport> => erasePerson(s.db, { projectId: w.projectId, tags: [tag], erasureKeys: [], pieceKeys: [] }, noMasker);

/** The document's row: its version and stage, the mark its last transition named, the records' mark, its brief as stored. */
async function rowOf(written: Received) {
    const [row] = await s.sql<Array<{ version: number; stage: number; erasure_mark: string[] | null; records_mark: string | null; brief: Record<string, unknown> | null }>>`
        SELECT version, stage, erasure_mark, records_mark, brief FROM core.documents WHERE document_id = ${written.documentId}`;
    return { version: row!.version, stage: row!.stage, mark: row!.erasure_mark?.map(Number) ?? null, recordsMark: row!.records_mark === null ? null : Number(row!.records_mark),
        brief: row!.brief };
}

/** The document's passages: their text, and whether each has its vector. */
async function passagesOf(written: Received) {
    return (await s.sql<Array<{ version: number; text: string; vector: boolean }>>`SELECT p.version, p.text, l.embedding IS NOT NULL AS vector FROM core.passages p
        LEFT JOIN core.passage_lexicon l USING (project_id, document_id, ordinal) WHERE p.document_id = ${written.documentId} ORDER BY p.ordinal`).map((p) => [p.version, p.text, p.vector]);
}

/** The document's records: their statement, the mark each names, and their participants. */
async function recordsOf(written: Received) {
    const records = await s.sql<Array<{ memory_id: string; content: string; erasure_mark: string }>>`SELECT memory_id, content, erasure_mark
        FROM core.memories WHERE document_id = ${written.documentId} ORDER BY memory_id`;
    const out = [];
    for (const r of records) {
        const participants = await s.sql<Array<{ participant: string }>>`SELECT participant FROM core.record_participants WHERE memory_id = ${r.memory_id} ORDER BY ordinal`;
        out.push({ content: r.content, mark: Number(r.erasure_mark), participants: participants.map((p) => p.participant) });
    }
    return out;
}

/** A job's state and outcome. */
async function jobOf(jobId: string) {
    const [row] = await s.sql<Array<{ state: string; outcome: unknown }>>`SELECT state, outcome FROM core.ingest_jobs WHERE job_id = ${jobId}`;
    return { state: row!.state, outcome: row!.outcome };
}

/** The namespaces of the derived writes saved in the project: the briefs' and the records'. */
async function derivedWrites(w: StageWorld) {
    return (await s.sql<Array<{ ns: string }>>`SELECT ns FROM core.tier3_namespaces WHERE project_id = ${w.projectId} AND generating_call IS NOT NULL ORDER BY ns`)
        .map((r) => r.ns);
}

/** Whether any row of the project's stores names her, by her tag: a document's lists or brief, a passage, a record, a participant. */
async function namesHer(w: StageWorld): Promise<string[]> {
    const [row] = await s.sql<Array<{ where: string[] }>>`SELECT ARRAY(
        SELECT 'a document' FROM core.documents WHERE project_id = ${w.projectId} AND (${HER} = ANY (tags) OR brief::text LIKE ${`%${HER}%`})
        UNION ALL SELECT 'a passage' FROM core.passages WHERE project_id = ${w.projectId} AND (${HER} = ANY (tags) OR text LIKE ${`%${HER}%`})
        UNION ALL SELECT 'a record' FROM core.memories WHERE project_id = ${w.projectId} AND (${HER} = ANY (tags) OR content LIKE ${`%${HER}%`})
        UNION ALL SELECT 'a participant' FROM core.record_participants WHERE project_id = ${w.projectId} AND participant = ${HER}) AS "where"`;
    return row!.where;
}

/** A later stage on `db`, as its number says. */
const later = (stage: 2 | 3) => (stage === 2 ? runStageTwo : runStageThree);

/** The calls of a later stage's first purpose: its brief, or its schema step. */
const firstCall = (stage: 2 | 3) => (stage === 2 ? BRIEF_CALLER : SCHEMA_CALLER);

/** A document received and, for a later stage, its stages before it committed: the stage's job, claimed. */
async function upTo(w: StageWorld, stage: 1 | 2 | 3, doubles: LaterDoubles) {
    const written = await receive(s, w, { content: MINUTES });
    const job = stage === 1 ? (await claimed(s, [stageJob(written, 1)]))[0]! : await throughStages(s, w, written, stage, doubles);
    return { written, job };
}

// ------------------------------------------------------------------------------------------------ before the stage's read

// A first stage names the mark it reads and takes the pages the route masked under it, the mark the route read before masking each,
// refusing one masked under an older mark (below): so a first stage that commits under an erasure's mark is one whose pages were masked
// after that erasure. A later stage reads the mark with its source, on one snapshot, and generates its texts from the source as the
// erasure left it. Red with a stage that names its row's own mark (erasure_mark[3]) rather than the one it reads: its transition is refused
// at every try, StageKeptMoving.
for (const stage of [1, 2, 3] as const) {
    test(`stage ${stage}: an erasure committed before the stage's read moves the mark the stage names, and the stage commits under it, from its source as the erasure left it`, WAITS, async (t) => {
        const w = await stageWorld(s);
        const doubles = laterDoubles(PERSONS, t);
        if (stage === 1) {
            assert.equal((await erase(w, HER)).mark, 1, 'the mark moved, no row naming her yet');
            const { written, job } = await upTo(w, 1, doubles);
            assert.deepEqual(await runStageOne(firstPorts(w, s.db, doubles.embed), job), { kind: 'committed', written: 3 });
            assert.deepEqual((await rowOf(written)).mark, [1, 1, 1], 'its transition names the new mark');
            return;
        }
        const { written, job } = await upTo(w, stage, doubles);
        const erased = await erase(w, HER);
        assert.equal(erased.mark, 1);
        assert.deepEqual(await later(stage)(laterPorts(w, s.db, doubles), job), { kind: 'committed', written: 1 });
        const row = await rowOf(written);
        assert.deepEqual([row.mark, row.recordsMark], [[1, stage, 1], stage === 3 ? 1 : null], 'its transition names the new mark, and its records\' mark at stage 3');
        assert.equal(doubles.model.calls.at(-1)!.prompt.includes(HER), false, 'the model read the source as the erasure left it');
        if (stage === 3) assert.deepEqual((await recordsOf(written)).map((r) => r.mark), [1], 'its record names the mark');
        assert.deepEqual(await namesHer(w), [], 'nothing names her');
    });
}

// --------------------------------------------------------------------------------------------- between the stage's read and its transition

// The stage held after its read, an erasure of her committed on the other connection, then the stage let go: its transition names the mark it
// read, which the erasure moved, moves no row, and its transaction rolls back (`marked`). A later stage reads its source again and commits
// under the new mark, nothing of its first try written; a first stage refuses the pages its route masked before the erasure, for the core
// holds no clear text to mask them again (stageOne.ts, nothingNew). Red with the comparison taken out of a later stage's transition, the lock
// kept: it commits what it masked before the erasure; a first stage's pages, which name her, the erasure ends itself.
for (const stage of [1, 2, 3] as const) {
    test(`stage ${stage}: an erasure committed between the stage's read and its transition is refused at the transition, the stage rolled back and read again -- ${stage === 1 ? 'its pages, masked before the erasure, refused' : 'committed under the new mark, nothing of its first try written'}`, WAITS, async (t) => {
        const w = await stageWorld(s);
        const doubles = laterDoubles(PERSONS, t);
        if (stage === 1) {
            const { written, job } = await upTo(w, 1, doubles);
            const client = watched(s.db);
            const embedding = doubles.embed.hold();
            const attempt = runStageOne(firstPorts(w, client.db, doubles.embed), job);
            await reachedBy(embedding.reached, attempt, 'its vectors\' call');
            assert.equal((await erase(w, HER)).mark, 1);
            embedding.release();
            assert.deepEqual(await attempt, { kind: 'refused', outcome: { reason: 'masked_before_an_erasure' } });
            assert.deepEqual(client.ended, ['rolled back', 'committed'], 'the transition refused, then the pages ended');
            assert.deepEqual([(await rowOf(written)).stage, await passagesOf(written)], [0, []], 'nothing written');
            assert.deepEqual(await jobOf(written.jobId), { state: 'refused', outcome: { reason: 'masked_before_an_erasure' } });
            assert.equal(doubles.embed.asked.length, 1, 'the vectors of its first read alone');
            return;
        }
        const { written, job } = await upTo(w, stage, doubles);
        const derivedBefore = await derivedWrites(w);
        const client = watched(s.db);
        const generating = doubles.model.hold(firstCall(stage));
        const attempt = later(stage)(laterPorts(w, client.db, doubles), job);
        await reachedBy(generating.reached, attempt, 'its model\'s first call');
        assert.equal((await erase(w, HER)).mark, 1);
        generating.release();
        assert.deepEqual(await attempt, { kind: 'committed', written: 1 });
        assert.deepEqual(client.ended, ['rolled back', 'committed'], 'the transition refused, then the stage committed');
        const row = await rowOf(written);
        assert.deepEqual([row.mark, row.recordsMark], [[1, stage, 1], stage === 3 ? 1 : null]);
        const prompts = doubles.model.calls.filter((call) => call.caller.startsWith(firstCall(stage))).map((call) => call.prompt.includes(HER));
        assert.deepEqual(prompts.slice(-2), [true, false], 'generated twice: before the erasure from her, after it from the source it left');
        if (stage === 2) assert.equal(row.brief!.title, 'TEST brief 2', 'the brief of the try after the erasure');
        else assert.deepEqual((await recordsOf(written)).map((r) => [r.content, r.mark]), [[`TEST The meeting ${HIM} attended, by the call 2.`, 1]]);
        const saved = (await derivedWrites(w)).filter((ns) => !derivedBefore.includes(ns));
        assert.deepEqual(saved, [doubles.masker.namespaces.at(-1)], 'one derived write saved by the stage, its second try\'s, the last masked');
        assert.deepEqual(await namesHer(w), []);
    });
}

// A first stage of a version that carries a passage of the version before -- its page not sent again --, the stage held after its read,
// an erasure of her committed on the other connection, rewriting that passage: the transition compares the mark it read and moves no
// row; read again, its own page, masked before the erasure, is refused, and the document stays as the erasure left it. @lesson -- red with
// neither the mark compared nor its page read again as it takes it (documentStages.ts, #markHeld, takePages): the stage's commit then meets the
// key of the page's namespace, which the erasure retired, and its attempt fails.
test('stage 1: a passage it would carry from the version before, read before an erasure committed since, is never written back', WAITS, async (t) => {
    const w = await stageWorld(s);
    const sourceDoc = `pdf_${hex(8)}`;
    const v1 = hex(16);
    await receive(s, w, { content: CHAIRED, page: { sourceDoc, number: 1, version: v1, pages: '1-2' } });
    const first = await receive(s, w, { content: `TEST ${HIM} kept the record.`, page: { sourceDoc, number: 2, version: v1, pages: '1-2' } });
    const [one] = await claimed(s, [stageJob(first, 1)]);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), one!), { kind: 'committed', written: 2 });
    // Its page 2 sent alone: version 2, its page 1 version 1's, carried.
    const second = await receive(s, w, { content: `TEST ${HIM} kept the amended record.`, page: { sourceDoc, number: 2 } });
    const [two] = await claimed(s, [stageJob(second, 1), stageJob(first, 2)]);
    const vectors = embedder(t);
    const embedding = vectors.hold();
    const attempt = runStageOne(firstPorts(w, s.db, vectors), two!);
    await reachedBy(embedding.reached, attempt, 'its vectors\' call, after its read');
    assert.equal((await erase(w, HER)).mark, 1, 'her erasure, committed while the stage was held');
    embedding.release();
    assert.deepEqual(await attempt, { kind: 'refused', outcome: { reason: 'masked_before_an_erasure' } });
    assert.deepEqual((await passagesOf(second)).map(([version, text]) => [version, text]),
        [[1, CHAIRED.replace(HER, REDACTED)], [1, `TEST ${HIM} kept the record.`]], 'the version the erasure left, its passage of hers rewritten');
    assert.deepEqual(await namesHer(w), [], 'nothing names her');
});

// --------------------------------------------------------------------------------------------- the stage's lock, nothing behind it

/** A key of a name of hers left in clear: an erasure that has one asks the masker to rewrite the catalog's texts. */
const HER_KEY = `ek1_${'e5'.repeat(16)}`;

/**
 * An erasure of her held at its masker's first call past its move of the mark, a type changed since it read the catalog ahead (catalogChanged),
 * the project's given the base vocabulary for it: its mark moved and held, her documents and the catalog locked, her rows not searched yet.
 */
async function heldErasure(w: StageWorld) {
    await s.db.insert(recordTypes).values(BASE_VOCABULARY.map((type) => ({ ...type, projectId: w.projectId })));
    let reached!: () => void;
    let release!: () => void;
    const atCall = new Promise<void>((resolve) => { reached = resolve; });
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let held = false;
    const masker: ClearFormsRewrite = async (texts) => {
        if (!held && await markTaken(s, w.projectId)) { held = true; reached(); await gate; }
        return texts.map(({ text }) => ({ text, pieceKeys: [], entries: [] }));
    };
    const report = erasePerson(catalogChanged(s, w.projectId), { projectId: w.projectId, tags: [HER], erasureKeys: [HER_KEY], pieceKeys: [] }, masker);
    await reachedBy(atCall, report, 'the erasure\'s masker\'s call');
    return { report, release };
}

// The stage's lock by itself: an erasure in flight when a stage that read the mark before it comes to its transition. A first stage meets
// the erasure held before it searches her rows, its COMMIT held at a relay; a later stage meets it held at its own COMMIT, her document
// locked and rewritten. The stage waits on the mark the erasure holds and, let through, finds it moved: a first stage refuses its pages,
// masked before the erasure; a later one reads the source the erasure left and commits under the new mark. @lesson -- red with the lock
// taken out of one stage's transition: past the erasure, or after it on the document's row, it writes what it masked from her text.
test('stage 1: its transition waits on the mark an erasure in flight holds, then finds it moved: its pages refused, nothing of hers written', WAITS, async (t) => {
    const w = await stageWorld(s);
    const doubles = laterDoubles(PERSONS, t);
    const { written, job } = await upTo(w, 1, doubles);
    const embedding = doubles.embed.hold();
    const { relay, db } = await relayed(t, s, { holdingText: 'commit\0' });
    relay.hold(true);
    const committing = relay.nextHeld();
    const attempt = runStageOne(firstPorts(w, db, doubles.embed), job);
    await reachedBy(embedding.reached, attempt, 'its vectors\' call, after its read');
    const erasure = await heldErasure(w);
    embedding.release();
    await Promise.race([lockWaits(t, s, 1, 'the stage\'s transition on the mark the erasure holds', attempt), committing]);
    erasure.release();
    assert.equal((await erasure.report).mark, 1, 'the erasure committed');
    relay.hold(false);
    relay.release();
    assert.deepEqual(await attempt, { kind: 'refused', outcome: { reason: 'masked_before_an_erasure' } });
    assert.deepEqual([(await rowOf(written)).stage, await passagesOf(written), await namesHer(w)], [0, [], []], 'nothing written, nothing of hers');
});

for (const stage of [2, 3] as const) {
    test(`stage ${stage}: its transition waits on the mark an erasure in flight holds, then finds it moved: generated again from the source the erasure left`, WAITS, async (t) => {
        const w = await stageWorld(s);
        const doubles = laterDoubles(PERSONS, t);
        const { written, job } = await upTo(w, stage, doubles);
        const generating = doubles.model.hold(firstCall(stage));
        const attempt = later(stage)(laterPorts(w, s.db, doubles), job);
        await reachedBy(generating.reached, attempt, 'its model\'s first call, after its read');
        const { relay, db } = await relayed(t, s, { holdingText: 'commit\0' });
        relay.hold(true);
        const committing = relay.nextHeld();
        const erasure = erasePerson(db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, noMasker);
        await reachedBy(committing, erasure, 'the erasure\'s COMMIT, held at the relay');
        generating.release();
        await lockWaits(t, s, 1, 'the stage\'s transition', attempt);
        relay.hold(false);
        relay.release();
        assert.equal((await erasure).mark, 1, 'the erasure committed');
        assert.deepEqual(await attempt, { kind: 'committed', written: 1 });
        const row = await rowOf(written);
        assert.deepEqual([row.mark, row.recordsMark, await namesHer(w)], [[1, stage, 1], stage === 3 ? 1 : null, []], 'under the mark the erasure left, nothing of hers');
    });
}

// The project's row of its mark taken away by hand, a broken database, never a mark of 0: a stage refuses it where it reads it, before any
// call and any write (ErasureMarkMissing, its job failing); and where it holds it, in its transition, which moves no row, the read after it
// refusing it in turn. @lesson -- red with a missing row read as a mark of 0 where a stage reads it: it calls and ends as a stage whose row
// moved; and where it holds it: a stage that read 0 commits.
for (const stage of [1, 2, 3] as const) {
    test(`stage ${stage}: the project's row of its mark taken away, the stage refuses it where it reads it and where it holds it, writing nothing`, WAITS, async (t) => {
        const w = await stageWorld(s);
        const doubles = laterDoubles(PERSONS, t);
        const { written, job } = await upTo(w, stage, doubles);
        const before = { row: await rowOf(written), passages: await passagesOf(written), records: await recordsOf(written), writes: await derivedWrites(w) };
        const now = async () => ({ row: await rowOf(written), passages: await passagesOf(written), records: await recordsOf(written), writes: await derivedWrites(w) });
        const calls = () => (stage === 1 ? doubles.embed.asked.length : doubles.model.calls.length);
        const run = (db: typeof s.db) => (stage === 1 ? runStageOne(firstPorts(w, db, doubles.embed), job) : later(stage)(laterPorts(w, db, doubles), job));
        const takeAway = async () => assert.equal((await s.sql`DELETE FROM core.erasure_marks WHERE project_id = ${w.projectId} RETURNING 1`).length, 1);
        await takeAway();
        const asked = calls();
        await assert.rejects(run(s.db), ErasureMarkMissing, 'where it reads it');
        assert.deepEqual([calls() - asked, await now()], [0, before], 'no call, nothing written');
        // Where it holds it: the row given back as the project made it, the stage held after its read, the row taken away again.
        await s.sql`INSERT INTO core.erasure_marks (project_id, mark) VALUES (${w.projectId}, 0)`;
        const holding = stage === 1 ? doubles.embed.hold() : doubles.model.hold(firstCall(stage));
        const client = watched(s.db);
        const attempt = run(client.db);
        await reachedBy(holding.reached, attempt, 'its first call, after its read');
        await takeAway();
        holding.release();
        await assert.rejects(attempt, ErasureMarkMissing, 'where it holds it');
        assert.deepEqual([client.ended, await now()], [['ErasureMarkMissing'], before], 'its transition moved no row, and nothing written');
    });
}

// A project with no row of its mark, a broken database, writes nothing; and keeps no other project's pages from their ends: an end of pages
// locks the document's row with no read of the mark (documentStages.ts, documentLocked). @lesson -- red with that lock read through the
// mark's read: the horizon stops at the broken project's document on every pass, and its spent first stage rolls back every recovery.
test('a project with no row of its mark keeps no other project\'s held pages past their horizon, nor its expired leases from their recovery', WAITS, async () => {
    const [broken, healthy] = [await stageWorld(s), await stageWorld(s)].sort((a, b) => (a.projectId < b.projectId ? -1 : 1)) as [StageWorld, StageWorld];
    const takeAway = async () => assert.equal((await s.sql`DELETE FROM core.erasure_marks WHERE project_id = ${broken.projectId} RETURNING 1`).length, 1);
    const stateOf = async (jobId: string) => (await s.sql<{ state: string; content: boolean }[]>`SELECT state, request IS NOT NULL AS content
        FROM core.ingest_jobs WHERE job_id = ${jobId}`)[0];
    const twoPages = () => ({ sourceDoc: `pdf_${hex(8)}`, version: hex(16), pages: '1-2', number: 1 });
    const pages = [await receive(s, broken, { content: 'TEST A page of a version never completed.', page: twoPages() }),
        await receive(s, healthy, { content: 'TEST A page of a version never completed.', page: twoPages() })];
    await takeAway();
    await endHeldPastHorizon(s.db, new Date(AT.getTime() + 30 * 24 * 3_600_000), 1, 1_000);
    assert.deepEqual(await stateOf(pages[1]!.jobId), { state: 'failed', content: false }, 'the healthy project\'s page past its horizon, ended');
    await s.sql`INSERT INTO core.erasure_marks (project_id, mark) VALUES (${broken.projectId}, 0)`;
    const notes = [await receive(s, broken, { content: 'TEST A note of the broken project.' }), await receive(s, healthy, { content: 'TEST A note of the healthy project.' })];
    const claimedNow = (await claimIngestJobsCounting(s.db, AT, 1_000, LEASE)).jobs.map((job) => job.jobId);
    assert.ok(notes.every((note) => claimedNow.includes(stageJob(note, 1))), 'both first stages claimed, their workers to die');
    await s.sql`UPDATE core.ingest_jobs SET attempts = ${INGEST_JOB_ATTEMPTS} WHERE job_id = ${stageJob(notes[0]!, 1)}`;
    await takeAway();
    await recoverStages(s.db, LATER, 1_000);
    assert.deepEqual([(await stateOf(stageJob(notes[0]!, 1)))?.state, (await stateOf(stageJob(notes[1]!, 1)))?.state], ['failed', 'queued'],
        'the broken project\'s spent stage failed, the healthy project\'s lease taken back');
});

// ------------------------------------------------------------------------------------------------ while the transition holds the mark

// The stage's COMMIT held at the relay, its transition having read the mark FOR SHARE before the document's row: the erasure's first
// statement waits for the stage's transaction, as the server shows; let through, the stage commits under the mark it read, and the
// erasure finds what it committed and rewrites it at its first try: the mark's row before the document's, in each, so that neither
// waits for the other in a deadlock.
for (const stage of [1, 2, 3] as const) {
    test(`stage ${stage}: an erasure that comes while the stage's transition holds the mark FOR SHARE waits for the stage's commit, then rewrites what it committed`, WAITS, async (t) => {
        const w = await stageWorld(s);
        const doubles = laterDoubles(PERSONS, t);
        const { written, job } = await upTo(w, stage, doubles);
        const read = 0;
        const { relay, db } = await relayed(t, s, { holdingText: 'commit\0' });
        relay.hold(true);
        const held = relay.nextHeld();
        const attempt = stage === 1 ? runStageOne(firstPorts(w, db, doubles.embed), job) : later(stage)(laterPorts(w, db, doubles), job);
        await reachedBy(held, attempt, 'its COMMIT, held at the relay');
        let erasedYet = false;
        const erasure = erase(w, HER).finally(() => { erasedYet = true; });
        await lockWaits(t, s, 1, 'the erasure\'s move of the mark waiting on the stage', erasure);
        assert.equal(erasedYet, false, 'the erasure waits for the stage');
        relay.hold(false);
        relay.release();
        assert.deepEqual(await attempt, { kind: 'committed', written: stage === 1 ? 3 : 1 });
        const erased = await erasure;
        assert.equal(erased.mark, read + 1, 'the erasure moved the mark after the stage committed under the one it read');
        assert.equal(erased.attempts, 1, 'the erasure waited for the stage in its first attempt: no deadlock broken, no attempt tried again');
        const row = await rowOf(written);
        assert.deepEqual([row.mark, row.recordsMark], [[1, stage, read], stage === 3 ? read : null]);
        assert.deepEqual(await namesHer(w), [], 'nothing the stage committed names her');
        const passages = await passagesOf(written);
        assert.deepEqual(passages[0], [1, CHAIRED.replace(HER, REDACTED), false], 'her passage rewritten, its vector cleared');
        if (stage === 1) assert.deepEqual([erased.rewritten.passages, erased.rewritten.documents], [1, 0]);
        if (stage === 2) {
            assert.deepEqual([erased.rewritten.passages, erased.rewritten.documents], [1, 1], 'the brief the stage committed rewritten');
            assert.deepEqual((row.brief!.parties as Array<{ tag: string }>).map((p) => p.tag), [HIM], 'her party gone whole');
        }
        if (stage === 3) {
            assert.deepEqual([erased.rewritten.records, erased.deleted.participants], [1, 1], 'the record the stage committed rewritten, her participant row gone');
            const [record] = await recordsOf(written);
            assert.deepEqual([record!.content, record!.participants], [`TEST The meeting ${REDACTED} and ${HIM} attended, by the call 1.`, [HIM]]);
        }
    });
}

// ------------------------------------------------------------------------------------------- a first stage's page masked before an erasure

// Two pages of a document sent again, each alone: the first masked, then an erasure of her committed, then the second masked, each under the
// mark the route read before masking it. The first, received after the erasure, is refused at its receipt, masked_before_an_erasure, keeping
// nothing it carried, the core holding no clear text to mask it again; the second's first stage takes the second and commits with the
// first carried as the erasure left it, under the mark the stage read. @lesson -- red with the receipt holding the first for the stage.
test('stage 1: a page sent alone, masked before an erasure committed since, is refused, and the next version commits with that page carried as the erasure left it', WAITS, async () => {
    const w = await stageWorld(s);
    const sourceDoc = `pdf_${hex(8)}`;
    const whole = { sourceDoc, version: hex(16), pages: '1-2' };
    const doubles = laterDoubles(PERSONS);
    await receive(s, w, { content: CHAIRED, page: { ...whole, number: 1 } });
    const first = await receive(s, w, { content: `TEST ${HIM} kept the record.`, page: { ...whole, number: 2 } });
    const [one] = await claimed(s, [stageJob(first, 1)]);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, doubles.embed), one!), { kind: 'committed', written: 2 });

    const erased = await erase(w, HER);
    assert.deepEqual([erased.mark, erased.rewritten.passages], [1, 1], 'the version a reader sees rewritten');
    // Its first page masked before the erasure and received after it, under the mark it was masked under: no erasure met it held.
    const before = await receive(s, w, { content: `TEST The amended minutes, which ${HER} chaired.`, page: { sourceDoc, number: 1 }, mark: 0 });
    const after = await receive(s, w, { content: `TEST ${HIM} kept the amended record.`, page: { sourceDoc, number: 2 } });
    assert.deepEqual([before.version, after.version], [2, 3]);
    // Version 1's stage 2, which its stage 1's commit enqueued, and the refused page's own first stage are claimed beside it and left as they are.
    const [two] = await claimed(s, [stageJob(after, 1), stageJob(first, 2), stageJob(before, 1)]);
    const vectors = embedder();
    assert.deepEqual(await jobOf(before.jobId), { state: 'refused', outcome: { reason: 'masked_before_an_erasure' } }, 'refused at its receipt');
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, vectors), two!), { kind: 'committed', written: 2 });
    assert.deepEqual((await rowOf(after)).mark, [3, 1, 1], 'under the mark the stage read');
    assert.deepEqual(await passagesOf(after), [[3, CHAIRED.replace(HER, REDACTED), true], [3, `TEST ${HIM} kept the amended record.`, true]],
        'its first page carried as the erasure left it, its vector computed again; its second taken');
    assert.deepEqual(vectors.asked, [[CHAIRED.replace(HER, REDACTED), `TEST ${HIM} kept the amended record.`]]);
    assert.deepEqual(await jobOf(before.jobId), { state: 'refused', outcome: { reason: 'masked_before_an_erasure' } });
    assert.deepEqual(await jobOf(after.jobId), { state: 'succeeded', outcome: { written: 1 } });
    assert.deepEqual(await namesHer(w), []);
});

// A version of one page masked before an erasure that committed before its first stage's read -- an erasure of a person no row names,
// which moves the mark alone --: its page refused, masked_before_an_erasure, and the version brings nothing, its stage moving no row
// (stageOne.ts, nothingNew). The namespace the page's write was reserved under at its receipt is retired with the page, which no version
// will take and no row names, so that none is left that no erasure would find. @lesson -- red with the namespaces of the writes a version
// that brings nothing ends left reserved (stageOne.ts, finishStagePages handed none): the page's namespace stays, no row naming it.
test('stage 1: a version every page of which was masked before an erasure committed since brings nothing: its page refused, the namespace its write was reserved under retired with it, the row as it was', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: CHAIRED });
    const [{ tier3_ns: ns }] = await s.sql<Array<{ tier3_ns: string }>>`SELECT tier3_ns FROM core.ingest_jobs WHERE job_id = ${written.jobId}`;
    const reserved = async () => (await s.sql`SELECT 1 FROM core.tier3_namespaces WHERE project_id = ${w.projectId} AND ns = ${ns}`).length;
    assert.equal(await reserved(), 1, 'the control: the page\'s write reserved at its receipt');
    assert.equal((await erase(w, NOBODY)).mark, 1, 'an erasure committed since the page was masked, moving the mark alone');
    const [job] = await claimed(s, [stageJob(written, 1)]);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), job!), { kind: 'refused', outcome: { reason: 'masked_before_an_erasure' } });
    assert.deepEqual(await jobOf(written.jobId), { state: 'refused', outcome: { reason: 'masked_before_an_erasure' } });
    assert.equal(await reserved(), 0, 'its write\'s namespace retired with it');
    assert.deepEqual([(await rowOf(written)).stage, await passagesOf(written)], [0, []], 'nothing written');
});

// Of two writes of one memory, each a version of its own, both held before an erasure of a person no row names committed. The later
// version's first stage, run first, refuses its page, masked before that erasure, and brings nothing, and leaves the earlier write held
// for its own version's stage, which refuses it in its turn: each write its own version's to decide, the client told so of each.
// @lesson -- red when a version that brings nothing ends as superseded a write no newer version took.
test('stage 1: a version that brings nothing leaves the older write of its page held, for its own version\'s stage', WAITS, async () => {
    const w = await stageWorld(s);
    const earlier = await receive(s, w, { content: 'TEST The earlier note.' });
    const later = await receive(s, w, { content: 'TEST The later note.', memoryId: earlier.memoryId });
    assert.deepEqual([earlier.version, later.version], [1, 2], 'the control: two versions of one document');
    assert.equal((await erase(w, NOBODY)).mark, 1, 'an erasure of a person no row names, moving the mark alone');
    const [two, one] = await claimed(s, [stageJob(later, 1), stageJob(earlier, 1)]);
    const refused = { state: 'refused', outcome: { reason: 'masked_before_an_erasure' } };
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), two!), { kind: 'refused', outcome: refused.outcome });
    assert.deepEqual(await jobOf(earlier.jobId), { state: 'held', outcome: null }, 'the earlier write left held: no version took its page');
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), one!), { kind: 'refused', outcome: refused.outcome });
    assert.deepEqual([await jobOf(earlier.jobId), await jobOf(later.jobId)], [refused, refused], 'each refused by its own version\'s stage');
    assert.deepEqual(await passagesOf(earlier), [], 'nothing written');
});

// A memory said twice, or an app's typed write sent twice, each write a version of its own, the second masked under a profile that the project's masks more than since. Version 2's first
// stage, run first, brings nothing and leaves the first write, which stands, to version 1's: that one commits it, with the day and the zone it was said in, and its records in flight.
// @lesson -- red with a write under a refused one taken by a version that brings nothing (stageOne.ts, compose, `publishing`): version 2 commits the first write, said on the day of the
// second.
test('stage 1: a memory said again, or a typed write, and refused, its stage first: the first write is its own version\'s, with its own day, zone and records', WAITS, async () => {
    const said = (content: string) => ({ content, source: 'said' as const });
    const typed = (ref: string) => {
        const { text, starts } = renderRecords('test_ticket', [{ ref }], [{ name: 'ref', type: 'string', required: true }]);
        return { ...said(text), typed: { type: { id: `typ_${'b'.repeat(24)}`, version: 1 }, records: [{ ref }], at: starts } };
    };
    for (const { first, second, records } of [
        { first: said('TEST The rent is paid today.'), second: said('TEST The rent is paid today, again.'), records: null },
        { first: typed('TEST-1'), second: typed('TEST-2'), records: [{ ref: 'TEST-1' }] },
    ]) {
        const w = await stageWorld(s), say = records === null ? 'said' : 'typed';
        await s.sql`UPDATE core.projects SET masking_off = '{person}', masking_version = 1 WHERE project_id = ${w.projectId}`;
        const earlier = await receive(s, w, { ...first, zone: 60 });
        const later = await receive(s, w, { ...second, zone: 120, memoryId: earlier.memoryId, maskedOff: ['person'] });
        await s.sql`UPDATE core.projects SET masking_off = '{}', masking_version = 2 WHERE project_id = ${w.projectId}`;
        const [two, one] = await claimed(s, [stageJob(later, 1), stageJob(earlier, 1)]);
        assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), two!), { kind: 'refused', outcome: { reason: 'masked_under_a_weaker_profile' } }, say);
        assert.deepEqual(await jobOf(earlier.jobId), { state: 'held', outcome: null }, `the first write left held: ${say}`);
        assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), one!), { kind: 'committed', written: 1 }, say);
        const [row] = await s.sql<Array<{ version: number; zone: number; its_day: boolean; records: Array<{ fields: unknown }> | null }>>`SELECT d.version, d.zone,
            d.version_at = j.enqueued_at AS its_day, d.typed_records -> 'records' AS records
            FROM core.documents d JOIN core.ingest_jobs j ON j.job_id = ${stageJob(earlier, 1)} WHERE d.document_id = ${earlier.documentId}`;
        assert.deepEqual({ ...row, records: row!.records?.map(({ fields }) => fields) ?? null }, { version: 1, zone: 60, its_day: true, records }, say);
        assert.deepEqual((await passagesOf(earlier)).map(([version, text]) => [version, text]), [[1, first.content.trimEnd()]], say);
    }
});

/** A write's job as its client polls it: its state and outcome, and whether it still holds its request; and its write's namespace. */
async function heldOf(w: StageWorld, jobId: string) {
    const [row] = await s.sql<Array<{ state: string; outcome: unknown; request: unknown; tier3_ns: string }>>`SELECT state, outcome, request, tier3_ns
        FROM core.ingest_jobs WHERE job_id = ${jobId}`;
    const reserved = (await s.sql`SELECT 1 FROM core.tier3_namespaces WHERE project_id = ${w.projectId} AND ns = ${row!.tier3_ns}`).length === 1;
    return { state: row!.state, outcome: row!.outcome, holdsItsRequest: row!.request !== null, reserved };
}

// Of two writes of one page, each of a version of its own, the earlier admitted -- page 1 sent alone -- masked after an erasure, the
// later -- page 1 of a version sent whole of pages 1 and 2 -- before it, their maskings in a race. The later is refused at its receipt,
// keeping nothing; the version sent whole, short of its page 1, is refused whole by that reason, its page 2 with it, and takes no earlier write
// of the page in its place: that one stays held for its own version's stage, which commits it. @lesson -- red with a version sent whole taking
// the earlier write of a page refused at its receipt; and red with the page it holds no more unseen: its page 2 committed alone.
test('stage 1: a version sent whole a page of which was refused at its receipt is refused whole, no earlier write of the page in its place: that write is its own version\'s, which commits it', WAITS, async () => {
    const w = await stageWorld(s);
    assert.equal((await erase(w, NOBODY)).mark, 1, 'an erasure of a person no row names, moving the mark alone');
    const sourceDoc = `pdf_${hex(8)}`;
    const earlier = await receive(s, w, { content: 'TEST Page one of the lease, masked after the erasure.', page: { sourceDoc, number: 1 }, mark: 1 });
    const whole = hex(16);
    const later = await receive(s, w, { content: 'TEST Page one of the lease again, masked before the erasure.', page: { sourceDoc, number: 1, version: whole, pages: '1-2' }, mark: 0 });
    const rent = await receive(s, w, { content: 'TEST Page two of the lease: the rent.', page: { sourceDoc, number: 2, version: whole, pages: '1-2' }, mark: 1 });
    assert.deepEqual([earlier.version, later.version, rent.version], [1, 2, 2], 'the control: two versions of one document');
    assert.deepEqual(await heldOf(w, later.jobId), { state: 'refused', outcome: { reason: 'masked_before_an_erasure' }, holdsItsRequest: false, reserved: false },
        'its page 1, masked before the erasure, refused at its receipt with nothing it carried');
    const [one, two] = await claimed(s, [stageJob(earlier, 1), stageJob(rent, 1)]);
    const refused = { state: 'refused', outcome: { reason: 'masked_before_an_erasure' } };
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), two!), { kind: 'refused', outcome: refused.outcome }, 'version 2 refused whole');
    assert.deepEqual(await heldOf(w, rent.jobId), { ...refused, holdsItsRequest: false, reserved: false }, 'its page 2 refused with its page 1, nothing it carried kept');
    assert.deepEqual(await heldOf(w, earlier.jobId), { state: 'held', outcome: null, holdsItsRequest: true, reserved: true }, 'the earlier write left for its own version');
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), one!), { kind: 'committed', written: 1 }, 'which commits it');
    assert.deepEqual((await passagesOf(rent)).map(([version, text]) => [version, text]), [[1, 'TEST Page one of the lease, masked after the erasure.']]);
});

// The same with no race of the maskings, each page sent alone: page 1 (version 1), then page 1 again (version 2), both masked before an
// erasure that commits then, and page 2 received after it (version 3). Version 3's first stage runs first, commits its page 2 and refuses both
// writes of page 1, as the stages of their own versions do where they run first; those stages end left. @lesson -- red with the write under a
// page's refused newest one left unread (stageOne.ts, compose, the loop over a page's writes): it ends a success, older_version, masked before the erasure.
test('stage 1: two writes of a page held across an erasure, the newer version committing first: each is refused, none left held', WAITS, async () => {
    const w = await stageWorld(s);
    const sourceDoc = `pdf_${hex(8)}`;
    const earlier = await receive(s, w, { content: 'TEST Page one of the lease.', page: { sourceDoc, number: 1 } });
    const again = await receive(s, w, { content: 'TEST Page one of the lease, written again.', page: { sourceDoc, number: 1 } });
    assert.equal((await erase(w, NOBODY)).mark, 1, 'an erasure of a person no row names, moving the mark alone');
    const rent = await receive(s, w, { content: 'TEST Page two of the lease: the rent.', page: { sourceDoc, number: 2 } });
    assert.deepEqual([earlier.version, again.version, rent.version], [1, 2, 3], 'the control: three versions of one document');
    const [one, two, three] = await claimed(s, [stageJob(earlier, 1), stageJob(again, 1), stageJob(rent, 1)]);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), three!), { kind: 'committed', written: 1, pagesRefused: 2 }, 'version 3 commits its page 2, page 1 refused');
    for (const older of [two!, one!]) assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), older), { kind: 'left' }, 'the earlier versions\' first stages, the row past them, left');
    const refused = { state: 'refused', outcome: { reason: 'masked_before_an_erasure' }, holdsItsRequest: false, reserved: false };
    for (const { jobId } of [earlier, again]) assert.deepEqual(await heldOf(w, jobId), refused, 'each write of page 1 refused, none left held');
});

// Page 1 of a version sent whole, sent twice, the two receipts in a race with an erasure: the one received last masked before it and admitted, then the erasure, then the one received
// first, masked after it and admitted last. Page 2 sent alone closes the version, short of its page 3, and its first stage writes the page with the write that stands.
// @lesson -- red with the write under a page's refused newest one left unread (stageOne.ts, compose, the loop over a page's writes): page 1 is written by neither.
test('stage 1: a page of a version closed short, sent twice across an erasure, the write received last masked before it: the one received first is the page\'s', WAITS, async () => {
    const w = await stageWorld(s);
    const [sourceDoc, version] = [`pdf_${hex(8)}`, hex(16)];
    const [low, high] = [await receiptTicketOf(s.db), await receiptTicketOf(s.db)];
    const page = { sourceDoc, number: 1, version, pages: '1-3' };
    const last = await receive(s, w, { content: 'TEST Page one of the lease, received last.', page, ticket: high });
    assert.equal((await erase(w, NOBODY)).mark, 1, 'an erasure of a person no row names, moving the mark alone');
    const first = await receive(s, w, { content: 'TEST Page one of the lease, received first.', page, ticket: low });
    const closing = await receive(s, w, { content: 'TEST Page two of the lease.', page: { sourceDoc, number: 2, closes: version } });
    const [job] = await claimed(s, [stageJob(closing, 1)]);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), job!), { kind: 'committed', written: 2, pagesRefused: 1 });
    assert.deepEqual((await passagesOf(closing)).map(([, text]) => text), ['TEST Page one of the lease, received first.', 'TEST Page two of the lease.']);
    assert.deepEqual(await jobOf(last.jobId), { state: 'refused', outcome: { reason: 'masked_before_an_erasure' } });
    assert.deepEqual(await jobOf(first.jobId), { state: 'succeeded', outcome: { written: 1 } });
});

/** What a first stage came to, or what the worker reads of the error it threw: its name, its SQLSTATE and constraint. */
async function cameTo(attempt: Promise<unknown>): Promise<unknown> {
    try {
        return await attempt;
    } catch (error) {
        return { threw: (error as Error).name, code: (error as { code?: string }).code, constraint: (error as { constraint?: string }).constraint };
    }
}

// A document's pages over four versions, after an erasure: page 2 alone (1); page 1 alone sent whole, masked before the erasure (2);
// pages 1 and 2 sent whole, page 1 sent, left open (3); page 3 alone closing it (4), whose set is pages 1 to 3. Version 4's first stage
// reads every page held and is held at its vectors' call; version 2's runs then, refuses its page and brings nothing, and ends no page
// outside its set. @lesson -- red when version 2's stage ends page 2's write and retires its namespace: version 4 then fails for good
// on family_tier3_dictionaries_ns_fk, its own pages held.
test('stage 1: a version that brings nothing ends no page that a newer version read held and takes, which commits', WAITS, async (t) => {
    const w = await stageWorld(s);
    const sourceDoc = `pdf_${hex(8)}`;
    assert.equal((await erase(w, NOBODY)).mark, 1, 'an erasure of a person no row names, moving the mark alone');
    const rent = await receive(s, w, { content: 'TEST Page two of the lease: the rent.', page: { sourceDoc, number: 2 }, mark: 1 });
    const masked = await receive(s, w, { content: 'TEST Page one of the lease, masked before the erasure.', page: { sourceDoc, number: 1, version: hex(16), pages: '1' }, mark: 0 });
    const open = hex(16);
    const signed = await receive(s, w, { content: `TEST ${HIM} signed page one of the lease.`, page: { sourceDoc, number: 1, version: open, pages: '1-2' }, mark: 1 });
    const closing = await receive(s, w, { content: 'TEST Page three of the lease: the term.', page: { sourceDoc, number: 3, closes: open }, mark: 1 });
    assert.deepEqual([rent, masked, signed, closing].map((r) => r.version), [1, 2, 3, 4], 'the control: four versions of one document');
    const [, nothing, newest] = await claimed(s, [stageJob(rent, 1), stageJob(masked, 1), stageJob(closing, 1)]);
    const vectors = embedder(t);
    const embedding = vectors.hold();
    const attempt = runStageOne(firstPorts(w, s.db, vectors), newest!);
    await reachedBy(embedding.reached, attempt, 'version 4\'s vectors\' call, after its read');
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), nothing!), { kind: 'refused', outcome: { reason: 'masked_before_an_erasure' } },
        'the control: version 2 brings nothing, its page masked before the erasure');
    embedding.release();
    assert.deepEqual(await cameTo(attempt), { kind: 'committed', written: 3 }, 'version 4 commits its three pages');
    assert.deepEqual((await passagesOf(closing)).map(([version, text]) => [version, text]), [
        [4, `TEST ${HIM} signed page one of the lease.`], [4, 'TEST Page two of the lease: the rent.'], [4, 'TEST Page three of the lease: the term.'],
    ]);
    assert.deepEqual([await jobOf(rent.jobId), await jobOf(masked.jobId)], [
        { state: 'succeeded', outcome: { written: 1 } }, { state: 'refused', outcome: { reason: 'masked_before_an_erasure' } },
    ], 'page 2\'s write taken by version 4, page 1\'s masked before the erasure refused');
});
