// The child of a test of the product's client (services/core/src/repositories/statementPolicy.test.ts): a transaction whose session
// the server ends, in a process of its own with no handler of what is uncaught -- the core process has none --, so that a write of the
// driver's on the closed socket, which throws from an Immediate, would end it, whereas such a transaction is to reject, its process going
// on. Its mode, argv[2]: terminate, its backend ended under a statement waiting on the child's row
// (57P01); idle, its second statement held by a relay past a second's idle bound (25P03); between, ended between two statements;
// continue and swallow, ended under a statement whose failure its code catches, asking on or settling; savepoint, under a savepoint's
// statement; ordinary, a statement refused (22012), its session alive, the connection going on; lookalike, its code throwing what looks
// like its session's end, its session alive, rejected with no wait for an end. It prints a JSON line for the transaction's end, one for
// the client's next statement and its pool, and `alive` once the event loop has turned past the driver's writes; it needs DATABASE_URL.

import { sql } from 'drizzle-orm';
import { heldWaiters } from './waits.ts';
import { connectDatabase } from '../../../../../packages/db/src/index.ts';
import { heldRelay, type HeldRelay } from './heldRelay.ts';
import { createScratchDatabase, maintenanceUrl } from './scratchDatabase.ts';

const mode = process.argv[2];
const say = (event: string, data: Record<string, unknown> = {}) => process.stdout.write(`${JSON.stringify({ event, ...data })}\n`);

/** The first code a failure or a cause under it carries. */
function codeOf(failure: unknown): string | null {
    for (let at: unknown = failure, depth = 0; at !== null && typeof at === 'object' && depth < 8; at = (at as { cause?: unknown }).cause, depth++) {
        const code = (at as { code?: unknown }).code;
        if (typeof code === 'string') return code;
    }
    return null;
}

const ended = (settling: Promise<unknown>) => settling.then(() => ({ settled: 'resolved' }), (failure: unknown) => ({ settled: 'rejected', code: codeOf(failure) }));

/** Resolves once `holds` holds, polled between turns of the event loop; the parent bounds the child. */
async function until(holds: () => Promise<boolean>): Promise<void> {
    while (!(await holds())) await new Promise((resolve) => setTimeout(resolve, 5));
}

const s = await createScratchDatabase({ install: false });
// Named first, for the parent to drop should the driver end this process before it drops its database.
say('database', { name: s.name });
await s.sql`CREATE TABLE public.held_rows (id integer PRIMARY KEY)`;
await s.sql`INSERT INTO public.held_rows VALUES (1)`;
const url = new URL(maintenanceUrl());
url.pathname = `/${s.name}`;
let relay: HeldRelay | null = null;
const client = mode === 'idle'
    ? connectDatabase((relay = await heldRelay(url.toString(), { holding: 'cancel', holdingText: 'held by the relay' })).url, { max: 1 })
    : connectDatabase(url.toString(), { max: 1 });

let backend: number | null = null;
if (mode === 'terminate' || mode === 'continue' || mode === 'swallow' || mode === 'savepoint') {
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let taken!: () => void;
    const lockTaken = new Promise<void>((resolve) => { taken = resolve; });
    const holder = s.sql.begin(async (tx) => {
        await tx`SELECT 1 FROM public.held_rows WHERE id = 1 FOR UPDATE`;
        taken();
        await released;
    });
    await lockTaken;
    const settling = ended(client.db.transaction(async (tx) => {
        if (mode === 'terminate') {
            await tx.execute(sql`SELECT 1 FROM public.held_rows WHERE id = ${1} FOR UPDATE`);
            return;
        }
        if (mode === 'savepoint') {
            await tx.transaction(async (inner) => { await inner.execute(sql`SELECT 1 FROM public.held_rows WHERE id = ${1} FOR UPDATE`); });
            return;
        }
        try {
            await tx.execute(sql`SELECT 1 FROM public.held_rows WHERE id = ${1} FOR UPDATE`);
        } catch {
            if (mode === 'swallow') return 'its own value';
            await tx.execute(sql`SELECT 2 AS next`);
        }
    }));
    let waiting: number | null = null;
    await until(async () => {
        const rows = await heldWaiters(s.sql, s.name);
        waiting = rows.length === 1 ? rows[0].pid : null;
        return waiting !== null;
    });
    await s.sql`SELECT pg_catalog.pg_terminate_backend(${waiting})`;
    say('transaction', await settling);
    release();
    await holder;
} else if (mode === 'idle') {
    await client.db.execute(sql.raw('SET idle_in_transaction_session_timeout = \'1s\''));
    relay!.hold(true);
    const held = relay!.nextHeld();
    const settling = ended(client.db.transaction(async (tx) => {
        await tx.execute(sql`SELECT 1 AS first`);
        await tx.execute(sql.raw('SELECT \'held by the relay\' AS second'));
    }));
    await held;
    say('transaction', await settling);
    relay!.hold(false);
} else if (mode === 'between') {
    let go!: () => void;
    const going = new Promise<void>((resolve) => { go = resolve; });
    let ran!: (pid: number) => void;
    const first = new Promise<number>((resolve) => { ran = resolve; });
    const settling = ended(client.db.transaction(async (tx) => {
        const [{ pid }] = await tx.execute<{ pid: number }>(sql`SELECT pg_catalog.pg_backend_pid() AS pid`);
        ran(pid);
        await going;
        await tx.execute(sql`SELECT 2 AS second`);
    }));
    await s.sql`SELECT pg_catalog.pg_terminate_backend(${await first})`;
    // The transaction ends once the client hears its session end; its code then asks its second statement.
    say('transaction', await settling);
    go();
} else if (mode === 'ordinary') {
    const settling = ended(client.db.transaction(async (tx) => {
        [{ pid: backend }] = await tx.execute<{ pid: number }>(sql`SELECT pg_catalog.pg_backend_pid() AS pid`);
        await tx.execute(sql`SELECT 1 / ${0} AS refused`);
    }));
    say('transaction', await settling);
} else if (mode === 'lookalike') {
    const settling = ended(client.db.transaction(async (tx) => {
        await tx.execute(sql`SELECT 1 AS first`);
        throw Object.assign(new Error('a failure of its own that reads as the session\'s end'), { code: 'CONNECTION_CLOSED' });
    }));
    say('transaction', await settling);
} else {
    throw new Error(`no such mode: ${mode}`);
}

const next = await client.db.execute<{ pid: number }>(sql`SELECT pg_catalog.pg_backend_pid() AS pid`)
    .then(([row]) => ({ ok: true, sameBackend: backend === null ? null : row.pid === backend }), (failure: unknown) => ({ ok: false, code: codeOf(failure) }));
say('next', { ...next, pool: client.connections() });
for (let turn = 0; turn < 20; turn++) await new Promise((resolve) => setImmediate(resolve));
say('alive');
await client.close();
await relay?.close();
await s.drop();
