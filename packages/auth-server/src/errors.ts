// Why a token was refused, as a closed set — and an error that carries nothing else. The set is closed so that a caller can
// count and alert on a reason without parsing a message, and so that a new way to fail is a visible diff rather than a new
// string. Each member names one way a JWT verifier is silently wrong.
//
// WHY THE ERROR CARRIES NO `cause`. The library's claim-validation error holds the PARSED CLAIMS SET as a public field
// (node_modules/jose/dist/types/util/errors.d.ts: `payload`), so an error chained to it carries every claim the provider sent
// — role and group claims included — into any log line, crash report or JSON.stringify that touches it. An error object is a
// passthrough nobody audits, so the reason is the whole of what leaves this package. A reason is for OUR logs, never for the
// caller of an HTTP endpoint, which answers 401 and nothing more: telling an unauthenticated client which of these checks it
// failed is free reconnaissance.

/**
 * Every way this verifier refuses a token, grouped in the order the verifier reaches them — shape, then header, then key, then
 * signature, then claims — so reading the list top to bottom is reading the verification sequence. INSIDE the claims group the
 * library decides the order, and this list does not claim one: a promise about an order nothing checks is worth nothing.
 */
export const TOKEN_REJECTION_REASONS = [
    /** Not three strict base64url segments, or a header that does not decode to an object. */
    'malformed_token',
    /** A `crit` header naming an extension this verifier does not implement. Ignoring it would be the hole. */
    'unsupported_critical_header',
    /**
     * The header supplied its own key, or an address to fetch one from (`jwk`, `jku`, `x5u`). Inert here — the key comes
     * from the configured key set and nothing reads those fields — but a token shaped like key injection is worth its own
     * counter, and refusing it means a later change to key resolution cannot make it live quietly.
     */
    'key_material_in_header',
    /** `alg` absent, `none`, or outside the configured allowlist. Never derived from the token. */
    'unsupported_algorithm',
    /** No `kid`. Selecting a key without one is the "fall back to the first key" trap. */
    'missing_key_id',
    /** The key set could not be fetched, parsed, or held no usable key. Fails closed. */
    'key_set_unavailable',
    /** No key with that `kid` for that algorithm, after one refresh inside the cooldown. */
    'unknown_signing_key',
    'invalid_signature',
    /** `iss` is not the configured issuer, compared byte for byte. */
    'issuer_mismatch',
    /** `aud` does not contain the configured audience — a token minted for another service. */
    'audience_mismatch',
    'expired',
    /** `nbf` is in the future beyond the configured skew. */
    'not_yet_valid',
    /** `exp` or `sub` absent. A token with no `exp` is a token that never expires. */
    'missing_required_claim',
    /** `sub` blank, or `email` / `email_verified` of the wrong type. */
    'malformed_claim',
    /** Anything the verifier could not place. Present so that an unmapped failure is still a refusal. */
    'invalid_token',
] as const;

export type TokenRejectionReason = typeof TOKEN_REJECTION_REASONS[number];

/**
 * The only error a verified-token call throws: one type, one closed reason, no payload and no cause; the note at the top
 * of this file says why.
 */
export class TokenRejected extends Error {
    readonly reason: TokenRejectionReason;

    constructor(reason: TokenRejectionReason) {
        super(`token rejected: ${reason}`);
        this.name = 'TokenRejected';
        this.reason = reason;
    }
}

/**
 * Why the provider did not admit a token's subject at the exchange, as a closed set: the second question of `admit`,
 * asked once a token has passed every check above (admission.ts). A reason is for our logs, as above.
 */
export const ADMISSION_REFUSAL_REASONS = [
    /**
     * The provider answered that the token is not active for this service: its subject disabled or deleted there, its
     * session there ended, or a subject other than the one the token names.
     */
    'not_admitted',
    /** The provider could not be asked, or answered outside the protocol. Fails closed: no answer is not a yes. */
    'state_unavailable',
] as const;

