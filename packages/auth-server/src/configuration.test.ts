// What the deployment may pin, and the bounds it cannot exceed.
//
// Every assertion here is a trap closed at start-up rather than per request. That is the
// cheaper place for all of them: a verifier that refuses to boot is a deployment
// failure somebody reads, while a verifier that boots with a sixty-minute clock
// tolerance is a hole nobody sees.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspect } from 'node:util';
import {
    CLOCK_SKEW_SECONDS_MAX, CONFIGURATION_DEFAULTS, CONFIGURATION_ENVIRONMENT,
    KEY_SET_FRESH_SECONDS_MAX, KEY_SET_REFETCH_COOLDOWN_SECONDS_MAX, MAX_TOKEN_AGE_SECONDS_MAX,
    defineOidcVerifierConfiguration, oidcVerifierConfigurationFromEnvironment,
} from './configuration.ts';
import { AuthServerConfigurationError } from './errors.ts';
import { createSessionTerminator, createTokenVerifier } from './index.ts';
import { SUPPORTED_ALGORITHMS } from './signingAlgorithms.ts';
import { PROVIDER_FIELDS } from './testing/providerConfiguration.ts';

const VALID = {
    issuer: 'https://identity.example/oidc',
    audience: 'genesysbrain-core',
    jwksUri: 'https://identity.example/oidc/keys',
    algorithms: ['RS256'],
    ...PROVIDER_FIELDS,
} as const;

function refused(input: Record<string, unknown>): void {
    assert.throws(
        () => defineOidcVerifierConfiguration({ ...VALID, ...input } as never),
        AuthServerConfigurationError,
        `this configuration should have been refused: ${JSON.stringify(input)}`,
    );
}

test('a complete configuration is accepted and completed', () => {
    const { client, ...rest } = defineOidcVerifierConfiguration(VALID);
    const { clientId, clientSecret, ...addresses } = VALID;
    assert.deepEqual(rest, {
        ...addresses,
        algorithms: ['RS256'],
        clockSkewSeconds: CONFIGURATION_DEFAULTS.clockSkewSeconds,
        keySetFreshSeconds: CONFIGURATION_DEFAULTS.keySetFreshSeconds,
        keySetRefetchCooldownSeconds: CONFIGURATION_DEFAULTS.keySetRefetchCooldownSeconds,
        maxTokenAgeSeconds: CONFIGURATION_DEFAULTS.maxTokenAgeSeconds,
    });
    assert.equal(client.id, clientId);
    assert.ok(clientSecret.length > 0);
});

test('the clock tolerance defaults to zero', () => {
    // Any other default is a tolerance the deployment did not ask for.
    assert.equal(CONFIGURATION_DEFAULTS.clockSkewSeconds, 0);
});

test('the identifiers, the provider\'s addresses and the client are required and are not guessed', () => {
    for (const field of ['issuer', 'audience', 'jwksUri', 'introspectionUri', 'tokenUri', 'endSessionsUriTemplate', 'clientId', 'clientSecret']) {
        refused({ [field]: undefined });
        refused({ [field]: '' });
        refused({ [field]: 42 });
    }
});

test('an identifier padded with whitespace is refused', () => {
    // The issuer is compared byte for byte against the claim, so a trailing space is a
    // deployment that can never authenticate anyone. Loud at boot, not at 3am.
    refused({ issuer: ' https://identity.example/oidc' });
    refused({ audience: 'genesysbrain-core ' });
});

test('the issuer, the key-set URI and the provider\'s addresses must be https', () => {
    for (const scheme of ['http://identity.example/oidc', 'ftp://identity.example', 'identity.example']) {
        refused({ issuer: scheme });
        refused({ jwksUri: scheme });
        refused({ introspectionUri: scheme });
        refused({ tokenUri: scheme });
        refused({ endSessionsUriTemplate: `${scheme}/users/{subject}/logout` });
    }
});

