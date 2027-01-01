// A scratch database with the delivered schema installed, for suites that need a Postgres: gate 13's server, DATABASE_URL, else the pinned
// one tools/db-up starts, and its refusal, by name -- a cluster holding a role or a database initdb did not create is somebody else's,
// and nothing here will run on it. EXEMPT is what a suite running beside this one holds: a database this harness named -- its prefix, the
// pid of the process that created it, eight hex digits -- whose process is still running on this machine, and a role everything that
// depends on it is in such databases. The pid is all the exemption checks: one whose process is gone is the leftover of an interrupted
// run, refused until someone drops it, unless the system has since given its pid to another. A cluster handed to these suites empty is
// handed back empty, and gate 13 can run on it next. The schema is the delivered file, services/core/db/ddl.sql, executed as is, for a
// suite that installed its own idea of it would prove that idea; one that tries the file itself asks for a database with nothing installed.

import { randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { connectDatabase, setArrayTypes, startupParameters, type Database } from '../../../../../packages/db/src/index.ts';
import { lessonUrl } from './waits.ts';

export const SCRATCH_PREFIX = 'genesysbrain_repository_test_';
const REPO = join(import.meta.dirname, '../../../../..');
const DDL = join(REPO, 'services/core/db/ddl.sql');

/**
 * The cluster's address, its maintenance database: every address of the suites derives from it, and names their connections the lesson's
 * (waits.ts, LESSON) -- the suites' own clients, the product's they open, their children's --, whose waits and holds a lesson reads.
 */
export function maintenanceUrl(): string {
    return lessonUrl(process.env.DATABASE_URL
        ?? `postgresql://postgres:postgres@127.0.0.1:${process.env.GENESYSBRAIN_DB_PORT ?? '54329'}/postgres`);
}

function urlFor(database: string): string {
    const u = new URL(maintenanceUrl());
    u.pathname = `/${database}`;
    return u.toString();
}

/** One session's client on `url` that names no setting as it starts: what holds in it is what the server gives its role and its database. */
export const bareClient = (url: string): postgres.Sql => postgres(url, { max: 1, onnotice: () => {} });

export type ScratchDatabase = {
    readonly db: Database;
    readonly name: string;
    /** Raw SQL for fixtures and assertions. Suites only: product code goes through repositories. */
    readonly sql: postgres.Sql;
    drop(): Promise<void>;
};

export type CatalogObject = {
    readonly kind: string;
    readonly name: string;
    /** A role's: the databases that hold what depends on it -- a right on a database, or its ownership, that database --, '' for what none holds. */
    readonly within?: readonly string[];
};

/** A name this harness gives a database, with the pid of the process that gave it. */
const SCRATCH_NAME = new RegExp(`^${SCRATCH_PREFIX}([1-9][0-9]*)_[0-9a-f]{8}$`);

/** Whether a process with this pid is running on this machine. Signal 0 probes and sends nothing. */
export function processIsLive(pid: number): boolean {
    // 0 and the negatives name process groups to kill(), not a process.
    if (!Number.isSafeInteger(pid) || pid <= 0) return false;
    try {
        process.kill(pid, 0);
        return true;
    } catch (error) {
        // EPERM: the process exists and belongs to someone else. ESRCH: there is none.
        return (error as { code?: unknown }).code === 'EPERM';
    }
}

/**
 * What initdb did not create, as `kind name`, less the scratch databases of suites still running, and the roles everything that depends on
 * them is in those databases: the delivered grants', which a suite makes in one transaction with what depends on them, or one that took its
 * database's name, nothing left depending on it. Pure: the catalog rows and the liveness probe are handed in.
 */
export function foreignObjects(rows: readonly CatalogObject[], isLive: (pid: number) => boolean): string[] {
    const running = (database: string): boolean => {
        const scratch = SCRATCH_NAME.exec(database);
        return scratch !== null && isLive(Number(scratch[1]));
    };
    return rows.filter((r) => {
        if (r.kind === 'database') return !running(r.name);
        const within = r.within ?? [];
        return within.length === 0 ? !SCRATCH_NAME.test(r.name) : !within.every(running);
    }).map((r) => `${r.kind} ${r.name}`);
}

/**
 * What foreignObjects finds on a cluster, `read` one reading of it. Where it finds something, the cluster is read once more, whole, and that
 * reading alone is judged: a suite beside this one may have dropped its database and ended between the reading and the look for its process,
 * and is in the second no more. An object of the second alone came in between, and is as foreign as any.
 */
export async function foreignIn(read: () => Promise<readonly CatalogObject[]>, isLive: (pid: number) => boolean): Promise<string[]> {
    const found = foreignObjects(await read(), isLive);
    return found.length === 0 ? found : foreignObjects(await read(), isLive);
}

/** A name for a scratch database of this process's. Drawn by randomInt, which the two worlds' seeded draws leave the machine's (tools/sealed/testing/twoWorlds.ts): each world its own. */
const scratchName = (): string => `${SCRATCH_PREFIX}${process.pid}_${randomInt(0x1_0000_0000).toString(16).padStart(8, '0')}`;

/**
 * The roles a suite gave its database's name that nothing depends on any more, dropped: the delivered service role, which every Space made
 * in the cluster while it is there grants to (services/core/db/space_lexicon.sql), so that it goes with the last database that held a grant.
 */
async function dropRolesLeft(admin: postgres.Sql): Promise<void> {
    const left = await admin<Array<{ rolname: string }>>`
        SELECT r.rolname FROM pg_roles r WHERE r.oid >= 16384 AND starts_with(r.rolname, ${SCRATCH_PREFIX})
            AND NOT EXISTS (SELECT 1 FROM pg_shdepend s WHERE s.refclassid = 'pg_authid'::regclass AND s.refobjid = r.oid)`;
    for (const { rolname } of left) await admin.unsafe(`DROP ROLE IF EXISTS "${rolname}"`).catch(() => {});
}

/**
 * A lock of the suites' on the cluster, by its name, until what it answers is called: one suite's alone, or several's beside each other.
 * The delivered grants' roles are the cluster's: a suite that makes them where no other sees them (tools/db/verify.test.ts) holds it
 * alone, and those that leave them there for the product to connect as, beside each other.
 */
export async function clusterLock(name: string, how: 'alone' | 'beside'): Promise<() => Promise<void>> {
    const admin = postgres(maintenanceUrl(), { max: 1, onnotice: () => {} });
    await admin.unsafe(`SELECT pg_catalog.pg_advisory_lock${how === 'beside' ? '_shared' : ''}(pg_catalog.hashtextextended($1, 0))`, [name]);
    return () => admin.end({ timeout: 5 });
}

/** The lock on the delivered grants' roles. */
export const DELIVERED_ROLES = 'the delivered grants\' roles';

/**
 * Every role and database initdb did not create. What depends on a role inside a database is recorded in that database's row; a database's
 * own right or owner is a shared object's, recorded in none, and stands for the database it names.
 */
export function catalogObjects(admin: postgres.Sql | postgres.TransactionSql): Promise<CatalogObject[]> {
    return admin<CatalogObject[]>`
        SELECT 'role' AS kind, r.rolname::text AS name, ARRAY(
            SELECT DISTINCT coalesce(d.datname::text, granted.datname::text, '') FROM pg_shdepend s LEFT JOIN pg_database d ON d.oid = s.dbid
                LEFT JOIN pg_database granted ON s.dbid = 0 AND s.classid = 'pg_database'::regclass AND granted.oid = s.objid
            WHERE s.refclassid = 'pg_authid'::regclass AND s.refobjid = r.oid) AS within
        FROM pg_roles r WHERE r.oid >= 16384
        UNION ALL
        SELECT 'database', datname::text, ARRAY[]::text[] FROM pg_database
        WHERE datname NOT IN ('postgres', 'template0', 'template1')`;
}

/**
 * The repositories' client: a driver's client of the suite's own, under the product's startup parameters and reading its
 * arrays as the product does (setArrayTypes), or the product's client itself (packages/db/src/index.ts, connectDatabase),
 * as the service opens it -- its pool, the BEGIN that names READ COMMITTED, its transaction guard.
 */
function repositoriesClient(url: string, which: 'scratch' | 'product'): { db: Database; close: () => Promise<void> } {
    if (which === 'product') {
        const handle = connectDatabase(url);
        return { db: handle.db, close: () => handle.close() };
    }
    const client = postgres(url, { max: 4, onnotice: () => {}, connection: startupParameters() });
    const db = drizzle(client);
    setArrayTypes(client);
    return { db, close: () => client.end({ timeout: 5 }) };
}

/**
 * A scratch database with the delivered schema installed, or, with `install: false`, as CREATE DATABASE made it. Its `db`
 * is the suite's own client, or, with `client: 'product'`, the product's, which `drop` closes: the write path's suites
 * run the family store on the client the service runs it on.
 */
export async function createScratchDatabase(options: { install?: boolean; client?: 'scratch' | 'product' } = {}): Promise<ScratchDatabase> {
    const admin = postgres(maintenanceUrl(), { max: 1, onnotice: () => {} });
    const name = scratchName();
    let repositories: { db: Database; close: () => Promise<void> } | undefined;
    try {
        const foreign = await foreignIn(() => catalogObjects(admin), processIsLive);
        if (foreign.length > 0) {
            throw new Error(`${maintenanceUrl().replace(/:[^:@/]*@/, ':***@')} is not an empty cluster: it holds `
                + `${foreign.join(', ')}. These suites create and drop databases, and will not do it on a cluster `
                + 'they cannot tell is theirs. Point DATABASE_URL at a cluster initdb just made (docs/architecture/building-and-checking.md).');
        }
        // Made before the database, which it opens no connection to until a statement: a URL the product's client
        // refuses leaves no database behind.
        repositories = repositoriesClient(urlFor(name), options.client ?? 'scratch');
        await admin.unsafe(`CREATE DATABASE "${name}"`);
    } catch (error) {
        await Promise.all([repositories?.close(), admin.end({ timeout: 5 })]);
        throw error;
    }
    const { db, close } = repositories;
    // Two clients, not one. Drizzle's adapter makes the client it holds send jsonb as given and read dates as given, and the
    // repositories' client reads its arrays as the product does: the suites' own SQL gets the driver's client, nobody's rewiring,
    // under the database's path. The repositories' client starts under the product's startup parameters (packages/db/src/index.ts,
    // startupParameters): the suites resolve the repositories' names, plan their statements and bound them as the service does.
    const raw = postgres(urlFor(name), { max: 4, onnotice: () => {} });
    const drop = async () => {
        await Promise.all([close(), raw.end({ timeout: 5 })]);
        await admin.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
        await dropRolesLeft(admin);
        await admin.end({ timeout: 5 });
    };
    if (options.install === false) return { db, name, sql: raw, drop };
    try {
        // The DDL goes as one query, which the server reads whole before its first statement runs:
        // its own SET standard_conforming_strings comes too late for the literals below it, so the
        // setting is made first, on the connection the DDL then goes through.
        const installer = await raw.reserve();
        try {
            await installer.unsafe('SET standard_conforming_strings = on').simple();
            await installer.unsafe(readFileSync(DDL, 'utf8')).simple();
        } finally {
            installer.release();
        }
    } catch (error) {
        await drop();
        throw error;
    }
    return { db, name, sql: raw, drop };
}

/**
 * A copy of the scratch database `s`, its relations under the same ids, as CREATE DATABASE makes one of a template: nobody may be connected to that meanwhile, so
 * the sessions of `s` are ended, and its clients open others at their next statement.
 */
export async function twinOf(s: ScratchDatabase): Promise<Pick<ScratchDatabase, 'name' | 'sql' | 'drop'>> {
    const admin = postgres(maintenanceUrl(), { max: 1, onnotice: () => {} });
    const name = scratchName();
    const sql = postgres(urlFor(name), { max: 2, onnotice: () => {} });
    const drop = async () => {
        await sql.end({ timeout: 5 });
        await admin.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
        await admin.end({ timeout: 5 });
    };
    try {
        await admin`SELECT pg_catalog.pg_terminate_backend(pid) FROM pg_catalog.pg_stat_activity WHERE datname = ${s.name}`;
        await admin.unsafe(`CREATE DATABASE "${name}" TEMPLATE "${s.name}"`);
    } catch (error) {
        await drop();
        throw error;
    }
    return { name, sql, drop };
}
