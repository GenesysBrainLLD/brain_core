// What the deployment pins, and the bounds it cannot exceed: each value a trap that configuration, not code, closes or reopens. THE ISSUER is no
// token's to say: it and the key set's address are configured, a token's `iss` compared byte for byte, for a verifier that fetched the keys of the
// issuer a token names would let the attacker choose the key. THE AUDIENCE pinned, or a token the same provider minted for ANOTHER service, a valid
// one, is accepted. THE ALGORITHMS, a non-empty subset of signingAlgorithms.ts: `none` and HMAC cannot be asked for. THE SKEW, a ceiling: a
// tolerance nobody decided is how an expired token lives for minutes. FRESHNESS, the longest a key the provider RETIRED still verifies here, the
// whole guarantee: no provider announces a retirement. THE COOLDOWN, the least time between refetches an unknown `kid` triggers, so that random key
// ids make no request amplifier of this verifier. THE TOKEN'S AGE, the longest after its `iat` a token is taken whatever its `exp`: the provider's
// lifetime, held here too. THE PROVIDER'S ADDRESSES -- introspection (RFC 7662), its token endpoint (RFC 6749, 4.4), the end of a subject's
// sessions -- and this service's client, pinned as the key set's, never read from a token or a discovery document, https each. Nothing defaults to
// more than the deployment asked, a required string to nothing: a verifier that boots with a guessed issuer is worse than one that does not boot.

import { ClientCredentials } from './clientCredentials.ts';
import { AuthServerConfigurationError } from './errors.ts';
import { SUPPORTED_ALGORITHMS, isSigningAlgorithm, type SigningAlgorithm } from './signingAlgorithms.ts';

/** Clock tolerance may not exceed this. An `exp` that outlives the minute is not skew. */
export const CLOCK_SKEW_SECONDS_MAX = 60;

/** A cached key set may not be used for longer than this without a successful refresh. */
export const KEY_SET_FRESH_SECONDS_MAX = 600;

/** An unknown-key refetch may not be allowed more often than this. */
export const KEY_SET_REFETCH_COOLDOWN_SECONDS_MIN = 1;

/** Nor less often than this, or a real key rotation stays broken for too long. */
export const KEY_SET_REFETCH_COOLDOWN_SECONDS_MAX = 300;

/** A token is never taken an hour after it was issued, whatever its `exp`: past that it is no authentication. */
export const MAX_TOKEN_AGE_SECONDS_MAX = 3_600;

/**
 * How long after it was first admitted a token may be admitted again, under any configuration: the ceiling of its age, and
 * of the clock's tolerance twice, a token taken that far ahead of its issue being taken that far past its age too.
 */
export const TOKEN_ADMITTED_AGAIN_SECONDS_MAX = MAX_TOKEN_AGE_SECONDS_MAX + 2 * CLOCK_SKEW_SECONDS_MAX;

/** Where an end-sessions address carries the subject it ends. */
export const SUBJECT_PLACEHOLDER = '{subject}';

/**
 * The bounded numbers' defaults: no clock tolerance, for any other is a tolerance the deployment did not ask for; the key set's two, short
 * enough that a retired key stops working within five minutes and a rotation recovers within thirty seconds; a token's age the provider's
 * token lifetime, ten minutes (tools/idp/lifetimes.ts).
 */
export const CONFIGURATION_DEFAULTS = {
    clockSkewSeconds: 0,
    keySetFreshSeconds: 300,
    keySetRefetchCooldownSeconds: 30,
    maxTokenAgeSeconds: 600,
} as const;

/** The validated configuration. Only this file produces one. */
export type OidcVerifierConfiguration = {
    readonly issuer: string;
    readonly audience: string;
    readonly jwksUri: string;
    readonly algorithms: readonly SigningAlgorithm[];
    readonly clockSkewSeconds: number;
    readonly keySetFreshSeconds: number;
    readonly keySetRefetchCooldownSeconds: number;
    readonly maxTokenAgeSeconds: number;
    /** Where the exchange asks whether a token's subject is still admitted (RFC 7662). */
    readonly introspectionUri: string;
    /** Where this service is granted the token its call to end a subject's sessions carries (RFC 6749, 4.4). */
    readonly tokenUri: string;
    /** Where a subject's sessions are ended, SUBJECT_PLACEHOLDER standing once in its path for the subject. */
    readonly endSessionsUriTemplate: string;
    /** This service's client at the provider; its secret is not a property (clientCredentials.ts). */
    readonly client: ClientCredentials;
};

