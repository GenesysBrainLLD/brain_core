// The clients' common vectors (packages/sdk/vectors.json) through the TypeScript SDK (packages/sdk): every instance of the file read
// to its verdict by the validator the SDK reads every answer with, against its declared schema and, of an answer or a refusal, against the
// opened one the SDK takes it by; every request the SDK prepares of the file's inputs, captured by
// an injected fetch and held to the file -- its method, its target, its headers, its body, and each proof decoded, its segments the
// canonical JSON of what they hold, its signature verified, and the request read by the server's own reader of its kind
// (packages/seal) --; every secret of an answer printed in no form the file lists; and connect's rule. The Python SDK passes the same
// file (packages/anchor/python/sdk_test.py), so a reading or a request one SDK changes alone is red in that SDK's suite; and the file
// is its writer's output byte for byte (tools/clients/vectors.ts), so a vector edited by hand is red here. An answer the file marks
// encrypted is encrypted here when the request comes, by the core's own encryptor (packages/seal/src/gbcrep.ts), for the reply key the
// SDK minted and the proof it sent.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, createHash, createPrivateKey, createPublicKey, diffieHellman, verify, type JsonWebKey } from 'node:crypto';
import { Console } from 'node:console';
import { readFileSync } from 'node:fs';
import { Writable } from 'node:stream';
import { format, inspect } from 'node:util';
import { canonicalJson } from '../../packages/anchor/src/canonicalJson.ts';
import { ANSWER_MOST_DEPTH, CLEAR_WIDTH } from '../../packages/seal/src/formats.ts';
import { projectIdOf } from '../../packages/seal/src/testing/ids.ts';
import { importClientKey, type KeyHeld, type PrivateKeyJwk, type PublicKeyJwk } from '../../packages/client/src/index.ts';
import { clientKeyProofHolds, encryptReply, envelopeContentOf, exchangeProofHolds, readReplyKey, verifyRequestProof, verifyRotationProofs } from '../../packages/seal/src/index.ts';
import {
    CLIENT_PROBLEMS, CLIENT_STEPS, GenesysBrain, GenesysBrainError, OPERATIONS, PROBLEMS, REDACTED, RELEASE, SCHEMAS, Secret, connectProblem, mergedAnchorState, type ClientCause, type Credential,
    type OperationId, type PagedOperationId,
} from '../../packages/sdk/src/index.ts';
import { READ_SCHEMAS } from '../../packages/sdk/src/generated.ts';
import { SURFACE } from '../../packages/surface/src/index.ts';
import { resolverOf, validate, type Json } from '../../packages/surface/src/jsonSchema.ts';
import { REPEATABLE_WRITES, SAFE_OPS, SECRET_OPS } from '../surface/roles.ts';
import { NOT_JSON_MARK, PROOF_MARK, REPLY_KEY_MARK, SDK_VECTORS_FILE, sdkVectorsText } from './vectors.ts';
import { spawnSync } from 'node:child_process';
import { createServer, type Socket } from 'node:net';
import { join } from 'node:path';

/** The child that seals a write and a turn in the time zone it is run in (testing/sealedZone.ts). */
const SEALED_ZONE = join(import.meta.dirname, 'testing', 'sealedZone.ts');

type VectorKey = PrivateKeyJwk & { readonly thumbprint: string };
type CredentialVector = { readonly kind: 'session' | 'apiKey'; readonly bearer: string; readonly key: string; readonly use?: 'data' | 'admin' };
type ProofVector = {
    readonly in: 'header' | 'body'; readonly name: string; readonly kind: 'request' | 'key' | 'exchange' | 'rotation-old' | 'rotation-new'; readonly key: string;
    readonly protected: Json; readonly payload: Record<string, Json>; readonly bodyHash?: true;
};
type Called = {
    readonly operationId: string; readonly credential: CredentialVector | null; readonly input: Record<string, Json>; readonly keys: Record<string, string>;
    readonly answer: { readonly status: number; readonly body: Json; readonly encrypted?: true };
};
type RequestCase = Called & {
    readonly name: string;
    readonly expected: { readonly method: string; readonly target: string; readonly headers: readonly string[]; readonly values: Record<string, string>; readonly body: Json; readonly proofs: readonly ProofVector[] };
    readonly boundAfter?: string;
};
type SecretCase = Called & { readonly name: string; readonly secret: string; readonly canary: string };
type Form = { readonly id: string; readonly raises?: string };
type Vectors = {
    readonly keys: Readonly<Record<string, VectorKey>>;
    readonly origin: string;
    readonly nowMs: number;
    readonly answerMostDepth: number;
    readonly clearWidth: number;
    readonly marks: ReadonlyArray<{ readonly clear: readonly string[]; readonly pad: number }>;
    readonly proofMark: string;
    readonly replyKeyMark: string;
    readonly notJsonMark: string;
    readonly functionMark: string;
    readonly promiseMark: string;
    readonly validation: ReadonlyArray<{ readonly name: string; readonly schema: Json; readonly instance?: Json; readonly text?: string; readonly valid: boolean; readonly taken?: boolean }>;
    readonly requests: readonly RequestCase[];
    readonly secrets: { readonly cases: readonly SecretCase[]; readonly forms: { readonly typescript: readonly Form[]; readonly python: readonly Form[] } };
    readonly connect: { readonly accepted: readonly string[]; readonly refused: ReadonlyArray<{ readonly name: string; readonly connect: string }> };
};

const vectors = JSON.parse(readFileSync(SDK_VECTORS_FILE, 'utf8')) as Vectors;

/** The answer the core gives a request whose answer is encrypted: `plaintext` for the reply key its body carries, bound to its proof or to `proof`. */
function encryptedFor(request: { readonly headers: Record<string, string>; readonly body: string | undefined }, operationId: string, plaintext: Json, proof?: string, text?: string): string {
    const { replyKey } = JSON.parse(request.body as string) as { replyKey: PublicKeyJwk };
    return JSON.stringify({ reply: encryptReply({ replyKey, operationId, proof: proof ?? (request.headers['gb-request-proof'] as string), plaintext: text ?? JSON.stringify(plaintext) }) });
}
const resolve = resolverOf({ components: { schemas: SCHEMAS } } as unknown as Json);
/** The same components as the SDK reads an answer and a refusal by, opened. */
const resolveRead = resolverOf({ components: { schemas: READ_SCHEMAS } } as unknown as Json);
/** What each of the SDK's requests names it by. */
const SELF = `genesysbrain-typescript/${RELEASE}`;
const publicOf = ({ kty, crv, x, y }: VectorKey): PublicKeyJwk => ({ kty, crv, x, y });
const keyOf = (name: string): Promise<KeyHeld> => importClientKey(vectors.keys[name] as VectorKey);
const sha = (bytes: string | Uint8Array): string => createHash('sha256').update(bytes).digest('base64url');
const decoded = (segment: string): Json => JSON.parse(Buffer.from(segment, 'base64url').toString('utf8')) as Json;

/** What the fetch the SDK is handed saw: each request whole. */
type Sent = { readonly method: string; readonly url: string; readonly headers: Record<string, string>; readonly body: string | undefined };

/** The SDK on a fetch that captures each request and answers the case's answer, at the file's instant. */
async function clientOf(c: Called): Promise<{ readonly client: GenesysBrain; readonly sent: Sent[]; readonly input: Record<string, unknown> }> {
    const sent: Sent[] = [];
    const fetch = (async (url: string | URL | Request, init?: RequestInit) => {
        const request = { method: String(init?.method), url: String(url), headers: { ...(init?.headers as Record<string, string>) }, body: init?.body as string | undefined };
        sent.push(request);
        const text = c.answer.encrypted === true ? encryptedFor(request, c.operationId, c.answer.body) : c.answer.body === null ? null : JSON.stringify(c.answer.body);
        return new Response(text, { status: c.answer.status, headers: { 'content-type': 'application/json' } });
    }) as typeof globalThis.fetch;
    const credential: Credential | null = c.credential === null ? null : {
        kind: c.credential.kind, bearer: c.credential.bearer, clientKey: await keyOf(c.credential.key), ...(c.credential.use === undefined ? {} : { use: c.credential.use }),
    };
    const input: Record<string, unknown> = { ...c.input };
    for (const [name, key] of Object.entries(c.keys)) input[name] = await keyOf(key);
    const client = new GenesysBrain({ endpoint: vectors.origin, credential, now: () => vectors.nowMs, fetch, random: () => 0, sleep: async () => {} });
    return { client, sent, input };
}

test('the file is its writer\'s output, byte for byte: a vector edited by hand, or a writer changed and not run, is red', () => {
    assert.equal(readFileSync(SDK_VECTORS_FILE, 'utf8'), sdkVectorsText());
    assert.equal(vectors.proofMark, PROOF_MARK);
    assert.equal(vectors.replyKeyMark, REPLY_KEY_MARK);
    assert.equal(vectors.notJsonMark, NOT_JSON_MARK);
});

