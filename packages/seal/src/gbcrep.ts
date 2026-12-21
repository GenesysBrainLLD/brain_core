// gbcrep/1, the reply the core encrypts for a client (docs/architecture/formats/client.md): a compact JWE, ECDH-ES in direct agreement and
// A256GCM on P-256, its encrypted key empty, for the reply key the client put in the bytes its proof covers -- a body's `replyKey`,
// under the request proof's `bh` --, so that whoever repeats a captured request receives a reply it cannot open. The content key is
// the Concat KDF of RFC 7518, section 4.6, with `apu` and `apv` empty, over the agreement of a new ephemeral key of the core's; the
// protected header holds the profile's members and no other, and its ASCII is the AEAD's associated data, so that what binds the
// reply to its request -- the reply key's thumbprint, the operation, the digest of the request's proof -- is authenticated with the
// plaintext. The client's opener is packages/client/src/reply.ts, and its Python twin genesysbrain_client/reply.py, both held to
// packages/client/vectors.json. WHAT IT GIVES, AND WHAT IT DOES NOT: the reply's confidentiality against whoever does not hold the
// reply key's private half -- a proxy that logs a request, a dump of one --; not its integrity, which stays TLS's: the reply key and
// the proof are public, and whoever sees both can encrypt a reply of their own for them. The profile signs nothing.

import { createCipheriv, createPublicKey, diffieHellman, generateKeyPairSync, randomBytes, type KeyObject } from 'node:crypto';
import { canonicalJson, ecPublicKey, encodeBase64url, thumbprint, type EcPublicJwk } from '../../anchor/src/index.ts';
import { concatKdf } from './concatKdf.ts';
import { REPLY_KEY_MAX_BYTES, REPLY_PROFILE, REPLY_TYP } from './formats.ts';
import { sha256Base64url } from './requestProof.ts';

/** The bytes of a reply's IV: AES-GCM's 96 bits. */
export const REPLY_IV_BYTES = 12;

/**
 * The reply key a request carries, as the core reads it BEFORE ANY STATEMENT (400 reply_key_invalid): a JSON object of REPLY_KEY_MAX_BYTES at
 * most, a P-256 public key in the anchor's one grammar (ecPublicKey), never the client's own key, `clientThumbprint`'s: an import alone takes a
 * coordinate with its unused bits set, the client's key under another thumbprint, which the grammar's one spelling refuses. Null otherwise.
 */
export function readReplyKey(value: unknown, clientThumbprint: string): EcPublicJwk | null {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
    if (Buffer.byteLength(JSON.stringify(value), 'utf8') > REPLY_KEY_MAX_BYTES) return null;
    const key = ecPublicKey(value);
    if (key === null || thumbprint(key.jwk) === clientThumbprint) return null;
    return key.jwk;
}

/** What a reply is encrypted for, and bound to. */
export type ReplyRequest = {
    /** The reply key, as readReplyKey returned it. */
    readonly replyKey: EcPublicJwk;
    /** The operation it answers, its operationId: the header's `op`. */
    readonly operationId: string;
    /** The value of the request's proof header as it was received -- GB-Request-Proof's, GB-Envelope-Proof's for a search --: `rqh` is its digest. */
    readonly proof: string;
    /** The operation's answer, the text of its JSON: the plaintext. */
    readonly plaintext: string;
};

/** What only a suite fixes, to hold the bytes to a vector: the core's ephemeral private key and the IV, both new for every reply otherwise. */
export type ReplyFreshness = { readonly ephemeral: KeyObject; readonly iv: Uint8Array };

/** The reply, encrypted with what `freshness` fixes: the suites' door to the bytes; the core's is encryptReply. */
export function encryptReplyWith(request: ReplyRequest, freshness: ReplyFreshness): string {
    const recipient = ecPublicKey(request.replyKey);
    if (recipient === null) throw new TypeError('a reply is encrypted for a P-256 key alone');
    if (typeof request.operationId !== 'string' || request.operationId === '' || typeof request.proof !== 'string' || request.proof === '') {
        throw new TypeError('a reply names the operation it answers and the proof of its request');
    }
    if (freshness.iv.byteLength !== REPLY_IV_BYTES) throw new TypeError(`a reply's IV is ${REPLY_IV_BYTES} bytes`);
    const { kty, crv, x, y } = createPublicKey(freshness.ephemeral).export({ format: 'jwk' }) as { kty: 'EC'; crv: 'P-256'; x: string; y: string };
    // Its members sorted, as every protected header of ours is written: the client reads it as it came, never re-encoded.
    const protectedSegment = encodeBase64url(Buffer.from(canonicalJson({
        alg: 'ECDH-ES', cty: 'application/json', enc: 'A256GCM', epk: { crv, kty, x, y }, gbr: REPLY_PROFILE, kid: thumbprint(recipient.jwk),
        op: request.operationId, rqh: sha256Base64url(request.proof), typ: REPLY_TYP,
    }), 'utf8'));
    const shared = diffieHellman({ privateKey: freshness.ephemeral, publicKey: recipient.key });
    const contentKey = concatKdf(shared);
    shared.fill(0);
    try {
        const cipher = createCipheriv('aes-256-gcm', contentKey, freshness.iv, { authTagLength: 16 });
        cipher.setAAD(Buffer.from(protectedSegment, 'ascii'));
        const ciphertext = Buffer.concat([cipher.update(request.plaintext, 'utf8'), cipher.final()]);
        return `${protectedSegment}..${encodeBase64url(freshness.iv)}.${encodeBase64url(ciphertext)}.${encodeBase64url(cipher.getAuthTag())}`;
    } finally {
        contentKey.fill(0);
    }
}

/** The reply encrypted for its reply key: a new ephemeral key and a new IV for each, the key gone with the call. */
export function encryptReply(request: ReplyRequest): string {
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    return encryptReplyWith(request, { ephemeral: privateKey, iv: randomBytes(REPLY_IV_BYTES) });
}
