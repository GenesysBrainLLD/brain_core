// @lesson: the end of a grant ends its subject's right to hold keys, and is a killer (tools/census/killers.test.ts): an administrator removed,
// behind their exclusive lock, the caller read again in the statement that ends the grant, rolled back whole where it does not hold. From
// the commit no key of theirs holds in the project -- read in both forms of the rule --, and none is revoked: another administrator adopts
// one, and it holds. Against an issue, a rotation, an adoption and a revocation, and a key's write at its commit, each in both orders, and
// two removals of each other; the delegations through the keys' routes, the removal through its step, as its route runs it. An order is
// forced by a row or a lock the suite holds and seen in pg_locks, never timed.

import { after, before, test, type TestContext } from 'node:test';
import { heldWaiters, heldWaits, waitsOf } from './testing/waits.ts';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { projectIdOf, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { keyProofOf, newTestKey, type TestKey } from '../../../../packages/seal/src/testing/signers.ts';
import { bearerSecretHash } from '../bearer/bearerSecret.ts';
import { ORIGIN, rows, startHarness, type Harness, type Reply } from '../http/testing/harness.ts';
import { proveApiKey } from '../keys/apiKeys.ts';
import type { GrantEnded, SessionProof } from '../session/ports.ts';
import { administrationRefusal, readAdministrationCaller, type AdministrationRefusal } from './administration.ts';
import { readApiKey } from './apiKeys.ts';
import { PostgresSessionStore } from './authenticationSessions.ts';
import { claimAccountPort } from './accountPort.ts';
import { addAdministrator, addMember, removeMember } from './people.ts';
import { readSpaceWriteFactsOfKeys } from './spaceWriteFacts.ts';
import { apiKeyWorld, type WrittenKey } from './testing/apiKeyWorld.ts';

let h: Harness;
let keys: ReturnType<typeof apiKeyWorld>;
const PRJ = projectIdOf('removal');
const S1 = spaceIdOf('s1');
const OWNER = 'owner-removal';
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
/** A subject of the suite's own, an administrator of the project by a live grant, given a minute before the clock's instant unless `at` says. */
async function administrator(prefix: string, at: number = h.clock.now() - 60_000): Promise<string> {
    const subject = `${prefix}-${++made}`;
    await keys.admin(PRJ, subject, OWNER);
    await h.scratch.sql`UPDATE core.project_admins SET granted_at = ${new Date(at)} WHERE project_id = ${PRJ} AND subject = ${subject}`;
    return subject;
}

const seconds = () => Math.floor(h.clock.now() / 1000);
const auth = (bearer: string) => ({ authorization: `Bearer ${bearer}`, 'idempotency-key': randomUUID() });

/** An administrator's session of `subject`: its bearer, and the proof its statements carry, at the clock's instant. */
async function signedIn(subject: string): Promise<{ readonly bearer: string; proof(): SessionProof }> {
    const { bearer, key } = await h.signIn(subject, { use: 'admin' });
    return { bearer, proof: () => ({ tokenHash: bearerSecretHash(bearer), at: h.clock.now(), thumbprint: key.thumbprint }) };
}

function issue(bearer: string, extra: Record<string, unknown> = {}, key: TestKey = newTestKey()): Promise<Reply> {
    const target = `/v1/projects/${PRJ}/keys`;
    return h.request('POST', target, { headers: auth(bearer),
        body: { appId: app, spaces: [S1], operations: ['ingest'], clientKey: key.jwk, clientKeyProof: keyProofOf(key, { htu: `${ORIGIN}${target}`, iat: seconds(), bearer }), ...extra } });
}

function adopt(bearer: string, keyId: string, key: TestKey = newTestKey()): Promise<Reply> {
    const target = `/v1/projects/${PRJ}/keys/${keyId}/adoptions`;
    return h.request('POST', target, { headers: auth(bearer), body: { clientKey: key.jwk, clientKeyProof: keyProofOf(key, { htu: `${ORIGIN}${target}`, iat: seconds(), bearer }) } });
}

const idOf = (reply: Reply) => (reply.body as { keyId: string }).keyId;
const statusOf = (reply: Reply) => `${reply.status} ${(reply.body as { code?: string } | undefined)?.code ?? ''}`.trim();

/** A removal as its route makes it: the caller read before any lock, its refusal; then the step behind the subject's lock, rolled back whole where the caller does not hold. */
async function remove(proof: SessionProof, subject: string, inside: (ended: GrantEnded) => Promise<void> = async () => {}): Promise<'removed' | 'nothing' | 'owner' | `refused before the lock: ${AdministrationRefusal}` | `rolled back: ${AdministrationRefusal}`> {
    const refusal = administrationRefusal(await readAdministrationCaller(h.database.db, proof, PRJ), 'admin');
    if (refusal !== null) return `refused before the lock: ${refusal}`;
    class RolledBack extends Error { readonly ended: GrantEnded; constructor(ended: GrantEnded) { super('rolled back'); this.ended = ended; } }
    try {
        const ended = await new PostgresSessionStore(h.database.db).forSubject(subject, 'revoke', async (tx) => {
            const came = await tx.endGrant({ proof, projectId: PRJ, at: h.clock.now() });
            await inside(came);
            if (!came.callerOk) throw new RolledBack(came);
            return came;
        });
        return ended.owner ? 'owner' : ended.ended ? 'removed' : 'nothing';
    } catch (error) {
        if (!(error instanceof RolledBack)) throw error;
        const why = administrationRefusal(error.ended.caller, 'admin');
        assert.ok(why !== null, 'a caller that does not hold has its refusal');
        return `rolled back: ${why}`;
    }
}

/** The administration given to `subject` again, by the caller of `proof`, at the clock's instant. */
const givenAgain = async (proof: SessionProof, subject: string) => assert.equal((await addAdministrator(h.database.db, proof, PRJ, subject, h.clock.now())).administrator?.role, 'admin');

/** A key of `subject`'s, written as an issuance writes one, a second old. */
const keyOf = (subject: string): Promise<WrittenKey> => keys.key({ projectId: PRJ, appId: app, heldBy: subject, spaceIds: [S1], operations: ['ingest'], createdAt: new Date(h.clock.now() - 1_000) });

/** Whether a key holds now, in the request's form of the rule and in the commit's. */
async function holds(key: { readonly keyId: string; readonly bearer: string; readonly thumbprint: string }): Promise<[boolean, boolean]> {
    const request = (await readApiKey(h.database.db, proveApiKey(key.bearer, key.thumbprint, h.clock.now())!)).key !== null;
    const commit = await h.database.db.transaction((tx) => readSpaceWriteFactsOfKeys(tx, { projectId: PRJ, clusterId: S1 }, [key.keyId], () => h.clock.now()));
    return [request, commit.keys.get(key.keyId)?.holds === true];
}
const written = (key: WrittenKey) => ({ keyId: key.keyId, bearer: key.bearer, thumbprint: key.client.thumbprint });
const issued = (reply: Reply, key: TestKey) => ({ keyId: idOf(reply), bearer: (reply.body as { apiKey: string }).apiKey, thumbprint: key.thumbprint });

const grantOf = async (subject: string) => (await h.scratch.sql<Array<{ revoked_at: Date | null; revoked_by: string | null }>>`SELECT revoked_at, revoked_by FROM core.project_admins WHERE project_id = ${PRJ} AND subject = ${subject}`)[0];
const revokedOf = async (keyId: string) => (await h.scratch.sql<Array<{ revoked_at: Date | null }>>`SELECT revoked_at FROM core.api_keys WHERE key_id = ${keyId}`)[0]?.revoked_at ?? null;
const audited = async (subject: string) => (await h.scratch.sql<Array<{ line: string }>>`SELECT actor_id || ' ' || action || ' ' || target_collection AS line FROM core.audit_logs
    WHERE project_id = ${PRJ} AND target_doc_path = ${`project_admins:${subject}`} ORDER BY occurred_at`).map((r) => r.line);

/** A transaction of the suite's that holds what `statement` locks until released, and its backend's pid. */
async function holding(statement: (tx: typeof h.scratch.sql) => Promise<unknown>): Promise<{ readonly release: () => Promise<void>; readonly pid: number }> {
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let taken!: (pid: number) => void;
    const held = new Promise<number>((resolve) => { taken = resolve; });
    const done = h.scratch.sql.begin(async (tx) => {
        await statement(tx as unknown as typeof h.scratch.sql);
        taken((await tx<Array<{ pid: number }>>`SELECT pg_catalog.pg_backend_pid() AS pid`)[0]!.pid);
        await released;
    });
    const pid = await Promise.race([held, done.then(() => { throw new Error('the hold ended before it held'); })]);
    return { pid, release: async () => { release(); await done; } };
}

/** What `pending` comes to, failing at once where a backend waits on one of `pids`, or one of them waits, whatever the name, before it settles. */
async function unwaited<T>(t: TestContext, pending: Promise<T>, pids: readonly number[], what: string): Promise<T> {
    let settled = false;
    pending.then(() => { settled = true; }, () => { settled = true; });
    while (!settled) {
        const waits = await waitsOf(h.scratch.sql, pids);
        if (waits.length > 0) throw new Error(`${what}: ${JSON.stringify(waits)}`);
        if (t.signal.aborted) throw new Error(`the test ran out of time: ${what}`);
    }
    return await pending;
}
/** The grant's row of `subject` held: a removal of them waits on it inside its statement, behind their exclusive lock. */
const holdingGrant = (subject: string) => holding((tx) => tx`SELECT 1 FROM core.project_admins WHERE project_id = ${PRJ} AND subject = ${subject} FOR UPDATE`);
/** The lock of `subject` held as a killer of theirs holds it. */
const holdingLock = (subject: string) => holding((tx) => tx`SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(${JSON.stringify(['authentication', subject])}, 0))`);
/** What a delegation of `subject`'s pauses on at its INSERT's foreign key, behind their shared lock. */
const holdingAccount = (subject: string) => holding((tx) => tx`SELECT 1 FROM core.users WHERE subject = ${subject} FOR UPDATE`);

const count = async (query: Promise<Array<{ n: number }>>) => (await query)[0]?.n ?? 0;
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

const WAITS = { timeout: 60_000 };

// ------------------------------------------------------------------------------------------------- what a removal does

test('an administrator removed: the grant ended with who and when, its audit line; no key of theirs holds from the commit, in either form of the rule, and none is revoked; their grant of another project in force; asked again, and of a person who administers nothing, nothing ended or written', async () => {
    const owner = await signedIn(OWNER);
    const removed = await administrator('removed');
    const key = await keyOf(removed);
    // They administer another project too, and hold a key there.
    const [elsewhere, owns] = ['prj-removal-elsewhere', 'owner-elsewhere'];
    await rows(h).project(elsewhere, owns);
    await rows(h).space(elsewhere, S1);
    await keys.admin(elsewhere, removed, owns);
    const there = await keys.key({ projectId: elsewhere, appId: await keys.app(elsewhere), heldBy: removed, spaceIds: [S1], createdAt: new Date(h.clock.now() - 1_000) });
    assert.deepEqual(await holds(written(key)), [true, true], 'the control: it holds before');
    h.clock.advance(1_000);
    assert.equal(await remove(owner.proof(), removed), 'removed');
    assert.deepEqual({ ...await grantOf(removed) }, { revoked_at: new Date(h.clock.now()), revoked_by: OWNER });
    assert.ok((await readApiKey(h.database.db, proveApiKey(there.bearer, there.client.thumbprint, h.clock.now())!)).key !== null, 'their grant of another project in force, and their key there');
    assert.deepEqual([await holds(written(key)), await revokedOf(key.keyId), await audited(removed)], [[false, false], null, [`${OWNER} administrator_removed project_admins`]]);
    const before = await h.scratch.sql`SELECT xmin::text AS version FROM core.project_admins WHERE project_id = ${PRJ} AND subject = ${removed}`;
    h.clock.advance(1_000);
    assert.equal(await remove(owner.proof(), removed), 'nothing');
    assert.equal(await remove(owner.proof(), 'never-an-administrator'), 'nothing');
    assert.deepEqual(await h.scratch.sql`SELECT xmin::text AS version FROM core.project_admins WHERE project_id = ${PRJ} AND subject = ${removed}`, before);
    assert.deepEqual([await audited(removed), await audited('never-an-administrator')], [[`${OWNER} administrator_removed project_admins`], []]);
    // A grant given by a clock ahead of the remover's: ended at its own instant, never before it was given.
    const ahead = h.clock.now() + 60_000;
    const late = await administrator('granted-ahead', ahead);
    assert.equal(await remove(owner.proof(), late), 'removed');
    assert.deepEqual((await grantOf(late))?.revoked_at, new Date(ahead));
});

test('another administrator adopts a key of one removed: the new key holds, and the old one is revoked', async () => {
    const [removed, adopter] = [await administrator('left'), await administrator('adopts')];
    const key = await keyOf(removed);
    assert.equal(await remove((await signedIn(OWNER)).proof(), removed), 'removed');
    const client = newTestKey();
    const adopted = await adopt((await signedIn(adopter)).bearer, key.keyId, client);
    assert.equal(adopted.status, 201, JSON.stringify(adopted.body));
    assert.deepEqual([await holds(issued(adopted, client)), await holds(written(key)), await revokedOf(key.keyId) === null], [[true, true], [false, false], false]);
});

test('a key whose holder\'s grant was ended is refused, and refused again once the grant is given back, in both forms of the rule, adopted meanwhile or not; one issued after holds', async () => {
    const [back, adopter] = [await administrator('back'), await administrator('adopts')];
    const [kept, taken] = [await keyOf(back), await keyOf(back)];
    const owner = await signedIn(OWNER);
    assert.equal(await remove(owner.proof(), back), 'removed');
    assert.equal((await adopt((await signedIn(adopter)).bearer, taken.keyId)).status, 201);
    await givenAgain(owner.proof(), back);
    assert.deepEqual([await holds(written(kept)), await holds(written(taken))], [[false, false], [false, false]]);
    const client = newTestKey();
    assert.deepEqual(await holds(issued(await issue((await signedIn(back)).bearer, {}, client), client)), [true, true]);
});

test('the owner is never removed: said so, and nothing written, a grant of the owner\'s own in force among the rows', async () => {
    const other = await signedIn(await administrator('removes-the-owner'));
    await h.scratch.sql`INSERT INTO core.project_admins (project_id, subject, granted_by) VALUES (${PRJ}, ${OWNER}, 'before')`;
    const key = await keyOf(OWNER);
    assert.equal(await remove(other.proof(), OWNER), 'owner');
    assert.deepEqual([(await grantOf(OWNER))?.revoked_at, await audited(OWNER), await holds(written(key))], [null, [], [true, true]]);
    await h.scratch.sql`DELETE FROM core.project_admins WHERE project_id = ${PRJ} AND subject = ${OWNER}`;
});

test('an administrator removes themself: their grant ended, their session administering nothing from the commit', async () => {
    const self = await administrator('leaves');
    const session = await signedIn(self);
    const key = await keyOf(self);
    assert.equal(await remove(session.proof(), self), 'removed');
    assert.deepEqual([(await grantOf(self))?.revoked_by, await holds(written(key))], [self, [false, false]]);
    assert.equal(await remove(session.proof(), self), 'refused before the lock: not_a_member');
});

// ------------------------------------------------------------------------------------------------- against the delegations

for (const first of ['issue', 'removal'] as const) {
    test(`an issue by the one removed, the ${first} first: no key of theirs holds after`, WAITS, async (t) => {
        const subject = await administrator('issues');
        const session = await signedIn(subject);
        const owner = await signedIn(OWNER);
        const client = newTestKey();
        const pause = first === 'issue' ? await holdingAccount(subject) : await holdingGrant(subject);
        let reply: Promise<Reply>;
        let removal: ReturnType<typeof remove>;
        try {
            if (first === 'issue') {
                reply = issue(session.bearer, {}, client);
                await waiting(t, lockWaits, 1, reply, 'the issue, at its INSERT');
                removal = remove(owner.proof(), subject);
                await waiting(t, subjectLockWaits, 1, removal, 'the removal, at the subject\'s lock');
            } else {
                removal = remove(owner.proof(), subject);
                await waiting(t, lockWaits, 1, removal, 'the removal, at the grant\'s row');
                reply = issue(session.bearer, {}, client);
                await waiting(t, subjectLockWaits, 1, reply, 'the issue, at the subject\'s lock');
            }
        } finally {
            await pause.release();
        }
        assert.equal(await removal, 'removed');
        const answer = await reply;
        assert.equal(statusOf(answer), first === 'issue' ? '201' : '403 not_a_member');
        const held = await h.scratch.sql<Array<{ key_id: string }>>`SELECT key_id FROM core.api_keys WHERE held_by = ${subject}`;
        assert.equal(held.length, first === 'issue' ? 1 : 0);
        if (first === 'issue') {
            assert.deepEqual([await holds(issued(answer, client)), await revokedOf(idOf(answer))], [[false, false], null]);
            await givenAgain(owner.proof(), subject);
            assert.deepEqual(await holds(issued(answer, client)), [false, false], 'nor with the grant given again');
        }
    });

    test(`a rotation by the one removed, the ${first === 'issue' ? 'rotation' : first} first: neither key of the lineage holds after`, WAITS, async (t) => {
        const subject = await administrator('rotates');
        const session = await signedIn(subject);
        const owner = await signedIn(OWNER);
        const [oldClient, client] = [newTestKey(), newTestKey()];
        const old = await issue(session.bearer, {}, oldClient);
        h.clock.advance(1_000);
        const pause = first === 'issue' ? await holdingAccount(subject) : await holdingGrant(subject);
        let reply: Promise<Reply>;
        let removal: ReturnType<typeof remove>;
        try {
            if (first === 'issue') {
                reply = issue(session.bearer, { replaces: idOf(old), overlapSeconds: 60 }, client);
                await waiting(t, lockWaits, 1, reply, 'the rotation, at its INSERT');
                removal = remove(owner.proof(), subject);
                await waiting(t, subjectLockWaits, 1, removal, 'the removal, at the subject\'s lock');
            } else {
                removal = remove(owner.proof(), subject);
                await waiting(t, lockWaits, 1, removal, 'the removal, at the grant\'s row');
                reply = issue(session.bearer, { replaces: idOf(old), overlapSeconds: 60 }, client);
                await waiting(t, subjectLockWaits, 1, reply, 'the rotation, at the subject\'s lock');
            }
        } finally {
            await pause.release();
        }
        assert.equal(await removal, 'removed');
        const answer = await reply;
        assert.equal(statusOf(answer), first === 'issue' ? '201' : '403 not_a_member');
        for (const when of ['removed', 'the grant given again']) {
            assert.deepEqual(await holds(issued(old, oldClient)), [false, false], `${when}: the old key, within its overlap where it was rotated`);
            if (first === 'issue') assert.deepEqual(await holds(issued(answer, client)), [false, false], `${when}: the heir`);
            if (when === 'removed') await givenAgain(owner.proof(), subject);
        }
    });

    test(`an adoption by the one removed of another's key, the ${first === 'issue' ? 'adoption' : first} first: no key of theirs holds after, and the other's is its holder's where the adoption wrote nothing`, WAITS, async (t) => {
        const [subject, holder] = [await administrator('adopts'), await administrator('holds')];
        const session = await signedIn(subject);
        const owner = await signedIn(OWNER);
        const old = await keyOf(holder);
        const client = newTestKey();
        const pause = first === 'issue' ? await holdingAccount(subject) : await holdingGrant(subject);
        let reply: Promise<Reply>;
        let removal: ReturnType<typeof remove>;
        try {
            if (first === 'issue') {
                reply = adopt(session.bearer, old.keyId, client);
                await waiting(t, lockWaits, 1, reply, 'the adoption, at its INSERT');
                removal = remove(owner.proof(), subject);
                await waiting(t, subjectLockWaits, 1, removal, 'the removal, at the subject\'s lock');
            } else {
                removal = remove(owner.proof(), subject);
                await waiting(t, lockWaits, 1, removal, 'the removal, at the grant\'s row');
                reply = adopt(session.bearer, old.keyId, client);
                await waiting(t, subjectLockWaits, 1, reply, 'the adoption, at the subject\'s lock');
            }
        } finally {
            await pause.release();
        }
        assert.equal(await removal, 'removed');
        const answer = await reply;
        assert.equal(statusOf(answer), first === 'issue' ? '201' : '403 not_a_member');
        assert.deepEqual(await holds(written(old)), first === 'issue' ? [false, false] : [true, true], 'the key adopted');
        if (first === 'issue') {
            assert.deepEqual(await holds(issued(answer, client)), [false, false], 'the heir');
            await givenAgain(owner.proof(), subject);
            assert.deepEqual(await holds(issued(answer, client)), [false, false], 'nor with the grant given again');
        }
    });

    test(`an adoption by another of a key of the one removed, the ${first === 'issue' ? 'adoption' : first} in flight first: the adopter's key holds, and the one removed holds none`, WAITS, async (t) => {
        const [subject, adopter] = [await administrator('removed'), await administrator('adopts')];
        const session = await signedIn(adopter);
        const owner = await signedIn(OWNER);
        const old = await keyOf(subject);
        const client = newTestKey();
        const pause = first === 'issue' ? await holdingAccount(adopter) : await holdingGrant(subject);
        let reply: Promise<Reply>;
        let removal: ReturnType<typeof remove>;
        try {
            if (first === 'issue') {
                reply = adopt(session.bearer, old.keyId, client);
                await waiting(t, lockWaits, 1, reply, 'the adoption, at its INSERT');
                removal = remove(owner.proof(), subject);
                assert.equal(await removal, 'removed', 'the adopter\'s lock is no lock of the subject\'s');
            } else {
                removal = remove(owner.proof(), subject);
                await waiting(t, lockWaits, 1, removal, 'the removal, at the grant\'s row');
                reply = adopt(session.bearer, old.keyId, client);
                assert.equal((await reply).status, 201, 'the adoption waits for no removal of the holder');
            }
        } finally {
            await pause.release();
        }
        assert.equal(await removal, 'removed');
        const answer = await reply;
        assert.equal(answer.status, 201, JSON.stringify(answer.body));
        assert.deepEqual([await holds(issued(answer, client)), await holds(written(old))], [[true, true], [false, false]]);
    });

    test(`a revocation of a key by the one removed, the ${first === 'issue' ? 'revocation' : first} first: revoked on the caller it read, or refused; no key of theirs holds after`, WAITS, async (t) => {
        const subject = await administrator('revokes');
        const session = await signedIn(subject);
        const owner = await signedIn(OWNER);
        const key = await keyOf(subject);
        const revoke = () => h.request('DELETE', `/v1/projects/${PRJ}/keys/${key.keyId}`, { headers: auth(session.bearer) });
        if (first === 'issue') {
            const pause = await holding((tx) => tx`SELECT 1 FROM core.api_keys WHERE key_id = ${key.keyId} FOR UPDATE`);
            let reply: Promise<Reply>;
            try {
                reply = revoke();
                await waiting(t, lockWaits, 1, reply, 'the revocation, at the key\'s row');
                assert.equal(await remove(owner.proof(), subject), 'removed', 'a removal waits for no key');
            } finally {
                await pause.release();
            }
            assert.equal((await reply).status, 204);
            assert.notEqual(await revokedOf(key.keyId), null);
        } else {
            assert.equal(await remove(owner.proof(), subject), 'removed');
            assert.deepEqual([statusOf(await revoke()), await revokedOf(key.keyId)], ['403 not_a_member', null]);
        }
        assert.deepEqual(await holds(written(key)), [false, false]);
    });

    test(`a key's write at its commit, the ${first === 'issue' ? 'commit' : first} first: it commits before the removal, which waits for it, or the key holds no longer there`, WAITS, async (t) => {
        const subject = await administrator('writes');
        const owner = await signedIn(OWNER);
        const key = await keyOf(subject);
        let letGo!: () => void;
        const gate = new Promise<void>((resolve) => { letGo = resolve; });
        t.after(() => letGo());
        let reached!: () => void;
        const there = new Promise<void>((resolve) => { reached = resolve; });
        /** A stage's commit of the key's write: its facts read under their locks, which it holds to its end, stopped there when told. */
        const commit = (stops: boolean) => h.database.db.transaction(async (tx) => {
            const facts = await readSpaceWriteFactsOfKeys(tx, { projectId: PRJ, clusterId: S1 }, [key.keyId], () => h.clock.now());
            if (stops) { reached(); await gate; }
            return facts.keys.get(key.keyId)?.holds === true;
        });
        if (first === 'issue') {
            const committing = commit(true);
            await there;
            const removal = remove(owner.proof(), subject);
            await waiting(t, lockWaits, 1, removal, 'the removal, at the grant the commit holds');
            letGo();
            assert.deepEqual([await committing, await removal], [true, 'removed']);
        } else {
            const removal = remove(owner.proof(), subject, async () => { reached(); await gate; });
            await there;
            const committing = commit(false);
            await waiting(t, lockWaits, 1, committing, 'the commit, at the grant the removal holds');
            letGo();
            assert.deepEqual([await removal, await committing], ['removed', false]);
        }
        assert.equal(await commit(false), false, 'and at the next commit');
        await givenAgain(owner.proof(), subject);
        assert.equal(await commit(false), false, 'nor with the grant given again');
    });
}

// ------------------------------------------------------------------------------------------------- its caller, read again

test('a removal whose caller changed while it waited for the lock is rolled back whole, nothing ended and no audit line, its refusal the caller\'s as the step\'s own statement read it; the control, the caller kept, removes', WAITS, async (t) => {
    const seen: Record<string, unknown> = {};
    for (const change of ['nothing', 'its grant ended', 'its grant ended, the caller a member', 'its session revoked', 'the project tombstoned'] as const) {
        const [caller, subject] = [await administrator('caller'), await administrator('target')];
        if (change === 'its grant ended, the caller a member') await rows(h).member(PRJ, S1, caller);
        const session = await signedIn(caller);
        const sentinel = await holdingLock(subject);
        let removal: ReturnType<typeof remove>;
        try {
            removal = remove(session.proof(), subject);
            await waiting(t, subjectLockWaits, 1, removal, `${change}: the removal, at the subject's lock`);
            if (change.startsWith('its grant ended')) await h.scratch.sql`UPDATE core.project_admins SET revoked_at = granted_at, revoked_by = ${OWNER} WHERE project_id = ${PRJ} AND subject = ${caller}`;
            else if (change === 'its session revoked') await h.scratch.sql`UPDATE core.authentication_sessions SET revoked_at = created_at WHERE token_hash = ${bearerSecretHash(session.bearer)}`;
            else if (change === 'the project tombstoned') await h.scratch.sql`UPDATE core.projects SET deleted_at = now() WHERE project_id = ${PRJ}`;
        } finally {
            await sentinel.release();
        }
        seen[change] = [await removal, (await grantOf(subject))?.revoked_at === null, (await audited(subject)).length];
        if (change === 'the project tombstoned') await h.scratch.sql`UPDATE core.projects SET deleted_at = NULL WHERE project_id = ${PRJ}`;
    }
    assert.deepEqual(seen, {
        nothing: ['removed', false, 1],
        'its grant ended': ['rolled back: not_a_member', true, 0],
        'its grant ended, the caller a member': ['rolled back: operation_not_permitted', true, 0],
        'its session revoked': ['rolled back: unauthorized', true, 0],
        'the project tombstoned': ['rolled back: project_not_found', true, 0],
    });
});

test('two administrators removing each other: both statements before either commit, both removed and no key of either holds; the second\'s statement after the first\'s commit, rolled back, nothing written; serially, the second refused before any lock', WAITS, async (t) => {
    /** Two administrators, each with a key and a session. */
    const pair = async () => {
        const [a, b] = [await administrator('mutual-a'), await administrator('mutual-b')];
        return { a, b, keyA: await keyOf(a), keyB: await keyOf(b), byA: await signedIn(a), byB: await signedIn(b) };
    };
    {
        const c = await pair();
        const done = [0, 1].map(() => { let resolve!: () => void; const promise = new Promise<void>((r) => { resolve = r; }); return { promise, resolve }; });
        let letGo!: () => void;
        const both = new Promise<void>((resolve) => { letGo = resolve; });
        t.after(() => letGo());
        const removals = [remove(c.byA.proof(), c.b, async () => { done[0]!.resolve(); await both; }), remove(c.byB.proof(), c.a, async () => { done[1]!.resolve(); await both; })];
        await Promise.all(done.map((d) => d.promise));
        letGo();
        assert.deepEqual(await Promise.all(removals), ['removed', 'removed']);
        assert.deepEqual([await holds(written(c.keyA)), await holds(written(c.keyB))], [[false, false], [false, false]]);
    }
    {
        const c = await pair();
        const sentinel = await holdingLock(c.a);
        let second: ReturnType<typeof remove>;
        try {
            second = remove(c.byB.proof(), c.a);
            await waiting(t, subjectLockWaits, 1, second, 'B\'s removal of A, its caller read, at A\'s lock');
            assert.equal(await remove(c.byA.proof(), c.b), 'removed');
        } finally {
            await sentinel.release();
        }
        assert.equal(await second, 'rolled back: not_a_member');
        assert.deepEqual([(await grantOf(c.a))?.revoked_at, await audited(c.a), await holds(written(c.keyA)), await holds(written(c.keyB))], [null, [], [true, true], [false, false]]);
    }
    {
        const c = await pair();
        assert.equal(await remove(c.byA.proof(), c.b), 'removed');
        const sentinel = await holdingLock(c.a);
        try {
            assert.equal(await unwaited(t, remove(c.byB.proof(), c.a), [sentinel.pid], 'B asked A\'s lock'), 'refused before the lock: not_a_member');
        } finally {
            await sentinel.release();
        }
    }
});

// ------------------------------------------------------------------------------------------------- what the one removed has in flight

/** A removal of `subject`, its statement run and its commit held until released. */
async function removalHeld(t: TestContext, by: { proof(): SessionProof }, subject: string): Promise<{ readonly release: () => void; readonly done: ReturnType<typeof remove> }> {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    t.after(() => release());
    let reached!: () => void;
    const there = new Promise<void>((resolve) => { reached = resolve; });
    const done = remove(by.proof(), subject, async () => { reached(); await gate; });
    done.catch(() => {});
    await Promise.race([there, done]);
    return { release, done };
}

/** How many audit lines of the project name `actor` as who acted. */
const acts = (actor: string) => count(h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.audit_logs WHERE project_id = ${PRJ} AND actor_id = ${actor}`);
const memberOf = async (subject: string) => (await h.scratch.sql<Array<{ deleted_at: Date | null }>>`SELECT deleted_at FROM core.cluster_members WHERE project_id = ${PRJ} AND cluster_id = ${S1} AND subject = ${subject}`)[0];

test('a write of the project\'s people by an administrator being removed, the removal first: it waits for it at its caller\'s own lock and is refused, nothing written and no grant revived -- an add of themself, of one removed with them, of one removed before, of a person never there; a member added, a member removed', WAITS, async (t) => {
    const owner = await signedIn(OWNER);
    for (const what of ['themself', 'one removed with them', 'one removed before', 'a person never there', 'a member added', 'a member removed'] as const) {
        const [caller, other] = [await administrator('going'), await administrator('going-too')];
        const [key, session, person] = [await keyOf(caller), await signedIn(caller), `person-${++made}`];
        if (what === 'a member removed') await rows(h).member(PRJ, S1, person);
        if (what === 'one removed before') assert.equal(await remove(owner.proof(), other), 'removed');
        const removals = [await removalHeld(t, owner, caller), ...(what === 'one removed with them' ? [await removalHeld(t, owner, other)] : [])];
        const at = h.clock.now();
        const add = (subject: string) => addAdministrator(h.database.db, session.proof(), PRJ, subject, at);
        const write = what === 'themself' ? add(caller) : what === 'a person never there' ? add(person)
            : what === 'a member added' ? addMember(h.database.db, session.proof(), PRJ, S1, person, at)
                : what === 'a member removed' ? removeMember(h.database.db, session.proof(), PRJ, S1, person, at) : add(other);
        write.catch(() => {});
        await waiting(t, subjectLockWaits, 1, write, `${what}: the write, at its caller's lock`);
        for (const removal of removals) removal.release();
        for (const removal of removals) assert.equal(await removal.done, 'removed', what);
        assert.equal(administrationRefusal((await write).caller, 'admin'), 'not_a_member', `${what}: as after the removal`);
        assert.deepEqual([(await grantOf(caller))?.revoked_by, await acts(caller), await holds(written(key))], [OWNER, 0, [false, false]], what);
        if (what === 'one removed with them' || what === 'one removed before') assert.equal((await grantOf(other))?.revoked_by, OWNER, what);
        if (what === 'a person never there' || what === 'a member added') assert.equal(await count(h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.users WHERE subject = ${person}`), 0, what);
        if (what === 'a member removed') assert.equal((await memberOf(person))?.deleted_at, null, what);
    }
});

test('a write of the project\'s people by an administrator, its commit first: the removal of them waits for it at their lock, so that after the removal\'s commit nothing of theirs commits', WAITS, async (t) => {
    const owner = await signedIn(OWNER);
    const [caller, third] = [await administrator('goes-after'), `third-${++made}`];
    const session = await signedIn(caller);
    const pause = await holding((tx) => tx`SELECT 1 FROM core.projects WHERE project_id = ${PRJ} FOR UPDATE`);
    let add: ReturnType<typeof addAdministrator>;
    let removal: ReturnType<typeof remove>;
    try {
        add = addAdministrator(h.database.db, session.proof(), PRJ, third, h.clock.now());
        await waiting(t, lockWaits, 1, add, 'the add, behind its caller\'s lock, at the project\'s row');
        removal = remove(owner.proof(), caller);
        await waiting(t, subjectLockWaits, 1, removal, 'the removal, at the caller\'s lock');
    } finally {
        await pause.release();
    }
    assert.deepEqual([(await add).administrator?.grantedBy, await removal], [caller, 'removed']);
    assert.deepEqual([(await grantOf(third))?.revoked_at, (await grantOf(caller))?.revoked_by, await acts(caller)], [null, OWNER, 1]);
});

test('a write of the project\'s people whose caller is ended while it waits at their lock reads them again behind it: its session revoked, another of theirs live, 401; its key rotated out, 401; their grant ended, 403, or the member\'s where they are one; the control, nothing changed, written', WAITS, async (t) => {
    const seen: Record<string, unknown> = {};
    for (const change of ['nothing', 'its session revoked', 'its session\'s end moved to the instant', 'its key rotated out', 'the grant ended', 'the grant ended, the caller a member'] as const) {
        const [caller, person] = [await administrator('waits'), `waited-${++made}`];
        if (change === 'the grant ended, the caller a member') await rows(h).member(PRJ, S1, caller);
        // They own a project and administer another by a grant: neither is this one.
        await rows(h).project(`prj-owned-${made}`, caller);
        await rows(h).project(`prj-granted-${made}`, OWNER);
        await keys.admin(`prj-granted-${made}`, caller, OWNER);
        const [session] = [await signedIn(caller), await signedIn(caller)];
        h.clock.advance(1_000);
        const sentinel = await holdingLock(caller);
        let add: ReturnType<typeof addMember>;
        try {
            add = addMember(h.database.db, session.proof(), PRJ, S1, person, h.clock.now());
            add.catch(() => {});
            await waiting(t, subjectLockWaits, 1, add, `${change}: the add, at its caller's lock`);
            if (change.startsWith('the grant ended')) await h.scratch.sql`UPDATE core.project_admins SET revoked_at = granted_at, revoked_by = ${OWNER} WHERE project_id = ${PRJ} AND subject = ${caller}`;
            else if (change === 'its session revoked') await h.scratch.sql`UPDATE core.authentication_sessions SET revoked_at = created_at WHERE token_hash = ${bearerSecretHash(session.bearer)}`;
            else if (change === 'its session\'s end moved to the instant') await h.scratch.sql`UPDATE core.authentication_sessions SET expires_at = ${new Date(h.clock.now())} WHERE token_hash = ${bearerSecretHash(session.bearer)}`;
            else if (change === 'its key rotated out') assert.equal((await new PostgresSessionStore(h.database.db).rotateKey(session.proof(), newTestKey(), h.clock.now() + 60_000)).rotated, true);
        } finally {
            await sentinel.release();
        }
        const came = await add;
        seen[change] = [administrationRefusal(came.caller, 'admin'), came.member?.subject === person, (await memberOf(person)) !== undefined, await acts(caller)];
    }
    assert.deepEqual(seen, {
        nothing: [null, true, true, 1],
        'its session revoked': ['unauthorized', false, false, 0],
        'its session\'s end moved to the instant': ['unauthorized', false, false, 0],
        'its key rotated out': ['unauthorized', false, false, 0],
        'the grant ended': ['not_a_member', false, false, 0],
        'the grant ended, the caller a member': ['operation_not_permitted', false, false, 0],
    });
});

