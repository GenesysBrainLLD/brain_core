// A document's change row (documentChanges.ts), on a database made from the delivered DDL: written by the statement each writer already
// runs -- a stage's transition, the third stage's records -- with the document's facts and writing as that statement left its row, one more
// change folded at each; none by a receipt or a job that writes nothing. Each lesson names the change that turns it red. A document is
// received through the route's own statement, each stage claimed and run by its runner on its doubles (testing/stageWorld.ts). Every value
// is invented. Needs a server, as the other suites here (testing/scratchDatabase.ts).

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, hkdfSync, randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { connectDatabase } from '../../../../packages/db/src/index.ts';
import { spacePublicationFor, stageJobOf } from '../ingest/contract.ts';
import { MAX_RECORDS, RECORDS_CALLER } from '../ingest/document/records.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { runStageThree } from '../ingest/document/stageThree.ts';
import { runStageTwo } from '../ingest/document/stageTwo.ts';
import type { MemoryReader } from '../../../../packages/kernel-authorization/src/index.ts';
import { SEARCH_MOST_SPACES } from '../../../../packages/masker-wire/src/index.ts';
import { KEEPS } from '../masker/testing/untold.ts';
import { documents } from '../schema/index.ts';
import { CHANGES_PAGE, CHANGES_WINDOW, NO_TYPES, changeWritten, pageOf, readChanges, sweepTombstones, type ChangeFilters, type ChangeRow } from './documentChanges.ts';
import { CHANGED_COLUMNS, stagedJob, type StageJob } from './documentStages.ts';
import { DELETION_KEPT_MS, purgeProjectStep, purgeSpaceStep } from './deletions.ts';
import { inTransaction, postgresError } from './postgresError.ts';
import { WRITER_PARTS, readWriterLeft, writerOf } from './writerRows.ts';
import { eraseDocument, erasePerson, erasePersonRows, type ClearFormsRewrite } from './storeErasure.ts';
import { TEST_CHANGE_OWNERS, TEST_OWNER_KEY } from './testing/changeOwners.ts';
import { changeOwnersOf } from './changeOwners.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { searchWorld } from './testing/searchWorld.ts';
import { statementLog } from './testing/statementLog.ts';
import { heldWaiters } from './testing/waits.ts';
import {
    AT, LEASE, WAITS, claimed, firstPorts, laterDoubles, laterPorts, receive, stageJob, stageWorld, type LaterDoubles, type Received, type StageWorld,
} from './testing/stageWorld.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const HER = `[PERSON_${'a1'.repeat(8)}]`;
const BO = `[PERSON_${'b2'.repeat(8)}]`;
const PERSONS = [HER, BO];
const MINUTES = `TEST Minutes of the meeting, which ${HER} chaired.\n\nTEST ${BO} kept the record.`;
const AMENDED = `TEST The amended minutes, which ${BO} chaired.`;

const hex = (bytes: number) => randomBytes(bytes).toString('hex');

/** The owner a change row names a subject by, the lessons' owners'. */
const ownerOf = (subject: string): string => TEST_CHANGE_OWNERS({ kind: 'subject', id: subject });

/** A document's change row as a follower's read would see it, its ticket aside. */
async function changeOf(documentId: string) {
    const [row] = await s.sql<Array<{
        version: number; stage: number; change: string; changes: number; type_ids: string[]; type_ids_ever: string[]; owner_kind: string; owner_id: string;
        space_publication: unknown; source: string; speaker: string; host: string | null; version_at: Date; replaces_document: string | null; cluster_id: string;
        replaced_ever: string[]; ticket: string | null;
    }>>`SELECT version, stage, change, changes, type_ids, type_ids_ever, owner_kind, owner_id, space_publication, source, speaker, host, version_at,
            replaces_document, cluster_id, replaced_ever, ticket
        FROM core.document_changes WHERE document_id = ${documentId}`;
    return row === undefined ? null : row;
}

/** What a change row copies of its document's row, read from that row. */
async function factsOf(documentId: string) {
    const [row] = await s.sql<Array<Record<string, unknown>>>`SELECT owner_kind, owner_id, space_publication, source, speaker, host, version_at, replaces_document, cluster_id
        FROM core.documents WHERE document_id = ${documentId}`;
    return row!;
}

/** The fields of a change row a follower is told, beside its facts. */
const told = (row: NonNullable<Awaited<ReturnType<typeof changeOf>>>) => ({
    version: row.version, stage: row.stage, change: row.change, changes: row.changes, typeIds: row.type_ids, typeIdsEver: row.type_ids_ever,
});

/** The facts a change row copies, read off it. */
const facts = (row: NonNullable<Awaited<ReturnType<typeof changeOf>>>) => ({
    owner_kind: row.owner_kind, owner_id: row.owner_id, space_publication: row.space_publication, source: row.source, speaker: row.speaker, host: row.host,
    version_at: row.version_at, replaces_document: row.replaces_document, cluster_id: row.cluster_id,
});

/** The type ids the document's records hold, each once. */
async function recordTypes(documentId: string): Promise<string[]> {
    return (await s.sql<Array<{ type_id: string }>>`SELECT DISTINCT type_id FROM core.memories WHERE document_id = ${documentId} ORDER BY type_id`).map((r) => r.type_id);
}

/** A stage's job written out of its turn, as a claim would hand it: what a stage run before the one before it committed reads. */
async function outOfTurn(w: StageWorld, written: Received, stage: 2 | 3): Promise<StageJob> {
    const { memoryId } = stageJobOf(written.documentId, written.version, stage);
    const jobId = `job_${hex(16)}`;
    const [row] = await s.sql<Array<{ lease_id: string; enqueued_at: Date }>>`INSERT INTO core.ingest_jobs (job_id, project_id, cluster_id, memory_id, actor_kind,
            actor_id, owner_kind, owner_id, idempotency_key_digest, request_fingerprint, project_incarnation_id, state, attempts, available_at, kind, document_id,
            document_version, stage, lease_id, lease_expires_at)
        VALUES (${jobId}, ${w.projectId}, ${w.clusterId}, ${memoryId}, 'subject', ${w.writer}, 'subject', ${w.writer}, ${hex(32)}, ${hex(32)}, ${w.incarnation},
            'running', 1, ${AT}, 'stage', ${written.documentId}, ${written.version}, ${stage}, pg_catalog.gen_random_uuid(), ${LEASE})
        RETURNING lease_id, enqueued_at`;
    return stagedJob({
        jobId, leaseId: row!.lease_id, kind: 'stage', projectId: w.projectId, clusterId: w.clusterId, memoryId, actorKind: 'subject', actorId: w.writer, keyId: null,
        owner: { kind: 'subject' as const, id: w.writer }, projectIncarnationId: w.incarnation, documentId: written.documentId, version: written.version, stage,
        attempt: 1, deferrals: 0, busyDeferrals: 0, leaseExpiresAt: LEASE, enqueuedAt: row!.enqueued_at, receiptTicket: null, project: { incarnationId: w.incarnation }, spaceLive: true,
    }, TEST_CHANGE_OWNERS);
}

