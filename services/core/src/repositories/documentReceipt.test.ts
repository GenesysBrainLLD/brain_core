// The ingest by document's receipt: every write the route admits is a page of a version of a document, received into core.documents
// by the route's second statement (maskedIngest.ts), its job held for its version's stages, and the version's first stage enqueued by
// the write that completes it. Through the product's statement on the real schema, each lesson's property its own, each seen red with
// the rule it holds taken out of the statement. The doors' sequences on two connections are services/core/src/http/receiptMark.test.ts's
// and tools/sealed/erasureMark.test.ts's.
//
// Waits are provoked -- a transaction this suite holds open -- never slept on, each bounded by its test. Needs a server, as the other
// suites here.

import { after, before, test, type TestContext } from 'node:test';
import { heldWaitsReach } from './testing/waits.ts';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import type postgres from 'postgres';
import { inClientForm } from '../../../../packages/masker-wire/src/index.ts';
import { claimIngestJobsCounting, INGEST_JOBS_CHANNEL } from './ingestJobs.ts';
import { stageJobOf } from '../ingest/contract.ts';
import { DOCUMENT_COLUMNS, documentOf, enqueueMaskedIngest, FIRST_STAGE, type MaskedEnqueue, type MaskedEnqueued } from './maskedIngest.ts';
import { sealedFor } from './testing/maskedJob.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const WAITS = { timeout: 30_000 };
const AT = new Date(Date.UTC(2026, 10, 16, 12, 0, 0));
const DOC = 'pdf_00000000000000d1';
const hex = (bytes: number) => randomBytes(bytes).toString('hex');

type World = { readonly projectId: string; readonly clusterId: string; readonly owner: string; readonly incarnation: string };
let worlds = 0;

