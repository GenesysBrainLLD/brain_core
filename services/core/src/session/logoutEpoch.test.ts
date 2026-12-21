// The logout's epoch at the exchange's door: a sign-in the provider admitted before a kill of its subject, and written after it,
// mints nothing; one begun after it mints. Each kill in turn -- the logout everywhere, the closure of a compromise, the bar and its
// readmission --, each sequence held by gates on the real statements and the port's own verifier and terminator in front of the
// provider's double (testing/identityProvider.ts), never by a clock:
//   - THE DOORS, each kill and the same sequence with none;
//   - EVERY ORDER of an exchange's three points -- its order read (a1), the provider asked (a2), its mint (a3) -- among a logout
//     everywhere's two -- its end at the provider (k1), its revocation's commit (k2) --, with a token of before the kill: never a live
//     session; and with a sign-in made again after k1, wherever it can be asked: live exactly where its order came after k2;
//   - THE LOCK, in both orders, on held transactions: a mint waiting for a kill reads its epoch, a kill waiting for a mint revokes it;
//   - THE BAR and its readmission, and THE CLOSURE on both sides of it; and replicas whose clocks disagree by minutes.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import type { SessionTerminator, TokenVerifier } from '../../../../packages/auth-server/src/index.ts';
import { PostgresSessionStore } from '../repositories/authenticationSessions.ts';
import { createScratchDatabase, type ScratchDatabase } from '../repositories/testing/scratchDatabase.ts';
import { createSessionMint, type Minted } from './mint.ts';
import type { SessionStore, SubjectTransaction } from './ports.ts';
import { createSessionReader } from './sessions.ts';
import { createSubjectSessions } from './subjectSessions.ts';
import { boundClient, type BoundClient } from './testing/boundClient.ts';
import { identityProvider, type IdentityProvider } from './testing/identityProvider.ts';
import { at, drive, interleavings, named, point, type Point } from './testing/sequences.ts';
import { heldWaiters } from '../repositories/testing/waits.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase(); });
after(async () => { await s?.drop(); });

/** The instant every test starts at, on the layer's clock; the provider's tokens are on the system's. */
const START = Date.UTC(2026, 10, 12, 9, 0, 0);
const MINUTE = 60_000;

/** The honest client, whose tokens commit to its key; a closure takes another, new. */
const CLIENT = boundClient();
const COMMITTED = { claims: { nonce: CLIENT.nonce } };

let made = 0;
/** A subject of its own for each sequence, so that no two share a row. */
const subjectFor = (label: string): string => `TEST-epoch-${++made}-${label.replace(/\W+/g, '-')}`.slice(0, 120);

/** A verifier whose first admission, once the provider has answered it, waits until released: an exchange the provider admitted, not written yet. */
function holding(inner: TokenVerifier) {
    let release!: () => void;
    let answer!: () => void;
    const released = new Promise<void>((r) => { release = r; });
    const answered = new Promise<void>((r) => { answer = r; });
    let first = true;
    const verifier: TokenVerifier = {
        verify: (token) => inner.verify(token),
        async admit(token, options) {
            const verified = await inner.admit(token, options);
            if (first) {
                first = false;
                answer();
                await released;
            }
            return verified;
        },
    };
    return { verifier, answered, release };
}

/** The layer over the scratch database: a mint through `verifier`, the subject's operations, the reads, one clock. */
function layer(idp: IdentityProvider, verifier: TokenVerifier, now: () => number = () => START, store: SessionStore = new PostgresSessionStore(s.db)) {
    const mint = createSessionMint({ verifier, terminator: idp.terminator, store, now });
    const reader = createSessionReader({ store: new PostgresSessionStore(s.db), now: () => START });
    return {
        mint: (token: string, client: BoundClient = CLIENT, closeCompromise = false) => mint.mint(token, { binding: client.binding, closeCompromise }),
        subjects: createSubjectSessions({ store, terminator: idp.terminator, now }),
        async live(result: Minted, client: BoundClient = CLIENT): Promise<boolean> {
            if (!result.ok) return false;
            return (await reader.resolve(result.token, client.thumbprint)).ok;
        },
    };
}

/** What a mint came to, once every kill has run: live, minted and revoked since, or its refusal. */
async function verdict(l: ReturnType<typeof layer>, result: Minted): Promise<string> {
    if (!result.ok) return result.reason;
    return await l.live(result) ? 'live' : 'minted, revoked';
}

