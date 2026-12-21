// A stage's commit's one statement of facts for the pages API keys wrote (spaceWriteFacts.ts, readSpaceWriteFactsOfKeys, read by the
// stages' writer in its transaction: documentStages.ts, gate and gateWriters), held on the server. Its locks are taken in the order
// project, grant of the key's holder, Space, key, so that a killer of the key -- a role revoked, an ownership transferred -- meets no
// deadlock with it, whichever comes first; a key revoked beside a stage's commit waits for it, or refuses it, credential_revoked; a
// key's end is compared at an instant read once the locks are held; and the commit's form of the rule and the request's (apiKeys.ts,
// readApiKey) agree on every world. The waits are provoked and seen on the server (pg_stat_activity, pg_locks), never a sleep's,
// each bounded; a deadlock is found by the backend whose deadlock_timeout this suite set short, the killer's, at 10 ms.
//
// Needs a server, as the other suites here (testing/scratchDatabase.ts), and a superuser, which deadlock_timeout asks for.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { startupParameters, type Executor } from '../../../../packages/db/src/index.ts';
import type { SpaceWriteFacts } from '../../../../packages/kernel-authorization/src/index.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import type { SpaceScope, SpaceWriteFactsOfKeys } from '../ingest/ports.ts';
import { apiKeys, clusters, projectAdmins, projects } from '../schema/index.ts';
import { holdsAtCommit, keyNotRevoked, readApiKey } from './apiKeys.ts';
import { errorChain } from './postgresError.ts';
import { revokeHeldKeysStatement } from './delegation.ts';
import { readSpaceWriteFactsOfKeys } from './spaceWriteFacts.ts';
import { apiKeyWorld, type WrittenKey } from './testing/apiKeyWorld.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import {
    AT as STAGE_AT, WAITS as STAGE_WAITS, claimed, embedder, firstPorts, reachedBy, receive, relayed, stageJob, stageKey, stageWorld, type StageWorld,
} from './testing/stageWorld.ts';

let s: ScratchDatabase;
let keys: ReturnType<typeof apiKeyWorld>;
// The product's client: a stage's transaction runs on the client the service runs it on.
before(async () => {
    s = await createScratchDatabase({ client: 'product' });
    keys = apiKeyWorld(s);
});
after(async () => { await s?.drop(); });

/** The URL of a database of the suite's server. */
function urlOf(database: string): string {
    const u = new URL(maintenanceUrl());
    u.pathname = `/${database}`;
    return u.toString();
}

/** The code of what ended a statement: the first a cause under the failure carries. */
const codeOf = (error: unknown) => {
    for (const e of errorChain(error)) if (typeof e.code === 'string') return e.code;
    return String(error);
};

/** Rolls a transaction back once its body has run. */
class RolledBack extends Error {
    constructor() { super('rolled back'); }
}

/** A test that waits on the server fails, rather than hangs, when the wait never ends. */
const WAITS = { timeout: 20_000 };

/** `promise`, or a rejection once the test runs out of time: an await on an event that never comes ends with its test. */
function bounded<T>(t: TestContext, promise: Promise<T>, what: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const ended = () => reject(new Error(`the test ran out of time waiting for ${what}`));
        if (t.signal.aborted) ended();
        t.signal.addEventListener('abort', ended, { once: true });
        promise.then(resolve, reject).finally(() => t.signal.removeEventListener('abort', ended));
    });
}

/** The pid of the backend a transaction of the test's runs on, the suite's client's or the product's, read in it: what the server names its waits by. */
async function pidIn(q: postgres.TransactionSql | Executor): Promise<number> {
    const [row] = typeof q === 'function' ? await q<{ pid: number }[]>`SELECT pg_catalog.pg_backend_pid() AS pid`
        : await q.execute<{ pid: number }>(sql`SELECT pg_catalog.pg_backend_pid() AS pid`);
    return row!.pid;
}

/** A wait the test reads: of the backend of one transaction of its own, or of every backend one of its transactions blocks. */
type Wait = { readonly waiter: number } | { readonly blockedBy: number };

/**
 * The backends `wait` names that wait on a lock now (pg_blocking_pids), and the tables whose rows they wait for, in one look of the test's
 * own transactions alone: one that waits for a row holds its tuple lock, granted, while it waits for the transaction that holds the row
 * (heap_lock_tuple and heap_update, in Postgres' heapam.c). Any other backend's wait, on any lock, is none of it.
 */
async function waitsOf(wait: Wait): Promise<{ waiting: number; relations: string[] }> {
    const [row] = await s.sql<{ waiting: number; relations: string[] }[]>`
        WITH backends AS (SELECT a.pid, pg_catalog.pg_blocking_pids(a.pid) AS blockers FROM pg_catalog.pg_stat_activity AS a WHERE a.datname = ${s.name}),
            waiting AS (SELECT b.pid FROM backends AS b WHERE pg_catalog.cardinality(b.blockers) > 0
                AND (b.pid = ${'waiter' in wait ? wait.waiter : null}::int OR ${'blockedBy' in wait ? wait.blockedBy : null}::int = ANY (b.blockers)))
        SELECT (SELECT count(*)::int FROM waiting) AS waiting, ARRAY(SELECT DISTINCT l.relation::regclass::text FROM pg_catalog.pg_locks AS l
            JOIN waiting AS w ON w.pid = l.pid WHERE l.locktype = 'tuple' AND l.granted ORDER BY 1) AS relations`;
    return row!;
}

/**
 * The tables whose rows `wait` waits for, once one of its backends waits on a lock (waitsOf); 'ended' once `unless` settles first -- what
 * was to wait ended without waiting --; a rejection once the test runs out of time. Each look at the server is a statement, awaited
 * before the next: no timer paces it.
 */
async function waitedOrEnded(t: TestContext, wait: Wait, unless: Promise<unknown>): Promise<string[] | 'ended'> {
    let settled = false;
    unless.then(() => { settled = true; }, () => { settled = true; });
    for (;;) {
        const seen = await waitsOf(wait);
        if (seen.waiting > 0) return seen.relations;
        if (settled) return 'ended';
        if (t.signal.aborted) throw new Error('the test ran out of time waiting for a wait on a lock');
    }
}

