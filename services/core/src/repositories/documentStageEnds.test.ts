// What a version's stages end besides their own rows (documentStages.ts, transitionToFirst, replaceVersion, finishPages and THE PAGES A
// FIRST STAGE LEAVES): the writes of the version a first stage replaces, retired with it, so that no namespace or dictionary outlives the
// rows that named it, which an erasure finds a write by; a held page its contract refuses, refused alone; a third stage's section that
// keeps no record, which reserves no derived write; and the pages a first stage ended without its commit leaves held for a stage still
// to come, or ends, each once, in a line on the document's row. On the stages' world (testing/stageWorld.ts), every value invented.
//
// Needs a server, as the other suites here (testing/scratchDatabase.ts).

import { after, before, test, type TestContext } from 'node:test';
import { heldWaits } from './testing/waits.ts';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { parseIngestionRequest } from '../ingest/contract.ts';
import { RECORDS_CALLER } from '../ingest/document/records.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { runStageThree } from '../ingest/document/stageThree.ts';
import { INGEST_JOB_ATTEMPTS } from '../schema/index.ts';
import { HELD_PAGE_HORIZON_MS } from '../worker/ingestWorker.ts';
import { endHeldPastHorizon, finishFirstStage, recoverStages } from './documentStages.ts';
import { claimIngestJobsCounting } from './ingestJobs.ts';
import { eraseDocument, erasePerson, type ClearFormsRewrite } from './storeErasure.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import {
    AT, LATER, WAITS, admitted, claimed, embedder, firstPorts, laterDoubles, laterPorts, reachedBy, receive, relayed, stageJob, stageWorld, takenBack, throughStages,
} from './testing/stageWorld.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase(); });
after(async () => { await s?.drop(); });

const TENANT = '[PERSON_5e7a1c0d9b2f4a68]';
const hex = (bytes: number): string => randomBytes(bytes).toString('hex');

/** A namespace's row, and the pieces of its dictionary: what an erasure finds a write by. */
async function write(ns: string): Promise<{ readonly rows: number; readonly pieces: number }> {
    const [counted] = await s.sql<{ rows: number; pieces: number }[]>`SELECT
        (SELECT count(*)::int FROM core.tier3_namespaces WHERE ns = ${ns}) AS rows,
        (SELECT count(*)::int FROM core.family_tier3_dictionaries WHERE ns = ${ns}) AS pieces`;
    return { rows: counted!.rows, pieces: counted!.pieces };
}

test('a version replaced at its first stage takes its brief\'s derived write with it: the namespace its brief named, retired with the version\'s other writes, though the transition cleared the row\'s column first', WAITS, async () => {
    const w = await stageWorld(s);
    const first = await receive(s, w, { content: `${TENANT} signed the lease of the depot for three years.` });
    const doubles = laterDoubles([TENANT]);
    const three = await throughStages(s, w, first, 3, doubles);
    assert.equal((await runStageThree(laterPorts(w, s.db, doubles), three)).kind, 'committed', 'the first version through its third stage');
    const [row] = await s.sql<{ brief_ns: string | null }[]>`SELECT brief_ns FROM core.documents WHERE project_id = ${w.projectId} AND document_id = ${first.documentId}`;
    const briefNs = row!.brief_ns;
    // The control: the brief named its derived write, which its stage registered.
    assert.ok(briefNs !== null, 'the brief names its derived write');
    assert.equal((await write(briefNs)).rows, 1, 'the brief\'s write registered');
    // The memory written again: its document's next version, whose first stage replaces the first whole.
    const second = await receive(s, w, { content: `${TENANT} renewed the lease of the depot.`, memoryId: first.memoryId });
    assert.deepEqual([second.documentId, second.version], [first.documentId, 2]);
    const [one] = await claimed(s, [stageJob(second, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, embedder()), one!)).kind, 'committed', 'the second version\'s first stage');
    assert.deepEqual(await write(briefNs), { rows: 0, pieces: 0 }, 'the replaced brief\'s write retired, its dictionary with it');
    const [after] = await s.sql<{ brief_ns: string | null; version: number }[]>`SELECT brief_ns, version FROM core.documents WHERE project_id = ${w.projectId} AND document_id = ${first.documentId}`;
    assert.deepEqual([after!.version, after!.brief_ns], [2, null], 'the row at the new version, no brief yet');
});

test('a held page its contract refuses as the first stage reads it -- an anchor past its bound, as one held before the bound -- refuses its version whole: that page by its rejection, the other by the same reason and no place in its body', WAITS, async () => {
    const w = await stageWorld(s);
    const sourceDoc = `pdf_${hex(8)}`;
    const version = hex(16);
    const one = await receive(s, w, { content: 'The depot is let from the first of March.', page: { sourceDoc, number: 1, version, pages: '1-2' } });
    const two = await receive(s, w, { content: 'The rent is due on the first of each month.', page: { sourceDoc, number: 2, version, pages: '1-2' } });
    assert.equal(two.version, one.version);
    // Page two held with an anchor past its length's bound, as one received before the contract held that bound: its contract refuses it.
    const long = `[ORG_${'a'.repeat(251)}]`;
    await s.sql`UPDATE core.ingest_jobs SET request = pg_catalog.jsonb_set(request, '{source,entityAnchors}',
        COALESCE(request -> 'source' -> 'entityAnchors', '[]'::pg_catalog.jsonb) || pg_catalog.to_jsonb(${long}::pg_catalog.text)) WHERE job_id = ${two.jobId}`;
    const [stage] = await claimed(s, [stageJob(two, 1)]);
    const rejection = { reason: 'invalid_request', paths: ['/source/entityAnchors/0'] };
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), stage!), { kind: 'refused', outcome: rejection }, 'the version refused by its second page\'s rejection');
    assert.deepEqual([...await s.sql`SELECT page FROM core.passages WHERE project_id = ${w.projectId} AND document_id = ${one.documentId}`], [], 'no passage of either page');
    const ends = await s.sql<{ job_id: string; state: string; outcome: unknown }[]>`SELECT job_id, state, outcome FROM core.ingest_jobs
        WHERE job_id IN (${one.jobId}, ${two.jobId})`;
    const endOf = (jobId: string) => ends.find((e) => e.job_id === jobId);
    assert.deepEqual([endOf(one.jobId)?.state, endOf(one.jobId)?.outcome], ['refused', { reason: 'invalid_request', paths: [] }], 'page one refused with it, by a path that is none of its body\'s');
    assert.deepEqual([endOf(two.jobId)?.state, endOf(two.jobId)?.outcome], ['refused', rejection], 'page two refused by its rejection, its issue\'s path');
});

