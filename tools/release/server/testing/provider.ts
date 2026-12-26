// TEST MATERIAL ONLY. The stand-in for the model provider of the check of a release on a server (docs/architecture/releases.md, "The check of
// an upgrade on a server"), so that no call of the check's reaches a provider and none is paid; and, beside it, the client document of the
// check's MCP host. One https server: on the server in a pod, run by path on the files it imports alone, `provider.ts <folder> <port>`, the
// folder holding its certificate, its key and that document (tools/release/server/cluster/provider.yaml); in the lessons in their own
// process too (tools/release/installation/testing/world.ts). It answers as the suites' doubles do, any model's name and any key
// (tools/product/testing/modelAnswers.ts). Told to, it waits before each answer about a document, which keeps one under way while the core
// is stopped. A line for each request says its path, the format it asked and its status, never a text.

import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Answered } from '../../../../packages/model-client/src/testing/openaiDouble.ts';
import { formatOf, modelAnswer } from '../../../product/testing/modelAnswers.ts';
import { invokedAsScript } from '../../../script.ts';

/** The models' two paths, as OpenAI's address has them; and beside them the client document's. */
const MODELS_PATH = /^\/v1\/(?:chat\/completions|embeddings)$/;
export const CLIENT_PATH = '/client.json';

/** The file a stand-in run by path is told to wait by, /tmp/wait in its pod: the seconds each answer about a document takes, none where it is not there. */
const WAIT_FILE = join(tmpdir(), 'wait');

export type ProviderOptions = {
    /** Its certificate and its key, PEM; and the client document, its JSON's text. */
    readonly certificate: string; readonly key: string; readonly client: string;
    readonly port: number; readonly host?: string;
    /** The seconds an answer about a document waits, read at each call. */
    readonly wait: () => number;
    readonly say: (line: string) => void;
};

/** The JSON of a request's body; null for one that holds none. */
function bodyOf(text: string): unknown {
    try {
        return JSON.parse(text);
    } catch {
        return null;
    }
}

/** The stand-in, listening: its port, and its end. */
export async function startProvider({ certificate, key, client, port, host, wait, say }: ProviderOptions): Promise<{ readonly port: number; close(): Promise<void> }> {
    const server = createServer({ cert: certificate, key }, (request, response) => {
        const { method = '', url: path = '' } = request;
        const chunks: Buffer[] = [];
        request.on('data', (chunk: Buffer) => chunks.push(chunk));
        request.on('end', () => {
            const body = bodyOf(Buffer.concat(chunks).toString('utf8'));
            const format = formatOf(body);
            const seconds = format.startsWith('document_') ? wait() : 0;
            const answer: Answered = method === 'GET' && path === CLIENT_PATH ? { status: 200, body: client }
                : method === 'POST' && MODELS_PATH.test(path) && body !== null ? modelAnswer({ path, body }) : { status: 404, body: '{}' };
            setTimeout(() => {
                response.writeHead(answer.status, { 'content-type': 'application/json', ...answer.headers });
                response.end(typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body));
                say(JSON.stringify({ at: new Date().toISOString(), method, path, format, waited: seconds, status: answer.status }));
            }, seconds * 1000);
        });
    });
    await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, resolve);
    });
    return { port: (server.address() as AddressInfo).port, close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }) };
}

if (invokedAsScript(import.meta.filename)) {
    const [folder = '.', listensOn = '443'] = process.argv.slice(2);
    const read = (name: string) => readFileSync(join(folder, name), 'utf8');
    const say = (line: string) => { process.stdout.write(`${line}\n`); };
    const { port } = await startProvider({
        certificate: read('tls.pem'), key: read('tls.key'), client: read('client.json'), port: Number(listensOn), say,
        wait: () => (existsSync(WAIT_FILE) ? Number(readFileSync(WAIT_FILE, 'utf8')) : 0),
    });
    // A pod's first process is told to end by a signal it must take itself: with no handler it would run on to its grace's end.
    process.once('SIGTERM', () => process.exit(0));
    say(JSON.stringify({ at: new Date().toISOString(), message: 'provider_started', port }));
}
