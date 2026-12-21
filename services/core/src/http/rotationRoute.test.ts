// POST /v1/sessions/current/rotations through the whole binding over a live Postgres: a lawful rotation, its two proofs in the
// body and no GB-Request-Proof, one statement and two round trips, counted on the socket; the session on the new key at once,
// every route's proof refused for the old one, which holds for the envelopes sealed before, within the overlap; each refusal, in
// memory and before the statement; with another key's proof nothing written, read off the row's version, with its control. The
// overlap itself, on an envelope's proof, is services/core/src/http/envelopeProof.test.ts.
//
// Needs a server: DATABASE_URL, or the pinned one (tools/db-up), as the repositories' suites.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { generateClientKey } from '../../../../packages/client/src/index.ts';
import { newTestKey, rotationProofOf, signedCompact } from '../../../../packages/seal/src/testing/signers.ts';
import { bearerSecretHash } from '../bearer/bearerSecret.ts';
import { PostgresSessionStore } from '../repositories/authenticationSessions.ts';
import { createSessionMint } from '../session/mint.ts';
import { boundClient } from '../session/testing/boundClient.ts';
import { ROTATION_BODY_LIMIT_BYTES } from './rotationRoute.ts';
import { ORIGIN, refusal, rows, startHarness, type Harness } from './testing/harness.ts';

let h: Harness;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const ROTATION = '/v1/sessions/current/rotations';
const CREDENTIAL = '/v1/credentials/current';
const WAITS = { timeout: 30_000 };
const seconds = () => Math.floor(h.clock.now() / 1000);

before(async () => {
    h = await startHarness();
    await rows(h).user('alice');
});
after(async () => { await h?.close(); });

const statements = () => h.log.statements().map((text) => text.trim()).filter((text) => !/pg_catalog\.pg_type/.test(text));
const auth = (bearer: string) => ({ authorization: `Bearer ${bearer}` });

async function rotate(bearer: string, body: unknown, headers: Record<string, string> = {}) {
    h.log.clear();
    const reply = await h.request('POST', ROTATION, { headers: { ...auth(bearer), ...headers }, body, proof: false });
    return { ...reply, statements: statements(), outcome: h.answered.at(-1)?.outcome };
}

type Row = { xmin: string; client_key_thumbprint: string; client_key_jwk: unknown; previous_key_thumbprint: string | null; previous_key_jwk: unknown; previous_key_until: Date | null; profile: string };
const rowOf = async (bearer: string) => (await h.scratch.sql<Row[]>`SELECT xmin::text, profile, client_key_thumbprint, client_key_jwk, previous_key_thumbprint, previous_key_jwk, previous_key_until FROM core.authentication_sessions WHERE token_hash = ${bearerSecretHash(bearer)}`)[0] as Row;

test('a lawful rotation: 204, its two proofs in the body and no GB-Request-Proof; the row on the new key, the old one its previous until 65 s from now; every proof of the old key refused at once, of the new one accepted', WAITS, async () => {
    const { bearer, key: old } = await h.signIn('alice');
    const fresh = await generateClientKey();
    const reply = await rotate(bearer, await h.rotationBody(bearer, fresh));
    assert.deepEqual([reply.status, reply.body, reply.outcome], [204, undefined, { kind: 'session' }]);
    assert.equal(reply.statements.length, 1, reply.statements.join('\n'));
    const row = await rowOf(bearer);
    assert.deepEqual([row.profile, row.client_key_thumbprint, row.client_key_jwk, row.previous_key_thumbprint, row.previous_key_jwk],
        ['bound', fresh.thumbprint, fresh.publicJwk, old.thumbprint, old.publicJwk]);
    assert.equal(row.previous_key_until?.getTime(), h.clock.now() + 65_000);
    const stillOld = await h.request('GET', CREDENTIAL, { headers: auth(bearer), proof: { key: old } });
    assert.deepEqual([stillOld.status, stillOld.body, h.answered.at(-1)?.outcome], [401, refusal('unauthorized'), { reason: 'client_proof_invalid' }], 'the previous key holds for envelopes alone');
    const onNew = await h.request('GET', CREDENTIAL, { headers: auth(bearer), proof: { key: fresh } });
    assert.equal(onNew.status, 200);
    assert.equal((onNew.body as { bound: boolean }).bound, true);
});