// @lesson -- red with the change row taken out of a stage's transition or of the third stage's records (documentStages.ts, transitionToFirst,
// transitionToLater, insertRecords), with its count not moved on, with a fact or the writing not copied from the moved row, or with a new
// version's types ever held replaced by its types now (documentChanges.ts, changeWritten).
test('each stage writes the document\'s change row in the statement that moves its row, one change more each, its facts and writing the row\'s; a receipt, a stage out of its turn and a new version\'s receipt write none', WAITS, async () => {
    const w = await stageWorld(s);
    const sourceDoc = `pdf_${hex(8)}`;
    const written = await receive(s, w, { content: MINUTES, page: { sourceDoc, number: 1 } });
    assert.equal(await changeOf(written.documentId), null, 'a receipt writes none');
    const doubles = laterDoubles(PERSONS);
    assert.deepEqual(await runStageTwo(laterPorts(w, s.db, doubles), await outOfTurn(w, written, 2)), { kind: 'left' });
    assert.equal(await changeOf(written.documentId), null, 'a stage that moved nothing writes none');

    const [one] = await claimed(s, [stageJob(written, 1)]);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, doubles.embed), one!), { kind: 'committed', written: 2 });
    const first = (await changeOf(written.documentId))!;
    assert.deepEqual(told(first), { version: 1, stage: 1, change: 'version', changes: 1, typeIds: [], typeIdsEver: [] });
    assert.deepEqual(facts(first), { ...await factsOf(written.documentId), owner_id: ownerOf(w.writer) }, 'its facts and writing as the transition left the row, its owner derived');
    assert.deepEqual([first.source, first.speaker, first.owner_kind], ['document', 'person', 'subject']);

    const [two] = await claimed(s, [stageJob(written, 2)]);
    assert.deepEqual(await runStageTwo(laterPorts(w, s.db, doubles), two!), { kind: 'committed', written: 1 });
    assert.deepEqual(told((await changeOf(written.documentId))!), { version: 1, stage: 2, change: 'stage', changes: 2, typeIds: [], typeIdsEver: [] });
    const [three] = await claimed(s, [stageJob(written, 3)]);
    assert.deepEqual(await runStageThree(laterPorts(w, s.db, doubles), three!), { kind: 'committed', written: 1 });
    const types = await recordTypes(written.documentId);
    assert.equal(types.length, 1, 'its record of one type');
    assert.deepEqual(told((await changeOf(written.documentId))!), { version: 1, stage: 3, change: 'stage', changes: 3, typeIds: types, typeIdsEver: types });
    assert.deepEqual(await runStageThree(laterPorts(w, s.db, doubles), await outOfTurn(w, written, 3)), { kind: 'done' });
    assert.equal((await changeOf(written.documentId))!.changes, 3, 'a stage that finds its work done writes none');

    const again = await receive(s, w, { content: AMENDED, page: { sourceDoc, number: 1 } });
    assert.equal(again.documentId, written.documentId);
    assert.equal((await changeOf(written.documentId))!.changes, 3, 'a new version\'s receipt writes none');
    const [next] = await claimed(s, [stageJob(again, 1)]);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, doubles.embed), next!), { kind: 'committed', written: 1 });
    assert.deepEqual(told((await changeOf(written.documentId))!), { version: 2, stage: 1, change: 'version', changes: 4, typeIds: [], typeIdsEver: types },
        'the new version holds no record yet, and its types ever held keep the first version\'s');
});

// @lesson -- red with the change row taken out of a third stage's transition where it writes no record (documentStages.ts, transitionToLater).
test('a third stage that writes no record writes the change row in its transition, no type now', WAITS, async () => {
    const w = await stageWorld(s);
    await s.sql`UPDATE core.projects SET record_extraction = false WHERE project_id = ${w.projectId}`;
    const written = await receive(s, w, { content: MINUTES });
    const doubles = laterDoubles(PERSONS);
    const [one] = await claimed(s, [stageJob(written, 1)]);
    await runStageOne(firstPorts(w, s.db, doubles.embed), one!);
    const [two] = await claimed(s, [stageJob(written, 2)]);
    await runStageTwo(laterPorts(w, s.db, doubles), two!);
    const [three] = await claimed(s, [stageJob(written, 3)]);
    assert.deepEqual(await runStageThree(laterPorts(w, s.db, doubles), three!), { kind: 'committed', written: 0, unread: { sections: 1, unread: 1, inPart: 0, failure: null } });
    assert.deepEqual(told((await changeOf(written.documentId))!), { version: 1, stage: 3, change: 'stage', changes: 3, typeIds: [], typeIdsEver: [] });
});

/** A document run through its three stages, its records written. */
async function staged(w: StageWorld, written: Received, doubles = laterDoubles(PERSONS)): Promise<void> {
    const [one] = await claimed(s, [stageJob(written, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, doubles.embed), one!)).kind, 'committed');
    const [two] = await claimed(s, [stageJob(written, 2)]);
    assert.equal((await runStageTwo(laterPorts(w, s.db, doubles), two!)).kind, 'committed');
    const [three] = await claimed(s, [stageJob(written, 3)]);
    assert.equal((await runStageThree(laterPorts(w, s.db, doubles), three!)).kind, 'committed');
}

/** A version's first stage run to its commit, its second claimed and left: no record of its own, the memory it replaces its one way into a view by type. */
async function firstOnly(w: StageWorld, written: Received): Promise<void> {
    const [one] = await claimed(s, [stageJob(written, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, laterDoubles(PERSONS).embed), one!)).kind, 'committed');
    await claimed(s, [stageJob(written, 2)]);
}

/** A masker's rewrite that leaves every text as it was: no text here holds her name in clear. */
const asIs: ClearFormsRewrite = async (texts) => texts.map(({ text }) => ({ text, pieceKeys: [], entries: [] }));

// @lesson -- red with the erasure's change rows taken out (storeErasure.ts, changesErased), or with the documents it rewrote read wider than
// those whose texts it rewrote, a document of another's naming none of hers then written `erased` too.
test('a person\'s erasure writes `erased` on the change row of each document whose texts it rewrote, its records\' types as they stand after it; a document it did not rewrite keeps its row', WAITS, async () => {
    const w = await stageWorld(s);
    const hers = await receive(s, w, { content: MINUTES });
    await staged(w, hers);
    const others = await receive(s, w, { content: AMENDED });
    await staged(w, others);
    const [before, untouched] = [await changeOf(hers.documentId), await changeOf(others.documentId)];
    await erasePersonRows(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, asIs);
    assert.deepEqual(told((await changeOf(hers.documentId))!), { ...told(before!), change: 'erased', changes: 4, typeIds: await recordTypes(hers.documentId) });
    assert.deepEqual(await changeOf(others.documentId), untouched, 'a document that named none of hers');
});

// @lesson -- red with a person's erasure writing its change rows in a statement of their own where it keeps something (storeErasure.ts, erasePersonRows,
// `keep`; upkeep.ts, askUpkeep): one statement more in each of its transactions.
test('a person\'s erasure writes its change rows in the statement that asks its upkeep, which ends its transaction, every rewrite made: no statement more', WAITS, async (t) => {
    const w = await stageWorld(s);
    const hers = await receive(s, w, { content: MINUTES });
    await staged(w, hers);
    const before = (await changeOf(hers.documentId))!;
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const log = await statementLog(url.toString());
    t.after(() => log.close());
    const logged = connectDatabase(log.url, { max: 1 });
    t.after(() => logged.close());
    log.clear();
    await erasePerson(logged.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, asIs);
    const changes = log.statements().filter((text) => text.includes('document_changes'));
    assert.equal(changes.length, 1, `one statement names the change rows:\n${changes.join('\n')}`);
    assert.ok(changes[0]!.includes('upkeep_asks'), 'the upkeep\'s ask, last of its transaction');
    assert.deepEqual(told((await changeOf(hers.documentId))!), { ...told(before), change: 'erased', changes: before.changes + 1, typeIds: await recordTypes(hers.documentId) });
});

// @lesson -- red with the replaced memory's row moved by a replacement, or its types written into the replacing version's row: the replacement
// is one row, the replacing document's (the confine of agents and memory, its fourth point), its types its own records', the read listing the
// replaced memory's to its readers alone (the lesson of its name, below).
test('a replacement: the replacing version\'s change row names the memory it replaces, its types its own records\'; the replaced memory\'s row is not moved', WAITS, async () => {
    const w = await stageWorld(s);
    const replaced = await receive(s, w, { content: MINUTES });
    await staged(w, replaced);
    const types = await recordTypes(replaced.documentId);
    const kept = await changeOf(replaced.documentId);
    const replacing = await receive(s, w, { content: AMENDED, replaces: { document: replaced.documentId, because: 'changed' } });
    const [one] = await claimed(s, [stageJob(replacing, 1)]);
    const doubles = laterDoubles(PERSONS);
    assert.equal((await runStageOne(firstPorts(w, s.db, doubles.embed), one!)).kind, 'committed');
    const first = (await changeOf(replacing.documentId))!;
    assert.ok(types.length > 0, 'the control: the replaced memory holds records');
    assert.deepEqual([first.replaces_document, first.type_ids, first.type_ids_ever], [replaced.documentId, [], []], 'at the commit that makes it visible, no record yet');
    const [two] = await claimed(s, [stageJob(replacing, 2)]);
    await runStageTwo(laterPorts(w, s.db, doubles), two!);
    const [three] = await claimed(s, [stageJob(replacing, 3)]);
    await runStageThree(laterPorts(w, s.db, doubles), three!);
    const own = await recordTypes(replacing.documentId);
    const after = (await changeOf(replacing.documentId))!;
    assert.deepEqual([after.type_ids, after.type_ids_ever], [own, own], 'its own records\' types');
    assert.deepEqual(await changeOf(replaced.documentId), kept, 'the replaced memory\'s row as it was');
});