/** The tables whose rows `wait` waits for, once it waits on a lock; rejects once `unless` settles first, or once the test runs out of time. */
async function waitingOn(t: TestContext, wait: Wait, unless: Promise<unknown>, what: string): Promise<string[]> {
    const seen = await waitedOrEnded(t, wait, unless);
    if (seen === 'ended') throw new Error(`${what} ended without waiting on a lock`);
    return seen;
}

/**
 * A backend of the scratch database waiting on a lock beside the test, until it ends: an advisory lock one connection of the suite's
 * holds and another asks for, which no transaction of the test's takes part in.
 */
async function strangerWaiting(t: TestContext): Promise<void> {
    const [holder, asker] = [await s.sql.reserve(), await s.sql.reserve()];
    await holder`SELECT pg_catalog.pg_advisory_lock(28282)`;
    const [{ pid }] = await asker<{ pid: number }[]>`SELECT pg_catalog.pg_backend_pid() AS pid`;
    const asked = asker`SELECT pg_catalog.pg_advisory_lock(28282)`.execute();
    t.after(async () => {
        await holder`SELECT pg_catalog.pg_advisory_unlock_all()`;
        await asked.catch(() => {});
        await asker`SELECT pg_catalog.pg_advisory_unlock_all()`;
        holder.release();
        asker.release();
    });
    await waitingOn(t, { waiter: pid }, asked, 'the stranger');
}

// ------------------------------------------------------------------------------------------------- a world of one key

/** The instant every key is created at. */
const T0 = Date.UTC(2026, 9, 20, 12, 0, 0);
/** The commit's instant, and the request's, unless a case says otherwise: a second after the key's creation. */
const AT = T0 + 1_000;
/** The instant the suite's revocations of a key write: after its creation, as the schema asks (api_keys_revoked_at_chk). */
const REVOKED_AT = new Date(T0 + 2_000);

let worlds = 0;

/**
 * A project of its own, committed: its owner, its Space, an app, and one key of that app for the Space, created at T0, held
 * by a subject who administers the project by a live grant -- or, with `holder: 'owner'`, by the owner, who holds no grant.
 * Every test takes its own, so none finds another's rows.
 */
async function keyWorld(options: { readonly holder?: 'grant' | 'owner'; readonly expiresAt?: Date } = {}) {
    const n = ++worlds;
    const projectId = `prj-key-${n}`;
    const spaceId = 'space';
    const owner = `owner-key-${n}`;
    const holder = options.holder === 'owner' ? owner : `holder-key-${n}`;
    await s.sql`INSERT INTO core.users (subject) VALUES (${owner})`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${projectId}, ${owner}, 'A project')`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${projectId}, ${spaceId}, 'A Space')`;
    if (holder !== owner) await keys.admin(projectId, holder, owner);
    const appId = await keys.app(projectId);
    const key = await keys.key({
        projectId, appId, heldBy: holder, spaceIds: [spaceId], createdAt: new Date(T0),
        ...(options.expiresAt === undefined ? {} : { expiresAt: options.expiresAt }),
    });
    // The key's end as its row holds it, in epoch microseconds: what the commit's read hands back with a key that holds.
    const [{ expires_at: endsAt }] = await s.sql<{ expires_at: Date }[]>`SELECT expires_at FROM core.api_keys WHERE key_id = ${key.keyId}`;
    return { projectId, spaceId, owner, holder, appId, key, endsAtMicros: endsAt.getTime() * 1000, scope: { projectId, clusterId: spaceId } };
}

type KeyWorld = Awaited<ReturnType<typeof keyWorld>>;

/** What the commit's read finds in a key world before a writer changes it: the project's and the Space's facts, no subject's, and the key, holding. */
function holdingIn(w: KeyWorld): SpaceWriteFactsOfKeys {
    const facts: SpaceWriteFacts = {
        project: { status: 'active', state: 'active', subjectIsOwner: false, subjectIsAdministrator: false },
        cluster: { state: 'active', currentEpoch: 0 },
        subjectIsClusterMember: false,
    };
    return {
        facts,
        keys: new Map([[w.key.keyId, { holds: true, caller: { kind: 'api_key', projectId: w.projectId, spaceIds: [w.spaceId], readSpaceIds: [], operations: ['ingest', 'search'] }, endsAtMicros: w.endsAtMicros }]]),
    };
}

/** The facts a stage's commit reads of a key's job, in a transaction of its own as the stages' writer opens one (documentStages.ts, gate). */
const commitRead = (scope: SpaceScope, keyId: string, clock: () => number) => s.db.transaction(async (tx) => (await readSpaceWriteFactsOfKeys(tx, scope, [keyId], clock)).keys.get(keyId)!);

// ------------------------------------------------------------------------------------------------- the order of the locks

type Row = 'project' | 'grant' | 'Space' | 'key';
const ORDER: readonly Row[] = ['project', 'grant', 'Space', 'key'];

/** The statement that names a row of the key world, as a writer outside the read names it. */
function rowOf(row: Row, w: KeyWorld): { text: string; params: string[] } {
    if (row === 'project') return { text: 'SELECT 1 FROM core.projects WHERE project_id = $1', params: [w.projectId] };
    if (row === 'grant') return { text: 'SELECT 1 FROM core.project_admins WHERE project_id = $1 AND subject = $2', params: [w.projectId, w.holder] };
    if (row === 'Space') return { text: 'SELECT 1 FROM core.clusters WHERE project_id = $1 AND cluster_id = $2', params: [w.projectId, w.spaceId] };
    return { text: 'SELECT 1 FROM core.api_keys WHERE key_id = $1', params: [w.key.keyId] };
}

/** The table each row is a row of, as pg_locks names it. */
const TABLE_OF: Readonly<Record<Row, string>> = { project: 'core.projects', grant: 'core.project_admins', Space: 'core.clusters', key: 'core.api_keys' };

/** Whether another transaction holds a lock on the row: FOR UPDATE NOWAIT refused with 55P03, in a transaction always rolled back. */
async function lockedElsewhere(row: { text: string; params: string[] }): Promise<boolean> {
    try {
        await s.sql.begin(async (q) => {
            await q.unsafe(`${row.text} FOR UPDATE NOWAIT`, row.params);
            throw new RolledBack();
        });
    } catch (error) {
        if (error instanceof RolledBack) return false;
        if (codeOf(error) === '55P03') return true;
        throw error;
    }
    throw new Error('the probe was not rolled back');
}

