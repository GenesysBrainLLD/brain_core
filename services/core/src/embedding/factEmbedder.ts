// The embedder of the ingest by document's texts and of a question, in the one space this deployment writes (space.ts), through the
// client of OpenAI's API (services/core/src/embedding/transport.ts). Each text is embedded as it is: a document's (embedTexts), and a
// question's (QueryEmbedder, queryEmbedder.ts). A stage's texts share requests with each other and with no other stage's, at most
// EMBEDDING_BATCH_TEXTS and EMBEDDING_BATCH_BYTES a request, since a stage is written whole or not at all; twenty requests in flight
// at most an embedder. Each text is cut to EMBEDDING_INPUT_BYTES in UTF-8 (cutToBytes), since the model refuses an input past its
// window and a token is a byte at least. The calls are their work's (services/core/src/model/workCalls.ts): none starts once its work
// met its first failure. Nothing is logged here: a vector of a cut text is told to `onTruncated`, which whoever builds the embedder
// wires (services/core/src/log/embedderLines.ts).

import { ModelCallFailure, type ProjectRef } from '../../../../packages/model-client/src/index.ts';
import type { QueryCallOptions, QueryEmbedder, Unread } from './queryEmbedder.ts';
import { vectorFault } from '../ingest/contract.ts';
import { WorkCalls, type CallsOfWork } from '../model/workCalls.ts';
import { EMBEDDING_DIMENSIONS } from '../schema/columns.ts';
import { EMBEDDING_SPACE_STAMP, namesTheSpaceModel } from './space.ts';
import type { EmbeddingTransport } from './transport.ts';

/**
 * The most embedding requests in flight at once, every project's in one queue. No request here has a budget of its own: each is one
 * call to the client, which ends within its attempts, each within its budget, and the waits between them (packages/model-client),
 * and the twenty slots of the queue depend on that.
 */
export const EMBEDDING_CONCURRENCY = 20;

/**
 * The longest text one input is sent as, in bytes of UTF-8: the model's window, 8,192 tokens, since a token is a byte at least,
 * so no input is refused for its length whatever its script -- 8,000 code units of a script of three bytes a character may be
 * 24,000 tokens. A text cut is told (onTruncated).
 */
export const EMBEDDING_INPUT_BYTES = 8_192;

/**
 * The most texts, and the most bytes of them, one request carries: 500 texts in four requests or more, well inside the 2,048
 * inputs and the 300,000 tokens OpenAI takes in one request, whatever the script.
 */
export const EMBEDDING_BATCH_TEXTS = 128;
export const EMBEDDING_BATCH_BYTES = 200_000;

export type FactEmbedderOptions = {
    readonly transport: EmbeddingTransport;
    /**
     * The embeddings' model as the address names it (packages/model-client, the settings' GENESYSBRAIN_EMBEDDING_MODEL): the
     * space's own, or its `provider/model` name for a gateway. Any other is refused: the embedder writes the one space.
     */
    readonly embeddingModelName: string;
    /** Told of each vector kept although its text was cut to what one input holds; what it throws or rejects with is its own. */
    readonly onTruncated?: () => void | Promise<void>;
};

/**
 * What a document's texts' embedding is handed besides them: the calls of the work it is for, a stage's attempt of the ingest's
 * queue (services/core/src/model/workCalls.ts), whose rule its requests are held to and whose signal ends them, or the signal alone
 * of a work that has none; and the project those calls are for, each bound by the worker (services/core/src/worker/ingestWorker.ts).
 */
export type TextCallOptions = { readonly calls?: CallsOfWork; readonly signal?: AbortSignal; readonly project?: ProjectRef };

/**
 * Runs at most `width` of the tasks it is handed at once, the rest in the order they came as slots free, from a linked list, since an
 * array's shift moves every task left behind: taking the next, or a task leaving when its signal aborts before it starts (marked, passed
 * over, never run, rejecting with the signal's reason), costs the same time however many wait. Once started, a task is its own to stop.
 */
export function limiter(width: number): <T>(task: () => Promise<T>, signal?: AbortSignal) => Promise<T> {
    type Waiting = { readonly resume: () => void; left: boolean; next: Waiting | null };
    let running = 0;
    let first: Waiting | null = null;
    let last: Waiting | null = null;
    /** The next task waiting that has not left, out of the list; null when none waits. */
    const nextWaiting = (): Waiting | null => {
        while (first !== null) {
            const next = first;
            first = next.next;
            if (!first) last = null;
            if (!next.left) return next;
        }
        return null;
    };
    return async <T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> => {
        if (signal?.aborted) throw signal.reason;
        // A freed slot passes straight to the next task waiting, so none starts in between.
        if (running < width) running += 1;
        else {
            await new Promise<void>((resume, leave) => {
                const abort = () => {
                    waiting.left = true;
                    leave(signal?.reason);
                };
                const waiting: Waiting = {
                    resume: () => {
                        signal?.removeEventListener('abort', abort);
                        resume();
                    },
                    left: false,
                    next: null,
                };
                signal?.addEventListener('abort', abort, { once: true });
                if (last) last.next = waiting;
                else first = waiting;
                last = waiting;
            });
        }
        try {
            return await task();
        } finally {
            const next = nextWaiting();
            if (next) next.resume();
            else running -= 1;
        }
    };
}