test('a write of the project\'s people by one who may not takes no lock of theirs: a stranger, a member and one removed refused while a killer of theirs holds it', WAITS, async (t) => {
    const owner = await signedIn(OWNER);
    const [stranger, member, gone] = [`stranger-${++made}`, `member-${++made}`, await administrator('gone')];
    await rows(h).member(PRJ, S1, member);
    assert.equal(await remove(owner.proof(), gone), 'removed');
    for (const [who, refusal] of [[stranger, 'not_a_member'], [member, 'operation_not_permitted'], [gone, 'not_a_member']] as const) {
        const [session, at] = [await signedIn(who), h.clock.now()];
        const killer = await holdingLock(who);
        try {
            for (const write of [() => addAdministrator(h.database.db, session.proof(), PRJ, who, at), () => addMember(h.database.db, session.proof(), PRJ, S1, who, at), () => removeMember(h.database.db, session.proof(), PRJ, S1, who, at)]) {
                assert.equal(administrationRefusal((await unwaited<{ readonly caller: Parameters<typeof administrationRefusal>[0] }>(t, write(), [killer.pid], `a write of ${who}`)).caller, 'admin'), refusal);
            }
        } finally {
            await killer.release();
        }
    }
});

test('a write of the project\'s people waits for none that only reads a grant, its caller\'s or the one in force of the person it adds, as a commit of a key of theirs holds it, whichever subject is first; nor for another\'s ended grant, or the person\'s in another project', WAITS, async (t) => {
    const elsewhere = `prj-elsewhere-${++made}`;
    await rows(h).project(elsewhere, OWNER);
    for (const [one, other] of [['a', 'z'], ['z', 'a']] as const) {
        const [caller, there, another] = [await administrator(`${one}-asks`), await administrator(`${other}-there`), await administrator('a-ended')];
        await keys.admin(elsewhere, there, OWNER);
        await h.scratch.sql`UPDATE core.project_admins SET revoked_at = granted_at, revoked_by = ${OWNER} WHERE (project_id = ${PRJ} AND subject = ${another}) OR (project_id = ${elsewhere} AND subject = ${there})`;
        const session = await signedIn(caller);
        const readers = await holding((tx) => tx`SELECT 1 FROM core.project_admins WHERE subject IN (${caller}, ${there}, ${another}) FOR SHARE`);
        try {
            const added = await unwaited(t, addAdministrator(h.database.db, session.proof(), PRJ, there, h.clock.now()), [readers.pid], 'the add of one who is there');
            const member = await unwaited(t, addMember(h.database.db, session.proof(), PRJ, S1, there, h.clock.now()), [readers.pid], 'the add of a member');
            assert.deepEqual([added.administrator?.subject, member.member?.subject], [there, there]);
        } finally {
            await readers.release();
        }
    }
});