/** Holds the row FOR UPDATE in a transaction of this suite's, its backend's `pid`, until `release` is called or the test ends. */
async function holding(t: TestContext, row: { text: string; params: string[] }): Promise<{ release: () => void; done: Promise<unknown>; pid: number }> {
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    t.signal.addEventListener('abort', () => release(), { once: true });
    let taken!: (pid: number) => void;
    const held = new Promise<number>((resolve) => { taken = resolve; });
    const done = s.sql.begin(async (q) => {
        const pid = await pidIn(q);
        await q.unsafe(`${row.text} FOR UPDATE`, row.params);
        taken(pid);
        await released;
    });
    t.after(async () => {
        release();
        await done.catch(() => {});
    });
    const pid = await bounded(t, Promise.race([held, done.then((): never => { throw new Error('the holder ended before it held the row'); })]), 'the holder');
    return { release, done, pid };
}

/**
 * A stage's commit's transaction, stopped once its read of the key has its facts: `read` resolves then, and the transaction
 * holds its locks until `finish` is called or the test ends.
 */
function commitReadHeld(t: TestContext, w: KeyWorld) {
    let readDone!: () => void;
    const read = new Promise<void>((resolve) => { readDone = resolve; });
    let finish!: () => void;
    const finished = new Promise<void>((resolve) => { finish = resolve; });
    const facts = s.db.transaction(async (tx) => {
        const found = await readSpaceWriteFactsOfKeys(tx, w.scope, [w.key.keyId], () => AT);
        readDone();
        await finished;
        return found;
    });
    facts.catch(() => {});
    t.after(async () => {
        finish();
        await facts.catch(() => {});
    });
    return { read, finish, facts };
}

test('the commit\'s read of a key takes its locks in the order project, grant, Space, key: stopped on each row a writer holds, it holds every row before it and none after', WAITS, async (t) => {
    const seen: Record<string, Partial<Record<Row, boolean>>> = {};
    const waitedOn: Partial<Record<Row, string[]>> = {};
    for (const stop of ORDER) {
        const w = await keyWorld();
        const holder = await holding(t, rowOf(stop, w));
        const reader = commitReadHeld(t, w);
        try {
            waitedOn[stop] = await waitingOn(t, { blockedBy: holder.pid }, Promise.race([reader.read, reader.facts]), `the commit's read, on the ${stop}`);
            const held: Partial<Record<Row, boolean>> = {};
            for (const row of ORDER.filter((r) => r !== stop)) held[row] = await lockedElsewhere(rowOf(row, w));
            seen[`waiting on the ${stop}`] = held;
        } finally {
            holder.release();
            await holder.done;
        }
        await bounded(t, reader.read, 'the commit\'s read');
        // The control, in the same run: the read done, every row is held, the one the writer held among them.
        const all: Partial<Record<Row, boolean>> = {};
        for (const row of ORDER) all[row] = await lockedElsewhere(rowOf(row, w));
        seen[`read, after the ${stop}`] = all;
        reader.finish();
        assert.deepEqual(await bounded(t, reader.facts, 'the commit'), holdingIn(w));
    }
    // The read waited on the row the writer held, and on no other.
    assert.deepEqual(waitedOn, Object.fromEntries(ORDER.map((row) => [row, [TABLE_OF[row]]])));
    const every = { project: true, grant: true, Space: true, key: true };
    assert.deepEqual(seen, {
        'waiting on the project': { grant: false, Space: false, key: false },
        'read, after the project': every,
        'waiting on the grant': { project: true, Space: false, key: false },
        'read, after the grant': every,
        'waiting on the Space': { project: true, grant: true, key: false },
        'read, after the Space': every,
        'waiting on the key': { project: true, grant: true, Space: true },
        'read, after the key': every,
    });
});

// ------------------------------------------------------------------------------------------------- a killer of the key

/**
 * The commit's parts read in the other order, the suite's own statements, each awaited before the next and FOR SHARE: the key's row, the
 * project, the holder's grant, the Space -- the key locked before the row either killer takes first, the order whose deadlock this suite
 * shows; decided as the commit decides (holdsAtCommit), no barrier written. The product's statement takes the project, its FROM, first.
 */
async function keyFirst(tx: Executor, w: KeyWorld): Promise<boolean> {
    const [key] = await tx.select({ createdAt: apiKeys.createdAt, expiresAt: apiKeys.expiresAt }).from(apiKeys)
        .where(and(eq(apiKeys.keyId, w.key.keyId), keyNotRevoked())).for('share');
    const [project] = await tx.select({ ownerId: projects.ownerId }).from(projects)
        .where(and(eq(projects.projectId, w.projectId), isNull(projects.deletedAt))).for('share');
    const [grant] = await tx.select({ grantedAt: projectAdmins.grantedAt }).from(projectAdmins)
        .where(and(eq(projectAdmins.projectId, w.projectId), eq(projectAdmins.subject, w.holder), isNull(projectAdmins.revokedAt))).for('share');
    await tx.select({ clusterId: clusters.clusterId }).from(clusters)
        .where(and(eq(clusters.projectId, w.projectId), eq(clusters.clusterId, w.spaceId), isNull(clusters.deletedAt))).for('share');
    return holdsAtCommit({
        key: key === undefined ? null : { madeAtMicros: key.createdAt.getTime() * 1000, endsAtMicros: key.expiresAt.getTime() * 1000 },
        holderIsOwner: project?.ownerId === w.holder, holderGrantedAtMicros: grant === undefined ? null : grant.grantedAt.getTime() * 1000,
        holderBarred: false, appLive: true,
    }, AT);
}

/** The killers of a key whose order the commit's read meets: each writes its first row, and then the keys. */
type Killer = 'a role revoked' | 'the ownership transferred';

