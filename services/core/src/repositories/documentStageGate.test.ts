// The write gate at each stage's commit (documentStages.ts, StageTransaction's gate; stageOne.ts, A VERSION REFUSED): a stage
// commits on its writer's facts read under the commit's locks, a key's only while the key holds, so that a writer no longer of the
// Space, or a key that no longer holds, writes no stage -- at each of a version's three stages, and on every path a stage ends by: a
// later stage refused and rolled back whole; a first stage whose transition moves no row; a version refused at its first commit, with
// the pages it would have taken and its page of another list; a newer version that read a page such a refusal ended since; a version
// that brings nothing, its pages' successes written only under the fence; and an older version's pages ended in a line with the newer
// version that takes one of them. A stage's own end is the worker's (ingestWorker.ts): here, the runner's outcome, its job as the
// runner leaves it. A subject's write is the world's writer's, a key's a key of the project's app held by its owner
// (testing/stageWorld.ts). Every value is invented. Needs a server, as the other suites here (testing/scratchDatabase.ts).

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { connectDatabase } from '../../../../packages/db/src/index.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { runStageThree } from '../ingest/document/stageThree.ts';
import { runStageTwo } from '../ingest/document/stageTwo.ts';
import { lasting } from '../worker/ingestWorker.ts';
import { erasePerson } from './storeErasure.ts';
import { apiKeyWorld } from './testing/apiKeyWorld.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import {
    AT, WAITS, claimed, embedder, firstPorts, keyRevoked, laterDoubles, laterPorts, lockWaits, reachedBy, receive, relayed, stageJob, stageKey, stageWorld,
    takenBack, throughStages, watched, writerRemoved, type Received, type StageKey, type StageWorld,
} from './testing/stageWorld.ts';
import { statementLog } from './testing/statementLog.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const hex = (bytes: number): string => randomBytes(bytes).toString('hex');

/** The persons the minutes name, by their tags: the model double names those a call's prompt shows. */
const HER = `[PERSON_${'a7'.repeat(8)}]`;
const HIM = `[PERSON_${'b8'.repeat(8)}]`;
const PERSONS = [HER, HIM];

/** A document of one page, masked: two passages. Its next version: one. */
const MINUTES = `TEST Minutes of the meeting, which ${HER} chaired.\n\nTEST ${HIM} kept the record.`;
const AMENDED = `TEST The amended minutes, which ${HIM} chaired.`;

/** What ends each writer, and the reason the gate refuses its stage with. */
const ENDS = [
    { writer: 'subject', ended: 'its writer taken out of the Space', reason: 'not_a_member' },
    { writer: 'key', ended: 'its key revoked', reason: 'credential_revoked' },
] as const;

type Writer = (typeof ENDS)[number]['writer'];

/** A world and its writer: the world's subject, or a key of its app. */
async function writerOf(w: StageWorld, writer: Writer): Promise<StageKey | undefined> {
    return writer === 'key' ? stageKey(s, w) : undefined;
}

/** The writer ended: the subject taken out of the Space, or the key revoked. */
async function ended(w: StageWorld, key: StageKey | undefined): Promise<void> {
    if (key === undefined) await writerRemoved(s, w);
    else await keyRevoked(s, key);
}

/** The document's row: its version and stage, the mark its last transition named, the records' mark, its brief's title, its coverage. */
async function rowOf(written: Received) {
    const [row] = await s.sql<Array<{ version: number; stage: number; erasure_mark: string[] | null; records_mark: string | null; title: string | null; coverage: unknown }>>`
        SELECT version, stage, erasure_mark, records_mark, brief ->> 'title' AS title, coverage FROM core.documents WHERE document_id = ${written.documentId}`;
    return {
        version: row!.version, stage: row!.stage, mark: row!.erasure_mark?.map(Number) ?? null, recordsMark: row!.records_mark === null ? null : Number(row!.records_mark),
        title: row!.title, coverage: row!.coverage,
    };
}

/** The texts of the document's passages, in their order, and the version each is of. */
async function passagesOf(written: Received) {
    return (await s.sql<Array<{ version: number; text: string }>>`SELECT version, text FROM core.passages WHERE document_id = ${written.documentId} ORDER BY ordinal`)
        .map((p) => [p.version, p.text]);
}

/** The document's records' statements. */
async function recordsOf(written: Received) {
    return (await s.sql<Array<{ content: string }>>`SELECT content FROM core.memories WHERE document_id = ${written.documentId} ORDER BY memory_id`).map((r) => r.content);
}

/** The derived writes saved in the project (core.tier3_namespaces of a generating call): the briefs' and the records' sections'. */
async function derivedWrites(w: StageWorld) {
    return (await s.sql<Array<{ ns: string }>>`SELECT ns FROM core.tier3_namespaces WHERE project_id = ${w.projectId} AND generating_call IS NOT NULL ORDER BY ns`)
        .map((r) => r.ns);
}

/** The jobs of the document's version's stages: their stage, state and outcome. */
async function stageJobsOf(written: Received) {
    return (await s.sql<Array<{ stage: number; state: string; outcome: unknown }>>`SELECT stage, state, outcome FROM core.ingest_jobs
        WHERE document_id = ${written.documentId} AND document_version = ${written.version} AND kind = 'stage' ORDER BY stage`).map((j) => [j.stage, j.state, j.outcome]);
}

/** A job's state and outcome, and whether it still holds its request. */
async function jobOf(jobId: string) {
    const [row] = await s.sql<Array<{ state: string; outcome: unknown; held: boolean }>>`SELECT state, outcome, request IS NOT NULL AS held FROM core.ingest_jobs WHERE job_id = ${jobId}`;
    return { state: row!.state, outcome: row!.outcome, request: row!.held };
}

/** The namespace a held page's write was reserved under at its receipt (core.ingest_jobs.tier3_ns): read before its stage ends the page. */
async function namespaceOf(written: Received): Promise<string> {
    const [row] = await s.sql<Array<{ tier3_ns: string }>>`SELECT tier3_ns FROM core.ingest_jobs WHERE job_id = ${written.jobId}`;
    return row!.tier3_ns;
}

/** A write's namespace, as an erasure finds a write by it: its row, and the pieces of its dictionary. */
async function writeOf(ns: string) {
    const [counted] = await s.sql<Array<{ rows: number; pieces: number }>>`SELECT
        (SELECT count(*)::int FROM core.tier3_namespaces WHERE ns = ${ns}) AS rows,
        (SELECT count(*)::int FROM core.family_tier3_dictionaries WHERE ns = ${ns}) AS pieces`;
    return { rows: counted!.rows, pieces: counted!.pieces };
}

const LEFT = { written: 0, unchanged: 'older_version' };

