// gbcap/1, the continuation: a capability the masker seals, after a search's first call, with a key only it
// holds (K_cont, keyring.ts), and that every later call of the request presents: the rehydration's, or an answer's derived masking and
// computations; or, sealed at an opened `private` call's opening, its plan's computation. The masked question's Tier 3 values and its tags'
// forms travel sealed in it and in nothing the stores keep. Its opening and its checks up to the phase are here, in OpeningRefusal's order. Four
// base64url parts, unpadded, apart by dots: the header (ContinuationHeader), canonical JSON the core reads to route the later call and
// cannot change, its ASCII the AEAD's associated data; the nonce, 12 random bytes; the body (ContinuationBody), canonical JSON of what the
// first call binds, AES-256-GCM under K_cont, its values each its UTF-8 in base64url and a question's padded to the length its masked text
// allows at its families' caps (heldToCaps), a search's marked names (`cl`, calls/mark.ts) as eight names at their bound and the families
// they may tie to (`cf`) as all three, so that no value's length shows; the tag. Nothing here logs, nor keeps a key past a call: a sealing's caller zeroes the copy it read
// (calls/questionMask.ts), and an opening zeroes the copy `keyOf` hands it once done, on every return.

import { createCipheriv, createDecipheriv, createHash } from 'node:crypto';
import { decodeBase64url, encodeBase64url, isKid } from '../../../../packages/anchor/src/index.ts';
import { parseTags } from '../../../../packages/gbtag/src/index.ts';
import { ANSWER_REQUEST_MS, CLIENT_MEMORY_ID, EXIT_FAMILIES, MAX_CONTINUATION_CHARS, RELEASE_FAMILIES, type ExitFamily } from '../../../../packages/masker-wire/src/index.ts';
import { CLEAR_NAMES_MOST, CLEAR_NAME_BYTES, FAMILY_CAPS, MINTED_CONVERSATION_ID, familyOf } from '../../../../packages/seal/src/index.ts';
import { canonicalJson } from '../canonicalJson.ts';
import type { Random } from '../codec/gbc1.ts';
import { TIER3_TYPES, type DisplayForm, type Tier3Value } from '../entities.ts';

/** How long a search's continuation lives: the core's request deadline (20 s) and its grace (1 s). */
export const CONTINUATION_SEARCH_SECONDS = 21;

/** How long an answer's continuation lives: the route's deadline for an answer or its reason (ANSWER_REQUEST_MS) and the same grace. */
export const CONTINUATION_ANSWER_SECONDS = ANSWER_REQUEST_MS / 1000 + 1;

/**
 * The phase a continuation authorizes: `rehydrate`, the rows' rehydration after a search for rows; `answer`, the calls an answer or its
 * reason makes of the masker while it works (an agent's search masked, a computation), each for as long as that request may take;
 * `compute`, a plan's computation of an opened `private` call, for as long as the core's request.
 */
export type ContinuationPhase = 'rehydrate' | 'answer' | 'compute';

/** What a continuation is for, its header's `op`: a search's request, a chat's turn, or an opened `private` call's plan. */
export type ContinuationOperation = 'search' | 'chat' | 'private';

/** The operations whose continuation an answer's calls open, its completions and its computations: a search's, and a turn's. */
export const ANSWERING: readonly ContinuationOperation[] = Object.freeze(['search', 'chat']);

const LIFE_SECONDS: Readonly<Record<ContinuationPhase, number>> = Object.freeze({
    rehydrate: CONTINUATION_SEARCH_SECONDS, answer: CONTINUATION_ANSWER_SECONDS, compute: CONTINUATION_SEARCH_SECONDS,
});

const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;

/**
 * The header, in the clear and authenticated, exactly { exp, kid, op, ph, v }: `v` 1, `kid` K_cont's kid it is sealed under, `op` the
 * operation it is for, `ph` the phase it authorizes, `exp` its expiry in seconds since the epoch.
 */
export type ContinuationHeader = { readonly v: 1; readonly kid: string; readonly op: ContinuationOperation; readonly ph: ContinuationPhase; readonly exp: number };

