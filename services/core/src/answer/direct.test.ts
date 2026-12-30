// The direct answer (direct.ts) on a completion of this suite's, as the masker answers one, with no store: one completion of the purpose
// `answer` that reads the question and the rows numbered, each document's brief once; its text as the masker masked it, the rows it rests
// on by their numbers mapped back to their passages, and what it leaves unanswered, where the model says it comes from the memory; and
// none, the agent reading on, where it says otherwise, where no number is a row's, where the step is no answer, where the masker found a
// fault in it, where its words write a form of a handle, or of a tag no row nor the question writes the same way, and where its model
// declines the completion. Its words never decide. Every text here is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ANSWER_FROM, DIRECT_ANSWER_SCHEMA, QUESTION_AMOUNTS_HEAD, type AnswerFrom, type CompletionFaults, type CompletionStep } from '../../../../packages/masker-wire/src/index.ts';
import { MASKED_TEXT_RULES } from '../ingest/document/derived.ts';
import { MaskerRefused, MaskerUnavailable } from '../masker/channel.ts';
import { ANSWER_CALL_MS, directAnswer, type Complete, type DirectInput } from './direct.ts';
import {
    BESIDE_RULE, HOLDS_MORE_RULE, HOLDS_RULE, KEPT_HEAD, LEFT_NOTE, ONE_THING_RULE, READ_DAY_RULE, WRITTEN_RULES, agentPrompt, contextText, directLength, directPrompt, numberedRows, tagsIn, threadLength, threadLines,
    type MovedForModel, type PromptMessage, type PromptRow,
} from './prompts.ts';

const DOC = 'doc_1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f';
const OTHER = 'doc_2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a';
const THIRD = 'doc_3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b';
const PERSON = '[PERSON_4a2b6c8d0e1f3a5b]';
const PLACE = '[LOCATION_7e9f1a3b5c7d9e1f]';
/** The day the memory is read at in these lessons' prompts. */
const DAY = '2026-12-01';
/** The direct answer of a question on its rows, after a turn's conversation where it has one, its prompt the request's on DAY. */
const directOn = ({ question, thread, ...input }: Omit<DirectInput, 'prompt' | 'rows'> & { readonly question: string; readonly rows: readonly PromptRow[]; readonly thread?: readonly PromptMessage[] }) =>
    directAnswer({ ...input, prompt: directPrompt(question, input.rows, DAY, thread) });

const ROWS: PromptRow[] = [
    { documentId: DOC, page: 2, ordinal: 4, text: `${PERSON} rented the mill at ${PLACE}.`, brief: { title: 'Mill tenancy', kind: 'tenancy' }, written: '2026-11-30 #1 by yours',
        day: '2026-11-02', alsoSaid: [], displaced: null, beside: [], moved: [] },
    { documentId: DOC, page: 3, ordinal: 6, text: 'The rent was paid each quarter.', brief: { title: 'Mill tenancy', kind: 'tenancy' }, written: '2026-11-30 #1 by yours',
        day: '2026-11-02', alsoSaid: ['received 2026-10-01'], displaced: { by: THIRD, day: '2026-11-20', writer: 'person', now: 'The rent is paid each month.' }, beside: [], moved: [] },
    { documentId: OTHER, page: 1, ordinal: 1, text: 'A notice of the harbour board.', brief: null, written: 'day unknown by writer unknown', day: null, alsoSaid: [],
        displaced: null, beside: [], moved: [] },
];

const NO_FAULTS: CompletionFaults = Object.freeze({ handles: [], tags: [], forms: 0 });
/** The direct answer's step as the masker hands it back: its text masked, its rows by their numbers, where it says it comes from, its faults, what it
 * leaves, and the tags its masking wrote for the model's words the sources hold, none absent. */
const said = (text: string, rows: number[] = [1], from: AnswerFrom = 'memory', faults: CompletionFaults = NO_FAULTS, unanswered: string[] = [],
    sourced: readonly string[] = []): CompletionStep => ({ kind: 'answer', text, rows, from, faults, unanswered, ...(sourced.length === 0 ? {} : { sourced }) });
/** The direct answer as the request keeps it: its text, the passages it rests on by their numbers, those numbers, what it leaves. */
const kept = (text: string, rests: ReadonlyArray<readonly [number, string, number]>, unanswered: string[] = []) =>
    ({ text, restsOn: rests.map(([, documentId, ordinal]) => ({ documentId, ordinal })), rows: rests.map(([n]) => n), unanswered });

/** A completion of this suite's: each call kept with the budget it was handed, answered by `step` in one request of the model's, or refused. */
function answering(step: CompletionStep | Error) {
    const calls: Array<Parameters<Complete>[0] & { readonly budgetMs: number }> = [];
    const complete: Complete = async (model, budgetMs) => {
        calls.push({ ...model, budgetMs });
        if (step instanceof Error) throw step;
        return { step, asks: 1 };
    };
    return { calls, complete };
}

const ask = (completion: ReturnType<typeof answering>, question = `What did ${PERSON} rent?`) =>
    directOn({ complete: completion.complete, question, rows: ROWS, timeoutMs: ANSWER_CALL_MS });


test('@lesson one completion of the purpose `answer`, which the masker holds to the strict schema: the question and the rows numbered, each document\'s brief once, before its first row; no cache break, its budget the call\'s', async () => {
    const completion = answering(said(`${PERSON} rented the mill.`));
    await ask(completion);
    assert.equal(completion.calls.length, 1);
    const [call] = completion.calls;
    assert.deepEqual([call!.purpose, call!.cacheBreaks, call!.budgetMs], ['answer', [], ANSWER_CALL_MS]);
    assert.deepEqual(DIRECT_ANSWER_SCHEMA.schema.required, ['text', 'rows', 'from', 'unanswered']);
    assert.equal(DIRECT_ANSWER_SCHEMA.schema.additionalProperties, false);
    assert.deepEqual((DIRECT_ANSWER_SCHEMA.schema.properties as Record<string, { enum?: unknown }>).from!.enum, ANSWER_FROM);
    const prompt = call!.prompt;
    assert.match(prompt, /The question: What did \[PERSON_4a2b6c8d0e1f3a5b\] rent\?/u);
    assert.equal(prompt.split('Mill tenancy').length - 1, 1, 'a document\'s brief once');
    assert.match(prompt, /\[1\] document doc_1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f, page 2, passage 4: \[PERSON_4a2b6c8d0e1f3a5b\] rented the mill/u);
    assert.match(prompt, /\[3\] document doc_2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a, page 1, passage 1: A notice of the harbour board\./u);
});

