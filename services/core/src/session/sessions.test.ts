// The session layer on Postgres, with the identity port itself in front of it (testing/identityProvider.ts) and a clock the suite
// owns, each rule of a session a lesson below: its mint and the provider's calls, a provider's token refused on a request, the bearer
// kept as its digest alone, an end, a logout and a revocation read in both forms of the check, and the statements a request costs.
//
// Needs a server, as the suites of services/core/src/repositories/ (testing/scratchDatabase.ts), and a superuser for the
// statement log, as services/core/src/repositories/transactionLevel.test.ts.

import { after, before, beforeEach, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { connectDatabase, type Executor } from '../../../../packages/db/src/index.ts';
import { bearerSecretHash } from '../bearer/bearerSecret.ts';
import { PostgresSessionStore } from '../repositories/authenticationSessions.ts';
import { readSearchFactsUnderSession } from '../repositories/spaceReadFacts.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from '../repositories/testing/scratchDatabase.ts';
import { heldRelay } from '../repositories/testing/heldRelay.ts';
import { statementLog } from '../repositories/testing/statementLog.ts';
import { ADMIN_SESSION_LIFETIME_MAX_SECONDS, AUTHENTICATION_SESSION_LIFETIME_MAX_SECONDS } from '../schema/identity-access.ts';
import {
    createSessionMint, SESSION_LIFETIME_SECONDS_DEFAULT, SESSION_LIFETIME_SECONDS_MAX, SessionConfigurationError, type Minted, type MintRequest,
} from './mint.ts';
import type { SessionProof, SessionStore, SubjectLock, SubjectTransaction } from './ports.ts';
import { createSessionReader, SUBJECT_MAX_BYTES } from './sessions.ts';
import { createSubjectSessions, type SubjectSessions } from './subjectSessions.ts';
import { boundClient } from './testing/boundClient.ts';
import { identityProvider, type IdentityProvider } from './testing/identityProvider.ts';
import type { SessionTerminator } from '../../../../packages/auth-server/src/index.ts';
import { heldWaiters } from '../repositories/testing/waits.ts';

let s: ScratchDatabase;
const PROJECT = 'prj-session';
const SPACE = 'space-session';
const SCOPE = { projectId: PROJECT } as const;

before(async () => {
    s = await createScratchDatabase();
    // A project alice reads in as a member of its Space, for the facts the session's subject is read for.
    await s.sql`INSERT INTO core.users (subject) VALUES ('owner'), ('alice')`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name)
                VALUES (${PROJECT}, 'owner', 'Sessions')`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${PROJECT}, ${SPACE}, 'A Space')`;
    await s.sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by) VALUES (${PROJECT}, ${SPACE}, 'alice', 'owner')`;
});
after(async () => { await s?.drop(); });
beforeEach(async () => {
    await s.sql`DELETE FROM core.authentication_sessions; DELETE FROM core.authentication_barriers; DELETE FROM core.logout_epochs; DELETE FROM core.logout_clock`.simple();
});

/** The instant every test starts at, on the layer's clock; the provider's tokens are on the system's. */
const START = Date.UTC(2026, 9, 19, 12, 0, 0);

type Clock = { now: () => number; set(ms: number): void; advance(ms: number): void };
function clock(): Clock {
    let ms = START;
    return { now: () => ms, set: (v) => { ms = v; }, advance: (d) => { ms += d; } };
}

/** The one client of these suites: every session here is bound to its key, every token commits to it, every proof is of it. */
const CLIENT = boundClient();

/** What the provider signs for that client: a suite's tokens carry its commitment. */
const COMMITTED = { claims: { nonce: CLIENT.nonce } };

/** The reads as that client makes them, its proof verified. */
type Reads = {
    prove(bearer: string): SessionProof | null;
    resolve(bearer: string): ReturnType<ReturnType<typeof createSessionReader>['resolve']>;
    /** Whether the logout revoked it. */
    logout(bearer: string): Promise<boolean>;
};

/** The layer's three parts in one object, which no module but a suite builds: the exchange's mint, the reads, the subject's operations. */
type Layer = { mint(token: string, request?: Omit<MintRequest, 'binding'>): Promise<Minted> } & Reads & SubjectSessions;

/** The reads over a store, as that client makes them. */
function readsOf(store: Pick<SessionStore, 'resolve' | 'revoke' | 'rotateKey'>, now: () => number): Reads {
    const reader = createSessionReader({ store, now });
    return {
        prove: (bearer) => reader.prove(bearer, CLIENT.thumbprint),
        resolve: (bearer) => reader.resolve(bearer, CLIENT.thumbprint),
        logout: async (bearer) => (await reader.logout(bearer, CLIENT.thumbprint)) === 'revoked',
    };
}

/** A layer over the scratch database, or over another client's, with the provider and the clock given. */
function layerOf(idp: IdentityProvider, at: Clock, options: { lifetimeSeconds?: number; db?: Executor } = {}): Layer {
    const store = new PostgresSessionStore(options.db ?? s.db);
    const mint = createSessionMint({
        verifier: idp.verifier, terminator: idp.terminator, store, now: at.now,
        ...(options.lifetimeSeconds === undefined ? {} : { lifetimeSeconds: options.lifetimeSeconds }),
    });
    return {
        mint: (token, request = {}) => mint.mint(token, { binding: CLIENT.binding, ...request }),
        ...readsOf(store, at.now),
        ...createSubjectSessions({ store, terminator: idp.terminator, now: at.now }),
    };
}

/** A session minted, or the test fails there. */
function minted(result: Minted): Extract<Minted, { ok: true }> {
    assert.ok(result.ok, `no session was minted: ${result.ok ? '' : result.reason}`);
    return result;
}

/** The check inside a request's first statement, which carries it. */
async function underSession(layer: Pick<Reads, 'prove'>, bearer: string, db: Executor = s.db) {
    const proof = layer.prove(bearer);
    return proof === null ? null : readSearchFactsUnderSession(db, SCOPE, proof);
}

/** The session a bearer names, live now, in both forms of the check: its id, or null, from each, which must agree. */
async function liveIn(layer: Reads, bearer: string): Promise<string | null> {
    const alone = await layer.resolve(bearer);
    const inside = await underSession(layer, bearer);
    const a = alone.ok ? alone.session.sessionId : null;
    const b = inside?.session?.sessionId ?? null;
    assert.equal(a, b, 'the check on its own and the check inside the facts answer alike');
    return a;
}

const sessionRows = async () => Number((await s.sql`SELECT count(*) AS n FROM core.authentication_sessions`)[0].n);

// ------------------------------------------------------------------------------------------------ the provider, once

test('the provider is asked once, at the authentication, and on no request after', async () => {
    const idp = await identityProvider(COMMITTED);
    const at = clock();
    const layer = layerOf(idp, at);
    const session = minted(await layer.mint(await idp.token('alice')));
    assert.equal(idp.verifyCalls(), 1);
    assert.equal(idp.keySetFetches(), 1);
    assert.equal(idp.introspections(), 1, 'the provider asked the user\'s state once, at the exchange');
    for (let i = 0; i < 50; i++) {
        at.advance(30_000);
        assert.equal(await liveIn(layer, session.token), session.session.sessionId);
    }
    assert.equal(await layer.logout(session.token), true);
    assert.equal((await layer.revokeSubject('alice')).revoked, 0);
    assert.equal(idp.verifyCalls(), 1, 'a request asked the provider');
    assert.equal(idp.keySetFetches(), 1, 'a request reached the provider');
    // The control, in the same run: another authentication is counted, so the counter above could have moved.
    minted(await layer.mint(await idp.token('alice')));
    assert.equal(idp.verifyCalls(), 2);
});

test('a session outlives the provider token it was minted from: its end is its own, and nothing reads the token again', async () => {
    const idp = await identityProvider(COMMITTED);
    const at = clock();
    const layer = layerOf(idp, at);
    // A token the provider made to last half a minute; the session lasts the default hour, on the layer's clock.
    const session = minted(await layer.mint(await idp.token('alice', { seconds: 30 })));
    assert.equal(session.session.expiresAt.getTime(), START + SESSION_LIFETIME_SECONDS_DEFAULT * 1000);
    at.advance(SESSION_LIFETIME_SECONDS_DEFAULT * 1000 - 1);
    assert.equal(await liveIn(layer, session.token), session.session.sessionId);
    assert.equal(idp.verifyCalls(), 1);
});

// ------------------------------------------------------------------------------------------------ refresh, authentication

test('the read interface takes no provider token: refreshed or not, a token is refused on a request, and the client\'s session is the same after a refresh', async () => {
    const idp = await identityProvider(COMMITTED);
    const at = clock();
    const layer = layerOf(idp, at);
    const first = await idp.token('alice');
    const session = minted(await layer.mint(first));
    const before = await layer.resolve(session.token);
    // The provider refreshes: a new token for the same subject, as a client's library fetches one before the last ends.
    at.advance(10 * 60_000);
    const refreshed = await idp.token('alice', { seconds: 3_600 });
    assert.notEqual(refreshed, first);
    const reads = readsOf(new PostgresSessionStore(s.db), at.now);
    assert.deepEqual(Object.keys(createSessionReader({ store: new PostgresSessionStore(s.db), now: at.now })).sort(), ['logout', 'prove', 'resolve', 'rotate'], 'what a request is handed');
    for (const providerToken of [first, refreshed]) {
        assert.deepEqual(await reads.resolve(providerToken), { ok: false, reason: 'malformed_bearer' });
        assert.equal(reads.prove(providerToken), null);
        assert.equal(await reads.logout(providerToken), false);
    }
    // The client's session is the same session after the refresh: its id, its subject and its end did not move.
    assert.deepEqual(await reads.resolve(session.token), before);
    assert.equal(await liveIn(reads, session.token), session.session.sessionId);
    assert.equal(await sessionRows(), 1);
    assert.equal(idp.verifyCalls(), 1);
});

test('the mint, handed a refreshed token or the same token again, mints another session: not minting at a refresh is its caller\'s rule', async () => {
    // The server cannot tell a refresh from a new authentication -- the port hands over no auth_time --, so the mint does
    // what it is asked; the client calls the exchange at a sign-in, and gate 2 keeps the mint to the exchange
    // (session-mint-only-in-the-exchange), so that no request path can call it.
    const idp = await identityProvider(COMMITTED);
    const at = clock();
    const layer = layerOf(idp, at);
    const first = await idp.token('alice');
    const one = minted(await layer.mint(first));
    at.advance(60_000);
    const two = minted(await layer.mint(await idp.token('alice', { seconds: 3_600 })));
    const three = minted(await layer.mint(first));
    assert.equal(new Set([one, two, three].map((m) => m.session.sessionId)).size, 3);
    for (const m of [one, two, three]) assert.equal(await liveIn(layer, m.token), m.session.sessionId);
    assert.equal(await sessionRows(), 3);
    assert.equal(idp.verifyCalls(), 3);
});

test('another authentication mints another session, and neither uses nor revokes the first', async () => {
    const idp = await identityProvider(COMMITTED);
    const at = clock();
    const layer = layerOf(idp, at);
    const one = minted(await layer.mint(await idp.token('alice')));
    at.advance(60_000);
    const two = minted(await layer.mint(await idp.token('alice')));
    assert.notEqual(one.token, two.token);
    assert.notEqual(one.session.sessionId, two.session.sessionId);
    assert.equal(one.session.subject, two.session.subject);
    // Each bearer reads its own session, and the first holds no revocation after the second authentication.
    assert.equal(await liveIn(layer, one.token), one.session.sessionId);
    assert.equal(await liveIn(layer, two.token), two.session.sessionId);
    const [row] = await s.sql`SELECT revoked_at FROM core.authentication_sessions WHERE session_id = ${one.session.sessionId}`;
    assert.equal(row.revoked_at, null);
    // And the end of either leaves the other.
    assert.equal(await layer.logout(two.token), true);
    assert.equal(await liveIn(layer, one.token), one.session.sessionId);
    assert.equal(await liveIn(layer, two.token), null);
});

// ------------------------------------------------------------------------------------------------ what mints nothing

test('a token the port refuses mints nothing, and its reason is the port\'s', async () => {
    const idp = await identityProvider(COMMITTED);
    const other = await identityProvider(COMMITTED);
    const layer = layerOf(idp, clock());
    const cases: Array<[string, string]> = [
        [await idp.token('alice', { seconds: -60 }), 'expired'],
        [await idp.token('alice', { audience: 'another-service' }), 'audience_mismatch'],
        // The same key id, published by another provider's key: the signature is not this provider's.
        [await other.token('alice'), 'invalid_signature'],
        ['not a token', 'malformed_token'],
    ];
    for (const [token, reason] of cases) assert.deepEqual(await layer.mint(token), { ok: false, reason });
    assert.equal(await sessionRows(), 0);
    assert.equal(idp.verifyCalls(), cases.length);
});

test('a subject no column can hold mints no session: a NUL, and an unpaired surrogate the driver would write as another subject', async () => {
    const idp = await identityProvider(COMMITTED);
    const layer = layerOf(idp, clock());
    for (const subject of [`a${String.fromCharCode(0)}b`, `${String.fromCharCode(0xd800)}x`]) {
        assert.deepEqual(await layer.mint(await idp.token(subject)), { ok: false, reason: 'subject_not_storable' });
    }
    assert.equal(await sessionRows(), 0);
    assert.equal((await layer.revokeSubject(`a${String.fromCharCode(0)}b`)).revoked, 0);
});

test('a subject past what the subject\'s index holds mints no session, and one at the bound does', async () => {
    // @lesson -- a subject the identity port admits can be past what the subject index's btree holds, which would refuse it
    // with 54000 after the token is verified: the mint refuses one past SUBJECT_MAX_BYTES as not storable, and mints one at it.
    const idp = await identityProvider(COMMITTED);
    const layer = layerOf(idp, clock());
    assert.equal(SUBJECT_MAX_BYTES, 2_048);
    // Four bytes a character, in UTF-8: 512 of them are the bound, one more is past it.
    const four = String.fromCodePoint(0x1f600);
    assert.deepEqual(await layer.mint(await idp.token(four.repeat(513))), { ok: false, reason: 'subject_not_storable' });
    assert.deepEqual(await layer.mint(await idp.token('x'.repeat(SUBJECT_MAX_BYTES + 1))), { ok: false, reason: 'subject_not_storable' });
    const at = minted(await layer.mint(await idp.token(four.repeat(512))));
    assert.equal(at.session.subject, four.repeat(512));
    assert.equal(minted(await layer.mint(await idp.token('x'.repeat(SUBJECT_MAX_BYTES)))).session.subject.length, SUBJECT_MAX_BYTES);
    assert.equal(await sessionRows(), 2);
});

test('a subject is kept as the port gave it: two subjects one case, one space or one normalization apart are two subjects', async () => {
    const idp = await identityProvider(COMMITTED);
    const layer = layerOf(idp, clock());
    const subjects = ['Alice', 'alice', ' alice ', 'ALICE'];
    const sessions = [];
    for (const subject of subjects) sessions.push(minted(await layer.mint(await idp.token(subject))));
    assert.deepEqual(sessions.map((m) => m.session.subject), subjects);
    for (const [i, m] of sessions.entries()) {
        const resolved = await layer.resolve(m.token);
        assert.ok(resolved.ok);
        assert.equal(resolved.session.subject, subjects[i]);
    }
    const stored = await s.sql`SELECT subject FROM core.authentication_sessions ORDER BY subject COLLATE "C"`;
    assert.deepEqual(stored.map((r) => r.subject), [...subjects].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
    // A revocation of one is a revocation of that one alone.
    assert.equal((await layer.revokeSubject('alice')).revoked, 1);
    assert.deepEqual(await Promise.all(sessions.map(async (m) => (await layer.resolve(m.token)).ok)), [true, false, true, true]);
    // Nor is a subject normalized: one name written composed and decomposed is two subjects.
    const composed = `ren${String.fromCharCode(0xe9)}`;
    const decomposed = `ren${String.fromCharCode(0x65, 0x301)}`;
    assert.equal(composed.normalize('NFD'), decomposed);
    const c = minted(await layer.mint(await idp.token(composed)));
    const d = minted(await layer.mint(await idp.token(decomposed)));
    assert.deepEqual([c.session.subject, d.session.subject], [composed, decomposed]);
    assert.equal((await layer.revokeSubject(composed)).revoked, 1);
    assert.deepEqual([(await layer.resolve(c.token)).ok, (await layer.resolve(d.token)).ok], [false, true]);
});

test('the session keeps the subject and nothing else of the token', async () => {
    const idp = await identityProvider(COMMITTED);
    const layer = layerOf(idp, clock());
    const claims = { email: 'alice@example.org', email_verified: true, roles: ['admin'], groups: ['finance'], name: 'Alice' };
    const session = minted(await layer.mint(await idp.token('alice', { claims })));
    assert.deepEqual(Object.keys(session).sort(), ['ok', 'session', 'token']);
    // `use` is the exchange's body's, the data plane's here, and no claim of the token's: its roles name an admin, which mints nothing of the administrator's.
    assert.deepEqual(Object.keys(session.session).sort(), ['expiresAt', 'sessionId', 'subject', 'use']);
    const resolved = await layer.resolve(session.token);
    assert.ok(resolved.ok);
    // `key` is the client's, from the exchange's body, and no claim of the token's.
    assert.deepEqual(Object.keys(resolved.session).sort(), ['expiresAt', 'key', 'sessionId', 'subject', 'use']);
    assert.ok(Object.isFrozen(session) && Object.isFrozen(session.session) && Object.isFrozen(resolved.session));
    const [row] = await s.sql`SELECT row_to_json(r)::text AS whole FROM core.authentication_sessions r`;
    const columns = Object.keys(JSON.parse(row.whole)).sort();
    assert.deepEqual(columns, ['audience', 'client_key_jwk', 'client_key_thumbprint', 'created_at', 'expires_at', 'minted_key_thumbprint', 'parent_session_id', 'previous_key_jwk', 'previous_key_thumbprint', 'previous_key_until', 'profile', 'refresh_family_id', 'revoked_at', 'session_id', 'session_use', 'subject', 'token_hash']);
    for (const value of ['alice@example.org', 'admin', 'finance', 'Alice']) assert.ok(!row.whole.includes(value), value);
});

// ------------------------------------------------------------------------------------------------ the bearer

test('the bearer is gbs_ and 32 bytes, kept only as the digest of the whole string this suite computes on its own, and in none of the row\'s columns', async () => {
    const idp = await identityProvider(COMMITTED);
    const layer = layerOf(idp, clock());
    const session = minted(await layer.mint(await idp.token('alice')));
    assert.match(session.token, /^gbs_[A-Za-z0-9_-]{43}$/);
    assert.equal(Buffer.from(session.token.slice('gbs_'.length), 'base64url').length, 32);
    const [row] = await s.sql`SELECT session_id::text AS session_id, token_hash, subject, created_at, expires_at, revoked_at,
                                     row_to_json(r)::text AS whole
                              FROM core.authentication_sessions r WHERE session_id = ${session.session.sessionId}`;
    assert.equal(row.token_hash, createHash('sha256').update(Buffer.from(session.token, 'ascii')).digest('hex'));
    assert.equal(row.subject, 'alice');
    assert.equal(row.created_at.getTime(), START);
    assert.equal(row.expires_at.getTime(), START + SESSION_LIFETIME_SECONDS_DEFAULT * 1000);
    assert.equal(row.revoked_at, null);
    assert.ok(!row.whole.includes(session.token), 'the bearer is in the row');
    for (const [column, value] of Object.entries(row)) assert.notEqual(String(value), session.token, column);
});

test('the stored digest, presented as the bearer, is refused, and the bearer it was derived from still reads its session', async () => {
    const idp = await identityProvider(COMMITTED);
    const at = clock();
    const layer = layerOf(idp, at);
    const session = minted(await layer.mint(await idp.token('alice')));
    const [{ token_hash: stored }] = await s.sql`SELECT token_hash FROM core.authentication_sessions`;
    assert.deepEqual(await layer.resolve(stored), { ok: false, reason: 'malformed_bearer' });
    assert.equal(layer.prove(stored), null);
    assert.equal(await layer.logout(stored), false);
    // Past the shape, the derivation refuses it too: the digest of the stored digest names no session.
    assert.equal(await new PostgresSessionStore(s.db).resolve({ tokenHash: bearerSecretHash(stored), at: at.now(), thumbprint: CLIENT.thumbprint }), 'no_live_session');
    assert.equal(await liveIn(layer, session.token), session.session.sessionId);
});

test('one bearer, one spelling: no other spelling of the minted bytes reads its session, in either form, nor logs it out', async () => {
    const idp = await identityProvider(COMMITTED);
    const layer = layerOf(idp, clock());
    const session = minted(await layer.mint(await idp.token('alice')));
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const secret = session.token.slice('gbs_'.length);
    const last = secret.at(-1) ?? '';
    // The last character holds two bits nothing reads: flipped, the secret decodes to the same 32 bytes.
    const lowBit = `gbs_${secret.slice(0, -1)}${alphabet[alphabet.indexOf(last) ^ 1]}`;
    assert.ok(Buffer.from(lowBit.slice('gbs_'.length), 'base64url').equals(Buffer.from(secret, 'base64url')));
    // Of a session bearer's shape, the prefix and 43 characters of the alphabet: looked up, and no session's.
    const shaped = [lowBit, `gbs_${secret.toUpperCase()}`];
    // Of another shape -- the secret without its prefix, another prefix, a character more or fewer, padding, a space,
    // another alphabet --: refused unread.
    const unshaped = [secret, `GBS_${secret}`, `gbs-${secret}`, `gbs_gbs_${secret}`,
        `${session.token}=`, `${session.token} `, ` ${session.token}`, `${session.token}A`, session.token.slice(0, -1),
        `gbs_${Buffer.from(secret, 'base64url').toString('base64')}`, Buffer.from(secret, 'base64url').toString('hex')];
    for (const spelling of [...shaped, ...unshaped]) {
        assert.notEqual(spelling, session.token);
        const reason = shaped.includes(spelling) ? 'no_live_session' : 'malformed_bearer';
        assert.deepEqual(await layer.resolve(spelling), { ok: false, reason }, JSON.stringify(spelling));
        assert.equal(layer.prove(spelling) === null, reason === 'malformed_bearer', JSON.stringify(spelling));
        assert.equal((await underSession(layer, spelling))?.session ?? null, null, JSON.stringify(spelling));
        assert.equal(await layer.logout(spelling), false, JSON.stringify(spelling));
    }
    // The control, in the same run: the minted spelling reads its session, which no spelling above logged out.
    assert.equal(await liveIn(layer, session.token), session.session.sessionId);
});

test('a revocation made by another layer, on its own connection, or written by no layer at all is refused by this one at once: nothing caches a session', async () => {
    const idp = await identityProvider(COMMITTED);
    const at = clock();
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const other = connectDatabase(url.toString(), { max: 1 });
    try {
        const here = layerOf(idp, at);
        const there = layerOf(idp, at, { db: other.db });
        const one = minted(await here.mint(await idp.token('alice')));
        const two = minted(await here.mint(await idp.token('alice')));
        for (let i = 0; i < 3; i++) assert.equal(await liveIn(here, one.token), one.session.sessionId);
        assert.equal(await there.logout(one.token), true);
        assert.equal(await liveIn(here, one.token), null);
        assert.equal(await liveIn(here, two.token), two.session.sessionId);
        assert.equal((await there.revokeSubject('alice')).revoked, 1);
        assert.equal(await liveIn(here, two.token), null);
        // A revocation no layer made, as a writer of another process would make it: nothing a layer could have seen.
        const three = minted(await here.mint(await idp.token('alice')));
        for (let i = 0; i < 3; i++) assert.equal(await liveIn(here, three.token), three.session.sessionId);
        await s.sql`UPDATE core.authentication_sessions SET revoked_at = created_at WHERE session_id = ${three.session.sessionId}`;
        assert.equal(await liveIn(here, three.token), null);
    } finally {
        await other.close();
    }
});

// ------------------------------------------------------------------------------------------------ the end, the logout, the revocation

test('a session ends at its lifetime, on the layer\'s clock, in both forms of the check; ending writes nothing, and a logout after it still closes the row', async () => {
    const idp = await identityProvider(COMMITTED);
    const at = clock();
    const layer = layerOf(idp, at, { lifetimeSeconds: 60 });
    const session = minted(await layer.mint(await idp.token('alice')));
    assert.equal(session.session.expiresAt.getTime(), START + 60_000);
    at.set(START + 59_999);
    assert.equal(await liveIn(layer, session.token), session.session.sessionId);
    at.set(START + 60_000);
    assert.equal(await liveIn(layer, session.token), null);
    assert.deepEqual(await layer.resolve(session.token), { ok: false, reason: 'no_live_session' });
    const [row] = await s.sql`SELECT revoked_at FROM core.authentication_sessions`;
    assert.equal(row.revoked_at, null);
    // Ended on this layer's clock, and perhaps not on a reader's behind it: a logout closes the row all the same, once.
    at.advance(1_000);
    assert.equal(await layer.logout(session.token), true);
    assert.equal(await layer.logout(session.token), false);
    assert.equal((await layer.revokeSubject('alice')).revoked, 0);
    const [closed] = await s.sql`SELECT revoked_at FROM core.authentication_sessions`;
    assert.equal(closed.revoked_at.getTime(), START + 61_000);
});

for (const operation of ['logout', 'revokeSubject'] as const) {
    test(`${operation} closes a session a reader still reads live, from a layer whose clock is 2 s ahead of the reader's`, async () => {
        // @lesson -- a revocation closes every row it names not revoked yet, whatever the revoker's clock: one that chose
        // its rows by the reads' predicate at the revoker's instant, 2 s ahead, would leave the shorter session, a second
        // from its end on the reader's clock, accepted, alone and inside the facts.
        const idp = await identityProvider(COMMITTED);
        const reading = clock();
        const reader = layerOf(idp, reading);
        // The shorter session half an hour, the longer the hour, past which no layer mints; the reader's clock a second
        // from the shorter's end.
        const one = minted(await layerOf(idp, reading, { lifetimeSeconds: 1_800 }).mint(await idp.token('alice')));
        const two = minted(await reader.mint(await idp.token('alice')));
        reading.set(START + 1_799_000);
        const revoker = layerOf(idp, { ...reading, now: () => reading.now() + 2_000 });
        assert.equal(await liveIn(reader, one.token), one.session.sessionId, 'the control: the session is live for the reader');
        if (operation === 'logout') {
            assert.equal(await revoker.logout(two.token), true, 'the control: the longer session is revocable');
            assert.equal(await revoker.logout(one.token), true);
        } else {
            assert.equal((await revoker.revokeSubject('alice')).revoked, 2);
        }
        assert.equal(await liveIn(reader, two.token), null, 'the control: the longer session was revoked');
        assert.equal(await liveIn(reader, one.token), null, 'a revocation closes this session on another process too');
    });
}

