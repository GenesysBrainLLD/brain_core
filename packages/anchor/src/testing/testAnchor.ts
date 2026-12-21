// TEST MATERIAL ONLY. Roots, certificates and revocations minted here are made fresh by each call, held in memory, and
// never a production key: a production root lives offline, in a hardware token, and is made at a ceremony, never here.
// The suites of the anchor and of the masker's custody sign with these, and the vectors' fixed roots are written with them.

import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import {
    CERTIFICATE_TYPE, REVOCATION_TYPE, canonicalJson, encodeBase64url, thumbprint,
    type CertificateBody, type EcPublicJwk, type Env, type Use,
} from '../gbkey.ts';
import type { AnchorSpec } from '../verify.ts';

/** A test root: its kid, its public JWK and its private key. */
export type TestRoot = { readonly kid: string; readonly jwk: EcPublicJwk; readonly privateKey: KeyObject };

/** The public JWK of a P-256 key, its RFC 7638 members alone. */
export function jwkOf(publicKey: KeyObject): EcPublicJwk {
    const j = publicKey.export({ format: 'jwk' });
    if (j.kty === 'EC' && j.crv === 'P-256') return { kty: 'EC', crv: 'P-256', x: j.x as string, y: j.y as string };
    throw new TypeError(`no key of gbkey/1 is a ${String(j.kty)} ${String(j.crv)}`);
}

/** A fresh test root, P-256. */
export function mintTestRoot(): TestRoot {
    const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const jwk = jwkOf(publicKey);
    return { kid: thumbprint(jwk), jwk, privateKey };
}

/** A test anchor: a main root, a recovery root, and the spec a test release compiles. */
export type TestAnchor = { readonly principal: TestRoot; readonly recovery: TestRoot; readonly spec: AnchorSpec };

export function mintTestAnchor(extra: Pick<AnchorSpec, 'floors' | 'revoked'> = {}): TestAnchor {
    const principal = mintTestRoot();
    const recovery = mintTestRoot();
    return {
        principal, recovery,
        spec: { principal: [{ kid: principal.kid, jwk: principal.jwk }], recovery: [{ kid: recovery.kid, jwk: recovery.jwk }], ...extra },
    };
}

/** Any bytes, signed by a root as a certificate is: for the vectors a verifier must refuse. */
export function signPayload(root: TestRoot, payload: Uint8Array): string {
    const signature = sign('sha256', payload, { key: root.privateKey, dsaEncoding: 'ieee-p1363' });
    return `${encodeBase64url(payload)}.${encodeBase64url(new Uint8Array(signature))}`;
}

/** A certificate of a body, signed by a root, its typ and iss written here. */
export function signCertificate(root: TestRoot, body: Omit<CertificateBody, 'typ' | 'iss'>): string {
    return signPayload(root, new Uint8Array(Buffer.from(canonicalJson({ ...body, typ: CERTIFICATE_TYPE, iss: root.kid }), 'utf8')));
}

/** A main root's revocation, signed by a root (a recovery root, for one a verifier accepts). */
export function signRevocation(root: TestRoot, revokes: string): string {
    return signPayload(root, new Uint8Array(Buffer.from(canonicalJson({ typ: REVOCATION_TYPE, iss: root.kid, revokes }), 'utf8')));
}

/** What a certificate of a key needs besides the key. */
export type CertificateTerms = {
    readonly env: Env;
    readonly use: Use;
    readonly ver: number;
    readonly minVer?: number;
    readonly nbf: number;
    readonly exp: number;
    readonly replaces?: string | null;
};

/** The certificate of a public key, its kid and pub computed from the key. */
export function certify(root: TestRoot, publicKey: KeyObject, terms: CertificateTerms): string {
    const pub = jwkOf(publicKey);
    return signCertificate(root, {
        env: terms.env, use: terms.use, kid: thumbprint(pub), pub, ver: terms.ver, min_ver: terms.minVer ?? terms.ver,
        nbf: terms.nbf, exp: terms.exp, replaces: terms.replaces ?? null,
    });
}
