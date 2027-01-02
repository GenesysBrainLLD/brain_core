// A JSON completion on the chat surface: one user message, the masked prompt its caller composed, asked for as JSON -- held to a schema
// where the call gives one -- and read as JSON, the one copy for every process that calls a chat model (the core's stages, the masker's
// completion). The attempts, their budgets and their waits are the client's (client.ts): a call's outcome is handed on as it is, but
// for the address's word that it does not serve the model the call itself named (NamedModelNotServed). An answer that is not JSON, or
// blank, is asked for once more (JSON_ASKS). Where the address takes the provider's cache, the message goes in parts that end at the
// call's breaks, the cache written there alone under the project's opaque key; a model whose address refuses, by its path, a cache's
// field the request carried is sent none from then on, the call going once more without them. Nothing is logged here.

import { cacheKeyOf, type CallOptions, type ChatAnswer, type ChatRequest, type ChatTextPart, type ProjectRef, type ResponseFormat } from './client.ts';
import { ModelCallRefused, ModelNotServed, takenBefore } from './outcomes.ts';
import type { ChatPurpose } from './settings.ts';
import type { Usage } from './usage.ts';

/** A JSON schema an answer is held to, with its name: the provider's structured output, where a purpose's answer has a fixed shape. */
export type AnswerSchema = { readonly name: string; readonly schema: Readonly<Record<string, unknown>> };

/** One JSON completion, the prompt sent as one user message to its purpose's model, in parts that end at its cache breaks. */
export type JsonCall = {
    /** A label of the call, handed back with its usage: never sent. */
    readonly caller: string;
    readonly purpose: ChatPurpose;
    readonly prompt: string;
    /**
     * Where, by character, the prompt ends a prefix later calls repeat as written, the provider's cache written and read back there:
     * strictly rising, inside the prompt, each after a line's end and before no white space nor a `/`; a list with any other break is
     * none. None, the cache's fields on, no cache is written.
     */
    readonly cacheBreaks?: readonly number[];
    /** The call's model; null for the purpose's. */
    readonly model: string | null;
    /** The call's temperature, sent as given; null sends none. */
    readonly temperature: number | null;
    /** One attempt's budget; null for the settings'. */
    readonly timeoutMs: number | null;
    /** Whether its caller goes on past its failure, asking for less where it was cut (client.ts, CallOptions): it ends no other call of its work then. */
    readonly callerGoesOn?: boolean;
    /** The schema the answer is held to; absent, a JSON object is asked for. */
    readonly schema?: AnswerSchema;
    /** The project the call is for, its header's value; absent, none is sent. */
    readonly project?: ProjectRef;
    /** Aborted when its caller stops waiting for the answer: no attempt starts after it, and the call rejects with its reason. */
    readonly signal?: AbortSignal;
    /** The end of its work's new calls, the work's first failure: aborted before the call, none is sent; after, an attempt in flight is its last. */
    readonly closed?: AbortSignal;
    /** Told of each request the call sends: an answer that is not JSON, asked for once more, is told twice. */
    readonly onAsk?: () => void;
};

/** What a JSON completion is made of: the client's chat surface, or a suite's double of it, with a call's label beside its options. */
export type ChatCallOptions = CallOptions & { readonly caller: string };
export interface ChatTransport {
    /** One logical call: its answer, or the outcome it came to (outcomes.ts); aborted by its signal, it rejects with the signal's reason. */
    chat(request: ChatRequest, options: ChatCallOptions): Promise<ChatAnswer>;
}

/** The model of each purpose a process calls, as its settings name them (settings.ts, ModelSettings.models). */
export type JsonLineup = Readonly<Partial<Record<ChatPurpose, string>>>;

/** How the settings say a call is sent: whether the address takes the provider's cache fields, and the purposes sent in the Fast tier. */
export type JsonRequests = { readonly cacheBreakpoints: boolean; readonly fast: readonly ChatPurpose[] };

/** Told of each answer's usage, with the call's purpose and label; what it throws is its own. */
export type UsageObserver = (purpose: ChatPurpose, caller: string, usage: Usage) => void;

/** The model answered, and its answer is not JSON. */
export class UnusableModelOutput extends Error {
    constructor() {
        super('the model answered with text that is not JSON');
        this.name = 'UnusableModelOutput';
    }
}