test('a records section none of whose records is kept saves no derived write: each record refused after its masking, the section\'s write is reserved nowhere, no row naming it', WAITS, async () => {
    const w = await stageWorld(s);
    // A Tier 3 value of a write the core never sent, in every record the model writes; derived.mask writes it REDACTED, and a masker
    // that lets it through stands for one that erred: each record holding it is refused whole (records.ts, foreignValueRefused).
    const FOREIGN = `[AMOUNT_${'f0'.repeat(8)}_1]`;
    const base = laterDoubles([TENANT]);
    const doubles = {
        ...base,
        model: { ...base.model, model: { async completeJson(call: Parameters<typeof base.model.model.completeJson>[0]) {
            const answer = await base.model.model.completeJson(call);
            if (!call.caller.startsWith(RECORDS_CALLER)) return answer;
            const answered = answer as { records: Array<{ fields: Record<string, unknown> }> };
            return { ...answered, records: answered.records.map((record) => ({ ...record, fields: { ...record.fields, outcome: FOREIGN } })) };
        } } },
        masker: { ...base.masker, async derivedMask(request: Parameters<typeof base.masker.derivedMask>[0]) {
            const answer = await base.masker.derivedMask(request);
            return { ...answer, derived: answer.derived.map((r, i) => {
                const sent = request.derived[i]!;
                return 'masked' in r && 'text' in sent && sent.text.includes(FOREIGN) ? { ...r, masked: sent.text } : r;
            }) };
        } },
    };
    const first = await receive(s, w, { content: `${TENANT} signed the lease of the depot for three years.` });
    const three = await throughStages(s, w, first, 3, doubles);
    assert.deepEqual(await runStageThree(laterPorts(w, s.db, doubles), three), { kind: 'committed', written: 0, recordsDropped: 1 },
        'the third stage committed, no record kept, the one it refused counted');
    // The control: the section's generated texts were masked, its write minted -- the last the masker minted, after the brief's.
    const section = base.masker.namespaces.at(-1)!;
    assert.ok(base.masker.namespaces.length >= 2 && base.model.callsOf(RECORDS_CALLER) === 1, 'the brief\'s write, then the section\'s, minted');
    const reserved = await s.sql<{ ns: string }[]>`SELECT ns FROM core.tier3_namespaces WHERE project_id = ${w.projectId} AND ns = ${section}`;
    assert.deepEqual(reserved.map((row) => row.ns), [], 'the section\'s write reserved nowhere: no row names it');
    const [row] = await s.sql<{ stage: number; records: number }[]>`SELECT d.stage, (SELECT count(*)::int FROM core.memories m
        WHERE m.project_id = d.project_id AND m.document_id = d.document_id) AS records FROM core.documents d
        WHERE d.project_id = ${w.projectId} AND d.document_id = ${first.documentId}`;
    assert.deepEqual([row!.stage, row!.records], [3, 0]);
});

// A page sent alone, a version of its own; then a version sent whole of two pages, its first page sent, open on the document while its
// second is to come. The page's version's first stage ends without its commit -- failed for good, as the worker ends it (ingestWorker.ts,
// finish) --: the page it read stays held, for the open version's first stage, which reads every page held once its last page comes, and
// supersedes it at its commit, its own page one the newer write. @lesson -- red with the open version not read (documentStages.ts,
// endPagesLeft): the page ends failed with the stage, where the version that comes after it supersedes it, older_version.
test('a first stage ended without its commit while a newer version sent whole is open on its document: the page it read stays held for that version\'s stage, which supersedes it at its commit', WAITS, async () => {
    const w = await stageWorld(s);
    const sourceDoc = `pdf_${hex(8)}`;
    const alone = await receive(s, w, { content: 'TEST Page one of the lease, sent alone.', page: { sourceDoc, number: 1 } });
    const version = hex(16);
    const first = await receive(s, w, { content: 'TEST Page one of the lease, sent whole.', page: { sourceDoc, number: 1, version, pages: '1-2' } });
    assert.deepEqual([alone.version, first.version], [1, 2], 'the control: version 2 received, open, its second page to come');
    const [stage] = await claimed(s, [stageJob(alone, 1)]);
    assert.equal(await finishFirstStage(s.db, stage!, { state: 'failed', outcome: { failure: 'ModelCallStopped', code: 'tenant_offboarded' } }, AT), true);
    const pageOf = async (jobId: string) => {
        const [row] = await s.sql<{ state: string; outcome: unknown }[]>`SELECT state, outcome FROM core.ingest_jobs WHERE job_id = ${jobId}`;
        return { state: row!.state, outcome: row!.outcome };
    };
    assert.deepEqual(await pageOf(alone.jobId), { state: 'held', outcome: null }, 'the page held for the open version\'s stage');
    const second = await receive(s, w, { content: 'TEST Page two of the lease, sent whole.', page: { sourceDoc, number: 2, version, pages: '1-2' } });
    const [two] = await claimed(s, [stageJob(second, 1)]);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), two!), { kind: 'committed', written: 2 }, 'version 2 commits its two pages');
    assert.deepEqual(await pageOf(alone.jobId), { state: 'succeeded', outcome: { written: 0, unchanged: 'older_version' } }, 'superseded by the newer write of its page');
});

// ------------------------------------------------------------------------------------------------ the ends of first stages, under the lease and in a line

/** What a first stage's job ends with when its model calls were stopped for good, and when its configuration was refused: the worker's ends. */
const STOPPED = { failure: 'ModelCallStopped', code: 'tenant_offboarded' } as const;
const MISCONFIGURED = { failure: 'ModelCallMisconfigured', code: 'invalid_api_key' } as const;

