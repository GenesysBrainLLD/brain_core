// The adapter against a runtime faked in this test's own process, over a real Unix socket (and once over the loopback interface): an
// honest answer read whole, its fingerprint the one configured; every other answer a rejection of its own class -- another fingerprint,
// a member out of its form or its range, a status, an answer past the cap --; the runtime's 413 the refusal; the deadline in virtual
// time, and told the runtime; the caller's signal, which closes a request in flight.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEADLINE_HEADER, createJudge, MAX_ANSWER_BYTES, type JudgeConfig } from './adapter.ts';
import { JudgeRefused, JudgeTimedOut, JudgeUnavailable, type JudgeIdentity } from './port.ts';
import { within } from '../../../../tools/tests/testing/within.ts';

const FINGERPRINT = 'f1'.repeat(32);
const IDENTITY: JudgeIdentity = {
    model: 'TEST/judge-model', revision: 'a1'.repeat(20), configuration: 'c0'.repeat(32),
    runtime: 'mlx==0.0.1 mlx-lm==0.0.2 mlx-metal==0.0.1 transformers==0.0.3 tokenizers==0.0.4 python==3.11.17',
    machine: { machine: 'arm64', system: 'TEST system', processor: 'TEST processor', accelerator: 'metal TEST GPU', driver: 'TEST driver' },
    fingerprint: FINGERPRINT, threshold: 0.5, instructions: { judge: 'TEST judge «A» or B', propose: 'TEST propose groups' },
};
const SCORE = { fingerprint: FINGERPRINT, score: 0.29411764705882354, pa: 0.29296875, pb: 0.703125, tokens: 229 };
const PROPOSAL = { fingerprint: FINGERPRINT, reply: '{"groups": [[1, 2]]}', tokens: 285 };
const never = new AbortController().signal;

type Received = { readonly method: string; readonly url: string; readonly headers: http.IncomingHttpHeaders; readonly body: string };
type Handler = (received: Received, res: http.ServerResponse) => void;
let handler: Handler = () => {};
const received: Received[] = [];
const held: http.ServerResponse[] = [];
let dir = '';
let socketPath = '';
let server: http.Server;

function reply(res: http.ServerResponse, status: number, body: unknown) {
    const data = typeof body === 'string' ? body : JSON.stringify(body);
    res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) });
    res.end(data);
}

/** The runtime's wire: what each request was, and its answer the handler's. */
const runtime = (req: http.IncomingMessage, res: http.ServerResponse) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
        const one = { method: req.method ?? '', url: req.url ?? '', headers: req.headers, body: Buffer.concat(chunks).toString('utf8') };
        received.push(one);
        handler(one, res);
    });
};

before(async () => {
    dir = mkdtempSync(join(tmpdir(), 'gb-judge-'));
    socketPath = join(dir, 'judge.sock');
    server = http.createServer(runtime);
    await new Promise<void>((resolve) => server.listen(socketPath, resolve));
});

