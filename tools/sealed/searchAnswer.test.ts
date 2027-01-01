// The sealed search's answer and its reason (services/core/src/http/searchRoute.ts, services/core/src/answer/) on the real path: a page
// ingested and committed by the worker; a question sealed by the client asking rows, an answer or its reason, masked by the masker's real
// server; its rows found; then the direct answer, or the agent, each step a completion of the masker's real server, whose chat model is a
// double scripted per call, and what the model wrote masked as the request's source before the core reads it. What each kind of request
// calls of each kind and reads, the agent's search's order and the bytes its vectors receive, whatever the values' lengths under its
// source's tags, the scope its tools read, the answer's bucket, the deadline, the asker read nowhere, and the reply. Invented names only.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { envelopeProof, generateReplyKey, openReply, type KeyHeld } from '../../packages/client/src/index.ts';
import { shownText, type TagValue } from '../../packages/client/src/rendering.ts';
import { AGENT_STEP_MS, ANSWER_REQUEST_MS, familyExits, type AnswerFrom, type CompletionAnswer, type CompletionRequest } from '../../packages/masker-wire/src/index.ts';
import { spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { AGENT_MOST_STEPS } from '../../packages/masker-wire/src/index.ts';
import { REPLY_MARGIN_MS, UNSUPPORTED_NOTE } from '../../services/core/src/answer/agent.ts';
import { ANSWER_CALL_MS } from '../../services/core/src/answer/direct.ts';
import { ONE_THING_RULE, PROMPT_DIGEST } from '../../services/core/src/answer/prompts.ts';
import { CREDENTIAL_LIMITS } from '../../services/core/src/http/credentialLimits.ts';
import { AFTER_THE_MASKER_MS } from '../../services/core/src/http/sealedRead.ts';
import { REQUEST_DEADLINE_MS } from '../../services/core/src/http/server.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { insertEpochWrap } from '../../services/core/src/repositories/enclaveWraps.ts';
import { searchWorld } from '../../services/core/src/repositories/testing/searchWorld.ts';
import { openFamilyDictionary, sealFamilyDictionary, systemRandom, type Random } from '../../services/masker/src/codec/gbc1.ts';
import { nameKey } from '../../services/masker/src/identity/names.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { forgetTagKeys } from '../../services/masker/src/tags/keys.ts';
import { EMBEDDING_DIMENSIONS } from '../../services/core/src/schema/columns.ts';
import { vectorOf } from '../../services/core/src/embedding/testing/transport.ts';
import { dictionariesOf, writesOf } from './testing/otherValues.ts';
import { asOneClass } from './testing/toolRows.ts';
import { PROJECT, SEARCH_TARGET, SPACE, newMemoryId, sealedWorld, type SealedWorld } from './testing/world.ts';
import { answerWritten, callWritten, directWritten } from '../../packages/masker-wire/src/testing/steps.ts';

/** What a reply asked in clear says where no level forbids a family: each family on request, masked until the clear is rendered. */
const CLEAR_RENDERED = Object.freeze({ requested: 'app_encrypted.v1', effective: 'app_encrypted.v1', families: familyExits({ forbidden: [], key: null, app: null, host: null }) });

const WAITS = { timeout: 120_000 };
const PERSON_NAME = 'Wendeline Okkerby';
const PAGE = (fee: string) => `${PERSON_NAME} paid the harbour fee of ${fee} to Brackwater Moorings on 3 March 2025.`;
const QUESTION = `What did ${PERSON_NAME} pay to Brackwater Moorings?`;
const ner = () => nerDouble({ names: [{ surface: PERSON_NAME, category: 'person' }, { surface: 'Brackwater Moorings', category: 'organization' }] });

type Session = { readonly bearer: string; readonly key: KeyHeld };
type Result = { data: Array<Record<string, unknown>>; partial: boolean; presentation: Record<string, unknown>; answer?: Record<string, unknown> };

/** A question sealed for the masker with a new reply key, posted with its proof: the answer, and the reply opened where it is one. */
async function asked(world: SealedWorld, session: Session, payload: Record<string, unknown>, over: { readonly consent?: { mode: 'masked' | 'clear' } } = {}) {
    const replyKey = await generateReplyKey();
    const envelope = await world.seal(session.bearer, payload, {
        operation: 'search', idempotencyKey: undefined, replyKey: replyKey.publicJwk as never, ...(over.consent === undefined ? {} : { consent: over.consent }),
    });
    const proof = await envelopeProof(session.key, envelope, { origin: ORIGIN, target: SEARCH_TARGET });
    const answer = await world.post({ bearer: session.bearer, envelope, proof, target: SEARCH_TARGET, idempotencyKey: null });
    if (answer.status !== 200) return { answer, result: null };
    const reply = await openReply(JSON.stringify(answer.body), { replyKey, operationId: 'search', proof, rendering: { signingKey: world.signingKey } });
    assert.ok(reply.ok, JSON.stringify(reply));
    return { answer, result: JSON.parse(new TextDecoder().decode(reply.plaintext)) as Result };
}

/** A world with the page ingested and its version's three stages committed, and its stored passage's text and tags. */
async function withThePage(t: TestContext, options: Parameters<typeof sealedWorld>[1] = {}, fee = '1,200 EUR') {
    const world = await sealedWorld(t, { ner: ner(), ...options });
    const session = await world.signIn();
    assert.equal((await world.ingest(session, PAGE(fee))).status, 202);
    const worker = await world.worker(t);
    await worker.ended(3);
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    const [passage] = await world.h.scratch.sql<Array<{ document_id: string; ordinal: number; text: string }>>`SELECT document_id, ordinal, text FROM core.passages`;
    const tag = (kind: string) => new RegExp(`\\[${kind}_[0-9a-f]{16}(?:_[0-9]+)?\\]`, 'u').exec(passage!.text)![0];
    return { world, session, worker, passage: passage!, person: tag('PERSON'), amount: tag('AMOUNT') };
}

/** The chat model's script: the direct answer's call answered `direct`, the agent's steps by `steps` in order, the last again past them. */
function scripted(world: SealedWorld, plan: { readonly direct?: unknown; readonly steps?: readonly unknown[] }) {
    let step = 0;
    world.model.script = (attempt) => {
        if (attempt.purpose === 'answer') return plan.direct === undefined ? undefined : { text: JSON.stringify(plan.direct) };
        const steps = plan.steps ?? [];
        const next = steps[Math.min(step++, steps.length - 1)];
        return next === undefined ? undefined : { text: JSON.stringify(next) };
    };
}

const answerStep = (text: string, rows: unknown[] = [1], from: AnswerFrom = 'memory') => answerWritten(text, rows, from);
const lineOf = (world: SealedWorld) => world.answers.at(-1)?.outcome;
/** The statements the server's log holds since its last clear, the driver's reads of the types aside. */
const statements = (world: SealedWorld) => world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text));
/** No form of a tag or a handle written REDACTED: what an answer's masking hands on with a text that writes only what its source shows. */
const NO_FAULTS = Object.freeze({ handles: [], tags: [], forms: 0 });
/** A completion's reads of its source (storeReads.ts): the statements of the texts of rows no read read, and of the writes they name. */
const sourceReads = (sent: readonly string[]) => [sent.filter((text) => /"shown_passages"/u.test(text)).length, sent.filter((text) => /"witness"/u.test(text)).length];

test('@lesson a search for rows never calls the chat model -- the trigger is the answer\'s alone --: one vector, one masking, no completion, no answer in the reply', WAITS, async (t) => {
    const { world, session } = await withThePage(t);
    const embedded = world.embedded.length;
    const { answer, result } = await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'rows' });
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    assert.deepEqual([world.model.attempts.length, world.calls.completion], [0, 0], 'the chat double received nothing, the masker no completion');
    assert.equal(world.embedded.length - embedded, 1, 'the question\'s vector alone');
    assert.deepEqual(Object.keys(result!).sort(), ['data', 'partial', 'presentation']);
    assert.deepEqual(lineOf(world), { rows: result!.data.length, spaces: 1 }, 'its outcome as a search for rows had it');
});

test('@lesson an answer the rows state: the direct answer alone, one completion -- two model calls, the vector and the answer, and two masker calls, the question\'s and the completion --, no statement past the search for rows, the rows it rests on by their numbers', WAITS, async (t) => {
    const { world, session, passage, person, amount } = await withThePage(t);
    scripted(world, { direct: directWritten(`${person} paid ${amount}.`, [1]) });
    // A search for rows first, which reads the reader's view the requests after it keep: the two counted after it read alike.
    assert.equal((await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'rows' })).answer.status, 200);
    world.h.log.clear();
    assert.equal((await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'rows' })).answer.status, 200);
    const rows = statements(world).length;
    world.h.log.clear();
    const steps: CompletionAnswer['step'][] = [];
    world.hooks.onCompletion = (_request, answered) => { steps.push(answered.step); };
    const { answer, result } = await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'answer' });
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    assert.deepEqual(world.model.attempts.map((a) => a.purpose), ['answer']);
    assert.deepEqual(steps, [{ kind: 'answer', text: `${person} paid ${amount}.`, rows: [1], from: 'memory', faults: NO_FAULTS, unanswered: [] }], 'the step the masker handed the core');
    // The search's one statement reads the rows' source with them: the completion reads nothing more.
    assert.equal(statements(world).length, rows, 'the statements of the search for rows');
    assert.deepEqual(result!.answer, {
        want: 'answer', text: `${person} paid ${amount}.`, stated: true, from: 'memory', complete: false, partialReads: [{ step: 0, tool: 'search', why: 'ranked' }],
        reasoned: false, steps: 0, restsOn: [{ documentId: passage.document_id, ordinal: passage.ordinal }], handles: [],
    }, 'the direct answer rests on the first search alone: never complete');
    assert.deepEqual(Object.keys(result!).sort(), ['answer', 'data', 'partial', 'presentation']);
    assert.deepEqual(lineOf(world), { rows: result!.data.length, spaces: 1, want: 'answer', modelCalls: 2, steps: 0, toolCalls: 0, handles: 0, maskerCalls: 2, prompt: PROMPT_DIGEST });
});

