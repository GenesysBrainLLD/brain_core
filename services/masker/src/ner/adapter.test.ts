// The adapter against a runtime faked in this test's own process, over a real Unix socket (and once over the loopback
// interface): an honest answer read whole, every reading of it, with its offsets mapped from code points to UTF-16 after an
// emoji and in NFD text; every other answer a rejection of its own class -- a reading the manifest does not name, a score under
// its reading's threshold among them; the deadline in virtual time; the caller's signal.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNer, MAX_ANSWER_BYTES, type NerConfig } from './adapter.ts';
import { NER_CONFIGURATION, NER_MODEL } from './model.ts';
import { NerRefused, NerTimedOut, NerUnavailable, type NerIdentity } from './port.ts';

const RUNTIME = 'gliner2==2.2.0 torch==2.15.0 cpu threads=5';
const IDENTITY: NerIdentity = {
    model: NER_MODEL.model, revision: NER_MODEL.revision, threshold: NER_MODEL.threshold, labels: NER_MODEL.labelsVersion,
    runtime: RUNTIME,
};
/** What the runtime reports: the port's identity and the configuration of the manifest it loaded. */
const REPORTED = { ...IDENTITY, configuration: NER_CONFIGURATION };
const never = new AbortController().signal;

type Handler = (body: Record<string, unknown>, req: http.IncomingMessage, res: http.ServerResponse) => void;
let handler: Handler = () => {};
const received: Array<{ url: string; body: Record<string, unknown> }> = [];
const held: http.ServerResponse[] = [];
let dir = '';
let socketPath = '';
let server: http.Server;

function reply(res: http.ServerResponse, status: number, body: unknown) {
    const data = typeof body === 'string' ? body : JSON.stringify(body);
    res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) });
    res.end(data);
}

