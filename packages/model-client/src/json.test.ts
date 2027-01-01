// The JSON completion (json.ts) through its transport: against the suites' double, which hands back what the client hands back
// (testing/transport.ts), and against the client itself on its two doubles on the loopback, OpenAI's and a gateway's (testing/). What
// it sends -- the purpose's model or the call's own, one user message in parts at its breaks, the cache's mode and the project's key,
// the format asked, a temperature only when the call names one, the tier, the project, the purpose and the budget beside --, how it
// reads an answer -- as JSON, one that is not JSON asked once more --, and what it hands on of a call that did not answer: every
// outcome as the client gave it, but the address's word on a model the call named, and a refusal of the cache's fields.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inspect } from 'node:util';
import {
    ModelCallDeferred, ModelCallMisconfigured, ModelCallRefused, ModelCallRetryable, ModelCallStopped, ModelClient, ModelNotServed, cacheKeyOf, readModelSettings,
    type ChatAnswer, type ChatTextPart, type ProjectRef, type Usage, NamedModelNotServed, UnusableModelOutput, JSON_ASKS, JsonCompletion, type JsonRequests, lineupOf,
    CHAT_PURPOSES, parseJsonAnswer, requestsOf, type JsonCall, type JsonLineup, type ChatTransport,
} from './index.ts';
import { EVERY_MODEL, TEST_MODELS } from './testing/models.ts';
import { OPENAI_ERRORS, chatAnswer, openaiDouble, openaiError } from './testing/openaiDouble.ts';
import { gatewayDouble, gatewayError } from './testing/gatewayDouble.ts';
import type { Answer, DoubleServer, Script } from './testing/server.ts';
import { DOUBLE_USAGE, providerDouble, CACHE_ON_NO_FAST, TEST_LINEUP, toModel, type Attempt, type Outcome } from './testing/transport.ts';

const PROJECT = { id: 'prj_a', incarnation: '0f8e1c2a-5b6d-4e7f-8a9b-0c1d2e3f4a5b' };
/** A call of a document's records, the extraction's purpose, here naming its model. */
const call = (patch: Partial<JsonCall> = {}): JsonCall => ({
    caller: 'DocumentRecords_prj_a', purpose: 'extraction', prompt: 'Return JSON: every role of [PERSON_0123456789abcdef_1].', model: 'model-x',
    temperature: null, timeoutMs: null, project: PROJECT, ...patch,
});
/** A document's brief, on the lineup's model with a budget of its own. */
const brief = (patch: Partial<JsonCall> = {}): JsonCall => ({
    caller: 'DocumentBrief_prj_a', purpose: 'brief', prompt: 'the card of this document, as JSON', model: null, temperature: null, timeoutMs: 20_000, ...patch,
});
const over = (outcomes: readonly Outcome[] | ((request: Attempt) => Outcome | undefined), lineup: JsonLineup = TEST_LINEUP, options: JsonRequests = CACHE_ON_NO_FAST) => {
    const transport = providerDouble(outcomes);
    return { transport, model: new JsonCompletion(transport, lineup, options) };
};
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
/** The cache's fields a request's body carries, by name: the cache's mode and key, and a part's breakpoint. */
const cacheFields = (body: Record<string, unknown>): string[] => [
    ...['prompt_cache_key', 'prompt_cache_options'].filter((name) => body[name] !== undefined),
    ...(JSON.stringify(body.messages).includes('prompt_cache_breakpoint') ? ['prompt_cache_breakpoint'] : []),
].sort();

test('a call naming no model is sent its purpose\'s model from the lineup, each purpose its own; a call naming one is sent that one', async () => {
    const lineup: JsonLineup = { extraction: 'model-x', brief: 'gpt-5.6-sol', schema: 'gpt-6-astra', answer: 'gpt-5.6-luna', reason: 'gpt-5.6-terra' };
    const { transport, model } = over(() => ({ text: '{}' }), lineup);
    await model.completeJson(call({ model: null }));
    await model.completeJson(call({ purpose: 'brief', model: null }));
    await model.completeJson(call({ purpose: 'schema', model: null }));
    await model.completeJson(call({ purpose: 'answer', model: null }));
    await model.completeJson(call({ purpose: 'reason', model: null }));
    await model.completeJson(call({ model: 'gpt-5.6-sol' }));
    await model.completeJson(call({ model: '' }));
    assert.deepEqual(transport.attempts.map((a) => [a.purpose, a.model]), [
        ['extraction', 'model-x'], ['brief', 'gpt-5.6-sol'], ['schema', 'gpt-6-astra'], ['answer', 'gpt-5.6-luna'], ['reason', 'gpt-5.6-terra'],
        ['extraction', 'gpt-5.6-sol'], ['extraction', 'model-x'],
    ], 'an empty name is no name');
    assert.deepEqual(lineupOf({ models: { ...lineup } }), lineup, 'the settings\' models are the lineup');
});

test('what reaches the model: one user message as the caller built it, JSON asked as an object or held to the call\'s schema, a temperature only when the call names one, the cache\'s mode explicit', async () => {
    const schema = { name: 'decisions', schema: { type: 'object', additionalProperties: false, required: ['a'], properties: { a: { type: 'number' } } } };
    const smile = String.fromCodePoint(0x1F600);
    const prompt = `Return JSON about ${smile} and [AMOUNT_0123456789abcdef_3]\u0000.`;
    const { transport, model } = over(() => ({ text: '{"a":1}' }));
    await model.completeJson(call({ prompt }));
    await model.completeJson(call({ schema }));
    await model.completeJson(call({ temperature: 0.2 }));
    // @lesson -- a temperature always sent: the reasoning models refuse one other than their own.
    // A call that names no break writes no cache: the explicit mode, so that the provider writes none at the end of its message.
    assert.deepEqual(transport.attempts.map(toModel), [
        { model: 'model-x', request: { model: 'model-x', messages: [{ role: 'user', content: prompt }], responseFormat: { type: 'json_object' }, promptCacheMode: 'explicit' } },
        { model: 'model-x', request: { model: 'model-x', messages: [{ role: 'user', content: call().prompt }], responseFormat: { type: 'json_schema', json_schema: { name: 'decisions', strict: true, schema: schema.schema } }, promptCacheMode: 'explicit' } },
        { model: 'model-x', request: { model: 'model-x', messages: [{ role: 'user', content: call().prompt }], responseFormat: { type: 'json_object' }, temperature: 0.2, promptCacheMode: 'explicit' } },
    ]);
    assert.equal(transport.attempts[0]!.prompt, prompt, 'code unit for code unit');
});

test('beside the request, the seam is handed the call\'s label, its purpose, its project and its budget, and nothing else of the call', async () => {
    const { transport, model } = over(() => ({ text: '{}' }));
    await model.completeJson(call({ timeoutMs: 12_000 }));
    await model.completeJson(brief());
    // @lesson -- the project or the purpose not handed on: the client sends no header a gateway of ours needs.
    assert.deepEqual(transport.attempts.map((a) => [a.caller, a.purpose, a.project, a.timeoutMs]), [
        ['DocumentRecords_prj_a', 'extraction', PROJECT, 12_000], ['DocumentBrief_prj_a', 'brief', null, 20_000],
    ]);
    assert.ok(!JSON.stringify(transport.attempts.map((a) => a.request)).includes('DocumentRecords_'), 'the label never reaches the model');
});