// @lesson -- red with a direct answer that leaves parts of its question ending its request (services/core/src/answer/serve.ts): the parts it
// leaves never read; or with the agent blind to it (prompts.ts, contextText; agent.ts, `kept`): it reads the whole question again, and where
// it finds nothing more the request ends with no answer though the direct answer held a part.
test('@lesson a direct answer of the memory that leaves parts of its question goes on to the agent, masked, its first context the direct answer and each part it leaves: where the agent finds the rest, its answer; where it finds nothing more, the direct answer stands; each step one masker call and one model call', WAITS, async (t) => {
    const { world, session, passage, person, amount } = await withThePage(t);
    const read = callWritten('records', { type: 'table_line' });
    scripted(world, { direct: directWritten(`${person} paid.`, [1], 'memory', ['how much', 'to whom']), steps: [read, answerStep(`${person} paid ${amount}.`)] });
    const found = await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'answer' });
    assert.equal(found.answer.status, 200, JSON.stringify(found.answer.body));
    const first = world.model.attempts.find((a) => a.purpose === 'reason')!.prompt;
    assert.ok(first.includes(`An answer the first search's rows give, resting on rows 1: ${person} paid.`) && first.includes('What it does not give: how much; to whom.'), first);
    assert.deepEqual([found.result!.answer!.text, found.result!.answer!.stated, found.result!.answer!.reasoned, found.result!.answer!.steps], [`${person} paid ${amount}.`, true, true, 3], 'the rest found');
    assert.deepEqual(lineOf(world), { rows: found.result!.data.length, spaces: 1, want: 'answer', modelCalls: 5, steps: 3, toolCalls: 1, handles: 0, maskerCalls: 5, prompt: PROMPT_DIGEST });
    // Nothing more found: three reads, then the model does not know; the direct answer stands, the agent's steps counted.
    scripted(world, { direct: directWritten(`${person} paid.`, [1], 'memory', ['how much']), steps: [read, read, read, answerStep('I do not know how much.', [], 'unknown')] });
    const stood = await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'answer' });
    assert.deepEqual([stood.result!.answer!.text, stood.result!.answer!.stated, stood.result!.answer!.from, stood.result!.answer!.restsOn, stood.result!.answer!.steps],
        [`${person} paid.`, true, 'memory', [{ documentId: passage.document_id, ordinal: passage.ordinal }], 4], 'the direct answer stands');
});

test('@lesson an answer the rows do not state passes to the agent on the same rows: reasoned, each of its steps a completion past the answer\'s, one masker call and one model call each', WAITS, async (t) => {
    const { world, session, person, amount } = await withThePage(t);
    scripted(world, { direct: directWritten('not stated', [], 'knowledge'), steps: [callWritten('records', { type: 'event' }), answerStep(`${person} paid ${amount}.`, [1])] });
    const completions = world.calls.completion;
    const { answer, result } = await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'answer' });
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    const [direct, first] = world.model.attempts;
    // The agent's answer rests on a row of the first search alone: partial, it goes back once, and given again it is taken.
    assert.deepEqual(world.model.attempts.map((a) => a.purpose), ['answer', 'reason', 'reason', 'reason']);
    assert.equal(world.calls.completion - completions, 4, 'the direct answer\'s and the agent\'s three steps');
    // The same rows, numbered the same, in both prompts.
    const rowsOf = (prompt: string) => prompt.split('\n').filter((line) => /^\[\d+\] document /u.test(line));
    assert.ok(rowsOf(direct!.prompt).length > 0);
    assert.deepEqual(rowsOf(first!.prompt), rowsOf(direct!.prompt));
    assert.deepEqual([result!.answer!.reasoned, result!.answer!.steps, result!.answer!.stated, result!.answer!.complete, result!.answer!.partialReads],
        [true, 3, true, false, [{ step: 0, tool: 'search', why: 'ranked' }]]);
    assert.deepEqual(lineOf(world), { rows: result!.data.length, spaces: 1, want: 'answer', modelCalls: 5, steps: 3, toolCalls: 1, handles: 0, maskerCalls: 5, prompt: PROMPT_DIGEST });
});

test('@lesson a reason: the agent from its first step, the rows its first search; the vector\'s call and one a step, the asker read nowhere', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    await searchWorld(world.h.scratch).member(PROJECT, SPACE, 'TEST-asker-quillon');
    const session = await world.signIn('TEST-asker-quillon');
    assert.equal((await world.ingest(session, PAGE('1,200 EUR'))).status, 202);
    await (await world.worker(t)).ended(3);
    const known = 'The memory does not hold it; a harbour fee is due each spring.';
    scripted(world, { steps: [callWritten('entity', { tag: '[PERSON_0000000000000000]' }), answerStep(known, [], 'knowledge')] });
    const completions: CompletionRequest[] = [];
    world.hooks.onCompletion = (request) => { completions.push(request); };
    const { answer, result } = await asked(world, session, { question: 'Where is my harbour fee?', spaces: [SPACE], want: 'reason' });
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    assert.deepEqual(world.model.attempts.map((a) => a.purpose), Array.from({ length: AGENT_MOST_STEPS }, () => 'reason'));
    // An answer beyond the memory after one read goes back at every step but the last, which takes it: the bound's steps.
    assert.deepEqual([result!.answer!.want, result!.answer!.stated, result!.answer!.text, result!.answer!.steps], ['reason', false, known, AGENT_MOST_STEPS]);
    assert.ok(world.model.attempts.every((a) => !a.prompt.includes('quillon')), 'the asker read nowhere');
    assert.ok(completions.length === AGENT_MOST_STEPS && !JSON.stringify(completions).includes('quillon'), 'nor in what the core sends the masker');
    assert.match(world.model.attempts[0]!.prompt, /The question: Where is my harbour fee\?/u, '"my" as written');
    assert.deepEqual(lineOf(world), {
        rows: result!.data.length, spaces: 1, want: 'reason', modelCalls: 1 + AGENT_MOST_STEPS, steps: AGENT_MOST_STEPS, toolCalls: 1, handles: 0, maskerCalls: 1 + AGENT_MOST_STEPS,
        prompt: PROMPT_DIGEST,
    });
});

test('@lesson the outcome counts the provider\'s calls: a step whose reply was no JSON, asked once more by the masker\'s model port, counts two model calls and one masker call', WAITS, async (t) => {
    const { world, session, person, amount } = await withThePage(t);
    let n = 0;
    world.model.script = (attempt) => {
        if (attempt.purpose !== 'reason') return undefined;
        n += 1;
        return { text: n === 1 ? 'The answer follows, once the rows are read.' : JSON.stringify(answerStep(`${person} paid ${amount}.`)) };
    };
    const asks: number[] = [];
    world.hooks.onCompletion = (_request, answered) => { asks.push(answered.asks); };
    const { answer, result } = await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'reason' });
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    // The answer before any read goes back once: two steps, the first its model asked twice.
    assert.deepEqual([world.model.attempts.length, result!.answer!.steps, result!.answer!.stated], [3, 2, true], 'two steps, the first its model asked twice');
    assert.deepEqual(asks, [2, 1], 'the requests the masker counted of each completion');
    assert.deepEqual(lineOf(world), { rows: result!.data.length, spaces: 1, want: 'reason', modelCalls: 4, steps: 2, toolCalls: 0, handles: 0, maskerCalls: 3, prompt: PROMPT_DIGEST });
});

test('@lesson a step its model declines ends the agent with no answer and its cause, the reply 200, the rows found kept and the outcome naming the refusal; a failure another try may pass stays the 503 it is', WAITS, async (t) => {
    const { world, session } = await withThePage(t);
    const answering = async (failing: unknown) => {
        let n = 0;
        world.model.script = (attempt) => {
            if (attempt.purpose === 'answer') return { text: JSON.stringify(directWritten('not stated', [], 'knowledge')) };
            n += 1;
            return n === 1 ? { text: JSON.stringify(callWritten('records', { type: 'event' })) } : failing as never;
        };
        return asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'answer' });
    };
    for (const declined of [{ declined: 'TEST this step is declined' }, { refuse: 'TEST a request refused' }]) {
        const { answer, result } = await answering(declined);
        assert.equal(answer.status, 200, JSON.stringify(answer.body));
        assert.ok(result!.data.length > 0, 'the rows found');
        assert.deepEqual([result!.answer!.text, result!.answer!.stated, result!.answer!.reasoned, result!.answer!.steps, result!.answer!.noAnswer], [
            'No answer: the model declined to answer this question. Ask it in other words, or read the rows the search found.', false, true, 2, { cause: 'model_declined', action: 'fix_request' },
        ]);
        // The completion its model declined counts as every other: one masker call and the request its model was sent.
        assert.deepEqual(lineOf(world), {
            rows: result!.data.length, spaces: 1, want: 'answer', modelCalls: 4, steps: 2, toolCalls: 1, handles: 0, maskerCalls: 4, declined: 'model_refused', prompt: PROMPT_DIGEST,
        });
    }
    const failed = await answering({ fail: 'TEST the provider is busy' });
    assert.deepEqual([failed.answer.status, failed.answer.body.code, failed.answer.outcome], [503, 'unavailable', { refusal: 'model_unavailable' }], JSON.stringify(failed.answer.body));
});

