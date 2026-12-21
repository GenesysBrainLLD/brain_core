// The exchange's second question, `admit`: the token verified as verify does, then its subject asked of the provider
// (RFC 7662), and the token's age bounded on this side. Each test names what it would catch being removed. The provider
// here is a script of answers, so every answer the protocol allows -- and several it does not -- is one test, and the
// live provider's answers to the same questions are tools/idp/scenarios.ts, run by services/core/src/session/ on the
// double and by tools/idp/oracle.ts on a live instance.

import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { test } from 'node:test';
import { CLOCK_SKEW_SECONDS_MAX, MAX_TOKEN_AGE_SECONDS_MAX, TOKEN_ADMITTED_AGAIN_SECONDS_MAX } from './configuration.ts';
import { AdmissionRefused, TokenRejected, type AdmissionRefusalReason, type TokenRejectionReason } from './errors.ts';
import { createOidcTokenVerifier } from './oidcVerifier.ts';
import { createHttpsProviderPost, type ProviderAnswer, type ProviderPost, type ProviderRequest } from './providerHttps.ts';
import { generateSigningKey, keySetDocument, mintToken, type JsonObject, type SigningKeyFixture } from './testing/hostileTokens.ts';
import { movableClock, scriptedKeySetEndpoint } from './testing/keySetHarness.ts';
import { PROVIDER_FIELDS } from './testing/providerConfiguration.ts';

const ISSUER = 'https://identity.example/oidc';
const AUDIENCE = 'genesysbrain-core';
const JWKS_URI = 'https://identity.example/oidc/keys';
const NOW_MS = 1_760_000_000_000;
const NOW_SECONDS = NOW_MS / 1000;

let sharedKey: SigningKeyFixture | null = null;
const key = async () => (sharedKey ??= await generateSigningKey('RS256', 'key-one'));

const claims = (overrides: JsonObject = {}): JsonObject => ({
    iss: ISSUER, aud: AUDIENCE, sub: 'subject-one', iat: NOW_SECONDS - 10, exp: NOW_SECONDS + 300, ...overrides,
});

type Call = { readonly uri: string; readonly request: ProviderRequest };

/** A provider whose answer to every POST is `answer`, recording each call. */
function scriptedProvider(answer: ProviderAnswer | ((call: Call) => Promise<ProviderAnswer>)) {
    const calls: Call[] = [];
    const post: ProviderPost = async (uri, request) => {
        const call = { uri, request };
        calls.push(call);
        return typeof answer === 'function' ? answer(call) : answer;
    };
    return { post, calls };
}

async function verifierWith(post: ProviderPost, options: { readonly maxTokenAgeSeconds?: number; readonly clockSkewSeconds?: number } = {}, now = movableClock(NOW_MS).now) {
    const signing = await key();
    return createOidcTokenVerifier({
        ...PROVIDER_FIELDS, issuer: ISSUER, audience: AUDIENCE, jwksUri: JWKS_URI, algorithms: ['RS256'], ...options,
    }, { transport: scriptedKeySetEndpoint(keySetDocument(signing)).transport, now, providerPost: post });
}

async function refusedWith(attempt: Promise<unknown>, reason: AdmissionRefusalReason | TokenRejectionReason): Promise<void> {
    await assert.rejects(attempt, (error: unknown) => (error instanceof AdmissionRefused || error instanceof TokenRejected)
        && error.reason === reason && Object.keys(error).every((k) => k === 'name' || k === 'reason') && !('cause' in error));
}

const active = (body: unknown): ProviderAnswer => ({ status: 200, body });

// ------------------------------------------------------------------------------------------------ the question

