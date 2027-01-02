// The client of OpenAI's API: chat completions, buffered, and embeddings, many texts a request -- the two surfaces a gateway
// compatible with OpenAI's API relays for a product -- and never the Responses API; streaming is the chat's, later. A call goes to
// the address the settings give, OpenAI's or a gateway's, with `authorization`, `content-type` and `accept`, and to a gateway of ours
// with the headers of ours it reads (#headersOf); its attempts, each within its budget, end at the caller's signal (#call). Nothing
// here logs, and nothing it throws holds a header or an answer's words: what it keeps of an answer and of an error beside the answer
// itself passes through what the call withholds (Withheld). The text sent is what the caller hands over, and it hands only masked text.

import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import {
    identifierOf, isFinalReplay, ModelCallFailure, ModelCallRefused, ModelCallRetryable, ModelCallTimedOut, failureOfAnswer, largerThanItsMinute, systemCodeOf, takenBefore, wasCut,
} from './outcomes.ts';
import { retryAfterMs, waitBeforeRetry } from './retry.ts';
import { KEY_RUN, holdsRun, type ApiKey, type ChatSettings, type HeaderNames } from './settings.ts';
import { reportedModel, usageOf, type Usage } from './usage.ts';

/** The most bytes of one answer read: past it the attempt fails, and its answer is never read in part. */
export const ANSWER_LIMIT_BYTES = 67_108_864;

/** The project a call is for, as its header carries it: the project's id and its incarnation. */
export type ProjectRef = { readonly id: string; readonly incarnation: string };

/**
 * The secret a project's cache key is drawn from, at the first key: this process's own, so that no key names a project nor outlives
 * the process; drawn then, so that importing the client arms nothing.
 */
let cacheKeySecret: Buffer | null = null;

/**
 * The runs of KEY_RUN characters of each key cacheKeyOf drew in this process: an address sent one by a call can echo it in the answer
 * to any other, of the project, of another or of none, and every call withholds them (Withheld). Only drawn keys, random and 43
 * characters long: a caller's own key, short or worded, held for every call would drop the members of calls it never was sent in.
 */
const drawnRuns = new Set<string>();

/** Whether `text` holds a run of a key cacheKeyOf drew. */
function holdsADrawnRun(text: string): boolean {
    for (let at = 0; at + KEY_RUN <= text.length; at += 1) if (drawnRuns.has(text.slice(at, at + KEY_RUN))) return true;
    return false;
}

/** A project's key of the provider's cache: the same for each call of one project in this process, another's for another project. */
export function cacheKeyOf(project: ProjectRef): string {
    const key = createHmac('sha256', (cacheKeySecret ??= randomBytes(32))).update(`${project.id}.${project.incarnation}`).digest('base64url');
    for (let at = 0; at + KEY_RUN <= key.length; at += 1) drawnRuns.add(key.slice(at, at + KEY_RUN));
    return key;
}

/** What every call is handed besides its request. */
export type CallOptions = {
    /** The call's purpose, its header's value: a lowercase identifier. */
    readonly purpose: string;
    /** The project the call is for; null for a call no project owns, whose header is then not sent. */
    readonly project: ProjectRef | null;
    /** The call's own end: aborted, the call rejects with its reason, the request in flight aborted. */
    readonly signal?: AbortSignal;
    /**
     * The end of the work's new requests, its first failure: aborted before the call, it makes no request and rejects with its reason;
     * aborted after, the attempt in flight runs to its end as the call's last, the pause before another is cut, and the call rejects
     * with the failure it came to. So a work stopped at its first failure waits for its calls in flight one attempt at most.
     */
    readonly closed?: AbortSignal;
    /** One attempt's budget, a whole number of milliseconds; the settings' unless given. */
    readonly timeoutMs?: number | null;
    /**
     * Whether the caller goes on past the call's failure, asking for less where it was cut: an attempt cut (outcomes.ts, wasCut) is then its last, and
     * `timeoutMs` the whole call's, its attempts and the waits between them, for the caller has other calls to make of the time it gives.
     */
    readonly callerGoesOn?: boolean;
    /** The logical call's key; one is drawn when none is given. */
    readonly idempotencyKey?: string;
};

/**
 * A part of a message's text, as OpenAI's chat surface takes it: a message's parts are its text, one after the other. A part that
 * ends a prefix later calls repeat carries a cache breakpoint: the provider writes its cache there, and a later call whose text
 * holds the same prefix, up to a breakpoint of its own, reads it back there.
 */