// @lesson -- red with a change row written again by the transaction that wrote it counted again (documentChanges.ts, changeWritten, the changes
// folded where its ticket stands cleared): a row written three times by one transaction folds one change, whichever writer wrote it again.
test('a change row written again by the transaction that wrote it folds one change, its ticket taken at the commit', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: MINUTES });
    await staged(w, written);
    const before = (await changeOf(written.documentId))!;
    await inTransaction(s.db, async (tx) => {
        for (let n = 0; n < 3; n += 1) {
            const row = tx.$with('moved').as(tx.select(CHANGED_COLUMNS).from(documents)
                .where(and(eq(documents.projectId, w.projectId), eq(documents.documentId, written.documentId))));
            await tx.with(row, changeWritten(tx, row, 'stage', NO_TYPES, { namespace: { kind: 'subject', id: w.writer }, id: ownerOf(w.writer), publication: null }))
                .select({ documentId: row.documentId }).from(row);
        }
    });
    const ticket = await ticketOf(written.documentId);
    assert.deepEqual([ticket.changes, ticket.ticket !== null], [before.changes + 1, true], 'one change more, its ticket taken at the commit');
});

// @lesson -- red with a change row's owner written whatever namespace its document's row names (documentChanges.ts, changeWritten, the owner's
// guard): a writer handed another's owner names the row by it.
test('a change row is never written under an owner its document\'s row does not name: the statement refused, the row as it was', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: MINUTES });
    await staged(w, written);
    const before = await changeOf(written.documentId);
    const write = (namespace: { readonly kind: 'subject'; readonly id: string }) => inTransaction(s.db, async (tx) => {
        const row = tx.$with('moved').as(tx.select(CHANGED_COLUMNS).from(documents).where(and(eq(documents.projectId, w.projectId), eq(documents.documentId, written.documentId))));
        await tx.with(row, changeWritten(tx, row, 'stage', NO_TYPES, { namespace, id: ownerOf(namespace.id), publication: null })).select({ documentId: row.documentId }).from(row);
    });
    await assert.rejects(write({ kind: 'subject', id: w.member }), (error: unknown) => postgresError(error)?.code === '23502', 'another\'s owner: refused');
    assert.deepEqual(await changeOf(written.documentId), before, 'the row as it was');
    await write({ kind: 'subject', id: w.writer });
    assert.equal((await changeOf(written.documentId))!.owner_id, ownerOf(w.writer), 'the control: its own owner written');
});

/** A page of prose in SECTIONS sections, each line a passage of near a thousand characters: its third stage asks for records once a section. */
const SECTIONS = 4;
const LONG = Array.from({ length: 60 }, (_, k) => `TEST Item ${k} of the minutes. ${'The board met and minuted its business. '.repeat(24).trim()}`).join('\n');

/** The records' model double: MAX_RECORDS events a section, each of its own name, on the section's first passage, its calls counted; the others `base`'s. */
function eventsBySection(base: LaterDoubles) {
    const inner = base.model.model;
    const asked = { records: 0 };
    const doubles: LaterDoubles = { ...base, model: { ...base.model, model: { async completeJson(call) {
        if (!call.caller.startsWith(RECORDS_CALLER)) return inner.completeJson(call);
        const n = ++asked.records;
        const passage = Number(/<passage ordinal="(\d+)"/u.exec(call.prompt)?.[1]);
        return { passages: [], records: Array.from({ length: MAX_RECORDS }, (_, k) => ({
            type: 'event', fields: { name: `TEST meeting ${n}.${k}`, date: '2024-03-01', end_date: null, location: null, participants: null, outcome: null },
            participants: [], statement: `TEST The meeting ${n}.${k} was held.`, evidence: '', passage, event: { from: null, to: null, label: null }, attribution: [],
        })) };
    } } } };
    return { doubles, asked };
}

/** A trigger of the lesson's own on the writes of a document's change row, each counted by a sequence: how many times a statement or a stamp wrote it. */
async function changeWrites(t: TestContext, documentId: string): Promise<() => Promise<number>> {
    await s.sql.unsafe(`CREATE SEQUENCE core.lesson_change_writes;
        CREATE FUNCTION core.lesson_change_written() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE n pg_catalog.int8; BEGIN
            IF NEW.document_id = '${documentId}' THEN n := pg_catalog.nextval('core.lesson_change_writes'); END IF; RETURN NULL; END $$;
        CREATE TRIGGER lesson_change_written AFTER INSERT OR UPDATE ON core.document_changes FOR EACH ROW EXECUTE FUNCTION core.lesson_change_written()`);
    t.after(() => s.sql.unsafe(`DROP TRIGGER IF EXISTS lesson_change_written ON core.document_changes; DROP FUNCTION IF EXISTS core.lesson_change_written();
        DROP SEQUENCE IF EXISTS core.lesson_change_writes`));
    return async () => {
        const [counted] = await s.sql<Array<{ value: number; called: boolean }>>`SELECT last_value::int AS value, is_called AS called FROM core.lesson_change_writes`;
        return counted!.called ? counted!.value : 0;
    };
}

/** A logged statement's plan, EXPLAINed with its own parameters as the server logged them: its lines. */
async function planOf(entry: { readonly statement: string; readonly detail: string }): Promise<string[]> {
    const params: Array<string | null> = [];
    for (const m of entry.detail.matchAll(/\$(\d+) = (NULL|'((?:[^']|'')*)')/gu)) params[Number(m[1]) - 1] = m[2] === 'NULL' ? null : m[3]!.replace(/''/gu, '\'');
    return (await s.sql.unsafe<Array<Record<string, string>>>(`EXPLAIN ${entry.statement}`, params as string[])).map((row) => Object.values(row)[0]!);
}

// A third stage of four sections' records, MAX_RECORDS each, past a lot, RECORD_BATCH: its first lot writes the change row from the row the
// transition returned, with the types it reads once, a relation its records' insert shares; its second, its records by the ids the first
// handed back. @lesson -- red with the row written with each lot, the document's row read again, or the catalog read again for the row or a
// record (documentStages.ts, insertRecords; documentChanges.ts, typesNamed): a second write of the row, or a plan that reads them again.
test('a third stage of more records than a lot writes its change row once, with its first lot, from the row its transition returned, and reads its records\' types once; one change folded, every record under its type\'s id', WAITS, async (t) => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: LONG });
    const { doubles, asked } = eventsBySection(laterDoubles([]));
    const [one] = await claimed(s, [stageJob(written, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, doubles.embed), one!)).kind, 'committed');
    const [two] = await claimed(s, [stageJob(written, 2)]);
    assert.equal((await runStageTwo(laterPorts(w, s.db, doubles), two!)).kind, 'committed');
    const before = (await changeOf(written.documentId))!;
    const writes = await changeWrites(t, written.documentId);
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const log = await statementLog(url.toString());
    t.after(() => log.close());
    const logged = connectDatabase(log.url, { max: 1 });
    t.after(() => logged.close());
    const [three] = await claimed(s, [stageJob(written, 3)]);
    log.clear();
    const records = SECTIONS * MAX_RECORDS;
    // More than each call asked for, on no words of its section: kept, and every section told read in part.
    assert.deepEqual(await runStageThree(laterPorts(w, logged.db, doubles), three!), { kind: 'committed', written: records, unread: { sections: SECTIONS, unread: 0, inPart: SECTIONS, failure: null } });
    assert.equal(asked.records, SECTIONS, 'the control: its records asked once a section');
    const [event] = await s.sql<Array<{ type_id: string }>>`SELECT type_id FROM core.record_types WHERE project_id = ${w.projectId} AND type_name = 'event' AND version = 1`;
    const held = await s.sql<Array<{ type_id: string | null; n: number }>>`SELECT type_id, count(*)::int AS n FROM core.memories WHERE document_id = ${written.documentId} GROUP BY type_id`;
    assert.deepEqual(held.map((r) => [r.type_id, r.n]), [[event!.type_id, records]], 'every record under its type\'s id');
    assert.deepEqual(told((await changeOf(written.documentId))!), { ...told(before), stage: 3, changes: before.changes + 1, typeIds: [event!.type_id], typeIdsEver: [event!.type_id] },
        'one change folded, its types its records\'');
    assert.equal(await writes(), 2, 'the row written by one statement, then stamped with its ticket at the commit');
    const lots = log.logged().filter((entry) => /insert into "core"\."memories"/iu.test(entry.statement));
    assert.equal(lots.length, 2, 'its records in two lots');
    const [first, second] = lots as [typeof lots[0], typeof lots[0]];
    assert.deepEqual(log.statements().filter((text) => text.includes('"core"."document_changes"')), [first.statement], 'the change row in its first lot\'s statement alone');
    assert.ok(!/record_types|"documents"/u.test(second.statement), 'its second lot reads neither the catalog nor the document\'s row');
    const plan = await planOf(first);
    assert.deepEqual([plan.filter((line) => / on record_types\b/u.test(line)).length, plan.filter((line) => / on documents\b/u.test(line)).length], [1, 0],
        `its first lot's plan reads the catalog once and the document's row never:\n${plan.join('\n')}`);
});

