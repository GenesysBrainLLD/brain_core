// A project's day's batch of identities (identityRetirement.ts) on the real database: its candidates a row each, read a page at a time by their key,
// it retires those no row holds in one erasure of identities a part and lets go of every other candidate it read at the addition it read, one added
// again meanwhile kept and due a day after, the day decided once the project's row is held; a person's erasure takes her ids out of it (stepAsks.ts,
// askedStep's `erased`); the deletions' runner puts off a batch that fails on its project's row, said in a line, its pause doubling, tells the
// masker of what it retired, and takes it again past its pause. The chat's half is tools/sealed/chatMaintenance.test.ts. Every value is invented;
// needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { connectDatabase, type DatabaseHandle, type Executor } from '../../../../packages/db/src/index.ts';
import { MAX_ERASURE_IDENTITIES } from '../../../../packages/masker-wire/src/index.ts';
import { VALUE_BLOB_BYTES } from '../ingest/contract.ts';
import { createCoreLogger } from '../log/coreLogger.ts';
import { classesDouble } from '../masker/testing/classesDouble.ts';
import { KEEPS, keptBy, keptRow, UNTOLD } from '../masker/testing/untold.ts';
import { createDeletionRunner, END_USER_KEPT_MS, type DeletionRunnerOptions } from '../worker/deletionRunner.ts';
import { INGEST_QUEUE_BATCH } from '../worker/ingestWorker.ts';
import { runStageThree } from '../ingest/document/stageThree.ts';
import { within } from '../../../../tools/tests/testing/within.ts';
import { pauseAfter } from '../worker/schedule.ts';
import { ERASURE_PAUSE_MS } from '../worker/erasureRunner.ts';
import { instant } from './administration.ts';
import { deleteConversation, deleteMessage, forgetProposed } from './chatDeletions.ts';
import { DELETION_KEPT_MS, earliestDue, nextDeletionDue, purgeDeletedSpace } from './deletions.ts';
import { checkKept } from './erasureMaterial.ts';
import { eraseIdentities, StoresHoldHer } from './identityClasses.ts';
import { owedRetirement, retireBatch, type RetirementMasker } from './identityRetirement.ts';
import { batchAdded, DELETIONS_CHANNEL, RETIREMENT_PERIOD_MS } from './stepAsks.ts';
import { classesWorld, type ClassesWorld } from './testing/classesWorld.ts';
import { heldRelay } from './testing/heldRelay.ts';
import { commitmentOf } from './testing/maskedJob.ts';
import { deadLeft, itemsHolding, statisticsHolding } from './testing/residue.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { laterDoubles, laterPorts, lockWaits, markOf, receive, stageWorld, threadOf, throughStages, upkeepServed, type StageWorld } from './testing/stageWorld.ts';
import { statementLog } from './testing/statementLog.ts';
import { eraseDocument } from './storeErasure.ts';
import { WRITER_PARTS, type Writer, writerOf } from './writerRows.ts';
import { TEST_CHANGE_OWNERS } from './testing/changeOwners.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const AT = Date.UTC(2026, 11, 11, 12, 0, 0);
// H, K and Y persons of the registry, K's value kept nowhere; Z an id it never held; H_KEY an erasure key of H's name, as the masker derives it.
const [H, K, Y, Z] = ['0c0c0c0c0c0c0c0c', '0d0d0d0d0d0d0d0d', '0f0f0f0f0f0f0f0f', '1d1d1d1d1d1d1d1d'];
const H_KEY = `ek1_${'e3'.repeat(32)}`;
const NO_SOURCES = { passages: [], writes: [] };
const signal = () => new AbortController().signal;
/** A value as a Space holds one: its header's byte, then its blob. */
const VALUE = Buffer.concat([Buffer.from([1]), Buffer.alloc(VALUE_BLOB_BYTES - 1)]);
/** A turn's id, of the client's form. */
const turnId = (): string => `0${randomBytes(16).toString('hex').slice(1)}`;

/** The identities `ids` added to the project's batch at `at` as a deletion adds them, in a statement of their own (stepAsks.ts, batchAdded). */
async function added(db: Executor, projectId: string, ids: readonly string[], at: number): Promise<void> {
    const batch = batchAdded(projectId, instant(at), sql`SELECT pg_catalog.unnest(${sql.param([...ids])}::pg_catalog.text[])`);
    await db.execute(sql`WITH ${batch.cte} SELECT ${batch.told} AS "told"`);
}

/** A world of H and Y, H's value kept in its Space, so that its handles are asked of the masker; and a batch of `retiring` due at AT. */
async function withABatch(retiring: readonly string[], on: ScratchDatabase = s): Promise<ClassesWorld> {
    const w = await classesWorld(on, 'retire', [[H, 'PERSON'], [K, 'PERSON'], [Y, 'PERSON']]);
    await on.sql`INSERT INTO core.entity_values (project_id, cluster_id, entity_id, ciphertext) VALUES (${w.projectId}, 's1', ${H}, ${VALUE})`;
    await added(on.db, w.projectId, retiring, AT - RETIREMENT_PERIOD_MS);
    return w;
}

/** The project's batch: its candidates in their ids' order, when it falls due, its failures in a row and its pause. */
const batchOf = async (w: { readonly projectId: string }, on: ScratchDatabase = s) => (await on.sql<Array<{ retiring: string[]; due: Date | null; attempts: number; available: Date | null }>>`
    SELECT ARRAY(SELECT r.identity_id FROM core.retiring_identities r WHERE r.project_id = s.project_id ORDER BY r.identity_id) AS retiring, s.retire_due_at AS due,
        s.retire_attempts AS attempts, s.retire_available_at AS available FROM core.identity_steps s WHERE s.project_id = ${w.projectId}`)[0];

const registered = async (w: ClassesWorld, id: string, on: ScratchDatabase = s) => (await on.sql`
    SELECT 1 FROM core.entity_identity WHERE project_id = ${w.projectId} AND entity_id = ${id}`).length > 0;

/** The masker's half of a batch: the classes' double, and H's handles, an erasure key of its name. */
const MASKER: RetirementMasker = { ...classesDouble(), erasureHandles: async (request) => ({ identities: request.identities.map(() => ({ id: H, erasureKeys: [H_KEY], pieceKeys: [] })) }) };