/**
 * The vectors an answer holds for `count` texts, in their order (packages/model-client, EmbeddingsAnswer): none for any text when the
 * answer does not hold one entry for each text, each index once, as such an answer is not about these texts; none for a text whose
 * vector the index cannot compare (services/core/src/ingest/contract.ts, vectorFault).
 */
export function readVectors(vectors: readonly unknown[] | null, count: number): Array<readonly number[] | null> {
    if (vectors === null || vectors.length !== count) return Array.from({ length: count }, () => null);
    return vectors.map((values) => (Array.isArray(values) && vectorFault(values, EMBEDDING_DIMENSIONS) === null ? Object.freeze([...(values as number[])]) : null));
}

/**
 * The batches a list of texts goes in: in order, EMBEDDING_BATCH_TEXTS texts and EMBEDDING_BATCH_BYTES bytes of UTF-8 at most
 * each, a text never split; each batch the indexes of its texts.
 */
export function batchesOf(texts: readonly string[]): number[][] {
    const batches: number[][] = [];
    let current: number[] = [];
    let bytes = 0;
    texts.forEach((text, index) => {
        const size = Buffer.byteLength(text);
        if (current.length > 0 && (current.length >= EMBEDDING_BATCH_TEXTS || bytes + size > EMBEDDING_BATCH_BYTES)) {
            batches.push(current);
            current = [];
            bytes = 0;
        }
        current.push(index);
        bytes += size;
    });
    if (current.length > 0) batches.push(current);
    return batches;
}

/**
 * At most the first `max` UTF-16 code units of `text`, a plain slice but where it would end in the first half of a surrogate pair or in
 * what may be a masked tag cut open ("[PERSON_01", "[AMOUNT_0123456789abcdef_1", "[PERSON_PENDING_"; "[NOT" of "[NOTES]" too, though it
 * opens no tag): there it gives way before them, so that no half of a character, nor of a tag, is sent.
 */
