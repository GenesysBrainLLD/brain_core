// What a model call comes to when it does not answer: five outcomes, each a class of its own, so that a caller acts on `instanceof` and
// never on a message. An answer from OpenAI or from a gateway compatible with OpenAI's API in front of it is read alike, by the status
// and by OpenAI's error object's `code` and `type`; such a gateway's contract, as the client uses it, is five codes in that `code`: a
// stop (`tenant_offboarded`), a deferral (`budget_exhausted`), a retry (`idempotency_key_replayed`) and two refusals it relays. A stop
// ends the work that meets it, another work of the tenant meeting it at its own next call; a configuration's refusal only the
// deployment's configuration changes; after a final replay a queue's next attempt is a new call, which a provider may answer and charge
// again where the first answer was lost. Beside its outcome a failure says whether its provider took the call, and whether it was away
// (FailureFacts), by which a queue knows what it may ask again without paying for it twice. No failure's message holds anything an answer
// said in words, nor a header: an answer's message can repeat the request's content back, and a header carries the credential. The status
// and the codes are kept, each held to an identifier's closed form and dropped where it holds a run of the key (failureOfAnswer,
// ApiKey.appearsIn): the form keeps out the key's `sk-` and its capitals, never a run of its other characters, which an answer can put in a
// code as anywhere else.

/** The five outcomes of a call that did not answer. */
export const OUTCOMES = Object.freeze(['retry', 'deferred', 'refused', 'configuration', 'stop'] as const);
export type Outcome = typeof OUTCOMES[number];

/**
 * How much a failure binds the work it fails -- a job's attempt, a search --, the work taking the most binding of all its calls': a stop,
 * then the credential refused, then a refusal that lasts, then one for a while, its attempt uncounted, then a retry. Not the first in
 * time, by which a retry that ended before another call's stop or quota would hide it, the work tried again with its attempt counted.
 */
export const BINDING: Readonly<Record<Outcome, number>> = Object.freeze({ stop: 5, configuration: 4, refused: 3, deferred: 2, retry: 1 });

/** Whether `failure` binds a work more than `kept`: of two of one outcome, the one whose answer said the longer wait. */
export function bindsMore(failure: ModelCallFailure, kept: ModelCallFailure | null): boolean {
    if (kept === null) return true;
    if (failure.outcome !== kept.outcome) return BINDING[failure.outcome] > BINDING[kept.outcome];
    return (failure.retryAfterMs ?? -1) > (kept.retryAfterMs ?? -1);
}

/**
 * An identifier as an answer names one, or null for anything else, never free text: a code or a type in lowercase snake case,
 * as OpenAI and a gateway in front of it write theirs, and a parameter as OpenAI names one, a member's path.
 */
const CODE = /^[a-z][a-z0-9_]{0,63}$/;
const PARAM = /^[a-z_][a-z0-9_.[\]]{0,63}$/;

export const identifierOf = (value: unknown): string | null => (typeof value === 'string' && CODE.test(value) ? value : null);

export const paramOf = (value: unknown): string | null => (typeof value === 'string' && PARAM.test(value) ? value : null);

/** A system error's code as Node names one, ECONNRESET or UND_ERR_SOCKET, or null. */
export const systemCodeOf = (value: unknown): string | null => (typeof value === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(value) ? value : null);

/** What a failed call is known by: its answer's status, the codes of its error object, how long the answer said to wait, and whether its provider took it. */
export type FailureFacts = {
    /** The status of the answer, or null when none arrived. */
    readonly status: number | null;
    /** The error object's `code`, held to an identifier's form. */
    readonly code: string | null;
    /** The error object's `type`, held to an identifier's form. */
    readonly type: string | null;
    /** The parameter the error object names, held to an identifier's form: the value it refused. */
    readonly param: string | null;
    /** The answer's `retry-after`, in milliseconds, or null when it gave none. */
    readonly retryAfterMs: number | null;
    /**
     * Whether the provider took a request of the call, and may have it paid for: it answered one, if only with what nobody can read, or had it under way as it was
     * cut. So it is unless the client knows that it did not.
     */
    readonly taken: boolean;
    /**
     * Of a call another try may get past, whether its last request met a provider that takes none, whatever it is asked: a rate passed, an overload, a front that
     * reaches nothing behind it, an address to which no connection is made. Where it did not the request itself may be why: a 500 does not say, and a rate may
     * have been passed by this request alone, larger than all that its account grants in a minute (largerThanItsMinute).
     */
    readonly away: boolean;
};

