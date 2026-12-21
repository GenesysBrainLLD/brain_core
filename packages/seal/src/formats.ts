// What a proof of a client's key is, as both sides write it (docs/architecture/formats/client.md is the normative text): the `typ` of
// each proof, the members of each payload, its window, the headers of the effect `hh` covers, and the bytes a commitment
// hashes; the constants of the reply the core encrypts for a client, gbcrep/1; and the forms of a project's id and a Space's
// as the server mints them. Importing nothing but the families' caps, so the client's package, on WebCrypto, takes them from here and the
// server's readers beside it: one copy of each.

import { FAMILY_CAPS as CAPS } from './familyCaps.ts';

/**
 * A search's mark, `clear`: the names its asker marks to be shown in clear to the answer's model alone, each within the widest name
 * family's cap; and the width its list's JSON and its pad's zeros take together as a client writes them, every byte of each name escaped,
 * so that what a client seals is as long whatever names it marks: the envelope's class never moves with them.
 */
export const CLEAR_NAMES_MOST = 8;
export const CLEAR_NAME_BYTES = CAPS.ORGANIZATION!;
export const CLEAR_WIDTH = 2 + CLEAR_NAMES_MOST * (2 + 2 * CLEAR_NAME_BYTES) + (CLEAR_NAMES_MOST - 1);

/**
 * A project's id and a Space's as the core mints them, a prefix and 12 bytes of a CSPRNG in lowercase hex: every reader of what a client
 * writes holds one to its form before any statement, a sealed payload's Spaces, which the masker alone reads, after the core's one and in
 * none of its parameters. Both fit the wider grammars of the schema's CHECKs and of the core and masker's channel (packages/masker-wire).
 */
export const MINTED_PROJECT_ID = /^prj_[a-f0-9]{24}$/;
export const MINTED_SPACE_ID = /^space_[a-f0-9]{24}$/;
/** A conversation's id as the core mints it at its creation, a prefix and 12 bytes of a CSPRNG in lowercase hex, held as a Space's is. */
export const MINTED_CONVERSATION_ID = /^conv_[a-f0-9]{24}$/;

/** The `typ` of each proof: its name keeps one from being read as another, the five being signed by one key. */
export const REQUEST_PROOF_TYP = 'gbreq-proof+jws';
export const EXCHANGE_PROOF_TYP = 'gbexch-proof+jws';

/** A lowercase UUIDv4, as crypto.randomUUID writes it: an envelope's `mid`, and every operation's key, which our clients mint so. */
export const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** The Idempotency-Key, unquoted: the envelope's `idk`, a lowercase UUIDv4 (packages/masker-wire holds the header's grammar, quoted or bare). */
export const IDEMPOTENCY_KEY = UUID_V4;

/** What an exchange's proof holds in `closure` exactly when its body asks for the closure of a compromise. */
export const EXCHANGE_CLOSURE = 'compromise';
export const ROTATION_PROOF_TYP = 'gbrot-proof+jws';
/** The `typ` of the proof that a client holds the key a credential is bound to at its issue: an API key's issue, rotation or adoption. */
export const KEY_PROOF_TYP = 'gbkey-proof+jws';

/** How long a proof holds after its `iat`, in seconds: a request's, an exchange's, a key's and a rotation's alike. */
export const PROOF_WINDOW_SECONDS = 60;

/** The clock's tolerance around a proof's window, in seconds. */
export const PROOF_SKEW_SECONDS = 5;

/**
 * Whether an instant, in epoch milliseconds, is within a proof's window: no earlier than its `iat` less the tolerance, and no later
 * than its `iat` plus the window and the tolerance. A proof whose `iat` is ahead of the server by more than the tolerance is out of
 * it, and the client corrects its clock by the response's Date.
 */
export function withinProofWindow(iat: number, nowMs: number): boolean {
    return nowMs >= (iat - PROOF_SKEW_SECONDS) * 1000 && nowMs <= (iat + PROOF_WINDOW_SECONDS + PROOF_SKEW_SECONDS) * 1000;
}

/** The headers of the effect a request proof's `hh` covers, by their lowercase names: those that change what a request does. */
export const EFFECT_HEADERS = Object.freeze(['idempotency-key', 'if-match', 'gb-end-user'] as const);

/** The encrypted reply's profile: its `gbr`, the domain and the version a reply names. */
export const REPLY_PROFILE = 'gbcrep/1';

/** The `typ` of an encrypted reply: its name keeps it from being read as an envelope, whose algorithms are the same. */
export const REPLY_TYP = 'gbcrep+jwe';

/** The members of an encrypted reply's protected header, sorted: these and nothing else. */
export const REPLY_HEADER_MEMBERS = Object.freeze(['alg', 'cty', 'enc', 'epk', 'gbr', 'kid', 'op', 'rqh', 'typ'] as const);

/** The most bytes a reply's protected header holds decoded, as a client reads it before it parses it. */
export const REPLY_HEADER_MAX_BYTES = 1024;

/**
 * The most lists and objects a JSON text of the core's nests, its own the first, as a client reads one: a true reply nests ten at the
 * most, the served description nineteen. The Python client's reader holds a text to it before it parses it, whatever its caller's stack.
 */
export const ANSWER_MOST_DEPTH = 64;

/** The most bytes a reply key holds as JSON, as the core reads it before any statement. */
export const REPLY_KEY_MAX_BYTES = 256;

/**
 * Why a client refuses an encrypted reply, in its order: its form -- a reply in clear among it, no downgrade --, its
 * algorithms and its ephemeral key, its binding to the request, its authentication. Codes of the client, never of the wire.
 */
