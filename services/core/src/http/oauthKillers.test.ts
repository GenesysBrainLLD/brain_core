// The authorization server's grants in flight against the killers, the deadline and the clocks, on the core's harness with the hosts'
// documents (oauth/testing/authorizationWorld.ts), each case beside its control. A code approved, or a page of consent open, before a
// logout everywhere, the closure of a compromise or the bar mints nothing after it, readmitted or not, another subject's grants left; a
// page approved while the kill runs mints nothing after it either: the codes are deleted in a statement of their own, whose snapshot
// comes after the first statement's wait on the flow. A redemption past the provider when the kill commits mints nothing, its code
// ended; in the other order the kill closes the family the redemption made. A grant answered at its deadline -- while its mint waits on
// the subject's lock, or after its statement, before its COMMIT -- consumes nothing, and the retry the 503 asks for redeems or renews.
// No step on a replica's skewed clock is refused, each stamped no earlier than the one before. No refusal before the person signs in is
// redirected; the provider unavailable at the return is 503, the flow's state given back. Needs a server, as the repositories' suites.
// Time is the harness's clock and timer, held promises and transactions; a lock's wait polled in the server's activity. Never a sleep.

import { after, before, test } from 'node:test';
import { heldWaits } from '../repositories/testing/waits.ts';
import assert from 'node:assert/strict';
import type { UserStateReader } from '../../../../packages/auth-server/src/index.ts';
import { bearerSecretHash } from '../bearer/bearerSecret.ts';
import { createAddressLimiter } from '../oauth/addressLimits.ts';
import { stateKeyOf } from '../oauth/stateCookie.ts';
import { authorizationQuery, authorizationWorld, locationOf, type AuthorizationWorld, type Host } from '../oauth/testing/authorizationWorld.ts';
import { clientDocument, OTHER_HOST } from '../oauth/testing/metadataServer.ts';
import { PostgresSessionStore } from '../repositories/authenticationSessions.ts';
import { decideAuthorization } from '../repositories/authorizationServer.ts';
import { liveEdgeCredential } from '../repositories/edgeCredential.ts';
import type { SessionStore, SubjectTransaction } from '../session/ports.ts';
import { createSubjectSessions } from '../session/subjectSessions.ts';
import { createAuthorizationServerRoutes } from './oauthRoutes.ts';
import { testTicketKey } from './testing/admissionTicket.ts';

process.env.TZ = 'UTC';

/** The provider's question held while `holding` is set: a grant past its read and the provider, before its transaction. */
let holding: { arrived: () => void; readonly released: Promise<void> } | null = null;
const held = (inner: UserStateReader): UserStateReader => ({
    async stateOf(subject, options) {
        const hold = holding;
        if (hold !== null) {
            hold.arrived();
            await hold.released;
        }
        return inner.stateOf(subject, options);
    },
});

/** Every mint's transaction the server ran, as its store returned it: what a suite awaits once it lets a held lock go. */
const mints: Array<Promise<unknown>> = [];
/** Called once inside the next mint's transaction, after its statement and before its COMMIT, when set. */
let insideMint: (() => void) | null = null;
/** Called once inside the next mint's transaction, its subject's lock taken and its work not begun, when set. */
let atLock: (() => void) | null = null;
let w: AuthorizationWorld;
let store: SessionStore | null = null;
const tracked: Pick<SessionStore, 'forSubject'> = {
    forSubject(subject, mode, work) {
        store ??= new PostgresSessionStore(w.h.database.db);
        // The transaction as the store made it, its lock taken -- the hook then, when one is set --, its methods bound to it, the mint's
        // statement followed by the hook when one is set.
        const running = store.forSubject(subject, mode, (tx) => {
            const locked = atLock;
            atLock = null;
            locked?.();
            return work(new Proxy(tx, {
                get(target, prop) {
                    if (prop === 'issueHostCredential') {
                        return async (issue: Parameters<SubjectTransaction['issueHostCredential']>[0]) => {
                            const written = await target.issueHostCredential(issue);
                            const hook = insideMint;
                            insideMint = null;
                            hook?.();
                            return written;
                        };
                    }
                    const value = Reflect.get(target, prop, target) as unknown;
                    return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
                },
            }));
        });
        mints.push(running.catch(() => undefined));
        return running;
    },
};

