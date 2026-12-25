// The relay's answers lost and held (heldRelay.ts). Lost (loseNextAnswer), the session it closes fails the transaction on it at once, its error the
// driver's CONNECTION_CLOSED, never a wait: a caller that learned of the loss when its request ends alone would test the deadline, not the route
// (tools/creation/creation.test.ts loses a COMMIT's answer so, or a statement's before it). The answer lost is a large one, of several segments: reset
// while one waits unread on its socket, postgres.js 3.4.9 holds the transaction, and its request, to the deadline; closed with a FIN, as the relay
// closes it, it holds none of twenty. Held (holdNextAnswer), what the server answers is done and its client has not heard. A Sync held behind a
// statement (holdingSync): its session read from its startup whatever the relay holds, and `nextHeld` once the server has run the statement, never
// at its Execute passed on.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { connect, createServer, Socket, type AddressInfo } from 'node:net';
import { sql } from 'drizzle-orm';
import postgres from 'postgres';
import { connectDatabase } from '../../../../../packages/db/src/index.ts';
import { startHarness, type Harness } from '../../http/testing/harness.ts';
import { heldRelay } from './heldRelay.ts';
import { maintenanceUrl } from './scratchDatabase.ts';
import { reachedBy } from './stageWorld.ts';
import { within } from '../../../../../tools/tests/testing/within.ts';

let h: Harness;
before(async () => { h = await startHarness({ relay: {} }); });
after(async () => { await h?.close(); });

test('a session whose answer the relay loses fails its transaction at once, CONNECTION_CLOSED, twenty times with an answer of several segments', { timeout: 120_000 }, async () => {
    const relay = h.relay!;
    const failures: string[] = [];
    for (let i = 0; i < 20; i++) {
        const lost = relay.loseNextAnswer('SELECT 1\u0000');
        const outcome = await h.database.db.transaction(async (tx) => {
            await tx.execute(sql`select pg_catalog.repeat('x', 4000000)`);
            await tx.execute(sql`select 2`);
        }).then(() => 'committed', (error: { cause?: { code?: string }; code?: string }) => error.cause?.code ?? error.code ?? 'another failure');
        await lost;
        failures.push(outcome);
    }
    assert.deepEqual([...new Set(failures)], ['CONNECTION_CLOSED']);
    // The control: the relay armed with nothing, the same transaction commits.
    await h.database.db.transaction(async (tx) => {
        await tx.execute(sql`select pg_catalog.repeat('x', 4000000)`);
        await tx.execute(sql`select 2`);
    });
});

// @lesson -- red with an answer let through as it comes, or said held before it has come whole (heldRelay.ts, holdNextAnswer).
test('an answer the relay holds is done at the server and unheard by its client until it is let through, another session\'s answer heard meanwhile', { timeout: 60_000 }, async () => {
    const own = h.scratch.sql;
    await own`CREATE TABLE core.lesson_held (n pg_catalog.int4)`;
    const held = h.relay!.holdNextAnswer('a lesson\'s insert');
    let heard = false;
    const asked = h.database.db.execute(sql`INSERT INTO core.lesson_held SELECT 1 FROM pg_catalog.pg_sleep(0.2) /* a lesson's insert */`).then(() => { heard = true; });
    const letThrough = await held;
    const rows = await own`SELECT 1 FROM core.lesson_held`;
    await h.database.db.execute(sql`SELECT 2`);
    assert.deepEqual([rows.length, heard], [1, false], 'the row is there, and its client has not heard');
    letThrough();
    await asked;
});

