// TEST MATERIAL ONLY. A child process of tools/clients/sdkVectors.test.ts: the TypeScript SDK sealing a memory's write and a chat turn at
// an instant, in the time zone its parent runs it in (TZ), on a fetch that answers the masker's certificates with the SDK vectors' document
// and captures each request; each envelope read as the core reads it and the write's opened with the vectors' TEST ingress key, as the
// masker opens it. It prints the write's payload's zone and the turn's header's, as JSON, `refused` for a call that sent nothing.
// Usage: tools/node tools/clients/testing/sealedZone.ts <instant in epoch ms> [<the zone its caller gives, as JSON>]

import { createPrivateKey, type JsonWebKey } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { importClientKey } from '../../../packages/client/src/index.ts';
import { readEnvelope } from '../../../packages/seal/src/index.ts';
import { GenesysBrain } from '../../../packages/sdk/src/index.ts';
import { openEnvelopeContent } from '../../../services/masker/src/envelope/open.ts';
import { SDK_VECTORS_FILE } from '../vectors.ts';

type Vectors = {
    readonly origin: string;
    readonly keys: Readonly<Record<string, JsonWebKey & { readonly kty: 'EC'; readonly crv: 'P-256'; readonly x: string; readonly y: string; readonly d: string }>>;
    readonly sealing: { readonly environment: 'dev'; readonly anchor: unknown; readonly certificates: unknown; readonly ingressKey: string };
    readonly sealed: ReadonlyArray<{ readonly credential: { readonly bearer: string; readonly key: string }; readonly input: { readonly projectId: string; readonly spaceId: string } }>;
};

const vectors = JSON.parse(readFileSync(SDK_VECTORS_FILE, 'utf8')) as Vectors;
const instant = Number(process.argv[2]);
const given = process.argv[3] === undefined ? {} : { zone: JSON.parse(process.argv[3]) as unknown };
const sent: { write?: string; turn?: string } = {};
let call: 'write' | 'turn' = 'write';
const fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    if (String(url) === `${vectors.origin}/v1/masker/certificates`) return Response.json(vectors.sealing.certificates);
    sent[call] = String(init?.body);
    // The write accepted; the turn answered as a conversation none holds: its envelope is all this reads of it.
    return call === 'write' ? Response.json({ status: 'Accepted', jobId: `job_${'0'.repeat(32)}`, state: 'queued', repeated: false }, { status: 202 })
        : new Response(JSON.stringify({ type: 'about:blank', title: 'No conversation', status: 404, code: 'conversation_not_found', action: 'none', retryable: false }),
            { status: 404, headers: { 'content-type': 'application/problem+json' } });
}) as typeof globalThis.fetch;
const [{ credential, input: { projectId, spaceId } }] = vectors.sealed as [Vectors['sealed'][number]];
const client = new GenesysBrain({
    endpoint: vectors.origin, now: () => instant, fetch, sleep: async () => {}, random: () => 0, environment: vectors.sealing.environment, anchor: vectors.sealing.anchor as never,
    credential: { kind: 'apiKey', bearer: credential.bearer, clientKey: await importClientKey(vectors.keys[credential.key] as never) },
});
await client.call('ingestMemory', { projectId, spaceId, content: 'TEST: I visited the depot yesterday.', ...given } as never).catch(() => null);
call = 'turn';
await client.call('sendMessage', { projectId, spaceId, conversationId: `conv_${'0a'.repeat(12)}`, want: 'rows', text: 'TEST: what did I do yesterday?', ...given } as never).catch(() => null);
const writeZone = (body: string | undefined) => {
    if (body === undefined) return 'refused';
    const read = readEnvelope(body);
    if (!read.ok) throw new Error('an envelope the reader reads');
    const content = openEnvelopeContent(read, createPrivateKey({ key: vectors.keys[vectors.sealing.ingressKey]!, format: 'jwk' }));
    if (content === null) throw new Error('the write\'s envelope opens with the TEST ingress key');
    return (JSON.parse(Buffer.from(content).toString('utf8')) as { zone?: number }).zone ?? null;
};
const turnZone = (body: string | undefined) => {
    if (body === undefined) return 'refused';
    const read = readEnvelope(body);
    if (!read.ok) throw new Error('an envelope the reader reads');
    return read.header.zone ?? null;
};
process.stdout.write(JSON.stringify({ write: writeZone(sent.write), turn: turnZone(sent.turn) }));
