// The rehearsal's counter (counter.ts) on the loopback, a provider's double behind it: closed until one run opens it, once in its life,
// and so after every start; open while that run reads it; each caller's call sent on as it came to its own provider and counted by its
// kind; a call past a cap, or after one that failed, refused before it leaves; a failure known by its status before its body, and by what
// the product's own client reads in a 200; a line a call, whole, with no word of the provider's, no key and no text in it; settings it
// cannot read refused at its start, and its own process, which its settings start and a SIGTERM ends.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request as httpRequest, type IncomingHttpHeaders, type IncomingMessage, type OutgoingHttpHeaders, type ServerResponse } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { connect, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { testAuthority } from '../../packages/masker-wire/src/testing/certificates.ts';
import { ANSWER_LIMIT_BYTES, ApiKey, DEFAULTS, ModelCallRefused, ModelClient } from '../../packages/model-client/src/index.ts';
import { CALLERS, COUNTER_SETTINGS, LEASE_MS, callOf, counterFromEnvironment, startCounter, type Caller, type Counter, type CounterCaps, type Counts } from './counter.ts';

type Suite = { after(fn: () => unknown): void };
type Seen = { readonly path: string; readonly headers: IncomingHttpHeaders; readonly body: string };
type Asked = { readonly input?: readonly string[]; readonly model: string };

const completion = { choices: [{ index: 0, message: { role: 'assistant', content: '{}' }, finish_reason: 'stop' }] };
const vectorsOf = (asked: Asked) => ({ model: asked.model, data: (asked.input ?? []).map((_, index) => ({ index, embedding: [0.1] })) });

/** A provider's double: each request it gets, and its own right answer unless the suite gives another. */
async function provider(t: Suite, said?: (asked: Asked, response: ServerResponse) => void, base = '') {
    const seen: Seen[] = [];
    const server = createServer((request: IncomingMessage, response) => {
        const chunks: Buffer[] = [];
        request.on('data', (chunk: Buffer) => chunks.push(chunk));
        request.on('end', () => {
            const body = Buffer.concat(chunks).toString('utf8');
            seen.push({ path: request.url ?? '', headers: request.headers, body });
            const asked = JSON.parse(body) as Asked;
            if (said !== undefined) { said(asked, response); return; }
            response.writeHead(200, { 'content-type': 'application/json', 'x-request-id': 'req_TEST' });
            response.end(JSON.stringify(asked.input === undefined ? completion : vectorsOf(asked)));
        });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); }));
    return { seen, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}${base}` };
}

const RUN = { run: 'test-run-1', caps: { model: 9, vectors: 9 } };
type Options = { readonly caps?: CounterCaps; readonly now?: () => number; readonly open?: boolean };

/** A counter before a provider, opened for RUN unless the lesson opens it itself, with its lines. */
async function counterBefore(t: Suite, upstream: string | Readonly<Record<Caller, string>>, options: Options = {}) {
    const lines: string[] = [];
    const counter = await startCounter({
        upstream: typeof upstream === 'string' ? { core: upstream, masker: upstream, release: upstream } : upstream, caps: options.caps ?? RUN.caps, tls: null,
        host: '127.0.0.1', port: 0, controlHost: '127.0.0.1', controlPort: 0, log: (l) => lines.push(l), ...(options.now === undefined ? {} : { now: options.now }),
    });
    t.after(() => counter.close());
    if (options.open !== false) assert.equal((await ask(counter, '/open', RUN)).status, 200);
    return { counter, lines };
}

const relayOf = (counter: Counter) => `http://127.0.0.1:${counter.port}`;
const controlOf = (counter: Counter) => `http://127.0.0.1:${counter.controlPort}`;
const KEY = 'Bearer sk-TEST-the-installations-own-key';
const call = (counter: Counter, path: string, body: unknown, signal?: AbortSignal) => fetch(`${relayOf(counter)}${path}`, {
    method: 'POST', headers: { authorization: KEY, 'content-type': 'application/json' }, body: JSON.stringify(body), redirect: 'manual', ...(signal === undefined ? {} : { signal }),
});
const ask = (counter: Counter, path: string, body: unknown) => fetch(`${controlOf(counter)}${path}`, { method: 'POST', body: JSON.stringify(body) });
const read = async (counter: Counter, run = RUN.run) => (await (await fetch(`${controlOf(counter)}/counts?run=${run}`)).json()) as Counts;
const codeOf = async (response: Response) => [response.status, ((await response.json()) as { error: { code: string } }).error.code];

