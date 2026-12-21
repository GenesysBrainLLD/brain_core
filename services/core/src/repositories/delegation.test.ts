// The delegation's protocol on Postgres, through the product's client, its statements and its routes (session/ports.ts, THE DELEGATION): a
// killer's step refused behind the shared lock; two replacements of a key at once, one heir, and the loser's answer as its caller is then;
// the revocation of what a subject holds against an issue of theirs, in both orders; a job of a key adopted or rotated since, and its retry;
// a rotation that waited on the old key's row reading its instant after it; and an app's removal against an issue, a rotation and an
// adoption of its key, in both orders. The orders are forced -- a row or a lock this suite holds, which the paused statement waits on,
// seen in pg_locks --, never timed. The killers of a subject are delegationKillers.test.ts's, a grant's end administratorRemoval.test.ts's.

import { after, before, test, type TestContext } from 'node:test';
import { heldWaiters, heldWaits } from './testing/waits.ts';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { projectIdOf, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { keyProofOf, newTestKey, type TestKey } from '../../../../packages/seal/src/testing/signers.ts';
import { bearerSecretHash } from '../bearer/bearerSecret.ts';
import { mintIngestJobId } from '../http/ingestRoute.ts';
import { ORIGIN, rows, startHarness, type Harness, type Reply } from '../http/testing/harness.ts';
import { proveApiKey } from '../keys/apiKeys.ts';
import type { SessionProof } from '../session/ports.ts';
import { readApiKey } from './apiKeys.ts';
import { KillerWithoutExclusiveLock, PostgresSessionStore } from './authenticationSessions.ts';
import { readIngestJobUnderApiKey } from './ingestJobs.ts';
import { apiKeyWorld } from './testing/apiKeyWorld.ts';
import { readSpaceWriteFactsOfKeys } from './spaceWriteFacts.ts';
import { enqueueIngestJobUnderApiKey } from './testing/maskedJob.ts';

let h: Harness;
let keys: ReturnType<typeof apiKeyWorld>;
const PRJ = projectIdOf('delegation');
const S1 = spaceIdOf('s1');
const OWNER = 'owner-delegation';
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
/** A subject of the suite's own, an administrator of the project by a live grant. */
async function administrator(prefix: string): Promise<string> {
    const subject = `${prefix}-${++made}`;
    await keys.admin(PRJ, subject, OWNER);
    return subject;
}

const seconds = () => Math.floor(h.clock.now() / 1000);
const auth = (bearer: string, operation?: string) => ({ authorization: `Bearer ${bearer}`, ...(operation === undefined ? {} : { 'idempotency-key': operation }) });
const operation = () => randomUUID();

/** A key issued through the route by the administrator's session `bearer`, bound to `key`. */
function issue(bearer: string, extra: Record<string, unknown> = {}, key: TestKey = newTestKey()): Promise<Reply> {
    const target = `/v1/projects/${PRJ}/keys`;
    return h.request('POST', target, {
        headers: auth(bearer, operation()),
        body: { appId: app, spaces: [S1], operations: ['ingest', 'search'], clientKey: key.jwk, clientKeyProof: keyProofOf(key, { htu: `${ORIGIN}${target}`, iat: seconds(), bearer }), ...extra },
    });
}

/** An adoption of `keyId` through the route by the administrator's session `bearer`, bound to `key`. */
function adopt(bearer: string, keyId: string, key: TestKey = newTestKey(), op: string = operation()): Promise<Reply> {
    const target = `/v1/projects/${PRJ}/keys/${keyId}/adoptions`;
    return h.request('POST', target, { headers: auth(bearer, op), body: { clientKey: key.jwk, clientKeyProof: keyProofOf(key, { htu: `${ORIGIN}${target}`, iat: seconds(), bearer }) } });
}

const keyId = (reply: Reply) => (reply.body as { keyId: string }).keyId;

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

/** How many backends of the scratch database wait on a lock, of any kind, as the server says. */
async function lockWaits(): Promise<number> {
    return heldWaits(h.scratch.sql, h.scratch.name);
}

/** How many backends wait for the subject's advisory lock -- the one-key advisory locks, the subjects' --, held by another. */
async function subjectLockWaits(): Promise<number> {
    return (await heldWaiters(h.scratch.sql, h.scratch.name)).filter((w) => w.locktype === 'advisory' && w.objsubid === 1).length;
}

/** Resolves once `count` says `n` backends wait; rejects if `unless` settles first, or the test runs out of time. Each look a statement. */
async function waiting(t: TestContext, count: () => Promise<number>, n: number, unless: Promise<unknown>, what: string): Promise<void> {
    let settled = false;
    unless.then(() => { settled = true; }, () => { settled = true; });
    for (;;) {
        if (await count() >= n) return;
        if (settled) throw new Error(`${what} ended without waiting`);
        if (t.signal.aborted) throw new Error(`the test ran out of time waiting for ${what}`);
    }
}

/** Whether a key's bearer holds now, in the request's form of the rule. */
const holdsNow = async (apiKey: string, key: TestKey) => (await readApiKey(h.database.db, proveApiKey(apiKey, key.thumbprint, h.clock.now())!)).key !== null;

test('a killer\'s step runs behind the exclusive lock alone: a bar, a revocation of the sessions or of the keys, the common statement, the end of a grant, each refused under the shared lock before any statement; the control, under the exclusive one', async () => {
    const store = new PostgresSessionStore(h.database.db);
    const subject = await administrator('guard');
    const proof: SessionProof = { tokenHash: bearerSecretHash(`gbs_${'g'.repeat(43)}`), at: h.clock.now(), thumbprint: null };
    const steps = {
        bar: (tx: Parameters<Parameters<typeof store.forSubject>[2]>[0]) => tx.bar(h.clock.now()),
        revokeAll: (tx: Parameters<Parameters<typeof store.forSubject>[2]>[0]) => tx.revokeAll(h.clock.now()),
        revokeKeys: (tx: Parameters<Parameters<typeof store.forSubject>[2]>[0]) => tx.revokeKeys(h.clock.now(), { kind: 'system', id: 'suite' }),
        kill: (tx: Parameters<Parameters<typeof store.forSubject>[2]>[0]) => tx.kill({ proof, projectId: PRJ, at: h.clock.now() }),
        endGrant: (tx: Parameters<Parameters<typeof store.forSubject>[2]>[0]) => tx.endGrant({ proof, projectId: PRJ, at: h.clock.now() }),
    };
    for (const [name, step] of Object.entries(steps)) {
        await assert.rejects(store.forSubject(subject, 'mint', step as never), (error: unknown) => error instanceof KillerWithoutExclusiveLock && error.step === name, name);
        await store.forSubject(subject, 'revoke', step as never);
    }
    await h.scratch.sql`DELETE FROM core.authentication_barriers WHERE subject = ${subject}`;
});

// @lesson: the guard reads a private field, through a getter no assignment writes: a step handed a transaction under the shared lock and
// told it holds the exclusive one -- Object.assign(tx, { lock: 'revoke' }) -- never runs the killer behind the shared lock.
test('a killer\'s step cannot be told its transaction holds the exclusive lock: the lock written over refused, the step refused under the shared lock; the control, the exclusive lock, runs', async () => {
    const store = new PostgresSessionStore(h.database.db);
    const subject = await administrator('told');
    const proof: SessionProof = { tokenHash: bearerSecretHash(`gbs_${'t'.repeat(43)}`), at: h.clock.now(), thumbprint: null };
    const outcome = await store.forSubject(subject, 'mint', async (tx) => {
        const rewrite = (() => { try { Object.assign(tx, { lock: 'revoke' }); return 'written'; } catch (error) { return (error as Error).name; } })();
        const step = await tx.kill({ proof, projectId: PRJ, at: h.clock.now() }).then(() => 'ran', (error: unknown) => (error instanceof KillerWithoutExclusiveLock ? 'refused' : String(error)));
        return [rewrite, tx.lock, step];
    });
    assert.deepEqual(outcome, ['TypeError', 'mint', 'refused']);
    assert.equal(await store.forSubject(subject, 'revoke', async (tx) => (await tx.kill({ proof, projectId: PRJ, at: h.clock.now() })).callerOk), false, 'the control: the exclusive lock runs the step');
});

test('two rotations of one key at once, and a rotation and an adoption at once, leave one heir; the second is 409 with it', { timeout: 60_000 }, async (t) => {
    for (const second of ['rotation', 'adoption'] as const) {
        const holder = await administrator('rotates');
        const { bearer } = await h.signIn(holder, { use: 'admin' });
        const old = keyId(await issue(bearer, {}, newTestKey()));
        h.clock.advance(1_000);
        // The first rotation paused at its INSERT, the old key's row already locked by it: the holder's account row held, which the
        // INSERT's foreign key reads FOR KEY SHARE.
        const pause = await holding((tx) => tx`SELECT 1 FROM core.users WHERE subject = ${holder} FOR UPDATE`);
        let first: Promise<Reply>;
        let other: Promise<Reply>;
        try {
            first = issue(bearer, { replaces: old, overlapSeconds: 60 });
            await waiting(t, lockWaits, 1, first, 'the first rotation');
            const adopter = second === 'adoption' ? await administrator('adopts') : holder;
            const otherBearer = second === 'adoption' ? (await h.signIn(adopter, { use: 'admin' })).bearer : bearer;
            other = second === 'rotation' ? issue(otherBearer, { replaces: old, overlapSeconds: 60 }) : adopt(otherBearer, old);
            await waiting(t, lockWaits, 2, other, `the ${second}, on the old key's row`);
        } finally {
            await pause.release();
        }
        const [a, b] = [await first, await other];
        assert.equal(a.status, 201, JSON.stringify(a.body));
        assert.deepEqual([b.status, (b.body as { code: string; heir?: string }).code, (b.body as { heir?: string }).heir], [409, 'key_already_replaced', keyId(a)], second);
        const [{ heirs }] = await h.scratch.sql<Array<{ heirs: number }>>`SELECT count(*)::int AS heirs FROM core.api_keys WHERE replaces = ${old}`;
        assert.equal(heirs, 1);
    }
});

// ------------------------------------------------------------------------------- a replacement that lost its race, answered

/** What the loser's caller becomes while it waits: nothing (the control), its session logged out through the route, its grant ended. */
const CHANGES = ['unchanged', 'logged out', 'grant revoked'] as const;

/** The loser's caller changed as `change` says, while its statement waits: its own session `bearer`, or its subject's grant. */
async function changeCaller(change: typeof CHANGES[number], bearer: string, subject: string): Promise<void> {
    if (change === 'logged out') assert.equal((await h.request('DELETE', '/v1/sessions/current', { headers: auth(bearer) })).status, 204, 'the logout, while the loser waits');
    if (change === 'grant revoked') await h.scratch.sql`UPDATE core.project_admins SET revoked_at = granted_at, revoked_by = granted_by WHERE project_id = ${PRJ} AND subject = ${subject}`;
}

// @lesson: the adoption's catch of a lost race (23505 on api_keys_replaces_uq) answers from the read after it, the caller first: a caller
// that logged out or lost its grant while it waited is refused as such, never sent to resolve a conflict with the heir. Each wait read on
// the server.
test('the adoption\'s catch: an adoption that waited on the old key behind a rotation answers its caller as the read after the race holds it -- 409 with the heir unchanged (the control), 401 logged out, 403 its grant revoked -- and writes no key', { timeout: 60_000 }, async (t) => {
    const answers: Array<[number, string, boolean, number]> = [];
    for (const change of CHANGES) {
        const holder = await administrator('f1-holds');
        const adopter = await administrator('f1-adopts');
        const holderBearer = (await h.signIn(holder, { use: 'admin' })).bearer;
        const adopterBearer = (await h.signIn(adopter, { use: 'admin' })).bearer;
        const old = keyId(await issue(holderBearer));
        h.clock.advance(1_000);
        // The rotation paused at its INSERT's foreign key, the old key's row locked by it; the adoption read its caller, then waits on
        // that row inside its own statement, on a snapshot taken before the wait.
        const pause = await holding((tx) => tx`SELECT 1 FROM core.users WHERE subject = ${holder} FOR UPDATE`);
        let rotated: Promise<Reply>;
        let adopted: Promise<Reply>;
        try {
            rotated = issue(holderBearer, { replaces: old, overlapSeconds: 60 });
            await waiting(t, lockWaits, 1, rotated, 'the rotation, at its foreign key');
            adopted = adopt(adopterBearer, old);
            await waiting(t, lockWaits, 2, adopted, 'the adoption, on the old key\'s row');
            await changeCaller(change, adopterBearer, adopter);
        } finally {
            await pause.release();
        }
        const [winner, loser] = [await rotated, await adopted];
        assert.equal(winner.status, 201, JSON.stringify(winner.body));
        const body = loser.body as { code: string; heir?: string };
        const [{ written }] = await h.scratch.sql<Array<{ written: number }>>`SELECT count(*)::int AS written FROM core.api_keys WHERE held_by = ${adopter}`;
        answers.push([loser.status, body.code, body.heir === keyId(winner), written]);
    }
    // The answer, whether it names the heir, and the keys the adopter holds: the heir named to a caller that holds alone, and no key.
    assert.deepEqual(answers, [[409, 'key_already_replaced', true, 0], [401, 'unauthorized', false, 0], [403, 'not_a_member', false, 0]]);
});

/** A transaction of the suite's that holds the orchestration's advisory lock (921, n) until released: a pause inside a statement that asks for it. */
const pauseAt = (n: number) => holding((tx) => tx`SELECT pg_catalog.pg_advisory_xact_lock(921, ${n})`);

/** How many backends wait on the orchestration's pause `n`. */
async function pausedAt(n: number): Promise<number> {
    return (await heldWaiters(h.scratch.sql, h.scratch.name)).filter((w) => w.locktype === 'advisory' && w.classid === 921 && w.objid === n && w.objsubid === 2).length;
}

// @lesson: the rotation's catch, answered as the adoption's: a rotation that lost the race in its INSERT. Its caller is read again after
// the old key's lock (lockReplacedStatement) and in the INSERT itself, so it can change only while the INSERT runs: the suite's trigger
// holds that INSERT, after its snapshot, on an advisory lock the suite holds -- a pause inside the statement, never a sleep -- while the
// caller changes. The wait it widens is a real one, as narrow as the statement.
test('the rotation\'s catch: a rotation that met another\'s heir in its INSERT answers its caller as the read after the race holds it -- 409 with the heir unchanged (the control), 401 its session logged out, 403 its grant revoked -- and writes no key', { timeout: 60_000 }, async (t) => {
    await h.scratch.sql.unsafe(`CREATE FUNCTION core.suite_pause_key() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN IF NEW.name LIKE 'paused %' THEN PERFORM pg_catalog.pg_advisory_xact_lock_shared(921, pg_catalog.substr(NEW.name, 8)::pg_catalog.int4); END IF; RETURN NEW; END $$`);
    await h.scratch.sql.unsafe('CREATE TRIGGER suite_pause_key BEFORE INSERT ON core.api_keys FOR EACH ROW EXECUTE FUNCTION core.suite_pause_key()');
    t.after(async () => {
        await h.scratch.sql.unsafe('DROP TRIGGER IF EXISTS suite_pause_key ON core.api_keys');
        await h.scratch.sql.unsafe('DROP FUNCTION IF EXISTS core.suite_pause_key()');
    });
    const answers: Array<[number, string, boolean, number, number]> = [];
    for (const change of CHANGES) {
        const holder = await administrator('f1-rotates');
        const first = (await h.signIn(holder, { use: 'admin' })).bearer;
        const second = (await h.signIn(holder, { use: 'admin' })).bearer;
        const old = keyId(await issue(first));
        h.clock.advance(1_000);
        const n = ++made * 10 + 3;
        const inside = await pauseAt(n);
        const pause = await holding((tx) => tx`SELECT 1 FROM core.users WHERE subject = ${holder} FOR UPDATE`);
        let rotated: Promise<Reply>;
        let lost: Promise<Reply>;
        try {
            // The first rotation paused at its INSERT's foreign key, the old key's row locked by it; the second, of another session of the
            // same holder, waits on that row in lockReplacedStatement.
            rotated = issue(first, { replaces: old, overlapSeconds: 60 });
            await waiting(t, lockWaits, 1, rotated, 'the first rotation, at its foreign key');
            lost = issue(second, { replaces: old, overlapSeconds: 60, name: `paused ${n}` });
            await waiting(t, lockWaits, 2, lost, 'the second rotation, on the old key\'s row');
        } finally {
            await pause.release();
        }
        let heir = '';
        try {
            const winner = await rotated;
            assert.equal(winner.status, 201);
            heir = keyId(winner);
            // The first committed; the second read its caller and the old key live under the lock, and its INSERT, on a snapshot that
            // sees the heir, is held by the trigger before it meets it.
            await waiting(t, () => pausedAt(n), 1, lost, 'the second rotation, inside its INSERT');
            await changeCaller(change, second, holder);
        } finally {
            await inside.release();
        }
        const reply = await lost;
        const body = reply.body as { code: string; heir?: string };
        const [{ written, heirs }] = await h.scratch.sql<Array<{ written: number; heirs: number }>>`SELECT
            (SELECT count(*)::int FROM core.api_keys WHERE name = ${`paused ${n}`}) AS written, (SELECT count(*)::int FROM core.api_keys WHERE replaces = ${old}) AS heirs`;
        answers.push([reply.status, body.code, body.heir === heir, written, heirs]);
    }
    // The answer, whether it names the heir, the loser's keys and the old key's heirs: the heir named to a caller that holds alone, no
    // key of the loser's, one heir.
    assert.deepEqual(answers, [[409, 'key_already_replaced', true, 0, 1], [401, 'unauthorized', false, 0, 1], [403, 'not_a_member', false, 0, 1]]);
});

test('the revocation of what a subject holds against an issue by the same subject, in both orders, seen in pg_locks: an issue that commits first is revoked; one that waits for the revocation is issued after it, its administrator\'s legitimately', { timeout: 60_000 }, async (t) => {
    const revoker = (await h.signIn(OWNER, { use: 'admin' })).bearer;
    const bulk = (subject: string) => h.request('POST', `/v1/projects/${PRJ}/key-revocations`, { headers: auth(revoker), body: { heldBy: subject } });
    // The issue first: paused at its INSERT behind the subject's shared lock (the app's row held, which it reads FOR SHARE); the
    // revocation waits for the lock; the issue commits, and the revocation revokes the key it inserted.
    {
        const subject = await administrator('issues-first');
        const { bearer } = await h.signIn(subject, { use: 'admin' });
        const pause = await holding((tx) => tx`SELECT 1 FROM core.apps WHERE app_id = ${app} FOR UPDATE`);
        let issued: Promise<Reply>;
        let revoked: Promise<Reply>;
        try {
            issued = issue(bearer);
            await waiting(t, lockWaits, 1, issued, 'the issue, at the app\'s row');
            revoked = bulk(subject);
            await waiting(t, subjectLockWaits, 1, revoked, 'the revocation, at the subject\'s lock');
        } finally {
            await pause.release();
        }
        const [i, r] = [await issued, await revoked];
        assert.deepEqual([i.status, r.status, r.body], [201, 200, { revoked: 1 }]);
        const [{ revoked_at: at }] = await h.scratch.sql<Array<{ revoked_at: Date | null }>>`SELECT revoked_at FROM core.api_keys WHERE key_id = ${keyId(i)}`;
        assert.notEqual(at, null, 'the key committed first is revoked');
    }
    // The revocation first: paused at its UPDATE behind the subject's exclusive lock (a key of the subject's held); the issue waits
    // for the lock, and comes after: the key it issues is new, and the subject still administers -- the revocation took no role.
    {
        const subject = await administrator('revoked-first');
        const { bearer } = await h.signIn(subject, { use: 'admin' });
        const before = await keys.key({ projectId: PRJ, appId: app, heldBy: subject, spaceIds: [S1], createdAt: new Date(h.clock.now() - 1_000) });
        const pause = await holding((tx) => tx`SELECT 1 FROM core.api_keys WHERE key_id = ${before.keyId} FOR UPDATE`);
        let issued: Promise<Reply>;
        let revoked: Promise<Reply>;
        try {
            revoked = bulk(subject);
            await waiting(t, lockWaits, 1, revoked, 'the revocation, at the key\'s row');
            issued = issue(bearer);
            await waiting(t, subjectLockWaits, 1, issued, 'the issue, at the subject\'s lock');
        } finally {
            await pause.release();
        }
        const [r, i] = [await revoked, await issued];
        assert.deepEqual([r.status, r.body, i.status], [200, { revoked: 1 }, 201]);
        const states = await h.scratch.sql<Array<{ key_id: string; revoked: boolean }>>`SELECT key_id, revoked_at IS NOT NULL AS revoked FROM core.api_keys WHERE held_by = ${subject}`;
        assert.deepEqual(Object.fromEntries(states.map((s) => [s.key_id, s.revoked])), { [before.keyId]: true, [keyId(i)]: false }, 'the one before revoked, the one after legitimate');
    }
});

// ------------------------------------------------------------------------ a job of a key adopted or rotated since, and its retry

/** The client's id of the suite's family: 32 lowercase hex, its first digit a client's. */
const MEMORY = '0123456789abcdef0123456789abcdef';

/**
 * The facts a stage's commit reads of a key's job, in its transaction, as the stages' writer reads them (documentStages.ts, gate):
 * the key holding at the clock's instant, or not, which the stage refuses credential_revoked.
 */
const stageCommitRead = (keyIdOf: string) => h.database.db.transaction(async (tx) => {
    const { facts, keys } = await readSpaceWriteFactsOfKeys(tx, { projectId: PRJ, clusterId: S1 }, [keyIdOf], () => h.clock.now());
    return { facts, key: keys.get(keyIdOf)! };
});

test('a key adopted with a job in flight: once the key is adopted, a job enqueued with the old one is refused at its stage\'s commit, the old key not holding there; the retry with the same Idempotency-Key and the new key names that job and enqueues nothing; the new key reads it', async () => {
    const leaving = await administrator('leaving');
    const adopter = await administrator('adopter');
    const oldKey = newTestKey();
    const issued = await issue((await h.signIn(leaving, { use: 'admin' })).bearer, { operations: ['ingest'] }, oldKey);
    const oldId = keyId(issued);
    const oldBearer = (issued.body as { apiKey: string }).apiKey;
    const [{ incarnation_id: incarnation }] = await h.scratch.sql<Array<{ incarnation_id: string }>>`SELECT incarnation_id FROM core.projects WHERE project_id = ${PRJ}`;
    const digest = createHash('sha256').update(randomUUID()).digest('hex');
    const job = { jobId: mintIngestJobId(), projectId: PRJ, clusterId: S1, memoryId: MEMORY, appId: app, owner: { kind: 'app' as const, id: app },
        idempotencyKeyDigest: digest, requestFingerprint: 'f'.repeat(64), projectIncarnationId: incarnation, request: { route: 'text', source: { entityAnchors: [] } } };
    const proofOld = proveApiKey(oldBearer, oldKey.thumbprint, h.clock.now());
    const named = await enqueueIngestJobUnderApiKey(h.database.db, job, proofOld!, new Date(h.clock.now()));
    assert.ok(named !== null && named.enqueued);
    h.clock.advance(1_000);
    const newKey = newTestKey();
    const adopted = await adopt((await h.signIn(adopter, { use: 'admin' })).bearer, oldId, newKey);
    assert.equal(adopted.status, 201, JSON.stringify(adopted.body));
    const newBearer = (adopted.body as { apiKey: string }).apiKey;
    // The job's stage's commit, as the worker runs it, reads the old key not holding: credential_revoked.
    assert.equal((await stageCommitRead(oldId)).key.holds, false, 'the old key, adopted, holds at no stage\'s commit');
    // The control: the same read of the new key holds.
    assert.equal((await stageCommitRead(keyId(adopted))).key.holds, true, 'the adopted key holds');
    // The retry with the same operation's key and the new key: the same job, nothing enqueued.
    const proofNew = proveApiKey(newBearer, newKey.thumbprint, h.clock.now());
    const retried = await enqueueIngestJobUnderApiKey(h.database.db, { ...job, jobId: mintIngestJobId() }, proofNew!, new Date(h.clock.now()));
    assert.deepEqual([retried?.jobId, retried?.enqueued], [named.jobId, false], 'the lineage\'s operation: the first job, nothing twice');
    const read = await readIngestJobUnderApiKey(h.database.db, { projectId: PRJ, jobId: named.jobId }, proofNew!);
    assert.ok(read.key !== null && read.job?.jobId === named.jobId, 'the new key reads the old key\'s job');
    assert.equal(await holdsNow(oldBearer, oldKey), false);
    assert.equal(await holdsNow(newBearer, newKey), true);
});

test('the retry after a rotation finds the first time\'s job: the heir, its lineage the old key\'s, names the job its predecessor enqueued under the same Idempotency-Key, enqueues nothing, and reads it; a key of another lineage names none', async () => {
    const holder = await administrator('retries');
    const { bearer } = await h.signIn(holder, { use: 'admin' });
    const oldKey = newTestKey();
    const issued = await issue(bearer, { operations: ['ingest'] }, oldKey);
    const oldBearer = (issued.body as { apiKey: string }).apiKey;
    const [{ incarnation_id: incarnation }] = await h.scratch.sql<Array<{ incarnation_id: string }>>`SELECT incarnation_id FROM core.projects WHERE project_id = ${PRJ}`;
    const job = (memoryId: string, digest: string) => ({ jobId: mintIngestJobId(), projectId: PRJ, clusterId: S1, memoryId, appId: app, owner: { kind: 'app' as const, id: app },
        idempotencyKeyDigest: digest, requestFingerprint: 'f'.repeat(64), projectIncarnationId: incarnation, request: { route: 'text', source: { entityAnchors: [] } } });
    const digest = createHash('sha256').update(randomUUID()).digest('hex');
    const first = await enqueueIngestJobUnderApiKey(h.database.db, job('2'.repeat(32), digest), proveApiKey(oldBearer, oldKey.thumbprint, h.clock.now())!, new Date(h.clock.now()));
    assert.ok(first !== null && first.enqueued);
    h.clock.advance(1_000);
    const heirKey = newTestKey();
    const rotated = await issue(bearer, { operations: ['ingest'], replaces: keyId(issued), overlapSeconds: 0 }, heirKey);
    assert.equal(rotated.status, 201, JSON.stringify(rotated.body));
    const heirProof = proveApiKey((rotated.body as { apiKey: string }).apiKey, heirKey.thumbprint, h.clock.now())!;
    const retried = await enqueueIngestJobUnderApiKey(h.database.db, job('2'.repeat(32), digest), heirProof, new Date(h.clock.now()));
    assert.deepEqual([retried?.jobId, retried?.enqueued], [first.jobId, false], 'the first time\'s job, nothing enqueued');
    const read = await readIngestJobUnderApiKey(h.database.db, { projectId: PRJ, jobId: first.jobId }, heirProof);
    assert.ok(read.key !== null && read.job?.jobId === first.jobId, 'the heir reads its predecessor\'s job');
    // The control: a key of a lineage of its own, the same operation's key, names no job of the other's and enqueues its own.
    const strangerKey = newTestKey();
    const stranger = await issue(bearer, { operations: ['ingest'] }, strangerKey);
    const strangerProof = proveApiKey((stranger.body as { apiKey: string }).apiKey, strangerKey.thumbprint, h.clock.now())!;
    const own = await enqueueIngestJobUnderApiKey(h.database.db, job('3'.repeat(32), digest), strangerProof, new Date(h.clock.now()));
    assert.ok(own !== null && own.enqueued && own.jobId !== first.jobId);
    const none = await readIngestJobUnderApiKey(h.database.db, { projectId: PRJ, jobId: first.jobId }, strangerProof);
    assert.equal(none.key === null ? 'no key' : none.job, null, 'another lineage reads none of it');
});

// ------------------------------------------------------------------------------------------------- the instant after the lock

/** Whether a transaction holds a lock on the key's row: a FOR UPDATE NOWAIT of the suite's own, refused 55P03. */
async function keyRowLocked(id: string): Promise<boolean> {
    try {
        await h.scratch.sql.begin(async (tx) => { await tx`SELECT 1 FROM core.api_keys WHERE key_id = ${id} FOR UPDATE NOWAIT`; });
        return false;
    } catch (error) {
        if ((error as { code?: string }).code === '55P03') return true;
        throw error;
    }
}

/** How many backends wait queued on a key's row: a tuple of core.api_keys theirs, as the server says. */
async function keyRowWaits(): Promise<number> {
    return (await heldWaiters(h.scratch.sql, h.scratch.name)).filter((w) => w.tuples.includes('core.api_keys')).length;
}

test('a rotation that waited on the old key\'s row, held by a job\'s stage\'s commit, shortens it to an instant read after that lock -- never to one before the commit it waited for, which would leave a stage written with the key past the end its row says', { timeout: 60_000 }, async (t) => {
    const holder = await administrator('item-r');
    const { bearer } = await h.signIn(holder, { use: 'admin' });
    const old = keyId(await issue(bearer, { operations: ['ingest'] }));
    h.clock.advance(1_000);
    // A stage's commit stopped once its facts statement has read the key, the old key's row held FOR SHARE until the transaction ends,
    // as the stages' writer holds it (documentStages.ts, gate): its last instant is read after it.
    let atFence!: () => void;
    const fenced = new Promise<void>((resolve) => { atFence = resolve; });
    let letGo!: () => void;
    const released = new Promise<void>((resolve) => { letGo = resolve; });
    t.after(() => letGo());
    const committing = h.database.db.transaction(async (tx) => {
        const key = (await readSpaceWriteFactsOfKeys(tx, { projectId: PRJ, clusterId: S1 }, [old], () => h.clock.now())).keys.get(old)!;
        atFence();
        await released;
        return key;
    });
    committing.catch(() => {});
    await Promise.race([fenced, committing]);
    assert.equal(await keyRowLocked(old), true, 'the stage\'s commit holds the old key\'s row');
    const rotating = issue(bearer, { operations: ['ingest'], replaces: old, overlapSeconds: 0 });
    await waiting(t, keyRowWaits, 1, rotating, 'the rotation, on the old key\'s row');
    // The clock moves while the rotation waits: the commit reads its last instant after the wait, and so must the rotation.
    h.clock.advance(5_000);
    const committedAt = new Date(h.clock.now()).toISOString();
    letGo();
    const committed = await committing;
    assert.ok(committed.holds, `the stage's commit writes, the old key open at its instant: ${JSON.stringify(committed)}`);
    const rotated = await rotating;
    assert.equal(rotated.status, 201, JSON.stringify(rotated.body));
    const [{ expires_at: endsAt }] = await h.scratch.sql<Array<{ expires_at: Date }>>`SELECT expires_at FROM core.api_keys WHERE key_id = ${old}`;
    assert.equal(endsAt.toISOString(), committedAt, 'shortened, with no overlap, to the instant read after the lock: the commit\'s, never one before it');
});

// ------------------------------------------------------------------------------------------------- an app's removal and its keys

/** A key of the project as its list shows it, paged through by the keyset; undefined where no page holds it. */
async function listed(bearer: string, id: string): Promise<{ readonly revokedAt: string | null } | undefined> {
    for (let cursor = '';;) {
        const reply = await h.request('GET', `/v1/projects/${PRJ}/keys?limit=100${cursor}`, { headers: auth(bearer) });
        const page = reply.body as { data: Array<{ keyId: string; revokedAt: string | null }>; nextCursor: string | null };
        const found = page.data.find((k) => k.keyId === id);
        if (found !== undefined || page.nextCursor === null) return found;
        cursor = `&cursor=${page.nextCursor}`;
    }
}

const statusOf = (reply: Reply) => `${reply.status} ${(reply.body as { code?: string } | undefined)?.code ?? ''}`.trim();

test('an app\'s removal against an issue, a rotation and an adoption of its key, both orders: no key of the removed app holds; one committed while the removal waited keeps revoked_at NULL in its row, and the administration\'s reads say it revoked, at the removal; its rotation and its adoption are 404 as a revoked key\'s', { timeout: 90_000 }, async (t) => {
    const ownerBearer = (await h.signIn(OWNER, { use: 'admin' })).bearer;
    const removeApp = (appId: string) => h.request('DELETE', `/v1/projects/${PRJ}/apps/${appId}`, { headers: auth(ownerBearer) });
    for (const kind of ['issue', 'rotation', 'adoption'] as const) {
        for (const first of ['delegation', 'removal'] as const) {
            const what = `${kind}, the ${first} first`;
            const appId = await keys.app(PRJ);
            const holder = await administrator(`removed-${kind}`);
            const holderBearer = (await h.signIn(holder, { use: 'admin' })).bearer;
            const oldKey = newTestKey();
            const old = kind === 'issue' ? null : await issue(holderBearer, { appId }, oldKey);
            h.clock.advance(1_000);
            const actor = kind === 'adoption' ? await administrator('adopts-removed') : holder;
            const actorBearer = kind === 'adoption' ? (await h.signIn(actor, { use: 'admin' })).bearer : holderBearer;
            const newKey = newTestKey();
            const delegate = () => (kind === 'issue' ? issue(actorBearer, { appId }, newKey)
                : kind === 'rotation' ? issue(actorBearer, { appId, replaces: keyId(old!), overlapSeconds: 60 }, newKey) : adopt(actorBearer, keyId(old!), newKey));
            let delegated: Promise<Reply>;
            let removed: Promise<Reply>;
            if (first === 'delegation') {
                // Paused at its INSERT's foreign key on the holder's account, its source read and locked -- the app's row for an issue,
                // the old key's for a replacement --; the removal, an instant later, waits on what the delegation locked.
                const pause = await holding((tx) => tx`SELECT 1 FROM core.users WHERE subject = ${actor} FOR UPDATE`);
                try {
                    delegated = delegate();
                    await waiting(t, lockWaits, 1, delegated, `${what}: the delegation, at its foreign key`);
                    h.clock.advance(1_000);
                    removed = removeApp(appId);
                    await waiting(t, lockWaits, 2, removed, `${what}: the removal, behind the delegation`);
                } finally {
                    await pause.release();
                }
            } else {
                // Paused at its audit line's foreign key on the project, the tombstone and the keys written; the delegation waits behind it.
                const pause = await holding((tx) => tx`SELECT 1 FROM core.projects WHERE project_id = ${PRJ} FOR UPDATE`);
                try {
                    removed = removeApp(appId);
                    await waiting(t, lockWaits, 1, removed, `${what}: the removal, at its audit line`);
                    delegated = delegate();
                    await waiting(t, lockWaits, 2, delegated, `${what}: the delegation, behind the removal`);
                } finally {
                    await pause.release();
                }
            }
            const [dg, rm] = [await delegated, await removed];
            assert.equal(rm.status, 204, `${what}: the removal`);
            const oldHolds = old === null ? false : await holdsNow((old.body as { apiKey: string }).apiKey, oldKey);
            if (first === 'removal') {
                const [{ n }] = await h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.api_keys WHERE app_id = ${appId}`;
                assert.deepEqual([statusOf(dg), n, oldHolds], [kind === 'issue' ? '404 app_not_found' : '404 key_not_found', old === null ? 0 : 1, false], `${what}: nothing written`);
                continue;
            }
            assert.equal(dg.status, 201, `${what}: ${JSON.stringify(dg.body)}`);
            const made = dg.body as { keyId: string; apiKey: string };
            const [{ revoked_at: row, deleted_at: removedAt }] = await h.scratch.sql<Array<{ revoked_at: Date | null; deleted_at: Date }>>`
                SELECT k.revoked_at, a.deleted_at FROM core.api_keys k JOIN core.apps a ON a.app_id = k.app_id WHERE k.key_id = ${made.keyId}`;
            // The removal's instant is the later of its own and its key's creation, the removal having come after the delegation's.
            const seen = {
                row, holds: await holdsNow(made.apiKey, newKey), oldHolds,
                getKey: ((await h.request('GET', `/v1/projects/${PRJ}/keys/${made.keyId}`, { headers: auth(ownerBearer) })).body as { revokedAt: string | null }).revokedAt,
                listKeys: (await listed(ownerBearer, made.keyId))?.revokedAt,
                rotation: statusOf(await issue(actorBearer, { appId, replaces: made.keyId, overlapSeconds: 0 })),
                adoption: statusOf(await adopt(ownerBearer, made.keyId)),
            };
            assert.deepEqual(seen, {
                row: null, holds: false, oldHolds: false, getKey: removedAt.toISOString(), listKeys: removedAt.toISOString(), rotation: '404 key_not_found', adoption: '404 key_not_found',
            }, what);
        }
    }
});
