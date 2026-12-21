// A logout everywhere's half at the provider: a token for this service (RFC 6749, 4.4), then the configured end-sessions
// address with the subject in its path. Each test names what it would catch being removed; the live provider's answers
// to the same calls are tools/idp/scenarios.ts.

import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { test } from 'node:test';
import { defineOidcVerifierConfiguration } from './configuration.ts';
import { SessionTerminationFailed, type TerminationFailureReason } from './errors.ts';
import type { ProviderAnswer, ProviderPost, ProviderRequest } from './providerHttps.ts';
import { createTermination } from './termination.ts';
import { PROVIDER_FIELDS } from './testing/providerConfiguration.ts';

const CONFIGURATION = defineOidcVerifierConfiguration({
    issuer: 'https://identity.example/oidc', audience: 'genesysbrain-core', jwksUri: 'https://identity.example/oidc/keys',
    algorithms: ['RS256'], ...PROVIDER_FIELDS,
});

type Call = { readonly uri: string; readonly request: ProviderRequest };

/** A provider that answers the token endpoint with `grant` and every other address with `end`. */
function provider(grant: ProviderAnswer | (() => Promise<ProviderAnswer>), end: ProviderAnswer | (() => Promise<ProviderAnswer>)) {
    const calls: Call[] = [];
    const post: ProviderPost = async (uri, request) => {
        calls.push({ uri, request });
        const answer = uri === PROVIDER_FIELDS.tokenUri ? grant : end;
        return typeof answer === 'function' ? answer() : answer;
    };
    const terminator = createTermination({
        tokenUri: CONFIGURATION.tokenUri, endSessionsUriTemplate: CONFIGURATION.endSessionsUriTemplate, client: CONFIGURATION.client, post,
    });
    return { calls, terminator };
}

const GRANTED: ProviderAnswer = { status: 200, body: { access_token: 'granted-token', token_type: 'Bearer', expires_in: 300 } };
const ENDED: ProviderAnswer = { status: 204, body: undefined };

async function failsWith(attempt: Promise<unknown>, reason: TerminationFailureReason): Promise<void> {
    await assert.rejects(attempt, (error: unknown) => error instanceof SessionTerminationFailed && error.reason === reason
        && !('cause' in error));
}

test('a logout everywhere is granted a token as this service, then ends the subject\'s sessions with it', async () => {
    const p = provider(GRANTED, ENDED);
    assert.equal(await p.terminator.endSessions('subject one/two'), 'ended');
    assert.equal(p.calls.length, 2);
    const [grant, end] = p.calls;
    assert.equal(grant?.uri, PROVIDER_FIELDS.tokenUri);
    assert.deepEqual(grant?.request.form, { grant_type: 'client_credentials' });
    assert.equal(grant?.request.authorization,
        `Basic ${Buffer.from(`${PROVIDER_FIELDS.clientId}:${PROVIDER_FIELDS.clientSecret}`).toString('base64')}`);
    // The subject in the path, encoded: a slash in a subject cannot reach another resource of the provider's.
    assert.equal(end?.uri, 'https://identity.example/admin/users/subject%20one%2Ftwo/logout');
    assert.equal(end?.request.form, null);
    assert.equal(end?.request.authorization, 'Bearer granted-token');
});

test('a 200 is an end as well as a 204, and a 404 is a subject the provider does not know', async () => {
    assert.equal(await provider(GRANTED, { status: 200, body: undefined }).terminator.endSessions('subject-one'), 'ended');
    assert.equal(await provider(GRANTED, { status: 404, body: undefined }).terminator.endSessions('deleted-subject'), 'subject_unknown');
});

test('a subject that names nobody sends nothing, nor one a URL would read as a path segment', async () => {
    const p = provider(GRANTED, ENDED);
    for (const nobody of ['', '.', '..']) assert.equal(await p.terminator.endSessions(nobody), 'subject_unknown', JSON.stringify(nobody));
    assert.equal(p.calls.length, 0);
    // Encoded, a dot segment would still be resolved away: the address built would not be the one sent.
    assert.equal(new URL('https://identity.example/admin/users/%2e%2e/logout').href, 'https://identity.example/admin/logout');
    // The permission: a subject with dots that is no segment of its own is sent, encoded.
    const q = provider(GRANTED, ENDED);
    assert.equal(await q.terminator.endSessions('...'), 'ended');
    assert.equal(await q.terminator.endSessions('a.b'), 'ended');
    assert.deepEqual(q.calls.filter((c) => c.uri !== PROVIDER_FIELDS.tokenUri).map((c) => c.uri),
        ['https://identity.example/admin/users/.../logout', 'https://identity.example/admin/users/a.b/logout']);
});

test('every grant outside the protocol is credentials_unavailable, and no end is attempted', async () => {
    const refusedGrants: ProviderAnswer[] = [
        { status: 401, body: undefined }, { status: 400, body: undefined }, { status: 200, body: undefined },
        { status: 200, body: { token_type: 'Bearer' } }, { status: 200, body: { access_token: '', token_type: 'Bearer' } },
        { status: 200, body: { access_token: 'a token', token_type: 'Bearer' } },
        { status: 200, body: { access_token: 'x'.repeat(16 * 1024 + 1), token_type: 'Bearer' } },
        { status: 200, body: { access_token: 'granted-token', token_type: 'mac' } },
        { status: 200, body: { access_token: 'granted-token' } }, { status: 200, body: ['granted-token'] },
    ];
    for (const grant of refusedGrants) {
        const p = provider(grant, ENDED);
        await failsWith(p.terminator.endSessions('subject-one'), 'credentials_unavailable');
        assert.equal(p.calls.length, 1, JSON.stringify(grant).slice(0, 80));
    }
    await failsWith(provider(async () => { throw new TypeError('connect ECONNREFUSED'); }, ENDED).terminator.endSessions('subject-one'),
        'credentials_unavailable');
});

test('every end outside the protocol is termination_unavailable', async () => {
    for (const status of [400, 401, 403, 405, 409, 500, 503]) {
        await failsWith(provider(GRANTED, { status, body: undefined }).terminator.endSessions('subject-one'), 'termination_unavailable');
    }
    await failsWith(provider(GRANTED, async () => { throw new TypeError('socket hang up'); }).terminator.endSessions('subject-one'),
        'termination_unavailable');
});

test('a caller that left stops it with its AbortError, which is no failure', async () => {
    const leaving = new AbortController();
    const p = provider(async () => { leaving.abort(); throw new DOMException('This operation was aborted', 'AbortError'); }, ENDED);
    await assert.rejects(p.terminator.endSessions('subject-one', { signal: leaving.signal }),
        (error: unknown) => !(error instanceof SessionTerminationFailed) && (error as Error).name === 'AbortError');
});