/**
 * A verifier whose provider's question is a point of a sequence: the exchange's own step before it -- its order read, in the
 * `beforeAsking` the port calls once the token is verified -- runs first, then the gate, then the port's verification and its
 * question, with the token `fresh` gives when a person has signed in again since.
 */
function askingAt(inner: TokenVerifier, asked: Point, fresh: () => string | null = () => null): TokenVerifier {
    return {
        verify: (token) => inner.verify(token),
        async admit(token, options) {
            // The exchange hands its step, or the order it reads is not before the provider's question this gate stands for.
            assert.equal(typeof options?.beforeAsking, 'function', 'the exchange hands the port its step');
            await options?.beforeAsking?.();
            return at(asked, () => inner.admit(fresh() ?? token, options?.signal === undefined ? {} : { signal: options.signal }));
        },
    };
}

const KILLS = ['the logout everywhere', 'the closure of a compromise', 'the bar and its readmission'] as const;
type Kill = typeof KILLS[number];

/** The kill, as its caller makes it: an operator's or the account's operation, or the honest client's closure with a new key. */
async function kill(idp: IdentityProvider, which: Kill | 'no kill', subject: string): Promise<void> {
    const plain = layer(idp, idp.verifier);
    if (which === 'the logout everywhere') await plain.subjects.revokeSubject(subject);
    if (which === 'the bar and its readmission') {
        await plain.subjects.barSubject(subject);
        assert.equal(await plain.subjects.readmitSubject(subject), true);
    }
    if (which === 'the closure of a compromise') {
        const honest = boundClient();
        const closing = await plain.mint(await idp.token(subject, { claims: { nonce: honest.nonce } }), honest, true);
        assert.ok(closing.ok, `the closure minted: ${closing.ok ? '' : closing.reason}`);
    }
}

for (const which of [...KILLS, 'no kill'] as const) {
    test(`the exchange's door, ${which}: a sign-in the provider admitted before it, written after it, ${which === 'no kill' ? 'mints (the control)' : 'mints nothing'}`, { timeout: 60_000 }, async () => {
        const idp = await identityProvider(COMMITTED);
        const subject = subjectFor(which);
        const held = holding(idp.verifier);
        const late = layer(idp, held.verifier);
        const pending = late.mint(await idp.token(subject));
        await held.answered;
        await kill(idp, which, subject);
        held.release();
        const result = await pending;
        if (which === 'no kill') {
            assert.ok(result.ok && await late.live(result), 'the same sequence with no kill mints a live session');
            return;
        }
        assert.deepEqual(result.ok ? { ok: true, live: await late.live(result) } : result, { ok: false, reason: 'begun_before_kill' },
            'a sign-in the provider admitted before the kill mints nothing after it');
    });
}

type Name = 'a1' | 'a2' | 'a3' | 'k1' | 'k2';

/**
 * An exchange of `subject` and a logout everywhere of it, each point behind its gate: the exchange's order read (a1), the provider
 * asked (a2), its mint's transaction (a3); the kill's end at the provider (k1), its transaction (k2). `fresh` is the token the
 * provider is asked with when a sign-in is made again after k1: the person's new sign-in at the provider.
 */
function gatedRace(idp: IdentityProvider, subject: string, token: string, fresh: () => string | null) {
    const points: Record<Name, Point> = { a1: point(), a2: point(), a3: point(), k1: point(), k2: point() };
    const real = new PostgresSessionStore(s.db);
    const attemptStore: SessionStore = {
        resolve: (proof) => real.resolve(proof), revoke: (proof) => real.revoke(proof), rotateKey: (proof, next, until) => real.rotateKey(proof, next, until),
        readmit: (subj) => real.readmit(subj), holdsKey: (subj, thumbprint) => real.holdsKey(subj, thumbprint),
        logoutOrder: () => at(points.a1, () => real.logoutOrder()),
        forSubject: (subj, lock, work) => at(points.a3, () => real.forSubject(subj, lock, work)),
    };
    const verifier = askingAt(idp.verifier, points.a2, fresh);
    const killStore: SessionStore = { ...attemptStore, logoutOrder: () => real.logoutOrder(), forSubject: (subj, lock, work) => at(points.k2, () => real.forSubject(subj, lock, work)) };
    const terminator: SessionTerminator = { endSessions: (subj, options) => at(points.k1, () => idp.terminator.endSessions(subj, options)) };
    const attempt = createSessionMint({ verifier, terminator: idp.terminator, store: attemptStore, now: () => START }).mint(token, { binding: CLIENT.binding });
    const killed = createSubjectSessions({ store: killStore, terminator, now: () => START }).revokeSubject(subject);
    const sides: Record<Name, Promise<unknown>> = { a1: attempt, a2: attempt, a3: attempt, k1: killed, k2: killed };
    return { points, sides, attempt, killed };
}

