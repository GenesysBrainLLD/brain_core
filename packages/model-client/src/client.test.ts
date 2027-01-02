// The client against two doubles on the loopback, OpenAI's and a gateway's compatible with OpenAI's API, each lesson on both
// wherever the gateway relays what OpenAI answers: the two surfaces and their paths, never the Responses API; the headers of
// ours, sent to a gateway of ours alone (GENESYSBRAIN_MODEL_GATEWAY_HEADERS), under the names the settings give, the
// idempotency key the same on every attempt of one call; every answer that is not a success mapped to its outcome, by the
// status and by OpenAI's own members alone, OpenAI's errors as OpenAI answers them and as a gateway relays them, and the five
// codes of a gateway's contract; the wait before another attempt, `retry-after` first, in seconds or as a date; each attempt
// within its budget; the call's signal ending the request in flight and the pause; the usage read; the embeddings mapped by
// their index and their model never swapped; an answer read to its bound and no further; and neither the key nor a request's
// cache key in a failure or a usage, whatever the answer said.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inspect } from 'node:util';
import {
    ModelClient, EmbeddingModelSwapped, UNDER_WAY_MS, cacheKeyOf, surfaceUrl, type CallOptions, type ChatAnswer, type ChatTextPart, type ModelClientOptions, type ProjectRef,
} from './client.ts';
import {
    ModelCallDeferred, ModelCallFailure, ModelCallMisconfigured, ModelCallRefused, ModelCallRetryable, ModelCallStopped, ModelCallTimedOut, ModelNotServed, wasCut,
} from './outcomes.ts';
import { CHAT_PURPOSES, MODEL_SETTINGS, readModelSettings } from './settings.ts';
import { EVERY_MODEL } from './testing/models.ts';
import {
    OPENAI_ERRORS, chatAnswer, chatUsage, embeddingsAnswer, openaiDouble, openaiError, type DoubleServer,
} from './testing/openaiDouble.ts';
import { GATEWAY_CODES, gatewayDouble, gatewayError, type GatewayCode } from './testing/gatewayDouble.ts';
import type { Answer, Received, Script } from './testing/server.ts';

const KEY = 'sk-TEST-key-0123456789abcdefghijklmnopqrstuvwxyz';
const PROJECT = { id: 'prj_0123456789abcdef01234567', incarnation: '0f8e1c2a-5b6d-4e7f-8a9b-0c1d2e3f4a5b' };
const CALL: CallOptions = { purpose: 'extraction', project: PROJECT };
const JSON_OBJECT = { type: 'json_object' } as const;
const MASKED = 'Return JSON: what did [PERSON_0123456789abcdef_1] pay [ORG_0123456789abcdef_2]? [AMOUNT_0123456789abcdef_3]';
const EMBED = { model: 'text-embedding-3-large', input: ['[PERSON_0123456789abcdef_1] paid'], dimensions: 1536 } as const;

type Double = (script: Script) => Promise<DoubleServer>;

/**
 * The two addresses a call goes to, each a double on the loopback: its name, how it is made, and how it gives what OpenAI
 * answers -- OpenAI's double as OpenAI does; a gateway's as it relays it, unchanged --, and a failure another attempt gets
 * past: OpenAI's overload, or with a wait its rate limit, which a gateway relays as it is.
 */
type Address = {
    readonly name: string;
    readonly make: Double;
    readonly success: (answer: Answer) => Answer;
    readonly error: (answer: Answer) => Answer;
    readonly busy: (retryAfterSeconds?: number) => Answer;
};
const OPENAI: Address = {
    name: 'OpenAI', make: openaiDouble, success: (answer) => answer, error: (answer) => answer,
    busy: (retryAfterSeconds) => (retryAfterSeconds === undefined ? OPENAI_ERRORS.overloaded() : OPENAI_ERRORS.rateLimited(String(retryAfterSeconds))),
};
const GATEWAY: Address = { ...OPENAI, name: 'a gateway', make: gatewayDouble };
const DOUBLES: readonly Address[] = [OPENAI, GATEWAY];

/** The setting that says the address is a gateway of ours, on: what the lessons of our headers run with. */
const GATEWAY_HEADERS = { [MODEL_SETTINGS.gatewayHeaders]: 'on' } as const;

function clientOf(double: DoubleServer, extra: Record<string, string> = {}, options: Omit<ModelClientOptions, 'settings'> = {}): ModelClient {
    const settings = readModelSettings({ ...EVERY_MODEL, [MODEL_SETTINGS.baseUrl]: double.url, [MODEL_SETTINGS.apiKey]: KEY, ...extra }, { purposes: CHAT_PURPOSES, dimensions: 1536 });
    return new ModelClient({ random: () => 0, ...options, settings });
}

/** A double for the suite's length: closed at its end whatever happened. */
async function withDouble<T>(make: Double, script: Script, run: (double: DoubleServer) => Promise<T>): Promise<T> {
    const double = await make(script);
    try {
        return await run(double);
    } finally {
        await double.close();
    }
}

const chat = (client: ModelClient, options: CallOptions = CALL) => client.chat({ model: 'gpt-5.6-luna', messages: [{ role: 'user', content: MASKED }], responseFormat: JSON_OBJECT }, options);

/** What a failed call came to, and how many requests it made; the client is the double's, with `made`'s settings when given. */
async function outcomeOf(make: Double, script: Script, run: (client: ModelClient) => Promise<unknown> = (client) => chat(client),
    made: (double: DoubleServer) => ModelClient = (double) => clientOf(double)): Promise<{ readonly error: unknown; readonly requests: number }> {
    return withDouble(make, script, async (double) => {
        const error = await run(made(double)).then(() => null, (e: unknown) => e);
        return { error, requests: double.requests.length };
    });
}

/** Whether `error` is of `kind` itself, not of a class beneath it: a refusal that lasts is not a model not served. */
const exactly = (error: unknown, kind: new (...args: never[]) => ModelCallFailure): boolean => error instanceof kind && Object.getPrototypeOf(error) === kind.prototype;

/** What a failure says, everywhere it says anything: its message, its stack, its causes, and its own members. */
function everythingSaid(error: unknown): string {
    const said: string[] = [];
    for (let e: unknown = error, depth = 0; e !== undefined && e !== null && depth < 10; e = (e as { cause?: unknown }).cause, depth++) {
        said.push(String((e as Error).message), String((e as Error).stack), JSON.stringify(e, Object.getOwnPropertyNames(e)));
    }
    said.push(inspect(error, { depth: 10, showHidden: true }));
    return said.join('\n');
}

/** Whether `text` holds the key, or any twelve of its characters in a row, read here as the suite reads it, not as the client does. */
function holdsTheKey(text: string): boolean {
    for (let at = 0; at + 12 <= KEY.length; at++) if (text.includes(KEY.slice(at, at + 12))) return true;
    return text.includes('sk-');
}

test('the two surfaces, each at its path under the base -- OpenAI\'s /v1 or a gateway\'s root --, and never the Responses API', async () => {
    for (const at of DOUBLES) {
        await withDouble(at.make, (request) => at.success(request.path.endsWith('/embeddings') ? embeddingsAnswer([[0.1, 0.2]]) : chatAnswer('{"ok":true}')), async (double) => {
            const client = clientOf(double);
            assert.equal((await chat(client)).content, '{"ok":true}', at.name);
            assert.deepEqual((await client.embeddings(EMBED, { ...CALL, purpose: 'embedding' })).vectors, [[0.1, 0.2]]);
            assert.deepEqual(double.requests.map((r) => r.path), ['/v1/chat/completions', '/v1/embeddings'], at.name);
            assert.ok(double.requests.every((r) => !r.path.includes('responses')));
            const [sentChat, sentEmbeddings] = double.requests.map((r) => r.body as Record<string, unknown>);
            assert.deepEqual(sentChat, { model: 'gpt-5.6-luna', messages: [{ role: 'user', content: MASKED }], response_format: { type: 'json_object' } });
            // @lesson -- the width not sent: the provider answers at its own, 3,072 for the large model, and no column holds it.
            assert.deepEqual(sentEmbeddings, { ...EMBED, encoding_format: 'float' });
        });
    }
});

// @lesson -- red where a client built of a chat's settings alone, the masker's, sends an embeddings request: the embeddings' budget is
// apart from the chats', and such a client holds none, so the request goes with no bound on its attempt, a call no process of its makes.
test('a client built for chats alone refuses an embeddings request before any, a TypeError, and sends its chats', async () => {
    await withDouble(OPENAI.make, () => OPENAI.success(chatAnswer('{"ok":true}')), async (double) => {
        const settings = readModelSettings({ [MODEL_SETTINGS.answer]: 'gpt-5.6-luna', [MODEL_SETTINGS.reason]: 'gpt-5.6-luna', [MODEL_SETTINGS.baseUrl]: double.url, [MODEL_SETTINGS.apiKey]: KEY },
            { purposes: ['answer', 'reason'], dimensions: null });
        const client = new ModelClient({ random: () => 0, settings });
        await assert.rejects(client.embeddings(EMBED, { ...CALL, purpose: 'embedding' }), TypeError);
        assert.equal(double.requests.length, 0, 'no request');
        assert.equal((await chat(client)).content, '{"ok":true}');
    });
});

// @lesson -- a prompt sent as one text whatever its caller knows of it: the provider's cache is written at the end of the one message
// alone, which the next call never repeats, so a work whose calls repeat a prefix reads none of it back and pays every prompt as a write.
test('a chat\'s message in parts, its cache\'s mode, its tier and its cache key go as given, each only when given', async () => {
    const parts: readonly ChatTextPart[] = [{ type: 'text', text: 'Return JSON:\n', prompt_cache_breakpoint: { mode: 'explicit' } }, { type: 'text', text: MASKED }];
    for (const at of DOUBLES) {
        await withDouble(at.make, () => at.success(chatAnswer('{}', { tier: 'fast' })), async (double) => {
            const client = clientOf(double);
            const answer = await client.chat({
                model: 'gpt-5.6-luna', messages: [{ role: 'user', content: parts }], responseFormat: JSON_OBJECT, promptCacheMode: 'explicit', serviceTier: 'fast',
                cacheKey: 'k0Paque-key_1',
            }, CALL);
            await chat(client);
            const [given, plain] = double.requests.map((r) => r.body as Record<string, unknown>);
            assert.deepEqual(given, {
                model: 'gpt-5.6-luna', messages: [{ role: 'user', content: parts }], response_format: { type: 'json_object' }, prompt_cache_options: { mode: 'explicit' },
                service_tier: 'fast', prompt_cache_key: 'k0Paque-key_1',
            }, at.name);
            assert.deepEqual(plain, { model: 'gpt-5.6-luna', messages: [{ role: 'user', content: MASKED }], response_format: { type: 'json_object' } }, 'none, when none is given');
            assert.equal(answer.usage.tier, 'fast', 'the tier the answer says served it');
        });
    }
});

test('the base address is the one configured, its path kept and its version segment never repeated', () => {
    assert.equal(surfaceUrl('https://api.openai.com/v1', 'v1/chat/completions').href, 'https://api.openai.com/v1/chat/completions');
    assert.equal(surfaceUrl('https://api.openai.com/v1/', 'v1/embeddings').href, 'https://api.openai.com/v1/embeddings');
    assert.equal(surfaceUrl('https://gateway.example.internal', 'v1/embeddings').href, 'https://gateway.example.internal/v1/embeddings');
    assert.equal(surfaceUrl('https://proxy.example.internal/models/', 'v1/chat/completions').href, 'https://proxy.example.internal/models/v1/chat/completions');
    assert.equal(surfaceUrl('https://eu.api.openai.com/v1', 'v1/chat/completions').host, 'eu.api.openai.com');
});