// ------------------------------------------------------------------------------------------------ a later stage refused at its commit

// A version's stages before the one the lesson runs committed under a writer of the Space; then its writer ends, and the stage, claimed
// while its writer held, pays its read, its model's calls and its masking, moves the row, and is refused by its gate -- not_a_member,
// credential_revoked --, its transaction rolled back whole, its job left running for the worker to end refused; no attempt passes.
// @lesson: red with the gate taken out of stage 2 (stageTwo.ts) and out of stage 3 (stageThree.ts), each in turn: that stage commits
// under a writer no longer of the Space and a key revoked.
for (const { writer, ended: how, reason } of ENDS) {
    for (const stage of [2, 3] as const) {
        test(`stage ${stage}, ${how} once stage ${stage - 1} committed: refused at its commit, ${reason}, its transaction rolled back whole -- ${stage === 2 ? 'no brief, no stage 3' : 'no record, no coverage'}, no derived write saved of the texts it masked --, the row as stage ${stage - 1} left it`, WAITS, async () => {
            const w = await stageWorld(s);
            const key = await writerOf(w, writer);
            const written = await receive(s, w, { content: MINUTES, ...(key === undefined ? {} : { key }) });
            const doubles = laterDoubles(PERSONS);
            const job = await throughStages(s, w, written, stage, doubles);
            const before = { row: await rowOf(written), writes: await derivedWrites(w), masked: doubles.masker.namespaces.length };
            assert.deepEqual(before.row.stage, stage - 1, `the control: stage ${stage - 1} committed`);
            await ended(w, key);
            assert.deepEqual(await (stage === 2 ? runStageTwo : runStageThree)(laterPorts(w, s.db, doubles), job), { kind: 'refused', outcome: { reason } });
            assert.equal(doubles.masker.namespaces.length, before.masked + 1, 'its texts generated and masked, its derived write minted: the work before its commit paid');
            assert.deepEqual(await rowOf(written), before.row, `the row as stage ${stage - 1} left it`);
            assert.deepEqual(await derivedWrites(w), before.writes, 'no derived write saved by the stage');
            assert.deepEqual(await recordsOf(written), [], 'no record');
            const committed = [[1, 'succeeded', { written: 2 }], [2, 'succeeded', { written: 1 }]].slice(0, stage - 1);
            assert.deepEqual(await stageJobsOf(written), [...committed, [stage, 'running', null]], 'no next stage enqueued; its own job running, for the worker to end it');
        });
    }
}

// ------------------------------------------------------------------------------------------------ the guard's left, refused by the gate

// Two versions of one document, its memory written twice by one writer: version 1's first stage reads the row and is held at its
// vectors' call; version 2's commits meanwhile; the writer ends, and version 1's stage, let go, moves no row (outcomeOf, `left`), and its
// end, in that transaction, is the gate's: refused, never the success, older_version, that a writer who holds ends such a job with.
// @lesson: red with the gate taken out of runStage's path of no row moved (documentStages.ts, runStage): version 1's job succeeded.
for (const { writer, ended: how, reason } of ENDS) {
    test(`a first stage whose transition moves no row, a newer version committed while it read, ${how} meanwhile: its end the gate's, refused ${reason}, never the guard's success, older_version`, WAITS, async (t) => {
        const w = await stageWorld(s);
        const key = await writerOf(w, writer);
        const by = key === undefined ? {} : { key };
        const v1 = await receive(s, w, { content: MINUTES, ...by });
        const v2 = await receive(s, w, { content: AMENDED, memoryId: v1.memoryId, ...by });
        assert.deepEqual([v2.documentId, v2.version], [v1.documentId, 2], 'the memory written again: its document\'s version 2');
        const [older, newer] = await claimed(s, [stageJob(v1, 1), stageJob(v2, 1)]);
        const vectors = embedder(t);
        const embedding = vectors.hold();
        const late = runStageOne(firstPorts(w, s.db, vectors), older!);
        await reachedBy(embedding.reached, late, 'its vectors\' call, after its read');
        assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), newer!), { kind: 'committed', written: 1 }, 'version 2 committed while version 1 read');
        await ended(w, key);
        embedding.release();
        assert.deepEqual(await late, { kind: 'refused', outcome: { reason } });
        assert.deepEqual(await rowOf(v1), { version: 2, stage: 1, mark: [2, 1, 0], recordsMark: null, title: null, coverage: null }, 'the row as version 2 left it');
        assert.deepEqual(await passagesOf(v1), [[2, AMENDED]]);
        assert.deepEqual([await jobOf(v1.jobId), await jobOf(v2.jobId)], [
            { state: 'succeeded', outcome: LEFT, request: false }, { state: 'succeeded', outcome: { written: 1 }, request: false },
        ], 'version 1\'s page as version 2\'s stage ended it, superseded, and version 2\'s taken');
        assert.deepEqual(await jobOf(older!.jobId), { state: 'running', outcome: null, request: false }, 'version 1\'s stage left running, for the worker to end it refused');
    });
}

// ------------------------------------------------------------------------------------------------ a version refused at its first commit

// Two versions of one document, its memory written twice; the writer ends; version 2's first stage moves the row and is refused at its
// gate. Its page ends refused with it, by the gate's reason, and the namespace its write was reserved under is retired, as no row will
// name it; version 1's page, the older write version 2 would have superseded, stays held, its namespace with it, for its own stage.
// @lesson: red with a refused version's pages' namespaces left reserved (stageOne.ts, its StageRefused's finishStagePages), and held.
for (const { writer, ended: how, reason } of ENDS) {
    test(`a version refused at its first stage's commit, ${how}: the page it would have taken ends refused, ${reason}, its write's namespace retired; the older write of that page stays held, its namespace kept`, WAITS, async () => {
        const w = await stageWorld(s);
        const key = await writerOf(w, writer);
        const by = key === undefined ? {} : { key };
        const v1 = await receive(s, w, { content: MINUTES, ...by });
        const v2 = await receive(s, w, { content: AMENDED, memoryId: v1.memoryId, ...by });
        const [older, newer] = [await namespaceOf(v1), await namespaceOf(v2)];
        assert.deepEqual([await writeOf(older), await writeOf(newer)], [{ rows: 1, pieces: 0 }, { rows: 1, pieces: 0 }], 'the control: each page\'s write reserved at its receipt');
        const [, two] = await claimed(s, [stageJob(v1, 1), stageJob(v2, 1)]);
        await ended(w, key);
        assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), two!), { kind: 'refused', outcome: { reason } });
        assert.deepEqual(await rowOf(v2), { version: 0, stage: 0, mark: null, recordsMark: null, title: null, coverage: null }, 'nothing of version 2 written');
        assert.deepEqual(await passagesOf(v2), []);
        assert.deepEqual(await jobOf(v2.jobId), { state: 'refused', outcome: { reason }, request: false }, 'its page refused with it, as its client reads it');
        assert.deepEqual(await writeOf(newer), { rows: 0, pieces: 0 }, 'its page\'s write retired: no row names it');
        assert.deepEqual(await jobOf(v1.jobId), { state: 'held', outcome: null, request: true }, 'the older write of the page held, for its own version\'s stage');
        assert.deepEqual(await writeOf(older), { rows: 1, pieces: 0 }, 'and its namespace kept');
    });
}