/** A request as any client writes one on its connection, its every header the lesson's: the answer's status, its headers and its text. */
async function raw(counter: Counter, path: string, headers: OutgoingHttpHeaders, body: string) {
    const request = httpRequest(`${relayOf(counter)}${path}`, { method: 'POST', headers });
    request.end(body);
    const [response] = (await once(request, 'response')) as [IncomingMessage];
    return { status: response.statusCode, headers: response.headers, body: await text(response) };
}

/** The lines as the counter wrote them, each one's time held and taken out, and the milliseconds of a call's. */
const written = (lines: readonly string[]) => lines.map((l) => {
    const { at, ms = 0, ...rest } = JSON.parse(l) as Record<string, unknown>;
    assert.ok(Math.abs(Date.parse(String(at)) - Date.now()) < 60_000 && Number.isInteger(ms) && (ms as number) >= 0 && (ms as number) < 60_000, l);
    return rest;
});

const CHAT = '/core/v1/chat/completions';
const VECTORS = '/core/v1/embeddings';
const chat = (format: string) => ({ model: 'TEST-sol', messages: [{ role: 'user', content: 'TEST a masked prompt' }], response_format: { json_schema: { name: format } } });
const embed = (...input: readonly string[]) => ({ model: 'TEST-vectors', input });

test('a counter sends nothing on until a run opens it, and one run opens it once: one started again, and one ended, sends nothing on', async (t) => {
    const p = await provider(t);
    const { counter } = await counterBefore(t, p.url, { open: false });
    assert.deepEqual(await codeOf(await call(counter, CHAT, chat('document_brief'))), [400, 'rehearsal_closed']);
    assert.equal((await ask(counter, '/end', { run: null })).status, 409, "no run's end");
    for (const wrong of [null, {}, { run: 'TEST', caps: RUN.caps }, { run: RUN.run }, { ...RUN, caps: { model: 9 } }, { ...RUN, caps: { model: 0, vectors: 9 } }, { ...RUN, caps: { model: '9', vectors: 9 } }]) {
        assert.equal((await ask(counter, '/open', wrong)).status, 400, JSON.stringify(wrong));
    }
    assert.equal(counter.counts().state, 'closed', 'a run or a cap it cannot read opens nothing');
    const opened = (await (await ask(counter, '/open', RUN)).json()) as Counts;
    assert.deepEqual([opened.state, opened.run, opened.caps, opened.refused.closed], ['open', RUN.run, RUN.caps, 1]);
    assert.equal((await call(counter, CHAT, chat('document_brief'))).status, 200);
    assert.equal((await ask(counter, '/open', RUN)).status, 409, 'its own run again');
    assert.equal((await ask(counter, '/open', { ...RUN, run: 'test-run-2' })).status, 409, 'another run');
    assert.equal((await ask(counter, '/end', { run: 'test-run-2' })).status, 409, "another run's end");
    assert.equal(((await (await ask(counter, '/end', RUN)).json()) as Counts).state, 'ended');
    assert.deepEqual(await codeOf(await call(counter, CHAT, chat('document_brief'))), [400, 'rehearsal_closed']);
    assert.equal((await ask(counter, '/open', RUN)).status, 409, 'an ended counter is opened by none');
    assert.equal(p.seen.length, 1);
    const { counter: again } = await counterBefore(t, p.url, { open: false });
    assert.deepEqual(await codeOf(await call(again, CHAT, chat('document_brief'))), [400, 'rehearsal_closed'], 'started again, before its run knows');
    assert.notEqual(again.counts().counter, counter.counts().counter, 'another counter by its id');
    assert.equal(p.seen.length, 1, 'the provider asked once, by the one opened');
});