/** What a caller hands in. The strings and the algorithm list are required. */
export type OidcVerifierConfigurationInput = {
    readonly issuer: string;
    readonly audience: string;
    readonly jwksUri: string;
    readonly algorithms: readonly string[];
    readonly introspectionUri: string;
    readonly tokenUri: string;
    readonly endSessionsUriTemplate: string;
    readonly clientId: string;
    readonly clientSecret: string;
    readonly clockSkewSeconds?: number;
    readonly keySetFreshSeconds?: number;
    readonly keySetRefetchCooldownSeconds?: number;
    readonly maxTokenAgeSeconds?: number;
};

/** Refuses `field`, as its caller names it: the message opens with it. */
function refuse(field: string, why: string): never {
    throw new AuthServerConfigurationError(field, `${field} ${why}`);
}

/** A non-empty string, with no leading or trailing whitespace to hide a mismatch. */
function requireIdentifier(name: string, value: unknown): string {
    if (typeof value !== 'string' || value.length === 0) {
        refuse(name, 'is required and must be a non-empty string');
    }
    if (value.trim() !== value) {
        refuse(name, 'must not be padded with whitespace: it is compared byte for byte');
    }
    return value;
}

/**
 * An https URL: http would put the key set, the root of trust for every request, on a channel anyone on the path can rewrite. And no user
 * or password in it: the platform's fetch refuses to build a request from such a URL, so the address would fail at its first call, a logout
 * everywhere or an exchange, rather than here.
 */
function requireHttpsUrl(name: string, raw: string, forbidQueryAndFragment: boolean): string {
    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        refuse(name, `must be an absolute URL, got ${JSON.stringify(raw)}`);
    }
    if (url.protocol !== 'https:') {
        refuse(name, `must be https, got ${url.protocol}`);
    }
    if (url.username !== '' || url.password !== '') {
        refuse(name, 'must carry no user and no password: a request is never built from such an address');
    }
    if (forbidQueryAndFragment && (url.search !== '' || url.hash !== '')) {
        refuse(name, 'must carry no query and no fragment: an issuer identifier is an exact string');
    }
    return raw;
}

/**
 * An https URL with SUBJECT_PLACEHOLDER once, a whole segment of its path, written as a URL writes it, so that the address read is the one called;
 * refused at start-up, not at the first logout everywhere. In the host a subject would choose where the call goes; twice, it would leave which is the
 * subject to the next reader; beside another character of its segment, its text would join one the template wrote: `%{subject}` with `2e` is a dot segment.
 */