// ------------------------------------------------------------------------------------------------ a page of another list, refused with its version

// A version sent whole by a key -- its two pages, and between them a page that named another list, held under the version and taken by
// none --; the key revoked; its first stage is refused at its gate. Every page of the key's the stage ends ends refused, by the gate's
// reason: a success of the page of another list would be the very write the gate refused (ingestJobs.ts, AND ONLY UNDER THE FENCE).
// @lesson: red with the page of another list ended succeeded, another_list, under the stage's lease alone, after its version's refusal.
test('a version refused at its first stage\'s commit, its key revoked: a page that named another list ends refused with it, credential_revoked, never succeeded', WAITS, async () => {
    const w = await stageWorld(s);
    const key = await stageKey(s, w);
    const sourceDoc = `pdf_${hex(8)}`;
    const version = hex(16);
    const one = await receive(s, w, { content: 'TEST Page one of the minutes.', page: { sourceDoc, number: 1, version, pages: '1-2' }, key });
    const other = await receive(s, w, { content: 'TEST A page of another list.', page: { sourceDoc, number: 3, version, pages: '1-3' }, key });
    const two = await receive(s, w, { content: 'TEST Page two of the minutes.', page: { sourceDoc, number: 2, version, pages: '1-2' }, key });
    const [order] = await s.sql<Array<{ version_order: number }>>`SELECT version_order FROM core.ingest_jobs WHERE job_id = ${other.jobId}`;
    assert.equal(order!.version_order, 0, 'the control: the page held under the version, naming another list');
    const namespaces = [await namespaceOf(one), await namespaceOf(other), await namespaceOf(two)];
    const [stage] = await claimed(s, [stageJob(two, 1)]);
    await keyRevoked(s, key);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), stage!), { kind: 'refused', outcome: { reason: 'credential_revoked' } });
    const refused = { state: 'refused', outcome: { reason: 'credential_revoked' }, request: false };
    assert.deepEqual([await jobOf(one.jobId), await jobOf(two.jobId), await jobOf(other.jobId)], [refused, refused, refused],
        'the pages it would have taken, and the page of another list, each refused with the version');
    for (const ns of namespaces) assert.deepEqual(await writeOf(ns), { rows: 0, pieces: 0 }, 'each page\'s write retired: no row names it');
});

// ------------------------------------------------------------------------------------------------ a page ended under a newer version's read

/** A second key of the app `first` is of, its own lineage, held by the project's owner or `heldBy`, ending at `endsAt` if given: another agent of one app. */
async function sameAppKey(w: StageWorld, first: StageKey, spec: { readonly heldBy?: string; readonly endsAt?: Date } = {}): Promise<StageKey> {
    const key = await apiKeyWorld(s).key({ projectId: w.projectId, appId: first.appId, heldBy: spec.heldBy ?? w.owner, spaceIds: [w.clusterId], operations: ['ingest'],
        createdAt: new Date(AT.getTime() - 1_000), ...(spec.endsAt === undefined ? {} : { expiresAt: spec.endsAt }) });
    return { keyId: key.keyId, appId: first.appId, proof: key.proof(AT.getTime()) };
}

/** What a first stage came to, or what the worker reads of the error it threw: its name, its SQLSTATE and constraint, and whether it lasts. */
async function cameTo(attempt: Promise<unknown>): Promise<unknown> {
    try {
        return await attempt;
    } catch (error) {
        return { threw: (error as Error).name, code: (error as { code?: string }).code, constraint: (error as { constraint?: string }).constraint, lasting: lasting(error) };
    }
}

// Two keys of one app write a document's pages, each sent alone, each a version of its own; version 2's first stage reads both pages
// held and is held at its vectors' call; the first key is revoked, and version 1's first stage is refused at its gate, ending its page
// refused and retiring its namespace. Let go, version 2's stage finds that page no longer held once its transition holds the row, reads
// again (documentStages.ts, takePages), and commits its own page. @lesson: red with the transition passing on the row as read: page 1's
// dictionary saved under the retired namespace, 23503 on family_tier3_dictionaries_ns_fk, version 2 failed for good.
test('a newer version\'s first stage that read a page held, which an older version refused at its commit ends meanwhile, reads again and commits its own page', WAITS, async (t) => {
    const w = await stageWorld(s);
    const first = await stageKey(s, w);
    const second = await sameAppKey(w, first);
    const sourceDoc = `pdf_${hex(8)}`;
    const one = await receive(s, w, { content: `TEST ${HER} signed page one of the lease.`, page: { sourceDoc, number: 1 }, key: first });
    const two = await receive(s, w, { content: 'TEST Page two of the lease: the rent.', page: { sourceDoc, number: 2 }, key: second });
    assert.deepEqual([one.documentId, one.version, two.version], [two.documentId, 1, 2], 'the control: one document of the app, each page a version of its own');
    const [older, newer] = await claimed(s, [stageJob(one, 1), stageJob(two, 1)]);
    const vectors = embedder(t);
    const embedding = vectors.hold();
    const attempt = runStageOne(firstPorts(w, s.db, vectors), newer!);
    await reachedBy(embedding.reached, attempt, 'version 2\'s vectors\' call, after its read');
    await keyRevoked(s, first);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), older!), { kind: 'refused', outcome: { reason: 'credential_revoked' } },
        'the control: version 1 refused at its commit');
    assert.deepEqual(await jobOf(one.jobId), { state: 'refused', outcome: { reason: 'credential_revoked' }, request: false }, 'the control: page 1 refused with it');
    embedding.release();
    assert.deepEqual(await cameTo(attempt), { kind: 'committed', written: 1 }, 'version 2 commits its own page');
    assert.deepEqual(await jobOf(two.jobId), { state: 'succeeded', outcome: { written: 1 }, request: false }, 'page 2 as its client reads it');
    assert.deepEqual(await passagesOf(two), [[2, 'TEST Page two of the lease: the rent.']]);
    assert.deepEqual((await rowOf(two)).version, 2);
});

