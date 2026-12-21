// The session layer: a session minted at an authentication, read at every request with no call to the identity provider
// and no write, ended by its own lifetime, a logout, or the revocation of every session of its subject. This module is what
// a request is handed, the read interface -- prove, resolve, logout --, which takes a bearer of the session's own shape and
// refuses a provider's token on sight; a subject's sessions are subjectSessions.ts's, and the mint, which the authentication
// exchange alone may import (session-mint-only-in-the-exchange, gate 2), mint.ts's. So the provider is asked once, at the
// exchange, which a client calls at a sign-in and never at a refresh of its provider token: a session's id, subject and end
// stay through every refresh. The lifetime is ours, absolute, an hour at most (mint.ts); a session records no project, and a
// context that outlives a request records its own. The instant is the layer's injected clock. Nothing is logged here: a
// refusal's reason is the answer's outcome (services/core/src/http/server.ts, THE LINE).

import { Buffer } from 'node:buffer';
import { BEARER_PREFIXES } from '../../../../packages/masker-wire/src/index.ts';
import { KEY_OVERLAP_SECONDS } from '../../../../packages/seal/src/index.ts';
import { BEARER_SECRET_LENGTH, bearerSecretHash } from '../bearer/bearerSecret.ts';
import { holdsUnstorableCharacter } from '../ingest/contract.ts';
import { AUTHENTICATION_SESSION_LIFETIME_MAX_SECONDS } from '../schema/identity-access.ts';
import type { KeyRotation, Session, SessionKeyBinding, SessionProof, SessionRefusal, SessionStore } from './ports.ts';

/**
 * What a session's bearer starts with: `gbs_`, then the secret. It holds no entropy -- the secret's 32 bytes are the same, and the
 * digest is of the whole string (bearerSecret.ts) --: it is for whoever reads the bearer where it should not be, a secret scanner
 * matching its pattern or a person reading a log. The prefix is the session's, not the derivation's: each credential has its own.
 */
export const SESSION_BEARER_PREFIX = BEARER_PREFIXES.session;

/**
 * The shape of a session's bearer: the prefix and 43 characters of the base64url alphabet. Anything else is no
 * session's, refused unread; a string of the shape is looked up, and one the mint did not write -- the secret's last
 * character holds two bits the mint leaves at zero -- names no session.
 */
const SESSION_BEARER = new RegExp(`^${SESSION_BEARER_PREFIX}[A-Za-z0-9_-]{${BEARER_SECRET_LENGTH}}$`);

/**
 * The longest subject a session holds, in UTF-8 bytes. authentication_sessions_subject_idx refuses with 54000 an index
 * row past btree's 2,704 bytes, a subject of some 2,690 bytes that do not compress, which a subject the port admits would
 * meet after its token was verified; the bound keeps below it. OpenID Connect bounds `sub` at 255 ASCII characters.
 */
export const SUBJECT_MAX_BYTES = 2_048;

/**
 * Whether a session can be stored for `subject`: not blank by `trim()`'s class, as the identity port and the tables' CHECKs hold; no
 * NUL, which Postgres refuses, nor unpaired surrogate, which the driver writes as U+FFFD, another subject; at most SUBJECT_MAX_BYTES.
 * The mint stores no other, and a subject's operations send none: a blank or a long one would fail the barrier's INSERT.
 */
export function storableSubject(subject: string): boolean {
    return subject.trim().length !== 0 && !holdsUnstorableCharacter(subject) && Buffer.byteLength(subject, 'utf8') <= SUBJECT_MAX_BYTES;
}

/**
 * The latest instant the layer decides at: the last millisecond of the year 9999, less the longest lifetime, so that a
 * session's end falls in that year at the latest. An instant is sent as toISOString writes it, which past 9999 is a
 * year of six digits and a sign, and Postgres refuses that text as a timestamptz (22009).
 */
const LATEST_INSTANT = Date.UTC(9999, 11, 31, 23, 59, 59, 999) - AUTHENTICATION_SESSION_LIFETIME_MAX_SECONDS * 1000;

/**
 * The layer's instant, epoch milliseconds, from `now`, `Date.now` unless a test gives another: a clock that gives none is a
 * fault, never an instant to decide on. Every operation that decides or stamps at an instant -- the reads, the logout, the mint,
 * a revocation of a subject, a barrier -- takes it through this one check; a readmission stamps nothing and takes none.
 */