/** Why the effective consent is narrower than the envelope's: the policy lets no family out, or the MCP host is no approved one. */
export type ConsentReason = 'POLICY_REQUIRES_MASKED' | 'HOST_UNVERIFIED';
const CONSENT_REASONS: ReadonlySet<unknown> = new Set<ConsentReason>(['POLICY_REQUIRES_MASKED', 'HOST_UNVERIFIED']);

/** The consent a continuation binds: masked, or clear with the families the request's policy lets out, each once in their order (calls/exit.ts). */
export type BoundConsent = { readonly mode: 'masked' } | { readonly mode: 'clear'; readonly families: readonly ExitFamily[] };

/** What a continuation binds, as the first call bound it. */
export type ContinuationBody = {
    readonly mid: string;
    /** The scope: the workspace and the Spaces the client signed in its payload, the envelope's own first. */
    readonly ws: string;
    readonly sp: readonly string[];
    /** The consent EFFECTIVE: the envelope's, restricted by the policy the first call received to the families it lets out, with the reason where there is one. */
    readonly consent: BoundConsent;
    readonly reason?: ConsentReason;
    /** The RFC 7638 thumbprint of the reply key, which a search's envelope names in either mode (envelope/admission.ts). */
    readonly rpk_fp?: string;
    /** The envelope's credential, and the subject as the core declares it: informative, the core is trusted for authorization. */
    readonly sid: string;
    readonly sub: string;
    /** A turn's: its conversation and its own id, as its envelope named them, which the answer its thread keeps is bound to (gbc/1, kind 7). */
    readonly cv?: string;
    readonly mg?: string;
    /** The Space's epoch the first call ran under, which the second compares. */
    readonly epoch: number;
    /** When it was sealed, in seconds since the epoch, and 16 random bytes in hex. */
    readonly iat: number;
    readonly jti: string;
    /** The SHA-256 of the masked question's UTF-8, 64 lowercase hex (questionDigest), a plan's of its canonical JSON: what a later call is handed. */
    readonly qd: string;
    /** The request's results namespace, 16 lowercase hex minted at the question's call: every handle of the request's computations names it. */
    readonly rn: string;
    readonly material: ContinuationMaterial;
    /** The names the request's mark holds, as its asker wrote them (calls/mark.ts): the answer's model alone sees them, at its last step. */
    readonly cl?: readonly string[];
    /** Beside a mark, the families its names may tie to: those the consent lets out that the project's switches release, in their order. */
    readonly cf?: readonly ExitFamily[];
    /**
     * The iat of the request's envelope, in seconds, sealed with a mark and with nothing else; at the edge, which has none, the instant it
     * took the request: a masker whose start and skew come after it shows the names to no model (calls/release.ts, ReleaseLedger).
     */
    readonly ei?: number;
    /** Zeros that bring the plaintext to the length its widest material gives (sealContinuation): what no value's length shows through. */
    readonly pd?: string;
};

/**
 * For a question, its dictionary -- its namespace, its Tier 3 values and each tag's form -- for the answer's rehydration; `long`, its tags
 * whose value is past its family's cap, held as none: each stays a tag, too_long.
 */
export type ContinuationMaterial = { readonly namespace: string; readonly dictionary: QuestionDictionary; readonly long?: readonly string[] };

/** A question's dictionary as its masking wrote it: its Tier 3 values and its forms, each a text, none held past its cap. */
export type QuestionDictionary = { readonly tier3: readonly Tier3Value[]; readonly forms: readonly DisplayForm[] };

/**
 * A question's material held to its families' caps (packages/seal, FAMILY_CAPS) by the tags its masked text holds: of its Tier 3 values,
 * those of a tag that stands in it, and of its forms one a standing of its name's tag, each kept within its cap, else its tag held in
 * `long`; and the widest material that text allows, a value at its cap for each, which the continuation's plaintext is padded to.
 */
