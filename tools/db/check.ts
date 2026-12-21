// GATE 13 — the schema installs on an empty database, and the catalog agrees with it. Every gate before this one reads the schema;
// this one runs it, for one byte a parser misreads can leave tables uncreated behind errors that name none of them. A pass, from an
// empty database and none of grants.sql's roles: services/core/db/ddl.sql, every error held to the declared gaps below; grants.sql;
// the oracle's audit (tools/db/oracle.ts); verify.sql, identity.sql, deletes.sql, stamps.sql, principal.sql, actors.sql,
// actions.sql, lists.sql, type-contract.sql, value-subjects.sql, tags-hold.sql and unit-key.sql, files of tools/db each raising on
// what it refutes; the service's statements as its own role, each seen run (tools/db/service-role.ts, tools/db/sql-census.ts);
// catalog.sql against the DDL, and the DDL's tables against the index's, each both ways. Two passes, for repeatable-from-empty; then
// the controls of the oracle (tools/db/oracle-cases.ts) and of the service's run (tools/db/service-role-cases.ts), each red as
// declared; then the cluster given back as it was found, what this run did not make named and left. tools/db/check.test.ts holds
// each step. A declared gap is counted and self-deleting, as in tools/bytes.

import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { scramVerifier } from '../../packages/db/src/installer.ts';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { invokedAsScript } from '../script.ts';
import { scrub } from '../text.ts';
import { KITCHEN_MUTATIONS, REAL_MUTATIONS, gateOracle, type GateOracle } from './oracle-cases.ts';
import { OWN_PATH } from './oracle.ts';
import {
    SERVICE_ROLE, SERVICE_ROLE_CONTROLS, SERVICE_URL_VARIABLE, controlFaults, readReport, reportFaults, type ServiceRoleControl, type Step,
} from './service-role-cases.ts';
import {
    REPOSITORIES, censusSummary, readCoverage, readRun, sqlCensus, unrunName, type Census, type CensusReading, type ScriptCoverage,
} from './sql-census.ts';

/** A password's verifier, as tools/db's runs and ./tools/up send it (packages/db/src/installer.ts). */
export { scramVerifier };

/** The database the gate creates and destroys. Never an existing one. */
export const SCRATCH_DB = 'genesysbrain_schema_check';

/**
 * A statement of the DDL expected to fail, with why, how many errors it causes, and the declared objects it takes down: both counts hold the
 * CASCADE, the honest size of a gap -- a table not created loses its constraints, its keys and its indexes, and a key pointing at it fails too.
 */
export type Gap = {
    /** Matches the psql error text. */
    matches: RegExp;
    errors: number;
    /** Matches the NAMES of the declared objects that therefore do not exist. */
    objects: RegExp;
    objectCount: number;
    reason: string;
};

// Empty. An entry declares the statements expected to fail, with their errors and the objects they take down, and this gate turns red
// when a declared count moves in either direction, zero included: deleting the entry is how the work reports itself finished. The
// tests in check.test.ts exercise the machinery against synthetic gaps, so the next gap meets the same standard.
export const KNOWN_GAPS: Gap[] = [];

// ---------------------------------------------------------------- the declared side

export type Declared = {
    tables: string[];
    checks: string[];
    pks: string[];
    uniques: string[];
    fks: string[];
    indexes: string[];
    /** Constraint triggers, which pg_constraint holds as contype 't' under the trigger's name (services/core/db/deferred-triggers.json). */
    triggers: string[];
};

/**
 * What the DDL says it creates, read off the file as text: the file is what runs, so the file is what the result is compared with, where an
 * import of the Drizzle schema would compare the schema with itself.
 */
export function parseDdl(sql: string): Declared {
    const body = scrub(sql);
    const all = (re: RegExp) => [...body.matchAll(re)].map((m) => m[1]);
    return {
        tables: all(/^CREATE TABLE "core"\."([^"]+)" \($/gm).sort(),
        checks: all(/^\s+CONSTRAINT "([^"]+)" CHECK /gm).sort(),
        pks: all(/^\s+CONSTRAINT "([^"]+)" PRIMARY KEY /gm).sort(),
        uniques: all(/^\s+CONSTRAINT "([^"]+)" UNIQUE /gm).sort(),
        fks: all(/^ALTER TABLE "core"\."[^"]+" ADD CONSTRAINT "([^"]+)"$/gm).sort(),
        indexes: all(/^CREATE (?:UNIQUE )?INDEX "([^"]+)" ON /gm).sort(),
        triggers: all(/^CREATE CONSTRAINT TRIGGER "([^"]+)" /gm).sort(),
    };
}

// ---------------------------------------------------------------- the catalog side

export type CatalogRow = { kind: string; name: string; detail: string };

/** The kinds catalog.sql emits. A row with any other kind is not a row. */
export const KINDS = ['table', 'check', 'fk', 'pk', 'unique', 'index'];

/**
 * Tab-separated rows only, of the kinds the query emits: psql's own output shares the stream, and a NOTICE or an ERROR never enters the
 * comparison as an object named after half a message; a line that is no row is dropped, and the run's exit code reports it.
 */
export function parseCatalog(tsv: string): CatalogRow[] {
    const out: CatalogRow[] = [];
    for (const line of tsv.split('\n')) {
        const parts = line.split('\t');
        if (parts.length !== 3) continue;
        const [kind, name, detail] = parts;
        if (!KINDS.includes(kind) && !kind.startsWith('constraint:')) continue;
        if (!name) continue;
        out.push({ kind, name, detail });
    }
    return out;
}

// ---------------------------------------------------------------- error accounting

export type ErrorVerdict = { unexpected: string[]; unmatched: Gap[]; miscounted: string[] };

/**
 * Split the errors a DDL run produced into the ones a gap already accounts for and the
 * ones nothing does, and report a gap whose count has moved in either direction.
 */
