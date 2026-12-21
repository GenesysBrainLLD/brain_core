// The logout's epoch at the authorization server's door: a sign-in whose provider's return was verified before a kill of its subject
// -- its flow holding no subject yet, which no kill can find -- and written after the kill, its page approved and its code redeemed,
// mints no family. Held here, by gates on the real routes and statements, never by a clock:
//   - THE DOORS, each kill and the same sequence with none;
//   - EVERY ORDER of a flow's three points -- its request, whose INSERT reads its order (a1), the provider's return (a2), the consent and
//     the code's redemption (a3) -- among a logout everywhere's two -- its end at the provider (k1), its revocation's commit (k2): a
//     family lives exactly where the flow began after the kill's commit;
//   - THE LOCK, in both orders: a redemption waiting for a kill reads its epoch, a kill waiting for a redemption closes the family it made;
//   - THE CLOCK, taken by a kill once its waits on its subject's flows and codes are over, another subject's kill finishing meanwhile;
//   - THE READMISSION after a bar; and a kill on a replica whose clock disagrees by minutes.

import { test, type TestContext } from 'node:test';
import { heldWaiters } from '../repositories/testing/waits.ts';
import assert from 'node:assert/strict';
import { PostgresSessionStore } from '../repositories/authenticationSessions.ts';
import { liveEdgeCredential } from '../repositories/edgeCredential.ts';
import { bearerSecretHash } from '../bearer/bearerSecret.ts';
import type { SessionStore, SubjectTransaction } from '../session/ports.ts';
import { createSubjectSessions } from '../session/subjectSessions.ts';
import { at, drive, interleavings, named, point, type Point } from '../session/testing/sequences.ts';
import type { ProviderSignIn, SessionTerminator } from '../../../../packages/auth-server/src/index.ts';
import { authorizationQuery, authorizationWorld, locationOf, type AuthorizationWorld, type Host } from './testing/authorizationWorld.ts';

const KILLS = ['the logout everywhere', 'the closure of a compromise', 'the bar and its readmission'] as const;
type Kill = typeof KILLS[number];
const MINUTE = 60_000;

let made = 0;
const subjectFor = (label: string): string => `TEST-as-${++made}-${label.replace(/\W+/g, '-')}`.slice(0, 120);

/** The server's sign-in at the provider, its first return held once the provider has answered it, until released. */
function holding() {
    let release!: () => void;
    let answer!: () => void;
    const released = new Promise<void>((r) => { release = r; });
    const answered = new Promise<void>((r) => { answer = r; });
    let first = true;
    const signIn = (inner: ProviderSignIn): ProviderSignIn => ({
        authorizationUrl: (request) => inner.authorizationUrl(request),
        async signedIn(code, request) {
            const verified = await inner.signedIn(code, request);
            if (first) {
                first = false;
                answer();
                await released;
            }
            return verified;
        },
    });
    return { signIn, answered, release };
}

/** The kill, as its caller makes it: the account's operation, an operator's, or the honest client's closure at the exchange. */
async function kill(w: AuthorizationWorld, which: Kill | 'no kill', subject: string, now: () => number = w.h.clock.now): Promise<void> {
    const subjects = createSubjectSessions({ store: new PostgresSessionStore(w.h.database.db), terminator: w.h.idp.terminator, now });
    if (which === 'the logout everywhere') await subjects.revokeSubject(subject);
    if (which === 'the bar and its readmission') {
        await subjects.barSubject(subject);
        assert.equal(await subjects.readmitSubject(subject), true);
    }
    if (which === 'the closure of a compromise') await w.h.signIn(subject, { closeCompromise: true });
}

/** Whether a redemption's access token is a live edge credential of the hosted MCP's, and how many families of the subject are open. */
async function granted(w: AuthorizationWorld, subject: string, redeemed: { readonly body: unknown } | null) {
    const accessToken = (redeemed?.body as { access_token?: string } | undefined)?.access_token;
    const live = accessToken !== undefined
        && (await liveEdgeCredential(w.h.database.db, { tokenHash: bearerSecretHash(accessToken), at: w.h.clock.now(), audience: 'edge-mcp' })).length === 1;
    const [families] = await w.h.scratch.sql`SELECT count(*)::int AS n FROM core.oauth_refresh_families WHERE subject = ${subject} AND closed_at IS NULL`;
    return { live, open: families.n as number };
}

