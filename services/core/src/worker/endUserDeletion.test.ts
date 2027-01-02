// An app's end user deleted, purged by the worker (deletionRunner.ts; deletions.ts, purgeEndUserStep) on the real database: what she wrote
// through her app's key gone with what was derived of it, then her row, once no request begun before her deletion can still write in her name,
// and nothing of another end user's, of the app's own or of a member's changed; her requests and the types her writes created stay without
// her. A step that fails is put off on her row. The routes' half is services/core/src/http/endUserRoutes.test.ts. Every value is invented.
// Needs a server.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { connectDatabase, type DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { REDACTED } from '../../../../packages/gbtag/src/index.ts';
import { DEADLINE_GRACE_MS, LONGEST_DEADLINE_MS, REQUEST_LIFE_MS } from '../http/server.ts';
import { runStageThree } from '../ingest/document/stageThree.ts';
import { createCoreLogger } from '../log/coreLogger.ts';
import { earliestDue, nextDeletionDue, purgeEndUserStep, PurgeStepFailure, putOffPurge } from '../repositories/deletions.ts';
import { markEndUserDeleted } from '../repositories/endUsers.ts';
import { askUnderKey } from '../repositories/personRequests.ts';
import { apiKeyWorld } from '../repositories/testing/apiKeyWorld.ts';
import { everyRow, standingIn } from '../repositories/testing/columnScan.ts';
import { wakes } from '../repositories/testing/held.ts';
import { deadLeft, itemsHolding, moreLike, statisticsHolding } from '../repositories/testing/residue.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from '../repositories/testing/scratchDatabase.ts';
import {
    AT, laterDoubles, laterPorts, receive, stageKey, stageWorld, threadOf, throughStages, upkeepServed, type Received, type StageKey, type StageWorld, type StageWrite,
} from '../repositories/testing/stageWorld.ts';
import { NO_END_USER_TAKEN } from '../repositories/upkeep.ts';
import { nextRound } from '../repositories/writerIndexes.ts';
import { UNTOLD } from '../masker/testing/untold.ts';
import { WRITER_KINDS } from '../schema/columns.ts';
import { columnsHolding } from '../schema/declared.ts';
import { statementLog } from '../repositories/testing/statementLog.ts';
import { createDeletionRunner, END_USER_KEPT_MS, TOLD_AGAIN_MS } from './deletionRunner.ts';
import { INGEST_JOB_LEASE_MARGIN_MS, INGEST_QUEUE_BATCH } from './ingestWorker.ts';
import { within } from '../../../../tools/tests/testing/within.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const WAITS = { timeout: 120_000 };
/** A word her writes alone hold, and one the others' alone. */
const [HER_WORD, THEIR_WORD] = ['zephyrhollow', 'quillmarsh'];
const CHANNEL = 'TEST_no_one_listens';

/**
 * The deletions' runner by `now`'s clock: what each step it put off wrote in `off`, the projects it told the masker of in `told`. Closed at the
 * third step put off, since one put off nowhere is taken again at once, its pass never ended.
 */
const runner = (t: TestContext, now: () => number, off: Array<Record<string, unknown>> = [], told: string[] = []) => {
    const logger = createCoreLogger({ sink: { write: (text: string) => {
        const { message, work, reason, attempts, pauseMs } = JSON.parse(text) as Record<string, unknown>;
        if (message === 'work_put_off' && off.push({ work, reason, attempts, pauseMs }) === 3) void made.close();
    } } });
    const masker = { ...UNTOLD, async erasureForget(request: { readonly workspace: string }) { told.push(request.workspace); return { sessions: 0 }; } };
    const made = createDeletionRunner({ database: { db: s.db } as DatabaseHandle, masker, now, logger });
    t.after(() => made.close());
    return made;
};

