// The authorization server's statements on Postgres (authorizationServer.ts), each step held beside the one that passes: a flow's
// steps each once and in their order, its return taken once for the life of the request that took it; the mint behind the subject's
// lock, a code or a refresh consumed once and what follows it
// written from it alone, its gbe_ admitted through the one predicate (edgeCredential.ts) and refused there once its family is
// closed; a refresh presented again closing its family, alone and in a race two renewals run; the barrier read; the killers'
// closure behind the exclusive lock alone; and what a family was authorized with, which no statement changes.
//
// Needs a server, as the other suites here (testing/scratchDatabase.ts).

import { after, before, beforeEach, test, type TestContext } from 'node:test';
import { heldWaiters } from './testing/waits.ts';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { connectDatabase } from '../../../../packages/db/src/index.ts';
import { bearerSecretHash, mintBearerSecret, type BearerSecretHash } from '../bearer/bearerSecret.ts';
import { DEADLINE_GRACE_MS, LONGEST_DEADLINE_MS, REQUEST_LIFE_MS } from '../http/server.ts';
import {
    EDGE_CREDENTIAL_LIFETIME_SECONDS, OAUTH_AUTHORIZATION_LIFETIME_SECONDS, OAUTH_CODE_LIFETIME_SECONDS, REFRESH_FAMILY_INACTIVITY_SECONDS, REFRESH_FAMILY_LIFETIME_SECONDS,
} from '../schema/index.ts';
import type { HostCredentialIssue, HostCredentialIssued, SubjectTransaction } from '../session/ports.ts';
import { createSubjectSessions } from '../session/subjectSessions.ts';
import { INGEST_JOB_LEASE_MARGIN_MS } from '../worker/ingestWorker.ts';
import { KillerWithoutExclusiveLock, PostgresSessionStore } from './authenticationSessions.ts';
import {
    closeFamilyMadeBy, closeFamilyOfRefresh, decideAuthorization, insertAuthorization, readPresentedCode, readPresentedRefresh, recordSignIn, takeProviderReturn,
    type ClientRequest,
} from './authorizationServer.ts';
import { liveEdgeCredential } from './edgeCredential.ts';
import { sweepSignIns } from './signInSweep.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase(); });
after(async () => { await s?.drop(); });
beforeEach(async () => {
    await s.sql`DELETE FROM core.authentication_sessions; DELETE FROM core.oauth_refresh_families; DELETE FROM core.oauth_codes;
        DELETE FROM core.oauth_authorizations; DELETE FROM core.authentication_barriers`.simple();
});

const T0 = Date.UTC(2026, 9, 19, 12, 0, 0);
const SUBJECT = 'host-subject-TEST';
const OTHER = 'host-other-TEST';
const secret = (prefix: string) => `${prefix}${mintBearerSecret()}`;
const digest = (prefix: string): BearerSecretHash => bearerSecretHash(secret(prefix));

/** The client of a suite's flow: a TEST host's document, its HTTPS redirect on its own host. */
const CLIENT: ClientRequest = {
    clientId: 'https://mcp-host.suite.example/client.json', clientName: 'TEST host', redirectUri: 'https://mcp-host.suite.example/callback',
    redirectClass: 'https', resource: 'https://edge.suite.example/mcp', scope: 'genesysbrain', codeChallenge: 'a'.repeat(43),
};

/** A flow written, returned, signed in for `subject` and decided by its approval: the code's digest, and the instant it was minted at. */
async function approvedCode(subject = SUBJECT, client: ClientRequest = CLIENT, at = T0): Promise<{ readonly codeHash: BearerSecretHash; readonly at: number }> {
    const stateHash = digest('state-');
    await insertAuthorization(s.db, { ...client, stateHash, providerCodeVerifier: 'v'.repeat(43), providerNonce: 'n'.repeat(43), at });
    const flow = await takeProviderReturn(s.db, stateHash, at + 1_000, REQUEST_LIFE_MS);
    assert.ok(flow !== null);
    const token = digest('consent-');
    const cookie = digest('cookie-');
    assert.equal(await recordSignIn(s.db, { authorizationId: flow.authorizationId, subject, consentTokenHash: token, consentCookieHash: cookie, at: at + 2_000 }), true);
    const codeHash = digest('code-');
    const decided = await decideAuthorization(s.db, { consentTokenHash: token, consentCookieHash: cookie, stateHash, at: at + 3_000, decision: { approve: true, codeHash } });
    assert.equal(decided?.codeMinted, true);
    return { codeHash, at: at + 3_000 };
}