/** A page's job as its client reads it: its state and its outcome. */
async function pageJob(jobId: string): Promise<{ readonly state: string; readonly outcome: unknown }> {
    const [row] = await s.sql<{ state: string; outcome: unknown }[]>`SELECT state, outcome FROM core.ingest_jobs WHERE job_id = ${jobId}`;
    return { state: row!.state, outcome: row!.outcome };
}

/** Whether `waiter` came to wait on a lock of the lesson's database before it settled: what an end that takes a row another holds does. */
async function waitedOrSettled(t: TestContext, waiter: Promise<unknown>): Promise<'waited on a lock' | 'ended without waiting'> {
    let settled = false;
    waiter.then(() => { settled = true; }, () => { settled = true; });
    for (;;) {
        if (await heldWaits(s.sql, s.name) > 0) return 'waited on a lock';
        if (settled) return 'ended without waiting';
        if (t.signal.aborted) throw new Error('the end neither waited nor ended by the lesson\'s bound');
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
}

// A first stage taken back by the recovery -- its worker's lease ended, on an attempt not its last -- and queued again, then ended by the
// worker whose lease it was, failed for good: the end is that lease's to write, and that lease is over, so it writes nothing, neither the job's
// end nor the pages it would leave; the stage queued again reads its page held, and takes it. @lesson -- red with the pages ended whatever the
// lease (documentStages.ts, finishFirstStage): the page ends failed under the stage queued again, whose own row the end leaves out of the first
// stages still to run that read a page.
test('a first stage\'s end under a lease the recovery took back writes nothing and ends no page: the stage queued again takes it', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: 'TEST The note of the depot, sent once.' });
    const [stage] = await claimed(s, [stageJob(written, 1)]);
    await takenBack(s, 1);
    assert.equal(await finishFirstStage(s.db, stage!, { state: 'failed', outcome: STOPPED }, AT), false, 'the lease no longer holds the job: nothing written');
    assert.deepEqual(await pageJob(written.jobId), { state: 'held', outcome: null }, 'its page held for the stage queued again');
    const [again] = await claimed(s, [stageJob(written, 1)], LATER);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), again!), { kind: 'committed', written: 1 }, 'its next attempt takes it');
    assert.deepEqual(await pageJob(written.jobId), { state: 'succeeded', outcome: { written: 1 } });
});

// A memory written, its first version's stage claimed; written again, the second version's first stage queued and not yet claimed -- no
// worker had a place for it --; the first version's stage ends without its commit, failed for good. Its page stays held: the stage in the
// queue, still to run, reads it, and supersedes it at its commit, its own page the newer write.
// @lesson -- red with a first stage still to run read as a running one alone (documentStages.ts, endPagesLeft, readBy): the older write ends
// failed with the first stage, where the second version supersedes it.
test('a first stage ended without its commit while a newer version\'s stage waits in the queue: the page it read stays held for that stage, which supersedes it', WAITS, async () => {
    const w = await stageWorld(s);
    const first = await receive(s, w, { content: 'TEST The note of the yard, first written.' });
    const [stage] = await claimed(s, [stageJob(first, 1)]);
    const second = await receive(s, w, { content: 'TEST The note of the yard, written again.', memoryId: first.memoryId });
    assert.deepEqual([second.documentId, second.version], [first.documentId, 2], 'the control: the document\'s second version, its first stage in the queue');
    assert.equal(await finishFirstStage(s.db, stage!, { state: 'failed', outcome: STOPPED }, AT), true);
    assert.deepEqual(await pageJob(first.jobId), { state: 'held', outcome: null }, 'the older write held for the stage in the queue');
    const [next] = await claimed(s, [stageJob(second, 1)]);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), next!), { kind: 'committed', written: 1 });
    assert.deepEqual([await pageJob(first.jobId), await pageJob(second.jobId)], [
        { state: 'succeeded', outcome: { written: 0, unchanged: 'older_version' } }, { state: 'succeeded', outcome: { written: 1 } },
    ], 'the older write superseded at the newer version\'s commit, the newer taken');
});

// A memory written twice, each write a version of its own, both first stages claimed attempt after attempt by workers that die: the
// recovery fails both on their last attempt in one statement, lease_expired, and ends the pages they leave by the newest version it
// failed of the document, so that each page ends as its own version's stage did, none left held.
// @lesson: red with the oldest version's end read in place of the newest's (documentStages.ts, recoverStages): a page left held.
test('the recovery that fails two first stages of one document at once ends the pages of both: none left held', WAITS, async () => {
    const w = await stageWorld(s);
    const first = await receive(s, w, { content: 'TEST The note of the depot, first written.' });
    const second = await receive(s, w, { content: 'TEST The note of the depot, written again.', memoryId: first.memoryId });
    const stages = [stageJob(first, 1), stageJob(second, 1)].sort();
    for (let attempt = 1; attempt <= INGEST_JOB_ATTEMPTS; attempt++) {
        const at = new Date(AT.getTime() + (attempt - 1) * 10_000);
        const ends = new Date(at.getTime() + 5_000);
        const jobs = (await claimIngestJobsCounting(s.db, at, 10, ends)).jobs;
        assert.deepEqual(jobs.map((job) => [job.jobId, job.attempt]).sort(), stages.map((id) => [id, attempt]), `the control: attempt ${attempt} of both, its worker dying`);
        assert.deepEqual(await recoverStages(s.db, ends, 10), attempt < INGEST_JOB_ATTEMPTS ? { requeued: 2, failed: 0 } : { requeued: 0, failed: 2 });
    }
    const expired = { state: 'failed', outcome: { failure: 'lease_expired' } };
    assert.deepEqual([await pageJob(first.jobId), await pageJob(second.jobId)], [expired, expired], 'each page as its own version\'s stage ended, none held');
});