before(async () => {
    w = await authorizationWorld({ userState: held, store: tracked, limiter: createAddressLimiter({ now: () => 0, limit: { burst: 1_000_000, perSecond: 1 } }) });
});
after(async () => { await w?.close(); });

type Tokens = { readonly access_token: string; readonly refresh_token: string };
const oauthError = (reply: { status: number; body: unknown }) => [reply.status, (reply.body as { error?: string }).error];
const admitted = async (token: string) => (await liveEdgeCredential(w.h.database.db, { tokenHash: bearerSecretHash(token), at: w.h.clock.now(), audience: 'edge-mcp' })).length === 1;
const subjects = () => createSubjectSessions({ store: new PostgresSessionStore(w.h.database.db), terminator: w.h.idp.terminator, now: w.h.clock.now });
const families = async (subject: string) => (await w.h.scratch.sql<Array<{ reason: string | null }>>`
    SELECT closed_reason AS reason FROM core.oauth_refresh_families WHERE subject = ${subject} ORDER BY created_at, refresh_family_id`).map((r) => r.reason);
const codes = async (subject: string) => Number((await w.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.oauth_codes WHERE subject = ${subject}`)[0]?.n);
/** The refusal the last answer's line holds. */
const lastRefusal = () => (w.h.answered.at(-1)?.outcome as { refusal?: string } | undefined)?.refusal;

/** Until `n` backends of the scratch database wait on a lock, its failure bounded as the repositories' suites bound theirs. */
async function waiters(n: number): Promise<number> {
    let seen = 0;
    for (const deadline = Date.now() + 10_000; Date.now() <= deadline;) {
        seen = await heldWaits(w.h.scratch.sql, w.h.scratch.name);
        if (seen >= n) return seen;
        await new Promise<void>((resolve) => setImmediate(resolve));
    }
    return seen;
}

/** A code approved for `host` by `subject`, and a second flow of the subject's left at its consent page. */
async function inFlight(subject: string): Promise<{ readonly host: Host; readonly code: string; readonly page: { readonly token: string; readonly cookie: string } }> {
    const host = w.host();
    const code = (await w.authorized(host, subject)).searchParams.get('code') as string;
    const page = w.pageOf(await w.signedIn(locationOf(await w.authorize(authorizationQuery(w.host()))), subject));
    return { host, code, page };
}

const KILLS: ReadonlyArray<readonly [string, (subject: string) => Promise<unknown>]> = [
    ['a logout everywhere', (subject) => subjects().revokeSubject(subject)],
    ['the closure of a compromise', (subject) => w.h.signIn(subject, { closeCompromise: true })],
    ['the bar, then the readmission', async (subject) => { await subjects().barSubject(subject); await subjects().readmitSubject(subject); }],
];

test('a code approved, or a page of consent open, before a logout everywhere, the closure of a compromise or the bar mints nothing after it: 400 invalid_grant, no family; the page\'s approval 400, no code; the same with no kill, the control, and another subject\'s grants left by the kill', async () => {
    const control = await inFlight('kill-control-TEST');
    const honest = await w.redeemed(control.host, control.code);
    assert.equal(honest.status, 200, 'the control: a code redeemed with no kill between');
    assert.equal((await w.consent({ consent_token: control.page.token, decision: 'approve' }, control.page.cookie)).status, 302, 'the control: a page approved');
    for (const [what, kill] of KILLS) {
        const subject = `kill-${what.replaceAll(/[^a-z]/g, '')}-TEST`;
        const { host, code, page } = await inFlight(subject);
        const other = await inFlight(`kill-other-${what.replaceAll(/[^a-z]/g, '')}-TEST`);
        await kill(subject);
        const redeemed = await w.redeemed(host, code);
        assert.deepEqual(oauthError(redeemed), [400, 'invalid_grant'], `${what}: the code's redemption`);
        assert.deepEqual(await families(subject), [], `${what}: no family made`);
        const approved = await w.consent({ consent_token: page.token, decision: 'approve' }, page.cookie);
        assert.deepEqual([...oauthError(approved), approved.headers.get('location')], [400, 'invalid_request', null], `${what}: the page's approval`);
        assert.equal(await codes(subject), 0, `${what}: no code left, none minted`);
        // Another subject's code and page, in flight across the kill: the kill's alone are ended.
        assert.equal((await w.redeemed(other.host, other.code)).status, 200, `${what}: another subject's code`);
        assert.equal((await w.consent({ consent_token: other.page.token, decision: 'approve' }, other.page.cookie)).status, 302, `${what}: another subject's page`);
    }
});