const RACES = interleavings<Name>(['a1', 'a2', 'a3'], ['k1', 'k2']);
const earlier = (sequence: readonly Name[], x: Name, y: Name): boolean => sequence.indexOf(x) < sequence.indexOf(y);

test('every order of an exchange and a logout everywhere, a token of before the kill: never a live session after it -- the provider refuses it, the epoch does, or the kill revokes it', { timeout: 120_000 }, async () => {
    assert.equal(RACES.length, 10, 'C(5, 2) orders');
    const idp = await identityProvider(COMMITTED);
    const l = layer(idp, idp.verifier);
    const results: Record<string, string> = {};
    const wanted: Record<string, string> = {};
    for (const sequence of RACES) {
        const subject = subjectFor(named(sequence));
        const race = gatedRace(idp, subject, await idp.token(subject), () => null);
        await drive(sequence, race.points, race.sides);
        await race.killed;
        results[named(sequence)] = await verdict(l, await race.attempt);
        // The provider asked after its end refuses the token; asked before, the epoch refuses a mint after the kill's commit, and the kill
        // revokes one before it.
        wanted[named(sequence)] = earlier(sequence, 'k1', 'a2') ? 'subject_not_admitted' : earlier(sequence, 'k2', 'a3') ? 'begun_before_kill' : 'minted, revoked';
    }
    assert.deepEqual(results, wanted);
    assert.ok(Object.values(results).includes('begun_before_kill') && Object.values(results).includes('minted, revoked') && Object.values(results).includes('subject_not_admitted'),
        'each of the three ends is met');
});

test('every order where a person signs in again after the kill\'s end at the provider: live exactly where the exchange read its order after the kill\'s commit -- a sign-in truly new mints', { timeout: 120_000 }, async () => {
    const idp = await identityProvider(COMMITTED);
    const l = layer(idp, idp.verifier);
    const results: Record<string, string> = {};
    const wanted: Record<string, string> = {};
    for (const sequence of RACES.filter((q) => earlier(q, 'k1', 'a2'))) {
        const subject = subjectFor(`again ${named(sequence)}`);
        let fresh: string | null = null;
        const race = gatedRace(idp, subject, await idp.token(subject), () => fresh);
        // The person signs in again once the provider has ended the old sessions, before the exchange asks it.
        await drive(sequence, race.points, race.sides, async (name) => { if (name === 'a2') fresh = await idp.token(subject); });
        await race.killed;
        results[named(sequence)] = await verdict(l, await race.attempt);
        wanted[named(sequence)] = earlier(sequence, 'k2', 'a1') ? 'live' : earlier(sequence, 'k2', 'a3') ? 'begun_before_kill' : 'minted, revoked';
    }
    assert.equal(Object.keys(results).length, 7);
    assert.deepEqual(results, wanted);
    assert.equal(Object.values(results).filter((v) => v === 'live').length, 1, 'the one order whose exchange began after the kill');
});

/** A store whose first transaction under `lock` stops after `step`, holding what it took, until released. */
function pausing(real: SessionStore, lock: 'mint' | 'revoke', step: keyof SubjectTransaction) {
    const held = point();
    const arrived = point();
    let first = true;
    const store: SessionStore = {
        resolve: (proof) => real.resolve(proof), revoke: (proof) => real.revoke(proof), rotateKey: (proof, next, until) => real.rotateKey(proof, next, until),
        readmit: (subject) => real.readmit(subject), holdsKey: (subject, thumbprint) => real.holdsKey(subject, thumbprint), logoutOrder: () => real.logoutOrder(),
        forSubject: (subject, l, work) => real.forSubject(subject, l, (tx) => work(l !== lock || !first ? tx : new Proxy(tx, {
            get(target, prop, receiver) {
                const value: unknown = Reflect.get(target, prop, receiver);
                if (typeof value !== 'function') return value;
                if (prop !== step) return value.bind(target);
                return async (...args: unknown[]) => {
                    const result: unknown = await value.apply(target, args);
                    if (first) {
                        first = false;
                        arrived.end();
                        await held.opened;
                    }
                    return result;
                };
            },
        }))),
    };
    return { store, arrived: arrived.ended, release: () => held.open() };
}

