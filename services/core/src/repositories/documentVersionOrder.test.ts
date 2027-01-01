// The order of admission on the real schema, as the ingest by document's receipt holds it: the route's second statement
// (maskedIngest.ts) receives each write as a page of a version of a document (core.documents, core.document_receipts), its job held
// naming the version's number, fixed at its first page's admission, and its own order of admission in the document; from the receipts
// alone it decides whether a version is open, refuses a page sent alone during one (409 version_open), and closes it. Each lesson below
// holds one of its rules through the product's statements, the receipt's own tables' CHECKs being documentReceipt.test.ts's. The order
// of a version's stages, and of their locks against the route's, is the stage protocol's
// (services/core/src/repositories/documentStages.test.ts); orderOfAdmission.test.ts and its siblings hold each history's admissions.
// Waits are provoked -- a transaction this suite holds open -- never slept on, each bounded by its test. Needs a server, as the other
// suites here.

import { after, before, test, type TestContext } from 'node:test';
import { heldWaiters, heldWaits } from './testing/waits.ts';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type postgres from 'postgres';
import { INGEST_JOBS_RETENTION_MS } from '../worker/ingestWorker.ts';
import { sweepIngestJobs } from './ingestJobs.ts';
import { documentOf, enqueueMaskedIngest, type MaskedEnqueue, type MaskedEnqueued } from './maskedIngest.ts';
import { sealedFor } from './testing/maskedJob.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const WAITS = { timeout: 30_000 };
const AT = new Date(Date.UTC(2026, 10, 4, 12, 0, 0));
const DOC = 'pdf_00000000000000c3';
const hex = (bytes: number) => randomBytes(bytes).toString('hex');

type World = { readonly projectId: string; readonly clusterId: string; readonly owner: string; readonly incarnation: string };
let worlds = 0;