export type ChatTextPart = { readonly type: 'text'; readonly text: string; readonly prompt_cache_breakpoint?: { readonly mode: 'explicit' } };

export type ChatMessage = { readonly role: 'system' | 'user' | 'assistant'; readonly content: string | readonly ChatTextPart[] };

/** The answer's format: a JSON object, or one held to a schema, or text when none is asked. */
export type ResponseFormat =
    | { readonly type: 'json_object' }
    | { readonly type: 'json_schema'; readonly json_schema: { readonly name: string; readonly strict: true; readonly schema: Readonly<Record<string, unknown>> } };

export type ChatRequest = {
    readonly model: string;
    readonly messages: readonly ChatMessage[];
    readonly responseFormat?: ResponseFormat;
    /** Sent only when given. */
    readonly temperature?: number;
    /**
     * The provider's cache mode (`prompt_cache_options.mode`), sent only when given. `explicit` writes the cache at the breakpoints
     * the parts carry and nowhere else: the text after the last is read at the ordinary rate and never written, and a request with
     * none writes nothing. Absent, the provider writes at the end of the last message, the whole prompt each call.
     */
    readonly promptCacheMode?: 'explicit';
    /** The processing tier (`service_tier`), sent only when given: `fast` is the same model served faster, at a dearer rate. */
    readonly serviceTier?: 'fast';
    /**
     * The provider's `prompt_cache_key`, sent only when given: the cache a call writes is read back only by calls of the same key,
     * so two groups of calls never read each other's.
     */
    readonly cacheKey?: string;
    /** The most tokens the answer may take (`max_completion_tokens`), sent only when given: the provider writes no more. */
    readonly maxOutputTokens?: number;
};

/** A chat answer: its first choice's text, why it stopped, and its usage. */
export type ChatAnswer = {
    readonly content: string | null;
    readonly finishReason: string | null;
    readonly usage: Usage;
};

export type EmbeddingsRequest = { readonly model: string; readonly input: readonly string[]; readonly dimensions: number };

/**
 * An embeddings answer: each text's vector as the answer gives it, by the answer's own index, in the request's order; null
 * when the answer does not hold one entry for each text, each index once, as such an answer is not about these texts.
 * The vectors are not checked here: what a caller can store is its own to say.
 */
export type EmbeddingsAnswer = { readonly vectors: readonly unknown[] | null; readonly usage: Usage };

/**
 * The embeddings' model answered another model than the one asked, or none it can be held to: a vector's space is its model's, so the
 * answer is refused, never stored as the asked model's. `answered` is the model it named, in a model id's alphabet and free of the
 * credential and of the keys the client drew (Withheld); null when it named none, none of that form, or one that holds a run of them.
 */
export class EmbeddingModelSwapped extends ModelCallRefused {
    readonly asked: string;
    readonly answered: string | null;
    constructor(asked: string, answered: string | null, status: number) {
        super({ status });
        this.name = 'EmbeddingModelSwapped';
        this.asked = asked;
        this.answered = answered;
    }
}

export type ModelClientOptions = {
    /** The settings, an embeddings request's budget among them where the process calls the embeddings' model: a client with none calls chats alone. */
    readonly settings: Pick<ChatSettings, 'baseUrl' | 'apiKey' | 'timeoutMs' | 'attempts' | 'gatewayHeaders' | 'headers'> & { readonly embeddingTimeoutMs?: number };
    /** The fetch the requests go through: the global one unless a suite gives its own. */
    readonly fetch?: (input: URL, init: RequestInit) => Promise<Response>;
    /** A number in [0, 1), the backoff's draw: Math.random unless given. */
    readonly random?: () => number;
    /**
     * The most bytes of one answer read, ANSWER_LIMIT_BYTES unless a suite gives its own, so that its lessons hold the bound
     * without sending 64 MiB.
     */
    readonly answerLimitBytes?: number;
    /** The clock a `retry-after` given as a date is read on, milliseconds since the epoch: Date.now unless a suite gives its own. */
    readonly now?: () => number;
};

const PURPOSE = /^[a-z][a-z0-9_-]{0,63}$/;
const PROJECT_ID = /^[A-Za-z0-9_-]{1,128}$/;
const INCARNATION = /^[A-Za-z0-9-]{1,64}$/;
const IDEMPOTENCY_KEY = /^[A-Za-z0-9._:-]{1,128}$/;
const LONGEST_TIMER_MS = 2_147_483_647;

const record = (value: unknown): Readonly<Record<string, unknown>> | null =>
    value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

