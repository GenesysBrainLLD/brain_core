// The relay a lesson puts before a core (lyingCore.ts), where it cannot pass a request on: before a port nothing listens at, before a core
// that cuts its answer, and asked for a body that cannot be written. No core and no masker.
//
// @lesson -- red where a request the core never answered is answered otherwise than 502, its error's words in plain text; where an answer
// already begun is given a second head, which throws past every handler, or ended as one whole; or where the relay answers nothing after.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { closedPort } from '../../watch/testing/closedPort.ts';
import { relayOf } from './lyingCore.ts';

/** What a client of the relay gets: the answer's status, type and text, or `cut` where it comes to no end. */
const got = async (url: string, body?: string) => {
    try {
        const answer = await fetch(url, { signal: AbortSignal.timeout(5_000), ...(body === undefined ? {} : { method: 'POST', body }) });
        return [answer.status, answer.headers.get('content-type'), await answer.text()];
    } catch (error) {
        return (error as Error).name === 'TimeoutError' ? 'no end within 5 s' : 'cut';
    }
};

test('@lesson a request whose core does not answer is answered 502, the error\'s words in plain text', async (t) => {
    const relay = await relayOf(t, `http://127.0.0.1:${await closedPort(t)}`);
    assert.deepEqual(await got(`${relay.url}/v1/TEST`), [502, 'text/plain; charset=utf-8', 'TypeError: fetch failed']);
});

test('@lesson an answer already begun is cut where the rest of it fails, never ended as one whole; the next request is answered', async (t) => {
    const core = createServer((request, response) => {
        response.writeHead(200, { 'content-type': 'application/json', 'content-length': 13 });
        if (request.url === '/v1/cut') response.write('{"TEST":', () => { response.destroy(); });
        else response.end('{"TEST":true}');
    });
    await new Promise<void>((resolve) => { core.listen(0, '127.0.0.1', resolve); });
    t.after(() => { core.close(); core.closeAllConnections(); });
    const relay = await relayOf(t, `http://127.0.0.1:${(core.address() as AddressInfo).port}`);
    assert.equal(await got(`${relay.url}/v1/cut`), 'cut', 'the core\'s, cut past its head');
    relay.answerNext(() => { throw new Error('TEST a body that cannot be written'); });
    assert.equal(await got(`${relay.url}/v1/crafted`, '{"replyKey":{}}'), 'cut', 'the relay\'s own');
    assert.deepEqual(await got(`${relay.url}/v1/whole`), [200, 'application/json', '{"TEST":true}']);
});