export function accountForErrors(errors: string[], gaps: Gap[] = KNOWN_GAPS): ErrorVerdict {
    const counted = new Map<Gap, number>(gaps.map((g) => [g, 0]));
    const unexpected: string[] = [];

    for (const err of errors) {
        const gap = gaps.find((g) => g.matches.test(err));
        if (gap) counted.set(gap, counted.get(gap)! + 1);
        else unexpected.push(err);
    }

    const unmatched = gaps.filter((g) => counted.get(g) === 0);
    const miscounted = gaps
        .filter((g) => counted.get(g)! > 0 && counted.get(g) !== g.errors)
        .map((g) => `known-gap declares ${g.errors} error(s), found ${counted.get(g)}: ${g.matches}`);

    return { unexpected, unmatched, miscounted };
}

/** The `ERROR:` lines psql wrote, one per entry, with the file prefix removed. */
export function errorLines(psqlOutput: string): string[] {
    return psqlOutput.split('\n')
        .filter((l) => /\bERROR:/.test(l))
        .map((l) => l.replace(/^.*?\bERROR:\s*/, '').trim());
}

// ---------------------------------------------------------------- comparison

export function compare(declared: Declared, rows: CatalogRow[], gaps: Gap[] = KNOWN_GAPS): string[] {
    const failures: string[] = [];
    const inCatalog = (kind: string) => new Set(rows.filter((r) => r.kind === kind).map((r) => r.name));
    const accountedFor = new Map<Gap, number>(gaps.map((g) => [g, 0]));

    // A unique key is a CREATE UNIQUE INDEX in this schema, never a table constraint:
    // the schema's emitter renders Drizzle's uniqueIndex() that way, so pg_constraint
    // holds no 'u' row at all and the catalog's index set is where to look. `mustExist`
    // is false for that one row and true for the rest, so an empty set is a failure
    // everywhere it would mean the check is vacuous.
    const pairs: Array<[label: string, want: string[], have: Set<string>, mustExist: boolean]> = [
        ['table', declared.tables, inCatalog('table'), true],
        ['check constraint', declared.checks, inCatalog('check'), true],
        ['primary key', declared.pks, inCatalog('pk'), true],
        ['unique key', declared.uniques, new Set([...inCatalog('unique'), ...inCatalog('index')]), false],
        ['foreign key', declared.fks, inCatalog('fk'), true],
        ['index', declared.indexes, inCatalog('index'), true],
        ['constraint trigger', declared.triggers, inCatalog('constraint:t'), false],
    ];

    for (const [label, want, have, mustExist] of pairs) {
        if (want.length === 0 && mustExist) {
            failures.push(`the DDL declares no ${label}, so nothing here is being checked`);
            continue;
        }
        const missing: string[] = [];
        for (const n of want.filter((x) => !have.has(x))) {
            const gap = gaps.find((g) => g.objects.test(n));
            if (gap) accountedFor.set(gap, accountedFor.get(gap)! + 1);
            else missing.push(n);
        }
        if (missing.length) {
            failures.push(`${missing.length} declared ${label}(s) are not in the catalog: `
                + `${missing.slice(0, 8).join(', ')}${missing.length > 8 ? ', …' : ''}`);
        }
    }

    // Uniqueness has to be real even though it is not a constraint. Without this the
    // row above would pass by being empty at both ends.
    const uniqueIndexes = declared.indexes.filter((n) => /_uq$|_uk$/.test(n));
    if (uniqueIndexes.length === 0) {
        failures.push('no unique index is declared, so nothing enforces uniqueness anywhere');
    }

    // The gap counts, which is what makes an entry self-deleting.
    for (const g of gaps) {
        const got = accountedFor.get(g)!;
        if (got === 0) {
            failures.push(`known-gap accounts for no missing object any more — delete the entry: ${g.objects}`);
        } else if (got !== g.objectCount) {
            failures.push(`known-gap declares ${g.objectCount} missing object(s), found ${got}: ${g.objects}`);
        }
    }

    // The other direction. An index Postgres creates for a primary key is named after
    // the constraint, so it is declared; anything else in core that the file does not
    // mention was put there by something other than this DDL.
    const declaredNames = new Set([
        ...declared.tables, ...declared.checks, ...declared.pks,
        ...declared.uniques, ...declared.fks, ...declared.indexes, ...declared.triggers,
    ]);
    const stray = rows.filter((r) => !declaredNames.has(r.name));
    if (stray.length) {
        failures.push(`${stray.length} object(s) exist in core that the DDL does not declare: `
            + `${stray.slice(0, 8).map((r) => `${r.kind} ${r.name}`).join(', ')}${stray.length > 8 ? ', …' : ''}`);
    }

    return failures;
}

/**
 * The table names the index declares, a third opinion: the DDL and the catalog agree only on what the DDL holds, and the index, derived of the
 * Drizzle sources by another tool, disagrees where a table fell out of the DDL; gate 15 finds the same without a server.
 */
export function tablesFromIndex(repo: string): string[] {
    const index = process.env.CODEMAP_INDEX ?? join(repo, 'index');
    const file = join(index, 'table_access.jsonl');
    if (!existsSync(file)) return [];
    const names = new Set<string>();
    for (const line of readFileSync(file, 'utf8').split('\n').filter(Boolean)) {
        const row = JSON.parse(line) as { table: string; mode: string };
        if (row.mode === 'define') names.add(row.table);
    }
    return [...names].sort();
}

// ---------------------------------------------------------------- running psql

/** psql against a database of the cluster; `input`, when given, is the script psql reads on stdin. */
export type Psql = (dbname: string, args: string[], input?: string) => { out: string; code: number };

/** `postgresql://…` for the maintenance database. */
export function maintenanceUrl(): string {
    return process.env.DATABASE_URL
        ?? `postgresql://postgres:postgres@127.0.0.1:${process.env.GENESYSBRAIN_DB_PORT ?? '54329'}/postgres`;
}

/**
 * What psql is handed for a database of the cluster: the URL without its password, which goes in the
 * environment, PGPASSWORD, since a list of processes shows every argument -- the superuser's password
 * among them, on a server that asks for one, as CI's does.
 */
export function psqlTarget(dbname: string): { url: string; env: NodeJS.ProcessEnv } {
    const u = new URL(maintenanceUrl());
    u.pathname = `/${dbname}`;
    const password = decodeURIComponent(u.password);
    u.password = '';
    return { url: u.toString(), env: password === '' ? process.env : { ...process.env, PGPASSWORD: password } };
}