test('@lesson the direct answer\'s own call its model declines gives no direct answer: the agent answers on the same rows, the reply 200 and the rows found kept; a failure another try may pass stays the 503 it is', WAITS, async (t) => {
    const { world, session, person, amount } = await withThePage(t);
    const answering = async (direct: unknown) => {
        world.model.script = (attempt) => (attempt.purpose === 'answer' ? direct as never : { text: JSON.stringify(answerStep(`${person} paid ${amount}.`)) });
        const attempts = world.model.attempts.length;
        return { ...(await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'answer' })), attempts: world.model.attempts.slice(attempts) };
    };
    for (const declined of [{ declined: 'TEST the direct answer is declined' }, { refuse: 'TEST a request refused' }]) {
        const { answer, result, attempts } = await answering(declined);
        assert.equal(answer.status, 200, JSON.stringify(answer.body));
        assert.ok(result!.data.length > 0, 'the rows found');
        assert.deepEqual(attempts.map((a) => a.purpose), ['answer', 'reason', 'reason'], 'the direct answer declined, then the agent, its answer before any read sent back once');
        // The same rows, numbered the same, in both prompts.
        const rowsOf = (prompt: string) => prompt.split('\n').filter((line) => /^\[\d+\] document /u.test(line));
        assert.ok(rowsOf(attempts[0]!.prompt).length > 0);
        assert.deepEqual(rowsOf(attempts[1]!.prompt), rowsOf(attempts[0]!.prompt));
        assert.deepEqual([result!.answer!.text, result!.answer!.stated, result!.answer!.reasoned, result!.answer!.steps], [`${person} paid ${amount}.`, true, true, 2]);
        assert.deepEqual(lineOf(world), { rows: result!.data.length, spaces: 1, want: 'answer', modelCalls: 4, steps: 2, toolCalls: 0, handles: 0, maskerCalls: 4, prompt: PROMPT_DIGEST });
    }
    const failed = await answering({ fail: 'TEST the provider is busy' });
    assert.deepEqual([failed.answer.status, failed.answer.body.code, failed.answer.outcome], [503, 'unavailable', { refusal: 'model_unavailable' }], JSON.stringify(failed.answer.body));
    assert.deepEqual(failed.attempts.map((a) => a.purpose), ['answer'], 'no agent after it');
});

// @lesson -- red with the agent's search run on its words as the model wrote them, or masked against another source than the rows it was
// shown (services/masker/src/calls/completion.ts): the vectors read the name in clear, or the name takes no tag of its source.
test('@lesson an agent\'s search reaches the vectors only after its step\'s completion masked its words as their source, the rows it was shown: one completion, one detection of the masker\'s model, one vector and one statement more, no other masker call', WAITS, async (t) => {
    const order: string[] = [];
    const { world, session, person, amount } = await withThePage(t, { embed: async (masked) => { order.push(`vector ${masked}`); return vectorOf(masked, EMBEDDING_DIMENSIONS); } });
    let asked1: { masked: string; continuation: string } | null = null;
    world.hooks.onQuestion = (_request, answered) => { asked1 = { masked: answered.masked, continuation: answered.continuation }; };
    const completions: Array<{ readonly request: CompletionRequest; readonly answer: CompletionAnswer }> = [];
    world.hooks.onCompletion = (request, answered) => { order.push('completion'); completions.push({ request, answer: answered }); };
    const searchOnce = [answerStep(`${person} paid ${amount}.`, [1])];
    const searchTwice = [callWritten('search', { query: `the fee ${PERSON_NAME} paid` }), answerStep(`${person} paid ${amount}.`, [1])];
    const run = async (steps: readonly unknown[]) => {
        scripted(world, { steps });
        order.length = 0;
        completions.length = 0;
        world.h.log.clear();
        const calls = { ...world.calls };
        const detected = world.ner.calls.length;
        const { answer, result } = await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'reason' });
        assert.equal(answer.status, 200, JSON.stringify(answer.body));
        const masker = Object.fromEntries(Object.entries(world.calls).map(([name, n]) => [name, n - calls[name as keyof typeof calls]]).filter(([, n]) => n !== 0));
        return { result: result!, sent: statements(world), masker, outcome: lineOf(world), ner: world.ner.calls.slice(detected).map((call) => call.texts) };
    };
    // A first search keeps the reader's view's summary: the two counted after it read none.
    assert.equal((await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'rows' })).answer.status, 200);
    const control = await run(searchOnce);
    const searched = await run(searchTwice);
    assert.deepEqual(order.map((step) => (step.startsWith('vector ') ? 'vector' : step)), ['vector', 'completion', 'vector', 'completion', 'completion'],
        'the question\'s vector, the search\'s step masked, its vector, then the answer\'s steps');
    const [{ request, answer: first }] = completions as [typeof completions[number]];
    assert.deepEqual(request.request, { continuation: asked1!.continuation, question: asked1!.masked }, 'the request\'s continuation and its masked question');
    assert.deepEqual([request.space, request.model.purpose], [SPACE, 'reason']);
    assert.ok(request.source.texts.some((text) => text.includes(person)), 'the rows it was shown, its source');
    assert.deepEqual(first.step, { kind: 'call', tool: 'search', call: { query: `the fee ${person} paid` }, nameKeys: [] }, 'the call the core runs, its name its source\'s tag');
    // Rule 0: the vectors read the words masked as their source, the name its tag, never the name.
    const searchedWith = order[2]!.slice('vector '.length);
    assert.ok(searchedWith.includes(person) && !searchedWith.includes('Wendeline') && !searchedWith.includes('Okkerby'), searchedWith);
    // The control's answer, given before any read, goes back once: its two steps answer twice. The searched one rests on searches alone and
    // goes back once too: its search, then its answer twice.
    assert.deepEqual([control.result.answer!.steps, searched.result.answer!.steps], [2, 3]);
    // A completion a step and the question's masking, nothing else: the search's words are masked by the step that wrote them, the masker's
    // model reading them once there, beside the question and each answer.
    assert.deepEqual([control.masker, searched.masker], [{ question: 1, completion: 2 }, { question: 1, completion: 3 }]);
    assert.deepEqual([control.ner.length, searched.ner.length, searched.ner[1]], [3, 4, [`the fee ${PERSON_NAME} paid`]]);
    // One statement more, the search's: the rows it showed are the first search's, whose source the route's search read with them.
    assert.equal(searched.sent.length - control.sent.length, 1, `${control.sent.length} statements, then ${searched.sent.length}`);
    const searches = (sent: readonly string[]) => sent.filter((text) => /bm25/u.test(text)).length;
    assert.deepEqual([searches(control.sent), sourceReads(control.sent), searches(searched.sent), sourceReads(searched.sent)], [1, [0, 0], 2, [0, 0]]);
    assert.deepEqual(control.outcome, { rows: control.result.data.length, spaces: 1, want: 'reason', modelCalls: 3, steps: 2, toolCalls: 0, handles: 0, maskerCalls: 3, prompt: PROMPT_DIGEST });
    assert.deepEqual(searched.outcome, { rows: searched.result.data.length, spaces: 1, want: 'reason', modelCalls: 5, steps: 3, toolCalls: 1, handles: 0, maskerCalls: 4, prompt: PROMPT_DIGEST });
});

// @lesson -- red with a completion's source left to the first search's rows, or read again at every step (services/core/src/answer/
// source.ts, RequestSource.read): a record a tool showed is no source of the step after it, or each step pays two statements more.
test('@lesson a step\'s completion reads the source of the rows shown that no read has read, once: a record a tool showed, its texts in one statement and the writes they name in another, before the next step alone; none for the first search\'s rows', WAITS, async (t) => {
    const { world, session, person, amount } = await withThePage(t);
    const sources: Array<readonly string[]> = [];
    world.hooks.onCompletion = (request) => { sources.push(request.source.texts); };
    const run = async (steps: readonly unknown[]) => {
        scripted(world, { steps });
        sources.length = 0;
        world.h.log.clear();
        const { answer, result } = await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'reason' });
        assert.equal(answer.status, 200, JSON.stringify(answer.body));
        return { steps: result!.answer!.steps, sources: [...sources], reads: sourceReads(statements(world)) };
    };
    // A first search keeps the reader's view's summary: the two counted after it read none.
    assert.equal((await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'rows' })).answer.status, 200);
    const control = await run([answerStep(`${person} paid ${amount}.`, [1])]);
    const recorded = await run([callWritten('records', { type: 'event' }), answerStep(`${person} paid ${amount}.`, [1])]);
    assert.deepEqual([control.steps, control.reads], [2, [0, 0]], 'the first search\'s rows, their source read with them');
    assert.deepEqual([recorded.steps, recorded.reads], [3, [1, 1]], 'the record\'s texts and its writes, read once for its three steps');
    const record = 'A meeting took place.';
    assert.deepEqual(recorded.sources.map((texts) => texts.includes(record)), [false, true, true], 'the record a source from the step after the tool that showed it');
});

