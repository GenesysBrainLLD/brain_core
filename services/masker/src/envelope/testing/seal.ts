// TEST MATERIAL ONLY. An envelope and its detached proof as a client seals them, for the masker's suites: the client's own sealer is packages/client, on
// WebCrypto; this one writes what a suite asks for, a member wrong, a member missing, a key not the masker's, so that each of the refusals can be
// reached alone. Every key here is made by a call and lives in the suite's memory.

import { createCipheriv, createPublicKey, diffieHellman, generateKeyPairSync, randomBytes, randomUUID, sign, type KeyObject } from 'node:crypto';
import { canonicalHeaderJson } from '../../../../../packages/anchor/src/canonicalJson.ts';
import { canonicalJson, encodeBase64url, thumbprint, type EcPublicJwk } from '../../../../../packages/anchor/src/index.ts';
import { ENVELOPE_PROOF_TYP, envelopePlaintext, type EnvelopeOperation } from '../../../../../packages/seal/src/index.ts';
import { concatKdf } from '../../../../../packages/seal/src/index.ts';

export type ClientKey = { readonly privateKey: KeyObject; readonly jwk: EcPublicJwk; readonly kid: string };

/** A header's JSON as a client writes it, canonical; one no canonical form holds -- a member a suite made a boolean or a float -- as JSON writes it. */
const spelled = (canonical: (value: unknown) => string) => (header: Readonly<Record<string, unknown>>): string => {
    try {
        return canonical(header);
    } catch {
        return JSON.stringify(header);
    }
};

const publicJwkOf = (key: KeyObject): EcPublicJwk => {
    const j = key.export({ format: 'jwk' });
    return { kty: 'EC', crv: 'P-256', x: j.x as string, y: j.y as string };
};

/** A client's ES256 key, as the session's row holds its public half. */
export function clientKey(): ClientKey {
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const jwk = publicJwkOf(privateKey);
    return { privateKey, jwk, kid: thumbprint(jwk) };
}

/** The ingress key a suite seals to: the public half of a P-256 key of the masker's secrets, or of one it does not hold. */
export type SealTo = { readonly jwk: EcPublicJwk; readonly kid: string };

export const sealToKey = (key: KeyObject): SealTo => {
    const jwk = publicJwkOf(key);
    return { jwk, kid: thumbprint(jwk) };
};

export type EnvelopeTerms = {
    readonly to: SealTo;
    /** The header's members, over the honest ones; `undefined` takes one away. */
    readonly header?: Readonly<Record<string, unknown>>;
    /** A value written as JSON. */
    readonly payload?: unknown;
    /** The payload's bytes as they stand, padded as a client pads them. */
    readonly raw?: Uint8Array;
    /** The plaintext as it stands, padded or not as a suite writes it: what no client seals. */
    readonly plaintext?: Uint8Array;
    /** The second segment of the compact form, empty but in a suite that asks otherwise. */
    readonly encryptedKey?: string;
    /** The header's JSON as a suite writes it from its members, the canonical form but in a suite that asks for another spelling. */
    readonly spell?: (header: Readonly<Record<string, unknown>>) => string;
};

/** The honest members of an ingest's protected header, for a scope and an instant in seconds. */
export function honestHeader(scope: { readonly ws: string; readonly sp: readonly string[]; readonly sid: string; readonly idk: string; readonly now: number; readonly op?: EnvelopeOperation }): Record<string, unknown> {
    return {
        typ: 'gb-sealed+jwe', cty: 'application/json', alg: 'ECDH-ES', enc: 'A256GCM', v: 1, ws: scope.ws, sp: scope.sp, sid: scope.sid, op: scope.op ?? 'ingest', ph: 'create',
        consent: { mode: 'masked' }, idk: scope.idk, mid: randomUUID(), iat: scope.now, exp: scope.now + 60,
    };
}

/** A compact gbenv/1 envelope sealed to `to`, with a fresh ephemeral key, as RFC 7518 section 4.6 writes it. */
export function sealEnvelope(terms: EnvelopeTerms): string {
    const ephemeral = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const header = Object.fromEntries(Object.entries({ kid: terms.to.kid, epk: publicJwkOf(ephemeral.privateKey), ...terms.header }).filter(([, value]) => value !== undefined));
    const protectedSegment = encodeBase64url(Buffer.from((terms.spell ?? spelled(canonicalHeaderJson))(header), 'utf8'));
    const shared = diffieHellman({ privateKey: ephemeral.privateKey, publicKey: createPublicKey({ key: terms.to.jwk, format: 'jwk' }) });
    const key = concatKdf(new Uint8Array(shared));
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
    cipher.setAAD(Buffer.from(protectedSegment, 'ascii'));
    const clear = terms.plaintext ?? envelopePlaintext(terms.raw ?? Buffer.from(JSON.stringify(terms.payload), 'utf8'));
    const ciphertext = Buffer.concat([cipher.update(clear), cipher.final()]);
    return [protectedSegment, terms.encryptedKey ?? '', encodeBase64url(iv), encodeBase64url(ciphertext), encodeBase64url(cipher.getAuthTag())].join('.');
}

/** The detached proof `<protected>..<signature>` of an envelope's exact bytes, under a client's key: ES256, P1363; its header canonical unless `spell` writes another. */
export function proofOf(envelope: string, client: ClientKey, members: Readonly<Record<string, unknown>> = {}, spell: (header: Readonly<Record<string, unknown>>) => string = spelled(canonicalJson)): string {
    const header = { alg: 'ES256', typ: ENVELOPE_PROOF_TYP, kid: client.kid, htu: 'https://core.example.test/v1/ingest', ...members };
    const protectedSegment = encodeBase64url(Buffer.from(spell(header), 'utf8'));
    const input = Buffer.from(`${protectedSegment}.${encodeBase64url(Buffer.from(envelope, 'utf8'))}`, 'utf8');
    return `${protectedSegment}..${encodeBase64url(sign('sha256', input, { key: client.privateKey, dsaEncoding: 'ieee-p1363' }))}`;
}
