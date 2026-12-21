// TEST MATERIAL ONLY. The writer of packages/anchor/vectors.json, the vectors every client of the anchor passes: the TypeScript verifier
// (packages/anchor/src/vectors.test.ts), the Python one (packages/anchor/python/vectors_test.py), and any other written from
// docs/architecture/formats/anchor.md. The file, not this script, is what they are held to: ECDSA signatures are randomized, so a run keeps every
// signature the file it rewrites holds over the same payload under the same root, and signs only what is new, so that the diff shows
// that alone. Each case's outcome and the state after it are declared here, by construction, never read off a verifier. The canonical JSON
// cases are checked against texts written out by hand, and one thumbprint is RFC 9449's own example, so the vectors rest on more than
// this repository's code. The roots and the keys are fixed: the roots' private JWKs are in the file, marked TEST MATERIAL, so that a
// later implementation can sign new cases, and a run reuses them; --fresh mints new ones. Nothing here is a production key.
// Usage: tools/node packages/anchor/src/testing/vectors.ts [--fresh]

import { createPrivateKey, createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { invokedAsScript } from '../../../../tools/script.ts';
import {
    CERTIFICATE_TYPE, MAX_PAYLOAD_BYTES, MAX_VERSION, REVOCATION_TYPE, canonicalJson, encodeBase64url, thumbprint,
    type AnchorCode, type EcPublicJwk, type Env, type Use,
} from '../gbkey.ts';
import type { AnchorSpec, AnchorStateSnapshot } from '../verify.ts';
import { REREAD_INTERVAL_S, type CertificateDocument } from '../replyKeys.ts';
import { jwkOf, signPayload, type TestRoot } from './testAnchor.ts';

/** Where the vectors are written: the package's vectors.json, which docs/architecture/formats/anchor.md names. */
export const VECTORS_FILE = join(import.meta.dirname, '..', '..', 'vectors.json');

/** The instant most cases verify at, in seconds: 2027-01-15. */
export const NOW = 1_800_000_000;
const DAY = 86_400;
const TEST_MATERIAL = 'TEST MATERIAL ONLY: a private key of the anchor\'s vectors, published on purpose so that a later implementation can sign new cases. Never a production key.';
const BS = String.fromCharCode(92);

/**
 * Three numbers JSON.stringify cannot write, each held in the object by a stand-in and written in its place, once (vectorsText): a floor
 * of 2^53 + 1, which a double reads as 2^53, and a floor and a snapshot's min_ver of 2.0, which it writes 2. A release's anchor and a
 * client's snapshot are JSON, and each text is one they could hold, which Python reads as the integer and the float it is.
 */
const WRITTEN: ReadonlyMap<number, string> = new Map([[1234567890123451, '9007199254740993'], [1234567890123452, '2.0'], [1234567890123453, '2.0']]);

type RootName = 'main' | 'recovery' | 'next' | 'unpinned';
type RootMaterial = { readonly role: string; readonly kid: string; readonly public: EcPublicJwk; readonly private: Record<string, string>; readonly warning: string };
type KeyMaterial = { readonly kid: string; readonly public: EcPublicJwk };
type Outcome = { readonly accepted: unknown } | { readonly refused: AnchorCode };
type Step =
    | { readonly op: 'certificate'; readonly text: unknown; readonly env: Env; readonly use: Use; readonly now: number; readonly outcome: Outcome }
    | { readonly op: 'revocation'; readonly text: unknown; readonly outcome: Outcome }
    | { readonly op: 'add'; readonly document: CertificateDocument; readonly now: number; readonly added: readonly string[] }
    | { readonly op: 'resolve'; readonly kid: unknown; readonly now: number; readonly serves: CertificateDocument; readonly fetches: number; readonly outcome: Outcome };
type Case = {
    readonly name: string; readonly group: string; readonly model?: string; readonly anchor: string; readonly compiles?: false; readonly loads?: false;
    readonly state: AnchorStateSnapshot | null; readonly directory?: { readonly env: Env }; readonly steps: readonly Step[]; readonly after: AnchorStateSnapshot;
};

const ROLES: Record<RootName, string> = {
    main: 'Rp, the main root a release pins: it signs the operational certificates',
    recovery: 'Rr, the recovery root a release pins: it signs only a main root\'s revocation',
    next: 'the main root the release after main\'s compromise brings, pinned beside main and main revoked (anchor next-release)',
    unpinned: 'a root no release pins: what an attacker or a compromised core signs with',
};

/** The operational keys of the cases, by name: what each one is for. */
const KEY_KINDS: Record<string, 'p256' | 'p384'> = {
    ingress1: 'p256', ingress2: 'p256', ingress3: 'p256', ingress5: 'p256', reply1: 'p256', reply2: 'p256', reply3: 'p256', reply4: 'p256',
    stagingIngress: 'p256', devIngress: 'p256', attacker: 'p256', p384: 'p384',
};

const P = 2n ** 256n - 2n ** 224n + 2n ** 192n + 2n ** 96n - 1n;
const N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const B = 0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604bn;
const mod = (a: bigint): bigint => ((a % P) + P) % P;
function powMod(base: bigint, exponent: bigint): bigint {
    let result = 1n;
    let b = mod(base);
    for (let e = exponent; e > 0n; e >>= 1n) {
        if (e & 1n) result = mod(result * b);
        b = mod(b * b);
    }
    return result;
}
const bytesOf = (n: bigint, length = 32): Uint8Array => Uint8Array.from(Buffer.from(n.toString(16).padStart(length * 2, '0'), 'hex'));
const numberOf = (bytes: Uint8Array): bigint => BigInt(`0x${Buffer.from(bytes).toString('hex') || '0'}`);
const b64 = (bytes: Uint8Array): string => encodeBase64url(bytes);
const unb64 = (text: string): Uint8Array => Uint8Array.from(Buffer.from(text, 'base64url'));
const utf8 = (text: string): Uint8Array => Uint8Array.from(Buffer.from(text, 'utf8'));

/** The P-256 point of the least x with a square root: x is 5, so its 32 bytes start with 31 zeros, and x + p still fits in 32 bytes. */
export function smallPoint(): { readonly x: bigint; readonly y: bigint } {
    for (let x = 1n; ; x++) {
        const rhs = mod(x * x * x - 3n * x + B);
        const y = powMod(rhs, (P + 1n) / 4n);
        if (mod(y * y) === rhs) return { x, y };
    }
}

function rootOf(material: RootMaterial): TestRoot {
    return { kid: material.kid, jwk: material.public, privateKey: createPrivateKey({ key: material.private, format: 'jwk' }) };
}

function mintRoot(role: string): RootMaterial {
    const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const pub = jwkOf(publicKey);
    const d = privateKey.export({ format: 'jwk' });
    return { role, kid: thumbprint(pub), public: pub, private: { kty: 'EC', crv: 'P-256', x: pub.x, y: pub.y, d: d.d as string }, warning: TEST_MATERIAL };
}

function mintKey(kind: 'p256' | 'p384'): KeyMaterial {
    if (kind === 'p384') {
        // No key of gbkey/1, so not jwkOf's: the curve a certificate must not carry.
        const j = generateKeyPairSync('ec', { namedCurve: 'P-384' }).publicKey.export({ format: 'jwk' });
        const pub = { kty: 'EC', crv: 'P-384', x: j.x as string, y: j.y as string } as unknown as EcPublicJwk;
        return { kid: thumbprint(pub), public: pub };
    }
    const pub = jwkOf(generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey);
    return { kid: thumbprint(pub), public: pub };
}

/** The roots and keys of the file being rewritten, unless `fresh` or there is none, and the file itself: fixed material. */
function material(fresh: boolean): { roots: Record<RootName, RootMaterial>; keys: Record<string, KeyMaterial>; previous: unknown } {
    const old = !fresh && existsSync(VECTORS_FILE) ? JSON.parse(readFileSync(VECTORS_FILE, 'utf8')) as { roots?: Record<string, RootMaterial>; keys?: Record<string, KeyMaterial> } : {};
    const roots = {} as Record<RootName, RootMaterial>;
    for (const name of Object.keys(ROLES) as RootName[]) roots[name] = old.roots?.[name] ? { ...old.roots[name], role: ROLES[name], warning: TEST_MATERIAL } : mintRoot(ROLES[name]);
    const keys: Record<string, KeyMaterial> = {};
    for (const [name, kind] of Object.entries(KEY_KINDS)) keys[name] = old.keys?.[name] ?? mintKey(kind);
    const { x, y } = smallPoint();
    const small: EcPublicJwk = { kty: 'EC', crv: 'P-256', x: b64(bytesOf(x)), y: b64(bytesOf(y)) };
    keys.small = { kid: thumbprint(small), public: small };
    return { roots, keys, previous: old };
}

/**
 * A signer that keeps the file's signatures: each signing of a payload by a root takes the next signature of it the file being rewritten
 * holds, in the file's order, that is in its one spelling, verifies under that root and no earlier signing took -- the cases are written
 * in the order they are signed, and two of them sign one payload twice --; past the file's, it signs afresh.
 */
function stableSigner(previous: unknown): (root: TestRoot, bytes: Uint8Array) => string {
    const held = new Map<string, string[]>();
    const walk = (v: unknown): void => {
        if (typeof v === 'string') {
            const m = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{86})$/.exec(v);
            if (m && !(held.get(m[1]) ?? []).includes(m[2])) held.set(m[1], [...(held.get(m[1]) ?? []), m[2]]);
        } else if (Array.isArray(v)) v.forEach(walk);
        else if (v !== null && typeof v === 'object') Object.values(v).forEach(walk);
    };
    walk(previous);
    const taken = new Set<string>();
    return (root, bytes) => {
        const payload = b64(bytes);
        const key = createPublicKey(root.privateKey);
        const kept = (held.get(payload) ?? []).find((s) => !taken.has(s) && b64(unb64(s)) === s && verify('sha256', bytes, { key, dsaEncoding: 'ieee-p1363' }, unb64(s)));
        if (kept === undefined) return signPayload(root, bytes);
        taken.add(kept);
        return `${payload}.${kept}`;
    };
}

