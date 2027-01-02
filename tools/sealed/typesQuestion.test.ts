// A question on the project's types and who created them, on the real path: its direct answer's prompt says the rows never state the catalog, so
// that the question is the agent's, whose first context lists the catalog's versions as its list gives them -- its origin and who created it --:
// every version of a type the asker holds a record of, an administrator's version of it among them, and, where she may list the catalog, of a type
// no write created; none of a type an app's write created that she reads nothing of, the thread unmarked. The answer rests on those versions,
// partial where the list leaves out some she may read; a key that may chat and not search is shown the types it reads records of as their cards,
// no version, and its answer rests on none. A question on records is answered directly, by its rows. A turn whose answer rests on a version a
// deletion in another Space holds or rewrites meanwhile, or whose type an administrator leaves to typed writes, keeps nothing. Invented names only.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BASE_VOCABULARY } from '../../services/core/src/catalog/typeContract.ts';
import { documentsTyped, eraseDocument } from '../../services/core/src/repositories/storeErasure.ts';
import { WRITER_PARTS } from '../../services/core/src/repositories/writerRows.ts';
import { RETIRED_NOTES } from '../../services/core/src/repositories/derivedAnswers.ts';
import { declareVersion, readDeclaration, setTypeState, setTypeWriters } from '../../services/core/src/repositories/typeDeclarations.ts';
import { sessionProof } from '../../services/core/src/repositories/testing/classesWorld.ts';
import { reachedBy } from '../../services/core/src/repositories/testing/stageWorld.ts';
import { heldWaiters, heldWaitsReach } from '../../services/core/src/repositories/testing/waits.ts';
import { CATALOG_RULE } from '../../services/core/src/answer/prompts.ts';
import { CATALOG_WITHHELD } from '../../services/core/src/http/historyRoutes.ts';
import { RELEASED_NOTE } from '../../services/core/src/http/turnRoute.ts';
import { releaseNames } from '../../services/core/src/repositories/testing/releaseSwitches.ts';
import { releaseDouble } from '../../services/masker/src/model/testing/releaseDouble.ts';
import { CONTEXT_VERSIONS } from '../../packages/masker-wire/src/index.ts';
import { chatWritten, factsWritten, releaseWritten, valuesWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { CLEAR_WIDTH } from '../../packages/seal/src/index.ts';
import { CACHE_ON_NO_FAST, TEST_LINEUP, providerDouble, type Attempt } from '../../packages/model-client/src/testing/transport.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { PROJECT, SPACE, SUBJECT, sealedWorld, spaceOf } from './testing/world.ts';
import { worldStageAnswer } from './testing/worker.ts';

const WAITS = { timeout: 240_000 };
/** The app whose write created a type: its id, and its last six hex digits, as a model reads its writer. */
const APP = `app_${'b'.repeat(18)}c0ffee`;
/** A survey's item, as an administrator declares it. */
const SURVEY = {
    name: 'survey_item', description: 'An item of a survey: what was surveyed, whether it is still open, and what was found.',
    fields: [{ name: 'berth', type: 'string', description: 'The berth surveyed.', required: true }, { name: 'status', type: 'string', description: 'open or closed.', required: true }],
    unitKey: ['berth'], subject: [['berth']], succession: 'state', commonOrder: true,
};
const NOTE_FIELDS = [{ name: 'berth', type: 'string', description: 'The berth.', required: true }];
/** The member's page, and the type its schema step creates of it with its one record, or uses where the catalog holds it. */
const PAGE = 'TEST The pontoon at berth 4 was surveyed on Monday.';
const PONTOON = 'pontoon_survey';
/** The organization a release's page names, whose name the asker marks. */
const ORG = 'Halvercombe Lettings';
const stages = (attempt: Attempt) => {
    if (!attempt.prompt.includes('pontoon at berth 4')) return worldStageAnswer(attempt);
    const create = { name: PONTOON, standard: null, description: 'A survey of a pontoon.', fields: [{ name: 'berth', type: 'string', description: 'The berth.' }],
        succession: 'each', subject: [], unit_key: [], reference: null, personal_values: [], period: null };
    const record = { type: PONTOON, fields: { berth: 'berth 4' }, participants: [], statement: 'The pontoon at berth 4 was surveyed.', evidence: '', passage: 1,
        event: { from: null, to: null, label: null }, attribution: [] };
    return attempt.purpose === 'schema' ? { text: JSON.stringify(attempt.prompt.includes(PONTOON) ? { use: [PONTOON], create: [] } : { use: [], create: [create] }) }
        : attempt.purpose === 'extraction' ? { text: JSON.stringify({ records: [record], passages: [] }) } : worldStageAnswer(attempt);
};
/** The catalog's header, as the list holds every type no write created beside those the asker reads records of. */
const LISTS_ALL = "every version of each type no write created and of each type above, by their types' names;";
/** What a first context writes before its list of versions, which an asker who may not list the catalog is shown none of. */
const VERSIONS_HEAD = "The catalog's versions (";
/** A turn's answer member, as its reply holds it. */
type Member = { readonly stated: boolean; readonly from?: string; readonly reasoned: boolean; readonly steps: number; readonly complete: boolean;
    readonly partialReads: readonly unknown[]; readonly restsOn: readonly unknown[] };
const memberOf = (turn: { readonly result: { readonly answer?: unknown } | null }): Member => turn.result?.answer as Member;

// @lesson -- red with the catalog's versions left out of the agent's first context (prompts.ts, contextText; storeReads.ts, readAgentContext's
// versions), with a type a write created listed whatever records the asker holds, its adoption among them, or a version listed to a key that
// may not search (storeReads.ts, readAgentContext's `lists`; contextText), with a version's creator its write's class alone (contextVersionOf), with
// the direct answer's prompt saying nothing of the catalog (CATALOG_RULE), or with the versions no rows an answer rests on, or read whole where cut.
test('@lesson a question on the types and who created them is the agent\'s, its first context the catalog\'s versions with their origin and their creator -- of each type the asker holds a record of and, where she may list the catalog, of each type no write created; none of one an app\'s write created that she reads nothing of, the thread unmarked --, its answer resting on them, partial where the list leaves out some she may read; a key that may chat and not search is shown the types it reads records of as their cards, no version, its answer resting on none; a question on records answered by its rows', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [] }) });
    const member = await world.signIn();
    const worker = await world.worker(t, { models: { transport: providerDouble(stages), lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    assert.equal((await world.ingest(member, PAGE)).status, 202);
    await worker.settled();
    // A type an administrator declared; the member's type adopted, its next version declared under its id with its texts, as a declaration
    // repeats them; a type an app's write created, of which the member holds no record, and its adoption: each row as its writer writes it.
    const sql = world.h.scratch.sql;
    await sql`INSERT INTO core.record_types (project_id, type_name, version, type_id, origin, description, fields, unit_key, succession, subject, common_order)
        SELECT project_id, type_name, 2, type_id, 'declared', description, fields, unit_key, succession, subject, true
        FROM core.record_types WHERE project_id = ${PROJECT} AND type_name = ${PONTOON} AND version = 1`;
    await sql`INSERT INTO core.record_types (project_id, type_name, version, origin, description, fields, unit_key, succession, subject, common_order)
        VALUES (${PROJECT}, ${SURVEY.name}, 1, 'declared', ${SURVEY.description}, ${sql.json(SURVEY.fields)}, ${sql.json(SURVEY.unitKey)}, 'state', ${sql.json(SURVEY.subject)}, true)`;
    const [{ id }] = await sql<Array<{ id: string }>>`INSERT INTO core.record_types (project_id, type_name, version, origin, description, fields, unit_key,
        succession, subject, created_by_kind, created_by, created_by_document, created_by_class) VALUES (${PROJECT}, 'jetty_log', 1, 'auto', 'A note on a mooring.',
        ${sql.json(NOTE_FIELDS)}, '["berth"]', 'state', '[["berth"]]', 'app', ${APP}, ${`doc_${'c'.repeat(32)}`}, ${APP}) RETURNING type_id AS id`;
    await sql`INSERT INTO core.record_types (project_id, type_name, version, type_id, origin, description, fields, unit_key, succession, subject, common_order)
        VALUES (${PROJECT}, 'jetty_log', 2, ${id}, 'declared', 'A note on a mooring.', ${sql.json(NOTE_FIELDS)}, '["berth"]', 'state', '[["berth"]]', true)`;
    const versions = await sql<Array<{ type_id: string; type_name: string; version: number; origin: string; created_by_class: string | null }>>`SELECT type_id, type_name,
        version, origin, created_by_class FROM core.record_types WHERE project_id = ${PROJECT} ORDER BY type_name, version`;
    assert.deepEqual([versions.length, versions.filter((v) => v.origin === 'standard').length, versions.filter((v) => v.origin === 'auto').map((v) => [v.type_name, v.created_by_class])],
        [BASE_VOCABULARY.length + 5, BASE_VOCABULARY.length, [['jetty_log', APP], [PONTOON, 'person']]],
        'the control: the base vocabulary a third stage wrote, the type the member\'s write created and its adoption, the declared type, the type an app\'s write created and its adoption');
    // The member holds a record of the type her write created, none of the one the app's created: no version of that one is listed.
    const listed = versions.filter((v) => v.type_name !== 'jetty_log');

    // The direct answer leaves the question; the agent answers from its first context, on every version of the catalog and an id none holds.
    const rows = [...versions.map((v) => ({ type: v.type_id, version: v.version })), { type: `typ_${'0'.repeat(24)}`, version: 1 }];
    const asking: typeof world.model.script = (attempt) => (attempt.purpose === 'answer'
        ? { text: JSON.stringify(chatWritten('The rows do not say.', [], [], [], 'unknown', ['the types and who created them'])) }
        : { text: JSON.stringify({ tool: 'answer', call: null, answer: { text: 'The catalog lists the types, each with who created it.', rows, from: 'memory', remember: [], forget: [] } }) });
    world.model.script = asking;
    const seen = world.model.attempts.length;
    const conversation = await world.conversation(member);
    const asked = await world.chatted(member, conversation, { text: 'Which types of records can I use here, and who created them?' }, { consent: 'clear' });
    assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
    const attempts = world.model.attempts.slice(seen);
    assert.deepEqual(attempts.map((a) => a.purpose), ['answer', 'reason', 'reason'], 'the direct answer, then the agent: its answer before any read sent back once');
    const direct = attempts.find((a) => a.purpose === 'answer');
    const first = attempts.find((a) => a.purpose === 'reason');
    assert.ok(direct?.prompt.includes(CATALOG_RULE), 'the direct answer\'s prompt says the rows never state the catalog');
    const creatorOf = (v: { readonly origin: string }) => (v.origin === 'standard' ? 'the base vocabulary | no one'
        : v.origin === 'declared' ? "an administrator's declaration | an administrator" : "a write's schema step | person");
    const lineOf = (v: (typeof versions)[number]) => `${v.type_id} | ${v.type_name} | ${v.version} | ${creatorOf(v)} | open`;
    assert.deepEqual(listed.map(lineOf).filter((line) => !first!.prompt.includes(line)), [], 'every version listed in the agent\'s first context, with its origin and its creator');
    assert.equal(first!.prompt.includes(`${id} |`), false, 'no version of the type an app\'s write created that the member holds no record of, its adoption among them');
    assert.ok(first!.prompt.includes(LISTS_ALL), 'its header: the types no write created and those above');
    const [thread] = await sql<Array<{ agent_text: boolean }>>`SELECT agent_text FROM core.conversations WHERE project_id = ${PROJECT} AND conversation_id = ${conversation}`;
    assert.equal(thread?.agent_text, false, 'the thread unmarked: nothing the app\'s write derived was shown');
    const onTypes = memberOf(asked);
    assert.deepEqual([onTypes.stated, onTypes.from, onTypes.reasoned, onTypes.complete, onTypes.partialReads, onTypes.restsOn],
        [true, 'memory', true, false, [{ step: 0, tool: 'records', why: 'cut', call: { catalog: true } }], listed.map((v) => ({ typeId: v.type_id, version: v.version }))],
        'stated, resting on the versions listed, none other, partial: the catalog it may list holds more');
    const [kept] = await sql<Array<{ source_types: string[] }>>`SELECT source_types FROM core.conversation_messages WHERE project_id = ${PROJECT}
        AND conversation_id = ${conversation} AND role = 'answer'`;
    assert.deepEqual([...kept!.source_types].sort(), listed.map((v) => `${v.type_id}:${v.version}`).sort(), 'its sources take each version it rests on');

    // The same question, a search's: its asker passed the search's gate, which listTypes' is, and its agent lists the catalog as the chat's.
    const seenBySearch = world.model.attempts.length;
    await world.searched(member, { question: 'Which types of records can I use here, and who created them?', spaces: [SPACE], want: 'reason' });
    const searchFirst = world.model.attempts.slice(seenBySearch).find((a) => a.purpose === 'reason');
    assert.deepEqual(listed.map(lineOf).filter((line) => !searchFirst!.prompt.includes(line)), [], 'every version listed in the search\'s first context');

    // An app's key that may chat and not search, which listTypes refuses, beside its key that writes a page of the member's type: its first context
    // shows the type it reads a record of as its card, no version, and its answer rests on none.
    const writing = await world.issueKey({ operations: ['ingest'] });
    const chatting = await world.issueKey({ operations: ['chat', 'history'] });
    assert.equal((await world.ingest(writing, PAGE)).status, 202);
    await worker.settled();
    const seenByKey = world.model.attempts.length;
    world.model.script = asking;
    const byKey = await world.chatted(chatting, await world.conversation(chatting), { text: 'Which types of records can I use here, and who created them?' });
    assert.equal(byKey.answer.status, 200, JSON.stringify(byKey.answer.body));
    const keyFirst = world.model.attempts.slice(seenByKey).find((a) => a.purpose === 'reason');
    assert.deepEqual([keyFirst!.prompt.includes(VERSIONS_HEAD), versions.filter((v) => keyFirst!.prompt.includes(v.type_id)).map((v) => v.type_name)], [false, []],
        'no list of versions, no version\'s id');
    assert.ok(keyFirst!.prompt.includes(`- ${PONTOON} (by an administrator), 1 record: A survey of a pontoon.`), 'the type it reads a record of, as its card');
    const onTypesByKey = memberOf(byKey);
    assert.deepEqual([onTypesByKey.complete, onTypesByKey.restsOn.filter((row) => typeof row === 'object' && row !== null && 'typeId' in row),
        JSON.stringify(onTypesByKey.partialReads).includes('"catalog"')], [false, [], false], 'resting on no version, never complete on the catalog, no read of it');

    // A question on records: its direct answer, of its rows alone.
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten('The pontoon at berth 4 was surveyed on Monday.', [1])) } : undefined);
    const before = world.model.attempts.length;
    const records = await world.chatted(member, await world.conversation(member), { text: 'When was the pontoon at berth 4 surveyed?' }, { consent: 'clear' });
    assert.equal(records.answer.status, 200, JSON.stringify(records.answer.body));
    const byRows = memberOf(records);
    assert.deepEqual([world.model.attempts.slice(before).map((a) => a.purpose), byRows.reasoned, byRows.steps, byRows.stated],
        [['answer'], false, 0, true], 'one completion, its direct answer, stated');
});