/** What a redemption of `codeHash` presents, with the digests of what it mints. */
function redeeming(codeHash: BearerSecretHash, at: number, client: ClientRequest = CLIENT): HostCredentialIssue & { readonly token: string; readonly refresh: string } {
    const token = secret('gbe_');
    const refresh = secret('gbr_');
    return {
        presented: { kind: 'code', codeHash, clientId: client.clientId, redirectUri: client.redirectUri, resource: client.resource, familyId: randomUUID() },
        tokenHash: bearerSecretHash(token), refreshHash: bearerSecretHash(refresh), at, token, refresh,
    };
}

/** What a renewal with `refresh` presents. */
function renewing(refresh: string, at: number, clientId = CLIENT.clientId): HostCredentialIssue & { readonly token: string; readonly refresh: string } {
    const token = secret('gbe_');
    const next = secret('gbr_');
    return { presented: { kind: 'refresh', refreshHash: bearerSecretHash(refresh), clientId }, tokenHash: bearerSecretHash(token), refreshHash: bearerSecretHash(next), at, token, refresh: next };
}

/** The mint, as the authorization server runs it: behind the subject's shared lock, through the product's store. */
function mint(issue: HostCredentialIssue, subject = SUBJECT, store = new PostgresSessionStore(s.db)): Promise<HostCredentialIssued> {
    return store.forSubject(subject, 'mint', (tx) => tx.issueHostCredential(issue));
}

const admitted = async (token: string, at: number) => (await liveEdgeCredential(s.db, { tokenHash: bearerSecretHash(token), at, audience: 'edge-mcp' }))[0] ?? null;

/** The families of `subject`, what they were authorized with and their state. */
async function families(subject = SUBJECT) {
    return s.sql<Array<{ id: string; subject: string; client_id: string; redirect_class: string; resource: string; scope: string; renewed_at: Date; closed_reason: string | null }>>`
        SELECT refresh_family_id::text AS id, subject, client_id, redirect_class, resource, scope, renewed_at, closed_reason
        FROM core.oauth_refresh_families WHERE subject = ${subject} ORDER BY created_at, refresh_family_id`;
}

test("a flow's steps each once and in their order: the return takes its state once and never past the flow's life, the sign-in once, the decision once and only with the page's token and cookie together, of the flow its state's cookie names", async () => {
    const stateHash = digest('state-');
    await insertAuthorization(s.db, { ...CLIENT, stateHash, providerCodeVerifier: 'v'.repeat(43), providerNonce: 'n'.repeat(43), at: T0 });
    assert.equal(await takeProviderReturn(s.db, digest('state-'), T0 + 1_000, REQUEST_LIFE_MS), null, 'a state of no flow');
    const flow = await takeProviderReturn(s.db, stateHash, T0 + 1_000, REQUEST_LIFE_MS);
    assert.deepEqual(flow && { ...flow, authorizationId: typeof flow.authorizationId }, { ...CLIENT, authorizationId: 'string', providerCodeVerifier: 'v'.repeat(43), providerNonce: 'n'.repeat(43) },
        'the control: the return takes the flow, and hands back what it holds');
    assert.equal(await takeProviderReturn(s.db, stateHash, T0 + 1_500, REQUEST_LIFE_MS), null, 'the state used once');
    const token = digest('consent-');
    const cookie = digest('cookie-');
    const signIn = { authorizationId: (flow as { authorizationId: string }).authorizationId, subject: SUBJECT, consentTokenHash: token, consentCookieHash: cookie, at: T0 + 2_000 };
    assert.equal(await recordSignIn(s.db, signIn), true);
    assert.equal(await recordSignIn(s.db, { ...signIn, subject: OTHER, consentTokenHash: digest('consent-') }), false, 'signed in once: another subject is not written over it');
    const codeHash = digest('code-');
    const at = T0 + 3_000;
    assert.equal(await decideAuthorization(s.db, { consentTokenHash: token, consentCookieHash: digest('cookie-'), stateHash, at, decision: { approve: true, codeHash } }), null,
        'the page\'s token with another cookie: no decision, no code');
    assert.equal(await decideAuthorization(s.db, { consentTokenHash: digest('consent-'), consentCookieHash: cookie, stateHash, at, decision: { approve: true, codeHash } }), null,
        'the cookie with another token: none either');
    assert.equal(await decideAuthorization(s.db, { consentTokenHash: token, consentCookieHash: cookie, stateHash: digest('state-'), at, decision: { approve: true, codeHash } }), null,
        'the page\'s token and cookie with the state\'s cookie of another flow: none either');
    assert.equal((await s.sql`SELECT 1 FROM core.oauth_codes`).length, 0);
    assert.deepEqual(await decideAuthorization(s.db, { consentTokenHash: token, consentCookieHash: cookie, stateHash, at, decision: { approve: true, codeHash } }),
        { redirectUri: CLIENT.redirectUri, redirectClass: 'https', codeMinted: true }, 'the control: the three, and the code minted');
    assert.equal(await decideAuthorization(s.db, { consentTokenHash: token, consentCookieHash: cookie, stateHash, at, decision: { approve: true, codeHash: digest('code-') } }), null, 'decided once');
    const code = await readPresentedCode(s.db, codeHash);
    assert.deepEqual(code && { ...code }, {
        subject: SUBJECT, clientId: CLIENT.clientId, redirectUri: CLIENT.redirectUri, resource: CLIENT.resource, codeChallenge: CLIENT.codeChallenge,
        expiresAt: new Date(at + OAUTH_CODE_LIFETIME_SECONDS * 1000), consumedAt: null,
    }, 'the code bound to what the flow is bound to, a minute long');
    // A denial ends its flow and mints nothing; a flow past its life takes no step.
    const denied = await approvedFlowSignedIn();
    assert.deepEqual(await decideAuthorization(s.db, { ...denied, at: T0 + 3_000, decision: { approve: false } }), { redirectUri: CLIENT.redirectUri, redirectClass: 'https', codeMinted: false });
    assert.equal((await s.sql`SELECT 1 FROM core.oauth_codes`).length, 1);
    const late = digest('state-');
    await insertAuthorization(s.db, { ...CLIENT, stateHash: late, providerCodeVerifier: 'v'.repeat(43), providerNonce: 'n'.repeat(43), at: T0 });
    assert.equal(await takeProviderReturn(s.db, late, T0 + OAUTH_AUTHORIZATION_LIFETIME_SECONDS * 1000, REQUEST_LIFE_MS), null, 'past its life, the flow takes no return');
});

