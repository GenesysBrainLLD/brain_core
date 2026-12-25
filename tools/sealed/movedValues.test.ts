// What a model is told of a statement that stands in part (services/core/src/repositories/storeReads.ts, toldIn), on the real path: a type
// declared through the door and two typed writes of one agent, the second moving values of the first and stating no other; a member who asks. The
// direct answer, the agent's first context and its tools' replies name each value that no longer holds, with what holds now, its document, its
// day and its writer; a client's row says none of it. What a model was told is followed as what it was shown: the tags its answer may write, the
// names a release shows it, what its answer rests on, and a turn kept, not shown again once the later statement, or the word that a value ended, is
// deleted, its writer erased or its Space left. Invented names only.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { answerWritten, callWritten, chatWritten, directWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { CACHE_ON_NO_FAST, TEST_LINEUP, providerDouble, type Attempt, type Outcome } from '../../packages/model-client/src/testing/transport.ts';
import { CLEAR_WIDTH } from '../../packages/seal/src/index.ts';
import { rows } from '../../services/core/src/http/testing/harness.ts';
import { RETIRED_NOTES } from '../../services/core/src/repositories/derivedAnswers.ts';
import { ANSWER_K } from '../../services/core/src/repositories/passageSearch.ts';
import { eraseDocument } from '../../services/core/src/repositories/storeErasure.ts';
import { releaseNames } from '../../services/core/src/repositories/testing/releaseSwitches.ts';
import { releaseDouble } from '../../services/masker/src/model/testing/releaseDouble.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { accountErasure } from './testing/erasures.ts';
import { worldStageAnswer } from './testing/worker.ts';
import { PROJECT, SPACE, sealedWorld, type SealedWorld } from './testing/world.ts';

const WAITS = { timeout: 240_000 };
const FIRM = 'Halvercombe Lettings';
const KEEPER = 'Wendeline Okkerby';
const BASIN = 'the north basin of the tidal mill';
/** What a search's rows are of: the basin's gates, in words the later statement of G-7 writes none of. */
const QUESTION = `What closes ${BASIN}?`;
const GATE = {
    name: 'gate', description: 'A gate of a basin: the minute it opens at, its toll and who keeps it.', unitKey: ['gate'], subject: [['gate']], succession: 'state', commonOrder: true,
    fields: [
        { name: 'gate', type: 'string', description: 'The gate, by its mark.', required: true },
        { name: 'basin', type: 'string', description: 'The basin it closes.', required: false },
        { name: 'opens', type: 'number', description: 'The minute of the day it opens at.', required: false },
        { name: 'toll', type: 'amount', description: 'What one passage costs.', required: false },
        { name: 'keeper', type: 'entity', description: 'Who keeps it.', required: false },
    ],
};
/** The stages of a world where someone says the minute G-7 opens at, or that it opens no more: a record of it of the type declared; any other page the world's. */
function factStages(sent: Attempt): Outcome | undefined {
    const said = /gate G-7 opens (?:at (\d+) now|no more)/iu.exec(sent.prompt);
    const record = said === null ? null : { type: GATE.name, fields: { gate: 'G-7', ...(said[1] === undefined ? {} : { opens: Number(said[1]) }) }, participants: [], statement: said[0], evidence: '', passage: 1,
        event: { from: null, to: null, label: null }, attribution: [], mark: said[1] === undefined ? { asserts: 'ends', fields: [{ field: 'opens', wrong: null }] } : { asserts: 'changes', fields: null } };
    return record === null ? worldStageAnswer(sent) : sent.purpose === 'schema' ? { text: JSON.stringify({ use: [GATE.name], create: [] }) }
        : sent.purpose === 'extraction' ? { text: JSON.stringify({ records: [record], passages: [] }) } : worldStageAnswer(sent);
}
type Asker = { readonly bearer: string; readonly key: Parameters<SealedWorld['conversation']>[0]['key'] };

/** Two zones 26 hours apart, in minutes: a word said in the second is of a day or two later than one said in the first, which any writer's may close. */
const [EARLY, LATE] = [-720, 840];
/**
 * A world of gates of one basin, as many as a search's rows: one of them, G-7, stated whole by an agent, and moved since -- the minute it
 * opens at, its toll and its keeper -- by the same agent's later word, or by another member's, which names no basin and so is no row of a
 * search of it; or by no one yet; or said by another member to open no more. It is read a day after the last of those words, or two after
 * the first. `apart`, no writer's word closes another's: a later one stands beside the first; `whole`, the later one moves its basin too, a
 * row of the search with it.
 */
