// The walk at the other deletions (derivedAnswers.ts, retireDerived) and the Space's counter they move first (counterMoved): a document's at a
// request (storeErasure.ts, eraseDocument), a Space's purge (deletions.ts, spaceStep), a writer's parts -- a person's erasure by her account and
// an end user's deletion alike (writerRows.ts, WRITER_PARTS) -- and a person's erasure by identity (storeErasure.ts, erasePersonRows): each
// retires every answer derived from what it takes, in any thread and any Space, with every later answer of its thread, and keeps every other
// answer as it was; each that takes what a turn in flight may read moves that Space's counter, and that Space's alone. And a turn's deletion
// (chatDeletions.ts, deleteMessage), whose thread's later answers go whatever they rest on, the project's rows last, as a document's and an end
// user's take them; the confirmation of what a turn's answer proposed forgotten (forgetProposed): what it forgets, audits, moves and reads; what
// names a memory replaced, which each deletion of it takes (storeErasure.ts, heldWithBinders, bindingsTaken); and the one order a deletion and a
// person's erasure take their locks in, each pair in both orders: the documents before the catalog's versions, those in their ids' order and before
// a thread's rows, all it writes one set in their places' order, the project's step before the upkeep's rows. Every value is invented. Needs a server.

import { after, before, test, type TestContext } from 'node:test';
import { heldWaits, heldWaitsReach } from './testing/waits.ts';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { connectDatabase, type Database, type Transaction } from '../../../../packages/db/src/index.ts';
import { KEEPS } from '../masker/testing/untold.ts';
import { INGEST_QUEUE_BATCH } from '../worker/ingestWorker.ts';
import { deleteConversation, deleteMessage, forgetProposed, type ForgetConfirmed, type MessageDeletion } from './chatDeletions.ts';
import { RETIRED_NOTES } from './derivedAnswers.ts';
import { deletedRow, DELETION_KEPT_MS, purgeDeletedSpace, purgeSpaceStep } from './deletions.ts';
import { postgresError } from './postgresError.ts';
import { eraseDocument, erasePerson, erasePersonRows, type ClearFormsRewrite, type ErasureOnRecord, type PersonErasure, type PersonErasureReport } from './storeErasure.ts';
import { aheadOf, heldAt } from './testing/held.ts';
import { heldRelay, type HeldRelayOptions } from './testing/heldRelay.ts';
import { itemsHolding } from './testing/residue.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { searchWorld } from './testing/searchWorld.ts';
import { sessionProof } from './testing/classesWorld.ts';
import {
    AT, catalogChanged, claimed, laterDoubles, lockWaits, markTaken, reachedBy, receive, relayed, stageJob, stageWorld, threadOf, throughStages, upkeepServed,
    type Received, type StageWorld,
} from './testing/stageWorld.ts';
import { statementLog } from './testing/statementLog.ts';
import { readWriterLeft, WRITER_PARTS, type Writer, writerOf } from './writerRows.ts';
import { TEST_CHANGE_OWNERS } from './testing/changeOwners.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const WAITS = { timeout: 120_000 };
const hex = (bytes: number): string => randomBytes(bytes).toString('hex');
const versionOf = (r: Received): string => `${r.documentId}:${r.version}`;

/** The texts of each thread's answers, by their places, in the order given. */
const answersOf = async (threads: ReadonlyArray<{ readonly conversationId: string }>): Promise<string[][]> => Promise.all(threads.map(async ({ conversationId }) =>
    (await s.sql<Array<{ text: string }>>`SELECT text FROM core.conversation_messages WHERE conversation_id = ${conversationId} AND role = 'answer' ORDER BY position`).map((m) => m.text)));

const counterOf = async (w: StageWorld, clusterId: string): Promise<bigint> => BigInt((await s.sql<Array<{ counter: string }>>`
    SELECT counter::text FROM core.deletion_counters WHERE project_id = ${w.projectId} AND cluster_id = ${clusterId}`)[0]!.counter);

/** A world, and a second Space of its project, its own counter with it. */
async function twoSpaces(): Promise<{ readonly w: StageWorld; readonly second: StageWorld }> {
    const w = await stageWorld(s);
    await searchWorld(s).space(w.projectId, 'second');
    return { w, second: { ...w, clusterId: 'second' } };
}

/** A document received in `w`'s Space and its first stage run: its version 1 published, its passages read as a search reads them. */
async function staged(w: StageWorld, content: string): Promise<Received> {
    const written = await receive(s, w, { content });
    await throughStages(s, w, written, 2, laterDoubles([]));
    return written;
}

/** A record of no document, written in `w`'s Space as a writer of the product never writes one alone, and the write it names. */
async function recordOf(w: StageWorld, ownerId: string): Promise<string> {
    const ns = hex(8);
    const memoryId = hex(16);
    await s.sql`INSERT INTO core.tier3_namespaces ${s.sql({ project_id: w.projectId, cluster_id: w.clusterId, ns, owner_kind: 'family', memory_id: memoryId, masked_by: 'TEST masker' })}`;
    await s.sql`INSERT INTO core.memories (project_id, cluster_id, memory_id, owner_kind, owner_id, memory_type, content, tier3_ns)
        VALUES (${w.projectId}, ${w.clusterId}, ${memoryId}, 'subject', ${ownerId}, 'person', 'TEST A record of no document.', ${ns})`;
    return ns;
}

// @lesson -- red with a document's deletion at a request that retires no answer derived from it (storeErasure.ts, eraseDocument's walk), or
// that moves no counter, another Space's, or its own where it deleted nothing (counterMoved first, rolled back with NothingErased).
test('@lesson a document deleted at a request retires every answer resting on its version, in its Space and another, with every later answer of their threads; another document\'s answer stays; its Space\'s counter moved, another\'s not; asked again, nothing taken and no counter moved', WAITS, async () => {
    const { w, second } = await twoSpaces();
    const owner = { kind: 'subject' as const, id: w.writer };
    const [doc, other] = [await staged(w, 'TEST The harbour fee was paid.'), await staged(w, 'TEST The quay was swept.')];
    const threads = [
        await threadOf(s, w, owner, [{ text: 'Who paid?', answer: 'It rests on it.', answerRow: { source_versions: [versionOf(doc)] } }, { text: 'And then?', answer: 'A later one.' }]),
        await threadOf(s, second, owner, [{ text: 'When?', answer: 'It saw it.', answerRow: { source_versions: [versionOf(doc)] } }]),
        await threadOf(s, w, owner, [{ text: 'Swept?', answer: 'Another document.', answerRow: { source_versions: [versionOf(other)] } }]),
    ];
    const counters = [await counterOf(w, w.clusterId), await counterOf(w, 'second')];
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: doc.documentId }), { erased: true });
    assert.deepEqual(await answersOf(threads), [[RETIRED_NOTES.deleted, RETIRED_NOTES.deleted], [RETIRED_NOTES.deleted], ['Another document.']]);
    assert.deepEqual([await counterOf(w, w.clusterId), await counterOf(w, 'second')], [counters[0]! + 1n, counters[1]]);
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: doc.documentId }), { erased: false });
    assert.equal(await counterOf(w, w.clusterId), counters[0]! + 1n, 'asked again: rolled back, the counter with it');
});

// @lesson -- red with a Space's purge that retires no answer of another Space derived from its documents or its records (deletions.ts,
// spaceStep's walks).
test('@lesson a Space purged retires every answer of another Space resting on its document\'s version or on its record\'s write; another answer stays', WAITS, async () => {
    const { w, second } = await twoSpaces();
    const owner = { kind: 'subject' as const, id: w.writer };
    const doc = await staged(w, 'TEST The harbour fee was paid.');
    const record = await recordOf(w, w.writer);
    const threads = [
        await threadOf(s, second, owner, [{ text: 'Who paid?', answer: 'Its document.', answerRow: { source_versions: [versionOf(doc)] } }]),
        await threadOf(s, second, owner, [{ text: 'Whose record?', answer: 'Its record.', answerRow: { source_writes: [record] } }]),
        await threadOf(s, second, owner, [{ text: 'Anything else?', answer: 'Nothing of it.' }]),
    ];
    await s.sql`UPDATE core.clusters SET deleted_at = ${AT} WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
    assert.deepEqual(await purgeDeletedSpace(s.db, AT.getTime() + DELETION_KEPT_MS, INGEST_QUEUE_BATCH, KEEPS), { projectId: w.projectId, spaceId: w.clusterId });
    assert.deepEqual(await answersOf(threads), [[RETIRED_NOTES.deleted], [RETIRED_NOTES.deleted], ['Nothing of it.']]);
});

// @lesson -- red with a Space's purge of its threads' messages that hands the walk none of their turns' writes (deletions.ts, spaceStep's lot of
// conversation_messages): an answer of another Space resting on one, or on a write derived from one, kept what it read.
test('@lesson a Space purged retires every answer of another Space resting on a turn\'s write of its threads, or on a write derived from one; another answer stays', WAITS, async () => {
    const { w, second } = await twoSpaces();
    const owner = { kind: 'subject' as const, id: w.writer };
    const [turn] = (await threadOf(s, w, owner, [{ text: 'TEST The harbour fee was paid.', answer: 'Noted.' }])).namespaces;
    const derived = hex(8);
    await s.sql`INSERT INTO core.tier3_namespaces ${s.sql({ project_id: w.projectId, cluster_id: second.clusterId, ns: derived, owner_kind: 'family', memory_id: hex(16),
        masked_by: 'TEST masker', sources: [turn!], generating_call: `brief:doc_${hex(16)}` } as never)}`;
    const threads = [
        await threadOf(s, second, owner, [{ text: 'Who paid?', answer: 'Its turn.', answerRow: { source_writes: [turn] } }]),
        await threadOf(s, second, owner, [{ text: 'And so?', answer: 'Derived from it.', answerRow: { source_writes: [derived] } }]),
        await threadOf(s, second, owner, [{ text: 'Anything else?', answer: 'Nothing of it.' }]),
    ];
    await s.sql`UPDATE core.clusters SET deleted_at = ${AT} WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
    assert.deepEqual(await purgeDeletedSpace(s.db, AT.getTime() + DELETION_KEPT_MS, INGEST_QUEUE_BATCH, KEEPS), { projectId: w.projectId, spaceId: w.clusterId });
    assert.deepEqual(await answersOf(threads), [[RETIRED_NOTES.deleted], [RETIRED_NOTES.deleted], ['Nothing of it.']]);
});

// @lesson -- red with a Space's threads purged in another order than from each one's last message back (deletions.ts, spaceStep's lot): a lot taking
// a turn before the answers after it had the walk retire them, the Space's own, unbounded by the lot; and red with the walk asked apart from the lot's
// deletion, a statement more.
test('@lesson a Space\'s threads are purged from each one\'s last message back: no lot retires an answer the Space still holds, and each lot is one statement, its walk in it', WAITS, async (t) => {
    const w = await stageWorld(s);
    const thread = await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: 'TEST First.', answer: 'One.' }, { text: 'TEST Second.', answer: 'Two.' }]);
    const [first, second] = thread.namespaces;
    await s.sql`UPDATE core.conversation_messages SET source_writes = ${[first!]} WHERE conversation_id = ${thread.conversationId} AND position = 2`;
    await s.sql`UPDATE core.conversation_messages SET source_writes = ${[first!, second!]} WHERE conversation_id = ${thread.conversationId} AND position = 4`;
    await s.sql`UPDATE core.clusters SET deleted_at = ${AT} WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const log = await statementLog(url.toString());
    t.after(() => log.close());
    const logged = connectDatabase(log.url, { max: 1 });
    t.after(() => logged.close());
    const lots: Array<readonly [number, number]> = [];
    for (;;) {
        log.clear();
        const step = await purgeSpaceStep(logged.db, AT.getTime() + DELETION_KEPT_MS, 1, KEEPS);
        if (step === null || deletedRow(step)) break;
        if (step.deleted !== 'conversation_messages') continue;
        const retired = (await answersOf([thread])).flat().filter((text) => text === RETIRED_NOTES.deleted).length;
        lots.push([log.statements().filter((text) => !/pg_catalog\.pg_type/u.test(text)).length, retired]);
    }
    assert.deepEqual(lots, [[4, 0], [4, 0], [4, 0], [4, 0]], 'its last answer, its turn, the answer before, the first turn, each with its walk: none retired');
});

// @lesson -- red with a writer's part that retires no answer derived from what it takes (writerRows.ts: the documents', the records', the
// turns' in another's thread, with the later answers of that thread), or that takes it without moving its Space's counter first: her own
// conversation's then taken beside a chat's deletion of it, the two deadlock.
test('@lesson a writer\'s parts -- her document, her record of no document, her turn in another\'s thread, her own conversation -- each move their Space\'s counter and retire every answer derived from what they take, in any Space, the later answers of that thread with them; another answer stays', WAITS, async () => {
    const { w, second } = await twoSpaces();
    const writer: Writer = writerOf(w.projectId, { kind: 'subject', id: w.writer }, TEST_CHANGE_OWNERS);
    const member = { kind: 'subject' as const, id: w.member };
    const doc = await staged(w, 'TEST The harbour fee was paid.');
    const record = await recordOf(second, w.writer);
    const threads = [
        await threadOf(s, second, member, [{ text: 'Who paid?', answer: 'Her document.', answerRow: { source_versions: [versionOf(doc)] } }]),
        await threadOf(s, w, member, [{ text: 'Whose record?', answer: 'Her record.', answerRow: { source_writes: [record] } }]),
        await threadOf(s, second, member, [{ text: 'Asked first.', answer: 'Before her.' }, { text: 'TEST Her turn.', by: w.writer, answer: 'To her.' },
            { text: 'Asked after.', answer: 'After her.' }]),
    ];
    const take = async (part: string, clusterId: string) => {
        const counter = await counterOf(w, clusterId);
        assert.ok(await s.db.transaction((tx) => WRITER_PARTS[part]!.take(tx, writer, AT.getTime(), INGEST_QUEUE_BATCH)) > 0, part);
        assert.equal(await counterOf(w, clusterId), counter + 1n, `${part}: its Space's counter moved`);
    };
    await take('documents', w.clusterId);
    await take('memories', 'second');
    await take('conversation_messages', 'second');
    assert.deepEqual(await answersOf(threads), [[RETIRED_NOTES.deleted], [RETIRED_NOTES.deleted], ['Before her.', RETIRED_NOTES.deleted]], 'her turn and its answer gone, the later answer retired');
    const hers = await threadOf(s, second, { kind: 'subject', id: w.writer }, [{ text: 'TEST Her own question.', answer: 'Her own answer.' }]);
    await take('conversations', 'second');
    assert.equal((await s.sql`SELECT 1 FROM core.conversations WHERE conversation_id = ${hers.conversationId}`).length, 0, 'her conversation gone');
});

