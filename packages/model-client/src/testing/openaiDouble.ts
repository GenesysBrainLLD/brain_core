// TEST MATERIAL ONLY. A double of OpenAI's API on the loopback: its answers and its errors in OpenAI's own shapes, as its
// API documents them -- a chat completion's choices, usage and tier, an embeddings list by index --, and each error as
// an object of `message`, `type`, `param` and `code`, the message as OpenAI writes it, a key's first and last characters among
// them, which no failure of the client may repeat.

import { doubleServer, type Answered, type DoubleServer, type Script } from './server.ts';

export { type Answer, type Answered, type DoubleServer, type Received, type Script } from './server.ts';

/** The usage OpenAI reports for a chat answer: the input read from the cache and written to it, and reasoning, among the details. */
export function chatUsage(input: number, output: number, cached = 0, reasoning = 0, written = 0): Record<string, unknown> {
    return {
        prompt_tokens: input, completion_tokens: output, total_tokens: input + output,
        prompt_tokens_details: { cached_tokens: cached, cache_write_tokens: written, audio_tokens: 0 },
        completion_tokens_details: { reasoning_tokens: reasoning, audio_tokens: 0, accepted_prediction_tokens: 0, rejected_prediction_tokens: 0 },
    };
}

/** A chat completion of one choice: its text, or a refusal, why it stopped, and the tier that served it. */
export function chatAnswer(content: string | null, options: {
    readonly refusal?: string; readonly finish?: string; readonly model?: string; readonly usage?: Record<string, unknown>; readonly tier?: string;
} = {}): Answered {
    return {
        status: 200,
        headers: { 'x-request-id': 'req_double', 'openai-processing-ms': '12' },
        body: {
            id: 'chatcmpl-double', object: 'chat.completion', created: 1_793_000_000, model: options.model ?? 'gpt-5.6-luna-2026-10-01',
            choices: [{ index: 0, message: { role: 'assistant', content, refusal: options.refusal ?? null }, finish_reason: options.finish ?? 'stop', logprobs: null }],
            usage: options.usage ?? chatUsage(31, 7),
            service_tier: options.tier ?? 'default',
            system_fingerprint: null,
        },
    };
}

/** An embeddings list, each vector at its index; `order` puts the entries in another order than the texts'. */
export function embeddingsAnswer(vectors: readonly (readonly number[])[], options: { readonly model?: string; readonly order?: readonly number[] } = {}): Answered {
    const order = options.order ?? vectors.map((_, i) => i);
    return {
        status: 200,
        body: {
            object: 'list', model: options.model ?? 'text-embedding-3-large',
            data: order.map((index) => ({ object: 'embedding', index, embedding: vectors[index] })),
            usage: { prompt_tokens: 4 * vectors.length, total_tokens: 4 * vectors.length },
        },
    };
}

/** An error in OpenAI's shape. */
export function openaiError(status: number, type: string, code: string | null, message: string, param: string | null = null, headers: Record<string, string> = {}): Answered {
    return { status, headers, body: { error: { message, type, param, code } } };
}

/** The errors OpenAI answers, as its API's documentation gives them; `key` is the key a 401 echoes the end of. */
export const OPENAI_ERRORS = Object.freeze({
    invalidKey: (key: string) => openaiError(401, 'invalid_request_error', 'invalid_api_key', `Incorrect API key provided: ${key.slice(0, 8)}********${key.slice(-4)}. You can find your API key at https://platform.openai.com/account/api-keys.`),
    noAccess: () => openaiError(403, 'invalid_request_error', 'unsupported_country_region_territory', 'Country, region, or territory not supported'),
    rateLimited: (retryAfterSeconds: string) => openaiError(429, 'requests', 'rate_limit_exceeded', 'Rate limit reached for gpt-5.6-luna in organization org-double on requests per min (RPM): Limit 3, Used 3, Requested 1.', null, { 'retry-after': retryAfterSeconds }),
    /** The quota spent, with the wait the answer gives where `retryAfter` is one, in seconds or as a date. */
    quota: (retryAfter?: string) => openaiError(429, 'insufficient_quota', 'insufficient_quota', 'You exceeded your current quota, please check your plan and billing details.', null,
        retryAfter === undefined ? {} : { 'retry-after': retryAfter }),
    contextTooLong: () => openaiError(400, 'invalid_request_error', 'context_length_exceeded', 'This model\'s maximum context length is 1050000 tokens. However, your messages resulted in 1200000 tokens.', 'messages'),
    /** An embeddings input past the model's 8,192 tokens: no code, as OpenAI answers one. */
    inputTooLong: () => openaiError(400, 'invalid_request_error', null, 'This model\'s maximum context length is 8192 tokens, however you requested 9000 tokens (9000 in your prompt; 0 for the completion). Please reduce your prompt; or completion length.'),
    unknownParameter: (param: string) => openaiError(400, 'invalid_request_error', 'unknown_parameter', `Unrecognized request argument supplied: ${param}`, param),
    contentFiltered: () => openaiError(400, 'invalid_request_error', 'content_filter', 'The response was filtered due to the prompt triggering the content management policy.', 'prompt'),
    unsupportedTemperature: () => openaiError(400, 'invalid_request_error', 'unsupported_value', 'Unsupported value: \'temperature\' does not support 0.2 with this model. Only the default (1) value is supported.', 'temperature'),
    modelNotFound: (model: string) => openaiError(404, 'invalid_request_error', 'model_not_found', `The model \`${model}\` does not exist or you do not have access to it.`),
    /** A path OpenAI does not serve: a 404 with no code, which no model's name explains. */
    unknownUrl: () => openaiError(404, 'invalid_request_error', null, 'Invalid URL (POST /v1/chat/completion)'),
    tooLarge: () => openaiError(413, 'invalid_request_error', null, 'Request too large for gpt-5.6-luna: the request body exceeds the limit.'),
    serverError: () => openaiError(500, 'server_error', null, 'The server had an error while processing your request. Sorry about that!'),
    overloaded: () => openaiError(503, 'server_error', null, 'The engine is currently overloaded, please try again later'),
});

/** OpenAI's double, answering by `script`; its base address is the server's `/v1`, as OpenAI's is. */
export function openaiDouble(script: Script): Promise<DoubleServer> {
    return doubleServer(script, '/v1');
}
