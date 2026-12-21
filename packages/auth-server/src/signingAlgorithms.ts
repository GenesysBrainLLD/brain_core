// The signature algorithms this verifier can verify, and the key each one needs.
//
// THIS TABLE IS THE ALGORITHM-CONFUSION DEFENCE, in the only form that holds: an algorithm that is not a key of this object
// cannot be configured, imported or reached from a token header. `none` and the whole HMAC family are not "rejected during
// verification" — they are unrepresentable. A check can be deleted; an absent branch cannot. `alg: none` asks the verifier
// to accept a token with no signature, and HS256-signed-with-the-public-key asks it to use a public value as a shared
// secret: both need the token's own header to pick the algorithm, and here it can only name one the CONFIGURATION already
// allowed, which then has to agree with the key material the provider published. Ed25519 is deliberately absent: nothing
// in scope issues it, an algorithm with no test is one nobody should accept, and adding it means its row here, its key
// generation in the fixtures and its case in the round trip.

/**
 * `alg` → the JSON Web Key it requires. `kty` and `crv` are checked against the published key before an import is attempted,
 * so a key of the wrong type is refused by this package rather than deeper down. An RSA key serves RS* and PS* alike: both
 * are RSA signatures over the same key, and a forger without the private key can produce neither.
 */
export const SIGNING_ALGORITHMS = {
    RS256: { kty: 'RSA' },
    RS384: { kty: 'RSA' },
    RS512: { kty: 'RSA' },
    PS256: { kty: 'RSA' },
    PS384: { kty: 'RSA' },
    PS512: { kty: 'RSA' },
    ES256: { kty: 'EC', crv: 'P-256' },
    ES384: { kty: 'EC', crv: 'P-384' },
    ES512: { kty: 'EC', crv: 'P-521' },
} as const satisfies Record<string, { readonly kty: string; readonly crv?: string }>;

/** An algorithm this verifier can be configured to accept. */
export type SigningAlgorithm = keyof typeof SIGNING_ALGORITHMS;

/** Every configurable algorithm, sorted, for messages and for the configuration test. */
export const SUPPORTED_ALGORITHMS: readonly SigningAlgorithm[] = Object.keys(SIGNING_ALGORITHMS)
    .sort() as SigningAlgorithm[];

export function isSigningAlgorithm(value: unknown): value is SigningAlgorithm {
    return typeof value === 'string' && Object.hasOwn(SIGNING_ALGORITHMS, value);
}

/** True when the published key material can carry a signature made with `algorithm`. */
export function keyTypeMatches(
    algorithm: SigningAlgorithm,
    kty: unknown,
    crv: unknown,
): boolean {
    const want: { readonly kty: string; readonly crv?: string } = SIGNING_ALGORITHMS[algorithm];
    if (kty !== want.kty) return false;
    return want.crv === undefined || crv === want.crv;
}