test('the deepest a client reads a text of the core\'s is the file\'s, whose cases stand at it and a level past it', () => {
    assert.equal(vectors.answerMostDepth, ANSWER_MOST_DEPTH);
});

test('a search\'s mark padded as the file\'s marks: its JSON and its zeros CLEAR_WIDTH bytes, the width both SDKs seal to', () => {
    assert.equal(vectors.clearWidth, CLEAR_WIDTH);
    for (const mark of vectors.marks) assert.equal(Buffer.byteLength(JSON.stringify(mark.clear), 'utf8') + mark.pad, CLEAR_WIDTH, JSON.stringify(mark.clear));
});

test('every group holds cases, each named once: validation, requests, secrets and their forms, connect', () => {
    for (const [group, cases] of [['validation', vectors.validation], ['requests', vectors.requests], ['secrets', vectors.secrets.cases]] as const) {
        assert.ok(cases.length > 0, `${group} is empty`);
        assert.equal(new Set(cases.map((c) => c.name)).size, cases.length, `${group} names a case twice`);
    }
    assert.ok(vectors.secrets.forms.typescript.length > 0 && vectors.secrets.forms.python.length > 0, 'the forms of printing');
    assert.ok(vectors.connect.accepted.length > 0 && vectors.connect.refused.length > 0, 'connect');
    // Each group holds its kinds: both verdicts, the negative controls, a request of each operation named here, a dry run.
    assert.ok(vectors.validation.some((c) => c.valid) && vectors.validation.some((c) => !c.valid), 'verdicts of both kinds');
    assert.ok(vectors.validation.some((c) => c.name.startsWith('the negative control ')), 'the negative controls');
    for (const operationId of ['getJob', 'createKey', 'adoptKey', 'createSession', 'rotateClientKey', 'revokeKey', 'createEdgeToken']) {
        assert.ok(vectors.requests.some((c) => c.operationId === operationId), `a request of ${operationId}`);
    }
    assert.ok(vectors.requests.some((c) => c.expected.target.includes('?dryRun=true')), 'a dry run');
});

test('validation: every case\'s verdict, by the validator the SDK reads every answer with, against the table\'s schemas', () => {
    const wrong = vectors.validation.filter((c) => {
        const instance = (c.text === undefined ? c.instance : JSON.parse(c.text)) as Json;
        return (validate(instance, c.schema, resolve).length === 0) !== c.valid;
    }).map((c) => c.name);
    assert.deepEqual(wrong, []);
});

// @lesson -- red with an answer read against its declared schema (packages/sdk/src/client.ts, resolveRead), or with its opened one asking less than
// every release answers (packages/surface/src/opened.ts): a member a later server adds refused every answer that held it, its write done; or
// an answer without its job, or of a job whose id is a text of no job's, was handed to the program as one.
test('@lesson validation: what an SDK makes of each case of an answer and of a refusal, by the opened schemas both SDKs read one by: every instance of its declared schema taken; of the others, refused where a member every release answers is missing, or a value is of another type or a text of another form, and taken where a later release may answer the like', () => {
    const read = vectors.validation.filter((c) => c.taken !== undefined);
    assert.ok(read.some((c) => c.taken === true && !c.valid) && read.some((c) => c.taken === false), 'cases of both kinds');
    assert.deepEqual(read.filter((c) => c.valid && c.taken !== true).map((c) => c.name), [], 'an instance of its declared schema is taken');
    assert.deepEqual(read.filter((c) => (validate(c.instance, c.schema, resolveRead).length === 0) !== c.taken).map((c) => c.name), []);
});

test('validation: a job\'s answer the SDK reads is the answer the validator reads, and one without what every release answers is response_invalid', async () => {
    const job = vectors.validation.find((c) => c.name.startsWith('a job succeeded') && c.valid);
    const off = vectors.validation.find((c) => c.name === 'a job with no state');
    assert.ok(job !== undefined && off !== undefined);
    const credential = { kind: 'apiKey' as const, bearer: 'gbk_TEST', key: 'client' };
    const read = async (body: Json) => (await clientOf({ operationId: 'getJob', credential, input: {}, keys: {}, answer: { status: 200, body } })).client
        .getJob({ projectId: projectIdOf('demo'), jobId: `job_${'0'.repeat(32)}` });
    assert.deepEqual(await read(job.instance as Json), job.instance);
    await assert.rejects(read(off.instance as Json), (error: { code?: string }) => error.code === 'response_invalid');
});

for (const c of vectors.requests) {
    test(`requests: ${c.name}`, async () => {
        const { client, sent, input } = await clientOf(c);
        const result = await client.call(c.operationId as OperationId, input as never);
        assert.equal(sent.length, 1, 'one request');
        const request = sent[0] as Sent;
        const e = c.expected;
        assert.equal(request.method, e.method);
        assert.equal(request.url, `${vectors.origin}${e.target}`);
        assert.deepEqual(Object.keys(request.headers).sort(), [...e.headers]);
        assert.equal(request.headers['user-agent'], SELF, 'its User-Agent, the SDK\'s name and release and nothing else');
        for (const [name, value] of Object.entries(e.values)) assert.equal(request.headers[name], value, name);
        const body = request.body === undefined ? null : JSON.parse(request.body) as Record<string, Json>;
        const proofs = new Map<string, string>();
        for (const proof of e.proofs) {
            const compact = proof.in === 'header' ? request.headers[proof.name] : body?.[proof.name];
            assert.equal(typeof compact, 'string', `${proof.name} is sent`);
            proofs.set(proof.name, compact as string);
            if (proof.in === 'body') (body as Record<string, Json>)[proof.name] = PROOF_MARK;
            const [head, payload, signature, ...rest] = (compact as string).split('.');
            assert.equal(rest.length, 0, `${proof.name} is three segments`);
            assert.equal(head, Buffer.from(canonicalJson(decoded(head as string))).toString('base64url'), `${proof.name}'s header is canonical JSON`);
            assert.equal(payload, Buffer.from(canonicalJson(decoded(payload as string))).toString('base64url'), `${proof.name}'s payload is canonical JSON`);
            assert.deepEqual(decoded(head as string), proof.protected, `${proof.name}'s protected header`);
            const read = decoded(payload as string) as Record<string, Json>;
            if (proof.bodyHash === true) {
                assert.equal(read.bh, sha(request.body as string), `${proof.name}'s bh is the body's as sent`);
                delete read.bh;
            }
            assert.deepEqual(read, proof.payload, `${proof.name}'s payload`);
            const publicKey = createPublicKey({ key: publicOf(vectors.keys[proof.key] as VectorKey), format: 'jwk' });
            assert.ok(verify('sha256', Buffer.from(`${head}.${payload}`, 'ascii'), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature as string, 'base64url')), `${proof.name} verifies`);
        }
        // A reply key the SDK minted, held to the server's own reading of one -- a P-256 public key of one spelling, never the client's
        // key --, then marked.
        for (const [name, member] of Object.entries(e.body !== null && typeof e.body === 'object' ? e.body : {})) {
            if (member !== REPLY_KEY_MARK) continue;
            assert.ok(readReplyKey((body as Record<string, Json>)[name], (vectors.keys[c.credential?.key ?? 'client'] as VectorKey).thumbprint) !== null, `${name} is a reply key the core reads`);
            (body as Record<string, Json>)[name] = REPLY_KEY_MARK;
        }
        assert.deepEqual(body, e.body);
        // Each proof read by the server's own reader of its kind, at the file's instant: the request the SDK prepared is one the core takes.
        const origins = [vectors.origin];
        const bearer = c.credential?.bearer ?? '';
        for (const proof of e.proofs) {
            const compact = proofs.get(proof.name) as string;
            const jwk = publicOf(vectors.keys[proof.key] as VectorKey);
            if (proof.kind === 'request') {
                const verdict = verifyRequestProof(compact, { method: e.method, target: e.target, bearer, headers: request.headers, body: request.body === undefined ? undefined : Buffer.from(request.body) }, origins, vectors.nowMs);
                assert.deepEqual(verdict, { ok: true, jwk, thumbprint: (vectors.keys[proof.key] as VectorKey).thumbprint }, proof.name);
            } else if (proof.kind === 'key') {
                assert.ok(clientKeyProofHolds(compact, { method: e.method, target: e.target, bearer, clientKey: jwk }, origins, vectors.nowMs), proof.name);
            } else if (proof.kind === 'exchange') {
                const exchange = { method: e.method, target: e.target, providerToken: String(c.input.providerToken), clientKey: jwk, closeCompromise: c.input.closeCompromise === true };
                assert.ok(exchangeProofHolds(compact, exchange, origins, vectors.nowMs), proof.name);
            } else if (proof.kind === 'rotation-new') {
                const rotation = { newClientKey: jwk, oldKeyProof: proofs.get('oldKeyProof') as string, newKeyProof: compact };
                assert.equal(verifyRotationProofs(rotation, { method: e.method, target: e.target, bearer }, origins, vectors.nowMs).ok, true, proof.name);
            }
        }
        // The answer read whole, a secret in it a Secret (the secrets' cases print it).
        const revealed = result === null ? null : Object.fromEntries(Object.entries(result as Record<string, unknown>).map(([name, value]) => [name, value instanceof Secret ? value.reveal() : value]));
        assert.deepEqual(revealed, c.answer.body);
        if (c.boundAfter !== undefined) assert.equal(client.credential?.clientKey.thumbprint, (vectors.keys[c.boundAfter] as VectorKey).thumbprint, 'bound to the new key after');
    });
}