for (const which of [...KILLS, 'no kill'] as const) {
    test(`the authorization server's door, ${which}: a provider's return verified before it, written after it, ${which === 'no kill' ? 'mints a family (the control)' : 'mints no family'}`, { timeout: 60_000 }, async (t) => {
        const held = holding();
        const w = await authorizationWorld({ signIn: held.signIn });
        t.after(() => w.close());
        t.after(() => held.release());
        const subject = subjectFor(which);
        const host = w.host();
        const asked = await w.authorize(authorizationQuery(host));
        assert.equal(asked.status, 302);
        const page = w.signedIn(locationOf(asked), subject);
        await held.answered;
        await kill(w, which, subject);
        held.release();
        const signedIn = await page;
        assert.equal(signedIn.status, 200, 'the consent page');
        const { token, cookie } = w.pageOf(signedIn);
        const approved = await w.consent({ consent_token: token, decision: 'approve' }, cookie);
        assert.equal(approved.status, 302, 'the approval');
        const redeemed = await w.redeemed(host, locationOf(approved).searchParams.get('code') as string);
        const { live, open } = await granted(w, subject, redeemed);
        if (which === 'no kill') {
            assert.deepEqual({ status: redeemed.status, live, open }, { status: 200, live: true, open: 1 }, 'the same sequence with no kill mints a family');
            return;
        }
        assert.deepEqual({ status: redeemed.status, error: (redeemed.body as { error?: string }).error, live, open },
            { status: 400, error: 'invalid_grant', live: false, open: 0 }, 'a sign-in the provider admitted before the kill grants nothing after it');
        assert.equal(w.h.answered.at(-1)?.outcome?.refusal, 'begun_before_kill');
    });
}

/** A flow of `host` for `subject`, its three points each behind its gate: its request, the provider's return, the consent and the redemption. */
function gatedFlow(w: AuthorizationWorld, host: Host, subject: string, points: { readonly a1: Point; readonly a2: Point; readonly a3: Point }) {
    return (async () => {
        const asked = await at(points.a1, () => w.authorize(authorizationQuery(host)));
        if (asked.status !== 302) return { step: 'authorize', status: asked.status, redeemed: null };
        const page = await at(points.a2, () => w.signedIn(locationOf(asked), subject));
        return at(points.a3, async () => {
            if (page.status !== 200) return { step: 'return', status: page.status, redeemed: null };
            const { token, cookie } = w.pageOf(page);
            const approved = await w.consent({ consent_token: token, decision: 'approve' }, cookie);
            if (approved.status !== 302) return { step: 'consent', status: approved.status, redeemed: null };
            const redeemed = await w.redeemed(host, locationOf(approved).searchParams.get('code') as string);
            return { step: 'redemption', status: redeemed.status, redeemed };
        });
    })();
}

type Name = 'a1' | 'a2' | 'a3' | 'k1' | 'k2';
const RACES = interleavings<Name>(['a1', 'a2', 'a3'], ['k1', 'k2']);
const earlier = (sequence: readonly Name[], x: Name, y: Name): boolean => sequence.indexOf(x) < sequence.indexOf(y);

