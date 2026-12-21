// The suites' certificates are what a TLS stack reads, whichever key a run draws.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import { testIdentity } from './certificates.ts';

test('@lesson a serial in its fewest bytes, whatever the key: a leading zero before a byte under 0x80 made one certificate in 256 no DER, a red with no reason', () => {
    const authority = testIdentity({ commonName: 'TEST authority' });
    const issuer = new X509Certificate(authority.certificate);
    assert.equal(issuer.ca, true);
    for (let i = 0; i < 1_024; i++) {
        const certificate = new X509Certificate(testIdentity({ commonName: `TEST ${i}`, issuer: authority, dnsName: 'genesysbrain-masker' }).certificate);
        assert.equal(certificate.serialNumber.length, 32);
        assert.ok(certificate.checkIssued(issuer));
        assert.equal(certificate.ca, false);
    }
    const expired = new X509Certificate(testIdentity({ commonName: 'TEST expired', issuer: authority, notBefore: '200101000000Z', notAfter: '210101000000Z' }).certificate);
    assert.match(expired.validTo, /2021/);
});