test('a page approved while a kill runs -- the approval\'s statement in flight when the kill\'s statement starts -- mints nothing after the kill, for each kill, and with the decision\'s own transaction held at its COMMIT: the codes are deleted in a statement of their own', async () => {
    for (const [what, kill] of KILLS) {
        const subject = `across-${what.replaceAll(/[^a-z]/g, '')}-TEST`;
        const host = w.host();
        const page = w.pageOf(await w.signedIn(locationOf(await w.authorize(authorizationQuery(host))), subject));
        // A transaction of the suite's holds the flow's row: the approval queues behind it, then the kill's statement behind the approval.
        let locked!: () => void;
        const rowHeld = new Promise<void>((resolve) => { locked = resolve; });
        let release!: () => void;
        const released = new Promise<void>((resolve) => { release = resolve; });
        const holder = w.h.scratch.sql.begin(async (tx) => {
            await tx`SELECT 1 FROM core.oauth_authorizations WHERE consent_token_hash = ${bearerSecretHash(page.token)} FOR UPDATE`;
            locked();
            await released;
        });
        await rowHeld;
        const approving = w.consent({ consent_token: page.token, decision: 'approve' }, page.cookie);
        assert.equal(await waiters(1), 1, `${what}: the approval waits on the flow's row`);
        const killing = kill(subject);
        assert.equal(await waiters(2), 2, `${what}: the kill's statement waits on it behind the approval`);
        release();
        await holder;
        const approved = await approving;
        await killing;
        // The approval took the flow first and committed its code while the kill waited: the kill's own statement for the codes ended it.
        const code = locationOf(approved).searchParams.get('code');
        assert.ok(code !== null, `${what}: the approval decided the flow before the kill's statement read it again`);
        assert.equal(await codes(subject), 0, `${what}: the code approved across the kill, ended`);
        assert.deepEqual(oauthError(await w.redeemed(host, code)), [400, 'invalid_grant'], `${what}: its redemption`);
        assert.deepEqual(await families(subject), [], `${what}: no family made`);
    }
    // The decision's own statement done, its transaction uncommitted while a logout everywhere starts: the kill waits on the flow it holds.
    const subject = 'across-commit-TEST';
    const host = w.host();
    const page = w.pageOf(await w.signedIn(locationOf(await w.authorize(authorizationQuery(host))), subject));
    const code = `TEST${'c'.repeat(39)}`;
    let decided!: () => void;
    const statementDone = new Promise<void>((resolve) => { decided = resolve; });
    let commit!: () => void;
    const committing = new Promise<void>((resolve) => { commit = resolve; });
    const [{ state_hash: stateHash }] = await w.h.scratch.sql<Array<{ state_hash: string }>>`SELECT state_hash FROM core.oauth_authorizations WHERE client_id = ${host.clientId}`;
    const approval = w.h.database.db.transaction(async (tx) => {
        const answer = await decideAuthorization(tx, {
            consentTokenHash: bearerSecretHash(page.token), consentCookieHash: bearerSecretHash(page.cookie), stateHash, at: w.h.clock.now(),
            decision: { approve: true, codeHash: bearerSecretHash(code) },
        });
        decided();
        await committing;
        return answer;
    });
    await statementDone;
    const killing = subjects().revokeSubject(subject);
    assert.equal(await waiters(1), 1, 'the kill waits on the flow the decision holds');
    commit();
    assert.ok(await approval !== null, 'the decision committed its code');
    await killing;
    assert.deepEqual([await codes(subject), ...oauthError(await w.redeemed(host, code))], [0, 400, 'invalid_grant']);
    assert.deepEqual(await families(subject), []);
});