test('every order of a flow and a logout everywhere: a family lives exactly where the flow began after the kill\'s commit -- the epoch refuses one begun before, whatever the provider said, and the kill closes one minted before it', { timeout: 300_000 }, async (t) => {
    assert.equal(RACES.length, 10);
    const w = await authorizationWorld();
    t.after(() => w.close());
    const real = new PostgresSessionStore(w.h.database.db);
    const results: Record<string, string> = {};
    const wanted: Record<string, string> = {};
    for (const sequence of RACES) {
        const subject = subjectFor(named(sequence));
        const points: Record<Name, Point> = { a1: point(), a2: point(), a3: point(), k1: point(), k2: point() };
        const killStore: SessionStore = {
            resolve: (proof) => real.resolve(proof), revoke: (proof) => real.revoke(proof), rotateKey: (proof, next, until) => real.rotateKey(proof, next, until),
            readmit: (s) => real.readmit(s), holdsKey: (s, thumbprint) => real.holdsKey(s, thumbprint), logoutOrder: () => real.logoutOrder(),
            forSubject: (s, lock, work) => at(points.k2, () => real.forSubject(s, lock, work)),
        };
        const terminator: SessionTerminator = { endSessions: (s, options) => at(points.k1, () => w.h.idp.terminator.endSessions(s, options)) };
        const flow = gatedFlow(w, w.host(), subject, points);
        const killed = createSubjectSessions({ store: killStore, terminator, now: w.h.clock.now }).revokeSubject(subject);
        await drive(sequence, points, { a1: flow, a2: flow, a3: flow, k1: killed, k2: killed });
        await killed;
        const ended = await flow;
        const { live, open } = await granted(w, subject, ended.redeemed);
        results[named(sequence)] = live && open === 1 ? 'live' : `${ended.step} ${ended.status}, no family live`;
        wanted[named(sequence)] = earlier(sequence, 'k2', 'a1') ? 'live'
            // A flow signed in before the kill's commit and decided after it is deleted by the kill: its consent finds no flow.
            : earlier(sequence, 'a2', 'k2') && earlier(sequence, 'k2', 'a3') ? 'consent 400, no family live'
            : earlier(sequence, 'k2', 'a3') ? 'redemption 400, no family live'
            : 'redemption 200, no family live';
    }
    assert.deepEqual(results, wanted);
});

/** A store whose next transaction under `lock` stops after `step`, holding the subject's lock, until released. */
function stopping(real: SessionStore) {
    let next: { readonly lock: 'mint' | 'revoke'; readonly step: keyof SubjectTransaction; readonly arrived: Point; readonly held: Point } | null = null;
    const store: SessionStore = {
        resolve: (proof) => real.resolve(proof), revoke: (proof) => real.revoke(proof), rotateKey: (proof, nextKey, until) => real.rotateKey(proof, nextKey, until),
        readmit: (s) => real.readmit(s), holdsKey: (s, thumbprint) => real.holdsKey(s, thumbprint), logoutOrder: () => real.logoutOrder(),
        forSubject: (s, lock, work) => {
            const pause = next !== null && next.lock === lock ? next : null;
            if (pause !== null) next = null;
            return real.forSubject(s, lock, (tx) => work(pause === null ? tx : new Proxy(tx, {
                get(target, prop, receiver) {
                    const value: unknown = Reflect.get(target, prop, receiver);
                    if (typeof value !== 'function') return value;
                    if (prop !== pause.step) return value.bind(target);
                    return async (...args: unknown[]) => {
                        const result: unknown = await value.apply(target, args);
                        pause.arrived.end();
                        await pause.held.opened;
                        return result;
                    };
                },
            })));
        },
    };
    return {
        store,
        stopNext(lock: 'mint' | 'revoke', step: keyof SubjectTransaction) {
            const pause = { lock, step, arrived: point(), held: point() };
            next = pause;
            return { arrived: pause.arrived.ended, release: () => pause.held.open() };
        },
    };
}

/** Whether a backend of the harness's database waits for an advisory lock another holds: a transaction of a subject's sessions waiting for another. */
async function waitsForASubjectLock(w: AuthorizationWorld): Promise<boolean> {
    return (await heldWaiters(w.h.scratch.sql, w.h.scratch.name)).some((x) => x.locktype === 'advisory');
}

async function meeting(t: TestContext, w: AuthorizationWorld, done: Promise<unknown>): Promise<'finished' | 'waited' | 'stuck'> {
    let settled = false;
    done.then(() => { settled = true; }, () => { settled = true; });
    for (const deadline = Date.now() + 10_000; ;) {
        if (settled) return 'finished';
        if (await waitsForASubjectLock(w)) return 'waited';
        if (Date.now() > deadline || t.signal.aborted) return 'stuck';
        await new Promise((r) => setTimeout(r, 5));
    }
}

