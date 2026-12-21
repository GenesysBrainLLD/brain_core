// The release's destination on the client of a provider's API (services/masker/src/model/release.ts), the masker's second module that
// reaches it, read here beside the client's doubles: its settings its own, with no default, each refused by its name, its address and its
// key the chat's or another's; one request a call -- a message of text that opens with a value drawn for it alone, its answer bounded, no
// breakpoint, no cache key, no header of ours, the cache's control where its policy says the request carries it --, one attempt whatever
// its failure, and each outcome by its class.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatAnswer, openaiDouble, OPENAI_ERRORS } from '../../packages/model-client/src/testing/openaiDouble.ts';
import { ModelCallRetryable, ModelCallStopped, RELEASE_SETTINGS } from '../../packages/model-client/src/index.ts';
import { DIRECT_ANSWER_SCHEMA, RELEASE_ANSWER_SCHEMA } from '../../packages/masker-wire/src/index.ts';
import { RELEASE_OPENING_BYTES, RELEASE_OUTPUT_TOKENS, ReleaseSettingsRefused, readRelease } from '../../services/masker/src/model/release.ts';

const KEY_FILE = 'GENESYSBRAIN_MASKER_SECRET_RELEASE_KEY_FILE';
const KEY = 'sk-test-release-0123456789abcdefghij';
/** The chat's address and key, as the masker's completion reads them (OPENAI_BASE_URL and its key's file). */
const CHAT = { baseUrl: 'https://api.example.test/v1', key: 'sk-test-chat-0123456789abcdefghijklm' };
const settings = (url: string, over: Readonly<Record<string, string | undefined>> = {}) => ({
    [RELEASE_SETTINGS.destination]: 'eu-model', [RELEASE_SETTINGS.baseUrl]: url, [RELEASE_SETTINGS.model]: 'gpt-5.6-terra',
    [RELEASE_SETTINGS.cache]: 'in_request', [RELEASE_SETTINGS.retentionDays]: '30', ...over,
});
const refusedAs = (setting: string, reason: string) => (error: unknown) => error instanceof ReleaseSettingsRefused && error.setting === setting && error.reason === reason;
/** A release's one message as sent: the value it opens with, on a line of its own, and the prompt whole after it. */
const OPENED = new RegExp(`^([A-Za-z0-9_-]{${Math.ceil(RELEASE_OPENING_BYTES * 4 / 3)}})\n([^]*)$`);

// @lesson -- red with the release held apart from the chat's address or key (services/masker/src/model/release.ts, readRelease): one
// account's keys share one cache, so a second key of it separates nothing, and a release on the chat's account is refused for nothing.
test('@lesson the release\'s settings: none, no destination; one given, every one, or the start refused by the name missing or wrong, never its value; its address and its key the chat\'s, or another\'s', () => {
    assert.equal(readRelease({}, null, KEY_FILE), null, 'none given: no destination, no default');
    const url = 'https://release.example.test/v1';
    for (const name of Object.values(RELEASE_SETTINGS)) {
        assert.throws(() => readRelease(settings(url, { [name]: undefined }), KEY, KEY_FILE), refusedAs(name, 'missing'), name);
    }
    assert.throws(() => readRelease(settings(url), null, KEY_FILE), refusedAs(KEY_FILE, 'missing'), 'no key');
    assert.throws(() => readRelease({}, KEY, KEY_FILE), refusedAs(RELEASE_SETTINGS.destination, 'missing'), 'a key alone');
    for (const [name, value, reason] of [
        [RELEASE_SETTINGS.destination, 'EU Model', 'not_a_name'], [RELEASE_SETTINGS.baseUrl, 'http://release.example.test/v1', 'not_https'],
        [RELEASE_SETTINGS.model, 'text-embedding-3-large', 'wrong_surface'], [RELEASE_SETTINGS.cache, 'none', 'not_a_policy'],
        [RELEASE_SETTINGS.retentionDays, 'thirty', 'not_a_whole_number'], [RELEASE_SETTINGS.retentionDays, '36501', 'out_of_range'],
        [RELEASE_SETTINGS.model, 'gpt 5.6 terra', 'not_a_model'], [RELEASE_SETTINGS.baseUrl, 'release.example.test', 'not_a_url'],
    ] as const) assert.throws(() => readRelease(settings(url, { [name]: value }), KEY, KEY_FILE), refusedAs(name, reason), `${name}=${value}`);
    assert.throws(() => readRelease(settings(url), 'a key with spaces', KEY_FILE), refusedAs(KEY_FILE, 'malformed'));
    for (const [what, base, key] of [['the chat\'s address and key', CHAT.baseUrl, CHAT.key], ['the chat\'s address, a key of its own', CHAT.baseUrl, KEY],
        ['an address and a key of its own', url, KEY]] as const) {
        const port = readRelease(settings(base), key, KEY_FILE);
        assert.deepEqual([port?.destination, port?.model, port?.cache, port?.retentionDays], ['eu-model', 'gpt-5.6-terra', 'in_request', 30], what);
    }
});