test('to a gateway of ours, each call carries its project, its purpose, its attempt\'s budget, the key and its JSON\'s type, an idempotency key the same on its every attempt and another on the next call, each under the name the settings give', async () => {
    for (const at of DOUBLES) {
        await withDouble(at.make, [at.busy(), at.success(chatAnswer('{}')), at.success(chatAnswer('{}'))], async (double) => {
            const client = clientOf(double, { [MODEL_SETTINGS.timeoutMs]: '45000', ...GATEWAY_HEADERS });
            await chat(client);
            await chat(client, { purpose: 'brief', project: null, timeoutMs: 12_000 });
            const [first, retry, other] = double.requests.map((r) => r.headers);
            assert.equal(first.authorization, `Bearer ${KEY}`, at.name);
            // @lesson -- the body's type not sent: an address that reads a body by its type reads ours as no JSON.
            assert.equal(first['content-type'], 'application/json');
            // @lesson -- the project's header or the purpose's not sent: a gateway of ours can tell neither the tenant nor the task.
            assert.equal(first['x-genesysbrain-project'], `${PROJECT.id}.${PROJECT.incarnation}`);
            assert.equal(first['x-genesysbrain-purpose'], 'extraction');
            assert.equal(first['x-genesysbrain-timeout-ms'], '45000');
            assert.match(first['x-genesysbrain-idempotency-key'], /^[0-9a-f-]{36}$/);
            // @lesson -- a key drawn again for the second attempt: a gateway that ran the first would run the call twice.
            assert.equal(retry['x-genesysbrain-idempotency-key'], first['x-genesysbrain-idempotency-key'], 'the same logical call, the same key');
            assert.notEqual(other['x-genesysbrain-idempotency-key'], first['x-genesysbrain-idempotency-key'], 'another call, another key');
            assert.deepEqual([other['x-genesysbrain-purpose'], other['x-genesysbrain-timeout-ms'], 'x-genesysbrain-project' in other], ['brief', '12000', false]);
        });
        await withDouble(at.make, [at.success(chatAnswer('{}'))], async (double) => {
            const names = {
                [MODEL_SETTINGS.projectHeader]: 'x-our-tenant', [MODEL_SETTINGS.purposeHeader]: 'x-our-task',
                [MODEL_SETTINGS.idempotencyHeader]: 'x-our-key', [MODEL_SETTINGS.deadlineHeader]: 'x-our-deadline',
            };
            await chat(clientOf(double, { ...names, ...GATEWAY_HEADERS }), { ...CALL, idempotencyKey: 'job-7:attempt-1', timeoutMs: 9_000 });
            const [sent] = double.requests.map((r) => r.headers);
            // @lesson -- a header's name read from the settings and not used: a proxy that maps the configured names reads no
            // key and no deadline, and runs a retried call twice.
            assert.deepEqual([sent['x-our-tenant'], sent['x-our-task'], sent['x-our-key'], sent['x-our-deadline']],
                [`${PROJECT.id}.${PROJECT.incarnation}`, 'extraction', 'job-7:attempt-1', '9000'], at.name);
            assert.deepEqual(Object.keys(sent).filter((name) => name.startsWith('x-genesysbrain-')), [], 'nothing under the default names');
        });
    }
});

test('our headers go to a gateway of ours alone: off, the default, a call on each surface sends `authorization`, `content-type` and `accept`, nothing of ours; on, the four, the idempotency key the same on every attempt', async () => {
    const OURS = ['x-genesysbrain-project', 'x-genesysbrain-purpose', 'x-genesysbrain-idempotency-key', 'x-genesysbrain-timeout-ms'];
    // What a request carries that a transport adds whatever the caller sends: these and the three of the caller's are all an
    // OpenAI request may hold with the setting off.
    const TRANSPORT = ['host', 'connection', 'content-length', 'user-agent', 'accept-language', 'sec-fetch-mode', 'accept-encoding'];
    const surfaces = {
        chat: (client: ModelClient) => chat(client),
        embeddings: (client: ModelClient) => client.embeddings(EMBED, { ...CALL, purpose: 'embedding' }),
    } as const;
    const answer = (path: string) => (path.endsWith('/embeddings') ? embeddingsAnswer([[0.1, 0.2]]) : chatAnswer('{}'));
    for (const [surface, call] of Object.entries(surfaces)) {
        for (const on of [false, true]) {
            // The first attempt meets an overload, so that the second shows what every attempt sends.
            await withDouble(openaiDouble, (request, index) => (index === 0 ? OPENAI_ERRORS.overloaded() : answer(request.path)), async (double) => {
                await call(clientOf(double, on ? GATEWAY_HEADERS : {}));
                assert.equal(double.requests.length, 2, `${surface}: two attempts`);
                const [first, second] = double.requests.map((r) => r.headers);
                if (!on) {
                    // @lesson -- red where our headers go to OpenAI, the setting off: a provider that never reads them is handed
                    // the project and its incarnation, the work's purpose and its budget.
                    for (const sent of [first!, second!]) {
                        assert.deepEqual(Object.keys(sent).filter((name) => OURS.includes(name) || name.startsWith('x-genesysbrain-')), [], `${surface}, off: nothing of ours`);
                        assert.deepEqual(Object.keys(sent).filter((name) => !TRANSPORT.includes(name)).sort(), ['accept', 'authorization', 'content-type'], `${surface}, off: the three alone`);
                    }
                } else {
                    // @lesson -- the setting on and our headers not sent: a gateway of ours can tell no tenant, no task, no key.
                    for (const sent of [first!, second!]) assert.deepEqual(OURS.map((name) => name in sent), [true, true, true, true], `${surface}, on: the four`);
                    assert.equal(second!['x-genesysbrain-idempotency-key'], first!['x-genesysbrain-idempotency-key'], `${surface}, on: one key for both attempts`);
                }
            });
        }
    }
});

test('a call whose purpose, project or idempotency key is not of its form is refused before any request, a TypeError', async () => {
    for (const at of DOUBLES) {
        await withDouble(at.make, () => at.success(chatAnswer('{}')), async (double) => {
            const client = clientOf(double);
            const bad: readonly CallOptions[] = [
                { ...CALL, purpose: 'Extraction' }, { ...CALL, purpose: 'extraction\r\nx-injected: 1' },
                { ...CALL, project: { id: 'prj.with.dots', incarnation: PROJECT.incarnation } }, { ...CALL, project: { id: PROJECT.id, incarnation: 'has blanks' } },
                { ...CALL, idempotencyKey: 'a key with blanks' }, { ...CALL, idempotencyKey: 'k'.repeat(129) },
            ];
            // @lesson -- a header's value unchecked: a purpose or a key of any characters reaches the request, or breaks it at fetch.
            for (const options of bad) await assert.rejects(chat(client, options), TypeError, JSON.stringify(options));
            assert.equal(double.requests.length, 0, `${at.name}: no request made`);
        });
    }
});

type Case = readonly [string, Answer, new (...args: never[]) => ModelCallFailure, number, Record<string, unknown>];

test('OpenAI\'s errors, each to its outcome, as OpenAI answers them and as a gateway relays them: a refusal that lasts and a configuration never tried again, a quota deferred with its wait, a failure that may clear tried again', async () => {
    const cases: readonly Case[] = [
        ['the quota spent, as a 429', OPENAI_ERRORS.quota(), ModelCallDeferred, 1, { status: 429, code: 'insufficient_quota', retryAfterMs: null }],
        // @lesson -- a deferral's wait dropped: the queue asks again at once, and meets the quota again.
        ['the quota spent, a wait given', OPENAI_ERRORS.quota('42'), ModelCallDeferred, 1, { status: 429, code: 'insufficient_quota', retryAfterMs: 42_000 }],
        ['a context too long', OPENAI_ERRORS.contextTooLong(), ModelCallRefused, 1, { status: 400, code: 'context_length_exceeded', param: 'messages' }],
        ['a content filter', OPENAI_ERRORS.contentFiltered(), ModelCallRefused, 1, { status: 400, code: 'content_filter' }],
        ['a value the model refuses', OPENAI_ERRORS.unsupportedTemperature(), ModelCallRefused, 1, { status: 400, code: 'unsupported_value', param: 'temperature' }],
        ['a request too large', OPENAI_ERRORS.tooLarge(), ModelCallRefused, 1, { status: 413 }],
        // @lesson -- a 404 that names no model read as a failure to try again: a wrong path asked twice for every call.
        ['a path not served, no code', OPENAI_ERRORS.unknownUrl(), ModelCallRefused, 1, { status: 404, code: null }],
        ['a key refused', OPENAI_ERRORS.invalidKey(KEY), ModelCallMisconfigured, 1, { status: 401, code: 'invalid_api_key' }],
        ['a scope refused', OPENAI_ERRORS.noAccess(), ModelCallMisconfigured, 1, { status: 403 }],
        ['a model not served', OPENAI_ERRORS.modelNotFound('gpt-5.6-luna'), ModelNotServed, 1, { status: 404, code: 'model_not_found', model: 'gpt-5.6-luna' }],
        ['a server error, twice', OPENAI_ERRORS.serverError(), ModelCallRetryable, 2, { status: 500 }],
        ['overloaded, twice', OPENAI_ERRORS.overloaded(), ModelCallRetryable, 2, { status: 503 }],
        ['rate limited, twice', OPENAI_ERRORS.rateLimited('0.01'), ModelCallRetryable, 2, { status: 429, code: 'rate_limit_exceeded', retryAfterMs: 10 }],
    ];
    for (const at of DOUBLES) {
        for (const [what, answer, kind, requests, facts] of cases) {
            const outcome = await outcomeOf(at.make, () => at.error(answer));
            assert.ok(exactly(outcome.error, kind), `${at.name}, ${what}: ${String(outcome.error)}`);
            // @lesson -- every error retried, or a refusal retried: a refusal that lasts sent twice, the key refused twice.
            assert.equal(outcome.requests, requests, `${at.name}, ${what}: its requests`);
            for (const [member, value] of Object.entries(facts)) assert.deepEqual((outcome.error as unknown as Record<string, unknown>)[member], value, `${at.name}, ${what}: ${member}`);
        }
    }
});

test('a status no code explains, on both addresses: a 402 deferred with its wait, and 408, 504 and 529 failures another attempt may get past', async () => {
    // OpenAI answers none of these with a code of its own: each is what a gateway, a proxy or a load balancer in front of it
    // answers, with a body that may not be JSON at all.
    const cases: readonly Case[] = [
        // @lesson -- a 402's wait dropped: a deferral the queue was told when to end, asked again at once.
        ['a 402 with a wait', { status: 402, headers: { 'retry-after': '60' }, body: { error: { message: 'payment required', type: 'billing', code: null } } }, ModelCallDeferred, 1, { status: 402, retryAfterMs: 60_000 }],
        ['a 408', { status: 408, body: 'Request Timeout' }, ModelCallRetryable, 2, { status: 408, code: null }],
        // @lesson -- a 504 read as a refusal that lasts: a gateway's timeout ends a call that a second attempt answers.
        ['a 504', { status: 504, body: '<html><body>Gateway Timeout</body></html>' }, ModelCallRetryable, 2, { status: 504, code: null }],
        ['a 529', openaiError(529, 'server_error', null, 'overloaded'), ModelCallRetryable, 2, { status: 529, code: null }],
    ];
    for (const at of DOUBLES) {
        for (const [what, answer, kind, requests, facts] of cases) {
            const outcome = await outcomeOf(at.make, () => answer);
            assert.ok(exactly(outcome.error, kind), `${at.name}, ${what}: ${String(outcome.error)}`);
            assert.equal(outcome.requests, requests, `${at.name}, ${what}: its requests`);
            for (const [member, value] of Object.entries(facts)) assert.deepEqual((outcome.error as unknown as Record<string, unknown>)[member], value, `${at.name}, ${what}: ${member}`);
        }
    }
});

