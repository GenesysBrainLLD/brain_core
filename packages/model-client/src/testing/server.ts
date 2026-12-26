// TEST MATERIAL ONLY. The server both doubles stand on (openaiDouble.ts, gatewayDouble.ts): plain HTTP on the loopback, every
// request recorded -- its path, its headers, its body read as JSON, the instant it arrived and whether its connection closed
// before the answer was written, which is how a suite sees a client that stops at its signal -- and answered by the suite's
// script, in order or as a function of the request.

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

/** One request as the double read it. */
export type Received = {
    readonly path: string;
    readonly headers: Readonly<Record<string, string>>;
    /** The body read as JSON; the text itself when it is not JSON. */
    readonly body: unknown;
    /** performance.now() when its body was read. */
    readonly at: number;
    /** Whether its connection closed before an answer was written: the client stopped waiting. */
    abandoned: boolean;
};

/** An answer written: its status, its body, its headers over the double's own. */
export type Answered = { readonly status: number; readonly body?: unknown; readonly headers?: Readonly<Record<string, string>> };

/** What the double answers a request with. */
export type Answer =
    | Answered
    /** The connection dropped, no answer written. */
    | { readonly drop: true }
    /** No answer at all, until the client goes. */
    | { readonly hang: true };

export type Script = readonly Answer[] | ((request: Received, index: number) => Answer);

export type DoubleServer = {
    /** The base address a client is given: this server's root, and `/v1` under it as OpenAI's is. */
    readonly url: string;
    readonly requests: Received[];
    /** Resolves once `count` requests have arrived. */
    arrived(count: number): Promise<void>;
    /** Resolves once a request's connection closed with no answer written. */
    abandoned(index: number): Promise<void>;
    close(): Promise<void>;
};

const headersOf = (request: IncomingMessage): Record<string, string> => {
    const headers: Record<string, string> = {};
    for (const [name, value] of Object.entries(request.headers)) headers[name] = Array.isArray(value) ? value.join(', ') : String(value);
    return headers;
};

/** A double on the loopback answering by `script`; a request past a list's end is answered 599, which no client reads as a success. */
export async function doubleServer(script: Script, root = '/v1'): Promise<DoubleServer> {
    const requests: Received[] = [];
    const waiters: Array<() => void> = [];
    const gone = new Map<number, () => void>();
    const write = (response: ServerResponse, answer: Answer) => {
        if ('drop' in answer) {
            response.socket?.destroy();
            return;
        }
        if ('hang' in answer) return;
        const text = answer.body === undefined ? '' : typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body);
        response.writeHead(answer.status, { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(text)), ...answer.headers });
        response.end(text);
    };
    const server = createServer((request, response) => {
        const chunks: Buffer[] = [];
        request.on('data', (chunk: Buffer) => chunks.push(chunk));
        request.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8');
            let body: unknown = text;
            try {
                body = JSON.parse(text);
            } catch {
                // kept as text
            }
            const received: Received = { path: request.url ?? '', headers: headersOf(request), body, at: performance.now(), abandoned: false };
            const index = requests.push(received) - 1;
            response.on('close', () => {
                if (!response.writableFinished) {
                    received.abandoned = true;
                    gone.get(index)?.();
                }
            });
            for (const wake of waiters.splice(0)) wake();
            const answer = typeof script === 'function' ? script(received, index) : script[index] ?? { status: 599, body: { error: { message: 'no answer scripted', type: 'server_error', code: null } } };
            write(response, answer);
        });
    });
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    const { port } = server.address() as AddressInfo;
    return {
        url: `http://127.0.0.1:${port}${root}`,
        requests,
        arrived: (count) => new Promise<void>((resolve) => {
            const check = () => (requests.length >= count ? resolve() : waiters.push(check));
            check();
        }),
        abandoned: (index) => new Promise<void>((resolve) => {
            if (requests[index]?.abandoned) return resolve();
            gone.set(index, resolve);
        }),
        close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }),
    };
}