/** The address does not serve the model the call named; never a model the lineup chose for it. */
export class NamedModelNotServed extends Error {
    readonly model: string;
    constructor(model: string, options?: ErrorOptions) {
        super(`the address does not serve the model the call named: ${model}`, options);
        this.name = 'NamedModelNotServed';
        this.model = model;
    }
}

/**
 * An answer read as JSON: trimmed, three backticks bare or marked `json` taken off its very start and off its very end, and parsed; failing
 * that, parsed again from the first `{` or `[` to the last `}` or `]`, the prose around one object or list dropped. Anything else, blank
 * text among it, is UnusableModelOutput. The closing fence comes off by a scan, never a pattern that tries each blank of a run.
 */
export function parseJsonAnswer(text: string): unknown {
    const opened = text.trim().replace(/^```(?:json)?\s*/i, '');
    const cleaned = opened.endsWith('```') ? opened.slice(0, -3).trimEnd() : opened;
    try {
        return JSON.parse(cleaned);
    } catch {
        // read again between the outermost brackets, below
    }
    const firstBrace = cleaned.indexOf('{');
    const firstBracket = cleaned.indexOf('[');
    if (firstBrace === -1 && firstBracket === -1) throw new UnusableModelOutput();
    const start = Math.min(firstBrace > -1 ? firstBrace : Infinity, firstBracket > -1 ? firstBracket : Infinity);
    const end = Math.max(cleaned.lastIndexOf('}'), cleaned.lastIndexOf(']')) + 1;
    if (end === 0) throw new UnusableModelOutput();
    try {
        return JSON.parse(cleaned.substring(start, end));
    } catch {
        throw new UnusableModelOutput();
    }
}

/** The lineup the settings give, each purpose's model, and how they say a call is sent. */
export const lineupOf = (settings: { readonly models: JsonLineup }): JsonLineup => Object.freeze({ ...settings.models });
export const requestsOf = (settings: JsonRequests): JsonRequests => Object.freeze({ cacheBreakpoints: settings.cacheBreakpoints, fast: settings.fast });

/** The format a JSON call asks for: its schema, held strictly, or one JSON object. */
function formatOf(call: JsonCall): ResponseFormat {
    if (call.schema === undefined) return { type: 'json_object' };
    return { type: 'json_schema', json_schema: { name: call.schema.name, strict: true, schema: call.schema.schema } };
}

/**
 * The breaks a call names, each where one text's tokens end too: after a line's end, and before no white space nor a `/`, which the
 * provider reads as one token with the marks and line ends before it. Any other list is none: the prompt goes as one text.
 */
function breaksOf(prompt: string, breaks: readonly number[] | undefined): readonly number[] {
    if (breaks === undefined) return [];
    let last = 0;
    for (const at of breaks) {
        if (!Number.isSafeInteger(at) || at <= last || at >= prompt.length || prompt[at - 1] !== '\n' || /[\s/]/u.test(prompt[at]!)) return [];
        last = at;
    }
    return breaks;
}

/** The prompt as its one message's parts, each but the last ending at a break and marked as the cache's breakpoint: the same text. */
function partsOf(prompt: string, breaks: readonly number[]): ChatTextPart[] {
    const parts: ChatTextPart[] = [];
    let from = 0;
    for (const at of breaks) {
        parts.push({ type: 'text', text: prompt.slice(from, at), prompt_cache_breakpoint: { mode: 'explicit' } });
        from = at;
    }
    parts.push({ type: 'text', text: prompt.slice(from) });
    return parts;
}

/**
 * The paths of the cache's fields as a refusal's parameter names them, by the members the client sends: the cache's options or a member
 * of them, its key, and a part's breakpoint or a member of it, each index a whole number as written. Any other path is none.
 */
const CACHE_FIELD = /^(?:(?<options>prompt_cache_options(?:\.[a-z_][a-z0-9_]*)*)|(?<key>prompt_cache_key)|messages\[(?<message>0|[1-9][0-9]*)\]\.content\[(?<part>0|[1-9][0-9]*)\]\.prompt_cache_breakpoint(?:\.[a-z_][a-z0-9_]*)*)$/;

/**
 * Whether a call's failure is its address's refusal of a field of the cache's that `request` carried, by the path its parameter names:
 * the one refusal the same text is sent again for. The error's code is not read, since no code is known to mark these fields alone.
 */
function refusesTheCache(error: unknown, request: ChatRequest): boolean {
    if (!(error instanceof ModelCallRefused) || error instanceof ModelNotServed || error.param === null) return false;
    const field = CACHE_FIELD.exec(error.param)?.groups;
    if (field === undefined) return false;
    if (field.options !== undefined) return request.promptCacheMode !== undefined;
    if (field.key !== undefined) return request.cacheKey !== undefined;
    const content = request.messages[Number(field.message)]?.content;
    return content !== undefined && typeof content !== 'string' && content[Number(field.part)]?.prompt_cache_breakpoint !== undefined;
}

/**
 * A transport's rejection that only the completion may raise -- an answer that is not JSON, a model the call named and the address does
 * not serve -- is the transport's failure: what the completion sees is an error in the delivery, not delivered text nor the address's word.
 */
function asTransportFailure(error: unknown): never {
    if (error instanceof UnusableModelOutput) throw new Error('the transport failed a call as an unusable answer', { cause: error });
    if (error instanceof NamedModelNotServed) throw new Error('the transport failed a call as a model the call named', { cause: error });
    throw error;
}

/** `sent`, or the signal's reason when it aborts first; the listener let go either way. */
function untilAborted<T>(sent: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
    if (signal === undefined) return sent;
    let cut: () => void = () => {};
    const aborted = new Promise<never>((_, reject) => {
        cut = () => reject(signal.reason);
        signal.addEventListener('abort', cut, { once: true });
    });
    return Promise.race([sent, aborted]).finally(() => signal.removeEventListener('abort', cut));
}

/** An answer's text before it is read: none where the model gave none (a refusal or a content filter is the client's ModelCallRefused). */
const textOf = (answer: ChatAnswer): string | null => (typeof answer.content === 'string' && answer.content !== '' ? answer.content : null);

/**
 * How many times a JSON call is asked while its answer's text is not JSON, or is blank: once, and once more, the second answer's reading
 * deciding. The model answered, so its reading is the completion's and not the call's outcome; no third, since each ask is paid for.
 */
export const JSON_ASKS = 2;

export class JsonCompletion {
    readonly #transport: ChatTransport;
    readonly #lineup: JsonLineup;
    readonly #onUsage: UsageObserver;
    readonly #cacheBreakpoints: boolean;
    readonly #fast: ReadonlySet<string>;
    /** The models whose address refused a field of the cache's that a request carried: sent none since. */
    readonly #noCache = new Set<string>();

    /**
     * `lineup` names a model for each purpose its process calls, `requests` how a call is sent, both the settings', refused here, once, where
     * a call would otherwise go out naming no model or as no setting said. The copy kept is the one checked.
     */
    constructor(transport: ChatTransport, lineup: JsonLineup, requests: JsonRequests & { readonly onUsage?: UsageObserver }) {
        const kept = Object.freeze({ ...lineup });
        for (const [purpose, model] of Object.entries(kept)) {
            if (typeof model !== 'string' || model === '') throw new TypeError(`the lineup names no model for ${purpose}`);
        }
        if (Object.keys(kept).length === 0) throw new TypeError('the lineup names no purpose');
        if (typeof requests?.cacheBreakpoints !== 'boolean' || !Array.isArray(requests.fast)) {
            throw new TypeError('the completion is built with how the settings send a call: the cache\'s fields and the Fast tier\'s purposes');
        }
        this.#transport = transport;
        this.#lineup = kept;
        this.#onUsage = requests.onUsage ?? (() => {});
        this.#cacheBreakpoints = requests.cacheBreakpoints;
        this.#fast = new Set(requests.fast);
    }

    /**
     * Asked for as JSON, and read as JSON: an answer with no text is `{}`; one whose text is not JSON, or is blank, is asked for once
     * more, and the second answer's reading decides (JSON_ASKS). A call that did not answer is never asked again here; one that did not the
     * second time was taken, by the answer before.
     */
    async completeJson(call: JsonCall): Promise<unknown> {
        const format = formatOf(call);
        for (let ask = 1; ; ask += 1) {
            const text = textOf(await this.#complete(call, format).catch((error: unknown) => { throw ask === 1 ? error : takenBefore(error); }));
            if (text === null) return {};
            try {
                return parseJsonAnswer(text);
            } catch (error) {
                // Its work closed to new calls since, the first answer's reading decides: no second ask is sent.
                if (!(error instanceof UnusableModelOutput) || ask >= JSON_ASKS || call.closed?.aborted) throw error;
            }
        }
    }

    /** One call, for a purpose of the lineup alone: a call naming another is refused before any request. */
    async #complete(call: JsonCall, format: ResponseFormat): Promise<ChatAnswer> {
        // Read once, so the purpose checked is the purpose answered.
        const purpose = call.purpose;
        const lined = Object.hasOwn(this.#lineup, purpose) ? this.#lineup[purpose] : undefined;
        if (lined === undefined) throw new TypeError(`no model for the purpose ${String(purpose)}`);
        // An empty name is no name.
        const model = call.model || lined;
        const { signal, closed } = call;
        // A call whose caller stopped waiting makes no request, and ends with what ended it; nor does a call of a work that met its
        // first failure, which ends with that failure.
        if (signal?.aborted) throw signal.reason;
        if (closed?.aborted) throw closed.reason;
        const plain: ChatRequest = {
            model,
            messages: [{ role: 'user', content: call.prompt }],
            responseFormat: format,
            ...(call.temperature === null ? {} : { temperature: call.temperature }),
            ...(this.#fast.has(purpose) ? { serviceTier: 'fast' as const } : {}),
        };
        const cached = this.#cached(plain, call);
        let answer: ChatAnswer;
        try {
            answer = await this.#send(cached ?? plain, call, purpose);
        } catch (error) {
            // A model whose address refuses a field of the cache's that the request carried is sent none of them from then on, and the same
            // text goes once more as one; a call whose caller stopped waiting, or whose work met its first failure, ends with what ended it,
            // as at its start. Any other refusal stays the call's, and changes no later call.
            if (cached === null || !refusesTheCache(error, cached)) throw error;
            this.#noCache.add(model);
            if (signal?.aborted) throw signal.reason;
            if (closed?.aborted) throw closed.reason;
            answer = await this.#send(plain, call, purpose);
        }
        try {
            this.#onUsage(purpose, call.caller, answer.usage);
        } catch {
            // its own
        }
        return answer;
    }

    /**
     * The request with the cache's fields, or null where none go -- the setting off, or the model's address refused them: the cache's
     * explicit mode, so that a call writes it at its breaks alone and one with none writes nothing, its parts, and its project's key.
     */
    #cached(plain: ChatRequest, call: JsonCall): ChatRequest | null {
        if (!this.#cacheBreakpoints || this.#noCache.has(plain.model)) return null;
        const breaks = breaksOf(call.prompt, call.cacheBreaks);
        if (breaks.length === 0) return { ...plain, promptCacheMode: 'explicit' };
        return {
            ...plain, messages: [{ role: 'user', content: partsOf(call.prompt, breaks) }], promptCacheMode: 'explicit',
            ...(call.project === undefined ? {} : { cacheKey: cacheKeyOf(call.project) }),
        };
    }

    /** One request of a call, through the transport, for the purpose the call was checked for: its answer, or its failure as the completion tells it. */
    async #send(request: ChatRequest, call: JsonCall, purpose: ChatPurpose): Promise<ChatAnswer> {
        const { signal, closed } = call;
        call.onAsk?.();
        try {
            const sent = this.#transport.chat(request, {
                caller: call.caller, purpose, project: call.project ?? null, timeoutMs: call.timeoutMs, ...(call.callerGoesOn === undefined ? {} : { callerGoesOn: call.callerGoesOn }), ...(signal === undefined ? {} : { signal }),
                ...(closed === undefined ? {} : { closed }),
            });
            return await untilAborted(sent.catch(asTransportFailure), signal);
        } catch (error) {
            if (signal?.aborted) throw signal.reason;
            // The address's word that it does not serve the model this call named is the call's own choice refused. A model the
            // lineup chose is this deployment's, met alike by every call that names none: it ends the call as any refusal does.
            if (error instanceof ModelNotServed && error.model === request.model && request.model === call.model) throw new NamedModelNotServed(request.model, { cause: error });
            throw error;
        }
    }
}