/** A relay before the harness's database holding the Sync behind a statement that holds `text`, its client through it; both closed at the end. */
async function syncHeld(t: { after: (fn: () => Promise<void>) => void }, text: string, holding?: 'cancel') {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${h.scratch.name}`;
    const relay = await heldRelay(url.toString(), { holdingSync: text, ...(holding === undefined ? {} : { holding }) });
    const client = connectDatabase(relay.url, { max: 1 });
    t.after(async () => { relay.release(); await client.close(); await relay.close(); });
    return { relay, client };
}

// @lesson -- red with what a session sends before the server's connection is open passed on unframed (heldRelay.ts, open): the framing
// reads the startup too, its first message, or it reads the next message as a startup and the session sticks, on any relay of a held Sync.
test('a Sync held behind a statement on a relay that holds the cancel requests alone: the session read from its startup, the statement run, its Sync held', { timeout: 60_000 }, async (t) => {
    await h.scratch.sql`CREATE TABLE core.lesson_sync (n pg_catalog.int4)`;
    await h.scratch.sql`INSERT INTO core.lesson_sync VALUES (1)`;
    const { relay, client } = await syncHeld(t, 'a lesson\'s held update', 'cancel');
    relay.hold(true);
    const reached = relay.nextHeld();
    // A bound value, as the product's statements carry: the driver sends a statement with none as a simple query, which holds no Sync. Drizzle
    // sends a statement once it is awaited: `then` sends it now.
    const update = client.db.execute(sql`UPDATE core.lesson_sync SET n = ${2} /* a lesson's held update */`).then(() => {});
    await reachedBy(reached, update, 'its Sync held');
    relay.hold(false);
    const locked = await h.scratch.sql`SELECT n FROM core.lesson_sync FOR UPDATE NOWAIT`.then(() => 'free', (e: { code?: string }) => e.code);
    assert.equal(locked, '55P03', 'its row locked by the update, whose transaction the held Sync leaves open');
    relay.release();
    await update;
    assert.deepEqual((await h.scratch.sql<Array<{ n: number }>>`SELECT n FROM core.lesson_sync`).map((row) => row.n), [2]);
});

// @lesson -- red with nextHeld resolved at the held statement's Execute passed on (heldRelay.ts): the statement, waiting on a lock, has not
// run, and a lesson reading nextHeld as its run would go on before it.
test('with a Sync held, nextHeld resolves once the server has run the statement: never while it waits on a lock, at once when the lock goes', { timeout: 60_000 }, async (t) => {
    await h.scratch.sql`CREATE TABLE core.lesson_run (n pg_catalog.int4)`;
    await h.scratch.sql`INSERT INTO core.lesson_run VALUES (1)`;
    const { relay, client } = await syncHeld(t, 'a lesson\'s waiting update');
    const holder = await h.scratch.sql.reserve();
    t.after(async () => { holder.release(); });
    await holder`BEGIN`;
    await holder`SELECT n FROM core.lesson_run FOR UPDATE`;
    let committed = false;
    try {
        relay.hold(true);
        let reached = false;
        const held = relay.nextHeld().then(() => { reached = true; });
        const update = client.db.execute(sql`UPDATE core.lesson_run SET n = ${2} /* a lesson's waiting update */`).then(() => {});
        let ended = false;
        update.then(() => { ended = true; }, () => { ended = true; });
        while ((await h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM pg_catalog.pg_stat_activity
            WHERE datname = ${h.scratch.name} AND query LIKE '%a lesson''s waiting update%' AND wait_event = 'transactionid'`)[0]!.n === 0) {
            assert.equal(ended, false, 'the update ended before it waited on the lock');
            await new Promise((resolve) => setTimeout(resolve, 5));
        }
        await new Promise((resolve) => setTimeout(resolve, 200));
        assert.equal(reached, false, 'the statement waits on the lock: not run, nextHeld unresolved');
        await holder`COMMIT`;
        committed = true;
        await reachedBy(held, update, 'its Sync held once the lock went');
        relay.hold(false);
        relay.release();
        await update;
        assert.deepEqual((await h.scratch.sql<Array<{ n: number }>>`SELECT n FROM core.lesson_run`).map((row) => row.n), [2]);
    } finally {
        if (!committed) await holder`ROLLBACK`;
        relay.hold(false);
        relay.release();
    }
});

/** The driver's own option, which its types leave out: a text with no value sent as a simple Query, or as its Parse, Execute and Sync. */
const sentAs = (simple: boolean) => ({ simple }) as postgres.UnsafeQueryOptions & { readonly simple: boolean };

/**
 * The driver's client of a relay before the harness's database, holding the Sync of `held`, its session open; `send` sends an earlier
 * statement and the one held at once, neither awaited.
 */
async function pipelined(t: { after: (fn: () => Promise<void>) => void }, held: string) {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${h.scratch.name}`;
    const relay = await heldRelay(url.toString(), { holdingSync: held });
    const client = postgres(relay.url, { max: 1, prepare: false, fetch_types: false, onnotice: () => {} });
    t.after(async () => { relay.release(); await client.end({ timeout: 5 }); await relay.close(); });
    await client`SELECT 1`;
    relay.hold(true);
    const send = (before: 'a Sync' | 'a Query') => Promise.all([
        client.unsafe('SELECT pg_catalog.pg_sleep(0.1)', [], sentAs(before === 'a Query')).execute(),
        client.unsafe(`UPDATE core.lesson_pipelined SET n = n + 1 /* ${held} */`, [], sentAs(false)).execute(),
    ]);
    return { relay, send };
}

// @lesson -- red with a statement held behind another its session has not had answered (heldRelay.ts, holdingSync): the server answers the
// other first, and its answer is read as the held statement's run -- nextHeld resolves while that statement waits on a lock, behind a Sync
// or a Query of the same session.
test('a statement sent behind another its session has not had answered, behind its Sync or its Query, is refused its hold and named: nextHeld rejects, never resolved by the other\'s answer', { timeout: 60_000 }, async (t) => {
    await h.scratch.sql`CREATE TABLE core.lesson_pipelined (n pg_catalog.int4)`;
    await h.scratch.sql`INSERT INTO core.lesson_pipelined VALUES (0)`;
    // The hold asked for before the statements are sent, and once they have run: each told of the refusal, within a bound.
    const told = (asked: Promise<void>) => within(asked.then(() => 'held', (refused: Error) => refused.message), 5_000, 'neither held nor refused');
    for (const [before, when] of [['a Sync', 'before'], ['a Query', 'after']] as const) {
        const held = `a lesson's update behind ${before}`;
        const { relay, send } = await pipelined(t, held);
        const early = when === 'before' ? told(relay.nextHeld()) : null;
        const done = send(before);
        const answer = await (early ?? within(done.then(() => told(relay.nextHeld())), 5_000, 'its statement held, never run'));
        assert.ok(answer.includes(held) && /behind another the server has not answered/.test(answer), `${before}, asked ${when}: ${answer}`);
        await done;
    }
    assert.deepEqual((await h.scratch.sql<Array<{ n: number }>>`SELECT n FROM core.lesson_pipelined`).map((row) => row.n), [2], 'each statement run as it came');
});

