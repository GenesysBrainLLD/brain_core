// gbcrep/1 as a client opens it (docs/architecture/formats/client.md): the reply the core encrypted for the
// reply key this client minted for the request and put in the bytes the request's proof covers; and beside it, for a request asked in
// clear, the masker's rendering, gbreply/1, which the core relays and cannot open. WebCrypto alone, as the sealer; the core's encryptor
// is packages/seal/src/gbcrep.ts, the masker's sealer packages/seal/src/gbreply.ts, and the Python twin genesysbrain_client/reply.py.
//
// THE CHECKS, IN THIS ORDER, each its own code of the client's, never one of the wire's: the form, `reply_malformed`, a reply in clear
// where the profile wants it encrypted among it, so that no answer downgrades it; the algorithms, `reply_alg_unsupported`; the binding
// to this request, `reply_not_for_request`, before anything is opened; the AEAD, `reply_unauthentic`. A rendering beside it then: its
// form and algorithms, its binding to the request and to the masked result just opened (`reply_not_for_result`), the reply-signing
// key its head names (`reply_signing_key_unknown`) and its signature (`reply_signature_invalid`), its piece, its frame.

import {
    ANSWER_MOST_DEPTH, RENDERED_HEAD_MAX_BYTES, RENDERED_PAYLOAD_MEMBERS, RENDERED_PROFILE, RENDERED_PROTECTED_MEMBERS, RENDERED_TYP, REPLY_HEADER_MAX_BYTES,
    REPLY_HEADER_MEMBERS, REPLY_PROFILE, REPLY_TYP, type ReplyRefusal,
} from '../../seal/src/formats.ts';
import { decodeFrame, type FrameSection } from '../../seal/src/frame.ts';
import { canonicalJson } from '../../anchor/src/canonicalJson.ts';
import { withinDepth } from '../../anchor/src/jsonDepth.ts';
import { buffered, digest, fromBase64url, toBase64url, utf8 } from './encoding.ts';
import { concatKdf } from './envelope.ts';
import { thumbprintOf, type KeyHeld, type PlatformKey, type PublicKeyJwk } from './keys.ts';

/**
 * What a client expects of the reply to its request: the reply key it minted for it, the operation, the proof header's value it sent;
 * and, for an operation a rendering may answer, the reply-signing key of a kid, as the anchor's directory resolves it, or none.
 */
export type ReplyExpectation = {
    readonly replyKey: KeyHeld;
    readonly operationId: string;
    readonly proof: string;
    readonly rendering?: { readonly signingKey: (kid: string) => Promise<PublicKeyJwk | null> };
};

/** A reply opened, its plaintext's bytes and the frame a rendering beside it sealed, none without one; or refused, the client's code for why. */
export type ReplyOpened =
    | { readonly ok: true; readonly plaintext: Uint8Array; readonly frame: readonly FrameSection[] | null }
    | { readonly ok: false; readonly code: ReplyRefusal };

/** The most characters a protected segment holds: the base64url of REPLY_HEADER_MAX_BYTES. */
const HEADER_MAX_CHARACTERS = Math.ceil((REPLY_HEADER_MAX_BYTES * 4) / 3);
/** The most characters each JSON segment of a rendering's head holds: the base64url of RENDERED_HEAD_MAX_BYTES. */
const HEAD_SEGMENT_MAX_CHARACTERS = Math.ceil((RENDERED_HEAD_MAX_BYTES * 4) / 3);

const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
/** Its members `names` alone, compared one by one: a name with a comma in it is no two names (`names` in their order). */
const holdsMembers = (value: Record<string, unknown>, names: readonly string[]): boolean => {
    const held = Object.keys(value).sort();
    return held.length === names.length && held.every((name, at) => name === names[at]);
};

type Refused = { readonly ok: false; readonly code: ReplyRefusal };
const refused = (code: ReplyRefusal): Refused => ({ ok: false, code });

/** A compact form's segments, read by its first `count - 1` dots, or null: a dot past them stays in the last, which no base64url reads. */
function segmentsOf(compact: string, count: number): string[] | null {
    const out: string[] = [];
    let from = 0;
    for (let n = 1; n < count; n++) {
        const dot = compact.indexOf('.', from);
        if (dot < 0) return null;
        out.push(compact.slice(from, dot));
        from = dot + 1;
    }
    out.push(compact.slice(from));
    return out;
}

/** A P-256 coordinate in its one spelling, and a kid: the base64url of 32 bytes. */
const coordinate = (value: unknown): value is string => typeof value === 'string' && fromBase64url(value)?.length === 32;