/** The vectors: the material, the anchors, the canonical JSON and thumbprint cases, and the cases of the verifier. */
export function buildVectors(fresh = false): Record<string, unknown> {
    const { roots: rootMaterial, keys, previous } = material(fresh);
    const sign = stableSigner(previous);
    const roots = Object.fromEntries(Object.entries(rootMaterial).map(([n, m]) => [n, rootOf(m)])) as Record<RootName, TestRoot>;
    const pinned = (name: RootName) => ({ kid: roots[name].kid, jwk: roots[name].jwk });
    const floors = { 'prod/ingress-p256': 2 } as const;
    const anchors: Record<string, AnchorSpec> = {
        release: { principal: [pinned('main')], recovery: [pinned('recovery')], floors },
        'next-release': { principal: [pinned('main'), pinned('next')], recovery: [pinned('recovery')], floors, revoked: [roots.main.kid] },
        // The loss of the main root, not a compromise: the lost root stays pinned, live, beside the new one, until its
        // certificates expire.
        'after-loss': { principal: [pinned('main'), pinned('next')], recovery: [pinned('recovery')], floors },
    };

    // ---- the certificates the cases share ----
    type Terms = { env: Env; use: Use; ver: number; minVer?: number; nbf: number; exp: number; replaces?: string | null };
    const bodyOf = (key: string, t: Terms, root: TestRoot = roots.main): Record<string, unknown> => ({
        typ: CERTIFICATE_TYPE, iss: root.kid, env: t.env, use: t.use, kid: keys[key].kid, pub: keys[key].public, ver: t.ver,
        min_ver: t.minVer ?? t.ver, nbf: t.nbf, exp: t.exp, replaces: t.replaces ?? null,
    });
    const signText = (root: TestRoot, text: string): string => sign(root, utf8(text));
    const signBody = (root: TestRoot, body: Record<string, unknown>): string => signText(root, canonicalJson(body));
    const keyOf = (body: Record<string, unknown>) => ({
        env: body.env, use: body.use, kid: body.kid, pub: body.pub, ver: body.ver, minVer: body.min_ver,
        nbf: body.nbf, exp: body.exp, replaces: body.replaces, issuer: body.iss,
    });
    const days = (n: number) => n * DAY;
    const ingress1 = bodyOf('ingress1', { env: 'prod', use: 'ingress-p256', ver: 1, nbf: NOW - days(30), exp: NOW + days(60) });
    const ingress2 = bodyOf('ingress2', { env: 'prod', use: 'ingress-p256', ver: 2, nbf: NOW - days(1), exp: NOW - days(1) + days(90), replaces: keys.ingress1.kid });
    const ingress3 = bodyOf('ingress3', { env: 'prod', use: 'ingress-p256', ver: 3, nbf: NOW, exp: NOW + days(90), replaces: keys.ingress2.kid });
    const ingress5 = bodyOf('ingress5', { env: 'prod', use: 'ingress-p256', ver: 5, minVer: 3, nbf: NOW, exp: NOW + days(90), replaces: keys.ingress3.kid });
    const reply1 = bodyOf('reply1', { env: 'prod', use: 'reply-sign-p256', ver: 1, nbf: NOW - days(1), exp: NOW - days(1) + days(90) });
    const reply2 = bodyOf('reply2', { env: 'prod', use: 'reply-sign-p256', ver: 2, nbf: NOW, exp: NOW + days(90), replaces: keys.reply1.kid });
    const reply3 = bodyOf('reply3', { env: 'prod', use: 'reply-sign-p256', ver: 3, nbf: NOW + 30, exp: NOW + days(90), replaces: keys.reply2.kid });
    const reply4 = bodyOf('reply4', { env: 'prod', use: 'reply-sign-p256', ver: 4, nbf: NOW, exp: NOW + days(90), replaces: keys.reply2.kid });
    const staging = bodyOf('stagingIngress', { env: 'staging', use: 'ingress-p256', ver: 1, nbf: NOW - days(1), exp: NOW - days(1) + days(90) });
    const dev = bodyOf('devIngress', { env: 'dev', use: 'ingress-p256', ver: 1, nbf: NOW - days(1), exp: NOW - days(1) + days(90) });
    const small = bodyOf('small', { env: 'dev', use: 'reply-sign-p256', ver: 1, nbf: NOW - days(1), exp: NOW - days(1) + days(90) });
    const byNext = bodyOf('ingress3', { env: 'prod', use: 'ingress-p256', ver: 4, nbf: NOW, exp: NOW + days(90), replaces: keys.ingress2.kid }, roots.next);
    const byRecovery = bodyOf('ingress3', { env: 'prod', use: 'ingress-p256', ver: 4, nbf: NOW - 1, exp: NOW + 1000, replaces: keys.ingress2.kid }, roots.recovery);
    const byUnpinned = bodyOf('attacker', { env: 'prod', use: 'ingress-p256', ver: 9, nbf: NOW - 10, exp: NOW + 1000 }, roots.unpinned);
    const expiredModel = bodyOf('ingress3', { env: 'prod', use: 'ingress-p256', ver: 3, minVer: 2, nbf: NOW - 1000, exp: NOW - 1 });
    const expired9 = bodyOf('ingress3', { env: 'prod', use: 'ingress-p256', ver: 9, nbf: NOW - days(100), exp: NOW - days(10) });

    const C = {
        ingress1: signBody(roots.main, ingress1), ingress2: signBody(roots.main, ingress2), ingress3: signBody(roots.main, ingress3),
        ingress5: signBody(roots.main, ingress5), reply1: signBody(roots.main, reply1),
        reply2: signBody(roots.main, reply2), reply3: signBody(roots.main, reply3), reply4: signBody(roots.main, reply4), staging: signBody(roots.main, staging), dev: signBody(roots.main, dev),
        small: signBody(roots.main, small), byNext: signBody(roots.next, byNext), byRecovery: signBody(roots.recovery, byRecovery),
        byUnpinned: signBody(roots.unpinned, byUnpinned),
        expiredModel: signBody(roots.main, expiredModel), expired9: signBody(roots.main, expired9),
    };
    const revocation = (root: TestRoot, iss: string, revokes: string) => signText(root, canonicalJson({ typ: REVOCATION_TYPE, iss, revokes }));
    const R = {
        mainByRecovery: revocation(roots.recovery, roots.recovery.kid, roots.main.kid),
        nextByRecovery: revocation(roots.recovery, roots.recovery.kid, roots.next.kid),
    };

    // ---- the case builders ----
    const empty: AnchorStateSnapshot = { minVer: {}, revoked: [] };
    const cases: Case[] = [];
    const add = (c: Omit<Case, 'anchor' | 'state'> & { anchor?: string; state?: AnchorStateSnapshot | null }) => cases.push({ anchor: 'release', state: empty, ...c });
    const cert = (text: unknown, outcome: Outcome, env: Env = 'prod', use: Use = 'ingress-p256', now = NOW): Step => ({ op: 'certificate', text, env, use, now, outcome });
    const revoke = (text: unknown, outcome: Outcome): Step => ({ op: 'revocation', text, outcome });
    const ok = (body: Record<string, unknown>): Outcome => ({ accepted: keyOf(body) });
    const no = (code: AnchorCode): Outcome => ({ refused: code });
    const slots = (minVer: Record<string, number>, revoked: readonly string[] = []): AnchorStateSnapshot => ({ minVer, revoked: [...revoked].sort() });
    const single = (name: string, group: string, step: Step, after: AnchorStateSnapshot, extra: { model?: string; anchor?: string; state?: AnchorStateSnapshot } = {}) =>
        add({ name, group, steps: [step], after, ...extra });

    // Each key's true certificate, accepted: the positive controls of everything below.
    single('the ingress key\'s true certificate (prod, version 2)', 'accepted', cert(C.ingress2, ok(ingress2)), slots({ 'prod/ingress-p256': 2 }));
    single('the reply-signing key\'s true certificate (prod, version 1)', 'accepted', cert(C.reply1, ok(reply1), 'prod', 'reply-sign-p256'), slots({ 'prod/reply-sign-p256': 1 }));
    single('a staging certificate to a staging client', 'accepted', cert(C.staging, ok(staging), 'staging'), slots({ 'staging/ingress-p256': 1 }));
    single('a dev certificate to a dev client', 'accepted', cert(C.dev, ok(dev), 'dev'), slots({ 'dev/ingress-p256': 1 }));
    single('a key whose x is 5: 32 bytes, 31 of them zero, read as written', 'accepted', cert(C.small, ok(small), 'dev', 'reply-sign-p256'), slots({ 'dev/reply-sign-p256': 1 }));
    single('version 3 of the ingress key, above the cold floor 2', 'accepted', cert(C.ingress3, ok(ingress3)), slots({ 'prod/ingress-p256': 3 }));
    single('version 5 with min_ver 3: the hot state takes min_ver, not ver', 'accepted', cert(C.ingress5, ok(ingress5)), slots({ 'prod/ingress-p256': 3 }));
    const [p2, s2] = C.ingress2.split('.');
    const sig2 = unb64(s2);
    const twin = Uint8Array.from([...sig2.subarray(0, 32), ...bytesOf(N - numberOf(sig2.subarray(32)))]);
    single('the same certificate with its signature\'s s replaced by n - s: ECDSA holds both, and a root\'s token need not pick the low one', 'accepted',
        cert(`${p2}.${b64(twin)}`, ok(ingress2)), slots({ 'prod/ingress-p256': 2 }));
    single('the release after the compromise: a certificate of the new main root', 'accepted', cert(C.byNext, ok(byNext)), slots({ 'prod/ingress-p256': 4 }), { anchor: 'next-release' });
    single('the release after a loss of the main root: the lost root\'s certificate, still valid, accepted', 'accepted', cert(C.ingress2, ok(ingress2)), slots({ 'prod/ingress-p256': 2 }), { anchor: 'after-loss' });
    single('the release after a loss of the main root: a certificate of the new main root accepted beside it', 'accepted', cert(C.byNext, ok(byNext)), slots({ 'prod/ingress-p256': 4 }), { anchor: 'after-loss' });

    // Every refusal of a certificate, in the format's order.
    single('a root no release pins: the core serves an ingress key it signed', 'refusal', cert(C.byUnpinned, no('anchor_root_unknown')), empty,
        { model: 'key without the anchor: the core serves an ingress key signed by a root no client pins' });
    single('the main root revoked by a revocation the client accepted', 'refusal', cert(C.ingress2, no('anchor_root_revoked')), slots({}, [roots.main.kid]),
        { model: 'root compromise: R1 revoked (the statement R2 signs, or the next release), an R1 certificate refused', state: slots({}, [roots.main.kid]) });
    single('the main root revoked by the release itself', 'refusal', cert(C.ingress2, no('anchor_root_revoked')), empty, { anchor: 'next-release' });
    single('a certificate of the new main root, to a client of the release before it', 'refusal', cert(C.byNext, no('anchor_root_unknown')), empty);
    single('a certificate signed by the recovery root, before any revocation', 'refusal', cert(C.byRecovery, no('anchor_use_mismatch')), empty,
        { model: 'root loss: recovery root may not issue operational certificate' });
    single('a certificate signed by the recovery root, the main root revoked in the state', 'refusal', cert(C.byRecovery, no('anchor_use_mismatch')), slots({}, [roots.main.kid]),
        { state: slots({}, [roots.main.kid]) });
    const flipped = Uint8Array.from(sig2);
    flipped[5] ^= 0x01;
    single('the signature with one bit flipped', 'refusal', cert(`${p2}.${b64(flipped)}`, no('anchor_signature_invalid')), empty);
    single('the payload of one certificate under the signature of another', 'refusal', cert(`${p2}.${C.reply1.split('.')[1]}`, no('anchor_signature_invalid')), empty);
    single('a signature of 64 zero bytes', 'refusal', cert(`${p2}.${b64(new Uint8Array(64))}`, no('anchor_signature_invalid')), empty);
    const pasted = { ...ingress2, kid: keys.attacker.kid, pub: keys.attacker.public };
    single('a true certificate with the attacker\'s key pasted in, the signature kept', 'refusal', cert(`${b64(utf8(canonicalJson(pasted)))}.${s2}`, no('anchor_signature_invalid')), empty,
        { model: 'key without the anchor: a genuine certificate with the attacker\'s key pasted in' });
    single('the main root\'s kid in iss, signed by a root no release pins', 'refusal', cert(signBody(roots.unpinned, ingress2), no('anchor_signature_invalid')), empty);
    for (const [text, own] of [[C.ingress2, 'prod'], [C.staging, 'staging'], [C.dev, 'dev']] as const) {
        for (const client of ['prod', 'staging', 'dev'] as const) {
            if (client === own) continue;
            single(`a ${own} certificate to a ${client} client`, 'refusal', cert(text, no('anchor_env_mismatch'), client), empty,
                own === 'staging' && client === 'prod' ? { model: 'environment: a staging certificate to a production client' } : {});
        }
    }
    for (const [text, name, wanted] of [[C.ingress2, 'ingress', 'reply-sign-p256'], [C.reply1, 'reply-signing', 'ingress-p256']] as const) {
        single(`the ${name} key's certificate presented as ${wanted}`, 'refusal', cert(text, no('anchor_use_mismatch'), 'prod', wanted), empty,
            { model: 'a key of the other use: the reply key certificate presented as the ingress key, and the opposite' });
    }
    const nbf2 = ingress2.nbf as number;
    const exp2 = ingress2.exp as number;
    single('now = nbf: valid from its first second', 'validity', cert(C.ingress2, ok(ingress2), 'prod', 'ingress-p256', nbf2), slots({ 'prod/ingress-p256': 2 }));
    single('now = nbf - 1: not yet valid', 'validity', cert(C.ingress2, no('anchor_not_yet_valid'), 'prod', 'ingress-p256', nbf2 - 1), empty);
    single('now = exp - 1: still valid', 'validity', cert(C.ingress2, ok(ingress2), 'prod', 'ingress-p256', exp2 - 1), slots({ 'prod/ingress-p256': 2 }));
    single('now = exp: expired, exp excluded', 'validity', cert(C.ingress2, no('anchor_expired'), 'prod', 'ingress-p256', exp2), empty);
    single('an expired certificate (exp = now - 1)', 'validity', cert(C.expiredModel, no('anchor_expired')), empty, { model: 'validity: an expired certificate' });
    single('a kid that is another key\'s thumbprint', 'refusal', cert(signBody(roots.main, { ...ingress2, kid: keys.ingress3.kid }), no('anchor_kid_mismatch')), empty);
    single('a kid of the right shape that is no key\'s thumbprint (32 zero bytes)', 'refusal', cert(signBody(roots.main, { ...ingress2, kid: b64(new Uint8Array(32)) }), no('anchor_kid_mismatch')), empty);
    single('a version below the cold floor compiled into the release', 'refusal', cert(C.ingress1, no('anchor_rollback')), empty,
        { model: 'rollback at a cold start: a fresh client whose release compiled the floor 2' });
    single('a version below the hot min_ver the client kept', 'refusal', cert(C.ingress2, no('anchor_rollback')), slots({ 'prod/ingress-p256': 3 }),
        { state: slots({ 'prod/ingress-p256': 3 }) });

    // The strict reader: every one of these is anchor_malformed, and each payload is signed by the main root, so the
    // format is the only reason.
    const m = (name: string, text: unknown, env: Env = 'prod', use: Use = 'ingress-p256') => single(name, 'malformed', cert(text, no('anchor_malformed'), env, use), empty);
    const mText = (name: string, payload: string) => m(name, signText(roots.main, payload));
    const mBytes = (name: string, bytes: Uint8Array) => m(name, sign(roots.main, bytes));
    const mBody = (name: string, body: Record<string, unknown>, use: Use = 'ingress-p256', env: Env = 'prod') => m(name, signBody(roots.main, body), env, use);
    const canon2 = canonicalJson(ingress2);
    const once = (text: string, find: string, put: string): string => {
        if (text.split(find).length !== 2) throw new Error(`"${find}" is not once in the payload`);
        return text.replace(find, put);
    };
    m('one segment, no dot', p2);
    m('three segments', `${C.ingress2}.${s2}`);
    m('the empty text', '');
    m('a number, not a text', 42);
    m('null, not a text', null);
    m('the signature padded with ==', `${C.ingress2}==`);
    // A payload whose base64url length is not a multiple of 4, so that it has padding and unused bits to spoil: of two
    // bodies 41 bytes apart, one at least (a kid and its quotes in replaces, against null).
    const [oddText, oddUse] = ([[C.ingress2, 'ingress-p256'], [C.reply1, 'reply-sign-p256']] as const).find(([t]) => t.split('.')[0].length % 4 !== 0)!;
    const [op, os] = oddText.split('.');
    m('the payload padded with =', `${op}${'='.repeat(4 - (op.length % 4))}.${os}`, 'prod', oddUse);
    m('a + in the payload, from base64\'s other alphabet', `${p2.slice(0, 10)}+${p2.slice(11)}.${s2}`);
    m('a / in the signature, from base64\'s other alphabet', `${p2}.${s2.slice(0, 10)}/${s2.slice(11)}`);
    m('a space in the payload', `${p2.slice(0, 10)} ${p2.slice(10)}.${s2}`);
    m('a newline after the signature', `${C.ingress2}\n`);
    const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const lastBit = (text: string) => `${text.slice(0, -1)}${ALPHABET[ALPHABET.indexOf(text.at(-1) as string) | 1]}`;
    m('the signature\'s last character with an unused low bit set', `${p2}.${lastBit(s2)}`);
    m('the payload\'s last character with an unused low bit set', `${lastBit(op)}.${os}`, 'prod', oddUse);
    m('an empty payload', `.${s2}`);
    const padTo = (bytes: number) => canonicalJson({ pad: 'a'.repeat(bytes - '{"pad":""}'.length) });
    mText(`a payload of ${MAX_PAYLOAD_BYTES} bytes, which is no certificate`, padTo(MAX_PAYLOAD_BYTES));
    mText(`a payload of ${MAX_PAYLOAD_BYTES + 1} bytes, past the bound`, padTo(MAX_PAYLOAD_BYTES + 1));
    mText('a payload of 4096 bytes', padTo(4096));
    m('a signature of 63 bytes', `${p2}.${b64(sig2.subarray(0, 63))}`);
    // @lesson -- a payload nested some 400 deep, within the payload's bound, can run a recursive parser or writer out of stack: a body
    // nests two objects, so three is refused before any parse, and 408 too.
    const deep = (n: number) => `${'{"":'.repeat(n)}null${'}'.repeat(n)}`;
    mText('a payload nested three objects deep', '{"a":{"b":{"c":null}}}');
    mText('a payload nested 408 objects deep, within the bound', deep(408));
    m('a signature of 65 bytes', `${p2}.${b64(Uint8Array.from([...sig2, 0]))}`);
    const raw2 = utf8(canon2);
    const at = canon2.indexOf('gbkey/1') + 2;
    const slash = canon2.indexOf('gbkey/1') + 5;
    mBytes('a byte 0xff in a string: not UTF-8', Uint8Array.from([...raw2.subarray(0, at), 0xff, ...raw2.subarray(at + 1)]));
    mBytes('an overlong UTF-8 encoding of / (0xc0 0xaf)', Uint8Array.from([...raw2.subarray(0, slash), 0xc0, 0xaf, ...raw2.subarray(slash + 1)]));
    mBytes('a surrogate encoded in UTF-8 (0xed 0xa0 0x80)', Uint8Array.from([...raw2.subarray(0, at), 0xed, 0xa0, 0x80, ...raw2.subarray(at + 1)]));
    mBytes('a UTF-8 sequence cut at the end', Uint8Array.from([...raw2, 0xe2, 0x82]));
    mBytes('a byte-order mark before the JSON', Uint8Array.from([0xef, 0xbb, 0xbf, ...raw2]));
    mText('not JSON: cut short', canon2.slice(0, 40));
    mText('not JSON: a bare word', 'gbkey');
    mText('not JSON: NaN', 'NaN');
    mText('not JSON: NaN as a version', once(canon2, '"ver":2', '"ver":NaN'));
    mText('not JSON: Infinity as an instant', once(canon2, `"exp":${exp2}`, '"exp":Infinity'));
    mText('a space after the first comma', canon2.replace(',', ', '));
    mText('a newline at the end', `${canon2}\n`);
    mText('indented', JSON.stringify(JSON.parse(canon2), null, 1));
    mText('members in the order they were written, not sorted', JSON.stringify(ingress2));
    mText('a duplicate member, the same value twice', once(canon2, '"ver":2', '"ver":2,"ver":2'));
    mText('a duplicate member, two values', once(canon2, '"ver":2', '"ver":1,"ver":2'));
    mText('an escaped solidus in typ', once(canon2, '"gbkey/1"', `"gbkey${BS}/1"`));
    const kid2 = keys.ingress2.kid;
    mText('a character of the kid written as a JSON escape', once(canon2, `"kid":"${kid2}"`, `"kid":"${BS}u00${kid2.charCodeAt(0).toString(16)}${kid2.slice(1)}"`));
    mText('the kid with an escaped newline after it', once(canon2, `"kid":"${kid2}"`, `"kid":"${kid2}${BS}n"`));
    mText('a lone surrogate written as an escape', once(canon2, '"env":"prod"', `"env":"${BS}ud800"`));
    mText('a float: 2.0', once(canon2, '"ver":2', '"ver":2.0'));
    mText('an exponent: 2e0', once(canon2, '"ver":2', '"ver":2e0'));
    const ver100 = { ...ingress2, ver: 100, min_ver: 100 };
    mText('an exponent: 1e2', once(once(canonicalJson(ver100), '"ver":100', '"ver":1e2'), '"min_ver":100', '"min_ver":1e2'));
    const nbf0 = { ...ingress2, nbf: 0 };
    mText('a negative zero: -0', once(canonicalJson(nbf0), '"nbf":0', '"nbf":-0'));
    mText('a fraction a double reads as 0: 1e-400, the integer 0 to JavaScript and a float to Python', once(canonicalJson(nbf0), '"nbf":0', '"nbf":1e-400'));
    mText('a leading zero: 02', once(canon2, '"ver":2', '"ver":02'));
    mText('a version of 2^31, past the bound', once(once(canon2, '"ver":2', '"ver":2147483648'), '"min_ver":2', '"min_ver":2147483648'));
    mText('an instant of 2^53, past the safe integers', once(canon2, `"exp":${exp2}`, '"exp":9007199254740992'));
    mText('an instant of 2^53 + 1, which a double reads as 2^53', once(canon2, `"exp":${exp2}`, '"exp":9007199254740993'));
    mText('a negative instant', once(canon2, `"nbf":${nbf2}`, '"nbf":-1'));
    mBody('a version of 0', { ...ingress2, ver: 0, min_ver: 0 });
    mBody('a min_ver of 0', { ...ingress2, min_ver: 0 });
    mText('a boolean: replaces false', once(canon2, `"replaces":"${keys.ingress1.kid}"`, '"replaces":false'));
    mText('a boolean: ver true', once(canon2, '"ver":2', '"ver":true'));
    mText('a list: replaces []', once(canon2, `"replaces":"${keys.ingress1.kid}"`, '"replaces":[]'));
    const { replaces: _replaces, ...noReplaces } = ingress2;
    mBody('a missing member: replaces', noReplaces);
    const { typ: _typ, ...noTyp } = ingress2;
    mBody('a missing member: typ', noTyp);
    mBody('an extra member: v', { ...ingress2, v: 1 });
    mBody('a body with v and no typ', { ...noTyp, v: 1 });
    mBody('the wrong typ: gbkey/2', { ...ingress2, typ: 'gbkey/2' });
    mBody('the wrong typ: a revocation\'s', { ...ingress2, typ: REVOCATION_TYPE });
    mBody('a JWK with an extra member: use', { ...ingress2, pub: { ...keys.ingress2.public, use: 'enc' } });
    mBody('a JWK with an extra member: d, a private scalar', { ...ingress2, pub: { ...keys.ingress2.public, d: b64(new Uint8Array(32).fill(7)) } });
    mBody('a JWK with an extra member: kid', { ...ingress2, pub: { ...keys.ingress2.public, kid: keys.ingress2.kid } });
    mBody('a P-384 key', { ...ingress2, pub: keys.p384.public, kid: keys.p384.kid });
    const ec2 = keys.ingress2.public;
    const withX = (x: string) => ({ ...ingress2, pub: { ...ec2, x }, kid: thumbprint({ ...ec2, x }) });
    mBody('a coordinate of 31 bytes', withX(b64(unb64(ec2.x).subarray(1))));
    mBody('a coordinate of 33 bytes', withX(b64(Uint8Array.from([0, ...unb64(ec2.x)]))));
    const offCurve = { ...ec2, y: b64(bytesOf(mod(numberOf(unb64(ec2.y)) + 1n))) };
    mBody('a P-256 point off the curve (y + 1)', { ...ingress2, pub: offCurve, kid: thumbprint(offCurve) });
    const { x: sx, y: sy } = smallPoint();
    const unreduced = { kty: 'EC', crv: 'P-256', x: b64(bytesOf(sx + P)), y: b64(bytesOf(sy)) } as EcPublicJwk;
    mBody('a coordinate not reduced: x + p, of the point whose x is 5', { ...small, pub: unreduced, kid: thumbprint(unreduced) }, 'reply-sign-p256', 'dev');
    mBody('min_ver above ver', { ...ingress2, min_ver: 3 });
    mBody('exp equal to nbf', { ...ingress2, exp: nbf2 });
    mBody('exp before nbf', { ...ingress2, exp: nbf2 - 1 });
    mBody('replaces equal to kid', { ...ingress2, replaces: keys.ingress2.kid });
    mBody('replaces not a kid', { ...ingress2, replaces: 'ingress1' });
    mBody('iss not a kid: 42 characters', { ...ingress2, iss: roots.main.kid.slice(1) });
    mBody('kid not a kid: its last character with an unused bit set', { ...ingress2, kid: lastBit(keys.ingress2.kid) });
    mBody('an environment the format does not name', { ...ingress2, env: 'production' });
    mBody('a use the format does not name', { ...ingress2, use: 'ingress' });
    mText('a list nested 1000 deep', `${'['.repeat(1000)}${']'.repeat(1000)}`);
    mText('a JSON string, not an object', '"gbkey/1"');
    mText('null, not an object', 'null');
    mText('an empty object', '{}');
    m('a revocation presented as a certificate', R.mainByRecovery);

    // Revocations.
    const r = (name: string, text: unknown, outcome: Outcome, after: AnchorStateSnapshot = empty, extra: { anchor?: string; model?: string } = {}) =>
        single(name, 'revocation', revoke(text, outcome), after, extra);
    r('the main root revoked by the recovery root', R.mainByRecovery, { accepted: { revoked: roots.main.kid } }, slots({}, [roots.main.kid]));
    // Two texts the order's cases below break: a broken signature is no signature the signer could keep, so a case that
    // signed afresh to break it would change at every run.
    const byMain = revocation(roots.main, roots.main.kid, roots.recovery.kid);
    const ofUnpinned = revocation(roots.recovery, roots.recovery.kid, roots.unpinned.kid);
    r('a revocation signed by the main root: a main root revokes nothing', byMain, no('anchor_use_mismatch'));
    r('a revocation signed by a root no release pins', revocation(roots.unpinned, roots.unpinned.kid, roots.main.kid), no('anchor_root_unknown'));
    const [rp, rs] = R.mainByRecovery.split('.');
    const rflip = unb64(rs);
    rflip[7] ^= 0x01;
    r('the revocation with one bit of its signature flipped', `${rp}.${b64(rflip)}`, no('anchor_signature_invalid'));
    r('the recovery root\'s kid in iss, signed by the main root', `${rp}.${revocation(roots.main, roots.recovery.kid, roots.main.kid).split('.')[1]}`, no('anchor_signature_invalid'));
    r('a revocation naming a root no release pins', ofUnpinned, no('anchor_root_unknown'));
    r('a revocation naming a main root this release does not pin', R.nextByRecovery, no('anchor_root_unknown'));
    r('a revocation naming the recovery root itself', revocation(roots.recovery, roots.recovery.kid, roots.recovery.kid), no('anchor_malformed'));
    r('a certificate presented as a revocation', C.ingress2, no('anchor_malformed'));
    r('a revocation with an extra member', signText(roots.recovery, canonicalJson({ typ: REVOCATION_TYPE, iss: roots.recovery.kid, revokes: roots.main.kid, env: 'prod' })), no('anchor_malformed'));
    r('a revocation of the wrong typ', signText(roots.recovery, canonicalJson({ typ: CERTIFICATE_TYPE, iss: roots.recovery.kid, revokes: roots.main.kid })), no('anchor_malformed'));
    r('a revocation of use, root, env and iss, no typ', signText(roots.recovery, canonicalJson({ use: 'revoke-root', root: roots.main.kid, env: 'prod', iss: roots.recovery.kid })), no('anchor_malformed'));
    r('the new main root revoked, in the release that pins it', R.nextByRecovery, { accepted: { revoked: roots.next.kid } }, slots({}, [roots.next.kid]), { anchor: 'next-release' });

    // Sequences: several steps on one state.
    add({ name: 'hot rollback: version 3 seen, then version 2 served', group: 'sequence',
        steps: [cert(C.ingress3, ok(ingress3)), cert(C.ingress2, no('anchor_rollback'))], after: slots({ 'prod/ingress-p256': 3 }) });
    add({ name: 'a client that saw version 2 (min_ver 2) is served version 1, still within its validity', group: 'sequence',
        model: 'rollback to an old masker key: a client that saw v2 (min_ver 2) is served v1 (still within its validity)',
        steps: [cert(C.ingress2, ok(ingress2)), cert(C.ingress1, no('anchor_rollback'))], after: slots({ 'prod/ingress-p256': 2 }) });
    add({ name: 'min_ver 3 from version 5: version 3 still accepted, version 2 refused', group: 'sequence',
        steps: [cert(C.ingress5, ok(ingress5)), cert(C.ingress3, ok(ingress3)), cert(C.ingress2, no('anchor_rollback'))], after: slots({ 'prod/ingress-p256': 3 }) });
    add({ name: 'a refused certificate raises nothing: an expired version 9, then version 2 accepted', group: 'sequence',
        steps: [cert(C.expired9, no('anchor_expired')), cert(C.ingress2, ok(ingress2))], after: slots({ 'prod/ingress-p256': 2 }) });
    add({ name: 'the rollback state is per environment and use', group: 'sequence',
        steps: [cert(C.ingress3, ok(ingress3)), cert(C.reply1, ok(reply1), 'prod', 'reply-sign-p256'), cert(C.staging, ok(staging), 'staging')],
        after: slots({ 'prod/ingress-p256': 3, 'prod/reply-sign-p256': 1, 'staging/ingress-p256': 1 }) });
    add({ name: 'the recovery root\'s certificate refused before and after the main root\'s revocation', group: 'sequence',
        model: 'root revocation: the recovery root revokes the main root, and signs no operational key after it',
        steps: [cert(C.byRecovery, no('anchor_use_mismatch')), revoke(R.mainByRecovery, { accepted: { revoked: roots.main.kid } }), cert(C.byRecovery, no('anchor_use_mismatch'))],
        after: slots({}, [roots.main.kid]) });
    add({ name: 'a revocation stops the client: every certificate refused after it, the main root\'s as revoked, the recovery root\'s as the wrong use', group: 'sequence',
        steps: [
            cert(C.ingress2, ok(ingress2)), revoke(R.mainByRecovery, { accepted: { revoked: roots.main.kid } }), cert(C.ingress2, no('anchor_root_revoked')),
            cert(C.ingress3, no('anchor_root_revoked')), cert(C.reply1, no('anchor_root_revoked'), 'prod', 'reply-sign-p256'),
            cert(C.byRecovery, no('anchor_use_mismatch')),
        ],
        after: slots({ 'prod/ingress-p256': 2 }, [roots.main.kid]) });
    add({ name: 'the release after the compromise: the old main root refused as revoked, the new one accepted until its own revocation', group: 'sequence', anchor: 'next-release',
        steps: [cert(C.ingress2, no('anchor_root_revoked')), cert(C.byNext, ok(byNext)), revoke(R.nextByRecovery, { accepted: { revoked: roots.next.kid } }), cert(C.byNext, no('anchor_root_revoked'))],
        after: slots({ 'prod/ingress-p256': 4 }, [roots.next.kid]) });

    // The reply-signing key, by kid, with one reread.
    const doc = (certificates: unknown[], rootRevocations?: unknown[]): CertificateDocument => (rootRevocations ? { certificates, rootRevocations } : { certificates });
    const served = doc([C.ingress2, C.reply1, C.reply2]);
    const resolve = (kid: unknown, serves: CertificateDocument, fetches: number, outcome: Outcome, now = NOW): Step => ({ op: 'resolve', kid, now, serves, fetches, outcome });
    const addStep = (document: CertificateDocument, added: string[], now = NOW): Step => ({ op: 'add', document, now, added: [...added].sort() });
    const replyCase = (name: string, steps: Step[], after: AnchorStateSnapshot, extra: { model?: string; state?: AnchorStateSnapshot } = {}) =>
        add({ name, group: 'reply-key', directory: { env: 'prod' }, steps, after, ...extra });
    const unknown = no('reply_signing_key_unknown');
    replyCase('a known kid, resolved with no fetch', [addStep(doc([C.ingress2, C.reply1]), [keys.reply1.kid]), resolve(keys.reply1.kid, served, 0, ok(reply1))],
        slots({ 'prod/reply-sign-p256': 1 }));
    replyCase('an unknown kid, resolved by one fetch that brings it; then known', [
        addStep(doc([C.reply1]), [keys.reply1.kid]), resolve(keys.reply2.kid, served, 1, ok(reply2)), resolve(keys.reply2.kid, served, 0, ok(reply2)),
    ], slots({ 'prod/reply-sign-p256': 2 }));
    replyCase('an unknown kid still unknown after its one fetch: refused, and no second fetch, for it or another, within the interval', [
        addStep(doc([C.reply1]), [keys.reply1.kid]), resolve(keys.attacker.kid, served, 1, unknown), resolve(keys.attacker.kid, served, 0, unknown),
        resolve(keys.small.kid, served, 0, unknown, NOW + REREAD_INTERVAL_S - 1),
    ], slots({ 'prod/reply-sign-p256': 2 }));
    replyCase('a run of unknown kids past the interval: one fetch an interval, never one a kid; a key rotated in found at its first use past it', [
        addStep(doc([C.reply1]), [keys.reply1.kid]), resolve(keys.attacker.kid, doc([C.reply1]), 1, unknown), resolve(keys.small.kid, doc([C.reply1]), 0, unknown, NOW + 1),
        resolve(keys.attacker.kid, doc([C.reply1]), 1, unknown, NOW + REREAD_INTERVAL_S), resolve(keys.reply2.kid, served, 1, ok(reply2), NOW + 2 * REREAD_INTERVAL_S),
    ], slots({ 'prod/reply-sign-p256': 2 }));
    replyCase('a clock set back before the last reread: a miss rereads at once, and the interval runs from that reread', [
        addStep(doc([C.reply1]), [keys.reply1.kid]), resolve(keys.attacker.kid, doc([C.reply1]), 1, unknown), resolve(keys.small.kid, doc([C.reply1]), 1, unknown, NOW - 1),
        resolve(keys.small.kid, doc([C.reply1]), 0, unknown), resolve(keys.small.kid, doc([C.reply1]), 1, unknown, NOW - 1 + REREAD_INTERVAL_S),
    ], slots({ 'prod/reply-sign-p256': 1 }));
    replyCase('a key rotated in, the certificates added before it: found at its first use by one fetch, an add starting no interval', [
        addStep(doc([C.reply1]), [keys.reply1.kid]), resolve(keys.reply2.kid, served, 1, ok(reply2), NOW + 1),
    ], slots({ 'prod/reply-sign-p256': 2 }));
    replyCase('the head names the ingress key\'s kid: its certificate is served, but not as a reply-signing key', [
        resolve(keys.ingress2.kid, served, 1, unknown),
    ], slots({ 'prod/reply-sign-p256': 2 }), { model: 'a key of the other use: the head signed with the masker ingress key' });
    replyCase('a kid that is no kid\'s shape: refused with no fetch', [resolve('not-a-kid', served, 0, unknown), resolve(42, served, 0, unknown)], empty);
    replyCase('a known key past its exp: one fetch, which serves it again, then refused', [
        addStep(doc([C.reply1]), [keys.reply1.kid]), resolve(keys.reply1.kid, doc([C.reply1]), 1, unknown, reply1.exp as number),
    ], slots({ 'prod/reply-sign-p256': 1 }));
    replyCase('a revocation in the reread: the new key refused with its root, and the key held no longer usable', [
        addStep(doc([C.reply1]), [keys.reply1.kid]),
        resolve(keys.reply2.kid, doc([C.reply2], [R.mainByRecovery]), 1, unknown),
        resolve(keys.reply1.kid, doc([C.reply1, C.reply2], [R.mainByRecovery]), 0, unknown),
    ], slots({ 'prod/reply-sign-p256': 1 }, [roots.main.kid]));
    replyCase('a key held below the floor a later certificate raised: version 2 with min_ver 2 read, version 1 no longer usable', [
        addStep(doc([C.reply1]), [keys.reply1.kid]), resolve(keys.reply2.kid, served, 1, ok(reply2)), resolve(keys.reply1.kid, served, 0, unknown),
    ], slots({ 'prod/reply-sign-p256': 2 }));
    replyCase('a reply-signing certificate of another environment in the reread is not added', [
        resolve(keys.small.kid, doc([C.small]), 1, unknown),
    ], empty);
    replyCase('a text nested 408 deep beside the key in the reread is skipped, and the key is resolved', [
        resolve(keys.reply2.kid, doc([signText(roots.main, `${'{"":'.repeat(408)}null${'}'.repeat(408)}`), C.reply2]), 1, ok(reply2)),
    ], slots({ 'prod/reply-sign-p256': 2 }));
    replyCase('a forged revocation in the reread is skipped, and the key it would have stopped is resolved', [
        resolve(keys.reply2.kid, doc([C.reply2], [revocation(roots.unpinned, roots.unpinned.kid, roots.main.kid), `${rp}.${b64(rflip)}`]), 1, ok(reply2)),
    ], slots({ 'prod/reply-sign-p256': 2 }));
    // An entry that is not a text is a refused one, skipped; a member past the document's two is ignored (docs/architecture/formats/anchor.md, as
    // both readers read it).
    replyCase('a number and null among the reread\'s certificates are skipped, and the key is resolved', [
        resolve(keys.reply2.kid, { certificates: [5, null, C.reply2] }, 1, ok(reply2)),
    ], slots({ 'prod/reply-sign-p256': 2 }));
    replyCase('a number among the reread\'s revocations is skipped, a member past the document\'s two ignored, and the key is resolved', [
        resolve(keys.reply2.kid, { certificates: [C.reply2], rootRevocations: [5], served: 'by a later core' } as CertificateDocument, 1, ok(reply2)),
    ], slots({ 'prod/reply-sign-p256': 2 }));
    // A certificate read before its start: held, and weighed at its start against the state and the revocations of that moment.
    replyCase('a certificate read before its start is held: refused before it, no floor raised; at its start, at the first lookup, taken with no fetch, the key it passes no longer usable', [
        addStep(doc([C.reply2, C.reply3]), [keys.reply2.kid]), resolve(keys.reply3.kid, doc([C.reply2, C.reply3]), 1, unknown, NOW + 29),
        resolve(keys.reply2.kid, served, 0, ok(reply2), NOW + 29), resolve(keys.reply2.kid, served, 0, unknown, NOW + 30),
        resolve(keys.reply3.kid, served, 0, ok(reply3), NOW + 30),
    ], slots({ 'prod/reply-sign-p256': 3 }));
    replyCase('a certificate held before its start, its root revoked before it starts: refused at its start', [
        addStep(doc([C.reply3]), []), addStep(doc([], [R.mainByRecovery]), [], NOW + 1), resolve(keys.reply3.kid, doc([C.reply3]), 1, unknown, NOW + 30),
    ], slots({}, [roots.main.kid]));
    replyCase('a certificate held before its start, a floor raised past its version before it starts: refused at its start', [
        addStep(doc([C.reply3]), []), addStep(doc([C.reply4]), [keys.reply4.kid], NOW + 1), resolve(keys.reply3.kid, doc([C.reply3, C.reply4]), 1, unknown, NOW + 30),
    ], slots({ 'prod/reply-sign-p256': 4 }));

    // ---- a release's anchor, compiled under the format's grammar ----
    // The main root in other spellings of the same key, and its x cut to 31 bytes, each kid recomputed over the text so that the
    // grammar alone refuses it: node:crypto imports each spelling as the main root, which a verifier leaving the text to it compiles.
    const mainJwk = roots.main.jwk;
    const otherAlphabet = (text: string): string => text.replaceAll('-', '+').replaceAll('_', '/');
    const spellings: [string, string, EcPublicJwk][] = [
        ['root-x-padded', 'its x padded with =', { ...mainJwk, x: `${mainJwk.x}=` }],
        ['root-x-unused-bit', 'its x\'s last character with an unused bit set', { ...mainJwk, x: lastBit(mainJwk.x) }],
        ['root-x-other-alphabet', 'its x in base64\'s other alphabet', { ...mainJwk, x: otherAlphabet(mainJwk.x) }],
        ['root-x-leading-zero', 'its x with a leading zero byte, 33 bytes', { ...mainJwk, x: b64(Uint8Array.from([0, ...unb64(mainJwk.x)])) }],
        ['root-x-newline', 'its x with a newline at its end', { ...mainJwk, x: `${mainJwk.x}\n` }],
        ['root-y-padded', 'its y padded with =', { ...mainJwk, y: `${mainJwk.y}=` }],
        ['root-x-31-bytes', 'its x of 31 bytes, its first byte cut', { ...mainJwk, x: b64(unb64(mainJwk.x).subarray(1)) }],
    ];
    for (const [name, what, jwk] of spellings) {
        if (jwk.x === mainJwk.x && jwk.y === mainJwk.y) throw new Error(`the main root ${what} is its canonical text`);
        anchors[name] = { principal: [{ kid: thumbprint(jwk), jwk }], recovery: [pinned('recovery')], floors };
    }
    const floorOf = (floor: number): AnchorSpec => ({ principal: [pinned('main')], recovery: [pinned('recovery')], floors: { 'prod/ingress-p256': floor } });
    const [plusOne, twoPointZero] = [...WRITTEN.keys()];
    anchors['floor-at-the-bound'] = floorOf(MAX_VERSION);
    anchors['floor-written-2.0'] = floorOf(twoPointZero);
    anchors['floor-past-the-bound'] = floorOf(MAX_VERSION + 1);
    anchors['floor-2^53-1'] = floorOf(Number.MAX_SAFE_INTEGER);
    anchors['floor-2^53'] = floorOf(2 ** 53);
    anchors['floor-2^53+1'] = floorOf(plusOne);
    anchors['floor-1.5'] = floorOf(1.5);
    anchors['revoked-an-object'] = { principal: [pinned('main')], recovery: [pinned('recovery')], floors, revoked: {} as unknown as string[] };
    const notCompiled = (name: string, anchor: string) => add({ name, group: 'anchor', anchor, compiles: false, steps: [], after: empty });
    for (const [name, what] of spellings) notCompiled(`a release's main root, ${what}, its kid recomputed over that text: not compiled`, name);
    add({ name: 'a release\'s main root in its one spelling: compiled, and its certificate accepted', group: 'anchor',
        steps: [cert(C.ingress2, ok(ingress2))], after: slots({ 'prod/ingress-p256': 2 }) });
    add({ name: `a floor at the bound, ${MAX_VERSION}: compiled, and in force`, group: 'anchor', anchor: 'floor-at-the-bound',
        steps: [cert(C.ingress2, no('anchor_rollback'))], after: empty });
    add({ name: 'a floor written 2.0: compiled as the floor 2, one value as a JavaScript reader reads it', group: 'anchor', anchor: 'floor-written-2.0',
        steps: [cert(C.ingress1, no('anchor_rollback')), cert(C.ingress2, ok(ingress2))], after: slots({ 'prod/ingress-p256': 2 }) });
    notCompiled(`a floor past the bound, ${MAX_VERSION + 1}: not compiled`, 'floor-past-the-bound');
    notCompiled('a floor of 2^53 - 1: not compiled', 'floor-2^53-1');
    notCompiled('a floor of 2^53: not compiled', 'floor-2^53');
    notCompiled('a floor written 2^53 + 1, which a double reads as 2^53: not compiled', 'floor-2^53+1');
    notCompiled('a floor of 1.5: not compiled', 'floor-1.5');
    notCompiled('a release\'s revoked roots an object, not a list: not compiled', 'revoked-an-object');
    // A member past the grammar's, in the anchor or in a root's entry, and a kid twice in one role, each not compiled: a
    // misspelled revoked would build a release that trusts the root it meant to revoke, a misspelled floors one with no floor.
    const spec = (extra: Record<string, unknown>, principal = [pinned('main')], recovery = [pinned('recovery')]) => ({ principal, recovery, ...extra }) as unknown as AnchorSpec;
    anchors['revoked-misspelled'] = spec({ floors, revoke: [roots.main.kid] }, [pinned('main'), pinned('next')]);
    anchors['floors-misspelled'] = spec({ floor: { 'prod/ingress-p256': 5 } });
    anchors['anchor-extra-member'] = spec({ floors, comment: 'the release of 2027-01' });
    anchors['root-entry-extra-member'] = spec({ floors }, [{ ...pinned('main'), role: 'main' } as ReturnType<typeof pinned>]);
    anchors['main-root-twice'] = spec({ floors }, [pinned('main'), pinned('main')]);
    anchors['recovery-root-twice'] = spec({ floors }, [pinned('main')], [pinned('recovery'), pinned('recovery')]);
    notCompiled('a release with revoked misspelled revoke: not compiled, which would trust the root it means to revoke', 'revoked-misspelled');
    notCompiled('a release with floors misspelled floor: not compiled, which would have no floor', 'floors-misspelled');
    notCompiled('a release with a member past its four: not compiled', 'anchor-extra-member');
    notCompiled('a release\'s main root with a member past kid and jwk: not compiled', 'root-entry-extra-member');
    notCompiled('a release pinning its main root twice: not compiled', 'main-root-twice');
    notCompiled('a release pinning its recovery root twice: not compiled', 'recovery-root-twice');
    // Its revoked roots are read as a set, as a snapshot's are: a root listed twice is revoked once.
    anchors['revoked-twice'] = spec({ floors, revoked: [roots.main.kid, roots.main.kid] }, [pinned('main'), pinned('next')]);
    add({ name: 'a release listing its revoked root twice: compiled, the list read as a set', group: 'anchor', anchor: 'revoked-twice',
        steps: [cert(C.ingress2, no('anchor_root_revoked')), cert(C.byNext, ok(byNext))], after: slots({ 'prod/ingress-p256': 4 }) });

    // ---- a client's snapshot of its state, read back ----
    // What a state writes and nothing else: no snapshot is the empty state; an object of minVer and revoked, each
    // optional, never null, nothing past them. Anything else is refused, never read as the empty state: a client that
    // read a damaged snapshot so would forget every floor and revocation it had seen.
    const notLoaded = (name: string, state: unknown) => add({ name, group: 'snapshot', state: state as AnchorStateSnapshot, loads: false, steps: [], after: empty });
    const kid = (name: RootName) => roots[name].kid;
    for (const [what, state] of [['a string', 'x'], ['a number', 5], ['true', true], ['false', false], ['0', 0], ['the empty string', ''], ['a list', []]] as const) {
        notLoaded(`a snapshot that is ${what}: not loaded`, state);
    }
    for (const [what, value] of [['a number', 5], ['true', true], ['null', null], ['a list', []], ['the empty string', '']] as const) {
        notLoaded(`a snapshot whose minVer is ${what}: not loaded`, { minVer: value, revoked: [] });
    }
    notLoaded('a snapshot whose revoked is null: not loaded', { minVer: {}, revoked: null });
    notLoaded('a snapshot whose revoked is a string: not loaded', { minVer: {}, revoked: kid('main') });
    notLoaded('a snapshot whose revoked lists a text that is no kid: not loaded', { minVer: {}, revoked: ['not a kid'] });
    notLoaded('a snapshot with revoked misspelled revoke: not loaded, which would forget the revocation', { minVer: {}, revoke: [kid('main')] });
    notLoaded('a snapshot with a member named __proto__: not loaded', { minVer: {}, revoked: [], ['__proto__']: { revoked: [] } });
    for (const [what, value] of [[`past the bound, ${MAX_VERSION + 1}`, MAX_VERSION + 1], ['1.5', 1.5], ['-1', -1], ['true', true]] as const) {
        notLoaded(`a snapshot's min_ver ${what}: not loaded`, { minVer: { 'prod/ingress-p256': value }, revoked: [] });
    }
    notLoaded('a snapshot\'s min_ver of a slot no format names: not loaded', { minVer: { 'prod/sign-p256': 1 }, revoked: [] });
    const snapshotCase = (name: string, state: AnchorStateSnapshot | null, steps: Step[], after: AnchorStateSnapshot) => add({ name, group: 'snapshot', state, steps, after });
    snapshotCase('no snapshot, null: the empty state', null, [cert(C.ingress2, ok(ingress2))], slots({ 'prod/ingress-p256': 2 }));
    snapshotCase('a snapshot of no member: the empty state', {} as AnchorStateSnapshot, [cert(C.ingress2, ok(ingress2))], slots({ 'prod/ingress-p256': 2 }));
    snapshotCase('a snapshot without revoked: none revoked, its min_ver in force', { minVer: { 'prod/ingress-p256': 3 } } as unknown as AnchorStateSnapshot,
        [cert(C.ingress2, no('anchor_rollback'))], slots({ 'prod/ingress-p256': 3 }));
    snapshotCase('a snapshot without minVer: no min_ver, its revocation in force', { revoked: [kid('main')] } as unknown as AnchorStateSnapshot,
        [cert(C.ingress2, no('anchor_root_revoked'))], slots({}, [kid('main')]));
    snapshotCase('a snapshot\'s revoked out of order and repeated: read as a set, written back sorted', { minVer: {}, revoked: [kid('recovery'), kid('next'), kid('main'), kid('next')] },
        [], slots({}, [kid('main'), kid('next'), kid('recovery')]));
    snapshotCase('a snapshot\'s min_ver written 2.0: read as 2, one value as a JavaScript reader reads it', { minVer: { 'prod/reply-sign-p256': [...WRITTEN.keys()][2] }, revoked: [] },
        [cert(C.reply1, no('anchor_rollback'), 'prod', 'reply-sign-p256')], slots({ 'prod/reply-sign-p256': 2 }));
    snapshotCase(`a snapshot's min_ver at the bound, ${MAX_VERSION}: loaded, and in force`, { minVer: { 'prod/ingress-p256': MAX_VERSION }, revoked: [] },
        [cert(C.ingress3, no('anchor_rollback'))], slots({ 'prod/ingress-p256': MAX_VERSION }));
    // A certificate's pub in the same spellings, its kid recomputed over the text: the one grammar of a key.
    const ec3 = keys.ingress3.public;
    const pubSpelled = (jwk: EcPublicJwk) => ({ ...ingress3, pub: jwk, kid: thumbprint(jwk) });
    mBody('a coordinate of pub padded with =', pubSpelled({ ...ec3, x: `${ec3.x}=` }));
    mBody('a coordinate of pub with an unused bit set', pubSpelled({ ...ec3, x: lastBit(ec3.x) }));
    mBody('a coordinate of pub in base64\'s other alphabet', pubSpelled({ ...ec3, x: otherAlphabet(ec3.x) }));
    mBody('a coordinate of pub with a newline at its end', pubSpelled({ ...ec3, x: `${ec3.x}\n` }));
    mBody('pub\'s y padded with =', pubSpelled({ ...ec3, y: `${ec3.y}=` }));

    // ---- the order of the checks, pair by pair ----
    // For each two checks next to each other in the format's order, a certificate that fails both, refused with the earlier's code: a
    // verifier that runs the two the other way gives the later's. Checks 8 and 9 have no such certificate: exp is past nbf, so no instant
    // is before the one and at or past the other. Being free, they make 7, 9, 8, 10 a verifier's order too, whose pairs 7-9 and 8-10 are
    // held the same way. And the same for a revocation's order.
    const flip = (text: string): string => {
        const [payload, signature] = text.split('.');
        const bytes = unb64(signature);
        bytes[5] ^= 0x01;
        return `${payload}.${b64(bytes)}`;
    };
    const order = (name: string, step: Step, state: AnchorStateSnapshot = empty) => add({ name, group: 'order', state, steps: [step], after: state });
    order('1 before 2: malformed, and signed by a root no release pins', cert(signBody(roots.unpinned, { ...byUnpinned, v: 1 }), no('anchor_malformed')));
    order('2 before 3: a root no release pins, and revoked in the state', cert(C.byUnpinned, no('anchor_root_unknown')), slots({}, [roots.unpinned.kid]));
    order('3 before 4: a root revoked in the state, and the recovery root', cert(C.byRecovery, no('anchor_root_revoked')), slots({}, [roots.recovery.kid]));
    order('4 before 5: the recovery root, and a broken signature', cert(flip(C.byRecovery), no('anchor_use_mismatch')));
    order('5 before 6: a broken signature, and another environment', cert(flip(C.staging), no('anchor_signature_invalid')));
    order('6 before 7: another environment, and another use', cert(C.staging, no('anchor_env_mismatch'), 'prod', 'reply-sign-p256'));
    order('7 before 8: another use, and not yet valid', cert(C.ingress2, no('anchor_use_mismatch'), 'prod', 'reply-sign-p256', nbf2 - 1));
    order('7 before 9: another use, and expired', cert(C.ingress2, no('anchor_use_mismatch'), 'prod', 'reply-sign-p256', exp2));
    const zeroKid = signBody(roots.main, { ...ingress2, kid: b64(new Uint8Array(32)) });
    order('8 before 10: not yet valid, and a kid that is no key\'s thumbprint', cert(zeroKid, no('anchor_not_yet_valid'), 'prod', 'ingress-p256', nbf2 - 1));
    order('9 before 10: expired, and a kid that is no key\'s thumbprint', cert(zeroKid, no('anchor_expired'), 'prod', 'ingress-p256', exp2));
    order('10 before 11: a kid that is another key\'s thumbprint, and a version below the floor', cert(signBody(roots.main, { ...ingress1, kid: keys.ingress3.kid }), no('anchor_kid_mismatch')));
    const revocationOrder = (name: string, text: string, code: AnchorCode) => add({ name, group: 'order', steps: [revoke(text, no(code))], after: empty });
    revocationOrder('a revocation, its format before its signer: a member past its three, signed by a root no release pins',
        signText(roots.unpinned, canonicalJson({ typ: REVOCATION_TYPE, iss: roots.unpinned.kid, revokes: roots.main.kid, env: 'prod' })), 'anchor_malformed');
    revocationOrder('a revocation, its signer before its signature: signed by the main root, the signature broken',
        flip(byMain), 'anchor_use_mismatch');
    revocationOrder('a revocation, its signature before the root it revokes: a root no release pins, the signature broken',
        flip(ofUnpinned), 'anchor_signature_invalid');

    // ---- canonical JSON and thumbprints ----
    const emoji = String.fromCodePoint(0x1f600);
    const privateUse = String.fromCharCode(0xe000);
    const canonical: [string, unknown, string][] = [
        ['members sorted, null', { b: 1, a: null }, '{"a":null,"b":1}'],
        ['sorted at every level', { z: { y: 'x', b: 0 }, a: 'q' }, '{"a":"q","z":{"b":0,"y":"x"}}'],
        ['names sorted by UTF-16 code units: - B _ a', { a: 1, B: 2, _: 3, '-': 4 }, '{"-":4,"B":2,"_":3,"a":1}'],
        ['names sorted by UTF-16 code units, not code points: U+1F600 before U+E000', { [privateUse]: 1, [emoji]: 2 }, `{"${emoji}":2,"${privateUse}":1}`],
        ['the integer bounds', { max: 9007199254740991, zero: 0 }, '{"max":9007199254740991,"zero":0}'],
        ['the empty object, the empty string', { e: '', o: {} }, '{"e":"","o":{}}'],
        ['the escapes JSON writes, and nothing else escaped', { s: `q"b${BS}s\n\t\r\b\f${String.fromCharCode(0x1f)}${String.fromCharCode(0x7f)}${String.fromCharCode(0x2028)}/${String.fromCharCode(0xe9)}${emoji}` },
            `{"s":"q${BS}"b${BS}${BS}s${BS}n${BS}t${BS}r${BS}b${BS}f${BS}u001f${String.fromCharCode(0x7f)}${String.fromCharCode(0x2028)}/${String.fromCharCode(0xe9)}${emoji}"}`],
        ['a body: the ingress key\'s certificate', ingress2, canon2],
    ];
    for (const [name, value, text] of canonical) {
        if (canonicalJson(value) !== text) throw new Error(`the canonical JSON of "${name}" is not the text written out for it`);
    }
    const refusedCanonical: [string, unknown][] = [
        ['a float', { a: 1.5 }], ['a negative integer', { a: -1 }], ['2^53, past the safe integers', { a: 9007199254740992 }],
        ['a boolean', { a: true }], ['a list', { a: [1] }], ['a lone surrogate', { a: String.fromCharCode(0xd800) }],
    ];
    const thumbprints: [string, Record<string, unknown>, string][] = [
        ['RFC 9449: the P-256 key of its examples, and the thumbprint it prints for it', { kty: 'EC', x: 'l8tFrhx-34tV3hRICRDY9zCkDlpBhF42UQUfWVAWBFs', y: '9VE4jf_Ok_o64zbTTlcuNJajHmt6v9TDVrU0CdvGRDA', crv: 'P-256' }, '0ZcOCORZNYy-DWpqq30jZyJGHTN0d2HglBV3uiguA4I'],
        ['the main root', { ...roots.main.jwk }, roots.main.kid],
        ['the key whose x is 5', { ...keys.small.public }, keys.small.kid],
        ['members past the required ones are not hashed', { ...keys.ingress2.public, kid: 'x', use: 'sig', alg: 'ES256' }, keys.ingress2.kid],
    ];
    for (const [name, jwk, kid] of thumbprints) {
        if (thumbprint(jwk as EcPublicJwk) !== kid) throw new Error(`the thumbprint of "${name}" is not ${kid}`);
    }
    const required = (jwk: Record<string, unknown>) => canonicalJson({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y });

    return {
        format: 'gbkey/1',
        note: 'The vectors of gbkey/1 (docs/architecture/formats/anchor.md). TEST MATERIAL ONLY: every root and key here is a test key, the roots\' private JWKs published on purpose. '
            + 'Each case runs its steps in order on one state, which starts as `state` (an AnchorStateSnapshot, or null for none) under the anchor it names, and must end as `after`. '
            + 'A case with `compiles: false` names an anchor a verifier refuses to compile, one with `loads: false` a `state` it refuses to load; neither has a step. '
            + 'A certificate step verifies `text` for a client of `env` about to use the key as `use`, at `now` (seconds): `outcome` is the key accepted, or the refusal code. '
            + 'A revocation step accepts `text`. A case with `directory` holds one reply-signing key directory of that environment: an add step verifies a document '
            + 'and holds the kids `added`; a resolve step looks `kid` up at `now`, the fetch serving `serves`, and must call the fetch exactly `fetches` times in that step, '
            + `the case's lookups one directory's, which rereads on a miss only ${REREAD_INTERVAL_S} seconds or more after its last reread that answered; `
            + 'a certificate read before its start is held and weighed at the first miss at or past its start, against the state of that moment. '
            + 'canonical: a value and its canonical JSON (and its UTF-8, in hex); refusedCanonical: values no body holds; thumbprints: a JWK and its RFC 7638 thumbprint. Text is ASCII, every other character escaped.',
        now: NOW,
        roots: rootMaterial,
        keys,
        anchors,
        canonical: canonical.map(([name, value, text]) => ({ name, value, canonical: text, utf8: Buffer.from(text, 'utf8').toString('hex') })),
        refusedCanonical: refusedCanonical.map(([name, value]) => ({ name, value })),
        thumbprints: thumbprints.map(([name, jwk, kid]) => ({ name, jwk, canonical: required(jwk), kid })),
        cases,
    };
}

/** The file's text: ASCII JSON, each floor JSON.stringify cannot write in place of its stand-in, once (WRITTEN). */
export function vectorsText(vectors: Record<string, unknown>): string {
    let text = asciiJson(vectors);
    for (const [standIn, written] of WRITTEN) {
        const parts = text.split(String(standIn));
        if (parts.length !== 2) throw new Error(`the stand-in ${standIn} is not once in the file`);
        text = parts.join(written);
    }
    return text;
}

/** JSON in ASCII: every character past it, DEL included, as its escape, so that no gate reads a byte it must explain. */
export function asciiJson(value: unknown): string {
    const text = JSON.stringify(value, null, 1);
    let out = '';
    for (let i = 0; i < text.length; i++) {
        const unit = text.charCodeAt(i);
        out += unit < 0x7f ? text[i] : `${BS}u${unit.toString(16).padStart(4, '0')}`;
    }
    return `${out}\n`;
}

if (invokedAsScript(import.meta.filename)) {
    const vectors = buildVectors(process.argv.includes('--fresh'));
    writeFileSync(VECTORS_FILE, vectorsText(vectors));
    process.stdout.write(`${VECTORS_FILE}: ${(vectors.cases as unknown[]).length} cases\n`);
}
