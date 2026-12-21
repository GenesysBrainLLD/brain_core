// What a lesson of locks and runners holds, and how long it waits for what it asked: a transaction of its own holding what it takes until
// the lesson lets it go, or a statement of the product held at a row it writes; what a request came to within two seconds, or that it
// still waits there; a client whose answers a lesson holds, or whose next call fails, where no lock can stand between a statement's
// snapshot and its answer; and the delays a runner's timer is armed for.

import type { TestContext } from 'node:test';
import type postgres from 'postgres';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { Database } from '../../../../../packages/db/src/index.ts';
import { within } from '../../../../../tools/tests/testing/within.ts';

/** A transaction of the lesson's own on `sql` holding what `taking` takes, until the lesson lets it go, whatever the lesson came to. */
export async function held(t: TestContext, sql: postgres.Sql, taking: (q: postgres.TransactionSql) => Promise<unknown>): Promise<() => Promise<void>> {
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let taken!: () => void;
    const holding = new Promise<void>((resolve) => { taken = resolve; });
    const hold = sql.begin(async (q) => {
        await taking(q);
        taken();
        await released;
    });
    const letGo = async () => {
        release();
        await hold;
    };
    t.after(letGo);
    await Promise.race([holding, hold.then(() => { throw new Error('the hold ended before it held'); })]);
    return letGo;
}

let triggers = 0;
/**
 * A statement of the product held at `event` on `table`, on its rows `when` holds of, until the lesson lets it go: a trigger of the lesson's
 * own waits there on a lock the lesson holds, the statement's snapshot taken -- AFTER, at the statement's end; BEFORE, as it writes the row,
 * which it holds, before its next. The trigger dropped at the lesson's end, or with its database.
 */
export async function heldAt(t: TestContext, sql: postgres.Sql, table: string, event: string, when = 'true', timing: 'AFTER' | 'BEFORE' = 'AFTER'): Promise<() => Promise<void>> {
    const name = `lesson_held_${++triggers}`;
    await sql.unsafe(`CREATE FUNCTION core.${name}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_catalog.pg_advisory_xact_lock_shared(342);
        IF TG_OP = 'DELETE' THEN RETURN OLD; END IF; RETURN NEW; END $$`);
    await sql.unsafe(`CREATE TRIGGER ${name} ${timing} ${event} ON core.${table} FOR EACH ROW WHEN (${when}) EXECUTE FUNCTION core.${name}()`);
    const letGo = await held(t, sql, (tx) => tx`SELECT pg_catalog.pg_advisory_xact_lock(342)`);
    t.after(() => sql.unsafe(`DROP TRIGGER IF EXISTS ${name} ON core.${table}; DROP FUNCTION IF EXISTS core.${name}()`).then(() => undefined, (error: unknown) => {
        if ((error as { code?: unknown }).code !== 'CONNECTION_ENDED') throw error;
    }));
    return letGo;
}

/** What `asked` came to within two seconds, or that it still waits. */
export const soon = async <T>(asked: Promise<T>): Promise<T | 'waiting'> => within(asked, 2_000, 'waiting');

/** A client's member, a method bound to its client. */
const member = (target: Database, key: string | symbol): unknown => {
    const value: unknown = Reflect.get(target, key, target);
    return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
};

/** `db` whose statements holding `text` hand back their answer only once `hold` has resolved: their snapshot taken, their answer held. */
export function answersHeld(db: Database, text: string, hold: () => Promise<void>): Database {
    return new Proxy(db, {
        get(target, key) {
            if (key !== 'execute') return member(target, key);
            return async (query: SQL) => {
                const answer = await target.execute(query);
                if (new PgDialect().sqlToQuery(query).sql.includes(text)) await hold();
                return answer;
            };
        },
    });
}

/** answersHeld for the statements of the transactions opened on `db`, `hold` given the transaction: what another writer commits between two of its statements, or what it holds there. */
export function answersHeldWithin(db: Database, text: string, hold: (tx: Database) => Promise<void>): Database {
    return new Proxy(db, {
        get(target, key) {
            if (key !== 'transaction') return member(target, key);
            return (work: (tx: Database) => Promise<unknown>) => target.transaction((tx) => work(answersHeld(tx as unknown as Database, text, () => hold(tx as unknown as Database))));
        },
    });
}

/** `db` whose next call of `key`, once `next.fail` is set, fails before any statement, as a client whose connection is gone, that one alone. */
export function failingOnce(db: Database, key: 'execute' | 'transaction', next: { fail: boolean }): Database {
    return new Proxy(db, {
        get(target, name) {
            if (name !== key || !next.fail) return member(target, name);
            return async () => {
                next.fail = false;
                throw new Error('the lesson\'s client, its connection gone');
            };
        },
    });
}

/**
 * `db`, with `before` run ahead of the `n`-th transaction opened on it, counted from 1, and of each after it where `again`: what another writer
 * commits between two steps of a runner.
 */
export function aheadOf(db: Database, n: number, before: () => Promise<void>, again = false): Database {
    let opened = 0;
    return new Proxy(db, {
        get(target, key) {
            if (key !== 'transaction') return member(target, key);
            return async (work: Parameters<Database['transaction']>[0], config?: Parameters<Database['transaction']>[1]) => {
                opened += 1;
                if (opened === n || (again && opened > n)) await before();
                return target.transaction(work, config);
            };
        },
    });
}

/** The delays of the runners' timers armed while `run` runs: setTimeout's of `wake`, the schedule's. */
export async function wakes(t: TestContext, run: () => Promise<unknown>): Promise<number[]> {
    const actual = globalThis.setTimeout;
    const delays: number[] = [];
    const mocked = t.mock.method(globalThis, 'setTimeout', ((fn: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) => {
        if (fn.name === 'wake') delays.push(ms ?? 0);
        return actual(fn, ms, ...args);
    }) as typeof setTimeout);
    try {
        await run();
    } finally {
        mocked.mock.restore();
    }
    return delays;
}
