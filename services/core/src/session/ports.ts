// The port the session layer stores its sessions through. The Postgres implementation is in
// services/core/src/repositories/authenticationSessions.ts; nothing in this directory touches the ORM or a driver
// (`orm-only-in-the-data-layer`, `no-raw-sql-outside-repositories`).

import type { EcPublicJwk } from '../../../../packages/anchor/src/index.ts';
import type { BearerSecretHash } from '../bearer/bearerSecret.ts';
import type { ApiKeyOperation, ClearPolicy } from '../keys/apiKeys.ts';
import type { ClientKeyJwk } from '../keys/clientKey.ts';
import type { SESSION_USES } from '../schema/identity-access.ts';

// A THUMBPRINT THAT IS NOT NULL IS COMPARED IN THE ONE PREDICATE (services/core/src/repositories/authenticationSessions.ts, `live`), so
// every statement that carries a session under a request's proof reads nothing for another key, and writes nothing. Null is the sealed
// route's alone: its proof signs an envelope and names its key by a `kid`, so its statement returns the keys, and the proof is verified in
// memory against them, before anything is written.

/**
 * A bearer as a statement compares it: its digest, never the bearer; the instant its session must be live at, a number of epoch milliseconds no
 * holder can move; the thumbprint of the client's key its proof verified with. Made for one request on the session layer's clock (sessions.ts,
 * `prove`): one instant for every statement that checks the session, an instant gone for a proof kept past its request.
 */
export type SessionProof = { readonly tokenHash: BearerSecretHash; readonly at: number; readonly thumbprint: string | null };

/** A session's profile: bound to a client's key, or unbound, the edge's alone. */
export type SessionProfile = 'bound' | 'unbound';

/**
 * What a session was minted for: the data plane's ordinary session, or the administrator's, short and minted apart, the only one
 * an administration write takes. Read in the statement a request makes anyway, never in a proof.
 */
export type SessionUse = typeof SESSION_USES[number];

/** The keys a session's row holds: what the statement that reads the session returns, in the same row, at no round trip of its own. */
export type SessionKeys = {
    readonly profile: SessionProfile;
    readonly clientKeyJwk: EcPublicJwk | null;
    readonly clientKeyThumbprint: string | null;
    /** The key a rotation moved it from, which verifies an envelope sealed before it, until previousKeyUntil. */
    readonly previousKeyJwk: EcPublicJwk | null;
    readonly previousKeyThumbprint: string | null;
    readonly previousKeyUntil: Date | null;
};

/** What a live session vouches for: its id, stable for its life, the subject verified at its authentication, its end, what it was minted for; and its keys, where the statement read them. */
export type Session = { readonly sessionId: string; readonly subject: string; readonly expiresAt: Date; readonly use: SessionUse; readonly key?: SessionKeys };

/** The client's key a session is bound to, as the exchange read it from its body: held to its one grammar. */
export type SessionKeyBinding = { readonly jwk: EcPublicJwk; readonly thumbprint: string };

/** A session minted at an authentication, as it is stored for the transaction's subject: its bearer's digest, its own lifetime and the client's key it is bound to. */
export type NewSession = {
    readonly tokenHash: BearerSecretHash;
    readonly createdAt: Date;
    readonly expiresAt: Date;
    readonly key: SessionKeyBinding;
    readonly use: SessionUse;
};

/**
 * What a read that found no session it could hand over says of why, for the outcome's reason and never the wire: no session live for the
 * digest, or a row of the digest bound to another client's key than the proof's. The wire's one `unauthorized` either way.
 */
export type SessionRefusal = 'no_live_session' | 'client_proof_invalid';

/** A logout's statement: whether it revoked the row, and whether the row is bound to another key than the proof's, which writes nothing. */
export type Revocation = { readonly revoked: boolean; readonly anotherKey: boolean };

/** A rotation's statement: whether the row moved, or why not. */
export type KeyRotation = { readonly rotated: true } | { readonly rotated: false; readonly reason: SessionRefusal };

