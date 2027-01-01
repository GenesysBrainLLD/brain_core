// TEST MATERIAL ONLY. A front before the core's listener that passes each request on as it came and its answer back, and, where a lesson says
// so, ends the connection once the core has answered, with nothing of the answer: what a network that breaks, a balancer that is taken away or a
// laptop that closes does to a write the core has made.

import http from 'node:http';
import type { AddressInfo } from 'node:net';

export type CuttingFront = {
    /** Where a client connects, in the place of the listener behind it. */
    readonly url: string;
    /** Whether an answer is lost: asked of each request once the core has answered it. */
    cuts: (request: { readonly method: string; readonly path: string }) => boolean;
    /** The answers lost, each by its request's method and path and the core's status. */
    readonly lost: string[];
    close(): Promise<void>;
};

export async function cuttingFront(listener: string): Promise<CuttingFront> {
    const lost: string[] = [];
    const front: { cuts: CuttingFront['cuts'] } = { cuts: () => false };
    const server = http.createServer((req, res) => {
        const passed = http.request(new URL(req.url ?? '/', listener), { method: req.method, headers: req.headers, setHost: false }, (answer) => {
            const chunks: Buffer[] = [];
            answer.on('data', (chunk: Buffer) => chunks.push(chunk));
            answer.on('end', () => {
                const [method, path] = [req.method ?? '', (req.url ?? '').split('?')[0]!];
                if (front.cuts({ method, path })) {
                    lost.push(`${method} ${path} ${answer.statusCode}`);
                    req.socket.destroy();
                    return;
                }
                res.writeHead(answer.statusCode ?? 0, answer.rawHeaders);
                res.end(Buffer.concat(chunks));
            });
        });
        passed.on('error', () => req.socket.destroy());
        req.pipe(passed);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return {
        url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        get cuts() { return front.cuts; },
        set cuts(cuts) { front.cuts = cuts; },
        lost,
        close: () => new Promise((resolve) => { server.close(() => resolve()); server.closeAllConnections(); }),
    };
}
