// The provider's state, at the exchange and at a logout everywhere, on Postgres, each rule below held against the provider
// double, which providerScenarios.test.ts holds to a live provider's answers:
//   - the exchange asks the user's state once, through the port's `admit`: a user the provider disabled or deleted, or
//     whose sessions there a logout everywhere ended, mints nothing, and a provider that cannot be asked mints nothing;
//   - the session's instant is read before the provider is asked, so the session ends by the admission plus the lifetime;
//   - a request that left mints nothing, before the provider and before the insert;
//   - a logout everywhere ends the subject's sessions at the provider first, outside any transaction, then ours whatever
//     the provider answered, and reports what it answered.
//
// Needs a server, as the suites of services/core/src/repositories/ (testing/scratchDatabase.ts).

import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import type { SessionTerminator, TokenVerifier } from '../../../../packages/auth-server/src/index.ts';
import { PostgresSessionStore } from '../repositories/authenticationSessions.ts';
import { createScratchDatabase, type ScratchDatabase } from '../repositories/testing/scratchDatabase.ts';
import { createSessionMint, type Minted, type MintRequest } from './mint.ts';
import type { SessionStore } from './ports.ts';
import { createSessionReader } from './sessions.ts';
import { createSubjectSessions } from './subjectSessions.ts';
import { boundClient } from './testing/boundClient.ts';
import { identityProvider, type IdentityProvider } from './testing/identityProvider.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase(); });
after(async () => { await s?.drop(); });
beforeEach(async () => { await s.sql`DELETE FROM core.authentication_sessions; DELETE FROM core.authentication_barriers`.simple(); });

const START = Date.UTC(2026, 9, 29, 12, 0, 0);
type Clock = { now: () => number; advance(ms: number): void };
function clock(): Clock {
    let ms = START;
    return { now: () => ms, advance: (d) => { ms += d; } };
}

/** The one client of this suite: every session bound to its key, every token committing to it. */
const CLIENT = boundClient();
const COMMITTED = { claims: { nonce: CLIENT.nonce } };

function layerOf(idp: IdentityProvider, at: Clock, options: { verifier?: TokenVerifier; store?: SessionStore; terminator?: SessionTerminator } = {}) {
    const store = options.store ?? new PostgresSessionStore(s.db);
    const mint = createSessionMint({ verifier: options.verifier ?? idp.verifier, terminator: options.terminator ?? idp.terminator, store, now: at.now });
    const reader = createSessionReader({ store, now: at.now });
    return {
        mint: (token: string, request: Omit<MintRequest, 'binding'> = {}) => mint.mint(token, { binding: CLIENT.binding, ...request }),
        resolve: (bearer: string) => reader.resolve(bearer, CLIENT.thumbprint),
        logout: async (bearer: string) => (await reader.logout(bearer, CLIENT.thumbprint)) === 'revoked',
        ...createSubjectSessions({ store, terminator: options.terminator ?? idp.terminator, now: at.now }),
    };
}

function minted(result: Minted): Extract<Minted, { ok: true }> {
    assert.ok(result.ok, `no session was minted: ${result.ok ? '' : result.reason}`);
    return result;
}

const sessionRows = async () => Number((await s.sql`SELECT count(*) AS n FROM core.authentication_sessions`)[0].n);

// ------------------------------------------------------------------------------------------------ the exchange

test('the exchange asks the user\'s state once: a disabled or deleted user mints nothing, an enabled one does', async () => {
    const idp = await identityProvider(COMMITTED);
    const layer = layerOf(idp, clock());
    // The permission: a live user mints, and the provider is asked once.
    const live = minted(await layer.mint(await idp.token('alice')));
    assert.equal(idp.introspections(), 1);
    assert.equal((await layer.resolve(live.token)).ok, true);
    // Disabled at the provider: the token verifies, and mints nothing.
    const token = await idp.token('alice');
    idp.disable('alice');
    assert.deepEqual(await layer.mint(token), { ok: false, reason: 'subject_not_admitted' });
    // Enabled again: the same token is admitted again, as the live provider does (tools/idp/scenarios.ts).
    idp.enable('alice');
    minted(await layer.mint(token));
    // Deleted: nothing, whatever token.
    const bobs = await idp.token('bob');
    idp.remove('bob');
    assert.deepEqual(await layer.mint(bobs), { ok: false, reason: 'subject_not_admitted' });
    assert.equal(idp.introspections(), 4, 'one question per exchange, never more');
    assert.equal(await sessionRows(), 2);
});

test('a session minted before the disable lives to its own end, and the provider is asked nothing on its requests', async () => {
    // With no periodic revalidation and no back-channel, what a disable leaves is the remaining life of the sessions
    // already minted: the lifetime, an hour at most.
    const idp = await identityProvider(COMMITTED);
    const at = clock();
    const layer = layerOf(idp, at);
    const session = minted(await layer.mint(await idp.token('alice')));
    idp.disable('alice');
    const asked = idp.introspections();
    at.advance(3_599_999);
    assert.equal((await layer.resolve(session.token)).ok, true);
    at.advance(1);
    assert.equal((await layer.resolve(session.token)).ok, false);
    assert.equal(idp.introspections(), asked, 'a request asks the provider nothing');
});