/**
 * The address of a surface's path under the base: the base's own path kept, with or without its final slash, and its version
 * segment not repeated when it ends in it, as OpenAI's `/v1` and a gateway's base both may.
 */
export function surfaceUrl(base: string, path: string): URL {
    const url = new URL(base);
    const prefix = url.pathname.replace(/\/+$/, '');
    const slash = path.indexOf('/');
    const version = path.slice(0, slash);
    url.pathname = `${prefix}/${prefix.endsWith(`/${version}`) ? path.slice(slash + 1) : path}`;
    return url;
}

/** The chat's path under a base: where every chat call goes. */
const CHAT_PATH = 'v1/chat/completions';

/**
 * A pause of `ms`, cut by `signal`, which then rejects with its reason, and ended by `closed`, which then resolves false: no
 * attempt follows it. True when it ran its length.
 */
function pause(ms: number, signal: AbortSignal | undefined, closed: AbortSignal | undefined): Promise<boolean> {
    return new Promise<boolean>((resolve, reject) => {
        if (signal?.aborted) return reject(signal.reason);
        if (closed?.aborted) return resolve(false);
        const letGo = () => {
            clearTimeout(timer);
            signal?.removeEventListener('abort', cut);
            closed?.removeEventListener('abort', end);
        };
        const cut = () => {
            letGo();
            reject(signal?.reason);
        };
        const end = () => {
            letGo();
            resolve(false);
        };
        const timer = setTimeout(() => {
            letGo();
            resolve(true);
        }, ms);
        signal?.addEventListener('abort', cut, { once: true });
        closed?.addEventListener('abort', end, { once: true });
    });
}

/** At most `limit` bytes of an answer's body as text, or null past them, the rest cancelled. */
async function bodyText(response: Response, limit: number): Promise<string | null> {
    if (response.body === null) return '';
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = '';
    let size = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) return text + decoder.decode();
        size += value.byteLength;
        if (size > limit) {
            await reader.cancel().catch(() => {});
            return null;
        }
        text += decoder.decode(value, { stream: true });
    }
}

/** Undici's codes of an answer whose headers, or the rest of whose body, its own bounds waited for no longer, 300 s each in Node's fetch. */
const WAITED_NO_LONGER: ReadonlySet<string | null> = new Set(['UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT']);

/**
 * How long after it was sent a request whose connection is dropped, no answer begun, counts as one the provider had under way: no answer of a model's is whole
 * within it. An answer begins once the whole of it is written, so that nothing else tells one being written from one never begun. Provisional.
 */
export const UNDER_WAY_MS = 1_000;

/** Whether a request's error says that no connection was made for it: its address not found, or not reached at any it has, or not within undici's bound. */
function unconnected(error: unknown): boolean {
    const { code, syscall, errors } = (error ?? {}) as { readonly code?: unknown; readonly syscall?: unknown; readonly errors?: unknown };
    return syscall === 'connect' || syscall === 'getaddrinfo' || code === 'UND_ERR_CONNECT_TIMEOUT' || (Array.isArray(errors) && errors.some(unconnected));
}

/**
 * A failure of the request itself, `tookMs` after it was sent, its answer never read whole, `began` where it had begun: a time over, or its error's name and code
 * alone, never its message. The provider took it where its answer had begun, or where a connection made was dropped as late as UNDER_WAY_MS.
 */
function requestFailure(error: unknown, tookMs: number, began: boolean): ModelCallRetryable {
    const name = error instanceof Error ? error.name : typeof error;
    const cause = error instanceof Error ? (error as Error & { cause?: unknown }).cause : undefined;
    const code = systemCodeOf((error as { code?: unknown } | null)?.code) ?? systemCodeOf((cause as { code?: unknown } | null | undefined)?.code);
    if (WAITED_NO_LONGER.has(code)) return new ModelCallRetryable({}, { cause: new ModelCallTimedOut(Math.round(tookMs)) });
    const away = unconnected(cause);
    return new ModelCallRetryable({ taken: began || (!away && tookMs >= UNDER_WAY_MS), away }, { cause: new Error(`the request failed: ${name}${code === null ? '' : ` ${code}`}`) });
}

/**
 * What a call never lets out: the credential, every cache key the client drew (cacheKeyOf), and the key its own request carries, a
 * caller's among them. Each member the client keeps of an answer and of an error is held to them, for an answer can echo any of them
 * anywhere; the answer itself, a chat's text and the vectors, is the caller's, handed back as the answer gave it.
 */
