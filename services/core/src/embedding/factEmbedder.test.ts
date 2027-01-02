// The embedder (services/core/src/embedding/factEmbedder.ts): a query's vector and a document's texts' vectors, a stage's, each
// text embedded as it is -- driven through a double of the embedding seam whose own answer is honest
// (services/core/src/embedding/testing/transport.ts), so that every answer the embedder must refuse is one a test scripts. The
// client's own reading of an answer -- by index, the model never swapped -- is its own suite's (packages/model-client/src/client.test.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HALF_LARGEST, HALF_SMALLEST } from '../ingest/contract.ts';
import {
    ModelCallDeferred, ModelCallMisconfigured, ModelCallRefused, ModelCallRetryable, ModelCallStopped, type ProjectRef,
} from '../../../../packages/model-client/src/index.ts';
import { WorkCalls } from '../model/workCalls.ts';
import { EMBEDDING_DIMENSIONS } from '../schema/columns.ts';
import {
    EMBEDDING_BATCH_BYTES, EMBEDDING_BATCH_TEXTS, EMBEDDING_CONCURRENCY, EMBEDDING_INPUT_BYTES, FactEmbedder, TextEmbeddingFailed, batchesOf, cutAt,
    cutToBytes, limiter, readVectors,
} from './factEmbedder.ts';
import { EMBEDDING_SPACE_STAMP } from './space.ts';
import { embeddingDouble, vectorOf, type EmbeddingOutcome } from './testing/transport.ts';
import { processMs, spentSince } from '../testing/cost.ts';
import type { EmbeddingTransport } from './transport.ts';

const v = (text: string) => vectorOf(text, EMBEDDING_DIMENSIONS);
/** A query's vector, as a question's is made: its text, as it is. */
const embedOne = (embedder: FactEmbedder, text: string, projectId: string, options?: { readonly signal?: AbortSignal; readonly project?: ProjectRef }) =>
    embedder.embedQuery(text, projectId, options);
/** A document's texts' vectors, as a stage asks for them. */
const embedTexts = (embedder: FactEmbedder, texts: readonly string[], options?: { readonly calls?: WorkCalls; readonly signal?: AbortSignal }) =>
    embedder.embedTexts(texts, 'prj_a', 'PassageEmbedding', options);
/** The answer of a seam that embeds every text it is sent, as the double does: each text's own vector, in order. */
const answerOf = (input: readonly string[]) => ({ vectors: input.map(v), usage: { input: input.length, cachedInput: 0, cacheWriteInput: 0, output: 0, reasoning: 0, model: null, tier: null } });
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

/** Releases every waiting gate, turn after turn, until `done` says the work they hold has ended. */
async function drain(gates: Array<() => void>, done: () => boolean) {
    for (let turn = 0; turn < 1_000 && !done(); turn++) {
        while (gates.length > 0) gates.shift()?.();
        await flush();
    }
}

function over<T extends EmbeddingTransport = ReturnType<typeof embeddingDouble>>(transport: T = embeddingDouble() as unknown as T, onTruncated?: () => void) {
    return { embedder: new FactEmbedder({ transport, embeddingModelName: 'text-embedding-3-large', onTruncated }), transport };
}


function watch<T>(promise: Promise<T>) {
    const state: { settled: boolean; value?: T; error?: unknown } = { settled: false };
    promise.then((value) => Object.assign(state, { settled: true, value }), (error) => Object.assign(state, { settled: true, error }));
    return state;
}

/**
 * The bound of a test that makes the embedder wait -- for a slot, for a signal, for a gate the test lets go -- and then awaits what
 * it gives: a wait with no end fails the test there, where Node 24's runner keeps a process alive while a test is pending.
 */
const WAITS = { timeout: 20_000 };

test('the embedder\'s numbers: 8,192 bytes for one input; twenty requests at once, 128 texts and 200,000 bytes a request', () => {
    assert.equal(EMBEDDING_INPUT_BYTES, 8_192);
    assert.deepEqual([EMBEDDING_CONCURRENCY, EMBEDDING_BATCH_TEXTS, EMBEDDING_BATCH_BYTES], [20, 128, 200_000]);
});