// @lesson -- red with a kind's marks claimed whether or not one is due (deletionRunner.ts, passOnce): every pass of the deletions opened a
// transaction and a claim of end users, of Spaces and of projects, three statements apiece, where its read of what is due found none.
test('a pass of the deletions claims only the kinds of which a mark is due: none due, its read of what is due and its timer\'s alone; an end user due, her steps and no claim of a Space or a project', WAITS, async (t) => {
    const own = await createScratchDatabase({ client: 'product' });
    t.after(() => own.drop());
    const url = new URL(maintenanceUrl());
    url.pathname = `/${own.name}`;
    const log = await statementLog(url.toString());
    t.after(() => log.close());
    const database = connectDatabase(log.url, { max: 1 });
    t.after(() => database.close());
    const w = await stageWorld(own);
    const key = await stageKey(own, w);
    const id = await apiKeyWorld(own).endUser(w.projectId, key.appId);
    const clock = { at: AT.getTime() };
    // Made at the lesson's instant, as her mark is stamped no earlier than her row.
    await own.sql`UPDATE core.end_users SET created_at = ${AT} WHERE end_user_id = ${id}`;
    const made = createDeletionRunner({ database, masker: UNTOLD, now: () => clock.at });
    t.after(() => made.close());
    // The statements of a pass, the driver's own read of the types aside, and the tables of the claims among them.
    const pass = async () => {
        log.clear();
        await made.pass();
        const sent = log.statements().filter((text) => !/pg_catalog\.pg_type/u.test(text));
        return [sent.length, [...new Set(sent.filter((text) => /SKIP LOCKED/u.test(text)).map((text) => /FROM core\.(\w+)/u.exec(text)?.[1]))]] as const;
    };
    assert.deepEqual(await pass(), [2, []], 'nothing marked: the read of what is due, and the timer\'s');
    assert.deepEqual(await markEndUserDeleted(own.db, { ...key.proof, at: clock.at }, w.projectId, id, CHANNEL), { admitted: true, deleted: true });
    assert.deepEqual(await pass(), [2, []], 'marked, and not yet due');
    clock.at += END_USER_KEPT_MS;
    assert.deepEqual((await pass())[1], ['end_users'], 'due: her steps, and no claim of a Space or a project');
    assert.equal((await own.sql`SELECT 1 FROM core.end_users WHERE end_user_id = ${id}`).length, 0, 'the control: her row went');
});

/** A write of an end user's, or of who writes by the world's default, through its three stages to its commit. */
async function remembered(w: StageWorld, write: StageWrite): Promise<Received> {
    const received = await receive(s, w, write);
    const doubles = laterDoubles([]);
    const three = await throughStages(s, w, received, 3, doubles);
    assert.equal((await runStageThree(laterPorts(w, s.db, doubles), three)).kind, 'committed');
    return received;
}

type Of = { readonly key: StageKey; readonly owner: { readonly kind: 'app_end_user'; readonly id: string } };
/** Two end users of one app, each what a write of hers through the app's key is received with. */
async function appWorld() {
    const w = await stageWorld(s);
    const key = await stageKey(s, w);
    const endUser = async (): Promise<{ readonly id: string; readonly as: Of }> => {
        const id = await apiKeyWorld(s).endUser(w.projectId, key.appId);
        await s.sql`UPDATE core.end_users SET created_at = ${AT} WHERE end_user_id = ${id}`;
        return { id, as: { key, owner: { kind: 'app_end_user', id: `${key.appId}/${id}` } } };
    };
    return { w, key, her: await endUser(), other: await endUser() };
}

/** Her deletion as her app's key asks it, at AT unless given: the instant her row is marked at. */
async function deleted(w: StageWorld, key: StageKey, id: string, asked = AT.getTime()): Promise<number> {
    assert.deepEqual(await markEndUserDeleted(s.db, { ...key.proof, at: asked }, w.projectId, id, CHANNEL), { admitted: true, deleted: true });
    return (await s.sql<Array<{ at: Date }>>`SELECT deleted_at AS at FROM core.end_users WHERE end_user_id = ${id}`)[0]!.at.getTime();
}

