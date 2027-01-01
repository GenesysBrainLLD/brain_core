// TEST MATERIAL ONLY. The writer of packages/client/vectors.json, the vectors every client of the sealed entry passes: the TypeScript
// package (packages/client/src/vectors.test.ts), its Python twin (packages/anchor/python/client_vectors_test.py), and any client written
// from docs/architecture/formats/client.md. THE FILE IS WRITTEN WITH NEITHER CLIENT: every byte comes from node:crypto and the canonical JSON both
// take, in a few lines of its own, so that a client's mistake is not cancelled by the writer; one thumbprint is RFC 9449's own.
// ES256 SIGNATURES ARE RANDOMIZED: the segments a proof signs are compared byte for byte and a signature verified; a run keeps the file's
// signature while its bytes are the same, and a document case's job while the case keeps its name, so a run that adds cases changes only
// theirs. AES-GCM is not, once its IV and its key are fixed: an envelope and a reply of gbcrep/1 are compared byte for byte, their
// ephemeral keys and IVs the file's, what no client does outside a suite. The keys are fixed, their private JWKs in the file, marked
// TEST MATERIAL; a second run reuses them, --fresh mints new ones.
// Usage: tools/node packages/client/src/testing/vectors.ts [--fresh]

import { createCipheriv, createECDH, createHash, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, sign, verify } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { invokedAsScript } from '../../../../tools/script.ts';
import { canonicalJson } from '../../../anchor/src/canonicalJson.ts';
import { MAX_CONTENT_UNITS, MAX_PAGE_LIST_RUNS } from '../../../masker-wire/src/index.ts';
import { PROBLEMS, problemOf, type ProblemCode } from '../../../surface/src/problems.ts';
import { OTHER_PROJECT_IDS, OTHER_SPACE_IDS, projectIdOf, spaceIdOf } from '../../../seal/src/testing/ids.ts';
import { renderedVectors } from './renderedVectors.ts';

export const VECTORS_FILE = join(import.meta.dirname, '..', '..', 'vectors.json');

const TEST_MATERIAL = 'TEST MATERIAL ONLY: never a key of a person, a client or a deployment.';

export type VectorKey = { readonly kty: 'EC'; readonly crv: 'P-256'; readonly x: string; readonly y: string; readonly d: string; readonly thumbprint: string };

const b64 = (bytes: Uint8Array | string): string => Buffer.from(bytes).toString('base64url');
const sha = (bytes: Uint8Array | string): Buffer => createHash('sha256').update(bytes).digest();
const shaB64 = (bytes: Uint8Array | string): string => sha(bytes).toString('base64url');
const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString('hex');

const publicOf = ({ kty, crv, x, y }: VectorKey) => ({ kty, crv, x, y });

function minted(): VectorKey {
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const { x, y, d } = privateKey.export({ format: 'jwk' }) as { x: string; y: string; d: string };
    return { kty: 'EC', crv: 'P-256', x, y, d, thumbprint: shaB64(canonicalJson({ crv: 'P-256', kty: 'EC', x, y })) };
}

const privateOf = (key: VectorKey) => createPrivateKey({ key: { kty: key.kty, crv: key.crv, x: key.x, y: key.y, d: key.d }, format: 'jwk' });
const publicKeyOf = (key: VectorKey) => createPublicKey({ key: publicOf(key), format: 'jwk' });

/** A signature of `key` over `input`, the file's own while it verifies, so that a run changes no case it does not touch. */
function signatureOver(key: VectorKey, input: string, kept: string | undefined): string {
    const bytes = Buffer.from(input, 'ascii');
    if (kept !== undefined && verify('sha256', bytes, { key: publicKeyOf(key), dsaEncoding: 'ieee-p1363' }, Buffer.from(kept, 'base64url'))) return kept;
    return sign('sha256', bytes, { key: privateOf(key), dsaEncoding: 'ieee-p1363' }).toString('base64url');
}

/** An envelope's plaintext, in a few lines of the writer's own: the payload's length in 4 bytes, the payload, zeros to the least power of two that holds it. */
function paddedPlaintext(payload: Buffer): Buffer {
    let size = 1;
    while (size < payload.length) size *= 2;
    const out = Buffer.alloc(4 + size);
    out.writeUInt32BE(payload.length, 0);
    payload.copy(out, 4);
    return out;
}

/** An ingest's payload of `bytes` bytes of UTF-8, its content's words filled out to them. */
function ingestOf(bytes: number): string {
    const around = (content: string) => `{"content":"${content}","memoryId":"0123456789abcdef0123456789abcdef"}`;
    const content = `TEST: met Ada Lovelace in Café Central.${'.'.repeat(bytes - Buffer.byteLength(around('TEST: met Ada Lovelace in Café Central.'), 'utf8'))}`;
    return around(content);
}

/** The sorted JSON of a protected header, an array's order kept, as docs/architecture/formats/client.md writes it. */
function headerJson(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map(headerJson).join(',')}]`;
    if (value !== null && typeof value === 'object') {
        const members = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
        return `{${members.map(([k, v]) => `${JSON.stringify(k)}:${headerJson(v)}`).join(',')}}`;
    }
    return JSON.stringify(value);
}

const u32 = (n: number) => Buffer.of(n >>> 24, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff);
const concatKdf = (shared: Uint8Array) => sha(Buffer.concat([u32(1), shared, u32(7), Buffer.from('A256GCM'), u32(0), u32(0), u32(256)]));

const prefixed = (bytes: Uint8Array) => Buffer.concat([Buffer.from(`${bytes.length}:`), bytes]);

export const ORIGIN = 'https://api.example.test';
const ALIAS = 'https://api.eu.example.test';
/** The project and the Spaces the vectors name, in the forms the server mints them. */
const PROJECT = projectIdOf('demo');
const S1 = spaceIdOf('s1');
const S2 = spaceIdOf('s2');
const SEARCH = `/v1/projects/${PROJECT}/search`;
const INGEST = `/v1/projects/${PROJECT}/spaces/${S1}/memories`;
const JOB = `/v1/projects/${PROJECT}/jobs/job_${'a'.repeat(32)}`;
const EDGE_TOKENS = '/v1/edge-tokens';

type Old = { keys?: Record<string, VectorKey>; salt?: string; [group: string]: unknown };

/** The vectors, from the file being rewritten when there is one, unless `fresh`. */
export function buildVectors(fresh = false): Record<string, unknown> {
    const old: Old = !fresh && existsSync(VECTORS_FILE) ? JSON.parse(readFileSync(VECTORS_FILE, 'utf8')) as Old : {};
    const keys: Record<string, VectorKey> = {};
    for (const name of ['client', 'next', 'ingress', 'ephemeral', 'reply', 'replyEphemeral', 'replySign', 'otherSign', 'renderEphemeral']) keys[name] = old.keys?.[name] ?? minted();
    const signed = (group: string, name: string, member = 'compact'): string | undefined => {
        const found = (old[group] as Array<Record<string, unknown>> | undefined)?.find((c) => c.name === name)?.[member];
        return typeof found === 'string' ? found.split('.').at(-1) : undefined;
    };
    const client = keys.client as VectorKey;
    const next = keys.next as VectorKey;
    const salt = 'AAECAwQFBgcICQoLDA0ODw';
    const iat = 1_800_000_000;
    const bearer = `gbs_${'TEST'.repeat(10)}TES`;
    const providerToken = 'TEST.provider.token';

    const commitments = [
        { name: 'the client\'s key under a salt of the counting bytes', jkt: client.thumbprint, salt },
        { name: 'the next key under the same salt', jkt: next.thumbprint, salt },
        { name: 'the client\'s key under another salt', jkt: client.thumbprint, salt: 'D_79_fz7-vn49_b19PPy8Q' },
    ].map((c) => {
        const bytes = Buffer.concat([prefixed(Buffer.from('gb/1/nonce')), prefixed(Buffer.from(c.jkt)), prefixed(Buffer.from(c.salt, 'base64url'))]);
        return { ...c, bytes: hex(bytes), nonce: `gbk1.${shaB64(bytes)}` };
    });

    const compactProof = (group: string, name: string, key: VectorKey, header: Record<string, unknown>, payload: Record<string, unknown>) => {
        const protectedSegment = b64(canonicalJson(header));
        const payloadSegment = b64(canonicalJson(payload));
        const input = `${protectedSegment}.${payloadSegment}`;
        return { protected: protectedSegment, payload: payloadSegment, compact: `${input}.${signatureOver(key, input, signed(group, name))}` };
    };

    const exchangeProofs = [
        { name: 'at the configured origin', origin: ORIGIN, target: '/v1/sessions' },
        { name: 'at an alias listed', origin: ALIAS, target: '/v1/sessions' },
        { name: 'the closure of a compromise, under the proof', origin: ORIGIN, target: '/v1/sessions', closeCompromise: true },
    ].map((c) => ({
        ...c, key: 'client', iat, providerToken,
        ...compactProof('exchangeProofs', c.name, client, { alg: 'ES256', typ: 'gbexch-proof+jws' }, {
            htm: 'POST', htu: `${c.origin}${c.target}`, iat, ath: shaB64(providerToken), ...(c.closeCompromise === true ? { closure: 'compromise' } : {}),
        }),
    }));

    const effectDigest = (headers: Record<string, string>) => shaB64(canonicalJson(headers));
    const requestProofs = ([
        { name: 'a GET with no body and no header of the effect', method: 'GET', origin: ORIGIN, target: '/v1/credentials/current', headers: {} },
        { name: 'a GET with its query in the URL', method: 'GET', origin: ORIGIN, target: `${JOB}?fields=state,attempts`, headers: {} },
        { name: 'a HEAD, which signs its own method', method: 'HEAD', origin: ORIGIN, target: JOB, headers: {} },
        { name: 'a DELETE at an alias listed', method: 'DELETE', origin: ALIAS, target: '/v1/sessions/current', headers: {} },
        {
            name: 'a POST with a body and the three headers of the effect', method: 'POST', origin: ORIGIN, target: `/v1/projects/${PROJECT}/keys`, body: '{"name":"café"}',
            headers: { 'gb-end-user': 'user-42', 'idempotency-key': '00000000-0000-4000-8000-000000000001', 'if-match': '"revision-7"' },
        },
        { name: 'a POST whose slash is the client\'s, never normalized', method: 'POST', origin: ORIGIN, target: `/v1/projects/${PROJECT}/keys/`, body: '{}', headers: { 'idempotency-key': '00000000-0000-4000-8000-000000000002' } },
        // The body createEdgeToken sends, its reply key under bh: the proof the reply's rqh is the digest of (replyVectors).
        { name: 'a POST of a reply key, as createEdgeToken sends it', method: 'POST', origin: ORIGIN, target: EDGE_TOKENS, body: JSON.stringify({ replyKey: publicOf(keys.reply as VectorKey) }), headers: {} },
    ] as Array<{ name: string; method: string; origin: string; target: string; body?: string; headers: Record<string, string> }>).map((c) => ({
        ...c, key: 'client', iat, bearer,
        ...compactProof('requestProofs', c.name, client, { alg: 'ES256', jwk: publicOf(client), typ: 'gbreq-proof+jws' }, {
            htm: c.method, htu: `${c.origin}${c.target}`, iat, ath: shaB64(bearer), hh: effectDigest(c.headers), ...(c.body === undefined ? {} : { bh: shaB64(c.body) }),
        }),
    }));

    const rotationProofs = [{ name: 'from the client\'s key to the next', origin: ORIGIN, target: '/v1/sessions/current/rotations' }].map((c) => {
        const object = { htm: 'POST', htu: `${c.origin}${c.target}`, iat, ath: shaB64(bearer), new_jkt: next.thumbprint };
        const proofOf = (key: VectorKey, member: string) => {
            const protectedSegment = b64(canonicalJson({ alg: 'ES256', jwk: publicOf(key), typ: 'gbrot-proof+jws' }));
            const input = `${protectedSegment}.${b64(canonicalJson(object))}`;
            return `${input}.${signatureOver(key, input, signed('rotationProofs', c.name, member))}`;
        };
        return { ...c, old: 'client', next: 'next', iat, bearer, payload: b64(canonicalJson(object)), oldKeyProof: proofOf(client, 'oldKeyProof'), newKeyProof: proofOf(next, 'newKeyProof') };
    });

    const ingress = keys.ingress as VectorKey;
    const ephemeral = keys.ephemeral as VectorKey;
    const reply = keys.reply as VectorKey;
    const iv = 'oKGio6Slpqeoqaqr';
    const sid = sha(bearer).toString('hex');
    const envelopes = ([
        {
            name: 'an ingest, its consent masked, its key in the header',
            members: { ws: PROJECT, sp: [S1], op: 'ingest', ph: 'create', consent: { mode: 'masked' }, idk: '00000000-0000-4000-8000-000000000001', mid: '00112233-4455-4677-8899-aabbccddeeff' },
            payload: '{"content":"TEST: met Ada Lovelace in Café Central.","memoryId":"0123456789abcdef0123456789abcdef"}',
        },
        {
            name: 'a search, with its reply key and two Spaces',
            members: { ws: PROJECT, sp: [S2, S1], op: 'search', ph: 'create', consent: { mode: 'clear' }, mid: 'ffeeddcc-bbaa-4988-b766-554433221100', rpk: publicOf(reply) },
            payload: '{"limit":5,"query":"TEST"}',
        },
        // A payload that fills its class, and one a byte past it: the next class, twice the bytes.
        {
            name: 'an ingest whose payload fills its class, 128 bytes',
            members: { ws: PROJECT, sp: [S1], op: 'ingest', ph: 'create', consent: { mode: 'masked' }, idk: '00000000-0000-4000-8000-000000000002', mid: '00112233-4455-4677-8899-aabbccddee01' },
            payload: ingestOf(128),
        },
        {
            name: 'an ingest a byte past it, 129 bytes, of the class of 256',
            members: { ws: PROJECT, sp: [S1], op: 'ingest', ph: 'create', consent: { mode: 'masked' }, idk: '00000000-0000-4000-8000-000000000003', mid: '00112233-4455-4677-8899-aabbccddee02' },
            payload: ingestOf(129),
        },
        // A turn's header, its conversation's members and its speaker's zone west of UTC: a negative integer, in its shortest decimal form.
        {
            name: 'a turn, its conversation\'s members and its speaker\'s zone west of UTC in its header',
            members: {
                ws: PROJECT, sp: [S1], op: 'chat', ph: 'create', consent: { mode: 'masked' }, idk: '00000000-0000-4000-8000-000000000004', mid: '00112233-4455-4677-8899-aabbccddee03',
                rpk: publicOf(reply), conv: `conv_${'0a'.repeat(12)}`, csp: S1, msg: '0123456789abcdef0123456789abcde0', want: 'answer', zone: -480,
            },
            payload: '{"text":"TEST: I visited the depot yesterday."}',
        },
    ] as Array<{ name: string; members: Record<string, unknown>; payload: string }>).map((c) => {
        const header = { typ: 'gb-sealed+jwe', cty: 'application/json', alg: 'ECDH-ES', enc: 'A256GCM', v: 1, epk: publicOf(ephemeral), kid: ingress.thumbprint, sid, iat, exp: iat + 60, ...c.members };
        const protectedSegment = b64(headerJson(header));
        const shared = diffieHellman({ privateKey: privateOf(ephemeral), publicKey: publicKeyOf(ingress) });
        const contentKey = concatKdf(shared);
        const cipher = createCipheriv('aes-256-gcm', contentKey, Buffer.from(iv, 'base64url'));
        cipher.setAAD(Buffer.from(protectedSegment, 'ascii'));
        const plaintext = paddedPlaintext(Buffer.from(c.payload, 'utf8'));
        const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
        return {
            name: c.name, members: c.members, bearer, iat, ttlSeconds: 60, iv, payload: c.payload, class: plaintext.length - 4, plaintext: hex(plaintext),
            shared: hex(shared), contentKey: hex(contentKey), protected: protectedSegment, compact: `${protectedSegment}..${iv}.${b64(ciphertext)}.${b64(cipher.getAuthTag())}`,
        };
    });

    const compactEnvelope = (envelopes[0] as { compact: string }).compact;
    const envelopeProofs = ([
        { name: 'with its htu alone', origin: ORIGIN, target: INGEST },
        { name: 'with its htu and eu, exactly when GB-End-User is sent', origin: ORIGIN, target: INGEST, endUser: 'user-42' },
        { name: 'at an alias listed', origin: ALIAS, target: SEARCH },
    ] as Array<{ name: string; origin: string; target: string; endUser?: string }>).map((c) => {
        const header = { alg: 'ES256', typ: 'gbenv-proof+jws', kid: client.thumbprint, htu: `${c.origin}${c.target}`, ...(c.endUser === undefined ? {} : { eu: shaB64(c.endUser) }) };
        const protectedSegment = b64(canonicalJson(header));
        const input = `${protectedSegment}.${b64(compactEnvelope)}`;
        return { ...c, key: 'client', envelope: compactEnvelope, protected: protectedSegment, compact: `${protectedSegment}..${signatureOver(client, input, signed('envelopeProofs', c.name))}` };
    });

    // A key's proof at its issue (docs/architecture/formats/client.md, "The proof of a key at its issue"): signed by the key the body binds, its header holding
    // no key, over the binding request as sent, a dry run's query among it, and the bearer of the session that asks.
    const keyProofs = [
        { name: 'an API key\'s issue', key: 'next', origin: ORIGIN, target: `/v1/projects/${PROJECT}/keys` },
        { name: 'a rotation of an API key at an alias listed: the issue\'s target, its body naming the key it replaces', key: 'client', origin: ALIAS, target: `/v1/projects/${PROJECT}/keys` },
        { name: 'a dry run, its query in the htu: another request than the issue', key: 'next', origin: ORIGIN, target: `/v1/projects/${PROJECT}/keys?dryRun=true` },
        { name: 'an adoption, the adopted key\'s id in the path', key: 'next', origin: ORIGIN, target: `/v1/projects/${PROJECT}/keys/key_0123456789abcdef01234567/adoptions` },
    ].map((c) => ({
        ...c, method: 'POST', iat, bearer,
        ...compactProof('keyProofs', c.name, keys[c.key] as VectorKey, { alg: 'ES256', typ: 'gbkey-proof+jws' }, { htm: 'POST', htu: `${c.origin}${c.target}`, iat, ath: shaB64(bearer) }),
    }));

    const replies = replyVectors(keys, iat, requestProofs, envelopeProofs) as { honest: ReadonlyArray<{ operationId: string; proof: string; body: string; plaintext: string }> };
    return {
        warning: TEST_MATERIAL,
        keys,
        base64url: base64urlVectors(),
        thumbprints: [
            // RFC 9449's example key, of its proofs and the jkt its tokens bind.
            { name: 'RFC 9449\'s', jwk: { kty: 'EC', crv: 'P-256', x: 'l8tFrhx-34tV3hRICRDY9zCkDlpBhF42UQUfWVAWBFs', y: '9VE4jf_Ok_o64zbTTlcuNJajHmt6v9TDVrU0CdvGRDA' }, kid: '0ZcOCORZNYy-DWpqq30jZyJGHTN0d2HglBV3uiguA4I' },
            ...['client', 'next', 'ingress', 'reply'].map((name) => ({ name: `the ${name} key's`, jwk: publicOf(keys[name] as VectorKey), kid: (keys[name] as VectorKey).thumbprint })),
        ],
        commitments,
        origins: {
            canonical: [ORIGIN, ALIAS, 'https://127.0.0.1:18443', 'https://api.example.test:8443', 'https://api.example.test/prefix', 'https://[::1]:8443'],
            refused: [
                { name: 'the default port written', origin: 'https://api.example.test:443' }, { name: 'the host in uppercase', origin: 'https://API.EXAMPLE.TEST' },
                { name: 'the scheme in uppercase', origin: 'HTTPS://api.example.test' }, { name: 'a trailing dot', origin: 'https://api.example.test.' },
                { name: 'http', origin: 'http://api.example.test' }, { name: 'a trailing slash', origin: 'https://api.example.test/' }, { name: 'a query', origin: 'https://api.example.test?x=1' },
                { name: 'a bare query', origin: 'https://api.example.test?' }, { name: 'a fragment', origin: 'https://api.example.test#f' }, { name: 'a userinfo', origin: 'https://user@api.example.test' },
                { name: 'not a URL', origin: 'api.example.test' }, { name: 'empty', origin: '' }, { name: 'an address cut short', origin: 'https://127.1' },
                { name: 'a dot segment', origin: 'https://a.example/b/../c' }, { name: 'a prefix with a trailing slash', origin: 'https://a.example/b/' }, { name: 'a port with a leading zero', origin: 'https://a.example:0443' },
                { name: 'a port past its range', origin: 'https://a.example:99999' }, { name: 'a space', origin: 'https://a.example ' }, { name: 'a host out of ASCII', origin: 'https://b\u00fccher.example' },
            ],
        },
        exchangeProofs, requestProofs, rotationProofs, envelopes, envelopeProofs, keyProofs,
        // A reply key minted on the file's draw of its pair: its public JWK and thumbprint, and each honest reply sealed for it, opened.
        replyKeys: replies.honest.map((c) => ({
            name: `the reply key drawn as the file's reply key, opening ${c.operationId}'s reply`, draw: 'reply', jwk: publicOf(keys.reply as VectorKey),
            thumbprint: (keys.reply as VectorKey).thumbprint, operationId: c.operationId, proof: c.proof, body: c.body, plaintext: c.plaintext,
        })),
        replies,
        rendered: renderedVectors(keys, encryptedReplyOf(keys), (envelopeProofs.find((c) => c.name === 'at an alias listed') as { compact: string }).compact,
            old.rendered as Parameters<typeof renderedVectors>[3]),
        pkcs8: pkcs8Vectors(client, next),
        ids: idVectors(),
        document: documentVectors(bearer, old.document),
    };
}