// @lesson -- red with a person's erasure that retires no answer resting on a write that named her, or none whose thread listed it a fact that
// names her (storeErasure.ts, erasePersonRows' walk and its facts).
test('@lesson a person\'s erasure by identity retires every answer resting on a passage\'s write that named her, and every answer whose thread listed it a fact that names her; an answer resting on a passage that named her not stays', WAITS, async () => {
    const w = await stageWorld(s);
    const her = `[PERSON_${hex(8)}]`;
    const owner = { kind: 'subject' as const, id: w.writer };
    const passage = async (content: string) => {
        const written = await receive(s, w, { content });
        await throughStages(s, w, written, 2, laterDoubles([her]));
        const [{ ns }] = await s.sql<Array<{ ns: string }>>`SELECT tier3_ns AS ns FROM core.passages WHERE document_id = ${written.documentId} LIMIT 1`;
        return { documentId: written.documentId, ns };
    };
    const [naming, other, kept] = [await passage(`TEST ${her} paid the harbour fee.`), await passage('TEST The quay was swept.'), await passage(`TEST ${her} keeps the key.`)];
    // The third a fact a turn kept: its document's source a reserved id's, by which an answer its thread listed it names it.
    const fact = `8${hex(16).slice(1)}`;
    await s.sql`UPDATE core.documents SET source_doc = ${`mem_${fact}`} WHERE project_id = ${w.projectId} AND document_id = ${kept.documentId}`;
    const threads = [
        await threadOf(s, w, owner, [{ text: 'Who paid?', answer: 'It rests on her passage.', answerRow: { source_writes: [naming.ns] } }]),
        await threadOf(s, w, owner, [{ text: 'Swept?', answer: 'Another passage.', answerRow: { source_writes: [other.ns] } }]),
        await threadOf(s, w, owner, [{ text: 'Who keeps it?', answer: 'Its thread listed her fact.', answerRow: { source_facts: [fact] } }]),
    ];
    await erasePerson(s.db, { projectId: w.projectId, tags: [her], erasureKeys: [], pieceKeys: [] }, async () => { throw new Error('TEST nothing in clear'); });
    assert.deepEqual(await answersOf(threads), [[RETIRED_NOTES.erased], ['Another passage.'], [RETIRED_NOTES.erased]]);
});

// @lesson -- red with a person's erasure that takes no answer of the versions before a document's own (storeErasure.ts, erasePersonRows, `earlier`), of a document whose session
// alone names her among them (lockDocuments, `known`); or with one that takes those of a document that names her nowhere, held for a type her erasure renames.
test('@lesson a person\'s erasure retires every answer resting on an earlier version of a document that names her, in its words or among the names its pages proposed; one resting on an earlier version of a document that names her not, whose record\'s type held her name, stays', WAITS, async () => {
    const w = await stageWorld(s);
    const [id, name] = [hex(8), 'TEST Margret Twohill'];
    const her = `[PERSON_${id}]`;
    const twice = async (first: string, second: string) => {
        const written = await receive(s, w, { content: first });
        await throughStages(s, w, written, 2, laterDoubles([her]));
        await throughStages(s, w, await receive(s, w, { memoryId: written.memoryId, content: second }), 2, laterDoubles([her]));
        return written;
    };
    const naming = await twice('TEST The harbour fee was paid.', `TEST ${her} paid the harbour fee.`);
    const session = await twice('TEST The key was kept.', 'TEST The key was lost.');
    await s.sql`UPDATE core.documents SET session_known = ${[id]} WHERE project_id = ${w.projectId} AND document_id = ${session.documentId}`;
    // A document that names her not, at the stage that writes records, and a record of it of a type whose name holds hers.
    const typed = await twice('TEST The quay was swept.', 'TEST The quay was swept twice.');
    await s.sql`INSERT INTO core.record_types (project_id, type_name, version, type_id, origin, description, fields, unit_key, succession, subject, common_order)
        VALUES (${w.projectId}, 'twohill_review', 1, ${`typ_${'c'.repeat(24)}`}, 'declared', 'A review.', ${s.sql.json([{ name: 'room', type: 'string', description: 'The room.', required: false }])}, '[]', 'each', '[]', true)`;
    const [record, ns] = [hex(16), hex(8)];
    await s.sql`INSERT INTO core.tier3_namespaces ${s.sql({ project_id: w.projectId, cluster_id: w.clusterId, ns, owner_kind: 'family', memory_id: record, masked_by: 'TEST masker' })}`;
    await s.sql.begin(async (q) => {
        // Its document's third stage, which names the mark a record is of, is not run.
        await q`SET LOCAL session_replication_role = replica`;
        await q`INSERT INTO core.memories (project_id, cluster_id, memory_id, owner_kind, owner_id, memory_type, type_version, type_id, content, extracted_fields, tier3_ns, document_id, document_version,
                source_fingerprint, passage_ordinal, erasure_mark)
            SELECT d.project_id, d.cluster_id, ${record}, d.owner_kind, d.owner_id, 'twohill_review', 1, ${`typ_${'c'.repeat(24)}`}, 'TEST The west room.', '{"room":"west"}', ${ns}, d.document_id, d.version, d.source_fingerprint, 1, 0
            FROM core.documents d WHERE d.project_id = ${w.projectId} AND d.document_id = ${typed.documentId}`;
    });
    const owner = { kind: 'subject' as const, id: w.writer };
    const threads = await Promise.all([naming, session, typed].map((of) => threadOf(s, w, owner, [{ text: 'What of it?', answer: 'Its first version says.', answerRow: { source_versions: [versionOf(of)] } }])));
    await erasePerson(s.db, { projectId: w.projectId, tags: [her], erasureKeys: [`ek1_${'e'.repeat(64)}`], pieceKeys: [] },
        async (texts) => texts.map((one) => ({ text: one.text.replaceAll(name, '[REDACTED]').replaceAll('twohill', '[REDACTED]'), entries: [], pieceKeys: [] })));
    const [type] = await s.sql<Array<{ name: string }>>`SELECT memory_type AS name FROM core.memories WHERE project_id = ${w.projectId} AND document_id = ${typed.documentId}`;
    assert.equal(type!.name, 'redacted_1', 'the control: its record follows its type\'s new name');
    assert.deepEqual(await answersOf(threads), [[RETIRED_NOTES.erased], [RETIRED_NOTES.erased], ['Its first version says.']]);
});

// @lesson -- red with a turn's deletion retiring only the later answers of its thread that rest on its write (chatDeletions.ts, deleteMessage's
// `turns`): an answer its thread's window showed it not, or that its model was shown nothing of it, stays.
test('@lesson a turn\'s deletion retires every later answer of its thread, one resting on no write of it among them, takes its write, and keeps the answer before it', WAITS, async () => {
    const w = await stageWorld(s);
    const owner = { kind: 'subject' as const, id: w.writer };
    const turn = `0${hex(16).slice(1)}`;
    const thread = await threadOf(s, w, owner, [{ text: 'Asked first.', answer: 'Before it.' }, { text: 'TEST The turn.', familyId: turn, answer: 'Its answer.' },
        { text: 'Asked after.', answer: 'After it, shown nothing of it.' }]);
    const written = thread.namespaces[1]!;
    assert.deepEqual(await deleteMessage(s.db, { projectId: w.projectId, spaceId: w.clusterId, conversationId: thread.conversationId, message: turn, at: AT, audited: null }),
        { deleted: true, facts: 0, retired: 1 });
    assert.deepEqual(await answersOf([thread]), [['Before it.', RETIRED_NOTES.deleted]], 'its answer gone, the later one retired, the one before kept');
    const [{ writes }] = await s.sql<Array<{ writes: number }>>`SELECT (SELECT count(*)::int FROM core.tier3_namespaces WHERE project_id = ${w.projectId} AND ns = ${written})
        + (SELECT count(*)::int FROM core.family_tier3_dictionaries WHERE project_id = ${w.projectId} AND ns = ${written}) AS writes`;
    assert.equal(writes, 0, 'its write gone, with its dictionary');
});

/** A turn's id, of the client's form, and a fact's, of the core's. */
const turnId = (): string => `0${hex(16).slice(1)}`;
const factId = (): string => `8${hex(16).slice(1)}`;

// @lesson -- red with a turn's tombstone keeping an instant (chatDeletions.ts, deleteMessage, `gone`): when its turn was deleted, or the turn's
// own; and red with a schema that lets a tombstone keep one or a turn keep none (conversation_messages_created_at_chk).
test('@lesson a turn\'s tombstone holds its place, its id and its key\'s digest and no instant; the schema refuses a tombstone an instant and a turn none', WAITS, async () => {
    const w = await stageWorld(s);
    const turn = turnId();
    const thread = await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: 'TEST The turn.', familyId: turn, answer: 'Its answer.' }, { text: 'Asked after.', answer: 'After it.' }]);
    const place = (position: number) => sql`project_id = ${w.projectId} AND conversation_id = ${thread.conversationId} AND position = ${position}::int4`;
    const [{ digest }] = await s.db.execute<{ digest: string }>(sql`SELECT idempotency_key_digest AS digest FROM core.conversation_messages WHERE ${place(1)}`);
    assert.equal((await deleteMessage(s.db, { projectId: w.projectId, spaceId: w.clusterId, conversationId: thread.conversationId, message: turn, at: AT, audited: null })).deleted, true);
    const [tombstone] = await s.db.execute<Record<string, unknown>>(sql`SELECT * FROM core.conversation_messages WHERE ${place(1)}`);
    const holds = ['project_id', 'cluster_id', 'conversation_id', 'position', 'role', 'family_id', 'idempotency_key_digest'];
    assert.deepEqual(holds.map((column) => tombstone![column]), [w.projectId, w.clusterId, thread.conversationId, 1, 'gone', turn, digest]);
    const empty = (value: unknown) => value === null || value === '' || (Array.isArray(value) && value.length === 0);
    assert.deepEqual(Object.keys(tombstone!).filter((column) => !holds.includes(column) && !empty(tombstone![column])), [], 'nothing else, no instant among it');
    const refused = (set: ReturnType<typeof sql>, position: number) => s.db.execute(sql`UPDATE core.conversation_messages SET created_at = ${set} WHERE ${place(position)}`)
        .then(() => 'written', (error: unknown) => `${postgresError(error)?.code} ${postgresError(error)?.constraint}`);
    assert.equal(await refused(sql`pg_catalog.now()`, 1), '23514 conversation_messages_created_at_chk', 'a tombstone given an instant');
    assert.equal(await refused(sql`NULL`, 3), '23514 conversation_messages_created_at_chk', 'a turn given none');
});

/** A fact of `owner` a thread's turn remembered, as a turn's write leaves one: its document, and its id bound to that turn. */
async function factOf(w: StageWorld, owner: string, conversationId: string, turn: string): Promise<{ readonly id: string; readonly documentId: string }> {
    const [id, documentId] = [factId(), `doc_${hex(16)}`];
    await s.db.transaction(async (tx) => {
        await tx.execute(sql`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version, version, stage, version_at,
            version_ticket, speaker, source, source_fingerprint, erasure_mark)
            VALUES (${w.projectId}, ${w.clusterId}, ${documentId}, 'subject', ${owner}, ${`mem_${id}`}, 1, 1, 1, now(), 1, 'person', 'said', ${'5e'.repeat(32)}, '{1,1,0}')`);
        await tx.execute(sql`UPDATE core.documents SET source_fingerprint = core.source_fingerprint(project_id, document_id) WHERE project_id = ${w.projectId} AND document_id = ${documentId}`);
    });
    await s.sql`INSERT INTO core.memory_ids (project_id, cluster_id, memory_id, owner_kind, owner_id, slot_kind, admitted_order, conversation_id, turn_message)
        VALUES (${w.projectId}, ${w.clusterId}, ${id}, 'subject', ${owner}, 'memory', 1, ${conversationId}, ${turn})`;
    return { id, documentId };
}

/** An answer's row as a turn's write keeps it, its member and what its turn remembered. */
const answered = (text: string, rests: Readonly<Record<string, unknown>> = {}) => ({ answer: { member: { text }, memory: { offered: true, remembered: [] } }, ...rests });

const documentsNamed = async (documentId: string): Promise<number> => (await s.sql`SELECT 1 FROM core.documents WHERE document_id = ${documentId}`).length;

// @lesson -- red with a chat's deletion taking the upkeep's rows before its project's step's row (chatDeletions.ts, upkeepAsked): beside a deletion
// of a document of another Space, which takes the project's step first (storeErasure.ts, deleteDocuments), the two wait on each other, 40P01.
test('@lesson a turn\'s deletion naming an identity, with no fact, waits for a deletion of another Space holding the project\'s step, and ends once it committed; neither is broken off', WAITS, async (t) => {
    const { w } = await twoSpaces();
    const turn = turnId();
    const thread = await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: 'TEST [PERSON_0e0e0e0e0e0e0e0e] asked.', familyId: turn, row: { tags: ['[PERSON_0e0e0e0e0e0e0e0e]'] }, answer: 'Asked.' }]);
    const other = await s.sql.reserve();
    try {
        await other`BEGIN`;
        // The other deletion's own: told first of a wait that closes a circle, it is the one broken off where one is.
        await other`SET LOCAL deadlock_timeout = '10ms'`;
        await other`INSERT INTO core.identity_steps AS s (project_id, available_at) VALUES (${w.projectId}, now()) ON CONFLICT (project_id) DO UPDATE SET requested = s.requested`;
        const deleting = deleteMessage(s.db, { projectId: w.projectId, spaceId: w.clusterId, conversationId: thread.conversationId, message: turn, at: AT, audited: null });
        await lockWaits(t, s, 1, 'the turn\'s deletion waits for the project\'s step', deleting);
        // Its last statement, the upkeep's ask of what it touched.
        await other`INSERT INTO core.upkeep_asks AS a (kind, target, horizon) VALUES ('root', 'documents', pg_catalog.pg_current_xact_id()::text::int8)
            ON CONFLICT (kind, target) DO UPDATE SET asked = a.asked + 1`;
        await other`COMMIT`;
        assert.equal((await deleting).deleted, true);
    } finally {
        other.release();
    }
});

// @lesson -- red with a turn's deletion locking its row before its facts' documents (chatDeletions.ts, deleteMessage): beside a person's erasure,
// which locks a document and then the messages that name her (storeErasure.ts, lockDocuments, herMessages), the two wait on each other, 40P01.
test('@lesson a turn\'s deletion waits for a person\'s erasure holding its fact\'s document, and ends once the erasure locked the turn and committed; neither is broken off', WAITS, async (t) => {
    const w = await stageWorld(s);
    const turn = turnId();
    const thread = await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: 'TEST Remember the key.', familyId: turn, answer: 'Noted.' }]);
    const fact = await factOf(w, w.writer, thread.conversationId, turn);
    const erasure = await s.sql.reserve();
    try {
        await erasure`BEGIN`;
        await erasure`SET LOCAL deadlock_timeout = '10ms'`;
        await erasure`SELECT 1 FROM core.documents WHERE project_id = ${w.projectId} AND document_id = ${fact.documentId} FOR UPDATE`;
        const deleting = deleteMessage(s.db, { projectId: w.projectId, spaceId: w.clusterId, conversationId: thread.conversationId, message: turn, at: AT, audited: null });
        await lockWaits(t, s, 1, 'the turn\'s deletion waits for its fact\'s document', deleting);
        await erasure`SELECT 1 FROM core.conversation_messages WHERE project_id = ${w.projectId} AND conversation_id = ${thread.conversationId} AND family_id = ${turn} FOR UPDATE`;
        await erasure`COMMIT`;
        assert.deepEqual(await deleting, { deleted: true, facts: 1, retired: 0 });
    } finally {
        erasure.release();
    }
});