test('a killer that writes its own row first and then the keys -- a role revoked, the grant; the ownership transferred, the project -- meets no deadlock with the commit\'s read, whichever comes first; a read that locked the key first met one with each', WAITS, async (t) => {
    // The read's connection looks for a deadlock past the test's time, the killer's after 10 ms: a deadlock, when there
    // is one, is the killer's to meet.
    const patient = postgres(urlOf(s.name), { max: 1, onnotice: () => {}, connection: { ...startupParameters(), deadlock_timeout: '60s' } });
    t.after(() => patient.end({ timeout: 5 }));
    const reads = drizzle(patient);
    async function race(kind: Killer, read: (tx: Executor, w: KeyWorld) => Promise<boolean>, first: 'the killer' | 'the read') {
        // The owner holds the key the transfer kills, with no grant; the role's killer, an administrator's.
        const w = await keyWorld(kind === 'the ownership transferred' ? { holder: 'owner' } : {});
        const successor = `${w.owner}-successor`;
        if (kind === 'the ownership transferred') await s.sql`INSERT INTO core.users (subject) VALUES (${successor})`;
        let firstHeld!: () => void;
        const held = new Promise<void>((resolve) => { firstHeld = resolve; });
        let goOn!: () => void;
        const go = new Promise<void>((resolve) => { goOn = resolve; });
        t.after(() => goOn());
        let killerIs!: (pid: number) => void;
        const killerPid = new Promise<number>((resolve) => { killerIs = resolve; });
        // The killer, in one transaction: the holder's grant ended, or the project given to another owner, and then the keys the holder
        // holds in the project -- the longest order a killer may take: the end of a grant takes its first row alone (people.ts).
        const kill = () => s.sql.begin(async (q) => {
            killerIs(await pidIn(q));
            await q`SET LOCAL deadlock_timeout = '10ms'`;
            if (kind === 'a role revoked') {
                await q`UPDATE core.project_admins SET revoked_at = now(), revoked_by = ${w.owner}
                        WHERE project_id = ${w.projectId} AND subject = ${w.holder} AND revoked_at IS NULL`;
            } else {
                await q`UPDATE core.projects SET owner_id = ${successor} WHERE project_id = ${w.projectId}`;
            }
            firstHeld();
            await go;
            await q`UPDATE core.api_keys SET revoked_at = ${REVOKED_AT}
                    WHERE project_id = ${w.projectId} AND held_by = ${w.holder} AND revoked_at IS NULL`;
        });
        let readDone!: () => void;
        const readIsDone = new Promise<void>((resolve) => { readDone = resolve; });
        let finish!: () => void;
        const finished = new Promise<void>((resolve) => { finish = resolve; });
        t.after(() => finish());
        // The read's transaction, held open once it has read until `finish`.
        const reading = () => reads.transaction(async (tx) => {
            const holds = await read(tx, w);
            readDone();
            await finished;
            return holds;
        });
        let killer: Promise<unknown>;
        let read_: Promise<boolean>;
        let waiting: string;
        if (first === 'the killer') {
            // The killer holds its first row; the read comes, and waits on it; then the killer goes on to the keys.
            killer = kill();
            killer.catch(() => {});
            await bounded(t, Promise.race([held, killer]), 'the killer');
            finish();
            read_ = reading();
            read_.catch(() => {});
            waiting = `the read, on ${(await waitingOn(t, { blockedBy: await killerPid }, read_, 'the read, on the killer\'s first row')).join(', ')}`;
            goOn();
        } else {
            // The read holds its rows; the killer comes, and waits on its first row; then the read's transaction ends.
            read_ = reading();
            read_.catch(() => {});
            await bounded(t, Promise.race([readIsDone, read_]), 'the read');
            goOn();
            killer = kill();
            killer.catch(() => {});
            waiting = `the killer, on ${(await waitingOn(t, { waiter: await bounded(t, killerPid, 'the killer') }, killer, 'the killer, on its first row')).join(', ')}`;
            finish();
        }
        const [killed, holds] = await bounded(t, Promise.allSettled([killer, read_]), 'the killer and the read');
        return {
            waiting,
            killer: killed.status === 'fulfilled' ? 'committed' : codeOf(killed.reason),
            holds: holds.status === 'fulfilled' ? holds.value : codeOf(holds.reason),
        };
    }
    const product = (tx: Executor, w: KeyWorld) => readSpaceWriteFactsOfKeys(tx, w.scope, [w.key.keyId], () => AT).then((read) => read.keys.get(w.key.keyId)!.holds);
    const got: Record<string, unknown> = {};
    for (const kind of ['a role revoked', 'the ownership transferred'] as const) {
        got[`${kind}, the killer first`] = await race(kind, product, 'the killer');
        got[`${kind}, the read first`] = await race(kind, product, 'the read');
        got[`${kind}, the key locked first`] = await race(kind, keyFirst, 'the killer');
    }
    // The commit's read waited for the killer and read what it committed, or the killer waited for the commit's read; the
    // control, in the same run: the key locked first, held while the read waits on the killer's first row, which the
    // killer's keys then wait on.
    assert.deepEqual(got, {
        'a role revoked, the killer first': { waiting: 'the read, on core.project_admins', killer: 'committed', holds: false },
        'a role revoked, the read first': { waiting: 'the killer, on core.project_admins', killer: 'committed', holds: true },
        'a role revoked, the key locked first': { waiting: 'the read, on core.project_admins', killer: '40P01', holds: true },
        'the ownership transferred, the killer first': { waiting: 'the read, on core.projects', killer: 'committed', holds: false },
        'the ownership transferred, the read first': { waiting: 'the killer, on core.projects', killer: 'committed', holds: true },
        'the ownership transferred, the key locked first': { waiting: 'the read, on core.projects', killer: '40P01', holds: true },
    });
});

// ------------------------------------------------------------------------------------------------- two keys

/** The `i`-th key's id of the world `n`, in the order of the ids: 'key_' and 24 lowercase hex. */
const keyIdOf = (n: number, i: number): string => `key_${n.toString(16).padStart(8, '0')}${i.toString(16).padStart(16, '0')}`;

/**
 * A project of its own, its Space and an app with two keys for it, held by two administrators by a grant each, or both by one -- the
 * second key's row written first, so that a statement taking the keys in their rows' order takes the second first.
 */