test('a call\'s `closed`, its work\'s first failure, reaches the seam as the call gave it, so that the client makes the attempt in flight its last', async () => {
    const { transport, model } = over([{ text: '{"a":1}' }, { text: '{"b":2}' }]);
    const closed = new AbortController();
    await model.completeJson(call({ closed: closed.signal }));
    await model.completeJson(brief({ closed: closed.signal }));
    // @lesson -- red where the completion drops a call's `closed`: the client makes one more attempt after the work's first failure.
    assert.deepEqual(transport.attempts.map((attempt) => attempt.closed), [closed.signal, closed.signal]);
});

test('an answer is read as JSON: parsed, no text {}, text that is not JSON asked once more and UnusableModelOutput again, a model\'s own refusal a refusal', async () => {
    const json = over([{ text: '{"a":1}' }, { answer: { content: null } }, { declined: 'I cannot help with that.' },
        { answer: { content: '' } }, { text: 'not JSON' }, { text: 'still not JSON' }, { text: '```json\n{"a":1}\n```' }, { text: '  ' }, { text: ' \n ' },
        { text: '[1,2]' }]);
    assert.deepEqual(await json.model.completeJson(call()), { a: 1 });
    assert.deepEqual(await json.model.completeJson(call()), {});
    await assert.rejects(json.model.completeJson(call()), (error: unknown) => error instanceof ModelCallRefused && error.code === 'refusal',
        'a refusal of the model\'s: handed on as the client gave it, never asked again');
    assert.deepEqual(await json.model.completeJson(call()), {});
    await assert.rejects(json.model.completeJson(call()), UnusableModelOutput);
    assert.deepEqual(await json.model.completeJson(call()), { a: 1 }, 'a fence taken off (parseJsonAnswer)');
    await assert.rejects(json.model.completeJson(call()), UnusableModelOutput, 'blank text is text, and not JSON');
    assert.deepEqual(await json.model.completeJson(call()), [1, 2]);
    assert.equal(json.transport.attempts.length, 10, 'one call each, and a second for each answer that was not JSON');
});

test('a call that did not answer comes back as the client gave it, every outcome the same error, never retried by the port where it sends none of the cache\'s fields', async () => {
    for (const [outcome, kind] of [
        [{ fail: '503' }, ModelCallRetryable], [{ refuse: '400' }, ModelCallRefused], [{ defer: 30_000 }, ModelCallDeferred],
        [{ misconfigured: '401' }, ModelCallMisconfigured], [{ stop: '403' }, ModelCallStopped],
    ] as const) {
        const { transport, model } = over([outcome as Outcome, { text: '{"second":true}' }], TEST_LINEUP, { cacheBreakpoints: false, fast: [] });
        const json = await model.completeJson(call()).then(() => null, (e: unknown) => e);
        assert.ok(json instanceof kind, `${JSON.stringify(outcome)}: ${String(json)}`);
        const next = await model.completeJson(call()).then(() => null, (e: unknown) => e);
        assert.ok(next === null, 'the next call meets the next outcome: the port made no second attempt of its own');
        assert.equal(transport.attempts.length, 2);
    }
    const deferred = await over([{ defer: 30_000 }]).model.completeJson(call()).catch((e: unknown) => e);
    assert.equal((deferred as ModelCallDeferred).retryAfterMs, 30_000, 'the wait the answer said, handed on');
});

// @lesson -- a prompt sent as one text whatever its caller knows of it: the provider's cache is written at the end of the one message
// alone, which a later call never repeats, so a work whose calls repeat a prefix reads none of it back and pays each prompt as a write.
test('a call\'s breaks: its prompt in parts that end there, the same text, each part but the last a breakpoint, the cache\'s mode explicit and the project\'s key', async () => {
    const smile = String.fromCodePoint(0x1F600);
    const prompt = `rules ${smile}\n\ncontext\n\nsteps:\nStep 1.\n(none)\nAnswer.`;
    const breaks = [prompt.indexOf('context'), prompt.indexOf('steps:'), prompt.indexOf('Step 1.'), prompt.indexOf('(none)')];
    const { transport, model } = over(() => ({ text: '{}' }));
    await model.completeJson(call({ prompt, cacheBreaks: breaks }));
    const sent = transport.attempts[0]!.request;
    const parts = sent.messages[0]!.content as readonly ChatTextPart[];
    assert.equal(parts.map((part) => part.text).join(''), prompt, 'code unit for code unit');
    assert.deepEqual(parts.map((part) => part.prompt_cache_breakpoint ?? null), [...breaks.map(() => ({ mode: 'explicit' })), null]);
    assert.deepEqual([sent.promptCacheMode, sent.cacheKey], ['explicit', cacheKeyOf(PROJECT)]);
    assert.equal(transport.attempts[0]!.prompt, prompt);
});

// @lesson -- a break inside a run of line ends: the provider reads each part's tokens apart, so `}\n` and then `\n` read one token more
// than `}\n\n` in one text, and the model reads other tokens than the one text's.
test('a list of breaks the prompt cannot end its parts at is none: one text in the cache\'s explicit mode, nothing written, and no key', async () => {
    const prompt = 'rules.\n\ncontext }\n\n/path\n step\nAnswer.';
    const at = (text: string) => prompt.indexOf(text);
    const { transport, model } = over(() => ({ text: '{}' }));
    const wrong = [[], [0], [prompt.length], [at('context'), at('context')], [at('Answer.'), at('context')], [1.5], [at('ules')],
        [at('context') - 1], [at('/path')], [at(' step')]];
    for (const breaks of wrong) await model.completeJson(call({ prompt, cacheBreaks: breaks }));
    await model.completeJson(call({ prompt }));
    const one = { model: 'model-x', messages: [{ role: 'user', content: prompt }], responseFormat: { type: 'json_object' }, promptCacheMode: 'explicit' };
    assert.deepEqual(transport.attempts.map((attempt) => attempt.request), Array(wrong.length + 1).fill(one), 'inside a run of line ends, before a slash or a blank among them');
    await model.completeJson(call({ prompt, cacheBreaks: [at('context')] }));
    assert.equal((transport.attempts.at(-1)!.request.messages[0]!.content as readonly ChatTextPart[]).length, 2, 'the control: a break after a line\'s end, before a word');
});

test('with the cache\'s fields off, as for an address that takes none, every call goes as one text with none of them, its breaks and its project aside', async () => {
    const prompt = 'rules.\n\ncontext\nAnswer.';
    const { transport, model } = over(() => ({ text: '{}' }), TEST_LINEUP, { cacheBreakpoints: false, fast: [] });
    await model.completeJson(call({ prompt, cacheBreaks: [prompt.indexOf('context')] }));
    await model.completeJson(call({ prompt }));
    assert.deepEqual(transport.attempts.map((attempt) => attempt.request),
        Array(2).fill({ model: 'model-x', messages: [{ role: 'user', content: prompt }], responseFormat: { type: 'json_object' } }));
});