test('two administrators who add each other, each in a statement that reads the other ended and themself in force, both given the administration again since: neither\'s statement waits on the other\'s, whichever subject is first, and nothing is written', WAITS, async (t) => {
    for (const [one, other] of [['a', 'z'], ['z', 'a']] as const) {
        const [first, second] = [await administrator(`${one}-adds`), await administrator(`${other}-adds`)];
        const sessions = [await signedIn(first), await signedIn(second)];
        const set = (subject: string, ended: boolean) => h.scratch.sql`UPDATE core.project_admins SET revoked_at = CASE WHEN ${ended} THEN granted_at END, revoked_by = ${ended ? OWNER : null} WHERE project_id = ${PRJ} AND subject = ${subject}`;
        const add = (i: 0 | 1) => {
            const write = addAdministrator(h.database.db, sessions[i]!.proof(), PRJ, i === 0 ? second : first, h.clock.now());
            write.catch(() => {});
            return write;
        };
        await set(second, true);
        const locks = [await holdingLock(first), await holdingLock(second)];
        const firsts = add(0);
        await waiting(t, subjectLockWaits, 1, firsts, 'the first\'s add, at its caller\'s lock');
        await set(second, false);
        await set(first, true);
        const seconds = add(1);
        await waiting(t, subjectLockWaits, 2, seconds, 'the second\'s add, at its caller\'s lock');
        await set(first, false);
        const readers = await holding((tx) => tx`SELECT 1 FROM core.project_admins WHERE project_id = ${PRJ} AND subject IN (${first}, ${second}) FOR SHARE`);
        for (const lock of locks) await lock.release();
        await waiting(t, lockWaits, 2, Promise.race([firsts, seconds]), 'both adds, each at a grant\'s row');
        await readers.release();
        assert.deepEqual((await Promise.all([firsts, seconds])).map((came) => administrationRefusal(came.caller, 'admin')), [null, null]);
        assert.deepEqual([(await grantOf(first))?.revoked_at, (await grantOf(second))?.revoked_at, await acts(first), await acts(second)], [null, null, 0, 0]);
    }
});