// @lesson -- red with the turn's write holding its Space's deletion counter alone (services/core/src/repositories/maskedIngest.ts, turnHeadPart,
// held_versions), never waiting on a version a deletion holds (NOWAIT), or with the stamps of the versions an answer rests on not read by its
// first context (storeReads.ts, readAgentContext) or not carried to its write (serve.ts, restedVersions; turnRoute.ts).
test('@lesson an answer resting on a version of the catalog that a deletion in another Space holds when the turn writes, or leaves without its texts while the model runs, keeps nothing: refused at once as a deletion meanwhile; the turn asked again keeps its answer, resting on the version as it now stands', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [] }) });
    const quay = await spaceOf(world, 'quay', [SUBJECT]);
    const member = await world.signIn();
    const worker = await world.worker(t, { models: { transport: providerDouble(stages), lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    // The member's page in the quay's Space, whose write creates the type; then her page in the world's Space, whose record uses it.
    assert.equal((await world.ingest(member, PAGE, { space: quay })).status, 202);
    await worker.settled();
    assert.equal((await world.ingest(member, PAGE)).status, 202);
    await worker.settled();
    const sql = world.h.scratch.sql;
    const [created] = await sql<Array<{ type_id: string; document: string }>>`SELECT type_id, created_by_document AS document FROM core.record_types
        WHERE project_id = ${PROJECT} AND type_name = ${PONTOON} AND version = 1 AND origin = 'auto'`;
    const named = await sql<Array<{ cluster_id: string }>>`SELECT d.cluster_id FROM core.memories m JOIN core.documents d USING (project_id, document_id)
        WHERE m.project_id = ${PROJECT} AND m.memory_type = ${PONTOON} AND m.type_version = 1 ORDER BY d.cluster_id = ${quay}`;
    assert.deepEqual(named.map((r) => r.cluster_id), [SPACE, quay], 'the control: a record of the version in each Space');
    const version = `${created!.type_id}:1`;
    // The direct answer leaves the question; the agent answers on the version.
    world.model.script = (attempt) => (attempt.purpose === 'answer'
        ? { text: JSON.stringify(chatWritten('The rows do not say.', [], [], [], 'unknown', ['the types and who created them'])) }
        : { text: JSON.stringify({ tool: 'answer', call: null, answer: { text: 'The pontoon survey, a type a write created.', rows: [{ type: created!.type_id, version: 1 }], from: 'memory', remember: [], forget: [] } }) });
    const conversation = await world.conversation(member);
    const messages = async () => [...await sql<Array<{ role: string; source_types: string[] }>>`SELECT role, source_types FROM core.conversation_messages
        WHERE project_id = ${PROJECT} AND conversation_id = ${conversation} ORDER BY position`];
    const question = { text: 'Which types of records can I use here, and who created them?' };
    /** What the lesson does once the first context is read: before the agent's first step, the direct answer's call made. */
    const meanwhile = (act: () => Promise<void>) => {
        const seen = world.model.attempts.length;
        world.model.during = async () => {
            if (world.model.attempts.length - seen !== 1) return;
            world.model.during = null;
            await act();
        };
    };

    // A deletion of the quay's Space holding the version when the turn writes, as its candidates are locked (createdTypes.ts, createdBy): refused at
    // once, never waiting for it.
    let release: () => void = () => {};
    let held: Promise<unknown> = Promise.resolve();
    meanwhile(async () => {
        let locked: () => void = () => {};
        const holding = new Promise<void>((resolve) => { locked = resolve; });
        held = sql.begin(async (q) => {
            await q`SELECT 1 FROM core.record_types WHERE project_id = ${PROJECT} AND type_id = ${created!.type_id} AND version = 1 FOR UPDATE`;
            locked();
            await new Promise<void>((resolve) => { release = resolve; setTimeout(resolve, 20_000).unref(); });
        });
        await reachedBy(holding, held, 'the version taken');
    });
    const started = Date.now();
    const whileHeld = await world.chatted(member, conversation, question, { consent: 'clear' });
    const waited = Date.now() - started;
    release();
    await held;
    assert.deepEqual([whileHeld.answer.status, whileHeld.answer.outcome?.failure, waited < 20_000], [503, 'deletion_meanwhile', true], JSON.stringify(whileHeld.answer.body));
    assert.deepEqual(await messages(), [], 'nothing written');

    // The quay's page deleted while the model runs: the version left without the texts its write gave it, which a record of the world's Space names.
    meanwhile(async () => { assert.deepEqual(await eraseDocument(world.h.scratch.db, { projectId: PROJECT, documentId: created!.document }), { erased: true }); });
    const whileDeleted = await world.chatted(member, conversation, question, { consent: 'clear' });
    assert.deepEqual([whileDeleted.answer.status, whileDeleted.answer.outcome?.failure], [503, 'deletion_meanwhile'], JSON.stringify(whileDeleted.answer.body));
    assert.deepEqual(await messages(), [], 'nothing written');
    const [stripped] = await sql<Array<{ description: string }>>`SELECT description FROM core.record_types WHERE project_id = ${PROJECT} AND type_id = ${created!.type_id} AND version = 1`;
    assert.notEqual(stripped?.description, 'A survey of a pontoon.', 'the control: the version kept, without its texts');

    // Asked again: its first context reads the version as it now stands, and the answer resting on it is kept.
    const again = await world.chatted(member, conversation, question, { consent: 'clear' });
    assert.equal(again.answer.status, 200, JSON.stringify(again.answer.body));
    assert.deepEqual((await messages()).map((m) => [m.role, m.source_types]), [['turn', []], ['answer', [version]]], 'its sources take the version');
});

// @lesson -- red with an answer resting on a version shown again whole to a reader who may not list the catalog (historyRoutes.ts, pageMessage's
// `lists`, its memory; turnRoute.ts, the thread's CATALOG_WITHHELD, its offers; readerView.ts, mayListCatalog): a key of the same app that may chat
// and not search reads the version its sibling's answer rests on, or a fact its model offered, in the history masked and in clear, or in its prompt.
test('@lesson an answer resting on a version is shown again to a reader who may list the catalog alone: to a key of the same app that may chat and not search, its thread\'s history, masked and in clear, keeps the answer\'s place with a note, no member and no fact its model offered, and its own turn\'s prompt the note alone; to the key that may search, the answer whole', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [] }) });
    const sql = world.h.scratch.sql;
    const [{ id }] = await sql<Array<{ id: string }>>`INSERT INTO core.record_types (project_id, type_name, version, origin, description, fields, unit_key, succession, subject,
        common_order) VALUES (${PROJECT}, ${SURVEY.name}, 1, 'declared', ${SURVEY.description}, ${sql.json(SURVEY.fields)}, ${sql.json(SURVEY.unitKey)}, 'state',
        ${sql.json(SURVEY.subject)}, true) RETURNING type_id AS id`;
    // Two keys of one app, which read its threads alike: one that may search, and so list the catalog; one that may chat and not search.
    const wide = await world.issueKey({ operations: ['search', 'chat', 'history', 'ingest'] });
    const narrow = await world.issueKey({ operations: ['chat', 'history'] });
    const conversation = await world.conversation(wide);
    const said = 'An administrator declared the survey item.';
    // And a fact its model offers, which its asker never said: kept as an offer of the answer's.
    const offered = 'The survey item type is open for berths.';
    world.model.script = (attempt) => (attempt.purpose === 'answer'
        ? { text: JSON.stringify(chatWritten('The rows do not say.', [], [], [], 'unknown', ['who declared the type'])) }
        : { text: JSON.stringify({ tool: 'answer', call: null, answer: { text: said, rows: [{ type: id, version: 1 }], from: 'memory', remember: factsWritten([{ fact: offered, said: [] }]),
            forget: [] } }) });
    const asked = await world.chatted(wide, conversation, { text: 'Who declared the survey item type?' });
    assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
    const [kept] = await sql<Array<{ source_types: string[] }>>`SELECT source_types FROM core.conversation_messages WHERE project_id = ${PROJECT} AND conversation_id = ${conversation}
        AND role = 'answer'`;
    assert.deepEqual(kept?.source_types, [`${id}:1`], 'the control: the answer rests on the version');
    // And a fact its turn kept, as its answer's memory holds one: shown, as the offer, to a reader who may list the catalog alone.
    const keptFact = 'TEST The survey covers berth 4.';
    await sql`UPDATE core.conversation_messages SET answer = pg_catalog.jsonb_set(answer, '{memory,remembered}',
        ${sql.json([{ memoryId: 'a'.repeat(32), text: keptFact }])}) WHERE project_id = ${PROJECT} AND conversation_id = ${conversation} AND role = 'answer'`;
    const answerOf = (page: { readonly data: ReadonlyArray<Record<string, unknown>> } | null) => page?.data.find((m) => m.role === 'answer');
    const shown = (message: Record<string, unknown> | undefined) => [message?.text === said, message !== undefined && 'answer' in message, JSON.stringify(message ?? null).includes(id),
        JSON.stringify(message ?? null).includes(offered), JSON.stringify(message ?? null).includes(keptFact)];
    for (const [who, asker, whole] of [['the key that may search', wide, true], ['the key that may not', narrow, false]] as const) {
        const masked = await world.maskedHistory(asker, conversation);
        const clear = await world.history(asker, conversation);
        assert.deepEqual([masked.status, clear.answer.status], [200, 200], who);
        assert.deepEqual(shown(answerOf(masked.page)), [whole, whole, whole, whole, whole], `${who}: the masked history`);
        assert.deepEqual(shown(answerOf(clear.page)), [whole, whole, whole, whole, whole], `${who}: the history in clear`);
        if (!whole) assert.deepEqual([answerOf(masked.page)?.text, answerOf(clear.page)?.text], [CATALOG_WITHHELD, CATALOG_WITHHELD], `${who}: the note in the answer's place`);
    }
    // A later turn of each key in the thread: its model reads the note in the answer's place where its asker may not list the catalog.
    for (const [who, asker, whole] of [['the key that may not', narrow, false], ['the key that may search', wide, true]] as const) {
        world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten('Still the administrator.', [])) } : undefined);
        const seen = world.model.attempts.length;
        const later = await world.chatted(asker, conversation, { text: 'And who keeps it?' });
        assert.equal(later.answer.status, 200, JSON.stringify(later.answer.body));
        const prompts = world.model.attempts.slice(seen).map((a) => a.prompt);
        assert.ok(prompts.length > 0, who);
        assert.deepEqual([prompts.every((p) => p.includes(said) === whole), prompts.every((p) => p.includes(CATALOG_WITHHELD) === !whole),
            whole || prompts.every((p) => !p.includes(offered)), prompts.every((p) => p.includes(keptFact) === whole)], [true, true, true, true], `${who}: its prompt`);
    }
});

