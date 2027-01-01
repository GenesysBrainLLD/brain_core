// A deleted document's fence (core.document_fences; storeErasure.ts, eraseDocument; maskedIngest.ts, the reception's placed), on a database
// made from the delivered DDL: a write whose door took its receipt ticket before a deletion's last statement, or a page of a version any
// deletion of the source left short of its last page, is refused, document_deleted, nothing of it written, whatever its statement's snapshot saw of the
// document, whether it would make the source anew or reach the document a later upload made; a write whose door took its ticket after, a
// new upload, makes the source anew at version 1, and its later pages and versions are received. The fence goes with its Space.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { DELETION_KEPT_MS, purgeDeletedSpace } from './deletions.ts';
import { KEEPS } from '../masker/testing/untold.ts';
import { INGEST_QUEUE_BATCH } from '../worker/ingestWorker.ts';
import { eraseDocument } from './storeErasure.ts';
import { held } from './testing/held.ts';
import { apiKeyWorld } from './testing/apiKeyWorld.ts';
import { receiptTicketOf } from './testing/maskedJob.ts';
import { deadLeft } from './testing/residue.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { searchWorld } from './testing/searchWorld.ts';
import { admitted, lockWaits, markOf, reachedBy, receive, relayed, stageKey, stageWorld, WAITS, type StageWorld } from './testing/stageWorld.ts';
import { createUpkeepRunner } from '../worker/upkeepRunner.ts';
import type { DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { inClientForm } from '../../../../packages/masker-wire/src/index.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const hex = (bytes: number): string => randomBytes(bytes).toString('hex');
const REFUSED = { ok: false, refusal: 'document_deleted' };

/** The rows of `w`'s Space of a source, by its client's id: its document's id and received version, if any. */
const sourceRows = async (w: StageWorld, sourceDoc: string) => (await s.sql<Array<{ id: string; received: number }>>`SELECT document_id AS id,
    received_version AS received FROM core.documents WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId} AND source_doc = ${sourceDoc}`)
    .map((r) => ({ id: r.id, received: r.received }));

/** The jobs a write's job id names: none for a refused write. */
const jobsOf = async (jobId: string) => (await s.sql`SELECT 1 FROM core.ingest_jobs WHERE job_id = ${jobId}`).length;

/** The versions a document received, in their order: each one's number and the id of the version sent whole it is, none for another write. */
const receiptsOf = async (w: StageWorld, documentId: string) => (await s.sql<Array<{ version: number; id: string | null }>>`SELECT version, version_id AS id
    FROM core.document_receipts WHERE project_id = ${w.projectId} AND document_id = ${documentId} ORDER BY version`).map((r) => [r.version, r.id]);

/** What a write moves beside its own rows: the order of the document of a source and that of a memory id, none where no row is there. */
const ordersOf = async (w: StageWorld, sourceDoc: string, memoryId: string) => [
    (await s.sql<Array<{ n: number }>>`SELECT admitted_order AS n FROM core.documents WHERE project_id = ${w.projectId} AND source_doc = ${sourceDoc}`).map((r) => r.n),
    (await s.sql<Array<{ n: number }>>`SELECT admitted_order AS n FROM core.memory_ids WHERE project_id = ${w.projectId} AND memory_id = ${memoryId}`).map((r) => r.n),
];

/** The SQL function `fn` made to refuse every call, XX000, until the function returned puts it back, as the lesson's end does in any case. */
async function refusing(t: TestContext, fn: string): Promise<() => Promise<void>> {
    const [{ definition }] = await s.sql<Array<{ definition: string }>>`SELECT pg_catalog.pg_get_functiondef(${fn}::pg_catalog.regproc) AS definition`;
    const back = async () => { await s.sql.unsafe(definition); };
    t.after(back);
    await s.sql.unsafe(definition.replace(/BEGIN[\s\S]*END/u, "BEGIN\n    RAISE EXCEPTION 'a fence read' USING ERRCODE = 'XX000';\nEND"));
    return back;
}

/** What the reception's failure of a function made to refuse every call names: its code. */
const calledRefusing = (error: unknown): boolean => (error as { code?: unknown }).code === 'XX000';

// @lesson -- red with the deletion writing no fence (storeErasure.ts, eraseDocument, the fence), or the reception reading none (maskedIngest.ts,
// placed, core.document_fenced): a write admitted before the deletion, received after it, made the deleted document anew, a new id at
// version 1 whose stages published what the deletion had taken.
test('a write admitted before its document\'s deletion is refused after it, document_deleted, nothing written; one admitted after, a new upload, makes it anew at version 1', WAITS, async () => {
    const w = await stageWorld(s);
    const first = await receive(s, w, { content: 'TEST The osprey signed the ledger.' });
    const before = await receiptTicketOf(s.db);
    const mark = await markOf(s, w);
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: first.documentId }), { erased: true });
    const late = await admitted(s, w, { memoryId: first.memoryId, ticket: before, mark, content: 'TEST The osprey delivered the postponed page.' });
    assert.deepEqual(late.answer, REFUSED);
    assert.deepEqual([await sourceRows(w, `mem_${first.memoryId}`), await jobsOf(late.jobId)], [[], 0], 'nothing of it written');
    const anew = await receive(s, w, { memoryId: first.memoryId, content: 'TEST The osprey signed the ledger again.' });
    assert.notEqual(anew.documentId, first.documentId);
    assert.equal(anew.version, 1, 'the source made anew, at version 1');
});

