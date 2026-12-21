// The test roots' tool, run in this process: the file it writes says TEST MATERIAL in its name and in its first member,
// is its owner's alone and never written over; its reader refuses a file that does not say so both ways; a certificate
// it signs is one the verifier accepts, valid 90 days by default; the revocation it signs stops the anchor; and the
// command line does the three. Time is the test's, given to the tool, never read from the clock.

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AnchorRefused, USES, acceptRevocation, compileAnchor, memoryAnchorState, parseCertificate, verifyCertificate } from '../index.ts';
import { DEFAULT_VALIDITY_DAYS, TEST_ANCHOR_FILE, TEST_MATERIAL_WARNING, certifyPublicKey, main, mintTestAnchorFile, readTestAnchor, revokeMainRoot } from './testRoots.ts';

const NOW = 1_800_000_000;
const DAY = 86_400;
const dirs: string[] = [];
after(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});
function sandbox(): string {
    const dir = mkdtempSync(join(tmpdir(), 'gbkey-test-anchor-'));
    dirs.push(dir);
    return dir;
}
const p256 = () => generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey.export({ format: 'jwk' });
const p384 = () => generateKeyPairSync('ec', { namedCurve: 'P-384' }).publicKey.export({ format: 'jwk' });
const refusal = (run: () => unknown): string => {
    try {
        run();
        return 'accepted';
    } catch (error) {
        if (error instanceof AnchorRefused) return error.code;
        throw error;
    }
};

test('mint writes one file, named and headed TEST MATERIAL, its owner\'s alone, and never over an earlier one', () => {
    const dir = sandbox();
    const { path, anchor } = mintTestAnchorFile(dir);
    assert.equal(path, join(dir, TEST_ANCHOR_FILE));
    assert.match(TEST_ANCHOR_FILE, /TEST-MATERIAL/);
    assert.equal(statSync(path).mode & 0o777, 0o600);
    const text = readFileSync(path, 'utf8');
    const file = JSON.parse(text) as Record<string, unknown>;
    assert.equal(Object.keys(file)[0], 'warning');
    assert.equal(file.warning, TEST_MATERIAL_WARNING);
    assert.match(TEST_MATERIAL_WARNING, /^TEST MATERIAL ONLY/);
    assert.deepEqual(file.spec, anchor.spec);
    assert.throws(() => mintTestAnchorFile(dir), /EEXIST/);
    assert.equal(readFileSync(path, 'utf8'), text, 'the first file, as it was');
});

test('the reader takes back the roots it wrote, and refuses a file that does not say TEST MATERIAL in its name and in its content', () => {
    const dir = sandbox();
    const { path, anchor } = mintTestAnchorFile(dir);
    const read = readTestAnchor(path);
    assert.deepEqual([read.principal.kid, read.recovery.kid, read.spec], [anchor.principal.kid, anchor.recovery.kid, anchor.spec]);
    const renamed = join(dir, 'gbkey-test-anchor.json');
    copyFileSync(path, renamed);
    assert.throws(() => readTestAnchor(renamed), /named gbkey-test-anchor\.TEST-MATERIAL\.json/);
    const other = sandbox();
    const unmarked = { ...JSON.parse(readFileSync(path, 'utf8')), warning: 'anchor' };
    writeFileSync(join(other, TEST_ANCHOR_FILE), JSON.stringify(unmarked));
    assert.throws(() => readTestAnchor(join(other, TEST_ANCHOR_FILE)), /does not say it is a test anchor/);
});

test('a certificate it signs is accepted by the verifier, valid 90 days by default and as long as asked otherwise', () => {
    const { anchor } = mintTestAnchorFile(sandbox());
    const compiled = compileAnchor(anchor.spec);
    for (const use of USES) {
        const certificate = certifyPublicKey(anchor, p256(), { env: 'dev', use, ver: 1, nbf: NOW });
        const verified = verifyCertificate(compiled, memoryAnchorState(), certificate, { env: 'dev', use, now: NOW });
        assert.equal(verified.exp - verified.nbf, DEFAULT_VALIDITY_DAYS[use] * DAY, use);
        assert.equal(verified.issuer, anchor.principal.kid);
    }
    assert.deepEqual(DEFAULT_VALIDITY_DAYS, { 'ingress-p256': 90, 'reply-sign-p256': 90 });
    const short = parseCertificate(certifyPublicKey(anchor, p256(), { env: 'staging', use: 'ingress-p256', ver: 4, minVer: 3, nbf: NOW, days: 30, replaces: null })).body;
    assert.deepEqual([short.exp - short.nbf, short.ver, short.min_ver], [30 * DAY, 4, 3]);
    // A key of another kind than P-256 is refused before anything is signed.
    assert.throws(() => certifyPublicKey(anchor, p384(), { env: 'dev', use: 'ingress-p256', ver: 1, nbf: NOW }), /no key of gbkey\/1 is a EC P-384/);
});

test('the revocation it signs is accepted, and the anchor\'s certificates are refused after it', () => {
    const { anchor } = mintTestAnchorFile(sandbox());
    const compiled = compileAnchor(anchor.spec);
    const state = memoryAnchorState();
    const certificate = certifyPublicKey(anchor, p256(), { env: 'dev', use: 'ingress-p256', ver: 1, nbf: NOW });
    assert.equal(refusal(() => verifyCertificate(compiled, state, certificate, { env: 'dev', use: 'ingress-p256', now: NOW })), 'accepted');
    assert.deepEqual(acceptRevocation(compiled, state, revokeMainRoot(anchor)), { revoked: anchor.principal.kid });
    assert.equal(refusal(() => verifyCertificate(compiled, state, certificate, { env: 'dev', use: 'ingress-p256', now: NOW })), 'anchor_root_revoked');
});

test('the command line mints, certifies and revokes, its --nbf from the clock it is given', () => {
    const dir = sandbox();
    const out: string[] = [];
    const write = (text: string) => { out.push(text); };
    main(['mint', dir], () => NOW, write);
    const path = out[0].trim();
    assert.equal(path, join(dir, TEST_ANCHOR_FILE));
    const jwkFile = join(dir, 'key.json');
    writeFileSync(jwkFile, JSON.stringify(p256()));
    main(['certify', path, jwkFile, '--env', 'dev', '--use', 'reply-sign-p256', '--ver', '2'], () => NOW, write);
    const anchor = readTestAnchor(path);
    const key = verifyCertificate(compileAnchor(anchor.spec), memoryAnchorState(), out[1].trim(), { env: 'dev', use: 'reply-sign-p256', now: NOW });
    assert.deepEqual([key.nbf, key.exp, key.ver, key.minVer], [NOW, NOW + 90 * DAY, 2, 2]);
    main(['certify', path, jwkFile, '--env', 'dev', '--use', 'reply-sign-p256', '--ver', '3', '--nbf', String(NOW + 5), '--days', '7'], () => NOW, write);
    assert.deepEqual([parseCertificate(out[2].trim()).body.nbf, parseCertificate(out[2].trim()).body.exp], [NOW + 5, NOW + 5 + 7 * DAY]);
    main(['revoke', path], () => NOW, write);
    assert.deepEqual(acceptRevocation(compileAnchor(anchor.spec), memoryAnchorState(), out[3].trim()), { revoked: anchor.principal.kid });
    assert.throws(() => main(['certify', path, jwkFile, '--env', 'dev', '--use', 'reply-sign-p256'], () => NOW, write), /--ver is an integer/);
    assert.throws(() => main(['sign'], () => NOW, write), /^TypeError: usage/);
    assert.equal(out.length, 4);
});
