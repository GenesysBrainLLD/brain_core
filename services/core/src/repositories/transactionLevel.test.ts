// @lesson -- a writer's transaction names its level in the one BEGIN that opens it, by the product's client (packages/db/src/index.ts),
// and a writer asks for none: the stages open theirs as `db.transaction(work)` (documentStages.ts, inStageTransaction). Asking Drizzle
// for the level sends it as a statement of its own, one more round trip in series on every attempt; dropping the level hands it to the
// defaults, and under REPEATABLE READ explicit row locks do not hold what a writer read under them. This holds both: a transaction
// of one statement is three statements on the server's log, the other form four; and it runs at READ COMMITTED under a database's, a
// role's and a session's default of another level. The server's own default (postgresql.conf) is not set: it would reach every suite
// running beside this one. The server's log reaches a test as notices, through the relay in testing/statementLog.ts (a superuser
// session, log_statement set to all), for the product's client drops every notice. Needs a server and a superuser.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { sql } from 'drizzle-orm';
import { connectDatabase, type Database } from '../../../../packages/db/src/index.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { statementLog } from './testing/statementLog.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase(); });
after(async () => { await s?.drop(); });

/** One statement that needs no row: an advisory lock held until the transaction ends. */
const KEY = JSON.stringify(['level', 'prj-level', 'space-1']);
const LOCK = 'select pg_advisory_xact_lock(hashtextextended($1, 0))';
/** A writer's transaction of one statement, as the stages' writer opens one: the product's client, asked for no level. */
const oneStatement = (db: Database) => db.transaction(async (tx) => { await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${KEY}, 0))`); });

/** The scratch database's URL, as the maintenance URL names its server and its user. */
function scratchUrl(): string {
    const u = new URL(maintenanceUrl());
    u.pathname = `/${s.name}`;
    return u.toString();
}

/**
 * The level in force inside a writer's transaction and the default it stood against there, as `level under default`, read ahead of
 * the writer's callback, its configuration passed on as given, on the transaction's own connection (which names the backend too): a
 * level that holds against a default nobody set there is not taken for one that holds against the default set.
 */
async function levelInside(db: Database): Promise<{ level: string; backend: number }> {
    let seen = { level: '', backend: 0 };
    const watched = new Proxy(db, {
        get: (target, property, receiver) => property !== 'transaction'
            ? Reflect.get(target, property, receiver)
            : (work: Parameters<Database['transaction']>[0], config?: Parameters<Database['transaction']>[1]) =>
                target.transaction(async (tx) => {
                    const [row] = await tx.execute<{ level: string; fallback: string; backend: number }>(sql`SELECT current_setting('transaction_isolation') AS level,
                        current_setting('default_transaction_isolation') AS fallback, pg_backend_pid() AS backend`);
                    seen = { level: `${row.level} under ${row.fallback}`, backend: Number(row.backend) };
                    return work(tx);
                }, config),
    });
    await oneStatement(watched);
    return seen;
}

/** The level inside a writer's transaction through the product's client, and through one that names no level. */
async function levels(sessionDefault?: string): Promise<{ product: string; unnamed: string }> {
    const product = connectDatabase(scratchUrl(), { max: 1 });
    const client = postgres(scratchUrl(), { max: 1, onnotice: () => {} });
    const unnamed = drizzle(client);
    try {
        // One connection each, so a SET in the session reaches the transaction after it.
        if (sessionDefault) {
            for (const db of [product.db, unnamed]) await db.execute(sql.raw(`SET default_transaction_isolation = '${sessionDefault}'`));
        }
        return { product: (await levelInside(product.db)).level, unnamed: (await levelInside(unnamed)).level };
    } finally {
        await product.close();
        await client.end({ timeout: 5 });
    }
}

/**
 * The level inside several writers' transactions at once, through the product's client as the product opens it, its
 * default pool, and how many of its connections they ran on.
 */
async function levelsOfThePool(n: number): Promise<{ levels: string[]; connections: number }> {
    const product = connectDatabase(scratchUrl());
    try {
        const seen = await Promise.all(Array.from({ length: n }, () => levelInside(product.db)));
        return { levels: seen.map((x) => x.level), connections: new Set(seen.map((x) => x.backend)).size };
    } finally {
        await product.close();
    }
}

// @lesson -- red with the log's `until` resolved at any notice that comes (testing/statementLog.ts): a statement the server logged reaches a
// suite on the relay's socket, which nothing orders against another socket's answer, so a suite that counts the statements of two requests
// waits for the one it names, never on a clock.
test('the statement log waits for a statement it has not read: until resolves at the notice that makes its condition hold, never at another', async () => {
    const log = await statementLog(scratchUrl());
    const product = connectDatabase(log.url, { max: 1 });
    try {
        let read = false;
        const waited = log.until((statements) => statements.some((text) => text.includes('r36_until_second'))).then(() => { read = true; });
        await product.db.execute(sql`SELECT 1 AS r36_until_first`);
        const atTheFirst = read;
        await product.db.execute(sql`SELECT 2 AS r36_until_second`);
        await waited;
        // The control: a condition the statements read already hold resolves at once.
        await log.until((statements) => statements.some((text) => text.includes('r36_until_first')));
        assert.deepEqual([atTheFirst, read], [false, true]);
    } finally {
        await product.close();
        await log.close();
    }
});

test('a writer\'s transaction of one statement is three statements on the server\'s log, where asking Drizzle for the level is four', async () => {
    const log = await statementLog(scratchUrl());
    const product = connectDatabase(log.url, { max: 1 });
    try {
        await product.db.execute(sql`SELECT 1`);
        log.clear();
        await oneStatement(product.db);
        assert.deepEqual(log.statements(), ['begin isolation level read committed', LOCK, 'commit']);

        // The control: the same statement in a transaction that asks Drizzle for the level, through the same client and log.
        log.clear();
        await product.db.transaction(async (tx) => { await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${KEY}, 0))`); },
            { isolationLevel: 'read committed' });
        assert.deepEqual(log.statements(),
            ['begin isolation level read committed', 'set transaction isolation level read committed', LOCK, 'commit']);
    } finally {
        await product.close();
        await log.close();
    }
});

