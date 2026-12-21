// Every case of packages/client/vectors.json through the TypeScript package, on WebCrypto: each format byte for byte, a
// signature verified by the server's own reader (packages/seal), the file's and the one the client just made; an encrypted
// reply written byte for byte by the core's own encryptor (packages/seal/src/gbcrep.ts) and opened by the client, or refused
// with the code of the check that refuses it. The Python twin runs the same file (packages/anchor/python/client_vectors_test.py),
// so the two write and read one thing. Each group's proof runs on the client's entry it is handed, and the client format's table of each
// function binds each of its rows to the proofs of its groups (testing/functionsTable.ts), the document's two document.test.ts's.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { encodeBase64url, nesting, thumbprint, type EcPublicJwk } from '../../anchor/src/index.ts';
import { ANSWER_MOST_DEPTH } from '../../seal/src/formats.ts';
import {
    FAMILY_CAPS, KEY_PROOF_TYP, RENDERED_REFUSALS, REPLY_REFUSALS, clientKeyProofHolds, encryptReply, encryptReplyWith, exchangeProofHolds, holdsRendered, htuNames, isNonceCommitment,
    nonceCommitment as serverCommitment, originProblem as serverOriginProblem, readEnvelope, readEnvelopeProof, readReplyKey, envelopeProofVerifies, sealRenderedWith, verifyRequestProof,
    verifyRotationProofs,
} from '../../seal/src/index.ts';
import { CONVERSATION_MEMBERS } from '../../seal/src/conversation.ts';
import { envelopeClass, envelopePlaintext } from '../../seal/src/envelopePlaintext.ts';
import { decodeFrame, encodeFrame, frameBytes, handleWidth, type FrameSection } from '../../seal/src/frame.ts';
import { fromBase64url, toBase64url } from './encoding.ts';
import { concatKdf, type EnvelopeRequest } from './envelope.ts';
import * as entry from './index.ts';
import { generateClientKey, generateReplyKey, openReply, requestProof, sealEnvelope, type PrivateKeyJwk, type PublicKeyJwk } from './index.ts';
import { importClientKey } from './keys.ts';
import { keyProof } from './proofs.ts';
import { placesOf, rendered, type TagValue } from './rendering.ts';
import { DOCUMENT_GROUPS, bindingFaults, drawn, functionsTable, type Proof } from './testing/functionsTable.ts';
import { importAgreementKey } from './testing/keys.ts';

type VectorKey = PrivateKeyJwk & { readonly thumbprint: string };
type Vectors = {
    readonly keys: Record<string, VectorKey>;
    readonly base64url: { readonly written: ReadonlyArray<{ name: string; hex: string; text: string }>; readonly refused: ReadonlyArray<{ name: string; text: string }> };
    readonly thumbprints: ReadonlyArray<{ name: string; jwk: PublicKeyJwk; kid: string }>;
    readonly commitments: ReadonlyArray<{ name: string; jkt: string; salt: string; bytes: string; nonce: string }>;
    readonly origins: { readonly canonical: readonly string[]; readonly refused: ReadonlyArray<{ name: string; origin: string }> };
    readonly exchangeProofs: ReadonlyArray<{ name: string; key: string; origin: string; target: string; iat: number; providerToken: string; closeCompromise?: boolean; protected: string; payload: string; compact: string }>;
    readonly requestProofs: ReadonlyArray<{ name: string; key: string; method: string; origin: string; target: string; iat: number; bearer: string; body?: string; headers: Record<string, string>; protected: string; payload: string; compact: string }>;
    readonly rotationProofs: ReadonlyArray<{ name: string; old: string; next: string; origin: string; target: string; iat: number; bearer: string; payload: string; oldKeyProof: string; newKeyProof: string }>;
    readonly envelopes: ReadonlyArray<{ name: string; members: Record<string, unknown>; bearer: string; iat: number; ttlSeconds: number; iv: string; payload: string; class: number; plaintext: string; shared: string; contentKey: string; protected: string; compact: string }>;
    readonly envelopeProofs: ReadonlyArray<{ name: string; key: string; origin: string; target: string; endUser?: string; envelope: string; protected: string; compact: string }>;
    readonly keyProofs: ReadonlyArray<{ name: string; key: string; method: string; origin: string; target: string; iat: number; bearer: string; protected: string; payload: string; compact: string }>;
    readonly replyKeys: ReadonlyArray<{ name: string; draw: string; jwk: PublicKeyJwk; thumbprint: string; operationId: string; proof: string; body: string; plaintext: string }>;
    readonly replies: {
        readonly honest: ReadonlyArray<{ name: string; replyKey: string; operationId: string; proof: string; plaintext: string; iv: string; shared: string; contentKey: string; protected: string; compact: string; body: string }>;
        readonly refused: ReadonlyArray<{ name: string; code: string; body: string; replyKey: string; operationId: string; proof: string }>;
    };
    readonly pkcs8: {
        readonly loaded: ReadonlyArray<{ name: string; key: string; text: string; thumbprint: string; exported?: boolean }>;
        readonly refused: ReadonlyArray<{ name: string; text: string }>;
    };
    readonly ids: Readonly<Record<'project' | 'space', { readonly minted: readonly string[]; readonly other: ReadonlyArray<{ name: string; id: string }> }>>;
};

const vectors = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'vectors.json'), 'utf8')) as Vectors;
const publicOf = ({ kty, crv, x, y }: VectorKey): EcPublicJwk => ({ kty, crv, x, y });
/** A key of the file, loaded apart from the entry a proof is handed: what a proof signs with is no function it proves. */
const keyOf = (name: string) => importClientKey(vectors.keys[name] as VectorKey);
/** The client's entry, as a proof is handed it. */
type Client = typeof entry;
const twoSegments = (compact: string) => compact.split('.').slice(0, 2);
/** The instant a proof of `iat` is read at: a second past it. */
const at = (iat: number) => (iat + 1) * 1000;

