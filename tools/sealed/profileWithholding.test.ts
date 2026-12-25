// A change of the masking profile that masks again what a version left in clear, on the real path, against what runs beside it: a first and a
// third stage committing across the change, a chat's answer resting on the version or its record, a turn in flight, a question asked after it.
// The change withholds every version a stage committed before it took the project's row, its records with it; a first stage that takes its
// pages after it refuses them; the answers resting on the version retired, a turn of its Space in flight written by none; its units out of
// the vocabulary's counts, found by their keys. Every name is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PgDialect } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { callWritten, chatWritten, directWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { CACHE_ON_NO_FAST, providerDouble, TEST_LINEUP } from '../../packages/model-client/src/testing/transport.ts';
import { CLEAR_WIDTH } from '../../packages/seal/src/index.ts';
import { updateProject } from '../../packages/surface/src/operations/administration.ts';
import { RECORDS_CALLER } from '../../services/core/src/ingest/document/records.ts';
import { STAGE_RECORD, stageAnswer } from '../../services/core/src/ingest/document/testing/stageAnswers.ts';
import { RETIRED_NOTES } from '../../services/core/src/repositories/derivedAnswers.ts';
import { withholdingParts } from '../../services/core/src/repositories/documentStages.ts';
import { heldAt } from '../../services/core/src/repositories/testing/held.ts';
import { releaseNames } from '../../services/core/src/repositories/testing/releaseSwitches.ts';
import { lockWaits } from '../../services/core/src/repositories/testing/stageWorld.ts';
import { releaseDouble } from '../../services/masker/src/model/testing/releaseDouble.ts';
import { nerDouble, type DoubleName } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { PROJECT, SPACE, sealedWorld, type SealedWorld } from './testing/world.ts';

const WAITS = { timeout: 240_000 };
/** The statements the server's log holds, the driver's type lookups aside. */
const statements = (world: SealedWorld) => world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text));
const NAME = 'Giulio Donati';
const SUM = '658.42';

/** The administrator's change of the profile, through updateProject: its answer. */
async function profileSetter(world: SealedWorld): Promise<(off: readonly string[]) => Promise<{ readonly withheld: number }>> {
    const admin = await world.h.signIn('owner', { use: 'admin' });
    return async (off) => {
        const reply = await world.h.request('PATCH', `/v1/projects/${PROJECT}`, { headers: { authorization: `Bearer ${admin.bearer}` }, body: { masking: { off } } });
        assert.equal(reply.status, 200, JSON.stringify(reply.body));
        return reply.body as { readonly withheld: number };
    };
}

// @lesson -- red with the withholding read in the change's one statement, its snapshot taken before it waited on the stage's hold of the
// project's row (projects.ts, updateProjectSettings): a version a first stage committed across the change withheld by none, its name answered.
test('@lesson a version a first stage commits while a change of the profile waits on it is withheld by that change', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: NAME, category: 'person' }] }) });
    const session = await world.signIn();
    const setProfile = await profileSetter(world);
    await setProfile(['person']);
    const written = await world.ingest(session, `${NAME} bought thirteen cedar boards.`);
    assert.equal(written.status, 202);
    const letGo = await heldAt(t, world.h.scratch.sql, 'passages', 'INSERT');
    const worker = await world.worker(t);
    const first = worker.ended(1);
    await lockWaits(t, world.h.scratch, 1, 'the first stage at its passages', first);
    const change = setProfile([]);
    await lockWaits(t, world.h.scratch, 2, 'the change behind the stage', change);
    await letGo();
    assert.equal((await change).withheld, 1);
    await worker.settled();
    const documents = await world.h.scratch.sql<Array<{ withheld: boolean }>>`SELECT d.withheld_at IS NOT NULL AS withheld FROM core.documents d
        JOIN core.ingest_jobs j ON j.project_id = d.project_id AND j.document_id = d.document_id WHERE j.job_id = ${written.body.jobId as string}`;
    assert.deepEqual(documents.map((row) => ({ ...row })), [{ withheld: true }]);
    assert.equal((await world.searched(session, { question: 'Who bought the cedar boards?', spaces: [SPACE] }, 'masked')).plaintext.includes(NAME), false);
});

