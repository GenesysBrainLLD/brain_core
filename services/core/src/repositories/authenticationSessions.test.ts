// The sessions' statements on Postgres: the one predicate of a live session in its two reads, the revocations that close
// what is not revoked, the subject's transaction and its barrier, what the tables refuse whoever writes them, a failure
// reduced to its code, and the plan of the lookup every request makes. The session layer that drives them, and the
// interleavings of a mint and a barrier, are held in services/core/src/session/sessions.test.ts.
//
// Needs a server, as the other suites here (testing/scratchDatabase.ts).

import { after, before, beforeEach, test } from 'node:test';
import { heldWaitsReach } from './testing/waits.ts';
import assert from 'node:assert/strict';
import postgres from 'postgres';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { connectDatabase, type Database, type Transaction } from '../../../../packages/db/src/index.ts';
import { bearerSecretHash, mintBearerSecret, type BearerSecretHash } from '../bearer/bearerSecret.ts';
import type { NewSession, SessionProof } from '../session/ports.ts';
import { PostgresSessionStore, SessionStoreFailure } from './authenticationSessions.ts';
import { readSearchFactsUnderSession } from './spaceReadFacts.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { SESSION_KEY } from '../session/testing/boundClient.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase(); });
after(async () => { await s?.drop(); });
beforeEach(async () => { await s.sql`DELETE FROM core.authentication_sessions; DELETE FROM core.authentication_barriers`.simple(); });

const T0 = Date.UTC(2026, 9, 19, 12, 0, 0);
const at = (ms: number) => new Date(T0 + ms);
const proofOf = (bearer: string, ms: number): SessionProof => ({ tokenHash: bearerSecretHash(bearer), at: T0 + ms, thumbprint: null });
/** The session a read found, or null. */
const sessionOf = async (store: PostgresSessionStore, proof: SessionProof) => {
    const read = await store.resolve(proof);
    return typeof read === 'string' ? null : read;
};
/** Whether a logout's statement revoked the row. */
const revokedBy = async (store: PostgresSessionStore, proof: SessionProof) => (await store.revoke(proof)).revoked;

/** A session stored for `subject` in a mint's transaction, the barrier not read: the store's own step, as a fixture. */
const insert = (store: PostgresSessionStore, subject: string, row: NewSession) => store.forSubject(subject, 'mint', (tx) => tx.insert(row));

/** Every session of `subject` not revoked yet, revoked behind its exclusive lock, stamped `ms`: how many. */
const revokeAll = (store: PostgresSessionStore, subject: string, ms: number) => store.forSubject(subject, 'revoke', (tx) => tx.revokeAll(ms));

/** What a write the table refuses fails with: the SQLSTATE and the constraint. */
async function refusal(write: Promise<unknown>): Promise<string> {
    try {
        await write;
        return 'written';
    } catch (e) {
        const err = e as { code?: string; constraint_name?: string };
        return `${err.code} ${err.constraint_name}`;
    }
}

/**
 * The bound of a test that holds the subject's lock and waits on what the store does beside it: a wait with no end fails
 * the test there, where Node 24's runner keeps a process alive as long as a test is pending. The waits take milliseconds.
 */
const WAITS = { timeout: 20_000 };

/**
 * `waited`, or a rejection with the reason of the test's own signal, which node:test aborts when the test's bound passes:
 * so that what follows a wait with no end -- the finally that lets the held lock go and ends a client -- runs then too.
 */
function untilTheBound<T>(signal: AbortSignal, waited: Promise<T>): Promise<T> {
    return Promise.race([waited, new Promise<never>((_, reject) => {
        if (signal.aborted) reject(signal.reason);
        else signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    })]);
}

