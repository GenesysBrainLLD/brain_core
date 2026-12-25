// The write facts in one statement, held on the server against the four statements' read, kept here as the oracle: the facts of every
// generated world, plainly and under FOR SHARE; one statement and two round trips; the locks in the order project, grant, Space,
// membership, the subject's own alone; text no row can hold never sent; a failure reduced to its code; and a probe of an index for each
// sub-SELECT. Each is a lesson below.
//
// The waits are provoked -- a row a writer of this suite holds, a lock it queues on --, never a sleep's, and each is bounded by its test.
// A deadlock is found by the backend whose deadlock_timeout this suite set short, the other's set past the test's time, so that which
// of the two is aborted is the suite's choice and not a race of timers. Needs a server, as the other suites here
// (testing/scratchDatabase.ts), and a superuser, which log_statement and deadlock_timeout ask for.

import { after, before, test, type TestContext } from 'node:test';
import { heldWaitsReach } from './testing/waits.ts';
import assert from 'node:assert/strict';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { connectDatabase, startupParameters, type Executor } from '../../../../packages/db/src/index.ts';
import type { SpaceWriteFacts } from '../../../../packages/kernel-authorization/src/index.ts';
import { holdsUnstorableCharacter } from '../ingest/contract.ts';
import type { SpaceScope } from '../ingest/ports.ts';
import { clusterMembers, clusters, projectAdmins, projects } from '../schema/index.ts';
import { errorChain } from './postgresError.ts';
import { SpaceWriteFactsFailure, readSpaceWriteFacts } from './spaceWriteFacts.ts';
import { heldRelay } from './testing/heldRelay.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { statementLog } from './testing/statementLog.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase(); });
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
    return undefined;
};

/** Rolls a transaction back once its body has run, carrying the body's value out. */
class RolledBack<T> extends Error {
    readonly value: T;
    constructor(value: T) {
        super('rolled back');
        this.value = value;
    }
}