test('an open counter sends calls on only while its own run reads it', async (t) => {
    const p = await provider(t);
    let clock = 1_000;
    const { counter } = await counterBefore(t, p.url, { now: () => clock });
    clock += LEASE_MS;
    assert.equal((await call(counter, CHAT, chat('document_brief'))).status, 200, "within its run's last reading");
    clock += 1;
    await read(counter, 'test-run-2');
    await fetch(`${controlOf(counter)}/counts`);
    assert.deepEqual(await codeOf(await call(counter, CHAT, chat('document_brief'))), [400, 'rehearsal_unread'], "past it, another's reading keeping nothing open");
    assert.equal((await read(counter)).refused.unread, 1);
    assert.equal((await call(counter, CHAT, chat('document_brief'))).status, 200, 'read again by its run');
    assert.equal(p.seen.length, 2);
});

test('each call is sent on as it came, to its own caller\'s provider, and counted by its kind, its caller and its format', async (t) => {
    const [core, masker, release] = [await provider(t), await provider(t, undefined, '/gateway/v1/'), await provider(t, undefined, '/v1')];
    const { counter, lines } = await counterBefore(t, { core: core.url, masker: masker.url, release: release.url });
    const first = await call(counter, CHAT, chat('document_brief'));
    assert.deepEqual([first.status, await first.json(), first.headers.get('x-request-id')], [200, completion, 'req_TEST'], "the provider's answer passed on");
    assert.deepEqual(core.seen.map((s) => [s.path, s.headers.authorization, s.body]), [['/v1/chat/completions', KEY, JSON.stringify(chat('document_brief'))]]);
    assert.equal((await call(counter, '/masker/v1/chat/completions', chat('search_answer'))).status, 200);
    assert.equal((await call(counter, '/release/v1/chat/completions', chat('search_answer'))).status, 200);
    assert.equal((await call(counter, VECTORS, embed('TEST a passage', 'TEST another'))).status, 200);
    assert.deepEqual([core, masker, release].map((p) => p.seen.map((s) => s.path)), [['/v1/chat/completions', '/v1/embeddings'], ['/gateway/v1/chat/completions'], ['/v1/chat/completions']],
        "under each base's own path, its version once");
    const { model, vectors, callers, byFormat, pending, failed, refused } = counter.counts();
    assert.deepEqual({ model, vectors, callers, byFormat, pending, failed }, {
        model: 3, vectors: 1, callers: { core: 2, masker: 1, release: 1 }, byFormat: { document_brief: 1, search_answer: 2 }, pending: 0, failed: [],
    });
    assert.ok(Object.values(refused).every((n) => n === 0));
    assert.ok([...lines, JSON.stringify(counter.counts())].every((l) => !/sk-TEST|masked prompt|a passage/.test(l)), 'no key, no prompt, no text in its lines and its counts');
});

