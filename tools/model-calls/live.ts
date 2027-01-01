// The live suite: the model calls against the address the settings give -- OpenAI's, or a gateway's in front of it --, run by
// `./tools/models live` alone, never by the CI, whose calls go to the doubles. It costs money, so a run has a cap of requests,
// LIVE_REQUEST_CAP: a logical call makes up to the settings' attempts, so every request goes through a fetch of the suite's that
// counts it and refuses one past the cap before it goes out, and no call starts once the cap is spent. ONLY INVENTED TEXTS, masked as
// the masker writes them (packages/gbtag/src/grammar.ts): each of the ingest's purposes once, read as the core reads it, on the
// product's own prompts, the brief's and the schema step's held to their schemas; the embeddings at the columns' width; the errors
// reachable without harm; and S3's measure (tools/model-calls/s3.ts). THE RECORD of every call, one JSON line each to
// `--record <path>`, and the stdout's lines hold its step, surface, purpose, model, end, requests, tokens and milliseconds, never
// content -- no prompt, answer, header or key; a line that holds a run of the key, or a sum or a cost made of counts kept alone, is
// withheld (withheld.ts).

import { appendFileSync } from 'node:fs';
import { ModelCallFailure, ModelClient, type CallOptions, type ChatAnswer, type ChatRequest, type EmbeddingsAnswer, type EmbeddingsRequest, type ModelSettings, type Usage, type AnswerSchema, JsonCompletion, lineupOf, requestsOf, type ChatCallOptions, type ChatTransport } from '../../packages/model-client/src/index.ts';
import { BASE_VOCABULARY } from '../../services/core/src/catalog/typeContract.ts';
import { BRIEF_SCHEMA, BRIEF_SOURCE_CHARS, briefPrompt, documentText } from '../../services/core/src/ingest/document/brief.ts';
import { recordsPrompt } from '../../services/core/src/ingest/document/records.ts';
import { SCHEMA_HEAD_CHARS, schemaAnswerSchema, schemaPrompt } from '../../services/core/src/ingest/document/schemaStep.ts';
import type { SourcePassage } from '../../services/core/src/ingest/document/types.ts';
import { vectorFault } from '../../services/core/src/ingest/contract.ts';
import { EMBEDDING_DIMENSIONS } from '../../services/core/src/schema/columns.ts';
import { measureS3 } from './s3.ts';
import { WITHHELD, heldToTheKey } from './withheld.ts';

/**
 * The most requests one run sends, every attempt of every call counted: the steps below send nineteen when each call is
 * answered at its first attempt, S3's twelve among them, and the rest is room for the retries the settings' attempts allow,
 * and for none past it.
 */
export const LIVE_REQUEST_CAP = 40;

/** A project a gateway in front of the model would map to a tenant: invented, as every text here. */
const PROJECT = { id: 'prj_live0suite0invented', incarnation: '7d3c1e9a-2b4f-4a6c-8e0d-1f3a5c7e9b2d' };

/** The invented masked texts: two people, an organisation, a place, amounts and an address, as the masker writes them. */
export const TEXTS = Object.freeze({
    note: 'On 2026-03-02 [PERSON_3f1a9c2e7b4d6a05] met [PERSON_9e8d7c6b5a493827] at [ORGANIZATION_8c2e4a6b0d1f3e57] in [LOCATION_1a2b3c4d5e6f7a8b]. '
        + 'They agreed that [PERSON_9e8d7c6b5a493827] becomes the new finance lead from April, and that the audit fee of '
        + '[AMOUNT_5b7d9f1a3c5e7a90_1] is paid before [AMOUNT_5b7d9f1a3c5e7a90_2] is invoiced to [ADDRESS_5b7d9f1a3c5e7a90_3].',
    query: 'Who leads finance at [ORGANIZATION_8c2e4a6b0d1f3e57] now?',
    fact: 'Role: finance lead at [ORGANIZATION_8c2e4a6b0d1f3e57] from April 2026',
});

/** The invented note as a document's one passage, as a first stage stores it (services/core/src/ingest/document/types.ts). */
const NOTE_PASSAGE: SourcePassage = {
    ordinal: 1, page: 1, text: TEXTS.note, isTable: false, tier3Ns: '5b7d9f1a3c5e7a90', tags: [], erasureKeys: [], pieceKeys: [], lines: [],
};

