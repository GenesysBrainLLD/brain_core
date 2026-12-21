// The two functions a sealed route calls of an envelope's proof (services/core/src/http/envelopeProof.ts), every refusal of theirs,
// and then the two on the real boundary and a real session,
// behind a route of this suite's own (BoundaryOptions.surface, as server.test.ts drives it), which does what the sealed route
// does of the proof -- the masker and the registry are the route's own suites' --: the proof read from the request alone, the
// session and its keys in the one statement it makes anyway, counted on the socket, the signature verified in memory, the answer
// the rule of the 401s says. The envelopes and proofs are the client's package's, signed for real.
//
// Needs a server: DATABASE_URL, or the pinned one (tools/db-up), as the repositories' suites.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalJson } from '../../../../packages/anchor/src/index.ts';
import { envelopeProof, generateClientKey, importClientKey, sealEnvelope, type EnvelopeRequest, type KeyHeld } from '../../../../packages/client/src/index.ts';
import { readEnvelope, sha256Base64url } from '../../../../packages/seal/src/index.ts';
import { projectIdOf, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { newTestKey, signedCompact } from '../../../../packages/seal/src/testing/signers.ts';
import { PostgresSessionStore, SessionStoreFailure, liveSession, sessionKeysOf } from '../repositories/authenticationSessions.ts';
import { createSessionMint } from '../session/mint.ts';
import type { SessionKeys } from '../session/ports.ts';
import { createSessionReader } from '../session/sessions.ts';
import { boundClient } from '../session/testing/boundClient.ts';
import { refusedBearer, refusedProof, statementFailure, unauthorized } from './answers.ts';
import { ENVELOPE_PROOF_HEADER, refusedEnvelopeProof, verifiedChosenKey, verifiedEnvelopeKey } from './envelopeProof.ts';
import { problem } from './problem.ts';
import { presentedBearer } from './requestHeaders.ts';
import { createRequestListener, startHttpServer, type Handler } from './server.ts';
import { rows, startHarness, type Harness } from './testing/harness.ts';
import { syntheticSurface } from './testing/syntheticSurface.ts';

const ORIGIN = 'https://api.example.test';
const ALIAS = 'https://api.eu.example.test';
const ORIGINS = [ORIGIN, ALIAS];
const PROJECT = projectIdOf('demo');
const SPACE = spaceIdOf('s1');
const TARGET = `/v1/projects/${PROJECT}/spaces/${SPACE}/memories`;
const IAT = 1_800_000_000;
const NOW = IAT * 1000;
const BEARER = `gbs_${'A'.repeat(43)}`;
const ingressKey = newTestKey();

let key: KeyHeld;
let thief: KeyHeld;
let envelope: string;
const sealing = (over: Partial<EnvelopeRequest> = {}): EnvelopeRequest => ({
    ingressKey: { kid: ingressKey.thumbprint, jwk: ingressKey.jwk }, workspace: PROJECT, spaces: [SPACE], bearer: BEARER, operation: 'ingest', consent: { mode: 'masked' },
    idempotencyKey: '00000000-0000-4000-8000-000000000001', iat: IAT, payload: '{"content":"TEST","memoryId":"0123456789abcdef0123456789abcdef"}', ...over,
});

let h: Harness;
before(async () => {
    key = await generateClientKey();
    thief = await generateClientKey();
    envelope = await sealEnvelope(sealing());
    h = await startHarness();
    await rows(h).user('alice');
});
after(async () => { await h?.close(); });

const keysOf = (over: Partial<SessionKeys> = {}): SessionKeys => ({
    profile: 'bound', clientKeyJwk: key.publicJwk, clientKeyThumbprint: key.thumbprint, previousKeyJwk: null, previousKeyThumbprint: null, previousKeyUntil: null, ...over,
});

/** What the request alone decides. */
const refusalOf = async (proof: string | undefined, target = TARGET, headers: Record<string, string> = {}) => {
    const verdict = refusedEnvelopeProof({ headers: { ...(proof === undefined ? {} : { [ENVELOPE_PROOF_HEADER]: proof }), ...headers }, target, origins: ORIGINS });
    return 'refusal' in verdict ? verdict.refusal : 'read';
};
const signedFor = (htu: string, members: { eu?: string } = {}) => signedDetached(key, { alg: 'ES256', typ: 'gbenv-proof+jws', kid: key.thumbprint, htu, ...members });

/** A detached proof over `envelope`, its header as given in its canonical JSON, signed by a key of the client's package. */
async function signedDetached(by: KeyHeld, header: Record<string, unknown>): Promise<string> {
    const protectedSegment = Buffer.from(canonicalJson(header), 'utf8').toString('base64url');
    const input = `${protectedSegment}.${Buffer.from(envelope, 'utf8').toString('base64url')}`;
    const signature = await globalThis.crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, by.privateKey, Buffer.from(input, 'ascii'));
    return `${protectedSegment}..${Buffer.from(signature).toString('base64url')}`;
}

