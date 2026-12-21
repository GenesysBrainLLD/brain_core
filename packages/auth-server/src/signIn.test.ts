// The authorization server's sign-in at the provider (signIn.ts): the browser sent to the configured authorization endpoint with
// the flow's state, nonce and S256 challenge; the callback's code exchanged with this service's credentials and the flow's
// verifier; the ID token verified by the port's own verification and held to the flow's nonce. Each refusal beside the sign-in
// that passes, and the endpoints' configuration refused at construction.

import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { test } from 'node:test';
import { defineOidcVerifierConfiguration, defineProviderSignInEndpoints } from './configuration.ts';
import { AuthServerConfigurationError, SignInRefused, type SignInRefusalReason } from './errors.ts';
import { createOidcTokenVerifier } from './oidcVerifier.ts';
import type { ProviderAnswer, ProviderPost, ProviderRequest } from './providerHttps.ts';
import { createSignIn } from './signIn.ts';
import { generateSigningKey, keySetDocument, mintToken } from './testing/hostileTokens.ts';
import { movableClock, scriptedKeySetEndpoint } from './testing/keySetHarness.ts';
import { PROVIDER_FIELDS } from './testing/providerConfiguration.ts';

const ISSUER = 'https://identity.example/oidc';
const CONFIGURATION = defineOidcVerifierConfiguration({ issuer: ISSUER, audience: 'genesysbrain-core', jwksUri: 'https://identity.example/oidc/keys', algorithms: ['RS256'], ...PROVIDER_FIELDS });
const ENDPOINTS = { authorizationUri: 'https://identity.example/oidc/auth', redirectUri: 'https://api.example.test/oauth/callback', userStateUriTemplate: 'https://identity.example/admin/users/{subject}' };
const NOW = 1_760_000_000_000;

type Call = { readonly uri: string; readonly request: ProviderRequest };

/** A provider whose token endpoint answers `answer`, an ID token of `claims` signed by its key unless it answers something else. */
async function provider(answer: (token: (claims: Record<string, unknown>) => Promise<string>) => Promise<ProviderAnswer>) {
    const key = await generateSigningKey('RS256', 'key-one');
    const endpoint = scriptedKeySetEndpoint(keySetDocument(key));
    const verifier = createOidcTokenVerifier(CONFIGURATION, { transport: endpoint.transport, now: movableClock(NOW).now });
    const calls: Call[] = [];
    const post: ProviderPost = async (uri, request) => {
        calls.push({ uri, request });
        return answer((claims) => mintToken(key, { iss: ISSUER, aud: 'genesysbrain-core', sub: 'subject-one', iat: NOW / 1000, exp: NOW / 1000 + 300, ...claims }));
    };
    const signIn = createSignIn({
        issuer: ISSUER, authorizationUri: ENDPOINTS.authorizationUri, redirectUri: ENDPOINTS.redirectUri, tokenUri: CONFIGURATION.tokenUri, client: CONFIGURATION.client,
        post, verify: (token) => verifier.verify(token),
    });
    return { calls, signIn };
}

const answered = (claims: Record<string, unknown> = { nonce: 'flow-nonce' }) => async (token: (c: Record<string, unknown>) => Promise<string>): Promise<ProviderAnswer> =>
    ({ status: 200, body: { access_token: 'provider-access', token_type: 'Bearer', id_token: await token(claims) } });

const FLOW = { codeVerifier: 'v'.repeat(43), nonce: 'flow-nonce', iss: null };

async function refusedWith(attempt: Promise<unknown>, reason: SignInRefusalReason): Promise<void> {
    await assert.rejects(attempt, (error: unknown) => error instanceof SignInRefused && error.reason === reason && !('cause' in error), reason);
}

test("the browser goes to the configured authorization endpoint, for this service's client and callback, with the flow's state, nonce and S256 challenge, the openid scope alone", async () => {
    const { signIn } = await provider(answered());
    const url = new URL(signIn.authorizationUrl({ state: 'flow-state', nonce: 'flow-nonce', codeChallenge: 'c'.repeat(43) }));
    assert.equal(`${url.origin}${url.pathname}`, ENDPOINTS.authorizationUri);
    assert.deepEqual(Object.fromEntries(url.searchParams), {
        scope: 'openid', response_type: 'code', client_id: PROVIDER_FIELDS.clientId, redirect_uri: ENDPOINTS.redirectUri, state: 'flow-state',
        nonce: 'flow-nonce', code_challenge: 'c'.repeat(43), code_challenge_method: 'S256',
    });
});

