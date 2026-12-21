// @lesson: the facts that do change between a route's guard and its statement, taught through the routes at each second door of a
// delegation and of a killer (services/core/src/repositories/secondDoors.test.ts teaches every condition at the repository). The route
// reads its caller first, then waits for the subject's lock, which the suite holds -- the wait read in pg_locks, never a sleep --, and while
// it waits its caller logs out through the route, or loses its grant, or its project is tombstoned, the last two the suite's statements;
// the statement after the lock reads the caller again, writes nothing, and the route answers as its first read would now: 401, 403
// not_a_member, 404 project_not_found. The control, nothing changed, writes. THE DOORS: an issue and an adoption, delegationStatement's; a
// rotation asked again with its key, lockReplacedStatement's, whose replay is answered from that statement; the revocation of what a subject
// holds, killStatement's eligible, behind the holder's lock; and the end of a grant, endGrantStatement's, behind its subject's.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { keyProofOf, newTestKey, type TestKey } from '../../../../packages/seal/src/testing/signers.ts';
import { apiKeyWorld } from '../repositories/testing/apiKeyWorld.ts';
import { ORIGIN, rows, startHarness, type Harness, type Reply } from './testing/harness.ts';
import { heldWaiters } from '../repositories/testing/waits.ts';

let h: Harness;
let keys: ReturnType<typeof apiKeyWorld>;
const SPACE = spaceIdOf('s1');

before(async () => {
    h = await startHarness();
    keys = apiKeyWorld(h.scratch);
});
after(async () => { await h?.close(); });

let made = 0;
const fresh = (prefix: string) => `${prefix}-${++made}`;
const seconds = () => Math.floor(h.clock.now() / 1000);
const auth = (bearer: string, operation?: string) => ({ authorization: `Bearer ${bearer}`, ...(operation === undefined ? {} : { 'idempotency-key': operation }) });

/** A project of its own, owned by another, with a Space and an app; its administrator by a live grant, with an administrator's session. */
async function world(): Promise<{ readonly projectId: string; readonly appId: string; readonly owner: string; readonly caller: string; readonly bearer: string }> {
    const projectId = `prj_${randomBytes(12).toString('hex')}`;
    const owner = fresh('owner');
    const caller = fresh('administers');
    await h.scratch.sql`INSERT INTO core.users (subject) VALUES (${owner}) ON CONFLICT DO NOTHING`;
    await rows(h).project(projectId, owner);
    await rows(h).space(projectId, SPACE);
    const appId = await keys.app(projectId);
    await keys.admin(projectId, caller, owner);
    return { projectId, appId, owner, caller, bearer: (await h.signIn(caller, { use: 'admin' })).bearer };
}

/** A key issued through the route, bound to the client's key `key`, its operation's key `operation`; or a rotation, with `extra`. */
function issue(w: Awaited<ReturnType<typeof world>>, extra: Record<string, unknown> = {}, operation: string = randomUUID(), key: TestKey = newTestKey()): Promise<Reply> {
    const target = `/v1/projects/${w.projectId}/keys`;
    return h.request('POST', target, {
        headers: auth(w.bearer, operation),
        body: { appId: w.appId, spaces: [SPACE], operations: ['ingest'], clientKey: key.jwk, clientKeyProof: keyProofOf(key, { htu: `${ORIGIN}${target}`, iat: seconds(), bearer: w.bearer }), ...extra },
    });
}

/** An adoption of `keyId` through the route. */
function adopt(w: Awaited<ReturnType<typeof world>>, keyId: string): Promise<Reply> {
    const target = `/v1/projects/${w.projectId}/keys/${keyId}/adoptions`;
    const key = newTestKey();
    return h.request('POST', target, { headers: auth(w.bearer, randomUUID()), body: { clientKey: key.jwk, clientKeyProof: keyProofOf(key, { htu: `${ORIGIN}${target}`, iat: seconds(), bearer: w.bearer }) } });
}

