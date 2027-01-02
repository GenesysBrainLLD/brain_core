// An index of core rebuilt over the rows that are there (indexRebuild.ts), on a database made from the delivered DDL: the same index, valid and
// by its name, its constraint its own; begun only once the transactions that hold its table or a snapshot have ended, put off past their wait,
// and once what a rebuild cut short left on its table is gone, by the function that drops that and no other index (services/core/db/index_leftover.sql),
// waiting no more than a moment for whoever is at the table. And what Postgres makes of a write meanwhile: two writes of one operation at once, the second
// past the check of its ON CONFLICT when the first is written, end in a unique violation of the index the rebuild is making, which the
// product's client meets by sending the write again, and a transaction of it by being tried again: one row, each write answered. Needs a server.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import postgres from 'postgres';
import { conflictOfARebuild, ruleNamed, type Executor } from '../../../../packages/db/src/index.ts';
import { connectMaintenance } from '../process/settings.ts';
import { UPKEEP_REBUILD } from '../worker/upkeepRunner.ts';
import { closeFamiliesOfSubject } from './authorizationServer.ts';
import { writeConversation } from './conversations.ts';
import { rebuildIndex } from './indexRebuild.ts';
import { inTransaction, postgresError } from './postgresError.ts';
import { sessionProof } from './testing/classesWorld.ts';
import { aheadOf, answersHeld, held } from './testing/held.ts';
import { createScratchDatabase, maintenanceUrl, twinOf, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { AT, lockWaits, stageWorld, WAITS, watched, type StageWorld } from './testing/stageWorld.ts';
import { heldWaits, tableWaitersSnapshots } from './testing/waits.ts';
import { boundMaintenance } from './upkeep.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const hex = (bytes: number): string => randomBytes(bytes).toString('hex');

/** The rule a conversation's creation names in its ON CONFLICT: one row an operation. */
const RULE = 'conversations_operation_uq';

/** What the catalog says of `RULE`'s index and of what stands beside it on its table: each one's name, whether it is valid, its definition and its constraint. */
const beside = () => s.sql<Array<{ name: string; valid: boolean; def: string; rule: string | null; file: string }>>`SELECT x.relname AS name, i.indisvalid AS valid,
        pg_catalog.pg_get_indexdef(x.oid) AS def, (SELECT pg_catalog.pg_get_constraintdef(c.oid) FROM pg_catalog.pg_constraint c WHERE c.conindid = x.oid AND c.contype IN ('p', 'u')) AS rule,
        pg_catalog.pg_relation_filenode(x.oid)::text AS file
    FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class x ON x.oid = i.indexrelid
    WHERE i.indrelid = 'core.conversations'::pg_catalog.regclass AND x.relname LIKE ${`${RULE}%`} ORDER BY x.relname`;

/** A snapshot older than what begins after it, held on `on` until the lesson lets it go. */
const snapshotHeld = (t: TestContext, on: postgres.Sql = s.sql) => held(t, on, async (q) => {
    await q`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ`;
    await q`SELECT 1`;
});

/** A creation of a conversation by `w`'s writer on `db`, of the operation `keyDigest`, under the id `conversationId`. */
async function creating(w: StageWorld, keyDigest: string): Promise<(db: Executor, conversationId: string) => ReturnType<typeof writeConversation>> {
    const proof = await sessionProof(s, w.writer, 'data', AT.getTime());
    const fingerprint = hex(32);
    return (db, conversationId) => writeConversation(db, {
        projectId: w.projectId, spaceId: w.clusterId, conversationId, credential: { kind: 'subject', proof }, keyDigest, fingerprint, private: false, offRecord: false,
    });
}

// @lesson -- red with the index rebuilt in place of a rebuild beside it, or one that leaves the rule without its constraint (indexRebuild.ts, rebuildIndex); and red with an index of
// another schema taken for core's.
test('an index is rebuilt as it was, another file under its name, its constraint its own and nothing left beside it; one that is not there is gone', WAITS, async () => {
    const [was, ...more] = await beside();
    assert.deepEqual([was!.name, more.length], [RULE, 0]);
    assert.equal(await rebuildIndex(s.db, RULE), 'rebuilt');
    const [is, ...left] = await beside();
    assert.deepEqual([left.length, { ...is!, file: null }], [0, { ...was!, file: null }]);
    assert.notEqual(is!.file, was!.file, 'made again, over the rows that are there');
    await s.sql.unsafe('CREATE TABLE public.lesson_elsewhere (id int); CREATE INDEX no_index_of_core ON public.lesson_elsewhere (id)');
    assert.equal(await rebuildIndex(s.db, 'no_index_of_core'), 'gone');
});

/** What the function that drops a rebuild's leftover came to for `name`, as the product asks it. */
const dropped = async (name: string) => (await s.sql<Array<{ dropped: boolean }>>`SELECT core.index_leftover_dropped(${name}::text) AS dropped`)[0]!.dropped;

/** An index under `name` on core's table `table`, as a rebuild cut short leaves it: invalid, and still written or not, still there for its readers or not. */
async function invalid(name: string, table = 'conversations', { ready = true, live = true } = {}): Promise<void> {
    await s.sql.unsafe(`CREATE INDEX "${name}" ON core.${table} ((1))`);
    await s.sql.unsafe(`UPDATE pg_catalog.pg_index SET indisvalid = false, indisready = ${ready}, indislive = ${live} WHERE indexrelid = 'core."${name}"'::pg_catalog.regclass`);
}

// @lesson -- red with an index dropped that no rebuild left (index_leftover.sql): a valid one, whatever its name; one somebody is still making, or left half made, under a name of its own;
// another schema's; or a table; red with the table of one of those held against its readers, to look again. And red with a rebuild that waits for one of those, or takes it for a leftover
// (indexRebuild.ts, isLeftover).
test('no index but what a rebuild cut short left is dropped: not a valid one named so, nor an invalid one of another name, nor another schema\'s, nor one that is not there; none holds a rebuild', WAITS, async (t) => {
    await s.sql.unsafe(`CREATE INDEX ${RULE}_ccnew ON core.conversations (conversation_id)`);
    await invalid(`${RULE}_other`);
    await invalid(`${RULE}_ccnewer`);
    await s.sql.unsafe('CREATE TABLE public.lesson_of_theirs (id int); CREATE INDEX lesson_of_theirs_ccnew ON public.lesson_of_theirs (id)');
    await s.sql.unsafe("UPDATE pg_catalog.pg_index SET indisvalid = false WHERE indexrelid = 'public.lesson_of_theirs_ccnew'::pg_catalog.regclass");
    await s.sql.unsafe('CREATE TABLE core.lesson_table_ccnew (id int)');
    t.after(() => s.sql.unsafe(`DROP INDEX core.${RULE}_ccnew, core.${RULE}_other, core.${RULE}_ccnewer; DROP TABLE public.lesson_of_theirs, core.lesson_table_ccnew`));
    const names = [`${RULE}_ccnew`, `${RULE}_other`, `${RULE}_ccnewer`, 'lesson_of_theirs_ccnew', 'lesson_table_ccnew', RULE, 'not_there_ccnew', ''];
    for (const name of names) {
        const asked = await s.sql.begin(async (q) => {
            const [row] = await q<Array<{ dropped: boolean }>>`SELECT core.index_leftover_dropped(${name}::text) AS dropped`;
            return [row!.dropped, (await q`SELECT 1 FROM pg_catalog.pg_locks WHERE pid = pg_catalog.pg_backend_pid() AND mode = 'AccessExclusiveLock' AND locktype = 'relation'`).length];
        });
        assert.deepEqual(asked, [false, 0], `${name}: not dropped, and its table held for nothing`);
    }
    assert.equal(await rebuildIndex(s.db, RULE), 'rebuilt');
    const there = (await s.sql<Array<{ name: string }>>`SELECT relname AS name FROM pg_catalog.pg_class WHERE relname = ANY (${names}::text[]) ORDER BY 1`).map(({ name }) => name);
    assert.deepEqual(there, names.filter((name) => name !== '' && name !== 'not_there_ccnew').sort(), 'each still there');
    assert.deepEqual((await beside()).find(({ name }) => name === `${RULE}_ccnew`)?.valid, true);
});

// @lesson -- red with what a rebuild cut short left kept until somebody takes it away (indexRebuild.ts, rebuildIndex, leftoversDropped): every write kept it up, it held what the rebuild was to
// take, and no index of its table was rebuilt again; red with one of its states not taken for a leftover.
test('what rebuilds cut short left on a table, at whichever of their steps, goes as an index of that table is rebuilt next, the same or another', WAITS, async (t) => {
    // One cut where it waits for an older snapshot, its new index built; and its other states, as Postgres names and marks them.
    const older = await snapshotHeld(t);
    const session = await s.sql.reserve();
    await session`SET lock_timeout = '100ms'`;
    const cut = await session.unsafe(`REINDEX INDEX CONCURRENTLY core.${RULE}`).then(() => 'rebuilt', (error: unknown) => postgresError(error)?.code);
    await session`RESET lock_timeout`;
    session.release();
    await older();
    assert.deepEqual([cut, (await beside()).map((one) => [one.name, one.valid])], ['55P03', [[RULE, true], [`${RULE}_ccnew`, false]]], 'the control: cut, and its new index left');
    await invalid(`${RULE}_ccnew1`, 'conversations', { ready: false });
    await invalid(`${RULE}_ccold`);
    await invalid(`${RULE}_ccold1`, 'conversations', { ready: false, live: false });
    await invalid('users_pk_ccnew_of_no_table_here_ccnew', 'apps');
    assert.equal(await rebuildIndex(s.db, 'conversations_owner_idx'), 'rebuilt');
    assert.deepEqual((await beside()).map((one) => one.name), [RULE], 'all four gone with another index of the table');
    assert.equal(await dropped('users_pk_ccnew_of_no_table_here_ccnew'), true, 'the control: one of another table is there still, and its own rebuild\'s to take');
});

// @lesson -- red with the drop of a leftover waiting for whoever is at its table without bound, or longer than a moment (index_leftover.sql, lock_timeout): a statement that came meanwhile waited
// behind it; red with its refusal thrown, or taken for done (indexRebuild.ts, leftoversDropped): the next rebuild made one more beside it; and red with one dropped while its rebuild runs.
test('a leftover whose table is not still is kept, the rebuild not begun, and whoever comes meanwhile waits a moment at the most; one whose rebuild still runs is not dropped', WAITS, async (t) => {
    await invalid(`${RULE}_ccnew`);
    let letGo!: () => Promise<void>;
    const client = watched(answersHeld(s.db, 'AS "others"', async () => { letGo = await held(t, s.sql, (q) => q`UPDATE core.conversations SET private = private WHERE false`); }));
    const rebuilding = rebuildIndex(client.db, RULE);
    await lockWaits(t, s, 1, 'the drop, on a write', rebuilding);
    const begun = performance.now();
    await s.sql`UPDATE core.conversations SET private = private WHERE false`;
    assert.ok(performance.now() - begun < 900, `another write, behind the drop: ${Math.round(performance.now() - begun)} ms`);
    assert.deepEqual([await rebuilding, client.sent.includes('REINDEX'), (await beside()).map((one) => one.name)], ['leftover_held', false, [RULE, `${RULE}_ccnew`]]);
    await letGo();
    // A rebuild still at work holds its table as this does: nothing is waited for, and nothing dropped.
    const running = await held(t, s.sql, (q) => q`LOCK TABLE core.conversations IN SHARE UPDATE EXCLUSIVE MODE`);
    let answered = false;
    const asked = dropped(`${RULE}_ccnew`).finally(() => { answered = true; });
    let waiting = 0;
    while (!answered) waiting = Math.max(waiting, await heldWaits(s.sql, s.name));
    assert.deepEqual([await asked, waiting], [false, 0], 'refused at once: whoever came meanwhile would have waited behind it');
    await running();
    assert.equal(await rebuildIndex(s.db, RULE), 'rebuilt');
    assert.deepEqual((await beside()).map((one) => one.name), [RULE]);
});

// @lesson -- red with a vacuum of the table waited for as a transaction that holds it, or as another rebuild of it (indexRebuild.ts, rebuildIndex, pg_stat_progress_vacuum), or with what a rebuild cut short left there
// asked for before the table is (leftoversDropped), which a vacuum refuses: one the server began by itself gives the table up to whoever waits for it and to nobody who looks, and the
// rebuild was put off for as long as it ran.
test('a vacuum that runs on its table puts no rebuild off, something left beside or not: the rebuild asks for the table, which one of the server\'s own gives up', WAITS, async (t) => {
    await invalid('users_pk_ccnew', 'users');
    await s.sql`INSERT INTO core.users (subject) SELECT 'TEST-vacuumed-' || g FROM pg_catalog.generate_series(1, 20000) AS g`;
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const vacuumer = postgres(url.toString(), { max: 1, onnotice: () => {} });
    t.after(() => vacuumer.end({ timeout: 5 }));
    await vacuumer`SET vacuum_cost_delay = 100`;
    await vacuumer`SET vacuum_cost_limit = 1`;
    const vacuumed = vacuumer`VACUUM core.users`.then(() => 'vacuumed', (error: unknown) => postgresError(error)?.code);
    const vacuums = () => s.sql`SELECT pid FROM pg_catalog.pg_stat_progress_vacuum WHERE datname = ${s.name} AND relid = 'core.users'::pg_catalog.regclass`;
    while ((await vacuums()).length === 0) await new Promise((resolve) => { setTimeout(resolve, 5); });
    const rebuilding = rebuildIndex(s.db, 'users_pk');
    await lockWaits(t, s, 1, 'the rebuild, on the vacuum', rebuilding);
    await s.sql`SELECT pg_catalog.pg_cancel_backend(pid) FROM pg_catalog.pg_stat_progress_vacuum WHERE datname = ${s.name}`;
    assert.deepEqual([await vacuumed, await rebuilding, (await s.sql`SELECT 1 FROM pg_catalog.pg_class WHERE relname = 'users_pk_ccnew'`).length], ['57014', 'rebuilt', 0]);
});

// @lesson -- red with a lock on another database's relation taken for one on this database's of the same id (indexRebuild.ts, HERE), as a copy of a database made of it as a template
// gives them, or with a snapshot there waited for (indexRebuild.ts, rebuildIndex), which Postgres waits for only in the rebuild's own database: a transaction there put the rebuild here off.
test('what holds another database\'s table under the same id, or a snapshot there, holds no rebuild here', WAITS, async (t) => {
    const twin = await twinOf(s);
    t.after(() => twin.drop());
    const table = (sql: postgres.Sql) => sql`SELECT 'core.conversations'::pg_catalog.regclass::pg_catalog.oid::int AS id`.then(([row]) => row!.id as number);
    assert.equal(await table(twin.sql), await table(s.sql), 'the control: one id in both');
    const locked = (mode: string) => () => held(t, twin.sql, (q) => q.unsafe(`LOCK TABLE core.conversations IN ${mode} MODE`));
    for (const [what, taking] of [
        ['a write of its table', locked('ROW EXCLUSIVE')], ['a rebuild of its table', locked('SHARE UPDATE EXCLUSIVE')], ['a snapshot', () => snapshotHeld(t, twin.sql)],
    ] as const) {
        const letGo = await taking();
        assert.equal(await rebuildIndex(s.db, RULE), 'rebuilt', what);
        await letGo();
    }
});

// @lesson -- red with the rebuild begun whatever holds the table or a snapshot (indexRebuild.ts, rebuildIndex, OTHERS_END_MS): it waits for them with its new
// index beside, which a cut of that wait leaves there.
test('a rebuild begins only once the transactions that hold its table, or a snapshot, have ended, and is put off past their wait, nothing of it begun', WAITS, async (t) => {
    const w = await stageWorld(s);
    for (const [what, taking] of [
        ['a write of its table', async () => held(t, s.sql, (q) => q`UPDATE core.conversations SET private = private WHERE false`)],
        ['a snapshot', () => snapshotHeld(t)],
    ] as const) {
        const letGo = await taking();
        let looked = 0;
        // The wait's own clock: still at the first look, and past it at the second.
        const clock = t.mock.method(performance, 'now', () => (looked += 1) * 60_000);
        assert.equal(await rebuildIndex(s.db, RULE), 'others_held', `${what}: put off`);
        clock.mock.restore();
        assert.deepEqual((await beside()).map((one) => one.name), [RULE], `${what}: nothing of it begun`);
        const rebuilding = rebuildIndex(s.db, RULE);
        let over = false;
        rebuilding.then(() => { over = true; }, () => { over = true; });
        assert.equal((await (await creating(w, hex(32)))(s.db, `conv_${hex(12)}`)).kind, 'created', 'a write goes on meanwhile');
        assert.deepEqual([over, (await beside()).map((one) => one.name)], [false, [RULE]], `${what}: waited for, nothing beside the index`);
        await letGo();
        assert.equal(await rebuilding, 'rebuilt', `${what}: ended, and the index rebuilt`);
    }
});

// @lesson -- red with another rebuild of the table waited for by the transaction it was in (indexRebuild.ts, othersEnded, ShareUpdateExclusiveLock), as one whose client is gone runs on
// through several: the second waited for its table under a snapshot, the first for that snapshot, and Postgres ended the first as a deadlock, its index left beside.
test('a rebuild begins only once another of its table has ended, whichever of its transactions it was in, and both are made', WAITS, async (t) => {
    const older = await snapshotHeld(t);
    const first = s.sql.unsafe('REINDEX INDEX CONCURRENTLY core.conversations_owner_idx').then(() => 'rebuilt', (error: unknown) => postgresError(error)?.code);
    await lockWaits(t, s, 1, 'the first, on a snapshot', first);
    const client = watched(s.db);
    const second = rebuildIndex(client.db, RULE);
    while (client.sent.length < 2) await new Promise((resolve) => { setTimeout(resolve, 5); });
    // What the first waits for next: a reader of its table begun since the second looked at what to wait for.
    const reader = await held(t, s.sql, (q) => q`SELECT 1 FROM core.conversations LIMIT 1`);
    await older();
    const looked = client.sent.length;
    await lockWaits(t, s, 1, 'the first, on the reader', first);
    while (client.sent.length < looked + 3) await new Promise((resolve) => { setTimeout(resolve, 5); });
    assert.deepEqual([client.sent.includes('REINDEX'), (await beside()).map((each) => each.name)], [false, [RULE]], 'the second looks on, nothing of it begun');
    await reader();
    assert.deepEqual([await first, await second], ['rebuilt', 'rebuilt']);
});

// @lesson -- red with the table waited for with a snapshot, on a session that has locked it never (indexRebuild.ts, leftoversDropped): another rebuild of the table, begun once this one had
// looked for one, waited for that snapshot, and Postgres ended one of the two as a deadlock.
test('another rebuild of its table that begins once it has looked for one is waited for with no snapshot, and both are made', WAITS, async (t) => {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const maintenance = connectMaintenance({ url: url.toString(), max: 1 });
    t.after(() => maintenance.close());
    let write!: () => Promise<void>;
    let first!: Promise<string | undefined>;
    // Its first transaction holds the table, once its looks have found nobody there, however many they were: one of the server's own may pass meanwhile.
    const second = rebuildIndex(aheadOf(maintenance.db, 1, async () => {
        write = await held(t, s.sql, (q) => q`LOCK TABLE core.conversations IN ROW EXCLUSIVE MODE`);
        first = s.sql.unsafe('REINDEX INDEX CONCURRENTLY core.conversations_owner_idx').then(() => 'rebuilt', (error: unknown) => postgresError(error)?.code);
        await lockWaits(t, s, 1, 'the other, on a write', first);
    }), RULE);
    await lockWaits(t, s, 2, 'the rebuild, on the other', second);
    assert.deepEqual(await tableWaitersSnapshots(s.sql, s.name), [false]);
    await write();
    assert.deepEqual([await first, await second, (await beside()).map((each) => each.name)], ['rebuilt', 'rebuilt', [RULE]]);
});

// @lesson -- red with an index of the memories, or of the documents' pages, rebuilt within its session's wait for a lock (indexRebuild.ts, SHARED_WAIT_MS): a transaction opened while the rebuild
// ran and left open was waited for a quarter of an hour, and every Space made meanwhile was refused; and red with an index of any other table so bounded.
test('the rebuild of an index of a table that a Space\'s making locks waits a minute each time for who came after it, and any other\'s for as long as its session says', WAITS, async (t) => {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const maintenance = connectMaintenance({ url: url.toString(), max: 1 });
    t.after(() => maintenance.close());
    const waits: Array<[string, unknown]> = [];
    for (const index of [RULE, 'memories_owner_id_idx', 'passages_pk']) {
        await boundMaintenance(maintenance.db, UPKEEP_REBUILD);
        assert.equal(await rebuildIndex(maintenance.db, index), 'rebuilt');
        waits.push([index, (await maintenance.db.execute(sql`SELECT pg_catalog.current_setting('lock_timeout') AS "waits"`))[0]?.waits]);
    }
    assert.deepEqual(waits, [[RULE, '15min'], ['memories_owner_id_idx', '1min'], ['passages_pk', '1min']]);
});

let holds = 0;
/**
 * An index of the lesson's own on core.`table`, before `rule`'s in the order a write fills them, whose expression holds the row whose `column` is `id` where `when` holds, until the
 * lesson lets it go: a write held there is past the check of its ON CONFLICT and before `rule`'s index, which Postgres leaves open to another write.
 */
async function heldBefore(t: TestContext, table: string, rule: string, column: string, when: string): Promise<() => Promise<void>> {
    const name = `lesson_before_${++holds}`;
    await s.sql.unsafe(`CREATE FUNCTION core.${name}(id text) RETURNS text LANGUAGE plpgsql IMMUTABLE AS $$ BEGIN
        IF ${when} THEN PERFORM pg_catalog.pg_advisory_xact_lock_shared(510); END IF; RETURN id; END $$`);
    await s.sql.unsafe(`CREATE INDEX ${name}_idx ON core.${table} (core.${name}(${column}))`);
    // Postgres fills the indexes of a row in the order of their making: `rule`'s made again after the lesson's.
    await s.sql.unsafe(`REINDEX INDEX CONCURRENTLY core.${rule}`);
    return held(t, s.sql, (q) => q`SELECT pg_catalog.pg_advisory_xact_lock(510)`);
}

/** The conversation `id` of the operation `keyDigest`, its row a copy of `of`'s: written, or its operation taken, as its ON CONFLICT says. */
const copied = async (db: Executor, of: string, id: string, keyDigest: string): Promise<'created' | 'operation_taken'> => (await db.execute(sql`INSERT INTO core.conversations
    SELECT (pg_catalog.jsonb_populate_record(c, pg_catalog.jsonb_build_object('conversation_id', ${id}::text, 'creation_key_digest', ${keyDigest}::text))).* FROM core.conversations c
    WHERE c.conversation_id = ${of} ON CONFLICT (actor_kind, actor_id, creation_key_digest) DO NOTHING RETURNING 1`)).length === 1 ? 'created' : 'operation_taken';

for (const how of ['a write on its own, sent again by the client', 'a transaction\'s write, the transaction tried again'] as const) {
    // @lesson -- red with the violation of a rebuild's own index taken for the write's (packages/db, PooledStatement, conflictOfARebuild; postgresError.ts, triedAgain): the second of
    // two creations of one conversation failed with 23505, which its ON CONFLICT leaves no write to meet.
    test(`two writes of one operation at once while the index of their ON CONFLICT is rebuilt: ${how}, finds the first's row`, WAITS, async (t) => {
        const w = await stageWorld(s);
        const [other, first, second] = [1, 2, 3].map(() => `conv_${hex(12)}`) as [string, string, string];
        assert.equal((await (await creating(w, hex(32)))(s.db, other)).kind, 'created');
        const keyDigest = hex(32);
        const create = await creating(w, keyDigest);
        const write = how.startsWith('a write') ? async (id: string) => (await create(s.db, id)).kind : (id: string) => inTransaction(s.db, (tx) => copied(tx, other, id, keyDigest));
        const letGo = await heldBefore(t, 'conversations', RULE, 'conversation_id', `id = '${second}'`);
        const ended = await snapshotHeld(t);
        const rebuilding = s.sql.unsafe(`REINDEX INDEX CONCURRENTLY core.${RULE}`).then(() => 'rebuilt', (error: unknown) => postgresError(error)?.code);
        await lockWaits(t, s, 1, 'the rebuild, on the snapshot', rebuilding);
        assert.deepEqual((await beside()).map((one) => [one.name, one.valid]), [[RULE, true], [`${RULE}_ccnew`, false]], 'the control: another index beside the rule\'s, which takes the writes');
        const late = write(second);
        late.catch(() => {});
        await lockWaits(t, s, 2, 'the second write, past the check of its conflict', late);
        assert.equal(await write(first), 'created');
        await letGo();
        assert.equal(await late, 'operation_taken', 'the first\'s row found');
        const rows = await s.sql`SELECT conversation_id FROM core.conversations WHERE creation_key_digest = ${keyDigest}`;
        assert.deepEqual(rows.map((row) => row.conversation_id), [first], 'one conversation an operation');
        await ended();
        assert.equal(await rebuilding, 'rebuilt');
    });
}

// @lesson -- red with the epoch's row written under the conflict of its own key (authorizationServer.ts, closeFamiliesOfSubject, epoch_row): a kill of every grant of an account, whose
// transaction nobody tries again, failed with 23505 beside an admission of theirs that wrote the row first, and closed nothing.
test('every grant of an account ended while the index of the epochs is rebuilt, an admission of theirs writing its first row at once: ended, the epoch raised', WAITS, async (t) => {
    const subject = `TEST-ended-${hex(8)}`;
    const letGo = await heldBefore(t, 'logout_epochs', 'logout_epochs_pk', 'subject', "pg_catalog.current_setting('lesson.held', true) = 'on'");
    const ended = await snapshotHeld(t);
    const rebuilding = s.sql.unsafe('REINDEX INDEX CONCURRENTLY core.logout_epochs_pk').then(() => 'rebuilt', (error: unknown) => postgresError(error)?.code);
    await lockWaits(t, s, 1, 'the rebuild, on the snapshot', rebuilding);
    const kill = s.db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_catalog.set_config('lesson.held', 'on', true)`);
        return closeFamiliesOfSubject(tx, subject, AT.getTime(), 'revoked', null);
    });
    kill.catch(() => {});
    await lockWaits(t, s, 2, 'the kill, past the check of its conflict', kill);
    await s.sql`INSERT INTO core.logout_epochs (subject, epoch) VALUES (${subject}, 0) ON CONFLICT DO NOTHING`;
    await letGo();
    const { epoch } = await kill;
    assert.deepEqual([epoch > 0, (await s.sql`SELECT epoch::text AS epoch FROM core.logout_epochs WHERE subject = ${subject}`).map((row) => Number(row.epoch))], [true, [epoch]]);
    await ended();
    assert.equal(await rebuilding, 'rebuilt');
});

// @lesson -- red with every unique violation sent again (packages/db, conflictOfARebuild), or the rule named by the index a rebuild makes beside it (ruleNamed): a write whose refusal
// turns on the rule's name met a name no schema gives.
test('a violation is a rebuild\'s where it names an index beside the rule\'s, or its statement has a conflict\'s clause; the rule is named as the schema names it', async () => {
    const violation = (constraint_name: string, query: string) => Object.assign(new Error('TEST'), { cause: Object.assign(new Error('TEST'), { code: '23505', constraint_name, query }) });
    assert.deepEqual([
        violation(`${RULE}_ccnew`, 'INSERT INTO core.conversations SELECT 1'), violation(`${RULE}_ccold2`, 'UPDATE core.conversations SET x = 1'), violation(RULE, 'INSERT INTO t SELECT 1 ON  CONFLICT (a) DO NOTHING'),
        violation(RULE, 'INSERT INTO t SELECT 1'), Object.assign(new Error('TEST'), { code: '23503', constraint_name: `${RULE}_ccnew` }), new Error('TEST'), null,
    ].map(conflictOfARebuild), [true, true, true, false, false, false, false]);
    assert.deepEqual([`${RULE}_ccnew`, `${RULE}_ccold12`, RULE].map(ruleNamed), [RULE, RULE, RULE]);
    assert.deepEqual(postgresError(violation(`${RULE}_ccnew`, '')), { code: '23505', constraint: RULE });
});

// @lesson -- red with a violation that was due hidden, or sent without end (packages/db, PooledStatement): it is met again at the second sending, and comes out.
test('a violation that is the write\'s own comes out as it is, where a statement names another rule in its conflict\'s clause', WAITS, async () => {
    const w = await stageWorld(s);
    const id = `conv_${hex(12)}`;
    assert.equal((await (await creating(w, hex(32)))(s.db, id)).kind, 'created');
    await assert.rejects(copied(s.db, id, id, hex(32)), (error: unknown) => {
        assert.deepEqual(postgresError(error), { code: '23505', constraint: 'conversations_pk' });
        return true;
    });
});
