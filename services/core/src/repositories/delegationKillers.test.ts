// The killers on the real tables, against the delegation, by the protocol they share (session/ports.ts, THE DELEGATION): the bar
// (barSubject) and the closure of a compromise (the exchange's closeCompromise), each against an issue, a rotation, an adoption, in
// both orders; the order forced by a row or a lock this suite holds and seen in pg_locks, never timed. The issues and replacements go
// through the keys' routes on the harness's public listener, the closure through the exchange's route, the bar through the session
// layer's own operation.
//
// In every case no key of the killed subject is live after the kill, nor after the readmission: the killer that waited revokes
// what the delegation committed first, and the delegation that waited reads the session revoked, and writes nothing. And the
// closure of a barred subject, the bar committed first or the closure waiting for it, leaves no session live.

import { after, before, test, type TestContext } from 'node:test';
import { heldWaiters, heldWaits } from './testing/waits.ts';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { projectIdOf, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { keyProofOf, newTestKey, type TestKey } from '../../../../packages/seal/src/testing/signers.ts';
import { ORIGIN, rows, startHarness, type Harness, type Reply } from '../http/testing/harness.ts';
import { proveApiKey } from '../keys/apiKeys.ts';
import { createSubjectSessions } from '../session/subjectSessions.ts';
import { readApiKey } from './apiKeys.ts';
import { PostgresSessionStore } from './authenticationSessions.ts';
import { apiKeyWorld } from './testing/apiKeyWorld.ts';

let h: Harness;
let keys: ReturnType<typeof apiKeyWorld>;
const PRJ = projectIdOf('killers');
const S1 = spaceIdOf('s1');
const OWNER = 'owner-killers';
let app = '';

before(async () => {
    h = await startHarness();
    keys = apiKeyWorld(h.scratch);
    await rows(h).project(PRJ, OWNER);
    await rows(h).space(PRJ, S1);
    app = await keys.app(PRJ);
});
after(async () => { await h?.close(); });

let made = 0;
async function administrator(prefix: string): Promise<string> {
    const subject = `${prefix}-${++made}`;
    await keys.admin(PRJ, subject, OWNER);
    return subject;
}

const seconds = () => Math.floor(h.clock.now() / 1000);
const auth = (bearer: string) => ({ authorization: `Bearer ${bearer}`, 'idempotency-key': randomUUID() });
const subjects = () => createSubjectSessions({ store: new PostgresSessionStore(h.database.db), terminator: h.idp.terminator, now: h.clock.now });

function issue(bearer: string, extra: Record<string, unknown> = {}, key: TestKey = newTestKey()): Promise<Reply> {
    const target = `/v1/projects/${PRJ}/keys`;
    return h.request('POST', target, { headers: auth(bearer),
        body: { appId: app, spaces: [S1], operations: ['ingest'], clientKey: key.jwk, clientKeyProof: keyProofOf(key, { htu: `${ORIGIN}${target}`, iat: seconds(), bearer }), ...extra } });
}

function adopt(bearer: string, keyId: string, key: TestKey = newTestKey()): Promise<Reply> {
    const target = `/v1/projects/${PRJ}/keys/${keyId}/adoptions`;
    return h.request('POST', target, { headers: auth(bearer), body: { clientKey: key.jwk, clientKeyProof: keyProofOf(key, { htu: `${ORIGIN}${target}`, iat: seconds(), bearer }) } });
}

/** A transaction of the suite's that holds what `statement` locks until released. */
async function holding(statement: (tx: typeof h.scratch.sql) => Promise<unknown>): Promise<{ readonly release: () => Promise<void> }> {
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let taken!: () => void;
    const held = new Promise<void>((resolve) => { taken = resolve; });
    const done = h.scratch.sql.begin(async (tx) => {
        await statement(tx as unknown as typeof h.scratch.sql);
        taken();
        await released;
    });
    await held;
    return { release: async () => { release(); await done; } };
}

const count = async (query: Promise<Array<{ n: number }>>) => (await query)[0]?.n ?? 0;
/** Backends of the scratch database waiting on a lock of any kind; and those waiting for a subject's advisory lock. */
const lockWaits = () => heldWaits(h.scratch.sql, h.scratch.name);
const subjectLockWaits = async () => (await heldWaiters(h.scratch.sql, h.scratch.name)).filter((w) => w.locktype === 'advisory' && w.objsubid === 1).length;

/** Resolves once `measure` reaches `n`; rejects if `unless` settles first, or the test runs out of time. Each look a statement. */
async function waiting(t: TestContext, measure: () => Promise<number>, n: number, unless: Promise<unknown>, what: string): Promise<void> {
    let settled = false;
    unless.then(() => { settled = true; }, () => { settled = true; });
    for (;;) {
        if (await measure() >= n) return;
        if (settled) throw new Error(`${what} ended without waiting`);
        if (t.signal.aborted) throw new Error(`the test ran out of time waiting for ${what}`);
    }
}

/** The keys of `subject` that hold now, by their bearers and client keys, in the request's form of the rule. */
async function live(bearers: ReadonlyArray<{ readonly bearer: string; readonly key: TestKey }>): Promise<number> {
    let n = 0;
    for (const { bearer, key } of bearers) if ((await readApiKey(h.database.db, proveApiKey(bearer, key.thumbprint, h.clock.now())!)).key !== null) n++;
    return n;
}

/** The subject's sessions live now. */
const liveSessions = (subject: string) => count(h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.authentication_sessions
    WHERE subject = ${subject} AND revoked_at IS NULL AND expires_at > ${new Date(h.clock.now())}`);

/** A delegation's key as a reply holds it, with its client key, or none. */
const keyOf = (reply: Reply, key: TestKey) => (reply.status === 201 ? [{ bearer: (reply.body as { apiKey: string }).apiKey, key }] : []);

/** The bar paused inside its transaction, the subject's exclusive lock held: a session row of the subject held, which its revocation waits on. */
async function barPaused(t: TestContext, subject: string): Promise<{ readonly done: Promise<number>; readonly release: () => Promise<void> }> {
    const pause = await holding((tx) => tx`SELECT 1 FROM core.authentication_sessions WHERE subject = ${subject} AND revoked_at IS NULL LIMIT 1 FOR UPDATE`);
    const done = subjects().barSubject(subject);
    await waiting(t, lockWaits, 1, done, 'the bar, at a session\'s row');
    return { done, release: pause.release };
}

test('the issue against the bar, both orders, then the readmission: no key live after the kill nor after it', { timeout: 60_000 }, async (t) => {
    // The issue first: paused at its INSERT behind the shared lock, the app's row held; the bar waits for the lock, and revokes it.
    {
        const subject = await administrator('issue-bar');
        const { bearer } = await h.signIn(subject, { use: 'admin' });
        const key = newTestKey();
        const pause = await holding((tx) => tx`SELECT 1 FROM core.apps WHERE app_id = ${app} FOR UPDATE`);
        const issued = issue(bearer, {}, key);
        await waiting(t, lockWaits, 1, issued, 'the issue');
        const barred = subjects().barSubject(subject);
        await waiting(t, subjectLockWaits, 1, barred, 'the bar, at the subject\'s lock');
        await pause.release();
        const [reply] = [await issued, await barred];
        assert.equal(reply.status, 201);
        assert.equal(await live(keyOf(reply, key)), 0, 'revoked by the bar that waited');
        await subjects().readmitSubject(subject);
        assert.equal(await live(keyOf(reply, key)), 0, 'and after the readmission');
    }
    // The bar first: paused behind its exclusive lock; the issue, its session read live, waits for the lock and writes nothing.
    {
        const subject = await administrator('bar-issue');
        const { bearer } = await h.signIn(subject, { use: 'admin' });
        const bar = await barPaused(t, subject);
        const issued = issue(bearer);
        await waiting(t, subjectLockWaits, 1, issued, 'the issue, at the subject\'s lock');
        await bar.release();
        await bar.done;
        const reply = await issued;
        assert.deepEqual([reply.status, (reply.body as { code: string }).code], [401, 'unauthorized'], 'the session the bar revoked: nothing written');
        await subjects().readmitSubject(subject);
        const [{ n }] = await h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.api_keys WHERE held_by = ${subject}`;
        assert.equal(n, 0, 'no key, before or after the readmission');
    }
});

