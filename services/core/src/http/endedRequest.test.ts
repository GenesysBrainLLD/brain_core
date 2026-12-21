// What a request that has ended leaves on the database, over a live Postgres: two probes of a session's route of a JSON body, the
// edge token's -- a cancel the server receives after its statement ended reaches no statement of another request's, and a statement whose
// connection was opening when its request answered 503 at the deadline never reaches the server --, and those of a killed run's
// page, whose enqueue's request ends once its statement has answered or its time has passed, past which it writes nothing
// (packages/db/src/index.ts says how). The waits are provoked, a lock held by this suite and a connection or a cancel request held at a
// relay, never a sleep's; and each is bounded.
//
// Needs a server: DATABASE_URL, or the pinned one (tools/db-up), as the repositories' suites.

import { test, type TestContext } from 'node:test';
import { heldWaiters, heldWaits, heldWaitsReach, waitsOf } from '../repositories/testing/waits.ts';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { generateClientKey, generateReplyKey } from '../../../../packages/client/src/index.ts';
import { delegatedNamespace } from '../../../../packages/kernel-authorization/src/index.ts';
import { STATEMENT_POLICY, connectDatabase, type Executor } from '../../../../packages/db/src/index.ts';
import { parseIngestionRequest } from '../ingest/contract.ts';
import { errorChain } from '../repositories/postgresError.ts';
import { apiKeyWorld } from '../repositories/testing/apiKeyWorld.ts';
import { heldRelay } from '../repositories/testing/heldRelay.ts';
import { sealedFor } from '../repositories/testing/maskedJob.ts';
import { createScratchDatabase, maintenanceUrl } from '../repositories/testing/scratchDatabase.ts';
import { searchWorld } from '../repositories/testing/searchWorld.ts';
import { mintIngestJobId } from './ingestRoute.ts';
import { enqueueAdmitted, fingerprintUnder, MaskedEnqueueFailure } from './ingestWrite.ts';
import { refusal, rows, startHarness, type Harness } from './testing/harness.ts';
import { idempotencyKeyDigest } from './ingestOperation.ts';

/** A test that waits on the server fails, rather than hangs, when the wait never ends. */
const WAITS = { timeout: 30_000 };

/** The edge token's body: a reply key, a new one each request. */
const edgeTokenBody = async () => ({ replyKey: (await generateReplyKey()).publicJwk });
const headersOf = (bearer: string) => ({ authorization: `Bearer ${bearer}` });

/** How many backends of the harness's database wait on a lock, as the server says. */
async function lockWaiters(h: Harness): Promise<number> {
    return heldWaits(h.scratch.sql, h.scratch.name);
}

/** The pids of the backends of the harness's database waiting on a lock, once `n` of them are; a bounded wait on the server's word. */
async function waitingOnLock(t: TestContext, h: Harness, n: number): Promise<number[]> {
    for (const deadline = Date.now() + 5_000; ;) {
        const waiting = await heldWaiters(h.scratch.sql, h.scratch.name);
        if (waiting.length === n) return waiting.map((w) => w.pid);
        if (Date.now() > deadline || t.signal.aborted) assert.fail(`${waiting.length} backends of ${h.scratch.name} waited on a lock, not ${n}`);
        await new Promise((r) => setTimeout(r, 10));
    }
}

/** Resolves once none of `pids` waits on a backend and no backend waits on one of them, whatever its name; bounded as above. */
async function waitingOnNone(t: TestContext, h: Harness, pids: readonly number[], what: string): Promise<void> {
    for (const deadline = Date.now() + 5_000; ;) {
        const waits = await waitsOf(h.scratch.sql, pids);
        if (waits.length === 0) return;
        if (Date.now() > deadline || t.signal.aborted) assert.fail(`${what}: ${JSON.stringify(waits)}`);
        await new Promise((r) => setTimeout(r, 10));
    }
}