test('every vector given has 1536 finite components, one at least that half precision keeps and none past what it holds; any other answer gives none', async () => {
    const unit = v('x');
    const holed = [...unit];
    delete holed[5];
    const answers: Array<[string, EmbeddingOutcome]> = [
        ['no vectors', { vectors: null }], ['no vector for the text', { vectors: [] }], ['two for the one text', { vectors: [unit, unit] }],
        ['a vector of nothing', { vectors: [null] }], ['values that are not a list', { vectors: ['1,2,3'] }], ['typed values', { vectors: [Float32Array.from(unit)] }],
        ['1535 components', { vectors: [unit.slice(1)] }], ['1537 components', { vectors: [[...unit, 0.5]] }],
        ['a NaN', { vectors: [unit.map((x, i) => (i === 9 ? Number.NaN : x))] }],
        ['an infinity', { vectors: [unit.map((x, i) => (i === 9 ? Infinity : x))] }],
        ['a string', { vectors: [unit.map((x, i) => (i === 9 ? '0.5' : x))] }],
        ['a null', { vectors: [unit.map((x, i) => (i === 9 ? null : x))] }],
        ['a hole', { vectors: [holed] }],
        ['every component zero', { vectors: [new Array(EMBEDDING_DIMENSIONS).fill(0)] }],
        ['every component -0', { vectors: [new Array(EMBEDDING_DIMENSIONS).fill(-0)] }],
        ['zero in half precision', { vectors: [unit.map(() => 1e-9)] }],
        ['a component past half precision', { vectors: [unit.map((x, i) => (i === 0 ? 70_000 : x))] }],
    ];
    for (const [what, outcome] of answers) {
        const { embedder } = over(embeddingDouble([outcome]));
        assert.equal(await embedOne(embedder, 'abcd', 'prj_a'), null, what);
    }
    const lowest = new Array(EMBEDDING_DIMENSIONS).fill(0);
    lowest[7] = HALF_SMALLEST;
    const highest = unit.map((x, i) => (i === 3 ? -HALF_LARGEST : x));
    for (const values of [lowest, highest]) {
        const { embedder } = over(embeddingDouble([{ vectors: [values] }]));
        assert.deepEqual(await embedOne(embedder, 'abcd', 'prj_a'), values, 'at the bounds, given');
    }
    const answered = [...unit];
    const { embedder } = over(embeddingDouble([{ vectors: [answered] }]));
    const given = await embedOne(embedder, 'abcd', 'prj_a');
    answered.fill(0);
    assert.ok(Object.isFrozen(given), 'frozen');
    assert.deepEqual(given, unit, 'a copy: what the seam does with its own array afterwards is not the vector');
    // The reading itself: N vectors in the texts' order, none for any when the count is not the texts', one bad costing only its own.
    const texts = ['first', 'second', 'third'];
    assert.deepEqual(readVectors(texts.map(v), 3), texts.map(v), 'in order');
    assert.deepEqual(readVectors(texts.map(v).slice(0, 2), 3), [null, null, null], 'one short');
    assert.deepEqual(readVectors(null, 2), [null, null], 'none');
    assert.deepEqual(readVectors([v('first'), [1, 2], v('third')], 3), [v('first'), null, v('third')], 'a vector of another width costs only its own text');
});

test('a document\'s text the answer holds no vector for fails the stage\'s texts, whole, for its queue to try again: no row is written without its vector', async () => {
    // The stage's two texts go in one request; the answer holds no vector for the CFO's.
    const transport = embeddingDouble((r) => ({ vectors: r.texts.map((text) => (text.includes('CFO') ? null : v(text))) }));
    const { embedder } = over(transport);
    await assert.rejects(embedTexts(embedder, ['Role: CTO', 'Role: CFO']), TextEmbeddingFailed);
    assert.equal(transport.requests.length, 1, 'one request for the two texts');
    // So does every answer the index cannot compare (above): none of them is a vector the stage may write.
    for (const outcome of [{ vectors: null }, { vectors: [] }, { vectors: [new Array(EMBEDDING_DIMENSIONS).fill(0)] }] as const) {
        await assert.rejects(embedTexts(over(embeddingDouble([outcome])).embedder, ['Role: CTO']), TextEmbeddingFailed, JSON.stringify(outcome).slice(0, 40));
    }
});