after(async () => {
    try {
        for (const res of held) res.destroy();
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

const config = (patch: Partial<JudgeConfig> = {}): JudgeConfig => ({ endpoint: { socketPath }, fingerprint: FINGERPRINT, timeoutMs: 5_000, ...patch });

/** An honest runtime: its identity at /health, a score and a proposal under its fingerprint. */
const honest: Handler = ({ method, url }, res) => {
    if (method === 'GET' && url === '/health') return reply(res, 200, { status: 'ok', identity: IDENTITY });
    if (method === 'POST' && url === '/v1/score') return reply(res, 200, SCORE);
    if (method === 'POST' && url === '/v1/propose') return reply(res, 200, PROPOSAL);
    return reply(res, 404, { error: 'not_found' });
};

test('an honest runtime is read whole: its identity, a score and a proposal, each under the fingerprint configured, each text sent as JSON with its length', async () => {
    handler = honest;
    const before = received.length;
    const judge = createJudge(config());
    assert.deepEqual(await judge.identity(never), IDENTITY);
    const text = 'Name 1: Alice Walker\nPassage 1a: «Alice Walker» chaired it. \u{1f600}';
    assert.deepEqual(await judge.score(text, never), SCORE);
    assert.deepEqual(await judge.propose('Page: Acme Ltd (formerly Acme Works).', never), PROPOSAL);
    const [health, score, propose] = received.slice(before);
    assert.deepEqual([health!.method, health!.url, health!.body, health!.headers['content-length']], ['GET', '/health', '', undefined]);
    assert.deepEqual([score!.method, score!.url, JSON.parse(score!.body), score!.headers['content-type']], ['POST', '/v1/score', { text }, 'application/json']);
    assert.equal(score!.headers['content-length'], String(Buffer.byteLength(score!.body)), 'an explicit length, no chunked body');
    assert.equal(score!.headers['transfer-encoding'], undefined);
    assert.deepEqual([propose!.url, JSON.parse(propose!.body)], ['/v1/propose', { text: 'Page: Acme Ltd (formerly Acme Works).' }]);
    // A score at its bounds, and probabilities of no mass, are read as given.
    for (const edge of [{ ...SCORE, score: 0, pa: 0, pb: 0 }, { ...SCORE, score: 1, pa: 0.5, pb: 0 }, { ...SCORE, tokens: 0 }]) {
        handler = (_, res) => reply(res, 200, edge);
        assert.deepEqual(await createJudge(config()).score('x', never), edge);
    }
});

test('an answer under another fingerprint, or of a member out of its form, its range or its set, is unavailable', async () => {
    const machine = IDENTITY.machine;
    const identities: unknown[] = [
        { ...IDENTITY, fingerprint: 'f2'.repeat(32) }, { ...IDENTITY, fingerprint: FINGERPRINT.toUpperCase() }, { ...IDENTITY, extra: 1 },
        { ...IDENTITY, configuration: 'x'.repeat(64) }, { ...IDENTITY, revision: 'main' }, { ...IDENTITY, threshold: 1.5 }, { ...IDENTITY, threshold: '0.5' },
        { ...IDENTITY, model: 1 }, { ...IDENTITY, runtime: null }, { ...IDENTITY, machine: { ...machine, extra: 'x' } },
        { ...IDENTITY, machine: { ...machine, driver: 1 } }, { ...IDENTITY, machine: [] }, { ...IDENTITY, instructions: { judge: 'x' } },
        { ...IDENTITY, instructions: { judge: 'x', propose: 2 } }, Object.fromEntries(Object.entries(IDENTITY).filter(([k]) => k !== 'threshold')), null,
    ];
    for (const identity of identities) {
        handler = (_, res) => reply(res, 200, { status: 'ok', identity });
        await assert.rejects(createJudge(config()).identity(never), JudgeUnavailable, JSON.stringify(identity));
    }
    for (const body of [{ status: 'loading', identity: IDENTITY }, { status: 'ok', identity: IDENTITY, more: 1 }, { identity: IDENTITY }]) {
        handler = (_, res) => reply(res, 200, body);
        await assert.rejects(createJudge(config()).identity(never), JudgeUnavailable, JSON.stringify(body));
    }
    const scores: Array<unknown> = [
        { ...SCORE, fingerprint: 'f2'.repeat(32) }, { ...SCORE, score: 1.5 }, { ...SCORE, score: -0.1 }, { ...SCORE, score: '0.5' }, { ...SCORE, pa: -1 },
        { ...SCORE, pb: null }, { ...SCORE, tokens: 1.5 }, { ...SCORE, tokens: -1 }, { ...SCORE, tokens: '3' }, { ...SCORE, extra: 1 },
        { score: 0.5, pa: 0.5, pb: 0.5, tokens: 3 }, [SCORE],
    ];
    for (const body of scores) {
        handler = (_, res) => reply(res, 200, body);
        await assert.rejects(createJudge(config()).score('x', never), JudgeUnavailable, JSON.stringify(body));
    }
    // A probability JSON writes past a double's range reads as Infinity, no probability.
    handler = (_, res) => reply(res, 200, JSON.stringify(SCORE).replace('"pb":0.703125', '"pb":1e400'));
    await assert.rejects(createJudge(config()).score('x', never), JudgeUnavailable);
    for (const body of [{ ...PROPOSAL, fingerprint: 'f2'.repeat(32) }, { ...PROPOSAL, reply: 1 }, { ...PROPOSAL, tokens: 2.5 }, { ...PROPOSAL, extra: '' }, { reply: 'x', tokens: 1 }]) {
        handler = (_, res) => reply(res, 200, body);
        await assert.rejects(createJudge(config()).propose('x', never), JudgeUnavailable, JSON.stringify(body));
    }
    // The control: the same answers whole and under the fingerprint configured are read.
    handler = honest;
    assert.deepEqual(await createJudge(config()).identity(never), IDENTITY);
    assert.deepEqual(await createJudge(config()).score('x', never), SCORE);
    // A fingerprint of no form is none, even where the runtime answers under the one configured.
    handler = (_, res) => reply(res, 200, { ...SCORE, fingerprint: 'TEST' });
    await assert.rejects(createJudge(config({ fingerprint: 'TEST' })).score('x', never), JudgeUnavailable);
    // Another fingerprint configured, the same runtime: none of its answers is this judge's.
    handler = honest;
    for (const call of [(j: ReturnType<typeof createJudge>) => j.identity(never), (j: ReturnType<typeof createJudge>) => j.score('x', never), (j: ReturnType<typeof createJudge>) => j.propose('x', never)]) {
        await assert.rejects(call(createJudge(config({ fingerprint: 'f2'.repeat(32) }))), JudgeUnavailable);
    }
});

test('the runtime\'s 413 of a text is JudgeRefused, sent as given: no copy of its limit here; any other status, an answer not JSON, no runtime or an answer past the cap is unavailable', async () => {
    const refused: Handler = (_, res) => reply(res, 413, { error: 'refused' });
    handler = refused;
    const before = received.length;
    const lone = `Alice ${String.fromCharCode(0xdc00)}`;
    await assert.rejects(createJudge(config()).score(lone, never), JudgeRefused);
    await assert.rejects(createJudge(config()).propose('x'.repeat(100_000), never), JudgeRefused);
    assert.deepEqual(received.slice(before).map((r) => (JSON.parse(r.body) as { text: string }).text), [lone, 'x'.repeat(100_000)], 'each sent, the lone surrogate escaped');
    assert.match(received.at(-2)!.body, /\\udc00/);
    // A 413 of no text is no refusal of one: the health is the runtime's.
    await assert.rejects(createJudge(config()).identity(never), JudgeUnavailable);
    for (const status of [500, 503, 404, 400, 204, 201]) {
        handler = (_, res) => reply(res, status, status === 201 ? SCORE : { error: 'unavailable' });
        await assert.rejects(createJudge(config()).score('x', never), JudgeUnavailable, String(status));
        await assert.rejects(createJudge(config()).identity(never), JudgeUnavailable, String(status));
    }
    for (const body of ['{"fingerprint":', '', 'null', '[]']) {
        handler = (_, res) => reply(res, 200, body);
        await assert.rejects(createJudge(config()).score('x', never), JudgeUnavailable, body);
    }
    await assert.rejects(createJudge(config({ endpoint: { socketPath: join(dir, 'absent.sock') } })).score('x', never), JudgeUnavailable);
    // An answer past the cap, valid in every other way, is unavailable; the same answer at it is read.
    const answerOf = (bytes: number) => {
        const empty = JSON.stringify({ ...PROPOSAL, reply: '' });
        return JSON.stringify({ ...PROPOSAL, reply: 'x'.repeat(bytes - empty.length) });
    };
    for (const [bytes, read] of [[MAX_ANSWER_BYTES + 1, false], [MAX_ANSWER_BYTES, true]] as const) {
        const body = answerOf(bytes);
        assert.equal(Buffer.byteLength(body), bytes);
        handler = (_, res) => reply(res, 200, body);
        const call = createJudge(config()).propose('x', never);
        if (read) assert.equal((await call).reply.length, bytes - JSON.stringify({ ...PROPOSAL, reply: '' }).length, `${bytes} bytes`);
        else await assert.rejects(call, JudgeUnavailable, `${bytes} bytes`);
    }
});

test('the loopback interface serves as the socket does', async () => {
    const tcp = http.createServer((req, res) => {
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => honest({ method: req.method ?? '', url: req.url ?? '', headers: req.headers, body: Buffer.concat(chunks).toString('utf8') }, res));
    });
    await new Promise<void>((resolve) => tcp.listen(0, '127.0.0.1', resolve));
    try {
        const { port } = tcp.address() as AddressInfo;
        const judge = createJudge(config({ endpoint: { port } }));
        assert.deepEqual([await judge.identity(never), await judge.score('x', never), await judge.propose('x', never)], [IDENTITY, SCORE, PROPOSAL]);
    } finally {
        tcp.closeAllConnections();
        await new Promise<void>((resolve) => tcp.close(() => resolve()));
    }
});

test('a runtime that does not answer is JudgeTimedOut at the request\'s own deadline, in virtual time, and not before', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let arrived: () => void = () => {};
    const got = new Promise<void>((resolve) => { arrived = resolve; });
    handler = (_, res) => {
        held.push(res);
        arrived();
    };
    const call = createJudge(config({ timeoutMs: 60_000 })).score('x', never);
    const state: { outcome: unknown } = { outcome: 'pending' };
    const outcome = (): unknown => state.outcome;
    call.then((v) => { state.outcome = v; }, (e: unknown) => { state.outcome = e; });
    await got;
    const flush = async () => { for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve)); };
    t.mock.timers.tick(59_999);
    await flush();
    assert.equal(outcome(), 'pending', 'not before the deadline');
    t.mock.timers.tick(1);
    await flush();
    assert.ok(outcome() instanceof JudgeTimedOut, `at the deadline: ${String(outcome())}`);
});

