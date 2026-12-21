// The final proof's recording relay (relay.ts) before OpenAI's double: what crosses it forwarded whole both ways, to its own upstream
// alone whatever its target names, each exchange a record of what the request held and how it was answered, and never a header -- the
// provider's key travels in one --, nor a body that holds a run of the credential its request carried, nor a credential the product mints.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request as httpRequest, type IncomingHttpHeaders } from 'node:http';
import { brotliCompressSync, deflateSync, gzipSync } from 'node:zlib';
import { chatAnswer, openaiDouble } from '../../packages/model-client/src/testing/openaiDouble.ts';
import { OPENING_KEPT, ReleaseOpenings, recordingRelay, withoutCredentials, type Exchange } from './relay.ts';

const KEY = 'sk-TEST-relay-Qx7Vb2Lm9Pz4Rt6Wn8Ks3Hd5Jc1Fy0Ge';

// @lesson -- red with a header kept in a record, or a request's body or its answer changed on the way (relay.ts, recordingRelay): the
// provider's key in the proof's records, or the product answered otherwise than the provider answered it.
test('@lesson the relay forwards each request whole and its answer whole back, its path under the provider\'s own, and records the request\'s body and the answer\'s status, never a header', async (t) => {
    const double = await openaiDouble(() => chatAnswer('{"text":"TEST answered"}'));
    t.after(() => double.close());
    const records: Exchange[] = [];
    const relay = await recordingRelay({ upstream: double.url, keep: 'both', record: (e) => records.push(e) });
    t.after(() => relay.close());
    assert.ok(relay.url.endsWith('/v1'), 'its base repeats the provider\'s path');
    const body = JSON.stringify({ model: 'TEST-answer', messages: [{ role: 'user', content: 'TEST [PERSON_0123456789abcdef] asked' }] });
    const answer = await fetch(`${relay.url}/chat/completions`, { method: 'POST', headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json' }, body });
    assert.equal(answer.status, 200);
    assert.equal(((await answer.json()) as { choices: Array<{ message: { content: string } }> }).choices[0]!.message.content, '{"text":"TEST answered"}');
    assert.deepEqual([double.requests.length, double.requests[0]!.path, double.requests[0]!.headers.authorization, JSON.stringify(double.requests[0]!.body)],
        [1, '/v1/chat/completions', `Bearer ${KEY}`, body], 'forwarded whole, its key with it');
    assert.equal(records.length, 1);
    assert.deepEqual([records[0]!.path, records[0]!.request, records[0]!.status], ['/v1/chat/completions', body, 200]);
    assert.ok(!JSON.stringify(records).includes(KEY.slice(3, 15)), 'no record holds the key');
    assert.ok(!Object.keys(records[0]!).some((member) => /header/i.test(member)), 'no record holds a header');
});

type Received = { readonly method: string; readonly target: string; readonly headers: IncomingHttpHeaders; readonly body: string };

/** A server on the loopback that keeps each request it receives and answers 200, its name the body. */
async function receiving(t: TestContext, name: string): Promise<{ readonly host: string; readonly received: Received[] }> {
    const received: Received[] = [];
    const server = createServer((request, response) => {
        const chunks: Buffer[] = [];
        request.on('data', (chunk: Buffer) => chunks.push(chunk));
        request.on('end', () => {
            received.push({ method: request.method ?? '', target: request.url ?? '', headers: request.headers, body: Buffer.concat(chunks).toString('utf8') });
            response.end(name);
        });
    });
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    t.after(() => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }));
    return { host: `127.0.0.1:${(server.address() as { port: number }).port}`, received };
}

/** A request whose target goes as it is written, where fetch would write a path of its own, and its answer. */
const asked = (relay: string, method: string, target: string, headers: Record<string, string>, body = ''): Promise<{ readonly status: number | undefined; readonly type: string | undefined; readonly text: string }> => new Promise((resolve, reject) => {
    const request = httpRequest({ host: '127.0.0.1', port: new URL(relay).port, agent: false, method, path: target, headers: { ...headers, 'content-length': Buffer.byteLength(body) } }, (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => resolve({ status: response.statusCode, type: response.headers['content-type'], text: Buffer.concat(chunks).toString('utf8') }));
        response.on('error', reject);
    });
    request.on('error', reject);
    request.end(body);
});

