// A TLS identity as both services' starts judge it (settingFiles.ts), held to what a real handshake of this Node does with the same
// files: each chain the judgment refuses, a handshake refuses too, its server's chain verified by its client and its client's by its
// server, and each chain the judgment takes, both handshakes take. The judgment names the file at fault and why; the handshake, that it failed.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs, { closeSync, mkdtempSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';
import tls from 'node:tls';
import { X509Certificate, generateKeyPairSync } from 'node:crypto';
import { SettingRefused, heldToItsHandshake, judgedFile, tlsIdentity } from './settingFiles.ts';
import { keyPem, testIdentity, type CertificateTerms, type TestIdentity } from './testing/certificates.ts';

const NAME = 'genesysbrain-masker';
const [CERT, KEY, CA] = ['TEST_CERT_FILE', 'TEST_KEY_FILE', 'TEST_CA_FILE'];

const pem = (identities: readonly TestIdentity[]): string => identities.map(({ certificate }) => certificate).join('');

let files = 0;

/** The judgment of a chain, its leaf's key beside it, and of its authorities, none for a listener's, its clients asking for `host`, then its own handshake: taken, or the setting refused and why. */
async function judged(dir: string, chain: readonly TestIdentity[], authorities: readonly TestIdentity[] | null, host = NAME): Promise<string> {
    const at = (text: string) => {
        files += 1;
        const path = join(dir, String(files));
        writeFileSync(path, text, { mode: 0o600 });
        return path;
    };
    const cert = { setting: CERT, path: at(pem(chain)) };
    const key = { setting: KEY, path: at(keyPem(chain[0]!)) };
    try {
        await heldToItsHandshake(authorities === null ? tlsIdentity({ cert, key }, host) : tlsIdentity({ cert, key, ca: { setting: CA, path: at(pem(authorities)) } }, NAME), CERT);
        return 'taken';
    } catch (error) {
        assert.ok(error instanceof SettingRefused, String(error));
        return `${error.setting} ${error.reason}`;
    }
}

/** A handshake of TLS 1.3 on the loopback, the chain presented by its server to a client, or by a client to its server, that holds `roots`. */
async function handshake(chain: readonly TestIdentity[], roots: readonly TestIdentity[], side: 'server' | 'client'): Promise<'taken' | 'refused'> {
    const other = testIdentity({ commonName: 'TEST the other end' });
    const presented = { key: keyPem(chain[0]!), cert: pem(chain) };
    // A chain that holds a key under the security level is refused by the context that would present it, before any handshake.
    let server: tls.Server;
    try {
        server = tls.createServer({
            minVersion: 'TLSv1.3', ...(side === 'server' ? presented : { key: keyPem(other), cert: other.certificate, ca: pem(roots), requestCert: true, rejectUnauthorized: true }),
        });
    } catch {
        return 'refused';
    }
    const served = new Promise<'taken' | 'refused'>((resolve) => {
        server.on('secureConnection', (socket) => { socket.destroy(); resolve('taken'); });
        server.on('tlsClientError', () => resolve('refused'));
    });
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    const { port } = server.address() as { readonly port: number };
    let client: tls.TLSSocket;
    try {
        client = tls.connect({
            host: '127.0.0.1', port, minVersion: 'TLSv1.3', checkServerIdentity: () => undefined,
            ...(side === 'server' ? { ca: pem(roots) } : { ...presented, rejectUnauthorized: false }),
        });
    } catch {
        await new Promise<void>((resolve) => { server.close(() => resolve()); });
        return 'refused';
    }
    const connected = new Promise<'taken' | 'refused'>((resolve) => {
        client.once('secureConnect', () => resolve('taken'));
        client.on('error', () => resolve('refused'));
    });
    const outcome = await (side === 'server' ? connected : served);
    client.destroy();
    await new Promise<void>((resolve) => { server.close(() => resolve()); });
    return outcome;
}

