// The indexes that keep whoever wrote a row past the row (writerIndexes.ts), on a database made from the delivered DDL: those rebuilt where a
// deletion took an account or an app's end user are each whose key reads a column declared to hold one, of the tables that deletion takes rows
// from, read here off the indexes' own definitions; one added later is among them; a deletion that leaves the writer there begins no round. And
// the rounds, by a clock of the lesson's: one a day at the most, for every deletion by its beginning and for none since, whoever made it, a
// release before among them; begun once, by however many workers, and lost by none that ends. Needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { WRITER_KINDS, type ColumnKind } from '../schema/columns.ts';
import { columnsHolding } from '../schema/declared.ts';
import { createUpkeepRunner } from '../worker/upkeepRunner.ts';
import { ACCOUNT_ROOTS } from './accountErasure.ts';
import { postgresError } from './postgresError.ts';
import { eraseDocument } from './storeErasure.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { lockWaits, receive, stageWorld, WAITS, watched } from './testing/stageWorld.ts';
import { askUpkeep, claimUpkeep, endUpkeep, NO_END_USER_TAKEN } from './upkeep.ts';
import { beginRound, nextRound, ROUND_MS } from './writerIndexes.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

/** The columns the schema declares to hold one of `kinds`, as `table.column`. */
const declared = (kinds: readonly ColumnKind[]): ReadonlySet<string> => new Set(columnsHolding(kinds).map(({ table, column }) => `${table}.${column}`));

/** Every index of core: its table, whether that is parted or a part, whether the index is valid, its file, and the words of its key as its definition writes each part of it. */
const indexes = async () => (await s.sql<Array<{ name: string; table: string; parted: boolean; valid: boolean; file: string; key: string[] }>>`SELECT x.relname AS name, t.relname AS table,
        t.relkind = 'p' OR t.relispartition AS parted, i.indisvalid AS valid, pg_catalog.pg_relation_filenode(x.oid)::text AS file,
        ARRAY(SELECT pg_catalog.pg_get_indexdef(x.oid, k, true) FROM pg_catalog.generate_series(1, i.indnkeyatts) AS k) AS key
    FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class x ON x.oid = i.indexrelid JOIN pg_catalog.pg_class t ON t.oid = i.indrelid
    WHERE t.relnamespace = 'core'::pg_catalog.regnamespace ORDER BY 1`)
    .map(({ key, ...index }) => ({ ...index, words: key.flatMap((part) => part.match(/[a-z_][a-z0-9_]*/g) ?? []) }));

/** The asks the database holds of `kinds`, each with how many of it were asked and served: a target by its kind and its name. */
const asks = async (...kinds: readonly string[]) => (await s.sql<Array<{ kind: string; target: string; asked: number; served: number }>>`SELECT kind, target, asked::int AS asked, served::int AS served
    FROM core.upkeep_asks WHERE kind = ANY (${[...kinds]}::text[]) ORDER BY kind, target`).map(({ kind, target, asked, served }) => [`${kind}:${target}`, asked, served] as const);

/**
 * The worker's upkeep at `at`, every ask due served: how many indexes it rebuilt. One put off by a snapshot, as an ANALYZE of the server's own may hold one at any moment, is passed again at
 * the same instant. The delays it armed its timers for are added to `wakes`, its next pass's the last.
 */
async function passed(at = Date.now() + 1_000, wakes: number[] = []): Promise<number> {
    const client = watched(s.db);
    const timer = (ms: number) => {
        wakes.push(ms);
        return () => {};
    };
    const runner = createUpkeepRunner({ database: { db: client.db } as DatabaseHandle, now: () => at, timer });
    try {
        do await runner.pass();
        while ((await s.sql`UPDATE core.upkeep_asks SET available_at = ${new Date(at)} WHERE last_failure = 'snapshot_held' RETURNING 1`).length > 0);
    } finally {
        await runner.close();
    }
    return client.sent.filter((word) => word === 'REINDEX').length;
}

const forgotten = () => s.sql`DELETE FROM core.upkeep_asks`;

