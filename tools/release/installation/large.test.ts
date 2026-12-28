// The query that makes a large Space (large.ts), typed on this tree's schema and on the last release's, in whose database the check of an
// upgrade types it: every row it makes where the schema's keys say, each document's fingerprint its passages'; the table of its words past the
// size from which Postgres makes an index with more than one process, by the server's setting and by the server's own word; typed again where
// it was cut short, and refused once it has ended. That the program's readings are as they were with it there, restored.test.ts holds.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import postgres from 'postgres';
import { createScratchDatabase, maintenanceUrl } from '../../../services/core/src/repositories/testing/scratchDatabase.ts';
import { lastRelease, namedVersion, sectionsOf } from '../../compare/release.ts';
import { REPO } from '../../rehearsal/contracts.ts';
import { LARGE, largeQuery } from './large.ts';
import { tablesQuery } from './tables.ts';

const DDL = 'services/core/db/ddl.sql';
const ofTheTree = (path: string): string => readFileSync(join(REPO, path), 'utf8');
const ofTheLastRelease = (path: string): string =>
    execFileSync('git', ['-C', REPO, 'show', `${lastRelease(REPO, namedVersion(REPO), sectionsOf(ofTheTree('CHANGELOG.md'))).commit}:${path}`], { encoding: 'utf8', maxBuffer: 1 << 26 });

/** A session on a database with the schema `ddl` alone, as an operator's psql opens one, and what the server says to it. */
async function sessionOn(t: TestContext, ddl: string): Promise<{ readonly sql: postgres.Sql; readonly said: string[] }> {
    const database = await createScratchDatabase({ install: false });
    t.after(() => database.drop());
    const url = new URL(maintenanceUrl());
    url.pathname = `/${database.name}`;
    const said: string[] = [];
    const sql = postgres(url.toString(), { max: 1, onnotice: ({ message }) => { said.push(String(message)); } });
    t.after(() => sql.end({ timeout: 5 }));
    // A DDL that puts pg_textsearch in pg_catalog, as 1.0.2's does, makes there the release this server runs, which Postgres allows a session told so.
    await sql.unsafe('SET standard_conforming_strings = on; SET allow_system_table_mods = on');
    await sql.unsafe(ddl);
    await sql.unsafe('RESET allow_system_table_mods');
    return { sql, said };
}

/** Each foreign key of the schema, how many rows name another by it, and how many of them name one that is not there. */
async function namedBy(sql: postgres.Sql): Promise<ReadonlyArray<{ readonly key: string; readonly rows: number; readonly lost: number }>> {
    const asked = await sql<Array<{ query: string }>>`SELECT format('SELECT %L AS key, count(*)::int AS rows, count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM %s o WHERE %s))::int AS lost FROM %s f WHERE %s',
            c.conname, c.confrelid::regclass, string_agg(format('o.%I = f.%I', o.attname, f.attname), ' AND '), c.conrelid::regclass, string_agg(format('f.%I IS NOT NULL', f.attname), ' AND ')) AS query
        FROM pg_constraint c CROSS JOIN LATERAL unnest(c.conkey, c.confkey) k(named, naming)
        JOIN pg_attribute f ON f.attrelid = c.conrelid AND f.attnum = k.named JOIN pg_attribute o ON o.attrelid = c.confrelid AND o.attnum = k.naming
        WHERE c.contype = 'f' AND c.conparentid = 0 AND c.connamespace = 'core'::regnamespace GROUP BY c.oid`;
    return (await sql.unsafe<Array<{ key: string; rows: number; lost: number }>>(asked.map(({ query }) => query).join(' UNION ALL '))).filter(({ rows }) => rows > 0);
}

// @lesson -- red with the rows written in a replica's session, which checks no key and fires no trigger: a copy of words with no passage is made
// without a word, and is refused when it is put back. Red too with a count of our own in the place of the server's setting, and with rows whose
// words are kept elsewhere than in their table.
for (const [whose, ddl] of [['this tree\'s schema', () => ofTheTree(DDL)], ['the last release\'s', () => ofTheLastRelease(DDL)]] as const) {
    test(`@lesson on ${whose}: a Space whose every row holds, its words' table past the size from which Postgres makes an index with more than one process`, { timeout: 60_000 }, async (t) => {
        const { sql, said } = await sessionOn(t, ddl());
        // An eighth of the size it is unless set: the query follows it, and its Space is as much smaller.
        await sql.unsafe('SET min_parallel_table_scan_size = \'1MB\'');
        // Cut short after the Space is made, as by a connection lost: typed again, it goes on.
        const query = largeQuery();
        await sql.unsafe(query.slice(0, query.indexOf('COMMIT;') + 'COMMIT;'.length));
        const [made] = (await sql.unsafe<Array<Array<{ made: string }>>>(query)).at(-1)!;
        const keys = await namedBy(sql);
        assert.deepEqual(keys.filter(({ lost }) => lost > 0), []);
        const [{ words, vectors }] = await sql<[{ words: number; vectors: number }]>`SELECT count(*)::int AS words, count(embedding)::int AS vectors FROM core.passage_lexicon`;
        const rowsOf = (key: string): number | undefined => keys.find((one) => one.key === key)?.rows;
        assert.deepEqual([rowsOf('projects_owner_fk'), rowsOf('documents_cluster_fk'), rowsOf('passages_version_fk'), rowsOf('passage_lexicon_passage_fk')], [1, words / 50, words, words]);
        const [{ other }] = await sql<[{ other: number }]>`SELECT count(*)::int AS other FROM core.documents WHERE source_fingerprint <> core.source_fingerprint(project_id, document_id)`;
        assert.equal(other, 0, 'each fingerprint its passages\'');

        const [{ leaf, size, bytes }] = await sql<[{ leaf: string; size: string; bytes: number }]>`SELECT c.relname AS leaf, pg_size_pretty(pg_relation_size(c.oid)) AS size, pg_relation_size(c.oid)::int AS bytes
            FROM pg_class c WHERE c.relname = 'passage_lexicon_' || md5(${`${LARGE.project}/${LARGE.space}`})`;
        assert.ok(bytes > 3 * 2 ** 20 && bytes < 5 * 2 ** 20, `${size}: more than three times the setting, and of its measure`);
        assert.equal(made!.made, `the large Space: ${words} passages, ${vectors} of them with a vector; the table of its words ${size}, where Postgres makes an index with more than one process from 1MB on`);
        assert.ok(vectors > 0);
        /**
         * How the server says it makes an index of that table, given as many more processes as `most`. The key's: the choice is the table's, and the
         * index of the vectors would ask for the shared memory that a container may not have.
         */
        const index = async (most: number): Promise<string | undefined> => {
            said.length = 0;
            await sql.unsafe(`SET client_min_messages = debug1; SET maintenance_work_mem = '64MB'; SET max_parallel_maintenance_workers = ${most}; REINDEX INDEX core.${leaf}_pkey; RESET client_min_messages`);
            return said.flatMap((line) => new RegExp(`^building index "${leaf}_pkey" on table "${leaf}" (.*)$`).exec(line)?.[1] ?? [])[0];
        };
        assert.deepEqual([await index(2), await index(0)], ['with request for 1 parallel workers', 'serially']);

        const tables = async (): Promise<unknown> => (await sql.unsafe(tablesQuery())).flat();
        const before = await tables();
        await assert.rejects(sql.unsafe(query), /duplicate key value violates unique constraint "documents_pk"/);
        await sql.unsafe('ROLLBACK');
        assert.deepEqual(await tables(), before, 'typed once more, it changes nothing');
    });
}