test('a gateway\'s own codes, the five of its contract, each to its outcome by OpenAI\'s own `code`, never by its status alone: a stop, a deferral with the wait it gives or none, a replay, and two refusals it relays', async () => {
    const outcomes: Readonly<Record<GatewayCode, readonly [new (...args: never[]) => ModelCallFailure, number]>> = {
        tenant_offboarded: [ModelCallStopped, 1],
        budget_exhausted: [ModelCallDeferred, 1],
        // Finished: its answer is never given again, and a new call, under a new key, gets past it (the lesson after this one).
        idempotency_key_replayed: [ModelCallRetryable, 1],
        all_providers_rejected: [ModelCallRefused, 1],
        upstream_content_filtered: [ModelCallRefused, 1],
    };
    // @lesson -- a code of the contract with no lesson: the client's reading of it held by nothing.
    assert.deepEqual(Object.keys(outcomes).sort(), Object.keys(GATEWAY_CODES).sort(), 'every code of the contract, and only those');
    for (const [code, [kind, requests]] of Object.entries(outcomes) as Array<[GatewayCode, readonly [new (...args: never[]) => ModelCallFailure, number]]>) {
        const outcome = await outcomeOf(gatewayDouble, () => gatewayError(code));
        // @lesson -- a gateway's code read by its status alone: its stop a configuration, its budget a refusal, a refusal it relays
        // on a 502 a failure to try again.
        assert.ok(exactly(outcome.error, kind), `${code}: ${String(outcome.error)}`);
        assert.equal(outcome.requests, requests, `${code}: its requests`);
        assert.equal((outcome.error as ModelCallFailure).status, GATEWAY_CODES[code], code);
        assert.equal((outcome.error as ModelCallFailure).code, code, code);
    }
    // A budget spent until its period ends: deferred, the wait the gateway gives handed on, or none when it gives none.
    const budget = await outcomeOf(gatewayDouble, () => gatewayError('budget_exhausted', { retryAfter: 3_600 }));
    assert.ok(budget.error instanceof ModelCallDeferred && budget.error.retryAfterMs === 3_600_000 && budget.requests === 1, String(budget.error));
    const unsaid = await outcomeOf(gatewayDouble, () => gatewayError('budget_exhausted'));
    assert.ok(unsaid.error instanceof ModelCallDeferred && unsaid.error.retryAfterMs === null && unsaid.requests === 1, String(unsaid.error));
    // Each code by itself: the budget's 402 and its quota type both defer alone, so it is asked once more on a status and a type
    // that would refuse it -- as is every other code, on a status that would read it otherwise.
    for (const [code, status, kind] of [
        ['budget_exhausted', 400, ModelCallDeferred], ['tenant_offboarded', 400, ModelCallStopped], ['idempotency_key_replayed', 400, ModelCallRetryable],
        ['all_providers_rejected', 503, ModelCallRefused], ['upstream_content_filtered', 503, ModelCallRefused],
    ] as const) {
        const read = await outcomeOf(gatewayDouble, () => ({ status, body: { error: { message: 'm', type: 'invalid_request_error', param: null, code } } }));
        // @lesson -- a gateway's budget read by its 402 or its quota type alone: its code, on any other status, a refusal that lasts.
        assert.ok(exactly(read.error, kind) && (read.error as ModelCallFailure).code === code, `${code} on a ${status}: ${String(read.error)}`);
    }
});

test('a gateway\'s final replay ends the call at once, a retry: no attempt under the same key after it, and the next call, under a new key, runs; one in flight is asked again under the same key, after its wait', async () => {
    // A gateway's alone, which reads our idempotency key (the setting on): OpenAI keeps no key of ours, and never answers a replay.
    const completed = new Set<string>();
    const gateway = (request: Received): Answer => {
        const key = request.headers['x-genesysbrain-idempotency-key'] ?? '';
        if (completed.has(key)) return gatewayError('idempotency_key_replayed');
        completed.add(key);
        // The first request under a key runs to its end, and its answer is lost on the way back; a request under a new key runs.
        return completed.size === 1 ? { drop: true } : chatAnswer('{"a":"new call"}');
    };
    await withDouble(gatewayDouble, gateway, async (double) => {
        const client = clientOf(double, { [MODEL_SETTINGS.attempts]: '3', ...GATEWAY_HEADERS });
        const error = await chat(client).then(() => null, (e: unknown) => e);
        // @lesson -- a final replay read as a refusal that lasts: an answer lost after the gateway ran the call fails its job
        // for good, where a new call, under a new key, runs.
        assert.ok(error instanceof ModelCallRetryable && error.code === 'idempotency_key_replayed' && error.retryAfterMs === null, String(error));
        // @lesson -- a final replay tried again under the same key: each attempt meets it again, and spends the call's attempts.
        assert.equal(double.requests.length, 2, 'the lost answer, then the replay; no third attempt under that key');
        const [lost, replayed] = double.requests.map((r) => r.headers['x-genesysbrain-idempotency-key']);
        assert.equal(replayed, lost, 'one logical call, one key');
        assert.equal((await chat(client)).content, '{"a":"new call"}', 'the queue\'s next attempt: a new logical call');
        assert.notEqual(double.requests[2]!.headers['x-genesysbrain-idempotency-key'], lost, 'under a new key');
    });
    // Still in flight, the replay says when to ask again: the same key, asked again after it.
    await withDouble(gatewayDouble, [gatewayError('idempotency_key_replayed', { retryAfter: 0 }), chatAnswer('{"a":"same call"}')], async (double) => {
        assert.equal((await chat(clientOf(double, GATEWAY_HEADERS))).content, '{"a":"same call"}');
        const [first, second] = double.requests;
        assert.equal(second!.headers['x-genesysbrain-idempotency-key'], first!.headers['x-genesysbrain-idempotency-key'], 'the same key, the same logical call');
    });
});

/** `answer` with its `retry-after` given as `value`. */
const withRetryAfter = (answer: Answer, value: string): Answer => ('status' in answer ? { ...answer, headers: { ...answer.headers, 'retry-after': value } } : answer);

test('a failure that may clear is tried again after the answer\'s retry-after, in seconds or as a date on the client\'s clock, and the second answer is the call\'s', async () => {
    const NOW = Date.UTC(2026, 10, 13, 12, 0, 0);
    const date = (fromNow: number) => new Date(NOW + fromNow).toUTCString();
    const onTheClock = (double: DoubleServer) => clientOf(double, {}, { now: () => NOW });
    for (const at of DOUBLES) {
        // Without one, a backoff below 100 ms on the first retry; and a wait past the longest the client waits ends the call, the wait handed back.
        await withDouble(at.make, [at.busy(), at.success(chatAnswer('{}'))], async (double) => {
            await chat(clientOf(double, {}, { random: () => 0.999 }));
            assert.ok(double.requests[1]!.at - double.requests[0]!.at < 1_000, at.name);
        });
        const long = await outcomeOf(at.make, () => at.busy(120));
        assert.ok(long.error instanceof ModelCallRetryable && long.requests === 1 && long.error.retryAfterMs === 120_000, `${at.name}: ${String(long.error)}`);
        // A date: the wait until it, from the client's clock.
        await withDouble(at.make, [withRetryAfter(at.busy(), date(1_000)), at.success(chatAnswer('{"second":true}'))], async (double) => {
            assert.equal((await chat(onTheClock(double))).content, '{"second":true}');
            const waited = double.requests[1]!.at - double.requests[0]!.at;
            // @lesson -- a retry-after given as a date read as none: the second attempt comes at once, inside the wait the answer gave.
            assert.ok(waited >= 990, `${at.name}: waited ${waited} ms for a date a second ahead`);
        });
        const later = await outcomeOf(at.make, () => withRetryAfter(at.busy(), date(120_000)), (client) => chat(client), onTheClock);
        assert.ok(later.error instanceof ModelCallRetryable && later.requests === 1 && later.error.retryAfterMs === 120_000, `${at.name}: ${String(later.error)}`);
        // A quota's date, handed on to the queue; one passed already is no wait at all, never a wait below none.
        const quota = await outcomeOf(at.make, () => at.error(OPENAI_ERRORS.quota(date(60_000))), (client) => chat(client), onTheClock);
        assert.ok(quota.error instanceof ModelCallDeferred && quota.error.retryAfterMs === 60_000, `${at.name}: ${String(quota.error)}, ${(quota.error as ModelCallFailure).retryAfterMs}`);
        const passed = await outcomeOf(at.make, () => at.error(OPENAI_ERRORS.quota(date(-60_000))), (client) => chat(client), onTheClock);
        assert.ok(passed.error instanceof ModelCallDeferred && passed.error.retryAfterMs === 0, `${at.name}: ${String(passed.error)}, ${(passed.error as ModelCallFailure).retryAfterMs}`);
    }
});

test('a dropped connection and an attempt past its budget are failures another attempt may get past; each attempt ends at its own budget, the call\'s or the embeddings\'', async () => {
    for (const at of DOUBLES) {
        const dropped = await outcomeOf(at.make, [{ drop: true }, at.success(chatAnswer('{"after":"drop"}'))], async (client) => (await chat(client)).content);
        assert.deepEqual(dropped, { error: null, requests: 2 }, at.name);
        await withDouble(at.make, () => ({ hang: true }), async (double) => {
            const started = performance.now();
            const error = await chat(clientOf(double, { [MODEL_SETTINGS.attempts]: '2' }), { ...CALL, timeoutMs: 1_000 }).then(() => null, (e: unknown) => e);
            const took = performance.now() - started;
            assert.ok(error instanceof ModelCallRetryable && error.cause instanceof ModelCallTimedOut, String(error));
            assert.equal(double.requests.length, 2);
            await double.abandoned(0);
            await double.abandoned(1);
            // @lesson -- the attempt's timer on the settings' budget, not the call's own: two attempts of a second each take two
            // minutes, a call's own budget of the core's ignored.
            assert.ok(took >= 1_900 && took < 5_000, `${at.name}: two attempts of a 1 s budget took ${Math.round(took)} ms`);
        });
        await withDouble(at.make, () => ({ hang: true }), async (double) => {
            const client = clientOf(double, { [MODEL_SETTINGS.embeddingTimeoutMs]: '1000', [MODEL_SETTINGS.attempts]: '1', ...GATEWAY_HEADERS });
            const started = performance.now();
            const call = client.embeddings(EMBED, { ...CALL, purpose: 'embedding' }).then(() => null, (e: unknown) => e);
            await double.arrived(1);
            // @lesson -- the embeddings on the chat's budget: a request the settings give 1 s told a gateway, and held, for 60.
            assert.equal(double.requests[0]!.headers['x-genesysbrain-timeout-ms'], '1000', `${at.name}: the embeddings' own budget in the deadline's header`);
            const error = await call;
            const took = performance.now() - started;
            assert.ok(error instanceof ModelCallRetryable && error.cause instanceof ModelCallTimedOut, String(error));
            await double.abandoned(0);
            assert.ok(took >= 950 && took < 5_000, `${at.name}: an embeddings request of a 1 s budget took ${Math.round(took)} ms`);
        });
    }
});

/** What a failure says of its provider: whether it took the call, and whether it was away. */
const saysOf = (error: unknown) => (error instanceof ModelCallFailure ? { taken: error.taken, away: error.away } : error);
const [ANSWERED, AWAY, UNSAID] = [{ taken: true, away: false }, { taken: false, away: true }, { taken: false, away: false }];

/** What Node's fetch rejects with where its request failed: `cause`, a system's or undici's error, an aggregate's among them, with its code and its call. */
const failedBy = (cause: { readonly code: string; readonly syscall?: string; readonly errors?: readonly object[] }) =>
    new TypeError('fetch failed', { cause: Object.assign(new Error('TEST'), cause) });