test('the end-sessions address carries the subject once, in its path', () => {
    // In the host, a subject would choose where the call goes; twice, which one is the
    // subject is left to whoever reads the address next; absent, every subject's call
    // would end the same sessions.
    refused({ endSessionsUriTemplate: 'https://identity.example/admin/users/logout' });
    refused({ endSessionsUriTemplate: 'https://identity.example/admin/{subject}/{subject}/logout' });
    refused({ endSessionsUriTemplate: 'https://{subject}.identity.example/logout' });
    refused({ endSessionsUriTemplate: 'https://identity.example/admin/users/{subject}/logout?all=1' });
    refused({ endSessionsUriTemplate: 'https://identity.example/admin/users/logout#{subject}' });
    assert.equal(defineOidcVerifierConfiguration(VALID).endSessionsUriTemplate, PROVIDER_FIELDS.endSessionsUriTemplate);
});

test('the end-sessions address carries the subject as a whole segment of its path, read off the template\'s structure', () => {
    // Two templates a check of a sentinel in the filled path would accept: the host, behind a static segment equal to the
    // sentinel; and the subject beside a character of its segment, `%{subject}`, which the subject `2e` makes a dot segment
    // a URL resolves away.
    const segment = (template: string) => assert.throws(() => defineOidcVerifierConfiguration({ ...VALID, endSessionsUriTemplate: template }),
        (error: unknown) => error instanceof AuthServerConfigurationError && error.message.includes('as a whole segment of its path'), template);
    segment('https://{subject}/subject-placeholder-probe');
    segment('https://test.identity.example/users/%{subject}/logout');
    // The class: in the query and in the fragment; a prefix or a suffix in its segment; beside an encoded slash or a
    // backslash, which a URL reads as a slash; in the authority's other parts.
    for (const template of [
        'https://identity.example/admin/users/logout?subject={subject}', 'https://identity.example/admin/users/logout?{subject}',
        'https://identity.example/admin/users/logout#/{subject}', 'https://identity.example/admin/users/{subject}#/',
        'https://identity.example/admin/users/x{subject}/logout', 'https://identity.example/admin/users/{subject}x/logout',
        'https://identity.example/admin/users/{subject}x', 'https://identity.example/admin/users/{subject}.json',
        'https://identity.example/admin/users/%2F{subject}/logout', 'https://identity.example/admin/users/{subject}%2F/logout',
        'https://identity.example/admin/users\\{subject}/logout', 'https://identity.example/admin/users/{subject}\\logout',
        'https://identity.example{subject}/logout', 'https://identity.example:{subject}/logout', 'https://{subject}@identity.example/logout',
        'https://identity.example/admin/users/?{subject}', 'https://identity.example/admin/users/{subject}?',
    ]) segment(template);
    // Twice is refused, as above, and a template that is no https URL before the placeholder is refused for it.
    refused({ endSessionsUriTemplate: 'https://identity.example/users/{subject}/sessions/{subject}' });
    assert.throws(() => defineOidcVerifierConfiguration({ ...VALID, endSessionsUriTemplate: 'http://identity.example/users/{subject}/logout' }),
        (error: unknown) => error instanceof AuthServerConfigurationError && error.message.includes('must be https'));
    // The permission: the subject a whole segment, in the middle of the path or at its end, and the `%{subject}` one above
    // without its `%`.
    for (const template of ['https://identity.example/admin/users/{subject}/logout', 'https://identity.example/admin/users/{subject}',
        'https://identity.example/{subject}/logout', 'https://test.identity.example/users/{subject}/logout']) {
        assert.equal(defineOidcVerifierConfiguration({ ...VALID, endSessionsUriTemplate: template }).endSessionsUriTemplate, template, template);
    }
});