// @lesson -- red with the direct answer's prompt asking for a word for "the rows do not hold it" (prompts.ts, directPrompt): the model writes
// it as an answer no reply shows. It asks where the answer comes from, the memory read further where the rows do not hold it. Red with the
// text let say what the rows do not give: a release's part, kept beside the agent's answer, then says the answer's facts cannot be found.
test('@lesson the direct answer\'s prompt asks where the answer comes from, "memory" on the rows it lists, else "knowledge" or "unknown" and no row, the memory read further', async () => {
    const completion = answering(said(`${PERSON} rented the mill.`));
    await ask(completion);
    const prompt = completion.calls[0]!.prompt;
    assert.ok(prompt.includes('say in "from" where it comes from: "memory" where the rows you list state it; where the rows do not hold the answer, no row and "knowledge" or "unknown": the memory is read further.'), prompt);
    assert.ok(prompt.includes('List in "unanswered" each part of what the question asks that your answer does not give, each in a few words; none where it gives all the question asks: the memory is read further for each part listed.'), prompt);
    assert.ok(prompt.includes('it says only what the rows give, and what they do not give is written in "unanswered" alone, never in "text".'), prompt);
    assert.ok(prompt.includes('{"text": ..., "rows": [numbers], "from": "memory", "knowledge" or "unknown", "unanswered": [parts]}'), prompt);
    assert.ok(!/not stated/iu.test(prompt), 'no words asked for an answer the rows do not hold');
});

test('the answer as the masker handed it, tags copied, and the rows it rests on by their numbers, each once, a number of no row dropped', async () => {
    const answer = await ask(answering(said(`${PERSON} rented the mill at ${PLACE}.`, [2, 1, 2, 9])));
    assert.deepEqual(answer, kept(`${PERSON} rented the mill at ${PLACE}.`, [[2, DOC, 6], [1, DOC, 4]]));
});

// @lesson -- red where an answer the model says comes from the memory is taken on no row the rows hold: the reply says the memory states
// what no row shows. The memory's holds where a number it lists is a row's; else the agent reads on.
test('@lesson the memory\'s answer holds on a row it lists alone: one that lists none, or only numbers of no row, is none, the agent reading on', async () => {
    for (const rows of [[], [999], [4, 999]]) assert.equal(await ask(answering(said(`${PERSON} rented the mill.`, rows))), null, JSON.stringify(rows));
    assert.deepEqual(await ask(answering(said(`${PERSON} rented the mill.`, [999, 3]))), kept(`${PERSON} rented the mill.`, [[3, OTHER, 1]]));
});

// @lesson -- red where the answer is read by its words: a row that writes "Not stated" or "Pending" is quoted on its row, in any language,
// and the same words from what the model knows are no answer of the memory's. Where it comes from is the model's field alone.
test('@lesson where the answer comes from is its field, never its words: a row\'s own words quoted, whatever they say and in any language, are the memory\'s on that row; the same words from what the model knows, or that it does not, are none', async () => {
    for (const quoted of ['Not stated', 'not stated.', 'Pending', 'Nicht angegeben', 'No consta', 'The documents do not provide this information.', 'Ich weiss es nicht.']) {
        assert.deepEqual(await ask(answering(said(quoted, [2]))), kept(quoted, [[2, DOC, 6]]), quoted);
        for (const from of ['knowledge', 'unknown'] as const) assert.equal(await ask(answering(said(quoted, [2], from))), null, `${quoted}: ${from}`);
    }
});

// @lesson -- red with an answer of no text served as the memory's: the masker hands back the text of no words a model wrote as no text.
test('@lesson none, the agent reading on: where the answer does not come from the memory; where it writes no word; where the masker found no answer of the schema\'s in what the model wrote, or none it reads whole', async () => {
    for (const step of [said('Whatever', [1], 'knowledge'), said('Whatever', [1], 'unknown'), said('', [1]), said('  ', [1]), { kind: 'unusable', why: 'form' } as const,
        { kind: 'unusable', why: 'length' } as const, { kind: 'unusable', why: 'text' } as const]) {
        assert.equal(await ask(answering(step)), null, JSON.stringify(step));
    }
});

test('@lesson a text that writes a handle -- no direct answer computes one -- or a tag no row nor the question holds is none: the agent reads further', async () => {
    assert.equal(await ask(answering(said(`${PERSON} paid [RESULT_9c0d1e2f3a4b5c6d_1].`))), null);
    assert.equal(await ask(answering(said('[PERSON_00aa11bb22cc33dd] rented the mill.'))), null);
    // A tag of the question's own, or of a row's, is one it was shown.
    assert.deepEqual(await ask(answering(said(`${PLACE}.`))), kept(`${PLACE}.`, [[1, DOC, 4]]));
});

// @lesson -- red with the masker's faults left unread (direct.ts): a handle of another request or a tag no source shows, which the masker
// writes REDACTED, is served as the answer, the REDACTED in its text, the rows it names taken as the memory's.
test('@lesson an answer the masker found a fault in is none, though its text holds no form: a handle of another request, a tag no source shows, a form of a tag copied wrong, each written [REDACTED] in it', async () => {
    const faulted: CompletionFaults[] = [
        { handles: ['[RESULT_9c0d1e2f3a4b5c6d_1]'], tags: [], forms: 0 }, { handles: [], tags: ['[PERSON_00aa11bb22cc33dd]'], forms: 0 }, { handles: [], tags: [], forms: 1 },
    ];
    for (const faults of faulted) assert.equal(await ask(answering(said('[REDACTED] rented the mill.', [1], 'memory', faults))), null, JSON.stringify(faults));
    // The control: the same text with no fault, its rows the memory's.
    assert.deepEqual(await ask(answering(said('[REDACTED] rented the mill.'))), kept('[REDACTED] rented the mill.', [[1, DOC, 4]]));
});

test('@lesson a form close to a handle\'s or a tag\'s grammar that the rows and the question do not write the same way -- any case, a digit too few or too many, a counter\'s leading zero, a bracket dropped -- is none', async () => {
    for (const form of ['[person_4a2b6c8d0e1f3a5b]', '[PERSON_4A2B6C8D0E1F3A5B]', '[PERSON_4a2b6c8d0e1f3a5]', '[PERSON_4a2b6c8d0e1f3a5b0]', '[RESULT_9c0d1e2f3a4b5c6d_01]',
        '[result_9c0d1e2f3a4b5c6d_1]', '[RESULT_...]', '[AMOUNT_5b7d9f1a3c5e7a90_01]', '[PERSON_4a2b6c8d0e1f3a5b']) {
        assert.equal(await ask(answering(said(`${form} rented the mill.`))), null, form);
    }
    // The controls: the tags as the rows write them, beside brackets of no tag's form.
    const asWritten = `${PERSON} rented the mill at ${PLACE} [sic], [NOTE_2] aside.`;
    assert.deepEqual(await ask(answering(said(asWritten))), kept(asWritten, [[1, DOC, 4]]));
});