/** A database of `own`'s through a relay that holds the session's message holding `text` (heldRelay.ts), and the relay. */
async function heldAt(t: { after: (fn: () => Promise<void> | void) => void }, own: ScratchDatabase, options: Parameters<typeof heldRelay>[1]) {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${own.name}`;
    const relay = await heldRelay(url.toString(), options);
    t.after(() => relay.close());
    const database = connectDatabase(relay.url, { max: 2 });
    t.after(() => database.close());
    return { relay, db: database.db };
}

// @lesson -- red with a batch letting go of a candidate a deletion added while it was served (identityRetirement.ts, letGo at the additions read),
// keeping one the registry holds no more, retiring a name no key of which can be made (servePart's `testable`), due again at another time
// than a period after it, its failures before kept (dayDecided), or owed before its day (owedRetirement).
test('@lesson a batch is owed from its day on; served, it retires the identity no row holds, keeps a name whose value no Space keeps, lets go of what it read, an id the registry holds no more among it, and keeps the candidate a deletion added meanwhile, due a period after it, its failures before cleared', async () => {
    const w = await withABatch([H, K, Z]);
    assert.equal(await owedRetirement(s.db, '', new Date(AT - 1)), null, 'not owed before its day');
    // A failure before, its pause over.
    await s.sql`UPDATE core.identity_steps SET retire_attempts = 1, retire_available_at = ${new Date(AT)} WHERE project_id = ${w.projectId}`;
    const owed = await owedRetirement(s.db, '', new Date(AT));
    assert.deepEqual(owed, { projectId: w.projectId, attempts: 1 });
    // A deletion adds Y while the batch is served, its page read: as the masker is asked for the handles.
    const adding: RetirementMasker = { ...MASKER, erasureHandles: async (request, ...rest) => {
        await added(s.db, w.projectId, [Y], AT);
        return MASKER.erasureHandles(request, ...rest);
    } };
    const served = await retireBatch(s.db, adding, owed!, new Date(AT + 1_000), signal());
    assert.deepEqual(served, { retired: 1, held: 0 });
    assert.deepEqual([await registered(w, H), await registered(w, K), await registered(w, Y)], [false, true, true], 'H retired, K kept, Y not tested');
    assert.deepEqual(await batchOf(w), { retiring: [Y], due: new Date(AT + 1_000 + RETIREMENT_PERIOD_MS), attempts: 0, available: null });
});

// @lesson -- red with a candidate's test by its tag alone (identityRetirement.ts, servePart's call for its handles): a row that holds its name
// in clear, by an erasure key the masker derives of its value, keeps it; and red with a held candidate kept in the batch where no deletion added.
test('@lesson a candidate a thread\'s row holds by an erasure key of its name, which the masker derives of its value, is kept, and let go of the batch', async () => {
    const w = await withABatch([H]);
    await threadOf(s, { projectId: w.projectId, clusterId: 's1' } as StageWorld, { kind: 'subject', id: w.member }, [{ text: 'TEST A name in clear.', row: { erasure_keys: [H_KEY] } }]);
    assert.deepEqual(await retireBatch(s.db, MASKER, (await owedRetirement(s.db, '', new Date(AT)))!, new Date(AT), signal()), { retired: 0, held: 1 });
    assert.equal(await registered(w, H), true);
    assert.deepEqual(await batchOf(w), { retiring: [], due: null, attempts: 0, available: null }, 'let go: no deletion added to the batch since it was read');
});

// @lesson -- red with a candidate tested under the registry's type alone (identityRetirement.ts, servePart; nameTags.ts, tagsOfIdentity): a name that a
// statement's row writes under the type its line gave is retired while that row still holds it, its writing left with no identity.
test('@lesson a candidate that a row holds under another of the names\' types than the registry\'s is held', async () => {
    const w = await withABatch([H]);
    await threadOf(s, { projectId: w.projectId, clusterId: 's1' } as StageWorld, { kind: 'subject', id: w.member }, [{ text: `TEST CARD [LOCATION_${H}].`, row: { tags: [`[LOCATION_${H}]`] } }]);
    assert.deepEqual(await retireBatch(s.db, MASKER, (await owedRetirement(s.db, '', new Date(AT)))!, new Date(AT), signal()), { retired: 0, held: 1 });
    assert.equal(await registered(w, H), true);
});

// @lesson -- red with a confirmation adding the identities of a fact its asker may not forget (chatDeletions.ts, forgetProposed's `permitted`),
// none of its units' (bornOf), or the deletions' runner told nothing of the batch, or told twice.
test('@lesson a fact forgotten adds the identities its units name to the day\'s batch, of the facts its asker may forget alone, the deletions\' runner told', async (t) => {
    const w = await classesWorld(s, 'forget', [[H, 'PERSON'], [Y, 'PERSON']]);
    const [own, others] = [`doc_${'c1'.repeat(16)}`, `doc_${'c2'.repeat(16)}`];
    await s.db.transaction(async (tx) => {
        for (const [documentId, owner, id] of [[own, w.member, H], [others, w.owner, Y]] as const) {
            await tx.execute(sql`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version, version, stage, version_at,
                version_ticket, speaker, source, source_fingerprint, erasure_mark)
                VALUES (${w.projectId}, 's1', ${documentId}, 'subject', ${owner}, ${`mem_${documentId.slice(4)}`}, 1, 1, 1, now(), 1, 'person', 'said', ${'5e'.repeat(32)}, '{1,1,0}')`);
            await tx.execute(sql`UPDATE core.documents SET source_fingerprint = core.source_fingerprint(project_id, document_id) WHERE project_id = ${w.projectId} AND document_id = ${documentId}`);
            await tx.execute(sql`INSERT INTO core.vocabulary_units (project_id, document_id, page, audience_space, audience_owner_kind, audience_owner_id, audience_published, ids)
                VALUES (${w.projectId}, ${documentId}, 1, 's1', 'subject', ${owner}, false, ${sql.param([id])}::text[])`);
        }
    });
    const [told, marks]: [string[], string[]] = [[], []];
    const listening = await s.sql.listen(DELETIONS_CHANNEL, (payload) => { told.push(payload); });
    const marking = await s.sql.listen('lesson_marks', (payload) => { marks.push(payload); });
    t.after(async () => { await listening.unlisten(); await marking.unlisten(); });
    // A turn whose answer proposed both forgotten, its asker the member.
    const turn = `0${'c3'.repeat(15)}c`;
    const forget = [own, others].map((id) => ({ id, text: 'TEST A fact.', forgetBy: 'you' }));
    const thread = await threadOf(s, { projectId: w.projectId, clusterId: 's1' } as StageWorld, { kind: 'subject', id: w.member }, [{ text: 'TEST Forget them.', familyId: turn, answer: 'Proposed.',
        answerRow: { answer: { member: { text: 'Proposed.' }, memory: { offered: true, remembered: [], forget } } } }]);
    const forgetting = await forgetProposed(s.db, {
        projectId: w.projectId, spaceId: 's1', conversationId: thread.conversationId, message: turn, ids: [own, others], owner: { kind: 'subject', id: w.member },
        administers: false, at: new Date(AT),
    });
    // Every notice of its commit handed: a mark notified after it, on the same connection, comes last.
    await s.sql`SELECT pg_catalog.pg_notify('lesson_marks', 'forgotten')`;
    while (!marks.includes('forgotten')) await new Promise((resolve) => setTimeout(resolve, 2));
    assert.equal(told.length, 1, 'the deletions\' runner told once');
    assert.deepEqual(forgetting, { found: 'answer', forgetting: { forgotten: [own], notForgotten: [{ id: others, why: 'not_permitted' }] } });
    assert.deepEqual(await batchOf(w), { retiring: [H], due: new Date(AT + RETIREMENT_PERIOD_MS), attempts: 0, available: null });
});

// @lesson -- red with a person's erasure leaving her ids in the batch (stepAsks.ts, askedStep's `erased`; identityClasses.ts), taking another's,
// moving the batch's day, failures or pause, or a batch she leaves empty never let go at its day's pass (identityRetirement.ts, dayDecided).
test('@lesson a person\'s erasure takes her ids out of the day\'s batch, the others\' kept with its day, its failures and its pause; a batch she leaves empty is let go at its day\'s pass', async () => {
    const w = await withABatch([H, Y]);
    await s.sql`UPDATE core.identity_steps SET retire_attempts = 2, retire_available_at = ${new Date(AT + 5_000)} WHERE project_id = ${w.projectId}`;
    const erase = (id: string) => eraseIdentities(s.db, classesDouble(), { projectId: w.projectId, tags: [`[PERSON_${id}]`], erasureKeys: [], pieceKeys: [] }, [id], NO_SOURCES,
        { keep: async () => {} });
    await erase(H);
    assert.deepEqual(await batchOf(w), { retiring: [Y], due: new Date(AT), attempts: 2, available: new Date(AT + 5_000) });
    await erase(Y);
    assert.deepEqual(await batchOf(w), { retiring: [], due: new Date(AT), attempts: 2, available: new Date(AT + 5_000) }, 'empty, its day kept for its pass');
    assert.equal(await owedRetirement(s.db, '', new Date(AT + 4_999)), null, 'within its pause: not owed');
    const at = new Date(AT + 5_000);
    assert.deepEqual(await retireBatch(s.db, MASKER, (await owedRetirement(s.db, '', at))!, at, signal()), { retired: 0, held: 0 });
    assert.deepEqual(await batchOf(w), { retiring: [], due: null, attempts: 0, available: null }, 'its pass found it empty: let go');
});

// @lesson -- red with a failed batch not put off (deletionRunner.ts, retire), put off on another row or for another pause than its failures in a
// row say, taken again before its pause ends, never after it (owedRetirement's pause; deletions.ts, nextDeletionDue's `retiring`), or the masker
// not told of what it retired (retire's `emptied`).
test('@lesson the deletions\' runner puts off a batch that fails on its project\'s row for its pause, said in a line, takes it not again before the pause ends, doubles it at a failure again, and serves it after', async (t) => {
    const own = await createScratchDatabase({ client: 'product' });
    t.after(() => own.drop());
    const w = await withABatch([H], own);
    const clock = { at: AT - 1_000 };
    const off: Array<Record<string, unknown>> = [];
    const logger = createCoreLogger({ sink: { write: (text: string) => {
        const { message, work, attempts, pauseMs } = JSON.parse(text) as Record<string, unknown>;
        if (message === 'work_put_off') off.push({ work, attempts, pauseMs });
    } } });
    let failing = true;
    const told: string[] = [];
    const masker = { ...UNTOLD, ...MASKER, erasureHandles: async (request: Parameters<RetirementMasker['erasureHandles']>[0], ...rest: unknown[]) => {
        if (failing) throw new Error('TEST the masker is away');
        return MASKER.erasureHandles(request, ...(rest as [AbortSignal]));
    }, erasureForget: async ({ workspace }: { readonly workspace: string }) => { told.push(workspace); return { sessions: 0 }; } };
    const runner = createDeletionRunner({ database: { db: own.db } as DatabaseHandle, masker, now: () => clock.at, logger });
    t.after(() => runner.close());
    const due = async () => earliestDue(await nextDeletionDue(own.db, END_USER_KEPT_MS));
    await runner.pass();
    assert.deepEqual([off.length, (await batchOf(w, own)).attempts, await due()], [0, 0, AT], 'not yet due: not taken, the timer armed for its day');
    clock.at = AT;
    await runner.pass();
    const pauseMs = pauseAfter(ERASURE_PAUSE_MS, 1);
    assert.deepEqual(off, [{ work: 'retiring_identities', attempts: 1, pauseMs }]);
    assert.deepEqual(await batchOf(w, own), { retiring: [H], due: new Date(AT), attempts: 1, available: new Date(AT + pauseMs) });
    assert.equal(await due(), AT + pauseMs, 'the timer armed for its pause\'s end');
    assert.equal(await owedRetirement(own.db, '', new Date(AT + pauseMs - 1)), null, 'within its pause: not owed');
    clock.at = AT + pauseMs - 1;
    await runner.pass();
    assert.deepEqual([off.length, await registered(w, H, own)], [1, true], 'within its pause: not taken again');
    // Failed again past it: its pause doubled.
    clock.at = AT + pauseMs;
    await runner.pass();
    const again = pauseAfter(ERASURE_PAUSE_MS, 2);
    assert.deepEqual(off.at(-1), { work: 'retiring_identities', attempts: 2, pauseMs: again });
    assert.deepEqual(await batchOf(w, own), { retiring: [H], due: new Date(AT), attempts: 2, available: new Date(AT + pauseMs + again) });
    failing = false;
    clock.at = AT + pauseMs + again;
    await runner.pass();
    assert.deepEqual([await registered(w, H, own), await batchOf(w, own)], [false, { retiring: [], due: null, attempts: 0, available: null }], 'past it: served');
    assert.deepEqual(told, [w.projectId], 'the masker told once of the project whose identity it retired, as every deletion tells it');
});

// @lesson -- red with a pass that reads the batches due whenever one waits (deletionRunner.ts, passOnce's `retiring`): a batch not yet due costs a
// pass no statement more than its read of what is due and its timer's.
test('@lesson a pass of the deletions where a batch waits, not yet due, reads what is due and arms its timer, two statements, and reads no batch', async (t) => {
    const own = await createScratchDatabase({ client: 'product' });
    t.after(() => own.drop());
    const url = new URL(maintenanceUrl());
    url.pathname = `/${own.name}`;
    const log = await statementLog(url.toString());
    t.after(() => log.close());
    const database = connectDatabase(log.url, { max: 1 });
    t.after(() => database.close());
    await withABatch([H], own);
    const runner = createDeletionRunner({ database, masker: UNTOLD, now: () => AT - 1_000 });
    t.after(() => runner.close());
    log.clear();
    await runner.pass();
    assert.equal(log.statements().filter((text) => !/pg_catalog\.pg_type/u.test(text)).length, 2);
});

/** A masker refusing, as the masker's readers do, a call that names more than MAX_ERASURE_IDENTITIES identities (services/masker/src/server/readers.ts). */
const bounded = (n: number): void => { if (n > MAX_ERASURE_IDENTITIES) throw new Error(`TEST a call of ${n} identities, past the masker's bound`); };
const BOUNDED: RetirementMasker = {
    ...MASKER,
    erasureHandles: async (request, ...rest) => { bounded(request.identities.length); return MASKER.erasureHandles(request, ...rest); },
    identityClasses: async (request, ...rest) => { bounded(request.operation?.kind === 'erasure' ? request.operation.identities.length : 0); return MASKER.identityClasses(request, ...rest); },
};