// @lesson -- red with a turn's deletion taking its answer's row before its turn's (chatDeletions.ts, deleteMessage, `gone` read after `answer`):
// beside a person's erasure, which locks the messages naming her in their places' order and then the answers after them (storeErasure.ts,
// erasePersonRows' herMessages and `citing`; derivedAnswers.ts), the two wait on each other, 40P01.
test('@lesson a turn\'s deletion, its turn holding no fact, waits for a person\'s erasure holding the turn, and ends once the erasure locked its answer too and committed; neither is broken off', WAITS, async (t) => {
    const w = await stageWorld(s);
    const turn = turnId();
    const thread = await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: 'TEST [PERSON_0e0e0e0e0e0e0e0e] signed.', familyId: turn, row: { tags: ['[PERSON_0e0e0e0e0e0e0e0e]'] }, answer: 'Signed.' }]);
    const places = await s.sql<Array<{ position: number; role: string }>>`SELECT position, role FROM core.conversation_messages WHERE conversation_id = ${thread.conversationId} ORDER BY position`;
    assert.deepEqual(places.map((m) => [m.position, m.role]), [[1, 'turn'], [2, 'answer']], 'the control: the turn and its answer after it');
    const erasure = await s.sql.reserve();
    try {
        await erasure`BEGIN`;
        await erasure`SET LOCAL deadlock_timeout = '10ms'`;
        await erasure`SELECT 1 FROM core.conversation_messages WHERE project_id = ${w.projectId} AND conversation_id = ${thread.conversationId} AND position = 1 FOR UPDATE`;
        const deleting = deleteMessage(s.db, { projectId: w.projectId, spaceId: w.clusterId, conversationId: thread.conversationId, message: turn, at: AT, audited: null });
        await lockWaits(t, s, 1, 'the turn\'s deletion waits for its turn\'s row', deleting);
        await erasure`SELECT 1 FROM core.conversation_messages WHERE project_id = ${w.projectId} AND conversation_id = ${thread.conversationId} AND position = 2 FOR UPDATE`;
        await erasure`COMMIT`;
        assert.deepEqual(await deleting, { deleted: true, facts: 0, retired: 0 });
    } finally {
        erasure.release();
    }
});

/** Her tag, the id of her identity, and the key of her name left in clear: what the person's erasures below erase. */
const HER = '[PERSON_0e0e0e0e0e0e0e0e]';
const HER_ID = '0e0e0e0e0e0e0e0e';
const HER_KEY = `ek1_${'0e'.repeat(32)}`;

/** Her erasure in `w`'s project: by her key too, so that it takes the catalog's versions. */
const herErasure = (w: StageWorld): PersonErasure => ({ projectId: w.projectId, tags: [HER], erasureKeys: [HER_KEY], pieceKeys: [] });

/** A masker's rewrite that leaves every text as it was: no text here holds her name in clear. */
const asIs: ClearFormsRewrite = async (texts) => texts.map(({ text }) => ({ text, pieceKeys: [], entries: [] }));

/** `db`, its second transaction failing before any statement: a deletion tried again, Postgres having broken a deadlock, is red. */
const once = (db: Database): Database => aheadOf(db, 2, async () => { throw new Error('a deletion tried again'); }, true);

/**
 * A client of its own through a relay that holds, once asked, a statement holding `text`, its deadlock_timeout short, so that it is told first of a
 * wait that closes a circle; its second transaction failing (once).
 */
async function deletionClient(t: TestContext, text?: string) {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const relay = await heldRelay(url.toString(), { holding: 'cancel', ...(text === undefined ? {} : { holdingText: text }) });
    const short = new URL(relay.url);
    short.searchParams.set('deadlock_timeout', '10ms');
    const client = connectDatabase(short.toString(), { max: 1 });
    t.after(async () => { relay.hold(false); relay.release(); await client.close(); await relay.close(); });
    return { relay, db: once(client.db) };
}

/** A transaction of the lesson's own, as another deletion's or an erasure's, its deadlock_timeout short; rolled back at the lesson's end where it is open. */
async function standIn(t: TestContext) {
    const tx = await s.sql.reserve();
    t.after(async () => { await tx`ROLLBACK`.catch(() => undefined); tx.release(); });
    await tx`BEGIN`;
    await tx`SET LOCAL deadlock_timeout = '10ms'`;
    return tx;
}

/** Until `waiter` ends or a backend of the lesson's database waits on a lock: which. */
async function endedOrWaiting(t: TestContext, waiter: Promise<unknown>): Promise<'ended' | 'waiting'> {
    let ended = false;
    waiter.then(() => { ended = true; }, () => { ended = true; });
    for (;;) {
        if (ended) return 'ended';
        if (await heldWaits(s.sql, s.name) > 0) return 'waiting';
        if (t.signal.aborted) throw new Error('it neither ended nor waited on a lock');
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
}

/** A version of a type of `w`'s project, of id `typeId`: an agent's, or one the write of `document` created, as a third stage writes its creator. */
const typeOf = (w: StageWorld, name: string, typeId: string, document: string | null = null) => s.sql`INSERT INTO core.record_types (project_id, type_name, version, type_id,
    origin, description, fields, unit_key, succession, subject, created_by_kind, created_by, created_by_document, created_by_class)
    VALUES (${w.projectId}, ${name}, 1, ${typeId}, ${document === null ? 'declared' : 'auto'}, 'TEST Where a key was left.',
        '[{"name": "label", "type": "string", "description": "TEST its label", "required": false}]', '[]', 'each', '[]', ${document === null ? null : 'subject'},
        ${document === null ? null : w.writer}, ${document}, ${document === null ? null : 'person'})`;

/**
 * A turn of `w`'s writer that remembered a fact, as a turn's write leaves one, and the automatic type `event` the fact's write created: her identity
 * named by the fact's document's session, or by the turn's row. The turn's deletion.
 */
async function typedFact(w: StageWorld, hers: 'document' | 'turn'): Promise<MessageDeletion> {
    const turn = turnId();
    const thread = await threadOf(s, w, { kind: 'subject', id: w.writer }, [hers === 'turn' ? { text: `TEST ${HER} remembered the key.`, familyId: turn, row: { tags: [HER] }, answer: 'Noted.' }
        : { text: 'TEST Remember the key.', familyId: turn, answer: 'Noted.' }]);
    const fact = await factOf(w, w.writer, thread.conversationId, turn);
    if (hers === 'document') await s.sql`UPDATE core.documents SET session_known = ${[HER_ID]} WHERE project_id = ${w.projectId} AND document_id = ${fact.documentId}`;
    await typeOf(w, 'event', `typ_${hex(12)}`, fact.documentId);
    return { projectId: w.projectId, spaceId: w.clusterId, conversationId: thread.conversationId, message: turn, at: AT, audited: null };
}

/**
 * Her erasure in `w`'s project held at its masker's first call under the mark it moved -- a type written again since it read the catalog ahead
 * (catalogChanged) --, until `release`; its deadlock_timeout short, so that it is told first of a wait that closes a circle.
 */
async function erasureHeld(t: TestContext, w: StageWorld): Promise<{ readonly report: Promise<PersonErasureReport>; release(): void }> {
    let reached!: () => void;
    let release!: () => void;
    const [atPause, gate] = [new Promise<void>((resolve) => { reached = resolve; }), new Promise<void>((resolve) => { release = resolve; })];
    t.after(() => release());
    let paused = false;
    const masker: ClearFormsRewrite = async (texts, others, unkeyed) => {
        if (!paused && await markTaken(s, w.projectId)) {
            paused = true;
            reached();
            await gate;
        }
        return asIs(texts, others, unkeyed);
    };
    const report = erasePersonRows(catalogChanged(s, w.projectId), herErasure(w), masker, undefined, {
        hold: async (tx) => { await tx.execute(sql`SET LOCAL deadlock_timeout = '10ms'`); },
    });
    await Promise.race([atPause, report.then(() => { throw new Error('the erasure ended before its masker was asked'); })]);
    return { report, release };
}

// @lesson -- red with a person's erasure locking the catalog's versions before her documents (storeErasure.ts, erasePersonRows, catalogAfter after
// lockDocuments): held there, a turn's deletion takes the fact's document and waits for its type, the erasure waits for the document, 40P01.
test('@lesson a turn\'s deletion that comes while a person\'s erasure holds its fact\'s document and the catalog waits for the document, and ends once the erasure committed; neither is broken off', WAITS, async (t) => {
    const w = await stageWorld(s);
    const asked = await typedFact(w, 'document');
    const erasure = await erasureHeld(t, w);
    const deleting = deleteMessage(once(s.db), asked);
    await lockWaits(t, s, 1, 'the turn\'s deletion waits for the erasure', deleting);
    erasure.release();
    assert.equal((await erasure.report).attempts, 1);
    assert.deepEqual(await deleting, { deleted: true, facts: 1, retired: 0 });
});

// @lesson -- red with a person's erasure locking the catalog's versions before her documents (storeErasure.ts, erasePersonRows): beside a turn's
// deletion holding its fact's document and about to take the fact's type, the erasure takes the type and waits for the document, 40P01.
test('@lesson a person\'s erasure that comes while a turn\'s deletion holds its fact\'s document waits for it, and ends once the deletion took the fact\'s type and committed; neither is broken off', WAITS, async (t) => {
    const w = await stageWorld(s);
    const asked = await typedFact(w, 'document');
    const { relay, db } = await deletionClient(t, 'with "created" as');
    const reached = relay.nextHeld();
    relay.hold(true);
    const deleting = deleteMessage(db, asked);
    await Promise.race([reached, deleting.then(() => { throw new Error('the deletion ended before its hold'); })]);
    const erasing = erasePersonRows(s.db, herErasure(w), asIs);
    await lockWaits(t, s, 1, 'the erasure waits for the fact\'s document', erasing);
    relay.hold(false);
    relay.release();
    assert.deepEqual(await deleting, { deleted: true, facts: 1, retired: 0 });
    assert.equal((await erasing).attempts, 1);
});

/** The chat's two deletions of a turn that remembered a fact: its own, or its conversation's. */
const CHAT_DELETIONS = { turn: deleteMessage, conversation: deleteConversation } as const;

for (const [kind, deletion] of Object.entries(CHAT_DELETIONS)) {
    // @lesson -- red with a chat's deletion taking its thread's rows before its facts' types (chatDeletions.ts, documentsTyped before the thread's
    // statement): beside a person's erasure holding the catalog, it takes the turn naming her and waits for the type, the erasure for the turn, 40P01.
    test(`@lesson a ${kind}'s deletion whose turn names her, its fact's type held by a person's erasure, waits for the type before it takes the turn, and ends once the erasure committed; neither is broken off`, WAITS, async (t) => {
        const w = await stageWorld(s);
        const asked = await typedFact(w, 'turn');
        const erasure = await erasureHeld(t, w);
        const deleting = deletion(once(s.db), asked);
        await lockWaits(t, s, 1, `the ${kind}'s deletion waits for its fact's type`, deleting);
        erasure.release();
        assert.equal((await erasure.report).attempts, 1);
        assert.deepEqual(await deleting, { deleted: true, facts: 1, retired: 0 });
    });

    // @lesson -- red with a chat's deletion taking its thread's rows before its facts' types (chatDeletions.ts): held before it takes the fact's type,
    // it holds the turn naming her, a person's erasure takes the catalog and waits for the turn, and the deletion then waits for the type, 40P01.
    test(`@lesson a person's erasure that comes while a ${kind}'s deletion naming her holds its fact's document, before its type, takes the turn or waits for the deletion, and both end; neither is broken off`, WAITS, async (t) => {
        const w = await stageWorld(s);
        const asked = await typedFact(w, 'turn');
        const { relay, db } = await deletionClient(t, 'with "created" as');
        const reached = relay.nextHeld();
        relay.hold(true);
        const deleting = deletion(db, asked);
        await Promise.race([reached, deleting.then(() => { throw new Error('the deletion ended before its hold'); })]);
        const erasing = erasePersonRows(s.db, herErasure(w), asIs);
        await endedOrWaiting(t, erasing);
        relay.hold(false);
        relay.release();
        assert.deepEqual(await deleting, { deleted: true, facts: 1, retired: 0 });
        assert.equal((await erasing).attempts, 1);
    });
}

// @lesson -- red with a person's erasure locking the catalog's versions in their names' order (storeErasure.ts, typesLocked): beside a deletion
// that takes two types in their ids' order, as every deletion does (createdTypes.ts), each holds one and waits for the other, 40P01.
test('@lesson a person\'s erasure takes the catalog\'s versions in their ids\' order: it waits, holding none, for a deletion holding the first, which then takes another and commits; neither is broken off', WAITS, async (t) => {
    const w = await stageWorld(s);
    const [first, second] = [`typ_${'a'.repeat(24)}`, `typ_${'b'.repeat(24)}`];
    await typeOf(w, 'zeta_note', first);
    await typeOf(w, 'alpha_note', second);
    const deletion = await standIn(t);
    await deletion`SELECT 1 FROM core.record_types WHERE project_id = ${w.projectId} AND type_id = ${first} FOR UPDATE`;
    const erasing = erasePersonRows(s.db, herErasure(w), asIs);
    await lockWaits(t, s, 1, 'the erasure waits for the first type', erasing);
    await deletion`SELECT 1 FROM core.record_types WHERE project_id = ${w.projectId} AND type_id = ${second} FOR UPDATE`;
    await deletion`COMMIT`;
    assert.equal((await erasing).attempts, 1);
});

// @lesson -- red with a writer's part clearing her name off the types she created in another order than their ids' (writerRows.ts, record_types):
// held at one, a person's erasure takes the catalog in its ids' order and waits for it, and the part then waits for the erasure, 40P01.
test('@lesson a writer\'s part clears her off her types in their ids\' order: a person\'s erasure that comes while the part holds them waits for it, and ends once it committed; neither is broken off', WAITS, async (t) => {
    const w = await stageWorld(s);
    const writer: Writer = writerOf(w.projectId, { kind: 'subject', id: w.writer }, TEST_CHANGE_OWNERS);
    const [first, second] = [`typ_${'c'.repeat(24)}`, `typ_${'d'.repeat(24)}`];
    await typeOf(w, 'alpha_note', second, `doc_${hex(16)}`);
    await typeOf(w, 'zeta_note', first, `doc_${hex(16)}`);
    const letGo = await heldAt(t, s.sql, 'record_types', 'UPDATE', `OLD.type_id = '${second}'`, 'BEFORE');
    const taking = s.db.transaction(async (tx) => {
        await tx.execute(sql`SET LOCAL deadlock_timeout = '10ms'`);
        return WRITER_PARTS.record_types!.take(tx, writer, AT.getTime(), INGEST_QUEUE_BATCH);
    });
    await lockWaits(t, s, 1, 'the writer\'s part held at a type', taking);
    const erasing = erasePersonRows(s.db, herErasure(w), asIs);
    await lockWaits(t, s, 2, 'the erasure waits for the writer\'s types', erasing);
    await letGo();
    assert.equal(await taking, 2);
    assert.equal((await erasing).attempts, 1);
});

// @lesson -- red with a turn's deletion taking its answer's row before its turn's (chatDeletions.ts, deleteMessage, `answer` reading `gone`): held
// at its answer, it holds its turn already, and a person's erasure locking the thread's rows in their places' order waits for the turn.
test('@lesson a person\'s erasure that comes while a turn\'s deletion holds its answer\'s row waits for the turn\'s, and ends once the deletion committed; neither is broken off', WAITS, async (t) => {
    const w = await stageWorld(s);
    const turn = turnId();
    const thread = await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: `TEST ${HER} signed.`, familyId: turn, row: { tags: [HER] }, answer: 'Signed.' }]);
    const letGo = await heldAt(t, s.sql, 'conversation_messages', 'DELETE', `OLD.conversation_id = '${thread.conversationId}' AND OLD.role = 'answer'`, 'BEFORE');
    const { db } = await deletionClient(t);
    const deleting = deleteMessage(db, { projectId: w.projectId, spaceId: w.clusterId, conversationId: thread.conversationId, message: turn, at: AT, audited: null });
    await lockWaits(t, s, 1, 'the turn\'s deletion held at its answer', deleting);
    const erasure = await standIn(t);
    const place = (position: number) => erasure`SELECT 1 FROM core.conversation_messages WHERE project_id = ${w.projectId} AND conversation_id = ${thread.conversationId}
        AND position = ${position} FOR UPDATE`;
    const locking = place(1).then(() => place(2));
    await lockWaits(t, s, 2, 'the erasure waits on the thread', locking);
    await letGo();
    assert.deepEqual(await deleting, { deleted: true, facts: 0, retired: 0 });
    await locking;
    await erasure`COMMIT`;
});

