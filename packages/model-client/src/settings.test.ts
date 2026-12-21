// The client's settings: each refused at the start by its name, never by its value, and the key out of reach of every
// encoder and inspector, and told apart in a text that echoes it; every model the settings', none a default, a start that misses
// one refused by its name; the defaults of the rest; a base address no call can reach refused, by what Node's own fetch refuses;
// a known model on a surface that does not serve it refused, a name not known passed as given; the embeddings' width held to the
// columns'; the provider's cache fields and the Fast tier, `on` or `off`; our headers sent to a gateway of ours alone; every
// header's name its setting's, none a name some party reads as its own; and `.env.example` naming every setting but the key, with
// no value, so that a copy starts once the key and the models are given.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inspect } from 'node:util';
import { ApiKey, CHAT_PURPOSES, DEFAULTS, MODEL_SETTINGS, SettingRefused, modelSettingNames, readModelSettings, type SettingReason } from './settings.ts';
import { EVERY_MODEL, TEST_MODELS } from './testing/models.ts';

const KEY = 'sk-TEST-0123456789abcdefghijklmnopqrstuv';
/** Every purpose and the embeddings: the settings whole, as the lessons of each read them. */
const COLUMNS = { purposes: CHAT_PURPOSES, dimensions: 1536 };

function read(extra: Record<string, string | undefined>, key: string | undefined = KEY) {
    return readModelSettings({ ...EVERY_MODEL, [MODEL_SETTINGS.apiKey]: key, ...extra }, COLUMNS);
}

function refused(extra: Record<string, string | undefined>, setting: string, reason: SettingReason, key?: string): void {
    assert.throws(() => read(extra, key), (error: unknown) => {
        assert.ok(error instanceof SettingRefused, String(error));
        assert.deepEqual([error.setting, error.reason], [setting, reason]);
        for (const value of Object.values(extra)) if (value) assert.ok(!error.message.includes(value) || setting.includes(value), `the refusal names no value: ${error.message}`);
        assert.ok(!error.message.includes(KEY));
        return true;
    });
}

test('with the key and the models alone every other setting takes its default: OpenAI\'s address, the columns\' width, the budgets, the cache\'s fields on, no Fast tier, the headers', () => {
    const settings = read({});
    assert.equal(settings.baseUrl, 'https://api.openai.com/v1');
    assert.deepEqual(settings.models, TEST_MODELS);
    assert.deepEqual(settings.embedding, { model: 'text-embedding-3-large', dimensions: 1536 });
    assert.deepEqual([settings.timeoutMs, settings.embeddingTimeoutMs, settings.attempts], [60_000, 30_000, 2]);
    assert.deepEqual([settings.cacheBreakpoints, settings.fast], [true, []]);
    // @lesson -- our headers on by default: whoever runs the repository with an OpenAI key hands OpenAI our project and its
    // incarnation on every call.
    assert.equal(settings.gatewayHeaders, false, 'off: the address is OpenAI\'s, or a gateway that reads nothing of ours');
    assert.deepEqual(settings.headers, { project: 'x-genesysbrain-project', purpose: 'x-genesysbrain-purpose', idempotency: 'x-genesysbrain-idempotency-key', deadline: 'x-genesysbrain-timeout-ms' });
    // An empty value is no value, as `NAME=` in the example file is: the default stays.
    assert.deepEqual(read({ [MODEL_SETTINGS.baseUrl]: '', [MODEL_SETTINGS.attempts]: '', [MODEL_SETTINGS.cacheBreakpoints]: '', [MODEL_SETTINGS.reasonFast]: '' }), settings);
});