// @lesson -- red with a batch's candidates sent in one call past the masker's bound (identityRetirement.ts, retireBatch's parts): refused at each
// try, the batch would never end; and red with the rest of a batch whose later part failed due a period later (dayDecided's `last`).
test('@lesson a batch of more candidates than a call to the masker takes is served a part at a time to its end: each nothing holds retired, the batch let go; a part that fails ends it, the parts before let go, the rest due at its day', async (t) => {
    const own = await createScratchDatabase({ client: 'product' });
    t.after(() => own.drop());
    const ids = Array.from({ length: MAX_ERASURE_IDENTITIES + 1 }, (_, n) => `1e${n.toString(16).padStart(14, '0')}`);
    const w = await classesWorld(own, 'parts', ids.map((id) => [id, 'PERSON'] as const));
    await own.sql`INSERT INTO core.entity_values (project_id, cluster_id, entity_id, ciphertext)
        SELECT ${w.projectId}, 's1', i.id, ${VALUE} FROM pg_catalog.unnest(${ids}::text[]) AS i(id)`;
    await added(own.db, w.projectId, ids, AT - RETIREMENT_PERIOD_MS);
    let calls = 0;
    const secondRefused: RetirementMasker = {
        ...BOUNDED,
        erasureHandles: async (request, ...rest) => { calls += 1; if (calls === 2) throw new Error('TEST the second part refused'); return BOUNDED.erasureHandles(request, ...rest); },
    };
    const later = new Date(AT + 60_000);
    await assert.rejects(retireBatch(own.db, secondRefused, (await owedRetirement(own.db, '', later))!, later, signal()), /second part refused/u);
    assert.deepEqual(await batchOf(w, own), { retiring: ids.slice(MAX_ERASURE_IDENTITIES), due: new Date(AT), attempts: 0, available: null },
        'the first part retired and let go, the rest due at the batch\'s day');
    assert.deepEqual(await retireBatch(own.db, BOUNDED, (await owedRetirement(own.db, '', later))!, later, signal()), { retired: 1, held: 0 });
    assert.deepEqual(await batchOf(w, own), { retiring: [], due: null, attempts: 0, available: null });
    const [{ left }] = await own.sql<Array<{ left: number }>>`SELECT count(*)::int AS left FROM core.entity_identity WHERE project_id = ${w.projectId}`;
    assert.equal(left, 0, 'every one retired');
});