// @lesson -- red with a released answer withheld by what it rests on (conversationTurns.ts, the thread's and the history's `catalog`; historyRoutes.ts,
// unlistable), or opened to a reader who may not list the catalog among whose candidates a version stands: that reader tells which candidates its
// release picked, or reads the catalog's versions among them; red with a key that may chat and not search released a version; and red with
// its history in clear reading the writings of an answer it withholds (turnRoute.ts, the names of the answers it shows).
test('@lesson a released answer among whose candidates a version stands is its note alone to a key of its app that may chat and not search, in the history masked and in clear and in its later turn\'s prompt, whichever candidate it rests on; opened to the key that may search; the key that may chat and not search is released no version', WAITS, async (t) => {
    let picks: readonly unknown[] = [1];
    const release = releaseDouble(() => ({ answer: releaseWritten(`${ORG} signed it.`, picks), json: true }));
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: ORG, category: 'organization' }] }), release });
    await releaseNames(world.h.scratch, PROJECT);
    const wide = await world.issueKey({ operations: ['ingest', 'search', 'chat', 'history'] });
    const narrow = await world.issueKey({ operations: ['chat', 'history'] });
    assert.equal((await world.ingest(wide, `${ORG} signed the lease of the boathouse.`)).status, 202);
    await (await world.worker(t)).ended(3);
    const sql = world.h.scratch.sql;
    const [standard] = await sql<Array<{ id: string }>>`SELECT type_id AS id FROM core.record_types WHERE project_id = ${PROJECT} AND origin = 'standard' ORDER BY type_name LIMIT 1`;
    world.model.script = (attempt) => (attempt.purpose === 'reason' ? { text: JSON.stringify(valuesWritten()) } : undefined);
    const names = [ORG];
    const released = async (asker: typeof wide, conversation: string, rests: readonly unknown[]) => {
        picks = rests;
        const turn = await world.chatted(asker, conversation, { text: 'Who signed the lease of the boathouse?', clear: names, pad: '0'.repeat(CLEAR_WIDTH - Buffer.byteLength(JSON.stringify(names))) },
            { consent: 'clear', want: 'reason' });
        assert.equal(turn.answer.status, 200, JSON.stringify([turn.answer.body, turn.answer.outcome]));
        return (turn.result?.answer as { readonly released?: { readonly restsOn: readonly object[] } } | undefined)?.released?.restsOn ?? [];
    };
    const conversation = await world.conversation(wide);
    const candidates = [await released(wide, conversation, [{ type: standard!.id, version: 1 }]), await released(wide, conversation, [1])];
    const stored = await sql<Array<{ source_types: string[] }>>`SELECT source_types FROM core.conversation_messages WHERE project_id = ${PROJECT} AND conversation_id = ${conversation}
        AND role = 'answer' ORDER BY position`;
    assert.deepEqual([stored.map((m) => m.source_types), candidates.map((c) => c.some((row) => 'typeId' in row))], [[[`${standard!.id}:1`], []], [true, true]],
        'the controls: the first rests on a version, the second on the passage; versions stand among both\'s candidates');
    const answers = (page: { readonly data: ReadonlyArray<Record<string, unknown>> } | null) => (page?.data ?? []).filter((m) => m.role === 'answer');
    for (const [who, asker, lists] of [['the key that may search', wide, true], ['the key that may not', narrow, false]] as const) {
        const masked = answers((await world.maskedHistory(asker, conversation)).page);
        const clear = answers((await world.history(asker, conversation)).page);
        assert.deepEqual([...masked, ...clear].map((m) => m.text), [RELEASED_NOTE, RELEASED_NOTE, RELEASED_NOTE, RELEASED_NOTE], `${who}: each its note`);
        assert.deepEqual([masked.map((m) => 'answer' in m), clear.map((m) => 'answer' in m)], [[false, false], [lists, lists]], `${who}: opened in clear to the key that may search alone`);
    }
    // The line each history in clear serves counts the writings of the answers it shows alone: the key that may not, its turns' words.
    const served = async (asker: typeof wide) => (await sql<Array<{ state: string }>>`SELECT after_state AS state FROM core.audit_logs WHERE project_id = ${PROJECT}
        AND action = 'served_in_clear' AND target_collection = 'history' AND actor_id = ${asker.written.lineageId}`).map((line) => line.state);
    assert.deepEqual([await served(wide), await served(narrow)], [['rows 4 writings 4 results 0'], ['rows 4 writings 2 results 0']],
        'the history in clear: the writings of the answers it shows alone');
    // A fact the last release offered and one its turn kept, as its memory holds them: none of either in the later prompt of the key that may not.
    const facts = ['TEST The berth survey is open.', 'TEST The lease was signed in March.'];
    await sql`UPDATE core.conversation_messages SET answer = pg_catalog.jsonb_set(answer, '{memory}', ${sql.json({ remembered: [{ memoryId: 'b'.repeat(32), text: facts[1] }],
        notKept: [{ place: 0, why: 'not_said', text: facts[0] }] })}) WHERE project_id = ${PROJECT} AND conversation_id = ${conversation} AND position = 4`;
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten('Noted.', [])) } : undefined);
    const seen = world.model.attempts.length;
    assert.equal((await world.chatted(narrow, conversation, { text: 'And who keeps it?' })).answer.status, 200);
    assert.ok(world.model.attempts.slice(seen).every((a) => a.prompt.split(RELEASED_NOTE).length === 3 && !a.prompt.includes(CATALOG_WITHHELD)), 'its prompt: each its note');
    assert.ok(world.model.attempts.slice(seen).every((a) => facts.every((fact) => !a.prompt.includes(fact))), 'its prompt: no fact of the release offered or kept');
    world.model.script = (attempt) => (attempt.purpose === 'reason' ? { text: JSON.stringify(valuesWritten()) } : undefined);
    const own = await released(narrow, await world.conversation(narrow), [1]);
    assert.deepEqual([own.length > 0, own.filter((row) => 'typeId' in row)], [true, []], 'the key that may not search: its release\'s candidates, none a version');
});

