// The authentication exchange's half of the session layer: `mint`, the one operation that takes the identity provider's token, which the
// exchange alone may import (`session-mint-only-in-the-exchange`, gate 2), for it mints a session at any token the port admits. The token is
// verified and its subject asked of the provider ONCE, by the port's `admit`; the subject is stored as the port gave it and nothing else of
// it kept, one no column can hold minting none. THE LIFETIME, an hour at most, is configured here and runs from the instant read before the
// provider is asked. THE LOGOUT'S EPOCH: the logout clock is read before the provider is asked, and behind the subject's lock an attempt
// whose order is below the subject's epoch, begun before a kill of the subject, mints nothing. THE CLIENT'S KEY goes in the row as
// the token's nonce commits to it, verified in memory. THE CLOSURE OF A COMPROMISE ends the subject's sessions at the provider first; then,
// the subject's lock taken exclusively, it revokes their sessions, keys and families, reads the barrier and mints, for a key no row of theirs
// holds. THE ADMINISTRATOR'S SESSION is the body's to ask, 15 minutes at most. A request that left before the insert mints nothing.

import {
    AdmissionRefused, TokenRejected, type SessionTerminator, type TokenRejectionReason, type TokenVerifier,
} from '../../../../packages/auth-server/src/index.ts';
import { commitmentRefusal, type CommitmentRefusal } from '../../../../packages/seal/src/index.ts';
import { bearerSecretHash, mintBearerSecret } from '../bearer/bearerSecret.ts';
import { ADMIN_SESSION_LIFETIME_MAX_SECONDS } from '../schema/identity-access.ts';
import { endAtProvider, type ProviderEnd } from './providerEnd.ts';
import type { Session, SessionKeyBinding, SessionStore, SessionUse } from './ports.ts';
import { SESSION_BEARER_PREFIX, sessionClock, storableSubject } from './sessions.ts';

/**
 * The longest a session minted here lives: one hour (THE LIFETIME, above). Below the schema's ceiling,
 * AUTHENTICATION_SESSION_LIFETIME_MAX_SECONDS, which a CHECK holds for any writer.
 */
export const SESSION_LIFETIME_SECONDS_MAX = 3_600;

/** A session's lifetime unless the deployment configures a shorter one: the hour itself. */
export const SESSION_LIFETIME_SECONDS_DEFAULT = SESSION_LIFETIME_SECONDS_MAX;

/** Thrown at construction when the configuration is refused: a misconfigured layer is not a refused request. */
export class SessionConfigurationError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'SessionConfigurationError';
    }
}

export type SessionMintOptions = {
    /** The identity port, whose `admit` is asked once per authentication, and nothing on a request after. */
    readonly verifier: TokenVerifier;
    /** The provider's half of the closure of a compromise: asked only for one. */
    readonly terminator: SessionTerminator;
    /** The store's transaction of a subject's sessions, in which the barrier and the epoch are read and the session inserted; and the logout clock, read before the provider is asked. */
    readonly store: Pick<SessionStore, 'forSubject' | 'holdsKey' | 'logoutOrder'>;
    /** Seconds, an integer from 1 to SESSION_LIFETIME_SECONDS_MAX; SESSION_LIFETIME_SECONDS_DEFAULT unless given. */
    readonly lifetimeSeconds?: number;
    /** Epoch milliseconds; `Date.now` unless a test gives another. */
    readonly now?: () => number;
};

/**
 * Why an authentication minted no session: the token refused by the port, its subject by the provider, or the provider unavailable;
 * a `nonce` committed to no key or to another; a subject no column can hold, or barred until readmitted; an attempt begun before a
 * kill of the subject (THE LOGOUT'S EPOCH, above); a closure with a key the subject holds; a request that left before the insert.
 */
export type MintRefusal =
    | TokenRejectionReason
    | CommitmentRefusal
    | 'subject_not_admitted'
    | 'subject_state_unavailable'
    | 'subject_not_storable'
    | 'subject_barred'
    | 'begun_before_kill'
    | 'exchange_key_not_new'
    | 'exchange_abandoned';

/** What a closure came to: the provider's sessions ended too, or ours alone, the old tokens able to mint until their `exp`. */
export type Closure = 'complete' | 'provider_not_ended';

/** A session minted, with the bearer the client keeps, shown here once and never stored; or why none was. */
export type Minted =
    | { readonly ok: true; readonly token: string; readonly session: Session; readonly closure?: Closure }
    | { readonly ok: false; readonly reason: MintRefusal };

/** The client's key the exchange presents, its proof of possession verified, and the salt its commitment is under. */
export type ExchangeBinding = SessionKeyBinding & { readonly nonceSalt: Uint8Array };

export type MintRequest = {
    readonly binding: ExchangeBinding;
    /** The closure of a compromise (THE CLOSURE, above): every session of the subject revoked, in the transaction that mints this one. */
    readonly closeCompromise?: boolean;
    /** What the session is minted for: the data plane's unless the exchange asks for the administrator's (THE ADMINISTRATOR'S SESSION, above). */
    readonly use?: SessionUse;
    readonly signal?: AbortSignal;
};

/** The authentication exchange's operation. */
export type SessionMint = {
    /**
     * The provider's token admitted once -- verified, and its subject asked of the provider --, its `nonce` held to the
     * commitment to `binding`, and a session bound to that key minted for its subject; nothing, if `signal` aborts before the
     * session is stored.
     */
    mint(providerToken: string, request: MintRequest): Promise<Minted>;
};

const refused = (reason: MintRefusal): Minted => Object.freeze({ ok: false as const, reason });

/** What the transaction answers when the request left inside it: nothing inserted, and the mint says why. */
const ABANDONED = Symbol('abandoned');

