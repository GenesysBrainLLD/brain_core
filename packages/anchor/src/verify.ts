// The minimal verifier of the anchor: what the CLI and the TypeScript SDK run before they trust a key of the masker -- the Python SDK its
// twin --, and what the masker runs on its own keys at its start. The core serves the certificates as a transport (GET /v1/masker/certificates):
// it cannot forge one, and the rollback state and the short validity limit what it can do by hiding one or serving an old one. THE
// CHECKS run in the format's order, the format itself read strictly first (gbkey.ts), and the first that fails gives its code. THE ROOTS
// are those of the anchor a client is given, its installation's, each in its role: Rp signs the operational certificates, Rr only Rp's
// revocation, which stops a client whose anchor pins no other live main root -- Rp's certificates refused as revoked, Rr's as the wrong
// use --: it seals nothing until it is given an anchor with the new root, since nothing here adds a root at run time. THE ROLLBACK STATE is
// per (env, use): hot, the highest min_ver a client has seen, kept if it can; cold, the anchor's floor, all a client without state has; a
// ver below either is refused, though still valid.
// Time is the caller's, in seconds, so a test decides nbf and exp to the second. The reply-signing key a client looks up by kid is
// replyKeys.ts's; the normative text of the whole is docs/architecture/formats/anchor.md.

import { verify, type KeyObject } from 'node:crypto';
import {
    ENVS, MAX_VERSION, USES, ecPublicKey, isKid, parseCertificate, parseRevocation, refuse, thumbprint,
    type EcPublicJwk, type Env, type Slot, type Use,
} from './gbkey.ts';

/** A root an anchor pins: its kid, the thumbprint of its P-256 public key. */
export type PinnedRoot = { readonly kid: string; readonly jwk: EcPublicJwk };

/** The anchor as a client is given it. */
export type AnchorSpec = {
    /** Rp, the main roots: they sign the operational certificates. */
    readonly principal: readonly PinnedRoot[];
    /** Rr, the recovery roots: they sign only a main root's revocation. */
    readonly recovery: readonly PinnedRoot[];
    /** The cold rollback state: the minimum version, per (env, use). */
    readonly floors?: Readonly<Partial<Record<Slot, number>>>;
    /** Main roots it knows revoked: an anchor made after a compromise lists the old one here. */
    readonly revoked?: readonly string[];
};

/** An anchor ready to verify against: its roots' keys imported once. */
export type CompiledAnchor = {
    readonly principal: ReadonlyMap<string, KeyObject>;
    readonly recovery: ReadonlyMap<string, KeyObject>;
    readonly floors: ReadonlyMap<Slot, number>;
    readonly revoked: ReadonlySet<string>;
};

/** Every slot an anchor may name. */
export const SLOTS: readonly Slot[] = Object.freeze(ENVS.flatMap((env) => USES.map((use) => `${env}/${use}` as Slot)));

/**
 * A version's integer, from 0 to MAX_VERSION, read by its value as JSON holds a number -- 2 and 2.0 are one, as a JavaScript
 * reader reads them and as the Python twin reads them too --, or null. An anchor's floor and a snapshot's min_ver.
 */
function versionNumber(value: unknown): number | null {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_VERSION ? value : null;
}

/**
 * A JSON object -- not null, not a list -- with no member past `allowed`: an anchor, a root's entry and a snapshot hold
 * what their writer writes and nothing else, so that a misspelled member is refused rather than read as absent.
 */
function objectOf(value: unknown, allowed: readonly string[]): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every((name) => allowed.includes(name));
}

/**
 * The anchor a client is given, checked, its grammar the format's wherever the two meet (docs/architecture/formats/anchor.md, "The anchor a client is
 * given"), so that every verifier takes the same anchors: no member past principal, recovery, floors and revoked, nor past a root's
 * kid and jwk; each root a P-256 key in `pub`'s grammar. Anything else is a TypeError, never a refusal code.
 */