export const REPLY_REFUSALS = Object.freeze(['reply_malformed', 'reply_alg_unsupported', 'reply_not_for_request', 'reply_unauthentic'] as const);

/**
 * Why a client refuses the rendering beside a reply (gbreply/1), in its order: its form, its algorithms, its binding to the request
 * and to the masked result it completes, the reply-signing key its head names, that key's signature, the piece's authentication; then
 * its frame, by its form and by its places, each the masked result's.
 */
export const RENDERED_REFUSALS = Object.freeze([
    'reply_malformed', 'reply_alg_unsupported', 'reply_not_for_request', 'reply_not_for_result', 'reply_signing_key_unknown', 'reply_signature_invalid',
    'reply_unauthentic',
] as const);
export type ReplyRefusal = typeof REPLY_REFUSALS[number] | typeof RENDERED_REFUSALS[number];

/** The masker's rendering of a reply asked in clear, sealed for the reply key beside the masked reply the core encrypts: its profile, its head's typ. */
export const RENDERED_PROFILE = 'gbreply/1';

/** The mode of a reply rendered and sealed for its reader's reply key (gbreply/1), which its presentation names: the sealed path's mode of the clear. */
export const SEALED_CLEAR = 'app_encrypted.v1';
export const RENDERED_TYP = 'gbreply+jws';

/** The members of a rendering's head, sorted: its protected header's, and its payload's, these and nothing else. */
export const RENDERED_PROTECTED_MEMBERS = Object.freeze(['alg', 'kid', 'typ'] as const);
export const RENDERED_PAYLOAD_MEMBERS = Object.freeze(['epk', 'gbr', 'op', 'rd', 'rk', 'rqh'] as const);

/** The most bytes each of a head's two JSON segments holds decoded, as a client reads it before it parses it. */
export const RENDERED_HEAD_MAX_BYTES = 1024;

/** Each family's cap (familyCaps.ts), beside the frame's other forms for the readers that take them from here. */
export { FAMILY_CAPS } from './familyCaps.ts';

/** What a slot of a frame holds, by its code's byte: the value, or why the tag stays a tag. */
export const FRAME_CODES = Object.freeze(['value', 'not_output', 'not_held', 'undefined', 'too_long'] as const);
export type FrameCode = (typeof FRAME_CODES)[number];

/**
 * The members only a rendering gives a masked result: the values beside a text's tags, beside a brief's, beside the words of what displaces
 * a row and beside the values that stand beside its statement; what a release's part found.
 */
export const RENDERED_MEMBERS: readonly string[] = Object.freeze(['values', 'briefValues', 'nowValues', 'besideValues', 'releasedPart']);

/**
 * Whether a masked result holds what only a rendering gives, one rule for the clients and the masker's readers: a member of RENDERED_MEMBERS
 * where a reader reads a rendering -- its top, its answer, its data, an item of its data's list or of a list its data holds, such an item's
 * answer --, whatever it holds; at any depth, one holding an object with a member `tag`. Deeper, one holding none is the result's.
 */
export function holdsRendered(result: unknown): boolean {
    const isObject = (value: unknown): value is Readonly<Record<string, unknown>> => value !== null && typeof value === 'object' && !Array.isArray(value);
    const named = (held: unknown): boolean => isObject(held) && RENDERED_MEMBERS.some((member) => Object.hasOwn(held, member));
    if (isObject(result)) {
        const { data } = result;
        const items = Array.isArray(data) ? data : isObject(data) ? Object.values(data).filter(Array.isArray).flat() : [];
        if (named(result) || named(result.answer) || named(data) || items.some((item) => named(item) || (isObject(item) && named(item.answer)))) return true;
    }
    // Each object or list still to read, and whether it stands inside a member a rendering gives: two stacks, so that no depth runs out.
    const held: unknown[] = [result];
    const within: boolean[] = [false];
    const push = (value: unknown, inside: boolean): void => {
        if (value !== null && typeof value === 'object') {
            held.push(value);
            within.push(inside);
        }
    };
    while (held.length > 0) {
        const value = held.pop();
        const inside = within.pop() === true;
        if (Array.isArray(value)) {
            for (const item of value) push(item, inside);
        } else if (isObject(value)) {
            if (inside && Object.hasOwn(value, 'tag')) return true;
            for (const name of Object.keys(value)) push(value[name], inside || RENDERED_NAMES.has(name));
        }
    }
    return false;
}

const RENDERED_NAMES: ReadonlySet<string> = new Set(RENDERED_MEMBERS);

/** What a commitment to a key starts with: its form's name and version. */
export const COMMITMENT_PREFIX = 'gbk1.';

/** The domain a commitment is hashed under. */
export const COMMITMENT_DOMAIN = 'gb/1/nonce';

/** The bytes of a commitment's salt. */
export const NONCE_SALT_BYTES = 16;

const encoder = new TextEncoder();

/** One field of a hashed message: its length in bytes in decimal, a colon, its bytes, so that no two messages write the same bytes. */
function lengthPrefixed(bytes: Uint8Array): Uint8Array {
    const prefix = encoder.encode(`${bytes.byteLength}:`);
    const out = new Uint8Array(prefix.length + bytes.length);
    out.set(prefix);
    out.set(bytes, prefix.length);
    return out;
}

/** What a commitment hashes: the domain, the key's thumbprint and the salt's bytes, each length-prefixed. */
export function commitmentBytes(jkt: string, salt: Uint8Array): Uint8Array {
    const parts = [lengthPrefixed(encoder.encode(COMMITMENT_DOMAIN)), lengthPrefixed(encoder.encode(jkt)), lengthPrefixed(salt)];
    const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
    let at = 0;
    for (const part of parts) {
        out.set(part, at);
        at += part.length;
    }
    return out;
}