// @lesson -- red with what a provider took read off a status or a time alone (outcomes.ts, failureOfAnswer; client.ts, requestFailure): a work that paid for nothing is counted as one
// that paid, and its queue gives it up; or one cut each time under way is taken for one that paid for nothing, and its queue has it paid for again for as long as it waits.
test('@lesson a failure says whether its provider took the call, answered or cut, and may have it paid for; and, where it did not, whether it was away for any call alike: a rate, an overload, no connection made', async (t) => {
    // The clock a request's time is read on, which the suite alone moves: a machine that stalls makes no connection's drop late.
    const clock = { ms: 0 };
    t.mock.method(performance, 'now', () => clock.ms);
    const answers: ReadonlyArray<readonly [string, Answer, object]> = [
        ['a rate', OPENAI_ERRORS.rateLimited('0'), AWAY], ['a 502', { status: 502, body: '<html>Bad Gateway</html>' }, AWAY], ['a 503', OPENAI_ERRORS.overloaded(), AWAY],
        ['a 529', openaiError(529, 'server_error', null, 'overloaded'), AWAY], ['a rate by its code alone', openaiError(200, 'requests', 'rate_limit_exceeded', 'TEST'), AWAY],
        ['a 500', OPENAI_ERRORS.serverError(), UNSAID], ['a 5xx of a front\'s own', { status: 520, body: 'TEST' }, UNSAID], ['a connection dropped at once', { drop: true }, UNSAID],
        ['a 408', { status: 408, body: 'TEST' }, ANSWERED], ['a 504', { status: 504, body: 'TEST' }, ANSWERED],
        ['an answer that is no JSON', { status: 200, body: 'TEST' }, ANSWERED], ['an answer of no choice', { status: 200, body: { choices: [] } }, ANSWERED],
        ['an error met on the way, on a success', openaiError(200, 'server_error', null, 'TEST'), ANSWERED], ['a replay', gatewayError('idempotency_key_replayed'), ANSWERED],
        ['the model\'s own refusal', chatAnswer(null, { refusal: 'TEST' }), ANSWERED], ['a key refused', OPENAI_ERRORS.invalidKey(KEY), UNSAID], ['a quota', OPENAI_ERRORS.quota(), UNSAID],
    ];
    for (const at of DOUBLES) {
        for (const [what, answer, says] of answers) assert.deepEqual(saysOf((await outcomeOf(at.make, () => answer)).error), says, `${at.name}, ${what}`);
    }
    // A port nothing listens on, and a name of two addresses at which nothing does.
    const nowhere = await withDouble(openaiDouble, [], async (double) => double.url);
    for (const url of [nowhere, nowhere.replace('127.0.0.1', 'localhost')]) assert.deepEqual(saysOf(await chat(clientOf({ url } as DoubleServer)).catch((error: unknown) => error)), AWAY, url);
    // What a fetch of the suite's comes to, `ms` after it was asked: the time counts for a connection that was made, and no answer that began is one not taken.
    const begun = () => new Response(new ReadableStream({ start: (body) => { body.enqueue(new TextEncoder().encode('{"id":')); body.error(failedBy({ code: 'UND_ERR_SOCKET' })); } }));
    const failing = (cause: Parameters<typeof failedBy>[0]) => () => { throw failedBy(cause); };
    assert.equal(UNDER_WAY_MS, 1_000);
    for (const ms of [0, UNDER_WAY_MS - 1, UNDER_WAY_MS, 60_000]) {
        const dropped = ms < UNDER_WAY_MS ? UNSAID : ANSWERED;
        for (const [what, comes, says] of [
            ['an address not found', failing({ code: 'ENOTFOUND', syscall: 'getaddrinfo' }), AWAY], ['a connection not made in time', failing({ code: 'UND_ERR_CONNECT_TIMEOUT' }), AWAY],
            ['no address of several reached', failing({ code: 'ETIMEDOUT', errors: [{ code: 'ETIMEDOUT', syscall: 'connect' }, { code: 'ENETUNREACH', syscall: 'connect' }] }), AWAY],
            ['a connection reset', failing({ code: 'ECONNRESET', syscall: 'read' }), dropped], ['a connection closed', failing({ code: 'UND_ERR_SOCKET' }), dropped],
            ['a connection dropped once the answer had begun', begun, ANSWERED],
        ] as const) {
            const by = async () => { clock.ms += ms; return comes(); };
            const client = clientOf({ url: 'http://127.0.0.1:8/v1' } as DoubleServer, { [MODEL_SETTINGS.attempts]: '1' }, { fetch: by });
            assert.deepEqual(saysOf(await chat(client).catch((error: unknown) => error)), says, `${what}, after ${ms} ms`);
        }
    }
});

// A request larger than all that its account grants in a minute, as the account refuses it; and each thing that makes a wait of such a refusal, which a job must be left to wait for.
// @lesson -- red with a minute that is whole taken for it alone (outcomes.ts, largerThanItsMinute, failureOfAnswer): a job that waits for the end of a day's limit, for its turn in a
// project with a limit of its own or for its requests, or as long as the answer says, is ended within a day; red with a minute said whole by half of its headers, or by one that is no count.
test('@lesson a rate is passed by a request alone, and its provider not away, only where the answer says that the whole of a minute is left, its tokens and its project\'s and some requests, and the request is larger than it by its own length; a rate of requests, a wait named, any other answer says to wait', async () => {
    // A request of some 1,100 characters, 220 tokens at the fewest.
    const long = (client: ModelClient) => client.chat({ model: 'gpt-5.6-luna', messages: [{ role: 'user', content: 'TEST '.repeat(200) }], responseFormat: JSON_OBJECT }, CALL);
    const tokens = (limit: number, left = limit) => ({ 'x-ratelimit-limit-tokens': String(limit), 'x-ratelimit-remaining-tokens': String(left) });
    const project = (limit: number, left = limit) => ({ 'x-ratelimit-limit-project-tokens': String(limit), 'x-ratelimit-remaining-project-tokens': String(left) });
    const whole = tokens(150);
    const rated = (headers: Record<string, string>, error = openaiError(429, 'tokens', 'rate_limit_exceeded', 'TEST')): Answer => ({ ...(error as { status: number; body?: unknown }), headers });
    const cases: ReadonlyArray<readonly [string, Answer, object]> = [
        ['its tokens whole', rated(whole), UNSAID], ['and its requests left', rated({ ...whole, 'x-ratelimit-remaining-requests': '499', 'x-ratelimit-remaining-project-requests': '9' }), UNSAID],
        ['and its project\'s whole', rated({ ...whole, ...project(90) }), UNSAID], ['its project\'s minute alone smaller than it', rated({ ...tokens(30_000), ...project(150) }), UNSAID],
        ['more left than the limit', rated(tokens(150, 151)), UNSAID],
        ['a minute that holds it, whole', rated(tokens(400)), AWAY], ['both of them', rated({ ...tokens(30_000), ...project(400) }), AWAY],
        ['a rate of requests', rated(whole, openaiError(429, 'requests', 'rate_limit_exceeded', 'TEST')), AWAY], ['a wait named', rated({ ...whole, 'retry-after': '642' }), AWAY],
        ['no header', rated({}), AWAY], ['a token spent', rated(tokens(150, 149)), AWAY], ['none left', rated(tokens(150, 0)), AWAY],
        ['its requests spent', rated({ ...whole, 'x-ratelimit-remaining-requests': '0' }), AWAY], ['its project\'s requests spent', rated({ ...whole, 'x-ratelimit-remaining-project-requests': '0' }), AWAY],
        ['its project\'s tokens spent', rated({ ...whole, ...project(90, 12) }), AWAY],
        ['its project\'s half said', rated({ ...whole, 'x-ratelimit-limit-project-tokens': '90' }), AWAY], ['the limit alone', rated({ 'x-ratelimit-limit-tokens': '150' }), AWAY], ['what is left alone', rated({ 'x-ratelimit-remaining-tokens': '150' }), AWAY],
        ['no limit at all', rated(tokens(0)), AWAY], ['no count', rated({ 'x-ratelimit-limit-tokens': '90k', 'x-ratelimit-remaining-tokens': '90k' }), AWAY],
        ['requests that are no count', rated({ ...whole, 'x-ratelimit-remaining-requests': '-1' }), AWAY],
        ['a start too fast', rated(whole, openaiError(429, 'rate_limit_error', 'slow_down', 'TEST')), AWAY], ['a 429 of a front\'s own', rated(whole, { status: 429, body: 'TEST' } as never), AWAY], ['a 503', rated(whole, openaiError(503, 'server_error', null, 'TEST')), AWAY],
    ];
    for (const at of DOUBLES) {
        for (const [what, answer, says] of cases) {
            const { error } = await outcomeOf(at.make, () => answer, long, (double) => clientOf(double, { [MODEL_SETTINGS.attempts]: '1' }));
            assert.ok(exactly(error, ModelCallRetryable), `${at.name}, ${what}: ${String(error)}`);
            assert.deepEqual(saysOf(error), says, `${at.name}, ${what}`);
        }
    }
});

// @lesson -- red with a call known by its last attempt alone (client.ts, #call, `taken`): one cut, and then refused as it is sent again, is taken for one never paid for.
test('@lesson a call that its provider took once was taken, whatever its last attempt met; what it met is the call\'s all the same, its status, its wait and its cause', async (t) => {
    t.mock.method(performance, 'now', () => 0);
    for (const at of DOUBLES) {
        const spent = (script: readonly Answer[]) => outcomeOf(at.make, script, (client) => chat(client), (double) => clientOf(double, { [MODEL_SETTINGS.attempts]: '3' }));
        const cut: Answer = { status: 504, body: 'TEST' };
        for (const [what, script, taken] of [
            ['cut, then refused', [cut, { drop: true }, at.busy(120)], true], ['refused, cut, then refused', [at.busy(0), cut, at.busy(120)], true],
            ['answered with no JSON, then refused', [{ status: 200, body: 'TEST' }, at.busy(120)], true], ['refused each time', [{ drop: true }, at.busy(0), at.busy(120)], false],
        ] as const) {
            const { error, requests } = await spent(script);
            assert.ok(exactly(error, ModelCallRetryable) && requests === script.length, `${at.name}, ${what}: ${String(error)}`);
            const { status, code, retryAfterMs, away } = error as ModelCallFailure;
            assert.deepEqual([(error as ModelCallFailure).taken, status, code, retryAfterMs, away], [taken, 429, 'rate_limit_exceeded', 120_000, true], `${at.name}, ${what}`);
        }
        const dropped = (await spent([cut, { drop: true }, { drop: true }])).error as ModelCallFailure;
        assert.deepEqual([dropped.taken, dropped.status, String(dropped.cause).startsWith('Error: the request failed')], [true, null, true], `${at.name}: the last attempt's own cause`);
    }
});

/** Node's own fetch, its bound on the time an answer may take to begin `ms` in place of its 300 s. */
async function fetchWaiting(ms: number): Promise<typeof fetch> {
    await fetch('data:,');
    const { constructor: Agent } = (globalThis as unknown as Record<symbol, { readonly constructor: new (options: object) => object }>)[Symbol.for('undici.globalDispatcher.1')]!;
    const dispatcher = new Agent({ headersTimeout: ms });
    return (url, init) => fetch(url, { ...init, dispatcher } as RequestInit);
}

// @lesson -- red with a cut tried again whoever calls (client.ts, callerGoesOn): an answer longer than its time is paid twice, and lost twice, where its caller
// would ask for a shorter one; red with the transport's own bound read as a connection dropped (requestFailure).
test('a call whose caller goes on past its failure is tried once where it was cut -- its budget spent, a 408, a 504, the transport\'s own bound --, and again, as any, where it was not; a caller that does not go on has every attempt', async () => {
    const goesOn = { ...CALL, callerGoesOn: true };
    for (const at of DOUBLES) {
        const cut: ReadonlyArray<readonly [string, Script, number, typeof fetch | undefined]> = [
            ['its budget', () => ({ hang: true }), 1_000, undefined], ['a 408', () => at.error(openaiError(408, 'server_error', null, 'TEST')), 20_000, undefined],
            ['a 504', () => at.error(openaiError(504, 'server_error', null, 'TEST')), 20_000, undefined], ['the transport', () => ({ hang: true }), 20_000, await fetchWaiting(1_000)],
        ];
        await Promise.all(cut.flatMap(([why, script, timeoutMs, by]) => ([[goesOn, 1], [CALL, 2]] as const).map(([caller, attempts]) => withDouble(at.make, script, async (double) => {
            const client = clientOf(double, { [MODEL_SETTINGS.attempts]: '2' }, by === undefined ? {} : { fetch: by });
            const error = await chat(client, { ...caller, timeoutMs }).then(() => null, (e: unknown) => e);
            assert.ok(error instanceof ModelCallRetryable && wasCut(error), `${at.name}, ${why}: ${String(error)}`);
            assert.equal(double.requests.length, attempts, `${at.name}, ${why}: ${attempts === 1 ? 'asked once' : 'the control, asked twice'}`);
        }))));
        for (const [why, script] of [['a dropped connection', [{ drop: true }, at.success(chatAnswer('{}'))]], ['a 429', [at.busy(), at.success(chatAnswer('{}'))]]] as const) {
            assert.deepEqual(await outcomeOf(at.make, script, (client) => chat(client, goesOn)), { error: null, requests: 2 }, `${at.name}, ${why}`);
        }
    }
});