/** Runs `body` in a transaction that is always rolled back, so each case finds the database as installed. */
async function inRolledBack<T>(body: (tx: Executor) => Promise<T>): Promise<T> {
    try {
        await s.db.transaction(async (tx) => { throw new RolledBack(await body(tx)); });
    } catch (error) {
        if (error instanceof RolledBack) return error.value as T;
        throw error;
    }
    throw new Error('the transaction was not rolled back');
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

/** Resolves once `n` backends of the scratch database wait on a lock; fails at once where `unless` settles first (waits.ts, heldWaitsReach). */
const waitingOnLocks = (t: TestContext, n: number, unless: Promise<unknown>, what: string): Promise<void> => heldWaitsReach(t, s.sql, s.name, n, what, unless);

// ------------------------------------------------------------------------------------------------- the oracle

/**
 * The write facts read by four statements in series, the project, the grant, the Space and the membership, each awaited before the next
 * and none past a missing project, under FOR SHARE with `lock`. `order` reads the membership before the Space: the order whose deadlock
 * the suite shows.
 */
async function fourStatements(
    db: Executor, scope: SpaceScope, subject: string, lock: boolean, order: 'space first' | 'membership first' = 'space first',
): Promise<SpaceWriteFacts> {
    const projectQuery = db.select({ status: projects.status, state: projects.state, ownerId: projects.ownerId })
        .from(projects)
        .where(and(eq(projects.projectId, scope.projectId), isNull(projects.deletedAt)));
    const [project] = lock ? await projectQuery.for('share') : await projectQuery;

    const grantQuery = db.select({ subject: projectAdmins.subject }).from(projectAdmins)
        .where(and(eq(projectAdmins.projectId, scope.projectId), eq(projectAdmins.subject, subject), isNull(projectAdmins.revokedAt)));
    const grants = project ? (lock ? await grantQuery.for('share') : await grantQuery) : [];

    const clusterQuery = db.select({ state: clusters.state, currentEpoch: clusters.currentEpoch }).from(clusters)
        .where(and(eq(clusters.projectId, scope.projectId), eq(clusters.clusterId, scope.clusterId), isNull(clusters.deletedAt)));
    const memberQuery = membershipRead(db, scope, subject);
    const readSpace = async () => (project ? (lock ? await clusterQuery.for('share') : await clusterQuery) : []);
    const readMemberships = async () => (project ? (lock ? await memberQuery.for('share') : await memberQuery) : []);
    const [cluster] = order === 'space first' ? await readSpace() : [];
    const memberships = await readMemberships();
    const [late] = order === 'membership first' ? await readSpace() : [];
    const space = cluster ?? late;

    return {
        project: project
            ? { status: project.status, state: project.state, subjectIsOwner: project.ownerId === subject, subjectIsAdministrator: grants.length > 0 }
            : null,
        cluster: space ? { state: space.state, currentEpoch: space.currentEpoch } : null,
        subjectIsClusterMember: memberships.length > 0,
    };
}

/** The four statements' membership read: the subject's live row in the Space. */
function membershipRead(db: Executor, scope: SpaceScope, subject: string) {
    return db.select({ subject: clusterMembers.subject }).from(clusterMembers)
        .where(and(eq(clusterMembers.projectId, scope.projectId), eq(clusterMembers.clusterId, scope.clusterId),
            eq(clusterMembers.subject, subject), isNull(clusterMembers.deletedAt)));
}

// ------------------------------------------------------------------------------------------------- generated worlds

type World = {
    projects: Array<{
        projectId: string; owner: string; status: 'active' | 'inactive' | 'suspended' | 'read_only'; state: 'active' | 'frozen'; tombstoned: boolean;
        incarnationId: string;
        grants: Array<{ subject: string; revoked: boolean }>;
        spaces: Array<{ spaceId: string; state: 'active' | 'rekeying'; epoch: number; tombstoned: boolean }>;
        memberships: Array<{ spaceId: string; subject: string; tombstoned: boolean }>;
    }>;
};

const SUBJECTS = ['owner-1', 'owner-2', 'admin', 'member', 'outsider'] as const;
const SPACE_IDS = ['s1', 's2', 's3'] as const;
/** What each world is asked: two projects it may hold and one it never does, three Spaces and one never written, a subject never written. */
const ASKED = { projects: ['prj-x', 'prj-y', 'prj-z'], spaces: [...SPACE_IDS, 'nowhere'], subjects: [...SUBJECTS, 'nobody'] } as const;

/** Writes a world's rows through `tx`: every subject an account. */
async function write(tx: Executor, world: World): Promise<void> {
    for (const subject of SUBJECTS) await tx.execute(sql`INSERT INTO core.users (subject) VALUES (${subject})`);
    for (const p of world.projects) {
        await tx.execute(sql`INSERT INTO core.projects (project_id, incarnation_id, owner_id, project_name, status, state, deleted_at)
            VALUES (${p.projectId}, ${p.incarnationId}::uuid, ${p.owner}, 'A project', ${p.status}, ${p.state}, ${p.tombstoned ? sql`now()` : null})`);
        for (const g of p.grants) {
            await tx.execute(sql`INSERT INTO core.project_admins (project_id, subject, granted_by, granted_at, revoked_at, revoked_by)
                VALUES (${p.projectId}, ${g.subject}, ${p.owner}, now() - interval '1 day', ${g.revoked ? sql`now()` : null}, ${g.revoked ? p.owner : null})`);
        }
        for (const sp of p.spaces) {
            await tx.execute(sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name, state, current_epoch, deleted_at)
                VALUES (${p.projectId}, ${sp.spaceId}, 'A Space', ${sp.state}, ${sp.epoch}, ${sp.tombstoned ? sql`now()` : null})`);
        }
        for (const m of p.memberships) {
            await tx.execute(sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by, deleted_at, deleted_by)
                VALUES (${p.projectId}, ${m.spaceId}, ${m.subject}, ${p.owner}, ${m.tombstoned ? sql`now()` : null}, ${m.tombstoned ? p.owner : null})`);
        }
    }
}

/** A deterministic generator: the same worlds every run, so a failure names a world that can be run again. */
function generator(seed: number) {
    let x = seed >>> 0;
    const next = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x; };
    return {
        int: (n: number) => next() % n,
        pick<T>(items: readonly T[]): T { return items[next() % items.length]; },
        coin: (p = 0.5) => (next() % 1000) / 1000 < p,
    };
}

function world(seed: number): World {
    const g = generator(seed);
    return {
        projects: ['prj-x', 'prj-y'].map((projectId, n) => {
            const spaces = SPACE_IDS.filter(() => g.coin(0.8)).map((spaceId) => ({
                spaceId, state: g.pick(['active', 'active', 'rekeying'] as const), epoch: g.coin(0.3) ? 0 : g.int(256), tombstoned: g.coin(0.15),
            }));
            const memberships: World['projects'][number]['memberships'] = [];
            for (const subject of SUBJECTS) {
                for (const sp of spaces) {
                    // None, or one, tombstoned or not.
                    if (g.coin(0.6)) memberships.push({ spaceId: sp.spaceId, subject, tombstoned: g.coin(0.35) });
                }
            }
            return {
                projectId, owner: g.pick(SUBJECTS), status: g.pick(['active', 'active', 'inactive', 'suspended', 'read_only'] as const),
                state: g.pick(['active', 'active', 'frozen'] as const), tombstoned: g.coin(0.15),
                incarnationId: `00000000-0000-4000-8000-${(seed * 2 + n).toString(16).padStart(12, '0')}`,
                grants: SUBJECTS.filter(() => g.coin(0.35)).map((subject) => ({ subject, revoked: g.coin(0.4) })),
                spaces, memberships,
            };
        }),
    };
}