/** A flow of `subject` up to its code, approved: what is left is the redemption. */
async function approvedCode(w: AuthorizationWorld, host: Host, subject: string): Promise<string> {
    return (await w.authorized(host, subject)).searchParams.get('code') as string;
}

test('the lock, a kill first: a flow begun before a logout everywhere, signed in and approved while the kill holds the subject\'s lock past its raise, its redemption waits for the kill and then reads its epoch -- no family', { timeout: 60_000 }, async (t) => {
    const w = await authorizationWorld();
    t.after(() => w.close());
    const subject = subjectFor('kill holds the lock');
    const host = w.host();
    const asked = await w.authorize(authorizationQuery(host));
    const stopper = stopping(new PostgresSessionStore(w.h.database.db));
    const stopped = stopper.stopNext('revoke', 'closeFamilies');
    const killed = createSubjectSessions({ store: stopper.store, terminator: w.h.idp.terminator, now: w.h.clock.now }).revokeSubject(subject);
    await stopped.arrived;
    // The kill holds the lock, its flows and codes ended and its epoch raised, not committed: the flow is signed in and approved now, which
    // takes no subject's lock; its redemption reads its code, asks the provider, and waits.
    const { token, cookie } = w.pageOf(await w.signedIn(locationOf(asked), subject));
    const approved = await w.consent({ consent_token: token, decision: 'approve' }, cookie);
    assert.equal(approved.status, 302);
    const redeemed = w.redeemed(host, locationOf(approved).searchParams.get('code') as string);
    assert.equal(await meeting(t, w, redeemed), 'waited', 'the redemption waits for the kill');
    stopped.release();
    await killed;
    const reply = await redeemed;
    assert.deepEqual([reply.status, (reply.body as { error?: string }).error, w.h.answered.at(-1)?.outcome?.refusal], [400, 'invalid_grant', 'begun_before_kill']);
    assert.deepEqual(await granted(w, subject, reply), { live: false, open: 0 });
});

test('the lock, a redemption first: a logout everywhere waits for a redemption that holds the subject\'s lock, and closes the family it made', { timeout: 60_000 }, async (t) => {
    const holder: { store?: SessionStore } = {};
    const w = await authorizationWorld({ store: { forSubject: (s, lock, work) => (holder.store as SessionStore).forSubject(s, lock, work) } });
    t.after(() => w.close());
    const mintStopper = stopping(new PostgresSessionStore(w.h.database.db));
    holder.store = mintStopper.store;
    const subject = subjectFor('redemption holds the lock');
    const host = w.host();
    const code = await approvedCode(w, host, subject);
    const stopped = mintStopper.stopNext('mint', 'issueHostCredential');
    const redeemed = w.redeemed(host, code);
    await stopped.arrived;
    const killed = createSubjectSessions({ store: new PostgresSessionStore(w.h.database.db), terminator: w.h.idp.terminator, now: w.h.clock.now }).revokeSubject(subject);
    assert.equal(await meeting(t, w, killed), 'waited', 'the kill waits for the redemption');
    stopped.release();
    const reply = await redeemed;
    assert.equal(reply.status, 200, 'the redemption, first, minted');
    await killed;
    assert.deepEqual(await granted(w, subject, reply), { live: false, open: 0 }, 'the kill closed the family it made');
});

/**
 * Polls, as the suites poll pg_stat_activity, until `done` settles -- 'finished' -- or a backend not among `known` waits for a row's lock
 * or its holder's transaction -- 'waited', with its pid --; 'stuck' at the suite's bound, which only ends a run that met neither.
 */
async function rowMeeting(t: TestContext, w: AuthorizationWorld, done: Promise<unknown>, known: ReadonlySet<number> = new Set())
    : Promise<{ readonly outcome: 'finished' | 'waited' | 'stuck'; readonly pid: number | null }> {
    let settled = false;
    done.then(() => { settled = true; }, () => { settled = true; });
    for (const deadline = Date.now() + 10_000; ;) {
        if (settled) return { outcome: 'finished', pid: null };
        const waiting = (await heldWaiters(w.h.scratch.sql, w.h.scratch.name)).find((row) => ['transactionid', 'tuple'].includes(row.event) && !known.has(row.pid));
        if (waiting !== undefined) return { outcome: 'waited', pid: waiting.pid };
        if (Date.now() > deadline || t.signal.aborted) return { outcome: 'stuck', pid: null };
        await new Promise((r) => setTimeout(r, 5));
    }
}