// @lesson -- red with the fence's ticket taken before the deletion's last statement, or read off what was received rather than taken from
// the sequence (storeErasure.ts, the fence's nextval): a write whose door took its ticket while the deletion ran makes the document anew.
test('the fence\'s ticket is taken by the deletion\'s last statement: a write whose door took its ticket while the deletion ran is refused once it committed', WAITS, async (t) => {
    const w = await stageWorld(s);
    const first = await receive(s, w, { content: 'TEST The heron counted the crates.' });
    const { db, relay } = await relayed(t, s, { holdingText: 'WITH fence AS' });
    relay.hold(true);
    const fencing = relay.nextHeld();
    const deleting = eraseDocument(db, { projectId: w.projectId, documentId: first.documentId });
    await reachedBy(fencing, deleting, 'the deletion\'s last statement');
    const during = await receiptTicketOf(s.db);
    const mark = await markOf(s, w);
    relay.hold(false);
    relay.release();
    assert.deepEqual(await deleting, { erased: true });
    const late = await admitted(s, w, { memoryId: first.memoryId, ticket: during, mark, content: 'TEST The heron counted the crates twice.' });
    assert.deepEqual(late.answer, REFUSED);
    assert.deepEqual(await sourceRows(w, `mem_${first.memoryId}`), []);
});

// @lesson -- red with the fence's open version not compared (core.document_fenced): the next page of a version the deletion left open,
// admitted after it, makes the document anew of a version whose first page was deleted.
test('a page of the version its document\'s deletion left open is refused whenever admitted; a page of another version makes the document anew', WAITS, async () => {
    const w = await stageWorld(s);
    const sourceDoc = `pdf_${hex(8)}`;
    const open = hex(16);
    const first = await receive(s, w, { content: 'TEST Page one of the survey.', page: { sourceDoc, number: 1, version: open, pages: '1-2' } });
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: first.documentId }), { erased: true });
    const next = await admitted(s, w, { content: 'TEST Page two of the survey.', page: { sourceDoc, number: 2, version: open, pages: '1-2' } });
    assert.deepEqual(next.answer, REFUSED, 'its ticket taken after the deletion, its version the one left open');
    assert.deepEqual(await sourceRows(w, sourceDoc), []);
    const again = await receive(s, w, { content: 'TEST Page one of the survey, sent again.', page: { sourceDoc, number: 1, version: hex(16), pages: '1-2' } });
    assert.deepEqual((await sourceRows(w, sourceDoc)).map((r) => [r.id, r.received]), [[again.documentId, 1]], 'a new version, a new upload');
});

