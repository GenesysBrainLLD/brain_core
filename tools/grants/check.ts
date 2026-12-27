// GATE 7 — one schema per service, two roles per service (its owner and the role it runs as), no cross-schema GRANT.
// This is the half of the service boundary that a developer cannot route around: a lint is worked around with an import;
// a missing GRANT is not. What this check adds on top of the SQL itself: it cross-checks the SQL against the INDEX, so the
// two halves of the boundary cannot disagree in silence. The index says which service declares tables; grants.sql says
// which service has a role. A service with tables and no role cannot deploy; a service with a role and no tables has a
// credential it does not need, which is the shape a privilege escalation starts from. One schema besides a service's own
// is granted on: the one pgvector and pg_textsearch live in, whose types, functions and operators a service's queries name.
// USAGE there, and nothing else, for every service's role: it holds no service's data, so it is no grant across the services'
// schemas, and what a role made there would answer a name meant for one of the two
// (services/core/db/ddl.sql says why they have a schema of their own).

import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { invokedAsScript } from '../script.ts';

/** A statement of grants.sql, as this gate reads it. */
export type Statement =
    | { kind: 'role'; role: string; attributes: string[] }
    | { kind: 'owner'; schema: string; role: string }
    | { kind: 'schema'; schema: string; role: string; privileges: string[] }
    | { kind: 'tables'; schema: string; role: string; privileges: string[] }
    | { kind: 'defaults'; schema: string; role: string; privileges: string[]; for?: string }
    | { kind: 'sequence-owner'; schema: string; sequence: string; role: string }
    | { kind: 'sequence'; schema: string; sequence: string; role: string; privileges: string[] }
    | { kind: 'public-closed' }
    | { kind: 'unread'; text: string };

export type Grants = {
    /** Roles the file creates, in order of appearance. */
    roles: string[];
    /** (schema, role) pairs the file grants on, in any of the forms it reads: ownership, a schema's privileges, its tables', its defaults. */
    grants: Array<{ schema: string; role: string }>;
    /** Every statement, in order. */
    statements: Statement[];
};

/** The schema pgvector and pg_textsearch live in, which a service's role is granted USAGE on and nothing else. */
export const EXTENSIONS = 'extensions';

const privilegesOf = (list: string) => list.split(',').map((p) => p.trim().toUpperCase().replace(/\s+/g, ' '));

/** One statement, comments already stripped and whitespace folded. */
function statementOf(text: string): Statement {
    let m: RegExpExecArray | null;
    if ((m = /^CREATE ROLE "([^"]+)"((?: [A-Z]+)*)$/i.exec(text))) return { kind: 'role', role: m[1], attributes: m[2].trim().split(' ').filter(Boolean).map((a) => a.toUpperCase()) };
    if ((m = /^ALTER SCHEMA "([^"]+)" OWNER TO "([^"]+)"$/i.exec(text))) return { kind: 'owner', schema: m[1], role: m[2] };
    if ((m = /^GRANT ([A-Z, ]+?) ON SCHEMA "([^"]+)" TO "([^"]+)"$/i.exec(text))) return { kind: 'schema', schema: m[2], role: m[3], privileges: privilegesOf(m[1]) };
    if ((m = /^GRANT ([A-Z, ]+?) ON ALL TABLES IN SCHEMA "([^"]+)" TO "([^"]+)"$/i.exec(text))) return { kind: 'tables', schema: m[2], role: m[3], privileges: privilegesOf(m[1]) };
    if ((m = /^ALTER DEFAULT PRIVILEGES (?:FOR ROLE "([^"]+)" )?IN SCHEMA "([^"]+)" GRANT ([A-Z, ]+?) ON TABLES TO "([^"]+)"$/i.exec(text))) {
        return { kind: 'defaults', schema: m[2], role: m[4], privileges: privilegesOf(m[3]), ...(m[1] ? { for: m[1] } : {}) };
    }
    if ((m = /^ALTER SEQUENCE "([^"]+)"\."([^"]+)" OWNER TO "([^"]+)"$/i.exec(text))) return { kind: 'sequence-owner', schema: m[1], sequence: m[2], role: m[3] };
    if ((m = /^GRANT ([A-Z, ]+?) ON SEQUENCE "([^"]+)"\."([^"]+)" TO "([^"]+)"$/i.exec(text))) return { kind: 'sequence', schema: m[2], sequence: m[3], role: m[4], privileges: privilegesOf(m[1]) };
    if (/^REVOKE ALL ON SCHEMA public FROM PUBLIC$/i.test(text)) return { kind: 'public-closed' };
    return { kind: 'unread', text };
}