/** A thread whose second message rests on the version the quay's page created, a record of the world's Space naming it; the page's id. */
async function threadOnVersion(t: Parameters<typeof sealedWorld>[0]) {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [] }) });
    const quay = await spaceOf(world, 'quay', [SUBJECT]);
    const member = await world.signIn();
    const worker = await world.worker(t, { models: { transport: providerDouble(stages), lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    assert.equal((await world.ingest(member, PAGE, { space: quay })).status, 202);
    await worker.settled();
    assert.equal((await world.ingest(member, PAGE)).status, 202);
    await worker.settled();
    const sql = world.h.scratch.sql;
    const [created] = await sql<Array<{ type_id: string; document: string }>>`SELECT type_id, created_by_document AS document FROM core.record_types
        WHERE project_id = ${PROJECT} AND type_name = ${PONTOON} AND version = 1 AND origin = 'auto'`;
    world.model.script = (attempt) => (attempt.purpose === 'answer'
        ? { text: JSON.stringify(chatWritten('The rows do not say.', [], [], [], 'unknown', ['what the catalog says'])) }
        : { text: JSON.stringify({ tool: 'answer', call: null, answer: { text: SAID, rows: [{ type: created!.type_id, version: 1 }], from: 'memory', remember: [], forget: [] } }) });
    const conversation = await world.conversation(member);
    const first = await world.chatted(member, conversation, { text: 'What does the catalog say of the pontoon survey?' }, { consent: 'clear' });
    assert.equal(first.answer.status, 200, JSON.stringify(first.answer.body));
    const messages = async () => [...await sql<Array<{ position: number; role: string; text: string; source_types: string[] }>>`SELECT position, role, text, source_types
        FROM core.conversation_messages WHERE project_id = ${PROJECT} AND conversation_id = ${conversation} ORDER BY position`];
    assert.deepEqual((await messages()).map((m) => [m.role, m.source_types]), [['turn', []], ['answer', [`${created!.type_id}:1`]]], 'the control: the answer rests on the version');
    // A later turn, which its direct answer leaves to the agent, whose answer says the earlier answer's text again where its prompt shows it, resting
    // on the world's passage.
    world.model.script = (attempt) => (attempt.purpose === 'answer'
        ? { text: JSON.stringify(chatWritten('The rows do not say.', [], [], [], 'unknown', ['the last answer'])) }
        : { text: JSON.stringify({ tool: 'answer', call: null, answer: { text: attempt.prompt.includes(SAID) ? SAID : 'No earlier answer.', rows: [1], from: 'memory', remember: [], forget: [] } }) });
    const later = () => world.chatted(member, conversation, { text: 'Say your last answer again.' }, { consent: 'clear' });
    const erased = async () => assert.deepEqual(await eraseDocument(world.h.scratch.db, { projectId: PROJECT, documentId: created!.document }), { erased: true });
    return { world, sql, member, conversation, messages, later, erased };
}
/** The answer a thread keeps resting on a version, which its later turn says again where its prompt shows it. */
const SAID = 'The pontoon survey type has a berth field.';

/**
 * The retirement's order against the later turn's: the deletion while its direct answer's model runs, before its first context reads the catalog
 * (`call` 0), or while its agent's first step runs, that context read (`call` 1); the turn refused at once, nothing written; asked again, written.
 */
async function retiredMeanwhile(t: Parameters<typeof sealedWorld>[0], call: number) {
    const { world, messages, later, erased } = await threadOnVersion(t);
    const seen = world.model.attempts.length;
    world.model.during = async () => {
        if (world.model.attempts.length - seen !== call) return;
        world.model.during = null;
        await erased();
    };
    const refused = await later();
    assert.deepEqual([refused.answer.status, refused.answer.outcome?.failure], [503, 'deletion_meanwhile'], JSON.stringify(refused.answer.body));
    assert.deepEqual((await messages()).map((m) => [m.position, m.text]), [[1, 'What does the catalog say of the pontoon survey?'], [2, RETIRED_NOTES.deleted]], 'nothing written');
    const again = await later();
    assert.equal(again.answer.status, 200, JSON.stringify(again.answer.body));
    assert.deepEqual((await messages()).map((m) => m.text).filter((text) => text === SAID), [], 'its text written nowhere');
}

// @lesson -- red with a turn's write that compares no generation of its thread (maskedIngest.ts, turnHeadPart's `current`; conversationTurns.ts, the
// first statement's generation) or a walk that moves none (derivedAnswers.ts, walkOf): the answer a deletion of another Space retires while the later
// turn's model runs, which no counter of the turn's Space moves, is written again as that turn's answer.
test('@lesson an answer a deletion of another Space retires while a later turn of its thread is answered, before that turn\'s first context reads the catalog, is never written again: the turn refused at once as a deletion meanwhile, nothing written; asked again, its prompt holds the note', WAITS, async (t) => {
    await retiredMeanwhile(t, 0);
});

// @lesson -- red as the one before: the deletion while the later turn's agent runs, its first context read.
test('@lesson an answer a deletion of another Space retires while a later turn of its thread is answered, after that turn\'s first context read the catalog, is never written again: the turn refused at once as a deletion meanwhile, nothing written', WAITS, async (t) => {
    await retiredMeanwhile(t, 1);
});

// @lesson -- a control: a later turn written before the deletion that retires the answer it read is retired with it (derivedAnswers.ts, walkOf).
test('@lesson a later turn written before a deletion of another Space retires the answer its thread rests on is retired with it, as a later answer of the thread', WAITS, async (t) => {
    const { messages, later, erased } = await threadOnVersion(t);
    assert.equal((await later()).answer.status, 200);
    assert.deepEqual((await messages()).map((m) => m.text)[3], SAID, 'the control: the later answer says it again');
    await erased();
    assert.deepEqual((await messages()).filter((m) => m.role === 'answer').map((m) => m.text), [RETIRED_NOTES.deleted, RETIRED_NOTES.deleted]);
});

// @lesson -- red with a turn of rows comparing its thread's generation (maskedIngest.ts, turnHeadPart's `current`; turnRoute.ts): a turn that read
// no thread is refused because an answer of it was retired meanwhile.
test('@lesson a turn of rows, which reads no thread, is written while a deletion of another Space retires an answer of its thread meanwhile', WAITS, async (t) => {
    const { world, member, conversation, messages, erased } = await threadOnVersion(t);
    world.hooks.onTurn = async () => { world.hooks.onTurn = undefined; await erased(); };
    const rows = await world.chatted(member, conversation, { text: 'The pontoon survey rows.' }, { want: 'rows' });
    assert.equal(rows.answer.status, 200, JSON.stringify(rows.answer.body));
    assert.deepEqual((await messages()).map((m) => [m.position, m.role, m.text === RETIRED_NOTES.deleted]), [[1, 'turn', false], [2, 'answer', true], [3, 'turn', false]],
        'the answer retired, the turn of rows written after it');
});

// @lesson -- red with a walk that takes no later answer written after its snapshot read the thread (derivedAnswers.ts, walkOf's `behind`,
// caughtUp): a turn that writes while the walk's statement runs keeps the retired answer's text.
test('@lesson a later turn written while a deletion\'s walk retires the answer its thread rests on, after the walk\'s snapshot read the thread, is retired by the walk too, which takes the thread\'s conversation before it ends', WAITS, async (t) => {
    const { world, sql, messages, later, erased } = await threadOnVersion(t);
    // The walk held once its statement retires an answer of the thread, its snapshot read, until the later turn is written.
    await sql.unsafe(`CREATE FUNCTION core.zz_walk_held() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        IF NEW.text <> OLD.text AND NEW.role = 'answer' THEN PERFORM pg_catalog.pg_advisory_xact_lock(4150); END IF; RETURN NEW; END $$`);
    await sql.unsafe('CREATE TRIGGER zz_walk_held BEFORE UPDATE ON core.conversation_messages FOR EACH ROW EXECUTE FUNCTION core.zz_walk_held()');
    let erasing: Promise<void> = Promise.resolve();
    await sql.begin(async (holder) => {
        await holder`SELECT pg_catalog.pg_advisory_xact_lock(4150)`;
        erasing = erased();
        await waitedOn(sql, world.h.scratch.name, 4150);
        assert.equal((await later()).answer.status, 200, 'the later turn written while the walk waits');
    });
    await erasing;
    assert.deepEqual((await messages()).filter((m) => m.role === 'answer').map((m) => m.text), [RETIRED_NOTES.deleted, RETIRED_NOTES.deleted]);
});

/** Until a lesson's backend of the scratch database `name` waits on the advisory lock `key` the lesson holds. */
async function waitedOn(sql: Awaited<ReturnType<typeof sealedWorld>>['h']['scratch']['sql'], name: string, key: number): Promise<void> {
    for (let tries = 0; tries < 400; tries++) {
        if ((await heldWaiters(sql, name)).some((w) => w.locktype === 'advisory' && w.objid === key)) return;
        await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error('no backend waited on the lock');
}

// @lesson -- red with who fills a type left out of the version's line (prompts.ts, contextText) or of its stamp (storeReads.ts, STAMPED): the agent answers that documents fill a
// type that they do not, or an answer is written on what the catalog said before the administrator was told otherwise. Red too with a declaration that changes who fills the type
// writing its earlier versions with no lock that a turn meets (typeDeclarations.ts, declareVersion, `locked`): a turn resting on one is written beside it.
test('@lesson the agent\'s first context says of a version, and of it alone, that typed writes alone fill its type; an answer resting on one is refused where that changes while the turn is answered, done or being written, and written where it is set as it was', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [] }) });
    const member = await world.signIn();
    const owner = await world.h.signIn('owner', { use: 'admin' });
    const sql = world.h.scratch.sql;
    const declared = async (name: string) => (await sql<Array<{ id: string }>>`INSERT INTO core.record_types (project_id, type_name, version, origin, description, fields, unit_key, succession, subject)
        VALUES (${PROJECT}, ${name}, 1, 'declared', ${SURVEY.description}, ${sql.json(SURVEY.fields)}, ${sql.json(SURVEY.unitKey)}, 'state', ${sql.json(SURVEY.subject)}) RETURNING type_id AS id`)[0]!.id;
    const [survey, other] = [await declared(SURVEY.name), await declared('jetty_log')];
    const choose = async (typedWritesOnly: boolean) => {
        const set = await world.proven(owner.bearer, `/v1/projects/${PROJECT}/types/${survey}/state`, { typedWritesOnly });
        assert.equal(set.status, 200, set.text);
    };
    const conversation = await world.conversation(member);
    const written = async () => Number((await sql<Array<{ n: string }>>`SELECT pg_catalog.count(*) AS n FROM core.conversation_messages WHERE project_id = ${PROJECT} AND conversation_id = ${conversation}`)[0]!.n);
    /** A turn whose answer rests on the type's version, `act` done while its agent's first step runs: what it was answered, and the lines its first context has of the two types. */
    const turnOn = async (act: () => Promise<void>) => {
        world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten('The rows do not say.', [], [], [], 'unknown', ['what fills the survey items'])) }
            : { text: JSON.stringify({ tool: 'answer', call: null, answer: { text: 'The survey items, as the catalog lists them.', rows: [{ type: survey, version: 1 }], from: 'memory', remember: [], forget: [] } }) });
        const seen = world.model.attempts.length;
        world.model.during = async () => {
            if (world.model.attempts.length - seen !== 1) return;
            world.model.during = null;
            await act();
        };
        const turn = await world.chatted(member, conversation, { text: 'What fills the survey items?' }, { consent: 'clear' });
        const first = world.model.attempts.slice(seen).find((a) => a.purpose === 'reason')!.prompt.split('\n');
        return { answer: [turn.answer.status, turn.answer.body.code ?? null], lines: [survey, other].map((id) => first.find((line) => line.startsWith(`${id} |`))) };
    };
    const line = (id: string, name: string, more = '') => `${id} | ${name} | 1 | an administrator's declaration | an administrator | open${more}`;
    const ONLY = ', filled by typed writes alone, never from a text';
    assert.deepEqual(await turnOn(async () => {}), { answer: [200, null], lines: [line(survey, SURVEY.name), line(other, 'jetty_log')] }, 'filled by texts: its line as it always was');
    const messages = await written();
    assert.deepEqual((await turnOn(() => choose(true))).answer, [503, 'unavailable'], 'left to typed writes while the turn is answered');
    assert.equal(await written(), messages, 'nothing written');
    assert.deepEqual(await turnOn(() => choose(true)), { answer: [200, null], lines: [line(survey, SURVEY.name, ONLY), line(other, 'jetty_log')] }, 'set as it was');
    // The change being written as the turn is, by itself or by a next version's declaration: refused at once.
    type Administrator = Awaited<ReturnType<typeof sessionProof>>;
    type Writing = Parameters<Parameters<typeof world.h.scratch.db.transaction>[0]>[0];
    const nextVersion = async (tx: Writing, by: Administrator) => {
        const { newest } = await readDeclaration(tx, by, PROJECT, { typeId: survey });
        const next = { ...newest!, version: newest!.version + 1, fields: [...newest!.fields, { name: 'tide', type: 'string', description: 'The tide.', required: false, default: 'none' }] };
        assert.equal((await declareVersion(tx, by, PROJECT, next as Parameters<typeof declareVersion>[3], by.at, { entries: [], uncounted: [] }, true)).declared?.typedWritesOnly, true);
    };
    for (const [what, writes] of [['filled by texts again', (tx: Writing, by: Administrator) => setTypeWriters(tx, by, PROJECT, survey, false, null)], ['left to typed writes by its next version', nextVersion]] as const) {
        let commit: () => void = () => {};
        let setting: Promise<unknown> = Promise.resolve();
        const kept = await written();
        assert.deepEqual((await turnOn(async () => {
            const by = await sessionProof(world.h.scratch, 'owner', 'admin', world.h.clock.now());
            let done: () => void = () => {};
            const set = new Promise<void>((resolve) => { done = resolve; });
            setting = world.h.scratch.db.transaction(async (tx) => {
                await writes(tx, by);
                done();
                await new Promise<void>((resolve) => { commit = resolve; setTimeout(resolve, 20_000).unref(); });
            });
            await reachedBy(set, setting, 'the choice written, its transaction open');
        })).answer, [503, 'unavailable'], `${what}, its transaction open`);
        commit();
        await setting;
        assert.equal(await written(), kept, `${what}: nothing written`);
    }
});