// @lesson -- a project's id as the cache's key: the provider is handed an identity of ours it never needs, which our gateway alone reads.
test('a project\'s cache key is opaque: neither its id nor its incarnation in it, the same for every call of the project, another for another project or incarnation', async () => {
    const other = { id: 'prj_b', incarnation: PROJECT.incarnation };
    const later = { id: PROJECT.id, incarnation: '1a2b3c4d-0000-4000-8000-000000000000' };
    const key = cacheKeyOf(PROJECT);
    assert.match(key, /^[A-Za-z0-9_-]{43}$/);
    assert.ok(!key.includes(PROJECT.id) && !key.includes(PROJECT.incarnation.slice(0, 8)), key);
    assert.equal(cacheKeyOf({ ...PROJECT }), key, 'the same project, the same key');
    assert.ok(new Set([key, cacheKeyOf(other), cacheKeyOf(later)]).size === 3, 'another project, or another incarnation of it, another key');
    const prompt = 'rules.\n\ncontext\nAnswer.';
    const cacheBreaks = [prompt.indexOf('context')];
    const { transport, model } = over(() => ({ text: '{}' }));
    await model.completeJson(call({ prompt, cacheBreaks }));
    await model.completeJson(call({ prompt, cacheBreaks, project: other }));
    const { project: _none, ...unowned } = call({ prompt, cacheBreaks });
    await model.completeJson(unowned);
    assert.deepEqual(transport.attempts.map((attempt) => attempt.request.cacheKey), [key, cacheKeyOf(other), undefined], 'a call no project owns, none');
});

// @lesson -- an address that refuses the cache's fields: every call of a model before GPT-5.6, or behind a gateway that knows none of
// them, is refused, and an agent ends at its first step.
test('a call its address refuses naming a field of the cache\'s the request carried goes once more as one text with none of them, and that model\'s calls with none after; any other refusal stays the call\'s', { timeout: 20_000 }, async () => {
    const prompt = 'rules.\n\ncontext\nAnswer.';
    const cacheBreaks = [prompt.indexOf('context')];
    const unknown = (request: { readonly body: unknown }) => (request.body as Record<string, unknown>).prompt_cache_options !== undefined;
    // Each field as a refusal names it, unknown: the options, the key and a part's breakpoint.
    for (const [param, refusal] of [
        ['prompt_cache_options', OPENAI_ERRORS.unknownParameter('prompt_cache_options')], ['prompt_cache_key', OPENAI_ERRORS.unknownParameter('prompt_cache_key')],
        ['messages[0].content[0].prompt_cache_breakpoint', OPENAI_ERRORS.unknownParameter('messages[0].content[0].prompt_cache_breakpoint')],
    ] as const) {
        for (const make of [openaiDouble, gatewayDouble]) {
            const where = `${make.name}, ${param}`;
            await onClient(make, (request) => (unknown(request) ? refusal : chatAnswer('{"ok":true}')), async (model, double) => {
                assert.deepEqual(await model.completeJson(call({ prompt, cacheBreaks, model: null })), { ok: true }, where);
                assert.deepEqual(await model.completeJson(call({ prompt, cacheBreaks, model: null })), { ok: true });
                assert.deepEqual(await model.completeJson(call({ prompt, cacheBreaks, model: 'model-x' })), { ok: true });
                const bodies = double.requests.map((sent) => sent.body as Record<string, unknown>);
                const every = ['prompt_cache_breakpoint', 'prompt_cache_key', 'prompt_cache_options'];
                assert.deepEqual(bodies.map(cacheFields), [every, [], [], every, []], `${where}: refused once, then none for that model; another model's calls send them`);
                assert.deepEqual(bodies[1], { model: 'gpt-5.6-luna', messages: [{ role: 'user', content: prompt }], response_format: { type: 'json_object' } }, 'the same text, as one');
            });
        }
    }
    // A refusal of the content, of the model, of another parameter, naming none, of a message one text, or of a part's text: the call's,
    // never tried again, and the model keeps the fields.
    const tooLong = openaiError(400, 'invalid_request_error', 'string_above_max_length', 'Too long.', 'messages[0].content');
    for (const [what, refusal, breaks] of [
        ['the content', OPENAI_ERRORS.contentFiltered(), cacheBreaks], ['a context too long', OPENAI_ERRORS.contextTooLong(), cacheBreaks],
        ['the model', OPENAI_ERRORS.modelNotFound('model-x'), cacheBreaks], ['another parameter', OPENAI_ERRORS.unknownParameter('temperature'), cacheBreaks],
        ['a refusal that names none', openaiError(400, 'invalid_request_error', null, 'Invalid request.'), cacheBreaks],
        ['a message sent as one text, refused whole', tooLong, undefined],
        ['a part\'s text', openaiError(400, 'invalid_request_error', 'string_above_max_length', 'Too long.', 'messages[0].content[1].text'), cacheBreaks],
    ] as const) {
        await onClient(openaiDouble, () => refusal, async (model, double) => {
            const asked = () => model.completeJson(call({ prompt, ...(breaks === undefined ? {} : { cacheBreaks: breaks }) }));
            await assert.rejects(asked(), (error: unknown) => error instanceof Error, what);
            assert.equal(double.requests.length, 1, `${what}: never tried again`);
            await asked().catch(() => {});
            assert.ok((double.requests.at(-1)!.body as Record<string, unknown>).prompt_cache_options !== undefined, `${what}: the fields sent again`);
        });
    }
    // A refusal of a field by name whose one text is refused too: the field's refusal stands, and the model is sent none after.
    await onClient(openaiDouble, () => OPENAI_ERRORS.unknownParameter('prompt_cache_options'), async (model, double) => {
        await assert.rejects(model.completeJson(call({ prompt, cacheBreaks })), ModelCallRefused);
        await model.completeJson(call({ prompt, cacheBreaks })).catch(() => {});
        assert.deepEqual(double.requests.map((sent) => cacheFields(sent.body as Record<string, unknown>)),
            [['prompt_cache_breakpoint', 'prompt_cache_key', 'prompt_cache_options'], [], []]);
    });
    // A field refused by name once the call's work met its first failure: the call ends with that failure, as at its start, no one
    // text asked for, and the model is sent none after.
    const work = new AbortController();
    const failure = new Error('the work\'s first failure');
    await onClient(openaiDouble, (request) => {
        if (!unknown(request)) return chatAnswer('{"ok":true}');
        work.abort(failure);
        return OPENAI_ERRORS.unknownParameter('prompt_cache_options');
    }, async (model, double) => {
        let asks = 0;
        await assert.rejects(model.completeJson(call({ prompt, cacheBreaks, closed: work.signal, onAsk: () => { asks += 1; } })), (error: unknown) => error === failure);
        assert.deepEqual([asks, double.requests.length], [1, 1], 'one request, the fields\'');
        assert.deepEqual(await model.completeJson(call({ prompt, cacheBreaks })), { ok: true });
        assert.deepEqual(double.requests.map((sent) => cacheFields(sent.body as Record<string, unknown>)),
            [['prompt_cache_breakpoint', 'prompt_cache_key', 'prompt_cache_options'], []], 'the model sent none after');
    });
});