test("a flow's return is the request's that took it, for that request's whole life: a second return to its last instant finds nothing; past it, the flow not signed in is taken again and stamped then; signed in, never", async () => {
    const stateHash = digest('state-');
    await insertAuthorization(s.db, { ...CLIENT, stateHash, providerCodeVerifier: 'v'.repeat(43), providerNonce: 'n'.repeat(43), at: T0 });
    const taken = T0 + 1_000;
    assert.ok(await takeProviderReturn(s.db, stateHash, taken, REQUEST_LIFE_MS) !== null, 'the control: the first return takes the flow');
    assert.equal(await takeProviderReturn(s.db, stateHash, taken + REQUEST_LIFE_MS, REQUEST_LIFE_MS), null, 'to the last instant of the life of the request that took it');
    const again = await takeProviderReturn(s.db, stateHash, taken + REQUEST_LIFE_MS + 1, REQUEST_LIFE_MS);
    assert.ok(again !== null, 'past it, taken again');
    const [row] = await s.sql<Array<{ returned_at: Date }>>`SELECT returned_at FROM core.oauth_authorizations WHERE state_hash = ${stateHash}`;
    assert.equal(row?.returned_at.getTime(), taken + REQUEST_LIFE_MS + 1, 'stamped with the instant of the take that holds it');
    assert.equal(await recordSignIn(s.db, { authorizationId: again.authorizationId, subject: SUBJECT, consentTokenHash: digest('consent-'), consentCookieHash: digest('cookie-'), at: taken + REQUEST_LIFE_MS + 2 }), true);
    assert.equal(await takeProviderReturn(s.db, stateHash, taken + 3 * REQUEST_LIFE_MS, REQUEST_LIFE_MS), null, 'signed in, never taken again');
});

/** A flow signed in, undecided: its page's token's and cookie's digests. */
async function approvedFlowSignedIn(): Promise<{ readonly consentTokenHash: BearerSecretHash; readonly consentCookieHash: BearerSecretHash; readonly stateHash: BearerSecretHash }> {
    const stateHash = digest('state-');
    await insertAuthorization(s.db, { ...CLIENT, stateHash, providerCodeVerifier: 'v'.repeat(43), providerNonce: 'n'.repeat(43), at: T0 });
    const flow = await takeProviderReturn(s.db, stateHash, T0 + 1_000, REQUEST_LIFE_MS);
    const consentTokenHash = digest('consent-');
    const consentCookieHash = digest('cookie-');
    await recordSignIn(s.db, { authorizationId: (flow as { authorizationId: string }).authorizationId, subject: SUBJECT, consentTokenHash, consentCookieHash, at: T0 + 2_000 });
    return { consentTokenHash, consentCookieHash, stateHash };
}