test('a redemption past the provider when a logout everywhere commits mints nothing, its code ended; in the other order the logout closes the family the redemption made, its gbe_ held nowhere', async () => {
    // The kill while the redemption is held at the provider: it then waits on nothing, and its statement finds its code gone.
    const subject = 'kill-inflight-TEST';
    const host = w.host();
    const code = (await w.authorized(host, subject)).searchParams.get('code') as string;
    let arrived!: () => void;
    const there = new Promise<void>((resolve) => { arrived = resolve; });
    let release!: () => void;
    holding = { arrived, released: new Promise<void>((resolve) => { release = resolve; }) };
    const pending = w.redeemed(host, code);
    await there;
    holding = null;
    await subjects().revokeSubject(subject);
    release();
    const redeemed = await pending;
    assert.deepEqual([...oauthError(redeemed), lastRefusal()], [400, 'invalid_grant', 'code_ended']);
    assert.deepEqual(await families(subject), []);
    // The other order: the redemption made its family before the kill, which closes it, and the gbe_ it delivered holds nowhere.
    const before = 'kill-after-TEST';
    const first = w.host();
    const tokens = (await w.redeemed(first, (await w.authorized(first, before)).searchParams.get('code') as string)).body as Tokens;
    assert.ok(await admitted(tokens.access_token), 'the control: live before the kill');
    await subjects().revokeSubject(before);
    assert.deepEqual([await admitted(tokens.access_token), await families(before)], [false, ['revoked']]);
});

test('a renewal answered 503 at its deadline while its mint waited on the subject\'s lock consumes nothing: no gbe_ minted after it, and the retry the 503 asks for renews', async () => {
    const subject = 'deadline-TEST';
    const host = w.host();
    const tokens = (await w.redeemed(host, (await w.authorized(host, subject)).searchParams.get('code') as string)).body as Tokens;
    const gbes = async () => Number((await w.h.scratch.sql<Array<{ n: number }>>`
        SELECT count(*)::int AS n FROM core.authentication_sessions WHERE subject = ${subject} AND audience = 'edge-mcp'`)[0]?.n);
    assert.equal(await gbes(), 1);
    // A transaction of the subject's holding its exclusive lock, as a killer does while it runs.
    let locked!: () => void;
    const holdingLock = new Promise<void>((resolve) => { locked = resolve; });
    let unlock!: () => void;
    const unlocked = new Promise<void>((resolve) => { unlock = resolve; });
    const killer = new PostgresSessionStore(w.h.database.db).forSubject(subject, 'revoke', async () => { locked(); await unlocked; });
    await holdingLock;
    const minted = mints.length;
    const pending = w.token({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: host.clientId });
    // The renewal is at the lock when its mint's transaction is among those the store ran: then the deadline, and its grace.
    while (mints.length === minted) await new Promise<void>((resolve) => setImmediate(resolve));
    w.h.timer.fireAll();
    await w.h.timer.whenArmed();
    w.h.timer.fireAll();
    const answered = await pending;
    assert.deepEqual([answered.status, (answered.body as { code?: string }).code], [503, 'deadline_exceeded']);
    unlock();
    await killer;
    await Promise.all(mints.slice(minted));
    const refresh = await w.h.scratch.sql`SELECT consumed_at FROM core.oauth_refresh_tokens WHERE refresh_token_hash = ${bearerSecretHash(tokens.refresh_token)}`;
    assert.deepEqual([refresh.length, refresh[0]?.consumed_at, await gbes()], [1, null, 1], 'the refresh unconsumed, no gbe_ minted past the answer');
    const retry = await w.token({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: host.clientId });
    assert.equal(retry.status, 200, JSON.stringify(retry.body));
    assert.deepEqual([await families(subject), await gbes()], [[null], 2], 'the retry renews the family, open');
});

