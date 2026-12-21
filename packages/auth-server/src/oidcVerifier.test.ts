// @lesson — the seven ways a JWT verifier is silently wrong, each one minted and refused.
//
// Every case here is a forgery a real identity provider cannot produce: expired, minted
// for another audience, issued by another issuer, `alg` rewritten, `kid` unknown, signed
// with a key that is not published. A provider only issues correct tokens, so the
// correct ones prove nothing — these are what prove the verifier.
//
// Each test names the defence it would catch being removed. That mapping is the point:
// a suite that stays green when the defence is deleted describes the code instead of
// pinning it.

import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { TOKEN_REJECTION_REASONS, TokenRejected, type TokenRejectionReason } from './errors.ts';
import {
    CLAIM_VALIDATION_CODE, JOSE_ERROR_REASONS, createOidcTokenVerifier, type TokenVerifier,
} from './oidcVerifier.ts';
import { SUPPORTED_ALGORITHMS, type SigningAlgorithm } from './signingAlgorithms.ts';
import {
    generateSigningKey, keySetDocument, mintHmacToken, mintToken,
    mintTokenSignedByAnotherKey, mintUnsignedToken, publicKeyBytes,
    type JsonObject, type SigningKeyFixture,
} from './testing/hostileTokens.ts';
import {
    movableClock, scriptedKeySetEndpoint, type MovableClock, type ScriptedKeySetEndpoint,
} from './testing/keySetHarness.ts';
import { PROVIDER_FIELDS } from './testing/providerConfiguration.ts';

const ISSUER = 'https://identity.example/oidc';
const AUDIENCE = 'genesysbrain-core';
const JWKS_URI = 'https://identity.example/oidc/keys';

/** A fixed instant. No test here reads a wall clock, so none of them can be flaky. */
const NOW_MS = 1_760_000_000_000;
const NOW_SECONDS = NOW_MS / 1000;

/** RSA key generation is the slow part, so the default key is generated once. */
let sharedKey: SigningKeyFixture | null = null;
async function defaultKey(): Promise<SigningKeyFixture> {
    sharedKey ??= await generateSigningKey('RS256', 'key-one');
    return sharedKey;
}

function validClaims(overrides: JsonObject = {}): JsonObject {
    return {
        iss: ISSUER,
        aud: AUDIENCE,
        sub: 'subject-one',
        iat: NOW_SECONDS - 10,
        nbf: NOW_SECONDS - 10,
        exp: NOW_SECONDS + 300,
        ...overrides,
    };
}

type Harness = {
    readonly key: SigningKeyFixture;
    readonly clock: MovableClock;
    readonly endpoint: ScriptedKeySetEndpoint;
    readonly verifier: TokenVerifier;
};

async function harness(options: {
    readonly key?: SigningKeyFixture;
    readonly document?: unknown;
    readonly algorithms?: readonly string[];
    readonly clockSkewSeconds?: number;
    readonly keySetFreshSeconds?: number;
    readonly keySetRefetchCooldownSeconds?: number;
} = {}): Promise<Harness> {
    const key = options.key ?? await defaultKey();
    const clock = movableClock(NOW_MS);
    // `in`, not `??`: a test that serves `null` as the key-set document means it, and a
    // nullish default would serve a valid document in its place, the token then accepted.
    const endpoint = scriptedKeySetEndpoint(
        'document' in options ? options.document : keySetDocument(key),
    );
    const verifier = createOidcTokenVerifier({
        ...PROVIDER_FIELDS,
        issuer: ISSUER,
        audience: AUDIENCE,
        jwksUri: JWKS_URI,
        algorithms: options.algorithms ?? [key.algorithm],
        clockSkewSeconds: options.clockSkewSeconds ?? 0,
        keySetFreshSeconds: options.keySetFreshSeconds ?? 300,
        keySetRefetchCooldownSeconds: options.keySetRefetchCooldownSeconds ?? 30,
    }, { transport: endpoint.transport, now: clock.now });
    return { key, clock, endpoint, verifier };
}

async function expectRefusal(
    attempt: Promise<unknown>,
    reason: TokenRejectionReason,
): Promise<TokenRejected> {
    let caught: unknown;
    try {
        await attempt;
    } catch (error: unknown) {
        caught = error;
    }
    assert.ok(caught !== undefined, `the token was ACCEPTED; expected a refusal with reason ${reason}`);
    assert.ok(caught instanceof TokenRejected, `expected TokenRejected, got ${String(caught)}`);
    assert.equal(caught.reason, reason);
    return caught;
}

// ---------------------------------------------------------------------------
// The happy path, so that every refusal below is a refusal of something and not
// a verifier that refuses everything.
// ---------------------------------------------------------------------------

test('a conforming token yields the subject and nothing else', async () => {
    const h = await harness();
    const token = await mintToken(h.key, validClaims({ email: 'person@example.com', email_verified: true }));
    const subject = await h.verifier.verify(token);
    assert.deepEqual(subject, { subject: 'subject-one', email: 'person@example.com', emailVerified: true });
    assert.deepEqual(Object.keys(subject).sort(), ['email', 'emailVerified', 'subject']);
});