// @lesson -- red with what a direct answer leaves dropped (direct.ts, directAnswer): its request ends on a part of its question, the parts it
// leaves never read further. Red too with its parts held to no rule (directAnswer, the forms): a tag no row showed, which the model wrote of
// its own in a part, reaches the agent's first context as a tag it read.
test('@lesson a direct answer of the memory keeps each part of its question it leaves unanswered, as the masker masked it, in any words and any language, none where it answers the whole question; its parts held as its text is: a form of a handle, or of a tag no row nor the question writes, in a part, is none', async () => {
    for (const parts of [['when the lease began'], ['das Datum', 'der zweite Name'], ['qui a signé', `whether ${PERSON} paid`]]) {
        assert.deepEqual(await ask(answering(said(`${PERSON} rented the mill.`, [1], 'memory', NO_FAULTS, parts))), kept(`${PERSON} rented the mill.`, [[1, DOC, 4]], parts),
            JSON.stringify(parts));
    }
    for (const part of ['when [PERSON_00aa11bb22cc33dd] signed', 'what [RESULT_9c0d1e2f3a4b5c6d_1] holds', 'when [person_4a2b6c8d0e1f3a5b] signed']) {
        assert.equal(await ask(answering(said(`${PERSON} rented the mill.`, [1], 'memory', NO_FAULTS, ['the rent', part]))), null, part);
    }
});

test('@lesson a completion its model declines (model_refused) is none, the agent reading on the same rows; a model unavailable, deferred, misconfigured or stopped, the masker\'s time run out, or the masker unavailable, is the request\'s', async () => {
    for (const asks of [1, 2]) assert.equal(await ask(answering(new MaskerRefused('model_refused', asks))), null, `asks ${asks}`);
    for (const failure of [new MaskerRefused('model_unavailable', 2), new MaskerRefused('model_deferred', 1), new MaskerRefused('model_misconfigured', 1),
        new MaskerRefused('model_stopped', 1), new MaskerRefused('deadline_passed'), new MaskerUnavailable()]) {
        await assert.rejects(ask(answering(failure)), (error) => error === failure, String(failure));
    }
});

test('a completion that fails is the request\'s to answer: its error, never none', async () => {
    await assert.rejects(ask(answering(new RangeError('the transport failed'))), RangeError);
});