test('a code is consumed once: its family made from it, a refresh and a gbe_ of the hosted MCP\'s audience written from it, admitted through the predicate; presented again, nothing; its replay closes that family, and the gbe_ holds nowhere', async () => {
    const { codeHash, at } = await approvedCode();
    const first = redeeming(codeHash, at + 1_000);
    const issued = await mint(first);
    assert.ok(issued.issued, JSON.stringify(issued));
    assert.deepEqual([issued.scope, issued.expiresAt.getTime()], ['genesysbrain', at + 1_000 + EDGE_CREDENTIAL_LIFETIME_SECONDS * 1000]);
    const [family] = await families();
    assert.deepEqual(family && { ...family, id: undefined, renewed_at: undefined }, {
        id: undefined, subject: SUBJECT, client_id: CLIENT.clientId, redirect_class: 'https', resource: CLIENT.resource, scope: 'genesysbrain', renewed_at: undefined, closed_reason: null,
    }, 'the family copies what the code was bound to');
    const credential = await admitted(first.token, at + 2_000);
    assert.deepEqual(credential && { subject: credential.subject, refreshFamilyId: credential.refreshFamilyId, clientId: credential.clientId, redirectClass: credential.redirectClass, resource: credential.resource }, {
        subject: SUBJECT, refreshFamilyId: issued.refreshFamilyId, clientId: CLIENT.clientId, redirectClass: 'https', resource: CLIENT.resource,
    }, 'the control: the gbe_ admitted through its family');
    const refreshRead = await readPresentedRefresh(s.db, bearerSecretHash(first.refresh), at + 2_000);
    assert.deepEqual(refreshRead && { ...refreshRead }, { refreshFamilyId: issued.refreshFamilyId, subject: SUBJECT, clientId: CLIENT.clientId, resource: CLIENT.resource, scope: 'genesysbrain', consumedAt: null, familyOpen: true });
    const again = redeeming(codeHash, at + 2_000);
    assert.deepEqual(await mint(again), { issued: false, reason: 'not_live' }, 'consumed once');
    assert.equal(await admitted(again.token, at + 3_000), null);
    assert.equal((await families()).length, 1, 'no second family');
    assert.equal((await readPresentedCode(s.db, codeHash))?.consumedAt?.getTime(), at + 1_000);
    // The code presented again with its verifier: the family it made closed, a reuse, and every credential of it with it.
    assert.equal(await closeFamilyMadeBy(s.db, codeHash, at + 4_000), true);
    assert.equal(await closeFamilyMadeBy(s.db, codeHash, at + 5_000), false, 'closed once');
    assert.equal((await families())[0]?.closed_reason, 'reuse');
    assert.equal(await admitted(first.token, at + 4_500), null, "the winner's gbe_ refused once its family is closed");
});

test('a code is redeemed only as it was bound: another client, another redirect, another resource, another subject, past its minute: nothing consumed; the control, as bound, mints', async () => {
    const { codeHash, at } = await approvedCode();
    for (const [name, issue, subject] of [
        ['another client', redeeming(codeHash, at + 1_000, { ...CLIENT, clientId: 'https://other-host.suite.example/client.json' }), SUBJECT],
        ['another redirect', redeeming(codeHash, at + 1_000, { ...CLIENT, redirectUri: 'https://mcp-host.suite.example/other' }), SUBJECT],
        ['another resource', redeeming(codeHash, at + 1_000, { ...CLIENT, resource: 'https://edge.suite.example/other' }), SUBJECT],
        ['another subject', redeeming(codeHash, at + 1_000), OTHER],
        ['past its minute', redeeming(codeHash, at + OAUTH_CODE_LIFETIME_SECONDS * 1000), SUBJECT],
    ] as const) {
        assert.deepEqual(await mint(issue, subject), { issued: false, reason: 'not_live' }, name);
    }
    assert.equal((await readPresentedCode(s.db, codeHash))?.consumedAt, null, 'nothing consumed');
    assert.ok((await mint(redeeming(codeHash, at + 1_000))).issued, 'the control');
});