test('a logout revokes the session its bearer names, and only that one; a second logout finds nothing', async () => {
    const idp = await identityProvider(COMMITTED);
    const at = clock();
    const layer = layerOf(idp, at);
    const one = minted(await layer.mint(await idp.token('alice')));
    const two = minted(await layer.mint(await idp.token('alice')));
    at.advance(5 * 60_000);
    assert.equal(await layer.logout(one.token), true);
    assert.equal(await liveIn(layer, one.token), null);
    assert.deepEqual(await layer.resolve(one.token), { ok: false, reason: 'no_live_session' });
    assert.equal(await liveIn(layer, two.token), two.session.sessionId);
    assert.equal(await layer.logout(one.token), false);
    // Revoked at the logout's instant, and kept.
    const rows = await s.sql`SELECT session_id::text AS id, revoked_at FROM core.authentication_sessions ORDER BY created_at, session_id`;
    assert.equal(rows.length, 2);
    const revoked = new Map(rows.map((r) => [r.id, r.revoked_at === null ? null : r.revoked_at.getTime()]));
    assert.equal(revoked.get(one.session.sessionId), START + 5 * 60_000);
    assert.equal(revoked.get(two.session.sessionId), null);
});

test('a revocation of a subject revokes every live session of that subject, and no other\'s', async () => {
    const idp = await identityProvider(COMMITTED);
    const at = clock();
    const layer = layerOf(idp, at);
    const alice: Array<Extract<Minted, { ok: true }>> = [];
    for (let i = 0; i < 3; i++) alice.push(minted(await layer.mint(await idp.token('alice'))));
    const bob = minted(await layer.mint(await idp.token('bob')));
    at.advance(60_000);
    assert.equal((await layer.revokeSubject('alice')).revoked, 3);
    for (const session of alice) assert.equal(await liveIn(layer, session.token), null);
    assert.equal(await liveIn(layer, bob.token), bob.session.sessionId);
    assert.equal((await layer.revokeSubject('alice')).revoked, 0);
    assert.equal((await layer.revokeSubject('nobody')).revoked, 0);
    // A session minted after the revocation is a new authentication's, and lives.
    const again = minted(await layer.mint(await idp.token('alice')));
    assert.equal(await liveIn(layer, again.token), again.session.sessionId);
});