export function cutAt(text: string, max: number): string {
    if (text.length <= max) return text;
    let cut = text.slice(0, max);
    const last = cut.charCodeAt(cut.length - 1);
    if (last >= 0xd800 && last <= 0xdbff) cut = cut.slice(0, -1);
    // A tag is short: a bracket, a type in capitals, an underscore, an id, and for a Tier 3 tag or a pending one a second
    // underscore and a counter of six digits at most (grammar.ts, COUNTER). A longer run is no tag, and stays; nor is a
    // bracket before an underscore, since a type comes first. Read with one underscore alone, a Tier 3 tag cut after its
    // second would go out open, "[AMOUNT_<16 hex>_1", at the byte bound and at 8,000 code units.
    const tag = /\[(?:[A-Z]{1,24}(?:_[a-zA-Z0-9*]{0,40}(?:_[0-9]{0,6})?)?)?$/.exec(cut);
    return tag ? cut.slice(0, tag.index) : cut;
}

/**
 * At most the first `maxBytes` bytes of `text` in UTF-8, cut as cutAt cuts: never inside a character, a surrogate pair's four
 * bytes counted together, and giving way before what may be a masked tag cut open.
 */
export function cutToBytes(text: string, maxBytes: number): string {
    if (text.length * 3 <= maxBytes) return text;
    let bytes = 0;
    for (let at = 0; at < text.length; at++) {
        const unit = text.charCodeAt(at);
        const pair = unit >= 0xd800 && unit <= 0xdbff && (text.charCodeAt(at + 1) & 0xfc00) === 0xdc00;
        const size = unit < 0x80 ? 1 : unit < 0x800 ? 2 : pair ? 4 : 3;
        if (bytes + size > maxBytes) return cutAt(text, at);
        bytes += size;
        if (pair) at++;
    }
    return text;
}

/** What is told is not the vector: an observer that throws, or rejects, costs no vector. */
function tell(told: () => unknown): void {
    try {
        const result = told();
        if (typeof (result as PromiseLike<unknown> | undefined)?.then === 'function') Promise.resolve(result).catch(() => {});
    } catch {
        // its own
    }
}

/** A text of a document embedded with no vector its index can compare: the stage that asked fails, and its queue tries it again. */
export class TextEmbeddingFailed extends Error {
    constructor() {
        super('a text of the document came back with no vector the index can compare');
        this.name = 'TextEmbeddingFailed';
    }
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

export class FactEmbedder implements QueryEmbedder {
    readonly embeddingModel: string;
    readonly #transport: EmbeddingTransport;
    readonly #embeddingModelName: string;
    readonly #onTruncated: () => void | Promise<void>;
    readonly #requesting = limiter(EMBEDDING_CONCURRENCY);

    /**
     * The embedder of the one space (space.ts), stamped on every row it embeds: an embeddings model that is not the space's is
     * refused here, once, where every row it wrote would be refused at the commit, or found by no query.
     */
    constructor(options: FactEmbedderOptions) {
        if (typeof options.embeddingModelName !== 'string' || !namesTheSpaceModel(options.embeddingModelName)) {
            throw new TypeError(`the embedder writes the one space ${EMBEDDING_SPACE_STAMP}, and its model is named so`);
        }
        this.embeddingModel = EMBEDDING_SPACE_STAMP;
        this.#transport = options.transport;
        this.#embeddingModelName = options.embeddingModelName;
        this.#onTruncated = options.onTruncated ?? (() => {});
    }

    /**
     * The vector of `text` as it is, or null. `projectId` labels the request. A vector of a text that was cut is told
     * to the call's `onTruncated` when it is handed one, the embedder's otherwise. Its request is its work's (options.calls, one of its
     * own otherwise): a stop or a configuration rejects with it and ends the work's other calls (WorkCalls); any other failure is none. Either
     * is told to the call's `onUnread`.
     */
    async embedQuery(text: string, projectId: string, options?: QueryCallOptions): Promise<readonly number[] | null> {
        const calls = options?.calls ?? new WorkCalls('search', { signal: options?.signal });
        const vector = await this.#embedOne(text, `QueryEmbedding_${projectId}`, calls, options?.project, options?.onTruncated ?? this.#onTruncated, options?.onUnread);
        if (calls.failure !== null) throw calls.failure;
        return vector;
    }

    /**
     * The vectors of a document's texts, embedded as they are: every request its work's (options.calls, a stage's
     * attempt), as few as the batches allow. A request that did not answer rejects with its work's most binding failure (WorkCalls), and a
     * vector missing for any other reason fails the work (TextEmbeddingFailed), so that no row is written without its vector.
     */
    async embedTexts(texts: readonly string[], projectId: string, caller: string, options?: TextCallOptions): Promise<ReadonlyArray<readonly number[]>> {
        const calls = options?.calls ?? new WorkCalls('job', { signal: options?.signal });
        const vectors = await this.#embedMany(texts, `${caller}_${projectId}`, calls, options?.project, true);
        if (calls.failure !== null) throw calls.failure;
        if (vectors.some((vector) => vector === null)) throw new TextEmbeddingFailed();
        return vectors as ReadonlyArray<readonly number[]>;
    }

    /** The vector of one text, from a request of its own, or null: a request its work can do without (#embedMany). Never rejects. */
    async #embedOne(text: string, caller: string, calls: CallsOfWork, project?: ProjectRef,
        onTruncated: () => void | Promise<void> = this.#onTruncated, onUnread?: (why: Unread) => void): Promise<readonly number[] | null> {
        const [vector] = await this.#embedMany([text], caller, calls, project, false, onTruncated, onUnread);
        return vector ?? null;
    }

    /**
     * The vectors of `texts`, in order, each cut to EMBEDDING_INPUT_BYTES, from as few requests as the batches allow, each in a slot of the
     * queue: null where a request failed, its answer held none, or the index cannot compare it. A client's outcome is told to the work
     * (WorkCalls.fail) when the work needs every vector (`needed`) or the outcome binds it (WorkCalls.absorbs), and to `onUnread` whatever it
     * does to the work. Never rejects.
     */
    async #embedMany(texts: readonly string[], caller: string, calls: CallsOfWork, project: ProjectRef | undefined, needed: boolean,
        onTruncated: () => void | Promise<void> = this.#onTruncated, onUnread?: (why: Unread) => void): Promise<Array<readonly number[] | null>> {
        const cut = texts.map((text) => cutToBytes(text, EMBEDDING_INPUT_BYTES));
        const vectors: Array<readonly number[] | null> = texts.map(() => null);
        const { signal, closed } = calls;
        await Promise.all(batchesOf(cut).map(async (batch) => {
            const input = batch.map((index) => cut[index]!);
            const read = await this.#requesting(async () => {
                if (closed.aborted) throw closed.reason;
                try {
                    const sent = calls.made(() => this.#transport.embeddings({ model: this.#embeddingModelName, input, dimensions: EMBEDDING_DIMENSIONS }, {
                        caller, purpose: 'embedding', project: project ?? null, signal, closed,
                    }));
                    return readVectors((await untilAborted(sent, signal)).vectors, input.length);
                } catch (error) {
                    // Told in its slot, before the slot goes to the next request queued: none of a work its failure closed starts.
                    if (error instanceof ModelCallFailure) {
                        if (onUnread !== undefined) tell(() => onUnread(error));
                        if (needed || !calls.absorbs(error)) calls.fail(error);
                    }
                    throw error;
                }
            }, closed).catch(() => input.map(() => null));
            batch.forEach((index, at) => { vectors[index] = read[at] ?? null; });
        }));
        cut.forEach((text, index) => {
            if (vectors[index] !== null && text.length < texts[index]!.length) tell(onTruncated);
        });
        return vectors;
    }
}