test('no header is client_proof_missing, and a proof that does not read as the detached JWS, its typ and a kid of a thumbprint\'s shape, or with no htu, client_proof_invalid: each decided from the request alone', async () => {
    assert.equal(await refusalOf(undefined), 'client_proof_missing');
    assert.equal(await refusalOf(''), 'client_proof_missing');
    const honest = await envelopeProof(key, envelope, { origin: ORIGIN, target: TARGET });
    const [p, , s] = honest.split('.') as [string, string, string];
    for (const [what, value] of [
        ['no JWS', 'not-a-proof'], ['attached', `${p}.${Buffer.from(envelope).toString('base64url')}.${s}`], ['two segments', `${p}.${s}`], ['a short signature', `${p}..${s.slice(0, 40)}`],
    ] as const) assert.equal(await refusalOf(value), 'client_proof_invalid', what);
    const header = { alg: 'ES256', typ: 'gbenv-proof+jws', kid: key.thumbprint, htu: `${ORIGIN}${TARGET}` };
    for (const [what, changed] of [
        ['no htu', { alg: header.alg, typ: header.typ, kid: header.kid }], ['an empty htu', { ...header, htu: '' }], ['no kid', { alg: header.alg, typ: header.typ, htu: header.htu }],
        ['a kid of no thumbprint\'s shape', { ...header, kid: 'short' }], ['another typ', { ...header, typ: 'gbreq-proof+jws' }], ['alg none', { ...header, alg: 'none' }], ['a member besides', { ...header, jku: 'https://evil.example.test' }],
        ['an eu of no digest\'s shape', { ...header, eu: 'short' }],
    ] as const) assert.equal(await refusalOf(await signedDetached(key, changed)), 'client_proof_invalid', what);
});

test('the direct proof reads, even with Host and X-Forwarded-* of another origin; a listed alias too; another origin, a path, every form that is not canonical and an alias not listed are client_proof_stale, the request alone deciding', async () => {
    const hostile = { host: 'evil.example.test', 'x-forwarded-host': 'evil.example.test', 'x-forwarded-proto': 'http' };
    const direct = await envelopeProof(key, envelope, { origin: ORIGIN, target: TARGET });
    assert.equal(await refusalOf(direct), 'read');
    assert.equal(await refusalOf(direct, TARGET, hostile), 'read', 'Host and X-Forwarded-* are never read');
    assert.equal(await refusalOf(await envelopeProof(key, envelope, { origin: ALIAS, target: TARGET })), 'read', 'a listed alias');
    for (const [what, htu] of [
        ['another origin, relayed', `https://evil.example.test${TARGET}`], ['the default port written', `https://api.example.test:443${TARGET}`], ['the host in uppercase', `https://API.EXAMPLE.TEST${TARGET}`],
        ['the scheme in uppercase', `HTTPS://api.example.test${TARGET}`], ['a trailing dot', `https://api.example.test.${TARGET}`], ['http', `http://api.example.test${TARGET}`], ['the path in uppercase', `${ORIGIN}/V1/projects/${PROJECT}/spaces/${SPACE}/memories`],
        ['a query in htu alone', `${ORIGIN}${TARGET}?x=1`], ['a fragment', `${ORIGIN}${TARGET}#f`], ['an alias not listed', `https://api.us.example.test${TARGET}`], ['another path', `${ORIGIN}/v1/projects/${PROJECT}/search`],
    ] as const) assert.equal(await refusalOf(await signedFor(htu)), 'client_proof_stale', what);
    assert.equal(await refusalOf(await signedFor(`https://evil.example.test${TARGET}`), TARGET, { host: 'evil.example.test', 'x-forwarded-host': 'evil.example.test' }), 'client_proof_stale', 'even with Host carrying it');
    // A query that names no parameter, which the boundary passes, is the route's, in the target or in both.
    assert.equal(await refusalOf(direct, `${TARGET}?`), 'client_proof_stale', 'a bare ? in the target');
    assert.equal(await refusalOf(direct, `${TARGET}?&`), 'client_proof_stale', 'a ?& in the target');
    assert.equal(await refusalOf(await signedFor(`${ORIGIN}${TARGET}?`), `${TARGET}?`), 'client_proof_stale', 'and in both');
});