// @lesson -- red with a batch kept on its project's row, an array a project (identityRetirement.ts, core.retiring_identities): the row grows with
// every candidate, every addition and every part writing it whole; and red with a page read past a call's bound (pageOf's LIMIT) or a candidate
// a part kept read again by the next page (its key past the last part's), a call refused or a candidate asked twice.
test('@lesson a batch of two parts\' candidates and one more keeps them in rows, its project\'s row as wide with every one as with one; read a page by its key at a time, each candidate asked of the masker once, one a part kept among them, a part a call\'s bound at most, each part an erasure that moves the mark once', async (t) => {
    const own = await createScratchDatabase({ client: 'product' });
    t.after(() => own.drop());
    const w = await stageWorld(own);
    const ids = Array.from({ length: 2 * MAX_ERASURE_IDENTITIES + 1 }, (_, n) => `3e${n.toString(16).padStart(14, '0')}`);
    await own.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment)
        SELECT ${w.projectId}, i.id, 'name', 'PERSON', pg_catalog.repeat(i.id, 4) FROM pg_catalog.unnest(${ids}::text[]) AS i(id)`;
    await own.sql`INSERT INTO core.entity_values (project_id, cluster_id, entity_id, ciphertext)
        SELECT ${w.projectId}, ${w.clusterId}, i.id, ${VALUE} FROM pg_catalog.unnest(${ids}::text[]) AS i(id)`;
    const tags = ids.map((id) => `[PERSON_${id}]`);
    const [first, rest] = [turnId(), turnId()];
    const thread = await threadOf(own, w, { kind: 'subject', id: w.writer }, [{ text: `TEST ${tags[0]} asked.`, familyId: first, row: { tags: [tags[0]] } },
        { text: `TEST ${tags.slice(1).join(' ')} asked.`, familyId: rest, row: { tags: tags.slice(1) } }]);
    // A row that keeps the first, which a deletion adds again while the first part is served: kept, past the next page's key.
    await threadOf(own, w, { kind: 'subject', id: w.member }, [{ text: `TEST ${tags[0]} stays.`, row: { tags: [tags[0]] } }]);
    const deletion = { projectId: w.projectId, spaceId: w.clusterId, conversationId: thread.conversationId, at: new Date(AT), audited: null };
    const width = async () => (await own.sql<Array<{ width: number }>>`SELECT pg_catalog.pg_column_size(s.*) AS width FROM core.identity_steps s WHERE s.project_id = ${w.projectId}`)[0]!.width;
    assert.equal((await deleteMessage(own.db, { ...deletion, message: first })).deleted, true);
    const one = await width();
    assert.equal((await deleteMessage(own.db, { ...deletion, message: rest })).deleted, true);
    assert.equal(await width(), one, 'the project\'s row as wide with every candidate as with one');
    const url = new URL(maintenanceUrl());
    url.pathname = `/${own.name}`;
    const log = await statementLog(url.toString());
    t.after(() => log.close());
    const database = connectDatabase(log.url, { max: 1 });
    t.after(() => database.close());
    const asked: string[] = [];
    const recording: RetirementMasker = { ...BOUNDED, erasureHandles: async (request, ...more) => {
        if (asked.length === 0) await added(own.db, w.projectId, [ids[0]!], AT + RETIREMENT_PERIOD_MS);
        asked.push(...request.identities.map((i) => i.id));
        return BOUNDED.erasureHandles(request, ...more);
    } };
    const mark = await markOf(own, w);
    const day = new Date(AT + RETIREMENT_PERIOD_MS);
    const owed = await owedRetirement(own.db, '', day);
    log.clear();
    assert.deepEqual(await retireBatch(database.db, recording, owed!, day, signal()), { retired: ids.length - 1, held: 1 });
    assert.deepEqual([...asked].sort(), ids, 'each asked once, in calls of the bound at most');
    assert.equal(log.statements().filter((text) => /AND r\.identity_id > \$\d+ ORDER BY r\.identity_id LIMIT/u.test(text)).length, 3, 'three pages, each read by its key');
    assert.equal(await markOf(own, w), mark + 3, 'one erasure of identities a part, the mark moved at each (declared)');
    assert.deepEqual(await batchOf(w, own), { retiring: [ids[0]], due: new Date(day.getTime() + RETIREMENT_PERIOD_MS), attempts: 0, available: null }, 'the one kept, due a day after');
});

// @lesson -- red with a held candidate let go where no deletion added to the batch since its page was read, the batch's whole (identityRetirement.ts,
// letGo at each candidate's addition): a deletion that adds one candidate again keeps every other the page read for another day.
test('@lesson a candidate a deletion adds again while its batch is served is kept for the next day, and another the page read, which a row held and no deletion added again, is let go: the next day\'s batch asks the first alone', async (t) => {
    const own = await createScratchDatabase({ client: 'product' });
    t.after(() => own.drop());
    const w = await stageWorld(own);
    const [first, second] = ['2a2a2a2a2a2a2a2a', '2b2b2b2b2b2b2b2b'];
    const tag = (id: string) => `[PERSON_${id}]`;
    for (const id of [first, second]) {
        await own.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${w.projectId}, ${id}, 'name', 'PERSON', ${id.repeat(4)})`;
        await own.sql`INSERT INTO core.entity_values (project_id, cluster_id, entity_id, ciphertext) VALUES (${w.projectId}, ${w.clusterId}, ${id}, ${VALUE})`;
    }
    const writer = { kind: 'subject' as const, id: w.writer };
    // A thread that keeps both; one whose deletion begins the batch; and a turn naming the second alone.
    await threadOf(own, w, writer, [{ text: `TEST ${tag(first)} and ${tag(second)} stay.`, row: { tags: [tag(first), tag(second)] } }]);
    const both = await threadOf(own, w, writer, [{ text: `TEST ${tag(first)} and ${tag(second)} asked.`, row: { tags: [tag(first), tag(second)] } }]);
    const turn = turnId();
    const again = await threadOf(own, w, writer, [{ text: `TEST ${tag(second)} asked again.`, familyId: turn, row: { tags: [tag(second)] } }]);
    const deletion = { projectId: w.projectId, spaceId: w.clusterId, at: new Date(AT), audited: null };
    assert.equal((await deleteConversation(own.db, { ...deletion, conversationId: both.conversationId })).deleted, true);
    const asked: string[][] = [];
    const masker: RetirementMasker = { ...MASKER, erasureHandles: async (request) => {
        asked.push(request.identities.map((i) => i.id));
        return { identities: request.identities.map((i) => ({ id: i.id, erasureKeys: [], pieceKeys: [] })) };
    } };
    const { relay, db } = await heldAt(t, own, { holding: 'cancel', holdingText: 'UPDATE core.identity_steps s SET retir' });
    relay.hold(true);
    const day = new Date(AT + RETIREMENT_PERIOD_MS);
    const serving = retireBatch(db, masker, (await owedRetirement(own.db, '', day))!, day, signal());
    await relay.nextHeld();
    // Both tested held, their letting go held: a deletion takes the turn naming the second alone, and adds it again.
    assert.equal((await deleteMessage(own.db, { ...deletion, at: day, conversationId: again.conversationId, message: turn })).deleted, true);
    relay.hold(false);
    relay.release();
    assert.deepEqual(await serving, { retired: 0, held: 2 });
    assert.deepEqual(asked, [[first, second]]);
    const next = new Date(day.getTime() + RETIREMENT_PERIOD_MS);
    await retireBatch(own.db, masker, (await owedRetirement(own.db, '', next))!, next, signal());
    assert.deepEqual(asked.slice(1), [[second]], 'the next day\'s batch asks the second alone: the first, held and added again by none, was let go');
});

