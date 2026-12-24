// The last release's own SDKs, both, asked to read every answer the tree's document allows (answers.ts), each through the client it hands
// a program and nothing of its insides: a program of an earlier release calls, its SDK prepares the request, and what the tree's core
// would answer comes back, encrypted by the tree's own core where the answer is (packages/seal). So what an SDK in use refuses is seen,
// whatever the documents say of it, and an encrypted answer it could no longer open is seen too.
//
// The server is this module, for the two alike. The TypeScript SDK runs here, on a fetch of the module's; the Python one in a process of
// its own (read.py), which hands each request over and takes the answer back, a line each. Nothing is sent anywhere: both run under the
// tests' guard (tools/tests/confinement.ts, confinement.py).

import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import type { PublicKeyJwk } from '../../packages/client/src/index.ts';
import { encryptReply } from '../../packages/seal/src/index.ts';
import type { Json, JsonObject } from '../../packages/surface/src/jsonSchema.ts';
import { Values, type Answer } from './answers.ts';

type Sdk = typeof import('../../packages/sdk/src/index.ts');

/**
 * Taken by the reader; taken by its schema, and refused for what stands beside an encrypted answer; refused, as off the schema it knows;
 * or anything else, in the reader's own words: it was not read.
 */
export type Reading = 'taken' | 'beside' | 'refused' | { readonly unread: string };

/** One operation as a program asks it: its credential and its least input, by the names each SDK gives them. */
export type Asked = {
    readonly operationId: string;
    readonly credential: { readonly kind: 'session' | 'apiKey'; readonly bearer: string; readonly use?: 'data' | 'admin' };
    readonly input: JsonObject;
    readonly keys: readonly string[];
    readonly python: { readonly input: JsonObject; readonly keys: readonly string[] };
};

type Request = { readonly url: string; readonly headers: Readonly<Record<string, string>>; readonly body: string | null };
type Replied = { readonly status: number; readonly type: string; readonly body: string | null };

type Vectors = { readonly origin: string; readonly nowMs: number; readonly keys: Readonly<Record<string, JsonObject>>; readonly sealing: { readonly environment: string; readonly anchor: Json; readonly certificates: Json } };

/** The keys, the instant and the masker's certificates both SDKs are tried with, in the release's own packages. */
export const vectorsOf = (folder: string): Vectors => JSON.parse(readFileSync(join(folder, 'packages', 'sdk', 'vectors.json'), 'utf8')) as Vectors;

export const sdkOf = async (folder: string): Promise<Sdk> => await import(pathToFileURL(join(folder, 'packages', 'sdk', 'src', 'index.ts')).href) as Sdk;

/** The refusals that say the answer was off the schema the SDK holds it to. */
const OFF_SCHEMA = 'response_invalid';
/**
 * The refusals of what stands beside an encrypted answer once its schema held: the masker's part, which this server does not write. The
 * first is also an encrypted answer's that does not open: then no answer of the operation is taken, which the gate asks (gate.ts).
 */
const BESIDE = new Set(['reply_malformed', 'reply_not_for_result']);

/** How the end of an SDK's call reads: its refusal's code, null for none; taken where the answer was itself the refusal it names. */
export function readingOf(code: string | null, answer: Answer, detail = ''): Reading {
    if (code === null) return answer.status < 300 ? 'taken' : { unread: 'a refusal handed over as an answer' };
    if (code === OFF_SCHEMA) return 'refused';
    if (answer.encrypted && BESIDE.has(code)) return 'beside';
    return answer.status >= 400 && code === (answer.body as { readonly code?: Json }).code ? 'taken' : { unread: `${code}: ${detail}` };
}

/** What the tree's core answers a request with: the answer, encrypted for the reply key the request carries where it is. */
function replied(answer: Answer, request: Request, vectors: Vectors): Replied {
    if (request.url === `${vectors.origin}/v1/masker/certificates` && answer.operationId !== 'getMaskerCertificates') return { status: 200, type: 'application/json', body: JSON.stringify(vectors.sealing.certificates) };
    const type = answer.status >= 400 ? 'application/problem+json' : 'application/json';
    if (!answer.encrypted) return { status: answer.status, type, body: answer.body === undefined ? null : JSON.stringify(answer.body) };
    // The reply key stands where the proof covers it: in the body, or in the head of the sealed envelope that is the body.
    const body = request.body as string;
    const replyKey = (body.startsWith('{') ? JSON.parse(body).replyKey : JSON.parse(Buffer.from(body.split('.')[0] as string, 'base64url').toString('utf8')).rpk) as PublicKeyJwk;
    const proof = request.headers['gb-request-proof'] ?? (request.headers['gb-envelope-proof'] as string);
    return { status: answer.status, type, body: JSON.stringify({ reply: encryptReply({ replyKey, operationId: answer.operationId, proof, plaintext: JSON.stringify(answer.body) }) }) };
}

