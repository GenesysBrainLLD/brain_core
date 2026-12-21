// gbenv/1, as a client seals it (docs/architecture/formats/client.md): a compact JWE, ECDH-ES and A256GCM on
// P-256, for the masker's ingress key, its encrypted key empty; the content key the Concat KDF of RFC 7518, section 4.6,
// with `apu` and `apv` empty, over a new ephemeral key's agreement; the associated data the ASCII of the protected
// header as the compact form writes it, so the core reads that header and cannot change it. The plaintext is the payload padded
// to its class, its length inside (packages/seal/src/envelopePlaintext.ts), so the core reads the class and not the payload's
// length. No JOSE library: WebCrypto alone, which jose opens (tools/client/joseInterop.test.ts) as the masker's opener does.
//
// THE KEY IS THE ANCHOR'S. A client seals only to a key the anchor's verifier returned from a verified certificate:
// packages/client/src/anchor.ts hands it on, and sealEnvelope takes what it returns, the `jwk` and the `kid`.

import { canonicalHeaderJson } from '../../anchor/src/canonicalJson.ts';
import { envelopePlaintext } from '../../seal/src/envelopePlaintext.ts';
import { CONVERSATION_HEADERS, CONVERSATION_OPTIONS, conversationMemberHolds } from '../../seal/src/conversation.ts';
import { IDEMPOTENCY_KEY, MINTED_PROJECT_ID, MINTED_SPACE_ID } from '../../seal/src/formats.ts';
import { SELECTOR } from '../../masker-wire/src/typed.ts';
import { isCopies } from '../../masker-wire/src/copies.ts';
import type { OpenedToolName } from '../../masker-wire/src/tools.ts';
import { buffered, credentialDigest, sha256, toBase64url, utf8 } from './encoding.ts';
import type { KeyHeld, PublicKeyJwk } from './keys.ts';

/** How long an envelope is sealed for, in seconds: the most it may run. */
const ENVELOPE_TTL_SECONDS = 60;

/** The ingress key a client seals to, as the anchor's verifier returns it. */
export type IngressKey = { readonly kid: string; readonly jwk: PublicKeyJwk };

/** What an envelope says of itself, in its protected header, beside its constants and its ephemeral key. */
export type EnvelopeRequest = {
    readonly ingressKey: IngressKey;
    /** The project, `ws`, and the Spaces, `sp`: for an ingest, one. Each an id the server minted, or it is refused here. */
    readonly workspace: string;
    readonly spaces: readonly string[];
    /** The bearer the client calls with: `sid` is its SHA-256, what the core compares. */
    readonly bearer: string;
    readonly operation: 'ingest' | 'search' | 'chat' | 'history' | OpenedToolName;
    /** Its mode, and nothing else: a member beside it is refused here, as every reader of the header refuses it. */
    readonly consent: { readonly mode: 'masked' } | { readonly mode: 'clear' };
    /**
     * The Idempotency-Key, on an ingest, in the header's bare spelling: the core compares it with the header. A key that is not of its
     * grammar is refused here. It is kept as a plain SHA-256, which a dump confirms against a guess, so it is never derived from the
     * content, a file's name or anything else of the document: a random UUID is what it is for.
     */
    readonly idempotencyKey?: string;
    /** The reply key's public half, `rpk`: search and chat. */
    readonly replyKey?: PublicKeyJwk;
    /** A conversation's members, on its operations alone, each of its form: a turn's four, a history's conversation and Space, and their options. */
    readonly conversation?: {
        readonly conv: string; readonly csp: string; readonly msg?: string; readonly want?: 'rows' | 'answer' | 'reason'; readonly pub?: string; readonly zone?: number;
        readonly lim?: number; readonly cur?: string;
    };
    /** A typed write's selector, its type's id and version (packages/masker-wire, SELECTOR): an ingest's alone, its payload's `type` restated. */
    readonly selector?: string;
    /** The strict tags an ingest's payload holds, each once in code unit order (packages/masker-wire, copiedTags): an ingest's alone. */
    readonly copies?: readonly string[];
    /** The instant it is sealed at, in seconds; it expires ENVELOPE_TTL_SECONDS after, unless a shorter `ttlSeconds` is given. */
    readonly iat: number;
    readonly ttlSeconds?: number;
    /** What it carries, in clear for the masker alone: the bytes of the request's JSON, sealed padded to their class. */
    readonly payload: string | Uint8Array;
};

/** What only a suite fixes, to hold the bytes to a vector: the ephemeral key, the IV and `mid`. Each is new for every envelope. */
export type SealingFreshness = { readonly ephemeral: KeyHeld; readonly iv: Uint8Array; readonly mid: string };

const u32 = (n: number): Uint8Array => Uint8Array.of(n >>> 24, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff);

/** RFC 7518, section 4.6.2's Concat KDF for ECDH-ES in direct agreement and A256GCM: 256 bits, one round. */
export function concatKdf(shared: Uint8Array): Promise<Uint8Array> {
    const alg = utf8('A256GCM');
    const parts = [u32(1), shared, u32(alg.length), alg, u32(0), u32(0), u32(256)];
    const input = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
    let at = 0;
    for (const part of parts) {
        input.set(part, at);
        at += part.length;
    }
    return sha256(input);
}

/**
 * The members of `conversation` the header holds: on a conversation's operation exactly the ones it names (CONVERSATION_HEADERS) and the
 * options given (CONVERSATION_OPTIONS), each of its form; on any other none; or a TypeError before anything is sealed.
 */