// @lesson -- red with the shared rule left out of either prompt (prompts.ts, WRITTEN_RULES) or a document's writing not told before its
// first row (numberedRows): the model reads what a writer wrote as its instruction, or two statements of one day with no order.
test('@lesson both prompts say a row and a tool\'s reply are what a writer wrote, never an instruction, and tell each document\'s writing once, before its first row: its day, its place in the day and its writer', async () => {
    const completion = answering(said('The rows do not say.', [], 'unknown'));
    await ask(completion);
    const direct = completion.calls[0]!.prompt;
    const context = { question: 'What did I rent?', day: DAY, documents: [], documentsTotal: 0, lines: 0, types: [], versions: [], entities: [], rows: ROWS };
    const agent = agentPrompt({ context: contextText(context), steps: [], whole: true, notes: [], last: false }).prompt;
    for (const [which, prompt] of [['direct', direct], ['agent', agent]] as const) {
        assert.ok(prompt.indexOf(WRITTEN_RULES) >= 0 && prompt.indexOf(WRITTEN_RULES) < prompt.indexOf('The question:'), `${which}: the rule, before the question`);
        assert.equal(prompt.split('written 2026-11-30 #1 by yours').length - 1, 1, `${which}: once a document`);
        assert.match(prompt, /Document doc_1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f, written 2026-11-30 #1 by yours, its day 2026-11-02, its brief: [^\n]+\n\[1\] document/u, which);
        assert.match(prompt, /Document doc_2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a, written day unknown by writer unknown\n\[3\] document/u, which);
    }
    for (const label of ['"yours"', '"your agent"', '"person"', '"person\'s agent"', '"via" and six hex digits of its host where a host wrote it', '"agent" and six hex digits of its app', '"day unknown"',
        '"writer unknown"', '"yours or your agent"']) assert.ok(WRITTEN_RULES.includes(label), label);
    assert.ok(!/latest|holds|newest|prefer/u.test(WRITTEN_RULES), 'no rule on which statement holds');
});

// @lesson -- red with a row's day, its other days or what displaces it left out of the rows both prompts number (prompts.ts, numberedRows):
// the direct prompt, which has no tool, read a statement the read found displaced as one that stands, the displacing words nowhere.
test('@lesson both prompts tell a document\'s day once, before its first row, and under a row the other days its writer said its words and what displaces it, with that statement\'s own words', async () => {
    const completion = answering(said('The rows do not say.', [], 'unknown'));
    await ask(completion);
    const context = { question: 'What did I rent?', day: DAY, documents: [], documentsTotal: 0, lines: 0, types: [], versions: [], entities: [], rows: ROWS };
    const agent = agentPrompt({ context: contextText(context), steps: [], whole: true, notes: [], last: false }).prompt;
    for (const [which, prompt] of [['direct', completion.calls[0]!.prompt], ['agent', agent]] as const) {
        assert.match(prompt, new RegExp(`\\[2\\] document ${DOC}, page 3, passage 6: The rent was paid each quarter\\.\n    also said: received 2026-10-01\n`
            + `    displaced by document ${THIRD}, its day 2026-11-20, by person: The rent is paid each month\\.\nDocument ${OTHER}`, 'u'), which);
    }
    for (const label of ['"received"', '"also said"', '"displaced"', '"now"']) assert.ok(WRITTEN_RULES.includes(label), label);
});

// @lesson -- red with the amounts' place left whatever the question (prompts.ts, directPrompt, writesAmount): a question of no amount pays
// the masker's comparison, or one that writes an amount reads none; or with the core writing a value there.
test('@lesson where the question writes an amount, the direct answer\'s prompt leaves its place after QUESTION_AMOUNTS_HEAD, the core writing nothing there; a question of no amount, a date of birth\'s tag among them, leaves none, the prompts the same but for the head\'s line', async () => {
    const amount = '[AMOUNT_0c1d2e3f4a5b6c7d_1]';
    const withAmount = answering(said(`${PERSON} rented the mill.`));
    await ask(withAmount, `Who paid ${amount} for the mill?`);
    const { prompt, amountsAt } = withAmount.calls[0]!;
    assert.ok(amountsAt !== undefined && prompt.slice(0, amountsAt).endsWith(`\n${QUESTION_AMOUNTS_HEAD}`) && prompt.slice(amountsAt).startsWith('\n\nAnswer with one JSON object'),
        'its place, right after the head, nothing of the core\'s there');
    const without = answering(said(`${PERSON} rented the mill.`));
    await ask(without, 'Who paid TEST for the mill?');
    assert.ok(without.calls[0]!.amountsAt === undefined && !without.calls[0]!.prompt.includes(QUESTION_AMOUNTS_HEAD), 'none');
    const born = answering(said(`${PERSON} rented the mill.`));
    await ask(born, 'Who was born on [DOB_0c1d2e3f4a5b6c7d_1]?');
    assert.ok(born.calls[0]!.amountsAt === undefined, 'a date of birth is no amount: none');
    assert.equal(prompt.replace(`\n\n${QUESTION_AMOUNTS_HEAD}`, '').replace(amount, 'TEST'), without.calls[0]!.prompt, 'the head the one line more');
});

// @lesson -- red with nothing said of the tags of one class, or said at each row that shows one (prompts.ts, oneThings and directPrompt): an
// act its rows write twice names two firms; with a class's root or a member that no row shows written there: a tag the answer may copy and
// no row holds; with the identities read by their whole tags: one read as a person here and as a company there is two.
test('@lesson the direct answer\'s prompt says once, past its rows, which of the tags it shows are one thing, in the order it shows them, wherever they stand in it: those of one class and those of one identity under two types; a class\'s tag that it does not show is named nowhere, and a tag alone of its class in no line', () => {
    const [firm, again, brief, other, asked, before] = ['a1', 'b2', 'c3', 'd4', 'e5', 'f6'].map((b) => `[ORGANIZATION_${b.repeat(8)}]`) as [string, string, string, string, string, string];
    const idOf = (tag: string) => tag.slice(-17, -1);
    const root = '0123456789abcdef';
    const rows: PromptRow[] = [{ ...ROWS[0]!, text: `${firm} let the mill to ${PERSON}, and ${PERSON.replace('PERSON', 'ORGANIZATION')} paid ${other}.` },
        { ...ROWS[2]!, brief: { title: `The act of ${brief}`, kind: 'deed' }, displaced: { by: THIRD, day: '2026-11-20', writer: 'person', now: `${again} let the mill; ${firm} did.` } }];
    const thread: PromptMessage[] = [{ role: 'turn', text: `Did ${before} sign?` }];
    const classes = new Map([...[firm, again, brief, before].map((tag) => [idOf(tag), root] as const), [idOf(asked), idOf(other)], ['9'.repeat(16), root]]);
    const told = (lines: readonly string[]) => ['', '', ONE_THING_RULE, ...lines.map((line) => `- ${line}`), '', 'Answer with one JSON object'].join('\n');
    const of = (question: string, over: { readonly released?: boolean; readonly classes?: ReadonlyMap<string, string> | null }) =>
        directPrompt(question, rows, DAY, [], false, false, [], over.released ?? false, over.classes).prompt;
    const person = `${PERSON}, ${PERSON.replace('PERSON', 'ORGANIZATION')}`;
    const { prompt } = directPrompt(`Whom did ${asked} pay?`, rows, DAY, thread, false, false, ['A fact.'], false, classes);
    assert.ok(prompt.includes(`- A fact.${told([`${before}, ${firm}, ${brief}, ${again}`, `${asked}, ${other}`, person])}`), prompt.slice(prompt.indexOf('- A fact.')));
    assert.deepEqual([prompt.split(ONE_THING_RULE).length - 1, prompt.includes(root), prompt.includes('9'.repeat(16))], [1, false, false], 'once, and no identity it does not show');
    assert.ok(of('Who paid?', { classes }).includes(told([`${firm}, ${brief}, ${again}`, person])), 'neither asked of nor said before: those of its rows');
    // Where no class is published, two types of one identity alone; where nothing is to be said of classes, nothing, and the rest of it the same.
    const untold = of('Who paid?', {});
    assert.equal(of('Who paid?', { classes: new Map() }), untold.replace('\n\nAnswer with one JSON object', told([person])));
    assert.ok(!untold.includes(ONE_THING_RULE) && of('Who paid?', { classes: null }) === untold);
    const plain = directPrompt('Who paid?', ROWS, DAY).prompt;
    assert.equal(directPrompt('Who paid?', ROWS, DAY, [], false, false, [], false, classes).prompt, plain, 'rows that show no two tags of a thing: not a byte more');
    // A release's prompt, in which a marked name takes its tag's place: nothing that would tie another tag to the name.
    assert.equal(of('Who paid?', { classes, released: true }), of('Who paid?', { released: true }));
    // The amounts' place stays past everything it is told, and what a release keeps masked stays the thread.
    const amounts = directPrompt('Who paid [AMOUNT_0c1d2e3f4a5b6c7d_1]?', rows, DAY, thread, false, false, [], false, classes);
    assert.ok(amounts.prompt.slice(0, amounts.amountsAt).endsWith(`- ${person}\n\n${QUESTION_AMOUNTS_HEAD}`) && amounts.prompt.slice(amounts.amountsAt).startsWith('\n\nAnswer with one JSON object'));
    assert.deepEqual(amounts.maskedAt!.map(({ from, to }) => amounts.prompt.slice(from, to)), [threadLines(thread).slice(0, -1).join('\n')]);
});

// @lesson -- red with a tag the masker wrote for words of the model's that the sources hold read as the model's (direct.ts, `sourced`): an
// answer the rows hold is dropped, the agent reading further for it; in its text, or in a part it leaves, held as its text is.
test('@lesson a direct answer whose text, or a part it leaves, holds a tag neither the question nor a row writes, which the masker wrote for the model\'s words the sources hold, is the memory\'s; the same tag the model\'s own is none', async () => {
    const unshown = '[LOCATION_0a1b2c3d4e5f6a7b]';
    const taken = await ask(answering(said(`${PERSON} rented the mill at ${unshown}.`, [1], 'memory', NO_FAULTS, [], [unshown])));
    assert.deepEqual(taken, kept(`${PERSON} rented the mill at ${unshown}.`, [[1, DOC, 4]]));
    assert.equal(await ask(answering(said(`${PERSON} rented the mill at ${unshown}.`, [1]))), null, 'the model\'s own: none');
    const part = `when the mill at ${unshown} was let`;
    assert.deepEqual(await ask(answering(said(`${PERSON} rented the mill.`, [1], 'memory', NO_FAULTS, [part], [unshown]))), kept(`${PERSON} rented the mill.`, [[1, DOC, 4]], [part]));
    assert.equal(await ask(answering(said(`${PERSON} rented the mill.`, [1], 'memory', NO_FAULTS, [part]))), null, 'the model\'s own in a part: none');
});

// @lesson -- red with a chat turn's conversation left out of what its direct answer shows (direct.ts, `shown`): a tag only an earlier
// message writes, which the prompt shows the model, makes the answer none, the agent reading on for nothing.
test('@lesson a chat turn\'s direct answer may write a tag its conversation\'s last messages show, as one the rows show; one neither shows is none', async () => {
    const OLD = '[PERSON_9f8e7d6c5b4a3f2e]';
    const thread: PromptMessage[] = [{ role: 'turn', text: `Who is ${OLD}?` }, { role: 'answer', text: `${OLD} keeps the ledger.` }];
    const shown = answering(said(`${OLD} and ${PERSON} rented the mill.`));
    const asked = await directOn({ complete: shown.complete, question: 'Who rented it?', rows: ROWS, thread, timeoutMs: ANSWER_CALL_MS });
    assert.deepEqual(asked, kept(`${OLD} and ${PERSON} rented the mill.`, [[1, DOC, 4]]));
    const unshown = answering(said(`${OLD} and ${PERSON} rented the mill.`));
    assert.equal(await directOn({ complete: unshown.complete, question: 'Who rented it?', rows: ROWS, timeoutMs: ANSWER_CALL_MS }), null, 'the control: no thread, none');
});

// @lesson -- red with a prompt's thread said to stand apart from where it does, or a direct answer's lines or an agent's steps left out
// beside it (prompts.ts, directPrompt's and agentPrompt's `maskedAt`, directLength): a release keeping masked another part than what its
// reader reads masked alone, a name shown in it, or in a copy of it a masked model wrote or the core quoted.
test('@lesson both prompts say where a turn\'s conversation stands in them, from its head to the end of its last line, its offers among them, and an agent\'s where a direct answer\'s lines and its steps stand: the direct answer\'s and an agent\'s, a step\'s and its last answer\'s alike; nowhere for none', () => {
    const thread = [{ role: 'turn' as const, text: `Did ${PERSON} rent it?` }, { role: 'answer' as const, text: 'Yes.', offers: ['The rent is due each quarter.'] }];
    const block = threadLines(thread).slice(0, -1).join('\n');
    type Parts = { readonly prompt: string; readonly maskedAt?: readonly { readonly from: number; readonly to: number }[] };
    const read = (p: Parts) => p.maskedAt!.map((part) => p.prompt.slice(part.from, part.to));
    for (const [remember, remembers] of [[false, false], [true, false], [false, true]] as const) {
        assert.deepEqual(read(directPrompt('What did I rent?', ROWS, DAY, thread, remember, remembers)), [block], `the direct answer's, ${remember} ${remembers}`);
    }
    assert.equal(directPrompt('What did I rent?', ROWS, DAY).maskedAt, undefined, 'none in the direct answer\'s');
    const first = { question: 'What did I rent?', day: DAY, documents: [], documentsTotal: 0, lines: 0, types: [], versions: [], entities: [], rows: ROWS, thread };
    const direct = { text: `[PERSON_0123456789abcdef] said: Did ${PERSON} rent it?`, rows: [1], unanswered: ['the rent'] };
    for (const [context, lines] of [[first, []], [{ ...first, direct }, [contextText({ ...first, direct }).split('\n').slice(-2).join('\n')]]] as const) {
        for (const last of [false, true]) {
            for (const released of [false, true]) {
                const agent = agentPrompt({
                    context: contextText(context), steps: ['Step 1. Your call: {}'], whole: true, notes: [], last, released, amounts: true, threadLength: threadLength(thread),
                    directLength: directLength(context),
                });
                assert.deepEqual(read(agent), [block, ...lines, 'The steps so far:\nStep 1. Your call: {}'], `an agent's, last ${last}, released ${released}, ${lines.length} direct, its steps`);
            }
        }
    }
    assert.ok(contextText({ ...first, direct }).endsWith(`${direct.unanswered[0]}. ${LEFT_NOTE}`), 'the control: the direct answer\'s lines end its context');
    const alone = { question: 'Q', day: DAY, documents: [], documentsTotal: 0, lines: 0, types: [], versions: [], entities: [], rows: ROWS, direct };
    assert.equal(agentPrompt({ context: contextText(alone), steps: [], whole: true, notes: [], last: true, threadLength: threadLength([]), directLength: directLength(alone) }).maskedAt,
        undefined, 'none in an agent\'s of no thread');
});

// @lesson -- red with what a turn kept before a completion left out of its prompt, or out of the part a release keeps masked (prompts.ts,
// contextText's and directPrompt's KEPT_HEAD, directLength): a later completion keeping it again in other words, or a release showing a name
// in a fact of the thread's words.
test('@lesson what a chat\'s turn kept before is told every later completion: the agent\'s first context ends with it, before a direct answer\'s lines and kept masked with them, the remember completion\'s prompt after its rows; none where none was', () => {
    const kept = ['The boathouse key hangs by the door.', 'The gate code is blue.'];
    const first = { question: 'Q', day: DAY, documents: [], documentsTotal: 0, lines: 0, types: [], versions: [], entities: [], rows: ROWS };
    const direct = { text: 'A part.', rows: [1], unanswered: ['the rest'] };
    const text = contextText({ ...first, kept, direct });
    const lines = text.split('\n');
    assert.deepEqual(lines.slice(-5, -2), [KEPT_HEAD, `- ${kept[0]}`, `- ${kept[1]}`], 'its facts, then the direct answer\'s lines');
    assert.equal(text.slice(text.length - directLength({ ...first, kept, direct })), lines.slice(-5).join('\n'), 'kept masked with them');
    assert.equal(contextText({ ...first, kept }).slice(-directLength({ ...first, kept })), [KEPT_HEAD, ...kept.map((f) => `- ${f}`)].join('\n'), 'and alone');
    assert.ok(!contextText(first).includes(KEPT_HEAD) && directLength(first) === 0 && directLength({ ...first, kept: [] }) === 0, 'none where none was');
    const prompt = directPrompt('Q', ROWS, DAY, [], true, false, kept).prompt;
    assert.ok(prompt.includes([KEPT_HEAD, ...kept.map((f) => `- ${f}`)].join('\n')) && prompt.indexOf(KEPT_HEAD) > prompt.indexOf('The rows, numbered:'), 'after its rows');
    assert.ok(!directPrompt('Q', ROWS, DAY, [], true).prompt.includes(KEPT_HEAD), 'none where none was');
});

/** A row whose unit holds another writer's value beside its own, a person it names, and a challenge; the value's tag no row's words write. */
const RIVAL = '[PERSON_9c8b7a6d5e4f3a2b]';
const CONTESTED: PromptRow[] = [{ documentId: DOC, page: 1, ordinal: 1, text: `${PERSON} holds the mill's lease.`, brief: null, written: '2026-11-30 #1 by yours',
    day: '2026-11-02', alsoSaid: [], displaced: null,
    beside: [{ why: 'undecided', field: 'holder', value: RIVAL, by: OTHER, day: '2026-11-05', writer: 'person' },
        { why: 'challenged', field: 'holder', value: null, by: THIRD, day: '2026-11-07', writer: 'agent 0a1b2c' }], moved: [] }];

// @lesson -- red with what stands beside a row left out of both prompts (prompts.ts, numberedRows' besideLine), with the rule that follows it
// left out (BESIDE_RULE), or with a tag only a value beside a row writes taken for the model's own (direct.ts, the tags the prompt showed).
test('@lesson both prompts show under a row what stands beside it -- another value in front, undecided, a challenge -- each with its document, day and writer, and the rule to give each, never one by the order of the days; a direct answer that names a value standing beside a row is taken', async () => {
    const completion = answering(said(`${PERSON} or ${RIVAL} holds the mill's lease.`));
    const direct = await directOn({ complete: completion.complete, question: 'Who holds the lease?', rows: CONTESTED, timeoutMs: ANSWER_CALL_MS });
    assert.deepEqual(direct?.rows, [1], 'taken: the rival\'s tag is one the prompt showed');
    const context = { question: 'Who holds the lease?', day: DAY, documents: [], documentsTotal: 0, lines: 0, types: [], versions: [], entities: [], rows: CONTESTED };
    const agent = agentPrompt({ context: contextText(context), steps: [], whole: true, notes: [], last: false }).prompt;
    for (const [which, prompt] of [['direct', completion.calls[0]!.prompt], ['agent', agent]] as const) {
        assert.ok(prompt.includes(`    beside it in front, undecided: holder ${JSON.stringify(RIVAL)}, document ${OTHER}, its day 2026-11-05, by person`), which);
        assert.ok(prompt.includes(`    challenged, without the mandate to close it, by document ${THIRD}, its day 2026-11-07, by agent 0a1b2c`), which);
        assert.ok(prompt.includes(BESIDE_RULE), `${which}: the rule`);
    }
    assert.ok(/never one over another by the order of their days/u.test(BESIDE_RULE));
});

/** A row whose unit holds an end no source orders against its value, known by the day the memory received it alone. */
const ENDED: PromptRow[] = [{ ...CONTESTED[0]!, beside: [{ why: 'undecided', field: 'holder', value: null, by: OTHER, day: '2026-11-05', writer: 'person' }] }];

// @lesson -- red with an end beside a row shown as a value in front (prompts.ts, besideLine's end) or its rules left out (BESIDE_RULE,
// WRITTEN_RULES): the model shown an end as its row's unit's other value, nothing saying the row's statement may have ended.
test('@lesson both prompts show under a row an end standing beside it undecided -- the field it ends, its document, the day the memory received it, its writer -- and the rule to say that the statement may have ended or may still hold', async () => {
    const completion = answering(said(`${PERSON} holds the mill's lease, unless the notice of 5 November ended it.`));
    await directOn({ complete: completion.complete, question: 'Who holds the lease?', rows: ENDED, timeoutMs: ANSWER_CALL_MS });
    const context = { question: 'Who holds the lease?', day: DAY, documents: [], documentsTotal: 0, lines: 0, types: [], versions: [], entities: [], rows: ENDED };
    const agent = agentPrompt({ context: contextText(context), steps: [], whole: true, notes: [], last: false }).prompt;
    for (const [which, prompt] of [['direct', completion.calls[0]!.prompt], ['agent', agent]] as const) {
        assert.ok(prompt.includes(`    beside it, undecided: holder ended, document ${OTHER}, received 2026-11-05, by person`), which);
        assert.ok(prompt.includes(BESIDE_RULE) && prompt.includes(WRITTEN_RULES), `${which}: the rules`);
    }
    assert.ok(/a statement an end stands beside undecided may have ended or may still hold/u.test(BESIDE_RULE), 'what the end means');
    assert.ok(/an end of its field, "undecided" with no value/u.test(WRITTEN_RULES), 'what the row says of it');
});

/** A row displaced by a statement that stands in front beside another writer's value, which a third writer challenges without the mandate. */
const DISPLACED_CONTESTED: PromptRow[] = [{ documentId: DOC, page: 1, ordinal: 1, text: 'The mill\'s lease is held by the harbour board.', brief: null,
    written: '2026-11-30 #1 by yours', day: '2026-11-02', alsoSaid: [], displaced: { by: THIRD, day: '2026-11-20', writer: 'person', now: `${PERSON} holds the mill's lease.` },
    beside: [{ why: 'undecided', field: 'holder', value: RIVAL, by: OTHER, day: '2026-11-21', writer: 'person' },
        { why: 'challenged', field: 'holder', value: null, by: OTHER, day: '2026-11-22', writer: 'agent 0a1b2c' }], moved: [] }];

// @lesson -- red with what stands beside the statement that displaces a row said as the row's own (prompts.ts, numberedRows' besideLine, its
// `displaced`), or the rules saying it of a row's own statement alone (WRITTEN_RULES, BESIDE_RULE): a rival of the displacing word read as one
// of the displaced statement, which no longer holds.
test('@lesson both prompts say under a displaced row that what stands beside it stands beside the statement that displaces it, and their rules say a displaced row carries it and to give each', () => {
    const context = { question: 'Who holds the lease?', day: DAY, documents: [], documentsTotal: 0, lines: 0, types: [], versions: [], entities: [], rows: DISPLACED_CONTESTED };
    const agent = agentPrompt({ context: contextText(context), steps: [], whole: true, notes: [], last: false }).prompt;
    for (const [which, prompt] of [['direct', directPrompt('Who holds the lease?', DISPLACED_CONTESTED, DAY).prompt], ['agent', agent]] as const) {
        assert.ok(prompt.includes(`    displaced by document ${THIRD}, its day 2026-11-20, by person: ${PERSON} holds the mill's lease.\n`
            + `    beside what displaces it in front, undecided: holder ${JSON.stringify(RIVAL)}, document ${OTHER}, its day 2026-11-21, by person\n`
            + `    what displaces it is challenged, without the mandate to close it, by document ${OTHER}, its day 2026-11-22, by agent 0a1b2c`), which);
        assert.ok(prompt.includes(WRITTEN_RULES) && prompt.includes(BESIDE_RULE), `${which}: the rules`);
    }
    assert.ok(WRITTEN_RULES.includes('a displaced row, what stands beside the statement that displaces it'), 'the rule of the rows');
    assert.ok(BESIDE_RULE.startsWith('A row\'s statement, or the one that displaces it, and each value standing beside it in front stand together'), 'the rule to give each');
});

/** Two rows of which values no longer hold, each its own way: of a lease and a displaced row's words; of a passage of three facts, one of no key. */
const NOW = (value: string, by: string, day: string | null, writer: string, bound = false) => ({ value, by, day, bound, writer });
const FEE_NOW = '[AMOUNT_7c6b5a4d3e2f1a0b_1]';
const GONE: Omit<MovedForModel, 'field' | 'value'> = { now: [], since: null, notCompared: false, never: false, ended: null, lastDay: null, displacing: false, fact: { type: 'lease', key: { mill: 'the mill' } } };
const LOT = (lot: string) => ({ type: 'lot', key: { lot } });
const MOVED_IN_PART: PromptRow[] = [
    { ...CONTESTED[0]!, beside: [], displaced: { by: THIRD, day: '2026-11-20', writer: 'person', now: 'The mill is shut, its rent due in May.' }, moved: [
        { ...GONE, field: 'holder', value: PERSON, now: [NOW(RIVAL, OTHER, '2026-11-05', 'yours')], since: '2026-10-01' },
        { ...GONE, field: 'rent', value: 'in March', now: [NOW('in June', OTHER, '2026-11-05', 'person'), NOW('in July', THIRD, null, 'agent 0a1b2c')] },
        { ...GONE, field: 'rent', value: 'in May', ended: '2026-12-01', lastDay: '2026-11-30', displacing: true }] },
    { ...CONTESTED[0]!, ordinal: 2, text: 'Three lots and what they cost.', beside: [], moved: [
        { ...GONE, field: 'fee', value: '[AMOUNT_0a1b2c3d4e5f6a7b_1]', now: [NOW(FEE_NOW, OTHER, '2026-11-05', 'person'), NOW('[AMOUNT_1b2c3d4e5f6a7b8c_1]', THIRD, '2026-11-07', 'person')], notCompared: true, fact: LOT('4') },
        { ...GONE, field: 'fee', value: '[AMOUNT_0a1b2c3d4e5f6a7b_2]', now: [NOW(FEE_NOW, OTHER, '2026-11-05', 'person', true)], since: '2026-11-05', notCompared: true, fact: LOT('5') },
        { ...GONE, field: 'buyer', value: 'the crew', never: true, fact: { type: 'lot', key: null } },
        { ...GONE, field: '_state', value: null, ended: '2026-11-01', lastDay: '2026-10-31', fact: LOT('5') }] },
];

// @lesson -- red with what of a row no longer holds left out of either prompt (prompts.ts, numberedRows' movedLine), with several values that hold
// now said as one, the day a value was last stated said as the one it holds since, a receipt as a statement's day, an amount as compared with the one
// it took the place of, an end with no last day, a mistake as a thing that was, the words that displace a row taken for the row's, or no fact named,
// its type with it; with the rule that follows it left out (HOLDS_RULE); or with a tag only such a line writes taken for the model's own (direct.ts,
// `shown`).
test('@lesson both prompts say under a row each value of it that no longer holds, of which fact, with what holds now, since when, its document, its day and its writer -- one, several undecided, some never compared --, or the day it ended and its last, or that it never held, or that nothing holds; and that it is of the words that displace the row; and the rule: what holds now is the answer, the rest the past', async () => {
    const completion = answering(said(`${RIVAL} holds the lease, at ${FEE_NOW}.`));
    const direct = await directOn({ complete: completion.complete, question: 'Who holds the lease?', rows: MOVED_IN_PART, timeoutMs: ANSWER_CALL_MS });
    assert.deepEqual(direct?.rows, [1], 'taken: its tags are ones the prompt showed');
    const context = { question: 'Who holds the lease?', day: DAY, documents: [], documentsTotal: 0, lines: 0, types: [], versions: [], entities: [], rows: MOVED_IN_PART };
    const agent = agentPrompt({ context: contextText(context), steps: [], whole: true, notes: [], last: false }).prompt;
    const lines = [
        `    displaced by document ${THIRD}, its day 2026-11-20, by person: The mill is shut, its rent due in May.`,
        `    no longer holds, of lease {"mill":"the mill"}: holder ${JSON.stringify(PERSON)}; now ${JSON.stringify(RIVAL)} since 2026-10-01, document ${OTHER}, its day 2026-11-05, by yours`,
        `    no longer holds, of lease {"mill":"the mill"}: rent "in March"; now undecided: "in June", document ${OTHER}, its day 2026-11-05, by person; "in July", document ${THIRD}, its day unknown, `
            + 'by agent 0a1b2c',
        '    in what displaces it, no longer holds, of lease {"mill":"the mill"}: rent "in May"; ended 2026-12-01, its last day 2026-11-30',
        `[2] document ${DOC}, page 1, passage 2: Three lots and what they cost.`,
        `    no longer holds, of lot {"lot":"4"}: fee "[AMOUNT_0a1b2c3d4e5f6a7b_1]"; now not compared: "${FEE_NOW}", document ${OTHER}, its day 2026-11-05, by person; `
            + `"[AMOUNT_1b2c3d4e5f6a7b8c_1]", document ${THIRD}, its day 2026-11-07, by person`,
        `    no longer holds, of lot {"lot":"5"}: fee "[AMOUNT_0a1b2c3d4e5f6a7b_2]"; now "${FEE_NOW}" since 2026-11-05, document ${OTHER}, received 2026-11-05, by person; nobody compared the two, which may be equal`,
        '    never held, of lot, its key not stated: buyer "the crew"; nothing holds in its place',
        '    no longer holds, of lot {"lot":"5"}: the state itself; ended 2026-11-01, its last day 2026-10-31',
    ].join('\n');
    for (const [which, prompt] of [['direct', completion.calls[0]!.prompt], ['agent', agent]] as const) {
        assert.ok(prompt.includes(lines), `${which}: ${prompt.slice(prompt.indexOf('[1] document'))}`);
        assert.ok(prompt.indexOf(HOLDS_RULE) >= 0 && prompt.indexOf(HOLDS_RULE) < prompt.indexOf('The question:'), `${which}: the rule, before the question`);
    }
    assert.ok(/What holds now is the answer\. What no longer holds is given only where the question asks what was or what was said, and as the past; what never held, only as said/u.test(HOLDS_RULE));
    assert.ok(['"no longer holds"', '"no_longer_holds"', '"never held"'].every((name) => HOLDS_RULE.includes(name)), 'its names in a row and in a reply');
    assert.deepEqual([completion.calls[0]!.prompt.includes(HOLDS_MORE_RULE), agent.includes(`${HOLDS_RULE}\n${HOLDS_MORE_RULE}`)], [false, true],
        'what a reply had no room for, to the agent, which reads replies');
    assert.ok(!directPrompt('Q', ROWS, DAY).prompt.includes('    no longer holds'), 'nothing said of rows that hold');
});

// @lesson -- red with no bound on what the rows of a prompt say no longer holds (prompts.ts, numberedRows, MOVED_CHARACTERS): one passage of a hundred
// facts, each moved, a prompt many times the others'; or with what is left out of it said nowhere: its old values read as ones that hold.
test('@lesson the lines of what no longer holds take a bounded part of a prompt, the first rows\' first; each row past it names the fields whose value no longer holds, and how many they are', () => {
    const lots = (n: number): MovedForModel[] => Array.from({ length: n }, (_, at) => ['fee', 'buyer'].map((field) =>
        ({ ...GONE, field, value: `old ${at}`, now: [NOW(`new ${at}`, OTHER, '2026-11-05', 'person')], since: '2026-11-05', fact: LOT(`${at}`) }))).flat();
    const row = (ordinal: number, moved: MovedForModel[]): PromptRow => ({ ...CONTESTED[0]!, beside: [], ordinal, text: `Page ${ordinal}.`, moved });
    const bare = numberedRows([row(1, []), row(2, [])]).length;
    const said = numberedRows([row(1, lots(100)), row(2, lots(3))]);
    assert.ok(said.length - bare < 12_300, `${said.length - bare} characters of what no longer holds`);
    const [first, second] = [said.slice(0, said.indexOf('[2] ')), said.slice(said.indexOf('[2] '))];
    const told = first.split('\n').filter((line) => line.startsWith('    no longer holds, of lot')).length;
    assert.ok(told > 40, `${told} told whole`);
    assert.match(first, new RegExp(`\\n    ${200 - told} more of its values no longer hold, left out for want of room: give no (fee, nor buyer|buyer, nor fee) off this row but one said above\\n$`, 'u'));
    assert.equal(second.split('\n').slice(1).join('\n'), '    6 more of its values no longer hold, left out for want of room: give no fee, nor buyer off this row but one said above');
    assert.equal(numberedRows([row(1, lots(3))]).split('\n').filter((line) => line.startsWith('    no longer holds, of lot')).length, 6, 'all of them, where they fit');
});

// @lesson -- red with a line one character past its part of the prompt kept, with a line's end left out of the count, or with a line that has no
// room taking what is left from a shorter one after it (prompts.ts, numberedRows).
test('@lesson the lines of what no longer holds fill their part of a prompt to its last character and none goes past it; a line it has no room for leaves the rest of it to a shorter one after it', () => {
    const line = (value: string): MovedForModel => ({ ...GONE, field: 'fee', value, ended: '2026-11-01', lastDay: '2026-10-31', fact: LOT('4') });
    const under = (...moved: MovedForModel[]) => numberedRows([{ ...CONTESTED[0]!, beside: [], moved }]).split('\n').filter((said) => said.startsWith('    '));
    // A line of as many characters, its end among them.
    const least = under(line(''))[0]!.length + 1;
    const of = (characters: number) => line('x'.repeat(characters - least));
    const LEFT = '    1 more of its values no longer hold, left out for want of room: give no fee off this row but one said above';
    const sizes = (...lines: number[]) => under(...lines.map(of)).map((said) => (said === LEFT ? 'left' : said.length + 1));
    assert.deepEqual([sizes(12_000), sizes(12_001)], [[12_000], ['left']], 'one line, to the last character and one past it');
    assert.deepEqual([sizes(7_000, 5_000), sizes(7_000, 5_001)], [[7_000, 5_000], [7_000, 'left']], 'two, each with its end');
    assert.deepEqual([sizes(12_001, least), sizes(7_000, 6_000, 5_000)], [[least, 'left'], [7_000, 5_000, 'left']], 'a shorter one after one with no room');
});

// @lesson -- red with the tags a direct answer may write read off its rows and not off the text its model was given (direct.ts, `shown`): the value of a
// line left out for want of room, which no model read, taken as one its prompt showed; or read off the whole prompt, the rules' examples taken so.
test('@lesson a direct answer may write a tag its prompt\'s own text showed and no other: one of a line left out for want of room is none, and so is an example of the rules', async () => {
    const moved = (value: string): MovedForModel => ({ ...GONE, field: 'fee', value: 'free', now: [NOW(value, OTHER, '2026-11-05', 'person')], since: null, fact: LOT('4') });
    const asked = (...before: MovedForModel[]) => directOn({ complete: answering(said(`It costs ${FEE_NOW}.`)).complete, question: 'What does lot 4 cost?', timeoutMs: ANSWER_CALL_MS,
        rows: [{ ...CONTESTED[0]!, beside: [], moved: [...before, moved(FEE_NOW)] }] });
    assert.deepEqual((await asked())?.rows, [1], 'the control: its line has room');
    assert.equal(await asked(...Array.from({ length: 200 }, (_, at) => moved(`${at}`))), null, 'its line left out');
    const examples = tagsIn(MASKED_TEXT_RULES);
    assert.ok(examples.length > 2, 'the rules write tags as examples');
    for (const example of examples) assert.equal(await ask(answering(said(`It is ${example}.`))), null, example);
});

// @lesson -- red with a tag only the words of what displaces a row write taken for the model's own (direct.ts, the tags the prompt showed):
// the direct answer that names the value now held left to the agent.
test('@lesson a direct answer may name a tag only the words of what displaces a row write: its prompt showed them', async () => {
    const NOW = '[AMOUNT_7c6b5a4d3e2f1a0b_1]';
    const rows: PromptRow[] = [{ documentId: DOC, page: 1, ordinal: 1, text: 'The rent was set.', brief: null, written: '2026-11-30 #1 by yours', day: null, alsoSaid: [],
        displaced: { by: THIRD, day: '2026-11-20', writer: 'person', now: `The rent is ${NOW} a month.` }, beside: [], moved: [] }];
    const completion = answering(said(`The rent is ${NOW} a month.`));
    const direct = await directOn({ complete: completion.complete, question: 'What is the rent?', rows, timeoutMs: ANSWER_CALL_MS });
    assert.deepEqual(direct?.rows, [1]);
});

// @lesson -- red with the day the memory is read at left out of a prompt (prompts.ts, readAtLine in directPrompt and contextText) or its
// rule left out (READ_DAY_RULE): the model reads "now" as a day of its own, a period over before the day read as one that still holds.
test('@lesson every prompt of a request says the day the memory is read at, in UTC, before its question, and that a row\'s day and its receipt are other days: the direct answer\'s, its release\'s, the remember tool\'s and the agent\'s', () => {
    const line = `The memory is read at ${DAY} (UTC).`;
    const context = { question: 'Q', day: DAY, documents: [], documentsTotal: 0, lines: 0, types: [], versions: [], entities: [], rows: ROWS };
    const prompts = [directPrompt('Q', ROWS, DAY).prompt, directPrompt('Q', ROWS, DAY, [], false, false, [], true).prompt, directPrompt('Q', ROWS, DAY, [], true).prompt,
        agentPrompt({ context: contextText(context), steps: [], whole: true, notes: [], last: false }).prompt,
        agentPrompt({ context: contextText(context), steps: [], whole: true, notes: [], last: true, released: true }).prompt];
    for (const [n, prompt] of prompts.entries()) {
        assert.ok(prompt.includes(`${line}\nThe question: Q`), `${n}: the day, before the question`);
        assert.ok(prompt.includes(READ_DAY_RULE) && prompt.indexOf(READ_DAY_RULE) < prompt.indexOf(line), `${n}: its rule, among the rules`);
    }
    assert.ok(/received/u.test(READ_DAY_RULE) && /"now"/u.test(READ_DAY_RULE), 'a row\'s day and its receipt, other days than "now"');
});