/** The records' prompt of a section of one passage, `text`, under the base vocabulary, as a third stage writes it (records.ts): the extraction's. */
const recordsOf = (text: string) => recordsPrompt([{ ...NOTE_PASSAGE, text }], null, BASE_VOCABULARY).prompt;

/** The brief's prompt of the note as a document of one passage, as a second stage writes it (brief.ts): the purpose `brief`'s. */
const briefOfNote = () => {
    const { text, cut } = documentText([NOTE_PASSAGE], BRIEF_SOURCE_CHARS);
    return briefPrompt(text, cut);
};

/** The schema step's prompt of the note under the base vocabulary, no brief, as a third stage writes it (schemaStep.ts): the purpose `schema`'s. */
const schemaOfNote = () => schemaPrompt(BASE_VOCABULARY, null, documentText([NOTE_PASSAGE], SCHEMA_HEAD_CHARS).text);

/** A request past the run's cap, refused before it goes out; a call met past it, refused before it starts. */
export class LiveCapSpent extends Error {
    constructor(cap: number) {
        super(`the live suite's cap of ${cap} requests is spent`);
        this.name = 'LiveCapSpent';
    }
}

/** One line of the record: no content, ever. */
export type LiveRecord = {
    readonly n: number;
    readonly step: string;
    readonly surface: 'chat' | 'embeddings';
    readonly purpose: string;
    readonly model: string;
    readonly ended: string;
    /** The requests the call sent, its every attempt's. */
    readonly requests: number;
    readonly status: number | null;
    readonly code: string | null;
    readonly param: string | null;
    readonly usage: Usage | null;
    readonly ms: number;
};

/**
 * The client, counted and recorded. Every request goes through the fetch below, which counts it and refuses one past the cap before
 * it goes out, for an attempt inside a call is paid as a call's first is. The refusal ends the call in flight at once, through a signal
 * each call gets beside its own, so the client makes no further attempt; a call met once the cap is spent is refused before it starts.
 */
class RecordedClient implements ChatTransport {
    readonly records: LiveRecord[] = [];
    readonly #client: ModelClient;
    readonly #record: (line: LiveRecord) => void;
    readonly #cap: number;
    /** Aborted with a LiveCapSpent when a request is refused: every call is given it, and ends with it. */
    readonly #spent = new AbortController();
    #requests = 0;
    #step = '';
    constructor(settings: ModelSettings, record: (line: LiveRecord) => void, cap: number) {
        this.#client = new ModelClient({ settings, fetch: (input, init) => this.#fetch(input, init) });
        this.#record = record;
        this.#cap = cap;
    }
    /** The requests sent so far. */
    get requests(): number {
        return this.#requests;
    }
    step(name: string): void {
        this.#step = name;
    }
    #fetch(input: URL, init: RequestInit): Promise<Response> {
        if (this.#requests >= this.#cap) {
            const spent = new LiveCapSpent(this.#cap);
            this.#spent.abort(spent);
            return Promise.reject(spent);
        }
        this.#requests += 1;
        return fetch(input, init);
    }
    /** A call's options with the cap's signal beside its own: either ends it. */
    #within<O extends { readonly signal?: AbortSignal }>(options: O): O {
        return { ...options, signal: options.signal === undefined ? this.#spent.signal : AbortSignal.any([options.signal, this.#spent.signal]) };
    }
    async #counted<T extends { readonly usage: Usage }>(surface: LiveRecord['surface'], purpose: string, model: string, call: () => Promise<T>): Promise<T> {
        if (this.#requests >= this.#cap) throw new LiveCapSpent(this.#cap);
        const started = performance.now();
        const before = this.#requests;
        const done = (ended: string, failure: ModelCallFailure | null, usage: Usage | null) => {
            const line: LiveRecord = {
                n: this.records.length + 1, step: this.#step, surface, purpose, model, ended, requests: this.#requests - before,
                status: failure?.status ?? null, code: failure?.code ?? null, param: failure?.param ?? null, usage,
                ms: Math.round(performance.now() - started),
            };
            this.records.push(line);
            this.#record(line);
        };
        try {
            const answer = await call();
            done('answered', null, answer.usage);
            return answer;
        } catch (error) {
            done(error instanceof ModelCallFailure ? error.outcome : error instanceof Error ? error.name : 'thrown', error instanceof ModelCallFailure ? error : null, null);
            throw error;
        }
    }
    chat(request: ChatRequest, options: ChatCallOptions | CallOptions): Promise<ChatAnswer> {
        return this.#counted('chat', options.purpose, request.model, () => this.#client.chat(request, this.#within(options)));
    }
    embeddings(request: EmbeddingsRequest, options: CallOptions): Promise<EmbeddingsAnswer> {
        return this.#counted('embeddings', options.purpose, request.model, () => this.#client.embeddings(request, this.#within(options)));
    }
}