// @lesson -- red with a turn's deletion taking the upkeep's rows before its project's step's (chatDeletions.ts, upkeepAsked, `upkeep_asked` reading
// `retiring`): held at its first upkeep row, it holds the step already, and another deletion that takes the step and then the upkeep waits for it.
test('@lesson a deletion of another Space that comes while a turn\'s deletion holds its first upkeep row waits for the project\'s step, and ends once the turn\'s deletion committed; neither is broken off', WAITS, async (t) => {
    const { w } = await twoSpaces();
    const turn = turnId();
    const thread = await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: `TEST ${HER} asked.`, familyId: turn, row: { tags: [HER] }, answer: 'Asked.' }]);
    await s.sql`INSERT INTO core.upkeep_asks (kind, target, horizon) VALUES ('root', 'conversations', 0) ON CONFLICT (kind, target) DO NOTHING`;
    const letGo = await heldAt(t, s.sql, 'upkeep_asks', 'UPDATE', `OLD.kind = 'root' AND OLD.target = 'conversations'`, 'BEFORE');
    const { db } = await deletionClient(t);
    const deleting = deleteMessage(db, { projectId: w.projectId, spaceId: w.clusterId, conversationId: thread.conversationId, message: turn, at: AT, audited: null });
    await lockWaits(t, s, 1, 'the turn\'s deletion held at its first upkeep row', deleting);
    const other = await standIn(t);
    const asking = other`INSERT INTO core.identity_steps AS s (project_id, available_at) VALUES (${w.projectId}, now()) ON CONFLICT (project_id) DO UPDATE SET requested = s.requested`
        .then(() => other`INSERT INTO core.upkeep_asks AS a (kind, target, horizon) VALUES ('root', 'conversations', pg_catalog.pg_current_xact_id()::text::int8)
            ON CONFLICT (kind, target) DO UPDATE SET asked = a.asked + 1`);
    await lockWaits(t, s, 2, 'the other deletion waits on the turn\'s', asking);
    await letGo();
    assert.equal((await deleting).deleted, true);
    await asking;
    await other`COMMIT`;
});

/** A confirmation of what the world's thread's second turn's answer proposed forgotten, asked by its writer. */
const confirming = (w: StageWorld, conversationId: string, message: string, over: Partial<ForgetConfirmed>): ForgetConfirmed => ({
    projectId: w.projectId, spaceId: w.clusterId, conversationId, message, ids: [], owner: { kind: 'subject', id: w.writer }, administers: false, at: AT, ...over,
});
/** An answer's row that proposes `facts` forgotten, resting on them as a turn's answer rests on the facts its thread listed it. */
const proposing = (facts: ReadonlyArray<{ readonly id: string }>) => ({
    answer: { member: { text: 'Proposed.' }, memory: { offered: true, remembered: [], forget: facts.map((f) => ({ id: f.id, text: 'TEST The key.', forgetBy: 'you' })) } },
    source_facts: facts.map((f) => f.id).sort(),
});
const answerOf = async (conversationId: string, position: number) => (await s.sql<Array<{ answer: Record<string, unknown>; text: string }>>`
    SELECT answer, text FROM core.conversation_messages WHERE conversation_id = ${conversationId} AND position = ${position}`)[0]!;

/** A thread of `owner`: a turn that remembered, its answer, and a turn whose answer proposes forgotten the facts `factsOf` gives of the first. */
async function proposed(w: StageWorld, owner: string, factsOf: (conversationId: string, first: string) => Promise<ReadonlyArray<{ readonly id: string; readonly documentId: string }>>) {
    const [first, second] = [turnId(), turnId()];
    const thread = await threadOf(s, w, { kind: 'subject', id: owner }, [{ text: 'TEST Remember the key.', familyId: first, answer: 'Noted.', answerRow: answered('Noted.') }]);
    const facts = await factsOf(thread.conversationId, first);
    await s.sql`UPDATE core.conversations SET last_position = 4 WHERE conversation_id = ${thread.conversationId}`;
    const ns = hex(8);
    await s.sql`INSERT INTO core.tier3_namespaces ${s.sql({ project_id: w.projectId, cluster_id: w.clusterId, ns, owner_kind: 'message', memory_id: second, masked_by: 'TEST masker' })}`;
    const row = { project_id: w.projectId, cluster_id: w.clusterId, conversation_id: thread.conversationId };
    await s.sql`INSERT INTO core.conversation_messages ${s.sql({ ...row, position: 3, role: 'turn', family_id: second, speaker: 'person', actor_kind: 'subject', actor_id: owner,
        idempotency_key_digest: hex(32), request_fingerprint: hex(32), shown: s.sql.json([]), text: 'TEST Forget it.', tier3_ns: ns } as never)}`;
    const answer = proposing(facts);
    await s.sql`INSERT INTO core.conversation_messages ${s.sql({ ...row, position: 4, role: 'answer', family_id: `8${hex(16).slice(1)}`, text: 'Proposed.',
        answer: s.sql.json(answer.answer as never), source_facts: answer.source_facts } as never)}`;
    return { thread, first, second, facts };
}

// @lesson -- red with a writer's conversations taken in every Space at once, or locked before their Space's counter (writerRows.ts, conversations):
// a chat's deletion of one of them, which takes its counter first, and her erasure take the two in other orders, and deadlock.
test('@lesson a writer\'s conversations go a Space at a time, its counter first: while another holds the counter, the part waits on it and locks no conversation of hers; then it takes that Space\'s alone and leaves another\'s to its next lot', WAITS, async (t) => {
    const { w, second } = await twoSpaces();
    const writer: Writer = writerOf(w.projectId, { kind: 'subject', id: w.writer }, TEST_CHANGE_OWNERS);
    const [first, then] = [second, w].sort((a, b) => (a.clusterId < b.clusterId ? -1 : 1)) as [StageWorld, StageWorld];
    const hers = { kind: 'subject' as const, id: w.writer };
    const [inFirst, inThen] = [await threadOf(s, first, hers, [{ text: 'TEST Hers, first.', answer: 'First.' }]), await threadOf(s, then, hers, [{ text: 'TEST Hers, then.', answer: 'Then.' }])];
    const counters = async () => [await counterOf(w, first.clusterId), await counterOf(w, then.clusterId)];
    const before = await counters();
    let taking: Promise<number> = Promise.resolve(0);
    await s.sql.begin(async (holder) => {
        await holder`SELECT 1 FROM core.deletion_counters WHERE project_id = ${w.projectId} AND cluster_id = ${first.clusterId} FOR UPDATE`;
        taking = s.db.transaction((tx) => WRITER_PARTS.conversations!.take(tx, writer, AT.getTime(), INGEST_QUEUE_BATCH));
        await heldWaitsReach(t, s.sql, s.name, 1, 'the part, on its Space\'s counter', taking);
        const free = await s.sql.begin(async (tx) => tx`SELECT conversation_id FROM core.conversations WHERE project_id = ${w.projectId}
            AND conversation_id IN ${s.sql([inFirst.conversationId, inThen.conversationId])} FOR UPDATE NOWAIT`).catch(() => []);
        assert.equal(free.length, 2, 'no conversation of hers locked while it waits');
    });
    assert.equal(await taking, 1, 'one lot, of the first Space alone');
    const left = async () => (await s.sql<Array<{ id: string }>>`SELECT conversation_id AS id FROM core.conversations WHERE project_id = ${w.projectId}
        AND conversation_id IN ${s.sql([inFirst.conversationId, inThen.conversationId])}`).map((c) => c.id);
    assert.deepEqual([await counters(), await left()], [[before[0]! + 1n, before[1]!], [inThen.conversationId]], 'its counter moved, its conversation gone, the other Space\'s standing');
    assert.equal(await s.db.transaction((tx) => WRITER_PARTS.conversations!.take(tx, writer, AT.getTime(), INGEST_QUEUE_BATCH)), 1, 'the next lot, the other Space\'s');
    assert.deepEqual([await counters(), await left()], [[before[0]! + 1n, before[1]! + 1n], []], 'its counter moved, its conversation gone');
});