// @lesson -- red with the fence naming the version open on the document alone (storeErasure.ts, unfinishedVersions), each by its own term: with the document go
// the receipts and the records that say a version is over, and its next page, sent after the deletion, makes the document anew of a version whose first
// pages are gone, open for a week.
test('a page of a version that was over when its document was deleted, short of its last page, is refused after it whenever admitted, whichever way it ended -- a newer version received, a week with no page of it, closed by a page sent alone, overtaken before it was received --; a page of one that came whole makes the document anew', WAITS, async () => {
    const w = await stageWorld(s);
    const sourceDoc = `pdf_${hex(8)}`;
    const versions = { early: hex(16), lapsed: hex(16), closed: hex(16), overtaken: hex(16), whole: hex(16) };
    const page = (version: string, number: number, ticket?: number) => admitted(s, w, { content: `TEST Page ${number} of the inventory.`, page: { sourceDoc, number, version, pages: '1-2' }, ...(ticket === undefined ? {} : { ticket }) });
    const before = await receiptTicketOf(s.db);
    const first = await receive(s, w, { content: 'TEST Page one of the inventory.', page: { sourceDoc, number: 1, version: versions.early, pages: '1-2' } });
    for (const number of [1, 2]) assert.ok((await page(versions.whole, number)).answer.ok);
    assert.ok((await page(versions.closed, 1)).answer.ok);
    await receive(s, w, { content: 'TEST Page nine of the inventory, sent alone.', page: { sourceDoc, number: 9, closes: versions.closed } });
    assert.ok((await page(versions.overtaken, 1, before)).answer.ok);
    assert.ok((await page(versions.lapsed, 1)).answer.ok);
    await s.sql`UPDATE core.documents SET open_version = NULL, open_pages = 0 WHERE document_id = ${first.documentId}`;
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: first.documentId }), { erased: true });
    const [fence] = await s.sql<Array<{ versions: string[] }>>`SELECT open_versions AS versions FROM core.document_fences WHERE project_id = ${w.projectId}`;
    const { whole, ...over } = versions;
    assert.deepEqual([...fence!.versions].sort(), Object.values(over).sort(), 'each once, and no version that came whole');
    for (const [way, version] of Object.entries(over)) assert.deepEqual((await page(version, 2)).answer, REFUSED, way);
    assert.deepEqual(await sourceRows(w, sourceDoc), []);
    assert.ok((await page(whole, 2)).answer.ok);
    assert.equal((await sourceRows(w, sourceDoc)).length, 1);
});

// @lesson -- red with the versions a deletion leaves short read as it locks the document (storeErasure.ts, unfinishedVersions), on a snapshot from before the page it waited behind:
// the fence misses the version that page opened, or was late of, and its next page makes the document anew.
test('a deletion that waits behind a page in flight fences that page\'s version too, opened by it or overtaken: its next page is refused, nothing written', WAITS, async (t) => {
    const w = await stageWorld(s);
    for (const [way, named] of [['opened by the page in flight', 2], ['overtaken, the page in flight late', 0]] as const) {
        const [sourceDoc, version, before] = [`pdf_${hex(8)}`, hex(16), await receiptTicketOf(s.db)];
        const first = await receive(s, w, { content: 'TEST Page one of the harbour book.', page: { sourceDoc, number: 1 } });
        const page = (number: number) => ({ content: `TEST Page ${number} of the harbour book.`, page: { sourceDoc, number, version, pages: '1-3' } });
        let commit!: () => void;
        const held = new Promise<void>((resolve) => { commit = resolve; });
        t.signal.addEventListener('abort', () => commit(), { once: true });
        let received!: (answer: unknown) => void;
        const answered = new Promise<unknown>((resolve) => { received = resolve; });
        const receiving = s.db.transaction(async (tx) => {
            const { answer } = await admitted({ ...s, db: tx as unknown as typeof s.db }, w, { ...page(1), ...(named === 0 ? { ticket: before } : {}) });
            received(answer.ok ? answer.named.version : answer);
            await held;
        });
        assert.equal(await Promise.race([answered, receiving]), named, way);
        const deleting = eraseDocument(s.db, { projectId: w.projectId, documentId: first.documentId });
        await lockWaits(t, s, 1, 'the deletion behind the page', deleting);
        commit();
        await receiving;
        assert.deepEqual(await deleting, { erased: true });
        assert.deepEqual((await admitted(s, w, page(2))).answer, REFUSED, way);
        assert.deepEqual(await sourceRows(w, sourceDoc), [], way);
    }
});

