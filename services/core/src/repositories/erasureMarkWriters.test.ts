// The route's second statement under the project's erasure mark (maskedIngest.ts, page_mark; the mark's rule, sealedIngestFacts.ts,
// erasureMarkHeld), each order with a person's erasure (storeErasure.ts, erasePerson) run on two connections of the product's client, at
// READ COMMITTED. Every project has the row of its mark, made with it; the statement holds it FOR SHARE after its Space and before every
// row it writes -- an erasure in flight waited for, the mark it left read -- and compares the page's mark with it, nothing behind the two.
// A page masked before an erasure claims nothing, names nothing on its session and is refused at its receipt, keeping nothing it carried,
// at a project's first erasure as at any other; an erasure that waited takes what the statement wrote; a project with no row is refused; two pages of a project
// wait for neither, each claiming a name the registry holds or one it does not; the statement stays one statement of two round trips. The persons are invented: she has two identities, one the
// registry holds, one a page proposes first. Waits are provoked and read where the server says them, never slept on. Needs a server.
import { after, before, test, type TestContext } from 'node:test';
import { waitsOf } from './testing/waits.ts';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { connectDatabase } from '../../../../packages/db/src/index.ts';
import { inClientForm } from '../../../../packages/masker-wire/src/index.ts';
import { BASE_VOCABULARY } from '../catalog/typeContract.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { recordTypes } from '../schema/index.ts';
import { enqueueMaskedIngest, type MaskedEnqueue, type MaskedEnqueued } from './maskedIngest.ts';
import { ErasureMarkMissing } from './sealedIngestFacts.ts';
import { erasePerson, type ClearFormsRewrite, type PersonErasureReport } from './storeErasure.ts';
import { heldRelay } from './testing/heldRelay.ts';
import { receiptTicketOf, sealedFor } from './testing/maskedJob.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { statementLog } from './testing/statementLog.ts';
import { AT, WAITS, catalogChanged, claimed, embedder, firstPorts, lockWaits, markTaken, reachedBy, stageJob, stageWorld, type StageWorld } from './testing/stageWorld.ts';
import { within } from '../../../../tools/tests/testing/within.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

/** Hers: one identity the registry holds once a page named it, one a page proposes first. His, and theirs, stay; nobody is named by any row. */
const HER = `[PERSON_${'a1'.repeat(8)}]`;
const HER_NEW = `[PERSON_${'a3'.repeat(8)}]`;
const HIM = `[PERSON_${'b2'.repeat(8)}]`;
const THEM = `[PERSON_${'c6'.repeat(8)}]`;
const NOBODY = `[PERSON_${'d4'.repeat(8)}]`;
/** A key of a name of hers left in clear: an erasure that has one asks the masker to rewrite the catalog's texts. */
const HER_KEY = `ek1_${'e5'.repeat(16)}`;
const idOf = (tag: string): string => /^\[[A-Z]+_([0-9a-f]+)\]$/.exec(tag)![1]!;

const hex = (bytes: number) => randomBytes(bytes).toString('hex');

/** The masker, which an erasure by tags alone never asks. */
const noMasker: ClearFormsRewrite = async () => { throw new Error('the masker is asked nothing: she is erased by her tags'); };

/** A person erased from the world's project by her tags, and her key where a masker is given. */
const erase = (w: StageWorld, tags: readonly string[], masker: ClearFormsRewrite = noMasker, db = s.db): Promise<PersonErasureReport> =>
    erasePerson(db, { projectId: w.projectId, tags, erasureKeys: masker === noMasker ? [] : [HER_KEY], pieceKeys: [] }, masker);

/** A world of the stages' (testing/stageWorld.ts), its catalog the base vocabulary's, and its mark moved to 1 by an erasure of nobody unless `first`: at 0, never erased. */
async function world(first = false): Promise<StageWorld> {
    const w = await stageWorld(s);
    await s.db.insert(recordTypes).values(BASE_VOCABULARY.map((type) => ({ ...type, projectId: w.projectId })));
    if (!first) assert.equal((await erase(w, [NOBODY])).mark, 1, 'the project\'s mark moved');
    return w;
}