// @lesson -- red with a candidate let go where a row held it when tested, whose last row a deletion took and added again before the batch let it
// go (identityRetirement.ts, letGo at the addition read; stepAsks.ts, batchAdded's `addition`): that addition changed no id, and the candidate
// would never be retired; and red with a lock the deletion waits on while the batch tests.
test('@lesson a candidate a row held when tested, whose last row a deletion took and added again before the batch let it go, is kept for the next day; the deletion waited for no lock of the batch', async (t) => {
    const own = await createScratchDatabase({ client: 'product' });
    t.after(() => own.drop());
    const w = await stageWorld(own);
    // Y a person of the registry kept keyless, so that its tag alone tests it, and a thread's turn alone naming it.
    await own.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${w.projectId}, ${Y}, 'name', 'PERSON', ${Y.repeat(4)})`;
    await own.sql`INSERT INTO core.entity_canonicals (project_id, entity_id, sealed, checked) VALUES (${w.projectId}, ${Y}, NULL, 0)`;
    const thread = await threadOf(own, w, { kind: 'subject', id: w.writer }, [{ text: `TEST [PERSON_${Y}] asked.`, row: { tags: [`[PERSON_${Y}]`] } }]);
    await added(own.db, w.projectId, [Y], AT - RETIREMENT_PERIOD_MS);
    const { relay, db } = await heldAt(t, own, { holding: 'cancel', holdingText: 'DELETE FROM core.retiring_identities r USING step p' });
    relay.hold(true);
    const at = new Date(AT + 1_000);
    const serving = retireBatch(db, MASKER, (await owedRetirement(own.db, '', at))!, at, signal());
    await relay.nextHeld();
    // Y tested held, its letting go held: the thread's deletion takes Y's last row and adds Y again, a candidate already waiting.
    const deleting = deleteConversation(own.db, { projectId: w.projectId, spaceId: w.clusterId, conversationId: thread.conversationId, at, audited: null });
    assert.equal((await within(deleting, 10_000, null))?.deleted, true, 'the deletion waited for nothing of the batch');
    relay.release();
    assert.deepEqual(await serving, { retired: 0, held: 1 });
    assert.deepEqual(await batchOf(w, own), { retiring: [Y], due: new Date(at.getTime() + RETIREMENT_PERIOD_MS), attempts: 0, available: null }, 'Y kept for the next day');
});

// @lesson -- red with a candidate's addition stamped by a number another addition may repeat (stepAsks.ts, batchAdded's `addition`, the adding
// transaction's id): one another runner let go and a deletion added again while a batch was served, its stamp the one read again, is let go.
test('@lesson a candidate another runner let go and a deletion added again while a batch was served is kept: its addition is another transaction\'s', async (t) => {
    const own = await createScratchDatabase({ client: 'product' });
    t.after(() => own.drop());
    const w = await withABatch([Z], own);
    const { relay, db } = await heldAt(t, own, { holding: 'cancel', holdingText: 'DELETE FROM core.retiring_identities r USING step p' });
    relay.hold(true);
    const at = new Date(AT + 1_000);
    const serving = retireBatch(db, MASKER, (await owedRetirement(own.db, '', at))!, at, signal());
    await relay.nextHeld();
    // Another runner lets Z go, as its page read it, and a deletion adds it again.
    await own.sql`DELETE FROM core.retiring_identities WHERE project_id = ${w.projectId} AND identity_id = ${Z}`;
    await added(own.db, w.projectId, [Z], at.getTime());
    relay.release();
    assert.deepEqual(await serving, { retired: 0, held: 0 });
    assert.deepEqual(await batchOf(w, own), { retiring: [Z], due: new Date(at.getTime() + RETIREMENT_PERIOD_MS), attempts: 0, available: null }, 'added again: kept');
});

// @lesson -- red with the batch's day decided in a statement that read its candidates before it held the project's row (identityRetirement.ts,
// dayDecided after letGo): a candidate a deletion added while the last part waited for that row is left with no day, and never served.
test('@lesson a candidate a deletion adds while the batch\'s last part waits for its project\'s row keeps the batch due a period after it: no candidate is left with no day', async (t) => {
    const own = await createScratchDatabase({ client: 'product' });
    t.after(() => own.drop());
    const w = await withABatch([Z], own);
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let holding: () => void = () => {};
    const held = new Promise<void>((resolve) => { holding = resolve; });
    const at = new Date(AT + 1_000);
    // A deletion that adds Y, the project's row held to its commit.
    const adding = own.db.transaction(async (tx) => {
        await added(tx, w.projectId, [Y], at.getTime());
        holding();
        await gate;
    });
    await held;
    const serving = retireBatch(own.db, MASKER, (await owedRetirement(own.db, '', at))!, at, signal());
    await lockWaits(t, own, 1, 'the last part waits for the project\'s row', serving);
    release();
    await adding;
    assert.deepEqual(await serving, { retired: 0, held: 0 });
    assert.deepEqual(await batchOf(w, own), { retiring: [Y], due: new Date(at.getTime() + RETIREMENT_PERIOD_MS), attempts: 0, available: null }, 'Y due a period after the pass');
});

// @lesson -- red with a batch's letting go, or a deletion's addition, that takes a candidate's row before its project's (identityRetirement.ts, letGo's
// `let` reading `step`; stepAsks.ts, batchAdded's candidates reading `project_row`): beside the other, which takes the project's row and then that
// candidate, the two wait on each other, 40P01.
test('@lesson a deletion adding again a candidate the batch lets go, and the batch, each first in turn, the project\'s row taken before the candidate: neither is broken off, and the candidate is kept', async (t) => {
    const own = await createScratchDatabase({ client: 'product' });
    t.after(() => own.drop());
    const w = await withABatch([Z], own);
    const at = new Date(AT + 1_000);
    // The deletion first, its statements one at a time: the project's row held, then the candidate added, told first of a wait that closes a circle.
    const deletion = await own.sql.reserve();
    try {
        await deletion`BEGIN`;
        await deletion`SET LOCAL deadlock_timeout = '10ms'`;
        await deletion`INSERT INTO core.identity_steps AS s (project_id, available_at, requested, served, retire_due_at) VALUES (${w.projectId}, ${new Date(at)}, 0, 0, ${new Date(at.getTime() + RETIREMENT_PERIOD_MS)})
            ON CONFLICT (project_id) DO UPDATE SET retire_due_at = coalesce(s.retire_due_at, excluded.retire_due_at)`;
        const serving = retireBatch(own.db, MASKER, (await owedRetirement(own.db, '', at))!, at, signal());
        await lockWaits(t, own, 1, 'the batch\'s letting go waits for the project\'s row', serving);
        await deletion`INSERT INTO core.retiring_identities AS r (project_id, identity_id, addition) VALUES (${w.projectId}, ${Z}, pg_catalog.pg_current_xact_id()::text::int8)
            ON CONFLICT (project_id, identity_id) DO UPDATE SET addition = excluded.addition`;
        await deletion`COMMIT`;
        assert.deepEqual(await serving, { retired: 0, held: 0 });
    } finally {
        deletion.release();
    }
    assert.deepEqual((await batchOf(w, own)).retiring, [Z], 'added again while it was let go: kept');
    // The batch first, its letting go one statement at a time: the project's row held, then the candidate; the deletion's addition waits for the row.
    const batch = await own.sql.reserve();
    try {
        await batch`BEGIN`;
        await batch`SET LOCAL deadlock_timeout = '10ms'`;
        await batch`UPDATE core.identity_steps s SET retire_attempts = 0 WHERE s.project_id = ${w.projectId}`;
        const adding = added(own.db, w.projectId, [Z], at.getTime());
        await lockWaits(t, own, 1, 'the deletion\'s addition waits for the project\'s row', adding);
        await batch`DELETE FROM core.retiring_identities r WHERE r.project_id = ${w.projectId} AND r.identity_id = ${Z}`;
        await batch`COMMIT`;
        await adding;
    } finally {
        batch.release();
    }
    assert.deepEqual((await batchOf(w, own)).retiring, [Z], 'let go, then added again: kept');
});

// @lesson -- red with a batch's failures cleared before its erasure of identities, which may still fail (identityRetirement.ts, letGo's `served`):
// a batch failing there is put off for its second pause at each try, never doubling, its erasure moving the project's mark at each.
test('@lesson a batch whose erasure of identities fails after it let go of what it read keeps its failures in a row: its pause doubles', async (t) => {
    const own = await createScratchDatabase({ client: 'product' });
    t.after(() => own.drop());
    // Y kept keyless and held by no row, to be retired; Z an id the registry never held, let go first.
    const w = await withABatch([Y, Z], own);
    await own.sql`INSERT INTO core.entity_canonicals (project_id, entity_id, sealed, checked) VALUES (${w.projectId}, ${Y}, NULL, 0)`;
    await own.sql`UPDATE core.identity_steps SET retire_attempts = 2, retire_available_at = ${new Date(AT)} WHERE project_id = ${w.projectId}`;
    const refused = async (): Promise<never> => { throw new Error('TEST the masker is away'); };
    const masker = { ...UNTOLD, ...MASKER, identityClasses: refused, identityStage: refused, identityArchives: refused, erasureForget: async () => ({ sessions: 0 }) } as unknown as DeletionRunnerOptions['masker'];
    const runner = createDeletionRunner({ database: { db: own.db } as DatabaseHandle, masker, now: () => AT });
    t.after(() => runner.close());
    await runner.pass();
    assert.deepEqual(await batchOf(w, own), { retiring: [Y], due: new Date(AT), attempts: 3, available: new Date(AT + pauseAfter(ERASURE_PAUSE_MS, 3)) },
        'Z let go, Y put off for its third pause in a row');
});

// @lesson -- red with a batch's call to the masker bounded by the runner's end alone (deletionRunner.ts, retire's `within`): a call that never
// answers holds the deletions' pass, and every purge behind it, until the worker stops.
test('@lesson a batch\'s call to the masker that never answers ends at its own time out: the batch put off, the pass over', async (t) => {
    const own = await createScratchDatabase({ client: 'product' });
    t.after(() => own.drop());
    const w = await withABatch([H], own);
    const CALL_MS = 300;
    const silent = (_request: never, signal: AbortSignal): Promise<never> => new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('TEST the call ended at its time out')), { once: true });
    });
    const masker = { ...UNTOLD, ...MASKER, erasureHandles: silent, erasureForget: async () => ({ sessions: 0 }) } as unknown as DeletionRunnerOptions['masker'];
    const runner = createDeletionRunner({ database: { db: own.db } as DatabaseHandle, masker, now: () => AT, maskerMs: CALL_MS });
    t.after(() => runner.close());
    assert.notEqual(await within(runner.pass(), CALL_MS * 20, 'still waiting'), 'still waiting', 'the pass over within its call\'s time out');
    assert.deepEqual(await batchOf(w, own), { retiring: [H], due: new Date(AT), attempts: 1, available: new Date(AT + pauseAfter(ERASURE_PAUSE_MS, 1)) });
});

// @lesson -- red with a batch whose later part failed telling the masker nothing of what its earlier parts retired (deletionRunner.ts, retire's
// `emptied`, by retireBatch's `retired`): the masker's sessions would keep what they hold of those identities until their idle end.
test('@lesson a batch whose second part fails is put off, and the masker told of the identities its first part retired', async (t) => {
    const own = await createScratchDatabase({ client: 'product' });
    t.after(() => own.drop());
    const ids = Array.from({ length: MAX_ERASURE_IDENTITIES + 1 }, (_, n) => `1f${n.toString(16).padStart(14, '0')}`);
    const w = await classesWorld(own, 'told', ids.map((id) => [id, 'PERSON'] as const));
    await own.sql`INSERT INTO core.entity_values (project_id, cluster_id, entity_id, ciphertext)
        SELECT ${w.projectId}, 's1', i.id, ${VALUE} FROM pg_catalog.unnest(${ids}::text[]) AS i(id)`;
    await added(own.db, w.projectId, ids, AT - RETIREMENT_PERIOD_MS);
    let calls = 0;
    const told: string[] = [];
    const masker = {
        ...UNTOLD, ...BOUNDED,
        erasureHandles: async (request: Parameters<RetirementMasker['erasureHandles']>[0], ...rest: unknown[]) => {
            calls += 1;
            if (calls === 2) throw new Error('TEST the second part refused');
            return BOUNDED.erasureHandles(request, ...(rest as [AbortSignal]));
        },
        erasureForget: async ({ workspace }: { readonly workspace: string }) => { told.push(workspace); return { sessions: 0 }; },
    } as unknown as DeletionRunnerOptions['masker'];
    const runner = createDeletionRunner({ database: { db: own.db } as DatabaseHandle, masker, now: () => AT });
    t.after(() => runner.close());
    await runner.pass();
    assert.deepEqual(await batchOf(w, own), { retiring: ids.slice(MAX_ERASURE_IDENTITIES), due: new Date(AT), attempts: 1, available: new Date(AT + pauseAfter(ERASURE_PAUSE_MS, 1)) });
    assert.deepEqual(told, [w.projectId], 'the masker told of what the first part retired');
});

// @lesson -- red with a batch's erasure of identities asking no upkeep of what it took (identityRetirement.ts, servePart's keep): a dead version, an
// index entry or a statistic keeps the identity it retired.
test('@lesson once its upkeep is served, a batch that retired an identity leaves no row version, index entry, dead item or statistic of it', async (t) => {
    const own = await createScratchDatabase({ client: 'product' });
    t.after(() => own.drop());
    const w = await withABatch([H], own);
    assert.deepEqual(await retireBatch(own.db, MASKER, (await owedRetirement(own.db, '', new Date(AT)))!, new Date(AT), signal()), { retired: 1, held: 0 });
    await upkeepServed(t, own);
    await own.sql`ANALYZE`;
    const tables = (await own.sql<Array<{ relname: string }>>`SELECT relname FROM pg_catalog.pg_class WHERE relnamespace = 'core'::regnamespace AND relkind = 'r'`)
        .map((r) => r.relname);
    assert.deepEqual(await deadLeft(own, tables.filter((table) => table !== 'upkeep_asks')), {}, 'no dead version, no dead item');
    assert.deepEqual(await itemsHolding(own, tables.filter((table) => table !== 'upkeep_asks'), [H]), [], 'no row version nor index entry');
    assert.deepEqual(await statisticsHolding(own, [H]), [], 'no statistic');
});

// @lesson -- red with a batch's calls to the masker sharing one time out (deletionRunner.ts, retire's `retiring`): calls each within it that pass it
// together fail the batch at each try, where a person's erasure bounds each call.
test('@lesson each call a batch makes to the masker has its own time out: calls each within it, that pass it together, serve the batch', async (t) => {
    const own = await createScratchDatabase({ client: 'product' });
    t.after(() => own.drop());
    const w = await withABatch([H], own);
    const CALL_MS = 400;
    /** A call answered once 60% of its time out passed, or ended where its signal is. */
    const slow = <A extends unknown[], R>(call: (request: never, signal: AbortSignal, ...rest: A) => Promise<R>) => async (request: never, signal: AbortSignal, ...rest: A): Promise<R> => {
        await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(resolve, CALL_MS * 0.6);
            signal.addEventListener('abort', () => { clearTimeout(timer); reject(new Error('TEST the call ended at its time out')); }, { once: true });
        });
        return call(request, signal, ...rest);
    };
    const masker = {
        ...UNTOLD, erasureForget: async () => ({ sessions: 0 }), erasureHandles: slow(MASKER.erasureHandles as never), identityClasses: slow(MASKER.identityClasses as never),
        identityStage: slow(MASKER.identityStage as never), identityArchives: slow(MASKER.identityArchives as never),
    } as unknown as DeletionRunnerOptions['masker'];
    const runner = createDeletionRunner({ database: { db: own.db } as DatabaseHandle, masker, now: () => AT, maskerMs: CALL_MS });
    t.after(() => runner.close());
    await runner.pass();
    assert.deepEqual([await registered(w, H, own), await batchOf(w, own)], [false, { retiring: [], due: null, attempts: 0, available: null }], 'served, none put off');
});

// @lesson -- red with a chat's deletion that adds to its project's batch telling the deletions' runner nothing (stepAsks.ts, batchAdded's `told`): an
// idle runner arms no timer for the batch's day.
test('@lesson a turn\'s deletion that adds an identity to its project\'s batch tells the deletions\' runner at its commit; one that adds none tells it nothing', async (t) => {
    const w = await stageWorld(s);
    const told: string[] = [];
    const marks: string[] = [];
    const listening = await s.sql.listen(DELETIONS_CHANNEL, (payload) => { told.push(payload); });
    const marking = await s.sql.listen('lesson_marks', (payload) => { marks.push(payload); });
    t.after(async () => { await listening.unlisten(); await marking.unlisten(); });
    /** Every notice of a commit before it handed: a mark notified after it, on the same connection, comes last. */
    const settled = async (mark: string) => {
        await s.sql`SELECT pg_catalog.pg_notify('lesson_marks', ${mark})`;
        while (!marks.includes(mark)) await new Promise((resolve) => setTimeout(resolve, 2));
    };
    const [naming, plain] = [turnId(), turnId()];
    const thread = await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: `TEST [PERSON_${Y}] asked.`, familyId: naming, row: { tags: [`[PERSON_${Y}]`] } },
        { text: 'TEST Nobody asked.', familyId: plain }]);
    const deletion = { projectId: w.projectId, spaceId: w.clusterId, conversationId: thread.conversationId, at: new Date(AT), audited: null };
    assert.equal((await deleteMessage(s.db, { ...deletion, message: plain })).deleted, true);
    await settled('1');
    assert.equal(told.length, 0, 'a turn naming none tells it nothing');
    assert.equal((await deleteMessage(s.db, { ...deletion, message: naming })).deleted, true);
    await settled('2');
    assert.equal(told.length, 1, 'a turn naming one tells it once');
});

/** A person's tag of `id`. */
const tag = (id: string): string => `[PERSON_${id}]`;

/** A masker of each candidate's handles by its own id, its tag alone, and the classes' double. */
const BY_ID: RetirementMasker = { ...MASKER, erasureHandles: async (request) => ({ identities: request.identities.map((i) => ({ id: i.id, erasureKeys: [], pieceKeys: [] })) }) };

/** The ids of `n` identities the registry holds, each a name of a person, as a write's masking claims it, with its value in the world's Space. */
async function persons(on: ScratchDatabase, w: StageWorld, n: number): Promise<string[]> {
    const ids = Array.from({ length: n }, () => randomBytes(8).toString('hex'));
    await on.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment)
        SELECT ${w.projectId}, i.id, 'name', 'PERSON', i.commitment FROM ROWS FROM (pg_catalog.unnest(${ids}::text[]), pg_catalog.unnest(${ids.map(commitmentOf)}::text[])) AS i(id, commitment)`;
    await on.sql`INSERT INTO core.entity_values (project_id, cluster_id, entity_id, ciphertext)
        SELECT ${w.projectId}, ${w.clusterId}, i.id, ${VALUE} FROM pg_catalog.unnest(${ids}::text[]) AS i(id)`;
    return ids;
}

