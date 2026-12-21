// A person's erasure by her account against her sign-ins and her token requests in flight, on the real routes and statements: an account no live
// project gives a right to is closed by it, and its logout epoch, which refuses every attempt begun before the closing, goes only once none of
// them is left -- a flow of hers, or of no one yet, whose provider's return may come at its last instant; a token request waiting for the
// provider; a closure of a compromise under the key of a session the closing ended --, with every row of the sign-ins the closing ended. No one of
// them mints after it nor leaves a row; a sign-in begun after it does, and stays. Each attempt is held at its point by the lesson, never by a
// clock alone: the clock is the suite's.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOKEN_ADMITTED_AGAIN_SECONDS_MAX } from '../../../../packages/auth-server/src/index.ts';
import { bearerSecretHash, mintBearerSecret } from '../bearer/bearerSecret.ts';
import { attemptsOver, sessionsReadUntil } from '../repositories/accountErasure.ts';
import { PostgresSessionStore } from '../repositories/authenticationSessions.ts';
import { mintEdgeChild } from '../repositories/edgeTokens.ts';
import { confirmErasure } from '../repositories/personErasures.ts';
import { sessionProof } from '../repositories/testing/classesWorld.ts';
import { insertEdgeMcpToken, insertRefreshFamily } from '../repositories/testing/edgeCredentials.ts';
import { searchWorld } from '../repositories/testing/searchWorld.ts';
import { authenticationSessions, OAUTH_AUTHORIZATION_LIFETIME_SECONDS, OAUTH_CODE_LIFETIME_SECONDS } from '../schema/index.ts';
import { createSessionMint } from '../session/mint.ts';
import { boundClient, SESSION_KEY } from '../session/testing/boundClient.ts';
import { identityProvider } from '../session/testing/identityProvider.ts';
import { createErasureRunner, type ErasureRunnerOptions } from '../worker/erasureRunner.ts';
import { REQUEST_LIFE_MS, TICKET_LIFETIME_SECONDS } from '../http/server.ts';
import { INGEST_JOB_LEASE_MARGIN_MS } from '../worker/ingestWorker.ts';
import { createAddressLimiter } from './addressLimits.ts';
import { authorizationQuery, authorizationWorld, locationOf, type AuthorizationWorld, type AuthorizationWorldOptions } from './testing/authorizationWorld.ts';
import { TEST_CHANGE_OWNERS } from '../repositories/testing/changeOwners.ts';

const WAITS = { timeout: 60_000 };
/** When the writes begun before a closing are over, after it: the first instant an erasure would end at if it waited for them alone. */
const WRITES_OVER_MS = TICKET_LIFETIME_SECONDS * 1_000 + REQUEST_LIFE_MS + INGEST_JOB_LEASE_MARGIN_MS;

/** The masker's one call an account's erasure makes. */
const masker = { async erasureForget() { return { sessions: 0 }; } } as unknown as ErasureRunnerOptions['masker'];

