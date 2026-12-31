// The agent's rules (agent.ts) on scripted completions and tools of this suite's, with no store: AGENT_MOST_STEPS completions at most, each
// a step as the masker hands it back masked, the last offering the answer alone; an answer taken by where it says it comes from, the
// memory's on the rows or handles that hold it up, complete as its reads say; sent back once for each reason -- forms at fault, the memory's
// on nothing shown, before any read, partial after reads, beyond the memory before three reads --; an end with no answer, its cause and what
// to do next; the tags read; the steps so far, masked steps alone, the oldest left out past their bound. Every text is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import {
    AGENT_MOST_STEPS, AGENT_STEP_MS, AGENT_TOOL_NAMES, NO_ANSWER_TEXTS, OPENED_TOOLS, QUESTION_AMOUNTS_HEAD, isSearchAnswerMember, type AgentToolName, type CompletionFaults, type CompletionModelCall,
    type CompletionStep, type NoAnswerCause, type SealedResult, type WrittenRow,
} from '../../../../packages/masker-wire/src/index.ts';
import { MaskerRefused, MaskerUnavailable } from '../masker/channel.ts';
import { AGENT_HISTORY_CHARACTERS, REPLY_MARGIN_MS, UNSUPPORTED_NOTE, memberOf, partialNote, runAgent, type AgentInput, type Released } from './agent.ts';
import type { PrivateDeps, ResultLedger } from './contract.ts';
import type { Complete } from './direct.ts';
import { LEFT_NOTE, ONE_THING_RULE, PROMPT_DIGEST, agentPrompt, contextDay, contextText, directPrompt, threadLines, type FirstContext, TOOL_DESCRIPTIONS } from './prompts.ts';
import { privateTool } from './private.ts';
import { ReadLedger, ShownRows, keepShown, readOf } from './reads.ts';
import { agentTools, type SearchVectors } from './tools.ts';
import { todayOf } from '../search/tools.ts';

const DOC = 'doc_0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e';
const PERSON = '[PERSON_3f1a9c2e7b4d6a05]';
const AMOUNT = '[AMOUNT_5b7d9f1a3c5e7a90_1]';
const HANDLE = '[RESULT_9c0d1e2f3a4b5c6d_1]';
/** A type's members as the base vocabulary's types have them: each record its own, no subject, no reference, no common order. */
const NO_MEMBERS = { succession: 'each', subject: [], reference: null, commonOrder: false } as const;
const CONTEXT: FirstContext = {
    question: `What did ${PERSON} pay for the boathouse?`, day: '2026-12-01',
    documents: [{ documentId: DOC, title: 'Boathouse lease', kind: 'lease', period: null, day: '2026-11-28', lastPage: 2 }],
    documentsTotal: 1, lines: 4, types: [{ typeName: 'payment', creator: null, description: 'A payment one party made to another, its amount and its day.', fields: [{ name: 'amount', type: 'amount' }], ...NO_MEMBERS, records: 3 }],
    versions: [],
    entities: [{ tag: PERSON, summary: { tag: PERSON, found: true }, set: { read: 'entity', conditions: { tag: PERSON } } }],
    rows: [{ documentId: DOC, page: 1, ordinal: 1, text: `${PERSON} paid ${AMOUNT} for the boathouse.`, brief: null, written: '2026-11-30 #1 by person', day: null,
        alsoSaid: [], displaced: null, beside: [], moved: [] }],
};

/** A question's amount, and what this suite's masker writes at the amounts' place, as the masker writes the tags of the rows' equal to it. */
const AMOUNT_ASKED = '[AMOUNT_0c1d2e3f4a5b6c7d_1]';
const AMOUNTS_PLACED = `\n${AMOUNT_ASKED}: ${AMOUNT}`;

/** A step's completion as this suite reads it: its prompt as the model reads it and how it is sent, the core's own, and the budget it was handed. */
type Completed = Omit<CompletionModelCall, 'project'> & { readonly composed: string; readonly budgetMs: number };

/**
 * Completions of this suite's, as the masker answers them: each step `script` gives, in one request of the model's, or the refusal it
 * throws; a call, an answer or a tool of no name sealed as written, here as it is handed back; each call kept with its prompt as the model
 * reads it, each step as written at its place.
 */
function scripted(script: (call: Completed, n: number) => CompletionStep | Error) {
    const calls: Completed[] = [];
    const sealed = new Map<string, string>();
    const complete: Complete = async (model, budgetMs) => {
        // The masker's placing: each step as written at its place, then the amounts', the breaks moved by what each adds before them.
        const moved: Array<readonly [number, number]> = [];
        let [prompt, from, shift] = ['', 0, 0];
        const places = [...(model.written ?? []).map(({ at, step }) => ({ at, text: sealed.get(step) ?? assert.fail(`no step written at ${at}`) })),
            ...(model.amountsAt === undefined ? [] : [{ at: model.amountsAt, text: AMOUNTS_PLACED }])];
        for (const { at, text } of places) {
            prompt += model.prompt.slice(from, at) + text;
            from = at;
            shift += text.length;
            moved.push([at, shift]);
        }
        prompt += model.prompt.slice(from);
        const cacheBreaks = model.cacheBreaks.map((b) => b + (moved.findLast(([p]) => p <= b)?.[1] ?? 0));
        const call = { ...model, prompt, cacheBreaks, composed: model.prompt, budgetMs };
        calls.push(call);
        const step = script(call, calls.length);
        if (step instanceof Error) throw step;
        const written = step.kind === 'call' ? JSON.stringify({ tool: step.tool, ...step.call }) : step.kind === 'unknown_tool' ? JSON.stringify({ tool: step.tool })
            : step.kind === 'answer' ? JSON.stringify({ tool: 'answer', call: null, answer: { text: step.text, rows: step.rows, from: step.from } }) : null;
        if (written === null) return { step, asks: 1 };
        const token = `TEST.${'A'.repeat(16)}.${Buffer.from(written, 'utf8').toString('base64url')}.${String(sealed.size).padStart(22, 'B')}`;
        sealed.set(token, written);
        return { step, asks: 1, written: token };
    };
    return { calls, complete };
}
type Scripted = ReturnType<typeof scripted>;

const NO_FAULTS: CompletionFaults = Object.freeze({ handles: [], tags: [], forms: 0 });
/** A tool's call as the masker hands it back: its members masked, its name aside, a search's names' keys. */
const toolCall = (tool: AgentToolName, members: Record<string, unknown>, nameKeys: readonly string[] = []): CompletionStep => ({ kind: 'call', tool, call: members, nameKeys });
/**
 * An agent's answer the model says comes from the memory, as the masker hands it back: its text masked, its rows held to their forms, its
 * faults, and the tags its masking wrote for words of the model's in clear that the sources hold.
 */
const answer = (text: string, rows: WrittenRow[] = [], faults: CompletionFaults = NO_FAULTS, sourced: readonly string[] = []): CompletionStep => ({
    kind: 'answer', text, rows, from: 'memory', faults, ...(sourced.length === 0 ? {} : { sourced }),
});
/** What the model wrote of no form of a step's. */
const UNUSABLE: CompletionStep = Object.freeze({ kind: 'unusable', why: 'form' });
/** An answer beyond the memory, as the masker hands it back: what the model knows, its text masked, no row. */
const beyond = (text: string): CompletionStep => ({ kind: 'answer', text, rows: [], from: 'knowledge', faults: NO_FAULTS });
/** An answer that says the model does not know it either, in its own words. */
const notKnown = (text: string): CompletionStep => ({ kind: 'answer', text, rows: [], from: 'unknown', faults: NO_FAULTS });
/** What a model knows of a question the memory does not answer, in its own words. */
const KNOWN = 'The memory does not hold it; from what I know, a harbour fee is paid each spring.';
/** The end of an agent that gave no answer: why, its text that cause's, resting on nothing, its steps and tools' calls counted. */
const noAnswer = (cause: NoAnswerCause, steps: number, toolCalls: number) => ({
    text: NO_ANSWER_TEXTS[cause], stated: false, complete: false, partialReads: [], restsOn: [], handles: [], steps, toolCalls, noAnswer: cause,
});

/** A set read whole on one page, whose one record writes the first search's amount: what an answer that writes it may rest on. */
const WHOLE_READ = Object.freeze({ rows: [{ id: ['space-a', 'rec-0'], fields: { amount: AMOUNT } }], complete: true });
/** Its record, as an answer lists it. */
const REC_0 = { space: 'space-a', record: 'rec-0' };

/**
 * Tools of this suite's: each call kept, each answered by `reply` -- a set read whole unless it says otherwise --, its rows kept as the
 * agent's tools keep them, and its set the call but its cursor, as a tool whose parser hands the store the call as written.
 */
function tools(reply: (name: string, call: Record<string, unknown>) => unknown = () => WHOLE_READ) {
    const shown = new ShownRows();
    const calls: Array<[string, Record<string, unknown>]> = [];
    return {
        shown, calls,
        call: async (name: string, call: Record<string, unknown>) => {
            calls.push([name, call]);
            const replied = reply(name, call);
            keepShown(replied, shown);
            const { cursor: _, ...conditions } = call;
            return { reply: replied, set: { read: name, conditions }, lines: {} };
        },
    };
}

const ledgerOf = (handles: readonly string[] = []): ResultLedger => {
    const results = new Map<string, SealedResult>(handles.map((handle) => [handle, { handle, kind: 'number', of: 2, families: [], sealed: 'c2VhbGVk' }]));
    return { results, writes: new Map(), documents: new Map(), lines: new Map(), next: () => results.size + 1 };
};

const input = (over: Partial<Omit<AgentInput, 'complete'>> & { readonly model: Scripted; readonly tools: AgentInput['tools'] }): AgentInput => {
    const { model, ...rest } = over;
    return { context: CONTEXT, ledger: ledgerOf(), signal: new AbortController().signal, timeLeft: () => 90_000, ...rest, complete: model.complete };
};

/** The vectors the agent's own tools are handed where no lesson searches: a search would fail. */
const NO_VECTORS: SearchVectors = {
    embed: async () => { throw new Error('no vector is asked'); }, embeddingModel: 'TEST-embedding',
    project: { id: 'prj', incarnation: '0f8e1c2a-5b6d-4e7f-8a9b-0c1d2e3f4a5b' }, registryGeneration: 0,
};

const recordsCall = toolCall('records', { type: 'payment', where: { participant: PERSON } });

// @lesson -- red with the history written with the step as the masker handed it back (agent.ts, placed): the model reads the tag its own
// words became, which tells it what the memory holds.
test('@lesson the history places each step its model wrote: the prompt the core composes holds nothing where it stands, never its masked form; each completion carries every step sealed so far at its place, the model reading each as it wrote it', async () => {
    const model = scripted((_call, n) => (n === 1 ? recordsCall : n === 2 ? beyond(KNOWN) : answer(`${PERSON} paid ${AMOUNT}.`, [1])));
    await runAgent(input({ model, tools: tools() }));
    const [, second, third] = model.calls;
    const call = `Step 1. Your call: ${JSON.stringify({ tool: 'records', ...recordsCall.kind === 'call' ? recordsCall.call : {} })}\n`;
    const at = (completed: Completed, i: number, head: string) => completed.composed.slice(completed.written![i]!.at - head.length, completed.written![i]!.at + 1);
    assert.ok(at(second!, 0, 'Step 1. Your call: ') === 'Step 1. Your call: \n' && !second!.composed.includes(call), 'the core\'s prompt: nothing where it stands');
    assert.ok(second!.prompt.includes(call), 'the model\'s: its call');
    assert.deepEqual([second!.written?.length, third!.written?.length, at(third!, 1, 'Step 2. Your answer: ')], [1, 2, 'Step 2. Your answer: \n'], 'every step so far');
});

test('@lesson at most AGENT_MOST_STEPS steps, each one completion of the purpose `reason`, and the last offers the answer alone: no tool described, no tool run', async () => {
    const model = scripted(() => recordsCall);
    const used = tools();
    const result = await runAgent(input({ model, tools: used }));
    assert.equal(AGENT_MOST_STEPS, 10);
    assert.equal(model.calls.length, AGENT_MOST_STEPS, 'one completion a step, never an eleventh');
    assert.ok(model.calls.every((call) => call.purpose === 'reason'));
    assert.equal(used.calls.length, AGENT_MOST_STEPS - 1, 'the tool the last step asked for never ran');
    for (const call of model.calls.slice(0, -1)) assert.match(call.prompt, /The tools, each called as/u);
    const last = model.calls.at(-1)!.prompt;
    assert.doesNotMatch(last, /The tools, each called as/u);
    assert.match(last, /This is your last step: answer now/u);
    assert.deepEqual(result, noAnswer('no_usable_step', AGENT_MOST_STEPS, AGENT_MOST_STEPS - 1));
    // @lesson -- the bound holds however the last step ends: a tenth step that wrote no step of the shape, or an answer of no text, ends the
    // agent with no answer, its cause the step no answer was read in, never an eleventh step.
    for (const tenth of [UNUSABLE, answer('')]) {
        const late = scripted((_call, n) => (n < AGENT_MOST_STEPS ? recordsCall : tenth));
        const ended = await runAgent(input({ model: late, tools: tools() }));
        assert.deepEqual([late.calls.length, ended.stated, ended.steps, ended.noAnswer], [AGENT_MOST_STEPS, false, AGENT_MOST_STEPS, 'no_usable_step'], JSON.stringify(tenth));
    }
});

// @lesson -- red with an answer beyond the memory dropped where the memory does not hold it: the reply says nothing of what the model knows.
test('@lesson an answer beyond the memory before three reads goes back at every step but the last, naming the tools not tried; after three reads, or on the last step, it is taken: the model\'s text, stated false, resting on no row', async () => {
    const early = scripted(() => beyond(KNOWN));
    const result = await runAgent(input({ model: early, tools: tools() }));
    assert.equal(early.calls.length, AGENT_MOST_STEPS, 'sent back at each step, the last taken');
    for (const call of early.calls.slice(1)) {
        assert.match(call.prompt, /You answered that the memory does not hold it after 0 reads of the memory: read it at least 3 times before\. You have not tried: "records", "unit_history", "entity", "graph", "read", "search", "record_search", "private"\./u);
    }
    assert.deepEqual([result.stated, result.text, result.steps, result.complete, result.restsOn], [false, KNOWN, AGENT_MOST_STEPS, false, []]);
    // One read, then the same answer at every step: still sent back, its count of reads said, until the last step.
    const once = scripted((_call, n) => (n === 1 ? recordsCall : beyond(KNOWN)));
    const last = await runAgent(input({ model: once, tools: tools() }));
    assert.match(once.calls.at(-1)!.prompt, /You answered that the memory does not hold it after 1 read of the memory/u);
    assert.deepEqual([once.calls.length, last.stated, last.steps, last.toolCalls], [AGENT_MOST_STEPS, false, AGENT_MOST_STEPS, 1]);
    // Three reads first: the first such answer is taken, and no note names the tools tried.
    const read = scripted((_call, n) => (n <= 3 ? recordsCall : beyond(KNOWN)));
    const taken = await runAgent(input({ model: read, tools: tools() }));
    assert.deepEqual([read.calls.length, taken.stated, taken.text, taken.complete, taken.partialReads, taken.toolCalls], [4, false, KNOWN, false, [], 3], 'never complete');
    // A tool's refusal is no read: two reads and a refused call -- a start the masker handed on as no text, its name missed --, and the
    // answer goes back, "records" named no more.
    const refusedOnce = scripted((_call, n) => (n <= 3 ? (n === 3 ? toolCall('graph', { start: '' }) : recordsCall) : beyond(KNOWN)));
    await runAgent(input({ model: refusedOnce, tools: tools((name) => (name === 'graph' ? { error: '"start" takes one tag of an identity' } : { rows: [] })) }));
    assert.match(refusedOnce.calls[4]!.prompt, /after 2 reads of the memory[\s\S]*You have not tried: "unit_history", "entity", "read", "search", "record_search", "private"\./u);
});

// @lesson -- red where the end is read off the model's words: "not stated", or its paraphrase in any language, ends the search as a word on
// the memory. The model says in "from" that it does not know, and the agent takes that answer, its words the model's own.
test('@lesson an answer that says the model does not know is taken by its field, its words as written in any language, resting on no row; before three reads it goes back as any answer beyond the memory; the memory\'s answer kept before it stands', async () => {
    for (const words of ['The documents do not provide this information.', 'not stated', 'Die Dokumente nennen es nicht, und ich weiss es nicht.']) {
        const model = scripted((_call, n) => (n <= 3 ? recordsCall : notKnown(words)));
        const result = await runAgent(input({ model, tools: tools() }));
        assert.deepEqual([model.calls.length, result.text, result.stated, result.restsOn, result.noAnswer], [4, words, false, [], undefined], words);
    }
    // Before three reads: sent back as any answer beyond the memory, then taken.
    const early = scripted((_call, n) => (n === 1 ? notKnown('I do not know.') : n <= 4 ? recordsCall : notKnown('I do not know.')));
    const late = await runAgent(input({ model: early, tools: tools() }));
    assert.match(early.calls[1]!.prompt, /You answered that the memory does not hold it after 0 reads of the memory/u);
    assert.deepEqual([late.text, late.stated, late.steps], ['I do not know.', false, 5]);
    // The memory's answer, kept when it was sent back, stands before the model's not knowing.
    const kept = scripted((_call, n) => (n === 1 ? answer(`${PERSON} paid ${AMOUNT}.`, [1]) : n <= 4 ? recordsCall : notKnown('I do not know.')));
    const stands = await runAgent(input({ model: kept, tools: tools() }));
    assert.deepEqual([stands.text, stands.stated], [`${PERSON} paid ${AMOUNT}.`, true]);
});

// @lesson -- red with an answer of the model's not knowing kept when it goes back (agent.ts, runAgent): an agent that then ends with no
// answer of its own gives those words as its answer, and a later answer of not knowing in other words gives the earlier ones.
test('@lesson an answer that says the model does not know is never kept when it goes back: an agent that then ends with no answer of its own gives the no answer of that cause, and a later such answer is taken in its own words', async () => {
    // Sent back before three reads, then no step of the shape asked to the last: no answer, its cause the step none was read in.
    const unshaped = scripted((_call, n) => (n === 1 ? notKnown('I do not know.') : UNUSABLE));
    const ended = await runAgent(input({ model: unshaped, tools: tools() }));
    assert.match(unshaped.calls[1]!.prompt, /You answered that the memory does not hold it after 0 reads of the memory/u);
    assert.deepEqual(ended, noAnswer('no_usable_step', AGENT_MOST_STEPS, 0));
    // Sent back, then three reads and the model's not knowing in other words: taken in those words.
    const words = 'Nobody I know of has said what the boathouse cost.';
    const reworded = scripted((_call, n) => (n === 1 ? notKnown('I do not know.') : n <= 4 ? recordsCall : notKnown(words)));
    const taken = await runAgent(input({ model: reworded, tools: tools() }));
    assert.deepEqual([taken.text, taken.stated, taken.restsOn, taken.steps, taken.noAnswer], [words, false, [], 5, undefined]);
});

