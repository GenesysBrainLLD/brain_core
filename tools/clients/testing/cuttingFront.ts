// TEST MATERIAL ONLY. A front before the core's listener that passes each request on as it came and its answer back, and, where a lesson says
// so, ends the connection once the core has answered, with nothing of the answer: what a network that breaks, a balancer that is taken away or a
// laptop that closes does to a write the core has made. Or it gives another answer in the place of the core's, as a core whose deadline passed
// once it had written; or answers by itself, the core not asked, as one that no longer takes the caller or that is down.

import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { problemOf, type ProblemCode } from '../../../packages/surface/src/problems.ts';

type Request = { readonly method: string; readonly path: string };

export type CuttingFront = {
    /** Where a client connects, in the place of the listener behind it. */
    readonly url: string;
    /** Whether an answer is lost, or the refusal a client is given in its place: asked of each request once the core has answered it. */
    cuts: (request: Request) => boolean | ProblemCode;
    /** The refusal a request is given by the front itself, the core not asked, at once or when it comes; null to pass it on. */
    meets: (request: Request) => ProblemCode | null | Promise<ProblemCode | null>;
    /** The answers lost, each by its request's method and path and the core's status. */
    readonly lost: string[];
    close(): Promise<void>;
};

export async function cuttingFront(listener: string): Promise<CuttingFront> {
    const lost: string[] = [];
    const front: { cuts: CuttingFront['cuts']; meets: CuttingFront['meets'] } = { cuts: () => false, meets: () => null };
    const refuse = (res: http.ServerResponse, code: ProblemCode): void => {
        const problem = problemOf(code);
        res.writeHead(problem.status, { 'content-type': 'application/problem+json' });
        res.end(JSON.stringify(problem));
    };
    const answer = async (req: http.IncomingMessage, res: http.ServerResponse): Promise<void> => {
        const request = { method: req.method ?? '', path: (req.url ?? '').split('?')[0]! };
        const met = await front.meets(request);
        if (met !== null) {
            req.resume().on('end', () => refuse(res, met));
            return;
        }
        const passed = http.request(new URL(req.url ?? '/', listener), { method: req.method, headers: req.headers, setHost: false }, (answered) => {
            const chunks: Buffer[] = [];
            answered.on('data', (chunk: Buffer) => chunks.push(chunk));
            answered.on('end', () => {
                const cut = front.cuts(request);
                if (cut !== false) {
                    lost.push(`${request.method} ${request.path} ${answered.statusCode}`);
                    if (cut === true) req.socket.destroy();
                    else refuse(res, cut);
                    return;
                }
                res.writeHead(answered.statusCode ?? 0, answered.rawHeaders);
                res.end(Buffer.concat(chunks));
            });
        });
        passed.on('error', () => req.socket.destroy());
        req.pipe(passed);
    };
    const server = http.createServer((req, res) => { void answer(req, res); });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return {
        url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        get cuts() { return front.cuts; },
        set cuts(cuts) { front.cuts = cuts; },
        get meets() { return front.meets; },
        set meets(meets) { front.meets = meets; },
        lost,
        close: () => new Promise((resolve) => { server.close(() => resolve()); server.closeAllConnections(); }),
    };
}