/** A barrier a lesson opens, or its end. */
function barrier(t: TestContext): { readonly opened: Promise<void>; open(): void } {
    let open!: () => void;
    const opened = new Promise<void>((resolve) => { open = resolve; });
    t.signal.addEventListener('abort', () => open(), { once: true });
    return { opened, open };
}

/**
 * An erasure held after it moved the mark: its key asks the masker to rewrite a type written again since it read the catalog ahead
 * (catalogChanged), which it does, changing nothing, once let go -- the mark moved, her documents and the catalog locked, her rows not read yet.
 */
async function heldErasure(t: TestContext, w: StageWorld, tags: readonly string[]) {
    const reached = barrier(t);
    const gate = barrier(t);
    let held = false;
    const masker: ClearFormsRewrite = async (texts) => {
        if (!held && await markTaken(s, w.projectId)) { held = true; reached.open(); await gate.opened; }
        return texts.map(({ text }) => ({ text, pieceKeys: [], entries: [] }));
    };
    const report = erase(w, tags, masker, catalogChanged(s, w.projectId));
    await Promise.race([reached.opened, report.then(() => { throw new Error('the erasure ended before the masker was asked'); })]);
    return { report, release: () => gate.open() };
}

/** The world's Space's row held FOR NO KEY UPDATE, as a rotation's update holds it, in a transaction kept open until `finish`. */
async function heldSpace(t: TestContext, w: StageWorld) {
    const gate = barrier(t);
    const locked = barrier(t);
    const done = s.sql.begin(async (q) => {
        await q`SELECT 1 FROM core.clusters WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId} FOR NO KEY UPDATE`;
        locked.open();
        await gate.opened;
    });
    await locked.opened;
    return { finish: async () => { gate.open(); await done; } };
}

/** The route's statement in a transaction of the suite's, held open after it answered until `finish`, then committed; its backend's pid. */
function heldStatement(t: TestContext, input: MaskedEnqueue) {
    const gate = barrier(t);
    let ran!: (answer: MaskedEnqueued) => void;
    const answered = new Promise<MaskedEnqueued>((resolve) => { ran = resolve; });
    let began!: (pid: number) => void;
    const pid = new Promise<number>((resolve) => { began = resolve; });
    const done = s.db.transaction(async (tx) => {
        began(await backendOf(tx));
        ran(await enqueueMaskedIngest(tx, input));
        await gate.opened;
    });
    done.catch(() => {});
    return { answered, pid: begunBy(pid, done), finish: async () => { gate.open(); await done; } };
}

/** The pid of the backend a transaction of the suite's runs on. */
const backendOf = async (tx: Parameters<Parameters<typeof s.db.transaction>[0]>[0]): Promise<number> =>
    Number((await tx.execute<{ pid: number }>(sql`SELECT pg_catalog.pg_backend_pid() AS pid`))[0]!.pid);

/** `pid` once its transaction has begun, or that transaction's failure where it ends first. */
async function begunBy(pid: Promise<number>, done: Promise<unknown>): Promise<number> {
    await reachedBy(pid.then(() => {}), done, 'its backend\'s pid');
    return pid;
}

/** The route's statement for a page sent alone of `sourceDoc`, naming `tags`, masked under `mark`: a version of its own, complete at once. */
async function pageOf(w: StageWorld, tags: readonly string[], at: { readonly mark: number; readonly sourceDoc?: string; readonly number?: number }): Promise<MaskedEnqueue> {
    const memoryId = inClientForm(hex(16));
    const sourceDoc = at.sourceDoc ?? `pdf_${hex(8)}`;
    const pageNumber = at.number ?? 1;
    return {
        writing: { speaker: 'person', source: 'document', host: null }, jobId: `job_${hex(16)}`, projectId: w.projectId, clusterId: w.clusterId, memoryId, actor: { kind: 'subject', subject: w.writer },
        idempotencyKeyDigest: hex(32), projectIncarnationId: w.incarnation, at: AT, sealed: sealedFor(tags), erasureMark: at.mark,
        registryGeneration: 0, receiptTicket: await receiptTicketOf(s.db),
        request: { source: { type: 'text', content: `TEST A page that names ${tags.length === 0 ? 'nobody' : tags.join(' and ')}.`, memoryId,
            entityAnchors: [...tags], pageMetadata: { sourceDoc, pageNumber, docType: 'pdf' } } },
        page: { sourceDoc, pageNumber, version: null, closes: null },
    };
}