/** The tables whose rows her purge changes for what they count or derive, or ask, never for whom: the Spaces' deletion counters among them (writerRows.ts). */
const DERIVED = new Set(['vocabulary_counts', 'vocabulary_parts', 'identity_steps', 'upkeep_asks', 'deletion_counters']);

// @lesson -- red with her rows found by her app's id alone, or her own (deletions.ts, purgeEndUserStep, writer): another end user's went, or none of hers did; red with
// her row deleted before what she wrote: the rest left with no row that names her. Red with her deletion beginning no round of the indexes that keep her (repositories/writerIndexes.ts,
// WRITERS): the bounds of the pages that parted at her rows kept her id, past every vacuum; and red with a column that holds her id declared of another kind
// (schema/columns.ts, WRITER_KINDS): no index of it would be asked.
test('an end user deleted: after the life of any request begun before, the worker takes all she wrote and then her row, with no trace of her in a row, an index or a statistic; another end user\'s, the app\'s and a member\'s rows as they were', WAITS, async (t) => {
    const { w, key, her, other } = await appWorld();
    await remembered(w, { content: `TEST The member's ${THEIR_WORD} ledger.` });
    await remembered(w, { content: `TEST The app's ${THEIR_WORD} notice.`, key });
    const others = await remembered(w, { content: `TEST Another's ${THEIR_WORD} diary.`, ...other.as });
    const diary = await remembered(w, { content: `TEST I was born in ${HER_WORD}.`, ...her.as });
    // A type a stage wrote of her diary, which the other's record names.
    await s.sql`INSERT INTO core.record_types (project_id, type_name, version, origin, description, fields, unit_key, succession, subject, created_by_kind, created_by, created_by_document, created_by_class)
        VALUES (${w.projectId}, 'test_diary', 1, 'auto', ${`TEST My days in ${HER_WORD}.`}, ${s.sql.json([{ name: 'place', type: 'string', description: `TEST Where in ${HER_WORD}.`, required: false, default: HER_WORD }])}, '[]', 'each', '[]',
            'app_end_user', ${her.as.owner.id}, ${diary.documentId}, ${key.appId})`;
    assert.equal((await s.sql`UPDATE core.memories m SET memory_type = t.type_name, type_version = 1, type_id = t.type_id, unit_key = NULL FROM core.record_types t
        WHERE t.project_id = ${w.projectId} AND t.type_name = 'test_diary' AND m.project_id = t.project_id AND m.document_id = ${others.documentId} RETURNING 1`).length, 1, 'the control: the other\'s record of it');
    await receive(s, w, { content: `TEST My letters of ${HER_WORD}, page one.`, page: { sourceDoc: `pdf_${'b'.repeat(16)}`, number: 1, version: '6e'.repeat(16), pages: '1-2' }, ...her.as });
    await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${w.projectId}, ${'a1'.repeat(8)}, 'name', 'PERSON', ${'a1'.repeat(32)})`;
    const asked = { projectId: w.projectId, asked: { kind: 'erasure', identity: 'a1'.repeat(8), other: null }, at: AT.getTime() } as const;
    for (const [one, requestId] of [[her, `req_${'1'.repeat(24)}`], [other, `req_${'2'.repeat(24)}`]] as const) {
        assert.equal((await askUnderKey(s.db, key.proof, one.id, { ...asked, requestId })).made?.requestId, requestId);
    }
    const spoken = await threadOf(s, w, { ...her.as.owner, key }, [{ text: `TEST I was born in ${HER_WORD}.`, answer: `TEST Born in ${HER_WORD}.` }, { text: `TEST And my ${HER_WORD} letters?` }]);
    await threadOf(s, w, { ...other.as.owner, key }, [{ text: `TEST My ${THEIR_WORD} diary?`, answer: 'TEST Kept.' }]);
    await threadOf(s, w, { kind: 'app', id: key.appId, key }, [{ text: `TEST The ${THEIR_WORD} orders?`, answer: 'TEST Sent.' }]);
    const hers = [...spoken.namespaces, spoken.conversationId, ...(await s.sql<Array<{ id: string }>>`SELECT memory_id AS id FROM core.memories WHERE project_id = ${w.projectId} AND owner_id = ${her.as.owner.id}
        UNION ALL SELECT n.ns FROM core.tier3_namespaces n JOIN core.memory_ids m ON m.project_id = n.project_id AND m.memory_id = n.memory_id WHERE m.owner_id = ${her.as.owner.id}
        UNION ALL SELECT d.brief_ns FROM core.documents d WHERE d.owner_id = ${her.as.owner.id} AND d.brief_ns IS NOT NULL
        UNION ALL SELECT m.tier3_ns FROM core.memories m WHERE m.owner_id = ${her.as.owner.id}
        UNION ALL SELECT document_id FROM core.documents WHERE owner_id = ${her.as.owner.id}`).map((row) => row.id)];
    assert.ok(hers.length >= 9, 'the control: her conversation and its turns\' writes, her records, her writes\' namespaces and her documents');
    const digest = (of: string) => `pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to('TEST ${w.projectId} ${of} ' || g, 'UTF8')), 'hex')`;
    await moreLike(s, 'ingest_jobs', `job_id = '${diary.jobId}'`, { job_id: `'job_' || pg_catalog.left(${digest('job')}, 32)`, idempotency_key_digest: digest('key') }, 400);
    await moreLike(s, 'memory_ids', `memory_id = '${diary.memoryId}'`, { memory_id: `pg_catalog.left(${digest('memory')}, 32)` }, 400);
    const declared = new Set(columnsHolding(WRITER_KINDS.endUser).map(({ table, column }) => `${table}.${column}`));
    const stands = await standingIn(s, [her.id], w.projectId);
    assert.ok(['end_users.end_user_id', 'ingest_jobs.owner_id', 'memories.owner_id'].every((column) => stands.includes(column)), `the control: her id stands in ${stands.join(', ')}`);
    assert.deepEqual(stands.filter((column) => !declared.has(column)), [], 'every column her id stands in is declared to hold a writer');
    const before = await everyRow(s, w.projectId);
    const at = await deleted(w, key, her.id);
    const clock = { at: at + END_USER_KEPT_MS - 1 };
    const told: string[] = [];
    const made = runner(t, () => clock.at, [], told);
    assert.equal(await made.pass(), 0, 'not while a request begun before may still write in her name');
    assert.equal(earliestDue(await nextDeletionDue(s.db, END_USER_KEPT_MS)), at + END_USER_KEPT_MS, 'the instant the runner\'s timer wakes it at');
    assert.ok((await standingIn(s, [HER_WORD], w.projectId)).length > 0);
    clock.at += 1;
    assert.equal(await made.pass(), 1, 'her row, the last');
    assert.deepEqual(told, [w.projectId], 'the masker told once that her two documents went, so that no cache of it keeps a span of them');
    assert.deepEqual(await standingIn(s, [her.id, HER_WORD, diary.memoryId, ...hers]), ['record_types.created_by_document'], 'no column of the schema holds her id, a word or an id of hers, but the diary\'s, whose stage wrote a type in use');
    const kept = await everyRow(s, w.projectId);
    for (const [table, rows] of before) {
        if (DERIVED.has(table)) continue;
        const left = new Set(kept.get(table));
        assert.deepEqual(rows.filter((row) => ![her.id, HER_WORD, ...hers].some((needle) => row.includes(needle)) && !left.has(row)), [], `${table}: a row of another's changed or went`);
    }
    const [diaryType] = await s.sql`SELECT description, fields, created_by FROM core.record_types WHERE project_id = ${w.projectId} AND type_name = 'test_diary'`;
    assert.deepEqual({ ...diaryType }, { description: REDACTED, fields: [{ name: 'place', type: 'string', description: REDACTED, required: false }], created_by: null }, 'the type the other\'s record names, with none of the text her diary gave it');
    const requests = await s.sql`SELECT request_id, state, owner_kind, owner_id FROM core.person_requests WHERE project_id = ${w.projectId} ORDER BY request_id`;
    assert.deepEqual(requests.map((r) => [r.request_id.slice(4, 5), r.state, r.owner_kind, r.owner_id]), [['1', 'open', 'app_end_user', null], ['2', 'open', 'app_end_user', other.as.owner.id]], 'her request stays, who asked gone');
    assert.ok(await upkeepServed(t, s) > 0, 'the upkeep served');
    assert.equal(await nextRound(s.db, Date.now()), null, 'the round of the indexes that may keep her begun, and over');
    await s.sql.unsafe('ANALYZE');
    assert.deepEqual(await statisticsHolding(s, [her.id, HER_WORD, diary.memoryId]), []);
    const tables = (await s.sql<Array<{ relname: string }>>`SELECT relname FROM pg_catalog.pg_class WHERE relnamespace = 'core'::pg_catalog.regnamespace
        AND relkind = 'r' AND NOT relispartition AND relname <> 'upkeep_asks' ORDER BY relname`).map((r) => r.relname);
    // The Spaces' counters, which her parts moved, hold a count alone: no table of what she wrote.
    assert.deepEqual(await deadLeft(s, tables.filter((table) => table !== 'deletion_counters')), {}, 'no dead row version and no dead item identifier');
    assert.deepEqual(await itemsHolding(s, tables, [her.id, HER_WORD]), [], 'no row version, no index entry and no bound of an index holds her');
    assert.deepEqual(await itemsHolding(s, tables, [diary.memoryId], { bounds: false }), [], 'no row version and no index entry holds her write\'s id');
});