/** The shape of a JSON answer, as the run reports it: its type and its keys, never a value. */
function shapeOf(value: unknown): string {
    if (Array.isArray(value)) return `an array of ${value.length}`;
    if (value !== null && typeof value === 'object') return `an object of ${Object.keys(value).length} key(s)`;
    return typeof value;
}

/** One step of the run: its key for `--only`, the name its line carries, and the refusal it expects, if one. */
type Step = {
    readonly key: string;
    readonly name: string;
    readonly run: () => Promise<string>;
    readonly expects?: (error: unknown) => boolean;
};

/** Runs one step, writing how it ended; a failure the step expects is its success. */
async function runStep(write: (text: string) => void, client: RecordedClient, one: Step): Promise<boolean> {
    client.step(one.name);
    try {
        const said = await one.run();
        if (one.expects !== undefined) {
            write(`${one.name}: answered, where a refusal was expected (${said})\n`);
            return false;
        }
        write(`${one.name}: ${said}\n`);
        return true;
    } catch (error) {
        const what = error instanceof ModelCallFailure
            ? [error.name, error.status, error.code, error.param === null ? null : `on ${error.param}`].filter((part) => part !== null).join(' ')
            : error instanceof Error ? error.name : String(error);
        if (one.expects !== undefined && one.expects(error)) {
            write(`${one.name}: ${what}, as expected\n`);
            return true;
        }
        write(`${one.name}: ${what}\n`);
        return false;
    }
}

/**
 * The live suite: every step against the address `settings` give, each call recorded. `--record <path>` appends each record there as
 * a JSON line; `--only <key,...>` runs those steps alone, so one surface is checked again without paying for the rest. Exits 0 when
 * every step run ended as it should, 64 on a step it does not know; `cap` is LIVE_REQUEST_CAP but in the suite's own lessons of it.
 */