// @lesson -- red with the tombstone taken out of the statement that deletes a document (storeErasure.ts, documentsDeleted, tombstonesOf), or
// with its facts, version or types not kept as its last change left them; and with a tombstone written for a document never staged.
test('a document\'s deletion at a request turns its change row into its tombstone, one change more, its facts, version and types as they were; a document never staged leaves none', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: MINUTES });
    await staged(w, written);
    const last = (await changeOf(written.documentId))!;
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: written.documentId }), { erased: true });
    const tombstone = (await changeOf(written.documentId))!;
    assert.deepEqual(told(tombstone), { ...told(last), change: 'deleted', changes: 4 });
    assert.deepEqual(facts(tombstone), facts(last), 'read by whoever could read the document');
    const never = await receive(s, w, { content: AMENDED });
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: never.documentId }), { erased: true });
    assert.equal(await changeOf(never.documentId), null, 'a receipt never staged has no change row, and its deletion writes none');
});

// @lesson -- red with the sweep reading a tombstone within its keep, a live change row, or the newest first (documentChanges.ts, sweepTombstones):
// a deletion goes before a cursor that may still need it, or a live document's row goes.
test('the tombstones\' sweep deletes those past their keep on the server\'s clock, the oldest first, a batch at a time; one within its keep and a live row however old kept', WAITS, async () => {
    const w = await stageWorld(s);
    const ids = Array.from({ length: 4 }, () => `doc_${hex(16)}`);
    const [older, old, within, live] = ids as [string, string, string, string];
    for (const [id, change, days] of [[older, 'deleted', 40], [old, 'deleted', 31], [within, 'deleted', 29], [live, 'stage', 60]] as const) {
        await s.sql`INSERT INTO core.document_changes (project_id, cluster_id, document_id, owner_kind, owner_id, version, stage, change, changes, source, speaker, version_at,
            changed_at) VALUES (${w.projectId}, ${w.clusterId}, ${id}, 'subject', ${ownerOf(w.writer)}, 1, 3, ${change}, 4, 'document', 'person', now(), now() - make_interval(days => ${days}::int))`;
    }
    const left = async () => (await s.sql<Array<{ id: string }>>`SELECT document_id AS id FROM core.document_changes WHERE document_id IN ${s.sql(ids)} ORDER BY changed_at`).map((r) => r.id);
    assert.equal(await sweepTombstones(s.db, 1), 1);
    assert.deepEqual(await left(), [live, old, within], 'the oldest first');
    assert.deepEqual([await sweepTombstones(s.db, 10), await sweepTombstones(s.db, 10)], [1, 0]);
    assert.deepEqual(await left(), [live, within], 'a live row however old, and a tombstone within its keep');
});

// @lesson -- red with the writer's part of her change rows taken out, or deleting them all (writerRows.ts, WRITER_PARTS, document_changes;
// documentChanges.ts, writerChangesTaken): a row names her past her erasure, or a member following her Space never learns that her published
// document went; red with her publication's owner or digest kept. And with the shared deletion writing none (storeErasure.ts, deleteSource).
test('a writer\'s erasure: each of her documents\' deletion writes its tombstone; then a part keeps those a member reads for their followers, under an owner drawn at random, and deletes the others: none names her', WAITS, async () => {
    const w = await stageWorld(s);
    const own = await receive(s, w, { content: MINUTES });
    await staged(w, own);
    const published = await receive(s, w, { content: AMENDED, publish: true });
    await staged(w, published);
    const another = await receive(s, w, { content: `TEST The minutes amended again, which ${BO} chaired.`, publish: true });
    await staged(w, another);
    const third = await receive(s, w, { content: `TEST The minutes amended a third time, which ${HER} chaired.`, publish: true });
    await staged(w, third);
    const keptOnes = [published, another, third];
    const digestOf = (row: NonNullable<Awaited<ReturnType<typeof changeOf>>>) => (row.space_publication as { readonly sourceDigest: string }).sourceDigest;
    const was = await Promise.all(keptOnes.map(async (d) => digestOf((await changeOf(d.documentId))!)));
    const cursor = (await followed(subjectReader(w.member), w.projectId, [w.clusterId])).ticket;
    const writer = writerOf(w.projectId, { kind: 'subject', id: w.writer }, TEST_CHANGE_OWNERS);
    const afterPart = new Map<string, Array<string | null>>();
    for (let part = await readWriterLeft(s.db, writer); part !== null; part = await readWriterLeft(s.db, writer)) {
        await inTransaction(s.db, (tx) => WRITER_PARTS[part!]!.take(tx, writer, AT.getTime(), 100));
        afterPart.set(part, [(await changeOf(own.documentId))?.change ?? null, (await changeOf(published.documentId))?.change ?? null]);
    }
    assert.deepEqual([...afterPart].slice(0, 2), [['documents', ['deleted', 'deleted']], ['document_changes', [null, 'deleted']]], 'her tombstones, then the published one\'s alone');
    const learnt = (from: number) => followed(subjectReader(w.member), w.projectId, [w.clusterId], {}, from).then((f) => f.delivered.map((c) => [c.documentId, c.change]));
    const gone = keptOnes.map((d) => [d.documentId, 'deleted']).sort(([a], [b]) => (a! < b! ? -1 : 1));
    const sorted = (told: string[][]) => [...told].sort(([a], [b]) => (a! < b! ? -1 : 1));
    assert.deepEqual(sorted(await learnt(cursor)), gone, 'the member, from its cursor');
    assert.deepEqual(sorted(await learnt(0)), gone, 'and from the start');
    // Each kept one's owner and digest drawn for it alone: compared with her owner and its digest before, with each other's, and with each other.
    const kept = await Promise.all(keptOnes.map(async (d) => (await changeOf(d.documentId))!));
    const owners = kept.map((row) => row.owner_id);
    const digests = kept.map(digestOf);
    assert.deepEqual(kept.map((row) => (row.space_publication as { readonly ownerId: string }).ownerId), owners, 'its publication\'s owner its own');
    assert.ok(owners.every((owner) => owner !== w.writer && owner !== ownerOf(w.writer)), 'none hers');
    assert.ok(digests.every((digest, i) => digest !== was[i]), 'none its digest before');
    assert.equal(new Set([...owners, ...digests]).size, 2 * keptOnes.length, 'an owner and a digest drawn for each, her deletions not tied together');
    const [{ n }] = await s.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.document_changes c WHERE c.project_id = ${w.projectId}
        AND pg_catalog.strpos(pg_catalog.to_jsonb(c)::text, ${w.writer}) > 0`;
    assert.equal(n, 0, 'no change row names her');
});

// @lesson -- red with a change row naming its owner by her subject, in its row or its copy of her publication (documentChanges.ts, changeWritten;
// documentStages.ts, the stage's owner), with a reader read by her subject (readChanges, changeReaderOf), or with her erasure taking her rows by
// it (writerRows.ts, ownedChanges): an identity provider's subject can be a name, in any script.
test('a change row names a person by the owner the core derives, never by her subject, in any script: its row, its copy of her publication and its tombstone; her own read, a member\'s and her erasure reach them', WAITS, async () => {
    const w = await stageWorld(s);
    const names = ['TEST Rina Velluto', 'TEST 田中花子', 'TEST أمينة هادئ', 'TEST Алина Мирова'];
    const naming = async () => (await s.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.document_changes c, pg_catalog.unnest(${names}::pg_catalog.text[]) AS x(name)
        WHERE c.project_id = ${w.projectId} AND pg_catalog.strpos(pg_catalog.to_jsonb(c)::text, x.name) > 0`)[0]!.n;
    const written: Received[] = [];
    for (const name of names) {
        await searchWorld(s).member(w.projectId, w.clusterId, name);
        const one = await receive(s, w, { content: MINUTES, subject: name, publish: true });
        await staged(w, one);
        written.push(one);
    }
    for (const [i, one] of written.entries()) {
        const row = (await changeOf(one.documentId))!;
        const publication = row.space_publication as { readonly ownerId: string; readonly sourceDigest: string };
        const [document] = await s.sql<Array<{ digest: string }>>`SELECT space_publication->>'sourceDigest' AS digest FROM core.documents WHERE document_id = ${one.documentId}`;
        const copy = spacePublicationFor({ projectId: w.projectId, clusterId: w.clusterId }, { kind: 'subject', id: ownerOf(names[i]!) }, one.documentId)!;
        assert.deepEqual([row.owner_id, publication.ownerId, publication.sourceDigest], [ownerOf(names[i]!), ownerOf(names[i]!), copy.sourceDigest], names[i]);
        assert.notEqual(publication.sourceDigest, document!.digest, 'a digest of the derived owner, not the document\'s of her subject');
    }
    assert.equal(await naming(), 0, 'no row names her, in its row or its publication');
    const own = async (name: string) => (await followed(subjectReader(name), w.projectId, [w.clusterId], { writers: ['mine'] })).delivered.map((c) => [c.documentId, c.change, c.mine]);
    const theirs = async () => (await followed(subjectReader(w.member), w.projectId, [w.clusterId])).delivered.map((c) => c.documentId).sort();
    const all = written.map((one) => one.documentId).sort();
    for (const [i, name] of names.entries()) assert.deepEqual(await own(name), [[written[i]!.documentId, 'stage', true]], `${name}'s own, by the owner derived of her`);
    assert.deepEqual(await theirs(), all, 'a member, who reads what each published');
    for (const one of written) assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: one.documentId }), { erased: true });
    assert.equal(await naming(), 0, 'nor any tombstone');
    for (const [i, name] of names.entries()) assert.deepEqual(await own(name), [[written[i]!.documentId, 'deleted', true]], `${name}'s tombstone, hers still`);
    assert.deepEqual(await theirs(), all, 'and the member\'s');
    const her = writerOf(w.projectId, { kind: 'subject', id: names[1]! }, TEST_CHANGE_OWNERS);
    for (let part = await readWriterLeft(s.db, her); part !== null; part = await readWriterLeft(s.db, her)) {
        await inTransaction(s.db, (tx) => WRITER_PARTS[part!]!.take(tx, her, AT.getTime(), 100));
    }
    assert.deepEqual(await own(names[1]!), [], 'her erasure took her tombstone by the owner derived of her');
    assert.deepEqual(await theirs(), all, 'kept for the member under an owner drawn for it');
    assert.equal((await s.sql`SELECT 1 FROM core.document_changes WHERE owner_id = ${ownerOf(names[1]!)}`).length, 0);
    const another = changeOwnersOf(Buffer.from('TEST another owner key of 32 by', 'utf8'));
    assert.deepEqual([changeOwnersOf(TEST_OWNER_KEY)({ kind: 'subject', id: names[0]! }), another({ kind: 'subject', id: names[0]! }) === ownerOf(names[0]!)],
        [ownerOf(names[0]!), false], 'the same under its key, in every process; another under another');
    // Its derivation written out: an HMAC-SHA256 of the subject under the key HKDF-SHA256 derives of the owner key with its own label, never the
    // owner key itself, which another use reading it would share.
    const derived = Buffer.from(hkdfSync('sha256', TEST_OWNER_KEY, Buffer.alloc(0), 'gb/1/change-owner', 32));
    assert.deepEqual([ownerOf(names[0]!), ownerOf(names[0]!) === createHmac('sha256', TEST_OWNER_KEY).update(names[0]!, 'utf8').digest('hex')],
        [createHmac('sha256', derived).update(names[0]!, 'utf8').digest('hex'), false], 'under the derived key, not the owner key');
    const app = { kind: 'app' as const, id: `app_${'a'.repeat(24)}` };
    assert.deepEqual([TEST_CHANGE_OWNERS(app), TEST_CHANGE_OWNERS({ kind: 'app_end_user', id: `${app.id}/eu_${'b'.repeat(24)}` })],
        [app.id, `${app.id}/eu_${'b'.repeat(24)}`], 'an app\'s id and an end user\'s as the core minted them');
});

