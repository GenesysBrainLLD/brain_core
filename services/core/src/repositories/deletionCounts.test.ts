// What each deletion of a project's texts counts on its project's row of the queue (core.identity_steps.deletions), which a check of the names
// kept past their Spaces goes by (erasureMaterial.ts, checkKept): a turn's and a conversation's that take no fact, a writer's parts, the steps
// of a Space's purge before its last, a first stage that replaces a version or ends a page, the pages a first stage leaves and the horizon's,
// an app renamed, by the name its row held once taken, and an erasure's rewriting of an administrator's text: each where it takes a key of the
// texts or changes an administrator's, as it takes it, in a statement it makes anyway, asking no step, so that it costs the statements and
// round trips of one taking none, its project's row taken after every other row it takes; none where it takes no key, nor a project's own
// deletion; and the check then lets go a name only what it took held. On the stages' world (testing/stageWorld.ts), every value invented.
// Needs a server.

import { after, before, test } from 'node:test';
import { heldWaitsReach } from './testing/waits.ts';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { connectDatabase, type Database } from '../../../../packages/db/src/index.ts';
import type { TextInPlace } from '../../../../packages/masker-wire/src/index.ts';
import { keptBy, keptRow } from '../masker/testing/untold.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { INGEST_JOB_ATTEMPTS } from '../schema/index.ts';
import { HELD_PAGE_HORIZON_MS } from '../worker/ingestWorker.ts';
import { updateApp } from './apps.ts';
import { deleteConversation, deleteMessage } from './chatDeletions.ts';
import { DELETION_KEPT_MS, purgeDeletedSpace, purgeProjectStep, purgeSpaceStep } from './deletions.ts';
import { VERSION_INCOMPLETE, endHeldPastHorizon, finishFirstStage, recoverStages, waitFirstStage } from './documentStages.ts';
import { checkKept, type KeepNames } from './erasureMaterial.ts';
import { claimIngestJobsCounting } from './ingestJobs.ts';
import { NOTHING_FOUND, erasePersonRows } from './storeErasure.ts';
import { apiKeyWorld } from './testing/apiKeyWorld.ts';
import { TEST_CHANGE_OWNERS } from './testing/changeOwners.ts';
import { sessionProof } from './testing/classesWorld.ts';
import { held, soon } from './testing/held.ts';
import { heldRelay } from './testing/heldRelay.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { AT, claimed, embedder, firstPorts, laterDoubles, markOf, receive, stageJob, stageWorld, threadOf, throughStages, type StageWorld } from './testing/stageWorld.ts';
import { statementLog } from './testing/statementLog.ts';
import { WRITER_PARTS, writerOf } from './writerRows.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const WAITS = { timeout: 120_000 };
const hex = (bytes: number): string => randomBytes(bytes).toString('hex');

/** A key of a name in clear, invented: `ek1_` and the hex of its seed, 64 digits. */
const keyOf = (seed: string): string => `ek1_${Buffer.from(seed.padEnd(32, '.')).toString('hex')}`;

/** The project's row of the queue: the deletions of its texts counted, its steps asked, and its deletion's ask. */
async function rowOf(projectId: string): Promise<{ readonly deletions: number; readonly requested: number; readonly deletionAsk: number | null }> {
    const [row] = await s.sql<Array<{ deletions: string; requested: string; deletion_ask: string | null }>>`SELECT deletions::text, requested::text, deletion_ask::text
        FROM core.identity_steps WHERE project_id = ${projectId}`;
    return { deletions: Number(row!.deletions), requested: Number(row!.requested), deletionAsk: row!.deletion_ask === null ? null : Number(row!.deletion_ask) };
}