/**
 * A deliberately small parser: every statement of the file is one of the forms the emitter writes, read with what it names,
 * or it is `unread`, which the gate refuses, so a grant in a form nobody taught it is red rather than skipped. `--` comments
 * are stripped first so a commented-out GRANT cannot be mistaken for a real one, nor a real one hidden behind a comment.
 */
export function parseGrants(sql: string): Grants {
    const body = sql.replace(/--[^\n]*/g, '');
    const statements = body.split(';').map((s) => s.trim().replace(/\s+/g, ' ')).filter(Boolean).map(statementOf);
    const roles = statements.flatMap((s) => (s.kind === 'role' ? [s.role] : []));
    const grants: Array<{ schema: string; role: string }> = [];
    const seen = new Set<string>();
    for (const s of statements) {
        if (s.kind !== 'owner' && s.kind !== 'schema' && s.kind !== 'tables' && s.kind !== 'defaults' && s.kind !== 'sequence-owner' && s.kind !== 'sequence') continue;
        const k = `${s.schema}\u0000${s.role}`;
        if (!seen.has(k)) grants.push({ schema: s.schema, role: s.role });
        seen.add(k);
    }
    return { roles, grants, statements };
}

function jsonl<T>(file: string): T[] {
    if (!existsSync(file)) return [];
    return readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as T);
}

/** Services that declare at least one table, read off the index. */
export function schemaOwnersFromIndex(repo: string): string[] {
    const index = process.env.CODEMAP_INDEX ?? join(repo, 'index');
    const service = new Map(
        jsonl<{ path: string; service: string }>(join(index, 'module.jsonl'))
            .map((m) => [m.path, m.service]));
    const owners = new Set<string>();
    for (const row of jsonl<{ module: string; mode: string }>(join(index, 'table_access.jsonl'))) {
        if (row.mode !== 'define') continue;
        const svc = service.get(row.module);
        if (svc) owners.add(svc);
    }
    return [...owners].sort();
}

export function servicesOnDisk(repo: string): string[] {
    const dir = join(repo, 'services');
    if (!existsSync(dir)) return [];
    return readdirSync(dir, { withFileTypes: true })
        .filter((e) => e.isDirectory()).map((e) => e.name).sort();
}

