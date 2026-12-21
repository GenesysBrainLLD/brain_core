// The client's listening (packages/db/src/index.ts, `listen`), against a live Postgres: told of each notification on its
// channel; listening again once its connection has closed, after a pause that doubles from LISTEN_RETRY_PAUSES_MS's first
// to its last while the server refuses its connections at their start, and from its first again once a LISTEN is in
// force. Its control, in the same runs, is the driver's own listening, which asks again at once, again and again. The
// time is the suite's: a timer it fires; each wait bounded by its test.
//
// Needs a server: DATABASE_URL, or the pinned one (tools/db-up), as the suites of the repositories.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { connect, createServer, type Socket } from 'node:net';
import postgres from 'postgres';
import { sql } from 'drizzle-orm';
import { connectDatabase, LISTEN_RETRY_PAUSES_MS } from '../../../../packages/db/src/index.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';

let s: ScratchDatabase;
let admin: postgres.Sql;
before(async () => {
    s = await createScratchDatabase();
    // The server's side of each test, on a connection to another database: the suite's database refuses connections there.
    admin = postgres(maintenanceUrl(), { max: 1, onnotice: () => {} });
});
after(async () => {
    await admin?.end({ timeout: 5 });
    await s?.drop();
});

/** A test that waits on the server fails, rather than hangs, when the wait never ends. */
const WAITS = { timeout: 20_000 };

const CHANNEL = 'listening_suite';

