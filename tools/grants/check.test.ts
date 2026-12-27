// The grant gate's own rules. Each test is one way the database half of the service
// boundary can be weakened without any import changing.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseGrants, schemaOwnersFromIndex, servicesOnDisk, check } from './check.ts';

const REPO = join(import.meta.dirname, '../..');

test('a commented-out GRANT is not read as a real one', () => {
    const { roles, grants } = parseGrants(`
        -- GRANT USAGE ON SCHEMA "core" TO "svc_masker";
        CREATE ROLE "svc_core" NOINHERIT LOGIN;
    `);
    assert.deepEqual(roles, ['svc_core']);
    assert.deepEqual(grants, []);
});

test('schema ownership and the default-privileges form are both read', () => {
    const { grants } = parseGrants(`
        ALTER SCHEMA "core" OWNER TO "svc_core";
        GRANT USAGE ON SCHEMA "core" TO "svc_core";
        ALTER DEFAULT PRIVILEGES IN SCHEMA "core" GRANT SELECT ON TABLES TO "svc_core";
    `);
    assert.deepEqual(grants, [{ schema: 'core', role: 'svc_core' }]);
});

test('a cross-schema grant is visible to the parser', () => {
    // The statement this gate exists to make impossible to add quietly.
    const { grants } = parseGrants('GRANT USAGE ON SCHEMA "core" TO "svc_masker";');
    assert.deepEqual(grants, [{ schema: 'core', role: 'svc_masker' }]);
});

test('the index names exactly one schema owner, and it is core', () => {
    assert.deepEqual(schemaOwnersFromIndex(REPO), ['core']);
});

test('both day-one services are on disk', () => {
    assert.deepEqual(servicesOnDisk(REPO), ['core', 'masker']);
});

test('the schema-less service has no grants file at all', () => {
    // Not an empty one: an empty file is an invitation to add the first line.
    assert.throws(() => readFileSync(join(REPO, 'services/masker/db/grants.sql'), 'utf8'), /ENOENT/);
});

test('this repository passes its own grant check', () => {
    assert.deepEqual(check(REPO), []);
});

// ------------------------------------------------- the extensions' schema, and the forms the gate reads

/** The grants of a service that owns `core`, as the emitter writes them, with `extra` after them. */
const CORE = [
    'CREATE ROLE "svc_core_owner" NOINHERIT NOLOGIN;',
    'CREATE ROLE "svc_core" NOINHERIT LOGIN;',
    'ALTER SCHEMA "core" OWNER TO "svc_core_owner";',
    'GRANT USAGE ON SCHEMA "core" TO "svc_core";',
    'GRANT SELECT, INSERT, UPDATE, DELETE, MAINTAIN ON ALL TABLES IN SCHEMA "core" TO "svc_core";',
    'ALTER DEFAULT PRIVILEGES IN SCHEMA "core" GRANT SELECT, INSERT, UPDATE, DELETE, MAINTAIN ON TABLES TO "svc_core";',
    'ALTER DEFAULT PRIVILEGES FOR ROLE "svc_core_owner" IN SCHEMA "core" GRANT SELECT, INSERT, UPDATE, DELETE, MAINTAIN ON TABLES TO "svc_core";',
];
const USAGE_ON_EXTENSIONS = 'GRANT USAGE ON SCHEMA "extensions" TO "svc_core";';

/** check() on a repository whose one schema owner is core, with these grants, and the repository removed after. */
function checked(grants: string[]): string[] {
    const dir = mkdtempSync(join(tmpdir(), 'check-grants-'));
    const saved = process.env.CODEMAP_INDEX;
    delete process.env.CODEMAP_INDEX;
    try {
        mkdirSync(join(dir, 'services/core/db'), { recursive: true });
        mkdirSync(join(dir, 'services/masker'), { recursive: true });
        writeFileSync(join(dir, 'services/core/db/grants.sql'), `${grants.join('\n')}\nREVOKE ALL ON SCHEMA public FROM PUBLIC;\n`);
        mkdirSync(join(dir, 'index'));
        writeFileSync(join(dir, 'index/module.jsonl'), `${JSON.stringify({ path: 'services/core/src/schema/t.ts', service: 'core' })}\n`);
        writeFileSync(join(dir, 'index/table_access.jsonl'), `${JSON.stringify({ module: 'services/core/src/schema/t.ts', table: 't', mode: 'define' })}\n`);
        return check(dir);
    } finally {
        if (saved !== undefined) process.env.CODEMAP_INDEX = saved;
        rmSync(dir, { recursive: true, force: true });
    }
}

test("USAGE on the schema the extensions live in is the one grant outside the service's own schema, and the service's role must hold it", () => {
    assert.deepEqual(checked([...CORE, USAGE_ON_EXTENSIONS]), [], 'the grants the emitter writes are clean');
    assert.deepEqual(checked(CORE), [
        'services/core/db/grants.sql: does not GRANT USAGE ON SCHEMA "extensions" TO "svc_core", so the service cannot name pgvector\'s or pg_textsearch\'s types, functions or operators',
    ]);
});

