// POST /v1/sessions, the authentication exchange, through the whole binding over a live Postgres, with the identity port
// itself and a key set the harness answers: the provider's token verified once, its commitment held to the key the body
// presents, a session bound to that key minted, its bearer answered once with its end and kept nowhere; a body with no key, a
// token that commits to none and one that commits to another each its 400, restart_login; every other refusal one 401
// unauthorized, its reason the outcome's; the body the one place the token is read, a body the surface's schema refuses 400
// invalid_request with its issues. The proofs of a session's binding to the client's key are here: the token a thief saw, with his
// key and with none; the honest body replayed. The closure of a compromise, its lock and its order, is
// services/core/src/session/sessions.test.ts.
//
// Needs a server: DATABASE_URL, or the pinned one (tools/db-up), as the repositories' suites.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { SessionTerminationFailed } from '../../../../packages/auth-server/src/index.ts';
import { exchangeProof, generateClientKey, newNonceSalt, nonceCommitment, type KeyHeld } from '../../../../packages/client/src/index.ts';
import { EXCHANGE_PROOF_TYP, sha256Base64url } from '../../../../packages/seal/src/index.ts';
import { newTestKey, signedCompact } from '../../../../packages/seal/src/testing/signers.ts';
import { bearerSecretHash } from '../bearer/bearerSecret.ts';
import { PostgresSessionStore } from '../repositories/authenticationSessions.ts';
import { createSubjectSessions } from '../session/subjectSessions.ts';
import { createAuthenticationExchange } from './authenticationExchange.ts';
import { CONFIGURED_ORIGINS, ORIGIN, refusal, rows, startHarness, type Harness } from './testing/harness.ts';
import { readAdministrationCaller } from '../repositories/administration.ts';
import { createSessionReader } from '../session/sessions.ts';
import { projectIdOf } from '../../../../packages/seal/src/testing/ids.ts';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

let h: Harness;
before(async () => {
    h = await startHarness();
    await rows(h).user('alice');
});
after(async () => { await h?.close(); });

/**
 * The bound of a test that waits on the server's answer: an answer that never comes fails the test there, where Node 24's
 * runner keeps a process alive as long as a test is pending. Each request carries the test's signal, which node:test
 * aborts at the bound, so the request is ended then too and the harness closes behind it. The answers take milliseconds.
 */
const WAITS = { timeout: 20_000 };

/** An exchange, ended with `signal`: a test's own. */
const exchange = (signal: AbortSignal, body: unknown, headers: Record<string, string> = {}) => h.request('POST', '/v1/sessions', { body, headers, signal });

test('a provider\'s token is exchanged once for a session bound to the key it commits to: 201, the bearer and its end, no-store and no-cache; the port asked once, the digest and the key kept and never the bearer', WAITS, async (t) => {
    const calls = h.idp.verifyCalls();
    const { body: sent, key } = await h.exchangeBody('alice');
    const reply = await exchange(t.signal, sent);
    assert.equal(reply.status, 201, JSON.stringify(reply.body));
    const body = reply.body as { bearer: string; expiresAt: string; use: string };
    assert.deepEqual(Object.keys(body).sort(), ['bearer', 'expiresAt', 'use']);
    assert.equal(body.use, 'data', 'the data plane\'s session, unless the body asks for the administrator\'s');
    assert.match(body.bearer, /^gbs_[A-Za-z0-9_-]{43}$/);
    assert.equal(body.expiresAt, new Date(h.clock.now() + 3_600_000).toISOString(), 'an hour, the session layer\'s default');
    assert.equal(reply.headers.get('cache-control'), 'no-store');
    assert.equal(reply.headers.get('pragma'), 'no-cache');
    assert.equal(h.idp.verifyCalls(), calls + 1);
    const stored = await h.scratch.sql<Array<{ token_hash: string; profile: string; client_key_jwk: unknown; client_key_thumbprint: string; previous_key_jwk: unknown }>>`SELECT token_hash, profile, client_key_jwk, client_key_thumbprint, previous_key_jwk FROM core.authentication_sessions WHERE subject = 'alice'`;
    const row = stored.find((r) => r.token_hash === bearerSecretHash(body.bearer));
    assert.ok(row !== undefined, 'its digest is kept');
    assert.ok(!stored.some((r) => r.token_hash === body.bearer), 'the bearer is not');
    assert.deepEqual([row.profile, row.client_key_jwk, row.client_key_thumbprint, row.previous_key_jwk], ['bound', key.publicJwk, key.thumbprint, null]);
});

/** The honest client's exchange with the token and the proof given: a body a suite then changes. */
async function bodyFor(subject: string, token: string, key?: KeyHeld) {
    const signed = key ?? await generateClientKey();
    const nonceSalt = newNonceSalt();
    return { key: signed, body: { providerToken: token, clientKey: signed.publicJwk, nonceSalt, proof: await exchangeProof(signed, { origin: ORIGIN, iat: Math.floor(h.clock.now() / 1000), providerToken: token }) } };
}

