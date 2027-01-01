// A double of the chat surface a JSON completion goes through (json.ts, ChatTransport), for the suites: it stands where the client
// stands and hands back what the client hands back -- an answer, or the outcome of a call that did not answer, after the client's own
// attempts -- so a suite scripts outcomes, never statuses: the statuses and their reading are the client's lessons, against its two
// doubles on the loopback. Before an outcome it refuses a model it does not serve, as the address does (a 404 that names
// `model_not_found`). It records every call, refused ones included, with its label, its request and its options.

import type { ChatAnswer, ChatRequest, ProjectRef } from '../client.ts';
import { lineupOf, type ChatCallOptions, type ChatTransport, type JsonLineup, type JsonRequests } from '../json.ts';
import { ModelCallDeferred, ModelCallMisconfigured, ModelCallRefused, ModelCallRetryable, ModelCallStopped, ModelCallTimedOut, ModelNotServed } from '../outcomes.ts';
import { DEFAULTS } from '../settings.ts';
import type { Usage } from '../usage.ts';
import { TEST_MODELS } from './models.ts';

/** The suites' model of every purpose, whichever process's: each process's completion reads its own. */
export const TEST_LINEUP: JsonLineup = lineupOf({ models: TEST_MODELS });

export const CACHE_ON_NO_FAST: JsonRequests = Object.freeze({ cacheBreakpoints: true, fast: Object.freeze([]) });

/** What one call meets once it passes validation. */
export type Outcome =
    /** The model answers this text. */
    | { readonly text: string }
    /** This answer, as it is: no text, how it stopped. */
    | { readonly answer: Partial<Omit<ChatAnswer, 'usage'>> }
    /** The model's own refusal of the request, as the client hands it back: a refusal that lasts, on a 200, its code `refusal`. */
    | { readonly declined: string }
    /** The call failed and another try might not, its provider overloaded: what the client hands back once its attempts are spent, none of them taken. */
    | { readonly fail: string }
    /**
     * Rate limited, its `retry-after` this many milliseconds, longer than the client waits inside one call
     * (packages/model-client, LONGEST_WAIT_MS): the call ends at once, and the retry it hands back carries the wait.
     */
    | { readonly limited: number }
    /** A refusal that lasts. */
    | { readonly refuse: string }
    /** A refusal that resolves later, a quota, with the wait the answer said, or none. */
    | { readonly defer: number | null }
    /** The credential or its scope refused. */
    | { readonly misconfigured: string }
    /** The tenant being erased. */
    | { readonly stop: string }
    /**
     * No answer arrives. `until-aborted` rejects with the signal's reason when it aborts, as the client does, and otherwise
     * once the client's attempts would have spent their budgets, as a call that failed; `ignoring-abort` never settles.
     */
    | { readonly hang: 'until-aborted' | 'ignoring-abort' };

/**
 * The models the double serves: the suites' chat models, and `model-x`, standing for a model an address serves and this
 * repository does not know. Any other name is refused with ModelNotServed.
 */
export const SERVED_MODELS: readonly string[] = Object.freeze([...new Set(Object.values(TEST_MODELS)), 'gpt-5.6-sol', 'gpt-6-astra', 'model-x']);

/** The usage the double reports for an answer: a few tokens in and out. */
export const DOUBLE_USAGE: Usage = Object.freeze({ input: 12, cachedInput: 0, cacheWriteInput: 0, output: 3, reasoning: 0, model: null, tier: null });

export type Attempt = {
    readonly caller: string;
    readonly model: string;
    readonly prompt: string;
    readonly request: ChatRequest;
    readonly purpose: string;
    readonly project: ProjectRef | null;
    readonly timeoutMs: number | null;
    readonly signal: AbortSignal | undefined;
    /** The call's `closed`, its work's first failure: the call it was handed with. */
    readonly closed: AbortSignal | undefined;
    readonly refused: string | null;
};