/** A name of the project kept past its Space, checked as of the deletions counted so far: as a purge's keeping leaves one (erasureMaterial.ts, takeSpaceValues). */
async function keptName(projectId: string): Promise<string> {
    const id = hex(8);
    await s.sql`INSERT INTO core.identity_steps (project_id, available_at) VALUES (${projectId}, now()) ON CONFLICT (project_id) DO NOTHING`;
    await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${projectId}, ${id}, 'name', 'PERSON', ${id.repeat(4)})`;
    await s.sql`INSERT INTO core.entity_canonicals (project_id, entity_id, sealed, checked)
        SELECT ${projectId}, ${id}, ${Buffer.from(keptRow(id), 'base64url')}, i.deletions FROM core.identity_steps i WHERE i.project_id = ${projectId}`;
    await s.sql`UPDATE core.identity_steps SET kept_checked = deletions WHERE project_id = ${projectId}`;
    return id;
}

/** The masker's keeping where no text of the project holds a key of a name: none kept. */
const KEEPS_NONE: KeepNames = keptBy(() => ({ identities: [] }));

/** The project's check of the names it keeps, as the deletions' runner makes it where one is owed, the masker finding none held: whether `id` is still kept. */
async function stillKept(projectId: string, id: string): Promise<boolean> {
    const [owed] = await s.sql<Array<{ owed: boolean; deletions: string }>>`SELECT kept_owed AS owed, deletions::text FROM core.identity_steps WHERE project_id = ${projectId}`;
    if (owed!.owed) while ((await checkKept(s.db, KEEPS_NONE, { projectId, deletions: owed!.deletions, attempts: 0 })).checked > 0);
    const [row] = await s.sql<Array<{ sealed: boolean }>>`SELECT sealed IS NOT NULL AS sealed FROM core.entity_canonicals WHERE project_id = ${projectId} AND entity_id = ${id}`;
    return row!.sealed;
}

/**
 * What `deleting` did to its project's row: the deletions it counted and the steps it asked, a name kept before it then checked; `deleting` handed
 * the row as it stood before.
 */
async function counted(w: StageWorld, deleting: () => Promise<unknown>): Promise<{ readonly counted: number; readonly asked: number; readonly kept: boolean }> {
    const id = await keptName(w.projectId);
    const before = await rowOf(w.projectId);
    await deleting();
    const after = await rowOf(w.projectId);
    assert.equal(after.deletionAsk, before.deletionAsk, 'no deletion\'s step asked');
    return { counted: after.deletions - before.deletions, asked: after.requested - before.requested, kept: await stillKept(w.projectId, id) };
}

/** Counted once, no step asked, the name kept before it let go at the check. */
const ONCE = { counted: 1, asked: 0, kept: false };
/** Counted none, no step asked, the name kept before it still kept: no check owed. */
const NONE = { counted: 0, asked: 0, kept: true };

// @lesson -- red with a chat's deletion that takes no fact counting none (chatDeletions.ts, upkeepAsked's `keyed`; stepAsks.ts, batchAdded's `counted`):
// a name only its turn, its answer or an answer its walk retired held a key of stays kept after it; and red with one counted where none held a key,
// a check owed for nothing.
test('a turn\'s and a conversation\'s deletion that take no fact count a deletion of their project\'s texts where a row they took or an answer they retired held a key, and none where none did', WAITS, async () => {
    const w = await stageWorld(s);
    const owner = { kind: 'subject' as const, id: w.writer };
    const turn = async (row: Record<string, unknown>, answerRow: Record<string, unknown> = {}) => {
        const familyId = `0${hex(16).slice(1)}`;
        const { conversationId, namespaces } = await threadOf(s, w, owner, [{ text: 'TEST Who signed the lease?', familyId, row, answer: 'TEST The tenant.', answerRow }]);
        return { conversationId, familyId, ns: namespaces[0]! };
    };
    const deletion = (t: { readonly conversationId: string; readonly familyId: string }) => ({
        projectId: w.projectId, spaceId: w.clusterId, conversationId: t.conversationId, message: t.familyId, at: AT, audited: null,
    });
    const keyedTurn = await turn({ erasure_keys: [keyOf('turn')] });
    assert.deepEqual(await counted(w, () => deleteMessage(s.db, deletion(keyedTurn))), ONCE, 'a turn holding a key');
    const unkeyed = await turn({});
    assert.deepEqual(await counted(w, () => deleteMessage(s.db, deletion(unkeyed))), NONE, 'no row holding a key');
    // An unkeyed turn whose write an answer of another thread rests on, that answer holding a key: the walk retires it.
    const resting = await turn({});
    await threadOf(s, w, owner, [{ text: 'TEST And then?', answer: 'TEST It rests on the turn.', answerRow: { source_writes: [resting.ns], erasure_keys: [keyOf('resting')] } }]);
    assert.deepEqual(await counted(w, () => deleteMessage(s.db, deletion(resting))), ONCE, 'an answer its walk retired holding a key');
    const conversation = await turn({}, { erasure_keys: [keyOf('conversation')] });
    assert.deepEqual(await counted(w, () => deleteConversation(s.db, deletion(conversation))), ONCE, 'a conversation whose answer held a key');
    const quiet = await turn({});
    assert.deepEqual(await counted(w, () => deleteConversation(s.db, deletion(quiet))), NONE, 'a conversation of no key');
});

// Red with a turn's deletion counted by its walk alone (chatDeletions.ts, deleteMessage's `keyed`): its thread alone in its project, the statement
// takes the turn's row and then deletes its answer before the walk's lock comes to the answer's row, which that lock then skips as gone. Another
// thread met first at the turn's place has the walk lock every row before the answer goes, so that among several threads this order comes by chance.
test('a turn\'s deletion counts the key its answer held, read off the row it deletes, where its walk holds no row with one: its thread alone in its project, its turn of no key, its answer deleted before the walk\'s lock comes to it', WAITS, async () => {
    const w = await stageWorld(s);
    const familyId = `0${hex(16).slice(1)}`;
    const { conversationId } = await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: 'TEST Who signed the lease?', familyId, row: {}, answer: 'TEST The tenant.',
        answerRow: { piece_keys: [`ec1_${'a1'.repeat(32)}`] } }]);
    let deleted: unknown;
    assert.deepEqual(await counted(w, async () => {
        deleted = await deleteMessage(s.db, { projectId: w.projectId, spaceId: w.clusterId, conversationId, message: familyId, at: AT, audited: null });
    }), ONCE, 'its answer holding a piece\'s key');
    assert.deepEqual(deleted, { deleted: true, facts: 0, retired: 0 }, 'the control: no fact taken and no answer retired');
});

/** A record of no document in `w`'s Space, its owner the writer `ownerId`, holding `keys`, and the write it names. */
async function recordOf(w: StageWorld, ownerId: string, keys: readonly string[]): Promise<void> {
    const ns = hex(8);
    const memoryId = hex(16);
    await s.sql`INSERT INTO core.tier3_namespaces ${s.sql({ project_id: w.projectId, cluster_id: w.clusterId, ns, owner_kind: 'family', memory_id: memoryId, masked_by: 'TEST masker' })}`;
    await s.sql`INSERT INTO core.memories (project_id, cluster_id, memory_id, owner_kind, owner_id, memory_type, content, tier3_ns, erasure_keys)
        VALUES (${w.projectId}, ${w.clusterId}, ${memoryId}, 'subject', ${ownerId}, 'person', 'TEST A record of no document.', ${ns}, ${keys as string[]})`;
}

/** A writer's part `part` of `w`'s writer, in a transaction of its own on `db`. */
const take = async (w: StageWorld, part: string, db: Database = s.db) => db.transaction((tx) => WRITER_PARTS[part]!.take(tx, writerOf(w.projectId, { kind: 'subject', id: w.writer },
    TEST_CHANGE_OWNERS), AT.getTime(), 100));

/** A conversation of `w`'s writer whose turn went, its answer left alone, holding a key where `keyed`, as a lot that cut a thread between them leaves it. */
async function answerAlone(w: StageWorld, keyed: boolean): Promise<void> {
    const { conversationId } = await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: 'TEST Who signed?', answer: 'TEST The tenant.',
        answerRow: keyed ? { erasure_keys: [keyOf('answer')] } : {} }]);
    await s.sql`DELETE FROM core.conversation_messages WHERE project_id = ${w.projectId} AND conversation_id = ${conversationId} AND role = 'turn'`;
}

// @lesson -- red with a writer's part counted among no deletion of its project's texts (writerRows.ts, the parts' `keyed`: takeMessages' retirement's and
// its statement's, the records' walk): a person's erasure by her account, or an end user's purge, put off between its parts leaves a name only her rows
// held kept; and red with a part that took no key counted, or with one counted twice, by its statement and by its retirement.
test('a writer\'s parts -- her records of no document, her jobs, her conversations, her turns in another\'s thread -- each count a deletion of their project\'s texts where they take a key, and none where they take none', WAITS, async () => {
    for (const keyed of [true, false]) {
        const w = await stageWorld(s);
        const outcome = keyed ? ONCE : NONE;
        await recordOf(w, w.writer, keyed ? [keyOf('record')] : []);
        assert.deepEqual(await counted(w, () => take(w, 'memories')), outcome, `her records, ${keyed ? '' : 'none '}keyed`);
        await receive(s, w, { content: 'TEST A page of the lease, held.', ...(keyed ? { erasureKeys: [keyOf('page')] } : {}),
            page: { sourceDoc: `pdf_${hex(8)}`, number: 1, version: hex(16), pages: '1-2' } });
        assert.deepEqual(await counted(w, () => take(w, 'ingest_jobs')), outcome, `her jobs, a page's request ${keyed ? '' : 'not '}keyed`);
        await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: 'TEST Hers.', row: keyed ? { erasure_keys: [keyOf('hers')] } : {}, answer: 'TEST Noted.' }]);
        assert.deepEqual(await counted(w, () => take(w, 'conversations')), outcome, `her conversation, ${keyed ? '' : 'none '}keyed`);
        // A lot of her conversation that holds no turn names no write: no retirement follows the statement that deletes it.
        await answerAlone(w, keyed);
        assert.deepEqual(await counted(w, () => take(w, 'conversations')), outcome, `her conversation's lot of no turn, its answer ${keyed ? '' : 'not '}keyed`);
        await threadOf(s, w, { kind: 'subject', id: w.member }, [{ text: 'TEST Hers, in another\'s thread.', by: w.writer, row: keyed ? { erasure_keys: [keyOf('sent')] } : {} }]);
        assert.deepEqual(await counted(w, () => take(w, 'conversation_messages')), outcome, `her turns in another's thread, ${keyed ? '' : 'none '}keyed`);
    }
});