// @lesson -- red with a writer's conversations deleted once their lot took fewer messages than its rows (writerRows.ts, conversations): a
// Space's purge held a message her lot read, which her lot then found gone, and her conversation's delete took the message past her lot by
// its cascade, without the walk: an answer of another Space resting on its write kept what it read.
test('@lesson a writer\'s conversation goes once none of its messages is left: while a Space\'s purge holds the message her lot read, her part waits on it, then leaves her thread\'s other message, and the conversation, to its next lot, which retires an answer of another Space resting on that message\'s write', WAITS, async (t) => {
    const { w, second } = await twoSpaces();
    const writer: Writer = writerOf(w.projectId, { kind: 'subject', id: w.writer }, TEST_CHANGE_OWNERS);
    // Her lot's read orders nothing, so that any plan serves it: here one in the heap's order, index scans off. The table packed first: no page
    // before its last has room, so that her rows go past every other, in the order they are written.
    await s.sql`VACUUM FULL core.conversation_messages`;
    const thread = await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: 'TEST Her first turn.' }, { text: 'TEST Her next.' }]);
    const elsewhere = await threadOf(s, second, { kind: 'subject', id: w.member }, [{ text: 'From her first?', answer: 'Her first turn.',
        answerRow: { source_writes: [thread.namespaces[0]!] } }]);
    // Her first turn written again, past her second, no shorter than it so that it fits nowhere her second did not; under another key's digest,
    // a column an index holds, so that the index's entries name the row's new place, not its old one.
    await s.sql`UPDATE core.conversation_messages SET idempotency_key_digest = ${hex(32)} WHERE project_id = ${w.projectId} AND conversation_id = ${thread.conversationId}
        AND position = 1`;
    await s.sql`UPDATE core.clusters SET deleted_at = ${AT} WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
    // The Space's step, a lot of one, its last message -- her second turn --, held at its COMMIT: the row deleted and locked.
    const { relay, db } = await relayed(t, s, { holdingText: 'commit\0' });
    relay.hold(true);
    const held = relay.nextHeld();
    const purging = purgeSpaceStep(db, AT.getTime() + DELETION_KEPT_MS, 1, KEEPS);
    purging.catch(() => {});
    await reachedBy(held, purging, 'the Space\'s step at its COMMIT, held at the relay');
    const taking = s.db.transaction(async (tx) => {
        await tx.execute(sql`SET LOCAL enable_indexscan = off`);
        await tx.execute(sql`SET LOCAL enable_indexonlyscan = off`);
        return WRITER_PARTS.conversations!.take(tx, writer, AT.getTime(), 1);
    });
    taking.catch(() => {});
    await heldWaitsReach(t, s.sql, s.name, 1, 'her part, on her second turn the Space\'s step deleted', taking);
    relay.hold(false);
    relay.release();
    assert.deepEqual(await purging, { projectId: w.projectId, spaceId: w.clusterId, deleted: 'conversation_messages', rows: 1 }, 'the Space\'s step took her second turn');
    assert.equal(await taking, 1, 'her lot, of her one conversation');
    const left = async () => ({
        turns: (await s.sql<Array<{ position: number }>>`SELECT position FROM core.conversation_messages WHERE conversation_id = ${thread.conversationId} ORDER BY position`)
            .map((m) => m.position),
        conversations: (await s.sql`SELECT 1 FROM core.conversations WHERE conversation_id = ${thread.conversationId}`).length, answers: await answersOf([elsewhere]),
    });
    const afterHerLot = await left();
    for (let part = await readWriterLeft(s.db, writer); part !== null; part = await readWriterLeft(s.db, writer)) {
        await s.db.transaction((tx) => WRITER_PARTS[part!]!.take(tx, writer, AT.getTime(), INGEST_QUEUE_BATCH));
    }
    const atTheEnd = await left();
    // The Space's purge then ended, so that no later purge finds it marked.
    assert.deepEqual(await purgeDeletedSpace(s.db, AT.getTime() + DELETION_KEPT_MS, INGEST_QUEUE_BATCH, KEEPS), { projectId: w.projectId, spaceId: w.clusterId });
    assert.deepEqual({ afterHerLot, atTheEnd }, {
        afterHerLot: { turns: [1], conversations: 1, answers: [['Her first turn.']] }, atTheEnd: { turns: [], conversations: 0, answers: [[RETIRED_NOTES.deleted]] },
    }, 'her first turn and her conversation left to her next lot; nothing of hers left once her parts are done, the answer resting on that turn\'s write retired');
});

// @lesson -- red with a confirmation that deletes no memory its answer proposed, one it proposed not or another turn's answer did (chatDeletions.ts,
// forgetProposed's proposedAmong), another's beside the asker's own (`permitted`), or that leaves its proposing answer, which rests on what it forgot.
test('@lesson a confirmation forgets what its turn\'s answer proposed and its asker may forget, each with every answer derived from it, its proposing answer among them; an id it proposed not, not_proposed; asked again, answer_retired', WAITS, async () => {
    const w = await stageWorld(s);
    const { thread, first, second, facts } = await proposed(w, w.writer, async (conversationId, turn) => [await factOf(w, w.writer, conversationId, turn),
        await factOf(w, w.member, conversationId, turn)]);
    const [fact, theirs] = facts;
    const other = await factOf(w, w.writer, thread.conversationId, turnId());
    assert.deepEqual(await forgetProposed(s.db, confirming(w, thread.conversationId, first, { ids: [fact!.id] })),
        { found: 'answer', forgetting: { forgotten: [], notForgotten: [{ id: fact!.id, why: 'not_proposed' }] } }, 'the first turn\'s answer proposed it not, a later one did');
    const done = await forgetProposed(s.db, confirming(w, thread.conversationId, second, { ids: [fact!.id, theirs!.id, other.id] }));
    assert.deepEqual(done, { found: 'answer', forgetting: { forgotten: [fact!.id], notForgotten: [{ id: theirs!.id, why: 'not_permitted' }, { id: other.id, why: 'not_proposed' }] } });
    assert.deepEqual([await documentsNamed(fact!.documentId), await documentsNamed(theirs!.documentId), await documentsNamed(other.documentId)], [0, 1, 1],
        'her proposed fact deleted, another\'s proposed beside it and one not proposed kept');
    assert.deepEqual(Object.values(await answerOf(thread.conversationId, 4)), [{}, RETIRED_NOTES.deleted], 'the proposing answer retired with the fact it rested on');
    assert.deepEqual(await forgetProposed(s.db, confirming(w, thread.conversationId, second, { ids: [fact!.id] })), { found: 'answer_retired' });
    assert.deepEqual(await forgetProposed(s.db, confirming(w, thread.conversationId, turnId(), { ids: [fact!.id] })), { found: 'no_turn' });
});

// @lesson -- red with a confirmation that moves its Space's counter where its asker may forget nothing it names (chatDeletions.ts, forgetProposed's
// `may`): a turn in flight in the Space refused for nothing taken.
test('@lesson a confirmation of what its asker may not forget, or of an id its answer proposed not, moves no counter and forgets nothing, why told; one she may forget moves it', WAITS, async (t) => {
    const w = await stageWorld(s);
    const { thread, second, facts } = await proposed(w, w.member, async (conversationId, first) => [await factOf(w, w.writer, conversationId, first)]);
    const [fact] = facts;
    // The counter held as a turn's write holds it: a confirmation that moved it would wait.
    const turn = await s.sql.reserve();
    t.after(() => turn.release());
    await turn`BEGIN`;
    await turn`SELECT counter FROM core.deletion_counters WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId} FOR SHARE`;
    assert.deepEqual(await forgetProposed(s.db, confirming(w, thread.conversationId, second, { ids: [fact!.id], owner: { kind: 'subject', id: w.member } })),
        { found: 'answer', forgetting: { forgotten: [], notForgotten: [{ id: fact!.id, why: 'not_permitted' }] } }, 'another\'s, its asker administering nothing');
    const unknown = `8${hex(16).slice(1)}`;
    assert.deepEqual(await forgetProposed(s.db, confirming(w, thread.conversationId, second, { ids: [unknown], owner: { kind: 'subject', id: w.owner }, administers: true })),
        { found: 'answer', forgetting: { forgotten: [], notForgotten: [{ id: unknown, why: 'not_proposed' }] } }, 'an id it proposed not, whoever asks');
    assert.equal(await documentsNamed(fact!.documentId), 1, 'the fact stays');
    const moving = forgetProposed(s.db, confirming(w, thread.conversationId, second, { ids: [fact!.id], owner: { kind: 'subject', id: w.owner }, administers: true }));
    await lockWaits(t, s, 1, 'the control: a confirmation that may forget it moves the counter, behind the turn\'s hold', moving);
    await turn`COMMIT`;
    assert.deepEqual((await moving).found, 'answer');
});

// @lesson -- red with a confirmation that deletes its memories one at a time (chatDeletions.ts, forgetProposed; storeErasure.ts, deleteSource): a later
// memory's types taken after an earlier one's thread rows, project's row and upkeep's, which a person's erasure takes the other way round.
test('@lesson a confirmation deletes the memories it forgets as one set: two cost the statements one costs, one walk and one last statement', WAITS, async (t) => {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const log = await statementLog(url.toString());
    t.after(() => log.close());
    const logged = connectDatabase(log.url, { max: 1 });
    t.after(() => logged.close());
    const sent: string[][] = [];
    for (const n of [1, 2]) {
        const w = await stageWorld(s);
        const { thread, second, facts } = await proposed(w, w.writer, async (conversationId, turn) => {
            const made = [];
            for (let i = 0; i < n; i += 1) made.push(await factOf(w, w.writer, conversationId, turn));
            return made;
        });
        log.clear();
        assert.deepEqual(await forgetProposed(logged.db, confirming(w, thread.conversationId, second, { ids: facts.map((f) => f.id) })),
            { found: 'answer', forgetting: { forgotten: facts.map((f) => f.id), notForgotten: [] } });
        sent.push(log.statements().filter((text) => !/pg_catalog\.pg_type/u.test(text)));
        const left = await s.sql<Array<{ documents: number; ids: number; fences: number }>>`SELECT
            (SELECT count(*)::int FROM core.documents WHERE document_id = ANY (${facts.map((f) => f.documentId)}::text[])) AS documents,
            (SELECT count(*)::int FROM core.memory_ids WHERE memory_id = ANY (${facts.map((f) => f.id)}::text[])) AS ids,
            (SELECT count(*)::int FROM core.document_fences WHERE project_id = ${w.projectId}) AS fences`;
        assert.deepEqual([...left], [{ documents: 0, ids: 0, fences: n }], 'every memory it forgot gone, its id\'s row with it, its source fenced');
    }
    const [one, two] = sent;
    const walks = (statements: readonly string[]) => statements.filter((text) => /resting AS \(/u.test(text)).length;
    assert.deepEqual([two!.length - one!.length, walks(one!), walks(two!)], [0, 1, 1], JSON.stringify(sent.map((all) => all.map((text) => text.slice(0, 50)))));
});

// @lesson -- red with an administrator's confirmation of another's fact writing no line of the deletions' audit (chatDeletions.ts, forgetProposed's
// `audited`), or one for the asker's own.
test('@lesson an administrator\'s confirmation of another\'s fact writes one line of the deletions\' audit, kind document, and the forgetting of one\'s own none', WAITS, async () => {
    const w = await stageWorld(s);
    const { thread, second, facts } = await proposed(w, w.owner, async (conversationId, first) => [await factOf(w, w.member, conversationId, first), await factOf(w, w.owner, conversationId, first)]);
    const [theirs, own] = facts;
    // A write of the member's replacing her fact: a document the confirmation locks with it, which it takes not.
    await replacing(w, theirs!.documentId, true, { writer: w.member, replacedIn: [w.clusterId] });
    const lines = async () => [...await s.sql<Array<{ actor_id: string; kind: string }>>`SELECT d.actor_id, d.kind FROM core.deletion_audits d
        JOIN core.projects p ON p.project_id = d.project_ref AND p.incarnation_id = d.project_incarnation_id WHERE d.project_ref = ${w.projectId}`];
    const before = await lines();
    const done = await forgetProposed(s.db, confirming(w, thread.conversationId, second, { ids: [theirs!.id, own!.id], owner: { kind: 'subject', id: w.owner }, administers: true }));
    assert.deepEqual(done, { found: 'answer', forgetting: { forgotten: [theirs!.id, own!.id], notForgotten: [] } });
    assert.deepEqual((await lines()).slice(before.length), [{ actor_id: w.owner, kind: 'document' }], 'one line, another\'s fact\'s, none for the write locked with it');
});

// @lesson -- red with a forgotten fact's id's row left (storeErasure.ts, deleteSource's `ids`), a published copy's taken with it, or the upkeep not
// asked of memory_ids: its row, or a dead version or an index entry of it, keeps the fact's id, its writer and its turn.
test('@lesson a forgotten fact\'s id\'s row goes with it and a published copy\'s stays; once the upkeep is served no row version nor index entry keeps the fact\'s id', WAITS, async (t) => {
    const w = await stageWorld(s);
    const [first, second] = [turnId(), turnId()];
    const thread = await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: 'TEST Remember the key.', familyId: first, answer: 'Noted.', answerRow: answered('Noted.') },
        { text: 'TEST Forget it.', familyId: second, answer: 'Forgotten.', answerRow: answered('Forgotten.') }]);
    const [fact, original, copy] = [await factOf(w, w.writer, thread.conversationId, first), await factOf(w, w.writer, thread.conversationId, first),
        await factOf(w, w.writer, thread.conversationId, first)];
    await s.sql`UPDATE core.memory_ids SET published_from = ${original.id}, published_by_kind = 'subject', published_by_id = ${w.writer} WHERE memory_id = ${copy.id}`;
    await s.sql`UPDATE core.conversation_messages SET answer = ${s.sql.json(proposing([fact, copy]).answer as never)}, source_facts = ${[fact.id, copy.id].sort()}
        WHERE conversation_id = ${thread.conversationId} AND position = 4`;
    const done = await forgetProposed(s.db, confirming(w, thread.conversationId, second, { ids: [fact.id, copy.id] }));
    assert.deepEqual(done, { found: 'answer', forgetting: { forgotten: [fact.id, copy.id], notForgotten: [] } });
    const rows = await s.sql<Array<{ memory_id: string }>>`SELECT memory_id FROM core.memory_ids WHERE memory_id = ANY (${[fact.id, original.id, copy.id]}::text[]) ORDER BY memory_id`;
    assert.deepEqual(rows.map((r) => r.memory_id), [original.id, copy.id].sort(), 'the fact\'s row gone; the copy\'s, which marks its original published once, and the original\'s, not forgotten, kept');
    await upkeepServed(t, s);
    assert.deepEqual(await itemsHolding(s, ['memory_ids'], [fact.id]), [], 'no row version nor index entry keeps the fact\'s id');
});

/**
 * A client of the lesson's database through a relay that holds what `options` says, its sessions' deadlock timeout `deadlockTimeout`: told first of
 * a wait that closes a circle, the one broken off where one is.
 */
async function heldClient(t: TestContext, options: HeldRelayOptions, deadlockTimeout: string): Promise<{ readonly relay: Awaited<ReturnType<typeof heldRelay>>; readonly db: Database }> {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const relay = await heldRelay(url.toString(), options);
    const through = new URL(relay.url);
    through.searchParams.set('deadlock_timeout', deadlockTimeout);
    const client = connectDatabase(through.toString(), { max: 1 });
    t.after(async () => { relay.hold(false); relay.release(); await client.close(); await relay.close(); });
    return { relay, db: client.db };
}

/** Resolves once `work` settles or a backend of the lesson's database waits on a lock, whichever comes first. */
async function settledOrWaiting(work: Promise<unknown>): Promise<void> {
    let settled = false;
    work.then(() => { settled = true; }, () => { settled = true; });
    while (!settled && await heldWaits(s.sql, s.name) === 0) {
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
}

for (const first of ['the turn\'s', 'the document\'s'] as const) {
    // @lesson -- red with a document's deletion holding its project's row before the answers derived from it (storeErasure.ts, deleteDocuments, deleteSource:
    // the step asked and the batch added in its last statement): beside a turn's deletion of another Space, which holds an answer resting on that document
    // and takes the project's row in its last statement, the two wait on each other, 40P01, and the one broken off is tried again.
    test(`@lesson a document's deletion and a turn's of another Space, whose answer rests on the document, ${first} first: neither is broken off nor tried again`, WAITS, async (t) => {
        const { w, second } = await twoSpaces();
        const doc = await staged(w, 'TEST The harbour fee was paid.');
        const [turn, named] = [turnId(), `[PERSON_${hex(8)}]`];
        const thread = await threadOf(s, second, { kind: 'subject', id: w.writer }, [{ text: `TEST ${named} asked.`, familyId: turn, row: { tags: [named] },
            answer: 'It rests on it.', answerRow: { source_versions: [versionOf(doc)] } }]);
        const deleting = (db: Database) => deleteMessage(once(db), { projectId: w.projectId, spaceId: second.clusterId, conversationId: thread.conversationId, message: turn, at: AT, audited: null });
        const erasing = (db: Database) => eraseDocument(once(db), { projectId: w.projectId, documentId: doc.documentId });
        let [turnGone, docGone]: [Promise<unknown>, Promise<unknown>] = [Promise.resolve(), Promise.resolve()];
        if (first === 'the turn\'s') {
            // The turn's deletion held before its last statement, its answer's row held; the document's deletion waits for that row.
            const { relay, db } = await heldClient(t, { holding: 'cancel', holdingText: 'upkeep_targets AS (' }, '10ms');
            relay.hold(true);
            turnGone = deleting(db);
            await relay.nextHeld();
            docGone = erasing(s.db);
            await lockWaits(t, s, 1, 'the document\'s deletion waits for the answer the turn\'s holds', docGone);
            relay.hold(false);
            relay.release();
        } else {
            // The document's deletion held at its walk; the turn's deletion takes its answer's row and its project's row, and ends.
            const { relay, db } = await heldClient(t, { holding: 'cancel', holdingText: 'resting AS (' }, '10ms');
            relay.hold(true);
            docGone = erasing(db);
            await relay.nextHeld();
            turnGone = deleting(s.db);
            await settledOrWaiting(turnGone);
            relay.hold(false);
            relay.release();
        }
        assert.deepEqual(await turnGone, { deleted: true, facts: 0, retired: 0 });
        assert.deepEqual(await docGone, { erased: true });
    });
}

// ------------------------------------------------------------------------------------------------ what names a memory replaced

/** A write of `writer` replacing `document`, read in `replacedIn`: its first stage run and its brief's claimed and left where `staged`, else held, its stage claimed and left. */
async function replacing(w: StageWorld, document: string, staged: boolean, by: { readonly writer: string; readonly replacedIn: readonly string[] }): Promise<Received> {
    const written = await receive(s, w, { content: `TEST It changed, ${hex(4)}.`, replaces: { document, because: 'changed' }, subject: by.writer,
        reader: { kind: 'subject', subject: by.writer }, replacedIn: by.replacedIn });
    if (staged) await throughStages(s, w, written, 2, laterDoubles([]));
    else await claimed(s, [stageJob(written, 1)]);
    return written;
}

/** Of each write, the memory its document's version replaces, the one its job bound and why, and whether its job's request names one. */
const bindingsOf = async (writes: readonly Received[]) => Promise.all(writes.map(async (written) => Object.values((await s.sql`SELECT
    (SELECT d.replaces_document FROM core.documents d WHERE d.document_id = ${written.documentId}) AS "document", j.replaces_document AS "job", j.replaces_because AS "because",
    coalesce(j.request ? 'replaces', false) AS "asked" FROM core.ingest_jobs j WHERE j.job_id = ${written.jobId}`)[0]!)));

/** A deletion that takes a memory: the memory, the deletion, and where a write replacing it is made, by whom and reading it in which Spaces. */
type Taking = { readonly document: string; readonly take: () => Promise<unknown>; readonly at?: StageWorld; readonly writer?: string; readonly replacedIn?: readonly string[] };

/** Each deletion that takes a memory, by what it is, and its world. */
const TAKINGS: ReadonlyArray<readonly [string, (w: StageWorld) => Promise<Taking>]> = [
    ['a document deleted at a request', async (w) => {
        const replaced = await staged(w, 'TEST The pier is closed.');
        return { document: replaced.documentId, take: () => eraseDocument(s.db, { projectId: w.projectId, documentId: replaced.documentId }) };
    }],
    ['a document an administrator deletes, one line of its audit written', async (w) => {
        const replaced = await staged(w, 'TEST The pier is closed.');
        const proof = await sessionProof(s, w.owner, 'admin', Date.now());
        const lines = async () => (await s.sql`SELECT 1 FROM core.deletion_audits WHERE project_ref = ${w.projectId}`).length;
        return {
            document: replaced.documentId,
            take: async () => {
                const before = await lines();
                assert.equal((await eraseDocument(s.db, { projectId: w.projectId, documentId: replaced.documentId, asked: { proof, clusterId: w.clusterId } })).erased, true);
                assert.equal(await lines() - before, 1, 'the document\'s line alone, none for a document locked with it');
            },
        };
    }],
    ['a turn\'s deletion, its fact', async (w) => {
        const turn = turnId();
        const thread = await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: 'TEST Remember the pier.', familyId: turn, answer: 'Noted.' }]);
        const fact = await factOf(w, w.writer, thread.conversationId, turn);
        return { document: fact.documentId, take: () => deleteMessage(s.db, { projectId: w.projectId, spaceId: w.clusterId, conversationId: thread.conversationId, message: turn, at: AT, audited: null }) };
    }],
    ['a conversation\'s deletion, its fact', async (w) => {
        const turn = turnId();
        const thread = await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: 'TEST Remember the pier.', familyId: turn, answer: 'Noted.' }]);
        const fact = await factOf(w, w.writer, thread.conversationId, turn);
        return { document: fact.documentId, take: () => deleteConversation(s.db, { projectId: w.projectId, spaceId: w.clusterId, conversationId: thread.conversationId, at: AT, audited: null }) };
    }],
    ['a Space\'s purge, the writes replacing its memory in another Space', async (w) => {
        await searchWorld(s).space(w.projectId, 'second');
        await searchWorld(s).member(w.projectId, 'second', w.writer);
        const replaced = await staged(w, 'TEST The pier is closed.');
        return {
            document: replaced.documentId, at: { ...w, clusterId: 'second' }, replacedIn: ['second', w.clusterId],
            take: async () => {
                await s.sql`UPDATE core.clusters SET deleted_at = ${AT} WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
                assert.deepEqual(await purgeDeletedSpace(s.db, AT.getTime() + DELETION_KEPT_MS, INGEST_QUEUE_BATCH, KEEPS), { projectId: w.projectId, spaceId: w.clusterId });
            },
        };
    }],
    ['a confirmation of what a turn\'s answer proposed forgotten, its fact', async (w) => {
        const { thread, second, facts } = await proposed(w, w.writer, async (conversationId, turn) => [await factOf(w, w.writer, conversationId, turn)]);
        const [fact] = facts;
        return {
            document: fact!.documentId,
            take: async () => assert.deepEqual(await forgetProposed(s.db, confirming(w, thread.conversationId, second, { ids: [fact!.id] })),
                { found: 'answer', forgetting: { forgotten: [fact!.id], notForgotten: [] } }),
        };
    }],
    ['a writer\'s part, her document, another member\'s writes replacing it', async (w) => {
        const replaced = await receive(s, w, { content: 'TEST The pier is closed.', publish: true });
        await throughStages(s, w, replaced, 2, laterDoubles([]));
        const writer: Writer = writerOf(w.projectId, { kind: 'subject', id: w.writer }, TEST_CHANGE_OWNERS);
        return { document: replaced.documentId, writer: w.member, take: () => s.db.transaction((tx) => WRITER_PARTS.documents!.take(tx, writer, AT.getTime(), INGEST_QUEUE_BATCH)) };
    }],
];