/** The subject's lock, held by a transaction of the suite's own until released. */
async function holdSubjectLock(subject: string): Promise<{ readonly release: () => Promise<void> }> {
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let taken!: () => void;
    const held = new Promise<void>((resolve) => { taken = resolve; });
    const done = h.scratch.sql.begin(async (tx) => {
        await tx`SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(${JSON.stringify(['authentication', subject])}, 0))`;
        taken();
        await released;
    });
    await held;
    return { release: async () => { release(); await done; } };
}

/** Resolves once a backend of the scratch database waits for an advisory lock; rejects if `reply` settles first. Each look a statement. */
async function waitingForTheLock(t: TestContext, reply: Promise<unknown>): Promise<void> {
    let settled = false;
    reply.then(() => { settled = true; }, () => { settled = true; });
    for (;;) {
        const n = (await heldWaiters(h.scratch.sql, h.scratch.name)).filter((w) => w.locktype === 'advisory').length;
        if (n > 0) return;
        if (settled) throw new Error('the request answered without waiting for the lock');
        if (t.signal.aborted) throw new Error('the test ran out of time waiting for the lock');
    }
}

const FACTS = ['nothing (the control)', 'its session logged out', 'its grant revoked', 'its project tombstoned'] as const;

/** The caller's fact changed, while its request waits. */
async function change(fact: typeof FACTS[number], w: Awaited<ReturnType<typeof world>>): Promise<void> {
    if (fact === 'its session logged out') assert.equal((await h.request('DELETE', '/v1/sessions/current', { headers: auth(w.bearer) })).status, 204);
    if (fact === 'its grant revoked') await h.scratch.sql`UPDATE core.project_admins SET revoked_at = granted_at, revoked_by = granted_by WHERE project_id = ${w.projectId} AND subject = ${w.caller}`;
    if (fact === 'its project tombstoned') await h.scratch.sql`UPDATE core.projects SET deleted_at = now() WHERE project_id = ${w.projectId}`;
}

/** `send` made while the lock of `subject` is held, `fact` changed during its wait: its answer, its code. */
async function across(t: TestContext, subject: string, fact: typeof FACTS[number], w: Awaited<ReturnType<typeof world>>, send: () => Promise<Reply>): Promise<[number, string | null]> {
    const lock = await holdSubjectLock(subject);
    let reply: Promise<Reply>;
    try {
        reply = send();
        await waitingForTheLock(t, reply);
        await change(fact, w);
    } finally {
        await lock.release();
    }
    const answer = await reply;
    return [answer.status, (answer.body as { code?: string } | undefined)?.code ?? null];
}

test('the second door of an issue, delegationStatement: the caller logged out, its grant revoked, its project tombstoned while it waits on its lock -- 401, 403, 404 and no key; the control, 201', { timeout: 60_000 }, async (t) => {
    const answers: unknown[] = [];
    for (const fact of FACTS) {
        const w = await world();
        const answer = await across(t, w.caller, fact, w, () => issue(w));
        const [{ written }] = await h.scratch.sql<Array<{ written: number }>>`SELECT count(*)::int AS written FROM core.api_keys WHERE project_id = ${w.projectId}`;
        answers.push([...answer, written]);
    }
    assert.deepEqual(answers, [[201, null, 1], [401, 'unauthorized', 0], [403, 'not_a_member', 0], [404, 'project_not_found', 0]]);
});

test('the second door of an adoption, delegationStatement: the caller logged out, its grant revoked, its project tombstoned while it waits on its lock -- 401, 403, 404, no key, the old key live; the control, 201', { timeout: 60_000 }, async (t) => {
    const answers: unknown[] = [];
    for (const fact of FACTS) {
        const w = await world();
        const holder = fresh('holder');
        await h.scratch.sql`INSERT INTO core.users (subject) VALUES (${holder}) ON CONFLICT DO NOTHING`;
        const old = await keys.key({ projectId: w.projectId, appId: w.appId, heldBy: holder, spaceIds: [SPACE], createdAt: new Date(h.clock.now() - 1_000) });
        const answer = await across(t, w.caller, fact, w, () => adopt(w, old.keyId));
        const [{ heirs, live }] = await h.scratch.sql<Array<{ heirs: number; live: number }>>`SELECT
            (SELECT count(*)::int FROM core.api_keys WHERE replaces = ${old.keyId}) AS heirs, (SELECT count(*)::int FROM core.api_keys WHERE key_id = ${old.keyId} AND revoked_at IS NULL) AS live`;
        answers.push([...answer, heirs, live]);
    }
    assert.deepEqual(answers, [[201, null, 1, 0], [401, 'unauthorized', 0, 1], [403, 'not_a_member', 0, 1], [404, 'project_not_found', 0, 1]]);
});