// Page 1 sent alone under one key, then again under a second, and page 2 under a third; page 2's first stage has read both writes of page 1 and is held at its vectors' call when the second
// key is revoked, and, in the second case, the first too. The commit refuses each in its turn, and the stage composes again: page 1 is the older write's, its dictionary and its vocabulary
// saved, the refused one's namespace retired; or neither's, and page 2 is committed alone. The stages of their own versions find the row past them. @lesson -- red with the write under a
// page's refused newest one left unread (stageOne.ts, compose, the loop over a page's writes): page 1 is written by neither, its older write ended older_version, its namespace retired.
test('a key revoked while another page\'s first stage runs: its page is the older write\'s, with its dictionary and its vocabulary; that key revoked too, no write\'s', WAITS, async (t) => {
    for (const both of [false, true]) {
        const w = await stageWorld(s);
        const keys = [await stageKey(s, w)];
        for (let n = 0; n < 2; n += 1) keys.push(await sameAppKey(w, keys[0]!));
        const sourceDoc = `pdf_${hex(8)}`, entry = (sign: string) => `1${sign.repeat(20)}`;
        const older = await receive(s, w, { content: `TEST ${HER} signed page one.`, page: { sourceDoc, number: 1 }, key: keys[0]!, vocabulary: [entry('o')] });
        const newer = await receive(s, w, { content: `TEST ${HIM} signed page one.`, page: { sourceDoc, number: 1 }, key: keys[1]!, vocabulary: [entry('n')] });
        const other = await receive(s, w, { content: 'TEST Page two of the lease.', page: { sourceDoc, number: 2 }, key: keys[2]!, vocabulary: [entry('t')] });
        const namespaces = [await namespaceOf(older), await namespaceOf(newer), await namespaceOf(other)];
        const [one, two, three] = await claimed(s, [stageJob(older, 1), stageJob(newer, 1), stageJob(other, 1)]);
        const vectors = embedder(t);
        const embedding = vectors.hold();
        const attempt = runStageOne(firstPorts(w, s.db, vectors), three!);
        await reachedBy(embedding.reached, attempt, 'its vectors\' call, after its read');
        for (const key of both ? [keys[0]!, keys[1]!] : [keys[1]!]) await keyRevoked(s, key);
        embedding.release();
        assert.deepEqual(await attempt, { kind: 'committed', written: both ? 1 : 2, pagesRefused: both ? 2 : 1 });
        assert.deepEqual(vectors.asked, [[`TEST ${HIM} signed page one.`, 'TEST Page two of the lease.'], [`TEST ${HER} signed page one.`]],
            'the older write\'s vector asked once its page is its own, none again');
        assert.deepEqual(await passagesOf(other), [...(both ? [] : [[3, `TEST ${HER} signed page one.`]]), [3, 'TEST Page two of the lease.']]);
        const written = { state: 'succeeded', outcome: { written: 1 }, request: false }, refused = { state: 'refused', outcome: { reason: 'credential_revoked' }, request: false };
        assert.deepEqual([await jobOf(older.jobId), await jobOf(newer.jobId), await jobOf(other.jobId)], [both ? refused : written, refused, written]);
        const [kept, retired] = [{ rows: 1, pieces: 1 }, { rows: 0, pieces: 0 }];
        assert.deepEqual(await Promise.all(namespaces.map(writeOf)), [both ? retired : kept, retired, kept], 'each write\'s namespace and its dictionary');
        const units = await s.sql<Array<{ page: number; entries: string[] }>>`SELECT page, entries FROM core.vocabulary_units WHERE document_id = ${other.documentId} ORDER BY page`;
        assert.deepEqual(units.map(({ page, entries }) => [page, entries]), [...(both ? [] : [[1, [entry('o')]]]), [2, [entry('t')]]]);
        const ended = { kind: 'refused', outcome: { reason: 'credential_revoked' } };
        assert.deepEqual([await runStageOne(firstPorts(w, s.db, embedder()), one!), await runStageOne(firstPorts(w, s.db, embedder()), two!)], [both ? ended : { kind: 'left' }, ended],
            'the stage of the older write\'s own version left; each stage of a key that has ended refused by its gate');
    }
});

// ------------------------------------------------------------------------------------------------ a version that brings nothing, under the gate

/** The project's mark moved past every page received so far, as an erasure of a person no row names moves it: those pages masked before it. */
async function markMoved(w: StageWorld): Promise<number | null> {
    const nobody = `[PERSON_${'e5'.repeat(8)}]`;
    return (await erasePerson(s.db, { projectId: w.projectId, tags: [nobody], erasureKeys: [], pieceKeys: [] }, async () => { throw new Error('no masker asked') })).mark;
}

// A version sent whole of one page by a key, masked before an erasure that committed since, and a page that named another list of pages
// held under it: its first stage brings nothing and moves no row (stageOne.ts, nothingNew). The page of another list it ends a success,
// another_list, only after the write gate: its key revoked, the gate refuses, and that page ends refused by the gate's reason, as the
// version does; its key holding, the page ends succeeded, the version refused, masked_before_an_erasure. @lesson -- red with no gate read
// at the pages' end (documentStages.ts, finishStagePages): the page of another list ends succeeded, its key revoked.
for (const revoked of [true, false]) {
    test(`a version that brings nothing, its key ${revoked ? 'revoked' : 'holding'}: its page of another list ends ${revoked ? 'refused, credential_revoked, as the version does' : 'succeeded, another_list, the gate read'}`, WAITS, async () => {
        const w = await stageWorld(s);
        const key = await stageKey(s, w);
        const sourceDoc = `pdf_${hex(8)}`;
        const version = hex(16);
        const page = await receive(s, w, { content: 'TEST The only page of the minutes.', page: { sourceDoc, number: 1, version, pages: '1' }, key });
        assert.equal(await markMoved(w), 1, 'an erasure committed since the page was masked');
        const other = await receive(s, w, { content: 'TEST A page of another list.', page: { sourceDoc, number: 2, version, pages: '1-2' }, key });
        assert.equal(other.version, page.version, 'the control: the page of another list held under the version');
        const [stage] = await claimed(s, [stageJob(page, 1)]);
        if (revoked) await keyRevoked(s, key);
        const reason = revoked ? 'credential_revoked' : 'masked_before_an_erasure';
        assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), stage!), { kind: 'refused', outcome: { reason } });
        assert.deepEqual(await jobOf(page.jobId), { state: 'refused', outcome: { reason: 'masked_before_an_erasure' }, request: false }, 'its page refused, the client\'s to send again');
        assert.deepEqual(await jobOf(other.jobId), revoked ? { state: 'refused', outcome: { reason: 'credential_revoked' }, request: false }
            : { state: 'succeeded', outcome: { written: 0, unchanged: 'another_list' }, request: false }, 'the page of another list');
        assert.deepEqual((await rowOf(page)).stage, 0, 'nothing written');
    });
}