test('a refresh is consumed once: its heir and the next gbe_ written from it, the family renewed and nothing it was authorized with changed; presented again, it closes the family, whose every credential then holds nowhere', async () => {
    const { codeHash, at } = await approvedCode();
    const minted = redeeming(codeHash, at + 1_000);
    assert.ok((await mint(minted)).issued);
    const before = (await families())[0];
    const renewal = renewing(minted.refresh, at + 600_000);
    const renewed = await mint(renewal);
    assert.ok(renewed.issued, JSON.stringify(renewed));
    const afterRenewal = (await families())[0];
    assert.deepEqual({ ...afterRenewal, renewed_at: undefined }, { ...before, renewed_at: undefined }, 'what the family was authorized with is unchanged');
    assert.equal(afterRenewal?.renewed_at.getTime(), at + 600_000, 'the inactivity counted from the renewal');
    assert.ok(await admitted(renewal.token, at + 601_000), 'the control: the heir\'s gbe_');
    assert.ok(await admitted(minted.token, at + 601_000), 'the first gbe_ lives its 15 minutes');
    // The consumed refresh presented again: its family closed in the statement, a reuse; nothing minted.
    const reuse = renewing(minted.refresh, at + 700_000);
    assert.deepEqual(await mint(reuse), { issued: false, reason: 'reused' });
    assert.equal((await families())[0]?.closed_reason, 'reuse');
    for (const token of [minted.token, renewal.token, reuse.token]) assert.equal(await admitted(token, at + 701_000), null, 'every credential of the family');
    assert.deepEqual(await mint(renewing(renewal.refresh, at + 702_000)), { issued: false, reason: 'not_live' }, "the heir's refresh renews nothing either");
    const read = await readPresentedRefresh(s.db, bearerSecretHash(renewal.refresh), at + 702_000);
    assert.equal(read?.familyOpen, false);
});

test('a refresh presented again closes its family whatever reads it first: the statement alone, or the closure of a reuse after the read, and once', async () => {
    const { codeHash, at } = await approvedCode();
    const minted = redeeming(codeHash, at + 1_000);
    assert.ok((await mint(minted)).issued);
    assert.ok((await mint(renewing(minted.refresh, at + 2_000))).issued);
    assert.equal(await closeFamilyOfRefresh(s.db, bearerSecretHash(minted.refresh), at + 3_000), true);
    assert.equal(await closeFamilyOfRefresh(s.db, bearerSecretHash(minted.refresh), at + 4_000), false, 'closed once');
    assert.equal((await families())[0]?.closed_reason, 'reuse');
    // A refresh never consumed closes nothing: the closure reads a consumed token alone.
    const other = await approvedCode();
    const live = redeeming(other.codeHash, other.at + 1_000);
    assert.ok((await mint(live)).issued);
    assert.equal(await closeFamilyOfRefresh(s.db, bearerSecretHash(live.refresh), other.at + 2_000), false);
});

// @lesson -- red with a code redeemed, or a refresh token, swept at an end of its own (signInSweep.ts, codes, consumed_at; tokens, their family's end): a replay of either
// within its family's life found no row, and the family it must close went on renewing.
test('the sweep leaves what a replay is seen by while its family lives: a code redeemed and a refresh consumed a week before, each presented again at the family\'s last instant, close it; past that request the family goes, with both', async () => {
    const readers = { requestMs: REQUEST_LIFE_MS, longestMs: LONGEST_DEADLINE_MS + DEADLINE_GRACE_MS, clocksMs: INGEST_JOB_LEASE_MARGIN_MS };
    const swept = async (at: number) => { while (await sweepSignIns(s.db, at, readers, 100) > 0); };
    const day = REFRESH_FAMILY_INACTIVITY_SECONDS * 1_000 - 60_000;
    const grants = [];
    for (const subject of [SUBJECT, OTHER]) {
        const { codeHash, at } = await approvedCode(subject);
        const minted = redeeming(codeHash, at + 1_000);
        assert.ok((await mint(minted, subject)).issued);
        // Renewed within its inactivity to its last day, by the worker's clock and every sweep of it.
        let refresh = minted.refresh;
        const ends = at + 1_000 + REFRESH_FAMILY_LIFETIME_SECONDS * 1_000;
        for (let renewed = at + 1_000 + day; renewed < ends; renewed += day) {
            await swept(renewed + readers.clocksMs);
            const renewal = renewing(refresh, renewed);
            assert.ok((await mint(renewal, subject)).issued, 'the control: the family lives');
            refresh = renewal.refresh;
        }
        grants.push({ codeHash, first: bearerSecretHash(minted.refresh), ends });
    }
    const [replayedCode, replayedRefresh] = [grants[0]!, grants[1]!];
    // The sweep at the last instant of a request that presented either at the family's, by a clock as far ahead as two may be.
    const last = replayedCode.ends - 1;
    await swept(last + readers.requestMs + readers.clocksMs);
    assert.ok((await readPresentedCode(s.db, replayedCode.codeHash))?.consumedAt, 'the code read redeemed');
    assert.ok((await readPresentedRefresh(s.db, replayedRefresh.first, last))?.consumedAt, 'the refresh read consumed');
    assert.deepEqual([await closeFamilyMadeBy(s.db, replayedCode.codeHash, last), await closeFamilyOfRefresh(s.db, replayedRefresh.first, last)], [true, true], 'each closes its family');
    await swept(last + day);
    const [{ n }] = await s.sql`SELECT (SELECT count(*) FROM core.oauth_codes) + (SELECT count(*) FROM core.oauth_refresh_tokens) + (SELECT count(*) FROM core.oauth_refresh_families)
        + (SELECT count(*) FROM core.authentication_sessions) + (SELECT count(*) FROM core.oauth_authorizations) AS n`;
    assert.equal(Number(n), 0, 'nothing of either grant left');
});

