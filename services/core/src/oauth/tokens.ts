// The token endpoint's two grants (OAuth 2.1, 4.1.3 and 4.3): an MCP host's credential minted as the authentication exchange mints a
// session (services/core/src/session/ports.ts, THE AUTHORIZATION SERVER'S MINT). In this order, for a code and for a refresh alike:
//   1. the row read by its digest, WHATEVER ITS consumed_at, which gives the subject the provider is asked about and the lock is taken
//      for, held in memory to what the request names, nothing consumed for one that does not match; a row read consumed already is a
//      reuse, which closes the family it made or its own (OAuth 2.1, 4.1.3 and 4.3.1) and mints nothing;
//   2. the provider asked the user's state by subject, before any transaction and at every mint, never at a request: a user disabled
//      or deleted there renews nothing;
//   3. BEGIN, the subject's shared lock, one statement after the wait (repositories/authorizationServer.ts), COMMIT; a redemption that
//      meets another of the same code there finds it consumed, and the family the other made is closed in a statement of its own.
// THE CREDENTIALS: a gbe_ of the hosted MCP's audience, 15 minutes and never past its family's life; a refresh, rotated at every use.

import { createHash, randomUUID } from 'node:crypto';
import { UserStateUnavailable, type UserStateReader } from '../../../../packages/auth-server/src/index.ts';
import type { Executor } from '../../../../packages/db/src/index.ts';
import { bearerSecretHash, mintBearerSecret } from '../bearer/bearerSecret.ts';
import { EDGE_CREDENTIAL_PREFIX } from '../http/requestHeaders.ts';
import { closeFamilyMadeBy, closeFamilyOfRefresh, readPresentedCode, readPresentedRefresh } from '../repositories/authorizationServer.ts';
import type { HostCredentialIssue, HostCredentialIssued, SessionStore } from '../session/ports.ts';
import { sameResource } from './redirects.ts';
import type { AuthorizationRefusal, OAuthErrorCode } from './refusals.ts';

/** A refresh token's prefix, as a session's is gbs_ and an edge credential's gbe_: what a scanner of leaked secrets finds it by. */
export const REFRESH_TOKEN_PREFIX = 'gbr_';

/** The one scope the authorization server grants. */
export const SCOPE = 'genesysbrain';

/** A PKCE verifier as OAuth 2.1 has one: 43 to 128 unreserved characters. */
const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;

/** What a mint past its request's deadline throws inside its transaction, which rolls it back: the mint's alone, never a failure's. */
class Abandoned extends Error {}

/** The S256 challenge of a verifier: its SHA-256, in base64url. */
export const s256 = (verifier: string): string => createHash('sha256').update(verifier, 'ascii').digest('base64url');

/** The token response (OAuth 2.1, 3.2.3): an MCP host's gbe_ and its next refresh. */
export type IssuedTokens = { readonly access_token: string; readonly token_type: 'Bearer'; readonly expires_in: number; readonly refresh_token: string; readonly scope: string };

/** What a grant came to: the tokens, or OAuth's refusal with its status and the line's reason; or the provider unavailable, a 503. */
export type Granted =
    | { readonly ok: true; readonly tokens: IssuedTokens; readonly refreshFamilyId: string }
    | { readonly ok: false; readonly status: 400; readonly error: OAuthErrorCode; readonly refusal: AuthorizationRefusal }
    | { readonly ok: false; readonly status: 503; readonly refusal: AuthorizationRefusal };

export type TokenEndpointOptions = {
    /** A request's executor, bound to its signal: the reads and the closures of a reuse. */
    readonly forRequest: (signal: AbortSignal) => Executor;
    /** The store whose subject's transaction mints behind the shared lock. */
    readonly store: Pick<SessionStore, 'forSubject'>;
    readonly userState: UserStateReader;
    /** The hosted MCP's URI, as the authorization server is configured with it. */
    readonly resource: string;
    /** Epoch milliseconds. */
    readonly now: () => number;
};

const refused = (error: OAuthErrorCode, refusal: AuthorizationRefusal): Granted => ({ ok: false, status: 400, error, refusal });

