// TEST MATERIAL ONLY. The judge's double (services/masker/src/judge/testing/judgeDouble.ts) behind its runtime's contract
// (services/masker/judge-runtime/server.py), on a Unix socket, for a masker in a process of its own: its health, a score and a proposal,
// each under the double's fingerprint, so that the adapter (services/masker/src/judge/adapter.ts) takes it for the runtime the masker is
// configured with.

import http from 'node:http';
import { JudgeRefused, type JudgePort } from '../../../services/masker/src/judge/port.ts';

/** The double served at `path`: the fingerprint it answers under, and its end, which takes the socket away. */
export async function judgeOnSocket(path: string, port: JudgePort): Promise<{ readonly fingerprint: string; close(): Promise<void> }> {
    const identity = await port.identity(AbortSignal.timeout(20_000));
    const server = http.createServer((request, response) => {
        const chunks: Buffer[] = [];
        const answer = (status: number, body: unknown) => {
            response.writeHead(status, { 'content-type': 'application/json' });
            response.end(JSON.stringify(body));
        };
        request.on('data', (chunk: Buffer) => chunks.push(chunk));
        request.on('end', () => {
            if (request.method === 'GET' && request.url === '/health') return answer(200, { status: 'ok', identity });
            const asked = request.method !== 'POST' ? null : request.url === '/v1/score' ? port.score : request.url === '/v1/propose' ? port.propose : null;
            if (asked === null) return answer(404, { error: 'not_found' });
            const { text } = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { readonly text: string };
            asked(text, AbortSignal.timeout(20_000)).then((out) => answer(200, out),
                (error: unknown) => answer(error instanceof JudgeRefused ? 413 : 503, { error: error instanceof JudgeRefused ? 'refused' : 'unavailable' }));
        });
    });
    await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(path, resolve);
    });
    return { fingerprint: identity.fingerprint, close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }) };
}