test('a request that did not answer rejects a document\'s texts with the failure the client handed back, whatever its outcome, for its queue to act on; a throw that is no outcome fails them; a query\'s request ends its search only for a failure that binds it, and gives no vector for any other', async () => {
    // @lesson -- a lasting refusal read as a vector missing: the queue tries the family again, three times, each refused the same.
    // @lesson -- a retry read as a vector missing: the wait a 429 said, past what the client waits inside one call, never
    // reaches the queue, which tries the job again after a second; and a quota, a stop and a configuration refusal can be read
    // so too, a quota counting an attempt.
    const handed: Array<[string, EmbeddingOutcome, (error: unknown) => boolean]> = [
        ['a failure after the client\'s attempts', { fail: '503' }, (e) => e instanceof ModelCallRetryable && e.status === 503 && e.retryAfterMs === null],
        ['a rate limit whose wait the client handed back', { limited: 120_000 }, (e) => e instanceof ModelCallRetryable && e.retryAfterMs === 120_000],
        ['a quota, its wait said', { defer: 30_000 }, (e) => e instanceof ModelCallDeferred && e.retryAfterMs === 30_000],
        ['a quota that said no wait', { defer: null }, (e) => e instanceof ModelCallDeferred && e.retryAfterMs === null],
        ['a refusal that lasts', { refuse: '400' }, (e) => e instanceof ModelCallRefused],
        ['the tenant being erased', { stop: '403' }, (e) => e instanceof ModelCallStopped && e.code === 'tenant_offboarded'],
        ['the credential refused', { misconfigured: '401' }, (e) => e instanceof ModelCallMisconfigured && e.code === 'invalid_api_key'],
    ];
    for (const [what, outcome, handedOn] of handed) {
        const { embedder } = over(embeddingDouble(() => outcome));
        await assert.rejects(embedTexts(embedder, ['abcd', 'efgh']), handedOn, what);
        // A query's request binds its search at a stop or a configuration alone (services/core/src/model/workCalls.ts,
        // WorkCalls.absorbs): any other failure is no vector.
        // @lesson -- a stop or a configuration read as no vector: the search goes on past a tenant being erased.
        if ('stop' in outcome || 'misconfigured' in outcome) await assert.rejects(embedder.embedQuery('abcd', 'prj_a'), handedOn, `${what}: a query's request ends its search`);
        else assert.equal(await embedder.embedQuery('abcd', 'prj_a'), null, `${what}: a query's vector, none`);
    }
    // As handed: the very failure the seam rejected with.
    const quota = new ModelCallDeferred({ status: 429, code: 'insufficient_quota', retryAfterMs: 45_000 });
    const quotaSeam: EmbeddingTransport = { async embeddings() { throw quota; } };
    await assert.rejects(embedTexts(over(quotaSeam).embedder, ['abcd']), (e: unknown) => e === quota);
    // Of a document's texts' requests, the most binding failure, whichever request ended first: a stop, then the credential refused,
    // then a refusal that lasts, then a quota, then a retry; of two of one kind, the longer wait.
    // @lesson -- the first in time kept: a retry that ends before another request's quota hides it, and the queue counts the
    // attempt it would defer.
    const texts = Array.from({ length: EMBEDDING_BATCH_TEXTS + 1 }, (_, i) => `n${i}`);
    const pairs: ReadonlyArray<readonly [string, EmbeddingOutcome, EmbeddingOutcome, (e: unknown) => boolean]> = [
        ['a retry and a quota', { limited: 120_000 }, { defer: 30_000 }, (e) => e instanceof ModelCallDeferred && e.retryAfterMs === 30_000],
        ['a quota and a stop', { defer: 30_000 }, { stop: '403' }, (e) => e instanceof ModelCallStopped],
        ['a lasting refusal and the credential refused', { refuse: '400' }, { misconfigured: '401' }, (e) => e instanceof ModelCallMisconfigured],
        ['a retry and a lasting refusal', { fail: '503' }, { refuse: '400' }, (e) => e instanceof ModelCallRefused],
        ['two quotas', { defer: 30_000 }, { defer: 90_000 }, (e) => e instanceof ModelCallDeferred && e.retryAfterMs === 90_000],
        ['two retries', { limited: 60_000 }, { limited: 120_000 }, (e) => e instanceof ModelCallRetryable && e.retryAfterMs === 120_000],
    ];
    for (const [what, one, other, binds] of pairs) {
        for (const [larger, smaller] of [[one, other], [other, one]] as const) {
            const twice = over(embeddingDouble((sent) => (sent.texts.length === EMBEDDING_BATCH_TEXTS ? larger : smaller)));
            await assert.rejects(embedTexts(twice.embedder, texts), binds, `${what}, ${larger === one ? 'in that order' : 'the other way'}`);
            assert.equal(twice.transport.requests.length, 2);
        }
    }
    // A throw that is no outcome of the client's hands nothing on: the text's vector is none, which fails the stage's texts, and a
    // query's vector is none.
    const throwing: EmbeddingTransport = { embeddings() { throw new Error('thrown at once'); } };
    await assert.rejects(embedTexts(over(throwing).embedder, ['abcd']), TextEmbeddingFailed);
    assert.equal(await embedOne(over(throwing).embedder, 'abcd', 'prj_a'), null);
});

test('a document\'s texts go in as few requests as the batches allow, as they are: three in one request, labelled by the stage\'s caller and its project; past 128 texts or 200,000 bytes, another', async () => {
    const { embedder, transport } = over();
    const texts = ['Role: CTO', 'Role: CFO', 'Role: COO'];
    const project = { id: 'prj_a', incarnation: '0f8e1c2a-5b6d-4e7f-8a9b-0c1d2e3f4a5b' };
    assert.deepEqual(await embedder.embedTexts(texts, 'prj_a', 'RecordEmbedding', { project }), texts.map(v));
    assert.deepEqual(transport.requests.map((r) => [r.caller, r.texts, r.project]), [['RecordEmbedding_prj_a', texts, project]], 'one request of the three');
    // 129 texts are two requests, 128 and 1.
    const many = Array.from({ length: EMBEDDING_BATCH_TEXTS + 1 }, (_, i) => `n${i}`);
    const counted = over();
    assert.deepEqual(await embedTexts(counted.embedder, many), many.map(v));
    assert.deepEqual(counted.transport.requests.map((r) => r.texts.length), [EMBEDDING_BATCH_TEXTS, 1]);
    // By size: a batch closes before a text that would take it past 200,000 bytes; a text is never split.
    assert.deepEqual(batchesOf(['x'.repeat(150_000), 'y'.repeat(60_000), 'z']), [[0], [1, 2]]);
    assert.deepEqual(batchesOf(['x'.repeat(250_000), 'y']), [[0], [1]], 'one text past the bound is a request of its own');
    assert.deepEqual(batchesOf([]), []);
    // @lesson -- a batch bounded in code units: three texts of 30,000 characters of three bytes each, up to 270,000 tokens in
    // one request, past what OpenAI takes, refused, and the family with it on every attempt.
    assert.deepEqual(batchesOf(Array.from({ length: 3 }, () => '漢'.repeat(30_000))), [[0, 1], [2]]);
});

test('at most twenty requests are in flight', WAITS, async () => {
    let inFlight = 0;
    let mostInFlight = 0;
    let releaseRequests = () => {};
    const requestGate = new Promise<void>((resolve) => { releaseRequests = resolve; });
    const transport: EmbeddingTransport = {
        async embeddings(request) {
            inFlight += 1;
            mostInFlight = Math.max(mostInFlight, inFlight);
            await requestGate;
            inFlight -= 1;
            return answerOf(request.input);
        },
    };
    const requesting = over(transport).embedder;
    const short = Array.from({ length: 45 }, (_, i) => embedOne(requesting, `n${i}`, 'prj_a'));
    await flush();
    assert.equal(mostInFlight, 20, 'forty-five texts asked at once, twenty requests in flight at the most');
    releaseRequests();
    assert.equal((await Promise.all(short)).filter(Boolean).length, 45);
});

