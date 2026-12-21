// The client's `state` across the provider's round trip (OAuth 2.1, 4.1.1): never stored, and sealed for the browser instead, in a
// cookie the consent's POST carries back. Sealed by the core's one seal (http/sealedBytes.ts) under a key derived from the admission tickets'
// (http/admissionTicket.ts) by HKDF-SHA256 under a label of its own, so that no ticket's MAC and no cookie share a key; no statement reads or writes it. The cookie
// names its flow by the digest of the state this server sent the provider, which the decision's statement holds the flow to, and ends
// with the flow: altered, of another flow, or past its life, it is refused, and nothing of the state reaches a row, a line or a problem.

import { Buffer } from 'node:buffer';
import { createSecretKey, hkdfSync, type KeyObject } from 'node:crypto';
import { decodeBase64url } from '../../../../packages/anchor/src/index.ts';
import { OAUTH_STATE_MAX } from '../../../../packages/surface/src/index.ts';
import type { BearerSecretHash } from '../bearer/bearerSecret.ts';
import type { TicketKey } from '../http/admissionTicket.ts';
import { SEAL_IV_BYTES, SEAL_TAG_BYTES, openBytes, sealBytes } from '../http/sealedBytes.ts';

/**
 * The cookie's name, which the authorization endpoint sets and the consent's POST carries: `__Host-`, so that a browser takes no cookie of
 * that name from another host, a sibling of the core's under its domain among them; another port of the core's host is the deployment's
 * to exclude.
 */
export const STATE_COOKIE = '__Host-gb_state';

/** A state in OAuth's characters, VSCHAR, printable ASCII (RFC 6749, A.5), the surface's OAUTH_STATE_MAX at most: the boundary's own form of it. */
const STATE_FORM = new RegExp(`^[ -~]{0,${OAUTH_STATE_MAX}}$`);

/** The cookie's form, its first segment and the AEAD's associated data: no other ciphertext of the key reads as a state's. */
const FORM = 'gbst1';
const ASSOCIATED = Buffer.from(FORM, 'ascii');
/** The derivation's label, so that the tickets' key and this one are two keys. */
const LABEL = 'gb/1/oauth-state';

/** The key the cookies are sealed under, as the composition holds it: a secret key object, never its bytes. */
export type StateKey = KeyObject;

/** The cookies' key, derived from the tickets' once, when the routes are made. */
export function stateKeyOf(ticketKey: TicketKey): StateKey {
    return createSecretKey(Buffer.from(hkdfSync('sha256', ticketKey, Buffer.alloc(0), LABEL, 32)));
}

/** Whether a client's state is one the authorization endpoint takes: what a cookie opened holds, held to it as every member is. */
export function isClientState(state: string): boolean {
    return STATE_FORM.test(state);
}

/** What a cookie holds: its end, in epoch milliseconds; the digest of the state sent the provider, its flow's; and the client's state, or none. */
type Sealed = { readonly exp: number; readonly sh: string; readonly st: string | null };

/** The cookie of a flow: its three parts the seal's, a new IV for each, the plaintext the canonical JSON of its three members. */
export function sealState(key: StateKey, flow: { readonly stateHash: BearerSecretHash; readonly state: string | null; readonly endsAtMs: number }): string {
    const plaintext = JSON.stringify({ exp: flow.endsAtMs, sh: flow.stateHash, st: flow.state } satisfies Sealed);
    const { iv, ciphertext, tag } = sealBytes(key, ASSOCIATED, Buffer.from(plaintext, 'utf8'));
    return [FORM, ...[iv, ciphertext, tag].map((part) => part.toString('base64url'))].join('.');
}

/** Why a cookie holds no state: none, or not this key's sealing of a state's three members; or past its flow's life. */
export type StateRefusal = 'state_cookie_invalid' | 'state_cookie_expired';

/** A cookie opened: the digest of its flow's state at the provider, which the decision is held to, and the client's state, or none. */
export type OpenedState = { readonly ok: true; readonly stateHash: string; readonly state: string | null } | { readonly ok: false; readonly reason: StateRefusal };

const DIGEST = /^[a-f0-9]{64}$/;

/** The flow and the state a cookie seals, at `nowMs`: its form, each segment in base64url's one spelling, then its tag, its members, its end. */
export function openState(key: StateKey, cookie: string | null, nowMs: number): OpenedState {
    const invalid: OpenedState = { ok: false, reason: 'state_cookie_invalid' };
    const parts = (cookie ?? '').split('.');
    if (parts.length !== 4 || parts[0] !== FORM) return invalid;
    const iv = decodeBase64url(parts[1], SEAL_IV_BYTES);
    const ciphertext = decodeBase64url(parts[2]);
    const tag = decodeBase64url(parts[3], SEAL_TAG_BYTES);
    if (iv === null || ciphertext === null || tag === null) return invalid;
    const plain = openBytes(key, ASSOCIATED, { iv: Buffer.from(iv), ciphertext: Buffer.from(ciphertext), tag: Buffer.from(tag) });
    if (plain === null) return invalid;
    let sealed: unknown;
    try {
        sealed = JSON.parse(plain.toString('utf8'));
    } catch {
        return invalid;
    }
    const s = sealed as Partial<Sealed> | null;
    if (s === null || typeof s !== 'object' || Object.keys(s).sort().join() !== 'exp,sh,st' || !Number.isSafeInteger(s.exp)
        || typeof s.sh !== 'string' || !DIGEST.test(s.sh) || (s.st !== null && (typeof s.st !== 'string' || !isClientState(s.st)))) return invalid;
    if (nowMs >= (s.exp as number)) return { ok: false, reason: 'state_cookie_expired' };
    return { ok: true, stateHash: s.sh as string, state: s.st as string | null };
}