// Two versions of one memory, each its own first stage, both failing for good at once, the first end's COMMIT held at the relay: each
// end takes the document's row before any page (documentStages.ts, endPagesLeft), so the second waits for the first, reads its stage
// ended, and ends both pages, each as its own version's stage ended.
// @lesson: red with the row read under no lock: the second end reads the first's stage running and leaves the older write held for good.
test('two first stages of one document ending at once without their commits end every page they read: the second end waits for the first on the document\'s row', WAITS, async (t) => {
    const w = await stageWorld(s);
    const first = await receive(s, w, { content: 'TEST The note of the quay, first written.' });
    const second = await receive(s, w, { content: 'TEST The note of the quay, written again.', memoryId: first.memoryId });
    const [older, newer] = await claimed(s, [stageJob(first, 1), stageJob(second, 1)]);
    const { relay, db } = await relayed(t, s, { holdingText: 'commit\0' });
    relay.hold(true);
    const held = relay.nextHeld();
    const one = finishFirstStage(db, older!, { state: 'failed', outcome: STOPPED }, AT);
    one.catch(() => {});
    await reachedBy(held, one, 'the first end\'s COMMIT, held at the relay');
    const other = finishFirstStage(s.db, newer!, { state: 'failed', outcome: MISCONFIGURED }, AT);
    other.catch(() => {});
    const waited = await waitedOrSettled(t, other);
    relay.hold(false);
    relay.release();
    assert.deepEqual({ second: waited, ends: await Promise.all([one, other]), pages: [await pageJob(first.jobId), await pageJob(second.jobId)] }, {
        second: 'waited on a lock',
        ends: [true, true],
        pages: [{ state: 'failed', outcome: STOPPED }, { state: 'failed', outcome: MISCONFIGURED }],
    });
});

// ------------------------------------------------------------------------------------------------ held pages of versions that never complete

/** A held page's job as its row keeps it: its state, its outcome, and whether it holds its request, its seal and its type map. */
async function heldJob(jobId: string) {
    const [row] = await s.sql<{ state: string; outcome: unknown; request: boolean; sealed: boolean; type_map: boolean }[]>`SELECT state, outcome,
        request IS NOT NULL AS request, sealed IS NOT NULL AS sealed, type_map IS NOT NULL AS type_map FROM core.ingest_jobs WHERE job_id = ${jobId}`;
    return { state: row!.state, outcome: row!.outcome, content: [row!.request, row!.sealed, row!.type_map] };
}

/** The namespace a held page's write was reserved under at its receipt. */
async function namespaceOf(jobId: string): Promise<string> {
    const [row] = await s.sql<{ tier3_ns: string }[]>`SELECT tier3_ns FROM core.ingest_jobs WHERE job_id = ${jobId}`;
    return row!.tier3_ns;
}

const H = HELD_PAGE_HORIZON_MS;
const HELD = { state: 'held', outcome: null, content: [true, true, true] };
const INCOMPLETE = { state: 'failed', outcome: { failure: 'version_incomplete' }, content: [false, false, false] };
const OVER = { state: 'succeeded', outcome: { written: 0, unchanged: 'older_version' }, content: [false, false, false] };
const ERASED = { state: 'refused', outcome: { reason: 'masked_before_an_erasure' }, content: [false, false, false] };

/**
 * The instant the pages of the `i`-th lesson below arrive at, each lesson's further back than the one before it: a horizon a lesson reads
 * finds no page of a lesson before it, whose pages are newer.
 */
const epoch = (i: number): Date => new Date(AT.getTime() - i * 10 * H);
const past = (at: Date, ms: number): Date => new Date(at.getTime() + ms);
const twoPages = () => ({ sourceDoc: `pdf_${hex(8)}`, version: hex(16), pages: '1-2' });

/** The masker an erasure asks to rewrite a text that may hold a name of hers in clear: each text as it was. */
const asWas: ClearFormsRewrite = async (texts) => texts.map(({ text }) => ({ text, pieceKeys: [], entries: [] }));

// A version of two pages, its first held and its second never sent: past its document's horizon -- a week with no page held for it --
// the page ends failed, version_incomplete, its request, seal and type map dropped, its write's namespace retired, no stage enqueued;
// at the horizon itself its document is not even found. @lesson -- red with no end of a held page past a horizon (endHeldPastHorizon
// finding no document): the page held, its request and its seal kept; and red with the find's horizon taken out: its document found.
test('a held page of a version never completed ends past its document\'s horizon, its content dropped and its write retired; held at the horizon itself', WAITS, async () => {
    const w = await stageWorld(s);
    const at = epoch(1);
    const one = await receive(s, w, { content: `TEST Page one of two, about ${TENANT}.`, page: { ...twoPages(), number: 1 }, at });
    const ns = await namespaceOf(one.jobId);
    assert.equal((await endHeldPastHorizon(s.db, past(at, H), H, 100)).found, 0, 'the control: at the horizon itself, no document past it');
    assert.deepEqual(await heldJob(one.jobId), HELD, 'and the page held');
    await endHeldPastHorizon(s.db, past(at, H + 1), H, 100);
    assert.deepEqual(await heldJob(one.jobId), INCOMPLETE);
    assert.deepEqual(await write(ns), { rows: 0, pieces: 0 }, 'its write retired');
    const stages = await s.sql`SELECT 1 FROM core.ingest_jobs WHERE document_id = ${one.documentId} AND kind = 'stage'`;
    assert.equal(stages.length, 0, 'no stage enqueued');
});

// A version of three pages: page 1 held, page 2 half a horizon later. The horizon counts from the document's newest held page: past page
// 1's, nothing ends while page 2 is within its own; past page 2's, both end. @lesson -- red with every held page ended whatever its
// document's activity (endHeldPastHorizon's horizon read as passed): page 1 and page 2 ended a horizon past page 1.
test('the horizon counts from a document\'s newest held page: the early page of an upload still coming is kept', WAITS, async () => {
    const w = await stageWorld(s);
    const at = epoch(2);
    const page = { ...twoPages(), pages: '1-3' };
    const one = await receive(s, w, { content: 'TEST Page one of three.', page: { ...page, number: 1 }, at });
    const two = await receive(s, w, { content: 'TEST Page two of three.', page: { ...page, number: 2 }, at: past(at, H / 2) });
    assert.equal((await endHeldPastHorizon(s.db, past(at, H + 1), H, 100)).found, 0, 'a horizon past page 1, page 2 within its own: no document past it');
    assert.deepEqual([await heldJob(one.jobId), await heldJob(two.jobId)], [HELD, HELD]);
    await endHeldPastHorizon(s.db, past(at, H / 2 + H + 1), H, 100);
    assert.deepEqual([await heldJob(one.jobId), await heldJob(two.jobId)], [INCOMPLETE, INCOMPLETE]);
});