// @lesson -- red with a request sent where its target says (relay.ts, addressAt): one that names a host, whole or after two slashes, sent
// there with the header that carries the provider's key; or with it refused unsaid, or its target, which may hold a credential, recorded.
test('@lesson a request whose target is no path of the upstream is answered 400 and sent nowhere, its record saying so with neither its target nor a header', async (t) => {
    const [upstream, other] = [await receiving(t, 'TEST upstream'), await receiving(t, 'TEST other')];
    const records: Exchange[] = [];
    const relay = await recordingRelay({ upstream: `http://${upstream.host}/v1`, keep: 'both', record: (e) => records.push(e) });
    t.after(() => relay.close());
    const targets = [
        ['two slashes and another host', 'GET', `//${other.host}/v1/x?code=TEST-code`], ['another server\'s whole address', 'POST', `http://${other.host}/v1/x?code=TEST-code`],
        ['a slash, a backslash and another host', 'GET', `/\\${other.host}/v1/x?code=TEST-code`], ['another host with a name and a password', 'GET', `//TEST-name:TEST-code@${other.host}/v1/x`],
        ['the upstream\'s own whole address', 'GET', `http://${upstream.host}/v1/x?code=TEST-code`], ['the server whole, no path', 'OPTIONS', '*'],
    ] as const;
    const came: unknown[] = [];
    for (const [what, method, target] of targets) {
        const answer = await asked(relay.url, method, target, { authorization: `Bearer ${KEY}` }, method === 'POST' ? '{"TEST":"body"}' : '');
        came.push([what, answer.status, answer.type, /ask for a path/u.test(answer.text), other.received.splice(0).length, upstream.received.splice(0).length]);
    }
    assert.deepEqual(came, targets.map(([what]) => [what, 400, 'text/plain; charset=utf-8', true, 0, 0]), 'its answer says what to ask for; the other server and the upstream receive nothing');
    assert.deepEqual(records.map(({ at: _, ms: __, ...record }) => record), targets.map(([, method]) => ({
        method, path: '', status: 400, request: '', response: null, refused: 'a target that is no path of the upstream',
    })));
    for (const held of [KEY.slice(3, 15), 'TEST-code', other.host]) assert.ok(!JSON.stringify(records).includes(held), `no record holds ${held}`);
});

// @lesson -- red with an ordinary request changed on the way to the upstream (relay.ts, addressAt, recordingRelay): its method, its path, a
// query that holds an address or a host's two slashes, its body or a header but the hop's own; or with a path past the first refused.
test('@lesson a request for a path of the upstream arrives whole, its method, its path, its query, its body and its headers but the hop\'s, and is recorded so', async (t) => {
    const upstream = await receiving(t, 'TEST upstream');
    const records: Exchange[] = [];
    const relay = await recordingRelay({ upstream: `http://${upstream.host}/v1`, keep: 'both', record: (e) => records.push(e) });
    t.after(() => relay.close());
    const body = '{"TEST":"£ asked"}';
    const targets = [['PUT', '/v1/spaces/a%2Fb//c?q=a%20b&from=http://127.0.0.1:1/x'], ['DELETE', '/v1'], ['POST', '/'], ['PATCH', '/?q=//127.0.0.1:1/x']] as const;
    for (const [method, target] of targets) {
        const answer = await asked(relay.url, method, target, { authorization: `Bearer ${KEY}`, 'content-type': 'application/json', 'x-test': 'TEST', te: 'trailers' }, body);
        assert.deepEqual([answer.status, answer.text], [200, 'TEST upstream'], target);
    }
    assert.deepEqual(upstream.received, targets.map(([method, target]) => ({
        method, target, body,
        headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json', 'x-test': 'TEST', 'content-length': String(Buffer.byteLength(body)), host: upstream.host, connection: 'keep-alive' },
    })));
    assert.deepEqual(records.map(({ at: _, ms: __, ...record }) => record), targets.map(([method, path]) => ({ method, path, status: 200, request: body, response: 'TEST upstream' })));
});