// @lesson -- red with each attempt of such a call given its whole time (client.ts, #call, `ends`): a connection dropped near its end is followed by an attempt
// as long again, past the time the caller's work has, and everything the work read is lost with it.
test('a call whose caller goes on past its failure ends within the time it is given, its attempts and the waits between them in all: a connection dropped late leaves the next attempt what is left, and is the last where a wait would outlast it', async () => {
    const reset = () => new TypeError('fetch failed', { cause: Object.assign(new Error('TEST'), { code: 'ECONNRESET' }) });
    const spent = async (dropsAt: number, callerGoesOn: boolean): Promise<{ readonly ms: number; readonly deadlines: number[] }> => {
        const deadlines: number[] = [];
        const late: typeof fetch = async (_, init) => {
            deadlines.push(Number((init!.headers as Record<string, string>)['x-deadline-ms']));
            if (deadlines.length === 1) { await new Promise((resolve) => { setTimeout(resolve, dropsAt); }); throw reset(); }
            return new Promise((_resolve, reject) => { init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason as Error), { once: true }); });
        };
        return withDouble(DOUBLES[0]!.make, [], async (double) => {
            const client = clientOf(double, { [MODEL_SETTINGS.attempts]: '2', [MODEL_SETTINGS.gatewayHeaders]: 'on', [MODEL_SETTINGS.deadlineHeader]: 'x-deadline-ms' }, { fetch: late, random: () => 1 });
            const began = performance.now();
            await assert.rejects(chat(client, { ...CALL, callerGoesOn, timeoutMs: 1_500 }), ModelCallRetryable);
            return { ms: performance.now() - began, deadlines };
        });
    };
    const [whole, each, last] = await Promise.all([spent(600, true), spent(600, false), spent(1_480, true)]);
    assert.ok(whole.ms >= 1_450 && whole.ms < 1_900, `${Math.round(whole.ms)} ms of 1,500`);
    assert.ok(each.ms > 2_000, `the control: ${Math.round(each.ms)} ms, each attempt its budget`);
    assert.ok(whole.deadlines.length === 2 && whole.deadlines[1]! < 900 && each.deadlines[1] === 1_500, JSON.stringify([whole.deadlines, each.deadlines]));
    assert.ok(last.deadlines.length === 1 && last.ms < 1_700, `${last.deadlines.length} attempts in ${Math.round(last.ms)} ms: no time is left for another`);
});

test('the call\'s signal ends the request in flight at once, on any attempt, and the pause before another: the call rejects with the caller\'s own reason, the double sees the connection go', async () => {
    for (const at of DOUBLES) {
        // The first of two attempts, the only one, and the last of two: each in flight when the caller stops waiting.
        const inFlight: ReadonlyArray<readonly [string, Record<string, string>, Script, number]> = [
            ['the first of two', {}, () => ({ hang: true }), 0],
            ['the only one', { [MODEL_SETTINGS.attempts]: '1' }, () => ({ hang: true }), 0],
            ['the last of two', {}, [at.busy(), { hang: true }], 1],
        ];
        for (const [which, extra, script, index] of inFlight) {
            await withDouble(at.make, script, async (double) => {
                const controller = new AbortController();
                const reason = new Error('the caller stopped waiting');
                const call = chat(clientOf(double, extra), { ...CALL, signal: controller.signal });
                await double.arrived(index + 1);
                const started = performance.now();
                controller.abort(reason);
                // @lesson -- the caller's end on the last attempt read as a failed attempt: the call comes to a retry, and a caller
                // that ended it for its own reason meets another.
                await assert.rejects(call, (error) => error === reason, `${at.name}, ${which}`);
                // @lesson -- the signal ignored: the request runs on after its caller has gone, holding its connection and its place.
                await double.abandoned(index);
                assert.ok(performance.now() - started < 1_000, `${at.name}, ${which}`);
            });
        }
        await withDouble(at.make, () => at.busy(5), async (double) => {
            const controller = new AbortController();
            const call = chat(clientOf(double), { ...CALL, signal: controller.signal });
            await double.arrived(1);
            let abortedAt = 0;
            // Well inside the pause of five seconds the answer asked for, after its answer was read.
            setTimeout(() => {
                abortedAt = performance.now();
                controller.abort(new Error('ended in the pause'));
            }, 200);
            await assert.rejects(call, /ended in the pause/);
            const after = performance.now() - abortedAt;
            // @lesson -- the pause deaf to the signal: the call waits out the five seconds after its caller has gone.
            assert.ok(after < 1_000, `${at.name}: the call ended ${Math.round(after)} ms after the abort, in a pause of 5 s`);
            assert.equal(double.requests.length, 1, 'no attempt after the pause was cut');
        });
        const aborted = new AbortController();
        aborted.abort(new Error('ended before'));
        assert.deepEqual(await outcomeOf(at.make, [at.success(chatAnswer('{}'))], (client) => chat(client, { ...CALL, signal: aborted.signal }).catch((e: Error) => e.message)),
            { error: null, requests: 0 }, at.name);
    }
});

test('a work\'s `closed`, its first failure: aborted before a call, no request; during an attempt, that attempt is the call\'s last; during the pause, the call ends with the failure it waited after; never aborted, the call attempts as before', async () => {
    const first = new ModelCallDeferred({ status: 429, code: 'insufficient_quota' });
    // Closed before the call: no request, the reason the work's first failure.
    const before = new AbortController();
    before.abort(first);
    const none = await outcomeOf(openaiDouble, [chatAnswer('{}')], (client) => chat(client, { ...CALL, closed: before.signal }));
    // @lesson -- red where `closed` is read nowhere: a new call of a work that has met its first failure goes out.
    assert.deepEqual(none, { error: first, requests: 0 });
    // Closed while the first attempt is in flight: it runs to its end, and no second attempt follows its retry. The fetch is
    // the suite's, each request held until the suite answers it; the address's port is one nothing listens on, on the loopback.
    const held: Array<(response: Response) => void> = [];
    let arrived = () => {};
    const arriving = new Promise<void>((resolve) => { arrived = resolve; });
    const heldFetch = () => new Promise<Response>((resolve) => { held.push(resolve); arrived(); });
    const settings = readModelSettings({ ...EVERY_MODEL, [MODEL_SETTINGS.baseUrl]: 'http://127.0.0.1:8/v1', [MODEL_SETTINGS.apiKey]: KEY }, { purposes: CHAT_PURPOSES, dimensions: 1536 });
    const closed = new AbortController();
    const call = chat(new ModelClient({ settings, fetch: heldFetch, random: () => 0 }), { ...CALL, closed: closed.signal }).then(() => null, (e: unknown) => e);
    await arriving;
    closed.abort(first);
    held[0]!(new Response(JSON.stringify({ error: { message: 'overloaded', type: 'server_error', code: null } }), { status: 503 }));
    const error = await call;
    // @lesson -- `closed` read at the start alone: the call's next attempt goes out after its work's first failure.
    assert.ok(error instanceof ModelCallRetryable && error.status === 503, String(error));
    assert.equal(held.length, 1, 'the attempt in flight was the last');
    // Closed in the pause before a second attempt: the call ends there with the retry it waited after.
    await withDouble(openaiDouble, [OPENAI_ERRORS.overloaded(), chatAnswer('{"second":true}')], async (double) => {
        const closed = new AbortController();
        let paused = () => {};
        const pausing = new Promise<void>((resolve) => { paused = resolve; });
        // The backoff's draw is the suite's: drawn, the pause has begun.
        const client = clientOf(double, {}, { random: () => { paused(); return 0.999; } });
        const call = chat(client, { ...CALL, closed: closed.signal }).then(() => null, (e: unknown) => e);
        await pausing;
        closed.abort(first);
        const error = await call;
        // @lesson -- the pause deaf to `closed`: the call sleeps its backoff and sends its second attempt after the work's failure.
        assert.ok(error instanceof ModelCallRetryable && error.status === 503, String(error));
        assert.equal(double.requests.length, 1);
    });
    // The control, in the same run: never closed, the same scripts are answered on the second attempt.
    const control = await outcomeOf(openaiDouble, [OPENAI_ERRORS.overloaded(), chatAnswer('{"second":true}')],
        async (client) => (await chat(client, { ...CALL, closed: new AbortController().signal })).content);
    assert.deepEqual(control, { error: null, requests: 2 });
});

test('the usage of every answer is read and handed back: input, read from the cache, written to it, output without reasoning, reasoning, the model and the tier it names', async () => {
    for (const at of DOUBLES) {
        await withDouble(at.make, [
            at.success(chatAnswer('{}', { usage: chatUsage(1200, 300, 1024, 120), model: 'gpt-5.6-terra-2026-10-01' })),
            at.success(chatAnswer('{}', { usage: chatUsage(9000, 40, 7680, 12, 1200), model: 'gpt-6.2-sol', tier: 'fast' })),
            at.success(embeddingsAnswer([[1, 0], [0, 1]])),
        ], async (double) => {
            const client = clientOf(double);
            assert.deepEqual((await chat(client)).usage, {
                input: 1200, cachedInput: 1024, cacheWriteInput: 0, output: 180, reasoning: 120, model: 'gpt-5.6-terra-2026-10-01', tier: 'default',
            }, at.name);
            // @lesson -- a chat answer's cache write not counted: the provider bills it at 1.25 times the input from GPT-5.6 on, and every
            // count of a chat call prices it as ordinary input, so it sees neither what the cache's writes cost nor what reading them saves.
            assert.deepEqual((await chat(client)).usage, { input: 9000, cachedInput: 7680, cacheWriteInput: 1200, output: 28, reasoning: 12, model: 'gpt-6.2-sol', tier: 'fast' });
            assert.deepEqual((await client.embeddings({ model: 'text-embedding-3-large', input: ['a', 'b'], dimensions: 1536 }, CALL)).usage,
                { input: 8, cachedInput: 0, cacheWriteInput: 0, output: 0, reasoning: 0, model: 'text-embedding-3-large', tier: null });
        });
    }
});

test('embeddings are read by the answer\'s own index; an answer that is not one entry for each text gives none; an answer that names another model, or none it can be held to, is a refusal', async () => {
    const input = ['first', 'second', 'third'];
    const vectors = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    const asking = (model: string) => (client: ModelClient) => client.embeddings({ model, input, dimensions: 1536 }, CALL);
    for (const at of DOUBLES) {
        await withDouble(at.make, [at.success(embeddingsAnswer(vectors, { order: [2, 0, 1] }))], async (double) => {
            assert.deepEqual((await asking('text-embedding-3-large')(clientOf(double))).vectors, vectors, at.name);
        });
        const odd = async (data: unknown) => withDouble(at.make, [at.success({ status: 200, body: { object: 'list', model: 'text-embedding-3-large', data } })],
            async (double) => (await asking('text-embedding-3-large')(clientOf(double))).vectors);
        assert.equal(await odd([{ index: 0, embedding: [1] }, { index: 1, embedding: [2] }]), null, 'one short');
        assert.equal(await odd([{ index: 0, embedding: [1] }, { index: 0, embedding: [2] }, { index: 2, embedding: [3] }]), null, 'an index twice');
        assert.equal(await odd([{ index: 0, embedding: [1] }, { index: 1, embedding: [2] }, { index: 3, embedding: [3] }]), null, 'an index past the texts');
        assert.equal(await odd('not a list'), null);
        // Taken: the name asked, and the name a gateway gives it as the request named it, answered either way.
        for (const [asked, answered] of [['text-embedding-3-large', 'text-embedding-3-large'], ['openai/text-embedding-3-large', 'text-embedding-3-large'],
            ['openai/text-embedding-3-large', 'openai/text-embedding-3-large']] as const) {
            const taken = await outcomeOf(at.make, [at.success(embeddingsAnswer(vectors, { model: answered }))], asking(asked));
            assert.deepEqual(taken, { error: null, requests: 1 }, `${at.name}: ${answered} for ${asked}`);
        }
        // Refused: another model, a dated or suffixed one, and an answer that names none the client can hold to the asked one.
        const withModel = (model: unknown): Answer => {
            const answer = embeddingsAnswer(vectors) as { readonly status: number; readonly body: Record<string, unknown> };
            const rest = Object.fromEntries(Object.entries(answer.body).filter(([name]) => name !== 'model'));
            return at.success({ status: answer.status, body: model === undefined ? rest : { ...rest, model } });
        };
        for (const [what, model] of [['another model', 'text-embedding-3-small'], ['a dated name', 'text-embedding-3-large-2026-01-01'],
            ['a suffixed name', 'text-embedding-3-large-v2'], ['a provider the request did not name', 'openai/text-embedding-3-large'],
            ['no model', undefined], ['an empty name', ''], ['a name that is not text', 42], ['a name with a blank', ' text-embedding-3-large'],
            ['a name with words', 'text-embedding-3-small (fallback)']] as const) {
            const swapped = await outcomeOf(at.make, [withModel(model)], asking('text-embedding-3-large'));
            // @lesson -- the space checked only when the answer names a model of the right form: an answer naming none, or a
            // dated or suffixed model, is stored as the asked model's, beside vectors no search can compare it with.
            assert.ok(swapped.error instanceof EmbeddingModelSwapped && swapped.requests === 1, `${at.name}, ${what}: ${String(swapped.error)}`);
            const expected = typeof model === 'string' && /^[A-Za-z0-9]/.test(model) && !model.includes(' ') ? model : null;
            assert.equal(swapped.error.answered, expected, `${at.name}, ${what}: the model named, where it is one`);
        }
    }
});