/** 'lock' once a backend of the harness's database waits on a lock, 'stopped' once `stop` aborts; bounded as above. */
async function aLockWaiter(t: TestContext, h: Harness, stop: AbortSignal): Promise<'lock' | 'stopped'> {
    for (const deadline = Date.now() + 5_000; !stop.aborted;) {
        if (await lockWaiters(h) > 0) return 'lock';
        if (Date.now() > deadline || t.signal.aborted) assert.fail('no backend waited on a lock, and the event it was raced with did not come');
        await new Promise((r) => setTimeout(r, 10));
    }
    return 'stopped';
}

/** Holds an ACCESS EXCLUSIVE lock on `table` until `release` is called or the test runs out of time; the holder's pid beside. */
async function lockOf(t: TestContext, h: Harness, table: string): Promise<{ readonly release: () => Promise<void>; readonly pid: number }> {
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    t.signal.addEventListener('abort', () => release(), { once: true });
    let taken!: (pid: number) => void;
    const lockTaken = new Promise<number>((resolve) => { taken = resolve; });
    const holder = h.scratch.sql.begin(async (tx) => {
        await tx.unsafe(`LOCK TABLE ${table} IN ACCESS EXCLUSIVE MODE`);
        taken((await tx<Array<{ pid: number }>>`SELECT pg_catalog.pg_backend_pid() AS pid`)[0]!.pid);
        await released;
    });
    const pid = await Promise.race([lockTaken, holder.then(() => { throw new Error(`the lock on ${table} ended before it was held`); })]);
    return {
        pid,
        release: async () => {
            release();
            await holder;
        },
    };
}

/** `promise`, or a rejection once the test runs out of time. */
function bounded<T>(t: TestContext, promise: Promise<T>, what: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const ended = () => reject(new Error(`the test ran out of time waiting for ${what}`));
        if (t.signal.aborted) ended();
        t.signal.addEventListener('abort', ended, { once: true });
        promise.then(resolve, reject).finally(() => t.signal.removeEventListener('abort', ended));
    });
}

const codeOf = (error: unknown) => {
    for (const e of errorChain(error)) if (typeof e.code === 'string') return e.code;
    return undefined;
};

// @lesson -- a cancel the server received after its statement had ended ended the statement of the next request on
// that backend: that request answered 503 `unavailable`, its statement cancelled, 3 of 3.
test('a cancel the server receives after its statement ended does not end another request\'s statement', WAITS, async (t) => {
    const h = await startHarness({ max: 2, relay: { holding: 'cancel' } });
    t.after(() => h.close());
    const relay = h.relay!;
    const releases: Array<() => Promise<void>> = [];
    try {
        const w = rows(h);
        await w.project('prj', 'owner');
        await w.space('prj', 'default');
        await w.member('prj', 'default', 'member');
        const member = await h.bearerFor('member');
        await h.scratch.sql`CREATE TABLE public.held (n int)`;
        // A statement of a request that ends while the server runs it, waiting on a lock this suite holds; its cancel
        // request is held at the relay, as a slow one would come, and the statement ends on its own first.
        const theEnded = await lockOf(t, h, 'public.held');
        releases.push(theEnded.release);
        const ended = new AbortController();
        const statement = h.database.forRequest(ended.signal).execute('SELECT count(*) FROM public.held').then(() => 'answered', (e: unknown) => codeOf(e));
        const [endedPid] = await waitingOnLock(t, h, 1);
        relay.hold(true);
        const cancelled = relay.nextAccepted();
        ended.abort();
        await bounded(t, cancelled, 'the ended statement\'s cancel request');
        await theEnded.release();
        await bounded(t, statement, 'the ended statement');
        await waitingOnNone(t, h, [endedPid!, theEnded.pid], 'the ended statement waits on a lock still');
        // A member's edge token, its statement waiting on the sessions' table when the held cancel reaches the server.
        const theMint = await lockOf(t, h, 'core.authentication_sessions');
        releases.push(theMint.release);
        const minting = h.request('POST', '/v1/edge-tokens', { headers: headersOf(member), body: await edgeTokenBody(), signal: t.signal });
        await waitingOnLock(t, h, 1);
        assert.equal(relay.release(), 1, 'the ended statement\'s cancel request, held');
        relay.hold(false);
        await bounded(t, relay.drained(), 'the server to answer the cancel request');
        await theMint.release();
        const reply = await bounded(t, minting, 'the edge token');
        assert.equal(reply.status, 201, `the edge token answered ${reply.status} ${JSON.stringify(reply.body)}, its outcome ${JSON.stringify(h.answered.at(-1)?.outcome)}`);
    } finally {
        for (const release of releases) await release();
        await h.close();
    }
});