/** A document of `w`'s Space through its first stage, its passages holding `keys`, as a profile that leaves names in clear writes them. */
async function stagedWith(w: StageWorld, keys: readonly string[]) {
    const written = await receive(s, w, { content: `TEST The lease of the depot, ${hex(4)}.` });
    await throughStages(s, w, written, 2, laterDoubles([]));
    await s.sql`UPDATE core.passages SET erasure_keys = ${keys as string[]} WHERE project_id = ${w.projectId} AND document_id = ${written.documentId}`;
    await s.sql`DELETE FROM core.ingest_jobs WHERE project_id = ${w.projectId} AND state = 'queued'`;
    return written;
}

// @lesson -- red with a Space's purge counting at its last step alone (deletions.ts, spaceStep: batchLast's and namedPurged's `counted`): a purge put off
// for good after its documents, its records, its threads or its pages went leaves a name only they held kept; red with a step that took no key counted;
// and red with a project's own deletion counted, whose canonicals go with it.
test('a Space\'s purge counts a deletion of its project\'s texts at each step that takes a key of them, its documents\', its records\', its threads\' and its pages\', and none where it takes none or the project goes', WAITS, async () => {
    const due = AT.getTime() + DELETION_KEPT_MS + 1_000;
    const step = async (w: StageWorld, deleted: string) => {
        const done = await purgeSpaceStep(s.db, due, 100, KEEPS_NONE);
        assert.deepEqual([done?.spaceId, done?.deleted], [w.clusterId, deleted], 'the control: the step of the Space marked');
    };
    for (const keyed of [true, false]) {
        const w = await stageWorld(s);
        const outcome = keyed ? ONCE : NONE;
        // A document through its first stage, its passage keyed or not, and one of a version never completed, its held page's request keyed or not.
        await stagedWith(w, keyed ? [keyOf('passage')] : []);
        await heldPage(w, keyed);
        await recordOf(w, w.writer, keyed ? [keyOf('record')] : []);
        await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: 'TEST Who signed?', row: keyed ? { erasure_keys: [keyOf('thread')] } : {} }]);
        await s.sql`UPDATE core.clusters SET deleted_at = ${AT} WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
        for (const document of ['one', 'the other']) assert.deepEqual(await counted(w, () => step(w, 'documents')), outcome, `its documents, ${document}, ${keyed ? '' : 'none '}keyed`);
        assert.deepEqual(await counted(w, () => step(w, 'memories')), outcome, `its record of no document, ${keyed ? '' : 'none '}keyed`);
        assert.deepEqual(await counted(w, () => step(w, 'conversation_messages')), outcome, `its thread, ${keyed ? '' : 'none '}keyed`);
        // A page held in the Space once its documents went, as a page in flight writes one: its request ended by the step of the jobs.
        await s.sql`UPDATE core.clusters SET deleted_at = NULL WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
        const page = await receive(s, w, { content: 'TEST A page in flight.', ...(keyed ? { erasureKeys: [keyOf('page')] } : {}),
            page: { sourceDoc: `pdf_${hex(8)}`, number: 1, version: hex(16), pages: '1-2' } });
        await s.sql`UPDATE core.clusters SET deleted_at = ${AT} WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
        await s.sql`DELETE FROM core.documents WHERE project_id = ${w.projectId} AND document_id = ${page.documentId}`;
        assert.deepEqual(await counted(w, () => step(w, 'ingest_jobs')), outcome, `its held page, ${keyed ? '' : 'not '}keyed`);
        assert.deepEqual(await purgeDeletedSpace(s.db, due, 100, KEEPS_NONE), { projectId: w.projectId, spaceId: w.clusterId }, 'the control: the rest of it purged');
    }
    // A project marked deleted: its Space's steps keep no name, count none and add none to the day's batch, its document's, its record's nor its thread's,
    // the project's canonicals going with it.
    const w = await stageWorld(s);
    await stagedWith(w, [keyOf('project')]);
    await recordOf(w, w.writer, [keyOf('project record')]);
    await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: 'TEST [PERSON_0d0d0d0d0d0d0d0d] signed.',
        row: { tags: ['[PERSON_0d0d0d0d0d0d0d0d]'], erasure_keys: [keyOf('project thread')] } }]);
    await s.sql`UPDATE core.projects SET deleted_at = ${AT} WHERE project_id = ${w.projectId}`;
    const id = await keptName(w.projectId);
    const before = await rowOf(w.projectId);
    const steps: string[] = [];
    while (!steps.includes('conversation_messages')) steps.push((await purgeProjectStep(s.db, due, 100))!.deleted);
    assert.deepEqual(steps.slice(0, 2), ['documents', 'memories'], 'the control: its Space\'s document, then its record');
    const [batch] = await s.sql<Array<{ rows: number }>>`SELECT count(*)::int AS rows FROM core.retiring_identities WHERE project_id = ${w.projectId}`;
    assert.deepEqual([(await rowOf(w.projectId)).deletions - before.deletions, batch!.rows, await stillKept(w.projectId, id)], [0, 0, true], 'a project\'s deletion counts none');
});

// @lesson -- red with a first stage counted among no deletion of its project's texts (documentStages.ts, enqueueNext's `counted`; stageOne.ts): a
// version that leaves out the passage that keyed a name, or a page it ends taking none whose request did, leaves that name kept; and red with one
// counted where the version before held no key and it ended no keyed page.
test('a document\'s new version counts a deletion of its project\'s texts where a passage of the version it replaces held a key, or a page it ends held one, and none where none did', WAITS, async () => {
    const again = async (w: StageWorld, first: { readonly memoryId: string }) => {
        const second = await receive(s, w, { content: `TEST The lease of the depot, renewed ${hex(4)}.`, memoryId: first.memoryId });
        const [one] = await claimed(s, [stageJob(second, 1)]);
        assert.equal((await runStageOne(firstPorts(w, s.db, embedder()), one!)).kind, 'committed', 'the control: the new version committed');
    };
    // Its own ask counted, as every first stage's (stepAsks.ts, askedStepOf).
    const asking = (outcome: typeof ONCE) => ({ ...outcome, asked: 1 });
    for (const [what, keys, outcome] of [['a passage', [keyOf('passage')], ONCE], ['none', [], NONE]] as const) {
        const w = await stageWorld(s);
        const first = await stagedWith(w, keys);
        assert.deepEqual(await counted(w, () => again(w, first)), asking(outcome), `the version before holding a key in ${what}`);
    }
    // Two pages, the first masked before an erasure the project's mark moved for: sent alone, the stage takes the second and ends the first, refused; sent
    // whole, it takes neither, asks no stage after it, and ends both.
    for (const whole of [false, true]) for (const keyed of [true, false]) {
        const w = await stageWorld(s);
        const page = { sourceDoc: `pdf_${hex(8)}`, ...(whole ? { version: hex(16), pages: '1-2' } : {}) };
        const one = await receive(s, w, { content: 'TEST Page one, masked before.', page: { ...page, number: 1 }, ...(keyed ? { erasureKeys: [keyOf('erased')] } : {}) });
        await s.sql`UPDATE core.erasure_marks SET mark = mark + 1 WHERE project_id = ${w.projectId}`;
        const two = await receive(s, w, { content: 'TEST Page two, masked after.', page: { ...page, number: 2 }, mark: await markOf(s, w) });
        const jobs = await claimed(s, [...(whole ? [] : [stageJob(one, 1)]), stageJob(two, 1)]);
        const outcome = await counted(w, async () => {
            assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), jobs.at(-1)!), whole ? { kind: 'refused', outcome: { reason: 'masked_before_an_erasure' } }
                : { kind: 'committed', written: 1, pagesRefused: 1 }, `the control: ${whole ? 'neither page taken' : 'its second page taken, its first refused'}`);
        });
        assert.deepEqual(outcome, whole ? (keyed ? ONCE : NONE) : asking(keyed ? ONCE : NONE), `${whole ? 'an edition' : 'a page'} it ends ${keyed ? '' : 'not '}keyed`);
    }
});

/** A page of a version of two pages, the other never sent, received at `at`: held for a stage that never comes, its request holding a key where `keyed`. */
const heldPage = (w: StageWorld, keyed: boolean, at: Date = AT) => receive(s, w, { content: 'TEST Page one of two.', at, ...(keyed ? { erasureKeys: [keyOf('held')] } : {}),
    page: { sourceDoc: `pdf_${hex(8)}`, number: 1, version: hex(16), pages: '1-2' } });

/** A page sent alone, a version of its own, its first stage claimed: what the stage's end leaves. */
async function claimedAlone(w: StageWorld, keyed: boolean) {
    const written = await receive(s, w, { content: 'TEST The note of the depot.', ...(keyed ? { erasureKeys: [keyOf('alone')] } : {}) });
    const [stage] = await claimed(s, [stageJob(written, 1)]);
    return stage!;
}

const STOPPED = { failure: 'ModelCallStopped', code: 'tenant_offboarded' } as const;

// @lesson -- red with the pages a first stage leaves, or the horizon ends, counted among no deletion of their project's texts (documentStages.ts,
// finishFirstStage, waitFirstStage, recoverStages, endHeldOf, finishStagePages: textsCounted): a name only a held page's request keyed stays kept once the
// page ends without its rows; and red with a page of no key counted.
test('a page that ends without its rows -- its first stage ended, put past its horizon or taken back for good, its version never completed, or all it holds refused -- counts a deletion of its project\'s texts where its request held a key, and none where it held none', WAITS, async () => {
    for (const keyed of [true, false]) {
        const outcome = keyed ? ONCE : NONE;
        const how = keyed ? 'keyed' : 'not keyed';
        const ended = await stageWorld(s);
        const stage = await claimedAlone(ended, keyed);
        assert.deepEqual(await counted(ended, async () => assert.equal(await finishFirstStage(s.db, stage, { state: 'failed', outcome: STOPPED }, AT), true)), outcome,
            `its first stage ended, ${how}`);
        const waited = await stageWorld(s);
        const waiting = await claimedAlone(waited, keyed);
        const wait = { at: AT, waitMs: 0, horizonMs: 0, pastHorizon: STOPPED };
        // Put back to wait, its pages stay held for it, and nothing is counted; past its horizon, they end with it.
        assert.deepEqual(await counted(waited, async () => assert.equal(await waitFirstStage(s.db, waiting, wait, async () => 'queued'), 'queued')), NONE,
            `its first stage put back to wait, ${how}`);
        assert.deepEqual(await counted(waited, async () => assert.equal(await waitFirstStage(s.db, waiting, wait, async () => 'failed'), 'failed')), outcome,
            `its first stage put past its horizon, ${how}`);
        const recovered = await stageWorld(s);
        const written = await receive(s, recovered, { content: 'TEST The note of the yard.', ...(keyed ? { erasureKeys: [keyOf('recovered')] } : {}) });
        assert.deepEqual(await counted(recovered, async () => {
            for (let attempt = 1; attempt <= INGEST_JOB_ATTEMPTS; attempt++) {
                const at = new Date(AT.getTime() + (attempt - 1) * 10_000);
                const ends = new Date(at.getTime() + 5_000);
                assert.deepEqual((await claimIngestJobsCounting(s.db, at, 10, ends)).jobs.map((job) => job.jobId), [stageJob(written, 1)]);
                await recoverStages(s.db, ends, 10);
            }
        }), outcome, `its first stage taken back on its last attempt, ${how}`);
        const horizon = await stageWorld(s);
        const at = new Date(AT.getTime() - (keyed ? 20 : 40) * HELD_PAGE_HORIZON_MS);
        await heldPage(horizon, keyed, at);
        assert.deepEqual(await counted(horizon, () => endHeldPastHorizon(s.db, new Date(at.getTime() + HELD_PAGE_HORIZON_MS + 1), HELD_PAGE_HORIZON_MS, 100)), outcome,
            `its version never completed, past its horizon, ${how}`);
        const refused = await stageWorld(s);
        const erased = await receive(s, refused, { content: 'TEST The note, masked before.', ...(keyed ? { erasureKeys: [keyOf('refused')] } : {}) });
        await s.sql`UPDATE core.erasure_marks SET mark = mark + 1 WHERE project_id = ${refused.projectId}`;
        assert.deepEqual(await counted(refused, async () => {
            const [one] = await claimed(s, [stageJob(erased, 1)]);
            assert.equal((await runStageOne(firstPorts(refused, s.db, embedder()), one!)).kind, 'refused', 'the control: the version took no page');
        }), outcome, `all its pages refused, ${how}`);
    }
    // Two pages of a version never completed, one request keyed and the other not: the end counts once.
    const two = await stageWorld(s);
    const at = new Date(AT.getTime() - 60 * HELD_PAGE_HORIZON_MS);
    const version = { sourceDoc: `pdf_${hex(8)}`, version: hex(16), pages: '1-3' };
    for (const [number, keyed] of [[1, true], [2, false]] as const) {
        await receive(s, two, { content: `TEST Page ${number} of three.`, at, ...(keyed ? { erasureKeys: [keyOf('one of two')] } : {}), page: { ...version, number } });
    }
    assert.deepEqual(await counted(two, async () => {
        assert.equal((await endHeldPastHorizon(s.db, new Date(at.getTime() + HELD_PAGE_HORIZON_MS + 1), HELD_PAGE_HORIZON_MS, 100)).found, 1, 'the control: its document found');
    }), ONCE, 'two pages, one keyed');
});

// @lesson -- red with an app's rename counted among no deletion of its project's texts (apps.ts, updateApp's `renamed`): a name only its old name held in
// clear stays kept, the core reading no key of it; and red with an update that leaves the name as it was counted.
test('an app renamed counts a deletion of its project\'s texts in the statement that renames it; one given its own name again, or its limits alone, counts none', WAITS, async () => {
    const w = await stageWorld(s);
    const admin = `TEST-admin-${w.projectId}`;
    await apiKeyWorld(s).admin(w.projectId, admin, w.owner);
    const appId = await apiKeyWorld(s).app(w.projectId);
    const update = async (patch: Parameters<typeof updateApp>[5]) => {
        const done = await updateApp(s.db, await sessionProof(s, admin, 'admin', Date.now()), w.projectId, appId, null, patch);
        assert.notEqual(done.updated, null, 'the control: updated');
    };
    assert.deepEqual(await counted(w, () => update({ name: 'TEST The ledger of Zelvian Corvaux' })), ONCE, 'renamed');
    assert.deepEqual(await counted(w, () => update({ name: 'TEST The ledger of Zelvian Corvaux' })), NONE, 'its own name again');
    assert.deepEqual(await counted(w, () => update({ limits: { requestsPerMinute: 60 } })), NONE, 'its limits alone');
});

/** Resolves once a backend of the scratch database waits on a lock; fails at once where `pending` settles before (waits.ts, heldWaitsReach). */
const waitedOnLock = (t: { readonly signal: AbortSignal }, pending: Promise<unknown>): Promise<void> => heldWaitsReach(t, s.sql, s.name, 1, 'the work', pending);

// @lesson -- red with a rename counting the name it replaced as its statement's snapshot read it (apps.ts, updateApp's `held`): one If-Match * that waits
// for another's commit takes that one's name out of the app uncounted, no check of the kept names owed; and one that writes that name again is counted.
test('two renames of one app at once, If-Match *: the one that waited counts as it replaces the name the other committed, once where it takes it out and none where it writes it again', WAITS, async (t) => {
    const w = await stageWorld(s);
    const admin = `TEST-admin-${w.projectId}`;
    await apiKeyWorld(s).admin(w.projectId, admin, w.owner);
    const appId = await apiKeyWorld(s).app(w.projectId);
    const rename = async (name: string) => updateApp(s.db, await sessionProof(s, admin, 'admin', Date.now()), w.projectId, appId, null, { name });
    await rename('TEST The ledger of Yarrow');
    // Another rename holds the app's row, uncommitted; this one, asked meanwhile, waits for it and writes the row it commits.
    const raced = (committed: string, renamed: string) => counted(w, async () => {
        const letGo = await held(t, s.sql, (q) => q`UPDATE core.apps SET name = ${committed}, revision = revision + 1 WHERE app_id = ${appId}`);
        const pending = rename(renamed);
        await waitedOnLock(t, pending);
        await letGo();
        assert.notEqual((await pending).updated, null, 'the control: updated');
    });
    assert.deepEqual(await raced('TEST The ledger of Nerissa Valcourt', 'TEST The ledger of Yarrow'), ONCE, 'the name the other committed taken out');
    assert.deepEqual(await raced('TEST The ledger of Quillon', 'TEST The ledger of Quillon'), NONE, 'the name the other committed written again');
});

// The cost a rename declares (packages/surface/src/operations/administration.ts, updateApp's x-gb-round-trips): its one statement takes its project's
// row of the identity steps, last, held to its commit, so that it waits behind a transaction that holds that row; an update that renames nothing takes none.
test('a rename waits behind a transaction that holds its project\'s row of the identity steps, as a check of the names kept holds it; an update of its limits alone does not', WAITS, async (t) => {
    const w = await stageWorld(s);
    const admin = `TEST-admin-${w.projectId}`;
    await apiKeyWorld(s).admin(w.projectId, admin, w.owner);
    const appId = await apiKeyWorld(s).app(w.projectId);
    await s.sql`INSERT INTO core.identity_steps (project_id, available_at) VALUES (${w.projectId}, now()) ON CONFLICT (project_id) DO NOTHING`;
    const update = async (patch: Parameters<typeof updateApp>[5]) => updateApp(s.db, await sessionProof(s, admin, 'admin', Date.now()), w.projectId, appId, null, patch);
    const letGo = await held(t, s.sql, (q) => q`SELECT 1 FROM core.identity_steps WHERE project_id = ${w.projectId} FOR NO KEY UPDATE`);
    const limits = await soon(update({ limits: { requestsPerMinute: 60 } }));
    assert.ok(limits !== 'waiting' && limits.updated !== null, 'its limits alone, answered while the row is held');
    const renamed = update({ name: 'TEST The ledger of Ostrander' });
    await waitedOnLock(t, renamed);
    await letGo();
    assert.notEqual((await renamed).updated, null, 'renamed once the row is let go');
});

// @lesson -- red with an erasure's rewriting of an administrator's text counted among no deletion of its project's texts (storeErasure.ts, administeredAfter's
// `count`): a name another's that stood in clear beside hers in that text stays kept once the text no longer holds it.
test('an erasure that writes her name out of an administrator\'s text counts a deletion of its project\'s texts in the statement that writes it', WAITS, async () => {
    const w = await stageWorld(s);
    await s.sql`UPDATE core.projects SET project_name = 'TEST The estate of Zelvian Corvaux' WHERE project_id = ${w.projectId}`;
    const rewrite = async (texts: ReadonlyArray<{ readonly text: string }>) => texts.map(({ text }) => ({ text: text.replaceAll('Zelvian Corvaux', '[REDACTED]'), pieceKeys: [], entries: [] }));
    const others = (texts: readonly TextInPlace[]) => rewrite(texts);
    const erasure = { projectId: w.projectId, tags: [], erasureKeys: [keyOf('her')], pieceKeys: [] };
    const found = { ...NOTHING_FOUND, administered: [['projects', w.projectId] as const] };
    assert.deepEqual(await counted(w, () => erasePersonRows(s.db, erasure, rewrite, () => AT, { unkeyed: { found, others } })), ONCE);
    assert.deepEqual((await s.sql<Array<{ name: string }>>`SELECT project_name AS name FROM core.projects WHERE project_id = ${w.projectId}`).map((row) => row.name),
        ['TEST The estate of [REDACTED]'], 'the control: written out');
});

// ------------------------------------------------------------------------------------------------ what a count costs, and its order

/** What a deletion costs its client: the statements the server logged for it and the round trips it made. */
type Cost = { readonly statements: number; readonly roundTrips: number };

/** What `run` costs on a client of its own: one connection, through a relay that counts its round trips, the server's log of its statements read. */
async function costOf(run: (db: Database) => Promise<unknown>): Promise<Cost> {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const log = await statementLog(url.toString());
    const relay = await heldRelay(log.url);
    const client = connectDatabase(relay.url, { max: 1 });
    try {
        await client.db.execute(sql`SELECT 1`);
        log.clear();
        const before = relay.counts().roundTrips;
        await run(client.db);
        return { statements: log.statements().filter((text) => !/pg_catalog\.pg_type/u.test(text)).length, roundTrips: relay.counts().roundTrips - before };
    } finally {
        await client.close();
        await relay.close();
        await log.close();
    }
}

/** Every Space marked deleted purged on `db`, a step at a time, its names kept none. */
async function purged(db: Database): Promise<void> {
    while (await purgeDeletedSpace(db, AT.getTime() + DELETION_KEPT_MS + 1_000, 100, KEEPS_NONE) !== null);
}

/** `w`'s Space marked deleted. */
const spaceDeleted = (w: StageWorld) => s.sql`UPDATE core.clusters SET deleted_at = ${AT} WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;

