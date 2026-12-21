// What the DDL's opening does to the database it meets: where pgvector already is, and the search path it leaves every session of the
// database. pgvector belongs in the schema `extensions`, where a managed server often has it in public: the opening reads where it is,
// and in any schema but its own stops before it makes anything, saying where it is and where it belongs -- run as psql runs a file, a
// statement at a time stopping at the first error, and as the suites send it, one query; beside it, the neighbours it installs on: a
// database it never met, the schema made beforehand and empty, pgvector already there, as a second run of the file finds it. Every
// session of the database resolves pgvector's names and none of public's; the opening runs under the catalog's path, set before any of
// its statements, so that no operator or function a database's own path names first stands in for the catalog's. Needs a server, as the
// repository suites, and psql (GENESYSBRAIN_PSQL), as gate 13.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { createScratchDatabase } from '../../services/core/src/repositories/testing/scratchDatabase.ts';
import { emitDdl } from '../../services/core/src/schema/emit.ts';
import { makePsql } from '../db/check.ts';
import { DDL, REPO } from './emit.ts';

const psql = makePsql();
const PATH = 'pg_catalog, extensions, pg_temp';
const REFUSAL = (schema: string) => `pgvector is installed in schema ${schema} of this database, where ddl.sql needs it in schema extensions`;

/** The delivered DDL run on the database as psql runs a file: a statement at a time, stopping at the first error. */
const install = (db: string) => psql(db, ['-v', 'ON_ERROR_STOP=1', '-f', join(REPO, DDL)]);

/** A statement run in a session of its own, which a database's settings reach as it connects. */
const run = (db: string, statement: string) => psql(db, ['-At', '-v', 'ON_ERROR_STOP=1', '-c', statement]);

/** What a database holds that initdb did not give it: its schemas, where pgvector is, its own settings, its relations and functions outside the catalog. */
function state(db: string): unknown {
    const r = run(db, `SELECT json_build_object(
        'schemas', (SELECT json_agg(nspname ORDER BY nspname) FROM pg_namespace WHERE nspname NOT LIKE 'pg\\_%' AND nspname <> 'information_schema'),
        'vector', (SELECT extnamespace::regnamespace::text || ' ' || extversion FROM pg_extension WHERE extname = 'vector'),
        'settings', (SELECT setconfig FROM pg_db_role_setting WHERE setrole = 0 AND setdatabase = (SELECT oid FROM pg_database WHERE datname = current_database())),
        'relations', (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname NOT LIKE 'pg\\_%' AND n.nspname <> 'information_schema'),
        'functions', (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname NOT LIKE 'pg\\_%' AND n.nspname <> 'information_schema'))`);
    assert.equal(r.code, 0, r.out);
    return JSON.parse(r.out);
}

/** The first error a run printed, without psql's prefix. */
const firstError = (out: string) => /ERROR: {2}(.*)/.exec(out)?.[1];

for (const [where, before] of [['public', 'CREATE EXTENSION vector SCHEMA public'], ['vec', 'CREATE SCHEMA vec; CREATE EXTENSION vector SCHEMA vec']]) {
    test(`a database that holds pgvector in schema ${where}: the DDL stops before it makes anything, and says where pgvector is and where it belongs`, async () => {
        const s = await createScratchDatabase({ install: false });
        try {
            assert.equal(run(s.name, before).code, 0);
            const found = state(s.name);
            assert.equal((found as { vector: string }).vector.split(' ')[0], where, 'pgvector is where the case put it');

            const byFile = install(s.name);
            assert.equal(byFile.code, 3, byFile.out);
            assert.equal(firstError(byFile.out), REFUSAL(where), byFile.out);
            assert.match(byFile.out, /HINT: {2}ddl\.sql moves nothing it did not make: /);
            assert.deepEqual(state(s.name), found, 'nothing made, nothing set on the database, and pgvector where it was');

            // As the suites send it: one query, read whole before its first statement runs.
            await assert.rejects(s.sql.unsafe(readFileSync(join(REPO, DDL), 'utf8')).simple(), (e: Error) => e.message === REFUSAL(where));
            assert.deepEqual(state(s.name), found, 'nor through one query');
        } finally {
            await s.drop();
        }
    });
}