test('a success is a success: an answer of a 2xx with no error object is the call\'s, whatever its text says, an `"error": null` beside it among them; a content filter or the model\'s own refusal on a 200 is a refusal', async () => {
    // A success that names its error member and holds none in it, as a gateway may write one: still a success.
    const withNull = chatAnswer('{"null":"error"}') as { readonly status: number; readonly body: Record<string, unknown> };
    for (const at of DOUBLES) {
        // @lesson -- `"error": null` read as an error object: every answer of that shape refused.
        assert.equal((await outcomeOf(at.make, () => ({ status: withNull.status, body: { ...withNull.body, error: null } }),
            async (client) => (await chat(client)).content)).error, null, `${at.name}: "error": null is no error`);
        // @lesson -- every call refused: the client that turns each answer into a refusal passes every lesson of a refusal.
        await withDouble(at.make, [at.success(chatAnswer('{"error":"a member of the text, not of the answer"}')), at.success(chatAnswer('{"a":1}', { refusal: '' }))], async (double) => {
            const client = clientOf(double);
            assert.equal((await chat(client)).content, '{"error":"a member of the text, not of the answer"}', at.name);
            const empty = await chat(client);
            assert.deepEqual([empty.content, empty.finishReason], ['{"a":1}', 'stop'], `${at.name}: an empty refusal is none, the text decides`);
        });
        // A 200 that carries an error object is read as its error says; one with no choice is an answer that could not be read.
        const errorInSuccess = await outcomeOf(at.make, () => ({ status: 200, body: { error: { message: 'm', type: 'insufficient_quota', code: 'insufficient_quota' } } }));
        assert.ok(errorInSuccess.error instanceof ModelCallDeferred && errorInSuccess.requests === 1, at.name);
        const noChoice = await outcomeOf(at.make, () => at.success({ status: 200, body: { id: 'x', object: 'chat.completion', choices: [] } }));
        assert.ok(noChoice.error instanceof ModelCallRetryable && noChoice.requests === 1, 'not a failed attempt: an answer read, and unreadable');
        const notJson = await outcomeOf(at.make, () => ({ status: 200, body: 'not json' }));
        assert.ok(notJson.error instanceof ModelCallRetryable && notJson.requests === 2);
        // A closed port on the loopback: a client that followed it would fail here, on this machine, never reach a host.
        const redirect = await outcomeOf(at.make, () => ({ status: 307, headers: { location: 'http://127.0.0.1:9/v1/chat/completions' } }));
        assert.ok(redirect.error instanceof ModelCallMisconfigured && redirect.requests === 1, 'a redirect is a wrong address, never followed with the key');
        // What a provider's filter withheld: a refusal that lasts, as its 400 is.
        const filtered = await outcomeOf(at.make, () => at.success(chatAnswer(null, { finish: 'content_filter' })));
        // @lesson -- a content filter on a 200 read as an answer: the port reads an extraction of nothing, the job done, its facts lost.
        assert.ok(exactly(filtered.error, ModelCallRefused) && filtered.requests === 1, `${at.name}: ${String(filtered.error)}`);
        assert.deepEqual([(filtered.error as ModelCallFailure).status, (filtered.error as ModelCallFailure).code], [200, 'content_filter']);
        // What the model itself declined, `message.refusal`: the same, its code the member's name, its words kept nowhere.
        const declined = await outcomeOf(at.make, () => at.success(chatAnswer(null, { refusal: 'I cannot help with that.' })));
        // @lesson -- red where a model's own refusal is read as an answer of no text: the port reads `{}`, an extraction of
        // nothing, and the job ends done, its facts lost.
        assert.ok(exactly(declined.error, ModelCallRefused) && declined.requests === 1, `${at.name}: ${String(declined.error)}`);
        assert.deepEqual([(declined.error as ModelCallFailure).status, (declined.error as ModelCallFailure).code], [200, 'refusal']);
        assert.ok(!everythingSaid(declined.error).includes('cannot help'), `${at.name}: the model's words in no failure`);
    }
});

test('a model\'s refusal in any form is a refusal, OpenAI\'s text or another: only an absent, null, false or empty member is none', async () => {
    const answering = (refusal: unknown) => () => {
        const answer = chatAnswer(null) as { readonly status: number; readonly body: { readonly choices: ReadonlyArray<Record<string, unknown>> } };
        const [choice] = answer.body.choices;
        return { ...answer, body: { ...answer.body, choices: [{ ...choice, message: { ...(choice!.message as object), refusal } }] } };
    };
    for (const refusal of [true, 42, { reason: 'no' }, ['no']]) {
        const { error } = await outcomeOf(openaiDouble, answering(refusal));
        // @lesson -- red where a refusal of another form than a text is read as none: the port reads `{}`, an extraction of
        // nothing, and its job ends done.
        assert.ok(exactly(error, ModelCallRefused) && (error as ModelCallFailure).code === 'refusal', `${JSON.stringify(refusal)}: ${String(error)}`);
    }
    for (const refusal of [undefined, null, false, '']) {
        const { error } = await outcomeOf(openaiDouble, answering(refusal));
        assert.equal(error, null, `${String(refusal)}: no refusal`);
    }
});

test('an answer past its bound is never read: a success past it fails the attempt, tried again; an error past it is read by its status alone', async () => {
    const BOUND = 1_024;
    const long = 'x'.repeat(4 * BOUND);
    const bounded = (double: DoubleServer) => clientOf(double, {}, { answerLimitBytes: BOUND });
    for (const at of DOUBLES) {
        const within = await outcomeOf(at.make, () => at.success(chatAnswer('{"short":true}')), async (client) => (await chat(client)).content, bounded);
        assert.deepEqual(within, { error: null, requests: 1 }, `${at.name}: an answer within the bound is read`);
        const success = await outcomeOf(at.make, () => at.success(chatAnswer(`{"long":"${long}"}`)), (client) => chat(client), bounded);
        // @lesson -- the bound never applied: an answer of any length read whole, a broken address's endless body held in memory.
        assert.ok(success.error instanceof ModelCallRetryable && success.requests === 2, `${at.name}: ${String(success.error)}`);
        assert.equal(String((success.error as Error).cause), 'Error: an answer past its bound');
        // A quota whose body, read, would defer the call: past the bound it is a 429 and nothing more, another attempt's.
        const quota = await outcomeOf(at.make, () => at.error(openaiError(429, 'insufficient_quota', 'insufficient_quota', long)), (client) => chat(client), bounded);
        assert.ok(exactly(quota.error, ModelCallRetryable) && quota.requests === 2, `${at.name}: ${String(quota.error)}`);
        assert.deepEqual([(quota.error as ModelCallFailure).status, (quota.error as ModelCallFailure).code], [429, null]);
    }
});

test('no failure holds the key, an answer\'s words or a header, and no usage holds the key: every outcome on both doubles, the 401 that echoes the key\'s ends and an answer that names the key as its model among them', async () => {
    const answers: Answer[] = [
        OPENAI_ERRORS.invalidKey(KEY), OPENAI_ERRORS.quota(), OPENAI_ERRORS.contextTooLong(), OPENAI_ERRORS.modelNotFound('gpt-5.6-luna'),
        OPENAI_ERRORS.serverError(), gatewayError('tenant_offboarded'), gatewayError('all_providers_rejected'),
        openaiError(400, 'invalid_request_error', 'content_filter', `filtered: ${MASKED}`),
        { status: 400, body: { error: { message: `bad ${KEY}`, type: `t ${KEY}`, code: KEY, param: MASKED } } },
        { drop: true },
    ];
    for (const at of DOUBLES) {
        for (const answer of answers) {
            const { error } = await outcomeOf(at.make, () => answer);
            assert.ok(error instanceof ModelCallFailure, String(error));
            const said = everythingSaid(error);
            // @lesson -- the key in an error's message: a log line of the failure writes the credential.
            assert.ok(!said.includes(KEY) && !said.includes(KEY.slice(-4)) && !said.includes('sk-'), `the key, in: ${said.slice(0, 200)}`);
            assert.ok(!said.includes('[PERSON_') && !said.includes('Incorrect API key'), 'no word of an answer, no word of the request');
        }
        // An answer that names the key as its model: a chat answer's usage, and an embeddings answer refused as another model.
        await withDouble(at.make, [at.success(chatAnswer('{}', { model: KEY })), at.success(embeddingsAnswer([[1, 0]], { model: KEY }))], async (double) => {
            const client = clientOf(double);
            const usage = (await chat(client)).usage;
            // @lesson -- the model an answer names kept as it wrote it: an answer that echoed the key puts it in the usage, which
            // the live suite's record writes, and in the refusal of a swapped model, which an inspector prints.
            assert.equal(usage.model, null, at.name);
            assert.ok(!holdsTheKey(JSON.stringify(usage)), `${at.name}: the key, in the usage`);
            const swapped = await client.embeddings(EMBED, CALL).then(() => null, (e: unknown) => e);
            assert.ok(swapped instanceof EmbeddingModelSwapped && swapped.answered === null, `${at.name}: ${String(swapped)}`);
            for (const said of [swapped.message, inspect(swapped, { depth: 10, showHidden: true }), JSON.stringify(swapped, Object.getOwnPropertyNames(swapped)), everythingSaid(swapped)]) {
                assert.ok(!holdsTheKey(said), `${at.name}: the key, in: ${said.slice(0, 200)}`);
            }
        });
    }
});

/**
 * A TEST key with a run of each kept member's form in it: lowercase letters and digits, which a code, a type, a parameter, a
 * finish reason and a model's name may each be, and twelve digits in a row, which a count is.
 */
const RUN_KEY = 'sk-TEST-a1b2c3d4e5f6g7h8i9j0-271828182845-TEST';
const RUN = 'a1b2c3d4e5f6g7h8i9j0';
const DIGITS = 271_828_182_845;