/** The leases of a first stage's attempts, ten seconds apart from AT: the instant of each claim, and the end of its lease, five seconds on. */
const attemptAt = (attempt: number) => new Date(AT.getTime() + (attempt - 1) * 10_000);
const leaseEnd = (attempt: number) => new Date(attemptAt(attempt).getTime() + 5_000);

/** The first stages `jobIds`, claimed and taken back on each attempt before their last, then claimed on their last: what the next recovery fails. */
async function lastAttempt(jobIds: readonly string[]): Promise<void> {
    for (let attempt = 1; attempt <= INGEST_JOB_ATTEMPTS; attempt++) {
        const claim = await claimIngestJobsCounting(s.db, attemptAt(attempt), 10, leaseEnd(attempt));
        assert.deepEqual(claim.jobs.map((job) => job.jobId).sort(), [...jobIds].sort(), 'the control: its first stages claimed alone');
        if (attempt < INGEST_JOB_ATTEMPTS) await recoverStages(s.db, leaseEnd(attempt), 10);
    }
}

/**
 * Each deletion that may take a key, its cost in its world whether it takes one or none, made ready in a world of its own, what it takes holding one where
 * `keyed`: what it does, on the client it is handed.
 */
const COSTED: ReadonlyArray<readonly [string, Cost, (keyed: boolean) => Promise<(db: Database) => Promise<unknown>>]> = [
    ['a first stage taken back on its last attempt', { statements: 7, roundTrips: 12 }, async (keyed) => {
        const w = await stageWorld(s);
        const written = await receive(s, w, { content: 'TEST The note of the yard.', ...(keyed ? { erasureKeys: [keyOf('recovered')] } : {}) });
        await lastAttempt([stageJob(written, 1)]);
        return (db) => recoverStages(db, leaseEnd(INGEST_JOB_ATTEMPTS), 10);
    }],
    ['a first stage ended', { statements: 7, roundTrips: 12 }, async (keyed) => {
        const stage = await claimedAlone(await stageWorld(s), keyed);
        return (db) => finishFirstStage(db, stage, { state: 'failed', outcome: STOPPED }, AT);
    }],
    ['a first stage put past its horizon', { statements: 6, roundTrips: 10 }, async (keyed) => {
        const stage = await claimedAlone(await stageWorld(s), keyed);
        return (db) => waitFirstStage(db, stage, { at: AT, waitMs: 0, horizonMs: 0, pastHorizon: STOPPED }, async () => 'failed');
    }],
    ['a version never completed, past its horizon', { statements: 8, roundTrips: 14 }, async (keyed) => {
        const at = new Date(AT.getTime() - (keyed ? 80 : 100) * HELD_PAGE_HORIZON_MS);
        await heldPage(await stageWorld(s), keyed, at);
        return (db) => endHeldPastHorizon(db, new Date(at.getTime() + HELD_PAGE_HORIZON_MS + 1), HELD_PAGE_HORIZON_MS, 100);
    }],
    ['a version whose pages are all refused', { statements: 8, roundTrips: 14 }, async (keyed) => {
        const w = await stageWorld(s);
        const erased = await receive(s, w, { content: 'TEST The note, masked before.', ...(keyed ? { erasureKeys: [keyOf('refused')] } : {}) });
        await s.sql`UPDATE core.erasure_marks SET mark = mark + 1 WHERE project_id = ${w.projectId}`;
        const [one] = await claimed(s, [stageJob(erased, 1)]);
        return async (db) => assert.equal((await runStageOne(firstPorts(w, db, embedder()), one!)).kind, 'refused', 'the control: the version took no page');
    }],
    ['a Space\'s purge, two documents and a thread', { statements: 62, roundTrips: 100 }, async (keyed) => {
        const w = await stageWorld(s);
        for (const document of ['one', 'the other']) await stagedWith(w, keyed ? [keyOf(document)] : []);
        await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: 'TEST Who signed?', row: keyed ? { erasure_keys: [keyOf('thread')] } : {}, answer: 'TEST The tenant.' }]);
        await spaceDeleted(w);
        return purged;
    }],
    ['a Space\'s purge, a record of no document', { statements: 25, roundTrips: 38 }, async (keyed) => {
        const w = await stageWorld(s);
        await recordOf(w, w.writer, keyed ? [keyOf('record')] : []);
        await spaceDeleted(w);
        return purged;
    }],
    ['a writer\'s records of no document', { statements: 7, roundTrips: 12 }, async (keyed) => {
        const w = await stageWorld(s);
        await recordOf(w, w.writer, keyed ? [keyOf('record')] : []);
        return (db) => take(w, 'memories', db);
    }],
    ['a writer\'s conversation', { statements: 8, roundTrips: 14 }, async (keyed) => {
        const w = await stageWorld(s);
        await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: 'TEST Hers.', row: keyed ? { erasure_keys: [keyOf('hers')] } : {}, answer: 'TEST Noted.' }]);
        return (db) => take(w, 'conversations', db);
    }],
    ['a writer\'s conversation, a lot of no turn', { statements: 6, roundTrips: 10 }, async (keyed) => {
        const w = await stageWorld(s);
        await answerAlone(w, keyed);
        return (db) => take(w, 'conversations', db);
    }],
    ['a writer\'s turns in another\'s thread', { statements: 6, roundTrips: 10 }, async (keyed) => {
        const w = await stageWorld(s);
        await threadOf(s, w, { kind: 'subject', id: w.member }, [{ text: 'TEST Hers, in another\'s thread.', by: w.writer, row: keyed ? { erasure_keys: [keyOf('sent')] } : {} }]);
        return (db) => take(w, 'conversation_messages', db);
    }],
];