test('the rotation\'s refusals, each decided in memory, before the statement, with nothing written', WAITS, async () => {
    const { bearer, key: old } = await h.signIn('alice');
    const fresh = await generateClientKey();
    const whole = await h.rotationBody(bearer, fresh);
    const before = await rowOf(bearer);
    const iat = seconds();
    const htu = `${ORIGIN}${ROTATION}`;
    const hostileOld = newTestKey();
    const hostileNew = newTestKey();
    const object = { htu, iat, bearer, newThumbprint: hostileNew.thumbprint };
    const hostile = { newClientKey: hostileNew.jwk, oldKeyProof: rotationProofOf(hostileOld, object), newKeyProof: rotationProofOf(hostileNew, object) };
    const noIat = { htu, bearer, newThumbprint: hostileNew.thumbprint };
    const both = (over: Partial<Parameters<typeof rotationProofOf>[1]>) => ({ ...hostile, oldKeyProof: rotationProofOf(hostileOld, { ...object, ...over }), newKeyProof: rotationProofOf(hostileNew, { ...object, ...over }) });
    const cases: Array<[string, unknown, string]> = [
        ['the bearer alone', {}, 'rotation_requires_old_key_proof'],
        ['no body', undefined, 'rotation_requires_old_key_proof'],
        ['no old key\'s proof', { newClientKey: whole.newClientKey, newKeyProof: whole.newKeyProof }, 'rotation_requires_old_key_proof'],
        ['an old proof that does not read', { ...whole, oldKeyProof: 'not.a.proof' }, 'rotation_requires_old_key_proof'],
        ['an old proof that does not verify with the key it carries', { ...hostile, oldKeyProof: signedCompact(hostileNew, { alg: 'ES256', jwk: hostileOld.jwk, typ: 'gbrot-proof+jws' }, JSON.parse(Buffer.from((hostile.oldKeyProof.split('.')[1]) as string, 'base64url').toString('utf8'))) }, 'rotation_requires_old_key_proof'],
        ['a private part in the old proof\'s jwk', { ...hostile, oldKeyProof: rotationProofOf(hostileOld, object, { header: (header) => ({ ...header, jwk: { ...hostileOld.jwk, d: hostileOld.d } }) }) }, 'rotation_requires_old_key_proof'],
        ['no new key\'s proof', { newClientKey: whole.newClientKey, oldKeyProof: whole.oldKeyProof }, 'rotation_new_key_unproven'],
        ['no new key', { oldKeyProof: whole.oldKeyProof, newKeyProof: whole.newKeyProof }, 'rotation_new_key_unproven'],
        ['a new key with a private part', { ...hostile, newClientKey: { ...hostileNew.jwk, d: hostileNew.d } }, 'rotation_new_key_unproven'],
        ['the new key\'s proof signed by another key', { ...hostile, newKeyProof: rotationProofOf(hostileOld, object) }, 'rotation_new_key_unproven'],
        ['the new key\'s proof carrying the new key, signed by another', { ...hostile, newKeyProof: signedCompact(hostileOld, { alg: 'ES256', jwk: hostileNew.jwk, typ: 'gbrot-proof+jws' }, JSON.parse(Buffer.from((hostile.newKeyProof.split('.')[1]) as string, 'base64url').toString('utf8'))) }, 'rotation_new_key_unproven'],
        ['a coordinate of the new key in a second spelling', { ...hostile, newClientKey: { ...hostileNew.jwk, x: `${hostileNew.jwk.x.slice(0, 42)}${ALPHABET[ALPHABET.indexOf(hostileNew.jwk.x.at(-1) as string) ^ 1]}` } }, 'rotation_new_key_unproven'],
        ['the old key again as the new one', (() => { const same = { ...object, newThumbprint: hostileOld.thumbprint }; return { newClientKey: hostileOld.jwk, oldKeyProof: rotationProofOf(hostileOld, same), newKeyProof: rotationProofOf(hostileOld, same) }; })(), 'rotation_new_key_unproven'],
        ['the old key\'s proof with no iat', { ...hostile, oldKeyProof: rotationProofOf(hostileOld, noIat) }, 'client_proof_invalid'],
        ['the new key\'s proof with no iat', { ...hostile, newKeyProof: rotationProofOf(hostileNew, noIat) }, 'client_proof_invalid'],
        ['past its window', both({ iat: iat - 66 }), 'client_proof_stale'],
        ['a day past it', both({ iat: iat - 86_400 }), 'client_proof_stale'],
        ['ahead of it', both({ iat: iat + 6 }), 'client_proof_stale'],
        ['another origin', both({ htu: `https://evil.example.test${ROTATION}` }), 'client_proof_stale'],
        ['a query in htu', both({ htu: `${htu}?x=1` }), 'client_proof_stale'],
        ['another bearer', both({ bearer: `gbs_${'B'.repeat(43)}` }), 'client_proof_stale'],
        ['another method', both({ method: 'PUT' }), 'client_proof_stale'],
        ['two proofs of two objects', { ...hostile, oldKeyProof: rotationProofOf(hostileOld, { ...object, iat: iat - 1 }) }, 'client_proof_stale'],
        ['a captured old proof, toward another key', { newClientKey: hostileOld.jwk, oldKeyProof: hostile.oldKeyProof, newKeyProof: rotationProofOf(hostileOld, { ...object, newThumbprint: hostileOld.thumbprint }) }, 'client_proof_stale'],
    ];
    for (const [what, body, code] of cases) {
        const reply = await rotate(bearer, body);
        assert.deepEqual([reply.status, reply.body, reply.statements], [401, refusal(code as never), []], what);
        assert.equal(reply.headers.get('www-authenticate'), 'Bearer', `${what}: the challenge`);
        if (code === 'client_proof_stale') assert.equal(reply.headers.get('date'), new Date(h.clock.now()).toUTCString(), `${what}: the Date`);
    }
    assert.deepEqual(await rowOf(bearer), before, 'nothing written by any of them');
    const member = await rotate(bearer, { ...whole, subject: 'x' });
    assert.deepEqual([member.status, (member.body as { code: string }).code, member.statements], [400, 'invalid_request', []], 'a member besides');
    // The permission, in the same run: the proofs of that key, that bearer and that URL.
    assert.equal((await rotate(bearer, whole)).status, 204);
    assert.equal((await rowOf(bearer)).client_key_thumbprint, fresh.thumbprint);
    assert.equal(old.thumbprint, before.client_key_thumbprint);
});