/** Whether a backend of the scratch database waits for the subject's lock, held by a backend that blocks it. */
async function waitsForTheSubjectLock(): Promise<boolean> {
    return (await heldWaiters(s.sql, s.name)).some((w) => w.locktype === 'advisory');
}

/** What an operation started beside a held transaction does: it finishes, or it waits for the subject's lock the held one holds. */
async function meeting(t: TestContext, done: Promise<unknown>): Promise<'finished' | 'waited' | 'stuck'> {
    let settled = false;
    done.then(() => { settled = true; }, () => { settled = true; });
    for (const deadline = Date.now() + 10_000; ;) {
        if (settled) return 'finished';
        if (await waitsForTheSubjectLock()) return 'waited';
        if (Date.now() > deadline || t.signal.aborted) return 'stuck';
        await new Promise((r) => setTimeout(r, 5));
    }
}

test('the lock, a kill first: a mint the provider admitted waits for a logout everywhere that holds the subject\'s lock, and then reads its epoch -- nothing minted', { timeout: 60_000 }, async (t) => {
    const idp = await identityProvider(COMMITTED);
    const subject = subjectFor('kill holds the lock');
    const held = holding(idp.verifier);
    const late = layer(idp, held.verifier);
    const pending = late.mint(await idp.token(subject));
    await held.answered;
    // The logout everywhere, stopped behind its exclusive lock once it has raised the epoch, its transaction open.
    const stopped = pausing(new PostgresSessionStore(s.db), 'revoke', 'closeFamilies');
    const killed = layer(idp, idp.verifier, () => START, stopped.store).subjects.revokeSubject(subject);
    await stopped.arrived;
    held.release();
    assert.equal(await meeting(t, pending), 'waited', 'the mint waits for the kill');
    stopped.release();
    await killed;
    assert.deepEqual(await pending, { ok: false, reason: 'begun_before_kill' });
});

test('the lock, a mint first: a logout everywhere waits for a mint that holds the subject\'s lock past its read, and revokes the session it inserted', { timeout: 60_000 }, async (t) => {
    const idp = await identityProvider(COMMITTED);
    const subject = subjectFor('mint holds the lock');
    const stopped = pausing(new PostgresSessionStore(s.db), 'mint', 'standing');
    const l = layer(idp, idp.verifier, () => START, stopped.store);
    const pending = l.mint(await idp.token(subject));
    await stopped.arrived;
    const killed = layer(idp, idp.verifier).subjects.revokeSubject(subject);
    assert.equal(await meeting(t, killed), 'waited', 'the kill waits for the mint');
    stopped.release();
    const result = await pending;
    assert.ok(result.ok, 'the mint read its epoch before the kill and inserted');
    assert.equal((await killed).revoked, 1, 'the kill revoked the session the mint inserted');
    assert.equal(await verdict(l, result), 'minted, revoked');
});

test('the epoch raised after the provider\'s end: an exchange the provider admitted while a logout everywhere waits for its end there, minted once the kill has committed, is refused -- its order read before the raise', { timeout: 60_000 }, async () => {
    const idp = await identityProvider(COMMITTED);
    const subject = subjectFor('raise after the end');
    const real = new PostgresSessionStore(s.db);
    // The kill, held at its end at the provider, once it has done whatever it does before it.
    const atTheEnd = point();
    const ending = point();
    const terminator: SessionTerminator = {
        async endSessions(subj, options) {
            atTheEnd.end();
            await ending.opened;
            return idp.terminator.endSessions(subj, options);
        },
    };
    const killed = createSubjectSessions({ store: real, terminator, now: () => START }).revokeSubject(subject);
    await atTheEnd.ended;
    // The exchange reads its order and is admitted by the provider, whose sessions are not ended yet; its mint held at its transaction.
    const atTheMint = point();
    const minting = point();
    const store: SessionStore = {
        resolve: (proof) => real.resolve(proof), revoke: (proof) => real.revoke(proof), rotateKey: (proof, next, until) => real.rotateKey(proof, next, until),
        readmit: (subj) => real.readmit(subj), holdsKey: (subj, thumbprint) => real.holdsKey(subj, thumbprint), logoutOrder: () => real.logoutOrder(),
        async forSubject(subj, lock, work) {
            atTheMint.end();
            await minting.opened;
            return real.forSubject(subj, lock, work);
        },
    };
    const attempt = createSessionMint({ verifier: idp.verifier, terminator: idp.terminator, store, now: () => START }).mint(await idp.token(subject), { binding: CLIENT.binding });
    await atTheMint.ended;
    ending.open();
    await killed;
    minting.open();
    assert.deepEqual(await attempt, { ok: false, reason: 'begun_before_kill' }, 'admitted before the provider\'s end, its order before the raise that came after it');
});