/** The statement's answer, asserted a write's as any page's: enqueued, its version's first stage queued. */
function written(answer: MaskedEnqueued, what: string): void {
    assert.ok(answer.ok && answer.named.enqueued && answer.named.state === 'queued', `${what}: ${JSON.stringify(answer)}`);
}

/** The statement's answer to a page masked before an erasure: its job written, and refused at once. */
function refusedAtReceipt(answer: MaskedEnqueued, what: string): void {
    assert.ok(answer.ok && answer.named.enqueued && answer.named.state === 'refused', `${what}: ${JSON.stringify(answer)}`);
}

/** A page's job refused at its receipt, masked under `mark`: nothing it carried kept. */
const refusedRow = (mark: string) => ({ state: 'refused', erasure_mark: mark, held: false, outcome: { reason: 'masked_before_an_erasure' } });

const identitiesOf = async (w: StageWorld) => (await s.sql<{ entity_id: string }[]>`SELECT entity_id FROM core.entity_identity
    WHERE project_id = ${w.projectId} ORDER BY entity_id`).map((row) => row.entity_id);
const sessionOf = async (w: StageWorld, page: MaskedEnqueue) => (await s.sql<{ session_known: string[] }[]>`SELECT session_known FROM core.documents
    WHERE project_id = ${w.projectId} AND source_doc = ${page.page!.sourceDoc}`)[0]?.session_known;
const jobOf = async (jobId: string) => (await s.sql<Array<{ state: string; erasure_mark: string | null; held: boolean; outcome: { reason?: string } | null }>>`
    SELECT state, erasure_mark::text, request IS NOT NULL AND type_map IS NOT NULL AND tier3_ns IS NOT NULL AND sealed IS NOT NULL AS held, outcome
    FROM core.ingest_jobs WHERE job_id = ${jobId}`)[0];
const namespaceOf = async (w: StageWorld, page: MaskedEnqueue) => (await s.sql`SELECT 1 FROM core.tier3_namespaces
    WHERE project_id = ${w.projectId} AND ns = ${page.sealed.namespace}`).length;
const markOf = async (w: StageWorld) => (await s.sql<{ mark: string }[]>`SELECT mark FROM core.erasure_marks WHERE project_id = ${w.projectId}`)
    .map((row) => Number(row.mark));
const rowsOf = async (w: StageWorld) => (await s.sql<Array<{ documents: number; jobs: number; namespaces: number }>>`SELECT
    (SELECT count(*) FROM core.documents WHERE project_id = ${w.projectId})::int AS documents,
    (SELECT count(*) FROM core.ingest_jobs WHERE project_id = ${w.projectId})::int AS jobs,
    (SELECT count(*) FROM core.tier3_namespaces WHERE project_id = ${w.projectId})::int AS namespaces`)[0];

/** The first stage of the version `page` completed, claimed with the queue's other jobs and run on the suite's client: what it came to. */
async function firstStage(w: StageWorld, page: MaskedEnqueue) {
    const [row] = await s.sql<Array<{ document_id: string; document_version: number }>>`SELECT document_id, document_version FROM core.ingest_jobs WHERE job_id = ${page.jobId}`;
    const queued = (await s.sql<{ job_id: string }[]>`SELECT job_id FROM core.ingest_jobs WHERE state = 'queued'`).map((r) => r.job_id);
    const job = (await claimed(s, queued)).find((j) => j.jobId === stageJob({ documentId: row!.document_id, version: row!.document_version }, 1));
    assert.ok(job !== undefined, 'the version\'s first stage, queued by the page that completed it');
    return runStageOne(firstPorts(w, s.db, embedder()), job);
}

/** A document of the world's whose first version, a page naming her and him, its first stage committed: one an erasure of her locks. */
async function hersStaged(w: StageWorld, sourceDoc: string): Promise<void> {
    const first = await pageOf(w, [HER, HIM], { mark: 1, sourceDoc });
    written(await enqueueMaskedIngest(s.db, first), 'her document\'s first page');
    assert.equal((await firstStage(w, first)).kind, 'committed', 'her document\'s first version, staged');
}