// ------------------------------------------------------------------ base64url, in its one spelling
// Each length of the last group and every character of the alphabet, written by node:crypto's Buffer; and the texts a reader refuses: a
// length no bytes write, a character of no alphabet's, padding, the unused low bits of the last character set.

function base64urlVectors(): Record<string, unknown> {
    const alphabet = Buffer.from('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', 'base64url');
    const bytes = (length: number) => Buffer.from(Array.from({ length }, (_, i) => (i * 37 + length) % 256));
    return {
        written: [
            ...[0, 1, 2, 3, 4, 5, 32].map((length) => ({ name: `${length} bytes`, hex: hex(bytes(length)), text: b64(bytes(length)) })),
            { name: 'every character of the alphabet', hex: hex(alphabet), text: b64(alphabet) },
        ],
        refused: [
            { name: 'a length no bytes write', text: 'A' }, { name: 'padding', text: 'AB=' }, { name: 'a plus, of base64\'s alphabet', text: 'AB+' },
            { name: 'a slash, of base64\'s alphabet', text: 'AB/' }, { name: 'a space', text: 'AB ' }, { name: 'a line feed', text: 'AB\n' },
            { name: 'the unused bits of the last character set, of one byte', text: 'AB' }, { name: 'the unused bits of the last character set, of two bytes', text: 'ABD' },
        ],
    };
}

// ------------------------------------------------------------------ gbcrep/1, the reply the core encrypts
// The replies of docs/architecture/formats/client.md's "The encrypted reply, gbcrep/1": each honest one byte for byte for the file's reply key, the core's
// ephemeral key and IV fixed, its shared secret and content key beside it; and a refused case for each check of the client's, in its
// order, a reply that check refuses and every check before it lets through, so that a client that skips one opens it or names another
// code. A refused case is the first honest reply's request unless it names another reply key, operation or proof.

/** The IV of every honest reply: 12 fixed bytes. */
const REPLY_IV = b64(Buffer.from('b0b1b2b3b4b5b6b7b8b9babb', 'hex'));

/** A coordinate written in a second spelling: its last character's unused low bits set, the same 32 bytes under another text. */
function secondSpelling(coordinate: string): string {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const last = alphabet.indexOf(coordinate.slice(-1));
    return `${coordinate.slice(0, -1)}${alphabet[(last & ~3) | ((last & 3) ^ 1)]}`;
}

/** A segment of base64url with its first character changed: other bytes, the same spelling's rule. */
const touched = (segment: string): string => `${segment.startsWith('A') ? 'B' : 'A'}${segment.slice(1)}`;

/** The compact of gbcrep/1 the core writes for the file's reply key, with the file's ephemeral key and IV: a rendering's masked reply. */
function encryptedReplyOf(keys: Record<string, VectorKey>) {
    const reply = keys.reply as VectorKey;
    const ephemeral = keys.replyEphemeral as VectorKey;
    return (operationId: string, proof: string, plaintext: string): string => {
        const protectedSegment = b64(canonicalJson({
            alg: 'ECDH-ES', cty: 'application/json', enc: 'A256GCM', epk: publicOf(ephemeral), gbr: 'gbcrep/1', kid: reply.thumbprint, op: operationId, rqh: shaB64(proof), typ: 'gbcrep+jwe',
        }));
        const cipher = createCipheriv('aes-256-gcm', concatKdf(diffieHellman({ privateKey: privateOf(ephemeral), publicKey: publicKeyOf(reply) })), Buffer.from(REPLY_IV, 'base64url'));
        cipher.setAAD(Buffer.from(protectedSegment, 'ascii'));
        const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
        return `${protectedSegment}..${REPLY_IV}.${b64(ciphertext)}.${b64(cipher.getAuthTag())}`;
    };
}