// @lesson -- red with a deletion that takes a key paying a statement of its own for its count (documentStages.ts, pagesRetired and retireUnnamed's
// `counting`; deletions.ts, spaceStep's walks and its threads' statement; writerRows.ts, takeMessages and the records' walk), or with a statement more
// either way: each costs the statements and round trips of the same deletion taking none, its count riding on the last statement that takes its rows.
test('a deletion that takes a key costs the statements and round trips of the same deletion taking none: a first stage\'s end, the recovery, the horizon\'s, a version refused whole, a Space\'s purge, a writer\'s parts', WAITS, async (t) => {
    const costs: Record<string, { keyed: Cost; none: Cost }> = {};
    for (const [what, , ready] of COSTED) {
        const keyed = await costOf(await ready(true));
        costs[what] = { keyed, none: await costOf(await ready(false)) };
    }
    t.diagnostic(JSON.stringify(costs));
    assert.deepEqual(costs, Object.fromEntries(COSTED.map(([what, cost]) => [what, { keyed: cost, none: cost }])));
});

/** Whether a transaction of its own takes the project's row of the identity steps at once, none holding it: let go as soon as taken. */
async function projectRowFree(projectId: string): Promise<boolean> {
    try {
        await s.sql.begin((q) => q`SELECT 1 FROM core.identity_steps WHERE project_id = ${projectId} FOR UPDATE NOWAIT`);
        return true;
    } catch (error) {
        if ((error as { code?: unknown }).code === '55P03') return false;
        throw error;
    }
}

