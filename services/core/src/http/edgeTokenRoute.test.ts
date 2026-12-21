// POST /v1/edge-tokens on the real route (edgeTokenRoute.ts), through the boundary, on the public listener, the composition's route:
// the cases of the encrypted delivery (gbcrep/1) against the real tables. The honest
// client opens the reply, direct and repeated; whoever repeats a captured request mints a child it cannot open; the HTTP answer never
// carries the gbe_ in clear; a reply key replaced breaks the proof, a proof signed again by another key is the uniform 401, each wrong
// reply key and a body without one is refused before any statement; an API key is 403 before its proof; an administrator's
// session writes nothing. The children live 15 minutes and never past their mother, and hold through her alone (the predicate,
// services/core/src/repositories/edgeCredential.ts), one minted while her revocation is in flight too. One statement, two round
// trips. Every zero beside the honest request's row.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, createHash, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, type JsonWebKey } from 'node:crypto';
import { generateClientKey, generateReplyKey, openReply, type KeyHeld } from '../../../../packages/client/src/index.ts';
import { bearerSecretHash } from '../bearer/bearerSecret.ts';
import { liveEdgeCredential } from '../repositories/edgeCredential.ts';
import { refusal, startHarness, type Harness } from './testing/harness.ts';

const PATH = '/v1/edge-tokens';
const OP = 'createEdgeToken';
const WAITS = { timeout: 60_000 };

let h: Harness;

before(async () => {
    h = await startHarness({ relay: {} });
});
after(async () => { await h?.close(); });

/** The product's statements since the log was cleared, the driver's own read of the array types aside. */
const statements = () => h.log.statements().map((text) => text.trim()).filter((text) => !/pg_catalog\.pg_type/.test(text));

/** A reply key's body, as a client sends it. */
const bodyOf = (replyKey: unknown): string => JSON.stringify({ replyKey });