/** Each form of printing the file names for TypeScript, of the answer and of its secret. */
const PRINTERS: Readonly<Record<string, (result: Readonly<Record<string, unknown>>, secret: Secret) => string>> = {
    'JSON.stringify(result)': (result) => JSON.stringify(result),
    'JSON.stringify(secret)': (_, secret) => JSON.stringify(secret),
    'String(secret)': (_, secret) => String(secret),
    'template of the secret': (_, secret) => `${secret}`,
    'secret + text': (_, secret) => `${secret as unknown as string}` + ' and more',
    'util.inspect(result)': (result) => inspect(result, { depth: 8 }),
    'util.inspect(secret)': (_, secret) => inspect(secret),
    'util.format %s of the secret': (_, secret) => format('%s', secret),
    'util.format %o of the result': (result) => format('%o', result),
    'console.log(result)': (result) => {
        let text = '';
        const console = new Console({ stdout: new Writable({ write(chunk: Buffer, _encoding, done) { text += chunk.toString('utf8'); done(); } }) });
        console.log(result);
        return text;
    },
    'Object.values(result) joined': (result) => Object.values(result).join(' '),
};

test('secrets: the forms of printing the file names for TypeScript are the forms this suite prints, each refusing nothing', () => {
    assert.deepEqual(vectors.secrets.forms.typescript.map((form) => form.id).sort(), Object.keys(PRINTERS).sort());
    assert.ok(vectors.secrets.forms.typescript.every((form) => form.raises === undefined), 'a form JavaScript refuses would be one this suite does not print');
});

for (const c of vectors.secrets.cases) {
    test(`secrets: ${c.name}, in no form of printing; reveal() its one way out`, async () => {
        const { client, input } = await clientOf(c);
        const result = await client.call(c.operationId as OperationId, input as never) as unknown as Record<string, unknown>;
        const secret = result[c.secret];
        assert.ok(secret instanceof Secret, `${c.secret} is a Secret`);
        assert.equal(secret.reveal(), c.canary);
        for (const form of vectors.secrets.forms.typescript) {
            const text = (PRINTERS[form.id] as (result: Readonly<Record<string, unknown>>, secret: Secret) => string)(result, secret);
            assert.ok(!text.includes(c.canary), `${form.id} printed the canary`);
            assert.ok(text.includes(REDACTED), `${form.id} printed no [redacted]: ${text}`);
        }
        // Every member but the secret as the answer gave it.
        assert.deepEqual({ ...result, [c.secret]: c.canary }, c.answer.body);
    });
}

// @lesson -- red with an operation whose answer holds a secret and no case of the file's secrets (tools/clients/vectors.ts, secretsVectors):
// a case the writer drops, or an answer the declaration gives a secret the writer gives no case, leaves both SDKs' printing of it unheld.
test('@lesson the file\'s secrets are of exactly the operations whose answers the declaration marks a secret, x-gb-secret, the SDKs\' among SECRET_OPS', () => {
    const answering = Object.values(OPERATIONS).filter((o) => o.responses.some((r) => r.secrets.length > 0)).map((o) => o.operationId).sort();
    assert.deepEqual(answering, [...SECRET_OPS].filter((id) => id in OPERATIONS).sort(), 'the declaration\'s, as the closed list has them');
    assert.deepEqual([...new Set(vectors.secrets.cases.map((c) => c.operationId))].sort(), answering, 'a case of each, of none other');
});

test('connect: a loopback origin alone, by the rule both SDKs read, a client made with another refused by it', () => {
    for (const connect of vectors.connect.accepted) assert.equal(connectProblem(connect), null, connect);
    for (const { name, connect } of vectors.connect.refused) {
        assert.notEqual(connectProblem(connect), null, name);
        assert.throws(() => new GenesysBrain({ endpoint: vectors.origin, connect }), (error: unknown) => error instanceof GenesysBrainError && error.code === 'invalid_request'
            && error.detail === connectProblem(connect) && error.nextStep === CLIENT_STEPS.option_off_form, name);
    }
});

// ------------------------------------------------------------------ the sealing, and a call's behaviour
//
// The groups that hold what the SDK adds to an operation: each case run on a fetch of the suite's that answers the masker's certificates
// with the file's document, counting its reads, and every other request with the case's next scripted answer; the SDK's waits recorded,
// never slept; each sealed envelope opened with the file's TEST ingress key, as the masker opens it.

type Scripted =
    | { readonly status: number; readonly headers: Readonly<Record<string, string>>; readonly body: Json; readonly text?: string; readonly encrypted?: { readonly operationId: string; readonly proof?: string } }
    | { readonly throws: string };
type Outcome = { readonly ok: true } | { readonly code: string; readonly action: string; readonly status: number | null; readonly exhausted: boolean };
type Behaviour = {
    readonly sealing: { readonly environment: 'dev'; readonly anchor: Json; readonly certificates: Json; readonly ingressKey: string };
    readonly sealed: ReadonlyArray<{
        readonly name: string; readonly operationId: string; readonly credential: CredentialVector; readonly input: Record<string, Json>; readonly answer: Scripted;
        readonly expected: {
            readonly certificates: { readonly method: string; readonly target: string; readonly headers: readonly string[] };
            readonly method: string; readonly target: string; readonly headers: readonly string[]; readonly values: Record<string, string>;
            readonly envelope: { readonly protected: Record<string, Json>; readonly random: readonly string[]; readonly payload: Record<string, Json> };
            readonly proof: Json;
        };
    }>;
    readonly retries: ReadonlyArray<{
        readonly name: string; readonly operationId: string; readonly credential: CredentialVector | null; readonly input: Record<string, Json>;
        readonly options: { readonly random: number; readonly retries?: number }; readonly answers: readonly Scripted[]; readonly certificates?: ReadonlyArray<Scripted | null>;
        readonly expected: {
            readonly requests: number; readonly certificateReads?: number; readonly waits: readonly number[]; readonly clockOffsetMs: number; readonly iats?: readonly number[];
            readonly sameIdempotencyKey?: true; readonly sameMemoryId?: true; readonly outcome: Outcome; readonly canary?: string; readonly requestId?: string | null;
            readonly detail?: string; readonly cause?: ClientCause; readonly nextStep?: string; readonly answer?: Json; readonly problem?: Json; readonly write?: readonly string[];
        };
    }>;
    readonly heads: ReadonlyArray<{
        readonly name: string; readonly operationId: string; readonly credential: CredentialVector; readonly input: Record<string, Json>; readonly raw: string;
        readonly expected: { readonly requests: number; readonly clockOffsetMs: number; readonly outcome: Outcome };
    }>;
    readonly pages: ReadonlyArray<{
        readonly name: string; readonly operationId: string; readonly credential: CredentialVector; readonly input: Record<string, Json>; readonly answers: readonly Scripted[];
        readonly expected: { readonly targets: readonly string[]; readonly told: readonly Json[]; readonly items: readonly Json[]; readonly outcome: Outcome; readonly requestId?: string };
    }>;
    readonly refusals: ReadonlyArray<{
        readonly name: string; readonly operationId: string; readonly credential: CredentialVector | null; readonly input: Record<string, Json>; readonly paginate?: true;
        readonly options?: Json; readonly typescript?: true; readonly unanchored?: true; readonly certificates?: true;
        readonly expected: { readonly code: string; readonly action: string }; readonly canary?: string; readonly detail?: string; readonly issues?: Json; readonly cause?: ClientCause;
        readonly text?: string;
    }>;
    readonly clients: ReadonlyArray<{
        readonly name: string; readonly options: Record<string, Json> & { readonly credential?: { readonly kind: Json; readonly bearer: Json; readonly key?: string; readonly clientKey?: Json; readonly use?: Json } };
        readonly expected: { readonly made: true } | { readonly code: string; readonly action: string; readonly cause: ClientCause; readonly detail?: string; readonly canary?: string };
    }>;
    readonly documents: ReadonlyArray<{
        readonly name: string; readonly credential: CredentialVector; readonly input: Record<string, Json>; readonly text?: string; readonly answers: readonly Scripted[];
        readonly expected: {
            readonly sent: readonly number[]; readonly certificateReads: number; readonly waits: readonly number[]; readonly clockOffsetMs: number;
            readonly pagesSent?: ReadonlyArray<{ readonly page: number; readonly memoryId: string; readonly idempotencyKey: string }>;
            readonly pagesNamed: readonly string[]; readonly pagesFollowed: readonly boolean[];
            readonly declared?: { readonly speaker: string | null; readonly source: string | null };
            readonly outcome: { readonly pages: ReadonlyArray<{ readonly number: number; readonly jobId: string }> }
                | (Exclude<Outcome, { readonly ok: true }> & {
                    readonly document: { readonly sourceDoc: string; readonly page: number; readonly admitted: readonly number[]; readonly speaker: string | null; readonly source: string | null } | null;
                    readonly detail?: string; readonly canary?: string; readonly cause?: ClientCause; readonly requestId?: string;
                });
        };
    }>;
};