test('a bearer that is no session\'s is refused from its headers: no bearer, an API key\'s, an edge credential; a GB-Request-Proof beside the proofs changes nothing', WAITS, async () => {
    const reply = await h.request('POST', ROTATION, { body: {}, proof: false });
    assert.deepEqual([reply.status, reply.body], [401, refusal('unauthorized')]);
    const key = await h.request('POST', ROTATION, { headers: auth(`gbk_${'A'.repeat(43)}`), body: {}, proof: false });
    assert.deepEqual([key.status, key.body, h.answered.at(-1)?.outcome], [401, refusal('unauthorized'), { reason: 'malformed_bearer' }]);
    const edge = await h.request('POST', ROTATION, { headers: auth(`gbe_${'A'.repeat(43)}`), body: {}, proof: false });
    assert.deepEqual([edge.status, edge.body], [401, refusal('unbound_credential_edge_only')]);
    // From its headers alone: with no bearer a body past the route's limit is never read; the control, a session's shape, is.
    const large = `{"newClientKey":"${'x'.repeat(ROTATION_BODY_LIMIT_BYTES)}"}`;
    const unread = await h.request('POST', ROTATION, { rawBody: large, headers: { 'content-type': 'application/json' }, proof: false });
    assert.deepEqual([unread.status, unread.body], [401, refusal('unauthorized')], 'no bearer: the body not read');
    const read = await h.request('POST', ROTATION, { rawBody: large, headers: { ...auth(`gbs_${'A'.repeat(43)}`), 'content-type': 'application/json' }, proof: false });
    assert.deepEqual([read.status, read.body], [413, refusal('body_too_large')], 'a session\'s shape: the body read, and refused past its limit');
});