test('every refusal of the port or the account is one 401, the reason the outcome\'s: a token of another audience, one expired, one that is no token, and a subject barred', WAITS, async (t) => {
    const store = new PostgresSessionStore(h.scratch.db);
    await rows(h).user('barred');
    await createSubjectSessions({ store, terminator: h.idp.terminator, now: h.clock.now }).barSubject('barred');
    const key = await generateClientKey();
    const nonceSalt = newNonceSalt();
    const nonce = await nonceCommitment(key.thumbprint, nonceSalt);
    const cases = [
        ['another audience', await h.idp.token('alice', { audience: 'another-service', claims: { nonce } }), 'audience_mismatch'],
        ['expired', await h.idp.token('alice', { seconds: -60, claims: { nonce } }), 'expired'],
        ['no token', 'not.a.token', 'malformed_token'],
        ['a barred subject', await h.idp.token('barred', { claims: { nonce } }), 'subject_barred'],
    ] as const;
    const bodies = new Set<string>();
    for (const [what, providerToken, reason] of cases) {
        const proof = await exchangeProof(key, { origin: ORIGIN, iat: Math.floor(h.clock.now() / 1000), providerToken });
        const reply = await exchange(t.signal, { providerToken, clientKey: key.publicJwk, nonceSalt, proof });
        assert.equal(reply.status, 401, what);
        assert.equal(reply.headers.get('www-authenticate'), 'Bearer', what);
        bodies.add(JSON.stringify(reply.body));
        assert.deepEqual(h.answered.at(-1)?.outcome, { reason }, what);
    }
    assert.deepEqual([...bodies], [JSON.stringify(refusal('unauthorized'))]);
});

test('an administrator\'s session: the body\'s use, 201 saying it, its row the administrator\'s, its end at 15 minutes whatever the session layer\'s lifetime, bound to the key it commits to as the data plane\'s is', WAITS, async (t) => {
    const { body: sent, key } = await h.exchangeBody('alice-admin', { use: 'admin' });
    const reply = await exchange(t.signal, sent);
    assert.equal(reply.status, 201, JSON.stringify(reply.body));
    const body = reply.body as { bearer: string; expiresAt: string; use: string };
    assert.deepEqual([body.use, body.expiresAt], ['admin', new Date(h.clock.now() + 900_000).toISOString()]);
    const [row] = await h.scratch.sql<Array<{ session_use: string; client_key_thumbprint: string; expires_at: Date }>>`
        SELECT session_use, client_key_thumbprint, expires_at FROM core.authentication_sessions WHERE token_hash = ${bearerSecretHash(body.bearer)}`;
    assert.deepEqual([row?.session_use, row?.client_key_thumbprint, row?.expires_at.getTime()], ['admin', key.thumbprint, h.clock.now() + 900_000]);
    assert.equal((h.answered.at(-1)?.outcome as { use?: string } | undefined)?.use, 'admin', 'the outcome names the use it minted');
});

test('the token is read from the body alone: one in Authorization is not, a body of another shape is 400 invalid_request with no call to the port, a use of neither kind among them', WAITS, async (t) => {
    const calls = h.idp.verifyCalls();
    const { body: whole, providerToken: token } = await h.exchangeBody('alice');
    const keyMembers = { clientKey: whole.clientKey, nonceSalt: whole.nonceSalt, proof: whole.proof };
    for (const [what, body, path, code] of [
        ['no body', undefined, '', 'invalid_type'], ['no token', keyMembers, '/providerToken', 'invalid_type'], ['an empty token', { providerToken: '', ...keyMembers }, '/providerToken', 'too_small'],
        ['a number', { providerToken: 7, ...keyMembers }, '/providerToken', 'invalid_type'], ['a field besides', { ...whole, subject: 'mallory' }, '', 'unrecognized_keys'],
        ['a use of neither kind', { ...whole, use: 'root' }, '/use', 'invalid_value'], ['a closure that is no boolean', { ...whole, closeCompromise: 'yes' }, '/closeCompromise', 'invalid_type'],
        ['an empty token and no key', { providerToken: '' }, '/providerToken', 'too_small'],
    ] as const) {
        const reply = await exchange(t.signal, body, { authorization: `Bearer ${token}` });
        assert.equal(reply.status, 400, what);
        const { issues, ...rest } = reply.body as { issues: Array<{ path: string; code: string; message: string }> };
        assert.deepEqual(rest, refusal('invalid_request'), what);
        assert.deepEqual(issues.map((i) => [i.path, i.code]), [[path, code]], what);
        assert.deepEqual(h.answered.at(-1)?.outcome, { refusal: 'invalid_body' }, what);
    }
    // @lesson -- red with zod's message naming the key the client sent, its text on the wire -- a token pasted as a key's name
    // among it --: an issue says the schema's words alone, and the member by its place.
    const canary = 'CANARYq7Zx-key';
    const named = await exchange(t.signal, { ...whole, [`${canary}${token.slice(0, 150)}`]: 1 });
    assert.equal(named.status, 400, JSON.stringify(named.body));
    assert.ok(!JSON.stringify(named.body).includes(canary) && !JSON.stringify(named.body).includes(token.slice(0, 40)), JSON.stringify(named.body));
    const place = Object.keys(whole).length;
    assert.deepEqual((named.body as { issues: unknown[] }).issues, [{ path: '', code: 'unrecognized_keys', message: `the member at place ${place}, from 0, is none the object declares`, position: place }]);
    assert.equal(h.idp.verifyCalls(), calls, 'the port was asked nothing');
});