const behaviour = vectors as unknown as Behaviour;
const MINTED = '<minted>';
/** The speaker's zone a client sends where its caller gives none, as the file marks it: the machine's at the call's instant. */
const MACHINE_ZONE = '<machine>';

/** The machine's zone at an instant, read off its zone's offset as Intl names it (GMT+09:00), never through the SDK's own reading. */
function machineZoneAt(instant: number): number {
    const name = new Intl.DateTimeFormat('en-US', { timeZoneName: 'longOffset' }).formatToParts(instant).find((part) => part.type === 'timeZoneName')?.value ?? '';
    const offset = /^GMT(?:([+-])(\d{2}):(\d{2}))?$/.exec(name);
    if (offset === null) throw new Error(`an offset Intl names otherwise: ${name}`);
    return offset[1] === undefined ? 0 : (offset[1] === '-' ? -1 : 1) * (Number(offset[2]) * 60 + Number(offset[3]));
}
const CLIENT_MEMORY_ID = /^[0-7][a-f0-9]{31}$/;

/** An envelope opened as the masker opens it, with the file's TEST ingress key: its protected header and its payload. */
function opened(compact: string): { readonly header: Record<string, Json>; readonly payload: Record<string, Json> } {
    const [protectedSegment, encryptedKey, iv, ciphertext, tag, ...rest] = compact.split('.');
    assert.equal(rest.length, 0, 'five segments');
    assert.equal(encryptedKey, '', 'the encrypted key is empty');
    const header = decoded(protectedSegment as string) as Record<string, Json>;
    const ingress = vectors.keys[behaviour.sealing.ingressKey] as VectorKey;
    const shared = diffieHellman({ privateKey: createPrivateKey({ key: ingress as unknown as JsonWebKey, format: 'jwk' }), publicKey: createPublicKey({ key: header.epk as unknown as JsonWebKey, format: 'jwk' }) });
    const u32 = (n: number) => Buffer.of(n >>> 24, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff);
    const contentKey = createHash('sha256').update(Buffer.concat([u32(1), shared, u32(7), Buffer.from('A256GCM'), u32(0), u32(0), u32(256)])).digest();
    const decipher = createDecipheriv('aes-256-gcm', contentKey, Buffer.from(iv as string, 'base64url'));
    decipher.setAAD(Buffer.from(protectedSegment as string, 'ascii'));
    decipher.setAuthTag(Buffer.from(tag as string, 'base64url'));
    const plaintext = envelopeContentOf(Buffer.concat([decipher.update(Buffer.from(ciphertext as string, 'base64url')), decipher.final()]));
    assert.ok(plaintext !== null, 'the payload padded to its class, as the masker reads it');
    return { header, payload: JSON.parse(Buffer.from(plaintext).toString('utf8')) as Record<string, Json> };
}

/**
 * A fetch of the suite's: each request answered with the next scripted answer, and the certificates' route with its own, `certificates` in
 * their order, or the file's document.
 */
function scriptedFetch(answers: readonly Scripted[], certificates: ReadonlyArray<Scripted | null> = []): { readonly fetch: typeof globalThis.fetch; readonly sent: Sent[]; readonly certificateReads: () => number } {
    const sent: Sent[] = [];
    let reads = 0;
    let next = 0;
    const fetch = (async (url: string | URL | Request, init?: RequestInit) => {
        const request = { method: String(init?.method), url: String(url), headers: { ...(init?.headers as Record<string, string>) }, body: init?.body as string | undefined };
        const certificate = request.url === `${vectors.origin}/v1/masker/certificates`;
        const served = certificate ? certificates[reads++] ?? null : null;
        if (certificate && served === null) return new Response(JSON.stringify(behaviour.sealing.certificates), { status: 200, headers: { 'content-type': 'application/json' } });
        if (!certificate) sent.push(request);
        const answer = served ?? answers[next++];
        if (answer === undefined) throw new Error(`TEST: a request past the case's ${answers.length} answers`);
        if ('throws' in answer) throw Object.assign(new TypeError(answer.throws), { cause: Object.assign(new Error(answer.throws), { code: 'ECONNREFUSED' }) });
        if (answer.encrypted !== undefined) return new Response(encryptedFor(request, answer.encrypted.operationId, answer.body, answer.encrypted.proof, answer.text), { status: answer.status, headers: answer.headers });
        return new Response(answer.text ?? (answer.body === null ? null : JSON.stringify(answer.body)), { status: answer.status, headers: answer.headers });
    }) as typeof globalThis.fetch;
    return { fetch, sent, certificateReads: () => reads };
}

/** The SDK on a scripted fetch, at the file's instant, sealing under the file's anchor unless `unanchored`; its waits recorded. */
async function behavingClient(credential: CredentialVector | null, answers: readonly Scripted[], options: { readonly random?: number; readonly retries?: number; readonly unanchored?: true } = {},
    certificates?: ReadonlyArray<Scripted | null>) {
    const script = scriptedFetch(answers, certificates);
    const waits: number[] = [];
    const client = new GenesysBrain({
        endpoint: vectors.origin, now: () => vectors.nowMs, fetch: script.fetch, sleep: async (ms) => { waits.push(ms); }, random: () => options.random ?? 0,
        ...(options.retries === undefined ? {} : { retries: options.retries }),
        ...(options.unanchored === true ? {} : { environment: behaviour.sealing.environment, anchor: behaviour.sealing.anchor as never }),
        credential: credential === null ? null : { kind: credential.kind, bearer: credential.bearer, clientKey: await keyOf(credential.key), ...(credential.use === undefined ? {} : { use: credential.use }) },
    });
    return { client, waits, ...script };
}

/** The instant a request signs at: its request proof's iat, or its envelope's. */
function iatOf(request: Sent): number {
    const proof = request.headers['gb-request-proof'];
    if (proof !== undefined) return (decoded(proof.split('.')[1] as string) as { iat: number }).iat;
    return (decoded((request.body as string).split('.')[0] as string) as { iat: number }).iat;
}

/** The call's end as the file says it: none, or a refusal of its code, action, status and spending, and its step, `step` or stepOf's. */
function assertOutcome(error: unknown, outcome: Outcome, what: string, cause?: ClientCause, step?: string): void {
    if ('ok' in outcome) {
        assert.equal(error, null, `${what}: ${String(error)}`);
        return;
    }
    assert.ok(error instanceof GenesysBrainError, `${what}: ${String(error)}`);
    assert.deepEqual({ code: error.code, action: error.action, status: error.status, exhausted: error.exhausted }, outcome, what);
    assert.equal(error.nextStep, step ?? stepOf(error, cause), `${what}: its step`);
    assertSaysItsStep(error);
}

/** A refusal's printable form, its message and its String, as whoever reads it reads it: its code, its detail or title, and its step where it has one. */
function assertSaysItsStep(error: GenesysBrainError): void {
    const said = `${error.code}: ${error.detail ?? error.title}${error.nextStep === null ? '' : `; next step: ${error.nextStep}`}`;
    assert.deepEqual([error.message, String(error)], [said, `GenesysBrainError: ${said}`], 'its printable form says its step');
}