// @lesson -- red with no decision taken again where the row the statement read was deleted under its upsert (maskedIngest.ts, placed,
// GB006): the upsert makes the source anew with what it decided of the deleted row, at version 2.
test('a write whose statement read the document its deletion was taking decides again once the deletion committed: its ticket taken after the fence, it makes the source anew at version 1', WAITS, async (t) => {
    const w = await stageWorld(s);
    const first = await receive(s, w, { content: 'TEST The kestrel sorted the letters.' });
    const { db, relay } = await relayed(t, s, { holdingText: 'commit\0' });
    relay.hold(true);
    const committing = relay.nextHeld();
    const deleting = eraseDocument(db, { projectId: w.projectId, documentId: first.documentId });
    await reachedBy(committing, deleting, 'the deletion\'s COMMIT');
    const after = await receiptTicketOf(s.db);
    const writing = admitted(s, w, { memoryId: first.memoryId, ticket: after, content: 'TEST The kestrel sorted the letters again.' });
    await lockWaits(t, s, 1, 'the write behind the deletion', writing);
    relay.hold(false);
    relay.release();
    assert.deepEqual(await deleting, { erased: true });
    const { answer } = await writing;
    assert.ok(answer.ok, JSON.stringify(answer));
    assert.deepEqual((await sourceRows(w, `mem_${first.memoryId}`)).map((r) => r.received), [1], 'made anew, at version 1');
});

// @lesson -- red with the fence read on the statement's snapshot (core.document_fenced STABLE, or its query inlined): the document of its
// source made and deleted while the write waited, which its snapshot read as none, the write made it anew.
test('a write whose statement read no document of its source, the document made and deleted while it waited, is refused by its fence, read after its insert', WAITS, async (t) => {
    const w = await stageWorld(s);
    const sourceDoc = `pdf_${hex(8)}`;
    const ticket = await receiptTicketOf(s.db);
    const mark = await markOf(s, w);
    const letGo = await held(t, s.sql, (q) => q`SELECT 1 FROM core.clusters WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId} FOR NO KEY UPDATE`);
    const writing = admitted(s, w, { content: 'TEST Page two of the map.', ticket, mark, page: { sourceDoc, number: 2 } });
    await lockWaits(t, s, 1, 'the write behind the Space\'s row', writing);
    // Its source's document, made and deleted meanwhile by statements the Space's row does not hold up: its fence committed after the write's snapshot.
    const documentId = `doc_${hex(16)}`;
    await s.sql`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version, received_ticket, session_id)
        VALUES (${w.projectId}, ${w.clusterId}, ${documentId}, 'subject', ${w.writer}, ${sourceDoc}, 1, ${await receiptTicketOf(s.db)}, ${hex(16)})`;
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId }), { erased: true });
    await letGo();
    assert.deepEqual((await writing).answer, REFUSED);
    assert.deepEqual(await sourceRows(w, sourceDoc), []);
});

// @lesson -- red with the fence read on a snapshot of its own at every receipt (maskedIngest.ts, placed, core.document_fenced): a page of a
// document that is there, whose statement's snapshot holds every deletion of its source, paid a snapshot of the fences.
test('a write into a document that is there reads no fence on a snapshot of its own: the fence\'s function, made to refuse every call, is never called', WAITS, async (t) => {
    const w = await stageWorld(s);
    const sourceDoc = `pdf_${hex(8)}`;
    await receive(s, w, { content: 'TEST Page one of the atlas.', page: { sourceDoc, number: 1 } });
    const [{ definition }] = await s.sql<Array<{ definition: string }>>`SELECT pg_catalog.pg_get_functiondef('core.document_fenced'::pg_catalog.regproc) AS definition`;
    t.after(() => s.sql.unsafe(definition));
    await s.sql.unsafe(definition.replace(/BEGIN[\s\S]*END/u, "BEGIN\n    RAISE EXCEPTION 'a fence read' USING ERRCODE = 'XX000';\nEND"));
    const next = await admitted(s, w, { content: 'TEST Page two of the atlas.', page: { sourceDoc, number: 2 } });
    assert.ok(next.answer.ok, JSON.stringify(next.answer));
    await s.sql.unsafe(definition);
    const anew = await admitted(s, w, { content: 'TEST Page one of another atlas.', page: { sourceDoc: `pdf_${hex(8)}`, number: 1 } });
    assert.ok(anew.answer.ok, 'the control: a source made anew reads the fence');
});

