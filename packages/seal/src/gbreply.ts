// gbreply/1, the masker's rendering of a reply asked in clear (docs/architecture/formats/client.md, "The rendered reply, gbreply/1"), beside
// the masked reply the core encrypts (gbcrep/1). Its head, a compact JWS ES256 by the masker's reply-signing key, binds the request --
// the reply key's thumbprint, the operation, the digest of its proof --, the masked result it completes, `rd`, the SHA-256 of the
// plaintext the core encrypts beside it, and the ephemeral key of its piece; the piece is AES-256-GCM under the Concat KDF of that key's
// agreement with the reply key, its associated data the head's signing input, its plaintext the frame (frame.ts). The masker's half;
// the client's opener is packages/client/src/reply.ts. What it gives: the frame's confidentiality against all but the reply key's
// holder, and its integrity and its ties against all but the reply-signing key's holder, the core among them.

import { createCipheriv, createHash, createPublicKey, diffieHellman, generateKeyPairSync, randomBytes, type KeyObject } from 'node:crypto';
import { canonicalJson, ecPublicKey, encodeBase64url, thumbprint, type EcPublicJwk } from '../../anchor/src/index.ts';
import { concatKdf } from './concatKdf.ts';
import { RENDERED_PROFILE, RENDERED_TYP } from './formats.ts';
import { sha256Base64url } from './requestProof.ts';

/** The bytes of a piece's IV: AES-GCM's 96 bits. */
export const RENDERED_IV_BYTES = 12;

/** The reply-signing key that signs a head: its kid, and ES256 over bytes, the signature in the IEEE P1363 form (the masker's custody). */
export type ReplySigner = { readonly kid: string; sign(bytes: Uint8Array): Uint8Array };

/** What a rendering is sealed for and bound to. */
export type RenderedRequest = {
    /** The reply key the request carries, as the core read it before any statement. */
    readonly replyKey: EcPublicJwk;
    /** The operation it answers, its operationId: the payload's `op`. */
    readonly operationId: string;
    /** The value of the request's proof header as it was received: `rqh` is its digest. */
    readonly proof: string;
    /** The masked result's text, the plaintext the core encrypts beside it: `rd` is the SHA-256 of its UTF-8. */
    readonly result: string;
    /** The frame (frame.ts): the piece's plaintext. */
    readonly frame: Uint8Array;
};

/** A rendering as the body carries it: its head and its piece. */
export type Rendered = { readonly head: string; readonly piece: string };

/** What only a suite fixes, to hold the bytes to a vector: the ephemeral private key and the IV, both new for every rendering otherwise. */
export type RenderedFreshness = { readonly ephemeral: KeyObject; readonly iv: Uint8Array };

/** The digest a head binds of the masked result, `rd`: the SHA-256 of its text's UTF-8, in base64url. */
export const resultDigest = (result: string): string => createHash('sha256').update(result, 'utf8').digest('base64url');

/** The rendering, sealed with what `freshness` fixes and signed by `signer`: the suites' door to the bytes; the masker's is sealRendered. */
export function sealRenderedWith(request: RenderedRequest, signer: ReplySigner, freshness: RenderedFreshness): Rendered {
    const recipient = ecPublicKey(request.replyKey);
    if (recipient === null) throw new TypeError('a rendering is sealed for a P-256 key alone');
    if (request.operationId === '' || request.proof === '') throw new TypeError('a rendering names the operation it answers and the proof of its request');
    if (freshness.iv.byteLength !== RENDERED_IV_BYTES) throw new TypeError(`a piece's IV is ${RENDERED_IV_BYTES} bytes`);
    const { kty, crv, x, y } = createPublicKey(freshness.ephemeral).export({ format: 'jwk' }) as { kty: 'EC'; crv: 'P-256'; x: string; y: string };
    const protectedSegment = encodeBase64url(Buffer.from(canonicalJson({ alg: 'ES256', kid: signer.kid, typ: RENDERED_TYP }), 'utf8'));
    const payloadSegment = encodeBase64url(Buffer.from(canonicalJson({
        epk: { crv, kty, x, y }, gbr: RENDERED_PROFILE, op: request.operationId, rd: resultDigest(request.result), rk: thumbprint(recipient.jwk),
        rqh: sha256Base64url(request.proof),
    }), 'utf8'));
    const input = Buffer.from(`${protectedSegment}.${payloadSegment}`, 'ascii');
    const signature = signer.sign(input);
    if (signature.byteLength !== 64) throw new TypeError('a head\'s signature is ES256 in the IEEE P1363 form, 64 bytes');
    const shared = diffieHellman({ privateKey: freshness.ephemeral, publicKey: recipient.key });
    const contentKey = concatKdf(shared);
    shared.fill(0);
    try {
        const cipher = createCipheriv('aes-256-gcm', contentKey, freshness.iv, { authTagLength: 16 });
        cipher.setAAD(input);
        const ciphertext = Buffer.concat([cipher.update(request.frame), cipher.final()]);
        return {
            head: `${protectedSegment}.${payloadSegment}.${encodeBase64url(signature)}`,
            piece: `${encodeBase64url(freshness.iv)}.${encodeBase64url(ciphertext)}.${encodeBase64url(cipher.getAuthTag())}`,
        };
    } finally {
        contentKey.fill(0);
    }
}

/** The rendering sealed for its reply key and signed: a new ephemeral key and a new IV for each, the key gone with the call. */
export function sealRendered(request: RenderedRequest, signer: ReplySigner): Rendered {
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    return sealRenderedWith(request, signer, { ephemeral: privateKey, iv: randomBytes(RENDERED_IV_BYTES) });
}
