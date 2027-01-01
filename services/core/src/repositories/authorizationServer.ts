// The authorization server's statements: the flows in flight, the codes, the refresh families with their tokens, and the one that mints an MCP
// host's credential (services/core/src/oauth/ decides when each runs; session/ports.ts, THE AUTHORIZATION SERVER'S MINT, why in that order). A
// FLOW IS A ROW from its request to its decision, each step one statement conditioned on the step before: past the flow's life, or taken again, a
// step finds nothing, but the provider's return, whose take ends with the request that took it (takeProviderReturn). THE MINT IS ONE STATEMENT
// after the subject's shared lock: the barrier read; the code or the refresh consumed where `consumed_at IS NULL`, so that of two that meet one
// waits on the row and finds it consumed; the rest written from the consumed row alone. A refresh is read WHATEVER ITS consumed_at: presented
// again, it closes its family, one by its id and behind no lock, where every family of a subject is the killers', behind the exclusive one. What a
// family was authorized with is written once, from its code, and never updated. THE INSTANT is the caller's, never the server's now(): a step is
// stamped with it, or with the step before where a replica's clock is behind that one's, never refused for the skew. A failure is reduced to its
// code and its constraint: the driver's error carries every parameter, a digest among them.

import { and, eq, gt, isNotNull, isNull, lt, or, sql, type SQL } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import type { BearerSecretHash } from '../bearer/bearerSecret.ts';
import {
    EDGE_CREDENTIAL_LIFETIME_SECONDS, OAUTH_AUTHORIZATION_LIFETIME_SECONDS, OAUTH_CODE_LIFETIME_SECONDS, oauthAuthorizations, oauthCodes,
    oauthRefreshFamilies, oauthRefreshTokens, REFRESH_FAMILY_LIFETIME_SECONDS, type REDIRECT_CLASSES,
} from '../schema/index.ts';
import type { FamiliesClosed, HostCredentialIssue, HostCredentialIssued } from '../session/ports.ts';
import { FAMILY, familyOpen } from './edgeCredential.ts';
import { begunBeforeKill, clockValue, epochHolds, epochOf, logoutOrder } from './logoutEpoch.ts';
import { failureCode, postgresError } from './postgresError.ts';

/** A statement of the authorization server failed, reduced to its code and the constraint it names, never its parameters. */
export class AuthorizationStoreFailure extends Error {
    readonly code: string | null;
    readonly constraint: string | null;
    constructor(code: string | null, constraint: string | null) {
        super(`a statement of the authorization server failed${code === null ? '' : `: ${code}`}${constraint === null ? '' : ` (${constraint})`}`);
        this.name = 'AuthorizationStoreFailure';
        this.code = code;
        this.constraint = constraint;
    }
}

/**
 * The statement's result, or its failure as an AuthorizationStoreFailure: Postgres's SQLSTATE and constraint, or, where the failure is
 * none of Postgres's, the driver's code -- a connection lost under the statement, its answer gone, which the route answers by what a
 * retry would meet (http/oauthRoutes.ts).
 */
async function reduced<T>(statement: PromiseLike<T>): Promise<T> {
    try {
        return await statement;
    } catch (error) {
        const failure = postgresError(error);
        throw new AuthorizationStoreFailure(failure?.code ?? failureCode(error), failure?.constraint ?? null);
    }
}

const iso = (at: number): string => new Date(at).toISOString();

/** A redirect's class (identity-access.ts, REDIRECT_CLASSES). */
export type RedirectClass = typeof REDIRECT_CLASSES[number];

/**
 * What an authorization request is bound to, from the client's request and its metadata document: what the code it makes copies. The
 * client's `state` is no part of it: never stored, it crosses the provider's round trip in the browser's cookie (oauth/stateCookie.ts).
 */
export type ClientRequest = {
    readonly clientId: string;
    readonly clientName: string;
    readonly redirectUri: string;
    readonly redirectClass: RedirectClass;
    readonly resource: string;
    readonly scope: string;
    readonly codeChallenge: string;
};