// @lesson -- red with the first stage reading whether its pages' profile is weaker off the project's row unheld (documentStages.ts, takePages):
// a change committed between that read and the stage's gate withholding none, the version committed under the weaker profile and served.
test('@lesson a first stage whose pages a change of the profile overtakes between their read and its commit is waited on and its version withheld', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: NAME, category: 'person' }] }) });
    const session = await world.signIn();
    const setProfile = await profileSetter(world);
    await setProfile(['person']);
    assert.equal((await world.ingest(session, `${NAME} bought thirteen cedar boards.`)).status, 202);
    const letGo = await heldAt(t, world.h.scratch.sql, 'received_pages', 'INSERT');
    const worker = await world.worker(t);
    const first = worker.ended(1);
    await lockWaits(t, world.h.scratch, 1, 'the first stage taking its pages', first);
    const change = setProfile([]);
    const waited = lockWaits(t, world.h.scratch, 2, 'the change behind the stage', change).then(() => true, () => false);
    await waited;
    await letGo();
    assert.equal((await change).withheld, 1, 'the version the stage committed, withheld by the change that waited on it');
    assert.equal(await waited, true);
    await worker.settled();
    assert.equal((await world.searched(session, { question: 'Who bought the cedar boards?', spaces: [SPACE] }, 'masked')).plaintext.includes(NAME), false);
});

// @lesson -- red with the version's records read by the change in a snapshot older than the third stage that wrote them (projects.ts,
// updateProjectSettings): a record naming the person committed beside a withheld version, and read.
test('@lesson the records a third stage writes while a change of the profile withholds their version are withheld with it, or never written', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: NAME, category: 'person' }] }) });
    const session = await world.signIn();
    const setProfile = await profileSetter(world);
    const base = providerDouble((sent) => (sent.caller.startsWith(RECORDS_CALLER)
        ? { text: JSON.stringify({ records: [{ ...STAGE_RECORD, statement: `${NAME} bought thirteen cedar boards.`, fields: { ...STAGE_RECORD.fields, name: `${NAME} buying boards` } }], passages: [] }) }
        : stageAnswer(sent.caller)));
    await setProfile(['person']);
    const written = await world.ingest(session, `${NAME} bought thirteen cedar boards.`);
    assert.equal(written.status, 202);
    const letGo = await heldAt(t, world.h.scratch.sql, 'memories', 'INSERT');
    const worker = await world.worker(t, { models: { transport: base, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    const third = worker.ended(3);
    await lockWaits(t, world.h.scratch, 1, 'the third stage at its records', third);
    const change = setProfile([]);
    await letGo();
    assert.equal((await change).withheld, 1);
    await worker.settled();
    const records = await world.h.scratch.sql<Array<{ read: number }>>`SELECT pg_catalog.count(*)::int AS read FROM core.memories m
        JOIN core.ingest_jobs j ON j.project_id = m.project_id AND j.document_id = m.document_id
        WHERE j.job_id = ${written.body.jobId as string} AND m.withheld_at IS NULL AND m.content LIKE ${`%${NAME}%`}`;
    assert.deepEqual(records.map((row) => ({ ...row })), [{ read: 0 }], 'no record of the version left to a reader');
});

// @lesson -- red with the withholding retiring none of the answers resting on its versions (projects.ts, updateProjectSettings,
// retireDerived): an answer given under the weaker profile replayed with the name and the sum, and its thread's next turn sending both to the model.
test('@lesson the answers resting on a version the change withholds are retired: neither its turn asked again nor its thread\'s next turn shows what the version left in clear', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: NAME, category: 'person' }] }) });
    const session = await world.signIn();
    const setProfile = await profileSetter(world);
    const shows = (text: string) => [NAME, SUM].filter((value) => text.includes(value));
    await setProfile(['person', 'amount']);
    const worker = await world.worker(t);
    assert.equal((await world.ingest(session, `${NAME} bought thirteen cedar boards for USD ${SUM}.`)).status, 202);
    await worker.settled();
    const conversationId = await world.conversation(session);
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten(`${NAME} bought them for USD ${SUM}.`, [1], [])) } : undefined);
    const first = await world.chatted(session, conversationId, { text: 'Who bought the cedar boards, for how much?' }, { want: 'answer' });
    assert.deepEqual(shows(JSON.stringify(first.result ?? {})), [NAME, SUM], 'the control: answered in clear under the profile it was given under');
    assert.equal((await setProfile([])).withheld, 1);
    const seen = world.model.attempts.length;
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten('I do not know.', [], [])) } : undefined);
    const again = await world.chatted(session, conversationId, { text: 'Who bought the cedar boards, for how much?' }, { want: 'answer', message: first.message, idempotencyKey: first.idempotencyKey });
    assert.deepEqual(shows(JSON.stringify(again.result ?? {})), [], 'its turn asked again');
    await world.chatted(session, conversationId, { text: 'And who was it again?' }, { want: 'answer' });
    assert.deepEqual(world.model.attempts.slice(seen).flatMap((attempt) => shows(attempt.prompt)), [], 'its thread\'s next turn');
    const history = await world.history(session, conversationId, { consent: 'clear' });
    assert.deepEqual(shows(JSON.stringify(history.rendered ?? history.page ?? {})), [], 'its history');
});