test('the table refuses a bearer stored in clear, a digest in capitals, a session that ends as it starts, and a revocation before it', async () => {
    const insert = (row: { tokenHash: string; created: number; expires: number; revoked?: number }) => s.sql`
        INSERT INTO core.authentication_sessions (token_hash, subject, created_at, expires_at, revoked_at, profile, session_use, client_key_jwk, client_key_thumbprint, minted_key_thumbprint)
        VALUES (${row.tokenHash}, 'alice', ${at(row.created)}, ${at(row.expires)}, ${row.revoked === undefined ? null : at(row.revoked)}, 'bound', 'data', ${s.sql.json(SESSION_KEY.jwk as never)}, ${SESSION_KEY.thumbprint}, ${SESSION_KEY.thumbprint})`;
    const bearer = mintBearerSecret();
    const digest = bearerSecretHash(bearer);
    assert.deepEqual([
        await refusal(insert({ tokenHash: bearer, created: 0, expires: 1 })),
        await refusal(insert({ tokenHash: digest.toUpperCase(), created: 0, expires: 1 })),
        await refusal(insert({ tokenHash: digest, created: 0, expires: 0 })),
        await refusal(insert({ tokenHash: digest, created: 0, expires: 1, revoked: -1 })),
        await refusal(insert({ tokenHash: digest, created: 0, expires: 1, revoked: 0 })),
        await refusal(insert({ tokenHash: digest, created: 0, expires: 1 })),
    ], [
        '23514 authentication_sessions_token_hash_format_chk',
        '23514 authentication_sessions_token_hash_format_chk',
        '23514 authentication_sessions_lifetime_chk',
        '23514 authentication_sessions_revoked_at_chk',
        'written',
        '23505 authentication_sessions_token_hash_uk',
    ]);
});

test('the barrier\'s table refuses a blank subject, and a second barrier of one subject', async () => {
    const bar = (subject: string) => s.sql`INSERT INTO core.authentication_barriers (subject, barred_at) VALUES (${subject}, ${at(0)})`;
    assert.deepEqual([await refusal(bar(' \t')), await refusal(bar('alice')), await refusal(bar('alice'))], [
        '23514 authentication_barriers_subject_chk',
        'written',
        '23505 authentication_barriers_pk',
    ]);
});

test('a failed statement is reduced to its code, and carries neither the digest nor the subject', async () => {
    const store = new PostgresSessionStore(s.db);
    const tokenHash = bearerSecretHash(mintBearerSecret());
    const subject = 'subject-who-must-not-be-logged';
    const row = { use: 'data' as const, key: SESSION_KEY, tokenHash, createdAt: at(0), expiresAt: at(60_000) };
    await insert(store, subject, row);
    const failure = await insert(store, subject, row).then(() => null, (e: unknown) => e);
    assert.ok(failure instanceof SessionStoreFailure);
    assert.equal(failure.code, '23505');
    assert.equal(failure.cause, undefined);
    const shown = `${failure.message} ${failure.stack ?? ''} ${JSON.stringify(failure)}`;
    for (const secret of [tokenHash, subject]) assert.ok(!shown.includes(secret), secret);
});

test('the subject\'s transaction: a lock it cannot take fails it reduced to a code, and what the work throws comes out as it was, nothing written', WAITS, async (t) => {
    const store = new PostgresSessionStore(s.db);
    const subject = 'subject-who-must-not-be-logged';
    // A revocation holds the subject's lock; a mint on a connection that waits a millisecond at most for a lock fails.
    const u = new URL(maintenanceUrl());
    u.pathname = `/${s.name}`;
    const impatient = postgres(u.toString(), { max: 1, onnotice: () => {}, connection: { lock_timeout: 1 } });
    let release!: () => void;
    const released = new Promise<void>((r) => { release = r; });
    let held!: () => void;
    const holding = new Promise<void>((r) => { held = r; });
    const revocation = store.forSubject(subject, 'revoke', async () => { held(); await released; });
    // At the bound the revocation lets the subject's lock go, so a mint still waiting on it ends and the tests after this
    // one find the lock free; each wait below ends there too, and the finally ends the client.
    t.signal.addEventListener('abort', release, { once: true });
    try {
        await untilTheBound(t.signal, holding);
        const failure = await untilTheBound(t.signal,
            new PostgresSessionStore(drizzle(impatient)).forSubject(subject, 'mint', (tx) => tx.barred()).then(() => null, (e: unknown) => e));
        assert.ok(failure instanceof SessionStoreFailure, String(failure));
        assert.equal(failure.code, '55P03');
        const shown = `${failure.message} ${failure.stack ?? ''} ${JSON.stringify(failure)}`;
        assert.ok(!shown.includes(subject), 'the subject, in the key of the lock, reached the failure');
    } finally {
        release();
        await revocation;
        await impatient.end({ timeout: 5 });
    }
    // The work's own failure, rolled back: the session it inserted is not there.
    class Refused extends Error {}
    const thrown = new Refused('the work refused');
    const caught = await store.forSubject(subject, 'mint', async (tx) => {
        await tx.insert({ use: 'data', key: SESSION_KEY, tokenHash: bearerSecretHash(mintBearerSecret()), createdAt: at(0), expiresAt: at(60_000) });
        throw thrown;
    }).then(() => null, (e: unknown) => e);
    assert.equal(caught, thrown);
    assert.equal(Number((await s.sql`SELECT count(*) AS n FROM core.authentication_sessions`)[0].n), 0);
    // The control: the same work, not refusing, writes its row.
    await insert(store, subject, { use: 'data', key: SESSION_KEY, tokenHash: bearerSecretHash(mintBearerSecret()), createdAt: at(0), expiresAt: at(60_000) });
    assert.equal(Number((await s.sql`SELECT count(*) AS n FROM core.authentication_sessions`)[0].n), 1);
});