/** An authorization accepted at the authorization endpoint: the client's request, this server's own sign-in at the provider, its instant. */
export type NewAuthorization = ClientRequest & {
    readonly stateHash: BearerSecretHash;
    readonly providerCodeVerifier: string;
    readonly providerNonce: string;
    readonly at: number;
};

/**
 * Writes an authorization in flight: one statement, the flow's state, and its order -- the logout clock as this INSERT reads it,
 * before the provider is asked --, which its code copies and its mint compares.
 */
export async function insertAuthorization(db: Executor, flow: NewAuthorization): Promise<void> {
    await reduced(db.insert(oauthAuthorizations).values({
        stateHash: flow.stateHash, clientId: flow.clientId, clientName: flow.clientName, redirectUri: flow.redirectUri, redirectClass: flow.redirectClass,
        resource: flow.resource, scope: flow.scope, codeChallenge: flow.codeChallenge,
        providerCodeVerifier: flow.providerCodeVerifier, providerNonce: flow.providerNonce,
        createdAt: new Date(flow.at), expiresAt: new Date(flow.at + OAUTH_AUTHORIZATION_LIFETIME_SECONDS * 1000), logoutOrder: logoutOrder(),
    }));
}

/** How long past a flow's end an attempt it began may last: the code its last instant may mint, and the request that redeems that code. */
export const flowAttemptMs = (requestMs: number): number => OAUTH_CODE_LIFETIME_SECONDS * 1_000 + requestMs;

/** A flow the provider's return took: its id, the client's request, and this server's verifier and nonce at the provider. */
export type ReturnedAuthorization = ClientRequest & { readonly authorizationId: string; readonly providerCodeVerifier: string; readonly providerNonce: string };

/**
 * The provider's return: the flow its state names, live and not signed in, taken and handed back; null for a state of no flow, one a request still
 * holds, or a flow signed in or past its life. A take ends `requestLifeMs` after it, the whole life of the request that made it, past which none of
 * its statements runs, so that the retry a return cut at the provider asks for takes the flow again: a state is one request's at a time. One statement.
 */
export async function takeProviderReturn(db: Executor, stateHash: BearerSecretHash, at: number, requestLifeMs: number): Promise<ReturnedAuthorization | null> {
    const [row] = await reduced(db.update(oauthAuthorizations).set({ returnedAt: sql`greatest(${iso(at)}::pg_catalog.timestamptz, ${oauthAuthorizations.createdAt})` })
        .where(and(eq(oauthAuthorizations.stateHash, stateHash), isNull(oauthAuthorizations.signedInAt),
            or(isNull(oauthAuthorizations.returnedAt), lt(oauthAuthorizations.returnedAt, new Date(at - requestLifeMs))), gt(oauthAuthorizations.expiresAt, new Date(at))))
        .returning({
            authorizationId: oauthAuthorizations.authorizationId, clientId: oauthAuthorizations.clientId, clientName: oauthAuthorizations.clientName,
            redirectUri: oauthAuthorizations.redirectUri, redirectClass: oauthAuthorizations.redirectClass, resource: oauthAuthorizations.resource,
            scope: oauthAuthorizations.scope, codeChallenge: oauthAuthorizations.codeChallenge,
            providerCodeVerifier: oauthAuthorizations.providerCodeVerifier, providerNonce: oauthAuthorizations.providerNonce,
        }));
    return row === undefined ? null : { ...row, redirectClass: row.redirectClass as RedirectClass };
}

/**
 * The provider's return given back, its state takeable again: what the return does when the provider could not be asked, so that the
 * retry its 503 asks for -- the user agent's return again, the provider back -- takes the flow and asks again. A flow signed in already is
 * never given back. One statement.
 */
export async function releaseProviderReturn(db: Executor, authorizationId: string): Promise<void> {
    await reduced(db.update(oauthAuthorizations).set({ returnedAt: null })
        .where(and(eq(oauthAuthorizations.authorizationId, authorizationId), isNotNull(oauthAuthorizations.returnedAt), isNull(oauthAuthorizations.signedInAt))));
}