test('with another key\'s proof nothing is written: the thief, with the honest bearer and his own two keys, is the uniform 401, the row\'s version the same; a captured rotation repeated finds the row moved, and writes nothing', WAITS, async () => {
    const { bearer, key: honest } = await h.signIn('alice');
    const thief = await generateClientKey();
    const thiefNext = await generateClientKey();
    h.holdKey(bearer, thief);
    const stolen = await rotate(bearer, await h.rotationBody(bearer, thiefNext));
    h.holdKey(bearer, honest);
    const before = await rowOf(bearer);
    assert.deepEqual([stolen.status, stolen.body, stolen.statements.length, stolen.outcome], [401, refusal('unauthorized'), 1, { reason: 'client_proof_invalid' }]);
    assert.deepEqual([before.client_key_thumbprint, before.previous_key_thumbprint], [honest.thumbprint, null], 'nothing written');
    // The control: the same statement with the row's key writes, and the same body repeated, captured, then writes nothing.
    const fresh = await generateClientKey();
    const captured = await h.rotationBody(bearer, fresh);
    assert.equal((await rotate(bearer, captured)).status, 204);
    const moved = await rowOf(bearer);
    assert.notEqual(moved.xmin, before.xmin, 'written');
    const repeated = await rotate(bearer, captured);
    assert.deepEqual([repeated.status, repeated.body, repeated.outcome], [401, refusal('unauthorized'), { reason: 'client_proof_invalid' }]);
    assert.deepEqual(await rowOf(bearer), moved, 'the row where the first left it');
});

test('a rotation of a session that is not live writes nothing: revoked, or past its end, the one predicate\'s; a bearer that names none is the same 401', WAITS, async () => {
    const ended = await h.signIn('alice');
    const body = await h.rotationBody(ended.bearer, await generateClientKey());
    assert.equal((await h.request('DELETE', '/v1/sessions/current', { headers: auth(ended.bearer) })).status, 204);
    const before = await rowOf(ended.bearer);
    const revoked = await rotate(ended.bearer, body);
    assert.deepEqual([revoked.status, revoked.body, revoked.outcome], [401, refusal('unauthorized'), { reason: 'no_live_session' }]);
    assert.deepEqual(await rowOf(ended.bearer), before);
    const nobody = `gbs_${'E'.repeat(43)}`;
    h.holdKey(nobody, await generateClientKey());
    const absent = await rotate(nobody, await h.rotationBody(nobody, await generateClientKey()));
    assert.deepEqual([absent.status, absent.body, absent.statements.length, absent.outcome], [401, refusal('unauthorized'), 1, { reason: 'no_live_session' }]);
    const late = await h.signIn('alice');
    const lateBody = await h.rotationBody(late.bearer, await generateClientKey(), { iat: seconds() + 3_600 });
    h.clock.advance(3_600_000);
    const past = await rotate(late.bearer, lateBody);
    assert.deepEqual([past.status, past.outcome], [401, { reason: 'no_live_session' }], 'at its end, its proof fresh');
});

test('the rotation\'s cost, counted on the socket: one statement, two round trips, warm; two rotations in a row each cost it, the second replacing the previous key', WAITS, async (t: TestContext) => {
    const counted = await startHarness({ relay: { holding: 'cancel' } });
    t.after(() => counted.close());
    await rows(counted).user('alice');
    const client = boundClient();
    const minted = await createSessionMint({ verifier: counted.idp.verifier, terminator: counted.idp.terminator, store: new PostgresSessionStore(counted.scratch.db), now: counted.clock.now })
        .mint(await counted.idp.token('alice', { claims: { nonce: client.nonce } }), { binding: client.binding });
    assert.ok(minted.ok);
    counted.holdKey(minted.token, { ...client.key.jwk, d: client.key.d });
    // The pool opened, on a read of its own: what is counted below is the rotation alone.
    assert.equal((await counted.request('GET', CREDENTIAL, { headers: auth(minted.token) })).status, 200);
    const [first, second] = [await generateClientKey(), await generateClientKey()];
    const measured: number[] = [];
    for (const next of [first, second]) {
        const body = await counted.rotationBody(minted.token, next);
        counted.log.clear();
        const before = counted.relay!.counts().roundTrips;
        const reply = await counted.request('POST', ROTATION, { headers: auth(minted.token), body, proof: false, signal: t.signal });
        assert.equal(reply.status, 204);
        measured.push(counted.relay!.counts().roundTrips - before);
        assert.equal(counted.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text)).length, 1, 'one statement');
        counted.holdKey(minted.token, next);
    }
    assert.deepEqual(measured, [2, 2]);
    const [row] = await counted.scratch.sql<Row[]>`SELECT client_key_thumbprint, previous_key_thumbprint FROM core.authentication_sessions WHERE token_hash = ${bearerSecretHash(minted.token)}`;
    assert.deepEqual([row?.client_key_thumbprint, row?.previous_key_thumbprint], [second.thumbprint, first.thumbprint]);
});
