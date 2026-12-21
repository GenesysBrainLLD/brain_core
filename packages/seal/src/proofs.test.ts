// The proofs as a server reads them, each member with its negative: the request's, the exchange's, the rotation's two, the
// commitment and `htu`. No route, no statement: what the routes make of a verdict is services/core/src/http/requestProof.test.ts
// and the suites of the routes. The honest proofs are in packages/client/src/vectors.test.ts, from the client's own hand.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { canonicalHeaderJson } from '../../anchor/src/canonicalJson.ts';
import { encodeBase64url } from '../../anchor/src/index.ts';
import {
    ENVELOPE_MAX_SPACES, ENVELOPE_PROTECTED_MAX_CHARACTERS, OriginConfigurationError, commitmentBytes, commitmentRefusal, configuredOrigins, effectHeadersDigest, exchangeProofHolds, htuNames, htuNamesWithNoQuery, isNonceCommitment, nonceCommitment,
    originProblem, readEnvelope, sha256Base64url, verifyRequestProof, verifyRotationProofs, withinProofWindow, EXCHANGE_PROOF_TYP, REQUEST_PROOF_TYP, ROTATION_PROOF_TYP,
} from './index.ts';
import { readSignedProof, signedProofVerifies } from './signedProof.ts';
import { newTestKey, requestProofOf, rotationProofOf, signedCompact, type RequestProofMembers } from './testing/signers.ts';

const ORIGIN = 'https://api.example.test';
const ALIAS = 'https://api.eu.example.test';
const ORIGINS = [ORIGIN, ALIAS];
const IAT = 1_800_000_000;
const NOW = IAT * 1000;
const BEARER = `gbs_${'A'.repeat(43)}`;
const key = newTestKey();
const thief = newTestKey();
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

const TARGET = '/v1/projects/p/jobs/job_x?fields=state';
const request = { method: 'POST', target: TARGET, bearer: BEARER, body: Buffer.from('{"a":1}', 'utf8') as Uint8Array | undefined, headers: { 'idempotency-key': 'TEST-idempotency-key', 'if-match': '"7"', 'gb-end-user': 'user-42', host: 'whatever' } };
const effect = { 'idempotency-key': 'TEST-idempotency-key', 'if-match': '"7"', 'gb-end-user': 'user-42' };
const honest: RequestProofMembers = { method: 'POST', htu: `${ORIGIN}${TARGET}`, iat: IAT, bearer: BEARER, body: '{"a":1}', headers: effect };
const accepted = { ok: true, jwk: key.jwk, thumbprint: key.thumbprint };

const verdictOf = (proof: unknown, against = request, origins = ORIGINS, now = NOW) => verifyRequestProof(proof, against, origins, now);

test('a request\'s proof holds for its request: the verifier answers its key\'s thumbprint, at the listed alias too, repeated as often as its window lets it', () => {
    const proof = requestProofOf(key, honest);
    assert.deepEqual(verdictOf(proof), accepted);
    assert.deepEqual(verdictOf(proof), accepted, 'the same proof again: no state against a repeat (declared)');
    assert.deepEqual(verdictOf(requestProofOf(key, { ...honest, htu: `${ALIAS}${TARGET}` })), accepted);
});