/**
 * The sign-in the provider's return verified, written on its flow: the subject, and the digests of the consent page's token and of
 * its cookie. Whether it was written: a flow past its life, or signed in already, takes none. One statement.
 */
export async function recordSignIn(db: Executor, signIn: { readonly authorizationId: string; readonly subject: string; readonly consentTokenHash: BearerSecretHash; readonly consentCookieHash: BearerSecretHash; readonly at: number }): Promise<boolean> {
    const rows = await reduced(db.update(oauthAuthorizations)
        .set({
            subject: signIn.subject, signedInAt: sql`greatest(${iso(signIn.at)}::pg_catalog.timestamptz, ${oauthAuthorizations.returnedAt})`,
            consentTokenHash: signIn.consentTokenHash, consentCookieHash: signIn.consentCookieHash,
        })
        .where(and(eq(oauthAuthorizations.authorizationId, signIn.authorizationId), isNotNull(oauthAuthorizations.returnedAt), isNull(oauthAuthorizations.signedInAt),
            gt(oauthAuthorizations.expiresAt, new Date(signIn.at))))
        .returning({ authorizationId: oauthAuthorizations.authorizationId }));
    return rows.length > 0;
}

/** The person's decision at the consent page: an approval, which mints a code under `codeHash`, or a denial. */
export type ConsentDecision = { readonly approve: true; readonly codeHash: BearerSecretHash } | { readonly approve: false };

/** A flow the decision ended: where its client is sent back. */
export type DecidedAuthorization = { readonly redirectUri: string; readonly redirectClass: RedirectClass; readonly codeMinted: boolean };

/**
 * The consent page's POST: the flow its token, its cookie and its state's cookie name together, signed in, undecided and live, ended --
 * approved, the code minted from it, bound to what the flow is bound to, OAUTH_CODE_LIFETIME_SECONDS long --, in one statement; null for
 * no such flow: a token of none, a cookie of another page or none, a state's cookie of another flow, a flow decided already or past its life.
 */
export async function decideAuthorization(db: Executor, consent: {
    readonly consentTokenHash: BearerSecretHash; readonly consentCookieHash: BearerSecretHash; readonly stateHash: string; readonly at: number; readonly decision: ConsentDecision;
}): Promise<DecidedAuthorization | null> {
    const at = iso(consent.at);
    const code = consent.decision.approve ? sql`,
code AS (
    INSERT INTO core.oauth_codes (code_hash, subject, client_id, redirect_uri, redirect_class, resource, scope, code_challenge, created_at, expires_at, logout_order)
    SELECT ${consent.decision.codeHash}, d.subject, d.client_id, d.redirect_uri, d.redirect_class, d.resource, d.scope, d.code_challenge,
        ${at}::pg_catalog.timestamptz, ${at}::pg_catalog.timestamptz + ${sql.raw(`interval '${OAUTH_CODE_LIFETIME_SECONDS} seconds'`)}, d.logout_order
    FROM decided d
    RETURNING code_hash
)` : sql``;
    const [row] = await reduced(db.execute<{ redirectUri: string; redirectClass: string; minted: number }>(sql`WITH decided AS (
    UPDATE core.oauth_authorizations a SET decided_at = greatest(${at}::pg_catalog.timestamptz, a.signed_in_at)
    WHERE a.consent_token_hash = ${consent.consentTokenHash} AND a.consent_cookie_hash = ${consent.consentCookieHash} AND a.state_hash = ${consent.stateHash}
        AND a.signed_in_at IS NOT NULL AND a.decided_at IS NULL AND a.expires_at > ${at}::pg_catalog.timestamptz
    RETURNING a.subject, a.client_id, a.redirect_uri, a.redirect_class, a.resource, a.scope, a.code_challenge, a.logout_order
)${code}
SELECT d.redirect_uri AS "redirectUri", d.redirect_class AS "redirectClass",
    ${consent.decision.approve ? sql`(SELECT pg_catalog.count(*) FROM code)::pg_catalog.int4` : sql`0`} AS "minted"
FROM decided d`));
    if (row === undefined) return null;
    return { redirectUri: row.redirectUri, redirectClass: row.redirectClass as RedirectClass, codeMinted: row.minted > 0 };
}