export function check(repo: string): string[] {
    const failures: string[] = [];
    const owners = schemaOwnersFromIndex(repo);
    const services = servicesOnDisk(repo);

    if (services.length === 0) failures.push('no services on disk: nothing to check');
    if (owners.length === 0) failures.push('the index reports no schema owner: no table is declared anywhere');

    const rolesSeen = new Map<string, string>();

    for (const svc of services) {
        const file = join(repo, 'services', svc, 'db', 'grants.sql');
        const owns = owners.includes(svc);

        if (!owns) {
            // The boundary IS the absence. A service that owns no table must have no
            // grants file at all, because an empty one invites a first line.
            if (existsSync(file)) {
                failures.push(`services/${svc}: owns no table but has db/grants.sql — `
                    + 'the boundary of a schema-less service is the absence of a role, not an empty file');
            }
            continue;
        }

        if (!existsSync(file)) {
            failures.push(`services/${svc}: declares tables but has no db/grants.sql — it cannot deploy`);
            continue;
        }

        const { roles, grants, statements } = parseGrants(readFileSync(file, 'utf8'));
        const expected = `svc_${svc}`;

        for (const s of statements) {
            if (s.kind === 'unread') failures.push(`services/${svc}/db/grants.sql: a statement this gate does not read, and so cannot judge: ${s.text}`);
        }

        // The extensions' schema: USAGE for the service's role, and nothing else there. It holds the types,
        // functions and operators of pgvector and pg_textsearch and no service's data, so USAGE on it is no
        // grant across the services' schemas; without it the role cannot name one of them in a query.
        const onExtensions = statements.filter((s): s is Exclude<Statement, { kind: 'role' | 'public-closed' | 'unread' | 'sequence-owner' | 'sequence' }> => 'schema' in s
            && s.schema === EXTENSIONS && s.kind !== 'sequence-owner' && s.kind !== 'sequence');
        for (const s of onExtensions) {
            if (s.kind === 'schema' && s.privileges.join(', ') === 'USAGE') continue;
            const what = s.kind === 'owner' ? `is given to "${s.role}" to own`
                : s.kind === 'schema' ? `grants ${s.privileges.join(', ')} to "${s.role}"`
                    : `grants ${s.privileges.join(', ')} on its tables${s.kind === 'defaults' ? ', by default,' : ''} to "${s.role}"`;
            failures.push(`services/${svc}/db/grants.sql: schema "${EXTENSIONS}" ${what}, where the one grant there is USAGE: `
                + 'it holds pgvector\'s and pg_textsearch\'s types, functions and operators, which a service\'s queries name');
        }
        if (!onExtensions.some((s) => s.kind === 'schema' && s.role === expected && s.privileges.join(', ') === 'USAGE')) {
            failures.push(`services/${svc}/db/grants.sql: does not GRANT USAGE ON SCHEMA "${EXTENSIONS}" TO "${expected}", so the service cannot name pgvector's or pg_textsearch's types, functions or operators`);
        }

        // Two roles: the schema's owner, which nothing logs in as, and the role the service runs as,
        // which owns nothing. The owner of a schema may drop or create anything in it, so a service
        // that ran as its schema's owner could drop the tables it uses.
        const owner = `svc_${svc}_owner`;
        const declared = new Map(statements.flatMap((s) => (s.kind === 'role' ? [[s.role, s.attributes] as const] : [])));
        for (const [role, login] of [[owner, false], [expected, true]] as const) {
            const attributes = declared.get(role);
            if (attributes === undefined) {
                failures.push(`services/${svc}/db/grants.sql: does not CREATE ROLE "${role}" (creates: ${roles.join(', ') || 'nothing'})`);
            } else if (attributes.includes(login ? 'LOGIN' : 'NOLOGIN') === false || attributes.includes(login ? 'NOLOGIN' : 'LOGIN')) {
                failures.push(`services/${svc}/db/grants.sql: creates role "${role}" without ${login ? 'LOGIN: the service logs in as it' : 'NOLOGIN: nothing logs in as the owner of a schema'}`);
            } else if ([...attributes].sort().join(' ') !== ['NOINHERIT', login ? 'LOGIN' : 'NOLOGIN'].sort().join(' ')) {
                // SUPERUSER, CREATEROLE, CREATEDB, BYPASSRLS, REPLICATION, INHERIT: each a privilege of
                // the role itself, which no GRANT of this file shows and every check of its grants passes.
                failures.push(`services/${svc}/db/grants.sql: creates role "${role}" ${attributes.join(' ')}, where it is created `
                    + `NOINHERIT ${login ? 'LOGIN' : 'NOLOGIN'} and nothing else: a role's attributes are privileges no GRANT shows`);
            }
        }
        for (const role of roles) {
            if (role !== expected && role !== owner) {
                failures.push(`services/${svc}/db/grants.sql: creates role "${role}", `
                    + `which is not one of this service own roles, "${owner}" and "${expected}"`);
            }
            const prior = rolesSeen.get(role);
            if (prior && prior !== svc) {
                failures.push(`role "${role}" is created by both services/${prior} and services/${svc}`);
            }
            rolesSeen.set(role, svc);
        }
        const owned = statements.filter((s): s is Extract<Statement, { kind: 'owner' }> => s.kind === 'owner');
        if (!owned.some((s) => s.schema === svc && s.role === owner)) {
            failures.push(`services/${svc}/db/grants.sql: does not make "${owner}" the owner of schema "${svc}"`);
        }
        for (const s of owned) {
            if (s.role === expected) {
                failures.push(`services/${svc}/db/grants.sql: makes "${expected}", the role the service runs as, the owner of schema "${s.schema}": `
                    + 'the owner of a schema may drop or create anything in it');
            } else if (s.role !== owner) {
                failures.push(`services/${svc}/db/grants.sql: makes "${s.role}" the owner of schema "${s.schema}" — a service's schema is its owner role's`);
            }
        }
        for (const s of statements) {
            if (s.kind !== 'schema' && s.kind !== 'tables' && s.kind !== 'defaults') continue;
            if (s.role !== expected) {
                failures.push(`services/${svc}/db/grants.sql: grants on schema "${s.schema}" to `
                    + `"${s.role}" — a service grants only to the role it runs as`);
            }
            if (s.kind === 'defaults' && s.for !== undefined && s.for !== owner) {
                failures.push(`services/${svc}/db/grants.sql: sets the default privileges of "${s.for}", which is neither the installing role nor "${owner}"`);
            }
        }
        // A sequence of the service's schema is its owner role's, and the role it runs as takes its values alone, USAGE: nextval,
        // never setval, which UPDATE and its owner may, so that the order of its values is the order of the calls.
        for (const s of statements) {
            if (s.kind === 'sequence-owner' && (s.schema !== svc || s.role !== owner)) {
                failures.push(`services/${svc}/db/grants.sql: makes "${s.role}" the owner of the sequence "${s.schema}"."${s.sequence}", where a sequence of schema "${svc}" is "${owner}"'s`);
            }
            if (s.kind === 'sequence' && (s.schema !== svc || s.role !== expected || s.privileges.join(', ') !== 'USAGE')) {
                failures.push(`services/${svc}/db/grants.sql: grants ${s.privileges.join(', ')} on the sequence "${s.schema}"."${s.sequence}" to "${s.role}", `
                    + `where the one grant on a sequence of schema "${svc}" is USAGE to "${expected}"`);
            }
        }
        for (const g of grants) {
            if (g.schema !== svc && g.schema !== EXTENSIONS) {
                failures.push(`services/${svc}/db/grants.sql: grants on schema "${g.schema}", which is `
                    + 'not this service own schema — a cross-schema grant means the two are one deployable');
            }
        }
    }

    // A role for a service that does not exist, or an extra role nobody owns.
    for (const [role, svc] of rolesSeen) {
        if (!owners.includes(svc)) failures.push(`role "${role}" belongs to services/${svc}, which owns no table`);
    }

    return failures.sort();
}

// Run as a script, not when imported, compared as real paths (../script.ts).
if (invokedAsScript(import.meta.filename)) {
    const repo = process.env.GRANTS_REPO ?? process.cwd();
    const failures = check(repo);
    if (failures.length) {
        process.stderr.write(`${failures.join('\n')}\n\ncheck-grants: ${failures.length} failure(s)\n`);
        process.exit(1);
    }
    const owners = schemaOwnersFromIndex(repo);
    const services = servicesOnDisk(repo);
    process.stdout.write(
        `check-grants: clean. ${services.length} service(s): `
        + `${services.map((s) => (owners.includes(s) ? `${s} owns schema "${s}" through svc_${s}_owner and runs as svc_${s}` : `${s} owns nothing`)).join('; ')}.\n`);
}