// @lesson -- a model written in the code as each kind of call's default: a deployment that names none runs on models nobody chose for
// it, and the start says nothing of it.
test('@lesson every model is the settings\': a start that misses one, or holds it empty, is refused by that setting\'s name, and no model is anyone\'s default', () => {
    assert.ok(!('models' in DEFAULTS) && !('embeddingModel' in DEFAULTS), 'no model among the defaults');
    const models = [...CHAT_PURPOSES.map((purpose) => MODEL_SETTINGS[purpose]), MODEL_SETTINGS.embeddingModel];
    assert.deepEqual(Object.keys(EVERY_MODEL).sort(), [...models].sort(), 'every setting that names a model');
    for (const name of models) {
        refused({ [name]: undefined }, name, 'missing');
        refused({ [name]: '' }, name, 'missing');
    }
    // The address and the key are read first, then the models of the kinds of call in their order and their Fast tiers, the embeddings' last.
    assert.throws(() => readModelSettings({ [MODEL_SETTINGS.apiKey]: KEY }, COLUMNS), (error: unknown) => error instanceof SettingRefused
        && error.setting === MODEL_SETTINGS.extraction && error.reason === 'missing');
    assert.throws(() => readModelSettings({}, COLUMNS), (error: unknown) => error instanceof SettingRefused && error.setting === MODEL_SETTINGS.apiKey);
});

test('the key is missing, empty or not one header value: refused at the start, by its name; and nothing the settings hold writes it', () => {
    assert.throws(() => readModelSettings({}, COLUMNS), (error: unknown) => error instanceof SettingRefused && error.setting === 'OPENAI_API_KEY' && error.reason === 'missing');
    refused({}, MODEL_SETTINGS.apiKey, 'missing', '');
    for (const bad of ['sk-has a blank', 'sk-line\nbreak', 'sk-tab\tin', 'sk-\u00e9']) {
        assert.throws(() => read({}, bad), (error: unknown) => error instanceof SettingRefused && error.reason === 'malformed' && !error.message.includes(bad));
    }
    // @lesson -- the key held as a member: JSON.stringify(settings) and console.log(settings) would write it.
    const settings = read({});
    assert.ok(!JSON.stringify(settings).includes(KEY), 'no encoder writes it');
    assert.ok(!inspect(settings, { depth: 10, showHidden: true }).includes(KEY), 'no inspector shows it');
    assert.equal(settings.apiKey.authorization(), `Bearer ${KEY}`, 'the one way out: the header that carries it');
});

test('a text holds the key when it holds twelve of its characters in a row, wherever they stand: the prefix keys share is not the key', () => {
    const key = new ApiKey(KEY);
    assert.ok(key.appearsIn(KEY), 'the key itself');
    assert.ok(key.appearsIn(`model-${KEY.slice(10, 22)}-echo`), 'twelve of its characters inside another text');
    assert.ok(!key.appearsIn(KEY.slice(10, 21)), 'eleven are not the key');
    assert.ok(!key.appearsIn('sk-svcacct-'), 'a prefix every key of its kind shares');
    assert.ok(!key.appearsIn(`${KEY.slice(0, 8)}********${KEY.slice(-4)}`), 'OpenAI\'s own 401 shows its first eight characters and its last four');
    assert.ok(!key.appearsIn('gpt-5.6-terra-2026-10-01') && !key.appearsIn(''), 'a model\'s name');
    const short = new ApiKey('sk-TEST');
    assert.ok(short.appearsIn('a sk-TEST echo') && !short.appearsIn('sk-TES'), 'a key shorter than the run is looked for whole');
});