// @lesson -- red where an answer the model says comes from the memory is taken on no row it was shown, or on a handle of a computation that
// read no memory: the reply says the memory states what nothing showed. It goes back once with the note; again, or on the last step, the
// search ends with no answer, its cause named.
test('@lesson an answer the model says comes from the memory, on no row a reply showed and no handle of a computation that read the memory, goes back once; again, or on the last step, the agent ends with no answer, the memory\'s word never given', async () => {
    for (const rows of [[], [{ document: DOC, passage: 9 }], [{ space: 'space-a', record: 'rec-9' }], [7]] as WrittenRow[][]) {
        const model = scripted((_call, n) => (n === 1 ? recordsCall : answer('The depot opens in spring.', rows)));
        const result = await runAgent(input({ model, tools: tools() }));
        assert.ok(model.calls[2]!.prompt.includes(`It was sent back: ${UNSUPPORTED_NOTE}`), JSON.stringify(rows));
        assert.deepEqual(result, noAnswer('no_supported_answer', 3, 1), JSON.stringify(rows));
    }
    const atLast = scripted((call) => (/This is your last step/u.test(call.prompt) ? answer('The depot opens in spring.') : recordsCall));
    assert.deepEqual(await runAgent(input({ model: atLast, tools: tools() })), noAnswer('no_supported_answer', AGENT_MOST_STEPS, AGENT_MOST_STEPS - 1));
    // Listed once told, the answer rests on its row; a handle of a computation that read the memory, a sum of its lines, holds it up as well.
    const told = scripted((_call, n) => (n === 1 ? recordsCall : n === 2 ? answer(`${PERSON} paid ${AMOUNT}.`) : answer(`${PERSON} paid ${AMOUNT}.`, [REC_0])));
    const taken = await runAgent(input({ model: told, tools: tools() }));
    assert.deepEqual([taken.stated, taken.restsOn, taken.steps], [true, [{ spaceId: 'space-a', recordId: 'rec-0' }], 3]);
    const sum = toolCall('private', { op: 'sum', rows: { value: 'Fee' } });
    const summed = { result: HANDLE, kind: 'number', of: 2, lines: { rows: { lines_taken: 2 } }, note: 'cite its handle' };
    const computed = scripted((_call, n) => (n === 1 ? sum : answer(`The fees come to ${HANDLE}.`)));
    assert.deepEqual(await runAgent(input({ model: computed, ledger: ledgerOf([HANDLE]), tools: tools(() => summed) })).then((a) => [a.stated, a.handles, a.complete, a.steps]),
        [true, [HANDLE], true, 2]);
    // A computation of the question's own value alone, no read showing it and no line taken, read no memory: its handle holds nothing up,
    // the answer sent back once, then no answer.
    const own = toolCall('private', { op: 'product', values: ['[AMOUNT_0123456789abcdef_1]', 0.1] });
    const product = { result: HANDLE, kind: 'number', of: 1, note: 'cite its handle' };
    const asked = scripted((_call, n) => (n === 1 ? own : answer(`Ten percent of it is ${HANDLE}.`)));
    const unread = await runAgent(input({ model: asked, ledger: ledgerOf([HANDLE]), tools: tools(() => product) }));
    assert.ok(asked.calls[2]!.prompt.includes(`It was sent back: ${UNSUPPORTED_NOTE}`));
    assert.deepEqual([unread.stated, unread.noAnswer, unread.steps], [false, 'no_supported_answer', 3]);
});

// @lesson -- red with a computation that reads the memory by its lines alone (packages/masker-wire, ledger.ts, memoryReads): a product of an amount the first
// search shows, or of a sum its lines gave, holds nothing up, and an answer the memory states on its handle ends with no answer.
test('@lesson a handle holds an answer of the memory up where its computation read the memory: a value a read showed, or an earlier result that read it; a result of one that read none holds nothing up', async () => {
    const next = '[RESULT_9c0d1e2f3a4b5c6d_2]';
    const product = (values: unknown[]) => toolCall('private', { op: 'product', values });
    const replies = (name: string, call: Record<string, unknown>) => (name !== 'private' ? WHOLE_READ : call.op === 'sum'
        ? { result: HANDLE, kind: 'number', of: 2, lines: { rows: { lines_taken: 2 } }, note: 'cite its handle' }
        : { result: (call.values as unknown[])[0] === HANDLE ? next : HANDLE, kind: 'number', of: 1, note: 'cite its handle' });
    // The amount the first search's row shows, no line taken: a read value, the memory's; a computation is no read, so the answer goes back once.
    const shown = scripted((_call, n) => (n === 1 ? product([AMOUNT, 0.1]) : answer(`Ten percent of it is ${HANDLE}.`)));
    const ofShown = await runAgent(input({ model: shown, ledger: ledgerOf([HANDLE]), tools: tools(replies) }));
    assert.deepEqual([ofShown.stated, ofShown.handles, ofShown.noAnswer, ofShown.steps], [true, [HANDLE], undefined, 3], 'sent back once as before any read, then taken');
    // A product of a sum its lines gave: the earlier result read the memory, and so does this one.
    const sum = toolCall('private', { op: 'sum', rows: { value: 'Fee' } });
    const chained = scripted((_call, n) => (n === 1 ? sum : n === 2 ? product([HANDLE, 0.1]) : answer(`Ten percent of the fees is ${next}.`)));
    const ofSum = await runAgent(input({ model: chained, ledger: ledgerOf([HANDLE, next]), tools: tools(replies) }));
    assert.deepEqual([ofSum.stated, ofSum.handles, ofSum.noAnswer, ofSum.steps], [true, [next], undefined, 3]);
    // A product of a product of the question's own value: no result before it read the memory, and the answer goes back, then none.
    const own = scripted((_call, n) => (n === 1 ? product(['[AMOUNT_0123456789abcdef_1]', 0.1]) : n === 2 ? product([HANDLE, 2]) : answer(`It is ${next}.`)));
    const ofOwn = await runAgent(input({ model: own, ledger: ledgerOf([HANDLE, next]), tools: tools(replies) }));
    assert.ok(own.calls[3]!.prompt.includes(`It was sent back: ${UNSUPPORTED_NOTE}`));
    assert.deepEqual([ofOwn.stated, ofOwn.noAnswer], [false, 'no_supported_answer']);
});

// @lesson -- red with a computation's values and handles read off its whole call (reads.ts, ReadLedger.keep): a computation of the
// question's own amount whose listed row's id or label writes an amount a read showed, or a handle of one that read the memory, holds an
// answer of the memory up, stated true on what it never computed with.
test('@lesson a tag a read showed, or a handle of a computation that read the memory, written only in a listed row\'s id or label holds nothing up: the answer citing the computation\'s handle goes back once, then no answer; as the row\'s value, the same tag or handle holds it up', async () => {
    const own = '[AMOUNT_0123456789abcdef_1]';
    const next = '[RESULT_9c0d1e2f3a4b5c6d_2]';
    const read = toolCall('private', { op: 'product', values: [AMOUNT, 1] });
    const listed = (op: string, row: Record<string, string>) => toolCall('private', { op, rows: [{ id: 'asked', label: 'the amount', ...row }] });
    // A computation that writes the first handle anywhere answers the second.
    const replies = (name: string, call: Record<string, unknown>) => (name !== 'private' ? WHOLE_READ
        : { result: JSON.stringify(call).includes(HANDLE) ? next : HANDLE, kind: 'number', of: 1, note: 'cite its handle' });
    // The calls, then an answer of the memory that cites the last one's handle.
    const run = (calls: readonly CompletionStep[]) => {
        const model = scripted((_call, n) => (n <= calls.length ? calls[n - 1]! : answer(`It is ${calls.length === 1 ? HANDLE : next}.`)));
        return runAgent(input({ model, ledger: ledgerOf([HANDLE, next]), tools: tools(replies) })).then((result) => ({ model, result }));
    };
    for (const calls of [[listed('sum', { label: AMOUNT, value: own })], [listed('sum', { id: AMOUNT, value: own })], [read, listed('max', { label: HANDLE, value: own })],
        [read, listed('max', { id: HANDLE, value: own })]]) {
        const { model, result } = await run(calls);
        assert.deepEqual(result, noAnswer('no_supported_answer', calls.length + 2, calls.length), JSON.stringify(calls.at(-1)));
        assert.ok(model.calls[calls.length + 1]!.prompt.includes(`It was sent back: ${UNSUPPORTED_NOTE}`), JSON.stringify(calls.at(-1)));
    }
    // As the row's value, the amount a read showed, or the handle of a computation that read it: sent back once as before any read, then taken.
    for (const calls of [[listed('sum', { value: AMOUNT })], [read, listed('max', { value: HANDLE })]]) {
        const { result } = await run(calls);
        assert.deepEqual([result.stated, result.handles, result.noAnswer, result.steps], [true, [calls.length === 1 ? HANDLE : next], undefined, calls.length + 2],
            JSON.stringify(calls.at(-1)));
    }
});

// @lesson -- red with a choice read by the branch it does not give, or an operand of a computation left unread (reads.ts, computedWith;
// packages/masker-wire, ledger.ts, memoryReads): a choice on the question's own amount between a result of its own and the memory's comes back stated true on a value the
// memory never gave; a threshold, a matched side or a rows result that read the memory holds nothing up.
test('@lesson a choice holds an answer of the memory up where its condition read the memory or both its branches did, never by one branch alone; a threshold, a matched side and a rows result each hold it up alone', async () => {
    const own = '[AMOUNT_0123456789abcdef_1]';
    const result = (n: number) => `[RESULT_9c0d1e2f3a4b5c6d_${n}]`;
    const rowsOf = (value: string) => [{ id: 'one', label: 'the amount', value }];
    // The calls in order, each answered by the next handle; then an answer of the memory citing the last.
    const run = async (calls: ReadonlyArray<Record<string, unknown>>) => {
        let made = 0;
        const replies = (name: string) => (name !== 'private' ? WHOLE_READ : { result: result(++made), kind: 'number', of: 1, note: 'cite its handle' });
        const model = scripted((_call, n) => (n <= calls.length ? toolCall('private', calls[n - 1]!) : answer(`It is ${result(calls.length)}.`)));
        return runAgent(input({ model, ledger: ledgerOf(calls.map((_, i) => result(i + 1))), tools: tools(replies) }));
    };
    const [ownTenth, readOnce, readTwice] = [{ op: 'product', values: [own, 0.1] }, { op: 'product', values: [AMOUNT, 1] }, { op: 'product', values: [AMOUNT, 2] }];
    // A choice on the question's own amount, one branch of its own and one the memory's: the core never sees which it gave.
    const mixed = await run([ownTenth, readOnce, { op: 'compare', a: own, cmp: 'gt', b: 0 }, { op: 'choose', condition: result(3), when_true: result(1), when_false: result(2) }]);
    assert.deepEqual([mixed.stated, mixed.noAnswer], [false, 'no_supported_answer']);
    // Both branches the memory's, or a condition that read it: taken.
    for (const calls of [[readOnce, readTwice, { op: 'compare', a: own, cmp: 'gt', b: 0 }, { op: 'choose', condition: result(3), when_true: result(1), when_false: result(2) }],
        [readOnce, { op: 'compare', a: own, cmp: 'gt', b: 0 }, { op: 'choose', condition: result(2), when_true: result(1), when_false: result(1) }],
        [ownTenth, { op: 'compare', a: AMOUNT, cmp: 'gt', b: 0 }, { op: 'choose', condition: result(2), when_true: result(1), when_false: result(1) }],
        [{ op: 'filter', rows: rowsOf(own), cmp: 'gt', threshold: AMOUNT }], [{ op: 'match', left: rowsOf(own), right: rowsOf(AMOUNT) }],
        [{ op: 'match', left: rowsOf(AMOUNT), right: rowsOf(own) }], [{ op: 'filter', rows: rowsOf(AMOUNT), cmp: 'gt', threshold: 0 }, { op: 'sum', rows: result(1) }]]) {
        const taken = await run(calls);
        assert.deepEqual([taken.stated, taken.noAnswer], [true, undefined], JSON.stringify(calls.at(-1)));
    }
});

// @lesson -- red with an answer beyond the memory held to the reads (agent.ts, unread): a tag the masker writes in it for a value of the
// user's data the model wrote in clear sends it back, and the reply gives no answer though the model answered.
test('@lesson an answer beyond the memory is held to its forms, never to the reads: a tag the masker wrote in it that no reply showed is taken, a tag or a handle at fault goes back once, a handle a computation returned cited; at fault twice it ends as the masker handed it', async () => {
    const unseen = '[PERSON_9e8d7c6b5a4f3e2d]';
    const masked = `From what I know, ${unseen} founded it; the memory does not hold it.`;
    const read = scripted((_call, n) => (n <= 3 ? recordsCall : beyond(masked)));
    const taken = await runAgent(input({ model: read, tools: tools() }));
    assert.deepEqual([taken.text, taken.stated, taken.restsOn, taken.handles, taken.steps], [masked, false, [], [], 4]);
    // The model's own tag at fault, written [REDACTED] by the masker, goes back once; given clean, the answer is taken.
    const faulted: CompletionStep = { kind: 'answer', text: 'From what I know, [REDACTED] founded it.', rows: [], from: 'knowledge', faults: { handles: [], tags: [unseen], forms: 0 } };
    const once = scripted((_call, n) => (n <= 3 ? recordsCall : n === 4 ? faulted : beyond(KNOWN)));
    const clean = await runAgent(input({ model: once, tools: tools() }));
    assert.ok(once.calls[4]!.prompt.includes(`Your answer writes ${unseen}, which no text you were shown holds`), once.calls[4]!.prompt.slice(-800));
    assert.deepEqual([clean.text, clean.steps], [KNOWN, 5]);
    // A handle a computation returned, cited in it, is the answer's.
    const cited = scripted((_call, n) => (n <= 3 ? recordsCall : beyond(`From what I know, the fees come to ${HANDLE}; the memory does not state it.`)));
    assert.deepEqual((await runAgent(input({ model: cited, ledger: ledgerOf([HANDLE]), tools: tools() }))).handles, [HANDLE]);
    // At fault twice, an answer beyond the memory ends as the masker handed it, the form at fault [REDACTED] in it.
    const faultedTwice = scripted((_call, n) => (n <= 3 ? recordsCall : faulted));
    assert.deepEqual(await runAgent(input({ model: faultedTwice, tools: tools() })).then((a) => [a.text, a.stated, a.restsOn]), ['From what I know, [REDACTED] founded it.', false, []]);
});

// @lesson -- red with an answer beyond the memory listing every handle its text writes (agent.ts, runAgent): one that ends as the masker
// handed it, at fault, lists a handle no computation of the request returned, and the reply cites a value nothing computed for it.
test('@lesson an answer beyond the memory that ends as the masker handed it -- at fault on the last step, nothing kept -- lists no handle no computation of the request returned, stated false; a handle one returned it lists', async () => {
    const lastStep = (text: string) => scripted((_call, n) => (n < AGENT_MOST_STEPS ? recordsCall : beyond(text)));
    const owed = `From what I know, the harbour dues come to ${HANDLE}; the memory does not state it.`;
    const ended = await runAgent(input({ model: lastStep(owed), tools: tools() }));
    const counted = { steps: AGENT_MOST_STEPS, toolCalls: AGENT_MOST_STEPS - 1 };
    assert.deepEqual(ended, { text: owed, stated: false, from: 'knowledge', complete: false, partialReads: [], restsOn: [], handles: [], ...counted });
    // Beside a handle a computation of the request returned: that one alone listed.
    const both = `From what I know, the fees come to ${HANDLE} and the dues to [RESULT_9c0d1e2f3a4b5c6d_2].`;
    const held = await runAgent(input({ model: lastStep(both), ledger: ledgerOf([HANDLE]), tools: tools() }));
    assert.deepEqual(held, { text: both, stated: false, from: 'knowledge', complete: false, partialReads: [], restsOn: [], handles: [HANDLE], ...counted });
});

// @lesson -- red with an answer before any read taken at once (agent.ts): the agent answers from the first search alone, which never shows
// a whole set, and reads nothing. An answer before any read goes back once with a note that asks for the read; given again, it is taken,
// and it rests on the first search alone, never complete, the first search named.
test('@lesson an answer before any read goes back once, the step counting, the note asking for the read; given again, it is taken, never complete: it rests on the first search alone', async () => {
    const model = scripted(() => answer(`${PERSON} paid ${AMOUNT}.`, [1]));
    const result = await runAgent(input({ model, tools: tools() }));
    assert.equal(model.calls.length, 2);
    const note = /It was sent back: (.*)$/mu.exec(model.calls[1]!.prompt)?.[1] ?? '';
    assert.match(note, /^You answer from the first search alone, which shows the passages nearest the question and never a whole set\./u);
    assert.deepEqual(result, {
        text: `${PERSON} paid ${AMOUNT}.`, stated: true, from: 'memory', complete: false, partialReads: [{ step: 0, tool: 'search', why: 'ranked' }],
        restsOn: [{ documentId: DOC, ordinal: 1 }], handles: [], steps: 2, toolCalls: 0,
    });
    // Complete after a read: taken at once.
    const after = scripted((_call, n) => (n === 1 ? recordsCall : answer(`${PERSON} paid ${AMOUNT}.`, [REC_0])));
    assert.deepEqual([(await runAgent(input({ model: after, tools: tools() }))).steps, after.calls.length], [2, 2]);
});

/** A second document the first context lists beside DOC, whose title writes an amount: a context of both, and tools whose rows shown list both briefs. */
const SLIPWAY = 'doc_7e6d5c4b3a291807f6e5d4c3b2a19087';
const SLIPWAY_FEE = '[AMOUNT_6a7b8c9d0e1f2a3b_1]';
const BOTH_LISTED: FirstContext = {
    ...CONTEXT, documents: [...CONTEXT.documents, { documentId: SLIPWAY, title: `Slipway lease of ${SLIPWAY_FEE}`, kind: 'lease', period: null, day: null, lastPage: 1 }],
    documentsTotal: 2,
};
const listing = (reply?: Parameters<typeof tools>[0]) => {
    const shown = tools(reply);
    for (const documentId of [DOC, SLIPWAY]) shown.shown.list({ kind: 'brief', documentId });
    return shown;
};