/** POST /v1/edge-tokens with `bearer`, its body as given, its proof the bearer's key's over it unless one is given: the reply, the proof, the statements. */
async function asked(bearer: string, body: string, options: { readonly proof?: string; readonly key?: KeyHeld; readonly iat?: number } = {}) {
    const proof = options.proof ?? await h.proofFor(bearer, 'POST', PATH, { body, ...(options.key === undefined ? {} : { key: options.key }), ...(options.iat === undefined ? {} : { iat: options.iat }) });
    h.log.clear();
    const reply = await h.request('POST', PATH, { headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json', 'gb-request-proof': proof }, rawBody: body });
    return { ...reply, proof, statements: statements(), outcome: h.answered.at(-1)?.outcome };
}

/** The reply opened by the client that holds `replyKey`, for the request of `proof`: the plaintext's members, or the code that refused it. */
async function opened(answer: unknown, replyKey: KeyHeld, proof: string): Promise<Record<string, unknown> | string> {
    const read = await openReply(JSON.stringify(answer), { replyKey, operationId: OP, proof });
    return read.ok ? JSON.parse(new TextDecoder().decode(read.plaintext)) as Record<string, unknown> : read.code;
}

/** The session row a bearer names: its id and its end. */
async function rowOf(bearer: string): Promise<{ readonly session_id: string; readonly expires_at: Date }> {
    const [row] = await h.scratch.sql<{ session_id: string; expires_at: Date }[]>`SELECT session_id, expires_at FROM core.authentication_sessions WHERE token_hash = ${bearerSecretHash(bearer)}`;
    assert.ok(row !== undefined);
    return row;
}

/** The children of a mother, as their rows hold them. */
const childrenOf = (motherId: string) => h.scratch.sql<{ subject: string; profile: string; audience: string; session_use: string; created_at: Date; expires_at: Date; revoked_at: Date | null }[]>`
    SELECT subject, profile, audience, session_use, created_at, expires_at, revoked_at FROM core.authentication_sessions WHERE parent_session_id = ${motherId} ORDER BY created_at, session_id`;

/** Whether a private key of another's opens the reply's AEAD, whatever its header says: what a replayer holds. */
function anotherOpens(answer: unknown, key: JsonWebKey): boolean {
    const [protectedSegment, , iv, ciphertext, tag] = String((answer as { reply: string }).reply).split('.') as [string, string, string, string, string];
    const epk = JSON.parse(Buffer.from(protectedSegment, 'base64url').toString('utf8')).epk as JsonWebKey;
    const shared = diffieHellman({ privateKey: createPrivateKey({ key, format: 'jwk' }), publicKey: createPublicKey({ key: epk, format: 'jwk' }) });
    const u32 = (n: number) => Buffer.of(n >>> 24, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff);
    const contentKey = createHash('sha256').update(Buffer.concat([u32(1), shared, u32(7), Buffer.from('A256GCM'), u32(0), u32(0), u32(256)])).digest();
    try {
        const decipher = createDecipheriv('aes-256-gcm', contentKey, Buffer.from(iv, 'base64url'));
        decipher.setAAD(Buffer.from(protectedSegment, 'ascii'));
        decipher.setAuthTag(Buffer.from(tag, 'base64url'));
        Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64url')), decipher.final()]);
        return true;
    } catch {
        return false;
    }
}

const GBE = /^gbe_[A-Za-z0-9_-]{43}$/;

test('the honest client opens its child, direct and repeated within the window; whoever repeats the captured request mints a child it cannot open; no answer carries the gbe_ in clear', WAITS, async () => {
    const { bearer } = await h.signIn('person-direct');
    const mother = await rowOf(bearer);
    const replyKey = await generateReplyKey();
    const body = bodyOf(replyKey.publicJwk);
    const direct = await asked(bearer, body);
    assert.equal(direct.status, 201, JSON.stringify(direct.body));
    assert.deepEqual(Object.keys(direct.body as object), ['reply']);
    assert.equal(direct.headers.get('cache-control'), 'no-store');
    const plaintext = await opened(direct.body, replyKey, direct.proof);
    assert.ok(typeof plaintext === 'object', String(plaintext));
    assert.match(String(plaintext.token), GBE);
    assert.equal(plaintext.audience, 'edge-rest');
    assert.ok(!JSON.stringify(direct.body).includes(String(plaintext.token)) && !/gbe_/.test(JSON.stringify(direct.body)), 'the answer carries no gbe_ in clear');
    // The child, as its row holds it: the mother's subject, unbound, the REST edge's, of the data plane, 15 minutes from the mint.
    const [child] = await childrenOf(mother.session_id);
    assert.ok(child !== undefined);
    assert.deepEqual([child.subject, child.profile, child.audience, child.session_use, child.revoked_at], ['person-direct', 'unbound', 'edge-rest', 'data', null]);
    assert.equal(child.created_at.getTime(), h.clock.now());
    assert.equal(child.expires_at.getTime(), h.clock.now() + 900_000);
    assert.equal(plaintext.expiresAt, child.expires_at.toISOString());
    // A captured request repeated 59 s later, its proof still in its window: 201 again, another child. The honest client opens it;
    // whoever repeated it holds another reply key, and opens nothing.
    h.clock.advance(59_000);
    const repeated = await asked(bearer, body, { proof: direct.proof });
    assert.equal(repeated.status, 201, JSON.stringify(repeated.body));
    const again = await opened(repeated.body, replyKey, direct.proof);
    assert.ok(typeof again === 'object' && GBE.test(String(again.token)) && again.token !== plaintext.token, 'the honest client opens the repetition, another token');
    assert.ok(!/gbe_/.test(JSON.stringify(repeated.body)), 'the repetition\'s answer carries no gbe_ in clear');
    const intruder = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' });
    assert.equal(anotherOpens(repeated.body, intruder), false, 'the replayer\'s key opens nothing');
    assert.equal(await opened(repeated.body, await generateReplyKey(), direct.proof), 'reply_not_for_request', 'and a client opener holding another key says why');
    assert.equal((await childrenOf(mother.session_id)).length, 2, 'two children, one a request');
    // Past the window, the same capture is stale: nothing more.
    h.clock.advance(7_000);
    const late = await asked(bearer, body, { proof: direct.proof });
    assert.deepEqual([late.status, late.body, late.statements.length], [401, refusal('client_proof_stale'), 0]);
    assert.equal((await childrenOf(mother.session_id)).length, 2);
});

test('the children live 15 minutes and never past their mother, and hold through her alone: revoked, every child holds nowhere', WAITS, async () => {
    const { bearer } = await h.signIn('person-lives');
    const mother = await rowOf(bearer);
    const replyKey = await generateReplyKey();
    const minted = await asked(bearer, bodyOf(replyKey.publicJwk));
    assert.equal(minted.status, 201);
    const token = String(((await opened(minted.body, replyKey, minted.proof)) as Record<string, unknown>).token);
    const tokenHash = bearerSecretHash(token);
    const at = h.clock.now();
    assert.equal((await liveEdgeCredential(h.database.db, { tokenHash, at, audience: 'edge-rest' })).length, 1, 'the control: the child holds at the REST edge');
    assert.equal((await liveEdgeCredential(h.database.db, { tokenHash, at, audience: 'edge-mcp' })).length, 0, 'and at no other audience');
    assert.equal((await liveEdgeCredential(h.database.db, { tokenHash, at: at + 900_000, audience: 'edge-rest' })).length, 0, 'past its 15 minutes, nowhere');
    // A mother ten minutes from her end: the child ends with her.
    h.clock.advance(mother.expires_at.getTime() - h.clock.now() - 600_000);
    const short = await asked(bearer, bodyOf((await generateReplyKey()).publicJwk));
    assert.equal(short.status, 201, JSON.stringify(short.body));
    const children = await childrenOf(mother.session_id);
    assert.equal(children.length, 2);
    assert.equal(children[1]?.expires_at.getTime(), mother.expires_at.getTime(), 'the child ends with its mother');
    // The mother logged out: every child of hers holds nowhere, read through her, though no row of theirs was touched.
    const logout = await h.request('DELETE', '/v1/sessions/current', { headers: { authorization: `Bearer ${bearer}` } });
    assert.equal(logout.status, 204);
    assert.ok((await childrenOf(mother.session_id)).every((child) => child.revoked_at === null), 'the children\'s rows untouched');
    assert.equal((await liveEdgeCredential(h.database.db, { tokenHash, at: h.clock.now() - 1, audience: 'edge-rest' })).length, 0, 'the child holds nowhere');
    // And a mother revoked mints nothing more.
    const after = await asked(bearer, bodyOf((await generateReplyKey()).publicJwk));
    assert.deepEqual([after.status, after.body, after.outcome], [401, refusal('unauthorized'), { reason: 'no_live_session' }]);
    assert.equal((await childrenOf(mother.session_id)).length, 2);
});

// Through the real mint, a child minted while its mother's revocation is in flight: the mint takes no lock and reads her live in its
// snapshot; once the revocation commits, the child -- its row untouched -- holds nowhere, read through her.
test('a child minted while its mother\'s revocation is uncommitted is written and holds; once the revocation commits it holds nowhere, its row untouched', WAITS, async () => {
    const { bearer } = await h.signIn('person-v412');
    const mother = await rowOf(bearer);
    const replyKey = await generateReplyKey();
    const held = await h.scratch.sql.reserve();
    let open = false;
    try {
        await held`BEGIN`;
        open = true;
        await held`UPDATE core.authentication_sessions SET revoked_at = created_at WHERE session_id = ${mother.session_id}`;
        const minted = await asked(bearer, bodyOf(replyKey.publicJwk));
        assert.equal(minted.status, 201, 'the mint reads the mother live in its snapshot, and waits on no lock of the revocation');
        const tokenHash = bearerSecretHash(String(((await opened(minted.body, replyKey, minted.proof)) as Record<string, unknown>).token));
        assert.equal((await liveEdgeCredential(h.database.db, { tokenHash, at: h.clock.now(), audience: 'edge-rest' })).length, 1, 'the control: before the revocation commits, the child holds');
        await held`COMMIT`;
        open = false;
        assert.deepEqual((await childrenOf(mother.session_id)).map((child) => child.revoked_at), [null], 'the child\'s row untouched');
        assert.equal((await liveEdgeCredential(h.database.db, { tokenHash, at: h.clock.now(), audience: 'edge-rest' })).length, 0, 'read through its revoked mother: nowhere');
    } finally {
        if (open) await held`ROLLBACK`;
        held.release();
    }
});

test('a reply key replaced in a captured request breaks its proof; a proof signed again by another key is the uniform 401, or invalid when its jwk alone is swapped; nothing written', WAITS, async () => {
    const { bearer } = await h.signIn('person-swapped');
    const mother = await rowOf(bearer);
    const honest = await generateReplyKey();
    const intruder = await generateReplyKey();
    const proof = await h.proofFor(bearer, 'POST', PATH, { body: bodyOf(honest.publicJwk) });
    const swapped = await asked(bearer, bodyOf(intruder.publicJwk), { proof });
    assert.deepEqual([swapped.status, swapped.body, swapped.statements.length], [401, refusal('client_proof_stale'), 0]);
    const attacker = await generateClientKey();
    const resigned = await asked(bearer, bodyOf(intruder.publicJwk), { key: attacker });
    assert.deepEqual([resigned.status, resigned.body, resigned.outcome], [401, refusal('unauthorized'), { reason: 'client_proof_invalid' }]);
    assert.equal(resigned.statements.length, 1, 'the statement that finds no mother for that key');
    const [head, payload, signature] = proof.split('.');
    const forgedHead = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(head as string, 'base64url').toString('utf8')), jwk: attacker.publicJwk })).toString('base64url');
    const jwkSwapped = await asked(bearer, bodyOf(honest.publicJwk), { proof: `${forgedHead}.${payload}.${signature}` });
    assert.deepEqual([jwkSwapped.status, jwkSwapped.body, jwkSwapped.statements.length], [401, refusal('client_proof_invalid'), 0]);
    assert.equal((await childrenOf(mother.session_id)).length, 0, 'nothing written');
    const control = await asked(bearer, bodyOf(honest.publicJwk), { proof });
    assert.equal(control.status, 201, 'the control: the honest request, its proof, one child');
    assert.equal((await childrenOf(mother.session_id)).length, 1);
});