// @lesson -- red with a body's member its schema does not declare named by no place (packages/surface/src/problems.ts, schemaIssueList): the
// refusal said how many keys the object held past its own, and a client could mend none of them by it.
test('@lesson a body\'s member its schema does not declare, named with a value in four scripts, is refused by its place among the body\'s members alone, from 0, an integer-like name first as JSON.parse lists it; no line or audit row keeps what was written', WAITS, async (t) => {
    const { body: whole } = await h.exchangeBody('alice');
    const calls = h.idp.verifyCalls();
    const written: string[] = [];
    for (const name of ['velmorande', 'тевашорн', '泽瓦洛岚', 'زيفالورن']) {
        const value = `${name}-TEST-value`;
        written.push(name, value);
        // Its place among the members as sent, then with an integer-like name before the others, which JSON.parse lists first.
        for (const [body, place] of [[{ ...whole, [name]: value }, Object.keys(whole).length], [{ [name]: value, 7: value, ...whole }, 1]] as const) {
            const reply = await exchange(t.signal, body);
            assert.deepEqual([reply.status, (reply.body as { code?: string }).code], [400, 'invalid_request'], name);
            const issues = (reply.body as { issues: unknown[] }).issues;
            const at = (position: number) => ({ path: '', code: 'unrecognized_keys', message: `the member at place ${position}, from 0, is none the object declares`, position });
            assert.deepEqual(issues, place === 1 ? [at(0), at(1)] : [at(place)], `${name}: ${JSON.stringify(issues)}`);
            assert.ok(![name, value].some((text) => JSON.stringify(reply.body).includes(text)), `${name}: ${JSON.stringify(reply.body)}`);
        }
    }
    const audit = (await h.scratch.sql<Array<{ row: string }>>`SELECT pg_catalog.to_jsonb(t)::text AS row FROM core.audit_logs t`).map((r) => r.row).join('');
    assert.deepEqual(written.filter((text) => JSON.stringify(h.lines).includes(text) || audit.includes(text)), [], 'no line or audit row keeps what was written');
    assert.equal(h.idp.verifyCalls(), calls, 'the port was asked nothing');
});

test('no key, no salt or no proof is 400 exchange_key_required before the port is asked; the key, the salt or the proof out of their form 400 exchange_proof_invalid before it too', WAITS, async (t) => {
    const { body: whole, key, providerToken } = await h.exchangeBody('alice');
    const calls = h.idp.verifyCalls();
    const without = (member: string) => Object.fromEntries(Object.entries(whole).filter(([name]) => name !== member));
    for (const [what, body] of [
        ['the token alone', { providerToken }], ['no key', without('clientKey')], ['no salt', without('nonceSalt')], ['no proof', without('proof')],
    ] as const) {
        const reply = await exchange(t.signal, body);
        assert.deepEqual([reply.status, reply.body], [400, refusal('exchange_key_required')], what);
        assert.equal((reply.body as { action: string }).action, 'restart_login');
        assert.deepEqual(h.answered.at(-1)?.outcome, { refusal: 'exchange_key_required' }, what);
    }
    const iat = Math.floor(h.clock.now() / 1000);
    const thief = await generateClientKey();
    const jwk = key.publicJwk;
    const [privatePart] = [{ ...jwk, d: 'A'.repeat(43) }];
    const htu = `${ORIGIN}/v1/sessions`;
    const signedAs = (payload: Record<string, unknown>) => signedCompact(hostile, { alg: 'ES256', typ: EXCHANGE_PROOF_TYP }, payload);
    const hostile = newTestKey();
    const hostileBody = (payload: Record<string, unknown>) => ({ providerToken, clientKey: hostile.jwk, nonceSalt: whole.nonceSalt, proof: signedAs(payload) });
    const payload = { htm: 'POST', htu, iat, ath: sha256Base64url(providerToken) };
    for (const [what, body] of [
        ['a private part in the key', { ...whole, clientKey: privatePart }], ['a member a client chose', { ...whole, clientKey: { ...jwk, use: 'sig' } }], ['a coordinate off the curve', { ...whole, clientKey: { ...jwk, y: jwk.x } }],
        ['a coordinate in a second spelling', { ...whole, clientKey: { ...jwk, x: `${jwk.x.slice(0, 42)}${ALPHABET[ALPHABET.indexOf(jwk.x.at(-1) as string) ^ 1]}` } }], ['no key at all', { ...whole, clientKey: 7 }],
        ['a salt of 15 bytes', { ...whole, nonceSalt: 'AAECAwQFBgcICQoLDA0O' }], ['a salt in a second spelling', { ...whole, nonceSalt: 'AAECAwQFBgcICQoLDA0ODx' }], ['a salt that is no text', { ...whole, nonceSalt: 16 }],
        ['a proof that is no text', { ...whole, proof: 7 }], ['a proof that does not read', { ...whole, proof: 'a.b.c' }], ['another key\'s proof', { ...whole, clientKey: thief.publicJwk }],
        ['another method', hostileBody({ ...payload, htm: 'PUT' })], ['another origin', hostileBody({ ...payload, htu: `https://evil.example.test/v1/sessions` })], ['a query in htu', hostileBody({ ...payload, htu: `${htu}?x=1` })],
        ['another token', hostileBody({ ...payload, ath: sha256Base64url('TEST.other') })], ['past its window', hostileBody({ ...payload, iat: iat - 66 })], ['ahead of it', hostileBody({ ...payload, iat: iat + 6 })],
    ] as const) {
        const reply = await exchange(t.signal, body);
        assert.deepEqual([reply.status, reply.body], [400, refusal('exchange_proof_invalid')], what);
        assert.equal((reply.body as { action: string }).action, 'restart_login');
    }
    assert.equal(h.idp.verifyCalls(), calls, 'the port was asked nothing for any of them');
    // The permissions in the same run: the proof's form hostile above, honest; an alias listed; Host and X-Forwarded-* of another origin.
    assert.equal((await exchange(t.signal, whole)).status, 201);
    assert.equal(h.idp.verifyCalls(), calls + 1);
    const aliased = await h.exchangeBody('alice');
    const atAlias = await exchangeProof(aliased.key, { origin: CONFIGURED_ORIGINS[1] as string, iat, providerToken: aliased.providerToken });
    assert.equal((await exchange(t.signal, { ...aliased.body, proof: atAlias }, { 'x-forwarded-host': 'evil.example.test', 'x-forwarded-proto': 'http' })).status, 201);
});

