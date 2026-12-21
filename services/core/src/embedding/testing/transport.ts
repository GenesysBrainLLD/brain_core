// A double of the embedding seam, for the suites: it stands where the client of OpenAI's API stands (packages/model-client)
// and hands back what the client hands back -- each text's vector by the answer's index, or the outcome of a request that did
// not answer, after the client's own attempts --, never a status: the statuses and their reading are the client's lessons.
// Before an outcome it refuses a model it does not serve. Its own answer is honest -- one vector for each text, in order, as
// wide as the request asked -- so the answers the embedder must refuse (no vectors, a count that is not the texts', a vector
// the index cannot compare) are scripted by the lesson that pins each refusal. It records every request, refused ones included.

import { createHash } from 'node:crypto';
import {
    DEFAULTS, ModelCallDeferred, ModelCallMisconfigured, ModelCallRefused, ModelCallRetryable, ModelCallStopped, ModelCallTimedOut, ModelNotServed,
    type EmbeddingsAnswer, type EmbeddingsRequest, type ProjectRef, type Usage,
} from '../../../../../packages/model-client/src/index.ts';
import type { EmbeddingCallOptions, EmbeddingTransport } from '../transport.ts';

/**
 * What one request meets once it passes validation: the outcomes the model's double scripts too
 * (packages/model-client/src/testing/transport.ts), as the client hands each back.
 */
export type EmbeddingOutcome =
    /** Each text embedded: a vector of its own (vectorOf), as wide as asked. */
    | { readonly embed: true }
    /** These vectors, as they are: none, too few or too many, malformed. */
    | { readonly vectors: readonly unknown[] | null }
    /** The request failed and another try might not: what the client hands back once its attempts are spent. */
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
     * No answer arrives. `until-aborted` rejects with the signal's reason when it aborts, as the client does, and otherwise once
     * the client's attempts would have spent their budgets; `ignoring-abort` never settles.
     */
    | { readonly hang: 'until-aborted' | 'ignoring-abort' };

/** The models the double serves: the space's, by its own name and a gateway's, and `embedding-x`, one this repository does not know. */
export const SERVED_EMBEDDING_MODELS: readonly string[] = Object.freeze(['text-embedding-3-large', 'openai/text-embedding-3-large', 'embedding-x']);

/** The usage the double reports for a request. */
const usageOf = (texts: readonly string[]): Usage => Object.freeze({
    input: texts.reduce((sum, text) => sum + Math.ceil(text.length / 4), 0), cachedInput: 0, cacheWriteInput: 0, output: 0, reasoning: 0, model: null, tier: null,
});

/**
 * The vector the double gives a text, `width` components in (-1, 1) drawn from the SHA-256 of its UTF-16 code
 * units: the same for the same text, and another for another -- two texts apart only by an unpaired surrogate
 * included, which UTF-8 would read as one -- so a test can tell which text a vector was embedded from.
 */
export function vectorOf(text: string, width: number): number[] {
    let state = createHash('sha256').update(Buffer.from(text, 'utf16le')).digest().readUInt32LE(0) || 1;
    return Array.from({ length: width }, () => {
        state ^= state << 13; state >>>= 0;
        state ^= state >>> 17;
        state ^= state << 5; state >>>= 0;
        return 2 * (state / 2 ** 32) - 1;
    });
}

export type EmbeddingAttempt = {
    readonly caller: string;
    readonly model: string;
    readonly texts: readonly string[];
    readonly dimensions: number;
    readonly purpose: string;
    readonly project: ProjectRef | null;
    readonly signal: AbortSignal | undefined;
    /** The call's `closed`, its work's first failure: the request it was handed with. */
    readonly closed: AbortSignal | undefined;
    readonly refused: string | null;
};

/**
 * A seam whose requests meet `outcomes`: in order, or as a function of the request, for callers that run concurrently. By
 * default every request is embedded. A request past the last outcome of a list is refused, with a reason that names it, so a
 * caller that asks more often than it should meets no default answer.
 */
export function embeddingDouble(
    outcomes: readonly EmbeddingOutcome[] | ((request: EmbeddingAttempt) => EmbeddingOutcome | undefined) = () => ({ embed: true }),
): EmbeddingTransport & { readonly requests: EmbeddingAttempt[] } {
    const requests: EmbeddingAttempt[] = [];
    let next = 0;
    return {
        requests,
        async embeddings(request: EmbeddingsRequest, options: EmbeddingCallOptions): Promise<EmbeddingsAnswer> {
            const served = SERVED_EMBEDDING_MODELS.includes(request.model);
            const attempt: EmbeddingAttempt = {
                caller: options.caller, model: request.model, texts: [...request.input], dimensions: request.dimensions, purpose: options.purpose,
                project: options.project, signal: options.signal, closed: options.closed, refused: served ? null : `404: ${request.model} is not served`,
            };
            requests.push(attempt);
            if (!served) throw new ModelNotServed(request.model, { status: 404, code: 'model_not_found' });
            const outcome = typeof outcomes === 'function' ? outcomes(attempt) : outcomes[next++];
            if (!outcome) throw new ModelCallRefused({ status: 400 }, { cause: new Error(`the double has no outcome scripted for request ${requests.length}`) });
            if ('embed' in outcome) return { vectors: request.input.map((text) => vectorOf(text, request.dimensions)), usage: usageOf(request.input) };
            // As scripted, holes and all: a copy could close one.
            if ('vectors' in outcome) return { vectors: outcome.vectors, usage: usageOf(request.input) };
            if ('fail' in outcome) throw new ModelCallRetryable({ status: 503 }, { cause: new Error(outcome.fail) });
            if ('limited' in outcome) throw new ModelCallRetryable({ status: 429, code: 'rate_limit_exceeded', retryAfterMs: outcome.limited });
            if ('refuse' in outcome) throw new ModelCallRefused({ status: 400 }, { cause: new Error(outcome.refuse) });
            if ('defer' in outcome) throw new ModelCallDeferred({ status: 429, code: 'insufficient_quota', retryAfterMs: outcome.defer });
            if ('misconfigured' in outcome) throw new ModelCallMisconfigured({ status: 401, code: 'invalid_api_key' }, { cause: new Error(outcome.misconfigured) });
            if ('stop' in outcome) throw new ModelCallStopped({ status: 403, code: 'tenant_offboarded' }, { cause: new Error(outcome.stop) });
            if (outcome.hang === 'ignoring-abort') return new Promise<never>(() => {});
            const { signal } = options;
            const budgetMs = (options.timeoutMs ?? DEFAULTS.embeddingTimeoutMs) * DEFAULTS.attempts;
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