// @lesson -- red with a release's opening kept in a record (relay.ts, ReleaseOpenings): the masker's random value, which no core may read,
// written to the proof's files; red with an opening twice, or one that stands twice in its request, recorded as checked.
test('@lesson a release\'s opening is checked in memory, its record holding its mark alone: once in its request, and no earlier release\'s; the provider receives it whole', async (t) => {
    const double = await openaiDouble(() => chatAnswer('{"text":"TEST answered"}'));
    t.after(() => double.close());
    const records: Exchange[] = [];
    const openings = new ReleaseOpenings();
    const relay = await recordingRelay({ upstream: double.url, keep: 'both', record: (e) => records.push(e), openings });
    t.after(() => relay.close());
    const opening = `${'Q'.repeat(42)}w`;
    const send = (content: string) => fetch(`${relay.url}/chat/completions`, { method: 'POST', headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'TEST-release', messages: [{ role: 'user', content }] }) });
    for (const content of [`${opening}\nThe question: TEST`, `${opening}\nThe question: TEST again`, `${'R'.repeat(43)}\nTEST ${'R'.repeat(43)}`]) assert.equal((await send(content)).status, 200);
    await send('TEST no release');
    assert.deepEqual(records.map((r) => r.opening), [{ once: true, unique: true }, { once: true, unique: false }, { once: false, unique: true }, undefined]);
    assert.ok(records.every((r) => !r.request.includes(opening) && !r.request.includes('R'.repeat(43))), 'no record holds an opening');
    assert.equal(JSON.parse(records[0]!.request).messages[0].content, `${OPENING_KEPT}\nThe question: TEST`);
    assert.equal(JSON.stringify(double.requests[0]!.body).includes(opening), true, 'the provider receives it as the masker sent it');
    assert.deepEqual([...openings.seen].length, 2, 'held in memory for the run\'s check of what the core reads');
});

// @lesson -- red with a record written whatever it holds (relay.ts, recordingRelay): a body that echoes the request's credential written
// to the proof's records; or the record dropped unsaid, its request escaping every check.
test('@lesson a record that holds a run of the credential its request carried keeps no body and says why, the request still answered', async (t) => {
    const double = await openaiDouble(() => chatAnswer('TEST'));
    t.after(() => double.close());
    const records: Exchange[] = [];
    const relay = await recordingRelay({ upstream: double.url, keep: 'requests', record: (e) => records.push(e) });
    t.after(() => relay.close());
    const answer = await fetch(`${relay.url}/chat/completions?TEST=${KEY.slice(0, 20)}`, { method: 'POST', headers: { authorization: `Bearer ${KEY}` }, body: JSON.stringify({ echo: KEY.slice(0, 20) }) });
    assert.equal(answer.status, 200);
    await answer.arrayBuffer();
    assert.deepEqual(records.map((e) => [e.path, e.request, e.response, e.refused]), [['/v1/chat/completions', '', null, 'a run of its request\'s credential']],
        'its bodies and its query left out, its refusal said');
    assert.ok(!JSON.stringify(records).includes(KEY.slice(3, 15)));
    await (await fetch(`${relay.url}/chat/completions`, { method: 'POST', headers: { authorization: `Bearer ${KEY}` }, body: '{"echo":"TEST"}' })).arrayBuffer();
    assert.deepEqual([records.length, records[1]!.request, records[1]!.refused], [2, '{"echo":"TEST"}', undefined], 'the control: an ordinary body recorded');
});