// @lesson -- the level is the client's, named in its BEGIN: red if the product's client named none. At REPEATABLE READ a transaction keeps the
// snapshot of its first statement, the lock's, taken before the wait: a mint that waited for a barrier read none and minted beside it.
test('@lesson a transaction of a subject\'s sessions runs at READ COMMITTED, the level its client names, on a database whose default is REPEATABLE READ: a mint that waits on a bar\'s lock reads the barrier after the wait and mints nothing; through a client that names no level it mints beside it', WAITS, async (t) => {
    const u = new URL(maintenanceUrl());
    u.pathname = `/${s.name}`;
    await s.sql.unsafe(`ALTER DATABASE "${s.name}" SET default_transaction_isolation = 'repeatable read'`);
    const product = connectDatabase(u.toString(), { max: 2 });
    const plain = postgres(u.toString(), { max: 1, onnotice: () => {} });
    const subject = 'subject-of-the-level';
    /** A bar holding the subject's exclusive lock until released, and a mint through `minter` that waits on it: what the mint did. */
    const raced = async (minter: PostgresSessionStore): Promise<string> => {
        let release!: () => void;
        const released = new Promise<void>((resolve) => { release = resolve; });
        let barred!: () => void;
        const holding = new Promise<void>((resolve) => { barred = resolve; });
        const bar = new PostgresSessionStore(product.db).forSubject(subject, 'revoke', async (tx) => { await tx.bar(T0); barred(); await released; });
        await holding;
        const mint = minter.forSubject(subject, 'mint', async (tx) => ((await tx.standing(0)) === 'barred' ? 'barred'
            : (await tx.insert({ use: 'data', key: SESSION_KEY, tokenHash: bearerSecretHash(mintBearerSecret()), createdAt: at(0), expiresAt: at(60_000) }), 'minted')));
        await heldWaitsReach(t, s.sql, s.name, 1, 'the mint, on the bar\'s lock', mint);
        release();
        await bar;
        const done = await mint;
        await s.sql`DELETE FROM core.authentication_sessions; DELETE FROM core.authentication_barriers`.simple();
        return done;
    };
    try {
        assert.equal(await raced(new PostgresSessionStore(product.db)), 'barred', 'the product\'s client: the barrier read after the wait, nothing minted');
        assert.equal(await raced(new PostgresSessionStore(drizzle(plain))), 'minted', 'a client that names no level: a session beside the barrier');
    } finally {
        await plain.end({ timeout: 5 });
        await product.close();
        await s.sql.unsafe(`ALTER DATABASE "${s.name}" RESET default_transaction_isolation`);
    }
});