// @lesson -- red with a deletion of a memory that leaves the writes replacing it bound to it (storeErasure.ts, heldWithBinders, bindingsTaken, and
// each caller of theirs: eraseDocument, askedDocument, chatDeletions.ts' factsHeld and forgetProposed, deletions.ts' spaceStep, writerRows.ts'
// documents): a staged write's document and job, or a held write's job and its request, still named the memory gone.
for (const [name, made] of TAKINGS) {
    test(`@lesson ${name} takes what names its memory replaced: a staged write's document and job, a held write's job and request, each reason kept`, WAITS, async () => {
        const w = await stageWorld(s);
        const taking = await made(w);
        const by = { writer: taking.writer ?? w.writer, replacedIn: taking.replacedIn ?? [(taking.at ?? w).clusterId] };
        const writes = [await replacing(taking.at ?? w, taking.document, true, by), await replacing(taking.at ?? w, taking.document, false, by)];
        assert.deepEqual(await bindingsOf(writes), [[taking.document, taking.document, 'changed', false], [null, taking.document, 'changed', true]], 'the control: both bound');
        await taking.take();
        assert.deepEqual(await bindingsOf(writes), [[null, null, 'changed', false], [null, null, 'changed', false]]);
    });
}

/**
 * The deletions a write can meet in their flight, each by its own entry: every one of TAKINGS but a Space's purge -- a write's gate admits a live
 * Space alone, and its purge begins the kept period after its mark -- and a writer's part, which its runner settles (accountErasure.test.ts).
 */
const IN_FLIGHT = TAKINGS.filter(([name]) => !name.startsWith('a Space\'s purge') && !name.startsWith('a writer\'s part'));

// @lesson -- red with a deletion of a memory that settles nothing once it has committed (storeErasure.ts, bindingsSettled, and each caller of it:
// eraseDocument, chatDeletions.ts' deleteConversation, deleteMessage and forgetProposed): a write that bound the memory in the deletion's flight,
// past the lock that takes what names it, kept its binding and its request's.
for (const [name, made] of IN_FLIGHT) {
    test(`@lesson ${name}, a write replacing its memory made in its flight past its lock: settled once it commits, the write's job and request name it no more`, WAITS, async (t) => {
        const w = await stageWorld(s);
        const taking = await made(w);
        const by = { writer: taking.writer ?? w.writer, replacedIn: taking.replacedIn ?? [(taking.at ?? w).clusterId] };
        const letGo = await heldAt(t, s.sql, 'documents', 'DELETE', `OLD.document_id = '${taking.document}'`, 'BEFORE');
        const taken = taking.take();
        taken.catch(() => {});
        await lockWaits(t, s, 1, 'the deletion held as it deletes the memory', taken);
        const written = await replacing(taking.at ?? w, taking.document, false, by);
        assert.deepEqual(await bindingsOf([written]), [[null, taking.document, 'changed', true]], 'the control: bound, the deletion in flight');
        await letGo();
        await taken;
        assert.deepEqual(await bindingsOf([written]), [[null, null, 'changed', false]]);
    });
}

/** A memory staged and another replacing it, staged, as many pairs as it takes for each of the two to be the lower id once, each order's first. */
async function pairsBothWays(w: StageWorld): Promise<ReadonlyArray<{ readonly replaced: Received; readonly replacing: Received }>> {
    const pairs: Array<{ readonly replaced: Received; readonly replacing: Received }> = [];
    const lowerFirst = (replacedLower: boolean) => pairs.find((p) => (p.replaced.documentId < p.replacing.documentId) === replacedLower);
    for (let made = 0; lowerFirst(true) === undefined || lowerFirst(false) === undefined; made += 1) {
        assert.ok(made < 40, 'a document\'s id is random: forty pairs hold both orders');
        const replaced = await staged(w, `TEST The lock of shed ${made} is broken.`);
        pairs.push({ replaced, replacing: await replacing(w, replaced.documentId, true, { writer: w.writer, replacedIn: [w.clusterId] }) });
    }
    return [lowerFirst(true)!, lowerFirst(false)!];
}

// @lesson -- red with the documents bound to the memory a deletion takes locked apart from it, after it (storeErasure.ts, heldWithBinders): beside
// a person's erasure, which locks the documents naming her in their ids' order (storeErasure.ts, lockDocuments), the two wait on each other, 40P01.
test('@lesson a memory\'s deletion and a person\'s erasure holding it and the memory that replaces it lock the two in one order, whichever is the lower id: the deletion waits and ends once the erasure committed; neither is broken off', WAITS, async (t) => {
    const w = await stageWorld(s);
    for (const { replaced, replacing: replacer } of await pairsBothWays(w)) {
        const [lower, higher] = [replaced.documentId, replacer.documentId].sort();
        const erasure = await s.sql.reserve();
        try {
            await erasure`BEGIN`;
            await erasure`SET LOCAL deadlock_timeout = '10ms'`;
            await erasure`SELECT 1 FROM core.documents WHERE project_id = ${w.projectId} AND document_id = ${lower!} FOR UPDATE`;
            const deleting = eraseDocument(s.db, { projectId: w.projectId, documentId: replaced.documentId });
            await lockWaits(t, s, 1, `the deletion waits on the lower id, ${lower === replaced.documentId ? 'its own' : 'the replacing memory\'s'}`, deleting);
            await erasure`SELECT 1 FROM core.documents WHERE project_id = ${w.projectId} AND document_id = ${higher!} FOR UPDATE`;
            await erasure`COMMIT`;
            assert.deepEqual(await deleting, { erased: true });
        } finally {
            erasure.release();
        }
    }
});

/**
 * A memory staged, `meanwhile` run, and a thread of the writer's naming her: turn 1 remembers a fact replacing the memory, its answer resting on its version,
 * or retired already where `retired`; turn 2, a gesture's turn of rows, publishes the fact's copy, which replaces the memory too; turn 3 and its answer.
 */
async function gestured(w: StageWorld, her: string, retired: boolean, meanwhile: (replaced: Received) => Promise<void> = async () => {}) {
    const replaced = await receive(s, w, { content: 'TEST The pier is closed.' });
    await throughStages(s, w, replaced, 2, laterDoubles([]));
    await meanwhile(replaced);
    const [factTurn, gestureTurn] = [turnId(), turnId()];
    const [fact, copy] = [`8${hex(16).slice(1)}`, `9${hex(16).slice(1)}`];
    const replaces = { document: replaced.documentId, because: 'changed' };
    const publication = { memoryId: copy, from: fact, text: 'TEST The pier opens.', readers: 'members', replaces, replacement: 'bound' };
    const kept = { tags: [her], source_versions: [`${replaced.documentId}:1`], answer: { member: { text: `TEST Noted, ${her}.` }, memory: { offered: true,
        remembered: [{ memoryId: fact, text: 'TEST The pier opens.', published: false, readers: 'you', replaces, replacement: 'bound' }] } } };
    const thread = await threadOf(s, w, { kind: 'subject', id: w.writer }, [
        { text: 'TEST The pier opens. Remember that.', familyId: factTurn, answer: retired ? RETIRED_NOTES.deleted : `TEST Noted, ${her}.`,
            answerRow: retired ? { answer: {} } : kept },
        { text: `TEST Share it, ${her}.`, familyId: gestureTurn, row: { tags: [her], answer: { memory: { offered: false, remembered: [], publication } } } },
        { text: 'TEST And the weather?', familyId: turnId(), answer: 'TEST Fine.' },
    ]);
    for (const [id, turn, from] of [[fact, factTurn, null], [copy, gestureTurn, fact]] as const) {
        const documentId = `doc_${hex(16)}`;
        await s.db.transaction(async (tx) => {
            await tx.execute(sql`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version, version, stage, version_at,
                version_ticket, speaker, source, source_fingerprint, erasure_mark, replaces_document, replaces_version, replaces_because)
                VALUES (${w.projectId}, ${w.clusterId}, ${documentId}, 'subject', ${w.writer}, ${`mem_${id}`}, 1, 1, 1, now(), 1, 'person', 'said', ${'5e'.repeat(32)}, '{1,1,0}',
                    ${replaced.documentId}, 1, 'changed')`);
            await tx.execute(sql`UPDATE core.documents SET source_fingerprint = core.source_fingerprint(project_id, document_id) WHERE project_id = ${w.projectId} AND document_id = ${documentId}`);
        });
        await s.sql`INSERT INTO core.memory_ids (project_id, cluster_id, memory_id, owner_kind, owner_id, slot_kind, admitted_order, conversation_id, turn_message,
                published_from, published_by_kind, published_by_id)
            VALUES (${w.projectId}, ${w.clusterId}, ${id}, 'subject', ${w.writer}, 'memory', 1, ${thread.conversationId}, ${turn}, ${from}, ${from === null ? null : 'subject'},
                ${from === null ? null : w.writer})`;
    }
    const places = await s.sql<Array<{ position: number; role: string }>>`SELECT position, role FROM core.conversation_messages WHERE conversation_id = ${thread.conversationId} ORDER BY position`;
    assert.deepEqual(places.map((p) => [p.position, p.role]), [[1, 'turn'], [2, 'answer'], [3, 'turn'], [4, 'turn'], [5, 'answer']], 'the control: the answer before the turn of rows');
    /** The copy's publication, as its turn of rows holds it. */
    const told = async () => (await s.sql<Array<{ publication: Record<string, unknown> }>>`SELECT answer -> 'memory' -> 'publication' AS publication
        FROM core.conversation_messages WHERE conversation_id = ${thread.conversationId} AND position = 3`)[0]!.publication;
    return { replaced, thread, publication: { memoryId: copy, from: fact, text: 'TEST The pier opens.', readers: 'members' }, told };
}

// @lesson -- red with a gesture's copy's replacement taken off its turn of rows apart from the walk and before it (storeErasure.ts, factsUnlisted;
// derivedAnswers.ts, retireDerived's `copied`), or with a row past it held too: a person's erasure holding the earlier answer that rested on the
// memory, then asking that turn of rows, and the deletion holding the turn of rows, then asking the answer, wait on each other, 40P01.
test('@lesson a memory\'s deletion takes a gesture\'s copy\'s replacement off its turn of rows with the answers its walk retires, in their places\' order, and touches no turn past it: against a person\'s erasure taking the two in that order, the deletion waits and ends once the erasure committed; neither is broken off', WAITS, async (t) => {
    const w = await stageWorld(s);
    const { replaced, thread, publication, told } = await gestured(w, '[PERSON_0d0d0d0d0d0d0d0d]', false);
    const later = async () => (await s.sql<Array<{ xmin: string }>>`SELECT xmin::text FROM core.conversation_messages WHERE conversation_id = ${thread.conversationId} AND position = 4`)[0]!.xmin;
    const before = await later();
    const erasure = await s.sql.reserve();
    try {
        await erasure`BEGIN`;
        await erasure`SET LOCAL deadlock_timeout = '10ms'`;
        // Her messages in their places' order, as her erasure takes them (storeErasure.ts, erasePersonRows): the answer first.
        await erasure`SELECT 1 FROM core.conversation_messages WHERE project_id = ${w.projectId} AND conversation_id = ${thread.conversationId} AND position = 2 FOR UPDATE`;
        const deleting = eraseDocument(s.db, { projectId: w.projectId, documentId: replaced.documentId });
        await lockWaits(t, s, 1, 'the deletion waits for the answer', deleting);
        await erasure`SELECT 1 FROM core.conversation_messages WHERE project_id = ${w.projectId} AND conversation_id = ${thread.conversationId} AND position = 3 FOR UPDATE`;
        await erasure`COMMIT`;
        assert.deepEqual(await deleting, { erased: true });
    } finally {
        erasure.release();
    }
    assert.deepEqual(await told(), publication, 'the copy, and no replacement');
    assert.deepEqual(await answersOf([thread]), [[RETIRED_NOTES.deleted, RETIRED_NOTES.deleted]], 'the answer that rested on the memory retired, and the one after it');
    assert.equal(await later(), before, 'the turn past the copy\'s untouched');
});

// @lesson -- red with a settling that walks none of the copies whose replacement it clears (storeErasure.ts, bindingsSettled; derivedAnswers.ts,
// retireDerived's `copies`): a gesture's copy that bound the memory in its deletion's flight, past its lock, kept the replacement on its turn of rows.
test('@lesson a gesture\'s copy that replaces a memory, made in its deletion\'s flight past its lock: settled once the deletion commits, its turn of rows tells the copy and no replacement', WAITS, async (t) => {
    const w = await stageWorld(s);
    const flight: { letGo?: () => Promise<void>; deleting?: Promise<unknown> } = {};
    const { replaced, publication, told } = await gestured(w, '[PERSON_0f0f0f0f0f0f0f0f]', true, async (memory) => {
        flight.letGo = await heldAt(t, s.sql, 'documents', 'DELETE', `OLD.document_id = '${memory.documentId}'`, 'BEFORE');
        flight.deleting = eraseDocument(s.db, { projectId: w.projectId, documentId: memory.documentId });
        flight.deleting.catch(() => {});
        await lockWaits(t, s, 1, 'the deletion held as it deletes the memory', flight.deleting);
    });
    assert.deepEqual(await told(), { ...publication, replaces: { document: replaced.documentId, because: 'changed' }, replacement: 'bound' }, 'the control: bound, the deletion in flight');
    await flight.letGo!();
    assert.deepEqual(await flight.deleting, { erased: true });
    assert.deepEqual(await told(), publication, 'the copy, and no replacement');
});

// @lesson -- red with the upkeep of the threads not asked where a deletion took a copy's replacement alone (storeErasure.ts, deleteDocuments'
// `unlisted`): the turn of rows' dead version keeps the memory's id once the upkeep is served.
test('@lesson a memory\'s deletion that takes a gesture\'s copy\'s replacement and retires no answer asks the threads\' upkeep: once served, no row version keeps the memory\'s id', WAITS, async (t) => {
    const w = await stageWorld(s);
    const { replaced, publication, told } = await gestured(w, '[PERSON_0e0e0e0e0e0e0e0e]', true);
    await upkeepServed(t, s);
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: replaced.documentId }), { erased: true });
    assert.deepEqual(await told(), publication, 'the copy, and no replacement');
    await upkeepServed(t, s);
    assert.deepEqual(await itemsHolding(s, ['conversation_messages'], [replaced.documentId]), [], 'no row version nor index entry keeps the memory\'s id');
});