test('eu exactly with GB-End-User, of its value: the header without eu, eu without the header, another value, each 400 end_user_mismatch', async () => {
    const withEu = await envelopeProof(key, envelope, { origin: ORIGIN, target: TARGET, endUser: 'user-42' });
    const without = await envelopeProof(key, envelope, { origin: ORIGIN, target: TARGET });
    assert.equal(await refusalOf(withEu, TARGET, { 'gb-end-user': 'user-42' }), 'read');
    assert.equal(await refusalOf(without), 'read');
    assert.equal(await refusalOf(without, TARGET, { 'gb-end-user': 'user-42' }), 'end_user_mismatch', 'the header, no eu');
    assert.equal(await refusalOf(withEu), 'end_user_mismatch', 'eu, no header: taken off a captured request, the same envelope would work in the app\'s namespace');
    assert.equal(await refusalOf(withEu, TARGET, { 'gb-end-user': 'user-43' }), 'end_user_mismatch', 'another user');
    const eu = sha256Base64url('user-42');
    assert.equal(await refusalOf(await signedFor(`${ORIGIN}${TARGET}`, { eu }), TARGET, { 'gb-end-user': 'user-42' }), 'read', 'the digest the format says');
});

const heldOf = async (proof: string) => {
    const verdict = refusedEnvelopeProof({ headers: { [ENVELOPE_PROOF_HEADER]: proof }, target: TARGET, origins: ORIGINS });
    assert.ok('read' in verdict);
    return verdict.read;
};

test('the row\'s key verifies the honest proof, repeated as often; the thief\'s signature under his kid or under the honest one, an altered header and a captured proof with another envelope verify under none', async () => {
    const honest = await heldOf(await envelopeProof(key, envelope, { origin: ORIGIN, target: TARGET }));
    assert.deepEqual(verifiedEnvelopeKey(honest, envelope, IAT, keysOf(), NOW), key.publicJwk);
    assert.deepEqual(verifiedEnvelopeKey(honest, envelope, IAT, keysOf(), NOW), key.publicJwk, 'a repeat to the same origin: accepted, declared');
    const hisKid = await heldOf(await envelopeProof(thief, envelope, { origin: ORIGIN, target: TARGET }));
    assert.equal(verifiedEnvelopeKey(hisKid, envelope, IAT, keysOf(), NOW), null, 'his kid names no key of the row');
    const honestKid = await heldOf(await signedDetached(thief, { alg: 'ES256', typ: 'gbenv-proof+jws', kid: key.thumbprint, htu: `${ORIGIN}${TARGET}` }));
    assert.equal(verifiedEnvelopeKey(honestKid, envelope, IAT, keysOf(), NOW), null, 'the honest kid, his signature');
    const relayed = await envelopeProof(key, envelope, { origin: 'https://evil.example.test', target: TARGET });
    const [p, , s] = relayed.split('.') as [string, string, string];
    const altered = Buffer.from(canonicalJson({ ...JSON.parse(Buffer.from(p, 'base64url').toString('utf8')), htu: `${ORIGIN}${TARGET}` })).toString('base64url');
    assert.equal(verifiedEnvelopeKey(await heldOf(`${altered}..${s}`), envelope, IAT, keysOf(), NOW), null, 'htu altered in the header breaks the signature: unauthorized on the wire');
    const another = await sealEnvelope(sealing());
    assert.notEqual(another, envelope);
    assert.equal(verifiedEnvelopeKey(honest, another, IAT, keysOf(), NOW), null, 'a captured proof with another envelope');
    assert.equal(verifiedEnvelopeKey(honest, envelope, IAT, keysOf({ profile: 'unbound', clientKeyJwk: null, clientKeyThumbprint: null }), NOW), null, 'a row with no key');
});

