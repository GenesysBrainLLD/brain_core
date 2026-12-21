// The verifier: a standard OIDC token in, a verified subject out. The second of the two files allowed to import an OIDC library
// (`oidc-only-behind-the-server-barrier` in .dependency-cruiser.cjs); no other module may, which keeps swapping the identity
// provider a configuration change. THE SEQUENCE: each step refuses before the next is reached, and nothing the token says selects
// how it is checked. The shape, three strict base64url segments: neither a JWE nor a valid token with a space appended gets past
// it. A `crit` header, or a header's own key or key address (`jwk`, `jku`, `x5u`): refused. `alg`: in the CONFIGURED allowlist,
// where `none` and HMAC cannot be (signingAlgorithms.ts). `kid`: required. The key: the key set's, for that exact pair. The
// signature: the library's, over the key chosen here. The claims: issuer and audience pinned, `exp` and `sub` required, the age
// bounded, the clock injected. The subject: the port's closed record (verifiedSubject.ts). A library is correct about what it is
// asked to check and silent about the rest: a token with no `exp`, or with `sub: ""`, verifies clean in it, and `requiredClaims`
// and verifiedSubject.ts close those two here. The configuration is the policy.

import { decodeProtectedHeader, jwtVerify } from 'jose';
import { createAdmission } from './admission.ts';
import {
    defineOidcVerifierConfiguration,
    type OidcVerifierConfiguration,
    type OidcVerifierConfigurationInput,
} from './configuration.ts';
import { TokenRejected, type TokenRejectionReason } from './errors.ts';
import {
    createHttpsJwksTransport, createKeySet, type JwksTransport, type KeySet,
} from './jwks.ts';
import { createHttpsProviderPost, type ProviderPost } from './providerHttps.ts';
import { isSigningAlgorithm } from './signingAlgorithms.ts';
import { projectVerifiedSubject, type VerifiedSubject } from './verifiedSubject.ts';

/**
 * The port. Nothing in it names an identity provider: the application depends on THIS, only the factory below names the
 * protocol, and only this package knows, by its configuration, which provider is behind it.
 */
export type TokenVerifier = {
    /**
     * A bare compact JWS, not an `Authorization` header: stripping `Bearer ` is the HTTP
     * layer's job, and a verifier that accepts both forms has two parsers. Local: the
     * provider is asked for its key set, cached, and nothing else.
     */
    verify(token: string): Promise<VerifiedSubject>;
    /**
     * The authentication exchange's operation, once per exchange and never per request: the token verified as `verify` does,
     * then its subject asked of the provider (admission.ts); a token `verify` refuses is never sent to the provider. Refuses
     * with TokenRejected or AdmissionRefused; a `signal` that aborts stops it with the platform's AbortError, which is no refusal.
     */
    admit(token: string, options?: AdmitOptions): Promise<VerifiedSubject>;
};

/**
 * What a caller hands `admit`: its request's signal; and `beforeAsking`, what it does once the token is verified and before
 * the provider is asked -- the exchange reads its order of the logout there, so that a token the verification refuses costs
 * it nothing. A failure of it is the caller's own, and nothing is asked of the provider.
 */
export type AdmitOptions = { readonly signal?: AbortSignal; readonly beforeAsking?: () => Promise<void> };

export type VerifierDependencies = {
    /** Defaults to one bounded https GET. Replaced in tests, never in production. */
    readonly transport?: JwksTransport;
    /** Defaults to one bounded https POST (providerHttps.ts). Replaced in tests, never in production. */
    readonly providerPost?: ProviderPost;
    /** Epoch milliseconds; defaults to the system clock. */
    readonly now?: () => number;
};

/**
 * One segment of a compact JWS: base64url, no padding, nothing else, as RFC 7515 writes it, so no conforming producer breaks.
 * @lesson — whitespace and padding decode away, so a looser check verifies a valid token with a space, a newline or `==` appended:
 * one logical token, many accepted spellings, and anything keyed on the token string (a denylist, a replay cache) bypassed.
 */
const BASE64URL_SEGMENT = /^[A-Za-z0-9_-]+$/;

/**
 * The library's stable error codes, mapped to this package's closed reason set. DATA RATHER THAN A SWITCH: the suite checks
 * every code it names against the library's declared union, so a code renamed on an upgrade is a red build, not a silent slide
 * into `invalid_token` and the metric with it. A Map, not an object: a `code: "toString"` would find a function on the prototype.
 */
export const JOSE_ERROR_REASONS = new Map<string, TokenRejectionReason>([
    ['ERR_JWS_SIGNATURE_VERIFICATION_FAILED', 'invalid_signature'],
    ['ERR_JWT_EXPIRED', 'expired'],
    ['ERR_JOSE_ALG_NOT_ALLOWED', 'unsupported_algorithm'],
    ['ERR_JOSE_NOT_SUPPORTED', 'unsupported_algorithm'],
    ['ERR_JWS_INVALID', 'malformed_token'],
    ['ERR_JWT_INVALID', 'malformed_token'],
    ['ERR_JWE_INVALID', 'malformed_token'],
]);

/** Handled by which claim failed rather than by the code alone. */
export const CLAIM_VALIDATION_CODE = 'ERR_JWT_CLAIM_VALIDATION_FAILED';

