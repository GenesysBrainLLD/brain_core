// The provider double's sign-in and user state (services/core/src/session/testing/identityProvider.ts), through the port's own
// constructors, as the authorization server meets them: a person signed in at the authorization endpoint, the code exchanged
// once for an ID token of the request's nonce, a disabled person refused there; the user's state by subject, active, disabled,
// unknown once deleted, and each failure of a port built wrong. What the live provider answers is a live run's to measure (the
// double's header says so); this holds the double to the port.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { SignInRefused, UserStateUnavailable } from '../../../../packages/auth-server/src/index.ts';
import { identityProvider } from './testing/identityProvider.ts';

const CALLBACK = 'https://api.suite.example/oauth/callback';
const VERIFIER = 'TEST-verifier-of-forty-three-characters-0001';
const FLOW = { state: 'TEST-flow-state', nonce: 'TEST-flow-nonce', codeChallenge: createHash('sha256').update(VERIFIER, 'ascii').digest('base64url') };

test('a person signs in at the authorization endpoint: the callback gets a code and the state, the code is exchanged once for an ID token of the nonce', async () => {
    const idp = await identityProvider();
    const signIn = idp.signIn(CALLBACK);
    const back = new URL(idp.authorize(signIn.authorizationUrl(FLOW), 'alice'));
    assert.equal(`${back.origin}${back.pathname}`, CALLBACK);
    assert.equal(back.searchParams.get('state'), FLOW.state);
    const code = back.searchParams.get('code') as string;
    const subject = await signIn.signedIn(code, { codeVerifier: VERIFIER, nonce: FLOW.nonce, iss: back.searchParams.get('iss') });
    assert.deepEqual([subject.subject, subject.nonce, idp.codeExchanges()], ['alice', FLOW.nonce, 1]);
    await assert.rejects(signIn.signedIn(code, { codeVerifier: VERIFIER, nonce: FLOW.nonce, iss: null }), (e: unknown) => e instanceof SignInRefused && e.reason === 'code_refused', 'once');
    const another = new URL(idp.authorize(signIn.authorizationUrl(FLOW), 'alice')).searchParams.get('code') as string;
    await assert.rejects(signIn.signedIn(another, { codeVerifier: `${VERIFIER.slice(0, -1)}2`, nonce: FLOW.nonce, iss: null }), (e: unknown) => e instanceof SignInRefused && e.reason === 'code_refused', 'another verifier');
    const third = new URL(idp.authorize(signIn.authorizationUrl(FLOW), 'alice')).searchParams.get('code') as string;
    await assert.rejects(signIn.signedIn(third, { codeVerifier: VERIFIER, nonce: 'another-nonce', iss: null }), (e: unknown) => e instanceof SignInRefused && e.reason === 'nonce_mismatch');
    assert.equal(idp.codeExchanges(), 2, 'the code of another verifier was not exchanged');
});

test('a disabled person is refused at the authorization endpoint, no code issued; enabled again, signed in', async () => {
    const idp = await identityProvider();
    const signIn = idp.signIn(CALLBACK);
    idp.disable('alice');
    const refused = new URL(idp.authorize(signIn.authorizationUrl(FLOW), 'alice'));
    assert.deepEqual([refused.searchParams.get('error'), refused.searchParams.get('state'), refused.searchParams.get('code')], ['access_denied', FLOW.state, null]);
    idp.enable('alice');
    assert.ok(new URL(idp.authorize(signIn.authorizationUrl(FLOW), 'alice')).searchParams.get('code'), 'the control');
});

test("the user's state by subject: active, disabled while disabled, active again, unknown once deleted; each port built wrong fails closed", async () => {
    const idp = await identityProvider();
    idp.create('alice');
    assert.equal(await idp.userState.stateOf('alice'), 'active');
    idp.disable('alice');
    assert.equal(await idp.userState.stateOf('alice'), 'disabled');
    idp.enable('alice');
    assert.equal(await idp.userState.stateOf('alice'), 'active');
    idp.remove('alice');
    assert.equal(await idp.userState.stateOf('alice'), 'unknown');
    assert.equal(idp.userStates(), 4);
    idp.create('bob');
    for (const [variant, reason] of [['refused_credentials', 'credentials_unavailable'], ['unreachable', 'credentials_unavailable'], ['without_permission', 'state_unavailable']] as const) {
        await assert.rejects(idp.port(variant).userState.stateOf('bob'), (e: unknown) => e instanceof UserStateUnavailable && e.reason === reason, variant);
    }
    assert.equal(await idp.port('configured').userState.stateOf('bob'), 'active', 'the control');
});