/** Whether a JWK is a P-256 public key of the one grammar: exactly its members, each coordinate 32 bytes in its one spelling. */
const isP256 = (jwk: unknown): jwk is { readonly kty: 'EC'; readonly crv: 'P-256'; readonly x: string; readonly y: string } => isObject(jwk)
    && holdsMembers(jwk, ['crv', 'kty', 'x', 'y']) && jwk.kty === 'EC' && jwk.crv === 'P-256' && coordinate(jwk.x) && coordinate(jwk.y);

/** An ephemeral key of a header, a P-256 public key in its one spelling imported for ECDH, or null. */
async function ephemeralKey(epk: unknown): Promise<PlatformKey | null> {
    if (!isP256(epk)) return null;
    try {
        return await globalThis.crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: epk.x, y: epk.y }, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    } catch {
        return null;
    }
}

/** The JSON of a base64url segment, its UTF-8 read strictly and held to ANSWER_MOST_DEPTH before it is parsed, or undefined. */
function jsonOf(segment: string): unknown {
    const bytes = fromBase64url(segment);
    if (bytes === null) return undefined;
    try {
        const text = decoder.decode(bytes);
        return withinDepth(text, ANSWER_MOST_DEPTH) ? JSON.parse(text) : undefined;
    } catch {
        return undefined;
    }
}

/** Whether a signed segment is the canonical JSON of what it parses to, byte for byte: its one spelling, which its signature covers. */
function canonicalAsCame(segment: string, parsed: unknown): boolean {
    try {
        return toBase64url(utf8(canonicalJson(parsed))) === segment;
    } catch {
        return false;
    }
}

/** AES-256-GCM opened under the Concat KDF of `ephemeral`'s agreement with the reply key, `aad` its associated data; null where it does not authenticate. */
async function opened(replyKey: KeyHeld, ephemeral: PlatformKey, iv: Uint8Array, ciphertext: Uint8Array, tag: Uint8Array, aad: string): Promise<Uint8Array | null> {
    const { subtle } = globalThis.crypto;
    try {
        const shared = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: ephemeral }, replyKey.privateKey, 256));
        const contentKey = await subtle.importKey('raw', buffered(await concatKdf(shared)), { name: 'AES-GCM' }, false, ['decrypt']);
        shared.fill(0);
        const sealed = new Uint8Array(ciphertext.length + tag.length);
        sealed.set(ciphertext);
        sealed.set(tag, ciphertext.length);
        return new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: buffered(iv), additionalData: utf8(aad), tagLength: 128 }, contentKey, sealed));
    } catch {
        return null;
    }
}

/** The reply `body` -- the answer's text as it came -- opened for the request `expected` describes, or the code that refuses it. */
export async function openReply(body: string, expected: ReplyExpectation): Promise<ReplyOpened> {
    // 1. The form: the reply, and a rendering beside it where the operation may have one, nothing else.
    let answer: unknown;
    try {
        answer = withinDepth(body, ANSWER_MOST_DEPTH) ? JSON.parse(body) : null;
    } catch {
        return refused('reply_malformed');
    }
    if (!isObject(answer) || typeof answer.reply !== 'string') return refused('reply_malformed');
    const withRendering = expected.rendering !== undefined && holdsMembers(answer, ['rendered', 'reply']);
    if (!withRendering && !holdsMembers(answer, ['reply'])) return refused('reply_malformed');
    const { rendered } = answer;
    if (withRendering && (!isObject(rendered) || !holdsMembers(rendered, ['head', 'piece']) || typeof rendered.head !== 'string' || typeof rendered.piece !== 'string')) {
        return refused('reply_malformed');
    }
    const segments = segmentsOf(answer.reply, 5);
    if (segments === null || segments[1] !== '') return refused('reply_malformed');
    const [protectedSegment, , ivSegment, ciphertextSegment, tagSegment] = segments as [string, string, string, string, string];
    if (protectedSegment.length > HEADER_MAX_CHARACTERS) return refused('reply_malformed');
    const iv = fromBase64url(ivSegment);
    const ciphertext = fromBase64url(ciphertextSegment);
    const tag = fromBase64url(tagSegment);
    if (fromBase64url(protectedSegment) === null || iv === null || iv.length !== 12 || ciphertext === null || tag === null || tag.length !== 16) return refused('reply_malformed');
    const header = jsonOf(protectedSegment);
    if (!isObject(header) || !holdsMembers(header, REPLY_HEADER_MEMBERS)) return refused('reply_malformed');
    // 2. The algorithms, the profile's names, and the ephemeral key a point of P-256 in its one spelling.
    if (header.alg !== 'ECDH-ES' || header.enc !== 'A256GCM' || header.typ !== REPLY_TYP || header.cty !== 'application/json' || header.gbr !== REPLY_PROFILE) {
        return refused('reply_alg_unsupported');
    }
    const ephemeral = await ephemeralKey(header.epk);
    if (ephemeral === null) return refused('reply_alg_unsupported');
    // 3. This request's: its reply key, its operation, its proof.
    const proofDigest = await digest(expected.proof);
    if (header.kid !== expected.replyKey.thumbprint || header.op !== expected.operationId || header.rqh !== proofDigest) return refused('reply_not_for_request');
    // 4. The AEAD, the protected segment as it came its associated data.
    const plaintext = await opened(expected.replyKey, ephemeral, iv, ciphertext, tag, protectedSegment);
    if (plaintext === null) return refused('reply_unauthentic');
    if (!withRendering) return { ok: true, plaintext, frame: null };
    const read = await openedRendering(rendered as { readonly head: string; readonly piece: string }, plaintext, proofDigest, expected);
    return 'sections' in read ? { ok: true, plaintext, frame: read.sections } : read;
}