/** What a case of a world exercises, read off the world, so a run can say each kind was compared. */
function kindsOf(w: World, projectId: string, spaceId: string, subject: string): string[] {
    const p = w.projects.find((x) => x.projectId === projectId);
    if (p === undefined) return ['a project that is not there'];
    if (p.tombstoned) return ['a tombstoned project'];
    const kinds = [`status ${p.status}`, `state ${p.state}`];
    if (p.owner === subject) kinds.push('the owner');
    const grant = p.grants.find((g) => g.subject === subject);
    if (grant) kinds.push(grant.revoked ? 'a revoked grant' : 'an administrator');
    const sp = p.spaces.find((x) => x.spaceId === spaceId);
    if (sp === undefined) kinds.push('a Space that is not there');
    else if (sp.tombstoned) kinds.push('a tombstoned Space');
    else kinds.push(`a Space ${sp.state}`, ...(sp.epoch > 0 ? ['an epoch past 0'] : []));
    const membership = p.memberships.find((m) => m.spaceId === spaceId && m.subject === subject);
    if (membership) kinds.push(membership.tombstoned ? 'a membership tombstoned' : 'a member');
    return kinds;
}

const KINDS = [
    'a project that is not there', 'a tombstoned project', 'status active', 'status inactive', 'status suspended', 'status read_only', 'state active', 'state frozen',
    'the owner', 'an administrator', 'a revoked grant', 'a Space that is not there', 'a tombstoned Space', 'a Space active', 'a Space rekeying',
    'an epoch past 0', 'a member', 'a membership tombstoned',
];

test('generated worlds: the one statement reads the four statements\' facts, plainly and under FOR SHARE, for every subject in every Space', async () => {
    const WORLDS = 40;
    const kinds = new Map<string, number>();
    let compared = 0;
    for (let seed = 1; seed <= WORLDS; seed++) {
        const w = world(seed);
        const failures = await inRolledBack(async (tx) => {
            await write(tx, w);
            const wrong: string[] = [];
            for (const projectId of ASKED.projects) {
                for (const clusterId of ASKED.spaces) {
                    for (const subject of ASKED.subjects) {
                        const scope = { projectId, clusterId };
                        const got = { plain: await readSpaceWriteFacts(tx, scope, subject, false), locked: await readSpaceWriteFacts(tx, scope, subject, true) };
                        const want = { plain: await fourStatements(tx, scope, subject, false), locked: await fourStatements(tx, scope, subject, true) };
                        try {
                            assert.deepEqual(got, want);
                        } catch {
                            wrong.push(`${projectId}, ${clusterId}, ${subject}: ${JSON.stringify(got)} where the four statements read ${JSON.stringify(want)}`);
                        }
                        for (const kind of kindsOf(w, projectId, clusterId, subject)) kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
                        compared++;
                    }
                }
            }
            return wrong;
        });
        assert.deepEqual(failures, [], `world ${seed}`);
    }
    assert.equal(compared, WORLDS * ASKED.projects.length * ASKED.spaces.length * ASKED.subjects.length);
    // Each kind of fact the comparison stands for was compared, in some case of some world.
    assert.deepEqual(KINDS.filter((kind) => !(kinds.get(kind)! > 0)), [], JSON.stringify(Object.fromEntries(kinds)));
});

// ------------------------------------------------------------------------------------------------- a world of one subject

let worlds = 0;

/**
 * A project of its own, committed: its owner, and a subject who administers it and is a member of its Space. Every test that waits
 * takes one, so none finds another's rows.
 */