// @lesson -- red with the clearing of what names a memory replaced run where its lock found nothing (storeErasure.ts, deleteDocuments): a
// deletion of a memory nothing replaces paid a statement more; and red with none where a write replaces it, or no settling once committed.
test('@lesson a memory\'s deletion pays one statement more where a write replaces it, the one that clears it, and none where nothing does; committed, one that settles, whatever it found', WAITS, async (t) => {
    const w = await stageWorld(s);
    const lone = await staged(w, 'TEST The kiln is cold.');
    const replaced = await staged(w, 'TEST The kiln is hot.');
    await replacing(w, replaced.documentId, true, { writer: w.writer, replacedIn: [w.clusterId] });
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const log = await statementLog(url.toString());
    t.after(() => log.close());
    const logged = connectDatabase(log.url, { max: 1 });
    t.after(() => logged.close());
    const sent = async (documentId: string) => {
        log.clear();
        assert.deepEqual(await eraseDocument(logged.db, { projectId: w.projectId, documentId }), { erased: true });
        return log.statements().filter((text) => !/pg_catalog\.pg_type/u.test(text));
    };
    const [alone, bound] = [await sent(lone.documentId), await sent(replaced.documentId)];
    const counted = (statements: readonly string[], mark: RegExp) => statements.filter((text) => mark.test(text)).length;
    assert.deepEqual([bound.length - alone.length, counted(alone, /unbound_jobs AS \(/u), counted(bound, /unbound_jobs AS \(/u), counted(alone, /settled_jobs AS \(/u),
        counted(bound, /settled_jobs AS \(/u), alone.indexOf(alone.find((text) => /settled_jobs AS \(/u.test(text))!) - alone.indexOf('commit')], [1, 0, 1, 1, 1, 1],
        JSON.stringify([alone, bound].map((all) => all.map((text) => text.slice(0, 50)))));
});

// ------------------------------------------------------------------------------------------------ a thread's rows in one set

/** How `p` ended: what it returned, or how it failed, by its Postgres code where it has one. */
const outcome = (p: Promise<unknown>): Promise<string> => p.then((v) => JSON.stringify(v), (error: unknown) => `failed: ${postgresError(error)?.code ?? String(error)}`);

/** A place of a thread of the lesson's project: its conversation and its position. */
type Place = readonly [string, number];

/** An answer's member and memory listing the fact `id` its turn remembered, or none. */
const listing = (id?: string) => ({ member: { text: 'Noted.' }, memory: { offered: true, remembered: id === undefined ? [] : [{ memoryId: id, text: 'TEST The key.' }] } });

/**
 * Two threads of `w`'s writer, Y sorting before X where `yFirst`, after it otherwise: X's turn names her and remembered a fact, its answer listing it and
 * resting on its write; Y's answer, at place 2, names her and rests on the fact's version, which a search of Y found. The turn's id, the fact, the two threads.
 */
async function crossedThreads(w: StageWorld, yFirst: boolean) {
    for (let tries = 0; ; tries += 1) {
        assert.ok(tries < 64, 'a conversation id is random: two threads in that order');
        const turn = turnId();
        const x = await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: `TEST ${HER} gave the key.`, familyId: turn, row: { tags: [HER] }, answer: 'Noted.',
            answerRow: answered('Noted.') }]);
        const y = await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: 'TEST Where is the key?', answer: `TEST ${HER} has it.`, answerRow: { tags: [HER] } }]);
        if ((y.conversationId < x.conversationId) === yFirst) {
            const fact = await factOf(w, w.writer, x.conversationId, turn);
            await s.sql`UPDATE core.conversation_messages SET answer = ${s.sql.json(listing(fact.id) as never)}, source_writes = ${[x.namespaces[0]!]}
                WHERE conversation_id = ${x.conversationId} AND position = 2`;
            await s.sql`UPDATE core.conversation_messages SET source_versions = ${[`${fact.documentId}:1`]} WHERE conversation_id = ${y.conversationId} AND position = 2`;
            return { turn, fact, x: x.conversationId, y: y.conversationId };
        }
        await s.sql`DELETE FROM core.conversations WHERE conversation_id IN (${x.conversationId}, ${y.conversationId})`;
    }
}

/**
 * A deletion beside a transaction of the lesson's that locks two places in their order, in one statement, as a person's erasure locks her messages: `first`
 * comes first -- the deletion held at its walk until the other ended or waited, or the other holding the first place until the deletion waited --, each one's
 * deadlock_timeout short, the deletion's second transaction failing (once). How the deletion ended, and whether the other locked both.
 */
async function besideErasure(t: TestContext, w: StageWorld, first: 'deletion' | 'erasure', places: readonly [Place, Place], deleting: (db: Database) => Promise<unknown>) {
    const erasure = await standIn(t);
    const lock = (of: readonly Place[]) => erasure`SELECT 1 FROM core.conversation_messages WHERE project_id = ${w.projectId} AND (conversation_id, position) IN (
        SELECT * FROM unnest(${of.map((p) => p[0])}::text[], ${of.map((p) => p[1])}::int4[])) ORDER BY cluster_id, conversation_id, position FOR UPDATE`.execute()
        .then(() => 'locked', (error: unknown) => `failed: ${postgresError(error)?.code ?? String(error)}`);
    let deletion: Promise<unknown>;
    let locked: string;
    if (first === 'deletion') {
        const { relay, db } = await deletionClient(t, 'resting AS (');
        const reached = relay.nextHeld();
        relay.hold(true);
        deletion = deleting(db);
        await Promise.race([reached, deletion.then(() => { throw new Error('the deletion ended before its walk'); })]);
        const locking = lock(places);
        await endedOrWaiting(t, locking);
        relay.hold(false);
        relay.release();
        locked = await locking;
    } else {
        await lock([places[0]]);
        deletion = deleting(once(s.db));
        await lockWaits(t, s, 1, 'the deletion waits for the place the other holds first', deletion);
        locked = await lock([places[1]]);
    }
    await erasure`COMMIT`.catch(() => undefined);
    return { deletion: await outcome(deletion), erasure: locked };
}

for (const [kind, deletion] of Object.entries(CHAT_DELETIONS)) {
    for (const first of ['deletion', 'erasure'] as const) {
        // @lesson -- red with a chat's deletion taking its thread's rows apart from its walk's (chatDeletions.ts, the thread's statement and walkOf's own
        // rows): beside a person's erasure locking the messages naming her in their places' order, its walk asks an answer of a thread sorting before its
        // own, which the erasure holds while it waits for a row the deletion took first, 40P01.
        test(`@lesson a ${kind}'s deletion whose walk retires an answer of a thread sorting before its own, and a person's erasure naming her in both, ${first} first: its thread's rows taken with the walk's as one set, neither is broken off nor tried again`, WAITS, async (t) => {
            const w = await stageWorld(s);
            const { turn, x, y } = await crossedThreads(w, true);
            const asked = { projectId: w.projectId, spaceId: w.clusterId, conversationId: x, message: turn, at: AT, audited: null };
            assert.deepEqual(await besideErasure(t, w, first, [[y, 2], [x, 1]], (db) => deletion(db, asked)),
                { deletion: JSON.stringify({ deleted: true, facts: 1, retired: 1 }), erasure: 'locked' });
            assert.deepEqual(await answersOf([{ conversationId: y }]), [[RETIRED_NOTES.deleted]], 'the answer resting on its fact retired');
        });
    }
}

for (const yFirst of [true, false]) {
    for (const first of ['deletion', 'erasure'] as const) {
        // @lesson -- red with a document's deletion taking the answer listing its fact apart from its walk's set (storeErasure.ts, documentsWalked: the
        // facts unlisted before the walk, or after a walk that holds not their rows): beside a transaction locking it and an answer resting on the fact in
        // their places' order, each holds one the other asks, 40P01.
        test(`@lesson a fact's document's deletion, the answer listing the fact in a thread sorting ${yFirst ? 'after' : 'before'} one resting on it, and a person's erasure locking both, ${first} first: the listing answer taken in the walk's set, neither is broken off nor tried again`, WAITS, async (t) => {
            const w = await stageWorld(s);
            const { fact, x, y } = await crossedThreads(w, yFirst);
            const places: [Place, Place] = yFirst ? [[y, 2], [x, 2]] : [[x, 2], [y, 2]];
            assert.deepEqual(await besideErasure(t, w, first, places, (db) => eraseDocument(db, { projectId: w.projectId, documentId: fact.documentId })),
                { deletion: JSON.stringify({ erased: true }), erasure: 'locked' });
            assert.deepEqual([(await answerOf(x, 2)).answer, await answersOf([{ conversationId: y }])], [listing(), [[RETIRED_NOTES.deleted]]], 'the fact unlisted, the answer resting on it retired');
        });
    }
}

/** What of hers an answer rests on: her turn's write, the write of a passage of her document, a version that document replaced, or a fact of hers, its document naming her. */
const HERS = { turn: 'her turn\'s write', passage: 'a passage\'s write of her document', version: 'an earlier version of her document', fact: 'a fact of hers' } as const;
type Hers = keyof typeof HERS;

/**
 * Two threads of `w`'s writer, Y sorting before X: X's turn names her; Y's answer names her not and rests on what `on` says of hers. The two threads.
 */
async function restingOnHers(w: StageWorld, on: Hers): Promise<{ readonly x: string; readonly y: string }> {
    let rests: Readonly<Record<string, readonly string[]>> = {};
    if (on !== 'turn') {
        const written = await receive(s, w, { content: `TEST ${HER} paid the harbour fee.` });
        await throughStages(s, w, written, 2, laterDoubles([HER]));
        const [{ ns }] = await s.sql<Array<{ ns: string }>>`SELECT tier3_ns AS ns FROM core.passages WHERE document_id = ${written.documentId} LIMIT 1`;
        const fact = factId();
        if (on === 'fact') await s.sql`UPDATE core.documents SET source_doc = ${`mem_${fact}`} WHERE project_id = ${w.projectId} AND document_id = ${written.documentId}`;
        if (on === 'version') await throughStages(s, w, await receive(s, w, { memoryId: written.memoryId, content: `TEST ${HER} paid the fee of the harbour.` }), 2, laterDoubles([HER]));
        rests = on === 'fact' ? { source_facts: [fact] } : on === 'version' ? { source_versions: [versionOf(written)] } : { source_writes: [ns] };
    }
    for (let tries = 0; ; tries += 1) {
        assert.ok(tries < 64, 'a conversation id is random: two threads in that order');
        const x = await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: `TEST ${HER} gave the key.`, row: { tags: [HER] }, answer: 'Noted.' }]);
        const y = await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: 'TEST Who gave the key?', answer: 'TEST It was given.',
            answerRow: on === 'turn' ? { source_writes: [x.namespaces[0]!] } : rests }]);
        if (y.conversationId < x.conversationId) return { x: x.conversationId, y: y.conversationId };
        await s.sql`DELETE FROM core.conversations WHERE conversation_id IN (${x.conversationId}, ${y.conversationId})`;
    }
}

for (const [on, first] of [['turn', 'erasure'], ['turn', 'deletion'], ['passage', 'deletion'], ['version', 'deletion'], ['fact', 'deletion']] as const) {
    // @lesson -- red with a person's erasure locking the messages naming her apart from the answers its walk retires (storeErasure.ts, erasePersonRows,
    // walkHeld, its writes, its versions and its facts): held at its walk, it holds her turn; a deletion that locks an answer resting on what is hers, in a thread sorting
    // before her turn's, and then her turn waits for it, and the walk then asks that answer, 40P01.
    test(`@lesson a person's erasure locks the messages naming her with the answers its walk retires as one set: beside a deletion holding an answer resting on ${HERS[on]}, in a thread sorting before her turn's, ${first} first, neither is broken off nor tried again`, WAITS, async (t) => {
        const w = await stageWorld(s);
        const { x, y } = await restingOnHers(w, on);
        const deletion = await standIn(t);
        const place = (conversationId: string, position: number) => deletion`SELECT 1 FROM core.conversation_messages WHERE project_id = ${w.projectId}
            AND conversation_id = ${conversationId} AND position = ${position} FOR UPDATE`.execute().then(() => 'locked', (error: unknown) => `failed: ${postgresError(error)?.code ?? String(error)}`);
        const short: ErasureOnRecord = { hold: async (tx) => { await tx.execute(sql`SET LOCAL deadlock_timeout = '10ms'`); } };
        let erasing: Promise<PersonErasureReport>;
        let locked: string;
        if (first === 'erasure') {
            const { relay, db } = await heldClient(t, { holding: 'cancel', holdingText: 'resting AS (' }, '10ms');
            const reached = relay.nextHeld();
            relay.hold(true);
            erasing = erasePersonRows(db, herErasure(w), asIs, undefined, short);
            await Promise.race([reached, erasing.then(() => { throw new Error('the erasure ended before its walk'); })]);
            const locking = place(y, 2).then((answer) => (answer === 'locked' ? place(x, 1) : answer));
            await endedOrWaiting(t, locking);
            relay.hold(false);
            relay.release();
            locked = await locking;
        } else {
            await place(y, 2);
            erasing = erasePersonRows(s.db, herErasure(w), asIs, undefined, short);
            await lockWaits(t, s, 1, 'the erasure waits for the answer the deletion holds', erasing);
            locked = await place(x, 1);
        }
        await deletion`COMMIT`.catch(() => undefined);
        const report = await erasing.then((r) => ({ attempts: r.attempts }), (error: unknown) => ({ failed: String(error) }));
        assert.deepEqual({ report, locked }, { report: { attempts: 1 }, locked: 'locked' });
        assert.deepEqual(await answersOf([{ conversationId: y }]), [[RETIRED_NOTES.erased]], `the answer resting on ${HERS[on]} retired`);
    });
}

// @lesson -- red with a person's erasure that no message names locking the threads' rows apart from its walk (storeErasure.ts, erasePersonRows: walkHeld
// where a message names her alone): a statement more, its walk's set taken twice.
test('@lesson a person\'s erasure that no message names takes the threads\' rows in its walk alone: one walk, which retires the answer resting on her passage', WAITS, async (t) => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: `TEST ${HER} paid the harbour fee.` });
    await throughStages(s, w, written, 2, laterDoubles([HER]));
    const [{ ns }] = await s.sql<Array<{ ns: string }>>`SELECT tier3_ns AS ns FROM core.passages WHERE document_id = ${written.documentId} LIMIT 1`;
    const y = await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: 'TEST Who paid?', answer: 'TEST It was paid.', answerRow: { source_writes: [ns] } }]);
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const log = await statementLog(url.toString());
    t.after(() => log.close());
    const logged = connectDatabase(log.url, { max: 1 });
    t.after(() => logged.close());
    assert.deepEqual([(await erasePersonRows(logged.db, herErasure(w), asIs)).rewritten.messages, await answersOf([y])], [0, [[RETIRED_NOTES.erased]]]);
    assert.equal(log.statements().filter((text) => /resting AS \(/u.test(text)).length, 1, 'its walk, and no lock of the threads\' rows before it');
});