test("the code is exchanged with this service's credentials and the flow's verifier, and the ID token verified and held to the flow's nonce: the subject", async () => {
    const { calls, signIn } = await provider(answered());
    const subject = await signIn.signedIn('provider-code', FLOW);
    assert.equal(subject.subject, 'subject-one');
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.uri, PROVIDER_FIELDS.tokenUri);
    assert.deepEqual(calls[0]?.request.form, { grant_type: 'authorization_code', code: 'provider-code', redirect_uri: ENDPOINTS.redirectUri, code_verifier: 'v'.repeat(43) });
    assert.equal(calls[0]?.request.authorization, `Basic ${Buffer.from(`${PROVIDER_FIELDS.clientId}:${PROVIDER_FIELDS.clientSecret}`).toString('base64')}`);
    // The callback's issuer, when named, is the configured one: the control passes.
    assert.equal((await signIn.signedIn('provider-code', { ...FLOW, iss: ISSUER })).subject, 'subject-one');
});

test('each sign-in the flow did not make is refused by its reason, nothing of the provider\'s answer kept', async () => {
    await refusedWith((await provider(answered({ nonce: 'another-flow' }))).signIn.signedIn('provider-code', FLOW), 'nonce_mismatch');
    await refusedWith((await provider(answered({}))).signIn.signedIn('provider-code', FLOW), 'nonce_mismatch');
    await refusedWith((await provider(answered({ nonce: 'flow-nonce', aud: 'another-service' }))).signIn.signedIn('provider-code', FLOW), 'token_rejected');
    await refusedWith((await provider(answered({ nonce: 'flow-nonce', iss: 'https://another-issuer.example' }))).signIn.signedIn('provider-code', FLOW), 'token_rejected');
    for (const answer of [{ status: 400, body: undefined }, { status: 200, body: { access_token: 'x' } }, { status: 200, body: { id_token: '' } }, { status: 200, body: undefined }] as ProviderAnswer[]) {
        await refusedWith((await provider(async () => answer)).signIn.signedIn('provider-code', FLOW), 'code_refused');
    }
    await refusedWith((await provider(async () => { throw new TypeError('connect ECONNREFUSED'); })).signIn.signedIn('provider-code', FLOW), 'provider_unavailable');
    // Another issuer named by the callback: refused before the code is sent anywhere.
    const mixed = await provider(answered());
    await refusedWith(mixed.signIn.signedIn('provider-code', { ...FLOW, iss: 'https://another-issuer.example' }), 'issuer_mismatch');
    assert.equal(mixed.calls.length, 0);
});

test('a caller that left stops the exchange with its own reason, which is no refusal', async () => {
    const leaving = new AbortController();
    const { signIn } = await provider(async () => { leaving.abort(); throw new DOMException('This operation was aborted', 'AbortError'); });
    await assert.rejects(signIn.signedIn('provider-code', { ...FLOW, signal: leaving.signal }), (error: unknown) => !(error instanceof SignInRefused) && (error as Error).name === 'AbortError');
});

test('the endpoints are https, with no query or fragment, and the template carries the subject as a segment of its path: refused at construction otherwise', () => {
    assert.deepEqual({ ...defineProviderSignInEndpoints(ENDPOINTS) }, ENDPOINTS, 'the control');
    for (const wrong of [
        { ...ENDPOINTS, authorizationUri: 'http://identity.example/oidc/auth' },
        { ...ENDPOINTS, authorizationUri: 'https://identity.example/oidc/auth?prompt=login' },
        { ...ENDPOINTS, redirectUri: 'https://api.example.test/oauth/callback#x' },
        { ...ENDPOINTS, redirectUri: '' },
        { ...ENDPOINTS, userStateUriTemplate: 'https://identity.example/admin/users' },
        { ...ENDPOINTS, userStateUriTemplate: 'https://{subject}.identity.example/users' },
    ]) {
        assert.throws(() => defineProviderSignInEndpoints(wrong), AuthServerConfigurationError, JSON.stringify(wrong));
    }
});