// @lesson -- red with a version's stamp its row's rather than its own columns (storeReads.ts, versionStamp), the versions a turn's write holds FOR
// SHARE (maskedIngest.ts, turnHeadPart), a state set to the one it has writing its row, or a state set that locks its version late or compares its
// snapshot (typeDeclarations.ts, setTypeState), or a deletion's candidates locking an administrator's version (createdTypes.ts, createdBy): a turn is
// refused where nothing it showed moves, or written where a state moves meanwhile, and two administrators at once lose the later set.
test('@lesson a turn resting on a version is refused for what its answer showed alone: written where a writer\'s rows clear its creator, done or holding it, where a state is set to the one it has, no row written and its audit line kept, or where a deletion holds the automatic version beside it; refused where a new state is set, done or while it runs; two administrators at once each answered the newest state, the later one\'s set kept', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [] }) });
    const member = await world.signIn();
    const owner = await world.h.signIn('owner', { use: 'admin' });
    const worker = await world.worker(t, { models: { transport: providerDouble(stages), lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    assert.equal((await world.ingest(member, PAGE)).status, 202);
    await worker.settled();
    const sql = world.h.scratch.sql;
    await sql`INSERT INTO core.record_types (project_id, type_name, version, type_id, origin, description, fields, unit_key, succession, subject, common_order)
        SELECT project_id, type_name, 2, type_id, 'declared', description, fields, unit_key, succession, subject, true
        FROM core.record_types WHERE project_id = ${PROJECT} AND type_name = ${PONTOON} AND version = 1`;
    const [born] = await sql<Array<{ id: string; by: string; document: string }>>`SELECT type_id AS id, created_by AS by, created_by_document AS document
        FROM core.record_types WHERE project_id = ${PROJECT} AND type_name = ${PONTOON} AND version = 1`;
    const conversation = await world.conversation(member);
    /** A turn whose answer rests on the version `version`, `act` done while its agent's first step runs, its first context read: its status and failure. */
    const turnOn = async (version: number, act: () => Promise<void>) => {
        world.model.script = (attempt) => (attempt.purpose === 'answer'
            ? { text: JSON.stringify(chatWritten('The rows do not say.', [], [], [], 'unknown', ['the pontoon survey'])) }
            : { text: JSON.stringify({ tool: 'answer', call: null, answer: { text: 'The pontoon survey, as the catalog lists it.', rows: [{ type: born!.id, version }], from: 'memory', remember: [], forget: [] } }) });
        const seen = world.model.attempts.length;
        world.model.during = async () => {
            if (world.model.attempts.length - seen !== 1) return;
            world.model.during = null;
            await act();
        };
        const turn = await world.chatted(member, conversation, { text: 'What does the catalog say of the pontoon survey?' }, { consent: 'clear' });
        return [turn.answer.status, turn.answer.body.code ?? null];
    };
    const writer = { projectId: PROJECT, ownerKind: 'subject' as const, ownerId: born!.by, changeOwner: '' };
    const stateSet = async (version: number, state: 'open' | 'closed') => {
        const set = await world.proven(owner.bearer, `/v1/projects/${PROJECT}/types/${born!.id}/state`, { version, state });
        assert.equal(set.status, 200, set.text);
    };
    const stamp = async (version: number) => (await sql<Array<{ stamp: string }>>`SELECT xmin::text AS stamp FROM core.record_types WHERE project_id = ${PROJECT}
        AND type_id = ${born!.id} AND version = ${version}`)[0]!.stamp;
    const audits = async () => Number((await sql<Array<{ n: string }>>`SELECT pg_catalog.count(*) AS n FROM core.audit_logs WHERE project_id = ${PROJECT}
        AND target_collection = 'record_types'`)[0]!.n);

    // A writer's rows' deletion clearing who created the version: its fields shown none of it.
    assert.deepEqual(await turnOn(1, async () => { await world.h.scratch.db.transaction((tx) => WRITER_PARTS.record_types!.take(tx, writer, Date.now(), 1)); }), [200, null],
        'a writer\'s rows cleared, done');
    const [cleared] = await sql<Array<{ by: string | null }>>`SELECT created_by AS by FROM core.record_types WHERE type_id = ${born!.id} AND version = 1`;
    assert.equal(cleared?.by, null, 'the control: its creator cleared');
    // The same, its lock held while the turn writes, as a deletion of a writer's rows holds it to its commit.
    await sql`UPDATE core.record_types SET created_by = ${born!.by} WHERE type_id = ${born!.id} AND version = 1`;
    let letGo: () => void = () => {};
    let holding: Promise<unknown> = Promise.resolve();
    assert.deepEqual(await turnOn(1, async () => {
        let taken: () => void = () => {};
        const took = new Promise<void>((resolve) => { taken = resolve; });
        holding = world.h.scratch.db.transaction(async (tx) => {
            await WRITER_PARTS.record_types!.take(tx, writer, Date.now(), 1);
            taken();
            await new Promise<void>((resolve) => { letGo = resolve; setTimeout(resolve, 20_000).unref(); });
        });
        await reachedBy(took, holding, 'the writer\'s versions taken');
    }), [200, null], 'a writer\'s rows clearing it, its lock held');
    letGo();
    await holding;
    // A state set to the one it has: no row written, its audit line kept.
    const [before, audited] = [await stamp(1), await audits()];
    assert.deepEqual(await turnOn(1, () => stateSet(1, 'open')), [200, null], 'a state set to the one it has');
    assert.deepEqual([await stamp(1) === before, await audits() - audited], [true, 1], 'no row written, its audit line');
    // A deletion holding the automatic version as its candidate while the turn's answer rests on the administrator's version beside it.
    let freed: () => void = () => {};
    let deleting: Promise<unknown> = Promise.resolve();
    assert.deepEqual(await turnOn(2, async () => {
        let locked: () => void = () => {};
        const held = new Promise<void>((resolve) => { locked = resolve; });
        deleting = world.h.scratch.db.transaction(async (tx) => {
            const typed = await documentsTyped(tx, PROJECT, [{ documentId: born!.document, briefNs: null, version: 1, clusterId: SPACE, sourceDoc: '' }]);
            assert.deepEqual(typed.typeIds, [born!.id], 'the control: the automatic version its candidate');
            locked();
            await new Promise<void>((resolve) => { freed = resolve; setTimeout(resolve, 20_000).unref(); });
        });
        await reachedBy(held, deleting, 'the candidates locked');
    }), [200, null], 'a deletion holding the automatic version');
    freed();
    await deleting;
    // The control: a new state set, which its line shows; nothing written.
    const written = async () => Number((await sql<Array<{ n: string }>>`SELECT pg_catalog.count(*) AS n FROM core.conversation_messages WHERE project_id = ${PROJECT}
        AND conversation_id = ${conversation}`)[0]!.n);
    const messages = await written();
    assert.deepEqual(await turnOn(1, () => stateSet(1, 'closed')), [503, 'unavailable'], 'a new state');
    assert.equal(await written(), messages, 'nothing written');
    // A new state set while the turn writes, its transaction open: refused at once, nothing written.
    const proof = async () => sessionProof(world.h.scratch, 'owner', 'admin', world.h.clock.now());
    let committed: () => void = () => {};
    let setting: Promise<unknown> = Promise.resolve();
    assert.deepEqual(await turnOn(1, async () => {
        const by = await proof();
        let done: () => void = () => {};
        const set = new Promise<void>((resolve) => { done = resolve; });
        setting = world.h.scratch.db.transaction(async (tx) => {
            await setTypeState(tx, by, PROJECT, born!.id, 1, 'open');
            done();
            await new Promise<void>((resolve) => { committed = resolve; setTimeout(resolve, 20_000).unref(); });
        });
        await reachedBy(set, setting, 'the state set, its transaction open');
    }), [503, 'unavailable'], 'a new state set while it writes');
    committed();
    await setting;
    assert.equal(await written(), messages, 'nothing written');
    // Two administrators setting one new state at once: the second waits on the first, and is answered the state it reads at its newest.
    const [first, second] = [await proof(), await proof()];
    let firstCommits: () => void = () => {};
    let firstSets: Promise<unknown> = Promise.resolve();
    let firstDone: () => void = () => {};
    const firstSet = new Promise<void>((resolve) => { firstDone = resolve; });
    firstSets = world.h.scratch.db.transaction(async (tx) => {
        await setTypeState(tx, first, PROJECT, born!.id, 1, 'closed');
        firstDone();
        await new Promise<void>((resolve) => { firstCommits = resolve; setTimeout(resolve, 20_000).unref(); });
    });
    await reachedBy(firstSet, firstSets, 'the first state set, its transaction open');
    const secondSets = setTypeState(world.h.scratch.db, second, PROJECT, born!.id, 1, 'closed');
    await heldWaitsReach(t, sql, world.h.scratch.name, 1, 'the second state set, on the version', secondSets);
    firstCommits();
    await firstSets;
    assert.equal((await secondSets).version?.state, 'closed', 'the second answered the state it reads at its newest');
    // Two setting opposite states at once: the later set kept, compared with the newest state, not its snapshot's.
    let thenCommits: () => void = () => {};
    let thenSets: Promise<unknown> = Promise.resolve();
    let thenDone: () => void = () => {};
    const thenSet = new Promise<void>((resolve) => { thenDone = resolve; });
    thenSets = world.h.scratch.db.transaction(async (tx) => {
        await setTypeState(tx, await proof(), PROJECT, born!.id, 1, 'open');
        thenDone();
        await new Promise<void>((resolve) => { thenCommits = resolve; setTimeout(resolve, 20_000).unref(); });
    });
    await reachedBy(thenSet, thenSets, 'the opening state set, its transaction open');
    const closing = setTypeState(world.h.scratch.db, await proof(), PROJECT, born!.id, 1, 'closed');
    await heldWaitsReach(t, sql, world.h.scratch.name, 1, 'the closing state set, on the version', closing);
    thenCommits();
    await thenSets;
    const answered = (await closing).version?.state;
    const [stands] = await sql<Array<{ state: string }>>`SELECT state FROM core.record_types WHERE project_id = ${PROJECT} AND type_id = ${born!.id} AND version = 1`;
    assert.deepEqual([answered, stands?.state], ['closed', 'closed'], 'the later set kept, and answered so');
});

// @lesson -- red with the turn's write holding the catalog's versions where its answer rests on none (maskedIngest.ts, turnHeadPart's held_versions):
// every turn takes a lock on the catalog's table, which an answer resting on a version alone needs; and red with them held FOR SHARE, which a
// writer's rows' deletion holding the version's row refuses.
test('@lesson a turn\'s write holds the versions its answer rests on, FOR KEY SHARE NOWAIT in its one statement, and reads no version where it rests on none: its Space\'s counter alone', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [] }) });
    const member = await world.signIn();
    const worker = await world.worker(t, { models: { transport: providerDouble(stages), lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    assert.equal((await world.ingest(member, PAGE)).status, 202);
    await worker.settled();
    const [born] = await world.h.scratch.sql<Array<{ id: string }>>`SELECT type_id AS id FROM core.record_types WHERE project_id = ${PROJECT} AND type_name = ${PONTOON}`;
    const written = async (rows: readonly unknown[]) => {
        world.model.script = (attempt) => (attempt.purpose === 'answer'
            ? { text: JSON.stringify(chatWritten('The rows do not say.', [], [], [], 'unknown', ['the pontoon survey'])) }
            : { text: JSON.stringify({ tool: 'answer', call: null, answer: { text: 'The pontoon survey.', rows, from: 'memory', remember: [], forget: [] } }) });
        const conversation = await world.conversation(member);
        world.h.log.clear();
        const turn = await world.chatted(member, conversation, { text: 'What was surveyed on Monday?' }, { consent: 'clear' });
        assert.equal(turn.answer.status, 200, JSON.stringify(turn.answer.body));
        const writes = world.h.log.statements().filter((text) => text.trim().startsWith('WITH actor AS'));
        assert.equal(writes.length, 1, 'the turn\'s one write');
        return { rests: memberOf(turn).restsOn, reads: writes[0]!.includes('core.record_types'), holds: writes[0]!.includes('FOR KEY SHARE OF t NOWAIT'),
            cut: JSON.stringify(memberOf(turn).partialReads).includes('"catalog"') };
    };
    const [onRow, onVersion] = [await written([1]), await written([{ type: born!.id, version: 1 }])];
    assert.deepEqual([onRow.rests.length, onRow.reads, onRow.holds], [1, false, false], 'resting on a passage: no version read, its counter alone');
    assert.deepEqual([onVersion.rests, onVersion.reads, onVersion.holds], [[{ typeId: born!.id, version: 1 }], true, true], 'resting on the version: held FOR KEY SHARE NOWAIT');
    assert.equal(onVersion.cut, false, 'the list holds every version the catalog holds: its read whole, no partial read of it');
});

// @lesson -- red with the first context's list of versions bound by nothing, or cut in no stable order (storeReads.ts, readAgentContext's
// CONTEXT_VERSIONS and its order, COLLATE "C"): every step of the agent writes every version of a catalog of hundreds, a release names as many,
// or a host's collation lists another forty.
test('@lesson a catalog past CONTEXT_VERSIONS is listed by the first context to its first CONTEXT_VERSIONS versions, by their types\' names and numbers, with how many it holds; an answer resting on one is partial, the catalog\'s read named', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [] }) });
    const member = await world.signIn();
    const sql = world.h.scratch.sql;
    // And one more whose place a host's collation moves: before every optic_ by its bytes, after the first forty by a locale's rules.
    await sql`INSERT INTO core.record_types (project_id, type_name, version, origin, description, fields, unit_key, succession, subject, common_order)
        SELECT ${PROJECT}, n.name, 1, 'declared', ${SURVEY.description}, ${sql.json(SURVEY.fields)}, ${sql.json(SURVEY.unitKey)}, 'state', ${sql.json(SURVEY.subject)}, true
        FROM (SELECT 'optic_' || pg_catalog.lpad(n::text, 3, '0') AS name FROM pg_catalog.generate_series(1, 480) AS n UNION ALL SELECT 'optic1z') AS n`;
    const byBytes = (a: { readonly name: string; readonly version: number }, b: { readonly name: string; readonly version: number }) =>
        (a.name < b.name ? -1 : a.name > b.name ? 1 : a.version - b.version);
    const all = [...await sql<Array<{ id: string; name: string; version: number }>>`SELECT type_id AS id, type_name AS name, version FROM core.record_types
        WHERE project_id = ${PROJECT}`].sort(byBytes);
    assert.ok(all.slice(0, CONTEXT_VERSIONS).some((v) => v.name === 'optic1z'), 'the control: among the first by their bytes');
    const first = all.slice(0, CONTEXT_VERSIONS);
    world.model.script = (attempt) => (attempt.purpose === 'answer'
        ? { text: JSON.stringify(chatWritten('The rows do not say.', [], [], [], 'unknown', ['the types'])) }
        : { text: JSON.stringify({ tool: 'answer', call: null, answer: { text: 'The catalog lists optic types.', rows: [{ type: first[0]!.id, version: 1 }], from: 'memory', remember: [], forget: [] } }) });
    const seen = world.model.attempts.length;
    const asked = await world.chatted(member, await world.conversation(member), { text: 'Which optic types does the catalog hold?' }, { consent: 'clear' });
    assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
    const steps = world.model.attempts.slice(seen).filter((a) => a.purpose === 'reason');
    assert.ok(steps.length > 0, 'the control: the agent answered');
    for (const step of steps) {
        const lines = step.prompt.split('\n').filter((line) => /^typ_[0-9a-f]{24} \| /u.test(line)).map((line) => line.slice(0, line.indexOf(' |')));
        assert.deepEqual([lines, step.prompt.includes(`${VERSIONS_HEAD}${CONTEXT_VERSIONS} of ${all.length})`)], [first.map((v) => v.id), true], 'its first versions, in order, and how many');
    }
    const answer = memberOf(asked);
    assert.deepEqual([answer.complete, answer.partialReads], [false, [{ step: 0, tool: 'records', why: 'cut', call: { catalog: true } }]], 'partial, the catalog\'s read named');
});
