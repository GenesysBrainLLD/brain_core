// What a lesson reads of the waits on its database (waits.ts): a lesson's backend waiting on a lock a lesson's backend holds, counted, and
// one queued behind it; a stranger's wait on a lock of its own, a lesson's backend waiting on a stranger's lock -- queued behind a lesson's
// backend that waits too, or behind a lesson's upgrade that waits on a stranger --, a lesson's queued behind a stranger's waiter, a stranger
// -- an autovacuum -- waiting on the lesson's lock, and a wait across two databases, never. What an assertion of no wait reads: the waits
// of the backends it means, both ways, whatever they call themselves. And every connection the suites open names itself the lesson's.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { sql } from 'drizzle-orm';
import postgres from 'postgres';

import { connectDatabase } from '../../../../../packages/db/src/index.ts';
import { heldRelay } from './heldRelay.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './scratchDatabase.ts';
import { heldWaiters, heldWaits, heldWaitsReach, LESSON, waitsOf } from './waits.ts';
import { within } from '../../../../../tools/tests/testing/within.ts';

let s: ScratchDatabase;
test.before(async () => { s = await createScratchDatabase({ install: false }); });
test.after(async () => { await s.drop(); });

/** The scratch database's address, derived from the cluster's as the suites derive theirs. */
function scratchUrl(): URL {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    return url;
}

/** A pool of the scratch database that is none of the lesson's, as an autovacuum is none: named otherwise. Its caller ends it. */
function stranger(): postgres.Sql {
    const url = scratchUrl();
    url.searchParams.set('application_name', 'TEST-stranger');
    return postgres(url.toString(), { max: 5, onnotice: () => {} });
}