async function twoKeyWorld(holders: 'two' | 'one') {
    const n = ++worlds;
    const projectId = `prj-keys-${n}`;
    const spaceId = 'space';
    const owner = `owner-keys-${n}`;
    const [first, second] = holders === 'two' ? [`holder-a-keys-${n}`, `holder-b-keys-${n}`] : [`holder-keys-${n}`, `holder-keys-${n}`];
    await s.sql`INSERT INTO core.users (subject) VALUES (${owner})`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${projectId}, ${owner}, 'A project')`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${projectId}, ${spaceId}, 'A Space')`;
    for (const holder of new Set([first, second])) await keys.admin(projectId, holder, owner);
    const appId = await keys.app(projectId);
    const secondKey = await keys.key({ projectId, appId, heldBy: second, spaceIds: [spaceId], createdAt: new Date(T0), keyId: keyIdOf(n, 2) });
    const firstKey = await keys.key({ projectId, appId, heldBy: first, spaceIds: [spaceId], createdAt: new Date(T0), keyId: keyIdOf(n, 1) });
    return { projectId, spaceId, holders: [first, second] as const, appId, keys: [firstKey, secondKey] as const, scope: { projectId, clusterId: spaceId } };
}

type TwoKeyWorld = Awaited<ReturnType<typeof twoKeyWorld>>;

type TwoKeyRow = 'project' | 'first grant' | 'second grant' | 'Space' | 'app' | 'first key' | 'second key';
const TWO_KEY_ORDER: readonly TwoKeyRow[] = ['project', 'first grant', 'second grant', 'Space', 'app', 'first key', 'second key'];
const TWO_KEY_TABLE_OF: Readonly<Record<TwoKeyRow, string>> = {
    project: 'core.projects', 'first grant': 'core.project_admins', 'second grant': 'core.project_admins', Space: 'core.clusters', app: 'core.apps',
    'first key': 'core.api_keys', 'second key': 'core.api_keys',
};

/** The statement that names a row of the two keys' world, as a writer outside the read names it. */
function rowOfTwo(row: TwoKeyRow, w: TwoKeyWorld): { text: string; params: string[] } {
    if (row === 'project') return { text: 'SELECT 1 FROM core.projects WHERE project_id = $1', params: [w.projectId] };
    if (row === 'first grant' || row === 'second grant') {
        return { text: 'SELECT 1 FROM core.project_admins WHERE project_id = $1 AND subject = $2', params: [w.projectId, w.holders[row === 'first grant' ? 0 : 1]] };
    }
    if (row === 'Space') return { text: 'SELECT 1 FROM core.clusters WHERE project_id = $1 AND cluster_id = $2', params: [w.projectId, w.spaceId] };
    if (row === 'app') return { text: 'SELECT 1 FROM core.apps WHERE project_id = $1 AND app_id = $2', params: [w.projectId, w.appId] };
    return { text: 'SELECT 1 FROM core.api_keys WHERE key_id = $1', params: [w.keys[row === 'first key' ? 0 : 1].keyId] };
}

/** Whether each key of the world holds, in the order of their ids, as the commit's read of both read them. */
const bothHold = (read: SpaceWriteFactsOfKeys, w: TwoKeyWorld) => w.keys.map((key) => read.keys.get(key.keyId)!.holds);

// The commit's read of two keys of two holders, given in the reverse of their ids' order, stopped on each of its rows in turn by a writer
// that holds it: every row before it held and none after -- project, grants by subject, Space, app, keys by id, the order every killer of
// keys takes; read on its own transaction, beside a stranger's wait on a lock of its own. @lesson -- red with the keys locked in another
// order than their ids' (readSpaceWriteFactsOfKeys, the keys' ORDER BY made descending): stopped on the first key, the read held the second.
test('the commit\'s read of two keys takes its locks in the order project, grants by subject, Space, app, keys by id, whatever the order it is given them in', WAITS, async (t) => {
    const seen: Record<string, Partial<Record<TwoKeyRow, boolean>>> = {};
    const waitedOn: Partial<Record<TwoKeyRow, string[]>> = {};
    const held: Record<string, boolean[]> = {};
    await strangerWaiting(t);
    for (const stop of TWO_KEY_ORDER) {
        const w = await twoKeyWorld('two');
        const holder = await holding(t, rowOfTwo(stop, w));
        let readDone!: () => void;
        const read = new Promise<void>((resolve) => { readDone = resolve; });
        let finish!: () => void;
        const finished = new Promise<void>((resolve) => { finish = resolve; });
        t.after(() => finish());
        const facts = s.db.transaction(async (tx) => {
            const found = await readSpaceWriteFactsOfKeys(tx, w.scope, [w.keys[1].keyId, w.keys[0].keyId], () => AT);
            readDone();
            await finished;
            return found;
        });
        facts.catch(() => {});
        try {
            waitedOn[stop] = await waitingOn(t, { blockedBy: holder.pid }, Promise.race([read, facts]), `the commit's read, on the ${stop}`);
            const others: Partial<Record<TwoKeyRow, boolean>> = {};
            for (const row of TWO_KEY_ORDER.filter((r) => r !== stop)) others[row] = await lockedElsewhere(rowOfTwo(row, w));
            seen[`waiting on the ${stop}`] = others;
        } finally {
            holder.release();
            await holder.done;
        }
        await bounded(t, read, 'the commit\'s read');
        finish();
        held[stop] = bothHold(await bounded(t, facts, 'the commit'), w);
    }
    assert.deepEqual(waitedOn, Object.fromEntries(TWO_KEY_ORDER.map((row) => [row, [TWO_KEY_TABLE_OF[row]]])));
    // Each row the read waited on, the rows before it held and those after not.
    assert.deepEqual(seen, Object.fromEntries(TWO_KEY_ORDER.map((stop, at) => [`waiting on the ${stop}`,
        Object.fromEntries(TWO_KEY_ORDER.filter((row) => row !== stop).map((row) => [row, TWO_KEY_ORDER.indexOf(row) < at]))])));
    assert.deepEqual(held, Object.fromEntries(TWO_KEY_ORDER.map((row) => [row, [true, true]])), 'the control: both keys hold');
});