/** A coordinate in a second spelling: its last character's unused low bits set. */
function secondSpelling(coordinate: string): string {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const last = alphabet.indexOf(coordinate.slice(-1));
    return `${coordinate.slice(0, -1)}${alphabet[(last & ~3) | ((last & 3) ^ 1)]}`;
}

test('the eight wrong reply keys are 400 reply_key_invalid, the body without one or with a member more invalid_request, before any statement; the honest one writes its child', WAITS, async () => {
    const { bearer, key } = await h.signIn('person-keys');
    const mother = await rowOf(bearer);
    const { x, y, d } = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' }) as { x: string; y: string; d: string };
    const reply = { kty: 'EC', crv: 'P-256', x, y };
    const client = key.publicJwk;
    const wrong: Record<string, unknown> = {
        'with its private part': { ...reply, d },
        'with a member more': { ...reply, use: 'enc' },
        'on P-384': { ...reply, crv: 'P-384' },
        'off the curve': { ...reply, y: `${y.slice(0, 10)}${y[10] === 'A' ? 'B' : 'A'}${y.slice(11)}` },
        'with a short x': { ...reply, x: x.slice(0, 42) },
        'the client\'s ES256 key': { kty: client.kty, crv: client.crv, x: client.x, y: client.y },
        'the client\'s ES256 key, its x in a second spelling': { kty: 'EC', crv: 'P-256', x: secondSpelling(client.x), y: client.y },
        'an OKP key': { kty: 'OKP', crv: 'X25519', x },
    };
    for (const [name, replyKey] of Object.entries(wrong)) {
        const answer = await asked(bearer, bodyOf(replyKey));
        assert.deepEqual([answer.status, answer.body, answer.statements.length], [400, refusal('reply_key_invalid'), 0], name);
    }
    const without = await asked(bearer, '{}');
    assert.equal(without.status, 400);
    assert.deepEqual((without.body as { code: string; issues: Array<{ path: string }> }).code, 'invalid_request');
    assert.deepEqual((without.body as { issues: Array<{ path: string }> }).issues.map((issue) => issue.path), ['/replyKey']);
    const more = await asked(bearer, JSON.stringify({ replyKey: reply, note: 'TEST' }));
    assert.deepEqual([more.status, (more.body as { code: string }).code, more.statements.length], [400, 'invalid_request', 0]);
    const large = await asked(bearer, JSON.stringify({ replyKey: { ...reply, x: 'A'.repeat(1100) } }));
    assert.deepEqual([large.status, (large.body as { code: string }).code], [413, 'body_too_large']);
    assert.equal((await childrenOf(mother.session_id)).length, 0, 'nothing written');
    const control = await asked(bearer, bodyOf(reply));
    assert.equal(control.status, 201, 'the control: the same body with the reply key itself');
    assert.equal((await childrenOf(mother.session_id)).length, 1);
});