async function gateWorld(t: TestContext, options: { readonly by?: 'another member' | 'no one'; readonly ends?: true; readonly apart?: true; readonly whole?: true;
    readonly release?: ReturnType<typeof releaseDouble> } = {}) {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: FIRM, category: 'organization' }, { surface: KEEPER, category: 'person' }] }),
        ...(options.release === undefined ? {} : { release: options.release }) });
    if (options.release !== undefined) await releaseNames(world.h.scratch, PROJECT);
    const { bearer } = await world.h.signIn('owner', { use: 'admin' });
    const declared = await world.proven(bearer, `/v1/projects/${PROJECT}/types`, { ...GATE, commonOrder: options.apart !== true });
    assert.equal(declared.status, 201, declared.text);
    const type = { id: (JSON.parse(declared.text) as { readonly typeId: string }).typeId, version: 1 };
    const agent = await world.issueKey({ appId: await world.newApp() });
    const worker = await world.worker(t, { models: { transport: providerDouble(factStages), lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    const write = async (writer: Asker, records: readonly unknown[], zone: number): Promise<string> => {
        const written = await world.ingest(writer, '', { publishToSpace: true, zone, typed: { type, records } });
        assert.equal(written.status, 202, JSON.stringify(written.body));
        await worker.settled();
        return (written.body as { readonly documentId: string }).documentId;
    };
    const older = await write(agent, [{ gate: 'G-7', basin: BASIN, opens: 415, toll: 'EUR 12.00', keeper: FIRM }], EARLY);
    await write(agent, Array.from({ length: ANSWER_K - (options.whole === true ? 2 : 1) }, (_, n) => ({ gate: `G-${n + 20}`, basin: BASIN, opens: 500 + n })), EARLY);
    world.h.clock.advance(60_000);
    let writer: Asker = agent;
    if (options.by === 'another member') {
        await rows(world.h).member(PROJECT, SPACE, 'another-member');
        writer = await world.signIn('another-member');
    }
    const word = async () => {
        const said = await world.ingest(writer, 'Word is that gate G-7 opens no more.', { publishToSpace: true, zone: LATE, source: 'said', speaker: 'person' });
        assert.equal(said.status, 202, JSON.stringify(said.body));
        await worker.settled();
        return (said.body as { readonly documentId: string }).documentId;
    };
    const later = options.by === 'no one' ? 'none' : options.ends === true ? await word()
        : await write(writer, [{ gate: 'G-7', ...(options.whole === true ? { basin: 'the south sluice' } : {}), opens: 430, toll: 'EUR 14.50', keeper: KEEPER }], LATE);
    const [{ day }] = await world.h.scratch.sql<Array<{ day: string }>>`SELECT pg_catalog.max(stated_day + CASE WHEN document_id = ${later} THEN 0 ELSE 1 END)::pg_catalog.text AS day
        FROM core.documents WHERE document_id IN (${older}, ${later})`;
    world.h.clock.advance(Date.parse(`${day}T12:00:00Z`) + 86_400_000 - world.h.clock.now());
    const [firm, keeper] = [`[ORGANIZATION_${world.identityOfName('ORGANIZATION', FIRM)}]`, `[PERSON_${world.identityOfName('PERSON', KEEPER)}]`];
    return { world, worker, older, later, day: day!, firm, keeper, member: await world.signIn() };
}

/** What a search finds of other pages, as many as its rows: neither statement of G-7 among them, so that an agent reads of it in its tools' replies alone. */
const OF_THE_LAMPS = 'Which quorvantine lamps are lit at dusk?';
async function lampsWritten({ world, worker, member }: Pick<Awaited<ReturnType<typeof gateWorld>>, 'world' | 'worker' | 'member'>): Promise<void> {
    for (let n = 0; n < ANSWER_K; n++) assert.equal((await world.ingest(member, `The quorvantine lamp ${n} is lit at dusk.`, { publishToSpace: true })).status, 202);
    await worker.settled();
}

type Row = { readonly documentId: string; readonly displaced: unknown };
type Answer = {
    readonly text: string; readonly reasoned: boolean; readonly restsOn: ReadonlyArray<Record<string, unknown>>;
    readonly values?: ReadonlyArray<{ readonly tag: string; readonly value?: string; readonly reason?: string }>;
};
type Reply = { readonly data: readonly Row[]; readonly answer: Answer };

/** A text as a pattern of the `u` flag matches it, its brackets and braces their own. */
const literal = (text: string): string => text.replace(/[[\]{}]/gu, '\\$&');
/** The number a direct prompt shows the row of `document` by. */
const numberOf = (prompt: string, document: string): number => Number(new RegExp(`\\[(\\d+)\\] document ${document}, page`, 'u').exec(prompt)?.[1] ?? 0);
/** What a line of what no longer holds of G-7 opens with. */
const GONE = 'no longer holds, of gate {"gate":"G-7"}: ';
/** The value a direct prompt says holds now in the place of `field` of the row of `document`. */
const nowIn = (prompt: string, document: string, field: string): string =>
    new RegExp(`\\] document ${document}, page[^]*?\\n    ${literal(GONE)}${field} "[^"]*"; now "([^"]*)"`, 'u').exec(prompt)?.[1] ?? 'nothing said';
/** The day a prompt or a reply says the minute G-7 opened at ended. */
const endOf = (text: string): string => /opens "415"; ended ([0-9-]+), its last day|"field":"opens","value":"415","ended":"([0-9-]+)"/u.exec(text)?.slice(1).find((day) => day !== undefined) ?? 'nothing said';
/** The chat model's double: the direct answer `said` writes of its prompt, every call. */
const answering = (world: SealedWorld, said: (prompt: string) => unknown) => {
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(said(attempt.prompt)) } : undefined);
};
const lastPrompt = (world: SealedWorld): string => world.model.attempts.at(-1)!.prompt;
const answersOf = async (world: SealedWorld) => (await world.h.scratch.sql<Array<{ text: string }>>`
    SELECT text FROM core.conversation_messages WHERE role = 'answer' ORDER BY conversation_id, position`).map((a) => a.text);

/** A turn of `asker` whose direct answer rests on G-7's older row and gives the keeper its line says holds now: what a thread then keeps. */
async function turnOfWhatHoldsNow(gates: Awaited<ReturnType<typeof gateWorld>>, asker: Asker) {
    const { world, older, later, keeper } = gates;
    const thread = await world.conversation(asker);
    answering(world, (prompt) => chatWritten(`G-7 is kept by ${nowIn(prompt, older, 'keeper')}.`, [numberOf(prompt, older)]));
    const turn = await world.chatted(asker, thread, { text: QUESTION });
    assert.equal(turn.answer.status, 200, JSON.stringify(turn.answer.body));
    const { data, answer } = turn.result as unknown as Reply;
    assert.deepEqual([answer.text, answer.reasoned, answer.restsOn, data.some((row) => row.documentId === later)],
        [`G-7 is kept by ${keeper}.`, false, [{ documentId: older, ordinal: 1 }], false], 'the control: what holds now given off the older row, the later statement no row');
    const again = () => world.chatted(asker, thread, { text: QUESTION }, { message: turn.message, idempotencyKey: turn.idempotencyKey });
    const history = async () => JSON.stringify((await world.maskedHistory(asker, thread)).page?.data ?? null);
    assert.ok((await history()).includes(keeper), 'the control: its history gives it');
    world.h.clock.advance(61_000);
    return { thread, again, history };
}