test('a request\'s proof for another request is client_proof_stale, each member it signs alone, read from its payload', () => {
    const cases: Array<[string, Partial<typeof request>]> = [
        ['another method', { method: 'PUT' }],
        ['another path', { target: '/v1/projects/p/jobs/job_y?fields=state' }],
        ['another query', { target: '/v1/projects/p/jobs/job_x?fields=attempts' }],
        ['no query', { target: '/v1/projects/p/jobs/job_x' }],
        ['a slash taken off, the target compared as received', { target: '/v1/projects/p/jobs/job_x/?fields=state' }],
        ['another bearer', { bearer: `gbs_${'B'.repeat(43)}` }],
        ['another body', { body: Buffer.from('{"a":2}', 'utf8') }],
        ['no body', { body: undefined }],
        ['another Idempotency-Key', { headers: { ...effect, 'idempotency-key': 'TEST-idempotency-other' } as never }],
        ['no Idempotency-Key', { headers: { 'if-match': '"7"', 'gb-end-user': 'user-42' } as never }],
        ['another If-Match', { headers: { ...effect, 'if-match': '"8"' } as never }],
        ['no If-Match', { headers: { 'idempotency-key': 'TEST-idempotency-key', 'gb-end-user': 'user-42' } as never }],
        ['another GB-End-User', { headers: { ...effect, 'gb-end-user': 'user-43' } as never }],
        ['no GB-End-User', { headers: { 'idempotency-key': 'TEST-idempotency-key', 'if-match': '"7"' } as never }],
    ];
    const proof = requestProofOf(key, honest);
    for (const [what, change] of cases) assert.deepEqual(verdictOf(proof, { ...request, ...change }), { ok: false, refusal: 'client_proof_stale' }, what);
    // Another origin, an authority the request cannot carry: Host is no part of the comparison, whatever it says.
    assert.deepEqual(verdictOf(requestProofOf(key, { ...honest, htu: `https://evil.example.test${TARGET}` })), { ok: false, refusal: 'client_proof_stale' });
    assert.deepEqual(verdictOf(requestProofOf(key, { ...honest, htu: `https://evil.example.test${TARGET}` }), { ...request, headers: { ...request.headers, host: 'evil.example.test', 'x-forwarded-host': 'evil.example.test' } as never }),
        { ok: false, refusal: 'client_proof_stale' }, 'Host and X-Forwarded-* naming it change nothing');
    assert.deepEqual(verdictOf(proof, { ...request, headers: { ...request.headers, host: 'evil.example.test', 'x-forwarded-host': 'evil.example.test', 'x-forwarded-proto': 'http' } as never }),
        accepted, 'and the honest proof holds whatever they say');
    // A header outside the three changes no effect: the control of hh's own list.
    assert.deepEqual(verdictOf(proof, { ...request, headers: { ...request.headers, 'x-request-id': 'other' } as never }), accepted);
});

test('a request\'s proof past its window, either way, is client_proof_stale: 60 s and the 5 of tolerance after its iat, the 5 alone before it, on the millisecond', () => {
    const proof = requestProofOf(key, honest);
    assert.deepEqual(verdictOf(proof, request, ORIGINS, (IAT + 65) * 1000), accepted, 'the last millisecond of it');
    assert.deepEqual(verdictOf(proof, request, ORIGINS, (IAT + 65) * 1000 + 1), { ok: false, refusal: 'client_proof_stale' });
    assert.deepEqual(verdictOf(proof, request, ORIGINS, (IAT - 5) * 1000), accepted, 'its clock 5 s ahead');
    assert.deepEqual(verdictOf(proof, request, ORIGINS, (IAT - 5) * 1000 - 1), { ok: false, refusal: 'client_proof_stale' }, 'its clock further ahead: it corrects by the Date');
    assert.equal(withinProofWindow(IAT, NOW), true);
});