class Withheld {
    readonly #key: ApiKey;
    readonly #cacheKey: string | null;
    constructor(key: ApiKey, cacheKey: string | undefined) {
        this.#key = key;
        this.#cacheKey = cacheKey === undefined || cacheKey === '' ? null : cacheKey;
    }
    /** Whether `text` holds a run of a withheld value (settings.ts, holdsRun): a member of text that does is dropped. */
    appearsIn(text: string): boolean {
        return this.#key.appearsIn(text) || (this.#cacheKey !== null && holdsRun(this.#cacheKey, text)) || holdsADrawnRun(text);
    }
    /** The same in a number or a wait, which hold a value's characters only as digits: a value shorter than the run is never looked for. */
    runIn(text: string): boolean {
        return this.#key.runIn(text) || (this.#cacheKey !== null && this.#cacheKey.length >= KEY_RUN && holdsRun(this.#cacheKey, text)) || holdsADrawnRun(text);
    }
    kept(value: string | null): string | null {
        return value !== null && this.appearsIn(value) ? null : value;
    }
}

/**
 * An answer's usage as the client keeps it: the model and the tier it names dropped when they hold a run of a withheld value, and a
 * count made 0 when it holds twelve of one's characters in a row -- a count is digits, and a value may hold twelve in a row.
 */
function keptUsage(body: Readonly<Record<string, unknown>>, withheld: Withheld): Usage {
    const usage = usageOf(body);
    const count = (value: number): number => (withheld.runIn(String(value)) ? 0 : value);
    return Object.freeze({
        input: count(usage.input), cachedInput: count(usage.cachedInput), cacheWriteInput: count(usage.cacheWriteInput),
        output: count(usage.output), reasoning: count(usage.reasoning), model: withheld.kept(usage.model), tier: withheld.kept(usage.tier),
    });
}

type Sent = { readonly body: Readonly<Record<string, unknown>>; readonly status: number };

export class ModelClient {
    readonly #base: string;
    readonly #key: ApiKey;
    readonly #headers: HeaderNames;
    readonly #gatewayHeaders: boolean;
    readonly #timeoutMs: number;
    readonly #embeddingTimeoutMs: number | null;
    readonly #attempts: number;
    readonly #fetch: (input: URL, init: RequestInit) => Promise<Response>;
    readonly #random: () => number;
    readonly #answerLimitBytes: number;
    readonly #now: () => number;

    constructor(options: ModelClientOptions) {
        const { settings } = options;
        this.#base = settings.baseUrl;
        this.#key = settings.apiKey;
        this.#headers = settings.headers;
        this.#gatewayHeaders = settings.gatewayHeaders;
        this.#timeoutMs = settings.timeoutMs;
        this.#embeddingTimeoutMs = settings.embeddingTimeoutMs ?? null;
        this.#attempts = settings.attempts;
        this.#fetch = options.fetch ?? ((input, init) => fetch(input, init));
        this.#random = options.random ?? Math.random;
        this.#answerLimitBytes = options.answerLimitBytes ?? ANSWER_LIMIT_BYTES;
        this.#now = options.now ?? Date.now;
    }