// @lesson -- red with her rows purged at her mark, or after the two minutes a Space keeps its own (deletionRunner.ts, END_USER_KEPT_MS): the page a request begun before
// enqueued after that purge stayed, in the name of an end user no row holds, found by nothing; red with the deletion's own life left out of it, or with every request's
// taken for the boundary's, when a chat's turn its model answers writes as late as the longest a route gives.
test('a write of hers whose request read her row before her deletion, enqueued after it, goes with the rest: the worker waits past the longest life of one, by any replica\'s clock', WAITS, async (t) => {
    const { w, key, her } = await appWorld();
    const at = await deleted(w, key, her.id);
    // Her mark stamped as its request began and committed at that one's last instant, which a request begun just before it read her row until.
    const last = at + REQUEST_LIFE_MS + LONGEST_DEADLINE_MS + DEADLINE_GRACE_MS;
    const clock = { at: last + INGEST_JOB_LEASE_MARGIN_MS - 1 };
    const made = runner(t, () => clock.at);
    // The worker's clock as far ahead of the replica's as two may be: the request's last instant there is a moment away yet.
    assert.equal(await made.pass(), 0, 'not purged while it may still write');
    const late = await receive(s, w, { content: `TEST Sent as I was leaving ${HER_WORD}.`, at: new Date(last), ...her.as });
    clock.at += 1;
    assert.equal(await made.pass(), 1);
    assert.deepEqual(await standingIn(s, [her.id, HER_WORD, late.memoryId, late.documentId]), []);
});

