// tools/db/verify.sql held to what it refuses: the database's settings and svc_core's default privileges, each read on the delivered
// install with one thing changed, and the install as made beside them. Each list is read element by element, never as one text, which
// hides where an element ends: a setting by its name, as Postgres matches it, and its exact value -- the parameter gone, its name in
// another setting's value, a second entry of its name in capitals, refused --; a default privilege by its grantee, the role's whole name,
// and each privilege. The roles grants.sql makes are the cluster's: each case makes them in a transaction of its own, with the grants, the
// change and the file, and rolls it all back, so that a suite beside this one never sees them. Needs a server and psql
// (GENESYSBRAIN_PSQL), as gate 13.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { DELIVERED_ROLES, clusterLock, createScratchDatabase, type ScratchDatabase } from '../../services/core/src/repositories/testing/scratchDatabase.ts';
import { makePsql } from './check.ts';

const REPO = join(import.meta.dirname, '../..');
const GRANTS = readFileSync(join(REPO, 'services/core/db/grants.sql'), 'utf8');
const VERIFY = readFileSync(join(REPO, 'tools/db/verify.sql'), 'utf8');
const psql = makePsql();

let s: ScratchDatabase;
let free: (() => Promise<void>) | undefined;
before(async () => {
    // A suite that leaves the roles on the cluster for the product (tools/product/up.test.ts) would have each case's CREATE ROLE refused.
    free = await clusterLock(DELIVERED_ROLES, 'alone');
    s = await createScratchDatabase();
});
after(async () => {
    await s?.drop();
    await free?.();
});

/**
 * verify.sql on the install, granted, with the statements applied first, in one transaction rolled back
 * whatever happens: what it raised, or undefined when it agreed.
 */
function verifyAfter(statements: readonly string[]): string | undefined {
    const script = ['\\set ON_ERROR_STOP on', 'BEGIN;', GRANTS, ...statements.map((x) => `${x};`), VERIFY, 'ROLLBACK;'].join('\n');
    const r = psql(s.name, ['-f', '-'], script);
    if (r.code === 0) {
        assert.match(r.out, /NOTICE: {2}verify\.sql: the catalog agrees with what was declared/, r.out);
        return undefined;
    }
    const raised = /ERROR: {2}(.*)/.exec(r.out)?.[1];
    assert.ok(raised !== undefined && r.code === 3, `exit ${r.code}, and no error raised: ${r.out}`);
    return raised;
}

const database = (change: string) => `ALTER DATABASE "${s.name}" ${change}`;
const ITERATIVE = 'hnsw.iterative_scan=relaxed_order';
const PATH = 'search_path=pg_catalog, extensions, pg_temp';
/** A text, as a pattern that matches it and nothing else. */
const literally = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** verify.sql's refusal of a setting: what the database sets under its name, and what the DDL sets. */
const settingRefused = (found: string, want: string) => new RegExp(`^database ${literally(s.name)} sets ${literally(found)}, where the DDL sets ${literally(want)} on it: `);

test('the install as made and granted: verify.sql agrees with it', () => {
    assert.equal(verifyAfter([]), undefined);
});

// ------------------------------------------------------------------ the database's settings

test("the iterative scan gone, and its text in another setting's value: refused", () => {
    const raised = verifyAfter([database('RESET hnsw.iterative_scan'), database(`SET application_name = '${ITERATIVE}'`)]);
    assert.match(raised ?? '', settingRefused('no hnsw.iterative_scan', ITERATIVE));
});

test('the iterative scan set to OFF, which pgvector reads as off: refused', () => {
    // The control: pgvector reads the value as off, whatever its case.
    const read = psql(s.name, ['-At', '-v', 'ON_ERROR_STOP=1', '-c', "SELECT '[1]'::vector", '-c', "SET hnsw.iterative_scan = 'OFF'", '-c', 'SHOW hnsw.iterative_scan']);
    assert.deepEqual(read.out.trim().split('\n'), ['[1]', 'off'], read.out);
    const raised = verifyAfter([database("SET hnsw.iterative_scan = 'OFF'")]);
    assert.match(raised ?? '', settingRefused('hnsw.iterative_scan=OFF', ITERATIVE));
});

test('a second entry of the iterative scan, its name in capitals, which every session reads last: refused', () => {
    // ALTER DATABASE writes such an entry from a session of another database, on a server that does not
    // set the parameter itself: the name is not pgvector's there yet, and is kept as written, beside the
    // first. Written here into the catalog, where it reads the same on every server; every session of
    // the database then runs with the iterative scan off.
    const rows = "WHERE setrole = 0 AND setdatabase = (SELECT oid FROM pg_database WHERE datname = current_database())";
    const set = psql(s.name, ['-v', 'ON_ERROR_STOP=1', '-c', `UPDATE pg_db_role_setting SET setconfig = setconfig || '{HNSW.ITERATIVE_SCAN=off}'::text[] ${rows}`]);
    assert.equal(set.code, 0, set.out);
    try {
        const read = psql(s.name, ['-At', '-v', 'ON_ERROR_STOP=1', '-c', "SELECT '[1]'::vector", '-c', 'SHOW hnsw.iterative_scan']);
        assert.deepEqual(read.out.trim().split('\n'), ['[1]', 'off'], `the control: a session of the database runs with it off: ${read.out}`);
        assert.match(verifyAfter([]) ?? '', settingRefused(`${ITERATIVE} and HNSW.ITERATIVE_SCAN=off`, ITERATIVE));
    } finally {
        const undo = psql(s.name, ['-v', 'ON_ERROR_STOP=1', '-c', `UPDATE pg_db_role_setting SET setconfig = array_remove(setconfig, 'HNSW.ITERATIVE_SCAN=off') ${rows}`]);
        assert.equal(undo.code, 0, undo.out);
    }
    assert.equal(verifyAfter([]), undefined, 'and agreed once it is gone');
});