const NO_FACTS: FailureFacts = Object.freeze({ status: null, code: null, type: null, param: null, retryAfterMs: null, taken: true, away: false });

/** A call that did not answer: its outcome and its facts. */
export class ModelCallFailure extends Error {
    readonly outcome: Outcome;
    readonly status: number | null;
    readonly code: string | null;
    readonly type: string | null;
    readonly param: string | null;
    readonly retryAfterMs: number | null;
    readonly taken: boolean;
    readonly away: boolean;
    constructor(outcome: Outcome, facts: Partial<FailureFacts>, options?: ErrorOptions) {
        const all = { ...NO_FACTS, ...facts };
        const named = [all.status === null ? 'no answer' : String(all.status), all.type, all.code, all.param === null ? null : `param ${all.param}`]
            .filter((part) => part !== null);
        super(`the model call came to ${outcome}: ${named.join(', ')}`, options);
        this.name = 'ModelCallFailure';
        this.outcome = outcome;
        this.status = all.status;
        this.code = all.code;
        this.type = all.type;
        this.param = all.param;
        this.retryAfterMs = all.retryAfterMs;
        this.taken = all.taken;
        this.away = all.away;
    }
}

/** Another try may succeed; the client's own attempts are spent. */
export class ModelCallRetryable extends ModelCallFailure {
    constructor(facts: Partial<FailureFacts>, options?: ErrorOptions) {
        super('retry', facts, options);
        this.name = 'ModelCallRetryable';
    }
}

/** `failure`, the last request's of a call whose provider took one before it: the same, and the call taken. Any other failure, and what is none, as it is. */
export const takenBefore = <T>(failure: T): T | ModelCallRetryable =>
    (failure instanceof ModelCallRetryable && !failure.taken ? new ModelCallRetryable({ ...failure, taken: true }, { cause: failure.cause }) : failure);

/** A refusal that resolves later, a quota or a budget: `retryAfterMs` says when, where the answer said. */
export class ModelCallDeferred extends ModelCallFailure {
    constructor(facts: Partial<FailureFacts>, options?: ErrorOptions) {
        super('deferred', facts, options);
        this.name = 'ModelCallDeferred';
    }
}

/** A refusal that lasts: the same request meets it again. */
export class ModelCallRefused extends ModelCallFailure {
    constructor(facts: Partial<FailureFacts>, options?: ErrorOptions) {
        super('refused', facts, options);
        this.name = 'ModelCallRefused';
    }
}

/**
 * The answer says the model the call named is not found where it was sent (`model_not_found`). The request named one
 * model, so the code names it: a status alone does not, since a 404 is also a path that is not served.
 */
export class ModelNotServed extends ModelCallRefused {
    /** The model the call named. */
    readonly model: string;
    constructor(model: string, facts: Partial<FailureFacts>, options?: ErrorOptions) {
        super(facts, options);
        this.name = 'ModelNotServed';
        this.model = model;
    }
}

/** The credential, its scope or the address is wrong: refused, never retried. */
export class ModelCallMisconfigured extends ModelCallFailure {
    constructor(facts: Partial<FailureFacts>, options?: ErrorOptions) {
        super('configuration', facts, options);
        this.name = 'ModelCallMisconfigured';
    }
}

/** The tenant is being erased: the work that meets it ends, its calls with it. */
export class ModelCallStopped extends ModelCallFailure {
    constructor(facts: Partial<FailureFacts>, options?: ErrorOptions) {
        super('stop', facts, options);
        this.name = 'ModelCallStopped';
    }
}

