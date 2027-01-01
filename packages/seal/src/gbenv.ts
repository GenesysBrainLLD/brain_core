// gbenv/1, the sealed envelope as anyone reads it without its key: a compact JWE,
// ECDH-ES and A256GCM on P-256, its encrypted key empty, its protected header in the clear and in the AEAD's associated
// data, so that the core reads it and cannot change it. One reader for the core, which compares it with the request's
// headers before any statement, and for the masker, which compares it with the core's context and then opens it. Nothing
// here holds a key or opens anything; the client's sealer is packages/client, and the opener services/masker/src/envelope.
//
// THE READER IS STRICT ON THE FORM AND SILENT ON THE MEANING. A segment in another spelling, a header not the canonical JSON of what it
// parses to, a member of no grammar or the format's -- another phase, a conversation's member off a conversation -- is `envelope_malformed`;
// a constant of another value `envelope_alg_unsupported`; a turn's zone off its bounds `zone_invalid`, and a consent that is no mode alone
// `consent_invalid`, each what the client gives and can correct; read for the core, a kid of no ingress key it serves `ingress_key_unknown`.
// Whether the consent is the operation's, the expiry and the operation are the masker's.

import { canonicalHeaderJson } from '../../anchor/src/canonicalJson.ts';
import { decodeBase64url, ecPublicKey, isKid, type EcPublicJwk } from '../../anchor/src/index.ts';
import type { QuestionWant } from '../../masker-wire/src/index.ts';
import { OPENED_TOOL_NAMES } from '../../masker-wire/src/tools.ts';
import { SELECTOR } from '../../masker-wire/src/typed.ts';
import { isCopies } from '../../masker-wire/src/copies.ts';
import { CONVERSATION_HEADERS, CONVERSATION_MEMBERS, CONVERSATION_OPTIONS, conversationMemberHolds } from './conversation.ts';
import { ENVELOPE_LENGTH_BYTES } from './envelopePlaintext.ts';
import { IDEMPOTENCY_KEY, MINTED_PROJECT_ID, MINTED_SPACE_ID, UUID_V4 } from './formats.ts';

/** The operations a sealed envelope names: the four, and each tool opened to outside agents by its name. */
export const ENVELOPE_OPERATIONS = Object.freeze(['ingest', 'search', 'chat', 'history', ...OPENED_TOOL_NAMES] as const);
export type EnvelopeOperation = typeof ENVELOPE_OPERATIONS[number];

/** The phases an envelope names: its creation, the one every operation served takes. */
export const ENVELOPE_PHASES = Object.freeze(['create'] as const);
export type EnvelopePhase = typeof ENVELOPE_PHASES[number];

/** The longest an envelope's validity runs, in seconds. */
export const ENVELOPE_MAX_TTL_SECONDS = 60;

/** The clock's tolerance on `iat` and `exp`, at the admission alone. */
export const ENVELOPE_SKEW_SECONDS = 5;

/** The overlap of a client's previous key after a rotation: the envelope's 60 s and the 5 of tolerance. */
export const KEY_OVERLAP_SECONDS = ENVELOPE_MAX_TTL_SECONDS + ENVELOPE_SKEW_SECONDS;

/** The most Spaces an envelope names. */
export const ENVELOPE_MAX_SPACES = 50;

/** `sid`: the SHA-256 of the credential the client calls with, as the core keeps it, 64 lowercase hex. */
const SID = /^[a-f0-9]{64}$/;

/** `mid`: a UUIDv4 a sealing, in lowercase. */
const MID = UUID_V4;

/**
 * The most characters a protected segment holds, the base64url of 16 KiB, past twice its largest shape, 50 Spaces and a few hundred bytes:
 * it is read before any credential, on the one kind of route the boundary's budget does not bound (services/core/src/http/server.ts, a
 * route's `media`), so it is held before it is decoded, and a member with no bound of its own has this one.
 */
export const ENVELOPE_PROTECTED_MAX_CHARACTERS = 21_848;

/** The characters of base64url without padding for `bytes` bytes. */
const base64urlLength = (bytes: number): number => Math.ceil((bytes * 4) / 3);

/** The most bytes a compact envelope of a class takes (envelopePlaintext.ts): its protected segment at its most, its IV, ciphertext and tag, four dots. */
export function envelopeBytesOf(classBytes: number): number {
    return ENVELOPE_PROTECTED_MAX_CHARACTERS + 4 + base64urlLength(12) + base64urlLength(ENVELOPE_LENGTH_BYTES + classBytes) + base64urlLength(16);
}

/** What the consent says, as the envelope carries it: its mode, and nothing else; whether it is given is the masker's to judge. */
export type EnvelopeConsent = { readonly mode: 'masked' } | { readonly mode: 'clear' };