test('a logout waits its turn behind the write of its session before it, and the write after it waits behind the logout and is refused: no flood of writes holds a logout back', WAITS, async (t) => {
    const caller = await administrator('logs-out');
    const session = await signedIn(caller);
    const add = (person: string) => {
        const write = addMember(h.database.db, session.proof(), PRJ, S1, person, h.clock.now());
        write.catch(() => {});
        return write;
    };
    const [before, after] = [`before-${++made}`, `after-${++made}`];
    const pause = await holding((tx) => tx`SELECT 1 FROM core.projects WHERE project_id = ${PRJ} FOR UPDATE`);
    let writes: Array<ReturnType<typeof add>>;
    let logout: Promise<Reply>;
    try {
        const first = add(before);
        await waiting(t, lockWaits, 1, first, 'the first write, at its audit line');
        logout = h.request('DELETE', '/v1/sessions/current', { headers: auth(session.bearer) });
        await waiting(t, lockWaits, 2, logout, 'the logout, at its session');
        const second = add(after);
        await waiting(t, lockWaits, 3, second, 'the write after it, at its session');
        writes = [first, second];
    } finally {
        await pause.release();
    }
    const [first, second] = await Promise.all(writes);
    assert.deepEqual([first!.member?.subject, (await logout).status, administrationRefusal(second!.caller, 'admin')], [before, 204, 'unauthorized']);
    assert.deepEqual([(await memberOf(before)) !== undefined, await memberOf(after)], [true, undefined]);
});