function requireSubjectTemplate(name: string, raw: string): string {
    const parts = raw.split(SUBJECT_PLACEHOLDER);
    if (parts.length !== 2) refuse(name, `must carry ${SUBJECT_PLACEHOLDER} exactly once, where the subject goes`);
    const [before, after] = parts as [string, string];
    // Before it, an https URL whose path ends with the slash that opens the placeholder's segment, with no query and no
    // fragment: so the host is written whole before it. After it, nothing, or the rest of the path from the slash that
    // closes the segment, with no query and no fragment either.
    const segment = `must carry ${SUBJECT_PLACEHOLDER} as a whole segment of its path: never in its host, its query or `
        + 'its fragment, and never beside another character of its segment';
    let head: URL;
    try {
        head = new URL(before);
    } catch {
        refuse(name, segment);
    }
    if (head.protocol !== 'https:') refuse(name, `must be https, got ${head.protocol}`);
    if (!before.endsWith('/') || head.search !== '' || head.hash !== '') refuse(name, segment);
    if ((after !== '' && !after.startsWith('/')) || /[?#]/.test(after)) refuse(name, segment);
    // And written as a URL writes it, read back with a plain segment where the subject goes, which the refusal names as it was
    // filled: a template guessed back from what a URL writes is wrong where the URL resolves that very segment away, `{subject}/../logout`.
    const filled = `${before}subject${after}`;
    requireHttpsUrl(name, filled, true);
    const written = new URL(filled).href;
    if (written !== filled) {
        refuse(name, `must be written as a URL writes it: with the subject's segment filled as "subject", a URL writes ${written}`);
    }
    return raw;
}

function requireBoundedInteger(
    name: string,
    value: number | undefined,
    fallback: number,
    min: number,
    max: number,
): number {
    const n = value ?? fallback;
    if (!Number.isInteger(n)) refuse(name, `must be a whole number of seconds, got ${String(n)}`);
    if (n < min || n > max) refuse(name, `must be between ${min} and ${max}, got ${n}`);
    return n;
}

/**
 * Validate and complete a configuration, or refuse to produce one. Called by `createOidcTokenVerifier` as well, so there is no path on which
 * a caller skips it by constructing the verifier directly.
 */
export function defineOidcVerifierConfiguration(
    input: OidcVerifierConfigurationInput | OidcVerifierConfiguration,
): OidcVerifierConfiguration {
    const issuer = requireHttpsUrl('issuer', requireIdentifier('issuer', input.issuer), true);
    const audience = requireIdentifier('audience', input.audience);
    const jwksUri = requireHttpsUrl('jwksUri', requireIdentifier('jwksUri', input.jwksUri), false);
    const introspectionUri = requireHttpsUrl('introspectionUri', requireIdentifier('introspectionUri', input.introspectionUri), false);
    const tokenUri = requireHttpsUrl('tokenUri', requireIdentifier('tokenUri', input.tokenUri), false);
    const endSessionsUriTemplate = requireSubjectTemplate(
        'endSessionsUriTemplate', requireIdentifier('endSessionsUriTemplate', input.endSessionsUriTemplate));
    // The secret is checked like the identifiers, and no message names its value. A configuration validated before
    // keeps its credentials, which only this file builds: a verifier built from the environment's configuration
    // passes through here again like any other.
    let client: ClientCredentials;
    if ('client' in input) {
        if (!(input.client instanceof ClientCredentials)) refuse('client', 'must be the credentials this configuration built');
        client = input.client;
    } else {
        client = new ClientCredentials(
            requireIdentifier('clientId', input.clientId), requireIdentifier('clientSecret', input.clientSecret));
    }

    if (!Array.isArray(input.algorithms) || input.algorithms.length === 0) {
        refuse('algorithms', 'must list at least one algorithm: an empty allowlist accepts nothing, '
            + 'and an absent one would accept whatever the token asks for');
    }
    const algorithms: SigningAlgorithm[] = [];
    for (const candidate of input.algorithms) {
        if (!isSigningAlgorithm(candidate)) {
            refuse('algorithms', `contains ${JSON.stringify(candidate)}, which this verifier cannot `
                + `verify. Supported: ${SUPPORTED_ALGORITHMS.join(', ')}`);
        }
        if (algorithms.includes(candidate)) refuse('algorithms', `lists ${candidate} twice`);
        algorithms.push(candidate);
    }

    return {
        issuer,
        audience,
        jwksUri,
        algorithms,
        clockSkewSeconds: requireBoundedInteger(
            'clockSkewSeconds', input.clockSkewSeconds,
            CONFIGURATION_DEFAULTS.clockSkewSeconds, 0, CLOCK_SKEW_SECONDS_MAX,
        ),
        keySetFreshSeconds: requireBoundedInteger(
            'keySetFreshSeconds', input.keySetFreshSeconds,
            CONFIGURATION_DEFAULTS.keySetFreshSeconds, 1, KEY_SET_FRESH_SECONDS_MAX,
        ),
        keySetRefetchCooldownSeconds: requireBoundedInteger(
            'keySetRefetchCooldownSeconds', input.keySetRefetchCooldownSeconds,
            CONFIGURATION_DEFAULTS.keySetRefetchCooldownSeconds,
            KEY_SET_REFETCH_COOLDOWN_SECONDS_MIN, KEY_SET_REFETCH_COOLDOWN_SECONDS_MAX,
        ),
        maxTokenAgeSeconds: requireBoundedInteger(
            'maxTokenAgeSeconds', input.maxTokenAgeSeconds,
            CONFIGURATION_DEFAULTS.maxTokenAgeSeconds, 1, MAX_TOKEN_AGE_SECONDS_MAX,
        ),
        introspectionUri,
        tokenUri,
        endSessionsUriTemplate,
        client,
    };
}

/**
 * The authorization server's addresses at the provider: where a person's browser is sent to sign in, the authorization endpoint
 * of its code flow; this service's own callback there, which the provider sends the browser back to; and where a user's state is
 * asked by subject, SUBJECT_PLACEHOLDER in its path. Pinned as the others are, https each.
 */
export type ProviderSignInEndpoints = { readonly authorizationUri: string; readonly redirectUri: string; readonly userStateUriTemplate: string };

/** The sign-in's addresses validated, or refused at construction: https, no user, no query and no fragment; the template's subject a whole segment of its path. */
export function defineProviderSignInEndpoints(input: ProviderSignInEndpoints): ProviderSignInEndpoints {
    return Object.freeze({
        authorizationUri: requireHttpsUrl('authorizationUri', requireIdentifier('authorizationUri', input.authorizationUri), true),
        redirectUri: requireHttpsUrl('redirectUri', requireIdentifier('redirectUri', input.redirectUri), true),
        userStateUriTemplate: requireSubjectTemplate('userStateUriTemplate', requireIdentifier('userStateUriTemplate', input.userStateUriTemplate)),
    });
}

/** The environment this reads. Named here so the deployment and the code cannot disagree. */
export const CONFIGURATION_ENVIRONMENT = {
    issuer: 'GENESYSBRAIN_OIDC_ISSUER',
    audience: 'GENESYSBRAIN_OIDC_AUDIENCE',
    jwksUri: 'GENESYSBRAIN_OIDC_JWKS_URI',
    algorithms: 'GENESYSBRAIN_OIDC_ALGORITHMS',
    introspectionUri: 'GENESYSBRAIN_OIDC_INTROSPECTION_URI',
    tokenUri: 'GENESYSBRAIN_OIDC_TOKEN_URI',
    endSessionsUriTemplate: 'GENESYSBRAIN_OIDC_END_SESSIONS_URI_TEMPLATE',
    clientId: 'GENESYSBRAIN_OIDC_CLIENT_ID',
    clientSecret: 'GENESYSBRAIN_OIDC_CLIENT_SECRET',
    clockSkewSeconds: 'GENESYSBRAIN_OIDC_CLOCK_SKEW_SECONDS',
    keySetFreshSeconds: 'GENESYSBRAIN_OIDC_KEY_SET_FRESH_SECONDS',
    keySetRefetchCooldownSeconds: 'GENESYSBRAIN_OIDC_KEY_SET_REFETCH_COOLDOWN_SECONDS',
    maxTokenAgeSeconds: 'GENESYSBRAIN_OIDC_MAX_TOKEN_AGE_SECONDS',
} as const;

/**
 * Strict: a value that is present but not a whole number is a refusal, never a silent
 * `parseInt` that reads 30 out of "30s" and discards the rest.
 */
function readInteger(env: Readonly<Record<string, string | undefined>>, name: string): number | undefined {
    const raw = env[name];
    if (raw === undefined || raw === '') return undefined;
    if (!/^\d+$/.test(raw)) refuse(name, `must be a whole number of seconds, got ${JSON.stringify(raw)}`);
    return Number(raw);
}

/**
 * Build a configuration from an environment record: a parameter rather than a read of the ambient process environment, so that this is a
 * pure function and the configuration suite exercises the real one.
 */
export function oidcVerifierConfigurationFromEnvironment(
    env: Readonly<Record<string, string | undefined>>,
): OidcVerifierConfiguration {
    const e = CONFIGURATION_ENVIRONMENT;
    return defineOidcVerifierConfiguration({
        issuer: requireIdentifier(e.issuer, env[e.issuer]),
        audience: requireIdentifier(e.audience, env[e.audience]),
        jwksUri: requireIdentifier(e.jwksUri, env[e.jwksUri]),
        algorithms: requireIdentifier(e.algorithms, env[e.algorithms]).split(',').map((a) => a.trim()),
        introspectionUri: requireIdentifier(e.introspectionUri, env[e.introspectionUri]),
        tokenUri: requireIdentifier(e.tokenUri, env[e.tokenUri]),
        endSessionsUriTemplate: requireIdentifier(e.endSessionsUriTemplate, env[e.endSessionsUriTemplate]),
        clientId: requireIdentifier(e.clientId, env[e.clientId]),
        clientSecret: requireIdentifier(e.clientSecret, env[e.clientSecret]),
        clockSkewSeconds: readInteger(env, e.clockSkewSeconds),
        keySetFreshSeconds: readInteger(env, e.keySetFreshSeconds),
        keySetRefetchCooldownSeconds: readInteger(env, e.keySetRefetchCooldownSeconds),
        maxTokenAgeSeconds: readInteger(env, e.maxTokenAgeSeconds),
    });
}