// @lesson -- red with the withholding retiring the answers of the version it withholds alone (projects.ts, settingsWritten's versions): one that rests on a version whose place that one took,
// masked no closer that anything kept says, given again with the name and the sum.
test('@lesson an answer resting on a version whose place the withheld one took is retired with it', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: NAME, category: 'person' }] }) });
    const session = await world.signIn();
    const setProfile = await profileSetter(world);
    await setProfile(['person', 'amount']);
    const worker = await world.worker(t);
    const received = async (content: string, over: { readonly memoryId?: string } = {}) => {
        const { status, memoryId } = await world.ingest(session, content, over);
        assert.equal(status, 202);
        await worker.settled();
        return memoryId;
    };
    const memoryId = await received(`${NAME} bought thirteen cedar boards for USD ${SUM}.`);
    const conversationId = await world.conversation(session);
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten(`${NAME} bought them for USD ${SUM}.`, [1], [])) } : undefined);
    assert.equal((await world.chatted(session, conversationId, { text: 'Who bought the cedar boards, for how much?' }, { want: 'answer' })).answer.status, 200);
    await received('Nothing of any boards.', { memoryId });
    const stored = async () => (await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.conversation_messages WHERE conversation_id = ${conversationId} AND role = 'answer'`).map((row) => row.text);
    assert.deepEqual(await stored(), [`${NAME} bought them for USD ${SUM}.`], 'the control: kept once its version is replaced');
    assert.equal((await setProfile([])).withheld, 1);
    assert.deepEqual(await stored(), [RETIRED_NOTES.withheld]);
});

// @lesson -- red with one note for every retirement (derivedAnswers.ts, RETIRED_NOTES; projects.ts, updateProjectSettings's walk): the answer a
// change of the profile retires says a deletion where the profile withholds its source, in its row, in its history and in its thread's next prompt.
test('@lesson an answer a change of the profile retires says why: a source it rested on is withheld by the masking profile, in its row, its history and its thread\'s next prompt', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: NAME, category: 'person' }] }) });
    const session = await world.signIn();
    const setProfile = await profileSetter(world);
    await setProfile(['person', 'amount']);
    const worker = await world.worker(t);
    assert.equal((await world.ingest(session, `${NAME} bought thirteen cedar boards for USD ${SUM}.`)).status, 202);
    await worker.settled();
    const conversationId = await world.conversation(session);
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten(`${NAME} bought them for USD ${SUM}.`, [1], [])) } : undefined);
    assert.equal((await world.chatted(session, conversationId, { text: 'Who bought the cedar boards, for how much?' }, { want: 'answer' })).answer.status, 200);
    assert.equal((await setProfile([])).withheld, 1);
    const stored = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.conversation_messages WHERE conversation_id = ${conversationId} AND role = 'answer' ORDER BY position`;
    assert.deepEqual(stored.map((row) => row.text), [RETIRED_NOTES.withheld], 'its row');
    const history = await world.history(session, conversationId, { consent: 'clear' });
    assert.ok(JSON.stringify(history.rendered ?? history.page ?? {}).includes(RETIRED_NOTES.withheld), 'its history');
    const seen = world.model.attempts.length;
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten('I do not know.', [], [])) } : undefined);
    await world.chatted(session, conversationId, { text: 'And who was it again?' }, { want: 'answer' });
    assert.ok(world.model.attempts.slice(seen).some((attempt) => attempt.prompt.includes(RETIRED_NOTES.withheld)), 'its thread\'s next prompt');
});