// @lesson -- red with a refusal printed with no next step, its code and its detail alone (packages/sdk/src/errors.ts, GenesysBrainError): a
// person reading a stack, a log or String(error) read no step, which a program found in nextStep and toProblem() alone. Each refusal the
// file's groups end a call on is held to it too (assertOutcome, the refusals).
test('@lesson a refusal\'s printable form says its next step: each code of both tables, the core\'s and the client\'s, and none for a code no table holds', () => {
    for (const code of [...Object.keys(PROBLEMS), ...Object.keys(CLIENT_PROBLEMS)]) assertSaysItsStep(new GenesysBrainError({ code, action: 'none', retryable: false, title: 'TEST', status: null }));
    const newer = new GenesysBrainError({ code: 'TEST_newer_code', action: 'none', retryable: false, title: 'TEST', status: 400, problem: {} });
    assert.deepEqual([newer.nextStep, newer.message], [null, 'TEST_newer_code: TEST'], 'a code no table holds: no step said');
});

/**
 * A refusal's step: its cause's where the file names one; else its code's, by the problem table for a problem the core answered, by the
 * clients' own table too for a refusal the client made, after an answer or before any request.
 */
const stepOf = (error: GenesysBrainError, cause?: ClientCause): string | null =>
    (cause !== undefined ? CLIENT_STEPS[cause] : PROBLEMS[error.code]?.nextStep ?? (error.problem === null ? CLIENT_PROBLEMS[error.code]?.nextStep : undefined)) ?? null;

/**
 * Every value of this language that JSON cannot write as itself, its writer's depth past among them: each put in turn where an input of the
 * file holds its mark. A value whose toJSON says how it is written among them, what JSON.stringify writes otherwise or as nothing at all.
 */
const NOT_JSON: ReadonlyArray<() => unknown> = [
    () => 10n, () => () => 1, () => Symbol('TEST'), () => Number.NaN, () => Number.POSITIVE_INFINITY, () => Number.NEGATIVE_INFINITY, () => [undefined],
    () => { const cycle: unknown[] = []; cycle.push(cycle); return cycle; },
    () => { let deep: unknown = []; for (let level = 0; level < 100_000; level++) deep = [deep]; return deep; },
    () => new Map([['TEST', 1]]), () => new Set(['TEST']), () => new (class Named { readonly name = 'TEST'; })(), () => Uint8Array.of(1),
    () => new Date(vectors.nowMs), () => new Secret('TEST-secret-value-0001'), () => ({ toJSON: () => undefined }), () => ({ toJSON: () => 'TEST' }),
    () => Object.assign(Object.create({ inherited: 'TEST' }) as object, { own: 'TEST' }),
];

// What the SDK checks is what it sends (packages/sdk/src/client.ts, asJson): a member written once, so that a getter read again, a bigint the
// second time, never reaches the request's writer. The controls: a member undefined within an object is no member, as JSON writes it, an
// object of no prototype, a dictionary JSON.parse could make, is written as itself, and so is null.
test('a member of a body is read once, as it is sent: a getter read again never reaches the request; one undefined within an object is no member; an object of no prototype written as itself, and null', async () => {
    const c = behaviour.refusals.find((r) => r.name.startsWith('a member within a JSON body\'s member'))!;
    let reads = 0;
    for (const [limits, written] of [[{ get requestsPerMinute() { reads += 1; return reads === 1 ? 5 : 10n; } }, { requestsPerMinute: 5 }], [{ requestsPerMinute: undefined }, {}],
        [Object.assign(Object.create(null) as object, { requestsPerMinute: 7 }), { requestsPerMinute: 7 }], [{ requestsPerMinute: null }, { requestsPerMinute: null }]] as const) {
        const { client, sent } = await behavingClient(c.credential, [{ throws: 'TEST: the transport failed' }], { retries: 0 });
        const error = await client.call('updateApp', { ...c.input, limits } as never).then(() => null, (e: unknown) => e);
        assert.equal((error as GenesysBrainError).code, 'transport_failed', String(error));
        assert.deepEqual([sent.length, (JSON.parse(sent[0]!.body as string) as { limits: unknown }).limits], [1, written]);
    }
    assert.equal(reads, 1, 'the getter read once');
});

/** A client's options of the file as this language makes them: a function's mark a function, a promise's a promise that never settles. */
function madeOf(given: unknown): unknown {
    if (given === vectors.functionMark) return () => null;
    if (given === vectors.promiseMark) return new Promise(() => {});
    if (given === null || typeof given !== 'object' || Array.isArray(given)) return given;
    return Object.fromEntries(Object.entries(given).map(([name, member]) => [name, madeOf(member)]));
}

/** An input of the file with `value` where it holds the mark of a value JSON cannot write; the input as it is where it holds none. */
function putInMark(input: unknown, value: unknown): unknown {
    if (input === vectors.notJsonMark) return value;
    if (Array.isArray(input)) return input.map((item) => putInMark(item, value));
    if (input === null || typeof input !== 'object') return input;
    return Object.fromEntries(Object.entries(input).map(([name, member]) => [name, putInMark(member, value)]));
}

/** Every printable form of a refusal: none holds the canary. */
function assertNoCanary(error: unknown, canary: string | undefined): void {
    if (canary === undefined) return;
    assert.ok(error instanceof GenesysBrainError);
    for (const printed of [error.message, String(error.detail), JSON.stringify(error.toProblem()), inspect(error.toProblem())]) assert.ok(!printed.includes(canary), `the refusal prints ${canary}`);
}

test('the sealing, the retries, the heads, the pages, the refusals and the documents each hold cases', () => {
    for (const [group, cases] of [['sealed', behaviour.sealed], ['retries', behaviour.retries], ['heads', behaviour.heads], ['pages', behaviour.pages], ['refusals', behaviour.refusals],
        ['clients', behaviour.clients], ['documents', behaviour.documents]] as const) {
        assert.ok(cases.length > 0, `${group} is empty`);
        assert.equal(new Set(cases.map((c) => c.name)).size, cases.length, `${group} names a case twice`);
    }
});

// The machine's zone at a write's and a turn's instant, sent where the caller gives none, the SDK run in a child of another time zone
// (testing/sealedZone.ts), Los Angeles's moved by its summer time. @lesson -- red with the SDK sending no zone (packages/sdk/src/client.ts,
// call): none; red with the offset's sign as Date gives it (getTimezoneOffset, minutes west): Tokyo's -540; red with the zone read once, at
// the client's making: one; red with a caller's turn zone written as given: UTC as -0 refused; or made a number: null sent as UTC.
test('@lesson the SDK sends the machine\'s zone at the instant of a write and of a turn: run in Tokyo, Los Angeles in winter and in summer, Kiritimati, UTC-12 and UTC, its payload\'s zone and its header\'s', () => {
    const [winter, summer] = [Date.parse('2027-01-15T12:00:00Z'), Date.parse('2027-03-20T12:00:00Z')];
    for (const [tz, instant, zone] of [['Asia/Tokyo', winter, 540], ['America/Los_Angeles', winter, -480], ['America/Los_Angeles', summer, -420],
        ['Pacific/Kiritimati', winter, 840], ['Etc/GMT+12', winter, -720], ['UTC', winter, 0]] as const) {
        const run = spawnSync(process.execPath, [SEALED_ZONE, String(instant)], { env: { PATH: '/usr/bin:/bin', TZ: tz }, encoding: 'utf8', timeout: 60_000 });
        assert.equal(run.status, 0, run.stderr);
        assert.deepEqual(JSON.parse(run.stdout), { write: zone, turn: zone }, `${tz} at ${new Date(instant).toISOString()}`);
    }
    // A zone its caller gives: UTC as -0 (minus a Date's offset, under UTC) sent as 0 in both, never refused as a header no canonical JSON
    // holds; one of no number refused by both before anything is sent, never made a number.
    for (const [given, sent] of [['-0', { write: 0, turn: 0 }], ['null', { write: 'refused', turn: 'refused' }], ['true', { write: 'refused', turn: 'refused' }],
        ['false', { write: 'refused', turn: 'refused' }]] as const) {
        const run = spawnSync(process.execPath, [SEALED_ZONE, String(winter), given], { env: { PATH: '/usr/bin:/bin', TZ: 'Asia/Tokyo' }, encoding: 'utf8', timeout: 60_000 });
        assert.equal(run.status, 0, run.stderr);
        assert.deepEqual(JSON.parse(run.stdout), sent, `the zone its caller gives: ${given}`);
    }
});