test('a verified subject cannot be edited after the fact', async () => {
    // `readonly` is erased at run time, so without a freeze the port's type is a promise
    // the runtime does not keep: `subject.subject = someoneElse` would type-check at
    // every read site and silently change who the request is.
    const h = await harness();
    const subject = await h.verifier.verify(await mintToken(h.key, validClaims({ email: 'a@b.example' })));
    assert.equal(Object.isFrozen(subject), true);
    assert.throws(() => {
        (subject as { subject: string }).subject = 'someone-else';
    }, TypeError);
    assert.throws(() => {
        (subject as { extra?: string }).extra = 'injected';
    }, TypeError);
    assert.equal(subject.subject, 'subject-one');
});

test('a claim the provider did not send is absent, not false', async () => {
    const h = await harness();
    const subject = await h.verifier.verify(await mintToken(h.key, validClaims()));
    assert.deepEqual(subject, { subject: 'subject-one' });
    assert.equal('emailVerified' in subject, false);
});

test('every supported algorithm verifies end to end', async () => {
    // Also proves the kty/crv table in signingAlgorithms.ts: a wrong row would make the
    // key set hold no pair for that algorithm and the token would be refused.
    for (const algorithm of SUPPORTED_ALGORITHMS) {
        const key = await generateSigningKey(algorithm, `key-${algorithm}`);
        const h = await harness({ key });
        const subject = await h.verifier.verify(await mintToken(key, validClaims()));
        assert.equal(subject.subject, 'subject-one', `algorithm ${algorithm}`);
    }
});

// ---------------------------------------------------------------------------
// TRAP 1 — fail-open. A key set that cannot be fetched must refuse, never proceed
// "unverified". Defence: createKeySet has no branch that returns without a key.
// ---------------------------------------------------------------------------

test('a key set that cannot be fetched refuses the token', async () => {
    const h = await harness();
    h.endpoint.failWith(new Error('connect ECONNREFUSED'));
    await expectRefusal(h.verifier.verify(await mintToken(h.key, validClaims())), 'key_set_unavailable');
});

test('a key set that is not a document refuses the token', async () => {
    for (const document of [null, 42, 'keys', {}, { keys: {} }, { keys: [] }, { keys: [{}] }]) {
        const h = await harness({ document });
        await expectRefusal(
            h.verifier.verify(await mintToken(h.key, validClaims())),
            'key_set_unavailable',
        );
    }
});

test('a failed refresh does not fall back on the stale key set it already had', async () => {
    // The fail-open shape with a second face: the fetch fails, but something usable is
    // in memory, so the verifier uses it. A cached key set past its freshness bound is
    // of unknown current validity — the provider may have retired it an hour ago.
    const h = await harness({ keySetFreshSeconds: 60 });
    await h.verifier.verify(await mintToken(h.key, validClaims()));
    h.clock.advanceSeconds(61);
    h.endpoint.failWith(new Error('504'));
    await expectRefusal(
        h.verifier.verify(await mintToken(h.key, validClaims({ exp: NOW_SECONDS + 3600 }))),
        'key_set_unavailable',
    );
});

test('a provider blip is not latched: the next call fetches again', async () => {
    // @lesson — an in-flight promise cleared only on success hands the FIRST failure to
    // every later caller forever, and a transient 504 becomes an outage that only a
    // restart ends: the slot is cleared however the attempt settles.
    const h = await harness();
    h.endpoint.failWith(new Error('504'));
    await expectRefusal(h.verifier.verify(await mintToken(h.key, validClaims())), 'key_set_unavailable');
    h.endpoint.serve(keySetDocument(h.key));
    const subject = await h.verifier.verify(await mintToken(h.key, validClaims()));
    assert.equal(subject.subject, 'subject-one');
});

// ---------------------------------------------------------------------------
// TRAP 2 — the issuer comes from configuration, never from the token. Defence: the
// `issuer` option, and a jwksUri that is never derived from a claim.
// ---------------------------------------------------------------------------

test('a token from another issuer is refused', async () => {
    const h = await harness();
    const token = await mintToken(h.key, validClaims({ iss: 'https://evil.example' }));
    await expectRefusal(h.verifier.verify(token), 'issuer_mismatch');
});

test('the key set is fetched from the configured URI, whatever the PAYLOAD says', async () => {
    // If the issuer in the payload could choose the key-set address, the attacker would
    // choose the signing key and every other check would be theatre: the assertion is on
    // what the transport was ASKED for. It covers less than it seems: the payload is not
    // parsed until the key has been chosen, so no implementation could follow these claims.
    // The HEADER is the position that can choose a key, and it is the test below.
    const h = await harness();
    const token = await mintToken(h.key, validClaims({
        iss: 'https://evil.example',
        jku: 'https://evil.example/keys',
        jwks_uri: 'https://evil.example/keys',
    }));
    await expectRefusal(h.verifier.verify(token), 'issuer_mismatch');
    assert.deepEqual([...new Set(h.endpoint.requestedUris())], [JWKS_URI]);
});