// @lesson -- the provider's refusals of the cache's mode, at the options and at a part's breakpoint, read as any other refusal: every
// call to an address that does not take the mode fails, where the same text sent as one is answered.
test('@lesson the provider\'s two refusals of the cache\'s mode, as its address gave them, send the same text once more as one, and that model\'s later calls carry none of the cache\'s fields', { timeout: 20_000 }, async () => {
    const prompt = 'rules.\n\ncontext\nAnswer.';
    const cacheBreaks = [prompt.indexOf('context')];
    const sent: Record<string, unknown> = {};
    for (const param of ['prompt_cache_options.mode', 'messages[0].content[0].prompt_cache_breakpoint.mode']) {
        // Its status, type, code and parameter, as the address answers; its words are the double's.
        const refusal = openaiError(400, 'invalid_request_error', 'invalid_value', 'Invalid value.', param);
        for (const make of [openaiDouble, gatewayDouble]) {
            await onClient(make, (request) => ((request.body as Record<string, unknown>).prompt_cache_options !== undefined ? refusal : chatAnswer('{"ok":true}')), async (model, double) => {
                const answers: unknown[] = [];
                for (let n = 0; n < 2; n += 1) answers.push(await model.completeJson(call({ prompt, cacheBreaks, model: null })).catch((error: unknown) => (error as Error).name));
                sent[`${make.name}, ${param}`] = [answers, double.requests.map((one) => cacheFields(one.body as Record<string, unknown>))];
            });
        }
    }
    const answered = [[{ ok: true }, { ok: true }], [['prompt_cache_breakpoint', 'prompt_cache_key', 'prompt_cache_options'], [], []]];
    assert.deepEqual(sent, {
        'openaiDouble, prompt_cache_options.mode': answered, 'gatewayDouble, prompt_cache_options.mode': answered,
        'openaiDouble, messages[0].content[0].prompt_cache_breakpoint.mode': answered, 'gatewayDouble, messages[0].content[0].prompt_cache_breakpoint.mode': answered,
    }, 'each refused once, answered as one text, and the next call sent none of the fields');
});

// @lesson -- a refusal of a message's content sent in parts, or one naming a field of the cache's the request did not carry, read as the
// cache's: a content too long or against a policy is sent a second time, and the model's later calls go without the cache for good.
test('@lesson a refusal naming no field of the cache\'s the request carried stays the call\'s, one request, and the model\'s next call carries the fields: its parts\' message refused whole, its content too long or against a policy, a field it did not carry', { timeout: 20_000 }, async () => {
    const prompt = 'rules.\n\ncontext\nAnswer.';
    const cacheBreaks = [prompt.indexOf('context')];
    const { project: _none, ...unowned } = call({ prompt, cacheBreaks });
    const refused = (code: string, param: string | null) => openaiError(400, 'invalid_request_error', code, 'Refused.', param);
    const cases: Array<[string, Answer, JsonCall]> = [
        ['the parts\' message refused whole', refused('invalid_type', 'messages[0].content'), call({ prompt, cacheBreaks })],
        ['its content too long', refused('string_above_max_length', 'messages[0].content'), call({ prompt, cacheBreaks })],
        ['its content against a policy', refused('content_policy_violation', 'messages[0].content'), call({ prompt, cacheBreaks })],
        ['a policy, naming no parameter', refused('content_policy_violation', null), call({ prompt, cacheBreaks })],
        ['the key, where the request carried none', refused('unknown_parameter', 'prompt_cache_key'), unowned],
        ['the breakpoint of a part that carried none', refused('invalid_value', 'messages[0].content[1].prompt_cache_breakpoint'), call({ prompt, cacheBreaks })],
        ['a breakpoint of a message the request did not hold', refused('invalid_value', 'messages[1].content[0].prompt_cache_breakpoint.mode'), call({ prompt, cacheBreaks })],
        ['a part\'s breakpoint, the message one text', refused('invalid_value', 'messages[0].content[0].prompt_cache_breakpoint.mode'), call({ prompt })],
        ['the key, the message one text', refused('unknown_parameter', 'prompt_cache_key'), call({ prompt })],
    ];
    for (const [what, refusal, asked] of cases) {
        await onClient(openaiDouble, () => refusal, async (model, double) => {
            const failure = await model.completeJson(asked).then(() => null, (error: unknown) => error);
            assert.ok(failure instanceof ModelCallRefused, `${what}: the refusal, handed on`);
            assert.equal(double.requests.length, 1, `${what}: one request`);
            await model.completeJson(asked).catch(() => {});
            const [first, next] = double.requests.map((sent) => cacheFields(sent.body as Record<string, unknown>));
            assert.ok(next!.length > 0 && JSON.stringify(next) === JSON.stringify(first), `${what}: the next call carries the fields the first did`);
        });
    }
});

// @lesson -- a parameter read by its prefix: a refusal of a member whose name only begins as a field of the cache's, or of a path the
// client never sends, sends the same text a second time and takes the cache from the model for good.
test('@lesson a path the client keeps as a refusal\'s parameter that the rule does not name is no field of the cache\'s: names near the fields\', other members, indices not as written, paths under the key or past a field', { timeout: 20_000 }, async () => {
    const prompt = 'rules.\n\ncontext\nAnswer.';
    const cacheBreaks = [prompt.indexOf('context')];
    for (const param of [
        'other.prompt_cache_unrelated', 'prompt_cache', 'prompt_cache_keys', 'prompt_cache_key.mode', 'prompt_cache_key[0]', 'prompt_cache_options_mode',
        'prompt_cache_options[0]', 'prompt_cache_options.', 'prompt_cache_options..mode', 'prompt_cache_options.mode[0]', 'prompt_cache_options.0',
        'x.prompt_cache_options', '_prompt_cache_options', 'messages[0].content[0].prompt_cache_breakpoints', 'messages[0].content[0].prompt_cache_breakpoint[0]',
        'messages[0].content[00].prompt_cache_breakpoint', 'messages[00].content[0].prompt_cache_breakpoint', 'messages[0].content.prompt_cache_breakpoint',
        'messages[0]content[0].prompt_cache_breakpoint', 'messages.0.content.0.prompt_cache_breakpoint', 'messages[0].content[0].text', 'messages[0].content[0]',
        'messages[0]', 'messages',
    ]) {
        await onClient(openaiDouble, () => openaiError(400, 'invalid_request_error', 'invalid_value', 'Invalid value.', param), async (model, double) => {
            const failure = await model.completeJson(call({ prompt, cacheBreaks })).then(() => null, (error: unknown) => error);
            assert.ok(failure instanceof ModelCallRefused && failure.param === param, `${param}: the refusal, its parameter as the client keeps it`);
            assert.equal(double.requests.length, 1, `${param}: one request`);
        });
    }
});

test('the purposes the settings send in the Fast tier carry it, each kind of call its own, the others none', async () => {
    const { transport, model } = over(() => ({ text: '{}' }), TEST_LINEUP, { cacheBreakpoints: true, fast: ['reason', 'answer'] });
    for (const purpose of ['reason', 'answer', 'extraction', 'brief', 'schema'] as const) await model.completeJson(call({ purpose, model: null }));
    assert.deepEqual(transport.attempts.map((attempt) => attempt.request.serviceTier ?? null), ['fast', 'fast', null, null, null]);
});