test('an API key is 403 edge_token_requires_session before its proof and before any statement; an edge credential, no bearer or another shape are 401; no proof is client_proof_missing', WAITS, async () => {
    const replyKey = await generateReplyKey();
    const body = bodyOf(replyKey.publicJwk);
    const send = async (headers: Record<string, string>) => {
        h.log.clear();
        const reply = await h.request('POST', PATH, { headers: { 'content-type': 'application/json', ...headers }, rawBody: body, proof: false });
        return [reply.status, reply.body, statements().length];
    };
    const key = `gbk_${'K'.repeat(43)}`;
    assert.deepEqual(await send({ authorization: `Bearer ${key}` }), [403, refusal('edge_token_requires_session'), 0], 'an API key, no proof');
    const signer = await generateClientKey();
    h.holdKey(key, signer);
    assert.deepEqual(await send({ authorization: `Bearer ${key}`, 'gb-request-proof': await h.proofFor(key, 'POST', PATH, { body }) }), [403, refusal('edge_token_requires_session'), 0], 'an API key, its proof');
    assert.deepEqual(await send({ authorization: `Bearer gbe_${'E'.repeat(43)}` }), [401, refusal('unbound_credential_edge_only'), 0], 'an edge credential');
    assert.deepEqual(await send({}), [401, refusal('unauthorized'), 0], 'no bearer');
    assert.deepEqual(await send({ authorization: 'Bearer TEST-of-no-shape' }), [401, refusal('unauthorized'), 0], 'no credential\'s shape');
    const { bearer } = await h.signIn('person-r2');
    assert.deepEqual(await send({ authorization: `Bearer ${bearer}` }), [401, refusal('client_proof_missing'), 0], 'a session, no proof');
    const control = await asked(bearer, body);
    assert.equal(control.status, 201, 'the control: the session, its proof');
});