// @lesson -- red with no class read for a prompt, or read in a statement of its own beside the first search's (passageSearch.ts,
// classesShown), with a tool's reply left untold or each step asking again of what one asked before (services/core/src/answer/serve.ts,
// `sought`), or with a reply that says of its rows what its model is told: an act its rows write twice names two firms.
test('@lesson at a generation that makes two names one, each prompt says which of the tags it shows are one thing: the direct answer\'s in the statement its search sends, an agent\'s step by one more for the identities that a tool\'s reply showed first, and none for those asked of before; the client\'s reply is the same to a byte', WAITS, async (t) => {
    const [AGAIN, THIRD] = ['Moorings of Brackwater', 'The Brackwater Haven'];
    const names = [[PERSON_NAME, 'person'], ['Brackwater Moorings', 'organization'], [AGAIN, 'organization'], [THIRD, 'organization']] as const;
    const { world, session, worker, person, amount } = await withThePage(t, { ner: nerDouble({ names: names.map(([surface, category]) => ({ surface, category })) }) });
    for (const page of [`${AGAIN} sent ${PERSON_NAME} the receipt of the harbour fee.`, `${THIRD} keeps the ledger.`]) assert.equal((await world.ingest(session, page)).status, 202);
    await worker.ended(9);
    // The step the pages asked served too: one that ended after the generations are deleted below would publish another.
    await worker.settled();
    const written = async (words: string) => {
        const [row] = await world.h.scratch.sql<Array<{ document_id: string; text: string }>>`SELECT document_id, text FROM core.passages WHERE text LIKE ${`%${words}%`}`;
        return { document: row!.document_id, firm: /\[ORGANIZATION_[0-9a-f]{16}\]/u.exec(row!.text)![0] };
    };
    const [{ firm }, { firm: again }, { firm: third, document: ledger }] = [await written('paid the harbour fee'), await written('the receipt of'), await written('keeps the ledger')];
    // The ledger's words in no lexicon: no search finds it, and an agent's read of it shows the class's third name first.
    await world.h.scratch.sql`DELETE FROM core.passage_lexicon WHERE document_id = ${ledger}`;
    const read = callWritten('read', { doc: ledger, page: 1 });
    const run = async (want: 'answer' | 'reason') => {
        scripted(world, { direct: directWritten(`${person} paid ${amount}.`, [1]), steps: [read, read, answerStep(`${person} paid ${amount}.`, [1])] });
        const before = world.model.attempts.length;
        world.h.log.clear();
        // A question that names nobody: its class brings no row to the search.
        const { answer, result } = await asked(world, session, { question: 'What was the harbour fee, and who paid it?', spaces: [SPACE], want });
        assert.equal(answer.status, 200, JSON.stringify(answer.body));
        return { prompts: world.model.attempts.slice(before).map((a) => a.prompt), result, sent: statements(world) };
    };
    assert.equal((await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'rows' })).answer.status, 200);
    // At no generation, as before a project's first step ends, no class is read.
    await world.h.scratch.sql`DELETE FROM core.identity_generations`;
    const [direct, agent] = [await run('answer'), await run('reason')];
    await asOneClass(world, PROJECT, [firm, again, third]);
    const [told, steps] = [await run('answer'), await run('reason')];
    const line = (prompt: string, tags: readonly string[]) =>
        `\n\n${ONE_THING_RULE}\n- ${[...tags].sort((a, b) => prompt.indexOf(a) - prompt.indexOf(b)).join(', ')}\n\n`;
    assert.ok([...direct.prompts, ...agent.prompts].every((prompt) => !prompt.includes(ONE_THING_RULE)), 'no generation published: nothing said');
    // The statements that read an identity's root by its key alone: an agent's, at the step after a reply that shows one the first search did not ask of.
    const byKey = (sent: readonly string[]) => sent.filter((text) => /^select "entity_id", "root_id" from "core"\."identity_roots"/u.test(text)).length;
    assert.deepEqual([told.prompts.length, told.prompts[0]!.includes(line(told.prompts[0]!, [firm, again])), told.sent.length - direct.sent.length, byKey(told.sent)], [1, true, 0, 0], 'the direct answer');
    assert.deepEqual(steps.prompts.map((prompt) => [[firm, again], [firm, again, third]].map((tags) => prompt.includes(line(prompt, tags)))),
        [[true, false], [false, true], [false, true], ...steps.prompts.slice(3).map(() => [false, true])], 'the agent\'s steps, each of what it shows');
    assert.ok(steps.prompts.every((prompt) => prompt.split(ONE_THING_RULE).length === 2), 'once each');
    assert.deepEqual([steps.prompts.length > 3, byKey(steps.sent), steps.sent.length - agent.sent.length, byKey(agent.sent)], [true, 1, 1, 0], 'one, whatever its steps; none at no generation');
    for (const [now, then] of [[told, direct], [steps, agent]] as const) assert.equal(JSON.stringify(now.result), JSON.stringify(then.result), 'the reply');
});

// @lesson -- red with the model's step handed to the core as the model wrote it (services/masker/src/calls/completion.ts): her name in
// clear in the answer the core keeps and replies, and in the call its tool reads; her fee's value in clear.
test('@lesson what the model writes reaches the core masked as its source: a direct answer, an agent\'s call and its answer naming the person in clear each hand the core her tag, never her name; her fee in clear her row\'s tag, a fee no row holds as the model wrote it; nothing the core holds or says holds her name or her fee', WAITS, async (t) => {
    const { world, session, person, amount } = await withThePage(t);
    const steps: CompletionAnswer['step'][] = [];
    const composed: string[] = [];
    world.hooks.onCompletion = (request, answered) => { steps.push(answered.step); composed.push(request.model.prompt); };
    scripted(world, { direct: directWritten(`${PERSON_NAME} paid ${amount}.`, [1]) });
    const direct = await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'answer' });
    assert.equal(direct.answer.status, 200, JSON.stringify(direct.answer.body));
    assert.deepEqual(steps, [{ kind: 'answer', text: `${person} paid ${amount}.`, rows: [1], from: 'memory', faults: NO_FAULTS, unanswered: [], sourced: [person] }], 'her tag the masking\'s, the fee\'s the model\'s');
    assert.equal(direct.result!.answer!.text, `${person} paid ${amount}.`);
    steps.length = 0;
    scripted(world, { steps: [callWritten('entity', { tag: PERSON_NAME }), answerStep(`${PERSON_NAME} paid ${amount}.`, [1])] });
    const reasoned = await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'reason' });
    assert.equal(reasoned.answer.status, 200, JSON.stringify(reasoned.answer.body));
    // Her summary read, the answer rests on the first search's row alone: partial, it goes back once, and given again it is taken.
    const answered = { kind: 'answer', text: `${person} paid ${amount}.`, rows: [1], from: 'memory', faults: NO_FAULTS, sourced: [person] };
    assert.deepEqual(steps, [{ kind: 'call', tool: 'entity', call: { tag: person }, nameKeys: [] }, answered, answered]);
    assert.equal(reasoned.result!.answer!.text, `${person} paid ${amount}.`);
    const prompts = world.model.attempts.map((attempt) => attempt.prompt);
    assert.ok(prompts.some((prompt) => prompt.includes(`Your call: {"tool":"entity","tag":"${PERSON_NAME}"}`)), 'the call as its model wrote it, in the steps so far');
    assert.ok(composed.every((prompt) => !prompt.includes('Okkerby')), 'no prompt the core composed holds her name');
    // Her fee in clear is the user's data: her row's tag. A fee no row holds is the model's own, as it wrote it.
    steps.length = 0;
    scripted(world, { direct: directWritten(`${person} paid 1,200 EUR.`, [1]), steps: [answerStep(`${person} paid ${amount}.`)] });
    assert.equal((await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'answer' })).answer.status, 200);
    const [fee] = steps;
    assert.ok(fee?.kind === 'answer', JSON.stringify(fee));
    assert.deepEqual([fee.text, fee.sourced], [`${person} paid ${amount}.`, [amount]], 'her row\'s tag, the masking\'s');
    steps.length = 0;
    scripted(world, { direct: directWritten(`${person} paid 7,450 EUR.`, [1]), steps: [answerStep(`${person} paid ${amount}.`)] });
    assert.equal((await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'answer' })).answer.status, 200);
    assert.equal((steps[0] as { text: string }).text, `${person} paid 7,450 EUR.`, 'a fee no row holds, as written');
    for (const said of ['Wendeline', 'Okkerby', '1,200']) assert.deepEqual(await world.holding(said), [], `${said} nowhere in the core`);
});