test('a header cannot redirect the key lookup or supply the key itself', async () => {
    // @lesson — the defence here is the ABSENCE of a key resolver, which a mutation census
    // cannot reach: a key set resolved from `header.jku`, or `header.jwk` imported, would
    // accept a token signed by a key the attacker published, so the absence is tested from
    // the token side. The attacker's real key pair is published under the SAME key id as the
    // honest provider's, the strongest form: if the lookup followed the header, it would verify.
    const h = await harness();
    const attacker = await generateSigningKey('RS256', 'key-one');

    // Load the honest key set first, so the assertion on what was fetched is about this
    // token rather than about a cold cache.
    await h.verifier.verify(await mintToken(h.key, validClaims()));
    const fetchedBefore = h.endpoint.callCount();

    for (const header of [
        { jku: 'https://evil.example/keys' },
        { jwk: attacker.publicJwk },
        { x5u: 'https://evil.example/cert' },
    ]) {
        const forged = await mintToken(attacker, validClaims({ sub: 'any-subject-i-like' }), header);
        await expectRefusal(h.verifier.verify(forged), 'key_material_in_header');
    }

    // `x5c` and `x5t` are accepted on purpose — they identify or certify a key instead of
    // redirecting the lookup — so the proof for them is that the attacker's signature
    // still fails against the published key.
    for (const header of [{ x5c: ['MIIBfake'] }, { x5t: 'fake-thumbprint' }]) {
        const forged = await mintToken(attacker, validClaims({ sub: 'any-subject-i-like' }), header);
        await expectRefusal(h.verifier.verify(forged), 'invalid_signature');
    }

    assert.deepEqual([...new Set(h.endpoint.requestedUris())], [JWKS_URI]);
    assert.equal(h.endpoint.callCount(), fetchedBefore, 'no header may cause a fetch of its own');
});

test('an issuer that differs only by a trailing slash is refused', async () => {
    // Byte for byte, deliberately. Normalising would be guessing at what the provider
    // publishes, and the loud failure is cheaper than the quiet guess.
    const h = await harness();
    await expectRefusal(
        h.verifier.verify(await mintToken(h.key, validClaims({ iss: `${ISSUER}/` }))),
        'issuer_mismatch',
    );
});

// ---------------------------------------------------------------------------
// TRAP 3 — algorithm confusion. Defence: signingAlgorithms.ts (the table), the
// configured allowlist, and `algorithms: [algorithm]` pinned to the selected pair.
// ---------------------------------------------------------------------------

test('alg none with an empty signature is refused', async () => {
    const h = await harness();
    await expectRefusal(h.verifier.verify(mintUnsignedToken(validClaims())), 'malformed_token');
});

test('alg none with a non-empty signature segment is refused', async () => {
    const h = await harness();
    const unsigned = mintUnsignedToken(validClaims());
    await expectRefusal(h.verifier.verify(`${unsigned}AA`), 'unsupported_algorithm');
});

test('HS256 signed with the published RSA modulus is refused', async () => {
    // The classic confusion: the public key is published, so if the token's header can
    // say "this is an HMAC secret", the attacker signs their own tokens.
    const h = await harness();
    const forged = await mintHmacToken(publicKeyBytes(h.key), validClaims(), { kid: h.key.keyId });
    await expectRefusal(h.verifier.verify(forged), 'unsupported_algorithm');
});

test('an algorithm outside the configured allowlist is refused', async () => {
    const h = await harness({ algorithms: ['RS256'] });
    const token = await mintToken(h.key, validClaims(), { alg: 'RS512' });
    await expectRefusal(h.verifier.verify(token), 'unsupported_algorithm');
});

test('an algorithm the key cannot carry has no pair to select', async () => {
    // ES256 is configured and the published key is RSA, so no (key id, algorithm) pair
    // exists. The refusal comes from the absence of a pair, not from a comparison.
    const h = await harness({ algorithms: ['RS256', 'ES256'] });
    const token = await mintToken(h.key, validClaims(), { alg: 'ES256' });
    await expectRefusal(h.verifier.verify(token), 'unknown_signing_key');
});

// ---------------------------------------------------------------------------
// TRAP 4 — the audience. A token the same provider minted for another service is a
// valid token. Defence: the `audience` option.
// ---------------------------------------------------------------------------

test('a token minted by this issuer for another service is refused', async () => {
    const h = await harness();
    const token = await mintToken(h.key, validClaims({ aud: 'some-other-service' }));
    await expectRefusal(h.verifier.verify(token), 'audience_mismatch');
});