test('a grant whose deadline passes after its statement, before its COMMIT, consumes nothing: the redemption and the renewal answered 503, each transaction rolled back, and the retry the 503 asks for redeems and renews', async () => {
    const subject = 'deadline-commit-TEST';
    const host = w.host();
    const code = (await w.authorized(host, subject)).searchParams.get('code') as string;
    const gbes = async () => Number((await w.h.scratch.sql<Array<{ n: number }>>`
        SELECT count(*)::int AS n FROM core.authentication_sessions WHERE subject = ${subject} AND audience = 'edge-mcp'`)[0]?.n);
    // The redemption: its deadline fired inside its transaction, once its statement has returned.
    insideMint = () => { w.h.timer.fireAll(); };
    let minted = mints.length;
    const redeemed = await w.redeemed(host, code);
    await Promise.all(mints.slice(minted));
    assert.deepEqual([redeemed.status, (redeemed.body as { code?: string }).code], [503, 'deadline_exceeded']);
    const [row] = await w.h.scratch.sql<Array<{ consumed_at: Date | null }>>`SELECT consumed_at FROM core.oauth_codes WHERE code_hash = ${bearerSecretHash(code)}`;
    assert.deepEqual([row?.consumed_at, await families(subject), await gbes()], [null, [], 0], 'the code unconsumed, no family, no gbe_');
    const retried = await w.redeemed(host, code);
    assert.equal(retried.status, 200, JSON.stringify(retried.body));
    // The renewal, the same.
    const tokens = retried.body as Tokens;
    insideMint = () => { w.h.timer.fireAll(); };
    minted = mints.length;
    const renewed = await w.token({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: host.clientId });
    await Promise.all(mints.slice(minted));
    assert.deepEqual([renewed.status, (renewed.body as { code?: string }).code], [503, 'deadline_exceeded']);
    const [refresh] = await w.h.scratch.sql<Array<{ consumed_at: Date | null }>>`SELECT consumed_at FROM core.oauth_refresh_tokens WHERE refresh_token_hash = ${bearerSecretHash(tokens.refresh_token)}`;
    assert.deepEqual([refresh?.consumed_at, await gbes()], [null, 1], 'the refresh unconsumed, no gbe_ minted past the answer');
    const retry = await w.token({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: host.clientId });
    assert.equal(retry.status, 200, JSON.stringify(retry.body));
    assert.deepEqual([await families(subject), await gbes()], [[null], 2], 'the retry renews the family, open');
});

// @lesson -- red with the mint's read of its signal once the lock is taken left out: the statement then sent and rolled back by the read
// after it has the effects of none. What the read saves is that statement's work on the server, for a request answered already, which
// the server's own statement log sees.
test("@lesson a grant whose deadline passes once the subject's lock is taken, before its statement, sends no statement of the mint: 503, the lock's transaction ended with nothing sent in it; the control, the same renewal with no deadline, sends the statement and renews", async () => {
    const subject = 'deadline-at-lock-TEST';
    const host = w.host();
    const redeemed = await w.redeemed(host, (await w.authorized(host, subject)).searchParams.get('code') as string);
    assert.equal(redeemed.status, 200, 'the control: the redemption, no deadline, mints');
    const tokens = redeemed.body as Tokens;
    const renew = () => w.token({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: host.clientId });
    /** The first word of each statement the server logged since the log was cleared, the driver's own read of the array types aside. */
    const kinds = () => w.h.log.statements().map((text) => text.trim()).filter((text) => !/pg_catalog\.pg_type/.test(text)).map((text) => (text.split(/\s+/)[0] as string).toLowerCase());
    // The deadline fired inside the mint's transaction, the subject's lock taken, before the mint's work.
    atLock = () => { w.h.timer.fireAll(); };
    let minted = mints.length;
    w.h.log.clear();
    const abandoned = await renew();
    await Promise.all(mints.slice(minted));
    assert.deepEqual([abandoned.status, (abandoned.body as { code?: string }).code], [503, 'deadline_exceeded']);
    assert.deepEqual(kinds(), ['select', 'begin', 'select', 'commit'], 'the refresh read, the lock taken and let go: no statement of the mint');
    const [refresh] = await w.h.scratch.sql<Array<{ consumed_at: Date | null }>>`SELECT consumed_at FROM core.oauth_refresh_tokens WHERE refresh_token_hash = ${bearerSecretHash(tokens.refresh_token)}`;
    assert.equal(refresh?.consumed_at, null, 'the refresh unconsumed');
    // The control: the same renewal, no deadline, sends the mint's one statement and renews.
    minted = mints.length;
    w.h.log.clear();
    const renewed = await renew();
    await Promise.all(mints.slice(minted));
    assert.equal(renewed.status, 200, JSON.stringify(renewed.body));
    assert.deepEqual(kinds(), ['select', 'begin', 'select', 'with', 'commit'], "the control: the mint's one statement, then its COMMIT");
});