// A memory written twice by a key, each write a version of its own; an erasure committed since both were masked; the key revoked. Version
// 2's first stage runs first: its page masked before the erasure, it brings nothing. The older write, version 1's, which version 2 would
// have superseded had it taken its page, is left held for its own version's stage: no gate was read, and a version that takes no page
// supersedes none. @lesson -- red with a version that takes no page superseding the older write (stageOne.ts, nothingNew): version 1's
// write ends succeeded, older_version, with no write gate read, its key revoked.
test('a version that brings nothing, its key revoked: the older write it would have superseded ends no success, left held for its own version', WAITS, async () => {
    const w = await stageWorld(s);
    const key = await stageKey(s, w);
    const v1 = await receive(s, w, { content: 'TEST The minutes, first written.', key });
    const v2 = await receive(s, w, { content: 'TEST The minutes, written again.', memoryId: v1.memoryId, key });
    assert.deepEqual([v2.documentId, v2.version], [v1.documentId, 2]);
    const [, newer] = await claimed(s, [stageJob(v1, 1), stageJob(v2, 1)]);
    assert.equal(await markMoved(w), 1, 'an erasure committed since both pages were masked');
    await keyRevoked(s, key);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), newer!), { kind: 'refused', outcome: { reason: 'masked_before_an_erasure' } },
        'the control: version 2 brings nothing, its page masked before the erasure');
    assert.deepEqual(await jobOf(v2.jobId), { state: 'refused', outcome: { reason: 'masked_before_an_erasure' }, request: false });
    assert.deepEqual(await jobOf(v1.jobId), { state: 'held', outcome: null, request: true }, 'the older write, ended no success: held for its own version\'s stage');
});

// ------------------------------------------------------------------------------------------------ the pages' end under the fence and in a line

/** Holds a row FOR UPDATE in a transaction of the lesson's own until `release`, or the lesson ends: what a statement that locks it waits on. */
async function holding(t: TestContext, text: string, id: string): Promise<{ release(): void; readonly done: Promise<unknown> }> {
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    t.signal.addEventListener('abort', () => release(), { once: true });
    let taken!: () => void;
    const held = new Promise<void>((resolve) => { taken = resolve; });
    const done = s.sql.begin(async (q) => {
        await q.unsafe(`${text} FOR UPDATE`, [id]);
        taken();
        await released;
    });
    done.catch(() => {});
    t.after(async () => {
        release();
        await done.catch(() => {});
    });
    await Promise.race([held, done.then(() => { throw new Error('the holder ended before it held the row'); })]);
    return { release, done };
}