test('the end-sessions address is written as a URL writes it, or refused at start-up, not at the first logout', () => {
    // A default port, a host in capitals, a character the URL encodes, a dot segment: each is an address a URL rewrites,
    // and so not the one a reader of the configuration sees.
    for (const template of ['https://identity.example:443/admin/users/{subject}/logout', 'https://Identity.Example/admin/users/{subject}/logout',
        'https://identity.example/admin/réalm/users/{subject}/logout', 'https://identity.example/admin/./users/{subject}/logout',
        'https://identity.example/admin/realm one/users/{subject}/logout']) {
        assert.throws(() => defineOidcVerifierConfiguration({ ...VALID, endSessionsUriTemplate: template }),
            (error: unknown) => error instanceof AuthServerConfigurationError && error.message.includes('as a URL writes it'), template);
    }
    // The permission: the same addresses written as a URL writes them.
    for (const template of ['https://identity.example/admin/users/{subject}/logout', 'https://identity.example:8443/admin/users/{subject}/logout',
        'https://identity.example/admin/r%C3%A9alm/users/{subject}/logout']) {
        assert.equal(defineOidcVerifierConfiguration({ ...VALID, endSessionsUriTemplate: template }).endSessionsUriTemplate, template);
    }
});

test('no address carries a user or a password: refused at start-up, since the platform\'s fetch builds no request from one', () => {
    // A template with userinfo let through at start-up would fail every logout everywhere as termination_unavailable, the
    // request refused as it is built. Each address the port calls, and the issuer.
    const credentials = (error: unknown) => error instanceof AuthServerConfigurationError && error.message.includes('no user and no password');
    for (const [field, value] of [
        ['endSessionsUriTemplate', 'https://TEST-user:TEST-pw@test.identity.example/users/{subject}/logout'],
        ['endSessionsUriTemplate', 'https://TEST-user@test.identity.example/users/{subject}/logout'],
        ['introspectionUri', 'https://TEST-user:TEST-pw@identity.example/oidc/introspect'],
        ['tokenUri', 'https://:TEST-pw@identity.example/oidc/token'],
        ['jwksUri', 'https://TEST-user@identity.example/oidc/keys'],
        ['issuer', 'https://TEST-user@identity.example/oidc'],
    ] as const) {
        assert.throws(() => defineOidcVerifierConfiguration({ ...VALID, [field]: value }), credentials, `${field}: ${value}`);
    }
    // The permission: the same addresses with no userinfo.
    assert.doesNotThrow(() => defineOidcVerifierConfiguration({ ...VALID, endSessionsUriTemplate: 'https://test.identity.example/users/{subject}/logout' }));
});

test('a template a URL writes otherwise is refused with what the URL makes of it, the subject\'s segment resolved away among them', () => {
    // The refusal shows what the URL writes, never a corrected template guessed back from it: where the URL resolves the
    // placeholder's own segment away, such a guess drops a segment.
    const said = (template: string) => {
        try {
            defineOidcVerifierConfiguration({ ...VALID, endSessionsUriTemplate: template });
        } catch (error) {
            assert.ok(error instanceof AuthServerConfigurationError);
            return error.message;
        }
        assert.fail(`accepted: ${template}`);
    };
    assert.match(said('https://test.identity.example/users/{subject}/../logout'), /as a URL writes it: .*a URL writes https:\/\/test\.identity\.example\/users\/logout$/);
    assert.match(said('https://test.identity.example/users/{subject}/%2e%2e/logout'), /a URL writes https:\/\/test\.identity\.example\/users\/logout$/);
    assert.match(said('https://identity.example:443/admin/users/{subject}/logout'), /a URL writes https:\/\/identity\.example\/admin\/users\/subject\/logout$/);
});

test('the token age has a ceiling, and defaults to the provider\'s ten minutes', () => {
    assert.equal(CONFIGURATION_DEFAULTS.maxTokenAgeSeconds, 600);
    assert.equal(MAX_TOKEN_AGE_SECONDS_MAX, 3600);
    assert.equal(defineOidcVerifierConfiguration({ ...VALID, maxTokenAgeSeconds: 3600 }).maxTokenAgeSeconds, 3600);
    refused({ maxTokenAgeSeconds: MAX_TOKEN_AGE_SECONDS_MAX + 1 });
    refused({ maxTokenAgeSeconds: 0 });
    refused({ maxTokenAgeSeconds: 1.5 });
});

