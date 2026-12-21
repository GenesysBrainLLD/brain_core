// The usage an answer reports, for the caller's own counts: what a chat or an embeddings answer names `prompt_tokens` and
// `completion_tokens`, with their details -- the input read back from the provider's cache, and the input written to it, which a
// model from GPT-5.6 on bills at 1.25 times the input's rate, so a count that leaves it out prices every write as ordinary input.
// The output count includes the reasoning tokens; `output` here excludes them, so that reasoning, priced as output, is counted
// once. A count that is not a finite number, not negative, is 0; the model and the tier an answer names are kept only in their own
// alphabets, so an answer cannot write text into a count's record.

/** The tokens of one answer, the model it says served it, and the tier it says served it at. */
export type Usage = {
    /** Every input token, those read from the cache and those written to it among them. */
    readonly input: number;
    readonly cachedInput: number;
    readonly cacheWriteInput: number;
    /** The output tokens that are not reasoning. */
    readonly output: number;
    readonly reasoning: number;
    /** The model the answer names, in a model id's alphabet; null otherwise. */
    readonly model: string | null;
    /** The tier the answer says served it (`service_tier`: `default`, `fast`...), each priced at its own rate; null where it names none. */
    readonly tier: string | null;
};

const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0);

const record = (value: unknown): Readonly<Record<string, unknown>> =>
    value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

/** A model id as an answer may name it: 1 to 128 characters of a model id's alphabet. */
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:@+/-]{0,127}$/;

/** A tier as an answer may name it: a lowercase identifier. */
const TIER = /^[a-z][a-z0-9_]{0,31}$/;

export const reportedModel = (value: unknown): string | null => (typeof value === 'string' && MODEL_ID.test(value) ? value : null);

/** The usage of an answer's body, every count 0 where the answer reports none. */
export function usageOf(body: Readonly<Record<string, unknown>>): Usage {
    const usage = record(body.usage);
    const inputDetails = record(usage.prompt_tokens_details);
    const completion = count(usage.completion_tokens);
    const reasoning = Math.min(count(record(usage.completion_tokens_details).reasoning_tokens), completion);
    return Object.freeze({
        input: count(usage.prompt_tokens),
        cachedInput: count(inputDetails.cached_tokens),
        cacheWriteInput: count(inputDetails.cache_write_tokens),
        output: completion - reasoning,
        reasoning,
        model: reportedModel(body.model),
        tier: typeof body.service_tier === 'string' && TIER.test(body.service_tier) ? body.service_tier : null,
    });
}