/** A code as its row holds it, read by its digest whatever its consumed_at: what a redemption is held to before the provider is asked. */
export type PresentedCode = {
    readonly subject: string;
    readonly clientId: string;
    readonly redirectUri: string;
    readonly resource: string;
    readonly codeChallenge: string;
    readonly expiresAt: Date;
    readonly consumedAt: Date | null;
};

/** The code `codeHash` names, consumed or not, ended or not; null for none. One statement, the redemption's first: it gives the subject. */
export async function readPresentedCode(db: Executor, codeHash: BearerSecretHash): Promise<PresentedCode | null> {
    const [row] = await reduced(db.select({
        subject: oauthCodes.subject, clientId: oauthCodes.clientId, redirectUri: oauthCodes.redirectUri, resource: oauthCodes.resource,
        codeChallenge: oauthCodes.codeChallenge, expiresAt: oauthCodes.expiresAt, consumedAt: oauthCodes.consumedAt,
    }).from(oauthCodes).where(eq(oauthCodes.codeHash, codeHash)));
    return row ?? null;
}

/** A refresh token as its row and its family hold it, read by its digest whatever its consumed_at: what a renewal is held to first. */
export type PresentedRefresh = {
    readonly refreshFamilyId: string;
    readonly subject: string;
    readonly clientId: string;
    readonly resource: string;
    readonly scope: string;
    readonly consumedAt: Date | null;
    /** Whether its family is open at the instant read: not closed, within its life and its inactivity (edgeCredential.ts, familyOpen). */
    readonly familyOpen: boolean;
};

/** The refresh token `refreshHash` names, with its family, consumed or not; null for none. One statement, the renewal's first: it gives the subject. */
export async function readPresentedRefresh(db: Executor, refreshHash: BearerSecretHash, at: number): Promise<PresentedRefresh | null> {
    const [row] = await reduced(db.select({
        refreshFamilyId: oauthRefreshTokens.refreshFamilyId, subject: oauthRefreshFamilies.subject, clientId: oauthRefreshFamilies.clientId,
        resource: oauthRefreshFamilies.resource, scope: oauthRefreshFamilies.scope, consumedAt: oauthRefreshTokens.consumedAt,
        familyOpen: sql<boolean>`(${familyOpen(FAMILY, at)})`,
    }).from(oauthRefreshTokens)
        .innerJoin(oauthRefreshFamilies, eq(oauthRefreshFamilies.refreshFamilyId, oauthRefreshTokens.refreshFamilyId))
        .where(eq(oauthRefreshTokens.refreshTokenHash, refreshHash)));
    return row ?? null;
}

/** The family's columns under the alias `f` of the mint's statement. */
const F = { closedAt: sql.raw('f.closed_at'), expiresAt: sql.raw('f.expires_at'), renewedAt: sql.raw('f.renewed_at') };

/** The gbe_ the mint writes, from the family `source` returns: of the hosted MCP's audience, its 15 minutes and never past its family's life. */
function credentialPart(issue: HostCredentialIssue, subject: string, source: string): SQL {
    const at = iso(issue.at);
    return sql`credential AS (
    INSERT INTO core.authentication_sessions (token_hash, subject, created_at, expires_at, profile, session_use, audience, refresh_family_id)
    SELECT ${issue.tokenHash}, ${subject}, ${at}::pg_catalog.timestamptz,
        least(${at}::pg_catalog.timestamptz + ${sql.raw(`interval '${EDGE_CREDENTIAL_LIFETIME_SECONDS} seconds'`)}, s.expires_at), 'unbound', 'data', 'edge-mcp', s.refresh_family_id
    FROM ${sql.raw(source)} s
    RETURNING expires_at
)`;
}