for (const c of behaviour.sealed) {
    test(`sealed: ${c.name}`, async () => {
        const { client, sent, certificateReads } = await behavingClient(c.credential, [c.answer]);
        await assert.doesNotReject(client.call(c.operationId as OperationId, c.input as never), 'sealed and sent, never refused before its request');
        assert.equal(certificateReads(), 1, 'the certificates read once, before the envelope');
        assert.equal(sent.length, 1);
        const request = sent[0] as Sent;
        const e = c.expected;
        assert.equal(request.method, e.method);
        assert.equal(request.url, `${vectors.origin}${e.target}`);
        assert.deepEqual(Object.keys(request.headers).sort(), [...e.headers]);
        assert.equal(request.headers['user-agent'], SELF, 'its User-Agent, the SDK\'s name and release and nothing else');
        for (const [name, value] of Object.entries(e.values)) assert.equal(request.headers[name], value, name);
        const { header, payload } = opened(request.body as string);
        const random = Object.fromEntries(e.envelope.random.map((name) => [name, header[name]]));
        assert.deepEqual(Object.fromEntries(Object.entries(header).filter(([name]) => !e.envelope.random.includes(name))), e.envelope.protected, 'the envelope\'s protected header');
        assert.equal(typeof random.mid, 'string');
        assert.match(random.mid as string, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/, 'the envelope\'s id, a UUIDv4');
        const expectedPayload = { ...e.envelope.payload };
        if (expectedPayload.memoryId === MINTED) {
            assert.match(String(payload.memoryId), CLIENT_MEMORY_ID, 'a memory id minted in a client\'s form');
            expectedPayload.memoryId = payload.memoryId as Json;
        }
        if (expectedPayload.zone === MACHINE_ZONE) expectedPayload.zone = machineZoneAt(vectors.nowMs);
        assert.deepEqual(payload, expectedPayload, 'the payload, opened with the TEST ingress key');
        const [proofHead, empty, signature] = (request.headers['gb-envelope-proof'] as string).split('.');
        assert.equal(empty, '', 'a detached proof');
        assert.deepEqual(decoded(proofHead as string), e.proof);
        const signer = createPublicKey({ key: publicOf(vectors.keys[c.credential.key] as VectorKey), format: 'jwk' });
        assert.ok(verify('sha256', Buffer.from(`${proofHead}.${Buffer.from(request.body as string).toString('base64url')}`, 'ascii'), { key: signer, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature as string, 'base64url')));
    });
}

/** A retry case of the file run, its requests, waits and the clock's correction held to what it expects. */
async function checkRetry(c: (typeof behaviour.retries)[number]): Promise<void> {
    const { client, sent, waits, certificateReads } = await behavingClient(c.credential, c.answers, c.options, c.certificates);
    let answer: unknown;
    const error = await client.call(c.operationId as OperationId, c.input as never).then((value) => { answer = value; return null; }, (e: unknown) => e);
    const e = c.expected;
    assertOutcome(error, e.outcome, c.name, e.cause, e.nextStep);
    if (e.answer !== undefined) assert.deepEqual(answer, e.answer, 'the answer, handed back as it came');
    if (e.problem !== undefined) assert.deepEqual((error as GenesysBrainError).problem, e.problem, 'what the refusal keeps of the problem');
    assertNoCanary(error, e.canary);
    if (e.requestId !== undefined) assert.equal((error as GenesysBrainError).requestId, e.requestId, 'the request\'s id its step has its caller report it with');
    if (e.detail !== undefined) assert.equal((error as GenesysBrainError).detail, e.detail, 'the detail, as the other language says it');
    assert.equal(sent.length, e.requests, 'the requests sent');
    assert.deepEqual(waits, e.waits, 'the waits asked for');
    assert.equal(client.clockOffsetMs, e.clockOffsetMs, 'the clock\'s correction');
    if (e.certificateReads !== undefined) assert.equal(certificateReads(), e.certificateReads, 'the certificates\' reads');
    if (e.iats !== undefined) assert.deepEqual(sent.map(iatOf), e.iats, 'the instant each request signs at');
    if (e.sameIdempotencyKey === true) assert.equal(new Set(sent.map((r) => r.headers['idempotency-key'])).size, 1, 'one Idempotency-Key');
    if (e.sameIdempotencyKey === true) assert.ok(sent.every((r) => typeof r.headers['idempotency-key'] === 'string'));
    if (e.sameMemoryId === true) assert.equal(new Set(sent.map((r) => opened(r.body as string).payload.memoryId)).size, 1, 'one memory id');
    const write = error instanceof GenesysBrainError ? error.write : null;
    assert.deepEqual(write === null ? undefined : Object.keys(write).sort(), e.write === undefined ? undefined : [...e.write].sort(), 'what its refusal says the write was sent under');
    if (write === null) return;
    const request = sent.at(-1)!;
    const { header, payload } = 'gb-envelope-proof' in request.headers ? opened(request.body as string) : { header: {} as Record<string, Json>, payload: {} as Record<string, Json> };
    const under = { idempotencyKey: request.headers['idempotency-key'], memoryId: payload.memoryId, message: header.msg, zone: payload.zone ?? header.zone };
    assert.deepEqual(write, Object.fromEntries(Object.entries(under).filter(([, value]) => value !== undefined)), 'each what the requests carried');
    assert.deepEqual((error as GenesysBrainError).toProblem().write, write);
}

for (const c of behaviour.retries) test(`retries: ${c.name}`, () => checkRetry(c));

// @lesson -- red with an operation the clients send again with no key, by its declaration, and no retry vector of a form
// (tools/clients/vectors.ts, retryCases): a write declared repeatable whose vectors the writer drops, or a POST declared safe the writer gives
// none, leaves both SDKs unheld to the declaration. A retry vector sends a write again with no key where its first answer is refused
// retryably or never comes.
test('@lesson every operation the clients send again with no key by its declaration -- a write declared repeatable, a POST declared safe -- has retry vectors in both forms, refused retryably and its transport throwing, each sent again, and no other write has: x-gb-repeatable and x-gb-safe, as REPEATABLE_WRITES and SAFE_OPS close them among the SDKs\' operations', () => {
    const declared = new Map(SURFACE.operations.map((o) => [o.operationId, o]));
    const ours = (ids: Iterable<string>) => [...new Set(ids)].filter((id) => id in OPERATIONS).sort();
    const marked = (flag: 'x-gb-repeatable' | 'x-gb-safe') => ours(SURFACE.operations.filter((o) => o[flag] === true).map((o) => o.operationId));
    assert.deepEqual(marked('x-gb-repeatable'), ours(REPEATABLE_WRITES), 'the writes declared repeatable, as the closed list has them');
    assert.deepEqual(marked('x-gb-safe'), ours(SAFE_OPS), 'the operations declared safe, as the closed list has them');
    const again = ours([...marked('x-gb-repeatable'), ...marked('x-gb-safe')].filter((id) => declared.get(id)?.method !== 'get'));
    // A write with no key: no GET, and no key the client mints (x-gb-idempotency) or is given.
    const keyless = (c: (typeof behaviour.retries)[number]) => declared.get(c.operationId)?.method !== 'get' && declared.get(c.operationId)?.['x-gb-idempotency'] !== 'required'
        && !('idempotencyKey' in c.input);
    const sentAgain = (form: (first: Scripted) => boolean) => ours(behaviour.retries.filter((c) => keyless(c) && form(c.answers[0]!) && c.expected.requests > 1).map((c) => c.operationId));
    assert.deepEqual(sentAgain((first) => 'status' in first && (first.body as { readonly retryable?: unknown } | null)?.retryable === true), again, 'refused retryably');
    assert.deepEqual(sentAgain((first) => 'throws' in first), again, 'its transport throwing');
});

// @lesson -- red in the Python SDK with an answer's head read as http.client reads it (genesysbrain/client.py, urllib_transport): a
// fold kept in its value, a bare LF read as a line's end and its Date correcting the clock, the fields past a space before a colon read
// as the body. The same bytes on a socket, through the platform's fetch: the call's end, its requests and its clock, as the file says.
for (const c of behaviour.heads) {
    test(`heads: ${c.name}`, async () => {
        let requests = 0;
        const server = createServer((socket: Socket) => {
            let head = '';
            socket.on('data', (chunk: Buffer) => {
                head += chunk.toString('latin1');
                if (!head.includes('\r\n\r\n') || socket.writableEnded) return;
                requests += 1;
                socket.end(Buffer.from(c.raw, 'latin1'));
            });
            socket.on('error', () => {});
        });
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        try {
            const client = new GenesysBrain({
                endpoint: vectors.origin, connect: `http://127.0.0.1:${(server.address() as { port: number }).port}`, now: () => vectors.nowMs, retries: 0, sleep: async () => {},
                credential: { kind: c.credential.kind, bearer: c.credential.bearer, clientKey: await keyOf(c.credential.key) },
            });
            const error = await client.call(c.operationId as OperationId, c.input as never).then(() => null, (e: unknown) => e);
            assertOutcome(error, c.expected.outcome, c.name);
            assert.deepEqual([requests, client.clockOffsetMs], [c.expected.requests, c.expected.clockOffsetMs], 'the requests sent and the clock\'s correction');
        } finally {
            await new Promise<void>((resolve) => server.close(() => resolve()));
        }
    });
}