/** An attempt's time was over before its whole answer arrived, its budget's or the transport's own; the cause of a retry. */
export class ModelCallTimedOut extends Error {
    readonly timeoutMs: number;
    constructor(timeoutMs: number) {
        super(`no answer within ${timeoutMs} ms`);
        this.name = 'ModelCallTimedOut';
        this.timeoutMs = timeoutMs;
    }
}

/** Statuses by which what stands between says that it waits for the answer no longer: the provider had the call. */
const CUT_STATUSES: ReadonlySet<number | null> = new Set([408, 504]);

/**
 * Whether a call that did not answer was cut: its attempt's time over, or a 408 or a 504 in its answer's place, by what stands between that
 * waits no longer. The same call again is cut again; one whose answer is shorter may come.
 */
export const wasCut = (failure: ModelCallFailure): boolean =>
    failure instanceof ModelCallRetryable && (CUT_STATUSES.has(failure.status) || failure.cause instanceof ModelCallTimedOut);

/** Codes that say more than the status: a quota spent, whatever status carries it. OpenAI's quota comes as a 429. */
const DEFERRED_CODES: ReadonlySet<string> = new Set(['insufficient_quota', 'budget_exhausted']);

/**
 * Codes that name a refusal that lasts, whatever status carries it: OpenAI's content filter and context limits, and the
 * refusals a gateway relays on a 502, which a status alone would read as a failure to try again.
 */
const REFUSED_CODES: ReadonlySet<string> = new Set([
    'content_filter', 'content_policy_violation', 'context_length_exceeded', 'string_above_max_length',
    'all_providers_rejected', 'upstream_content_filtered',
]);

/** Statuses of a provider that takes no call now, whatever it is asked: a rate passed, an overload, a front that reaches nothing behind it. */
const AWAY_STATUSES: ReadonlySet<number> = new Set([429, 502, 503, 529]);

/** The codes and types the reading below acts on: the client's own words, which no answer's echo of the key is. */
const READ_CODES: ReadonlySet<string> = new Set([
    ...DEFERRED_CODES, ...REFUSED_CODES, 'tenant_offboarded', 'model_not_found', 'idempotency_key_replayed', 'rate_limit_exceeded',
]);

/**
 * The provider's codes a log's line may hold, a closed set of this project's choosing, since a code is the provider's text: those the reading
 * acts on, and eight for a key, a scope, an account, a region, a parameter or a value refused. OpenAI's page of errors documents none of the eight;
 * `invalid_api_key` was seen in a real answer. Another is written unlisted, its status and outcome beside it.
 */
export const PROVIDER_CODES: readonly string[] = Object.freeze([
    ...READ_CODES, 'invalid_api_key', 'missing_scope', 'account_deactivated', 'billing_not_active', 'unsupported_country_region_territory',
    'unknown_parameter', 'unsupported_value', 'invalid_value',
]);

/** A count as one of the headers of a rate writes it. */
const COUNT = /^[0-9]{1,15}$/;

/** The characters of a token, as a request is weighed against a minute: five, more than a text or a form has of them in any language, so that none is said larger than it is. */
const CHARACTERS_A_TOKEN = 5;

/**
 * Whether a request of so many `characters` is larger than all the tokens that its account grants in a minute, by the headers that OpenAI documents, those of the
 * answer that refuses it for the rate. What is left of the minute is all of it, the account's and, where the project has a limit of its own, the project's; some
 * requests are left; and the smaller of the two limits is less than what the request asks for, its tokens counted as the fewest they can be (CHARACTERS_A_TOKEN).
 * A minute that is whole does not say it alone: the limit of a day leaves it whole too. A header left out of a pair, or that is no count, says nothing, and the
 * request is not said larger.
 */