/** A project of its own, its owner and a Space. */
async function world(): Promise<World> {
    const n = ++worlds;
    const projectId = `prj_rcpt${n}`;
    const owner = `TEST-owner-rcpt${n}`;
    await s.sql`INSERT INTO core.users (subject) VALUES (${owner})`;
    const [{ incarnation_id: incarnation }] = await s.sql<{ incarnation_id: string }[]>`
        INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${projectId}, ${owner}, ${`TEST receipt ${n}`}) RETURNING incarnation_id`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${projectId}, 'default', 'TEST Space')`;
    return { projectId, clusterId: 'default', owner, incarnation };
}

/**
 * A write: a page of a version sent whole (its id and its list), a page sent alone (naming the version it closes when given), a memory's
 * write (no page, no item), or a connector item's; under its own key and memory id unless given; naming the mark given, 0 unless given.
 */
type Write = {
    /** The receipt's ticket its door took: the next of this suite's, unless a write says. */
    readonly ticket?: number;
    readonly page?: number;
    readonly version?: string;
    readonly pages?: string;
    readonly closes?: string;
    readonly item?: { readonly source: string; readonly externalId: string };
    readonly memoryId?: string;
    readonly key?: string;
    readonly subject?: string;
    readonly mark?: number;
    /** Who it says spoke, what it is and its host: a person's document, through no host, unless given. */
    readonly writing?: MaskedEnqueue['writing'];
};

/** The receipt's tickets of this suite's writes, in the order they are built: each write received after the one built before it. */
let tickets = 0;

/** The route's second statement for a write. */
function input(w: World, write: Write): MaskedEnqueue {
    const memoryId = write.memoryId ?? inClientForm(hex(16));
    return {
        writing: write.writing ?? { speaker: 'person', source: 'document', host: null }, jobId: `job_${hex(16)}`, projectId: w.projectId, clusterId: w.clusterId, memoryId, actor: { kind: 'subject', subject: write.subject ?? w.owner },
        idempotencyKeyDigest: write.key ?? hex(32), projectIncarnationId: w.incarnation, request: { source: { type: 'text', content: 'TEST', memoryId } },
        sealed: sealedFor([]), at: AT, erasureMark: write.mark ?? 0, registryGeneration: 0, receiptTicket: write.ticket ?? ++tickets,
        page: write.page === undefined ? null : {
            sourceDoc: DOC, pageNumber: write.page, version: write.version === undefined ? null : { id: write.version, pages: write.pages! }, closes: write.closes ?? null,
        },
        item: write.item ?? null,
    };
}

/** A write received: its job's id, as the statement named it. */
async function receive(w: World, write: Write): Promise<{ readonly input: MaskedEnqueue; readonly answer: Extract<MaskedEnqueued, { ok: true }> }> {
    const sent = input(w, write);
    const answer = await enqueueMaskedIngest(s.db, sent);
    assert.ok(answer.ok, JSON.stringify(answer));
    return { input: sent, answer };
}

type Job = { job_id: string; kind: string; state: string; attempts: number; document_id: string | null; document_version: number | null; page_number: number | null;
    erasure_mark: string | null; stage: number | null; version_order: number | null; receipt_ticket: string | null; memory_id: string; actor_id: string;
    owner_id: string; idempotency_key_digest: string; request_fingerprint: string; request: unknown; type_map: unknown; sealed: unknown; tier3_ns: string | null };

const jobOf = async (jobId: string): Promise<Job> => (await s.sql<Job[]>`SELECT * FROM core.ingest_jobs WHERE job_id = ${jobId}`)[0]!;
/** A project's stage jobs, in the order of their versions. */
const stagesOf = async (w: World) => s.sql<Job[]>`SELECT * FROM core.ingest_jobs WHERE project_id = ${w.projectId} AND kind = 'stage' ORDER BY document_id, document_version, stage`;
/** A writer's document's row, by its id in the writer's Space. */
const documentRow = async (w: World, sourceDoc = DOC, owner = w.owner) => (await s.sql<Array<{ document_id: string; received_version: number; admitted_order: number;
    open_version: string | null; open_pages: number; version: number; stage: number }>>`
    SELECT document_id, received_version, admitted_order, open_version, open_pages, version, stage FROM core.documents
    WHERE project_id = ${w.projectId} AND owner_id = ${owner} AND source_doc = ${sourceDoc}`)[0];
/** A document's receipts, by version: its id, its set, complete. */
const receiptsOf = async (w: World, sourceDoc = DOC, owner = w.owner) => (await s.sql<Array<{ version: number; version_id: string | null; pages: string; complete: boolean }>>`
    SELECT r.version, r.version_id, r.pages, r.complete FROM core.document_receipts r JOIN core.documents d USING (project_id, document_id)
    WHERE d.project_id = ${w.projectId} AND d.owner_id = ${owner} AND d.source_doc = ${sourceDoc} ORDER BY r.version`)
    .map((r) => [r.version, r.version_id, r.pages, r.complete]);

/** Resolves once `n` backends of this suite's database wait on a lock. */
const waiting = (t: TestContext, n: number, what: string) => heldWaitsReach(t, s.sql, s.name, n, what);

/** A barrier a held transaction waits on, let go by the suite or by the test's end. */
function barrier(t: TestContext): { readonly opened: Promise<void>; open(): void } {
    let open!: () => void;
    const opened = new Promise<void>((resolve) => { open = resolve; });
    t.signal.addEventListener('abort', () => open(), { once: true });
    return { opened, open };
}

/** The queue's channel, listened on: what it was notified of, counted once the suite's own marker, sent last, comes back. */
async function listening(t: TestContext): Promise<{ count(): Promise<number> }> {
    let notified = 0;
    let markers = 0;
    const listened = await s.sql.listen(INGEST_JOBS_CHANNEL, (payload) => { if (payload === 'TEST marker') markers += 1; else notified += 1; });
    t.after(() => listened.unlisten());
    return {
        async count() {
            const want = markers + 1;
            await s.sql`SELECT pg_catalog.pg_notify(${INGEST_JOBS_CHANNEL}, 'TEST marker')`;
            while (markers < want) {
                if (t.signal.aborted) throw new Error('the suite\'s own notification never came');
                await new Promise((resolve) => setTimeout(resolve, 5));
            }
            return notified;
        },
    };
}

// ---------------------------------------------------------------- the version, numbered at its receipt

// @lesson -- a version's number is given at its receipt, before the masking: the receipt numbers versions, one more for each version
// received, fixed at its first page's admission, whichever page, and every page of it names that number while the version is open. Red with
// the statement numbering each page as a version received anew (the number the document's row would give the next version).
test('a version is numbered at its first page\'s admission, whichever page, one more than the versions received before it, and every page of it names that number while it is open; one come once a newer version was received names none', WAITS, async () => {
    const w = await world();
    const [A, B] = [hex(16), hex(16)];
    const a2 = await receive(w, { page: 2, version: A, pages: '1-3' });
    const a1 = await receive(w, { page: 1, version: A, pages: '1-3' });
    const b2 = await receive(w, { page: 2, version: B, pages: '2-4' });
    const a3 = await receive(w, { page: 3, version: A, pages: '1-3' });
    const named = async (r: { readonly input: MaskedEnqueue; readonly answer: { readonly named: { readonly jobId: string } } }) => {
        const job = await jobOf(r.answer.named.jobId);
        return [job.document_version, job.page_number, job.version_order, Number(job.receipt_ticket) === r.input.receiptTicket];
    };
    assert.deepEqual([await named(a2), await named(a1), await named(b2), await named(a3)], [[1, 2, 1, true], [1, 1, 1, true], [2, 2, 2, true], [0, 3, 0, true]],
        'A numbered 1 by its page two, its page one 1 beside it; B 2; A\'s page three, come after B, of no version; each page its own receipt\'s ticket');
    assert.deepEqual(await receiptsOf(w), [[1, A, '1-3', false], [2, B, '2-4', false]]);
    const row = await documentRow(w);
    assert.deepEqual([row!.received_version, row!.admitted_order, row!.open_version, row!.open_pages, row!.version, row!.stage], [2, 4, B, 2, 0, 0],
        'two versions received, four pages admitted, B open with two pages left, no version a reader sees: a receipt, at stage 0');
    assert.match(row!.document_id, /^doc_[a-f0-9]{32}$/);
    assert.equal((await jobOf(a2.answer.named.jobId)).document_id, row!.document_id, 'each page names the core\'s id of its document');
});

// ---------------------------------------------------------------- held, never claimed

// @lesson -- the receipt's model: a page's job is held, never claimed by a worker, holding its masked request, its type map,
// what the masker sealed and its namespace as a queued job does, so that its version's stages take it; the surface answers it queued.
// Red with the page's job written queued: the claim takes it.
test('a page of a version is held: never claimed, holding its request, its types, its seal and its namespace, naming its document, its version, its page and its mark; answered queued; the claim takes its version\'s stage alone', WAITS, async () => {
    const w = await world();
    const A = hex(16);
    // The project's mark moved to 3 by erasures before, the page masked under it.
    await s.sql`UPDATE core.erasure_marks SET mark = 3 WHERE project_id = ${w.projectId}`;
    const p1 = await receive(w, { page: 1, version: A, pages: '1-2', mark: 3 });
    assert.equal(p1.answer.named.state, 'queued', 'the surface\'s state: no state added to it');
    const job = await jobOf(p1.answer.named.jobId);
    const row = await documentRow(w);
    assert.deepEqual([job.kind, job.state, job.attempts, job.document_id, job.document_version, job.page_number, job.erasure_mark, job.stage],
        ['page', 'held', 0, row!.document_id, 1, 1, '3', null]);
    assert.deepEqual([job.request, job.type_map !== null, job.sealed !== null, job.tier3_ns], [p1.input.request, true, true, p1.input.sealed.namespace],
        'what a queued job holds, held');
    const lease = new Date(AT.getTime() + 3_600_000);
    assert.deepEqual((await claimIngestJobsCounting(s.db, new Date(AT.getTime() + 86_400_000), 10, lease)).jobs, [], 'no worker claims a held page');
    const p2 = await receive(w, { page: 2, version: A, pages: '1-2', mark: 3 });
    const claimed = (await claimIngestJobsCounting(s.db, new Date(AT.getTime() + 86_400_000), 10, lease)).jobs;
    const [stage] = await stagesOf(w);
    assert.deepEqual(claimed.map((c) => c.jobId), [stage!.job_id], 'the version complete, its first stage claimed, and no page of it');
    assert.deepEqual([(await jobOf(p1.answer.named.jobId)).state, (await jobOf(p2.answer.named.jobId)).state], ['held', 'held']);
});

// ---------------------------------------------------------------- the first stage, once

// @lesson -- the receipt's model: a version's first stage is enqueued in the statement that admits its last page, each page counted once,
// and notified as a queued job is; a held page notifies nothing. Red with the stage enqueued at each page's receipt, and red with the
// pages counted at each send (the page's row, core.received_pages, left out of the count).
test('a version\'s first stage is enqueued once, by the statement that admits its last page -- each page counted once, its pages sent again under other keys counting nothing -- and notified; a held page notifies nothing', WAITS, async (t) => {
    const channel = await listening(t);
    const w = await world();
    const A = hex(16);
    for (const page of [1, 3, 1]) await receive(w, { page, version: A, pages: '1-3' });
    assert.deepEqual([(await stagesOf(w)).length, await channel.count()], [0, 0], 'pages one, three and one again: no stage, nothing notified');
    assert.equal((await documentRow(w))!.open_pages, 1, 'page one counted once');
    const last = await receive(w, { page: 2, version: A, pages: '1-3' });
    const stages = await stagesOf(w);
    assert.deepEqual([stages.length, await channel.count()], [1, 1], 'its last page: one stage, notified once');
    const row = await documentRow(w);
    const recipe = stageJobOf(row!.document_id, 1, FIRST_STAGE);
    const [stage] = stages;
    assert.deepEqual([stage!.job_id, stage!.kind, stage!.state, stage!.attempts, stage!.document_id, stage!.document_version, stage!.stage, stage!.memory_id,
        stage!.idempotency_key_digest, stage!.request_fingerprint, stage!.actor_id, stage!.owner_id, stage!.page_number, stage!.erasure_mark, stage!.request, stage!.type_map],
    [recipe.jobId, 'stage', 'queued', 0, row!.document_id, 1, 1, recipe.memoryId, recipe.operation, recipe.operation, w.owner, w.owner, null, null, null, null],
    'the version\'s first stage, its ids the recipe\'s byte for byte, the completing write\'s actor and owner, no content');
    assert.match(recipe.memoryId, /^[89a-f][a-f0-9]{31}$/, 'a memory id of the reserved form');
    assert.deepEqual(await receiptsOf(w), [[1, A, '1-3', true]]);
    assert.deepEqual([row!.open_version, row!.open_pages], [null, 0]);
    // Every page of it again, under other keys: counted nothing, no second stage, nothing notified.
    for (const page of [2, 1, 3]) await receive(w, { page, version: A, pages: '1-3' });
    assert.deepEqual([(await stagesOf(w)).length, await channel.count()], [1, 1], 'sent again under other keys: no second stage');
    assert.equal((await jobOf(last.answer.named.jobId)).state, 'held');
    // A version of one page is complete at its receipt.
    const B = hex(16);
    await receive(w, { page: 4, version: B, pages: '4' });
    assert.deepEqual([(await stagesOf(w)).map((st) => st.document_version), await channel.count()], [[1, 2], 2]);
    assert.deepEqual(await receiptsOf(w), [[1, A, '1-3', true], [2, B, '4', true]]);
});

// @lesson -- the same, under a race: two pages of a version at once, the second waiting on the document's row the first moved on, deciding
// again (GB006) on the count the first left, so that the version completes with its last page and its first stage is enqueued once; and
// two sends of its last page at once, under two keys, one stage. Red with GB006 taken out: the second decides on its snapshot, writes its
// count over the first's, and the version never completes.
test('two pages of a version at once: the second waits on the document\'s row, decides again on the first\'s count, and completes the version, one stage; two sends of its last page at once, one stage', WAITS, async (t) => {
    const atOnce = async (w: World, first: Write, second: Write) => {
        const gate = barrier(t);
        let ran!: (answer: MaskedEnqueued) => void;
        const one = new Promise<MaskedEnqueued>((resolve) => { ran = resolve; });
        const held = s.db.transaction(async (tx) => {
            ran(await enqueueMaskedIngest(tx, input(w, first)));
            await gate.opened;
        });
        assert.ok((await one).ok);
        const two = enqueueMaskedIngest(s.db, input(w, second));
        await waiting(t, 1, 'the second page on the document\'s row');
        gate.open();
        await held;
        assert.ok((await two).ok);
    };
    const w = await world();
    const A = hex(16);
    await receive(w, { page: 1, version: A, pages: '1-3' });
    await atOnce(w, { page: 2, version: A, pages: '1-3' }, { page: 3, version: A, pages: '1-3' });
    const row = await documentRow(w);
    assert.deepEqual([row!.admitted_order, row!.open_version, row!.open_pages, await receiptsOf(w), (await stagesOf(w)).length], [3, null, 0, [[1, A, '1-3', true]], 1],
        'its three pages admitted, each counted: complete, its first stage once');
    const v = await world();
    const B = hex(16);
    await receive(v, { page: 1, version: B, pages: '1-2' });
    await atOnce(v, { page: 2, version: B, pages: '1-2' }, { page: 2, version: B, pages: '1-2' });
    assert.deepEqual([(await stagesOf(v)).length, (await documentRow(v))!.admitted_order, await receiptsOf(v)], [1, 3, [[1, B, '1-2', true]]]);
});

// ---------------------------------------------------------------- asked again

// @lesson -- over the receipt: a page asked again under its key moves nothing -- no order, no version, no count -- and
// enqueues nothing, its job the first time's, the stage its last page enqueued never enqueued again. Red with the document's row moved for
// a request asked again.
test('a page asked again under its key moves nothing and enqueues nothing: its job the first time\'s, the document\'s row, the receipts and the stages as they were', WAITS, async () => {
    const w = await world();
    const A = hex(16);
    const [k1, k2] = [hex(32), hex(32)];
    const p1 = await receive(w, { page: 1, version: A, pages: '1-2', key: k1 });
    const p2 = await receive(w, { page: 2, version: A, pages: '1-2', key: k2 });
    const before = [await documentRow(w), await receiptsOf(w), (await stagesOf(w)).map((st) => st.job_id)];
    assert.equal((before[2] as string[]).length, 1);
    for (const [key, first, page] of [[k2, p2, 2], [k1, p1, 1]] as const) {
        const again = await enqueueMaskedIngest(s.db, { ...input(w, { page, version: A, pages: '1-2', key }), memoryId: first.input.memoryId, sealed: first.input.sealed });
        assert.ok(again.ok && !again.named.enqueued && again.named.jobId === first.answer.named.jobId, JSON.stringify(again));
        assert.equal(again.named.state, 'queued');
    }
    assert.deepEqual([await documentRow(w), await receiptsOf(w), (await stagesOf(w)).map((st) => st.job_id)], before, 'nothing moved, nothing enqueued');
});

// ---------------------------------------------------------------- a page sent alone

// @lesson -- the receipt's model: a page sent alone is a new version of its own, complete at once, whose page set is that of the newest
// version complete before it, or that it closes, with its page added, in parsePageList's one spelling: runs joined where they touch or
// meet. Red with the set the page alone.
test('a page sent alone is a new version of its own, complete at once, its set that of the newest version complete before it, or that it closes, with its page added, as runs', WAITS, async () => {
    const w = await world();
    const sets: string[] = [];
    for (const page of [5, 6, 3, 4, 9]) {
        await receive(w, { page });
        sets.push((await receiptsOf(w)).at(-1)![2] as string);
    }
    assert.deepEqual(sets, ['5', '5-6', '3,5-6', '3-6', '3-6,9'], 'the first its page; the next joined to a run it touches, another a run of its own, one that meets two joining them');
    const B = hex(16);
    await receive(w, { page: 2, version: B, pages: '1-2,8' });
    for (const write of [{ page: 10, closes: B }, { page: 9 }, { page: 1 }, { page: 2147483647 }, { page: 2147483646 }] as const) {
        await receive(w, write);
        sets.push((await receiptsOf(w)).at(-1)![2] as string);
    }
    assert.deepEqual(sets.slice(5), ['1-2,8,10', '1-2,8-10', '1-2,8-10', '1-2,8-10,2147483647', '1-2,8-10,2147483646-2147483647'],
        'after a version sent whole, its list the set the next page alone adds to; a page inside it changes nothing; the largest page joined');
    const receipts = await receiptsOf(w);
    assert.deepEqual(receipts.map((r) => [r[0], r[1], r[3]]), [[1, null, true], [2, null, true], [3, null, true], [4, null, true], [5, null, true], [6, B, true], [7, null, true],
        [8, null, true], [9, null, true], [10, null, true], [11, null, true]], 'each page alone a version, complete; B closed by the page that named it');
    assert.deepEqual((await stagesOf(w)).map((st) => st.document_version), [1, 2, 3, 4, 5, 7, 8, 9, 10, 11], 'each page alone its version\'s first stage, B none');
});

// @lesson -- the closing of an open version, over the receipt: a page sent alone that names the version open on its document closes
// it, complete with what it has, and is a version of its own, which supersedes it; no stage of the closed version is enqueued, its
// pages held for the stages of the version after it. Red with the closed version left incomplete.
test('a version closed by a page sent alone is complete with what it has; the page alone a version of its own, whose first stage alone is enqueued', WAITS, async () => {
    const w = await world();
    const A = hex(16);
    const a1 = await receive(w, { page: 1, version: A, pages: '1-3' });
    await receive(w, { page: 4, closes: A });
    assert.deepEqual(await receiptsOf(w), [[1, A, '1-3', true], [2, null, '1-4', true]]);
    assert.deepEqual([(await documentRow(w))!.open_version, (await stagesOf(w)).map((st) => st.document_version)], [null, [2]]);
    assert.equal((await jobOf(a1.answer.named.jobId)).state, 'held', 'the closed version\'s page held, for the version after it');
});

// ---------------------------------------------------------------- a version that is over

/** What the core answered a write with and what its job came to: the version the 202 names, the state, the outcome, and whether the job holds anything of it. */
async function cameTo({ answer }: { readonly answer: Extract<MaskedEnqueued, { ok: true }> }) {
    const [job] = await s.sql<Array<{ state: string; outcome: unknown; document_version: number | null; version_order: number | null; holds: boolean }>>`SELECT state, outcome, document_version,
        version_order, (request IS NOT NULL OR type_map IS NOT NULL OR tier3_ns IS NOT NULL OR sealed IS NOT NULL) AS holds FROM core.ingest_jobs WHERE job_id = ${answer.named.jobId}`;
    return { named: answer.named.version, said: answer.named.state, ...job! };
}
/** A page of a version that is over: of no version, ended at its admission with nothing written, an older version than one received. */
const OVER = { named: 0, said: 'succeeded', state: 'succeeded', outcome: { written: 0, unchanged: 'older_version' }, document_version: 0, version_order: 0, holds: false };
/** The versions of the world's document that the core records as taking no later page. */
const overtakenOf = async (w: World) => (await s.sql<Array<{ version_id: string }>>`SELECT version_id FROM core.overtaken_versions WHERE project_id = ${w.projectId}`).map((row) => row.version_id);

/**
 * The held pages of the newest version of the world's document ended as a week's end ends them, the version still open on its row: what a server of
 * 1.0.x leaves, whose end closed no version; and, `refused`, ended as an erasure ends the pages that name its person, whose sender goes on with the others.
 */
async function heldEnded(w: World, how: 'left open' | 'refused' = 'left open'): Promise<void> {
    const [state, outcome] = how === 'refused' ? ['refused', { reason: 'masked_before_an_erasure' }] : ['failed', { failure: 'version_incomplete' }];
    const ended = await s.sql`UPDATE core.ingest_jobs SET state = ${state}, outcome = ${s.sql.json(outcome)}, finished_at = ${AT}, request = NULL, type_map = NULL, tier3_ns = NULL, sealed = NULL
        WHERE project_id = ${w.projectId} AND kind = 'page' AND state = 'held'
            AND document_version = (SELECT pg_catalog.max(n.document_version) FROM core.ingest_jobs AS n WHERE n.project_id = ${w.projectId})`;
    assert.ok(ended.count > 0, 'the control: pages were held');
}

// @lesson -- a version sent whole that is short of its last page is over once a newer version was received, a page sent alone closed it, or a week
// ended what was held of it: a page of it that comes then is for no reader, and completes nothing. Red, each by its own way in, with the receipt's
// rule of a version received and incomplete taken out, with the version a page alone closed not recorded, and with an open version read as open
// whatever is held for it.
test('a page of a version that is over is overtaken, whichever way it ended -- a newer version received, closed by a page sent alone, a week with no page of it --: its job ended at once, older_version, the version named 0, nothing counted, held or enqueued; a page admitted before, asked again under its key, finds its job as it is', WAITS, async () => {
    const ways: Record<string, (w: World, open: string) => Promise<unknown>> = {
        'a newer version was received': (w) => receive(w, { page: 1, version: hex(16), pages: '1-2' }),
        'a page sent alone closed it': (w, open) => receive(w, { page: 4, closes: open }),
        'a week ended what was held of it': (w) => heldEnded(w),
    };
    for (const [way, end] of Object.entries(ways)) {
        const w = await world();
        const A = hex(16);
        const key = hex(32);
        const first = await receive(w, { page: 1, version: A, pages: '1-3', key });
        assert.equal((await cameTo(await receive(w, { page: 2, version: A, pages: '1-3' }))).named, 1, 'the control: while it is open its page is taken');
        await end(w, A);
        const receipts = await receiptsOf(w);
        const before = { open: (await documentRow(w))!.open_version === A ? null : (await documentRow(w))!.open_version, stages: (await stagesOf(w)).length, was: await jobOf(first.answer.named.jobId) };
        for (const page of [3, 2]) assert.deepEqual(await cameTo(await receive(w, { page, version: A, pages: '1-3' })), OVER, `${way}: page ${page}`);
        assert.deepEqual([await receiptsOf(w), (await documentRow(w))!.open_version, (await stagesOf(w)).length], [receipts, before.open, before.stages], `${way}: no version completed, none opened, no stage`);
        assert.deepEqual(await overtakenOf(w), way.startsWith('a page sent alone') ? [A] : [], `${way}: recorded where its receipt does not say it`);
        const again = await enqueueMaskedIngest(s.db, { ...input(w, { page: 1, version: A, pages: '1-3', key }), memoryId: first.input.memoryId, sealed: first.input.sealed });
        assert.ok(again.ok && !again.named.enqueued && again.named.jobId === first.answer.named.jobId && again.named.version === 1, JSON.stringify(again));
        assert.deepEqual(await jobOf(first.answer.named.jobId), before.was, `${way}: the page admitted before, asked again, its job as it is`);
    }
});

// @lesson -- a version open on its document with no page that waits for it is closed by whichever page meets it first: what a server of 1.0.x left,
// whose week's end ended the pages and left the version open, a page an erasure had refused among them. Red with the version read as open by its row
// alone, by that page, or by one of the edition before, sent again and held beside it (ingestJobs.ts, waitsForOthers): the page sent alone is refused,
// version_open, for good; and red with a page alone's set read off the newest version received, whole or not: the pages nobody reads enter the set.
test('a version left open with nothing held for it is closed by the first page that meets it: a page of its own, overtaken; a page sent alone, naming it or not, taken on the newest version a reader gets; a version sent whole', WAITS, async () => {
    for (const meets of ['its own page', 'a page sent alone', 'a page sent alone that names it', 'a version sent whole'] as const) {
        const w = await world();
        const [A, B] = [hex(16), hex(16)];
        await receive(w, { page: 1, version: A, pages: '1-2' });
        await receive(w, { page: 2, version: A, pages: '1-2' });
        await receive(w, { page: 1, version: B, pages: '1,7-9' });
        await heldEnded(w, 'refused');
        await receive(w, { page: 7, version: B, pages: '1,7-9' });
        const before = await receive(w, { page: 2, version: A, pages: '1-2' });
        await heldEnded(w);
        assert.deepEqual([(await cameTo(before)).named, (await cameTo(before)).state], [1, 'held'], 'the control: a page of the edition before, held still');
        assert.deepEqual([(await documentRow(w))!.open_version, (await documentRow(w))!.open_pages], [B, 2], 'the control: open on its document still');
        if (meets === 'its own page') assert.deepEqual(await cameTo(await receive(w, { page: 8, version: B, pages: '1,7-9' })), OVER, meets);
        else if (meets === 'a version sent whole') assert.equal((await cameTo(await receive(w, { page: 1, version: hex(16), pages: '1' }))).named, 3, meets);
        else {
            assert.equal((await cameTo(await receive(w, { page: 4, ...(meets.endsWith('names it') ? { closes: B } : {}) }))).named, 3, meets);
            assert.deepEqual((await receiptsOf(w)).at(-1), [3, null, '1-2,4', true], `${meets}: on A's pages, none of B's list`);
        }
        assert.deepEqual([(await documentRow(w))!.open_version, (await documentRow(w))!.open_pages], [null, 0], `${meets}: closed on its document`);
        assert.deepEqual([(await receiptsOf(w))[1], await overtakenOf(w)], [[2, B, '1,7-9', false], []], `${meets}: its receipt as it was, incomplete for good`);
        // Whichever closed it, a page sent alone finds no version open.
        assert.ok((await enqueueMaskedIngest(s.db, input(w, { page: 5 }))).ok, meets);
    }
});

// @lesson -- a page refused as it was admitted, or ended by an erasure, leaves its version's sender going on with the others: the version is open still.
// Red with the held pages alone read as what waits for a version (ingestJobs.ts, waitsForOthers): the version is over at an erasure of its first page,
// and its next page, sent a minute later, overtaken.
test('a version whose pages so far an erasure ended is open still: its next page is taken, its last completes it, a page sent alone is refused, version_open', WAITS, async () => {
    const w = await world();
    const A = hex(16);
    await receive(w, { page: 1, version: A, pages: '1-3' });
    await heldEnded(w, 'refused');
    assert.deepEqual(await enqueueMaskedIngest(s.db, input(w, { page: 4 })), { ok: false, refusal: 'version_open', openVersion: A });
    for (const page of [2, 3]) assert.equal((await cameTo(await receive(w, { page, version: A, pages: '1-3' }))).named, 1);
    assert.deepEqual([await receiptsOf(w), (await stagesOf(w)).length], [[[1, A, '1-3', true]], 1]);
});

// ---------------------------------------------------------------- a version open

// @lesson -- version_open, over the receipt: a page sent alone while a version is open, not naming it, is refused, nothing of it
// written; admitted once the version is complete, or a newer version closed it. Red with GB005 taken out.
test('a page sent alone while a version is open is refused, 409 version_open naming it, nothing written; admitted once it is closed', WAITS, async () => {
    const w = await world();
    const [A, B] = [hex(16), hex(16)];
    await receive(w, { page: 1, version: A, pages: '1-2' });
    const before = [await documentRow(w), await receiptsOf(w)];
    for (const closes of [undefined, hex(16)]) {
        const refused = input(w, { page: 3, ...(closes === undefined ? {} : { closes }) });
        assert.deepEqual(await enqueueMaskedIngest(s.db, refused), { ok: false, refusal: 'version_open', openVersion: A });
        assert.equal((await s.sql`SELECT 1 FROM core.ingest_jobs WHERE job_id = ${refused.jobId}`).length, 0, 'no job');
    }
    assert.deepEqual([await documentRow(w), await receiptsOf(w)], before, 'nothing of it written');
    // A newer version closes A: B open now, and a page alone refused naming it; B's last page closes it, and a page alone is admitted.
    await receive(w, { page: 1, version: B, pages: '1-2' });
    assert.deepEqual(await enqueueMaskedIngest(s.db, input(w, { page: 3 })), { ok: false, refusal: 'version_open', openVersion: B });
    await receive(w, { page: 2, version: B, pages: '1-2' });
    await receive(w, { page: 3 });
    assert.deepEqual(await receiptsOf(w), [[1, A, '1-2', false], [2, B, '1-2', true], [3, null, '1-3', true]], 'A closed by B, complete never; B complete; the page alone on B\'s set');
});

// @lesson -- GB015, over the receipt: a version holds one declaration, its first page's, and a page that joins its pages declaring
// otherwise is refused with nothing of it written. Red with the comparison taken out of the statement (maskedIngest.ts, differsFrom).
test('a version holds its first page\'s declaration on its receipt: a page of it, or a page sent alone that keeps its pages, declaring another speaker, source or host -- a host and none among them -- is refused by the member that differs first, nothing written; one declared alike, a request asked again and a version sent whole anew are received', WAITS, async () => {
    const w = await world();
    const [V, W] = [hex(16), hex(16)];
    const [HOST_A, HOST_B] = ['a'.repeat(64), 'b'.repeat(64)];
    const declared = { speaker: 'person', source: 'document', host: HOST_A } as const;
    const first = await receive(w, { page: 1, version: V, pages: '1-2', writing: declared });
    const declarations = async () => (await s.sql<Array<{ version: number; speaker: string; source: string; host: string | null }>>`
        SELECT r.version, r.speaker, r.source, r.host FROM core.document_receipts r WHERE r.project_id = ${w.projectId} ORDER BY r.version`)
        .map((r) => [r.version, r.speaker, r.source, r.host]);
    assert.deepEqual(await declarations(), [[1, 'person', 'document', HOST_A]], 'its first page\'s, on its receipt');
    const before = [await documentRow(w), await receiptsOf(w), await declarations()];
    const otherwise: ReadonlyArray<readonly [MaskedEnqueue['writing'], string]> = [
        [{ ...declared, speaker: 'agent' }, 'speaker'], [{ ...declared, source: 'said' }, 'source'], [{ ...declared, host: HOST_B }, 'host'],
        [{ ...declared, host: null }, 'host'], [{ speaker: 'agent', source: 'said', host: null }, 'speaker'],
    ];
    for (const [writing, member] of otherwise) {
        const refused = input(w, { page: 2, version: V, pages: '1-2', writing });
        assert.deepEqual(await enqueueMaskedIngest(s.db, refused), { ok: false, refusal: 'writing_mismatch', member }, JSON.stringify(writing));
        assert.equal((await s.sql`SELECT 1 FROM core.ingest_jobs WHERE job_id = ${refused.jobId}`).length, 0, 'no job');
    }
    assert.deepEqual([await documentRow(w), await receiptsOf(w), await declarations()], before, 'nothing of them written');
    const again = await enqueueMaskedIngest(s.db, { ...input(w, { page: 1, version: V, pages: '1-2', writing: { ...declared, speaker: 'agent' } }), idempotencyKeyDigest: first.input.idempotencyKeyDigest });
    assert.ok(again.ok && again.named.jobId === first.answer.named.jobId && !again.named.enqueued, 'asked again under its key: its first job, never a refusal');
    await receive(w, { page: 2, version: V, pages: '1-2', writing: declared });
    assert.deepEqual(await enqueueMaskedIngest(s.db, input(w, { page: 3, writing: { ...declared, host: null } })), { ok: false, refusal: 'writing_mismatch', member: 'host' },
        'a page sent alone keeps the pages of the newest version received: declared as they are, or refused');
    await receive(w, { page: 3, writing: declared });
    await receive(w, { page: 1, version: W, pages: '1', writing: { speaker: 'agent', source: 'said', host: null } });
    assert.deepEqual(await declarations(), [[1, 'person', 'document', HOST_A], [2, 'person', 'document', HOST_A], [3, 'agent', 'said', null]],
        'the page alone\'s version declared as the pages it keeps; a version sent whole declares anew');
    // A version declared otherwise that is over, short of its last page, keeps no page for anyone: the page alone is held to the version before it.
    await receive(w, { page: 1, version: hex(16), pages: '1-2', writing: declared });
    await heldEnded(w);
    assert.deepEqual(await enqueueMaskedIngest(s.db, input(w, { page: 2, writing: declared })), { ok: false, refusal: 'writing_mismatch', member: 'speaker' });
    await receive(w, { page: 2, writing: { speaker: 'agent', source: 'said', host: null } });
    assert.deepEqual((await declarations()).at(-1), [5, 'agent', 'said', null]);
});

// ---------------------------------------------------------------- a memory, a connector item

// @lesson -- the receipt's model: a write of no source is a document of one page of its own, keyed by its memory id, and the same memory
// written again under its id by its writer is that document's next version, complete at once. Red with the memory's version never
// moved: its second receipt is refused.
test('a memory is a document of one page keyed by its memory id: its first write version 1, written again under its id version 2, each complete at once with its first stage', WAITS, async () => {
    const w = await world();
    const M = inClientForm(hex(16));
    const m1 = await receive(w, { memoryId: M });
    const m2 = await receive(w, { memoryId: M });
    const doc = `mem_${M}`;
    assert.equal(documentOf({ memoryId: M, page: null, item: null }), doc);
    assert.deepEqual(await receiptsOf(w, doc), [[1, null, '1', true], [2, null, '1', true]]);
    const jobs = [await jobOf(m1.answer.named.jobId), await jobOf(m2.answer.named.jobId)];
    assert.deepEqual(jobs.map((j) => [j.state, j.document_version, j.page_number, j.version_order]), [['held', 1, 1, 1], ['held', 2, 1, 2]]);
    assert.ok(Number(jobs[0]!.receipt_ticket) < Number(jobs[1]!.receipt_ticket), 'each its own receipt\'s ticket, the second received after the first');
    assert.deepEqual((await stagesOf(w)).map((st) => [st.document_id, st.document_version]), [[jobs[0]!.document_id, 1], [jobs[0]!.document_id, 2]]);
    assert.deepEqual((await s.sql`SELECT admitted_order FROM core.memory_ids WHERE project_id = ${w.projectId} AND memory_id = ${M}`).map((r) => r.admitted_order), [2],
        'the memory id\'s row, its order moved on with the second write');
});

// @lesson -- the receipt's model: a connector item is a document of one page keyed by its item -- `itm_` and 32 hex of the SHA-256 of its
// source, U+0000 and its external id --, each write of it its next version. Red with the key made of the two joined with nothing between.
test('a connector item is a document of one page keyed by its item, each write its next version; two items whose source and id join alike are two documents', WAITS, async () => {
    const w = await world();
    const item = { source: 'drive', externalId: 'TEST-item' };
    for (let n = 0; n < 2; n++) await receive(w, { item });
    const doc = `itm_${createHash('sha256').update('drive\u0000TEST-item').digest('hex').slice(0, 32)}`;
    assert.equal(documentOf({ item, memoryId: hex(16), page: null }), doc);
    assert.deepEqual(await receiptsOf(w, doc), [[1, null, '1', true], [2, null, '1', true]]);
    await receive(w, { item: { source: 'ab', externalId: 'c' } });
    await receive(w, { item: { source: 'a', externalId: 'bc' } });
    const docs = await s.sql`SELECT source_doc, received_version FROM core.documents WHERE project_id = ${w.projectId} ORDER BY source_doc`;
    assert.equal(docs.length, 3, JSON.stringify(docs));
    assert.deepEqual(docs.map((d) => d.received_version).sort(), [1, 1, 2]);
    const third = await receive(w, { item });
    assert.deepEqual([(await jobOf(third.answer.named.jobId)).page_number, (await receiptsOf(w, doc)).length], [1, 3], 'its page 1, its third version');
});

// @lesson -- a receipt keeps its write's zone for a memory said that is no copy alone, the one write whose day is read in it (core-hierarchy.ts,
// stated_day). Red with a memory's or an item's receipt keeping any write's (maskedIngest.ts, receipt_row): an item's or a memory declared a
// document's kept; red with a page's keeping it (pageReceiptPart): the page's kept. A gesture's copy's is tools/sealed/turnRemember.test.ts's.
test('a receipt keeps the zone a memory said names, and none of a page, an item or a memory declared a document, each written with one', WAITS, async () => {
    const w = await world();
    const writing = (source: 'document' | 'said') => ({ speaker: 'person', source, host: null, zone: 540 } as const);
    const written = [
        await receive(w, { writing: writing('said') }), await receive(w, { page: 1, writing: writing('said') }),
        await receive(w, { item: { source: 'drive', externalId: 'TEST-zone' }, writing: writing('said') }), await receive(w, { writing: writing('document') }),
    ];
    const kept = await s.sql<Array<{ document_id: string; zone: number | null }>>`SELECT document_id, zone FROM core.document_receipts WHERE project_id = ${w.projectId}`;
    assert.deepEqual(written.map((one) => kept.find((r) => r.document_id === one.answer.named.documentId)?.zone), [540, null, null, null]);
});

// @lesson -- the memory id (GB008), over the receipt: another write under a page's id, another writer's under a memory's, a page under a
// memory's, refused, nothing of it written -- no document, no receipt, no job --; the memory's writer's write again admitted. Red with
// GB008 taken out: the refused writes are received.
test('the memory id\'s rules: under a page\'s id or another writer\'s, refused 409 memory_id_taken with nothing received; its writer\'s memory written again admitted', WAITS, async () => {
    const w = await world();
    const [P, M] = [inClientForm(hex(16)), inClientForm(hex(16))];
    await receive(w, { page: 1, memoryId: P });
    await receive(w, { memoryId: M });
    const state = async () => [await s.sql`SELECT source_doc, received_version, admitted_order FROM core.documents WHERE project_id = ${w.projectId} ORDER BY source_doc`,
        await s.sql`SELECT count(*)::int AS n FROM core.document_receipts WHERE project_id = ${w.projectId}`,
        await s.sql`SELECT count(*)::int AS n FROM core.ingest_jobs WHERE project_id = ${w.projectId}`];
    const before = await state();
    for (const refused of [{ page: 2, memoryId: P }, { memoryId: P }, { memoryId: M, subject: 'TEST-member-other' }, { page: 3, memoryId: M },
        { item: { source: 'drive', externalId: 'TEST-x' }, memoryId: M }] as const) {
        assert.deepEqual(await enqueueMaskedIngest(s.db, input(w, refused)), { ok: false, refusal: 'memory_id_taken' }, JSON.stringify(refused));
    }
    assert.deepEqual(await state(), before, 'nothing of the refused received');
    await receive(w, { memoryId: M });
    assert.deepEqual((await receiptsOf(w, `mem_${M}`)).map((r) => r[0]), [1, 2]);
});

// ---------------------------------------------------------------- the mark

// @lesson -- for the receipt: a page names the project's erasure mark read before it was masked, which
// the route reads in its first statement and hands the statement; the statement reads none of its own, after the masking. Red with the
// statement reading the project's mark in its place: the page names the mark an erasure moved since.
test('a page names the erasure mark the route hands the statement, read before its masking, never the project\'s at the enqueue: an erasure in between leaves the page the mark of before', WAITS, async () => {
    const w = await world();
    await s.sql`UPDATE core.erasure_marks SET mark = 4 WHERE project_id = ${w.projectId}`;
    // The route read 4 before the masking; an erasure moved the project's mark to 5 since; the enqueue runs.
    await s.sql`UPDATE core.erasure_marks SET mark = mark + 1 WHERE project_id = ${w.projectId}`;
    const page = await receive(w, { page: 1, version: hex(16), pages: '1-2', mark: 4 });
    const memory = await receive(w, { mark: 4 });
    assert.deepEqual([(await jobOf(page.answer.named.jobId)).erasure_mark, (await jobOf(memory.answer.named.jobId)).erasure_mark], ['4', '4']);
    assert.deepEqual((await s.sql`SELECT mark FROM core.erasure_marks WHERE project_id = ${w.projectId}`).map((r) => Number(r.mark)), [5]);
    // A mark of no whole number from 0 is no mark read: refused before any statement.
    await assert.rejects(enqueueMaskedIngest(s.db, input(w, { mark: -1 })), TypeError);
});

// ---------------------------------------------------------------- the receipt's tables: their CHECKs, their erasure

test('every CHECK of the receipt\'s tables refuses by its own name what it is written against, and takes a valid row; the documents\' and the queue\'s are documentStores.test.ts\'s', WAITS, async () => {
    const w = await world();
    await receive(w, { page: 1 });
    const doc = (await documentRow(w))!.document_id;
    const refused = async (constraint: string, statement: (q: postgres.TransactionSql) => Promise<unknown>) => {
        const error = await s.sql.begin(async (q) => { await statement(q); throw new Error('TEST: no refusal'); }).catch((e: unknown) => e) as { code?: string; constraint_name?: string; message?: string };
        assert.deepEqual([error.code, error.constraint_name], ['23514', constraint], `${constraint}: ${error.message}`);
        // And the same row admitted with the constraint dropped, so that the name refused it and nothing else did.
        await s.sql.begin(async (q) => {
            await q.unsafe(`ALTER TABLE core.${constraint.startsWith('received') ? 'received_pages' : 'document_receipts'} DROP CONSTRAINT ${constraint}`);
            await statement(q);
            throw new Error('TEST rollback');
        }).catch((e: unknown) => { if ((e as Error).message !== 'TEST rollback') throw e; });
    };
    const receipt = (q: postgres.TransactionSql, version: number, versionId: string | null, pages: string, complete: boolean) =>
        q`INSERT INTO core.document_receipts (project_id, document_id, version, version_id, pages, complete, speaker, source)
            VALUES (${w.projectId}, ${doc}, ${version}, ${versionId}, ${pages}, ${complete}, 'person', 'document')`;
    for (const [version, versionId, complete] of [[0, hex(16), false], [5, 'A'.repeat(32), false], [5, hex(15), false], [5, null, false]] as const) {
        await refused('document_receipts_version_chk', (q) => receipt(q, version, versionId, '1', complete));
    }
    for (const pages of ['', '0', '1-', '-2', '1,,2', '1 2', '01', '1-2-3', ',1']) await refused('document_receipts_pages_chk', (q) => receipt(q, 5, null, pages, true));
    const declared = (q: postgres.TransactionSql, speaker: string, source: string, host: string | null) => q`INSERT INTO core.document_receipts
        (project_id, document_id, version, version_id, pages, complete, speaker, source, host) VALUES (${w.projectId}, ${doc}, 5, NULL, '1', true, ${speaker}, ${source}, ${host})`;
    for (const [speaker, source, host] of [['robot', 'document', null], ['person', 'heard', null], ['person', 'document', 'A'.repeat(64)], ['agent', 'said', 'a'.repeat(63)]] as const) {
        await refused('document_receipts_writing_chk', (q) => declared(q, speaker, source, host));
    }
    for (const zone of [841, -721]) {
        await refused('document_receipts_writing_chk', (q) => q`INSERT INTO core.document_receipts (project_id, document_id, version, version_id, pages, complete, speaker, source, zone)
            VALUES (${w.projectId}, ${doc}, 5, NULL, '1', true, 'person', 'document', ${zone})`);
    }
    for (const [version, versionId, pages, complete] of [[5, null, '1', true], [6, hex(16), '1-3,5,7-2147483647', false]] as const) {
        await s.sql.begin(async (q) => { await receipt(q, version, versionId, pages, complete); throw new Error('TEST rollback'); }).catch((e: unknown) => { if ((e as Error).message !== 'TEST rollback') throw e; });
    }
    const page = (q: postgres.TransactionSql, n: number, version: number, write: readonly [number | null, number | null] = [null, null]) => q`INSERT INTO core.received_pages
        (project_id, document_id, page_number, version, write_version, write_ticket) VALUES (${w.projectId}, ${doc}, ${n}, ${version}, ${write[0]}, ${write[1]})`;
    for (const [n, version] of [[0, 1], [1, 0], [-1, 1]] as const) await refused('received_pages_chk', (q) => page(q, n, version));
    // A committed write: its version and its ticket, each from 1, both or neither; a row of a write alone is of no version received, 0.
    for (const [version, write] of [[1, [1, null]], [1, [null, 1]], [1, [0, 1]], [1, [1, 0]], [-1, [1, 1]]] as const) await refused('received_pages_chk', (q) => page(q, 2, version, write));
    for (const [version, write] of [[0, [1, 1]], [3, [2, 7]], [1, [null, null]]] as const) {
        await s.sql.begin(async (q) => { await page(q, 2, version, write); throw new Error('TEST rollback'); }).catch((e: unknown) => { if ((e as Error).message !== 'TEST rollback') throw e; });
    }
    // A held page was never claimed: one with an attempt counted is refused by the queue's CHECK of attempts, the held state among its
    // unclaimed ones; the same page held with none taken.
    const held = (q: postgres.TransactionSql, attempts: number) => q`INSERT INTO core.ingest_jobs (job_id, project_id, cluster_id, memory_id, actor_kind, actor_id,
            owner_kind, owner_id, idempotency_key_digest, request_fingerprint, project_incarnation_id, request, type_map, sealed, tier3_ns, state, attempts, available_at,
            kind, document_id, document_version, page_number, erasure_mark, receipt_ticket)
        VALUES (${`job_${hex(16)}`}, ${w.projectId}, ${w.clusterId}, ${hex(16)}, 'subject', ${w.owner}, 'subject', ${w.owner}, ${hex(32)}, ${'e'.repeat(64)}, ${w.incarnation},
            ${q.json({})}, ${q.json({})}, ${q.json({})}, ${'a'.repeat(16)}, 'held', ${attempts}, ${AT}, 'page', ${doc}, 1, 1, 0, 1)`;
    const tooMany = await s.sql.begin(async (q) => { await held(q, 1); throw new Error('TEST: no refusal'); }).catch((e: unknown) => e) as { code?: string; constraint_name?: string };
    assert.deepEqual([tooMany.code, tooMany.constraint_name], ['23514', 'ingest_jobs_attempts_chk']);
    await s.sql.begin(async (q) => { await held(q, 0); throw new Error('TEST rollback'); }).catch((e: unknown) => { if ((e as Error).message !== 'TEST rollback') throw e; });
    // Its version's first stage ends it, never claimed: succeeded with no attempt counted, as a page of a document only; a stage's job
    // that finished was claimed once at least, as every job but a page.
    const ended = async (q: postgres.TransactionSql, kind: 'page' | 'stage') => {
        const job = `job_${hex(16)}`;
        await q`INSERT INTO core.ingest_jobs (job_id, project_id, cluster_id, memory_id, actor_kind, actor_id, owner_kind, owner_id, idempotency_key_digest, request_fingerprint,
                project_incarnation_id, state, attempts, available_at, kind, document_id, document_version, page_number, erasure_mark, stage, outcome, finished_at, receipt_ticket)
            VALUES (${job}, ${w.projectId}, ${w.clusterId}, ${hex(16)}, 'subject', ${w.owner}, 'subject', ${w.owner}, ${hex(32)}, ${'e'.repeat(64)}, ${w.incarnation},
                'succeeded', 0, ${AT}, ${kind}, ${doc}, 1, ${kind === 'page' ? 1 : null}, ${kind === 'page' ? 0 : null}, ${kind === 'stage' ? 1 : null}, ${q.json({ written: 0 })}, ${AT},
                ${kind === 'page' ? 1 : null})`;
    };
    await s.sql.begin(async (q) => { await ended(q, 'page'); throw new Error('TEST rollback'); }).catch((e: unknown) => { if ((e as Error).message !== 'TEST rollback') throw e; });
    const unclaimed = await s.sql.begin(async (q) => { await ended(q, 'stage'); throw new Error('TEST: no refusal'); }).catch((e: unknown) => e) as { code?: string; constraint_name?: string };
    assert.deepEqual([unclaimed.code, unclaimed.constraint_name], ['23514', 'ingest_jobs_attempts_chk'], 'a stage that finished, never claimed');
    // A second receipt under one version's id, refused by its unique index.
    const id = hex(16);
    const duplicate = await s.sql.begin(async (q) => { await receipt(q, 5, id, '1', false); await receipt(q, 6, id, '1', false); }).catch((e: unknown) => e) as { code?: string; constraint_name?: string };
    assert.deepEqual([duplicate.code, duplicate.constraint_name], ['23505', 'document_receipts_version_id_uq']);
});

// @lesson -- the receipt writes a document's row at its first receipt by an INSERT ... SELECT that names every column of the table, as
// Drizzle writes one, its values in a list of the receipt's own (maskedIngest.ts, DOCUMENT_COLUMNS): a list in another order than the
// table's would write each value in another's column, which no CHECK of a row of no stage need refuse. Red with two of the list swapped.
test('the receipt\'s list of a document\'s columns is the table\'s, in its order, less the generated ones no writer writes', WAITS, async () => {
    const columns = await s.sql<{ name: string }[]>`SELECT attname AS name FROM pg_catalog.pg_attribute
        WHERE attrelid = 'core.documents'::regclass AND attnum > 0 AND NOT attisdropped AND attgenerated = '' ORDER BY attnum`;
    assert.deepEqual(columns.map((c) => c.name), [...DOCUMENT_COLUMNS]);
});

test('the erasure of the receipt: a project\'s delete, a Space\'s and a document\'s take its receipts and its pages through the document\'s row, and leave another project\'s; seen red with each key dropped', WAITS, async () => {
    const [w, v] = [await world(), await world()];
    for (const x of [w, v]) {
        await receive(x, { page: 1, version: hex(16), pages: '1-2' });
        await receive(x, { memoryId: inClientForm(hex(16)) });
    }
    const rows = async (q: postgres.Sql | postgres.TransactionSql, projectId: string) => (await q<Array<{ documents: number; receipts: number; pages: number }>>`
        SELECT (SELECT count(*)::int FROM core.documents WHERE project_id = ${projectId}) AS documents,
            (SELECT count(*)::int FROM core.document_receipts WHERE project_id = ${projectId}) AS receipts,
            (SELECT count(*)::int FROM core.received_pages WHERE project_id = ${projectId}) AS pages`).map((r) => [r.documents, r.receipts, r.pages])[0];
    const rolledBack = async <T>(body: (q: postgres.TransactionSql) => Promise<T>): Promise<T> => {
        let out!: T;
        await s.sql.begin(async (q) => { out = await body(q); throw new Error('TEST rollback'); }).catch((error: unknown) => { if ((error as Error).message !== 'TEST rollback') throw error; });
        return out;
    };
    assert.deepEqual([await rows(s.sql, w.projectId), await rows(s.sql, v.projectId)], [[2, 2, 1], [2, 2, 1]], 'the positive control: two documents, a receipt each, a page of the version');
    assert.deepEqual(await rolledBack(async (q) => { await q`DELETE FROM core.projects WHERE project_id = ${w.projectId}`; return [await rows(q, w.projectId), await rows(q, v.projectId)]; }), [[0, 0, 0], [2, 2, 1]]);
    assert.deepEqual(await rolledBack(async (q) => { await q`DELETE FROM core.clusters WHERE project_id = ${w.projectId}`; return rows(q, w.projectId); }), [0, 0, 0]);
    assert.deepEqual(await rolledBack(async (q) => { await q`DELETE FROM core.documents WHERE project_id = ${w.projectId} AND source_doc = ${DOC}`; return rows(q, w.projectId); }), [1, 1, 0],
        'a document\'s erasure takes its receipts and its pages, and leaves the memory\'s');
    assert.deepEqual(await rolledBack(async (q) => {
        await q`ALTER TABLE core.document_receipts DROP CONSTRAINT document_receipts_document_fk`;
        await q`ALTER TABLE core.received_pages DROP CONSTRAINT received_pages_document_fk`;
        await q`DELETE FROM core.projects WHERE project_id = ${w.projectId}`;
        return rows(q, w.projectId);
    }), [0, 2, 1], 'with no key to the document\'s row its receipts and its pages outlive it');
});