export type AdmissionRefusalReason = typeof ADMISSION_REFUSAL_REASONS[number];

/** The only error the provider's half of `admit` throws: one closed reason, no payload, no cause, as TokenRejected. */
export class AdmissionRefused extends Error {
    readonly reason: AdmissionRefusalReason;

    constructor(reason: AdmissionRefusalReason) {
        super(`subject not admitted: ${reason}`);
        this.name = 'AdmissionRefused';
        this.reason = reason;
    }
}

/** Why the provider's sessions of a subject could not be ended, as a closed set (termination.ts). */
export const TERMINATION_FAILURE_REASONS = [
    /** The provider would not grant this service the token its sessions call needs, or could not be asked for one. */
    'credentials_unavailable',
    /** The call that ends the subject's sessions failed, or answered neither an end nor an unknown subject. */
    'termination_unavailable',
] as const;

export type TerminationFailureReason = typeof TERMINATION_FAILURE_REASONS[number];

/** The only error `endSessions` throws: one closed reason, no payload, no cause. */
export class SessionTerminationFailed extends Error {
    readonly reason: TerminationFailureReason;

    constructor(reason: TerminationFailureReason) {
        super(`provider sessions not ended: ${reason}`);
        this.name = 'SessionTerminationFailed';
        this.reason = reason;
    }
}

/**
 * Why the authorization server's sign-in at the provider gave no subject, as a closed set (signIn.ts): the code flow of OpenID
 * Connect, the code this service's callback received exchanged at the provider's token endpoint with this service's credentials.
 */
export const SIGN_IN_REFUSAL_REASONS = [
    /** The provider would not exchange the code -- unknown, used, for another redirect or verifier -- or answered no ID token. */
    'code_refused',
    /** The provider could not be asked, or answered outside the protocol. */
    'provider_unavailable',
    /** The ID token the provider answered did not verify: every check of `verify`, its reason the verifier's own. */
    'token_rejected',
    /** The ID token carries another nonce than the sign-in's request: a token of another sign-in. */
    'nonce_mismatch',
    /** The callback named another issuer (RFC 9207): an answer of another provider than this service's. */
    'issuer_mismatch',
] as const;

export type SignInRefusalReason = typeof SIGN_IN_REFUSAL_REASONS[number];

/** The only error the sign-in throws: one closed reason, no payload, no cause, as TokenRejected. */
export class SignInRefused extends Error {
    readonly reason: SignInRefusalReason;

    constructor(reason: SignInRefusalReason) {
        super(`sign-in refused: ${reason}`);
        this.name = 'SignInRefused';
        this.reason = reason;
    }
}

/** Why the provider's state of a user could not be read, as a closed set (userState.ts). */
export const USER_STATE_FAILURE_REASONS = [
    /** The provider would not grant this service the token its question needs, or could not be asked for one. */
    'credentials_unavailable',
    /** The question failed, or answered neither a state nor an unknown subject: a client not allowed to ask, among them. */
    'state_unavailable',
] as const;

export type UserStateFailureReason = typeof USER_STATE_FAILURE_REASONS[number];

/** The only error `stateOf` throws: one closed reason, no payload, no cause. Fails closed: no answer is not a state. */
export class UserStateUnavailable extends Error {
    readonly reason: UserStateFailureReason;

    constructor(reason: UserStateFailureReason) {
        super(`the provider's state of the user is unavailable: ${reason}`);
        this.name = 'UserStateUnavailable';
        this.reason = reason;
    }
}

/**
 * Thrown when the configuration itself is refused, at construction time: a misconfigured verifier is not a bad token, and the two are
 * never counted together. It names the field refused as its caller names it -- a variable of the environment's, or a field of the
 * configuration --, so that a start's line says which without reading a message, which may show what the field held.
 */
export class AuthServerConfigurationError extends Error {
    readonly field: string;
    constructor(field: string, message: string) {
        super(message);
        this.name = 'AuthServerConfigurationError';
        this.field = field;
    }
}