/** A project of its own, its owner and a Space. */
async function world(): Promise<World> {
    const n = ++worlds;
    const projectId = `prj_ver${n}`;
    const owner = `owner-ver${n}`;
    await s.sql`INSERT INTO core.users (subject) VALUES (${owner})`;
    const [{ incarnation_id: incarnation }] = await s.sql<{ incarnation_id: string }[]>`
        INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${projectId}, ${owner}, ${`Versions ${n}`}) RETURNING incarnation_id`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${projectId}, 'default', 'Default Space')`;
    return { projectId, clusterId: 'default', owner, incarnation };
}

/** A page of a version, its id and its list's text; or, with no version, a page sent alone, naming the version it closes when given; its ticket, when given. */
type Page = { readonly page: number; readonly version?: string; readonly pages?: string; readonly closes?: string; readonly ticket?: number };

/** The receipt's tickets of this suite's writes, in the order they are built: each received after the one built before it, unless a page says. */
let tickets = 0;

/** The route's second statement for a page, under the world's owner unless another subject is given, under a key of its own unless one is given, naming the anchors given. */
function input(w: World, page: Page, subject = w.owner, key = hex(32), anchors: readonly string[] = []): MaskedEnqueue {
    const memoryId = hex(16);
    return {
        writing: { speaker: 'person', source: 'document', host: null }, jobId: `job_${hex(16)}`, projectId: w.projectId, clusterId: w.clusterId, memoryId, actor: { kind: 'subject', subject },
        idempotencyKeyDigest: key, projectIncarnationId: w.incarnation, request: { source: { type: 'text', content: 'x', memoryId } },
        sealed: sealedFor(anchors), at: AT, erasureMark: 0, registryGeneration: 0, receiptTicket: page.ticket ?? ++tickets,
        page: { sourceDoc: DOC, pageNumber: page.page, version: page.version === undefined ? null : { id: page.version, pages: page.pages! }, closes: page.closes ?? null },
    };
}

/** The two orders a held page's job carries: its version's number, 0 for another list, and its place by its receipt's ticket among its document's pages. */
const ordersOf = async (jobId: string) => {
    const [row] = await s.sql<Array<{ version_order: number | null; received: number | null }>>`SELECT j.version_order, (SELECT count(*)::int FROM core.ingest_jobs o
        WHERE o.project_id = j.project_id AND o.document_id = j.document_id AND o.kind = 'page' AND o.receipt_ticket <= j.receipt_ticket) AS received
        FROM core.ingest_jobs j WHERE j.job_id = ${jobId}`;
    return [row!.version_order, row!.received] as const;
};

type Enqueued = { readonly job: MaskedEnqueue; readonly orders: readonly [number | null, number | null]; readonly named: string };

/** A page enqueued: its job, as the statement named it, and the orders its job carries. */
async function enqueue(w: World, page: Page, subject?: string, key?: string): Promise<Enqueued> {
    const job = input(w, page, subject, key);
    const answer = await enqueueMaskedIngest(s.db, job);
    assert.ok(answer.ok, JSON.stringify(answer));
    return { job, orders: await ordersOf(answer.named.jobId), named: answer.named.jobId };
}

/** A page the route refuses: what it answered. */
async function refusedPage(w: World, page: Page, subject?: string): Promise<MaskedEnqueued> {
    const job = input(w, page, subject);
    const answer = await enqueueMaskedIngest(s.db, job);
    assert.equal(answer.ok, false, JSON.stringify(answer));
    assert.equal((await s.sql`SELECT 1 FROM core.ingest_jobs WHERE job_id = ${job.jobId}`).length, 0, 'no job');
    assert.equal((await s.sql`SELECT 1 FROM core.tier3_namespaces WHERE project_id = ${w.projectId} AND ns = ${job.sealed.namespace}`).length, 0, 'no namespace');
    return answer;
}

/** The document's row as the route left it: its pages admitted, and the version open, with its pages left to admit. */
const documentRow = async (w: World, owner = w.owner, sourceDoc = DOC) => (await s.sql<Array<{ admitted_order: number; open_version: string | null; open_pages: number }>>`
    SELECT admitted_order, open_version, open_pages FROM core.documents WHERE project_id = ${w.projectId} AND owner_id = ${owner} AND source_doc = ${sourceDoc}`)[0];
/** The document's versions sent whole, as the route received them: each one's number, by its id. */
const versionRows = async (w: World, owner = w.owner) => Object.fromEntries((await s.sql<Array<{ version_id: string; version: number }>>`
    SELECT r.version_id, r.version FROM core.document_receipts r JOIN core.documents d USING (project_id, document_id)
    WHERE d.project_id = ${w.projectId} AND d.owner_id = ${owner} AND d.source_doc = ${DOC} AND r.version_id IS NOT NULL
    ORDER BY r.version`).map((row) => [row.version_id, row.version]));

/** The backends of this suite's database waiting on a lock, read when `n` wait. */
async function waiting(t: TestContext, n: number, what: string): Promise<string[]> {
    for (;;) {
        const rows = (await heldWaiters(s.sql, s.name)).map((w) => `Lock|${w.event}`).sort();
        if (rows.length >= n) return rows;
        if (t.signal.aborted) throw new Error(`${rows.length} backends waited on a lock the lesson holds, not ${n}: ${what}`);
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
}

/** A barrier a held transaction waits on, let go by the suite or by the test's end. */
function barrier(t: TestContext): { readonly opened: Promise<void>; open(): void } {
    let open!: () => void;
    const opened = new Promise<void>((resolve) => { open = resolve; });
    t.signal.addEventListener('abort', () => open(), { once: true });
    return { opened, open };
}

// ---------------------------------------------------------------- the route: the orders, and the document's state

test('the route gives each write its version and its order of admission: a version\'s first page, whichever, fixes the version\'s number, the next of the versions received, its other pages take it beside their own order, a page of another list 0, a page sent alone a version of its own; each writer\'s documents its own; a connector item\'s and a memory\'s writes their documents\' versions', WAITS, async () => {
    const w = await world();
    const [A, B, C] = [hex(16), hex(16), hex(16)];
    assert.deepEqual((await enqueue(w, { page: 1, version: A, pages: '1-3' })).orders, [1, 1], 'A\'s first page: A version 1, its order 1');
    assert.deepEqual((await enqueue(w, { page: 2, version: A, pages: '1-3' })).orders, [1, 2], 'its other pages take A\'s number beside their own order');
    assert.deepEqual((await enqueue(w, { page: 1, version: A, pages: '1-3' })).orders, [1, 3], 'its first page again, under another key: A\'s number, its own order the next');
    assert.deepEqual([await documentRow(w), await versionRows(w)], [{ admitted_order: 3, open_version: A, open_pages: 1 }, { [A]: 1 }]);
    assert.deepEqual((await enqueue(w, { page: 4, version: B, pages: '2-5' })).orders, [2, 4], 'B received by its page four, not its list\'s first: version 2');
    assert.deepEqual((await enqueue(w, { page: 3, version: A, pages: '1-3' })).orders, [0, 5], 'a page of A once B was received: A over, short of it, and the page of no version');
    assert.deepEqual((await enqueue(w, { page: 2, version: B, pages: '2-5' })).orders, [2, 6]);
    assert.deepEqual((await enqueue(w, { page: 5, version: C, pages: '1-5' })).orders, [3, 7], 'a version whose first page never came: received by the one that did');
    assert.deepEqual((await enqueue(w, { page: 2, version: C, pages: '1-2' })).orders, [0, 8], 'a page of C naming another list than C was received with');
    assert.deepEqual([await documentRow(w), await versionRows(w)], [{ admitted_order: 8, open_version: C, open_pages: 4 }, { [A]: 1, [B]: 2, [C]: 3 }]);
    // Each writer's documents are its own: another member's first page of the same document is its first, and the owner's open version
    // is no version of it.
    assert.deepEqual((await enqueue(w, { page: 7 }, 'member-two')).orders, [1, 1]);
    assert.deepEqual((await enqueue(w, { page: 1, version: B, pages: '1-3' }, 'member-two')).orders, [2, 2]);
    assert.deepEqual([await documentRow(w, 'member-two'), await versionRows(w, 'member-two')], [{ admitted_order: 2, open_version: B, open_pages: 2 }, { [B]: 2 }]);
    // A connector item's writes are versions of its item's document, of one page; a write that names no source a version of its memory's,
    // and moves no PDF's.
    const item = { ...input(w, { page: 1 }), page: null, item: { source: 'drive', externalId: 'TEST-item' } };
    assert.ok((await enqueueMaskedIngest(s.db, item)).ok);
    const item2 = { ...input(w, { page: 1 }), page: null, item: { source: 'drive', externalId: 'TEST-item' } };
    assert.ok((await enqueueMaskedIngest(s.db, item2)).ok);
    assert.deepEqual([await ordersOf(item.jobId), await ordersOf(item2.jobId)], [[1, 1], [2, 2]]);
    const plain = { ...input(w, { page: 1 }), page: null };
    assert.ok((await enqueueMaskedIngest(s.db, plain)).ok);
    assert.deepEqual(await ordersOf(plain.jobId), [1, 1], 'its memory\'s document\'s first version');
    assert.deepEqual(await documentRow(w), { admitted_order: 8, open_version: C, open_pages: 4 });
});

test('a page asked again under its key, or another request under a key already used, moves nothing: no order, no open version', WAITS, async () => {
    const w = await world();
    const [A, B, C] = [hex(16), hex(16), hex(16)];
    const keyA1 = hex(32);
    const a1 = await enqueue(w, { page: 1, version: A, pages: '1-2' }, undefined, keyA1);
    const b1 = await enqueue(w, { page: 1, version: B, pages: '1-2' });
    assert.deepEqual([a1.orders, b1.orders, await documentRow(w)], [[1, 1], [2, 2], { admitted_order: 2, open_version: B, open_pages: 1 }]);
    const again = await enqueue(w, { page: 1, version: A, pages: '1-2' }, undefined, keyA1);
    assert.deepEqual([again.named, again.orders], [a1.job.jobId, [1, 1]], 'the job of the first time, and nothing moved');
    // Another request under the key: refused in the statement itself, naming the first request's job, and nothing of it written (GB007).
    const reused = { ...input(w, { page: 1, version: C, pages: '1' }, undefined, keyA1), sealed: sealedFor([], { fingerprint: 'c'.repeat(64) }) };
    assert.deepEqual(await enqueueMaskedIngest(s.db, reused), { ok: false, refusal: 'idempotency_key_reused', jobId: a1.job.jobId });
    assert.equal((await s.sql`SELECT 1 FROM core.memory_ids WHERE project_id = ${w.projectId} AND memory_id = ${reused.memoryId}`).length, 0, 'its memory id not bound');
    // A page sent alone asked again under the key of a page admitted before B opened: its job, not a refusal.
    const v = await world();
    const keyP = hex(32);
    const p = await enqueue(v, { page: 3 }, undefined, keyP);
    await enqueue(v, { page: 1, version: B, pages: '1-2' });
    assert.equal((await enqueue(v, { page: 3 }, undefined, keyP)).named, p.job.jobId, 'asked again during the open version: the first time\'s job');
    assert.deepEqual([await documentRow(w), await versionRows(w)], [{ admitted_order: 2, open_version: B, open_pages: 1 }, { [A]: 1, [B]: 2 }]);
});

test('a page asked again while its first attempt\'s statement has not committed, a newer version\'s first page waiting beside it, keeps its orders, each statement that decided on a snapshot older than the document\'s row run again (GB006)', WAITS, async (t) => {
    const w = await world();
    const [A, B] = [hex(16), hex(16)];
    const keyA1 = hex(32);
    const gate = barrier(t);
    let first!: () => void;
    const inserted = new Promise<void>((resolve) => { first = resolve; });
    const attempt = input(w, { page: 1, version: A, pages: '1-2' }, undefined, keyA1);
    const held = s.db.transaction(async (tx) => {
        assert.ok((await enqueueMaskedIngest(tx, attempt)).ok);
        first();
        await gate.opened;
    });
    await inserted;
    const retried = enqueue(w, { page: 1, version: A, pages: '1-2' }, undefined, keyA1);
    const newer = enqueue(w, { page: 1, version: B, pages: '1-2' });
    assert.ok((await waiting(t, 2, 'the retry and B\'s first page')).length >= 2);
    gate.open();
    await held;
    const [r, b] = await Promise.all([retried, newer]);
    assert.deepEqual([r.named, r.orders], [attempt.jobId, [1, 1]], 'the retry names the first attempt\'s job, and A keeps its number');
    const versions = await versionRows(w);
    assert.deepEqual([versions, b.orders], [{ [A]: 1, [B]: 2 }, [2, 2]], 'B the second version received, its page the second admitted: the retry moved nothing');
    assert.deepEqual(await documentRow(w), { admitted_order: 2, open_version: B, open_pages: 1 }, 'B open, A closed by it, nothing counted twice');
    assert.deepEqual((await enqueue(w, { page: 2, version: B, pages: '1-2' })).orders, [2, 3], 'B\'s next page, B\'s number; and it completes B');
    assert.deepEqual(await documentRow(w), { admitted_order: 3, open_version: null, open_pages: 0 });
});

test('two first pages of two versions at once: the second waits on the document\'s row the first moved on and decides again, the next order; two pages of one new version at once, one version\'s order; the three at once, the first version\'s next page of it where it is in before the second version, of a version over where it is in after', WAITS, async (t) => {
    const [A, B] = [hex(16), hex(16)];
    /** What comes for a document while A's first page is in and not committed, each seen waiting on its row before that page commits. */
    const besideItsFirst = async (...pages: Page[]) => {
        const w = await world();
        const gate = barrier(t);
        let first!: (orders: unknown) => void;
        const firstOrders = new Promise<unknown>((resolve) => { first = resolve; });
        const held = s.db.transaction(async (tx) => {
            const job = input(w, { page: 1, version: A, pages: '1-3' });
            assert.ok((await enqueueMaskedIngest(tx, job)).ok);
            first((await tx.execute(sql`SELECT version_order, receipt_ticket = ${job.receiptTicket} AS ticketed FROM core.ingest_jobs WHERE job_id = ${job.jobId}`) as unknown as unknown[])[0]);
            await gate.opened;
        });
        assert.deepEqual(await firstOrders, { version_order: 1, ticketed: true });
        const came = pages.map((page) => enqueue(w, page));
        assert.ok((await waiting(t, pages.length, JSON.stringify(pages))).length >= pages.length);
        gate.open();
        await held;
        return { came: await Promise.all(came), versions: await versionRows(w) };
    };
    const [second, sibling]: [Page, Page] = [{ page: 1, version: B, pages: '1-2' }, { page: 2, version: A, pages: '1-3' }];
    const two = await besideItsFirst(second);
    assert.deepEqual([two.came[0]!.orders, two.versions], [[2, 2], { [A]: 1, [B]: 2 }], 'B\'s first page, admitted beside A\'s: the next version, and the next place');
    const one = await besideItsFirst(sibling);
    assert.deepEqual([one.came[0]!.orders, one.versions], [[1, 2], { [A]: 1 }], 'A\'s second page, admitted beside its first: A\'s order');
    // Which of two that waited decides first is the server's: A's page is held for A while A is open, and ends where B is in before it.
    const { came, versions } = await besideItsFirst(second, sibling);
    const [b, a2] = [came[0]!, came[1]!];
    const places = [(await ordersOf(b.named))[1], (await ordersOf(a2.named))[1]];
    const ofA = { state: 'held', outcome: null, document_version: 1, version_order: 1, holds: true };
    assert.deepEqual([versions, b.orders[0], places, await endOf(a2.named)], [{ [A]: 1, [B]: 2 }, 2, [2, 3], a2.orders[0] === 1 ? ofA : OVERTAKEN_END],
        'each page\'s place its ticket\'s, read once both are in, whichever committed first');
});

// ---------------------------------------------------------------- the memory id, and a request refused

const DOC2 = 'pdf_00000000000000c4';

/** A write under the memory id given: of a page, of a connector item, or of no source; under the world's owner unless another subject is given. */
function writeUnder(w: World, memoryId: string, of: { readonly page?: Page; readonly item?: string; readonly cluster?: string } = {}, subject = w.owner, key = hex(32), anchors: readonly string[] = []): MaskedEnqueue {
    const base = input(w, of.page ?? { page: 1 }, subject, key, anchors);
    return {
        ...base, clusterId: of.cluster ?? w.clusterId, memoryId, request: { source: { type: 'text', content: 'x', memoryId } },
        sealed: { ...base.sealed, fingerprint: hex(32) },
        page: of.page === undefined ? null : base.page, item: of.item === undefined ? null : { source: 'drive', externalId: of.item },
    };
}

/** A memory id's row as the route left it: its writer, what its first write named, the writes admitted under it. */
const idRow = async (w: World, memoryId: string, cluster = w.clusterId) => (await s.sql<Array<{ owner_id: string; slot_kind: string; admitted_order: number }>>`
    SELECT owner_id, slot_kind, admitted_order FROM core.memory_ids WHERE project_id = ${w.projectId} AND cluster_id = ${cluster} AND memory_id = ${memoryId}`)[0];

/** A write the route refuses for its memory id: 409 memory_id_taken, and nothing of it written -- no job, no namespace, no identity, the id's row and every document's as they were. */
async function refusedUnder(w: World, job: MaskedEnqueue): Promise<void> {
    const state = async () => [await idRow(w, job.memoryId),
        await s.sql`SELECT source_doc, owner_id, admitted_order, received_version, open_version FROM core.documents WHERE project_id = ${w.projectId} ORDER BY source_doc, owner_id`,
        (await s.sql`SELECT count(*)::int AS n FROM core.document_receipts WHERE project_id = ${w.projectId}`)[0]!.n,
        (await s.sql`SELECT count(*)::int AS n FROM core.entity_identity WHERE project_id = ${w.projectId}`)[0]!.n];
    const before = await state();
    const what = JSON.stringify([job.actor, job.page ?? job.item ?? 'no source']);
    assert.deepEqual(await enqueueMaskedIngest(s.db, job), { ok: false, refusal: 'memory_id_taken' }, what);
    assert.deepEqual([(await s.sql`SELECT 1 FROM core.ingest_jobs WHERE job_id = ${job.jobId}`).length,
        (await s.sql`SELECT 1 FROM core.tier3_namespaces WHERE project_id = ${w.projectId} AND ns = ${job.sealed.namespace}`).length], [0, 0], `${what}: no job, no namespace`);
    assert.deepEqual(await state(), before, `${what}: the id's row, every document's, their receipts and the identities as they were`);
}

test('a memory id names the family of the first write admitted under it, in its Space: its writer\'s write of no source under it again takes the id\'s next order; another writer\'s, a page\'s or an item\'s under it, and under a page\'s or an item\'s id any other write, is refused, 409 memory_id_taken, nothing of it written; asked again under its key, its job; another Space\'s id its own', WAITS, async () => {
    const w = await world();
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${w.projectId}, 'second', 'TEST second Space')`;
    const E = `[PERSON_${hex(8)}]`;
    // A memory of no source, written again under its id by its writer: admitted, the id's next order each time.
    const M = hex(16);
    const m1 = writeUnder(w, M);
    const m2 = writeUnder(w, M);
    for (const m of [m1, m2]) assert.ok((await enqueueMaskedIngest(s.db, m)).ok);
    assert.deepEqual([await ordersOf(m1.jobId), await ordersOf(m2.jobId), await idRow(w, M)], [[1, 1], [2, 2], { owner_id: w.owner, slot_kind: 'memory', admitted_order: 2 }],
        'the memory\'s document\'s versions 1 and 2, and the id\'s row at the second order');
    // The first asked again under its key: its job, and the id's order where it was (a replay is no other write).
    const replayed = await enqueueMaskedIngest(s.db, { ...m1, jobId: `job_${hex(16)}` });
    assert.ok(replayed.ok && !replayed.named.enqueued && replayed.named.jobId === m1.jobId, `asked again under its key: ${JSON.stringify(replayed)}`);
    assert.deepEqual(await idRow(w, M), { owner_id: w.owner, slot_kind: 'memory', admitted_order: 2 }, 'the replay moved no order of the id');
    // Under it, another writer's, a page's, an item's: refused, an identity it names claimed by none.
    for (const other of [writeUnder(w, M, {}, 'member-two', hex(32), [E]), writeUnder(w, M, { page: { page: 4 } }, w.owner, hex(32), [E]), writeUnder(w, M, { item: 'TEST-item' })]) await refusedUnder(w, other);
    // A page's id: every other write under it refused -- another page, the same page under another key, a write of no source, an item,
    // another writer's page --; the page asked again under its key, the job of the first time and nothing moved.
    const P = hex(16);
    const p = writeUnder(w, P, { page: { page: 2 } });
    assert.ok((await enqueueMaskedIngest(s.db, p)).ok);
    for (const other of [writeUnder(w, P, { page: { page: 3 } }), writeUnder(w, P, { page: { page: 2 } }), writeUnder(w, P), writeUnder(w, P, { item: 'TEST-item' }),
        writeUnder(w, P, { page: { page: 2 } }, 'member-two')]) await refusedUnder(w, other);
    const before = [await documentRow(w), await idRow(w, P)];
    const again = await enqueueMaskedIngest(s.db, { ...p, jobId: `job_${hex(16)}` });
    assert.ok(again.ok && !again.named.enqueued && again.named.jobId === p.jobId, `asked again under its key: ${JSON.stringify(again)}`);
    assert.deepEqual([await documentRow(w), await idRow(w, P)], before, 'nothing moved');
    assert.deepEqual(before[1], { owner_id: w.owner, slot_kind: 'page', admitted_order: 1 });
    // An item's id alike: its own item again under another key, another item, a write of no source, a page.
    const I = hex(16);
    assert.ok((await enqueueMaskedIngest(s.db, writeUnder(w, I, { item: 'TEST-item' }))).ok);
    for (const other of [writeUnder(w, I, { item: 'TEST-item' }), writeUnder(w, I, { item: 'TEST-other' }), writeUnder(w, I), writeUnder(w, I, { page: { page: 5 } })]) await refusedUnder(w, other);
    // The same ids in another Space are that Space's own: a page there under the memory's id, a write of no source under the page's.
    assert.ok((await enqueueMaskedIngest(s.db, writeUnder(w, M, { page: { page: 1 }, cluster: 'second' }))).ok);
    assert.ok((await enqueueMaskedIngest(s.db, writeUnder(w, P, { cluster: 'second' }))).ok);
    assert.deepEqual([await idRow(w, M, 'second'), await idRow(w, P, 'second')], [{ owner_id: w.owner, slot_kind: 'page', admitted_order: 1 }, { owner_id: w.owner, slot_kind: 'memory', admitted_order: 1 }]);
});