/** Starts `count` arrivals after each of twelve microtask turns: between the turns of a freed slot's handoff, and after it. */
async function arriveDuringHandoff<T>(count: number, start: (n: number) => T): Promise<T[]> {
    const started: T[] = [];
    for (let turn = 0; turn < 12; turn++) {
        await Promise.resolve();
        for (let i = 0; i < count; i++) started.push(start(turn * count + i));
    }
    return started;
}

test('a freed slot passes to the next waiting, so no arrival makes twenty-one, during the handoff or after it', async () => {
    const requestGates: Array<() => void> = [];
    let inFlight = 0;
    let mostInFlight = 0;
    const transport: EmbeddingTransport = {
        async embeddings(request) {
            inFlight += 1;
            mostInFlight = Math.max(mostInFlight, inFlight);
            await new Promise<void>((resolve) => requestGates.push(resolve));
            inFlight -= 1;
            return answerOf(request.input);
        },
    };
    const requesting = over(transport).embedder;
    const first = Array.from({ length: 25 }, (_, i) => watch(embedOne(requesting, `n${i}`, 'prj_a')));
    await flush();
    requestGates.shift()?.();
    const after = await arriveDuringHandoff(1, (n) => watch(embedOne(requesting, `m${n}`, 'prj_a')));
    await flush();
    after.push(...Array.from({ length: 5 }, (_, i) => watch(embedOne(requesting, `k${i}`, 'prj_a'))));
    await flush();
    assert.equal(mostInFlight, 20, 'twenty requests in flight, never twenty-one: a slot freed, arrivals during its handoff and after it');
    while (requestGates.length > 0) requestGates.shift()?.();
    after.push(...await arriveDuringHandoff(20, (n) => watch(embedOne(requesting, `b${n}`, 'prj_a'))));
    await flush();
    assert.equal(mostInFlight, 20, 'twenty, every slot freed in one turn and twenty arrivals between each of the turns after it');
    await drain(requestGates, () => [...first, ...after].every((state) => state.settled));
    assert.ok([...first, ...after].every((state) => Array.isArray(state.value)), 'every one answered');
});

test('the tasks waiting for a slot run in the order they came, and the next is taken in the same time however many wait', WAITS, async () => {
    const run = limiter(1);
    const started: number[] = [];
    let release = () => {};
    const held = run(async () => { started.push(0); await new Promise<void>((resolve) => { release = resolve; }); });
    const queued = [1, 2, 3, 4].map((n) => run(async () => { started.push(n); }));
    await flush();
    assert.deepEqual(started, [0], 'one slot, held');
    release();
    await Promise.all([held, ...queued]);
    assert.deepEqual(started, [0, 1, 2, 3, 4], 'the first to wait is the first to run');
    // A task that rejects gives its slot back.
    await assert.rejects(run(async () => { throw new Error('503'); }), /503/);
    const next = watch(run(async () => 'ran'));
    await flush();
    assert.deepEqual(next, { settled: true, value: 'ran' }, 'the slot a rejected task held');
    // The next task is taken in the same time however many wait: on twenty slots, a task's share of the process's CPU time with
    // 200,000 at once is under four times its share with 20,000, read one after the other -- a ratio a queue that shifts an array,
    // moving every task left behind, goes past, where a bound on the time alone could not tell it from a linked one starved of CPU. Not
    // the wall clock's, which a load on one reading and not the other moves, nor the thread's own, which Linux updates only at the
    // scheduler's events (services/core/src/testing/cost.ts). Past the bound, each share is read again, twice at most: the least kept.
    const perTask = async (n: number) => {
        const wide = limiter(20);
        const begun = processMs();
        await Promise.all(Array.from({ length: n }, () => wide(async () => {})));
        return spentSince(begun) / n;
    };
    let few = await perTask(20_000);
    let many = await perTask(200_000);
    for (let round = 1; round < 3 && many >= 4 * few; round++) {
        few = Math.min(few, await perTask(20_000));
        many = Math.min(many, await perTask(200_000));
    }
    assert.ok(many < 4 * few, `${(many * 1_000).toFixed(2)} us of the process a task with 200,000 waiting, ${(few * 1_000).toFixed(2)} us with 20,000`);
});

test('a vector of a text cut to what one input holds is kept, and told to onTruncated; an observer that fails costs no vector', async () => {
    // The text runs past 8,000 code units, so the text sent is its cut.
    const long = `Role: CTO ${'and more '.repeat(1_000)}`;
    let told = 0;
    const { embedder, transport } = over(embeddingDouble(), () => { told += 1; });
    assert.ok(await embedOne(embedder, long, 'prj_a') !== null);
    assert.ok(Buffer.byteLength(transport.requests[0]!.texts[0]!) <= EMBEDDING_INPUT_BYTES, 'the text sent is the cut');
    assert.equal(told, 1, 'once, for the one cut');
    assert.ok(await embedOne(embedder, 'Role: CFO', 'prj_a') !== null);
    assert.equal(told, 1, 'a text that fits is not told');
    const failing = over(embeddingDouble(), () => { throw new Error('the log is down'); });
    assert.ok(await embedOne(failing.embedder, long, 'prj_a') !== null, 'an observer that throws costs no vector');
    const rejecting = over(embeddingDouble(), async () => { throw new Error('the metrics sink is down'); });
    assert.ok(await embedOne(rejecting.embedder, long, 'prj_a') !== null, 'nor one that rejects');
    // A vector the index cannot compare is refused like any other, and not told.
    let toldOfRefused = 0;
    const refused = over(embeddingDouble([{ vectors: [new Array(EMBEDDING_DIMENSIONS).fill(0)] }]), () => { toldOfRefused += 1; });
    assert.equal(await embedOne(refused.embedder, long, 'prj_a'), null);
    assert.equal(toldOfRefused, 0, 'a vector refused is not told, cut or not');
});