// @lesson -- red with her mark stamped at her creation (endUsers.ts, markEndUserDeleted): for one created before her deletion the purge came as much too soon, and what a
// request admitted before that deletion wrote after it stayed, in the name of an end user no row holds.
test('an end user deleted a minute after her creation is marked at her deletion\'s own instant, and purged from that instant on: a request admitted before it writes in her name, and goes with the rest', WAITS, async (t) => {
    const { w, key, her } = await appWorld();
    const asked = AT.getTime() + 60_000;
    assert.equal((await s.sql`SELECT 1 FROM core.end_users WHERE end_user_id = ${her.id} AND created_at = ${AT}`).length, 1, 'the control: created a minute before');
    assert.equal(await deleted(w, key, her.id, asked), asked);
    assert.equal(earliestDue(await nextDeletionDue(s.db, END_USER_KEPT_MS)), asked + END_USER_KEPT_MS);
    const clock = { at: asked + END_USER_KEPT_MS - 1 };
    const made = runner(t, () => clock.at);
    assert.equal(await made.pass(), 0, 'counted from her deletion, not from her creation');
    const late = await receive(s, w, { content: `TEST Sent as I was leaving ${HER_WORD}.`, at: new Date(asked + REQUEST_LIFE_MS), ...her.as });
    clock.at += 1;
    assert.equal(await made.pass(), 1);
    assert.deepEqual(await standingIn(s, [her.id, HER_WORD, late.memoryId, late.documentId]), []);
});