// @lesson -- red with a row judged whole (storeReads.ts, toldIn; search/rows.ts, movedForModel; answer/prompts.ts, numberedRows' movedLine): a
// statement whose every value but its key moved stands in front while one field does, and the model reads it as what holds. And with what is
// told the model told a client (rows.ts, rowOf).
test('@lesson a typed statement whose values moved since, one of them standing, says so to the direct answer\'s model, value by value with what holds now, its document, its day and its writer; its client\'s row says none of it, nor that it is displaced', WAITS, async (t) => {
    const { world, older, later, day, firm, keeper, member } = await gateWorld(t);
    answering(world, (prompt) => directWritten('So the book of the gates says.', [numberOf(prompt, older)]));
    const { plaintext, result } = await world.searched(member, { question: QUESTION, spaces: [SPACE], want: 'answer' }, 'masked');
    const prompt = lastPrompt(world);
    const told = new RegExp(`\\] document ${older}, page 1, passage 1: gate 1\ngate: G-7\nbasin: ${BASIN}\nopens: 415\ntoll: (\\[AMOUNT_\\w+\\])\nkeeper: ${literal(firm)}\n`
        + `    ${literal(GONE)}keeper "${literal(firm)}"; now "${literal(keeper)}" since ${day}, document ${later}, its day ${day}, by agent [0-9a-f]{6}\n`
        + `    ${literal(GONE)}opens "415"; now "430" since ${day}, document ${later}, its day ${day}, by agent [0-9a-f]{6}\n`
        + `    ${literal(GONE)}toll "(\\[AMOUNT_\\w+\\])"; now "(\\[AMOUNT_\\w+\\])" since ${day}, document ${later}, its day ${day}, by agent [0-9a-f]{6}; nobody compared the two, which may be equal\n`, 'u').exec(prompt);
    assert.ok(told !== null, prompt.slice(prompt.indexOf('The rows, numbered:')));
    assert.deepEqual([told[1] === told[2], told[2] !== told[3]], [true, true], 'the toll it states, and the later write\'s own');
    assert.equal(prompt.split('    no longer holds').length - 1, 3, 'and of no other row, nor of what still holds: the basin');
    const row = (result as unknown as Reply).data.find((r) => r.documentId === older)!;
    assert.equal(row.displaced, null, 'its row in front, as its basin is');
    assert.ok(!plaintext.includes('longer') && !plaintext.includes(later), 'its client told none of it, nor of the later statement');
});

// @lesson -- red with what holds now left out of the tags a direct answer may write (answer/direct.ts, `shown`), out of the source its
// completion is held to (tools.ts, showFound), or the agent asked for it: an answer that names what the older row's line gives, its toll by the
// later write's own tag, taken for the model's own. And with that source read by a statement of its own (passageSearch.ts, `movedIn`).
test('@lesson a direct answer may give what holds now by the tag its line writes, an amount only the later write holds: one completion, no agent, no statement past its search\'s, and in clear its value beside it', WAITS, async (t) => {
    const { world, older, later, member } = await gateWorld(t);
    answering(world, (prompt) => directWritten(`G-7 costs ${nowIn(prompt, older, 'toll')}.`, [numberOf(prompt, older)]));
    const statementsOf = async (want: 'rows' | 'answer') => {
        world.h.log.clear();
        await world.searched(member, { question: QUESTION, spaces: [SPACE], want }, 'masked');
        return world.h.log.statements().filter((s) => !s.includes('pg_catalog.pg_type')).length;
    };
    await statementsOf('rows');
    assert.equal(await statementsOf('answer'), await statementsOf('rows'), 'the search\'s own read the source of its answer');
    const before = world.calls.completion;
    const { data, answer } = (await world.searched(member, { question: QUESTION, spaces: [SPACE], want: 'answer' }, 'clear')).result as unknown as Reply;
    assert.ok(!data.some((row) => row.documentId === later), 'the control: the later statement is no row');
    assert.deepEqual([world.calls.completion - before, answer.reasoned, answer.restsOn], [1, false, [{ documentId: older, ordinal: 1 }]]);
    assert.deepEqual(answer.values?.map((v) => v.value), ['EUR 14.50'], 'by the later write\'s dictionary');
});

