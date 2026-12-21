// A client's key, as a credential is bound to it: a P-256 public key, a JWK with no private part. Its thumbprint, RFC 7638's
// with SHA-256 in base64url, is what a row stores (api_keys.client_key_thumbprint) and what a request's proof is compared with
// in the statement (services/core/src/keys/apiKeys.ts).
//
// TWO COPIES OF ONE DERIVATION, on purpose: the anchor's `thumbprint` (packages/anchor/src/gbkey.ts), for whatever computes one
// in the process -- a request proof's verifier, from the jwk its proof carries; the issuance, from the key it binds --, and the
// schema's CHECK, which derives the row's from its JWK so that no writer can bind one key's thumbprint to another
// (api_keys_client_key_thumbprint_chk). services/core/src/repositories/apiKeys.test.ts holds the two to the same thumbprint, and
// both to a published one: RFC 9449's, the P-256 key of its proofs and the `jkt` its tokens bind to it, RFC 7638's own example
// being an RSA key.

/** A P-256 public key as a JWK, its members RFC 7518's: no private part, no member a client chose. */
export type ClientKeyJwk = { readonly kty: 'EC'; readonly crv: 'P-256'; readonly x: string; readonly y: string };