// ------------------------------------------------------------------------------------------------ the route's lock

// @lesson -- an erasure in flight: the statement waits on the mark's row the erasure holds, and once the erasure has committed reads the
// mark it left: a page masked before it claims no identity -- hers, his -- and names none on its document's session; its job is refused
// at once, masked_before_an_erasure, keeping nothing it carried and reserving no namespace; its version's first stage brings nothing.
// Red with the lock taken out, or the mark compared with the snapshot's: claimed and named past the erasure.
test('the route\'s lock: a statement that waits on the mark\'s row while an erasure commits claims nothing and names nothing; the page refused at its receipt, nothing it carried kept', WAITS, async (t) => {
    const w = await world();
    const page = await pageOf(w, [HER_NEW, HIM], { mark: 1 });
    const erasure = await heldErasure(t, w, [HER, HER_NEW]);
    const running = enqueueMaskedIngest(s.db, page);
    await lockWaits(t, s, 1, 'the statement on the mark the erasure holds', running);
    erasure.release();
    assert.deepEqual([(await erasure.report).mark, (await erasure.report).attempts], [2, 1], 'the erasure committed, once');
    refusedAtReceipt(await running, 'the page masked before the erasure');
    assert.deepEqual(await identitiesOf(w), [], 'no identity claimed: neither hers nor his');
    assert.deepEqual(await sessionOf(w, page), [], 'no name on the document\'s session');
    assert.deepEqual([await jobOf(page.jobId), await namespaceOf(w, page)], [refusedRow('1'), 0],
        'refused under the mark it was masked under, its content and namespace never kept');
    assert.deepEqual(await firstStage(w, page), { kind: 'refused', outcome: { reason: 'masked_before_an_erasure' } });
    assert.deepEqual([await jobOf(page.jobId), await namespaceOf(w, page)], [refusedRow('1'), 0], 'as its receipt left it');
});

// @lesson -- the row it waited on another: a statement whose snapshot came before an erasure's commit, waiting past it on its Space's
// row, as a rotation holds it, reads the mark the erasure left once it holds the mark after the Space: nothing claimed, nothing named.
// Red with the lock taken out, or the mark compared with the snapshot's: claimed and named past the erasure.
test('the route\'s lock: a statement that waits on its Space\'s row while an erasure commits reads the mark the erasure left: nothing claimed, nothing named, its job refused at once', WAITS, async (t) => {
    const w = await world();
    const page = await pageOf(w, [HER_NEW, HIM], { mark: 1 });
    const space = await heldSpace(t, w);
    const running = enqueueMaskedIngest(s.db, page);
    await lockWaits(t, s, 1, 'the statement on its Space', running);
    assert.equal((await erase(w, [HER, HER_NEW])).mark, 2, 'the erasure committed while the statement waits, waiting on nothing');
    await space.finish();
    refusedAtReceipt(await running, 'the page masked before the erasure');
    assert.deepEqual([await identitiesOf(w), await sessionOf(w, page)], [[], []], 'nothing claimed, nothing named');
    assert.deepEqual(await jobOf(page.jobId), refusedRow('1'), 'refused under the mark it was masked under');
});

// ------------------------------------------------------------------------------------------------ the row, made with its project

// @lesson -- every project has the row of its erasure mark, made with it at its commit (core.erasure_mark_born): one written by plain
// SQL has it at 0; one made and deleted in one transaction commits, and with no row; its delete takes it. A project made by the route
// that creates projects has it too (tools/creation/creation.test.ts). Red with the trigger out: no row.
test('every project has its row of the erasure mark: made with it at 0 by plain SQL, none for one made and deleted in one transaction, gone with its project', async () => {
    const rows = async (projectId: string) => (await s.sql<{ mark: string }[]>`SELECT mark FROM core.erasure_marks WHERE project_id = ${projectId}`).map((row) => Number(row.mark));
    const w = await stageWorld(s);
    assert.deepEqual(await rows(w.projectId), [0], 'written by plain SQL');
    const gone = `prj_gone_${hex(4)}`;
    await s.sql.begin(async (q) => {
        await q`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${gone}, ${w.owner}, 'TEST made and deleted')`;
        await q`DELETE FROM core.projects WHERE project_id = ${gone}`;
    });
    assert.deepEqual(await rows(gone), [], 'made and deleted in one transaction: committed, and no row');
    await s.sql`DELETE FROM core.projects WHERE project_id = ${w.projectId}`;
    assert.deepEqual(await rows(w.projectId), [], 'its delete takes its row');
});