// A version of two pages, both sent, its first stage queued and not yet run: past the horizon its pages are kept for that stage, which
// then commits both. @lesson -- red with the first stages still to run left unread (endHeldOf's readBy reading none): both pages ended
// under the stage that reads them, which then takes none and brings nothing.
test('the held pages a first stage still to run reads are never ended by the horizon: the stage commits them', WAITS, async () => {
    const w = await stageWorld(s);
    const at = epoch(3);
    const page = twoPages();
    const one = await receive(s, w, { content: 'TEST Page one of two.', page: { ...page, number: 1 }, at });
    const two = await receive(s, w, { content: 'TEST Page two of two.', page: { ...page, number: 2 }, at });
    await endHeldPastHorizon(s.db, past(at, 52 * H), H, 100);
    assert.deepEqual([await heldJob(one.jobId), await heldJob(two.jobId)], [HELD, HELD], 'kept for the first stage in the queue');
    const [stage] = await claimed(s, [stageJob(two, 1)]);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), stage!), { kind: 'committed', written: 2 });
});

// A version of two pages, complete, its first stage committed; then its second page comes again, under another key, admitted held -- and no first
// stage will ever read it. Past its horizon it ends, its write retired. @lesson -- red with no end of a held page past a horizon: the page sent
// again held, its version's stage run already.
test('a page of a committed version sent again under another key, held for no stage, ends past its horizon', WAITS, async () => {
    const w = await stageWorld(s);
    const at = epoch(4);
    const page = twoPages();
    await receive(s, w, { content: 'TEST Page one of two.', page: { ...page, number: 1 }, at });
    const two = await receive(s, w, { content: 'TEST Page two of two.', page: { ...page, number: 2 }, at });
    const [stage] = await claimed(s, [stageJob(two, 1)]);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), stage!), { kind: 'committed', written: 2 }, 'the control: the version committed');
    const again = await receive(s, w, { content: 'TEST Page two of two, sent again.', page: { ...page, number: 2 }, at: past(at, 1_000) });
    assert.deepEqual([again.version, await heldJob(again.jobId)], [1, HELD], 'the control: admitted held under its version');
    const ns = await namespaceOf(again.jobId);
    await endHeldPastHorizon(s.db, past(at, H + 1_001), H, 100);
    assert.deepEqual(await heldJob(again.jobId), INCOMPLETE);
    assert.deepEqual(await write(ns), { rows: 0, pieces: 0 });
});

/** What a reader gets of a document, page by page: its passages' texts. */
const readOf = async (documentId: string) => (await s.sql<{ page: number; text: string }[]>`SELECT page, text FROM core.passages WHERE document_id = ${documentId} ORDER BY page, ordinal`).map((p) => [p.page, p.text]);

/** A document's row as its next receipt reads it: the version open on it, its pages to come, and the pages admitted so far. */
const openOn = async (documentId: string) => (await s.sql<Array<{ open: string | null; pages: number; admitted: number }>>`SELECT open_version AS open, open_pages AS pages, admitted_order AS admitted
    FROM core.documents WHERE document_id = ${documentId}`)[0]!;

// A version of three pages, two of them held for a week with no other: the horizon that ends them closes the version on its document, its receipt left
// incomplete. Its last page, sent then by a program that goes on with it, is of a version over: ended at once, of no version, and nothing is read of
// it, where completed by that page alone it would be read without the two before; a page sent alone is taken, no version open; and the same pages under
// a version of their own are whole. @lesson -- red with the document's open version left as it is at the horizon's end of its pages (endHeldOf).
test('a week with no page held for a document closes the version open on it with its pages: its last page, sent after, is of no version, and nothing is read of it; a page sent alone is taken, and the document sent whole again is read whole', WAITS, async () => {
    const w = await stageWorld(s);
    const at = epoch(13);
    const page = { ...twoPages(), pages: '1-3' };
    const one = await receive(s, w, { content: 'TEST Page one of three.', page: { ...page, number: 1 }, at });
    const two = await receive(s, w, { content: 'TEST Page two of three.', page: { ...page, number: 2 }, at });
    assert.deepEqual(await openOn(one.documentId), { open: page.version, pages: 1, admitted: 2 }, 'the control: open, one page to come');
    await endHeldPastHorizon(s.db, past(at, H + 1), H, 100);
    assert.deepEqual([await heldJob(one.jobId), await heldJob(two.jobId)], [INCOMPLETE, INCOMPLETE]);
    assert.deepEqual(await openOn(one.documentId), { open: null, pages: 0, admitted: 3 }, 'closed, and its order moved on, for a receipt that read it open');
    const receipts = await s.sql`SELECT version, complete FROM core.document_receipts WHERE document_id = ${one.documentId} ORDER BY version`;
    assert.deepEqual(receipts.map((r) => [r.version, r.complete]), [[1, false]], 'its receipt there, incomplete: its id starts no version again');
    const last = await admitted(s, w, { content: 'TEST Page three of three.', page: { ...page, number: 3 }, at: past(at, H + 2) });
    assert.ok(last.answer.ok && last.answer.named.version === 0 && last.answer.named.state === 'succeeded', JSON.stringify(last.answer));
    assert.deepEqual(await heldJob(last.jobId), OVER);
    assert.equal((await s.sql`SELECT 1 FROM core.ingest_jobs WHERE document_id = ${one.documentId} AND kind = 'stage'`).length, 0, 'no stage of it');
    const alone = await receive(s, w, { content: 'TEST Page nine, sent alone.', page: { sourceDoc: page.sourceDoc, number: 9 }, at: past(at, H + 3) });
    const [first] = await claimed(s, [stageJob(alone, 1)]);
    assert.deepEqual([alone.version, await runStageOne(firstPorts(w, s.db, embedder()), first!)], [2, { kind: 'committed', written: 1 }], 'of itself alone, no page of the version over');
    await claimed(s, [stageJob(alone, 2)]);
    const version = hex(16);
    for (const number of [1, 2, 3]) await receive(s, w, { content: `TEST Page ${number} of three, again.`, page: { sourceDoc: page.sourceDoc, version, pages: '1-3', number }, at: past(at, H + 4) });
    const [whole] = await claimed(s, [stageJob({ documentId: one.documentId, version: 3 }, 1)]);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), whole!), { kind: 'committed', written: 3 });
    assert.deepEqual(await readOf(one.documentId), [1, 2, 3].map((n) => [n, `TEST Page ${n} of three, again.`]));
});