test('a refresh renews only for its client, within its family\'s life and its inactivity; the control renews', async () => {
    const { codeHash, at } = await approvedCode();
    const minted = redeeming(codeHash, at + 1_000);
    assert.ok((await mint(minted)).issued);
    assert.deepEqual(await mint(renewing(minted.refresh, at + 2_000, 'https://other-host.suite.example/client.json')), { issued: false, reason: 'not_live' }, 'another client');
    assert.deepEqual(await mint(renewing(minted.refresh, at + 1_000 + REFRESH_FAMILY_INACTIVITY_SECONDS * 1000)), { issued: false, reason: 'not_live' }, 'idle past the bound');
    assert.equal((await families())[0]?.closed_reason, null, 'neither closes the family');
    assert.ok((await mint(renewing(minted.refresh, at + 3_000))).issued, 'the control');
    // Past its life, renewed within its inactivity all along, it renews nothing either.
    const next = await approvedCode(SUBJECT, CLIENT, at + 10_000);
    const last = redeeming(next.codeHash, next.at + 1_000);
    assert.ok((await mint(last)).issued);
    await s.sql`UPDATE core.oauth_refresh_families SET expires_at = ${new Date(next.at + 5_000)} WHERE refresh_family_id IN (SELECT refresh_family_id FROM core.oauth_refresh_tokens WHERE refresh_token_hash = ${bearerSecretHash(last.refresh)})`;
    assert.deepEqual(await mint(renewing(last.refresh, next.at + 5_000)), { issued: false, reason: 'not_live' }, 'at its end');
    assert.equal(await admitted(last.token, next.at + 5_000), null, 'and its gbe_ with it');
});

test("the barrier is read in the mint's statement: a barred subject's code and refresh mint nothing, and a barred refresh closes its family", async () => {
    const { codeHash, at } = await approvedCode();
    const minted = redeeming(codeHash, at + 1_000);
    assert.ok((await mint(minted)).issued);
    const second = await approvedCode();
    await s.sql`INSERT INTO core.authentication_barriers (subject, barred_at) VALUES (${SUBJECT}, ${new Date(at)})`;
    assert.deepEqual(await mint(redeeming(second.codeHash, second.at + 1_000)), { issued: false, reason: 'subject_barred' });
    assert.equal((await readPresentedCode(s.db, second.codeHash))?.consumedAt, null);
    assert.deepEqual(await mint(renewing(minted.refresh, at + 2_000)), { issued: false, reason: 'subject_barred' });
    assert.equal((await families())[0]?.closed_reason, 'barred');
});