test('its start, its opening, each call, each refusal and its end are a line each: what the call was, what it came to, and what is spent', async (t) => {
    const p = await provider(t);
    const { counter, lines } = await counterBefore(t, p.url, { caps: { model: 2, vectors: 1 } });
    await call(counter, CHAT, chat('document_brief'));
    await call(counter, '/masker/v1/chat/completions', { model: 'TEST a name of words', response_format: { json_schema: { name: 'words, and no format' } } });
    await call(counter, VECTORS, embed('TEST'));
    await call(counter, '/release/v1/chat/completions', chat('search_answer'));
    await call(counter, '/core/v1/files', {});
    await ask(counter, '/end', RUN);
    const caps = { model: 2, vectors: 1 };
    const origin = new URL(p.url).origin;
    const named = { caller: 'core', kind: 'model', model: 'TEST-sol', format: 'document_brief' };
    assert.deepEqual(written(lines), [
        { state: 'closed', caps, upstream: { core: origin, masker: origin, release: origin }, spent: { model: 0, vectors: 0 } },
        { state: 'open', run: RUN.run, caps, spent: { model: 0, vectors: 0 } },
        { ...named, status: 200, spent: { model: 1, vectors: 0 } },
        { caller: 'masker', kind: 'model', model: null, format: null, status: 200, spent: { model: 2, vectors: 0 } },
        { caller: 'core', kind: 'vectors', model: 'TEST-vectors', format: null, status: 200, spent: { model: 2, vectors: 1 } },
        { ...named, caller: 'release', format: 'search_answer', refused: 'cap', status: 400, spent: { model: 2, vectors: 1 } },
        { refused: 'no_model_path', status: 404, spent: { model: 2, vectors: 1 } },
        { state: 'ended', run: RUN.run, spent: { model: 2, vectors: 1 } },
    ]);
    assert.deepEqual(counter.counts().byFormat, { document_brief: 1 });
    const failing = await provider(t, json(500, {}));
    const other = await counterBefore(t, failing.url);
    await call(other.counter, CHAT, chat('document_brief'));
    assert.deepEqual(written(other.lines).at(-1), { ...named, status: 500, failed: 'retry', spent: { model: 1, vectors: 0 } });
});

test("a call's own headers reach its provider, its connection's do not, and an idle connection is its caller's to close", async (t) => {
    const p = await provider(t);
    const { counter } = await counterBefore(t, p.url);
    const own = { authorization: KEY, 'content-type': 'application/json', accept: 'application/json', 'x-test-own': 'TEST' };
    const connection = { connection: 'keep-alive, te', 'keep-alive': 'timeout=9', te: 'trailers', 'proxy-authorization': 'TEST', 'accept-encoding': 'x-test', expect: '100-continue' };
    const answered = await raw(counter, CHAT, { ...own, ...connection }, JSON.stringify(chat('document_brief')));
    assert.deepEqual([answered.status, answered.body, answered.headers['keep-alive']], [200, JSON.stringify(completion), undefined], 'it names no time of its own');
    const { host, 'accept-encoding': encoding, ...sent } = p.seen[0]?.headers ?? {};
    assert.deepEqual([host, encoding === 'x-test', Object.entries(own).every(([name, value]) => sent[name] === value)], [new URL(p.url).host, false, true]);
    for (const name of ['keep-alive', 'te', 'proxy-authorization', 'expect']) assert.equal(sent[name], undefined, name);
});

test('a call past a cap is refused before it leaves, the lower of the installation\'s cap and the run\'s', async (t) => {
    const p = await provider(t);
    const { counter } = await counterBefore(t, p.url, { caps: { model: 2, vectors: 99 }, open: false });
    assert.deepEqual(((await (await ask(counter, '/open', { run: RUN.run, caps: { model: 50, vectors: 1 } })).json()) as Counts).caps, { model: 2, vectors: 1 });
    for (let n = 0; n < 2; n++) assert.equal((await call(counter, CHAT, chat('document_brief'))).status, 200);
    assert.deepEqual(await codeOf(await call(counter, CHAT, chat('document_brief'))), [400, 'rehearsal_cap']);
    assert.equal((await call(counter, VECTORS, embed('TEST'))).status, 200, "the other kind's cap its own");
    assert.deepEqual(await codeOf(await call(counter, VECTORS, embed('TEST'))), [400, 'rehearsal_cap']);
    assert.deepEqual([p.seen.length, counter.counts().refused.cap, counter.counts().model, counter.counts().vectors], [3, 2, 2, 1]);
});