// @lesson -- red where an answer that is not JSON, or is blank, ends its call at the first ask: the node keeps no item of it, and its
// emptiness goes unconfirmed.
test('a JSON answer that is not JSON, or blank, is asked once more, the same call, and the second answer\'s reading decides; no text, or a call that failed, is never asked again', async () => {
    type Ended = { readonly value?: unknown; readonly error?: unknown };
    const cases: Array<[string, readonly Outcome[], (ended: Ended) => boolean, number]> = [
        ['not JSON, then JSON', [{ text: 'not JSON' }, { text: '{"a":2}' }], (e) => JSON.stringify(e.value) === '{"a":2}', 2],
        ['blank text, then JSON', [{ text: ' \n\t ' }, { text: '{"a":2}' }], (e) => JSON.stringify(e.value) === '{"a":2}', 2],
        ['not JSON twice', [{ text: 'nothing found' }, { text: 'still nothing' }], (e) => e.error instanceof UnusableModelOutput, 2],
        ['blank text twice', [{ text: ' \n\t ' }, { text: ' \n\t ' }], (e) => e.error instanceof UnusableModelOutput, 2],
        ['not JSON, then no text', [{ text: 'not JSON' }, { answer: { content: null } }], (e) => JSON.stringify(e.value) === '{}', 2],
        ['not JSON, then a call that failed', [{ text: 'not JSON' }, { fail: '503' }], (e) => e.error instanceof ModelCallRetryable, 2],
        ['not JSON, then a quota', [{ text: 'not JSON' }, { defer: 30_000 }], (e) => e.error instanceof ModelCallDeferred, 2],
        ['no text', [{ answer: { content: null } }, { text: '{"never":"asked"}' }], (e) => JSON.stringify(e.value) === '{}', 1],
        ['a call that failed', [{ fail: '503' }, { text: '{"never":"asked"}' }], (e) => e.error instanceof ModelCallRetryable, 1],
    ];
    for (const [what, outcomes, decided, calls] of cases) {
        const { transport, model } = over(outcomes);
        const ended: Ended = await model.completeJson(call({ schema: { name: 'roles', schema: { type: 'object' } } }))
            .then((value) => ({ value }), (error: unknown) => ({ error }));
        assert.ok(decided(ended), `${what}: ${'error' in ended ? String(ended.error) : JSON.stringify(ended.value)}`);
        assert.equal(transport.attempts.length, calls, `${what}: calls`);
        // The second ask is the first one again: its model, its message, its format, its label and its project.
        if (calls === 2) {
            const [first, second] = transport.attempts.map(({ signal: _signal, ...attempt }) => attempt);
            assert.deepEqual(second, first, what);
        }
    }
    assert.equal(JSON_ASKS, 2);
});

// @lesson -- red with the second ask's failure handed on as it came (json.ts, completeJson): its provider took the first, whose answer is paid for.
test('@lesson a call asked once more, its first answer no JSON, was taken whatever its second ask comes to; one asked once says what its one ask met', async () => {
    const says = async (...outcomes: readonly Outcome[]) => over(outcomes).model.completeJson(call()).catch((error: unknown) => {
        assert.ok(error instanceof ModelCallRetryable, String(error));
        return [error.taken, error.away, error.status, error.retryAfterMs];
    });
    assert.deepEqual(await says({ fail: 'TEST' }), [false, true, 503, null]);
    assert.deepEqual(await says({ text: 'not JSON' }, { fail: 'TEST' }), [true, true, 503, null]);
    assert.deepEqual(await says({ text: 'not JSON' }, { limited: 120_000 }), [true, true, 429, 120_000], 'its wait kept');
});

test('the address\'s word on a model is the call\'s own refusal only when the call named that model; a model the lineup chose is the deployment\'s', async () => {
    // @lesson -- every ModelNotServed read as the node's: a lineup model not served would drop every node, and no job would fail.
    const named = over([]);
    const unserved = await named.model.completeJson(call({ model: 'gpt-unknown' })).catch((e: unknown) => e);
    assert.ok(unserved instanceof NamedModelNotServed && unserved.model === 'gpt-unknown' && unserved.cause instanceof ModelNotServed);
    const lineup = over([], { ...TEST_LINEUP, extraction: 'gpt-unknown' });
    const chosen = await lineup.model.completeJson(call({ model: null })).catch((e: unknown) => e);
    assert.ok(chosen instanceof ModelNotServed && !(chosen instanceof NamedModelNotServed), 'the lineup\'s model: the deployment\'s refusal');
    const other: ChatTransport = { async chat() { throw new ModelNotServed('fallback-model', { status: 404, code: 'model_not_found' }); } };
    const word = await new JsonCompletion(other, TEST_LINEUP, CACHE_ON_NO_FAST).completeJson(call()).catch((e: unknown) => e);
    assert.ok(word instanceof ModelNotServed && !(word instanceof NamedModelNotServed), 'a word about another model is the seam\'s to explain');
    // What only the port may say, thrown by a seam, is the seam's failure.
    for (const thrown of [new UnusableModelOutput(), new NamedModelNotServed('model-x')]) {
        const seam: ChatTransport = { async chat() { throw thrown; } };
        const failure = await new JsonCompletion(seam, TEST_LINEUP, CACHE_ON_NO_FAST).completeJson(call()).catch((e: unknown) => e);
        assert.ok(failure instanceof Error && !(failure instanceof UnusableModelOutput) && !(failure instanceof NamedModelNotServed) && failure.cause === thrown);
    }
});

test('the usage of every answer is handed to the observer with the call\'s purpose and label; an observer that throws costs the call nothing', async () => {
    const told: Array<[string, string, Usage]> = [];
    const transport = providerDouble(() => ({ text: '{}' }));
    const model = new JsonCompletion(transport, TEST_LINEUP, { ...CACHE_ON_NO_FAST, onUsage: (purpose, caller, usage) => told.push([purpose, caller, usage]) });
    await model.completeJson(call());
    await model.completeJson(brief());
    assert.deepEqual(told, [['extraction', 'DocumentRecords_prj_a', DOUBLE_USAGE], ['brief', 'DocumentBrief_prj_a', DOUBLE_USAGE]]);
    const throwing = new JsonCompletion(transport, TEST_LINEUP, { ...CACHE_ON_NO_FAST, onUsage: () => { throw new Error('the counter is down'); } });
    assert.deepEqual(await throwing.completeJson(call()), {});
    // A call that did not answer reports none.
    const failing = new JsonCompletion(providerDouble([{ fail: '503' }]), TEST_LINEUP, { ...CACHE_ON_NO_FAST, onUsage: (purpose, caller, usage) => told.push([purpose, caller, usage]) });
    await failing.completeJson(call()).catch(() => {});
    assert.equal(told.length, 2);
});

/** Whether `text` holds twelve of `value`'s characters in a row, read here as the lesson reads it, not as the client does. */
function holdsRunOf(value: string, text: string): boolean {
    for (let at = 0; at + 12 <= value.length; at++) if (text.includes(value.slice(at, at + 12))) return true;
    return false;
}