type MintRow = { barred: boolean; ended: boolean; expiresAt: string | null; refreshFamilyId: string | null; scope: string | null; closed: number };

/**
 * The barrier of `subject` as a mint reads it inside its own statement: its row, or none. The one text of the authorization server's
 * mint, in both its forms, and of the exchange's mint (authenticationSessions.ts, `standing`).
 */
export const barrierOf = (subject: string): SQL => sql`SELECT 1 FROM core.authentication_barriers b WHERE b.subject = ${subject}`;

/**
 * The authorization server's mint, behind `subject`'s shared lock, one statement: the barrier read; a code consumed and its family made from it, unless
 * its flow began before a kill of the subject; or a refresh consumed and its family renewed, which compares no order, every kill closing every family;
 * the next refresh and the gbe_ from that alone. A refresh consumed already closes its open family instead.
 */
export async function hostCredentialStatement(tx: Executor, subject: string, issue: HostCredentialIssue): Promise<HostCredentialIssued> {
    const at = iso(issue.at);
    const presented = issue.presented;
    const statement = presented.kind === 'code' ? sql`WITH barred AS (${barrierOf(subject)}),
consumed AS (
    UPDATE core.oauth_codes c SET consumed_at = greatest(${at}::pg_catalog.timestamptz, c.created_at), refresh_family_id = ${presented.familyId}::pg_catalog.uuid
    WHERE c.code_hash = ${presented.codeHash} AND c.consumed_at IS NULL AND c.expires_at > ${at}::pg_catalog.timestamptz AND c.subject = ${subject}
        AND c.client_id = ${presented.clientId} AND c.redirect_uri = ${presented.redirectUri} AND c.resource = ${presented.resource}
        AND NOT EXISTS (SELECT 1 FROM barred) AND NOT ${begunBeforeKill(subject, sql.raw('c.logout_order'))}
    RETURNING c.subject, c.client_id, c.redirect_class, c.resource, c.scope
),
family AS (
    INSERT INTO core.oauth_refresh_families (refresh_family_id, subject, client_id, redirect_class, resource, scope, created_at, renewed_at, expires_at)
    SELECT ${presented.familyId}::pg_catalog.uuid, c.subject, c.client_id, c.redirect_class, c.resource, c.scope, ${at}::pg_catalog.timestamptz, ${at}::pg_catalog.timestamptz,
        ${at}::pg_catalog.timestamptz + ${sql.raw(`interval '${REFRESH_FAMILY_LIFETIME_SECONDS} seconds'`)}
    FROM consumed c
    RETURNING refresh_family_id, scope, expires_at
),
refresh AS (
    INSERT INTO core.oauth_refresh_tokens (refresh_token_hash, refresh_family_id, created_at)
    SELECT ${issue.refreshHash}, s.refresh_family_id, ${at}::pg_catalog.timestamptz FROM family s
    RETURNING refresh_token_hash
),
${credentialPart(issue, subject, 'family')}
SELECT EXISTS (SELECT 1 FROM barred) AS "barred",
    EXISTS (SELECT 1 FROM core.oauth_codes c WHERE c.code_hash = ${presented.codeHash} AND c.consumed_at IS NULL AND ${begunBeforeKill(subject, sql.raw('c.logout_order'))}) AS "ended",
    (SELECT expires_at FROM credential) AS "expiresAt",
    (SELECT refresh_family_id FROM family) AS "refreshFamilyId", (SELECT scope FROM family) AS "scope", 0 AS "closed"`
        : sql`WITH presented AS (
    SELECT t.refresh_family_id FROM core.oauth_refresh_tokens t JOIN core.oauth_refresh_families f ON f.refresh_family_id = t.refresh_family_id
    WHERE t.refresh_token_hash = ${presented.refreshHash} AND f.subject = ${subject} AND f.client_id = ${presented.clientId} AND ${familyOpen(F, issue.at)}
),
barred AS (${barrierOf(subject)}),
consumed AS (
    UPDATE core.oauth_refresh_tokens t SET consumed_at = greatest(${at}::pg_catalog.timestamptz, t.created_at)
    WHERE t.refresh_token_hash = ${presented.refreshHash} AND t.consumed_at IS NULL
        AND t.refresh_family_id IN (SELECT refresh_family_id FROM presented) AND NOT EXISTS (SELECT 1 FROM barred)
    RETURNING t.refresh_family_id
),
renewed AS (
    UPDATE core.oauth_refresh_families f SET renewed_at = greatest(${at}::pg_catalog.timestamptz, f.renewed_at)
    WHERE f.refresh_family_id IN (SELECT refresh_family_id FROM consumed) AND f.closed_at IS NULL
    RETURNING f.refresh_family_id, f.scope, f.expires_at
),
refresh AS (
    INSERT INTO core.oauth_refresh_tokens (refresh_token_hash, refresh_family_id, created_at)
    SELECT ${issue.refreshHash}, s.refresh_family_id, ${at}::pg_catalog.timestamptz FROM renewed s
    RETURNING refresh_token_hash
),
${credentialPart(issue, subject, 'renewed')},
closed AS (
    UPDATE core.oauth_refresh_families f SET closed_at = greatest(${at}::pg_catalog.timestamptz, f.created_at),
        closed_reason = CASE WHEN EXISTS (SELECT 1 FROM barred) THEN 'barred' ELSE 'reuse' END
    WHERE f.refresh_family_id IN (SELECT refresh_family_id FROM presented) AND f.closed_at IS NULL AND NOT EXISTS (SELECT 1 FROM consumed)
    RETURNING f.refresh_family_id
)
SELECT EXISTS (SELECT 1 FROM barred) AS "barred", false AS "ended", (SELECT expires_at FROM credential) AS "expiresAt",
    (SELECT refresh_family_id FROM renewed) AS "refreshFamilyId", (SELECT scope FROM renewed) AS "scope",
    (SELECT pg_catalog.count(*) FROM closed)::pg_catalog.int4 AS "closed"`;
    const [row] = await reduced(tx.execute<MintRow>(statement));
    if (row !== undefined && row.expiresAt !== null && row.refreshFamilyId !== null && row.scope !== null) {
        return { issued: true, refreshFamilyId: row.refreshFamilyId, expiresAt: new Date(row.expiresAt), scope: row.scope };
    }
    if (row?.barred === true) return { issued: false, reason: 'subject_barred' };
    if (row?.ended === true) return { issued: false, reason: 'begun_before_kill' };
    return { issued: false, reason: (row?.closed ?? 0) > 0 ? 'reused' : 'not_live' };
}