function replyVectors(keys: Record<string, VectorKey>, iat: number, requestProofs: ReadonlyArray<{ name: string; compact: string }>, envelopeProofs: ReadonlyArray<{ name: string; compact: string }>): Record<string, unknown> {
    const reply = keys.reply as VectorKey;
    const ephemeral = keys.replyEphemeral as VectorKey;
    const edgeProof = (requestProofs.find((c) => c.name.startsWith('a POST of a reply key')) as { compact: string }).compact;
    const otherProof = (requestProofs[0] as { compact: string }).compact;
    const searchProof = (envelopeProofs.find((c) => c.name === 'at an alias listed') as { compact: string }).compact;
    const headerOf = (operationId: string, proof: string) => ({
        alg: 'ECDH-ES', cty: 'application/json', enc: 'A256GCM', epk: publicOf(ephemeral), gbr: 'gbcrep/1', kid: reply.thumbprint, op: operationId, rqh: shaB64(proof), typ: 'gbcrep+jwe',
    });
    const encrypted = (header: Record<string, unknown>, plaintext: string) => {
        const protectedSegment = b64(canonicalJson(header));
        const shared = diffieHellman({ privateKey: privateOf(ephemeral), publicKey: publicKeyOf(reply) });
        const contentKey = concatKdf(shared);
        const cipher = createCipheriv('aes-256-gcm', contentKey, Buffer.from(REPLY_IV, 'base64url'));
        cipher.setAAD(Buffer.from(protectedSegment, 'ascii'));
        const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
        return { shared: hex(shared), contentKey: hex(contentKey), protected: protectedSegment, compact: `${protectedSegment}..${REPLY_IV}.${b64(ciphertext)}.${b64(cipher.getAuthTag())}` };
    };
    const token = `gbe_${'TEST'.repeat(10)}TES`;
    const honest = [
        {
            name: 'an edge token minted, the reply to createEdgeToken\'s request', operationId: 'createEdgeToken', proof: edgeProof,
            plaintext: JSON.stringify({ token, expiresAt: new Date((iat + 900) * 1000).toISOString(), audience: 'edge-rest' }),
        },
        {
            name: 'a reply to another operation, its proof an envelope\'s, its plaintext out of ASCII', operationId: 'search', proof: searchProof,
            plaintext: JSON.stringify({ data: [{ text: 'TEST: met Ada Lovelace in Caf\u00e9 Central, \u03a9.' }], partial: false }),
        },
    ].map((c) => {
        const made = encrypted(headerOf(c.operationId, c.proof), c.plaintext);
        return { ...c, replyKey: 'reply', iv: REPLY_IV, ...made, body: JSON.stringify({ reply: made.compact }) };
    });
    const first = honest[0] as { body: string; compact: string; plaintext: string };
    const [h, , iv, ciphertext, tag] = first.compact.split('.') as [string, string, string, string, string];
    const header = JSON.parse(Buffer.from(h, 'base64url').toString('utf8')) as Record<string, unknown> & { epk: Record<string, string>; op: string };
    const wrapped = (compact: string): string => JSON.stringify({ reply: compact });
    const withHeader = (changed: Record<string, unknown>): string => wrapped([b64(JSON.stringify(changed)), '', iv, ciphertext, tag].join('.'));
    const y = header.epk.y as string;
    const refused: Array<{ name: string; code: string; body: string; replyKey?: string; operationId?: string; proof?: string }> = [
        { name: 'an answer that is no JSON', code: 'reply_malformed', body: 'TEST: no JSON' },
        { name: 'a reply in clear: the plaintext where the profile wants it encrypted', code: 'reply_malformed', body: first.plaintext },
        { name: 'a member beside the reply', code: 'reply_malformed', body: JSON.stringify({ reply: first.compact, token }) },
        { name: 'four segments', code: 'reply_malformed', body: wrapped([h, iv, ciphertext, tag].join('.')) },
        { name: 'an encrypted key, where direct agreement has none', code: 'reply_malformed', body: wrapped([h, 'AAAA', iv, ciphertext, tag].join('.')) },
        { name: 'a protected header past 1 KiB decoded', code: 'reply_malformed', body: withHeader({ ...header, op: `${header.op}${'x'.repeat(1100)}` }) },
        { name: 'an IV of eleven bytes', code: 'reply_malformed', body: wrapped([h, '', b64(Buffer.from(iv, 'base64url').subarray(0, 11)), ciphertext, tag].join('.')) },
        { name: 'a protected header that is no JSON', code: 'reply_malformed', body: wrapped([b64('TEST: no JSON'), '', iv, ciphertext, tag].join('.')) },
        { name: 'a member more in the protected header', code: 'reply_malformed', body: withHeader({ ...header, x: 1 }) },
        // Two members merged into one name: their names joined are the profile's, the members are not.
        { name: 'two members of the protected header merged into one, "alg,cty"', code: 'reply_malformed', body: withHeader(Object.fromEntries([['alg,cty', header.alg], ...Object.entries(header).filter(([name]) => name !== 'alg' && name !== 'cty')])) },
        { name: 'another alg', code: 'reply_alg_unsupported', body: withHeader({ ...header, alg: 'ECDH-ES+A256KW' }) },
        { name: 'another enc', code: 'reply_alg_unsupported', body: withHeader({ ...header, enc: 'A128GCM' }) },
        { name: 'another typ', code: 'reply_alg_unsupported', body: withHeader({ ...header, typ: 'gbreply+jws' }) },
        { name: 'another cty', code: 'reply_alg_unsupported', body: withHeader({ ...header, cty: 'text/plain' }) },
        { name: 'another domain', code: 'reply_alg_unsupported', body: withHeader({ ...header, gbr: 'gbcrep/2' }) },
        { name: 'an ephemeral key of another curve', code: 'reply_alg_unsupported', body: withHeader({ ...header, epk: { ...header.epk, crv: 'P-384' } }) },
        { name: 'an ephemeral key whose x is written in a second spelling', code: 'reply_alg_unsupported', body: withHeader({ ...header, epk: { ...header.epk, x: secondSpelling(header.epk.x as string) } }) },
        { name: 'an ephemeral key off the curve', code: 'reply_alg_unsupported', body: withHeader({ ...header, epk: { ...header.epk, y: `${y.slice(0, 10)}${y[10] === 'A' ? 'B' : 'A'}${y.slice(11)}` } }) },
        { name: 'a reply for another reply key', code: 'reply_not_for_request', body: first.body, replyKey: 'ephemeral' },
        { name: 'a reply to another operation', code: 'reply_not_for_request', body: first.body, operationId: 'search' },
        { name: 'a reply to another request', code: 'reply_not_for_request', body: first.body, proof: otherProof },
        { name: 'the ciphertext touched', code: 'reply_unauthentic', body: wrapped([h, '', iv, touched(ciphertext), tag].join('.')) },
        { name: 'the tag touched', code: 'reply_unauthentic', body: wrapped([h, '', iv, ciphertext, touched(tag)].join('.')) },
        { name: 'the IV touched', code: 'reply_unauthentic', body: wrapped([h, '', touched(iv), ciphertext, tag].join('.')) },
        { name: 'the protected header written again, its members in another order', code: 'reply_unauthentic', body: withHeader(Object.fromEntries(Object.entries(header).reverse())) },
    ];
    return {
        honest,
        refused: refused.map((c) => ({ replyKey: 'reply', operationId: 'createEdgeToken', proof: edgeProof, ...c })),
    };
}

// ------------------------------------------------------------------ a key's PKCS#8
// The text a CI's GB_CLIENT_KEY and the CLI's store hold: PKCS#8 (RFC 5958) in base64, or its PEM block, as node:crypto and WebCrypto
// write it. Each client loads it to its thumbprint and refuses, as the other does, every form that is not the PKCS#8 of an ES256 key of
// P-256: another curve or algorithm, SEC 1's form, a point that is not the scalar's, a byte past the end, base64 out of its one
// spelling; the keys refused made from fixed scalars, so that a run writes them again byte for byte.

/** A PKCS#8 of the client's scalar written by hand: version, the algorithm P-256, and an ECPrivateKey with no public key (RFC 5915). */
function withoutPublicKey(d: Buffer): Buffer {
    return Buffer.concat([Buffer.from('3041020100301306072a8648ce3d020106082a8648ce3d0301070427302502010104' + '20', 'hex'), d]);
}

function pkcs8Vectors(client: VectorKey, next: VectorKey): Record<string, unknown> {
    const der = (key: VectorKey) => privateOf(key).export({ format: 'der', type: 'pkcs8' });
    const pem = (key: VectorKey) => privateOf(key).export({ format: 'pem', type: 'pkcs8' }) as string;
    const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');
    const clientText = base64(der(client));
    if (!/[+/]/.test(clientText)) throw new Error('the client key\'s base64 holds neither + nor /: its spelling in the URL\'s alphabet would be the same text');
    const p384 = createECDH('secp384r1');
    const scalar384 = Buffer.alloc(48, 5);
    p384.setPrivateKey(scalar384);
    const point384 = p384.getPublicKey();
    const curve384 = createPrivateKey({
        key: { kty: 'EC', crv: 'P-384', x: b64(point384.subarray(1, 49)), y: b64(point384.subarray(49)), d: b64(scalar384) }, format: 'jwk',
    }).export({ format: 'der', type: 'pkcs8' });
    const ed25519 = createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), Buffer.alloc(32, 7)]), format: 'der', type: 'pkcs8' })
        .export({ format: 'der', type: 'pkcs8' });
    const sec1 = privateOf(client).export({ format: 'der', type: 'sec1' });
    const nextPoint = Buffer.concat([Buffer.of(4), Buffer.from(next.x, 'base64url'), Buffer.from(next.y, 'base64url')]);
    const clientDer = der(client);
    const swapped = Buffer.concat([clientDer.subarray(0, clientDer.length - 65), nextPoint]);
    const middle = Math.floor(clientText.length / 2);
    return {
        loaded: [
            { name: 'the client\'s key in base64, as exportClientKey writes it', key: 'client', text: clientText, exported: true },
            { name: 'the next key as a PEM block', key: 'next', text: pem(next) },
            { name: 'the client\'s key as a PEM block, its lines ended by CRLF and blank lines around it', key: 'client', text: `\r\n${pem(client).replaceAll('\n', '\r\n')}\r\n` },
            { name: 'the next key\'s base64 in lines of 64: a PEM\'s body without its two lines', key: 'next', text: pem(next).replace(/-----(BEGIN|END) PRIVATE KEY-----\n/g, '') },
            { name: 'a PEM block from a file that starts with a byte-order mark, which JavaScript\'s white space holds', key: 'client', text: `﻿${pem(client)}` },
            {
                name: 'a PKCS#8 whose ECPrivateKey leaves its public key out, which RFC 5915 makes optional: the point is the scalar\'s', key: 'client',
                text: base64(withoutPublicKey(Buffer.from(client.d, 'base64url'))),
            },
        ].map((c) => ({ ...c, thumbprint: (c.key === 'client' ? client : next).thumbprint })),
        refused: [
            { name: 'a P-384 key\'s PKCS#8: another curve', text: base64(curve384) },
            { name: 'an Ed25519 key\'s PKCS#8: another algorithm', text: base64(ed25519) },
            { name: 'the client\'s key as SEC 1\'s EC PRIVATE KEY block', text: privateOf(client).export({ format: 'pem', type: 'sec1' }) as string },
            { name: 'the client\'s key in SEC 1\'s DER, in base64, which a reader of keys of any form takes: not PKCS#8', text: base64(sec1) },
            { name: 'the client\'s scalar beside the next key\'s public point', text: base64(swapped) },
            { name: 'the client\'s PKCS#8 and a byte more after it', text: base64(Buffer.concat([clientDer, Buffer.of(0)])) },
            { name: 'the client\'s base64 one character short', text: clientText.slice(0, -1) },
            { name: 'the client\'s base64 in the URL\'s alphabet', text: clientText.replaceAll('+', '-').replaceAll('/', '_') },
            { name: 'the client\'s base64 with an information separator in it, which Python\'s white space holds and JavaScript\'s does not', text: `${clientText.slice(0, middle)}\u001f${clientText.slice(middle)}` },
            { name: 'a PEM block of the client\'s public key', text: publicKeyOf(client).export({ format: 'pem', type: 'spki' }) as string },
            { name: 'no text', text: '' },
        ],
    };
}

// ------------------------------------------------------------------ the document, page by page
// packages/client/src/document.ts and its Python twin on a fake transport: the answers handed out in their order, one a send, which
// moves the clock by `clock.sendMs`, a wait by its milliseconds. A case gives the request's members as the client takes them, where
// given, and says for each send its page and what follows -- next, retry after waitMs, reseal, or a stop, refused, spent or failed --
// and how the document ends, by hand; computed are the clock, a payload's canonical JSON, a version's list, a length by code points, and
// which pages sent alone say that others follow them.

type DocAnswer = { readonly status: number; readonly headers: Readonly<Record<string, string>>; readonly body: unknown } | { readonly throws: string };
type Then = 'next' | 'retry' | 'reseal' | 'stop' | 'spent' | 'fail';
type DocPage = string | {
    readonly content?: unknown; readonly runs?: ReadonlyArray<readonly [string, number]>; readonly number?: unknown; readonly memoryId?: string; readonly idempotencyKey?: string;
};
/**
 * A send as a case writes it: the page it carries; its answer, the label of one in the part's dictionary of answers, or the token of an
 * acceptance, a 202 with a job of the case's own; what the client does next; the wait before a retry.
 */
type Step = readonly [page: number, answer: DocAnswer | string, then: Then, waitMs?: number];
type DocSpec = {
    readonly name: string;
    /** The document sent whole, as the client takes it: true, or a value it reads as false or refuses. */
    readonly whole?: unknown;
    /** The version a stop named, given back with whole, or a value the client refuses. */
    readonly version?: unknown;
    /** The id of the version open on the document that pages sent alone close, or a value the client reads as none or refuses. */
    readonly closes?: unknown;
    /** Whether other pages follow the last one given, sent by a later call, or a value the client reads as false or refuses. */
    readonly pagesFollow?: unknown;
    /** The writer's option to publish the document to its Space, or a value the client reads as none or refuses. */
    readonly publishToSpace?: unknown;
    /** Who the pages say spoke and what they are, as the client takes them: `person` or `agent`, `document` or `said`, or a value it reads as none or refuses. */
    readonly speaker?: unknown;
    readonly source?: unknown;
    readonly pages: readonly DocPage[];
    readonly steps?: readonly Step[];
    readonly maxAttempts?: unknown;
    readonly retryDelayMs?: unknown;
    readonly over?: Readonly<Record<string, string>>;
    /** The pages refused before any send, each its number and its reason: the units are counted here. */
    readonly unsendable?: ReadonlyArray<readonly [number, 'too_long' | 'unstorable_text']>;
    readonly invalid?: true;
};

const DOC = { origin: ORIGIN, projectId: PROJECT, spaceId: S1, clientKey: 'client', ingressKey: 'ingress', sourceDoc: 'pdf_0123456789abcdef' } as const;
const DOC_CLOCK = { startMs: 1_800_000_000_000, sendMs: 1_250 } as const;
const MAX_PAGE_NUMBER = 2_147_483_647;
/** What stands for a version's id where the client mints it, in a payload and in an outcome: no id, so a suite compares the one minted in its place. */
const MINTED = '<minted>';
/** A version's id, 32 lowercase hex, read here on its own: the open version a refusal names is the answer's when it is of this grammar, else none. */
const VERSION_ID = /^[a-f0-9]{32}$/;

/**
 * Unicode's White_Space, its 25 code points, written here by hand (PropList.txt): a page of these alone, or of no character, is empty,
 * and its envelope carries the empty content. Never a pattern's \s, which takes U+FEFF, nor Python's isspace(), which takes U+001C to U+001F.
 */
const WHITE_SPACE: readonly number[] = Object.freeze([
    0x0009, 0x000a, 0x000b, 0x000c, 0x000d, 0x0020, 0x0085, 0x00a0, 0x1680, 0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006,
    0x2007, 0x2008, 0x2009, 0x200a, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000,
]);

const cp = (n: number): string => String.fromCodePoint(n);
const cps = (...points: number[]): string => String.fromCodePoint(...points);
const ACUTE = cp(0x301);
const G_CLEF = cp(0x1d11e);
const GRIN = cp(0x1f600);
const NUL = cp(0);
const HIGH = String.fromCharCode(0xd800);
const LOW = String.fromCharCode(0xdc00);
const MID = (n: number): string => `0123456789abcdef0123456789abcd${n.toString(16).padStart(2, '0')}`;
/** A memory id of four characters of its own, the later cases': `0123456789abcdef0123456789ab` and the four. */
const MID4 = (last: string): string => `0123456789abcdef0123456789ab${last}`;
/** MID4's memory id, its first digit the one given in the place of its 0: of a client's form for 0 to 7, of the reserved form for 8 to f. */
const MID4_FIRST = (first: string, last: string): string => `${first}${MID4(last).slice(1)}`;
const KEY = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
/** A version's id, the cases' own: `fedcba9876543210fedcba987654` and four decimal digits. */
const VID = (n: number): string => `fedcba9876543210fedcba987654${String(n).padStart(4, '0')}`;