// What the horizon's end does of a version open on a document whose held pages are another version's: a page of the version before, sent again and held
// for no stage, is what brings the recovery's pass to the document. With nothing of the open version left -- its pages ended by a server of 1.0.x, which
// left it open, an erasure's among them or none -- the pass closes it; with no page of it ended but by an erasure, whose sender goes on, it stays open.
// @lesson -- red with it closed whatever waits for it (endHeldOf), and red with a page refused read as waiting beside one the week ended (waitsForOthers).
test('the recovery\'s pass that meets a document with a version open and nothing left that waits for it closes it; with a page of it refused by an erasure, whose sender goes on, leaves it open', WAITS, async () => {
    const ENDED = { failed: { failure: 'version_incomplete' }, refused: { reason: 'masked_before_an_erasure' } };
    for (const [i, states] of ([['failed'], ['refused'], ['refused', 'failed']] as const).entries()) {
        const w = await stageWorld(s);
        const at = epoch(14 + i);
        const before = twoPages();
        await receive(s, w, { content: 'TEST Page one of two.', page: { ...before, number: 1 }, at });
        const two = await receive(s, w, { content: 'TEST Page two of two.', page: { ...before, number: 2 }, at });
        const [stage] = await claimed(s, [stageJob(two, 1)]);
        assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), stage!), { kind: 'committed', written: 2 });
        const open = { sourceDoc: before.sourceDoc, version: hex(16), pages: '1-4' };
        const pages: string[] = [];
        for (const number of states.keys()) pages.push((await receive(s, w, { content: `TEST Page ${number + 1} of four.`, page: { ...open, number: number + 1 }, at })).jobId);
        const again = await receive(s, w, { content: 'TEST Page two of two, sent again.', page: { ...before, number: 2 }, at });
        for (const [p, state] of states.entries()) await s.sql`UPDATE core.ingest_jobs SET state = ${state}, outcome = ${s.sql.json(ENDED[state])}, finished_at = ${at},
            request = NULL, type_map = NULL, tier3_ns = NULL, sealed = NULL WHERE job_id = ${pages[p]!}`;
        assert.deepEqual([await heldJob(again.jobId), (await openOn(two.documentId)).open], [HELD, open.version], 'the control: a page held for no stage, and the version open');
        await endHeldPastHorizon(s.db, past(at, H + 1), H, 100);
        assert.deepEqual(await heldJob(again.jobId), INCOMPLETE);
        const row = await openOn(two.documentId);
        assert.deepEqual([row.open, row.pages], states.some((state) => state === 'failed') ? [null, 0] : [open.version, 4 - states.length], states.join(' and '));
    }
});

// An edition of three pages, read; a second left at its first page, and over once a third is received; the third left at its second page, and closed by
// a page sent alone. That page's version has the third's pages, its own among them, and the edition before's where the third had none: the second's
// page, held still, is a page of no edition anyone laid down. @lesson -- red with a first stage taking the newest held write of each page whatever its
// version (stageOne.ts, compose): the page of the version over among the pages of another edition.
test('a page of a version over, short of its last page, is taken by no later version\'s first stage: where a version closed by a page sent alone lacks it, the page is that of the edition read before', WAITS, async () => {
    const w = await stageWorld(s);
    const sourceDoc = `pdf_${hex(8)}`;
    const edition = (name: string) => {
        const version = hex(16);
        return { version, page: (number: number) => receive(s, w, { content: `TEST Edition ${name}, page ${number}.`, page: { sourceDoc, version, pages: '1-3', number } }) };
    };
    const one = edition('one');
    for (const number of [1, 2]) await one.page(number);
    const read = await one.page(3);
    const [first] = await claimed(s, [stageJob(read, 1)]);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), first!), { kind: 'committed', written: 3 }, 'the control: an edition read');
    await claimed(s, [stageJob(read, 2)]);
    const over = await edition('two').page(1);
    const third = edition('three');
    await third.page(2);
    const alone = await receive(s, w, { content: 'TEST Page three, sent alone.', page: { sourceDoc, number: 3, closes: third.version } });
    assert.deepEqual([await heldJob(over.jobId), alone.version], [HELD, 4], 'the control: the page of the version over held still');
    const [stage] = await claimed(s, [stageJob(alone, 1)]);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), stage!), { kind: 'committed', written: 3 });
    assert.deepEqual(await readOf(alone.documentId), [[1, 'TEST Edition one, page 1.'], [2, 'TEST Edition three, page 2.'], [3, 'TEST Page three, sent alone.']]);
    assert.deepEqual(await heldJob(over.jobId), OVER, 'ended with them, older');
});

// A document with a page held for a version never completed, erased by document: its held page ends at once, failed, version_incomplete,
// its write retired with the document's rows. @lesson -- red with an erased document's held pages left (eraseDocument ending none): the
// page held, its request kept, its document gone.
test('a document erased ends its held pages at once: failed, version_incomplete, their writes retired', WAITS, async () => {
    const w = await stageWorld(s);
    const one = await receive(s, w, { content: 'TEST Page one of two.', page: { ...twoPages(), number: 1 }, at: epoch(5) });
    const ns = await namespaceOf(one.jobId);
    assert.equal((await eraseDocument(s.db, { projectId: w.projectId, documentId: one.documentId }, () => AT)).erased, true);
    assert.deepEqual(await heldJob(one.jobId), INCOMPLETE);
    assert.deepEqual(await write(ns), { rows: 0, pieces: 0 });
});