// @lesson -- red with the change moving no deletion counter of the Spaces whose versions it withholds (documentStages.ts, withholdingParts): a
// turn that read the version before the change and answered after it written with the name and the sum, replayed and sent to the model.
test('@lesson a turn of the Space in flight across a change that withholds the version it read writes nothing of it', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: NAME, category: 'person' }] }) });
    const session = await world.signIn();
    const setProfile = await profileSetter(world);
    const shows = (text: string) => [NAME, SUM].filter((value) => text.includes(value));
    await setProfile(['person', 'amount']);
    const worker = await world.worker(t);
    assert.equal((await world.ingest(session, `${NAME} bought thirteen cedar boards for USD ${SUM}.`)).status, 202);
    await worker.settled();
    const conversationId = await world.conversation(session);
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten(`${NAME} bought them for USD ${SUM}.`, [1], [])) } : undefined);
    let withheld: number | null = null;
    world.model.during = async () => { if (withheld === null) withheld = (await setProfile([])).withheld; };
    const turn = await world.chatted(session, conversationId, { text: 'Who bought the cedar boards, for how much?' }, { want: 'answer' });
    world.model.during = null;
    assert.equal(withheld, 1, 'the change, run while the turn\'s model answered, withheld the version the turn read');
    assert.deepEqual([turn.answer.status, shows(JSON.stringify(turn.result ?? {}))], [503, []], 'the turn refused');
    const stored = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.conversation_messages WHERE conversation_id = ${conversationId}`;
    assert.deepEqual(stored.flatMap((row) => shows(row.text)), [], 'no row of the thread');
    const seen = world.model.attempts.length;
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten('I do not know.', [], [])) } : undefined);
    await world.chatted(session, conversationId, { text: 'And who was it again?' }, { want: 'answer' });
    assert.deepEqual(world.model.attempts.slice(seen).flatMap((attempt) => shows(attempt.prompt)), [], 'its thread\'s next turn');
});

// @lesson -- red with the withholding retiring the answers by the versions they read alone, none by its versions' writes (projects.ts,
// updateProjectSettings): an answer resting on a record of the version, which a read of the records names by its write, kept and sent on.
test('@lesson an answer resting on a withheld version\'s record alone is retired with the version', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: NAME, category: 'person' }] }) });
    const session = await world.signIn();
    const setProfile = await profileSetter(world);
    const shows = (text: string) => [NAME, SUM].filter((value) => text.includes(value));
    const transport = providerDouble((sent) => (sent.caller.startsWith(RECORDS_CALLER)
        ? { text: JSON.stringify({ records: sent.prompt.includes('cedar') ? [{ ...STAGE_RECORD, statement: `${NAME} bought thirteen cedar boards for USD ${SUM}.`, fields: { ...STAGE_RECORD.fields, name: `${NAME} buying boards` } }] : [], passages: [] }) }
        : stageAnswer(sent.caller)));
    const worker = await world.worker(t, { models: { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    // Documents enough that the turn's first search lists others alone: what it shows of the version is the record its records' search finds.
    for (let n = 1; n <= 12; n++) assert.equal((await world.ingest(session, `Crate ${n} was delivered on Monday to the north gate.`)).status, 202);
    await worker.settled();
    await setProfile(['person', 'amount']);
    const written = await world.ingest(session, `${NAME} bought thirteen cedar boards for USD ${SUM}.`);
    assert.equal(written.status, 202);
    await worker.settled();
    const [record] = await world.h.scratch.sql<Array<{ memory_id: string; cluster_id: string; document_id: string }>>`SELECT m.memory_id, m.cluster_id, m.document_id
        FROM core.memories m JOIN core.ingest_jobs j ON j.project_id = m.project_id AND j.document_id = m.document_id
        WHERE j.job_id = ${written.body.jobId as string} AND m.content LIKE ${`%${NAME}%`}`;
    const conversationId = await world.conversation(session);
    let step = 0;
    world.model.script = (attempt) => {
        if (attempt.purpose === 'answer') return { text: JSON.stringify(chatWritten('not stated', [], [], [], 'unknown')) };
        step += 1;
        if (step === 1) return { text: JSON.stringify(callWritten('record_search', { query: 'cedar boards bought' })) };
        return { text: JSON.stringify({ tool: 'answer', call: null, answer: { text: `${NAME} bought the cedar boards for USD ${SUM}.`, rows: [{ space: record!.cluster_id, record: record!.memory_id }], from: 'memory', remember: [], forget: [] } }) };
    };
    await world.chatted(session, conversationId, { text: 'What was delivered on Monday to the north gate?' }, { want: 'answer' });
    const [rested] = await world.h.scratch.sql<Array<{ versions: string[]; shown: string }>>`SELECT source_versions AS versions, text AS shown FROM core.conversation_messages
        WHERE conversation_id = ${conversationId} AND role = 'answer'`;
    assert.deepEqual([rested!.versions.some((version) => version.startsWith(`${record!.document_id}:`)), shows(rested!.shown)], [true, [NAME, SUM]],
        'the control: an answer showing the record, which keeps its version, as what its reply showed, and its write');
    // The version taken off its row, so that the write alone finds it.
    await world.h.scratch.sql`UPDATE core.conversation_messages SET source_versions = ARRAY(SELECT v FROM pg_catalog.unnest(source_versions) AS v WHERE v NOT LIKE ${`${record!.document_id}:%`})
        WHERE conversation_id = ${conversationId} AND role = 'answer'`;
    assert.equal((await setProfile([])).withheld, 1);
    const seen = world.model.attempts.length;
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten('I do not know.', [], [])) } : undefined);
    await world.chatted(session, conversationId, { text: 'And who was it again?' }, { want: 'answer' });
    assert.deepEqual(world.model.attempts.slice(seen).flatMap((attempt) => shows(attempt.prompt)), [], 'its thread\'s next turn');
});

// @lesson -- red with the walk of a change's answers counted never (projects.ts, updateProjectSettings, retireDerived's `keyed`): an answer that
// kept a name's key retired, its key taken and no deletion of the project's texts counted, the names' check never owed; red with it counted
// always: a change that took no key counted all the same.
test('@lesson a change that retires an answer holding a name\'s key counts that deletion among the project\'s texts, and one that retires answers holding none counts nothing', WAITS, async (t) => {
    const ORG = 'Halvercombe Lettings';
    const release = releaseDouble(() => ({ answer: directWritten(`${ORG} signed it.`, [1]), json: true }));
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: NAME, category: 'person' }, { surface: ORG, category: 'organization' }] }), release });
    const session = await world.signIn();
    await releaseNames(world.h.scratch, PROJECT);
    const setProfile = await profileSetter(world);
    const worker = await world.worker(t);
    const written = async (content: string) => {
        assert.equal((await world.ingest(session, content)).status, 202);
        await worker.settled();
        await worker.atRest();
    };
    // The project's deletions counted, and the keys of names its thread's last answer keeps.
    const state = async (conversationId: string) => (await world.h.scratch.sql<Array<{ deletions: number; keys: number }>>`SELECT
        coalesce((SELECT deletions::pg_catalog.int4 FROM core.identity_steps WHERE project_id = ${PROJECT}), 0) AS deletions,
        coalesce((SELECT pg_catalog.cardinality(erasure_keys) FROM core.conversation_messages WHERE conversation_id = ${conversationId} AND role = 'answer'
         ORDER BY position DESC LIMIT 1), 0) AS keys`)[0]!;

    await setProfile(['amount']);
    await written(`Thirteen cedar boards were bought for USD ${SUM}.`);
    const plain = await world.conversation(session);
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten('The boards were bought.', [1], [])) } : undefined);
    assert.equal((await world.chatted(session, plain, { text: 'What was bought?' }, { want: 'answer' })).answer.status, 200);
    const before = await state(plain);
    assert.equal(before.keys, 0, 'the control: an answer keeping no name\'s key');
    assert.equal((await setProfile([])).withheld, 1);
    assert.deepEqual({ ...(await state(plain)) }, { deletions: before.deletions, keys: 0 }, 'no key taken, no deletion counted');

    await setProfile(['amount']);
    await written(`${ORG} signed the lease of the boathouse with ${NAME} on 3 March 2025, at a rent of USD ${SUM}.`);
    const marked = await world.conversation(session);
    world.model.script = () => undefined;
    const names = JSON.stringify([ORG]);
    const mark = { clear: [ORG], pad: '0'.repeat(CLEAR_WIDTH - Buffer.byteLength(names, 'utf8')) };
    assert.equal((await world.chatted(session, marked, { text: 'Who signed the lease of the boathouse?', ...mark }, { consent: 'clear' })).answer.status, 200);
    const kept = await state(marked);
    assert.ok(kept.keys > 0, 'the control: an answer keeping the name\'s key');
    assert.equal((await setProfile([])).withheld, 1);
    assert.deepEqual({ ...(await state(marked)) }, { deletions: kept.deletions + 1, keys: 0 }, 'its key taken, and counted once');
});

// @lesson -- red with a withheld version's units left in the vocabulary's counts, its pages' or its records' (documentStages.ts,
// withholdingParts): "Resi", which only the withheld version and its record wrote in clear, read as a word the stores show so, dropped from
// a question's masking and embedded in clear.
test('@lesson a question after the change masks a known person\'s word that only a withheld version and its record wrote in clear', WAITS, async (t) => {
    const names: DoubleName[] = [{ surface: 'Resi Huber', category: 'person' }, { surface: 'Resi', category: 'person' }];
    const world = await sealedWorld(t, { ner: nerDouble({ names }) });
    const session = await world.signIn();
    const setProfile = await profileSetter(world);
    // The third stage's model reads a record of the version that writes the word, and none of the other.
    const transport = providerDouble((sent) => (sent.caller.startsWith(RECORDS_CALLER) && sent.prompt.includes('kam gestern')
        ? { text: JSON.stringify({ records: [{ ...STAGE_RECORD, statement: 'Resi kam gestern ins Büro.', fields: { ...STAGE_RECORD.fields, name: 'Resi im Büro' } }], passages: [] }) }
        : stageAnswer(sent.caller)));
    const worker = await world.worker(t, { models: { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    assert.equal((await world.ingest(session, 'Resi Huber unterschrieb den Vertrag.')).status, 202);
    await worker.settled();
    await setProfile(['person']);
    assert.equal((await world.ingest(session, 'Resi kam gestern ins Büro.')).status, 202);
    await worker.settled();
    assert.equal((await setProfile([])).withheld, 1);
    // The model reads the question's word as no name of its own: what masks it is the known person's word keys.
    names.splice(1, 1);
    const from = world.embedded.length;
    await world.searched(session, { question: 'Wer hat Resi besucht?', spaces: [SPACE] }, 'masked');
    assert.equal(world.embedded.slice(from).some((text) => text.includes('Resi')), false, world.embedded.slice(from).join(' | '));
});

// @lesson -- red with the records' switch written in a profile's transaction (projects.ts, updateProjectSettings, `off === null`): every
// switch paying the row's lock, a statement and its round trips more, and the transaction's own.
test('@lesson the records\' switch alone costs one statement and two round trips; a profile\'s change locks the row by a statement first, in a transaction', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [] }) });
    const admin = await world.h.signIn('owner', { use: 'admin' });
    const patch = (body: unknown) => world.h.request('PATCH', `/v1/projects/${PROJECT}`, { headers: { authorization: `Bearer ${admin.bearer}` }, body });
    // A first change opens the connections the pool keeps; the ones after are counted on them.
    assert.equal((await patch({ recordExtraction: true })).status, 200);
    const relay = world.h.relay!;
    const counted = async (body: unknown) => {
        const before = relay.counts();
        world.h.log.clear();
        const reply = await patch(body);
        const after = relay.counts();
        return { status: reply.status, connections: after.connections - before.connections, roundTrips: after.roundTrips - before.roundTrips, statements: statements(world) };
    };
    const switched = await counted({ recordExtraction: false });
    assert.deepEqual([switched.status, switched.connections, switched.roundTrips, switched.statements.length], [200, 0, 2, 1]);
    const changed = await counted({ masking: { off: ['person'] } });
    assert.deepEqual([changed.status, changed.connections, changed.roundTrips, changed.statements.length], [200, 0, 6, 4], 'begin, the lock, the change, commit');
    assert.match(changed.statements[1]!, /FOR NO KEY UPDATE OF p\)/u, 'the row locked by a statement of its own, before the change');
    const data = await world.h.signIn('owner');
    world.h.log.clear();
    const before = relay.counts();
    const refused = await world.h.request('PATCH', `/v1/projects/${PROJECT}`, { headers: { authorization: `Bearer ${data.bearer}` }, body: { masking: { off: [] } } });
    assert.deepEqual([refused.status, relay.counts().roundTrips - before.roundTrips, statements(world).length], [403, 4, 3], 'a data session\'s: begin, its caller\'s read, commit');
    // As updateProject declares them, and its next step after a change that withholds: the member that says so and the operation that answers it.
    const declared = updateProject['x-gb-round-trips'];
    assert.ok(declared.startsWith(`${switched.statements.length} statement, ${switched.roundTrips} round trips`), declared);
    assert.ok(declared.includes(`masking profile ${changed.statements.length} statements and ${changed.roundTrips} round trips`), declared);
    assert.ok(declared.includes('administers nothing 3 and 4'), declared);
    assert.match(updateProject['x-gb-next-step'], /a change of the masking profile [^.]*: send again \(ingestMemory\)[^.]*those whose versions a change withheld, as many as its answer counts/u);
});

// @lesson -- red with the withholding's units found by two lists of keys joined by OR (documentStages.ts, withholdingParts): every project's
// units read by a scan, the change's row locked meanwhile, whatever it withholds.
test('@lesson the withholding finds each table\'s rows by an index of their keys, none by a scan', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [] }) });
    const query = new PgDialect().sqlToQuery(sql`EXPLAIN WITH raised AS (SELECT ${PROJECT}::pg_catalog.text AS project_id, ARRAY['person']::pg_catalog.text[] AS masked)${withholdingParts(world.h.database.db)}
SELECT (SELECT pg_catalog.count(*) FROM withheld)`);
    const plan = await world.h.scratch.sql.begin(async (q) => {
        await q`SET LOCAL enable_seqscan = off`;
        return q.unsafe(query.sql, query.params as never[]);
    });
    const scans = plan.map((row) => String(row['QUERY PLAN'])).filter((line) => /Seq Scan on (?!raised)/u.test(line));
    assert.deepEqual(scans, []);
});