// @lesson -- red with a key sent beside a name the agent's masking keeps as the model wrote it (services/masker/src/calls/completion.ts,
// searchKeys): the core would read which of the user's classes writes the agent's words in clear; red with the step's keys left out of the
// agent's search (answer/agent.ts, answer/tools.ts): her surname, which the question wrote and the agent writes again, reaches no class.
test('@lesson an agent\'s search hands its one statement the keys of the names its masking mints a tag for: her surname the question wrote, written again by the agent or copied by its tag, the question\'s key; a partial name kept as the model wrote it, the model\'s own or hers with a title, her page shown, in clear and with no key', WAITS, async (t) => {
    const names = [...[PERSON_NAME, 'Mr Quillan', 'Ms Okkerby', 'Okkerby'].map((surface) => ({ surface, category: 'person' as const })),
        { surface: 'Brackwater Moorings', category: 'organization' as const }];
    const { world, session, person, amount, worker } = await withThePage(t, { ner: nerDouble({ names }) });
    // The step the page asked served before the questions, so that no generation is published behind the searches' read of theirs.
    await worker.settled();
    /** The search statements' parameters of a reason asked, its agent searching each query in turn, then answering on the first row. */
    const searchesOf = async (question: string, ...queries: string[]) => {
        scripted(world, { steps: [...queries.map((query) => callWritten('search', { query })), answerStep(`${person} paid ${amount}.`, [1])] });
        world.h.log.clear();
        assert.equal((await asked(world, session, { question, spaces: [SPACE], want: 'reason' })).answer.status, 200);
        return world.h.log.logged().filter(({ statement }) => /bm25/u.test(statement)).map(({ detail }) => detail);
    };
    const kept = await searchesOf(QUESTION, 'the fee Mr Quillan paid', 'the fee Ms Okkerby paid');
    const again = await searchesOf('What did Okkerby pay to Brackwater Moorings?', 'the fee Okkerby paid');
    const [read] = await world.h.scratch.sql<Array<{ g: number }>>`SELECT COALESCE(max(generation), 0)::int AS g FROM core.identity_generations WHERE project_id = ${PROJECT}`;
    assert.ok(read!.g >= 1, 'the control: a generation published, which the searches read');
    const keys = world.rootKeys();
    const key = nameKey(keys, read!.g, 'P|s|okkerby');
    forgetTagKeys(keys);
    assert.deepEqual(kept.map((detail) => [/nk1_/u.test(detail), detail.includes('Mr Quillan'), detail.includes('Ms Okkerby')]), [[true, false, false], [false, true, false], [false, false, true]],
        'the question\'s search, its names\' own keys, then the agent\'s two: the model\'s name and hers with a title as written, and no key beside them');
    assert.deepEqual(again.map((detail) => [detail.includes(key), detail.includes('Okkerby')]), [[true, false], [true, false]],
        'the question\'s search, then the agent\'s: her surname\'s key in both, the word in neither');
    // The question's tag the agent copies into its search, as its prompt showed it: the question's key, which the core received with it.
    let copiedTag: string | undefined;
    world.model.script = (attempt) => {
        copiedTag ??= /\[PERSON_[0-9a-f]{16}\]/u.exec(/What did (\S+) pay/u.exec(attempt.prompt)?.[1] ?? '')?.[0];
        return { text: JSON.stringify(copiedTag !== undefined && !attempt.prompt.includes('Step 1.') ? callWritten('search', { query: `the fee ${copiedTag} paid` }) : answerStep(`${person} paid ${amount}.`, [1])) };
    };
    world.h.log.clear();
    assert.equal((await asked(world, session, { question: 'What did Okkerby pay to Brackwater Moorings?', spaces: [SPACE], want: 'reason' })).answer.status, 200);
    const copied = world.h.log.logged().filter(({ statement }) => /bm25/u.test(statement)).map(({ detail }) => detail);
    assert.ok(copiedTag !== undefined, 'the control: the question\'s tag in the prompt');
    assert.deepEqual(copied.map((detail) => detail.includes(key)), [true, true], 'the agent\'s search of the question\'s tag: the question\'s key beside it, which reaches her class');
});

/** A source of the masker's randomness that two worlds share: the same draws, in the same order, the same keys, ids and namespaces. */
function seededRandom(seed: string): Random {
    let counter = 0;
    return (bytes) => {
        const out = new Uint8Array(bytes);
        for (let at = 0; at < bytes; at += 32) out.set(createHash('sha256').update(`${seed}:${counter++}`).digest().subarray(0, Math.min(32, bytes - at)), at);
        return out;
    };
}

/** What the vectors read of an agent's search by `tool` that writes its world's value in clear, in each of two worlds whose Tier 3 values differ under the same tags. */
async function searchedInTwoWorlds(t: TestContext, tool: 'search' | 'record_search'): Promise<string[]> {
    const searchedWith: string[] = [];
    for (const fee of ['1,200 EUR', '3,400 EUR']) {
        const vectors: string[] = [];
        const { world, session, person, amount } = await withThePage(t, { random: seededRandom('two-worlds'), embed: async (masked) => { vectors.push(masked); return vectorOf(masked, EMBEDDING_DIMENSIONS); } }, fee);
        // The agent writes the value in clear, as a model that met it elsewhere would: its masking leaves the vectors none.
        scripted(world, { steps: [callWritten(tool, { query: `the harbour fee of ${fee} paid by ${PERSON_NAME}` }), answerStep(`${person} paid ${amount}.`)] });
        const { answer } = await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'reason' });
        assert.equal(answer.status, 200, JSON.stringify(answer.body));
        assert.equal(vectors.length, 2, `the question's vector and the ${tool}'s`);
        assert.ok(!vectors[1]!.includes(fee.split(' ')[0]!) && !vectors[1]!.includes('Okkerby'), vectors[1]);
        searchedWith.push(vectors[1]!);
    }
    return searchedWith;
}

test('@lesson two worlds whose Tier 3 values differ under the same tags: an agent\'s search writing its world\'s value hands the vectors the same bytes in both', WAITS, async (t) => {
    const [first, second] = await searchedInTwoWorlds(t, 'search');
    assert.equal(first, second, 'the same bytes, whatever value stands behind the tag');
});

test('@lesson rule 0 on the agent\'s other search: in two worlds whose Tier 3 values differ under the same tags, a search of the nearest records writing its world\'s value hands the vectors the same bytes in both', WAITS, async (t) => {
    const [first, second] = await searchedInTwoWorlds(t, 'record_search');
    assert.equal(first, second, 'the same bytes, whatever value stands behind the tag');
});

/** Ten lots, each a page of its own: its holder, a name the model's double reads, and its fee, a Tier 3 value. Invented names. */
const HOLDERS = ['Ansel Wickery', 'Bryony Talbrook', 'Corin Ashdale', 'Delphine Morrow', 'Emeric Fallowby', 'Fenna Crossley', 'Gideon Harlow', 'Hester Penrith', 'Isolde Varnham', 'Jory Kettlewell'];
const LOT = (n: number) => `${HOLDERS[n - 1]} paid the fee of lot ${n} of Fennick Row, $${n}.00.`;

/** A map of a lot's write under its own tags: its fee another value of `values` bytes, or its holder another surface of `names`; null, as stored. */
type Lengths = { readonly values: number | null; readonly names: number | null };

/**
 * Each lot's write sealed again from `stored` by `lengths`, in the shape it opened in: the same tags, other values of other lengths. Its
 * pieces' bytes, and every fee and holder as the masker opens them again, null where one is past its family's cap.
 */
async function resealed(world: SealedWorld, stored: ReadonlyMap<string, readonly Buffer[]>, lengths: Lengths) {
    const wrap = world.epochWrap();
    const lots = new Set((await world.h.scratch.sql<Array<{ ns: string }>>`SELECT DISTINCT tier3_ns AS ns FROM core.passages WHERE project_id = ${PROJECT}`).map((row) => row.ns));
    let bytes = 0;
    const held: Array<string | null> = [];
    for (const [k, { ns, family }] of (await writesOf(world)).filter((write) => lots.has(write.ns)).entries()) {
        const context = { workspace: PROJECT, space: SPACE, family, namespace: ns };
        const opened = openFamilyDictionary(world.masker.custody.openEpochKey(PROJECT, SPACE, wrap, 'decrypt'), context, stored.get(ns)!);
        const tier3 = lengths.values === null ? opened.tier3 : opened.tier3.map((value) => ({ ...value, value: `$${k + 1}.00 `.padEnd(lengths.values!, '0') }));
        const forms = lengths.names === null ? opened.forms : opened.forms.map((form) => ({ ...form, form: `${form.form} ${k}`.padEnd(lengths.names!, 'r') }));
        const pieces = sealFamilyDictionary(world.masker.custody.openEpochKey(PROJECT, SPACE, wrap, 'encrypt'), wrap.counter, context, { ...opened, tier3, forms }, opened.shape, systemRandom);
        const again = openFamilyDictionary(world.masker.custody.openEpochKey(PROJECT, SPACE, wrap, 'decrypt'), context, pieces);
        held.push(...again.tier3.map((value) => value.value), ...again.forms.map((form) => form.form));
        await world.h.scratch.sql`DELETE FROM core.family_tier3_dictionaries WHERE project_id = ${PROJECT} AND ns = ${ns}`;
        for (const [i, piece] of pieces.entries()) {
            await world.h.scratch.sql`INSERT INTO core.family_tier3_dictionaries (project_id, ns, piece, piece_count, cluster_id, memory_id, ciphertext)
                VALUES (${PROJECT}, ${ns}, ${i + 1}, ${pieces.length}, ${SPACE}, ${family}, ${Buffer.from(piece)})`;
            bytes += piece.length;
        }
    }
    return { bytes, held };
}