// The horizon's end of a document's pages holds the document's row to its COMMIT, held at the relay: the document's next page, sent
// meanwhile, its statement having read the version open, waits for it on that row and then decides again (GB006): the version is over, and the page of
// none. @lesson -- red with the row not locked first (endHeldOf without its documentLocked): the next page received without waiting, beside the end of
// the page its version waits for; and red with the document's order not moved by the end that closes its version: the page taken, the version open again.
test('the horizon\'s end of a document\'s pages and a receipt of the document are in a line, on its row: the page that waited is of a version over', WAITS, async (t) => {
    const w = await stageWorld(s);
    const at = epoch(6);
    const page = twoPages();
    const one = await receive(s, w, { content: 'TEST Page one of two.', page: { ...page, number: 1 }, at });
    const { relay, db } = await relayed(t, s, { holdingText: 'commit\0' });
    relay.hold(true);
    const held = relay.nextHeld();
    const ending = endHeldPastHorizon(db, past(at, H + 1), H, 100);
    ending.catch(() => {});
    await reachedBy(held, ending, 'the end\'s COMMIT, held at the relay');
    const next = receive(s, w, { content: 'TEST Page two of two.', page: { ...page, number: 2 }, at: past(at, H + 2) });
    next.catch(() => {});
    const waited = await waitedOrSettled(t, next);
    relay.hold(false);
    relay.release();
    await ending;
    const two = await next;
    assert.deepEqual({ waited, one: await heldJob(one.jobId), two: await heldJob(two.jobId), open: (await openOn(one.documentId)).open },
        { waited: 'waited on a lock', one: INCOMPLETE, two: OVER, open: null });
});

// The horizon's end of a document read past its horizon, held at the relay before it locks the document's row; the document's next page
// comes meanwhile. Read again under the lock, the document is within its horizon, and nothing of it ends. @lesson -- red with the horizon not
// read again under the lock (endHeldOf's newest page dropped): both pages ended, the second as it came.
test('a page that comes between the horizon\'s find and its lock of the document keeps the document\'s pages', WAITS, async (t) => {
    const w = await stageWorld(s);
    const at = epoch(9);
    const page = { ...twoPages(), pages: '1-3' };
    const one = await receive(s, w, { content: 'TEST Page one of three.', page: { ...page, number: 1 }, at });
    const { relay, db } = await relayed(t, s, { holdingText: 'for no key update' });
    relay.hold(true);
    const held = relay.nextHeld();
    const ending = endHeldPastHorizon(db, past(at, H + 1), H, 100);
    ending.catch(() => {});
    await reachedBy(held, ending, 'the end\'s lock of the document\'s row, held at the relay');
    const two = await receive(s, w, { content: 'TEST Page two of three.', page: { ...page, number: 2 }, at: past(at, H + 1) });
    relay.hold(false);
    relay.release();
    assert.equal((await ending).found, 1, 'the control: the document found past its horizon');
    assert.deepEqual([await heldJob(one.jobId), await heldJob(two.jobId)], [HELD, HELD]);
});

// Three held pages, each a page of a version never completed: one names her tag, one names an erasure key of hers in its masked request,
// one names him. She is erased: her two pages end refused, masked_before_an_erasure, their content dropped -- her tag held by no job --
// and their writes retired, counted in the report, at once; his stays held. @lesson -- red with no end of her held pages (erasePerson's
// statement of them taken out): her pages held, their requests naming her; and red with every held page ended (the statement naming all).
test('an erasure ends the held pages naming her, by her tag or her key, refused masked_before_an_erasure, their writes retired; one not naming her stays held', WAITS, async () => {
    const w = await stageWorld(s);
    const at = epoch(7);
    const HIM = '[PERSON_7b1c2d3e4f5a6b7c]';
    const KEY = `ek1_${'5c'.repeat(16)}`;
    const byTag = await receive(s, w, { content: `TEST Page one of two, about ${TENANT}.`, page: { ...twoPages(), number: 1 }, at });
    const byKey = await receive(s, w, { content: 'TEST Page one of two, naming no tag.', page: { ...twoPages(), number: 1 }, at });
    await s.sql`UPDATE core.ingest_jobs SET request = pg_catalog.jsonb_set(request, '{source,erasureKeys}', ${s.sql.json([KEY])}) WHERE job_id = ${byKey.jobId}`;
    const his = await receive(s, w, { content: `TEST Page one of two, about ${HIM}.`, page: { ...twoPages(), number: 1 }, at });
    const namespaces = [await namespaceOf(byTag.jobId), await namespaceOf(byKey.jobId)];
    const report = await erasePerson(s.db, { projectId: w.projectId, tags: [TENANT], erasureKeys: [KEY], pieceKeys: [] }, asWas, () => AT);
    assert.deepEqual([await heldJob(byTag.jobId), await heldJob(byKey.jobId), await heldJob(his.jobId)], [ERASED, ERASED, HELD]);
    assert.equal(report.pagesEnded, 2);
    const naming = await s.sql`SELECT 1 FROM core.ingest_jobs WHERE project_id = ${w.projectId} AND (request::text LIKE ${`%${TENANT}%`} OR request::text LIKE ${`%${KEY}%`})`;
    assert.equal(naming.length, 0, 'her tag and her key held by no job');
    for (const ns of namespaces) assert.deepEqual(await write(ns), { rows: 0, pieces: 0 }, 'her pages\' writes retired');
});