// THE DELEGATION an API key is: what a writer of keys hands the subject's transaction, and what it answers (repositories/delegation.ts). Each
// writer reads its caller's session first, then takes the subject's lock -- shared for who makes a delegation, exclusive for a killer --, and
// writes in a statement that starts after the wait, conditioned on the caller read again: so one commits first, and the other reads it. A
// killer is an authorized success, or nothing: its writes are one statement's with its caller's re-read, the transaction rolled back whole
// where that does not hold, and the route answers the caller as the statement read it.

/** The operation a key's creation names: the digest of its Idempotency-Key, and its request's fingerprint. */
export type DelegationOperation = { readonly keyDigest: string; readonly fingerprint: string };

/** What every delegation writes: who asks, the new key's id and secret's digest, the client's key it binds, its instant and its operation. */
type DelegationCommon = {
    /** The administrator's session that asks, under the request's proof: read again in the statement. */
    readonly proof: SessionProof;
    readonly projectId: string;
    /** The new key's id, 'key_' and 24 lowercase hex from the CSPRNG. */
    readonly keyId: string;
    /** The digest of the new key's bearer; the bearer itself is shown once, and never sent to a statement. */
    readonly tokenHash: BearerSecretHash;
    readonly clientKey: { readonly jwk: ClientKeyJwk; readonly thumbprint: string };
    /** The creation's instant, epoch milliseconds, read after the subject's lock: for a rotation, after the old key's row is locked too. */
    readonly at: number;
    readonly operation: DelegationOperation;
};

/** The scope a key is issued with, or that a rotation names: a rotation inherits its predecessor's, and names it unchanged. */
export type DelegationScope = {
    readonly appId: string;
    readonly name: string | null;
    /** The write cone; the read cone, where it also reads what others published; and the latter's own level of the clear. */
    readonly spaceIds: readonly string[];
    readonly readSpaceIds: readonly string[];
    readonly operations: readonly ApiKeyOperation[];
    readonly clear: ClearPolicy;
    readonly readClear: ClearPolicy;
    /** The new key's end, epoch milliseconds. */
    readonly expiresAt: number;
};

/** A delegation the subject's transaction writes: an issue, a rotation of a key its caller holds, or an adoption. */
export type Delegation =
    | DelegationCommon & DelegationScope & { readonly kind: 'issue' }
    | DelegationCommon & DelegationScope & { readonly kind: 'rotation'; readonly replaces: string; readonly overlapEndsAt: number }
    | DelegationCommon & { readonly kind: 'adoption'; readonly replaces: string };

/** A key as its row holds it, never its secret. */
export type KeyRecord = {
    readonly keyId: string;
    readonly projectId: string;
    readonly appId: string;
    readonly name: string | null;
    readonly spaceIds: readonly string[];
    readonly readSpaceIds: readonly string[];
    readonly operations: readonly ApiKeyOperation[];
    readonly clear: ClearPolicy;
    readonly readClear: ClearPolicy;
    readonly clientKeyThumbprint: string;
    readonly heldBy: string;
    readonly createdAt: Date;
    readonly expiresAt: Date;
    readonly revokedAt: Date | null;
    readonly replaces: string | null;
    readonly replaceKind: 'rotation' | 'adoption' | null;
    readonly lineageId: string;
};

/**
 * The key a replacement replaced, as the statement left it: shortened by a rotation, or revoked where its overlap ends before its creation;
 * revoked by an adoption. With its read cone, of which its heir's holds the Spaces still live.
 */
export type ReplacedKey = { readonly keyId: string; readonly expiresAt: Date; readonly revokedAt: Date | null; readonly readSpaceIds: readonly string[] };

/** The positions, from 0, in each cone of a key's -- `spaces`, `readSpaces` -- of the Spaces that are no live Space of the project; null where none is. */
export type SpacesGone = { readonly spaces: readonly number[] | null; readonly readSpaces: readonly number[] | null };

/**
 * What the delegation's statement wrote: the new key and the key it replaced; or nothing, whether for an end no later than its holder's grant,
 * and, where the Spaces of the key were the one reason, those that are no live Space of the project, by cone: an issue's two, an heir's write cone.
 */
export type Delegated = { readonly written: KeyRecord; readonly replaced: ReplacedKey | null }
    | { readonly written: null; readonly ended: boolean; readonly spacesGone: SpacesGone | null };