const expand = (runs: ReadonlyArray<readonly [string, number]>): string => runs.map(([text, times]) => text.repeat(times)).join('');
/** UTF-16 code units, counted by code points: two for one outside the BMP, one for a surrogate alone. */
const unitsOf = (text: string): number => [...text].reduce((n, character) => n + ((character.codePointAt(0) as number) > 0xffff ? 2 : 1), 0);
const contentOf = (page: DocPage): string => (typeof page === 'string' ? page : page.runs !== undefined ? expand(page.runs) : String(page.content));
const WHITE: ReadonlySet<number> = new Set(WHITE_SPACE);
/** What a page's envelope carries: the empty content for a page of white space alone, or of none, else the page whole. */
const sentAs = (content: string): string => ([...content].every((character) => WHITE.has(character.codePointAt(0) as number)) ? '' : content);

/** Pages, increasing, written as their list: each run of consecutive numbers its first, or its first and last joined by a hyphen, commas between. */
function runsText(numbers: readonly number[]): string {
    const runs: Array<[number, number]> = [];
    for (const n of numbers) {
        const last = runs.at(-1);
        if (last !== undefined && n === last[1] + 1) last[1] = n;
        else runs.push([n, n]);
    }
    return runs.map(([first, last]) => (first === last ? String(first) : `${first}-${last}`)).join(',');
}

type CarriedVersion = { readonly id: string; readonly pages: string };

/** The version a case's pages carry: none unless the document is sent whole; the one the case gives; else the one the client mints, MINTED for its id, the pages given its list. */
function carriedVersion(spec: DocSpec, numbers: readonly number[]): CarriedVersion | null {
    if (spec.whole !== true) return null;
    if (spec.version !== undefined && spec.version !== null) return spec.version as CarriedVersion;
    return { id: MINTED, pages: runsText(numbers) };
}

/** The answers the cases name by their label, each written once: the part's `answers`. */
const NAMED: Record<string, DocAnswer> = {};
const named = (label: string, answer: DocAnswer): string => {
    if (NAMED[label] !== undefined && JSON.stringify(NAMED[label]) !== JSON.stringify(answer)) throw new Error(`two answers labelled ${label}`);
    NAMED[label] = answer;
    return label;
};
/** A refusal of the problem table, as the core answers it: its body the table's members and the code's extras. */
const problemAnswer = (label: string, code: ProblemCode, headers: Record<string, string> = {}, extras: Record<string, unknown> = {}): string => named(label, {
    status: PROBLEMS[code].status, headers: { 'content-type': 'application/problem+json', ...headers }, body: { ...problemOf(code), ...extras },
});
/** A code the problem table does not list: one added later, which a client handles by what its answer says of itself. */
const laterAnswer = (label: string, status: number, code: string, action: string, retryable: boolean, headers: Record<string, string> = {}, extras: Record<string, unknown> = {}): string => named(label, {
    status, headers: { 'content-type': 'application/problem+json', ...headers }, body: { type: `/v1/problems/${code}`, title: `TEST: ${code}`, status, code, action, retryable, ...extras },
});
const JOB_ID = /^job_[a-f0-9]{32}$/;
/** The core's id of the document a page was received into, as a 202 names it. */
const RECEIVED_DOC = `doc_${'0123456789abcdef'.repeat(2)}`;
/** A 202 of a job of its own naming what it names of the document and the version received, each member where it is given. */
const received = (n: number, documentId: string | undefined, version: number | undefined): DocAnswer => {
    const jobId = `job_${String(n).repeat(32)}`;
    return {
        status: 202, headers: { 'content-type': 'application/json', location: `/v1/projects/${DOC.projectId}/jobs/${jobId}` },
        body: { status: 'Accepted', jobId, state: 'queued', repeated: false, ...(documentId === undefined ? {} : { documentId }), ...(version === undefined ? {} : { version }) },
    };
};
/**
 * A 202 with a job of the case's own: the job of the file's acceptance at the same send while the case keeps its name, as a signature is
 * kept while its bytes are the same, so that a run changes no case it does not touch; else one drawn from the case's name and the send.
 */
const acceptance = (name: string, index: number, repeated: boolean, kept: unknown): DocAnswer => {
    const held = kept as { readonly status?: unknown; readonly body?: { readonly jobId?: unknown; readonly repeated?: unknown } | null } | undefined;
    const own = held?.status === 202 && typeof held.body?.jobId === 'string' && JOB_ID.test(held.body.jobId) && held.body.repeated === repeated ? held.body.jobId : undefined;
    const jobId = own ?? `job_${sha(`${name}/${index}`).toString('hex').slice(0, 32)}`;
    return { status: 202, headers: { 'content-type': 'application/json', location: `/v1/projects/${DOC.projectId}/jobs/${jobId}` }, body: { status: 'Accepted', jobId, state: 'queued', repeated } };
};

/** The core's Retry-After on a refusal whose step has its caller wait (services/core/src/http/problem.ts, RETRY_AFTER_SECONDS). */
const RETRY_5 = { 'retry-after': '5' };
const resolved = (answer: DocAnswer | string): DocAnswer => (typeof answer === 'string' ? NAMED[answer] as DocAnswer : answer);

/** A case written out: its request, its answers, each send and what follows it, and how the document ends. `kept` is the file's case of its name, whose jobs it keeps. */
function documentCase(spec: DocSpec, kept: Readonly<Record<string, unknown>> | undefined): Record<string, unknown> {
    const steps = spec.steps ?? [];
    const numbers: number[] = [];
    let previous = 0;
    for (const page of spec.pages) {
        const n = typeof page === 'string' || page.number === undefined ? previous + 1 : page.number as number;
        numbers.push(n);
        previous = n;
    }
    const pageOf = (n: number): DocPage => spec.pages[numbers.indexOf(n)] as DocPage;
    const fixed = (n: number) => {
        const page = pageOf(n);
        return typeof page === 'object' && page.memoryId !== undefined ? { memoryId: page.memoryId, idempotencyKey: page.idempotencyKey } : {};
    };
    // What the request adds to each page's provenance: a version sent whole its list and its id, pages sent alone that close a version its id.
    const version = carriedVersion(spec, numbers);
    const versioned = version === null ? {} : { pages: version.pages, version: version.id };
    const closing = typeof spec.closes === 'string' ? { closes: spec.closes } : {};
    // canonicalJson holds no boolean: a published page's member is written by hand where its name sorts, before the declared source and speaker.
    const declared = canonicalJson({ ...(typeof spec.source === 'string' ? { source: spec.source } : {}), ...(typeof spec.speaker === 'string' ? { speaker: spec.speaker } : {}) });
    const publishing = `${spec.publishToSpace === true ? ',"publishToSpace":true' : ''}${declared === '{}' ? '' : `,${declared.slice(1, -1)}`}}`;
    // What a stop names of the declaration, wherever the case gives one: each value given, null for none.
    const writing = spec.speaker === undefined && spec.source === undefined ? {}
        : { speaker: typeof spec.speaker === 'string' ? spec.speaker : null, source: typeof spec.source === 'string' ? spec.source : null };
    const keptAnswers = Array.isArray(kept?.answers) ? kept.answers as readonly unknown[] : [];
    const answers = steps.map(([, answer], i) => (answer === 'accepted' || answer === 'repeated' ? acceptance(spec.name, i, answer === 'repeated', keptAnswers[i]) : answer));
    const answerAt = (i: number): DocAnswer => resolved(answers[i] as DocAnswer | string);
    let at: number = DOC_CLOCK.startMs;
    const sends = steps.map(([page, , then, waitMs]) => {
        const iat = Math.floor(at / 1000);
        at += DOC_CLOCK.sendMs + (then === 'retry' ? waitMs as number : 0);
        const held = pageOf(page);
        const payload = typeof held === 'object' && held.memoryId !== undefined && typeof held.content === 'string'
            ? canonicalJson({
                memoryId: held.memoryId, content: sentAs(held.content), provenance: { sourceDoc: DOC.sourceDoc, pageNumber: String(page), docType: 'pdf', ...versioned, ...closing },
            }).replace(/}$/, publishing)
            : undefined;
        // The page's header, as its provenance names it: its document, its number and its version's id, MINTED where the client mints it.
        const documentPage = `${DOC.sourceDoc}/${page}${version === null ? '' : `/${version.id}`}`;
        // A page sent alone says that others follow it, every page of a call but its last, and the last too where the case says so.
        const follows = version === null && (spec.pagesFollow === true || page !== numbers.at(-1));
        return { page, iat, then, ...(then === 'retry' ? { waitMs } : {}), ...(payload === undefined ? {} : { payload }), documentPage, ...(follows ? { pagesFollow: true } : {}) };
    });
    const attemptsOf = (page: number) => steps.filter(([p]) => p === page).length;
    type Accepted = { readonly jobId: string; readonly repeated: boolean; readonly documentId?: string; readonly version?: number };
    const accepted = steps.flatMap(([page, , then], i) => (then === 'next' ? [{ page, body: (answerAt(i) as { body: Accepted }).body }] : []));
    // The version the result or the error names, wherever the case gives `whole`: the one the pages carried, null for none.
    const named = spec.whole === undefined ? {} : { version };
    let outcome: unknown;
    if (spec.invalid === true) outcome = { invalid: true };
    else if (spec.unsendable !== undefined) outcome = { unsendable: spec.unsendable.map(([page, reason]) => ({ page, reason, units: unitsOf(contentOf(pageOf(page))) })) };
    else {
        const last = steps.at(-1) as Step;
        if (last[2] === 'next') {
            outcome = {
                ingested: accepted.map(({ page, body }) => ({
                    number: page, ...fixed(page), jobId: body.jobId, repeated: body.repeated, attempts: attemptsOf(page),
                    ...(body.documentId === undefined ? {} : { documentId: body.documentId, version: body.version }),
                })), ...named,
            };
        } else {
            const kind = ({ stop: 'refused', spent: 'spent', fail: 'stopped' } as Record<string, string>)[last[2]] as string;
            const answer = answerAt(steps.length - 1);
            const body = 'throws' in answer || answer.body === null || typeof answer.body !== 'object' ? null : answer.body as Readonly<Record<string, unknown>>;
            const said = 'throws' in answer ? {} : { status: answer.status, code: typeof body?.code === 'string' ? body.code : null };
            // A refusal whose problem carries openVersion names it, the answer's own when it is of a version's grammar, else none.
            const open = kind === 'refused' && body !== null && 'openVersion' in body
                ? { openVersion: typeof body.openVersion === 'string' && VERSION_ID.test(body.openVersion) ? body.openVersion : null }
                : {};
            outcome = { [kind]: { page: last[0], ...fixed(last[0]), attempts: attemptsOf(last[0]), ...said, ...open, ingested: accepted.map(({ page }) => page), ...named, ...writing } };
        }
    }
    const pages = spec.pages.map((page) => (typeof page === 'object' && page.runs !== undefined ? { ...page, units: unitsOf(expand(page.runs)) } : page));
    return {
        name: spec.name,
        ...(spec.whole === undefined ? {} : { whole: spec.whole }), ...(spec.version === undefined ? {} : { version: spec.version }),
        ...(spec.closes === undefined ? {} : { closes: spec.closes }), ...(spec.pagesFollow === undefined ? {} : { pagesFollow: spec.pagesFollow }),
        ...(spec.publishToSpace === undefined ? {} : { publishToSpace: spec.publishToSpace }),
        ...(spec.speaker === undefined ? {} : { speaker: spec.speaker }), ...(spec.source === undefined ? {} : { source: spec.source }),
        pages,
        ...(spec.maxAttempts === undefined ? {} : { maxAttempts: spec.maxAttempts }), ...(spec.retryDelayMs === undefined ? {} : { retryDelayMs: spec.retryDelayMs }),
        ...(spec.over === undefined ? {} : { over: spec.over }),
        answers, sends, outcome,
    };
}

/**
 * A version's list of pages as the part holds it, written by hand: texts read, each as its runs or its count of runs, with pages it
 * holds and lacks; values no list; pages written as their list in its one spelling, or as none.
 */
