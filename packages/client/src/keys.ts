// The keys of a client: the ES256 key a session or an API key is bound to, and the reply key, a P-256 key of ECDH apart from it,
// new for each request that wants a reply only its holder opens: never the ES256 key reused as an ECDH one. Generated on WebCrypto,
// the private half NOT extractable unless the caller asks: the CLI asks for a key it stores, in the keychain or a file,
// a session's or an agent's, and not for an administrator's that stays in its process alone (`gb --admin --no-keep`).

import { canonicalJson } from '../../anchor/src/canonicalJson.ts';
import { buffered, digest, fromBase64url, toBase64url } from './encoding.ts';

/** A P-256 public key as a JWK, exactly its RFC 7638 members (packages/anchor, EcPublicJwk). */
export type PublicKeyJwk = { readonly kty: 'EC'; readonly crv: 'P-256'; readonly x: string; readonly y: string };

/** A key as WebCrypto holds it: this repository's types name no browser's, so the platform's own answer names it. */
export type PlatformKey = Awaited<ReturnType<typeof globalThis.crypto.subtle.importKey>>;

/** A P-256 key pair, as a client holds one: the private half WebCrypto keeps, the public JWK, and its thumbprint. */
export type KeyHeld = { readonly privateKey: PlatformKey; readonly publicJwk: PublicKeyJwk; readonly thumbprint: string };

/** The members a private JWK is imported with, for a key a client's own store holds. */
export type PrivateKeyJwk = PublicKeyJwk & { readonly d: string };

const SIGNING = { name: 'ECDSA', namedCurve: 'P-256' } as const;
const AGREEMENT = { name: 'ECDH', namedCurve: 'P-256' } as const;

/** The RFC 7638 thumbprint of a P-256 public key: the SHA-256 of its required members' canonical JSON, in base64url. */
export function thumbprintOf(jwk: PublicKeyJwk): Promise<string> {
    return digest(canonicalJson({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y }));
}

async function held(pair: { readonly publicKey: PlatformKey; readonly privateKey: PlatformKey }): Promise<KeyHeld> {
    const { x, y } = await globalThis.crypto.subtle.exportKey('jwk', pair.publicKey);
    const publicJwk: PublicKeyJwk = Object.freeze({ kty: 'EC', crv: 'P-256', x: x as string, y: y as string });
    return Object.freeze({ privateKey: pair.privateKey, publicJwk, thumbprint: await thumbprintOf(publicJwk) });
}

/** A new ES256 key, its private half not extractable unless asked. */
export async function generateClientKey(options: { readonly extractable?: boolean } = {}): Promise<KeyHeld> {
    return held(await globalThis.crypto.subtle.generateKey(SIGNING, options.extractable ?? false, ['sign', 'verify']));
}

/** An ES256 key a client's own store holds, or the suites' fixed one: its private half imported, not extractable. */
export async function importClientKey(jwk: PrivateKeyJwk): Promise<KeyHeld> {
    const { kty, crv, x, y, d } = jwk;
    const privateKey = await globalThis.crypto.subtle.importKey('jwk', { kty, crv, x, y, d }, SIGNING, false, ['sign']);
    const publicJwk: PublicKeyJwk = Object.freeze({ kty, crv, x, y });
    return Object.freeze({ privateKey, publicJwk, thumbprint: await thumbprintOf(publicJwk) });
}

/** Bytes in base64 with its padding, the alphabet of PEM's body. */
function base64Of(bytes: Uint8Array): string {
    const url = toBase64url(bytes);
    return `${url.replaceAll('-', '+').replaceAll('_', '/')}${'='.repeat((4 - (url.length % 4)) % 4)}`;
}

/**
 * The private half of a client key generated extractable, as PKCS#8 (RFC 5958) in base64: what the CLI keeps in the keychain or
 * a file at 0600 beside the credential it is bound to, and what GB_CLIENT_KEY holds in a CI.
 */
export async function exportClientKey(key: KeyHeld): Promise<string> {
    return base64Of(new Uint8Array(await globalThis.crypto.subtle.exportKey('pkcs8', key.privateKey)));
}

/**
 * Whether `der` is one DER SEQUENCE and nothing after it. WebCrypto's pkcs8 reader takes a PrivateKeyInfo with bytes past its end,
 * which the Python twin's reader refuses: the vectors hold both to one verdict (packages/client/vectors.json, pkcs8).
 */
function oneSequence(der: Uint8Array): boolean {
    if (der.length < 2 || der[0] !== 0x30) return false;
    const first = der[1] as number;
    if (first < 0x80) return 2 + first === der.length;
    const octets = first & 0x7f;
    if (octets < 1 || octets > 3 || der.length < 2 + octets) return false;
    let length = 0;
    for (let i = 0; i < octets; i += 1) length = length * 256 + (der[2 + i] as number);
    return 2 + octets + length === der.length;
}

/**
 * A client key from its PKCS#8, in base64 or as a PEM block: its private half held not extractable, as importClientKey holds a
 * JWK's, its public half and thumbprint derived from it. Anything but an ES256 key of P-256 is a TypeError.
 */
export async function importClientKeyPkcs8(text: string): Promise<KeyHeld> {
    const body = text.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '').replace(/\s+/g, '');
    const der = /^[A-Za-z0-9+/]+={0,2}$/.test(body) && body.length % 4 === 0
        ? fromBase64url(body.replace(/=+$/, '').replaceAll('+', '-').replaceAll('/', '_')) : null;
    if (der === null) throw new TypeError('a client key is PKCS#8, in base64 or a PEM block');
    if (!oneSequence(der)) throw new TypeError('a client key is the PKCS#8 of an ES256 key of P-256');
    let jwk: { kty?: string; crv?: string; x?: string; y?: string; d?: string };
    try {
        const passing = await globalThis.crypto.subtle.importKey('pkcs8', buffered(der), SIGNING, true, ['sign']);
        jwk = await globalThis.crypto.subtle.exportKey('jwk', passing);
    } catch {
        throw new TypeError('a client key is the PKCS#8 of an ES256 key of P-256');
    }
    if (jwk.kty !== 'EC' || jwk.crv !== 'P-256' || typeof jwk.x !== 'string' || typeof jwk.y !== 'string' || typeof jwk.d !== 'string') {
        throw new TypeError('a client key is the PKCS#8 of an ES256 key of P-256');
    }
    return importClientKey({ kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y, d: jwk.d });
}

/** A reply key, new for one request and kept in this process's memory: its private half never extractable, never the ES256 key. */
export async function generateReplyKey(): Promise<KeyHeld> {
    return held(await globalThis.crypto.subtle.generateKey(AGREEMENT, false, ['deriveBits']));
}