test("the killers' closure: every family of the subject closed behind its exclusive lock, never another's, and refused under the shared lock", async () => {
    const store = new PostgresSessionStore(s.db);
    for (const subject of [SUBJECT, SUBJECT, OTHER]) {
        const { codeHash, at } = await approvedCode(subject);
        assert.ok((await mint(redeeming(codeHash, at + 1_000), subject)).issued);
    }
    await assert.rejects(store.forSubject(SUBJECT, 'mint', (tx) => tx.closeFamilies(T0 + 10_000, 'revoked')), KillerWithoutExclusiveLock);
    assert.deepEqual((await families()).map((f) => f.closed_reason), [null, null], 'refused before any statement');
    const { epoch, ...closed } = await store.forSubject(SUBJECT, 'revoke', (tx) => tx.closeFamilies(T0 + 10_000, 'revoked'));
    assert.deepEqual(closed, { families: 2, begunBeforeKill: false });
    const raised = async () => Number((await s.sql<Array<{ epoch: string }>>`SELECT epoch FROM core.logout_epochs WHERE subject = ${SUBJECT}`)[0]?.epoch);
    assert.equal(epoch, await raised(), 'the epoch it raised, told to its caller');
    assert.deepEqual((await families()).map((f) => f.closed_reason), ['revoked', 'revoked']);
    assert.deepEqual((await families(OTHER)).map((f) => f.closed_reason), [null], "another subject's untouched");
    const again = await store.forSubject(SUBJECT, 'revoke', (tx) => tx.closeFamilies(T0 + 11_000, 'barred'));
    assert.deepEqual(again, { families: 0, begunBeforeKill: false, epoch: await raised() }, 'closed once');
    assert.ok(again.epoch > epoch, 'each kill raises it');
});

/** The product's client on the scratch database: the one that names READ COMMITTED in its BEGIN (packages/db/src/index.ts). */
function productClient() {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    return connectDatabase(url.toString(), { max: 6 });
}

/** A store whose first transaction stops right after its mint's statement, before its COMMIT, holding what it wrote, until released. */
function holdingAfterTheMint(real: PostgresSessionStore) {
    return holdingAfter(real, 'issueHostCredential');
}

/** A store whose first transaction stops right after its step `step`, before its COMMIT, holding its lock and what it wrote, until released. */
function holdingAfter(real: PostgresSessionStore, step: keyof SubjectTransaction) {
    let release!: () => void;
    let reached!: () => void;
    const released = new Promise<void>((r) => { release = r; });
    const arrived = new Promise<void>((r) => { reached = r; });
    let first = true;
    const store = {
        forSubject: <T>(subject: string, lock: 'mint' | 'revoke', work: (tx: SubjectTransaction) => Promise<T>) => real.forSubject(subject, lock, (tx) => work(new Proxy(tx, {
            get(target, prop, receiver) {
                const value: unknown = Reflect.get(target, prop, receiver);
                if (typeof value !== 'function') return value;
                if (prop !== step || !first) return value.bind(target);
                first = false;
                return async (...args: unknown[]) => {
                    const result: unknown = await value.apply(target, args);
                    reached();
                    await released;
                    return result;
                };
            },
        }))),
    } as PostgresSessionStore;
    return { store, arrived, release };
}

/** Whether a backend of the scratch database waits on a row another holds: the second renewal behind the first's consumed row. */
async function waitsOnARow(): Promise<boolean> {
    return (await heldWaiters(s.sql, s.name)).some((w) => w.event === 'transactionid' || w.event === 'tuple');
}

/** Polls `seen` until it holds or the deadline bounds the failure, as the lock tests of sessions.test.ts poll theirs. */
async function until(t: TestContext, seen: () => Promise<boolean>): Promise<boolean> {
    for (const deadline = Date.now() + 10_000; ;) {
        if (await seen()) return true;
        if (Date.now() > deadline || t.signal.aborted) return false;
        await new Promise((r) => setTimeout(r, 5));
    }
}

test('two renewals with one refresh that meet: one consumes and mints, the other waits on its row, finds it consumed and closes the family; the winner\'s gbe_ then holds nowhere', { timeout: 60_000 }, async (t) => {
    const product = productClient();
    try {
        const { codeHash, at } = await approvedCode();
        const minted = redeeming(codeHash, at + 1_000);
        assert.ok((await mint(minted)).issued);
        const holding = holdingAfterTheMint(new PostgresSessionStore(product.db));
        const winner = renewing(minted.refresh, at + 2_000);
        const loser = renewing(minted.refresh, at + 2_000);
        const firstDone = mint(winner, SUBJECT, holding.store);
        await holding.arrived;
        // The first has consumed the refresh and written its heir, uncommitted: the second, under the same shared lock, runs its
        // statement now, which waits on the consumed row.
        const secondDone = mint(loser, SUBJECT, new PostgresSessionStore(product.db));
        assert.equal(await until(t, waitsOnARow), true, 'the second waits on the first\'s row');
        holding.release();
        const [first, second] = [await firstDone, await secondDone];
        assert.ok(first.issued, 'one consumes');
        assert.deepEqual(second, { issued: false, reason: 'reused' }, 'the other finds it consumed and closes the family');
        assert.equal((await families())[0]?.closed_reason, 'reuse');
        assert.equal(await admitted(winner.token, at + 3_000), null, "the winner's gbe_ refused once its family is closed");
        assert.deepEqual(await mint(renewing(winner.refresh, at + 4_000)), { issued: false, reason: 'not_live' }, "and the winner's heir renews nothing");
        const [{ live }] = await s.sql`SELECT count(*)::int AS live FROM core.oauth_refresh_tokens WHERE consumed_at IS NULL AND refresh_family_id::text = ${first.refreshFamilyId}`;
        assert.equal(live, 1, 'one heir written, the winner\'s: the loser wrote none');
    } finally {
        await product.close();
    }
});