// @lesson -- red with a Date read in the caller's time zone (packages/sdk/src/client.ts, httpDateMs): under UTC, as the suites run, a reading
// in the local zone is the same; under another zone the clock moves by its offset. Each case of a Date, under two zones more.
test('@lesson each case of a Date gives one correction under America/Los_Angeles and Asia/Kolkata as under UTC', async () => {
    const zone = process.env.TZ;
    try {
        for (const tz of ['America/Los_Angeles', 'Asia/Kolkata']) {
            process.env.TZ = tz;
            for (const c of behaviour.retries.filter((r) => r.name.includes(' Date'))) await checkRetry(c);
        }
    } finally {
        if (zone === undefined) delete process.env.TZ;
        else process.env.TZ = zone;
    }
});

// @lesson -- red with a page read against its reply's envelope (packages/sdk/src/client.ts, answersPage): an encrypted list refused by
// paginate before any request; with one reply key for every page (client.ts, call); with a page's cursor not sent as the next one's; or
// with a page's members beside its data told to no one (paginate's `page`), an empty page's presentation lost with them.
for (const c of behaviour.pages) {
    test(`@lesson pages: ${c.name}`, async () => {
        const { client, sent } = await behavingClient(c.credential, c.answers);
        const items: unknown[] = [];
        const told: unknown[] = [];
        const walk = async () => {
            for await (const item of client.paginate(c.operationId as PagedOperationId, c.input as never, { page: (page) => { told.push(page); } })) items.push(item);
        };
        const error = await walk().then(() => null, (e: unknown) => e);
        assertOutcome(error, c.expected.outcome, c.name);
        if (c.expected.requestId !== undefined) assert.equal((error as GenesysBrainError).requestId, c.expected.requestId, 'the refused page\'s request\'s id');
        assert.deepEqual(sent.map((r) => r.url), c.expected.targets.map((target) => `${vectors.origin}${target}`), 'each page asked at the cursor the page before gave');
        const keys = sent.map((r) => (JSON.parse(r.body as string) as { replyKey: { x: string } }).replyKey.x);
        assert.equal(new Set(keys).size, sent.length, 'a reply key of its own for each page');
        assert.deepEqual(items, c.expected.items, 'the items, in their order');
        assert.deepEqual(told, c.expected.told, 'each page told whole, as its call answered it');
    });
}

// @lesson -- red with a value JSON cannot write as itself sent by an unguarded JSON.stringify (packages/sdk/src/client.ts, inputsOf and
// asJson): a bigint thrown as the language's TypeError, a NaN sent as null, a function left out of the body; or refused by another cause's
// step, input_off_schema's, which reads a place off a schema: each value of this language where the file marks one, the same refusal.
for (const c of behaviour.refusals) {
    test(`refusals: ${c.name}`, async () => {
        const given = c.text === undefined ? c.input : JSON.parse(c.text) as unknown;
        const marked = JSON.stringify(putInMark(given, null)) !== JSON.stringify(given);
        for (const input of marked ? NOT_JSON.map((value) => putInMark(given, value())) : [given]) {
            const { client, sent, certificateReads } = await behavingClient(c.credential, [], c.unanchored === true ? { unanchored: true } : {});
            const call = async () => {
                if (c.certificates === true) {
                    await client.certificates();
                    return;
                }
                if (c.paginate === true) {
                    for await (const _ of client.paginate(c.operationId as 'listKeys', input as never, c.options as never)) break;
                    return;
                }
                await client.call(c.operationId as OperationId, input as never, c.options as never);
            };
            const error = await call().then(() => null, (e: unknown) => e);
            assert.ok(error instanceof GenesysBrainError, `the SDK's own refusal: ${String(error)}`);
            assert.deepEqual({ code: error.code, action: error.action, status: error.status }, { ...c.expected, status: null });
            if (c.detail !== undefined) assert.equal(error.detail, c.detail, 'the detail, as the other language says it');
            if (c.issues !== undefined) assert.deepEqual(error.problem, { issues: c.issues }, 'the issue, as the other language and the masker say it');
            assert.equal(error.nextStep, stepOf(error, c.cause), 'its cause\'s step, or its code\'s where that one holds');
            assertSaysItsStep(error);
            assert.equal(sent.length + certificateReads(), 0, 'refused before any request');
            assertNoCanary(error, c.canary);
        }
    });
}

// @lesson -- red with a client made of a value of another form refused by the language's error, of no code and no step, or an option it does
// not take read past (packages/sdk/src/client.ts, the constructor): each the SDK's own refusal, as a request's input is, before any request.
for (const c of behaviour.clients) {
    test(`@lesson clients: ${c.name}`, async () => {
        const { credential, ...given } = c.options;
        const rest = madeOf(given) as Record<string, unknown>;
        const options = credential === undefined ? rest : {
            ...rest, credential: { kind: credential.kind, bearer: credential.bearer, clientKey: credential.key === undefined ? credential.clientKey : await keyOf(credential.key), ...(credential.use === undefined ? {} : { use: credential.use }) },
        };
        let error: unknown = null;
        let sent = 0;
        try {
            new GenesysBrain({ fetch: (async () => { sent += 1; throw new TypeError('TEST: no request'); }) as typeof globalThis.fetch, ...options } as never);
        } catch (thrown) {
            error = thrown;
        }
        assert.equal(sent, 0, 'no request');
        if ('made' in c.expected) {
            assert.equal(error, null, String(error));
            return;
        }
        assert.ok(error instanceof GenesysBrainError, `the SDK's own refusal: ${String(error)}`);
        assert.deepEqual({ code: error.code, action: error.action, status: error.status }, { code: c.expected.code, action: c.expected.action, status: null });
        assert.equal(error.nextStep, CLIENT_STEPS[c.expected.cause], 'its cause\'s step');
        if (c.expected.detail !== undefined) assert.equal(error.detail, c.expected.detail, 'the detail, as the other language says it');
        assertSaysItsStep(error);
        assertNoCanary(error, c.expected.canary);
    });
}