/** An erasure by account, and an app's end user's deletion, as each asks its upkeep last. */
const erased = () => askUpkeep(s.db, { roots: ACCOUNT_ROOTS, spaces: [] });
const endUserDeleted = () => askUpkeep(s.db, { roots: ['end_users'], spaces: [] });

for (const [whose, taken, kinds, own] of [
    ['an account', erased, ['account', 'owner'], 'authentication_sessions'],
    ['an app\'s end user', endUserDeleted, ['owner', 'end_user'], 'end_users'],
] as const) {
    // @lesson -- red with an index whose key may hold the writer left out (writerIndexes.ts, askWriterIndexes, TAKEN), an expression's or one added since among them, or with one
    // asked of a table no such deletion takes rows from; red with a round for each of the deletions asked before it began; and red with what a rebuild cut short left, the first of its table's
    // by name, asked too, which goes before it is rebuilt, or left.
    test(`where ${whose} is taken, every index whose key reads a column that may hold one is rebuilt once, one added since among them, of the tables the deletion takes rows from and of no other`, WAITS, async (t) => {
        await forgotten();
        await s.sql.unsafe('CREATE INDEX lesson_added_idx ON core.memories (memory_type, owner_id)');
        await s.sql.unsafe('CREATE INDEX lesson_expression_idx ON core.documents ((pg_catalog.md5(owner_id)))');
        await s.sql.unsafe('CREATE INDEX a_lesson_cut_idx_ccnew ON core.memories (owner_id)');
        await s.sql`UPDATE pg_catalog.pg_index SET indisvalid = false WHERE indexrelid = 'core.a_lesson_cut_idx_ccnew'::pg_catalog.regclass`;
        t.after(() => s.sql.unsafe('DROP INDEX IF EXISTS core.lesson_added_idx, core.lesson_expression_idx, core.a_lesson_cut_idx_ccnew'));
        const holds = declared(kinds);
        const before = await indexes();
        const reading = before.filter(({ table, valid, words }) => valid && words.some((word) => holds.has(`${table}.${word}`)));
        await taken();
        await taken();
        const rebuilds = await passed();
        const after = await indexes();
        const made = after.filter(({ name, file }) => before.find((index) => index.name === name)?.file !== file);
        const tables = new Set(made.map(({ table }) => table));
        assert.deepEqual(made.map(({ name }) => name), reading.filter(({ table }) => tables.has(table)).map(({ name }) => name), 'every one of a table, by its own definition, and no other');
        assert.equal(rebuilds, made.length, 'each once');
        for (const table of ['documents', 'memories', 'ingest_jobs', 'conversations', 'vocabulary_counts', own]) assert.ok(tables.has(table), `${table}: a table the deletion takes rows from`);
        for (const table of ['audit_logs', 'projects', 'cluster_members', 'api_keys']) assert.ok(!tables.has(table), `${table}: a table it leaves`);
        assert.deepEqual(['lesson_added_idx', 'lesson_expression_idx'].filter((name) => !made.some((index) => index.name === name)), [], 'the two added since');
        assert.ok(!after.some(({ name }) => name === 'a_lesson_cut_idx_ccnew'), 'what a rebuild cut short left, gone');
        assert.deepEqual([await asks('index'), (await asks('root', 'table')).filter(([, asked, served]) => asked !== served)], [[], []], 'every ask served');
    });
}

// @lesson -- red with a document's deletion counted among those that take a writer (writerIndexes.ts, WRITERS, counts), who is there and whose other rows the indexes hold; or one put off
// before its last step (upkeep.ts, NO_END_USER_TAKEN).
test('a deletion that leaves the writer there begins no round: a document\'s, a project\'s or an end user\'s put off before its row goes', WAITS, async () => {
    await forgotten();
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: 'TEST The ledger closes in March.' });
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: written.documentId }), { erased: true });
    await askUpkeep(s.db, { roots: ['projects', NO_END_USER_TAKEN], spaces: [] });
    await askUpkeep(s.db, { roots: ['end_users', NO_END_USER_TAKEN], spaces: [] });
    await passed();
    assert.ok((await asks('table')).some(([target, asked, served]) => target === 'table:documents' && asked === served), 'the control: its tables vacuumed');
    assert.deepEqual([await asks('index', 'round'), await nextRound(s.db, Date.now())], [[], null], 'no round begun, and none waited for');
});

