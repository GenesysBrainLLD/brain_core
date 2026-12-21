// The product's client compiles no plan (packages/db/src/index.ts, startupParameters): every connection a core process opens -- the
// pool's, a request's, the maintenance's beside them (process/settings.ts) and a listening's -- starts with `jit` off, as its own
// backend reports at its login, and a database URL that would set it otherwise is refused before any connection opens. Needs a server.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import postgres from 'postgres';
import { sql } from 'drizzle-orm';
import { StatementPolicyError, connectDatabase } from '../../../../packages/db/src/index.ts';
import { connectMaintenance, connectPool } from '../process/settings.ts';
import { createScratchDatabase, maintenanceUrl } from './testing/scratchDatabase.ts';

type Backend = { pid: number; jit: string };

// @lesson -- red with `jit` left to the server on any one of them (packages/db/src/index.ts, startupParameters, and the listening's
// own options), or set by a URL (GUARDED): a server built with LLVM compiles, at each run however short, every statement the planner
// estimates past 100,000, inlining and optimizing it past 500,000: a graph's traversal with a period, estimated at 751,741 on the
// crossing rows (testing/readRuleCrossing.ts), at each of its runs. The listening runs no statement: a login trigger reads each
// backend's own setting.
test('@lesson every connection a process opens compiles no plan, the pool\'s, a request\'s, the maintenance\'s and a listening\'s, each its own backend; a URL that would compile them is refused, in any case', async () => {
    const scratch = await createScratchDatabase({ install: false });
    try {
        // The database's own default is on: a connection that leaves `jit` to the server reads on.
        await scratch.sql.unsafe(`ALTER DATABASE "${scratch.name}" SET jit = on;
            CREATE TABLE public.logins (pid integer NOT NULL, jit text NOT NULL);
            CREATE FUNCTION public.record_login() RETURNS event_trigger LANGUAGE plpgsql AS $$
                BEGIN INSERT INTO public.logins VALUES (pg_catalog.pg_backend_pid(), pg_catalog.current_setting('jit')); END $$;
            CREATE EVENT TRIGGER record_login ON login EXECUTE FUNCTION public.record_login()`);
        const url = new URL(maintenanceUrl());
        url.pathname = `/${scratch.name}`;
        const database = { url: url.toString(), max: 3 };
        const pool = connectPool(database);
        const maintenance = connectMaintenance(database);
        const plain = postgres(url.toString(), { max: 1, onnotice: () => {} });
        try {
            await pool.listen('lesson', { onNotify: () => {}, onListen: () => {} });
            const setting = sql`SELECT pg_backend_pid() AS pid, current_setting('jit') AS jit`;
            // At once: no connection is handed back before its statement has its answer, so the pool opens one for each.
            const [[pooled], [beside], [request], [upkeep]] = await Promise.all([
                pool.db.execute<Backend>(setting),
                pool.db.execute<Backend>(setting),
                pool.forRequest(new AbortController().signal).execute<Backend>(setting),
                maintenance.db.execute<Backend>(setting),
            ]);
            const [control] = await plain<Backend[]>`SELECT pg_backend_pid() AS pid, current_setting('jit') AS jit`;
            const listeners = await scratch.sql<Array<{ pid: number }>>`
                SELECT pid FROM pg_stat_activity WHERE datname = current_database() AND starts_with(query, 'LISTEN ')`;
            assert.equal(listeners.length, 1, 'one backend listens');
            const backends = {
                pool: pooled!.pid, beside: beside!.pid, request: request!.pid, maintenance: upkeep!.pid, listening: listeners[0]!.pid,
            };
            assert.equal(new Set(Object.values(backends)).size, 5, 'each connection its own backend');
            const logins = await scratch.sql<Backend[]>`SELECT pid, jit FROM public.logins`;
            const atLogin = (pid: number) => logins.filter((login) => login.pid === pid).map((login) => login.jit);
            assert.deepEqual(
                { pool: atLogin(backends.pool), beside: atLogin(backends.beside), request: atLogin(backends.request),
                    maintenance: atLogin(backends.maintenance), listening: atLogin(backends.listening) },
                { pool: ['off'], beside: ['off'], request: ['off'], maintenance: ['off'], listening: ['off'] });
            assert.deepEqual(
                { pool: pooled!.jit, beside: beside!.jit, request: request!.jit, maintenance: upkeep!.jit },
                { pool: 'off', beside: 'off', request: 'off', maintenance: 'off' });
            // The control: a client that sets nothing reads the database's default, at its login and in its statement.
            assert.deepEqual({ login: atLogin(control!.pid), statement: control!.jit }, { login: ['on'], statement: 'on' });
        } finally {
            await Promise.all([pool.close(), maintenance.close(), plain.end({ timeout: 5 })]);
        }
    } finally {
        await scratch.drop();
    }
    for (const [name, value] of [['jit', 'on'], ['JIT', 'off'], ['Jit', 'on']]) {
        const named = new URL(maintenanceUrl());
        named.searchParams.set(name, value);
        assert.throws(() => connectDatabase(named.toString()), (error: unknown) => error instanceof StatementPolicyError && error.message.includes(name), name);
    }
    // The client's own value, spelt as it spells it, changes nothing: admitted.
    const own = new URL(maintenanceUrl());
    own.searchParams.set('jit', 'off');
    const admitted = connectDatabase(own.toString());
    await admitted.close();
});