test('a run of the key an answer puts in a member the client keeps is dropped, never kept nor written: an error\'s code, type and parameter, a choice\'s finish reason, a count, the model and the tier it names; an ordinary value of each stays', async () => {
    const runClient = (double: DoubleServer) => new ModelClient({
        random: () => 0, settings: readModelSettings({ ...EVERY_MODEL, [MODEL_SETTINGS.baseUrl]: double.url, [MODEL_SETTINGS.apiKey]: RUN_KEY }, { purposes: CHAT_PURPOSES, dimensions: 1536 }),
    });
    const sees = readModelSettings({ ...EVERY_MODEL, [MODEL_SETTINGS.apiKey]: RUN_KEY }, { purposes: CHAT_PURPOSES, dimensions: 1536 }).apiKey;
    // The detector sees each run, and none of the ordinary values: the control of every case below.
    assert.ok(sees.appearsIn(RUN) && sees.appearsIn(String(DIGITS)) && !sees.appearsIn('context_length_exceeded') && !sees.appearsIn('31'));
    for (const member of ['code', 'type', 'param'] as const) {
        const { error } = await outcomeOf(openaiDouble, () => openaiError(400, member === 'type' ? RUN : 'invalid_request_error', member === 'code' ? RUN : null, 'refused', member === 'param' ? RUN : null),
            (client) => chat(client), runClient);
        assert.ok(error instanceof ModelCallRefused, `${member}: ${String(error)}`);
        // @lesson -- red where a run of the key is kept in an error's code, type or parameter: the failure holds it, its message
        // writes it, and `tools/models` prints it.
        assert.equal(error[member], null, `${member}: dropped`);
        assert.ok(!sees.appearsIn(everythingSaid(error)), `${member}: nowhere in what the failure says`);
    }
    const ordinary = await outcomeOf(openaiDouble, () => OPENAI_ERRORS.contextTooLong(), (client) => chat(client), runClient);
    assert.deepEqual([(ordinary.error as ModelCallFailure).code, (ordinary.error as ModelCallFailure).type, (ordinary.error as ModelCallFailure).param],
        ['context_length_exceeded', 'invalid_request_error', 'messages'], 'an ordinary code, type and parameter stay as the answer gave them');
    await withDouble(openaiDouble, [
        chatAnswer('{}', { finish: RUN, model: RUN, tier: RUN, usage: chatUsage(DIGITS, DIGITS, DIGITS, DIGITS, DIGITS) }),
        chatAnswer('{}', { finish: 'length', model: 'gpt-5.6-luna-2026-10-01', usage: chatUsage(31, 7, 3, 2) }),
    ], async (double) => {
        const client = runClient(double);
        const echoed = await chat(client);
        // @lesson -- red where a run of the key is kept in a choice's finish reason: the answer hands it back beside its text.
        assert.equal(echoed.finishReason, null);
        // @lesson -- a run of the key kept in a count: the usage, which the live suite's record writes, holds twelve of its digits.
        assert.deepEqual(echoed.usage, { input: 0, cachedInput: 0, cacheWriteInput: 0, output: 0, reasoning: 0, model: null, tier: null });
        const plain = await chat(client);
        assert.deepEqual([plain.finishReason, plain.usage], ['length', { input: 31, cachedInput: 3, cacheWriteInput: 0, output: 5, reasoning: 2, model: 'gpt-5.6-luna-2026-10-01', tier: 'default' }],
            'an ordinary finish reason, counts, model and tier stay');
    });
    // The model an embeddings answer names in a model id's own form, another than the one asked: refused as a swap.
    await withDouble(openaiDouble, [embeddingsAnswer([[1, 0]], { model: RUN }), embeddingsAnswer([[1, 0]], { model: 'text-embedding-3-small' })], async (double) => {
        const client = runClient(double);
        const swapped = await client.embeddings(EMBED, CALL).then(() => null, (e: unknown) => e);
        // @lesson -- red where a run of the key is kept in the model a swapped answer names: the refusal holds it, which an
        // inspector prints.
        assert.ok(swapped instanceof EmbeddingModelSwapped && swapped.answered === null, String(swapped));
        assert.ok(!sees.appearsIn(everythingSaid(swapped)), 'the swapped model: nowhere in what the refusal says');
        const other = await client.embeddings(EMBED, CALL).then(() => null, (e: unknown) => e);
        assert.ok(other instanceof EmbeddingModelSwapped && other.answered === 'text-embedding-3-small', 'an ordinary model named stays');
    });
});

test('the wait an answer says is kept only when it holds no run of the key: a `retry-after` of seconds, with a fraction, or a date whose wait is the run, read as none; an ordinary wait kept', async () => {
    // On an injected clock whose milliseconds bring the date's whole second to the run: the wait until it is the run itself.
    const now = Date.UTC(2026, 10, 13, 12, 0, 0) + 155;
    const seconds = String(DIGITS);
    const sees = readModelSettings({ ...EVERY_MODEL, [MODEL_SETTINGS.apiKey]: RUN_KEY }, { purposes: CHAT_PURPOSES, dimensions: 1536 }).apiKey;
    const runClient = (double: DoubleServer) => new ModelClient({
        random: () => 0, now: () => now,
        settings: readModelSettings({ ...EVERY_MODEL, [MODEL_SETTINGS.baseUrl]: double.url, [MODEL_SETTINGS.apiKey]: RUN_KEY, [MODEL_SETTINGS.attempts]: '1' }, { purposes: CHAT_PURPOSES, dimensions: 1536 }),
    });
    const dated = new Date(now + DIGITS).toUTCString();
    assert.equal(Date.parse(dated) - now, DIGITS, 'the control: the date\'s wait is the run');
    for (const [what, said] of [['whole seconds', seconds], ['seconds with a fraction', `${seconds.slice(0, 9)}.${seconds.slice(9)}`], ['a date', dated]] as const) {
        for (const answer of [OPENAI_ERRORS.rateLimited(said), OPENAI_ERRORS.quota(said)]) {
            const { error } = await outcomeOf(openaiDouble, () => answer, (client) => chat(client), runClient);
            // @lesson -- red where a run of the key is kept in the wait an answer says: the failure holds twelve of its digits,
            // which a line of the failure written whole shows.
            assert.ok(error instanceof ModelCallFailure, `${what}: ${String(error)}`);
            assert.ok(!sees.appearsIn(everythingSaid(error)), `${what}: nowhere in what the failure says`);
            // Read as none where the wait is the run itself; a fraction rounded up past it holds none, and is kept.
            if (what !== 'seconds with a fraction') assert.equal(error.retryAfterMs, null, `${what}: read as none`);
        }
    }
    const ordinary = await outcomeOf(openaiDouble, () => OPENAI_ERRORS.quota('120'), (client) => chat(client), runClient);
    assert.equal((ordinary.error as ModelCallFailure).retryAfterMs, 120_000, 'an ordinary wait kept');
});

test('a key shorter than its run is looked for whole, and the answer is read by what it said all the same: each code the reading acts on keeps its outcome and is kept, a word of no reading that holds the key dropped', async () => {
    for (const key of ['a', 'key', 'no']) {
        const shortClient = (double: DoubleServer) => new ModelClient({
            random: () => 0, settings: readModelSettings({ ...EVERY_MODEL, [MODEL_SETTINGS.baseUrl]: double.url, [MODEL_SETTINGS.apiKey]: key }, { purposes: CHAT_PURPOSES, dimensions: 1536 }),
        });
        for (const [answer, kind, code, requests] of [
            [gatewayError('tenant_offboarded'), ModelCallStopped, 'tenant_offboarded', 1],
            // Final, so its call ends at once, a retry, the next call under a new key.
            [gatewayError('idempotency_key_replayed'), ModelCallRetryable, 'idempotency_key_replayed', 1],
            [gatewayError('all_providers_rejected'), ModelCallRefused, 'all_providers_rejected', 1],
            [gatewayError('upstream_content_filtered'), ModelCallRefused, 'upstream_content_filtered', 1],
            [gatewayError('budget_exhausted'), ModelCallDeferred, 'budget_exhausted', 1],
            [OPENAI_ERRORS.quota(), ModelCallDeferred, 'insufficient_quota', 1],
            [OPENAI_ERRORS.modelNotFound('gpt-5.6-luna'), ModelNotServed, 'model_not_found', 1],
        ] as const) {
            const outcome = await outcomeOf(gatewayDouble, () => answer, (client) => chat(client), shortClient);
            // @lesson -- a short key's check changing the reading: with the key `a`, a stop read as a configuration, a quota as a
            // retry, a refusal a gateway relays as a retry; with `key`, a final replay as a refusal.
            assert.ok(exactly(outcome.error, kind) || (kind === ModelNotServed && outcome.error instanceof ModelNotServed), `${key}, ${code}: ${String(outcome.error)}`);
            assert.deepEqual([(outcome.error as ModelCallFailure).code, outcome.requests], [code, requests], `${key}, ${code}: kept, and asked ${requests} time(s)`);
        }
        const other = await outcomeOf(gatewayDouble, () => openaiError(400, 'invalid_request_error', `x_${key}_y`, 'm'), (client) => chat(client), shortClient);
        assert.deepEqual([(other.error as ModelCallFailure).name, (other.error as ModelCallFailure).code], ['ModelCallRefused', null], `${key}: a word of no reading that holds it dropped`);
    }
});

test('a key shorter than its run is never looked for in a number or a wait, which hold a key\'s characters only as digits, twelve in a row: an ordinary wait, replay and count kept and read as the answer said them, whatever the key; a text that holds the whole key dropped', async () => {
    // A Saturday, so that the date's text holds the key `a`; every wait below an ordinary one that holds a key of a digit whole.
    const NOW = Date.UTC(2026, 10, 14, 12, 0, 0);
    for (const key of ['0', '1', '2', '5', 'a']) {
        const shortClient = (more: Record<string, string> = {}) => (double: DoubleServer) => new ModelClient({
            random: () => 0, now: () => NOW,
            settings: readModelSettings({ ...EVERY_MODEL, [MODEL_SETTINGS.baseUrl]: double.url, [MODEL_SETTINGS.apiKey]: key, [MODEL_SETTINGS.attempts]: '1', ...more }, { purposes: CHAT_PURPOSES, dimensions: 1536 }),
        });
        for (const [what, answer, wait] of [
            ['a quota of two days', OPENAI_ERRORS.quota('172800'), 172_800_000],
            ['a quota until a date a day ahead', OPENAI_ERRORS.quota(new Date(NOW + 86_400_000).toUTCString()), 86_400_000],
            ['a rate limit of half a second', OPENAI_ERRORS.rateLimited('0.5'), 500],
            ['a rate limit of no time', OPENAI_ERRORS.rateLimited('0'), 0],
        ] as const) {
            const { error } = await outcomeOf(openaiDouble, () => answer, (client) => chat(client), shortClient());
            // @lesson -- red where a short key is looked for whole in an ordinary wait: a digit of it, or a letter of the date,
            // makes the wait none, so that the queue waits its five minutes for a quota of two days, and a job whose quota says
            // eight days never ends at the horizon.
            assert.ok(error instanceof ModelCallFailure, `${key}, ${what}: ${String(error)}`);
            assert.equal(error.retryAfterMs, wait, `${key}, ${what}: the wait as the answer said it`);
        }
        // A gateway's replay still in flight, its wait no time: asked again under the same key, never read as a final one.
        await withDouble(gatewayDouble, [gatewayError('idempotency_key_replayed', { retryAfter: 0 }), chatAnswer('{"a":"same call"}')], async (double) => {
            // @lesson -- a key of a digit the wait held reads the replay as final: the call ends, and the queue's next attempt runs it
            // again under a new key.
            assert.equal((await chat(shortClient({ ...GATEWAY_HEADERS, [MODEL_SETTINGS.attempts]: '3' })(double))).content, '{"a":"same call"}', `${key}: answered`);
            assert.equal(double.requests.length, 2, `${key}: the replay, then the call asked again`);
        });
        // A count kept as the answer gave it; the model's name and the tier, texts, dropped where they hold the whole key, as every name
        // here does, and `default` holds `a`.
        await withDouble(openaiDouble, [chatAnswer('{}', { model: 'gpt-5.6-luna-2026-10-01', usage: chatUsage(1234, 7, 3, 2) })], async (double) => {
            const { usage } = await chat(shortClient()(double));
            // @lesson -- a short key looked for whole in a count: the record of a call writes 0 for a count of 1,234 under the key `1`.
            assert.deepEqual(usage, { input: 1234, cachedInput: 3, cacheWriteInput: 0, output: 5, reasoning: 2, model: null, tier: 'default'.includes(key) ? null : 'default' },
                `${key}: the counts kept, the name dropped`);
        });
    }
});

/**
 * A cache key a chat request may carry, with a run of each kept member's form in it, as RUN_KEY holds the credential's: lowercase
 * letters and digits, and twelve digits in a row. No run of it is the credential's (KEY).
 */
const CACHE_KEY = 'TEST-cache-z9y8x7w6v5u4t3s2r1-161803398874-key';
const CACHE_RUN = 'z9y8x7w6v5u4t3s2r1';
const CACHE_DIGITS = 161_803_398_874;
/** The clock a date's wait is read on: its milliseconds bring the date's whole second to CACHE_DIGITS. */
const CACHE_NOW = Date.UTC(2026, 10, 23, 12, 0, 0) + 126;

/**
 * A client whose fetch, stubbed, answers `answer` as an address would: every check of the client's own runs on it. `Client` is another
 * instance of the module's where a lesson needs a client of a process that drew no cache key.
 */
function stubbed(answer: Answer, Client: typeof ModelClient = ModelClient): ModelClient {
    const settings = readModelSettings({ ...EVERY_MODEL, [MODEL_SETTINGS.baseUrl]: 'http://127.0.0.1:8/v1', [MODEL_SETTINGS.apiKey]: KEY, [MODEL_SETTINGS.attempts]: '1' }, { purposes: CHAT_PURPOSES, dimensions: 1536 });
    const fetch = async (): Promise<Response> => {
        if (!('status' in answer)) throw new TypeError('the lesson scripts answers alone');
        return new Response(JSON.stringify(answer.body), { status: answer.status, headers: { 'content-type': 'application/json', ...answer.headers } });
    };
    return new Client({ settings, fetch, random: () => 0, now: () => CACHE_NOW });
}