/** What a closure's transaction answers for a key the rule refuses: nothing revoked, nothing inserted. */
const KEY_HELD = Symbol('key held');

/** What the transaction answers for an attempt begun before a kill of its subject: nothing inserted, and for a closure its revocations done. */
const BEGUN_BEFORE_KILL = Symbol('begun before kill');

function lifetimeOf(value: number | undefined): number {
    const seconds = value ?? SESSION_LIFETIME_SECONDS_DEFAULT;
    if (!Number.isSafeInteger(seconds) || seconds < 1 || seconds > SESSION_LIFETIME_SECONDS_MAX) {
        throw new SessionConfigurationError(
            `a session's lifetime is a whole number of seconds from 1 to ${SESSION_LIFETIME_SECONDS_MAX}, an hour, got ${String(value)}`);
    }
    return seconds;
}

export function createSessionMint(options: SessionMintOptions): SessionMint {
    const { verifier, terminator, store } = options;
    const lifetimeMs = lifetimeOf(options.lifetimeSeconds) * 1000;
    const instant = sessionClock(options.now);
    return Object.freeze({
        async mint(providerToken: string, request: MintRequest): Promise<Minted> {
            const { signal, binding } = request;
            const closing = request.closeCompromise === true;
            const use: SessionUse = request.use ?? 'data';
            if (use !== 'data' && use !== 'admin') throw new TypeError(`a session is minted for the data plane or for its administrator, not ${String(use)}`);
            // Read before the provider is asked, so that a session ends by the provider's admission plus the lifetime, whatever the exchange's delay.
            const createdAt = new Date(instant());
            const expiresAt = new Date(createdAt.getTime() + (use === 'admin' ? Math.min(lifetimeMs, ADMIN_SESSION_LIFETIME_MAX_SECONDS * 1000) : lifetimeMs));
            // The order once the token is verified, before the provider is asked: see THE LOGOUT'S EPOCH above.
            let order: number | undefined;
            let verified;
            try {
                verified = await verifier.admit(providerToken, { ...(signal === undefined ? {} : { signal }), beforeAsking: async () => { order = await store.logoutOrder(); } });
            } catch (error) {
                if (signal?.aborted === true) return refused('exchange_abandoned');
                if (error instanceof TokenRejected) return refused(error.reason);
                if (error instanceof AdmissionRefused) {
                    return refused(error.reason === 'not_admitted' ? 'subject_not_admitted' : 'subject_state_unavailable');
                }
                throw error;
            }
            // A port that asked the provider without the order mints nothing it could not compare.
            if (order === undefined) throw new TypeError('the provider was asked before the logout\'s order was read');
            const ordered: number = order;
            const { subject, nonce } = verified;
            const unbound = commitmentRefusal(nonce, binding.thumbprint, binding.nonceSalt);
            if (unbound !== null) return refused(unbound);
            if (!storableSubject(subject)) return refused('subject_not_storable');
            if (signal?.aborted === true) return refused('exchange_abandoned');
            if (closing && await store.holdsKey(subject, binding.thumbprint)) return refused('exchange_key_not_new');
            // Outside any transaction, before ours (THE CLOSURE OF A COMPROMISE, above): ended there, a thief's token mints nothing after it.
            const ended: ProviderEnd | null = closing ? await endAtProvider(terminator, subject) : null;
            const token = `${SESSION_BEARER_PREFIX}${mintBearerSecret()}`;
            // The barrier and the epoch are read behind the subject's lock, in the transaction that inserts: a kill that bars the
            // subject or raises its epoch while this mint was verifying either commits first, and this reads it, or waits for this
            // insert, and revokes it (services/core/src/repositories/authenticationSessions.ts). A closure takes the lock
            // exclusively, revokes first, compares its own order with the epoch it found and then raises it, and reads the barrier
            // after (THE CLOSURE, above).
            const sessionId = await store.forSubject(subject, closing ? 'revoke' : 'mint', async (tx) => {
                if (closing) {
                    if (await tx.holdsKey(binding.thumbprint)) return KEY_HELD;
                    await tx.revokeAll(createdAt.getTime());
                    await tx.revokeKeys(createdAt.getTime(), { kind: 'subject', id: subject });
                    const closed = await tx.closeFamilies(createdAt.getTime(), 'compromise', ordered);
                    if (await tx.barred()) return null;
                    if (closed.begunBeforeKill) return BEGUN_BEFORE_KILL;
                } else {
                    const standing = await tx.standing(ordered);
                    if (standing === 'barred') return null;
                    if (standing === 'begun_before_kill') return BEGUN_BEFORE_KILL;
                }
                if (signal?.aborted === true) return ABANDONED;
                return tx.insert({ tokenHash: bearerSecretHash(token), createdAt, expiresAt, use, key: { jwk: binding.jwk, thumbprint: binding.thumbprint } });
            });
            if (sessionId === null) return refused('subject_barred');
            if (sessionId === BEGUN_BEFORE_KILL) return refused('begun_before_kill');
            if (sessionId === ABANDONED) return refused('exchange_abandoned');
            if (sessionId === KEY_HELD) return refused('exchange_key_not_new');
            if (ended?.unexpected != null) throw ended.unexpected.error;
            // No such subject, of the subject the provider has just admitted, is an address that names nobody more often than a deletion: nothing says it was ended.
            const closure: Closure | undefined = ended === null ? undefined : ended.provider === 'ended' ? 'complete' : 'provider_not_ended';
            return Object.freeze({ ok: true as const, token, session: Object.freeze({ sessionId, subject, expiresAt, use }), ...(closure === undefined ? {} : { closure }) });
        },
    });
}