/** The protected header of a gbenv/1 envelope, every member in its grammar. */
export type EnvelopeHeader = {
    readonly typ: 'gb-sealed+jwe';
    readonly cty: 'application/json';
    readonly alg: 'ECDH-ES';
    readonly enc: 'A256GCM';
    readonly v: 1;
    readonly epk: EcPublicJwk;
    readonly kid: string;
    readonly ws: string;
    readonly sp: readonly string[];
    readonly sid: string;
    readonly op: EnvelopeOperation;
    readonly ph: EnvelopePhase;
    /** Absent is the masker's consent_missing: the reader passes that on, and holds a present one to its mode. */
    readonly consent?: EnvelopeConsent;
    readonly rpk?: EcPublicJwk;
    readonly idk?: string;
    readonly mid: string;
    readonly iat: number;
    readonly exp: number;
    readonly conv?: string;
    readonly csp?: string;
    readonly msg?: string;
    readonly want?: QuestionWant;
    /** A turn's asker's gesture: the private fact of hers it publishes, by its id. */
    readonly pub?: string;
    /** A turn's speaker's zone, in minutes east of UTC (packages/masker-wire, isZone): what the facts it remembers are written with. */
    readonly zone?: number;
    /** A history's page: how many messages it holds at the most, and the cursor of the page before it. */
    readonly lim?: number;
    readonly cur?: string;
    /** A typed write's selector, its type's id and version (packages/masker-wire, SELECTOR): an ingest's alone, its payload restating it. */
    readonly sel?: string;
    /** The strict tags an ingest's payload holds, each once in code unit order (packages/masker-wire, copies.ts): an ingest's alone. */
    readonly cpy?: readonly string[];
};

export type EnvelopeRefusal = 'envelope_malformed' | 'envelope_alg_unsupported' | 'ingress_key_unknown' | 'zone_invalid' | 'consent_invalid';

/** An envelope read: its header, and its four segments as they came, the encrypted key's being empty. */
export type EnvelopeRead =
    | {
        readonly ok: true;
        readonly header: EnvelopeHeader;
        /** The protected header's base64url, which is the AEAD's associated data. */
        readonly protectedSegment: string;
        readonly iv: Uint8Array;
        readonly ciphertext: Uint8Array;
        readonly tag: Uint8Array;
    }
    | { readonly ok: false; readonly code: EnvelopeRefusal };

const HEADER_MEMBERS: ReadonlySet<string> = new Set([
    'typ', 'cty', 'alg', 'enc', 'v', 'epk', 'kid', 'ws', 'sp', 'sid', 'op', 'ph', 'consent', 'rpk', 'idk', 'mid', 'iat', 'exp', 'conv', 'csp', 'msg', 'want', 'pub',
    'zone', 'lim', 'cur', 'sel', 'cpy',
]);

const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

const instant = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/**
 * A compact form's five segments, read by its first four dots, or null: a split makes a string of each, about 90 MiB of heap for a
 * stranger's 10 MiB of "abc.", read on the one route with no budget before any credential. A dot past them stays
 * in the last segment, which no base64url reads.
 */
function fiveSegments(compact: string): [string, string, string, string, string] | null {
    const dots = [-1];
    for (let n = 0; n < 4; n++) {
        const dot = compact.indexOf('.', dots[n]! + 1);
        if (dot < 0) return null;
        dots.push(dot);
    }
    return [compact.slice(0, dots[1]), compact.slice(dots[1]! + 1, dots[2]), compact.slice(dots[2]! + 1, dots[3]), compact.slice(dots[3]! + 1, dots[4]), compact.slice(dots[4]! + 1)];
}

/**
 * The envelope's header and segments, or why it is none: no key is touched, and no member's meaning is judged. `ingress`, the kids of
 * the ingress keys the core serves, holds the header's `kid` to them; the masker reads with none, its custody deciding its own keys.
 */