async function subjectWorld() {
    const n = ++worlds;
    const w = { projectId: `prj-one-${n}`, spaceId: 'space', owner: `owner-one-${n}`, subject: `subject-one-${n}` };
    await s.sql`INSERT INTO core.users (subject) VALUES (${w.owner}), (${w.subject})`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name)
                VALUES (${w.projectId}, ${w.owner}, 'A project')`;
    await s.sql`INSERT INTO core.project_admins (project_id, subject, granted_by) VALUES (${w.projectId}, ${w.subject}, ${w.owner})`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${w.projectId}, ${w.spaceId}, 'A Space')`;
    await s.sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by) VALUES (${w.projectId}, ${w.spaceId}, ${w.subject}, ${w.owner})`;
    return { ...w, scope: { projectId: w.projectId, clusterId: w.spaceId } };
}

type SubjectWorld = Awaited<ReturnType<typeof subjectWorld>>;

/** What every read of a subject world finds before a writer changes it. */
const ADMINISTRATOR_AND_MEMBER: SpaceWriteFacts = {
    project: { status: 'active', state: 'active', subjectIsOwner: false, subjectIsAdministrator: true },
    cluster: { state: 'active', currentEpoch: 0 },
    subjectIsClusterMember: true,
};

// ------------------------------------------------------------------------------------------------- one statement

test('each read is one statement on the server\'s log; the four statements are four', async () => {
    const w = await subjectWorld();
    const log = await statementLog(urlOf(s.name));
    const product = connectDatabase(log.url, { max: 1 });
    try {
        await product.db.execute(sql`SELECT 1`);
        const statementsOf = async (read: () => Promise<unknown>) => {
            log.clear();
            await read();
            return log.statements();
        };
        const got = {
            plain: await statementsOf(() => readSpaceWriteFacts(product.db, w.scope, w.subject, false)),
            locked: await statementsOf(() => product.db.transaction((tx) => readSpaceWriteFacts(tx, w.scope, w.subject, true))),
            // The control, through the same client and log: the four statements.
            fourPlain: await statementsOf(() => fourStatements(product.db, w.scope, w.subject, false)),
            fourLocked: await statementsOf(() => product.db.transaction((tx) => fourStatements(tx, w.scope, w.subject, true))),
        };
        assert.deepEqual(Object.fromEntries(Object.entries(got).map(([read, statements]) => [read, statements.length])),
            { plain: 1, locked: 3, fourPlain: 4, fourLocked: 6 });
        assert.deepEqual([got.locked[0], got.locked[2]], ['begin isolation level read committed', 'commit']);
        // Five locks in the locked text, the project's subquery and each sub-SELECT; none in the plain one.
        assert.deepEqual([got.plain[0].split(' for share').length - 1, got.locked[1].split(' for share').length - 1], [0, 5]);
    } finally {
        await product.close();
        await log.close();
    }
});

test('each read is two round trips through the product\'s client, where the four statements are eight', async () => {
    const w = await subjectWorld();
    const relay = await heldRelay(urlOf(s.name));
    const product = connectDatabase(relay.url, { max: 1 });
    try {
        await product.db.execute(sql`SELECT 1`);
        const trips = async (read: () => Promise<unknown>) => {
            const before = relay.counts().roundTrips;
            await read();
            return relay.counts().roundTrips - before;
        };
        assert.deepEqual({
            plain: await trips(() => readSpaceWriteFacts(product.db, w.scope, w.subject, false)),
            locked: await product.db.transaction((tx) => trips(() => readSpaceWriteFacts(tx, w.scope, w.subject, true))),
            fourPlain: await trips(() => fourStatements(product.db, w.scope, w.subject, false)),
            fourLocked: await product.db.transaction((tx) => trips(() => fourStatements(tx, w.scope, w.subject, true))),
        }, { plain: 2, locked: 2, fourPlain: 8, fourLocked: 8 });
    } finally {
        await product.close();
        await relay.close();
    }
});

// ------------------------------------------------------------------------------------------------- the order of the locks

type Row = 'project' | 'grant' | 'Space' | 'membership';
const ORDER: readonly Row[] = ['project', 'grant', 'Space', 'membership'];

/** The statement that names a row of the subject world, as a writer outside the read names it. */
function rowOf(row: Row, w: SubjectWorld): { text: string; params: string[] } {
    if (row === 'project') return { text: 'SELECT 1 FROM core.projects WHERE project_id = $1', params: [w.projectId] };
    if (row === 'grant') return { text: 'SELECT 1 FROM core.project_admins WHERE project_id = $1 AND subject = $2', params: [w.projectId, w.subject] };
    if (row === 'Space') return { text: 'SELECT 1 FROM core.clusters WHERE project_id = $1 AND cluster_id = $2', params: [w.projectId, w.spaceId] };
    return { text: 'SELECT 1 FROM core.cluster_members WHERE project_id = $1 AND cluster_id = $2 AND subject = $3', params: [w.projectId, w.spaceId, w.subject] };
}

/** Whether another transaction holds a lock on the row: FOR UPDATE NOWAIT refused with 55P03, in a transaction always rolled back. */
async function lockedElsewhere(row: { text: string; params: string[] }): Promise<boolean> {
    try {
        await s.sql.begin(async (q) => {
            await q.unsafe(`${row.text} FOR UPDATE NOWAIT`, row.params);
            throw new RolledBack(null);
        });
    } catch (error) {
        if (error instanceof RolledBack) return false;
        if (codeOf(error) === '55P03') return true;
        throw error;
    }
    throw new Error('the probe was not rolled back');
}

/** Holds the row FOR UPDATE in a transaction of this suite's, until `release` is called or the test ends. */
async function holding(t: TestContext, row: { text: string; params: string[] }): Promise<{ release: () => void; done: Promise<unknown> }> {
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    t.signal.addEventListener('abort', () => release(), { once: true });
    let taken!: () => void;
    const held = new Promise<void>((resolve) => { taken = resolve; });
    const done = s.sql.begin(async (q) => {
        await q.unsafe(`${row.text} FOR UPDATE`, row.params);
        taken();
        await released;
    });
    t.after(async () => {
        release();
        await done.catch(() => {});
    });
    await bounded(t, Promise.race([held, done.then(() => { throw new Error('the holder ended before it held the row'); })]), 'the holder');
    return { release, done };
}

/**
 * A stage's commit's transaction, its locked read as the stages' writer makes it (documentStages.ts, gate), stopped once the read has
 * its facts: `read` resolves then, and the transaction holds its locks until `finish` is called or the test ends.
 */
function lockedReadHeld(t: TestContext, w: SubjectWorld) {
    let readDone!: () => void;
    const read = new Promise<void>((resolve) => { readDone = resolve; });
    let finish!: () => void;
    const finished = new Promise<void>((resolve) => { finish = resolve; });
    const facts = s.db.transaction(async (tx) => {
        const found = await readSpaceWriteFacts(tx, w.scope, w.subject, true);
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

test('the locked read takes its locks in the order project, grant, Space, membership: stopped on each row a writer holds, it holds every row before it and none after', WAITS, async (t) => {
    const seen: Record<string, Partial<Record<Row, boolean>>> = {};
    for (const stop of ORDER) {
        const w = await subjectWorld();
        const holder = await holding(t, rowOf(stop, w));
        const reader = lockedReadHeld(t, w);
        try {
            await waitingOnLocks(t, 1, Promise.race([reader.read, reader.facts]), `the locked read, on the ${stop}`);
            const held: Partial<Record<Row, boolean>> = {};
            for (const row of ORDER.filter((r) => r !== stop)) held[row] = await lockedElsewhere(rowOf(row, w));
            seen[`waiting on the ${stop}`] = held;
        } finally {
            holder.release();
            await holder.done;
        }
        await bounded(t, reader.read, 'the locked read');
        // The control, in the same run: the read done, every row is held, the one the writer held among them.
        const all: Partial<Record<Row, boolean>> = {};
        for (const row of ORDER) all[row] = await lockedElsewhere(rowOf(row, w));
        seen[`read, after the ${stop}`] = all;
        reader.finish();
        assert.deepEqual(await bounded(t, reader.facts, 'the commit'), ADMINISTRATOR_AND_MEMBER);
    }
    const every = { project: true, grant: true, Space: true, membership: true };
    assert.deepEqual(seen, {
        'waiting on the project': { grant: false, Space: false, membership: false },
        'read, after the project': every,
        'waiting on the grant': { project: true, Space: false, membership: false },
        'read, after the grant': every,
        'waiting on the Space': { project: true, grant: true, membership: false },
        'read, after the Space': every,
        'waiting on the membership': { project: true, grant: true, Space: true },
        'read, after the membership': every,
    });
});

test('a writer that takes the Space and then the membership, the order of the locks, meets no deadlock with the locked read; a read that took the membership first met one', WAITS, async (t) => {
    // The read's connection looks for a deadlock past the test's time, the writer's after 10 ms: a deadlock, when there
    // is one, is the writer's to meet.
    const patient = postgres(urlOf(s.name), { max: 1, onnotice: () => {}, connection: { ...startupParameters(), deadlock_timeout: '60s' } });
    t.after(() => patient.end({ timeout: 5 }));
    const reads = drizzle(patient);
    async function race(read: (tx: Executor, w: SubjectWorld) => Promise<SpaceWriteFacts>) {
        const w = await subjectWorld();
        let spaceHeld!: () => void;
        const held = new Promise<void>((resolve) => { spaceHeld = resolve; });
        let goOn!: () => void;
        const go = new Promise<void>((resolve) => { goOn = resolve; });
        t.after(() => goOn());
        // An access removal, as the order asks it to lock: the Space's rekey started and its epoch moved, then the subject's
        // membership tombstoned. The epoch is the second sub-SELECT's column: it is read from the row the first one locked.
        const writer = s.sql.begin(async (q) => {
            await q`SET LOCAL deadlock_timeout = '10ms'`;
            await q`UPDATE core.clusters SET state = 'rekeying', current_epoch = current_epoch + 1
                    WHERE project_id = ${w.projectId} AND cluster_id = ${w.spaceId}`;
            spaceHeld();
            await go;
            await q`UPDATE core.cluster_members SET deleted_at = now(), deleted_by = ${w.owner}
                    WHERE project_id = ${w.projectId} AND cluster_id = ${w.spaceId} AND subject = ${w.subject}`;
        });
        writer.catch(() => {});
        await bounded(t, Promise.race([held, writer]), 'the writer');
        const reading = reads.transaction((tx) => read(tx, w));
        reading.catch(() => {});
        await waitingOnLocks(t, 1, reading, 'the read, on the Space');
        goOn();
        const [wrote, facts] = await bounded(t, Promise.allSettled([writer, reading]), 'the writer and the read');
        return {
            writer: wrote.status === 'fulfilled' ? 'committed' : codeOf(wrote.reason),
            facts: facts.status === 'fulfilled' ? facts.value : codeOf(facts.reason),
        };
    }
    const oneStatement = await race((tx, w) => readSpaceWriteFacts(tx, w.scope, w.subject, true));
    const otherOrder = await race((tx, w) => fourStatements(tx, w.scope, w.subject, true, 'membership first'));
    assert.deepEqual(oneStatement, {
        writer: 'committed',
        facts: { ...ADMINISTRATOR_AND_MEMBER, cluster: { state: 'rekeying', currentEpoch: 1 }, subjectIsClusterMember: false },
    }, 'the read waited for the writer, and read what it committed');
    // The control, in the same run: the membership read before the Space, held while the read waits on the Space.
    assert.deepEqual(otherOrder, { writer: '40P01', facts: ADMINISTRATOR_AND_MEMBER });
});

// ------------------------------------------------------------------------------------------------- the membership's row

test('the locked read locks the subject\'s membership and no other\'s: another member is removed at once, and a removal of the subject waits for the write', WAITS, async (t) => {
    const w = await subjectWorld();
    const other = `other-${w.subject}`;
    await s.sql`INSERT INTO core.users (subject) VALUES (${other})`;
    await s.sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by) VALUES (${w.projectId}, ${w.spaceId}, ${other}, ${w.owner})`;
    const removed = (subject: string) => s.sql<{ subject: string }[]>`UPDATE core.cluster_members SET deleted_at = now(), deleted_by = ${w.owner}
        WHERE project_id = ${w.projectId} AND cluster_id = ${w.spaceId} AND subject = ${subject} AND deleted_at IS NULL RETURNING subject`.execute();
    const reader = lockedReadHeld(t, w);
    await bounded(t, reader.read, 'the locked read');
    assert.deepEqual((await removed(other)).map((r) => r.subject), [other], 'another member\'s row is no one\'s wait');
    const removal = removed(w.subject);
    removal.catch(() => {});
    try {
        await waitingOnLocks(t, 1, removal, 'the removal');
    } finally {
        reader.finish();
    }
    assert.deepEqual(await bounded(t, reader.facts, 'the commit'), ADMINISTRATOR_AND_MEMBER);
    assert.deepEqual((await bounded(t, removal, 'the removal')).map((r) => r.subject), [w.subject]);
});