/** The TypeScript SDK's reading of an answer to an operation asked so, and whether it sent a request at all. */
async function called(sdk: Sdk, vectors: Vectors, asked: Asked, answer: Answer): Promise<{ readonly reading: Reading; readonly sent: boolean }> {
    let sent = false;
    const fetch = (async (url: string | URL | globalThis.Request, init?: RequestInit) => {
        const reply = replied(answer, { url: String(url), headers: init?.headers as Record<string, string>, body: (init?.body as string | undefined) ?? null }, vectors);
        sent ||= !String(url).endsWith('/v1/masker/certificates') || answer.operationId === 'getMaskerCertificates';
        return new Response(reply.body, { status: reply.status, headers: { 'content-type': reply.type } });
    }) as typeof globalThis.fetch;
    const held = async (name: string) => await sdk.importClientKey(vectors.keys[name] as never);
    const client = new sdk.GenesysBrain({
        endpoint: vectors.origin, environment: vectors.sealing.environment as never, anchor: vectors.sealing.anchor as never, now: () => vectors.nowMs, fetch, retries: 0,
        credential: { ...asked.credential, clientKey: await held('client') },
    });
    const input: Record<string, unknown> = { ...asked.input };
    for (const name of asked.keys) input[name] = await held('next');
    try {
        await client.call(asked.operationId as never, input as never);
        return { reading: readingOf(null, answer), sent };
    } catch (error) {
        if (!(error instanceof sdk.GenesysBrainError)) throw error;
        return { reading: readingOf(error.code, answer, error.detail ?? error.title), sent };
    }
}

/**
 * How a program asks each operation of the release: its least input, and where the client refuses that before it sends anything, as an
 * ingest of no content, with each input it may leave out in its turn, until one is sent.
 */
export async function askedOf(folder: string): Promise<ReadonlyMap<string, Asked>> {
    const [sdk, vectors] = [await sdkOf(folder), vectorsOf(folder)];
    const values = new Values({ components: { schemas: sdk.SCHEMAS } } as unknown as Json);
    const asked = new Map<string, Asked>();
    for (const operation of Object.values(sdk.OPERATIONS)) {
        const { operationId } = operation;
        const kind = operation.credentials.includes('apiKey') ? 'apiKey' : 'session';
        const use = operation.sessionUse === 'admin' || operation.sessionUse === 'data' ? operation.sessionUse : undefined;
        const credential = { kind, bearer: `${kind === 'apiKey' ? 'gbk' : 'gbs'}_${'T'.repeat(43)}`, ...(kind === 'session' && use !== undefined ? { use } : {}) } as const;
        const inputs = operation.inputs.filter(({ minted }) => minted !== true);
        const least = inputs.filter(({ required }) => required);
        for (const given of [least, ...inputs.filter(({ required }) => !required).map((input) => [...least, input])]) {
            const plain = given.filter((input) => input.in !== 'key').map((input) => [input, values.least(input.schema as unknown as Json).value] as const);
            const keys = given.filter((input) => input.in === 'key');
            const one: Asked = {
                operationId, credential, input: Object.fromEntries(plain.map(([input, value]) => [input.name, value])), keys: keys.map(({ name }) => name),
                python: { input: Object.fromEntries(plain.map(([input, value]) => [input.python, value])), keys: keys.map(({ python }) => python) },
            };
            const probe: Answer = { operationId, status: 599, body: { status: 599 }, encrypted: false, marks: new Set() };
            if (!(await called(sdk, vectors, one, probe)).sent) continue;
            asked.set(operationId, one);
            break;
        }
    }
    return asked;
}

/** Each answer read by the release's TypeScript SDK. */
export async function readByTypeScript(folder: string, asked: ReadonlyMap<string, Asked>, answers: readonly Answer[]): Promise<readonly Reading[]> {
    const [sdk, vectors] = [await sdkOf(folder), vectorsOf(folder)];
    const readings: Reading[] = [];
    for (const answer of answers) readings.push((await called(sdk, vectors, asked.get(answer.operationId) as Asked, answer)).reading);
    return readings;
}

/** Each answer read by the release's Python SDK, on the interpreter named, in a process of its own under the tests' guard. */
export async function readByPython(folder: string, asked: ReadonlyMap<string, Asked>, answers: readonly Answer[], python: string): Promise<readonly Reading[]> {
    const vectors = vectorsOf(folder);
    const child = spawn(python, ['-I', '-B', join(import.meta.dirname, '..', 'tests', 'confinement.py'), join(import.meta.dirname, 'read.py'), folder], { stdio: ['pipe', 'pipe', 'inherit'] });
    const ended = new Promise<number | null>((resolve, reject) => { child.once('error', reject); child.once('close', resolve); });
    // A child that ends early breaks the pipe it no longer reads: its exit says so below.
    child.stdin.on('error', () => {});
    const readings: Reading[] = [];
    const ask = (): void => {
        const answer = answers[readings.length];
        if (answer === undefined) child.stdin.end();
        else {
            const { operationId, credential, python: named } = asked.get(answer.operationId) as Asked;
            child.stdin.write(`${JSON.stringify({ operationId, credential, ...named })}\n`);
        }
    };
    ask();
    for await (const line of createInterface({ input: child.stdout })) {
        const said = JSON.parse(line) as { readonly request?: Request; readonly code?: string | null; readonly detail?: string };
        const answer = answers[readings.length] as Answer;
        if (said.request !== undefined) child.stdin.write(`${JSON.stringify(replied(answer, said.request, vectors))}\n`);
        else {
            readings.push(readingOf(said.code ?? null, answer, said.detail));
            ask();
        }
    }
    const code = await ended;
    if (code !== 0 || readings.length !== answers.length) throw new Error(`the Python SDK's reader ended ${code} after ${readings.length} answers of ${answers.length}`);
    return readings;
}