/** Whether a backend of the lesson's database came to wait on the transaction of the backend `pid` before `waiter` settled. */
async function waitedOn(t: TestContext, pid: number, waiter: Promise<unknown>): Promise<'waited' | 'settled'> {
    let settled = false;
    waiter.then(() => { settled = true; }, () => { settled = true; });
    for (;;) {
        const waiting = await s.sql`SELECT 1 FROM pg_catalog.pg_locks w JOIN pg_catalog.pg_locks h ON h.locktype = 'transactionid'
            AND h.transactionid = w.transactionid AND h.granted AND h.pid = ${pid} WHERE w.locktype = 'transactionid' AND NOT w.granted`;
        if (waiting.length > 0) return 'waited';
        if (settled) return 'settled';
        if (t.signal.aborted) throw new Error('no wait on that transaction, and no end, by the lesson\'s bound');
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
}

/** A key of an app of the project's own, held by its owner, created before AT and ending at `endsAt`. */
async function keyEndingAt(w: StageWorld, endsAt: Date): Promise<StageKey> {
    const keys = apiKeyWorld(s);
    const appId = await keys.app(w.projectId);
    const key = await keys.key({ projectId: w.projectId, appId, heldBy: w.owner, spaceIds: [w.clusterId], operations: ['ingest'],
        createdAt: new Date(AT.getTime() - 1_000), expiresAt: endsAt });
    return { keyId: key.keyId, appId, proof: key.proof(AT.getTime()) };
}

// A version that brings nothing, its one page masked before an erasure since, with a page of another list held under it, in a project
// replaced since both were admitted: the gate reads the project as it is now, and passes, but a page's success is written only under the
// live incarnation its stage's job was admitted under (ingestJobs.ts, AND ONLY UNDER THE FENCE): IngestJobFenced, both pages held.
// @lesson: red with the incarnation not read at the pages' end (documentStages.ts, finishStagePages, fence.live): another_list succeeded.
test('a version that brings nothing in a project replaced since its pages were admitted ends no page: IngestJobFenced, nothing written', WAITS, async () => {
    const w = await stageWorld(s);
    const sourceDoc = `pdf_${hex(8)}`;
    const version = hex(16);
    const page = await receive(s, w, { content: 'TEST The only page of the minutes.', page: { sourceDoc, number: 1, version, pages: '1' } });
    assert.equal(await markMoved(w), 1, 'an erasure committed since the page was masked');
    const other = await receive(s, w, { content: 'TEST A page of another list.', page: { sourceDoc, number: 2, version, pages: '1-2' } });
    const [stage] = await claimed(s, [stageJob(page, 1)]);
    await s.sql`UPDATE core.projects SET incarnation_id = gen_random_uuid() WHERE project_id = ${w.projectId}`;
    await assert.rejects(runStageOne(firstPorts(w, s.db, embedder()), stage!), { name: 'IngestJobFenced' });
    const held = { state: 'held', outcome: null, request: true };
    assert.deepEqual([await jobOf(page.jobId), await jobOf(other.jobId)], [held, held], 'nothing written: both pages held');
});

// A version that brings nothing whose first stage's lease the recovery took back before the stage ended its pages -- the job queued
// again for another attempt --: the pages' end is that lease's to write, and the lease no longer holds the job. IngestJobFenced, nothing
// written: its page held for the stage's next attempt.
// @lesson -- red with the lease not read at the pages' end (documentStages.ts, finishStagePages, fence.held): the page ends refused under
// a lease that no longer holds its stage.
test('a version that brings nothing whose lease the recovery took back ends no page: IngestJobFenced, nothing written', WAITS, async () => {
    const w = await stageWorld(s);
    const page = await receive(s, w, { content: 'TEST The minutes, masked before an erasure.' });
    assert.equal(await markMoved(w), 1, 'an erasure committed since the page was masked');
    const [stage] = await claimed(s, [stageJob(page, 1)]);
    await takenBack(s, 1);
    await assert.rejects(runStageOne(firstPorts(w, s.db, embedder()), stage!), { name: 'IngestJobFenced' });
    assert.deepEqual(await jobOf(page.jobId), { state: 'held', outcome: null, request: true }, 'nothing written: its page held for the next attempt');
});

// A version that brings nothing by a key whose end comes while the stage's end of its pages waits on its page of another list: the end
// compares the key's end once more just before its COMMIT (documentStages.ts, finishStagePages), rolls back and is written again, the
// page of another list refused by the key's end, credential_revoked; its page masked before the erasure refused by its own reason.
// @lesson: red with that comparison taken out (another_list succeeded by an ended key), and with its refusal thrown, not written again.
test('a version that brings nothing whose key ends while its pages\' end waits: the key compared before the COMMIT refuses the page of another list, credential_revoked', WAITS, async (t) => {
    const w = await stageWorld(s);
    const key = await keyEndingAt(w, new Date(AT.getTime() + 60_000));
    const sourceDoc = `pdf_${hex(8)}`;
    const version = hex(16);
    const page = await receive(s, w, { content: 'TEST The only page of the minutes.', page: { sourceDoc, number: 1, version, pages: '1' }, key });
    assert.equal(await markMoved(w), 1, 'an erasure committed since the page was masked');
    const other = await receive(s, w, { content: 'TEST A page of another list.', page: { sourceDoc, number: 2, version, pages: '1-2' }, key });
    const [stage] = await claimed(s, [stageJob(page, 1)]);
    const row = await holding(t, 'SELECT 1 FROM core.ingest_jobs WHERE job_id = $1', other.jobId);
    let clock = AT;
    const attempt = runStageOne({ ...firstPorts(w, s.db, embedder()), now: () => clock }, stage!);
    attempt.catch(() => {});
    await lockWaits(t, s, 1, 'the pages\' end, on the page of another list, its gate read', attempt);
    clock = new Date(AT.getTime() + 120_000);
    row.release();
    await row.done;
    assert.deepEqual(await attempt, { kind: 'refused', outcome: { reason: 'credential_revoked' } }, 'the version refused by the key\'s end');
    assert.deepEqual([await jobOf(page.jobId), await jobOf(other.jobId)], [
        { state: 'refused', outcome: { reason: 'masked_before_an_erasure' }, request: false }, { state: 'refused', outcome: { reason: 'credential_revoked' }, request: false },
    ], 'its page refused, masked before the erasure; the page of another list refused by the key\'s end');
});

// Two agents of one app, each page sent alone, a version each; version 1 refused at its gate, the first key revoked, its end of page 1
// held, while version 2's transaction holds the document's row and both pages, waiting at its gate: version 1's end waits for it. Version
// 2 refuses page 1 by its own writer's key and reads again; version 1's end then refuses page 1, and version 2 commits page 2 alone.
// @lesson -- red with neither lock (takePages' FOR UPDATE and finishStagePages' document row taken out): version 1's end did not wait.
test('an older version\'s end of its page waits for a newer version\'s transaction that took it; the newer refuses that page by its own revoked key and commits its own', WAITS, async (t) => {
    const w = await stageWorld(s);
    const first = await stageKey(s, w);
    const second = await sameAppKey(w, first);
    const sourceDoc = `pdf_${hex(8)}`;
    const one = await receive(s, w, { content: 'TEST Page one of the lease, the parties.', page: { sourceDoc, number: 1 }, key: first });
    const two = await receive(s, w, { content: 'TEST Page two of the lease: the rent.', page: { sourceDoc, number: 2 }, key: second });
    const [older, newer] = await claimed(s, [stageJob(one, 1), stageJob(two, 1)]);
    // Version 2's stage on a client of its own, so that the transaction a wait is on is told by its backend.
    const { db, pid } = await relayed(t, s, {});
    const laterPid = await pid();
    const vectors = embedder(t);
    const embedding = vectors.hold();
    const later = runStageOne(firstPorts(w, db, vectors), newer!);
    later.catch(() => {});
    await reachedBy(embedding.reached, later, 'version 2\'s vectors\' call, after its read');
    await keyRevoked(s, first);
    const olderJob = await holding(t, 'SELECT 1 FROM core.ingest_jobs WHERE job_id = $1', older!.jobId);
    const earlier = runStageOne(firstPorts(w, s.db, embedder()), older!);
    earlier.catch(() => {});
    await lockWaits(t, s, 1, 'version 1\'s end of its page, on its job\'s row', earlier);
    const secondKey = await holding(t, 'SELECT 1 FROM core.api_keys WHERE key_id = $1', second.keyId);
    embedding.release();
    await lockWaits(t, s, 2, 'version 2\'s gate, on its key\'s row', later);
    olderJob.release();
    await olderJob.done;
    const end = await waitedOn(t, laterPid, earlier);
    secondKey.release();
    await secondKey.done;
    assert.deepEqual({
        end: end === 'waited' ? 'version 1\'s end waited' : 'version 1\'s end did not wait',
        later: await cameTo(later), earlier: await cameTo(earlier), pages: [await jobOf(one.jobId), await jobOf(two.jobId)],
    }, {
        end: 'version 1\'s end waited',
        later: { kind: 'committed', written: 1 },
        earlier: { kind: 'refused', outcome: { reason: 'credential_revoked' } },
        pages: [{ state: 'refused', outcome: { reason: 'credential_revoked' }, request: false }, { state: 'succeeded', outcome: { written: 1 }, request: false }],
    });
});

// ------------------------------------------------------------------------------------------------ each page under its own writer

/** A version sent whole, of two pages: its document, its id and its list. */
const twoPages = () => ({ sourceDoc: `pdf_${hex(8)}`, version: hex(16), pages: '1-2' });

// Two keys of one app write a version of two pages: the first key's page sent, the first key revoked, the second key's page sent and the
// version completed by it. Its first stage holds each page to its own writer: the revoked key's page refused, credential_revoked, and the
// version whole with it, both writes' namespaces retired; the control, no revocation, commits both. @lesson -- red with the commit
// holding the stage's job's key alone (gateWriters made `gate`): the version committed, the revoked key's page in it.
for (const revoked of [true, false]) {
    test(`a version two keys wrote, ${revoked ? 'the first key revoked before the second completed it: refused whole, credential_revoked' : 'neither key revoked: both pages committed'}`, WAITS, async () => {
        const w = await stageWorld(s);
        const first = await stageKey(s, w);
        const second = await sameAppKey(w, first);
        const page = twoPages();
        const one = await receive(s, w, { content: 'TEST Page one, sent by the first key.', key: first, page: { ...page, number: 1 } });
        if (revoked) await keyRevoked(s, first);
        const two = await receive(s, w, { content: 'TEST Page two, sent by the second key, which completes the version.', key: second, page: { ...page, number: 2 } });
        assert.equal(one.documentId, two.documentId, 'the control: one document of the app');
        const namespaces = [await namespaceOf(one), await namespaceOf(two)];
        const [job] = await claimed(s, [stageJob(two, 1)]);
        assert.equal(job!.keyId, second.keyId, 'the control: the first stage\'s job the completing key\'s');
        assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), job!), revoked ? { kind: 'refused', outcome: { reason: 'credential_revoked' } } : { kind: 'committed', written: 2 });
        const end = revoked ? { state: 'refused', outcome: { reason: 'credential_revoked' }, request: false } : { state: 'succeeded', outcome: { written: 1 }, request: false };
        assert.deepEqual([await jobOf(one.jobId), await jobOf(two.jobId)], [end, end], 'each page, as its client reads it');
        assert.deepEqual(await Promise.all(namespaces.map(async (ns) => (await writeOf(ns)).rows)), revoked ? [0, 0] : [1, 1], 'each write retired where the version is refused');
        assert.deepEqual(await passagesOf(two), revoked ? [] : [
            [1, 'TEST Page one, sent by the first key.'], [1, 'TEST Page two, sent by the second key, which completes the version.'],
        ]);
    });
}