test('each step on a replica far ahead of the one before it, then far behind -- the authorization, the provider\'s return and the sign-in, the decision, the redemption, two renewals --: none refused for the skew, each stamped no earlier than its step before', async () => {
    const subject = 'skew-steps-TEST';
    const host = w.host();
    const on = async <T>(ms: number, run: () => Promise<T>): Promise<T> => {
        w.h.clock.advance(ms);
        try {
            return await run();
        } finally {
            w.h.clock.advance(-ms);
        }
    };
    const asked = await on(300_000, () => w.authorize(authorizationQuery(host)));
    assert.equal(asked.status, 302, 'the authorization, five minutes ahead');
    const signed = await on(-120_000, () => w.signedIn(locationOf(asked), subject));
    assert.equal(signed.status, 200, 'the return and the sign-in, two minutes behind');
    const page = w.pageOf(signed);
    const approved = await on(240_000, () => w.consent({ consent_token: page.token, decision: 'approve' }, page.cookie));
    assert.equal(approved.status, 302, 'the decision, four minutes ahead');
    const redeemed = await on(-30_000, () => w.redeemed(host, locationOf(approved).searchParams.get('code') as string));
    assert.equal(redeemed.status, 200, `the redemption, half a minute behind: ${JSON.stringify(redeemed.body)}`);
    const ahead = await on(3_600_000, () => w.token({ grant_type: 'refresh_token', refresh_token: (redeemed.body as Tokens).refresh_token, client_id: host.clientId }));
    assert.equal(ahead.status, 200, 'a renewal, an hour ahead');
    const behind = await on(-3_600_000, () => w.token({ grant_type: 'refresh_token', refresh_token: (ahead.body as Tokens).refresh_token, client_id: host.clientId }));
    assert.equal(behind.status, 200, 'the next renewal, an hour behind');
    const [flow] = await w.h.scratch.sql<Array<{ ordered: boolean }>>`
        SELECT returned_at >= created_at AND signed_in_at >= returned_at AND decided_at >= signed_in_at AS ordered FROM core.oauth_authorizations WHERE client_id = ${host.clientId}`;
    const [renewal] = await w.h.scratch.sql<Array<{ ordered: boolean }>>`
        SELECT f.renewed_at >= f.created_at AND bool_and(t.consumed_at IS NULL OR t.consumed_at >= t.created_at) AS ordered
        FROM core.oauth_refresh_families f JOIN core.oauth_refresh_tokens t USING (refresh_family_id) WHERE f.subject = ${subject} GROUP BY f.renewed_at, f.created_at`;
    assert.deepEqual([flow?.ordered, renewal?.ordered], [true, true]);
});

test('a redemption on a replica whose clock runs two seconds behind the one that approved is taken, its code consumed no earlier than its approval', async () => {
    const subject = 'skew-TEST';
    const host = w.host();
    const code = (await w.authorized(host, subject)).searchParams.get('code') as string;
    w.h.clock.advance(-2_000);
    try {
        const redeemed = await w.redeemed(host, code);
        assert.equal(redeemed.status, 200, JSON.stringify(redeemed.body));
        const [row] = await w.h.scratch.sql<Array<{ ordered: boolean }>>`SELECT consumed_at >= created_at AS ordered FROM core.oauth_codes WHERE code_hash = ${bearerSecretHash(code)}`;
        assert.equal(row?.ordered, true);
    } finally {
        w.h.clock.advance(2_000);
    }
});

