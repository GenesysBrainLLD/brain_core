// The double of an account service for the lessons: an HTTP server on the loopback under a path of its own, each call it was asked kept in
// order, each answered by the lesson's `answer`, or never where it answers `silence`.

import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { AccountService } from '../client.ts';

export type Asked = { readonly method: string; readonly path: string; readonly authorization: string | undefined; readonly body: unknown };
export type Answer = { readonly status: number; readonly body?: unknown; readonly text?: string; readonly headers?: Readonly<Record<string, string>> } | 'silence' | 'cut';

export type ServiceDouble = {
    readonly service: AccountService;
    readonly asked: Asked[];
    /** What each call is answered, until the lesson sets another. */
    answer: (asked: Asked) => Answer;
    close(): Promise<void>;
};

const PREFIX = '/internal/v1';

async function bodyOf(request: IncomingMessage): Promise<unknown> {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    return chunks.length === 0 ? undefined : JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

/** Listens on a port of its own; a call outside its path is answered 404, as another address would be. */
export async function accountServiceDouble(answer: ServiceDouble['answer']): Promise<ServiceDouble> {
    const asked: Asked[] = [];
    const double = { answer };
    const server = createServer((request, response) => {
        void (async () => {
            const url = request.url ?? '';
            const one: Asked = { method: request.method ?? '', path: url.slice(PREFIX.length), authorization: request.headers.authorization, body: await bodyOf(request) };
            asked.push(one);
            const given = url.startsWith(`${PREFIX}/`) ? double.answer(one) : { status: 404 };
            if (given === 'silence') return;
            if (given === 'cut') { response.destroy(); return; }
            response.writeHead(given.status, { 'content-type': 'application/json', ...given.headers });
            response.end(given.text ?? (given.body === undefined ? undefined : JSON.stringify(given.body)));
        })();
    });
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    const { port } = server.address() as AddressInfo;
    return Object.assign(double, {
        service: { baseUrl: `http://127.0.0.1:${port}${PREFIX}`, key: 'test-account-credential' },
        asked,
        close: () => new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); }),
    });
}