test('a refusal is known by its status: with its body still to come, nothing more is sent on', async (t) => {
    let finish = () => {};
    const p = await provider(t, (_asked, response) => {
        response.writeHead(429, { 'content-type': 'application/json' });
        response.write('{"error":');
        finish = () => { response.end('{"code":"insufficient_quota"}}'); };
    });
    const { counter } = await counterBefore(t, p.url);
    const limited = call(counter, CHAT, chat('document_brief'));
    while (counter.counts().failed.length === 0) await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual([counter.counts().pending, counter.counts().failed.map(({ status, why }) => [status, why])], [1, [[429, 'retry']]], 'its answer still to come');
    assert.deepEqual(await codeOf(await call(counter, VECTORS, embed('TEST'))), [400, 'rehearsal_stopped']);
    finish();
    assert.equal((await limited).status, 429, 'passed on as it came');
    assert.deepEqual([counter.counts().pending, counter.counts().failed.map(({ status, why }) => [status, why])], [0, [[429, 'deferred insufficient_quota']]], 'one failure, what its body says once it came');
    assert.equal(p.seen.length, 1);
});

/** Each answer the product gets nothing of: what the provider does, the call, and the failure's status and words. */
const json = (status: number, body: unknown) => (_asked: Asked, response: ServerResponse) => { response.writeHead(status, { 'content-type': 'application/json' }); response.end(typeof body === 'string' ? body : JSON.stringify(body)); };
const UNUSABLE: Readonly<Record<string, readonly [(asked: Asked, response: ServerResponse) => void, 'model' | 'vectors', number | null, string | RegExp]>> = {
    'an error': [json(500, { error: { code: 'server_error' } }), 'model', 500, 'retry'],
    'a credential refused': [json(401, { error: { code: 'invalid_api_key' } }), 'vectors', 401, 'configuration'],
    'a redirect, not followed': [(_asked, response) => { response.writeHead(302, { location: 'http://127.0.0.1:9/elsewhere' }); response.end(); }, 'model', 302, 'configuration'],
    'a success holding an error': [json(200, { error: { code: 'insufficient_quota' } }), 'model', 200, 'deferred insufficient_quota'],
    'a success that is no JSON': [json(200, 'TEST not json'), 'model', 200, 'retry'],
    'a success of nothing': [json(200, 'null'), 'vectors', 200, 'retry'],
    'an empty success': [json(200, ''), 'model', 200, 'retry'],
    'a success of no body': [(_asked, response) => { response.writeHead(204); response.end(); }, 'model', 204, 'retry'],
    'a completion with no choice': [json(200, { choices: [] }), 'model', 200, 'retry'],
    'a filtered completion': [json(200, { choices: [{ finish_reason: 'content_filter', message: {} }] }), 'model', 200, 'refused content_filter'],
    "the model's refusal": [json(200, { choices: [{ finish_reason: 'stop', message: { refusal: 'TEST I cannot' } }] }), 'model', 200, 'refused refusal'],
    "another model's vectors": [json(200, { model: 'TEST-another', data: [{ index: 0, embedding: [0.1] }] }), 'vectors', 200, 'refused'],
    'a vector short': [json(200, { model: 'TEST-vectors', data: [] }), 'vectors', 200, 'retry not_a_vector_each'],
    'an answer cut': [(_asked, response) => { response.writeHead(200, { 'content-length': '99' }); response.write('{'); setImmediate(() => response.destroy()); }, 'model', 200, /^(UND_ERR_[A-Z_]+|ECONNRESET)$/],
    'no answer': [(_asked, response) => { response.destroy(); }, 'model', null, /^(UND_ERR_[A-Z_]+|ECONNRESET)$/],
};

for (const [name, [said, kind, status, why]] of Object.entries(UNUSABLE)) {
    test(`a call that failed ends the run's calls: ${name}`, async (t) => {
        const p = await provider(t, said);
        const { counter } = await counterBefore(t, p.url);
        await (await call(counter, kind === 'model' ? CHAT : VECTORS, kind === 'model' ? chat('document_brief') : embed('TEST'))).arrayBuffer().catch(() => {});
        assert.deepEqual(counter.counts().failed.map((f) => [f.kind, f.caller, f.status]), [[kind, 'core', status]]);
        if (typeof why === 'string') assert.equal(counter.counts().failed[0]?.why, why);
        else assert.match(counter.counts().failed[0]?.why ?? '', why);
        for (const path of [CHAT, '/release/v1/embeddings']) assert.deepEqual(await codeOf(await call(counter, path, chat('document_brief'))), [400, 'rehearsal_stopped']);
        assert.deepEqual([p.seen.length, counter.counts().refused.stopped, counter.counts().pending], [1, 2, 0]);
    });
}

