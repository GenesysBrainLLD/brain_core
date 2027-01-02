// The tables a Space's making and the upkeep share (spaceReservation.ts), on a database made from the delivered DDL: those that the commit of a making
// locks, read off the server; the order in which whoever wants them is let in, every making that has come before what the upkeep would begin next; a rebuild
// that no making which waits for its table breaks; and a vacuum that gives way to one, by the runner's looks (worker/upkeepRunner.ts), sooner at first and
// later at each attempt, or whose worker is gone. What a making comes to is in spaceLexicons.test.ts. Needs a server.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { sql } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { connectDatabase, type Database, type DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { connectMaintenance } from '../process/settings.ts';
import { REQUEST_DEADLINE_MS } from '../http/server.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { PARTITIONS_REFER_TO } from '../schema/declared.ts';
import { createUpkeepRunner, UPKEEP_PATIENCE_MS, UPKEEP_STATEMENTS } from '../worker/upkeepRunner.ts';
import { makeSpace } from './creations.ts';
import { rebuildIndex } from './indexRebuild.ts';
import { failureCode, postgresError } from './postgresError.ts';
import { UPKEEP_VACUUM } from './spaceLexicons.ts';
import { afterSpaces, heldAsUpkeep, heldForSpace, othersGone, SPACES_FIRST_MS, vacuumWaitedFor } from './spaceReservation.ts';
import { eraseDocument } from './storeErasure.ts';
import { sessionProof } from './testing/classesWorld.ts';
import { answersHeldWithin, held, soon } from './testing/held.ts';
import { createScratchDatabase, maintenanceUrl, twinOf, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { claimed, CLUSTER_WAITS, clusterPast, embedder, firstPorts, lockWaits, pinWaits, receive, stageJob, stageWorld, WAITS, type StageWorld } from './testing/stageWorld.ts';
import { tableWaitersSnapshots } from './testing/waits.ts';
import { boundMaintenance, runUpkeep } from './upkeep.ts';
import { within } from '../../../../tools/tests/testing/within.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const hex = (bytes: number): string => randomBytes(bytes).toString('hex');

/** The address of the lessons' database. */
function address(): string {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    return url.toString();
}

/** A Space `w`'s owner makes on `db`, its request with `ms` left: what its making came to. */
async function making(w: StageWorld, db: Database = s.db, ms = 20_000): Promise<Promise<string>[]> {
    const proof = await sessionProof(s, w.owner, 'admin', Date.now());
    return [makeSpace(db, {
        proof, projectId: w.projectId, spaceId: `space_${hex(12)}`, name: 'TEST Second', description: null, operation: { keyDigest: hex(32), fingerprint: hex(32) },
        epochKey: { keyId: 'A'.repeat(43), ciphertext: new Uint8Array(60) },
    }, w.owner, timeOf(ms)).then((written) => written.kind, (error: unknown) => failureCode(error) ?? String(error))];
}

/** A request's time, `ms` of it left now, and as much less at each look as has passed. */
function timeOf(ms: number): () => number {
    const over = performance.now() + ms;
    return () => over - performance.now();
}

/** Core's table `table` held as the upkeep holds the one it is at, until the lesson lets it go. */
const upkeepAt = (t: TestContext, table: string) => held(t, s.sql, (q) => q`LOCK TABLE ${q('core')}.${q(table)} IN SHARE UPDATE EXCLUSIVE MODE`);

// @lesson -- red with a table that a Space's commit locks left out of those its making holds first (schema/declared.ts, PARTITIONS_REFER_TO), as the one a key added to a partition would
// name: the commit met the upkeep there, and every writer of it waited behind.
test('the tables a Space\'s making holds first are those that its commit locks against their writers', WAITS, async () => {
    const w = await stageWorld(s);
    const locked = await s.sql.begin(async (q) => {
        await q`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${w.projectId}, 'space-locking', 'TEST Locking')`;
        await q`SET CONSTRAINTS ALL IMMEDIATE`;
        const rows = await q<Array<{ name: string }>>`SELECT DISTINCT c.relname AS name FROM pg_catalog.pg_locks l JOIN pg_catalog.pg_class c ON c.oid = l.relation
            WHERE l.pid = pg_catalog.pg_backend_pid() AND l.granted AND l.mode IN ('ShareLock', 'ShareRowExclusiveLock', 'ExclusiveLock', 'AccessExclusiveLock')
                AND c.relnamespace = 'core'::pg_catalog.regnamespace AND c.relkind = 'r' AND NOT c.relispartition ORDER BY 1`;
        return rows.map(({ name }) => name);
    });
    assert.deepEqual(locked, [...PARTITIONS_REFER_TO]);
    assert.ok(locked.length > 1, 'the control: more than one');
});

// @lesson -- red with a Space's commit left to lock its tables by itself (creations.ts, writeSpace), which takes the partitioned ones first, and with the two locked in another order
// (spaceReservation.ts, lockedForPartitions): a making that waited for a stage held what the stage was to ask for next, a deadlock, and every search and every other write waited behind them.
test('a making that waits for a document\'s stage holds nothing that the stage has yet to ask for, be it the first or the last', WAITS, async (t) => {
    const w = await stageWorld(s);
    for (const [at, ...next] of [['passages', 'passage_lexicon'], ['memories', 'record_vectors', 'passages', 'passage_lexicon']]) {
        const stage = await s.sql.reserve();
        try {
            const takes = (table: string, orNot = '') => stage.unsafe(`LOCK TABLE ONLY core.${table} IN ROW EXCLUSIVE MODE ${orNot}`).then(() => 'let in', (error: unknown) => failureCode(error));
            await stage`BEGIN`;
            await takes(at!);
            const [made] = await making(w);
            await lockWaits(t, s, 1, `the making, on the stage at ${at}`, made!);
            for (const table of next) assert.equal(await takes(table, 'NOWAIT'), 'let in', `${table}, after ${at}`);
            await stage`COMMIT`;
            assert.equal(await made, 'created');
        } finally {
            await stage`ROLLBACK`;
            stage.release();
        }
    }
});

// @lesson -- red with passages deleted before the records that rest on them, which then go by their key (documentStages.ts, replaceVersion; storeErasure.ts, documentsDeleted): a making held the
// records, and waited for the passages that the other had taken, and each waited for the other.
test('a document sent again, and one deleted, take their records before their passages, as a making asks for them', WAITS, async (t) => {
    const w = await stageWorld(s);
    const sourceDoc = `pdf_${hex(8)}`;
    const sent = async (content: string) => receive(s, w, { content, page: { sourceDoc, number: 1 } });
    const first = async (written: Awaited<ReturnType<typeof sent>>) => runStageOne(firstPorts(w, s.db, embedder()), (await claimed(s, [stageJob(written, 1)]))[0]!);
    const one = await sent('TEST The lease ends in March.');
    assert.equal((await first(one)).kind, 'committed');
    await claimed(s, [stageJob(one, 2)]);
    const two = await sent('TEST The lease ends in April.');
    assert.equal(two.documentId, one.documentId);
    const asks: ReadonlyArray<readonly [string, () => Promise<unknown>]> = [['sent again', () => first(two)],
        ['deleted', () => eraseDocument(s.db, { projectId: w.projectId, documentId: one.documentId })]];
    for (const [what, run] of asks) {
        const making = await s.sql.reserve();
        try {
            await making`BEGIN`;
            await making`LOCK TABLE ONLY core.memories IN SHARE ROW EXCLUSIVE MODE`;
            const came = run();
            await lockWaits(t, s, 1, `the document ${what}, on the making`, came);
            const next = making`LOCK TABLE ONLY core.passages IN SHARE ROW EXCLUSIVE MODE NOWAIT`.then(() => 'let in', (error: unknown) => failureCode(error));
            assert.equal(await next, 'let in', `${what}: it holds nothing that the making has yet to ask for`);
            await making`ROLLBACK`;
            await came;
        } finally {
            await making`ROLLBACK`;
            making.release();
        }
    }
    const [left] = await s.sql<Array<{ n: number }>>`SELECT pg_catalog.count(*)::int4 AS n FROM core.passages WHERE project_id = ${w.projectId}`;
    assert.equal(left!.n, 0, 'the control: its passages gone with it');
});

/** The vacuum of core's table `table`, as a runner whose own connection is `db` serves one it has claimed. */
const vacuumOf = (table: string, db: Database = s.db) => runUpkeep(db, { kind: 'table', target: table, at: Date.now(), asked: 1, horizon: '1', attempts: 1, leaseId: hex(8) });

// @lesson -- red with an upkeep that goes for its table without passing by the first of those a making holds (upkeep.ts, runUpkeep; spaceReservation.ts, afterSpaces): a making that had
// waited for one target met the next on the second table, and waited for both; and red with a target on any other table held up by a making.
test('a making that waits for what the upkeep is at goes before the next it would begin, on either table; a target on any other passes', WAITS, async (t) => {
    const w = await stageWorld(s);
    for (const at of PARTITIONS_REFER_TO) for (const next of PARTITIONS_REFER_TO) {
        const letGo = await upkeepAt(t, at);
        const order: string[] = [];
        const [made] = await making(w);
        void made!.then(() => order.push('made'));
        await lockWaits(t, s, 1, `the making, on the upkeep of ${at}`, made!);
        const following = vacuumOf(next).then((run) => { order.push(run); });
        await lockWaits(t, s, 2, `the upkeep of ${next}, on the making`, following);
        assert.equal(await soon(vacuumOf('projects')), 'served', 'the upkeep of another table');
        await letGo();
        assert.equal(await made, 'created', `${at}, then ${next}`);
        await following;
        assert.deepEqual(order, ['made', 'served'], `${at}, then ${next}`);
    }
});

// @lesson -- red with an upkeep that takes its turn behind the makings once (spaceReservation.ts, afterSpaces): a process puts its makings in line two at a time (creations.ts, placeInLine), and
// of eight asked for at once each pair waited for one target more than the pair before it; red with one of them in line alone; and red with a place in line kept until its making has ended,
// not until it is let in.
test('as many Spaces as are asked for at once while the upkeep is at a table of theirs are made before its next target, two of their process in line behind the one being made', WAITS, async (t) => {
    const w = await stageWorld(s);
    const letGo = await upkeepAt(t, 'memories');
    let behindTheFirst: string | undefined;
    const first = answersHeldWithin(s.db, 'INSERT INTO core.clusters', async () => {
        behindTheFirst = await within(lockWaits(t, s, 3, 'two makings and the upkeep, on the first making', new Promise(() => {})).then(() => 'two and the upkeep'), 5_000, 'fewer');
    });
    const order: string[] = [];
    const made: Promise<unknown>[] = [];
    for (let i = 0; i < 8; i += 1) made.push((await making(w, i === 0 ? first : s.db))[0]!.then((kind) => order.push(kind)));
    await lockWaits(t, s, 2, 'the first two, on the upkeep', made[0]!);
    const following = vacuumOf('passages').then((run) => order.push(run));
    await lockWaits(t, s, 3, 'the upkeep of passages, on the makings', following);
    await letGo();
    await Promise.all([...made, following]);
    assert.deepEqual([behindTheFirst, order], ['two and the upkeep', [...Array.from({ length: 8 }, () => 'created'), 'served']]);
});

// @lesson -- red with a making that leaves the line where somebody is at its table for longer than it waits there (creations.ts, makeSpace, back at once): the upkeep's next target began there, and
// the making, which had waited for one, waited for another.
test('a making refused its table, somebody writing there for longer than it waits, is made before the upkeep\'s next target all the same', WAITS, async (t) => {
    const w = await stageWorld(s);
    const letGo = await upkeepAt(t, 'memories');
    const written = await held(t, s.sql, (q) => q`LOCK TABLE core.passages IN ROW EXCLUSIVE MODE`);
    const order: string[] = [];
    let refused = 0;
    // Its turn over, the upkeep looks at the line later than it would (spaceReservation.ts, LINE_LOOK_MS), however slow the machine.
    const transactions = (each: (ended: Promise<unknown>) => Promise<unknown>) => new Proxy(s.db, {
        get: (target, key) => (key !== 'transaction' ? Reflect.get(target, key) : (work: Parameters<Database['transaction']>[0]) => each(target.transaction(work))),
    });
    const looksLater = transactions(async (turn) => {
        await turn;
        await new Promise((resolve) => { setTimeout(resolve, 150); });
    });
    const made = (await making(w, transactions((tried) => tried.catch((error: unknown) => {
        refused += 1;
        throw error;
    }))))[0]!.then((kind) => order.push(kind));
    await lockWaits(t, s, 1, 'the making, on the upkeep', made);
    const following = vacuumOf('memories', looksLater).then((run) => order.push(run));
    await lockWaits(t, s, 2, 'the upkeep\'s next target, on the making', following);
    await letGo();
    while (refused === 0) {
        if (t.signal.aborted) throw new Error('the making was not refused');
        await new Promise((resolve) => { setTimeout(resolve, 5); });
    }
    await new Promise((resolve) => { setTimeout(resolve, 600); });
    assert.deepEqual([order, refused], [[], 1], 'the writer there still: neither the making nor the upkeep');
    await written();
    await Promise.all([made, following]);
    assert.deepEqual([order, refused], [['created', 'served'], 1]);
});

// @lesson -- red with a making that waits out of the line for one who has just come, or in it for one who was long there (spaceReservation.ts, atItsTables): every search would be waited for twice, or a
// backup keep everybody behind the making; and red with another role's transaction, whose beginning the service's role is not told, taken for one who has just come.
test('a making that looks who is at its tables finds those who have been there for as long as it says, and another role\'s, whose beginning it is not told', WAITS, async (t) => {
    const role = s.name;
    await s.sql.unsafe(`CREATE ROLE "${role}"`);
    await s.sql.unsafe(`GRANT USAGE ON SCHEMA core TO "${role}"`);
    t.after(async () => {
        await s.sql.unsafe(`REVOKE USAGE ON SCHEMA core FROM "${role}"`);
        await s.sql.unsafe(`DROP ROLE "${role}"`);
    });
    const reader = await held(t, s.sql, (q) => q`LOCK TABLE ONLY core.passage_lexicon IN ACCESS SHARE MODE`);
    const gone = (ms: number, as?: string) => s.db.transaction(async (tx) => {
        if (as !== undefined) await tx.execute(sql.raw(`SET LOCAL ROLE "${as}"`));
        return othersGone(tx, () => 0, ms);
    });
    assert.deepEqual([await gone(60_000), await gone(0), await gone(60_000, role)], [true, false, false]);
    await reader();
    assert.deepEqual([await gone(0), await gone(60_000, role)], [true, true]);
});

// @lesson -- red with whoever waits for a table taken for one who is at it (spaceReservation.ts, atItsTables): the next makings, and the upkeep, wait behind a making for that making to end.
test('a making that looks who is at its tables finds nobody in those who are in line behind it', WAITS, async (t) => {
    let behind: Promise<unknown> | undefined;
    const gone = await s.db.transaction(async (tx) => {
        await heldForSpace(tx, () => 20_000);
        behind = s.db.transaction((next) => heldAsUpkeep(next, 'memories'));
        await lockWaits(t, s, 1, 'the next in line', behind);
        return soon(othersGone(tx, () => 1_000, 0));
    });
    await behind;
    assert.equal(gone, true);
});

// @lesson -- red with an upkeep that lets the makings go first for as long as there is one (spaceReservation.ts, afterSpaces): Spaces made one upon another kept a table from its vacuum, and an index
// from its rebuild, for ever; with one that lets them for less than a request lasts (SPACES_FIRST_MS), or counts that from before its first turn, which what they wait for may outlast: one that had
// waited for a target waited for the next; and with one that waits for the makings of another database of its server.
test('a making that has yet to ask for its tables, as where one comes upon another, keeps the upkeep from its next target for as long as a request lasts at the most; one of another database does not', WAITS, async (t) => {
    const w = await stageWorld(s);
    const twin = await twinOf(s);
    t.after(() => twin.drop());
    const url = new URL(address());
    url.pathname = `/${twin.name}`;
    const elsewhere = connectDatabase(url.toString(), { max: 1 });
    t.after(() => elsewhere.close());
    const passing = () => afterSpaces(s.db, 'passages', SPACES_FIRST_MS / 10).then(() => 'passed');
    await elsewhere.db.transaction(async (tx) => {
        await heldForSpace(tx, () => 20_000);
        assert.equal(await within(passing(), 1_000, 'waiting'), 'passed', 'a making in another database');
    });
    let passed: readonly string[] = [];
    const [made] = await making(w, answersHeldWithin(s.db, 'pg_try_advisory_xact_lock_shared', async () => {
        if (passed.length > 0) return;
        const letGo = await upkeepAt(t, 'memories');
        const pass = passing();
        await new Promise((resolve) => { setTimeout(resolve, SPACES_FIRST_MS / 10 + 100); });
        await letGo();
        passed = [await within(pass, 1_000, 'waiting'), await within(pass, 8_000, 'waiting')];
    }));
    assert.equal(await made, 'created');
    assert.deepEqual([passed, SPACES_FIRST_MS], [['waiting', 'passed'], REQUEST_DEADLINE_MS]);
});

// @lesson -- red with a wait for a table taken with a snapshot, on a session that has read nothing of it (spaceReservation.ts, heldAsUpkeep): by the lock itself, which reads the table's
// name, or kept from the statement before it. The rebuild waited for that snapshot and the making for the rebuild, and Postgres ended one of the two as a deadlock: the rebuild, its new
// index left beside, where it looked last.
test('a making that waits for a table whose index is being rebuilt, and the upkeep that waits for the making, wait with no snapshot, on sessions that have read nothing: all three end well', WAITS, async (t) => {
    const w = await stageWorld(s);
    for (const [table, index] of [['memories', 'memories_owner_id_idx'], ['passages', 'passages_pk']] as const) {
        const [pool, maintenance] = [connectDatabase(address(), { max: 1 }), connectMaintenance({ url: address(), max: 1 })];
        t.after(() => Promise.all([pool.close(), maintenance.close()]));
        // A write that holds the table, and the rebuild at its first wait: it has yet to list the snapshots it waits for.
        const letGo = await held(t, s.sql, (q) => q`LOCK TABLE ${q('core')}.${q(table)} IN ROW EXCLUSIVE MODE`);
        const rebuilding = s.sql.unsafe(`REINDEX INDEX CONCURRENTLY core.${index}`).then(() => 'rebuilt', (error: unknown) => postgresError(error)?.code);
        await lockWaits(t, s, 1, 'the rebuild, on the write', rebuilding);
        const [made] = await making(w, pool.db);
        await lockWaits(t, s, 2, 'the making, on the rebuild', made!);
        const passing = afterSpaces(maintenance.db, table).then(() => 'passed');
        await lockWaits(t, s, 3, 'the upkeep, on the making', passing);
        assert.deepEqual(await tableWaitersSnapshots(s.sql, s.name), [false, false], `waiting for ${table}`);
        await letGo();
        assert.deepEqual([await rebuilding, await made, await passing], ['rebuilt', 'created', 'passed'], index);
        assert.deepEqual((await s.sql`SELECT 1 FROM pg_catalog.pg_class WHERE relname LIKE ${`${index}_cc%`}`).length, 0, 'nothing beside it');
    }
});

// @lesson -- red with a making that holds its table in any way while it waits for it (spaceReservation.ts, heldAsUpkeep), as one that had read its rows would: what a rebuild cut short left
// was never dropped while a making waited, and its index never rebuilt.
test('what a rebuild cut short left goes before the rebuild of its table though a Space\'s making waits for that table, and both are made', WAITS, async (t) => {
    const w = await stageWorld(s);
    for (const [table, index] of [['memories', 'memories_owner_id_idx'], ['passages', 'passages_pk']] as const) {
        await s.sql.unsafe(`CREATE INDEX ${index}_ccnew ON core.${table} (project_id)`);
        await s.sql.unsafe(`UPDATE pg_catalog.pg_index SET indisvalid = false WHERE indexrelid = 'core.${index}_ccnew'::pg_catalog.regclass`);
        let made: Promise<string> | undefined;
        const client = answersHeldWithin(s.db, 'AS "name"', async () => {
            [made] = await making(w);
            await lockWaits(t, s, 1, 'the making, on the upkeep', made!);
        });
        assert.deepEqual([await rebuildIndex(client, index), await made], ['rebuilt', 'created'], index);
        assert.deepEqual((await s.sql`SELECT 1 FROM pg_catalog.pg_class WHERE relname LIKE ${`${index}_cc%`}`).length, 0, 'nothing beside it');
    }
});

// @lesson -- red with a rebuild that waits, before it begins, for a making which waited for the upkeep before (indexRebuild.ts, othersEnded, its transactions read before it passes by the
// makings): each Space made put the rebuild off for its pause, and Spaces made one upon another for ever.
test('a rebuild that a Space\'s making goes before begins once that is made, and is not put off', WAITS, async (t) => {
    const w = await stageWorld(s);
    const letGo = await upkeepAt(t, 'passages');
    const [made] = await making(w);
    await lockWaits(t, s, 1, 'the making, on the upkeep', made!);
    const rebuilding = rebuildIndex(s.db, 'memories_owner_id_idx');
    await lockWaits(t, s, 2, 'the rebuild, on the making', rebuilding);
    await letGo();
    assert.deepEqual([await made, await rebuilding], ['created', 'rebuilt']);
});

// @lesson -- red with a vacuum waited for by nobody, by one that waits for another table, or once its session is at something else (spaceReservation.ts, vacuumWaitedFor), and with one cut where it
// is only asked; red with one cut for another worker's upkeep, which waits for its turn there: each of two workers cut the other's; and red with one that keeps waiting whoever holds the
// writes of its table behind.
test('a vacuum is waited for, and cut short where it is asked, by a Space\'s making that waits for its table or by one who holds its writes behind, and by nobody else', WAITS, async (t) => {
    const w = await stageWorld(s);
    const holder = connectMaintenance({ url: address(), max: 1 });
    t.after(() => holder.close());
    const pid = await boundMaintenance(holder.db, UPKEEP_STATEMENTS);
    // The mode a vacuum holds its table in, and a statement that lasts.
    const lasting = async () => {
        const vacuum = holder.db.transaction(async (tx) => {
            await tx.execute('LOCK TABLE core.passages IN SHARE UPDATE EXCLUSIVE MODE');
            await tx.execute('SELECT pg_catalog.pg_sleep(60)');
        }).then(() => 'vacuumed', (error: unknown) => failureCode(error));
        while ((await s.sql`SELECT 1 FROM pg_catalog.pg_stat_activity WHERE pid = ${pid} AND wait_event = 'PgSleep'`).length === 0) await new Promise((resolve) => { setTimeout(resolve, 5); });
        return [vacuum];
    };
    const waitedFor = (table: string, cut: boolean, of = pid) => vacuumWaitedFor(s.db, of, table, cut);
    const [first] = await lasting();
    assert.equal(await waitedFor('passages', true), false, 'nobody waits');
    const [made] = await making(w);
    await lockWaits(t, s, 1, 'the making, on the vacuum', made!);
    assert.deepEqual([await waitedFor('memories', true), await waitedFor('passages', true, pid + 1_000_000)], [false, false], 'another table; another session');
    assert.deepEqual([await waitedFor('passages', false), await waitedFor('passages', false)], [true, true], 'asked, and not cut');
    assert.equal(await waitedFor('passages', true), true);
    assert.deepEqual([await first, await made, await waitedFor('passages', true)], ['57014', 'created', false]);
    const [second] = await lasting();
    const upkeep = s.sql.begin((q) => q`LOCK TABLE core.passages IN SHARE UPDATE EXCLUSIVE MODE`).then(() => 'let in');
    await lockWaits(t, s, 1, 'another upkeep, on the vacuum', upkeep);
    assert.equal(await waitedFor('passages', true), false, 'another upkeep');
    const change = s.sql.begin((q) => q`LOCK TABLE core.passages IN SHARE ROW EXCLUSIVE MODE`).then(() => 'let in');
    await lockWaits(t, s, 2, 'a change of the table, behind them', change);
    assert.equal(await waitedFor('passages', true), true, 'one that every write of the table waits behind');
    assert.deepEqual([await second, await upkeep, await change], ['57014', 'let in', 'let in']);
});

/**
 * A reader that pins the first page of core's `table`, a row of it just written, which the upkeep's vacuum waits for, until the lesson lets it go: one whose snapshot is past that row's
 * writing, which the vacuum may freeze so, whoever writes in the cluster's other databases.
 */
async function pinned(t: TestContext, table: string): Promise<() => Promise<void>> {
    const [row] = await s.sql.unsafe<Array<{ xact: string }>>(`UPDATE core.${table} SET content = content RETURNING pg_catalog.pg_current_xact_id()::text AS xact`);
    await clusterPast(s, row!.xact);
    return held(t, s.sql, async (q) => {
        await q.unsafe(`DECLARE lesson_pin CURSOR FOR SELECT * FROM core.${table}`);
        await q.unsafe('FETCH 1 FROM lesson_pin');
    });
}

/** The vacuum of `table` asked of a runner with the upkeep's own connection, after `attempts` put off. */
async function vacuuming(t: TestContext, table: string, attempts: number) {
    await s.sql`DELETE FROM core.upkeep_asks`;
    await s.sql`INSERT INTO core.upkeep_asks (kind, target, horizon, attempts, available_at) VALUES ('table', ${table}, 0, ${attempts}, '2000-01-01T00:00:00Z')`;
    const maintenance = connectMaintenance({ url: address(), max: 1 });
    t.after(() => maintenance.close());
    const runner = createUpkeepRunner({ database: { db: s.db } as DatabaseHandle, maintenance });
    t.after(() => runner.close());
    return runner;
}
const ask = async (table: string) => (await s.sql<Array<{ due: boolean; failure: string | null }>>`SELECT asked > served AS due, last_failure AS failure FROM core.upkeep_asks WHERE kind = 'table' AND target = ${table}`)[0];

// @lesson -- red with a vacuum that lasts kept to its end, a making waiting (upkeepRunner.ts, runOf, vacuumWaitedFor): a table of many pages kept every making for minutes, and refused it past its
// request's time; red with the vacuum given up counted served, or as one past its own bound; and red with one always given up as soon (UPKEEP_PATIENCE_MS): Spaces made one upon
// another kept the table from its vacuum for ever.
test('a vacuum gives way to a making at once at its first attempt, and is put off, lock_held; one put off many times keeps it waiting, and no longer than its request lasts', CLUSTER_WAITS, async (t) => {
    const w = await stageWorld(s);
    await receive(s, w, { content: 'TEST The ledger closes in March.' });
    await s.sql`INSERT INTO core.memories (project_id, cluster_id, memory_id, owner_kind, owner_id, memory_type, content, tier3_ns)
        SELECT ${w.projectId}, ${w.clusterId}, ${'7c'.repeat(16)}, 'subject', ${w.writer}, 'generic', 'TEST', n.ns FROM core.tier3_namespaces n WHERE n.project_id = ${w.projectId} LIMIT 1`;
    const unpin = await pinned(t, 'memories');
    const passing = (await vacuuming(t, 'memories', 0)).pass();
    assert.ok(await pinWaits(t, s, async () => false, passing), 'the control: the vacuum waits for the page');
    const [made] = await making(w);
    assert.equal(await soon(made!), 'created', 'let in, the vacuum cut short');
    assert.deepEqual([await passing, await ask('memories')], [0, { due: true, failure: 'lock_held' }]);
    const again = (await vacuuming(t, 'memories', 6)).pass();
    assert.ok(await pinWaits(t, s, async () => false, again), 'the control: it waits again');
    const [later] = await making(w);
    assert.equal(await soon(later!), 'waiting', 'a vacuum put off six times goes on');
    await unpin();
    assert.deepEqual([await again, await later, await ask('memories')], [1, 'created', { due: false, failure: null }]);
    assert.ok(UPKEEP_PATIENCE_MS.most + 2_000 < 18_000, 'the most it waits is well within a request\'s time');
});

// @lesson -- red with a vacuum whose patience is for one making alone (upkeepRunner.ts, runOf, waitedMs): where they came one after another, those behind the first had too little of their requests'
// time left as they came to the table to wait for it so long, and every one was refused while a vacuum that had given way before went on.
test('a vacuum gives way to makings that wait for it one after another, none of them for long', CLUSTER_WAITS, async (t) => {
    const w = await stageWorld(s);
    await receive(s, w, { content: 'TEST The ledger closes in March.' });
    await s.sql`INSERT INTO core.memories (project_id, cluster_id, memory_id, owner_kind, owner_id, memory_type, content, tier3_ns)
        SELECT ${w.projectId}, ${w.clusterId}, ${'7d'.repeat(16)}, 'subject', ${w.writer}, 'generic', 'TEST', n.ns FROM core.tier3_namespaces n WHERE n.project_id = ${w.projectId} LIMIT 1`;
    const unpin = await pinned(t, 'memories');
    // Put off three times, its patience is two seconds.
    const passing = (await vacuuming(t, 'memories', 3)).pass();
    assert.ok(await pinWaits(t, s, async () => false, passing), 'the control: the vacuum waits for the page');
    const came: string[] = [];
    while (!came.includes('created') && came.length < 8) came.push(await (await making(w, s.db, 900))[0]!);
    assert.deepEqual([came.at(-1), came.length > 2 && came.length < 6, await passing, await ask('memories')], ['created', true, 0, { due: true, failure: 'lock_held' }], came.join());
    await unpin();
});

// @lesson -- red with a server that does not look for its client while it vacuums (upkeepRunner.ts, UPKEEP_CLIENT_CHECK_MS; upkeep.ts, boundMaintenance): a worker killed as it vacuumed held the
// table, and every making that waited for it, to the vacuum's end.
test('a worker gone while it vacuums lets its table go, and the making that waits for it in', CLUSTER_WAITS, async (t) => {
    const w = await stageWorld(s);
    const unpin = await pinned(t, 'memories');
    const client = postgres(address(), { max: 1, onnotice: () => {} });
    const gone = connectMaintenance({ url: address(), max: 1 });
    t.after(() => gone.close());
    const bounds = await boundMaintenance(gone.db, UPKEEP_STATEMENTS).then(() => gone.db.execute<{ every: string }>("SELECT pg_catalog.current_setting('client_connection_check_interval') AS every"));
    await client.unsafe(`SET client_connection_check_interval = '${bounds[0]!.every}'`);
    const vacuum = client.unsafe(`${new PgDialect().sqlToQuery(UPKEEP_VACUUM).sql} core.memories`).then(() => 'vacuumed', () => 'gone');
    assert.ok(await pinWaits(t, s, async () => false, vacuum), 'the control: the vacuum waits for the page');
    const [made] = await making(w);
    await lockWaits(t, s, 1, 'the making, on the vacuum', made!);
    await client.end({ timeout: 0 });
    assert.equal(await within(made!, 10_000, 'waiting'), 'created');
    assert.equal(await vacuum, 'gone');
    await unpin();
});