test('the client\'s secret is in no serialisation of the configuration, and in no refusal', () => {
    // A configuration reaches places nobody audits: a JSON.stringify in an error report,
    // an inspection in a crash dump. The secret is not a property, so neither can carry it.
    const configuration = defineOidcVerifierConfiguration(VALID);
    assert.equal(JSON.stringify(configuration).includes(PROVIDER_FIELDS.clientSecret), false);
    assert.equal(inspect(configuration, { depth: 10, showHidden: true }).includes(PROVIDER_FIELDS.clientSecret), false);
    assert.match(JSON.stringify(configuration), /"client":\{"id":"genesysbrain-core"\}/);
    // The positive control: the same scans see a secret that IS a property.
    assert.equal(JSON.stringify({ secret: PROVIDER_FIELDS.clientSecret }).includes(PROVIDER_FIELDS.clientSecret), true);
    for (const secret of [' padded-secret', 'padded-secret ']) {
        assert.throws(() => defineOidcVerifierConfiguration({ ...VALID, clientSecret: secret }),
            (error: unknown) => error instanceof AuthServerConfigurationError && !error.message.includes('padded-secret'));
    }
});

test('a configuration validated before passes through again, and keeps its client', () => {
    // The composition this stands for: a configuration read from the environment, handed to constructors that validate it again.
    const once = defineOidcVerifierConfiguration(VALID);
    const twice = defineOidcVerifierConfiguration(once);
    assert.equal(twice.client, once.client);
    assert.ok(createTokenVerifier(once));
    assert.ok(createSessionTerminator(once));
    // Credentials this file did not build are refused, whatever their shape.
    assert.throws(() => defineOidcVerifierConfiguration({ ...once, client: { id: 'genesysbrain-core' } } as never),
        AuthServerConfigurationError);
});

test('an issuer carrying a query or a fragment is refused', () => {
    // OIDC Core says an issuer identifier has neither. Accepting one here would mean
    // comparing against a string the provider cannot have published.
    refused({ issuer: 'https://identity.example/oidc?tenant=1' });
    refused({ issuer: 'https://identity.example/oidc#frag' });
    // A key-set URI is an ordinary URL and may carry a query.
    assert.ok(defineOidcVerifierConfiguration({ ...VALID, jwksUri: 'https://identity.example/keys?v=2' }));
});

test('HMAC and none cannot be configured at all', () => {
    // The algorithm-confusion defence in its strongest form: not "rejected during
    // verification" but absent from the table, so unrepresentable.
    for (const algorithm of ['none', 'HS256', 'HS384', 'HS512', 'NONE', 'rs256', 'EdDSA', '']) {
        refused({ algorithms: [algorithm] });
    }
    assert.equal(SUPPORTED_ALGORITHMS.includes('HS256' as never), false);
    assert.equal(SUPPORTED_ALGORITHMS.includes('none' as never), false);
});

test('an empty or absent algorithm list is refused', () => {
    // An empty allowlist accepts nothing; an ABSENT one would accept whatever the token
    // asked for, which is why there is no default.
    refused({ algorithms: [] });
    refused({ algorithms: undefined });
    refused({ algorithms: 'RS256' });
});

test('an algorithm listed twice is refused', () => {
    refused({ algorithms: ['RS256', 'RS256'] });
});

test('every supported algorithm is configurable', () => {
    for (const algorithm of SUPPORTED_ALGORITHMS) {
        assert.deepEqual(
            defineOidcVerifierConfiguration({ ...VALID, algorithms: [algorithm] }).algorithms,
            [algorithm],
        );
    }
});