// @lesson -- red with a round for each deletion, or for those of a day before the day is over (writerIndexes.ts, beginRound, ROUND_MS): an app whose users leave one an hour had the
// indexes rebuilt every hour; with the day counted from a round's end, from the first round or from a deletion, or kept past it with nothing asked; and with a deletion that waits for the next
// lost (nextRound), or served only once something else woke the worker (worker/upkeepRunner.ts, nextDue).
test('the indexes are rebuilt in rounds, one a day at the most: at the first deletion that takes a writer, and a day after that round began for every one since, together', WAITS, async () => {
    await forgotten();
    const at = Date.now() + 1_000;
    const hour = 60 * 60_000;
    await erased();
    const all = await passed(at);
    assert.ok(all > 5, 'the first has them rebuilt at once');
    assert.deepEqual([await passed(at + hour), await nextRound(s.db, at + hour)], [0, null], 'none waits');
    await erased();
    const wakes: number[] = [];
    assert.deepEqual([await passed(at + 2 * hour, wakes), await nextRound(s.db, at + 2 * hour), wakes.at(-1)], [0, at + ROUND_MS, ROUND_MS - 2 * hour],
        'the second waits for a day after the first round began, and the worker wakes for it then');
    await erased();
    await endUserDeleted();
    assert.equal(await passed(at + ROUND_MS - 1), 0);
    const both = await passed(at + ROUND_MS);
    assert.ok(both > all, 'the three together, an end user\'s indexes among them');
    await erased();
    assert.deepEqual([await passed(at + ROUND_MS + hour), await nextRound(s.db, at + ROUND_MS + hour)], [0, at + 2 * ROUND_MS], 'a day from the last round, not from the first');
    assert.equal(await passed(at + 2 * ROUND_MS), all);
    assert.deepEqual([await passed(at + 2 * ROUND_MS + hour), await nextRound(s.db, at + 2 * ROUND_MS + hour)], [0, null]);
    await erased();
    assert.equal(await passed(at + 4 * ROUND_MS), all, 'days with none asked: the next has its own at once');
});

// @lesson -- red with a deletion made while a round runs counted among those the round began for (writerIndexes.ts, TAKEN, owed): what it took after an index was rebuilt stayed in it, and
// nobody asked for it again; and with a round begun before the tables of its deletion were asked (WAITED_FOR), its indexes rebuilt over the rows that their vacuums were to take.
test('a deletion made while a round runs is the next round\'s, and the round goes on to its end', WAITS, async () => {
    await forgotten();
    const at = Date.now() + 1_000;
    await erased();
    await beginRound(s.db, at);
    assert.deepEqual([await asks('index', 'round'), await nextRound(s.db, at)], [[], null], 'none while the tables of the deletion are yet to be asked: their vacuums come first');
    await askedOf(at);
    await beginRound(s.db, at);
    const asked = (await asks('index')).length;
    assert.ok(asked > 5);
    const claim = (await claimUpkeep(s.db, at, randomUUID(), 60_000))!;
    assert.equal(claim.kind, 'index');
    await endUpkeep(s.db, claim, at);
    await erased();
    assert.equal(await passed(at + 1), asked - 1, 'the rest of the round, and no more');
    assert.deepEqual([await asks('index'), await nextRound(s.db, at)], [[], at + ROUND_MS]);
    assert.equal(await passed(at + ROUND_MS), asked, 'the next, for the one made meanwhile');
});

/** The roots asked so far served at `at`, their tables asked and vacuumed: what a round waits for. */
async function askedOf(at: number): Promise<void> {
    for (;;) {
        const [next] = await s.sql<Array<{ kind: string; target: string }>>`SELECT kind, target FROM core.upkeep_asks WHERE asked > served AND kind IN ('root', 'table') LIMIT 1`;
        if (next === undefined) return;
        await s.sql`UPDATE core.upkeep_asks SET served = asked, available_at = ${new Date(at)} WHERE kind = ${next.kind} AND target = ${next.target}`;
    }
}