// @lesson -- red with the first context's list of documents read with the first search, out of the agent's ledger, whole whatever it
// leaves out, one set whatever an answer rests on of it, or its point sent back (agent.ts, its ReadLedger and its notes; reads.ts;
// packages/masker-wire, ledger.ts, restOf): an answer resting on one listed document after a whole read goes back, a step and a model call
// more for nothing a tool adds, or is taken complete though the list holds a part; or one resting on two is taken at once, the set unread.
test('@lesson an answer resting on a document the first context lists, by its address, rests on that document\'s entry: taken at once after a read, complete where the list holds every document, else partial, the list named, a point no read adds to; one resting on two listed documents where the list holds a part is sent back once naming the list, then taken, partial; one resting on one and on a page not read whole, sent back once naming both; each among the documents its sources take', async () => {
    const rests = (...documents: string[]) => answer(`${PERSON} paid ${AMOUNT}.`, [REC_0, ...documents.map((document) => ({ document }))]);
    const LISTED_0 = { step: 0, tool: 'records', why: 'cut' } as const;
    for (const [documentsTotal, complete, partialReads] of [[2, true, []], [41, false, [LISTED_0]]] as const) {
        const one = scripted((_call, n) => (n === 1 ? recordsCall : rests(DOC)));
        const taken = await runAgent(input({ model: one, tools: listing(), context: { ...BOTH_LISTED, documentsTotal } }));
        assert.deepEqual([taken.complete, taken.partialReads, taken.restsOn, taken.listed, taken.steps, one.calls.length],
            [complete, partialReads, [{ spaceId: 'space-a', recordId: 'rec-0' }, { documentId: DOC }], [DOC], 2, 2], `one listed document of ${documentsTotal}: taken at its first answer`);
    }
    const whole = scripted((_call, n) => (n === 1 ? recordsCall : rests(DOC, SLIPWAY)));
    const both = await runAgent(input({ model: whole, tools: listing(), context: BOTH_LISTED }));
    assert.deepEqual([both.complete, both.listed, both.steps, whole.calls.length], [true, [DOC, SLIPWAY], 2, 2], 'two listed documents, every document listed: at once');
    const cut = scripted((_call, n) => (n === 1 ? recordsCall : rests(DOC, SLIPWAY)));
    const partial = await runAgent(input({ model: cut, tools: listing(), context: { ...BOTH_LISTED, documentsTotal: 41 } }));
    assert.equal(/It was sent back: (.*)$/mu.exec(cut.calls[2]?.prompt ?? '')?.[1], partialNote([LISTED_0]), 'the list named, and what it lacks');
    assert.deepEqual([partial.complete, partial.partialReads, partial.listed, partial.steps, cut.calls.length], [false, [LISTED_0], [DOC, SLIPWAY], 3, 3],
        'given again, taken partial');
    // One listed document beside a list read on its first page alone: the page's lack to read, sent back once naming both, the list's warning kept.
    const paging = scripted((_call, n) => (n === 1 ? recordsCall : answer(`${PERSON} paid twice.`, [REC_1, { document: DOC }])));
    const mixed = await runAgent(input({ model: paging, tools: listing(paged), context: { ...BOTH_LISTED, documentsTotal: 41 } }));
    const page1 = { step: 1, tool: 'records', why: 'not_complete', call: FIRST_PAGE_READ.call } as const;
    assert.equal(/It was sent back: (.*)$/mu.exec(paging.calls[2]?.prompt ?? '')?.[1], partialNote([LISTED_0, page1]), 'both named, with what each lacks');
    assert.deepEqual([mixed.complete, mixed.partialReads, mixed.steps], [false, [LISTED_0, FIRST_PAGE_READ], 3], 'given again, taken partial');
    // Before any read, it goes back once as any answer does, then is taken as the list says.
    const first = scripted(() => answer('The boathouse lease.', [{ document: DOC }]));
    const before = await runAgent(input({ model: first, tools: listing(), context: BOTH_LISTED }));
    assert.match(/It was sent back: (.*)$/mu.exec(first.calls[1]?.prompt ?? '')?.[1] ?? '', /^You answer from the first search alone/u);
    assert.deepEqual(before, {
        text: 'The boathouse lease.', stated: true, from: 'memory', complete: true, partialReads: [], restsOn: [{ documentId: DOC }], handles: [], steps: 2, toolCalls: 0, listed: [DOC],
    });
});

// @lesson -- red with the documents an answer names left out of those its sources take (agent.ts, runAgent; reads.ts, a listed document's
// title, or its title read only where the list is whole; packages/masker-wire, ledger.ts, listedIn): an answer that writes a listed document's
// id, its title or a value only its title writes, citing it by no address, keeps its sources short of it, and the document's deletion never
// reaches it; and red with every listed one taken.
test('@lesson an answer names a document the first context lists by its id or its title in its text, or rests on it by a value its title writes, the list whole or a part: among the documents its sources take, its rows and its completeness as its reads say; a listed document it neither rests on nor names, none', async () => {
    const named = scripted((_call, n) => (n === 1 ? recordsCall : answer(`${PERSON} paid ${AMOUNT}; the lease is ${DOC}.`, [REC_0])));
    const byId = await runAgent(input({ model: named, tools: listing(), context: BOTH_LISTED }));
    assert.deepEqual([byId.restsOn, byId.complete, byId.listed], [[{ spaceId: 'space-a', recordId: 'rec-0' }], true, [DOC]], 'its id: named, no row more');
    const valued = scripted((_call, n) => (n === 1 ? recordsCall : answer(`${PERSON} paid ${AMOUNT}; the slipway, ${SLIPWAY_FEE}.`, [REC_0])));
    const byValue = await runAgent(input({ model: valued, tools: listing(), context: BOTH_LISTED }));
    assert.deepEqual([byValue.complete, byValue.listed], [true, [SLIPWAY]], 'a value its title writes');
    const titled = scripted((_call, n) => (n === 1 ? recordsCall : answer(`${PERSON} paid ${AMOUNT} for the BOATHOUSE LEASE.`, [REC_0])));
    assert.deepEqual((await runAgent(input({ model: titled, tools: listing(), context: BOTH_LISTED }))).listed, [DOC], 'its title, in another case');
    const past = scripted((_call, n) => (n === 1 ? recordsCall : answer(`${PERSON} paid ${AMOUNT} for the BOATHOUSE LEASE.`, [REC_0])));
    assert.deepEqual((await runAgent(input({ model: past, tools: listing(), context: { ...BOTH_LISTED, documentsTotal: 41 } }))).listed, [DOC],
        'its title, where the list holds a part of the documents');
    const none = scripted((_call, n) => (n === 1 ? recordsCall : answer(`${PERSON} paid ${AMOUNT}; ${DOC.slice(0, -1)} and ${DOC}0 are no ids.`, [REC_0])));
    assert.equal((await runAgent(input({ model: none, tools: listing(), context: BOTH_LISTED }))).listed, undefined, 'none named: no id in part');
});

/** A set of three payments in two pages: the first says "complete": false and where the next starts, the second says "complete". */
const FIRST_PAGE = { type: 'payment', total: 3, returned: 2, complete: false, next_cursor: ['space-a', 'rec-2'], rows: [{ id: ['space-a', 'rec-1'] }, { id: ['space-a', 'rec-2'] }] };
const SECOND_PAGE = { type: 'payment', total: 3, returned: 1, complete: true, rows: [{ id: ['space-a', 'rec-3'] }] };
const nextPage = toolCall('records', { type: 'payment', where: { participant: PERSON }, cursor: ['space-a', 'rec-2'] });
const paged = (_name: string, call: Record<string, unknown>) => (call.cursor === undefined ? FIRST_PAGE : SECOND_PAGE);
const REC_1 = { space: 'space-a', record: 'rec-1' };
const FIRST_PAGE_READ = { step: 1, tool: 'records', why: 'not_complete', call: { type: 'payment', where: { participant: PERSON } } };

// @lesson -- red with an answer's completeness read off anything but its reads (agent.ts): an answer on a page whose reply says "complete":
// false is taken complete. An answer is complete as its reads say: a partial one after reads goes back once naming each partial read and
// what it lacks; the next page read, the answer is whole; given again, the partial answer is taken, its partial read named, once though
// its set was read at several steps.
test('@lesson an answer is complete as the reads it rests on say: a partial one after reads goes back once naming the read and what it lacks; the next page read, it is whole; given again, it is taken, its partial read named', async () => {
    const note = /It was sent back: Your answer rests on reads that did not read their set whole -- step 1's "records": its set was not read from its first page to a reply that says "complete": read its next pages, each from the "next_cursor" the one before gave\. Read what each lacks, then answer again; where no tool holds more, give the same answer again\.$/mu;
    const reads = scripted((_call, n) => (n === 1 ? recordsCall : n === 2 ? answer(`${PERSON} paid twice.`, [REC_1]) : n === 3 ? nextPage
        : answer(`${PERSON} paid three times.`, [REC_1])));
    const whole = await runAgent(input({ model: reads, tools: tools(paged) }));
    assert.match(reads.calls[2]?.prompt ?? '', note);
    assert.deepEqual([whole.complete, whole.partialReads, whole.toolCalls, whole.steps], [true, [], 2, 4], 'the next page read: whole');
    const again = scripted((_call, n) => (n === 1 ? recordsCall : answer(`${PERSON} paid twice.`, [REC_1])));
    const taken = await runAgent(input({ model: again, tools: tools(paged) }));
    assert.deepEqual([taken.stated, taken.complete, taken.partialReads, taken.steps], [true, false, [FIRST_PAGE_READ], 3]);
    // On the last step there is no step to go back to: taken as it is, the set read nine times named once.
    const late = scripted((_call, n) => (n < AGENT_MOST_STEPS ? recordsCall : answer(`${PERSON} paid twice.`, [REC_1])));
    const atLast = await runAgent(input({ model: late, tools: tools(paged) }));
    assert.deepEqual([atLast.steps, late.calls.length, atLast.complete, atLast.partialReads], [AGENT_MOST_STEPS, AGENT_MOST_STEPS, false, [FIRST_PAGE_READ]]);
});

// @lesson -- red with a note that names only a list's lack (agent.ts, lackOf), or the first context's list of documents as the first search
// (readName): a search, a cut summary or list, a computation shown in part and a graph are told to read on from a cursor. Each partial read is
// named as the note says it -- the first search, the first context's list of documents or summary of an entity, a step's tool -- with what
// it lacks; an answer on no read, so.
test('@lesson each partial read is named in the note with what it lacks, in its own words', async () => {
    const again = 'then answer again; where no tool holds more, give the same answer again.';
    const reads = [
        [{ step: 0, tool: 'search', why: 'ranked' }, 'the first search: a search shows the nearest rows alone, never a whole set: read the set they belong to whole'],
        [{ step: 0, tool: 'records', why: 'cut' }, 'the first context\'s list of documents: it lists a part of the documents you may read, and no tool lists those past '
            + 'it: "search" finds them, each row with its document\'s brief, and "records" with "doc", and "read", take any of them by its id'],
        [{ step: 0, tool: 'entity', why: 'cut', call: { tag: PERSON } }, `the first context's summary of ${PERSON}: its summary shows a part of its lists: read its `
            + 'records and passages with "list", a person\'s candidates with "list": "candidates"; no tool lists its roles and forms past those shown'],
        [{ step: 2, tool: 'private', why: 'cut', call: { op: 'filter' } }, 'step 2\'s "private": its reply shows a part of its rows ("rows_total"): narrow its rows -- their '
            + 'filters, "lines", "from", "to" -- to read them whole'],
        [{ step: 3, tool: 'graph', why: 'not_complete', call: { start: PERSON } }, 'step 3\'s "graph": its reply says "complete": false: read the rest as its "how_to_read_the_rest" says'],
        [{ step: 4, tool: 'records', why: 'not_complete', call: { type: 'payment' } }, 'step 4\'s "records": its set was not read from its first page to a reply that says '
            + '"complete": read its next pages, each from the "next_cursor" the one before gave'],
        [{ step: 5, tool: 'record_search', why: 'ranked' }, 'step 5\'s "record_search": a search shows the nearest rows alone, never a whole set: read the set they belong to whole'],
    ] as const;
    for (const [read, named] of reads) {
        assert.equal(partialNote([read]), `Your answer rests on reads that did not read their set whole -- ${named}. Read what each lacks, ${again}`, JSON.stringify(read));
    }
    assert.equal(partialNote([]), `Your answer rests on no read of the memory: no reply showed its rows, and no computation its handles read. Read the memory, ${again}`);
    // The first context's summary of the question's entity, cut by its places, and the first search, both writing the value the answer
    // writes: reads at step 0, each named so, through the agent.
    const cut = { ...CONTEXT, entities: [{ tag: PERSON, summary: { tag: PERSON, found: true, places: [{ text: `${PERSON} paid ${AMOUNT}.` }], places_total: 30 }, set: { read: 'entity', conditions: { tag: PERSON } } }] };
    const summarized = await runAgent(input({ model: scripted((_call, n) => (n === 1 ? recordsCall : answer(`${PERSON} paid ${AMOUNT}.`, [1]))), tools: tools(() => ({ rows: [], complete: true })), context: cut }));
    assert.deepEqual(summarized.partialReads, [{ step: 0, tool: 'search', why: 'ranked' }, { step: 0, tool: 'entity', why: 'cut', call: { tag: PERSON } }]);
});

test('@lesson an answer that writes a handle the request\'s computations never returned, or a tag no text it was shown holds, goes back once naming them, and is never taken', async () => {
    const unread = '[PERSON_00aa11bb22cc33dd]';
    const written = `${unread} owes ${HANDLE}.`;
    const model = scripted(() => answer(written));
    const result = await runAgent(input({ model, tools: tools() }));
    assert.equal(model.calls.length, 2, 'sent back once, then not taken');
    assert.match(model.calls[1]!.prompt, new RegExp(`Your answer writes ${escaped(HANDLE)}, which no computation of this question returned; ${escaped(unread)}, which no text you were shown holds`, 'u'));
    assert.deepEqual(result, noAnswer('unheld_forms', 2, 0));
    // The handle a computation returned, held by the request's ledger, and a tag a reply showed: taken, the handle among the answer's.
    const held = scripted((_call, n) => (n === 1 ? recordsCall : answer(`${unread} owes ${HANDLE}.`, [REC_0])));
    const taken = await runAgent(input({ model: held, ledger: ledgerOf([HANDLE]), tools: tools(() => ({ rows: [{ id: ['space-a', 'rec-0'], statement: `${unread} signed.` }], complete: true })) }));
    assert.deepEqual([taken.stated, taken.handles, taken.steps], [true, [HANDLE], 2]);
    // On the last step there is no step to go back to: never taken.
    const late = scripted((_call, n) => (n < AGENT_MOST_STEPS ? recordsCall : answer(`${PERSON} owes ${HANDLE}.`)));
    assert.deepEqual((await runAgent(input({ model: late, tools: tools() }))).handles, []);
});

// @lesson -- red with the masker's faults left unread (agent.ts): an answer the masker wrote [REDACTED] in, in place of a handle of another
// request or of a tag no source shows, is taken, the [REDACTED] in its text and the rows it listed stated.
test('@lesson an answer the masker found faults in goes back once naming each handle and tag it wrote [REDACTED] in place of, and how many forms of a tag were copied wrong, and is never taken', async () => {
    const unknown = '[PERSON_00aa11bb22cc33dd]';
    const faulted = (faults: CompletionFaults) => scripted((_call, n) => (n === 1 ? recordsCall : answer('[REDACTED] owes [REDACTED].', [REC_0], faults)));
    const model = faulted({ handles: [HANDLE], tags: [unknown], forms: 2 });
    const result = await runAgent(input({ model, ledger: ledgerOf([HANDLE]), tools: tools() }));
    assert.equal(model.calls.length, 3, 'sent back once, then not taken');
    assert.ok(model.calls[2]!.prompt.includes(`It was sent back: Your answer writes ${HANDLE}, which no computation of this question returned; ${unknown}, which no text you were `
        + 'shown holds; 2 forms of a tag copied wrong, written [REDACTED] in it. Write only the tags you were shown and the handles a computation returned.'));
    assert.deepEqual([result.text, result.stated, result.restsOn, result.steps, result.noAnswer], [NO_ANSWER_TEXTS.unheld_forms, false, [], 3, 'unheld_forms']);
    const one = faulted({ handles: [], tags: [], forms: 1 });
    await runAgent(input({ model: one, tools: tools() }));
    assert.ok(one.calls[2]!.prompt.includes('It was sent back: Your answer writes 1 form of a tag copied wrong, written [REDACTED] in it.'));
    // The control: the same text with no fault, after a whole read, is taken.
    const kept = await runAgent(input({ model: faulted(NO_FAULTS), tools: tools() }));
    assert.deepEqual([kept.text, kept.stated, kept.complete, kept.steps], ['[REDACTED] owes [REDACTED].', true, true, 2]);
    // On the last step there is no step to go back to: never taken.
    const late = scripted((_call, n) => (n < AGENT_MOST_STEPS ? recordsCall : answer('[REDACTED] owes it.', [REC_0], { handles: [], tags: [unknown], forms: 0 })));
    assert.deepEqual([(await runAgent(input({ model: late, tools: tools() }))).stated, late.calls.length], [false, AGENT_MOST_STEPS]);
});