// @lesson -- red with a tool's reply to the model giving a statement in front whole (answer/tools.ts, a search's rows; search/tools.ts, the marks of
// an identity's records and of the graph's; record_search's, in holdsCases.test.ts), or with the records its marks say hold now left out of the rows it
// shows (answer/reads.ts, shownWith): the later statement deleted, the answer that gave its keeper off the older record outlives it.
test('@lesson each reply of a tool to the agent says which values of a statement no longer hold, and an answer that gives what holds now off an older record of one is retired by the later statement\'s deletion', WAITS, async (t) => {
    const { world, worker, older, later, day, firm, keeper, member } = await gateWorld(t);
    await lampsWritten({ world, worker, member });
    const record = () => new RegExp(`"id":\\["${SPACE}","([0-9a-f]{32})"\\],"document":"${older}"`, 'u').exec(lastPrompt(world))?.[1] ?? '';
    // A turn whose agent makes `calls`, then gives the keeper of now off G-7's older record, as the identity's list shows it.
    const turnOf = async (calls: readonly unknown[]) => {
        let step = 0;
        world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten('No row says.', [], [], [], 'unknown')) }
            : { text: JSON.stringify(calls[step++] ?? { ...answerWritten(''), answer: { ...answerWritten(`${keeper} keeps G-7 now.`, [{ space: SPACE, record: record() }]).answer, remember: [], forget: [] } }) });
        const turn = await world.chatted(member, await world.conversation(member), { text: OF_THE_LAMPS });
        assert.equal(turn.answer.status, 200, JSON.stringify(turn.answer.body));
        const prompt = lastPrompt(world);
        assert.ok(!prompt.slice(prompt.indexOf('The first search, its rows numbered:'), prompt.indexOf('The steps so far:')).includes(older), 'the control: its first search found neither');
        const { answer } = turn.result as unknown as Reply;
        assert.deepEqual([answer.text, answer.restsOn.length], [`${keeper} keeps G-7 now.`, 1], JSON.stringify(answer));
        return prompt.slice(prompt.indexOf('The steps so far:'));
    };
    const listed = callWritten('entity', { tag: firm, list: 'records' });
    const steps = await turnOf([callWritten('search', { query: QUESTION }), listed, callWritten('graph', { start: firm })]);
    const said = (source: 'by' | 'document') => new RegExp(`"no_longer_holds":\\[\\{${source === 'by' ? '"fact":\\{"type":"gate","key":\\{"gate":"G-7"\\}\\},' : ''}"field":"keeper",`
        + `"value":"${literal(firm)}","now":\\[\\{"value":"${literal(keeper)}","since":"${day}","${source}":"${later}","record":\\["${SPACE}","[0-9a-f]{32}"\\],"day":"${day}","writer":"agent [0-9a-f]{6}"\\}\\]\\},\\{[^[]*"field":"opens","value":"415"`, 'gu');
    assert.deepEqual([[...steps.matchAll(said('by'))].length, [...steps.matchAll(said('document'))].length], [1, 2], steps);
    // The same off the identity's list alone, the one reply that names the later statement.
    await turnOf([listed]);
    assert.deepEqual(await eraseDocument(world.h.scratch.db, { projectId: PROJECT, documentId: later }), { erased: true });
    assert.deepEqual(await answersOf(world), [RETIRED_NOTES.deleted, RETIRED_NOTES.deleted]);
});

// @lesson -- red with what holds now left out of an answer's sources, both of the versions its reads saw and of the writes its completions were shown
// (answer/tools.ts, foundVersions and showFound): they name the older statement alone, and the turn asked again, and its history, give the later
// one's keeper once it is deleted.
test('@lesson an answer that gave what holds now, off a line under an older row, is not shown again once the later statement is deleted: the turn asked again 410 answer_retired, its history the note', WAITS, async (t) => {
    const gates = await gateWorld(t);
    const { again, history } = await turnOfWhatHoldsNow(gates, gates.member);
    assert.ok(((await again()).result as unknown as Reply).answer.text.includes(gates.keeper), 'the control: asked again before, the same answer');
    assert.deepEqual(await eraseDocument(gates.world.h.scratch.db, { projectId: PROJECT, documentId: gates.later }), { erased: true });
    const after = await again();
    assert.deepEqual([after.answer.status, (after.answer.body as { readonly code?: string }).code], [410, 'answer_retired']);
    const shown = await history();
    assert.deepEqual([shown.includes(gates.keeper), shown.includes(RETIRED_NOTES.deleted)], [false, true], shown);
});

test('@lesson the same answer, once the later statement\'s writer is erased by their account: retired with what they wrote', WAITS, async (t) => {
    const gates = await gateWorld(t, { by: 'another member' });
    const { again, history } = await turnOfWhatHoldsNow(gates, gates.member);
    const { runner } = await accountErasure(t, gates.world, 'another-member');
    assert.equal(await runner.pass(), 1);
    const [{ held }] = await gates.world.h.scratch.sql<Array<{ held: number }>>`SELECT count(*)::int AS held FROM core.documents WHERE document_id = ${gates.later}`;
    assert.equal(held, 0, 'the control: what they wrote is gone');
    const after = await again();
    assert.deepEqual([after.answer.status, (after.answer.body as { readonly code?: string }).code], [410, 'answer_retired']);
    const shown = await history();
    assert.deepEqual([shown.includes(gates.keeper), shown.includes(RETIRED_NOTES.deleted)], [false, true], shown);
});

// @lesson -- red with the word that a value ended left out of an answer's sources (answer/tools.ts, foundVersions; search/tools.ts, the versions a record's
// marks tell of; passageSearch.ts, the statement's `rests`): the day it ended, given by a direct answer off a row's line or by an agent off an
// identity's list, shown again once that word is deleted.
test('@lesson an answer that gave the day a value ended, off a line under a row or a record\'s mark in an identity\'s list, falls with the word that ended it, no row of either: the turn asked again 410 answer_retired, its history the note', WAITS, async (t) => {
    const { world, worker, older, later, day, firm, member } = await gateWorld(t, { by: 'another member', ends: true });
    const kept: Array<Awaited<ReturnType<SealedWorld['chatted']>> & { readonly thread: Parameters<SealedWorld['maskedHistory']>[1]; readonly text: string }> = [];
    const said = (day: string) => `G-7 opened at minute 415 to ${day}.`;
    const turn = async (text: string) => {
        const thread = await world.conversation(member);
        const asked = await world.chatted(member, thread, { text });
        const { answer, data } = asked.result as unknown as Reply;
        assert.deepEqual([asked.answer.status, answer.text, data.some((row) => row.documentId === later)], [200, said(day), false], JSON.stringify(answer));
        kept.push({ ...asked, thread, text });
        return answer;
    };
    answering(world, (prompt) => chatWritten(said(endOf(prompt)), [numberOf(prompt, older)]));
    assert.equal((await turn(QUESTION)).reasoned, false);
    // The agent's, off the identity's list alone: its first search finds nothing of G-7.
    await lampsWritten({ world, worker, member });
    const record = () => new RegExp(`"id":\\["${SPACE}","([0-9a-f]{32})"\\],"document":"${older}"`, 'u').exec(lastPrompt(world))?.[1] ?? '';
    let listed = false;
    world.model.script = (attempt) => {
        if (attempt.purpose === 'answer') return { text: JSON.stringify(chatWritten('No row says.', [], [], [], 'unknown')) };
        const steps = attempt.prompt.slice(attempt.prompt.indexOf('The steps so far:'));
        if (!listed) { listed = true; return { text: JSON.stringify(callWritten('entity', { tag: firm, list: 'records' })) }; }
        assert.ok(steps.includes(`"proved_by":[{"document":"${later}","record":["${SPACE}",`), steps);
        return { text: JSON.stringify({ ...answerWritten(''), answer: { ...answerWritten(said(endOf(steps)), [{ space: SPACE, record: record() }]).answer, remember: [], forget: [] } }) };
    };
    assert.equal((await turn(OF_THE_LAMPS)).reasoned, true);
    world.h.clock.advance(61_000);
    assert.deepEqual(await eraseDocument(world.h.scratch.db, { projectId: PROJECT, documentId: later }), { erased: true });
    for (const { thread, text, message, idempotencyKey } of kept) {
        const again = await world.chatted(member, thread, { text }, { message, idempotencyKey });
        assert.deepEqual([again.answer.status, (again.answer.body as { readonly code?: string }).code], [410, 'answer_retired']);
        const history = JSON.stringify((await world.maskedHistory(member, thread)).page?.data ?? null);
        assert.deepEqual([history.includes(said(day)), history.includes(RETIRED_NOTES.deleted)], [false, true], history);
    }
});