    /**
     * One chat completion, buffered: its first choice. One a content filter ended is refused, as OpenAI's 400 `content_filter` is: the
     * filter withholds the same from the same request again, and an answer without it is not the call's. So is the model's own refusal,
     * `message.refusal`, code `refusal`: the same request meets it again, and as an answer it extracts no fact. Its words are kept nowhere.
     */
    async chat(request: ChatRequest, options: CallOptions): Promise<ChatAnswer> {
        const body: Record<string, unknown> = { model: request.model, messages: request.messages };
        if (request.responseFormat !== undefined) body.response_format = request.responseFormat;
        if (request.temperature !== undefined) body.temperature = request.temperature;
        if (request.promptCacheMode !== undefined) body.prompt_cache_options = { mode: request.promptCacheMode };
        if (request.serviceTier !== undefined) body.service_tier = request.serviceTier;
        if (request.cacheKey !== undefined) body.prompt_cache_key = request.cacheKey;
        if (request.maxOutputTokens !== undefined) body.max_completion_tokens = request.maxOutputTokens;
        const withheld = new Withheld(this.#key, request.cacheKey);
        const sent = await this.#call(CHAT_PATH, body, request.model, options, this.#budget(options.timeoutMs, this.#timeoutMs), withheld);
        const choices = sent.body.choices;
        const choice = Array.isArray(choices) ? record(choices[0]) : null;
        if (choice?.finish_reason === 'content_filter') throw new ModelCallRefused({ status: sent.status, code: 'content_filter' });
        const message = record(choice?.message);
        if (message === null) throw new ModelCallRetryable({ status: sent.status }, { cause: new Error('an answer with no choice') });
        // A refusal is whatever the member holds but nothing -- absent, null, false or an empty text --: OpenAI writes a text, and
        // a member of another form, read as none, would hand on an answer of nothing.
        const refusal = message.refusal;
        if (refusal !== undefined && refusal !== null && refusal !== false && refusal !== '') throw new ModelCallRefused({ status: sent.status, code: 'refusal' });
        return Object.freeze({
            content: typeof message.content === 'string' ? message.content : null,
            finishReason: withheld.kept(identifierOf(choice?.finish_reason)),
            usage: keptUsage(sent.body, withheld),
        });
    }

    /**
     * The vectors of `request.input`, at `request.dimensions`, in one request. The answer must name the model asked -- its
     * name, or the name a gateway gives it, as the request did -- or it is refused: an answer that names another, a dated or
     * suffixed one among them, or none it can be held to, is in a space the caller cannot tell is the asked model's.
     */
    async embeddings(request: EmbeddingsRequest, options: CallOptions): Promise<EmbeddingsAnswer> {
        if (this.#embeddingTimeoutMs === null) throw new TypeError('the client was built for chats alone: no embeddings request\'s budget');
        const withheld = new Withheld(this.#key, undefined);
        const sent = await this.#call('v1/embeddings', { model: request.model, input: request.input, dimensions: request.dimensions, encoding_format: 'float' },
            request.model, options, this.#budget(options.timeoutMs, this.#embeddingTimeoutMs), withheld);
        const answered = reportedModel(sent.body.model);
        const asked = request.model.slice(request.model.lastIndexOf('/') + 1);
        if (answered === null || (answered !== asked && answered !== request.model)) {
            throw new EmbeddingModelSwapped(request.model, withheld.kept(answered), sent.status);
        }
        return Object.freeze({ vectors: vectorsByIndex(sent.body.data, request.input.length), usage: keptUsage(sent.body, withheld) });
    }

    /**
     * An answer's `retry-after`, as its failure keeps it: none when the header's text or the wait read from it holds a run of a withheld
     * value's twelve characters -- a wait is digits, as a count is, three years and more where it holds twelve --, and the call then
     * reads it as an answer that said none. A value shorter than the run is never looked for in it (Withheld.runIn).
     */
    #waitOf(headers: Headers, withheld: Withheld): number | null {
        const wait = retryAfterMs(headers, this.#now());
        return wait !== null && (withheld.runIn(headers.get('retry-after') ?? '') || withheld.runIn(String(wait))) ? null : wait;
    }

    /** One attempt's budget: the call's, a whole number of milliseconds a timer holds, or the default. */
    #budget(given: number | null | undefined, fallback: number): number {
        return typeof given === 'number' && Number.isSafeInteger(given) && given > 0 && given <= LONGEST_TIMER_MS ? given : fallback;
    }

    /**
     * The headers of every attempt of one logical call: the key and the body's type, and to a gateway of ours alone (`gatewayHeaders`) the
     * call's purpose, its idempotency key, the same on each attempt, and its project, an identity of ours that a provider never reads and is
     * never handed; each attempt adds its budget, a deadline it can hand on. A call's options are held to their form either way.
     */
    #headersOf(options: CallOptions): Record<string, string> {
        if (!PURPOSE.test(options.purpose)) throw new TypeError('a call\'s purpose is a lowercase identifier');
        const key = options.idempotencyKey ?? randomUUID();
        if (!IDEMPOTENCY_KEY.test(key)) throw new TypeError('an idempotency key is 1 to 128 characters of [A-Za-z0-9._:-]');
        if (options.project !== null && (!PROJECT_ID.test(options.project.id) || !INCARNATION.test(options.project.incarnation))) {
            throw new TypeError('a call\'s project is an id and an incarnation of an identifier\'s characters');
        }
        const headers: Record<string, string> = { authorization: this.#key.authorization(), 'content-type': 'application/json', accept: 'application/json' };
        if (this.#gatewayHeaders) {
            headers[this.#headers.purpose] = options.purpose;
            headers[this.#headers.idempotency] = key;
            if (options.project !== null) headers[this.#headers.project] = `${options.project.id}.${options.project.incarnation}`;
        }
        return headers;
    }

    /**
     * One logical call: its attempts, until an answer, a failure that ends it, or the caller's end. Only a failure another try may get
     * past is tried again (outcomes.ts), after the wait the answer said or a backoff (retry.ts); a refusal, a gateway's final replay that no
     * attempt under the same key gets past, and a cut where the caller goes on past it end it at once, as the end of the time such a caller gave
     * it does, and once its work's `closed` aborts the attempt in flight is its last. The failure is the last attempt's, the call taken where any was.
     */
    async #call(path: string, body: Record<string, unknown>, model: string, options: CallOptions, budgetMs: number, withheld: Withheld): Promise<Sent> {
        const url = surfaceUrl(this.#base, path);
        const headers = this.#headersOf(options);
        const payload = JSON.stringify(body);
        const { signal, closed } = options;
        const ends = options.callerGoesOn === true ? performance.now() + budgetMs : null;
        let taken = false;
        for (let attempt = 1; ; attempt++) {
            if (signal?.aborted) throw signal.reason;
            if (attempt === 1 && closed?.aborted) throw closed.reason;
            const budget = ends === null || attempt === 1 ? budgetMs : Math.max(1, Math.floor(ends - performance.now()));
            if (this.#gatewayHeaders) headers[this.#headers.deadline] = String(budget);
            const came = await this.#attempt(url, headers, payload, model, budget, signal, withheld);
            if (!(came instanceof ModelCallFailure)) return came;
            const sent: ModelCallFailure = taken ? takenBefore(came) : came;
            taken = sent.taken;
            if (!(sent instanceof ModelCallRetryable) || attempt >= this.#attempts || isFinalReplay(sent) || (options.callerGoesOn === true && wasCut(sent)) || closed?.aborted) throw sent;
            const wait = waitBeforeRetry(attempt, sent.retryAfterMs, this.#random());
            if (wait === null || (ends !== null && performance.now() + wait >= ends) || !(await pause(wait, signal, closed))) throw sent;
        }
    }

    /**
     * One attempt within its budget: the answer's body, or the failure it came to. The caller's end rejects with its own
     * reason, the request aborted; the budget's end is a failure another attempt may get past.
     */
    async #attempt(url: URL, headers: Record<string, string>, payload: string, model: string, budgetMs: number, signal: AbortSignal | undefined,
        withheld: Withheld): Promise<Sent | ModelCallFailure> {
        const controller = new AbortController();
        const sent = performance.now();
        let began = false;
        const timer = setTimeout(() => controller.abort(new ModelCallTimedOut(budgetMs)), budgetMs);
        const ended = () => controller.abort(signal?.reason);
        signal?.addEventListener('abort', ended, { once: true });
        try {
            const response = await this.#fetch(url, { method: 'POST', headers, body: payload, signal: controller.signal, redirect: 'manual' });
            began = true;
            const text = await bodyText(response, this.#answerLimitBytes);
            let parsed: unknown;
            try {
                parsed = text === null ? undefined : JSON.parse(text);
            } catch {
                parsed = undefined;
            }
            const answer = record(parsed);
            const error = record(answer?.error);
            const ok = response.status >= 200 && response.status < 300;
            // A success that carries an error object is no success, and is read as its error says; an error past the bound is
            // read by its status alone.
            if (!ok || error !== null) return failureOfAnswer(response.status, error, this.#waitOf(response.headers, withheld), model, withheld, largerThanItsMinute(response.headers, payload.length));
            if (answer === null) return new ModelCallRetryable({ status: response.status }, { cause: new Error(text === null ? 'an answer past its bound' : 'an answer that could not be read') });
            return { body: answer, status: response.status };
        } catch (error) {
            if (signal?.aborted) throw signal.reason;
            const reason: unknown = controller.signal.reason;
            if (reason instanceof ModelCallTimedOut) return new ModelCallRetryable({}, { cause: reason });
            return requestFailure(error, performance.now() - sent, began);
        } finally {
            clearTimeout(timer);
            signal?.removeEventListener('abort', ended);
        }
    }
}

/** Each text's vector by the answer's own index, or null when the answer does not hold one entry for each, each index once. */
function vectorsByIndex(data: unknown, count: number): readonly unknown[] | null {
    if (!Array.isArray(data) || data.length !== count) return null;
    const vectors: unknown[] = new Array(count);
    const seen = new Set<number>();
    for (const item of data) {
        const index = record(item)?.index;
        if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= count || seen.has(index)) return null;
        seen.add(index);
        vectors[index] = (item as { embedding?: unknown }).embedding;
    }
    return Object.freeze(vectors);
}