/**
 * What the vectors read of an agent's search by `tool` naming every lot's fee and holder, its source the first search's ten pages, in one world whose
 * lots' writes are sealed again by each map in turn; and the lots' dictionaries' bytes under each, and what the masker opens of them.
 */
async function searchedOverMaps(t: TestContext, tool: 'search' | 'record_search', maps: readonly Lengths[]) {
    const vectors: string[] = [];
    const world = await sealedWorld(t, {
        ner: nerDouble({ names: HOLDERS.map((surface) => ({ surface, category: 'person' as const })) }),
        embed: async (masked) => { vectors.push(masked); return vectorOf(masked, EMBEDDING_DIMENSIONS); },
    });
    const session = await world.signIn();
    for (let n = 1; n <= HOLDERS.length; n++) assert.equal((await world.ingest(session, LOT(n))).status, 202);
    const worker = await world.worker(t);
    await worker.ended(HOLDERS.length * 3);
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    const passages = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.passages ORDER BY document_id, ordinal`;
    assert.equal(passages.length, HOLDERS.length, 'one passage a lot');
    const fees = passages.flatMap((p) => p.text.match(/\[AMOUNT_[0-9a-f]{16}_[0-9]+\]/gu) ?? []);
    assert.equal(fees.length, HOLDERS.length, 'each lot its fee\'s tag');
    const holders = passages.flatMap((p) => p.text.match(/\[PERSON_[0-9a-f]{16}\]/gu) ?? []);
    assert.equal(holders.length, HOLDERS.length, 'each lot its holder\'s tag');
    const stored = await dictionariesOf(world);
    const seen: Array<{ readonly searched: string; readonly bytes: number; readonly held: ReadonlyArray<string | null> }> = [];
    for (const lengths of maps) {
        const { bytes, held } = await resealed(world, stored, lengths);
        scripted(world, { steps: [callWritten(tool, { query: `the fees ${fees.join(' ')} of ${holders.join(' ')}` }), answerStep('The fees stand.')] });
        vectors.length = 0;
        const { answer, result } = await asked(world, session, { question: 'What fee did each holder of a lot of Fennick Row pay?', spaces: [SPACE], want: 'reason' });
        assert.equal(answer.status, 200, JSON.stringify(answer.body));
        assert.equal(result!.data.length, HOLDERS.length, 'the control: every lot among the first search\'s rows, the agent\'s source');
        assert.equal(vectors.length, 2, `the question's vector and the ${tool}'s`);
        seen.push({ searched: vectors[1]!, bytes, held });
    }
    return seen;
}

/** Two pairs of maps under the same tags: the fees' values of 40 and of 1,000 bytes; the holders' surfaces short and of 1,000 bytes. */
const LENGTHS: readonly Lengths[] = [{ values: 40, names: null }, { values: 1_000, names: null }, { values: null, names: 0 }, { values: null, names: 1_000 }];

/**
 * The two pairs' bytes to the vectors. Each pair's maps one to the core, their dictionaries of one length, and apart to the masker, the
 * long one's values past their family's cap opened as too_long; the short ones keeping every lot's tags.
 */
function heldOverLengths(seen: ReadonlyArray<{ readonly searched: string; readonly bytes: number; readonly held: ReadonlyArray<string | null> }>): void {
    for (const [short, long] of [[seen[0]!, seen[1]!], [seen[2]!, seen[3]!]]) {
        assert.equal(long.bytes, short.bytes, 'the dictionaries\' bytes, one shape and one length in both maps');
        assert.ok(short.held.every((value) => value !== null) && long.held.filter((value) => value === null).length === HOLDERS.length,
            `the control: each lot's value read in the short map and too_long in the long one: ${JSON.stringify([short.held, long.held])}`);
        assert.ok(!short.searched.includes('[REDACTED]'), `the control: every lot's fee kept where the lengths are short: ${short.searched}`);
        assert.equal(long.searched, short.searched, 'the same bytes, whatever the lengths under the tags');
    }
}

// @lesson -- red with a source's form held as too_long taken as a form to find (services/masker/src/calls/derivedMask.ts, sourceForms,
// which the completion reads its source by): the long holders' map's search step refused, no vector of it.
test('@lesson rule 0 whatever the lengths under the tags: ten lots, their fees\' values 40 or 1,000 bytes, their holders\' surfaces short or 1,000 bytes -- the long ones past their families\' caps --, an agent\'s search hands the vectors the same bytes', { timeout: 300_000 }, async (t) => {
    heldOverLengths(await searchedOverMaps(t, 'search', LENGTHS));
});

test('@lesson rule 0 whatever the lengths under the tags, on the search of the nearest records: the same bytes to the vectors', { timeout: 300_000 }, async (t) => {
    heldOverLengths(await searchedOverMaps(t, 'record_search', LENGTHS));
});

// @lesson -- red with an answer beyond the memory held to the reads (services/core/src/answer/agent.ts): the masker writes his tag, a name
// the registry knows from another Space of the reader, in the model's answer; the agent sends it back as a tag no read showed, and the reply
// holds no answer though the model answered.
test('@lesson an answer beyond the memory naming a person the registry knows from another Space of the reader, whom no read showed: his tag in it, the answer taken, false as stated, on no row and never a reply of no answer', WAITS, async (t) => {
    const names = [{ surface: PERSON_NAME, category: 'person' as const }, { surface: 'Brackwater Moorings', category: 'organization' as const }, { surface: 'Sergio Mattarella', category: 'person' as const }];
    const { world, session, worker } = await withThePage(t, { ner: nerDouble({ names }) });
    const two = spaceIdOf('two');
    await searchWorld(world.h.scratch).space(PROJECT, two);
    await searchWorld(world.h.scratch).member(PROJECT, two, 'member');
    const minted = world.masker.custody.mintSpaceEpochKey(PROJECT, two);
    await insertEpochWrap(world.h.database.db, { projectId: PROJECT, clusterId: two, epoch: minted.counter, keyId: minted.kid, ciphertext: minted.blob });
    const key = '7c2d1e3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f';
    const envelope = await world.seal(session.bearer, { memoryId: newMemoryId(), content: 'Sergio Mattarella opened the regatta in the harbour.' }, { spaces: [two], idempotencyKey: key });
    assert.equal((await world.post({ bearer: session.bearer, envelope, key: session.key, target: `/v1/projects/${PROJECT}/spaces/${two}/memories`, idempotencyKey: key })).status, 202);
    await worker.ended(6);
    const said = 'Sergio Mattarella is the President of the Italian Republic; the memory does not hold it.';
    scripted(world, { direct: directWritten('not stated', [], 'knowledge'), steps: [callWritten('search', { query: 'the president' }), callWritten('search', { query: 'the head of state' }),
        callWritten('search', { query: 'the harbour fee' }), answerStep(said, [], 'knowledge')] });
    const before = world.model.attempts.length;
    const { answer, result } = await asked(world, session, { question: 'Who is the President of Italy?', spaces: [SPACE], want: 'answer' });
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    const told = result!.answer!;
    assert.match(String(told.text), /^\[PERSON_[0-9a-f]{16}\] is the President of the Italian Republic; the memory does not hold it\.$/u, String(told.text));
    assert.deepEqual([told.stated, told.restsOn, told.steps, told.noAnswer], [false, [], 4, undefined]);
    const prompts = world.model.attempts.slice(before).map((a) => a.prompt);
    assert.deepEqual(prompts.filter((prompt) => /which no text you were shown holds/u.test(prompt)), [], 'never sent back for his tag');
    // Asked in clear: his tag stays, its value not_held -- no writing this search may read holds it --, which a person reads in words.
    scripted(world, { direct: directWritten('The rows do not hold it.', [], 'unknown'), steps: [callWritten('search', { query: 'the president' }),
        callWritten('search', { query: 'the head of state' }), callWritten('search', { query: 'the harbour fee' }), answerStep(said, [], 'knowledge')] });
    const clear = await world.searched(session, { question: 'Who is the President of Italy?', spaces: [SPACE], want: 'answer' });
    const shown = (clear.result as { answer: { text: string; values: TagValue[] } }).answer;
    const his = /^\[PERSON_[0-9a-f]{16}\]/u.exec(shown.text)?.[0];
    assert.deepEqual(shown.values, [{ tag: his, reason: 'not_held' }], shown.text);
    assert.equal(shownText(shown.text, shown.values), `${his} (not available in this search) is the President of the Italian Republic; the memory does not hold it.`);
});

