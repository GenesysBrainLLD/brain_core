// What a customer's installation holds and the program would not miss: each table it writes in emptied in turn, alone, with no other row of
// the database touched, and every reading asked again. One of them at least says it, or the table is named as one no reading shows, with what
// reads it; and none named so is said by any, so that the list says no more than is true.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REPO } from '../../clients/testing/world.ts';
import { write } from './program.ts';
import { KEPT_SESSION, answerOf, differing, refusedAs, type Reading } from './readings.ts';
import { NOT_WRITTEN, SOON_GONE, TABLES, UNSEEN, tablesQuery } from './tables.ts';
import { installationWorld } from './testing/world.ts';

/** The tables of what is asked again under its key, each with what asks it: where a row of them is gone it is done anew, so they are emptied last. */
const AGAIN: Readonly<Record<string, readonly string[]>> = { memory_ids: ['ingestMemory'], identity_operations: ['linkIdentities', 'vetoIdentities'], creation_receipts: ['createSpace'] };

test('each table emptied is said by a reading, or is named as one no reading shows', { timeout: 200_000 }, async (t) => {
    const w = await installationWorld(t, REPO);
    await write(w.askers, w.kept, 'https://core.example.test', w.mcpClient, w.say);
    const { sql } = w.world.h.scratch;
    const { made, readings } = w.kept.state(1);
    // Of the searches, one for each thing a question may meet a text by: the rest ask the same tables of other words.
    const plain = readings.filter(({ again, name }) => again !== true && (!/^a search(?: in clear)?: /.test(name) || /: (?:english|table|partial|mail)$/.test(name)));
    /** The operations whose answers differ now from what they were. */
    const nowOther = async (asked: readonly Reading[]): Promise<readonly string[]> => {
        // Past every window of the core's rates, the sessions made again where their hour is over.
        w.world.h.clock.advance(60_000);
        const said = await Promise.all(asked.map(async ({ answer, ...one }) => {
            // The session kept is asked within its hour, as the program does. And all are asked at once on a clock that a call put off moves for
            // each of the others: an envelope that expires so is sealed again.
            if (one.by === KEPT_SESSION && !w.askers.sessionHolds) return [];
            for (let n = 1; ; n += 1) {
                const now = await answerOf(w.askers, made, one).catch((error: Error) => ({ failed: error.message }));
                if (refusedAs(now) !== 'envelope_expired' || n === 10) return differing(one, answer, now).length > 0 ? [one.operation] : [];
            }
        }));
        return [...new Set(said.flat())];
    };
    assert.deepEqual(await nowOther(readings), [], 'before any is emptied nothing differs');
    const unsaid: string[] = [];
    const tables = TABLES.filter((table) => NOT_WRITTEN[table] === undefined);
    for (const table of [...tables.filter((name) => AGAIN[name] === undefined), ...Object.keys(AGAIN)]) {
        const [{ columns }] = await sql<Array<{ columns: string }>>`SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position) AS columns
            FROM information_schema.columns WHERE table_schema = 'core' AND table_name = ${table} AND is_generated = 'NEVER'`;
        // A replica's session fires no trigger and checks no key: this table's rows alone go, and come back as they were.
        const alone = (statements: string) => sql.begin((tx) => tx.unsafe(`SET LOCAL session_replication_role = replica; ${statements}`));
        await alone(`CREATE TABLE public.kept_rows AS SELECT ${columns} FROM core.${table}; DELETE FROM core.${table}`);
        const said = await nowOther(AGAIN[table] === undefined ? plain : readings.filter(({ operation }) => AGAIN[table]!.includes(operation)));
        if (said.length === 0) unsaid.push(table);
        await alone(`DELETE FROM core.${table}; INSERT INTO core.${table} (${columns}) OVERRIDING SYSTEM VALUE SELECT ${columns} FROM public.kept_rows; DROP TABLE public.kept_rows`);
    }
    assert.deepEqual(unsaid.sort(), Object.keys(UNSEEN).sort());
});

test('the operator\'s query reads every table once, says one left empty that should hold a row, and counts what is under way', { timeout: 60_000 }, async (t) => {
    const w = await installationWorld(t, REPO);
    type Row = { readonly name: string; readonly rows: string; readonly digest: string; readonly wrong: string };
    const { sql } = w.world.h.scratch;
    const read = async () => (await sql.unsafe<Row[][]>(tablesQuery())).flat() as unknown as readonly Row[];
    const others = (rows: readonly Row[], than: readonly Row[]) => rows.filter((row, i) => JSON.stringify(row) !== JSON.stringify(than[i])).map(({ name, rows: n, wrong }) => [name, n, wrong]);
    const before = await read();
    const underWay = ['under way: deletions', 'under way: erasures', "under way: identities' steps", 'under way: jobs'];
    assert.deepEqual(before.map(({ name }) => name), [...[...TABLES].sort(), ...underWay]);
    // Nothing is written yet: every table is said, but those the program leaves empty and those whose rows soon go by themselves.
    assert.deepEqual(before.filter(({ name, rows, wrong }) => !underWay.includes(name) && rows === '0' && wrong === '').map(({ name }) => name), [...Object.keys(NOT_WRITTEN), ...Object.keys(SOON_GONE)].sort());
    assert.deepEqual([...new Set(before.filter(({ wrong }) => wrong !== '').map(({ rows, wrong }) => `${rows}: ${wrong}`))], ['0: EMPTY: the program should have written in it']);
    await sql`INSERT INTO core.authentication_barriers (subject, barred_at) VALUES ('TEST-barred', now())`;
    const after = await read();
    assert.deepEqual(others(after, before), [['authentication_barriers', '1', 'HOLDS A ROW: the program names it as left empty']]);
    // A row changed in its place moves its table's digest, and no other's.
    await sql`UPDATE core.authentication_barriers SET subject = 'TEST-other' WHERE subject = 'TEST-barred'`;
    const changed = await read();
    assert.deepEqual(others(changed, after).map(([name]) => name), ['authentication_barriers']);
    assert.notEqual(changed.find(({ name }) => name === 'authentication_barriers')!.digest, after.find(({ name }) => name === 'authentication_barriers')!.digest);
    // A table another release has is read too.
    await sql`CREATE TABLE core.a_later_table AS SELECT 1 AS held`;
    assert.deepEqual((await read()).filter(({ name }) => name === 'a_later_table').map(({ rows, wrong }) => [rows, wrong]), [['1', '']]);
});
