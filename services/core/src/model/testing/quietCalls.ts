// Calls of every outcome through the model port, run in a process of its own by ../quietCalls.test.ts, which asserts that nothing
// reaches that process's stdout or stderr but the lines it writes last. Some meet the suites' double of the seam; the others meet the
// client of OpenAI's API itself (packages/model-client) over a fetch scripted here, so that its attempts, its waits, its budgets and the
// reading of every answer run in that process too. A call that ends otherwise than it should throws, the output that test sees. Time
// is node:test's fake, every timer armed up to 200 virtual seconds after the last call fired before the process ends: the longest
// these calls arm is the client's attempts, 60 seconds each, and its waits between them. The fake clock and the fixed Math.random are
// set by runQuietCalls, which that process invokes by name, never as this file loads, since the client reads both and a module that
// merely imported this would wait on timers that never fire: importing it arms nothing, as that test pins.

import { mock } from 'node:test';
import { ModelCallDeferred, ModelCallMisconfigured, ModelCallRefused, ModelCallRetryable, ModelCallStopped, ModelClient, ModelNotServed, readModelSettings, type ChatAnswer, NamedModelNotServed, UnusableModelOutput, JsonCompletion, type ChatTransport } from '../../../../../packages/model-client/src/index.ts';
import { CORE_PURPOSES, type ModelCall } from '../ports.ts';
import { EVERY_MODEL } from '../../../../../packages/model-client/src/testing/models.ts';
import { providerDouble, CACHE_ON_NO_FAST, TEST_LINEUP } from '../../../../../packages/model-client/src/testing/transport.ts';

const call: ModelCall = {
    caller: 'DocumentRecords_prj_a', purpose: 'extraction', prompt: 'Return JSON: [PERSON_0123456789abcdef_1] met us', model: 'model-x',
    temperature: null, timeoutMs: null, project: { id: 'prj_a', incarnation: '0f8e1c2a-5b6d-4e7f-8a9b-0c1d2e3f4a5b' },
};

type Ending = { value?: unknown; error?: unknown };
const failedWith = (kind: new (...args: never[]) => Error) => (ending: Ending) => ending.error instanceof kind;
const failed = (ending: Ending) => ending.error instanceof Error
    && !(ending.error instanceof UnusableModelOutput) && !(ending.error instanceof NamedModelNotServed);

const answered = (e: Ending) => (e.value as { a?: number } | undefined)?.a === 1;

/** An answer the scripted fetch gives, as OpenAI's API gives it, or its error; `drop` a dropped connection; `hang` until aborted. */
type Scripted = { readonly status: number; readonly body: unknown; readonly headers?: Record<string, string> } | 'drop' | 'hang';
const chatBody = (content: string) => ({ choices: [{ index: 0, message: { role: 'assistant', content, refusal: null }, finish_reason: 'stop' }], usage: { prompt_tokens: 9, completion_tokens: 2 } });
const refusalBody = (refusal: string) => ({ choices: [{ index: 0, message: { role: 'assistant', content: null, refusal }, finish_reason: 'stop' }], usage: { prompt_tokens: 9, completion_tokens: 2 } });
const errorBody = (type: string, code: string | null) => ({ error: { message: 'the answer\'s own words, never repeated', type, param: null, code } });

/**
 * The client itself over a fetch that answers `script` in order, the last answer for every request past it; its address's
 * port, on the loopback, is one nothing listens on.
 */
function client(script: readonly Scripted[]): ChatTransport {
    const settings = readModelSettings({ ...EVERY_MODEL, OPENAI_API_KEY: 'sk-TEST-quiet-calls', OPENAI_BASE_URL: 'http://127.0.0.1:8/v1' }, { purposes: CORE_PURPOSES, dimensions: 1536 });
    let next = 0;
    return new ModelClient({
        settings,
        fetch: async (_url, init) => {
            const answer = script[Math.min(next++, script.length - 1)]!;
            if (answer === 'drop') throw new TypeError('fetch failed', { cause: Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }) });
            if (answer === 'hang') {
                return new Promise<Response>((_, reject) => {
                    const signal = init.signal as AbortSignal;
                    if (signal.aborted) return reject(signal.reason);
                    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
                });
            }
            const body = typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body);
            return new Response(body, { status: answer.status, headers: { 'content-type': 'application/json', ...answer.headers } });
        },
    });
}

/**
 * Each call: what it is, the seam it meets, how it ends when it ends as it should, and the call when not `call`.
 */