// @lesson -- red with an index that a round before left still waiting counted rebuilt for the next by a rebuild that began before it (writerIndexes.ts, askWriterIndexes, asked + 1; upkeep.ts,
// endUpkeep), or rebuilt under a snapshot older than the next (horizon): what a deletion between the two took stayed in the index.
test('an index still waiting a day later serves both rounds: a rebuild begun before the second ends it for neither, and one begun since for both', WAITS, async () => {
    await forgotten();
    const at = Date.now() + 1_000;
    await erased();
    await askedOf(at);
    await beginRound(s.db, at);
    const before = await asks('index');
    const late = (await claimUpkeep(s.db, at, randomUUID(), 2 * ROUND_MS))!;
    await erased();
    await askedOf(at);
    await beginRound(s.db, at + ROUND_MS);
    assert.deepEqual(await asks('index'), before.map(([target]) => [target, 2, 2]), 'one row each, asked of two rounds');
    assert.equal((await s.sql`SELECT DISTINCT horizon FROM core.upkeep_asks WHERE kind IN ('round', 'index')`).length, 1, 'no snapshot older than the second round is left when one is rebuilt');
    await endUpkeep(s.db, late, at + ROUND_MS);
    assert.equal((await asks('index')).length, before.length, 'the rebuild that began before the second round ends nothing');
    assert.equal(await passed(at + ROUND_MS + 1), before.length);
    assert.deepEqual([await asks('index'), await nextRound(s.db, at)], [[], null]);
});

// @lesson -- red with the next round waited for to the instant that a clock long ahead set (writerIndexes.ts, setAhead), as the worker looks for when to wake (nextRound) or as it begins it
// (beginRound), and with an index of that round left to the instant it was given (askWriterIndexes): a machine that started with a wrong year kept whoever was deleted after for as long.
test('a round begun on a clock long ahead holds the next no longer than any other, nor an index that it left waiting', WAITS, async () => {
    await forgotten();
    const at = Date.now() + 1_000;
    await erased();
    await askedOf(at);
    await beginRound(s.db, at + 400 * ROUND_MS);
    const asked = (await asks('index')).length;
    assert.ok(asked > 5);
    assert.equal(await passed(at), 0, 'the control: none of them is due');
    await erased();
    assert.deepEqual([await passed(at), await asks('index')], [asked, []], 'every index, by the round of the next deletion');
    await erased();
    assert.deepEqual([await passed(at + 1), await nextRound(s.db, at + 1)], [0, at + ROUND_MS], 'a day from that one, as ever');
});

// @lesson -- red with a round begun by each of the workers that look at once (writerIndexes.ts, beginRound, the row's instant read again as it is written), or begun again, or lost, by one
// that starts where another ended.
test('a round is begun once, by however many workers at once, and ends with whoever goes on where the one that began it is gone', WAITS, async (t) => {
    await forgotten();
    const at = Date.now() + 1_000;
    await erased();
    await askedOf(at);
    let commit!: () => void;
    const committed = new Promise<void>((resolve) => { commit = resolve; });
    let wrote!: () => void;
    const written = new Promise<void>((resolve) => { wrote = resolve; });
    const transaction: typeof s.db.transaction = (work) => s.db.transaction(async (tx) => {
        const begun = await work(tx);
        wrote();
        await committed;
        return begun;
    });
    const first = beginRound(new Proxy(s.db, { get: (db, key) => key === 'transaction' ? transaction : Reflect.get(db, key, db) as unknown }), at);
    await written;
    const second = beginRound(s.db, at);
    await lockWaits(t, s, 1, 'the second, on the first\'s round', second);
    commit();
    await Promise.all([first, second]);
    const asked = await asks('index');
    assert.ok(asked.length > 5 && asked.every(([, n]) => n === 1), 'each index asked once');
    // The one that began it gone, an index of it in its hands.
    assert.equal((await claimUpkeep(s.db, at, randomUUID(), 60_000))?.kind, 'index');
    assert.equal(await passed(at + 1), 0, 'its lease holds the indexes meanwhile');
    assert.equal(await passed(at + 60_001), asked.length, 'every index of it, by the one that goes on');
    assert.deepEqual([await asks('index'), await nextRound(s.db, at)], [[], null]);
});

