// The exchanges a lesson reads as written, each kept whole by a relay a world puts on its way: on TLS between the core's channel and the
// masker, or between the masker's edge and the core's internal listener, each end's identity issued by the world's own authority as the
// peer's is; and in clear before the core's public listener, which a client reaches. A request held by its target while a lesson holds
// it; one its client gives up given up upstream too. TEST MATERIAL ONLY: the identities are the worlds'.

import { createServer as createHttpServer, request as httpRequest, type ClientRequest, type IncomingMessage, type ServerResponse } from 'node:http';
import { createServer as createHttpsServer, request as httpsRequest } from 'node:https';
import type { AddressInfo } from 'node:net';

/** A request and its answer as they crossed the relay: the method, the target, every header in its order as written, the bodies' bytes. */
export type Exchange = {
    readonly method: string; readonly target: string;
    readonly requestHeaders: ReadonlyArray<readonly [string, string]>; readonly requestBody: Buffer;
    readonly status: number; readonly responseHeaders: ReadonlyArray<readonly [string, string]>; readonly responseBody: Buffer;
};

/**
 * A relay's origin, what crossed it in the order each exchange ended, what holds a request by its target before it goes on, and what reads
 * an exchange once its answer came and before its client has it.
 */
export type Relay = {
    readonly origin: string; readonly exchanges: Exchange[]; hold: ((target: string) => Promise<void>) | null; answered: ((exchange: Exchange) => Promise<void>) | null;
    close(): Promise<void>;
};

/** The identity a TLS end presents and the authority it verifies its peer by. */
export type TlsIdentity = { readonly key: string | Buffer; readonly cert: string | Buffer; readonly ca: string | Buffer };

const pairs = (raw: readonly string[]): Array<readonly [string, string]> => Array.from({ length: raw.length / 2 }, (_, i) => [raw[2 * i] as string, raw[2 * i + 1] as string] as const);

const bodyOf = (message: IncomingMessage): Promise<Buffer> => new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    message.on('data', (chunk: Buffer) => chunks.push(chunk));
    message.on('end', () => resolve(Buffer.concat(chunks)));
    message.on('error', reject);
});

type Relaying = Pick<Relay, 'exchanges' | 'hold' | 'answered'>;

/** Each request read whole, held while a lesson holds it, sent on by `forward` as it came, and its answer read and written back as it came. */
function relaying(relay: Relaying, forward: (req: IncomingMessage) => ClientRequest) {
    return async (req: IncomingMessage, res: ServerResponse) => {
        const requestBody = await bodyOf(req);
        await relay.hold?.(req.url ?? '');
        const upstream = forward(req);
        res.on('close', () => { if (!res.writableFinished) upstream.destroy(); });
        upstream.on('error', () => { if (!res.headersSent) res.destroy(); });
        upstream.on('response', async (answer) => {
            const responseBody = await bodyOf(answer);
            const exchange: Exchange = {
                method: req.method ?? '', target: req.url ?? '', requestHeaders: pairs(req.rawHeaders), requestBody,
                status: answer.statusCode ?? 0, responseHeaders: pairs(answer.rawHeaders), responseBody,
            };
            await relay.answered?.(exchange);
            relay.exchanges.push(exchange);
            res.writeHead(answer.statusCode ?? 502, answer.rawHeaders);
            res.end(responseBody);
        });
        upstream.end(requestBody);
    };
}

async function listening(server: ReturnType<typeof createHttpServer>, scheme: 'http' | 'https', relay: Relaying): Promise<Relay> {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return Object.assign(relay, {
        origin: `${scheme}://127.0.0.1:${(server.address() as AddressInfo).port}`,
        close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }),
    }) as Relay;
}

/** A relay on TLS to the service on `port`: it presents `as` to its client and `to` to the service, whose certificate names `name`. */
export async function tlsRelay(port: number, options: { readonly as: TlsIdentity; readonly to: TlsIdentity; readonly name: string }): Promise<Relay> {
    const relay: Relaying = { exchanges: [], hold: null, answered: null };
    const server = createHttpsServer({ key: options.as.key, cert: options.as.cert, minVersion: 'TLSv1.3' }, relaying(relay, (req) => httpsRequest({
        hostname: '127.0.0.1', port, path: req.url, method: req.method, headers: req.rawHeaders, agent: false, key: options.to.key, cert: options.to.cert, ca: options.to.ca,
        minVersion: 'TLSv1.3', servername: options.name,
        checkServerIdentity: (_host, certificate) => (certificate.subject?.CN === options.name ? undefined : new Error('another service')),
    })));
    return listening(server as unknown as ReturnType<typeof createHttpServer>, 'https', relay);
}

/** A relay in clear to the listener at `origin`, an http one. */
export async function httpRelay(origin: string): Promise<Relay> {
    const { hostname, port } = new URL(origin);
    const relay: Relaying = { exchanges: [], hold: null, answered: null };
    const server = createHttpServer(relaying(relay, (req) => httpRequest({ hostname, port: Number(port), path: req.url, method: req.method, headers: req.rawHeaders, agent: false })));
    return listening(server, 'http', relay);
}