// ------------------------------------------------------------------------------------------------- an add and a removal at once

test('an add and a removal of one administrator at once, the removal first: the add that starts before its commit finds the grant in force, answers it and writes nothing, and the removal ends it; asked again after it, the add gives the administration again; the add first, of a person never there or removed before: the removal, whose snapshot holds no grant, ends nothing, and the person administers until a removal after it', WAITS, async (t) => {
    const owner = await signedIn(OWNER);
    {
        const subject = await administrator('removed-then-added');
        const before = await grantOf(subject);
        const removal = await removalHeld(t, owner, subject);
        h.clock.advance(1_000);
        const add = addAdministrator(h.database.db, owner.proof(), PRJ, subject, h.clock.now());
        add.catch(() => {});
        await waiting(t, lockWaits, 1, add, 'the add, at the grant the removal holds');
        removal.release();
        assert.equal(await removal.done, 'removed');
        assert.deepEqual([(await add).administrator?.subject, (await add).administrator?.grantedAt], [subject, new Date(h.clock.now() - 61_000)], 'the entry that was there');
        assert.deepEqual([before?.revoked_at, (await grantOf(subject))?.revoked_by], [null, OWNER]);
        assert.deepEqual(await audited(subject), [`${OWNER} administrator_removed project_admins`]);
        assert.deepEqual((await addAdministrator(h.database.db, owner.proof(), PRJ, subject, h.clock.now())).administrator, { subject, role: 'admin', grantedBy: OWNER, grantedAt: new Date(h.clock.now()) });
        assert.deepEqual({ ...await grantOf(subject) }, { revoked_at: null, revoked_by: null });
        assert.deepEqual(await audited(subject), [`${OWNER} administrator_removed project_admins`, `${OWNER} administrator_added project_admins`]);
    }
    for (const there of ['never there', 'removed before'] as const) {
        const subject = there === 'never there' ? `added-then-removed-${++made}` : await administrator('added-then-removed');
        if (there === 'removed before') assert.equal(await remove(owner.proof(), subject), 'removed');
        const before = (await audited(subject)).length;
        const pause = await holding((tx) => tx`SELECT 1 FROM core.projects WHERE project_id = ${PRJ} FOR UPDATE`);
        let add: ReturnType<typeof addAdministrator>;
        let removal: ReturnType<typeof remove>;
        try {
            add = addAdministrator(h.database.db, owner.proof(), PRJ, subject, h.clock.now());
            await waiting(t, lockWaits, 1, add, `${there}: the add, its grant written, at its audit line`);
            removal = remove(owner.proof(), subject);
            assert.equal(await removal, 'nothing', there);
        } finally {
            await pause.release();
        }
        assert.equal((await add).administrator?.subject, subject);
        assert.deepEqual([(await grantOf(subject))?.revoked_at, (await audited(subject)).length], [null, before + 1], there);
        assert.equal(await remove(owner.proof(), subject), 'removed', `${there}: the control, once the add has committed`);
    }
});