test('an absent or empty audience is refused', async () => {
    const h = await harness();
    const noAudience = validClaims();
    delete noAudience.aud;
    await expectRefusal(h.verifier.verify(await mintToken(h.key, noAudience)), 'audience_mismatch');
    await expectRefusal(
        h.verifier.verify(await mintToken(h.key, validClaims({ aud: [] }))),
        'audience_mismatch',
    );
});

test('an audience array that contains this service is accepted', async () => {
    // RFC 7519 allows the array form, and a provider that serves several services uses
    // it. Refusing it would be a correctness bug dressed as strictness.
    const h = await harness();
    const token = await mintToken(h.key, validClaims({ aud: ['other-service', AUDIENCE] }));
    assert.equal((await h.verifier.verify(token)).subject, 'subject-one');
});

// ---------------------------------------------------------------------------
// TRAP 5 — clock skew. Defence: `clockTolerance`, and the ceiling in configuration.ts.
// ---------------------------------------------------------------------------

test('an expired token is refused with no tolerance configured', async () => {
    const h = await harness();
    const token = await mintToken(h.key, validClaims({ exp: NOW_SECONDS - 1 }));
    await expectRefusal(h.verifier.verify(token), 'expired');
});

test('the configured tolerance is exactly the tolerance, to the second', async () => {
    // Both edges, so the number is pinned instead of being "roughly a few seconds". The
    // window is half-open, measured rather than assumed: a token is accepted while
    // `exp > now - tolerance`, so a 30-second tolerance keeps a token alive for 29
    // seconds past expiry and not 30. Guessing it the other way round is how a suite
    // ends up asserting a bound the code does not have.
    const inside = await harness({ clockSkewSeconds: 30 });
    assert.equal(
        (await inside.verifier.verify(await mintToken(inside.key, validClaims({ exp: NOW_SECONDS - 29 })))).subject,
        'subject-one',
    );
    const atTheEdge = await harness({ clockSkewSeconds: 30 });
    await expectRefusal(
        atTheEdge.verifier.verify(await mintToken(atTheEdge.key, validClaims({ exp: NOW_SECONDS - 30 }))),
        'expired',
    );
});

test('a token not yet valid is refused', async () => {
    const h = await harness();
    const token = await mintToken(h.key, validClaims({ nbf: NOW_SECONDS + 60 }));
    await expectRefusal(h.verifier.verify(token), 'not_yet_valid');
});

test('a token with no exp is refused', async () => {
    // MEASURED against jose 6.2.12 before this check existed: a token with no `exp`
    // verified clean. Nothing in RFC 7519 makes `exp` mandatory, so the library is not
    // wrong — the policy is ours, and without it the token never expires.
    const h = await harness();
    const claims = validClaims();
    delete claims.exp;
    await expectRefusal(h.verifier.verify(await mintToken(h.key, claims)), 'missing_required_claim');
});

// ---------------------------------------------------------------------------
// TRAP 6 — key rotation and cache staleness, both directions.
// ---------------------------------------------------------------------------

test('a rotated key is picked up without a restart', async () => {
    const h = await harness({ keySetFreshSeconds: 300, keySetRefetchCooldownSeconds: 30 });
    await h.verifier.verify(await mintToken(h.key, validClaims()));
    assert.equal(h.endpoint.callCount(), 1);

    const rotated = await generateSigningKey('RS256', 'key-two');
    h.endpoint.serve(keySetDocument(rotated));
    h.clock.advanceSeconds(31);

    const subject = await h.verifier.verify(await mintToken(rotated, validClaims()));
    assert.equal(subject.subject, 'subject-one');
    assert.equal(h.endpoint.callCount(), 2, 'the unknown key id must have triggered one refetch');
});

test('a retired key stops verifying once the freshness bound has passed', async () => {
    // The other direction, and the one with teeth: this bound IS the guarantee about how
    // long a key the provider has withdrawn still works here.
    const h = await harness({ keySetFreshSeconds: 60 });
    const stillValid = validClaims({ exp: NOW_SECONDS + 3600 });
    await h.verifier.verify(await mintToken(h.key, stillValid));

    const replacement = await generateSigningKey('RS256', 'key-two');
    h.endpoint.serve(keySetDocument(replacement));

    // Inside the bound the withdrawn key still verifies. That is the declared cost, so
    // it is asserted rather than left as a surprise.
    h.clock.advanceSeconds(59);
    assert.equal((await h.verifier.verify(await mintToken(h.key, stillValid))).subject, 'subject-one');

    h.clock.advanceSeconds(2);
    await expectRefusal(h.verifier.verify(await mintToken(h.key, stillValid)), 'unknown_signing_key');
});