test('the caller\'s signal cuts the request in flight: its connection closed at once, which the runtime reads as its client gone and ends the pass for, JudgeTimedOut; its deadline sent beside it; an aborted signal sends nothing', { timeout: 20_000 }, async () => {
    // @lesson -- a request in flight let run to its own bound whatever the call's signal said: a person's erasure ended her slice's call,
    // and the runtime still read her names.
    let arrived: () => void = () => {};
    const got = new Promise<void>((resolve) => { arrived = resolve; });
    let closed: () => void = () => {};
    const closing = new Promise<void>((resolve) => { closed = resolve; });
    handler = (_, res) => {
        held.push(res);
        res.on('close', () => closed());
        arrived();
    };
    const before = received.length;
    const stop = new AbortController();
    const call = createJudge(config({ timeoutMs: 600_000 })).score('x', stop.signal);
    const outcome = call.then((v) => v, (e: unknown) => e);
    await got;
    assert.equal(received.at(-1)?.headers[DEADLINE_HEADER], '600000', 'its deadline, told the runtime');
    stop.abort();
    const cut = await within(closing.then(() => true), 2_000, false);
    assert.equal(cut, true, 'its connection closed at the abort, within 2 s');
    assert.ok((await outcome) instanceof JudgeTimedOut, 'the call ends with its abort');
    const judge = createJudge(config());
    for (const call of [judge.identity(AbortSignal.abort()), judge.score('x', AbortSignal.abort()), judge.propose('x', AbortSignal.abort())]) {
        await assert.rejects(call, JudgeTimedOut);
    }
    assert.equal(received.length - before, 1, 'an aborted signal sends nothing');
});