test('an owner who left the account: another owner in their place, and from the commit no key of theirs holds, in either form of the rule; none is revoked, and the new owner adopts one', async () => {
    // The suite's own project, whose owner this lesson changes: the last of the suite.
    const heir = 'heir-removal';
    const key = await keys.key({ projectId: PRJ, appId: app, heldBy: OWNER, spaceIds: [S1], operations: ['ingest'], createdAt: new Date(h.clock.now()) });
    assert.deepEqual(await holds(written(key)), [true, true], 'the control');
    const [{ incarnation }] = await h.scratch.sql<{ incarnation: string }[]>`SELECT incarnation_id AS incarnation FROM core.projects WHERE project_id = ${PRJ}`;
    const { leaseId } = (await claimAccountPort(h.database.db, h.clock.now(), 60_000))!;
    const followed = await new PostgresSessionStore(h.database.db).forSubject(OWNER, 'revoke',
        (tx) => tx.followAccount({ leaseId, project: PRJ, incarnation, owner: heir, leftAt: h.clock.now(), at: h.clock.now() }));
    assert.deepEqual([followed?.owner, await holds(written(key)), await revokedOf(key.keyId)], [true, [false, false], null]);
    const [client, target] = [newTestKey(), `/v1/projects/${PRJ}/keys/${key.keyId}/adoptions`];
    const { bearer } = await signedIn(heir);
    const adopted = await h.request('POST', target, { headers: auth(bearer), body: { clientKey: client.jwk, clientKeyProof: keyProofOf(client, { htu: `${ORIGIN}${target}`, iat: seconds(), bearer }) } });
    assert.equal(adopted.status, 201, JSON.stringify(adopted.body));
    assert.deepEqual([await holds(issued(adopted, client)), await revokedOf(key.keyId) === null], [[true, true], false]);
});