/**
 * A code presented again with its verifier (OAuth 2.1, 4.1.3): the family its redemption made closed, a reuse, by the family's id,
 * unless it is closed already. Whether it closed one. One statement, read after every redemption that waited on the code's row.
 */
export async function closeFamilyMadeBy(db: Executor, codeHash: BearerSecretHash, at: number): Promise<boolean> {
    return closeFamilyIn(db, sql`SELECT c.refresh_family_id FROM core.oauth_codes c WHERE c.code_hash = ${codeHash}`, at);
}

/** A refresh token presented again, consumed already: its family closed, a reuse, unless it is closed already. Whether it closed one. One statement. */
export async function closeFamilyOfRefresh(db: Executor, refreshHash: BearerSecretHash, at: number): Promise<boolean> {
    return closeFamilyIn(db, sql`SELECT t.refresh_family_id FROM core.oauth_refresh_tokens t WHERE t.refresh_token_hash = ${refreshHash} AND t.consumed_at IS NOT NULL`, at);
}

async function closeFamilyIn(db: Executor, family: SQL, at: number): Promise<boolean> {
    const rows = await reduced(db.update(oauthRefreshFamilies)
        .set({ closedAt: sql`greatest(${iso(at)}::pg_catalog.timestamptz, ${oauthRefreshFamilies.createdAt})`, closedReason: 'reuse' })
        .where(and(sql`${oauthRefreshFamilies.refreshFamilyId} IN (${family})`, isNull(oauthRefreshFamilies.closedAt)))
        .returning({ refreshFamilyId: oauthRefreshFamilies.refreshFamilyId }));
    return rows.length > 0;
}