export function largerThanItsMinute(headers: Headers, characters: number): boolean {
    const said = (name: string): string | null => headers.get(`x-ratelimit-${name}`);
    const count = (name: string): number | null => (COUNT.test(said(name)?.trim() ?? '') ? Number(said(name)) : null);
    const unsaid = (...names: string[]): boolean => names.every((name) => said(name) === null);
    // A minute's limit of tokens where every one of them is left; null where some is spent, or the pair does not say.
    const whole = (of: string): number | null => {
        const [limit, left] = [count(`limit-${of}`), count(`remaining-${of}`)];
        return limit !== null && left !== null && limit > 0 && left >= limit ? limit : null;
    };
    const account = whole('tokens');
    const project = unsaid('limit-project-tokens', 'remaining-project-tokens') ? account : whole('project-tokens');
    const some = (of: string): boolean => unsaid(`remaining-${of}`) || (count(`remaining-${of}`) ?? 0) > 0;
    return account !== null && project !== null && some('requests') && some('project-requests') && characters / CHARACTERS_A_TOKEN > Math.min(account, project);
}

/**
 * The failure an answer with an error status is, by its error object's `code` and `type`, then its status (the header); `model` is the
 * request's, for a model not found. A code, a type or a parameter that holds a run of what the call withholds (client.ts, Withheld) is
 * dropped, never written, but a word the reading acts on, the client's own: read by what it said all the same, no outcome changes. The provider
 * took a request it answers so where the status is a success's or says that the request was cut, and where one under its key had run already; and
 * it is away for any call alike where a rate was passed, but by this request alone: one `larger` than its minute (largerThanItsMinute), refused for
 * no rate of requests and told of no wait after which it would be taken.
 */
export function failureOfAnswer(status: number, error: Readonly<Record<string, unknown>> | null, retryAfterMs: number | null, model: string,
    withheld: { appearsIn(text: string): boolean }, larger = false): ModelCallFailure {
    const said = { code: identifierOf(error?.code), type: identifierOf(error?.type) };
    const kept = (value: string | null): string | null => (value !== null && !READ_CODES.has(value) && withheld.appearsIn(value) ? null : value);
    const taken = status < 300 || CUT_STATUSES.has(status) || said.code === 'idempotency_key_replayed';
    const facts: Partial<FailureFacts> = { status, code: kept(said.code), type: kept(said.type), param: kept(paramOf(error?.param)), retryAfterMs, taken };
    const { code, type } = said;
    if (code === 'tenant_offboarded') return new ModelCallStopped(facts);
    if ((code !== null && DEFERRED_CODES.has(code)) || type === 'insufficient_quota') return new ModelCallDeferred(facts);
    if (code !== null && REFUSED_CODES.has(code)) return new ModelCallRefused(facts);
    if (code === 'model_not_found') return new ModelNotServed(model, facts);
    // A request already run under this key: one still in flight says when to ask again; one finished does not, and its
    // answer is not given twice, but a new call under a new key may get past it (isFinalReplay).
    if (code === 'idempotency_key_replayed' || CUT_STATUSES.has(status)) return new ModelCallRetryable(facts);
    const alone = larger && code === 'rate_limit_exceeded' && type !== 'requests' && retryAfterMs === null;
    if (code === 'rate_limit_exceeded' || AWAY_STATUSES.has(status)) return new ModelCallRetryable({ ...facts, taken: false, away: !alone });
    if (status === 402) return new ModelCallDeferred(facts);
    if (status === 401 || status === 403 || (status >= 300 && status < 400)) return new ModelCallMisconfigured(facts);
    if (status >= 400 && status < 500) return new ModelCallRefused(facts);
    return new ModelCallRetryable(facts);
}

/**
 * Whether a failure is a gateway's final replay: a request under the call's key already ran to its end, and no answer will
 * come under that key again. Another attempt of the same logical call meets it again, so the call ends at once; it is a
 * retry all the same, for a new logical call, under a new key, runs.
 */
export const isFinalReplay = (failure: ModelCallFailure): boolean =>
    failure instanceof ModelCallRetryable && failure.code === 'idempotency_key_replayed' && failure.retryAfterMs === null;