test('the rotation against the bar of the one who rotates, both orders: no key of the lineage live after the kill nor the readmission', { timeout: 60_000 }, async (t) => {
    for (const first of ['rotation', 'bar'] as const) {
        const subject = await administrator(`rotation-${first}`);
        const { bearer } = await h.signIn(subject, { use: 'admin' });
        const oldKey = newTestKey();
        const old = await issue(bearer, {}, oldKey);
        h.clock.advance(1_000);
        const heirKey = newTestKey();
        let rotated: Promise<Reply>;
        if (first === 'rotation') {
            const pause = await holding((tx) => tx`SELECT 1 FROM core.users WHERE subject = ${subject} FOR UPDATE`);
            rotated = issue(bearer, { replaces: (old.body as { keyId: string }).keyId, overlapSeconds: 60 }, heirKey);
            await waiting(t, lockWaits, 1, rotated, 'the rotation, at its INSERT');
            const barred = subjects().barSubject(subject);
            await waiting(t, subjectLockWaits, 1, barred, 'the bar');
            await pause.release();
            await barred;
        } else {
            const bar = await barPaused(t, subject);
            rotated = issue(bearer, { replaces: (old.body as { keyId: string }).keyId, overlapSeconds: 60 }, heirKey);
            await waiting(t, subjectLockWaits, 1, rotated, 'the rotation, at the subject\'s lock');
            await bar.release();
            await bar.done;
        }
        const reply = await rotated;
        assert.equal(reply.status, first === 'rotation' ? 201 : 401, first);
        const lineage = [...keyOf(old, oldKey), ...keyOf(reply, heirKey)];
        assert.equal(await live(lineage), 0, `${first} first: no key live after the bar`);
        await subjects().readmitSubject(subject);
        assert.equal(await live(lineage), 0, `${first} first: nor after the readmission`);
    }
});