export function heldToCaps(masked: string, namespace: string, dictionary: QuestionDictionary): { readonly held: ContinuationMaterial; readonly widest: ContinuationMaterial } {
    const values = new Map<string, { readonly type: Tier3Value['type']; readonly counter: number; readonly cap: number }>();
    const names = new Map<string, { readonly tag: string; readonly cap: number; standings: number }>();
    for (const tag of parseTags(masked)) {
        const text = masked.slice(tag.start, tag.end);
        const cap = FAMILY_CAPS[familyOf(text) ?? ''];
        if (cap === undefined) continue;
        if (tag.kind === 'tier3' && tag.namespace === namespace) values.set(text, { type: tag.type, counter: tag.counter, cap });
        if (tag.kind === 'tier12') {
            const name = names.get(tag.id);
            if (name === undefined) names.set(tag.id, { tag: text, cap, standings: 1 });
            else name.standings += 1;
        }
    }
    const bytes = (text: string) => Buffer.byteLength(text, 'utf8');
    const long = new Set<string>();
    const tier3 = dictionary.tier3.filter((v) => {
        const tag = `[${v.type}_${namespace}_${v.counter}]`;
        const slot = values.get(tag);
        if (slot !== undefined && bytes(v.value) > slot.cap) long.add(tag);
        return slot !== undefined && bytes(v.value) <= slot.cap;
    });
    const kept = new Map<string, number>();
    const forms = dictionary.forms.filter((f) => {
        const name = names.get(f.id);
        if (name === undefined || (kept.get(f.id) ?? 0) >= name.standings) return false;
        if (bytes(f.form) > name.cap) {
            long.add(name.tag);
            return false;
        }
        kept.set(f.id, (kept.get(f.id) ?? 0) + 1);
        return true;
    });
    const at = (cap: number) => '0'.repeat(cap);
    return {
        held: { namespace, dictionary: { tier3, forms }, long: [...long] },
        widest: {
            namespace, long: [],
            dictionary: {
                tier3: [...values.values()].map((v) => ({ type: v.type, counter: v.counter, value: at(v.cap) })),
                forms: [...names].flatMap(([id, name]) => Array.from({ length: name.standings }, () => ({ id, form: at(name.cap) }))),
            },
        },
    };
}

/** A value as the plaintext writes it: its UTF-8 in base64url, its length following its bytes alone, never an escape of JSON's. */
const written = (text: string): string => encodeBase64url(new TextEncoder().encode(text));

/** A material as the plaintext writes it: each value and form of a text written, every other member as it stands, which the opening reads strictly. */
function writtenMaterial(m: unknown): unknown {
    if (!isRecord(m) || !isRecord(m.dictionary)) return m;
    const each = (list: unknown, member: string) => (Array.isArray(list)
        ? list.map((item: unknown) => (isRecord(item) && typeof item[member] === 'string' ? { ...item, [member]: written(item[member] as string) } : item)) : list);
    const d = m.dictionary;
    return { ...m, dictionary: { ...d, ...(Object.hasOwn(d, 'tier3') ? { tier3: each(d.tier3, 'value') } : {}), ...(Object.hasOwn(d, 'forms') ? { forms: each(d.forms, 'form') } : {}) } };
}

/** A value the plaintext wrote, read back: its UTF-8 out of base64url, a text; null for one that is none. */
function readBack(text: string): string | null {
    const bytes = decodeBase64url(text);
    if (bytes === null || bytes.length === 0) return null;
    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
        return null;
    }
}

/** A material the plaintext wrote, each value read back; null where one is none. */
function readMaterial(m: ContinuationMaterial): ContinuationMaterial | null {
    const tier3 = m.dictionary.tier3.map((v) => ({ type: v.type, counter: v.counter, value: readBack(v.value) }));
    const forms = m.dictionary.forms.map((f) => ({ id: f.id, form: readBack(f.form) }));
    if (tier3.some((v) => v.value === null) || forms.some((f) => f.form === null)) return null;
    return { namespace: m.namespace, dictionary: { tier3: tier3 as Tier3Value[], forms: forms as DisplayForm[] }, ...(m.long === undefined ? {} : { long: m.long }) };
}

/**
 * Why an opening fails, checked in this order up to the phase: the format, the header's members or a body out of its grammar; no key of the ring
 * by its kid (retired past the time a capability lives); the header or the ciphertext touched; expired; another operation or phase. Each a
 * code of the channel's closed set (packages/masker-wire, MASKER_REFUSALS).
 */
export type OpeningRefusal = 'capability_malformed' | 'capability_key_unknown' | 'capability_unauthentic' | 'capability_expired' | 'capability_phase_mismatch';