before(async () => {
    dir = mkdtempSync(join(tmpdir(), 'gb-ner-'));
    socketPath = join(dir, 'ner.sock');
    server = http.createServer((req, res) => {
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => {
            const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
            received.push({ url: req.url ?? '', body });
            handler(body, req, res);
        });
    });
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

const config = (patch: Partial<NerConfig> = {}): NerConfig => ({ endpoint: { socketPath }, runtime: RUNTIME, timeoutMs: 5_000, ...patch });

/** The code point index of a UTF-16 offset. */
const cp = (text: string, u16: number) => Array.from(text.slice(0, u16)).length;

/** An honest runtime: each name at every occurrence, in code points of the text received, with its reading and its surface. */
function honest(names: ReadonlyArray<{ surface: string; category: string }>, patch: (spans: unknown[][]) => unknown[][] = (s) => s): Handler {
    return (body, _req, res) => {
        const texts = body.texts as string[];
        const spans = texts.map((text) => {
            const out: unknown[] = [];
            for (const { surface, category } of names) {
                for (let at = text.indexOf(surface); at >= 0; at = text.indexOf(surface, at + 1)) {
                    out.push([cp(text, at), cp(text, at + surface.length), category, 0.97, surface]);
                }
            }
            return out;
        });
        reply(res, 200, { identity: REPORTED, spans: patch(spans) });
    };
}

test('an honest answer is read whole: every span and every reading, its offsets mapped from code points to UTF-16, after an emoji and in NFD', async () => {
    const nfd = `Zoe${String.fromCharCode(0x308)} Bronte${String.fromCharCode(0x308)}`;
    const emoji = String.fromCodePoint(0x1f600, 0x1f680);
    handler = honest([{ surface: 'Alice Walker', category: 'person' }, { surface: nfd, category: 'person' }, { surface: 'Acme Inc', category: 'organization' }]);
    const ner = createNer(config());
    assert.deepEqual(ner.identity, IDENTITY);
    assert.equal(ner.maxChars, NER_MODEL.limits.maxChars);
    const texts = [`${emoji} Alice Walker of Acme Inc met ${nfd}.`, 'Nobody here.', `${nfd} ${emoji}${emoji} Alice Walker`];
    const spans = await ner.detect(texts, never);
    assert.equal(spans.length, 3);
    for (const [i, text] of texts.entries()) {
        const surfaces = spans[i].map((s) => text.slice(s.start, s.end));
        const expected = i === 0 ? ['Alice Walker', 'Acme Inc', nfd] : i === 1 ? [] : [nfd, 'Alice Walker'];
        assert.deepEqual([...surfaces].sort(), [...expected].sort(), `text ${i}`);
    }
    const acme = texts[0].indexOf('Acme Inc');
    assert.deepEqual(spans[0].find((s) => s.type === 'ORGANIZATION'), { start: acme, end: acme + 8, type: 'ORGANIZATION', category: 'organization', score: 0.97 });
    // Two readings of one stretch are both read, each its reading's type: the runtime gives every reading.
    handler = honest([{ surface: 'Jordan', category: 'person' }, { surface: 'Jordan', category: 'country' }, { surface: '£1,240', category: 'amount' }]);
    assert.deepEqual(await createNer(config()).detect(['Jordan paid £1,240.'], never), [[
        { start: 0, end: 6, type: 'PERSON', category: 'person', score: 0.97 }, { start: 0, end: 6, type: 'LOCATION', category: 'country', score: 0.97 },
        { start: 12, end: 18, type: 'AMOUNT', category: 'amount', score: 0.97 },
    ]]);
});

test('@lesson a reading that says its own label is no value: the kind\'s name is left out, a value beside it, another reading of the same words and a name that holds them are kept, and an answer wrong in it is unavailable still', async () => {
    // On the real runtime, "Which IBAN should we use?" reads "IBAN" as an IBAN at 0.95, "username" in a form as a username at 0.83.
    handler = honest([{ surface: 'IBAN', category: 'iban' }, { surface: 'IBAN', category: 'organization' }, { surface: 'GB82 WEST 1234 5698 7654 32', category: 'iban' },
        { surface: 'City', category: 'city' }, { surface: 'Alder City', category: 'city' }]);
    const text = 'City: Alder City. The IBAN is GB82 WEST 1234 5698 7654 32.';
    const [spans] = await createNer(config()).detect([text], never);
    assert.deepEqual(spans!.map((s) => [text.slice(s.start, s.end), s.category]),
        [['IBAN', 'organization'], ['GB82 WEST 1234 5698 7654 32', 'iban'], ['Alder City', 'city']]);
    // Read as any other before it is left out: its score, its offsets and its surface.
    handler = honest([{ surface: 'IBAN', category: 'iban' }], (all) => all.map((list) => list.map((s) => (s as unknown[]).with(3, 0.01))));
    await assert.rejects(createNer(config()).detect(['Which IBAN?'], never), NerUnavailable);
});

test('the runtime\'s identity must be the one configured, field for field: another model, revision, runtime or configuration is unavailable', async () => {
    // A runtime started with another manifest may report the pinned identity; its configuration, the digest of the
    // manifest it loaded, tells it apart.
    for (const other of [{ ...REPORTED, revision: '1cb4166094dc58fa8d836429f060d6c95f62b495' }, { ...REPORTED, runtime: 'gliner2==2.2.0 torch==2.15.0 mps threads=5' },
        { ...REPORTED, threshold: 0.5 }, { ...REPORTED, configuration: '0'.repeat(64) }, IDENTITY, { ...REPORTED, extra: 1 }, null]) {
        handler = (body, _req, res) => reply(res, 200, { identity: other, spans: (body.texts as string[]).map(() => []) });
        await assert.rejects(createNer(config()).detect(['Alice Walker'], never), NerUnavailable, JSON.stringify(other));
    }
});

test('@lesson a runtime that reports another version of the labels, the pinned configuration beside it, is unavailable', async () => {
    // The configuration's digest covers the labels' version, so no runtime that loaded another manifest reports it with the pinned
    // configuration; the identity's own field is checked apart all the same, and this lesson holds that check alone.
    handler = (body, _req, res) => reply(res, 200, { identity: { ...REPORTED, labels: 'cat0' }, spans: (body.texts as string[]).map(() => []) });
    await assert.rejects(createNer(config()).detect(['Alice Walker'], never), NerUnavailable);
    // The control: the pinned version, the same answer otherwise, is read.
    handler = (body, _req, res) => reply(res, 200, { identity: REPORTED, spans: (body.texts as string[]).map(() => []) });
    assert.deepEqual(await createNer(config()).detect(['Alice Walker'], never), [[]]);
});

/** The threshold of a reading: the lowest of its labels'. */
const thresholdOf = (reading: string) => Math.min(...NER_MODEL.labels.filter(([, r]) => r === reading).map(([, , t]) => t));

test('@lesson a span outside its text, of a reading the manifest does not name, under its reading\'s threshold, or whose surface is not what its offsets cover, is unavailable', async () => {
    const text = 'Ilker and Alice Walker met.';
    const lies: unknown[][] = [
        [[10, 30, 'person', 0.9, 'x']], [[-1, 3, 'person', 0.9, 'Ilk']], [[5, 5, 'person', 0.9, '']], [[10.5, 22, 'person', 0.9, 'Alice Walker']],
        // A reading no label of the manifest reads: a tag type, a category with no label, a phrase no category is.
        [[10, 22, 'PERSON', 0.9, 'Alice Walker']], [[10, 22, 'personal_date', 0.9, 'Alice Walker']], [[10, 22, 'case_number', 0.9, 'Alice Walker']],
        [[10, 22, 'job title', 0.9, 'Alice Walker']],
        // Past the lowest threshold, under its own reading's.
        [[10, 22, 'person', thresholdOf('person') - 0.01, 'Alice Walker']], [[10, 22, 'person', 1.5, 'Alice Walker']],
        // A library that shifts every offset after a dotted capital I by one reports a surface its offsets do not cover.
        [[11, 23, 'person', 0.9, 'Alice Walker']], [[10, 22, 'person', 0.9]], ['not a span'],
    ];
    assert.ok(thresholdOf('person') - 0.01 >= NER_MODEL.threshold, 'the lie is past the lowest threshold');
    for (const lie of lies) {
        handler = (_body, _req, res) => reply(res, 200, { identity: REPORTED, spans: [lie[0] === undefined ? [] : lie] });
        await assert.rejects(createNer(config()).detect([text], never), NerUnavailable, JSON.stringify(lie));
    }
    // The control: each reading the manifest names, at its own threshold, is read.
    for (const [, reading] of NER_MODEL.labels) {
        handler = (_body, _req, res) => reply(res, 200, { identity: REPORTED, spans: [[[10, 22, reading, thresholdOf(reading), 'Alice Walker']]] });
        assert.equal((await createNer(config()).detect([text], never))[0]![0]!.category, reading, reading);
    }
});

test('an answer for another number of texts, not JSON, or not an object, is unavailable', async () => {
    for (const body of [{ identity: REPORTED, spans: [] }, { identity: REPORTED, spans: [[], []] }, '{"identity":', '[]', 'null', { identity: REPORTED }]) {
        handler = (_body, _req, res) => reply(res, 200, body);
        await assert.rejects(createNer(config()).detect(['Alice'], never), NerUnavailable, JSON.stringify(body));
    }
});

test('a request the runtime refuses, 413, is another runtime, unavailable, as any other status, a missing runtime or an answer past the cap', async () => {
    // The request within the pinned limits, the text of no form the runtime refuses: a runtime with other limits refused it.
    handler = (_body, _req, res) => reply(res, 413, { error: 'refused' });
    await assert.rejects(createNer(config()).detect(['Alice'], never), NerUnavailable);
    for (const status of [500, 503, 404, 400, 204]) {
        handler = (_body, _req, res) => reply(res, status, { error: 'unavailable' });
        await assert.rejects(createNer(config()).detect(['Alice'], never), NerUnavailable, String(status));
    }
    await assert.rejects(createNer(config({ endpoint: { socketPath: join(dir, 'absent.sock') } })).detect(['Alice'], never), NerUnavailable);
    // An answer past the cap, valid in every other way, is unavailable; the same answer at it is read.
    const answerOf = (bytes: number) => {
        const empty = JSON.stringify({ identity: REPORTED, spans: [[]], pad: '' });
        return JSON.stringify({ identity: REPORTED, spans: [[]], pad: 'x'.repeat(bytes - empty.length) });
    };
    assert.ok(MAX_ANSWER_BYTES > NER_MODEL.limits.maxTexts * NER_MODEL.limits.maxChars * 6, 'the cap is past maxTexts texts of maxChars, each escaped');
    for (const [bytes, read] of [[MAX_ANSWER_BYTES + 1, false], [MAX_ANSWER_BYTES, true]] as const) {
        const body = answerOf(bytes);
        assert.equal(Buffer.byteLength(body), bytes);
        handler = (_body, _req, res) => reply(res, 200, body);
        const call = createNer(config()).detect(['Alice'], never);
        if (read) assert.deepEqual(await call, [[]], `${bytes} bytes`);
        else await assert.rejects(call, NerUnavailable, `${bytes} bytes`);
    }
});

test('a text the runtime would refuse is refused before any request: past maxChars, or holding a lone surrogate', async () => {
    handler = honest([]);
    const before = received.length;
    const ner = createNer(config());
    await assert.rejects(ner.detect(['ok', 'x'.repeat(ner.maxChars + 1)], never), NerRefused);
    await assert.rejects(ner.detect([`Alice ${String.fromCharCode(0xdc00)}`], never), NerRefused);
    await assert.rejects(ner.detect([String.fromCharCode(0xd83d)], never), NerRefused);
    assert.equal(received.length, before, 'nothing sent');
    const fits = await ner.detect(['x'.repeat(ner.maxChars), String.fromCodePoint(0x1f600)], never);
    assert.deepEqual(fits, [[], []], 'at the limit, and a surrogate pair, sent and read');
});

test('a call of more texts than one request carries is several requests, in order, the answers in the order given', async () => {
    handler = honest([{ surface: 'Alice', category: 'person' }]);
    const before = received.length;
    const texts = Array.from({ length: 2 * NER_MODEL.limits.maxTexts + 3 }, (_, i) => `${'x '.repeat(i)}Alice`);
    const spans = await createNer(config()).detect(texts, never);
    assert.equal(received.length - before, 3);
    assert.deepEqual(received.slice(before).map((r) => (r.body.texts as string[]).length), [NER_MODEL.limits.maxTexts, NER_MODEL.limits.maxTexts, 3]);
    assert.deepEqual(spans.map((s) => s[0].start), texts.map((_, i) => 2 * i));
    assert.deepEqual(await createNer(config()).detect([], never), [], 'no text, no request');
    assert.equal(received.length - before, 3);
});

test('the loopback interface serves as the socket does', async () => {
    const tcp = http.createServer((req, res) => {
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => honest([{ surface: 'Bob', category: 'person' }])(JSON.parse(Buffer.concat(chunks).toString('utf8')), req, res));
    });
    await new Promise<void>((resolve) => tcp.listen(0, '127.0.0.1', resolve));
    try {
        const { port } = tcp.address() as AddressInfo;
        assert.deepEqual(await createNer(config({ endpoint: { port } })).detect(['Bob paid.'], never), [[{ start: 0, end: 3, type: 'PERSON', category: 'person', score: 0.97 }]]);
    } finally {
        tcp.closeAllConnections();
        await new Promise<void>((resolve) => tcp.close(() => resolve()));
    }
});