/**
 * The key a rotation replaces, read under its row's lock before the rotation's instant is read -- whoever shortens a key reads its instant
 * after the lock on the old key's row, as a job's commit reads its own --: its row in the project, the heir that replaced it if one has,
 * and the key the rotation's own operation made already, if it has.
 */
export type ReplacedUnderLock = {
    /** Whether the administrator's session the rotation asks with still holds, read under the lock: no, and nothing is decided on the rest. */
    readonly callerOk: boolean;
    readonly key: KeyRecord | null;
    readonly heir: string | null;
    readonly operationKey: { readonly key: KeyRecord; readonly fingerprint: string } | null;
};

/** Who asks for a kill in a project, under the request's proof, read again in the killer's statement; and the instant its writes are stamped with. */
export type KillAsked = { readonly proof: SessionProof; readonly projectId: string; readonly at: number };

/**
 * The caller of a route of a project's administration, as a statement read it (services/core/src/repositories/administration.ts):
 * its session, live at the proof's instant and bound to its key, or why none; whether the project is live; whether the session's
 * subject administers it; and whether it is a member of one of its live Spaces, for the code of a refusal alone.
 */
export type AdministrationCaller =
    | { readonly session: null; readonly reason: 'no_live_session' | 'client_proof_invalid' }
    | { readonly session: Session; readonly projectLive: boolean; readonly administers: boolean; readonly member: boolean };

/** Whether a killer's caller held at its re-read, and the caller as that same statement read it: why it did not, on the snapshot that decided it. */
export type KillerCaller = { readonly callerOk: boolean; readonly caller: AdministrationCaller };

/** What the revocation of the keys a subject holds in a project came to: its caller, and how many keys it revoked. */
export type KeyKilled = KillerCaller & { readonly keysRevoked: number };

/** What the end of a subject's grant came to: its caller, whether the subject owns the project -- which no grant holds --, and whether a grant ended. */
export type GrantEnded = KillerCaller & { readonly owner: boolean; readonly ended: boolean };

/** Who a revocation of every key a subject holds is audited as: the operator of the deploy, or the subject itself, closing a compromise. */
export type RevocationActor = { readonly kind: 'system' | 'subject'; readonly id: string };

// THE AUTHORIZATION SERVER'S MINT: an MCP host's credential is minted as the exchange mints a session, behind the subject's shared lock, the
// subject read first off the row of the code or the refresh token presented, and the provider asked the user's state before the transaction
// (services/core/src/oauth/tokens.ts); then one statement, after the wait, reads the barrier, consumes the code or the refresh atomically,
// and writes the family, its next refresh and its gbe_ chained to that row alone (services/core/src/repositories/authorizationServer.ts). So
// a barrier that commits first is read, and one that waits for the mint closes the family it made: no gbe_ is left live beside a barrier.

/**
 * What the authorization server's mint presents behind the subject's shared lock: the code or the refresh token it redeems, by its digest, with
 * what the request named, compared again in the statement -- a code's client, redirect and resource, a refresh's client --, and a code's new
 * family's id; the digests of what it mints, a gbe_ of the hosted MCP's audience and the next refresh token; its instant, epoch milliseconds.
 */
export type HostCredentialIssue = {
    readonly presented:
        | { readonly kind: 'code'; readonly codeHash: BearerSecretHash; readonly clientId: string; readonly redirectUri: string; readonly resource: string; readonly familyId: string }
        | { readonly kind: 'refresh'; readonly refreshHash: BearerSecretHash; readonly clientId: string };
    readonly tokenHash: BearerSecretHash;
    readonly refreshHash: BearerSecretHash;
    readonly at: number;
};

/**
 * What the mint's statement came to: the credential minted, with its family, its end and the scope granted; or nothing, and why: the subject barred;
 * a code whose flow began before a kill of its subject; a refresh presented consumed already, a reuse, which closed its family in the same
 * statement; or nothing live to redeem, a code consumed meanwhile or a family closed, ended or idle.
 */
export type HostCredentialIssued =
    | { readonly issued: true; readonly refreshFamilyId: string; readonly expiresAt: Date; readonly scope: string }
    | { readonly issued: false; readonly reason: 'subject_barred' | 'begun_before_kill' | 'reused' | 'not_live' };