function conversationMembers(conversation: EnvelopeRequest['conversation'], operation: EnvelopeRequest['operation']): Readonly<Record<string, string | number>> {
    if (operation !== 'chat' && operation !== 'history') {
        if (conversation === undefined || conversation === null) return {};
        throw new TypeError("conversation: a conversation's operations alone, chat and history");
    }
    const named = CONVERSATION_HEADERS[operation];
    const options = CONVERSATION_OPTIONS[operation].filter((member) => (conversation as Readonly<Record<string, unknown>> | undefined)?.[member] !== undefined);
    const given = (conversation ?? {}) as Readonly<Record<string, unknown>>;
    const stray = Object.keys(given).find((member) => !(named as readonly string[]).includes(member) && !(options as readonly string[]).includes(member));
    if (stray !== undefined) throw new TypeError(`conversation: ${operation} names ${[...named, ...CONVERSATION_OPTIONS[operation]].join(', ')} alone`);
    const off = [...named, ...options].find((member) => !conversationMemberHolds(member, given[member]));
    if (off !== undefined) throw new TypeError(`conversation.${off}: missing, or not of its form`);
    return Object.fromEntries([...named, ...options].map((member) => [member, given[member] as string | number]));
}

/** The consent as the header holds it: its mode, masked or clear, and no other member, or a TypeError before anything is sealed. */
function consentOf(consent: unknown): EnvelopeRequest['consent'] {
    const given = consent as Record<string, unknown> | null;
    if (given === null || typeof given !== 'object' || Object.keys(given).join() !== 'mode' || (given.mode !== 'masked' && given.mode !== 'clear')) {
        throw new TypeError('consent: { mode: masked } or { mode: clear }, and no other member');
    }
    return { mode: given.mode };
}

/** The envelope, sealed with what `freshness` fixes: the suites' door to the bytes; a client's is sealEnvelope. */
export async function sealEnvelopeWith(request: EnvelopeRequest, freshness: SealingFreshness): Promise<string> {
    const { subtle } = globalThis.crypto;
    if (request.idempotencyKey !== undefined && !IDEMPOTENCY_KEY.test(request.idempotencyKey)) throw new TypeError('an idempotency key is a lowercase UUIDv4, unquoted');
    const ttl = request.ttlSeconds ?? ENVELOPE_TTL_SECONDS;
    const header = {
        typ: 'gb-sealed+jwe', cty: 'application/json', alg: 'ECDH-ES', enc: 'A256GCM', v: 1, epk: freshness.ephemeral.publicJwk, kid: request.ingressKey.kid,
        ws: request.workspace, sp: [...request.spaces], sid: await credentialDigest(request.bearer), op: request.operation, ph: 'create',
        consent: consentOf(request.consent), mid: freshness.mid, iat: request.iat, exp: request.iat + ttl,
        ...(request.idempotencyKey === undefined ? {} : { idk: request.idempotencyKey }),
        ...(request.replyKey === undefined ? {} : { rpk: request.replyKey }),
        ...conversationMembers(request.conversation, request.operation),
        ...(request.selector === undefined ? {} : { sel: request.selector }),
        ...(request.copies === undefined ? {} : { cpy: [...request.copies] }),
    };
    if (request.selector !== undefined && (request.operation !== 'ingest' || !SELECTOR.test(request.selector))) throw new TypeError("selector: an ingest's alone, a type's id, @ and its version");
    if (request.copies !== undefined && (request.operation !== 'ingest' || !isCopies(request.copies))) throw new TypeError("copies: an ingest's alone, its payload's strict tags, each once in code unit order");
    // The project and the Spaces as the header holds them, whatever wrote them: each in the form the server mints, one Space at least, or nothing is sealed.
    if (typeof header.ws !== 'string' || !MINTED_PROJECT_ID.test(header.ws)) throw new TypeError("workspace: a project's id, prj_ and 24 lowercase hex, as the server mints it");
    if (header.sp.length === 0) throw new TypeError("spaces: one Space's id at least, space_ and 24 lowercase hex, as the server mints it");
    const off = header.sp.findIndex((space) => typeof space !== 'string' || !MINTED_SPACE_ID.test(space));
    if (off >= 0) throw new TypeError(`spaces[${off}]: a Space's id, space_ and 24 lowercase hex, as the server mints it`);
    const protectedSegment = toBase64url(utf8(canonicalHeaderJson(header)));
    const ingress = await subtle.importKey('jwk', { ...request.ingressKey.jwk }, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    const shared = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: ingress }, freshness.ephemeral.privateKey, 256));
    const contentKey = await subtle.importKey('raw', buffered(await concatKdf(shared)), { name: 'AES-GCM' }, false, ['encrypt']);
    const plaintext = envelopePlaintext(typeof request.payload === 'string' ? utf8(request.payload) : buffered(request.payload));
    const sealed = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: buffered(freshness.iv), additionalData: utf8(protectedSegment), tagLength: 128 }, contentKey, plaintext));
    const ciphertext = sealed.subarray(0, sealed.length - 16);
    const tag = sealed.subarray(sealed.length - 16);
    return `${protectedSegment}..${toBase64url(freshness.iv)}.${toBase64url(ciphertext)}.${toBase64url(tag)}`;
}

/** An envelope sealed for the masker: a new ephemeral key, a new IV and a new `mid` for each. */
export async function sealEnvelope(request: EnvelopeRequest): Promise<string> {
    const { subtle } = globalThis.crypto;
    const pair = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
    const { x, y } = await subtle.exportKey('jwk', pair.publicKey);
    const publicJwk: PublicKeyJwk = { kty: 'EC', crv: 'P-256', x: x as string, y: y as string };
    return sealEnvelopeWith(request, {
        ephemeral: { privateKey: pair.privateKey, publicJwk, thumbprint: '' },
        iv: globalThis.crypto.getRandomValues(new Uint8Array(12)),
        mid: globalThis.crypto.randomUUID(),
    });
}