test('a provider that cannot be asked mints nothing: refused credentials, an address nothing answers', async () => {
    const idp = await identityProvider(COMMITTED);
    for (const variant of ['refused_credentials', 'unreachable'] as const) {
        const layer = layerOf(idp, clock(), { verifier: idp.port(variant).verifier });
        assert.deepEqual(await layer.mint(await idp.token('alice')), { ok: false, reason: 'subject_state_unavailable' }, variant);
    }
    assert.equal(await sessionRows(), 0);
});

test('the session\'s instant is read before the provider is asked, so it ends by the admission plus the lifetime', async () => {
    // A provider slow to answer -- five seconds on the layer's clock -- moves neither the session's start nor its end.
    const idp = await identityProvider(COMMITTED);
    const at = clock();
    const slow: TokenVerifier = {
        verify: (token) => idp.verifier.verify(token),
        admit: async (token, options) => { const subject = await idp.verifier.admit(token, options); at.advance(5_000); return subject; },
    };
    const session = minted(await layerOf(idp, at, { verifier: slow }).mint(await idp.token('alice')));
    assert.equal(session.session.expiresAt.getTime(), START + 3_600_000);
});

test('a request that left mints nothing: before the provider is asked, and before the insert', async () => {
    const idp = await identityProvider(COMMITTED);
    const layer = layerOf(idp, clock());
    // Before anything: no question to the provider, no statement.
    const gone = new AbortController();
    gone.abort();
    assert.deepEqual(await layer.mint(await idp.token('alice'), { signal: gone.signal }), { ok: false, reason: 'exchange_abandoned' });
    assert.equal(idp.introspections(), 0);
    // Inside the transaction, after the provider admitted it: the request leaves as the store opens it.
    const real = new PostgresSessionStore(s.db);
    const leaving = new AbortController();
    const leavesInside: SessionStore = {
        resolve: (proof) => real.resolve(proof),
        revoke: (proof) => real.revoke(proof),
        rotateKey: (proof, next, until) => real.rotateKey(proof, next, until),
        readmit: (subject) => real.readmit(subject), holdsKey: (subject, thumbprint) => real.holdsKey(subject, thumbprint), logoutOrder: () => real.logoutOrder(),
        forSubject: (subject, lock, work) => real.forSubject(subject, lock, async (tx) => { leaving.abort(); return work(tx); }),
    };
    const inside = layerOf(idp, clock(), { store: leavesInside });
    assert.deepEqual(await inside.mint(await idp.token('alice'), { signal: leaving.signal }), { ok: false, reason: 'exchange_abandoned' });
    assert.equal(idp.introspections(), 1);
    assert.equal(await sessionRows(), 0, 'a session nobody received was stored');
    // The permission: the same layer, a request that stays, mints.
    minted(await inside.mint(await idp.token('alice'), { signal: new AbortController().signal }));
    assert.equal(await sessionRows(), 1);
});

// ------------------------------------------------------------------------------------------------ a logout everywhere

test('a logout everywhere ends the subject\'s sessions at the provider before ours, outside any transaction', async () => {
    const idp = await identityProvider(COMMITTED);
    const real = new PostgresSessionStore(s.db);
    const order: string[] = [];
    const watching: SessionStore = {
        resolve: (proof) => real.resolve(proof),
        revoke: (proof) => real.revoke(proof),
        rotateKey: (proof, next, until) => real.rotateKey(proof, next, until),
        readmit: (subject) => real.readmit(subject), holdsKey: (subject, thumbprint) => real.holdsKey(subject, thumbprint), logoutOrder: () => real.logoutOrder(),
        forSubject: (subject, lock, work) => { order.push(`transaction ${lock}`); return real.forSubject(subject, lock, work); },
    };
    const terminator: SessionTerminator = {
        endSessions: async (subject, options) => { order.push(`provider ${subject}`); return idp.terminator.endSessions(subject, options); },
    };
    const layer = layerOf(idp, clock(), { store: watching, terminator });
    const old = await idp.token('alice');
    const session = minted(await layer.mint(old));
    order.length = 0;
    assert.deepEqual(await layer.revokeSubject('alice'), { revoked: 1, provider: 'ended' });
    assert.deepEqual(order, ['provider alice', 'transaction revoke']);
    assert.equal((await layer.resolve(session.token)).ok, false);
    // The old token is inactive at the provider: the exchange refuses it; a new sign-in mints.
    assert.deepEqual(await layer.mint(old), { ok: false, reason: 'subject_not_admitted' });
    minted(await layer.mint(await idp.token('alice')));
});

test('a logout everywhere revokes ours whatever the provider answered, and reports it', async () => {
    const idp = await identityProvider(COMMITTED);
    const at = clock();
    for (const [variant, provider] of [['refused_credentials', 'credentials_unavailable'], ['unreachable', 'credentials_unavailable'],
        ['without_permission', 'termination_unavailable']] as const) {
        const layer = layerOf(idp, at, { terminator: idp.port(variant).terminator });
        const session = minted(await layer.mint(await idp.token('alice')));
        assert.deepEqual(await layer.revokeSubject('alice'), { revoked: 1, provider }, variant);
        assert.equal((await layer.resolve(session.token)).ok, false, `${variant}: our session outlived a failed provider call`);
    }
    // A subject the provider does not know: its sessions here are revoked all the same.
    const layer = layerOf(idp, at);
    const session = minted(await layer.mint(await idp.token('carol')));
    idp.remove('carol');
    assert.deepEqual(await layer.revokeSubject('carol'), { revoked: 1, provider: 'subject_unknown' });
    assert.equal((await layer.resolve(session.token)).ok, false);
});