// @lesson -- red with the statement of a connection opening when its request answered 503 at the deadline sent once the
// connection opens: it waits on a held lock after the answer, and the next request waits behind it.
test('a request answered 503 at the deadline while its connection opened sends nothing once it opens, and the next request does not wait for it', WAITS, async (t) => {
    const h = await startHarness({ max: 1, relay: {} });
    t.after(() => h.close());
    const relay = h.relay!;
    let theLock: Awaited<ReturnType<typeof lockOf>> | null = null;
    try {
        const w = rows(h);
        await w.project('prj', 'owner');
        await w.space('prj', 'default');
        // A bearer of a session's shape and a proof of a key: the statement is sent for it, whatever the session; no
        // exchange, so the pool's one connection is opened by the edge token's request.
        const bearer = `gbs_${'A'.repeat(43)}`;
        h.holdKey(bearer, await generateClientKey());
        theLock = await lockOf(t, h, 'core.authentication_sessions');
        relay.hold(true);
        const opening = relay.nextAccepted();
        const minting = h.request('POST', '/v1/edge-tokens', { headers: headersOf(bearer), body: await edgeTokenBody(), signal: t.signal });
        await bounded(t, opening, 'the pool to open its connection');
        await bounded(t, h.timer.whenArmed(), 'the request\'s deadline');
        h.timer.fireAll();
        const reply = await bounded(t, minting, 'the edge token');
        assert.deepEqual([reply.status, reply.body], [503, refusal('deadline_exceeded')]);
        relay.hold(false);
        assert.equal(relay.release(), 1, 'the pool\'s one connection was opening at the deadline');
        // A statement of another request, which waits on no lock: answered at once, unless the edge token's went out once the
        // connection opened and holds it, waiting on the lock.
        const watch = new AbortController();
        const next = h.database.forRequest(new AbortController().signal).execute<{ two: number }>('SELECT 2 AS two');
        const came = await Promise.race([next.then(() => 'answered' as const, () => 'answered' as const), aLockWaiter(t, h, watch.signal)]);
        watch.abort();
        assert.equal(came, 'answered', 'the edge token\'s statement was sent once the connection opened, and waits on the lock');
        const [{ two }] = await next;
        assert.equal(two, 2);
        await waitingOnNone(t, h, [theLock.pid], 'a statement waits on the lock the suite holds');
    } finally {
        await theLock?.release();
        await h.close();
    }
});

/**
 * A run killed at its second page: a key's pages through the door, on a database of its own, page two's request ended once its
 * enqueue waits -- on the Space's row held FOR UPDATE, or its memory id another transaction inserts --, its cancel held at a relay, given
 * `timeLeft` where a lesson gives it a time; every value invented. Its wait once ended is armed on the suite's timer (`armed`), fired by it.
 */
