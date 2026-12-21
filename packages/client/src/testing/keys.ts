// TEST MATERIAL ONLY. The suites' loader of a P-256 key of agreement they fix, from its private JWK in packages/client/vectors.json:
// the envelope's ephemeral, and a reply key, held as the client holds a reply key -- on WebCrypto, for ECDH alone, not extractable.

import { thumbprintOf, type KeyHeld, type PrivateKeyJwk, type PublicKeyJwk } from '../keys.ts';

const AGREEMENT = { name: 'ECDH', namedCurve: 'P-256' } as const;

/** A fixed key of agreement, its private half imported, its public JWK and thumbprint derived from it. */
export async function importAgreementKey(jwk: PrivateKeyJwk): Promise<KeyHeld> {
    const { kty, crv, x, y, d } = jwk;
    const privateKey = await globalThis.crypto.subtle.importKey('jwk', { kty, crv, x, y, d }, AGREEMENT, false, ['deriveBits']);
    const publicJwk: PublicKeyJwk = Object.freeze({ kty, crv, x, y });
    return Object.freeze({ privateKey, publicJwk, thumbprint: await thumbprintOf(publicJwk) });
}