/** Resolves once `n` backends of the cluster wait on a lock of `event`'s kind, any backend: the controls' reading, which counts every wait. */
async function anyWaits(t: TestContext, n: number, event = 'advisory', database = s.name): Promise<void> {
    for (;;) {
        const [row] = await s.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM pg_catalog.pg_stat_activity
            WHERE datname = ${database} AND wait_event = ${event}`;
        if (row!.n >= n) return;
        if (t.signal.aborted) throw new Error(`${n} waits never seen`);
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
}

/** The pid of the backend `r` holds. */
async function pidOf(r: postgres.ReservedSql): Promise<number> {
    return (await r<Array<{ pid: number }>>`SELECT pg_catalog.pg_backend_pid() AS pid`)[0]!.pid;
}

/** The backends that block `pid` from its lock, as pg_blocking_pids names them: a lesson's control that a wait is queued where it means. */
async function blockers(pid: number): Promise<number[]> {
    return (await s.sql<Array<{ pids: number[] }>>`SELECT pg_catalog.pg_blocking_pids(${pid}::int) AS pids`)[0]!.pids;
}

/** `asking` served, then every advisory lock of the backend that asked it let go. */
function served(asking: Promise<unknown>, by: postgres.ReservedSql): Promise<unknown> {
    return asking.then(() => by`SELECT pg_catalog.pg_advisory_unlock_all()`);
}

/** Each connection reserved let go, then each pool ended: in that order, as t.after runs its hooks in the order they were given. */
function letGo(t: TestContext, pools: postgres.Sql[], reserved: postgres.ReservedSql[]): void {
    t.after(async () => {
        for (const r of reserved) r.release();
        await Promise.all(pools.map((pool) => pool.end({ timeout: 5 })));
    });
}

// @lesson -- red with a reading of any backend's wait (waits.ts, heldWaiters): a stranger waiting on a lock of its own, as an autovacuum or
// another pool's statement waits beside a lesson, read as the wait the lesson holds for; with no blocker of the lesson's asked, a lesson's
// backend waiting on a stranger's lock read; with a blocker that waits too taken for one that holds, a lesson's backend queued behind
// another on a stranger's lock read; and with no waiter of the lesson's asked, a stranger's wait on the lesson's lock read.
test('a lesson\'s backend waiting on a lesson\'s lock counts; a stranger\'s wait on its own lock, a lesson\'s on a stranger\'s, a stranger\'s on the lesson\'s, never', async (t) => {
    // The lesson's backends a pool of their own, its address the suites', so that the readings keep the scratch client's connections.
    const [other, mine] = [stranger(), postgres(scratchUrl().toString(), { max: 5, onnotice: () => {} })];
    const [holder, asker, strangerAsker] = [await other.reserve(), await other.reserve(), await other.reserve()];
    const [lessonAsker, lessonQueued, hold, waiter] = [await mine.reserve(), await mine.reserve(), await mine.reserve(), await mine.reserve()];
    letGo(t, [other, mine], [holder, asker, strangerAsker, lessonAsker, lessonQueued, hold, waiter]);
    // The stranger's lock: one of its backends holds it, another waits on it, and so do two of the lesson's, one queued behind the other.
    await holder`SELECT pg_catalog.pg_advisory_lock(4242)`;
    const asked = asker`SELECT pg_catalog.pg_advisory_lock(4242)`.execute();
    await anyWaits(t, 1);
    const lessonAsked = lessonAsker`SELECT pg_catalog.pg_advisory_lock(4242)`.execute();
    await anyWaits(t, 2);
    const queued = lessonQueued`SELECT pg_catalog.pg_advisory_lock(4242)`.execute();
    await anyWaits(t, 3);
    assert.equal(await heldWaits(s.sql, s.name), 0, 'three waits on the stranger\'s lock: none the lesson\'s');
    // The lesson's lock: a stranger waits on it, then a lesson's backend.
    await hold`SELECT pg_catalog.pg_advisory_lock(4343)`;
    const strangerAsked = strangerAsker`SELECT pg_catalog.pg_advisory_lock(4343)`.execute();
    await anyWaits(t, 4);
    assert.equal(await heldWaits(s.sql, s.name), 0, 'a stranger\'s wait on the lesson\'s lock: none of the lesson\'s');
    const waited = waiter`SELECT pg_catalog.pg_advisory_lock(4343)`.execute();
    await anyWaits(t, 5);
    const waiters = await heldWaiters(s.sql, s.name);
    assert.deepEqual(waiters.map((w) => [w.event, w.locktype, w.objid, w.query]), [['advisory', 'advisory', 4343, 'SELECT pg_catalog.pg_advisory_lock(4343)']]);
    // Each lock let go, its waiters served in whichever order the server takes them, each letting go once served.
    await hold`SELECT pg_catalog.pg_advisory_unlock_all()`;
    await Promise.all([served(strangerAsked, strangerAsker), served(waited, waiter)]);
    await holder`SELECT pg_catalog.pg_advisory_unlock_all()`;
    await Promise.all([served(asked, asker), served(lessonAsked, lessonAsker), served(queued, lessonQueued)]);
    assert.equal(await heldWaits(s.sql, s.name), 0);
});

// @lesson -- red with the waits queued behind a lesson's waiter unread (waits.ts, heldWaiters, its chain): a shared lock asked behind an
// exclusive one that waits on the lesson's shared hold is blocked by that waiter alone, as an enqueue asked behind a kill that waits on
// an enqueue in flight (services/core/src/http/logoutEpochEdge.test.ts); and red with a lesson's holder counted that blocks none of the
// waiter: the same shared lock asked behind a stranger's exclusive one, which the lesson's hold makes wait, waits on the stranger.
test('a lesson\'s backend queued behind a lesson\'s waiter counts, and one queued behind a stranger\'s waiter never, on a lock the lesson holds shared', async (t) => {
    const [other, mine] = [stranger(), postgres(scratchUrl().toString(), { max: 5, onnotice: () => {} })];
    const [strangerAsker, hold, exclusive, shared, behind] = [await other.reserve(), await mine.reserve(), await mine.reserve(), await mine.reserve(), await mine.reserve()];
    letGo(t, [other, mine], [strangerAsker, hold, exclusive, shared, behind]);
    const [strangerPid, exclusivePid, sharedPid, behindPid] = [await pidOf(strangerAsker), await pidOf(exclusive), await pidOf(shared), await pidOf(behind)];
    // The lesson holds its lock shared; a lesson's backend asks it exclusive, waiting on the hold, and another asks it shared, queued behind.
    await hold`SELECT pg_catalog.pg_advisory_lock_shared(4444)`;
    const asked = exclusive`SELECT pg_catalog.pg_advisory_lock(4444)`.execute();
    await anyWaits(t, 1);
    const queued = shared`SELECT pg_catalog.pg_advisory_lock_shared(4444)`.execute();
    await anyWaits(t, 2);
    assert.deepEqual(await blockers(sharedPid), [exclusivePid], 'the control: the shared ask is blocked by the exclusive one waiting, alone');
    assert.deepEqual((await heldWaiters(s.sql, s.name)).map((w) => [w.pid, w.objid]), [[exclusivePid, 4444], [sharedPid, 4444]].sort((x, y) => x[0]! - y[0]!));
    await hold`SELECT pg_catalog.pg_advisory_unlock_all()`;
    await Promise.all([served(asked, exclusive), served(queued, shared)]);
    // Again, the exclusive ask a stranger's: the shared one queued behind it waits on the stranger.
    await hold`SELECT pg_catalog.pg_advisory_lock_shared(4545)`;
    const strangerAsked = strangerAsker`SELECT pg_catalog.pg_advisory_lock(4545)`.execute();
    await anyWaits(t, 1);
    const behindAsked = behind`SELECT pg_catalog.pg_advisory_lock_shared(4545)`.execute();
    await anyWaits(t, 2);
    assert.deepEqual(await blockers(behindPid), [strangerPid], 'the control: the shared ask is blocked by the stranger\'s waiting, alone');
    assert.equal(await heldWaits(s.sql, s.name), 0, 'a wait queued behind a stranger\'s, on the lesson\'s shared lock: none of the lesson\'s');
    await hold`SELECT pg_catalog.pg_advisory_unlock_all()`;
    await Promise.all([served(strangerAsked, strangerAsker), served(behindAsked, behind)]);
    assert.equal(await heldWaits(s.sql, s.name), 0);
});

// @lesson -- red with a lesson's holder counted that asks more of its lock (waits.ts, heldWaiters, a holder that waits no more): a lesson's
// backend that holds a lock shared and asks it exclusive, behind a stranger's shared hold, blocks a shared ask queued behind it -- which
// waits on the stranger, as the upgrade does.
test('a lesson\'s backend queued behind a lesson\'s upgrade that waits on a stranger counts never, the lesson\'s hold of the lock shared notwithstanding', async (t) => {
    const [other, mine] = [stranger(), postgres(scratchUrl().toString(), { max: 5, onnotice: () => {} })];
    const [strangerHold, upgrade, shared] = [await other.reserve(), await mine.reserve(), await mine.reserve()];
    letGo(t, [other, mine], [strangerHold, upgrade, shared]);
    const [strangerPid, upgradePid, sharedPid] = [await pidOf(strangerHold), await pidOf(upgrade), await pidOf(shared)];
    await strangerHold`SELECT pg_catalog.pg_advisory_lock_shared(4646)`;
    await upgrade`SELECT pg_catalog.pg_advisory_lock_shared(4646)`;
    const upgraded = upgrade`SELECT pg_catalog.pg_advisory_lock(4646)`.execute();
    await anyWaits(t, 1);
    const asked = shared`SELECT pg_catalog.pg_advisory_lock_shared(4646)`.execute();
    await anyWaits(t, 2);
    assert.deepEqual([await blockers(upgradePid), await blockers(sharedPid)], [[strangerPid], [upgradePid]],
        'the controls: the upgrade waits on the stranger, the shared ask on the upgrade, alone');
    assert.equal(await heldWaits(s.sql, s.name), 0, 'a wait behind a lesson\'s upgrade that waits on a stranger: none of the lesson\'s');
    await strangerHold`SELECT pg_catalog.pg_advisory_unlock_all()`;
    await Promise.all([served(upgraded, upgrade), served(asked, shared)]);
    assert.equal(await heldWaits(s.sql, s.name), 0);
});

// @lesson -- red with a wait read across databases (waits.ts, heldWaiters, either database condition): another database's lesson, its
// connections named as these are, waiting on a shared catalog's lock this database holds, or holding one this database waits on.
test('a wait across two databases is none of either\'s: another database\'s lesson waiting on this one\'s hold, and this one\'s on another\'s', async (t) => {
    const elsewhere = postgres(maintenanceUrl(), { max: 2, onnotice: () => {} });
    const [hold, otherAsker, otherHold, asker] = [await s.sql.reserve(), await elsewhere.reserve(), await elsewhere.reserve(), await s.sql.reserve()];
    letGo(t, [elsewhere], [hold, otherAsker, otherHold, asker]);
    const maintenance = new URL(maintenanceUrl()).pathname.slice(1);
    // This database holds a shared catalog's lock, and another database's backend of a lesson waits on it.
    await hold`BEGIN`;
    await hold`LOCK TABLE pg_catalog.pg_shdescription IN ACCESS EXCLUSIVE MODE`;
    const otherAsked = otherAsker`SELECT count(*) FROM pg_catalog.pg_shdescription`.execute();
    await anyWaits(t, 1, 'relation', maintenance);
    assert.equal(await heldWaits(s.sql, s.name), 0, 'another database\'s wait on this one\'s hold');
    await hold`COMMIT`;
    await otherAsked;
    // Another database holds it, and this database's backend waits on it.
    await otherHold`BEGIN`;
    await otherHold`LOCK TABLE pg_catalog.pg_shdescription IN ACCESS EXCLUSIVE MODE`;
    const asked = asker`SELECT count(*) FROM pg_catalog.pg_shdescription`.execute();
    await anyWaits(t, 1, 'relation');
    assert.equal(await heldWaits(s.sql, s.name), 0, 'this database\'s wait on another\'s hold');
    await otherHold`COMMIT`;
    await asked;
    assert.equal(LESSON, (await otherAsker<Array<{ name: string }>>`SELECT pg_catalog.current_setting('application_name') AS name`)[0]!.name,
        'the control: the other database\'s backends are a lesson\'s too');
});

// @lesson -- red with an assertion of no wait that reads the backends it means by their name (waits.ts, waitsOf): a backend that renames
// itself and waits on the one meant goes unread, as a third connection held behind two pages a lesson holds; red with either way unread,
// a backend waiting on the one meant or the one meant waiting on another; and red with any backend's wait read, a stranger's on a stranger's.
test('an assertion of no wait reads the backends it means by their pids, both ways, whatever they call themselves', async (t) => {
    const [other, mine] = [stranger(), postgres(scratchUrl().toString(), { max: 5, onnotice: () => {} })];
    const [strangerHold, strangerAsker, meant, renamed, alsoMeant] = [await other.reserve(), await other.reserve(), await mine.reserve(), await mine.reserve(), await mine.reserve()];
    letGo(t, [other, mine], [strangerHold, strangerAsker, meant, renamed, alsoMeant]);
    const [strangerPid, meantPid, renamedPid, alsoMeantPid] = [await pidOf(strangerHold), await pidOf(meant), await pidOf(renamed), await pidOf(alsoMeant)];
    // The backend meant holds its lock; a backend of the lesson's renames itself and waits on it.
    await meant`SELECT pg_catalog.pg_advisory_lock(4747)`;
    await renamed`SELECT pg_catalog.set_config('application_name', 'TEST-renamed', false)`;
    const renamedAsked = renamed`SELECT pg_catalog.pg_advisory_lock(4747)`.execute();
    await anyWaits(t, 1);
    assert.equal(await heldWaits(s.sql, s.name), 0, 'the control: a reading by the name reads the renamed waiter not');
    assert.deepEqual(await waitsOf(s.sql, [meantPid]), [{ waiter: renamedPid, holder: meantPid }], 'a renamed backend waiting on the one meant');
    // A stranger's wait on a stranger's lock, and the other way: a backend meant waiting on a lock a stranger holds.
    await strangerHold`SELECT pg_catalog.pg_advisory_lock(4848), pg_catalog.pg_advisory_lock(4949)`;
    const strangerAsked = strangerAsker`SELECT pg_catalog.pg_advisory_lock(4848)`.execute();
    await anyWaits(t, 2);
    assert.deepEqual(await waitsOf(s.sql, [meantPid]), [{ waiter: renamedPid, holder: meantPid }], 'a stranger\'s wait on a stranger\'s lock');
    const alsoAsked = alsoMeant`SELECT pg_catalog.pg_advisory_lock(4949)`.execute();
    await anyWaits(t, 3);
    assert.deepEqual(await waitsOf(s.sql, [meantPid, alsoMeantPid]), [{ waiter: renamedPid, holder: meantPid }, { waiter: alsoMeantPid, holder: strangerPid }]
        .sort((x, y) => x.waiter - y.waiter), 'a backend meant waiting on a stranger');
    await meant`SELECT pg_catalog.pg_advisory_unlock_all()`;
    await strangerHold`SELECT pg_catalog.pg_advisory_unlock_all()`;
    await Promise.all([served(renamedAsked, renamed), served(strangerAsked, strangerAsker), served(alsoAsked, alsoMeant)]);
    assert.deepEqual(await waitsOf(s.sql, [meantPid, alsoMeantPid]), []);
});

// @lesson -- red with the one wait for a count of the lesson's waits read otherwise (waits.ts, heldWaitsReach): gone on before `n` waited,
// waited on after the work meant to wait had settled, to the lesson's bound, or stopped saying nothing of what it saw.
test('a wait for n of the lesson\'s waits resolves once n wait and not before, fails at once where the work meant to wait settles first, and names what it saw at its bound', async (t) => {
    const mine = postgres(scratchUrl().toString(), { max: 3, onnotice: () => {} });
    const [hold, asker] = [await mine.reserve(), await mine.reserve()];
    letGo(t, [mine], [hold, asker]);
    await hold`SELECT pg_catalog.pg_advisory_lock(5151)`;
    const asked = asker`SELECT pg_catalog.pg_advisory_lock(5151)`.execute();
    const stop = new AbortController();
    const [one, two] = [heldWaitsReach(stop, s.sql, s.name, 1, 'the ask', asked), heldWaitsReach(stop, s.sql, s.name, 2, 'a second ask')];
    two.catch(() => {});
    assert.equal(await within(one.then(() => 'reached'), 5_000, 'not reached'), 'reached', 'one wait, reached');
    assert.equal(await within(two.then(() => 'reached'), 300, 'not yet'), 'not yet', 'one wait is not two');
    stop.abort();
    const ended = (wait: Promise<void>) => within(wait.then(() => 'reached', (e: Error) => e.message), 5_000, 'never ended');
    assert.equal(await ended(two), '1 backends waited on a lock the lesson holds, not 2: a second ask', 'its bound, what it saw named');
    const settling = new AbortController();
    // Each read as it is made: one that fails while the lesson awaits the other is no rejection left unhandled.
    const [settled, failed] = [ended(heldWaitsReach(settling, s.sql, s.name, 2, 'the settled', Promise.resolve())),
        ended(heldWaitsReach(settling, s.sql, s.name, 2, 'the failed', Promise.reject(new Error('refused'))))];
    assert.deepEqual([await settled, await failed], ['it ended without waiting on a lock: the settled', 'it ended without waiting on a lock: the failed'],
        'work that ended, or failed, first');
    settling.abort();
    await hold`SELECT pg_catalog.pg_advisory_unlock_all()`;
    await served(asked, asker);
});

// @lesson -- red with the cluster's address unnamed (scratchDatabase.ts, maintenanceUrl): the product's client a lesson opens through a
// relay is none of the lesson's, and the waits on what it holds go unread, as the lessons of a relay's held commit read them.
test('every connection the suites open names itself the lesson\'s: the suite\'s own client, and the product\'s through a relay', async (t) => {
    assert.equal(new URL(maintenanceUrl()).searchParams.get('application_name'), LESSON, 'the address all derive from');
    const [own] = await s.sql<Array<{ name: string }>>`SELECT pg_catalog.current_setting('application_name') AS name`;
    assert.equal(own!.name, LESSON, 'the suite\'s own client');
    const relay = await heldRelay(scratchUrl().toString(), {});
    const product = connectDatabase(relay.url, { max: 1 });
    t.after(async () => { await product.close(); await relay.close(); });
    const rows = await product.db.execute<{ name: string }>(sql`SELECT pg_catalog.current_setting('application_name') AS name`);
    assert.deepEqual([...rows].map((row) => row.name), [LESSON], 'the product\'s client, through a relay');
});