// @lesson -- red with a kill's commit set by its statement's text alone, `on` whatever the session says (authenticationSessions.ts,
// durableCommit): `remote_apply` lowered. Read inside the kill's own transaction, on the product's client, for a session at each setting:
// `local` at least, the session's own where it asks more; a mint's transaction, and the same pooled connection after the kill, at the
// session's own.
test('a kill commits at least as durably as `local`, and never below its session\'s setting; a mint\'s transaction and the pooled connection after the kill at the session\'s own', async () => {
    const SETTINGS = [['off', 'local'], ['local', 'local'], ['remote_write', 'remote_write'], ['on', 'on'], ['remote_apply', 'remote_apply']] as const;
    const read = async (on: Database | Transaction) => String((await on.execute<{ v: string }>(sql`SELECT pg_catalog.current_setting('synchronous_commit') AS v`))[0]?.v);
    // Every setting read before any is compared: a commit set wrong shows each setting it is wrong at.
    const found: Record<string, { readonly inKill: string; readonly inMint: string; readonly after: string }> = {};
    const wanted: Record<string, { readonly inKill: string; readonly inMint: string; readonly after: string }> = {};
    for (const [session, kill] of SETTINGS) {
        const u = new URL(maintenanceUrl());
        u.pathname = `/${s.name}`;
        u.searchParams.set('synchronous_commit', session);
        const product = connectDatabase(u.toString(), { max: 1 });
        try {
            // The product's transaction as the store opens it, seen by the suite: the setting read on the kill's own transaction.
            const seen: { tx?: Transaction } = {};
            const db = new Proxy(product.db, {
                get(target, prop) {
                    if (prop === 'transaction') {
                        return (work: (tx: Transaction) => Promise<unknown>, config?: unknown) =>
                            (target.transaction as (w: (tx: Transaction) => Promise<unknown>, c?: unknown) => Promise<unknown>).call(target, async (tx) => { seen.tx = tx; return work(tx); }, config);
                    }
                    const value: unknown = Reflect.get(target, prop, target);
                    return typeof value === 'function' ? value.bind(target) : value;
                },
            });
            const store = new PostgresSessionStore(db);
            const inKill = await store.forSubject('TEST-durable', 'revoke', async (tx) => {
                const v = await read(seen.tx as Transaction);
                await tx.closeFamilies(T0, 'revoked');
                return v;
            });
            const inMint = await store.forSubject('TEST-durable', 'mint', async () => read(seen.tx as Transaction));
            found[session] = { inKill, inMint, after: await read(product.db) };
            wanted[session] = { inKill: kill, inMint: session, after: session };
        } finally {
            await product.close();
        }
    }
    assert.deepEqual(found, wanted);
});

test('a readmission lifts its own subject\'s barrier, and no other\'s', async () => {
    const store = new PostgresSessionStore(s.db);
    for (const subject of ['alice', 'bob']) assert.equal(await store.forSubject(subject, 'revoke', (tx) => tx.bar(T0)), true);
    assert.equal(await store.readmit('alice'), true);
    assert.deepEqual(await Promise.all(['alice', 'bob'].map((subject) => store.forSubject(subject, 'mint', (tx) => tx.barred()))), [false, true]);
    const rows = await s.sql`SELECT subject FROM core.authentication_barriers ORDER BY subject`;
    assert.deepEqual(rows.map((r) => r.subject), ['bob']);
});

test('a barrier: written once, read by the mint\'s transaction, lifted by a readmission, and its sessions stay revoked', async () => {
    const store = new PostgresSessionStore(s.db);
    const bearer = mintBearerSecret();
    await insert(store, 'alice', { use: 'data', key: SESSION_KEY, tokenHash: bearerSecretHash(bearer), createdAt: at(0), expiresAt: at(3_600_000) });
    const barred = () => store.forSubject('alice', 'mint', (tx) => tx.barred());
    assert.equal(await barred(), false);
    assert.deepEqual(await store.forSubject('alice', 'revoke', async (tx) => [await tx.bar(T0 + 1_000), await tx.revokeAll(T0 + 1_000)]), [true, 1]);
    assert.deepEqual(await store.forSubject('alice', 'revoke', async (tx) => [await tx.bar(T0 + 2_000), await tx.revokeAll(T0 + 2_000)]), [false, 0]);
    assert.equal(await barred(), true);
    // Another subject's is its own.
    assert.equal(await store.forSubject('bob', 'mint', (tx) => tx.barred()), false);
    const [row] = await s.sql`SELECT subject, barred_at FROM core.authentication_barriers`;
    assert.deepEqual([row.subject, row.barred_at.getTime() - T0], ['alice', 1_000]);
    assert.equal(await store.readmit('alice'), true);
    assert.equal(await store.readmit('alice'), false);
    assert.equal(await barred(), false);
    assert.equal(await sessionOf(store, proofOf(bearer, 3_000)), null);
});