test('the adoption against the bar of the adopter and against the bar of the old key\'s holder, both orders', { timeout: 60_000 }, async (t) => {
    for (const barred of ['adopter', 'holder'] as const) {
        for (const first of ['adoption', 'bar'] as const) {
            const holder = await administrator(`holder-${barred}-${first}`);
            const adopter = await administrator(`adopter-${barred}-${first}`);
            const oldKey = newTestKey();
            const old = await issue((await h.signIn(holder, { use: 'admin' })).bearer, {}, oldKey);
            const oldId = (old.body as { keyId: string }).keyId;
            h.clock.advance(1_000);
            const adopterBearer = (await h.signIn(adopter, { use: 'admin' })).bearer;
            const victim = barred === 'adopter' ? adopter : holder;
            const heirKey = newTestKey();
            let adopted: Promise<Reply>;
            if (first === 'adoption') {
                // The adoption paused at its INSERT, the old key's row locked by it, behind the adopter's shared lock.
                const pause = await holding((tx) => tx`SELECT 1 FROM core.users WHERE subject = ${adopter} FOR UPDATE`);
                adopted = adopt(adopterBearer, oldId, heirKey);
                await waiting(t, lockWaits, 1, adopted, 'the adoption, at its INSERT');
                const bar = subjects().barSubject(victim);
                // The adopter's bar waits for the adopter's lock; the holder's for the old key's row, which the adoption holds.
                await waiting(t, barred === 'adopter' ? subjectLockWaits : lockWaits, barred === 'adopter' ? 1 : 2, bar, 'the bar');
                await pause.release();
                await bar;
            } else if (barred === 'adopter') {
                const bar = await barPaused(t, adopter);
                adopted = adopt(adopterBearer, oldId, heirKey);
                await waiting(t, subjectLockWaits, 1, adopted, 'the adoption, at the adopter\'s lock');
                await bar.release();
                await bar.done;
            } else {
                // The holder's bar first at the old key's row, the adoption queued behind it on the same row.
                const pause = await holding((tx) => tx`SELECT 1 FROM core.api_keys WHERE key_id = ${oldId} FOR UPDATE`);
                const bar = subjects().barSubject(holder);
                await waiting(t, lockWaits, 1, bar, 'the bar, at the old key\'s row');
                adopted = adopt(adopterBearer, oldId, heirKey);
                await waiting(t, lockWaits, 2, adopted, 'the adoption, behind it');
                await pause.release();
                await bar;
            }
            const reply = await adopted;
            const name = `the bar of the ${barred}, ${first} first`;
            const oldLive = await live(keyOf(old, oldKey));
            const heirLive = await live(keyOf(reply, heirKey));
            if (barred === 'adopter') {
                // Adopted first, the adopter's bar takes its heir, and the old key went with the adoption; barred first, the adoption
                // writes nothing and the old key stays its holder's (the probe's case 5a).
                assert.deepEqual([reply.status, oldLive, heirLive], first === 'adoption' ? [201, 0, 0] : [401, 1, 0], name);
            } else {
                // The holder's bar never takes the adopter's heir: adopted first, the heir lives; barred first, nothing to adopt.
                assert.deepEqual([reply.status, oldLive, heirLive], first === 'adoption' ? [201, 0, 1] : [404, 0, 0], name);
            }
            await subjects().readmitSubject(victim);
            assert.equal(await live(barred === 'adopter' ? keyOf(reply, heirKey) : keyOf(old, oldKey)), 0, `${name}: none of the barred subject's keys back at the readmission`);
        }
    }
});