test('@lesson a reader\'s tools never read past its scope: a page of another Space -- the reader\'s own -- is refused by name to every tool, and found where the request names that Space', WAITS, async (t) => {
    const { world, session, worker, person, amount } = await withThePage(t);
    // A second Space, its epoch's key minted by the masker and stored by the core, the reader a member of it, a page of the reader's own there.
    const two = spaceIdOf('two');
    await searchWorld(world.h.scratch).space(PROJECT, two);
    await searchWorld(world.h.scratch).member(PROJECT, two, 'member');
    const minted = world.masker.custody.mintSpaceEpochKey(PROJECT, two);
    await insertEpochWrap(world.h.database.db, { projectId: PROJECT, clusterId: two, epoch: minted.counter, keyId: minted.kid, ciphertext: minted.blob });
    const envelope = await world.seal(session.bearer, { memoryId: newMemoryId(), content: 'Ottoline Varga signed the lighthouse survey.' }, { spaces: [two], idempotencyKey: '9b2c1d3e-4f5a-4b6c-8d7e-0f1a2b3c4d5e' });
    const target = `/v1/projects/${PROJECT}/spaces/${two}/memories`;
    assert.equal((await world.post({ bearer: session.bearer, envelope, key: session.key, target, idempotencyKey: '9b2c1d3e-4f5a-4b6c-8d7e-0f1a2b3c4d5e' })).status, 202);
    await worker.ended(6);
    const [other] = await world.h.scratch.sql<Array<{ document_id: string }>>`SELECT document_id FROM core.documents WHERE cluster_id = ${two}`;
    const doc = other!.document_id;
    const replies: unknown[] = [];
    scripted(world, {
        steps: [callWritten('read', { doc: doc, page: 1 }), callWritten('records', { type: 'table_line', where: { doc } }), callWritten('search', { query: 'the lighthouse survey' }),
            answerStep(`${person} paid ${amount}.`)],
    });
    const before = world.model.attempts.length;
    const { answer, result } = await asked(world, session, { question: 'Who signed the lighthouse survey?', spaces: [SPACE], want: 'reason' });
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    for (const attempt of world.model.attempts.slice(before + 1)) replies.push(attempt.prompt.split('The steps so far:')[1]);
    const last = String(replies.at(-1));
    assert.ok(last.includes('Its reply: {"error":"\\"doc\\" names no document this reader may read: give each document\'s id as a search\'s row or a tool\'s reply names it"}'), last);
    assert.ok(!last.includes(`"error":"unknown document`), 'no id of the call in the refusal');
    assert.equal(last.split('this reader may read').length - 1, 2, 'refused by the page\'s read and by the lines\' filter');
    assert.ok(!last.includes('lighthouse survey.') && !last.includes(doc + '","ordinal'), 'no row of the other Space\'s page in the search');
    assert.ok(result!.data.every((row) => row.spaceId === SPACE));
    // The control: a request whose scope names the other Space finds its page.
    scripted(world, { direct: directWritten('not stated', [], 'knowledge'), steps: [answerStep('not stated')] });
    const both = await asked(world, session, { question: 'Who signed the lighthouse survey?', spaces: [SPACE, two], want: 'rows' });
    assert.ok(both.result!.data.some((row) => row.documentId === doc), JSON.stringify(both.result!.data.map((row) => row.documentId)));
});

/** A field's value as two languages write that it is not given, beside the model's own words when it does not know: the lessons of where an answer comes from. */
const NOT_GIVEN = Object.freeze([['Not stated', 'I do not know who witnessed it.'], ['Nicht angegeben', 'Ich weiss nicht, wer es bezeugt hat.']] as const);

// @lesson -- red with an answer judged by its words (services/core/src/answer/direct.ts, agent.ts): a page's own "Not stated", quoted on
// its row, reads as the memory not holding it and the agent runs where one call answers; the memory's word on no row is given as stated;
// the model's not knowing, in any language, is taken for a word on the memory.
test('@lesson where an answer comes from is its field, at the sealed door, in English and in German: a page\'s own "Not stated" quoted on its row, the memory\'s with one model call; the memory\'s word on no row never stated, no answer and its cause; the model\'s not knowing in its own words, false as stated and on no row', WAITS, async (t) => {
    for (const [given, unknown] of NOT_GIVEN) {
        const world = await sealedWorld(t, { ner: ner() });
        const session = await world.signIn();
        assert.equal((await world.ingest(session, `${PERSON_NAME} signed the lease; its witness field reads: ${given}.`)).status, 202);
        const worker = await world.worker(t);
        await worker.ended(3);
        const question = { question: `What does the witness field of the lease ${PERSON_NAME} signed read?`, spaces: [SPACE], want: 'answer' };
        // Quoted on its row: the direct answer, taken with its one call.
        scripted(world, { direct: directWritten(given, [1]) });
        let before = world.model.attempts.length;
        const quoted = (await asked(world, session, question)).result!.answer!;
        assert.deepEqual([quoted.text, quoted.stated, (quoted.restsOn as unknown[]).length, quoted.noAnswer, world.model.attempts.length - before], [given, true, 1, undefined, 1], given);
        // The memory's word on no row: no direct answer, the agent's sent back once, then no answer, its cause named.
        scripted(world, { direct: directWritten(given, []), steps: [answerStep(given, [])] });
        const unheld = (await asked(world, session, question)).result!.answer!;
        assert.deepEqual([unheld.stated, unheld.restsOn, unheld.noAnswer], [false, [], { cause: 'no_supported_answer', action: 'retry' }], given);
        // The model's not knowing, after three reads: its own words, false as stated, on no row, no word on the memory.
        scripted(world, { direct: directWritten(unknown, [], 'unknown'), steps: [callWritten('search', { query: 'the witness' }), callWritten('records', { type: 'event' }),
            callWritten('search', { query: 'the lease' }), answerStep(unknown, [], 'unknown')] });
        before = world.model.attempts.length;
        const told = (await asked(world, session, question)).result!.answer!;
        assert.deepEqual([told.text, told.stated, told.restsOn, told.noAnswer, world.model.attempts.length - before], [unknown, false, [], undefined, 5], given);
    }
});

test('@lesson an answer\'s own bucket, taken once the masker said the search wants one and before any of its work: past it 429, no search, no completion, no chat call; rows not limited by it', WAITS, async (t) => {
    const { world, session, person, amount } = await withThePage(t, { limits: { ...CREDENTIAL_LIMITS, answer: { burst: 1, perSecond: 1 / 5 } } });
    scripted(world, { direct: directWritten(`${person} paid ${amount}.`, [1]) });
    assert.equal((await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'answer' })).answer.status, 200);
    const masked = world.calls.question;
    const completions = world.calls.completion;
    const chats = world.model.attempts.length;
    world.h.log.clear();
    const { answer } = await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'reason' });
    assert.deepEqual([answer.status, answer.body.code, answer.outcome], [429, 'rate_limited', { reason: 'rate_limited' }], JSON.stringify(answer.body));
    assert.equal(world.calls.question - masked, 1, 'the masker said what the search wants');
    assert.deepEqual([world.calls.completion - completions, world.model.attempts.length - chats], [0, 0], 'no completion, no chat call');
    assert.deepEqual(statements(world).filter((text) => /passage_lexicon|bm25/i.test(text)), [], 'no search statement');
    assert.equal((await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'rows' })).answer.status, 200, 'rows: the search\'s bucket alone');
});

// @lesson -- red with an answer's calls of the masker given the rows' deadline, or a step's completion the request's whole time left
// (services/core/src/answer/agent.ts, a step's budget): a computation cut within the rows' 20 s, or one step that hangs taking the last
// step's time and the reply's.
test('@lesson the deadline: the question\'s masking keeps the rows\' budget, and an answer works within ANSWER_REQUEST_MS from its turn -- the direct answer\'s completion ANSWER_CALL_MS, each step\'s AGENT_STEP_MS, the agent\'s computation past the rows\' deadline', WAITS, async (t) => {
    const { world, session, person, amount } = await withThePage(t);
    let step = 0;
    world.model.script = (attempt) => {
        if (attempt.purpose === 'answer') return { text: JSON.stringify(directWritten('not stated', [], 'knowledge')) };
        step += 1;
        return { text: JSON.stringify(step === 1 ? callWritten('private', { op: 'sum', values: [amount, amount] }) : answerStep(`${person} paid ${amount}.`)) };
    };
    const budgets = world.budgets.length;
    const { answer } = await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'answer' });
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    // The question's masking, the direct answer, the agent's first step, its computation, then the answer's steps.
    const [question, direct, first, computed, ...answering] = world.budgets.slice(budgets);
    assert.equal(question, REQUEST_DEADLINE_MS - AFTER_THE_MASKER_MS, 'the question\'s budget, from the rows\' deadline');
    assert.deepEqual([direct, first, ...answering], [ANSWER_CALL_MS, AGENT_STEP_MS, AGENT_STEP_MS, AGENT_STEP_MS], 'each completion\'s, a call\'s budget');
    assert.equal(computed, ANSWER_REQUEST_MS - AGENT_STEP_MS - REPLY_MARGIN_MS, 'the computation\'s, from the answer\'s deadline less a step and the reply\'s margin');
    assert.ok(computed! > REQUEST_DEADLINE_MS);
});

test('the reply: the rows, `partial` false, the presentation, and the answer; asked in clear, the answer masked as written and its rendering beside it, released by an audit line', WAITS, async (t) => {
    const { world, session, person, amount } = await withThePage(t);
    scripted(world, { direct: directWritten(`${person} paid ${amount}.`, [1]) });
    const { answer, result } = await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'answer', fields: ['documentId'] }, { consent: { mode: 'clear' } });
    assert.deepEqual(result!.presentation, CLEAR_RENDERED);
    assert.deepEqual(Object.keys(result!.data[0]!), ['documentId', 'writtenAt', 'order', 'source', 'speaker', 'mine', 'app', 'host', 'version', 'day', 'dayIs', 'displaced', 'alsoSaid'],
        'the fields asked, its writing and what stands beside its words');
    assert.equal(result!.answer!.text, `${person} paid ${amount}.`, 'masked');
    assert.ok(Object.hasOwn(answer.body as object, 'rendered'), 'the rendering beside the reply');
    const { released, ...line } = lineOf(world) as Record<string, unknown>;
    assert.match(String(released), /^[0-9a-f-]{36}$/u, 'the audit line released');
    // The question's masking, the completion and the rendering.
    assert.deepEqual(line, { rows: result!.data.length, spaces: 1, want: 'answer', modelCalls: 2, steps: 0, toolCalls: 0, handles: 0, maskerCalls: 3, prompt: PROMPT_DIGEST });
});