/** Rolls a transaction back once its body has run, carrying the body's value out. */
class RolledBack<T> extends Error {
    readonly value: T;
    constructor(value: T) {
        super('rolled back');
        this.value = value;
    }
}

test('live is one predicate: the read alone and the read inside the facts agree at every instant around an end and a revocation, and the logout closes every row not revoked, ended or not', async () => {
    const store = new PostgresSessionStore(s.db);
    const ended = mintBearerSecret();
    const revoked = mintBearerSecret();
    const unknown = mintBearerSecret();
    await insert(store, 'alice', { use: 'data', key: SESSION_KEY, tokenHash: bearerSecretHash(ended), createdAt: at(0), expiresAt: at(60_000) });
    await insert(store, 'bob', { use: 'data', key: SESSION_KEY, tokenHash: bearerSecretHash(revoked), createdAt: at(0), expiresAt: at(3_600_000) });
    assert.equal(await revokedBy(store, proofOf(revoked, 30_000)), true);
    const answers: string[] = [];
    for (const [label, bearer] of [['ended', ended], ['revoked', revoked], ['unknown', unknown]] as const) {
        for (const ms of [-1, 0, 29_999, 30_000, 59_999, 60_000, 60_001, 3_600_000]) {
            const proof = proofOf(bearer, ms);
            const alone = (await sessionOf(store, proof))?.subject ?? null;
            const inside = (await readSearchFactsUnderSession(s.db, { projectId: 'prj-none' }, proof)).session?.subject ?? null;
            // The logout, in a transaction rolled back, so that each instant finds the rows as they were.
            const logout = await s.db.transaction(async (tx) => { throw new RolledBack(await revokedBy(new PostgresSessionStore(tx), proof)); })
                .then(() => { throw new Error('not rolled back'); }, (e: unknown) => {
                    if (e instanceof RolledBack) return e.value as boolean;
                    throw e;
                });
            answers.push(`${label} at ${ms}: ${alone} ${inside} ${logout}`);
        }
    }
    // The ended session lives before its end, and not at it; the revoked one is refused at every instant, the predicate reading revoked_at
    // as present whatever it says; the unknown bearer names none. The logout closes the ended session at every instant too: it chooses by
    // the digest and what is not revoked, since a reader whose clock is behind its own may still read the session live.
    assert.deepEqual(answers, [
        'ended at -1: alice alice true', 'ended at 0: alice alice true', 'ended at 29999: alice alice true', 'ended at 30000: alice alice true',
        'ended at 59999: alice alice true', 'ended at 60000: null null true', 'ended at 60001: null null true', 'ended at 3600000: null null true',
        'revoked at -1: null null false', 'revoked at 0: null null false', 'revoked at 29999: null null false', 'revoked at 30000: null null false',
        'revoked at 59999: null null false', 'revoked at 60000: null null false', 'revoked at 60001: null null false', 'revoked at 3600000: null null false',
        'unknown at -1: null null false', 'unknown at 0: null null false', 'unknown at 29999: null null false', 'unknown at 30000: null null false',
        'unknown at 59999: null null false', 'unknown at 60000: null null false', 'unknown at 60001: null null false', 'unknown at 3600000: null null false',
    ]);
});