export type OpenedContinuation = { readonly ok: true; readonly header: ContinuationHeader; readonly body: ContinuationBody } | { readonly ok: false; readonly code: OpeningRefusal };

/** The digest a continuation binds of the masked question, `qd`: the SHA-256 of its UTF-8, in lowercase hex. */
export function questionDigest(masked: string): string {
    return createHash('sha256').update(masked, 'utf8').digest('hex');
}

/** The digest a plan's continuation binds of the masked plan, `qd`: its canonical JSON's, so that one plan has one digest however written. */
export const planDigest = (plan: unknown): string => questionDigest(canonicalJson(plan));

/**
 * A continuation sealed under K_cont's current key, for a phase of an operation, a search's unless named, living that phase's life from `now`;
 * where `widest` is named, the material its masked text allows at the most (heldToCaps), its plaintext padded to that material's length.
 */
export function sealContinuation(key: { readonly kid: string; readonly key: Uint8Array }, body: Omit<ContinuationBody, 'iat' | 'jti' | 'pd'>, now: number, random: Random,
    phase: ContinuationPhase, op: ContinuationOperation = 'search', widest?: ContinuationMaterial): string {
    if (!(key.key instanceof Uint8Array) || key.key.length !== KEY_BYTES || !isKid(key.kid)) throw new RangeError('K_cont is a kid and 32 bytes');
    const iat = Math.floor(now / 1000);
    const header: ContinuationHeader = { v: 1, kid: key.kid, op, ph: phase, exp: iat + LIFE_SECONDS[phase] };
    const jti = Buffer.from(random(16)).toString('hex');
    const headerPart = encodeBase64url(new TextEncoder().encode(canonicalJson(header)));
    const nonce = random(NONCE_BYTES);
    if (!(nonce instanceof Uint8Array) || nonce.length !== NONCE_BYTES) throw new TypeError(`a nonce is ${NONCE_BYTES} random bytes`);
    // A mark's names are padded as the material is: to CLEAR_NAMES_MOST names at their bound, whatever its names and however many; its
    // families to the three a mark may tie to.
    const widestMark = body.cl === undefined ? undefined : { cl: Array.from({ length: CLEAR_NAMES_MOST }, () => '0'.repeat(CLEAR_NAME_BYTES)), cf: RELEASE_FAMILIES };
    const mark = body.cl === undefined ? undefined : { cl: body.cl, cf: body.cf ?? [] };
    const plain = (material: ContinuationMaterial, marked: { readonly cl: readonly string[]; readonly cf: readonly ExitFamily[] } | undefined, pd: string | undefined) => canonicalJson({
        ...body, material: writtenMaterial(material), ...(marked === undefined ? {} : { cl: marked.cl.map(written), cf: marked.cf }), iat, jti, ...(pd === undefined ? {} : { pd }),
    });
    let plaintext = plain(body.material, mark, undefined);
    if (widest !== undefined) {
        const room = Buffer.byteLength(plain(widest, widestMark, ''), 'utf8') - Buffer.byteLength(plain(body.material, mark, ''), 'utf8');
        if (room < 0) throw new RangeError('a continuation\'s material is past the widest its masked text allows');
        plaintext = plain(body.material, mark, '0'.repeat(room));
    }
    const cipher = createCipheriv('aes-256-gcm', key.key, nonce, { authTagLength: TAG_BYTES });
    cipher.setAAD(new TextEncoder().encode(headerPart));
    const sealed = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return [headerPart, encodeBase64url(nonce), encodeBase64url(new Uint8Array(sealed)), encodeBase64url(new Uint8Array(cipher.getAuthTag()))].join('.');
}