test('an answer as long as the product reads is passed on whole; one past it fails its call, and a request past it is none', async (t) => {
    const padded = (length: number) => Buffer.concat([Buffer.from(JSON.stringify(completion))], length).fill(' ', JSON.stringify(completion).length);
    let length = ANSWER_LIMIT_BYTES;
    const p = await provider(t, (_asked, response) => { response.writeHead(200); response.end(padded(length)); });
    const { counter } = await counterBefore(t, p.url);
    assert.equal((await (await call(counter, CHAT, chat('document_brief'))).arrayBuffer()).byteLength, ANSWER_LIMIT_BYTES);
    assert.notEqual(await raw(counter, CHAT, {}, ' '.repeat(ANSWER_LIMIT_BYTES + 1)).then((answered) => answered.status, () => null), 200);
    assert.deepEqual([counter.counts().failed, counter.counts().refused.no_model_path, p.seen.length], [[], 1, 1]);
    length += 1;
    assert.equal(await (await call(counter, CHAT, chat('document_brief'))).text(), '');
    assert.deepEqual(counter.counts().failed, [{ kind: 'model', caller: 'core', status: 200, why: 'retry past_its_bound' }]);
});

test('a call the counter cannot read is sent on as it came, and its answer held to none; a caller cut in its body is none', async (t) => {
    const seen: string[] = [];
    const server = createServer((request, response) => { void text(request).then((body) => { seen.push(body); response.end(JSON.stringify(completion)); }); });
    await once(server.listen(0, '127.0.0.1'), 'listening');
    t.after(() => { server.close(); server.closeAllConnections(); });
    const { counter } = await counterBefore(t, `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
    const cut = connect(counter.port, '127.0.0.1');
    cut.write(`POST ${CHAT} HTTP/1.1\r\nhost: TEST\r\ncontent-length: 9\r\n\r\n{`);
    await new Promise((resolve) => setTimeout(resolve, 20));
    cut.destroy();
    await once(cut, 'close');
    assert.equal((await raw(counter, CHAT, {}, 'TEST not json')).status, 200);
    assert.deepEqual([seen, counter.counts().model, counter.counts().failed], [['TEST not json'], 1, [{ kind: 'model', caller: 'core', status: 200, why: 'a call of another form' }]]);
});

test('a counter whose port another holds does not start, and one stopped ends the call still under way', async (t) => {
    const p = await provider(t, () => {});
    const { counter } = await counterBefore(t, p.url);
    await assert.rejects(startCounter({ upstream: { core: p.url, masker: p.url, release: p.url }, caps: RUN.caps, tls: null, host: '127.0.0.1', port: counter.port, controlHost: '127.0.0.1', controlPort: 0, log: () => {} }), { code: 'EADDRINUSE' });
    const under = assert.rejects(call(counter, CHAT, chat('document_brief')));
    while (p.seen.length === 0) await new Promise((resolve) => setImmediate(resolve));
    await counter.close();
    await under;
});

test('a provider nothing reaches, and a caller that left before its answer, each failed', async (t) => {
    const gone = createServer();
    await new Promise<void>((resolve) => gone.listen(0, '127.0.0.1', resolve));
    const port = (gone.address() as AddressInfo).port;
    await new Promise<void>((resolve) => gone.close(() => resolve()));
    const { counter: lost } = await counterBefore(t, `http://127.0.0.1:${port}`);
    assert.deepEqual(await codeOf(await call(lost, VECTORS, embed('TEST'))), [502, 'rehearsal_unanswered']);
    assert.deepEqual(lost.counts().failed.map(({ status, why }) => [status, why]), [[null, 'ECONNREFUSED']]);
    const { counter: barred } = await counterBefore(t, 'http://127.0.0.1:9');
    assert.deepEqual(await codeOf(await call(barred, VECTORS, embed('TEST'))), [502, 'rehearsal_unanswered']);
    assert.deepEqual(barred.counts().failed.map(({ status, why }) => [status, why]), [[null, 'unreachable']], 'a port no request goes to: no code of the system says it');
    const p = await provider(t, () => {});
    const { counter } = await counterBefore(t, p.url);
    const leaving = new AbortController();
    const left = call(counter, CHAT, chat('document_brief'), leaving.signal);
    while (p.seen.length === 0) await new Promise((resolve) => setImmediate(resolve));
    assert.equal((await read(counter)).pending, 1);
    leaving.abort();
    await assert.rejects(left);
    while (counter.counts().pending > 0) await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(counter.counts().failed.map(({ status, why }) => [status, why]), [[null, 'caller_left']]);
});

test("no word of the provider's is written: a code, a type and a message of its own appear in no line and no reading", async (t) => {
    const sentinel = 'gb_sentinel_0f1e2d3c4b5a';
    const p = await provider(t, json(400, { error: { code: sentinel, type: sentinel, param: sentinel, message: `TEST ${sentinel}` } }));
    const { counter, lines } = await counterBefore(t, p.url);
    assert.match(await (await call(counter, CHAT, chat('document_brief'))).text(), new RegExp(sentinel), 'the product gets its answer as it came');
    const said = [...lines, JSON.stringify(await read(counter))].join('\n');
    assert.match(said, /"why":"refused"/);
    assert.doesNotMatch(said, new RegExp(sentinel));
});

test("the product's own client reads the counter's refusal as one that lasts, and asks once", async (t) => {
    const p = await provider(t);
    const { counter } = await counterBefore(t, p.url, { open: false });
    const client = new ModelClient({ settings: { ...DEFAULTS, baseUrl: `${relayOf(counter)}/core`, apiKey: new ApiKey('TEST-key-of-the-installation') } });
    await assert.rejects(client.chat({ model: 'TEST-sol', messages: [] }, { purpose: 'search', project: null }), (e) => e instanceof ModelCallRefused && e.code === 'rehearsal_closed');
    assert.equal(counter.counts().refused.closed, 1);
});

test('a path that is no model call is refused, and the two ports answer their own requests alone', async (t) => {
    const p = await provider(t);
    const { counter } = await counterBefore(t, p.url);
    assert.deepEqual(CALLERS.map((c) => callOf(`/${c}/v1/chat/completions`)), CALLERS.map((caller) => ({ caller, kind: 'model', path: 'v1/chat/completions' })));
    for (const path of ['/v1/chat/completions', '/core/v1/files', '/core/v1/embeddings?x=1', '/other/v1/embeddings', '/core/v1/constructor', '/core/constructor', '/', '/counts', '/open']) {
        assert.equal(callOf(path), null, path);
        assert.deepEqual(await codeOf(await call(counter, path, chat('document_brief'))), [404, 'rehearsal_no_model_path'], path);
    }
    assert.equal((await fetch(`${relayOf(counter)}${CHAT}`)).status, 404, 'a GET is no call');
    assert.deepEqual([p.seen.length, (await read(counter)).refused.no_model_path], [0, 10]);
    assert.equal((await ask(counter, '/caps', { model: 9 })).status, 404, "the control's port changes nothing else");
    assert.equal((await ask(counter, CHAT, chat('document_brief'))).status, 404, 'nor sends a call on');
});

test('the counter starts from its settings, over TLS, and refuses one it cannot read by its name alone', async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'gb-counter-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const authority = testAuthority();
    const identity = authority.issue('counter.test.invalid');
    const [cert, key] = [join(dir, 'tls.crt'), join(dir, 'tls.key')];
    writeFileSync(cert, identity.cert);
    writeFileSync(key, identity.key);
    const free = async () => { const s = createServer(); await new Promise<void>((resolve) => s.listen(0, '127.0.0.1', resolve)); const { port } = s.address() as AddressInfo; await new Promise<void>((resolve) => s.close(() => resolve())); return String(port); };
    const S = COUNTER_SETTINGS;
    const given = {
        [S.upstream]: 'https://api.test.invalid/v1', [S.releaseUpstream]: 'https://gateway.test.invalid/openai/v1', [S.capModel]: '120', [S.capVectors]: '80',
        [S.cert]: cert, [S.key]: key, [S.port]: await free(), [S.controlPort]: await free(),
    };
    // As its pod runs it (deploy/rehearsal/counter.yaml): its process, its lines on its output, its end at a SIGTERM.
    const starts = `const { counterFromEnvironment } = await import(${JSON.stringify(join(import.meta.dirname, 'counter.ts'))}); const counter = counterFromEnvironment(process.env); process.once('SIGTERM', async () => (await counter).close()); await counter;`;
    const started = async (settings: Readonly<Record<string, string>>) => {
        const child = spawn(process.execPath, ['--input-type=module', '--eval', starts], { env: { PATH: process.env.PATH, TZ: 'UTC', ...settings }, stdio: ['ignore', 'pipe', 'inherit'] });
        t.after(() => child.kill('SIGKILL'));
        const [first] = (await once(child.stdout, 'data')) as [Buffer];
        return { line: JSON.parse(String(first)) as { upstream: unknown }, end: async () => { child.kill('SIGTERM'); return (await once(child, 'exit'))[0] as number; } };
    };
    const { line, end } = await started(given);
    assert.deepEqual(line.upstream, { core: 'https://api.test.invalid', masker: 'https://api.test.invalid', release: 'https://gateway.test.invalid' });
    assert.deepEqual((await (await fetch(`http://127.0.0.1:${given[S.controlPort]}/counts`)).json() as Counts).caps, { model: 120, vectors: 80 });
    const asked = httpsRequest({ host: '127.0.0.1', port: given[S.port], path: CHAT, method: 'POST', ca: authority.ca, servername: 'counter.test.invalid', agent: false });
    asked.end('{}');
    const [response] = (await once(asked, 'response')) as [IncomingMessage];
    assert.match(await text(response), /rehearsal_closed/, 'over TLS, its certificate the one given');
    assert.equal(await end(), 0);
    const { [S.releaseUpstream]: _none, ...alone } = { ...given, [S.upstream]: 'http://127.0.0.1:9/' };
    const other = await started(alone);
    assert.deepEqual(other.line.upstream, { core: 'http://127.0.0.1:9', masker: 'http://127.0.0.1:9', release: 'http://127.0.0.1:9' }, 'the release at the one address where none is its own');
    assert.equal(await other.end(), 0);
    const wrong: readonly (readonly [string, string | undefined])[] = [
        [S.upstream, undefined], [S.upstream, 'api.test.invalid'], [S.upstream, 'http://api.test.invalid/v1'], [S.upstream, 'https://TEST-secret@api.test.invalid/'], [S.upstream, 'https://:TEST-secret@api.test.invalid/'],
        [S.upstream, 'https://api.test.invalid/?k=TEST-secret'], [S.upstream, 'https://api.test.invalid/#TEST-secret'], [S.releaseUpstream, 'ftp://gateway.test.invalid'], [S.releaseUpstream, 'ftp://127.0.0.1'], [S.capModel, undefined], [S.capModel, '0'], [S.capModel, '1e3'], [S.capVectors, '-1'], [S.cert, undefined], [S.key, undefined],
        [S.port, '0'], [S.controlPort, '65536'],
    ];
    for (const [name, value] of wrong) {
        await assert.rejects(counterFromEnvironment({ ...given, [name]: value }), (e: Error) => e.message.startsWith(`${name}: `) && !e.message.includes('TEST-secret'), `${name}=${String(value)}`);
    }
});
