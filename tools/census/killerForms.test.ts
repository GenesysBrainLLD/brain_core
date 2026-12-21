// @lesson: the killers' census (killers.ts) on the forms a write of a death takes, each a module of a test's own, red by its own
// reason, beside ordinary text it must not refuse: a killer called by any name, and every form the census reads or refuses. The writes of
// the logout's epoch are killerEpochForms.test.ts's, SQL's names, words and verbs reached otherwise killerSqlForms.test.ts's: suites
// apart, for what their programs cost the compiler.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { census, DECLARED, faults, HEAD, type Module, red, TREE, withModule } from './killers.ts';

// @lesson: a killer called directly, under an alias and through a namespace, and a key revoked in quoted SQL: a name is what the compiler
// resolves it to, and an identifier what SQL reads, whatever its quotes.
test('four forms, each a module of its own: a killer called directly (the control), under an alias, through a namespace, and a key revoked in quoted SQL -- each red', () => {
    const forms: ReadonlyArray<readonly [string, string, RegExp]> = [
        ['the direct call', 'import { killStatement } from "./delegation.ts";\nexport async function sideDoor(db: Executor, k: KillAsked) { return killStatement(db, "TEST-s", k); }',
            /killStatement: a killer called from services\/core\/src\/repositories\/plantedSideDoor\.ts#<function>/],
        ['an alias', 'import { killStatement as kill } from "./delegation.ts";\nexport async function sideDoor(db: Executor, k: KillAsked) { return kill(db, "TEST-s", k); }',
            /killStatement: a killer called from services\/core\/src\/repositories\/plantedSideDoor\.ts#<function>/],
        ['a namespace', 'import * as d from "./delegation.ts";\nexport async function sideDoor(db: Executor, k: KillAsked) { return d.killStatement(db, "TEST-s", k); }',
            /killStatement: a killer called from services\/core\/src\/repositories\/plantedSideDoor\.ts#<function>/],
        ['quoted SQL', 'export async function killer(db: Executor, s: string) { return db.execute(sql`UPDATE "core"."api_keys" SET revoked_at = now() WHERE held_by = ${s}`); }',
            /^services\/core\/src\/repositories\/plantedSideDoor\.ts#killer: writes a key ended, and the census does not know it/m],
    ];
    for (const [name, text, why] of forms) {
        const changed = withModule('services/core/src/repositories/plantedSideDoor.ts', HEAD + text);
        assert.match(faults(census(changed), DECLARED, changed).join('\n'), why, name);
    }
});

// @lesson: the other names the compiler resolves, the SQL forms the
// core can write, the Drizzle writes by their table's type, and what the census refuses because it cannot read it. Each a module of a
// test's own, all in one program, each red by its own reason in its own module.
test('every form the census reads or refuses: a re-export, a dynamic import, a killer as a value, a computed member, MERGE, TRUNCATE, comments, an unqualified table, an upsert, a cascade, a built table or verb, a Drizzle table by alias, namespace, variable or type, an untyped receiver -- each red', () => {
    const forms: ReadonlyArray<readonly [string, string, (at: string) => RegExp]> = [
        ['a re-export, then its import', 'import { endThem } from "./plantedDoor.ts";\nexport async function sideDoor(db: Executor, k: KillAsked) { return endThem(db, "TEST-s", k); }',
            (at) => new RegExp(`killStatement: a killer called from ${at}#<function>`)],
        ['a dynamic import', 'export async function sideDoor(db: Executor, k: KillAsked) { const d = await import("./delegation.ts"); return d.killStatement(db, "TEST-s", k); }',
            (at) => new RegExp(`killStatement: a killer called from ${at}#<function>`)],
        ['a killer held as a value', 'import { killStatement } from "./delegation.ts";\nexport const later = [killStatement];',
            (at) => new RegExp(`killStatement: a killer referenced as a value in ${at}#<function>`)],
        ['a killer applied', 'import { killStatement } from "./delegation.ts";\nexport async function sideDoor(db: Executor, k: KillAsked) { return killStatement.call(null, db, "TEST-s", k); }',
            (at) => new RegExp(`killStatement: a killer referenced as a value in ${at}#<function>`)],
        ['a computed member of a namespace', 'import * as d from "./delegation.ts";\nexport async function sideDoor(db: Executor, k: KillAsked, n: "killStatement") { return d[n](db, "TEST-s", k); }',
            (at) => new RegExp(`${at}#sideDoor: a computed member of what holds a killer`)],
        ['MERGE', 'export async function merged(db: Executor) { return db.execute(sql`MERGE INTO core.project_admins a USING (SELECT 1) s ON true WHEN MATCHED THEN DELETE`); }',
            (at) => new RegExp(`${at}#merged: writes a grant ended`)],
        ['TRUNCATE', 'export async function emptied(db: Executor) { return db.execute(sql`TRUNCATE TABLE core.authentication_sessions, core.api_keys`); }',
            (at) => new RegExp(`${at}#emptied: writes a key ended`)],
        ['a comment between the words', 'export async function quiet(db: Executor) { return db.execute(sql`update /* the keys */ core . api_keys set revoked_at = now()`); }',
            (at) => new RegExp(`${at}#quiet: writes a key ended`)],
        ['a table with no schema', 'export async function bare(db: Executor) { return db.execute(sql`DELETE FROM "project_admins" WHERE true`); }',
            (at) => new RegExp(`${at}#bare: writes a grant ended`)],
        ['an upsert in SQL', 'export async function upserted(db: Executor) { return db.execute(sql`INSERT INTO core.api_keys (key_id) VALUES (${"k"}) ON CONFLICT (key_id) DO UPDATE SET revoked_at = now()`); }',
            (at) => new RegExp(`${at}#upserted: writes a key ended`)],
        ['a cascade, its keys', 'export async function gone(db: Executor, p: string) { return db.execute(sql`DELETE FROM core.projects WHERE project_id = ${p}`); }',
            (at) => new RegExp(`${at}#gone: writes a key ended`)],
        ['a cascade, its grants', 'export async function gone(db: Executor, p: string) { return db.execute(sql`DELETE FROM core.projects WHERE project_id = ${p}`); }',
            (at) => new RegExp(`${at}#gone: writes a grant ended`)],
        ['an app deleted, its keys', 'import { apps } from "../schema/index.ts";\nexport async function dropApp(db: Executor) { return db.delete(apps); }',
            (at) => new RegExp(`${at}#dropApp: writes a key ended`)],
        ['a built table', 'export async function built(db: Executor, t: string) { return db.execute(sql`UPDATE ${sql.raw(t)} SET revoked_at = now()`); }',
            (at) => new RegExp(`${at}#built: a write whose table is built`)],
        ['a built verb', 'export async function verb(db: Executor, v: string) { return db.execute(sql`${sql.raw(v)} core.api_keys SET revoked_at = now()`); }',
            (at) => new RegExp(`${at}#verb: a death's table after a built word`)],
        ['a Drizzle table under an alias', 'import { projectAdmins as grants } from "../schema/index.ts";\nexport async function dropGrant(db: Executor) { return db.delete(grants); }',
            (at) => new RegExp(`${at}#dropGrant: writes a grant ended`)],
        ['a Drizzle table through a namespace', 'import * as schema from "../schema/index.ts";\nexport async function dropGrant(db: Executor) { return db.update(schema.projectAdmins).set({ revokedAt: new Date() }); }',
            (at) => new RegExp(`${at}#dropGrant: writes a grant ended`)],
        ['a Drizzle table held in a variable', 'import { apiKeys } from "../schema/index.ts";\nconst table = apiKeys;\nexport async function endKeys(db: Executor) { return db.update(table).set({ revokedAt: new Date() }); }',
            (at) => new RegExp(`${at}#endKeys: writes a key ended`)],
        ['a Drizzle upsert', 'import { projectAdmins } from "../schema/index.ts";\nexport async function regrant(db: Executor) { return db.insert(projectAdmins).values({ projectId: "p", subject: "s", grantedBy: "o" }).onConflictDoUpdate({ target: [projectAdmins.projectId, projectAdmins.subject], set: { revokedAt: new Date() } }); }',
            (at) => new RegExp(`${at}#regrant: writes a grant ended`)],
        ['a Drizzle table the compiler cannot name', 'import type { PgTable } from "drizzle-orm/pg-core";\nexport async function anyTable<T extends PgTable>(db: Executor, t: T) { return db.delete(t); }',
            (at) => new RegExp(`${at}#anyTable: a delete of a table the compiler cannot name`)],
        ['an untyped receiver', 'import { apiKeys } from "../schema/index.ts";\nexport async function loose(db: any) { return db.update(apiKeys).set({ revokedAt: new Date() }); }',
            (at) => new RegExp(`${at}#loose: an update on a receiver the compiler cannot type`)],
    ];
    const pathOf = (i: number) => `services/core/src/repositories/plantedForm${String(i).padStart(2, '0')}.ts`;
    const added: Module[] = [
        { path: 'services/core/src/repositories/plantedDoor.ts', text: 'export { killStatement as endThem } from "./delegation.ts";\n' },
        ...forms.map(([, text], i) => ({ path: pathOf(i), text: HEAD + text })),
    ];
    const changed = [...TREE, ...added];
    const all = faults(census(changed), DECLARED, changed);
    forms.forEach(([name, , why], i) => {
        assert.match(all.filter((line) => line.includes(pathOf(i))).join('\n'), why(pathOf(i).replace(/\./g, '\\.')), name);
    });
    // The control in the same run: the tree as it is.
    assert.deepEqual(faults(census(TREE), DECLARED, TREE), []);
});