test('a token a thief saw: with his key exchange_key_unbound; with no key exchange_key_required; the same refusals after the port, which keeps its one question; a token that commits to no key, with a key or without, exchange_key_required', WAITS, async (t) => {
    const honest = await h.exchangeBody('alice');
    const thief = await generateClientKey();
    const seen = honest.providerToken;
    const sessionsBefore = (await h.scratch.sql`SELECT count(*)::int AS n FROM core.authentication_sessions`)[0].n as number;
    const calls = h.idp.verifyCalls();
    const withHisKey = await bodyFor('alice', seen, thief);
    const his = await exchange(t.signal, withHisKey.body);
    assert.deepEqual([his.status, his.body], [400, refusal('exchange_key_unbound')]);
    assert.equal((his.body as { action: string }).action, 'restart_login');
    assert.equal(h.idp.verifyCalls(), calls + 1, 'the port verified the token, which alone says what it commits to');
    assert.deepEqual([(await exchange(t.signal, { providerToken: seen })).body], [refusal('exchange_key_required')], 'the same token with no key');
    assert.equal(h.idp.verifyCalls(), calls + 1, 'with no key the port is not asked');
    // The honest key under another salt: a commitment is to the key and the salt, and this one is not it.
    const otherSalt = await exchange(t.signal, { ...honest.body, nonceSalt: newNonceSalt() });
    assert.deepEqual([otherSalt.status, otherSalt.body], [400, refusal('exchange_key_unbound')]);
    for (const [what, claims] of [
        ['a token with no nonce', {}], ['a nonce of a flow that commits to nothing', { nonce: 'n-0S6_WzA2Mj' }], ['the prefix alone', { nonce: 'gbk1.' }], ['another version', { nonce: `gbk2.${honest.nonce.slice(5)}` }],
    ] as const) {
        const uncommitted = await bodyFor('alice', await h.idp.token('alice', { claims }));
        assert.deepEqual([(await exchange(t.signal, uncommitted.body)).body], [refusal('exchange_key_required')], `${what}, with a key`);
        assert.deepEqual(h.answered.at(-1)?.outcome, { refusal: 'exchange_key_required' }, what);
    }
    assert.equal((await h.scratch.sql`SELECT count(*)::int AS n FROM core.authentication_sessions`)[0].n, sessionsBefore, 'none of them wrote a session');
    assert.equal((await exchange(t.signal, honest.body)).status, 201, 'the control: the honest exchange of that very token');
});

test('the exchange\'s whole body replayed within its window: another session, bound to the honest key, which the thief cannot use', WAITS, async (t) => {
    const { body, key } = await h.exchangeBody('alice');
    const first = await exchange(t.signal, body);
    const replayed = await exchange(t.signal, body);
    assert.deepEqual([first.status, replayed.status], [201, 201]);
    const [honestBearer, stolenBearer] = [(first.body as { bearer: string }).bearer, (replayed.body as { bearer: string }).bearer];
    assert.notEqual(honestBearer, stolenBearer);
    const rowsOf = await h.scratch.sql<Array<{ client_key_thumbprint: string }>>`SELECT client_key_thumbprint FROM core.authentication_sessions WHERE token_hash IN (${bearerSecretHash(honestBearer)}, ${bearerSecretHash(stolenBearer)})`;
    assert.deepEqual(rowsOf.map((r) => r.client_key_thumbprint), [key.thumbprint, key.thumbprint], 'both bound to the honest key');
    // The thief holds the replayed session's bearer and his own key: no route takes it, no statement finds it.
    const thief = await generateClientKey();
    const used = await h.request('GET', '/v1/credentials/current', { headers: { authorization: `Bearer ${stolenBearer}` }, proof: { key: thief }, signal: t.signal });
    assert.deepEqual([used.status, used.body, h.answered.at(-1)?.outcome], [401, refusal('unauthorized'), { reason: 'client_proof_invalid' }]);
    const honest = await h.request('GET', '/v1/credentials/current', { headers: { authorization: `Bearer ${stolenBearer}` }, proof: { key }, signal: t.signal });
    assert.equal(honest.status, 200, 'the control: with the honest key it holds');
});