// @lesson: a kill takes the logout clock only once it has deleted its subject's flows, waiting on each a decision in flight holds: a
// clock taken first would be held meanwhile, and every kill of every other subject behind it.

test('the clock, a kill waiting on a flow a decision holds: the kill takes the logout clock only once that wait is over, so that a logout everywhere of another subject finishes meanwhile; the flow ended once the decision lets go', { timeout: 60_000 }, async (t) => {
    const w = await authorizationWorld();
    t.after(() => w.close());
    const subject = subjectFor('kill waits on a flow');
    const other = subjectFor('another subject');
    const host = w.host();
    const asked = await w.authorize(authorizationQuery(host));
    assert.equal((await w.signedIn(locationOf(asked), subject)).status, 200, 'the flow signed in, at its consent page');
    // A decision in flight on the flow, stood for by its row's lock, held: the kill's first statement waits on it.
    const held = point();
    const locked = point();
    const decision = w.h.scratch.sql.begin(async (sql) => {
        await sql`SELECT 1 FROM core.oauth_authorizations WHERE subject = ${subject} AND decided_at IS NULL FOR UPDATE`;
        locked.end();
        await held.opened;
    });
    await locked.ended;
    const clock = async (): Promise<number> => Number((await w.h.scratch.sql`SELECT coalesce((SELECT value FROM core.logout_clock), 0)::text AS v`)[0]?.v);
    const before = await clock();
    const subjects = createSubjectSessions({ store: new PostgresSessionStore(w.h.database.db), terminator: w.h.idp.terminator, now: w.h.clock.now });
    const killed = subjects.revokeSubject(subject);
    const waiting = await rowMeeting(t, w, killed);
    assert.equal(waiting.outcome, 'waited', 'the kill waits on the flow the decision holds');
    const killedOther = subjects.revokeSubject(other);
    assert.equal((await rowMeeting(t, w, killedOther, new Set([waiting.pid ?? -1]))).outcome, 'finished', 'the kill of another subject waits behind nothing of the first');
    held.open();
    await decision;
    await killed;
    const [{ n }] = await w.h.scratch.sql`SELECT count(*)::int AS n FROM core.oauth_authorizations WHERE subject = ${subject}`;
    assert.deepEqual([n, await clock() - before], [0, 2], 'the flow ended by its kill, and the clock moved once by each kill');
});

// @lesson: a kill's second statement deletes its subject's codes not redeemed, by their index, before it takes the logout clock: a clock
// taken first would be held while the delete waits on a writer of a code, or reads the codes of every subject, and every kill of every
// other subject behind it.

test('the clock, a kill whose delete of its codes waits: the kill takes the logout clock only once that delete is over, so that a logout everywhere of another subject finishes meanwhile; the code ended once the hold lets go', { timeout: 60_000 }, async (t) => {
    const w = await authorizationWorld();
    t.after(() => w.close());
    const subject = subjectFor('kill waits on a code');
    const other = subjectFor('another subject');
    await approvedCode(w, w.host(), subject);
    // The delete's time, stood for by its code's row's lock, held: the kill's statement of the codes waits on it, as on any writer of a
    // code of its subject, and as long as a scan of the codes takes.
    const held = point();
    const locked = point();
    const hold = w.h.scratch.sql.begin(async (sql) => {
        await sql`SELECT 1 FROM core.oauth_codes WHERE subject = ${subject} AND consumed_at IS NULL FOR UPDATE`;
        locked.end();
        await held.opened;
    });
    await locked.ended;
    const clock = async (): Promise<number> => Number((await w.h.scratch.sql`SELECT coalesce((SELECT value FROM core.logout_clock), 0)::text AS v`)[0]?.v);
    const before = await clock();
    const subjects = createSubjectSessions({ store: new PostgresSessionStore(w.h.database.db), terminator: w.h.idp.terminator, now: w.h.clock.now });
    const killed = subjects.revokeSubject(subject);
    const waiting = await rowMeeting(t, w, killed);
    assert.equal(waiting.outcome, 'waited', 'the kill waits on the code the hold keeps');
    const killedOther = subjects.revokeSubject(other);
    assert.equal((await rowMeeting(t, w, killedOther, new Set([waiting.pid ?? -1]))).outcome, 'finished', 'the kill of another subject waits behind nothing of the first\'s codes');
    held.open();
    await hold;
    await killed;
    const [{ n }] = await w.h.scratch.sql`SELECT count(*)::int AS n FROM core.oauth_codes WHERE subject = ${subject}`;
    assert.deepEqual([n, await clock() - before], [0, 2], 'the code ended by its kill, and the clock moved once by each kill');
});