test('under an API key, the key its statement chose by the kid verifies the proof by its signature alone, the kid not compared again; another key\'s signature, or a captured proof with another envelope, is no key', async () => {
    const honest = await heldOf(await envelopeProof(key, envelope, { origin: ORIGIN, target: TARGET }));
    assert.deepEqual(verifiedChosenKey(honest, envelope, key.publicJwk), key.publicJwk);
    const otherKid = await heldOf(await signedDetached(key, { alg: 'ES256', typ: 'gbenv-proof+jws', kid: thief.thumbprint, htu: `${ORIGIN}${TARGET}` }));
    assert.deepEqual(verifiedChosenKey(otherKid, envelope, key.publicJwk), key.publicJwk, 'the statement compared the kid: its verifier compares nothing again');
    const forged = await heldOf(await signedDetached(thief, { alg: 'ES256', typ: 'gbenv-proof+jws', kid: key.thumbprint, htu: `${ORIGIN}${TARGET}` }));
    assert.equal(verifiedChosenKey(forged, envelope, key.publicJwk), null, 'the chosen key\'s kid, another key\'s signature');
    assert.equal(verifiedChosenKey(honest, await sealEnvelope(sealing()), key.publicJwk), null, 'a captured proof with another envelope');
});

test('the previous key inside the overlap: an envelope sealed before the rotation, its iat not past it, within the 65 s after it; past either bound it is no key of the row', async () => {
    const rotatedAt = NOW + 10_000;
    const old = await heldOf(await envelopeProof(key, envelope, { origin: ORIGIN, target: TARGET }));
    const rotated = keysOf({
        clientKeyJwk: thief.publicJwk, clientKeyThumbprint: thief.thumbprint, previousKeyJwk: key.publicJwk, previousKeyThumbprint: key.thumbprint, previousKeyUntil: new Date(rotatedAt + 65_000),
    });
    assert.deepEqual(verifiedEnvelopeKey(old, envelope, IAT, rotated, rotatedAt), key.publicJwk, 'at the rotation');
    assert.deepEqual(verifiedEnvelopeKey(old, envelope, IAT, rotated, rotatedAt + 65_000), key.publicJwk, 'on the overlap\'s last millisecond');
    assert.equal(verifiedEnvelopeKey(old, envelope, IAT, rotated, rotatedAt + 65_001), null, 'past the overlap');
    assert.deepEqual(verifiedEnvelopeKey(old, envelope, IAT + 10, rotated, rotatedAt + 1_000), key.publicJwk, 'sealed at the rotation\'s very second');
    assert.deepEqual(verifiedEnvelopeKey(old, envelope, IAT + 15, rotated, rotatedAt + 1_000), key.publicJwk, 'within the 5 s every other window allows');
    assert.equal(verifiedEnvelopeKey(old, envelope, IAT + 16, rotated, rotatedAt + 1_000), null, 'sealed after the rotation, past them');
    const forged = await heldOf(await signedDetached(thief, { alg: 'ES256', typ: 'gbenv-proof+jws', kid: key.thumbprint, htu: `${ORIGIN}${TARGET}` }));
    assert.equal(verifiedEnvelopeKey(forged, envelope, IAT, rotated, rotatedAt), null, 'the previous key\'s kid, another key\'s signature');
    // The new key holds from the rotation, for any envelope.
    const fresh = await heldOf(await envelopeProof(thief, envelope, { origin: ORIGIN, target: TARGET }));
    assert.deepEqual(verifiedEnvelopeKey(fresh, envelope, IAT + 11, rotated, rotatedAt + 1_000), thief.publicJwk);
});