// @lesson -- red with a release's message opening with its prompt, or with one value for every release (services/masker/src/model/
// release.ts, releaseOn): a text another composes then shares the release's first bytes, from which a provider's cache recognizes it.
test('@lesson each release\'s one message opens with a value drawn for it alone, 32 random bytes on a line of their own, the prompt whole after: two releases of one prompt open otherwise, and a prompt composed to open as one did opens with a value of its own', async () => {
    const double = await openaiDouble(() => chatAnswer('{"text":"x","rows":[1],"from":"memory"}'));
    try {
        const port = readRelease(settings(double.url), KEY, KEY_FILE)!;
        const opened = async (prompt: string) => {
            await port.complete({ prompt, schema: DIRECT_ANSWER_SCHEMA, timeoutMs: 5_000, signal: new AbortController().signal });
            const content = (double.requests.at(-1)!.body as { readonly messages: ReadonlyArray<{ readonly content: string }> }).messages[0]!.content;
            const [, opening, rest] = OPENED.exec(content) ?? assert.fail(content);
            assert.equal(Buffer.from(opening!, 'base64url').length, RELEASE_OPENING_BYTES);
            assert.equal(opening!.length, 43, 'thirty-two random bytes, 43 characters: the width a reader of the records holds an opening to');
            return { opening: opening!, rest: rest! };
        };
        const prompt = 'TEST shown: Glenmarrow Freight Ltd';
        const [first, second] = [await opened(prompt), await opened(prompt)];
        assert.deepEqual([first.rest, second.rest], [prompt, prompt], 'the prompt whole after each');
        assert.notEqual(first.opening, second.opening, 'two releases of one prompt: two values');
        const copied = await opened(`${first.opening}\n${prompt}`);
        assert.equal(copied.rest, `${first.opening}\n${prompt}`);
        assert.ok(copied.opening !== first.opening && copied.opening !== second.opening, 'a value of its own, never the one its prompt copies');
        // Drawn, never counted or derived: a hundred releases of one prompt, a hundred values.
        const values = new Set<string>();
        for (let at = 0; at < 100; at++) values.add((await opened(prompt)).opening);
        assert.equal(values.size, 100);
    } finally {
        await double.close();
    }
});

// @lesson -- red with the release sent through the completion's JSON completion (packages/model-client, json.ts): a breakpoint and the
// project's cache key on the text that holds the names, a second request where a cache's field is refused, and one more where the answer
// is no JSON.
test('@lesson a release is one request of one attempt: its text one message, no breakpoint, no cache key, no header of ours, its answer bounded and held to the step\'s strict schema; the cache\'s control as its policy says; any failure the end of the call, by its class; a stopped request its own end', async () => {
    const answered = [chatAnswer('{"text":"x","rows":[1],"from":"memory"}'), OPENAI_ERRORS.overloaded(), chatAnswer('not JSON'), OPENAI_ERRORS.unknownParameter('prompt_cache_options'), chatAnswer(null, { refusal: 'no' }),
        OPENAI_ERRORS.modelNotFound('gpt-5.6-terra')];
    let at = 0;
    const double = await openaiDouble(() => answered[at++]!);
    try {
        for (const [cache, schema] of [['in_request', DIRECT_ANSWER_SCHEMA], ['kept_by_terms', RELEASE_ANSWER_SCHEMA]] as const) {
            const port = readRelease(settings(double.url, { [RELEASE_SETTINGS.cache]: cache }), KEY, KEY_FILE)!;
            const before = double.requests.length;
            const outcome = await port.complete({ prompt: 'TEST shown: Glenmarrow Freight Ltd', schema, timeoutMs: 5_000, signal: new AbortController().signal });
            assert.deepEqual(outcome, cache === 'in_request' ? { answer: { text: 'x', rows: [1], from: 'memory' }, json: true } : { failed: 'unavailable' }, cache);
            assert.equal(double.requests.length, before + 1, `${cache}: one request, one attempt`);
            const sent = double.requests.at(-1)!;
            const body = sent.body as Record<string, unknown>;
            assert.deepEqual(Object.keys(body).sort(), ['max_completion_tokens', 'messages', 'model', ...(cache === 'in_request' ? ['prompt_cache_options'] : []), 'response_format'].sort());
            const [message, ...more] = body.messages as ReadonlyArray<{ readonly role: string; readonly content: unknown }>;
            assert.deepEqual([message?.role, typeof message?.content, more.length], ['user', 'string', 0], 'one text, no part, no breakpoint');
            assert.equal(OPENED.exec(message!.content as string)?.[2], 'TEST shown: Glenmarrow Freight Ltd', 'the prompt whole, after the value it opens with');
            assert.equal(body.max_completion_tokens, RELEASE_OUTPUT_TOKENS);
            if (cache === 'in_request') assert.deepEqual(body.prompt_cache_options, { mode: 'explicit' }, 'the control, with no breakpoint: no cache written or read');
            assert.deepEqual(body.response_format, { type: 'json_schema', json_schema: { name: schema.name, strict: true, schema: schema.schema } });
            assert.ok(!Object.keys(sent.headers).some((name) => name.startsWith('x-genesysbrain')), 'no header of ours');
        }
        const port = readRelease(settings(double.url), KEY, KEY_FILE)!;
        const each = async () => port.complete({ prompt: 'TEST', schema: DIRECT_ANSWER_SCHEMA, timeoutMs: 5_000, signal: new AbortController().signal });
        assert.deepEqual(await each(), { answer: null, json: false }, 'no JSON: read once, never asked again');
        assert.deepEqual(await each(), { failed: 'refused' }, 'the cache\'s control refused: the end of the call, never sent again without it');
        assert.deepEqual(await each(), { failed: 'refused' }, 'the model\'s own refusal');
        assert.deepEqual(await each(), { failed: 'misconfigured' }, 'a model the address does not serve');
        assert.equal(double.requests.length, 6, 'one request each');
        // A call its request stopped: the request's end, never an outcome, whatever the reason its signal carries.
        for (const reason of [undefined, new ModelCallStopped({}), new ModelCallRetryable({})]) {
            const stopped = new AbortController();
            stopped.abort(reason);
            await assert.rejects(port.complete({ prompt: 'TEST', schema: DIRECT_ANSWER_SCHEMA, timeoutMs: 5_000, signal: stopped.signal }), String(reason));
        }
    } finally {
        await double.close();
    }
});