test('the caller\'s step before the question runs once the token is verified and before the provider is asked, and never for a token the verification refuses', async () => {
    // The exchange reads its order of the logout there: before the provider is asked, so that a kill the provider ended the sessions
    // for after it is one the order did not see; after the verification, so that a token the port refuses costs no statement.
    const order: string[] = [];
    const provider = scriptedProvider(async () => { order.push('asked'); return active({ active: true, sub: 'subject-one' }); });
    const verifier = await verifierWith(provider.post);
    assert.deepEqual(await verifier.admit(await mintToken(await key(), claims()), { beforeAsking: async () => { order.push('before'); } }), { subject: 'subject-one' });
    assert.deepEqual(order, ['before', 'asked']);
    order.length = 0;
    await refusedWith(verifier.admit(await mintToken(await key(), claims({ exp: NOW_SECONDS - 1 })), { beforeAsking: async () => { order.push('before'); } }), 'expired');
    assert.deepEqual(order, [], 'a token the verification refuses: no step, no question');
    // A step that fails is the caller's own: thrown as it was, nothing asked of the provider.
    const failure = new Error('the caller\'s own');
    await assert.rejects(verifier.admit(await mintToken(await key(), claims()), { beforeAsking: async () => { throw failure; } }), (error) => error === failure);
    assert.deepEqual(order, [], 'nothing asked');
});

test('admit asks the provider once, with the token, as this service, and admits an active subject', async () => {
    const provider = scriptedProvider(active({ active: true, sub: 'subject-one' }));
    const verifier = await verifierWith(provider.post);
    const token = await mintToken(await key(), claims());
    assert.deepEqual(await verifier.admit(token), { subject: 'subject-one' });
    assert.equal(provider.calls.length, 1);
    const [call] = provider.calls;
    assert.equal(call?.uri, PROVIDER_FIELDS.introspectionUri);
    assert.deepEqual(call?.request.form, { token });
    // RFC 6749, 2.3.1: the id and the secret, each form-encoded, in HTTP Basic.
    assert.equal(call?.request.authorization,
        `Basic ${Buffer.from(`${PROVIDER_FIELDS.clientId}:${PROVIDER_FIELDS.clientSecret}`).toString('base64')}`);
});

test('verify asks the provider nothing: the exchange is the one place a state is asked', async () => {
    const provider = scriptedProvider(active({ active: true }));
    const verifier = await verifierWith(provider.post);
    await verifier.verify(await mintToken(await key(), claims()));
    assert.equal(provider.calls.length, 0);
});

test('a token verify refuses is never sent to the provider', async () => {
    // Sending an unverified token would make an unauthenticated client's every guess an outbound call.
    const provider = scriptedProvider(active({ active: true }));
    const verifier = await verifierWith(provider.post);
    await refusedWith(verifier.admit(await mintToken(await key(), claims({ exp: NOW_SECONDS - 1 }))), 'expired');
    await refusedWith(verifier.admit(await mintToken(await key(), claims({ aud: 'another-service' }))), 'audience_mismatch');
    await refusedWith(verifier.admit('not.a.token'), 'malformed_token');
    assert.equal(provider.calls.length, 0);
});

// ------------------------------------------------------------------------------------------------ the answers

test('an inactive token is not admitted', async () => {
    const verifier = await verifierWith(scriptedProvider(active({ active: false })).post);
    await refusedWith(verifier.admit(await mintToken(await key(), claims())), 'not_admitted');
});

test('an active answer for another subject is not admitted', async () => {
    const verifier = await verifierWith(scriptedProvider(active({ active: true, sub: 'subject-two' })).post);
    await refusedWith(verifier.admit(await mintToken(await key(), claims())), 'not_admitted');
});

test('an active answer with no subject admits the token\'s, as RFC 7662 makes `sub` optional', async () => {
    const verifier = await verifierWith(scriptedProvider(active({ active: true })).post);
    assert.deepEqual(await verifier.admit(await mintToken(await key(), claims())), { subject: 'subject-one' });
});