export function reasonFor(error: unknown): TokenRejectionReason {
    if (!(error instanceof Error)) return 'invalid_token';
    const code = (error as { code?: unknown }).code;
    if (typeof code !== 'string') return 'invalid_token';
    if (code === CLAIM_VALIDATION_CODE) return claimReasonFor(error);
    // Unmapped is still a refusal. A default that fell through to an acceptance is the
    // fail-open shape in its most ordinary disguise.
    return JOSE_ERROR_REASONS.get(code) ?? 'invalid_token';
}

/**
 * Which claim failed, named after the trap rather than after the library. `aud` answers audience_mismatch whether the claim is
 * wrong or absent: both are "this token was not minted for this service", and an operator reading the counter wants one name.
 */
function claimReasonFor(error: Error): TokenRejectionReason {
    const claim = (error as { claim?: unknown }).claim;
    const detail = (error as { reason?: unknown }).reason;
    switch (claim) {
        case 'iss': return 'issuer_mismatch';
        case 'aud': return 'audience_mismatch';
        case 'nbf': return 'not_yet_valid';
        case 'exp': return detail === 'missing' ? 'missing_required_claim' : 'expired';
        case 'sub': return 'missing_required_claim';
        default: return detail === 'missing' ? 'missing_required_claim' : 'invalid_token';
    }
}

/**
 * Build a verifier for one issuer and one audience. The configuration is validated here as well as by
 * `oidcVerifierConfigurationFromEnvironment`, so there is no construction path that skips the bounds.
 */
export function createOidcTokenVerifier(
    input: OidcVerifierConfigurationInput | OidcVerifierConfiguration,
    dependencies: VerifierDependencies = {},
): TokenVerifier {
    const config = defineOidcVerifierConfiguration(input);
    const now = dependencies.now ?? Date.now;
    const keySet: KeySet = createKeySet({
        jwksUri: config.jwksUri,
        algorithms: config.algorithms,
        freshForSeconds: config.keySetFreshSeconds,
        refetchCooldownSeconds: config.keySetRefetchCooldownSeconds,
        transport: dependencies.transport ?? createHttpsJwksTransport(),
        now,
    });
    const admission = createAdmission({
        introspectionUri: config.introspectionUri,
        client: config.client,
        post: dependencies.providerPost ?? createHttpsProviderPost(),
    });

    async function verify(token: string): Promise<VerifiedSubject> {
        if (typeof token !== 'string') throw new TokenRejected('malformed_token');
        const segments = token.split('.');
        if (segments.length !== 3 || !segments.every((s) => BASE64URL_SEGMENT.test(s))) {
            throw new TokenRejected('malformed_token');
        }

        let header: Record<string, unknown>;
        try {
            header = decodeProtectedHeader(token) as Record<string, unknown>;
        } catch {
            throw new TokenRejected('malformed_token');
        }

        if (header.crit !== undefined) throw new TokenRejected('unsupported_critical_header');

        // The token does not get to supply the key, or an address to fetch one from. Inert: the key comes from the
        // configured key set and nothing here reads these fields. Refused anyway, because a token carrying `jwk` is an
        // attempt at key injection that deserves its own counter, and a later change to key resolution would otherwise
        // make them live unnoticed. `x5t` and `x5c` are NOT in this list: they identify or certify a key rather than
        // redirect the lookup, a conforming provider may send them, and nothing here reads them either.
        for (const supplied of ['jwk', 'jku', 'x5u']) {
            if (header[supplied] !== undefined) throw new TokenRejected('key_material_in_header');
        }

        const algorithm = header.alg;
        if (!isSigningAlgorithm(algorithm) || !config.algorithms.includes(algorithm)) {
            throw new TokenRejected('unsupported_algorithm');
        }

        const keyId = header.kid;
        if (typeof keyId !== 'string' || keyId.length === 0) {
            throw new TokenRejected('missing_key_id');
        }

        const key = await keySet.keyFor(keyId, algorithm);

        let claims: Record<string, unknown>;
        try {
            // `algorithms: [algorithm]` and not the whole allowlist: the key was selected for this one pair. `typ` is NOT
            // pinned: RFC 7519 makes the header optional, providers disagree on its value for access tokens, and the security
            // comes from the algorithm, the key and the signature. `maxTokenAge` IS pinned, by default to the provider's token
            // lifetime (configuration.ts): `exp: 1e308` is accepted while the token is younger, refused as `expired` past it,
            // and the library requires `iat` with it (`missing_required_claim`), as OpenID Connect does of an ID token.
            const result = await jwtVerify(token, key, {
                algorithms: [algorithm],
                issuer: config.issuer,
                audience: config.audience,
                clockTolerance: config.clockSkewSeconds,
                maxTokenAge: config.maxTokenAgeSeconds,
                requiredClaims: ['exp', 'sub'],
                currentDate: new Date(now()),
            });
            claims = result.payload as Record<string, unknown>;
        } catch (error: unknown) {
            throw new TokenRejected(reasonFor(error));
        }

        return projectVerifiedSubject(claims);
    }

    return {
        verify,
        async admit(token: string, options: AdmitOptions = {}): Promise<VerifiedSubject> {
            const { signal } = options;
            signal?.throwIfAborted();
            const verified = await verify(token);
            // A caller that left while the key set was fetched sends nothing to the provider.
            signal?.throwIfAborted();
            await options.beforeAsking?.();
            signal?.throwIfAborted();
            await admission.ask(token, verified.subject, signal);
            return verified;
        },
    };
}