// Two pages each sent alone, by two keys, the second's revoked before either stage runs: its own first stage, whose job is that key's, takes
// the other key's page and refuses its own, counted; and the version's next stage acts under the writer of the newest page its first stage
// took, which holds, and commits. @lesson -- red with the next stage enqueued under the first stage's job's own key (enqueueNext given no
// writer): stage 2 refused; and red with a page sent alone refusing the one sent alone before it.
test('two pages sent alone, the newest\'s key revoked: the other key\'s page committed by its stage, and the later stages under that key, which holds', WAITS, async () => {
    const w = await stageWorld(s);
    const first = await stageKey(s, w);
    const second = await sameAppKey(w, first);
    const sourceDoc = `pdf_${hex(8)}`;
    const one = await receive(s, w, { content: `TEST Page one of the minutes, which ${HER} chaired, sent by the second key.`, key: second, page: { sourceDoc, number: 1 } });
    const two = await receive(s, w, { content: 'TEST Page two, sent by the first key.', key: first, page: { sourceDoc, number: 2 } });
    await keyRevoked(s, first);
    const ns = await namespaceOf(two);
    const [, job] = await claimed(s, [stageJob(one, 1), stageJob(two, 1)]);
    assert.equal(job!.keyId, first.keyId, 'the control: the first stage\'s job the revoked key\'s');
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), job!), { kind: 'committed', written: 1, pagesRefused: 1 });
    assert.deepEqual(await stageJobsOf(two), [[1, 'succeeded', { written: 1, pagesRefused: 1 }], [2, 'queued', null]], 'the stage\'s own end, the page it refused counted');
    assert.deepEqual([await jobOf(one.jobId), await jobOf(two.jobId)], [
        { state: 'succeeded', outcome: { written: 1 }, request: false }, { state: 'refused', outcome: { reason: 'credential_revoked' }, request: false },
    ]);
    assert.equal((await writeOf(ns)).rows, 0, 'the revoked key\'s write retired');
    const [next] = await claimed(s, [stageJob(two, 2)]);
    assert.deepEqual([next!.actorKind, next!.keyId], ['api_key', second.keyId], 'the next stage the newest taken page\'s writer\'s');
    assert.equal((await runStageTwo(laterPorts(w, s.db, laterDoubles(PERSONS)), next!)).kind, 'committed');
});

// A key held by an administrator whose grant is revoked, no revocation of the key written: the commit reads the holder's grant gone, and
// that key's page is refused, credential_revoked: with its version, sent whole; alone, sent alone, the page of the owner's key committed.
// @lesson -- red with every writer's credential admitted at the commit (gateWriters deciding none refused): the page of the key whose
// holder lost the right committed.
for (const whole of [true, false]) {
    test(`a page whose key's holder lost the grant, its key not revoked, sent ${whole ? 'in a version whole: refused, credential_revoked, and the owner\'s key\'s page with it' : 'alone: refused, credential_revoked; the owner\'s key\'s page committed'}`, WAITS, async () => {
        const w = await stageWorld(s);
        const owners = await stageKey(s, w);
        const administrator = `TEST-administrator-${w.projectId}`;
        await apiKeyWorld(s).admin(w.projectId, administrator, w.owner);
        const granted = await sameAppKey(w, owners, { heldBy: administrator });
        const page = whole ? twoPages() : { sourceDoc: `pdf_${hex(8)}` };
        const one = await receive(s, w, { content: 'TEST Page one, sent by the administrator\'s key.', key: granted, page: { ...page, number: 1 } });
        const two = await receive(s, w, { content: 'TEST Page two, sent by the owner\'s key.', key: owners, page: { ...page, number: 2 } });
        await s.sql`UPDATE core.project_admins SET revoked_at = granted_at, revoked_by = ${w.owner} WHERE project_id = ${w.projectId} AND subject = ${administrator}`;
        const jobs = await claimed(s, [...(whole ? [] : [stageJob(one, 1)]), stageJob(two, 1)]);
        const refused = { state: 'refused', outcome: { reason: 'credential_revoked' }, request: false };
        assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), jobs.at(-1)!), whole ? { kind: 'refused', outcome: refused.outcome } : { kind: 'committed', written: 1, pagesRefused: 1 });
        assert.deepEqual([await jobOf(one.jobId), await jobOf(two.jobId)], [refused, whole ? refused : { state: 'succeeded', outcome: { written: 1 }, request: false }]);
    });
}

// A page sent alone by the first key, a version of its own; the same page sent alone again by the second key, the next version; the first
// key revoked. Version 2's first stage takes the second key's write and ends the first's, which it supersedes, refused by its own key,
// credential_revoked -- never the success older_version --, in one transaction, no restart. @lesson -- red with the writes a commit
// supersedes ended a success whatever their writer (stageOne.ts, the superseded writes left out of refusedEnds): succeeded, older_version.
test('a write a version supersedes, its key revoked, ends refused, credential_revoked, not succeeded older_version: in one transaction', WAITS, async () => {
    const w = await stageWorld(s);
    const first = await stageKey(s, w);
    const second = await sameAppKey(w, first);
    const sourceDoc = `pdf_${hex(8)}`;
    const v1 = await receive(s, w, { content: 'TEST Page one, first written by the first key.', page: { sourceDoc, number: 1 }, key: first });
    const v2 = await receive(s, w, { content: 'TEST Page one, written again by the second key.', page: { sourceDoc, number: 1 }, key: second });
    assert.deepEqual([v2.documentId, v1.version, v2.version], [v1.documentId, 1, 2], 'the control: one document, a version each');
    await keyRevoked(s, first);
    const [, newer] = await claimed(s, [stageJob(v1, 1), stageJob(v2, 1)]);
    const { db, ended } = watched(s.db);
    assert.deepEqual(await runStageOne(firstPorts(w, db, embedder()), newer!), { kind: 'committed', written: 1, pagesRefused: 1 });
    assert.deepEqual([await jobOf(v1.jobId), await jobOf(v2.jobId)], [
        { state: 'refused', outcome: { reason: 'credential_revoked' }, request: false }, { state: 'succeeded', outcome: { written: 1 }, request: false },
    ], 'the superseded write refused by its own key, the newer taken');
    assert.deepEqual(ended, ['committed'], 'one transaction: no restart');
});