let accounts = 0;
/** A person who was a member of a project and is no more, her erasure by her account confirmed at the world's clock, and a runner on it. */
async function leaver(t: { after(end: () => Promise<void>): void }, w: AuthorizationWorld) {
    const n = ++accounts;
    const [subject, owner, projectId, erasureId] = [`TEST-leaver-${n}`, `TEST-owner-of-${n}`, `prj_${String(n).padStart(24, '0')}`, `era_${String(n).padStart(32, '0')}`];
    const rows = searchWorld(w.h.scratch);
    await rows.project(projectId, owner);
    await rows.space(projectId, 'default');
    await rows.member(projectId, 'default', subject);
    await w.h.scratch.sql`UPDATE core.cluster_members SET deleted_at = now(), deleted_by = ${owner} WHERE project_id = ${projectId} AND subject = ${subject}`;
    const at = w.h.clock.now();
    const written = await confirmErasure(w.h.scratch.db, await sessionProof(w.h.scratch, owner, 'admin', at), {
        projectId, erasureId, identity: null, account: subject, at, operation: { keyDigest: String(n).padStart(64, '0'), fingerprint: 'f'.repeat(64) },
    }, TEST_CHANGE_OWNERS);
    assert.equal(written.created, erasureId);
    const runner = createErasureRunner({ changeOwners: TEST_CHANGE_OWNERS, database: w.h.database, masker, now: w.h.clock.now });
    t.after(() => runner.close());
    const record = async () => (await w.h.scratch.sql<Array<{ finished: boolean; available_at: Date }>>`SELECT finished_at IS NOT NULL AS finished, available_at FROM core.person_erasures
        WHERE project_id = ${projectId}`)[0]!;
    const epoch = async () => Number((await w.h.scratch.sql<Array<{ epoch: string }>>`SELECT epoch::text FROM core.logout_epochs WHERE subject = ${subject}`)[0]?.epoch ?? NaN);
    const open = async () => (await w.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.oauth_refresh_families WHERE subject = ${subject} AND closed_at IS NULL`)[0]!.n;
    return { subject, runner, record, epoch, open };
}

async function world(t: { after(end: () => Promise<void>): void }, options: AuthorizationWorldOptions = {}): Promise<AuthorizationWorld> {
    const w = await authorizationWorld({ limiter: createAddressLimiter({ now: () => 0, limit: { burst: 1_000, perSecond: 1 } }), ...options });
    t.after(() => w.close());
    return w;
}

/**
 * `subject` signed in every way she may be: a session and its child; a host's grant redeemed and renewed; one approved and not redeemed; a consent page
 * open on another.
 */
async function signedInto(w: AuthorizationWorld, subject: string): Promise<void> {
    const { bearer, key } = await w.h.signIn(subject);
    const mother = { tokenHash: bearerSecretHash(bearer), at: w.h.clock.now(), thumbprint: key.thumbprint };
    assert.ok((await mintEdgeChild(w.h.scratch.db, { mother, tokenHash: bearerSecretHash(mintBearerSecret()) })).minted);
    const host = w.host();
    const redeemed = await w.redeemed(host, (await w.authorized(host, subject)).searchParams.get('code') as string);
    const renewed = await w.token({ grant_type: 'refresh_token', refresh_token: (redeemed.body as { refresh_token: string }).refresh_token, client_id: host.clientId });
    await w.authorized(w.host(), subject);
    const page = await w.signedIn(locationOf(await w.authorize(authorizationQuery(w.host()))), subject);
    assert.deepEqual([redeemed.status, renewed.status, page.status], [200, 200, 200]);
}

/** Every row of `subject`'s sign-ins, whole, by table: her flows, her codes, her families, their tokens, her sessions. */
async function signInsOf(w: AuthorizationWorld, subject: string): Promise<Record<string, Array<{ readonly created_at: string }>>> {
    const [rows] = await w.h.scratch.sql<Array<Record<string, Array<{ readonly created_at: string }>>>>`SELECT
        ARRAY(SELECT to_jsonb(x) FROM core.oauth_authorizations x WHERE x.subject = ${subject} ORDER BY x.authorization_id) AS flows,
        ARRAY(SELECT to_jsonb(x) FROM core.oauth_codes x WHERE x.subject = ${subject} ORDER BY x.code_hash) AS codes,
        ARRAY(SELECT to_jsonb(x) FROM core.oauth_refresh_families x WHERE x.subject = ${subject} ORDER BY x.refresh_family_id) AS families,
        ARRAY(SELECT to_jsonb(x) FROM core.oauth_refresh_tokens x JOIN core.oauth_refresh_families f USING (refresh_family_id) WHERE f.subject = ${subject}
            ORDER BY x.refresh_token_hash) AS tokens,
        ARRAY(SELECT to_jsonb(x) FROM core.authentication_sessions x WHERE x.subject = ${subject} ORDER BY x.session_id) AS sessions`;
    return { ...rows! };
}

/** Her erasure run at each instant it is put off until, to its end. */
async function toItsEnd(w: AuthorizationWorld, her: Awaited<ReturnType<typeof leaver>>): Promise<void> {
    for (let record = await her.record(); !record.finished; record = await her.record()) {
        w.h.clock.advance(Math.max(0, record.available_at.getTime() - w.h.clock.now()));
        await her.runner.pass();
    }
}

/** How many rows of a subject's sign-ins each table holds, in signInsOf's order. */
const countsOf = async (w: AuthorizationWorld, subject: string) => Object.values(await signInsOf(w, subject)).map((rows) => rows.length);
const NONE = [0, 0, 0, 0, 0];

// @lesson -- red with any of the tables left out of the end (authenticationSessions.ts, endAccount; authorizationServer.ts, deleteGrantsOfSubject), or a session over by itself
// before the closing: her rows of it left; red with them taken whatever her rights are then (endAccount, holdsRight), and with the rows of any subject but hers.
test('at its end no row of her sign-ins is left where no project gives her a right, her flows, her codes, her families with their tokens and her sessions; with a right elsewhere, or one given while it waited, every row stays; another\'s and a flow of no one are as they were, column by column', WAITS, async (t) => {
    const w = await world(t);
    const [gone, elsewhere, back, over] = [await leaver(t, w), await leaver(t, w), await leaver(t, w), await leaver(t, w)];
    const ANOTHER = 'TEST-bystander';
    for (const subject of [gone.subject, elsewhere.subject, back.subject, ANOTHER]) {
        await signedInto(w, subject);
        assert.deepEqual(await countsOf(w, subject), [3, 2, 1, 2, 4], 'the control: flows, codes, a family, its tokens, sessions');
    }
    // The other's ended as the closing ends hers; and one whose only session was over by itself before her closing.
    await w.h.scratch.sql`UPDATE core.authentication_sessions SET revoked_at = created_at WHERE subject = ${ANOTHER}`;
    await w.h.scratch.sql`UPDATE core.oauth_refresh_families SET closed_at = created_at, closed_reason = 'revoked' WHERE subject = ${ANOTHER}`;
    await w.h.signIn(over.subject);
    await w.h.scratch.sql`UPDATE core.authentication_sessions SET expires_at = created_at + interval '1 second' WHERE subject = ${over.subject}`;
    w.h.clock.advance(60_000);
    assert.equal((await w.authorize(authorizationQuery(w.host()))).status, 302);
    const ofNoOne = () => w.h.scratch.sql`SELECT to_jsonb(a) AS row FROM core.oauth_authorizations a WHERE a.subject IS NULL`;
    const rows = searchWorld(w.h.scratch);
    await rows.project('prj_another', 'TEST-owner-of-another');
    await rows.space('prj_another', 'default');
    await rows.member('prj_another', 'default', elsewhere.subject);
    const before = { elsewhere: await signInsOf(w, elsewhere.subject), another: await signInsOf(w, ANOTHER), ofNoOne: await ofNoOne() };
    assert.equal(before.ofNoOne.length, 1);
    await gone.runner.pass();
    assert.deepEqual(await signInsOf(w, elsewhere.subject), before.elsewhere, 'a right elsewhere: nothing closed');
    const closed = await signInsOf(w, back.subject);
    await rows.member('prj_another', 'default', back.subject);
    for (const one of [over, gone, elsewhere, back]) await toItsEnd(w, one);
    assert.deepEqual([await countsOf(w, over.subject), await countsOf(w, gone.subject)], [NONE, NONE]);
    assert.deepEqual(await signInsOf(w, elsewhere.subject), before.elsewhere, 'a right elsewhere');
    assert.deepEqual(await signInsOf(w, back.subject), closed, 'a right given since the closing: as that left them');
    assert.deepEqual([await signInsOf(w, ANOTHER), await ofNoOne()], [before.another, before.ofNoOne], 'another\'s, and the flow no one has signed in on');
});

// @lesson -- red with the end taking what the closing did not end (authorizationServer.ts, deleteGrantsOfSubject; authenticationSessions.ts, endAccount): her session, her
// host's family, a code approved or a consent page of a minute before is gone, and she is signed out by an erasure of what came before them; and the row of a session
// ended since, whose key a closure of a compromise would then take.
test('what she began since the closing stays, column by column, and goes on at the end: her session, a host\'s grant renewed, a code redeemed and a consent given; what the closing ended goes', WAITS, async (t) => {
    const w = await world(t);
    const her = await leaver(t, w);
    await signedInto(w, her.subject);
    await her.runner.pass();
    w.h.clock.advance((await her.record()).available_at.getTime() - w.h.clock.now());
    await her.runner.pass();
    const begun = (await her.record()).available_at.getTime() - 20_000;
    w.h.clock.advance(begun - w.h.clock.now());
    const [{ bearer }, ended] = [await w.h.signIn(her.subject), await w.h.signIn(her.subject)];
    assert.equal((await w.h.request('DELETE', '/v1/sessions/current', { headers: { authorization: `Bearer ${ended.bearer}` } })).status, 204);
    const [renewing, redeeming, consenting] = [w.host(), w.host(), w.host()];
    const granted = await w.redeemed(renewing, (await w.authorized(renewing, her.subject)).searchParams.get('code') as string);
    const code = (await w.authorized(redeeming, her.subject)).searchParams.get('code') as string;
    const page = w.pageOf(await w.signedIn(locationOf(await w.authorize(authorizationQuery(consenting))), her.subject));
    const before = await signInsOf(w, her.subject);
    assert.deepEqual(await countsOf(w, her.subject), [5, 3, 2, 3, 7], 'the control: what the closing ended, but for the page and the code it deleted, beside what she began since');
    w.h.clock.advance(20_000);
    await her.runner.pass();
    assert.deepEqual([(await her.record()).finished, await countsOf(w, her.subject)], [true, [3, 2, 1, 1, 3]]);
    const since = Object.entries(before).map(([table, rows]) => [table, rows.filter((row) => Date.parse(row.created_at) >= begun)]);
    assert.deepEqual(await signInsOf(w, her.subject), Object.fromEntries(since));
    const renewed = await w.token({ grant_type: 'refresh_token', refresh_token: (granted.body as { refresh_token: string }).refresh_token, client_id: renewing.clientId });
    const approved = await w.consent({ consent_token: page.token, decision: 'approve' }, page.cookie);
    assert.deepEqual([(await w.h.request('GET', '/v1/projects', { headers: { authorization: `Bearer ${bearer}` } })).status, renewed.status, (await w.redeemed(redeeming, code)).status,
        (await w.redeemed(consenting, locationOf(approved).searchParams.get('code') as string)).status], [200, 200, 200, 200]);
});

// @lesson -- red with the erasure's end waiting for no session of hers (erasureRunner.ts, run; accountErasure.ts, sessionsReadUntil), or counted without the life of the provider's
// token: their rows went some seven minutes after the closing, and whoever held one's key and the token for it closed a compromise under it, all she had begun since revoked and
// their session the one left.
test('a closure of a compromise under the key of a session the closing ended is refused for as long as the provider\'s token for that key is admitted; the session\'s row goes after it', WAITS, async (t) => {
    const w = await world(t);
    const her = await leaver(t, w);
    const idp = await identityProvider({ now: w.h.clock.now });
    const mint = createSessionMint({ verifier: idp.verifier, terminator: idp.terminator, store: new PostgresSessionStore(w.h.database.db), now: w.h.clock.now });
    const client = boundClient();
    const providers = await idp.token(her.subject, { claims: { nonce: client.nonce } });
    assert.ok((await mint.mint(providers, { binding: client.binding })).ok, 'the control: a session of hers');
    await her.runner.pass();
    const answers: string[] = [];
    for (let minute = 1; minute <= 11; minute += 1) {
        w.h.clock.advance(60_000);
        await her.runner.pass();
        const closure = await mint.mint(providers, { binding: client.binding, closeCompromise: true });
        answers.push(closure.ok ? 'let in' : closure.reason);
    }
    assert.deepEqual(answers, [...Array<string>(9).fill('exchange_key_not_new'), 'expired', 'expired'], 'the token\'s ten minutes');
    assert.deepEqual([(await her.record()).finished, await countsOf(w, her.subject)], [false, [0, 0, 0, 0, 1]]);
    await toItsEnd(w, her);
    assert.deepEqual(await countsOf(w, her.subject), NONE);
});

// @lesson -- red with the epoch deleted once the writes alone are over (accountErasure.ts, attemptsOver, its flows): the flow begun before the closing, its
// provider's return after that instant, minted a family of seven days for an account erased.
test('a sign-in of hers begun before her account was closed, its provider\'s return at the flow\'s last minute, mints nothing: the epoch stands until no such flow is left, and goes then', WAITS, async (t) => {
    const w = await world(t);
    const her = await leaver(t, w);
    const host = w.host();
    const begun = w.h.clock.now();
    const asked = await w.authorize(authorizationQuery(host));
    assert.equal(asked.status, 302);
    w.h.clock.advance(1_000);
    const closedAt = w.h.clock.now();
    await her.runner.pass();
    assert.ok(await her.epoch() >= 1, 'the closing raised her epoch');
    w.h.clock.advance(WRITES_OVER_MS);
    await her.runner.pass();
    assert.equal((await her.record()).finished, false, 'the writes are over, and the erasure waits for the flow');
    // The provider's return, the consent and the redemption of the flow begun before, all within its life.
    const page = await w.signedIn(locationOf(asked), her.subject);
    assert.equal(page.status, 200, 'the provider admits her: it knows no closing');
    const { token, cookie } = w.pageOf(page);
    const approved = await w.consent({ consent_token: token, decision: 'approve' }, cookie);
    const redeemed = await w.redeemed(host, locationOf(approved).searchParams.get('code') as string);
    assert.deepEqual([redeemed.status, (redeemed.body as { error?: string }).error, w.h.answered.at(-1)?.outcome?.refusal, await her.open()], [400, 'invalid_grant', 'begun_before_kill', 0]);
    assert.deepEqual(await countsOf(w, her.subject), [1, 1, 0, 0, 0], 'the control: the flow, hers since, and its code refused');
    const due = (await her.record()).available_at.getTime();
    assert.equal(due, begun + (OAUTH_AUTHORIZATION_LIFETIME_SECONDS + OAUTH_CODE_LIFETIME_SECONDS) * 1_000 + REQUEST_LIFE_MS + INGEST_JOB_LEASE_MARGIN_MS,
        'due once the flow, the code it may mint and that code\'s token request are over, by any replica\'s clock');
    assert.ok(due > closedAt + WRITES_OVER_MS);
    w.h.clock.advance(due - w.h.clock.now());
    await her.runner.pass();
    assert.deepEqual([(await her.record()).finished, await her.epoch(), await countsOf(w, her.subject)], [true, NaN, NONE], 'the erasure ended, her epoch and both rows with it');
    // What she begins now is new: the account is the identity provider's, which the erasure does not end.
    const anew = await w.redeemed(host, (await w.authorized(host, her.subject)).searchParams.get('code') as string);
    assert.equal(anew.status, 200, 'a sign-in begun after it mints');
});

// @lesson -- what the wait counts, at its edges: red with a flow she signed in on since left out, or a flow of no one yet; red with a flow a replica ahead stamped
// left out (accountErasure.ts, attemptsOver, created_at); and red with one begun later counted, which a server never idle would wait for without end.
test('the wait counts every flow begun before the closing by any replica\'s clock, of no one yet or hers, signed in since or not; none begun later, and none of another\'s', WAITS, async (t) => {
    const w = await world(t);
    const her = await leaver(t, w);
    const closedAt = w.h.clock.now();
    const lives = { drainMs: 1_000, requestMs: 2_000, clocksMs: 120_000 };
    const alone = closedAt + lives.drainMs + lives.clocksMs;
    const flows = async (subject: string | null, createdAt: number) => {
        await w.h.scratch.sql`DELETE FROM core.oauth_authorizations`;
        const host = w.host();
        const asked = await w.authorize(authorizationQuery(host));
        if (subject !== null) assert.equal((await w.signedIn(locationOf(asked), subject)).status, 200);
        await w.h.scratch.sql`UPDATE core.oauth_authorizations SET created_at = ${new Date(createdAt)}, expires_at = ${new Date(createdAt + OAUTH_AUTHORIZATION_LIFETIME_SECONDS * 1_000)},
            returned_at = CASE WHEN returned_at IS NULL THEN NULL ELSE ${new Date(createdAt)} END, signed_in_at = CASE WHEN signed_in_at IS NULL THEN NULL ELSE ${new Date(createdAt)} END`;
        return attemptsOver(w.h.scratch.db, her.subject, closedAt, lives);
    };
    const ofFlow = (createdAt: number) => createdAt + (OAUTH_AUTHORIZATION_LIFETIME_SECONDS + OAUTH_CODE_LIFETIME_SECONDS) * 1_000 + lives.requestMs + lives.clocksMs;
    assert.deepEqual([await flows(null, closedAt - 1_000), await flows(her.subject, closedAt - 1_000)], [ofFlow(closedAt - 1_000), ofFlow(closedAt - 1_000)], 'of no one yet, and hers signed in since');
    assert.equal(await flows(null, closedAt + lives.clocksMs), ofFlow(closedAt + lives.clocksMs), 'stamped by a replica as far ahead as two may be');
    assert.equal(await flows(null, closedAt + lives.clocksMs + 1), alone, 'begun later: not waited for');
    assert.equal(await flows('TEST-another', closedAt - 1_000), alone, 'another\'s');
});

// @lesson -- red with a session the closing ended, or one over before, left out of the wait or counted from another instant than its end (accountErasure.ts, sessionsReadUntil);
// and red with one over since counted, which an account signed in again and out would put off for ever, a host's credential, which holds no key, or another's.
test('the end waits for every session of hers over by the closing, from its own end or its revocation, the earlier, for as long as its key refuses a closure of a compromise; for no other', WAITS, async (t) => {
    const w = await world(t);
    const her = await leaver(t, w);
    const [closedAt, minute] = [w.h.clock.now(), 60_000];
    const readers = { longestMs: 3_000, clocksMs: 120_000 };
    const read = (ended: number) => ended + TOKEN_ADMITTED_AGAIN_SECONDS_MAX * 1_000 + readers.longestMs + readers.clocksMs;
    const until = async (expires: number, revoked: number | null, subject = her.subject) => {
        await w.h.scratch.sql`DELETE FROM core.authentication_sessions`;
        await w.h.scratch.db.insert(authenticationSessions).values({
            tokenHash: bearerSecretHash(mintBearerSecret()), subject, createdAt: new Date(expires - 60 * minute), expiresAt: new Date(expires), revokedAt: revoked === null ? null : new Date(revoked),
            profile: 'bound', sessionUse: 'data', clientKeyJwk: SESSION_KEY.jwk, clientKeyThumbprint: SESSION_KEY.thumbprint, mintedKeyThumbprint: SESSION_KEY.thumbprint,
        });
        return sessionsReadUntil(w.h.scratch.db, her.subject, closedAt, readers);
    };
    assert.equal(await until(closedAt + 30 * minute, closedAt), read(closedAt), 'live until the closing revoked it');
    for (const revoked of [closedAt, null]) assert.equal(await until(closedAt - 10 * minute, revoked), read(closedAt - 10 * minute), 'over by itself before it, whatever the closing stamped');
    assert.equal(await until(closedAt + 10 * minute, closedAt - 20 * minute), read(closedAt - 20 * minute), 'ended by a logout before it');
    assert.equal(await until(closedAt + 30 * minute, closedAt + readers.clocksMs), read(closedAt + readers.clocksMs), 'stamped by a replica as far ahead as two may be');
    assert.equal(await until(closedAt + 30 * minute, closedAt + readers.clocksMs + 1), 0, 'over since');
    assert.equal(await until(closedAt + 30 * minute, null), 0, 'live still');
    assert.equal(await until(closedAt + 30 * minute, closedAt, 'TEST-another'), 0, 'another\'s');
    const hosts = { subject: her.subject, createdAt: new Date(closedAt - minute), expiresAt: new Date(closedAt + minute) };
    await insertEdgeMcpToken(w.h.scratch.db, await insertRefreshFamily(w.h.scratch.db, hosts), { ...hosts, tokenHash: bearerSecretHash(mintBearerSecret()), revokedAt: new Date(closedAt) });
    assert.equal(await sessionsReadUntil(w.h.scratch.db, her.subject, closedAt, readers), 0, 'a host\'s credential');
});

// @lesson -- red with the account's families and codes left as they are (accountErasure.ts, closeAccount, closeFamilies): the token request held at the provider minted
// after the closing, a family of an erased account.
test('a token request of hers waiting for the provider when her account is closed mints nothing, and a family open before is closed: no credential of hers is live, and at the erasure\'s end no row of either', WAITS, async (t) => {
    let hold: { arrived: () => void; gate: Promise<void> } | null = null;
    const w = await world(t, {
        userState: (inner) => ({
            async stateOf(subject, options) {
                const held = hold;
                hold = null;
                if (held !== null) {
                    held.arrived();
                    await held.gate;
                }
                return inner.stateOf(subject, options);
            },
        }),
    });
    const her = await leaver(t, w);
    const [first, second] = [w.host(), w.host()];
    assert.equal((await w.redeemed(first, (await w.authorized(first, her.subject)).searchParams.get('code') as string)).status, 200, 'the control: a family of hers, open');
    const code = (await w.authorized(second, her.subject)).searchParams.get('code') as string;
    let arrived!: () => void;
    let release!: () => void;
    const reached = new Promise<void>((resolve) => { arrived = resolve; });
    hold = { arrived, gate: new Promise<void>((resolve) => { release = resolve; }) };
    t.after(async () => { release(); });
    const redeeming = w.redeemed(second, code);
    await reached;
    await her.runner.pass();
    release();
    const refused = await redeeming;
    assert.deepEqual([refused.status, (refused.body as { error?: string }).error, await her.open()], [400, 'invalid_grant', 0], 'the request in flight mints nothing, and no family of hers is open');
    const [live] = await w.h.scratch.sql`SELECT count(*)::int AS n FROM core.authentication_sessions WHERE subject = ${her.subject} AND revoked_at IS NULL AND expires_at > ${new Date(w.h.clock.now())}`;
    assert.equal(live!.n, 0, 'no credential of hers is live');
    w.h.clock.advance((await her.record()).available_at.getTime() - w.h.clock.now());
    await her.runner.pass();
    assert.deepEqual([(await her.record()).finished, await countsOf(w, her.subject)], [true, NONE]);
});

// @lesson -- the exchange's door: an attempt holds the clock's order it read before the provider was asked; behind the subject's lock, below her epoch it is refused
// while the epoch stands. Red with the closing raising no epoch. And what the wait is for: the same order, read once the epoch is gone, would mint.
test('an exchange of hers begun before the closing is refused behind her lock while the epoch stands, and the epoch stands past the longest life of one', WAITS, async (t) => {
    const w = await world(t);
    const her = await leaver(t, w);
    const store = new PostgresSessionStore(w.h.database.db);
    const order = await store.logoutOrder();
    const standing = () => store.forSubject(her.subject, 'mint', (tx) => tx.standing(order));
    assert.equal(await standing(), 'free', 'the control: before the closing it would mint');
    const closedAt = w.h.clock.now();
    await her.runner.pass();
    assert.equal(await standing(), 'begun_before_kill');
    const due = (await her.record()).available_at.getTime();
    assert.ok(due >= closedAt + REQUEST_LIFE_MS + INGEST_JOB_LEASE_MARGIN_MS, 'the epoch stands past any request\'s life, by any replica\'s clock');
    w.h.clock.advance(due - closedAt - 1);
    await her.runner.pass();
    assert.equal(await standing(), 'begun_before_kill', 'to the last instant');
    w.h.clock.advance(1);
    await her.runner.pass();
    assert.deepEqual([(await her.record()).finished, await standing()], [true, 'free'], 'its epoch gone, an attempt of that order would mint: none is left by then');
});