// @lesson -- red with a fence keyed by less than its source (core.document_fence_key: its writer's kind, the writer, the client's id): a page of another
// writer's document under the same client's id, or of another document of the writer's, is refused for a document it is none of.
test('a fence refuses the writes of its own source alone -- another writer\'s document of the same client\'s id, an app\'s whose id is that writer\'s, and the writer\'s others are received --, and names neither the writer nor the client\'s id', WAITS, async () => {
    const world = await stageWorld(s);
    const key = await stageKey(s, world);
    // A subject is any text the identity provider gives: here the very id of the project's app.
    await searchWorld(s).member(world.projectId, world.clusterId, key.appId);
    const w: StageWorld = { ...world, writer: key.appId };
    const page = (sourceDoc: string) => ({ sourceDoc, number: 1 });
    const [deleted, another] = [`pdf_${hex(8)}`, `pdf_${hex(8)}`];
    const first = await receive(s, w, { content: 'TEST Page one of the inventory.', page: page(deleted) });
    const [ticket, mark] = [await receiptTicketOf(s.db), await markOf(s, w)];
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: first.documentId }), { erased: true });
    const late = { content: 'TEST Page one, postponed.', ticket, mark };
    assert.deepEqual((await admitted(s, w, { ...late, page: page(deleted) })).answer, REFUSED, 'the control: its own');
    for (const [whose, by, write] of [['another writer\'s', { ...w, writer: w.member }, { page: page(deleted) }], ['the app\'s', w, { page: page(deleted), key }], ['another of the writer\'s', w, { page: page(another) }]] as const) {
        assert.ok((await admitted(s, by, { ...late, ...write })).answer.ok, whose);
    }
    const [{ fence }] = await s.sql<Array<{ fence: string }>>`SELECT to_jsonb(f)::text AS fence FROM core.document_fences f WHERE project_id = ${w.projectId}`;
    for (const named of [w.writer, deleted.slice(4)]) assert.ok(!fence.includes(named), fence);
});

// @lesson -- red with a fence written under a member's kind whoever wrote the document (storeErasure.ts, deleteSource, held.ownerKind): the late page of an
// app's document, or of an end user's, found no fence of its own and made the deleted document anew.
for (const kind of ['app', 'app_end_user'] as const) {
    test(`a page of a document of ${kind === 'app' ? 'an app' : 'an app\'s end user'} deleted, admitted before its deletion or of the version it found open, is refused as a member\'s is`, WAITS, async () => {
        const w = await stageWorld(s);
        const key = await stageKey(s, w);
        const as = kind === 'app' ? { key } : { key, owner: { kind, id: `${key.appId}/${await apiKeyWorld(s).endUser(w.projectId, key.appId)}` } as const };
        const page = (number: number) => ({ sourceDoc: `pdf_${'7'.repeat(16)}`, number, version: '7a'.repeat(16), pages: '1-2' });
        const first = await receive(s, w, { content: 'TEST Page one of the stock list.', page: page(1), ...as });
        const [ticket, mark] = [await receiptTicketOf(s.db), await markOf(s, w)];
        assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: first.documentId }), { erased: true });
        for (const [what, write] of [['admitted before', { ticket, mark, page: page(1) }], ['of the version found open', { page: page(2) }]] as const) {
            assert.deepEqual((await admitted(s, w, { content: 'TEST A page of the stock list, late.', ...write, ...as })).answer, REFUSED, what);
        }
        assert.equal((await s.sql`SELECT 1 FROM core.documents WHERE project_id = ${w.projectId}`).length, 0);
    });
}

