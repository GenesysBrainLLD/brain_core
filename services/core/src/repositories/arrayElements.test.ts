// @lesson -- the driver reads an array's NULL element by its element type's parser, as the text NULL: false in a bool[], NaN in an int4[],
// a failure in a jsonb[], the text NULL in a uuid[] or in a list of a table's rows; and Drizzle hands a timestamptz[] back as its text. The
// product's client, on each connection of its pool, and the suites' clients of the repositories read every array type of the catalog with
// each NULL element null and every other as a value of its type alone reads, and send each list as the driver writes it
// (packages/db/src/index.ts, setArrayTypes). The driver's own client reads NULL as text, pinned below: should an upgrade stop it,
// that test fails and the setting can go.
//
// Needs a server, as the other suites here (testing/scratchDatabase.ts).

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { inspect, isDeepStrictEqual } from 'node:util';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { connectDatabase, setArrayTypes, type Database, type DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { interleavedClient } from './testing/interleaved.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';

let s: ScratchDatabase;
let product: DatabaseHandle;
let interleaved: { readonly db: Database; close(): Promise<void> };

before(async () => {
    s = await createScratchDatabase();
    // An enum with a label NULL and a type of rows, made before any client reads the catalog's array types at its first connect.
    await s.sql.unsafe('CREATE TYPE public.lesson_mood AS ENUM (\'NULL\', \'a b\')');
    await s.sql.unsafe('CREATE TYPE public.lesson_pair AS (a pg_catalog.int4, b pg_catalog.text)');
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    product = connectDatabase(url.toString(), { max: 2 });
    interleaved = interleavedClient(s, async () => {});
});
after(async () => {
    await Promise.all([product?.close(), interleaved?.close()]);
    await s?.drop();
});

/** The clients that read the repositories' rows: the product's, the suites' and the one that writes between a call's statements. */
const readers = (): ReadonlyArray<readonly [string, Database]> => [['the product\'s', product.db], ['the suites\'', s.db], ['the interleaved', interleaved.db]];

/** A list of texts holding a NULL, the text NULL in three cases and the texts the server quotes: what a read answers of it. */
const TEXTS = sql`ARRAY['a', NULL, 'NULL', 'null', 'Null', '', ' blank ', 'a"b', 'c\\d', '{x}', 'y,z', '🙂']::pg_catalog.text[]`;
const READ = ['a', null, 'NULL', 'null', 'Null', '', ' blank ', 'a"b', 'c\\d', '{x}', 'y,z', '🙂'];

test('the product\'s client reads a NULL element null and the text NULL as that text, outside a transaction, in one and for a request', async () => {
    const [executed] = await product.db.execute<{ l: unknown }>(sql`SELECT ${TEXTS} AS l`);
    assert.deepEqual(executed!.l, READ);
    const [selected] = await product.db.select({ l: sql<unknown>`${TEXTS}` }).from(sql`(SELECT 1) AS one`);
    assert.deepEqual(selected!.l, READ);
    const held = await product.db.transaction(async (tx) => (await tx.execute<{ l: unknown }>(sql`SELECT ${TEXTS} AS l`))[0]!.l);
    assert.deepEqual(held, READ);
    const [asked] = await product.forRequest(new AbortController().signal).execute<{ l: unknown }>(sql`SELECT ${TEXTS} AS l`);
    assert.deepEqual(asked!.l, READ);
});

test('an int8 list, a list of lists, the empty list, a list of a NULL alone and lists whose subscripts start elsewhere read so too', async () => {
    const [row] = await product.db.execute(sql`SELECT ARRAY[1, NULL, 3]::pg_catalog.int8[] AS n, ARRAY[ARRAY['a', NULL], ARRAY['NULL', 'b']]::pg_catalog.text[] AS nested,
        '{}'::pg_catalog.text[] AS empty, ARRAY[NULL]::pg_catalog.text[] AS lone, ARRAY[NULL]::pg_catalog.int8[] AS "loneNumber",
        '[0:1]={a,NULL}'::pg_catalog.text[] AS shifted, '[-2:-1][1:2]={{1,NULL},{3,4}}'::pg_catalog.int8[] AS "shiftedTwice",
        '[9:10]={a,NULL}'::pg_catalog.text[] AS "shiftedFromNine"`);
    assert.deepEqual({ ...row }, {
        n: ['1', null, '3'], nested: [['a', null], ['NULL', 'b']], empty: [], lone: [null], loneNumber: [null], shifted: ['a', null], shiftedTwice: [['1', null], ['3', '4']],
        shiftedFromNine: ['a', null],
    });
});

test('every array type of the catalog, a table\'s rows, a domain\'s and pgvector\'s among them, reads its NULL elements null at any depth and from any subscript, and its empty array empty, on each client of the repositories', async () => {
    const types = (await s.sql<Array<{ element: string }>>`SELECT pg_catalog.format('%I.%I', n.nspname, t.typname) AS element
        FROM pg_catalog.pg_type t JOIN pg_catalog.pg_namespace n ON n.oid = t.typnamespace WHERE t.typarray <> 0 ORDER BY t.typarray`).map((t) => t.element);
    for (const kind of ['pg_catalog.bool', 'pg_catalog.jsonb', 'pg_catalog.box', 'pg_catalog.int4range', 'pg_catalog.record', 'core.passages',
        'information_schema.cardinal_number', 'extensions.vector', 'public.lesson_mood', 'public.lesson_pair']) assert.ok(types.includes(kind), kind);
    const filled = (element: string) => sql.raw(`SELECT pg_catalog.array_fill(NULL::${element}, ARRAY[1]) AS lone,
        pg_catalog.array_fill(NULL::${element}, ARRAY[2, 2]) AS nested, pg_catalog.array_fill(NULL::${element}, ARRAY[2], ARRAY[0]) AS shifted,
        pg_catalog.array_fill(NULL::${element}, ARRAY[0]) AS empty`);
    const nulls = { lone: [null], nested: [[null, null], [null, null]], shifted: [null, null], empty: [] };
    for (const [name, db] of readers()) {
        const misread: string[] = [];
        for (const element of types) {
            try {
                const [row] = await db.execute(filled(element));
                if (!isDeepStrictEqual({ ...row }, nulls)) misread.push(`${element}[]: ${inspect({ ...row }, { breakLength: Infinity })}`);
            } catch (error) {
                misread.push(`${element}[]: ${String(error)}`);
            }
        }
        assert.deepEqual(misread, [], `${name} client: ${misread.length} of ${types.length} array types misread`);
    }
});

/** Each type's values, as SQL writes them, the text NULL among them where the type has one, and texts the server quotes in a list. */
const VALUES: ReadonlyArray<readonly [element: string, values: readonly string[]]> = [
    ['pg_catalog.bool', ['true', 'false']],
    ['pg_catalog.int2', ['1', '-32768']],
    ['pg_catalog.int4', ['1', '2147483647']],
    ['pg_catalog.int8', ['1', '9007199254740993']],
    ['pg_catalog.float4', ['1.5', '\'NaN\'', '\'-Infinity\'']],
    ['pg_catalog.float8', ['1.5', '\'Infinity\'', '-0.0']],
    ['pg_catalog.numeric', ['1.50', '\'NaN\'', '-0.000000001']],
    ['pg_catalog.oid', ['1', '4294967295']],
    ['pg_catalog.text', ['\'a\'', '\'NULL\'', '\'null\'', '\'Null\'', '\'\'', '\' blank \'', '\'a"b\'', '\'c\\d\'', '\'{x}\'', '\'y,z\'', '\'a;b\'', '\'🙂\'']],
    ['pg_catalog.varchar', ['\'NULL\'', '\'a b\'']],
    ['pg_catalog.bpchar', ['\'NULL\'', '\'ab\'']],
    ['pg_catalog.name', ['\'NULL\'', '\'x\'']],
    ['pg_catalog."char"', ['\'N\'', '\'x\'']],
    ['pg_catalog.uuid', ['\'00000000-0000-4000-8000-000000000001\'', '\'ffffffff-ffff-ffff-ffff-ffffffffffff\'']],
    ['pg_catalog.json', ['\'{"a": [1, null], "b": "x\\"y"}\'', '\'null\'', '\'"NULL"\'', '\'[]\'']],
    ['pg_catalog.jsonb', ['\'{"a": [1, null], "b": "x\\"y"}\'', '\'null\'', '\'"NULL"\'', '\'[]\'']],
    ['pg_catalog.date', ['\'2026-01-02\'', '\'infinity\'']],
    ['pg_catalog.timestamp', ['\'2026-01-02 03:04:05.123456\'', '\'-infinity\'']],
    ['pg_catalog.timestamptz', ['\'2026-01-02 03:04:05+00\'', '\'infinity\'']],
    ['pg_catalog.time', ['\'03:04:05\'', '\'24:00:00\'']],
    ['pg_catalog.interval', ['\'1 day 02:00:00\'', '\'-1 mon\'']],
    ['pg_catalog.bytea', ['\'\\x0102\'', '\'\'']],
    ['pg_catalog.box', ['\'(1,1),(0,0)\'', '\'(2,2),(1,1)\'']],
    ['pg_catalog.point', ['\'(1,2)\'', '\'(-1.5,0)\'']],
    ['pg_catalog.inet', ['\'127.0.0.1\'', '\'::1\'']],
    ['pg_catalog.int4range', ['\'[1,3)\'', '\'empty\'']],
    ['pg_catalog.int4multirange', ['\'{[1,3), [5,7)}\'', '\'{}\'']],
    ['pg_catalog.tsvector', ['\'a:1 b:2\'', '\'\'']],
    ['public.lesson_mood', ['\'NULL\'', '\'a b\'']],
    ['public.lesson_pair', ['\'(1,x)\'', '\'(,NULL)\'', '\'(2,"a,b ""c""")\'']],
    ['pg_catalog.record', ['ROW(1, \'x\')', 'ROW(NULL, \'NULL\')', 'ROW(\'a,b "c"\', 2)']],
    ['extensions.vector', ['\'[1,2]\'', '\'[1.5,-2]\'']],
    ['extensions.halfvec', ['\'[1,2]\'', '\'[0.5,3]\'']],
    ['extensions.sparsevec', ['\'{1:1.5}/3\'', '\'{}/2\'']],
];

test('every other element reads as a value of its type alone reads, quoted or not, in a list and in a list of lists, the text NULL as that text', async () => {
    for (const [name, db] of readers()) {
        const misread: string[] = [];
        for (const [element, values] of VALUES) {
            try {
                const [row] = await db.execute<Record<string, unknown>>(sql.raw(`SELECT ARRAY[${values[0]}, NULL, ${values.slice(1).join(', ')}]::${element}[] AS list,
                    ARRAY[ARRAY[${values[0]}, NULL], ARRAY[NULL, ${values[1]}]]::${element}[] AS nested, ${values.map((v, i) => `(${v})::${element} AS v${i}`).join(', ')}`));
                const alone = values.map((_, i) => row![`v${i}`]);
                const read = [row!.list, row!.nested];
                if (!isDeepStrictEqual(read, [[alone[0], null, ...alone.slice(1)], [[alone[0], null], [null, alone[1]]]])) {
                    misread.push(`${element}[]: ${inspect(read, { breakLength: Infinity })}, each alone ${inspect(alone, { breakLength: Infinity })}`);
                }
            } catch (error) {
                misread.push(`${element}[]: ${String(error)}`);
            }
        }
        assert.deepEqual(misread, [], `${name} client: ${misread.length} of ${VALUES.length} array types misread`);
    }
});

test('a list parameter goes as the driver writes it: the server holds each text as sent, a null as NULL, and the read gives it back', async () => {
    const texts = ['a"b', 'c\\d', '{x}', 'y,z', '', ' blank ', '🙂', null, 'NULL', 'null'];
    const numbers = [1, null, 2 ** 53 - 1];
    const [row] = await product.db.execute<{ t: unknown; n: unknown; same: boolean }>(sql`SELECT x.t, x.n,
        x.t IS NOT DISTINCT FROM ARRAY['a"b', 'c\\d', '{x}', 'y,z', '', ' blank ', '🙂', NULL, 'NULL', 'null']::pg_catalog.text[]
            AND x.n IS NOT DISTINCT FROM ARRAY[1, NULL, 9007199254740991]::pg_catalog.int8[] AS same
        FROM (SELECT ${sql.param(texts)}::pg_catalog.text[] AS t, ${sql.param(numbers)}::pg_catalog.int8[] AS n) AS x`);
    assert.equal(row!.same, true);
    assert.deepEqual(row!.t, texts);
    assert.deepEqual(row!.n, numbers.map((n) => (n === null ? null : String(n))));
    // The empty list; a list's text as Drizzle writes a column's, sent as given; a nested list; an element undefined, refused as the driver refuses it.
    const [more] = await product.db.execute<{ empty: unknown; literal: unknown; nested: unknown }>(sql`SELECT ${sql.param([])}::pg_catalog.text[] AS empty,
        ${sql.param('{"a b",NULL}')}::pg_catalog.text[] AS literal, ${sql.param([['a', null], ['"', '\\']])}::pg_catalog.text[] AS nested`);
    assert.deepEqual({ ...more }, { empty: [], literal: ['a b', null], nested: [['a', null], ['"', '\\']] });
    const codeOf = (error: unknown): unknown => (error instanceof Error ? (error as { code?: unknown }).code ?? codeOf(error.cause) : undefined);
    await assert.rejects(product.db.execute(sql`SELECT ${sql.param(['a', undefined])}::pg_catalog.text[] AS t`), (error) => codeOf(error) === 'UNDEFINED_VALUE');
});

test('each connection of the pool reads so: two statements at once, on two connections', async () => {
    const both = await Promise.all([0, 1].map(() => product.db.execute<{ pid: number; l: unknown; b: unknown; at: unknown }>(
        sql`SELECT pg_catalog.pg_backend_pid() AS pid, ${TEXTS} AS l, ARRAY[true, NULL]::pg_catalog.bool[] AS b,
            ARRAY[NULL, '2026-01-02 03:04:05+00']::pg_catalog.timestamptz[] AS at FROM pg_catalog.pg_sleep(0.2)`)));
    assert.equal(new Set(both.map((rows) => rows[0]!.pid)).size, 2);
    for (const rows of both) assert.deepEqual([rows[0]!.l, rows[0]!.b, rows[0]!.at], [READ, [true, null], [null, '2026-01-02 03:04:05+00']]);
});

test('a driver\'s client set before Drizzle is handed it reads as one set after, and keeps the driver\'s record of the array types: a list typed by its element\'s type goes as a list', async () => {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const client = postgres(url.toString(), { max: 1, onnotice: () => {} });
    setArrayTypes(client);
    drizzle(client);
    try {
        // The driver builds a connection's first statement before its record is made: the typed list goes second.
        const [first] = await client<Array<{ at: unknown }>>`SELECT ARRAY[NULL, '2026-01-02 03:04:05+00']::pg_catalog.timestamptz[] AS at`;
        assert.deepEqual(first!.at, [null, '2026-01-02 03:04:05+00']);
        const [row] = await client<Array<{ l: unknown }>>`SELECT ${client.array(['a', null, 'NULL'], 25)}::pg_catalog.text[] AS l`;
        assert.deepEqual(row!.l, ['a', null, 'NULL']);
    } finally {
        await client.end({ timeout: 5 });
    }
});

test('the suites\' clients of the repositories read it as the product does; the driver\'s own client, as the text NULL', async () => {
    for (const [name, db] of readers()) {
        const [row] = await db.execute<{ l: unknown }>(sql`SELECT ${TEXTS} AS l`);
        assert.deepEqual(row!.l, READ, `${name} client`);
    }
    const [driver] = await s.sql<Array<{ l: unknown }>>`SELECT ARRAY['a', NULL, 'NULL']::pg_catalog.text[] AS l`;
    assert.deepEqual(driver!.l, ['a', 'NULL', 'NULL']);
});