test('a clock that steps backwards does not extend the cache window', async () => {
    const h = await harness({ keySetFreshSeconds: 60 });
    await h.verifier.verify(await mintToken(h.key, validClaims()));
    const replacement = await generateSigningKey('RS256', 'key-two');
    h.endpoint.serve(keySetDocument(replacement));

    h.clock.setMilliseconds(NOW_MS - 10 * 60 * 1000);
    await expectRefusal(
        h.verifier.verify(await mintToken(h.key, validClaims({ exp: NOW_SECONDS - 300 }))),
        'unknown_signing_key',
    );
    assert.equal(h.endpoint.callCount(), 2, 'a negative age must count as stale and force a refresh');
});

test('the refetch cooldown is exactly the configured number of seconds', async () => {
    // @lesson — attempts made at the SAME instant cannot tell a cooldown read a hundred
    // times too short from the configured one, so both edges are walked with the clock.
    // The number matters in both directions. Too short and a header carrying a random key
    // id buys an attacker one outbound request to the provider per token, from an
    // unauthenticated endpoint. Too long and a real key rotation stays broken.
    const cooldown = 30;
    const h = await harness({ keySetRefetchCooldownSeconds: cooldown, keySetFreshSeconds: 600 });
    await h.verifier.verify(await mintToken(h.key, validClaims()));
    assert.equal(h.endpoint.callCount(), 1);

    const unknown = await generateSigningKey('RS256', 'key-unknown');
    const attempt = async (): Promise<void> => {
        await expectRefusal(
            h.verifier.verify(await mintToken(unknown, validClaims())),
            'unknown_signing_key',
        );
    };

    // One second short of the bound: no refetch, however many times it is asked.
    h.clock.advanceSeconds(cooldown - 1);
    for (let i = 0; i < 5; i += 1) await attempt();
    assert.equal(h.endpoint.callCount(), 1, `nothing refetches before ${cooldown}s have passed`);

    // One second later, exactly one.
    h.clock.advanceSeconds(1);
    await attempt();
    assert.equal(h.endpoint.callCount(), 2, 'one refetch, because the cooldown had elapsed');

    // And the window reopens from the attempt, not from the first fetch.
    h.clock.advanceSeconds(cooldown - 1);
    for (let i = 0; i < 5; i += 1) await attempt();
    assert.equal(h.endpoint.callCount(), 2, 'and no more while the new window holds');
    h.clock.advanceSeconds(1);
    await attempt();
    assert.equal(h.endpoint.callCount(), 3);
});

test('a burst against a cold cache makes one fetch, not one per request', async () => {
    const h = await harness();
    const token = await mintToken(h.key, validClaims());
    const subjects = await Promise.all([1, 2, 3, 4, 5].map(() => h.verifier.verify(token)));
    assert.equal(h.endpoint.callCount(), 1);
    for (const subject of subjects) assert.equal(subject.subject, 'subject-one');
});

// ---------------------------------------------------------------------------
// TRAP 7 — an unknown key id is refused, never answered with another key.
// ---------------------------------------------------------------------------

test('an unknown key id is not answered with the only key in the set', async () => {
    // The set holds exactly one key, which is the shape that tempts a fallback.
    const h = await harness();
    const token = await mintToken(h.key, validClaims(), { kid: 'not-a-published-key-id' });
    await expectRefusal(h.verifier.verify(token), 'unknown_signing_key');
});

test('a header with no key id is refused rather than guessed', async () => {
    const h = await harness();
    const token = await mintToken(h.key, validClaims(), { kid: undefined });
    await expectRefusal(h.verifier.verify(token), 'missing_key_id');
});

test('a header with an empty key id is refused as a missing one', async () => {
    // @lesson — `kid: undefined` is removed by JSON.stringify, so the case above holds the
    // ABSENT key id alone, and the `length === 0` arm of the check needs this EMPTY-STRING
    // one: without the arm a `kid: ""` is still refused, but as an unknown key rather than
    // a missing id — and the reason codes are what an operator reads.
    const h = await harness();
    const token = await mintToken(h.key, validClaims(), { kid: '' });
    await expectRefusal(h.verifier.verify(token), 'missing_key_id');
});

test('a signature made with a key that is not published is refused', async () => {
    const h = await harness();
    const other = await generateSigningKey('RS256', 'key-one');
    const forged = await mintTokenSignedByAnotherKey(h.key, other, validClaims());
    await expectRefusal(h.verifier.verify(forged), 'invalid_signature');
});

// ---------------------------------------------------------------------------
// Shape, headers and claims.
// ---------------------------------------------------------------------------

test('a token that is not three non-empty segments is refused', async () => {
    const h = await harness();
    const good = await mintToken(h.key, validClaims());
    const [header, payload, signature] = good.split('.');
    for (const malformed of [
        '', 'a', 'a.b', `${good}.extra.more`, `${header}..${signature}`,
        `.${payload}.${signature}`, `${header}.${payload}.`,
    ]) {
        await expectRefusal(h.verifier.verify(malformed), 'malformed_token');
    }
});