async function until(t: TestContext, holds: () => boolean | Promise<boolean>, what: string): Promise<void> {
    while (!(await holds())) {
        if (t.signal.aborted) throw new Error(`the test ran out of time waiting for ${what}`);
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
}

/**
 * A relay to the server, which counts the connections opened through it. While it holds closes, a connection it opens
 * passes on what the server sends, but not the server's close: its client learns of the close once the relay lets go,
 * or at once if the server closes after that.
 */
async function countingRelay(t: TestContext): Promise<{ readonly url: string; opened(): number; held(): number; holdCloses(): void; letCloses(): void }> {
    const target = new URL(maintenanceUrl());
    const sockets = new Set<Socket>();
    let opened = 0;
    let holding = false;
    const held: Array<() => void> = [];
    const relay = createServer((client) => {
        opened += 1;
        const hold = holding;
        const upstream = connect(Number(target.port || 5432), target.hostname.replace(/^\[|\]$/g, ''));
        const close = () => {
            client.destroy();
            upstream.destroy();
        };
        for (const socket of [client, upstream]) {
            sockets.add(socket);
            socket.on('error', () => {});
            socket.on('close', () => {
                sockets.delete(socket);
                if (hold && holding && socket === upstream) held.push(close);
                else close();
            });
        }
        client.pipe(upstream);
        upstream.pipe(client, { end: !hold });
    });
    await new Promise<void>((resolve) => relay.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise<void>((resolve) => {
        for (const socket of sockets) socket.destroy();
        relay.close(() => resolve());
    }));
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    url.hostname = '127.0.0.1';
    url.port = String((relay.address() as { port: number }).port);
    return {
        url: url.toString(),
        opened: () => opened,
        held: () => held.length,
        holdCloses: () => { holding = true; },
        letCloses: () => {
            holding = false;
            for (const close of held.splice(0)) close();
        },
    };
}

/** A timer the suite fires: the delays armed and not yet fired or disarmed, in the order armed. */
function manualTimer() {
    const armed = new Map<number, { readonly ms: number; readonly fire: () => void }>();
    let next = 0;
    return {
        timer: (ms: number, fire: () => void) => {
            const id = next++;
            armed.set(id, { ms, fire });
            return () => { armed.delete(id); };
        },
        armed: () => [...armed.values()].map((each) => each.ms),
        fire: () => {
            const all = [...armed.values()];
            armed.clear();
            for (const each of all) each.fire();
        },
    };
}

/**
 * Ends the suite database's backends whose last statement was a LISTEN in `spelling`: the client's, or the driver's. The backends are
 * chosen first, materialized, and only those ended, so that no backend of another database -- another suite's listening -- is ended.
 */
async function endListening(spelling: 'LISTEN' | 'listen'): Promise<number> {
    const ended = await admin<{ pid: number }[]>`
        WITH chosen AS MATERIALIZED (SELECT pid FROM pg_stat_activity WHERE datname = ${s.name} AND query LIKE ${`${spelling} %`})
        SELECT pid FROM chosen WHERE pg_terminate_backend(pid)`;
    return ended.length;
}

// @lesson -- red with a close that leaves the connections aside (packages/db/src/index.ts, close): the client's close ends every connection
// it holds, one aside among them, its work in flight with it.
test('a connection aside is its own, the pool\'s held: the client\'s close ends it, its work in flight with it', WAITS, async (t) => {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const handle = connectDatabase(url.toString(), { max: 1 });
    t.after(() => handle.close());
    // The sleep running, read by its wait: the server shows a statement's text from its Parse, before it runs.
    const sleeping = async () => (await admin<Array<{ n: number }>>`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = ${s.name}
        AND query LIKE 'SELECT pg_catalog.pg_sleep(%' AND wait_event = 'PgSleep'`)[0]!.n;
    let release!: () => void;
    const held = handle.db.transaction(async () => { await new Promise<void>((resolve) => { release = resolve; }); });
    const aside = handle.aside((db) => db.execute(sql`SELECT pg_catalog.pg_sleep(30)`)).then(() => 'answered', () => 'ended');
    await until(t, async () => (await sleeping()) === 1, 'the work aside in flight while the pool is held');
    release();
    await held;
    await handle.close();
    assert.equal(await aside, 'ended', 'its work ended with the client');
    await until(t, async () => (await sleeping()) === 0, 'its connection gone');
});

test('a listening is told of each notification on its channel, once its LISTEN is in force', WAITS, async (t) => {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const handle = connectDatabase(url.toString(), { max: 1 });
    t.after(() => handle.close());
    let notified = 0;
    let listened = 0;
    const listening = await handle.listen(CHANNEL, { onNotify: () => { notified += 1; }, onListen: () => { listened += 1; } });
    assert.equal(listened, 1, 'in force when listen resolves');
    await s.sql`SELECT pg_notify(${CHANNEL}, 'a payload'), pg_notify(${CHANNEL}, '')`;
    await until(t, () => notified === 2, 'the two notifications');
    await listening.stop();
    assert.equal(await endListening('LISTEN'), 0, 'its connection closed once stopped');
});

test('a listening whose connection closed listens again after its pause, doubling to the last while the server refuses it, never at once as the driver\'s own does, and from its first again once in force', WAITS, async (t) => {
    const ours = await countingRelay(t);
    const theDrivers = await countingRelay(t);
    const clock = manualTimer();
    const handle = connectDatabase(ours.url, { max: 1, timer: clock.timer });
    t.after(() => handle.close());
    let listened = 0;
    let notified = 0;
    await handle.listen(CHANNEL, { onNotify: () => { notified += 1; }, onListen: () => { listened += 1; } });
    // The control: the driver's own listening, through a relay of its own.
    const driver = postgres(theDrivers.url, { max: 1, onnotice: () => {} });
    t.after(() => driver.end({ timeout: 0 }));
    await driver.listen(CHANNEL, () => {});
    t.after(() => admin.unsafe(`ALTER DATABASE "${s.name}" ALLOW_CONNECTIONS true`).then(() => {}));
    await admin.unsafe(`ALTER DATABASE "${s.name}" ALLOW_CONNECTIONS false`);
    const oursBefore = ours.opened();
    const driversBefore = theDrivers.opened();
    assert.equal(await endListening('LISTEN'), 1);
    assert.equal(await endListening('listen'), 1);
    // The server refuses each connection at its start. The driver's listening asks again at once, again and again; this
    // one waits for its pause.
    await until(t, () => theDrivers.opened() - driversBefore >= 20, 'the driver\'s listening asking again');
    assert.equal(ours.opened() - oursBefore, 0, 'no connection while the pause runs');
    await until(t, () => clock.armed().length === 1, 'the first pause');
    assert.deepEqual(clock.armed(), [LISTEN_RETRY_PAUSES_MS.first]);
    // Each pause fired: one connection, refused, and the next pause doubled, up to the last.
    const pauses: number[] = [];
    for (let i = 0; i < 8; i++) {
        const opened = ours.opened();
        pauses.push(...clock.armed());
        clock.fire();
        await until(t, () => clock.armed().length === 1 && ours.opened() === opened + 1, 'a refused connection, then the next pause');
    }
    assert.deepEqual(pauses, [100, 200, 400, 800, 1_600, 3_200, 5_000, 5_000]);
    assert.equal(listened, 1, 'not in force while refused');
    // The server takes connections again: the next pause's LISTEN is in force, and says so; a notification reaches it.
    // Said once or twice: a pause armed by a refused connection's late close lets the loop above go on before the last
    // attempt's refusal, and that attempt may then be taken, the LISTEN fired here landing beside it on its connection
    // (the binding's final stress: 13 runs in 480 under two runs of eight suites at once, each told three times).
    await admin.unsafe(`ALTER DATABASE "${s.name}" ALLOW_CONNECTIONS true`);
    clock.fire();
    await until(t, () => listened >= 2, 'the listening in force again');
    await s.sql`SELECT pg_notify(${CHANNEL}, '')`;
    await until(t, () => notified === 1, 'a notification once in force again');
    // Its connection closed again: from the first pause.
    assert.equal(await endListening('LISTEN'), 1);
    await until(t, () => clock.armed().length === 1, 'the pause after the next close');
    assert.deepEqual(clock.armed(), [LISTEN_RETRY_PAUSES_MS.first]);
    t.diagnostic(`the driver's own listening opened ${theDrivers.opened() - driversBefore} connections; this one, ${ours.opened() - oursBefore}, one a pause`);
});

test('a pause armed by a refused connection whose close came once the next attempt had begun is let go when that attempt is in force: the next close waits the first pause', WAITS, async (t) => {
    const ours = await countingRelay(t);
    const clock = manualTimer();
    const handle = connectDatabase(ours.url, { max: 1, timer: clock.timer });
    t.after(() => handle.close());
    let listened = 0;
    await handle.listen(CHANNEL, { onNotify: () => {}, onListen: () => { listened += 1; } });
    t.after(() => admin.unsafe(`ALTER DATABASE "${s.name}" ALLOW_CONNECTIONS true`).then(() => {}));
    await admin.unsafe(`ALTER DATABASE "${s.name}" ALLOW_CONNECTIONS false`);
    assert.equal(await endListening('LISTEN'), 1);
    await until(t, () => clock.armed().length === 1, 'the first pause');
    // The next connection refused, its close held at the relay: the refusal arms the next pause, the close nothing yet.
    ours.holdCloses();
    const opened = ours.opened();
    clock.fire();
    await until(t, () => clock.armed().length === 1 && ours.opened() === opened + 1, 'a refused connection, then the next pause');
    assert.deepEqual(clock.armed(), [LISTEN_RETRY_PAUSES_MS.first * 2]);
    // The refusal reaches the client before the server's close reaches the relay: the close held, not yet come.
    await until(t, () => ours.held() === 1, 'the refused connection\'s close, held at the relay');
    // The server takes connections again. The next attempt begins while the refused connection is open, its LISTEN
    // waiting behind it; the refused connection's close, let go now, arms a pause during the attempt.
    await admin.unsafe(`ALTER DATABASE "${s.name}" ALLOW_CONNECTIONS true`);
    clock.fire();
    await new Promise((resolve) => setImmediate(resolve));
    ours.letCloses();
    await until(t, () => listened === 2, 'the listening in force again');
    assert.equal(ours.opened(), opened + 2, 'one connection more, the one in force');
    assert.deepEqual(clock.armed(), [], 'no pause left armed once in force');
    // Its connection closed: the first pause, not the one armed during the attempt.
    assert.equal(await endListening('LISTEN'), 1);
    await until(t, () => clock.armed().length === 1, 'the pause after the next close');
    assert.deepEqual(clock.armed(), [LISTEN_RETRY_PAUSES_MS.first]);
});