/** A request's prompt, as a suite reads it: the text of its messages, a message in parts its parts' text one after the other. */
export const promptOf = (request: ChatRequest): string => request.messages
    .map((message) => (typeof message.content === 'string' ? message.content : message.content.map((part) => part.text).join(''))).join('\n');

/** What of a call reaches the model: its model, its messages, the format and the temperature asked, and nothing else. */
export const toModel = (attempt: Attempt) => ({ model: attempt.model, request: attempt.request });

/**
 * A seam whose calls meet `outcomes`: in order, or as a function of the call, for callers that run concurrently. A call past
 * the last outcome is refused, with a reason that names it, so a caller that asks more often than it should meets no default
 * answer.
 */
export function providerDouble(
    outcomes: readonly Outcome[] | ((request: Attempt) => Outcome | undefined) = [],
): ChatTransport & { readonly attempts: Attempt[] } {
    const attempts: Attempt[] = [];
    let next = 0;
    return {
        attempts,
        async chat(request: ChatRequest, options: ChatCallOptions): Promise<ChatAnswer> {
            const served = SERVED_MODELS.includes(request.model);
            const attempt: Attempt = {
                caller: options.caller, model: request.model, prompt: promptOf(request),
                request: structuredClone(request), purpose: options.purpose, project: options.project, timeoutMs: options.timeoutMs ?? null,
                signal: options.signal, closed: options.closed, refused: served ? null : `404: ${request.model} is not served`,
            };
            attempts.push(attempt);
            if (!served) throw new ModelNotServed(request.model, { status: 404, code: 'model_not_found' });
            const outcome = typeof outcomes === 'function' ? outcomes(attempt) : outcomes[next++];
            if (!outcome) throw new ModelCallRefused({ status: 400 }, { cause: new Error(`the double has no outcome scripted for call ${attempts.length}`) });
            if ('text' in outcome) return { content: outcome.text, finishReason: 'stop', usage: DOUBLE_USAGE };
            if ('answer' in outcome) return { content: null, finishReason: 'stop', ...outcome.answer, usage: DOUBLE_USAGE };
            if ('declined' in outcome) throw new ModelCallRefused({ status: 200, code: 'refusal' }, { cause: new Error(outcome.declined) });
            if ('fail' in outcome) throw new ModelCallRetryable({ status: 503, taken: false, away: true }, { cause: new Error(outcome.fail) });
            if ('limited' in outcome) throw new ModelCallRetryable({ status: 429, code: 'rate_limit_exceeded', retryAfterMs: outcome.limited, taken: false, away: true });
            if ('refuse' in outcome) throw new ModelCallRefused({ status: 400 }, { cause: new Error(outcome.refuse) });
            if ('defer' in outcome) throw new ModelCallDeferred({ status: 429, code: 'insufficient_quota', retryAfterMs: outcome.defer });
            if ('misconfigured' in outcome) throw new ModelCallMisconfigured({ status: 401, code: 'invalid_api_key' }, { cause: new Error(outcome.misconfigured) });
            if ('stop' in outcome) throw new ModelCallStopped({ status: 403, code: 'tenant_offboarded' }, { cause: new Error(outcome.stop) });
            if (outcome.hang === 'ignoring-abort') return new Promise<never>(() => {});
            const { signal } = options;
            const budgetMs = (options.timeoutMs ?? DEFAULTS.timeoutMs) * DEFAULTS.attempts;
            return new Promise<never>((_, reject) => {
                if (signal?.aborted) return reject(signal.reason);
                const ended = () => {
                    clearTimeout(timer);
                    reject(signal?.reason);
                };
                const timer = setTimeout(() => {
                    signal?.removeEventListener('abort', ended);
                    reject(new ModelCallRetryable({}, { cause: new ModelCallTimedOut(budgetMs) }));
                }, budgetMs);
                signal?.addEventListener('abort', ended, { once: true });
            });
        },
    };
}
