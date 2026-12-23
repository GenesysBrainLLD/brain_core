// What a customer's installation holds and the program would not miss: each table it writes in emptied in turn, alone, with no other row of
// the database touched, and every reading asked again. One of them at least says it, or the table is named as one no reading shows, with what
// reads it; and none named so is said by any, so that the list says no more than is true.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REPO } from '../../clients/testing/world.ts';
import { write } from './program.ts';
import { answerOf, differing, type Reading } from './readings.ts';
import { NOT_WRITTEN, SOON_GONE, TABLES, UNSEEN, tablesQuery } from './tables.ts';
import { installationWorld } from './testing/world.ts';

/** The tables of what is asked again under its key, each with what asks it: where a row of them is gone it is done anew, so they are emptied last. */
const AGAIN: Readonly<Record<string, readonly string[]>> = { memory_ids: ['ingestMemory'], identity_operations: ['linkIdentities', 'vetoIdentities'], creation_receipts: ['createSpace'] };

test('each table emptied is said by a reading, or is named as one no reading shows', { timeout: 200_000 }, async (t) => {
    const w = await installationWorld(t, REPO);
    await write(w.askers, w.kept, 'https://core.example.test', w.mcpClient, w.say);
    const { sql } = w.world.h.scratch;
    const { made, readings } = w.kept.state(1);
    const plain = readings.filter(({ again }) => again !== true);
    /** The operations whose answers differ now from what they were. */
    const nowOther = async (asked: readonly Reading[]): Promise<readonly string[]> => {
        // Past every window of the core's rates, the sessions made again where their hour is over.
        w.world.h.clock.advance(60_000);
        const said = await Promise.all(asked.map(async ({ answer, ...one }) => {
            const now = await answerOf(w.askers, made, one).catch((error: Error) => ({ failed: error.message }));
            return differing(one, answer, now).length > 0 ? [one.operation] : [];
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

test('the operator\'s query reads every table once, and says one left empty that should hold a row', { timeout: 60_000 }, async (t) => {
    const w = await installationWorld(t, REPO);
    type Row = { readonly name: string; readonly rows: string; readonly digest: string; readonly wrong: string };
    const read = async () => (await w.world.h.scratch.sql.unsafe<Row[][]>(tablesQuery())).flat() as unknown as readonly Row[];
    const before = await read();
    assert.deepEqual(before.map(({ name }) => name), [...TABLES].sort());
    // Nothing is written yet: every table is said, but those the program leaves empty and those whose rows soon go by themselves.
    assert.deepEqual(before.filter(({ rows, wrong }) => rows === '0' && wrong === '').map(({ name }) => name), [...Object.keys(NOT_WRITTEN), ...Object.keys(SOON_GONE)].sort());
    assert.deepEqual([...new Set(before.filter(({ wrong }) => wrong !== '').map(({ rows, wrong }) => `${rows}: ${wrong}`))], ['0: EMPTY: the program should have written in it']);
    await w.world.h.scratch.sql`INSERT INTO core.authentication_barriers (subject, barred_at) VALUES ('TEST-barred', now())`;
    const after = await read();
    assert.deepEqual(after.filter((row, i) => JSON.stringify(row) !== JSON.stringify(before[i])).map(({ name, rows, wrong }) => [name, rows, wrong]), [['authentication_barriers', '1', 'HOLDS A ROW: the program names it as left empty']]);
});
