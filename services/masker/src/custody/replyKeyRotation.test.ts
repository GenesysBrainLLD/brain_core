// The reply-signing key's rotation, seen from both sides: the masker's ring signs with the key in service
// (currentReplySigner), and a client's directory (packages/anchor/src/replyKeys.ts) takes a reply's kid -- a kid it holds,
// with no fetch; the new key after a rotation, by rereading the certificates once; a kid no certificate names, refused
// with no reread within the interval of the last, and by one past it. The reply's own format (gbreply/1) is not this
// suite's: the bytes signed here stand for a head, and what is held is that the key a client verifies with is the one the
// masker signed with.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import {
    AnchorRefused, REREAD_INTERVAL_S, ReplyKeyDirectory, compileAnchor, memoryAnchorState, thumbprint, type CertificateDocument, type EcPublicJwk,
} from '../../../../packages/anchor/src/index.ts';
import { jwkOf, mintTestAnchor } from '../../../../packages/anchor/src/testing/testAnchor.ts';
import { startCustody } from './start.ts';
import { NOW_S, manualClock, storeOf, testMaterial } from './testing/material.ts';

const HEAD = new TextEncoder().encode('a head of gbreply/1 stands here');

function verifies(signature: Uint8Array, pub: EcPublicJwk): boolean {
    return verify('sha256', HEAD, { key: createPublicKey({ key: pub, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, signature);
}

test('the reply-signing key\'s rotation: a held kid with no fetch, the new kid by one reread, an unknown kid refused with none within its interval and by one past it', async () => {
    const anchor = mintTestAnchor();
    const clock = manualClock();
    const before = testMaterial(anchor);
    const masker1 = await startCustody({ store: storeOf(before.text), anchor: anchor.spec, clock });

    // The client: the release's anchor, its state, and the core's GET /v1/masker/certificates as the fetch it is given.
    let served: CertificateDocument = { certificates: before.document.certificates };
    let fetches = 0;
    const directory = new ReplyKeyDirectory(compileAnchor(anchor.spec), memoryAnchorState(), 'dev', () => { fetches += 1; return served; });
    directory.add(served, NOW_S);

    const signer1 = masker1.currentReplySigner();
    const key1 = await directory.resolve(signer1.kid, NOW_S);
    assert.equal(fetches, 0, 'a kid the client holds: no fetch');
    assert.ok(verifies(signer1.sign(HEAD), key1.pub), 'the key the client verifies with is the one the masker signed with');

    // The rotation: a new reply-signing key, its certificate version 2, the old one still certified; the new one signs.
    const after = testMaterial(anchor, {
        inService: { 'reply-sign-p256': 2 },
        terms: (key, i) => (key.use === 'reply-sign-p256' && i === 1 ? { ver: 2, minVer: 1 } : {}),
    });
    const masker2 = await startCustody({ store: storeOf(after.text), anchor: anchor.spec, clock });
    served = { certificates: after.document.certificates };
    const signer2 = masker2.currentReplySigner();
    assert.notEqual(signer2.kid, signer1.kid);
    const signature2 = signer2.sign(HEAD);

    const key2 = await directory.resolve(signer2.kid, NOW_S);
    assert.equal(fetches, 1, 'a new kid: the certificates reread once');
    assert.equal(key2.ver, 2);
    assert.ok(verifies(signature2, key2.pub));
    assert.ok(!verifies(signature2, key1.pub), 'a reply of the new key does not verify under the old one');
    assert.equal((await directory.resolve(signer1.kid, NOW_S)).kid, signer1.kid, 'the old key, still certified, still resolves');
    assert.equal(fetches, 1, 'with no fetch');

    // A kid no certificate names: refused, with no reread within the interval of the rotation's, and by one past it.
    const stranger = thumbprint(jwkOf(generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey));
    const refused = (e: unknown) => e instanceof AnchorRefused && e.code === 'reply_signing_key_unknown';
    await assert.rejects(directory.resolve(stranger, NOW_S), refused);
    assert.equal(fetches, 1, 'within the interval: no reread');
    await assert.rejects(directory.resolve(stranger, NOW_S + REREAD_INTERVAL_S), refused);
    assert.equal(fetches, 2, 'past it: one reread for the unknown kid, and only one');
});