// @lesson -- red with a body recorded as it came (relay.ts, withoutCredentials): an API key, a session's bearer or a host's tokens the
// product mints kept in the proof's records, which go to its evidence.
test('@lesson a credential the product mints or is sent is written [REDACTED] in the record: a JSON member, a form\'s field, a query\'s', () => {
    assert.equal(withoutCredentials('{"keyId":"key_TEST","apiKey":"gbk_TEST_x","nested":[{"bearer":"gbs_TEST","refresh_token":"gbr_TEST"}]}'),
        '{"keyId":"key_TEST","apiKey":"[REDACTED]","nested":[{"bearer":"[REDACTED]","refresh_token":"[REDACTED]"}]}');
    assert.equal(withoutCredentials('grant_type=authorization_code&code=TEST1&code_verifier=TEST2&client_id=TEST3'),
        'grant_type=authorization_code&code=[REDACTED]&code_verifier=[REDACTED]&client_id=TEST3');
    assert.equal(withoutCredentials('{"model":"TEST","messages":[{"content":"TEST token of thanks"}]}'), '{"model":"TEST","messages":[{"content":"TEST token of thanks"}]}', 'a body of none as it came, byte for byte');
    assert.equal(withoutCredentials('TEST plain text'), 'TEST plain text');
    assert.equal(withoutCredentials('%E0%A4%A=TEST&code=TEST1'), '%E0%A4%A=TEST&code=[REDACTED]', 'a field\'s name that decodes to none, read as it came');
    assert.equal(withoutCredentials('{"providerToken":"TEST1","expiresAt":"TEST2"}'), '{"providerToken":"[REDACTED]","expiresAt":"TEST2"}', 'the CLI\'s session exchange');
});

// @lesson -- red with an answer recorded as its bytes came (relay.ts, recordingRelay, decoded): a provider's gzip, br or deflate answer kept
// as bytes no one reads, its usage lost; or with the answer forwarded decoded, the product handed a body its encoding does not describe.
for (const [coding, encode] of [['gzip', gzipSync], ['br', brotliCompressSync], ['deflate', deflateSync]] as const) test(`@lesson an answer its encoding compressed is forwarded as it came and recorded decoded: ${coding}`, async (t) => {
    const answer = JSON.stringify({ usage: { prompt_tokens: 12, completion_tokens: 3 } });
    const upstream = createServer((_, response) => {
        response.writeHead(200, { 'content-type': 'application/json', 'content-encoding': coding });
        response.end(encode(answer));
    });
    await new Promise<void>((resolve) => { upstream.listen(0, '127.0.0.1', resolve); });
    t.after(() => new Promise<void>((resolve) => { upstream.close(() => resolve()); }));
    const records: Exchange[] = [];
    const relay = await recordingRelay({ upstream: `http://127.0.0.1:${(upstream.address() as { port: number }).port}/v1`, keep: 'both', record: (e) => records.push(e) });
    t.after(() => relay.close());
    const forwarded = await fetch(`${relay.url}/chat/completions`, { method: 'POST', body: '{}' });
    assert.deepEqual([forwarded.headers.get('content-encoding'), await forwarded.text()], [coding, answer], 'forwarded as it came, its encoding said');
    assert.deepEqual(records.map((e) => e.response), [answer], 'recorded decoded');
});

// @lesson -- red with a credential kept in a record's query, request or answer (relay.ts, recordingRelay): a code, a password or a token
// the product minted, written to the proof's records as it crossed the relay.
test('@lesson through the relay, a credential in a request\'s query, in its body and in its answer is recorded [REDACTED], the bytes forwarded as they came', async (t) => {
    const upstream = createServer((_, response) => {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end('{"access_token":"TEST-minted","expires_in":60}');
    });
    await new Promise<void>((resolve) => { upstream.listen(0, '127.0.0.1', resolve); });
    t.after(() => new Promise<void>((resolve) => { upstream.close(() => resolve()); }));
    const records: Exchange[] = [];
    const relay = await recordingRelay({ upstream: `http://127.0.0.1:${(upstream.address() as { port: number }).port}/v1`, keep: 'both', record: (e) => records.push(e) });
    t.after(() => relay.close());
    const answer = await fetch(`${relay.url}/token?code=TEST-code&state=TEST`, { method: 'POST', body: '{"password":"TEST-pass","providerToken":"TEST-provider"}' });
    assert.equal(await answer.text(), '{"access_token":"TEST-minted","expires_in":60}', 'forwarded as it came');
    assert.deepEqual(records.map((e) => [e.path, e.request, e.response]), [['/v1/token?code=[REDACTED]&state=TEST',
        '{"password":"[REDACTED]","providerToken":"[REDACTED]"}', '{"access_token":"[REDACTED]","expires_in":60}']]);
});