/** A record of no document of `ownerId`'s, in the world's Space, naming `id`, under a write of its own: what a writer of the product writes none of. */
async function recordNaming(on: ScratchDatabase, w: StageWorld, ownerId: string, id: string): Promise<void> {
    const [ns, memoryId] = [randomBytes(8).toString('hex'), randomBytes(16).toString('hex')];
    await on.sql`INSERT INTO core.tier3_namespaces ${on.sql({ project_id: w.projectId, cluster_id: w.clusterId, ns, owner_kind: 'family', memory_id: memoryId, masked_by: 'TEST masker' })}`;
    await on.sql`INSERT INTO core.memories (project_id, cluster_id, memory_id, owner_kind, owner_id, memory_type, content, tier3_ns, tags)
        VALUES (${w.projectId}, ${w.clusterId}, ${memoryId}, 'subject', ${ownerId}, 'person', ${`TEST ${tag(id)} kept a record.`}, ${ns}, ${[tag(id)]})`;
}

/** A write received and not staged, its page in flight, queued, naming `id`: its document's deletion ends no page of it, its job's alone names it. */
async function inFlight(on: ScratchDatabase, w: StageWorld, id: string): Promise<void> {
    const page = await receive(on, w, { content: `TEST ${tag(id)} is on its way.` });
    await on.sql`UPDATE core.ingest_jobs SET state = 'queued' WHERE job_id = ${page.jobId}`;
}