// A bar of the holder of two keys -- every key it holds revoked in one statement (delegation.ts, revokeHeldKeysStatement) -- and the
// commit's read of both meet no deadlock, whichever comes first: the bar takes the keys in their ids' order, the read's. The control: a
// bar that takes the second key first, while the read holds the first and waits on the second, meets one. @lesson -- red with the bar's
// keys taken in their rows' order (revokeHeldKeysStatement, its ORDER BY taken out; the second key's row is written first): 40P01.
test('a bar of the holder of two keys meets no deadlock with the commit\'s read of both, whichever comes first; a bar that took the second key first met one', WAITS, async (t) => {
    // The read's connection looks for a deadlock past the test's time, the bar's after 10 ms: a deadlock, when there is one, is the bar's.
    const patient = postgres(urlOf(s.name), { max: 1, onnotice: () => {}, connection: { ...startupParameters(), deadlock_timeout: '60s' } });
    t.after(() => patient.end({ timeout: 5 }));
    const reads = drizzle(patient);
    async function race(bar: 'the product\'s' | 'the second key first', first: 'the read' | 'the bar') {
        const w = await twoKeyWorld('one');
        let readDone!: () => void;
        const readIsDone = new Promise<void>((resolve) => { readDone = resolve; });
        let finish!: () => void;
        const finished = new Promise<void>((resolve) => { finish = resolve; });
        t.after(() => finish());
        const reading = () => reads.transaction(async (tx) => {
            const read = await readSpaceWriteFactsOfKeys(tx, w.scope, [w.keys[0].keyId, w.keys[1].keyId], () => AT);
            readDone();
            await finished;
            return bothHold(read, w);
        });
        let barDone!: () => void;
        const barIsDone = new Promise<void>((resolve) => { barDone = resolve; });
        let letGo!: () => void;
        const released = new Promise<void>((resolve) => { letGo = resolve; });
        t.after(() => letGo());
        let barIs!: (pid: number) => void;
        const barPid = new Promise<number>((resolve) => { barIs = resolve; });
        const barring = () => s.db.transaction(async (tx) => {
            barIs(await pidIn(tx));
            await tx.execute(sql`SET LOCAL deadlock_timeout = '10ms'`);
            if (bar === 'the product\'s') await revokeHeldKeysStatement(tx, w.holders[0], REVOKED_AT.getTime(), { kind: 'system', id: 'TEST-bar' });
            else {
                await tx.execute(sql`SELECT 1 FROM core.api_keys WHERE key_id = ${w.keys[1].keyId} FOR UPDATE`);
                await tx.execute(sql`UPDATE core.api_keys SET revoked_at = ${REVOKED_AT.toISOString()}::timestamptz WHERE held_by = ${w.holders[0]} AND revoked_at IS NULL`);
            }
            barDone();
            await released;
        });
        let read_: Promise<boolean[]>;
        let bar_: Promise<unknown>;
        if (first === 'the read') {
            // The read waits on the first key, which a writer holds; the bar comes and waits too; then the writer lets the key go.
            const firstKey = await holding(t, { text: 'SELECT 1 FROM core.api_keys WHERE key_id = $1', params: [w.keys[0].keyId] });
            read_ = reading();
            read_.catch(() => {});
            await waitingOn(t, { blockedBy: firstKey.pid }, read_, 'the read, on the first key');
            bar_ = barring();
            bar_.catch(() => {});
            await waitingOn(t, { waiter: await bounded(t, barPid, 'the bar') }, bar_, 'the bar, behind the read');
            firstKey.release();
            await firstKey.done;
            await bounded(t, Promise.race([readIsDone, read_]), 'the read');
            finish();
            await bounded(t, Promise.race([barIsDone, bar_]), 'the bar').catch(() => {});
            letGo();
        } else {
            bar_ = barring();
            bar_.catch(() => {});
            await bounded(t, Promise.race([barIsDone, bar_]), 'the bar');
            read_ = reading();
            read_.catch(() => {});
            await waitingOn(t, { blockedBy: await barPid }, read_, 'the read, on the bar\'s keys');
            letGo();
            await bounded(t, Promise.race([readIsDone, read_]), 'the read');
            finish();
        }
        const [barred, holds] = await bounded(t, Promise.allSettled([bar_, read_]), 'the bar and the read');
        return { bar: barred.status === 'fulfilled' ? 'committed' : codeOf(barred.reason), holds: holds.status === 'fulfilled' ? holds.value : codeOf(holds.reason) };
    }
    assert.deepEqual({
        'the product\'s bar, the read first': await race('the product\'s', 'the read'),
        'the product\'s bar, the bar first': await race('the product\'s', 'the bar'),
        'a bar of the second key first, the read first': await race('the second key first', 'the read'),
    }, {
        'the product\'s bar, the read first': { bar: 'committed', holds: [true, true] },
        'the product\'s bar, the bar first': { bar: 'committed', holds: [false, false] },
        'a bar of the second key first, the read first': { bar: '40P01', holds: [true, true] },
    });
});

// ------------------------------------------------------------------------------------------------- a key revoked beside a stage

/** A page a key of the project's app sends, masked: one passage. */
const LEASE_NOTE = 'TEST The depot is let from the first of March.';

/** The document's row as a first stage leaves it, and the passages of its version: what a stage that committed wrote. */
async function versionOf(w: StageWorld, documentId: string) {
    const [row] = await s.sql<{ version: number; passages: number }[]>`SELECT d.version, (SELECT count(*)::int FROM core.passages p
        WHERE p.project_id = d.project_id AND p.document_id = d.document_id) AS passages FROM core.documents d
        WHERE d.project_id = ${w.projectId} AND d.document_id = ${documentId}`;
    return { version: row!.version, passages: row!.passages };
}