/** A list's member, or a unit's row's, that says what stands beside G-7's first statement or when its minute ended, and the word of it an answer gives. */
const BESIDE = (later: string) => new RegExp(`"challenged":\\[[^]*?\\{"field":"opens","value":"(430)","document":"${later}"`, 'u');
const UNIT_ENDED = /"ended":\[\{"fields":\["opens"\],"day":"([0-9-]+)"/u;

// @lesson -- red with the documents a list's marks name, or those that say an end a unit's row tells, told to no answer (search/rows.ts, recordFragments; storeReads.ts,
// frontOfUnit's `endedBy`): the turn asked again, and its history, give another member's minute, or the day it ended, once that word is deleted or
// its writer erased.
for (const [what, tools, gone] of [['what stands beside a record, off each of its three lists', ['entity', 'graph', 'record_search'], 'deleted'], ['what stands beside a record, off each of its three lists', ['entity', 'graph', 'record_search'], 'erased'],
    ['the day a value ended, off a row of the records tool that names no statement of it', ['records'], 'deleted'], ['the day a value ended, off a row of the records tool that names no statement of it', ['records'], 'erased']] as const) {
    test(`@lesson an answer an agent gave of ${what}, falls with the statement that says it, ${gone === 'deleted' ? 'deleted' : 'its writer erased by their account'}: the turn asked again 410 answer_retired, its history the note`, WAITS, async (t) => {
        const listed = tools.length > 1;
        const { world, worker, older, later, firm, member } = await gateWorld(t, { by: 'another member', ...(listed ? { apart: true } : { ends: true }) });
        await lampsWritten({ world, worker, member });
        const [{ record }] = await world.h.scratch.sql<Array<{ record: string }>>`SELECT memory_id AS record FROM core.memories WHERE document_id = ${older}`;
        // The search by meaning finds G-7's first record alone.
        await world.h.scratch.sql`DELETE FROM core.record_vectors WHERE memory_id <> ${record}`;
        const calls = { entity: { tag: firm, list: 'records' }, graph: { start: firm }, record_search: { query: QUESTION }, records: { type: GATE.name } };
        const kept: Array<Awaited<ReturnType<SealedWorld['chatted']>> & { readonly thread: Parameters<SealedWorld['maskedHistory']>[1]; readonly told: string }> = [];
        for (const tool of tools) {
            let [step, told] = [0, 'nothing said'];
            world.model.script = (attempt) => {
                if (attempt.purpose === 'answer') return { text: JSON.stringify(chatWritten('No row says.', [], [], [], 'unknown')) };
                if (step++ === 0) return { text: JSON.stringify(callWritten(tool, calls[tool])) };
                const steps = attempt.prompt.slice(attempt.prompt.indexOf('The steps so far:'));
                assert.ok(!attempt.prompt.slice(0, attempt.prompt.indexOf('The steps so far:')).includes(older), 'the control: its first search found neither');
                assert.equal(steps.includes(later), listed, `${tool}: whether its reply names the later statement's document`);
                told = (listed ? BESIDE(later) : UNIT_ENDED).exec(steps)?.[1] ?? told;
                return { text: JSON.stringify({ ...answerWritten(''), answer: { ...answerWritten(`Of G-7 the book says ${told}.`, [{ space: SPACE, record: record! }]).answer, remember: [], forget: [] } }) };
            };
            const thread = await world.conversation(member);
            const turn = await world.chatted(member, thread, { text: OF_THE_LAMPS });
            assert.deepEqual([turn.answer.status, (turn.result as unknown as Reply | undefined)?.answer.text], [200, `Of G-7 the book says ${told}.`], JSON.stringify(turn.answer.body));
            assert.notEqual(told, 'nothing said', tool);
            kept.push({ ...turn, thread, told });
        }
        world.h.clock.advance(61_000);
        if (gone === 'deleted') assert.deepEqual(await eraseDocument(world.h.scratch.db, { projectId: PROJECT, documentId: later }), { erased: true });
        else assert.equal(await (await accountErasure(t, world, 'another-member')).runner.pass(), 1);
        for (const [n, { thread, told, message, idempotencyKey }] of kept.entries()) {
            const again = await world.chatted(member, thread, { text: OF_THE_LAMPS }, { message, idempotencyKey });
            const history = JSON.stringify((await world.maskedHistory(member, thread)).page?.data ?? null);
            assert.deepEqual([again.answer.status, (again.answer.body as { readonly code?: string }).code, history.includes(`says ${told}`), history.includes(RETIRED_NOTES.deleted)], [410, 'answer_retired', false, true], `${tools[n]}: ${history}`);
        }
    });
}

// @lesson -- red with the records an answer's rows rested on read again for no name its text gives (storeReads.ts, readAnswerMaterial's
// `identities`; serve.ts, namedBy; http/turnRoute.ts, a history's names): the keeper of now, whom a line or a list's mark alone names, handed to
// her reader as a tag of no value, on the first send, when the turn is asked again or in its history; or read whatever it gives: the masker
// handed the write of a statement the answer names no one of. And with that second read held to the search's filters: narrowed to the older
// statement's writer, the answer rests on nothing.
test('@lesson an answer in clear gives by its value a name only what holds now writes, a direct one, an agent\'s, a turn asked again and its history, the write of what holds now handed for that name alone, and rests on its row whatever the writers its search was narrowed to', WAITS, async (t) => {
    const { world, worker, older, later, firm, keeper, member } = await gateWorld(t, { by: 'another member' });
    const [{ app }] = await world.h.scratch.sql<Array<{ app: string }>>`SELECT owner_id AS app FROM core.documents WHERE document_id = ${older}`;
    const [{ write }] = await world.h.scratch.sql<Array<{ write: string }>>`SELECT tier3_ns AS write FROM core.memories WHERE document_id = ${later}`;
    const handed: boolean[] = [];
    world.hooks.onRendered = (request) => { handed.push(request.rendering.writings.some((w) => w.namespace === write)); };
    const asked = async (narrowed: Readonly<Record<string, unknown>> = {}) =>
        ((await world.searched(member, { question: QUESTION, spaces: [SPACE], want: 'answer', ...narrowed }, 'clear')).result as unknown as Reply).answer;
    answering(world, (prompt) => directWritten(`G-7 is kept by ${nowIn(prompt, older, 'keeper')}.`, [numberOf(prompt, older)]));
    for (const narrowed of [{}, { writers: [app] }]) {
        const answer = await asked(narrowed);
        assert.deepEqual([answer.values?.map((v) => v.value), answer.restsOn], [[KEEPER], [{ documentId: older, ordinal: 1 }]], JSON.stringify([narrowed, answer]));
    }
    answering(world, (prompt) => directWritten('G-7 has another keeper now.', [numberOf(prompt, older)]));
    assert.deepEqual((await asked()).restsOn, [{ documentId: older, ordinal: 1 }]);
    assert.deepEqual(handed, [true, true, false], 'the write of what holds now, handed where the answer names whom it names');
    world.hooks.onRendered = undefined;
    const thread = await world.conversation(member);
    answering(world, (prompt) => chatWritten(`G-7 is kept by ${nowIn(prompt, older, 'keeper')}.`, [numberOf(prompt, older)]));
    const sent = await world.chatted(member, thread, { text: QUESTION }, { consent: 'clear' });
    const again = await world.chatted(member, thread, { text: QUESTION }, { consent: 'clear', message: sent.message, idempotencyKey: sent.idempotencyKey });
    for (const turn of [sent, again]) assert.deepEqual((turn.rendered as Reply).answer.values?.map((v) => v.value), [KEEPER], JSON.stringify(turn.rendered));
    const kept = (await world.history(member, thread)).rendered?.data.at(-1) as Pick<Answer, 'values'> | undefined;
    assert.deepEqual(kept?.values?.map((v) => v.value), [KEEPER], JSON.stringify(kept));
    // The agent's, off the identity's list alone.
    await lampsWritten({ world, worker, member });
    let step = 0;
    world.model.script = (attempt) => {
        if (attempt.purpose === 'answer') return { text: JSON.stringify(directWritten('No row says.', [], 'unknown')) };
        const record = new RegExp(`"id":\\["${SPACE}","([0-9a-f]{32})"\\],"document":"${older}"`, 'u').exec(attempt.prompt)?.[1] ?? '';
        return { text: JSON.stringify(step++ === 0 ? callWritten('entity', { tag: firm, list: 'records' }) : answerWritten(`${keeper} keeps G-7 now.`, [{ space: SPACE, record }])) };
    };
    const { answer } = (await world.searched(member, { question: OF_THE_LAMPS, spaces: [SPACE], want: 'answer' }, 'clear')).result as unknown as Reply;
    assert.deepEqual([answer.reasoned, answer.values?.map((v) => v.value)], [true, [KEEPER]], JSON.stringify(answer));
});

/** Who asks for the gates' answers in clear: a member, a key of the first statement's app that reads its Space as it is published, and one whose cone reads it masked alone. */
async function askersOf({ world, older, member }: Awaited<ReturnType<typeof gateWorld>>) {
    const [{ app }] = await world.h.scratch.sql<Array<{ app: string }>>`SELECT owner_id AS app FROM core.documents WHERE document_id = ${older}`;
    const keyed = (readClearPolicy: 'on_request' | 'forbidden') => world.issueKey({ appId: app, spaceIds: [SPACE], readSpaceIds: [SPACE], readClearPolicy, operations: ['ingest', 'search'] });
    return { app: app!, member, key: await keyed('on_request'), masked: await keyed('forbidden') };
}

// @lesson -- red with the write of what an answer gives, or the record it rests on, looked for under the filters its search named (storeReads.ts,
// readAnswerMaterial), or with what an agent was shown, or computes with, read under them (answer/source.ts, RequestSource.read; answer/private.ts, writesOf):
// narrowed to the first statement's writer, the toll another member wrote, told beside the row, is handed back `not_held`, the agent's answer that gives it
// sent back as of a tag nobody showed, its difference refused, and the record that states it no row the answer rests on. And with that write handed whoever
// its reader is: a key whose cone reads the Space masked alone is given no value.
test('@lesson an amount only what holds now writes, told beside a row of the one writer a search was narrowed to, is given in clear as with no filter, to a member and to a key: by the direct answer, by an agent off its own searches, of passages and of records, and in what it computes; to a key that reads the Space masked alone, never', WAITS, async (t) => {
    const gates = await gateWorld(t, { by: 'another member' });
    const { world, worker, older, later } = gates;
    const { app, member, key, masked } = await askersOf(gates);
    // Lamps of the filter's writer too, so that no first search of them finds a gate.
    await lampsWritten({ world, worker, member: key });
    const records = Object.fromEntries((await world.h.scratch.sql<Array<{ document: string; record: string }>>`SELECT document_id AS document, memory_id AS record FROM core.memories
        WHERE document_id IN (${older}, ${later})`).map((r) => [r.document, { space: SPACE, record: r.record }]));
    // The search by meaning finds G-7's first record alone.
    await world.h.scratch.sql`DELETE FROM core.record_vectors WHERE memory_id <> ${records[older]!.record}`;
    const asked = async (asker: Asker, question: string, narrowed: Readonly<Record<string, unknown>>) =>
        (await world.searched(asker, { question, spaces: [SPACE], want: 'answer', ...narrowed }, 'clear')).result as unknown as Reply;
    const given = ({ data, answer }: Reply) => [data.some((row) => row.documentId === later), answer.values?.map((v) => v.value ?? v.reason), answer.restsOn];
    const direct = () => answering(world, (prompt) => directWritten(`G-7 costs ${nowIn(prompt, older, 'toll')}.`, [numberOf(prompt, older)]));
    const agent = (tool: 'search' | 'record_search', rests: readonly unknown[]) => {
        let [step, now, was] = [0, 'nothing said', 'nothing said'];
        world.model.script = (attempt) => {
            if (attempt.purpose === 'answer') return { text: JSON.stringify(directWritten('No row says.', [], 'unknown')) };
            const steps = attempt.prompt.slice(attempt.prompt.indexOf('The steps so far:'));
            assert.ok(!attempt.prompt.slice(0, attempt.prompt.indexOf('The steps so far:')).includes(older), 'the control: its first search found no gate');
            step += 1;
            if (step === 1) return { text: JSON.stringify(callWritten(tool, { query: QUESTION })) };
            [, was, now] = /"field":"toll","value":"([^"]*)","now":\[\{"value":"([^"]*)"/u.exec(steps) ?? [undefined, was, now];
            if (step === 2) return { text: JSON.stringify(callWritten('private', { op: 'difference', values: [now, was] })) };
            const more = /"result":"([^"]*)"/u.exec(steps)?.[1] ?? 'nothing computed';
            return { text: JSON.stringify(answerWritten(`G-7 costs ${now}, ${more} more.`, rests)) };
        };
    };
    for (const narrowed of [{}, { writers: [app] }]) {
        for (const [who, asker] of [['member', member], ['key', key]] as const) {
            direct();
            assert.deepEqual(given(await asked(asker, QUESTION, narrowed)), [false, ['EUR 14.50'], [{ documentId: older, ordinal: 1 }]], JSON.stringify([who, narrowed, 'direct']));
            // Off a search of passages, the first statement's; off one of records, that record and the one its mark says holds now.
            for (const [tool, rests, shown] of [['search', [{ document: older, passage: 1 }], [{ documentId: older, ordinal: 1 }]],
                ['record_search', [records[older], records[later]], [records[older], records[later]].map((r) => ({ spaceId: r!.space, recordId: r!.record }))]] as const) {
                agent(tool, rests);
                const { answer } = await asked(asker, OF_THE_LAMPS, narrowed);
                assert.deepEqual([answer.reasoned, answer.values?.map((v) => v.value ?? v.reason), answer.restsOn], [true, ['EUR 14.50', '2.5 EUR'], shown], JSON.stringify([who, narrowed, tool, answer]));
            }
        }
        direct();
        assert.deepEqual(given(await asked(masked, QUESTION, narrowed)), [false, ['not_held'], [{ documentId: older, ordinal: 1 }]], JSON.stringify(['masked', narrowed]));
    }
});