test('the base address: https, or plain http to the loopback alone; no credentials, query or fragment; not an address, refused', () => {
    assert.equal(read({ [MODEL_SETTINGS.baseUrl]: 'https://gateway.example.internal/' }).baseUrl, 'https://gateway.example.internal/');
    assert.equal(read({ [MODEL_SETTINGS.baseUrl]: 'http://127.0.0.1:8080/v1' }).baseUrl, 'http://127.0.0.1:8080/v1');
    assert.equal(read({ [MODEL_SETTINGS.baseUrl]: 'http://localhost:8080' }).baseUrl, 'http://localhost:8080/');
    // @lesson -- the loopback's IPv6 address refused: a double or a proxy on [::1] taken for a remote host.
    assert.equal(read({ [MODEL_SETTINGS.baseUrl]: 'http://[::1]:8080/v1' }).baseUrl, 'http://[::1]:8080/v1');
    refused({ [MODEL_SETTINGS.baseUrl]: 'http://gateway.example.internal/v1' }, MODEL_SETTINGS.baseUrl, 'not_https');
    refused({ [MODEL_SETTINGS.baseUrl]: 'ftp://127.0.0.1/' }, MODEL_SETTINGS.baseUrl, 'not_https');
    refused({ [MODEL_SETTINGS.baseUrl]: 'api.openai.com/v1' }, MODEL_SETTINGS.baseUrl, 'not_a_url');
    refused({ [MODEL_SETTINGS.baseUrl]: 'https://user:secret@api.openai.com/v1' }, MODEL_SETTINGS.baseUrl, 'not_a_url');
    refused({ [MODEL_SETTINGS.baseUrl]: 'https://api.openai.com/v1?key=x' }, MODEL_SETTINGS.baseUrl, 'not_a_url');
    refused({ [MODEL_SETTINGS.baseUrl]: 'https://api.openai.com/v1#x' }, MODEL_SETTINGS.baseUrl, 'not_a_url');
});

test('a base address no call can reach is refused at the start, by its name: every port Node\'s fetch refuses before it sends, read back from it, port 0, and credentials in any form', async () => {
    // Node's own fetch, through a dispatcher of the lesson's that opens no socket and fails at once what it is handed: what
    // fetch refuses before it hands a request on is read from fetch itself, port by port, never copied.
    let handed = 0;
    const dispatcher = {
        dispatch(_options: unknown, handler: { onError(error: Error): void }): boolean {
            handed += 1;
            queueMicrotask(() => handler.onError(new Error('the lesson opens no socket')));
            return true;
        },
    };
    /** What fetch says of `url` before it sends, or null when it hands the request on. */
    const refusal = async (url: string): Promise<string | null> => {
        const before = handed;
        try {
            await fetch(url, { method: 'POST', body: '{}', dispatcher } as RequestInit);
        } catch (error) {
            if (handed > before) return null;
            const cause = (error as { readonly cause?: { readonly message?: unknown } }).cause;
            return String(cause?.message ?? (error as Error).message);
        }
        return null;
    };
    const blocked = new Set<number>();
    for (let port = 0; port <= 65_535; port += 1) {
        const said = await refusal(`http://127.0.0.1:${port}/v1/chat/completions`);
        if (said === null) continue;
        assert.equal(said, 'bad port', `port ${port}: what fetch refuses a port with`);
        blocked.add(port);
    }
    // The controls of the sweep: fetch refuses ports, hands every other one on, port 0 among them, and no connection
    // reaches port 0 for all that, here or on any machine.
    assert.ok(blocked.has(1) && blocked.has(10_080) && !blocked.has(0) && !blocked.has(443), [...blocked].join(' '));
    assert.equal(handed, 65_536 - blocked.size, 'every port fetch does not refuse is handed on');
    await assert.rejects(fetch('http://127.0.0.1:0/v1/chat/completions', { method: 'POST', body: '{}' }), TypeError);
    // @lesson -- red where the start takes a port no call can reach: its first call fails as a dropped connection, a retry, and
    // every call after it.
    for (let port = 0; port <= 65_535; port += 1) {
        for (const base of [`http://127.0.0.1:${port}/v1`, `https://gateway.example.internal:${port}/v1`]) {
            if (port === 0 || blocked.has(port)) refused({ [MODEL_SETTINGS.baseUrl]: base }, MODEL_SETTINGS.baseUrl, 'unusable_port');
            else assert.equal(read({ [MODEL_SETTINGS.baseUrl]: base }).baseUrl, new URL(base).href, base);
        }
    }
    // @lesson -- a user's name or a password alone taken at the start: fetch refuses either in the address, every call.
    for (const base of ['https://user:secret@api.openai.com/v1', 'https://user@api.openai.com/v1', 'https://:secret@api.openai.com/v1']) {
        assert.match(String(await refusal(base)), /includes credentials/, base);
        refused({ [MODEL_SETTINGS.baseUrl]: base }, MODEL_SETTINGS.baseUrl, 'not_a_url');
    }
});