// A key revoked once a stage has read its facts, its COMMIT not yet sent: the stage's transaction holds the key's row FOR SHARE until it
// ends, so the revocation waits for the stage's commit, and no stage commits after a revocation that came after its read.
// @lesson: red with the key's row read under no lock (spaceWriteFacts.ts, readSpaceWriteFactsOfKeys): the revocation commits while
// the stage's COMMIT is held, and the stage commits its version after it, under a key revoked before its commit.
test('a key revoked while a stage\'s transaction holds its facts waits for the stage\'s commit: the version committed first, the revocation\'s transaction reading it', STAGE_WAITS, async (t) => {
    const w = await stageWorld(s);
    const key = await stageKey(s, w);
    const written = await receive(s, w, { content: LEASE_NOTE, key });
    const [job] = await claimed(s, [stageJob(written, 1)]);
    // The stage on a client of its own through a relay that holds its COMMIT: its facts read, its rows written, every lock held.
    const { relay, db } = await relayed(t, s, { holdingText: 'commit\0' });
    relay.hold(true);
    const held = relay.nextHeld();
    const stage = runStageOne(firstPorts(w, db, embedder()), job!);
    stage.catch(() => {});
    await reachedBy(held, stage, 'its COMMIT, held at the relay');
    const keyHeldByTheStage = await lockedElsewhere({ text: 'SELECT 1 FROM core.api_keys WHERE key_id = $1', params: [key.keyId] });
    // The revocation of a key's row; and, in its transaction, the version's passages as it reads them after its UPDATE.
    let revocationIs!: (pid: number) => void;
    const revocationPid = new Promise<number>((resolve) => { revocationIs = resolve; });
    const revocation = s.sql.begin(async (q) => {
        revocationIs(await pidIn(q));
        await q`UPDATE core.api_keys SET revoked_at = ${STAGE_AT} WHERE key_id = ${key.keyId}`;
        const [{ n }] = await q<{ n: number }[]>`SELECT count(*)::int AS n FROM core.passages WHERE project_id = ${w.projectId} AND document_id = ${written.documentId}`;
        return n;
    });
    revocation.catch(() => {});
    const waited = await waitedOrEnded(t, { waiter: await bounded(t, revocationPid, 'the revocation') }, revocation);
    relay.hold(false);
    relay.release();
    const [committed, revoked] = await bounded(t, Promise.allSettled([stage, revocation]), 'the stage and the revocation');
    assert.deepEqual({
        keyHeldByTheStage,
        revocation: waited === 'ended' ? 'did not wait' : `waited, on ${waited.join(', ')}`,
        versionTheRevocationRead: revoked.status === 'fulfilled' ? revoked.value : codeOf(revoked.reason),
        stage: committed.status === 'fulfilled' ? committed.value : String(committed.reason),
        stored: await versionOf(w, written.documentId),
    }, {
        keyHeldByTheStage: true,
        revocation: 'waited, on core.api_keys',
        // Read after the revocation's UPDATE returned: the stage's transaction had committed the version by then.
        versionTheRevocationRead: 1,
        stage: { kind: 'committed', written: 1 },
        stored: { version: 1, passages: 1 },
    });
});

// A key whose revocation holds its row, written and not committed, when a stage reads its facts: the stage's read, FOR SHARE, waits on
// the revocation, then reads the key revoked: the stage is refused, credential_revoked, its transaction rolled back whole.
// @lesson: red with the key's row read under no lock: the read found the key holding on its snapshot, and the stage committed its
// version under a key whose revocation committed after it.
test('a key whose revocation holds its row when a stage reads its facts: the read waits on it, and once the revocation commits the stage is refused, credential_revoked, nothing written', STAGE_WAITS, async (t) => {
    const w = await stageWorld(s);
    const key = await stageKey(s, w);
    const written = await receive(s, w, { content: LEASE_NOTE, key });
    const [job] = await claimed(s, [stageJob(written, 1)]);
    let rowHeld!: () => void;
    const held = new Promise<void>((resolve) => { rowHeld = resolve; });
    let goOn!: () => void;
    const go = new Promise<void>((resolve) => { goOn = resolve; });
    t.after(() => goOn());
    // The revocation, written and not committed: it holds the key's row.
    let revocationPid = 0;
    const revocation = s.sql.begin(async (q) => {
        revocationPid = await pidIn(q);
        await q`UPDATE core.api_keys SET revoked_at = ${STAGE_AT} WHERE key_id = ${key.keyId}`;
        rowHeld();
        await go;
    });
    revocation.catch(() => {});
    await bounded(t, Promise.race([held, revocation]), 'the revocation');
    const stage = runStageOne(firstPorts(w, s.db, embedder()), job!);
    stage.catch(() => {});
    const waited = await waitedOrEnded(t, { blockedBy: revocationPid }, stage);
    goOn();
    const [revoked, refused] = await bounded(t, Promise.allSettled([revocation, stage]), 'the revocation and the stage');
    assert.deepEqual({
        stagesRead: waited === 'ended' ? 'did not wait' : `waited, on ${waited.join(', ')}`,
        revocation: revoked.status === 'fulfilled' ? 'committed' : codeOf(revoked.reason),
        stage: refused.status === 'fulfilled' ? refused.value : String(refused.reason),
        stored: await versionOf(w, written.documentId),
    }, {
        stagesRead: 'waited, on core.api_keys',
        revocation: 'committed',
        stage: { kind: 'refused', outcome: { reason: 'credential_revoked' } },
        stored: { version: 0, passages: 0 },
    });
});

// ------------------------------------------------------------------------------------------------- the commit's instant

test('the commit\'s read alone decides the key at an instant read once it has returned: one whose end comes while it waits on a row another writer holds does not hold', WAITS, async (t) => {
    // The read as a stage's transaction makes it, on its own: the stage's commit compares the key's end again after its last
    // lock, which would hide a read that decided at an instant before its wait -- every other caller of the read takes
    // its answer as it is.
    const read = async (w: KeyWorld, clock: { at: number }, meanwhile: () => void) => {
        const space = await holding(t, rowOf('Space', w));
        const reading = commitRead(w.scope, w.key.keyId, () => clock.at);
        reading.catch(() => {});
        await waitingOn(t, { blockedBy: space.pid }, reading, 'the commit\'s read, on the Space');
        meanwhile();
        space.release();
        await space.done;
        return (await bounded(t, reading, 'the commit\'s read')).holds;
    };
    const ending = await keyWorld({ expiresAt: new Date(T0 + 60_000) });
    const endingClock = { at: T0 + 59_000 };
    const open = await keyWorld({ expiresAt: new Date(T0 + 60_000) });
    const openClock = { at: T0 + 59_000 };
    assert.deepEqual({
        ended: await read(ending, endingClock, () => { endingClock.at = T0 + 60_000; }),
        open: await read(open, openClock, () => { openClock.at = T0 + 59_999; }),
    }, { ended: false, open: true }, 'its end come while the read waited; the control, still open');
});