async function lateEnqueueWorld(t: TestContext, options: { readonly timeLeft?: () => number; readonly holding?: 'space' | 'memory id' } = {}) {
    const s = await createScratchDatabase();
    const PROJECT = 'TEST-late-enqueue';
    const AT = Date.UTC(2026, 10, 17, 12);
    let releaseTheRow = () => {};
    let holder: Promise<unknown> | null = null;
    const target = new URL(maintenanceUrl());
    target.pathname = `/${s.name}`;
    const relay = await heldRelay(target.toString(), { holding: 'cancel' });
    const armed: Array<{ readonly ms: number; readonly fire: () => void }> = [];
    const db = connectDatabase(relay.url, { max: 1, statements: { clientConnectionCheckIntervalMs: null }, timer: (ms, fire) => { armed.push({ ms, fire }); return () => {}; } });
    t.after(async () => {
        releaseTheRow();
        await holder?.catch(() => {});
        relay.hold(false);
        relay.release();
        await db.close();
        await relay.close();
        await s.drop();
    });
    const world = searchWorld(s);
    await world.project(PROJECT, 'TEST-owner');
    await world.space(PROJECT, 'default');
    const keys = apiKeyWorld(s);
    await keys.admin(PROJECT, 'TEST-admin', 'TEST-owner');
    const app = await keys.app(PROJECT);
    const keyOf = () => keys.key({ projectId: PROJECT, appId: app, heldBy: 'TEST-admin', spaceIds: ['default'], operations: ['ingest'], createdAt: new Date(AT - 1000) });
    const [first, second] = [await keyOf(), await keyOf()];
    const [{ incarnation_id: incarnation }] = await s.sql<{ incarnation_id: string }[]>`SELECT incarnation_id FROM core.projects WHERE project_id = ${PROJECT}`;
    const owner = { kind: 'app', id: app } as const;
    let tickets = 0;
    /** Page `n` through the door under `key`, as a key's route sends its job's statement: the key's actor, in its app's namespace. */
    const send = (key: typeof first, n: number, executor: Executor = s.db, idempotencyKey = `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`) => {
        const body = { source: { type: 'text', content: `TEST page ${n}`, memoryId: n.toString(16).padStart(32, '0'), entityAnchors: [], epoch: 0 }, metadata: { sourceDoc: 'pdf_0123456789abcdef', pageNumber: String(n) } };
        const parsed = parseIngestionRequest(body);
        assert.ok(parsed.ok);
        const sealed = sealedFor([]);
        return enqueueAdmitted(executor, { kind: 'api_key', proof: key.proof(AT), appId: app, owner }, {
            scope: { projectId: PROJECT, clusterId: 'default' }, request: parsed.request, body, sealed: { ...sealed, fingerprint: fingerprintUnder(sealed.fingerprint, owner) },
            idempotencyKeyDigest: idempotencyKeyDigest(idempotencyKey), jobId: mintIngestJobId(), at: new Date(AT), projectIncarnationId: incarnation, erasureMark: 0, registryGeneration: 0, receiptTicket: ++tickets, host: null,
            reader: delegatedNamespace(owner, { spaceIds: ['default'], readSpaceIds: [], readClear: 'forbidden' }), administered: false, replacedIn: [],
        });
    };
    const pages = async () => Number((await s.sql<{ n: number }[]>`SELECT count(*)::int AS n FROM core.ingest_jobs WHERE project_id = ${PROJECT} AND kind = 'page'`)[0]!.n);
    assert.ok((await send(first, 1)).ok, 'page one, written');
    let taken!: () => void;
    const rowTaken = new Promise<void>((resolve) => { taken = resolve; });
    const released = new Promise<void>((resolve) => { releaseTheRow = resolve; });
    holder = s.sql.begin(async (tx) => {
        if (options.holding === 'memory id') {
            await tx`INSERT INTO core.memory_ids (project_id, cluster_id, memory_id, owner_kind, owner_id, slot_kind, admitted_order)
                VALUES (${PROJECT}, 'default', ${(2).toString(16).padStart(32, '0')}, 'subject', 'TEST-holder', 'page', 1)`;
        } else {
            await tx`SELECT 1 FROM core.clusters WHERE project_id = ${PROJECT} AND cluster_id = 'default' FOR UPDATE`;
        }
        taken();
        await released;
        // The memory id's row never committed: page two's insert goes on once it is gone.
        if (options.holding === 'memory id') throw new Error('TEST rolled back');
    }).catch(() => {});
    await rowTaken;
    /** Page two, its request ended once the server shows its enqueue waiting on the row, the cancel request held at the relay. */
    const killedAtPageTwo = async () => {
        const request = new AbortController();
        const writing = send(first, 2, db.forRequest(request.signal, options.timeLeft)).then((value) => ({ value }), (error: unknown) => ({ error }));
        await heldWaitsReach(t, s.sql, s.name, 1, 'page two\'s enqueue, on the row', writing);
        relay.hold(true);
        request.abort(new Error('TEST killed client'));
        // Its request ended, the statement still on the server: the request has not, a turn of the loop later.
        assert.equal(await Promise.race([writing.then(() => 'settled'), new Promise((resolve) => setImmediate(() => resolve('pending')))]), 'pending',
            'the request ends once its statement has');
        return { writing };
    };
    const releaseRow = async () => {
        releaseTheRow();
        await holder;
        holder = null;
    };
    const settledOf = (ended: { readonly value: unknown } | { readonly error: unknown }) => {
        assert.ok('error' in ended && ended.error instanceof MaskedEnqueueFailure, JSON.stringify(ended));
        return [ended.error.code, ended.error.settled];
    };
    /** Resolves once the server's clock is past the start of the statement waiting on the row and `ms` after it: its time, on its server. */
    const pastItsTime = async (ms: number) => {
        for (;;) {
            const [waiter] = await heldWaiters(s.sql, s.name);
            if (waiter !== undefined && waiter.waitedMs > ms) return;
            t.signal.throwIfAborted();
            await new Promise((resolve) => setTimeout(resolve, 5));
        }
    };
    /** Resolves once no statement of another backend runs on the database: the ended one done, whatever it came to. */
    const statementEnded = async () => {
        for (;;) {
            const [{ n }] = await s.sql<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = ${s.name} AND state = 'active' AND pid <> pg_backend_pid()`;
            if (n === 0) return;
            t.signal.throwIfAborted();
            await new Promise((resolve) => setTimeout(resolve, 5));
        }
    };
    return { s, relay, db, first, second, send, pages, killedAtPageTwo, releaseRow, settledOf, armed, pastItsTime, statementEnded };
}

// @lesson -- a killed run's page whose enqueue waits on a lock, its request ended and its cancel held: the lock let go first, the statement
// commits within its time and the request ends once it has, `completed`, so a count read after the request's end holds the page. Red where
// the request ends at once, the barrier undone: the count then reads 1, and the page is admitted after it.
test('a killed run\'s page whose enqueue the server runs: its request ends once the statement has answered, so the count after it holds the page -- the lock released first, it committed, 2; and its controls', WAITS, async (t) => {
    // Its request's time given, and far: the statement commits within it.
    const w = await lateEnqueueWorld(t, { timeLeft: () => 60_000 });
    const { writing } = await w.killedAtPageTwo();
    await w.releaseRow();
    assert.deepEqual(w.settledOf(await bounded(t, writing, 'the ended request')), ['57014', 'completed'], 'committed before its cancel came');
    const counted = await w.pages();
    assert.equal(counted, 2, 'the next run\'s count, taken once the request ended');
    w.relay.hold(false);
    w.relay.release();
    await bounded(t, w.relay.drained(), 'the server to answer the cancel request');
    // Its controls: another key's page one is another lineage's memory id; the first key's page two asked again is its job.
    assert.deepEqual(await w.send(w.second, 1), { ok: false, refusal: { reason: 'memory_id_taken' } });
    const again = await w.send(w.first, 2);
    assert.ok(again.ok && !again.named.enqueued, 'page two asked again: the job of the first time');
    // A request already ended sends nothing: its statement, the job's, is refused before it is sent.
    const ended = new AbortController();
    ended.abort(new Error('TEST already ended'));
    await assert.rejects(w.send(w.first, 3, w.db.forRequest(ended.signal), randomUUID()),
        (error: unknown) => error instanceof MaskedEnqueueFailure && error.code === '57014' && error.settled === 'not_sent');
    assert.equal(await w.pages(), counted, 'nothing admitted after the count');
});

test('a killed run\'s page whose enqueue the server runs, its cancel coming first: cancelled there, its request ends then, and the count after it, 1, is final once the lock goes', WAITS, async (t) => {
    const w = await lateEnqueueWorld(t);
    const { writing } = await w.killedAtPageTwo();
    w.relay.hold(false);
    w.relay.release();
    assert.deepEqual(w.settledOf(await bounded(t, writing, 'the ended request')), ['57014', 'cancelled']);
    const counted = await w.pages();
    assert.equal(counted, 1, 'the next run\'s count, taken once the request ended');
    await bounded(t, w.relay.drained(), 'the server to answer the cancel request');
    await w.releaseRow();
    assert.equal(await w.pages(), counted, 'nothing admitted after the count');
    // The control: page two sent again is a new request's, written.
    const again = await w.send(w.first, 2);
    assert.ok(again.ok && again.named.enqueued);
});

test('an ended request whose statement carries no time of its request and gives no answer within the policy\'s bound ends there, `unknown`, its connection closed: the statement may still run on, which the answer does not deny', WAITS, async (t) => {
    const w = await lateEnqueueWorld(t);
    const { writing } = await w.killedAtPageTwo();
    assert.deepEqual(w.armed.map((a) => a.ms), [STATEMENT_POLICY.endedStatementBoundMs], 'the bound armed at the request\'s end, alone');
    w.armed[0]!.fire();
    assert.deepEqual(w.settledOf(await bounded(t, writing, 'the ended request')), ['57014', 'unknown']);
    // The row let go, the statement on the server, its client gone and unchecked, ends as it would have: written.
    await w.releaseRow();
    for (;;) {
        if (await w.pages() === 2) break;
        t.signal.throwIfAborted();
    }
});

// @lesson -- an ended request's statement that carries its request's time, its cancel lost and the server's check of its client off: its
// lock let go once that time has passed, it refuses itself, `late`, nothing written, whether its request waits for it or ended `unknown`
// first. Red where the enqueue's time check is taken away, or the enqueue carries no time: the statement then commits after the end.
test('a killed run\'s page whose enqueue carries its request\'s time, its cancel lost: its lock let go once that time has passed -- its first, the Space\'s row, or its last write\'s --, it refuses itself, `late`, nothing written, whether its request waits for it or ended `unknown` first', WAITS, async (t) => {
    const LEFT = 300;
    for (const [holding, ending] of [['space', 'waiting'], ['space', 'unknown'], ['memory id', 'waiting']] as const) {
        const how = `${holding}, ${ending}`;
        const w = await lateEnqueueWorld(t, { timeLeft: () => LEFT, holding });
        const { writing } = await w.killedAtPageTwo();
        assert.deepEqual(w.armed.map((a) => a.ms), [LEFT + STATEMENT_POLICY.endedStatementBoundMs], `${how}: waited for past its request's time`);
        if (ending === 'unknown') {
            w.armed[0]!.fire();
            assert.deepEqual(w.settledOf(await bounded(t, writing, 'the ended request')), ['57014', 'unknown'], how);
        }
        await w.pastItsTime(LEFT);
        await w.releaseRow();
        if (ending === 'waiting') assert.deepEqual(w.settledOf(await bounded(t, writing, 'the ended request')), ['57014', 'late'], how);
        await w.statementEnded();
        assert.equal(await w.pages(), 1, `${how}: nothing admitted after the request's end`);
        // The control: page two sent again is a new request's, written.
        const again = await w.send(w.first, 2);
        assert.ok(again.ok && again.named.enqueued, how);
    }
});
