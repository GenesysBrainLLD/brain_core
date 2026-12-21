// The one predicate that says a session is live, and the reads that carry it (authenticationSessions.ts says why there is one), and the
// subject's lock, its one text: a module of its own, below the store, so that the statements the store's transactions reach, or that carry
// what those carry -- the administration's caller and its writers, the delegation behind the subject's lock, the people's writes behind their
// caller's -- reach it without reaching the store (delegation.ts, people.ts). authenticationSessions.ts re-exports what the other repositories
// import of it.

import { and, eq, exists, gt, isNull, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import { authenticationSessions } from '../schema/index.ts';
import type { Session, SessionKeys, SessionProof, SubjectLock } from '../session/ports.ts';
import { jsonbAsStored } from './jsonbAsStored.ts';

/** The key of a subject's lock: the subject, whole, in a space of its own among the advisory keys; or the same text of a statement's column. */
const subjectKey = (subject: string | SQLWrapper): SQL => (typeof subject === 'string'
    ? sql`${JSON.stringify(['authentication', subject])}` : sql`'["authentication",' || pg_catalog.to_json(${subject})::pg_catalog.text || ']'`);

/**
 * The subject's lock as a statement takes it, held until its transaction ends: shared to mint, and by the statements that take it themselves --
 * the edge's enqueue (maskedIngest.ts), a write of a project's people (people.ts) --; exclusive to kill. The one text of its key and its calls.
 */
export const subjectLock = (subject: string | SQLWrapper, lock: SubjectLock): SQL => (lock === 'mint'
    ? sql`pg_catalog.pg_advisory_xact_lock_shared(pg_catalog.hashtextextended(${subjectKey(subject)}, 0))`
    : sql`pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(${subjectKey(subject)}, 0))`);

/** Not revoked: the half of liveness no clock decides, and the only state a revocation chooses its rows by. */
export function notRevoked(): SQL {
    return isNull(authenticationSessions.revokedAt);
}

/** Not revoked, and ending after the instant `at`, in epoch milliseconds: the half of liveness that names no session. */
export function liveAt(at: number): SQL {
    return and(notRevoked(), gt(authenticationSessions.expiresAt, new Date(at))) as SQL;
}

/**
 * Whether the session of `sessionId`, by its primary key, is live at `at`, in epoch milliseconds: what the levels of a request in clear read
 * again of the session that asked (clearMaterial.ts).
 */
export function sessionLiveById(db: Executor, sessionId: string, at: number): SQL {
    return exists(db.select({ one: sql`1` }).from(authenticationSessions).where(and(eq(authenticationSessions.sessionId, sessionId), liveAt(at)))) as SQL;
}

/** The session `proof` names, live at its instant, and under a request's proof bound to its key: the one predicate every read and the rotation take. */
export function live(proof: SessionProof): SQL {
    return and(eq(authenticationSessions.tokenHash, proof.tokenHash), liveAt(proof.at),
        proof.thumbprint === null ? undefined : eq(authenticationSessions.clientKeyThumbprint, proof.thumbprint)) as SQL;
}

/**
 * The columns of a session's keys, read with it, a JWK as it is stored, parsed once: a key's statement that reads a value nobody
 * stored would verify with it (jsonbAsStored.ts). Aliased, so that a statement that carries this one names each by its name.
 */
const KEY_COLUMNS = {
    profile: authenticationSessions.profile,
    clientKeyJwk: jsonbAsStored(authenticationSessions.clientKeyJwk).as('client_key_jwk'),
    clientKeyThumbprint: authenticationSessions.clientKeyThumbprint,
    previousKeyJwk: jsonbAsStored(authenticationSessions.previousKeyJwk).as('previous_key_jwk'),
    previousKeyThumbprint: authenticationSessions.previousKeyThumbprint,
    previousKeyUntil: authenticationSessions.previousKeyUntil,
};

/**
 * The session `proof` names, live at its instant, as a statement another statement can carry: no row, or one, by
 * the digest's unique index, with its keys in the same row: no statement more.
 * A read's first statement joins it (spaceReadFacts.ts), and `resolve` sends it alone.
 */
export function liveSession(db: Executor, proof: SessionProof) {
    return db.select({
        sessionId: authenticationSessions.sessionId,
        subject: authenticationSessions.subject,
        expiresAt: authenticationSessions.expiresAt,
        use: authenticationSessions.sessionUse,
        ...KEY_COLUMNS,
    }).from(authenticationSessions).where(live(proof));
}

/**
 * The subject of the session `proof` names, live at its instant, bound to its key and minted for `use`, as a statement another carries:
 * the administrator a write reads again in its own statement (administration.ts, administratorOf), and the creator of a project none
 * administers yet (creations.ts, writeProject). So a session of another use, another key's proof or a session revoked writes nothing.
 */
export function liveSessionOfUse(db: Executor, proof: SessionProof, use: Session['use']) {
    return db.select({ subject: authenticationSessions.subject, sessionId: authenticationSessions.sessionId })
        .from(authenticationSessions).where(and(live(proof), eq(authenticationSessions.sessionUse, use)) as SQL);
}

/** The keys of a row read with KEY_COLUMNS, as the session layer holds them. */
export function sessionKeysOf(row: { readonly profile: string; readonly clientKeyJwk: unknown; readonly clientKeyThumbprint: string | null; readonly previousKeyJwk: unknown; readonly previousKeyThumbprint: string | null; readonly previousKeyUntil: Date | null }): SessionKeys {
    return Object.freeze({
        profile: row.profile as SessionKeys['profile'],
        clientKeyJwk: row.clientKeyJwk as SessionKeys['clientKeyJwk'],
        clientKeyThumbprint: row.clientKeyThumbprint,
        previousKeyJwk: row.previousKeyJwk as SessionKeys['previousKeyJwk'],
        previousKeyThumbprint: row.previousKeyThumbprint,
        previousKeyUntil: row.previousKeyUntil,
    });
}

/**
 * Whether the digest `proof` names a row bound to another key than the proof's, whatever its state: a stolen bearer's mark, for the
 * outcome's reason, read only where the statement found no session for this key. So the probe of the digest's unique index runs only
 * where `missing`, the statement's own word for that, holds, the column false elsewhere; for a null thumbprint, no row: no key was asked for.
 */
export function underAnotherKey(db: Executor, proof: SessionProof, missing: SQLWrapper): SQL<boolean> {
    const probe = db.select({ one: sql`1` }).from(authenticationSessions).where(and(
        eq(authenticationSessions.tokenHash, proof.tokenHash),
        proof.thumbprint === null ? sql`false` : sql`${authenticationSessions.clientKeyThumbprint} IS DISTINCT FROM ${proof.thumbprint}`,
    ) as SQL);
    return sql<boolean>`CASE WHEN ${missing} THEN ${exists(probe)} ELSE false END`;
}