const HEADER_MEMBERS = ['exp', 'kid', 'op', 'ph', 'v'];
const BODY_MEMBERS = new Set(['mid', 'ws', 'sp', 'consent', 'reason', 'rpk_fp', 'sid', 'sub', 'cv', 'mg', 'epoch', 'iat', 'jti', 'qd', 'rn', 'material', 'cl', 'cf', 'ei', 'pd']);
const HEX64 = /^[0-9a-f]{64}$/u;
const HEX16 = /^[0-9a-f]{16}$/u;
/** The largest counter of a Tier 3 tag (packages/gbtag, grammar.ts): a question's values are its tags'. */
const MOST_COUNTER = 999_999;
const TIER3: ReadonlySet<unknown> = new Set(TIER3_TYPES);
const isRecord = (v: unknown): v is Readonly<Record<string, unknown>> => v !== null && typeof v === 'object' && !Array.isArray(v);
/** Families of `order`, each once, in that order: none at all among them where `none` says so. */
function inOrderOf(order: readonly string[], list: unknown, none = true): list is readonly ExitFamily[] {
    if (!Array.isArray(list) || (!none && list.length === 0)) return false;
    const at = list.map((family) => order.indexOf(family));
    return at.every((i, n) => i >= 0 && (n === 0 || i > at[n - 1]!));
}
/** Families of the exit, one at least, each once, in their order. */
const isFamilies = (list: unknown): list is readonly ExitFamily[] => inOrderOf(EXIT_FAMILIES, list, false);
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const holdsExactly = (v: Readonly<Record<string, unknown>>, members: readonly string[]) => Object.keys(v).length === members.length && members.every((m) => Object.hasOwn(v, m));
const isText = (v: unknown): v is string => typeof v === 'string' && v !== '';
/** A value as the plaintext writes it (written): base64url, unpadded, of one byte at the least. */
const isWritten = (v: unknown) => isText(v) && /^[A-Za-z0-9_-]+$/u.test(v);
/** A question's Tier 3 value as the codec holds one (entities.ts, Tier3Value): its type, its counter from 1, its surface written; no member more. */
const isTier3Value = (v: unknown) => isRecord(v) && holdsExactly(v, ['type', 'counter', 'value']) && TIER3.has(v.type) && isCount(v.counter) && v.counter >= 1
    && v.counter <= MOST_COUNTER && isWritten(v.value);
/** A form as the codec holds one (entities.ts, DisplayForm): an entity's id, 16 lowercase hex, and its surface written; no member more. */
const isForm = (f: unknown) => isRecord(f) && holdsExactly(f, ['id', 'form']) && typeof f.id === 'string' && HEX16.test(f.id) && isWritten(f.form);
/** A tag of a question's held as none (long): a name's or a Tier 3 value's, of gbtag/1's grammar. */
const isLongTag = (t: unknown) => typeof t === 'string' && /^\[[A-Z]+_[0-9a-f]{16}(?:_[1-9][0-9]{0,5})?\]$/u.test(t);
/** The question's material: its namespace, its dictionary of exactly its two lists, each item of the codec's type, and its tags held as none. */
const isMaterial = (m: unknown) => isRecord(m) && holdsExactly(m, Object.hasOwn(m, 'long') ? ['namespace', 'dictionary', 'long'] : ['namespace', 'dictionary'])
    && typeof m.namespace === 'string' && HEX16.test(m.namespace)
    && isRecord(m.dictionary) && holdsExactly(m.dictionary, ['tier3', 'forms']) && Array.isArray(m.dictionary.tier3) && m.dictionary.tier3.every(isTier3Value)
    && Array.isArray(m.dictionary.forms) && m.dictionary.forms.every(isForm) && (m.long === undefined || (Array.isArray(m.long) && m.long.every(isLongTag)));

/**
 * A continuation opened, its checks in OpeningRefusal's order up to the phase, or the code of the first it fails: the key by its kid from K_cont's
 * ring (`keyOf`, the custody's continuationKey, a copy this opening holds alone and zeroes once the decipher is done, whatever it returns),
 * `now` the masker's clock in milliseconds, the operation and the phase the second call is.
 */