// ------------------------------------------------------------------------------------------------ on the boundary, on a real row

/** A route of this suite's, what the sealed route does of the proof: its bearer, the request alone, the statement, the signature. */
function sealedProofRoute(at: Harness, publicOrigins: readonly string[]): Handler {
    return {
        bodyLimitBytes: 64 * 1024,
        media: 'application/jose',
        refuseUnread: refusedBearer,
        async handle({ target, headers, bytes, signal }) {
            const early = refusedBearer(headers);
            if (early !== null) return early;
            const envelopeText = Buffer.from(bytes ?? []).toString('ascii');
            const read = refusedEnvelopeProof({ headers, target, origins: publicOrigins });
            if ('refusal' in read) {
                return read.refusal === 'end_user_mismatch' ? { ...problem('end_user_mismatch'), outcome: { refusal: 'end_user_mismatch' } } : refusedProof(read.refusal, at.clock.now());
            }
            const reader = createSessionReader({ store: new PostgresSessionStore(at.database.forRequest(signal)), now: at.clock.now });
            const proof = reader.prove(presentedBearer(headers) as string, null);
            if (proof === null) return unauthorized('malformed_bearer');
            let row;
            try {
                [row] = await liveSession(at.database.forRequest(signal), proof);
            } catch (error) {
                return statementFailure('SessionStoreFailure', error instanceof SessionStoreFailure ? error.code : null);
            }
            if (row === undefined) return unauthorized('no_live_session');
            const sealed = readEnvelope(envelopeText);
            if (!sealed.ok) return problem('invalid_request');
            const verified = verifiedEnvelopeKey(read.read, envelopeText, sealed.header.iat, sessionKeysOf(row), at.clock.now());
            if (verified === null) return unauthorized('client_proof_invalid');
            return { status: 202, body: { thumbprint: sha256Base64url(JSON.stringify(verified)) }, outcome: { kind: 'session' } };
        },
    };
}