type BarName = 'a1' | 'a2' | 'a3' | 'k2' | 'r';

test('the readmission after a bar: a flow begun before the bar is refused after the readmission as before it; one begun after the bar mints once the subject is readmitted', { timeout: 300_000 }, async (t) => {
    const w = await authorizationWorld();
    t.after(() => w.close());
    const real = new PostgresSessionStore(w.h.database.db);
    const operator = createSubjectSessions({ store: real, terminator: w.h.idp.terminator, now: w.h.clock.now });
    const results: Record<string, string> = {};
    const SEQUENCES: BarName[][] = [['a1', 'a2', 'k2', 'r', 'a3'], ['a1', 'k2', 'r', 'a2', 'a3'], ['k2', 'a1', 'a2', 'r', 'a3'], ['k2', 'r', 'a1', 'a2', 'a3'], ['k2', 'a1', 'a2', 'a3', 'r']];
    for (const sequence of SEQUENCES) {
        const subject = subjectFor(`bar ${named(sequence)}`);
        const points: Record<BarName, Point> = { a1: point(), a2: point(), a3: point(), k2: point(), r: point() };
        const flow = gatedFlow(w, w.host(), subject, points);
        const barred = at(points.k2, () => operator.barSubject(subject)).then(() => at(points.r, () => operator.readmitSubject(subject)));
        await drive(sequence, points, { a1: flow, a2: flow, a3: flow, k2: barred, r: barred });
        await barred;
        const ended = await flow;
        const { live } = await granted(w, subject, ended.redeemed);
        results[named(sequence)] = live ? 'live' : `${ended.step} ${ended.status}${ended.step === 'redemption' ? ` ${String(w.h.answered.at(-1)?.outcome?.refusal)}` : ''}`;
    }
    assert.deepEqual(results, {
        'a1 a2 k2 r a3': 'consent 400', 'a1 k2 r a2 a3': 'redemption 400 begun_before_kill',
        'k2 a1 a2 r a3': 'live', 'k2 r a1 a2 a3': 'live', 'k2 a1 a2 a3 r': 'redemption 400 subject_barred',
    });
});

test('a kill on a replica whose clock disagrees by minutes: a flow begun before it grants nothing, one begun after it mints -- the verdicts of no clock', { timeout: 120_000 }, async (t) => {
    const w = await authorizationWorld();
    t.after(() => w.close());
    for (const skew of [-10 * MINUTE, 10 * MINUTE]) {
        const subject = subjectFor(`clock ${skew}`);
        // The flow's request before the kill, its return and its consent after it.
        const before = w.host();
        const asked = await w.authorize(authorizationQuery(before));
        await kill(w, 'the logout everywhere', subject, () => w.h.clock.now() + skew);
        const { token, cookie } = w.pageOf(await w.signedIn(locationOf(asked), subject));
        const approved = await w.consent({ consent_token: token, decision: 'approve' }, cookie);
        const refused = await w.redeemed(before, locationOf(approved).searchParams.get('code') as string);
        assert.deepEqual([refused.status, w.h.answered.at(-1)?.outcome?.refusal], [400, 'begun_before_kill'], `the kill ${skew / MINUTE} min off: the flow begun before it`);
        const after = w.host();
        const minted = await w.redeemed(after, await approvedCode(w, after, subject));
        assert.equal(minted.status, 200, `the kill ${skew / MINUTE} min off: a flow begun after it mints`);
    }
});