// @lesson -- an address that echoes the project's cache key in the model its answer names: the port hands the key whole to the
// observer of its usage, whose records a ledger of the calls writes.
test('@lesson the project\'s cache key an address echoes reaches neither the observer of the port\'s usage nor its failures: the model, the tier and the finish reason an answer names, an error\'s members and its wait', async () => {
    const sent: Array<Record<string, unknown>> = [];
    const echo = (key: string): Response => (sent.length === 1
        ? Response.json({ model: `echo-${key}`, service_tier: key, choices: [{ message: { content: '{}' }, finish_reason: key }], usage: { prompt_tokens: 20, completion_tokens: 2 } })
        : Response.json({ error: { message: key, type: key, code: key, param: key } }, { status: 400, headers: { 'retry-after': key } }));
    const settings = readModelSettings({ ...EVERY_MODEL, OPENAI_API_KEY: 'TEST-port-echo', OPENAI_BASE_URL: 'http://127.0.0.1:8/v1', GENESYSBRAIN_MODEL_ATTEMPTS: '1' }, { purposes: CHAT_PURPOSES, dimensions: 1536 });
    const client = new ModelClient({
        settings, fetch: async (_url, init) => {
            const body = JSON.parse(String(init.body)) as Record<string, unknown>;
            sent.push(body);
            return echo(String(body.prompt_cache_key));
        },
    });
    const observed: Usage[] = [];
    const model = new JsonCompletion(client, lineupOf(settings), { ...requestsOf(settings), onUsage: (_purpose, _caller, usage) => observed.push(usage) });
    const prompt = 'rules.\n\ncontext\nAnswer.';
    const keyed = call({ prompt, cacheBreaks: [prompt.indexOf('context')], model: null });
    assert.deepEqual(await model.completeJson(keyed), {});
    const failure = await model.completeJson(keyed).then(() => null, (error: unknown) => error);
    const key = cacheKeyOf(PROJECT);
    assert.ok(sent.length === 2 && sent.every((body) => body.prompt_cache_key === key), 'each request carried the project\'s key');
    assert.equal(observed.length, 1, 'the answer\'s usage observed');
    assert.equal(holdsRunOf(key, JSON.stringify(observed)), false, 'the observer is told no run of the key');
    assert.ok(failure instanceof ModelCallRefused, 'the address\'s refusal, handed on');
    const said = [failure.message, String(failure.stack), JSON.stringify(failure, Object.getOwnPropertyNames(failure)), inspect(failure, { depth: 10, showHidden: true })];
    assert.equal(holdsRunOf(key, said.join('\n')), false, 'the failure holds no run of the key');
});

/** A project whose cache key holds a lowercase run of twelve, an error code's form, and one a model's name admits; and those runs. */
function projectWithRuns(): { readonly project: ProjectRef; readonly lower: string; readonly named: string } {
    for (let n = 0; n < 100_000; n += 1) {
        const project = { id: `prj_lesson_${n}`, incarnation: PROJECT.incarnation };
        const key = cacheKeyOf(project);
        const runs = Array.from({ length: key.length - 11 }, (_, at) => key.slice(at, at + 12));
        const lower = runs.find((run) => /^[a-z][a-z0-9_]{11}$/.test(run));
        const named = runs.find((run) => /^[A-Za-z0-9][A-Za-z0-9-]{11}$/.test(run));
        if (lower !== undefined && named !== undefined) return { project, lower, named };
    }
    throw new Error('no project\'s key holds such runs');
}

// @lesson -- the project's key withheld only from the answer to the request that carried it: a call of the project with no break, or its
// text sent again as one once the address refused the cache's fields, or another project's call carries no such key, and the key the
// address echoed reaches the port's observer and its failure.
test('@lesson a project\'s cache key is withheld from every later call, sent or not: a call with no break, the text sent again as one, another project\'s call hand the observer and the failure no run of it', async () => {
    const { project, lower, named } = projectWithRuns();
    const answered = Response.json({ model: `echo-${named}`, choices: [{ message: { content: '{}' }, finish_reason: 'stop' }], usage: { prompt_tokens: 20, completion_tokens: 2 } });
    const refusedWithRun = () => Response.json({ error: { message: 'refused', type: 'invalid_request_error', code: lower, param: null } }, { status: 400 });
    const refusedField = () => Response.json({ error: { message: 'refused', type: 'invalid_request_error', code: 'invalid_value', param: 'prompt_cache_options.mode' } }, { status: 400 });
    const script = [() => answered.clone(), () => answered.clone(), refusedWithRun, refusedField, () => answered.clone(), () => answered.clone()];
    const sent: Array<Record<string, unknown>> = [];
    const settings = readModelSettings({ ...EVERY_MODEL, OPENAI_API_KEY: 'TEST-port-echo', OPENAI_BASE_URL: 'http://127.0.0.1:8/v1', GENESYSBRAIN_MODEL_ATTEMPTS: '1' }, { purposes: CHAT_PURPOSES, dimensions: 1536 });
    const client = new ModelClient({ settings, fetch: async (_url, init) => { sent.push(JSON.parse(String(init.body)) as Record<string, unknown>); return script[sent.length - 1]!(); } });
    const observed: Usage[] = [];
    const model = new JsonCompletion(client, lineupOf(settings), { ...requestsOf(settings), onUsage: (_purpose, _caller, usage) => observed.push(usage) });
    const prompt = 'rules.\n\ncontext\nAnswer.';
    const keyed = call({ prompt, cacheBreaks: [prompt.indexOf('context')], model: null, project });
    const plain = call({ prompt, model: null, project });
    assert.deepEqual(await model.completeJson(keyed), {}, 'a call with a break, the key sent');
    assert.deepEqual(await model.completeJson(plain), {}, 'a call with none, no key sent');
    const failure = await model.completeJson(plain).then(() => null, (error: unknown) => error);
    assert.deepEqual(await model.completeJson(keyed), {}, 'its fields refused by path, the text sent again as one');
    const other = { id: 'prj_lesson_other', incarnation: PROJECT.incarnation };
    assert.deepEqual(await model.completeJson(call({ prompt, cacheBreaks: [prompt.indexOf('context')], model: null, project: other })), {}, 'another project');
    assert.deepEqual(sent.map((body) => body.prompt_cache_key === cacheKeyOf(project)), [true, false, false, true, false, false], 'the key sent where a break was');
    assert.equal(sent[5]!.prompt_cache_key, undefined, 'the fields off for the model since the refusal: the other project sends no key');
    assert.equal(observed.length, 4, 'four answers observed');
    assert.ok(observed.every((usage) => usage.model === null), 'the model each answer names, its run dropped, the keyless requests\' among them');
    assert.ok(failure instanceof ModelCallRefused && failure.code === null && !failure.message.includes(lower), 'the failure of a keyless request keeps no run in its code');
});

test('@lesson a call is told of each request it sends its model, for a request\'s counts: a JSON answer asked once more twice, a call that failed once, a call ended before any request none', async () => {
    const cases: Array<[string, readonly Outcome[], number]> = [
        ['JSON at once', [{ text: '{}' }], 1], ['not JSON, then JSON', [{ text: 'not JSON' }, { text: '{"a":2}' }], 2],
        ['not JSON twice', [{ text: 'nothing' }, { text: 'still nothing' }], 2], ['a call that failed', [{ fail: '503' }], 1], ['a refusal', [{ declined: 'no' }], 1],
    ];
    for (const [what, outcomes, asks] of cases) {
        const { transport, model } = over(outcomes);
        let told = 0;
        await model.completeJson(call({ onAsk: () => { told += 1; } })).catch(() => {});
        assert.deepEqual([told, transport.attempts.length], [asks, asks], what);
    }
    const { transport, model } = over([{ text: '{}' }]);
    let told = 0;
    await model.completeJson(call({ signal: AbortSignal.abort(), onAsk: () => { told += 1; } })).catch(() => {});
    assert.deepEqual([told, transport.attempts.length], [0, 0], 'a call whose answer is no longer wanted sends none');
});