test('a revocation stamped by a clock behind the one that minted the session revokes it, at the session\'s creation', async () => {
    // @lesson -- red with the logout or the revocation of a subject stamped with its own instant alone (authenticationSessions.ts, revoke,
    // revokeAll): a process whose clock is behind the one that minted a session writes a revocation before the authentication, which
    // authentication_sessions_revoked_at_chk refuses: the logout fails with 23514, and a subject's revocation fails whole for that one row.
    const store = new PostgresSessionStore(s.db);
    const ahead = mintBearerSecret();
    const behind = mintBearerSecret();
    await insert(store, 'alice', { use: 'data', key: SESSION_KEY, tokenHash: bearerSecretHash(ahead), createdAt: at(10_000), expiresAt: at(70_000) });
    await insert(store, 'alice', { use: 'data', key: SESSION_KEY, tokenHash: bearerSecretHash(behind), createdAt: at(0), expiresAt: at(60_000) });
    assert.equal(await revokeAll(store, 'alice', T0 + 5_000), 2);
    const rows = await s.sql`SELECT created_at, revoked_at FROM core.authentication_sessions ORDER BY created_at`;
    assert.deepEqual(rows.map((r) => [r.created_at.getTime() - T0, r.revoked_at.getTime() - T0]), [[0, 5_000], [10_000, 10_000]]);
    const third = mintBearerSecret();
    await insert(store, 'alice', { use: 'data', key: SESSION_KEY, tokenHash: bearerSecretHash(third), createdAt: at(20_000), expiresAt: at(80_000) });
    assert.equal(await revokedBy(store, proofOf(third, 15_000)), true);
    const [row] = await s.sql`SELECT revoked_at FROM core.authentication_sessions WHERE token_hash = ${bearerSecretHash(third)}`;
    assert.equal(row.revoked_at.getTime() - T0, 20_000);
});

test('a revocation chooses its rows by what it names, never by its instant: 2 s ahead of a reader, it closes the session the reader still reads live', async () => {
    // @lesson -- red with the logout, or the revocation of a subject, choosing its rows by the reads' predicate at the revoker's instant
    // (authenticationSessions.ts, revoke, revokeAll): a revoker whose clock runs ahead of a reader's skips a session that reader still reads
    // live, the logout answers false, the revocation counts none, and the session goes on being accepted, alone and inside the facts.
    const store = new PostgresSessionStore(s.db);
    const reader = 3_599_000;
    const revoker = reader + 2_000;
    for (const operation of ['logout', 'subject'] as const) {
        await s.sql`DELETE FROM core.authentication_sessions`;
        const bearer = mintBearerSecret();
        await insert(store, 'alice', { use: 'data', key: SESSION_KEY, tokenHash: bearerSecretHash(bearer), createdAt: at(0), expiresAt: at(3_600_000) });
        const inside = async () => (await readSearchFactsUnderSession(s.db, { projectId: 'prj-none' }, proofOf(bearer, reader))).session?.subject ?? null;
        // The control: a second from its end on the reader's clock, a second past it on the revoker's.
        assert.equal((await sessionOf(store, proofOf(bearer, reader)))?.subject, 'alice', operation);
        assert.equal(await inside(), 'alice', operation);
        assert.equal(await sessionOf(store, proofOf(bearer, revoker)), null, operation);
        const closed = operation === 'logout' ? await revokedBy(store, proofOf(bearer, revoker)) : await revokeAll(store, 'alice', T0 + revoker);
        assert.equal(closed, operation === 'logout' ? true : 1, operation);
        assert.equal(await sessionOf(store, proofOf(bearer, reader)), null, operation);
        assert.equal(await inside(), null, operation);
        const [row] = await s.sql`SELECT revoked_at FROM core.authentication_sessions`;
        assert.equal(row.revoked_at.getTime() - T0, revoker, operation);
    }
});

