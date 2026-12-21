// Embeddings of every outcome through the embedder -- a query's, as a question's vector is made, and a document's texts', as a
// stage asks for them --, run in a process of its own by services/core/src/model/quietCalls.test.ts, which asserts that nothing
// reaches that process's stdout or stderr but the lines it writes last, as it does for the model port's calls
// (services/core/src/model/testing/quietCalls.ts). They write nothing when every embedding ends as it should; one that ends
// otherwise throws, and the throw is the output that test sees. The embeddings meet the suites' double of the seam. Time is
// node:test's fake, set by runQuietEmbeddings and never as this file loads, and every timer armed up to 200 virtual seconds after
// the last embedding is fired before the process ends: the longest these embeddings arm is the double's stand-in for the client's
// attempts, 30 seconds each.

import { mock } from 'node:test';
import { ModelCallRefused, ModelCallRetryable } from '../../../../../packages/model-client/src/index.ts';
import { EMBEDDING_DIMENSIONS } from '../../schema/columns.ts';
import { EMBEDDING_BATCH_TEXTS, FactEmbedder, TextEmbeddingFailed, type FactEmbedderOptions } from '../factEmbedder.ts';
import type { EmbeddingTransport } from '../transport.ts';
import { embeddingDouble } from './transport.ts';

type Ending = { value?: unknown; error?: unknown };
const isVector = (value: unknown) => Array.isArray(value) && value.length === EMBEDDING_DIMENSIONS;
const vector = (ending: Ending) => isVector(ending.value);
const vectors = (ending: Ending) => Array.isArray(ending.value) && ending.value.every(isVector);
const none = (ending: Ending) => ending.value === null && ending.error === undefined;
const refused = (ending: Ending) => ending.error instanceof ModelCallRefused;
/** A document's texts rejected with the retry the client handed back, for the job's queue to try again. */
const retried = (ending: Ending) => ending.error instanceof ModelCallRetryable;
/** A document's texts rejected for a vector missing with no failure of the client's: the stage fails, and its queue tries it again. */
const failed = (ending: Ending) => ending.error instanceof TextEmbeddingFailed;
const zeros = new Array(EMBEDDING_DIMENSIONS).fill(0);
const valid = Array.from({ length: EMBEDDING_DIMENSIONS }, (_, i) => (i === 0 ? 1 : 0.5));
const typed = Float32Array.from(valid);
/** A query past what one input holds, so that the text embedded is cut. */
const LONG_QUERY = `executive officer ${'and more '.repeat(1_000)}`;

type Embed = (embedder: FactEmbedder) => Promise<unknown>;
/** A query's vector, as a question's is made: its text, as it is. */
const one = (embedder: FactEmbedder, text: string, projectId = 'prj_a') => embedder.embedQuery(text, projectId);
const query: Embed = (embedder) => one(embedder, 'Role: CTO');
const longQuery: Embed = (embedder) => one(embedder, LONG_QUERY);
/** A document's texts' vectors, as a stage asks for them. */
const many = (embedder: FactEmbedder, texts: readonly string[]) => embedder.embedTexts(texts, 'prj_a', 'PassageEmbedding');
const passage: Embed = (embedder) => many(embedder, ['Met [PERSON_0123456789abcdef] about the NDA.']);
type Observers = Pick<FactEmbedderOptions, 'onTruncated'>;
const build = (transport: EmbeddingTransport, observers: Observers = {}) =>
    new FactEmbedder({ transport, embeddingModelName: 'text-embedding-3-large', onTruncated: observers.onTruncated ?? (() => {}) });
/** One embedding on an embedder of its own, ending as `endsWell` says. */
const once = (transport: EmbeddingTransport, embed: Embed, endsWell: (ending: Ending) => boolean, observers?: Observers) =>
    async () => endsWell(await settle(embed(build(transport, observers))));
const smile = String.fromCodePoint(0x1F600);