// ------------------------------------------------------------------------------------------------ the barrier

test('a barred subject mints nothing, with a provider token still valid, until it is readmitted; a logout everywhere lets it mint again with a new sign-in', async () => {
    // @lesson -- revoking a subject's rows alone would leave a provider token still valid free to mint again, for the
    // token's remaining life plus a whole session: a barrier stops the next mint, whatever the provider holds. A logout
    // everywhere lets the user back in, with a new sign-in, since it ends the user's sessions at the provider too, which
    // then holds the old token inactive.
    const idp = await identityProvider(COMMITTED);
    const at = clock();
    const layer = layerOf(idp, at);
    const token = await idp.token('alice', { seconds: 600 });
    const first = minted(await layer.mint(token));
    at.advance(1_000);
    assert.deepEqual(await layer.revokeSubject('alice'), { revoked: 1, provider: 'ended' });
    assert.equal(idp.terminations(), 1, 'the logout everywhere reached the provider');
    assert.equal(await liveIn(layer, first.token), null);
    assert.deepEqual(await layer.mint(token), { ok: false, reason: 'subject_not_admitted' }, 'the old token mints no more');
    const signedInAgain = await idp.token('alice', { seconds: 600 });
    const again = minted(await layer.mint(signedInAgain));
    at.advance(1_000);
    assert.equal(await layer.barSubject('alice'), 1);
    assert.equal(idp.terminations(), 1, 'a barrier asks the provider nothing');
    assert.equal(await liveIn(layer, again.token), null);
    const rows = await sessionRows();
    assert.deepEqual(await layer.mint(signedInAgain), { ok: false, reason: 'subject_barred' });
    assert.deepEqual(await layer.mint(await idp.token('alice', { seconds: 3_600 })), { ok: false, reason: 'subject_barred' });
    assert.equal(await sessionRows(), rows, 'a barred mint stored a session');
    // Another subject is its own, and a second barrier writes nothing new.
    const bob = minted(await layer.mint(await idp.token('bob')));
    assert.equal(await layer.barSubject('alice'), 0);
    assert.equal(await liveIn(layer, bob.token), bob.session.sessionId);
    // Readmitted, the same token mints again, and what the barrier closed stays closed.
    assert.equal(await layer.readmitSubject('alice'), true);
    assert.equal(await layer.readmitSubject('alice'), false);
    const back = minted(await layer.mint(signedInAgain));
    assert.equal(await liveIn(layer, back.token), back.session.sessionId);
    for (const closed of [first, again]) assert.equal(await liveIn(layer, closed.token), null);
    // A subject no row can hold has no session and no barrier, and nothing is sent for it.
    assert.equal(await layer.barSubject(`a${String.fromCharCode(0)}b`), 0);
    assert.equal(await layer.readmitSubject(`${String.fromCharCode(0xd800)}x`), false);
});

/** Where a transaction of a subject's sessions stops: right before or after one of its steps, so behind the subject's lock. */
type Pause = { readonly lock: SubjectLock; readonly step: keyof SubjectTransaction; readonly when: 'before' | 'after' };

/**
 * The mint's three places: the lock held and nothing read; no barrier read -- the barrier and the logout's epoch read in one statement,
 * `standing` -- and nothing inserted; the session inserted, not committed.
 */