/**
 * What `deleting`, a deletion that counts, came to where `holding` holds a row it takes: it waits there, its project's row free meanwhile, and goes on
 * once that row is let go; counted as `counted` reads it.
 */
const heldBefore = (t: Parameters<typeof held>[0], w: StageWorld, holding: Parameters<typeof held>[2], deleting: () => Promise<unknown>) => counted(w, async () => {
    const letGo = await held(t, s.sql, holding);
    const pending = deleting();
    await waitedOnLock(t, pending);
    assert.equal(await projectRowFree(w.projectId), true, 'its project\'s row free while it waits');
    await letGo();
    await pending;
});

// @lesson -- red with a first stage's end counting before the writes it retires (documentStages.ts, pagesRetired; retireUnnamed's `counting`): waiting
// on a write it retires, which a write naming it holds FOR KEY SHARE, the end would hold its project's row, and every writer of the project behind it.
test('a first stage\'s end that counts takes its project\'s row after the writes of the pages it ends: waiting on one, it holds no project\'s row', WAITS, async (t) => {
    const w = await stageWorld(s);
    const stage = await claimedAlone(w, true);
    const [page] = await s.sql<Array<{ ns: string }>>`SELECT tier3_ns AS ns FROM core.ingest_jobs WHERE project_id = ${w.projectId} AND kind = 'page' AND state = 'held'`;
    assert.deepEqual(await heldBefore(t, w, (q) => q`SELECT 1 FROM core.tier3_namespaces WHERE project_id = ${w.projectId} AND ns = ${page!.ns} FOR KEY SHARE`,
        () => finishFirstStage(s.db, stage, { state: 'failed', outcome: STOPPED }, AT)), ONCE);
});