/** The proof of each group of the file this suite proves (docs/architecture/formats/client.md, its table of each function in both clients): its cases run through the functions of the client it is handed. */
const PROOFS: Record<string, Proof<Client>> = {
    base64url: async (c) => {
        for (const { name, hex, text } of vectors.base64url.written) {
            const bytes = Uint8Array.from(Buffer.from(hex, 'hex'));
            assert.equal(c.toBase64url(bytes), text, name);
            assert.equal(encodeBase64url(bytes), text, `${name}: the anchor's`);
            assert.deepEqual(c.fromBase64url(text), bytes, name);
        }
        for (const { name, text } of vectors.base64url.refused) assert.equal(c.fromBase64url(text), null, name);
    },
    thumbprints: async (c) => {
        for (const { name, jwk, kid } of vectors.thumbprints) {
            assert.equal(await c.thumbprintOf(jwk), kid, name);
            assert.equal(thumbprint(jwk), kid, name);
        }
    },
    commitments: async (c) => {
        for (const { name, jkt, salt, bytes, nonce } of vectors.commitments) {
            assert.equal(await c.nonceCommitment(jkt, salt), nonce, name);
            assert.equal(serverCommitment(jkt, fromBase64url(salt) as Uint8Array), nonce, name);
            assert.ok(isNonceCommitment(nonce), name);
            assert.match(Buffer.from(bytes, 'hex').toString('latin1'), new RegExp(`^10:gb/1/nonce43:${jkt}16:`), name);
        }
        await assert.rejects(c.nonceCommitment('x'.repeat(43), 'AAECAwQFBgcICQoLDA0O'), /16 bytes/, 'fifteen bytes');
        await assert.rejects(c.nonceCommitment('x'.repeat(43), 'AAECAwQFBgcICQoLDA0ODx'), /16 bytes/, 'a second spelling of sixteen');
        // A salt drawn as the file's is its salt; one minted, 16 bytes, new each time.
        for (const { name, salt } of vectors.commitments) assert.equal(await drawn({ bytes: [fromBase64url(salt) as Uint8Array] }, async () => c.newNonceSalt()), salt, name);
        const minted = c.newNonceSalt();
        assert.equal(fromBase64url(minted)?.length, 16);
        assert.notEqual(minted, c.newNonceSalt());
    },
    origins: async (c) => {
        for (const origin of vectors.origins.canonical) {
            assert.equal(c.originProblem(origin), null, origin);
            assert.equal(c.htuOf(origin, '/v1/sessions?x=1'), `${origin}/v1/sessions?x=1`);
        }
        for (const { name, origin } of vectors.origins.refused) {
            assert.notEqual(c.originProblem(origin), null, name);
            assert.notEqual(serverOriginProblem(origin), null, name);
            assert.throws(() => c.htuOf(origin, '/v1/sessions'), /refused/, name);
        }
        for (const target of ['v1/sessions', '//evil.example.test/v1', '/v1#fragment']) assert.throws(() => c.htuOf(vectors.origins.canonical[0] as string, target), /a target is/, target);
    },
    ids: async (c) => {
        const ingress = { kid: 'A'.repeat(43), jwk: publicOf(vectors.keys.ingress as VectorKey) };
        const sealing = (workspace: string, space: string) => c.sealEnvelope({
            ingressKey: ingress, workspace, spaces: [space], bearer: 'gbs_x', operation: 'search', consent: { mode: 'masked' }, iat: 1, payload: '{}',
        });
        const [project, space] = [vectors.ids.project.minted[0]!, vectors.ids.space.minted[0]!];
        for (const { name, id } of vectors.ids.project.other) await assert.rejects(sealing(id, space), (e: unknown) => e instanceof TypeError && /a project's id/.test(e.message), name);
        for (const { name, id } of vectors.ids.space.other) await assert.rejects(sealing(project, id), (e: unknown) => e instanceof TypeError && /a Space's id/.test(e.message), name);
        // No Space at all: nothing sealed, an envelope binds one.
        await assert.rejects(c.sealEnvelope({ ingressKey: ingress, workspace: project, spaces: [], bearer: 'gbs_x', operation: 'search', consent: { mode: 'masked' }, iat: 1, payload: '{}' }),
            (e: unknown) => e instanceof TypeError && /^spaces: one Space's id at least/.test(e.message), 'no Space');
        for (const workspace of vectors.ids.project.minted) for (const minted of vectors.ids.space.minted) assert.equal(typeof await sealing(workspace, minted), 'string', `${workspace} ${minted}`);
    },
    exchangeProofs: async (c) => {
        for (const v of vectors.exchangeProofs) {
            const key = await keyOf(v.key);
            const closeCompromise = v.closeCompromise === true;
            const made = await c.exchangeProof(key, { origin: v.origin, target: v.target, iat: v.iat, providerToken: v.providerToken, ...(closeCompromise ? { closeCompromise } : {}) });
            assert.deepEqual(twoSegments(made), [v.protected, v.payload], v.name);
            const exchange = { method: 'POST', target: v.target, providerToken: v.providerToken, clientKey: publicOf(vectors.keys[v.key] as VectorKey), closeCompromise };
            assert.ok(exchangeProofHolds(made, exchange, [v.origin], at(v.iat)), `${v.name}: the client's`);
            assert.ok(exchangeProofHolds(v.compact, exchange, [v.origin], at(v.iat)), `${v.name}: the file's`);
            // The closure is under the proof, whichever way the body differs from it.
            assert.ok(!exchangeProofHolds(v.compact, { ...exchange, closeCompromise: !closeCompromise }, [v.origin], at(v.iat)), `${v.name}: another closure`);
        }
    },
    requestProofs: async (c) => {
        for (const v of vectors.requestProofs) {
            const key = await keyOf(v.key);
            const made = await c.requestProof(key, { method: v.method, origin: v.origin, target: v.target, iat: v.iat, bearer: v.bearer, headers: v.headers, ...(v.body === undefined ? {} : { body: v.body }) });
            assert.deepEqual(twoSegments(made), [v.protected, v.payload], v.name);
            assert.equal(await c.effectHeadersDigest(v.headers), (JSON.parse(Buffer.from(v.payload, 'base64url').toString('utf8')) as { hh: string }).hh, `${v.name}: hh`);
            const request = { method: v.method, target: v.target, bearer: v.bearer, headers: v.headers, body: v.body === undefined ? undefined : Buffer.from(v.body, 'utf8') };
            for (const proof of [made, v.compact]) {
                assert.deepEqual(verifyRequestProof(proof, request, [v.origin], at(v.iat)), { ok: true, jwk: publicOf(vectors.keys[v.key] as VectorKey), thumbprint: key.thumbprint }, v.name);
            }
        }
    },
    rotationProofs: async (c) => {
        for (const v of vectors.rotationProofs) {
            const [old, next] = [await keyOf(v.old), await keyOf(v.next)];
            const made = await c.rotationProofs(old, next, { origin: v.origin, target: v.target, iat: v.iat, bearer: v.bearer });
            assert.deepEqual(made.newClientKey, next.publicJwk);
            assert.deepEqual(twoSegments(made.oldKeyProof), twoSegments(v.oldKeyProof), v.name);
            assert.deepEqual(twoSegments(made.newKeyProof), twoSegments(v.newKeyProof), v.name);
            assert.equal(made.oldKeyProof.split('.')[1], v.payload);
            const request = { method: 'POST', target: v.target, bearer: v.bearer };
            const accepted = { ok: true, oldThumbprint: old.thumbprint, newKey: next.publicJwk, newThumbprint: next.thumbprint };
            assert.deepEqual(verifyRotationProofs(made, request, [v.origin], at(v.iat)), accepted, `${v.name}: the client's`);
            assert.deepEqual(verifyRotationProofs({ newClientKey: next.publicJwk, oldKeyProof: v.oldKeyProof, newKeyProof: v.newKeyProof }, request, [v.origin], at(v.iat)), accepted, `${v.name}: the file's`);
        }
    },
    envelopes: async (c) => {
        const ingress = vectors.keys.ingress as VectorKey;
        for (const v of vectors.envelopes) {
            assert.equal(Buffer.from(await concatKdf(Buffer.from(v.shared, 'hex'))).toString('hex'), v.contentKey, v.name);
            const payload = new TextEncoder().encode(v.payload);
            assert.deepEqual([envelopeClass(payload.length), Buffer.from(envelopePlaintext(payload)).toString('hex')], [v.class, v.plaintext], v.name);
            const m = v.members as { ws: string; sp: string[]; op: EnvelopeRequest['operation']; ph: string; consent: EnvelopeRequest['consent']; idk?: string; mid: string; rpk?: PublicKeyJwk };
            // A conversation's members, a turn's: as the file names them, its speaker's zone among them.
            const conversation = Object.fromEntries(CONVERSATION_MEMBERS.flatMap((member) => (v.members[member] === undefined ? [] : [[member, v.members[member]]])));
            const request: EnvelopeRequest = {
                ingressKey: { kid: ingress.thumbprint, jwk: publicOf(ingress) }, workspace: m.ws, spaces: m.sp, bearer: v.bearer, operation: m.op, consent: m.consent, iat: v.iat, ttlSeconds: v.ttlSeconds, payload: v.payload,
                ...(m.idk === undefined ? {} : { idempotencyKey: m.idk }), ...(m.rpk === undefined ? {} : { replyKey: m.rpk }),
                ...(Object.keys(conversation).length === 0 ? {} : { conversation: conversation as EnvelopeRequest['conversation'] }),
            };
            // Its ephemeral key, its IV and its mid drawn as the file's: the bytes the file holds.
            const sealed = await drawn({ pairs: [vectors.keys.ephemeral as VectorKey], bytes: [fromBase64url(v.iv) as Uint8Array], uuids: [m.mid] }, () => c.sealEnvelope(request));
            assert.equal(sealed, v.compact, v.name);
            const read = readEnvelope(sealed);
            assert.ok(read.ok, v.name);
            assert.equal(read.header.sid, await c.credentialDigest(v.bearer));
            assert.deepEqual([read.header.ws, read.header.sp, read.header.op, read.header.iat, read.header.exp], [m.ws, m.sp, m.op, v.iat, v.iat + v.ttlSeconds]);
            assert.deepEqual(read.header.rpk, m.rpk);
            assert.deepEqual(Object.fromEntries(CONVERSATION_MEMBERS.flatMap((member) => (read.header[member] === undefined ? [] : [[member, read.header[member]]]))), conversation, v.name);
        }
        // What the core reads of a payload's length is its class: two ingests of one header's shape, of 100 and 128 bytes, one length; 129 bytes, the next class.
        const lengths = vectors.envelopes.filter((v) => (v.members as { op: string }).op === 'ingest').map((v) => [Buffer.byteLength(v.payload, 'utf8'), v.compact.length]);
        assert.deepEqual(lengths, [[100, 1018], [128, 1018], [129, 1189]]);
    },
    envelopeProofs: async (c) => {
        for (const v of vectors.envelopeProofs) {
            const key = await keyOf(v.key);
            const made = await c.envelopeProof(key, v.envelope, { origin: v.origin, target: v.target, ...(v.endUser === undefined ? {} : { endUser: v.endUser }) });
            assert.equal(made.split('.')[0], v.protected, v.name);
            for (const proof of [made, v.compact]) {
                const read = readEnvelopeProof(proof);
                assert.ok(read.ok, v.name);
                assert.ok(htuNames(read.header.htu, [v.origin], v.target), v.name);
                assert.equal(read.header.kid, key.thumbprint);
                assert.equal(read.header.eu === undefined, v.endUser === undefined, v.name);
                assert.ok(envelopeProofVerifies(read, v.envelope, publicOf(vectors.keys[v.key] as VectorKey)), v.name);
                assert.ok(!envelopeProofVerifies(read, `${v.envelope}A`, publicOf(vectors.keys[v.key] as VectorKey)), `${v.name}: another envelope`);
            }
        }
    },
    keyProofs: async (c) => {
        assert.ok(vectors.keyProofs.length >= 3, 'the group is not empty: an issue, a rotation, a dry run');
        assert.ok(vectors.keyProofs.some((v) => v.target.endsWith('?dryRun=true')), 'a dry run among them');
        for (const v of vectors.keyProofs) {
            const key = await keyOf(v.key);
            const made = await c.keyProof(key, { method: v.method, origin: v.origin, target: v.target, iat: v.iat, bearer: v.bearer });
            assert.deepEqual(twoSegments(made), [v.protected, v.payload], v.name);
            assert.deepEqual(twoSegments(await c.keyProof(key, { origin: v.origin, target: v.target, iat: v.iat, bearer: v.bearer })), [v.protected, v.payload], `${v.name}: POST unless given`);
            assert.deepEqual(JSON.parse(new TextDecoder().decode(fromBase64url(v.protected) as Uint8Array)), { alg: 'ES256', typ: KEY_PROOF_TYP }, `${v.name}: no key in its header`);
            const other = vectors.keys[v.key === 'next' ? 'client' : 'next'] as VectorKey;
            const binding = { method: v.method, target: v.target, bearer: v.bearer, clientKey: publicOf(vectors.keys[v.key] as VectorKey) };
            for (const [proof, whose] of [[made, 'the client\'s'], [v.compact, 'the file\'s']] as const) {
                assert.ok(clientKeyProofHolds(proof, binding, [v.origin], at(v.iat)), `${v.name}: ${whose}`);
                // Another request, another session or another key: the proof names its own alone.
                const target = v.target.endsWith('?dryRun=true') ? v.target.slice(0, -'?dryRun=true'.length) : `${v.target}?dryRun=true`;
                assert.ok(!clientKeyProofHolds(proof, { ...binding, target }, [v.origin], at(v.iat)), `${v.name}: ${whose}, at ${target}`);
                assert.ok(!clientKeyProofHolds(proof, { ...binding, bearer: `${v.bearer}x` }, [v.origin], at(v.iat)), `${v.name}: ${whose}, another bearer`);
                assert.ok(!clientKeyProofHolds(proof, { ...binding, clientKey: publicOf(other) }, [v.origin], at(v.iat)), `${v.name}: ${whose}, another key`);
            }
        }
    },
    replyKeys: async (c) => {
        assert.ok(vectors.replyKeys.length >= 2, 'the group is not empty');
        for (const v of vectors.replyKeys) {
            // Its pair drawn as the file's: its public JWK of the one grammar and its thumbprint, its private half held for ECDH alone.
            const key = await drawn({ pairs: [vectors.keys[v.draw] as VectorKey] }, () => c.generateReplyKey());
            assert.deepEqual([key.publicJwk, key.thumbprint], [v.jwk, v.thumbprint], v.name);
            assert.deepEqual([key.privateKey.extractable, [...key.privateKey.usages]], [false, ['deriveBits']], v.name);
            // Its use: the reply the core sealed for it opens with it.
            const opened = await openReply(v.body, { replyKey: key, operationId: v.operationId, proof: v.proof });
            assert.ok(opened.ok && new TextDecoder().decode(opened.plaintext) === v.plaintext, v.name);
        }
    },
    replies: async (c) => {
        const { honest, refused } = vectors.replies;
        assert.ok(honest.length >= 2 && honest.some((v) => v.operationId === 'createEdgeToken'), 'the group is not empty, an edge token among it');
        const ephemeral = createPrivateKey({ key: { ...(vectors.keys.replyEphemeral as VectorKey) }, format: 'jwk' });
        for (const v of honest) {
            assert.equal(Buffer.from(await concatKdf(Buffer.from(v.shared, 'hex'))).toString('hex'), v.contentKey, v.name);
            const written = encryptReplyWith({ replyKey: publicOf(vectors.keys[v.replyKey] as VectorKey), operationId: v.operationId, proof: v.proof, plaintext: v.plaintext },
                { ephemeral, iv: fromBase64url(v.iv) as Uint8Array });
            assert.equal(written, v.compact, v.name);
            assert.equal(written.split('.')[0], v.protected, v.name);
            assert.equal(JSON.stringify({ reply: written }), v.body, v.name);
            const opened = await c.openReply(v.body, { replyKey: await importAgreementKey(vectors.keys[v.replyKey] as VectorKey), operationId: v.operationId, proof: v.proof });
            assert.ok(opened.ok, v.name);
            assert.equal(new TextDecoder().decode(opened.plaintext), v.plaintext, v.name);
        }
        // The refusals in the client's order: each case refused with the code of its check, every code among them.
        for (const code of REPLY_REFUSALS) assert.ok(refused.some((v) => v.code === code), `a case of ${code}`);
        const order = refused.map((v) => REPLY_REFUSALS.indexOf(v.code as typeof REPLY_REFUSALS[number]));
        assert.ok(order.every((place, i) => place >= 0 && (i === 0 || place >= (order[i - 1] as number))), 'the cases in the order of the checks');
        const got: Array<[string, string]> = [];
        for (const v of refused) {
            const opened = await c.openReply(v.body, { replyKey: await importAgreementKey(vectors.keys[v.replyKey] as VectorKey), operationId: v.operationId, proof: v.proof });
            got.push([v.name, opened.ok ? 'opened' : opened.code]);
        }
        assert.deepEqual(got, refused.map((v) => [v.name, v.code]));
    },
    pkcs8: async (c) => {
        const { loaded, refused } = vectors.pkcs8;
        assert.ok(loaded.length >= 2 && loaded.some((v) => v.text.includes('-----BEGIN PRIVATE KEY-----')), 'the group is not empty, a PEM block among it');
        assert.ok(loaded.some((v) => v.exported === true) && refused.length > 0, 'an export, and refusals');
        for (const v of loaded) {
            const key = await c.importClientKeyPkcs8(v.text);
            assert.equal(key.thumbprint, v.thumbprint, v.name);
            assert.deepEqual(key.publicJwk, publicOf(vectors.keys[v.key] as VectorKey), v.name);
            assert.equal(key.privateKey.extractable, false, v.name);
            const fromJwk = await c.importClientKey(vectors.keys[v.key] as VectorKey);
            assert.deepEqual([fromJwk.thumbprint, fromJwk.publicJwk, fromJwk.privateKey.extractable], [v.thumbprint, key.publicJwk, false], `${v.name}: its JWK, the same key`);
            const proof = await keyProof(key, { origin: 'https://api.example.test', target: '/v1/projects/p_demo/keys', iat: 1_800_000_000, bearer: 'gbs_x' });
            assert.ok(clientKeyProofHolds(proof, { method: 'POST', target: '/v1/projects/p_demo/keys', bearer: 'gbs_x', clientKey: key.publicJwk }, ['https://api.example.test'], at(1_800_000_000)), v.name);
            if (v.exported === true) {
                const { kty, crv, x, y, d } = vectors.keys[v.key] as VectorKey;
                const extractable = await globalThis.crypto.subtle.importKey('jwk', { kty, crv, x, y, d }, { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
                assert.equal(await c.exportClientKey({ privateKey: extractable, publicJwk: key.publicJwk, thumbprint: key.thumbprint }), v.text, `${v.name}: exported`);
            }
        }
        for (const v of refused) await assert.rejects(c.importClientKeyPkcs8(v.text), TypeError, v.name);
        // A key generated extractable, its pair drawn as the file's client key: it goes out as the file writes it and comes back the same key.
        const exported = loaded.find((v) => v.exported === true && v.key === 'client');
        assert.ok(exported !== undefined, 'the client key\'s export among them');
        const generated = await drawn({ pairs: [vectors.keys.client as VectorKey] }, () => c.generateClientKey({ extractable: true }));
        assert.deepEqual([generated.thumbprint, await c.exportClientKey(generated)], [exported.thumbprint, exported.text]);
        assert.equal((await c.importClientKeyPkcs8(exported.text)).thumbprint, generated.thumbprint);
    },
};

test('base64url, the client\'s without Buffer: each length of the last group and every character, as the file and the anchor write it; one spelling of its bytes, every other text refused', () => PROOFS.base64url!(entry));

test('the thumbprints, RFC 9449\'s among them: the client\'s on WebCrypto, the server\'s on node:crypto', () => PROOFS.thumbprints!(entry));

test('the commitments: the bytes hashed, the nonce, on both sides; a nonce is a commitment by its prefix and its 32 bytes; a salt drawn as the file\'s is its salt', () => PROOFS.commitments!(entry));

test('an origin is canonical or refused, on the client as on the server, each form the vectors list', () => PROOFS.origins!(entry));

test('a key not a lowercase UUIDv4 is refused at the sealing, the header\'s quoted spelling among them, never reaching `idk`, where every reader would refuse it', async () => {
    const key = await generateReplyKey();
    const sealing = (idempotencyKey: string) => sealEnvelope({
        ingressKey: { kid: 'A'.repeat(43), jwk: key.publicJwk }, workspace: vectors.ids.project.minted[0]!, spaces: [vectors.ids.space.minted[0]!], bearer: 'gbs_x', operation: 'ingest',
        consent: { mode: 'masked' }, iat: 1, idempotencyKey, payload: '{}',
    });
    const uuid = '0123abcd-89ab-4cde-8f01-23456789abcd';
    for (const invalid of [`"${uuid}"`, 'short', '0123456789abcdef', uuid.toUpperCase(), uuid.replace('-4cde-', '-1cde-')]) await assert.rejects(sealing(invalid), /an idempotency key/, invalid);
    assert.equal(typeof await sealing(uuid), 'string', 'the control');
});

// @lesson -- red with a sealer that copies its project and its Spaces as given: a name a client wrote stood in an envelope's `ws` or
// `sp`, and reached the core's reader before any refusal.
test('@lesson a project\'s id or a Space\'s of another form than the server mints is refused at the sealing, a TypeError before any byte is sealed, each form of the vectors\'; the minted forms sealed, the control', () => PROOFS.ids!(entry));

test('@lesson the header\'s consent is its mode alone, and a conversation the operations of a conversation\'s alone: a model beside the mode, another member or mode, a conversation on a search refused, a TypeError naming the argument and its form, never the value', async () => {
    const key = await generateReplyKey();
    const request: EnvelopeRequest = {
        ingressKey: { kid: 'A'.repeat(43), jwk: key.publicJwk }, workspace: vectors.ids.project.minted[0]!, spaces: [vectors.ids.space.minted[0]!], bearer: 'gbs_x', operation: 'search',
        consent: { mode: 'masked' }, iat: 1, payload: '{}',
    };
    for (const consent of [{ mode: 'clear', model: 'tessa-coppervale' }, { mode: 'masked', note: 'x' }, { mode: 'open' }, {}, 'clear', null]) {
        await assert.rejects(sealEnvelope({ ...request, consent: consent as unknown as EnvelopeRequest['consent'] }),
            (e: unknown) => e instanceof TypeError && /^consent: \{ mode: masked \} or \{ mode: clear \}, and no other member$/.test(e.message) && !e.message.includes('coppervale'), JSON.stringify(consent));
    }
    const turn = { conv: `conv_${'c'.repeat(24)}`, csp: request.spaces[0]!, msg: `0${'c'.repeat(31)}`, want: 'answer' } as const;
    await assert.rejects(sealEnvelope({ ...request, conversation: turn }), (e: unknown) => e instanceof TypeError && /^conversation: a conversation's operations alone/.test(e.message));
    const headerOf = (compact: string) => JSON.parse(Buffer.from(compact.split('.')[0]!, 'base64url').toString('utf8')) as Record<string, unknown>;
    assert.deepEqual(headerOf(await sealEnvelope({ ...request, consent: { mode: 'clear' } })).consent, { mode: 'clear' }, 'the control');
    assert.equal(headerOf(await sealEnvelope({ ...request, operation: 'chat', conversation: turn })).conv, turn.conv, 'the control: a chat');
});

// @lesson -- red with a sealer that copies a conversation's members whole, or holds the request's project and Spaces before it writes the
// header: a conversation's `ws` or `sp`, or a request read otherwise the second time, sealed a name where the header holds an id.
test('@lesson the header\'s project and Spaces are the forms the server mints whatever wrote them: a conversation naming ws, sp or a member it does not declare refused, a TypeError naming it; a request read otherwise a second time refused or sealed with the minted ids alone; a turn\'s members each of its form, sealed, the control', async () => {
    const key = await generateReplyKey();
    const [project, space] = [vectors.ids.project.minted[0]!, vectors.ids.space.minted[0]!];
    const name = 'TEST_client_name';
    const turn = { conv: `conv_${'c'.repeat(24)}`, csp: space, msg: `0${'c'.repeat(31)}`, want: 'answer' } as const;
    const request: EnvelopeRequest = {
        ingressKey: { kid: 'A'.repeat(43), jwk: key.publicJwk }, workspace: project, spaces: [space], bearer: 'gbs_x', operation: 'chat', consent: { mode: 'masked' }, iat: 1, payload: '{}',
        conversation: turn,
    };
    const headerOf = (compact: string) => JSON.parse(Buffer.from(compact.split('.')[0]!, 'base64url').toString('utf8')) as Record<string, unknown>;
    for (const conversation of [{ ws: name }, { sp: [name] }, { ...turn, ws: name }, { ...turn, idk: name }]) {
        await assert.rejects(sealEnvelope({ ...request, conversation: conversation as unknown as EnvelopeRequest['conversation'] }),
            (e: unknown) => e instanceof TypeError && /^conversation: chat names conv, csp, msg, want, pub, zone alone$/.test(e.message), JSON.stringify(conversation));
    }
    // Each of a turn's members of its form, or nothing is sealed: a TypeError naming the member, never its value.
    for (const [member, value] of [['conv', name], ['csp', name], ['msg', `8${'c'.repeat(31)}`], ['want', name], ['msg', undefined], ['pub', `0${'c'.repeat(31)}`], ['pub', name],
        ['zone', 841], ['zone', -721], ['zone', 540.5], ['zone', '540']] as const) {
        await assert.rejects(sealEnvelope({ ...request, conversation: { ...turn, [member]: value } as unknown as EnvelopeRequest['conversation'] }),
            (e: unknown) => e instanceof TypeError && e.message === `conversation.${member}: missing, or not of its form`, `${member}`);
    }
    // A request whose project or Spaces read one way and then another: the header is held as it is written, whichever way it read.
    for (const [member, first, second] of [['workspace', project, name], ['workspace', name, project], ['spaces', [space], [name]], ['spaces', [name], [space]]] as const) {
        let reads = 0;
        const shifting = Object.defineProperty({ ...request }, member, { get: () => (reads++ === 0 ? first : second), enumerable: true }) as EnvelopeRequest;
        try {
            const header = headerOf(await sealEnvelope(shifting));
            assert.deepEqual([header.ws, header.sp], [project, [space]], `${member}: sealed with the minted ids alone`);
        } catch (error) {
            assert.ok(error instanceof TypeError && /^(?:workspace|spaces\[0\]): a (?:project|Space)'s id/.test(error.message), `${member}: ${String(error)}`);
        }
    }
    const header = headerOf(await sealEnvelope({ ...request, conversation: turn }));
    assert.deepEqual([header.ws, header.sp, header.conv, header.csp, header.msg, header.want, header.pub], [project, [space], turn.conv, space, turn.msg, 'answer', undefined], 'the control');
    const gesture = headerOf(await sealEnvelope({ ...request, conversation: { ...turn, pub: `8${'c'.repeat(31)}` } }));
    assert.equal(gesture.pub, `8${'c'.repeat(31)}`, 'a turn\'s gesture sealed in its header');
    const zoned = await Promise.all([-720, 0, 840].map(async (zone) => headerOf(await sealEnvelope({ ...request, conversation: { ...turn, zone } })).zone));
    assert.deepEqual(zoned, [-720, 0, 840], 'a turn\'s zone sealed in its header, at its bounds and UTC\'s');
    await assert.rejects(sealEnvelope({ ...request, operation: 'history', conversation: { conv: turn.conv, csp: space, pub: `8${'c'.repeat(31)}` } }),
        (e: unknown) => e instanceof TypeError && /^conversation: history names conv, csp, lim, cur alone$/.test(e.message), 'a history carries no gesture');
    const page = headerOf(await sealEnvelope({ ...request, operation: 'history', conversation: { conv: turn.conv, csp: space, lim: 2, cur: '4' } }));
    assert.deepEqual([page.conv, page.csp, page.lim, page.cur, page.msg, page.want], [turn.conv, space, 2, '4', undefined, undefined], 'a history\'s page sealed in its header');
    for (const off of [{ lim: 0 }, { lim: 101 }, { lim: 1.5 }, { cur: '0' }, { cur: '2147483648' }, { cur: 4 }]) {
        await assert.rejects(sealEnvelope({ ...request, operation: 'history', conversation: { conv: turn.conv, csp: space, ...off } as never }),
            (e: unknown) => e instanceof TypeError && /^conversation\.(?:lim|cur): missing, or not of its form$/.test(e.message), `a page's ${JSON.stringify(off)} refused`);
    }
});

test('the exchange\'s proofs: two segments byte for byte, the file\'s signature and the client\'s each hold at the server', () => PROOFS.exchangeProofs!(entry));

test('a request\'s proofs: two segments byte for byte, its hh the digest of the headers of the effect it carries, the file\'s signature and the client\'s each verified at the server, with the key\'s thumbprint', () => PROOFS.requestProofs!(entry));

test('an empty body is no body: a proof with none holds no bh, on the client as the boundary reads it', async () => {
    const c = vectors.requestProofs[0];
    assert.ok(c !== undefined);
    const key = await keyOf(c.key);
    const made = await requestProof(key, { method: c.method, origin: c.origin, target: c.target, iat: c.iat, bearer: c.bearer, body: '' });
    assert.deepEqual(twoSegments(made), [c.protected, c.payload]);
});

test('the rotation\'s two proofs: one object, byte for byte, each with its own key\'s jwk; the file\'s and the client\'s each verified at the server', () => PROOFS.rotationProofs!(entry));

test('the envelope: the Concat KDF, the padded plaintext and the bytes, byte for byte, its ephemeral key, IV and mid drawn as the file\'s; read by the server\'s reader as it was written, its sid the credential\'s digest', () => PROOFS.envelopes!(entry));

test('an envelope sealed afresh is new each time, its ephemeral key, its IV and its mid, and reads the same', async () => {
    const ingress = vectors.keys.ingress as VectorKey;
    const request: EnvelopeRequest = {
        ingressKey: { kid: ingress.thumbprint, jwk: publicOf(ingress) }, workspace: vectors.ids.project.minted[0]!, spaces: [vectors.ids.space.minted[0]!], bearer: `gbs_${'A'.repeat(43)}`,
        operation: 'ingest', consent: { mode: 'masked' },
        idempotencyKey: '00000000-0000-4000-8000-000000000003', iat: 1_800_000_000, payload: new Uint8Array([1, 2, 3]),
    };
    const [one, two] = [await sealEnvelope(request), await sealEnvelope(request)];
    const [a, b] = [readEnvelope(one), readEnvelope(two)];
    assert.ok(a.ok && b.ok);
    assert.notDeepEqual(a.header.epk, b.header.epk);
    assert.notEqual(a.header.mid, b.header.mid);
    assert.notDeepEqual(a.iv, b.iv);
    assert.deepEqual([a.header.ph, a.header.exp, a.header.idk], ['create', 1_800_000_060, '00000000-0000-4000-8000-000000000003']);
});

test('the envelope\'s proof: the protected header byte for byte, eu exactly with GB-End-User; the file\'s signature and the client\'s each verify over the envelope\'s bytes', () => PROOFS.envelopeProofs!(entry));

test('a key\'s proof at its issue: two segments byte for byte, no key in its header; the file\'s signature and the client\'s each hold at the server\'s reader, for that request alone', () => PROOFS.keyProofs!(entry));

test('a reply key, its pair drawn as the file\'s: its public JWK of the one grammar and its thumbprint, its private half held for ECDH alone, and the replies the core sealed for it opened with it', () => PROOFS.replyKeys!(entry));

test('the encrypted replies: the core\'s encryptor writes each honest one byte for byte for the file\'s ephemeral key and IV, its content key the client\'s Concat KDF, and the client opens it; each refused case refused with the code of its check, every code among them, in the order of the checks', () => PROOFS.replies!(entry));

test('a reply encrypted afresh is new each time, its ephemeral key and its IV, and opens; the reply key the core reads is a P-256 key of one spelling, never the client\'s', async () => {
    const replyKey = await generateReplyKey();
    const request = { replyKey: replyKey.publicJwk, operationId: 'createEdgeToken', proof: 'TEST.proof.value', plaintext: '{"token":"TEST"}' };
    const [one, two] = [encryptReply(request), encryptReply(request)];
    assert.notEqual(one.split('.')[0], two.split('.')[0], 'another ephemeral key');
    assert.notEqual(one.split('.')[2], two.split('.')[2], 'another IV');
    for (const reply of [one, two]) {
        const opened = await openReply(JSON.stringify({ reply }), { replyKey, operationId: 'createEdgeToken', proof: 'TEST.proof.value' });
        assert.ok(opened.ok && new TextDecoder().decode(opened.plaintext) === '{"token":"TEST"}');
    }
    const client = await generateClientKey();
    assert.deepEqual(readReplyKey(replyKey.publicJwk, client.thumbprint), replyKey.publicJwk, 'the control: a reply key of its own');
    assert.equal(readReplyKey(client.publicJwk, client.thumbprint), null, 'the client\'s ES256 key');
    assert.equal(readReplyKey({ ...replyKey.publicJwk, use: 'enc' }, client.thumbprint), null, 'a member more');
    assert.equal(readReplyKey({ ...replyKey.publicJwk, x: `${replyKey.publicJwk.x}${'A'.repeat(300)}` }, client.thumbprint), null, 'past 256 bytes');
});

test('a key\'s PKCS#8, in base64 or a PEM block: loaded to its thumbprint and its point, the key its JWK loads, not extractable, signing; exported as the file writes it, a key generated on the file\'s draw among them; every other form a TypeError', () => PROOFS.pkcs8!(entry));

test('a generated key signs what the server reads, its private half out of reach unless asked; a reply key signs nothing and is not the ES256 key', async () => {
    const key = await generateClientKey();
    assert.equal(key.privateKey.extractable, false);
    assert.equal((await generateClientKey({ extractable: true })).privateKey.extractable, true);
    const reply = await generateReplyKey();
    assert.equal(reply.privateKey.extractable, false);
    assert.notEqual(reply.thumbprint, key.thumbprint);
    assert.deepEqual([...reply.privateKey.usages], ['deriveBits']);
    const verdict = verifyRequestProof(await requestProof(key, { method: 'GET', origin: 'https://api.example.test', target: '/v1/credentials/current', iat: 1_800_000_000, bearer: 'gbs_x' }),
        { method: 'GET', target: '/v1/credentials/current', bearer: 'gbs_x', body: undefined, headers: {} }, ['https://api.example.test'], at(1_800_000_000));
    assert.deepEqual(verdict, { ok: true, jwk: key.publicJwk, thumbprint: key.thumbprint });
});

test('the package stands on WebCrypto: its entry and everything it reaches name no module of Node\'s, and no package; the anchor\'s verifier is reached from its own module, re-exported', async () => {
    const SOURCE = import.meta.dirname;
    const seen = new Set<string>();
    const walk = (file: string) => {
        if (seen.has(file)) return;
        seen.add(file);
        // Its code, its comments taken out: a comment may say what the package does without.
        const text = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
        // An import's or a re-export's statement alone: a string that writes the word "from" before a quote is no module.
        const statements = /^import\s+(?:type\s+)?[^;'"]*?\bfrom\s*['"]([^'"]+)['"]|^export\s+(?:type\s+)?(?:\*(?:\s+as\s+\w+)?|\{[^}]*\})\s*from\s*['"]([^'"]+)['"]|^import\s*['"]([^'"]+)['"]/gm;
        for (const [, named, reexported, bare] of text.matchAll(statements)) {
            const specifier = named ?? reexported ?? bare;
            assert.ok(specifier !== undefined && specifier.startsWith('.'), `${file} reaches ${String(specifier)}`);
            walk(join(file, '..', specifier));
        }
        assert.doesNotMatch(text, /\bBuffer\b|\bprocess\b|node:/, `${file} holds what a browser does not have`);
    };
    walk(join(SOURCE, 'index.ts'));
    assert.ok(seen.size >= 7, [...seen].join(', '));
    const anchorEntry = readFileSync(join(SOURCE, 'anchor.ts'), 'utf8');
    assert.match(anchorEntry, /from '\.\.\/\.\.\/anchor\/src\/index\.ts'/);
    assert.ok(!seen.has(join(SOURCE, 'anchor.ts')), 'the anchor, on node:crypto, is outside the entry');
});

// ------------------------------------------------------------------ gbreply/1, the masker's rendering beside a reply

type Slot = { readonly tag: string; readonly value?: string; readonly reason?: string; readonly result?: unknown; readonly handle?: { readonly kind: string | null; readonly of: number } };
type Section = { readonly place: string; readonly index: number; readonly slots: readonly Slot[]; readonly released?: unknown; readonly part?: unknown; readonly pair?: unknown };
type Rendered = {
    readonly signers: Record<string, { readonly kid: string; readonly jwk: PublicKeyJwk }>;
    readonly honest: ReadonlyArray<{
        name: string; operationId: string; proof: string; replyKey: string; signer: string; plaintext: string; reply: string; frame: string; sections: readonly Section[]; iv: string;
        shared: string; contentKey: string; head: string; piece: string; body: string; rendered: unknown;
    }>;
    readonly refused: ReadonlyArray<{ name: string; check: string; code: string; body: string; base: string; replyKey: string; operationId: string; proof: string }>;
    readonly frames: {
        readonly caps: Record<string, number>; readonly widths: ReadonlyArray<{ kind: string | null; of: number; width: number }>;
        readonly read: ReadonlyArray<{ name: string; hex: string; sections: readonly Section[] }>; readonly refused: ReadonlyArray<{ name: string; hex: string }>;
    };
    readonly renders: ReadonlyArray<{ name: string; text: string; received: readonly unknown[]; values: readonly unknown[] }>;
    readonly shown: ReadonlyArray<{ name: string; text: string; values: readonly TagValue[]; shown: string }>;
    readonly members: ReadonlyArray<{ name: string; operationId: string; result: unknown; holds: boolean }>;
};
const rendering = (vectors as unknown as { readonly rendered: Rendered }).rendered;
/** The reply-signing keys a client resolves by kid, the file's, or none: what the anchor's directory hands the opener. */
const signingKey = async (kid: string) => Object.values(rendering.signers).find((s) => s.kid === kid)?.jwk ?? null;
/** A section as packages/seal/src/frame.ts holds it: each slot's code its reason, or its value's where it gives none; a pair's record as it is. */
const frameSection = (s: Section): FrameSection => ({
    place: s.place as FrameSection['place'], index: s.index,
    slots: s.slots.map((slot) => ({ tag: slot.tag, code: (slot.reason ?? 'value') as FrameSection['slots'][number]['code'],
        ...(slot.value === undefined ? {} : { value: slot.value }), ...(slot.result === undefined ? {} : { result: slot.result as FrameSection['slots'][number]['result'] & object }),
        ...(slot.handle === undefined ? {} : { handle: slot.handle as FrameSection['slots'][number]['handle'] & object }) })),
    ...(s.released === undefined ? {} : { released: s.released as FrameSection['released'] & object }),
    ...(s.part === undefined ? {} : { part: s.part as FrameSection['part'] & object }),
    ...(s.pair === undefined ? {} : { pair: s.pair as FrameSection['pair'] & object }),
});
/** The checks of a rendering, in the client's order, the code each refuses with. */
const RENDERED_CHECKS = ['form', 'algorithms', 'request', 'result', 'key', 'signature', 'piece', 'frame', 'masked', 'presentation', 'places'];

Object.assign(PROOFS, {
    'rendered.signers': async (c: Client) => {
        // A rendering opens under the key of its signer's kid alone: under every other signer's, whatever kid it is asked for, refused.
        for (const v of rendering.honest) {
            const replyKey = await importAgreementKey(vectors.keys[v.replyKey] as VectorKey);
            const own = await c.openReply(v.body, { replyKey, operationId: v.operationId, proof: v.proof, rendering: { signingKey } });
            assert.ok(own.ok, v.name);
            for (const [name, signer] of Object.entries(rendering.signers).filter(([, signer]) => signer.kid !== (vectors.keys[v.signer] as VectorKey).thumbprint)) {
                const other = await c.openReply(v.body, { replyKey, operationId: v.operationId, proof: v.proof, rendering: { signingKey: async () => signer.jwk } });
                assert.deepEqual(other.ok ? 'opened' : other.code, 'reply_signing_key_unknown', `${v.name}: under ${name}'s key`);
            }
        }
    },
    'rendered.frames': async (c: Client) => {
        // The frame's caps and widths, the formats'; each frame read is the one its honest rendering opens to; each refused one read as none.
        assert.deepEqual(rendering.frames.caps, FAMILY_CAPS, 'the file\'s caps are the formats\'');
        for (const w of rendering.frames.widths) assert.equal(handleWidth({ kind: w.kind as 'number', of: w.of }), w.width, `${String(w.kind)} of ${w.of}`);
        for (const v of rendering.frames.read) {
            const honest = rendering.honest.find((h) => h.frame === v.hex);
            assert.ok(honest !== undefined, `${v.name}: an honest rendering's frame`);
            const opened = await c.openReply(honest.body, { replyKey: await importAgreementKey(vectors.keys[honest.replyKey] as VectorKey), operationId: honest.operationId, proof: honest.proof, rendering: { signingKey } });
            assert.ok(opened.ok, v.name);
            assert.deepEqual(opened.frame, v.sections.map(frameSection), v.name);
            assert.deepEqual(decodeFrame(Buffer.from(v.hex, 'hex')), v.sections.map(frameSection), `${v.name}: alone`);
        }
        for (const v of rendering.frames.refused) assert.equal(decodeFrame(Buffer.from(v.hex, 'hex')), null, v.name);
    },
    'rendered.honest': async (c: Client) => {
        assert.ok(rendering.honest.length >= 3 && rendering.honest.some((v) => v.operationId === 'toolPrivate'), 'a search\'s rows, an answer and a plan');
        const ephemeral = createPrivateKey({ key: { ...(vectors.keys.renderEphemeral as VectorKey) }, format: 'jwk' });
        for (const v of rendering.honest) {
            const frame = encodeFrame(v.sections.map(frameSection));
            assert.equal(Buffer.from(frame).toString('hex'), v.frame, `${v.name}: the frame`);
            assert.deepEqual(decodeFrame(frame), v.sections.map(frameSection), `${v.name}: read back`);
            assert.equal(frame.length, frameBytes(v.sections.map(frameSection)), `${v.name}: its length, its tags' and handles' alone`);
            assert.equal(Buffer.from(await concatKdf(Buffer.from(v.shared, 'hex'))).toString('hex'), v.contentKey, v.name);
            const signer = vectors.keys[v.signer] as VectorKey;
            const made = sealRenderedWith({ replyKey: publicOf(vectors.keys[v.replyKey] as VectorKey), operationId: v.operationId, proof: v.proof, result: v.plaintext, frame },
                { kid: signer.thumbprint, sign: (bytes) => sign('sha256', bytes, { key: createPrivateKey({ key: { ...signer }, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }) },
                { ephemeral, iv: fromBase64url(v.iv) as Uint8Array });
            assert.deepEqual(twoSegments(made.head), twoSegments(v.head), `${v.name}: the head's two segments`);
            assert.equal(made.piece, v.piece, `${v.name}: the piece`);
            for (const head of [made.head, v.head]) {
                const [p, q, signature] = head.split('.') as [string, string, string];
                assert.ok(verify('sha256', Buffer.from(`${p}.${q}`, 'ascii'), { key: createPublicKey({ key: publicOf(signer), format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url')), v.name);
            }
            assert.equal(JSON.stringify({ reply: v.reply, rendered: { head: v.head, piece: v.piece } }), v.body, v.name);
            const opened = await c.openReply(v.body, { replyKey: await importAgreementKey(vectors.keys[v.replyKey] as VectorKey), operationId: v.operationId, proof: v.proof, rendering: { signingKey } });
            assert.ok(opened.ok, `${v.name}: ${opened.ok ? '' : opened.code}`);
            assert.equal(new TextDecoder().decode(opened.plaintext), v.plaintext, v.name);
            assert.deepEqual(opened.frame, v.sections.map(frameSection), v.name);
            assert.deepEqual(c.rendered(v.operationId, JSON.parse(v.plaintext), opened.frame), { ok: true, result: v.rendered }, `${v.name}: the values beside the tags`);
        }
    },
    'rendered.refused': async (c: Client) => {
        const { refused } = rendering;
        for (const check of RENDERED_CHECKS) assert.ok(refused.some((v) => v.check === check), `a case of ${check}`);
        for (const code of RENDERED_REFUSALS) assert.ok(refused.some((v) => v.code === code), `a case of ${code}`);
        const order = refused.map((v) => RENDERED_CHECKS.indexOf(v.check));
        assert.ok(order.every((place, i) => place >= 0 && (i === 0 || place >= (order[i - 1] as number))), 'the cases in the order of the checks');
        const got: Array<[string, string]> = [];
        for (const v of refused) {
            const opened = await c.openReply(v.body, { replyKey: await importAgreementKey(vectors.keys[v.replyKey] as VectorKey), operationId: v.operationId, proof: v.proof, rendering: { signingKey } });
            if (!opened.ok) {
                got.push([v.name, opened.code]);
                continue;
            }
            const read = c.rendered(v.operationId, JSON.parse(new TextDecoder().decode(opened.plaintext)), opened.frame);
            got.push([v.name, read.ok ? 'rendered' : read.code]);
        }
        assert.deepEqual(got, refused.map((v) => [v.name, v.code]));
    },
    'rendered.renders': async (c: Client) => {
        for (const v of rendering.renders) {
            assert.deepEqual(c.tagsIn(v.text), v.values.map((value) => (value as TagValue).tag), `${v.name}: its tags and handles, each once in its order`);
            assert.deepEqual(c.render(v.text, v.received), v.values, v.name);
        }
    },
    'rendered.shown': async (c: Client) => {
        assert.ok(rendering.shown.length > 0, 'the group is not empty');
        for (const v of rendering.shown) assert.equal(c.shownText(v.text, v.values), v.shown, v.name);
    },
    'rendered.members': async (c: Client) => {
        assert.ok(rendering.members.some((v) => v.holds) && rendering.members.some((v) => !v.holds), 'cases of both');
        for (const v of rendering.members) {
            assert.equal(holdsRendered(v.result), v.holds, v.name);
            assert.deepEqual(c.rendered(v.operationId, v.result, null), v.holds ? { ok: false, code: 'reply_malformed' } : { ok: true, result: v.result }, v.name);
        }
    },
} satisfies Record<string, Proof<Client>>);

test('the reply-signing keys: a rendering opens under its signer\'s key alone, refused under the other\'s whatever kid it is asked for', () => PROOFS['rendered.signers']!(entry));

test('the frames: the caps and the widths, the formats\'; each read as its honest rendering opens to it and alone, each refused one read as none', () => PROOFS['rendered.frames']!(entry));

test('the renderings: the masker\'s sealer writes each honest one byte for byte but its signature, which verifies; its frame is the layout of its sections; the client opens it and puts the values beside its tags', () => PROOFS['rendered.honest']!(entry));

test('the refusals of a rendering, in the client\'s order: each case refused with the code of its check, every check among them, in their order', () => PROOFS['rendered.refused']!(entry));

test('a client that does not expect a rendering refuses a body that carries one, reply_malformed: an operation no rendering answers', async () => {
    const v = rendering.honest[0] as Rendered['honest'][number];
    const opened = await openReply(v.body, { replyKey: await importAgreementKey(vectors.keys[v.replyKey] as VectorKey), operationId: v.operationId, proof: v.proof });
    assert.deepEqual(opened, { ok: false, code: 'reply_malformed' });
});

test('a text of the client\'s own: its tags and handles each once in their order; render puts beside each the first value the results received carry, else the first reason, else not_held', () => PROOFS['rendered.renders']!(entry));

// @lesson -- red with a value put in its tag's place by a pattern's replacement, or the words of not_held beside a tag of any reason
// (rendering.ts, shownText): a value holding `$&` or `$'` showed text the value does not hold, a value past its cap read as not available.
test('@lesson what a person reads, the file\'s texts as both clients write them: each value in its tag\'s place, a tag not_held beside the words that say so, every other tag as it stands', () => PROOFS['rendered.shown']!(entry));

// @lesson -- red with the reply-signing key imported by its coordinates alone, or taken whatever its kid (reply.ts, openReply): a JWK holding
// alg, use, kid or a private part beside them, or another kid's key, opened a rendering; each is no key, as the Python reader reads it.
test('@lesson a reply-signing key beside members of its own, or another kid\'s, is no key: reply_signing_key_unknown, whatever the member', async () => {
    const c = rendering.honest[0] as Rendered['honest'][number];
    const other = await openReply(c.body, { replyKey: await importAgreementKey(vectors.keys[c.replyKey] as VectorKey), operationId: c.operationId, proof: c.proof,
        rendering: { signingKey: async () => rendering.signers.otherSign!.jwk } });
    assert.deepEqual(other.ok ? 'opened' : other.code, 'reply_signing_key_unknown', 'another kid\'s key');
    for (const member of [{ alg: 'ES256' }, { use: 'sig' }, { kid: 'TEST' }, { d: toBase64url(new Uint8Array(32)) }]) {
        const opened = await openReply(c.body, { replyKey: await importAgreementKey(vectors.keys[c.replyKey] as VectorKey), operationId: c.operationId, proof: c.proof,
            rendering: { signingKey: async (kid: string) => { const key = await signingKey(kid); return key === null ? null : { ...key, ...member } as never; } } });
        assert.deepEqual(opened.ok ? 'opened' : opened.code, 'reply_signing_key_unknown', JSON.stringify(member));
    }
});

// @lesson -- red with a brief's strings read by recursion (rendering.ts, stringsOf): a row's brief nested past the stack's depth throws out
// of the reader a RangeError, no refusal of the format's.
test('@lesson a row\'s brief nested 20,000 deep: its places read, its tag once, no depth running out', () => {
    const person = '[PERSON_1a2b3c4d5e6f7081]';
    let brief: unknown = [`TEST: ${person} signed`, { last: person }];
    for (let at = 0; at < 20_000; at += 1) brief = { summary: 'TEST', more: brief };
    const places = placesOf('search', { data: [{ text: 'TEST', brief }], partial: false });
    assert.deepEqual(places.map((p) => [p.place, p.index, p.tags]), [['text', 0, []], ['brief', 0, [person]]]);
});

// @lesson -- red with a vector nested past what a client reads of the core's (testing/renderedVectors.ts): the file's honest renderings,
// which every reader opens, are each a masked result a client takes, ANSWER_MOST_DEPTH lists and objects deep at the most.
test('@lesson every honest rendering\'s masked result nests within ANSWER_MOST_DEPTH, as a client reads one', () => {
    for (const c of rendering.honest) assert.ok(nesting(JSON.parse(c.plaintext), ANSWER_MOST_DEPTH) <= ANSWER_MOST_DEPTH, c.name);
});

// @lesson -- red with a plan's data spread whatever it is (rendering.ts, rendered): a list or a text beside a frame of no section gave
// its items as members, where the Python reader gives none.
test('@lesson a plan rendered whose data is no object, beside a frame of no section: the values alone, as the Python reader gives them', () => {
    const told = { requested: 'app_encrypted.v1', effective: 'app_encrypted.v1' };
    for (const data of [['TEST one'], 'TEST', 3, null]) {
        assert.deepEqual(rendered('toolPrivate', { data, presentation: told }, []), { ok: true, result: { data: { values: [] }, presentation: told } }, JSON.stringify(data));
    }
});

// @lesson -- red with a list's places made before its counts are held to its frame (rendering.ts, rendered, listSections): an identity
// counting 2^53 - 1 forms beside a frame of one section had a place made for each, and the reader ran out of its process's memory.
test('@lesson a list whose identity counts 2^53 - 1 forms, beside a frame of one section: reply_not_for_result before a place is made, in a process of 64 MiB of its own', () => {
    const id = '0a1b2c3d4e5f6071';
    const page = {
        generation: 1, data: [{ identity: id, type: 'PERSON', tag: `[PERSON_${id}]`, root: id, members: [id], documents: 1, passages: 1, writings: 1, forms: Number.MAX_SAFE_INTEGER }],
        nextCursor: null, pairs: 0, presentation: { requested: 'app_encrypted.v1', effective: 'app_encrypted.v1' },
    };
    const frame = [{ place: 'form', index: 0, slots: [{ tag: `[PERSON_${id}]`, code: 'value', value: 'TEST' }] }];
    const reader = JSON.stringify(pathToFileURL(join(import.meta.dirname, 'rendering.ts')).href);
    const source = `import { rendered } from ${reader};\nprocess.stdout.write(JSON.stringify(rendered('listIdentities', ${JSON.stringify(page)}, ${JSON.stringify(frame)})));`;
    const run = spawnSync(process.execPath, ['--max-old-space-size=64', '--input-type=module', '--eval', source], { encoding: 'utf8', timeout: 60_000 });
    assert.deepEqual([run.status, run.stdout], [0, JSON.stringify({ ok: false, code: 'reply_not_for_result' })], run.stderr);
});

// @lesson -- red with what only a rendering gives read at the places a reply's top levels name alone (packages/seal/src/formats.ts,
// holdsRendered): a tag beside a value written by the core in a record's participant or a step's row reached the CLI and the local MCP.
test('@lesson what only a rendering gives, at every depth: each masked result of the vectors held or taken as its case says, by the one rule and by the client\'s reader; true replies holding members of those names taken', () => PROOFS['rendered.members']!(entry));

// @lesson -- red with a turn's reply read as an operation no rendering answers (rendering.ts, placesOf, holdsRendering, rendered): the
// masker's frame of a turn asked in clear refused as not for its result, and a turn in clear with no rendering, or masked holding values, taken.
test('@lesson a turn\'s reply is read as a search\'s: the file\'s turn opened with its rows\' and its answer\'s values beside their tags; in clear with no frame, of a row or of none, and masked holding values, reply_malformed', () => {
    const turn = rendering.honest.find((v) => v.operationId === 'sendMessage');
    assert.ok(turn !== undefined, 'the control: the file\'s turn');
    const result = JSON.parse(turn.plaintext) as Record<string, unknown>;
    assert.deepEqual(rendered('sendMessage', result, turn.sections.map(frameSection)), { ok: true, result: turn.rendered });
    for (const given of [result, { ...result, data: [] }]) assert.deepEqual(rendered('sendMessage', given, null), { ok: false, code: 'reply_malformed' });
    const masked = { ...result, presentation: { requested: 'masked', effective: 'masked' }, data: (result.data as object[]).map((row) => ({ ...row, values: [] })) };
    assert.deepEqual(rendered('sendMessage', masked, null), { ok: false, code: 'reply_malformed' });
});

// @lesson -- red with a row of the client format's table taken out, a group bound to a row whose functions its proof does not call, a function its
// group's proof calls that no row of that group names, or a function no proof of its row's groups calls (testing/functionsTable.ts,
// bindingFaults): a function one client lacks, or a row standing behind a group that proves another function, passed.
test('@lesson each row of the client format\'s table but the document\'s is bound to the proofs of the groups it names: each proof calls, of the table\'s functions, those of its group\'s rows alone, every function of each row and one of each group\'s at least', async () => {
    const rows = functionsTable().filter((row) => !row.vectors.some((group) => DOCUMENT_GROUPS.includes(group)));
    assert.ok(rows.length > 0, 'the control: the table read');
    assert.deepEqual(await bindingFaults(rows, PROOFS, entry), []);
});