// @lesson -- the project's first erasure, like any other: the row of its mark was made with it, at 0, and a statement that waits on its
// Space while the first erasure commits holds the row after it and reads the mark it left: a page masked under 0 claims nothing and names
// nothing, its job refused at once, and its version's first stage refuses it. Red with the row not made with the project.
test('the project\'s first erasure, like any other: a statement that waits on its Space while it commits holds the row its project was made with and reads the mark it left; nothing claimed, nothing named, the page refused', WAITS, async (t) => {
    const w = await world(true);
    assert.deepEqual(await markOf(w), [0], 'the row its project was made with, no erasure yet');
    const page = await pageOf(w, [HER_NEW, HIM], { mark: 0 });
    const space = await heldSpace(t, w);
    const running = enqueueMaskedIngest(s.db, page);
    await lockWaits(t, s, 1, 'the statement on its Space', running);
    assert.equal((await erase(w, [HER, HER_NEW])).mark, 1, 'the project\'s first erasure, waiting on nothing');
    await space.finish();
    refusedAtReceipt(await running, 'the page masked before the erasure');
    assert.deepEqual([await identitiesOf(w), await sessionOf(w, page)], [[], []], 'nothing claimed, nothing named');
    assert.deepEqual(await firstStage(w, page), { kind: 'refused', outcome: { reason: 'masked_before_an_erasure' } });
});

// ------------------------------------------------------------------------------------------------ a row that is missing

// @lesson -- the project's row of its mark taken away by hand, a broken database, never a mark of 0: the route's statement holds no row,
// writes nothing -- no identity, no document, no job, no namespace -- and says so (ErasureMarkMissing), which the route answers 500; its
// doors refuse it before, where they read it (receiptMark.test.ts, tools/sealed/erasureMark.test.ts). An erasure of her there erases
// nothing and says so, its row left missing; one of a project that is not there finds nothing and names no mark, as it does. Red with
// the 0 back where the statement holds the mark, and with the erasure's row written again before its attempts.
test('the row of the mark taken away: the route\'s statement writes nothing and says so, an erasure erases nothing and says so; a project not there, no mark', WAITS, async () => {
    const w = await world();
    const doc = `pdf_${hex(8)}`;
    await hersStaged(w, doc);
    const hers = async () => (await s.sql`SELECT 1 FROM core.passages WHERE project_id = ${w.projectId} AND ${HER} = ANY (tags)`).length;
    const staged = { identities: await identitiesOf(w), rows: await rowsOf(w), hers: await hers() };
    assert.ok(staged.hers > 0, 'the control: a passage of hers, staged');
    await s.sql`DELETE FROM core.erasure_marks WHERE project_id = ${w.projectId}`;
    await assert.rejects(enqueueMaskedIngest(s.db, await pageOf(w, [HER_NEW, THEM], { mark: 1 })), ErasureMarkMissing);
    await assert.rejects(erase(w, [HER, HER_NEW]), ErasureMarkMissing);
    assert.deepEqual({ identities: await identitiesOf(w), rows: await rowsOf(w), hers: await hers() }, staged, 'nothing written, nothing erased');
    assert.deepEqual(await markOf(w), [], 'and no row written');
    const absent = await erasePerson(s.db, { projectId: `prj_absent_${hex(4)}`, tags: [HER], erasureKeys: [], pieceKeys: [] }, noMasker);
    assert.deepEqual([absent.mark, absent.attempts, absent.rewritten.passages], [null, 1, 0], 'a project not there: nothing of it, no mark');
});

// ------------------------------------------------------------------------------------------------ the route's comparison