test('@lesson the agent\'s computation: `private` goes to the masker\'s compute under the request\'s continuation, its handle into the ledger and the answer that cites it, kept as written by its completion; a handle no computation returned reaches the core REDACTED, named by its faults, and is never taken', WAITS, async (t) => {
    const { world, session, person, amount } = await withThePage(t);
    let continuation = '';
    world.hooks.onQuestion = (_request, answered) => { continuation = answered.continuation; };
    const steps: CompletionAnswer['step'][] = [];
    world.hooks.onCompletion = (_request, answered) => { steps.push(answered.step); };
    const computed: Array<{ continuation: string; handle: string }> = [];
    world.hooks.onComputed = (request, answered) => { computed.push({ continuation: request.continuation, handle: answered.handle }); };
    let step = 0;
    world.model.script = (attempt) => {
        step += 1;
        if (step === 1) return { text: JSON.stringify(callWritten('private', { op: 'sum', values: [amount, amount] })) };
        const handle = /\[RESULT_[0-9a-f]{16}_1\]/u.exec(attempt.prompt)?.[0] ?? '[RESULT_0000000000000000_9]';
        return { text: JSON.stringify(answerStep(`${person} paid twice, ${handle} in all.`)) };
    };
    const computes = world.calls.compute;
    const { answer, result } = await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'reason' });
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    assert.equal(world.calls.compute - computes, 1);
    assert.equal(computed.length, 1);
    assert.equal(computed[0]!.continuation, continuation, 'the question\'s continuation, phase answer');
    assert.deepEqual([result!.answer!.stated, result!.answer!.handles], [true, [computed[0]!.handle]]);
    assert.equal(result!.answer!.text, `${person} paid twice, ${computed[0]!.handle} in all.`);
    const cited = { kind: 'answer', text: `${person} paid twice, ${computed[0]!.handle} in all.`, rows: [1], from: 'memory', faults: NO_FAULTS };
    assert.deepEqual(steps, [{ kind: 'call', tool: 'private', call: { op: 'sum', values: [amount, amount] }, nameKeys: [] }, cited, cited], 'the request\'s handle kept as written');
    // A sum of the first search's values reads nothing: the answer goes back once, and the same handle comes again. The question's masking,
    // the computation and three completions.
    assert.deepEqual(lineOf(world), { rows: result!.data.length, spaces: 1, want: 'reason', modelCalls: 4, steps: 3, toolCalls: 1, handles: 1, maskerCalls: 5, prompt: PROMPT_DIGEST });
    // A handle the request's computations never returned: REDACTED where the core reads it, sent back once, then no answer, its cause named.
    steps.length = 0;
    scripted(world, { steps: [answerStep(`${person} paid [RESULT_0123456789abcdef_9].`)] });
    const made = await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'reason' });
    assert.deepEqual([made.result!.answer!.stated, made.result!.answer!.handles, made.result!.answer!.steps, made.result!.answer!.noAnswer], [false, [], 2, { cause: 'unheld_forms', action: 'retry' }]);
    const redacted = { kind: 'answer', text: `${person} paid [REDACTED].`, rows: [1], from: 'memory', faults: { handles: ['[RESULT_0123456789abcdef_9]'], tags: [], forms: 0 } };
    assert.deepEqual(steps, [redacted, redacted], 'REDACTED in the text where the handle stood, the handle named by its faults alone');
});

// @lesson -- red with a handle of any computation taken as the memory's support (services/core/src/answer/agent.ts, reads.ts): a product of
// the question's own amount, no read behind it, comes back stated true on no row.
test('@lesson a computation of the question\'s own value alone holds no answer of the memory up: the answer citing its handle goes back once, then no answer, its cause named; never stated', WAITS, async (t) => {
    const { world, session } = await withThePage(t);
    let step = 0;
    world.model.script = (attempt) => {
        if (attempt.purpose === 'answer') return { text: JSON.stringify(directWritten('I do not know.', [], 'unknown')) };
        step += 1;
        const asked = /\[AMOUNT_[0-9a-f]{16}_1\]/u.exec(/The question: (.*)/u.exec(attempt.prompt)?.[1] ?? '')?.[0];
        const handle = /\[RESULT_[0-9a-f]{16}_1\]/u.exec(attempt.prompt)?.[0];
        return { text: JSON.stringify(step === 1 ? callWritten('private', { op: 'product', values: [asked, 0.1] }) : answerStep(`Ten percent of it is ${handle}.`, [])) };
    };
    const { answer, result } = await asked(world, session, { question: 'What is ten percent of EUR 5,000?', spaces: [SPACE], want: 'answer' });
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    assert.deepEqual([result!.answer!.stated, result!.answer!.restsOn, result!.answer!.noAnswer], [false, [], { cause: 'no_supported_answer', action: 'retry' }],
        JSON.stringify(result!.answer));
    assert.ok(world.model.attempts.some((a) => a.prompt.includes('It was sent back: ') && /\[RESULT_[0-9a-f]{16}_1\]/u.test(a.prompt)), 'sent back once, its handle shown');
});

// @lesson -- red with a computation's values read off its whole call (services/core/src/answer/reads.ts, ReadLedger.keep): a sum of the
// question's own amount whose listed rows' labels write the page's address comes back stated true, on a value it never computed with.
test('@lesson the page\'s address written only in listed rows\' labels holds no answer of the memory up, the question\'s own amount their values: the answer citing the sum\'s handle goes back once, then no answer, its cause named; never stated', WAITS, async (t) => {
    const names = [{ surface: PERSON_NAME, category: 'person' as const }, { surface: 'Brackwater Moorings', category: 'organization' as const },
        { surface: '9 Saltmarsh Row', category: 'address' as const }];
    // The page's fee for a berth at an address, which the masker writes as its tag.
    const { world, session, passage } = await withThePage(t, { ner: nerDouble({ names }) }, '1,200 EUR for the berth at 9 Saltmarsh Row');
    const address = /\[ADDRESS_[0-9a-f]{16}_[1-9][0-9]*\]/u.exec(passage.text)![0];
    let step = 0;
    world.model.script = (attempt) => {
        if (attempt.purpose === 'answer') return { text: JSON.stringify(directWritten('I do not know.', [], 'unknown')) };
        step += 1;
        const asked = /\[AMOUNT_[0-9a-f]{16}_1\]/u.exec(/The question: (.*)/u.exec(attempt.prompt)?.[1] ?? '')?.[0];
        const handle = /\[RESULT_[0-9a-f]{16}_1\]/u.exec(attempt.prompt)?.[0];
        const rows = ['march', 'april'].map((id) => ({ id, label: address, value: asked }));
        return { text: JSON.stringify(step === 1 ? callWritten('private', { op: 'sum', rows }) : answerStep(`Two months come to ${handle}.`, [])) };
    };
    const labels: string[] = [];
    world.hooks.onComputed = (request) => {
        if (request.plan.op === 'aggregate' && 'listed' in request.plan.rows) labels.push(...request.plan.rows.listed.map((row) => row.label));
    };
    const { answer, result } = await asked(world, session, { question: 'What do two months of EUR 5,000 come to for the berth?', spaces: [SPACE], want: 'answer' });
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    assert.deepEqual(labels, [address, address], 'the sum computed, the page\'s address its rows\' labels');
    const told = result!.answer!;
    assert.deepEqual([told.stated, told.restsOn, told.noAnswer, told.steps], [false, [], { cause: 'no_supported_answer', action: 'retry' }, 3], JSON.stringify(told));
    assert.equal(world.model.attempts.filter((a) => a.prompt.includes(`It was sent back: ${UNSUPPORTED_NOTE}`)).length, 1, 'sent back once');
});

// @lesson -- red with a vector read as text: given digits turn up among a vector's 1,536 floats by chance (five of them in about one
// vector in 25), and a vector is no writing. The same row's words are read: the digits written there are found.
test('the search of the core leaves out a vector\'s floats, drawn and never written, and reads every other column of its row', WAITS, async (t) => {
    const { world } = await withThePage(t);
    const drawn = `[${['0.5803917', ...Array.from({ length: EMBEDDING_DIMENSIONS - 1 }, () => '0')].join(',')}]`;
    const vectors = await world.h.scratch.sql<Array<{ embedding: string }>>`UPDATE core.passage_lexicon SET embedding = ${drawn} RETURNING embedding::text AS embedding`;
    assert.ok(vectors.length === 1 && vectors[0]!.embedding.includes('5803917'), 'the vector, as Postgres writes it, holds the digits');
    assert.deepEqual(await world.holding('5803917'), [], 'a vector\'s floats are no writing');
    await world.h.scratch.sql`UPDATE core.passage_lexicon SET lexicon = lexicon || ' 5803917'`;
    assert.ok((await world.holding('5803917')).includes('core.passage_lexicon'), 'the control: the digits written in the same row\'s words');
});