/** The rendering beside a reply opened (gbreply/1), its checks in their order, `plaintext` the masked result `rd` must be the digest of. */
async function openedRendering(rendered: { readonly head: string; readonly piece: string }, plaintext: Uint8Array, proofDigest: string, expected: ReplyExpectation):
    Promise<{ readonly sections: readonly FrameSection[] } | Refused> {
    // 1. The form: a head of three segments, each JSON one within its bound, a signature of 64 bytes; a piece of three, its IV and tag.
    const head = segmentsOf(rendered.head, 3);
    const piece = segmentsOf(rendered.piece, 3);
    if (head === null || piece === null) return refused('reply_malformed');
    const [protectedSegment, payloadSegment, signatureSegment] = head as [string, string, string];
    const [ivSegment, ciphertextSegment, tagSegment] = piece as [string, string, string];
    if (protectedSegment.length > HEAD_SEGMENT_MAX_CHARACTERS || payloadSegment.length > HEAD_SEGMENT_MAX_CHARACTERS) return refused('reply_malformed');
    const signature = fromBase64url(signatureSegment);
    const iv = fromBase64url(ivSegment);
    const ciphertext = fromBase64url(ciphertextSegment);
    const tag = fromBase64url(tagSegment);
    if (signature === null || signature.length !== 64 || iv === null || iv.length !== 12 || ciphertext === null || tag === null || tag.length !== 16) return refused('reply_malformed');
    const protectedHeader = jsonOf(protectedSegment);
    const payload = jsonOf(payloadSegment);
    if (!isObject(protectedHeader) || !holdsMembers(protectedHeader, RENDERED_PROTECTED_MEMBERS) || !isObject(payload) || !holdsMembers(payload, RENDERED_PAYLOAD_MEMBERS)
        || !canonicalAsCame(protectedSegment, protectedHeader) || !canonicalAsCame(payloadSegment, payload)) {
        return refused('reply_malformed');
    }
    // 2. The algorithms: ES256, the head's typ and the profile, a kid of a key's shape, the piece's ephemeral key a point of P-256.
    if (protectedHeader.alg !== 'ES256' || protectedHeader.typ !== RENDERED_TYP || payload.gbr !== RENDERED_PROFILE || !coordinate(protectedHeader.kid)) {
        return refused('reply_alg_unsupported');
    }
    const ephemeral = await ephemeralKey(payload.epk);
    if (ephemeral === null) return refused('reply_alg_unsupported');
    // 3. This request's, and 4. this masked result's: what the core relayed beside the reply it encrypted, unchanged.
    if (payload.rk !== expected.replyKey.thumbprint || payload.op !== expected.operationId || payload.rqh !== proofDigest) return refused('reply_not_for_request');
    if (payload.rd !== await digest(plaintext)) return refused('reply_not_for_result');
    // 5. The reply-signing key its head names, of the one grammar -- a member beside its coordinates, or a second spelling, no key --, and
    // 6. its signature over the signing input, ES256 in the IEEE P1363 form.
    const key = await (expected.rendering as NonNullable<ReplyExpectation['rendering']>).signingKey(protectedHeader.kid);
    if (key === null || !isP256(key) || await thumbprintOf(key) !== protectedHeader.kid) return refused('reply_signing_key_unknown');
    const input = `${protectedSegment}.${payloadSegment}`;
    let verified = false;
    try {
        const verifier = await globalThis.crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: key.x, y: key.y }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
        verified = await globalThis.crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, verifier, buffered(signature), utf8(input));
    } catch {
        verified = false;
    }
    if (!verified) return refused('reply_signature_invalid');
    // 7. The piece, the head's signing input its associated data; then its frame, read strictly.
    const frame = await opened(expected.replyKey, ephemeral, iv, ciphertext, tag, input);
    if (frame === null) return refused('reply_unauthentic');
    const sections = decodeFrame(frame);
    return sections === null ? refused('reply_malformed') : { sections };
}