test('the clock tolerance has a ceiling', () => {
    assert.equal(CLOCK_SKEW_SECONDS_MAX, 60);
    assert.equal(
        defineOidcVerifierConfiguration({ ...VALID, clockSkewSeconds: CLOCK_SKEW_SECONDS_MAX })
            .clockSkewSeconds,
        60,
    );
    refused({ clockSkewSeconds: CLOCK_SKEW_SECONDS_MAX + 1 });
    refused({ clockSkewSeconds: -1 });
    refused({ clockSkewSeconds: 1.5 });
    refused({ clockSkewSeconds: Number.NaN });
    refused({ clockSkewSeconds: Number.POSITIVE_INFINITY });
});

test('the key-set freshness bound has a ceiling', () => {
    // This number is the whole of the guarantee about how long a key the provider has
    // retired still verifies here, so it is bounded rather than merely defaulted.
    assert.equal(KEY_SET_FRESH_SECONDS_MAX, 600);
    refused({ keySetFreshSeconds: KEY_SET_FRESH_SECONDS_MAX + 1 });
    refused({ keySetFreshSeconds: 0 });
    refused({ keySetFreshSeconds: -1 });
});

test('the refetch cooldown has a floor as well as a ceiling', () => {
    // A floor, because a cooldown of zero turns every forged key id into an outbound
    // request to the provider from an unauthenticated endpoint.
    refused({ keySetRefetchCooldownSeconds: 0 });
    refused({ keySetRefetchCooldownSeconds: KEY_SET_REFETCH_COOLDOWN_SECONDS_MAX + 1 });
    assert.equal(
        defineOidcVerifierConfiguration({ ...VALID, keySetRefetchCooldownSeconds: 1 })
            .keySetRefetchCooldownSeconds,
        1,
    );
});

test('the verifier cannot be built around an unvalidated configuration', () => {
    // The published constructor re-validates, so a hand-built object that was cast into
    // the configuration type does not get past it either.
    assert.throws(() => createTokenVerifier({ ...VALID, issuer: 'http://identity.example' }),
        AuthServerConfigurationError);
    assert.throws(() => createTokenVerifier({ ...VALID, algorithms: ['HS256'] }),
        AuthServerConfigurationError);
    assert.throws(() => createSessionTerminator({ ...VALID, tokenUri: 'http://identity.example/token' }),
        AuthServerConfigurationError);
});

// ---------------------------------------------------------------------------
// The environment. A pure function over a record, so the real one is exercised
// rather than a copy of it.
// ---------------------------------------------------------------------------

const ENVIRONMENT = {
    GENESYSBRAIN_OIDC_ISSUER: 'https://identity.example/oidc',
    GENESYSBRAIN_OIDC_AUDIENCE: 'genesysbrain-core',
    GENESYSBRAIN_OIDC_JWKS_URI: 'https://identity.example/oidc/keys',
    GENESYSBRAIN_OIDC_ALGORITHMS: 'RS256, ES256',
    GENESYSBRAIN_OIDC_INTROSPECTION_URI: PROVIDER_FIELDS.introspectionUri,
    GENESYSBRAIN_OIDC_TOKEN_URI: PROVIDER_FIELDS.tokenUri,
    GENESYSBRAIN_OIDC_END_SESSIONS_URI_TEMPLATE: PROVIDER_FIELDS.endSessionsUriTemplate,
    GENESYSBRAIN_OIDC_CLIENT_ID: PROVIDER_FIELDS.clientId,
    GENESYSBRAIN_OIDC_CLIENT_SECRET: PROVIDER_FIELDS.clientSecret,
};

/** Every variable with no default: the strings and the algorithm list. */
const REQUIRED = ['issuer', 'audience', 'jwksUri', 'algorithms', 'introspectionUri', 'tokenUri',
    'endSessionsUriTemplate', 'clientId', 'clientSecret'] as const;