test('the closure of a compromise, through the route: every session of the subject revoked, the one the thief rotated to his key among them; the new one alone holds; another subject\'s stands', WAITS, async (t) => {
    await rows(h).user('closed');
    await rows(h).user('neighbour');
    const asked = (bearer: string) => h.request('GET', '/v1/credentials/current', { headers: { authorization: `Bearer ${bearer}` }, signal: t.signal });
    const stolen = await h.signIn('closed');
    const sibling = await h.signIn('closed');
    const neighbour = await h.signIn('neighbour');
    // The thief holds that session's bearer and its key, and rotates to a key of his own: what a rotation cannot tell from the holder.
    const thiefKey = await generateClientKey();
    const rotated = await h.request('POST', '/v1/sessions/current/rotations', { headers: { authorization: `Bearer ${stolen.bearer}` }, body: await h.rotationBody(stolen.bearer, thiefKey), proof: false, signal: t.signal });
    assert.equal(rotated.status, 204);
    h.holdKey(stolen.bearer, thiefKey);
    assert.equal((await asked(stolen.bearer)).status, 200, 'the thief holds it until the closure');
    // The control: a new authentication that does not ask for the closure closes nothing.
    const unclosing = await h.signIn('closed');
    assert.deepEqual([(await asked(stolen.bearer)).status, (await asked(sibling.bearer)).status, (await asked(unclosing.bearer)).status], [200, 200, 200]);
    const closed = await h.signIn('closed', { closeCompromise: true });
    for (const [what, bearer] of [['the thief\'s', stolen.bearer], ['a sibling', sibling.bearer], ['the last authentication\'s', unclosing.bearer]] as const) {
        const reply = await asked(bearer);
        assert.deepEqual([reply.status, reply.body, h.answered.at(-1)?.outcome], [401, refusal('unauthorized'), { reason: 'no_live_session' }], what);
    }
    assert.equal((await asked(closed.bearer)).status, 200, 'the new one holds');
    assert.equal((await asked(neighbour.bearer)).status, 200, 'another subject\'s stands');
});

test('the closure of a barred subject through the route is the one 401, its reason subject_barred, and mints nothing; the same token and key of a subject not barred mint, the barrier the only difference', WAITS, async (t) => {
    await rows(h).user('barred-closing');
    await rows(h).user('free-closing');
    const store = new PostgresSessionStore(h.scratch.db);
    await createSubjectSessions({ store, terminator: h.idp.terminator, now: h.clock.now }).barSubject('barred-closing');
    const sessionsOf = async (subject: string) => (await h.scratch.sql<Array<{ count: number }>>`SELECT count(*)::int AS count FROM core.authentication_sessions WHERE subject = ${subject}`)[0].count;
    const barred = await h.exchangeBody('barred-closing', { closeCompromise: true });
    const refused = await exchange(t.signal, barred.body);
    assert.deepEqual([refused.status, refused.body, h.answered.at(-1)?.outcome], [401, refusal('unauthorized'), { reason: 'subject_barred' }]);
    assert.equal(await sessionsOf('barred-closing'), 0, 'nothing minted');
    const free = await h.exchangeBody('free-closing', { closeCompromise: true });
    assert.equal((await exchange(t.signal, free.body)).status, 201);
    assert.equal(await sessionsOf('free-closing'), 1, 'the control');
});

test('@lesson the closure closes: the old token and the stolen key mint nothing after it, nor close it in their turn; its own body repeated mints nothing; the control, a provider that could not be asked, says so', WAITS, async (t) => {
    await rows(h).user('robbed');
    // The thief holds the first exchange's whole body: its token, and the key it came with.
    const first = await h.exchangeBody('robbed');
    const stolen = (await exchange(t.signal, first.body)).body as { bearer: string };
    assert.ok(stolen.bearer.length > 0);
    const closure = await h.exchangeBody('robbed', { closeCompromise: true });
    const closed = await exchange(t.signal, closure.body);
    assert.equal(closed.status, 201);
    assert.equal((closed.body as { closure: string }).closure, 'complete', 'the 201 says what it came to');
    assert.equal(h.answered.at(-1)?.outcome?.closure, 'complete');
    // A proof made now, so that only what the closure did refuses it: the window is not what stops it.
    const again = async (body: Record<string, unknown>) => exchange(t.signal, body);
    const old = { ...first.body, proof: await exchangeProof(first.key, { origin: ORIGIN, iat: Math.floor(h.clock.now() / 1000), providerToken: first.providerToken }) };
    const minted = await again(old);
    assert.deepEqual([minted.status, h.answered.at(-1)?.outcome], [401, { reason: 'subject_not_admitted' }], 'the stolen key and the old token, after the closure');
    const closingAgain = { ...old, closeCompromise: true, proof: await exchangeProof(first.key, { origin: ORIGIN, iat: Math.floor(h.clock.now() / 1000), providerToken: first.providerToken, closeCompromise: true }) };
    assert.equal((await again(closingAgain)).status, 401, 'nor can they close it');
    const replay = await again(closure.body);
    assert.equal(replay.status, 401, 'a closure repeated whole: its own token ended with the others');
    const asked = (bearer: string) => h.request('GET', '/v1/credentials/current', { headers: { authorization: `Bearer ${bearer}` }, signal: t.signal });
    h.holdKey((closed.body as { bearer: string }).bearer, closure.key);
    assert.equal((await asked((closed.body as { bearer: string }).bearer)).status, 200, 'the closure\'s session stands');
    assert.equal((await asked(stolen.bearer)).status, 401, 'the session the thief held');
    // The next honest authentication mints, with a token issued after.
    assert.equal((await exchange(t.signal, (await h.exchangeBody('robbed')).body)).status, 201);
});

