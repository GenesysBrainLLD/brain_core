// The model calls of one work -- a job's attempt, a search --, held to one rule whichever of its calls fails first, so that no work pays
// for calls whose answers it can no longer use: at its first failure none of its calls starts (`closed`, which the client and the port
// both read); a stop or a configuration aborts those in flight (`signal`); the others finish within their attempt, and the work ends
// with the most binding failure of all (packages/model-client, BINDING); and none outlives the work, whose end aborts the signal it
// was handed. A call the work cannot do without -- a stage's generation and embeddings -- ends it at any failure; one with a fallback
// -- every call of a search -- only at a failure that binds it (`absorbs`): a stop or a configuration always, a deferral on a job
// alone. A call the signal the work was handed ended (a request's end, a job's deadline) is the fallback's, that signal what ends the
// work; one the work's own end ended (a stop, a configuration) is that end (services/core/src/embedding/factEmbedder.test.ts,
// worker/ingestWorker.test.ts).

import { ModelCallFailure, bindsMore } from '../../../../packages/model-client/src/index.ts';

/** What a work is: a job's attempt, whose queue defers a quota, or a search, which answers now or not at all. */
export type WorkKind = 'job' | 'search';

/** What a call site reads of its work's calls and tells them: the shape a module that imports nothing can write as its own. */
export type CallsOfWork = Pick<WorkCalls, 'signal' | 'closed' | 'absorbs' | 'fail' | 'failure'>;

export class WorkCalls {
    readonly kind: WorkKind;
    /** Aborted at a stop or a configuration, with it, and with the signal the work was handed, which the work's end aborts. */
    readonly signal: AbortSignal;
    /** Aborted at the work's first failure, with it, and with `signal`: no call of the work starts after it. */
    readonly closed: AbortSignal;
    readonly #ended = new AbortController();
    readonly #closing = new AbortController();
    #model: ModelCallFailure | null = null;
    #other: { readonly error: unknown } | null = null;
    #unsaid = false;

    /** The calls of a work of `kind`, ended too when `signal` aborts: a job's own deadline and its worker's close, a request's end. */
    constructor(kind: WorkKind, options: { readonly signal?: AbortSignal | undefined } = {}) {
        this.kind = kind;
        this.signal = options.signal === undefined ? this.#ended.signal : AbortSignal.any([options.signal, this.#ended.signal]);
        this.closed = AbortSignal.any([this.signal, this.#closing.signal]);
    }

    /** Whether a failure of a call that has a fallback leaves the call to it, rather than ending the work (above). */
    absorbs(error: unknown): boolean {
        if (this.#ended.signal.aborted) return false;
        if (!(error instanceof ModelCallFailure)) return true;
        return error.outcome === 'retry' || error.outcome === 'refused' || (error.outcome === 'deferred' && this.kind === 'search');
    }

    /**
     * A failure that ends the work: kept when it binds more than the one kept (a model call's over any other error, which is
     * kept only when it comes first); the first closes the work to new calls; a stop or a configuration aborts the calls in flight.
     */
    fail(error: unknown): void {
        if (error instanceof ModelCallFailure) {
            if (bindsMore(error, this.#model)) this.#model = error;
            if (error.outcome === 'deferred' && error.retryAfterMs === null) this.#unsaid = true;
        } else if (this.#other === null) {
            this.#other = { error };
        }
        if (!this.#closing.signal.aborted) this.#closing.abort(error);
        if (error instanceof ModelCallFailure && (error.outcome === 'stop' || error.outcome === 'configuration')) this.#ended.abort(error);
    }

    /** The failure the work ends with: the most binding of its calls', or the first other error, or null when none came. */
    get failure(): unknown {
        return this.#model ?? this.#other?.error ?? null;
    }

    /**
     * Whether a deferral among the work's calls said no wait: of two deferrals the one that said the longer wait is the work's, and
     * one that said none is waited for by its queue's own pause, which no answer gave and the longer said wait may be shorter than.
     */
    get deferralUnsaid(): boolean {
        return this.#unsaid;
    }
}

/** What a work's calls are aborted with when it ends: none of them outlives it. */
export class WorkEnded extends Error {
    constructor() {
        super('the work the call was for has ended');
        this.name = 'WorkEnded';
    }
}
