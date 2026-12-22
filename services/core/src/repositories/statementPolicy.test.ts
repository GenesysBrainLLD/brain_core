// How the product's client runs its statements (packages/db/src/index.ts), against a live Postgres: its policy's startup parameters, a URL that would
// replace one refused, and its prepared statements; the server's own bounds, on a statement, on a lock's wait and on a session idle in a transaction,
// whose end lets the queue's recovery take back a job whose COMMIT the network holds, and leaves the process alive; a request's statements ended
// with it -- one waiting on a held lock cancelled on the server, one waiting for a connection never sent, none sent after --, and its connection
// closed, so that neither its cancel nor its statement reaches another request's, where a request that ends as it should hands its connection back
// at no round trip more; a statement that opens a transaction refused; a serialization failure and a deadlock sent once more and no more.
//
// The waits are provoked, a lock held by this suite or a connection held at a relay, never a sleep's; and each is bounded, ended with its test
// when the test runs out of time. Needs a server: DATABASE_URL, or the pinned one (testing/scratchDatabase.ts), as the other suites here.

import { after, before, test, type TestContext } from 'node:test';
import { heldWaiters, heldWaits, waitsOf } from './testing/waits.ts';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import postgres from 'postgres';
import {
    REQUEST_TIME_LEFT, SERVICE_SEARCH_PATH, STATEMENT_POLICY, StatementPolicyError, cancelHolding, connectDatabase, startupParameters, type DatabaseHandle,
} from '../../../../packages/db/src/index.ts';
import { claimIngestJobsCounting, recoverIngestJobStages, succeedInTransaction, type ClaimedStageJob } from './ingestJobs.ts';
import { enqueueIngestJob, firstStageOf } from './testing/maskedJob.ts';
import { errorChain } from './postgresError.ts';
import { heldRelay } from './testing/heldRelay.ts';
import { SCRATCH_PREFIX, createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';

let s: ScratchDatabase;
before(async () => {
    s = await createScratchDatabase();
    // A table of this suite's, and functions that fail as the server fails a statement it cannot serialize or that a
    // deadlock chose: a sequence counts their calls, since nothing a failed statement wrote survives it.
    await s.sql.unsafe(`
        CREATE TABLE public.written (n int);
        CREATE TABLE public.other (n int);
        CREATE SEQUENCE public.calls;
        CREATE FUNCTION public.refused_once(code text) RETURNS bigint LANGUAGE plpgsql AS $$
        DECLARE n bigint := nextval('public.calls');
        BEGIN
            IF n = 1 THEN RAISE EXCEPTION 'refused once' USING ERRCODE = code; END IF;
            RETURN n;
        END $$;
        CREATE FUNCTION public.refused_always(code text) RETURNS bigint LANGUAGE plpgsql AS $$
        BEGIN
            PERFORM nextval('public.calls');
            RAISE EXCEPTION 'refused' USING ERRCODE = code;
        END $$;`);
});
after(async () => { await s?.drop(); });

const url = () => {
    const u = new URL(maintenanceUrl());
    u.pathname = `/${s.name}`;
    return u.toString();
};

/**
 * The product's client on the scratch database, closed when `t` ends -- the body's end, or the test's running out of time
 * with the body still waiting on the client, whose connections would otherwise keep the file's process alive.
 */
async function withProduct<T>(t: TestContext, options: Parameters<typeof connectDatabase>[1], body: (handle: DatabaseHandle) => Promise<T>): Promise<T> {
    const handle = connectDatabase(url(), options);
    t.after(() => handle.close());
    return await body(handle);
}

/** The backends of the scratch database waiting on a lock, once `n` of them are; a bounded wait on the server's word. */
async function waitingOnLock(t: TestContext, n: number): Promise<number[]> {
    for (const deadline = Date.now() + 5_000; ;) {
        const rows = await heldWaiters(s.sql, s.name);
        if (rows.length === n) return rows.map((r) => r.pid);
        if (Date.now() > deadline || t.signal.aborted) assert.fail(`${rows.length} backends of ${s.name} waited on a lock the lesson holds, not ${n}`);
        await new Promise((r) => setTimeout(r, 10));
    }
}

/** Resolves once none of `pids` waits on a backend and no backend waits on one of them, whatever its name; bounded as waitingOnLock is. */
async function waitingOnNone(t: TestContext, pids: readonly number[], what: string): Promise<void> {
    for (const deadline = Date.now() + 5_000; ;) {
        const waits = await waitsOf(s.sql, pids);
        if (waits.length === 0) return;
        if (Date.now() > deadline || t.signal.aborted) assert.fail(`${what}: ${JSON.stringify(waits)}`);
        await new Promise((r) => setTimeout(r, 10));
    }
}

/**
 * Resolves 'lock' once a backend of the scratch database waits on a lock, or 'stopped' once `stop` aborts: a watch on the
 * server's word that a suite ends when the other event it races has come. Bounded as waitingOnLock is.
 */
async function aLockWaiter(t: TestContext, stop: AbortSignal): Promise<'lock' | 'stopped'> {
    for (const deadline = Date.now() + 5_000; !stop.aborted;) {
        if (await heldWaits(s.sql, s.name) > 0) return 'lock';
        if (Date.now() > deadline || t.signal.aborted) assert.fail(`no backend of ${s.name} waited on a lock, and the event it was raced with did not come`);
        await new Promise((r) => setTimeout(r, 10));
    }
    return 'stopped';
}

/**
 * Runs `body` while this suite holds an ACCESS EXCLUSIVE lock on `table`, released when `release` is called, when the body ends, or when the
 * test runs out of time, so that a statement a timed-out test left waiting on the lock ends, and the file's process with it, which a lock held
 * for ever would keep alive. The body is handed the holder's pid.
 */
async function holdingTheLock(t: TestContext, body: (release: () => void, holder: number) => Promise<void>, table = 'public.written'): Promise<void> {
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    t.signal.addEventListener('abort', () => release(), { once: true });
    let taken!: (pid: number) => void;
    const lockTaken = new Promise<number>((resolve) => { taken = resolve; });
    const holder = s.sql.begin(async (tx) => {
        await tx.unsafe(`LOCK TABLE ${table} IN ACCESS EXCLUSIVE MODE`);
        taken((await tx<Array<{ pid: number }>>`SELECT pg_catalog.pg_backend_pid() AS pid`)[0]!.pid);
        await released;
    });
    const pid = await Promise.race([lockTaken, holder.then(() => { throw new Error(`the lock on ${table} ended before it was held`); })]);
    try {
        await body(release, pid);
    } finally {
        release();
        await holder;
    }
}

/** `promise`, or a rejection once the test runs out of time: an await on an event that never comes ends with its test. */
function bounded<T>(t: TestContext, promise: Promise<T>, what: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const ended = () => reject(new Error(`the test ran out of time waiting for ${what}`));
        if (t.signal.aborted) ended();
        t.signal.addEventListener('abort', ended, { once: true });
        promise.then(resolve, reject).finally(() => t.signal.removeEventListener('abort', ended));
    });
}

/**
 * Polls `holds` every 5 ms until it holds, or rejects once the test runs out of time: the loop ends with its test, for one left polling keeps the
 * file's process alive.
 */
async function until(t: TestContext, holds: () => boolean, what: string): Promise<void> {
    while (!holds()) {
        if (t.signal.aborted) throw new Error(`the test ran out of time waiting for ${what}`);
        await new Promise((r) => setTimeout(r, 5));
    }
}

/** The backend a client's statements run on, as the server names it. */
async function backendOf(client: DatabaseHandle['db']): Promise<number> {
    const [{ pid }] = await client.execute<{ pid: number }>(sql`SELECT pg_backend_pid() AS pid`);
    return pid;
}

/**
 * A statement of Drizzle's, started now: Drizzle's query is lazy, sent when it is awaited, so one the suite does not await
 * at once is started by this, its rejection held until the suite reads it.
 */
function started<T>(query: PromiseLike<T>): Promise<T> {
    const running = Promise.resolve().then(() => query);
    running.catch(() => {});
    return running;
}

/** A test that waits on the server fails, rather than hangs, when the wait never ends. */
const WAITS = { timeout: 20_000 };

/** The code of what ended a statement: Drizzle wraps the driver's error, which carries it, as its cause. */
const codeOf = (error: unknown) => {
    for (const e of errorChain(error)) if (typeof e.code === 'string') return e.code;
    return undefined;
};

// ------------------------------------------------------------------------------------------------- the policy

/**
 * What a client's connection runs under: its path, its plan, its statements' bound, its check of the client and its bound
 * on a session idle in a transaction, as the server reports them.
 */
async function settingsOf(client: DatabaseHandle['db']): Promise<[string, string, string, string, string]> {
    const [row] = await client.execute<{ path: string; mode: string; timeout: string; check: string; idle: string }>(sql`SELECT current_setting('search_path') AS path,
        current_setting('plan_cache_mode') AS mode, current_setting('statement_timeout') AS timeout,
        current_setting('client_connection_check_interval') AS check, current_setting('idle_in_transaction_session_timeout') AS idle`);
    return [row.path, row.mode, row.timeout, row.check, row.idle];
}