const MINT_PAUSES: readonly Pause[] = [
    { lock: 'mint', step: 'standing', when: 'before' }, { lock: 'mint', step: 'standing', when: 'after' }, { lock: 'mint', step: 'insert', when: 'after' },
];

/** The barrier's three: the lock held and nothing written; the barrier written; the sessions revoked, not committed. */
const BAR_PAUSES: readonly Pause[] = [
    { lock: 'revoke', step: 'bar', when: 'before' }, { lock: 'revoke', step: 'bar', when: 'after' }, { lock: 'revoke', step: 'revokeAll', when: 'after' },
];

const placeOf = (pause: Pause | null) => (pause === null ? 'nowhere' : `${pause.when} ${pause.step}`);

/**
 * A store whose first transaction under `pause.lock` stops at `pause`, holding what it has taken, until released.
 * Released before it arrives, it does not stop.
 */
function pausing(real: SessionStore, pause: Pause | null) {
    let release!: () => void;
    let reached!: () => void;
    const released = new Promise<void>((r) => { release = r; });
    const arrived = new Promise<void>((r) => { reached = r; });
    let first = true;
    const stop = async () => {
        if (!first) return;
        first = false;
        reached();
        await released;
    };
    const store: SessionStore = {
        resolve: (proof) => real.resolve(proof),
        revoke: (proof) => real.revoke(proof),
        rotateKey: (proof, next, until) => real.rotateKey(proof, next, until),
        readmit: (subject) => real.readmit(subject), holdsKey: (subject, thumbprint) => real.holdsKey(subject, thumbprint), logoutOrder: () => real.logoutOrder(),
        forSubject: (subject, lock, work) => real.forSubject(subject, lock, (tx) => work(pause === null || lock !== pause.lock ? tx : new Proxy(tx, {
            get(target, prop, receiver) {
                const value: unknown = Reflect.get(target, prop, receiver);
                if (typeof value !== 'function') return value;
                if (prop !== pause.step) return value.bind(target);
                return async (...args: unknown[]) => {
                    if (pause.when === 'before') await stop();
                    const result: unknown = await value.apply(target, args);
                    if (pause.when === 'after') await stop();
                    return result;
                };
            },
        }))),
    };
    return { store, arrived, release };
}

/** Whether a backend of the scratch database waits for the subject's lock, held by a backend that blocks it. */
async function waitsForTheSubjectLock(): Promise<boolean> {
    return (await heldWaiters(s.sql, s.name)).some((w) => w.locktype === 'advisory');
}

/**
 * What an operation started beside a stopped transaction does: it reaches a place of its own (`arrived`), it finishes, or
 * it waits for the subject's lock the stopped one holds -- polled, with the deadline bounding the failure.
 */
async function meeting(t: TestContext, done: Promise<unknown>, arrived?: Promise<void>): Promise<'reached a place' | 'finished' | 'waited' | 'stuck'> {
    const seen = { arrived: false, settled: false };
    arrived?.then(() => { seen.arrived = true; });
    done.then(() => { seen.settled = true; }, () => { seen.settled = true; });
    for (const deadline = Date.now() + 10_000; ;) {
        if (seen.arrived) return 'reached a place';
        if (seen.settled) return 'finished';
        if (await waitsForTheSubjectLock()) return 'waited';
        if (Date.now() > deadline || t.signal.aborted) return 'stuck';
        await new Promise((r) => setTimeout(r, 5));
    }
}

/** The product's client on the scratch database: the one that names READ COMMITTED in its BEGIN (packages/db/src/index.ts). */
function productClient() {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    return connectDatabase(url.toString(), { max: 6 });
}

test('a mint already verified and a barrier, interleaved in every order, leave no session live beside the barrier', { timeout: 120_000 }, async (t) => {
    // A mint that has verified its token and inserts while the barrier is written leaves no live session. Each transaction
    // stops at each of its places in turn, holding what it took, while the other starts, stopping at one of its own or
    // nowhere, and the two are let go in either order: the second waits for the first's lock, seen in pg_locks, so a mint
    // first is revoked by the barrier and a barrier first is read by the mint; without the lock some orders would commit a
    // session beside the barrier. Through the product's client, as the layer runs: its BEGIN names the level the lock holds at.
    const idp = await identityProvider(COMMITTED);
    const product = productClient();
    const results: Array<{ case: string; met: string; minted: string; liveBesideTheBarrier: number; barriers: number }> = [];
    try {
        for (const firstOne of ['mint', 'bar'] as const) {
            const secondOne = firstOne === 'mint' ? 'bar' : 'mint';
            for (const pause of firstOne === 'mint' ? MINT_PAUSES : BAR_PAUSES) {
                for (const secondPause of [null, ...(firstOne === 'mint' ? BAR_PAUSES : MINT_PAUSES)]) {
                    for (const firstLetGo of secondPause === null ? [true] : [true, false]) {
                        await s.sql`DELETE FROM core.authentication_sessions; DELETE FROM core.authentication_barriers; DELETE FROM core.logout_epochs; DELETE FROM core.logout_clock`.simple();
                        const token = await idp.token('alice');
                        const at = clock();
                        const first = pausing(new PostgresSessionStore(product.db), pause);
                        const second = pausing(new PostgresSessionStore(product.db), secondPause);
                        const start = (which: 'mint' | 'bar', store: SessionStore): Promise<Minted | number> => (which === 'mint'
                            ? createSessionMint({ verifier: idp.verifier, terminator: idp.terminator, store, now: at.now }).mint(token, { binding: CLIENT.binding })
                            : createSubjectSessions({ store, terminator: idp.terminator, now: at.now }).barSubject('alice'));
                        const firstDone = start(firstOne, first.store);
                        await first.arrived;
                        const secondDone = start(secondOne, second.store);
                        const met = await meeting(t, secondDone, second.arrived);
                        if (firstLetGo || met === 'waited' || met === 'stuck') {
                            // A second that waits for the first's lock goes only once the first does: let go first, it
                            // passes its own place at once.
                            if (!firstLetGo) second.release();
                            first.release();
                            await firstDone;
                            second.release();
                            await secondDone;
                        } else {
                            second.release();
                            await secondDone;
                            first.release();
                            await firstDone;
                        }
                        const mint = (firstOne === 'mint' ? await firstDone : await secondDone) as Minted;
                        const [{ live, barriers }] = await s.sql`
                            SELECT (SELECT count(*)::int FROM core.authentication_sessions WHERE subject = 'alice' AND revoked_at IS NULL) AS live,
                                   (SELECT count(*)::int FROM core.authentication_barriers WHERE subject = 'alice') AS barriers`;
                        const reader = readsOf(new PostgresSessionStore(s.db), at.now);
                        results.push({
                            case: `${firstOne} stopped ${placeOf(pause)}, then ${secondOne} stopping ${placeOf(secondPause)}, ${firstLetGo ? firstOne : secondOne} let go first`,
                            met,
                            minted: mint.ok ? `minted, ${await liveIn(reader, mint.token) === null ? 'dead' : 'live'}` : mint.reason,
                            liveBesideTheBarrier: barriers > 0 ? live : 0,
                            barriers,
                        });
                    }
                }
            }
        }
    } finally {
        await product.close();
    }
    assert.equal(results.length, 42);
    // The property first, so that a run without the lock shows which orders broke it.
    assert.deepEqual(results.filter((r) => r.liveBesideTheBarrier > 0 || r.barriers !== 1).map((r) => r.case), [], 'a session live beside the barrier');
    assert.deepEqual(results.filter((r) => r.met !== 'waited').map((r) => `${r.case}: ${r.met}`), [], 'the second waited for the first');
    // And the order the lock gives: the one that took it first is the one whose write the other sees.
    assert.deepEqual([...new Set(results.map((r) => `${r.case.split(' ')[0]} first: ${r.minted}`))].sort(),
        ['bar first: subject_barred', 'mint first: minted, dead']);
});

test('the subject\'s lock: one subject\'s mints share it, a revocation of the subject takes it alone, and another subject\'s transactions never meet it', { timeout: 60_000 }, async (t) => {
    // What the lock does, beyond the statements' text: a mint taking it exclusively, a logout everywhere taking it shared,
    // or one key for every subject, is red here.
    const idp = await identityProvider(COMMITTED);
    const at = clock();
    const product = productClient();
    try {
        const store = () => new PostgresSessionStore(product.db);
        const mintWith = (with_: SessionStore) => {
            const mint = createSessionMint({ verifier: idp.verifier, terminator: idp.terminator, store: with_, now: at.now });
            return { mint: (token: string) => mint.mint(token, { binding: CLIENT.binding }) };
        };
        const subjectsWith = (with_: SessionStore) => createSubjectSessions({ store: with_, terminator: idp.terminator, now: at.now });
        const reader = readsOf(store(), at.now);
        const token = await idp.token('alice');
        // A mint of alice stopped after its insert, holding the lock shared: another mint of alice does not wait for it.
        const first = pausing(store(), { lock: 'mint', step: 'insert', when: 'after' });
        const firstDone = mintWith(first.store).mint(token);
        await first.arrived;
        const second = mintWith(store()).mint(token);
        assert.equal(await meeting(t, second), 'finished', "one subject's mints share the lock");
        // A logout everywhere waits for the mint still holding the lock, and then revokes what it inserted.
        const revoked = subjectsWith(store()).revokeSubject('alice');
        assert.equal(await meeting(t, revoked), 'waited', 'a revocation of the subject waits for a mint in flight');
        first.release();
        const one = minted(await firstDone);
        assert.equal((await revoked).revoked, 2);
        for (const m of [one, minted(await second)]) assert.equal(await liveIn(reader, m.token), null);
        // The logout everywhere ended alice's sessions at the provider too: the old token mints no more, a new sign-in does.
        assert.deepEqual(await mintWith(store()).mint(token), { ok: false, reason: 'subject_not_admitted' });
        const signedInAgain = await idp.token('alice');
        // A barrier of alice stopped after writing it, holding the lock alone: bob's mint does not meet it, alice's waits.
        const bar = pausing(store(), { lock: 'revoke', step: 'bar', when: 'after' });
        const barDone = subjectsWith(bar.store).barSubject('alice');
        await bar.arrived;
        const bobs = mintWith(store()).mint(await idp.token('bob'));
        assert.equal(await meeting(t, bobs), 'finished', "another subject's mint does not meet the lock");
        const alices = mintWith(store()).mint(signedInAgain);
        assert.equal(await meeting(t, alices), 'waited', "the barred subject's mint waits for the barrier");
        bar.release();
        assert.equal(await barDone, 0);
        assert.deepEqual(await alices, { ok: false, reason: 'subject_barred' });
        assert.ok((await bobs).ok);
        assert.equal(await subjectsWith(store()).readmitSubject('alice'), true);
        // A logout everywhere stopped after its revocation, holding the lock alone: a mint verified meanwhile waits, and comes after
        // it. A sign-in made after the provider ended the sessions it had, but whose order was read before the kill's commit, is refused
        // there, its order below the epoch the kill raised; the next authentication, whose order is read after the commit, mints.
        const everywhere = pausing(store(), { lock: 'revoke', step: 'revokeAll', when: 'after' });
        const everywhereDone = subjectsWith(everywhere.store).revokeSubject('alice');
        await everywhere.arrived;
        assert.deepEqual(await mintWith(store()).mint(signedInAgain), { ok: false, reason: 'subject_not_admitted' });
        const next = mintWith(store()).mint(await idp.token('alice'));
        assert.equal(await meeting(t, next), 'waited', 'a mint waits for a logout everywhere');
        everywhere.release();
        await everywhereDone;
        assert.deepEqual(await next, { ok: false, reason: 'begun_before_kill' }, 'begun before the kill\'s commit, whatever the provider said');
        const after = minted(await mintWith(store()).mint(await idp.token('alice')));
        assert.equal(await liveIn(reader, after.token), after.session.sessionId);
    } finally {
        await product.close();
    }
});