function pageListVectors(): Record<string, unknown> {
    const odd = (count: number): number[] => Array.from({ length: count }, (_, i) => 2 * i + 1);
    const most = odd(MAX_PAGE_LIST_RUNS).join(',');
    const longest = Array.from({ length: MAX_PAGE_LIST_RUNS }, (_, i) => `${1_000_000_000 + 4 * i}-${1_000_000_001 + 4 * i}`).join(',');
    return {
        read: [
            { name: 'one page', text: '7', runs: [[7, 7]], holds: [7], lacks: [1, 6, 8] },
            { name: 'two runs apart by one page', text: '1-3,5-8', runs: [[1, 3], [5, 8]], holds: [1, 2, 3, 5, 6, 8], lacks: [0, 4, 9] },
            { name: 'pages apart, each a run of its own', text: '1,3,5', runs: [[1, 1], [3, 3], [5, 5]], holds: [1, 3, 5], lacks: [2, 4, 6] },
            { name: 'a page alone beside a run', text: '1,3-4', runs: [[1, 1], [3, 4]], holds: [1, 3, 4], lacks: [2, 5] },
            { name: 'a version resumed late: runs that start past page 1', text: '5-7,9', runs: [[5, 7], [9, 9]], holds: [5, 7, 9], lacks: [1, 4, 8, 10] },
            { name: 'every page there is, one run', text: `1-${MAX_PAGE_NUMBER}`, runs: [[1, MAX_PAGE_NUMBER]], holds: [1, 1_073_741_824, MAX_PAGE_NUMBER], lacks: [0, MAX_PAGE_NUMBER + 1] },
            { name: 'the largest page alone', text: String(MAX_PAGE_NUMBER), runs: [[MAX_PAGE_NUMBER, MAX_PAGE_NUMBER]], holds: [MAX_PAGE_NUMBER], lacks: [MAX_PAGE_NUMBER - 1] },
            { name: 'the most runs a list holds, 256', text: most, runCount: MAX_PAGE_LIST_RUNS, holds: [1, 255, 511], lacks: [0, 2, 256, 510, 512] },
            {
                name: 'the longest list there is, 256 runs of two ten-digit numbers, PAGE_LIST_MAX_CHARACTERS characters', text: longest, runCount: MAX_PAGE_LIST_RUNS,
                holds: [1_000_000_000, 1_000_000_001, 1_000_001_020, 1_000_001_021], lacks: [999_999_999, 1_000_000_002, 1_000_000_003, 1_000_001_022],
            },
        ],
        refused: [
            { name: 'empty', text: '' }, { name: 'page 0', text: '0' }, { name: 'a run from page 0', text: '0-3' }, { name: 'a leading zero', text: '01' },
            { name: 'a leading zero on a run\'s last page', text: '1-03' }, { name: 'a run of one page written as two', text: '1-1' }, { name: 'a run that decreases', text: '3-2' },
            { name: 'two runs adjacent: 1-8 spelt otherwise than its one spelling', text: '1-3,4-8' }, { name: 'two pages adjacent: 1-2 spelt otherwise than its one spelling', text: '1,2' },
            { name: 'two runs overlapping', text: '1-3,3-8' }, { name: 'a run inside the one before', text: '1-8,3-4' }, { name: 'runs decreasing', text: '5,1' }, { name: 'a page twice', text: '3,3' },
            { name: 'an empty run between two', text: '1,,3' }, { name: 'an empty run first', text: ',1' }, { name: 'an empty run last', text: '1,' }, { name: 'a hyphen with no last page', text: '1-' },
            { name: 'a hyphen with no first page, or a minus sign', text: '-1' }, { name: 'two hyphens', text: '1--3' }, { name: 'three pages joined', text: '1-3-5' },
            { name: 'a space after a page', text: '1 ,3' }, { name: 'a space before the list', text: ' 1' }, { name: 'spaces around a hyphen', text: '1 - 3' },
            { name: 'a line feed after the list', text: `1${cp(10)}` }, { name: 'a plus sign', text: '+1' }, { name: 'a fraction', text: '1.0' }, { name: 'an exponent', text: '1e3' },
            { name: 'a hexadecimal number', text: '0x10' }, { name: 'a fullwidth digit, which some readers take for 1', text: cp(0xff11) },
            { name: 'an Arabic-Indic digit, which some readers take for 1', text: cp(0x661) }, { name: 'a word', text: 'one' },
            { name: 'a page past the largest number', text: String(MAX_PAGE_NUMBER + 1) }, { name: 'a run past the largest number', text: `1-${MAX_PAGE_NUMBER + 1}` },
            { name: 'eleven digits', text: '12345678901' }, { name: 'a run to eleven digits', text: '1-12345678901' },
            { name: '257 runs, one past the most a list holds', text: odd(MAX_PAGE_LIST_RUNS + 1).join(',') },
            { name: 'one character past the longest list, PAGE_LIST_MAX_CHARACTERS', text: `${longest},` },
            { name: 'a number, no text', text: 7 }, { name: 'null, no text', text: null },
        ],
        written: [
            { name: 'two runs apart by one page', pages: [1, 2, 3, 5, 6, 7, 8], text: '1-3,5-8' }, { name: 'pages that skip a number', pages: [1, 3, 4], text: '1,3-4' },
            { name: 'one page', pages: [4], text: '4' }, { name: 'pages apart', pages: [1, 3], text: '1,3' },
            { name: 'pages from a later one, a version resumed', pages: [5, 6, 7, 9], text: '5-7,9' },
            { name: 'the last two pages there are', pages: [MAX_PAGE_NUMBER - 1, MAX_PAGE_NUMBER], text: `${MAX_PAGE_NUMBER - 1}-${MAX_PAGE_NUMBER}` },
            { name: 'no page: no list', pages: [], text: null },
            { name: 'the most runs a list holds, 256', pages: odd(MAX_PAGE_LIST_RUNS), text: most },
            { name: '257 runs: no list', pages: odd(MAX_PAGE_LIST_RUNS + 1), text: null },
        ],
    };
}

/**
 * The ids an envelope names, a project's (`ws`) and a Space's (`sp`): the forms the server mints, which a client seals, and the others,
 * which it refuses before anything is sealed -- a line feed after a minted id among them, which a pattern's $ lets through in Python.
 */
function idVectors(): Record<string, unknown> {
    const named = (list: ReadonlyArray<readonly [string, string]>) => list.map(([name, id]) => ({ name, id }));
    return {
        project: { minted: [PROJECT, `prj_${'0'.repeat(24)}`, `prj_${'f'.repeat(24)}`], other: [...named(OTHER_PROJECT_IDS), { name: 'a line feed after a minted id', id: `${PROJECT}${cp(10)}` }] },
        space: { minted: [S1, `space_${'0'.repeat(24)}`, `space_${'f'.repeat(24)}`], other: [...named(OTHER_SPACE_IDS), { name: 'a line feed after a minted id', id: `${S1}${cp(10)}` }] },
    };
}

/**
 * Memory ids by their form, at the edges, written by hand: a client's, its first digit 0 to 7, the one form a write binds; the reserved
 * form, 8 to f, the core's own, in which it mints a family's other ids; ids of neither, each one character off a client's; and 32 hex of
 * each first digit beside its client's form, that digit's top bit cleared and every other digit as it is (inClientForm).
 */