// @lesson -- red with the fence kept past its Space (document_fences_cluster_fk ON DELETE CASCADE): a Space's purge fails on its key, or
// leaves the deleted documents' sources named after the Space is gone.
test('a Space\'s purge takes its deleted documents\' fences with it', WAITS, async () => {
    const w = await stageWorld(s);
    const first = await receive(s, w, { content: 'TEST The wren mended the net.' });
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: first.documentId }), { erased: true });
    const fences = async () => (await s.sql`SELECT 1 FROM core.document_fences WHERE project_id = ${w.projectId}`).length;
    assert.equal(await fences(), 1, 'the control: its fence');
    await s.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
    assert.deepEqual(await purgeDeletedSpace(s.db, Date.now() + DELETION_KEPT_MS + 1_000, INGEST_QUEUE_BATCH, KEEPS), { projectId: w.projectId, spaceId: w.clusterId });
    assert.equal(await fences(), 0);
});

// @lesson -- red with the fences left out of the document's upkeep (storeErasure.ts, DOCUMENT_ROOTS): a second deletion of a source moves
// its fence, whose dead version stays in the table until an autovacuum.
test('a source deleted twice moves its fence to the newer ticket, and the upkeep leaves no dead version of it', WAITS, async (t) => {
    const w = await stageWorld(s);
    const first = await receive(s, w, { content: 'TEST The lark read the minutes.' });
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: first.documentId }), { erased: true });
    const ticketOf = async () => Number((await s.sql`SELECT ticket::text FROM core.document_fences WHERE project_id = ${w.projectId}`)[0]!.ticket);
    const was = await ticketOf();
    const second = await receive(s, w, { memoryId: first.memoryId, content: 'TEST The lark read the minutes again.' });
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: second.documentId }), { erased: true });
    assert.ok(await ticketOf() > was, 'the fence moved to the newer deletion\'s ticket');
    const upkeep = createUpkeepRunner({ database: { db: s.db } as DatabaseHandle });
    t.after(() => upkeep.close());
    assert.ok(await upkeep.pass() > 0, 'the upkeep served');
    assert.deepEqual(await deadLeft(s, ['document_fences']), {}, 'no dead version of the fence');
});

// @lesson -- red with a deletion's open version written over those of the fence (storeErasure.ts, eraseDocument, the fence's open_versions):
// the source uploaded again and deleted again forgot the version its first deletion left open, whose later pages made it anew, complete.
test('a source deleted twice keeps the version its first deletion left open: its pages, sent after the second deletion, are refused, nothing written', WAITS, async () => {
    const w = await stageWorld(s);
    const sourceDoc = `pdf_${hex(8)}`;
    const open = hex(16);
    const first = await receive(s, w, { content: 'TEST Page one of the clinic survey.', page: { sourceDoc, number: 1, version: open, pages: '1-2' } });
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: first.documentId }), { erased: true });
    const second = await receive(s, w, { content: 'TEST The clinic survey, uploaded again.', page: { sourceDoc, number: 1, version: hex(16), pages: '1' } });
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: second.documentId }), { erased: true });
    const two = await admitted(s, w, { content: 'TEST Page two of the clinic survey, sent again.', page: { sourceDoc, number: 2, version: open, pages: '1-2' } });
    const one = await admitted(s, w, { content: 'TEST Page one of the clinic survey, sent again.', page: { sourceDoc, number: 1, version: open, pages: '1-2' } });
    assert.deepEqual([two.answer, one.answer], [REFUSED, REFUSED]);
    assert.deepEqual([await sourceRows(w, sourceDoc), await jobsOf(two.jobId), await jobsOf(one.jobId)], [[], 0, 0], 'nothing of them written');
    const [fence] = await s.sql<Array<{ versions: string[] }>>`SELECT open_versions AS versions FROM core.document_fences WHERE project_id = ${w.projectId}`;
    assert.deepEqual(fence?.versions, [open], 'the version the first deletion left open, the second deletion finding none');
});