// @lesson -- red with a document's deletion adding none of the identities its rows named (storeErasure.ts, deleteDocuments' `born`, deleteSource's last
// statement): a name a conversation's deletion added and its batch let go, a page holding it, is left registered once the page goes, never tested again.
test('@lesson a name a conversation\'s deletion added and its batch let go, a page holding it, is added again by the page\'s deletion, and the next day\'s batch retires it', async (t) => {
    const own = await createScratchDatabase({ client: 'product' });
    t.after(() => own.drop());
    const w = await stageWorld(own);
    const [named] = await persons(own, w, 1) as [string];
    const page = await receive(own, w, { content: `TEST ${tag(named)} paid the harbour fee.` });
    await throughStages(own, w, page, 2, laterDoubles([]));
    const thread = await threadOf(own, w, { kind: 'subject', id: w.writer }, [{ text: `TEST ${tag(named)} asked.`, row: { tags: [tag(named)] } }]);
    assert.equal((await deleteConversation(own.db, { projectId: w.projectId, spaceId: w.clusterId, conversationId: thread.conversationId, at: new Date(AT), audited: null })).deleted, true);
    const day = new Date(AT + RETIREMENT_PERIOD_MS);
    assert.deepEqual(await retireBatch(own.db, BY_ID, (await owedRetirement(own.db, '', day))!, day, signal()), { retired: 0, held: 1 }, 'the control: the page holds it');
    const at = day.getTime() + 60_000;
    assert.deepEqual(await eraseDocument(own.db, { projectId: w.projectId, documentId: page.documentId }, () => new Date(at)), { erased: true });
    const next = new Date(at + RETIREMENT_PERIOD_MS);
    const owed = await owedRetirement(own.db, '', next);
    assert.ok(owed !== null, 'the page\'s deletion added it again, due a day after');
    assert.deepEqual(await retireBatch(own.db, BY_ID, owed!, next, signal()), { retired: 1, held: 0 });
    assert.equal(await registered({ projectId: w.projectId } as ClassesWorld, named, own), false, 'nothing holds it once its page went: retired');
});

// @lesson -- red with a Space's purge adding none of the identities a step of it took (deletions.ts, spaceStep: its document's, its records' of no document;
// SPACE_ROWS' `named`, its threads', its jobs', its URL writings'): an identity its rows alone held is left registered, no batch ever testing it.
test('@lesson a Space purged adds to its project\'s day\'s batch every identity its document, its record of no document, its thread, its page in flight and its URL\'s writing named, due a day after its purge', async (t) => {
    const own = await createScratchDatabase({ client: 'product' });
    t.after(() => own.drop());
    const w = await stageWorld(own);
    const [paged, recorded, said, flying, standing, writing] = await persons(own, w, 6) as [string, string, string, string, string, string];
    const page = await receive(own, w, { content: `TEST ${tag(paged)} signed the lease.` });
    await throughStages(own, w, page, 2, laterDoubles([]));
    await recordNaming(own, w, w.writer, recorded);
    await threadOf(own, w, { kind: 'subject', id: w.writer }, [{ text: `TEST ${tag(said)} asked.`, row: { tags: [tag(said)] } }]);
    await inFlight(own, w, flying);
    const ns = randomBytes(8).toString('hex');
    await own.sql`INSERT INTO core.tier3_namespaces ${own.sql({ project_id: w.projectId, cluster_id: w.clusterId, ns, owner_kind: 'family', memory_id: randomBytes(16).toString('hex'), masked_by: 'TEST masker' })}`;
    await own.sql`INSERT INTO core.url_writings (project_id, ns, writing_id, stands_for) VALUES (${w.projectId}, ${ns}, ${writing}, ${standing})`;
    await own.sql`UPDATE core.clusters SET deleted_at = ${new Date(AT)} WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
    const at = AT + DELETION_KEPT_MS + 1_000;
    assert.deepEqual(await purgeDeletedSpace(own.db, at, INGEST_QUEUE_BATCH, KEEPS), { projectId: w.projectId, spaceId: w.clusterId });
    assert.deepEqual(await batchOf(w, own), { retiring: [paged, recorded, said, flying, standing, writing].sort(), due: new Date(at + RETIREMENT_PERIOD_MS), attempts: 0, available: null });
});

// @lesson -- red with a writer's part adding none of the identities its rows named (writerRows.ts: her records', her jobs', her conversations' and her turns'
// in another's): a name born of what she wrote alone is left registered once an erasure by her account or an end user's deletion took it.
test('@lesson a writer\'s parts each add to the day\'s batch the identities their rows named: her record of no document, her page in flight, her conversation, her turn in another\'s thread', async (t) => {
    const own = await createScratchDatabase({ client: 'product' });
    t.after(() => own.drop());
    const w = await stageWorld(own);
    const writer: Writer = writerOf(w.projectId, { kind: 'subject', id: w.writer }, TEST_CHANGE_OWNERS);
    const [recorded, flying, hers, sent] = await persons(own, w, 4) as [string, string, string, string];
    await recordNaming(own, w, w.writer, recorded);
    await inFlight(own, w, flying);
    await threadOf(own, w, { kind: 'subject', id: w.writer }, [{ text: `TEST ${tag(hers)} asked.`, row: { tags: [tag(hers)] } }]);
    await threadOf(own, w, { kind: 'subject', id: w.member }, [{ text: 'TEST Asked first.', answer: 'Before her.' },
        { text: `TEST ${tag(sent)} asked.`, by: w.writer, row: { tags: [tag(sent)] }, answer: 'To her.' }]);
    const added: string[] = [];
    for (const [part, id] of [['documents', null], ['memories', recorded], ['ingest_jobs', flying], ['conversations', hers], ['conversation_messages', sent]] as const) {
        assert.ok(await own.db.transaction((tx) => WRITER_PARTS[part]!.take(tx, writer, AT, INGEST_QUEUE_BATCH)) > 0, `the control: ${part} took a row`);
        if (id !== null) added.push(id);
        assert.deepEqual((await batchOf(w, own))?.retiring ?? [], [...added].sort(), `${part}: its rows' identities added`);
    }
});

// @lesson -- red with a candidate tested by the stores' rows alone (identityRetirement.ts, heldElsewhere): a name whose canonical a purge kept for a text that
// holds a key of it, and an identity a writing in a page's URL stands for, are retired, their canonical and their writing's pair taken with them.
test('@lesson a candidate whose canonical a purge kept, and one a writing in a page\'s URL stands for, no row of the stores naming either, are held: let go, each registered still', async (t) => {
    const own = await createScratchDatabase({ client: 'product' });
    t.after(() => own.drop());
    const w = await stageWorld(own);
    const [kept, standing, writing] = await persons(own, w, 3) as [string, string, string];
    await own.sql`DELETE FROM core.entity_values WHERE project_id = ${w.projectId} AND entity_id = ${kept}`;
    await own.sql`INSERT INTO core.entity_canonicals (project_id, entity_id, sealed, checked) VALUES (${w.projectId}, ${kept}, ${Buffer.from(keptRow(kept), 'base64url')}, 0)`;
    const ns = randomBytes(8).toString('hex');
    await own.sql`INSERT INTO core.tier3_namespaces ${own.sql({ project_id: w.projectId, cluster_id: w.clusterId, ns, owner_kind: 'family', memory_id: randomBytes(16).toString('hex'), masked_by: 'TEST masker' })}`;
    await own.sql`INSERT INTO core.url_writings (project_id, ns, writing_id, stands_for) VALUES (${w.projectId}, ${ns}, ${writing}, ${standing})`;
    await added(own.db, w.projectId, [kept, standing], AT - RETIREMENT_PERIOD_MS);
    assert.deepEqual(await retireBatch(own.db, BY_ID, (await owedRetirement(own.db, '', new Date(AT)))!, new Date(AT), signal()), { retired: 0, held: 2 });
    const projectOf = { projectId: w.projectId } as ClassesWorld;
    assert.deepEqual([await registered(projectOf, kept, own), await registered(projectOf, standing, own)], [true, true]);
    assert.deepEqual(await batchOf(w, own), { retiring: [], due: null, attempts: 0, available: null });
});

// @lesson -- red with a check of the kept names that turns one keyless telling the batch nothing (erasureMaterial.ts, checkKept's `batchAdded`): a name kept for
// a key a text deleted since held, its tag in no row, is left registered, since no deletion's rows named it by its id.
test('@lesson a check of the names kept past their Spaces that turns one keyless adds it to the day\'s batch, due a period after the check', async (t) => {
    const own = await createScratchDatabase({ client: 'product' });
    t.after(() => own.drop());
    const w = await stageWorld(own);
    const [kept] = await persons(own, w, 1) as [string];
    await own.sql`DELETE FROM core.entity_values WHERE project_id = ${w.projectId} AND entity_id = ${kept}`;
    await own.sql`INSERT INTO core.entity_canonicals (project_id, entity_id, sealed, checked) VALUES (${w.projectId}, ${kept}, ${Buffer.from(keptRow(kept), 'base64url')}, 0)`;
    await own.sql`INSERT INTO core.identity_steps (project_id, available_at, deletions, kept_checked) VALUES (${w.projectId}, ${new Date(AT)}, 1, 0)`;
    const before = Date.now();
    assert.deepEqual(await checkKept(own.db, keptBy(() => ({ identities: [] })), { projectId: w.projectId, deletions: '1', attempts: 0 }), { checked: 1, gone: 1 });
    const batch = await batchOf(w, own);
    assert.deepEqual(batch?.retiring, [kept]);
    assert.ok(batch?.due !== null && batch!.due.getTime() >= before + RETIREMENT_PERIOD_MS, 'due a period after the check');
});

