// What a question asks of the embedder: its vector. The port is implemented by the embedder of the documents' texts
// (factEmbedder.ts), so that a question and a text are embedded under one policy and one set of bounds, in the one space this
// deployment writes. It imports nothing: what a call is handed is written here, in shapes of its own.

/**
 * Why a question's call gave no vector: what it came to, the status of the provider's answer where one came, and the provider's own code
 * (packages/model-client, ModelCallFailure, its shape written here).
 */
export type Unread = { readonly outcome: 'retry' | 'deferred' | 'refused' | 'configuration' | 'stop'; readonly status: number | null; readonly code: string | null };

/** A question's vector as a request asks it: the vector; or why its call gave none, null where the model answered and its answer held none. */
export type QuestionVector = readonly number[] | Unread | null;

/** Whether a question has its vector. */
export const isVector = (vector: QuestionVector): vector is readonly number[] => Array.isArray(vector);

/**
 * What a call may be handed besides its input: the signal of the request that asked, aborted when its answer is no longer wanted, and
 * the request's own observer of what the call meets. One embedder serves every request of its process, so what a call meets is told
 * to the request that made it, never to the embedder: a line of that request, with its trace id (log/embedderLines.ts).
 */
export type QueryCallOptions = {
    readonly signal?: AbortSignal;
    /**
     * The calls of the work the call is for, held to one rule (model/workCalls.ts, `CallsOfWork`, its shape written here): a stop or
     * a configuration of any of them ends the work, its other calls aborted; any other failure is the call's fallback.
     */
    readonly calls?: {
        readonly signal: AbortSignal;
        readonly closed: AbortSignal;
        made<T>(call: () => Promise<T>): Promise<T>;
        absorbs(error: unknown): boolean;
        fail(error: unknown): void;
        readonly failure: unknown;
    };
    /** The project the calls are for, their header's value: its id and its incarnation (packages/model-client, ProjectRef). */
    readonly project?: { readonly id: string; readonly incarnation: string };
    /** Told of this call's vector kept though its text was cut to what one input may hold. What it throws or rejects with is its own. */
    readonly onTruncated?: () => void | Promise<void>;
    /** Told of why this call gave no vector, where its model's client handed a failure back, whether or not it ends the work. What it throws or rejects with is its own. */
    readonly onUnread?: (why: Unread) => void;
};

export interface QueryEmbedder {
    /** `provider:model:dimensions`: the space every query vector is made in, and the only one a query vector is compared with. */
    readonly embeddingModel: string;
    /**
     * The vector of `text` as it is, or null when there is none to give, why told to `onUnread`. `projectId` labels the request for the
     * transport's quotas; it reaches no provider. Rejects only with a stop or a configuration, its work's end (`calls`).
     */
    embedQuery(text: string, projectId: string, options?: QueryCallOptions): Promise<readonly number[] | null>;
}