test('a protected header that is not an object is refused, not dereferenced', async () => {
    // The header is read inside a try and then its fields are read OUTSIDE it, so a
    // header decoding to `null` would be a TypeError escaping verify() rather than a
    // refusal — which is the one way the "nothing but a typed refusal escapes" property
    // above could have been false. Measured: the library validates the shape and throws,
    // so every one of these lands in the catch.
    const h = await harness();
    const segment = (raw: string): string => Buffer.from(raw, 'utf8').toString('base64url');
    const cases: Array<[string, TokenRejectionReason]> = [
        ['null', 'malformed_token'],
        ['[1,2,3]', 'malformed_token'],
        ['42', 'malformed_token'],
        ['"RS256"', 'malformed_token'],
        ['true', 'malformed_token'],
        ['not-json', 'malformed_token'],
        ['{}', 'unsupported_algorithm'],
        ['{"alg":null,"kid":"key-one"}', 'unsupported_algorithm'],
        ['{"alg":["RS256"],"kid":"key-one"}', 'unsupported_algorithm'],
        ['{"alg":"RS256","kid":{}}', 'missing_key_id'],
    ];
    for (const [raw, reason] of cases) {
        const token = `${segment(raw)}.${segment('{}')}.AAAA`;
        await expectRefusal(h.verifier.verify(token), reason);
    }
});

test('a critical header this verifier does not implement is refused', async () => {
    // Ignoring `crit` is agreeing to a condition nobody read.
    const h = await harness();
    const token = await mintToken(h.key, validClaims(), { crit: ['exp'] });
    await expectRefusal(h.verifier.verify(token), 'unsupported_critical_header');
});

test('a header that supplies its own key is refused', async () => {
    const h = await harness();
    for (const [field, value] of [
        ['jwk', { kty: 'RSA', n: 'AA', e: 'AQAB' }],
        ['jku', 'https://evil.example/keys'],
        ['x5u', 'https://evil.example/cert'],
    ] as const) {
        const token = await mintToken(h.key, validClaims(), { [field]: value });
        await expectRefusal(h.verifier.verify(token), 'key_material_in_header');
    }
    // And the two that identify rather than redirect are accepted: a conforming provider
    // may send them, and refusing them would break it to no purpose.
    for (const [field, value] of [['x5t', 'abc'], ['x5c', ['MIIB']]] as const) {
        const token = await mintToken(h.key, validClaims(), { [field]: value });
        assert.equal((await h.verifier.verify(token)).subject, 'subject-one', field);
    }
});

test('a blank subject is refused', async () => {
    // MEASURED against jose 6.2.12: `sub: ""` verified clean. It would then be written
    // to core.users.subject, which is the account primary key.
    const h = await harness();
    for (const sub of ['', '   ']) {
        await expectRefusal(h.verifier.verify(await mintToken(h.key, validClaims({ sub }))), 'malformed_claim');
    }
});

test('a subject that is not a string is refused', async () => {
    const h = await harness();
    for (const sub of [42, null, { id: 'x' }, ['x']]) {
        await expectRefusal(h.verifier.verify(await mintToken(h.key, validClaims({ sub }))), 'malformed_claim');
    }
});

test('a subject is stored exactly as the provider wrote it', async () => {
    const h = await harness();
    const sub = '  padded-subject  ';
    // Blank is refused; padded is not normalised. An identifier that gets trimmed on the
    // way in is an identifier that stops matching the row it keys.
    const subject = await h.verifier.verify(await mintToken(h.key, validClaims({ sub })));
    assert.equal(subject.subject, sub);
});

test('the nonce is read as the provider signed it, for the exchange to compare', async () => {
    // The claim that carries a client's commitment. The port reads it and judges nothing: it is the exchange's comparison
    // that says which commitment it had to be (packages/seal/src/commitment.ts).
    const h = await harness();
    const commitment = 'gbk1.a-commitment_the-port-does-not-judge';
    const subject = await h.verifier.verify(await mintToken(h.key, validClaims({ nonce: commitment })));
    assert.deepEqual(subject, { subject: 'subject-one', nonce: commitment });
    // and it is the same token's: a token with none leaves none, never an empty one a comparison could meet
    const none = await h.verifier.verify(await mintToken(h.key, validClaims()));
    assert.equal('nonce' in none, false);
});

test('a nonce that is not a string is refused, as the two other claims of a shape are', async () => {
    const h = await harness();
    for (const nonce of [12, true, null, ['gbk1.x'], { value: 'gbk1.x' }]) {
        await expectRefusal(h.verifier.verify(await mintToken(h.key, validClaims({ nonce }))), 'malformed_claim');
    }
});

test('an email or email_verified claim of the wrong type is refused', async () => {
    const h = await harness();
    await expectRefusal(
        h.verifier.verify(await mintToken(h.key, validClaims({ email: 12 }))),
        'malformed_claim',
    );
    await expectRefusal(
        h.verifier.verify(await mintToken(h.key, validClaims({ email_verified: 'true' }))),
        'malformed_claim',
    );
});

// ---------------------------------------------------------------------------
// The refusal itself carries nothing.
// ---------------------------------------------------------------------------