type BarName = 'a1' | 'a2' | 'a3' | 'k2' | 'r';

test('the readmission after a bar: an exchange begun before the bar is refused after the readmission as before it; one begun after the bar mints once the subject is readmitted', { timeout: 60_000 }, async () => {
    const idp = await identityProvider(COMMITTED);
    const l = layer(idp, idp.verifier);
    const results: Record<string, string> = {};
    const SEQUENCES: BarName[][] = [
        ['a1', 'a2', 'k2', 'r', 'a3'], ['a1', 'k2', 'a2', 'r', 'a3'], ['a1', 'k2', 'r', 'a2', 'a3'],
        ['k2', 'a1', 'a2', 'r', 'a3'], ['k2', 'r', 'a1', 'a2', 'a3'], ['k2', 'a1', 'a2', 'a3', 'r'], ['a1', 'a2', 'a3', 'k2', 'r'],
    ];
    for (const sequence of SEQUENCES) {
        const subject = subjectFor(`bar ${named(sequence)}`);
        const points: Record<BarName, Point> = { a1: point(), a2: point(), a3: point(), k2: point(), r: point() };
        const real = new PostgresSessionStore(s.db);
        const store: SessionStore = {
            resolve: (proof) => real.resolve(proof), revoke: (proof) => real.revoke(proof), rotateKey: (proof, next, until) => real.rotateKey(proof, next, until),
            readmit: (subj) => real.readmit(subj), holdsKey: (subj, thumbprint) => real.holdsKey(subj, thumbprint),
            logoutOrder: () => at(points.a1, () => real.logoutOrder()), forSubject: (subj, lock, work) => at(points.a3, () => real.forSubject(subj, lock, work)),
        };
        const verifier = askingAt(idp.verifier, points.a2);
        const attempt = createSessionMint({ verifier, terminator: idp.terminator, store, now: () => START }).mint(await idp.token(subject), { binding: CLIENT.binding });
        const operator = createSubjectSessions({ store: real, terminator: idp.terminator, now: () => START });
        const barred = at(points.k2, () => operator.barSubject(subject)).then(() => at(points.r, () => operator.readmitSubject(subject)));
        await drive(sequence, points, { a1: attempt, a2: attempt, a3: attempt, k2: barred, r: barred });
        await barred;
        results[named(sequence)] = await verdict(l, await attempt);
    }
    assert.deepEqual(results, {
        'a1 a2 k2 r a3': 'begun_before_kill', 'a1 k2 a2 r a3': 'begun_before_kill', 'a1 k2 r a2 a3': 'begun_before_kill',
        'k2 a1 a2 r a3': 'live', 'k2 r a1 a2 a3': 'live', 'k2 a1 a2 a3 r': 'subject_barred', 'a1 a2 a3 k2 r': 'minted, revoked',
    });
});

test('the closure of a compromise as the kill: a sign-in the provider admitted before it, written after it, mints nothing, and the closure\'s own session is live', { timeout: 60_000 }, async () => {
    const idp = await identityProvider(COMMITTED);
    const subject = subjectFor('closure kills');
    const held = holding(idp.verifier);
    const late = layer(idp, held.verifier);
    const pending = late.mint(await idp.token(subject));
    await held.answered;
    const honest = boundClient();
    const plain = layer(idp, idp.verifier);
    const closing = await plain.mint(await idp.token(subject, { claims: { nonce: honest.nonce } }), honest, true);
    held.release();
    assert.deepEqual(await pending, { ok: false, reason: 'begun_before_kill' });
    assert.ok(closing.ok && await plain.live(closing, honest), 'the closure\'s own session is live: its raise never refuses itself');
});