test('no refusal before the person signs in is redirected: an attacker\'s own client document and redirect, with a deliberate error, is 400 at the user agent; so is the provider\'s refusal of an attacker\'s flow; nothing written, the provider not asked', async () => {
    const clientId = `https://${OTHER_HOST}/attacker.json`;
    const phish = `https://${OTHER_HOST}/the-attacker-s-page`;
    w.hosts.paths.set('/attacker.json', { document: clientDocument(clientId, [phish], { client_name: 'TEST attacker' }) });
    const attacker: Host = { clientId, redirectUri: phish, verifier: 'x'.repeat(43), state: 'TEST-phish' };
    const flows = async () => Number((await w.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.oauth_authorizations WHERE client_id = ${clientId}`)[0]?.n);
    const exchanges = w.h.idp.codeExchanges();
    for (const changes of [{ response_type: 'token' }, { code_challenge: undefined }, { scope: 'TEST-other' }, { resource: undefined }] as const) {
        const reply = await w.authorize(authorizationQuery(attacker, changes));
        assert.deepEqual([reply.status, reply.headers.get('location')], [400, null], JSON.stringify(changes));
    }
    assert.equal(await flows(), 0, 'no flow written');
    // The attacker's own valid flow, its provider state taken from the redirect to the provider, then the provider's refusal sent.
    const toProvider = locationOf(await w.authorize(authorizationQuery(attacker)));
    assert.equal(await flows(), 1, 'the control: a valid request writes its flow, and goes to the provider');
    const refused = await w.h.request('GET', `/oauth/callback?state=${toProvider.searchParams.get('state')}&error=access_denied`, { redirect: 'manual' });
    assert.deepEqual([...oauthError(refused), refused.headers.get('location')], [400, 'access_denied', null]);
    assert.equal(w.h.idp.codeExchanges(), exchanges, 'the provider never asked to exchange a code');
    // The attacker's own flow again, a code of no sign-in sent back: the provider refuses it, and that is 400 at the user agent too.
    const again = locationOf(await w.authorize(authorizationQuery(attacker)));
    const refusedCode = await w.h.request('GET', `/oauth/callback?state=${again.searchParams.get('state')}&code=TEST-no-code-of-a-sign-in`, { redirect: 'manual' });
    assert.deepEqual([...oauthError(refusedCode), refusedCode.headers.get('location')], [400, 'access_denied', null]);
});

test('the provider unavailable at its return is 503 to the user agent, the flow\'s state given back: the retry the 503 asks for, the provider back, signs in; the state then taken, never again', async () => {
    const host = w.host();
    const back = new URL(w.h.idp.authorize(locationOf(await w.authorize(authorizationQuery(host))).href, 'unavailable-TEST'));
    // The return handed to the routes whose provider cannot be reached, as the boundary would hand it.
    const unreachable = createAuthorizationServerRoutes({
        ...w.h.authorizationServer, signIn: w.h.idp.signIn(`${w.h.authorizationServer.issuer}/oauth/callback`, 'unreachable'), database: w.h.database, now: w.h.clock.now,
        stateKey: stateKeyOf(testTicketKey()),
    });
    const first = await unreachable.oauthCallback.handle({
        method: 'GET', target: `${back.pathname}${back.search}`, headers: {}, params: {}, query: Object.fromEntries(back.searchParams), fields: null, body: undefined,
        peer: null, address: '127.0.0.1', signal: new AbortController().signal, timeLeft: () => 20_000,
    });
    assert.deepEqual([first.status, (first.body as { code?: string }).code, first.headers?.['retry-after']], [503, 'unavailable', '5']);
    const retry = await w.h.request('GET', `${back.pathname}${back.search}`, { redirect: 'manual' });
    assert.equal(retry.status, 200, 'the retry, the provider back: the consent page');
    const again = await w.h.request('GET', `${back.pathname}${back.search}`, { redirect: 'manual' });
    assert.deepEqual(oauthError(again), [400, 'invalid_request'], 'its state taken: never again');
});