/**
 * spawnSync, never execFileSync, which hands back stderr only when the command fails: psql writes every `ERROR:` to stderr and exits 0 under
 * ON_ERROR_STOP=0, so that a run read by its exit alone collects no error and calls a broken install clean. Both streams, every time.
 */
export function makePsql(): Psql {
    const bin = process.env.GENESYSBRAIN_PSQL ?? 'psql';
    // stdin is a pipe only when there is a script to hand over: Node writes `input` to a piped
    // stdin and drops it on an ignored one, where psql then reads nothing, runs nothing and exits 0.
    return (dbname, args, input) => {
        const target = psqlTarget(dbname);
        const r = spawnSync(bin, ['-X', '-q', target.url, ...args], {
            encoding: 'utf8', input, env: target.env, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'], maxBuffer: 256 << 20,
        });
        if (r.error) {
            const err = r.error as NodeJS.ErrnoException;
            if (err.code === 'ENOENT') throw new Error(`no psql on PATH (set GENESYSBRAIN_PSQL): ${err.message}`);
            // psql stopped reading its script at the first error, under ON_ERROR_STOP, and closed
            // stdin before the rest was written: its own message says why, so it is the answer.
            if (err.code !== 'EPIPE') throw err;
        }
        return { out: `${r.stdout ?? ''}${r.stderr ?? ''}`, code: r.status ?? 1 };
    };
}

// ------------------------------------------------- the cluster this gate is allowed to use

// A DEFAULT PORT IS NOT A CLUSTER THIS GATE CREATED: the cluster is asserted to hold nothing initdb did not put there before anything runs and
// before the first DROP -- a role is cluster-wide, a leftover one fails grants.sql's CREATE ROLE, and the gate's setup drops roles and a database
// that, on a cluster it did not create, are another's. Its teardown gives the cluster back as found, checked after: it drops the names the run's
// scripts make -- the scratch database, each role grants.sql or the oracle's controls create -- and names, leaves and reads red whatever else
// the cluster holds, which another client may make while the gate runs.

/**
 * Everything in this cluster initdb did not put there, one JSON value: roles by OID, initdb's below FirstNormalObjectId (16384), databases by
 * name, initdb's three alike in every version; JSON, since a name holds any character but NUL, which psql's rows do not escape, and one value,
 * so that a read that printed none failed, never found the cluster empty.
 */
export const CLUSTER_STATE_SQL = 'SELECT jsonb_build_object('
    + "'roles', (SELECT coalesce(jsonb_agg(rolname), '[]') FROM pg_roles WHERE oid >= 16384), "
    + "'databases', (SELECT coalesce(jsonb_agg(datname), '[]') FROM pg_database"
    + " WHERE datname NOT IN ('postgres', 'template0', 'template1')))";

export type ClusterState = { roles: string[]; databases: string[] };

const names = (value: unknown): value is string[] => Array.isArray(value) && value.every((v) => typeof v === 'string');

/**
 * The cluster's state among psql's lines, or undefined when no line holds it. psql's own
 * noise shares the stream, as parseCatalog meets it, and a NOTICE is no JSON object holding
 * both lists, so it cannot enter this as a role named after half a message.
 */
export function parseClusterState(out: string): ClusterState | undefined {
    for (const line of out.split('\n')) {
        let value: unknown;
        try {
            value = JSON.parse(line);
        } catch {
            continue;
        }
        if (typeof value !== 'object' || value === null) continue;
        const { roles, databases } = value as Record<string, unknown>;
        if (names(roles) && names(databases)) return { roles: [...roles].sort(), databases: [...databases].sort() };
    }
    return undefined;
}

/**
 * A name as a message prints it: as it is when plain, else quoted, every character outside printable ASCII its JSON escape -- JSON.stringify
 * leaves DEL, the C1 controls and the zero-width and bidirectional marks as they are, and a name holding a hidden one printed as another.
 */