test('@lesson the closure is under the proof: added by whoever saw an exchange, or stripped from a closure on its way, it is refused, and nothing is revoked', WAITS, async (t) => {
    await rows(h).user('watched');
    const session = await h.signIn('watched');
    const plain = await h.exchangeBody('watched');
    const added = await exchange(t.signal, { ...plain.body, closeCompromise: true });
    assert.deepEqual([added.status, (added.body as { code: string }).code], [400, 'exchange_proof_invalid'], 'added');
    const closing = await h.exchangeBody('watched', { closeCompromise: true });
    const { closeCompromise: _member, ...stripped } = closing.body;
    const without = await exchange(t.signal, stripped);
    assert.deepEqual([without.status, (without.body as { code: string }).code], [400, 'exchange_proof_invalid'], 'stripped');
    assert.equal((await h.request('GET', '/v1/credentials/current', { headers: { authorization: `Bearer ${session.bearer}` }, signal: t.signal })).status, 200, 'nothing revoked');
    // The control: the same bodies as they were signed.
    assert.equal((await exchange(t.signal, plain.body)).status, 201);
    assert.equal((await exchange(t.signal, closing.body)).status, 201);
});

test('@lesson a closure takes a key no session of the subject was minted under or holds, current or previous, revoked or not: refused with nothing revoked and nothing asked of the provider; the control, a new key, closes', WAITS, async (t) => {
    await rows(h).user('reused');
    const session = await h.signIn('reused');
    const closing = await h.exchangeBody('reused', { key: session.key, closeCompromise: true });
    const asked = h.idp.terminations();
    const refusedOne = await exchange(t.signal, closing.body);
    assert.deepEqual([refusedOne.status, (refusedOne.body as { code: string }).code, (refusedOne.body as { action: string }).action], [400, 'exchange_key_not_new', 'restart_login']);
    assert.equal(h.idp.terminations(), asked, 'the provider not asked: a closure refused logs nobody out');
    assert.equal((await h.request('GET', '/v1/credentials/current', { headers: { authorization: `Bearer ${session.bearer}` }, signal: t.signal })).status, 200, 'nothing revoked');
    // A key the row left, in its rotation.
    const next = await generateClientKey();
    assert.equal((await h.request('POST', '/v1/sessions/current/rotations', { headers: { authorization: `Bearer ${session.bearer}` }, body: await h.rotationBody(session.bearer, next), proof: false, signal: t.signal })).status, 204);
    h.holdKey(session.bearer, next);
    const previous = await exchange(t.signal, (await h.exchangeBody('reused', { key: session.key, closeCompromise: true })).body);
    assert.equal((previous.body as { code: string }).code, 'exchange_key_not_new', 'the row\'s previous key');
    const closed = await exchange(t.signal, (await h.exchangeBody('reused', { closeCompromise: true })).body);
    assert.equal(closed.status, 201);
    // Revoked now, the closure's rows still hold their keys for the next.
    const revokedKey = await exchange(t.signal, (await h.exchangeBody('reused', { key: next, closeCompromise: true })).body);
    assert.equal((revokedKey.body as { code: string }).code, 'exchange_key_not_new', 'a key of a revoked row');
});

test('@lesson two rotations do not make a stolen key new: what a session was minted under stays the subject\'s, and the closure under it is refused with nothing asked of the provider; the control, a new key, closes', WAITS, async (t) => {
    await rows(h).user('rotated-twice');
    const session = await h.signIn('rotated-twice');
    const credential = () => h.request('GET', '/v1/credentials/current', { headers: { authorization: `Bearer ${session.bearer}` }, signal: t.signal });
    const through: KeyHeld[] = [];
    for (let n = 0; n < 2; n += 1) {
        const next = await generateClientKey();
        const rotated = await h.request('POST', '/v1/sessions/current/rotations', { headers: { authorization: `Bearer ${session.bearer}` }, body: await h.rotationBody(session.bearer, next), proof: false, signal: t.signal });
        assert.equal(rotated.status, 204);
        h.holdKey(session.bearer, next);
        through.push(next);
    }
    const asked = h.idp.terminations();
    const stolen = await exchange(t.signal, (await h.exchangeBody('rotated-twice', { key: session.key, closeCompromise: true })).body);
    assert.deepEqual([stolen.status, (stolen.body as { code: string }).code], [400, 'exchange_key_not_new']);
    // And what the row holds now, each a key of neither the other reading: its previous, and its current.
    for (const key of through) assert.equal(((await exchange(t.signal, (await h.exchangeBody('rotated-twice', { key, closeCompromise: true })).body)).body as { code: string }).code, 'exchange_key_not_new');
    assert.equal(h.idp.terminations(), asked, 'nothing asked of the provider');
    assert.equal((await credential()).status, 200, 'nothing revoked');
    const closed = await exchange(t.signal, (await h.exchangeBody('rotated-twice', { closeCompromise: true })).body);
    assert.deepEqual([closed.status, (closed.body as { closure: string }).closure], [201, 'complete']);
    assert.equal(h.idp.terminations(), asked + 1);
    assert.equal((await credential()).status, 401, 'the control: a new key closes');
});

test('the key rule is of the subject: a key another subject\'s session was minted under is new to this one, and closes', WAITS, async (t) => {
    await rows(h).user('holder');
    await rows(h).user('closer');
    const other = await h.signIn('holder');
    const closed = await exchange(t.signal, (await h.exchangeBody('closer', { key: other.key, closeCompromise: true })).body);
    assert.deepEqual([closed.status, (closed.body as { closure: string }).closure], [201, 'complete'], JSON.stringify(closed.body));
    assert.equal((await h.request('GET', '/v1/credentials/current', { headers: { authorization: `Bearer ${other.bearer}` }, signal: t.signal })).status, 200, 'the other subject\'s session stands');
});