test('a writer\'s transaction runs at READ COMMITTED under a database\'s, a role\'s and a session\'s default of another level', async () => {
    try {
        // The product's client names the session's default at its startup, which outranks the database's and the role's.
        await s.sql.unsafe(`ALTER DATABASE "${s.name}" SET default_transaction_isolation = 'repeatable read'`);
        assert.deepEqual(await levels(), { product: 'read committed under read committed', unnamed: 'repeatable read under repeatable read' });
        // @lesson -- red with the startup parameters sent on the pool's first connection alone (packages/db/src/index.ts, connectDatabase): the
        // product's own pool, here, at once, on as many of its connections as transactions -- four run one after another on one connection would
        // hold the level for that connection alone.
        assert.deepEqual(await levelsOfThePool(4), { levels: Array(4).fill('read committed under read committed'), connections: 4 });
        // A role's setting in this database outranks the database's.
        await s.sql.unsafe(`ALTER ROLE CURRENT_USER IN DATABASE "${s.name}" SET default_transaction_isolation = 'serializable'`);
        assert.deepEqual(await levels(), { product: 'read committed under read committed', unnamed: 'serializable under serializable' });
        // And a SET in the session outranks them all: the BEGIN's own level holds a transaction under it.
        assert.deepEqual(await levels('repeatable read'), { product: 'read committed under repeatable read', unnamed: 'repeatable read under repeatable read' });
    } finally {
        await s.sql.unsafe(`ALTER ROLE CURRENT_USER IN DATABASE "${s.name}" RESET default_transaction_isolation`);
        await s.sql.unsafe(`ALTER DATABASE "${s.name}" RESET default_transaction_isolation`);
    }
});

// @lesson -- red with the session's default left to the database's or the role's (packages/db/src/index.ts, startupParameters): a statement
// sent outside a transaction has no BEGIN to name its level, and runs at theirs; and with a round trip sent for it.
test('a statement sent outside a transaction runs at READ COMMITTED under a database\'s and a role\'s default of another level, at no statement more', async () => {
    const levelOf = async (db: Database) => (await db.execute<{ level: string }>(sql`SELECT current_setting('transaction_isolation') AS level`))[0]!.level;
    try {
        for (const whose of ['DATABASE', 'ROLE CURRENT_USER IN DATABASE']) {
            await s.sql.unsafe(`ALTER ${whose} "${s.name}" SET default_transaction_isolation = 'repeatable read'`);
            const log = await statementLog(scratchUrl());
            const [product, client] = [connectDatabase(log.url, { max: 1 }), postgres(scratchUrl(), { max: 1, onnotice: () => {} })];
            try {
                assert.deepEqual([await levelOf(product.db), await levelOf(drizzle(client))], ['read committed', 'repeatable read'], `under the ${whose}'s`);
                assert.deepEqual(log.statements().filter((text) => /isolation/iu.test(text)), ["SELECT current_setting('transaction_isolation') AS level"]);
            } finally {
                await product.close();
                await client.end({ timeout: 5 });
                await log.close();
            }
        }
    } finally {
        await s.sql.unsafe(`ALTER ROLE CURRENT_USER IN DATABASE "${s.name}" RESET default_transaction_isolation`);
        await s.sql.unsafe(`ALTER DATABASE "${s.name}" RESET default_transaction_isolation`);
    }
});

test('a level a transaction names is its own, and options handed to the driver\'s begin go out as given', async () => {
    const product = connectDatabase(scratchUrl(), { max: 1 });
    const read = "SELECT current_setting('default_transaction_isolation') AS fallback, current_setting('transaction_isolation') AS level, "
        + "current_setting('transaction_read_only') AS read_only";
    try {
        await product.db.execute(sql`SET default_transaction_isolation = 'serializable'`);
        const viaDrizzle = (config?: Parameters<Database['transaction']>[1]) =>
            product.db.transaction(async (tx) => (await tx.execute(sql.raw(read)))[0], config);
        // The driver Drizzle was handed, as drizzle() exposes it: the one whose begin names the level.
        const driver = (product.db as Database & { $client: postgres.Sql }).$client;
        const viaDriver = (options: string) => driver.begin(options, async (q) => (await q.unsafe(read))[0]);
        assert.deepEqual(await viaDrizzle(), { fallback: 'serializable', level: 'read committed', read_only: 'off' });
        assert.deepEqual(await viaDrizzle({ isolationLevel: 'repeatable read' }), { fallback: 'serializable', level: 'repeatable read', read_only: 'off' });
        assert.deepEqual(await viaDriver('isolation level repeatable read'), { fallback: 'serializable', level: 'repeatable read', read_only: 'off' });
        assert.deepEqual(await viaDriver('read only'), { fallback: 'serializable', level: 'serializable', read_only: 'on' });
    } finally {
        await product.close();
    }
});