export function sessionClock(now: () => number = Date.now): () => number {
    return () => {
        const ms = now();
        if (!Number.isSafeInteger(ms) || ms < 0 || ms > LATEST_INSTANT) throw new TypeError(`the session layer's clock gave no instant: ${String(ms)}`);
        return ms;
    };
}

/** Whether `presented` has the shape of a session's bearer, the only one a statement is sent for. */
export function isSessionBearer(presented: string): boolean {
    return typeof presented === 'string' && SESSION_BEARER.test(presented);
}

export type SessionReaderOptions = {
    /** The store's read, its logout and its rotation: what a request needs of it, and nothing that inserts. */
    readonly store: Pick<SessionStore, 'resolve' | 'revoke' | 'rotateKey'>;
    /** Epoch milliseconds; `Date.now` unless a test gives another. */
    readonly now?: () => number;
};

/**
 * Why a bearer reads as no session: not of a session bearer's shape, so never looked up; no session live at the instant --
 * unknown, revoked or ended, which the statement does not tell apart and a caller need not --; or a row of the digest bound to
 * another client's key than the proof's. The reasons are for tests and logs; a request is answered 401 either way.
 */
export type ResolutionRefusal = 'malformed_bearer' | SessionRefusal;

export type Resolution =
    | { readonly ok: true; readonly session: Session }
    | { readonly ok: false; readonly reason: ResolutionRefusal };

/**
 * A logout: the session revoked by it; nothing to revoke, revoked already or naming no session, which is the logout's own
 * answer, the same 204; or a row bound to another client's key than the proof's, with nothing written, a 401.
 */
export type Logout = 'revoked' | 'nothing_to_revoke' | 'another_key';

/** What a request is handed: the reads of its bearer's session, its logout and its rotation. Nothing here takes a provider's token. */
export type SessionReader = {
    /**
     * The presented bearer as a statement compares it, at the layer's instant, conditioned on the thumbprint of the key the request's proof
     * verified with -- null on a sealed route alone, whose statement returns the keys (ports.ts, SessionProof) --, for a request whose first
     * statement carries the check, at no round trip of its own. Null for a bearer of no session's shape, for which none need be sent.
     */
    prove(presented: string, thumbprint: string | null): SessionProof | null;
    /** The session a bearer names, live now and bound to this key, in a statement of its own: for a request with no statement to carry it. */
    resolve(presented: string, thumbprint: string | null): Promise<Resolution>;
    /**
     * The logout: the session the bearer names revoked, unless it was already or it is bound to another key, whether or not
     * it has ended on this layer's clock -- a reader's may be behind it, and still read the session live.
     */
    logout(presented: string, thumbprint: string | null): Promise<Logout>;
    /**
     * The rotation of a session's client key, its two proofs verified in memory by the caller: the session the bearer names,
     * live now and bound to `oldThumbprint`, moves to `next`, and the old key holds for the envelopes sealed before it until
     * the overlap's end, KEY_OVERLAP_SECONDS from this layer's instant. Null for a bearer of no session's shape.
     */
    rotate(presented: string, oldThumbprint: string, next: SessionKeyBinding): Promise<KeyRotation | null>;
};

export function createSessionReader(options: SessionReaderOptions): SessionReader {
    const { store } = options;
    const instant = sessionClock(options.now);
    const prove = (presented: string, thumbprint: string | null): SessionProof | null => (isSessionBearer(presented)
        ? Object.freeze({ tokenHash: bearerSecretHash(presented), at: instant(), thumbprint })
        : null);
    return Object.freeze({
        prove,
        async resolve(presented: string, thumbprint: string | null): Promise<Resolution> {
            const proof = prove(presented, thumbprint);
            if (proof === null) return Object.freeze({ ok: false as const, reason: 'malformed_bearer' as const });
            const session = await store.resolve(proof);
            return typeof session === 'string'
                ? Object.freeze({ ok: false as const, reason: session })
                : Object.freeze({ ok: true as const, session });
        },
        async logout(presented: string, thumbprint: string | null): Promise<Logout> {
            const proof = prove(presented, thumbprint);
            if (proof === null) return 'nothing_to_revoke';
            const { revoked, anotherKey } = await store.revoke(proof);
            return revoked ? 'revoked' : anotherKey ? 'another_key' : 'nothing_to_revoke';
        },
        async rotate(presented: string, oldThumbprint: string, next: SessionKeyBinding): Promise<KeyRotation | null> {
            const proof = prove(presented, oldThumbprint);
            return proof === null ? null : store.rotateKey(proof, next, proof.at + KEY_OVERLAP_SECONDS * 1000);
        },
    });
}