test('every answer outside the protocol is unavailability, never an admission', async () => {
    const token = await mintToken(await key(), claims());
    const outside: ProviderAnswer[] = [
        { status: 401, body: undefined }, { status: 403, body: undefined }, { status: 500, body: undefined },
        { status: 200, body: undefined }, active([]), active('active'), active(null), active({}),
        active({ active: 'true' }), active({ active: 1 }), active({ active: null }),
    ];
    for (const answer of outside) {
        await refusedWith((await verifierWith(scriptedProvider(answer).post)).admit(token), 'state_unavailable');
    }
});

test('a provider that cannot be reached is unavailability, and nothing of its error leaves', async () => {
    const provider = scriptedProvider(async () => { throw new TypeError('connect ECONNREFUSED with a secret in it'); });
    await refusedWith((await verifierWith(provider.post)).admit(await mintToken(await key(), claims())), 'state_unavailable');
});

// ------------------------------------------------------------------------------------------------ a caller that left

test('a caller that left stops admit with its AbortError, which is no refusal', async () => {
    const token = await mintToken(await key(), claims());
    // Before anything: nothing is verified, nothing sent.
    const idle = scriptedProvider(active({ active: true }));
    const gone = new AbortController();
    gone.abort();
    await assert.rejects((await verifierWith(idle.post)).admit(token, { signal: gone.signal }), { name: 'AbortError' });
    assert.equal(idle.calls.length, 0);
    // During the provider's answer: the abort, not a state, goes back.
    const leaving = new AbortController();
    const slow = scriptedProvider(async (call) => {
        leaving.abort();
        assert.equal(call.request.signal, leaving.signal);
        throw new DOMException('This operation was aborted', 'AbortError');
    });
    await assert.rejects((await verifierWith(slow.post)).admit(token, { signal: leaving.signal }),
        (error: unknown) => !(error instanceof AdmissionRefused) && (error as Error).name === 'AbortError');
});

// ------------------------------------------------------------------------------------------------ the token's age

test('a token older than the configured age is refused as expired, whatever its exp', async () => {
    const verifier = await verifierWith(scriptedProvider(active({ active: true })).post);
    await refusedWith(verifier.admit(await mintToken(await key(), claims({ iat: NOW_SECONDS - 601, exp: NOW_SECONDS + 3600 }))), 'expired');
    await refusedWith(verifier.verify(await mintToken(await key(), claims({ iat: NOW_SECONDS - 601, exp: NOW_SECONDS + 3600 }))), 'expired');
    // The permission: a token at the ceiling's edge is taken, and the ceiling is the deployment's to raise.
    assert.ok(await verifier.verify(await mintToken(await key(), claims({ iat: NOW_SECONDS - 600, exp: NOW_SECONDS + 3600 }))));
    const longer = await verifierWith(scriptedProvider(active({ active: true })).post, { maxTokenAgeSeconds: 3600 });
    assert.ok(await longer.verify(await mintToken(await key(), claims({ iat: NOW_SECONDS - 601, exp: NOW_SECONDS + 3600 }))));
});

// @lesson -- red with the tolerance counted once, or not at all (configuration.ts, TOKEN_ADMITTED_AGAIN_SECONDS_MAX): the core's sweep would take the row of a session
// whose token is still admitted, and the key that token commits to would belong to no session (services/core/src/repositories/signInSweep.ts).
test('a token admitted at the first instant any configuration takes it at is admitted again for TOKEN_ADMITTED_AGAIN_SECONDS_MAX and no second more', async () => {
    const clock = movableClock(NOW_MS);
    const verifier = await verifierWith(scriptedProvider(active({ active: true })).post, { maxTokenAgeSeconds: MAX_TOKEN_AGE_SECONDS_MAX, clockSkewSeconds: CLOCK_SKEW_SECONDS_MAX }, clock.now);
    const token = await mintToken(await key(), claims({ iat: NOW_SECONDS + CLOCK_SKEW_SECONDS_MAX, exp: NOW_SECONDS + 86_400 }));
    assert.ok(await verifier.admit(token), 'issued as far ahead of this clock as the tolerance lets it');
    clock.advanceSeconds(TOKEN_ADMITTED_AGAIN_SECONDS_MAX);
    assert.ok(await verifier.admit(token), 'admitted again, to the last second');
    clock.advanceSeconds(1);
    await refusedWith(verifier.admit(token), 'expired');
});