test('every kind of call names its own model; a known model on a surface that does not serve it is refused at the start, a name not known passes', () => {
    const chosen = read({
        [MODEL_SETTINGS.extraction]: 'gpt-5.6-sol', [MODEL_SETTINGS.brief]: 'gpt-6-astra', [MODEL_SETTINGS.schema]: 'openai/gpt-5.6-sol',
        [MODEL_SETTINGS.answer]: 'gpt-5.6-terra', [MODEL_SETTINGS.reason]: 'openai/gpt-6-astra',
        [MODEL_SETTINGS.embeddingModel]: 'openai/text-embedding-3-large',
    });
    assert.deepEqual(chosen.models, {
        extraction: 'gpt-5.6-sol', brief: 'gpt-6-astra', schema: 'openai/gpt-5.6-sol', answer: 'gpt-5.6-terra', reason: 'openai/gpt-6-astra',
    });
    assert.equal(chosen.embedding.model, 'openai/text-embedding-3-large');
    // Not known: passed as given, a new model or a gateway's catalogue id; its first call says whether it is served.
    assert.equal(read({ [MODEL_SETTINGS.extraction]: 'gpt-7-nova' }).models.extraction, 'gpt-7-nova');
    assert.equal(read({ [MODEL_SETTINGS.reason]: 'gpt-6.2-sol' }).models.reason, 'gpt-6.2-sol');
    // Known, on the wrong surface: each refused by the setting that put it there.
    refused({ [MODEL_SETTINGS.extraction]: 'openai/text-embedding-3-small' }, MODEL_SETTINGS.extraction, 'wrong_surface');
    refused({ [MODEL_SETTINGS.extraction]: 'text-embedding-3-small' }, MODEL_SETTINGS.extraction, 'wrong_surface');
    refused({ [MODEL_SETTINGS.brief]: 'openai/text-embedding-3-large' }, MODEL_SETTINGS.brief, 'wrong_surface');
    refused({ [MODEL_SETTINGS.schema]: 'text-embedding-3-large' }, MODEL_SETTINGS.schema, 'wrong_surface');
    refused({ [MODEL_SETTINGS.embeddingModel]: 'gpt-5.6-luna' }, MODEL_SETTINGS.embeddingModel, 'wrong_surface');
    refused({ [MODEL_SETTINGS.embeddingModel]: 'gpt-6-astra' }, MODEL_SETTINGS.embeddingModel, 'wrong_surface');
    refused({ [MODEL_SETTINGS.brief]: 'gpt 5' }, MODEL_SETTINGS.brief, 'not_a_model');
    refused({ [MODEL_SETTINGS.brief]: '-gpt' }, MODEL_SETTINGS.brief, 'not_a_model');
});

// @lesson -- a model the client knows to serve neither of its surfaces, missing from the table: the start takes it for any kind of call
// as a name it does not know, and the provider's refusal comes at the first call, a question or a document's first stage.
test('@lesson a known model no surface of the client serves is refused at the start, by the setting\'s name: for each kind of call and for the embeddings, bare and with its provider', () => {
    for (const name of ['gpt-6-luna', 'openai/gpt-6-luna']) {
        for (const purpose of CHAT_PURPOSES) refused({ [MODEL_SETTINGS[purpose]]: name }, MODEL_SETTINGS[purpose], 'wrong_surface');
        refused({ [MODEL_SETTINGS.embeddingModel]: name }, MODEL_SETTINGS.embeddingModel, 'wrong_surface');
    }
    // The control: the chat model beside it in the table is taken on every kind of call.
    for (const purpose of CHAT_PURPOSES) assert.equal(read({ [MODEL_SETTINGS[purpose]]: 'openai/gpt-6-astra' }).models[purpose], 'openai/gpt-6-astra');
});