test('@lesson a tag is read where a reply\'s data writes it: a tag asked and echoed, a graph\'s start, or one a refusal quotes, is never read, and an answer that writes it goes back', async () => {
    const invented = '[PERSON_0d1c2b3a49586776]';
    const amount = '[AMOUNT_0d1c2b3a49586776_1]';
    // The entity tool's reply to a tag the memory does not hold: the tag asked, echoed, found false.
    const echo = { tag: invented, found: false, places: [], places_total: 0, roles: [], roles_total: 0, empty: 'the memory holds this tag in no passage and no record' };
    const cases: Array<[CompletionStep, unknown, string]> = [
        [toolCall('entity', { tag: invented }), echo, invented],
        [toolCall('graph', { start: invented, depth: 1 }), { start: invented, hops: [], complete: true }, invented],
        // A refusal quoting the operand its call wrote, and one quoting a tag its call never wrote.
        [toolCall('private', { op: 'sum', values: [amount] }), { error: `"${amount}" in "values" names no value a read of this question showed` }, amount],
        [recordsCall, { error: `no record names ${invented} under these filters` }, invented],
    ];
    for (const [step, reply, tag] of cases) {
        const model = scripted((_call, n) => (n === 1 ? step : answer(`${tag} paid the mooring fee.`)));
        const result = await runAgent(input({ model, tools: tools(() => reply) }));
        assert.equal(model.calls.length, 3, `${JSON.stringify(step)}: sent back once, then never taken`);
        assert.ok(model.calls[2]!.prompt.includes(`Your answer writes ${tag}, which no text you were shown holds`), JSON.stringify(step));
        assert.deepEqual([result.stated, result.noAnswer, result.steps], [false, 'unheld_forms', 3], JSON.stringify(step));
    }
    // The control: a reply that is no refusal shows a tag its call did not write beside the one asked -- read, and an answer writing it taken.
    const other = '[PERSON_6e5f4a3b2c1d0e9f]';
    const model = scripted((_call, n) => (n === 1 ? toolCall('entity', { tag: PERSON }) : answer(`${other} paid the mooring fee.`, [1])));
    const taken = await runAgent(input({ model, tools: tools(() => ({ tag: PERSON, found: true, likely_same_entity: [{ tag: other, shares: 'a word' }] })) }));
    assert.deepEqual([taken.stated, taken.text], [true, `${other} paid the mooring fee.`]);
    assert.ok(model.calls.every((call) => !call.prompt.includes('which no text you were shown holds')), 'never sent back for its tag');
});

test('@lesson a form close to a handle\'s or a tag\'s grammar -- any case, a digit too few or too many, a counter\'s leading zero, the prompt\'s own "[RESULT_...]", another bracket, the closing bracket dropped -- is no handle held nor tag read: the answer goes back naming it, never taken; the exact handle and tag are', async () => {
    const near = [
        '[RESULT_9c0d1e2f3a4b5c6_1]', '[RESULT_9c0d1e2f3a4b5c6d0_1]', '[RESULT_9C0D1E2F3A4B5C6D_1]', '[result_9c0d1e2f3a4b5c6d_1]', '[RESULT_9c0d1e2f3a4b5c6d_01]',
        '[RESULT_...]', '[PERSON_3f1a9c2e7b4d6a0]', '[PERSON_3f1a9c2e7b4d6a055]', '[Person_3f1a9c2e7b4d6a05]', '[PERSON_3F1A9C2E7B4D6A05]',
        '[AMOUNT_5b7d9f1a3c5e7a90_01]', '\u{ff3b}PERSON_3f1a9c2e7b4d6a05\u{ff3d}', '[PERSON_3f1a9c2e7b4d6a05',
    ];
    for (const form of near) {
        const model = scripted((_call, n) => (n === 1 ? recordsCall : answer(`${form} came to the boathouse.`)));
        const result = await runAgent(input({ model, ledger: ledgerOf([HANDLE]), tools: tools() }));
        assert.equal(model.calls.length, 3, `${form}: sent back once, then never taken`);
        const why = /^.result/iu.test(form) ? 'which no computation of this question returned' : 'which no text you were shown holds';
        assert.ok(model.calls[2]!.prompt.includes(`Your answer writes ${form}, ${why}`), form);
        assert.deepEqual([result.stated, result.handles, result.steps], [false, [], 3], form);
    }
    // On the last step: no answer at once, its cause named.
    const late = scripted((_call, n) => (n < AGENT_MOST_STEPS ? recordsCall : answer(`${PERSON} owes [RESULT_9c0d1e2f3a4b5c6d_01].`)));
    const ended = await runAgent(input({ model: late, ledger: ledgerOf([HANDLE]), tools: tools() }));
    assert.deepEqual([ended.text, ended.stated, ended.steps], [NO_ANSWER_TEXTS.unheld_forms, false, AGENT_MOST_STEPS]);
    // The controls: the handle held and the tag read, exactly, beside brackets of no tag's form, are taken.
    const exact = scripted((_call, n) => (n === 1 ? recordsCall : answer(`${PERSON} paid ${HANDLE} [row 1] for the boathouse [sic], [NOTE_1] aside.`, [REC_0])));
    const taken = await runAgent(input({ model: exact, ledger: ledgerOf([HANDLE]), tools: tools() }));
    assert.deepEqual([taken.stated, taken.handles, taken.steps], [true, [HANDLE], 2]);
});

test('@lesson a step its model declines (model_refused) ends the agent with no answer, its cause and its next step named, its steps and tools counted, the refusal on its line; a model unavailable on the last step, a model deferred, misconfigured or stopped and the masker unavailable at any step, are the request\'s', async () => {
    for (const asks of [1, 2]) {
        const model = scripted((_call, n) => (n === 2 ? new MaskerRefused('model_refused', asks) : recordsCall));
        const ended = await runAgent(input({ model, tools: tools() }));
        assert.equal(model.calls.length, 2, 'no step after it');
        assert.deepEqual(ended, { ...noAnswer('model_declined', 2, 1), declined: 'model_refused' }, `asks ${asks}`);
    }
    // On the last step, where no answer's step is left after it.
    const unavailable = new MaskerRefused('model_unavailable', 2);
    const atLast = scripted((call) => (/This is your last step/u.test(call.prompt) ? unavailable : recordsCall));
    await assert.rejects(runAgent(input({ model: atLast, tools: tools() })), (error) => error === unavailable, 'a model unavailable on the last step');
    for (const failure of [new MaskerRefused('model_deferred', 1), new MaskerRefused('model_misconfigured', 1), new MaskerRefused('model_stopped', 1), new MaskerUnavailable()]) {
        const early = scripted((_call, n) => (n === 2 ? failure : recordsCall));
        await assert.rejects(runAgent(input({ model: early, tools: tools() })), (error) => error === failure, String(failure));
        assert.equal(early.calls.length, 2, `${String(failure)}: no step after it`);
    }
});

// @lesson -- red with a text of no answer other than a person reads it (packages/masker-wire/src/answer.ts, NO_ANSWER_TEXTS): the reply says
// nothing of what happened, or of what to do next. Each text as written here, never read off the constant.
test('@lesson each end with no answer writes its text as a person reads it: what happened and what to do next, the rows found beside it', async () => {
    const declined = await runAgent(input({ model: scripted(() => new MaskerRefused('model_refused', 1)), tools: tools() }));
    const late = await runAgent(input({ model: scripted(() => answer(`${PERSON} paid ${AMOUNT}.`, [1])), tools: tools(), timeLeft: () => REPLY_MARGIN_MS }));
    const unusable = await runAgent(input({ model: scripted(() => UNUSABLE), tools: tools() }));
    const unsupported = await runAgent(input({ model: scripted((call) => (/This is your last step/u.test(call.prompt) ? answer('The depot opens in spring.') : recordsCall)), tools: tools() }));
    const unheld = await runAgent(input({ model: scripted((call) => (/This is your last step/u.test(call.prompt) ? answer(`${HANDLE} is due.`, [REC_0]) : recordsCall)), tools: tools() }));
    assert.deepEqual([declined, late, unusable, unsupported, unheld].map((ended) => [ended.noAnswer, ended.text]), [
        ['model_declined', 'No answer: the model declined to answer this question. Ask it in other words, or read the rows the search found.'],
        ['time_ran_out', 'No answer: the request\'s time ran out before the model answered. Ask again, or read the rows the search found.'],
        ['no_usable_step', 'No answer: the model\'s last step held no answer that could be read. Ask again, or read the rows the search found.'],
        ['no_supported_answer', 'No answer: the model said its answer came from the memory, and no row the search showed nor a computation that read the memory holds it up. '
            + 'Ask again, or read the rows the search found.'],
        ['unheld_forms', 'No answer: the model\'s answer wrote a tag or a computation\'s handle that nothing it read or computed holds, or a tag copied wrong. '
            + 'Ask again, or read the rows the search found.'],
    ]);
});

test('@lesson the time: once the request\'s time left holds no tool\'s step beside the answer\'s and the reply\'s margin, the next step offers the answer alone -- the first step too', async () => {
    let left = AGENT_STEP_MS + REPLY_MARGIN_MS + 10_000;
    const model = scripted((call) => {
        // Each step's completion spends six seconds of the request's.
        left -= 6_000;
        return /This is your last step/u.test(call.prompt) ? answer(`${PERSON} paid ${AMOUNT}.`, [REC_0]) : recordsCall;
    });
    const result = await runAgent(input({ model, tools: tools(), timeLeft: () => left }));
    assert.deepEqual(model.calls.map((call) => /This is your last step/u.test(call.prompt)), [false, false, true]);
    assert.ok(model.calls.every((call) => call.budgetMs <= AGENT_STEP_MS), 'no step\'s completion past a step\'s budget');
    assert.equal(result.stated, true);
    // A request with less left than a tool's step and the answer's: its first step offers the answer alone, its budget what is left.
    const short = scripted(() => answer(`${PERSON} paid ${AMOUNT}.`));
    await runAgent(input({ model: short, tools: tools(), timeLeft: () => AGENT_STEP_MS + REPLY_MARGIN_MS }));
    assert.equal(short.calls.length, 1);
    assert.match(short.calls[0]!.prompt, /This is your last step/u);
    assert.doesNotMatch(short.calls[0]!.prompt, /The tools, each called as/u);
    assert.equal(short.calls[0]!.budgetMs, AGENT_STEP_MS);
    // No time left for a completion: none is made, and the search ends with no answer, the time run out named.
    const none = scripted(() => answer(`${PERSON} paid ${AMOUNT}.`, [1]));
    assert.deepEqual([await runAgent(input({ model: none, tools: tools(), timeLeft: () => REPLY_MARGIN_MS })), none.calls.length], [noAnswer('time_ran_out', 0, 0), 0]);
});

test('@lesson one completion a step and none by a tool: the completions are the agent\'s steps, a tool\'s call a step of its own, handed to its tool as the completion masked it, its name aside', async () => {
    const asked: Array<[AgentToolName, Record<string, unknown>]> = [
        ['records', { type: 'payment', where: { participant: PERSON } }], ['entity', { tag: PERSON }], ['graph', { start: PERSON, depth: 1 }], ['read', { doc: DOC, page: 1 }],
    ];
    const model = scripted((_call, n) => (n <= asked.length ? toolCall(...asked[n - 1]!) : answer(`${PERSON} paid ${AMOUNT}.`, [REC_0])));
    const used = tools();
    const result = await runAgent(input({ model, tools: used }));
    assert.deepEqual([model.calls.length, result.steps, result.toolCalls, used.calls.length], [5, 5, 4, 4]);
    assert.deepEqual(used.calls, asked, 'each call as the completion handed it, its name aside');
});

test('the steps so far: each call as its completion handed it and its reply, the oldest left out past AGENT_HISTORY_CHARACTERS with a line saying how many', async () => {
    const long = 'x'.repeat(30_000);
    const model = scripted((_call, n) => (n <= 5 ? recordsCall : notKnown('I do not know.')));
    await runAgent(input({ model, tools: tools(() => ({ rows: [{ statement: long }] })) }));
    const sixth = model.calls[5]!.prompt;
    assert.match(sixth, /\(3 earlier steps are left out here, the oldest first\)/u);
    assert.match(sixth, /Step 4\. Your call: \{"tool":"records","type":"payment","where":\{"participant":"\[PERSON_3f1a9c2e7b4d6a05\]"\}\}/u);
    assert.doesNotMatch(sixth, /Step 3\./u);
    assert.ok(sixth.split('The steps so far:')[1]!.length < AGENT_HISTORY_CHARACTERS + 10_000);
});

// @lesson -- red with the history sized without the steps the masker places in it (agent.ts, placed): what the model wrote takes the
// prompt past its bound, the core holding nothing where it stands.
test('@lesson the steps so far are sized by each step\'s masked form, though the core\'s prompt holds nothing where it stands: the oldest left out past AGENT_HISTORY_CHARACTERS', async () => {
    const wide = (n: number) => toolCall('records', { type: 'payment', where: { participant: `${n} ${'x'.repeat(30_000)}` } });
    const model = scripted((_call, n) => (n <= 4 ? wide(n) : notKnown('I do not know.')));
    await runAgent(input({ model, tools: tools(() => ({ rows: [], complete: true })) }));
    const fifth = model.calls[4]!;
    assert.match(fifth.composed, /\(2 earlier steps are left out here, the oldest first\)/u);
    assert.deepEqual([fifth.written?.length, fifth.composed.includes('x'.repeat(1_000))], [2, false], 'two steps placed, none of them in the core\'s prompt');
});

/** A name the model wrote, as the masker hands it back masked: a member's name no entry names, and a tool's. */
const STRAY = '[PERSON_5a4b3c2d1e0f9a8b]';
/**
 * A run of every kind of step the masker hands back: a call held back for a member no entry names, for members of no form and for a field
 * the catalog does not hold; a tool of no name the agent has; a call; an answer the masker found faults in; no step of the shape asked;
 * then an answer taken.
 */
const KINDS: readonly CompletionStep[] = [
    { kind: 'held', tool: 'records', strays: [STRAY], malformed: [], uncatalogued: [] },
    { kind: 'held', tool: 'graph', strays: [], malformed: ['start', 'depth'], uncatalogued: [] },
    { kind: 'held', tool: 'records', strays: [], malformed: [], uncatalogued: ['where.field'] },
    { kind: 'unknown_tool', tool: STRAY },
    recordsCall,
    answer('[REDACTED] owes [REDACTED].', [REC_0], { handles: [HANDLE], tags: ['[PERSON_00aa11bb22cc33dd]'], forms: 1 }),
    UNUSABLE,
];
const kindsRun = () => scripted((_call, n) => KINDS[n - 1] ?? answer(`${PERSON} paid ${AMOUNT}.`, [REC_0]));

// @lesson -- the steps so far are what the masker handed back, the model's words as the masking leaves them, and the agent's own: a call
// held back is told by its tool's name and the members it names masked or by their paths, never its values; an unknown tool by its masked
// name; an answer sent back as masked, its faults named; no step of the shape asked by its refusal alone. A call held back runs no tool and
// counts as a tool's call.
test('@lesson the steps so far hold masked content alone: a held call by its tool and its masked member names or paths, an unknown tool by its masked name, an answer sent back as masked with its faults, no step of the shape asked by its refusal; a held call runs no tool', async () => {
    const model = kindsRun();
    const used = tools();
    const result = await runAgent(input({ model, tools: used }));
    assert.deepEqual([result.stated, result.complete, result.steps, result.toolCalls], [true, true, 8, 4], 'three calls held, one run: four tools\' calls');
    assert.deepEqual(used.calls, [['records', { type: 'payment', where: { participant: PERSON } }]], 'no held call ran');
    const records = '\\"type\\", \\"where\\", \\"cursor\\"';
    const tools8 = '\\"records\\", \\"unit_history\\", \\"entity\\", \\"graph\\", \\"read\\", \\"search\\", \\"record_search\\", \\"private\\"';
    const steps = [
        `Step 1. Your call: {"tool":"records"}\nIts reply: {"error":"unknown key \\"${STRAY}\\": records takes ${records}"}`,
        'Step 2. Your call: {"tool":"graph"}\nIts reply: {"error":"\\"start\\", \\"depth\\" of \\"graph\\" holds none of its forms: it takes \\"start\\", \\"depth\\", \\"roles\\", \\"at\\", each as the tools say"}',
        'Step 3. Your call: {"tool":"records"}\nIts reply: {"error":"\\"where.field\\" names no type or field the catalog holds: name one the first context\'s catalog lists"}',
        `Step 4. Your call: {"tool":"${STRAY}"}\nIts reply: {"error":"unknown tool \\"${STRAY}\\": the tools are ${tools8}, and \\"answer\\""}`,
        `Step 5. Your call: {"tool":"records","type":"payment","where":{"participant":"${PERSON}"}}\nIts reply: {"rows":[{"id":["space-a","rec-0"],"fields":{"amount":"${AMOUNT}"}}],"complete":true}`,
        'Step 6. Your answer: {"tool":"answer","call":null,"answer":{"text":"[REDACTED] owes [REDACTED].","rows":[{"space":"space-a","record":"rec-0"}],"from":"memory"}}\nIt was sent back: Your answer writes '
            + `${HANDLE}, which no computation of this question returned; [PERSON_00aa11bb22cc33dd], which no text you were shown holds; 1 form of a tag copied wrong, written `
            + '[REDACTED] in it. Write only the tags you were shown and the handles a computation returned.',
        'Step 7. You wrote no step of the shape asked. It was refused: write one JSON object of that shape and nothing else.',
    ];
    const last = model.calls[7]!.prompt;
    assert.equal(last.split('The steps so far:\n')[1]!.split('\n\nAnswer with one JSON object')[0], steps.join('\n'));
});

// @lesson -- red with the agent ended at a step it cannot read (agent.ts, runAgent, a step `unusable`): a step of no shape asked, one too
// long, or one whose words the masking refused ended the request with no answer, though the next step answers; red with a note other than
// its kind's: the model told of another fault than its own.
test('@lesson a step the agent cannot read -- of no shape asked, too long, or of words the masking refused -- is told by its kind\'s note, and the agent reads on to the answer it reaches without it, a step more: at its first step, or after a tool\'s call', async () => {
    const answered = answer(`${PERSON} paid ${AMOUNT}.`, [REC_0]);
    const control = await runAgent(input({ model: scripted((_call, n) => (n === 1 ? recordsCall : answered)), tools: tools() }));
    assert.deepEqual([control.stated, control.noAnswer, control.steps, control.toolCalls], [true, undefined, 2, 1], 'the control: a read, then the answer');
    const notes = [
        ['form', 'You wrote no step of the shape asked. It was refused: write one JSON object of that shape and nothing else.'],
        ['length', 'You wrote a step too long to be read. It was refused: write a shorter one.'],
        ['text', 'You wrote a step whose words could not be read. It was refused: write it again in other words.'],
    ] as const;
    for (const [why, note] of notes) {
        for (const at of [1, 2]) {
            const script: CompletionStep[] = [recordsCall, answered];
            script.splice(at - 1, 0, { kind: 'unusable', why });
            const model = scripted((_call, n) => script[n - 1] ?? answered);
            const used = tools();
            const result = await runAgent(input({ model, tools: used }));
            assert.deepEqual(result, { ...control, steps: 3 }, `${why} at step ${at}: the answer reached`);
            assert.equal(used.calls.length, 1, `${why} at step ${at}: no tool run for it`);
            const told = model.calls[at]!.prompt.split('The steps so far:\n')[1]!.split('\n\nAnswer with one JSON object')[0]!.split('\n');
            assert.ok(told.includes(`Step ${at}. ${note}`), `${why} at step ${at}: ${told.join(' | ')}`);
        }
    }
});