// @lesson -- red with no fence read for a page of a version its document holds not (maskedIngest.ts, decided's fenceable, its version's term):
// pages of the version a deletion left open, sent after a new upload made the source anew, enter the new document as its newest version,
// and the page that completes it publishes the deleted pages' text.
test('a page of the version a deletion left open, sent after a new upload made the source anew, is refused: nothing of it enters the new document', WAITS, async () => {
    const w = await stageWorld(s);
    const sourceDoc = `pdf_${hex(8)}`;
    const open = hex(16);
    const first = await receive(s, w, { content: 'TEST Page one of the clinic ledger.', page: { sourceDoc, number: 1, version: open, pages: '1-2' } });
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: first.documentId }), { erased: true });
    const upload = hex(16);
    const anew = await receive(s, w, { content: 'TEST The clinic ledger, uploaded again.', page: { sourceDoc, number: 1, version: upload, pages: '1' } });
    const two = await admitted(s, w, { content: 'TEST Page two of the clinic ledger, sent again.', page: { sourceDoc, number: 2, version: open, pages: '1-2' } });
    const one = await admitted(s, w, { content: 'TEST Page one of the clinic ledger, sent again.', page: { sourceDoc, number: 1, version: open, pages: '1-2' } });
    assert.deepEqual([two.answer, one.answer], [REFUSED, REFUSED]);
    assert.deepEqual([await sourceRows(w, sourceDoc), await receiptsOf(w, anew.documentId), await jobsOf(two.jobId), await jobsOf(one.jobId)],
        [[{ id: anew.documentId, received: 1 }], [[1, upload]], 0, 0], 'the new upload alone, at its version 1');
});

// @lesson -- red with no fence read for a write older than its document's newest version (maskedIngest.ts, decided's fenceable, a.overtaken, in
// a memory's form and a page's sent alone): a write admitted before the deletion, received after a new upload made the source anew, is
// received as overtaken, its job and its orders written.
test('a write admitted before its document\'s deletion, received after a new upload made the source anew, is refused, nothing written', WAITS, async () => {
    const w = await stageWorld(s);
    const memory = await receive(s, w, { content: 'TEST The plover filed the claim.' });
    const sourceDoc = `pdf_${hex(8)}`;
    const page = await receive(s, w, { content: 'TEST Page one of the claim, sent alone.', page: { sourceDoc, number: 1 } });
    const before = await receiptTicketOf(s.db);
    const mark = await markOf(s, w);
    for (const deleted of [memory, page]) assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: deleted.documentId }), { erased: true });
    await receive(s, w, { memoryId: memory.memoryId, content: 'TEST The plover filed the claim again.' });
    await receive(s, w, { content: 'TEST Page one of the claim, sent alone again.', page: { sourceDoc, number: 1 } });
    const pageId = inClientForm(hex(16));
    const orders = async () => [await ordersOf(w, `mem_${memory.memoryId}`, memory.memoryId), await ordersOf(w, sourceDoc, pageId)];
    const was = await orders();
    const late = await admitted(s, w, { memoryId: memory.memoryId, ticket: before, mark, content: 'TEST The plover filed the postponed claim.' });
    const latePage = await admitted(s, w, { memoryId: pageId, ticket: before, mark, content: 'TEST Page two of the claim, sent alone.', page: { sourceDoc, number: 2 } });
    assert.deepEqual([late.answer, latePage.answer], [REFUSED, REFUSED]);
    assert.deepEqual([await orders(), await jobsOf(late.jobId), await jobsOf(latePage.jobId)], [was, 0, 0], 'no order moved, no job');
});

// @lesson -- red with no fence read for a page of a version its document holds, older than that document's newest version (maskedIngest.ts,
// decided's fenceable, its ticket's term): a page admitted before the deletion, of the version a new upload made the source anew with,
// completes that version.
test('a page admitted before its source\'s deletion, of the version a new upload made the source anew with, is refused, the version left open', WAITS, async () => {
    const w = await stageWorld(s);
    const sourceDoc = `pdf_${hex(8)}`;
    const first = await receive(s, w, { content: 'TEST Page one of the old charter, sent alone.', page: { sourceDoc, number: 1 } });
    // Page two's door, taken before the deletion; page one's, after it.
    const before = await receiptTicketOf(s.db);
    const mark = await markOf(s, w);
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: first.documentId }), { erased: true });
    const version = hex(16);
    const one = await receive(s, w, { content: 'TEST Page one of the new charter.', page: { sourceDoc, number: 1, version, pages: '1-2' } });
    const two = await admitted(s, w, { content: 'TEST Page two of the new charter.', ticket: before, mark, page: { sourceDoc, number: 2, version, pages: '1-2' } });
    assert.deepEqual(two.answer, REFUSED);
    const [row] = await s.sql<Array<{ open: string | null }>>`SELECT open_version AS open FROM core.documents WHERE project_id = ${w.projectId} AND document_id = ${one.documentId}`;
    assert.deepEqual([row?.open, await jobsOf(two.jobId)], [version, 0], 'nothing of it written, its version still open');
});