test('an administrator\'s session is 403 data_session_required, in the statement, nothing written; the data plane\'s session mints', WAITS, async () => {
    const admin = await h.signIn('person-admin', { use: 'admin' });
    const motherId = (await rowOf(admin.bearer)).session_id;
    const refusedAdmin = await asked(admin.bearer, bodyOf((await generateReplyKey()).publicJwk));
    assert.deepEqual([refusedAdmin.status, refusedAdmin.body, refusedAdmin.statements.length, refusedAdmin.outcome], [403, refusal('data_session_required'), 1, { refusal: 'data_session_required' }]);
    assert.equal((await childrenOf(motherId)).length, 0);
    const data = await h.signIn('person-admin');
    const minted = await asked(data.bearer, bodyOf((await generateReplyKey()).publicJwk));
    assert.equal(minted.status, 201);
    assert.equal((await childrenOf((await rowOf(data.bearer)).session_id)).length, 1);
});

test('the mint\'s cost: one statement, its mother read and its child written in it, two round trips on a warm connection; the outcome names the child', WAITS, async (t: TestContext) => {
    const { bearer } = await h.signIn('person-cost');
    const replyKey = await generateReplyKey();
    const body = bodyOf(replyKey.publicJwk);
    const proof = await h.proofFor(bearer, 'POST', PATH, { body });
    const before = h.relay!.counts();
    const minted = await asked(bearer, body, { proof });
    const counted = h.relay!.counts();
    assert.equal(minted.status, 201);
    t.diagnostic(`round trips ${counted.roundTrips - before.roundTrips}, connections ${counted.connections - before.connections}`);
    assert.deepEqual({ roundTrips: counted.roundTrips - before.roundTrips, connections: counted.connections - before.connections }, { roundTrips: 2, connections: 0 });
    assert.equal(minted.statements.length, 1, minted.statements.join('\n'));
    assert.match(minted.statements[0] as string, /insert into "core"\."authentication_sessions"/i);
    const [child] = await childrenOf((await rowOf(bearer)).session_id);
    assert.ok(child !== undefined);
    const [row] = await h.scratch.sql<{ session_id: string }[]>`SELECT session_id FROM core.authentication_sessions WHERE parent_session_id = ${(await rowOf(bearer)).session_id}`;
    assert.deepEqual(minted.outcome, { minted: row?.session_id });
});