// @lesson -- red with the masker told of every end user purged (deletionRunner.ts, emptied): a tell puts down the project's identity step in flight, whose
// pause doubles at each, and an app may delete its end users one a second.
test('an end user who wrote no document is purged with no word to the masker', WAITS, async (t) => {
    const { w, key, her } = await appWorld();
    const at = await deleted(w, key, her.id);
    const told: string[] = [];
    assert.equal(await runner(t, () => at + END_USER_KEPT_MS, [], told).pass(), 1);
    assert.deepEqual(told, []);
});

// @lesson -- red with a part of what she wrote taken with no deletion of her project's texts counted (writerRows.ts, takeMessages' `keyed`; stepAsks.ts,
// batchLast's `counted`): a name only her thread held a key of stays kept once her thread is gone, no check owed; and red with her row's step counting one,
// or a part that took no key: each owes a check for nothing.
test('an end user\'s purge counts a deletion of her project\'s texts at the part that takes a key of them, as it takes it, and none where it takes none or at her row\'s step', WAITS, async () => {
    const { w, key, her, other } = await appWorld();
    await s.sql`INSERT INTO core.identity_steps (project_id, available_at) VALUES (${w.projectId}, now()) ON CONFLICT (project_id) DO NOTHING`;
    const counted = async () => Number((await s.sql<Array<{ deletions: string }>>`SELECT deletions FROM core.identity_steps WHERE project_id = ${w.projectId}`)[0]!.deletions);
    await threadOf(s, w, { kind: 'app_end_user', id: her.as.owner.id, key }, [{ text: 'TEST My note on the lease.', row: { erasure_keys: [`ek1_${'5e'.repeat(32)}`] } }]);
    await threadOf(s, w, { kind: 'app_end_user', id: other.as.owner.id, key }, [{ text: 'TEST Another note on the lease.' }]);
    const steps = async (id: string): Promise<Array<[string | undefined, number]>> => {
        const at = await deleted(w, key, id) + END_USER_KEPT_MS;
        const taken: Array<[string | undefined, number]> = [];
        for (let before = await counted(), step = await purgeEndUserStep(s.db, at, INGEST_QUEUE_BATCH, END_USER_KEPT_MS); step !== null;
            step = await purgeEndUserStep(s.db, at, INGEST_QUEUE_BATCH, END_USER_KEPT_MS)) {
            taken.push([step.deleted, await counted() - before]);
            before = await counted();
        }
        return taken;
    };
    assert.deepEqual(await steps(her.id), [['conversations', 1], ['end_user', 0]], 'her thread\'s part counted as it took her keyed turn, her row\'s step none');
    assert.deepEqual(await steps(other.id), [['conversations', 0], ['end_user', 0]], 'a thread of no key counted none');
});