// @lesson -- red with a writer's part of her change rows reading a live one as left (writerRows.ts, document_changes; documentChanges.ts,
// writerTombstones): it would name itself left and take nothing, turn after turn, while a document of hers lives.
test('her live change row is none of her tombstones\' part: left once its document is deleted, not before', WAITS, async () => {
    const w = await stageWorld(s);
    const hers = await receive(s, w, { content: MINUTES });
    await staged(w, hers);
    const her = writerOf(w.projectId, { kind: 'subject', id: w.writer }, TEST_CHANGE_OWNERS);
    const left = async () => (await s.db.execute<{ left: boolean }>(sql`SELECT ${WRITER_PARTS.document_changes!.left(s.db, her)} AS left`))[0]!.left;
    assert.equal(await left(), false, 'her live row, none of the part\'s');
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: hers.documentId }), { erased: true });
    assert.equal(await left(), true, 'her tombstone, the part\'s');
});

/** The live change rows of the project that stand for no document: what no deletion leaves, nor a writer's erasure would take. */
const standingAlone = async (projectId: string) => (await s.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.document_changes c WHERE c.project_id = ${projectId}
    AND c.change <> 'deleted' AND NOT EXISTS (SELECT 1 FROM core.documents d WHERE d.project_id = c.project_id AND d.document_id = c.document_id)`)[0]!.n;

// @lesson -- red with a Space's step of its documents writing tombstones (deletions.ts, spaceStep), or leaving each one's change row standing
// (storeErasure.ts, documentsDeleted; documentChanges.ts, changesGone): a row of a document gone, which her erasure does not take as hers; and
// red with the tombstones of those deleted before it left to its row's cascade (deletions.ts, SPACE_ROWS, document_changes).
test('a Space\'s deletion writes no tombstone: each document goes with its change row in its step, the tombstones of those deleted before it in a step of their own, none left', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: MINUTES });
    await staged(w, written);
    const before = await receive(s, w, { content: AMENDED });
    await staged(w, before);
    await eraseDocument(s.db, { projectId: w.projectId, documentId: before.documentId });
    await s.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
    const due = Date.now() + DELETION_KEPT_MS + 1_000;
    const taken: string[] = [];
    for (let step = await purgeSpaceStep(s.db, due, 100, KEEPS); step !== null; step = await purgeSpaceStep(s.db, due, 100, KEEPS)) {
        taken.push(step.deleted);
        if (step.deleted === 'documents') assert.equal(await changeOf(written.documentId), null, 'its change row gone with it, no tombstone');
        assert.equal(await standingAlone(w.projectId), 0, `no live row of a document gone, after ${step.deleted}`);
    }
    assert.ok(taken.includes('document_changes'), 'the tombstone of the one deleted before, a step of its own');
    assert.equal(await changeOf(before.documentId), null);
});

// @lesson -- red with a project's purge writing tombstones as its Spaces' steps take their documents (deletions.ts, purgeProjectStep, spaceStep),
// or leaving their change rows standing: a project's deletion leaves no row, as a Space's.
test('a project\'s deletion writes no tombstone: each document goes with its change row, the tombstones of those deleted before it after them, none left', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: MINUTES });
    await staged(w, written);
    const before = await receive(s, w, { content: AMENDED });
    await staged(w, before);
    await eraseDocument(s.db, { projectId: w.projectId, documentId: before.documentId });
    await s.sql`UPDATE core.projects SET deleted_at = now() WHERE project_id = ${w.projectId}`;
    const due = Date.now() + DELETION_KEPT_MS + 1_000;
    const taken: string[] = [];
    for (let step = await purgeProjectStep(s.db, due, 100); step !== null; step = await purgeProjectStep(s.db, due, 100)) {
        taken.push(step.deleted);
        if (step.deleted === 'documents') assert.equal(await changeOf(written.documentId), null, 'its change row gone with it, no tombstone');
        assert.equal(await standingAlone(w.projectId), 0, `no live row of a document gone, after ${step.deleted}`);
    }
    assert.ok(taken.includes('documents') && taken.includes('document_changes') && taken.at(-1) === 'projects', JSON.stringify(taken));
    assert.equal(await changeOf(before.documentId), null);
});

/** The ticket of a document's change row, and how many changes it folded. */
async function ticketOf(documentId: string): Promise<{ ticket: number | null; changes: number }> {
    const [row] = await s.sql<Array<{ ticket: string | null; changes: number }>>`SELECT ticket, changes FROM core.document_changes WHERE document_id = ${documentId}`;
    return { ticket: row!.ticket === null ? null : Number(row!.ticket), changes: row!.changes };
}

/** A change written as its writers write one, on a connection of its own: its ticket cleared, one change more, in an open transaction. */
async function changedIn(conn: postgres.ReservedSql, documentId: string): Promise<void> {
    await conn`UPDATE core.document_changes SET change = 'stage', changes = changes + 1, ticket = NULL WHERE document_id = ${documentId}`;
}

// @lesson -- red with the ticket's triggers taken out (deferred-triggers.json, document_changes_ticketed_insert and _update), or with the ticket
// taken in the statement that writes the row, before its commit and under no lock (core.change_ticketed): the change written first and
// committed last takes the lower ticket, and a follower whose cursor passed the other's never meets it.
test('a change row takes its ticket at its commit, under its project\'s lock: the change written first and committed last takes the later ticket, and a follower reading past the first commit meets the second', WAITS, async () => {
    const w = await stageWorld(s);
    const a = await receive(s, w, { content: MINUTES });
    await staged(w, a);
    const b = await receive(s, w, { content: AMENDED });
    await staged(w, b);
    const before = Math.max((await ticketOf(a.documentId)).ticket!, (await ticketOf(b.documentId)).ticket!);
    const [first, second] = [await s.sql.reserve(), await s.sql.reserve()];
    try {
        await first`BEGIN`;
        await changedIn(first, a.documentId);
        await second`BEGIN`;
        await changedIn(second, b.documentId);
        assert.equal((await first<Array<{ ticket: string | null }>>`SELECT ticket FROM core.document_changes WHERE document_id = ${a.documentId}`)[0]!.ticket, null,
            'no ticket before its commit');
        await second`COMMIT`;
        const read = await s.sql<Array<{ document_id: string; ticket: string }>>`SELECT document_id, ticket FROM core.document_changes
            WHERE project_id = ${w.projectId} AND ticket > ${before} ORDER BY ticket`;
        assert.deepEqual(read.map((r) => r.document_id), [b.documentId], 'a follower between the commits: the one committed');
        await first`COMMIT`;
        const [ta, tb] = [(await ticketOf(a.documentId)).ticket!, (await ticketOf(b.documentId)).ticket!];
        assert.ok(tb > before && ta > tb, `the tickets follow the commits: ${tb} then ${ta}`);
        const past = await s.sql<Array<{ document_id: string }>>`SELECT document_id FROM core.document_changes WHERE project_id = ${w.projectId} AND ticket > ${read[0]!.ticket}`;
        assert.deepEqual(past.map((r) => r.document_id), [a.documentId], 'past the cursor the follower moved to, the change committed after it');
    } finally {
        first.release();
        second.release();
    }
});

// @lesson -- red with the ticket taken under no lock (core.change_ticketed): two commits of one project take their tickets in one order and finish
// in the other, and a follower that read the later ticket first never meets the earlier. A session holding the project's key holds the commit.
test('a change row\'s commit takes its ticket under its project\'s lock, the vocabulary\'s key: while another session holds it, the commit waits, its row unticketed, and takes its ticket once it is let go', WAITS, async () => {
    const w = await stageWorld(s);
    const a = await receive(s, w, { content: MINUTES });
    await staged(w, a);
    const before = (await ticketOf(a.documentId)).ticket!;
    const key = s.sql`pg_catalog.hashtextextended(pg_catalog.json_build_array('vocabulary', ${w.projectId}::text)::text, 0)`;
    const [holder, writer] = [await s.sql.reserve(), await s.sql.reserve()];
    try {
        await holder`SELECT pg_catalog.pg_advisory_lock(${key})`;
        await writer`BEGIN`;
        await changedIn(writer, a.documentId);
        const committed = writer`COMMIT`.execute();
        // The commit waits on its project's lock: a lock of the advisory kind asked and not yet held, on this database.
        for (let waited = 0; ; waited += 1) {
            const n = (await heldWaiters(s.sql, s.name)).filter((w) => w.locktype === 'advisory').length;
            if (n === 1) break;
            assert.ok(waited < 500, 'the commit never waited on its project\'s lock');
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
        assert.equal((await ticketOf(a.documentId)).ticket, before, 'no ticket while it waits: its change not yet committed');
        await holder`SELECT pg_catalog.pg_advisory_unlock(${key})`;
        await committed;
        assert.ok((await ticketOf(a.documentId)).ticket! > before, 'its ticket taken once the lock was let go');
    } finally {
        holder.release();
        writer.release();
    }
});

// @lesson -- red with the ticket taken before the commit (core.change_ticketed): under eight writers committing one project's changes at once, a
// follower polling past its cursor misses a document's last change, committed under a ticket below one it already passed.
test('under eight writers committing one project\'s changes at once, a follower polling by ticket ends on every document\'s last change, each delivered once at its ticket', { timeout: 120_000 }, async () => {
    const w = await stageWorld(s);
    const documents: string[] = [];
    for (let i = 0; i < 8; i += 1) {
        const written = await receive(s, w, { content: `TEST Note ${i} of the meeting, which ${HER} chaired.` });
        await staged(w, written);
        documents.push(written.documentId);
    }
    const start = Math.max(...await Promise.all(documents.map(async (d) => (await ticketOf(d)).ticket!)));
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const client = postgres(url.toString(), { max: documents.length + 1, onnotice: () => {} });
    const writers = await Promise.all(documents.map(() => client.reserve()));
    let writing = true;
    const seen = new Map<string, number>();
    let cursor = start;
    const follower = (async () => {
        for (let last = false; !last;) {
            last = !writing;
            const rows = await client<Array<{ document_id: string; ticket: string; changes: number }>>`SELECT document_id, ticket, changes FROM core.document_changes
                WHERE project_id = ${w.projectId} AND ticket > ${cursor} ORDER BY ticket`;
            for (const r of rows) {
                seen.set(r.document_id, r.changes);
                cursor = Number(r.ticket);
            }
        }
    })();
    try {
        await Promise.all(writers.map(async (conn, i) => {
            for (let n = 0; n < 40; n += 1) {
                await conn`BEGIN`;
                await changedIn(conn, documents[i]!);
                await conn`COMMIT`;
            }
        }));
    } finally {
        writing = false;
        for (const conn of writers) conn.release();
    }
    await follower;
    await client.end({ timeout: 5 });
    for (const d of documents) assert.equal(seen.get(d), (await ticketOf(d)).changes, 'the follower ends on its last change');
});

/** A subject's reader, in its own namespace. */
const subjectReader = (subject: string): MemoryReader => ({ kind: 'subject', subject });

/** Every change a follower reads from `from`, the start where none is given, to the head, page by page as its cursor moves: the documents, in their order, the pages and its cursor's ticket. */
async function followed(reader: MemoryReader, projectId: string, clusterIds: readonly string[], filters: ChangeFilters = {}, from = 0) {
    const delivered: ChangeRow[] = [];
    let after = from;
    for (let pages = 1; ; pages += 1) {
        const page = pageOf(await readChanges(s.db, { reader, scope: { projectId, clusterIds }, filters, after, owners: TEST_CHANGE_OWNERS }), after);
        delivered.push(...page.items);
        after = page.ticket;
        if (page.head) return { delivered, pages, ticket: after };
        assert.ok(pages < 100, 'a follower reaches the head');
    }
}

// @lesson -- red with the read rule taken out of the read or applied with the window's Spaces alone (documentChanges.ts, readChanges): a
// member reads another's unpublished document's changes; red with a tombstone read as a deleted row, which its reader never meets.
test('a follower learns every change it may read, whoever wrote it, a tombstone among them, and none it may not: another\'s unpublished document, another Space\'s', WAITS, async () => {
    const w = await stageWorld(s);
    await searchWorld(s).space(w.projectId, 'other');
    const own = await receive(s, w, { content: MINUTES });
    await staged(w, own);
    const published = await receive(s, w, { content: AMENDED, publish: true });
    await staged(w, published);
    const writer = await followed(subjectReader(w.writer), w.projectId, [w.clusterId]);
    assert.deepEqual(writer.delivered.map((c) => [c.documentId, c.change, c.mine]), [[own.documentId, 'stage', true], [published.documentId, 'stage', true]], 'its writer reads both, its own');
    const member = await followed(subjectReader(w.member), w.projectId, [w.clusterId]);
    assert.deepEqual(member.delivered.map((c) => [c.documentId, c.mine]), [[published.documentId, false]], 'a member reads the published one alone');
    assert.deepEqual((await followed(subjectReader(w.member), w.projectId, ['other'])).delivered, [], 'another Space, nothing');
    await eraseDocument(s.db, { projectId: w.projectId, documentId: published.documentId });
    const after = await followed(subjectReader(w.member), w.projectId, [w.clusterId]);
    assert.deepEqual(after.delivered.map((c) => [c.documentId, c.change]), [[published.documentId, 'deleted']], 'its tombstone, as the member could read it');
});

/** `n` change rows of the Space `spaceId`, written in one transaction so that their tickets follow their order: those `matches` names the reader's own, the others another's unpublished. */
async function changesWritten(w: StageWorld, spaceOf: string | ((i: number) => string), n: number, matches: (i: number) => boolean): Promise<string[]> {
    const ids = Array.from({ length: n }, (_, i) => `doc_${hex(16)}`);
    await s.sql.begin(async (q) => {
        for (const [i, id] of ids.entries()) {
            await q`INSERT INTO core.document_changes (project_id, cluster_id, document_id, owner_kind, owner_id, version, stage, change, changes, source, speaker, version_at)
                VALUES (${w.projectId}, ${typeof spaceOf === 'string' ? spaceOf : spaceOf(i)}, ${id}, 'subject', ${ownerOf(matches(i) ? w.writer : w.member)}, 1, 3, 'stage', 3,
                    'document', 'person', now())`;
        }
    });
    return ids.filter((_, i) => matches(i));
}

// @lesson -- red with the cursor moved past the last change examined where more than a page matched, or to the last match where fewer did
// (documentChanges.ts, pageOf), or with the window not bounded a Space at a time before its merge (readChanges): a match at a window's edge
// skipped or delivered twice.
test('every match delivered once at every edge of the window: none, one past it, a page ending on it, a page and one inside it, a page and one past it, two pages and a half, all of it', { timeout: 300_000 }, async () => {
    const w = await stageWorld(s);
    const W = CHANGES_WINDOW;
    const cases: Array<[string, number, (i: number) => boolean, number]> = [
        ['none', W + 1, () => false, 2],
        ['one at the window\'s next', W + 1, (i) => i === W, 2],
        ['a page ending at the window\'s last', W + 1, (i) => i >= W - CHANGES_PAGE && i < W, 2],
        ['a page and one inside', W + 1, (i) => i < CHANGES_PAGE + 1, 2],
        ['a page and one, the last past it', W + 1, (i) => (i >= W - CHANGES_PAGE && i < W) || i === W, 2],
        ['two pages and a half', W + 1, (i) => i % 8 === 0, 3],
        ['all', W + 1, () => true, 21],
    ];
    for (const [name, n, matches, pages] of cases) {
        const spaceId = `edge-${hex(4)}`;
        await searchWorld(s).space(w.projectId, spaceId);
        const expected = await changesWritten(w, spaceId, n, matches);
        const got = await followed(subjectReader(w.writer), w.projectId, [spaceId]);
        assert.deepEqual(got.delivered.map((c) => c.documentId), expected, `${name}: each once, in order`);
        assert.equal(got.pages, pages, `${name}: its pages`);
    }
});

// A follower of as many Spaces as a read takes, SEARCH_MOST_SPACES, the last of them holding the matches at each edge of the windows: a window's last
// change, the next window's first, the second's last and the last of all, among the others' matches. @lesson -- red with a Space's window left out of
// the merge (documentChanges.ts, readChanges, each Space's window): the last Space's matches never delivered.
test('a follower of fifty Spaces is told of the last one\'s matches at every edge of the window, each once, in order, among the others\'', { timeout: 300_000 }, async () => {
    const w = await stageWorld(s);
    const spaces = Array.from({ length: SEARCH_MOST_SPACES }, (_, i) => `fifty-${i}-${hex(4)}`);
    for (const spaceId of spaces) await searchWorld(s).space(w.projectId, spaceId);
    const W = CHANGES_WINDOW;
    const edges = new Set([W - 1, W, 2 * W - 1, 2 * W]);
    const last = spaces[spaces.length - 1]!;
    const expected = await changesWritten(w, (i) => (edges.has(i) ? last : spaces[i % (spaces.length - 1)]!), 2 * W + 1, (i) => edges.has(i) || i % 97 === 0);
    const got = await followed(subjectReader(w.writer), w.projectId, spaces);
    assert.deepEqual(got.delivered.map((c) => c.documentId), expected, 'each once, in order, the last Space\'s at the edges among them');
});

// @lesson -- red with the filters taken out of the read (documentChanges.ts, readChanges; readRule.ts, readRuleConditions), or `typeIds` matched
// against the types a document's records hold now: a withdrawn type's follower never learns that its record went.
test('a follower narrowed by type is told of a document whose records ever held one, its tombstone among them and a new version that holds none yet; by writer, of its own; an unknown type, nothing', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: MINUTES });
    await staged(w, written);
    const [type] = await recordTypes(written.documentId);
    await eraseDocument(s.db, { projectId: w.projectId, documentId: written.documentId });
    // A document whose new version holds no record yet: its types now none, those it ever held its first version's, which its follower is told.
    const sourceDoc = `pdf_${hex(8)}`;
    const paged = await receive(s, w, { content: MINUTES, page: { sourceDoc, number: 1 } });
    await staged(w, paged);
    const again = await receive(s, w, { content: AMENDED, page: { sourceDoc, number: 1 } });
    const [next] = await claimed(s, [stageJob(again, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, laterDoubles(PERSONS).embed), next!)).kind, 'committed');
    assert.deepEqual([(await changeOf(paged.documentId))!.type_ids, (await changeOf(paged.documentId))!.type_ids_ever], [[], [type]]);
    const read = (filters: ChangeFilters) => followed(subjectReader(w.writer), w.projectId, [w.clusterId], filters).then((f) => f.delivered.map((c) => [c.documentId, c.change]));
    assert.deepEqual(await read({ typeIds: [type!] }), [[written.documentId, 'deleted'], [paged.documentId, 'version']]);
    assert.deepEqual(await read({ typeIds: [`typ_${'0'.repeat(24)}`] }), []);
    assert.deepEqual(await read({ writers: ['mine'] }), [[written.documentId, 'deleted'], [paged.documentId, 'version']]);
    assert.deepEqual(await read({ writers: [`app_${'0'.repeat(24)}`] }), []);
    assert.deepEqual(await read({ source: 'said' }), []);
});

type PlanNode = {
    readonly 'Node Type': string; readonly 'Parent Relationship'?: string; readonly 'CTE Name'?: string; readonly 'Actual Rows'?: number;
    readonly 'Actual Loops'?: number; readonly Plans?: readonly PlanNode[];
};

// @lesson -- red with the type filter left to the join with the memory a change replaces (documentChanges.ts, readChanges, the window's own
// condition by type): a follower by type has the rule's every condition read on each change of the window before its types drop any, its read
// some times slower. The plan is the server's, of the very statement the read sends, its text and its parameters taken from the driver.
test('a read by type drops the window\'s changes that never held its types before their join with the memory they replace', WAITS, async () => {
    const w = await stageWorld(s);
    const spaceId = `typed-${hex(4)}`;
    await searchWorld(s).space(w.projectId, spaceId);
    await changesWritten(w, spaceId, 300, () => true);
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const sent: Array<{ text: string; params: unknown[] }> = [];
    const client = postgres(url.toString(), { max: 1, onnotice: () => {}, debug: (_connection, text, params) => { sent.push({ text, params: [...params] }); } });
    try {
        const window = await readChanges(drizzle(client), { reader: subjectReader(w.writer), scope: { projectId: w.projectId, clusterIds: [spaceId] },
            filters: { typeIds: [`typ_${'9'.repeat(24)}`] }, after: 0, owners: TEST_CHANGE_OWNERS });
        assert.deepEqual([window.rows.length, window.examined], [0, 300], 'the control: none matches, every change examined');
    } finally {
        await client.end({ timeout: 5 });
    }
    const read = sent.find((statement) => statement.text.trim().startsWith('WITH win AS MATERIALIZED'))!;
    const [{ 'QUERY PLAN': [root] }] = await s.sql.unsafe(`EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF, FORMAT JSON) ${read.text}`, read.params as never[]) as unknown as
        Array<{ 'QUERY PLAN': [{ Plan: PlanNode }] }>;
    // The rows of the window each join reads on its outer side, over its loops.
    const joined: number[] = [];
    const walk = (node: PlanNode) => {
        if (/Join|Nested Loop/.test(node['Node Type'])) {
            for (const child of node.Plans ?? []) if (child['Parent Relationship'] === 'Outer' && child['CTE Name'] === 'win') joined.push((child['Actual Rows'] ?? 0) * (child['Actual Loops'] ?? 1));
        }
        for (const child of node.Plans ?? []) walk(child);
    };
    walk(root.Plan);
    assert.deepEqual(joined, [0], 'no change of the window reaches the join');
});

// @lesson -- red with the replaced memory named, or its types listed or matched, to every reader (documentChanges.ts, readChanges, the replaced
// memory's rule), or with its types neither listed nor matched: a member who reads a published replacement learns of the unpublished memory it
// replaces, which she may not read; or its writer, who reads it, is not told the types of the units its replacement touches (the confine, 4).
test('a replacement names the memory it replaces, and lists and matches that memory\'s types, only to a reader who may read that memory', WAITS, async () => {
    const w = await stageWorld(s);
    const replaced = await receive(s, w, { content: MINUTES });
    await staged(w, replaced);
    const types = await recordTypes(replaced.documentId);
    assert.ok(types.length > 0, 'the control: the replaced memory holds records');
    const replacing = await receive(s, w, { content: AMENDED, publish: true, replaces: { document: replaced.documentId, because: 'changed' } });
    const [one] = await claimed(s, [stageJob(replacing, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, laterDoubles(PERSONS).embed), one!)).kind, 'committed');
    const of = async (subject: string, filters: ChangeFilters = {}) => (await followed(subjectReader(subject), w.projectId, [w.clusterId], filters)).delivered
        .filter((c) => c.documentId === replacing.documentId).map((c) => [c.replaces, c.typeIds]);
    assert.deepEqual(await of(w.writer), [[replaced.documentId, types]], 'its writer, who reads it, at its first stage: no record of its own yet');
    assert.deepEqual(await of(w.writer, { typeIds: types }), [[replaced.documentId, types]], 'and by those types');
    assert.deepEqual(await of(w.member), [[null, []]], 'a member, who reads the replacement alone');
    assert.deepEqual(await of(w.member, { typeIds: types }), [], 'and not by those types');
});

// @lesson -- red with a deletion that dissolves a replacement leaving the replacing row unmoved (storeErasure.ts, bindingsTaken, bindingsSettled;
// documentChanges.ts, unlinkedChanges), or with a read by type matching no memory the row replaced before (readChanges, replaced_ever): a follower by
// writer, by source or by the replaced memory's types never learns, from its cursor, that the link went; red with a replaced memory named through its tombstone.
test('a replacement dissolved by its replaced memory\'s deletion moves the replacing row once, its link cleared: each view that held it learns it from its cursor -- the whole, by writer, by source, by that memory\'s types --, and one that may not read that memory is shown none of it', WAITS, async () => {
    const w = await stageWorld(s);
    const replaced = await receive(s, w, { content: MINUTES, publish: true, subject: w.member, source: 'document' });
    await staged(w, replaced);
    const types = await recordTypes(replaced.documentId);
    assert.ok(types.length > 0, 'the control: the replaced memory holds records');
    const replacing = await receive(s, w, { content: AMENDED, replaces: { document: replaced.documentId, because: 'changed' }, source: 'said' });
    await firstOnly(w, replacing);
    const views: ReadonlyArray<readonly [string, ChangeFilters]> = [['whole', {}], ['by writer', { writers: ['mine'] }], ['by source', { source: 'said' }], ['by type', { typeIds: types }]];
    const of = (delivered: readonly ChangeRow[]) => delivered.filter((c) => c.documentId === replacing.documentId).map((c) => [c.replaces, c.typeIds]);
    const cursors = new Map<string, number>();
    for (const [name, filters] of views) {
        const read = await followed(subjectReader(w.writer), w.projectId, [w.clusterId], filters);
        assert.deepEqual(of(read.delivered), [[replaced.documentId, types]], `the control, ${name}: named while it stands`);
        cursors.set(name, read.ticket);
    }
    const was = (await changeOf(replacing.documentId))!;
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: replaced.documentId }), { erased: true });
    const moved = (await changeOf(replacing.documentId))!;
    assert.deepEqual([moved.replaces_document, moved.changes, Number(moved.ticket) > Number(was.ticket), moved.replaced_ever], [null, was.changes + 1, true, [replaced.documentId]],
        'its row moved once, its link cleared, the memory kept among those it replaced');
    for (const [name, filters] of views) {
        const read = await followed(subjectReader(w.writer), w.projectId, [w.clusterId], filters, cursors.get(name)!);
        assert.deepEqual(of(read.delivered), [[null, []]], `${name}, from its cursor: the link gone, no type of the memory listed`);
    }
    // A private target: the writer's own memory, replaced by her published one, which a member reads and the memory not.
    const hers = await receive(s, w, { content: MINUTES });
    await staged(w, hers);
    const herTypes = await recordTypes(hers.documentId);
    const shown = await receive(s, w, { content: AMENDED, publish: true, replaces: { document: hers.documentId, because: 'changed' } });
    await firstOnly(w, shown);
    const member = async (filters: ChangeFilters, from: number) => (await followed(subjectReader(w.member), w.projectId, [w.clusterId], filters, from));
    const [whole, typed] = [await member({}, 0), await member({ typeIds: herTypes }, 0)];
    const theReplacing = (read: { readonly delivered: readonly ChangeRow[] }) => read.delivered.filter((c) => c.documentId === shown.documentId).map((c) => [c.replaces, c.typeIds]);
    assert.deepEqual([theReplacing(whole), theReplacing(typed)], [[[null, []]], []], 'the control: the member reads the replacement alone, and by that memory\'s types not it');
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: hers.documentId }), { erased: true });
    assert.deepEqual((await member({}, whole.ticket)).delivered.map((c) => [c.documentId, c.replaces, c.typeIds]), [[shown.documentId, null, []]], 'its row moved, nothing of the memory shown');
    assert.deepEqual(theReplacing(await member({ typeIds: herTypes }, typed.ticket)), [], 'and by that memory\'s types, still not it');
});

// The state a replacing version's first stage leaves where it commits past its replaced memory's deletion and that deletion's settling: its change row
// still naming the memory, a tombstone now. @lesson -- red with a tombstone joined as the memory a row replaces (documentChanges.ts, readChanges,
// `replaced`): its follower is told the row replaces a memory that is gone, with its types.
test('a change row left naming a memory deleted since is read naming none and listing no type of it, whole and by its types', WAITS, async () => {
    const w = await stageWorld(s);
    const replaced = await receive(s, w, { content: MINUTES, publish: true, subject: w.member });
    await staged(w, replaced);
    const types = await recordTypes(replaced.documentId);
    const replacing = await receive(s, w, { content: AMENDED, replaces: { document: replaced.documentId, because: 'changed' } });
    await firstOnly(w, replacing);
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: replaced.documentId }), { erased: true });
    await s.sql`UPDATE core.document_changes SET replaces_document = ${replaced.documentId} WHERE document_id = ${replacing.documentId}`;
    assert.deepEqual([(await changeOf(replaced.documentId))!.change, types.length > 0], ['deleted', true], 'the control: the memory a tombstone, of types');
    const of = (delivered: readonly ChangeRow[]) => delivered.filter((c) => c.documentId === replacing.documentId).map((c) => [c.replaces, c.typeIds]);
    for (const filters of [{}, { typeIds: types }]) {
        assert.deepEqual(of((await followed(subjectReader(w.writer), w.projectId, [w.clusterId], filters)).delivered), [[null, []]], JSON.stringify(filters));
    }
});

// @lesson -- red with a read by type matching no memory the row replaced before (documentChanges.ts, readChanges, replaced_ever): a follower that held
// a replacement through its memory's types never learns that a new version of it replaces that memory no more.
test('a new version that replaces its memory no more reaches, from its cursor, a follower that held its replacement through that memory\'s types; still one row a replacement', WAITS, async () => {
    const w = await stageWorld(s);
    const replaced = await receive(s, w, { content: MINUTES, publish: true, subject: w.member });
    await staged(w, replaced);
    const types = await recordTypes(replaced.documentId);
    const memoryId = `1${hex(15)}${hex(8)}`.slice(0, 32);
    const replacing = await receive(s, w, { content: AMENDED, memoryId, replaces: { document: replaced.documentId, because: 'changed' } });
    await firstOnly(w, replacing);
    const held = await followed(subjectReader(w.writer), w.projectId, [w.clusterId], { typeIds: types });
    assert.deepEqual(held.delivered.filter((c) => c.documentId === replacing.documentId).map((c) => [c.replaces, c.typeIds]), [[replaced.documentId, types]], 'the control');
    assert.equal((await s.sql`SELECT 1 FROM core.document_changes WHERE document_id = ${replaced.documentId}`).length, 1, 'the replaced memory\'s row its own alone');
    const again = await receive(s, w, { content: `TEST A version that replaces nothing, which ${BO} wrote.`, memoryId });
    assert.equal(again.documentId, replacing.documentId);
    await firstOnly(w, again);
    const read = await followed(subjectReader(w.writer), w.projectId, [w.clusterId], { typeIds: types }, held.ticket);
    assert.deepEqual(read.delivered.map((c) => [c.documentId, c.version, c.replaces, c.typeIds]), [[replacing.documentId, 2, null, []]], 'its new version, the link gone');
});