test('the closure asks the provider before it revokes ours, as a logout everywhere does: a session here still stands when it is asked', WAITS, async (t) => {
    let standing: Array<{ rows: number; live: number }> = [];
    const ordered: Harness = await startHarness({
        terminator: {
            endSessions: async () => {
                standing = await ordered.scratch.sql<Array<{ rows: number; live: number }>>`SELECT count(*)::int AS rows, (count(*) FILTER (WHERE revoked_at IS NULL))::int AS live FROM core.authentication_sessions WHERE subject = 'ordered'`;
                return 'ended';
            },
        },
    });
    t.after(() => ordered.close());
    await rows(ordered).user('ordered');
    await ordered.signIn('ordered');
    const closed = await ordered.request('POST', '/v1/sessions', { body: (await ordered.exchangeBody('ordered', { closeCompromise: true })).body, signal: t.signal });
    assert.equal(closed.status, 201);
    assert.deepEqual([standing[0]?.rows, standing[0]?.live], [1, 1], 'the old session alone, not revoked');
});

test('a provider that knows no such subject, of the subject it has just admitted: the 201 does not say complete, and ours are revoked', WAITS, async (t) => {
    const unknown = await startHarness({ terminator: { endSessions: async () => 'subject_unknown' } });
    t.after(() => unknown.close());
    await rows(unknown).user('misaddressed');
    const session = await unknown.signIn('misaddressed');
    const closed = await unknown.request('POST', '/v1/sessions', { body: (await unknown.exchangeBody('misaddressed', { closeCompromise: true })).body, signal: t.signal });
    assert.deepEqual([closed.status, (closed.body as { closure: string }).closure], [201, 'provider_not_ended']);
    assert.equal((await unknown.request('GET', '/v1/credentials/current', { headers: { authorization: `Bearer ${session.bearer}` }, signal: t.signal })).status, 401);
});

test('an error at the provider no reason names: our half is done, and then it is thrown', WAITS, async (t) => {
    const broken = await startHarness({ terminator: { endSessions: async () => { throw new TypeError('no reason names this'); } } });
    t.after(() => broken.close());
    await rows(broken).user('broken');
    const session = await broken.signIn('broken');
    const closed = await broken.request('POST', '/v1/sessions', { body: (await broken.exchangeBody('broken', { closeCompromise: true })).body, signal: t.signal });
    assert.equal(closed.status, 500);
    assert.equal((await broken.request('GET', '/v1/credentials/current', { headers: { authorization: `Bearer ${session.bearer}` }, signal: t.signal })).status, 401, 'ours revoked');
});

test('the closure with a provider that cannot be asked: our half is done, the 201 says the provider\'s is not, and the logger takes the word', WAITS, async (t) => {
    const failing = await startHarness({ terminator: { endSessions: async () => { throw new SessionTerminationFailed('termination_unavailable'); } } });
    t.after(() => failing.close());
    await rows(failing).user('stranded');
    const session = await failing.signIn('stranded');
    const closing = await failing.exchangeBody('stranded', { closeCompromise: true });
    const closed = await failing.request('POST', '/v1/sessions', { body: closing.body, signal: t.signal });
    assert.equal(closed.status, 201);
    assert.equal((closed.body as { closure: string }).closure, 'provider_not_ended');
    assert.equal(failing.answered.at(-1)?.outcome?.closure, 'provider_not_ended');
    assert.equal((await failing.request('GET', '/v1/credentials/current', { headers: { authorization: `Bearer ${session.bearer}` }, signal: t.signal })).status, 401, 'ours revoked');
});