// @lesson -- a page masked before an erasure that committed before its statement began: the statement holds the row, at the mark the
// erasure left, which any read of it would see, and compares the page's mark with it: nothing claimed, nothing named, its job refused at
// once. Red with the comparison taken out, the lock kept: her identity claimed and her name on the session past the erasure.
test('the route\'s comparison: a page masked before an erasure committed before its statement claims nothing and names nothing', WAITS, async () => {
    const w = await world();
    const page = await pageOf(w, [HER_NEW, HIM], { mark: 1 });
    assert.equal((await erase(w, [HER, HER_NEW])).mark, 2, 'the erasure committed, the page masked under 1');
    refusedAtReceipt(await enqueueMaskedIngest(s.db, page), 'the page masked before the erasure');
    assert.deepEqual([await identitiesOf(w), await sessionOf(w, page)], [[], []], 'nothing claimed, nothing named');
    assert.deepEqual(await jobOf(page.jobId), refusedRow('1'), 'refused under the mark it was masked under, nothing it carried kept');
});

// @lesson -- the comparison is equality, a stage's (documentStages.ts, #markHeld): a page masked under a mark ahead of the project's -- as
// one masked in a project made again under its id, its row of the mark at 0 again -- claims nothing and names nothing, refused at once
// under its own mark. Red with the page's mark taken as fresh where it is at least the project's: her identity claimed.
test('the route\'s comparison is equality: a page masked under a mark ahead of the project\'s claims nothing and names nothing', WAITS, async () => {
    const w = await world();
    const page = await pageOf(w, [HER_NEW, HIM], { mark: 2 });
    assert.deepEqual(await markOf(w), [1], 'the project\'s mark behind the page\'s');
    refusedAtReceipt(await enqueueMaskedIngest(s.db, page), 'the page masked under a mark ahead');
    assert.deepEqual([await identitiesOf(w), await sessionOf(w, page)], [[], []], 'nothing claimed, nothing named');
    assert.deepEqual(await jobOf(page.jobId), refusedRow('2'), 'refused under the mark it was masked under');
    assert.deepEqual((await firstStage(w, page)).kind, 'refused', 'its version\'s first stage brings nothing');
});

// ------------------------------------------------------------------------------------------------ the other order, and after

// @lesson -- the other order: the statement holds the mark FOR SHARE until it commits, so the erasure's move waits for it, then finds what
// it wrote: the page held for its version -- ended, masked_before_an_erasure, its content dropped -- and the names it merged into its
// document's session, cleared on the document the erasure locks. Her identity the statement claimed stays, the registry's entries being
// the erasure's step of her identities' (identityClasses.ts, eraseIdentities).
test('the other order: the statement holds the mark, the erasure waits for its commit, then takes what it wrote: its held page ended, its session\'s names cleared', WAITS, async (t) => {
    const w = await world();
    const doc = `pdf_${hex(8)}`;
    await hersStaged(w, doc);
    const page = await pageOf(w, [HER_NEW], { mark: 1, sourceDoc: doc, number: 2 });
    const statement = heldStatement(t, page);
    written(await statement.answered, 'a page of her document, masked under the mark');
    assert.ok((await s.sql`SELECT 1 FROM core.erasure_marks WHERE project_id = ${w.projectId}`).length === 1);
    let erasedYet = false;
    const erasure = erase(w, [HER, HER_NEW]).finally(() => { erasedYet = true; });
    await lockWaits(t, s, 1, 'the erasure\'s move of the mark on the statement\'s hold', erasure);
    assert.equal(erasedYet, false, 'the erasure waits for the statement');
    await statement.finish();
    const report = await erasure;
    assert.deepEqual([report.mark, report.attempts, report.pagesEnded], [2, 1, 1], 'once, the statement\'s held page among what it ended');
    assert.deepEqual(await jobOf(page.jobId), { state: 'refused', erasure_mark: '1', held: false, outcome: { reason: 'masked_before_an_erasure' } });
    assert.deepEqual(await sessionOf(w, page), [], 'the names the statement merged, cleared');
    assert.ok((await identitiesOf(w)).includes(idOf(HER_NEW)), 'her identity the statement claimed, for the erasure\'s unit');
});

// @lesson -- a page masked after an erasure, under the mark it left, is claimed as always: its identities, its names on its session, its
// first stage taking it. Red where the statement compares the page's mark with any but the project's.
test('a page masked after an erasure is claimed as always, and its first stage takes it', WAITS, async () => {
    const w = await world();
    assert.equal((await erase(w, [HER])).mark, 2);
    const page = await pageOf(w, [HER_NEW, HIM], { mark: 2 });
    written(await enqueueMaskedIngest(s.db, page), 'the page masked after the erasure');
    assert.deepEqual([await identitiesOf(w), await sessionOf(w, page)], [[idOf(HER_NEW), idOf(HIM)], [idOf(HER_NEW), idOf(HIM)]]);
    assert.equal((await firstStage(w, page)).kind, 'committed');
});