// ------------------------------------------------------------------------------------------------- text no row can hold

/** Characters no text column holds as they are, built here rather than typed: a NUL and the two halves of a surrogate pair. */
const NUL = String.fromCharCode(0);
const HIGH = String.fromCharCode(0xd800);
const LOW = String.fromCharCode(0xdc00);
const REPLACEMENT = String.fromCharCode(0xfffd);

test('text no row can hold names no row and is never sent: a project, a Space or a subject so named reads as none, plainly and locked', async () => {
    const w = await subjectWorld();
    // The driver writes an unpaired surrogate as U+FFFD: a subject stored with one must not be found for another.
    const twin = `${w.subject}${REPLACEMENT}`;
    await s.sql`INSERT INTO core.users (subject) VALUES (${twin})`;
    await s.sql`INSERT INTO core.project_admins (project_id, subject, granted_by) VALUES (${w.projectId}, ${twin}, ${w.owner})`;
    await s.sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by) VALUES (${w.projectId}, ${w.spaceId}, ${twin}, ${w.owner})`;
    const sent: Array<{ text: string; params: unknown[] }> = [];
    const client = postgres(urlOf(s.name), { max: 1, onnotice: () => {}, debug: (_connection, text, params) => { sent.push({ text, params: [...params] }); } });
    try {
        const db = drizzle(client);
        await db.execute(sql`SELECT 1`);
        const reads: Array<{ case: string; facts: unknown; statements: number }> = [];
        const counted = async (label: string, read: () => Promise<unknown>) => {
            sent.length = 0;
            const facts = await read();
            reads.push({ case: label, facts, statements: sent.filter((x) => /core/.test(x.text)).length });
            for (const value of sent.flatMap((x) => x.params).flat()) {
                assert.ok(typeof value !== 'string' || !holdsUnstorableCharacter(value), `${label}: sent ${JSON.stringify(value)}`);
            }
        };
        const both = async (label: string, scope: SpaceScope, subject: string) => {
            await counted(`${label}, plainly`, () => readSpaceWriteFacts(db, scope, subject, false));
            await counted(`${label}, locked`, () => db.transaction((tx) => readSpaceWriteFacts(tx, scope, subject, true)));
        };
        for (const projectId of [`${w.projectId}${NUL}`, `${w.projectId}${HIGH}`]) await both(`the project ${JSON.stringify(projectId)}`, { ...w.scope, projectId }, w.subject);
        for (const clusterId of [`${w.spaceId}${NUL}`, `${LOW}${w.spaceId}`]) await both(`the Space ${JSON.stringify(clusterId)}`, { ...w.scope, clusterId }, w.subject);
        for (const subject of [`${w.subject}${HIGH}`, `${w.subject}${LOW}`, `${w.subject}${NUL}`]) await both(`the subject ${JSON.stringify(subject)}`, w.scope, subject);
        const noProject = { project: null, cluster: null, subjectIsClusterMember: false };
        const noSpace = { ...ADMINISTRATOR_AND_MEMBER, cluster: null, subjectIsClusterMember: false };
        const noSubject = { ...ADMINISTRATOR_AND_MEMBER, project: { ...ADMINISTRATOR_AND_MEMBER.project!, subjectIsAdministrator: false }, subjectIsClusterMember: false };
        assert.deepEqual(reads.map((r) => [r.case, r.facts, r.statements]), [
            [`the project ${JSON.stringify(`${w.projectId}${NUL}`)}, plainly`, noProject, 0],
            [`the project ${JSON.stringify(`${w.projectId}${NUL}`)}, locked`, noProject, 0],
            [`the project ${JSON.stringify(`${w.projectId}${HIGH}`)}, plainly`, noProject, 0],
            [`the project ${JSON.stringify(`${w.projectId}${HIGH}`)}, locked`, noProject, 0],
            [`the Space ${JSON.stringify(`${w.spaceId}${NUL}`)}, plainly`, noSpace, 1],
            [`the Space ${JSON.stringify(`${w.spaceId}${NUL}`)}, locked`, noSpace, 1],
            [`the Space ${JSON.stringify(`${LOW}${w.spaceId}`)}, plainly`, noSpace, 1],
            [`the Space ${JSON.stringify(`${LOW}${w.spaceId}`)}, locked`, noSpace, 1],
            [`the subject ${JSON.stringify(`${w.subject}${HIGH}`)}, plainly`, noSubject, 1],
            [`the subject ${JSON.stringify(`${w.subject}${HIGH}`)}, locked`, noSubject, 1],
            [`the subject ${JSON.stringify(`${w.subject}${LOW}`)}, plainly`, noSubject, 1],
            [`the subject ${JSON.stringify(`${w.subject}${LOW}`)}, locked`, noSubject, 1],
            [`the subject ${JSON.stringify(`${w.subject}${NUL}`)}, plainly`, noSubject, 1],
            [`the subject ${JSON.stringify(`${w.subject}${NUL}`)}, locked`, noSubject, 1],
        ]);
        // The control, in the same run: the subject stored with U+FFFD is found when it is asked for as stored.
        assert.deepEqual(await readSpaceWriteFacts(db, w.scope, twin, false), { ...ADMINISTRATOR_AND_MEMBER });
    } finally {
        await client.end({ timeout: 5 });
    }
});

// ------------------------------------------------------------------------------------------------- a failure

test('a failed read, plain or locked, is a SpaceWriteFactsFailure with its code, and its message names no subject, Space or project', async () => {
    const secret = 'subject-who-must-not-be-logged';
    const scope = { projectId: 'prj-secret', clusterId: 'space-secret' };
    const bare = await createScratchDatabase({ install: false });
    const refused = postgres('postgresql://postgres@127.0.0.1:9/nowhere', { max: 1, connect_timeout: 5, onnotice: () => {} });
    const failsWith = (read: Promise<unknown>, code: string) => assert.rejects(read, (error: unknown) => {
        assert.ok(error instanceof SpaceWriteFactsFailure, String(error));
        assert.equal(error.code, code);
        for (const said of [secret, scope.projectId, scope.clusterId]) assert.ok(!error.message.includes(said), error.message);
        assert.equal((error as { cause?: unknown }).cause, undefined);
        return true;
    });
    try {
        for (const [db, code] of [[bare.db, '42P01'], [drizzle(refused), 'ECONNREFUSED']] as const) {
            await failsWith(readSpaceWriteFacts(db, scope, secret, false), code);
        }
        // Locked, in a transaction of a database that holds no schema.
        await failsWith(bare.db.transaction((tx) => readSpaceWriteFacts(tx, scope, secret, true)), '42P01');
    } finally {
        await refused.end({ timeout: 5 });
        await bare.drop();
    }
});

// ------------------------------------------------------------------------------------------------- the plan

/** Postgres 17's defaults for what a plan here is costed on, set in the transaction that plans it. */
const DEFAULT_COSTS = [
    'SET LOCAL seq_page_cost = 1', 'SET LOCAL random_page_cost = 4', 'SET LOCAL cpu_tuple_cost = 0.01',
    'SET LOCAL cpu_index_tuple_cost = 0.005', 'SET LOCAL cpu_operator_cost = 0.0025', "SET LOCAL effective_cache_size = '4GB'",
    "SET LOCAL work_mem = '4MB'", 'SET LOCAL hash_mem_multiplier = 2',
];

type PlanNode = { 'Node Type': string; 'Relation Name'?: string; 'Index Name'?: string; 'Actual Loops': number; Plans?: PlanNode[] };

test('each sub-SELECT is a probe of an index run once, plainly and under FOR SHARE, and where no project is there nothing past it is read', async () => {
    // The band the suite of a read's plan under a session holds (spaceReadFactsSessionPlan.test.ts): 3,000 memberships in 30 Spaces,
    // 6,000 grants in other projects.
    const SPACES = 30;
    const MEMBERS = 100;
    const GRANTED_PROJECTS = 1_200;
    const band = await createScratchDatabase();
    try {
        await band.sql`INSERT INTO core.users (subject) SELECT 'member-' || n FROM generate_series(0, ${MEMBERS - 1}) AS n`;
        await band.sql`INSERT INTO core.users (subject) VALUES ('owner')`;
        await band.sql`INSERT INTO core.projects (project_id, owner_id, project_name)
                       SELECT p, 'owner', 'A project'
                       FROM (SELECT 'prj-large' AS p UNION ALL SELECT 'prj-small-' || n FROM generate_series(1, ${GRANTED_PROJECTS}) AS n) AS listed`;
        await band.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) SELECT 'prj-large', 'space-' || n, 'A Space' FROM generate_series(1, ${SPACES}) AS n`;
        await band.sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by)
                       SELECT 'prj-large', 'space-' || sp, 'member-' || m, 'owner'
                       FROM generate_series(1, ${SPACES}) AS sp, generate_series(0, ${MEMBERS - 1}) AS m`;
        await band.sql`INSERT INTO core.project_admins (project_id, subject, granted_by)
                       SELECT 'prj-small-' || p, 'member-' || m, 'owner' FROM generate_series(1, ${GRANTED_PROJECTS}) AS p, generate_series(0, 4) AS m`;
        for (const table of ['cluster_members', 'project_admins', 'projects', 'clusters']) await band.sql.unsafe(`VACUUM (ANALYZE) core.${table}`);

        const scope = { projectId: 'prj-large', clusterId: 'space-7' };
        /** The text and the parameters a read sends, as the driver sends them. */
        const statementOf = async (read: (db: Executor) => Promise<unknown>) => {
            const sent: Array<{ text: string; params: unknown[] }> = [];
            const client = postgres(urlOf(band.name), { max: 1, onnotice: () => {}, debug: (_connection, text, params) => { sent.push({ text, params: [...params] }); } });
            try {
                await read(drizzle(client));
            } finally {
                await client.end({ timeout: 5 });
            }
            const reads = sent.filter((x) => /cluster_members/.test(x.text));
            assert.equal(reads.length, 1, 'one statement');
            return reads[0];
        };
        /** Every scan of the statement's tables in its plan, run, under DEFAULT_COSTS, as `table node index loops`. */
        const scans = async (statement: { text: string; params: unknown[] }) => {
            const out: string[] = [];
            await band.sql.begin(async (tx) => {
                for (const set of DEFAULT_COSTS) await tx.unsafe(set);
                const [{ 'QUERY PLAN': [root] }] = await tx.unsafe(`EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF, FORMAT JSON) ${statement.text}`, statement.params as never[]);
                const walk = (node: PlanNode) => {
                    if (node['Relation Name'] !== undefined) out.push(`${node['Relation Name']} ${node['Node Type']} ${node['Index Name'] ?? '-'} ${node['Actual Loops']}`);
                    for (const child of node.Plans ?? []) walk(child);
                };
                walk(root.Plan as PlanNode);
            });
            return out.sort();
        };
        /** Each table's reads, as `table loops`: once each, whichever way the planner reads a table of a page or two. */
        const loops = (read: string[]) => read.map((line) => `${line.split(' ')[0]} ${line.split(' ').at(-1)}`);
        /**
         * The band's three large tables each a probe of an index, once: the project by its key, the membership by either index
         * on its key, the grant by whichever of its indexes the planner's estimates choose -- the key, or the subject's for a
         * subject the statistics hold no grant of --, one probe either way.
         */
        const probed = (read: string[]) => {
            const large = read.filter((line) => /^(cluster_members|project_admins|projects) /.test(line));
            assert.equal(large.length, 3, read.join('; '));
            assert.match(large[0], /^cluster_members Index (Only )?Scan cluster_members_(pk|subject_idx) 1$/, read.join('; '));
            assert.match(large[1], /^project_admins Index (Only )?Scan project_admins_\w+ 1$/, read.join('; '));
            assert.equal(large[2], 'projects Index Scan projects_pk 1', read.join('; '));
        };
        // Plainly and under FOR SHARE, the subject's facts: a probe of each index, once.
        for (const lock of [false, true]) {
            const plain = await scans(await statementOf((db) => readSpaceWriteFacts(db, scope, 'member-7', lock)));
            probed(plain);
            assert.deepEqual(loops(plain), ['cluster_members 1', 'clusters 1', 'clusters 1', 'project_admins 1', 'projects 1'], plain.join('; '));
            // A project that is not there: its read, and nothing past it.
            const none = await scans(await statementOf((db) => readSpaceWriteFacts(db, { ...scope, projectId: 'prj-none' }, 'member-7', lock)));
            assert.deepEqual(loops(none), ['cluster_members 0', 'clusters 0', 'clusters 0', 'project_admins 0', 'projects 1'], none.join('; '));
        }
    } finally {
        await band.drop();
    }
});