export async function runLive(settings: ModelSettings, args: readonly string[], given: (text: string) => void, cap = LIVE_REQUEST_CAP): Promise<number> {
    // Every line the suite writes, and every line of its record, holds no run of the key, a sum's or a cost's among them.
    const write = heldToTheKey(settings.apiKey, given);
    const at = args.indexOf('--record');
    const recordTo = at >= 0 ? args[at + 1] : undefined;
    const client = new RecordedClient(settings, (line) => {
        const text = JSON.stringify(line);
        if (recordTo !== undefined) appendFileSync(recordTo, `${settings.apiKey.appearsIn(text) ? JSON.stringify({ n: line.n, withheld: WITHHELD }) : text}\n`);
    }, cap);
    const model = new JsonCompletion(client, lineupOf(settings), requestsOf(settings));
    const json = (purpose: 'extraction' | 'brief' | 'schema', prompt: string, extra: { readonly schema?: AnswerSchema; readonly cacheBreaks?: readonly number[] } = {}) =>
        model.completeJson({ caller: `Live_${purpose}`, purpose, prompt, model: null, temperature: null, timeoutMs: null, project: PROJECT,
            ...(extra.schema === undefined ? {} : { schema: extra.schema }), ...(extra.cacheBreaks === undefined ? {} : { cacheBreaks: extra.cacheBreaks }) });

    const steps: readonly Step[] = [
        // The key works: the first call of the run, the records' purpose's, on the model the settings give it.
        { key: 'extraction', name: 'extraction', run: async () => shapeOf(await json('extraction', recordsOf(TEXTS.note))) },
        // The ingest by document's two calls of its own, each on its stage's prompt and strict schema, the schema step's with its break.
        { key: 'brief', name: 'brief', run: async () => shapeOf(await json('brief', briefOfNote(), { schema: BRIEF_SCHEMA })) },
        {
            key: 'schema', name: 'schema',
            run: async () => {
                const { prompt, breaks } = schemaOfNote();
                return shapeOf(await json('schema', prompt, { schema: schemaAnswerSchema(BASE_VOCABULARY.map((t) => t.typeName)), cacheBreaks: breaks }));
            },
        },
        {
            key: 'embeddings', name: 'embeddings', run: async () => {
                const answer = await client.embeddings({ model: settings.embedding.model, input: [TEXTS.note, TEXTS.query, TEXTS.fact], dimensions: settings.embedding.dimensions },
                    { purpose: 'embedding', project: PROJECT });
                const faults = (answer.vectors ?? [null, null, null]).map((vector) => (Array.isArray(vector) ? vectorFault(vector, EMBEDDING_DIMENSIONS) : 'no vector'));
                if (faults.some((fault) => fault !== null)) throw new Error(`a vector refused: ${faults.join(', ')}`);
                return `three vectors of ${EMBEDDING_DIMENSIONS} dimensions`;
            },
        },
        // The errors reachable without harm.
        {
            key: 'missing-model', name: 'a model that does not exist', run: async () => shapeOf(await model.completeJson({
                caller: 'Live_missing', purpose: 'extraction', prompt: recordsOf(TEXTS.fact), model: 'gpt-model-that-does-not-exist', temperature: null, timeoutMs: null, project: PROJECT,
            })), expects: (error) => error instanceof Error && error.name === 'NamedModelNotServed',
        },
        {
            key: 'too-large', name: 'an input too large', run: async () => {
                await client.embeddings({ model: settings.embedding.model, input: [`${TEXTS.fact} `.repeat(4_000)], dimensions: settings.embedding.dimensions }, { purpose: 'embedding', project: PROJECT });
                return 'answered';
            }, expects: (error) => error instanceof ModelCallFailure && error.outcome === 'refused',
        },
        {
            key: 'deadline', name: 'a deadline that aborts', run: async () => {
                const deadline = new AbortController();
                const timer = setTimeout(() => deadline.abort(new Error('the deadline passed')), 50);
                try {
                    return shapeOf(await model.completeJson({
                        caller: 'Live_deadline', purpose: 'extraction', prompt: recordsOf(`${TEXTS.note} The audit closes on 2026-12-31.`), model: null, temperature: null,
                        timeoutMs: null, project: PROJECT, signal: deadline.signal,
                    }));
                } finally {
                    clearTimeout(timer);
                }
            }, expects: (error) => error instanceof Error && error.message === 'the deadline passed',
        },
        // S3: what the namespace of every Tier 3 tag costs in tokens.
        { key: 's3', name: 's3', run: () => measureS3(client, settings, PROJECT) },
    ];

    const only = args.indexOf('--only');
    const keys = only >= 0 ? (args[only + 1] ?? '').split(',') : steps.map((one) => one.key);
    const unknown = keys.filter((key) => !steps.some((one) => one.key === key));
    if (unknown.length > 0) {
        write(`unknown step(s): ${unknown.join(', ')}; the steps: ${steps.map((one) => one.key).join(', ')}\n`);
        return 64;
    }
    const results: boolean[] = [];
    for (const one of steps.filter((each) => keys.includes(each.key))) results.push(await runStep(write, client, one));

    const totals = client.records.reduce((sum, line) => ({
        input: sum.input + (line.usage?.input ?? 0), cachedInput: sum.cachedInput + (line.usage?.cachedInput ?? 0),
        cacheWriteInput: sum.cacheWriteInput + (line.usage?.cacheWriteInput ?? 0), output: sum.output + (line.usage?.output ?? 0),
        reasoning: sum.reasoning + (line.usage?.reasoning ?? 0),
    }), { input: 0, cachedInput: 0, cacheWriteInput: 0, output: 0, reasoning: 0 });
    write(`calls: ${client.records.length}; requests: ${client.requests} of ${cap}; tokens: ${JSON.stringify(totals)}\n`);
    return results.every(Boolean) ? 0 : 1;
}