const runs = (): Array<[string, ChatTransport, (ending: Ending) => boolean, ModelCall?]> => [
    ['an answer', providerDouble([{ text: '{"a":1}' }]), answered],
    ['no text', providerDouble([{ answer: { content: null } }]), (e) => JSON.stringify(e.value) === '{}'],
    ['a refusal of the model\'s', providerDouble([{ declined: 'no' }]), failedWith(ModelCallRefused)],
    ['not JSON', providerDouble([{ text: 'not JSON' }, { text: 'still not JSON' }]), failedWith(UnusableModelOutput)],
    ['a failure after the client\'s attempts', providerDouble([{ fail: '503' }]), failedWith(ModelCallRetryable)],
    ['a refusal', providerDouble([{ refuse: '400' }]), failedWith(ModelCallRefused)],
    ['a quota', providerDouble([{ defer: null }]), failedWith(ModelCallDeferred)],
    ['a credential refused', providerDouble([{ misconfigured: '401' }]), failedWith(ModelCallMisconfigured)],
    ['a tenant being erased', providerDouble([{ stop: '403' }]), failedWith(ModelCallStopped)],
    ['the client\'s attempts spent on a hang', providerDouble([{ hang: 'until-aborted' }]), failedWith(ModelCallRetryable)],
    ['a throw before any promise', { chat() { throw new Error('thrown at once'); } }, failed],
    ['an answer of nothing', { async chat() { return undefined as unknown as ChatAnswer; } }, failed],
    ['a brief, on the lineup\'s model', providerDouble([{ text: '{"a":1}' }]), answered,
        { ...call, purpose: 'brief', model: null, timeoutMs: 20_000 }],
    ['a temperature given', providerDouble([{ text: '{"a":1}' }]), answered, { ...call, temperature: 0.4 }],
    ['an unusable answer thrown by the seam', { async chat() { throw new UnusableModelOutput(); } }, failed],
    ['the model the call named, not served', { async chat() { throw new ModelNotServed('model-x', { status: 404, code: 'model_not_found' }); } }, failedWith(NamedModelNotServed)],
    ['a word about another model', { async chat() { throw new ModelNotServed('fallback-model', { status: 404, code: 'model_not_found' }); } }, failedWith(ModelNotServed)],
    ['a purpose the lineup names no model for', providerDouble([]), failedWith(TypeError), { ...call, purpose: 'summary' as ModelCall['purpose'] }],
    ['the client, an answer', client([{ status: 200, body: chatBody('{"a":1}') }]), answered],
    ['the client, a 503 then an answer', client([{ status: 503, body: errorBody('server_error', null) }, { status: 200, body: chatBody('{"a":1}') }]), answered],
    ['the client, two 500s', client([{ status: 500, body: errorBody('server_error', null) }]), failedWith(ModelCallRetryable)],
    ['the client, rate limited, its wait, then an answer', client([{ status: 429, body: errorBody('requests', 'rate_limit_exceeded'), headers: { 'retry-after': '2' } },
        { status: 200, body: chatBody('{"a":1}') }]), answered],
    ['the client, a quota', client([{ status: 429, body: errorBody('insufficient_quota', 'insufficient_quota') }]), failedWith(ModelCallDeferred)],
    ['the client, a key refused', client([{ status: 401, body: errorBody('invalid_request_error', 'invalid_api_key') }]), failedWith(ModelCallMisconfigured)],
    ['the client, a tenant being erased', client([{ status: 403, body: errorBody('permission_error', 'tenant_offboarded') }]), failedWith(ModelCallStopped)],
    ['the client, a context too long', client([{ status: 400, body: errorBody('invalid_request_error', 'context_length_exceeded') }]), failedWith(ModelCallRefused)],
    ['the client, a refusal of the model\'s', client([{ status: 200, body: refusalBody('no') }]), failedWith(ModelCallRefused)],
    ['the client, a model not served', client([{ status: 404, body: errorBody('invalid_request_error', 'model_not_found') }]), failedWith(NamedModelNotServed)],
    ['the client, a dropped connection, then an answer', client(['drop', { status: 200, body: chatBody('{"a":1}') }]), answered],
    ['the client, two attempts past their budgets', client(['hang']), failedWith(ModelCallRetryable)],
    ['the client, an answer that is not JSON', client([{ status: 200, body: 'not a body' }]), failedWith(ModelCallRetryable)],
];

const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

async function settle(promise: Promise<unknown>): Promise<Ending> {
    let ending: Ending | undefined;
    promise.then((value) => { ending = { value }; }, (error) => { ending = { error }; });
    for (let step = 0; !ending; step++) {
        if (step > 20_000) throw new Error('a call did not settle in 2,000 virtual seconds');
        await turn();
        if (!ending) mock.timers.tick(100);
    }
    return ending;
}

/**
 * Every call, in the process that invokes this, which keeps the fake clock and the fixed Math.random: only one
 * of its own. Resolves with the name of each call, in order, once every one has ended as it should, or throws.
 */
export async function runQuietCalls(): Promise<string[]> {
    mock.timers.enable({ apis: ['setTimeout'] });
    mock.method(Math, 'random', () => 0);
    const ran: string[] = [];
    for (const [what, transport, endsWell, asked = call] of runs()) {
        const model = new JsonCompletion(transport, TEST_LINEUP, CACHE_ON_NO_FAST);
        const ending = await settle(model.completeJson(asked));
        if (!endsWell(ending)) throw new Error(`${what}: the call ended otherwise`);
        ran.push(what);
    }
    mock.timers.tick(200_000);
    for (let i = 0; i < 5; i++) await turn();
    return ran;
}