test('the policy\'s startup parameters reach every connection, and a policy out of its bounds is refused at construction', WAITS, async (t) => {
    assert.deepEqual(STATEMENT_POLICY, {
        prepare: false, planCacheMode: 'force_custom_plan', statementTimeoutMs: 20_000, lockTimeoutMs: null, clientConnectionCheckIntervalMs: 1_000, idleInTransactionSessionTimeoutMs: 60_000,
        tcpKeepalivesIdleSeconds: 60, tcpKeepalivesIntervalSeconds: 10, tcpKeepalivesCount: 6, endedStatementBoundMs: 500,
    });
    // The bound on an ended statement is its own whatever the statement's bounds: what a request's end waits, never the server's.
    assert.deepEqual([{ statementTimeoutMs: 1_500, clientConnectionCheckIntervalMs: 250 }, { statementTimeoutMs: null, clientConnectionCheckIntervalMs: null }, { endedStatementBoundMs: 7 }]
        .map((statements) => connectDatabase(url(), { statements })).map((handle) => { void handle.close(); return handle.statements.endedStatementBoundMs; }), [500, 500, 7]);
    assert.equal(SERVICE_SEARCH_PATH, 'pg_catalog, pg_temp', 'the catalog first, and pg_temp last, so that it is searched last for a table or a type');
    await withProduct(t, {}, async ({ db, forRequest }) => {
        for (const client of [db, forRequest(new AbortController().signal)]) {
            assert.deepEqual(await settingsOf(client), [SERVICE_SEARCH_PATH, 'force_custom_plan', '20s', '1s', '1min']);
        }
    });
    await withProduct(t, { statements: { planCacheMode: 'auto', statementTimeoutMs: 1_500, clientConnectionCheckIntervalMs: 250, idleInTransactionSessionTimeoutMs: 2_500 } },
        async ({ db, forRequest }) => {
            for (const client of [db, forRequest(new AbortController().signal)]) {
                assert.deepEqual(await settingsOf(client), [SERVICE_SEARCH_PATH, 'auto', '1500ms', '250ms', '2500ms']);
            }
        });
    // No bound, no check of the client's and no bound on a session idle in a transaction: the server's, 0 for each on a
    // cluster initdb made.
    await withProduct(t, { statements: { statementTimeoutMs: null, clientConnectionCheckIntervalMs: null, idleInTransactionSessionTimeoutMs: null } }, async ({ db }) => {
        assert.deepEqual(await settingsOf(db), [SERVICE_SEARCH_PATH, 'force_custom_plan', '0', '0', '0']);
    });
    for (const statements of [{ planCacheMode: 'force_generic_plan' }, { statementTimeoutMs: 0 }, { statementTimeoutMs: 1.5 }, { prepare: 'yes' },
        { clientConnectionCheckIntervalMs: 0 }, { clientConnectionCheckIntervalMs: 2.5 }, { clientConnectionCheckIntervalMs: 2 ** 31 },
        { idleInTransactionSessionTimeoutMs: 0 }, { idleInTransactionSessionTimeoutMs: 2.5 }, { idleInTransactionSessionTimeoutMs: 2 ** 31 },
        { idleInTransactionSessionTimeoutMs: '60s' },
        { tcpKeepalivesIdleSeconds: 0 }, { tcpKeepalivesIdleSeconds: 32_768 }, { tcpKeepalivesIdleSeconds: 1.5 }, { tcpKeepalivesIdleSeconds: '60' },
        { tcpKeepalivesIntervalSeconds: 0 }, { tcpKeepalivesIntervalSeconds: 32_768 }, { tcpKeepalivesCount: 0 }, { tcpKeepalivesCount: 128 },
        { tcpKeepalivesCount: 6.5 }, { endedStatementBoundMs: 0 }, { endedStatementBoundMs: 2.5 }, { endedStatementBoundMs: 2 ** 31 }]) {
        assert.throws(() => connectDatabase(url(), { statements: statements as never }), StatementPolicyError, JSON.stringify(statements));
    }
});

// @lesson -- red with the lock bound sent as no startup parameter (packages/db/src/index.ts, startupParameters): a client given one waits
// for a lock as long as its statement's bound; red with it out of the guarded names (GUARDED): a URL sets the lock bound of every client, a
// request's among them, whose deadline alone ends a wait; and red with its value unchecked (policyOf): one the server refuses, taken.
test('a policy\'s bound on a lock reaches every connection as lock_timeout, none unless given; a lock held past it ends the wait, 55P03; a URL that would set it is refused, and a bound out of its range at construction', WAITS, async (t) => {
    const lockBoundOf = async (client: DatabaseHandle['db']) => (await client.execute<{ bound: string }>(sql`SELECT current_setting('lock_timeout') AS bound`))[0]!.bound;
    await withProduct(t, {}, async ({ db, forRequest }) => {
        for (const client of [db, forRequest(new AbortController().signal)]) assert.equal(await lockBoundOf(client), '0', 'none: a request\'s deadline ends a wait on a lock');
    });
    await withProduct(t, { max: 1, statements: { lockTimeoutMs: 250 } }, async ({ db }) => {
        assert.equal(await lockBoundOf(db), '250ms');
        const holder = await s.sql.reserve();
        try {
            await holder`BEGIN`;
            await holder`LOCK TABLE public.other IN ACCESS EXCLUSIVE MODE`;
            const started = performance.now();
            await assert.rejects(db.execute(sql`SELECT pg_catalog.count(*) FROM public.other`), (error: unknown) => codeOf(error) === '55P03', 'ended lock_not_available');
            assert.ok(performance.now() - started >= 250, 'after its bound');
        } finally {
            await holder`ROLLBACK`;
            holder.release();
        }
    });
    for (const query of ['lock_timeout=0', 'Lock_Timeout=250', `options=${encodeURIComponent('-c lock_timeout=0')}`]) {
        const named = new URL(url());
        named.search = query;
        assert.throws(() => connectDatabase(named.toString()), StatementPolicyError, query);
        assert.throws(() => connectDatabase(named.toString(), { statements: { lockTimeoutMs: 250 } }), StatementPolicyError, query);
    }
    for (const lockTimeoutMs of [0, 2.5, 2 ** 31, '5s']) {
        assert.throws(() => connectDatabase(url(), { statements: { lockTimeoutMs } as never }), StatementPolicyError, String(lockTimeoutMs));
    }
});

test('a database URL that names a parameter the client sets, in any case, or holds a NUL anywhere, is refused before any connection opens', WAITS, async (t) => {
    // Each in any case: the server reads most names in any case, and the last of a name wins. The three the driver sets
    // itself, the role, and the options string, through which -c sets any of them.
    for (const [name, value] of [['search_path', 'public'], ['default_transaction_isolation', 'serializable'], ['Default_Transaction_Isolation', 'repeatable read'], ['plan_cache_mode', 'auto'], ['statement_timeout', '0'], ['SEARCH_PATH', 'public'],
        ['Plan_Cache_Mode', 'force_generic_plan'], ['STATEMENT_TIMEOUT', '0'], ['client_connection_check_interval', '0'],
        ['Client_Connection_Check_Interval', '60000'], ['client_encoding', 'LATIN1'], ['user', 'postgres'], ['Database', 'postgres'],
        ['role', 'postgres'], ['session_authorization', 'postgres'], ['options', '-c search_path=public']]) {
        const named = new URL(url());
        named.searchParams.set(name, value);
        assert.throws(() => connectDatabase(named.toString()), (error: unknown) => error instanceof StatementPolicyError && error.message.includes(name), name);
    }
    // The statements' bound and the check of the client, even when the policy sets none: the server's own then, never the URL's.
    const bounded = new URL(url());
    bounded.searchParams.set('statement_timeout', '50');
    assert.throws(() => connectDatabase(bounded.toString(), { statements: { statementTimeoutMs: null } }), StatementPolicyError);
    const checked = new URL(url());
    checked.searchParams.set('client_connection_check_interval', '50');
    assert.throws(() => connectDatabase(checked.toString(), { statements: { clientConnectionCheckIntervalMs: null } }), StatementPolicyError);
    // A NUL ends a pair of the startup message: in a name or a value the guard does not read, it would make pairs of its own.
    const NUL = String.fromCharCode(0);
    for (const [name, value] of [['DateStyle', `ISO${NUL}search_path${NUL}public`], [`DateStyle${NUL}ISO${NUL}search_path`, 'public']]) {
        const smuggled = new URL(url());
        smuggled.searchParams.set(name, value);
        assert.throws(() => connectDatabase(smuggled.toString()), StatementPolicyError, JSON.stringify(name));
    }
    const userWithNul = new URL(url());
    userWithNul.username = `postgres${encodeURIComponent(NUL)}role`;
    assert.throws(() => connectDatabase(userWithNul.toString()), /a NUL in its user, its password or its database/);
    // The driver's switches a URL could turn are the client's: preparing, reading the array types, logging statements.
    const switched = new URL(url());
    for (const [name, value] of [['prepare', 'false'], ['fetch_types', 'false'], ['debug', 'true']]) switched.searchParams.set(name, value);
    const handle = connectDatabase(switched.toString(), { max: 1, statements: { prepare: true } });
    t.after(() => handle.close());
    await handle.db.execute(sql`SELECT ${7}::int + 2 AS nine`);
    const named = await handle.db.execute<{ statement: string }>(sql`SELECT statement FROM pg_prepared_statements WHERE statement LIKE ${'%::int + 2 AS nine%'}`);
    assert.equal(named.length, 1, 'the statement was prepared');
    const [row] = await handle.db.execute<{ spaces: unknown }>(sql`SELECT ARRAY['default', 'second']::pg_catalog.text[] AS spaces`);
    assert.deepEqual(row.spaces, ['default', 'second'], 'an array comes back an array');
    assert.equal(handle.statements.prepare, true);
    // A URL that names none of them opens, as the suites' relay's does.
    const plain = new URL(url());
    plain.searchParams.set('application_name', 'a suite');
    const opened = connectDatabase(plain.toString(), { max: 1 });
    t.after(() => opened.close());
    assert.deepEqual(await settingsOf(opened.db), [SERVICE_SEARCH_PATH, 'force_custom_plan', '20s', '1s', '1min']);
});