// @lesson -- red with a call's options read by their declared members alone, one it does not take read past, never refused (packages/sdk/src/
// client.ts, call), where the Python SDK refuses a keyword it does not take: refused by its place before any request, as a credential of
// another form a call is given, or set on the client, is refused as one the client is made with.
test('@lesson a call\'s option it does not take is refused by its place before any request, named in four scripts, at a call, a walk and a document; a credential of another form refused, a call\'s or one set on the client', async () => {
    const apiKey = { kind: 'apiKey', bearer: `gbk_${'TEST'.repeat(10)}TES`, key: 'client' } as const;
    const job = { projectId: projectIdOf('demo'), jobId: `job_${'0'.repeat(32)}` };
    const { client, sent, certificateReads } = await behavingClient(apiKey, []);
    const refusalOf = (made: () => Promise<unknown>) => made().then(() => null, (error: unknown) => error);
    for (const name of ['velmorande', 'тевашорн', '泽瓦洛岚', 'زيفالورن']) {
        const document = { projectId: job.projectId, spaceId: `space_${'00112233aabb'.repeat(2)}`, pages: ['TEST page.'] };
        for (const error of [await refusalOf(() => client.call('getJob', job, { [name]: true } as never)), await refusalOf(() => client.getJob(job, { answered: () => {}, [name]: 1 } as never)),
            await refusalOf(async () => { for await (const _ of client.paginate('listKeys', { projectId: job.projectId }, { [name]: 1 } as never)) break; }),
            await refusalOf(() => client.ingestDocument(document, { [name]: 1 } as never))]) {
            assert.ok(error instanceof GenesysBrainError, String(error));
            assert.deepEqual([error.code, error.nextStep, sent.length + certificateReads()], ['invalid_request', CLIENT_STEPS.keyword_unknown, 0], name);
            assert.match(String(error.detail), /^the call's option at place [01], from 0, is none it takes$/u, name);
            assertNoCanary(error, name);
        }
    }
    const offForm = (error: unknown) => error instanceof GenesysBrainError && error.code === 'invalid_request' && error.nextStep === CLIENT_STEPS.option_off_form;
    for (const credential of [{ kind: 'TEST-kind', bearer: apiKey.bearer, clientKey: await keyOf('client') }, { kind: 'apiKey', bearer: 7, clientKey: await keyOf('client') },
        { kind: 'apiKey', bearer: apiKey.bearer, clientKey: publicOf(vectors.keys.client as VectorKey) }, 'TEST-credential']) {
        assert.ok(offForm(await refusalOf(() => client.getJob(job, { credential } as never))), JSON.stringify(credential));
        assert.throws(() => { client.credential = credential as never; }, offForm, JSON.stringify(credential));
    }
    assert.ok(offForm(await refusalOf(() => client.getJob(job, 'TEST-options' as never))), 'options of another form than an object');
    const strayMember = (error: unknown) => error instanceof GenesysBrainError && error.nextStep === CLIENT_STEPS.keyword_unknown && error.detail === 'a credential\'s member at place 3, from 0, is none it takes';
    const held = await keyOf('client');
    assert.throws(() => { client.credential = { kind: 'apiKey', bearer: apiKey.bearer, clientKey: held, velmorande: 1 } as never; }, strayMember, 'a member a credential does not take, by its place');
    assert.equal(sent.length + certificateReads(), 0, 'no request');
});

test('the refusals mark a value JSON cannot write in six cases, each run with every value of this language', () => {
    const marked = behaviour.refusals.filter((c) => JSON.stringify(c.input).includes(JSON.stringify(vectors.notJsonMark)));
    assert.equal(marked.length, 6);
    assert.ok(marked.every((c) => c.cause === 'input_not_json' && c.text === undefined));
});

// @lesson -- red with a refusal of a document that sent back what its caller wrote (packages/sdk/src/client.ts, ingestDocument and
// resumptionProblem; packages/client/src/document.ts, planned): the file's cases of a name in four scripts as the document's id, a page's
// number, the stop's document, its page and a page it admitted, each refused by where it stands, the detail the other language's.
for (const c of behaviour.documents) {
    test(`documents: ${c.name}`, async () => {
        const { client, sent, waits, certificateReads } = await behavingClient(c.credential, c.answers);
        let result: unknown = null;
        const error = await client.ingestDocument((c.text === undefined ? c.input : JSON.parse(c.text)) as never).then((r) => { result = r; return null; }, (e: unknown) => e);
        const e = c.expected;
        const pages = sent.map((request) => ({ request, payload: opened(request.body as string).payload }));
        assert.deepEqual(pages.map((p) => Number((p.payload.provenance as { pageNumber: string }).pageNumber)), [...e.sent], 'the pages sent, one a request');
        assert.deepEqual(pages.map((p) => p.request.headers['gb-document-page']), [...e.pagesNamed], 'each request names its page in its header');
        assert.deepEqual(pages.map((p) => p.request.headers['gb-pages-follow'] ?? null), e.pagesFollowed.map((follows) => (follows ? 'true' : null)), 'each request says whether others follow its page');
        for (const page of new Set(e.sent)) {
            const of = pages.filter((p) => Number((p.payload.provenance as { pageNumber: string }).pageNumber) === page);
            assert.equal(new Set(of.map((p) => p.payload.memoryId)).size, 1, `page ${page}: one memory id`);
            assert.equal(new Set(of.map((p) => p.request.headers['idempotency-key'])).size, 1, `page ${page}: one key`);
        }
        for (const given of e.pagesSent ?? []) {
            const of = pages.find((p) => Number((p.payload.provenance as { pageNumber: string }).pageNumber) === given.page);
            assert.ok(of !== undefined);
            assert.deepEqual([of.payload.memoryId, of.request.headers['idempotency-key']], [given.memoryId, given.idempotencyKey], `page ${given.page}: the stop's memory id and key`);
        }
        // Every request declares what the case says, its speaker and its source, and none where it says none.
        const declared = e.declared ?? { speaker: null, source: null };
        for (const p of pages) assert.deepEqual([p.payload.speaker ?? null, p.payload.source ?? null], [declared.speaker, declared.source], 'each request declares the document\'s writing');
        assert.equal(certificateReads(), e.certificateReads, 'the certificates\' reads');
        assert.deepEqual(waits, e.waits, 'the waits asked for');
        assert.equal(client.clockOffsetMs, e.clockOffsetMs, 'the clock\'s correction');
        if ('pages' in e.outcome) {
            assert.equal(error, null, String(error));
            assert.deepEqual((result as { pages: Array<{ number: number; jobId: string }> }).pages.map((p) => ({ number: p.number, jobId: p.jobId })), e.outcome.pages);
            return;
        }
        // A refusal says its cause's step where the file names one, its code's where that one holds, the core's or the client's own: a step
        // that sends its caller to the document's stop, said beside one.
        const { document, detail, canary, cause, requestId, ...rest } = e.outcome;
        assertOutcome(error, rest, c.name, cause);
        if (requestId !== undefined) assert.equal((error as GenesysBrainError).requestId, requestId, 'the request\'s id its answer named');
        if (detail !== undefined) assert.equal((error as GenesysBrainError).detail, detail, 'the detail, as the other language says it');
        if (/\bfrom its stop\b/.test(String((error as GenesysBrainError).nextStep))) assert.notEqual((error as GenesysBrainError).document, null, 'a step resuming from the stop, said beside one');
        assertNoCanary(error, canary);
        const stopped = (error as GenesysBrainError).document ?? null;
        const summary = stopped === null ? null
            : { sourceDoc: stopped.sourceDoc, page: stopped.page, admitted: stopped.ingested.map((p) => p.number), speaker: stopped.speaker ?? null, source: stopped.source ?? null };
        assert.deepEqual(summary, document, 'where the document stopped, and what its pages declared');
        if (document !== null) assert.deepEqual((error as GenesysBrainError).toProblem().document, JSON.parse(JSON.stringify(stopped)), 'the stop in the problem a program reads');
    });
}

test('a page whose transport throws stops its document there: transport_failed, with the stop that resumes it and the pages before it admitted', async () => {
    const c = behaviour.documents.find((d) => d.name.startsWith('a document stopped at its second page'))!;
    const { client, sent } = await behavingClient(c.credential, [c.answers[0]!, { throws: 'TEST: the transport failed' }]);
    const error = await client.ingestDocument(c.input as never).then(() => null, (e: unknown) => e);
    assertOutcome(error, { code: 'transport_failed', action: 'retry', status: null, exhausted: false }, 'the second page\'s transport');
    const stop = (error as GenesysBrainError).document;
    assert.deepEqual([stop?.page, stop?.ingested.map((p) => p.number), sent.length], [2, [1], 2], 'where it stopped, for resume');
});

test('a document\'s project or Space of another form, the file\'s cases: refused under ingestDocument, the call the person made, with the input it names, before any request', async () => {
    const cases = behaviour.documents.filter((c) => c.name.startsWith('a document\'s project\'s id') || c.name.startsWith('a document\'s Space\'s id'));
    assert.equal(cases.length, 16);
    for (const c of cases) {
        const { client, sent } = await behavingClient(c.credential, c.answers);
        const error = await client.ingestDocument(c.input as never).then(() => null, (e: unknown) => e);
        assert.ok(error instanceof GenesysBrainError, c.name);
        const named = c.name.startsWith('a document\'s project') ? 'projectId' : 'spaceId';
        const detail = String(error.detail);
        const written = String((c.input as Record<string, unknown>)[named]);
        assert.deepEqual([detail.split(': ')[0], /: a string that matches \^(?:prj|space)_\[a-f0-9\]\{24\}\$$/.test(detail), written !== '' && detail.includes(written), sent.length],
            [`ingestDocument's ${named}`, true, false, 0], `${c.name}: ${detail}`);
    }
});

// @lesson -- red in the Python SDK with a mapping's members placed in the order its dict holds them (genesysbrain/validate.py, client.py):
// a member named by its place, an array index's name among them, named at another place than the TypeScript SDK names it.
test('@lesson memberOrders: an object\'s members in the order JSON.parse lists them, the file\'s cases, each case named once', () => {
    const cases = (vectors as unknown as { readonly memberOrders: ReadonlyArray<{ readonly name: string; readonly text: string; readonly order: readonly string[] }> }).memberOrders;
    assert.ok(cases.length >= 5 && new Set(cases.map((c) => c.name)).size === cases.length);
    for (const c of cases) assert.deepEqual(Object.keys(JSON.parse(c.text) as object), c.order, c.name);
});

/** The anchor's hot states merged: what a store holds with a client's own, as both SDKs merge them. */
const anchorStates = (vectors as unknown as { readonly anchorStates: ReadonlyArray<{ readonly name: string; readonly snapshots: readonly Json[]; readonly merged: Json | null }> }).anchorStates;

test('anchorStates: the group holds cases of both verdicts, each named once', () => {
    assert.ok(anchorStates.some((c) => c.merged === null) && anchorStates.some((c) => c.merged !== null), 'a merge and a refusal');
    assert.equal(new Set(anchorStates.map((c) => c.name)).size, anchorStates.length);
});

for (const c of anchorStates) {
    test(`anchorStates: ${c.name}`, () => {
        const merge = () => mergedAnchorState(...(c.snapshots as never[]));
        if (c.merged === null) assert.throws(merge, TypeError);
        else assert.deepEqual(merge(), c.merged);
    });
}