test("a database whose path names public first, where the catalog's names were made over again: the DDL's opening reads the catalog's", async () => {
    const s = await createScratchDatabase({ install: false });
    try {
        for (const statement of [
            'CREATE FUNCTION public.never_differs(text, text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$SELECT false$$',
            'CREATE OPERATOR public.<> (LEFTARG = text, RIGHTARG = text, FUNCTION = public.never_differs)',
            "CREATE FUNCTION public.format(text, name, text) RETURNS text LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'the format() of public ran'; END$$",
            `ALTER DATABASE "${s.name}" SET search_path = public, pg_catalog`,
        ]) assert.equal(run(s.name, statement).code, 0, statement);
        // The controls: in a session of the database the names made there answer, so the case is not vacuous.
        assert.equal(run(s.name, "SELECT 'a'::text <> 'b'::text").out.trim(), 'f', 'the <> made in public answers');
        assert.match(run(s.name, "SELECT format('%I', 'x'::name, 'y')").out, /the format\(\) of public ran/, 'the format() made in public answers');

        // pgvector in public: refused at its check, nothing made.
        assert.equal(run(s.name, 'CREATE EXTENSION vector SCHEMA public').code, 0);
        const found = state(s.name);
        const refused = install(s.name);
        assert.equal(refused.code, 3, refused.out);
        assert.equal(firstError(refused.out), REFUSAL('public'), refused.out);
        assert.deepEqual(state(s.name), found, 'nothing made, nothing set on the database');

        // pgvector gone: the file installs, and the catalog's format() wrote the database's settings.
        assert.equal(run(s.name, 'DROP EXTENSION vector').code, 0);
        const installed = install(s.name);
        assert.equal(installed.code, 0, installed.out);
        const settings = (state(s.name) as { settings: string[] }).settings;
        assert.deepEqual([...settings].sort(), ['hnsw.iterative_scan=relaxed_order', 'jit=off', `search_path=${PATH}`]);
    } finally {
        await s.drop();
    }
});

test('a database the DDL never met: it installs, pgvector in its schema, and every session resolves pgvector\'s names and none of public\'s', async () => {
    const s = await createScratchDatabase({ install: false });
    try {
        const r = install(s.name);
        assert.equal(r.code, 0, r.out);
        const found = state(s.name) as { schemas: string[]; vector: string; settings: string[] };
        assert.deepEqual(found.schemas, ['core', 'extensions', 'public']);
        assert.equal(found.vector.split(' ')[0], 'extensions');
        assert.deepEqual(found.settings, ['hnsw.iterative_scan=relaxed_order', `search_path=${PATH}`, 'jit=off']);

        assert.equal(run(s.name, 'SHOW search_path').out.trim(), PATH);
        assert.equal(run(s.name, "SELECT '[1,2]'::halfvec(2)").out.trim(), '[1,2]', "pgvector's names resolve");
        assert.equal(run(s.name, 'CREATE TYPE public.preamble_probe AS (x integer)').code, 0);
        assert.equal(run(s.name, 'SELECT NULL::public.preamble_probe IS NULL').out.trim(), 't', 'the control: the type is there, named with its schema');
        const unqualified = run(s.name, 'SELECT NULL::preamble_probe IS NULL');
        assert.equal(firstError(unqualified.out), 'type "preamble_probe" does not exist', "a name of public's, unqualified, resolves to nothing");
    } finally {
        await s.drop();
    }
});

// @lesson -- red with the session that ran the DDL left on the catalog's path: the suites, which send it and then their own statements on
// one connection, could name no type or function of pgvector's. The file leaves its session on the database's path once all is made.
test("the session that ran the DDL goes on under the database's path, pgvector's names resolved, as every session of the database", async () => {
    const s = await createScratchDatabase({ install: false });
    try {
        const r = psql(s.name, ['-At', '-v', 'ON_ERROR_STOP=1', '-f', join(REPO, DDL), '-c', 'SHOW search_path', '-c', "SELECT '[1,2]'::halfvec(2)"]);
        assert.equal(r.code, 0, r.out);
        assert.deepEqual(r.out.trim().split('\n').slice(-2), [PATH, '[1,2]']);
    } finally {
        await s.drop();
    }
});

test("the DDL run again on a database it installed: pgvector's check passes, and the run meets what the first one made", async () => {
    const s = await createScratchDatabase({ install: false });
    try {
        assert.equal(install(s.name).code, 0);
        const again = install(s.name);
        assert.equal(again.code, 3, again.out);
        assert.match(firstError(again.out) ?? '', /^relation "[a-z0-9_]+" already exists$/, 'the first error is a table the first run made');
        // And the opening alone, as a suite that installs tables of its own after the delivered DDL runs it.
        const opening = psql(s.name, ['-v', 'ON_ERROR_STOP=1', '-f', '-'], emitDdl({ functions: [], deferred: [] }, {}));
        assert.equal(opening.code, 0, opening.out);
    } finally {
        await s.drop();
    }
});

for (const [what, before] of [
    ["pgvector's schema made beforehand, and empty", 'CREATE SCHEMA extensions'],
    ['pgvector already in its schema', 'CREATE SCHEMA extensions; CREATE EXTENSION vector SCHEMA extensions'],
]) {
    test(`a database with ${what}: the DDL installs, pgvector in its schema`, async () => {
        const s = await createScratchDatabase({ install: false });
        try {
            assert.equal(run(s.name, before).code, 0);
            const r = install(s.name);
            assert.equal(r.code, 0, r.out);
            assert.equal((state(s.name) as { vector: string }).vector.split(' ')[0], 'extensions');
        } finally {
            await s.drop();
        }
    });
}