// @lesson -- red where a deployment's environment or `.env` that names the setting of a purpose no call sends is refused at the start,
// for a name nothing reads.
test('@lesson a setting no call reads -- reconciliation, routing, classification, expansion, the decision model -- is read by nothing: an environment that names it starts, with any value, and its models are the purposes\' alone', () => {
    assert.deepEqual([...CHAT_PURPOSES], ['extraction', 'brief', 'schema', 'answer', 'reason']);
    for (const name of ['GENESYSBRAIN_MODEL_RECONCILIATION', 'GENESYSBRAIN_MODEL_ROUTING', 'GENESYSBRAIN_MODEL_CLASSIFICATION', 'GENESYSBRAIN_MODEL_EXPANSION',
        'GENESYSBRAIN_DECISION_MODEL']) {
        assert.ok(!Object.values(MODEL_SETTINGS).includes(name as never), `no setting of the client is named ${name}`);
        for (const value of ['gpt-5.6-terra', 'gpt-6-luna', 'auto', 'text-embedding-3-large', 'not a model', '']) {
            const chosen = read({ [name]: value });
            assert.deepEqual(chosen.models, read({}).models, `${name} named ${JSON.stringify(value)}: the purposes' models, as with no such name`);
            assert.deepEqual(Object.keys(chosen.models), [...CHAT_PURPOSES]);
        }
    }
});

// @lesson -- a search that asks for an answer or its reason has no model of its own to go to: no setting names one, and the core's
// port refuses either purpose before any request.
test('@lesson the answer and the reasoning each name a model of their own, GENESYSBRAIN_MODEL_ANSWER and GENESYSBRAIN_MODEL_REASON: the one given, none refused at the start, one of another surface refused by its name', () => {
    assert.deepEqual([MODEL_SETTINGS.answer, MODEL_SETTINGS.reason], ['GENESYSBRAIN_MODEL_ANSWER', 'GENESYSBRAIN_MODEL_REASON']);
    assert.ok(CHAT_PURPOSES.includes('answer') && CHAT_PURPOSES.includes('reason'));
    for (const purpose of ['answer', 'reason'] as const) {
        const name = MODEL_SETTINGS[purpose];
        assert.equal(read({ [name]: 'gpt-6-astra' }).models[purpose], 'gpt-6-astra', `${name} chooses its own`);
        assert.deepEqual(read({ [name]: 'gpt-6-astra' }).models.extraction, TEST_MODELS.extraction, `${name} chooses no other purpose's`);
        refused({ [name]: '' }, name, 'missing');
        refused({ [name]: 'text-embedding-3-small' }, name, 'wrong_surface');
        refused({ [name]: 'text-embedding-3-large' }, name, 'wrong_surface');
        refused({ [name]: 'not a model' }, name, 'not_a_model');
    }
});