const shown = (name: string): string => (/^[A-Za-z0-9_$-]+$/.test(name)
    ? name
    : JSON.stringify(name).replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`));

/** `role(s) a, b and database(s) c`, or nothing at all. */
function describe(state: ClusterState): string {
    return [
        state.roles.length ? `role(s) ${state.roles.map(shown).join(', ')}` : '',
        state.databases.length ? `database(s) ${state.databases.map(shown).join(', ')}` : '',
    ].filter(Boolean).join(' and ');
}

export function isVirgin(state: ClusterState): boolean {
    return state.roles.length === 0 && state.databases.length === 0;
}

/**
 * The refusal, when the cluster holds something initdb did not. Worded to name what was
 * found, because "not empty" without the contents is the kind of message that gets a
 * gate disabled rather than answered.
 */
export function notVirgin(state: ClusterState, where: string): string {
    return `${where} is not an empty cluster: it holds ${describe(state)}. `
        + '"Installed from empty" cannot be claimed about it, and this gate will not try: '
        + `it drops ${SCRATCH_DB} and the roles services/core/db/grants.sql creates, which on `
        + 'a cluster it did not create may be somebody else\'s data. '
        + 'A role is cluster-wide while a schema is per-database, and a leftover role is '
        + 'exactly when services/core/db/grants.sql stops being re-runnable, because CREATE '
        + 'ROLE has no IF NOT EXISTS. Run ./tools/db-up for a cluster of its own, or point '
        + 'DATABASE_URL at an empty one.';
}

/** Read the cluster, or say why it could not be read; `when` names the step. */
export function readClusterState(psql: Psql, when = 'before starting'): ClusterState | string {
    // The catalog's path first, as every SQL file of the gate sets it: jsonb_agg() is polymorphic, and an exact
    // homonym made in a schema the database's path names would stand for it here.
    const r = psql('postgres', ['-v', 'ON_ERROR_STOP=1', '-q', '-t', '-A', '-c', OWN_PATH, '-c', CLUSTER_STATE_SQL]);
    if (r.code !== 0) return `could not read the cluster ${when}: ${r.out.trim()}`;
    return parseClusterState(r.out) ?? `could not read the cluster ${when}: psql printed no state: ${r.out.trim()}`;
}

/** An identifier as SQL reads it, whatever it holds. */
const ident = (name: string): string => `"${name.replaceAll('"', '""')}"`;

/** What a run of this gate makes in the cluster, and so all it drops there. */
export type OwnNames = ClusterState;

/**
 * The roles a script creates, read off its CREATE ROLE statements at a line's start, a name quoted as SQL quotes it or bare, folded to lower case:
 * a statement this does not read -- CREATE USER, which no script here writes -- makes a role the reset and the teardown name and the read after
 * them reports, so that a miss fails closed.
 */
function createdRoles(sql: string): string[] {
    const names = [...sql.matchAll(/^[ \t]*CREATE\s+ROLE\s+("(?:[^"]|"")*"|[A-Za-z_][A-Za-z0-9_$]*)/gim)]
        .map(([, name = '']) => (name.startsWith('"') ? name.slice(1, -1).replaceAll('""', '"') : name.toLowerCase()));
    return [...new Set(names)];
}

/**
 * The roles the oracle's controls create, read off the controls' own statements. Each runs under a
 * savepoint of a transaction rolled back, so none outlives the controls; one that did would be this
 * run's all the same, and goes with the rest.
 */
const CONTROL_ROLES = createdRoles([...KITCHEN_MUTATIONS, ...REAL_MUTATIONS].flatMap((m) => m.statements).join('\n'));

/**
 * What a run makes: the scratch database, every role services/core/db/grants.sql creates -- read
 * from the file, which is how a second service's role arrives -- and the roles of the controls.
 */
function ownNames(repo: string): OwnNames {
    const grants = readFileSync(join(repo, 'services/core/db/grants.sql'), 'utf8');
    return { roles: [...new Set([...createdRoles(grants), ...CONTROL_ROLES])], databases: [SCRATCH_DB] };
}

/**
 * What `state` holds beside the run's own names, as one failure, or none: the cluster held none of it when the gate started, so another client
 * made it while the gate ran, or a script of the run made it in a form ownNames does not read -- red either way, and never the gate's to drop.
 */
function notTheRuns(state: ClusterState, own: OwnNames): string[] {
    const other = {
        roles: state.roles.filter((r) => !own.roles.includes(r)),
        databases: state.databases.filter((d) => !own.databases.includes(d)),
    };
    return isVirgin(other) ? [] : [`the cluster now holds ${describe(other)}, which this run did not make, so the gate leaves it where it is`];
}

/**
 * Drops the run's own names, each database then each role, whatever the cluster was read to hold, IF EXISTS, each in a psql call of its own so
 * that one failing keeps none of the others from running; returns each statement that failed, with what psql said.
 */
function dropOwn(psql: Psql, own: OwnNames): string[] {
    const statements = [
        ...own.databases.map((d) => `DROP DATABASE IF EXISTS ${ident(d)} WITH (FORCE)`),
        ...own.roles.map((r) => `DROP ROLE IF EXISTS ${ident(r)}`),
    ];
    const failed: string[] = [];
    for (const statement of statements) {
        const r = psql('postgres', ['-v', 'ON_ERROR_STOP=1', '-c', statement]);
        if (r.code !== 0) failed.push(`${statement}: ${r.out.trim()}`);
    }
    return failed;
}

/**
 * The cluster given back as it was found, so that the next run is from empty too: the run's own names dropped, anything else named and left;
 * a read that fails still drops the run's own names, and says it failed.
 */
export function teardown(psql: Psql, own: OwnNames): string[] {
    const found = readClusterState(psql, 'before giving it back');
    return [
        ...(typeof found === 'string' ? [found] : notTheRuns(found, own)),
        ...dropOwn(psql, own).map((f) => `could not give the cluster back as it was found: ${f}`),
    ];
}

// ------------------------------------------------- the service's role at work

/**
 * tools/db/service-role.ts, run on `url` in a process of its own: what it printed, and how it exited. With
 * `coverage`, a directory, the process writes its V8 block coverage there as it exits, as Node does for
 * NODE_V8_COVERAGE.
 */
export type ServiceRun = (url: string, coverage?: string) => { out: string; code: number };

/** The service's statements, run by this Node in a process of their own, the URL in the variable the script reads. */
export function makeServiceRun(): ServiceRun {
    const script = join(import.meta.dirname, 'service-role.ts');
    return (url, coverage) => {
        const env = { ...process.env, [SERVICE_URL_VARIABLE]: url, ...(coverage === undefined ? {} : { NODE_V8_COVERAGE: coverage }) };
        const r = spawnSync(process.execPath, [script], {
            encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'], timeout: 300_000, maxBuffer: 16 << 20,
        });
        if (r.error) throw r.error;
        return { out: `${r.stdout ?? ''}${r.stderr ?? ''}`, code: r.status ?? 1 };
    };
}

/** A run of the service's statements as the gate reads it: the steps, what is wrong with the run, and the coverage it wrote when measured. */
export type ServiceRunReading = { steps?: Step[]; failures: string[]; coverage?: ScriptCoverage[] };

/**
 * tools/db/service-role.ts run as SERVICE_ROLE on the pass's database: the steps it reported, and what is wrong with the run. Its password, the
 * run's own, reaches the server as its SCRAM verifier on stdin and the run in its environment, never an argument, cut from what this prints;
 * `measure` reads the run's V8 block coverage from a directory of its own, none read red by the census.
 */
export function runAsService(psql: Psql, run: ServiceRun, own: OwnNames, measure = false): ServiceRunReading {
    if (!own.roles.includes(SERVICE_ROLE)) {
        return { failures: [`services/core/db/grants.sql creates no role ${SERVICE_ROLE}, the role the service connects as, so its statements cannot run as it`] };
    }
    const password = randomBytes(24).toString('hex');
    const verifier = scramVerifier(password);
    const cut = (text: string) => text.replaceAll(password, '***').replaceAll(verifier, '***');
    const set = psql(SCRATCH_DB, ['-v', 'ON_ERROR_STOP=1', '-f', '-'], `ALTER ROLE ${ident(SERVICE_ROLE)} PASSWORD '${verifier}';\n`);
    if (set.code !== 0) return { failures: [`could not give ${SERVICE_ROLE} a password for its run: ${cut(set.out.trim())}`] };
    const failures: string[] = [];
    let ran: { out: string; code: number } | undefined;
    let coverage: ScriptCoverage[] | undefined;
    let dir: string | undefined;
    try {
        const url = new URL(maintenanceUrl());
        url.username = SERVICE_ROLE;
        url.password = password;
        url.pathname = `/${SCRATCH_DB}`;
        dir = measure ? mkdtempSync(join(tmpdir(), 'genesysbrain-service-coverage-')) : undefined;
        ran = run(url.toString(), dir);
        try {
            coverage = dir === undefined ? undefined : readCoverage(dir);
        } catch (error) {
            failures.push(`the coverage of tools/db/service-role.ts could not be read: ${cut(messageOf(error))}`);
        }
    } catch (error) {
        failures.push(`tools/db/service-role.ts could not be run: ${cut(messageOf(error))}`);
    } finally {
        if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
        const unset = psql(SCRATCH_DB, ['-v', 'ON_ERROR_STOP=1', '-c', `ALTER ROLE ${ident(SERVICE_ROLE)} PASSWORD NULL`]);
        if (unset.code !== 0) failures.push(`could not take ${SERVICE_ROLE}'s password away after its run: ${cut(unset.out.trim())}`);
    }
    if (ran === undefined) return { failures };
    const steps = readReport(ran.out);
    if (ran.code !== 0 || steps === undefined) {
        return { failures: [...failures, `tools/db/service-role.ts reported no steps (exit ${ran.code}): ${cut(ran.out.trim())}`] };
    }
    return { steps, failures: [...failures, ...reportFaults(steps)], ...(coverage === undefined ? {} : { coverage }) };
}

/** A step the run found red, as a failure says it. */
const redStep = (s: Step) => `${SERVICE_ROLE}, connected as itself: ${s.step}: ${[s.code, s.message].filter(Boolean).join(' ') || 'red'}`;

/** A place of the census the run did not reach, as a failure says it. */
const unrunPlace = (p: CensusReading['unrun'][number]) => `${SERVICE_ROLE}, connected as itself, never ran ${unrunName(p)}`;

/** The function a place of the census is written in, as a control declares it. */
const withinOf = (p: CensusReading['unrun'][number]) => ('site' in p ? p.site.within : p.within);

/**
 * How the census of a control's run differs from what the control declares: a place unrun it does not name, a function
 * it names whose places all ran. A run the census cannot read is that, and nothing else: no coverage is not a run in
 * which every place ran.
 */
export function unrunFaults(control: ServiceRoleControl, reading: CensusReading): string[] {
    const declared = control.unrun ?? [];
    if (reading.faults.length > 0) return reading.faults;
    return [
        ...reading.unrun.filter((p) => !declared.includes(withinOf(p))).map((p) => `${unrunPlace(p)}, where the control declares it run`),
        ...declared.filter((name) => !reading.unrun.some((p) => withinOf(p) === name))
            .map((name) => `the census found every place of ${name} run, where the control declares them unrun`),
    ];
}

/**
 * The controls of the service's run, once, in the last pass's database (tools/db/service-role-cases.ts): each applied by the installing role, the
 * service's statements run again, the steps held red as the control declares, the control undone -- a run every step passes is worth what would
 * turn it red, and a census finding every place run worth the one control whose run it must find short.
 */
export function serviceRoleControls(psql: Psql, run: ServiceRun, own: OwnNames, census?: Census): { failures: string[]; summary: string } {
    const failures: string[] = [];
    const statements = (list: string[]) => `${list.map((s) => `${s};`).join('\n')}\n`;
    for (const control of SERVICE_ROLE_CONTROLS) {
        const of = (f: string) => `the service's run, under its control "${control.id}": ${f}`;
        const applied = psql(SCRATCH_DB, ['-v', 'ON_ERROR_STOP=1', '-f', '-'], statements(control.apply(SCRATCH_DB)));
        if (applied.code !== 0) {
            failures.push(of(`could not be applied: ${applied.out.trim()}`));
            continue;
        }
        const measured = census !== undefined && control.unrun !== undefined;
        const r = runAsService(psql, run, own, measured);
        failures.push(...r.failures.map(of));
        if (r.steps) failures.push(...controlFaults(control, r.steps).map(of));
        if (measured && r.steps) failures.push(...unrunFaults(control, readRun(census, r.coverage)).map(of));
        const restore = control.restore(SCRATCH_DB);
        if (restore.length) {
            const undone = psql(SCRATCH_DB, ['-v', 'ON_ERROR_STOP=1', '-f', '-'], statements(restore));
            if (undone.code !== 0) failures.push(of(`could not be undone: ${undone.out.trim()}`));
        }
    }
    const declaring = SERVICE_ROLE_CONTROLS.filter((c) => c.unrun !== undefined);
    const one = declaring.length === 1;
    return {
        failures,
        summary: `the service's run under its ${SERVICE_ROLE_CONTROLS.length} controls was red as each declares`
            + (census === undefined || declaring.length === 0 ? ''
                : `, and the census of the run under ${one ? 'the control' : `each of the ${declaring.length} controls`} that declare${one ? 's' : ''} it `
                    + `named unrun only what ${one ? 'it declares' : 'each declares'}: ${declaring.flatMap((c) => c.unrun ?? []).join(', ')}`),
    };
}

/** What the census refuses before any run: a module it cannot read, and a census that would hold the run to nothing. */
function censusRefusals(census: Census): string[] {
    const statements = census.sites.filter((s) => s.kind === 'statement');
    return [
        ...census.refusals,
        ...(statements.length === 0 ? [`the census found no SQL site in ${REPOSITORIES}, so it holds the service's run to nothing`] : []),
    ];
}

/** The failure of a pass whose database could not be made: what ran after it would run in no database. */
const UNPREPARED = 'could not prepare an empty database';

export function installOnce(
    repo: string, psql: Psql, pass: number, oracle?: GateOracle, report: string[] = [], own: OwnNames = ownNames(repo), serviceRun?: ServiceRun,
    census: Census | undefined = serviceRun === undefined ? undefined : sqlCensus(repo),
): string[] {
    const failures: string[] = [];
    const at = (label: string) => `pass ${pass}: ${label}`;

    // 1. An empty database AND a cluster without the roles the run's scripts make. grants.sql
    //    has no IF NOT EXISTS on CREATE ROLE, which is correct for a virgin cluster and is why
    //    the roles have to go before the database is made rather than after. Only the run's own
    //    names go: anything else the cluster holds now, the run did not make, and it is named
    //    and left where it is.
    const found = readClusterState(psql, 'before a pass');
    if (typeof found !== 'string') failures.push(...notTheRuns(found, own).map(at));
    const unready = typeof found === 'string' ? [found] : dropOwn(psql, own);
    if (unready.length === 0) {
        const made = psql('postgres', ['-v', 'ON_ERROR_STOP=1', '-c', `CREATE DATABASE "${SCRATCH_DB}"`]);
        if (made.code !== 0) unready.push(made.out.trim());
    }
    if (unready.length) {
        failures.push(at(`${UNPREPARED}: ${unready.join('; ')}`));
        return failures;
    }

    // 2. The DDL, collecting every error. ON_ERROR_STOP=0 on purpose: the first error is
    //    rarely the interesting one, and a run that stops hides how far the damage went.
    const ddlPath = join(repo, 'services/core/db/ddl.sql');
    const ddl = psql(SCRATCH_DB, ['-v', 'ON_ERROR_STOP=0', '-f', ddlPath]);
    const errors = errorLines(ddl.out);
    const verdict = accountForErrors(errors);
    for (const e of verdict.unexpected) failures.push(at(`ddl.sql: ${e}`));
    for (const g of verdict.unmatched) {
        failures.push(at(`known-gap matched nothing any more — delete the entry: ${g.matches}`));
    }
    for (const m of verdict.miscounted) failures.push(at(m));

    // 3. The grants. No gap list here: every statement in this file must run.
    const grants = psql(SCRATCH_DB, ['-v', 'ON_ERROR_STOP=1', '-f', join(repo, 'services/core/db/grants.sql')]);
    if (grants.code !== 0) failures.push(at(`grants.sql: ${grants.out.trim()}`));

    // 3b. The oracle, before the suites below write into the database: its verdict is about the
    //     install as delivered, and does not depend on what they leave behind. And, once a run, what
    //     initdb made in the database it read, by catalog and by provider of collation: the share of
    //     its count a cluster decides, which differs between two servers' builds and locales, and
    //     which a run's log then names instead of leaving a difference to deduce.
    if (oracle) {
        const o = oracle.audit(psql, SCRATCH_DB);
        for (const f of o.failures) failures.push(at(f));
        report.push(`pass ${pass}: ${o.summary}`);
        if (pass === 1 && o.inventory) report.push(o.inventory);
    }

    // 4. The catalog assertions that need nothing but the catalog.
    const verify = psql(SCRATCH_DB, ['-v', 'ON_ERROR_STOP=1', '-f', join(repo, 'tools/db/verify.sql')]);
    if (verify.code !== 0) failures.push(at(`verify.sql: ${verify.out.trim()}`));

    // 4c. And the property that justifies project_admins, the one table of type A. Gate 14 checks that it DECLARES its type and
    //     carries its evidence; a property is a claim about behaviour, which the catalog cannot settle, so the file exhibits it, case by
    //     case, where a test that only created a row would pass by construction.
    const identity = psql(SCRATCH_DB, ['-v', 'ON_ERROR_STOP=1', '-f', join(repo, 'tools/db/identity.sql')]);
    if (identity.code !== 0) failures.push(at(`identity.sql: ${identity.out.trim()}`));

    //     tools/db/deletes.sql, which holds each ordinary table with a project's id to a chain of cascading keys, and deletes a project with
    //     a row in seven that reach it through another table's key alone; and, from every table a cascade starts from, refuses a key NO
    //     ACTION between two tables the cascade takes unless the COMMIT checks it: checked at its statement's end, it fails or passes the
    //     delete by the order of two triggers' names.
    const deletes = psql(SCRATCH_DB, ['-v', 'ON_ERROR_STOP=1', '-f', join(repo, 'tools/db/deletes.sql')]);
    if (deletes.code !== 0) failures.push(at(`deletes.sql: ${deletes.out.trim()}`));

    //     tools/db/stamps.sql: the three timestamps the server stamps, never NULL (the file's header says how it holds them).
    const stamps = psql(SCRATCH_DB, ['-v', 'ON_ERROR_STOP=1', '-f', join(repo, 'tools/db/stamps.sql')]);
    if (stamps.code !== 0) failures.push(at(`stamps.sql: ${stamps.out.trim()}`));

    // 4d. And the actor kinds, which nothing reads off a catalog: the file writes, into each table that holds who acted, a row for each
    //     kind it admits, with every parent row, and beside it a kind no list holds and each near miss, an id that names no one and a
    //     key's id malformed, each refused by its constraint's name.
    const principal = psql(SCRATCH_DB, ['-v', 'ON_ERROR_STOP=1', '-f', join(repo, 'tools/db/principal.sql')]);
    if (principal.code !== 0) failures.push(at(`principal.sql: ${principal.out.trim()}`));

    // 4e. And the kinds no row names, since no list of near misses is complete and a second statement of the requirement is: the file holds
    //     each actor constraint, each CHECK that reads an identity and each actor or identity column and DEFAULT, whole, to a canon written by
    //     hand under tools/db, refuses what the canon does not hold, and has Postgres prove each actor column closed from its own CHECKs.
    const actors = psql(SCRATCH_DB, ['-v', 'ON_ERROR_STOP=1', '-f', join(repo, 'tools/db/actors.sql')]);
    if (actors.code !== 0) failures.push(at(`actors.sql: ${actors.out.trim()}`));

    // 4f. And an API key's operations, a closed list: the file writes every list its length admits, each operation twice among them, and
    //     reads the constraint that refused it, and holds the constraint whole to a twin, since no finite set of lists sees every rewrite.
    const actions = psql(SCRATCH_DB, ['-v', 'ON_ERROR_STOP=1', '-f', join(repo, 'tools/db/actions.sql')]);
    if (actions.code !== 0) failures.push(at(`actions.sql: ${actions.out.trim()}`));

    // 4g. And every list, which the driver hands JavaScript as a list of lists where it has two dimensions or subscripts from another than 1:
    //     the file writes each shape into every array column of core and reads the constraint that refused it, holds a key's two sets, and
    //     refuses an array column it does not write.
    const lists = psql(SCRATCH_DB, ['-v', 'ON_ERROR_STOP=1', '-f', join(repo, 'tools/db/lists.sql')]);
    if (lists.code !== 0) failures.push(at(`lists.sql: ${lists.out.trim()}`));

    //     And the contract of a type. core.record_types holds a type's documents to one another through core.type_contract_ok, which
    //     a CHECK calls, and whose dangerous failure is silent: a CHECK passes on NULL, which a STRICT function answers wherever the key
    //     or the period is NULL by design. The file calls it on the rule's vectors, their rows made first in the same session, and holds
    //     its form and its pinned path.
    const contract = psql(SCRATCH_DB, ['-v', 'ON_ERROR_STOP=1', '-f', join(repo, 'tools/db/type-contract-vectors.sql'), '-f', join(repo, 'tools/db/type-contract.sql')]);
    if (contract.code !== 0) failures.push(at(`type-contract.sql: ${contract.out.trim()}`));

    //     And the attribution of a row's Tier 3 values. The stores of the ingest by document hold, beside
    //     every row that names a person, whose each of its values is, its form held by core.value_subjects_ok,
    //     which three CHECKs call and whose dangerous failure is silent as well: a NULL or an admission where it
    //     should refuse. The file calls it on each shape of an attribution, and holds its form and its pinned path.
    const attribution = psql(SCRATCH_DB, ['-v', 'ON_ERROR_STOP=1', '-f', join(repo, 'tools/db/value-subjects.sql')]);
    if (attribution.code !== 0) failures.push(at(`value-subjects.sql: ${attribution.out.trim()}`));

    //     And a row's tags. The stores hold every identity a row's texts name among its tags, by core.tags_hold, which three CHECKs call
    //     with the pattern of a tag, and whose dangerous failure is silent as the others' is: a NULL or an admission where it should
    //     refuse. The file calls it with the pattern its CHECKs pass, read off the catalog, on each kind of text, and holds its form and
    //     its pinned path.
    const tagsHold = psql(SCRATCH_DB, ['-v', 'ON_ERROR_STOP=1', '-f', join(repo, 'tools/db/tags-hold.sql')]);
    if (tagsHold.code !== 0) failures.push(at(`tags-hold.sql: ${tagsHold.out.trim()}`));

    //     And a record's unit key. Its participants are a set in one canonical form, held by core.ascending_set, which
    //     memories_unit_key_chk calls, and whose dangerous failure is silent as the others' is; and the key is bounded, a key
    //     past its bound refused, never cut, which would make two keys one. The file calls the function on
    //     each shape of a list, holds its form and its pinned path, and writes rows at the key's bounds.
    const unitKey = psql(SCRATCH_DB, ['-v', 'ON_ERROR_STOP=1', '-f', join(repo, 'tools/db/unit-key.sql')]);
    if (unitKey.code !== 0) failures.push(at(`unit-key.sql: ${unitKey.out.trim()}`));

    // 4h. The service's role at work: every step above runs as the installing role, which no privilege stops. tools/db/service-role.ts runs the
    //     service's own statements, through the product's client and repositories, connected as that role -- every one: its V8 block coverage,
    //     read against the census of the repositories, names each site and form it did not reach, where a privilege only it needs would go unseen.
    if (serviceRun) {
        const service = runAsService(psql, serviceRun, own, census !== undefined);
        failures.push(...service.failures.map(at), ...(service.steps ?? []).filter((s) => !s.ok).map(redStep).map(at));
        const reading = census !== undefined && service.steps !== undefined ? readRun(census, service.coverage) : undefined;
        if (reading) failures.push(...reading.faults.map(at), ...reading.unrun.map(unrunPlace).map(at));
        if (service.steps && service.failures.length === 0 && service.steps.every((s) => s.ok)
            && (reading === undefined || (reading.faults.length === 0 && reading.unrun.length === 0))) {
            report.push(`pass ${pass}: ${SERVICE_ROLE}, connected as itself, ran the service's statements, ${service.steps.length} steps green`
                + (census === undefined ? '' : `, and ${censusSummary(census)}, each one run`));
        }
    }

    // 5. Declared against created, both directions.
    const declared = parseDdl(readFileSync(ddlPath, 'utf8'));
    const cat = psql(SCRATCH_DB, ['-v', 'ON_ERROR_STOP=1', '-t', '-A', '-F', '\t', '-f', join(repo, 'tools/db/catalog.sql')]);
    if (cat.code !== 0) {
        failures.push(at(`catalog.sql: ${cat.out.trim()}`));
    } else {
        for (const f of compare(declared, parseCatalog(cat.out))) failures.push(at(f));
    }

    // 6. And the third opinion, which is the only one not derived from the DDL.
    const fromIndex = tablesFromIndex(repo);
    if (fromIndex.length === 0) {
        failures.push(at('the index declares no table, so nothing cross-checks the DDL'));
    } else {
        const inDdl = new Set(declared.tables);
        const missing = fromIndex.filter((t) => !inDdl.has(t));
        const extra = declared.tables.filter((t) => !fromIndex.includes(t));
        if (missing.length) failures.push(at(`the index declares ${missing.length} table(s) the DDL does not create: ${missing.join(', ')}`));
        if (extra.length) failures.push(at(`the DDL creates ${extra.length} table(s) the index does not declare: ${extra.join(', ')}`));
    }

    return failures;
}

export function check(
    repo: string, psql: Psql = makePsql(), passes = 2, oracle?: GateOracle, report: string[] = [], serviceRun?: ServiceRun, census?: Census,
): string[] {
    const where = maintenanceUrl().replace(/:[^:@/]*@/, ':***@');
    // Nothing is dropped or installed before the precondition holds, so a throw on the way
    // to it, no psql at all among them, is reported here with its own cause.
    let before: ClusterState | string;
    let own: OwnNames;
    try {
        // What the run's scripts make, read before anything runs: it is all the run may drop. And the
        // census the service's run is held to, read off the repositories as they are now.
        own = ownNames(repo);
        census ??= serviceRun === undefined ? undefined : sqlCensus(repo);
        const reach = psql('postgres', ['-t', '-A', '-c', 'SELECT 1']);
        if (reach.code !== 0) {
            return [`no Postgres at ${where} — run ./tools/db-up first.\n  ${reach.out.trim()}`];
        }

        // The precondition, before the first DROP rather than after it. Everything below
        // claims "from empty", and this is the only step that gives that claim a referent.
        before = readClusterState(psql);
    } catch (error) {
        return [`gate 13 could not start, so nothing was installed: ${messageOf(error)}`];
    }
    if (typeof before === 'string') return [before];
    if (!isVirgin(before)) return [notVirgin(before, where)];

    const failures: string[] = census === undefined ? [] : censusRefusals(census);
    try {
        // Twice, and the two outcomes have to be the same. A schema that installs once has
        // not shown that it installs; it has shown that the database it met happened to
        // suit it.
        const runs: string[][] = [];
        for (let pass = 1; pass <= passes; pass++) runs.push(installOnce(repo, psql, pass, oracle, report, own, serviceRun, census));

        const shape = runs.map((r) => r.map((f) => f.replace(/^pass \d+: /, '')).sort().join('\n'));
        failures.push(...runs.flat());
        if (new Set(shape).size > 1) {
            failures.push('the run is not repeatable: the passes did not fail in the same way, '
                + 'which means something survived between them');
        }

        // The oracle's controls, once, in the database the last pass left -- and not when it could
        // not make one, where every control failed on a database that is not there, twenty lines
        // over the one cause, which the pass has already given.
        const unprepared = runs.at(-1)?.some((f) => f.startsWith(`pass ${passes}: ${UNPREPARED}`)) ?? false;
        if (oracle && passes >= 1) {
            if (unprepared) {
                failures.push(`the oracle's controls did not run: pass ${passes} could not prepare the database they run in`);
            } else {
                const c = oracle.controls(psql, SCRATCH_DB);
                failures.push(...c.failures);
                report.push(c.summary);
            }
        }

        // And the service's run under its controls, once, after the oracle's: the last control takes the
        // search path from the database, and nothing but the teardown comes after it.
        if (serviceRun && passes >= 1) {
            if (unprepared) {
                failures.push(`the service's run did not meet its controls: pass ${passes} could not prepare the database they run in`);
            } else {
                const c = serviceRoleControls(psql, serviceRun, own, census);
                failures.push(...c.failures);
                if (c.failures.length === 0) report.push(c.summary);
            }
        }
    } catch (error) {
        failures.push(`gate 13 stopped: ${messageOf(error)}`);
    } finally {
        // And give it back as it was found, so that the NEXT run is from empty too, whatever happened above -- checked, not assumed; each step
        // guarded, so that a throw here never replaces every failure above with one that blames the schema, nor skips the read.
        failures.push(...guarded('could not give the cluster back as it was found', () => teardown(psql, own)));
        failures.push(...guarded('could not read the cluster after finishing', () => {
            const after = readClusterState(psql, 'after finishing');
            if (typeof after === 'string') return [after];
            return isVirgin(after) ? [] : [`the cluster was left holding ${describe(after)}: this gate has to give `
                + 'it back the way it found it, or the next run is not from empty either'];
        }));
    }
    return failures;
}

/** An error's message, whatever was thrown. */
function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/** What `step` reports, or what it threw as a failure of its own, prefixed by `what`. */
function guarded(what: string, step: () => string[]): string[] {
    try {
        return step();
    } catch (error) {
        return [`${what}: ${messageOf(error)}`];
    }
}

// Run as a script, not when imported (tools/script.ts says why the paths are compared real).
if (invokedAsScript(import.meta.filename)) {
    const repo = process.env.SCHEMA_REPO ?? process.cwd();
    const report: string[] = [];
    // Reading the schema and running the gate are caught apart, each with its own message:
    // one catch for both blamed a missing psql on the schema's entry point.
    let oracle: GateOracle | undefined;
    let failures: string[] = [];
    try {
        const source = await import(pathToFileURL(join(repo, 'services/core/src/schema/index.ts')).href) as Record<string, unknown>;
        oracle = gateOracle(repo, source);
    } catch (error) {
        failures = [`the oracle could not read the schema's entry point, so nothing was installed: ${messageOf(error)}`];
    }
    if (oracle) {
        try {
            failures = check(repo, makePsql(), 2, oracle, report, makeServiceRun());
        } catch (error) {
            failures = [`gate 13 stopped: ${messageOf(error)}`];
        }
    }
    if (failures.length) {
        process.stderr.write(`${failures.join('\n')}\n\ncheck-schema: ${failures.length} failure(s)\n`);
        process.exit(1);
    }
    const declared = parseDdl(readFileSync(join(repo, 'services/core/db/ddl.sql'), 'utf8'));
    const gaps = KNOWN_GAPS.reduce((n, g) => n + g.errors, 0);
    process.stdout.write('check-schema: clean. Cluster verified empty first, then installed '
        + 'twice from empty and given back empty on '
        + `${maintenanceUrl().replace(/:[^:@/]*@/, ':***@').replace(/\/postgres$/, '')} `
        + `(scratch database ${SCRATCH_DB}): `
        + `${declared.tables.length} tables, ${declared.checks.length} checks, `
        + `${declared.pks.length} primary keys, ${declared.uniques.length} unique keys, `
        + `${declared.fks.length} foreign keys, ${declared.indexes.length} indexes; `
        + `${gaps} declared error(s) in ${KNOWN_GAPS.length} known gap(s). The oracle found the install as the schema declares it, `
        + `in each pass, the service's role ran every statement of the repositories as itself, and the controls of both were red and green as declared:`
        + `\n  ${report.join('\n  ')}\n`);
}