// A version sent whole by the second key, and a page of another list under it by the first: the first key revoked, that page ends refused,
// credential_revoked, as its writer's own gate refuses it; the control, the first key holding, ends it succeeded, another_list. The version
// commits either way. @lesson -- red with the pages of another list ended a success whatever their writer: succeeded, another_list.
for (const revoked of [true, false]) {
    test(`a page of another list by a key ${revoked ? 'revoked' : 'holding'}, under a version another key commits: ${revoked ? 'refused, credential_revoked' : 'succeeded, another_list'}`, WAITS, async () => {
        const w = await stageWorld(s);
        const first = await stageKey(s, w);
        const second = await sameAppKey(w, first);
        const page = twoPages();
        const one = await receive(s, w, { content: 'TEST Page one of the minutes.', page: { ...page, number: 1 }, key: second });
        const other = await receive(s, w, { content: 'TEST A page of another list.', page: { ...page, number: 3, pages: '1-3' }, key: first });
        const two = await receive(s, w, { content: 'TEST Page two of the minutes.', page: { ...page, number: 2 }, key: second });
        assert.equal(other.version, two.version, 'the control: the page of another list held under the version');
        if (revoked) await keyRevoked(s, first);
        const [job] = await claimed(s, [stageJob(two, 1)]);
        assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), job!), { kind: 'committed', written: 2, ...(revoked ? { pagesRefused: 1 } : {}) });
        assert.deepEqual(await jobOf(other.jobId), revoked ? { state: 'refused', outcome: { reason: 'credential_revoked' }, request: false }
            : { state: 'succeeded', outcome: { written: 0, unchanged: 'another_list' }, request: false }, 'the page of another list');
        assert.deepEqual([await jobOf(one.jobId), await jobOf(two.jobId)].map((j) => j.state), ['succeeded', 'succeeded']);
    });
}

// Two pages by two keys, one version: its commit reads both keys' facts in one statement of its transaction, as it reads one key's,
// whatever the number of its pages' writers. @lesson -- red with a statement for each writer (gateWriters reading each key apart): two.
test('a version two keys wrote reads both keys\' facts in one statement of its commit', WAITS, async (t) => {
    const w = await stageWorld(s);
    const first = await stageKey(s, w);
    const second = await sameAppKey(w, first);
    const page = twoPages();
    await receive(s, w, { content: 'TEST Page one, sent by the first key.', key: first, page: { ...page, number: 1 } });
    const two = await receive(s, w, { content: 'TEST Page two, sent by the second key.', key: second, page: { ...page, number: 2 } });
    const [job] = await claimed(s, [stageJob(two, 1)]);
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const log = await statementLog(url.toString());
    t.after(() => log.close());
    const logged = connectDatabase(log.url, { max: 1 });
    t.after(() => logged.close());
    log.clear();
    assert.deepEqual(await runStageOne(firstPorts(w, logged.db, embedder()), job!), { kind: 'committed', written: 2 });
    const facts = log.statements().filter((text) => text.includes('"api_keys"') && /for share/i.test(text));
    assert.equal(facts.length, 1, `the keys' facts in one statement:\n${facts.join('\n')}`);
});

// A version of two pages by two keys replacing one the second key wrote: the first key's end comes while the stage waits, after its gate,
// on a passage of the version it replaces, which a writer holds. Compared again just before the COMMIT, the first key's page is refused,
// credential_revoked, and the stage, which reads again, refuses the version whole, the one before it left as it was; the control, the key
// open at the COMMIT, commits both. @lesson -- red with that comparison taken out (gateWriters' check before the COMMIT): both committed.
for (const ends of [true, false]) {
    test(`a key whose end comes while its page's stage waits after its gate: ${ends ? 'its page refused at the COMMIT, credential_revoked, the version read again and refused whole' : 'the control, the key open at the COMMIT, both pages committed'}`, WAITS, async (t) => {
        const w = await stageWorld(s);
        const second = await stageKey(s, w);
        const first = await sameAppKey(w, second, { endsAt: new Date(AT.getTime() + 60_000) });
        const before = twoPages();
        await receive(s, w, { content: 'TEST The first version, page one.', key: second, page: { ...before, number: 1 } });
        const old = await receive(s, w, { content: 'TEST The first version, page two.', key: second, page: { ...before, number: 2 } });
        const [replaced] = await claimed(s, [stageJob(old, 1)]);
        assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), replaced!), { kind: 'committed', written: 2 }, 'the control: the version before committed');
        const page = { ...before, version: hex(16) };
        const one = await receive(s, w, { content: 'TEST The second version, page one, by the key that ends.', key: first, page: { ...page, number: 1 } });
        const two = await receive(s, w, { content: 'TEST The second version, page two.', key: second, page: { ...page, number: 2 } });
        const [, job] = await claimed(s, [stageJob(old, 2), stageJob(two, 1)]);
        const passage = await holding(t, 'SELECT 1 FROM core.passages WHERE document_id = $1 AND ordinal = 1', two.documentId);
        let clock = new Date(AT.getTime() + 59_000);
        const attempt = runStageOne({ ...firstPorts(w, s.db, embedder()), now: () => clock }, job!);
        attempt.catch(() => {});
        await lockWaits(t, s, 1, 'the stage, after its gate, on a passage of the version it replaces', attempt);
        if (ends) clock = new Date(AT.getTime() + 120_000);
        passage.release();
        await passage.done;
        assert.deepEqual(await attempt, ends ? { kind: 'refused', outcome: { reason: 'credential_revoked' } } : { kind: 'committed', written: 2 });
        const end = ends ? { state: 'refused', outcome: { reason: 'credential_revoked' }, request: false } : { state: 'succeeded', outcome: { written: 1 }, request: false };
        assert.deepEqual([await jobOf(one.jobId), await jobOf(two.jobId)], [end, end]);
        assert.deepEqual(await passagesOf(two), ends ? [[1, 'TEST The first version, page one.'], [1, 'TEST The first version, page two.']]
            : [[2, 'TEST The second version, page one, by the key that ends.'], [2, 'TEST The second version, page two.']]);
    });
}