// @lesson -- red where a process reads the model of a purpose not its own: the masker, which completes an answer alone, is refused at
// its start for a stage's model it never calls, and a core that names none of the answer's models reads them all the same.
test('@lesson a process reads the models of its own purposes alone, and the embeddings\' only where it embeds: no other name is read, whatever its value', () => {
    const masker = { purposes: ['answer', 'reason'] as const, dimensions: null };
    const core = { purposes: ['extraction', 'brief', 'schema'] as const, dimensions: 1536 };
    for (const [of, own] of [[masker, ['answer', 'reason']], [core, ['extraction', 'brief', 'schema']]] as const) {
        const names = modelSettingNames(of);
        const models = Object.fromEntries(own.map((purpose) => [MODEL_SETTINGS[purpose], 'gpt-5.6-luna']));
        const embeddings = of.dimensions === null ? {} : { [MODEL_SETTINGS.embeddingModel]: 'text-embedding-3-large' };
        const settings = readModelSettings({ ...models, ...embeddings, [MODEL_SETTINGS.apiKey]: KEY }, of);
        assert.deepEqual(Object.keys(settings.models), [...own], 'its purposes\' models alone');
        assert.equal('embedding' in settings, of.dimensions !== null, 'the embeddings\' where it embeds');
        assert.ok(!names.includes(MODEL_SETTINGS.apiKey), 'the key is a file\'s, never a name read here');
        for (const name of Object.values(MODEL_SETTINGS).filter((n) => n !== MODEL_SETTINGS.apiKey)) {
            const wrong = { ...models, ...embeddings, [MODEL_SETTINGS.apiKey]: KEY, [name]: 'not a model, nor on, nor a number' };
            if (names.includes(name)) assert.throws(() => readModelSettings(wrong, of), (error: unknown) => error instanceof SettingRefused && error.setting === name, `${name} is read`);
            else assert.deepEqual(readModelSettings(wrong, of), settings, `${name} is read by nothing of this process`);
        }
    }
    assert.deepEqual(modelSettingNames(masker).filter((name) => /MODEL_(ANSWER|REASON)/.test(name)).sort(),
        [MODEL_SETTINGS.answer, MODEL_SETTINGS.answerFast, MODEL_SETTINGS.reason, MODEL_SETTINGS.reasonFast].sort());
    assert.deepEqual(modelSettingNames(core).filter((name) => /MODEL_(ANSWER|REASON)/.test(name)), [], 'the core reads none of the answer\'s');
});

test('a name every object answers is no model the table knows, and passes as given; a gateway\'s class alias passes on a chat purpose', () => {
    // @lesson -- the table read through the object's prototype: `constructor` or `toString` is a known model on no surface,
    // refused as the wrong surface's, against a name not known passing as given.
    for (const name of ['constructor', 'toString', 'valueOf', 'hasOwnProperty', 'openai/constructor']) {
        const chosen = read({ [MODEL_SETTINGS.extraction]: name, [MODEL_SETTINGS.embeddingModel]: name });
        assert.deepEqual([chosen.models.extraction, chosen.embedding.model], [name, name]);
    }
    for (const alias of ['auto', 'auto:cheap', 'auto:fast']) {
        assert.equal(read({ [MODEL_SETTINGS.extraction]: alias }).models.extraction, alias, 'a chat purpose\'s, the gateway\'s to choose');
    }
});

test('the embeddings\' width is the columns\': another refused at the start, and a known model that cannot give it too', () => {
    assert.equal(read({ [MODEL_SETTINGS.embeddingDimensions]: '1536' }).embedding.dimensions, 1536);
    refused({ [MODEL_SETTINGS.embeddingDimensions]: '2048' }, MODEL_SETTINGS.embeddingDimensions, 'not_the_columns');
    refused({ [MODEL_SETTINGS.embeddingDimensions]: '3072' }, MODEL_SETTINGS.embeddingDimensions, 'not_the_columns');
    refused({ [MODEL_SETTINGS.embeddingDimensions]: '1536.0' }, MODEL_SETTINGS.embeddingDimensions, 'not_a_whole_number');
    refused({ [MODEL_SETTINGS.embeddingDimensions]: ' 1536' }, MODEL_SETTINGS.embeddingDimensions, 'not_a_whole_number');
    // text-embedding-3-small gives 1,536 at most: at the columns' width it is a model of its own, never another width of the large one.
    assert.equal(read({ [MODEL_SETTINGS.embeddingModel]: 'text-embedding-3-small' }).embedding.model, 'text-embedding-3-small');
    assert.throws(() => readModelSettings({ ...EVERY_MODEL, [MODEL_SETTINGS.apiKey]: KEY, [MODEL_SETTINGS.embeddingModel]: 'text-embedding-3-small' }, { purposes: CHAT_PURPOSES, dimensions: 3072 }),
        (error: unknown) => error instanceof SettingRefused && error.setting === MODEL_SETTINGS.embeddingModel && error.reason === 'too_wide');
});