export type TokenEndpoint = {
    /** The grant a token request's form names, as OAuth 2.1 asks of each; any field it does not read ignored. */
    grant(form: Readonly<Record<string, string>>, signal: AbortSignal): Promise<Granted>;
};

export function createTokenEndpoint(options: TokenEndpointOptions): TokenEndpoint {
    const { forRequest, store, userState, resource, now } = options;

    /** The provider's state of `subject` now: null when it may mint, else what the grant answers. */
    async function stateRefusal(subject: string, signal: AbortSignal): Promise<Granted | null> {
        try {
            const state = await userState.stateOf(subject, { signal });
            return state === 'active' ? null : refused('invalid_grant', state === 'disabled' ? 'subject_disabled' : 'subject_unknown');
        } catch (error) {
            if (error instanceof UserStateUnavailable) return { ok: false, status: 503, refusal: 'state_unavailable' };
            throw error;
        }
    }

    /** What the mint wrote, and the secrets it minted, shown once. */
    type Minted = { readonly issued: HostCredentialIssued; readonly tokens: Omit<IssuedTokens, 'expires_in' | 'scope'> };

    /**
     * The mint behind `subject`'s shared lock, null for a request abandoned past its deadline, its 503 sent: the signal read after the
     * lock, so that it sends no statement, and after the statement, rolled back, so that a request answered "retry" consumes nothing. A
     * deadline passing in the COMMIT's own round trip answers 503 while the mint lands: the host's retry is a reuse, closing its family.
     */
    async function minted(subject: string, presented: HostCredentialIssue['presented'], at: number, signal: AbortSignal): Promise<Minted | null> {
        if (signal.aborted) return null;
        const accessToken = `${EDGE_CREDENTIAL_PREFIX}${mintBearerSecret()}`;
        const refreshToken = `${REFRESH_TOKEN_PREFIX}${mintBearerSecret()}`;
        let issued: HostCredentialIssued | null;
        try {
            issued = await store.forSubject(subject, 'mint', async (tx) => {
                if (signal.aborted) return null;
                const written = await tx.issueHostCredential({ presented, tokenHash: bearerSecretHash(accessToken), refreshHash: bearerSecretHash(refreshToken), at });
                if (signal.aborted) throw new Abandoned('the request was abandoned');
                return written;
            });
        } catch (error) {
            if (error instanceof Abandoned) return null;
            throw error;
        }
        return issued === null ? null : { issued, tokens: { access_token: accessToken, token_type: 'Bearer', refresh_token: refreshToken } };
    }

    /** What an abandoned request's grant answers: the boundary has answered it already, and this is the line's alone. */
    const abandoned: Granted = { ok: false, status: 503, refusal: 'grant_abandoned' };

    const delivered = (result: Minted, at: number): Granted | null => {
        if (!result.issued.issued) return null;
        const expiresIn = Math.max(1, Math.floor((result.issued.expiresAt.getTime() - at) / 1000));
        return { ok: true, refreshFamilyId: result.issued.refreshFamilyId, tokens: { ...result.tokens, expires_in: expiresIn, scope: result.issued.scope } };
    };

    async function redeem(form: Readonly<Record<string, string>>, signal: AbortSignal, at: number): Promise<Granted> {
        const { code, code_verifier: verifier, client_id: clientId, redirect_uri: redirectUri } = form;
        if (code === undefined || verifier === undefined || clientId === undefined || redirectUri === undefined || form.resource === undefined) return refused('invalid_request', 'invalid_request');
        if (!VERIFIER.test(verifier)) return refused('invalid_request', 'pkce_malformed');
        if (!sameResource(form.resource, resource)) return refused('invalid_target', 'invalid_target');
        const codeHash = bearerSecretHash(code);
        const db = forRequest(signal);
        const presented = await readPresentedCode(db, codeHash);
        if (presented === null) return refused('invalid_grant', 'code_unknown');
        // Bad parameters consume nothing and close nothing: a replay is the code presented again whole, its verifier with it
        // (OAuth 2.1, 7.5.1: never a family closed for a request a client could not have made).
        if (presented.clientId !== clientId || presented.redirectUri !== redirectUri) return refused('invalid_grant', 'code_not_bound');
        if (s256(verifier) !== presented.codeChallenge) return refused('invalid_grant', 'pkce_mismatch');
        if (presented.consumedAt !== null) {
            await closeFamilyMadeBy(db, codeHash, at);
            return refused('invalid_grant', 'code_reused');
        }
        if (presented.expiresAt.getTime() <= at) return refused('invalid_grant', 'code_expired');
        const state = await stateRefusal(presented.subject, signal);
        if (state !== null) return state;
        const result = await minted(presented.subject, { kind: 'code', codeHash, clientId, redirectUri, resource: presented.resource, familyId: randomUUID() }, at, signal);
        if (result === null) return abandoned;
        const granted = delivered(result, at);
        if (granted !== null) return granted;
        if (result.issued.issued) throw new TypeError('unreachable');
        if (result.issued.reason === 'subject_barred') return refused('invalid_grant', 'subject_barred');
        // Its flow began before a kill of its subject, whose commit the flow's order never saw: a sign-in the provider admitted before
        // that kill, which grants nothing after it; the person starts again from the client.
        if (result.issued.reason === 'begun_before_kill') return refused('invalid_grant', 'begun_before_kill');
        // Consumed by a redemption it met: a replay with its verifier, whose family is closed, read past both. Or ended after this one's
        // first read -- while the provider was asked or the subject's lock awaited -- by a killer that deleted it (repositories/
        // authorizationServer.ts, closeFamiliesOfSubject): its row gone.
        if (await closeFamilyMadeBy(forRequest(signal), codeHash, at)) return refused('invalid_grant', 'code_reused');
        return refused('invalid_grant', await readPresentedCode(forRequest(signal), codeHash) === null ? 'code_ended' : 'code_reused');
    }

    async function renew(form: Readonly<Record<string, string>>, signal: AbortSignal, at: number): Promise<Granted> {
        const { refresh_token: refreshToken, client_id: clientId } = form;
        if (refreshToken === undefined || clientId === undefined) return refused('invalid_request', 'invalid_request');
        if (form.resource !== undefined && !sameResource(form.resource, resource)) return refused('invalid_target', 'invalid_target');
        if (form.scope !== undefined && form.scope !== SCOPE) return refused('invalid_scope', 'invalid_scope');
        const refreshHash = bearerSecretHash(refreshToken);
        const db = forRequest(signal);
        const presented = await readPresentedRefresh(db, refreshHash, at);
        if (presented === null) return refused('invalid_grant', 'refresh_unknown');
        // A refresh is bound to its client (OAuth 2.1, 4.3.1): another client's presentation consumes and closes nothing.
        if (presented.clientId !== clientId) return refused('invalid_grant', 'refresh_other_client');
        if (form.resource !== undefined && !sameResource(form.resource, presented.resource)) return refused('invalid_target', 'invalid_target');
        if (presented.consumedAt !== null) {
            await closeFamilyOfRefresh(db, refreshHash, at);
            return refused('invalid_grant', 'refresh_reused');
        }
        if (!presented.familyOpen) return refused('invalid_grant', 'family_closed');
        const state = await stateRefusal(presented.subject, signal);
        if (state !== null) return state;
        const result = await minted(presented.subject, { kind: 'refresh', refreshHash, clientId }, at, signal);
        if (result === null) return abandoned;
        const granted = delivered(result, at);
        if (granted !== null) return granted;
        if (result.issued.issued) throw new TypeError('unreachable');
        return refused('invalid_grant', result.issued.reason === 'subject_barred' ? 'subject_barred' : result.issued.reason === 'reused' ? 'refresh_reused' : 'family_closed');
    }

    return Object.freeze({
        async grant(form: Readonly<Record<string, string>>, signal: AbortSignal): Promise<Granted> {
            // One instant for the request, read before the provider is asked, as the exchange reads its own.
            const at = now();
            if (form.grant_type === undefined) return refused('invalid_request', 'grant_type_missing');
            if (form.grant_type === 'authorization_code') return redeem(form, signal, at);
            if (form.grant_type === 'refresh_token') return renew(form, signal, at);
            return refused('unsupported_grant_type', 'unsupported_grant_type');
        },
    });
}