test('a revocation of a subject counts the rows it closed, live and ended alike, each once, and moves no earlier stamp', async () => {
    // The count is of rows: every session of the subject not revoked yet, an ended one included, since whether it has
    // ended is a reader's clock's to say. A row revoked before is chosen by neither revocation again.
    const store = new PostgresSessionStore(s.db);
    const live = mintBearerSecret();
    const ended = mintBearerSecret();
    const loggedOut = mintBearerSecret();
    const bobs = mintBearerSecret();
    await insert(store, 'alice', { use: 'data', key: SESSION_KEY, tokenHash: bearerSecretHash(live), createdAt: at(0), expiresAt: at(3_600_000) });
    await insert(store, 'alice', { use: 'data', key: SESSION_KEY, tokenHash: bearerSecretHash(ended), createdAt: at(-7_200_000), expiresAt: at(-3_600_000) });
    await insert(store, 'alice', { use: 'data', key: SESSION_KEY, tokenHash: bearerSecretHash(loggedOut), createdAt: at(0), expiresAt: at(3_600_000) });
    await insert(store, 'bob', { use: 'data', key: SESSION_KEY, tokenHash: bearerSecretHash(bobs), createdAt: at(0), expiresAt: at(3_600_000) });
    assert.equal(await revokedBy(store, proofOf(loggedOut, 500)), true);
    assert.equal(await revokeAll(store, 'alice', T0 + 1_000), 2);
    assert.equal(await revokeAll(store, 'alice', T0 + 2_000), 0);
    assert.equal(await revokedBy(store, proofOf(ended, 3_000)), false);
    const stamps = await s.sql`SELECT token_hash, revoked_at FROM core.authentication_sessions`;
    const stamp = new Map(stamps.map((r) => [r.token_hash, r.revoked_at === null ? null : r.revoked_at.getTime() - T0]));
    assert.deepEqual([live, ended, loggedOut, bobs].map((b) => stamp.get(bearerSecretHash(b))), [1_000, 1_000, 500, null]);
    // The control: bob's session is still live, and his own revocation counts it.
    assert.equal((await sessionOf(store, proofOf(bobs, 2_000)))?.subject, 'bob');
    assert.equal(await revokeAll(store, 'bob', T0 + 2_000), 1);
});

test('a subject no row can hold is sent to no statement: its transaction is refused, and a readmission finds no barrier', async () => {
    const u = new URL(maintenanceUrl());
    u.pathname = `/${s.name}`;
    const sent: string[] = [];
    const client = postgres(u.toString(), { max: 1, onnotice: () => {}, debug: (_connection, text) => { sent.push(text); } });
    try {
        const store = new PostgresSessionStore(drizzle(client));
        assert.equal(await revokeAll(store, 'alice', T0), 0);
        assert.equal(await store.readmit('alice'), false);
        const before = sent.length;
        assert.ok(before > 0, 'the control: a transaction and a readmission of a storable subject are sent');
        for (const subject of [`a${String.fromCharCode(0)}b`, `${String.fromCharCode(0xdc00)}x`]) {
            await assert.rejects(revokeAll(store, subject, T0), TypeError, JSON.stringify(subject));
            await assert.rejects(store.forSubject(subject, 'mint', (tx) => tx.barred()), TypeError, JSON.stringify(subject));
            assert.equal(await store.readmit(subject), false);
        }
        assert.equal(sent.length, before);
    } finally {
        await client.end({ timeout: 5 });
    }
});

// ------------------------------------------------------------------------------------------------ the lookup's plan

type PlanNode = { 'Node Type': string; 'Relation Name'?: string; 'Index Name'?: string; Plans?: PlanNode[] };

/** Every scan of core.authentication_sessions a statement's plan holds, as `node index`. */
async function sessionScans(statement: { text: string; params: unknown[] }, run: Pick<ScratchDatabase['sql'], 'unsafe'> = s.sql): Promise<string[]> {
    const [{ 'QUERY PLAN': [root] }] = await run.unsafe(`EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF, FORMAT JSON) ${statement.text}`, statement.params as never[]);
    const scans: string[] = [];
    const walk = (node: PlanNode) => {
        if (node['Relation Name'] === 'authentication_sessions') scans.push(`${node['Node Type']} ${node['Index Name'] ?? '-'}`);
        for (const child of node.Plans ?? []) walk(child);
    };
    walk(root.Plan as PlanNode);
    return scans;
}