test('the budgets and the attempts are whole numbers in range; the headers\' names are lowercase tokens, none the client\'s own, none twice', () => {
    const chosen = read({ [MODEL_SETTINGS.timeoutMs]: '20000', [MODEL_SETTINGS.embeddingTimeoutMs]: '5000', [MODEL_SETTINGS.attempts]: '3',
        [MODEL_SETTINGS.projectHeader]: 'x-our-project', [MODEL_SETTINGS.purposeHeader]: 'x-our-purpose',
        [MODEL_SETTINGS.idempotencyHeader]: 'x-our-key', [MODEL_SETTINGS.deadlineHeader]: 'x-our-deadline' });
    assert.deepEqual([chosen.timeoutMs, chosen.embeddingTimeoutMs, chosen.attempts], [20_000, 5_000, 3]);
    // @lesson -- a header's name setting read and dropped: the default sent where the configuration names another.
    assert.deepEqual(chosen.headers, { project: 'x-our-project', purpose: 'x-our-purpose', idempotency: 'x-our-key', deadline: 'x-our-deadline' });
    refused({ [MODEL_SETTINGS.timeoutMs]: '999' }, MODEL_SETTINGS.timeoutMs, 'out_of_range');
    refused({ [MODEL_SETTINGS.timeoutMs]: '-1' }, MODEL_SETTINGS.timeoutMs, 'not_a_whole_number');
    refused({ [MODEL_SETTINGS.embeddingTimeoutMs]: '1e4' }, MODEL_SETTINGS.embeddingTimeoutMs, 'not_a_whole_number');
    refused({ [MODEL_SETTINGS.attempts]: '0' }, MODEL_SETTINGS.attempts, 'out_of_range');
    refused({ [MODEL_SETTINGS.attempts]: '6' }, MODEL_SETTINGS.attempts, 'out_of_range');
    refused({ [MODEL_SETTINGS.projectHeader]: 'X-Project' }, MODEL_SETTINGS.projectHeader, 'not_a_header_name');
    refused({ [MODEL_SETTINGS.purposeHeader]: 'x purpose' }, MODEL_SETTINGS.purposeHeader, 'not_a_header_name');
    refused({ [MODEL_SETTINGS.idempotencyHeader]: 'authorization' }, MODEL_SETTINGS.idempotencyHeader, 'reserved_header');
    refused({ [MODEL_SETTINGS.purposeHeader]: 'x-genesysbrain-project' }, MODEL_SETTINGS.purposeHeader, 'same_header');
});

test('a header\'s name fetch refuses or owns, or one OpenAI or another API reads as its own, is refused at the start, never met as a failure of every call', () => {
    const owned = ['authorization', 'content-type', 'accept', 'host', 'connection', 'content-length', 'transfer-encoding', 'keep-alive', 'upgrade', 'expect', 'te',
        'trailer', 'cookie', 'proxy-authorization', 'proxy-anything', 'sec-fetch-mode', 'sec-anything', 'openai-project', 'openai-organization', 'openai-beta',
        'x-api-key', 'x-goog-api-key'];
    // @lesson -- a name fetch refuses taken at the start: every call fails at its first request, a retry and not a
    // configuration; and a name OpenAI or another API reads as its own sends our value under it.
    for (const name of owned) {
        for (const setting of [MODEL_SETTINGS.projectHeader, MODEL_SETTINGS.purposeHeader, MODEL_SETTINGS.idempotencyHeader, MODEL_SETTINGS.deadlineHeader]) {
            refused({ [setting]: name }, setting, 'reserved_header');
        }
    }
    // Names near them are names of their own.
    const near = read({ [MODEL_SETTINGS.projectHeader]: 'x-openai-project', [MODEL_SETTINGS.purposeHeader]: 'x-our-sec', [MODEL_SETTINGS.idempotencyHeader]: 'teapot',
        [MODEL_SETTINGS.deadlineHeader]: 'proxy' });
    assert.deepEqual(near.headers, { project: 'x-openai-project', purpose: 'x-our-sec', idempotency: 'teapot', deadline: 'proxy' });
});

