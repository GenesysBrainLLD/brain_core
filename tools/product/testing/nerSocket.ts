// TEST MATERIAL ONLY. The NER's double (services/masker/src/ner/testing/nerDouble.ts) behind its runtime's contract
// (services/masker/ner-runtime/server.py), on a Unix socket, for a masker in a process of its own: its health and what it detects, each
// span's offsets in code points of the text as the runtime gives them, the identity the pinned model's and the configuration the pinned
// one's, so that the adapter (services/masker/src/ner/adapter.ts) takes it for the runtime it names.

import http from 'node:http';
import { NER_CONFIGURATION } from '../../../services/masker/src/ner/model.ts';
import { NerRefused, type NerPort } from '../../../services/masker/src/ner/port.ts';

/** The code points of a text before a UTF-16 offset of it. */
const codePoints = (text: string, offset: number): number => Array.from(text.slice(0, offset)).length;

/** The double served at `path`: the runtime it names, and its end, which takes the socket away. */
export async function nerOnSocket(path: string, port: NerPort): Promise<{ readonly runtime: string; close(): Promise<void> }> {
    const identity = { ...port.identity, configuration: NER_CONFIGURATION };
    const server = http.createServer((request, response) => {
        const chunks: Buffer[] = [];
        const answer = (status: number, body: unknown) => {
            response.writeHead(status, { 'content-type': 'application/json' });
            response.end(JSON.stringify(body));
        };
        request.on('data', (chunk: Buffer) => chunks.push(chunk));
        request.on('end', () => {
            if (request.method === 'GET' && request.url === '/health') return answer(200, { status: 'ok', identity });
            if (request.url !== '/v1/detect') return answer(404, { error: 'not_found' });
            const { texts } = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { readonly texts: readonly string[] };
            port.detect(texts, AbortSignal.timeout(20_000)).then((spans) => answer(200, {
                identity, spans: spans.map((of, i) => of.map(({ start, end, category, score }) => {
                    const text = texts[i] as string;
                    return [codePoints(text, start), codePoints(text, end), category, score, text.slice(start, end)];
                })),
            }), (error: unknown) => answer(error instanceof NerRefused ? 413 : 503, { error: error instanceof NerRefused ? 'refused' : 'unavailable' }));
        });
    });
    await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(path, resolve);
    });
    return { runtime: port.identity.runtime, close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }) };
}