test("anything else on the schema the extensions live in is refused, each form by what it grants", () => {
    const refused = (statement: string, what: string) => assert.deepEqual(checked([...CORE, USAGE_ON_EXTENSIONS, statement]), [
        `services/core/db/grants.sql: schema "extensions" ${what}, where the one grant there is USAGE: it holds pgvector's and pg_textsearch's types, functions and operators, which a service's queries name`,
    ], statement);
    refused('GRANT CREATE ON SCHEMA "extensions" TO "svc_core";', 'grants CREATE to "svc_core"');
    refused('GRANT USAGE, CREATE ON SCHEMA "extensions" TO "svc_core";', 'grants USAGE, CREATE to "svc_core"');
    refused('GRANT ALL ON SCHEMA "extensions" TO "svc_core";', 'grants ALL to "svc_core"');
    refused('GRANT SELECT ON ALL TABLES IN SCHEMA "extensions" TO "svc_core";', 'grants SELECT on its tables to "svc_core"');
    refused('ALTER DEFAULT PRIVILEGES IN SCHEMA "extensions" GRANT SELECT ON TABLES TO "svc_core";', 'grants SELECT on its tables, by default, to "svc_core"');
    assert.deepEqual(checked([...CORE, USAGE_ON_EXTENSIONS, 'ALTER SCHEMA "extensions" OWNER TO "svc_core";']), [
        'services/core/db/grants.sql: makes "svc_core", the role the service runs as, the owner of schema "extensions": the owner of a schema may drop or create anything in it',
        'services/core/db/grants.sql: schema "extensions" is given to "svc_core" to own, where the one grant there is USAGE: it holds pgvector\'s and pg_textsearch\'s types, functions and operators, which a service\'s queries name',
    ]);
});

test('a statement in a form the gate does not read is refused, never skipped, and a grant across schemas is still refused', () => {
    for (const statement of [
        'GRANT USAGE ON SCHEMA "core" TO "svc_core" WITH GRANT OPTION',
        'GRANT SELECT ON core.memories TO "svc_core"',
        'GRANT "svc_core" TO "somebody"',
        'ALTER ROLE "svc_core" SUPERUSER',
    ]) {
        assert.deepEqual(checked([...CORE, USAGE_ON_EXTENSIONS, `${statement};`]),
            [`services/core/db/grants.sql: a statement this gate does not read, and so cannot judge: ${statement}`], statement);
    }
    assert.deepEqual(checked([...CORE, USAGE_ON_EXTENSIONS, 'GRANT USAGE ON SCHEMA "masker" TO "svc_core";']), [
        'services/core/db/grants.sql: grants on schema "masker", which is not this service own schema — a cross-schema grant means the two are one deployable',
    ]);
});

test("@lesson a sequence of the service's schema is its owner role's, and the service's role takes its values alone: USAGE, never UPDATE, which sets them, nor its ownership", () => {
    const OWNED = 'ALTER SEQUENCE "core"."receipt_tickets" OWNER TO "svc_core_owner";';
    const TAKEN = 'GRANT USAGE ON SEQUENCE "core"."receipt_tickets" TO "svc_core";';
    assert.deepEqual(checked([...CORE, USAGE_ON_EXTENSIONS, OWNED, TAKEN]), [], 'the form the emitter writes');
    for (const [statement, failure] of [
        ['GRANT USAGE, UPDATE ON SEQUENCE "core"."receipt_tickets" TO "svc_core";', 'grants USAGE, UPDATE on the sequence "core"."receipt_tickets" to "svc_core"'],
        ['GRANT ALL ON SEQUENCE "core"."receipt_tickets" TO "svc_core";', 'grants ALL on the sequence "core"."receipt_tickets" to "svc_core"'],
        ['GRANT USAGE ON SEQUENCE "core"."receipt_tickets" TO "svc_core_owner";', 'grants USAGE on the sequence "core"."receipt_tickets" to "svc_core_owner"'],
    ] as const) {
        assert.deepEqual(checked([...CORE, USAGE_ON_EXTENSIONS, OWNED, statement]), [
            `services/core/db/grants.sql: ${failure}, where the one grant on a sequence of schema "core" is USAGE to "svc_core"`,
        ], statement);
    }
    assert.deepEqual(checked([...CORE, USAGE_ON_EXTENSIONS, 'ALTER SEQUENCE "core"."receipt_tickets" OWNER TO "svc_core";', TAKEN]), [
        'services/core/db/grants.sql: makes "svc_core" the owner of the sequence "core"."receipt_tickets", where a sequence of schema "core" is "svc_core_owner"\'s',
    ]);
});

// ------------------------------------------------- who owns the schema, and who uses it

