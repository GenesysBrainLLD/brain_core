// What each operation of the authorization server costs, counted on the socket as its declaration says it
// (packages/surface/src/operations/oauth.ts, x-gb-round-trips): the statements the server's own log relays and the round trips the
// harness's relay counts (services/core/src/repositories/testing/heldRelay.ts), and the calls to the provider and to the client's
// document. The metadata none; the authorization 1 statement and 2 round trips, one document; the provider's return 2 and 4, one
// code exchanged; the consent 1 and 2; each grant of the token endpoint 5 statements and 8 round trips, the provider asked once.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { authorizationQuery, authorizationWorld, locationOf, type AuthorizationWorld } from '../oauth/testing/authorizationWorld.ts';

process.env.TZ = 'UTC';

let w: AuthorizationWorld;
before(async () => { w = await authorizationWorld({ harness: { relay: { holding: 'cancel' } } }); });
after(async () => { await w?.close(); });

/** What `step` cost: its statements' first words, the round trips, the provider's code exchanges and user states, and the documents fetched. */
async function counted<T>(step: () => Promise<T>): Promise<{ readonly result: T; readonly kinds: string[]; readonly roundTrips: number; readonly exchanges: number; readonly states: number; readonly documents: number; readonly texts: string[] }> {
    w.h.log.clear();
    const before = { roundTrips: w.h.relay!.counts().roundTrips, exchanges: w.h.idp.codeExchanges(), states: w.h.idp.userStates(), documents: w.hosts.asked.length };
    const result = await step();
    const texts = w.h.log.statements().map((text) => text.trim()).filter((text) => !/pg_catalog\.pg_type/.test(text));
    return {
        result, texts, kinds: texts.map((text) => (text.split(/\s+/)[0] as string).toLowerCase()), roundTrips: w.h.relay!.counts().roundTrips - before.roundTrips,
        exchanges: w.h.idp.codeExchanges() - before.exchanges, states: w.h.idp.userStates() - before.states, documents: w.hosts.asked.length - before.documents,
    };
}

test('each operation costs what its declaration says, warm: the metadata 0; the authorization 1 (2); the return 2 (4); the consent 1 (2); each grant 5 (8), the provider asked once a mint', async () => {
    // The pool warmed by a whole flow of its own: what is counted below is warm.
    const warm = w.host();
    await w.redeemed(warm, (await w.authorized(warm, 'costs-TEST')).searchParams.get('code') as string);

    const metadata = await counted(() => w.h.request('GET', '/.well-known/oauth-authorization-server'));
    assert.deepEqual([metadata.kinds, metadata.roundTrips], [[], 0]);

    const host = w.host();
    const authorize = await counted(() => w.authorize(authorizationQuery(host)));
    assert.deepEqual([authorize.result.status, authorize.kinds, authorize.roundTrips, authorize.documents, authorize.exchanges], [302, ['insert'], 2, 1, 0]);
    assert.match(authorize.texts[0] as string, /"oauth_authorizations"/);

    const callback = await counted(() => w.signedIn(locationOf(authorize.result), 'costs-TEST'));
    assert.deepEqual([callback.result.status, callback.kinds, callback.roundTrips, callback.exchanges, callback.states], [200, ['update', 'update'], 4, 1, 0]);

    const page = w.pageOf(callback.result);
    const consent = await counted(() => w.consent({ consent_token: page.token, decision: 'approve' }, page.cookie));
    assert.deepEqual([consent.result.status, consent.kinds, consent.roundTrips], [302, ['with'], 2]);

    const code = locationOf(consent.result).searchParams.get('code') as string;
    const redemption = await counted(() => w.redeemed(host, code));
    assert.deepEqual([redemption.result.status, redemption.kinds, redemption.roundTrips, redemption.states, redemption.exchanges], [200, ['select', 'begin', 'select', 'with', 'commit'], 8, 1, 0]);
    // The code's read first, which gives the subject; the shared lock; then the one statement, the barrier read in it.
    assert.match(redemption.texts[0] as string, /"oauth_codes"/);
    assert.match(redemption.texts[2] as string, /pg_advisory_xact_lock_shared/);
    assert.match(redemption.texts[3] as string, /core\.authentication_barriers/);

    const refresh = (redemption.result.body as { refresh_token: string }).refresh_token;
    const renewal = await counted(() => w.token({ grant_type: 'refresh_token', refresh_token: refresh, client_id: host.clientId }));
    assert.deepEqual([renewal.result.status, renewal.kinds, renewal.roundTrips, renewal.states], [200, ['select', 'begin', 'select', 'with', 'commit'], 8, 1]);
    assert.match(renewal.texts[0] as string, /"oauth_refresh_tokens"/);
    assert.match(renewal.texts[3] as string, /core\.authentication_barriers/);
});

test('a refusal before the store costs nothing: no client authentication, no grant type, a malformed verifier, another resource; no statement and no call', async () => {
    const host = w.host();
    const forms: ReadonlyArray<Readonly<Record<string, string>>> = [
        { grant_type: 'password' }, { code: 'x' },
        { grant_type: 'authorization_code', code: 'x', code_verifier: 'short', client_id: host.clientId, redirect_uri: host.redirectUri, resource: 'https://edge.suite.example/mcp' },
        { grant_type: 'refresh_token', refresh_token: 'x', client_id: host.clientId, resource: 'https://edge.suite.example/other' },
    ];
    for (const form of forms) {
        const refused = await counted(() => w.token(form));
        assert.deepEqual([refused.result.status, refused.kinds, refused.roundTrips, refused.states], [400, [], 0, 0], JSON.stringify(form));
    }
});