const root = testIdentity({ commonName: 'TEST root' });
const between = testIdentity({ commonName: 'TEST authority between', issuer: root, authority: true });
const leaf = testIdentity({ commonName: NAME, issuer: between });
const rsaRoot = testIdentity({ commonName: 'TEST root of RSA', key: 'rsa' });
const p224 = () => generateKeyPairSync('ec', { namedCurve: 'P-224' }).privateKey;

/** A leaf and the issuer of `terms` between it and `top`. */
const under = (top: TestIdentity, terms: Omit<CertificateTerms, 'issuer'>): readonly TestIdentity[] => {
    const issuer = testIdentity({ ...terms, issuer: top });
    return [testIdentity({ commonName: NAME, issuer }), issuer];
};

/**
 * Each case judged as expected, and both handshakes of its files taken where it is taken, refused where it is refused -- or, a chain of one
 * end's use alone, refused where it presents itself as the other end, which a channel's identity is too.
 */
async function heldToTheHandshake(cases: ReadonlyArray<readonly [string, readonly TestIdentity[], readonly TestIdentity[], string, ('server' | 'client')?]>, roots: 'channel' | 'listener'): Promise<void> {
    const dir = mkdtempSync(join(tmpdir(), 'gb-chains-'));
    try {
        for (const [what, chain, authorities, expected, refusedAs] of cases) {
            assert.equal(await judged(dir, chain, roots === 'channel' ? authorities : null), expected, what);
            for (const side of ['server', 'client'] as const) {
                const held = expected === 'taken' || (refusedAs !== undefined && refusedAs !== side) ? 'taken' : 'refused';
                assert.equal(await handshake(chain, authorities, side), held, `${what}: the ${side}'s chain, at the handshake`);
            }
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

test('@lesson a channel\'s chain as a handshake takes it: its leaf and its authority between, its root in the authority file; the root in both files, or renewed in its certificate file, its name and key the same; the authority between in the authority file beside its root; a root that signed itself with SHA-1, whose own signature no handshake verifies; signatures of RSA-PSS over SHA-256; a root of RSA\'s 2000 bits, within the security level', async () => {
    const rootOfSha1 = testIdentity({ commonName: 'TEST root of SHA-1', digest: 'sha1' });
    const renewed = testIdentity({ commonName: root.commonName, key: root.key, notBefore: '210101000000Z' });
    const root2000 = testIdentity({ commonName: 'TEST root of 2000 bits', key: 'rsa', rsaBits: 2000 });
    await heldToTheHandshake([
        ['a leaf, its authority between, its root', [leaf, between], [root], 'taken'],
        ['the root in both files', [leaf, between, root], [root], 'taken'],
        ['the root renewed in the certificate file', [leaf, between, renewed], [root], 'taken'],
        ['the authority between in the authority file', [leaf], [between, root], 'taken'],
        ['a root that signed itself with SHA-1', under(rootOfSha1, { commonName: 'TEST between', authority: true }), [rootOfSha1], 'taken'],
        ['an authority between signed with RSA-PSS over SHA-256', under(rsaRoot, { commonName: 'TEST between of PSS', authority: true, pss: 'sha256' }), [rsaRoot], 'taken'],
        ['a root of an RSA key of 2000 bits, within the security level', under(root2000, { commonName: 'TEST between', authority: true }), [root2000], 'taken'],
    ], 'channel');
});

test('@lesson a channel\'s chain a handshake refuses, refused by the file at fault: an issuer that says it is no authority, or whose key usage signs no certificate; the authority file of the authority between alone; a signature made with SHA-1 or MD5, a leaf\'s, its authority between\'s, one of the authority file\'s, RSA-PSS\'s among them, its parameters naming no digest, its certificate\'s length in a long form; an RSA key of 1024 bits, a root\'s or an authority between\'s; a link its issuer did not sign, by its name or by its key; a leaf no root of the authority file\'s issued, or its file\'s root another\'s; a certificate out of its dates; and what no check names, refused by the start\'s own handshake: a root renewed as no authority before the root, a path length exceeded, a leaf of one end\'s use alone, an extension no stack knows, a curve no TLS 1.3 scheme signs with', async () => {
    const sha1Between = testIdentity({ commonName: 'TEST between of SHA-1', issuer: root, authority: true, digest: 'sha1' });
    const underSha1 = testIdentity({ commonName: NAME, issuer: sha1Between });
    const rootOfNoAuthority = testIdentity({ commonName: 'TEST root of no authority', authority: false, signsCertificates: true });
    const rsaBetween = testIdentity({ commonName: 'TEST between of RSA', issuer: root, authority: true, key: 'rsa' });
    const weakRoot = testIdentity({ commonName: 'TEST root of 1024 bits', key: 'rsa', rsaBits: 1024 });
    const dsa160 = generateKeyPairSync('dsa', { modulusLength: 2048, divisorLength: 160 }).privateKey;
    const renewedNoAuthority = testIdentity({ commonName: root.commonName, key: root.key, notBefore: '210101000000Z', authority: false, signsCertificates: true });
    const rootOfNoPath = testIdentity({ commonName: 'TEST root of no path', pathLength: 0 });
    const otherRoot = testIdentity({ commonName: 'TEST another root' });
    const later = testIdentity({ commonName: 'TEST later root', notBefore: '480101000000Z', notAfter: '490101000000Z' });
    await heldToTheHandshake([
        ['an issuer that says it is no authority', under(root, { commonName: 'TEST no authority', signsCertificates: true }), [root], `${CERT} not_an_authority`],
        ['an authority whose key usage signs no certificate', under(root, { commonName: 'TEST signs none', authority: true, signsCertificates: false }), [root], `${CERT} not_an_authority`],
        ['a root that is no authority', under(rootOfNoAuthority, { commonName: 'TEST between', authority: true }), [rootOfNoAuthority], `${CERT} refused_by_handshake`],
        ['the authority between alone', [leaf], [between], `${CA} no_root`],
        ['the authority between alone, in both files', [leaf, between], [between], `${CA} no_root`],
        ['a leaf signed with SHA-1', [testIdentity({ commonName: NAME, issuer: between, digest: 'sha1' }), between], [root], `${CERT} weak_signature`],
        ['an authority between signed with SHA-1', [underSha1, sha1Between], [root], `${CERT} weak_signature`],
        ['an authority between signed with SHA-1, in the authority file', [underSha1], [sha1Between, root], `${CA} weak_signature`],
        ['a leaf signed with MD5', [testIdentity({ commonName: NAME, issuer: rsaBetween, digest: 'md5' }), rsaBetween], [root], `${CERT} weak_signature`],
        ['an authority between signed with RSA-PSS, its parameters naming no digest: SHA-1', under(rsaRoot, { commonName: 'TEST between of PSS', authority: true, pss: 'default' }), [rsaRoot], `${CERT} weak_signature`],
        ['a leaf signed with RSA-PSS over SHA-1', [testIdentity({ commonName: NAME, issuer: rsaBetween, pss: 'sha1' }), rsaBetween], [root], `${CERT} weak_signature`],
        ['a leaf signed with RSA-PSS over MD5', [testIdentity({ commonName: NAME, issuer: rsaBetween, pss: 'md5' }), rsaBetween], [root], `${CERT} weak_signature`],
        ['a root of an RSA key of 1024 bits', under(weakRoot, { commonName: 'TEST between', authority: true }), [weakRoot], `${CA} weak_key`],
        ['an authority between of an RSA key of 1024 bits', under(root, { commonName: 'TEST between of 1024 bits', authority: true, key: 'rsa', rsaBits: 1024 }), [root], `${CERT} weak_key`],
        ['an authority between of a DSA key, its divisor of 160 bits', under(root, { commonName: 'TEST between of DSA', authority: true, key: dsa160 }), [root], `${CERT} weak_key`],
        ['an authority between signed with RSA-PSS over SHA-1, its length in a long form', under(rsaRoot, { commonName: 'TEST between of PSS', authority: true, pss: 'sha1', longLength: true }), [rsaRoot], `${CERT} weak_signature`],
        ['the root renewed in the authority file as no authority, before the root', [leaf, between, root], [renewedNoAuthority, root], `${CERT} refused_by_handshake`],
        ['a root whose path length allows no authority between', under(rootOfNoPath, { commonName: 'TEST between', authority: true }), [rootOfNoPath], `${CERT} refused_by_handshake`],
        ['a leaf for servers alone, the channel\'s ends being clients too', [testIdentity({ commonName: NAME, issuer: between, usage: 'serverAuth' }), between], [root], `${CERT} refused_by_handshake`, 'client'],
        ['a leaf with an extension no stack knows, critical', [testIdentity({ commonName: NAME, issuer: between, critical: '1.3.6.1.4.1.32473.1' }), between], [root], `${CERT} refused_by_handshake`],
        ['a leaf of a curve of 224 bits, no TLS 1.3 scheme signing with it', [testIdentity({ commonName: NAME, issuer: between, key: p224() }), between], [root], `${CERT} refused_by_handshake`],
        ['its issuer\'s name, another key', [leaf, testIdentity({ commonName: between.commonName, issuer: root, authority: true })], [root], `${CERT} not_a_chain`],
        ['its issuer\'s key, another name', [leaf, testIdentity({ commonName: 'TEST another name', issuer: root, authority: true, key: between.key })], [root], `${CERT} not_a_chain`],
        ['a leaf the root did not issue', [leaf], [root], `${CA} another_authority`],
        ['a chain to another root', [leaf, between], [otherRoot], `${CA} another_authority`],
        ['a root of its own, not the authority file\'s', [leaf, between, root], [otherRoot], `${CA} another_authority`],
        ['an authority between expired', under(root, { commonName: 'TEST expired', authority: true, notBefore: '200101000000Z', notAfter: '210101000000Z' }), [root], `${CERT} expired`],
        ['a root not yet valid', under(later, { commonName: 'TEST between', authority: true }), [later], `${CA} not_yet_valid`],
    ], 'channel');
});

test('@lesson a listener\'s chain, its clients holding their own roots and no authority file naming one: checked as a channel\'s but for its root -- a leaf its root issued, or its authority between beside it, a chain to a root of SHA-1, taken; an issuer no authority, a signature of SHA-1, a link its issuer did not sign, refused; a leaf of a curve no TLS 1.3 scheme signs with, refused by its own handshake, completed unverified', async () => {
    const direct = testIdentity({ commonName: NAME, issuer: root });
    const rootOfSha1 = testIdentity({ commonName: 'TEST root of SHA-1', digest: 'sha1' });
    const underRootOfSha1 = under(rootOfSha1, { commonName: 'TEST between', authority: true });
    await heldToTheHandshake([
        ['a leaf its root issued', [direct], [root], 'taken'],
        ['a leaf and its authority between', [leaf, between], [root], 'taken'],
        ['a chain to a root of SHA-1, the root in the file', [...underRootOfSha1, rootOfSha1], [rootOfSha1], 'taken'],
        ['an issuer that says it is no authority', under(root, { commonName: 'TEST no authority', signsCertificates: true }), [root], `${CERT} not_an_authority`],
        ['a leaf its root signed with SHA-1', [testIdentity({ commonName: NAME, issuer: root, digest: 'sha1' })], [root], `${CERT} weak_signature`],
        ['its issuer\'s name, another key', [leaf, testIdentity({ commonName: between.commonName, issuer: root, authority: true })], [root], `${CERT} not_a_chain`],
        ['a leaf of a curve of 224 bits, no TLS 1.3 scheme signing with it', [testIdentity({ commonName: NAME, issuer: root, key: p224() })], [root], `${CERT} refused_by_handshake`],
    ], 'listener');
});

// @lesson -- red with a chain judged by more than the handshake its peers make (settingFiles.ts, chainOf, checkChain and weakPss): a
// certificate no link needs refused not_a_chain, the old root beside its renewal expired, a root of no basicConstraints not_an_authority,
// RSA-PSS's parameters in BER weak_signature. The real handshake, both ways, the oracle of each.
test('@lesson a channel\'s chain the handshake its peers make takes is taken: a certificate after the chain, which no link needs; a root past its dates beside its renewal, either first; a root of no basicConstraints, its key usage signing certificates; RSA-PSS over SHA-256, its parameters in BER, of an indefinite length or of a long one; and over SHA-1 in those forms still refused, weak_signature', async () => {
    const elsewhere = testIdentity({ commonName: 'TEST a root no link needs' });
    const old = testIdentity({ commonName: root.commonName, key: root.key, notBefore: '190101000000Z', notAfter: '200601000000Z' });
    const bare = testIdentity({ commonName: 'TEST root of no basicConstraints', noBasicConstraints: true, signsCertificates: true });
    const pss = (digest: 'sha256' | 'sha1', pssBer: 'indefinite' | 'long') => under(rsaRoot, { commonName: 'TEST between of PSS', authority: true, pss: digest, pssBer });
    await heldToTheHandshake([
        ['a certificate after the chain', [leaf, between, elsewhere], [root], 'taken'],
        ['a root past its dates before its renewal', [leaf, between], [old, root], 'taken'],
        ['a root past its dates after its renewal', [leaf, between], [root, old], 'taken'],
        ['a root of no basicConstraints', under(bare, { commonName: 'TEST between', authority: true }), [bare], 'taken'],
        ['RSA-PSS over SHA-256, its parameters of an indefinite length', pss('sha256', 'indefinite'), [rsaRoot], 'taken'],
        ['RSA-PSS over SHA-256, its parameters of a long length', pss('sha256', 'long'), [rsaRoot], 'taken'],
        ['RSA-PSS over SHA-1, its parameters of an indefinite length', pss('sha1', 'indefinite'), [rsaRoot], `${CERT} weak_signature`],
        ['RSA-PSS over SHA-1, its parameters of a long length', pss('sha1', 'long'), [rsaRoot], `${CERT} weak_signature`],
    ], 'channel');
});

// @lesson -- red with the listener's own handshake completed unverified (settingFiles.ts, heldToItsHandshake), or with a curve written out
// taken (checkChain, explicitCurve): a listener that starts, which a verifying client refuses. Each case's verdict the oracle's: a client
// that verifies the chain by its root, as a client of the edge does.
test('@lesson a listener\'s chain judged as a verifying client judges it, from its chain\'s top: a leaf whose curve its parameters write out, its root its issuer or its authority between, refused, explicit_curve; a leaf for clients alone, or with an extension no stack knows, critical, refused by its own handshake; a certificate after the chain, and the same leaves of a named curve, taken', async () => {
    const explicit = (issuer: TestIdentity) => testIdentity({ commonName: NAME, issuer, explicitCurve: true });
    await heldToTheHandshake([
        ['a leaf of a named curve, its root its issuer', [testIdentity({ commonName: NAME, issuer: root })], [root], 'taken'],
        ['a leaf of a named curve, under its authority between', [leaf, between], [root], 'taken'],
        ['a leaf whose curve is written out, its root its issuer', [explicit(root)], [root], `${CERT} explicit_curve`],
        ['a leaf whose curve is written out, under its authority between', [explicit(between), between], [root], `${CERT} explicit_curve`],
        ['a leaf for clients alone, its root its issuer', [testIdentity({ commonName: NAME, issuer: root, usage: 'clientAuth' })], [root], `${CERT} refused_by_handshake`, 'server'],
        ['a leaf for clients alone, under its authority between', [testIdentity({ commonName: NAME, issuer: between, usage: 'clientAuth' }), between], [root], `${CERT} refused_by_handshake`, 'server'],
        ['a leaf with an extension no stack knows, critical', [testIdentity({ commonName: NAME, issuer: between, critical: '1.3.6.1.4.1.32473.1' }), between], [root], `${CERT} refused_by_handshake`],
        ['a certificate after the chain', [leaf, between, testIdentity({ commonName: 'TEST a root no link needs' })], [root], 'taken'],
    ], 'listener');
});

// @lesson -- red with a name compared as written (settingFiles.ts, named), a root known by its own signature (isRoot), the leaf its authority
// file holds held to a link's checks (checkChain, the anchor), a BER the walk gives up on taken (elementAt), or a signature on a listener's
// top judged by its digest's name alone (signatureRefused). The real handshake, both ways, the oracle of each.
test('@lesson a chain read as the handshake reads it: on a channel, an issuer\'s name written in another case, with other spaces, in pieces or after an empty set, which it compares as one, a root whose own signature is another key\'s, which none verifies, and the leaf its authority file holds, signed by itself with SHA-1, of a curve written out or by another key, the anchor itself, taken; on a listener\'s top, which no handshake of its own verifies, RSA-PSS over SHA-1 and a curve written out, their certificate\'s body of a long length, SHA-1 named by another OpenSSL takes for it, a trailer but 1, a signature by a key of RSA\'s 1024 or 1800 bits or of P-192, and a top naming itself its issuer that no handshake takes for a root, refused; SHA-256 named by its RSA signature\'s OID, taken; parameters nested past what the walk reads, refused, malformed', async () => {
    const lower = testIdentity({ commonName: NAME, issuer: between, issuedAs: between.commonName.toLowerCase() });
    const spaced = testIdentity({ commonName: NAME, issuer: between, issuedAs: ` ${between.commonName.replaceAll(' ', '  ')} ` });
    const rollover = testIdentity({ commonName: 'TEST root signed by another key', signedBy: generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey });
    const trustedSha1 = testIdentity({ commonName: NAME, digest: 'sha1', signsBoth: true });
    const trustedExplicit = testIdentity({ commonName: NAME, explicitCurve: true, signsBoth: true });
    const pinned = testIdentity({ commonName: NAME, signedBy: generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey, signsBoth: true });
    // An issuer's name as its bytes write it: a common name of pieces, or an empty set of attributes before it (lengths under 128).
    const tlv = (tag: number, ...parts: Buffer[]) => Buffer.concat([Buffer.of(tag, Buffer.concat(parts).length), ...parts]);
    const commonName = Buffer.of(0x06, 0x03, 0x55, 0x04, 0x03);
    const pieces = Buffer.concat([Buffer.of(0x2c, 0x80), tlv(0x04, Buffer.from('TEST')), tlv(0x04, Buffer.from(' authority between')), Buffer.of(0, 0)]);
    const inPieces = testIdentity({ commonName: NAME, issuer: between, issuerName: tlv(0x30, tlv(0x31, tlv(0x30, commonName, pieces))) });
    const afterEmpty = testIdentity({ commonName: NAME, issuer: between, issuerName: tlv(0x30, tlv(0x31), tlv(0x31, tlv(0x30, commonName, tlv(0x0c, Buffer.from(between.commonName))))) });
    await heldToTheHandshake([
        ['its issuer\'s name in another case', [lower, between], [root], 'taken'],
        ['its issuer\'s name with other spaces', [spaced, between], [root], 'taken'],
        ['its issuer\'s name a string in pieces', [inPieces, between], [root], 'taken'],
        ['its issuer\'s name after an empty set of attributes', [afterEmpty, between], [root], 'taken'],
        ['a root whose own signature is another key\'s', under(rollover, { commonName: 'TEST between', authority: true }), [rollover], 'taken'],
        ['the leaf its authority file holds, signed by itself with SHA-1', [trustedSha1], [trustedSha1], 'taken'],
        ['the leaf its authority file holds, of a curve written out', [trustedExplicit], [trustedExplicit], 'taken'],
        ['the leaf its authority file holds, naming itself its issuer, signed by another key', [pinned], [pinned], 'taken'],
    ], 'channel');
    const rsa1024 = testIdentity({ commonName: 'TEST root of RSA\'s 1024 bits', key: 'rsa', rsaBits: 1024 });
    const rsa1800 = testIdentity({ commonName: 'TEST root of RSA\'s 1800 bits', key: 'rsa', rsaBits: 1800 });
    const p192 = testIdentity({ commonName: 'TEST root of P-192', key: generateKeyPairSync('ec', { namedCurve: 'prime192v1' }).privateKey });
    // A top naming itself its issuer, which no handshake takes for a root: of another kind of key than its signer's, or its authority's key id another.
    const old = testIdentity({ commonName: 'TEST old root', key: 'rsa' });
    const ofAnotherKind = testIdentity({ commonName: old.commonName, signedBy: old.key, digest: 'sha1', authority: true });
    const ofAnotherId = testIdentity({ commonName: old.commonName, key: 'rsa', signedBy: old.key, digest: 'sha1', authority: true, keyId: Buffer.of(1, 1, 1, 1), authorityKeyId: Buffer.of(2, 2, 2, 2) });
    await heldToTheHandshake([
        ['a top of RSA-PSS over SHA-1, its body of a long length', under(rsaRoot, { commonName: 'TEST between of PSS', authority: true, pss: 'sha1', longLength: true }), [rsaRoot], `${CERT} weak_signature`],
        ['a leaf whose curve is written out, its body of a long length', [testIdentity({ commonName: NAME, issuer: root, explicitCurve: true, longLength: true })], [root], `${CERT} explicit_curve`],
        ['a top a key of RSA\'s 1024 bits signed', under(rsa1024, { commonName: 'TEST between', authority: true }), [rsa1024], `${CERT} weak_key`],
        ['a top of RSA-PSS over SHA-1, named by the OID of sha1WithRSAEncryption', under(rsaRoot, { commonName: 'TEST between of PSS', authority: true, pss: 'sha1', pssHashId: '1.2.840.113549.1.1.5' }), [rsaRoot], `${CERT} weak_signature`],
        ['a top whose RSA-PSS parameters nest past what the walk reads', under(rsaRoot, { commonName: 'TEST between of PSS', authority: true, pss: 'sha256', pssBer: 'nested' }), [rsaRoot], `${CERT} malformed`],
        ['a top a key of RSA\'s 1800 bits signed', under(rsa1800, { commonName: 'TEST between', authority: true }), [rsa1800], `${CERT} weak_key`],
        ['a top a key of P-192 signed', under(p192, { commonName: 'TEST between', authority: true }), [p192], `${CERT} weak_key`],
        ['a top of RSA-PSS, its trailer 2', under(rsaRoot, { commonName: 'TEST between of PSS', authority: true, pss: 'sha256', pssTrailer: 2 }), [rsaRoot], `${CERT} weak_signature`],
        ['a top of RSA-PSS over SHA-256, named by the OID of sha256WithRSAEncryption', under(rsaRoot, { commonName: 'TEST between of PSS', authority: true, pss: 'sha256', pssHashId: '1.2.840.113549.1.1.11' }), [rsaRoot], 'taken'],
        ['a top naming itself its issuer, of another kind than its signer\'s, signed with SHA-1', [testIdentity({ commonName: NAME, issuer: ofAnotherKind }), ofAnotherKind], [old], `${CERT} weak_signature`],
        ['a top naming itself its issuer, its authority\'s key id another, signed with SHA-1', [testIdentity({ commonName: NAME, issuer: ofAnotherId }), ofAnotherId], [old], `${CERT} weak_signature`],
    ], 'listener');
});

// @lesson -- red with a listener's leaf taken for any host (settingFiles.ts, tlsIdentity): an edge whose every client refuses its leaf.
// The oracle, the check of a verifying client of this Node, by the host it asks for.
test('@lesson a listener\'s leaf is held to the host its clients ask for, as a verifying client holds it: a name its leaf names, the host\'s final dot aside, or its common name where it names none, and an address it names, taken; another name or address, or a name of an empty label, refused, another_service', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gb-hosts-'));
    try {
        const cases = [
            ['its name', { dnsName: 'localhost' }, 'localhost'], ['another name', { dnsName: 'elsewhere.example' }, 'localhost'],
            ['its common name, no name beside it', {}, NAME], ['another common name', {}, 'localhost'],
            ['its address', { ipAddress: '127.0.0.1' }, '127.0.0.1'], ['another address', { ipAddress: '127.0.0.1' }, '127.0.0.2'],
            ['an address for a name', { dnsName: 'localhost' }, '127.0.0.1'],
            ['its name, the host ending in a dot', { dnsName: 'localhost' }, 'localhost.'], ['a name of an empty label', { dnsName: 'bad..example.com' }, 'bad..example.com'],
        ] as const;
        for (const [what, terms, host] of cases) {
            const served = testIdentity({ commonName: NAME, issuer: root, ...terms });
            const client = tls.checkServerIdentity(host, new X509Certificate(served.certificate).toLegacyObject()) === undefined ? 'taken' : `${CERT} another_service`;
            assert.equal(await judged(dir, [served], null, host), client, what);
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

// @lesson -- red with a secret's ACL unread on macOS (settingFiles.ts, aclOf), or its list read of another file than the one opened
// (judgedFile, the inode): a secret another user reads through an entry of its ACL, its mode its owner's alone, taken. On Linux the
// mode carries the ACL's mask in its group's bits, and the mode's check refuses it.
test('@lesson a secret another may read through an ACL is refused, exposed: on macOS an entry that allows a group, everyone or another user, its mode 0600 all the same; its owner\'s own entry, and one that denies, taken; another file put at its path once its ACL is listed, and an ACL its owner may not list, refused unreadable; on Linux an entry for another user, which the mode\'s group\'s bits carry as the ACL\'s mask', { skip: process.platform === 'darwin' || process.platform === 'linux' ? false : 'an ACL of macOS or of Linux' }, (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'gb-acl-'));
    let files = 0;
    const secret = (entry?: string) => {
        files += 1;
        const path = join(dir, String(files));
        writeFileSync(path, 'a secret', { mode: 0o600 });
        if (entry !== undefined) execFileSync(process.platform === 'darwin' ? '/bin/chmod' : 'setfacl', process.platform === 'darwin' ? ['+a', entry, path] : ['-m', entry, path]);
        return path;
    };
    const judged = (path: string) => {
        try {
            closeSync(judgedFile('TEST_SECRET_FILE', path, 'secret')!);
            return 'taken';
        } catch (error) {
            assert.ok(error instanceof SettingRefused, String(error));
            return error.reason;
        }
    };
    try {
        if (process.platform === 'darwin') {
            const own = `user:${userInfo().username}`;
            assert.deepEqual([secret(), secret(`${own} allow read`), secret('everyone deny delete'), secret('group:staff allow read'), secret('everyone allow read'),
                secret('user:nobody allow read,write')].map(judged), ['taken', 'taken', 'taken', 'exposed', 'exposed', 'exposed']);
            assert.equal(statSync(secret('group:staff allow read')).mode & 0o777, 0o600, 'the mode says nothing of it');
            // A file its ACL lets its group read put at the path between its list and its open: the list names another file, refused.
            const listed = secret();
            const swapped = secret('group:staff allow read');
            const open = fs.openSync;
            t.mock.method(fs, 'openSync', (...args: Parameters<typeof fs.openSync>) => {
                if (args[0] === listed) renameSync(swapped, listed);
                return open(...args);
            });
            assert.equal(judged(listed), 'unreadable');
            t.mock.restoreAll();
            // An ACL its owner may not list, which lets its group read it: its list unread, refused.
            const hidden = secret('group:staff allow read');
            execFileSync('/bin/chmod', ['+a', 'everyone deny readsecurity', hidden]);
            assert.equal(judged(hidden), 'unreadable');
        } else {
            const path = secret('u:65534:r');
            assert.equal(statSync(path).mode & 0o070, 0o040, 'the ACL\'s mask, in the group\'s bits');
            assert.deepEqual([judged(secret()), judged(path)], ['taken', 'exposed']);
        }
    } finally {
        // The entries taken off first, one that denies a deletion among them.
        if (process.platform === 'darwin') execFileSync('/bin/chmod', ['-R', '-N', dir]);
        rmSync(dir, { recursive: true, force: true });
    }
});