test('a complete environment produces a configuration', () => {
    const config = oidcVerifierConfigurationFromEnvironment(ENVIRONMENT);
    assert.deepEqual(config.algorithms, ['RS256', 'ES256']);
    assert.equal(config.issuer, ENVIRONMENT.GENESYSBRAIN_OIDC_ISSUER);
    assert.equal(config.clockSkewSeconds, 0);
});

test('a missing or empty variable is refused, never defaulted', () => {
    for (const name of REQUIRED.map((field) => CONFIGURATION_ENVIRONMENT[field])) {
        const partial: Record<string, string | undefined> = { ...ENVIRONMENT };
        delete partial[name];
        assert.throws(() => oidcVerifierConfigurationFromEnvironment(partial),
            AuthServerConfigurationError, `${name} should be required`);
        assert.throws(() => oidcVerifierConfigurationFromEnvironment({ ...ENVIRONMENT, [name]: '' }),
            AuthServerConfigurationError, `${name} should not accept an empty value`);
    }
});

// @lesson -- a refusal named its field in its message alone, which shows the value too: a start that names the setting, and never what it
// held, reads the field.
test('a refusal names its field apart from its message: the variable where the environment is read, the field of the configuration otherwise', () => {
    const fieldOf = (make: () => unknown): string => {
        try {
            make();
        } catch (error) {
            assert.ok(error instanceof AuthServerConfigurationError && error.message.startsWith(`${error.field} `), String(error));
            return error.field;
        }
        throw new Error('not refused');
    };
    for (const field of REQUIRED) {
        const name = CONFIGURATION_ENVIRONMENT[field];
        assert.equal(fieldOf(() => oidcVerifierConfigurationFromEnvironment({ ...ENVIRONMENT, [name]: '' })), name);
    }
    for (const [field, value] of [['issuer', 'http://identity.example'], ['jwksUri', 'nowhere'], ['tokenUri', 'https://a:b@identity.example'], ['algorithms', 'none'],
        ['endSessionsUriTemplate', 'https://identity.example/logout'], ['maxTokenAgeSeconds', '3601']] as const) {
        assert.equal(fieldOf(() => oidcVerifierConfigurationFromEnvironment({ ...ENVIRONMENT, [CONFIGURATION_ENVIRONMENT[field]]: value })), field);
    }
    assert.equal(fieldOf(() => oidcVerifierConfigurationFromEnvironment({ ...ENVIRONMENT, [CONFIGURATION_ENVIRONMENT.clockSkewSeconds]: '1s' })), CONFIGURATION_ENVIRONMENT.clockSkewSeconds);
});

test('a number that is almost a number is refused', () => {
    // parseInt would read 30 out of "30s" and discard the rest, which is a tolerance
    // nobody wrote down. "5m" would silently become five seconds.
    for (const bad of ['30s', '5m', 'ten', '1e3', '-1', '1.5', ' 30']) {
        assert.throws(
            () => oidcVerifierConfigurationFromEnvironment({
                ...ENVIRONMENT, GENESYSBRAIN_OIDC_CLOCK_SKEW_SECONDS: bad,
            }),
            AuthServerConfigurationError,
            `${bad} should be refused`,
        );
    }
    assert.equal(
        oidcVerifierConfigurationFromEnvironment({
            ...ENVIRONMENT, GENESYSBRAIN_OIDC_CLOCK_SKEW_SECONDS: '30',
        }).clockSkewSeconds,
        30,
    );
});

test('the environment is named with this project prefix and nothing else', () => {
    // A name is a contract with whoever writes the deployment manifest, so it is
    // asserted rather than described.
    assert.deepEqual(CONFIGURATION_ENVIRONMENT, {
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
    });
    // Every key of the configuration is read from a variable, and no variable reads nothing.
    assert.deepEqual(Object.keys(CONFIGURATION_ENVIRONMENT).length, REQUIRED.length + 4);
});