// ------------------------------------------------------------------------------------------------- two forms of one rule

test('the two forms of the rule agree, world by world: the request\'s, readApiKey, finds the key exactly where the commit\'s read says it holds', async () => {
    const got: Record<string, { request: boolean; commit: boolean }> = {};
    const want: Record<string, { request: boolean; commit: boolean }> = {};
    const both = async (world: string, w: KeyWorld, key: WrittenKey, at: number, holds: boolean) => {
        const request = (await readApiKey(s.db, key.proof(at))).key;
        const commit = await commitRead(w.scope, key.keyId, () => at);
        got[world] = { request: request !== null, commit: commit.holds };
        want[world] = { request: holds, commit: holds };
        // Where both hold, the caller the commit decides on is the key the request reads.
        if (request !== null && commit.holds) {
            assert.deepEqual(commit.caller, { kind: 'api_key', projectId: request.projectId, spaceIds: request.spaceIds, readSpaceIds: [], operations: request.operations }, world);
        }
    };
    const live = await keyWorld();
    await both('live', live, live.key, AT, true);
    const revoked = await keyWorld();
    await keys.revoke(revoked.key.keyId, REVOKED_AT);
    await both('revoked', revoked, revoked.key, AT, false);
    const ending = await keyWorld({ expiresAt: new Date(T0 + 60_000) });
    await both('ended: at its end', ending, ending.key, T0 + 60_000, false);
    await both('ended: a millisecond before its end', ending, ending.key, T0 + 59_999, true);
    // A rotation shortens the key it replaces to the end of their overlap.
    const rotated = await keyWorld();
    const heir = await keys.replace(rotated.key, 'rotation', { heldBy: rotated.holder, spaceIds: [rotated.spaceId], createdAt: new Date(T0 + 5_000) },
        new Date(T0 + 10_000));
    await both('a rotation\'s predecessor, before its overlap\'s end', rotated, rotated.key, T0 + 9_999, true);
    await both('a rotation\'s predecessor, at its overlap\'s end', rotated, rotated.key, T0 + 10_000, false);
    await both('a rotation\'s predecessor, after its overlap\'s end', rotated, rotated.key, T0 + 10_001, false);
    await both('a rotation\'s heir, at the overlap\'s end', rotated, heir, T0 + 10_000, true);
    const granted = await keyWorld();
    await both('its holder an administrator by a live grant', granted, granted.key, AT, true);
    await s.sql`UPDATE core.project_admins SET revoked_at = now(), revoked_by = ${granted.owner}
                WHERE project_id = ${granted.projectId} AND subject = ${granted.holder}`;
    await both('that grant revoked', granted, granted.key, AT, false);
    // A grant in force given no later than the key was made, at the microsecond: the server's own text, as a row holds it.
    for (const [world, givenAt, holds] of [['a microsecond before the key was made', '2026-10-20T11:59:59.999999Z', true], ['the instant the key was made', '2026-10-20T12:00:00Z', true],
        ['a microsecond after the key was made', '2026-10-20T12:00:00.000001Z', false]] as const) {
        await s.sql`UPDATE core.project_admins SET granted_at = ${givenAt}::text::timestamptz, revoked_at = NULL, revoked_by = NULL WHERE project_id = ${granted.projectId} AND subject = ${granted.holder}`;
        await both(`a grant given ${world}`, granted, granted.key, AT, holds);
    }
    const owned = await keyWorld({ holder: 'owner' });
    await both('its holder the owner, with no grant', owned, owned.key, AT, true);
    await keys.admin(owned.projectId, owned.owner, owned.owner, new Date(AT));
    await both('its holder the owner, with a grant given after the key was made', owned, owned.key, AT, true);
    await s.sql`DELETE FROM core.project_admins WHERE project_id = ${owned.projectId}`;
    const successor = `${owned.owner}-successor`;
    await s.sql`INSERT INTO core.users (subject) VALUES (${successor})`;
    await s.sql`UPDATE core.projects SET owner_id = ${successor} WHERE project_id = ${owned.projectId}`;
    await both('the ownership transferred to another subject', owned, owned.key, AT, false);
    const barred = await keyWorld();
    await s.sql`INSERT INTO core.authentication_barriers (subject, barred_at) VALUES (${barred.holder}, ${new Date(T0)})`;
    await both('its holder barred', barred, barred.key, AT, false);
    await s.sql`DELETE FROM core.authentication_barriers WHERE subject = ${barred.holder}`;
    await both('the barrier lifted', barred, barred.key, AT, true);
    // A tombstoned project is no project, to either form: its owner's key and its administrator's hold nowhere.
    const tombstonedOwned = await keyWorld({ holder: 'owner' });
    const tombstonedGranted = await keyWorld();
    for (const w of [tombstonedOwned, tombstonedGranted]) await s.sql`UPDATE core.projects SET deleted_at = now() WHERE project_id = ${w.projectId}`;
    await both('its project tombstoned, its holder the owner', tombstonedOwned, tombstonedOwned.key, AT, false);
    await both('its project tombstoned, its holder an administrator by a live grant', tombstonedGranted, tombstonedGranted.key, AT, false);
    // Ends below the millisecond, as a writer on the server's clock leaves them, cast there from text -- a parameter the
    // server types as a date the driver writes at the millisecond, a string too --: the commit's end in microseconds and
    // the request's compared in the statement give one answer on either side of the instant.
    const after = await keyWorld();
    await s.sql`UPDATE core.api_keys SET expires_at = ${'2026-10-20T12:01:00.000500Z'}::text::timestamptz WHERE key_id = ${after.key.keyId}`;
    await both('its end half a millisecond after the instant', after, after.key, T0 + 60_000, true);
    await both('its end half a millisecond before the next', after, after.key, T0 + 60_001, false);
    const before = await keyWorld();
    await s.sql`UPDATE core.api_keys SET expires_at = ${'2026-10-20T12:00:59.999999Z'}::text::timestamptz WHERE key_id = ${before.key.keyId}`;
    await both('its end a microsecond before the next millisecond', before, before.key, T0 + 59_999, true);
    await both('its end a microsecond before the instant', before, before.key, T0 + 60_000, false);
    assert.deepEqual(got, want);
});