/** The exchange's closure of a compromise for `subject`: a new authentication, a new key. */
async function closure(subject: string): Promise<Reply> {
    const { body } = await h.exchangeBody(subject, { closeCompromise: true });
    return h.request('POST', '/v1/sessions', { body });
}

test('the closure of a compromise against an issue with the old session, both orders: the key revoked, or never written', { timeout: 60_000 }, async (t) => {
    // The issue first, paused behind the shared lock; the closure waits for it, and revokes the key it committed.
    {
        const subject = await administrator('issue-closure');
        const { bearer } = await h.signIn(subject, { use: 'admin' });
        const key = newTestKey();
        const pause = await holding((tx) => tx`SELECT 1 FROM core.apps WHERE app_id = ${app} FOR UPDATE`);
        const issued = issue(bearer, {}, key);
        await waiting(t, lockWaits, 1, issued, 'the issue');
        const closed = closure(subject);
        await waiting(t, subjectLockWaits, 1, closed, 'the closure, at the subject\'s exclusive lock');
        await pause.release();
        const [reply, closing] = [await issued, await closed];
        assert.deepEqual([reply.status, closing.status], [201, 201]);
        assert.equal(await live(keyOf(reply, key)), 0, 'the closure revoked the key the old session issued');
    }
    // The closure first, paused behind its exclusive lock at the sessions' revocation; the issue with the old session waits, and
    // finds its session revoked.
    {
        const subject = await administrator('closure-issue');
        const { bearer } = await h.signIn(subject, { use: 'admin' });
        const pause = await holding((tx) => tx`SELECT 1 FROM core.authentication_sessions WHERE subject = ${subject} AND revoked_at IS NULL LIMIT 1 FOR UPDATE`);
        const closed = closure(subject);
        await waiting(t, lockWaits, 1, closed, 'the closure, at a session\'s row');
        const issued = issue(bearer);
        await waiting(t, subjectLockWaits, 1, issued, 'the issue, at the subject\'s lock');
        await pause.release();
        const [closing, reply] = [await closed, await issued];
        assert.deepEqual([closing.status, reply.status], [201, 401]);
        const [{ n }] = await h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.api_keys WHERE held_by = ${subject}`;
        assert.equal(n, 0);
    }
});

test('the closure of a barred subject, the bar committed first and the closure waiting for it, mints no session and leaves none live; its keys gone', { timeout: 60_000 }, async (t) => {
    for (const order of ['bar committed first', 'closure waits for the bar'] as const) {
        const subject = await administrator(`barred-closure-${order.split(' ')[0]}`);
        const { bearer } = await h.signIn(subject, { use: 'admin' });
        const key = newTestKey();
        const issued = await issue(bearer, {}, key);
        let closing: Reply;
        if (order === 'bar committed first') {
            await subjects().barSubject(subject);
            closing = await closure(subject);
        } else {
            const bar = await barPaused(t, subject);
            const closed = closure(subject);
            await waiting(t, subjectLockWaits, 1, closed, 'the closure, at the subject\'s lock');
            await bar.release();
            await bar.done;
            closing = await closed;
        }
        assert.deepEqual([closing.status, (closing.body as { code?: string }).code], [401, 'unauthorized'], order);
        assert.equal(await liveSessions(subject), 0, `${order}: no session live`);
        assert.equal(await live(keyOf(issued, key)), 0, `${order}: no key live`);
        await subjects().readmitSubject(subject);
        assert.equal(await live(keyOf(issued, key)), 0, `${order}: nor after the readmission`);
    }
});