export function compileAnchor(spec: AnchorSpec): CompiledAnchor {
    const s: unknown = spec;
    if (!objectOf(s, ['principal', 'recovery', 'floors', 'revoked']) || !Array.isArray(s.principal) || !Array.isArray(s.recovery)) {
        throw new TypeError('an anchor lists its main roots and its recovery roots, and holds nothing past them but its floors and its revoked roots');
    }
    if (s.floors !== undefined && (s.floors === null || typeof s.floors !== 'object' || Array.isArray(s.floors))) throw new TypeError('an anchor\'s floors are an object of slots');
    if (s.revoked !== undefined && !Array.isArray(s.revoked)) throw new TypeError('an anchor\'s revoked roots are a list of kids');
    const importRoots = (roots: readonly PinnedRoot[], role: string): Map<string, KeyObject> => {
        const out = new Map<string, KeyObject>();
        for (const root of roots) {
            // The grammar first, then the kid over the text it read: node:crypto takes a root's coordinate padded, in base64's
            // other alphabet, with a newline, an unused bit set or a leading zero byte as the same key, which the Python twin
            // refuses.
            if (!objectOf(root, ['kid', 'jwk'])) throw new TypeError(`a ${role} root is its kid and its jwk, nothing else`);
            const ec = ecPublicKey(root.jwk);
            if (ec === null) throw new TypeError(`a ${role} root is a P-256 key in the format's grammar: its JWK exactly crv, kty, x and y, each coordinate 32 bytes in its one spelling, below the field's prime, a point of the curve`);
            if (!isKid(root.kid) || thumbprint(ec.jwk) !== root.kid) throw new TypeError(`a ${role} root's kid is its key's thumbprint`);
            if (out.has(root.kid)) throw new TypeError(`the ${role} root ${root.kid} is pinned twice`);
            out.set(root.kid, ec.key);
        }
        return out;
    };
    const principal = importRoots(spec.principal, 'main');
    const recovery = importRoots(spec.recovery, 'recovery');
    for (const kid of principal.keys()) if (recovery.has(kid)) throw new TypeError(`the root ${kid} is pinned in both roles`);
    if (principal.size === 0) throw new TypeError('an anchor pins at least one main root');
    const floors = new Map<Slot, number>();
    for (const [slot, floor] of Object.entries(spec.floors ?? {})) {
        if (!SLOTS.includes(slot as Slot)) throw new TypeError(`no slot ${slot}`);
        const n = versionNumber(floor);
        if (n === null) throw new TypeError(`the floor of ${slot} is an integer from 0 to ${MAX_VERSION}, a version's bound`);
        floors.set(slot as Slot, n);
    }
    const revoked = new Set<string>();
    for (const kid of spec.revoked ?? []) {
        if (!principal.has(kid)) throw new TypeError(`an anchor revokes only a main root it pins: ${kid}`);
        revoked.add(kid);
    }
    return { principal, recovery, floors, revoked };
}

/** The hot state a client keeps between verifications: the highest min_ver per slot, and the main roots it saw revoked. */
export interface AnchorState {
    minVerSeen(slot: Slot): number;
    raiseMinVer(slot: Slot, minVer: number): void;
    isRevoked(root: string): boolean;
    markRevoked(root: string): void;
}

/** A state as a client persists it: plain data, written and read back whole. */
export type AnchorStateSnapshot = { readonly minVer: Readonly<Partial<Record<Slot, number>>>; readonly revoked: readonly string[] };

/** A state in memory, from a snapshot or empty: an SDK in an ephemeral environment has only this, and the cold floors. */
export function memoryAnchorState(given?: AnchorStateSnapshot | null): AnchorState & { snapshot(): AnchorStateSnapshot } {
    const from: unknown = given ?? {};
    const minVer = new Map<Slot, number>();
    // A snapshot read back is held to what a state writes: a list of kids, versions within the format's. No snapshot is an empty
    // state; a snapshot is an object of `minVer` and `revoked`, each optional -- absent is none, as the Python twin reads it --, never
    // null, nothing past them: one of another type is refused, never read as the empty state, which would forget every floor and
    // revocation the client saw.
    if (!objectOf(from, ['minVer', 'revoked']) || (from.minVer !== undefined && (from.minVer === null || typeof from.minVer !== 'object' || Array.isArray(from.minVer)))) {
        throw new TypeError('a snapshot is an object of minVer, an object of slots, and revoked, or none');
    }
    const listed: unknown = from.revoked === undefined ? [] : from.revoked;
    if (!Array.isArray(listed) || !listed.every(isKid)) throw new TypeError('a snapshot\'s revoked is a list of kids');
    const revoked = new Set<string>(listed);
    for (const [slot, v] of Object.entries(from.minVer ?? {})) {
        const n = versionNumber(v);
        if (!SLOTS.includes(slot as Slot) || n === null) throw new TypeError(`a snapshot's min_ver of ${slot}`);
        minVer.set(slot as Slot, n);
    }
    return {
        minVerSeen: (slot) => minVer.get(slot) ?? 0,
        raiseMinVer: (slot, v) => { if (v > (minVer.get(slot) ?? 0)) minVer.set(slot, v); },
        isRevoked: (root) => revoked.has(root),
        markRevoked: (root) => { revoked.add(root); },
        snapshot: () => ({ minVer: Object.fromEntries(minVer), revoked: [...revoked].sort() }),
    };
}

/**
 * `state` as a verification reads it, raised by none: what a certificate read before its start is checked against, and what a client
 * weighs the certificates it keeps against, so that no floor rises and no root is marked but where a key is taken.
 */
export function unraisedState(state: AnchorState): AnchorState {
    return { minVerSeen: (slot) => state.minVerSeen(slot), raiseMinVer: () => {}, isRevoked: (root) => state.isRevoked(root), markRevoked: () => {} };
}