// @lesson -- red with the fence refusing every write into a document that is there that a fence could refuse, its terms unread (maskedIngest.ts,
// placed, core.document_fence_refuses): a new upload's next version, which no deletion fenced, is refused as deleted.
test('a new upload of a deleted source, a new version sent whole, is received, and so are its later pages and its next versions', WAITS, async () => {
    const w = await stageWorld(s);
    const sourceDoc = `pdf_${hex(8)}`;
    const first = await receive(s, w, { content: 'TEST Page one of the harbour plan.', page: { sourceDoc, number: 1, version: hex(16), pages: '1-3' } });
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: first.documentId }), { erased: true });
    const upload = hex(16);
    const written = [
        await admitted(s, w, { content: 'TEST Page one of the harbour plan, uploaded again.', page: { sourceDoc, number: 1, version: upload, pages: '1-2' } }),
        await admitted(s, w, { content: 'TEST Page two of the harbour plan, uploaded again.', page: { sourceDoc, number: 2, version: upload, pages: '1-2' } }),
        await admitted(s, w, { content: 'TEST The harbour plan, its next version.', page: { sourceDoc, number: 1, version: hex(16), pages: '1' } }),
        await admitted(s, w, { content: 'TEST A page of the harbour plan, sent alone.', page: { sourceDoc, number: 2 } }),
    ];
    assert.deepEqual(written.map(({ answer }) => (answer.ok ? answer.named.version : answer)), [1, 1, 2, 3], 'each received, in the versions of one document');
    assert.deepEqual((await sourceRows(w, sourceDoc)).map((r) => r.received), [3]);
});

// @lesson -- red with the fence read at every write into a document that is there (maskedIngest.ts, decided's fenceable), or read there on a
// snapshot of its own (placed, core.document_fenced): a page of its version or a write in its order, which no fence can refuse, pays a read.
test('a write into a document that is there reads its fence on its statement\'s snapshot, and only where a fence can refuse it', WAITS, async (t) => {
    const w = await stageWorld(s);
    const sourceDoc = `pdf_${hex(8)}`;
    await receive(s, w, { content: 'TEST Page one of the tide table.', page: { sourceDoc, number: 1, version: hex(16), pages: '1' } });
    const memory = await receive(s, w, { content: 'TEST The tern logged the tide.' });
    // On the statement's snapshot: with the function of a snapshot of its own refusing every call, a new version's first page is received.
    const fresh = await refusing(t, 'core.document_fenced');
    const version = hex(16);
    const newer = await admitted(s, w, { content: 'TEST Page one of the tide table, its next version.', page: { sourceDoc, number: 1, version, pages: '1-2' } });
    assert.equal(newer.answer.ok && newer.answer.named.version, 2, JSON.stringify(newer.answer));
    await fresh();
    // Only where a fence can refuse: with the statement's function refusing every call, writes in their order are received.
    const seen = await refusing(t, 'core.document_fence_refuses');
    const inOrder = [
        await admitted(s, w, { content: 'TEST Page two of the tide table, its next version.', page: { sourceDoc, number: 2, version, pages: '1-2' } }),
        await admitted(s, w, { content: 'TEST A page of the tide table, sent alone.', page: { sourceDoc, number: 3 } }),
        await admitted(s, w, { memoryId: memory.memoryId, content: 'TEST The tern logged the tide again.' }),
    ];
    assert.deepEqual(inOrder.map(({ answer }) => (answer.ok ? answer.named.version : answer)), [2, 3, 2]);
    await assert.rejects(admitted(s, w, { content: 'TEST The tide table, a version more.', page: { sourceDoc, number: 1, version: hex(16), pages: '1' } }), calledRefusing,
        'the control: a version\'s first page, which a fence could refuse, calls it');
    await seen();
});