/** Why a killer closes every family of a subject: a revocation of its sessions, a bar, a compromise's closure. */
export type FamilyKill = 'revoked' | 'barred' | 'compromise';

/**
 * What the killers' step came to: the families it closed; for a kill that mints too -- a compromise's closure, which raises the epoch itself
 * --, whether its own attempt began before an earlier kill, its order against the epoch as it stood before this raise, false for one that
 * names no attempt; and the epoch raised, which an account's erasure deletes (endAccount).
 */
export type FamiliesClosed = { readonly families: number; readonly begunBeforeKill: boolean; readonly epoch: number };

/**
 * What a mint reads behind the subject's lock before it inserts, in one statement: the subject barred; its attempt begun before a
 * kill of the subject, the attempt's order below the subject's logout epoch; or neither, free to mint.
 */
export type MintStanding = 'barred' | 'begun_before_kill' | 'free';

/**
 * The subject's lock a transaction of its sessions takes first: shared by every mint of the subject, so that mints do
 * not wait for one another, and exclusive to a revocation of its sessions, which waits for every mint in flight and is
 * waited for by every mint after it.
 */
export type SubjectLock = 'mint' | 'revoke';

/** What the account service says of a subject in a live project of an incarnation: who is to own it in their place, and when they left its account; null for what it does not say. */
export type AccountFollow = {
    readonly leaseId: string;
    readonly project: string;
    readonly incarnation: string;
    readonly owner: string | null;
    /** Epoch milliseconds: what was given after it stays. */
    readonly leftAt: number | null;
    readonly at: number;
};

/** What it came to: whether the project has another owner, whether a grant ended, and how many memberships. */
export type AccountFollowed = { readonly owner: boolean; readonly grant: boolean; readonly memberships: number };

/**
 * The steps of one transaction of a subject's sessions and delegations, each statement after the subject's lock: it reads what every holder of
 * the lock before it committed. A killer's step -- a barrier, a revocation, the end of a grant, another owner in the subject's place, the killer's common statement -- refuses a lock
 * held shared before any statement (KillerWithoutExclusiveLock), and every writer of such a death is declared a killer or none (tools/census/killers.test.ts).
 */
export interface SubjectTransaction {
    /** The lock this transaction took first: 'mint', shared, or 'revoke', exclusive. */
    readonly lock: SubjectLock;
    /** Whether the subject is barred: the closure of a compromise reads it before it inserts, once its own revocation is done. */
    barred(): Promise<boolean>;
    /**
     * The mint's one read before it inserts: whether the subject is barred, or the attempt of `order` -- the logout clock as the
     * attempt read it before the provider was asked -- began before a kill of the subject; or neither.
     */
    standing(order: number): Promise<MintStanding>;
    /** Whether any row of the subject was minted under the key of this thumbprint or holds it, as its current key or its previous one, revoked or not: a closure reads it before it revokes. */
    holdsKey(thumbprint: string): Promise<boolean>;
    /** Stores a session minted for the subject, and returns its id. */
    insert(session: NewSession): Promise<string>;
    /** Bars the subject, stamped `at`, in epoch milliseconds, unless it is barred already: whether it was not. */
    bar(at: number): Promise<boolean>;
    /**
     * Revokes every session of the subject not revoked yet, ended or not, stamped `at`, in epoch milliseconds, and says
     * how many: the rows it closed, not the sessions live at `at`.
     */
    revokeAll(at: number): Promise<number>;
    /**
     * Revokes every key the subject holds, in every project, not revoked yet, stamped `at`: the bar's and the closure of a
     * compromise's half on keys, each project's an audit line of `actor`'s. How many keys.
     */
    revokeKeys(at: number, actor: RevocationActor): Promise<number>;
    /** The killer's common statement: the caller read again, and every key the subject holds in the project revoked, in one statement. */
    kill(kill: KillAsked): Promise<KeyKilled>;
    /**
     * Ends the subject's grant of the project's administration, its caller read again, in one statement: the subject's right to hold a key
     * there, so that from the commit none of theirs holds. No key is revoked: another administrator may adopt one. Never the owner's.
     */
    endGrant(end: KillAsked): Promise<GrantEnded>;
    /**
     * What the account service says of the subject in a project, under the lease that holds the account port, in one statement: another owner
     * in the subject's place, and the end of the administration and the memberships they held there when they left the account. Null where
     * the lease holds the port no longer. No key is revoked: none of theirs holds from the commit, and an administrator may adopt one.
     */
    followAccount(follow: AccountFollow): Promise<AccountFollowed | null>;
    /** A rotation's first step behind the subject's lock: its caller read again, the key it replaces, locked, with its heir and the rotation's own operation's key. */
    lockReplaced(proof: SessionProof, projectId: string, keyId: string, keyDigest: string): Promise<ReplacedUnderLock>;
    /** The delegation's conditioned write: the key issued, rotated or adopted, and the key it replaced, in one statement; or nothing. */
    delegate(delegation: Delegation): Promise<Delegated>;
    /** The authorization server's mint, behind the shared lock: the code or the refresh consumed and what follows it written, in one statement; or nothing. */
    issueHostCredential(issue: HostCredentialIssue): Promise<HostCredentialIssued>;
    /**
     * Closes every refresh family of the subject not closed yet, stamped `at`, for `reason`, ends its grants in flight, and raises its
     * logout epoch past every attempt begun before it: a killer's step, as revokeAll is.
     * How many families, and, given the order of the kill's own attempt, whether the epoch it found refuses it.
     */
    closeFamilies(at: number, reason: FamilyKill, order?: number): Promise<FamiliesClosed>;
    /** Whether a live project gives the subject a right: its owner, the holder of a live grant, a member of a live Space. */
    holdsRight(): Promise<boolean>;
    /**
     * Deletes what the kill that raised `epoch`, its account's erasure's, ended of the subject's sign-ins, and what the attempts begun before it left
     * since: its flows and codes of an order below it, its closed families, its sessions ended by `endedBy`, epoch milliseconds, and the epoch itself
     * where it stands still; nothing where a live project gives the subject a right. Asked once those attempts are over. Whether it did.
     */
    endAccount(epoch: number, endedBy: number): Promise<boolean>;
}

