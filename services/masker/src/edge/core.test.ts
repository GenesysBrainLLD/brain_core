// The masker's client of the core (core.ts) where a call has no answer: whether the call may have reached the core, which is what the hosted MCP
// tells its host of a write (mcp/server.ts), against a peer of the lesson's own on the channel's TLS. Its deadline is the lesson's to fire.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import { createServer as createTcpServer, type AddressInfo, type Socket } from 'node:net';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { SERVICE_IDENTITY } from '../../../../packages/masker-wire/src/index.ts';
import { testAuthority } from '../../../../packages/masker-wire/src/testing/certificates.ts';
import { CoreUnavailable, createEdgeCore } from './core.ts';

const ENQUEUE = { ticket: 'TEST-ticket', projectId: 'TEST-project', spaceId: 'TEST-space', body: { content: 'TEST' } };

/** The client on `authority`, of a core at `port`; its deadlines, which the lesson fires. */
function clientOf(authority: ReturnType<typeof testAuthority>, port: number) {
    const armed: Array<() => void> = [];
    const client = createEdgeCore({
        origin: `https://127.0.0.1:${port}`, tls: { ...authority.issue(SERVICE_IDENTITY.masker), ca: authority.ca }, timer: (_ms, fire) => { armed.push(fire); return () => {}; },
    });
    return { client, passed: () => { for (const fire of armed) fire(); } };
}

/** A server of the lesson's on the loopback, its connections ended with the lesson; its port. */
async function listening(t: TestContext, server: { listen(port: number, host: string, done: () => void): unknown; address(): unknown; close(): unknown; on(event: 'connection', on: (socket: Socket) => void): unknown }): Promise<number> {
    const sockets = new Set<Socket>();
    server.on('connection', (socket) => { sockets.add(socket); });
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    t.after(() => { for (const socket of sockets) socket.destroy(); server.close(); });
    return (server.address() as AddressInfo).port;
}

/** What an enqueue without an answer says of itself. */
const sentOf = (enqueued: Promise<unknown>): Promise<boolean | string> => enqueued.then(() => 'answered', (error: unknown) => {
    assert.ok(error instanceof CoreUnavailable, String(error));
    return error.sent;
});

// @lesson -- red with a call told sent before its connection is made, or not told once it is (core.ts, CoreUnavailable): a host whose write reached no
// one sent to look for it, or one whose write was perhaps made told that nothing was.
test('@lesson a call without an answer says whether it may have reached the core: not where nothing listens, where the peer is another service, or where the deadline passes in the handshake; so where the core took it and dropped the connection, answered what is no answer, or said nothing before the deadline or the request\'s end', { timeout: 60_000 }, async (t) => {
    const authority = testAuthority('TEST channel authority');
    const peer = (identity: string, answer: (request: IncomingMessage, response: ServerResponse) => void) => listening(t, https.createServer({
        ...authority.issue(identity), ca: authority.ca, requestCert: true, rejectUnauthorized: true, minVersion: 'TLSv1.3',
    }, (request, response) => { request.resume(); request.on('end', () => answer(request, response)); }) as never);
    const signal = new AbortController().signal;
    const closed = createTcpServer();
    await new Promise<void>((resolve) => { closed.listen(0, '127.0.0.1', resolve); });
    const { port } = closed.address() as AddressInfo;
    await new Promise<void>((resolve) => { closed.close(() => resolve()); });
    assert.equal(await sentOf(clientOf(authority, port).client.enqueue(ENQUEUE, signal)), false, 'nothing listens');
    let asked = 0;
    const another = await peer(SERVICE_IDENTITY.masker, () => { asked += 1; });
    assert.deepEqual([await sentOf(clientOf(authority, another).client.enqueue(ENQUEUE, signal)), asked], [false, 0], 'another service');
    let connected!: () => void;
    const shaking = new Promise<void>((resolve) => { connected = resolve; });
    const mute = clientOf(authority, await listening(t, createTcpServer(() => connected())));
    const unshaken = sentOf(mute.client.enqueue(ENQUEUE, signal));
    await shaking;
    mute.passed();
    assert.equal(await unshaken, false, 'the deadline in the handshake');
    // From here on the core holds the call whole.
    assert.equal(await sentOf(clientOf(authority, await peer(SERVICE_IDENTITY.core, (request) => request.socket.destroy())).client.enqueue(ENQUEUE, signal)), true, 'the connection dropped');
    assert.equal(await sentOf(clientOf(authority, await peer(SERVICE_IDENTITY.core, (_request, response) => { response.writeHead(202).end('TEST'); })).client.enqueue(ENQUEUE, signal)), true, 'no answer of the wire\'s');
    for (const [what, end] of [['the deadline', 'passed'], ['the request\'s end', 'aborted']] as const) {
        let taken!: () => void;
        const held = new Promise<void>((resolve) => { taken = resolve; });
        const { client, passed } = clientOf(authority, await peer(SERVICE_IDENTITY.core, () => taken()));
        const request = new AbortController();
        const unanswered = sentOf(client.enqueue(ENQUEUE, request.signal));
        await held;
        if (end === 'passed') passed();
        else request.abort();
        assert.equal(await unanswered, true, what);
    }
    const refused = clientOf(authority, await peer(SERVICE_IDENTITY.core, (_request, response) => { response.writeHead(409, { 'content-type': 'application/problem+json' }).end('{"code":"stale_epoch"}'); }));
    assert.deepEqual(await refused.client.enqueue(ENQUEUE, signal), { ok: false, refusal: { status: 409, code: 'stale_epoch' } }, 'the control: a refusal of the core\'s, its answer');
});