test('a request\'s proof that does not read as the form says is client_proof_invalid: each member, the header\'s and the payload\'s, in another form', () => {
    const invalid = { ok: false, refusal: 'client_proof_invalid' };
    const proof = requestProofOf(key, honest);
    const [p, q, s] = proof.split('.') as [string, string, string];
    for (const [what, value] of [
        ['nothing', ''], ['no text', 7], ['two segments', `${p}.${q}`], ['four segments', `${proof}.AAAA`], ['detached', `${p}..${s}`],
        ['padding', `${p}.${q}.${s}==`], ['base64 of the other alphabet', `${p}.${q}.${s.replace(/-/g, '+')}+`], ['the signature short', `${p}.${q}.${s.slice(0, 80)}`], ['a space', ` ${proof}`],
    ] as const) assert.deepEqual(verdictOf(value), invalid, what);
    const headers: Array<[string, (h: Record<string, unknown>) => unknown]> = [
        ['alg none', (h) => ({ ...h, alg: 'none' })], ['alg RS256', (h) => ({ ...h, alg: 'RS256' })], ['alg ES384', (h) => ({ ...h, alg: 'ES384' })],
        ['the typ of another proof', (h) => ({ ...h, typ: ROTATION_PROOF_TYP })], ['no typ', ({ typ: _typ, ...h }) => h], ['no jwk', ({ jwk: _jwk, ...h }) => h], ['a kid beside', (h) => ({ ...h, kid: key.thumbprint })], ['a crit', (h) => ({ ...h, crit: ['exp'] })],
        ['a private part', (h) => ({ ...h, jwk: { ...key.jwk, d: key.d } })], ['a member a client chose', (h) => ({ ...h, jwk: { ...key.jwk, use: 'sig' } })],
        ['another curve', (h) => ({ ...h, jwk: { ...key.jwk, crv: 'P-384' } })], ['an RSA key', (h) => ({ ...h, jwk: { kty: 'RSA', n: 'AQAB', e: 'AQAB' } })],
        ['a coordinate off the curve', (h) => ({ ...h, jwk: { ...key.jwk, y: key.jwk.x } })],
        ['a header that is no object', () => '[]'],
    ];
    for (const [what, change] of headers) assert.deepEqual(verdictOf(requestProofOf(key, honest, { header: change })), invalid, what);
    const payloads: Array<[string, (m: Record<string, unknown>) => unknown]> = [
        ['no htm', ({ htm: _m, ...m }) => m], ['no htu', ({ htu: _m, ...m }) => m], ['no iat', ({ iat: _m, ...m }) => m], ['no ath', ({ ath: _m, ...m }) => m], ['no hh', ({ hh: _m, ...m }) => m],
        ['a member besides', (m) => ({ ...m, jti: 'x' })], ['an iat in text', (m) => ({ ...m, iat: String(IAT) }) ], ['an ath of another shape', (m) => ({ ...m, ath: 'short' })],
        ['the payload a list', () => '[]'],
        ['the members out of order', (m) => JSON.stringify(Object.fromEntries(Object.entries(m).reverse()))],
        ['whitespace', (m) => JSON.stringify(m, null, 1)], ['an escape where none is due', (m) => JSON.stringify(m).replace('POST', '\\u0050OST')],
        ['an iat as a float', (m) => JSON.stringify(Object.fromEntries(Object.entries(m).sort(([a], [b]) => (a < b ? -1 : 1)))).replace(`${IAT}`, `${IAT}.0`)],
        ['a duplicate member', (m) => JSON.stringify(Object.fromEntries(Object.entries(m).sort(([a], [b]) => (a < b ? -1 : 1)))).replace('{', `{"ath":"${'A'.repeat(43)}",`)],
    ];
    for (const [what, change] of payloads) assert.deepEqual(verdictOf(requestProofOf(key, honest, { payload: change })), invalid, what);
});

test('a request\'s proof whose signature does not verify with the jwk it carries is client_proof_invalid; another key\'s, well signed, is the row\'s to refuse', () => {
    const proof = requestProofOf(key, honest);
    const [p, q, s] = proof.split('.') as [string, string, string];
    const flipped = `${p}.${q}.${(s[0] === 'A' ? 'B' : 'A')}${s.slice(1)}`;
    assert.deepEqual(verdictOf(flipped), { ok: false, refusal: 'client_proof_invalid' }, 'a signature that verifies with nothing');
    const swapped = signedCompact(thief, { alg: 'ES256', jwk: key.jwk, typ: REQUEST_PROOF_TYP }, JSON.parse(Buffer.from(q, 'base64url').toString('utf8')));
    assert.deepEqual(verdictOf(swapped), { ok: false, refusal: 'client_proof_invalid' }, 'the thief\'s signature, the honest jwk in its header');
    assert.deepEqual(verdictOf(requestProofOf(thief, honest)), { ok: true, jwk: thief.jwk, thumbprint: thief.thumbprint }, 'the thief\'s own: it verifies, and the statement refuses it');
});

test('hh is the digest of the canonical JSON of the three headers present, by their lowercase names, each as received; of the empty object when none is', () => {
    assert.equal(effectHeadersDigest({}), sha256Base64url('{}'));
    assert.equal(effectHeadersDigest({ 'if-match': 'x', 'gb-end-user': 'u', 'idempotency-key': 'k', accept: 'y' }), sha256Base64url('{"gb-end-user":"u","idempotency-key":"k","if-match":"x"}'));
    assert.equal(effectHeadersDigest({ 'if-match': ['x', 'y'] }), sha256Base64url('{}'), 'a value that is no text reads as absent');
    assert.notEqual(effectHeadersDigest({ 'gb-end-user': '' }), effectHeadersDigest({}), 'a header present and empty is present');
});