// @lesson -- red with a link of what displaces a row read again under the filters its search named (storeReads.ts, readAnswerMaterial; http/clearRendering.ts,
// stillRead): the row its filter found, displaced by another member's word, falls from the rows of an answer in clear and from what it rests on.
test('@lesson a row of the one writer a search was narrowed to, displaced by another\'s word, stays among the rows of an answer in clear with that word, as with no filter, and the answer rests on it and gives its amount, to a member and to a key', WAITS, async (t) => {
    const gates = await gateWorld(t, { by: 'another member', whole: true });
    const { world, older, later } = gates;
    const { app, member, key } = await askersOf(gates);
    answering(world, (prompt) => directWritten(`G-7 costs ${/displaced by document [^]*?toll: (\[AMOUNT_\w+\])/u.exec(prompt.slice(prompt.indexOf(`] document ${older}, page`)))?.[1] ?? 'nothing said'}.`, [numberOf(prompt, older)]));
    for (const narrowed of [{}, { writers: [app] }]) {
        for (const [who, asker] of [['member', member], ['key', key]] as const) {
            const { data, answer } = (await world.searched(asker, { question: QUESTION, spaces: [SPACE], want: 'answer', ...narrowed }, 'clear')).result as unknown as Reply;
            const row = data.find((r) => r.documentId === older) as (Row & { readonly displaced: { readonly by: string; readonly now: string } | null }) | undefined;
            assert.deepEqual([row?.displaced?.by, answer.values?.map((v) => v.value ?? v.reason), answer.restsOn], [later, ['EUR 14.50'], [{ documentId: older, ordinal: 1 }]],
                JSON.stringify([who, narrowed, data.length, answer]));
        }
    }
});