// ------------------------------------------------------------------------------------------------ the locks

// @lesson -- the locks' order: the erasure takes the mark's row, then her documents; the statement takes the mark after its Space and
// before any document's row. An erasure that holds the mark, then comes to the document a statement writes a page of, meets no
// deadlock: the statement waits on the mark holding no document's row, the erasure locks the document and commits at its first
// attempt, and the statement reads the mark it left. Red with the document's row locked before the mark: a deadlock Postgres breaks.
test('the locks\' order: an erasure holding the mark that comes to the document a statement writes in meets no deadlock, at its first attempt', WAITS, async (t) => {
    const w = await world();
    const doc = `pdf_${hex(8)}`;
    await hersStaged(w, doc);
    const erasure = await heldErasure(t, w, [HER, HER_NEW]);
    const page = await pageOf(w, [HER_NEW], { mark: 1, sourceDoc: doc, number: 2 });
    const running = enqueueMaskedIngest(s.db, page);
    await lockWaits(t, s, 1, 'the statement on the mark the erasure holds', running);
    erasure.release();
    const report = await erasure.report;
    assert.deepEqual([report.mark, report.attempts, report.rewritten.passages > 0], [2, 1, true], 'her document locked, its passages rewritten, at the first attempt');
    refusedAtReceipt(await running, 'the page masked before the erasure');
    assert.deepEqual([(await identitiesOf(w)).includes(idOf(HER_NEW)), await sessionOf(w, page)], [false, []], 'nothing claimed, nothing named');
});

// @lesson -- two pages of two documents of one project, each held open after its statement: neither waits for the other, in a project
// erased before -- each holding the mark FOR SHARE, claiming names the registry holds and naming them on its session -- and in one never
// erased, each naming 0; each commits. Red with the mark held FOR UPDATE.
test('two pages of two documents of one project: neither statement waits for the other, in a project erased before and in one never erased; both commit', WAITS, async (t) => {
    const both = async (w: StageWorld, tags: readonly string[], mark: number) => {
        const [one, two] = [heldStatement(t, await pageOf(w, [tags[0]!].filter(Boolean), { mark })), heldStatement(t, await pageOf(w, tags.slice(1), { mark }))];
        const answered = Promise.all([one.answered, two.answered]);
        const pids = await Promise.all([one.pid, two.pid]);
        while (!await within(answered.then(() => true), 5, false)) {
            assert.deepEqual(await waitsOf(s.sql, pids), [], 'a statement waits on a lock the other holds');
        }
        for (const answer of await answered) written(answer, 'each page');
        await one.finish();
        await two.finish();
    };
    const a = await world();
    written(await enqueueMaskedIngest(s.db, await pageOf(a, [HIM, THEM], { mark: 1 })), 'names the registry then holds');
    await both(a, [HIM, THEM], 1);
    assert.deepEqual(await identitiesOf(a), [idOf(HIM), idOf(THEM)].sort());
    const b = await world(true);
    await both(b, [], 0);
    assert.deepEqual([await markOf(b), (await rowsOf(b))?.documents], [[0], 2], 'both committed, the mark as its project was made');
});

/** The route's statement in a transaction held open after it answered, its backend's pid and its time beside: the locks it holds, read then. */
function heldPage(t: TestContext, input: MaskedEnqueue) {
    const gate = barrier(t);
    let ran!: (held: { readonly answer: MaskedEnqueued; readonly pid: number; readonly ms: number }) => void;
    const answered = new Promise<{ readonly answer: MaskedEnqueued; readonly pid: number; readonly ms: number }>((resolve) => { ran = resolve; });
    let began!: (pid: number) => void;
    const pid = new Promise<number>((resolve) => { began = resolve; });
    const done = s.db.transaction(async (tx) => {
        const own = await backendOf(tx);
        began(own);
        const at = performance.now();
        const answer = await enqueueMaskedIngest(tx, input);
        ran({ answer, pid: own, ms: performance.now() - at });
        await gate.opened;
    });
    done.catch(() => {});
    return { answered, pid: begunBy(pid, done), finish: async () => { gate.open(); await done; } };
}