test('the exchange\'s proof holds for its token, its method, its URL and its window, signed by the key the body presents, and for nothing else', () => {
    const payload = { htm: 'POST', htu: `${ORIGIN}/v1/sessions`, iat: IAT, ath: sha256Base64url('TEST.token') };
    const proof = (over: Record<string, unknown> = {}, signer = key, header: unknown = { alg: 'ES256', typ: EXCHANGE_PROOF_TYP }) => signedCompact(signer, header, { ...payload, ...over });
    const exchange = { method: 'POST', target: '/v1/sessions', providerToken: 'TEST.token', clientKey: key.jwk };
    assert.ok(exchangeProofHolds(proof(), exchange, ORIGINS, NOW));
    assert.ok(exchangeProofHolds(proof({ htu: `${ALIAS}/v1/sessions` }), exchange, ORIGINS, NOW), 'a listed alias');
    for (const [what, value] of [
        ['another method', proof({ htm: 'PUT' })], ['another origin', proof({ htu: 'https://evil.example.test/v1/sessions' })], ['another path', proof({ htu: `${ORIGIN}/v1/sessions/current` })],
        ['a query in htu', proof({ htu: `${ORIGIN}/v1/sessions?x=1` })], ['another token', proof({ ath: sha256Base64url('TEST.other') })], ['past its window', proof({ iat: IAT - 66 })], ['ahead of it', proof({ iat: IAT + 6 })],
        ['signed by another key', proof({}, thief)], ['the typ of another proof', proof({}, key, { alg: 'ES256', typ: REQUEST_PROOF_TYP })], ['a jwk in its header', proof({}, key, { alg: 'ES256', typ: EXCHANGE_PROOF_TYP, jwk: key.jwk })],
        ['no iat', signedCompact(key, { alg: 'ES256', typ: EXCHANGE_PROOF_TYP }, { htm: 'POST', htu: payload.htu, ath: payload.ath })], ['nothing', undefined],
    ] as const) assert.equal(exchangeProofHolds(value, exchange, ORIGINS, NOW), false, what);
    assert.equal(exchangeProofHolds(proof(), { ...exchange, target: '/v1/sessions?' }, ORIGINS, NOW), false, 'a bare query in the target');
    assert.equal(exchangeProofHolds(signedCompact(key, { alg: 'ES256', typ: EXCHANGE_PROOF_TYP }, { ...payload, htu: `${ORIGIN}/v1/sessions?` }), { ...exchange, target: '/v1/sessions?' }, ORIGINS, NOW), false, 'and in both: a route with no query takes none');
    assert.equal(exchangeProofHolds(proof(), { ...exchange, clientKey: thief.jwk }, ORIGINS, NOW), false, 'the thief\'s key in the body, the honest proof');
});