test("the schema's owner is a role nothing logs in as, and the service's role owns nothing: a grants file that makes it the owner again is refused", () => {
    const without = (line: string) => CORE.filter((l) => l !== line);
    assert.deepEqual(checked([...without('ALTER SCHEMA "core" OWNER TO "svc_core_owner";'), 'ALTER SCHEMA "core" OWNER TO "svc_core";', USAGE_ON_EXTENSIONS]), [
        'services/core/db/grants.sql: does not make "svc_core_owner" the owner of schema "core"',
        'services/core/db/grants.sql: makes "svc_core", the role the service runs as, the owner of schema "core": the owner of a schema may drop or create anything in it',
    ]);
    assert.deepEqual(checked([...without('CREATE ROLE "svc_core_owner" NOINHERIT NOLOGIN;'), 'CREATE ROLE "svc_core_owner" NOINHERIT LOGIN;', USAGE_ON_EXTENSIONS]), [
        'services/core/db/grants.sql: creates role "svc_core_owner" without NOLOGIN: nothing logs in as the owner of a schema',
    ]);
    assert.deepEqual(checked([...without('CREATE ROLE "svc_core" NOINHERIT LOGIN;'), 'CREATE ROLE "svc_core" NOINHERIT NOLOGIN;', USAGE_ON_EXTENSIONS]), [
        'services/core/db/grants.sql: creates role "svc_core" without LOGIN: the service logs in as it',
    ]);
    assert.deepEqual(checked([...without('CREATE ROLE "svc_core_owner" NOINHERIT NOLOGIN;'), USAGE_ON_EXTENSIONS]), [
        'services/core/db/grants.sql: does not CREATE ROLE "svc_core_owner" (creates: svc_core)',
    ]);
});

// @lesson -- every attribute of a CREATE ROLE is held, not LOGIN alone: a role created SUPERUSER or CREATEROLE, which
// no GRANT shows, is red here, never a clean grants file.
test("each role is created with NOINHERIT and its LOGIN or NOLOGIN, and nothing else: an attribute is a privilege no GRANT shows", () => {
    const replaced = (from: string, to: string) => checked([...CORE.map((l) => (l === from ? to : l)), USAGE_ON_EXTENSIONS]);
    const owner = 'CREATE ROLE "svc_core_owner" NOINHERIT NOLOGIN;';
    const role = 'CREATE ROLE "svc_core" NOINHERIT LOGIN;';
    const refused = (name: string, attributes: string, login: boolean) => `services/core/db/grants.sql: creates role "${name}" ${attributes}, `
        + `where it is created NOINHERIT ${login ? 'LOGIN' : 'NOLOGIN'} and nothing else: a role's attributes are privileges no GRANT shows`;
    for (const attribute of ['SUPERUSER', 'CREATEROLE', 'CREATEDB', 'BYPASSRLS', 'REPLICATION']) {
        assert.deepEqual(replaced(role, `CREATE ROLE "svc_core" NOINHERIT LOGIN ${attribute};`), [refused('svc_core', `NOINHERIT LOGIN ${attribute}`, true)], attribute);
        assert.deepEqual(replaced(owner, `CREATE ROLE "svc_core_owner" ${attribute} NOINHERIT NOLOGIN;`), [refused('svc_core_owner', `${attribute} NOINHERIT NOLOGIN`, false)], attribute);
    }
    assert.deepEqual(replaced(role, 'CREATE ROLE "svc_core" LOGIN;'), [refused('svc_core', 'LOGIN', true)], 'INHERIT, by default');
    assert.deepEqual(replaced(role, 'CREATE ROLE "svc_core" INHERIT LOGIN;'), [refused('svc_core', 'INHERIT LOGIN', true)]);
    assert.deepEqual(replaced(role, 'CREATE ROLE "svc_core" NOINHERIT LOGIN LOGIN;'), [refused('svc_core', 'NOINHERIT LOGIN LOGIN', true)]);
    assert.deepEqual(replaced(role, 'create role "svc_core" noinherit login;'), [], 'read whatever its case');
});

test("the service's grants go to the role it runs as, and its default privileges are the installer's or the owner's", () => {
    assert.deepEqual(checked([...CORE, USAGE_ON_EXTENSIONS, 'GRANT USAGE ON SCHEMA "core" TO "svc_core_owner";']), [
        'services/core/db/grants.sql: grants on schema "core" to "svc_core_owner" — a service grants only to the role it runs as',
    ]);
    assert.deepEqual(checked([...CORE, USAGE_ON_EXTENSIONS, 'ALTER DEFAULT PRIVILEGES FOR ROLE "somebody" IN SCHEMA "core" GRANT SELECT ON TABLES TO "svc_core";']), [
        'services/core/db/grants.sql: sets the default privileges of "somebody", which is neither the installing role nor "svc_core_owner"',
    ]);
});