test('a runtime that does not answer is NerTimedOut at the deadline, in virtual time, and not before', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let arrived: () => void = () => {};
    const got = new Promise<void>((resolve) => { arrived = resolve; });
    handler = (_body, _req, res) => {
        held.push(res);
        arrived();
    };
    const call = createNer(config({ timeoutMs: 20_000 })).detect(['Alice'], never);
    const state: { outcome: unknown } = { outcome: 'pending' };
    const outcome = (): unknown => state.outcome;
    call.then((v) => { state.outcome = v; }, (e: unknown) => { state.outcome = e; });
    await got;
    const flush = async () => { for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve)); };
    t.mock.timers.tick(19_999);
    await flush();
    assert.equal(outcome(), 'pending', 'not before the deadline');
    t.mock.timers.tick(1);
    await flush();
    assert.ok(outcome() instanceof NerTimedOut, `at the deadline: ${String(outcome())}`);
});

const WAITS = { timeout: 20_000 };

test('@lesson the caller\'s signal starts no request past its abort and cuts none in flight: the runtime reads that text to its end whatever its client does, so the call ends with it, NerTimedOut, its answer dropped; an aborted signal sends nothing', WAITS, async () => {
    let arrived: () => void = () => {};
    const got = new Promise<void>((resolve) => { arrived = resolve; });
    let first: http.ServerResponse | null = null;
    handler = (_body, _req, res) => {
        held.push(res);
        first ??= res;
        arrived();
    };
    const before = received.length;
    const stop = new AbortController();
    // Two requests' worth of texts: the runtime's group, and one more.
    const texts = Array.from({ length: NER_MODEL.limits.maxTexts + 1 }, (_, i) => `acme ${i}`);
    const state: { outcome: unknown } = { outcome: 'pending' };
    const outcome = (): unknown => state.outcome;
    const call = createNer(config({ timeoutMs: 600_000 })).detect(texts, stop.signal);
    call.then((v) => { state.outcome = v; }, (e: unknown) => { state.outcome = e; });
    await got;
    stop.abort();
    const flush = async () => { for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve)); };
    await flush();
    assert.equal(outcome(), 'pending', 'the request in flight is let end: the runtime is still reading for it');
    reply(first!, 200, { identity: REPORTED, spans: texts.slice(0, NER_MODEL.limits.maxTexts).map(() => []) });
    await flush();
    assert.ok(outcome() instanceof NerTimedOut, `its answer dropped: ${String(outcome())}`);
    assert.equal(received.length - before, 1, 'and no request past the abort');
    await assert.rejects(createNer(config()).detect(['Alice'], AbortSignal.abort()), NerTimedOut);
    assert.equal(received.length - before, 1, 'an aborted signal sends nothing');
});