// @lesson -- red with a turn's deletion tombstoning a row its walk holds that is not its own (chatDeletions.ts, deleteMessage's `gone`, of `held`'s kind
// 'own'): an answer of another thread at the turn's place, resting on its write, made a tombstone, which no answer may be.
test('@lesson a turn\'s deletion tombstones its own turn alone: an answer of another thread at the same place, resting on its write, is retired', WAITS, async () => {
    const w = await stageWorld(s);
    const owner = { kind: 'subject' as const, id: w.writer };
    const turn = turnId();
    const thread = await threadOf(s, w, owner, [{ text: 'TEST Asked first.', answer: 'Before it.' }, { text: 'TEST The turn.', familyId: turn, answer: 'Its answer.' }]);
    const other = await threadOf(s, w, owner, [{ text: 'TEST Asked.' }, { text: 'TEST And?', answer: 'It rests on it.', answerRow: { source_writes: [thread.namespaces[1]!] } }]);
    assert.deepEqual(await deleteMessage(s.db, { projectId: w.projectId, spaceId: w.clusterId, conversationId: thread.conversationId, message: turn, at: AT, audited: null }),
        { deleted: true, facts: 0, retired: 1 });
    const rows = await s.sql<Array<{ position: number; role: string; text: string }>>`SELECT position, role, text FROM core.conversation_messages
        WHERE conversation_id = ${other.conversationId} ORDER BY position`;
    assert.deepEqual(rows.map((r) => [r.position, r.role, r.text]), [[1, 'turn', 'TEST Asked.'], [2, 'turn', 'TEST And?'], [3, 'answer', RETIRED_NOTES.deleted]]);
});

// @lesson -- red with a person's erasure rewriting the messages naming her as it read them before it locked them (storeErasure.ts, erasePersonRows: her
// messages read again under walkHeld's lock): a turn a deletion tombstoned meanwhile is written back from what it said, against its tombstone's rule.
test('@lesson a person\'s erasure rewrites the messages naming her as it reads them under its lock: a turn a deletion tombstoned while the erasure read ahead stays a tombstone', WAITS, async (t) => {
    const w = await stageWorld(s);
    const { x } = await restingOnHers(w, 'turn');
    const { relay, db } = await heldClient(t, { holding: 'cancel', holdingText: 'resting AS (' }, '10ms');
    const reached = relay.nextHeld();
    relay.hold(true);
    const erasing = erasePersonRows(db, herErasure(w), asIs);
    await Promise.race([reached, erasing.then(() => { throw new Error('the erasure ended before its walk'); })]);
    // A turn's deletion's tombstone, as it writes it (chatDeletions.ts, deleteMessage), of her turn.
    const tombstone = s.sql`UPDATE core.conversation_messages SET role = 'gone', speaker = NULL, actor_kind = NULL, actor_id = NULL, request_fingerprint = NULL, text = '',
        entries = '{}', tags = '{}', erasure_keys = '{}', piece_keys = '{}', mention_lookup = '[]', value_subjects = NULL, tier3_ns = NULL, shown = NULL, answer = NULL,
        created_at = NULL WHERE project_id = ${w.projectId} AND conversation_id = ${x} AND position = 1`.execute();
    await endedOrWaiting(t, tombstone);
    relay.hold(false);
    relay.release();
    await tombstone;
    assert.equal((await erasing).attempts, 1);
    const [turn] = await s.sql<Array<{ role: string; text: string }>>`SELECT role, text FROM core.conversation_messages WHERE conversation_id = ${x} AND position = 1`;
    assert.deepEqual({ ...turn }, { role: 'gone', text: '' }, 'her turn a tombstone still');
});

// @lesson -- red with a person's erasure locking the answers that cite a value of hers apart from the messages naming her (storeErasure.ts, erasePersonRows:
// `citing` after herMessages, or walkHeld's own rows without citingOf): a deletion holding such an answer, then asking a turn naming her in a thread sorting
// after it, and the erasure holding that turn, then asking the answer, wait on each other, 40P01.
test('@lesson a person\'s erasure locks the answers that cite a value of hers with the messages naming her as one set: beside a deletion holding such an answer, then asking a turn naming her in a thread sorting after it, neither is broken off nor tried again', WAITS, async (t) => {
    const w = await stageWorld(s);
    const amount = `[AMOUNT_${hex(8)}_1]`;
    let threads: { readonly x: string; readonly z: string } | undefined;
    for (let tries = 0; threads === undefined; tries += 1) {
        assert.ok(tries < 64, 'a conversation id is random: two threads in that order');
        // Her turn's value hers, its answer citing it by its place; another turn naming her in a thread sorting after it.
        const x = await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: `TEST ${HER} owes ${amount}.`, row: { tags: [HER], value_subjects: s.sql.json({ [amount]: [HER] }) },
            answer: 'Noted.' }]);
        const z = await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: `TEST ${HER} paid.`, row: { tags: [HER] }, answer: 'Paid.' }]);
        if (x.conversationId < z.conversationId) threads = { x: x.conversationId, z: z.conversationId };
        else await s.sql`DELETE FROM core.conversations WHERE conversation_id IN (${x.conversationId}, ${z.conversationId})`;
    }
    const deletion = await standIn(t);
    const place = (conversationId: string, position: number) => deletion`SELECT 1 FROM core.conversation_messages WHERE project_id = ${w.projectId}
        AND conversation_id = ${conversationId} AND position = ${position} FOR UPDATE`.execute().then(() => 'locked', (error: unknown) => `failed: ${postgresError(error)?.code ?? String(error)}`);
    await place(threads.x, 2);
    const erasing = erasePersonRows(s.db, herErasure(w), asIs, undefined, { hold: async (tx) => { await tx.execute(sql`SET LOCAL deadlock_timeout = '10ms'`); } });
    await lockWaits(t, s, 1, 'the erasure waits for the answer citing her value', erasing);
    const locked = await place(threads.z, 1);
    await deletion`COMMIT`.catch(() => undefined);
    const report = await erasing.then((r) => ({ attempts: r.attempts, messages: r.rewritten.messages }), (error: unknown) => ({ failed: String(error) }));
    assert.deepEqual({ report, locked }, { report: { attempts: 1, messages: 3 }, locked: 'locked' }, 'her two turns and the answer citing her value rewritten');
});

for (const [kind, deletion] of Object.entries(CHAT_DELETIONS)) {
    // @lesson -- red with a chat's deletion taking its facts' ids' rows before its thread's rows (chatDeletions.ts, `ids` reading `held`, or its answer
    // after the walk's set): beside a transaction holding a row of the thread and then asking a fact's id's row, in the one order, each waits on the other.
    test(`@lesson a ${kind}'s deletion takes its facts' ids' rows after every row of its threads: a transaction holding the turn's row, then asking its fact's id's, ends first; neither is broken off`, WAITS, async (t) => {
        const w = await stageWorld(s);
        const turn = turnId();
        const thread = await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: 'TEST Remember the key.', familyId: turn, answer: 'Noted.', answerRow: answered('Noted.') }]);
        const fact = await factOf(w, w.writer, thread.conversationId, turn);
        const other = await standIn(t);
        await other`SELECT 1 FROM core.conversation_messages WHERE project_id = ${w.projectId} AND conversation_id = ${thread.conversationId} AND position = 1 FOR UPDATE`;
        const deleting = deletion(once(s.db), { projectId: w.projectId, spaceId: w.clusterId, conversationId: thread.conversationId, message: turn, at: AT, audited: null });
        await lockWaits(t, s, 1, 'the deletion waits for the turn\'s row', deleting);
        const asked = await other`SELECT 1 FROM core.memory_ids WHERE project_id = ${w.projectId} AND memory_id = ${fact.id} FOR UPDATE`.execute()
            .then(() => 'locked', (error: unknown) => `failed: ${postgresError(error)?.code ?? String(error)}`);
        await other`COMMIT`.catch(() => undefined);
        assert.deepEqual({ deletion: await outcome(deleting), other: asked }, { deletion: JSON.stringify({ deleted: true, facts: 1, retired: 0 }), other: 'locked' });
    });
}

for (const first of ['deletion', 'erasure'] as const) {
    // @lesson -- red with a Space's purge taking a lot of its threads' messages apart from the answers its walk retires (deletions.ts, spaceStep's lot:
    // deleted by its row ids, then walked): beside a person's erasure locking an answer of another Space that rests on a turn of the lot, and that turn,
    // in their places' order, each holds one the other asks, 40P01.
    test(`@lesson a Space's purge of a lot of its threads' messages whose walk retires an answer of another Space sorting before it, and a person's erasure naming her in both, ${first} first: the lot taken in the walk's set, neither is broken off nor tried again`, WAITS, async (t) => {
        const { w, second } = await twoSpaces();
        const owner = { kind: 'subject' as const, id: w.writer };
        assert.ok(w.clusterId < second.clusterId, 'the control: the purged Space sorts after the other');
        const x = await threadOf(s, second, owner, [{ text: `TEST ${HER} gave the key.`, row: { tags: [HER] }, answer: 'Noted.' }]);
        const y = await threadOf(s, w, owner, [{ text: 'TEST Who gave the key?', answer: `TEST ${HER} gave it.`, answerRow: { tags: [HER], source_writes: [x.namespaces[0]!] } }]);
        // Marked before every other lesson's Space, so that its step claims this one whatever another left marked.
        await s.sql`UPDATE core.clusters SET deleted_at = ${new Date(AT.getTime() - (first === 'erasure' ? 2 : 1) * 60_000)} WHERE project_id = ${w.projectId}
            AND cluster_id = ${second.clusterId}`;
        const purging = (db: Database) => purgeSpaceStep(db, AT.getTime() + DELETION_KEPT_MS, INGEST_QUEUE_BATCH, KEEPS);
        assert.deepEqual(await besideErasure(t, w, first, [[y.conversationId, 2], [x.conversationId, 1]], purging),
            { deletion: JSON.stringify({ projectId: w.projectId, spaceId: second.clusterId, deleted: 'conversation_messages', rows: 2 }), erasure: 'locked' });
        assert.deepEqual(await answersOf([y]), [[RETIRED_NOTES.deleted]], 'the answer resting on the lot\'s turn retired');
        assert.deepEqual(await purgeDeletedSpace(s.db, AT.getTime() + DELETION_KEPT_MS, INGEST_QUEUE_BATCH, KEEPS), { projectId: w.projectId, spaceId: second.clusterId });
    });
}

for (const first of ['deletion', 'erasure'] as const) {
    // @lesson -- red with a writer's part taking her turns apart from the answers its walk retires (writerRows.ts, takeMessages: deleted by their row ids,
    // then walked): beside a person's erasure locking an answer resting on her turn, in a thread sorting before its own, and her turn, 40P01.
    test(`@lesson a writer's part taking her turn in another's thread, whose walk retires an answer of a thread sorting before it, and a person's erasure naming her in both, ${first} first: her rows taken in the walk's set, neither is broken off nor tried again`, WAITS, async (t) => {
        const w = await stageWorld(s);
        const writer: Writer = writerOf(w.projectId, { kind: 'subject', id: w.writer }, TEST_CHANGE_OWNERS);
        const member = { kind: 'subject' as const, id: w.member };
        let threads: { readonly x: string; readonly y: string } | undefined;
        for (let tries = 0; threads === undefined; tries += 1) {
            assert.ok(tries < 64, 'a conversation id is random: two threads in that order');
            const x = await threadOf(s, w, member, [{ text: 'TEST Asked first.', answer: 'Before her.' }, { text: `TEST ${HER} gave the key.`, by: w.writer, row: { tags: [HER] }, answer: 'To her.' }]);
            const y = await threadOf(s, w, member, [{ text: 'TEST Who gave it?', answer: `TEST ${HER} gave it.`, answerRow: { tags: [HER], source_writes: [x.namespaces[1]!] } }]);
            if (y.conversationId < x.conversationId) threads = { x: x.conversationId, y: y.conversationId };
            else await s.sql`DELETE FROM core.conversations WHERE conversation_id IN (${x.conversationId}, ${y.conversationId})`;
        }
        const taking = (db: Database) => db.transaction(async (tx) => {
            await tx.execute(sql`SET LOCAL deadlock_timeout = '10ms'`);
            return WRITER_PARTS.conversation_messages!.take(tx, writer, AT.getTime(), INGEST_QUEUE_BATCH);
        });
        assert.deepEqual(await besideErasure(t, w, first, [[threads.y, 2], [threads.x, 3]], taking), { deletion: '2', erasure: 'locked' });
        assert.deepEqual(await answersOf([{ conversationId: threads.x }, { conversationId: threads.y }]), [['Before her.'], [RETIRED_NOTES.deleted]], 'her turn and its answer gone, the answer resting on it retired');
    });
}

// @lesson -- red with the catalog's versions an erasure rewrites left out of its first walk's lock (storeErasure.ts, erasePersonRows, walkHeld's
// `types`): an answer resting on such a version alone is locked after the later turn naming her, out of the threads' places' order.
test('@lesson a person\'s erasure holds an answer resting on a version of the catalog it rewrites with the rows naming her, in their places\' order, before it writes any: the answer and the later turn naming her both held when its first walk is', WAITS, async () => {
    const w = await stageWorld(s);
    const key = `ek1_${'d'.repeat(64)}`;
    const type = `typ_${'b'.repeat(24)}`;
    const name = 'TEST Margret Twohill';
    await s.sql`INSERT INTO core.record_types (project_id, type_name, version, type_id, origin, description, fields, unit_key, succession, subject, common_order)
        VALUES (${w.projectId}, 'board_review', 1, ${type}, 'declared', ${`${name} form`}, ${s.sql.json([{ name: 'room', type: 'string', description: 'The room.', required: false }])},
        '[]', 'each', '[]', true)`;
    const thread = await threadOf(s, w, { kind: 'subject', id: w.writer }, [
        { text: 'Who reviewed it?', answer: 'The board.', answerRow: { source_types: [`${type}:1`] } }, { text: `Check ${name}`, row: { erasure_keys: [key] } }]);
    // Once the erasure's first walk holds its rows, each place of the thread asked FOR UPDATE NOWAIT on a connection of its own: held or free.
    const held: string[][] = [];
    const hold = async (tx: Transaction) => {
        const run = tx.execute.bind(tx);
        tx.execute = (async (...args: Parameters<Transaction['execute']>) => {
            const rows = await run(...args) as unknown as Array<Record<string, unknown>>;
            if (rows[0]?.held !== undefined && rows[0]?.retired === undefined) {
                const places: string[] = [];
                for (const position of [2, 3]) {
                    places.push(await s.sql`SELECT position FROM core.conversation_messages WHERE conversation_id = ${thread.conversationId} AND position = ${position} FOR UPDATE NOWAIT`
                        .then(() => 'free', (error: { code?: string }) => error.code ?? 'other'));
                }
                held.push(places);
            }
            return rows;
        }) as Transaction['execute'];
    };
    await erasePersonRows(s.db, { projectId: w.projectId, tags: [], erasureKeys: [key], pieceKeys: [] },
        async (texts) => texts.map((one) => ({ text: one.text.replace(name, '[REDACTED]'), entries: [], pieceKeys: [] })), undefined, { hold });
    assert.deepEqual(held.find((places) => places[1] === '55P03'), ['55P03', '55P03'], 'the answer and the later turn naming her, both held');
    const after = await s.sql<Array<{ position: number; text: string }>>`SELECT position, text FROM core.conversation_messages WHERE conversation_id = ${thread.conversationId} ORDER BY position`;
    assert.deepEqual(after.map((m) => m.text), ['Who reviewed it?', RETIRED_NOTES.erased, 'Check [REDACTED]'], 'the control: the answer retired, the turn rewritten');
});