test("another setting whose value holds 'hnsw.iterative_scan=off', beside the iterative scan as the DDL sets it: admitted", () => {
    assert.equal(verifyAfter([database("SET application_name = 'hnsw.iterative_scan=off'")]), undefined);
});

test('a setting the DDL does not make, the database owner\'s own: admitted', () => {
    assert.equal(verifyAfter([database("SET work_mem = '64MB'")]), undefined);
});

test("a search path other than the DDL's, the default's two before pgvector's schema: refused", () => {
    const raised = verifyAfter([database('SET search_path = "$user", public, extensions, pg_temp')]);
    assert.match(raised ?? '', settingRefused('search_path="$user", public, extensions, pg_temp', PATH));
});

// @lesson -- red with the role's path refused whatever it is, or admitted whatever it is: a session of the service a pooler reset reads
// the role's path in its database, which the schema's step sets to the client's own (services/core/src/process/schema.ts, roleSettings).
test("the service's role given the client's own path in this database, as the schema's step gives it: admitted", () => {
    assert.equal(verifyAfter([`ALTER ROLE svc_core IN DATABASE "${s.name}" SET search_path = pg_catalog, pg_temp`]), undefined);
});

test("the service's role given another path in this database, or the client's own in every database: refused", () => {
    const own = /^svc_core has a search_path of its own, which its sessions get instead of the database's: /;
    assert.match(verifyAfter([`ALTER ROLE svc_core IN DATABASE "${s.name}" SET search_path = pg_catalog, extensions, public, pg_temp`]) ?? '', own);
    assert.match(verifyAfter([`ALTER ROLE svc_core IN DATABASE "${s.name}" SET search_path = 'pg_catalog, pg_temp'`]) ?? '', own, 'one schema of that name');
    assert.match(verifyAfter(['ALTER ROLE svc_core SET search_path = pg_catalog, pg_temp']) ?? '', own);
});

// ------------------------------------------------------------------ the default privileges

test("svc_core's default privileges taken, and held by a role whose name ends in svc_core: refused", () => {
    const raised = verifyAfter([
        'ALTER DEFAULT PRIVILEGES IN SCHEMA core REVOKE ALL ON TABLES FROM svc_core',
        'ALTER DEFAULT PRIVILEGES FOR ROLE svc_core_owner IN SCHEMA core REVOKE ALL ON TABLES FROM svc_core',
        'CREATE ROLE not_svc_core',
        'ALTER DEFAULT PRIVILEGES IN SCHEMA core GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO not_svc_core',
    ]);
    assert.equal(raised, 'no default privileges for svc_core on core: the next table created is unreachable by its owner');
});

test("svc_core's default privileges cut to SELECT: refused", () => {
    const raised = verifyAfter([
        'ALTER DEFAULT PRIVILEGES IN SCHEMA core REVOKE INSERT, UPDATE, DELETE, MAINTAIN ON TABLES FROM svc_core',
        'ALTER DEFAULT PRIVILEGES FOR ROLE svc_core_owner IN SCHEMA core REVOKE INSERT, UPDATE, DELETE, MAINTAIN ON TABLES FROM svc_core',
    ]);
    assert.match(raised ?? '', /^the default privileges \S+ gives svc_core on the tables it creates in core are SELECT, where svc_core holds exactly DELETE, INSERT, MAINTAIN, SELECT and UPDATE on every table of core$/);
});

test("svc_core's default privileges without MAINTAIN, which every table of core gives it to vacuum and analyze what a deletion touched: refused", () => {
    const raised = verifyAfter([
        'ALTER DEFAULT PRIVILEGES IN SCHEMA core REVOKE MAINTAIN ON TABLES FROM svc_core',
    ]);
    assert.match(raised ?? '', /^the default privileges \S+ gives svc_core on the tables it creates in core are DELETE, INSERT, SELECT, UPDATE, where svc_core holds exactly DELETE, INSERT, MAINTAIN, SELECT and UPDATE on every table of core$/);
});

test("svc_core given TRUNCATE by default beside its five, which no table of core gives it: refused", () => {
    const raised = verifyAfter(['ALTER DEFAULT PRIVILEGES FOR ROLE svc_core_owner IN SCHEMA core GRANT TRUNCATE ON TABLES TO svc_core']);
    assert.match(raised ?? '', /^the default privileges svc_core_owner gives svc_core on the tables it creates in core are DELETE, INSERT, MAINTAIN, SELECT, TRUNCATE, UPDATE, /);
});

test("the schema owner's row of default privileges gone, the installing role's as grants.sql makes it: admitted", () => {
    assert.equal(verifyAfter(['ALTER DEFAULT PRIVILEGES FOR ROLE svc_core_owner IN SCHEMA core REVOKE ALL ON TABLES FROM svc_core']), undefined);
});