test('a query\'s vector of a cut text is told to its call\'s observer, the request\'s, and never to the embedder\'s; with none, to the embedder\'s', async () => {
    // One embedder serves every request of its process: what a query's call meets is told to that call's own observer, the request
    // that made it. Two calls at once, one cut: only its observer is told.
    const long = `what did I eat ${'and more '.repeat(1_000)}`;
    let embedderTold = 0;
    const { embedder: queries } = over(embeddingDouble(), () => { embedderTold += 1; });
    let first = 0;
    let second = 0;
    await Promise.all([queries.embedQuery(long, 'prj_a', { onTruncated: () => { first += 1; } }), queries.embedQuery('short', 'prj_a', { onTruncated: () => { second += 1; } })]);
    assert.deepEqual([first, second, embedderTold], [1, 0, 0]);
    const { embedder: unhanded } = over(embeddingDouble(), () => { embedderTold += 1; });
    await unhanded.embedQuery(long, 'prj_a');
    assert.equal(embedderTold, 1, 'a call handed no observer: the embedder\'s');
    const { embedder: failing } = over(embeddingDouble());
    assert.ok(await failing.embedQuery(long, 'prj_a', { onTruncated: () => { throw new Error('the log is down'); } }) !== null);
});

test('the stamp is the one space this deployment writes, which the stages write; an embeddings model that is not the space\'s is refused', () => {
    const { embedder } = over();
    assert.deepEqual([embedder.embeddingModel, Number(embedder.embeddingModel.split(':')[2])], [EMBEDDING_SPACE_STAMP, EMBEDDING_DIMENSIONS]);
    assert.equal(EMBEDDING_SPACE_STAMP, 'openai:text-embedding-3-large:1536');
    assert.equal(new FactEmbedder({ transport: embeddingDouble(), embeddingModelName: 'openai/text-embedding-3-large' }).embeddingModel,
        EMBEDDING_SPACE_STAMP, 'the space\'s model, by a gateway\'s name for it');
    // @lesson -- the space not checked: an embedder of another model stamped its rows with the recorded space, beside vectors no query compares with them.
    for (const name of ['text-embedding-3-small', 'text-embedding-3-large-v2', 'embedding-x', 'auto', 'openai/text-embedding-3-small', '']) {
        assert.throws(() => new FactEmbedder({ transport: embeddingDouble(), embeddingModelName: name }), TypeError, name);
    }
});

test('a document\'s text is embedded at any length, and sent as what one input holds: its cut, told (onTruncated)', async () => {
    let cut = 0;
    const long = over(embeddingDouble(), () => { cut += 1; });
    await embedTexts(long.embedder, ['c'.repeat(9_000), 'Role: CTO']);
    assert.deepEqual([long.transport.requests.map((r) => r.texts), cut], [[['c'.repeat(EMBEDDING_INPUT_BYTES), 'Role: CTO']], 1],
        'the first text\'s cut, sent with the second, and told once');
});

test('the cut is in bytes of UTF-8, whatever the script: a character of three bytes, a pair of four, never split; a tag cut open given way', async () => {
    // @lesson -- a text cut at 8,000 code units in a script of three bytes a character: up to 24,000 tokens, which the model
    // refuses, and the family with it on every attempt.
    let cut = 0;
    const wide = over(embeddingDouble(), () => { cut += 1; });
    await embedTexts(wide.embedder, ['\u6f22'.repeat(9_000)]);
    const [sent] = wide.transport.requests.map((r) => r.texts[0]!);
    assert.deepEqual([sent, Buffer.byteLength(sent!), cut], ['\u6f22'.repeat(2_730), 8_190, 1]);
    const smile = String.fromCodePoint(0x1F600);
    assert.equal(cutToBytes(`${'a'.repeat(7_998)}${smile}b`, 8_000), 'a'.repeat(7_998), 'a pair\'s four bytes, or none of them');
    assert.equal(cutToBytes(`${'a'.repeat(7_996)}${smile}b`, 8_000), `${'a'.repeat(7_996)}${smile}`);
    assert.equal(cutToBytes(`${'\u00e9'.repeat(3_990)}[PERSON_0123456789abcdef_1] more`, 8_000), '\u00e9'.repeat(3_990), 'a tag cut open given way');
    assert.equal(cutToBytes('short', 8_000), 'short');
    // @lesson -- a Tier 3 tag cut after its second underscore goes out open, "[AMOUNT_<16 hex>_1", where the pattern reads one
    // underscore alone. Cut after the second underscore, after a digit of the counter and before the closing bracket, at the byte
    // bound; a pending tag after its second underscore and after its counter's digits; the whole tag kept.
    const amount = '[AMOUNT_c4e1a9f07b3d5a28_17]';
    for (const open of ['[AMOUNT_c4e1a9f07b3d5a28_', '[AMOUNT_c4e1a9f07b3d5a28_1', '[AMOUNT_c4e1a9f07b3d5a28_17']) {
        const head = 'a'.repeat(EMBEDDING_INPUT_BYTES - open.length);
        assert.equal(cutToBytes(`${head}${amount} more`, EMBEDDING_INPUT_BYTES), head, `${open}: given way`);
    }
    for (const open of ['[PERSON_PENDING_', '[PERSON_PENDING_1', '[PERSON_PENDING_12']) {
        const head = 'a'.repeat(EMBEDDING_INPUT_BYTES - open.length);
        assert.equal(cutToBytes(`${head}[PERSON_PENDING_12] more`, EMBEDDING_INPUT_BYTES), head, `${open}: given way`);
    }
    const whole = 'a'.repeat(EMBEDDING_INPUT_BYTES - amount.length);
    assert.equal(cutToBytes(`${whole}${amount} more`, EMBEDDING_INPUT_BYTES), `${whole}${amount}`, 'the whole tag, kept');
    // And through a document's text: the text sent is the cut, given way.
    const sentText = over();
    await embedTexts(sentText.embedder, [`${'a'.repeat(EMBEDDING_INPUT_BYTES - 26)}${amount} more`]);
    assert.deepEqual(sentText.transport.requests.map((r) => r.texts[0]), ['a'.repeat(EMBEDDING_INPUT_BYTES - 26)]);
});