test('a token with no iat is refused: the age ceiling needs it, and OpenID Connect requires it', async () => {
    const verifier = await verifierWith(scriptedProvider(active({ active: true })).post);
    const { iat: _iat, ...without } = claims();
    await refusedWith(verifier.verify(await mintToken(await key(), without)), 'missing_required_claim');
});

test('an expiry of 1e308 is still the provider\'s to choose, while the token is young', async () => {
    const verifier = await verifierWith(scriptedProvider(active({ active: true })).post);
    assert.ok(await verifier.verify(await mintToken(await key(), claims({ exp: 1e308 }))));
});

// ------------------------------------------------------------------------------------------------ the transport

test('the provider\'s POST is https, follows no redirect, and carries its form and credentials', async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    const post = createHttpsProviderPost({
        fetchImpl: (async (url: string, init: RequestInit) => {
            seen = { url, init };
            return new Response(JSON.stringify({ active: true }), { status: 200 });
        }) as unknown as typeof fetch,
    });
    await assert.rejects(post('http://identity.example/introspect', { form: { token: 't' }, authorization: 'Basic x' }), /https/);
    assert.equal(seen, null);
    assert.deepEqual(await post(PROVIDER_FIELDS.introspectionUri, { form: { token: 't' }, authorization: 'Basic x' }), { status: 200, body: { active: true } });
    const init = (seen as unknown as { init: RequestInit }).init;
    assert.equal(init.method, 'POST');
    assert.equal(init.redirect, 'error');
    assert.equal(init.body, 'token=t');
    assert.deepEqual(init.headers, { accept: 'application/json', authorization: 'Basic x', 'content-type': 'application/x-www-form-urlencoded' });
    assert.ok(init.signal instanceof AbortSignal);
});

test('the provider\'s answer is read up to a ceiling, and a status other than 200 is not read at all', async () => {
    const answering = (body: string, status = 200) => createHttpsProviderPost({
        maxBytes: 1024,
        fetchImpl: (async () => new Response(body, { status })) as unknown as typeof fetch,
    });
    await assert.rejects(answering(`{"active":true,"pad":"${'x'.repeat(2048)}"}`)(PROVIDER_FIELDS.introspectionUri, { form: null, authorization: 'x' }),
        /exceeded 1024 bytes/);
    assert.deepEqual(await answering('{"not":"read"}', 401)(PROVIDER_FIELDS.introspectionUri, { form: null, authorization: 'x' }),
        { status: 401, body: undefined });
    await assert.rejects(answering('not json')(PROVIDER_FIELDS.introspectionUri, { form: null, authorization: 'x' }), SyntaxError);
});

/**
 * The bound of a test that awaits the transport's own time bound, as the key set's suite has it (jwks.test.ts): the
 * transport's bound is 50 ms here, and the platform's timer is its clock, which no suite can own.
 */
const WAITS = { timeout: 20_000 };

test('the provider\'s POST has a deadline of its own, and the caller\'s signal besides', WAITS, async () => {
    const hanging = (async (_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true });
    })) as unknown as typeof fetch;
    // The deadline: a provider that never answers is a TimeoutError, at the transport's own bound.
    await assert.rejects(createHttpsProviderPost({ timeoutMs: 50, fetchImpl: hanging })(PROVIDER_FIELDS.introspectionUri, { form: null, authorization: 'x' }),
        { name: 'TimeoutError' });
    // The caller's signal: an AbortError, well before the deadline.
    const caller = new AbortController();
    const pending = createHttpsProviderPost({ timeoutMs: 60_000, fetchImpl: hanging })(PROVIDER_FIELDS.introspectionUri, { form: null, authorization: 'x', signal: caller.signal });
    caller.abort();
    await assert.rejects(pending, { name: 'AbortError' });
});