/**
 * Runs `first` in a transaction of the suite's, held open once its statement has run, and `second` beside it, which waits on what `first`
 * holds; then lets `first` commit, or, with `rollBack`, rolls it back. A `second` that answers without waiting lets `first` go at once, so
 * that the test's own assertion on its answer says what it met, never a timeout.
 */
async function heldBeside(t: TestContext, first: MaskedEnqueue, second: MaskedEnqueue, rollBack = false): Promise<{ readonly first: MaskedEnqueued; readonly second: MaskedEnqueued; readonly waited: boolean }> {
    const gate = barrier(t);
    let ran!: (answer: MaskedEnqueued) => void;
    const firstAnswer = new Promise<MaskedEnqueued>((resolve) => { ran = resolve; });
    const held = s.db.transaction(async (tx) => {
        ran(await enqueueMaskedIngest(tx, first));
        await gate.opened;
        if (rollBack) throw new Error('TEST: the first request rolled back');
    }).catch((error: unknown) => { if (!rollBack) throw error; });
    const one = await firstAnswer;
    let answered = false;
    let waited = false;
    const other = enqueueMaskedIngest(s.db, second).finally(() => { answered = true; });
    for (;;) {
        waited = await heldWaits(s.sql, s.name) >= 1;
        if (waited || answered) break;
        if (t.signal.aborted) throw new Error('the second statement neither waited on the first nor answered');
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
    gate.open();
    await held;
    return { first: one, second: await other, waited };
}

test('two writes under one memory id admitted at once: the second waits on the id\'s row the first wrote, decides again on it (GB006) and is refused, 409 memory_id_taken, nothing of it written, in both orders of the two; two writes of no source of one writer at once, the next order each', WAITS, async (t) => {
    for (const [one, two] of [['P1', 'P2'], ['P2', 'P1']] as const) {
        const w = await world();
        const X = hex(16);
        const writes = { P1: writeUnder(w, X, { page: { page: 1 } }), P2: writeUnder(w, X, { page: { page: 2 } }) };
        const answers = await heldBeside(t, writes[one], writes[two]);
        assert.ok(answers.first.ok && answers.waited, JSON.stringify(answers));
        assert.deepEqual(answers.second, { ok: false, refusal: 'memory_id_taken' }, `${one} held, ${two} beside it`);
        assert.deepEqual([await idRow(w, X), (await s.sql`SELECT 1 FROM core.ingest_jobs WHERE job_id = ${writes[two].jobId}`).length], [{ owner_id: w.owner, slot_kind: 'page', admitted_order: 1 }, 0]);
        assert.deepEqual((await documentRow(w))!.admitted_order, 1, 'the refused page moved no order of the document');
    }
    // A page and a write of no source under one id at once: the one that waited, refused.
    const v = await world();
    const Y = hex(16);
    const pair = await heldBeside(t, writeUnder(v, Y), writeUnder(v, Y, { page: { page: 1 } }));
    assert.deepEqual([pair.first.ok, pair.second, pair.waited], [true, { ok: false, refusal: 'memory_id_taken' }, true]);
    assert.equal(await documentRow(v), undefined, 'the refused page wrote no row of its document');
    // Two writes of no source of one writer at once: the second decides again on the id's row and takes the next order.
    const u = await world();
    const Z = hex(16);
    const [z1, z2] = [writeUnder(u, Z), writeUnder(u, Z)];
    const both = await heldBeside(t, z1, z2);
    assert.ok(both.first.ok && both.second.ok && both.waited, JSON.stringify(both));
    assert.deepEqual([await ordersOf(z1.jobId), await ordersOf(z2.jobId), await idRow(u, Z)], [[1, 1], [2, 2], { owner_id: u.owner, slot_kind: 'memory', admitted_order: 2 }]);
});

test('a request refused for its key leaves nothing: two different requests under one key at once, the first on another document and held, the second waits on the key\'s job, meets it and is refused, 422 idempotency_key_reused naming it -- its document\'s row, its version and its page, its memory id and its identity never written --, in both orders of the two, so that a request refused for its key while the key\'s first request is in flight gives no new version its order', WAITS, async (t) => {
    for (const heldFirst of ['D1', 'D2'] as const) {
        const w = await world();
        const key = hex(32);
        const [A, B] = [hex(16), hex(16)];
        const [E1, E2] = [`[PERSON_${hex(8)}]`, `[PERSON_${hex(8)}]`];
        const onDoc = (doc: string, version: string, anchors: readonly string[], fingerprint: string): MaskedEnqueue => {
            const job = input(w, { page: 1, version, pages: '1-2' }, undefined, key, anchors);
            return { ...job, sealed: { ...job.sealed, fingerprint }, page: { ...job.page!, sourceDoc: doc } };
        };
        const requests = { D1: onDoc(DOC, A, [E1], 'a'.repeat(64)), D2: onDoc(DOC2, B, [E2], 'b'.repeat(64)) };
        const [held, beside] = heldFirst === 'D1' ? [requests.D1, requests.D2] : [requests.D2, requests.D1];
        const answers = await heldBeside(t, held, beside);
        assert.ok(answers.first.ok && answers.waited, JSON.stringify(answers));
        assert.deepEqual(answers.second, { ok: false, refusal: 'idempotency_key_reused', jobId: held.jobId }, `${heldFirst} held`);
        const ofDoc = async (doc: string) => [
            (await s.sql`SELECT admitted_order, open_version FROM core.documents WHERE project_id = ${w.projectId} AND source_doc = ${doc}`).map((r) => [r.admitted_order, r.open_version]),
            (await s.sql`SELECT r.version_id FROM core.document_receipts r JOIN core.documents d USING (project_id, document_id) WHERE d.project_id = ${w.projectId} AND d.source_doc = ${doc}`).map((r) => r.version_id),
            (await s.sql`SELECT p.page_number FROM core.received_pages p JOIN core.documents d USING (project_id, document_id) WHERE d.project_id = ${w.projectId} AND d.source_doc = ${doc}`).map((r) => r.page_number)];
        assert.deepEqual(await ofDoc(held.page!.sourceDoc), [[[1, held.page!.version!.id]], [held.page!.version!.id], [1]], 'the held request\'s document, its version open');
        assert.deepEqual(await ofDoc(beside.page!.sourceDoc), [[], [], []], 'the refused request\'s document: no row, no receipt, no page');
        assert.deepEqual([await idRow(w, beside.memoryId), (await s.sql`SELECT 1 FROM core.ingest_jobs WHERE job_id = ${beside.jobId}`).length,
            (await s.sql`SELECT entity_id FROM core.entity_identity WHERE project_id = ${w.projectId}`).length], [undefined, 0, 1], 'no memory id, no job, and the held request\'s identity alone');
    }
});

test('a request is answered by its key before its memory id, whatever it writes: under a key whose first request is held, a write of no source under a page\'s memory id waits on the key\'s job and is refused 422 naming it, as a page under that id is; the first rolled back, each is its memory id\'s, 409 memory_id_taken; nothing of it written either way', WAITS, async (t) => {
    for (const rollBack of [false, true]) {
        for (const kind of ['no source', 'page'] as const) {
            const w = await world();
            const P = hex(16);
            assert.ok((await enqueueMaskedIngest(s.db, writeUnder(w, P, { page: { page: 1 } }))).ok, 'a page binds P');
            const key = hex(32);
            const first = writeUnder(w, hex(16), { page: { page: 2 } }, w.owner, key);
            const second = writeUnder(w, P, kind === 'page' ? { page: { page: 3 } } : {}, w.owner, key);
            const before = [await idRow(w, P), await documentRow(w)];
            const answers = await heldBeside(t, first, second, rollBack);
            const what = `${kind} under P, the key's first request ${rollBack ? 'rolled back' : 'committed'}`;
            assert.ok(answers.first.ok, JSON.stringify(answers.first));
            assert.deepEqual(answers.second, rollBack ? { ok: false, refusal: 'memory_id_taken' } : { ok: false, refusal: 'idempotency_key_reused', jobId: first.jobId }, what);
            assert.ok(answers.waited, `${what}: it waited on the key's job`);
            assert.deepEqual([(await s.sql`SELECT 1 FROM core.ingest_jobs WHERE job_id = ${second.jobId}`).length,
                (await s.sql`SELECT 1 FROM core.tier3_namespaces WHERE project_id = ${w.projectId} AND ns = ${second.sealed.namespace}`).length], [0, 0], `${what}: no job, no namespace`);
            assert.deepEqual(await idRow(w, P), before[0], `${what}: P's row as it was`);
            assert.deepEqual((await documentRow(w))!.admitted_order, rollBack ? 1 : 2, `${what}: the document's order, the first request's alone`);
        }
    }
});

/** A job ended a while ago -- succeeded, its content gone as a finished job's is --, then the worker's sweep past the retention: its row deleted. */
async function endedAndSwept(jobId: string): Promise<void> {
    await s.sql`UPDATE core.ingest_jobs SET state = 'succeeded', attempts = 1, finished_at = ${AT}, outcome = ${s.sql.json({ written: 0 })},
        request = NULL, type_map = NULL, tier3_ns = NULL, sealed = NULL WHERE job_id = ${jobId}`;
    assert.ok(await sweepIngestJobs(s.db, new Date(AT.getTime() + INGEST_JOBS_RETENTION_MS + 1), 100) >= 1);
    assert.equal((await s.sql`SELECT 1 FROM core.ingest_jobs WHERE job_id = ${jobId}`).length, 0, 'the job\'s row swept');
}

test('the request that bound a memory id, asked again once its job\'s row is swept, is no other write under the id: a page\'s and an item\'s are admitted again, a job of their own, the id\'s row as it was; under its key, another request is that key\'s, and under the id, another key\'s request is still refused, 409 memory_id_taken', WAITS, async () => {
    const w = await world();
    for (const slot of [{ page: { page: 2 } }, { item: 'TEST-item' }] as const) {
        const X = hex(16);
        const key = hex(32);
        const first = writeUnder(w, X, slot, w.owner, key);
        assert.ok((await enqueueMaskedIngest(s.db, first)).ok);
        const bound = await idRow(w, X);
        await endedAndSwept(first.jobId);
        // Another request under the id, its key another, still refused: the sweep freed the key, not the id.
        await refusedUnder(w, writeUnder(w, X, slot));
        // The same request, its job gone: admitted again, a job of its own -- masked again, as the route masks every request it has no
        // job for, a namespace of its own --; the id's row as it was.
        const again = { ...first, jobId: `job_${hex(16)}`, sealed: { ...first.sealed, namespace: hex(8) } };
        const answer = await enqueueMaskedIngest(s.db, again);
        assert.ok(answer.ok && answer.named.enqueued && answer.named.jobId === again.jobId, `${JSON.stringify(slot)} past its job's retention: ${JSON.stringify(answer)}`);
        assert.deepEqual(await idRow(w, X), bound, 'the id\'s row as the request left it');
        // Asked once more, its new job answers it.
        const third = await enqueueMaskedIngest(s.db, { ...again, jobId: `job_${hex(16)}`, sealed: { ...first.sealed, namespace: hex(8) } });
        assert.ok(third.ok && !third.named.enqueued && third.named.jobId === again.jobId, JSON.stringify(third));
    }
    // A memory of no source: its writer's writes under it admitted, the first again past its job's retention a write of the id's next order.
    const M = hex(16);
    const m1 = writeUnder(w, M);
    assert.ok((await enqueueMaskedIngest(s.db, m1)).ok);
    await endedAndSwept(m1.jobId);
    // Asked again past its job's retention, the request finds no job: its door's first statement takes a ticket of its own.
    const m2 = { ...m1, jobId: `job_${hex(16)}`, sealed: { ...m1.sealed, namespace: hex(8) }, receiptTicket: ++tickets };
    assert.ok((await enqueueMaskedIngest(s.db, m2)).ok);
    assert.deepEqual([(await ordersOf(m2.jobId))[0], (await idRow(w, M))!.admitted_order], [2, 2], 'its memory\'s document\'s version 2');
});

test('the request that bound a memory id, asked again twice at once once its job\'s row is swept: one job, the second answered with the first\'s, and its slot\'s order moved once -- a page\'s document, an item, a memory', WAITS, async (t) => {
    const w = await world();
    // Each slot's document, as the receipt keys it (maskedIngest.ts, documentOf), its order; and a memory's, its id's row's, beside it.
    const orderOf = {
        page: async () => [(await documentRow(w))!.admitted_order],
        item: async () => [(await documentRow(w, w.owner, documentOf({ item: { source: 'drive', externalId: 'TEST-item' }, memoryId: '', page: null })))!.admitted_order],
        memory: async (X: string) => [(await documentRow(w, w.owner, `mem_${X}`))!.admitted_order, (await idRow(w, X))!.admitted_order],
    };
    for (const [kind, slot] of [['page', { page: { page: 2 } }], ['item', { item: 'TEST-item' }], ['memory', {}]] as const) {
        const X = hex(16);
        const first = writeUnder(w, X, slot, w.owner, hex(32));
        assert.ok((await enqueueMaskedIngest(s.db, first)).ok);
        await endedAndSwept(first.jobId);
        const before = kind === 'memory' ? await orderOf.memory(X) : await orderOf[kind]();
        // Masked again each time, a namespace of its own, as the route masks every request it has no job for.
        const again = (n: number) => ({ ...first, jobId: `job_${hex(16)}`, sealed: { ...first.sealed, namespace: hex(8) }, at: new Date(AT.getTime() + n) });
        const [one, two] = [again(1), again(2)];
        const answers = await heldBeside(t, one, two);
        assert.ok(answers.first.ok && answers.first.named.enqueued && answers.waited, `${kind}: ${JSON.stringify(answers)}`);
        assert.ok(answers.second.ok && !answers.second.named.enqueued && answers.second.named.jobId === one.jobId, `${kind}: the second answered with the first's job: ${JSON.stringify(answers.second)}`);
        const moved = (kind === 'memory' ? await orderOf.memory(X) : await orderOf[kind]()).map((order, at) => order - before[at]!);
        assert.deepEqual(moved, kind === 'memory' ? [1, 1] : [1], `${kind}: its order moved once`);
    }
});

// ---------------------------------------------------------------- the version open

test('a page sent alone while a version of its document is open is refused, 409 version_open with the open version\'s id, and nothing of it is written: no job, no namespace, no order, no identity', WAITS, async () => {
    const w = await world();
    const A = hex(16);
    await enqueue(w, { page: 1, version: A, pages: '1-3' });
    const before = await documentRow(w);
    const E = `[PERSON_${hex(8)}]`;
    const job = input(w, { page: 2 }, undefined, undefined, [E]);
    const answer = await enqueueMaskedIngest(s.db, job);
    assert.deepEqual(answer, { ok: false, refusal: 'version_open', openVersion: A });
    assert.deepEqual([await documentRow(w), (await s.sql`SELECT 1 FROM core.ingest_jobs WHERE job_id = ${job.jobId}`).length,
        (await s.sql`SELECT 1 FROM core.entity_identity WHERE project_id = ${w.projectId}`).length], [before, 0, 0], 'the document\'s row as it was, no job, no identity claimed');
    // The positive control: the same page, the version closed by its client, is admitted, and its identity claimed.
    assert.ok((await enqueueMaskedIngest(s.db, input(w, { page: 2, closes: A }, undefined, undefined, [E]))).ok);
    assert.equal((await s.sql`SELECT 1 FROM core.entity_identity WHERE project_id = ${w.projectId}`).length, 1);
});

test('each way of closing a version, decided from the admissions alone: every page of its list admitted, each counted once; a newer version admitted; a page sent alone that names it -- and a page sent alone after each is admitted', WAITS, async () => {
    // 1. Every page of its list admitted: a page sent twice, under two keys, counts once; a page of another list not at all.
    const w = await world();
    const A = hex(16);
    await enqueue(w, { page: 1, version: A, pages: '1-3' });
    await enqueue(w, { page: 1, version: A, pages: '1-3' });
    await enqueue(w, { page: 2, version: A, pages: '2' });
    assert.deepEqual(await documentRow(w), { admitted_order: 3, open_version: A, open_pages: 2 }, 'page one twice and another list: two pages left');
    assert.equal((await refusedPage(w, { page: 9 })).ok, false);
    await enqueue(w, { page: 3, version: A, pages: '1-3' });
    await enqueue(w, { page: 2, version: A, pages: '1-3' });
    assert.deepEqual(await documentRow(w), { admitted_order: 5, open_version: null, open_pages: 0 }, 'its three pages admitted: closed');
    assert.deepEqual((await enqueue(w, { page: 9 })).orders, [2, 6], 'a page sent alone after it, admitted: the second version received, the sixth page');
    // A version of one page is never open.
    await enqueue(w, { page: 1, version: hex(16), pages: '1' });
    assert.deepEqual((await documentRow(w))!.open_version, null);
    // 2. A newer version admitted closes the open one, and is itself open; an older version's late page reopens nothing.
    const v = await world();
    const [B, C] = [hex(16), hex(16)];
    await enqueue(v, { page: 1, version: B, pages: '1-2' });
    await enqueue(v, { page: 1, version: C, pages: '1-3' });
    assert.deepEqual(await documentRow(v), { admitted_order: 2, open_version: C, open_pages: 2 });
    await enqueue(v, { page: 2, version: B, pages: '1-2' });
    assert.deepEqual(await documentRow(v), { admitted_order: 3, open_version: C, open_pages: 2 }, 'B\'s late page counts for no open version');
    assert.deepEqual(await refusedPage(v, { page: 5 }), { ok: false, refusal: 'version_open', openVersion: C }, 'the newer is open: refused, naming it');
    assert.deepEqual(await refusedPage(v, { page: 5, closes: B }), { ok: false, refusal: 'version_open', openVersion: C }, 'naming the older, closed already: refused, naming the open one');
    // 3. A page sent alone that names the open version closes it and is admitted; the next page sent alone, admitted; one naming a version
    // when none is open, admitted.
    assert.deepEqual((await enqueue(v, { page: 5, closes: C })).orders, [3, 4]);
    assert.deepEqual(await documentRow(v), { admitted_order: 4, open_version: null, open_pages: 0 });
    assert.deepEqual((await enqueue(v, { page: 6 })).orders, [4, 5]);
    assert.deepEqual((await enqueue(v, { page: 7, closes: C })).orders, [5, 6]);
    // C's pages still come once it is closed, and do not reopen it.
    await enqueue(v, { page: 2, version: C, pages: '1-3' });
    assert.deepEqual(await documentRow(v), { admitted_order: 7, open_version: null, open_pages: 0 });
});

test('an older version\'s page that comes late never lowers the newest version admitted on its page: the newer\'s page sent again under another key after it counts no page twice, the newer stays open and a page sent alone is still refused', WAITS, async () => {
    const w = await world();
    const [A, B] = [hex(16), hex(16)];
    await enqueue(w, { page: 1, version: A, pages: '1-2' });
    await enqueue(w, { page: 1, version: B, pages: '1-2' });
    const pageOne = async () => (await s.sql<Array<{ version: number }>>`
        SELECT p.version FROM core.received_pages p JOIN core.documents d USING (project_id, document_id)
        WHERE d.project_id = ${w.projectId} AND d.source_doc = ${DOC} AND p.page_number = 1`)[0]!.version;
    const versions = await versionRows(w);
    assert.deepEqual([await pageOne(), await documentRow(w)], [versions[B], { admitted_order: 2, open_version: B, open_pages: 1 }], 'B open, its page two left');
    // A's page one, late, under a key of its own: admitted, and the page keeps B as its newest version.
    await enqueue(w, { page: 1, version: A, pages: '1-2' });
    assert.equal(await pageOne(), versions[B], 'the page\'s newest version admitted is B\'s still');
    // B's page one again, under another key: counted once already, so B is still open and its page two still left.
    await enqueue(w, { page: 1, version: B, pages: '1-2' });
    assert.deepEqual(await documentRow(w), { admitted_order: 4, open_version: B, open_pages: 1 }, 'B open, nothing counted twice');
    assert.deepEqual(await refusedPage(w, { page: 3 }), { ok: false, refusal: 'version_open', openVersion: B }, 'a page sent alone while B is open: refused');
    // The positive control: B's page two closes it, and a page sent alone after is admitted.
    await enqueue(w, { page: 2, version: B, pages: '1-2' });
    assert.deepEqual(await documentRow(w), { admitted_order: 5, open_version: null, open_pages: 0 });
    assert.deepEqual((await enqueue(w, { page: 3 })).orders, [3, 6]);
});

// ---------------------------------------------------------------- another list, another writer, an item that names a page

test('a page of a version naming another list than its version was admitted with is admitted with no version\'s order, 0, and its own order of admission', WAITS, async () => {
    const w = await world();
    const A = hex(16);
    const a1 = await enqueue(w, { page: 1, version: A, pages: '1-3' });
    const narrower = await enqueue(w, { page: 3, version: A, pages: '3' });
    assert.deepEqual([a1.orders, narrower.orders], [[1, 1], [0, 2]]);
});

test('the writer of the order\'s state: another writer\'s document and its open version, present before the owner\'s page is admitted, newer than it by every number, neither give the owner\'s page its orders nor refuse it', WAITS, async () => {
    const w = await world();
    const member = 'member-other';
    const theirs = hex(16);
    // The member's row first, past every number the owner's will take: an open version, of orders 9 and 9.
    await s.sql`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version, admitted_order, open_version, open_pages)
        VALUES (${w.projectId}, ${w.clusterId}, ${`doc_${hex(16)}`}, 'subject', ${member}, ${DOC}, 9, 9, ${theirs}, 3)`;
    // The owner's page sent alone takes the owner's first order, and the member's open version refuses nothing of it.
    const p = await enqueue(w, { page: 1 });
    assert.deepEqual(p.orders, [1, 1]);
    assert.deepEqual(await documentRow(w), { admitted_order: 1, open_version: null, open_pages: 0 });
    assert.deepEqual(await documentRow(w, member), { admitted_order: 9, open_version: theirs, open_pages: 3 }, 'the member\'s row as it was');
});

test('a connector item that names a page is the item\'s, ordered in the item\'s document, beside a version of its page admitted around it', WAITS, async () => {
    const w = await world();
    const V = hex(16);
    // The version's page one admitted first, then the item on page two, then the version's page two: by the page's numbers the item
    // would be older than the version's page two, which it must never be read against.
    const v1 = await enqueue(w, { page: 1, version: V, pages: '1-2' });
    const itemJob = { ...input(w, { page: 2 }), page: null, item: { source: 'drive', externalId: 'item-2' } };
    assert.ok((await enqueueMaskedIngest(s.db, itemJob)).ok);
    const v2 = await enqueue(w, { page: 2, version: V, pages: '1-2' });
    assert.deepEqual([v1.orders, await ordersOf(itemJob.jobId), v2.orders], [[1, 1], [1, 1], [1, 2]], 'the item\'s write its document\'s first version, of one page');
    assert.deepEqual(await documentRow(w), { admitted_order: 2, open_version: null, open_pages: 0 }, 'the version complete, the item\'s write no page of it');
});

// ---------------------------------------------------------------- the state's CHECKs, and its erasure

test('every CHECK of the order\'s state the route writes beside the receipt -- a memory id\'s, a job\'s orders -- refuses each combination it is written against, 23514, and takes a valid row; the receipt\'s own are documentReceipt.test.ts\'s and documentStores.test.ts\'s', WAITS, async () => {
    const w = await world();
    const owner = { project: w.projectId, cluster: w.clusterId, kind: 'subject', id: w.owner };
    const refused = async (constraint: string, statement: (q: postgres.TransactionSql) => Promise<unknown>) => {
        const error = await s.sql.begin(async (q) => { await statement(q); throw new Error('TEST: no refusal'); }).catch((e: unknown) => e) as { code?: string; constraint_name?: string; message?: string };
        assert.deepEqual([error.code, error.constraint_name], ['23514', constraint], `${constraint}: ${error.message}`);
    };
    // A memory id: what its first write named, an order given, a page's or an item's id one write's.
    const id = (q: postgres.TransactionSql, memoryId: string, kind: string, admitted: number) => q`INSERT INTO core.memory_ids (project_id, cluster_id, memory_id, owner_kind, owner_id, slot_kind, admitted_order)
        VALUES (${owner.project}, ${owner.cluster}, ${memoryId}, ${owner.kind}, ${owner.id}, ${kind}, ${admitted})`;
    for (const [kind, admitted] of [['note', 1], ['memory', 0], ['page', 2], ['item', 2]] as const) {
        await refused('memory_ids_order_chk', (q) => id(q, hex(16), kind, admitted));
    }
    await refused('memory_ids_memory_id_chk', (q) => id(q, 'X'.repeat(32), 'memory', 1));
    for (const [kind, admitted] of [['memory', 3], ['page', 1], ['item', 1]] as const) {
        await s.sql.begin(async (q) => { await id(q, hex(16), kind, admitted); });
    }
    // The request that bound it: a SHA-256 in lowercase hex, or none.
    const bound = (q: postgres.TransactionSql, digest: string | null) => q`INSERT INTO core.memory_ids (project_id, cluster_id, memory_id, owner_kind, owner_id, slot_kind, admitted_order, request_digest)
        VALUES (${owner.project}, ${owner.cluster}, ${hex(16)}, ${owner.kind}, ${owner.id}, 'page', 1, ${digest})`;
    for (const digest of ['A'.repeat(64), 'a'.repeat(63), 'a'.repeat(65), `${'a'.repeat(63)}g`, '']) await refused('memory_ids_request_chk', (q) => bound(q, digest));
    for (const digest of ['a'.repeat(64), null]) await s.sql.begin(async (q) => { await bound(q, digest); });
    // A job's orders: a version's from 0; a receipt's ticket, from 1, a page's of a document alone -- here a page of none, which takes none.
    const job = input(w, { page: 1 });
    const jobRow = (q: postgres.TransactionSql, version: number | null, ticket: number | null) => q`INSERT INTO core.ingest_jobs (job_id, project_id, cluster_id, memory_id, actor_kind, actor_id, key_id, owner_kind, owner_id, idempotency_key_digest,
            request_fingerprint, project_incarnation_id, request, type_map, tier3_ns, sealed, version_order, receipt_ticket, state, attempts, available_at)
        VALUES (${job.jobId}, ${w.projectId}, ${w.clusterId}, ${job.memoryId}, 'subject', ${w.owner}, NULL, 'subject', ${w.owner}, ${job.idempotencyKeyDigest}, ${'f'.repeat(64)},
            ${w.incarnation}, ${q.json({})}, ${q.json({})}, ${'a'.repeat(16)}, ${q.json({})}, ${version}, ${ticket}, 'queued', 0, ${AT})`;
    await refused('ingest_jobs_version_order_chk', (q) => jobRow(q, -1, null));
    for (const ticket of [1, 0]) await refused('ingest_jobs_receipt_ticket_chk', (q) => jobRow(q, 2, ticket));
    await s.sql.begin(async (q) => { await jobRow(q, 2, null); });
});

test('the erasure of the order\'s state -- core.documents\' and its receipts\', and core.memory_ids --: a project\'s delete and a Space\'s take their rows, the receipts\' and the pages\' through the document\'s, and leave another project\'s; seen red with each key dropped', WAITS, async () => {
    const w = await world();
    const v = await world();
    for (const x of [w, v]) {
        await enqueue(x, { page: 1, version: hex(16), pages: '1-2' });
        assert.ok((await enqueueMaskedIngest(s.db, { ...input(x, { page: 1 }), page: null, item: { source: 'drive', externalId: 'TEST-item' } })).ok);
    }
    const rows = async (q: postgres.Sql | postgres.TransactionSql, projectId: string) => (await q<Array<{ documents: number; receipts: number; pages: number; ids: number }>>`
        SELECT (SELECT count(*)::int FROM core.documents WHERE project_id = ${projectId}) AS documents,
            (SELECT count(*)::int FROM core.document_receipts WHERE project_id = ${projectId}) AS receipts,
            (SELECT count(*)::int FROM core.received_pages WHERE project_id = ${projectId}) AS pages,
            (SELECT count(*)::int FROM core.memory_ids WHERE project_id = ${projectId}) AS ids`).map((r) => [r.documents, r.receipts, r.pages, r.ids])[0];
    const rolledBack = async <T>(body: (q: postgres.TransactionSql) => Promise<T>): Promise<T> => {
        let out!: T;
        await s.sql.begin(async (q) => { out = await body(q); throw new Error('TEST rollback'); }).catch((error: unknown) => { if ((error as Error).message !== 'TEST rollback') throw error; });
        return out;
    };
    assert.deepEqual([await rows(s.sql, w.projectId), await rows(s.sql, v.projectId)], [[2, 2, 1, 2], [2, 2, 1, 2]],
        'the positive control: the page\'s document and the item\'s, a receipt each, the page\'s count, and the memory ids of the two writes');
    assert.deepEqual(await rolledBack(async (q) => { await q`DELETE FROM core.projects WHERE project_id = ${w.projectId}`; return [await rows(q, w.projectId), await rows(q, v.projectId)]; }),
        [[0, 0, 0, 0], [2, 2, 1, 2]]);
    assert.deepEqual(await rolledBack(async (q) => { await q`DELETE FROM core.clusters WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`; return rows(q, w.projectId); }), [0, 0, 0, 0]);
    assert.deepEqual(await rolledBack(async (q) => {
        await q`ALTER TABLE core.documents DROP CONSTRAINT documents_cluster_fk`;
        await q`DELETE FROM core.projects WHERE project_id = ${w.projectId}`;
        return rows(q, w.projectId);
    }), [2, 2, 1, 0], 'with no key to the Space the documents\' rows, and their receipts and their pages with them, outlive their project');
    assert.deepEqual(await rolledBack(async (q) => {
        await q`ALTER TABLE core.memory_ids DROP CONSTRAINT memory_ids_cluster_fk`;
        await q`DELETE FROM core.projects WHERE project_id = ${w.projectId}`;
        return rows(q, w.projectId);
    }), [0, 0, 0, 2], 'with no key to the Space the memory ids outlive their project');
});

// ---------------------------------------------------------------- a version's place, its receipt's ticket

/** What a page's job came to: its state, its outcome, its version and its version's order, and whether it holds a request or a namespace. */
const endOf = async (jobId: string) => (await s.sql<Array<{ state: string; outcome: unknown; document_version: number | null; version_order: number | null; holds: boolean }>>`
    SELECT state, outcome, document_version, version_order, (request IS NOT NULL OR tier3_ns IS NOT NULL OR sealed IS NOT NULL) AS holds FROM core.ingest_jobs WHERE job_id = ${jobId}`)[0];
/** A page its document overtook, as its job keeps it: ended at its admission, nothing written, of no version, holding nothing. */
const OVERTAKEN_END = { state: 'succeeded', outcome: { written: 0, unchanged: 'older_version' }, document_version: 0, version_order: 0, holds: false };
/** The versions of the world's document recorded overtaken, by their ids. */
const overtakenOf = async (w: World) => (await s.sql<Array<{ version_id: string }>>`SELECT o.version_id FROM core.overtaken_versions o
    JOIN core.documents d USING (project_id, document_id) WHERE d.project_id = ${w.projectId} AND d.source_doc = ${DOC} ORDER BY o.version_id`).map((row) => row.version_id);

test('@lesson a version whose first page\'s ticket is below its document\'s newest received version\'s is overtaken: ended at its admission, succeeded with nothing written, nothing of it received, held, claimed or reserved, its memory id bound and the version recorded, and each later page of it overtaken whatever its ticket; the same versions in their tickets\' order both received, the older one\'s later page overtaken with no record of it', WAITS, async () => {
    const [tA, tB, tC, tD] = [++tickets, ++tickets, ++tickets, ++tickets];
    const w = await world();
    const [A, B] = [hex(16), hex(16)];
    const fresh = `[PERSON_${hex(8)}]`;
    assert.deepEqual((await enqueue(w, { page: 1, version: B, pages: '1', ticket: tB })).orders, [1, 1], 'B, received first: version 1');
    const a1 = input(w, { page: 1, version: A, pages: '1-2', ticket: tA }, undefined, undefined, [fresh]);
    const a1Answer = await enqueueMaskedIngest(s.db, a1);
    assert.ok(a1Answer.ok && a1Answer.named.enqueued && a1Answer.named.state === 'succeeded', JSON.stringify(a1Answer));
    assert.deepEqual(await endOf(a1.jobId), OVERTAKEN_END, 'A\'s first page, its ticket below B\'s');
    assert.deepEqual([await versionRows(w), await overtakenOf(w)], [{ [B]: 1 }, [A]], 'A never received, and recorded overtaken');
    assert.equal((await s.sql`SELECT 1 FROM core.memory_ids WHERE project_id = ${w.projectId} AND memory_id = ${a1.memoryId}`).length, 1, 'its memory id bound');
    assert.equal((await s.sql`SELECT 1 FROM core.entity_identity WHERE project_id = ${w.projectId} AND entity_id = ${fresh.slice(8, 24)}`).length, 0, 'its new name not claimed');
    assert.equal((await s.sql`SELECT 1 FROM core.tier3_namespaces WHERE project_id = ${w.projectId} AND ns = ${a1.sealed.namespace}`).length, 0, 'no namespace reserved');
    const a2 = await enqueue(w, { page: 2, version: A, pages: '1-2', ticket: tC });
    assert.deepEqual(await endOf(a2.named), OVERTAKEN_END, 'A\'s next page, its ticket past B\'s: overtaken by A\'s record');
    assert.deepEqual((await enqueue(w, { page: 3, ticket: tD })).orders[0], 2, 'a page sent alone after them: version 2');
    assert.deepEqual([await versionRows(w), (await documentRow(w))!.admitted_order], [{ [B]: 1 }, 4], 'four pages admitted, two versions received');
    // The control: the same four in their tickets' order, both versions received; A's next page is of a version over, which its receipt says.
    const v = await world();
    assert.deepEqual((await enqueue(v, { page: 1, version: A, pages: '1-2', ticket: tA })).orders, [1, 1]);
    assert.deepEqual((await enqueue(v, { page: 1, version: B, pages: '1', ticket: tB })).orders, [2, 2]);
    assert.deepEqual((await enqueue(v, { page: 2, version: A, pages: '1-2', ticket: tC })).orders, [0, 3]);
    assert.deepEqual((await enqueue(v, { page: 3, ticket: tD })).orders, [3, 4]);
    assert.deepEqual([await versionRows(v), await overtakenOf(v)], [{ [A]: 1, [B]: 2 }, []]);
});

test('@lesson a page sent alone whose ticket is below its document\'s open version\'s is older than it: overtaken, never refused, the version still open; one received after it is refused, 409 version_open', WAITS, async () => {
    const [t1, t2, t3] = [++tickets, ++tickets, ++tickets];
    const w = await world();
    const V = hex(16);
    await enqueue(w, { page: 1, version: V, pages: '1-2', ticket: t2 });
    const older = input(w, { page: 3, ticket: t1 });
    const answer = await enqueueMaskedIngest(s.db, older);
    assert.ok(answer.ok && answer.named.state === 'succeeded', JSON.stringify(answer));
    assert.deepEqual(await endOf(older.jobId), OVERTAKEN_END);
    assert.deepEqual(await documentRow(w), { admitted_order: 2, open_version: V, open_pages: 1 }, 'its order moved, the version open as it was');
    assert.deepEqual(await refusedPage(w, { page: 3, ticket: t3 }), { ok: false, refusal: 'version_open', openVersion: V }, 'the control: a page received after the open version');
});

test('@lesson a memory written again under its id with a ticket below its newest version\'s is overtaken, its version as it was; in their tickets\' order, the newer received', WAITS, async () => {
    const [t1, t2, t3] = [++tickets, ++tickets, ++tickets];
    const w = await world();
    const M = hex(16);
    const newer = { ...writeUnder(w, M), receiptTicket: t2 };
    assert.ok((await enqueueMaskedIngest(s.db, newer)).ok);
    const older = { ...writeUnder(w, M), receiptTicket: t1 };
    const answer = await enqueueMaskedIngest(s.db, older);
    assert.ok(answer.ok && answer.named.state === 'succeeded', JSON.stringify(answer));
    assert.deepEqual(await endOf(older.jobId), OVERTAKEN_END);
    const received = async () => (await s.sql<Array<{ received_version: number }>>`SELECT received_version FROM core.documents WHERE project_id = ${w.projectId} AND source_doc = ${`mem_${M}`}`)[0]?.received_version;
    assert.equal(await received(), 1, 'the newer write alone received');
    const third = { ...writeUnder(w, M), receiptTicket: t3 };
    assert.ok((await enqueueMaskedIngest(s.db, third)).ok);
    assert.deepEqual([await received(), (await endOf(third.jobId))?.state], [2, 'held'], 'the control: a write received after it, version 2');
});

test('@lesson a page its document overtakes and a page that receives their version, decided at once, are in a line on the document\'s row: in either order both pages under the version received, or both overtaken and the version recorded', WAITS, async (t) => {
    for (const receivingFirst of [true, false]) {
        const [tLow, tW, tHigh] = [++tickets, ++tickets, ++tickets];
        const w = await world();
        const [V, W] = [hex(16), hex(16)];
        await enqueue(w, { page: 1, version: W, pages: '1', ticket: tW });
        const low = input(w, { page: 1, version: V, pages: '1-2', ticket: tLow });
        const high = input(w, { page: 2, version: V, pages: '1-2', ticket: tHigh });
        const gate = barrier(t);
        let locked!: () => void;
        const holding = new Promise<void>((resolve) => { locked = resolve; });
        const held = s.db.transaction(async (tx) => {
            await tx.execute(sql`SELECT 1 FROM core.documents WHERE project_id = ${w.projectId} AND source_doc = ${DOC} FOR UPDATE`);
            locked();
            await gate.opened;
        });
        await holding;
        const [first, second] = receivingFirst ? [high, low] : [low, high];
        const firstAnswer = enqueueMaskedIngest(s.db, first);
        await waiting(t, 1, 'the first page on the document\'s row');
        const secondAnswer = enqueueMaskedIngest(s.db, second);
        await waiting(t, 2, 'both pages on the document\'s row');
        gate.open();
        await held;
        assert.ok([await firstAnswer, await secondAnswer].every((answer) => answer.ok));
        const ends = [(await endOf(low.jobId))!, (await endOf(high.jobId))!];
        if (receivingFirst) {
            assert.deepEqual(ends.map((e) => [e.state, e.document_version]), [['held', 2], ['held', 2]], 'V received by its higher page, its lower one its page');
            assert.deepEqual([await versionRows(w), await overtakenOf(w)], [{ [W]: 1, [V]: 2 }, []]);
        } else {
            assert.deepEqual(ends, [OVERTAKEN_END, OVERTAKEN_END], 'V overtaken by its lower page, its higher one by the record');
            assert.deepEqual([await versionRows(w), await overtakenOf(w)], [{ [W]: 1 }, [V]]);
        }
    }
});