// @lesson -- red with a table's line taken by no exact row a reply showed (packages/masker-wire, ledger.ts, restingRowsOf, the one rule a
// released answer's rows are read by): an answer rests on a line of a table shown but never that line.
test('@lesson the rows an answer rests on, by the ledger\'s one rule: a row of the first search by its number, a passage, a record, a table\'s line a reply showed; another line of that table, or that line of another, dropped as any other', async () => {
    const used = tools((_name, call) => (call.type === 'payment' ? { type: 'payment', rows: [{ id: ['space-a', 'rec-1'] }] } : { type: 'table_line', rows: [{ document: DOC, table: 1, line: 3 }] }));
    const rows: WrittenRow[] = [1, 7, { space: 'space-a', record: 'rec-1' }, { space: 'space-a', record: 'rec-2' }, { document: DOC, table: 1, line: 3 }, { document: DOC, passage: 9 },
        { document: DOC, table: 1, line: 4 }, { document: DOC, table: 2, line: 3 }];
    const model = scripted((_call, n) => (n === 1 ? recordsCall : n === 2 ? toolCall('records', { type: 'table_line' }) : answer(`${PERSON} paid ${AMOUNT}.`, rows)));
    const result = await runAgent(input({ model, tools: used }));
    assert.deepEqual(result.restsOn, [{ documentId: DOC, ordinal: 1 }, { spaceId: 'space-a', recordId: 'rec-1' }, { documentId: DOC, table: 1, line: 3 }]);
});

// @lesson -- red with a computation answered in clear citable by nothing (agent.ts, restingRows): an answer resting on a count in clear
// alone holds on nothing. An answer cites such a computation by its step, as a row: complete where its reply shows its result whole; a
// step of no computation in clear -- a sealed computation, another tool's, a step not taken -- dropped, and the answer on it alone none.
test('@lesson an answer cites a computation answered in clear by its step, as a row; a step of anything else is dropped', async () => {
    const count = toolCall('private', { op: 'count', rows: { doc: DOC } });
    const sealed = toolCall('private', { op: 'sum', rows: { doc: DOC, value: 'Fee' } });
    const replies = (name: string, call: Record<string, unknown>) => (name !== 'private' ? WHOLE_READ : call.op === 'count'
        ? { value: 4, public: true, lines: { rows: { lines_taken: 4 } } } : { result: HANDLE, kind: 'number', of: 4, lines: { rows: { lines_taken: 4 } }, note: 'cite its handle' });
    const cited = (rows: WrittenRow[]) => scripted((_call, n) => (n === 1 ? count : n === 2 ? sealed : n === 3 ? recordsCall : answer('The lease lists four lots.', rows)));
    const model = cited([{ step: 1 }]);
    const whole = await runAgent(input({ model, ledger: ledgerOf([HANDLE]), tools: tools(replies) }));
    assert.deepEqual([whole.restsOn, whole.complete, whole.partialReads, whole.steps], [[{ step: 1 }], true, [], 4]);
    assert.ok(model.calls[0]!.prompt.includes('{"step": a number} for a computation a step answered in clear'), 'the rule says how to cite one');
    for (const step of [{ step: 2 }, { step: 3 }, { step: 9 }]) {
        const dropped = await runAgent(input({ model: cited([step]), ledger: ledgerOf([HANDLE]), tools: tools(replies) }));
        assert.deepEqual([dropped.restsOn, dropped.complete, dropped.noAnswer], [[], false, 'no_supported_answer'], JSON.stringify(step));
    }
});

test('@lesson the asker is read nowhere: "my" stays as the question writes it, and the prompt takes it for no one', async () => {
    const model = scripted(() => notKnown('I do not know.'));
    await runAgent(input({ model, tools: tools(), context: { ...CONTEXT, question: 'Where is my boathouse lease?' } }));
    assert.match(model.calls[0]!.prompt, /The question: Where is my boathouse lease\?/u);
    assert.match(model.calls[0]!.prompt, /never take them for a person, an organisation or a party the memory holds/u);
});

const escaped = (text: string) => text.replace(/[[\]]/gu, '\\$&');

