// The masker's chat model on the client of a provider's API (services/masker/src/model/chat.ts), of the masker's two modules that reach it
// the one for masked text, read here beside the client's doubles, which no third module of the masker may import: its settings read of the
// masker's environment, its key the text the composer read of a secret's file, never a variable's; each outcome of a call the completion's
// refusal of the masker's closed set, the model's own lasting refusal alone model_refused, with the requests the call sent; an answer of no
// JSON none; and an abort as it came.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CACHE_ON_NO_FAST, TEST_LINEUP, providerDouble, type Outcome } from '../../packages/model-client/src/testing/transport.ts';
import { chatAnswer, openaiDouble } from '../../packages/model-client/src/testing/openaiDouble.ts';
import { lineupOf } from '../../packages/model-client/src/index.ts';
import { AGENT_STEP_SCHEMA, ANSWER_FROM, DIRECT_ANSWER_SCHEMA } from '../../packages/masker-wire/src/index.ts';
import { MaskerRefused } from '../../services/masker/src/calls/refusal.ts';
import { CHAT_SETTING_NAMES, ChatSettingsRefused, chatModel, chatOn, readChatSettings } from '../../services/masker/src/model/chat.ts';
import type { ChatCall } from '../../services/masker/src/model/port.ts';
import { CHAT_TEST_KEY, CHAT_TEST_MODELS } from '../../services/masker/src/model/testing/settings.ts';

const call = (over: Partial<ChatCall> = {}): ChatCall => ({
    purpose: 'reason', prompt: 'The steps so far:', cacheBreaks: [], schema: AGENT_STEP_SCHEMA, project: { id: 'prj_a', incarnation: '1' }, timeoutMs: 25_000,
    signal: new AbortController().signal, ...over,
});

/** What a call meeting `outcomes`, one a request, comes to: its answer, or the refusal's code and the requests it counts. */
async function outcomeOf(outcomes: readonly Outcome[], lineup = TEST_LINEUP) {
    let at = 0;
    const port = chatOn(providerDouble(() => outcomes[Math.min(at++, outcomes.length - 1)]), lineup, CACHE_ON_NO_FAST);
    try {
        return await port.complete(call());
    } catch (error) {
        assert.ok(error instanceof MaskerRefused, String(error));
        return { refusal: error.code, asks: error.asks };
    }
}

// @lesson -- red where a failure of the masker's model reads as a step the model declines: a configuration refused, a model not
// served or a tenant's stop ends the agent's turn as the model's decline, with its reply 200, where the operator must be told.
test('@lesson each outcome of the model\'s call is the completion\'s refusal by its kind, with the requests it sent: the model\'s own lasting refusal alone model_refused; a configuration, a model not served and a tenant\'s stop never it', async () => {
    assert.deepEqual(await outcomeOf([{ refuse: 'content_policy' }]), { refusal: 'model_refused', asks: 1 });
    assert.deepEqual(await outcomeOf([{ declined: 'I cannot help with that.' }]), { refusal: 'model_refused', asks: 1 });
    assert.deepEqual(await outcomeOf([{ text: 'not JSON' }, { refuse: 'content_policy' }]), { refusal: 'model_refused', asks: 2 }, 'asked once more, then refused');
    assert.deepEqual(await outcomeOf([{ misconfigured: 'invalid_api_key' }]), { refusal: 'model_misconfigured', asks: 1 });
    assert.deepEqual(await outcomeOf([{ text: '{}' }], lineupOf({ models: { answer: 'model-nobody-serves', reason: 'model-nobody-serves' } })), { refusal: 'model_misconfigured', asks: 1 });
    assert.deepEqual(await outcomeOf([{ stop: 'tenant_erasing' }]), { refusal: 'model_stopped', asks: 1 });
    assert.deepEqual(await outcomeOf([{ defer: 60_000 }]), { refusal: 'model_deferred', asks: 1 });
    assert.deepEqual(await outcomeOf([{ fail: 'server_error' }]), { refusal: 'model_unavailable', asks: 1 });
    assert.deepEqual(await outcomeOf([{ limited: 120_000 }]), { refusal: 'model_unavailable', asks: 1 });
    // An answer: JSON read, or none where the model wrote none twice, each request counted.
    assert.deepEqual(await outcomeOf([{ text: '{"tool":"answer","text":"x","rows":[]}' }]), { answer: { tool: 'answer', text: 'x', rows: [] }, json: true, asks: 1 });
    assert.deepEqual(await outcomeOf([{ text: 'not JSON' }, { text: 'still not' }]), { answer: null, json: false, asks: 2 });
});

test('a call whose signal aborts rejects as the signal says, no refusal of the masker\'s: the server answers its own deadline', async () => {
    const stop = new AbortController();
    const port = chatOn(providerDouble(() => ({ hang: 'until-aborted' })), TEST_LINEUP, CACHE_ON_NO_FAST);
    const pending = port.complete(call({ signal: stop.signal }));
    stop.abort(new Error('the deadline'));
    await assert.rejects(pending, (error: unknown) => !(error instanceof MaskerRefused) && (error as Error).message === 'the deadline');
});