/** The locks a backend holds, granted, by kind, relation and mode: what another statement could wait on. */
async function locksOf(pid: number): Promise<string[]> {
    const rows = await s.sql<Array<{ lock: string }>>`SELECT l.locktype || ' ' || COALESCE(l.relation::pg_catalog.regclass::text, '') || ' ' || l.mode AS lock
        FROM pg_catalog.pg_locks l WHERE l.pid = ${pid} AND l.granted AND l.locktype <> 'virtualxid' ORDER BY 1`;
    return rows.map((r) => r.lock);
}

// @lesson -- two pages of two documents of one project, each claiming a name the registry does not hold, each held open after its statement:
// neither waits for the other, neither blocks the other, and both commit, each name claimed; the locks each holds are its own rows' and its
// tables', and its time is its own. Red with a row of the project each claim of a new name locks to its commit.
test('two pages of two documents of one project, each claiming a name the registry does not hold: neither statement waits for the other; the locks each holds, and its time; both commit', WAITS, async (t) => {
    const w = await world(true);
    const [hers, his] = [`[PERSON_${hex(8)}]`, `[PERSON_${hex(8)}]`];
    const [one, two] = [heldPage(t, await pageOf(w, [hers], { mark: 0 })), heldPage(t, await pageOf(w, [his], { mark: 0 }))];
    const answered = Promise.all([one.answered, two.answered]);
    const pids = await Promise.all([one.pid, two.pid]);
    while (!await within(answered.then(() => true), 5, false)) {
        assert.deepEqual(await waitsOf(s.sql, pids), [], 'a statement waits on a lock the other holds');
    }
    const held = await answered;
    for (const { answer } of held) written(answer, 'each page');
    assert.deepEqual(await waitsOf(s.sql, pids), [], 'neither blocks the other while both are held, nor another backend');
    const locks = await Promise.all(held.map(({ pid }) => locksOf(pid)));
    t.diagnostic(`the locks each holds and its time: ${JSON.stringify(held.map(({ ms }, i) => ({ ms: Math.round(ms * 10) / 10, locks: locks[i] })))}`);
    for (const each of locks) assert.ok(!each.some((lock) => /registry|tuple/u.test(lock)), JSON.stringify(each));
    await one.finish();
    await two.finish();
    assert.deepEqual(await identitiesOf(w), [idOf(hers), idOf(his)].sort(), 'each name claimed');
});

// ------------------------------------------------------------------------------------------------ the cost

function url(): string {
    const u = new URL(maintenanceUrl());
    u.pathname = `/${s.name}`;
    return u.toString();
}

// @lesson -- the statement's cost, counted on the server's own log and at a relay: one statement and two round trips, in a project erased
// before and in one never erased, its lock and its comparison inside it. Red with a statement more.
test('the route\'s statement is one statement of two round trips, in a project erased before and in one never erased', WAITS, async (t) => {
    const log = await statementLog(url());
    const relay = await heldRelay(log.url, {});
    const product = connectDatabase(relay.url, { max: 1 });
    t.after(async () => { await product.close(); await relay.close(); await log.close(); });
    const count = async (input: MaskedEnqueue) => {
        const before = relay.counts();
        log.clear();
        written(await enqueueMaskedIngest(product.db, input), 'the page counted');
        const after = relay.counts();
        return { statements: log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text)).length, roundTrips: after.roundTrips - before.roundTrips,
            connections: after.connections - before.connections };
    };
    const warm = await world();
    await count(await pageOf(warm, [HIM], { mark: 1 }));
    const a = await world();
    const b = await world(true);
    const counted = { erased: await count(await pageOf(a, [HIM], { mark: 1 })), neverErased: await count(await pageOf(b, [HIM], { mark: 0 })) };
    t.diagnostic(`the route's statement ${JSON.stringify(counted)}`);
    assert.deepEqual(counted, { erased: { statements: 1, roundTrips: 2, connections: 0 }, neverErased: { statements: 1, roundTrips: 2, connections: 0 } });
});