test('a readmission lifts its own subject\'s barrier, and no other\'s', async () => {
    // Two subjects barred and one readmitted: with one alone, a readmission that lifted every barrier would pass.
    const idp = await identityProvider(COMMITTED);
    const layer = layerOf(idp, clock());
    for (const subject of ['alice', 'bob']) assert.equal(await layer.barSubject(subject), 0);
    assert.equal(await layer.readmitSubject('alice'), true);
    minted(await layer.mint(await idp.token('alice')));
    assert.deepEqual(await layer.mint(await idp.token('bob')), { ok: false, reason: 'subject_barred' });
    const barred = await s.sql`SELECT subject FROM core.authentication_barriers ORDER BY subject`;
    assert.deepEqual(barred.map((r) => r.subject), ['bob']);
});

test('a subject no session can be stored for has none to revoke, and no barrier to write or lift: nothing is sent for it', async () => {
    // Sent, a blank subject or one past the subject's bound would fail the barrier's INSERT, 23514 and 54000, where a
    // revocation of the same subject finds nothing: none is sent.
    const calls: string[] = [];
    const real = new PostgresSessionStore(s.db);
    const counting: SessionStore = {
        resolve: (proof) => real.resolve(proof),
        revoke: (proof) => real.revoke(proof),
        rotateKey: (proof, next, until) => real.rotateKey(proof, next, until),
        readmit: (subject) => { calls.push('readmit'); return real.readmit(subject); }, holdsKey: (subject, thumbprint) => real.holdsKey(subject, thumbprint), logoutOrder: () => real.logoutOrder(),
        forSubject: (subject, lock, work) => { calls.push(lock); return real.forSubject(subject, lock, work); },
    };
    // And the provider: a logout everywhere of a subject no session can be stored for sends it nothing either.
    const ended: string[] = [];
    const terminator: SessionTerminator = { endSessions: async (subject) => { ended.push(subject); return 'ended'; } };
    const subjects = createSubjectSessions({ store: counting, terminator, now: clock().now });
    const blank = String.fromCharCode(32);
    const blankOfTrimsClass = `${String.fromCharCode(9)}${String.fromCharCode(0xa0)}`;
    for (const subject of [blank, blankOfTrimsClass, 'x'.repeat(SUBJECT_MAX_BYTES + 1), `a${String.fromCharCode(0)}b`, `${String.fromCharCode(0xd800)}x`]) {
        assert.equal((await subjects.revokeSubject(subject)).revoked, 0, JSON.stringify(subject.slice(0, 8)));
        assert.equal(await subjects.barSubject(subject), 0, JSON.stringify(subject.slice(0, 8)));
        assert.equal(await subjects.readmitSubject(subject), false, JSON.stringify(subject.slice(0, 8)));
    }
    assert.deepEqual(calls, []);
    assert.deepEqual(ended, []);
    // The control: a subject at the bound is sent, barred, and readmitted.
    const atTheBound = 'x'.repeat(SUBJECT_MAX_BYTES);
    assert.equal(await subjects.barSubject(atTheBound), 0);
    assert.equal(await subjects.readmitSubject(atTheBound), true);
    assert.deepEqual(calls, ['revoke', 'readmit']);
});

// ------------------------------------------------------------------------------------------------ the lifetime

test('the lifetime is a whole number of seconds from one to an hour, and an hour unless the deployment says less', async () => {
    // @lesson -- the hour is the layer's own limit, below the schema's ceiling, which is any writer's: a lifetime past the
    // hour, 2 or 12 hours, is refused at construction.
    const idp = await identityProvider(COMMITTED);
    assert.equal(SESSION_LIFETIME_SECONDS_MAX, 3_600);
    assert.equal(SESSION_LIFETIME_SECONDS_DEFAULT, SESSION_LIFETIME_SECONDS_MAX);
    assert.equal(AUTHENTICATION_SESSION_LIFETIME_MAX_SECONDS, 43_200);
    for (const lifetimeSeconds of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, SESSION_LIFETIME_SECONDS_MAX + 1, 7_200,
        AUTHENTICATION_SESSION_LIFETIME_MAX_SECONDS, AUTHENTICATION_SESSION_LIFETIME_MAX_SECONDS + 1]) {
        assert.throws(() => layerOf(idp, clock(), { lifetimeSeconds }), SessionConfigurationError, String(lifetimeSeconds));
    }
    // The permission: the hour itself, a shorter one, and the default, which is the hour.
    for (const lifetimeSeconds of [1, 600, SESSION_LIFETIME_SECONDS_MAX, undefined]) {
        const session = minted(await layerOf(idp, clock(), lifetimeSeconds === undefined ? {} : { lifetimeSeconds }).mint(await idp.token('alice')));
        assert.equal(session.session.expiresAt.getTime(), START + (lifetimeSeconds ?? SESSION_LIFETIME_SECONDS_MAX) * 1000);
    }
    // The ceiling holds whoever writes the row: one second past it is refused by its CHECK, and the ceiling itself is not.
    const key = boundClient();
    const write = (seconds: number) => s.sql`INSERT INTO core.authentication_sessions (token_hash, subject, created_at, expires_at, profile, session_use, client_key_jwk, client_key_thumbprint, minted_key_thumbprint)
        VALUES (${bearerSecretHash(`ceiling-${seconds}`)}, 'alice', ${new Date(START)}, ${new Date(START + seconds * 1000)}, 'bound', 'data', ${s.sql.json(key.key.jwk as never)}, ${key.thumbprint}, ${key.thumbprint})`;
    await write(AUTHENTICATION_SESSION_LIFETIME_MAX_SECONDS);
    await assert.rejects(write(AUTHENTICATION_SESSION_LIFETIME_MAX_SECONDS + 1),
        (e: { code?: string; constraint_name?: string }) => e.code === '23514' && e.constraint_name === 'authentication_sessions_lifetime_chk');
});

test('a clock that gives no instant is a fault, and no session is decided on it; the latest instant still decides', async () => {
    // @lesson -- the latest instant the layer decides at is the last millisecond of 9999 less the longest lifetime: from the
    // year 10000 on, Postgres refuses with 22009 the six-digit year toISOString writes.
    const idp = await identityProvider(COMMITTED);
    // Computed here, not read off the layer: the last millisecond of 9999, less the longest lifetime.
    const latest = Date.UTC(9999, 11, 31, 23, 59, 59, 999) - AUTHENTICATION_SESSION_LIFETIME_MAX_SECONDS * 1000;
    for (const value of [Number.NaN, -1, 1.5, latest + 1, Date.UTC(10000, 0, 1), 8_640_000_000_000_000, Number.MAX_SAFE_INTEGER]) {
        const layer = layerOf(idp, { ...clock(), now: () => value });
        await assert.rejects(layer.mint(await idp.token('alice')), TypeError, String(value));
        await assert.rejects(layer.resolve(`gbs_${'A'.repeat(43)}`), TypeError, String(value));
        await assert.rejects(layer.revokeSubject('alice'), TypeError, String(value));
    }
    assert.equal(await sessionRows(), 0);
    // The control: at the latest instant, a session of the longest lifetime the layer takes is minted, read in both forms
    // and logged out. The instant keeps the schema's ceiling, any writer's, so the session ends eleven hours before it.
    const layer = layerOf(idp, { ...clock(), now: () => latest }, { lifetimeSeconds: SESSION_LIFETIME_SECONDS_MAX });
    const session = minted(await layer.mint(await idp.token('alice')));
    assert.equal(session.session.expiresAt.toISOString(), '9999-12-31T12:59:59.999Z');
    assert.equal(await liveIn(layer, session.token), session.session.sessionId);
    assert.equal(await layer.logout(session.token), true);
});

// ------------------------------------------------------------------------------------------------ the cost of a request

test('a request writes nothing: the row is the same version after a hundred reads in both forms, and a logout is a new one', async () => {
    const idp = await identityProvider(COMMITTED);
    const at = clock();
    const layer = layerOf(idp, at);
    const session = minted(await layer.mint(await idp.token('alice')));
    const version = async () => (await s.sql`SELECT xmin::text AS xmin, ctid::text AS ctid FROM core.authentication_sessions
                                             WHERE session_id = ${session.session.sessionId}`)[0];
    const first = await version();
    for (let i = 0; i < 50; i++) {
        at.advance(1_000);
        assert.ok((await layer.resolve(session.token)).ok);
        assert.notEqual((await underSession(layer, session.token))?.session ?? null, null);
    }
    assert.deepEqual(await version(), first, 'a read wrote the row');
    // The control, in the same run: a write is seen by the same measure.
    assert.equal(await layer.logout(session.token), true);
    assert.notDeepEqual(await version(), first);
});