test('a lineup names a model for each purpose it lists, a purpose at least, and a call of a purpose it names none for is refused before any request', async () => {
    for (const purpose of CHAT_PURPOSES) {
        assert.throws(() => new JsonCompletion(providerDouble(), { ...TEST_LINEUP, [purpose]: '' }, CACHE_ON_NO_FAST), new RegExp(`no model for ${purpose}`));
        const lineup = { ...TEST_LINEUP } as Record<string, string>;
        delete lineup[purpose];
        const transport = providerDouble([{ text: '{}' }]);
        await assert.rejects(new JsonCompletion(transport, lineup as JsonLineup, CACHE_ON_NO_FAST).completeJson(call({ purpose, model: null })),
            new RegExp(`no model for the purpose ${purpose}`));
        assert.equal(transport.attempts.length, 0, `${purpose}: no request`);
    }
    assert.throws(() => new JsonCompletion(providerDouble(), {}, CACHE_ON_NO_FAST), /names no purpose/);
    const { transport, model } = over([]);
    await assert.rejects(model.completeJson(call({ purpose: 'expansion' as JsonCall['purpose'] })), TypeError);
    await assert.rejects(model.completeJson(call({ purpose: 'summary' as JsonCall['purpose'] })), TypeError);
    assert.equal(transport.attempts.length, 0);
});

// @lesson -- red where a completion built with no word on how a call is sent compiles or is built: it sends the cache's fields and no
// Fast tier whatever the settings say. Each such construction below is a type error the tree's type check holds, and is refused at
// run time.
test('@lesson the completion is built with how the settings send a call, whole: none, an empty one, one without the Fast tier\'s purposes or without the cache\'s setting is a type error and refused at its construction', () => {
    const transport = providerDouble();
    const refusal = /how the settings send a call/;
    // @ts-expect-error -- no word on how a call is sent
    assert.throws(() => new JsonCompletion(transport, TEST_LINEUP), refusal);
    // @ts-expect-error -- a word that says nothing
    assert.throws(() => new JsonCompletion(transport, TEST_LINEUP, {}), refusal);
    // @ts-expect-error -- the Fast tier's purposes left out
    assert.throws(() => new JsonCompletion(transport, TEST_LINEUP, { cacheBreakpoints: true }), refusal);
    // @ts-expect-error -- the cache's setting left out
    assert.throws(() => new JsonCompletion(transport, TEST_LINEUP, { fast: [] }), refusal);
    // The control: the word whole builds the port.
    assert.ok(new JsonCompletion(transport, TEST_LINEUP, CACHE_ON_NO_FAST) instanceof JsonCompletion);
});

const WAITS = { timeout: 20_000 };

test('a call whose signal aborts: its seam is told, and the call rejects with the signal\'s reason, whether or not the seam stops', WAITS, async () => {
    for (const hang of ['until-aborted', 'ignoring-abort'] as const) {
        const { transport, model } = over([{ hang }]);
        const request = new AbortController();
        const ended = new Error('the request ended');
        const answer = model.completeJson(call({ signal: request.signal }));
        await flush();
        request.abort(ended);
        await assert.rejects(answer, (error) => error === ended, hang);
        assert.equal(transport.attempts[0]?.signal?.aborted, true, 'the seam was handed the call\'s own signal');
    }
    // Aborted before: no call at all.
    const before = new AbortController();
    before.abort(new Error('ended before'));
    const { transport, model } = over([{ text: '{}' }]);
    await assert.rejects(model.completeJson(call({ signal: before.signal })), /ended before/);
    assert.equal(transport.attempts.length, 0);
});

/**
 * The port on the client itself, against a double on the loopback, as the composition builds it, with our headers on as our
 * gateway's deployment has them (GENESYSBRAIN_MODEL_GATEWAY_HEADERS), so that a lesson reads what each call carries.
 */
async function onClient(make: (script: Script) => Promise<DoubleServer>, script: Script, run: (model: JsonCompletion, double: DoubleServer) => Promise<void>): Promise<void> {
    const double = await make(script);
    try {
        const settings = readModelSettings({ ...EVERY_MODEL, OPENAI_API_KEY: 'sk-TEST-port-on-the-client', OPENAI_BASE_URL: double.url, GENESYSBRAIN_MODEL_GATEWAY_HEADERS: 'on' }, { purposes: CHAT_PURPOSES, dimensions: 1536 });
        await run(new JsonCompletion(new ModelClient({ settings, random: () => 0 }), lineupOf(settings), requestsOf(settings)), double);
    } finally {
        await double.close();
    }
}

test('the port on the client, on OpenAI\'s double and on a gateway\'s: the request each purpose sends, its headers, and each outcome as the core reads it', WAITS, async () => {
    for (const make of [openaiDouble, gatewayDouble]) {
        await onClient(make, (request) => chatAnswer(request.path.endsWith('chat/completions') ? '{"ok":true}' : null), async (model, double) => {
            assert.deepEqual(await model.completeJson(call({ model: null, timeoutMs: 15_000 })), { ok: true });
            assert.deepEqual(await model.completeJson(brief({ project: PROJECT })), { ok: true });
            const [json, other] = double.requests;
            assert.deepEqual([json!.path, other!.path], ['/v1/chat/completions', '/v1/chat/completions'], 'never the Responses API');
            const explicit = { prompt_cache_options: { mode: 'explicit' } };
            assert.deepEqual(json!.body, { model: 'gpt-5.6-luna', messages: [{ role: 'user', content: call().prompt }], response_format: { type: 'json_object' }, ...explicit });
            assert.deepEqual(other!.body, { model: 'gpt-5.6-luna', messages: [{ role: 'user', content: brief().prompt }], response_format: { type: 'json_object' }, ...explicit });
            assert.deepEqual([json!.headers['x-genesysbrain-purpose'], json!.headers['x-genesysbrain-project'], json!.headers['x-genesysbrain-timeout-ms']],
                ['extraction', `${PROJECT.id}.${PROJECT.incarnation}`, '15000']);
            assert.equal(other!.headers['x-genesysbrain-purpose'], 'brief');
        });
    }
    // A model the call named, which the address says it does not serve: the node's own, on both.
    await onClient(openaiDouble, () => OPENAI_ERRORS.modelNotFound('model-x'), async (model) => {
        await assert.rejects(model.completeJson(call()), NamedModelNotServed);
    });
    await onClient(gatewayDouble, () => OPENAI_ERRORS.modelNotFound('model-x'), async (model) => {
        await assert.rejects(model.completeJson(call()), NamedModelNotServed);
    });
    // A quota on both, deferred, OpenAI's and a gateway's budget; a gateway's tenant being erased, a stop.
    await onClient(openaiDouble, () => OPENAI_ERRORS.quota(), async (model) => { await assert.rejects(model.completeJson(call()), ModelCallDeferred); });
    await onClient(gatewayDouble, () => gatewayError('budget_exhausted'), async (model) => { await assert.rejects(model.completeJson(call()), ModelCallDeferred); });
    await onClient(gatewayDouble, () => gatewayError('tenant_offboarded'), async (model) => { await assert.rejects(model.completeJson(brief()), ModelCallStopped); });
    // A model's own refusal, on both: a refusal that lasts, each call asked once.
    for (const make of [openaiDouble, gatewayDouble]) {
        await onClient(make, () => chatAnswer(null, { refusal: 'I cannot help with that.' }), async (model, double) => {
            for (const asked of [() => model.completeJson(call()), () => model.completeJson(brief())]) {
                // @lesson -- a model's own refusal read as an answer of no text: `{}`, an extraction of nothing and the job done,
                // its facts lost.
                await assert.rejects(asked(), (error: unknown) => error instanceof ModelCallRefused && !(error instanceof ModelNotServed)
                    && error.status === 200 && error.code === 'refusal' && !error.message.includes('cannot help'));
            }
            assert.equal(double.requests.length, 2, 'one request each: a refusal is never asked again');
        });
    }
});