test('the exchange\'s cost, counted on the socket as the operation declares it: 6 statements and 9 round trips, 12 and 21 with the closure -- the logout\'s order its one statement more, of no parameter; the proofs and the commitment none', WAITS, async (t) => {
    const counted = await startHarness({ relay: { holding: 'cancel' } });
    t.after(() => counted.close());
    await rows(counted).user('alice');
    // The pool opened, by an exchange of its own: what is counted below is warm.
    const asked = async (closeCompromise: boolean) => {
        const { body } = await counted.exchangeBody('alice', { closeCompromise });
        counted.log.clear();
        const before = counted.relay!.counts().roundTrips;
        const reply = await counted.request('POST', '/v1/sessions', { body, signal: t.signal });
        assert.equal(reply.status, 201, JSON.stringify(reply.body));
        const statements = counted.log.statements().map((text) => text.trim()).filter((text) => !/pg_catalog\.pg_type/.test(text));
        return { kinds: statements.map((text) => text.split(/\s+/)[0].toLowerCase()), roundTrips: counted.relay!.counts().roundTrips - before, texts: statements };
    };
    await asked(false);
    const bound = await asked(false);
    // The logout's order first, once the port has verified the token and before it asks the provider (repositories/logoutEpoch.ts,
    // logoutOrder): a statement of no parameter, one round trip.
    assert.deepEqual([bound.kinds, bound.roundTrips], [['select', 'begin', 'select', 'select', 'insert', 'commit'], 9]);
    assert.match(bound.texts[0], /core\.logout_clock/, 'the logout\'s order');
    assert.match(bound.texts[2], /pg_advisory_xact_lock_shared/, 'a mint shares the subject\'s lock');
    assert.match(bound.texts[3], /core\.authentication_barriers[\s\S]*core\.logout_epochs/, 'the barrier and the epoch in one statement');
    const closing = await asked(true);
    assert.deepEqual([closing.kinds, closing.roundTrips], [['select', 'select', 'begin', 'select', 'select', 'update', 'with', 'with', 'with', 'select', 'insert', 'commit'], 21]);
    // The closure's order, on the wire: the logout's order, before the provider is asked; whether a row holds the key, before the
    // provider's end; the lock, exclusive; the same again; the sessions' revocation, the keys', the MCP hosts' flows and refresh families
    // with the closure's comparison, then their codes, a statement of their own whose snapshot comes after the first's waits, with the
    // epoch's raise after the codes, so that no clock is held while the codes' delete waits; the barrier after them; the session last.
    assert.match(closing.texts[0], /core\.logout_clock/);
    assert.match(closing.texts[1], /"minted_key_thumbprint"/);
    assert.match(closing.texts[3], /pg_advisory_xact_lock\(/);
    assert.ok(!closing.texts[3].includes('pg_advisory_xact_lock_shared'), 'exclusive');
    assert.match(closing.texts[4], /"minted_key_thumbprint"/);
    assert.match(closing.texts[5], /"authentication_sessions"/);
    assert.match(closing.texts[6], /core\.api_keys/);
    assert.match(closing.texts[7], /core\.oauth_authorizations[\s\S]*core\.oauth_refresh_families[\s\S]*core\.logout_epochs/);
    assert.doesNotMatch(closing.texts[7], /core\.logout_clock|core\.oauth_codes/, 'the clock and the codes in the next statement');
    assert.match(closing.texts[8], /^WITH codes AS \(\s*DELETE FROM core\.oauth_codes[\s\S]*core\.logout_clock[\s\S]*core\.logout_epochs/);
    assert.match(closing.texts[9], /"authentication_barriers"/);
    assert.match(closing.texts[10], /"authentication_sessions"/);
});

test('a body nested as deep as the exchange\'s bound lets is 400 for its structure before it is parsed, with no call to the port, and the next exchange mints', WAITS, async (t) => {
    const calls = h.idp.verifyCalls();
    const depth = 30_000;
    const reply = await h.request('POST', '/v1/sessions', {
        rawBody: `{"providerToken":${'['.repeat(depth)}${']'.repeat(depth)}}`, headers: { 'content-type': 'application/json' }, signal: t.signal,
    });
    assert.deepEqual([reply.status, reply.body], [400, refusal('body_too_complex')]);
    assert.deepEqual(h.answered.at(-1)?.outcome, { refusal: 'body_too_complex', bound: 'depth' });
    assert.equal(h.idp.verifyCalls(), calls);
    assert.equal((await exchange(t.signal, (await h.exchangeBody('alice')).body)).status, 201);
});

// @lesson -- red with a mint hung on the route the factory returns, or on its handler: the compiler's law reads the module's
// exports alone, and passes it.
test('the exchange\'s route carries its bounds and its handler, and nothing besides: the mint stays inside', () => {
    const route = createAuthenticationExchange({ database: h.database, verifier: h.idp.verifier, terminator: h.idp.terminator, origins: CONFIGURED_ORIGINS });
    assert.deepEqual(Reflect.ownKeys(route).map(String).sort(), ['bodyLimitBytes', 'bodyStructure', 'handle']);
    assert.equal(Object.getPrototypeOf(route), Object.prototype);
    assert.equal(typeof route.handle, 'function');
    assert.ok(Object.isFrozen(route));
    // Nor on its handler: a function's own keys are its length and its name.
    assert.ok(Object.isFrozen(route.handle));
    assert.deepEqual(Reflect.ownKeys(route.handle).map(String).sort(), ['length', 'name']);
});

test('the exchange mints for whatever token the port admits and commits to its key: two exchanges, two sessions, each live -- not minting at a refresh is the client\'s rule', WAITS, async (t) => {
    const { body } = await h.exchangeBody('alice');
    const first = await exchange(t.signal, body);
    const second = await exchange(t.signal, body);
    assert.deepEqual([first.status, second.status], [201, 201]);
    assert.notEqual((first.body as { bearer: string }).bearer, (second.body as { bearer: string }).bearer);
});

test('an administrator\'s session signed in for a suite, through the exchange, is the administrator\'s: its use read in the row, 15 minutes, bound to the key the harness keeps', async () => {
    const project = projectIdOf('admin-in');
    await rows(h).project(project, 'owner-admin-signed-in');
    const { bearer, key } = await h.signIn('owner-admin-signed-in', { use: 'admin' });
    const reader = createSessionReader({ store: new PostgresSessionStore(h.database.db), now: h.clock.now });
    const read = await reader.resolve(bearer, key.thumbprint);
    assert.ok(read.ok);
    assert.equal(read.session.use, 'admin');
    assert.equal(read.session.expiresAt.getTime(), h.clock.now() + 900_000);
    const proof = reader.prove(bearer, key.thumbprint);
    assert.ok(proof !== null);
    const caller = await readAdministrationCaller(h.database.db, proof, project);
    assert.ok(caller.session !== null && caller.administers && caller.session.use === 'admin');
    // The control: the exchange's session is the data plane's.
    const data = await h.signIn('owner-admin-signed-in');
    const dataRead = await reader.resolve(data.bearer, data.key.thumbprint);
    assert.ok(dataRead.ok);
    assert.equal(dataRead.session.use, 'data');
});