// @lesson -- red where the masker reads its key of its environment, as a variable: a deployment that puts OPENAI_API_KEY in the masker's
// environment hands every process that reads it the provider's key, and the masker's start never judges it as a secret's file.
test('@lesson the masker\'s chat settings: its purposes\' models and their Fast tier, the address and the headers every process reads, its key the file\'s text and never the environment\'s; a setting refused by its name, the key\'s as the key\'s, never a value', async () => {
    assert.deepEqual([...CHAT_SETTING_NAMES].filter((name) => /MODEL_(ANSWER|REASON|EXTRACTION|BRIEF|SCHEMA)|EMBEDDING|_KEY/.test(name)).sort(),
        ['GENESYSBRAIN_MODEL_ANSWER', 'GENESYSBRAIN_MODEL_ANSWER_FAST', 'GENESYSBRAIN_MODEL_REASON', 'GENESYSBRAIN_MODEL_REASON_FAST']);
    const environment = { ...CHAT_TEST_MODELS, GENESYSBRAIN_MODEL_ANSWER_FAST: 'on', OPENAI_API_KEY: 'sk-TEST-of-the-environment-0123456789', GENESYSBRAIN_MODEL_EXTRACTION: 'text-embedding-3-large' };
    const settings = readChatSettings(environment, CHAT_TEST_KEY);
    assert.deepEqual([settings.models, settings.fast, 'embedding' in settings], [{ answer: 'gpt-5.6-luna', reason: 'gpt-5.6-luna' }, ['answer'], false]);
    assert.equal(settings.apiKey.authorization(), `Bearer ${CHAT_TEST_KEY}`, 'the file\'s key, the environment\'s never read');
    const refused = (env: Record<string, string>, key: string) => {
        try {
            readChatSettings(env, key);
            return null;
        } catch (error) {
            assert.ok(error instanceof ChatSettingsRefused, String(error));
            assert.ok(!error.message.includes(key) && !error.message.includes('gpt-'), error.message);
            return [error.setting, error.reason, error.key];
        }
    };
    assert.deepEqual(refused({ GENESYSBRAIN_MODEL_ANSWER: 'gpt-5.6-luna' }, CHAT_TEST_KEY), ['GENESYSBRAIN_MODEL_REASON', 'missing', false]);
    assert.deepEqual(refused({ ...CHAT_TEST_MODELS, GENESYSBRAIN_MODEL_REASON_FAST: 'yes' }, CHAT_TEST_KEY), ['GENESYSBRAIN_MODEL_REASON_FAST', 'not_on_or_off', false]);
    assert.deepEqual(refused(CHAT_TEST_MODELS, `${CHAT_TEST_KEY} more`), ['OPENAI_API_KEY', 'malformed', true]);
    // The key reaches the provider in its header alone, on the address and the gateway's headers the settings give.
    const double = await openaiDouble(() => chatAnswer('{"tool":"search","call":"{\\"query\\":\\"x\\"}","answer":null}'));
    try {
        const port = chatModel(readChatSettings({ ...CHAT_TEST_MODELS, OPENAI_BASE_URL: double.url, GENESYSBRAIN_MODEL_GATEWAY_HEADERS: 'on' }, CHAT_TEST_KEY));
        assert.deepEqual(await port.complete(call()), { answer: { tool: 'search', call: '{"query":"x"}', answer: null }, json: true, asks: 1 });
        const [sent] = double.requests;
        assert.deepEqual([sent!.headers.authorization, sent!.headers['x-genesysbrain-purpose'], (sent!.body as { model: string }).model], [`Bearer ${CHAT_TEST_KEY}`, 'reason', 'gpt-5.6-luna']);
    } finally {
        await double.close();
    }
});

// @lesson -- red where a step of the agent goes to the model with no schema: its answer may omit where it comes from, and the core reads
// it off the words. Each completion holds its answer to its purpose's strict schema, the direct answer's and the step's, through the client.
test('@lesson each completion is held to its purpose\'s strict schema through the client: the direct answer\'s and the agent\'s step\'s, every member required, "from" among them', async () => {
    const double = await openaiDouble(() => chatAnswer('{"text":"x","rows":[1],"from":"memory"}'));
    try {
        const port = chatModel(readChatSettings({ ...CHAT_TEST_MODELS, OPENAI_BASE_URL: double.url }, CHAT_TEST_KEY));
        for (const [purpose, schema] of [['answer', DIRECT_ANSWER_SCHEMA], ['reason', AGENT_STEP_SCHEMA]] as const) await port.complete(call({ purpose, schema }));
        const formats = double.requests.map((sent) => (sent.body as { response_format: unknown }).response_format);
        assert.deepEqual(formats, [DIRECT_ANSWER_SCHEMA, AGENT_STEP_SCHEMA].map((schema) => ({ type: 'json_schema', json_schema: { name: schema.name, strict: true, schema: schema.schema } })));
        // Where an answer comes from, as the client sent it: a member the direct answer and the step's answer each require, of ANSWER_FROM.
        type Node = { readonly type?: unknown; readonly required?: readonly string[]; readonly properties?: Readonly<Record<string, Node>>; readonly anyOf?: readonly Node[] };
        const [direct, step] = formats.map((format) => (format as { readonly json_schema: { readonly schema: Node } }).json_schema.schema);
        const stepAnswer = step?.properties?.answer?.anyOf?.find((node) => node.type === 'object');
        for (const [what, answer] of [['the direct answer', direct], ['the step\'s answer', stepAnswer]] as const) {
            assert.deepEqual([answer?.required?.includes('from'), answer?.properties?.from], [true, { type: 'string', enum: ANSWER_FROM }], what);
        }
    } finally {
        await double.close();
    }
    const strict = (node: unknown): boolean => (node === null || typeof node !== 'object' ? true : Array.isArray(node) ? node.every(strict)
        : Object.values(node).every(strict) && ((node as { type?: unknown }).type !== 'object'
            || ((node as { additionalProperties?: unknown }).additionalProperties === false
                && JSON.stringify(Object.keys((node as { properties: object }).properties)) === JSON.stringify((node as { required: unknown }).required))));
    for (const schema of [DIRECT_ANSWER_SCHEMA, AGENT_STEP_SCHEMA]) assert.ok(strict(schema.schema), `${schema.name}: every object closed, every member required`);
});