test('a cut gives way before half a surrogate pair and before a bracket that may open a masked tag, and is a plain slice otherwise', async () => {
    // The cut at 8,000 code units (cutAt), which the cut in bytes of one input makes where its bytes run out (cutToBytes, above).
    const smile = String.fromCodePoint(0x1F600);
    for (const [content, sent] of [
        [`${'a'.repeat(7_999)}${smile}${'b'.repeat(50)}`, 'a'.repeat(7_999)],
        [`${'a'.repeat(7_990)}[PERSON_0123456789abcdef] tail`, 'a'.repeat(7_990)],
        [`${'a'.repeat(7_992)}[PERSON_0123456789abcdef] tail`, 'a'.repeat(7_992)],
        [`${'a'.repeat(7_993)}[CARD_*4242] tail`, 'a'.repeat(7_993)],
        [`${'a'.repeat(7_998)}[ORG_fedcba9876543210]`, 'a'.repeat(7_998)],
        [`${'a'.repeat(7_975)}[PERSON_0123456789abcdef]z`, `${'a'.repeat(7_975)}[PERSON_0123456789abcdef]`],
        [`${'a'.repeat(7_998)}${smile}b`, `${'a'.repeat(7_998)}${smile}`],
        [`${'a'.repeat(7_999)}[b`, 'a'.repeat(7_999)],
        [`${'a'.repeat(8_000)}tail`, 'a'.repeat(8_000)],
        // A bracket and capitals that open no tag give way too: at the cut, they read as a tag's start.
        [`${'a'.repeat(7_996)}[NOTES] tail`, 'a'.repeat(7_996)],
        // The edges: exactly 8,000 is not cut; the first and the last high half; 24 capitals and 25; an id of 40 and of 41.
        [`${'a'.repeat(7_991)}[PERSON_0`, `${'a'.repeat(7_991)}[PERSON_0`],
        [`${'a'.repeat(7_999)}${String.fromCodePoint(0x10000)}tail`, 'a'.repeat(7_999)],
        [`${'a'.repeat(7_999)}${String.fromCodePoint(0x10FFFF)}`, 'a'.repeat(7_999)],
        [`${'a'.repeat(7_975)}[${'A'.repeat(24)}_x tail`, 'a'.repeat(7_975)],
        [`${'a'.repeat(7_974)}[${'A'.repeat(25)}_x tail`, `${'a'.repeat(7_974)}[${'A'.repeat(25)}`],
        [`${'a'.repeat(7_955)}[ORG_${'0'.repeat(40)} tail`, 'a'.repeat(7_955)],
        [`${'a'.repeat(7_954)}[ORG_${'0'.repeat(41)} tail`, `${'a'.repeat(7_954)}[ORG_${'0'.repeat(41)}`],
        // A Tier 3 tag cut after its second underscore, or after a digit of its counter, and a pending tag after its second
        // underscore, give way; a counter of six digits cut before its bracket gives way, and seven, which no tag holds, stay.
        [`${'a'.repeat(7_975)}[AMOUNT_c4e1a9f07b3d5a28_17] tail`, 'a'.repeat(7_975)],
        [`${'a'.repeat(7_974)}[AMOUNT_c4e1a9f07b3d5a28_17] tail`, 'a'.repeat(7_974)],
        [`${'a'.repeat(7_984)}[PERSON_PENDING_12] tail`, 'a'.repeat(7_984)],
        [`${'a'.repeat(7_969)}[AMOUNT_c4e1a9f07b3d5a28_123456] tail`, 'a'.repeat(7_969)],
        [`${'a'.repeat(7_968)}[AMOUNT_c4e1a9f07b3d5a28_1234567] tail`, `${'a'.repeat(7_968)}[AMOUNT_c4e1a9f07b3d5a28_1234567`],
        // A tag is short: a bracket before a longer run of capitals is no tag cut open, and the cut keeps it; so is a
        // bracket before lower case, before capitals and a colon, or before an underscore, which no tag opens with.
        [`[${'A'.repeat(9_000)}`, `[${'A'.repeat(7_999)}`],
        [`${'a'.repeat(7_998)}[x](https://example.com) tail`, `${'a'.repeat(7_998)}[x`],
        [`${'a'.repeat(7_993)}[TODO:fix the build] tail`, `${'a'.repeat(7_993)}[TODO:f`],
        [`${'a'.repeat(7_997)}[_ab] tail`, `${'a'.repeat(7_997)}[_a`],
    ]) {
        assert.equal(cutAt(content, 8_000), sent, JSON.stringify(content.slice(7_970, 8_010)));
    }
});