function memoryIdVectors(): Record<string, unknown> {
    const rest = '123456789abcdef0123456789abcdef';
    const cleared = [['0', '0'], ['1', '1'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5'], ['6', '6'], ['7', '7'], ['8', '0'], ['9', '1'], ['a', '2'], ['b', '3'], ['c', '4'],
        ['d', '5'], ['e', '6'], ['f', '7']];
    return {
        client: [
            { name: 'its first digit 0, the first of a client\'s form', id: '0123456789abcdef0123456789abcdef' },
            { name: 'its first digit 7, the last of a client\'s form', id: '7123456789abcdef0123456789abcdef' },
        ],
        reserved: [
            { name: 'its first digit 8, the first of the reserved form', id: '8123456789abcdef0123456789abcdef' },
            { name: 'its first digit f, the last of the reserved form', id: 'f123456789abcdef0123456789abcdef' },
        ],
        malformed: [
            { name: '31 characters, one digit short', id: '0123456789abcdef0123456789abcde' },
            { name: '33 characters, one digit past', id: '0123456789abcdef0123456789abcdef0' },
            { name: 'its last digit in uppercase, F', id: '0123456789abcdef0123456789abcdeF' },
            { name: 'its last character g, the letter past the hex digits', id: '0123456789abcdef0123456789abcdeg' },
            { name: 'a line feed after it, which a pattern\'s $ lets through in Python', id: `0123456789abcdef0123456789abcdef${cp(10)}` },
        ],
        clientForm: cleared.map(([first, digit]) => ({ name: `its first digit ${first}: ${digit}, every other digit as it is`, hex: `${first}${rest}`, id: `${digit}${rest}` })),
    };
}

function documentVectors(bearer: string, previous: unknown): Record<string, unknown> {
    const kept = new Map(((previous as { cases?: unknown } | undefined)?.cases as Array<Record<string, unknown>> | undefined ?? []).map((c) => [c.name, c]));
    const MAX = MAX_CONTENT_UNITS;
    const half = Math.floor(MAX / 2);
    const specs: DocSpec[] = [
        // What the client builds: one envelope a page, in order, the payload byte for byte.
        {
            name: 'three pages, each accepted at once: one envelope a page, in their order, each sealed at its send, the payload byte for byte',
            pages: [
                { content: `TEST: met Ada Lovelace at Caf${cp(0xe9)} Central, page one.`, memoryId: MID(1), idempotencyKey: KEY(1) },
                {
                    content: `TEST: a ${cp(0x22)}quoted${cp(0x22)} word, a back${cp(0x5c)}slash, a line${cp(10)}break, a${cp(9)}tab, a control ${cp(1)}, a line separator ${cp(0x2028)}.`,
                    memoryId: MID(2), idempotencyKey: KEY(2),
                },
                { content: `TEST: a clef ${G_CLEF} and a grin ${GRIN} outside the BMP, and Rene${ACUTE} with a combining mark.`, memoryId: MID(3), idempotencyKey: KEY(3) },
            ],
            steps: [[1, 'accepted', 'next'], [2, 'repeated', 'next'], [3, 'accepted', 'next']],
        },
        {
            name: 'a page numbered by the caller: the pages after it follow its number',
            pages: [{ content: 'TEST: page seven.', number: 7, memoryId: MID(7), idempotencyKey: KEY(7) }, { content: 'TEST: page eight.', memoryId: MID(8), idempotencyKey: KEY(8) }],
            steps: [[7, 'accepted', 'next'], [8, 'accepted', 'next']],
        },
        {
            name: 'a page left out: its number skipped, each other page keeps its own, its ids new and random',
            pages: [{ content: 'TEST: page one.', number: 1 }, { content: 'TEST: page three.', number: 3 }],
            steps: [[1, 'accepted', 'next'], [3, 'accepted', 'next']],
        },
        { name: 'a page of spaces alone is empty: sent empty', pages: ['   '], steps: [[1, 'accepted', 'next']] },

        // What each answer leads to, read off its status, retryable and action.
        {
            name: 'a 503 masker_unavailable: the same page, its key and memory id kept, resealed after its Retry-After, then accepted',
            pages: ['TEST: the first page.', 'TEST: the second page.'],
            steps: [[1, problemAnswer('503 masker_unavailable, Retry-After 5', 'masker_unavailable', RETRY_5), 'retry', 5000], [1, 'accepted', 'next'], [2, 'accepted', 'next']],
        },
        {
            name: 'a 503 deadline_exceeded and a 503 unavailable, each retried after its Retry-After',
            pages: ['TEST: the first page.', 'TEST: the second page.'],
            steps: [[1, problemAnswer('503 deadline_exceeded, Retry-After 5', 'deadline_exceeded', RETRY_5), 'retry', 5000], [1, 'accepted', 'next'], [2, problemAnswer('503 unavailable, Retry-After 5', 'unavailable', RETRY_5), 'retry', 5000], [2, 'accepted', 'next']],
        },
        {
            name: 'a 429 rate_limited, retried after its Retry-After',
            pages: ['TEST: the only page.'],
            steps: [[1, problemAnswer('429 rate_limited, Retry-After 1', 'rate_limited', { 'retry-after': '1' }), 'retry', 1000], [1, 'accepted', 'next']],
        },
        {
            name: 'a 408 request_timeout, which carries no Retry-After: retried after the default wait',
            pages: ['TEST: the only page.'],
            steps: [[1, problemAnswer('408 request_timeout, no Retry-After', 'request_timeout', { connection: 'close' }), 'retry', 1000], [1, 'accepted', 'next']],
        },
        {
            name: 'a 409 space_rekeying, retryable with no Retry-After: retried after the wait the caller set',
            pages: ['TEST: the only page.'], retryDelayMs: 250,
            steps: [[1, problemAnswer('409 space_rekeying, no Retry-After', 'space_rekeying', {}, { currentEpoch: 3, state: 'rekeying' }), 'retry', 250], [1, 'accepted', 'next']],
        },
        {
            name: 'a 409 stale_epoch: resealed and sent again at once, with the same key',
            pages: ['TEST: the first page.', 'TEST: the second page.'],
            steps: [[1, 'accepted', 'next'], [2, problemAnswer('409 stale_epoch, epoch 4', 'stale_epoch', {}, { currentEpoch: 4, state: 'active' }), 'reseal'], [2, 'accepted', 'next']],
        },
        {
            name: 'a 400 envelope_expired and a 400 envelope_not_yet_valid: each resealed at once',
            pages: ['TEST: the only page.'],
            steps: [[1, problemAnswer('400 envelope_expired', 'envelope_expired'), 'reseal'], [1, problemAnswer('400 envelope_not_yet_valid', 'envelope_not_yet_valid'), 'reseal'], [1, 'accepted', 'next']],
        },
        {
            name: 'a 413 body_too_large stops the document at its page: nothing is sent after it',
            pages: ['TEST: the first page.', 'TEST: the second page.', 'TEST: the third page.'],
            steps: [[1, 'accepted', 'next'], [2, problemAnswer('413 body_too_large', 'body_too_large'), 'stop']],
        },
        {
            name: 'a 413 content_too_long, the masker\'s bound on a page, stops the document at its page: nothing is sent after it',
            pages: ['TEST: the first page.', 'TEST: the second page.', 'TEST: the third page.'],
            steps: [[1, 'accepted', 'next'], [2, problemAnswer('413 content_too_long', 'content_too_long'), 'stop']],
        },
        {
            name: 'a 413 of a code the table does not list yet stops the document, with that code',
            pages: ['TEST: the first page.', 'TEST: the second page.'],
            steps: [[1, laterAnswer('413 later_too_long, a code added later', 413, 'later_too_long', 'fix_request', false), 'stop']],
        },
        {
            name: 'a 400 envelope_invalid stops the document at its page',
            pages: ['TEST: the first page.', 'TEST: the second page.'],
            steps: [[1, 'accepted', 'next'], [2, problemAnswer('400 envelope_invalid', 'envelope_invalid'), 'stop']],
        },
        {
            name: 'a 401 unauthorized stops the document at its first page',
            pages: ['TEST: the first page.', 'TEST: the second page.'],
            steps: [[1, problemAnswer('401 unauthorized', 'unauthorized', { 'www-authenticate': 'Bearer' }), 'stop']],
        },
        {
            name: 'a 422 idempotency_key_reused stops the document: a new key is the caller\'s decision',
            pages: ['TEST: the only page.'],
            steps: [[1, problemAnswer('422 idempotency_key_reused', 'idempotency_key_reused'), 'stop']],
        },
        {
            name: 'a 409 memory_id_taken stops the document: a new memory id is the caller\'s decision',
            pages: ['TEST: the only page.'],
            steps: [[1, problemAnswer('409 memory_id_taken', 'memory_id_taken'), 'stop']],
        },
        {
            name: 'a 400 ingress_key_rotated stops the document: the certificates are the caller\'s to read again',
            pages: ['TEST: the only page.'],
            steps: [[1, problemAnswer('400 ingress_key_rotated', 'ingress_key_rotated'), 'stop']],
        },
        { name: 'a 500 internal stops the document', pages: ['TEST: the only page.'], steps: [[1, problemAnswer('500 internal', 'internal'), 'stop']] },
        {
            name: 'a code the table does not list yet, retryable: retried after its Retry-After',
            pages: ['TEST: the only page.'],
            steps: [[1, laterAnswer('503 later_transient, a code added later, Retry-After 2', 503, 'later_transient', 'retry', true, { 'retry-after': '2' }), 'retry', 2000], [1, 'accepted', 'next']],
        },
        {
            name: 'a code the table does not list yet, its action reseal: resealed at once',
            pages: ['TEST: the only page.'],
            steps: [[1, laterAnswer('400 later_reseal, a code added later', 400, 'later_reseal', 'reseal', false), 'reseal'], [1, 'accepted', 'next']],
        },
        {
            name: 'a code the table does not list yet, of another action: the document stops, naming it',
            pages: ['TEST: the only page.'],
            steps: [[1, laterAnswer('403 later_refusal, a code added later', 403, 'later_refusal', 'ask_admin', false), 'stop']],
        },
        {
            name: 'an answer that is no problem, a 502 with no body: the document stops, with no code',
            pages: ['TEST: the only page.'],
            steps: [[1, named('502 with no body', { status: 502, headers: {}, body: null }), 'stop']],
        },
        {
            name: 'a 202 whose job the client cannot read: the document stops at the page rather than pass it',
            pages: ['TEST: the first page.', 'TEST: the second page.'],
            steps: [[1, named('202 with an empty body', { status: 202, headers: {}, body: {} }), 'stop']],
        },
        // The document and the version a 202 names come together, its contract binding the two: both go in the page's result, a version
        // of 0 for a page that none took, and a 202 that names one without the other stops the document, never half its receipt read.
        {
            name: 'a 202 that names the document and the version received: each page\'s result names both, the second page\'s version 0, a newer one having overtaken it',
            pages: [{ content: 'TEST: page one, received.', memoryId: MID4('0461'), idempotencyKey: KEY(461) }, { content: 'TEST: page two, overtaken.', memoryId: MID4('0462'), idempotencyKey: KEY(462) }],
            steps: [[1, received(1, RECEIVED_DOC, 1), 'next'], [2, received(2, RECEIVED_DOC, 0), 'next']],
        },
        {
            name: 'a 202 that names the document received without its version: no acceptance, the document stops at the page rather than read half its receipt',
            pages: ['TEST: the first page.', 'TEST: the second page.'],
            steps: [[1, received(3, RECEIVED_DOC, undefined), 'stop']],
        },
        {
            name: 'a 202 that names the version received without its document: no acceptance, the document stops at the page rather than read half its receipt',
            pages: ['TEST: the first page.', 'TEST: the second page.'],
            steps: [[1, received(4, undefined, 1), 'stop']],
        },
        {
            name: 'the budget spent on retries: three attempts, a wait before the second and the third, none after the last',
            pages: ['TEST: the first page.', 'TEST: the second page.', 'TEST: the third page.'], maxAttempts: 3,
            steps: [
                [1, 'accepted', 'next'], [2, problemAnswer('503 masker_unavailable, Retry-After 5', 'masker_unavailable', RETRY_5), 'retry', 5000], [2, problemAnswer('503 masker_unavailable, Retry-After 5', 'masker_unavailable', RETRY_5), 'retry', 5000],
                [2, problemAnswer('503 masker_unavailable, Retry-After 5', 'masker_unavailable', RETRY_5), 'spent'],
            ],
        },
        {
            name: 'reseals and retries spend one budget',
            pages: ['TEST: the only page.'], maxAttempts: 2,
            steps: [[1, problemAnswer('409 stale_epoch, epoch 2', 'stale_epoch', {}, { currentEpoch: 2, state: 'active' }), 'reseal'], [1, problemAnswer('503 unavailable, Retry-After 5', 'unavailable', RETRY_5), 'spent']],
        },
        {
            name: 'the default budget: five attempts',
            pages: ['TEST: the only page.'],
            steps: [
                [1, problemAnswer('503 unavailable, Retry-After 5', 'unavailable', RETRY_5), 'retry', 5000], [1, problemAnswer('503 unavailable, Retry-After 5', 'unavailable', RETRY_5), 'retry', 5000], [1, problemAnswer('503 unavailable, Retry-After 5', 'unavailable', RETRY_5), 'retry', 5000],
                [1, problemAnswer('503 unavailable, Retry-After 5', 'unavailable', RETRY_5), 'retry', 5000], [1, problemAnswer('503 unavailable, Retry-After 5', 'unavailable', RETRY_5), 'spent'],
            ],
        },
        {
            name: 'a budget of one: a retryable answer spends it at once, with no wait',
            pages: ['TEST: the only page.'], maxAttempts: 1,
            steps: [[1, problemAnswer('429 rate_limited, Retry-After 1', 'rate_limited', { 'retry-after': '1' }), 'spent']],
        },
        {
            name: 'Retry-After in whole seconds, its name in any case, spaces and tabs around it; an HTTP-date, a fraction, a sign or none, the default wait',
            pages: ['TEST: the only page.'], maxAttempts: 10,
            steps: [
                [1, problemAnswer('503 masker_unavailable, Retry-After 0', 'masker_unavailable', { 'retry-after': '0' }), 'retry', 0],
                [1, problemAnswer('503 masker_unavailable, Retry-After 3, the name capitalized', 'masker_unavailable', { 'Retry-After': '3' }), 'retry', 3000],
                [1, problemAnswer('503 masker_unavailable, Retry-After 2, a space before it and a tab after', 'masker_unavailable', { 'retry-after': ` 2${cp(9)}` }), 'retry', 2000],
                [1, problemAnswer('503 masker_unavailable, Retry-After an HTTP-date', 'masker_unavailable', { 'retry-after': 'Wed, 21 Oct 2026 07:28:00 GMT' }), 'retry', 1000],
                [1, problemAnswer('503 masker_unavailable, Retry-After a fraction', 'masker_unavailable', { 'retry-after': '1.5' }), 'retry', 1000],
                [1, problemAnswer('503 masker_unavailable, Retry-After negative', 'masker_unavailable', { 'retry-after': '-1' }), 'retry', 1000],
                [1, problemAnswer('503 masker_unavailable, Retry-After with a plus sign', 'masker_unavailable', { 'retry-after': '+2' }), 'retry', 1000],
                [1, problemAnswer('503 masker_unavailable, no Retry-After', 'masker_unavailable'), 'retry', 1000],
                [1, problemAnswer('503 masker_unavailable, Retry-After 7 with leading zeros', 'masker_unavailable', { 'retry-after': '007' }), 'retry', 7000],
                [1, 'accepted', 'next'],
            ],
        },
        {
            name: 'a document that meets a retry, a reseal and a refusal: the pages before the refusal accepted, and named in the error',
            pages: ['TEST: the first page.', 'TEST: the second page.', 'TEST: the third page.', 'TEST: the fourth page.'],
            steps: [
                [1, 'accepted', 'next'], [2, problemAnswer('503 masker_unavailable, Retry-After 5', 'masker_unavailable', RETRY_5), 'retry', 5000], [2, 'repeated', 'next'],
                [3, problemAnswer('409 stale_epoch, epoch 5', 'stale_epoch', {}, { currentEpoch: 5, state: 'active' }), 'reseal'], [3, 'accepted', 'next'], [4, problemAnswer('413 body_too_large', 'body_too_large'), 'stop'],
            ],
        },
        {
            name: 'a send that throws stops the document at its page, its memory id and key in the error for a resumption',
            pages: ['TEST: the first page.', { content: 'TEST: the second page.', memoryId: MID(0x22), idempotencyKey: KEY(22) }],
            steps: [[1, 'accepted', 'next'], [2, { throws: 'TEST: the connection was reset' }, 'fail']],
        },

        // A document sent whole: each page carries its version's list of pages and its id, the version given back to resume it, or
        // minted; an empty page sent empty; and what the client refuses before anything is sealed.
        {
            name: 'a document sent whole, its version given: each page carries the version\'s list of pages and its id, its payload byte for byte',
            whole: true, version: { id: VID(1), pages: '1-3' },
            pages: [
                { content: 'TEST: page one of three.', memoryId: MID4('0031'), idempotencyKey: KEY(49) },
                { content: 'TEST: page two of three.', memoryId: MID4('0032'), idempotencyKey: KEY(50) },
                { content: 'TEST: page three of three.', memoryId: MID4('0033'), idempotencyKey: KEY(51) },
            ],
            steps: [[1, 'accepted', 'next'], [2, 'accepted', 'next'], [3, 'accepted', 'next']],
        },
        {
            name: 'a document sent whole, its last page empty: sent empty, and still a page of its version\'s list',
            whole: true, version: { id: VID(2), pages: '1-3' },
            pages: [
                { content: 'TEST: the first page.', memoryId: MID4('0041'), idempotencyKey: KEY(65) },
                { content: '', memoryId: MID4('0042'), idempotencyKey: KEY(66) },
                { content: cps(0x0a, 0x0a, 0x0c), memoryId: MID4('0043'), idempotencyKey: KEY(67) },
            ],
            steps: [[1, 'accepted', 'next'], [2, 'accepted', 'next'], [3, 'accepted', 'next']],
        },
        {
            name: 'every white space of the set alone is an empty page, sent empty; a page holding any other character is text, an invisible one and a separator Python calls space among them',
            pages: [
                { content: '', memoryId: MID4('0051'), idempotencyKey: KEY(81) },
                { content: cps(0x20, 0x09, 0x0a, 0x0b, 0x0c, 0x0d), memoryId: MID4('0052'), idempotencyKey: KEY(82) },
                { content: cps(0x85, 0xa0, 0x1680), memoryId: MID4('0053'), idempotencyKey: KEY(83) },
                { content: cps(0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a), memoryId: MID4('0054'), idempotencyKey: KEY(84) },
                { content: cps(0x2028, 0x2029, 0x202f, 0x205f, 0x3000), memoryId: MID4('0055'), idempotencyKey: KEY(85) },
                { content: cps(0x200b), memoryId: MID4('0056'), idempotencyKey: KEY(86) },
                { content: cps(0x20, 0xfeff, 0x20), memoryId: MID4('0057'), idempotencyKey: KEY(87) },
                { content: cps(0x1c, 0x1d, 0x1e, 0x1f), memoryId: MID4('0058'), idempotencyKey: KEY(88) },
                { content: ' TEST: a word among spaces. ', memoryId: MID4('0059'), idempotencyKey: KEY(89) },
            ],
            steps: [
                [1, 'accepted', 'next'], [2, 'accepted', 'next'], [3, 'accepted', 'next'], [4, 'accepted', 'next'], [5, 'accepted', 'next'], [6, 'accepted', 'next'],
                [7, 'accepted', 'next'], [8, 'accepted', 'next'], [9, 'accepted', 'next'],
            ],
        },
        {
            name: 'a document sent whole refused at a page: the error names the page, its ids and the version its pages carried, for the resumption',
            whole: true, version: { id: VID(3), pages: '1-4' },
            pages: [
                { content: 'TEST: page one of four.', memoryId: MID4('0061'), idempotencyKey: KEY(97) },
                { content: 'TEST: page two of four.', memoryId: MID4('0062'), idempotencyKey: KEY(98) },
                { content: 'TEST: page three of four.', memoryId: MID4('0063'), idempotencyKey: KEY(99) },
                { content: 'TEST: page four, the last.', memoryId: MID4('0064'), idempotencyKey: KEY(100) },
            ],
            steps: [[1, 'accepted', 'next'], [2, 'accepted', 'next'], [3, problemAnswer('401 unauthorized', 'unauthorized', { 'www-authenticate': 'Bearer' }), 'stop']],
        },
        {
            name: 'a document sent whole and resumed after a stop: the pages from the stopped one to the list\'s end, whole again, carry the stop\'s version, its id and its list',
            whole: true, version: { id: VID(3), pages: '1-4' },
            pages: [
                { content: 'TEST: page three of four.', memoryId: MID4('0063'), idempotencyKey: KEY(99), number: 3 },
                { content: 'TEST: page four, the last.', memoryId: MID4('0064'), idempotencyKey: KEY(100) },
            ],
            steps: [[3, 'accepted', 'next'], [4, 'accepted', 'next']],
        },
        {
            name: 'a document sent whole resumed across a gap of its list, 1-3,5-8: from page 3, page 5 given its number, then 6, 7 and 8, each carrying the stop\'s version',
            whole: true, version: { id: VID(4), pages: '1-3,5-8' },
            pages: [
                { content: 'TEST: page three, sent again.', number: 3, memoryId: MID4('0111'), idempotencyKey: KEY(211) },
                { content: 'TEST: page five, after the gap.', number: 5, memoryId: MID4('0112'), idempotencyKey: KEY(212) },
                { content: 'TEST: page six.', memoryId: MID4('0113'), idempotencyKey: KEY(213) },
                { content: 'TEST: page seven.', memoryId: MID4('0114'), idempotencyKey: KEY(214) },
                { content: 'TEST: page eight, the last.', memoryId: MID4('0115'), idempotencyKey: KEY(215) },
            ],
            steps: [[3, 'accepted', 'next'], [5, 'accepted', 'next'], [6, 'accepted', 'next'], [7, 'accepted', 'next'], [8, 'accepted', 'next']],
        },
        {
            name: 'a version of two billion pages, 1-2147483647, resumed at its last two: its list read run by run, never page by page',
            whole: true, version: { id: VID(5), pages: `1-${MAX_PAGE_NUMBER}` },
            pages: [
                { content: 'TEST: the page before the last there is.', number: MAX_PAGE_NUMBER - 1, memoryId: MID4('0121'), idempotencyKey: KEY(221) },
                { content: 'TEST: the last page there is.', memoryId: MID4('0122'), idempotencyKey: KEY(222) },
            ],
            steps: [[MAX_PAGE_NUMBER - 1, 'accepted', 'next'], [MAX_PAGE_NUMBER, 'accepted', 'next']],
        },
        {
            name: 'a document sent whole with no version given: the client mints its id, 32 lowercase hex, the same on every page, and lists the pages given, 1-3',
            whole: true,
            pages: [
                { content: 'TEST: page one of three.', memoryId: MID4('0131'), idempotencyKey: KEY(231) },
                { content: 'TEST: page two of three.', memoryId: MID4('0132'), idempotencyKey: KEY(232) },
                { content: 'TEST: page three of three.', memoryId: MID4('0133'), idempotencyKey: KEY(233) },
            ],
            steps: [[1, 'accepted', 'next'], [2, 'accepted', 'next'], [3, 'accepted', 'next']],
        },
        {
            name: 'a document sent whole whose pages skip a number, numbered 1, 3 and 4: the list the client writes is 1,3-4, page 2 not among it',
            whole: true,
            pages: [
                { content: 'TEST: page one.', number: 1, memoryId: MID4('0141'), idempotencyKey: KEY(241) },
                { content: 'TEST: page three, page two left out.', number: 3, memoryId: MID4('0142'), idempotencyKey: KEY(242) },
                { content: 'TEST: page four.', number: 4, memoryId: MID4('0143'), idempotencyKey: KEY(243) },
            ],
            steps: [[1, 'accepted', 'next'], [3, 'accepted', 'next'], [4, 'accepted', 'next']],
        },
        {
            name: 'a version null is no version given, as when it is not given: a document sent whole gets a new one, minted',
            whole: true, version: null,
            pages: [{ content: 'TEST: the one page.', memoryId: MID4('0151'), idempotencyKey: KEY(251) }],
            steps: [[1, 'accepted', 'next']],
        },
        {
            name: 'a document sent whole stopped by a send that throws: the error carries the version the client minted, for the resumption',
            whole: true,
            pages: [
                { content: 'TEST: the first page.', memoryId: MID4('0161'), idempotencyKey: KEY(261) },
                { content: 'TEST: the second page.', memoryId: MID4('0162'), idempotencyKey: KEY(262) },
            ],
            steps: [[1, 'accepted', 'next'], [2, { throws: 'TEST: the connection was reset' }, 'fail']],
        },
        {
            name: 'a document sent whole whose page spends its budget: the error carries the version given',
            whole: true, version: { id: VID(6), pages: '1-2' },
            pages: [
                { content: 'TEST: the first page.', memoryId: MID4('0171'), idempotencyKey: KEY(271) },
                { content: 'TEST: the second page.', memoryId: MID4('0172'), idempotencyKey: KEY(272) },
            ],
            maxAttempts: 2,
            steps: [
                [1, 'accepted', 'next'], [2, problemAnswer('503 masker_unavailable, Retry-After 5', 'masker_unavailable', RETRY_5), 'retry', 5000],
                [2, problemAnswer('503 masker_unavailable, Retry-After 5', 'masker_unavailable', RETRY_5), 'spent'],
            ],
        },
        {
            name: 'whole null is no whole document, as when it is not given: no page carries a version or a list',
            whole: null,
            pages: [{ content: 'TEST: the one page.', memoryId: MID4('0071'), idempotencyKey: KEY(71) }],
            steps: [[1, 'accepted', 'next']],
        },
        { name: 'whole that is neither true nor false', whole: 'yes', pages: ['TEST: one page.'], invalid: true },
        { name: 'a version given without whole', version: { id: VID(7), pages: '1' }, pages: ['TEST'], invalid: true },
        { name: 'a version that is no object, its list alone', whole: true, version: '1', pages: ['TEST'], invalid: true },
        { name: 'a version whose id is in uppercase hex', whole: true, version: { id: VID(7).toUpperCase(), pages: '1' }, pages: ['TEST'], invalid: true },
        { name: 'a version whose id is one digit short', whole: true, version: { id: VID(7).slice(1), pages: '1' }, pages: ['TEST'], invalid: true },
        { name: 'a version with no list', whole: true, version: { id: VID(7) }, pages: ['TEST'], invalid: true },
        {
            name: 'a version whose list is not in its one spelling, 1-3,4-8 for 1-8', whole: true, version: { id: VID(7), pages: '1-3,4-8' }, pages: [{ content: 'TEST', number: 8 }],
            invalid: true,
        },
        {
            name: 'a page given that is not among the version\'s pages: a resumption across the gap of 1-3,5-8 that gives page 5 no number, so numbered 4 after page 3',
            whole: true, version: { id: VID(7), pages: '1-3,5-8' },
            pages: [{ content: 'TEST: page three, sent again.', number: 3 }, 'TEST: page five, given no number.', 'TEST: page six.', 'TEST: page seven.', 'TEST: page eight, the last.'],
            invalid: true,
        },
        {
            name: 'a page of the version\'s list skipped between two pages given: page 3 of 1-4, between page 2 and page 4',
            whole: true, version: { id: VID(7), pages: '1-4' }, pages: [{ content: 'TEST', number: 2 }, { content: 'TEST', number: 4 }], invalid: true,
        },
        {
            name: 'a page of the version\'s list skipped across its gap: page 5 of 1-3,5-8, between page 3 and page 6',
            whole: true, version: { id: VID(7), pages: '1-3,5-8' }, pages: [{ content: 'TEST', number: 3 }, { content: 'TEST', number: 6 }, 'TEST', 'TEST'], invalid: true,
        },
        {
            name: 'pages that stop before the version\'s last page: pages 1 and 2 of 1-3', whole: true, version: { id: VID(7), pages: '1-3' }, pages: ['TEST', 'TEST'],
            invalid: true,
        },
        {
            name: 'a document sent whole in 257 runs, one past the 256 a list holds, no version given: refused before anything is sent',
            whole: true, pages: Array.from({ length: MAX_PAGE_LIST_RUNS + 1 }, (_, i) => ({ content: 'a', number: 2 * i + 1 })), invalid: true,
        },

        // A version open: a page sent alone while a version of its document is open is refused, 409 version_open, the open version's id
        // in the problem's openVersion, and the document stops at it as at any refusal, the error naming that id, read off the answer and
        // never off its code; the pages sent again from it with closes that id carry it, every one. closes rides on pages sent alone
        // only, and is a version's id: any other request with it is refused before anything is sealed.
        {
            name: 'a 409 version_open, a page sent alone while a version of its document is open, stops the document at its page: nothing is sent after it, the error names the page and the open version',
            pages: [
                { content: 'TEST: page one, sent alone.', memoryId: MID4('0181'), idempotencyKey: KEY(281) },
                { content: 'TEST: page two, sent alone.', memoryId: MID4('0182'), idempotencyKey: KEY(282) },
                { content: 'TEST: page three, sent alone.', memoryId: MID4('0183'), idempotencyKey: KEY(283) },
            ],
            steps: [[1, 'accepted', 'next'], [2, problemAnswer(`409 version_open, the version ${VID(8)} open`, 'version_open', {}, { openVersion: VID(8) }), 'stop']],
        },
        {
            name: 'the document a 409 version_open stopped, sent again from the refused page with closes the open version the error named: that page with its number, its memory id and its key, then the page after it, each carrying closes, accepted',
            closes: VID(8),
            pages: [
                { content: 'TEST: page two, sent alone.', number: 2, memoryId: MID4('0182'), idempotencyKey: KEY(282) },
                { content: 'TEST: page three, sent alone.', memoryId: MID4('0183'), idempotencyKey: KEY(283) },
            ],
            steps: [[2, 'accepted', 'next'], [3, 'accepted', 'next']],
        },
        {
            name: 'pages sent alone that close the version open on their document: each page carries closes in its provenance, the same id on every page, its payload byte for byte, each accepted',
            closes: VID(9),
            pages: [
                { content: 'TEST: page one, closing the version.', memoryId: MID4('0191'), idempotencyKey: KEY(291) },
                { content: 'TEST: page two, after it.', memoryId: MID4('0192'), idempotencyKey: KEY(292) },
                { content: 'TEST: page three, the last.', memoryId: MID4('0193'), idempotencyKey: KEY(293) },
            ],
            steps: [[1, 'accepted', 'next'], [2, 'accepted', 'next'], [3, 'accepted', 'next']],
        },
        {
            name: 'pages sent alone with closes, refused at a page by a version opened since: the error names the version open now, the answer\'s, and not the one closes named',
            closes: VID(8),
            pages: [
                { content: 'TEST: page one, closing the version.', memoryId: MID4('0211'), idempotencyKey: KEY(311) },
                { content: 'TEST: page two, a newer version open.', memoryId: MID4('0212'), idempotencyKey: KEY(312) },
                { content: 'TEST: page three, never sent.', memoryId: MID4('0213'), idempotencyKey: KEY(313) },
            ],
            steps: [[1, 'accepted', 'next'], [2, problemAnswer(`409 version_open, the version ${VID(11)} open`, 'version_open', {}, { openVersion: VID(11) }), 'stop']],
        },
        {
            name: 'a refusal of a code the table does not list yet that carries an openVersion: the error names it, read off the answer, never off its code',
            pages: ['TEST: the first page.', 'TEST: the second page.'],
            steps: [[1, laterAnswer(`409 later_open, a code added later, the version ${VID(10)} open`, 409, 'later_open', 'close_version', false, {}, { openVersion: VID(10) }), 'stop']],
        },
        {
            name: 'a 409 version_open whose openVersion is of another grammar, in uppercase hex: the error names no open version',
            pages: ['TEST: the only page.'],
            steps: [[1, problemAnswer('409 version_open, its openVersion in uppercase hex', 'version_open', {}, { openVersion: VID(8).toUpperCase() }), 'stop']],
        },
        {
            name: 'closes null is no closes, as when it is not given: no page carries closes',
            closes: null,
            pages: [{ content: 'TEST: the one page.', memoryId: MID4('0201'), idempotencyKey: KEY(301) }],
            steps: [[1, 'accepted', 'next']],
        },
        {
            name: 'closes with whole: true, on the pages of a version, which a version open never refuses: refused before anything is sent',
            whole: true, closes: VID(8), pages: ['TEST'], invalid: true,
        },
        { name: 'closes beside the version a stop named, whole: true', whole: true, version: { id: VID(7), pages: '1' }, closes: VID(8), pages: ['TEST'], invalid: true },
        { name: 'closes beside a version given without whole', version: { id: VID(7), pages: '1' }, closes: VID(8), pages: ['TEST'], invalid: true },
        { name: 'closes in uppercase hex', closes: VID(8).toUpperCase(), pages: ['TEST'], invalid: true },
        { name: 'closes one digit short', closes: VID(8).slice(1), pages: ['TEST'], invalid: true },
        { name: 'closes that is no text, a number', closes: 8, pages: ['TEST'], invalid: true },

        // Pages sent alone by a call that others follow: with pagesFollow the last page says it too, as every page before it does by itself, on
        // each attempt; false, or not given, the last says nothing, and so does a page sent by itself; a version sent whole says it of no page,
        // and is refused with it before anything is sent, as a value of another type is.
        {
            name: 'pagesFollow, pages sent alone that a later call\'s follow: every page says that others follow it, the last too, and on each attempt of it',
            pagesFollow: true, pages: ['TEST: the first page.', 'TEST: the last page of this call.'],
            steps: [[1, 'accepted', 'next'], [2, problemAnswer('503 masker_unavailable, Retry-After 5', 'masker_unavailable', RETRY_5), 'retry', 5000], [2, 'accepted', 'next']],
        },
        { name: 'pagesFollow, one page by itself that a later call\'s follow: it says so', pagesFollow: true, pages: ['TEST: a page of a call of its own.'], steps: [[1, 'accepted', 'next']] },
        {
            name: 'pagesFollow false is none, as when it is not given: the last page says nothing, the one before it that others follow',
            pagesFollow: false, pages: ['TEST: the first page.', 'TEST: the last page.'], steps: [[1, 'accepted', 'next'], [2, 'accepted', 'next']],
        },
        { name: 'pagesFollow null is none, as when it is not given: a page by itself says nothing', pagesFollow: null, pages: ['TEST: the one page.'], steps: [[1, 'accepted', 'next']] },
        { name: 'pagesFollow false with whole: true: no page of the version says that others follow', whole: true, pagesFollow: false, pages: ['TEST: page one.', 'TEST: page two.'], steps: [[1, 'accepted', 'next'], [2, 'accepted', 'next']] },
        { name: 'pagesFollow with whole: true, whose pages name their list', whole: true, pagesFollow: true, pages: ['TEST'], invalid: true },
        { name: 'pagesFollow that is no boolean, a text', pagesFollow: 'true', pages: ['TEST'], invalid: true },

        // A document published to its Space: every page's payload carries publishToSpace, true, beside its provenance, as one memory's ingest
        // asks it; false, or not given, no page carries it; a value of another type is refused before anything is sent.
        {
            name: 'a document published to its Space: every page carries publishToSpace, true, its payload byte for byte, each accepted',
            publishToSpace: true,
            pages: [
                { content: 'TEST: page one, published.', memoryId: MID4('0251'), idempotencyKey: KEY(351) },
                { content: 'TEST: page two, published.', memoryId: MID4('0252'), idempotencyKey: KEY(352) },
            ],
            steps: [[1, 'accepted', 'next'], [2, 'accepted', 'next']],
        },
        {
            name: 'publishToSpace false is no publication, as when it is not given: no page carries it',
            publishToSpace: false,
            pages: [{ content: 'TEST: the one page, not published.', memoryId: MID4('0261'), idempotencyKey: KEY(361) }],
            steps: [[1, 'accepted', 'next']],
        },
        { name: 'publishToSpace that is no boolean, a text', publishToSpace: 'true', pages: ['TEST'], invalid: true },

        // A document's declaration, who spoke its pages and what they are: every send of every page carries each value given, after the
        // provenance and the publication, where its name sorts; a stop names both, for the resumption to give back; null, or not given,
        // no page carries it; a value outside its list is refused before anything is sent.
        {
            name: 'a document declared said by an agent: every page carries source and speaker after its provenance, its payload byte for byte, each accepted',
            speaker: 'agent', source: 'said',
            pages: [
                { content: 'TEST: page one, said by an agent.', memoryId: MID4('0451'), idempotencyKey: KEY(451) },
                { content: 'TEST: page two, said by an agent.', memoryId: MID4('0452'), idempotencyKey: KEY(452) },
            ],
            steps: [[1, 'accepted', 'next'], [2, 'accepted', 'next']],
        },
        {
            name: 'a person\'s document published and sent whole: publishToSpace, then source and speaker, where their names sort, on every page of the version',
            speaker: 'person', source: 'document', publishToSpace: true, whole: true, version: { id: VID(45), pages: '1-2' },
            pages: [
                { content: 'TEST: page one, a person\'s document.', memoryId: MID4('0453'), idempotencyKey: KEY(453) },
                { content: 'TEST: page two, a person\'s document.', memoryId: MID4('0454'), idempotencyKey: KEY(454) },
            ],
            steps: [[1, 'accepted', 'next'], [2, 'accepted', 'next']],
        },
        {
            name: 'a declared page retried after a 503 and resealed after a 409 stale_epoch: every send of it carries the declaration, its payload byte for byte',
            speaker: 'agent', source: 'document',
            pages: [{ content: 'TEST: the one page, sent three times.', memoryId: MID4('0455'), idempotencyKey: KEY(455) }],
            steps: [
                [1, problemAnswer('503 masker_unavailable, Retry-After 5', 'masker_unavailable', RETRY_5), 'retry', 5000],
                [1, problemAnswer('409 stale_epoch, epoch 4', 'stale_epoch', {}, { currentEpoch: 4, state: 'active' }), 'reseal'], [1, 'accepted', 'next'],
            ],
        },
        {
            name: 'a declared document refused at its second page: the error names the speaker and the source its pages carried, for the resumption',
            speaker: 'person', source: 'said',
            pages: [
                { content: 'TEST: page one, accepted.', memoryId: MID4('0456'), idempotencyKey: KEY(456) },
                { content: 'TEST: page two, refused.', memoryId: MID4('0457'), idempotencyKey: KEY(457) },
                { content: 'TEST: page three, never sent.', memoryId: MID4('0458'), idempotencyKey: KEY(458) },
            ],
            steps: [[1, 'accepted', 'next'], [2, problemAnswer('401 unauthorized', 'unauthorized', { 'www-authenticate': 'Bearer' }), 'stop']],
        },
        {
            name: 'the declared document resumed from its stop: the refused page with its number and its ids, then the page after it, each carrying the declaration the error named',
            speaker: 'person', source: 'said',
            pages: [
                { content: 'TEST: page two, refused.', number: 2, memoryId: MID4('0457'), idempotencyKey: KEY(457) },
                { content: 'TEST: page three, never sent.', memoryId: MID4('0458'), idempotencyKey: KEY(458) },
            ],
            steps: [[2, 'accepted', 'next'], [3, 'accepted', 'next']],
        },
        {
            name: 'speaker and source null are no declaration, as when they are not given: no page carries them',
            speaker: null, source: null,
            pages: [{ content: 'TEST: the one page, declared nothing.', memoryId: MID4('0459'), idempotencyKey: KEY(459) }],
            steps: [[1, 'accepted', 'next']],
        },
        { name: 'a speaker outside its list, a text', speaker: 'robot', pages: ['TEST'], invalid: true },
        { name: 'a speaker in uppercase', speaker: 'Agent', pages: ['TEST'], invalid: true },
        { name: 'a source outside its list, a text', source: 'speech', pages: ['TEST'], invalid: true },
        { name: 'a source that is no text, a number', source: 1, pages: ['TEST'], invalid: true },

        // A memory id: the core binds it, in its Space, to the first write it admits under it, and refuses another write under a page's
        // memory id, 409 memory_id_taken, nothing of it written. The document stops at the page as at any refusal, the error naming the
        // page, its memory id and its key; the page sent again under a new memory id keeps its key, which the refusal left free.
        {
            name: 'a 409 memory_id_taken at a page in the middle of a document, its memory id another write\'s: the pages before it accepted, nothing sent after it, the error naming the page, its memory id and its key',
            pages: [
                { content: 'TEST: page one.', memoryId: MID4('0221'), idempotencyKey: KEY(321) },
                { content: 'TEST: page two.', memoryId: MID4('0222'), idempotencyKey: KEY(322) },
                { content: 'TEST: page three.', memoryId: MID4('0223'), idempotencyKey: KEY(323) },
            ],
            steps: [[1, 'accepted', 'next'], [2, problemAnswer('409 memory_id_taken', 'memory_id_taken'), 'stop']],
        },
        {
            name: 'the document a 409 memory_id_taken stopped, sent again from the refused page under a new memory id and the key the refusal left free: that page with its number, then the page after it, each accepted, its payload byte for byte',
            pages: [
                { content: 'TEST: page two.', number: 2, memoryId: MID4('0224'), idempotencyKey: KEY(322) },
                { content: 'TEST: page three.', memoryId: MID4('0223'), idempotencyKey: KEY(323) },
            ],
            steps: [[2, 'accepted', 'next'], [3, 'accepted', 'next']],
        },

        // A memory id's two forms, the part's memoryIds: a client's, its first digit 0 to 7, the one form a write binds, and the reserved
        // form, 8 to f, the core's own. A caller's memory id of the reserved form is refused before anything is sealed, as one of another
        // grammar; the core's 400 memory_id_reserved, which only a client minting its ids its own way meets, stops the document at its page
        // as any refusal does, the page sent again under a new id of a client's form the caller's decision.
        {
            name: 'a memory id whose first digit is 7, the last of a client\'s form: sent as given, its payload byte for byte, and accepted',
            pages: [{ content: 'TEST: a page under the last first digit of a client\'s form.', memoryId: MID4_FIRST('7', '0231'), idempotencyKey: KEY(331) }],
            steps: [[1, 'accepted', 'next']],
        },
        {
            name: 'a memory id of the reserved form, its first digit 8, the first of the core\'s own: refused before anything is sealed',
            pages: [{ content: 'TEST', memoryId: MID4_FIRST('8', '0232') }], invalid: true,
        },
        {
            name: 'a memory id of the reserved form, its first digit f, the last of the core\'s own, on the page after a page of a client\'s form: refused before anything is sealed, that page never sent',
            pages: ['TEST: the first page, its ids minted.', { content: 'TEST: the second page.', memoryId: MID4_FIRST('f', '0233') }], invalid: true,
        },
        {
            name: 'a 400 memory_id_reserved, which only a client minting its ids its own way meets, at a page in the middle of a document: the pages before it accepted, nothing sent after it, the error naming the page, its memory id and its key',
            pages: [
                { content: 'TEST: page one.', memoryId: MID4('0241'), idempotencyKey: KEY(341) },
                { content: 'TEST: page two.', memoryId: MID4('0242'), idempotencyKey: KEY(342) },
                { content: 'TEST: page three.', memoryId: MID4('0243'), idempotencyKey: KEY(343) },
            ],
            steps: [[1, 'accepted', 'next'], [2, problemAnswer('400 memory_id_reserved', 'memory_id_reserved'), 'stop']],
        },

        // What the client refuses before anything is sent: the bound, in UTF-16 code units, with Unicode on its edge.
        { name: 'a page at the bound, its last character outside the BMP: sent whole', pages: [{ runs: [['a', MAX - 2], [GRIN, 1]] }], steps: [[1, 'accepted', 'next']] },
        {
            name: 'a page one unit past the bound, its last character outside the BMP, as many code points as the bound: refused before anything is sent, named',
            pages: ['TEST: the first page.', { runs: [['a', MAX - 1], [GRIN, 1]] }, 'TEST: the third page.'], unsendable: [[2, 'too_long']],
        },
        { name: 'a page at the bound in combining marks: sent whole', pages: [{ runs: [[`e${ACUTE}`, half], ['x', MAX % 2]] }], steps: [[1, 'accepted', 'next']] },
        {
            name: 'a page past the bound in combining marks, within it once composed: refused, never normalized',
            pages: [{ runs: [[`e${ACUTE}`, half + 1]] }], unsendable: [[1, 'too_long']],
        },
        {
            name: 'every page refused is named in its order, and nothing is sent: two past the bound, and an empty page among them no refusal',
            pages: ['TEST: the first page.', { runs: [['b', MAX + 1]] }, '', { runs: [['c', MAX], [GRIN, 1]] }, 'TEST: the fifth page.'],
            unsendable: [[2, 'too_long'], [4, 'too_long']],
        },
        {
            name: 'a page holding text no row can hold, a NUL or an unpaired surrogate, is refused before anything is sent; a pair is text',
            pages: [`TEST: a pair ${GRIN} is text.`, `TEST: a NUL ${NUL} here.`, `TEST: a high surrogate ${HIGH} alone.`, `TEST: a low surrogate ${LOW} alone.`, `TEST: halves ${LOW}${HIGH} reversed.`],
            unsendable: [[2, 'unstorable_text'], [3, 'unstorable_text'], [4, 'unstorable_text'], [5, 'unstorable_text']],
        },
        { name: 'a page past the bound that holds a NUL is named for its length', pages: [{ runs: [['d', MAX], [NUL, 1]] }], unsendable: [[1, 'too_long']] },

        // A request the flow does not take: refused before anything is sealed, TypeError in TypeScript, ValueError in Python.
        { name: 'a document id in uppercase hex', pages: ['TEST'], over: { sourceDoc: 'pdf_0123456789ABCDEF' }, invalid: true },
        { name: 'a document id one digit short', pages: ['TEST'], over: { sourceDoc: 'pdf_0123456789abcde' }, invalid: true },
        { name: 'a document id of another kind', pages: ['TEST'], over: { sourceDoc: 'doc_0123456789abcdef' }, invalid: true },
        { name: 'an origin with a trailing slash', pages: ['TEST'], over: { origin: `${ORIGIN}/` }, invalid: true },
        ...OTHER_PROJECT_IDS.map(([what, id]): DocSpec => ({ name: `a project's id of another form than the server's: ${what}`, pages: ['TEST'], over: { projectId: id }, invalid: true })),
        ...OTHER_SPACE_IDS.map(([what, id]): DocSpec => ({ name: `a Space's id of another form than the server's: ${what}`, pages: ['TEST'], over: { spaceId: id }, invalid: true })),
        { name: 'no page', pages: [], invalid: true },
        { name: 'a page number given twice', pages: [{ content: 'TEST', number: 2 }, { content: 'TEST', number: 2 }], invalid: true },
        { name: 'page numbers out of their order', pages: [{ content: 'TEST', number: 3 }, { content: 'TEST', number: 1 }], invalid: true },
        { name: 'a page numbered 0', pages: [{ content: 'TEST', number: 0 }], invalid: true },
        { name: 'a page number past the core\'s column', pages: [{ content: 'TEST', number: MAX_PAGE_NUMBER + 1 }], invalid: true },
        { name: 'a page after the largest number', pages: [{ content: 'TEST', number: MAX_PAGE_NUMBER }, 'TEST'], invalid: true },
        { name: 'a page number that is no whole number', pages: [{ content: 'TEST', number: 1.5 }], invalid: true },
        { name: 'a page whose text is a number', pages: [{ content: 7 }], invalid: true },
        { name: 'a page with no text', pages: [{ number: 1 }], invalid: true },
        { name: 'a memory id in uppercase hex', pages: [{ content: 'TEST', memoryId: MID(1).toUpperCase() }], invalid: true },
        { name: 'a memory id one digit short', pages: [{ content: 'TEST', memoryId: MID(1).slice(1) }], invalid: true },
        { name: 'two pages of one memory id', pages: [{ content: 'TEST', memoryId: MID(1) }, { content: 'TEST', memoryId: MID(1) }], invalid: true },
        { name: 'two pages of one key', pages: [{ content: 'TEST', idempotencyKey: KEY(1) }, { content: 'TEST', idempotencyKey: KEY(1) }], invalid: true },
        { name: 'a key of fifteen characters', pages: [{ content: 'TEST', idempotencyKey: 'TEST-key-15char' }], invalid: true },
        { name: 'a key of no UUIDv4', pages: [{ content: 'TEST', idempotencyKey: 'TEST-idempotency-key-0001' }], invalid: true },
        { name: 'a key in uppercase', pages: [{ content: 'TEST', idempotencyKey: '0000000A-0000-4000-8000-000000000001' }], invalid: true },
        { name: 'a key in the header\'s quoted spelling', pages: [{ content: 'TEST', idempotencyKey: `${cp(0x22)}${KEY(1)}${cp(0x22)}` }], invalid: true },
        { name: 'a budget of no attempt', pages: ['TEST'], maxAttempts: 0, invalid: true },
        { name: 'a budget that is no whole number', pages: ['TEST'], maxAttempts: 2.5, invalid: true },
        { name: 'a default wait below zero', pages: ['TEST'], retryDelayMs: -1, invalid: true },
    ];
    return {
        maxContentUnits: MAX_CONTENT_UNITS,
        maxPageNumber: MAX_PAGE_NUMBER,
        maxPageListRuns: MAX_PAGE_LIST_RUNS,
        whiteSpace: WHITE_SPACE,
        defaults: { maxAttempts: 5, retryDelayMs: 1000 },
        request: { ...DOC, bearer },
        mintedVersionId: MINTED,
        clock: DOC_CLOCK,
        answers: NAMED,
        pageLists: pageListVectors(),
        memoryIds: memoryIdVectors(),
        cases: specs.map((spec) => documentCase(spec, kept.get(spec.name))),
    };
}

if (invokedAsScript(import.meta.filename)) {
    const vectors = buildVectors(process.argv.includes('--fresh'));
    writeFileSync(VECTORS_FILE, `${JSON.stringify(vectors, null, 1)}\n`);
    process.stdout.write(`written: ${VECTORS_FILE}\n`);
}