test('a refusal carries the reason and not the token', async () => {
    // @lesson — measured, not feared. The library's claim-validation error holds the
    // PARSED CLAIMS SET as a public field, so chaining it as `cause` would carry every
    // claim the provider sent — role and group claims included — into any log line that
    // stringifies the error. An error object is a passthrough nobody audits.
    const h = await harness();
    const token = await mintToken(h.key, validClaims({
        aud: 'another-service',
        roles: ['platform-admin'],
        groups: ['secret-group'],
        email: 'person@example.com',
    }));
    const refusal = await expectRefusal(h.verifier.verify(token), 'audience_mismatch');

    const exposed = JSON.stringify({
        own: Object.getOwnPropertyNames(refusal).map((k) => [k, (refusal as unknown as JsonObject)[k]]),
        message: refusal.message,
        stack: refusal.stack,
    });
    for (const secret of ['platform-admin', 'secret-group', 'person@example.com', 'another-service']) {
        assert.equal(exposed.includes(secret), false, `the refusal leaked ${secret}`);
    }
    assert.equal(refusal.cause, undefined);
    // `name` and `reason`, and nothing else: assigning `name` in the constructor makes
    // it an own enumerable property, which is what JSON.stringify of this error shows.
    assert.deepEqual(Object.keys(refusal).sort(), ['name', 'reason']);
});

test('an unmapped internal failure is still a refusal', async () => {
    // The default arm of the error mapping. A verifier whose unknown-error path falls
    // through to an acceptance is the fail-open shape in its most ordinary disguise.
    const h = await harness();
    const token = await mintToken(h.key, validClaims());
    const broken = createOidcTokenVerifier({
        ...PROVIDER_FIELDS,
        issuer: ISSUER,
        audience: AUDIENCE,
        jwksUri: JWKS_URI,
        algorithms: ['RS256'],
    }, {
        transport: async () => { throw new TypeError('the transport is wired wrong'); },
        now: () => NOW_MS,
    });
    await expectRefusal(broken.verify(token), 'key_set_unavailable');
    assert.equal((await h.verifier.verify(token)).subject, 'subject-one');
});

test('nothing but a typed refusal escapes verify', async () => {
    // A sweep rather than one more case. Every test above asserts TokenRejected for the
    // input it cares about; this asserts the PROPERTY over everything hostile at once,
    // including values TypeScript says cannot arrive. A caller catching TokenRejected and
    // answering 401 has to be able to rely on it: a TypeError reaching the handler is a
    // 500 and, depending on the framework, a stack trace on the wire.
    const h = await harness();
    const good = await mintToken(h.key, validClaims());
    const hostile: unknown[] = [
        undefined, null, 0, 1, true, false, {}, [], () => good, Symbol('t'),
        '', '.', '..', '...', 'a.b', 'a.b.c', `${good}.`, `.${good}`, `${good}.x.y`,
        good.slice(0, -1), good.toUpperCase(), good.replace('.', ''),
        `${good}\u0000`, 'Bearer ' + good, ' ' + good, good + ' ',
        'e30.e30.', 'eyJ9.eyJ9.AA', '\u00e8.\u00e8.\u00e8', 'x'.repeat(100_000),
        mintUnsignedToken(validClaims()),
    ];
    for (const token of hostile) {
        let caught: unknown;
        try {
            await h.verifier.verify(token as string);
        } catch (error: unknown) {
            caught = error;
        }
        assert.ok(caught !== undefined, `accepted a hostile input: ${String(token).slice(0, 40)}`);
        assert.ok(
            caught instanceof TokenRejected,
            `${String(token).slice(0, 40)} threw ${caught?.constructor?.name}: ${String(caught).slice(0, 80)}`,
        );
        assert.ok(
            TOKEN_REJECTION_REASONS.includes(caught.reason),
            `reason outside the closed set: ${caught.reason}`,
        );
    }
});

test('a valid token has exactly one accepted spelling', async () => {
    // @lesson — whitespace and base64 padding decode away, so to a looser check a valid token
    // with a space, a newline or `==` appended keeps its signature bytes, and verifies.
    // No forgery is possible this way, but one logical token with several accepted
    // spellings defeats anything keyed on the token string: a revocation denylist, a
    // replay cache, a rate-limit bucket. RFC 7515 says base64url with no padding.
    const h = await harness();
    const good = await mintToken(h.key, validClaims());
    assert.equal((await h.verifier.verify(good)).subject, 'subject-one');
    const [header, payload, signature] = good.split('.');
    for (const variant of [
        `${good} `, `${good}\n`, `${good}\r\n`, `${good}\t`, `${good}==`, `${good}=`,
        ` ${good}`, `${good}\u0000`,
        `${header} .${payload}.${signature}`, `${header}.${payload} .${signature}`,
        good.replace(/\./g, ' . '),
        `${header}.${payload}.${signature.replace(/-/g, '+').replace(/_/g, '/')}`,
    ]) {
        await expectRefusal(h.verifier.verify(variant), 'malformed_token');
    }
});