// @lesson -- red with a batch's erasure that retires a candidate a stage's rows came to name after its test (identityClasses.ts, eraseIdentities, its test
// under the mark it moves): the stage's passage holds an identity the registry no longer has, and the candidate is gone with it.
test('@lesson a candidate tested free, a page\'s first stage committing a passage that names it before the batch\'s erasure moves the mark, is not retired: the part fails, the candidate waits on its day', async (t) => {
    const own = await createScratchDatabase({ client: 'product' });
    t.after(() => own.drop());
    const w = await stageWorld(own);
    const [named] = await persons(own, w, 1) as [string];
    await added(own.db, w.projectId, [named], AT - RETIREMENT_PERIOD_MS);
    const { relay, db } = await heldAt(t, own, { holding: 'cancel', holdingText: 'UPDATE core.erasure_marks SET mark = mark + 1' });
    relay.hold(true);
    const serving = retireBatch(db, BY_ID, (await owedRetirement(own.db, '', new Date(AT)))!, new Date(AT), signal());
    await relay.nextHeld();
    // Tested free, its erasure not begun: a page naming it written and staged meanwhile.
    const page = await receive(own, w, { content: `TEST ${tag(named)} signed the lease.` });
    await throughStages(own, w, page, 2, laterDoubles([]));
    relay.hold(false);
    relay.release();
    await assert.rejects(serving, (error: unknown) => error instanceof StoresHoldHer);
    assert.equal(await registered({ projectId: w.projectId } as ClassesWorld, named, own), true, 'not retired');
    assert.deepEqual(await batchOf(w, own), { retiring: [named], due: new Date(AT), attempts: 0, available: null }, 'it waits on, due at its day');
});

// @lesson -- red with a document's deletion leaving out of the batch what its records name (storeErasure.ts, deleteDocuments, the records' tags read with
// their namespaces), what its session names, or what its writes' URL writings name, both of each pair: an identity those rows alone held stays registered.
test('@lesson a document\'s deletion adds to the day\'s batch what its pages, its records, its session and its writes\' URL writings name', async (t) => {
    const own = await createScratchDatabase({ client: 'product' });
    t.after(() => own.drop());
    const w = await stageWorld(own);
    const [paged, recorded, sessioned, standing, writing] = await persons(own, w, 5) as [string, string, string, string, string];
    const page = await receive(own, w, { content: `TEST ${tag(paged)} paid the harbour fee.` });
    const doubles = laterDoubles([]);
    assert.equal((await runStageThree(laterPorts(w, own.db, doubles), await throughStages(own, w, page, 3, doubles))).kind, 'committed');
    // A record of it naming one its pages do not, its session one, and a writing in its page's URL standing for another.
    const [record] = await own.sql<Array<{ memory_id: string }>>`SELECT memory_id FROM core.memories WHERE project_id = ${w.projectId} AND document_id = ${page.documentId} LIMIT 1`;
    await own.sql`UPDATE core.memories SET content = content || ${` ${tag(recorded)}`}, tags = tags || ${[tag(recorded)]}::text[] WHERE project_id = ${w.projectId} AND memory_id = ${record!.memory_id}`;
    await own.sql`UPDATE core.documents SET session_known = ${[sessioned]}::text[] WHERE project_id = ${w.projectId} AND document_id = ${page.documentId}`;
    const [{ ns }] = await own.sql<Array<{ ns: string }>>`SELECT tier3_ns AS ns FROM core.passages WHERE project_id = ${w.projectId} AND document_id = ${page.documentId} LIMIT 1`;
    await own.sql`INSERT INTO core.url_writings (project_id, ns, writing_id, stands_for) VALUES (${w.projectId}, ${ns}, ${writing}, ${standing})`;
    assert.deepEqual(await eraseDocument(own.db, { projectId: w.projectId, documentId: page.documentId }, () => new Date(AT)), { erased: true });
    assert.deepEqual((await batchOf(w, own))?.retiring, [paged, recorded, sessioned, standing, writing].sort());
});

// @lesson -- red with a batch's erasure that retires a candidate a writing in a page's URL came to stand for after its test (identityRetirement.ts, the
// erasure's `holds`, read under the mark it moves): the pair an erasure reads to reach that writing from the identity is taken with it.
test('@lesson a candidate tested free, a writing in a page\'s URL standing for it written before the batch\'s erasure moves the mark, is not retired: the part fails, the candidate waits on its day', async (t) => {
    const own = await createScratchDatabase({ client: 'product' });
    t.after(() => own.drop());
    const w = await stageWorld(own);
    const [standing, writing] = await persons(own, w, 2) as [string, string];
    await added(own.db, w.projectId, [standing], AT - RETIREMENT_PERIOD_MS);
    const { relay, db } = await heldAt(t, own, { holding: 'cancel', holdingText: 'UPDATE core.erasure_marks SET mark = mark + 1' });
    relay.hold(true);
    const serving = retireBatch(db, BY_ID, (await owedRetirement(own.db, '', new Date(AT)))!, new Date(AT), signal());
    await relay.nextHeld();
    const ns = randomBytes(8).toString('hex');
    await own.sql`INSERT INTO core.tier3_namespaces ${own.sql({ project_id: w.projectId, cluster_id: w.clusterId, ns, owner_kind: 'family', memory_id: randomBytes(16).toString('hex'), masked_by: 'TEST masker' })}`;
    await own.sql`INSERT INTO core.url_writings (project_id, ns, writing_id, stands_for) VALUES (${w.projectId}, ${ns}, ${writing}, ${standing})`;
    relay.hold(false);
    relay.release();
    await assert.rejects(serving, (error: unknown) => error instanceof StoresHoldHer);
    assert.equal(await registered({ projectId: w.projectId } as ClassesWorld, standing, own), true, 'not retired');
    assert.deepEqual(await batchOf(w, own), { retiring: [standing], due: new Date(AT), attempts: 0, available: null }, 'it waits on, due at its day');
});

// @lesson -- red with a turn's or a conversation's deletion leaving out of the batch what its facts' rows name (chatDeletions.ts, upkeepAsked's `born` from
// deleteDocuments): an identity its fact alone named, its thread naming none, stays registered once the fact went with its turn or its conversation.
test('@lesson a turn\'s deletion and a conversation\'s each add to the day\'s batch the identity their fact\'s rows name, which their thread does not', async (t) => {
    const own = await createScratchDatabase({ client: 'product' });
    t.after(() => own.drop());
    const w = await stageWorld(own);
    const named = await persons(own, w, 2);
    const deletion = { projectId: w.projectId, spaceId: w.clusterId, at: new Date(AT), audited: null };
    for (const [n, id] of named.entries()) {
        const turn = turnId();
        const thread = await threadOf(own, w, { kind: 'subject', id: w.writer }, [{ text: 'TEST Remember the key.', familyId: turn, answer: 'Noted.' }]);
        const [fact, documentId] = [`8${randomBytes(16).toString('hex').slice(1)}`, `doc_${randomBytes(16).toString('hex')}`];
        await own.db.transaction(async (tx) => {
            await tx.execute(sql`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version, version, stage, version_at,
                version_ticket, speaker, source, source_fingerprint, erasure_mark)
                VALUES (${w.projectId}, ${w.clusterId}, ${documentId}, 'subject', ${w.writer}, ${`mem_${fact}`}, 1, 1, 1, now(), 1, 'person', 'said', ${'5e'.repeat(32)}, '{1,1,0}')`);
            await tx.execute(sql`UPDATE core.documents SET source_fingerprint = core.source_fingerprint(project_id, document_id) WHERE project_id = ${w.projectId} AND document_id = ${documentId}`);
            await tx.execute(sql`INSERT INTO core.vocabulary_units (project_id, document_id, page, audience_space, audience_owner_kind, audience_owner_id, audience_published, ids)
                VALUES (${w.projectId}, ${documentId}, 1, ${w.clusterId}, 'subject', ${w.writer}, false, ${sql.param([id])}::text[])`);
        });
        await own.sql`INSERT INTO core.memory_ids (project_id, cluster_id, memory_id, owner_kind, owner_id, slot_kind, admitted_order, conversation_id, turn_message)
            VALUES (${w.projectId}, ${w.clusterId}, ${fact}, 'subject', ${w.writer}, 'memory', 1, ${thread.conversationId}, ${turn})`;
        const gone = n === 0 ? await deleteMessage(own.db, { ...deletion, conversationId: thread.conversationId, message: turn })
            : await deleteConversation(own.db, { ...deletion, conversationId: thread.conversationId });
        assert.deepEqual([gone.deleted, gone.facts], [true, 1]);
        assert.deepEqual((await batchOf(w, own))?.retiring, named.slice(0, n + 1).sort(), n === 0 ? 'the turn\'s fact\'s' : 'the conversation\'s fact\'s');
    }
});