// ------------------------------------------------------------------- a query (QueryEmbedder)

test('a query is embedded as it is, in one request labelled for its project; null when the request fails', async () => {
    const { embedder, transport } = over(embeddingDouble([{ embed: true }, { fail: '503' }]));
    assert.deepEqual(await embedder.embedQuery('[People] what did Anna sign at the meeting?', 'prj_a'), v('[People] what did Anna sign at the meeting?'));
    assert.equal(await embedder.embedQuery('what did Anna sign?', 'prj_a'), null);
    assert.deepEqual(transport.requests.map((r) => [r.caller, r.texts]), [
        ['QueryEmbedding_prj_a', ['[People] what did Anna sign at the meeting?']], ['QueryEmbedding_prj_a', ['what did Anna sign?']],
    ]);
    assert.equal(embedder.embeddingModel, EMBEDDING_SPACE_STAMP, 'the space a query vector is made in, a document\'s texts\' own');
});

// ------------------------------------------------------------------------------------------------- a request's signal

test('a query\'s embedding ends with its request: asked after the abort it sends nothing, in flight its transport is told, and either way it is no vector', WAITS, async () => {
    const requests: Array<{ signal?: AbortSignal }> = [];
    const transport: EmbeddingTransport = {
        embeddings(_request, options) {
            requests.push(options);
            return new Promise((_, reject) => options.signal?.addEventListener('abort', () => reject(options.signal?.reason), { once: true }));
        },
    };
    const { embedder } = over(transport);
    const ended = new AbortController();
    ended.abort(new Error('the request ended'));
    assert.equal(await embedder.embedQuery('what did Anna sign?', 'prj_a', { signal: ended.signal }), null);
    assert.equal(requests.length, 0, 'nothing sent for a request already ended');
    const request = new AbortController();
    const vector = embedder.embedQuery('what did Anna sign?', 'prj_a', { signal: request.signal });
    await flush();
    assert.equal(requests.length, 1);
    request.abort(new Error('the deadline passed'));
    assert.equal(await vector, null);
    assert.equal(requests[0]?.signal?.aborted, true, 'the transport is told');
});

test('a document\'s texts end with their job: the request in flight is told, nothing is sent after, and the texts are none, which fails them', WAITS, async () => {
    const requests: Array<{ signal?: AbortSignal }> = [];
    const transport: EmbeddingTransport = {
        embeddings(_request, options) {
            requests.push(options);
            return new Promise((_, reject) => options.signal?.addEventListener('abort', () => reject(options.signal?.reason), { once: true }));
        },
    };
    const { embedder } = over(transport);
    const ended = () => new Error('the job\'s deadline passed');
    // Its request in flight when its job ends.
    const first = new AbortController();
    const texts = embedTexts(embedder, ['Anna signed the lease for the office in Milan.'], { signal: first.signal });
    await flush();
    assert.equal(requests.length, 1);
    first.abort(ended());
    await assert.rejects(texts, TextEmbeddingFailed);
    assert.equal(requests[0]?.signal?.aborted, true, 'the transport is told');
    // Asked once its job has ended: nothing is sent.
    const second = new AbortController();
    second.abort(ended());
    await assert.rejects(embedTexts(embedder, ['Anna signed the lease for the office in Rome.'], { signal: second.signal }), TextEmbeddingFailed);
    assert.equal(requests.length, 1, 'nothing sent for a job that has ended');
});

test('a query waiting for one of the twenty request slots leaves the queue when its request ends, never sent, and the slot goes to the next', WAITS, async () => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const sent: string[] = [];
    const transport: EmbeddingTransport = {
        async embeddings(request) {
            sent.push(request.input[0]!);
            await gate;
            return answerOf(request.input);
        },
    };
    const { embedder } = over(transport);
    const busy = Array.from({ length: EMBEDDING_CONCURRENCY }, (_, i) => embedder.embedQuery(`busy ${i}`, 'prj_a'));
    const request = new AbortController();
    const queued = embedder.embedQuery('the one that leaves', 'prj_a', { signal: request.signal });
    const next = embedder.embedQuery('the next one', 'prj_a');
    await flush();
    assert.equal(sent.length, EMBEDDING_CONCURRENCY);
    request.abort(new Error('the request ended'));
    assert.equal(await queued, null);
    release();
    assert.deepEqual(await next, v('the next one'));
    await Promise.all(busy);
    assert.ok(!sent.includes('the one that leaves'), 'never sent');
    assert.equal(sent.length, EMBEDDING_CONCURRENCY + 1);
});

test('the limiter: a waiting task whose signal aborts leaves the queue and rejects with the reason; one already aborted never waits; a running one is its own', WAITS, async () => {
    const limit = limiter(1);
    let releaseFirst = () => {};
    const first = limit(() => new Promise<string>((resolve) => { releaseFirst = () => resolve('first'); }));
    const leaving = new AbortController();
    const reason = new Error('left');
    const second = limit(async () => 'second', leaving.signal);
    const third = limit(async () => 'third');
    leaving.abort(reason);
    await assert.rejects(second, (error: unknown) => error === reason);
    releaseFirst();
    assert.deepEqual(await Promise.all([first, third]), ['first', 'third']);
    const ended = new AbortController();
    ended.abort(reason);
    let ran = false;
    await assert.rejects(limit(async () => { ran = true; }, ended.signal), (error: unknown) => error === reason);
    assert.equal(ran, false);
    const running = new AbortController();
    const own = limit(async () => { running.abort(reason); return 'finished'; }, running.signal);
    assert.equal(await own, 'finished', 'aborted once running: the task finishes as it is written');
});