// @lesson -- red with a recovery counting at a retirement before its last (documentStages.ts, pagesRetired): waiting on the write its last retirement takes,
// it would hold its project's row; red with each retirement counting, the project counted twice, or with the count left to a document that ended no page.
test('the recovery of three documents of one project counts it once, in its last retirement, after every document\'s writes, its last document ending no page', WAITS, async (t) => {
    const w = await stageWorld(s);
    const written = [];
    for (const n of [1, 2, 3]) written.push(await receive(s, w, { content: `TEST The note ${n} of the yard.`, erasureKeys: [keyOf(`recovered ${n}`)] }));
    // Their pages in the order the recovery takes their documents (ingestJobs.ts, recoverIngestJobStages): the last one's ended before, so that its first stage
    // ends none; the write of the one before held, as one naming it holds it, so that the recovery waits at its last retirement.
    const pages = await s.sql<Array<{ jobId: string; ns: string }>>`SELECT job_id AS "jobId", tier3_ns AS ns FROM core.ingest_jobs WHERE project_id = ${w.projectId}
        AND kind = 'page' ORDER BY document_id`;
    await s.sql`UPDATE core.ingest_jobs SET state = 'failed', outcome = ${s.sql.json(VERSION_INCOMPLETE)}, finished_at = ${AT}, request = NULL, type_map = NULL, tier3_ns = NULL,
        sealed = NULL WHERE job_id = ${pages[2]!.jobId}`;
    await lastAttempt(written.map((one) => stageJob(one, 1)));
    let recovered: unknown;
    assert.deepEqual(await heldBefore(t, w, (q) => q`SELECT 1 FROM core.tier3_namespaces WHERE project_id = ${w.projectId} AND ns = ${pages[1]!.ns} FOR KEY SHARE`,
        async () => { recovered = await recoverStages(s.db, leaseEnd(INGEST_JOB_ATTEMPTS), 10); }), ONCE);
    assert.deepEqual(recovered, { requeued: 0, failed: 3 }, 'the control: the three first stages failed');
});