test('a request is one statement with the check inside its first statement, two with it on its own, and none for a bearer of no session\'s shape; the barrier costs the mint alone; each operation\'s round trips counted on the socket', async () => {
    const idp = await identityProvider(COMMITTED);
    const at = clock();
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const log = await statementLog(url.toString());
    // The client's round trips, counted where they cross: a relay before the log, on the one connection the pool opens.
    const relay = await heldRelay(log.url);
    const product = connectDatabase(relay.url, { max: 1 });
    const counts: Record<string, string[]> = {};
    const roundTrips: Record<string, number> = {};
    const texts: Record<string, string[]> = {};
    try {
        const layer = layerOf(idp, at, { db: product.db });
        // The driver's own first statement -- its read of the array types, once a connection -- is not the layer's.
        await product.db.execute('SELECT 1');
        const measure = async (label: string, work: () => Promise<unknown>) => {
            log.clear();
            const before = relay.counts();
            await work();
            texts[label] = log.statements().map((text) => text.trim());
            counts[label] = texts[label].map((text) => text.split(/\s+/)[0].toLowerCase());
            assert.equal(relay.counts().connections, before.connections, `${label}: on the connection open already`);
            roundTrips[label] = relay.counts().roundTrips - before.roundTrips;
        };
        let token = '';
        await measure('mint', async () => { token = minted(await layer.mint(await idp.token('alice'))).token; });
        await measure('a request, the check inside the facts', async () => {
            const under = await underSession(layer, token, product.db);
            assert.ok(under !== null && under.session !== null && under.facts.project !== null);
            assert.equal(under.carry.view.spaces[0]?.facts.subjectIsMember, true);
        });
        await measure('a request, the check on its own and then the facts', async () => {
            const resolved = await layer.resolve(token);
            assert.ok(resolved.ok);
            assert.equal((await underSession(layer, token, product.db))?.session?.sessionId, resolved.session.sessionId);
        });
        await measure('a bearer of no session\'s shape', async () => {
            assert.deepEqual(await layer.resolve('not a session'), { ok: false, reason: 'malformed_bearer' });
            assert.equal(await underSession(layer, 'not a session', product.db), null);
        });
        await measure('logout', async () => { assert.equal(await layer.logout(token), true); });
        await measure('a revocation of a subject', async () => { assert.equal((await layer.revokeSubject('alice')).revoked, 0); });
        await measure('a barrier', async () => { assert.equal(await layer.barSubject('alice'), 0); });
        await measure('a mint of a barred subject', async () => { assert.deepEqual(await layer.mint(await idp.token('alice')), { ok: false, reason: 'subject_barred' }); });
        await measure('a readmission', async () => { assert.equal(await layer.readmitSubject('alice'), true); });
    } finally {
        await product.close();
        await relay.close();
        await log.close();
    }
    assert.deepEqual(counts, {
        // The control: the log sees a write, and sees it as one. The logout clock, read before the provider is asked; then the mint's
        // transaction: its BEGIN, the subject's lock, the barrier's and the epoch's read in one statement, the session, the COMMIT.
        'mint': ['select', 'begin', 'select', 'select', 'insert', 'commit'],
        'a request, the check inside the facts': ['select'],
        'a request, the check on its own and then the facts': ['select', 'select'],
        'a bearer of no session\'s shape': [],
        // One statement, its write and the probe of another key's bearer in it.
        'logout': ['with'],
        // The sessions' revocation, then the MCP hosts' flows and refresh families, and their codes in a statement of their own, the
        // logout's epoch raised after them in it.
        'a revocation of a subject': ['begin', 'select', 'update', 'with', 'with', 'commit'],
        // The barrier, the sessions' revocation, the keys' in every project and the MCP hosts' flows, refresh families and codes, the
        // epoch raised after the codes, in one transaction.
        'a barrier': ['begin', 'select', 'insert', 'update', 'with', 'with', 'with', 'commit'],
        'a mint of a barred subject': ['select', 'begin', 'select', 'select', 'commit'],
        'a readmission': ['delete'],
    });
    // The round trips: a BEGIN, a COMMIT and a statement of no parameter one each, a statement with parameters two -- the logout's
    // order the mint's one of no parameter.
    assert.deepEqual(roundTrips, {
        'mint': 9,
        'a request, the check inside the facts': 2,
        'a request, the check on its own and then the facts': 4,
        'a bearer of no session\'s shape': 0,
        'logout': 2,
        'a revocation of a subject': 10,
        'a barrier': 14,
        'a mint of a barred subject': 7,
        'a readmission': 2,
    });
    // The level is named in the BEGIN, so a mint reads the barrier with a snapshot taken after the lock; and the reads
    // name no barrier: it is the mint's alone.
    assert.match(texts['mint'][0], /core\.logout_clock/, 'the order, before the provider is asked');
    assert.equal(texts['mint'][1].toLowerCase(), 'begin isolation level read committed');
    assert.match(texts['mint'][2], /^select pg_catalog\.pg_advisory_xact_lock_shared\(/);
    assert.match(texts['a revocation of a subject'][1], /^select pg_catalog\.pg_advisory_xact_lock\(/);
    // A kill's commit flushed before it is seen, at least as `local` and never below the session's setting, in its lock's statement; a
    // mint's as the session's (the behaviour, read inside each transaction: authenticationSessions.test.ts).
    for (const label of ['a revocation of a subject', 'a barrier']) {
        assert.match(texts[label][1], /pg_catalog\.set_config\('synchronous_commit', CASE pg_catalog\.current_setting\('synchronous_commit'\) WHEN 'off' THEN 'local' ELSE pg_catalog\.current_setting\('synchronous_commit'\) END, true\)/, label);
    }
    assert.doesNotMatch(texts['mint'][2], /synchronous_commit/);
    for (const label of ['a request, the check inside the facts', 'a request, the check on its own and then the facts']) {
        assert.ok(texts[label].every((text) => !text.includes('authentication_barriers')), label);
    }
    assert.ok(texts['mint'][3].includes('core.authentication_barriers') && texts['mint'][3].includes('core.logout_epochs'), 'the control: the mint reads the barrier and the epoch');
});

// ------------------------------------------------------------------------------------------------ the bound credential

/** A token of `subject` committed to `client`'s key, minted by the layer's mint under that client's binding, the closure asked or not. */
function mintOf(idp: IdentityProvider, at: Clock, store: SessionStore) {
    const mint = createSessionMint({ verifier: idp.verifier, terminator: idp.terminator, store, now: at.now });
    return {
        async as(client: ReturnType<typeof boundClient>, subject: string, closeCompromise = false) {
            return mint.mint(await idp.token(subject, { claims: { nonce: client.nonce } }), { binding: client.binding, closeCompromise });
        },
    };
}

test('a session is bound as its token commits: the row holds the key, its thumbprint and its profile; the read returns them; another key reads nothing', async () => {
    const idp = await identityProvider();
    const at = clock();
    const store = new PostgresSessionStore(s.db);
    const honest = boundClient();
    const session = minted(await mintOf(idp, at, store).as(honest, 'alice'));
    const [row] = await s.sql`SELECT profile, client_key_jwk, client_key_thumbprint, previous_key_jwk, previous_key_thumbprint, previous_key_until FROM core.authentication_sessions`;
    assert.deepEqual({ ...row }, { profile: 'bound', client_key_jwk: honest.key.jwk, client_key_thumbprint: honest.thumbprint, previous_key_jwk: null, previous_key_thumbprint: null, previous_key_until: null });
    const reader = createSessionReader({ store, now: at.now });
    const read = await reader.resolve(session.token, honest.thumbprint);
    assert.ok(read.ok);
    assert.deepEqual(read.session.key, { profile: 'bound', clientKeyJwk: honest.key.jwk, clientKeyThumbprint: honest.thumbprint, previousKeyJwk: null, previousKeyThumbprint: null, previousKeyUntil: null });
    assert.deepEqual(await reader.resolve(session.token, boundClient().thumbprint), { ok: false, reason: 'client_proof_invalid' }, 'another key: no row handed over');
    const proof = reader.prove(session.token, boundClient().thumbprint);
    assert.ok(proof !== null);
    assert.deepEqual(await readSearchFactsUnderSession(s.db, SCOPE, proof), { session: null }, 'inside the facts too');
    const withNoKey = reader.prove(session.token, null);
    assert.ok(withNoKey !== null);
    assert.ok((await readSearchFactsUnderSession(s.db, SCOPE, withNoKey)).session !== null, 'the sealed route\'s proof compares no key: its statement returns them, and the proof is verified in memory');
});

test('the administrator\'s session: minted for its use when the exchange asks, 15 minutes at most or the configured lifetime when shorter, its use in the row and in every read of it; the data plane\'s unless asked', async () => {
    const idp = await identityProvider(COMMITTED);
    assert.equal(ADMIN_SESSION_LIFETIME_MAX_SECONDS, 900);
    const layer = layerOf(idp, clock());
    const data = minted(await layer.mint(await idp.token('alice')));
    const admin = minted(await layer.mint(await idp.token('alice'), { use: 'admin' }));
    assert.deepEqual([data.session.use, data.session.expiresAt.getTime()], ['data', START + SESSION_LIFETIME_SECONDS_MAX * 1000], 'the data plane\'s, an hour');
    assert.deepEqual([admin.session.use, admin.session.expiresAt.getTime()], ['admin', START + ADMIN_SESSION_LIFETIME_MAX_SECONDS * 1000], 'the administrator\'s, 15 minutes');
    const rows = await s.sql`SELECT session_use, extract(epoch FROM expires_at - created_at)::int AS seconds FROM core.authentication_sessions ORDER BY session_use`;
    assert.deepEqual(rows.map((r) => [r.session_use, r.seconds]), [['admin', ADMIN_SESSION_LIFETIME_MAX_SECONDS], ['data', SESSION_LIFETIME_SECONDS_MAX]]);
    // Every read hands the use over: on its own, and inside a first statement.
    for (const [bearer, use] of [[data.token, 'data'], [admin.token, 'admin']] as const) {
        const alone = await layer.resolve(bearer);
        assert.ok(alone.ok);
        assert.equal(alone.session.use, use);
        assert.equal((await underSession(layer, bearer))?.session?.use, use);
    }
    // A configured lifetime shorter than 15 minutes is the administrator's too; one longer is not.
    const short = minted(await layerOf(idp, clock(), { lifetimeSeconds: 600 }).mint(await idp.token('alice'), { use: 'admin' }));
    assert.equal(short.session.expiresAt.getTime(), START + 600_000);
    // The closure of a compromise mints the use it is asked for, and revokes both.
    const closing = boundClient();
    const closed = minted(await createSessionMint({ verifier: idp.verifier, terminator: idp.terminator, store: new PostgresSessionStore(s.db), now: clock().now })
        .mint(await idp.token('alice', { claims: { nonce: closing.nonce } }), { binding: closing.binding, closeCompromise: true, use: 'admin' }));
    assert.equal(closed.session.use, 'admin');
    assert.deepEqual([(await layer.resolve(data.token)).ok, (await layer.resolve(admin.token)).ok], [false, false], 'the closure revokes the subject\'s sessions of either use');
    // A use outside the two is a fault of the caller's, before any statement.
    const before = await sessionRows();
    await assert.rejects(layer.mint(await idp.token('alice'), { use: 'root' as never }), TypeError);
    assert.equal(await sessionRows(), before);
});

test('a token that commits to no key mints nothing, nor to another: the port read the nonce, and the mint refuses, before any transaction', async () => {
    const idp = await identityProvider();
    const at = clock();
    const counting = { real: new PostgresSessionStore(s.db), opened: 0 };
    const store: SessionStore = {
        resolve: (proof) => counting.real.resolve(proof), revoke: (proof) => counting.real.revoke(proof), rotateKey: (proof, next, until) => counting.real.rotateKey(proof, next, until), readmit: (subject) => counting.real.readmit(subject), holdsKey: (subject, thumbprint) => counting.real.holdsKey(subject, thumbprint), logoutOrder: () => counting.real.logoutOrder(),
        forSubject: (subject, lock, work) => { counting.opened += 1; return counting.real.forSubject(subject, lock, work); },
    };
    const mint = createSessionMint({ verifier: idp.verifier, terminator: idp.terminator, store, now: at.now });
    const honest = boundClient();
    const thief = boundClient();
    assert.deepEqual(await mint.mint(await idp.token('alice'), { binding: honest.binding }), { ok: false, reason: 'exchange_key_required' }, 'no nonce');
    assert.deepEqual(await mint.mint(await idp.token('alice', { claims: { nonce: 'n-0S6_WzA2Mj' } }), { binding: honest.binding }), { ok: false, reason: 'exchange_key_required' }, 'a nonce of no commitment');
    assert.deepEqual(await mint.mint(await idp.token('alice', { claims: { nonce: honest.nonce } }), { binding: thief.binding }), { ok: false, reason: 'exchange_key_unbound' }, 'the thief\'s key, the honest commitment');
    assert.deepEqual(await mint.mint(await idp.token('alice', { claims: { nonce: honest.nonce } }), { binding: { ...honest.binding, nonceSalt: new Uint8Array(16) } }), { ok: false, reason: 'exchange_key_unbound' }, 'the honest key, another salt');
    assert.equal(counting.opened, 0, 'no transaction');
    assert.equal(await sessionRows(), 0);
    assert.equal(idp.introspections(), 4, 'the provider asked once each, as the port does before any of it');
    minted(await mint.mint(await idp.token('alice', { claims: { nonce: honest.nonce } }), { binding: honest.binding }));
    assert.equal(await sessionRows(), 1, 'the control');
});

test('the closure of a compromise: every session of the subject revoked, the thief\'s among them, the new one alone live; a mint without it revokes nothing; the statements in their order, under the exclusive lock', async () => {
    const idp = await identityProvider();
    const at = clock();
    const store = new PostgresSessionStore(s.db);
    const reader = createSessionReader({ store, now: at.now });
    const mint = mintOf(idp, at, store);
    const honest = boundClient();
    const thief = boundClient();
    const held = minted(await mint.as(honest, 'alice'));
    const another = minted(await mint.as(honest, 'alice'));
    const bobs = minted(await mint.as(honest, 'bob'));
    const without = minted(await mint.as(honest, 'alice'));
    assert.ok((await reader.resolve(held.token, honest.thumbprint)).ok, 'a mint without the closure revokes nothing');
    // The thief, with the old key, rotates the session it stole toward its own, as the ordinary rotation lets any holder of the key.
    const rotated = await reader.rotate(held.token, honest.thumbprint, { jwk: thief.key.jwk, thumbprint: thief.thumbprint });
    assert.deepEqual(rotated, { rotated: true });
    assert.ok((await reader.resolve(held.token, thief.thumbprint)).ok, 'the thief holds it');
    const fresh = boundClient();
    const closed = minted(await mint.as(fresh, 'alice', true));
    assert.deepEqual(await reader.resolve(held.token, thief.thumbprint), { ok: false, reason: 'no_live_session' }, 'the thief\'s rotated session is dead');
    assert.deepEqual(await reader.resolve(another.token, honest.thumbprint), { ok: false, reason: 'no_live_session' });
    assert.deepEqual(await reader.resolve(without.token, honest.thumbprint), { ok: false, reason: 'no_live_session' });
    assert.ok((await reader.resolve(closed.token, fresh.thumbprint)).ok, 'the new session lives');
    assert.ok((await reader.resolve(bobs.token, honest.thumbprint)).ok, 'another subject\'s does');
    const stamps = await s.sql`SELECT count(*)::int AS revoked FROM core.authentication_sessions WHERE subject = 'alice' AND revoked_at IS NOT NULL`;
    assert.equal(stamps[0].revoked, 3);
    const steps: string[] = [];
    const real = new PostgresSessionStore(s.db);
    const spying: SessionStore = {
        resolve: (proof) => real.resolve(proof), revoke: (proof) => real.revoke(proof), rotateKey: (proof, next, until) => real.rotateKey(proof, next, until), readmit: (subject) => real.readmit(subject), holdsKey: (subject, thumbprint) => real.holdsKey(subject, thumbprint), logoutOrder: () => real.logoutOrder(),
        forSubject: (subject, lock, work) => { steps.push(`lock ${lock}`); return real.forSubject(subject, lock, (tx) => work(new Proxy(tx, {
            get(target, prop, receiver) {
                const value: unknown = Reflect.get(target, prop, receiver);
                if (typeof value !== 'function') return value;
                return (...args: unknown[]) => { steps.push(String(prop)); return value.apply(target, args); };
            },
        }))); },
    };
    minted(await mintOf(idp, at, spying).as(boundClient(), 'alice', true));
    assert.deepEqual(steps, ['lock revoke', 'holdsKey', 'revokeAll', 'revokeKeys', 'closeFamilies', 'barred', 'insert'], 'the exclusive lock, whether a row holds the key, the revocation of the sessions and of the keys, the closure of the refresh families, the barrier, the insert, in that order');
    steps.length = 0;
    minted(await mintOf(idp, at, spying).as(boundClient(), 'alice'));
    assert.deepEqual(steps, ['lock mint', 'standing', 'insert'], 'the control: an ordinary mint, the shared lock and no revocation, its barrier and its epoch read in one step');
});

test('the closure of a barred subject mints nothing: its barrier read after the exclusive lock, as the mint reads it, whatever the provider still vouches for', async () => {
    const idp = await identityProvider();
    const at = clock();
    const store = new PostgresSessionStore(s.db);
    const mint = mintOf(idp, at, store);
    const reader = createSessionReader({ store, now: at.now });
    const honest = boundClient();
    const held = minted(await mint.as(honest, 'alice'));
    const layer = layerOf(idp, at);
    await layer.barSubject('alice');
    assert.deepEqual(await mint.as(boundClient(), 'alice', true), { ok: false, reason: 'subject_barred' });
    assert.equal(await sessionRows(), 1, 'nothing inserted');
    assert.deepEqual(await reader.resolve(held.token, honest.thumbprint), { ok: false, reason: 'no_live_session' });
    // The permission: readmitted, it closes, and mints.
    assert.equal(await layer.readmitSubject('alice'), true);
    minted(await mint.as(boundClient(), 'alice', true));
});

test('the closure waits for a mint in flight and revokes it; a mint that comes during the closure waits for it, and is refused, begun before the kill, where the next authentication mints: the exclusive lock, seen in pg_locks', { timeout: 60_000 }, async (t) => {
    // The closure takes the lock exclusively: with the shared lock it would not wait for the thief's mint in flight, and the
    // thief's key would be alive right after the closure.
    const idp = await identityProvider();
    const at = clock();
    const product = productClient();
    try {
        const store = () => new PostgresSessionStore(product.db);
        const reader = createSessionReader({ store: store(), now: at.now });
        const thief = boundClient();
        const honest = boundClient();
        const inFlight = pausing(store(), { lock: 'mint', step: 'insert', when: 'after' });
        const thiefMinting = mintOf(idp, at, inFlight.store).as(thief, 'alice');
        await inFlight.arrived;
        const closing = mintOf(idp, at, store()).as(honest, 'alice', true);
        assert.equal(await meeting(t, closing), 'waited', 'the closure waits for the mint that holds the lock shared');
        inFlight.release();
        const stolen = minted(await thiefMinting);
        const closed = minted(await closing);
        assert.deepEqual(await reader.resolve(stolen.token, thief.thumbprint), { ok: false, reason: 'no_live_session' }, 'the mint in flight is revoked');
        assert.ok((await reader.resolve(closed.token, honest.thumbprint)).ok);
        // The other way round: a closure stopped after its revocation holds the lock alone; a mint waits, and comes after it -- begun
        // before the closure's commit, its order below the epoch the closure raised, it is refused; the next authentication, begun
        // after the commit, lives.
        const closure = pausing(store(), { lock: 'revoke', step: 'revokeAll', when: 'after' });
        const second = boundClient();
        const closingAgain = mintOf(idp, at, closure.store).as(second, 'alice', true);
        await closure.arrived;
        const next = boundClient();
        const nextMint = mintOf(idp, at, store()).as(next, 'alice');
        assert.equal(await meeting(t, nextMint), 'waited', 'a mint waits for the closure');
        closure.release();
        const closedAgain = minted(await closingAgain);
        assert.deepEqual(await nextMint, { ok: false, reason: 'begun_before_kill' }, 'a mint begun during the closure');
        const after = minted(await mintOf(idp, at, store()).as(next, 'alice'));
        assert.ok((await reader.resolve(closedAgain.token, second.thumbprint)).ok);
        assert.ok((await reader.resolve(after.token, next.thumbprint)).ok, 'the next authentication, which a closure lets mint');
        // A barrier against a closure, either way: a barrier first is read by the closure; a closure first is revoked by the barrier.
        const barring = pausing(store(), { lock: 'revoke', step: 'bar', when: 'after' });
        const barDone = createSubjectSessions({ store: barring.store, terminator: idp.terminator, now: at.now }).barSubject('bob');
        await barring.arrived;
        const barredClosure = mintOf(idp, at, store()).as(boundClient(), 'bob', true);
        assert.equal(await meeting(t, barredClosure), 'waited', 'the closure waits for the barrier');
        barring.release();
        await barDone;
        assert.deepEqual(await barredClosure, { ok: false, reason: 'subject_barred' });
        const closureFirst = pausing(store(), { lock: 'revoke', step: 'insert', when: 'after' });
        const carol = boundClient();
        const carolClosing = mintOf(idp, at, closureFirst.store).as(carol, 'carol', true);
        await closureFirst.arrived;
        const barLater = createSubjectSessions({ store: store(), terminator: idp.terminator, now: at.now }).barSubject('carol');
        assert.equal(await meeting(t, barLater), 'waited', 'a barrier waits for the closure in flight');
        closureFirst.release();
        const carols = minted(await carolClosing);
        assert.equal(await barLater, 1, 'and revokes the session it minted');
        assert.deepEqual(await reader.resolve(carols.token, carol.thumbprint), { ok: false, reason: 'no_live_session' });
    } finally {
        await product.close();
    }
});

test('a request that left inside a closure: what it revoked stays revoked, and nothing is minted; once the provider was asked, our half is done all the same; before it, nothing at all', async () => {
    const idp = await identityProvider();
    const at = clock();
    const real = new PostgresSessionStore(s.db);
    const honest = boundClient();
    const held = minted(await mintOf(idp, at, real).as(honest, 'alice'));
    const mint = createSessionMint({ verifier: idp.verifier, terminator: idp.terminator, store: real, now: at.now });
    const gone = new AbortController();
    gone.abort();
    assert.deepEqual(await mint.mint(await idp.token('alice', { claims: { nonce: honest.nonce } }), { binding: honest.binding, closeCompromise: true, signal: gone.signal }), { ok: false, reason: 'exchange_abandoned' });
    const reader = createSessionReader({ store: real, now: at.now });
    assert.ok((await reader.resolve(held.token, honest.thumbprint)).ok, 'left before the lock: nothing revoked');
    const leaving = new AbortController();
    const leavesAfterTheRevocation: SessionStore = {
        resolve: (proof) => real.resolve(proof), revoke: (proof) => real.revoke(proof), rotateKey: (proof, next, until) => real.rotateKey(proof, next, until), readmit: (subject) => real.readmit(subject), holdsKey: (subject, thumbprint) => real.holdsKey(subject, thumbprint), logoutOrder: () => real.logoutOrder(),
        forSubject: (subject, lock, work) => real.forSubject(subject, lock, (tx) => work(new Proxy(tx, {
            get(target, prop, receiver) {
                const value: unknown = Reflect.get(target, prop, receiver);
                if (typeof value !== 'function') return value;
                return prop === 'revokeAll' ? async (...args: unknown[]) => { const out: unknown = await value.apply(target, args); leaving.abort(); return out; } : value.bind(target);
            },
        }))),
    };
    const closing = createSessionMint({ verifier: idp.verifier, terminator: idp.terminator, store: leavesAfterTheRevocation, now: at.now });
    const before = await sessionRows();
    const closer = boundClient();
    assert.deepEqual(await closing.mint(await idp.token('alice', { claims: { nonce: closer.nonce } }), { binding: closer.binding, closeCompromise: true, signal: leaving.signal }), { ok: false, reason: 'exchange_abandoned' });
    assert.equal(await sessionRows(), before, 'no session nobody received');
    assert.deepEqual(await reader.resolve(held.token, honest.thumbprint), { ok: false, reason: 'no_live_session' }, 'and the revocation stands: the client asked for it, and asks again for its session');
    // Left while the provider was asked: its half is done, and leaving does not leave ours undone.
    const other = boundClient();
    const standing = minted(await mintOf(idp, at, real).as(other, 'bob'));
    const leftAtTheProvider = new AbortController();
    const asked = createSessionMint({ verifier: idp.verifier, terminator: { endSessions: async () => { leftAtTheProvider.abort(); return 'ended'; } }, store: real, now: at.now });
    const rowsBefore = await sessionRows();
    const late = boundClient();
    assert.deepEqual(await asked.mint(await idp.token('bob', { claims: { nonce: late.nonce } }), { binding: late.binding, closeCompromise: true, signal: leftAtTheProvider.signal }), { ok: false, reason: 'exchange_abandoned' });
    assert.equal(await sessionRows(), rowsBefore, 'nothing minted');
    assert.deepEqual(await reader.resolve(standing.token, other.thumbprint), { ok: false, reason: 'no_live_session' }, 'ours revoked');
});

test('the key rule again behind the lock: a row that got there after the first reading is read there, with nothing revoked', async () => {
    const idp = await identityProvider();
    const at = clock();
    const real = new PostgresSessionStore(s.db);
    const honest = boundClient();
    const held = minted(await mintOf(idp, at, real).as(honest, 'carol'));
    const late = createSessionMint({ verifier: idp.verifier, terminator: idp.terminator, now: at.now, store: { holdsKey: async () => false, logoutOrder: () => real.logoutOrder(), forSubject: (subject, lock, work) => real.forSubject(subject, lock, work) } });
    assert.deepEqual(await late.mint(await idp.token('carol', { claims: { nonce: honest.nonce } }), { binding: honest.binding, closeCompromise: true }), { ok: false, reason: 'exchange_key_not_new' });
    assert.ok((await createSessionReader({ store: real, now: at.now }).resolve(held.token, honest.thumbprint)).ok, 'nothing revoked');
});

test('the rotation at the store: the row moves, the old key its previous until the overlap\'s end, in one statement; another key, a session not live: nothing written', async () => {
    const idp = await identityProvider();
    const at = clock();
    const store = new PostgresSessionStore(s.db);
    const reader = createSessionReader({ store, now: at.now });
    const [honest, next, thief] = [boundClient(), boundClient(), boundClient()];
    const session = minted(await mintOf(idp, at, store).as(honest, 'alice'));
    const rowOf = async () => (await s.sql`SELECT xmin::text, client_key_thumbprint, previous_key_thumbprint, previous_key_jwk, previous_key_until FROM core.authentication_sessions`)[0];
    const before = await rowOf();
    assert.deepEqual(await reader.rotate(session.token, thief.thumbprint, { jwk: next.key.jwk, thumbprint: next.thumbprint }), { rotated: false, reason: 'client_proof_invalid' });
    assert.deepEqual(await rowOf(), before, 'another key\'s proof: nothing written');
    assert.deepEqual(await reader.rotate('not a bearer', honest.thumbprint, { jwk: next.key.jwk, thumbprint: next.thumbprint }), null);
    at.advance(1_000);
    assert.deepEqual(await reader.rotate(session.token, honest.thumbprint, { jwk: next.key.jwk, thumbprint: next.thumbprint }), { rotated: true });
    const moved = await rowOf();
    assert.deepEqual([moved.client_key_thumbprint, moved.previous_key_thumbprint, moved.previous_key_jwk, moved.previous_key_until.getTime()], [next.thumbprint, honest.thumbprint, honest.key.jwk, at.now() + 65_000]);
    assert.deepEqual(await reader.rotate(session.token, honest.thumbprint, { jwk: thief.key.jwk, thumbprint: thief.thumbprint }), { rotated: false, reason: 'client_proof_invalid' }, 'the old key rotates no more');
    // A writer that forgot what the row's checks hold: a key's thumbprint on another key, whoever writes it.
    await assert.rejects(store.rotateKey({ tokenHash: bearerSecretHash(session.token), at: at.now(), thumbprint: next.thumbprint }, { jwk: thief.key.jwk, thumbprint: honest.thumbprint }, at.now() + 65_000),
        (error: { code?: string }) => error.code === '23514');
    assert.deepEqual((await reader.resolve(session.token, next.thumbprint)).ok, true, 'the row stands');
    assert.equal(await layerOf(idp, at).barSubject('alice'), 1);
    assert.deepEqual(await reader.rotate(session.token, next.thumbprint, { jwk: thief.key.jwk, thumbprint: thief.thumbprint }), { rotated: false, reason: 'no_live_session' }, 'a session not live');
});

test('the row\'s checks hold a bound session to a key, whoever writes it: bound with none, unbound with one, a thumbprint of another key, a private part, a previous key with no end', async () => {
    const honest = boundClient();
    const other = boundClient();
    const insert = (columns: Record<string, unknown>) => s.sql`
        INSERT INTO core.authentication_sessions ${s.sql({
            token_hash: bearerSecretHash(`gbs_${Math.random()}`), subject: 'alice', created_at: new Date(START), expires_at: new Date(START + 60_000), profile: 'bound', session_use: 'data',
            client_key_jwk: s.sql.json(honest.key.jwk as never), client_key_thumbprint: honest.thumbprint, minted_key_thumbprint: honest.thumbprint, ...columns,
        } as never)}`;
    const refused = async (columns: Record<string, unknown>, constraint: string) => {
        await assert.rejects(insert(columns), (error: { code?: string; constraint_name?: string }) => error.code === '23514' && error.constraint_name === constraint, constraint);
    };
    // An unbound row is an edge credential: its audience and its mother beside it, so that each refusal below is its own.
    await insert({});
    const [{ session_id: mother }] = await s.sql<{ session_id: string }[]>`SELECT session_id FROM core.authentication_sessions LIMIT 1`;
    const EDGE = { audience: 'edge-rest', parent_session_id: mother };
    await refused({ client_key_jwk: null, client_key_thumbprint: null, minted_key_thumbprint: null }, 'authentication_sessions_profile_chk');
    await refused({ minted_key_thumbprint: null }, 'authentication_sessions_minted_key_chk');
    await refused({ minted_key_thumbprint: 'not a thumbprint' }, 'authentication_sessions_minted_key_chk');
    await refused({ profile: 'unbound', client_key_jwk: null, client_key_thumbprint: null, ...EDGE }, 'authentication_sessions_minted_key_chk');
    await refused({ profile: 'unbound', ...EDGE }, 'authentication_sessions_profile_chk');
    await refused({ profile: 'other' }, 'authentication_sessions_profile_chk');
    await refused({ client_key_thumbprint: null }, 'authentication_sessions_client_key_thumbprint_chk');
    await refused({ client_key_thumbprint: other.thumbprint }, 'authentication_sessions_client_key_thumbprint_chk');
    await refused({ client_key_jwk: s.sql.json({ ...honest.key.jwk, d: honest.key.d } as never) }, 'authentication_sessions_client_key_jwk_chk');
    await refused({ client_key_jwk: s.sql.json({ ...honest.key.jwk, crv: 'P-384' } as never) }, 'authentication_sessions_client_key_jwk_chk');
    await refused({ previous_key_jwk: s.sql.json(other.key.jwk as never), previous_key_thumbprint: other.thumbprint }, 'authentication_sessions_previous_key_chk');
    await refused({ previous_key_jwk: s.sql.json(other.key.jwk as never), previous_key_thumbprint: honest.thumbprint, previous_key_until: new Date(START) }, 'authentication_sessions_previous_key_thumbprint_chk');
    await refused({ previous_key_jwk: s.sql.json({ ...other.key.jwk, d: other.key.d } as never), previous_key_thumbprint: other.thumbprint, previous_key_until: new Date(START) }, 'authentication_sessions_previous_key_jwk_chk');
    await refused({ profile: 'unbound', client_key_jwk: null, client_key_thumbprint: null, minted_key_thumbprint: null, previous_key_jwk: s.sql.json(other.key.jwk as never), previous_key_thumbprint: other.thumbprint, previous_key_until: new Date(START), ...EDGE }, 'authentication_sessions_previous_key_chk');
    // The administrator's session: a use of the two, bound, and ADMIN_SESSION_LIFETIME_MAX_SECONDS at most.
    await refused({ session_use: 'other' }, 'authentication_sessions_use_chk');
    await refused({ session_use: 'admin', expires_at: new Date(START + (ADMIN_SESSION_LIFETIME_MAX_SECONDS + 1) * 1000) }, 'authentication_sessions_use_chk');
    await refused({ session_use: 'admin', profile: 'unbound', client_key_jwk: null, client_key_thumbprint: null, minted_key_thumbprint: null, ...EDGE }, 'authentication_sessions_use_chk');
    await assert.rejects(insert({ session_use: null }), (error: { code?: string }) => error.code === '23502', 'no use, no row');
    // The controls: each form the rows can lawfully take.
    await insert({});
    await insert({ previous_key_jwk: s.sql.json(other.key.jwk as never), previous_key_thumbprint: other.thumbprint, previous_key_until: new Date(START) });
    await insert({ profile: 'unbound', client_key_jwk: null, client_key_thumbprint: null, minted_key_thumbprint: null, ...EDGE });
    await insert({ session_use: 'admin', expires_at: new Date(START + ADMIN_SESSION_LIFETIME_MAX_SECONDS * 1000) });
    await insert({ session_use: 'data', expires_at: new Date(START + (ADMIN_SESSION_LIFETIME_MAX_SECONDS + 1) * 1000) });
});