// THE CALLS ARE THEIR WORK'S (services/core/src/model/workCalls.ts).

test('no request of a document\'s texts starts after their first failure: the ones queued never start, the ones in flight finish unless a stop aborts them', WAITS, async () => {
    // Twenty-five batches: twenty requests in flight, five queued behind them.
    const texts = Array.from({ length: EMBEDDING_BATCH_TEXTS * (EMBEDDING_CONCURRENCY + 5) }, (_, i) => `n${i}`);
    for (const failure of [new ModelCallDeferred({ status: 429, code: 'insufficient_quota', retryAfterMs: 120_000 }), new ModelCallStopped({ status: 403, code: 'tenant_offboarded' })]) {
        const held: Array<{ signal: AbortSignal | undefined; input: readonly string[]; reject: (e: unknown) => void; resolve: () => void }> = [];
        let full = () => {};
        const twenty = new Promise<void>((resolve) => { full = resolve; });
        const transport: EmbeddingTransport = {
            embeddings(request, options) {
                return new Promise((resolve, reject) => {
                    held.push({ signal: options.signal, input: request.input, reject, resolve: () => resolve(answerOf(request.input)) });
                    options.signal?.addEventListener('abort', () => reject(options.signal?.reason), { once: true });
                    if (held.length === EMBEDDING_CONCURRENCY) full();
                });
            },
        };
        const { embedder } = over(transport);
        const running = embedTexts(embedder, texts).then(() => null, (e: unknown) => e);
        await twenty;
        held[0]!.reject(failure);
        await flush();
        if (failure.outcome === 'stop') {
            // @lesson -- a stop that aborts nothing: a family's other calls in flight run on past its tenant's stop.
            assert.ok(held.slice(1).every((each) => each.signal?.aborted), 'the nineteen in flight aborted at the stop');
        } else {
            assert.ok(held.slice(1).every((each) => !each.signal?.aborted), 'a deferral aborts nothing: the ones in flight finish');
            for (const each of held.slice(1)) each.resolve();
        }
        assert.equal(await running, failure, failure.outcome);
        // @lesson -- the calls queued behind the twenty in flight start after the family's first failure.
        assert.equal(held.length, EMBEDDING_CONCURRENCY, `${failure.outcome}: the five queued never started`);
    }
});

test('a document\'s texts\' requests and a query\'s are handed their work\'s `closed`, so that the client makes the attempt in flight at the work\'s first failure its last', async () => {
    const job = new WorkCalls('job');
    const search = new WorkCalls('search');
    const { embedder, transport } = over();
    await embedTexts(embedder, ['Role: CTO of the company'], { calls: job });
    await embedder.embedQuery('a query of the search', 'prj_a', { calls: search });
    // @lesson -- a request handed no `closed`: one more attempt goes out after its work's first failure.
    assert.deepEqual(transport.requests.map((request) => request.closed), [job.closed, search.closed]);
});

// @lesson -- red with a request made aside from its work (factEmbedder.ts, #embedMany), or counted back though it was answered, cut or still under way (workCalls.ts, made): its queue takes
// a work that paid for it for one that paid for nothing, and does it again uncounted.
test('@lesson a work knows whether its provider took any of its requests: one answered, cut, under way or ended otherwise was, until its failure says that none was', async () => {
    const texts = Array.from({ length: EMBEDDING_BATCH_TEXTS + 1 }, (_, i) => `n${i}`);
    const [refused, cut] = [new ModelCallRetryable({ status: 503, taken: false }), new ModelCallRetryable({ status: 504 })];
    /** What a work of two requests, the larger one's and the other's, says of its provider once both have ended. */
    const takenOf = async (larger: Error | null, smaller: Error | null) => {
        const calls = new WorkCalls('job');
        const transport: EmbeddingTransport = { async embeddings(request) {
            const failure = request.input.length === EMBEDDING_BATCH_TEXTS ? larger : smaller;
            if (failure !== null) throw failure;
            return answerOf(request.input);
        } };
        await embedTexts(over(transport).embedder, texts, { calls }).catch(() => undefined);
        return calls.taken;
    };
    for (const [what, larger, smaller, taken] of [
        ['both refused', refused, refused, false], ['both answered', null, null, true], ['one answered, one refused', null, refused, true], ['one refused, one answered', refused, null, true],
        ['one cut, one refused', cut, refused, true], ['a throw that is no outcome', new Error('TEST'), refused, true],
    ] as const) assert.equal(await takenOf(larger, smaller), taken, what);
    // While it is under way, and as its work ends with it under way.
    const ended = new AbortController();
    const calls = new WorkCalls('job', { signal: ended.signal });
    assert.equal(calls.taken, false, 'a work that has made no call');
    const pending = embedTexts(over({ embeddings: () => new Promise(() => {}) }).embedder, ['n'], { calls }).catch(() => undefined);
    await flush();
    assert.equal(calls.taken, true, 'under way');
    ended.abort(new Error('TEST'));
    await pending;
    assert.equal(calls.taken, true, 'its work over before its answer');
});