/** Each run: what it is, how many embeddings it makes, and the run, which resolves true when every one ended as it should. */
const runs = (): Array<[string, number, () => Promise<boolean>]> => [
    ['a query', 1, once(embeddingDouble(), query, vector)],
    ['a query, a failed request', 1, once(embeddingDouble([{ fail: '503' }]), query, none)],
    ['a query, no vectors', 1, once(embeddingDouble([{ vectors: null }]), query, none)],
    ['a query, two valid vectors for one text', 1, once(embeddingDouble([{ vectors: [valid, valid] }]), query, none)],
    ['a query, a vector the index cannot compare', 1, once(embeddingDouble([{ vectors: [zeros] }]), query, none)],
    ['a query, the client\'s attempts spent on a hang', 1, once(embeddingDouble([{ hang: 'until-aborted' }]), query, none)],
    ['a query, its text cut', 1, once(embeddingDouble(), longQuery, vector)],
    ['a query, cut, an observer that throws', 1, once(embeddingDouble(), longQuery, vector, { onTruncated: () => { throw new Error('the log is down'); } })],
    ['a query, cut, an observer that rejects', 1, once(embeddingDouble(), longQuery, vector, { onTruncated: async () => { throw new Error('the log is down'); } })],
    ['a query, a refusal that lasts', 1, once(embeddingDouble([{ refuse: '400' }]), query, none)],
    ['a query, a throw before any promise', 1, once({ embeddings() { throw new Error('thrown at once'); } }, query, none)],
    ['a query, a vector of nothing', 1, once(embeddingDouble([{ vectors: [null] }]), query, none)],
    ['a query, typed values', 1, once(embeddingDouble([{ vectors: [typed] }]), query, none)],
    ['a query, cut, no observer', 1, async () => vector(await settle(
        longQuery(new FactEmbedder({ transport: embeddingDouble(), embeddingModelName: 'text-embedding-3-large' }))))],
    ['a space refused, then a query', 1, async () => {
        for (const embeddingModelName of ['text-embedding-3-small', 'embedding-x', 'openai/text-embedding-3-small']) {
            try {
                new FactEmbedder({ transport: embeddingDouble(), embeddingModelName });
                return false;
            } catch (error) {
                if (!(error instanceof TypeError)) return false;
            }
        }
        return vector(await settle(query(build(embeddingDouble()))));
    }],
    ['a document\'s three texts, one request', 1, async () => {
        const seam = embeddingDouble();
        const texts = await settle(many(build(seam), ['Role: CTO', 'Role: CFO', 'Role: COO']));
        return vectors(texts) && (texts.value as unknown[]).length === 3 && seam.requests.length === 1;
    }],
    ['a document\'s texts past one request\'s, two requests', 1, async () => {
        const seam = embeddingDouble();
        const texts = await settle(many(build(seam), Array.from({ length: EMBEDDING_BATCH_TEXTS + 2 }, (_, i) => `passage number ${i}`)));
        return vectors(texts) && seam.requests.length === 2;
    }],
    ['a document\'s text', 1, once(embeddingDouble(), passage, vectors)],
    ['a document\'s text, a failed request', 1, once(embeddingDouble([{ fail: '503' }]), passage, retried)],
    ['a document\'s text, the client\'s attempts spent on a hang', 1, once(embeddingDouble([{ hang: 'until-aborted' }]), passage, retried)],
    ['a document\'s text, a refusal that lasts', 1, once(embeddingDouble([{ refuse: '400' }]), passage, refused)],
    ['a document\'s text, no vectors', 1, once(embeddingDouble([{ vectors: null }]), passage, failed)],
    ['a document\'s text, a throw before any promise', 1, once({ embeddings() { throw new Error('thrown at once'); } }, passage, failed)],
    ['a document\'s text that fills the cut', 1, once(embeddingDouble(), (e) => many(e, ['c'.repeat(9_000)]), vectors)],
    ['a document\'s text, a cut before half a pair', 1, once(embeddingDouble(), (e) => many(e, [`${'a'.repeat(8_190)}${smile} tail`]), vectors)],
    ['a document\'s text, a cut before a tag cut open', 1,
        once(embeddingDouble(), (e) => many(e, [`${'a'.repeat(8_180)}[PERSON_0123456789abcdef] tail`]), vectors)],
    ['a document\'s text, cut, an observer that throws', 1,
        once(embeddingDouble(), (e) => many(e, ['c'.repeat(9_000)]), vectors, { onTruncated: () => { throw new Error('the log is down'); } })],
];

/** How many embeddings runQuietEmbeddings makes: the sum of what each run says. */
export const QUIET_EMBEDDINGS = runs().reduce((sum, [, count]) => sum + count, 0);

const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

async function settle(promise: Promise<unknown>): Promise<Ending> {
    let ending: Ending | undefined;
    promise.then((value) => { ending = { value }; }, (error) => { ending = { error }; });
    for (let step = 0; !ending; step++) {
        if (step > 20_000) throw new Error('an embedding did not settle in 2,000 virtual seconds');
        await turn();
        if (!ending) mock.timers.tick(100);
    }
    return ending;
}

/**
 * Every run, in the process that invokes this, which keeps the fake clock: only one of its own. The clock is reset
 * first, so this runs after runQuietCalls in the same process as well as on its own. Resolves with the name of each
 * run, in order, once every embedding has ended as it should, or throws.
 */
export async function runQuietEmbeddings(): Promise<string[]> {
    mock.timers.reset();
    mock.timers.enable({ apis: ['setTimeout'] });
    const ran: string[] = [];
    for (const [what, , run] of runs()) {
        if (!(await run())) throw new Error(`${what}: an embedding ended otherwise`);
        ran.push(what);
    }
    mock.timers.tick(200_000);
    for (let i = 0; i < 5; i++) await turn();
    return ran;
}