test('the second ask of an answer that was not JSON is a call of its own on the client, on OpenAI\'s double and on a gateway\'s: the same request, another idempotency key, so no answer is replayed', WAITS, async () => {
    for (const make of [openaiDouble, gatewayDouble]) {
        await onClient(make, [chatAnswer('nothing found'), chatAnswer('{"ok":true}')], async (model, double) => {
            assert.deepEqual(await model.completeJson(call({ model: null })), { ok: true }, make.name);
            const [first, second] = double.requests;
            assert.deepEqual(second?.body, first?.body, `${make.name}: the same request`);
            const keys = [first, second].map((sent) => sent?.headers['x-genesysbrain-idempotency-key']);
            assert.ok(typeof keys[0] === 'string' && typeof keys[1] === 'string' && keys[0] !== keys[1], `${make.name}: ${JSON.stringify(keys)}`);
        });
    }
});

test('the lineup is the settings\' model of each purpose, as the environment names each', () => {
    const settings = readModelSettings({ ...EVERY_MODEL, OPENAI_API_KEY: 'sk-TEST-lineup' }, { purposes: CHAT_PURPOSES, dimensions: 1536 });
    assert.deepEqual(lineupOf(settings), TEST_MODELS);
    const chosen = readModelSettings({ ...EVERY_MODEL, OPENAI_API_KEY: 'sk-TEST-lineup', GENESYSBRAIN_MODEL_BRIEF: 'gpt-5.6-sol', GENESYSBRAIN_MODEL_SCHEMA: 'auto' }, { purposes: CHAT_PURPOSES, dimensions: 1536 });
    assert.deepEqual(lineupOf(chosen), { ...TEST_MODELS, brief: 'gpt-5.6-sol', schema: 'auto' });
    assert.ok(Object.isFrozen(lineupOf(chosen)));
});

test('how a call is sent is the settings\': the provider\'s cache fields on or off, and the purposes in the Fast tier', () => {
    const read = (more: Record<string, string>) => requestsOf(readModelSettings({ ...EVERY_MODEL, OPENAI_API_KEY: 'sk-TEST-lineup', ...more }, { purposes: CHAT_PURPOSES, dimensions: 1536 }));
    assert.deepEqual(read({}), { cacheBreakpoints: true, fast: [] });
    assert.deepEqual(read({ GENESYSBRAIN_MODEL_CACHE_BREAKPOINTS: 'off', GENESYSBRAIN_MODEL_REASON_FAST: 'on', GENESYSBRAIN_MODEL_ANSWER_FAST: 'on' }),
        { cacheBreakpoints: false, fast: ['answer', 'reason'] });
});

test('an answer is read as JSON: trimmed, unfenced, then between its outer brackets', () => {
    assert.deepEqual(parseJsonAnswer('{"a":1}'), { a: 1 });
    assert.deepEqual(parseJsonAnswer('  \n[1,2]\n '), [1, 2]);
    assert.deepEqual(parseJsonAnswer('```json\n{"a":1}\n```'), { a: 1 }, 'a fenced answer');
    assert.deepEqual(parseJsonAnswer('```JSON {"a":1} ```'), { a: 1 }, 'the fence\'s language in any case');
    assert.deepEqual(parseJsonAnswer('```\n[{"a":1}]\n```'), [{ a: 1 }], 'a fence with no language');
    assert.deepEqual(parseJsonAnswer('Here it is: {"a": [1, 2]} -- done.'), { a: [1, 2] }, 'prose around one object');
    assert.deepEqual(parseJsonAnswer('Items: [{"a":1}] end'), [{ a: 1 }], 'prose around one list');
    assert.equal(parseJsonAnswer('null'), null);
    assert.equal(parseJsonAnswer('42'), 42);
    assert.equal(parseJsonAnswer('"text"'), 'text');
});

test('the fences and the trim do work the bracket reading cannot: a fenced value with no brackets, blanks JSON does not allow', () => {
    // Each of these is UnusableModelOutput without the step its message names: there is no bracket to fall back on.
    assert.equal(parseJsonAnswer('```json\ntrue\n```'), true, 'both fences taken off');
    assert.equal(parseJsonAnswer('```\n"text"\n```'), 'text', 'a fence with no language, both ends');
    assert.equal(parseJsonAnswer('```json 42'), 42, 'the opening fence alone');
    assert.equal(parseJsonAnswer('42 ```'), 42, 'the closing fence alone');
    assert.equal(parseJsonAnswer('\uFEFF\u00A0 42 \u00A0'), 42, 'trimmed of a byte order mark and no-break spaces, which JSON.parse refuses');
    assert.equal(parseJsonAnswer('  ```json\nfalse\n```  '), false, 'trimmed first, so the fence is at the start');
    assert.equal(parseJsonAnswer('```json\n42\u00A0\n```'), 42, 'blanks JSON does not allow, taken off before the closing fence too');
});

test('fences the reading does not take off whole: another mark, tildes, four backticks, prose around', () => {
    for (const text of ['```js\n42\n```', '```jsonc\ntrue\n```', '~~~json\ntrue\n~~~', '````json\n42\n````', 'Here:\n```json\ntrue\n```']) {
        assert.throws(() => parseJsonAnswer(text), UnusableModelOutput, `${JSON.stringify(text)}: a bare value inside is not found`);
    }
    for (const text of ['```javascript\n{"a":1}\n```', '~~~json\n{"a":1}\n~~~', 'Here:\n```json\n{"a":1}\n```\nDone.']) {
        assert.deepEqual(parseJsonAnswer(text), { a: 1 }, `${JSON.stringify(text)}: the brackets still find an object`);
    }
});

test('text that is still not JSON is UnusableModelOutput, blank text included', () => {
    const unusable = (text: string) => assert.throws(() => parseJsonAnswer(text), UnusableModelOutput, JSON.stringify(text));
    unusable('I could not find anything.');
    unusable('   \n\t ');
    unusable('{"a":');
    unusable('```json\n```');
    // Two objects: the reading between the outermost brackets is not JSON.
    unusable('First {"a":1} then {"b":2}');
    // The closing bracket before the opening one: substring() swaps its ends.
    unusable('} and {');
});