/** A key a certificate vouched for, as the client may use it. */
export type VerifiedKey = {
    readonly env: Env;
    readonly use: Use;
    readonly kid: string;
    readonly pub: EcPublicJwk;
    readonly ver: number;
    readonly minVer: number;
    readonly nbf: number;
    readonly exp: number;
    readonly replaces: string | null;
    /** The main root that signed. */
    readonly issuer: string;
};

/** What a client expects of a certificate: its own environment, the use it is about to make, and now, in seconds. */
export type Expectation = { readonly env: Env; readonly use: Use; readonly now: number };

/** An instant of the caller's, in seconds; a TypeError, not a refusal, for anything else. */
export function checkNow(now: unknown): number {
    if (typeof now !== 'number' || !Number.isSafeInteger(now) || now < 0) throw new TypeError('now is a non-negative integer of seconds');
    return now;
}

/** What a client expects, checked: an environment and a use the format names, and an instant. */
function checkExpectation(expect: Expectation): Expectation {
    if (!ENVS.includes(expect.env)) throw new TypeError(`a client's environment is one of ${ENVS.join(', ')}`);
    if (!USES.includes(expect.use)) throw new TypeError(`a use is one of ${USES.join(', ')}`);
    return { env: expect.env, use: expect.use, now: checkNow(expect.now) };
}

/**
 * A certificate checked in the format's order, its key returned, and the hot rollback state raised to its min_ver; or an
 * AnchorRefused with the first check that fails.
 */
export function verifyCertificate(anchor: CompiledAnchor, state: AnchorState, certificate: unknown, expect: Expectation): VerifiedKey {
    const { env, use, now } = checkExpectation(expect);
    const { body, payload, signature } = parseCertificate(certificate);
    const main = anchor.principal.get(body.iss);
    const recovery = anchor.recovery.has(body.iss);
    if (main === undefined && !recovery) refuse('anchor_root_unknown', `no pinned root is ${body.iss}`);
    if (anchor.revoked.has(body.iss) || state.isRevoked(body.iss)) refuse('anchor_root_revoked', `the root ${body.iss} is revoked`);
    if (main === undefined) refuse('anchor_use_mismatch', 'a recovery root signs only a main root\'s revocation, never a certificate');
    if (!verify('sha256', payload, { key: main, dsaEncoding: 'ieee-p1363' }, signature)) refuse('anchor_signature_invalid', 'the root\'s signature does not hold');
    if (body.env !== env) refuse('anchor_env_mismatch', `a ${body.env} certificate for a ${env} client`);
    if (body.use !== use) refuse('anchor_use_mismatch', `a ${body.use} certificate where ${use} is wanted`);
    if (now < body.nbf) refuse('anchor_not_yet_valid', `valid from ${body.nbf}, now ${now}`);
    if (now >= body.exp) refuse('anchor_expired', `valid until ${body.exp}, now ${now}`);
    if (thumbprint(body.pub) !== body.kid) refuse('anchor_kid_mismatch', 'the kid is not the key\'s RFC 7638 thumbprint');
    const slot: Slot = `${body.env}/${body.use}`;
    const floor = Math.max(anchor.floors.get(slot) ?? 0, state.minVerSeen(slot));
    if (body.ver < floor) refuse('anchor_rollback', `version ${body.ver} below ${floor} for ${slot}`);
    state.raiseMinVer(slot, body.min_ver);
    return {
        env: body.env, use: body.use, kid: body.kid, pub: body.pub, ver: body.ver, minVer: body.min_ver,
        nbf: body.nbf, exp: body.exp, replaces: body.replaces, issuer: body.iss,
    };
}

/**
 * A main root's revocation, signed by a recovery root, checked and kept in the state: from then on the revoked root's
 * certificates are refused, and, where the anchor pins no other live main root, with them every certificate, since a recovery
 * root's are always. The order: the format,
 * the signer pinned and a recovery root (a main root revokes nothing), its signature, the revoked root a pinned main one.
 */
export function acceptRevocation(anchor: CompiledAnchor, state: AnchorState, revocation: unknown): { readonly revoked: string } {
    const { body, payload, signature } = parseRevocation(revocation);
    const signer = anchor.recovery.get(body.iss);
    if (signer === undefined) {
        refuse(anchor.principal.has(body.iss) ? 'anchor_use_mismatch' : 'anchor_root_unknown', `${body.iss} is no pinned recovery root`);
    }
    if (!verify('sha256', payload, { key: signer, dsaEncoding: 'ieee-p1363' }, signature)) refuse('anchor_signature_invalid', 'the recovery root\'s signature does not hold');
    if (!anchor.principal.has(body.revokes)) refuse('anchor_root_unknown', `${body.revokes} is no pinned main root`);
    state.markRevoked(body.revokes);
    return { revoked: body.revokes };
}