test('the same answer, once its reader leaves the Space: neither the turn asked again nor its history', WAITS, async (t) => {
    const gates = await gateWorld(t);
    await rows(gates.world.h).member(PROJECT, SPACE, 'a-reader');
    const reader = await gates.world.signIn('a-reader');
    const { again, history } = await turnOfWhatHoldsNow(gates, reader);
    await gates.world.h.scratch.sql`UPDATE core.cluster_members SET deleted_at = pg_catalog.now(), deleted_by = 'owner' WHERE project_id = ${PROJECT} AND cluster_id = ${SPACE} AND subject = 'a-reader'`;
    const after = await again();
    assert.deepEqual([after.answer.status, JSON.stringify(after.answer.body).includes(gates.keeper), await history()], [403, false, 'null'], JSON.stringify(after.answer.body));
});

// @lesson -- red with what holds now left out of what a row's showing rests on (answer/tools.ts, supportOfFound and besideDocuments) or of the
// statement after the model (serve.ts, recordsAgain and documentsAgain): an answer in clear resting on a row whose later statement its reader
// no longer reads.
test('@lesson the later statement no longer published while the model runs: the answer rests on the older row no more; the row stays, which told its client nothing', WAITS, async (t) => {
    const { world, older, later } = await gateWorld(t);
    await rows(world.h).member(PROJECT, SPACE, 'a-reader');
    const reader = await world.signIn('a-reader');
    answering(world, (prompt) => directWritten('So the book of the gates says.', [numberOf(prompt, older)]));
    const ask = async () => (await world.searched(reader, { question: QUESTION, spaces: [SPACE], want: 'answer' }, 'clear')).result as unknown as Reply;
    const seen = (reply: Reply) => [reply.data.filter((row) => row.documentId === older).length, reply.answer.restsOn.length];
    assert.deepEqual(seen(await ask()), [1, 1], 'the control');
    world.model.during = async () => {
        world.model.during = null;
        await world.h.scratch.sql`UPDATE core.documents SET space_publication = NULL WHERE document_id = ${later}`;
        await world.h.scratch.sql`UPDATE core.memories SET space_publication = NULL WHERE document_id = ${later}`;
    };
    assert.deepEqual(seen(await ask()), [1, 0]);
});