// @lesson -- red with the masker told at each pass a document of theirs went (deletionRunner.ts, tell, quiet): end users deleted a second apart are purged a
// second apart, and each tell put down the slice of the project's identity step in flight, which never ended while they went on; red with the tell
// owed forgotten, or no timer armed for it (nextDue): the masker kept spans of what went.
test('end users deleted one after another: the masker is told of the first at once, of those that went after it together, a slice\'s lease later, at the runner\'s own timer, and then no more', WAITS, async (t) => {
    const { w, key, her, other } = await appWorld();
    for (const one of [her, other]) await receive(s, w, { content: `TEST My ${HER_WORD} note.`, ...one.as });
    const at = await deleted(w, key, her.id);
    await deleted(w, key, other.id);
    await s.sql`UPDATE core.end_users SET deleted_at = ${new Date(at + 1_000)} WHERE end_user_id = ${other.id}`;
    const clock = { at: at + END_USER_KEPT_MS };
    const told: string[] = [];
    const made = runner(t, () => clock.at, [], told);
    assert.deepEqual([await made.pass(), told], [1, [w.projectId]], 'the first');
    clock.at += 1_000;
    let purged = -1;
    assert.deepEqual(await wakes(t, async () => { purged = await made.pass(); }), [TOLD_AGAIN_MS - 1_000], 'the timer armed for the tell owed');
    assert.deepEqual([purged, told], [1, [w.projectId]], 'the second, the masker not told yet');
    clock.at += TOLD_AGAIN_MS - 1_000;
    assert.deepEqual(await wakes(t, () => made.pass()), [], 'nothing more due');
    assert.deepEqual(told, [w.projectId, w.projectId]);
});

// @lesson -- red with a tell that outlives its runner (deletionRunner.ts, onClose): a worker asked to stop waited a request's life a project for a masker that
// did not answer, and its jobs began to drain after it, past the process's own bound.
test('a runner closed while the masker does not answer its tell ends at once', WAITS, async (t) => {
    const { w, key, her } = await appWorld();
    await receive(s, w, { content: `TEST My ${HER_WORD} note.`, ...her.as });
    const at = await deleted(w, key, her.id);
    let told!: () => void;
    const asked = new Promise<void>((resolve) => { told = resolve; });
    const masker = { ...UNTOLD, erasureForget: (_request: unknown, signal: AbortSignal) => new Promise<never>((_resolve, reject) => { signal.addEventListener('abort', () => reject(signal.reason as Error)); told(); }) };
    const made = createDeletionRunner({ database: { db: s.db } as DatabaseHandle, masker, now: () => at + END_USER_KEPT_MS });
    t.after(() => made.close());
    const passing = made.pass();
    await asked;
    const ended = await within(made.close().then(() => 'ended' as const), 5_000, 'still waiting');
    assert.deepEqual([ended, await passing], ['ended', 1]);
});