test('the closure of a compromise begun before a logout everywhere: refused for that kill, its half of the kill done all the same', { timeout: 60_000 }, async () => {
    const idp = await identityProvider(COMMITTED);
    const subject = subjectFor('closure killed');
    const first = layer(idp, idp.verifier);
    const standing = await first.mint(await idp.token(subject));
    assert.ok(standing.ok);
    // The closure, admitted by the provider, held before its transaction; a logout everywhere commits meanwhile.
    const honest = boundClient();
    const held = holding(idp.verifier);
    const closure = layer(idp, held.verifier);
    const pending = closure.mint(await idp.token(subject, { claims: { nonce: honest.nonce } }), honest, true);
    await held.answered;
    await first.subjects.revokeSubject(subject);
    // A session minted by a sign-in after the logout everywhere, which the closure, when it runs, revokes.
    const after = await first.mint(await idp.token(subject));
    assert.ok(after.ok && await first.live(after));
    held.release();
    assert.deepEqual(await pending, { ok: false, reason: 'begun_before_kill' });
    assert.equal(await first.live(after), false, 'the closure still revoked what it found');
    const [epochs] = await s.sql`SELECT count(*)::int AS n FROM core.logout_epochs WHERE subject = ${subject}`;
    assert.equal(epochs.n, 1);
});

test('replicas whose clocks disagree by minutes: the kill on one ten minutes behind, the exchanges on one ten minutes ahead and on time -- the verdicts are the clock-free ones', { timeout: 60_000 }, async () => {
    const idp = await identityProvider(COMMITTED);
    for (const [kill, attempt] of [[-10 * MINUTE, 10 * MINUTE], [10 * MINUTE, -10 * MINUTE]] as const) {
        const subject = subjectFor(`clocks ${kill} ${attempt}`);
        const held = holding(idp.verifier);
        const ahead = layer(idp, held.verifier, () => START + attempt);
        const pending = ahead.mint(await idp.token(subject));
        await held.answered;
        await layer(idp, idp.verifier, () => START + kill).subjects.revokeSubject(subject);
        held.release();
        assert.deepEqual(await pending, { ok: false, reason: 'begun_before_kill' }, `the kill at ${kill / MINUTE} min, the attempt at ${attempt / MINUTE} min`);
        // A sign-in made again after the kill, on a third replica on time, mints.
        const onTime = layer(idp, idp.verifier, () => START);
        const again = await onTime.mint(await idp.token(subject));
        assert.ok(again.ok && await onTime.live(again), 'a sign-in after the kill mints, whatever the replicas\' clocks');
    }
});

// @lesson: a port that verifies the token and asks the provider, but drops the exchange's step, mints nothing: the mint throws before
// its transaction, and nothing is written, for a subject with no kill as for a sign-in the provider admitted before a logout
// everywhere. Every other double hands the step on: only here would a mint that took a missing order for the highest be red.

test('a port that asks the provider without the exchange\'s step mints nothing, before any transaction: for a subject with no kill, and for a sign-in admitted before a logout everywhere', { timeout: 60_000 }, async () => {
    const idp = await identityProvider(COMMITTED);
    const skipping: TokenVerifier = {
        verify: (token) => idp.verifier.verify(token),
        admit: (token, options) => idp.verifier.admit(token, options?.signal === undefined ? {} : { signal: options.signal }),
    };
    // The mint's store, its transactions counted: a mint of the dropped step opens none.
    const real = new PostgresSessionStore(s.db);
    let transactions = 0;
    const counted: SessionStore = {
        resolve: (proof) => real.resolve(proof), revoke: (proof) => real.revoke(proof), rotateKey: (proof, next, until) => real.rotateKey(proof, next, until),
        readmit: (subj) => real.readmit(subj), holdsKey: (subj, thumbprint) => real.holdsKey(subj, thumbprint), logoutOrder: () => real.logoutOrder(),
        forSubject: (subj, lock, work) => { transactions += 1; return real.forSubject(subj, lock, work); },
    };
    for (const killed of [false, true]) {
        const subject = subjectFor(killed ? 'the step dropped, a kill between' : 'the step dropped');
        const held = holding(skipping);
        const pending = layer(idp, held.verifier, () => START, counted).mint(await idp.token(subject));
        await held.answered;
        if (killed) await layer(idp, idp.verifier).subjects.revokeSubject(subject);
        held.release();
        await assert.rejects(pending, /the provider was asked before the logout's order was read/, killed ? 'a kill between' : 'no kill');
        const [sessions] = await s.sql`SELECT count(*)::int AS n FROM core.authentication_sessions WHERE subject = ${subject}`;
        assert.deepEqual({ sessions: sessions.n, transactions }, { sessions: 0, transactions: 0 }, 'nothing minted, and no transaction opened');
    }
    // The control in the same run: the same port with its step, which mints, in one transaction of the counted store.
    const subject = subjectFor('the step handed');
    const minted = await layer(idp, idp.verifier, () => START, counted).mint(await idp.token(subject));
    assert.deepEqual([minted.ok, transactions], [true, 1], 'the port that calls the step mints');
});
