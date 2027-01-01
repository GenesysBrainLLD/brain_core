// The core's schema on its database, as the role that installs it: made at the first start from the delivered DDL and grants
// (services/core/db/ddl.sql, grants.sql) in one transaction, the database marked with their digest, where it holds neither the schema nor a
// mark; kept where it holds both, the tree's mark; brought to it from an earlier mark by the steps of schemaSteps.ts, each in a transaction
// with the mark it ends at, the data kept; refused in any other state, nothing changed. At each start the service's role given the client's
// session settings in its database, and its password where the caller asks; and what a rebuild of an index cut short left beside it dropped,
// which the upkeep that rebuilds them, no owner of a table, may not. One step at a time on a database, every write of it under an advisory
// lock on one session. The schema's process runs it before the core's two (schemaMain.ts), and ./tools/up: one path.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { startupParameters } from '../../../../packages/db/src/index.ts';
import { connectInstaller, scramVerifier, type Installer } from '../../../../packages/db/src/installer.ts';
import { LEFTOVER_INDEXES } from '../repositories/indexRebuild.ts';
import { failureCode } from '../repositories/postgresError.ts';
import { SERVICE_ROLE, StartRefused } from './names.ts';
import { failureLine, readOwnedEnvironment, type Owned } from './own.ts';
import { SCHEMA_STEPS, type SchemaStep } from './schemaSteps.ts';
import { readSchemaSettings } from './settings.ts';

const SQL = join(import.meta.dirname, '..', '..', 'db');

/** What a schema's mark starts with: a database's comment of another form, an operator's or initdb's own, is no mark. */
const MARK_FORM = 'genesysbrain schema ';

/** A schema's mark, its database's comment: the digest of its DDL and its grants. */
export const markOf = (ddl: string, grants: string): string => `${MARK_FORM}${createHash('sha256').update(ddl).update(grants).digest('hex')}`;

/** The schema this tree delivers: its DDL, its grants and its mark. */
export function deliveredSchema(): { readonly ddl: string; readonly grants: string; readonly mark: string } {
    const ddl = readFileSync(join(SQL, 'ddl.sql'), 'utf8');
    const grants = readFileSync(join(SQL, 'grants.sql'), 'utf8');
    return { ddl, grants, mark: markOf(ddl, grants) };
}

/** The steps that lead from `from` to `to`, in their order: none where the two are one, null where no chain of them does. */
export function stepsFrom(from: string, to: string, steps: readonly SchemaStep[] = SCHEMA_STEPS): SchemaStep[] | null {
    const chain: SchemaStep[] = [];
    for (let at = from; at !== to;) {
        const next = steps.find((step) => step.from === at);
        if (next === undefined || chain.includes(next)) return null;
        chain.push(next);
        at = next.to;
    }
    return chain;
}

/**
 * A database the schema's step does not bring to the tree's: a mark no chain of steps leads from, a mark with no schema `core` -- a
 * later tree's, which may keep its schema elsewhere --, or a schema `core` with no mark.
 */
export class AnotherSchema extends Error {
    constructor() {
        super('the database holds a schema that no step of this tree leads from');
        this.name = 'AnotherSchema';
    }
}

/** What the step did: the schema made, as it was, or brought by `steps` steps; and whether the service's role was made with it. */
export type SchemaEnsured = { readonly how: 'made' | 'kept' | 'evolved'; readonly steps: number; readonly roleMade: boolean };

/**
 * The service's password a step gives its role, as a SCRAM verifier: where the step makes the role, as ./tools/up asks, which keeps a
 * role it finds; or at every start, as the deploy asks, which rotates it.
 */
export type ServicePassword = { readonly verifier: string; readonly when: 'made' | 'every_start' };

/** The password's statement of a step's transaction, where `password` asks it of a role the step made or of every start; else none. */
const passwordSet = (password: ServicePassword | null, roleMade: boolean): string =>
    (password !== null && (roleMade || password.when === 'every_start') ? `ALTER ROLE "${SERVICE_ROLE}" PASSWORD '${password.verifier}';\n` : '');

/** The database's mark set, in the transaction of what it marks: COMMENT ON DATABASE takes a name, which format() gives it. */
const marked = (mark: string) => `DO $mark$ BEGIN EXECUTE format('COMMENT ON DATABASE %I IS %L', pg_catalog.current_database(), '${mark}'); END $mark$;`;

/**
 * The service's role's own settings in its database: the client's (packages/db, startupParameters), its path among them, which
 * tools/db/verify.sql admits of the role there alone. A session a pooler resets and hands on unset -- PgBouncer, a setting Postgres 17 does
 * not report, the path among them -- holds them all the same, never the database's path, which names pgvector's schema.
 */
const roleSettings = (): string => `DO $role$ BEGIN\n${Object.entries(startupParameters()).map(([name, value]) => settingOf(name, value)).join('')}END $role$;`;

/** A path as a list of plain names, as the client's constant writes it (packages/db, SERVICE_SEARCH_PATH). */
const PATH_LIST = /^[a-z_]+(, [a-z_]+)*$/;

/** One setting of the role's in its database, ALTER ROLE ... SET by a format() whose text is whole, as a census reads it: a value a literal;
 * the path a list, as SET takes one -- a quoted text would be one schema's name --, refused where it is no list of plain names. */
export function settingOf(name: string, value: string): string {
    if (name !== 'search_path') return `    EXECUTE format('ALTER ROLE %I IN DATABASE %I SET %I = %L', '${SERVICE_ROLE}', pg_catalog.current_database(), '${name}', '${value}');\n`;
    if (!PATH_LIST.test(value)) throw new Error(`the client's path is no list of plain names: ${value}`);
    return `    EXECUTE format('ALTER ROLE %I IN DATABASE %I SET search_path = %s', '${SERVICE_ROLE}', pg_catalog.current_database(), '${value}');\n`;
}