test('our headers\' setting is `on` or `off`, and nothing else, refused at the start by its name', () => {
    assert.equal(read({ [MODEL_SETTINGS.gatewayHeaders]: 'on' }).gatewayHeaders, true);
    assert.equal(read({ [MODEL_SETTINGS.gatewayHeaders]: 'off' }).gatewayHeaders, false);
    assert.equal(read({ [MODEL_SETTINGS.gatewayHeaders]: '' }).gatewayHeaders, false, 'an empty value is no value: the default');
    // @lesson -- any value read as on: a deployment that writes `false` or `no` sends its project to whatever the address is.
    for (const value of ['true', 'false', 'ON', 'yes', '1', ' on']) refused({ [MODEL_SETTINGS.gatewayHeaders]: value }, MODEL_SETTINGS.gatewayHeaders, 'not_on_or_off');
});

test('the provider\'s cache fields and the Fast tier of each kind of call are `on` or `off`, and nothing else: the fields on and no call Fast unless said', () => {
    assert.equal(read({ [MODEL_SETTINGS.cacheBreakpoints]: 'off' }).cacheBreakpoints, false, 'off, for an address that does not take them');
    assert.equal(read({ [MODEL_SETTINGS.cacheBreakpoints]: 'on' }).cacheBreakpoints, true);
    for (const value of ['true', 'false', 'OFF', 'yes', '1']) refused({ [MODEL_SETTINGS.cacheBreakpoints]: value }, MODEL_SETTINGS.cacheBreakpoints, 'not_on_or_off');
    for (const purpose of CHAT_PURPOSES) {
        const name = MODEL_SETTINGS[`${purpose}Fast`];
        assert.equal(name, `${MODEL_SETTINGS[purpose]}_FAST`, 'each kind of call\'s own, beside its model\'s');
        assert.deepEqual(read({ [name]: 'on' }).fast, [purpose], `${name} sends its own kind of call Fast, and no other`);
        assert.deepEqual(read({ [name]: 'off' }).fast, []);
        refused({ [name]: 'fast' }, name, 'not_on_or_off');
    }
    assert.deepEqual(read(Object.fromEntries(CHAT_PURPOSES.map((purpose) => [MODEL_SETTINGS[`${purpose}Fast`], 'on']))).fast, [...CHAT_PURPOSES]);
});

test('.env.example names every setting of the models once but their key, which a process reads from a file, beside the core\'s own, and holds no value of one, so that a copy of it starts once the key and the models are given, and not before', () => {
    const example = readFileSync(join(import.meta.dirname, '..', '..', '..', '.env.example'), 'utf8');
    const own = new Set<string>(Object.values(MODEL_SETTINGS));
    const lines = example.split('\n').filter((line) => own.has(line.slice(0, line.indexOf('='))));
    const names = lines.map((line) => line.slice(0, line.indexOf('=')));
    // @lesson -- a setting added to the reader and not to the example: nobody who copies the file learns it exists.
    assert.deepEqual([...names].sort(), Object.values(MODEL_SETTINGS).filter((name) => name !== MODEL_SETTINGS.apiKey).sort());
    assert.ok(lines.every((line) => /^[A-Z_]+=$/.test(line)), 'a name and an empty value, nothing else');
    const copied = Object.fromEntries(names.map((name) => [name, '']));
    assert.equal(readModelSettings({ ...copied, ...EVERY_MODEL, [MODEL_SETTINGS.apiKey]: KEY }, COLUMNS).baseUrl, DEFAULTS.baseUrl);
    assert.throws(() => readModelSettings({ ...copied, [MODEL_SETTINGS.apiKey]: KEY }, COLUMNS),
        (error: unknown) => error instanceof SettingRefused && error.setting === MODEL_SETTINGS.extraction && error.reason === 'missing');
});