test('the second door of a rotation asked again, lockReplacedStatement: the caller logged out, its grant revoked, its project tombstoned while it waits on its lock -- 401, 403, 404, never the replay; the control, the replay\'s 201', { timeout: 60_000 }, async (t) => {
    const answers: unknown[] = [];
    for (const fact of FACTS) {
        const w = await world();
        const old = (await issue(w)).body as { keyId: string };
        h.clock.advance(1_000);
        const operation = randomUUID();
        const key = newTestKey();
        const first = await issue(w, { replaces: old.keyId, overlapSeconds: 60 }, operation, key);
        assert.equal(first.status, 201);
        // Asked again, the same request under the same operation: its statement under the lock reads the caller and the key it made, and
        // answers the replay only for a caller it holds.
        const answer = await across(t, w.caller, fact, w, () => issue(w, { replaces: old.keyId, overlapSeconds: 60 }, operation, key));
        answers.push(answer);
    }
    assert.deepEqual(answers, [[201, null], [401, 'unauthorized'], [403, 'not_a_member'], [404, 'project_not_found']]);
});

test('the second door of the revocation of what a subject holds, killStatement\'s eligible: the caller logged out, its grant revoked, its project tombstoned while it waits on the holder\'s lock -- 401, 403, 404, the keys live; the control, 200 and the key revoked', { timeout: 60_000 }, async (t) => {
    const answers: unknown[] = [];
    for (const fact of FACTS) {
        const w = await world();
        const holder = fresh('held');
        await h.scratch.sql`INSERT INTO core.users (subject) VALUES (${holder}) ON CONFLICT DO NOTHING`;
        await keys.key({ projectId: w.projectId, appId: w.appId, heldBy: holder, spaceIds: [SPACE], createdAt: new Date(h.clock.now() - 1_000) });
        const answer = await across(t, holder, fact, w, () => h.request('POST', `/v1/projects/${w.projectId}/key-revocations`, { headers: auth(w.bearer), body: { heldBy: holder } }));
        const [{ live }] = await h.scratch.sql<Array<{ live: number }>>`SELECT count(*)::int AS live FROM core.api_keys WHERE held_by = ${holder} AND revoked_at IS NULL`;
        answers.push([...answer, live]);
    }
    assert.deepEqual(answers, [[200, null, 0], [401, 'unauthorized', 1], [403, 'not_a_member', 1], [404, 'project_not_found', 1]]);
});

test('the second door of an administrator\'s removal, endGrantStatement\'s eligible: the caller logged out, its grant revoked, its project tombstoned while it waits on the administrator\'s lock -- 401, 403, 404, the grant live and no audit line; the control, 200 and the grant ended', { timeout: 60_000 }, async (t) => {
    const answers: unknown[] = [];
    for (const fact of FACTS) {
        const w = await world();
        const other = fresh('removed');
        await keys.admin(w.projectId, other, w.owner);
        const answer = await across(t, other, fact, w, () => h.request('POST', `/v1/projects/${w.projectId}/administrator-removals`, { headers: auth(w.bearer), body: { subject: other } }));
        const [{ live, audited }] = await h.scratch.sql<Array<{ live: number; audited: number }>>`SELECT
            (SELECT count(*)::int FROM core.project_admins WHERE project_id = ${w.projectId} AND subject = ${other} AND revoked_at IS NULL) AS live,
            (SELECT count(*)::int FROM core.audit_logs WHERE project_id = ${w.projectId} AND action = 'administrator_removed') AS audited`;
        answers.push([...answer, live, audited]);
    }
    assert.deepEqual(answers, [[200, null, 0, 1], [401, 'unauthorized', 1, 0], [403, 'not_a_member', 1, 0], [404, 'project_not_found', 1, 0]]);
});