// Her identity is a person's in the registry; another page's masking proposed it a firm's, the registry's person in that page's type map
// alone. Her erasure ends every held page naming her identity by its id -- in its type map, its anchors or its text, whatever the type --;
// a page naming him a firm stays held. @lesson -- red with her held pages matched by her tag's spelling alone (storeErasure.ts, namingHer):
// those that name her in their anchors or in their type map alone held, their requests naming her; red with either of the two left unread. One
// whose text names her ends by its document too, whose session's names hold her (documentsHolding).
test('an erasure ends the held pages naming her identity under any type, by its id in the type map, the anchors or the text; one naming him so stays held', WAITS, async () => {
    const w = await stageWorld(s);
    const [herId, hisId] = ['3e9d1f7a5c2b8e40', '9f0e1d2c3b4a5968'];
    const page = (content: string) => receive(s, w, { content, page: { ...twoPages(), number: 1 }, at: epoch(10) });
    // The registry learns both as persons, each from a page of its own; then a page of each proposes them firms.
    const hers = await page(`TEST Page one of two, about [PERSON_${herId}].`);
    const his = await page(`TEST Page one of two, about [PERSON_${hisId}].`);
    const asFirm = await page(`TEST The tenant [ORGANIZATION_${herId}] signed.`);
    const hisAsFirm = await page(`TEST The tenant [ORGANIZATION_${hisId}] signed.`);
    const [held] = await s.sql<{ request: unknown; type_map: Record<string, string> }[]>`SELECT request, type_map FROM core.ingest_jobs WHERE job_id = ${asFirm.jobId}`;
    assert.deepEqual(held!.type_map, { [herId]: 'PERSON' }, 'the control: the registry\'s person in the type map of her page as a firm');
    const read = parseIngestionRequest(held!.request, new Map(Object.entries(held!.type_map)));
    assert.ok(read.ok && read.request.content.includes(`[PERSON_${herId}]`), 'the control: read with its type map, as its stage reads it, the page names her');
    // Pages naming her in one of the three alone: in its text, a place; in its anchors, a firm; in its type map.
    const inText = await page(`TEST The depot [LOCATION_${herId}] was let.`);
    await s.sql`UPDATE core.ingest_jobs SET request = pg_catalog.jsonb_set(request, '{source,entityAnchors}', '[]'::pg_catalog.jsonb), type_map = '{}'::pg_catalog.jsonb
        WHERE job_id = ${inText.jobId}`;
    const [inAnchors, inMap] = [await page('TEST Page one of two, naming no tag.'), await page('TEST Page one of two, naming no tag either.')];
    await s.sql`UPDATE core.ingest_jobs SET request = pg_catalog.jsonb_set(request, '{source,entityAnchors}', ${s.sql.json([`[ORGANIZATION_${herId}]`])})
        WHERE job_id = ${inAnchors.jobId}`;
    await s.sql`UPDATE core.ingest_jobs SET type_map = ${s.sql.json({ [herId]: 'PERSON' })} WHERE job_id = ${inMap.jobId}`;
    const report = await erasePerson(s.db, { projectId: w.projectId, tags: [`[PERSON_${herId}]`], erasureKeys: [], pieceKeys: [] }, asWas, () => AT);
    const ends: unknown[] = [];
    for (const one of [hers, asFirm, inText, inAnchors, inMap, his, hisAsFirm]) ends.push(await heldJob(one.jobId));
    assert.deepEqual(ends, [ERASED, ERASED, ERASED, ERASED, ERASED, HELD, HELD]);
    assert.equal(report.pagesEnded, 5);
});

// @lesson -- a held page of a document that holds her ends with her erasure, whatever it says: masked under a mark before the erasure's, no first
// stage takes it, and a name of hers that no masking read in it stands until its version's end or its horizon. Red with the held pages that name no
// handle of hers kept (storeErasure.ts, herPages, its documents).
test('an erasure ends the held pages of a document that holds her, one that names no handle of hers among them; a page of another document stays held', WAITS, async () => {
    const w = await stageWorld(s);
    const at = epoch(13);
    const sourceDoc = `pdf_${'e'.repeat(16)}`;
    const first = await receive(s, w, { content: `TEST ${TENANT} signed the lease.`, page: { sourceDoc, number: 1, version: '5e'.repeat(16), pages: '1' }, at });
    const [stage] = await claimed(s, [stageJob(first, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, embedder()), stage!)).kind, 'committed');
    const next = await receive(s, w, { content: 'TEST Velrin signed it again.', page: { sourceDoc, number: 1, version: '6e'.repeat(16), pages: '1-2' }, at });
    const others = await receive(s, w, { content: 'TEST Velrin signed another.', page: { ...twoPages(), number: 1 }, at });
    const ns = await namespaceOf(next.jobId);
    const report = await erasePerson(s.db, { projectId: w.projectId, tags: [TENANT], erasureKeys: [], pieceKeys: [] }, asWas, () => AT);
    assert.deepEqual([await heldJob(next.jobId), await heldJob(others.jobId), report.pagesEnded], [ERASED, HELD, 1]);
    assert.deepEqual(await write(ns), { rows: 0, pieces: 0 }, 'its write retired');
});

// A memory's write naming her, its version complete at once and its first stage queued; she is erased, which ends that page: the stage then
// takes no page and brings nothing -- refused, masked_before_an_erasure, no transition, the document's row as it was. @lesson -- red with a
// version that takes no page committed all the same (stageOne.ts, nothingNew): an empty version written, its stage 2 enqueued.
test('a version whose only page an erasure ended brings nothing: its first stage refused, masked_before_an_erasure, no transition', WAITS, async () => {
    const w = await stageWorld(s);
    const one = await receive(s, w, { content: `TEST The note of ${TENANT}, sent once.`, at: epoch(8) });
    const report = await erasePerson(s.db, { projectId: w.projectId, tags: [TENANT], erasureKeys: [], pieceKeys: [] }, asWas, () => AT);
    assert.equal(report.pagesEnded, 1, 'the control: the erasure ended her page');
    const [stage] = await claimed(s, [stageJob(one, 1)]);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), stage!), { kind: 'refused', outcome: { reason: 'masked_before_an_erasure' } });
    const [row] = await s.sql<{ version: number; stage: number }[]>`SELECT version, stage FROM core.documents WHERE document_id = ${one.documentId}`;
    assert.deepEqual([row!.version, row!.stage], [0, 0], 'no transition');
    const next = await s.sql`SELECT 1 FROM core.ingest_jobs WHERE document_id = ${one.documentId} AND kind = 'stage' AND stage = 2`;
    assert.equal(next.length, 0, 'no stage 2');
});
