// The masker's certificates, GET /v1/masker/certificates, through the real boundary on the harness's public listener: no credential
// and no statement, the document the composition is handed served as its bytes with their ETag, made once; what it serves the
// surface's schema takes and the client's anchor verifies, each key for its use; and a document of another shape refused when the
// route is made, never at a request.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomUUID } from 'node:crypto';
import { compileAnchor, memoryAnchorState, verifyCertificate, type CertificateDocument, type Use } from '../../../../packages/anchor/src/index.ts';
import { certify, mintTestAnchor, signRevocation, type TestAnchor } from '../../../../packages/anchor/src/testing/testAnchor.ts';
import { envelopeProof, generateReplyKey, sealEnvelope } from '../../../../packages/client/src/index.ts';
import { projectIdOf, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { canonical } from '../../../../packages/surface/src/index.ts';
import { Certificates } from '../../../../packages/surface/src/schemas/oauth.ts';
import { CertificatesRefused, createMaskerCertificatesRoute } from './certificatesRoute.ts';
import { ORIGIN, startHarness, type Harness } from './testing/harness.ts';

let h: Harness;
let anchor: TestAnchor;
let document: CertificateDocument;
const NOW_S = 1_800_000_000;

/** A TEST certificate of a fresh key of each use, from a test anchor's main root. */
function certificates(root: TestAnchor['principal']): Record<Use, string> {
    const terms = (use: Use) => ({ env: 'dev' as const, use, ver: 1, nbf: NOW_S - 86_400, exp: NOW_S + 90 * 86_400 });
    return {
        'ingress-p256': certify(root, generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey, terms('ingress-p256')),
        'reply-sign-p256': certify(root, generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey, terms('reply-sign-p256')),
    };
}

before(async () => {
    anchor = mintTestAnchor();
    const certs = certificates(anchor.principal);
    // A revocation of another root: what the document carries, which the client accepts or refuses on its own anchor.
    document = { certificates: [certs['ingress-p256'], certs['reply-sign-p256']], rootRevocations: [signRevocation(anchor.recovery, mintTestAnchor().principal.kid)] };
    h = await startHarness({ relay: {}, maskerCertificates: document });
});
after(async () => { await h?.close(); });

test('served with no credential and no statement: the document as it was given, its ETag the SHA-256 of its bytes, the same bytes at each request', async () => {
    const relay = h.relay!;
    const before = relay.counts();
    h.log.clear();
    const first = await h.request('GET', '/v1/masker/certificates');
    const second = await h.request('GET', '/v1/masker/certificates');
    assert.equal(first.status, 200);
    assert.deepEqual(first.body, document);
    assert.equal(first.headers.get('etag'), second.headers.get('etag'));
    assert.deepEqual(second.body, first.body);
    assert.deepEqual([h.log.statements(), relay.counts().roundTrips - before.roundTrips, relay.counts().connections - before.connections], [[], 0, 0], 'no statement, no round trip');
});

test('the ETag is the SHA-256 of the bytes served, the document\'s canonical JSON, in base64url and quoted', async () => {
    const answer = await h.request('GET', '/v1/masker/certificates');
    const bytes = Buffer.from(canonical(document as unknown as Parameters<typeof canonical>[0]), 'utf8');
    assert.equal(answer.headers.get('etag'), `"${createHash('sha256').update(bytes).digest('base64url')}"`);
    assert.equal(answer.headers.get('content-type')?.split(';')[0], 'application/json');
});

test('what it serves the surface\'s schema takes, and the client\'s anchor verifies, each certificate for its key\'s use; a document of another shape, an object, the schema refuses', async () => {
    const served = (await h.request('GET', '/v1/masker/certificates')).body as CertificateDocument;
    assert.ok(Certificates.safeParse(served).success);
    assert.ok(!Certificates.safeParse({ certificates: [{ typ: 'gbkey/1' }] }).success);
    const compiled = compileAnchor(anchor.spec);
    const state = memoryAnchorState();
    const uses: Use[] = ['ingress-p256', 'reply-sign-p256'];
    served.certificates.forEach((certificate, index) => {
        const key = verifyCertificate(compiled, state, certificate, { env: 'dev', use: uses[index] as Use, now: NOW_S });
        assert.equal(key.use, uses[index]);
    });
    // The control: another anchor's client refuses the same certificates; the core vouches for nothing it carries.
    assert.throws(() => verifyCertificate(compileAnchor(mintTestAnchor().spec), memoryAnchorState(), served.certificates[0], { env: 'dev', use: 'ingress-p256', now: NOW_S }));
});

// @lesson -- red with the composition handing its sealed routes no kid of the certificates it serves (application.ts, servedIngressKids): an
// envelope sealed to another key would reach the credential's statement and the masker before its client heard of the rotation.
test('an envelope sealed to an ingress key the served certificates do not certify is 400 ingress_key_rotated at the composition\'s sealed ingest, before any statement', async () => {
    const session = await h.signIn('TEST-sealer');
    const stranger = await generateReplyKey();
    const [project, space, idempotencyKey] = [projectIdOf('sealer'), spaceIdOf('notes'), randomUUID()];
    const target = `/v1/projects/${project}/spaces/${space}/memories`;
    const envelope = await sealEnvelope({
        ingressKey: { kid: stranger.thumbprint, jwk: stranger.publicJwk }, workspace: project, spaces: [space], bearer: session.bearer, operation: 'ingest',
        consent: { mode: 'masked' }, idempotencyKey, iat: Math.floor(h.clock.now() / 1000), payload: JSON.stringify({ memoryId: randomUUID(), content: 'TEST' }),
    });
    const proof = await envelopeProof(session.key, envelope, { origin: ORIGIN, target });
    h.log.clear();
    const reply = await h.request('POST', target, {
        headers: { authorization: `Bearer ${session.bearer}`, 'content-type': 'application/jose', 'idempotency-key': idempotencyKey, 'gb-envelope-proof': proof }, rawBody: envelope,
    });
    assert.deepEqual([reply.status, (reply.body as { code?: string }).code, h.answered.at(-1)?.outcome], [400, 'ingress_key_rotated', { refusal: 'ingress_key_unknown' }], JSON.stringify(reply.body));
    assert.deepEqual(h.log.statements(), [], 'no statement');
});

test('a document of another shape is refused when the route is made, never at a request: a certificate as an object, a revocation among the certificates, a certificate among the revocations, a member besides, no certificate', () => {
    const [certificate] = document.certificates as string[];
    const revocation = (document.rootRevocations as string[])[0];
    for (const [why, odd] of [
        ['a certificate as an object', { certificates: [{ typ: 'gbkey/1' }] }],
        ['a revocation among the certificates', { certificates: [revocation] }],
        ['a certificate among the revocations', { certificates: [certificate], rootRevocations: [certificate] }],
        ['a text of no gbkey/1', { certificates: ['a.b'] }],
        ['a member besides', { certificates: [certificate], keys: [] }],
        ['no certificate', { certificates: [] }],
        ['revocations not a list', { certificates: [certificate], rootRevocations: revocation }],
        ['no document', null],
    ] as const) {
        assert.throws(() => createMaskerCertificatesRoute({ document: odd as unknown as CertificateDocument }), CertificatesRefused, why);
    }
    // The control: a document of its shape, one certificate and no revocation, is served.
    assert.doesNotThrow(() => createMaskerCertificatesRoute({ document: { certificates: [certificate] } }));
});