// The bound on a session idle in a transaction is one of the policy's startup parameters, which a URL may name only as the client spells it and
// with its value (packages/db/src/index.ts, GUARDED).
test('a database URL that would change the bound on a session idle in a transaction is refused however it writes it; one without it, and one with the client\'s own value, open under one minute', WAITS, async (t) => {
    const NAME = 'idle_in_transaction_session_timeout';
    const NUL = String.fromCharCode(0);
    const withQuery = (query: string) => {
        const u = new URL(url());
        u.search = query;
        return u.toString();
    };
    for (const query of [
        `${NAME}=0`,
        // In capitals, and in another case with the client's own value: the server reads the name in any case.
        `${NAME.toUpperCase()}=0`, `Idle_In_Transaction_Session_Timeout=60000`,
        // Percent-encoded, which the driver decodes.
        `%69dle%5Fin%5Ftransaction%5Fsession%5Ftimeout=0`,
        // Twice: the driver keeps the last of a name; and in two cases, two pairs the server reads as one name.
        `${NAME}=60000&${NAME}=0`, `${NAME}=60000&${NAME.toUpperCase()}=0`,
        // Through the options string, and in a pair a NUL makes inside a name or a value the guard does not otherwise read.
        `options=${encodeURIComponent(`-c ${NAME}=0`)}`, `options=${encodeURIComponent(`-c${NAME}=0`)}`,
        `DateStyle=${encodeURIComponent(`ISO${NUL}${NAME}${NUL}0`)}`, `${encodeURIComponent(`DateStyle${NUL}ISO${NUL}${NAME}`)}=0`,
        // The client's minute, written otherwise: another value as the guard compares, whatever the server would read.
        `${NAME}=60s`, `${NAME}=1min`, `${NAME}=60000ms`, `${NAME}=%2060000`,
    ]) {
        assert.throws(() => connectDatabase(withQuery(query)), StatementPolicyError, query);
    }
    // Even when the policy sets none: the server's own then, never the URL's.
    assert.throws(() => connectDatabase(withQuery(`${NAME}=50`), { statements: { idleInTransactionSessionTimeoutMs: null } }), StatementPolicyError);
    // The controls: no such name; the client's own value as the client spells it; and twice, the last of them the client's,
    // which is all the driver sends. Each opens, and its session is under the client's minute.
    for (const query of ['', `${NAME}=60000`, `${NAME}=0&${NAME}=60000`]) {
        const opened = connectDatabase(withQuery(query), { max: 1 });
        t.after(() => opened.close());
        const [shown] = await opened.db.execute<{ idle_in_transaction_session_timeout: string }>(sql`SHOW idle_in_transaction_session_timeout`);
        assert.equal(shown.idle_in_transaction_session_timeout, '1min', query);
    }
});

/**
 * The server's TCP keepalives on a client's connection, as the server reads them off its own socket: the idle time and the
 * interval in seconds, and the count of probes. Over TCP; on a Unix socket the server reads each as 0.
 */
async function keepalivesOf(client: DatabaseHandle['db']): Promise<[string, string, string]> {
    const [row] = await client.execute<{ idle: string; every: string; probes: string }>(sql`SELECT current_setting('tcp_keepalives_idle') AS idle,
        current_setting('tcp_keepalives_interval') AS every, current_setting('tcp_keepalives_count') AS probes`);
    return [row.idle, row.every, row.probes];
}

const NO_KEEPALIVES = { tcpKeepalivesIdleSeconds: null, tcpKeepalivesIntervalSeconds: null, tcpKeepalivesCount: null };

// The server's TCP keepalives are the policy's for the session its bound on a transaction's idleness does not reach -- one the network holds
// between the two round trips of a statement with parameters --, which they alone end once its peer is gone.
test('the server\'s TCP keepalives are the policy\'s on every connection over TCP, read back off its socket; with none, the system\'s own; a value the system refuses fails no login, and the system\'s own is kept', WAITS, async (t) => {
    await withProduct(t, {}, async ({ db, forRequest }) => {
        for (const client of [db, forRequest(new AbortController().signal)]) assert.deepEqual(await keepalivesOf(client), ['60', '10', '6']);
    });
    // The control: a client given none reads its system's own, which the policy's are not; over TCP, each above 0.
    const own = await withProduct(t, { max: 1, statements: NO_KEEPALIVES }, async ({ db }) => keepalivesOf(db));
    t.diagnostic(`the system's own keepalives: idle ${own[0]} s, interval ${own[1]} s, count ${own[2]}`);
    assert.notDeepEqual(own, ['60', '10', '6']);
    assert.ok(own.every((value) => Number(value) > 0), 'over TCP, the system\'s own are read');
    // The bounds the policy holds them to, each taken as it is by this system.
    for (const [idle, interval, count] of [[1, 1, 1], [32_767, 32_767, 127]]) {
        const statements = { tcpKeepalivesIdleSeconds: idle, tcpKeepalivesIntervalSeconds: interval, tcpKeepalivesCount: count };
        await withProduct(t, { max: 1, statements }, async ({ db }) => {
            assert.deepEqual(await keepalivesOf(db), [String(idle), String(interval), String(count)], JSON.stringify(statements));
        });
    }
    // Past what every system takes -- a value the policy refuses, so sent on the driver's own client --: the login goes
    // through, the server logs its refusal and keeps the system's own, and only reading it back tells.
    const refused = postgres(url(), {
        max: 1, onnotice: () => {}, connection: { ...startupParameters(), tcp_keepalives_idle: '2147483647', tcp_keepalives_interval: '2147483647' },
    });
    t.after(() => refused.end({ timeout: 5 }));
    const [kept] = await refused<Array<{ idle: string; every: string }>>`SELECT current_setting('tcp_keepalives_idle') AS idle,
        current_setting('tcp_keepalives_interval') AS every`;
    assert.deepEqual([kept.idle, kept.every], [own[0], own[1]]);
});

test('a database URL that would change a TCP keepalive is refused however it writes it, even when the policy sets none; one without them, and one with the client\'s own values, open under the policy\'s', WAITS, async (t) => {
    const NUL = String.fromCharCode(0);
    const withQuery = (query: string) => {
        const u = new URL(url());
        u.search = query;
        return u.toString();
    };
    for (const [name, own] of [['tcp_keepalives_idle', '60'], ['tcp_keepalives_interval', '10'], ['tcp_keepalives_count', '6']]) {
        for (const query of [
            `${name}=0`,
            // In capitals with the client's own value, and percent-encoded, which the driver decodes.
            `${name.toUpperCase()}=${own}`, `%74${name.slice(1)}=0`,
            // Twice, the last another value; and in two cases, which the server reads as one name.
            `${name}=${own}&${name}=0`, `${name}=${own}&${name.toUpperCase()}=0`,
            // Through the options string, and in a pair a NUL makes inside a value the guard does not otherwise read.
            `options=${encodeURIComponent(`-c ${name}=0`)}`, `DateStyle=${encodeURIComponent(`ISO${NUL}${name}${NUL}0`)}`,
            // The client's own, written otherwise: another value as the guard compares, whatever the server would read.
            `${name}=0${own}`, `${name}=%20${own}`, `${name}=${own}.0`,
        ]) {
            assert.throws(() => connectDatabase(withQuery(query)), StatementPolicyError, query);
        }
        assert.throws(() => connectDatabase(withQuery(`${name}=${own}`), { statements: NO_KEEPALIVES }), StatementPolicyError, `${name}, the policy setting none`);
    }
    // The controls: no such name; the client's own values as the client spells them; and twice, the last of them the
    // client's, which is all the driver sends. Each opens under the policy's keepalives.
    for (const query of ['', 'tcp_keepalives_idle=60&tcp_keepalives_interval=10&tcp_keepalives_count=6', 'tcp_keepalives_count=0&tcp_keepalives_count=6']) {
        const opened = connectDatabase(withQuery(query), { max: 1 });
        t.after(() => opened.close());
        assert.deepEqual(await keepalivesOf(opened.db), ['60', '10', '6'], query);
    }
});