/** A protocol's message: its type, its length, its body. */
const message = (type: string, ...body: Buffer[]) => {
    const head = Buffer.alloc(5);
    head.write(type, 0, 'latin1');
    head.writeInt32BE(4 + Buffer.concat(body).length, 1);
    return Buffer.concat([head, ...body]);
};
const text = (value: string) => Buffer.from(`${value}\0`, 'utf8');
const words = (...values: number[]) => Buffer.concat(values.map((value) => { const b = Buffer.alloc(2); b.writeInt16BE(value); return b; }));

// @lesson -- red with a statement held behind an Execute of its own batch (heldRelay.ts, holdingSync): two statements before one Sync, the
// server answers the first first, as a driver that batches statements sends them. A server that speaks the protocol's least stands for it.
test('a statement sent behind an Execute of its own batch is refused its hold and named: nextHeld rejects, never resolved by the other\'s answer', { timeout: 60_000 }, async (t) => {
    // Its answers may come after the lesson has closed the relay: no failure of the lesson's.
    const server = createServer((socket) => {
        let pending = Buffer.alloc(0);
        let started = false;
        socket.on('error', () => {});
        socket.on('data', (chunk: Buffer) => {
            pending = Buffer.concat([pending, chunk]);
            for (;;) {
                const length = started ? 1 + (pending.length >= 5 ? pending.readInt32BE(1) : Infinity) : (pending.length >= 4 ? pending.readInt32BE(0) : Infinity);
                if (pending.length < length) return;
                const type = started ? String.fromCharCode(pending[0]!) : '';
                pending = pending.subarray(length);
                if (!started) socket.write(Buffer.concat([message('R', Buffer.alloc(4)), message('Z', Buffer.from('I'))]));
                started = true;
                if (type === 'E') socket.write(message('C', text('UPDATE 1')));
                if (type === 'S') socket.write(message('Z', Buffer.from('I')));
            }
        });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const relay = await heldRelay(`postgres://lesson@127.0.0.1:${(server.address() as AddressInfo).port}/lesson`, { holdingSync: 'a lesson\'s second statement' });
    const socket = connect(Number(new URL(relay.url).port), '127.0.0.1').on('error', () => {});
    t.after(async () => { socket.destroy(); await relay.close(); await new Promise((resolve) => server.close(resolve)); });
    await new Promise((resolve) => socket.once('connect', resolve));
    const ready = new Promise((resolve) => socket.once('data', resolve));
    const startup = Buffer.concat([Buffer.from([0, 3, 0, 0]), text('user'), text('lesson'), Buffer.from([0])]);
    const length = Buffer.alloc(4);
    length.writeInt32BE(4 + startup.length);
    socket.write(Buffer.concat([length, startup]));
    await ready;
    relay.hold(true);
    const reached = relay.nextHeld();
    const statement = (query: string) => [message('P', text(''), text(query), words(0)), message('B', text(''), text(''), words(0, 0, 0)), message('E', text(''), Buffer.alloc(4))];
    socket.write(Buffer.concat([...statement('UPDATE a SET n = 1 /* a lesson\'s first statement */'), ...statement('UPDATE a SET n = 2 /* a lesson\'s second statement */'), message('S')]));
    const answer = await within(reached.then(() => 'held', (refused: Error) => refused.message), 5_000, 'neither held nor refused');
    assert.ok(answer.includes('a lesson\'s second statement') && /behind another the server has not answered/.test(answer), answer);
});

test('both relays forward replies without waiting for a delayed acknowledgement', async (t) => {
    const ports = new Set([h.log.url, h.relay!.url].map((url) => Number(new URL(url).port)));
    const enable = Socket.prototype.setNoDelay;
    t.mock.method(Socket.prototype, 'setNoDelay', function (this: Socket, yes = true) {
        if (yes && this.localPort !== undefined) ports.delete(this.localPort);
        return enable.call(this, yes);
    });
    const connection = postgres(h.relay!.url, { max: 1, onnotice: () => {} });
    try {
        await connection`select 1`;
        assert.equal(ports.size, 0);
    } finally { await connection.end(); }
});