/**
 * The grants of `subject` that the kill which raised `epoch` ended, deleted, and what the flows begun before it left since: its flows and its codes
 * not redeemed of an order below that epoch; its closed families, each with its tokens, its credentials and the code it was made from. One
 * statement, behind the subject's exclusive lock alone (authenticationSessions.ts, PostgresSubjectTransaction.endAccount).
 */
export async function deleteGrantsOfSubject(tx: Executor, subject: string, epoch: number): Promise<void> {
    const begunBefore = (order: string) => sql`NOT (${epochHolds(sql`${epoch}::pg_catalog.int8`, sql.raw(order))})`;
    await reduced(tx.execute(sql`WITH flows AS (DELETE FROM core.oauth_authorizations a WHERE a.subject = ${subject} AND ${begunBefore('a.logout_order')} RETURNING 1),
codes AS (DELETE FROM core.oauth_codes c WHERE c.subject = ${subject} AND c.consumed_at IS NULL AND ${begunBefore('c.logout_order')} RETURNING 1)
DELETE FROM core.oauth_refresh_families f WHERE f.subject = ${subject} AND f.closed_at IS NOT NULL`));
}

/**
 * Every family of `subject` closed at `at` for `reason`, and its grants in flight ended, behind its exclusive lock alone: its flows not decided; then, on a snapshot past the wait for a
 * decision that holds one, its codes not redeemed and its epoch raised, the tick reading the codes' count to come after their delete: no other kill waits on the clock for what this one waits
 * for. The epoch's row is written first where none is, its conflict naming no key, as an admission may write it at once and the index of it may be being rebuilt (packages/db,
 * conflictOfARebuild). A redeemed code stays, its replay closing its family. How many families; whether the attempt of `order` began before an earlier kill.
 */
export async function closeFamiliesOfSubject(tx: Executor, subject: string, at: number, reason: 'revoked' | 'barred' | 'compromise', order: number | null): Promise<FamiliesClosed> {
    const attempt = order === null ? sql`false` : sql`NOT (${epochHolds(epochOf(subject), order)})`;
    const [row] = await reduced(tx.execute<{ closed: number; begunBeforeKill: boolean }>(sql`WITH flows AS (
    DELETE FROM core.oauth_authorizations a WHERE a.subject = ${subject} AND a.decided_at IS NULL RETURNING 1
),
closed AS (
    UPDATE core.oauth_refresh_families f SET closed_at = greatest(${iso(at)}::pg_catalog.timestamptz, f.created_at), closed_reason = ${reason}
    WHERE f.subject = ${subject} AND f.closed_at IS NULL
    RETURNING 1
),
epoch_row AS (INSERT INTO core.logout_epochs (subject, epoch) VALUES (${subject}, 0) ON CONFLICT DO NOTHING)
SELECT (SELECT pg_catalog.count(*) FROM closed)::pg_catalog.int4 AS "closed", ${attempt} AS "begunBeforeKill"`));
    const [raised] = await reduced(tx.execute<{ epoch: string | number }>(sql`WITH codes AS (
    DELETE FROM core.oauth_codes c WHERE c.subject = ${subject} AND c.consumed_at IS NULL RETURNING 1
),
ticked AS (
    INSERT INTO core.logout_clock AS k (clock_id, value)
    SELECT true, 1 WHERE (SELECT pg_catalog.count(*) FROM codes) >= 0
    ON CONFLICT (clock_id) DO UPDATE SET value = k.value + 1
    RETURNING k.value
),
raised AS (
    UPDATE core.logout_epochs e SET epoch = greatest(e.epoch, t.value) FROM ticked t WHERE e.subject = ${subject}
    RETURNING e.epoch
)
SELECT r.epoch FROM raised r`));
    return { families: row?.closed ?? 0, begunBeforeKill: row?.begunBeforeKill === true, epoch: clockValue(raised?.epoch) };
}