// @lesson -- red with a deletion that a release before this made left out of the rounds (writerIndexes.ts, WRITERS, counts): it asks its tables and nothing of an index, whatever it took,
// before this one starts or beside it. Its project's deletion may have taken end users, which it does not say.
test('a deletion that a release before made is among a round\'s: an erasure, an end user\'s and a project\'s, each once', WAITS, async () => {
    for (const roots of [ACCOUNT_ROOTS, ['end_users'], ['projects']]) {
        await forgotten();
        await s.sql`INSERT INTO core.upkeep_asks (kind, target, horizon, asked, served) SELECT 'root', r, 3, 2, 2 FROM unnest(${[...roots]}::text[]) AS r`;
        const at = Date.now() + 1_000;
        assert.ok(await passed(at) > 5, `${roots[0]}: a round for what it took`);
        assert.deepEqual([await passed(at + 2 * ROUND_MS), await nextRound(s.db, at + 2 * ROUND_MS)], [0, null], `${roots[0]}: counted once`);
    }
});

// @lesson -- red with an index's row or a writer's that a release before this would take (schema/upkeep.ts, upkeep_asks_round_chk): it takes every row asked more than it is served for a
// table's, vacuums a name that is no table, and counts it served.
test('no row of a round is asked more than it is served: a release that knows none takes none of them for a table\'s', WAITS, async () => {
    for (const kind of ['index', 'round']) {
        await assert.rejects(s.sql`INSERT INTO core.upkeep_asks (kind, target, horizon) VALUES (${kind}, 'lesson', 3)`.then(), (error: unknown) => {
            assert.deepEqual(postgresError(error), { code: '23514', constraint: 'upkeep_asks_round_chk' });
            return true;
        });
    }
});

// @lesson -- red with an index that may hold a writer on a table in parts, as a Space's are: its upkeep is its Space's (spaceLexicons.ts), and the index of the whole, which has no file of
// its own, is no index that the upkeep rebuilds (writerIndexes.ts, askWriterIndexes).
test('no index of a table in parts, nor of a part, reads a column that may hold a writer', async () => {
    const holds = declared(Object.values(WRITER_KINDS).flat());
    const all = await indexes();
    assert.ok(all.some(({ parted }) => parted), 'the control: there are such tables');
    assert.deepEqual(all.filter(({ parted, table, words }) => parted && words.some((word) => holds.has(`${table}.${word}`))), []);
});

// @lesson -- red with an index of the schema named as a rebuild names what it leaves, or too long for the name it would leave (indexRebuild.ts, isLeftover), or a table named as what a
// deletion says beside its tables (upkeep.ts, NO_END_USER_TAKEN): an index never rebuilt, or dropped while it is invalid; a table never vacuumed.
test('no index of the schema is named as what a rebuild leaves beside one, nor so long that Postgres would cut its name, and no table as what a deletion says beside its tables', async () => {
    const all = await s.sql<Array<{ name: string; kind: string }>>`SELECT relname AS name, relkind AS kind FROM pg_catalog.pg_class WHERE relnamespace = 'core'::pg_catalog.regnamespace AND relkind IN ('r', 'p', 'i', 'I')`;
    // Postgres's names are 63 bytes long at most, and what it adds to one is `_ccnew` and, past the first, a number.
    assert.deepEqual(all.filter(({ name, kind }) => kind === 'i' && !/_[0-9a-f]{32}/.test(name) && (/_cc(new|old)\d*$/.test(name) || Buffer.byteLength(name) > 63 - '_ccnew99'.length)), []);
    assert.deepEqual(all.filter(({ name }) => name === NO_END_USER_TAKEN), []);
});