// @lesson -- red with the later statement's words left out of the source a release's names are tied to (passageSearch.ts, `movedIn`; answer/tools.ts,
// showFound): a name that stands only in what holds now, marked by its asker, shown to the model as its tag.
test('@lesson a name its asker marked, which only a line of what holds now writes, is shown the release\'s model in clear, in its line, where its reader reads the later statement in clear', WAITS, async (t) => {
    const release = releaseDouble(() => ({ answer: directWritten(`${KEEPER} keeps G-7 now.`, [1]), json: true }));
    const { world, member, older } = await gateWorld(t, { release });
    world.model.script = () => undefined;
    const names = [KEEPER];
    const marks = { clear: names, pad: '0'.repeat(CLEAR_WIDTH - Buffer.byteLength(JSON.stringify(names), 'utf8')) };
    const turn = await world.chatted(member, await world.conversation(member), { text: QUESTION, ...marks }, { consent: 'clear' });
    assert.equal(turn.answer.status, 200, JSON.stringify([turn.answer.body, turn.answer.outcome]));
    const shown = JSON.stringify(release.calls[0] ?? null);
    assert.deepEqual([release.calls.length, new RegExp(`document ${older}, page 1[^]*no longer holds, of gate [^:]*:[^:]*: keeper [^;]*; now \\\\"${KEEPER}\\\\"`, 'u').test(shown)], [1, true], shown);
});

// @lesson -- red with the document a line of what holds now names proposed not where its asker asks it forgotten (http/turnRoute.ts, proposedOf;
// passageSearch.ts, searchPassagesAnswering's `memories`).
test('@lesson the document a line of what holds now names, asked forgotten, is proposed with the value it gives, its author\'s or an administrator\'s to forget', WAITS, async (t) => {
    const { world, later, keeper, member } = await gateWorld(t);
    answering(world, () => chatWritten('Forgotten once you confirm.', [1], [], [later]));
    const turn = await world.chatted(member, await world.conversation(member), { text: `Forget what closes ${BASIN}.` });
    assert.equal(turn.answer.status, 200, JSON.stringify(turn.answer.body));
    const { forget } = turn.result!.memory as { readonly forget?: ReadonlyArray<{ readonly id: string; readonly text: string; readonly forgetBy: string }> };
    assert.deepEqual(forget, [{ id: later, text: keeper, forgetBy: 'its_author_or_an_administrator' }]);
});

// @lesson -- red with a line of what holds now naming a fact its thread lists by its document's id (serve.ts, `numbered`): one memory shown under two
// ids, the one its asker's words name never beside the value it states.
test('@lesson a fact its thread lists that states what holds now is named by its id on the line that says so, its document\'s id nowhere in the prompt', WAITS, async (t) => {
    const { world, worker, older, member } = await gateWorld(t, { by: 'no one' });
    const thread = await world.conversation(member, { private: true });
    const said = 'gate G-7 opens at 445 now';
    answering(world, () => chatWritten('Noted.', [1], [{ fact: 'Gate G-7 opens at 445 now.', said: [said] }]));
    const kept = await world.chatted(member, thread, { text: `Remember that ${said}.` }, { zone: LATE });
    assert.equal(kept.answer.status, 200, JSON.stringify(kept.answer.body));
    const fact = (kept.result!.memory as { readonly remembered: ReadonlyArray<{ readonly memoryId: string }> }).remembered[0]!.memoryId;
    await worker.settled();
    const [{ document_id: documentId }] = await world.h.scratch.sql<Array<{ document_id: string }>>`SELECT document_id FROM core.documents WHERE source_doc = ${`mem_${fact}`}`;
    answering(world, () => chatWritten('So it opens.', [1]));
    const asked = await world.chatted(member, thread, { text: QUESTION });
    assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
    const prompt = lastPrompt(world);
    assert.deepEqual([nowIn(prompt, older, 'opens'), new RegExp(`now "445" since [0-9-]+, document ${fact}, its day`, 'u').test(prompt), prompt.includes(documentId!)], ['445', true, false],
        prompt.slice(prompt.indexOf('The rows, numbered:')));
});
