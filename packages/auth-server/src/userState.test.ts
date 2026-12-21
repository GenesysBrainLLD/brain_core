// The provider's state of a user by subject (userState.ts): a token for this service, then the configured address with the
// subject in its path; `enabled` read and nothing else; every answer outside the protocol a failure, never a user taken as active.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defineOidcVerifierConfiguration } from './configuration.ts';
import { UserStateUnavailable, type UserStateFailureReason } from './errors.ts';
import type { ProviderAnswer, ProviderGet, ProviderPost } from './providerHttps.ts';
import { PROVIDER_FIELDS } from './testing/providerConfiguration.ts';
import { createUserState } from './userState.ts';

const CONFIGURATION = defineOidcVerifierConfiguration({
    issuer: 'https://identity.example/oidc', audience: 'genesysbrain-core', jwksUri: 'https://identity.example/oidc/keys', algorithms: ['RS256'], ...PROVIDER_FIELDS,
});
const TEMPLATE = 'https://identity.example/admin/users/{subject}';
const GRANTED: ProviderAnswer = { status: 200, body: { access_token: 'granted-token', token_type: 'Bearer', expires_in: 300 } };

/** A provider whose token endpoint answers `grant` and whose state address answers `state`. */
function provider(grant: ProviderAnswer | (() => Promise<ProviderAnswer>), state: ProviderAnswer | (() => Promise<ProviderAnswer>)) {
    const asked: Array<{ readonly uri: string; readonly authorization: string }> = [];
    const post: ProviderPost = async () => (typeof grant === 'function' ? grant() : grant);
    const get: ProviderGet = async (uri, request) => {
        asked.push({ uri, authorization: request.authorization });
        return typeof state === 'function' ? state() : state;
    };
    return { asked, reader: createUserState({ tokenUri: CONFIGURATION.tokenUri, userStateUriTemplate: TEMPLATE, client: CONFIGURATION.client, post, get }) };
}

async function failsWith(attempt: Promise<unknown>, reason: UserStateFailureReason): Promise<void> {
    await assert.rejects(attempt, (error: unknown) => error instanceof UserStateUnavailable && error.reason === reason && !('cause' in error), reason);
}

test("the state is asked by subject, with this service's token, the subject encoded in the path: enabled is active, not enabled disabled, a 404 no such user", async () => {
    const p = provider(GRANTED, { status: 200, body: { id: 'subject one/two', enabled: true, email: 'someone@example.com' } });
    assert.equal(await p.reader.stateOf('subject one/two'), 'active');
    assert.deepEqual(p.asked, [{ uri: 'https://identity.example/admin/users/subject%20one%2Ftwo', authorization: 'Bearer granted-token' }]);
    assert.equal(await provider(GRANTED, { status: 200, body: { enabled: false } }).reader.stateOf('subject-one'), 'disabled');
    assert.equal(await provider(GRANTED, { status: 404, body: undefined }).reader.stateOf('deleted-subject'), 'unknown');
});

test('a subject that names nobody is asked nothing, nor one a URL would read as a path segment', async () => {
    const p = provider(GRANTED, { status: 200, body: { enabled: true } });
    for (const nobody of ['', '.', '..']) assert.equal(await p.reader.stateOf(nobody), 'unknown');
    assert.equal(p.asked.length, 0);
    assert.equal(await p.reader.stateOf('a.b'), 'active', 'the control: a subject with a dot that is no segment of its own is asked');
});

test('no token granted is credentials_unavailable, and every state outside the protocol state_unavailable: never active', async () => {
    await failsWith(provider({ status: 401, body: undefined }, { status: 200, body: { enabled: true } }).reader.stateOf('subject-one'), 'credentials_unavailable');
    await failsWith(provider(async () => { throw new TypeError('connect ECONNREFUSED'); }, { status: 200, body: { enabled: true } }).reader.stateOf('subject-one'), 'credentials_unavailable');
    for (const state of [
        { status: 403, body: undefined }, { status: 500, body: undefined }, { status: 200, body: undefined }, { status: 200, body: { enabled: 'true' } },
        { status: 200, body: { id: 'subject-one' } }, { status: 200, body: [true] },
    ] as ProviderAnswer[]) {
        await failsWith(provider(GRANTED, state).reader.stateOf('subject-one'), 'state_unavailable');
    }
    await failsWith(provider(GRANTED, async () => { throw new TypeError('socket hang up'); }).reader.stateOf('subject-one'), 'state_unavailable');
});

test('a caller that left stops it with its own reason, which is no failure', async () => {
    const leaving = new AbortController();
    const p = provider(GRANTED, async () => { leaving.abort(); throw new DOMException('This operation was aborted', 'AbortError'); });
    await assert.rejects(p.reader.stateOf('subject-one', { signal: leaving.signal }), (error: unknown) => !(error instanceof UserStateUnavailable) && (error as Error).name === 'AbortError');
});