/** The client's module as another process loads it: it drew no cache key. */
const freshClient = async (name: string): Promise<typeof import('./client.ts')> =>
    await import(new URL(`./client.ts?${name}`, import.meta.url).href) as typeof import('./client.ts');

const keyed = (client: ModelClient, cacheKey: string | undefined) => client.chat({
    model: 'gpt-5.6-luna', messages: [{ role: 'user', content: MASKED }], responseFormat: JSON_OBJECT, ...(cacheKey === undefined ? {} : { cacheKey }),
}, CALL);

// @lesson -- the project's cache key a chat request carries, echoed by an answer into a member the client keeps: the usage hands the
// key whole to the observer of the calls' counts, and a failure holds it where a line of the failure writes it.
test('@lesson a run of the cache key a chat request carries, which an answer puts in a member the client keeps, is dropped as the credential\'s is: an error\'s code, type and parameter, its wait, a finish reason, each count, the model and the tier; the same answer to a request without one keeps each', async () => {
    const holds = (text: string): boolean => text.includes(CACHE_RUN) || text.includes(String(CACHE_DIGITS));
    const errors: Array<[string, Answer, (failure: ModelCallFailure) => unknown]> = [
        ['an error\'s code', openaiError(400, 'invalid_request_error', CACHE_RUN, 'refused'), (failure) => failure.code],
        ['an error\'s type', openaiError(400, CACHE_RUN, null, 'refused'), (failure) => failure.type],
        ['an error\'s parameter', openaiError(400, 'invalid_request_error', 'invalid_value', 'refused', CACHE_RUN), (failure) => failure.param],
        ['a rate limit\'s wait', OPENAI_ERRORS.rateLimited(String(CACHE_DIGITS)), (failure) => failure.retryAfterMs],
        ['a quota\'s wait', OPENAI_ERRORS.quota(String(CACHE_DIGITS)), (failure) => failure.retryAfterMs],
        ['a quota\'s wait, a date', OPENAI_ERRORS.quota(new Date(CACHE_NOW + CACHE_DIGITS).toUTCString()), (failure) => failure.retryAfterMs],
    ];
    for (const [member, answer, read] of errors) {
        const dropped = await keyed(stubbed(answer), CACHE_KEY).then(() => null, (error: unknown) => error);
        const kept = await keyed(stubbed(answer), undefined).then(() => null, (error: unknown) => error);
        assert.ok(dropped instanceof ModelCallFailure && kept instanceof ModelCallFailure, member);
        assert.ok(read(dropped) === null && !holds(everythingSaid(dropped)), `${member}: dropped where the request carried the key`);
        assert.ok(read(kept) !== null, `${member}: kept where it carried none`);
    }
    const answers: Array<[string, Answer, (answer: ChatAnswer) => unknown]> = [
        ['a finish reason', chatAnswer('{}', { finish: CACHE_RUN }), (answer) => answer.finishReason],
        ['the model', chatAnswer('{}', { model: CACHE_RUN }), (answer) => answer.usage.model],
        ['the model, the whole key', chatAnswer('{}', { model: CACHE_KEY }), (answer) => answer.usage.model],
        ['the tier', chatAnswer('{}', { tier: CACHE_RUN }), (answer) => answer.usage.tier],
        ['the input', chatAnswer('{}', { usage: chatUsage(CACHE_DIGITS, 7) }), (answer) => answer.usage.input],
        ['the input read from the cache', chatAnswer('{}', { usage: chatUsage(31, 7, CACHE_DIGITS) }), (answer) => answer.usage.cachedInput],
        ['the input written to it', chatAnswer('{}', { usage: chatUsage(31, 7, 0, 0, CACHE_DIGITS) }), (answer) => answer.usage.cacheWriteInput],
        ['the output', chatAnswer('{}', { usage: chatUsage(31, CACHE_DIGITS) }), (answer) => answer.usage.output],
        ['the reasoning', chatAnswer('{}', { usage: chatUsage(31, CACHE_DIGITS + 7, 0, CACHE_DIGITS) }), (answer) => answer.usage.reasoning],
    ];
    for (const [member, answer, read] of answers) {
        const dropped = await keyed(stubbed(answer), CACHE_KEY);
        const kept = await keyed(stubbed(answer), undefined);
        assert.ok((read(dropped) === null || read(dropped) === 0) && !holds(JSON.stringify(dropped.usage)) && !holds(String(dropped.finishReason)),
            `${member}: dropped where the request carried the key`);
        assert.ok(read(kept) !== null && read(kept) !== 0, `${member}: kept where it carried none`);
        assert.equal(dropped.content, '{}', `${member}: the answer itself as it came`);
    }
    // An embeddings request carries no cache key, and a key a caller gave a chat is held for that chat alone.
    const swapped = await stubbed(embeddingsAnswer([[1, 0]], { model: CACHE_RUN })).embeddings(EMBED, CALL).then(() => null, (e: unknown) => e);
    assert.ok(swapped instanceof EmbeddingModelSwapped && swapped.answered === CACHE_RUN, 'the swapped model named, kept');
});

/**
 * A project whose cache key holds a run of twelve characters that `form` admits, and that run: the key is drawn from this process's
 * secret, so the lesson looks for a project whose key an answer can echo in that member's form.
 */
function projectWithRun(form: RegExp): { readonly project: ProjectRef; readonly run: string } {
    for (let n = 0; n < 100_000; n += 1) {
        const project = { id: `prj_lesson_${n}`, incarnation: PROJECT.incarnation };
        const key = cacheKeyOf(project);
        for (let at = 0; at + 12 <= key.length; at += 1) if (form.test(key.slice(at, at + 12))) return { project, run: key.slice(at, at + 12) };
    }
    throw new Error('no project\'s key holds such a run');
}

// @lesson -- a cache key withheld only from the answer to the request that carried it: an address sent a key by one call echoes it in
// the answer to another that carried none -- of the project with no break, its text sent again as one, another project's, an embeddings
// request -- and the client keeps it in the usage, the failure and the swapped model it hands on.
test('@lesson every run of every cache key the client drew is withheld from every call: a call of its project, of another and of none, a chat and an embeddings request; a process that drew none keeps each', async () => {
    const { ModelClient: Fresh, EmbeddingModelSwapped: FreshSwapped } = await freshClient('drew-no-key');
    const lower = projectWithRun(/^[a-z][a-z0-9_]{11}$/);
    const named = projectWithRun(/^[A-Za-z0-9][A-Za-z0-9-]{11}$/);
    const asked = (project: ProjectRef | null): CallOptions => ({ purpose: 'extraction', project });
    const chat = (answer: Answer, project: ProjectRef | null, Client = ModelClient) => stubbed(answer, Client)
        .chat({ model: 'gpt-5.6-luna', messages: [{ role: 'user', content: MASKED }], responseFormat: JSON_OBJECT }, asked(project));
    const refused = (project: ProjectRef | null, Client = ModelClient) => chat(openaiError(400, 'invalid_request_error', lower.run, 'refused'), project, Client)
        .then(() => null, (error: unknown) => error);
    const swapped = (project: ProjectRef | null, Client = ModelClient) => stubbed(embeddingsAnswer([[1, 0]], { model: `echo-${named.run}` }), Client)
        .embeddings(EMBED, asked(project)).then(() => null, (error: unknown) => error);
    for (const [who, project] of [['its project', lower.project], ['another project', named.project], ['no project', null]] as const) {
        const failure = await refused(project);
        assert.ok(failure instanceof ModelCallFailure && failure.code === null && !everythingSaid(failure).includes(lower.run), `an error\'s code, ${who}`);
        assert.equal((await chat(chatAnswer('{}', { model: `echo-${named.run}` }), project)).usage.model, null, `the model a chat answer names, ${who}`);
        const refusal = await swapped(project);
        assert.ok(refusal instanceof EmbeddingModelSwapped && refusal.answered === null && !everythingSaid(refusal).includes(named.run), `a swapped embeddings answer, ${who}`);
    }
    const kept = await refused(null, Fresh);
    assert.ok(kept instanceof ModelCallFailure && kept.code === lower.run, 'an error\'s code, kept by a process that drew none');
    assert.equal((await chat(chatAnswer('{}', { model: `echo-${named.run}` }), null, Fresh)).usage.model, `echo-${named.run}`, 'the model, kept by a process that drew none');
    const keptSwap = await swapped(null, Fresh);
    assert.ok(keptSwap instanceof FreshSwapped && keptSwap.answered === `echo-${named.run}`, 'a swapped embeddings answer, kept by a process that drew none');
    // Every run of one drawn key, wherever it starts, in the model an answer names: a key with no `_`, all of it a model id's alphabet.
    let key = '_';
    for (let n = 0; key.includes('_'); n += 1) key = cacheKeyOf({ id: `prj_lesson_runs_${n}`, incarnation: PROJECT.incarnation });
    for (let at = 0; at + 12 <= key.length; at += 1) {
        const model = `echo-${key.slice(at, at + 12)}`;
        const [drew, drewNone] = [await chat(chatAnswer('{}', { model }), null), await chat(chatAnswer('{}', { model }), null, Fresh)];
        assert.deepEqual([drew.usage.model, drewNone.usage.model], [null, model], `the run from ${at}`);
    }
});

// @lesson -- every key a request carried held for the process's life: a caller's short key, 'mode', drops the parameter a later call's
// refusal named, `prompt_cache_options.mode`, which the port reads to send the text once more, and a later model's name; an empty key
// would hold every member of the call that carried it.
test('@lesson a key a caller gives is withheld from its own call alone, by the credential\'s rule: a later call keeps the code, the parameter and the model it held; a short key of digits is never looked for in a count; an empty key holds nothing', async () => {
    const caller = 'TEST-caller-k3y-sent-once-q8w7e6r5t4y3';
    const run = caller.slice(-12);
    const failed = (answer: Answer, cacheKey: string | undefined) => keyed(stubbed(answer), cacheKey).then(() => null, (error: unknown) => error);
    const own = await failed(openaiError(400, 'invalid_request_error', run, 'refused'), caller);
    const later = await failed(openaiError(400, 'invalid_request_error', run, 'refused'), undefined);
    assert.ok(own instanceof ModelCallFailure && own.code === null, 'its own call: the code that holds its last run, dropped');
    assert.ok(later instanceof ModelCallFailure && later.code === run, 'a later call that carried none: the code, kept');
    assert.equal((await keyed(stubbed(chatAnswer('{}', { model: 'gpt-6.2-sol-model' })), 'mode')).usage.model, null, 'its own call: a model that holds a short key whole');
    const refusal = await failed(openaiError(400, 'invalid_request_error', 'invalid_value', 'refused', 'prompt_cache_options.mode'), undefined);
    assert.ok(refusal instanceof ModelCallFailure && refusal.param === 'prompt_cache_options.mode', 'a later refusal: the parameter the port reads, kept');
    assert.equal((await keyed(stubbed(chatAnswer('{}', { model: 'gpt-6.2-sol-model' })), undefined)).usage.model, 'gpt-6.2-sol-model', 'a later model, kept');
    assert.equal((await keyed(stubbed(chatAnswer('{}', { usage: chatUsage(14_242, 7) })), '4242')).usage.input, 14_242, 'a count that holds a short key of digits');
    const empty = await keyed(stubbed(chatAnswer('{}', { model: 'gpt-6.2-sol', finish: 'stop' })), '');
    assert.deepEqual([empty.usage.model, empty.finishReason], ['gpt-6.2-sol', 'stop'], 'an empty key holds nothing');
});

// @lesson -- a secret written in the code: every process of every deployment draws the same key for a project, and the key names the
// same project wherever it goes and for as long as the code lives.
test('a project\'s cache key comes from a secret each instance of the client\'s module draws: two instances give one project two keys', async () => {
    const other = await import(new URL('./client.ts?another-instance', import.meta.url).href) as typeof import('./client.ts');
    assert.notEqual(other.cacheKeyOf(PROJECT), cacheKeyOf(PROJECT));
    assert.equal(other.cacheKeyOf({ ...PROJECT }), other.cacheKeyOf(PROJECT), 'one key for the project within an instance');
});