export function openContinuation(text: unknown, keyOf: (kid: string) => Uint8Array | null, now: number,
    expected: { readonly op: string | readonly string[]; readonly ph: string }): OpenedContinuation {
    const malformed: OpenedContinuation = { ok: false, code: 'capability_malformed' };
    if (typeof text !== 'string' || text.length > MAX_CONTINUATION_CHARS) return malformed;
    const parts = text.split('.');
    if (parts.length !== 4) return malformed;
    const [headerPart, noncePart, sealedPart, tagPart] = parts as [string, string, string, string];
    const headerBytes = decodeBase64url(headerPart);
    const nonce = decodeBase64url(noncePart, NONCE_BYTES);
    const sealed = decodeBase64url(sealedPart);
    const tag = decodeBase64url(tagPart, TAG_BYTES);
    if (headerBytes === null || nonce === null || sealed === null || tag === null) return malformed;
    let header: unknown;
    try {
        header = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(headerBytes));
    } catch {
        return malformed;
    }
    if (!isRecord(header) || Object.keys(header).sort().join(',') !== HEADER_MEMBERS.join(',') || header.v !== 1 || !isKid(header.kid)
        || typeof header.op !== 'string' || typeof header.ph !== 'string' || !isCount(header.exp)
        || encodeBase64url(new TextEncoder().encode(canonicalJson(header))) !== headerPart) return malformed;
    const key = keyOf(header.kid);
    if (key === null) return { ok: false, code: 'capability_key_unknown' };
    let plain: string;
    try {
        const decipher = createDecipheriv('aes-256-gcm', key, nonce, { authTagLength: TAG_BYTES });
        decipher.setAAD(new TextEncoder().encode(headerPart));
        decipher.setAuthTag(tag);
        plain = Buffer.concat([decipher.update(sealed), decipher.final()]).toString('utf8');
    } catch {
        return { ok: false, code: 'capability_unauthentic' };
    } finally {
        key.fill(0);
    }
    if (now > header.exp * 1000) return { ok: false, code: 'capability_expired' };
    const ops: readonly string[] = typeof expected.op === 'string' ? [expected.op] : expected.op;
    if (!ops.includes(header.op) || header.ph !== expected.ph) return { ok: false, code: 'capability_phase_mismatch' };
    let body: unknown;
    try {
        body = JSON.parse(plain);
    } catch {
        return malformed;
    }
    if (!isBody(body)) return malformed;
    const material = readMaterial(body.material);
    const cl = body.cl?.map(readBack);
    if (material === null || cl?.some((name) => name === null)) return malformed;
    return { ok: true, header: header as ContinuationHeader, body: { ...body, material, ...(cl === undefined ? {} : { cl: cl as string[] }) } };
}

function isBody(b: unknown): b is ContinuationBody {
    if (!isRecord(b) || Object.keys(b).some((k) => !BODY_MEMBERS.has(k))) return false;
    const consent = b.consent;
    const consentOk = isRecord(consent) && (consent.mode === 'masked' ? Object.keys(consent).join() === 'mode'
        : consent.mode === 'clear' && Object.keys(consent).sort().join() === 'families,mode' && isFamilies(consent.families));
    return typeof b.mid === 'string' && typeof b.ws === 'string' && Array.isArray(b.sp) && b.sp.length >= 1
        && b.sp.every((s) => typeof s === 'string') && new Set(b.sp).size === b.sp.length && consentOk && (b.reason === undefined || CONSENT_REASONS.has(b.reason))
        && (b.rpk_fp === undefined || typeof b.rpk_fp === 'string') && typeof b.sid === 'string' && typeof b.sub === 'string'
        && (b.cv === undefined ? b.mg === undefined : typeof b.cv === 'string' && MINTED_CONVERSATION_ID.test(b.cv) && typeof b.mg === 'string' && CLIENT_MEMORY_ID.test(b.mg))
        && isCount(b.epoch) && isCount(b.iat) && typeof b.jti === 'string' && /^[0-9a-f]{32}$/u.test(b.jti)
        && typeof b.qd === 'string' && HEX64.test(b.qd) && typeof b.rn === 'string' && HEX16.test(b.rn) && isMaterial(b.material)
        && (b.cl === undefined || (Array.isArray(b.cl) && b.cl.length >= 1 && b.cl.length <= CLEAR_NAMES_MOST && b.cl.every(isWritten)))
        && (b.cl === undefined ? b.cf === undefined : inOrderOf(RELEASE_FAMILIES, b.cf))
        && (b.ei === undefined ? b.cl === undefined : b.cl !== undefined && isCount(b.ei))
        && (b.pd === undefined || (typeof b.pd === 'string' && /^0*$/u.test(b.pd)));
}