/**
 * The sessions. One is live at an instant when it is neither revoked nor at or past its end then, the one predicate both reads take, and nothing else
 * decides whether a session holds. A revocation takes its half that no clock decides: every row it names that is not revoked yet, ended or not by
 * its caller's clock, which may run ahead of a reader's.
 */
export interface SessionStore {
    /**
     * Runs `work` in one transaction that first takes the subject's lock, `lock`, and returns what it returns. A subject
     * no row can hold is refused before any statement: the session layer never sends one.
     */
    forSubject<T>(subject: string, lock: SubjectLock, work: (tx: SubjectTransaction) => Promise<T>): Promise<T>;
    /** SubjectTransaction's holdsKey with no lock and no transaction: what a closure asks before it asks the provider. */
    holdsKey(subject: string, thumbprint: string): Promise<boolean>;
    /**
     * The logout clock, in a statement of its own: the order an exchange takes before the provider is asked, which its mint compares
     * with the subject's epoch behind the subject's lock. A statement of no parameter: one round trip.
     */
    logoutOrder(): Promise<number>;
    /**
     * The session `proof` names, live at its instant and with its keys, or why none: no such session, or a row of the digest
     * bound to another key than the proof's. A read: it writes nothing, and reads no barrier.
     */
    resolve(proof: SessionProof): Promise<Session | SessionRefusal>;
    /**
     * Revokes the session `proof`'s digest names, unless it is revoked already or bound to another key than the proof's,
     * ended or not, and says which. The proof's instant stamps the revocation and chooses nothing. One statement.
     */
    revoke(proof: SessionProof): Promise<Revocation>;
    /**
     * Moves the session `proof` names, live at its instant and bound to the proof's key, to `next`: the key it held becomes
     * its previous one, until `previousUntil`, in epoch milliseconds. One statement, conditioned on the old key's thumbprint:
     * with another key's proof, or on a session that is not live, nothing is written.
     */
    rotateKey(proof: SessionProof, next: SessionKeyBinding, previousUntil: number): Promise<KeyRotation>;
    /** Lifts the subject's barrier, whether it had one; its sessions stay revoked. A subject no row can hold has none. */
    readmit(subject: string): Promise<boolean>;
}