test('@lesson every step is told how a set, a path or an entity comes out whole: the forms of an entity, a set read to its end, a tagged value only through the computation, a bracketed amount negative, the period asked, a refused call changed', async () => {
    const model = scripted((_call, n) => (n === 1 ? recordsCall : answer(`${PERSON} paid ${AMOUNT}.`, [REC_0])));
    await runAgent(input({ model, tools: tools() }));
    assert.equal(model.calls.length, 2);
    for (const call of model.calls) {
        const rules = call.prompt.slice(0, call.prompt.indexOf('The question:'));
        assert.match(rules, /written_as_one_with/u);
        assert.match(rules, /likely_same_entity/u);
        assert.match(rules, /until its reply says "complete"/u);
        assert.match(rules, /"table_line"/u);
        assert.match(rules, /A row is its unit's front; its past and its rivals are listed behind it\./u);
        assert.doesNotMatch(rules, /latest statement|same_unit_elsewhere/u);
        assert.match(rules, /give it as "-\[AMOUNT_\.\.\.\]"/u);
        assert.match(rules, /never say yourself what a handle holds/u);
        assert.match(rules, /the date of an event is not the date of the document/u);
        assert.match(rules, /never answer from a refused call/u);
        assert.match(rules, /where it says a unit is stated twice \("units_stated_twice"\), give each value with its document and its day, as its line writes it/u);
    }
});

// @lesson -- the guards count reads of the memory: a computation on plain numbers alone reads none, so three of them leave an answer beyond
// the memory sent back and an answer after one of them sent back once; a computation that takes lines of tables as rows reads the memory.
const publicSum = toolCall('private', { op: 'sum', values: [1, 2] });
const summed = () => ({ value: 3, public: true });

test('@lesson three computations on plain numbers alone are no read: an answer beyond the memory after them is sent back, "after 0 reads of the memory", until the last step', async () => {
    const model = scripted((_call, n) => (n <= 3 ? publicSum : beyond(KNOWN)));
    const result = await runAgent(input({ model, tools: tools(summed) }));
    assert.match(model.calls[4]!.prompt, /You answered that the memory does not hold it after 0 reads of the memory/u);
    assert.deepEqual([model.calls.length, result.stated, result.steps, result.toolCalls], [AGENT_MOST_STEPS, false, AGENT_MOST_STEPS, 3]);
});

test('@lesson an answer after a computation on plain numbers alone is one before any read: sent back once, then taken, never complete', async () => {
    const model = scripted((_call, n) => (n === 1 ? publicSum : answer(`${PERSON} paid twice.`, [1])));
    const result = await runAgent(input({ model, tools: tools(summed) }));
    assert.deepEqual([model.calls.length, result.steps, result.stated, result.complete, result.partialReads], [3, 3, true, false, [{ step: 0, tool: 'search', why: 'ranked' }]]);
});

test('@lesson a computation that takes lines of tables as rows reads the memory: three of them, then an answer beyond the memory, is taken', async () => {
    const counted = toolCall('private', { op: 'count', rows: { doc: DOC } });
    const reply = { value: 4, public: true, lines: { rows: { taken: 4 } } };
    const model = scripted((_call, n) => (n <= 3 ? counted : beyond(KNOWN)));
    const result = await runAgent(input({ model, tools: tools(() => reply) }));
    assert.deepEqual([model.calls.length, result.stated, result.text, result.steps], [4, false, KNOWN, 4]);
});

test('@lesson through the agent\'s tools and the computation\'s own tool, three sums of plain numbers touch no store and call no computation of the masker\'s, and an answer beyond the memory after them goes back', async () => {
    let touched = 0;
    const db = new Proxy({}, { get() { touched += 1; throw new Error('no store is read'); } }) as never;
    const signal = new AbortController().signal;
    const ledger = ledgerOf();
    const deps = {
        db, read: {} as never, day: todayOf({}), workspace: 'prj', continuation: 'unused', questionNamespace: null, sealing: { currentEpoch: 0, epochKeys: [] },
        masker: { compute: () => { throw new Error('no masker call'); } } as never, signal, budgetMs: () => 70_000,
    } satisfies PrivateDeps;
    const used = agentTools({ db, read: {} as never, vectors: NO_VECTORS, computation: { run: privateTool, deps }, ledger, signal, day: todayOf({}) });
    const model = scripted((_call, n) => (n <= 3 ? publicSum : beyond(KNOWN)));
    const result = await runAgent(input({ model, tools: used, ledger }));
    assert.equal(touched, 0, 'no store read');
    assert.match(model.calls[4]!.prompt, /after 0 reads of the memory/u);
    assert.equal(result.steps, AGENT_MOST_STEPS);
});

// @lesson -- a tag is read where the data a reply holds writes it, whatever the call named: a record the memory holds confirms the tag its
// call filtered by; a selection's rows the call listed, a graph's start and the way it reached an edge, and an empty result confirm none.
const UNSEEN = '[PERSON_9e8d7c6b5a4f3e2d]';
const WITNESS = '[ORGANIZATION_1f2e3d4c5b6a7980]';
/** An answer writing `tag` after `step` replied `reply`: whether the second prompt sends it back as a tag no text held, and the result. */
async function answeredAfter(step: CompletionStep, reply: unknown, tag: string, rows: WrittenRow[] = []) {
    const model = scripted((_call, n) => (n === 1 ? step : answer(`${tag} signed the boathouse lease.`, rows)));
    const result = await runAgent(input({ model, tools: tools(() => reply) }));
    return { sentBack: model.calls[2]?.prompt.includes(`Your answer writes ${tag}, which no text you were shown holds`) ?? false, result };
}

test('@lesson a record the memory holds confirms a tag its call filtered by: the answer that writes it is taken', async () => {
    const step = toolCall('records', { type: 'payment', where: { participant: UNSEEN } });
    const reply = { type: 'payment', total: 1, returned: 1, complete: true, rows: [{ id: ['space-a', 'rec-7'], document: DOC, passage: 2,
        fields: { amount: AMOUNT }, statement: `${UNSEEN} signed the boathouse lease.`, participants: [{ tag: UNSEEN, role: 'signer' }] }] };
    const { sentBack, result } = await answeredAfter(step, reply, UNSEEN, [{ space: 'space-a', record: 'rec-7' }]);
    assert.deepEqual([sentBack, result.stated, result.steps], [false, true, 2]);
});

test('@lesson a selection of plain numbers over rows its call listed shows the call\'s own rows back: no tag of them is read', async () => {
    const step = toolCall('private', { op: 'top', rows: [{ id: 'a', label: UNSEEN, value: 3 }, { id: 'b', label: 'the other', value: 1 }], n: 1 });
    const { sentBack, result } = await answeredAfter(step, { rows: [{ id: 'a', label: UNSEEN, value: '3' }], public: true }, UNSEEN);
    assert.deepEqual([sentBack, result.stated, result.steps], [true, false, 3]);
});

test('@lesson a graph confirms the participants its edges show, never its start nor the way a step reached an edge', async () => {
    const step = toolCall('graph', { start: UNSEEN, depth: 1 });
    const reply = { start: UNSEEN, depth: 1, complete: true, hops: [{ depth: 1, shown: [{ record: ['space-a', 'rec-2'], document: DOC, type: 'payment',
        statement: 'The lease was witnessed.', participants: [{ tag: WITNESS, role: 'witness' }], via: [UNSEEN] }] }] };
    const { sentBack, result } = await answeredAfter(step, reply, UNSEEN);
    assert.deepEqual([sentBack, result.stated], [true, false]);
    assert.equal((await answeredAfter(step, reply, WITNESS, [{ space: 'space-a', record: 'rec-2' }])).result.stated, true, 'the participant an edge shows is read');
});

test('@lesson an empty result that repeats the tag its call named confirms nothing: the answer that writes it goes back, then is none', async () => {
    const step = toolCall('entity', { tag: UNSEEN });
    const reply = { tag: UNSEEN, found: false, empty: `the memory holds ${UNSEEN} nowhere` };
    const { sentBack, result } = await answeredAfter(step, reply, UNSEEN);
    assert.deepEqual([sentBack, result.stated, result.steps], [true, false, 3]);
});

// @lesson -- what a reply says of the memory, tool by tool: a refusal reads nothing; a computation reads the memory where it took lines of
// tables as rows; the data leave out what repeats the call -- a type or a tag asked, a graph's start and its edges' way, a document asked.
test('@lesson readOf: a call reads the memory where its tool read it, and the data members alone hold what it read, never what repeats the call', () => {
    const T = '[PERSON_0a1b2c3d4e5f6a7b]';
    const tagsOf = (data: unknown) => JSON.stringify(data).match(/\[PERSON_[0-9a-f]{16}\]/gu) ?? [];
    assert.deepEqual(readOf('records', { error: `unknown filter for ${T}` }), { read: false, data: null }, 'a refusal');
    assert.deepEqual(readOf('private', { value: 3, public: true }).read, false, 'a computation on plain numbers alone');
    assert.equal(readOf('private', { value: 4, public: true, lines: { rows: { taken: 4 } } }).read, true, 'a computation on lines of tables');
    assert.deepEqual(tagsOf(readOf('records', { type: T, rows: [] }).data), [], 'records: the type asked');
    assert.deepEqual(tagsOf(readOf('records', { type: 'payment', rows: [{ statement: T }] }).data), [T], 'records: its rows');
    assert.deepEqual(tagsOf(readOf('entity', { tag: T, found: true }).data), [], 'entity: the tag asked');
    assert.deepEqual(tagsOf(readOf('entity', { tag: T, places: [{ text: T }] }).data), [T], 'entity: its places');
    assert.deepEqual(tagsOf(readOf('graph', { start: T, hops: [{ shown: [{ via: [T], participants: [] }] }] }).data), [], 'graph: its start and an edge\'s way');
    assert.deepEqual(tagsOf(readOf('read', { document: T, passages: [] }).data), [], 'read: the document asked');
    assert.deepEqual(tagsOf(readOf('private', { rows: [{ label: T }], public: true }).data), [], 'a selection over rows the call listed');
    assert.deepEqual(tagsOf(readOf('private', { rows: [{ label: T }], public: true, lines: { rows: { taken: 1 } } }).data), [T], 'a selection over lines of tables');
    for (const name of ['search', 'record_search', 'records', 'entity', 'graph', 'read']) assert.equal(readOf(name, { rows: [] }).read, true, `${name} read the memory`);
});

/** The rules a step's prompt holds, before its first context. */
const rulesOf = (prompt: string) => prompt.slice(0, prompt.indexOf('The question:'));

// @lesson -- a question of how entities relate is answered by the relations themselves: the rules send it to "graph" from an entity's tag and
// ask every link of a path read; a model that follows its rules calls the graph where they name it.
test('@lesson the rules send a question of how entities relate to "graph", every link of a path read: a model that follows them calls the graph', async () => {
    const model = scripted((call, n) => {
        const rules = rulesOf(call.prompt);
        const sent = /how entities relate/u.test(rules) && /"graph" from an entity's tag/u.test(rules) && /link by link/u.test(rules);
        return n === 1 && sent ? toolCall('graph', { start: PERSON, depth: 2 }) : answer(`${PERSON} signed with ${PERSON}.`);
    });
    const used = tools();
    await runAgent(input({ model, tools: used, context: { ...CONTEXT, question: `Who signed the boathouse lease with ${PERSON}?` } }));
    assert.deepEqual(used.calls.map(([name]) => name), ['graph']);
});

// @lesson -- a tag of the question the memory holds nowhere names an entity the documents write under another tag: the rules ask for its
// candidates and its other words before an answer that the memory does not hold it; a model that follows them reads the candidates.
test('@lesson the rules read a question\'s tag the memory holds nowhere through its candidates before an answer that the memory does not hold it: a model that follows them asks "entity" for its candidates', async () => {
    const nowhere = { ...CONTEXT, entities: [{ tag: PERSON, summary: { tag: PERSON, found: false }, set: { read: 'entity', conditions: { tag: PERSON } } }] };
    const model = scripted((call, n) => {
        const rules = rulesOf(call.prompt);
        const sent = /holds nowhere/u.test(rules) && /"entity" names for a person's tag \("list": "candidates"\)/u.test(rules);
        return n === 1 && sent ? toolCall('entity', { tag: PERSON, list: 'candidates' }) : answer(`${PERSON} paid ${AMOUNT}.`);
    });
    const used = tools();
    await runAgent(input({ model, tools: used, context: nowhere }));
    assert.deepEqual(used.calls, [['entity', { tag: PERSON, list: 'candidates' }]]);
});

// @lesson -- the agent picks the types from the catalog: each type comes with what it holds, and a type the reader holds no record of,
// which nothing could be read from, is left out.
test('@lesson the catalog the agent reads gives each type what it holds, and leaves out a type the reader holds no record of', () => {
    const catalog = contextText({ ...CONTEXT, types: [
        { typeName: 'payment', creator: null, description: 'A payment one party made to another, its amount and its day.', fields: [{ name: 'amount', type: 'amount' }], ...NO_MEMBERS, records: 3 },
        { typeName: 'mooring', creator: null, description: 'A berth let for a season.', fields: [], ...NO_MEMBERS, records: 0 },
    ] });
    assert.match(catalog, /- payment, 3 records: A payment one party made to another, its amount and its day\. Its fields: amount \(amount\)\./u);
    assert.doesNotMatch(catalog, /mooring/u);
});

// @lesson -- red with the creator out of a type's line (prompts.ts, contextText): the first context says who wrote each type it shows, an
// administrator for a declaration, a write's writer in a row's writer's words, never a subject's id; the base vocabulary names none.
test('@lesson the catalog the agent reads names who wrote each type: an administrator, a writer by its class, none for the base vocabulary', () => {
    const catalog = contextText({ ...CONTEXT, types: [
        { typeName: 'survey_item', creator: 'an administrator', description: 'An item of a survey.', fields: [], ...NO_MEMBERS, records: 2 },
        { typeName: 'berth_note', creator: 'agent 0a1b2c', description: 'A note on a berth.', fields: [], ...NO_MEMBERS, records: 1 },
        { typeName: 'payment', creator: null, description: 'A payment.', fields: [], ...NO_MEMBERS, records: 1 },
    ] });
    assert.match(catalog, /- survey_item \(by an administrator\), 2 records: /u);
    assert.match(catalog, /- berth_note \(by agent 0a1b2c\), 1 record: /u);
    assert.match(catalog, /- payment, 1 record: /u);
});

// @lesson -- red with a type's members out of its line (prompts.ts, contextText, membersText): the first context shows the four members a
// declaration takes -- its succession, its subject, its reference, its common order --, which its reads order a unit's records by.
test('@lesson the catalog the agent reads gives each type its succession, its subject, its reference and whether it keeps a common order', () => {
    const catalog = contextText({ ...CONTEXT, types: [
        { typeName: 'survey_item', creator: 'an administrator', description: 'An item of a survey.', fields: [], succession: 'state', subject: [['berth']], reference: null,
            commonOrder: true, records: 2 },
        { typeName: 'visit', creator: null, description: 'A visit.', fields: [], succession: 'each', subject: [], reference: 'visit_id', commonOrder: false, records: 1 },
    ] });
    assert.match(catalog, /- survey_item .*Its succession: state; its subject: berth; its reference: \(none\); a common order: any writer's change of a later day holds\./u);
    assert.match(catalog, /- visit, .*Its succession: each; its subject: \(none\); its reference: visit_id; no common order: another writer's change stands beside its own\./u);
});

// @lesson -- an answer is read for its facts: both prompts ask for one to three sentences with each entity's tag, each number's unit, each
// date and, for the agent, each computed value's handle.
test('@lesson both prompts ask the answer\'s key facts: each entity by its tag, each number with its unit, each date, the agent\'s each computed value by its handle', async () => {
    const model = scripted(() => notKnown('I do not know.'));
    await runAgent(input({ model, tools: tools() }));
    assert.match(rulesOf(model.calls[0]!.prompt), /one to three sentences with the key facts: each entity by its tag, each number with its unit, each date, each computed value by its handle/u);
    assert.match(directPrompt(CONTEXT.question, CONTEXT.rows, CONTEXT.day).prompt, /one to three sentences with the key facts -- each entity by its tag, each number with its unit, each date --/u);
});

// @lesson -- an answer beyond the memory follows a memory read: the prompt says so where the guard holds it, and each step but the last
// offers the answer once the replies hold what the question asks.
test('@lesson the prompt asks where the answer comes from -- the memory, what the model knows, or neither -- the model\'s own only once the memory was read with several tools; and the answer once the replies hold what is asked', async () => {
    const model = scripted(() => beyond(KNOWN));
    await runAgent(input({ model, tools: tools() }));
    const prompt = model.calls[0]!.prompt;
    assert.ok(rulesOf(prompt).includes('"from" says where the answer comes from: "memory" where the rows you list state it, or the handles it cites compute it from the memory. Where the memory does not '
        + 'hold it -- once you have read it with several tools, never from the first search alone --, no row: "knowledge" where you answer from what you know '
        + 'from your training, saying that the memory does not hold it; "unknown" where you do not know it either, saying so.'), rulesOf(prompt));
    assert.doesNotMatch(prompt, /not stated/u);
    assert.ok(prompt.includes('the next tool\'s call, {"tool": its name, "call": its keys as one JSON object written as a text, "answer": null}, or, once the replies hold what the '
        + 'question asks, your answer, {"tool": "answer", "call": null, "answer": {"text": ..., "rows": [...], "from": "memory", "knowledge" or "unknown"}}.'), prompt.slice(-400));
});

// @lesson -- a tool is picked for what it is for: each description opens with its purpose.
test('@lesson each tool\'s description opens with what it is for; an entity\'s candidates are said to be a person\'s, to the agent and to an outside one', () => {
    const purposes = TOOL_DESCRIPTIONS.split('\n').map((line) => /^- ([a-z_]+), for [^:]+:/u.exec(line)?.[1]);
    assert.deepEqual(purposes, [...AGENT_TOOL_NAMES]);
    assert.match(TOOL_DESCRIPTIONS, /every one of its records, passages or, for a person, candidates/u);
    assert.match(OPENED_TOOLS.entity.description, /every one of its records, passages or, for a person, candidates/u);
    assert.match(OPENED_TOOLS.entity.members.list.description, /passages or, for a person, candidates/u);
});

// @lesson -- a step's completion has the room a step takes on a long prompt: one answered in 20 s is answered within its budget, never cut.
test('@lesson a step\'s completion is given the time a step takes on the first context and its steps: a model that answers in 20 s answers', async () => {
    const model = scripted((call) => (call.budgetMs < 20_000 ? new MaskerRefused('deadline_passed') : beyond(KNOWN)));
    const result = await runAgent(input({ model, tools: tools() }));
    assert.ok(model.calls.length > 1 && model.calls.every((call) => call.budgetMs >= 20_000), 'every step given the time');
    assert.equal(result.text, KNOWN);
});

// @lesson -- two names are one entity where one identifier's tag ties them: the rules say so, and a model that follows them reads the
// identifier both carry before it parts or joins them.
test('@lesson the rules make two names one entity where they carry one identifier\'s tag: a model that follows them reads the identifier', async () => {
    const IDENTIFIER = '[IDENTIFIER_7a6b5c4d3e2f1a0b]';
    const model = scripted((call, n) => {
        const sent = /one identifier's tag both carry -- a company's or a registration's number -- makes them one/u.test(rulesOf(call.prompt));
        return n === 1 && sent ? toolCall('records', { type: 'table_line', where: { contains: [IDENTIFIER] } }) : answer(`${PERSON} paid ${AMOUNT}.`);
    });
    const used = tools();
    await runAgent(input({ model, tools: used }));
    assert.deepEqual(used.calls, [['records', { type: 'table_line', where: { contains: [IDENTIFIER] } }]]);
});

// @lesson -- a step whose completion another try may pass -- its model unavailable, or the masker's time for it run out -- is followed by
// the next step, its guards as every step's: no answer beyond the memory taken before three reads and no answer before any read taken
// unseen; on the last step, or with no time left for another, the request's.
test('@lesson a step whose completion fails as another try may pass is followed by the next step under every guard; where no answer follows, the failure is the request\'s', async () => {
    for (const timedOut of [new MaskerRefused('model_unavailable', 2), new MaskerRefused('deadline_passed')]) {
        const what = timedOut.refusal;
        const goesOn = scripted((_call, n) => (n === 2 ? timedOut : n === 1 ? recordsCall : answer(`${PERSON} paid ${AMOUNT}.`, [REC_0])));
        const went = await runAgent(input({ model: goesOn, tools: tools() }));
        assert.deepEqual([goesOn.calls.length, /This is your last step/u.test(goesOn.calls[2]!.prompt), went.stated, went.steps], [3, false, true, 3], what);
        assert.match(goesOn.calls[2]!.prompt, /No reply came back within the step's time/u, what);
        const guarded = scripted((_call, n) => (n === 1 ? timedOut : n === 2 ? notKnown('I do not know.') : answer(`${PERSON} paid ${AMOUNT}.`, [1])));
        const held = await runAgent(input({ model: guarded, tools: tools() }));
        assert.match(guarded.calls[2]!.prompt, /after 0 reads of the memory/u, `${what}: an answer beyond the memory after a failure goes back`);
        assert.match(guarded.calls[3]!.prompt, /You answer from the first search alone/u, `${what}: an answer before any read goes back`);
        assert.deepEqual([held.stated, held.steps], [true, 4], what);
        const atLast = scripted((call) => (/This is your last step/u.test(call.prompt) ? timedOut : recordsCall));
        await assert.rejects(runAgent(input({ model: atLast, tools: tools() })), (error) => error === timedOut, `${what}: the last step`);
        let left = 90_000;
        const late = scripted((_call, n) => {
            if (n !== 2) return recordsCall;
            left = REPLY_MARGIN_MS;
            return timedOut;
        });
        await assert.rejects(runAgent(input({ model: late, tools: tools(), timeLeft: () => left })), (error) => error === timedOut, `${what}: no time for another step`);
    }
});

// @lesson -- an answer a note sent back is the agent's where it ends with no answer of its own, complete as its reads were when it was given:
// the last step writing a tool's call, or a step's completion failing as another try may pass; the model's own answer beyond the memory
// after more reads is still its word.
test('@lesson an answer a note sent back stands where the agent ends with no answer of its own, complete as its reads were then, an answer beyond the memory where none of the memory\'s does, and before the model\'s not knowing; a later answer from what the model knows is taken', async () => {
    const paidTwice = `${PERSON} paid twice.`;
    const partial = answer(paidTwice, [REC_1]);
    const lastCall = scripted((_call, n) => (n === AGENT_MOST_STEPS - 1 ? partial : n === AGENT_MOST_STEPS ? nextPage : recordsCall));
    const ended = await runAgent(input({ model: lastCall, tools: tools(paged) }));
    assert.deepEqual([ended.text, ended.stated, ended.complete, ended.partialReads, ended.steps], [paidTwice, true, false, [FIRST_PAGE_READ], AGENT_MOST_STEPS]);
    const failing = scripted((_call, n) => (n === 2 ? new MaskerRefused('model_unavailable', 1) : answer(`${PERSON} paid ${AMOUNT}.`, [1])));
    const failed = await runAgent(input({ model: failing, tools: tools() }));
    assert.deepEqual([failed.text, failed.stated, failed.complete, failed.steps], [`${PERSON} paid ${AMOUNT}.`, true, false, 2], 'an answer before any read rests on none');
    // Kept partial, then its set read on to a reply that says "complete", then a step that fails: it stands as it was when given.
    const readOn = scripted((_call, n) => (n === 4 ? new MaskerRefused('model_unavailable', 1) : n === 1 ? recordsCall : n === 2 ? partial : nextPage));
    const stoodThen = await runAgent(input({ model: readOn, tools: tools(paged) }));
    assert.deepEqual([stoodThen.text, stoodThen.complete, stoodThen.partialReads, stoodThen.steps], [paidTwice, false, [FIRST_PAGE_READ], 4]);
    const own = scripted((_call, n) => (n === 2 ? partial : n <= 5 ? recordsCall : beyond(KNOWN)));
    const said = await runAgent(input({ model: own, tools: tools(paged) }));
    assert.deepEqual([said.stated, said.text, said.steps], [false, KNOWN, 6]);
    // A kept answer stands where a later answer writes a tag no reply showed, given twice; and on a step its model declines.
    const unread = scripted((_call, n) => (n === 1 ? recordsCall : n === 2 ? partial : answer(`[PERSON_00aa11bb22cc33dd] paid ${AMOUNT}.`)));
    const stood = await runAgent(input({ model: unread, tools: tools(paged) }));
    assert.deepEqual([stood.text, stood.stated, stood.complete, stood.partialReads], [paidTwice, true, false, [FIRST_PAGE_READ]]);
    const declining = scripted((_call, n) => (n === 3 ? new MaskerRefused('model_refused', 1) : n === 1 ? recordsCall : partial));
    const declined = await runAgent(input({ model: declining, tools: tools(paged) }));
    assert.deepEqual([declined.text, declined.stated, declined.declined], [paidTwice, true, 'model_refused']);
    // An answer beyond the memory sent back stands where no answer of the memory's does: the agent that ends with no answer of its own after
    // it gives it, resting on no row; a kept answer of the memory's before it.
    const beyondKept = scripted((_call, n) => (n === 1 ? beyond(KNOWN) : recordsCall));
    const told = await runAgent(input({ model: beyondKept, tools: tools(paged) }));
    assert.deepEqual([told.text, told.stated, told.restsOn, told.complete], [KNOWN, false, [], false]);
    const both = scripted((_call, n) => (n === 1 ? recordsCall : n === 2 ? partial : n === 3 ? beyond(KNOWN) : recordsCall));
    assert.deepEqual((await runAgent(input({ model: both, tools: tools(paged) }))).text, paidTwice);
    // The model's not knowing, after a kept answer of the memory's: the kept answer stands.
    const notKnowing = scripted((_call, n) => (n === 1 ? recordsCall : n === 2 ? partial : n <= 4 ? recordsCall : notKnown('I do not know.')));
    assert.deepEqual((await runAgent(input({ model: notKnowing, tools: tools(paged) }))).text, paidTwice);
});

// @lesson -- red with a unit stated twice left out of the answer (agent.ts, reads.ts): the computation names it and the answer that cites
// its handle says nothing of its values. The answer gives each unit, each value with its document and its day.
test('@lesson an answer citing a computation that named a unit stated twice gives that unit, each value with its document and its day', async () => {
    const twice = { unit: 'Lot 7', values: [{ document: DOC, table: 1, line: 3, value: AMOUNT, day: '2026-01-15' }, { document: 'doc_TEST', table: 2, line: 4, value: '1,250', day: null }] };
    const computed = { result: HANDLE, kind: 'number', of: 2, lines: { rows: { lines_taken: 2, units_stated_twice: [twice] } }, note: 'cite its handle' };
    const model = scripted((_call, n) => (n === 1 ? toolCall('private', { op: 'sum', rows: { value: 'Fee', distinct: 'Lot' } }) : answer(`The fees come to ${HANDLE}.`)));
    const result = await runAgent(input({ model, ledger: ledgerOf([HANDLE]), tools: tools(() => computed) }));
    assert.deepEqual([result.stated, result.complete, result.unitsStatedTwice], [true, true, [{
        unit: 'Lot 7', values: [{ documentId: DOC, table: 1, line: 3, value: AMOUNT, day: '2026-01-15' }, { documentId: 'doc_TEST', table: 2, line: 4, value: '1,250', day: null }],
    }]]);
    // An answer that rests on no such computation gives none, and no member.
    const other = scripted((_call, n) => (n === 1 ? recordsCall : answer(`${PERSON} paid.`, [REC_0])));
    assert.equal('unitsStatedTwice' in (await runAgent(input({ model: other, tools: tools() }))), false);
});

// @lesson -- red with the units' counts left out of the member (reads.ts, statedTwiceIn; agent.ts): a unit of six values gives four with
// no count, a computation naming seven units gives one with no count. The member carries each unit's values in all, and the units in all,
// where more than shown; an answer a note sent back that stands where the model declines keeps its units.
test('@lesson the member carries the values and the units in all where more than shown, and a kept answer that stands keeps its units', async () => {
    const line = (document: string, n: number) => ({ document, table: 1, line: n, value: `[AMOUNT_5b7d9f1a3c5e7a90_${n}]`, day: null });
    const twice = { unit: 'Lot 7', values: [line(DOC, 2), line('doc_a', 3), line('doc_b', 4), line('doc_c', 5)], values_total: 6 };
    const computed = { result: HANDLE, kind: 'number', of: 9, lines: { rows: { lines_taken: 9, units_stated_twice: [twice], units_stated_twice_total: 7 } }, note: 'cite its handle' };
    const sum = toolCall('private', { op: 'sum', rows: { value: 'Fee', distinct: 'Lot' } });
    const model = scripted((_call, n) => (n === 1 ? sum : answer(`The fees come to ${HANDLE}.`)));
    const result = await runAgent(input({ model, ledger: ledgerOf([HANDLE]), tools: tools(() => computed) }));
    assert.deepEqual([result.unitsStatedTwice?.[0]?.valuesTotal, result.unitsStatedTwice?.length, result.unitsStatedTwiceTotal], [6, 1, 7]);
    const member = memberOf('reason', result);
    assert.deepEqual([member.unitsStatedTwice, member.unitsStatedTwiceTotal, member.reasoned], [result.unitsStatedTwice, 7, true], 'the member');
    assert.equal(isSearchAnswerMember(member), true);
    // Sent back as partial -- it lists a row of a page whose set was not read to its end --, then the model declines: it stands with its unit.
    const declining = scripted((_call, n) => (n === 4 ? new MaskerRefused('model_refused', 1) : n === 1 ? recordsCall : n === 2 ? sum : answer(`The fees come to ${HANDLE}.`, [REC_1])));
    const stood = await runAgent(input({ model: declining, ledger: ledgerOf([HANDLE]), tools: tools((name) => (name === 'private' ? computed : FIRST_PAGE)) }));
    assert.deepEqual([stood.declined, stood.complete, stood.unitsStatedTwice?.[0]?.unit, stood.unitsStatedTwiceTotal], ['model_refused', false, 'Lot 7', 7]);
});

// @lesson -- red with the answer's shape asking for the model's word on completeness (prompts.ts): every step's prompt asks "complete", true
// or false. No step asks whether its answer is complete: its shape is its text, its rows and where it comes from, and an answer so written
// is taken.
test('@lesson the agent is never asked whether its answer is complete: the answer\'s shape is its text, its rows and where it comes from, and an answer so written is taken', async () => {
    const model = scripted((_call, n) => (n === 1 ? recordsCall : answer(`${PERSON} paid ${AMOUNT}.`, [REC_0])));
    const result = await runAgent(input({ model, tools: tools() }));
    for (const call of model.calls) {
        assert.ok(call.prompt.includes('{"tool": "answer", "call": null, "answer": {"text": ..., "rows": [...], "from": "memory", "knowledge" or "unknown"}}'), 'the answer\'s shape');
        assert.doesNotMatch(call.prompt, /"complete": true or false|"complete" is true where/u);
    }
    assert.deepEqual([result.stated, result.complete, result.steps], [true, true, 2]);
});

// @lesson -- an entity's candidates are persons whose names share a word: asked of another tag the tool refuses before any statement, and a
// refusal reads nothing -- through the agent's own tools, no store touched.
test('@lesson the candidates of a tag no person\'s are refused before any statement: an answer beyond the memory after three such calls goes back, and an answer after one is an answer before any read', async () => {
    const ORG = '[ORGANIZATION_1f2e3d4c5b6a7980]';
    const nowhere = { ...CONTEXT, question: `Which tenders did ${ORG} win?`, entities: [{ tag: ORG, summary: { tag: ORG, found: false }, set: { read: 'entity', conditions: { tag: ORG } } }] };
    const run = async (script: (n: number) => CompletionStep) => {
        let touched = 0;
        const db = new Proxy({}, { get() { touched += 1; throw new Error('no store is read'); } }) as never;
        const signal = new AbortController().signal;
        const ledger = ledgerOf();
        const deps = {
            db, read: {} as never, day: todayOf({}), workspace: 'prj', continuation: 'unused', questionNamespace: null, sealing: { currentEpoch: 0, epochKeys: [] },
            masker: { compute: () => { throw new Error('no masker call'); } } as never, signal, budgetMs: () => 70_000,
        } satisfies PrivateDeps;
        const used = agentTools({ db, read: {} as never, vectors: NO_VECTORS, computation: { run: privateTool, deps }, ledger, signal, day: todayOf({}) });
        const replies: unknown[] = [];
        const kept = { shown: used.shown, call: async (name: string, call: Record<string, unknown>, nameKeys: readonly string[]) => { const r = await used.call(name, call, nameKeys); replies.push(r.reply); return r; } };
        const model = scripted((_call, n) => script(n));
        const result = await runAgent(input({ model, tools: kept, ledger, context: nowhere }));
        return { touched, replies, prompts: model.calls.map((c) => c.prompt), result };
    };
    const candidates = toolCall('entity', { tag: ORG, list: 'candidates' });
    const thrice = await run((n) => (n <= 3 ? candidates : notKnown('I do not know.')));
    assert.equal(thrice.touched, 0, 'no store read');
    assert.match(JSON.stringify(thrice.replies[0]), /"error":"\\"list\\": \\"candidates\\" takes a person's tag/u);
    assert.match(thrice.prompts[4]!, /after 0 reads of the memory/u);
    const once = await run((n) => (n === 1 ? candidates : answer('It won no tender.', [1])));
    assert.equal(once.touched, 0);
    assert.match(once.prompts[2]!, /You answer from the first search alone/u);
});

// @lesson -- each member a tool's reply holds what it read in is read, and no member that repeats the call is, tool by tool; a match whose
// listed side the call wrote reads none of that side, though its other side took lines.
test('@lesson readOf reads a tag in every member that holds what a tool read, and in none that repeats the call', () => {
    const T = '[PERSON_0a1b2c3d4e5f6a7b]';
    const tagsOf = (data: unknown) => JSON.stringify(data).match(/\[PERSON_[0-9a-f]{16}\]/gu) ?? [];
    const held: Array<[string, Record<string, unknown>]> = [
        ['records', { rows: [{ statement: T }] }], ['records', { tables: [T] }], ['records', { their_first_lines: [T] }], ['records', { roles_written: [T] }],
        ['records', { part: { text: T } }], ['entity', { places: [T] }], ['entity', { roles: [T] }], ['entity', { written_as_one_with: [T] }],
        ['entity', { likely_same_entity: [T] }], ['entity', { shares_one_word: [T] }], ['entity', { records: [T] }], ['entity', { passages: [T] }],
        ['entity', { candidates: [T] }], ['entity', { part: { text: T } }], ['graph', { hops: [{ shown: [{ participants: [T] }] }] }],
        ['graph', { written_as_one_with: [T] }], ['read', { passages: [T] }], ['read', { part: { text: T } }], ['search', { rows: [T] }],
        ['record_search', { records: [T] }], ['private', { lines: { rows: { their_first_lines: [T] } } }],
        ['private', { lines: { rows: { first_cells_taken: [T] } } }], ['private', { rows: [{ label: T }], lines: { rows: { taken: 1 } } }],
        ['private', { rows: [{ label: T }], lines: { left: { taken: 1 } } }], ['private', { lines: { rows: { units_stated_twice: [{ unit: T }] } } }],
    ];
    for (const [name, reply] of held) {
        const { read, data } = readOf(name, reply);
        assert.deepEqual([read, tagsOf(data)], [true, [T]], `${name} ${JSON.stringify(reply)}`);
    }
    const echoes: Array<[string, Record<string, unknown>]> = [
        ['records', { type: T, rows: [] }], ['entity', { tag: T, found: true }], ['graph', { start: T, hops: [{ shown: [{ via: [T], participants: [] }] }] }],
        ['read', { document: T, passages: [] }], ['private', { rows: [{ label: T }], public: true }],
        ['private', { rows: [{ label: T }], lines: { right: { taken: 1 } } }],
    ];
    for (const [name, reply] of echoes) assert.deepEqual(tagsOf(readOf(name, reply).data), [], `${name} ${JSON.stringify(reply)}`);
});

/**
 * Runs of the agent that make every kind of step a prompt holds: tools to the last step, an answer before any read sent back, steps left
 * out past the bound, a partial answer sent back with its reads named, no step of the shape asked, a step with no reply, an unknown tool,
 * calls held back and an answer's faults.
 */
async function promptRuns(): Promise<Completed[][]> {
    const long = 'x'.repeat(30_000);
    const runs: Array<[Scripted, ReturnType<typeof tools>]> = [
        [scripted((_call, n) => (n <= AGENT_MOST_STEPS - 1 ? toolCall('records', { type: 'payment', where: { participant: PERSON }, cursor: `c${n}` }) : answer(`${PERSON} paid ${AMOUNT}.`, [REC_0]))), tools()],
        [scripted((_call, n) => (n <= 2 ? answer(`${PERSON} paid ${AMOUNT}.`, [1]) : beyond(KNOWN))), tools()],
        [scripted((_call, n) => (n <= 5 ? recordsCall : n === 6 ? answer('The depot opens in spring.') : beyond(KNOWN))), tools(() => ({ rows: [{ statement: long }] }))],
        [scripted((_call, n) => (n === 1 ? recordsCall : n === 4 ? nextPage : answer(`${PERSON} paid ${AMOUNT}.`, [REC_1]))), tools(paged)],
        [scripted((_call, n) => (n === 1 ? UNUSABLE : n === 2 ? new MaskerRefused('model_unavailable', 1) : n === 3 ? { kind: 'unknown_tool', tool: 'nowhere' }
            : n <= 5 ? recordsCall : beyond(KNOWN))), tools()],
        [kindsRun(), tools()],
    ];
    for (const [model, used] of runs) await runAgent(input({ model, tools: used }));
    return runs.map(([model]) => model.calls);
}

// @lesson -- the steps' prompts rebuilt whole at every step, as one text: the provider's cache is read back only where a call ends a prefix
// at a breakpoint an earlier call wrote, and a prompt of one message has one, at its end, which the next step never repeats. The agent reads
// nothing back, and every step pays its whole prompt as a cache write.
test('@lesson each prefix a step\'s prompt ends at a break is the next step\'s prefix at the same break, run by run: the rules\', the first context\'s, the steps\' opening line\'s and every step\'s but the newest; the last step repeats the first two, the first to leave a step out the first three', async () => {
    const runs = await promptRuns();
    const [calls] = runs;
    assert.equal(calls!.length, AGENT_MOST_STEPS);
    const fewer = { last: 0, leaves: 0 };
    runs.forEach((run, r) => {
        for (let k = 0; k + 1 < run.length; k += 1) {
            const [now, next] = [run[k]!, run[k + 1]!];
            const last = next.prompt.includes('This is your last step');
            const leaves = !now.prompt.includes('left out here') && next.prompt.includes('left out here');
            fewer.last += Number(last);
            fewer.leaves += Number(leaves);
            const repeated = last ? 2 : leaves ? 3 : now.cacheBreaks.length;
            now.cacheBreaks.forEach((at, nth) => {
                const same = next.prompt.slice(0, at) === now.prompt.slice(0, at);
                const where = `run ${r + 1}, step ${k + 2} against step ${k + 1}, at ${at}`;
                if (nth >= repeated) return assert.ok(!same, `${where}: a prefix the next step does not repeat`);
                assert.ok(next.cacheBreaks.includes(at) && same, `${where}: the same prefix, and a break at its end`);
            });
        }
    });
    assert.deepEqual(fewer, { last: 2, leaves: 1 }, 'steps into the last, and one into the first to leave a step out');
    assert.deepEqual(calls!.map((call) => call.cacheBreaks.length), [3, 3, 4, 5, 6, 7, 8, 9, 10, 2], 'one more break a step from the third, two on the last');
    const rules = calls![0]!.prompt.slice(0, calls![0]!.cacheBreaks[0]);
    assert.ok(rules.endsWith('\n\n') && !rules.includes('The question:') && !rules.includes(CONTEXT.question), 'the rules\' prefix holds nothing of the question');
    assert.ok(calls![0]!.prompt.slice(0, calls![0]!.cacheBreaks[2]).endsWith('The steps so far:\n'));
    for (const call of calls!.slice(1, -1)) {
        assert.ok(call.cacheBreaks.every((at) => at <= call.prompt.lastIndexOf('\nStep ') + 1), 'no break past the newest step\'s first character');
    }
});

test('a step that leaves an earlier step out breaks at the rules\', the first context\'s and the steps\' opening line\'s alone: every step after the one left out moved', async () => {
    const [, , left] = await promptRuns();
    const sixth = left![5]!;
    assert.match(sixth.prompt, /\(3 earlier steps are left out here, the oldest first\)/u);
    assert.equal(sixth.cacheBreaks.length, 3);
    assert.ok(sixth.prompt.slice(0, sixth.cacheBreaks.at(-1)).endsWith('The steps so far:\n'));
});

// @lesson -- a break inside a run of line ends: the provider reads each part's tokens apart, and `}\n` then `\n` is one token more than `}\n\n`
// in one text, so the model reads another prompt than the one text at nearly every later step.
test('@lesson every break of every step ends a line, and the part after it starts with no white space: none inside a run of line ends', async () => {
    const all = (await promptRuns()).flat();
    assert.ok(all.length > 20 && all.some((call) => call.prompt.includes('It was sent back:')) && all.some((call) => call.prompt.includes('left out here')));
    for (const call of all) {
        assert.ok(call.cacheBreaks.length >= 2, 'the rules\' and the first context\'s, on every step');
        for (const at of call.cacheBreaks) assert.ok(call.prompt[at - 1] === '\n' && !/\s/u.test(call.prompt[at]!), `a break at ${at}: ${JSON.stringify(call.prompt.slice(at - 3, at + 3))}`);
    }
});

// @lesson -- red with a rule the prompts tell the model left out of their digest (prompts.ts, PROMPT_DIGEST): a line names the prompt its
// step was asked under by a digest that stays where the words of that rule moved, the note on what a direct answer leaves and the words
// before the question's amounts among them.
test('@lesson the prompts\' digest is these bytes: every rule they tell the model, the note on what a direct answer leaves and the words before the question\'s amounts among them', () => {
    assert.equal(PROMPT_DIGEST, '307196176aee09a6');
});

// @lesson -- red with the classes read of the first context alone (agent.ts, stepsOf), with a line inside the reply that showed a tag, which
// stays where the reply it was tied to is left out, or with the release told as its steps are: a firm that two replies write in two ways is
// two to the model; a line names a tag that its prompt no longer shows; a name in clear stands beside the class's other tag.
test('@lesson each step is told once, past its steps and its notes, which of the tags that it shows are one thing: those of its first context and of the replies it still holds; one that a step left out alone showed is named no more; the release after them is told nothing', async () => {
    const [firm, again] = ['[ORGANIZATION_a1a1a1a1a1a1a1a1]', '[ORGANIZATION_b2b2b2b2b2b2b2b2]'];
    const idOf = (tag: string) => tag.slice(-17, -1);
    const asked: Array<readonly string[]> = [];
    const roots = new Map([[idOf(again!), idOf(firm!)], [idOf(PERSON), '0123456789abcdef']]);
    const classes = async (ids: readonly string[]) => { asked.push(ids); return roots; };
    const context = { ...CONTEXT, rows: [{ ...CONTEXT.rows[0]!, text: `${PERSON} paid ${firm} for the boathouse.` }] };
    const replies = [`${again} built it.`, 'x'.repeat(30_000), 'x'.repeat(30_000), 'x'.repeat(30_000)];
    let read = 0;
    const model = scripted((_call, n) => (n <= 4 ? toolCall('records', { type: 'payment', cursor: `c${n}` }) : { kind: 'values' }));
    const { release, asked: released } = releasing('released');
    await runAgent(input({ model, tools: tools(() => ({ rows: [{ statement: replies[read++] }] })), context, classes, values: true, release }));
    const line = `\n\n${ONE_THING_RULE}\n- ${firm}, ${again}\n\n`;
    assert.deepEqual(model.calls.map((call) => [call.prompt.includes(line), call.prompt.split(ONE_THING_RULE).length - 1]), [[false, 0], [true, 1], [true, 1], [true, 1], [false, 0]],
        'from the reply that shows the other tag to the step that leaves it out');
    assert.ok(model.calls[4]!.prompt.includes('left out here') && !model.calls[4]!.prompt.includes(again!), 'the fixture: its reply is left out');
    assert.ok(model.calls[1]!.prompt.indexOf(ONE_THING_RULE) > model.calls[1]!.prompt.indexOf(`${again} built it.`), 'past the steps');
    assert.deepEqual(asked.map((ids) => ids.includes(idOf(again!))), [false, true, true, true, false], 'asked of what each step shows');
    assert.ok(model.calls.every((call) => call.cacheBreaks.every((at) => at <= call.prompt.lastIndexOf('\nStep ') + 1 || !call.prompt.includes('\nStep '))), 'no break past it');
    assert.ok(released[0]!.prompt.includes(firm!) && !released[0]!.prompt.includes(ONE_THING_RULE), 'the release: nothing');
    // Wherever the prompt shows the two, its context, a step's line or a note; at a release nothing, whatever classes it is handed.
    const says = (over: Partial<Parameters<typeof agentPrompt>[0]>) => agentPrompt({ context: firm!, steps: [], whole: true, notes: [], last: false, classes: roots, ...over }).prompt.includes(line);
    assert.deepEqual([says({}), says({ context: `${firm} ${again}` }), says({ steps: [again!] }), says({ notes: [again!] }), says({ steps: [again!], released: true })], [false, true, true, true, false]);
    // The control: a request that says no classes, whose prompts hold not a byte of it.
    const untold = scripted(() => recordsCall);
    await runAgent(input({ model: untold, tools: tools(() => ({ rows: [{ statement: `${again} built it, ${again!.replace('ORGANIZATION', 'PERSON')} too.` }] })), context }));
    assert.ok(untold.calls.every((call) => !call.prompt.includes(ONE_THING_RULE)));
});

/** Each run's prompts, as their bytes' hash: what the model reads at every step, whatever the breaks. */
const PROMPTS_READ = [
    '53a88d25accde808651c3a54b8f432e80d374383d0a5b79fceea01916c696daa',
    '61fae1a043ed789f260fcb7b6cfb1058138061f1bf3ab0d9e0530592a9b4141a',
    'f59d06f9ac6a9283382d336506bc99537cdc1d4d339e3f8d87071dccfdc7031b',
    '62aca1957aca1ace3b267a237b98b5aaa79b8a9774dad702c9f285d249be6214',
    'fa3c3f181e89b3a8b885570b39a7aedceeeeca6d1c225cb3f61999c55ee9563a',
    'b4114de8b320fcab6354bf2d41d316a71adb45c579b7624a860104cd1922e266',
];

// @lesson -- the prompt rebuilt to say where its breaks fall: one byte moved changes what the model reads at every step, and only the
// prompts' own bytes show it.
test('@lesson the steps\' prompts are these bytes, run by run: tools to the last step, notes sent back, steps left out, no step of the shape asked, no reply, an unknown tool, calls held back, an answer\'s faults', async () => {
    const read = (await promptRuns()).map((calls) => createHash('sha256').update(JSON.stringify(calls.map((call) => call.prompt))).digest('hex'));
    assert.deepEqual(read, PROMPTS_READ);
});

/** A release that ends the agent: what serve.ts's releaseAt answers, the prompts it was asked with, and the steps the agent counted. */
function releasing(answer: 'released' | 'none') {
    const asked: Array<{ readonly prompt: string; readonly steps: number; readonly amountsAt?: number }> = [];
    const served = { member: { want: 'reason', reasoned: true, steps: 0, marksUnused: 0, released: { tags: [], restsOn: [], partialReads: [], unitsStatedTwice: [], handles: [] } },
        counts: { chat: 0, vectors: 0, masker: 0, steps: 0, toolCalls: 0 } } as const;
    const release: Released = async (asks, _reads, steps) => {
        const { prompt, amountsAt } = asks();
        asked.push({ prompt, steps, ...(amountsAt === undefined ? {} : { amountsAt }) });
        return answer === 'released' ? served : null;
    };
    return { release, asked, served };
}

// @lesson -- red with the agent's step `answer_with_values` read as a tool's call, or the release taken for a step another may follow
// (agent.ts, runAgent): a tool runs after the model was shown the marked names, or a step after it reads what came of them.
test('@lesson a request that marks names offers answer_with_values at each step; asked, the agent\'s release is its last step, its prompt the last answer\'s with the names\' tags in place, no tool and no step after it whatever it came to', async () => {
    const model = scripted((call, n) => (n === 1 ? toolCall('records', { type: 'payment' }) : n === 2 ? { kind: 'values' } : toolCall('records', { type: 'payment' })));
    const agentTools = tools();
    const { release, asked, served } = releasing('released');
    const result = await runAgent(input({ model, tools: agentTools, values: true, release }));
    assert.equal(result.released, served, 'the release ends the agent');
    assert.deepEqual([model.calls.length, agentTools.calls.length, asked.length, asked[0]!.steps], [2, 1, 1, 3], 'no completion and no tool after it, its step counted');
    assert.ok(model.calls[0]!.prompt.includes('answer_with_values') && asked[0]!.prompt.includes('This is your last answer: the names the asker marked'), 'offered, then asked');
    assert.deepEqual(model.calls.map((call) => call.values), [true, true], 'each step\'s offer said to the masker, which holds its schema to it');
    assert.ok(asked[0]!.prompt.includes(PERSON), 'the names\' tags in place: the masker shows them');
    // The control: a request that marks none is offered nothing, and the action never offered ends the agent, no release asked.
    const unmarked = scripted(() => answer(`${PERSON} paid ${AMOUNT}.`, [1]));
    await runAgent(input({ model: unmarked, tools: tools(), release }));
    assert.ok(!unmarked.calls[0]!.prompt.includes('answer_with_values'));
    const offered = scripted(() => ({ kind: 'values' }));
    assert.deepEqual(await runAgent(input({ model: offered, tools: tools(), release })), noAnswer('no_usable_step', 1, 0), 'never offered: the agent ends');
    assert.equal(asked.length, 1, 'no release asked');
});

// @lesson -- red with the agent's last answer not saying where its thread, a direct answer's lines and its steps stand (agent.ts, runAgent's
// release, threadLength and directLength): a release, where its reader reads its thread masked alone, showing a name in a copy of it.
test('@lesson the agent\'s release says where its thread stands in its prompt, where the lines of a direct answer that left parts of it do, and where its steps do; none where it holds no thread', async () => {
    const thread = [{ role: 'turn' as const, text: `Did ${PERSON} pay?` }, { role: 'answer' as const, text: 'Yes.' }];
    const direct = { text: `The thread says: Did ${PERSON} pay?`, rows: [1], unanswered: ['how much he paid'] };
    for (const [context, parts] of [[{ ...CONTEXT, thread, direct }, 3], [{ ...CONTEXT, thread }, 2], [CONTEXT, 0]] as const) {
        const model = scripted(() => ({ kind: 'values' }));
        const seen: Array<readonly { readonly from: number; readonly to: number }[] | undefined> = [];
        const prompts: string[] = [];
        const release: Released = async (asks) => { const { prompt, maskedAt } = asks(); prompts.push(prompt); seen.push(maskedAt); return null; };
        await runAgent(input({ model, tools: tools(), values: true, release, context }));
        const read = (seen[0] ?? []).map((part) => prompts[0]!.slice(part.from, part.to));
        assert.equal(read.length, parts, `${parts} parts said`);
        if (parts > 0) assert.equal(read[0], threadLines(thread).slice(0, -1).join('\n'), 'its thread');
        if (parts > 2) assert.ok(read[1]!.startsWith('An answer the first search\'s rows give') && read[1]!.includes(direct.text) && read[1]!.endsWith(LEFT_NOTE), `the direct answer's lines: ${read[1]}`);
        if (parts > 0) assert.equal(read.at(-1), 'The steps so far:\n(none)', 'its steps, none before its last answer');
    }
});

// @lesson -- red with the first context handed to a release whole (agent.ts, runAgent; prompts.ts, contextText): beside the marked name in clear, the
// provider read which other tag of the memory is a writing of it.
test('@lesson a release\'s prompt holds none of the question\'s entities, whose summaries say which tags are other writings of a name it shows in clear; each step\'s prompt does, and of the rest they hold the same', async () => {
    const other = '[PERSON_9f8e7d6c5b4a3928]';
    const model = scripted(() => ({ kind: 'values' }));
    const { release, asked } = releasing('released');
    await runAgent(input({ model, tools: tools(), values: true, release, context: { ...CONTEXT, entities: [{ tag: PERSON, summary: { tag: PERSON, written_as_one_with: [{ tag: other, records: 1 }] }, set: null }] } }));
    const [step, last] = [model.calls[0]!.prompt.split('\n'), asked[0]!.prompt.split('\n')];
    const listed = ['The entities of the question, each tag with where the memory holds it:', `${PERSON}: {"tag":"${PERSON}","written_as_one_with":[{"tag":"${other}","records":1}]}`, ''];
    const at = step.indexOf(listed[0]!);
    assert.deepEqual(step.slice(at, at + 3), listed, 'the control: a step\'s lists them');
    assert.ok(!last.includes(listed[0]!) && !asked[0]!.prompt.includes(other), 'the release\'s none');
    const [from, to] = [step.indexOf(`The question: ${CONTEXT.question}`), step.indexOf('The tools, each called as {"tool": its name, "call": its keys as one JSON object written as a text, "answer": null}:')];
    assert.ok(from > 0 && to > at, 'the fixture: where the first context stands');
    assert.deepEqual(last.slice(last.indexOf(step[from]!), last.indexOf('The steps so far:')), [...step.slice(from, at), ...step.slice(at + 3, to)], 'all the rest of it');
});

// @lesson -- red with the steps handed to a release whole (agent.ts, stepsReleased; releasedSteps.ts): beside the name in clear the provider reads, in the
// reply to a step that asked who it is, which tag left in the prompt is another writing of it; red with a tag left in a step's own words passed by; red with a step that says nothing of that sort changed, or
// placed elsewhere than its line, or one of which nothing stays standing there; with what is left out of a call said by nothing, so that its reply's counts read as another call's; and with the prompt of a request that leaves no such tag, or whose names
// are not tied yet, composed otherwise than whole.
test('@lesson a release\'s prompt holds each step with nothing that ties a name it shows to a tag that it leaves, and the rest of it to the byte; where it leaves none, the whole', async () => {
    const other = '[PERSON_9f8e7d6c5b4a3928]', id = (tag: string) => tag.slice(tag.lastIndexOf('_') + 1, -1);
    const [asks, rows] = [toolCall('entity', { tag: PERSON }), toolCall('entity', { tag: PERSON, list: 'passages' })];
    const summary = { tag: PERSON, found: true, places: [{ document: DOC, passages: 1, records: 0 }], places_total: 1, roles: [], roles_total: 0, written_as_one_with: [{ tag: other, passages: 1, records: 0 }], note: 'TEST' };
    const passages = { tag: PERSON, list: 'passages', total: 2, returned: 2, complete: true, passages: [{ document: DOC, passage: 1, text: `${PERSON} paid.` }, { document: DOC, passage: 2, text: `${other} keeps the key.` }] };
    // Whom a tag that is left is: its summary, of which nothing stays, the number of its step passed by.
    const theirs = { ...summary, tag: other, written_as_one_with: [] };
    const steps = [recordsCall, asks, rows, answer(`${PERSON}, whom the memory also writes ${other}, paid.`, []), toolCall('read', { doc: DOC, page: 1 }), toolCall('entity', { tag: other })];
    const model = scripted((_call, n) => steps[n - 1] ?? { kind: 'values' });
    const composed: Array<{ readonly prompt: string; readonly written: ReadonlyArray<{ readonly at: number; readonly step: string }> }> = [];
    const release: Released = async (asked) => {
        const shown = (tags: readonly string[], identities: readonly string[]) => asked([{ tags, identities }]);
        composed.push(...[asked(), shown([PERSON], [id(PERSON), id(other)]), shown([PERSON], [id(PERSON)]), shown([PERSON, other], [id(PERSON), id(other)])].map(({ prompt, written = [] }) => ({ prompt, written })));
        return null;
    };
    await runAgent(input({ model, tools: tools((name, call) => (name !== 'entity' ? WHOLE_READ : call.tag === other ? theirs : call.list === undefined ? summary : passages)), values: true, release }));
    const [whole, tied, alone, both] = composed as [typeof composed[0], typeof composed[0], typeof composed[0], typeof composed[0]];
    assert.ok(alone === composed[2] && alone.prompt === whole.prompt && both.prompt === whole.prompt, 'none left: the whole');
    const said = ({ prompt }: typeof whole) => { const lines = prompt.split('\n'); return lines.slice(lines.indexOf('The steps so far:') + 1, lines.findIndex((line) => line.startsWith('This is your last answer')) - 1); };
    const reply = (value: unknown) => `Its reply: ${JSON.stringify(value)}`;
    const [read, back] = [reply(WHOLE_READ), said(whole).find((line) => line.startsWith('It was sent back: '))!];
    assert.deepEqual(said(whole), ['Step 1. Your call: ', read, 'Step 2. Your call: ', reply(summary), 'Step 3. Your call: ', reply(passages), 'Step 4. Your answer: ', back, 'Step 5. Your call: ', read, 'Step 6. Your call: ', reply(theirs)], 'the control');
    const { note, ...kept } = summary, whole_ = (value: unknown) => `Its reply, to the whole call: ${JSON.stringify(value)}`;
    assert.deepEqual(said(tied), ['Step 1. Your call: ', read, 'Step 2. Your call: ', reply({ ...kept, written_as_one_with: [], written_as_one_with_total: 1, note }),
        'Step 3. Your call, left out here.', whole_({ total: 2, returned: 2, complete: true, passages: passages.passages }), 'Step 4. Your words, left out here.', back, 'Step 5. Your call: ', read]);
    assert.deepEqual(tied.written.map(({ at }) => tied.prompt.slice(tied.prompt.lastIndexOf('\n', at - 1) + 1, at)), ['Step 1. Your call: ', 'Step 2. Your call: ', 'Step 5. Your call: '], 'each step its model wrote, that stays, at its place');
    assert.deepEqual(tied.written.map(({ step }) => step), [0, 1, 4].map((n) => whole.written[n]!.step));
    const [before, after] = [whole.prompt, tied.prompt].map((prompt) => [prompt.slice(0, prompt.indexOf('The steps so far:')), prompt.slice(prompt.indexOf('This is your last answer'))]);
    assert.deepEqual(after, before, 'what stands before the steps and past them');
    // Its other tag in a call alone, which the prompt holds sealed, at a place where nothing stands: a sum over both, which keeps its result.
    const ofBoth = { op: 'sum', rows: { where: { contains_any: [PERSON, other] }, value: 'Amount' } };
    const asked = scripted((_call, n) => (n === 1 ? toolCall('private', ofBoth) : { kind: 'values' })), sent: string[] = [];
    await runAgent(input({ model: asked, tools: tools(() => WHOLE_READ), values: true, release: async (prompts) => {
        sent.push(prompts().prompt, prompts([{ tags: [PERSON], identities: [id(PERSON), id(other)] }]).prompt);
        return null;
    } }));
    const inPart = { tool: 'private', op: 'sum', rows: { where: { contains_any: [PERSON, '...'] }, value: 'Amount' } };
    assert.deepEqual([sent[0]!.includes(other), ...sent.map((prompt) => said({ prompt, written: [] }))], [false, ['Step 1. Your call: ', read],
        [`Step 1. Your call, "..." where a part of it is left out: ${JSON.stringify(inPart)}`, whole_(WHOLE_READ)]], 'the call without it, the reply whole');
});

// @lesson -- red with the agent ending where its release ties no name, or offering it again (agent.ts, runAgent): the request answers no
// answer where its model could still answer, masked, or asks for the names twice.
test('@lesson where no marked name ties, the release answers none and the agent\'s next step is its last, asked as any and offering no release; its answer stands', async () => {
    const model = scripted((_call, n) => (n === 1 ? { kind: 'values' } : answer(`${PERSON} paid ${AMOUNT}.`, [1])));
    const { release, asked } = releasing('none');
    const result = await runAgent(input({ model, tools: tools(), values: true, release }));
    assert.equal(asked.length, 1);
    assert.ok(!model.calls[1]!.prompt.includes('answer_with_values') && model.calls[1]!.prompt.includes('This is your last step'), 'the last step, no release offered');
    assert.deepEqual(model.calls.map((call) => call.values), [true, undefined], 'said to the masker, then not');
    assert.deepEqual([result.released, result.stated, result.restsOn, result.steps], [undefined, true, [{ documentId: DOC, ordinal: 1 }], 2]);
});

/** A direct answer of the memory on the first search's row that leaves a part of its question, as serve.ts hands it to the agent. */
const LEAVING = Object.freeze({
    text: `${PERSON} paid for the boathouse.`, stated: true, from: 'memory' as const, complete: false, partialReads: [{ step: 0, tool: 'search', why: 'ranked' } as const],
    restsOn: [{ documentId: DOC, ordinal: 1 }], handles: [],
});
const LEFT = { text: LEAVING.text, rows: [1], unanswered: ['how much he paid'] };

// @lesson -- red with a direct answer that leaves parts of its question dropped by the agent that reads on for them (agent.ts, runAgent,
// `kept`): where the agent finds nothing more, the request ends with no answer though the direct answer held a part.
test('@lesson a direct answer that leaves parts of its question is the agent\'s from its first step, kept: where the agent ends with no answer of its own, or says the model does not know, it stands; where the agent answers from the memory, its own answer stands', async () => {
    const asked = (model: Scripted) => runAgent(input({ model, tools: tools(), context: { ...CONTEXT, direct: LEFT }, kept: LEAVING }));
    const none = await asked(scripted(() => UNUSABLE));
    assert.deepEqual([none.text, none.stated, none.restsOn, none.noAnswer, none.steps], [LEAVING.text, true, LEAVING.restsOn, undefined, AGENT_MOST_STEPS], 'no answer of its own');
    const unknown = await asked(scripted((_call, n) => (n <= 3 ? recordsCall : notKnown('I do not know how much.'))));
    assert.deepEqual([unknown.text, unknown.stated, unknown.noAnswer], [LEAVING.text, true, undefined], 'the model not knowing');
    const found = await asked(scripted((_call, n) => (n <= 3 ? recordsCall : answer(`${PERSON} paid ${AMOUNT} for the boathouse.`, [1, REC_0]))));
    assert.deepEqual([found.text, found.stated, found.restsOn], [`${PERSON} paid ${AMOUNT} for the boathouse.`, true, [{ documentId: DOC, ordinal: 1 }, { spaceId: 'space-a', recordId: 'rec-0' }]], 'its own');
    // The control: no direct answer kept, no answer.
    assert.deepEqual(await runAgent(input({ model: scripted(() => UNUSABLE), tools: tools() })), noAnswer('no_usable_step', AGENT_MOST_STEPS, 0));
});

// @lesson -- red with a document of no day written with another's (prompts.ts, contextText, contextDay): the agent read a day no row states.
test('@lesson the first context writes a document of no day as having none, a day its row states bare and a receipt marked as one', () => {
    const one = CONTEXT.documents[0]!;
    const lines = (day: string | null) => contextText({ ...CONTEXT, documents: [{ ...one, day }] }).split('\n').filter((l) => l.startsWith(one.documentId));
    assert.deepEqual([lines(null), lines(contextDay('2024-03-15', null)), lines(contextDay(null, '2026-12-11'))].map((l) => l[0]!.split(' | ')[4]),
        ['(no day)', '2024-03-15', 'received 2026-12-11']);
});

// @lesson -- red with the direct answer left out of the agent's first context (prompts.ts, contextText): the agent reads the whole question
// again, blind to what the rows already gave and to what they leave.
test('@lesson the agent\'s first context holds the direct answer that leaves parts of its question, the rows it rests on and each part it leaves, and asks the memory read for them and the whole question answered; with none, the context is as any', () => {
    const text = contextText({ ...CONTEXT, direct: { text: LEAVING.text, rows: [1, 3], unanswered: ['how much he paid', 'when'] } });
    assert.ok(text.includes(`An answer the first search's rows give, resting on rows 1, 3: ${LEAVING.text}`), text);
    assert.ok(text.includes(`What it does not give: how much he paid; when. ${LEFT_NOTE}`), text);
    assert.ok(text.indexOf('What it does not give') > text.indexOf('The first search, its rows numbered:'), 'after the first search');
    assert.equal(contextText(CONTEXT).includes('What it does not give'), false, 'the control');
});

// @lesson -- red with the amounts' place left on no step, before a break or a step, or written by the core (agent.ts, runAgent; prompts.ts,
// agentPrompt): the model reads no row's amount equal to the question's, or what the masker writes there moves the cache's breaks.
test('@lesson where the question writes an amount, every step leaves the amounts\' place, its last and its release\'s too, past every break and step, after QUESTION_AMOUNTS_HEAD, the core writing nothing there; a question of no amount leaves none', async () => {
    const context = { ...CONTEXT, question: `Who paid ${AMOUNT_ASKED} for the boathouse?` };
    const model = scripted((_call, n) => (n < 3 ? recordsCall : n === 3 ? { kind: 'values' } : answer(`${PERSON} paid ${AMOUNT}.`, [1])));
    const { release, asked } = releasing('none');
    await runAgent(input({ model, tools: tools(), context, values: true, release }));
    assert.equal(model.calls.length, 4);
    const placed = (composed: string, at: number | undefined) => at !== undefined && composed.slice(0, at).endsWith(`\n${QUESTION_AMOUNTS_HEAD}`) && composed.slice(at).startsWith('\n\n');
    for (const call of model.calls) {
        assert.ok(placed(call.composed, call.amountsAt), 'its place after the head, nothing of the core\'s there');
        assert.ok((call.written ?? []).every(({ at }) => at < call.amountsAt!) && call.cacheBreaks.every((b) => b < call.prompt.indexOf(AMOUNTS_PLACED)), 'past every step and break');
        assert.ok(call.prompt.includes(`${QUESTION_AMOUNTS_HEAD}${AMOUNTS_PLACED}\n`), 'the model reads what the masker wrote there');
    }
    assert.ok(asked.length === 1 && placed(asked[0]!.prompt, asked[0]!.amountsAt), 'the release\'s prompt too');
    // The control: a question of no amount leaves none.
    const plain = scripted(() => answer(`${PERSON} paid ${AMOUNT}.`, [1]));
    await runAgent(input({ model: plain, tools: tools() }));
    assert.ok(plain.calls.every((call) => call.amountsAt === undefined && !call.prompt.includes(QUESTION_AMOUNTS_HEAD)), 'none');
});

// @lesson -- red with a tag the masker wrote for words of the model's that the sources hold read as the model's (agent.ts, runAgent,
// `sourced`): an answer the rows hold up is sent back for a tag the agent was never shown, then ends with none.
// @lesson -- red with the check of an answer's forms ending it under the cause of an answer of the memory resting on nothing shown (agent.ts,
// runAgent): a client cannot tell which check ended it.
test('@lesson an answer of the memory whose text holds a tag no text the agent was shown holds, which the masker wrote for the model\'s words the sources hold, is taken; the same tag the model\'s own goes back once and then ends the agent, unheld_forms, the one check that ended it', async () => {
    const unshown = '[LOCATION_0a1b2c3d4e5f6a7b]';
    const text = `${PERSON} paid ${AMOUNT} in ${unshown}.`;
    const taken = await runAgent(input({ model: scripted((_call, n) => (n === 1 ? recordsCall : answer(text, [REC_0], NO_FAULTS, [unshown]))), tools: tools() }));
    assert.deepEqual([taken.text, taken.stated, taken.noAnswer, taken.steps], [text, true, undefined, 2], 'the sources\' answer');
    const model = scripted((_call, n) => (n === 1 ? recordsCall : answer(text, [REC_0])));
    const ended = await runAgent(input({ model, tools: tools() }));
    assert.deepEqual(ended, noAnswer('unheld_forms', 3, 1));
    assert.match(model.calls[2]!.prompt, /It was sent back: Your answer writes \[LOCATION_0a1b2c3d4e5f6a7b\], which no text you were shown holds/u, 'sent back once');
    assert.equal(ended.text, NO_ANSWER_TEXTS.unheld_forms);
});

// @lesson -- red with the agent's tool names declared again in a module of the core: two lists to keep alike, the wire's and its own.
test('@lesson the agent\'s tool names are declared once, by the wire: no module of the core writes their list again', () => {
    const listed = AGENT_TOOL_NAMES.map((name) => `'${name}'`).join(', ');
    const root = new URL('../', import.meta.url);
    const modules = (readdirSync(root, { recursive: true }) as string[]).filter((path) => path.endsWith('.ts') && !path.endsWith('.test.ts'));
    assert.ok(modules.length > 100, 'the control: the core\'s modules read');
    assert.deepEqual(modules.filter((path) => readFileSync(new URL(path, root), 'utf8').includes(listed)), []);
});