test('the client\'s path searches pg_temp last: a type a session makes there takes no name of a statement\'s', WAITS, async (t) => {
    await withProduct(t, { max: 1 }, async ({ db }) => {
        await db.execute(sql`CREATE DOMAIN pg_temp.text AS pg_catalog.text CHECK (VALUE = 'shadow')`);
        const [row] = await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM unnest(${sql.param(['sku'])}::text[]) AS e`);
        assert.equal(row.n, 1, 'the cast is the catalog\'s, not the session\'s pg_temp.text');
    });
});

test('the statements\' bound is the server\'s own: a statement no request cancels, waiting on a held lock, is ended there with 57014', WAITS, async (t) => {
    await withProduct(t, { statements: { statementTimeoutMs: 100 } }, async ({ db }) => {
        await holdingTheLock(t, async (_release, holder) => {
            await assert.rejects(db.execute(sql`SELECT count(*) FROM public.written`),
                (error: unknown) => codeOf(error) === '57014' && [...errorChain(error)].some((e) => /statement timeout/.test(String((e as { message?: unknown }).message))));
            await waitingOnNone(t, [holder], 'a statement waits on the lock the suite holds');
        });
    });
});

test('a policy that prepares sends each statement with parameters as a named statement of its connection; one that does not, unnamed', WAITS, async (t) => {
    for (const prepare of [true, false]) {
        await withProduct(t, { max: 1, statements: { prepare } }, async ({ db }) => {
            for (let i = 0; i < 3; i++) await db.execute(sql`SELECT ${i}::int + 1 AS n`);
            const named = await db.execute<{ statement: string }>(sql`SELECT statement FROM pg_prepared_statements WHERE statement LIKE ${'%::int + 1 AS n%'}`);
            assert.equal(named.length, prepare ? 1 : 0, `prepare ${prepare}`);
            // Drizzle asks the driver to prepare a statement given a name, and not to prepare any other: the policy's word holds over both.
            await db.select({ m: sql`${7}::int + 3` }).from(sql`pg_catalog.pg_database`).limit(1).prepare('given_a_name').execute();
            const given = await db.execute<{ statement: string }>(sql`SELECT statement FROM pg_prepared_statements WHERE statement LIKE ${'%::int + 3%'}`);
            assert.equal(given.length, prepare ? 1 : 0, `prepare ${prepare}, a statement given a name`);
        });
    }
});

// ------------------------------------------------------------------------------------------------- a session idle in a transaction

const T0 = Date.parse('2026-10-20T10:00:00.000Z');
const at = (ms: number) => new Date(T0 + ms);
let projects = 0;

/**
 * A job of a fresh project's Space, claimed at T0 under a lease that ends a minute later: the job a worker commits -- a write's first
 * stage, its version's, the write's own page held for it.
 */
async function claimedJob(): Promise<ClaimedStageJob> {
    const n = ++projects;
    const [projectId, owner, hex] = [`prj_idle${n}`, `owner-idle${n}`, n.toString(16).padStart(32, '0')];
    await s.sql`INSERT INTO core.users (subject) VALUES (${owner})`;
    const [{ incarnation_id: incarnationId }] = await s.sql<{ incarnation_id: string }[]>`
        INSERT INTO core.projects (project_id, owner_id, project_name)
        VALUES (${projectId}, ${owner}, ${`Project ${n}`}) RETURNING incarnation_id`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${projectId}, 'default', 'Default Space')`;
    await enqueueIngestJob(s.db, {
        jobId: `job_${hex}`, projectId, clusterId: 'default', memoryId: hex, subject: owner, projectIncarnationId: incarnationId,
        request: { source: { type: 'text', content: `masked content ${n}` } },
        idempotencyKeyDigest: hex.padStart(64, '0'), requestFingerprint: hex.padStart(64, 'f'),
    }, at(0));
    const claimed = (await claimIngestJobsCounting(s.db, at(0), 10, at(60_000))).jobs;
    assert.deepEqual(claimed.map((c) => [c.jobId, c.kind]), [[await firstStageOf(s.db, `job_${hex}`), 'stage']], 'the write\'s first stage claimed, and no other');
    return claimed[0];
}

/** What the server says of a backend: its state, or 'gone' once it has left pg_stat_activity. */
async function sessionOf(pid: number): Promise<string> {
    const [row] = await s.sql<{ state: string | null }[]>`SELECT state FROM pg_stat_activity WHERE pid = ${pid}`;
    return row === undefined ? 'gone' : String(row.state);
}

// @lesson -- red with no bound on a session idle in a transaction (packages/db/src/index.ts, startupParameters): the statement's bound and the check
// of the client act only while a statement runs, so a COMMIT the network loses leaves the server's transaction idle in its session, the job's row
// locked, until the TCP keepalives see its client gone, the queue's recovery passing over the job meanwhile.
test('a session idle in a transaction is ended by its server past the policy\'s bound: a commit whose COMMIT the network holds keeps its job from the recovery without the bound, and with it rolls back, the job left to the recovery', WAITS, async (t) => {
    // The product's bound, on a client given no option, inside a transaction: the policy's minute.
    const product = connectDatabase(url());
    t.after(() => product.close());
    const [{ bound }] = await product.db.transaction((tx) => tx.execute<{ bound: string }>(sql`SELECT current_setting('idle_in_transaction_session_timeout') AS bound`));
    assert.equal(bound, '1min', 'the bound of the product\'s sessions');
    // A job's commit: its success written in the transaction under its lease, as the worker's commit writes it, and its
    // COMMIT held at a relay, as a network that drops it would. A minute is too long for a suite: the bound is lowered by
    // a SET of the suite's on the session of the client's one connection, before the transaction -- a URL may not change
    // it, and the policy is given no other value.
    const commitHeld = async (lowered: string) => {
        const job = await claimedJob();
        const relay = await heldRelay(url(), { holding: 'cancel', holdingText: 'commit\0' });
        const client = connectDatabase(relay.url, { max: 1 });
        t.after(async () => {
            relay.hold(false);
            relay.release();
            await client.close();
            await relay.close();
        });
        const show = async () => (await client.db.execute<{ idle_in_transaction_session_timeout: string }>(sql`SHOW idle_in_transaction_session_timeout`))[0]
            .idle_in_transaction_session_timeout;
        assert.equal(await show(), '1min', 'the policy\'s bound, on the session the suite lowers');
        await client.db.execute(sql.raw(`SET idle_in_transaction_session_timeout = '${lowered}'`));
        assert.equal(await show(), lowered);
        const pid = await backendOf(client.db);
        relay.hold(true);
        const held = relay.nextHeld();
        const commit = client.db.transaction((tx) => succeedInTransaction(tx, job, { written: 1 }, at(1)))
            .then(() => 'committed', (error: unknown) => codeOf(error) ?? String(error));
        await bounded(t, held, 'the COMMIT, held at the relay');
        return { job, relay, pid, commit };
    };
    const jobState = async (jobId: string) => {
        const [row] = await s.sql<{ state: string; attempts: number }[]>`SELECT state, attempts FROM core.ingest_jobs WHERE job_id = ${jobId}`;
        return [row.state, row.attempts];
    };
    // Without a bound: the server keeps the transaction idle, the job's row locked, and the recovery past the lease's end
    // passes over it.
    const kept = await commitHeld('0');
    assert.equal(await sessionOf(kept.pid), 'idle in transaction');
    assert.deepEqual(await recoverIngestJobStages(s.db, at(60_001), 10), { requeued: 0, failed: 0, firstStagesFailed: [] }, 'the recovery took a job whose row a transaction holds');
    // Under a bound of a second: the server ends the session, and the client is told -- the server's FATAL, 25P03, or the
    // closed connection, whichever of the two the relay hands on first. The client is told before the backend exits; it
    // leaves the server's list only once its transaction is rolled back and its locks let go (Postgres 17.12:
    // ShutdownPostgres, src/backend/utils/init/postinit.c, runs before pgstat_beshutdown_hook clears the backend's entry,
    // src/backend/utils/activity/backend_status.c).
    const ended = await commitHeld('1s');
    const told = await bounded(t, ended.commit, 'the server to end the session idle in its transaction');
    assert.ok(['25P03', 'CONNECTION_CLOSED'].includes(told), told);
    while (await sessionOf(ended.pid) !== 'gone') {
        if (t.signal.aborted) assert.fail('the session the server ended is still in pg_stat_activity');
        await new Promise((r) => setTimeout(r, 10));
    }
    // Its success rolled back and its row let go, the recovery takes that job back, its attempt counted; the other job's
    // row, its session still in its transaction, is passed over again.
    assert.deepEqual(await recoverIngestJobStages(s.db, at(60_001), 10), { requeued: 1, failed: 0, firstStagesFailed: [] });
    assert.deepEqual(await jobState(ended.job.jobId), ['queued', 1]);
    assert.equal(await sessionOf(kept.pid), 'idle in transaction', 'the session without a bound');
    // The control: the COMMIT the server waited for, let through, commits the job's success.
    kept.relay.hold(false);
    assert.equal(kept.relay.release(), 1, 'the COMMIT held');
    assert.equal(await bounded(t, kept.commit, 'the COMMIT let through'), 'committed');
    assert.deepEqual(await jobState(kept.job.jobId), ['succeeded', 1]);
});

// ------------------------------------------------------------------------------------------------- a request's statements

/**
 * The state of backend `pid` once it has left its statement, as the server reports it: idle, or gone once its client's connection has closed.
 * Waited for, bounded as waitingOnLock is: the server sends a statement's error to its client before it reports its backend idle (Postgres 17.12,
 * src/backend/utils/error/elog.c, src/backend/tcop/postgres.c), so one read right after the statement left its lock may find it still active.
 */
async function leftItsStatement(t: TestContext, pid: number): Promise<string> {
    for (const deadline = Date.now() + 5_000; ;) {
        const state = await sessionOf(pid);
        if (state !== 'active') return state;
        if (Date.now() > deadline || t.signal.aborted) assert.fail(`the backend ${pid} still runs its statement`);
        await new Promise((r) => setTimeout(r, 10));
    }
}

/** The child that runs a transaction whose session the server ends (testing/sessionEndedChild.ts). */
const SESSION_ENDED_CHILD = fileURLToPath(new URL('./testing/sessionEndedChild.ts', import.meta.url));

/** The child's run in `mode`: the lines it printed, and how it ended; killed with its test. */
function sessionEnded(t: TestContext, mode: string): Promise<{ readonly events: Array<Record<string, unknown>>; readonly code: number | null; readonly signal: string | null; readonly stderr: string }> {
    return new Promise((resolve) => {
        const child = spawn(process.execPath, [SESSION_ENDED_CHILD, mode], { env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
        let out = '';
        let stderr = '';
        child.stdout.on('data', (d) => { out += d; });
        child.stderr.on('data', (d) => { stderr += d; });
        const killed = () => child.kill('SIGKILL');
        t.signal.addEventListener('abort', killed, { once: true });
        // A child of its own bound: one whose transaction never settles is killed past it, and read as it ended.
        const bound = setTimeout(killed, 20_000);
        child.on('close', async (code, signal) => {
            clearTimeout(bound);
            t.signal.removeEventListener('abort', killed);
            const events = out.split('\n').filter((line) => line.startsWith('{')).map((line) => JSON.parse(line) as Record<string, unknown>);
            // A child the driver ended left its database: dropped here, so that the next suite finds the cluster as it was.
            const made = events.find((each) => each.event === 'database')?.name;
            if (typeof made === 'string' && made.startsWith(SCRATCH_PREFIX)) await s.sql.unsafe(`DROP DATABASE IF EXISTS "${made}" WITH (FORCE)`);
            resolve({ events, code, signal, stderr });
        });
    });
}

/**
 * Each mode's runs as the guard's tests read them: how the child ended, how its transaction did, and its next statement. A mode whose driver's write
 * would race the close's own end -- the write's Immediate against the closing connection's timer -- runs `times` times: the guard holds whichever
 * comes first, and a guard that did not would end some run.
 */
async function sessionEndedRuns(t: TestContext, ends: Record<string, readonly string[]>, times: Readonly<Record<string, number>> = {}) {
    const seen: Record<string, unknown> = {};
    const stderr: string[] = [];
    const runs = Object.entries(ends).flatMap(([mode, codes]) => Array.from({ length: times[mode] ?? 1 }, (_, i) => [mode, codes, i] as const));
    for (const [mode, codes, i] of runs) {
        const run = await sessionEnded(t, mode);
        const said = (event: string) => run.events.find((each) => each.event === event) as Record<string, unknown> | undefined;
        const transaction = said('transaction');
        seen[i === 0 ? mode : `${mode} ${i + 1}`] = {
            exit: run.code, signal: run.signal, settled: transaction?.settled, ended: codes.includes(String(transaction?.code)),
            next: said('next')?.ok, sameBackend: said('next')?.sameBackend, alive: said('alive') !== undefined,
        };
        stderr.push(run.stderr.slice(0, 600));
    }
    return { seen, stderr: stderr.join('\n') };
}

/** How a child that lives ends, and its next statement on a new connection. */
const LIVED = { exit: 0, signal: null, settled: 'rejected', ended: true, next: true, sameBackend: null, alive: true };

// @lesson -- red with a transaction's callback handed to the driver unguarded (packages/db/src/index.ts, sessionOf): a statement rejected by its
// session's end, postgres.js 3.4.9 sends ROLLBACK on the closed socket from an Immediate, which throws, uncaught, and the process ends with every
// job it runs.
test('a transaction whose session the server ends -- under its statement, idle in it past the bound while the network holds its next, between two, or under one whose failure its code catches to ask the next -- rejects, and its process goes on: its connection let go, the next statement on another', { timeout: 120_000 }, async (t) => {
    const { seen, stderr } = await sessionEndedRuns(t, {
        terminate: ['57P01', 'CONNECTION_CLOSED'], idle: ['25P03', 'CONNECTION_CLOSED'], between: ['CONNECTION_CLOSED'], continue: ['57P01', 'CONNECTION_CLOSED'],
    }, { continue: 5 });
    assert.deepEqual(seen, {
        terminate: LIVED, idle: LIVED, between: LIVED, continue: LIVED, 'continue 2': LIVED, 'continue 3': LIVED, 'continue 4': LIVED, 'continue 5': LIVED,
    }, stderr);
});

// @lesson -- red with a callback let settle after its session's end (packages/db/src/index.ts, sessionOf, guarded), and with a savepoint's left
// unguarded: the driver's ROLLBACK ends the process; with every failure read as the session's end (endsTheSession): an ordinary one closes a live
// connection; and with no race against that end (pooledClient, begin): a failure that only looks like it leaves its transaction unsettled.
test('the guard holds where the transaction\'s own code goes on -- settling after its statement\'s failure, or in a savepoint --, lets an ordinary failure be, its connection going on, and rejects at once a failure that only looks like the session\'s end', { timeout: 120_000 }, async (t) => {
    const { seen, stderr } = await sessionEndedRuns(t, {
        swallow: ['57P01', 'CONNECTION_CLOSED'], savepoint: ['57P01', 'CONNECTION_CLOSED'], ordinary: ['22012'], lookalike: ['CONNECTION_CLOSED'],
    }, { swallow: 5, savepoint: 5 });
    const five = (mode: string) => Object.fromEntries([mode, `${mode} 2`, `${mode} 3`, `${mode} 4`, `${mode} 5`].map((key) => [key, LIVED]));
    assert.deepEqual(seen, { ...five('swallow'), ...five('savepoint'), ordinary: { ...LIVED, sameBackend: true }, lookalike: LIVED }, stderr);
});

// @lesson -- red with the cancel never sent (packages/db/src/index.ts, PooledStatement): the ended request's statement stays on the lock.
test('a statement waiting on a held lock is cancelled on the server when its request\'s signal aborts, rejects with 57014, and the next request\'s statement runs', WAITS, async (t) => {
    // The positive control of the late cancel below: a cancel that reaches its statement ends it there, and spares the
    // statement of the request after. Only the cancel can take the statement off the lock this suite holds: its client
    // does not look for its client, which would end the backend of the connection the request's end closes.
    await withProduct(t, { max: 1, statements: { clientConnectionCheckIntervalMs: null } }, async ({ forRequest }) => {
        await holdingTheLock(t, async (release, holder) => {
            const request = new AbortController();
            const waiting = started(forRequest(request.signal).execute(sql`SELECT count(*) FROM public.written`));
            const [pid] = await waitingOnLock(t, 1);
            request.abort();
            await assert.rejects(bounded(t, waiting, 'the ended request\'s statement'), (error: unknown) => codeOf(error) === '57014');
            // The backend leaves the statement while the suite still holds the lock: cancelled there, not abandoned by the
            // client.
            assert.ok(['idle', 'gone'].includes(await leftItsStatement(t, pid)));
            await waitingOnNone(t, [holder, pid!], 'a statement waits on the lock the suite holds');
            release();
        });
        const [{ one }] = await forRequest(new AbortController().signal).execute<{ one: number }>(sql`SELECT 1 AS one`);
        assert.equal(one, 1, 'the pool serves the next request');
    });
});

// The time a statement carries of its request (REQUEST_TIME_LEFT), whose comparison is the statement's: read when the driver writes its
// Bind, so that a statement held before it runs carries what its request has left when the server runs it; and, its request ended under
// it, waited for past that time and the policy's bound, where one that carries none is waited for the bound alone.
test('a statement\'s request time is read when its Bind is written, after its Parse held on a table\'s lock, none on a client of no request\'s; its request ended under it, it is waited for past that time', WAITS, async (t) => {
    const armed: number[] = [];
    await withProduct(t, { timer: (ms) => { armed.push(ms); return () => {}; } }, async ({ db, forRequest }) => {
        let left = 7_000;
        const leftOf = async (client: DatabaseHandle['db']) => (await client.execute<{ left: string | null }>(
            sql`SELECT NULLIF(${REQUEST_TIME_LEFT}::pg_catalog.text, '') AS left, count(*) AS n FROM public.written`))[0]!.left;
        await holdingTheLock(t, async (release) => {
            const reading = started(leftOf(forRequest(new AbortController().signal, () => left)));
            await waitingOnLock(t, 1);
            left = 1_234.5;
            release();
            assert.equal(await bounded(t, reading, 'the statement held at its Parse'), '1234', 'the time its request had when its Bind was written');
        });
        assert.deepEqual([await leftOf(db), await leftOf(forRequest(new AbortController().signal))], [null, null], 'no request\'s time, none');
        left = -5;
        assert.equal(await leftOf(forRequest(new AbortController().signal, () => left)), '0', 'a time passed, 0');
        left = 3_000;
        for (const carries of [true, false]) {
            let release!: () => void;
            const released = new Promise<void>((resolve) => { release = resolve; });
            t.signal.addEventListener('abort', () => release(), { once: true });
            let taken!: () => void;
            const lockTaken = new Promise<void>((resolve) => { taken = resolve; });
            const holder = s.sql.begin(async (tx) => {
                await tx`SELECT pg_catalog.pg_advisory_xact_lock(4242)`;
                taken();
                await released;
            });
            await lockTaken;
            const ended = new AbortController();
            const waiting = started(forRequest(ended.signal, () => left).execute(carries
                ? sql`SELECT pg_catalog.pg_advisory_xact_lock(4242), NULLIF(${REQUEST_TIME_LEFT}::pg_catalog.text, '') AS left`
                : sql`SELECT pg_catalog.pg_advisory_xact_lock(4242)`));
            await waitingOnLock(t, 1);
            armed.length = 0;
            ended.abort();
            await assert.rejects(bounded(t, waiting, 'the ended request\'s statement'), (error: unknown) => codeOf(error) === '57014');
            assert.deepEqual(armed, [carries ? 3_000 + STATEMENT_POLICY.endedStatementBoundMs : STATEMENT_POLICY.endedStatementBoundMs],
                carries ? 'past its request\'s time, the bound after it' : 'the bound alone');
            release();
            await holder;
        }
    });
});

test('a statement waiting for a connection leaves the pool\'s queue when its request aborts, and is never sent', WAITS, async (t) => {
    await withProduct(t, { max: 1 }, async ({ forRequest }) => {
        await holdingTheLock(t, async (release) => {
            const first = new AbortController();
            const second = new AbortController();
            const running = started(forRequest(first.signal).execute(sql`SELECT count(*) FROM public.written`));
            await waitingOnLock(t, 1);
            // The pool's one connection waits on the lock; this statement waits for the connection.
            const queued = started(forRequest(second.signal).execute(sql`INSERT INTO public.written VALUES (1)`));
            second.abort();
            await assert.rejects(bounded(t, queued, 'the ended request\'s statement'), (error: unknown) => codeOf(error) === '57014');
            release();
            await bounded(t, running, 'the statement that held the connection');
        });
        const [{ n }] = await s.sql<{ n: number }[]>`SELECT count(*)::int AS n FROM public.written`;
        assert.equal(n, 0, 'the queued INSERT ran');
    });
});

// @lesson -- a request's end takes its waiting statements out of the pool's queue, and the signal of each is read again where a connection is handed
// on and where it comes. Red with the first two out (packages/db/src/index.ts, acquire, #nextWaiting): the connection made in the place of the
// running statement's is opened for a request that has ended; and with all three (PooledStatement, #once; pooledClient, begin): the waiting
// statement is sent.
test('a request that ended while it waited for a connection is never handed one: its statement and its transaction are never sent', WAITS, async (t) => {
    await withProduct(t, { max: 1 }, async (handle) => {
        const { forRequest } = handle;
        const cases = ['the same request', 'the same request, a transaction', 'a request its abort ends', 'a request its abort ends, a transaction',
            'a request that holds'] as const;
        for (const waiting of cases) {
            await holdingTheLock(t, async () => {
                const ended = new AbortController();
                const running = started(forRequest(ended.signal).execute(sql`SELECT count(*) FROM public.written`));
                await waitingOnLock(t, 1);
                // The waiting statement's signal: the request's own; one the request's abort ends, through a listener
                // that listens after the running statement's; or one that holds.
                let own = ended.signal;
                if (waiting.startsWith('a request its abort ends')) {
                    const linked = new AbortController();
                    ended.signal.addEventListener('abort', () => linked.abort(ended.signal.reason), { once: true });
                    own = linked.signal;
                } else if (waiting === 'a request that holds') {
                    own = new AbortController().signal;
                }
                const insert = sql`INSERT INTO public.other VALUES (3)`;
                const queued: Promise<unknown> = waiting.endsWith('a transaction')
                    ? started(forRequest(own).transaction(async (tx) => { await tx.execute(insert); }))
                    : started(forRequest(own).execute(insert));
                await until(t, () => handle.connections().waiting > 0, 'the statement to wait for the pool\'s one connection');
                ended.abort();
                await assert.rejects(bounded(t, running, 'the ended request\'s statement'), (error: unknown) => codeOf(error) === '57014');
                if (waiting === 'a request that holds') {
                    await bounded(t, queued, 'the statement of a request that holds, on the connection made in the place of the one let go');
                } else {
                    await assert.rejects(bounded(t, queued, 'the ended request\'s statement'), (error: unknown) => codeOf(error) === '57014', waiting);
                }
            }, 'public.written');
            const [{ n }] = await s.sql<{ n: number }[]>`WITH gone AS (DELETE FROM public.other WHERE n = 3 RETURNING 1) SELECT count(*)::int AS n FROM gone`;
            assert.equal(n, waiting === 'a request that holds' ? 1 : 0, `${waiting}: rows the waiting statement wrote`);
            // The same request's waiting is never handed a connection, so none is opened for it; the one its abort ends
            // after it was handed one hands it back unused.
            if (waiting.startsWith('the same request')) assert.equal(handle.connections().idle, 0, `${waiting}: a connection opened for an ended request`);
            const [{ one }] = await bounded(t, forRequest(new AbortController().signal).execute<{ one: number }>(sql`SELECT 1 AS one`),
                'the next request');
            assert.equal(one, 1, waiting);
        }
    });
});

// @lesson -- red with the connection of an ended request's statement handed on (packages/db/src/index.ts, PooledStatement): the protocol's cancel
// names a backend, not a statement, so one that reaches the server after its statement ended ends the next on that backend, another request's.
test('a cancel that reaches the server after its statement ended ends no other request\'s statement', WAITS, async (t) => {
    const relay = await heldRelay(url(), { holding: 'cancel' });
    const handle = connectDatabase(relay.url, { max: 2 });
    t.after(async () => { await handle.close(); await relay.close(); });
    await holdingTheLock(t, async (releaseTheOthers, others) => {
        let endedPid = 0;
        await holdingTheLock(t, async (releaseTheEnded) => {
            const ended = new AbortController();
            const statement = started(handle.forRequest(ended.signal).execute(sql`SELECT count(*) FROM public.other`));
            endedPid = (await waitingOnLock(t, 1))[0]!;
            // Its cancel request is held at the relay, as a slow cancel would come: the statement ends on its own first.
            relay.hold(true);
            const cancelled = relay.nextAccepted();
            ended.abort();
            await bounded(t, cancelled, 'the ended statement\'s cancel request');
            releaseTheEnded();
            await bounded(t, statement.then(() => {}, () => {}), 'the ended statement');
        }, 'public.other');
        await waitingOnNone(t, [endedPid, others], 'the ended request\'s statement has not left the lock');
        // Another request's statement, waiting on the lock this suite holds when the held cancel reaches the server.
        const other = started(handle.forRequest(new AbortController().signal).execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM public.written`));
        await waitingOnLock(t, 1);
        assert.equal(relay.release(), 1, 'the ended statement\'s cancel request, held');
        relay.hold(false);
        // The server has signalled the backend the cancel names once it closes the cancel's connection.
        await bounded(t, relay.drained(), 'the server to answer the cancel request');
        releaseTheOthers();
        const [{ n }] = await bounded(t, other, 'the other request\'s statement');
        assert.equal(n, 0, 'the other request\'s statement is answered');
    });
    const [{ one }] = await handle.forRequest(new AbortController().signal).execute<{ one: number }>(sql`SELECT 1 AS one`);
    assert.equal(one, 1);
});

/** The backends of the scratch database among `pids` that are still there, as the server lists them. */
async function stillThere(pids: readonly number[]): Promise<number[]> {
    const rows = await s.sql<{ pid: number }[]>`SELECT pid FROM pg_stat_activity WHERE datname = ${s.name} AND pid = ANY(${[...pids]}::int[])`;
    return rows.map((r) => r.pid);
}

// A statement whose request ended and whose cancel never reaches the server -- held at the relay, as by a pooler that drops cancel requests -- runs
// on, on the connection its request closed, until its own end or the statements' bound, unless the server looks for its client while it runs, as the
// policy has it every second, and ends it once that client has gone.
test('a statement whose cancel never reaches the server is ended there once its client has gone: within the check of the client, and not without it', WAITS, async (t) => {
    const relay = await heldRelay(url(), { holding: 'cancel' });
    // Their requests end at once, the bound on their statements a millisecond: what is left on the server is the server's to end.
    const checked = connectDatabase(relay.url, { max: 1, statements: { endedStatementBoundMs: 1 } });
    const unchecked = connectDatabase(relay.url, { max: 1, statements: { clientConnectionCheckIntervalMs: null, endedStatementBoundMs: 1 } });
    t.after(async () => { await checked.close(); await unchecked.close(); await relay.close(); });
    const checkedPid = await backendOf(checked.forRequest(new AbortController().signal));
    const uncheckedPid = await backendOf(unchecked.forRequest(new AbortController().signal));
    await holdingTheLock(t, async () => {
        const endChecked = new AbortController();
        const endUnchecked = new AbortController();
        const statements = [
            started(checked.forRequest(endChecked.signal).execute(sql`SELECT count(*) FROM public.written`)),
            started(unchecked.forRequest(endUnchecked.signal).execute(sql`SELECT count(*) FROM public.written`)),
        ];
        assert.deepEqual((await waitingOnLock(t, 2)).sort(), [checkedPid, uncheckedPid].sort());
        // Their cancel requests are held at the relay for good: the two statements are left to the server's own word.
        relay.hold(true);
        const ended = Date.now();
        endChecked.abort();
        endUnchecked.abort();
        for (const statement of statements) await assert.rejects(statement, (error: unknown) => codeOf(error) === '57014');
        await until(t, () => relay.counts().cancels === 2, 'the two cancel requests at the relay');
        // The checked statement's backend ends within the check of its client; the other one is still waiting then.
        for (;;) {
            const there = await stillThere([checkedPid, uncheckedPid]);
            if (!there.includes(checkedPid)) {
                assert.deepEqual(there, [uncheckedPid], 'the statement whose server does not look for its client is still there');
                break;
            }
            if (t.signal.aborted) assert.fail('the checked statement was never ended by its server');
            await new Promise((r) => setTimeout(r, 10));
        }
        const tookMs = Date.now() - ended;
        assert.ok(tookMs < 5_000, `the checked statement ended ${tookMs} ms after its request`);
        t.diagnostic(`the checked statement ended ${tookMs} ms after its request; the unchecked one was still waiting on the lock`);
        assert.deepEqual(await waitingOnLock(t, 1), [uncheckedPid]);
    });
    // The lock let go, the unchecked statement ends at its answer, which its client is not there to read; the cancel
    // requests held, let through then, find no statement.
    assert.equal(relay.release(), 2, 'the two held cancel requests');
});

test('the check of the client costs no round trip: a connection and its statements cross the wire the same with it and without it', WAITS, async (t) => {
    const crossings: Array<{ readonly connections: number; readonly roundTrips: number }> = [];
    for (const clientConnectionCheckIntervalMs of [1_000, null]) {
        const relay = await heldRelay(url());
        const handle = connectDatabase(relay.url, { max: 1, statements: { clientConnectionCheckIntervalMs } });
        t.after(async () => { await handle.close(); await relay.close(); });
        await handle.db.execute(sql`SELECT 1 AS one`);
        const [{ n }] = await handle.forRequest(new AbortController().signal).execute<{ n: number }>(sql`SELECT ${2}::int + 1 AS n`);
        assert.equal(n, 3);
        const { connections, roundTrips } = relay.counts();
        crossings.push({ connections, roundTrips });
    }
    const [checked, unchecked] = crossings;
    assert.deepEqual(checked, unchecked, 'the same connections and round trips, the check in the startup message');
    t.diagnostic(`one connection, ${checked.roundTrips} round trips with the check and without it`);
});

// @lesson -- postgres 3.4.9 loses a connection whose opening statement is cancelled: it logs in, skips the statement, and never tells the pool it is
// open. Red with that connection not let go once the driver reaches the statement (packages/db/src/index.ts, endedWithItsRequest): the next request
// waits for its place; and with the statement not marked cancelled: it runs after its request answered, on a connection the next request waits for.
test('a statement whose request ended while the pool opened its connection is never sent, and the next request does not wait for it', WAITS, async (t) => {
    const relay = await heldRelay(url());
    const handle = connectDatabase(relay.url, { max: 1 });
    t.after(async () => { await handle.close(); await relay.close(); });
    await holdingTheLock(t, async (release, holder) => {
        relay.hold(true);
        const opening = relay.nextAccepted();
        const ended = new AbortController();
        const first = started(handle.forRequest(ended.signal).execute(sql`SELECT count(*) FROM public.written`));
        await bounded(t, opening, 'the pool to open its connection');
        ended.abort();
        await assert.rejects(bounded(t, first, 'the ended request\'s statement'), (error: unknown) => codeOf(error) === '57014');
        relay.hold(false);
        assert.equal(relay.release(), 1, 'the pool\'s one connection was opening when its request ended');
        // A statement of another request, which waits on no lock: answered at once, unless the ended request's
        // statement went out once the connection opened and holds the connection, waiting on the lock.
        const watch = new AbortController();
        const next = started(handle.forRequest(new AbortController().signal).execute<{ two: number }>(sql`SELECT 2 AS two`));
        const came = await Promise.race([next.then(() => 'answered' as const, () => 'answered' as const), aLockWaiter(t, watch.signal)]);
        watch.abort();
        assert.equal(came, 'answered', 'the ended request\'s statement was sent once the connection opened, and waits on the lock');
        const [{ two }] = await bounded(t, next, 'the next request\'s statement');
        assert.equal(two, 2);
        await waitingOnNone(t, [holder], 'a statement waits on the lock the suite holds');
        release();
    });
});

// @lesson -- red with the place of a connection opening for an ended request's statement given back only once the driver reaches the statement
// (packages/db/src/index.ts, endedWithItsRequest): one whose opening fails never reaches it, and its place is lost for good, every request after
// it 503.
test('a connection whose opening fails after its request ended gives its place back, and the next request is served', WAITS, async (t) => {
    // Two ways an opening fails: the network drops it, and the server refuses it -- a database not accepting connections,
    // FATAL 55000 --, each after the request it was opening for has ended.
    for (const failure of ['reset', 'refused'] as const) {
        const relay = await heldRelay(url());
        const handle = connectDatabase(relay.url, { max: 1 });
        t.after(async () => { await handle.close(); await relay.close(); });
        relay.hold(true);
        const opening = relay.nextAccepted();
        const ended = new AbortController();
        const first = started(handle.forRequest(ended.signal).execute(sql`SELECT 1 AS one`));
        await bounded(t, opening, 'the pool to open its connection');
        ended.abort();
        await assert.rejects(bounded(t, first, 'the ended request\'s statement'), (error: unknown) => codeOf(error) === '57014');
        relay.hold(false);
        if (failure === 'reset') {
            assert.equal(relay.reset(), 1, 'the opening, reset as a dropped network would');
        } else {
            const maintenance = (await import('postgres')).default(maintenanceUrl(), { max: 1, onnotice: () => {} });
            const allowing = (on: boolean) => maintenance.unsafe(`ALTER DATABASE "${s.name}" ALLOW_CONNECTIONS ${on}`);
            t.after(async () => { await allowing(true).catch(() => {}); await maintenance.end({ timeout: 5 }); });
            await bounded(t, allowing(false), 'the database to refuse connections');
            assert.equal(relay.release(), 1, 'the opening, let through to a database that refuses it');
            await until(t, () => handle.connections().held === 0, 'the refused opening to give its place back');
            await bounded(t, allowing(true), 'the database to accept connections again');
        }
        const [{ two }] = await bounded(t, handle.forRequest(new AbortController().signal).execute<{ two: number }>(sql`SELECT 2 AS two`),
            `the next request, which waits for the place the ${failure} opening held`);
        assert.equal(two, 2, failure);
        assert.equal(handle.connections().held, 0, failure);
    }
});

// postgres 3.4.9 opens a connection again at once, and for ever, when its server closes it cleanly while it opens for a statement (src/connection.js,
// closed), a defect of the driver's: a connection let go at its request's end would be one more such connection each request.
test('a connection still opening for the statement of a request that ended keeps its place in the pool, whatever its opening does', { timeout: 30_000 }, async (t) => {
    // A server that closes every connection, cleanly, once its startup has come: the driver opens it again at once.
    let accepted = 0;
    const sockets = new Set<import('node:net').Socket>();
    const peer = (await import('node:net')).createServer((socket) => {
        accepted++;
        sockets.add(socket);
        socket.once('data', () => socket.end());
        socket.on('error', () => {});
    });
    await new Promise<void>((resolve) => peer.listen(0, '127.0.0.1', resolve));
    const target = new URL(url());
    target.port = String((peer.address() as import('node:net').AddressInfo).port);
    const handle = connectDatabase(target.toString(), { max: 1 });
    t.after(async () => {
        await handle.close();
        for (const socket of sockets) socket.destroy();
        await new Promise<void>((resolve) => peer.close(() => resolve()));
    });
    const ended = new AbortController();
    const first = started(handle.forRequest(ended.signal).execute(sql`SELECT 1`));
    await until(t, () => accepted >= 2, 'the driver to open the connection again');
    ended.abort();
    await assert.rejects(bounded(t, first, 'the ended request\'s statement'), (error: unknown) => codeOf(error) === '57014');
    const other = new AbortController();
    const second = started(handle.forRequest(other.signal).execute(sql`SELECT 2`));
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(handle.connections(), { held: 1, idle: 0, waiting: 1, letGo: 0 }, 'the next statement waits for the place the opening keeps');
    other.abort();
    await assert.rejects(bounded(t, second, 'the ended request\'s statement'), (error: unknown) => codeOf(error) === '57014');
    assert.deepEqual(handle.connections(), { held: 1, idle: 0, waiting: 0, letGo: 0 });
});

test('a request that ends as it should hands its connection back: no connection opened, no round trip added', WAITS, async (t) => {
    // What the closing of an ended request's connection costs a request that ends as it should: nothing. Its statements
    // run on the connection the pool has, one after the other, a simple statement in one round trip and one with
    // parameters in two.
    const relay = await heldRelay(url());
    const handle = connectDatabase(relay.url, { max: 1 });
    t.after(async () => { await handle.close(); await relay.close(); });
    const opened = await backendOf(handle.forRequest(new AbortController().signal));
    const before = relay.counts();
    const backends: number[] = [];
    for (let i = 0; i < 5; i++) {
        const db = i % 2 === 0 ? handle.forRequest(new AbortController().signal) : handle.db;
        backends.push(await backendOf(db));
        const [{ n }] = await db.execute<{ n: number }>(sql`SELECT ${i}::int + 1 AS n`);
        assert.equal(n, i + 1);
    }
    const after = relay.counts();
    assert.deepEqual(backends, [opened, opened, opened, opened, opened], 'each statement ran on the connection the pool had');
    assert.equal(after.connections - before.connections, 0, 'a connection was opened');
    assert.equal(after.roundTrips - before.roundTrips, 5 * (1 + 2), 'the round trips of five simple statements and five with parameters');
});

// @lesson -- red with the guard reading a text's answer alone (packages/db/src/index.ts, asksTheServer): the driver keeps one result for the
// statements of a text that return no rows, so one that opens a transaction and ends with another command, or fails after its BEGIN, is answered and
// its connection handed on in the transaction, and one that commits is refused for the BEGIN its answer holds; and red with START TRANSACTION's
// words read parted by white space alone (NAMES_A_TRANSACTION): a comment between them passes.
test('a statement that opens a transaction is refused, as the driver\'s pool refused it, and its connection closed: the next statement runs in a transaction of its own', WAITS, async (t) => {
    // The driver refuses a BEGIN sent as a statement only in a pool of several connections, and the client gives each connection a pool of its own; a
    // connection handed on in a transaction would carry it to the next request's statements.
    await withProduct(t, { max: 1 }, async ({ db, forRequest }) => {
        const live = forRequest(new AbortController().signal);
        const cases = [
            [db, sql`BEGIN`, 'UNSAFE_TRANSACTION'],
            [live, sql`START TRANSACTION`, 'UNSAFE_TRANSACTION'],
            [db, sql.raw('SELECT 1; BEGIN; SELECT 2'), 'UNSAFE_TRANSACTION'],
            [db, sql.raw('BEGIN; INSERT INTO public.other VALUES (7)'), 'UNSAFE_TRANSACTION'],
            [live, sql.raw('begin; SELECT 1/0'), '22012'],
            // START TRANSACTION's two words parted by a comment, which the server reads as white space.
            [db, sql.raw('START/**/TRANSACTION; INSERT INTO public.other VALUES (9)'), 'UNSAFE_TRANSACTION'],
            [live, sql.raw('START -- a comment\nTRANSACTION; SELECT 1/0'), '22012'],
            // And no refusal where the text leaves no transaction: one it commits, one whose statement after the BEGIN
            // returns rows -- the BEGIN's own result is still in the answer --, and a block whose BEGIN is PL/pgSQL's.
            [db, sql.raw('BEGIN; INSERT INTO public.other VALUES (8); COMMIT'), 'answered'],
            [live, sql.raw('BEGIN; SELECT 1; INSERT INTO public.other VALUES (11); COMMIT'), 'answered'],
            [live, sql.raw('DO $$ BEGIN PERFORM 1; END $$'), 'answered'],
        ] as const;
        for (const [client, text, outcome] of cases) {
            const before = await backendOf(client);
            if (outcome === 'answered') await client.execute(text);
            else await assert.rejects(client.execute(text), (error: unknown) => codeOf(error) === outcome, outcome);
            const after = await backendOf(client);
            if (outcome === 'answered') assert.equal(after, before, `${outcome}: the connection of a text that left no transaction was closed`);
            else assert.notEqual(after, before, `${outcome}: the connection that opened it was closed`);
            const [{ own }] = await client.execute<{ own: boolean }>(sql`SELECT xact_start = query_start AS own FROM pg_stat_activity WHERE pid = pg_backend_pid()`);
            assert.equal(own, true, `${outcome}: the next statement ran inside the transaction the refused one opened`);
        }
        const rows = await s.sql<{ n: number }[]>`SELECT n FROM public.other WHERE n IN (7, 8, 9, 11) ORDER BY n`;
        assert.deepEqual(rows.map((r) => r.n), [8, 11], 'a refused text\'s row was kept, or a committed one\'s lost');
        await s.sql`DELETE FROM public.other WHERE n IN (7, 8, 9, 11)`;
    });
});

// @lesson -- red with the request's end not listened to while the server is asked about its text (packages/db/src/index.ts, PooledStatement): the
// text outlives its request; and red with a question the connection's failure ends read as a transaction left open (transactionLeft): a text that
// committed is refused.
test('a request that ends while the server is asked about its text rejects at once, and a question the network drops rejects as the network\'s failure', WAITS, async (t) => {
    const relay = await heldRelay(url(), { holdingText: 'SAVEPOINT genesysbrain_transaction_left' });
    const handle = connectDatabase(relay.url, { max: 1 });
    t.after(async () => { await handle.close(); await relay.close(); });
    for (const [ending, n] of [['the request ends', 13], ['the network drops the question', 14]] as const) {
        const before = await bounded(t, backendOf(handle.forRequest(new AbortController().signal)), 'the pool\'s connection');
        relay.hold(true);
        const asked = relay.nextHeld();
        const ended = new AbortController();
        const text = started(handle.forRequest(ended.signal).execute(sql.raw(`BEGIN; INSERT INTO public.other VALUES (${n}); COMMIT`)));
        await bounded(t, asked, 'the server to be asked about the text');
        if (ending === 'the request ends') {
            ended.abort();
            await assert.rejects(bounded(t, text, 'the ended request\'s text'), (error: unknown) => codeOf(error) === '57014', ending);
            relay.hold(false);
            relay.release();
        } else {
            relay.hold(false);
            assert.equal(relay.reset(), 1, 'the session whose question is held');
            await assert.rejects(bounded(t, text, 'the text whose question the network dropped'),
                (error: unknown) => codeOf(error) === 'ECONNRESET', ending);
        }
        const after = await bounded(t, backendOf(handle.forRequest(new AbortController().signal)), 'the next request');
        assert.notEqual(after, before, `${ending}: the connection asked about was handed on`);
        const [{ committed }] = await s.sql<{ committed: number }[]>`SELECT count(*)::int AS committed FROM public.other WHERE n = ${n}`;
        assert.equal(committed, 1, `${ending}: the text committed before the question`);
    }
    await s.sql`DELETE FROM public.other WHERE n IN (13, 14)`;
});

test('a statement asked for after its request\'s signal aborted is never sent, and one of another request runs', WAITS, async (t) => {
    await withProduct(t, {}, async ({ forRequest }) => {
        const ended = new AbortController();
        ended.abort();
        await assert.rejects(forRequest(ended.signal).execute(sql`INSERT INTO public.written VALUES (2)`), (error: unknown) => codeOf(error) === '57014');
        const [{ n }] = await s.sql<{ n: number }[]>`SELECT count(*)::int AS n FROM public.written WHERE n = 2`;
        assert.equal(n, 0);
        const [{ one }] = await forRequest(new AbortController().signal).execute<{ one: number }>(sql`SELECT 1 AS one`);
        assert.equal(one, 1);
    });
});

test('a serialization failure and a deadlock are sent once more, and no more; another refusal, and an aborted request, are not', WAITS, async (t) => {
    await withProduct(t, {}, async ({ forRequest }) => {
        const calls = async () => {
            const [{ last_value: last }] = await s.sql<{ last_value: string }[]>`SELECT last_value FROM public.calls`;
            return Number(last);
        };
        const run = (statement: ReturnType<typeof sql>, signal = new AbortController().signal) => forRequest(signal).execute<{ n: string }>(statement);
        for (const code of ['40001', '40P01']) {
            await s.sql`SELECT setval('public.calls', 1, false)`;
            const [{ n }] = await run(sql`SELECT public.refused_once(${code}) AS n`);
            assert.equal(Number(n), 2, `${code}: answered by the second attempt`);
            await s.sql`SELECT setval('public.calls', 1, false)`;
            await assert.rejects(run(sql`SELECT public.refused_always(${code}) AS n`), (error: unknown) => codeOf(error) === code);
            assert.equal(await calls(), 2, `${code}: two attempts, and no third`);
        }
        await s.sql`SELECT setval('public.calls', 1, false)`;
        await assert.rejects(run(sql`SELECT public.refused_always('22012') AS n`), (error: unknown) => codeOf(error) === '22012');
        assert.equal(await calls(), 1, 'a refusal a second attempt would meet again is not sent again');
        // Aborted once the first attempt was sent: its refusal comes back as itself, and nothing is sent again. A signal
        // whose request ends between the first attempt's sending and the choice to send it again: it reads aborted once
        // the statement listens for its end, and tells no listener, as a real one ending after the refusal would not.
        await s.sql`SELECT setval('public.calls', 1, false)`;
        let sent = false;
        const endingAfterTheFirst = {
            get aborted() { return sent; }, reason: undefined, addEventListener() { sent = true; }, removeEventListener() {},
        } as unknown as AbortSignal;
        await assert.rejects(run(sql`SELECT public.refused_always('40001') AS n`, endingAfterTheFirst), (error: unknown) => codeOf(error) === '40001');
        assert.equal(await calls(), 1, 'a refusal of an ended request is not sent again');
    });
});

test('the cancel request\'s own failure is held: a canceller that rejects ends no process, and is called once', WAITS, async () => {
    const unheld: unknown[] = [];
    const count = (reason: unknown) => { unheld.push(reason); };
    process.on('unhandledRejection', count);
    try {
        let called = 0;
        const statement = { canceller: () => { called++; return Promise.reject(new Error('the cancel request could not reach the server')); } };
        cancelHolding(statement);
        cancelHolding(statement);
        await new Promise((r) => setImmediate(r));
        await new Promise((r) => setImmediate(r));
        assert.equal(called, 1);
        assert.equal(statement.canceller, null);
        assert.deepEqual(unheld, []);
    } finally {
        process.off('unhandledRejection', count);
    }
});