export function readEnvelope(compact: unknown, ingress?: ReadonlySet<string>): EnvelopeRead {
    const malformed: EnvelopeRead = { ok: false, code: 'envelope_malformed' };
    if (typeof compact !== 'string') return malformed;
    const segments = fiveSegments(compact);
    if (segments === null || segments[1] !== '') return malformed;
    const [protectedSegment, , ivSegment, ciphertextSegment, tagSegment] = segments;
    if (protectedSegment.length > ENVELOPE_PROTECTED_MAX_CHARACTERS) return malformed;
    const protectedBytes = decodeBase64url(protectedSegment);
    const iv = decodeBase64url(ivSegment, 12);
    const ciphertext = decodeBase64url(ciphertextSegment);
    const tag = decodeBase64url(tagSegment, 16);
    if (protectedBytes === null || iv === null || ciphertext === null || tag === null || protectedBytes.length === 0) return malformed;
    let parsed: unknown;
    try {
        parsed = JSON.parse(decoder.decode(protectedBytes));
    } catch {
        return malformed;
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return malformed;
    const h = parsed as Record<string, unknown>;
    if (Object.keys(h).some((member) => !HEADER_MEMBERS.has(member))) return malformed;
    // A turn's zone off its bounds, by its own code before its spelling is read: a fraction has no canonical JSON.
    if (h.op === 'chat' && h.zone !== undefined && !conversationMemberHolds('zone', h.zone)) return { ok: false, code: 'zone_invalid' };
    // Its one spelling: the canonical JSON of what it parses to, byte for byte, which no member of a second spelling, a space or a repeated name writes.
    let canonical: string;
    try {
        canonical = canonicalHeaderJson(h);
    } catch {
        return malformed;
    }
    if (canonical !== decoder.decode(protectedBytes)) return malformed;
    if (h.typ !== 'gb-sealed+jwe' || h.cty !== 'application/json' || h.alg !== 'ECDH-ES' || h.enc !== 'A256GCM' || h.v !== 1) return { ok: false, code: 'envelope_alg_unsupported' };
    const epk = ecPublicKey(h.epk);
    if (epk === null) return { ok: false, code: 'envelope_alg_unsupported' };
    if (!isKid(h.kid) || typeof h.ws !== 'string' || !MINTED_PROJECT_ID.test(h.ws)) return malformed;
    if (!Array.isArray(h.sp) || h.sp.length < 1 || h.sp.length > ENVELOPE_MAX_SPACES || new Set(h.sp).size !== h.sp.length
        || h.sp.some((space) => typeof space !== 'string' || !MINTED_SPACE_ID.test(space))) return malformed;
    if (typeof h.sid !== 'string' || !SID.test(h.sid) || !(ENVELOPE_OPERATIONS as readonly unknown[]).includes(h.op) || !(ENVELOPE_PHASES as readonly unknown[]).includes(h.ph)) return malformed;
    if (typeof h.mid !== 'string' || !MID.test(h.mid) || !instant(h.iat) || !instant(h.exp)) return malformed;
    if (h.idk !== undefined && (typeof h.idk !== 'string' || !IDEMPOTENCY_KEY.test(h.idk))) return malformed;
    if (h.sel !== undefined && (h.op !== 'ingest' || typeof h.sel !== 'string' || !SELECTOR.test(h.sel))) return malformed;
    if (h.cpy !== undefined && (h.op !== 'ingest' || !isCopies(h.cpy))) return malformed;
    const consent = h.consent as Record<string, unknown> | undefined;
    if (consent !== undefined && (consent === null || typeof consent !== 'object' || Array.isArray(consent) || Object.keys(consent).join() !== 'mode'
        || (consent.mode !== 'masked' && consent.mode !== 'clear'))) return { ok: false, code: 'consent_invalid' };
    let rpk: EcPublicJwk | undefined;
    if (h.rpk !== undefined) {
        const key = ecPublicKey(h.rpk);
        if (key === null) return malformed;
        rpk = key.jwk;
    }
    // A conversation's operation names exactly its members, each of its form, and may name its options, each of its form; any other
    // operation names none.
    const named = h.op === 'chat' || h.op === 'history' ? CONVERSATION_HEADERS[h.op] : [];
    const options = h.op === 'chat' || h.op === 'history' ? CONVERSATION_OPTIONS[h.op] : [];
    for (const member of CONVERSATION_MEMBERS) {
        const held = named.includes(member) || (options.includes(member) && h[member] !== undefined);
        if (held ? !conversationMemberHolds(member, h[member]) : h[member] !== undefined) return malformed;
    }
    if (ingress !== undefined && !ingress.has(h.kid)) return { ok: false, code: 'ingress_key_unknown' };
    const header: EnvelopeHeader = Object.freeze({
        typ: h.typ, cty: h.cty, alg: h.alg, enc: h.enc, v: h.v, epk: epk.jwk, kid: h.kid, ws: h.ws, sp: Object.freeze([...(h.sp as string[])]), sid: h.sid,
        op: h.op as EnvelopeOperation, ph: h.ph as EnvelopePhase, mid: h.mid, iat: h.iat, exp: h.exp,
        ...(consent === undefined ? {} : { consent: Object.freeze({ mode: consent.mode as EnvelopeConsent['mode'] }) }),
        ...(rpk === undefined ? {} : { rpk }),
        ...(h.idk === undefined ? {} : { idk: h.idk as string }),
        ...(h.conv === undefined ? {} : { conv: h.conv as string }),
        ...(h.csp === undefined ? {} : { csp: h.csp as string }),
        ...(h.msg === undefined ? {} : { msg: h.msg as string }),
        ...(h.want === undefined ? {} : { want: h.want as QuestionWant }),
        ...(h.pub === undefined ? {} : { pub: h.pub as string }),
        ...(h.zone === undefined ? {} : { zone: h.zone as number }),
        ...(h.lim === undefined ? {} : { lim: h.lim as number }),
        ...(h.cur === undefined ? {} : { cur: h.cur as string }),
        ...(h.sel === undefined ? {} : { sel: h.sel as string }),
        ...(h.cpy === undefined ? {} : { cpy: Object.freeze([...(h.cpy as readonly string[])]) }),
    });
    return { ok: true, header, protectedSegment, iv, ciphertext, tag };
}
