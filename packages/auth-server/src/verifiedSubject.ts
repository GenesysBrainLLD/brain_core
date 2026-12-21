// The whole of what a verified token tells the application, a closed record and never the claims: with a claims bag reachable,
// `claims.roles` is one property access away, and authorization is back in the provider's tokens with no import crossing the boundary. The
// provider says who a person is, and our own tables what that subject may do, in which workspace.
//
// Absent on purpose: `iss`, the configured issuer by construction, on which a caller would branch; `exp`, since the session layer mints its
// own lifetime; roles, groups, permissions, scope and entitlements, which providerAgnosticPort.test.ts holds out. `nonce` is returned as
// it came: a client commits to its key in it (packages/seal/src/commitment.ts), and what a commitment is, and what the exchange answers
// of one, is the session layer's. It says who may hold the session, not what the session may do.

import { TokenRejected } from './errors.ts';

/** A subject proven by a signature, and nothing else. */
export type VerifiedSubject = {
    /**
     * The OIDC `sub` claim, verbatim: `core.users.subject`, the account's primary key. Stored exactly as the provider wrote
     * it: an identifier that gets normalised on the way in is an identifier that stops matching the row it keys.
     */
    readonly subject: string;
    /** The `email` claim when the provider sent one. Not an identifier; `subject` is. */
    readonly email?: string;
    /**
     * The `email_verified` claim when the provider sent one: a claim, never a column of ours (core.users holds none), and
     * never inferred: an email with no `email_verified` beside it leaves this undefined rather than false or true, because
     * the provider did not say.
     */
    readonly emailVerified?: boolean;
    /**
     * The `nonce` claim when the provider sent one, verbatim: the commitment to a client's
     * key the exchange recomputes. Undefined when the token carries none, which the
     * exchange refuses and the port does not.
     */
    readonly nonce?: string;
};

/**
 * Narrow a verified claims set to the port. Field by field on purpose — no spread, no copy of
 * the rest — so that a claim the provider adds tomorrow cannot arrive in the application
 * without an edit here.
 */
export function projectVerifiedSubject(claims: Readonly<Record<string, unknown>>): VerifiedSubject {
    const sub = claims.sub;
    if (sub === undefined) throw new TokenRejected('missing_required_claim');
    if (typeof sub !== 'string' || sub.trim().length === 0) {
        throw new TokenRejected('malformed_claim');
    }

    const email = claims.email;
    if (email !== undefined && typeof email !== 'string') throw new TokenRejected('malformed_claim');

    const emailVerified = claims.email_verified;
    if (emailVerified !== undefined && typeof emailVerified !== 'boolean') {
        throw new TokenRejected('malformed_claim');
    }

    const nonce = claims.nonce;
    if (nonce !== undefined && typeof nonce !== 'string') throw new TokenRejected('malformed_claim');

    // Built as a literal and widened once, so the returned object has exactly these
    // keys. `email: undefined` would be a key, so each optional field is set only when
    // the claim is there.
    const subject: { subject: string; email?: string; emailVerified?: boolean; nonce?: string } = { subject: sub };
    if (email !== undefined) subject.email = email;
    if (emailVerified !== undefined) subject.emailVerified = emailVerified;
    if (nonce !== undefined) subject.nonce = nonce;

    // Frozen, because `readonly` is erased at run time and this value is the answer to
    // "who is this". Without it, a middleware doing `context.user.subject = other` is a
    // one-line privilege change that type-checks everywhere it is read. With it, the
    // assignment throws in a module (every file here is one) and the type stops being a
    // promise the runtime does not keep.
    return Object.freeze(subject);
}