/** The lock one schema's step holds on its database, keyed by a digest the server makes of the lock's name. */
const LOCK_KEY = "pg_catalog.hashtext('genesysbrain schema')";

/**
 * How long the drop of a leftover index waits for whoever holds its table, a rebuild that is running still among them: past the server's deadlock_timeout, a second unless
 * set, at which an autovacuum gives the table up to whoever waits. Past it, the next start drops the index.
 */
const LEFTOVER_WAIT = '2s';

/**
 * Each index a rebuild cut short left beside another (repositories/indexRebuild.ts) dropped, no write of its table held; one that what is running
 * holds longer than LEFTOVER_WAIT, or that is gone by then, passed over: a start waits for no upkeep and never fails for one.
 */
async function leftoversDropped(installer: Installer): Promise<void> {
    const left = await installer.rows<{ readonly name: string }>(LEFTOVER_INDEXES);
    if (left.length === 0) return;
    await installer.run(`SET lock_timeout = '${LEFTOVER_WAIT}'`);
    for (const { name } of left) {
        // A name of Postgres's own making, of a name of the schema's: nothing in it to quote but what the quotes hold.
        await installer.run(`DROP INDEX CONCURRENTLY IF EXISTS core."${name}"`).catch((error: unknown) => {
            if (!PASSED_OVER.has(failureCode(error) ?? '')) throw error;
        });
    }
    await installer.run('RESET lock_timeout');
}

/** What passes a leftover over: its table held past the wait, and its name another's by then. */
const PASSED_OVER: ReadonlySet<string> = new Set(['55P03', '42704', '42P01']);

/**
 * The tree's schema on the installer's database: made where it holds neither the schema nor a mark; kept; or evolved; the service's
 * password set as `password` asks, in the transaction of the role's settings or of the schema's making; what a rebuild left beside an index
 * dropped. Refused, AnotherSchema, in any other state, before any write.
 */
export async function ensureSchema(installer: Installer, password: ServicePassword | null): Promise<SchemaEnsured> {
    const delivered = deliveredSchema();
    // A script is read whole before its first statement runs: the strings' reading set first, on the one connection the scripts then take.
    await installer.run('SET standard_conforming_strings = on');
    await installer.rows(`SELECT pg_catalog.pg_advisory_lock(${LOCK_KEY})`);
    try {
        const [found] = await installer.rows<{ readonly made: boolean; readonly mark: string | null }>(`SELECT pg_catalog.to_regnamespace('core') IS NOT NULL AS made,
            pg_catalog.shobj_description(oid, 'pg_database') AS mark FROM pg_catalog.pg_database WHERE datname = pg_catalog.current_database()`);
        const made = found?.made === true;
        const mark = found?.mark ?? null;
        if (!made && !(mark?.startsWith(MARK_FORM) ?? false)) {
            const roles = new Set((await installer.rows<{ readonly rolname: string }>('SELECT rolname FROM pg_catalog.pg_roles')).map((row) => row.rolname));
            const grants = delivered.grants.split('\n').filter((line) => !roles.has(/^CREATE ROLE "([^"]+)"/.exec(line)?.[1] ?? '')).join('\n');
            const roleMade = !roles.has(SERVICE_ROLE);
            await installer.run(`${delivered.ddl}\n${grants}\n${passwordSet(password, roleMade)}${marked(delivered.mark)}\n`);
            await installer.run(roleSettings());
            return { how: 'made', steps: 0, roleMade };
        }
        const steps = made && mark !== null ? stepsFrom(mark, delivered.mark) : null;
        if (steps === null) throw new AnotherSchema();
        for (const step of steps) await installer.run(`${step.sql}\n${marked(step.to)}\n`);
        await installer.run(`${roleSettings()}\n${passwordSet(password, false)}`);
        await leftoversDropped(installer);
        return { how: steps.length === 0 ? 'kept' : 'evolved', steps: steps.length, roleMade: false };
    } finally {
        await installer.rows(`SELECT pg_catalog.pg_advisory_unlock(${LOCK_KEY})`);
    }
}

/**
 * The schema's step, to its exit code: its settings read, the tree's schema ensured as the installer, the service's password the one the
 * core's address holds at every start, its verifier alone sent, so that a password the deploy rotates is taken at the next start. One
 * line: the schema ready, how and by how many steps, 0; a setting refused by its name, another schema, or a failure by its error's, 1.
 */
export async function runSchema(owned: Owned): Promise<number> {
    const { logger } = owned;
    try {
        readOwnedEnvironment(owned);
        const settings = readSchemaSettings(owned.environment);
        const installer = connectInstaller(settings.installer);
        try {
            const ensured = await ensureSchema(installer, { verifier: scramVerifier(settings.servicePassword), when: 'every_start' });
            logger.process('INFO', 'schema_ready', { how: ensured.how, steps: ensured.steps });
            return 0;
        } finally {
            await installer.close();
        }
    } catch (error) {
        if (error instanceof StartRefused) logger.process('CRITICAL', 'core_start_refused', { process: 'schema', setting: error.setting, reason: error.reason });
        else if (error instanceof AnotherSchema) logger.process('CRITICAL', 'schema_refused', { reason: 'another_schema' });
        else logger.process('CRITICAL', 'core_failed', { process: 'schema', why: 'start', ...failureLine(error) });
        return 1;
    }
}