test('the lookup every request makes probes the digest\'s unique index, on its own and inside the facts; without the index it reads the table', async () => {
    // One session whose bearer the lookup presents, and twenty thousand rows of a thousand subjects beside it, edge credentials
    // its children, the plainest rows the table takes with no key.
    const bearer = mintBearerSecret();
    const store = new PostgresSessionStore(s.db);
    const mother = await insert(store, 'alice', { use: 'data', key: SESSION_KEY, tokenHash: bearerSecretHash(bearer), createdAt: at(0), expiresAt: at(3_600_000) });
    await s.sql`INSERT INTO core.authentication_sessions (token_hash, subject, created_at, expires_at, profile, session_use, audience, parent_session_id)
                SELECT encode(sha256(convert_to('plan-' || n, 'UTF8')), 'hex'), 'subject-' || (n % 1000), ${at(0)}, ${at(900_000)}, 'unbound', 'data', 'edge-rest', ${mother}
                FROM generate_series(1, 20000) AS n`;
    await s.sql`ANALYZE core.authentication_sessions`;
    const u = new URL(maintenanceUrl());
    u.pathname = `/${s.name}`;
    const sent: Array<{ text: string; params: unknown[] }> = [];
    const client = postgres(u.toString(), { max: 1, onnotice: () => {}, debug: (_connection, text, params) => { sent.push({ text, params: [...params] }); } });
    const statements: Record<string, { text: string; params: unknown[] }> = {};
    let barrierRead: { text: string; params: unknown[] } | undefined;
    try {
        const db = drizzle(client);
        const proof = proofOf(bearer, 1_000);
        sent.length = 0;
        assert.equal((await sessionOf(new PostgresSessionStore(db), proof))?.subject, 'alice');
        statements.alone = sent.filter((x) => /authentication_sessions/.test(x.text))[0];
        sent.length = 0;
        assert.equal((await readSearchFactsUnderSession(db, { projectId: 'prj-none' }, proof)).session?.subject, 'alice');
        statements.inside = sent.filter((x) => /authentication_sessions/.test(x.text))[0];
        sent.length = 0;
        assert.equal(await new PostgresSessionStore(db).forSubject('alice', 'mint', (tx) => tx.barred()), false);
        barrierRead = sent.filter((x) => /authentication_barriers/.test(x.text))[0];
    } finally {
        await client.end({ timeout: 5 });
    }
    // The barrier is the mint's to read: neither read of a session names it, so neither can read it; the mint's
    // transaction does, which is the control.
    assert.deepEqual(Object.entries(statements).map(([form, statement]) => [form, /authentication_barriers/.test(statement.text)]),
        [['alone', false], ['inside', false]]);
    assert.match(barrierRead?.text ?? '', /from "core"\."authentication_barriers" where "core"\."authentication_barriers"\."subject" = \$1$/);
    const plans: Record<string, string[]> = {};
    for (const [form, statement] of Object.entries(statements)) {
        plans[form] = await sessionScans(statement);
        // The control, in a transaction rolled back: without the index the same statement reads the table.
        await s.sql.begin(async (tx) => {
            await tx.unsafe('DROP INDEX core.authentication_sessions_token_hash_uk');
            plans[`${form}, without the index`] = await sessionScans(statement, tx);
            throw new RolledBack(null);
        }).catch((error: unknown) => { if (!(error instanceof RolledBack)) throw error; });
    }
    assert.deepEqual(plans, {
        'alone': ['Index Scan authentication_sessions_token_hash_uk'],
        'alone, without the index': ['Seq Scan -'],
        'inside': ['Index Scan authentication_sessions_token_hash_uk'],
        'inside, without the index': ['Seq Scan -'],
    });
});

test('a proof is a digest the store compares and never the bearer: a digest handed in where a bearer was expected names no session', async () => {
    const store = new PostgresSessionStore(s.db);
    const bearer = mintBearerSecret();
    await insert(store, 'alice', { use: 'data', key: SESSION_KEY, tokenHash: bearerSecretHash(bearer), createdAt: at(0), expiresAt: at(60_000) });
    // The bearer itself where its digest goes is a mistake the type refuses; at run time it names nothing.
    assert.equal(await sessionOf(store, { tokenHash: bearer as BearerSecretHash, at: T0 + 1, thumbprint: null }), null);
    assert.equal(await revokedBy(store, { tokenHash: bearer as BearerSecretHash, at: T0 + 1, thumbprint: null }), false);
    assert.equal((await sessionOf(store, proofOf(bearer, 1)))?.subject, 'alice');
});