test('the rotation\'s proofs, read in memory: what each lack or wrong key answers, and what the statement is conditioned on', () => {
    const next = newTestKey();
    const target = '/v1/sessions/current/rotations';
    const object = { htu: `${ORIGIN}${target}`, iat: IAT, bearer: BEARER, newThumbprint: next.thumbprint };
    const rotation = { method: 'POST', target, bearer: BEARER };
    const body = { newClientKey: next.jwk, oldKeyProof: rotationProofOf(key, object), newKeyProof: rotationProofOf(next, object) };
    const refusalOf = (over: Record<string, unknown>, against = rotation, now = NOW) => {
        const verdict = verifyRotationProofs({ ...body, ...over }, against, ORIGINS, now);
        return verdict.ok ? 'accepted' : verdict.refusal;
    };
    assert.deepEqual(verifyRotationProofs(body, rotation, ORIGINS, NOW), { ok: true, oldThumbprint: key.thumbprint, newKey: next.jwk, newThumbprint: next.thumbprint });
    assert.equal(refusalOf({}, rotation, (IAT + 65) * 1000), 'accepted');
    assert.equal(refusalOf({ oldKeyProof: undefined }), 'rotation_requires_old_key_proof', 'the bearer alone');
    assert.equal(refusalOf({ oldKeyProof: 'not a proof' }), 'rotation_requires_old_key_proof');
    assert.equal(refusalOf({ oldKeyProof: signedCompact(thief, { alg: 'ES256', jwk: key.jwk, typ: ROTATION_PROOF_TYP }, { htm: 'POST', htu: object.htu, iat: IAT, ath: sha256Base64url(BEARER), new_jkt: next.thumbprint }) }), 'rotation_requires_old_key_proof', 'a signature that does not verify with its jwk');
    assert.equal(refusalOf({ oldKeyProof: rotationProofOf(key, object, { header: (h) => ({ ...h, jwk: { ...key.jwk, d: key.d } }) }) }), 'rotation_requires_old_key_proof', 'a private part');
    assert.equal(refusalOf({ newKeyProof: undefined }), 'rotation_new_key_unproven');
    assert.equal(refusalOf({ newClientKey: undefined }), 'rotation_new_key_unproven');
    assert.equal(refusalOf({ newClientKey: { ...next.jwk, d: next.d } }), 'rotation_new_key_unproven', 'a private part in the new key');
    const respelled = `${next.jwk.x.slice(0, 42)}${ALPHABET[ALPHABET.indexOf(next.jwk.x.at(-1) as string) ^ 1]}`;
    assert.equal(refusalOf({ newClientKey: { ...next.jwk, x: respelled } }), 'rotation_new_key_unproven', 'a coordinate of the new key in a second spelling');
    assert.equal(refusalOf({ newKeyProof: rotationProofOf(thief, object) }), 'rotation_new_key_unproven', 'signed by another key than the one it names');
    assert.equal(refusalOf({ newKeyProof: signedCompact(thief, { alg: 'ES256', jwk: next.jwk, typ: ROTATION_PROOF_TYP }, { htm: 'POST', htu: object.htu, iat: IAT, ath: sha256Base64url(BEARER), new_jkt: next.thumbprint }) }), 'rotation_new_key_unproven', 'carrying the new key, signed by another');
    assert.equal(refusalOf({ newKeyProof: rotationProofOf(key, object) }), 'rotation_new_key_unproven', 'the old key signing for the new');
    const same = { ...object, newThumbprint: key.thumbprint };
    assert.equal(refusalOf({ newClientKey: key.jwk, oldKeyProof: rotationProofOf(key, same), newKeyProof: rotationProofOf(key, same) }), 'rotation_new_key_unproven', 'the old key again is no new key');
    const noIat = { htu: object.htu, bearer: BEARER, newThumbprint: next.thumbprint };
    assert.equal(refusalOf({ oldKeyProof: rotationProofOf(key, noIat) }), 'client_proof_invalid', 'the old key\'s with no iat');
    assert.equal(refusalOf({ newKeyProof: rotationProofOf(next, noIat) }), 'client_proof_invalid', 'the new key\'s with no iat');
    for (const [what, over] of [
        ['another htu', { htu: `https://evil.example.test${target}` }], ['a query in htu', { htu: `${ORIGIN}${target}?x=1` }], ['past its window', { iat: IAT - 66 }], ['a day past it', { iat: IAT - 86_400 }], ['ahead of it', { iat: IAT + 6 }], ['another bearer', { bearer: `gbs_${'B'.repeat(43)}` }],
        ['another new key', { newThumbprint: thief.thumbprint }], ['another method', { method: 'PUT' }],
    ] as const) {
        const changed = { ...object, ...over };
        assert.equal(refusalOf({ oldKeyProof: rotationProofOf(key, changed), newKeyProof: rotationProofOf(next, changed) }), over === undefined ? 'accepted' : 'client_proof_stale', what);
    }
    assert.equal(refusalOf({ oldKeyProof: rotationProofOf(key, { ...object, iat: IAT - 1 }) }), 'client_proof_stale', 'two proofs of two objects');
    // A captured old proof toward the thief's key: it names the honest new key, and rotates to no other.
    assert.equal(refusalOf({ newClientKey: thief.jwk, newKeyProof: rotationProofOf(thief, { ...object, newThumbprint: thief.thumbprint }) }), 'client_proof_stale');
    // The thief's own old proof reads: it verifies with its own key, and the statement, conditioned on it, writes nothing.
    const stolen = verifyRotationProofs({ ...body, oldKeyProof: rotationProofOf(thief, object) }, rotation, ORIGINS, NOW);
    assert.deepEqual(stolen, { ok: true, oldThumbprint: thief.thumbprint, newKey: next.jwk, newThumbprint: next.thumbprint });
});

