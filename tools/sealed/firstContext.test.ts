// An answer that rests on a document its agent's first context listed, on the real path: the first search shows neither of two titled
// documents, the context lists both, and the agent's answer names one's title. Its sources take the document it rests on or names -- by its
// address, its id, a value its title writes, in a masked answer and in a released one -- and no other the context listed: the other's
// deletion leaves it as it was, its own's retires it; in clear, a name its title holds renders by that title's write. The list is a read of
// its own: an answer resting on one document's entry is complete as the rest of what it rests on, one resting on several is sent back once
// where the list holds a part. Invented names only.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { parseTags } from '../../packages/gbtag/src/index.ts';
import { CONTEXT_DOCUMENTS } from '../../packages/masker-wire/src/index.ts';
import { chatWritten, releaseWritten, valuesWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { CACHE_ON_NO_FAST, TEST_LINEUP, providerDouble, type Attempt } from '../../packages/model-client/src/testing/transport.ts';
import { CLEAR_WIDTH } from '../../packages/seal/src/index.ts';
import { partialNote } from '../../services/core/src/answer/agent.ts';
import { textsOf } from '../../services/core/src/ingest/document/derived.ts';
import { BRIEF_CALLER } from '../../services/core/src/ingest/document/brief.ts';
import { STAGE_BRIEF } from '../../services/core/src/ingest/document/testing/stageAnswers.ts';
import { RETIRED_NOTES } from '../../services/core/src/repositories/derivedAnswers.ts';
import { ANSWER_K } from '../../services/core/src/repositories/passageSearch.ts';
import { eraseDocument } from '../../services/core/src/repositories/storeErasure.ts';
import { releaseNames } from '../../services/core/src/repositories/testing/releaseSwitches.ts';
import { releaseDouble } from '../../services/masker/src/model/testing/releaseDouble.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { PROJECT, sealedWorld, type SealedWorld } from './testing/world.ts';
import { worldStageAnswer } from './testing/worker.ts';

const WAITS = { timeout: 240_000 };
const QUESTION = 'Which document is the winter ferry timetable?';
/** A name a turn marks in clear, which its question writes: what its agent's last answer is released with. */
const ORG = 'Halvercombe Lettings';
const markOf = (names: readonly string[]) => ({ clear: names, pad: '0'.repeat(CLEAR_WIDTH - Buffer.byteLength(JSON.stringify(names), 'utf8')) });
/**
 * The titled documents, each by its page, the words of it its brief's call is known by, and its title: one the answer names the title of, one
 * it never names, one whose page and title name a person, one whose title writes an amount, one whose title writes the amount its page writes;
 * one whose title names the company a turn marks, one of a script with no spaces, one titled by one word; no page writes a word of the question.
 */
const KEEPER = 'Isbeth Varnholm';
const NAMED = { page: 'TEST Departures leave the quay at seven and at nine.', mark: 'Departures leave the quay', title: 'Winter ferry timetable' };
const OTHER = { page: 'TEST The kiosk sells tea and bread by the gate.', mark: 'The kiosk sells tea', title: 'Kiosk price list' };
const KEPT = { page: `TEST ${KEEPER} keeps the rota at the quay.`, mark: 'keeps the rota at the quay', title: `Ferry rota of ${KEEPER}, paid by card 4111 1111 1111 1111` };
/** The card a titled document's title holds, as its masked text writes it. */
const CARD = '[CARD_*1111]';
const DUES = { page: 'TEST Dues are paid at the office before noon.', mark: 'Dues are paid at the office', title: 'Harbour dues of 4,200 EUR' };
const SHEET = { page: 'TEST Sheet 7 of the harbour register: the fee was 7,250 EUR.', mark: 'Sheet 7 of the harbour register' };
const HARBOURED = { page: 'TEST Boats sail from the pier at seven, the harbour office says.', mark: 'Boats sail from the pier at seven', title: `Winter ferry timetable of ${ORG}` };
const SCRIPT = { page: 'TEST 冬季渡轮每天早上七点从码头出发。', mark: '冬季渡轮每天早上七点', title: '冬季渡轮时刻表' };
const WORD = { page: 'TEST It waits at the pier all night.', mark: 'It waits at the pier all night', title: 'Ferry' };
/** An amount's tag, as a masked text writes it. */
const AMOUNT = /\[AMOUNT_[0-9a-f]{16}_[1-9][0-9]*\]/gu;
/** Pages whose words are the question's, as many as its first search shows: its rows, before either titled document's. */
const notice = (n: number) => `TEST Pier notice ${n}: which document, which winter ferry timetable.`;

/** The brief a stage writes of a document: a titled one's its title, the sheet's the amount its masked page writes, any other the suites' own. */
const briefOf = (sent: Attempt) => {
    if (!sent.caller.startsWith(BRIEF_CALLER)) return worldStageAnswer(sent);
    const titled = [NAMED, OTHER, KEPT, DUES, HARBOURED, SCRIPT, WORD].find((d) => sent.prompt.includes(d.mark));
    const sheet = sent.prompt.includes(SHEET.mark) ? `Harbour fee of ${[...sent.prompt.matchAll(AMOUNT)].at(-1)?.[0] ?? 'none'}` : undefined;
    return { text: JSON.stringify({ ...STAGE_BRIEF, title: sheet ?? titled?.title ?? STAGE_BRIEF.title }) };
};

type Answer = { position: number; text: string; answer: { member?: { restsOn?: unknown[] } }; source_writes: string[]; source_versions: string[] };
const answersOf = async (world: SealedWorld): Promise<Answer[]> => [...await world.h.scratch.sql<Answer[]>`
    SELECT position, text, answer, source_writes, source_versions FROM core.conversation_messages WHERE role = 'answer' ORDER BY conversation_id, position`];

/** A document's own writes, its pages' and its brief's; and the writes its brief's texts name, its own first, as a completion's source reads them. */
const writesOf = async (world: SealedWorld, documentId: string): Promise<string[]> => (await world.h.scratch.sql<Array<{ ns: string | null }>>`
    SELECT tier3_ns AS ns FROM core.passages WHERE document_id = ${documentId} UNION SELECT brief_ns FROM core.documents WHERE document_id = ${documentId}`)
    .flatMap((row) => (row.ns === null ? [] : [row.ns]));
const briefNames = async (world: SealedWorld, documentId: string): Promise<string[]> => {
    const [row] = await world.h.scratch.sql<Array<{ ns: string; brief: unknown }>>`SELECT brief_ns AS ns, brief FROM core.documents WHERE document_id = ${documentId}`;
    return [...new Set([row!.ns, ...textsOf(row!.brief).flatMap(({ text }) => parseTags(text).flatMap((tag) => (tag.kind === 'tier3' ? [tag.namespace] : [])))])];
};

/**
 * The forms an answer's text and rows name the titled document in, beside the first search's first row: its address, its id, its id in
 * capitals with its `_` escaped as markdown writes it, its title as its model read it in another case, or that title's paraphrase.
 */
type Named = 'address' | 'id' | 'escaped' | 'title' | 'paraphrase';
const namedText = (form: Named, documentId: string, title: string = NAMED.title): string => (form === 'title' ? `The ${title.toUpperCase()} is the one the notices ask for.`
    : form === 'paraphrase' ? 'The timetable of the ferries in winter is the one the notices ask for.'
        : `The document ${form === 'escaped' ? documentId.toUpperCase().replace('_', '\\_') : documentId} is the one asked for.`);
const namedRows = (documentId: string, form: Named) => (form === 'address' ? [1, { document: documentId }] : [1]);

/** The agent's answer, as its model writes it: the document in `form`. */
const answerOf = (documentId: string, form: Named = 'address') => ({ tool: 'answer', call: null, answer: {
    text: namedText(form, documentId), rows: namedRows(documentId, form), from: 'memory', remember: [], forget: [] } });

/**
 * A world of the notices, as many as the first search shows, of two titled documents, `named` and the other, and of the documents of `more`,
 * their stages run on the briefs' double, and a member signed in; the names' families released where `over` gives a release.
 */
async function titledWorld(t: TestContext, over: Parameters<typeof sealedWorld>[1] = {}, page: string = NAMED.page, more: readonly string[] = []) {
    const world = await sealedWorld(t, over);
    const member = await world.signIn();
    if (over.release !== undefined) await releaseNames(world.h.scratch, PROJECT);
    const ingested = async (page: string) => {
        const reply = await world.ingest(member, page);
        assert.equal(reply.status, 202, JSON.stringify(reply.body));
        return reply.body.documentId!;
    };
    for (let n = 1; n <= ANSWER_K; n++) await ingested(notice(n));
    const named = await ingested(page);
    const other = await ingested(OTHER.page);
    const added: string[] = [];
    for (const text of more) added.push(await ingested(text));
    const worker = await world.worker(t, { models: { transport: providerDouble(briefOf), lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    await worker.settled();
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    return { world, member, named, other, added };
}

/** What the first answer's sources hold of the two titled documents: the versions, and whether every write the named one's brief names is among them. */
async function sourcesOf(world: SealedWorld, first: Answer, named: string, other: string) {
    const otherWrites = await writesOf(world, other);
    return {
        named: [first.source_versions.filter((v) => v.startsWith(`${named}:`)), (await briefNames(world, named)).every((ns) => first.source_writes.includes(ns))],
        other: [first.source_versions.filter((v) => v.startsWith(`${other}:`)), first.source_writes.filter((ns) => otherWrites.includes(ns))],
    };
}

/** The deletion of the listed document the answer does not rest on, then of the named one: the answers' texts after each. */
async function walked(world: SealedWorld, named: string, other: string) {
    assert.deepEqual(await eraseDocument(world.h.scratch.db, { projectId: PROJECT, documentId: other }), { erased: true });
    const afterOther = await answersOf(world);
    assert.deepEqual(await eraseDocument(world.h.scratch.db, { projectId: PROJECT, documentId: named }), { erased: true });
    return { afterOther, afterNamed: (await answersOf(world)).map((a) => a.text) };
}

// @lesson -- red with every document an agent's first context listed taken for its answer's sources, rested on or not (services/core/src/
// answer/serve.ts; source.ts), or with none taken by its address, its id in any case or its title its text writes (packages/masker-wire,
// ledger.ts, listedIn; agent.ts, runAgent): a listed document the answer never rested on, deleted, retires it; or the answer that writes the
// title or the id of the one deleted, citing another row, still names that document in its history.
test('@lesson an answer resting on one document its first context listed, by its address, its id, its id in capitals and escaped as markdown writes it, or its title its text writes in another case beside another row, is left as it was by the deletion of another the context listed, and retired by its own; one writing a paraphrase of that title rests on no listed document, the declared residual; each turn at the same statements, round trips and calls', WAITS, async (t) => {
    const costs: unknown[] = [];
    for (const form of ['address', 'id', 'escaped', 'title', 'paraphrase'] as const) {
        const { world, member, named, other } = await titledWorld(t);
        const conversation = await world.conversation(member);
        world.model.script = (attempt) => ({ text: JSON.stringify(attempt.purpose === 'answer' ? chatWritten('not stated', [], [], [], 'unknown') : answerOf(named, form)) });
        const { turn: asked, ...cost } = await counted(world, () => world.chatted(member, conversation, { text: QUESTION }));
        t.diagnostic(JSON.stringify({ form, ...cost }));
        costs.push(cost);
        assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
        const found = (asked.result?.data ?? []) as ReadonlyArray<{ readonly documentId: string; readonly ordinal: number; readonly text: string }>;
        assert.equal(found.length, ANSWER_K, 'the control: the first search shows as many rows as it may');
        assert.deepEqual(found.filter((row) => row.documentId === named || row.documentId === other), [], 'the control: neither titled document among them');
        assert.ok(world.model.attempts.some((attempt) => attempt.purpose === 'reason' && [named, other].every((d) => attempt.prompt.includes(d))),
            'the control: the agent\'s context lists both');
        const [first] = await answersOf(world);
        assert.deepEqual([first!.text.toLowerCase().includes(NAMED.title.toLowerCase()), first!.text.includes(named)], [form === 'title', form === 'address' || form === 'id'],
            `the control: the title written in its own form alone, the id as minted in two: ${first!.text}`);
        assert.deepEqual(first!.answer.member?.restsOn, [{ documentId: found[0]!.documentId, ordinal: found[0]!.ordinal }, ...(form === 'address' ? [{ documentId: named }] : [])],
            `${form}: the first search's first row, and the document its context listed by its address where it cites it`);
        assert.deepEqual(await sourcesOf(world, first!, named, other), { named: form === 'paraphrase' ? [[], false] : [[`${named}:1`], true], other: [[], []] },
            `${form}: the version of the one it rests on or names and every write its brief names, none of the other's`);
        const { afterOther, afterNamed } = await walked(world, named, other);
        assert.deepEqual(afterOther, [first], `${form}: a listed document it neither rests on nor names, deleted: the answer as it was`);
        assert.deepEqual(afterNamed, [form === 'paraphrase' ? first!.text : RETIRED_NOTES.deleted], `${form}: the document it rests on or names, deleted: retired`);
    }
    assert.deepEqual(costs.slice(1), costs.slice(1).map(() => costs[0]), 'every form: the same statements, round trips, masker and model calls');
});

// @lesson -- red with a release that tells the core nothing of the listed documents its answer rests on or names (services/masker/src/calls/
// releaseCall.ts, release; services/core/src/answer/serve.ts, releaseAt), or reads its titles as masked (packages/masker-wire, listedIn's
// `shown`): a marked turn's released answer resting on a listed document, by its address, its id or its title in clear, outlives its deletion.
test('@lesson a marked turn\'s released answer resting on one document its agent\'s first context listed, by its address, its id or its title as its model read it, the marked name in clear, is left as it was by the deletion of another the context listed, and retired by its own; at the statements, round trips and calls of a release', WAITS, async (t) => {
    for (const form of ['address', 'id', 'title'] as const) {
        const answered = { text: '', rows: [] as readonly unknown[] };
        const release = releaseDouble(() => ({ answer: { ...releaseWritten(answered.text, answered.rows), remembers: false }, json: true }));
        const { world, member, named, other } = await titledWorld(t, { ner: nerDouble({ names: [{ surface: ORG, category: 'organization' }] }), release }, HARBOURED.page);
        [answered.text, answered.rows] = [namedText(form, named, HARBOURED.title), namedRows(named, form)];
        world.model.script = (attempt) => (attempt.purpose === 'reason' ? { text: JSON.stringify(valuesWritten()) } : undefined);
        const conversation = await world.conversation(member);
        const asked = await counted(world, () => world.chatted(member, conversation, { text: `${QUESTION} ${ORG} keeps it.`, ...markOf([ORG]) }, { consent: 'clear', want: 'reason' }), release);
        assert.equal(asked.turn.answer.status, 200, JSON.stringify(asked.turn.answer.body));
        assert.ok(release.calls.length === 1 && release.calls[0]!.prompt.includes(named) && release.calls[0]!.prompt.includes(other),
            'the control: released once, its prompt listing both');
        const [{ title }] = await world.h.scratch.sql<Array<{ title: string }>>`SELECT brief ->> 'title' AS title FROM core.documents WHERE document_id = ${named}`;
        assert.match(title, /^Winter ferry timetable of \[ORGANIZATION_[0-9a-f]{16}\]$/u, 'the control: its title holds the marked name by its tag');
        t.diagnostic(JSON.stringify({ form, statements: asked.statements, trips: asked.trips, masker: asked.masker, models: asked.models }));
        const [first] = await answersOf(world);
        assert.ok(first!.answer.member !== undefined && 'released' in first!.answer.member, 'the control: its thread keeps a released answer');
        assert.deepEqual(await sourcesOf(world, first!, named, other), { named: [[`${named}:1`], true], other: [[], []] },
            `${form}: the version of the one it rests on or names and every write its brief names, none of the other's`);
        const { afterOther, afterNamed } = await walked(world, named, other);
        assert.deepEqual(afterOther, [first], `${form}: a listed document it neither rests on nor names, deleted: the answer as it was`);
        assert.deepEqual(afterNamed, [RETIRED_NOTES.deleted], `${form}: the document it rests on or names, deleted: retired`);
    }
});

// @lesson -- red with a listed title sought word by word, or read as no words of an answer (packages/masker-wire, ledger.ts, listedIn): an
// answer that writes a title of a script with no spaces inside a sentence of it outlives that document's deletion; and red with a one-word
// title sought apart from the words around it: the cautious tie its owner accepts is lost, the answer kept past the deletion.
test('@lesson an answer writing a listed title of a script with no spaces, inside a longer sentence of that script, rests on that document and is retired by its deletion; one writing a one-word title as any of its words is tied to that document too, the cautious tie; a listed document neither writes, deleted, retires neither', WAITS, async (t) => {
    const { world, member, named: word, other, added: [script] } = await titledWorld(t, {}, WORD.page, [SCRIPT.page]);
    const answered = (text: string) => async () => {
        world.model.script = (attempt) => ({ text: JSON.stringify(attempt.purpose === 'answer' ? chatWritten('not stated', [], [], [], 'unknown')
            : { tool: 'answer', call: null, answer: { text, rows: [1], from: 'memory', remember: [], forget: [] } }) });
        const asked = await world.chatted(member, await world.conversation(member), { text: QUESTION });
        assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
        assert.ok(world.model.attempts.some((attempt) => attempt.purpose === 'reason' && attempt.prompt.includes(`${script} | ${SCRIPT.title} |`)), 'the control: its context lists the title');
        const rows = (asked.result?.data ?? []) as ReadonlyArray<{ readonly documentId: string }>;
        assert.deepEqual(rows.filter((row) => [script, word, other].includes(row.documentId)), [], 'the control: no titled document among the first search\'s rows');
        return text;
    };
    const written = await answered(`TEST：这份文件就是${SCRIPT.title}，请查看。`)();
    const tied = await answered(`The ${NAMED.title.toLowerCase()} is the one the notices ask for.`)();
    const texts = async () => (await answersOf(world)).map((a) => a.text).sort();
    assert.deepEqual(await texts(), [written, tied].sort(), 'the control: both answers kept');
    assert.deepEqual(await eraseDocument(world.h.scratch.db, { projectId: PROJECT, documentId: other }), { erased: true });
    assert.deepEqual(await texts(), [written, tied].sort(), 'a listed document neither writes, deleted: both as they were');
    assert.deepEqual(await eraseDocument(world.h.scratch.db, { projectId: PROJECT, documentId: script }), { erased: true });
    assert.deepEqual(await texts(), [RETIRED_NOTES.deleted, tied].sort(), 'the title of no spaces, deleted: the answer that writes it inside its sentence retired');
    assert.deepEqual(await eraseDocument(world.h.scratch.db, { projectId: PROJECT, documentId: word }), { erased: true });
    assert.deepEqual(await texts(), [RETIRED_NOTES.deleted, RETIRED_NOTES.deleted], 'the one-word title, deleted: the answer that writes its word retired, the cautious tie');
});

/** A rendering's values by their tags: an answer's, or a history's message's. */
type Valued = { readonly tag: string; readonly value?: string; readonly reason?: string };
const valuesOf = (values: readonly Valued[] | undefined) => new Map((values ?? []).map((v) => [v.tag, v.value ?? v.reason]));

// @lesson -- red with a document's row read as none in clear (services/core/src/repositories/storeReads.ts, readAnswerMaterial's briefs;
// services/core/src/http/clearRendering.ts, answerMemberOf; turnRoute.ts, historyAnswer): the name and the card an answer copies of the title
// it rests on render not_held, in its reply and in its history, the title's write and text read by nothing.
test('@lesson an answer in clear resting on a document its first context listed renders the name and the card that document\'s title holds, in its reply and in its history', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: KEEPER, category: 'person' }] }) });
    const member = await world.signIn();
    const ingested = async (page: string) => {
        const reply = await world.ingest(member, page);
        assert.equal(reply.status, 202, JSON.stringify(reply.body));
        return reply.body.documentId!;
    };
    for (let n = 1; n <= ANSWER_K; n++) await ingested(notice(n));
    const kept = await ingested(KEPT.page);
    const worker = await world.worker(t, { models: { transport: providerDouble(briefOf), lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    await worker.settled();
    const keeper = `[PERSON_${world.identityOfName('PERSON', KEEPER)}]`;
    const [{ title }] = await world.h.scratch.sql<Array<{ title: string }>>`SELECT brief ->> 'title' AS title FROM core.documents WHERE document_id = ${kept}`;
    assert.equal(title, `Ferry rota of ${keeper}, paid by card ${CARD}`, 'the control: its title holds her tag and the card\'s');
    const conversation = await world.conversation(member);
    world.model.script = (attempt) => ({ text: JSON.stringify(attempt.purpose === 'answer' ? chatWritten('not stated', [], [], [], 'unknown') : { tool: 'answer', call: null,
        answer: { text: `The ferry rota of ${keeper}, paid by ${CARD}, is the document ${kept}.`, rows: [1, { document: kept }], from: 'memory', remember: [], forget: [] } }) });
    const asked = await world.chatted(member, conversation, { text: QUESTION }, { consent: 'clear' });
    assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
    assert.ok(!((asked.result?.data ?? []) as ReadonlyArray<{ readonly documentId: string }>).some((row) => row.documentId === kept), 'the control: the first search shows it not');
    const rendered = valuesOf((asked.rendered as { answer?: { values?: Valued[] } }).answer?.values);
    assert.deepEqual([rendered.get(keeper), rendered.get(CARD)], [KEEPER, '**** 1111'], 'its reply: her name by the title\'s write, the card the title holds');
    const read = await world.history(member, conversation);
    assert.ok(read.rendered !== null, `the client opened it: ${read.refused}`);
    const history = valuesOf(read.rendered.data[1]!.values as Valued[]);
    assert.deepEqual([history.get(keeper), history.get(CARD)], [KEEPER, '**** 1111'], 'its history');
    // The answer as though it had seen another version of the document than the one it stands at: its turn asked again renders nothing of it;
    // and beside a second answer resting on it, one page of the history reads the document once, at the version the second saw, for it alone.
    await world.h.scratch.sql`UPDATE core.conversation_messages SET source_versions = pg_catalog.array_replace(source_versions, ${`${kept}:1`}, ${`${kept}:2`})
        WHERE role = 'answer' AND position = 2`;
    const again = await world.chatted(member, conversation, { text: QUESTION }, { consent: 'clear', message: asked.message, idempotencyKey: asked.idempotencyKey });
    assert.equal(again.answer.outcome?.repeated, true, 'the control: the turn asked again');
    assert.equal(valuesOf((again.rendered as { answer?: { values?: Valued[] } }).answer?.values).get(keeper), 'not_held', 'its turn asked again');
    assert.equal((await world.chatted(member, conversation, { text: QUESTION }, { consent: 'clear' })).answer.status, 200);
    const later = await world.history(member, conversation);
    assert.deepEqual([1, 3].map((at) => valuesOf(later.rendered?.data[at]!.values as Valued[]).get(keeper)), ['not_held', KEEPER],
        'its history, the version the first saw no longer the document\'s');
});

// @lesson -- red with the values an answer's text writes left out of its sources (services/core/src/answer/serve.ts, after the agent): an
// answer that copies the amount a listed document's title holds, citing that document by no address, keeps it past the document's deletion.
test('@lesson an answer that writes a value a listed document\'s title holds rests on it, by no address: that document\'s deletion retires it', WAITS, async (t) => {
    const world = await sealedWorld(t, {});
    const member = await world.signIn();
    const ingested = async (page: string) => {
        const reply = await world.ingest(member, page);
        assert.equal(reply.status, 202, JSON.stringify(reply.body));
        return reply.body.documentId!;
    };
    for (let n = 1; n <= ANSWER_K; n++) await ingested(notice(n));
    const dues = await ingested(DUES.page);
    const worker = await world.worker(t, { models: { transport: providerDouble(briefOf), lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    await worker.settled();
    const conversation = await world.conversation(member);
    const amount = new RegExp(`^${dues} \\| Harbour dues of (\\[AMOUNT_[0-9a-f]{16}_1\\])`, 'mu');
    world.model.script = (attempt) => ({ text: JSON.stringify(attempt.purpose === 'answer' ? chatWritten('not stated', [], [], [], 'unknown') : { tool: 'answer', call: null,
        answer: { text: `The harbour dues are ${amount.exec(attempt.prompt)?.[1] ?? 'unknown'}.`, rows: [1], from: 'memory', remember: [], forget: [] } }) });
    const asked = await world.chatted(member, conversation, { text: QUESTION });
    assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
    const [first] = await answersOf(world);
    const [{ ns }] = await world.h.scratch.sql<Array<{ ns: string }>>`SELECT brief_ns AS ns FROM core.documents WHERE document_id = ${dues}`;
    assert.ok(first!.text.includes(`[AMOUNT_${ns}_1]`), `the control: its text writes the title's amount: ${first!.text}`);
    assert.deepEqual(first!.answer.member?.restsOn?.length, 1, 'the control: it rests on the first search\'s row alone, by address');
    assert.ok(first!.source_writes.includes(ns), 'the write of the value its text writes among its sources');
    assert.deepEqual(await eraseDocument(world.h.scratch.db, { projectId: PROJECT, documentId: dues }), { erased: true });
    assert.deepEqual((await answersOf(world)).map((a) => a.text), [RETIRED_NOTES.deleted], 'the document whose title\'s amount it writes, deleted: retired');
});

// @lesson -- red with a listed title's card read as no part of its value (packages/masker-wire, ledger.ts, listedIn): an answer that copies the
// card's tag a listed title writes, resting on the first search's row, outlives that document's deletion, its last four digits kept.
test('@lesson an answer that writes the card a listed document\'s title holds, as the masked title writes it, rests on that document by no address: its deletion retires it; one that writes the person\'s tag that title holds, an opaque id, does not; a listed document neither writes, deleted, retires neither', WAITS, async (t) => {
    const { world, member, named: kept, other } = await titledWorld(t, { ner: nerDouble({ names: [{ surface: KEEPER, category: 'person' }] }) }, KEPT.page);
    const keeper = `[PERSON_${world.identityOfName('PERSON', KEEPER)}]`;
    const [{ title }] = await world.h.scratch.sql<Array<{ title: string }>>`SELECT brief ->> 'title' AS title FROM core.documents WHERE document_id = ${kept}`;
    assert.equal(title, `Ferry rota of ${keeper}, paid by card ${CARD}`, 'the control: its title holds her tag and the card\'s');
    const answered = async (text: string) => {
        world.model.script = (attempt) => ({ text: JSON.stringify(attempt.purpose === 'answer' ? chatWritten('not stated', [], [], [], 'unknown')
            : { tool: 'answer', call: null, answer: { text, rows: [1], from: 'memory', remember: [], forget: [] } }) });
        const asked = await world.chatted(member, await world.conversation(member), { text: QUESTION });
        assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
        const rows = (asked.result?.data ?? []) as ReadonlyArray<{ readonly documentId: string }>;
        assert.deepEqual(rows.filter((row) => row.documentId === kept || row.documentId === other), [], 'the control: no titled document among the first search\'s rows');
        return text;
    };
    const [paid, herTag] = [await answered(`The rota was paid by ${CARD}.`), await answered(`The rota is kept by ${keeper}.`)];
    const texts = async () => (await answersOf(world)).map((a) => a.text).sort();
    assert.deepEqual(await eraseDocument(world.h.scratch.db, { projectId: PROJECT, documentId: other }), { erased: true });
    assert.deepEqual(await texts(), [paid, herTag].sort(), 'a listed document neither writes, deleted: both as they were');
    assert.deepEqual(await eraseDocument(world.h.scratch.db, { projectId: PROJECT, documentId: kept }), { erased: true });
    assert.deepEqual(await texts(), [RETIRED_NOTES.deleted, herTag].sort(), 'the document whose title\'s card it writes, deleted: retired; the one writing her tag alone, as it was');
});

/** The reply of a turn's first tool call, as its agent's later prompts hold it. */
const replyOf = (prompt: string): string => /^Its reply: (.*)$/mu.exec(prompt)?.[1] ?? '';

/**
 * A turn's model: the direct answer states nothing; its agent reads whole the first page of the document `doc` names of its first prompt, then
 * answers what `text` writes of the prompt it reads, resting on the rows `rows` names of that document and of that prompt.
 */
const readsThenAnswers = (doc: (prompt: string) => string, text: (prompt: string) => string, rows: (doc: string, prompt: string) => readonly unknown[]) => {
    let [steps, read] = [0, ''];
    return (attempt: Attempt) => {
        if (attempt.purpose === 'answer') return { text: JSON.stringify(chatWritten('not stated', [], [], [], 'unknown')) };
        steps += 1;
        if (steps === 1) read = doc(attempt.prompt);
        return { text: JSON.stringify(steps === 1 ? { tool: 'read', call: JSON.stringify({ doc: read, page: 1 }), answer: null }
            : { tool: 'answer', call: null, answer: { text: text(attempt.prompt), rows: rows(read, attempt.prompt), from: 'memory', remember: [], forget: [] } }) };
    };
};

/** A turn's statements, round trips, the masker's calls and the models', measured around `act`; and its answer. */
async function counted<T>(world: SealedWorld, act: () => Promise<T>, release?: { readonly calls: readonly unknown[] }) {
    world.h.log.clear();
    const relay = world.h.relay!.counts();
    const masker = Object.values(world.calls).reduce((n, k) => n + k, 0);
    const models = world.model.attempts.length + (release?.calls.length ?? 0);
    const turn = await act();
    return {
        turn, statements: world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/u.test(text)).length, trips: world.h.relay!.counts().roundTrips - relay.roundTrips,
        masker: Object.values(world.calls).reduce((n, k) => n + k, 0) - masker, models: world.model.attempts.length + (release?.calls.length ?? 0) - models,
    };
}

/** A world's member's pages, each ingested and its document's id given; and a turn of the question, its model the script given. */
const turning = (world: SealedWorld, member: Awaited<ReturnType<SealedWorld['signIn']>>) => ({
    ingested: async (page: string) => {
        const reply = await world.ingest(member, page);
        assert.equal(reply.status, 202, JSON.stringify(reply.body));
        return reply.body.documentId!;
    },
    // The model's calls, its answer's steps, completeness and partial reads; its statements, round trips and masker calls; its text and
    // rows, and its last prompt.
    turn: async (script: (attempt: Attempt) => { readonly text: string }) => {
        world.model.script = script;
        const conversation = await world.conversation(member);
        const asked = await counted(world, () => world.chatted(member, conversation, { text: QUESTION }));
        assert.equal(asked.turn.answer.status, 200, JSON.stringify(asked.turn.answer.body));
        const { text, complete, partialReads, steps, restsOn } = asked.turn.result?.answer as { text: string; complete: boolean; partialReads: unknown[]; steps: number; restsOn: unknown[] };
        return {
            counted: { calls: asked.models, steps, complete, partialReads }, cost: { statements: asked.statements, trips: asked.trips, masker: asked.masker },
            text, restsOn, prompt: world.model.attempts.at(-1)!.prompt,
        };
    },
});

// @lesson -- red with the first context's list of documents read with the first search, which is never whole (services/core/src/answer/
// reads.ts, ReadLedger): an answer that read a listed document's page whole and rests on the document by its address, or writes the amount
// only its title writes, goes back once as resting on the first search, a step and a model call more. The sheet's answer, whose amount its
// page writes as its title does, is the control: a whole read showed it either way.
test('@lesson an answer that read a listed document\'s page whole and rests on the document, or on an amount only its title writes, is complete at its first answer where its first context lists every document, its model called three times, each turn at the same statements and round trips', WAITS, async (t) => {
    const world = await sealedWorld(t, {});
    const { ingested, turn } = turning(world, await world.signIn());
    for (let n = 1; n <= ANSWER_K; n++) await ingested(notice(n));
    const named = await ingested(NAMED.page);
    const dues = await ingested(DUES.page);
    const sheet = await ingested(SHEET.page);
    const worker = await world.worker(t, { models: { transport: providerDouble(briefOf), lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    await worker.settled();
    // A turn before those measured: what a world's first turn reads once.
    await turn(readsThenAnswers(() => sheet, () => 'TEST The fee.', (doc) => [{ document: doc, passage: 1 }]));
    const page = await turn(readsThenAnswers(() => named, () => `The ${NAMED.title.toLowerCase()} is the document ${named}.`, (doc) => [{ document: doc, passage: 1 }, { document: doc }]));
    assert.ok(page.prompt.includes(`(${ANSWER_K + 3} of ${ANSWER_K + 3}):`), 'the control: the first context lists every document');
    assert.deepEqual(page.restsOn, [{ documentId: named, ordinal: 1 }, { documentId: named }], 'the control: it rests on the page\'s passage and on the document');
    const title = new RegExp(`^${dues} \\| Harbour dues of (\\[AMOUNT_[0-9a-f]{16}_1\\])`, 'mu');
    const owed = await turn(readsThenAnswers(() => dues, (prompt) => `The harbour dues are ${title.exec(prompt)?.[1] ?? 'unknown'}.`, (doc) => [{ document: doc, passage: 1 }]));
    assert.deepEqual([[...replyOf(owed.prompt).matchAll(AMOUNT)].length, owed.text.includes(title.exec(owed.prompt)?.[1] ?? 'unknown')], [0, true],
        'the control: it writes the amount the listed title writes, which its page does not');
    const fee = await turn(readsThenAnswers(() => sheet, (prompt) => `The fee was ${[...replyOf(prompt).matchAll(AMOUNT)][0]?.[0] ?? 'unknown'}.`, (doc) => [{ document: doc, passage: 1 }]));
    const written = [...replyOf(fee.prompt).matchAll(AMOUNT)][0]?.[0] ?? 'unknown';
    assert.deepEqual([fee.text, fee.prompt.includes(`${sheet} | Harbour fee of ${written} |`)], [`The fee was ${written}.`, true], 'the control: its page and its title write it');
    const atOnce = { calls: 3, steps: 2, complete: true, partialReads: [] };
    t.diagnostic(JSON.stringify({ page: [page.counted.calls, page.cost], owed: [owed.counted.calls, owed.cost], fee: [fee.counted.calls, fee.cost] }));
    assert.deepEqual([page.counted, owed.counted, fee.counted], [atOnce, atOnce, atOnce], 'the page and the document; the amount only its title writes; the sheet\'s');
    assert.deepEqual([owed.cost, fee.cost], [page.cost, page.cost], 'the same statements, round trips and masker calls');
});

// @lesson -- red with the first context's list read as one set whatever an answer rests on of it (packages/masker-wire, ledger.ts, restOf;
// services/core/src/answer/reads.ts, ReadLedger; agent.ts, its notes), its warning dropped, named as the first search, or its titles read
// only where it is whole: past CONTEXT_DOCUMENTS documents an answer resting on the one listed document whose page it read goes back for
// nothing a tool adds, or is taken complete; one resting on two is taken at once; an answer copying a listed title outlives its deletion.
test('@lesson where the reader may read more documents than its first context lists, an answer resting on the one listed document whose page it read whole is taken at once, partial, the list named for the set it leaves out; its row alone, complete; one resting on two listed documents is sent back once, the list named apart from the first search with what it lacks, then taken partial; each turn at the same statements and round trips; one copying a listed title, retired by that document\'s deletion', WAITS, async (t) => {
    const world = await sealedWorld(t, {});
    const { ingested, turn } = turning(world, await world.signIn());
    for (let n = 1; n <= ANSWER_K; n++) await ingested(notice(n));
    // Two titled documents among the 41, of which the list leaves out one at the most.
    const titled = [[await ingested(NAMED.page), NAMED.title], [await ingested(OTHER.page), OTHER.title]] as const;
    for (let n = ANSWER_K + 3; n <= CONTEXT_DOCUMENTS + 1; n++) await ingested(`TEST Gull count ${n}: the gulls nest on the breakwater.`);
    const worker = await world.worker(t, { models: { transport: providerDouble(briefOf), lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    await worker.settled();
    // The documents the context lists that its first search does not show, whose briefs the list alone shows, in its order.
    const unfound = (prompt: string) => {
        const found = new Set([...prompt.matchAll(/^\[\d+\] document (doc_[0-9a-f]{32}),/gmu)].map((m) => m[1]));
        return [...prompt.matchAll(/^(doc_[0-9a-f]{32}) \| /gmu)].map((m) => m[1]!).filter((d) => !found.has(d));
    };
    const first = (prompt: string) => unfound(prompt)[0] ?? 'none';
    const gulls = () => 'TEST The gulls nest on the breakwater.';
    // A turn before those measured: what a world's first turn reads once.
    await turn(readsThenAnswers(first, gulls, (doc) => [{ document: doc, passage: 1 }]));
    const point = await turn(readsThenAnswers(first, gulls, (doc) => [{ document: doc, passage: 1 }, { document: doc }]));
    assert.ok(point.prompt.includes(`(${CONTEXT_DOCUMENTS} of ${CONTEXT_DOCUMENTS + 1}):`), 'the control: the first context lists a part');
    const alone = await turn(readsThenAnswers(first, gulls, (doc) => [{ document: doc, passage: 1 }]));
    const every = await turn(readsThenAnswers(first, () => 'TEST Two gull counts.', (doc, prompt) => [{ document: doc }, { document: unfound(prompt)[1] ?? 'none' }]));
    assert.equal(every.restsOn.length, 2, 'the control: it rests on two listed documents');
    t.diagnostic(JSON.stringify({ point: [point.counted.calls, point.cost], alone: [alone.counted.calls, alone.cost], every: [every.counted.calls, every.cost] }));
    const LISTED_0 = { step: 0, tool: 'records', why: 'cut' } as const;
    assert.equal(/It was sent back: (.*)$/mu.exec(every.prompt)?.[1], partialNote([LISTED_0]), 'the list named, with what it lacks');
    assert.deepEqual([point.counted, alone.counted, every.counted], [{ calls: 3, steps: 2, complete: false, partialReads: [LISTED_0] }, { calls: 3, steps: 2, complete: true, partialReads: [] },
        { calls: 4, steps: 3, complete: false, partialReads: [LISTED_0] }], 'the point at once, partial, the cut named; its row alone; two listed documents, sent back once');
    assert.deepEqual([point.cost, every.cost], [alone.cost, { ...alone.cost, masker: alone.cost.masker + 1 }],
        'the same statements and round trips; a masker call more where a step more is sent back');
    // A listed title copied past the bound, resting on the first search's row: that document among its sources, its deletion retiring it.
    const [id, title] = titled.find(([d, written]) => point.prompt.includes(`${d} | ${written} |`)) ?? assert.fail('no titled document listed');
    const copied = `The ${title.toUpperCase()} is the one asked for.`;
    await turn((attempt) => ({ text: JSON.stringify(attempt.purpose === 'answer' ? chatWritten('not stated', [], [], [], 'unknown')
        : { tool: 'answer', call: null, answer: { text: copied, rows: [1], from: 'memory', remember: [], forget: [] } }) }));
    const [row] = await world.h.scratch.sql<Array<{ conversation: string; position: number }>>`SELECT conversation_id AS conversation, position FROM core.conversation_messages
        WHERE role = 'answer' AND text = ${copied}`;
    assert.ok(row !== undefined, 'the control: the answer that copies the title kept');
    assert.deepEqual(await eraseDocument(world.h.scratch.db, { projectId: PROJECT, documentId: id }), { erased: true });
    const [after] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.conversation_messages WHERE conversation_id = ${row!.conversation} AND position = ${row!.position}`;
    assert.equal(after!.text, RETIRED_NOTES.deleted, 'the listed title\'s document, deleted: the answer that copies it retired');
});