/** Whether a backend of the scratch database waits for the subject's lock, held by a backend that blocks it. */
async function waitsForTheSubjectLock(): Promise<boolean> {
    return (await heldWaiters(s.sql, s.name)).some((w) => w.locktype === 'advisory');
}

/** The bar of `subject` through the product's store, at `at`: the barrier, the sessions and keys revoked, the families closed. */
const bar = (store: Pick<PostgresSessionStore, 'forSubject' | 'readmit'>, subject: string, at: number) =>
    createSubjectSessions({ store, terminator: { endSessions: async () => 'ended' }, now: () => at }).barSubject(subject);

test('a barrier that arrives while a redemption is in flight leaves no gbe_ live, in either order: the second waits for the first\'s lock and sees what it wrote', { timeout: 60_000 }, async (t) => {
    // @lesson -- red with the mint's statement run with no lock before it, or with the subject's lock folded into it (authenticationSessions.ts,
    // forSubject; authorizationServer.ts, hostCredentialStatement): the barrier a bar commits while the mint is in flight is not seen, and a first
    // mint's family and gbe_ -- rows the bar's snapshot never saw, so neither closed nor revoked -- stay live beside the barrier. Behind the
    // subject's shared lock taken first, in a statement of its own, they cannot.
    const product = productClient();
    try {
        // The redemption first: its statement written and not committed, holding the shared lock; the bar waits for it, then closes
        // the family it made and revokes its gbe_.
        const first = await approvedCode('v401-TEST');
        const holding = holdingAfterTheMint(new PostgresSessionStore(product.db));
        const issue = redeeming(first.codeHash, first.at + 1_000);
        const redemption = mint(issue, 'v401-TEST', holding.store);
        await holding.arrived;
        const barring = bar(new PostgresSessionStore(product.db), 'v401-TEST', first.at + 2_000);
        const barWaited = await until(t, waitsForTheSubjectLock);
        holding.release();
        assert.ok((await redemption).issued, 'the redemption commits');
        await barring;
        // The property first, so that a run without the lock shows the hole itself: a gbe_ and its family live beside the barrier.
        assert.equal(await admitted(issue.token, first.at + 3_000), null, 'its gbe_ holds nowhere beside the barrier');
        assert.deepEqual((await families('v401-TEST')).map((f) => f.closed_reason), ['barred']);
        assert.equal(barWaited, true, "the bar waited for the redemption's lock");
        // The bar first: the barrier written and not committed, holding the exclusive lock; the redemption waits for it, then reads
        // the barrier in its statement and mints nothing.
        await s.sql`DELETE FROM core.authentication_barriers WHERE subject = 'v401-TEST'`;
        const second = await approvedCode('v401-TEST');
        const barHolding = holdingAfter(new PostgresSessionStore(product.db), 'bar');
        const barred = bar(barHolding.store as PostgresSessionStore, 'v401-TEST', second.at + 500);
        await barHolding.arrived;
        const late = redeeming(second.codeHash, second.at + 1_000);
        const waiting = mint(late, 'v401-TEST', new PostgresSessionStore(product.db));
        const redemptionWaited = await until(t, waitsForTheSubjectLock);
        barHolding.release();
        await barred;
        const minted = await waiting;
        assert.equal(await admitted(late.token, second.at + 2_000), null, 'no gbe_ live beside the barrier');
        assert.deepEqual((await families('v401-TEST')).map((f) => f.closed_reason).filter((r) => r === null), [], 'no family open beside it');
        assert.deepEqual(minted, { issued: false, reason: 'subject_barred' }, 'the redemption reads the barrier');
        assert.equal(redemptionWaited, true, "the redemption waited for the bar's lock");
    } finally {
        await product.close();
    }
});
