// TEST MATERIAL ONLY. X.509 certificates for the suites of the internal channel, the core's and the masker's, here because both reach this package and neither the other's tree: written in DER by hand and signed with node:crypto (RFC 5280, the fields a TLS stack reads; ECDSA with
// SHA-256 on P-256 unless a suite asks for another digest or an RSA key): node:crypto reads certificates and writes none, no package is reached, and starting openssl for it would make each suite's material a process. Each key is
// made by a call and held in the suite's memory, unless a suite hands another certificate's. Validities are fixed dates, never a clock's: TLS reads the machine's own, and these stand far on either side of any run.

import { constants, createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';

const sequence = (...parts: readonly Buffer[]) => tlv(0x30, Buffer.concat(parts));
const set = (...parts: readonly Buffer[]) => tlv(0x31, Buffer.concat(parts));

function lengthOf(n: number): Buffer {
    if (n < 0x80) return Buffer.of(n);
    const bytes: number[] = [];
    for (let rest = n; rest > 0; rest >>>= 8) bytes.unshift(rest & 0xff);
    return Buffer.of(0x80 | bytes.length, ...bytes);
}

function tlv(tag: number, content: Buffer): Buffer {
    return Buffer.concat([Buffer.of(tag), lengthOf(content.length), content]);
}

/** A SEQUENCE whose length takes five bytes, its first a zero. */
const longForm = (content: Buffer) => Buffer.concat([Buffer.of(0x30, 0x85, 0, content.length >>> 24, (content.length >>> 16) & 0xff, (content.length >>> 8) & 0xff, content.length & 0xff), content]);

function oid(dotted: string): Buffer {
    const [a, b, ...rest] = dotted.split('.').map(Number) as [number, number, ...number[]];
    const bytes = [40 * a + b];
    for (const arc of rest) {
        const groups = [arc & 0x7f];
        for (let n = arc >>> 7; n > 0; n >>>= 7) groups.unshift((n & 0x7f) | 0x80);
        bytes.push(...groups);
    }
    return tlv(0x06, Buffer.from(bytes));
}

function integer(bytes: Buffer): Buffer {
    return tlv(0x02, bytes[0]! >= 0x80 ? Buffer.concat([Buffer.of(0), bytes]) : bytes);
}

const name = (commonName: string) => sequence(set(sequence(oid('2.5.4.3'), tlv(0x0c, Buffer.from(commonName, 'utf8')))));
/** UTCTime: years up to 2049. */
const utc = (date: string) => tlv(0x17, Buffer.from(date, 'ascii'));
const extension = (id: string, critical: boolean, value: Buffer) => sequence(oid(id), ...(critical ? [tlv(0x01, Buffer.of(0xff))] : []), tlv(0x04, value));

export type Digest = 'sha256' | 'sha1' | 'md5';

/** The OIDs of the digests, as RSASSA-PSS's parameters name them (RFC 4055), and the salt each signs with, its own length. */
const DIGEST_IDS: Readonly<Record<Digest, readonly [string, number]>> = { sha256: ['2.16.840.1.101.3.4.2.1', 32], sha1: ['1.3.14.3.2.26', 20], md5: ['1.2.840.113549.2.5', 16] };

/**
 * A SEQUENCE in a form BER allows and DER does not: its length indefinite, ended by two zeros, or long where a short one fits; or, `nested`,
 * its content within 1001 SEQUENCEs of indefinite lengths, each within the one before, past what a start's walk reads.
 */
const berSequence = (form: 'indefinite' | 'long' | 'nested', content: Buffer): Buffer => (form === 'nested'
    ? Array.from({ length: 1001 }).reduce<Buffer>((inner) => berSequence('indefinite', inner), content) : form === 'indefinite'
        ? Buffer.concat([Buffer.of(0x30, 0x80), content, Buffer.of(0, 0)]) : Buffer.concat([Buffer.of(0x30, 0x81, content.length), content]));

/**
 * RSASSA-PSS over a digest, its parameters naming it, or naming it by `hashId`, MGF1 over it, its salt and a `trailer`, in DER or in a form of BER;
 * or, `default`, naming none: SHA-1 with a salt of 20.
 */
function pssAlgorithm(pss: Digest | 'default', ber?: 'indefinite' | 'long' | 'nested', hashId?: string, trailer?: number): Buffer {
    if (pss === 'default') return sequence(oid('1.2.840.113549.1.1.10'), sequence());
    const [id, salt] = DIGEST_IDS[pss];
    const named = hashId ?? id;
    const members = Buffer.concat([tlv(0xa0, sequence(oid(named))), tlv(0xa1, sequence(oid('1.2.840.113549.1.1.8'), sequence(oid(named)))), tlv(0xa2, integer(Buffer.of(salt))),
        ...(trailer === undefined ? [] : [tlv(0xa3, integer(Buffer.of(trailer)))])]);
    return sequence(oid('1.2.840.113549.1.1.10'), ber === undefined ? tlv(0x30, members) : berSequence(ber, members));
}

/** The algorithm a signature names, by its signer's key and its digest: ECDSA's and DSA's with no parameters, RSA's with a NULL. */
const SIGNATURES: Readonly<Record<'ec' | 'rsa' | 'dsa', Partial<Record<Digest, Buffer>>>> = {
    ec: { sha256: sequence(oid('1.2.840.10045.4.3.2')), sha1: sequence(oid('1.2.840.10045.4.1')) },
    dsa: { sha256: sequence(oid('2.16.840.1.101.3.4.3.2')) },
    rsa: Object.fromEntries(([['sha256', '11'], ['sha1', '5'], ['md5', '4']] as const).map(([digest, arc]) => [digest, sequence(oid(`1.2.840.113549.1.1.${arc}`), tlv(0x05, Buffer.alloc(0)))])),
};

export type TestIdentity = { readonly commonName: string; readonly key: KeyObject; readonly certificate: string };

export type CertificateTerms = {
    readonly commonName: string;
    /** The authority that signs it; none signs itself, as a root. */
    readonly issuer?: TestIdentity;
    /** Whether it says it is an authority (basicConstraints): one that signs itself does, one issued does not, unless told. */
    readonly authority?: boolean;
    /** Whether its key usage signs certificates (keyCertSign and cRLSign) or alone signs (digitalSignature): as it is an authority, unless told. */
    readonly signsCertificates?: boolean;
    /** Its key usage signing certificates and signing as well: a leaf its peers trust as itself. */
    readonly signsBoth?: true;
    /** What its issuer signs it with: SHA-256 unless told. */
    readonly digest?: Digest;
    /** Whether its issuer, an RSA key's, signs it with RSASSA-PSS over `digest`, or over SHA-1 with no parameter named, `default`. */
    readonly pss?: Digest | 'default';
    /** Those parameters in a form of BER: their length indefinite, or long where a short one fits. */
    readonly pssBer?: 'indefinite' | 'long' | 'nested';
    /** The OID its RSASSA-PSS parameters name their digest by, where another than the digest's own: one OpenSSL takes for it. */
    readonly pssHashId?: string;
    /** Whether it says nothing of being an authority: no basicConstraints at all. */
    readonly noBasicConstraints?: true;
    /** Whether its key, a P-256 one made by the call, writes its curve out in its parameters rather than name it. */
    readonly explicitCurve?: true;
    /** Its key: a P-256 one made by the call unless told, an RSA one made by the call, of 2048 bits unless told, or one handed, another certificate's. */
    readonly key?: KeyObject | 'rsa';
    readonly rsaBits?: number;
    readonly notBefore?: string;
    readonly notAfter?: string;
    /** A name the peer verifies a server by. */
    readonly dnsName?: string;
    /** An IPv4 address the peer verifies a server by. */
    readonly ipAddress?: string;
    /** Its issuer's common name as it writes it, where it writes it otherwise than its issuer does: another case, other spaces. */
    readonly issuedAs?: string;
    /** The key that signs it in place of its issuer's, or of its own where it names itself its issuer. */
    readonly signedBy?: KeyObject;
    /** Its issuer's name as its bytes write it, in place of its issuer's common name. */
    readonly issuerName?: Buffer;
    /** Its own key's id and its authority's, as their extensions write them. */
    readonly keyId?: Buffer;
    readonly authorityKeyId?: Buffer;
    /** The trailer field its RSASSA-PSS parameters write, where they write one. */
    readonly pssTrailer?: number;
    /** An authority's path length: how many authorities may stand below it. */
    readonly pathLength?: number;
    /** The one use its extended key usage names, where it names one. */
    readonly usage?: 'serverAuth' | 'clientAuth';
    /** An extension no stack knows, by its OID, marked critical. */
    readonly critical?: string;
    /** Its body's length written in a long form of five bytes, which BER allows and DER does not. */
    readonly longLength?: boolean;
};

/** Valid across any run of these suites. */
const FROM = '200101000000Z';
const TO = '490101000000Z';

/** A key and its certificate, an authority's when it signs itself. */
export function testIdentity(terms: CertificateTerms): TestIdentity {
    const explicit = terms.explicitCurve === true ? generateKeyPairSync('ec', {
        namedCurve: 'P-256', paramEncoding: 'explicit', publicKeyEncoding: { type: 'spki', format: 'der' }, privateKeyEncoding: { type: 'pkcs8', format: 'der' },
    }) : null;
    const privateKey = explicit !== null ? createPrivateKey({ key: explicit.privateKey, format: 'der', type: 'pkcs8' })
        : terms.key === 'rsa' ? generateKeyPairSync('rsa', { modulusLength: terms.rsaBits ?? 2048 }).privateKey : terms.key ?? generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey;
    const spki = explicit?.publicKey ?? createPublicKey(privateKey).export({ type: 'spki', format: 'der' });
    const authority = terms.authority ?? terms.issuer === undefined;
    const extensions = [
        ...(terms.noBasicConstraints === true ? []
            : [extension('2.5.29.19', true, sequence(...(authority ? [tlv(0x01, Buffer.of(0xff))] : []), ...(terms.pathLength === undefined ? [] : [integer(Buffer.of(terms.pathLength))])))]),
        // keyCertSign and cRLSign, digitalSignature beside them, or digitalSignature alone.
        extension('2.5.29.15', true, terms.signsBoth === true ? tlv(0x03, Buffer.of(1, 0x86)) : terms.signsCertificates ?? authority ? tlv(0x03, Buffer.of(1, 0x06)) : tlv(0x03, Buffer.of(7, 0x80))),
        ...(terms.dnsName === undefined ? [] : [extension('2.5.29.17', false, sequence(tlv(0x82, Buffer.from(terms.dnsName, 'ascii'))))]),
        ...(terms.ipAddress === undefined ? [] : [extension('2.5.29.17', false, sequence(tlv(0x87, Buffer.from(terms.ipAddress.split('.').map(Number)))))]),
        ...(terms.usage === undefined ? [] : [extension('2.5.29.37', false, sequence(oid(terms.usage === 'serverAuth' ? '1.3.6.1.5.5.7.3.1' : '1.3.6.1.5.5.7.3.2')))]),
        ...(terms.critical === undefined ? [] : [extension(terms.critical, true, tlv(0x05, Buffer.alloc(0)))]),
        ...(terms.keyId === undefined ? [] : [extension('2.5.29.14', false, tlv(0x04, terms.keyId))]),
        ...(terms.authorityKeyId === undefined ? [] : [extension('2.5.29.35', false, sequence(tlv(0x80, terms.authorityKeyId)))]),
    ];
    // Positive, and in its fewest bytes: a first byte of 0 before a byte under 0x80 is no DER, and TLS refuses the certificate, one time in 256.
    // Its name's beside its key's, so that two certificates of one key are two serials.
    const serial = createHash('sha256').update(spki).update(terms.commonName).digest().subarray(0, 16);
    serial[0] = (serial[0]! & 0x3f) | 0x40;
    const signer = terms.signedBy ?? terms.issuer?.key ?? privateKey;
    const digest = terms.pss === undefined ? terms.digest ?? 'sha256' : terms.pss === 'default' ? 'sha1' : terms.pss;
    const kind = signer.asymmetricKeyType === 'rsa' ? 'rsa' : signer.asymmetricKeyType === 'dsa' ? 'dsa' : 'ec';
    const algorithm = terms.pss === undefined ? SIGNATURES[kind][digest] : pssAlgorithm(terms.pss, terms.pssBer, terms.pssHashId, terms.pssTrailer);
    if (algorithm === undefined) throw new TypeError(`no ${digest} signature by a ${signer.asymmetricKeyType} key`);
    const body = (...parts: readonly Buffer[]) => (terms.longLength === true ? longForm(Buffer.concat(parts)) : sequence(...parts));
    const tbs = body(
        tlv(0xa0, integer(Buffer.of(2))),
        integer(serial),
        algorithm,
        terms.issuerName ?? name(terms.issuedAs ?? terms.issuer?.commonName ?? terms.commonName),
        sequence(utc(terms.notBefore ?? FROM), utc(terms.notAfter ?? TO)),
        name(terms.commonName),
        spki,
        tlv(0xa3, sequence(...extensions)),
    );
    const signature = terms.pss !== undefined ? sign(digest, tbs, { key: signer, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: DIGEST_IDS[digest][1] })
        : sign(digest, tbs, signer.asymmetricKeyType === 'rsa' ? signer : { key: signer, dsaEncoding: 'der' });
    const der = sequence(tbs, algorithm, tlv(0x03, Buffer.concat([Buffer.of(0), signature])));
    const base64 = der.toString('base64').match(/.{1,64}/g)!.join('\n');
    return { commonName: terms.commonName, key: privateKey, certificate: `-----BEGIN CERTIFICATE-----\n${base64}\n-----END CERTIFICATE-----\n` };
}

/** A key in PEM, as a TLS option takes it. */
export const keyPem = (identity: TestIdentity): string => identity.key.export({ type: 'pkcs8', format: 'pem' }) as string;

/** A service's identity as a TLS option takes it. */
export type TestPeer = { readonly key: string; readonly cert: string };

/** An authority of a suite's own: its certificate, and identities under it by their common name. */
export type TestAuthority = { readonly ca: string; issue(commonName: string): TestPeer };

/** A CA made now and held only by the suite that asked. */
export function testAuthority(commonName = 'TEST channel authority'): TestAuthority {
    const authority = testIdentity({ commonName });
    return Object.freeze({
        ca: authority.certificate,
        issue(name: string): TestPeer {
            const peer = testIdentity({ commonName: name, issuer: authority });
            return Object.freeze({ key: keyPem(peer), cert: peer.certificate });
        },
    });
}