// @lesson -- red with the step's failure left on the runner (deletions.ts, putOffPurge, end_user): her row said nothing, and every runner's pass took her again at once; red
// with the put-off kept once a step commits (purgeEndUserStep, again); red with the upkeep asked at every put-off (purgeEndUserStep, owed): nine tables vacuumed at each
// try of a purge that deletes nothing more; and red with one put off counted as an end user taken (putOffPurge, NO_END_USER_TAKEN): a round of the indexes while her row names her.
test('a step of her purge that fails is put off on her row, its pause doubling, and holds up no other, the upkeep of what went before it asked once; the next that commits clears it', WAITS, async (t) => {
    const { w, key, her, other } = await appWorld();
    const asks = async () => (await s.sql<Array<{ target: string; asked: number }>>`SELECT target, asked::int FROM core.upkeep_asks ORDER BY kind, target`).map((r) => [r.target, r.asked] as const);
    const countOf = (rows: Awaited<ReturnType<typeof asks>>, of: string) => rows.find(([target]) => target === of)?.[1] ?? 0;
    const takenOf = (rows: Awaited<ReturnType<typeof asks>>) => countOf(rows, 'end_users') - countOf(rows, NO_END_USER_TAKEN);
    const before = takenOf(await asks());
    await receive(s, w, { content: `TEST My ${HER_WORD} note.`, ...her.as });
    await receive(s, w, { content: `TEST Another's ${THEIR_WORD} note.`, ...other.as });
    const at = await deleted(w, key, her.id);
    await deleted(w, key, other.id);
    await s.sql.unsafe(`CREATE FUNCTION core.lesson_stuck() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        IF OLD.owner_id LIKE '%${her.id}' THEN RAISE EXCEPTION 'TEST held' USING ERRCODE = '55P03'; END IF; RETURN OLD; END $$;
        CREATE TRIGGER lesson_stuck BEFORE DELETE ON core.memory_ids FOR EACH ROW EXECUTE FUNCTION core.lesson_stuck()`);
    const clock = { at: at + END_USER_KEPT_MS };
    const off: Array<Record<string, unknown>> = [];
    const made = runner(t, () => clock.at, off);
    const rowOf = async (id: string) => (await s.sql<Array<{ attempts: number; failure: string | null; until: Date | null }>>`SELECT purge_attempts AS attempts, purge_failure AS failure, purge_available_at AS until
        FROM core.end_users WHERE end_user_id = ${id}`)[0];
    assert.equal(await made.pass(), 1, 'the other\'s purge ends');
    const row = await rowOf(her.id);
    assert.deepEqual([row?.attempts, row?.failure, row?.until?.getTime(), await rowOf(other.id)], [1, 'lock_held', clock.at + 5_000, undefined]);
    assert.deepEqual(off, [{ work: 'end_user_deletion', reason: 'lock_held', attempts: 1, pauseMs: 5_000 }], 'its line');
    assert.equal(await purgeEndUserStep(s.db, clock.at, INGEST_QUEUE_BATCH, END_USER_KEPT_MS), null, 'not taken before its pause');
    const asked = await asks();
    assert.ok(asked.some(([target]) => target === 'memory_ids'), 'the control: the upkeep of what her purge took before it was put off');
    assert.equal(takenOf(asked) - before, 1, 'one end user taken, the other: she is there still, and the indexes that keep her wait for her row\'s step');
    clock.at += 5_000;
    await made.pass();
    assert.deepEqual(await asks(), asked, 'nothing deleted since: nothing asked again');
    const again = await rowOf(her.id);
    assert.deepEqual([again?.attempts, again?.until?.getTime()], [2, clock.at + 10_000], 'the pause doubled');
    await s.sql.unsafe('DROP TRIGGER lesson_stuck ON core.memory_ids; DROP FUNCTION core.lesson_stuck()');
    clock.at += 10_000;
    const step = await purgeEndUserStep(s.db, clock.at, INGEST_QUEUE_BATCH, END_USER_KEPT_MS);
    assert.deepEqual([step?.deleted, (await rowOf(her.id))?.attempts, (await rowOf(her.id))?.failure], ['memory_ids', 0, null], 'the step that commits clears it');
    assert.equal(await made.pass(), 1);
    assert.equal(await rowOf(her.id), undefined);
});

// @lesson -- red with the put-off kept where the row's upkeep is owed (deletions.ts, purgeEndUserStep, again): a step put off behind another runner's that had committed left
// its count and its failure on her row over every step that then did, the pause of the next that failed longer than its own failures'.
test('a step of her purge put off behind another runner\'s that committed, the upkeep of her row owed: the next that commits clears it', WAITS, async () => {
    const { w, key, her } = await appWorld();
    await receive(s, w, { content: `TEST My ${HER_WORD} note.`, ...her.as });
    const at = await deleted(w, key, her.id) + END_USER_KEPT_MS;
    const step = async () => (await purgeEndUserStep(s.db, at, INGEST_QUEUE_BATCH, END_USER_KEPT_MS))?.deleted;
    const row = async () => ({ ...(await s.sql`SELECT purge_attempts AS attempts, purge_failure AS failure, purge_owed AS owed FROM core.end_users WHERE end_user_id = ${her.id}`)[0] });
    const first = await step();
    // The other runner's step, its claim read before that commit: nothing owed as it read it.
    await putOffPurge(s.db, new PurgeStepFailure({ projectId: w.projectId, spaceId: null, endUserId: her.id }, 0, false, new Error('TEST')), at);
    assert.deepEqual(await row(), { attempts: 1, failure: 'statement', owed: true }, 'the control');
    const next = await step();
    assert.deepEqual([typeof first, typeof next, await row()], ['string', 'string', { attempts: 0, failure: null, owed: true }]);
});