// @lesson -- red with a counting retirement taking its project's row before the rows its delete takes by its cascade (documentStages.ts, retireUnnamed,
// NAMESPACE_CASCADES): a write's dictionary piece another holds, as an erasure's reseal holds it across its masker's call, would hold that row too.
test('a writer\'s turn taken, its write retired and counted in one statement, waits on a piece of its dictionary another holds holding no project\'s row', WAITS, async (t) => {
    const w = await stageWorld(s);
    const { namespaces: [ns] } = await threadOf(s, w, { kind: 'subject', id: w.member }, [{ text: 'TEST Hers, in another\'s thread.', by: w.writer,
        row: { erasure_keys: [keyOf('sent')] } }]);
    assert.deepEqual(await heldBefore(t, w, (q) => q`SELECT 1 FROM core.family_tier3_dictionaries WHERE project_id = ${w.projectId} AND ns = ${ns!} FOR UPDATE`,
        () => take(w, 'conversation_messages')), ONCE);
});

// @lesson -- red with a writer's lot of no turn counted before the messages it deletes (writerRows.ts, takeMessages, its count's `after`): waiting on a
// message another holds, the part would hold its project's row.
test('a writer\'s lot of no turn counts in the statement that deletes it, its project\'s row after its messages: waiting on one, it holds none', WAITS, async (t) => {
    const w = await stageWorld(s);
    await answerAlone(w, true);
    assert.deepEqual(await heldBefore(t, w, (q) => q`SELECT 1 FROM core.conversation_messages WHERE project_id = ${w.projectId} AND role = 'answer' FOR UPDATE`,
        () => take(w, 'conversations')), ONCE);
});

// @lesson -- red with a Space's purge of its threads taking its project's row before the messages it deletes (deletions.ts, spaceStep, its batch's
// `after`): waiting on a message another holds, the step would hold its project's row.
test('a Space\'s purge of its threads counts in the statement that deletes them, its project\'s row after its messages: waiting on one, it holds none', WAITS, async (t) => {
    const w = await stageWorld(s);
    const { conversationId } = await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: 'TEST Who signed?', row: { erasure_keys: [keyOf('thread')] } }]);
    await spaceDeleted(w);
    let step: unknown;
    assert.deepEqual(await heldBefore(t, w, (q) => q`SELECT 1 FROM core.conversation_messages WHERE project_id = ${w.projectId} AND conversation_id = ${conversationId} FOR UPDATE`,
        async () => { step = (await purgeSpaceStep(s.db, AT.getTime() + DELETION_KEPT_MS + 1_000, 100, KEEPS_NONE))?.deleted; }), ONCE);
    assert.equal(step, 'conversation_messages', 'the control: its threads\' step');
    await purged(s.db);
});