test('on the boundary: the honest envelope accepted, the stolen bearer with the thief\'s signature or with none refused, a captured proof with another envelope refused, an unbound credential refused by its prefix; the key read in the statement there is, two round trips on the socket', { timeout: 30_000 }, async (t: TestContext) => {
    const counted = await startHarness({ relay: { holding: 'cancel' } });
    t.after(() => counted.close());
    await rows(counted).user('alice');
    const client = boundClient();
    const minted = await createSessionMint({ verifier: counted.idp.verifier, terminator: counted.idp.terminator, store: new PostgresSessionStore(counted.scratch.db), now: counted.clock.now })
        .mint(await counted.idp.token('alice', { claims: { nonce: client.nonce } }), { binding: client.binding });
    assert.ok(minted.ok);
    const surface = syntheticSurface([{ operationId: 'sealedProof', method: 'POST', path: TARGET }]);
    const server = await startHttpServer(createRequestListener({ plane: 'core', surface, handlers: { sealedProof: sealedProofRoute(counted, ORIGINS) }, timer: counted.timer }), { port: 0 });
    t.after(() => server.close());
    const signer = await importClientKey({ ...client.key.jwk, d: client.key.d });
    const iat = Math.floor(counted.clock.now() / 1000);
    const envelopeOf = () => sealEnvelope(sealing({ bearer: minted.token, iat }));
    const post = async (body: string, headers: Record<string, string>) => {
        const before = counted.relay!.counts().roundTrips;
        counted.log.clear();
        const response = await fetch(`${server.url}${TARGET}`, { method: 'POST', headers: { 'content-type': 'application/jose', ...headers }, body, signal: t.signal });
        const text = await response.text();
        return {
            status: response.status, code: text === '' ? undefined : (JSON.parse(text) as { code?: string }).code,
            roundTrips: counted.relay!.counts().roundTrips - before, statements: counted.log.statements().filter((one) => !/pg_catalog\.pg_type/.test(one)),
        };
    };
    const auth = { authorization: `Bearer ${minted.token}` };
    const sealed = await envelopeOf();
    const proof = await envelopeProof(signer, sealed, { origin: ORIGIN, target: TARGET });
    // The pool opened by the first; the count is of the second, the same request.
    assert.equal((await post(sealed, { ...auth, [ENVELOPE_PROOF_HEADER]: proof })).status, 202, 'the honest envelope');
    const honest = await post(sealed, { ...auth, [ENVELOPE_PROOF_HEADER]: proof, 'x-forwarded-host': 'evil.example.test' });
    assert.deepEqual([honest.status, honest.roundTrips, honest.statements.length], [202, 2, 1], 'accepted, repeated, and no statement more: the key in the row the statement reads');
    assert.match(honest.statements[0] as string, /"client_key_jwk"/);
    assert.match(honest.statements[0] as string, /"previous_key_until"/);
    const stolen = await post(sealed, { ...auth, [ENVELOPE_PROOF_HEADER]: await envelopeProof(thief, sealed, { origin: ORIGIN, target: TARGET }) });
    assert.deepEqual([stolen.status, stolen.code, stolen.statements.length], [401, 'unauthorized', 1], 'the stolen bearer, the thief\'s signature');
    const none = await post(sealed, auth);
    assert.deepEqual([none.status, none.code, none.statements.length], [401, 'client_proof_missing', 0], 'the stolen bearer, no proof');
    const other = await envelopeOf();
    const captured = await post(other, { ...auth, [ENVELOPE_PROOF_HEADER]: proof });
    assert.deepEqual([captured.status, captured.code], [401, 'unauthorized'], 'a captured proof with another envelope');
    const relayed = await post(sealed, { ...auth, [ENVELOPE_PROOF_HEADER]: await envelopeProof(signer, sealed, { origin: 'https://evil.example.test', target: TARGET }) });
    assert.deepEqual([relayed.status, relayed.code, relayed.statements.length], [401, 'client_proof_stale', 0], 'another origin');
    const noHtu = signedCompact(newTestKey(), { alg: 'ES256', typ: 'gbenv-proof+jws', kid: signer.thumbprint }, 'x');
    const unread = await post(sealed, { ...auth, [ENVELOPE_PROOF_HEADER]: noHtu });
    assert.deepEqual([unread.status, unread.code, unread.statements.length], [401, 'client_proof_invalid', 0]);
    const lone = `{"alg":"ES256","htu":"${ORIGIN}${TARGET}\\ud800","kid":"${signer.thumbprint}","typ":"gbenv-proof+jws"}`;
    const unwritten = await post(sealed, { ...auth, [ENVELOPE_PROOF_HEADER]: `${Buffer.from(lone, 'utf8').toString('base64url')}..${Buffer.alloc(64).toString('base64url')}` });
    assert.deepEqual([unwritten.status, unwritten.code, unwritten.statements.length], [401, 'client_proof_invalid', 0], 'a header that parses to a lone surrogate');
    const edge = await post(sealed, { authorization: `Bearer gbe_${'A'.repeat(43)}`, [ENVELOPE_PROOF_HEADER]: proof });
    assert.deepEqual([edge.status, edge.code, edge.statements.length], [401, 'unbound_credential_edge_only', 0], 'an unbound credential, by its prefix');
    // A bare query, which the boundary passes: the route's.
    const bare = await fetch(`${server.url}${TARGET}?`, { method: 'POST', headers: { 'content-type': 'application/jose', ...auth, [ENVELOPE_PROOF_HEADER]: proof }, body: sealed, signal: t.signal });
    assert.deepEqual([bare.status, (await bare.json() as { code: string }).code], [401, 'client_proof_stale']);
    // A query that names a parameter never reaches it: the boundary's 400, before the body.
    const named = await fetch(`${server.url}${TARGET}?x=1`, { method: 'POST', headers: { 'content-type': 'application/jose', ...auth, [ENVELOPE_PROOF_HEADER]: proof }, body: sealed, signal: t.signal });
    const refusedQuery = await named.json() as { code: string; issues: Array<{ code: string }> };
    assert.deepEqual([named.status, refusedQuery.code, refusedQuery.issues[0]?.code], [400, 'invalid_request', 'unknown_parameter']);
});