test('a proof\'s typ keeps it from being read as another: each form refuses the others\', and a signature is over the bytes it came with', () => {
    assert.deepEqual(verdictOf(signedCompact(key, { alg: 'ES256', jwk: key.jwk, typ: EXCHANGE_PROOF_TYP }, { htm: 'POST', htu: `${ORIGIN}${TARGET}`, iat: IAT, ath: sha256Base64url(BEARER), hh: effectHeadersDigest(effect), bh: sha256Base64url('{"a":1}') })), { ok: false, refusal: 'client_proof_invalid' });
    const form = { typ: REQUEST_PROOF_TYP, carriesKey: true, required: { htm: 'method', htu: 'url', iat: 'instant', ath: 'digest', hh: 'digest' }, optional: { bh: 'digest' } } as const;
    const read = readSignedProof(requestProofOf(key, honest), form);
    assert.ok(read.ok);
    assert.ok(signedProofVerifies(read, key.jwk));
    assert.ok(!signedProofVerifies(read, thief.jwk));
    assert.ok(!signedProofVerifies(read, { ...key.jwk, x: key.jwk.y }), 'a key off the curve verifies nothing');
    // A deep payload is refused by its members, before anything that recurses reads it.
    const deep = `{"htm":${'{"a":'.repeat(20_000)}1${'}'.repeat(20_000)}}`;
    assert.deepEqual(readSignedProof(signedCompact(key, { alg: 'ES256', jwk: key.jwk, typ: REQUEST_PROOF_TYP }, deep), form), { ok: false, why: 'malformed' });
});

test('the commitment: its bytes, what a nonce of no commitment and one of another key answer, and the salt that is part of it', () => {
    const salt = Uint8Array.from({ length: 16 }, (_, i) => i);
    assert.equal(Buffer.from(commitmentBytes('abc', salt)).toString('latin1'), `10:gb/1/nonce3:abc16:${Buffer.from(salt).toString('latin1')}`);
    const nonce = nonceCommitment(key.thumbprint, salt);
    assert.match(nonce, /^gbk1\.[A-Za-z0-9_-]{43}$/);
    assert.equal(commitmentRefusal(nonce, key.thumbprint, salt), null);
    assert.equal(commitmentRefusal(nonce, thief.thumbprint, salt), 'exchange_key_unbound', 'another key');
    assert.equal(commitmentRefusal(nonce, key.thumbprint, Uint8Array.from({ length: 16 }, () => 9)), 'exchange_key_unbound', 'another salt');
    for (const [what, none] of [
        ['no nonce', undefined], ['a nonce of a flow that commits to nothing', 'n-0S6_WzA2Mj'], ['the prefix alone', 'gbk1.'], ['a short digest', 'gbk1.abc'], ['another version', `gbk2.${nonce.slice(5)}`],
        ['padded', `${nonce}=`], ['a second spelling of its 32 bytes, an unused bit of its last character set', `${nonce.slice(0, -1)}${ALPHABET[ALPHABET.indexOf(nonce.at(-1) as string) + 1]}`],
    ] as const) assert.equal(commitmentRefusal(none, key.thumbprint, salt), 'exchange_key_required', what);
    assert.equal(isNonceCommitment(`gbk1.${encodeBase64url(new Uint8Array(32))}`), true);
});

test('htu: the origins held to their form at the composition, the comparison byte for byte, every form that is not canonical compared equal to nothing', () => {
    assert.deepEqual(configuredOrigins(ORIGINS), ORIGINS);
    assert.throws(() => configuredOrigins([]), OriginConfigurationError);
    for (const origin of ['https://api.example.test:443', 'https://API.example.test', 'HTTPS://api.example.test', 'https://api.example.test.', 'http://api.example.test', 'https://api.example.test/', 'https://api.example.test?x', 'https://api.example.test?', 'https://api.example.test#f', 'https://u:p@api.example.test', 'api.example.test', '', 'https://127.1', 'https://a.example/b/../c', 'https://a.example/b/', 'https://a.example:0443', 'https://a.example:99999']) {
        assert.notEqual(originProblem(origin), null, origin);
        assert.throws(() => configuredOrigins([ORIGIN, origin]), OriginConfigurationError, origin);
    }
    for (const origin of ['https://127.0.0.1:18443', 'https://a.example:8443', 'https://a.example/prefix', 'https://[::1]:8443']) assert.equal(originProblem(origin), null, origin);
    const target = '/v1/projects/p/search';
    assert.ok(htuNames(`${ORIGIN}${target}`, ORIGINS, target));
    assert.ok(htuNames(`${ALIAS}${target}`, ORIGINS, target), 'a listed alias');
    for (const [what, htu] of [
        ['the default port', `https://api.example.test:443${target}`], ['the host in uppercase', `https://API.EXAMPLE.TEST${target}`], ['the scheme in uppercase', `HTTPS://api.example.test${target}`],
        ['a trailing dot', `https://api.example.test.${target}`], ['http', `http://api.example.test${target}`], ['the path in uppercase', `${ORIGIN}/V1/projects/p/search`], ['a query', `${ORIGIN}${target}?x=1`], ['a fragment', `${ORIGIN}${target}#f`],
        ['an alias not listed', `https://api.us.example.test${target}`], ['no text', 7],
    ] as const) assert.equal(htuNames(htu, ORIGINS, target), false, what);
    assert.ok(htuNames(`${ORIGIN}${target}?x=1`, ORIGINS, `${target}?x=1`), 'a request proof\'s query in both');
    assert.equal(htuNamesWithNoQuery(`${ORIGIN}${target}?`, ORIGINS, `${target}?`), false, 'a route with no query takes none, in both');
});