test('a payload that tries to reach the prototype chain does not', async () => {
    // JSON.parse creates an OWN "__proto__" property rather than invoking the setter, so
    // this is not an inherited-property attack — but the port builds its result from
    // literal keys, and that is the property worth pinning rather than reasoning about.
    const h = await harness();
    const token = await mintToken(h.key, validClaims({
        __proto__: { subject: 'injected' },
        constructor: { name: 'injected' },
        toString: 'injected',
    }));
    const subject = await h.verifier.verify(token);
    assert.deepEqual(subject, { subject: 'subject-one' });
    assert.equal(Object.getPrototypeOf(subject), Object.prototype);
    assert.equal(typeof subject.toString, 'function');
});

test('a claim of the wrong type is refused, not coerced', async () => {
    // Measured against the library rather than assumed, because this is the shape that
    // would be a hole if it were wrong: `exp: {}` compared loosely against a number is
    // `false`, which reads as "not expired". Every one of these is refused.
    const h = await harness();
    const wrong: Array<[string, Record<string, unknown>, TokenRejectionReason]> = [
        ['exp as a string', { exp: String(NOW_SECONDS + 300) }, 'expired'],
        ['exp as an object', { exp: {} }, 'expired'],
        ['exp as an array', { exp: [] }, 'expired'],
        ['exp as null', { exp: null }, 'expired'],
        ['exp as true', { exp: true }, 'expired'],
        ['nbf as an object', { nbf: {} }, 'not_yet_valid'],
        ['nbf as a string', { nbf: String(NOW_SECONDS + 9999) }, 'not_yet_valid'],
        ['aud as an object', { aud: { 0: AUDIENCE } }, 'audience_mismatch'],
        ['aud as a number', { aud: 1 }, 'audience_mismatch'],
        ['aud nested in an array', { aud: [[AUDIENCE]] }, 'audience_mismatch'],
        ['iss as an array holding ours', { iss: [ISSUER] }, 'issuer_mismatch'],
        ['sub as a number', { sub: 1 }, 'malformed_claim'],
        // The catch-all arm of the mapping, reached for real rather than simulated: the
        // library refuses a non-numeric `iat` with a code this package does not map.
        ['iat as an object', { iat: {} }, 'invalid_token'],
    ];
    for (const [name, override, reason] of wrong) {
        const token = await mintToken(h.key, validClaims(override));
        const refusal = await expectRefusal(h.verifier.verify(token), reason);
        assert.equal(refusal.reason, reason, name);
    }
});

test('an absurdly distant expiry is accepted, and that is the provider\'s call', async () => {
    // The expiry is the provider's: a numerically valid one in the year 1e300 is accepted while the token is younger than the
    // age oidcVerifier.ts pins (maxTokenAge), and a bound on the expiry itself would refuse conforming tokens.
    const h = await harness();
    const token = await mintToken(h.key, validClaims({ exp: 1e308 }));
    assert.equal((await h.verifier.verify(token)).subject, 'subject-one');
});

test('every library error code this package maps still exists in the library', () => {
    // @lesson — if the library renames a code on an upgrade, every error it names slides
    // silently into `invalid_token`: still a refusal, so nothing breaks, and every metric
    // and log line downstream becomes useless at once. Read as TEXT, not imported: the
    // boundary rule forbids this suite from importing the library. The codes are declared
    // as a single string-literal union, which is exactly what makes this cheap.
    const declared = readFileSync(
        join(import.meta.dirname, '../../../node_modules/jose/dist/types/util/errors.d.ts'),
        'utf8',
    );
    const union = /export type JOSEErrorCode = ([^;]+);/.exec(declared);
    assert.ok(union, 'the library no longer declares its error codes as one union');
    const codes = new Set([...union[1].matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]));
    assert.ok(codes.size >= 10, `expected the code union, found ${codes.size} entries`);
    for (const code of [...JOSE_ERROR_REASONS.keys(), CLAIM_VALIDATION_CODE]) {
        assert.ok(codes.has(code), `${code} is no longer a code the library declares`);
    }
    for (const reason of JOSE_ERROR_REASONS.values()) {
        assert.ok(TOKEN_REJECTION_REASONS.includes(reason), `${reason} is not a declared reason`);
    }
});

test('every algorithm in the table is reachable from a configuration', () => {
    // Guards against a row being added to signingAlgorithms.ts that the round trip above
    // never exercises, which is how an untested algorithm becomes an accepted one.
    assert.equal(SUPPORTED_ALGORITHMS.length, 9);
    const expected: readonly SigningAlgorithm[] = [
        'ES256', 'ES384', 'ES512', 'PS256', 'PS384', 'PS512', 'RS256', 'RS384', 'RS512',
    ];
    assert.deepEqual([...SUPPORTED_ALGORITHMS], [...expected]);
});