test('an envelope\'s protected segment past its bound is refused before it is decoded; the largest honest shape, and its margin, are read', (t) => {
    const { publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const { kty, crv, x, y } = publicKey.export({ format: 'jwk' });
    const header = (over: Record<string, unknown>) => Buffer.from(canonicalHeaderJson({
        typ: 'gb-sealed+jwe', cty: 'application/json', alg: 'ECDH-ES', enc: 'A256GCM', v: 1, epk: { kty, crv, x, y }, kid: 'A'.repeat(43), ws: `prj_${'f'.repeat(24)}`,
        sid: 'a'.repeat(64), op: 'search', ph: 'create', mid: '00000000-0000-4000-8000-000000000000', iat: 1, exp: 2, ...over,
    }), 'utf8').toString('base64url');
    const rest = `..${Buffer.alloc(12).toString('base64url')}.AA.${Buffer.alloc(16).toString('base64url')}`;
    const largest = header({ sp: Array.from({ length: ENVELOPE_MAX_SPACES }, (_, i) => `space_${String(i).padStart(24, 'f')}`) });
    assert.ok(readEnvelope(`${largest}${rest}`).ok, 'the largest honest shape');
    assert.ok(largest.length * 2 <= ENVELOPE_PROTECTED_MAX_CHARACTERS, 'twice it fits');
    // A header padded to the bound by a member no format names: at the bound it is decoded and parsed, then refused by its form; past it,
    // refused unparsed.
    const pad = (characters: number) => {
        const empty = header({ sp: [`space_${'0'.repeat(24)}`], pad: '' }).length;
        return header({ sp: [`space_${'0'.repeat(24)}`], pad: 'x'.repeat(Math.floor((characters - empty) * 3 / 4)) });
    };
    const parsed = t.mock.method(JSON, 'parse');
    assert.deepEqual(readEnvelope(`${pad(ENVELOPE_PROTECTED_MAX_CHARACTERS)}${rest}`), { ok: false, code: 'envelope_malformed' }, 'at its bound, by its form');
    assert.equal(parsed.mock.callCount(), 1, 'at its bound: decoded and parsed');
    assert.deepEqual(readEnvelope(`${pad(ENVELOPE_PROTECTED_MAX_CHARACTERS + 8)}${rest}`), { ok: false, code: 'envelope_malformed' }, 'past it');
    assert.equal(parsed.mock.callCount(), 1, 'past it: refused unparsed');
    parsed.mock.restore();
    // What it is for: brackets the parser would build whole, before any credential.
    const brackets = Buffer.from(`${'['.repeat(100_000)}${']'.repeat(100_000)}`, 'utf8').toString('base64url');
    assert.deepEqual(readEnvelope(`${brackets}${rest}`), { ok: false, code: 'envelope_malformed' });
    // A stranger's body of segments is read by its dots, and makes no string of each: a split held about 90 MiB of heap for 10 MiB of them.
    const split = t.mock.method(String.prototype, 'split');
    for (const segments of ['abc.'.repeat(1_000), 'a.b.c.d', 'a..c.d.e.f', '....', '']) assert.deepEqual(readEnvelope(segments), { ok: false, code: 'envelope_malformed' }, segments.slice(0, 16));
    assert.equal(split.mock.calls.filter((call) => String(call.this).startsWith('abc.')).length, 0, 'no split of it');
    assert.ok(readEnvelope(`${largest}${rest}`).ok, 'the control: five segments read as they stand');
});

test('a fragment is named by no `htu`, the target and the proof both holding it: never the fragment', () => {
    const origin = 'https://api.example.test';
    assert.ok(htuNames(`${origin}/v1/sessions`, [origin], '/v1/sessions'), 'the control');
    for (const target of ['/v1/sessions#f', '/v1/sessions#']) assert.ok(!htuNames(`${origin}${target}`, [origin], target), target);
});
