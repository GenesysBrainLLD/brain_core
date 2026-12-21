// @lesson: the killers' census (killers.ts) on SQL's names, words and tables reached otherwise, and its verbs, names and bodies
// built, escaped or held apart, each a module of a test's own, red by its own reason, beside ordinary text it must not refuse: a suite
// apart from killerForms.test.ts, for what its programs cost the compiler.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { census, DECLARED, faults, type Module, red, TREE } from './killers.ts';

// @lesson: forms that reach a killer outside a guarded step or write a death, each named by its case -- another name of it, a word of SQL
// split or built, a cascade, COPY, a view, Drizzle's write reached otherwise, a module of .mts --, and innocent text and another schema's
// table, which are refused by nothing. Each a module of a test's own, all in one program, red by its own reason in its own module.
test('names, words and tables reached otherwise, each a module of its own, red by its own reason; innocent text and another schema\'s table, not', () => {
    const T = 'import type { Executor } from "../../../../packages/db/src/index.ts";\nimport type { KillAsked } from "../session/ports.ts";\n';
    const S = 'import { sql } from "drizzle-orm";\n' + T;
    const K = T + 'import { killStatement } from "./delegation.ts";\n';
    const D = T + 'import { apiKeys } from "../schema/index.ts";\n';
    const forms: ReadonlyArray<readonly [string, string, ReadonlyArray<(at: string) => RegExp>, string?]> = [
        ['a shorthand of the killer, then its member called', K + 'const doors = { killStatement };\nexport async function sideDoor(db: Executor, k: KillAsked) { return doors.killStatement(db, "TEST-s", k); }\n',
            [(at) => new RegExp(`killStatement: a killer referenced as a value in ${at}`)]],
        ['a dynamic import destructured', T + 'export async function sideDoor(db: Executor, k: KillAsked) { const { killStatement } = await import("./delegation.ts"); return killStatement(db, "TEST-s", k); }\n',
            [(at) => new RegExp(`${at}#sideDoor: a killer destructured`)]],
        ['a dynamic import reflected', T + 'export async function sideDoor(db: Executor, k: KillAsked) {\n    const d = await import("./delegation.ts");\n    const f = Object.entries(d).find(([name]) => name === "kill" + "Statement")?.[1] as (typeof d)["killStatement"];\n    return f(db, "TEST-s", k);\n}\n',
            [(at) => new RegExp(`${at}#sideDoor: a value that holds a killer, used other than by its members' names`)]],
        ['a class of another module named as the subject\'s transaction, its own guard', K + 'export class PostgresSubjectTransaction {\n    #exclusive(_step: string): void {}\n    async kill(db: Executor, k: KillAsked) {\n        this.#exclusive("kill");\n        return killStatement(db, "TEST-s", k);\n    }\n}\n',
            [(at) => new RegExp(`killStatement: a killer called from ${at}#PostgresSubjectTransaction\\.kill, which is no guarded step`)]],
        ['the killer held in a class\'s extends clause', K + 'export class Door extends Object.assign(class {}, { open: killStatement }) {}\nexport async function sideDoor(db: Executor, k: KillAsked) { return Door.open(db, "TEST-s", k); }\n',
            [(at) => new RegExp(`killStatement: a killer referenced as a value in ${at}`)]],
        ['the killer called in a class\'s extends clause', K + 'export function sideDoor(db: Executor, k: KillAsked) { return class extends (killStatement(db, "TEST-s", k), Object) {}; }\n',
            [(at) => new RegExp(`killStatement: a killer called from ${at}#<function>`)]],
        ['the table split by an interpolation', S + 'export async function e(db: Executor, s: string) { return db.execute(sql`UPDATE core.api${sql.raw("")}_keys SET revoked_at = now() WHERE held_by = ${s}`); }\n',
            [(at) => new RegExp(`${at}#e: writes a key ended`)]],
        ['the verb split by an interpolation', S + 'export async function e(db: Executor, s: string) { return db.execute(sql`UPD${sql.raw("")}ATE core.api_keys SET revoked_at = now() WHERE held_by = ${s}`); }\n',
            [(at) => new RegExp(`${at}#e: writes a key ended`)]],
        ['the table split by a value the census cannot fold', S + 'export async function e(db: Executor, s: string, t: string) { return db.execute(sql`UPDATE core.api${sql.raw(t)}_keys SET revoked_at = now() WHERE held_by = ${s}`); }\n',
            [(at) => new RegExp(`${at}#e: writes a key ended`), (at) => new RegExp(`${at}#e: a word of a write built across an interpolation`)]],
        ['the table split by a concatenation', S + 'export async function e(db: Executor) { return db.execute(sql.raw("UPDATE core.api" + "_keys SET revoked_at = now()")); }\n',
            [(at) => new RegExp(`${at}#e: writes a key ended`)]],
        ['the verb split by a concatenation', S + 'export async function e(db: Executor) { return db.execute(sql.raw("UPD" + "ATE core.api_keys SET revoked_at = now()")); }\n',
            [(at) => new RegExp(`${at}#e: writes a key ended`)]],
        ['sql.join of the verb and the table', S + 'export async function e(db: Executor) { return db.execute(sql.join([sql.raw("UPDATE"), sql.raw("core.api_keys SET revoked_at = now()")], sql.raw(" "))); }\n',
            [(at) => new RegExp(`${at}#e: writes a key ended`)]],
        ['an array of words joined', S + 'export async function e(db: Executor) { return db.execute(sql.raw(["UPDATE", "core.api_keys", "SET revoked_at = now()"].join(" "))); }\n',
            [(at) => new RegExp(`${at}#e: writes a key ended`)]],
        ['a U& identifier', S + 'export async function e(db: Executor, s: string) { return db.execute(sql`UPDATE core.U&"api\\\\005fkeys" SET revoked_at = now() WHERE held_by = ${s}`); }\n',
            [(at) => new RegExp(`${at}#e: writes a key ended`)]],
        ['a quoted /* and */ around the write', S + 'export async function e(db: Executor, s: string) { return db.execute(sql`WITH a AS (SELECT \'/*\' AS c) UPDATE core.api_keys SET revoked_at = now() WHERE name IS DISTINCT FROM \'*/\' AND held_by = ${s}`); }\n',
            [(at) => new RegExp(`${at}#e: writes a key ended`)]],
        ['a quoted -- before the write', S + 'export async function e(db: Executor, s: string) { return db.execute(sql`WITH a AS (SELECT \'--\' AS c) UPDATE core.api_keys SET revoked_at = now() WHERE held_by = ${s}`); }\n',
            [(at) => new RegExp(`${at}#e: writes a key ended`)]],
        ['dynamic SQL in a DO block, its table a format\'s', S + 'export async function e(db: Executor) { return db.execute(sql.raw(`DO $$ BEGIN EXECUTE format(\'UPDATE %I.%I SET revoked_at = now()\', \'core\', \'api_keys\'); END $$`)); }\n',
            [(at) => new RegExp(`${at}#e: a write whose table is built`)]],
        ['TRUNCATE ... CASCADE over the foreign keys that restrict', S + 'export async function e(db: Executor) { return db.execute(sql`TRUNCATE core.users CASCADE`); }\n',
            [(at) => new RegExp(`${at}#e: writes a key ended`), (at) => new RegExp(`${at}#e: writes a grant ended`)]],
        ['COPY into the barriers', S + 'export async function e(db: Executor) { return db.execute(sql`COPY core.authentication_barriers (subject, barred_at) FROM STDIN`); }\n',
            [(at) => new RegExp(`${at}#e: writes a barrier`)]],
        ['a regular expression\'s source', S + 'export async function e(db: Executor) { return db.execute(sql.raw(/UPDATE core.api_keys SET revoked_at = CURRENT_TIMESTAMP/.source)); }\n',
            [(at) => new RegExp(`${at}#e: writes a key ended`)]],
        ['an upsert whose DO UPDATE another text holds', S + 'const ENDS = sql`ON CONFLICT (key_id) DO UPDATE SET revoked_at = now()`;\nexport async function f(db: Executor, k: string) { return db.execute(sql`INSERT INTO core.api_keys SELECT * FROM core.api_keys WHERE key_id = ${k} ${ENDS}`); }\n',
            [(at) => new RegExp(`${at}#f: writes a key ended`)]],
        ['a view of the keys', S + 'export async function makeView(db: Executor) { return db.execute(sql`CREATE VIEW core.v36_keys AS SELECT * FROM core.api_keys`); }\nexport async function viaView(db: Executor, s: string) { return db.execute(sql`UPDATE core.v36_keys SET revoked_at = now() WHERE held_by = ${s}`); }\n',
            [(at) => new RegExp(`${at}#makeView: a view of a death's table`)]],
        ['Drizzle\'s update by a key', D + 'export async function endKeys(db: Executor) { return db["update"](apiKeys).set({ revokedAt: new Date() }); }\n',
            [(at) => new RegExp(`${at}#endKeys: writes a key ended`)]],
        ['Drizzle\'s update bound', D + 'export async function endKeys(db: Executor) { const up = db.update.bind(db); return up(apiKeys).set({ revokedAt: new Date() }); }\n',
            [(at) => new RegExp(`${at}#endKeys: a Drizzle write used as a value`)]],
        ['Drizzle\'s update applied', D + 'export async function endKeys(db: Executor) { return db.update.call(db, apiKeys).set({ revokedAt: new Date() }); }\n',
            [(at) => new RegExp(`${at}#endKeys: a Drizzle write used as a value`)]],
        ['Drizzle\'s table cast to another table\'s type', D + 'import { apps } from "../schema/index.ts";\nexport async function endKeys(db: Executor) { return db.update(apiKeys as unknown as typeof apps).set({ revokedAt: new Date() } as never); }\n',
            [(at) => new RegExp(`${at}#endKeys: writes a key ended`), (at) => new RegExp(`${at}#endKeys: a death's table cast to another type`)]],
        ['a module of .mts', K + 'export async function sideDoor(db: Executor, k: KillAsked) { return killStatement(db, "TEST-s", k); }\n',
            [(at) => new RegExp(`killStatement: a killer called from ${at}#<function>`)], 'mts'],
    ];
    const innocent: ReadonlyArray<readonly [string, string]> = [
        ['a message that ends in "update "', 'export function message(name: string): string { return "could not update " + name; }\n'],
        ['an error that ends in "delete from "', 'export function refuse(): never { throw new Error("nothing to delete from "); }\n'],
        ['a Drizzle table named api_keys of another schema', T + 'import { pgSchema, text, timestamp } from "drizzle-orm/pg-core";\nconst audit = pgSchema("planted_audit");\nconst auditKeys = audit.table("api_keys", { keyId: text("key_id").primaryKey(), revokedAt: timestamp("revoked_at", { withTimezone: true }) });\nexport async function note(db: Executor) { return db.update(auditKeys).set({ revokedAt: new Date() }); }\n'],
    ];
    const pathOf = (i: number, ext = 'ts') => `services/core/src/repositories/otherwise${String(i).padStart(2, '0')}.${ext}`;
    const changed: Module[] = [
        ...TREE,
        ...forms.map(([, text, , ext], i) => ({ path: pathOf(i, ext), text })),
        ...innocent.map(([, text], i) => ({ path: pathOf(50 + i), text })),
    ];
    const all = faults(census(changed), DECLARED, changed);
    forms.forEach(([name, , whys, ext], i) => {
        const mine = all.filter((line) => line.includes(pathOf(i, ext))).join('\n');
        for (const why of whys) assert.match(mine, why(pathOf(i, ext).replace(/\./g, '\\.')), name);
    });
    innocent.forEach(([name], i) => assert.deepEqual(all.filter((line) => line.includes(pathOf(50 + i))), [], name));
    // The control in the same run: the tree as it is.
    assert.deepEqual(faults(census(TREE), DECLARED, TREE), []);
});

// @lesson: a verb, a name or a body of SQL built, escaped or held apart, each named by its case, with a form where one layer of the reading
// would hide another; and ordinary text, refused by nothing: a count of users, a message that starts with a verb, an HTTP method, a value
// a `sql` template binds, a read FOR UPDATE. Each a module of a test's own, all in one program, red by its own reason in its own module.
test('verbs, names and bodies built, escaped or held apart, each a module of its own, red by its own reason; ordinary text, not', () => {
    const T = 'import type { Executor } from "../../../../packages/db/src/index.ts";\nimport type { KillAsked } from "../session/ports.ts";\n';
    const S = 'import { sql } from "drizzle-orm";\n' + T;
    const D = S + 'import { apiKeys } from "../schema/index.ts";\n';
    const forms: ReadonlyArray<readonly [string, string, ReadonlyArray<(at: string) => RegExp>]> = [
        ['a verb alone in sql.raw with no space after it', S + 'const verb = sql.raw("UPDATE");\nconst table = sql.raw("core.api_keys");\nexport async function e(db: Executor) { return db.execute(sql`${verb} ${table} SET revoked_at = now()`); }\n',
            [(at) => new RegExp(`${at}#e: writes a key ended`), (at) => new RegExp(`${at}#<module>: a write's verb alone`)]],
        ['a bare DELETE in sql.raw', S + 'const verb = sql.raw("DELETE");\nexport async function e(db: Executor, k: string) { return db.execute(sql`${verb} FROM core.api_keys WHERE key_id = ${k}`); }\n',
            [(at) => new RegExp(`${at}#e: writes a key ended`), (at) => new RegExp(`${at}#<module>: a write's verb alone`)]],
        ['a U& identifier with its own UESCAPE', S + 'export async function e(db: Executor, s: string) { return db.execute(sql`UPDATE core.U&"api!005fkeys" UESCAPE \'!\' SET revoked_at = now() WHERE held_by = ${s}`); }\n',
            [(at) => new RegExp(`${at}#e: writes a key ended`)]],
        ['an E string\'s hex escape', S + 'export async function e(db: Executor) { return db.execute(sql.raw(`DO $$ BEGIN EXECUTE E\'UPDATE core.api\\\\x5fkeys SET revoked_at = now()\'; END $$`)); }\n',
            [(at) => new RegExp(`${at}#e: writes a key ended`)]],
        ['an E string\'s octal escape', S + 'export async function e(db: Executor) { return db.execute(sql.raw(`DO $$ BEGIN EXECUTE E\'UPDATE core.api\\\\137keys SET revoked_at = now()\'; END $$`)); }\n',
            [(at) => new RegExp(`${at}#e: writes a key ended`)]],
        ['a format\'s width', S + 'export async function e(db: Executor) { return db.execute(sql.raw(`DO $$ BEGIN EXECUTE format(\'UPDATE core.%8s SET revoked_at = now()\', \'api_keys\'); END $$`)); }\n',
            [(at) => new RegExp(`${at}#e: a write whose table is built`)]],
        ['EXPLAIN ANALYZE before the write', S + 'export async function e(db: Executor) { return db.execute(sql.raw(`DO $$ BEGIN EXECUTE \'EXPLAIN ANALYZE UPDATE core.api_keys SET revoked_at = now()\'; END $$`)); }\n',
            [(at) => new RegExp(`${at}#e: writes a key ended`)]],
        ['TRUNCATE\'s ONLY on a later table', S + 'export async function e(db: Executor) { return db.execute(sql`TRUNCATE core.audit_logs, ONLY core.api_keys`); }\n',
            [(at) => new RegExp(`${at}#e: writes a key ended`)]],
        ['MERGE ... THEN DELETE of an app', S + 'export async function e(db: Executor, appId: string) { return db.execute(sql`MERGE INTO core.apps a USING (SELECT ${appId}::text AS app_id) s ON a.app_id = s.app_id WHEN MATCHED THEN DELETE`); }\n',
            [(at) => new RegExp(`${at}#e: writes a key ended`)]],
        ['an identifier "do nothing", the upsert\'s clause held elsewhere', S + 'const ENDS = sql`ON CONFLICT (key_id) DO UPDATE SET revoked_at = now()`;\nexport async function f(db: Executor, k: string) { return db.execute(sql`WITH "do nothing" AS (SELECT 1) INSERT INTO core.api_keys SELECT * FROM core.api_keys WHERE key_id = ${k} ${ENDS}`); }\n',
            [(at) => new RegExp(`${at}#f: writes a key ended`)]],
        ['Drizzle\'s upsert on a builder held', D + 'export async function f(db: Executor, row: typeof apiKeys.$inferInsert) {\n    const inserting = db.insert(apiKeys).values(row);\n    return inserting.onConflictDoUpdate({ target: apiKeys.keyId, set: { revokedAt: new Date() } });\n}\n',
            [(at) => new RegExp(`${at}#f: writes a key ended`)]],
        ['Drizzle\'s write on a receiver typed by hand', D + 'type Writer = { update(table: unknown): { set(values: Record<string, unknown>): PromiseLike<unknown> } };\nexport async function endKeys(db: Writer) { return db.update(apiKeys).set({ revokedAt: new Date() }); }\nexport async function caller(db: Executor) { return endKeys(db); }\n',
            [(at) => new RegExp(`${at}#endKeys: a death's table given to a function that is not Drizzle's`)]],
        ['a dynamic import held by a name typed unknown', T + 'type Step = (db: Executor, subject: string, k: KillAsked) => Promise<unknown>;\nexport async function sideDoor(db: Executor, subject: string, k: KillAsked) {\n    const d: unknown = await import("./delegation.ts");\n    return (d as Record<string, Step>)["kill" + "Statement"]?.(db, subject, k);\n}\n',
            [(at) => new RegExp(`${at}#sideDoor: a value that holds a killer, used other than by its members' names`)]],
        ['a dynamic import chained by .then', T + 'type Step = (db: Executor, subject: string, k: KillAsked) => Promise<unknown>;\nexport function sideDoor(db: Executor, subject: string, k: KillAsked) {\n    return import("./delegation.ts").then((d: object) => (d as Record<string, Step>)["kill" + "Statement"]?.(db, subject, k));\n}\n',
            [(at) => new RegExp(`${at}#sideDoor: a module that holds a killer imported other than awaited`)]],
        ['a dynamic import of a name built', T + 'export async function sideDoor(db: Executor, subject: string, k: KillAsked) {\n    const repository = await import("./dele" + "gation.ts");\n    return repository["kill" + "Statement"](db, subject, k);\n}\n',
            [(at) => new RegExp(`${at}#sideDoor: a module imported by a name the compiler cannot resolve`)]],
        ['a word split by sql.raw of a text', S + 'export async function e(db: Executor, s: string) { return db.execute(sql`UPD${sql.raw("ATE core.api")}_keys SET revoked_at = now() WHERE held_by = ${s}`); }\n',
            [(at) => new RegExp(`${at}#e: writes a key ended`)]],
        ['a text built by +=', S + 'export async function e(db: Executor) {\n    let text = "UPDATE core.";\n    text += "api_keys SET revoked_at = now()";\n    return db.execute(sql.raw(text));\n}\n',
            [(at) => new RegExp(`${at}#e: a write whose table is built`)]],
        ['the same in lower case', S + 'export async function e(db: Executor) {\n    let text = "update core.";\n    text += "api_keys set revoked_at = now()";\n    return db.execute(sql.raw(text));\n}\n',
            [(at) => new RegExp(`${at}#e: a write whose table is built`)]],
        ['a lower-case text built, through a parameter of another function', S + 'async function run(db: Executor, text: string) { return db.execute(sql.raw(text)); }\nexport async function e(db: Executor, table: string) { return run(db, "update " + table + " set revoked_at = now()"); }\n',
            [(at) => new RegExp(`${at}#e: a write whose table is built`)]],
        ['.concat', S + 'export async function e(db: Executor) { return db.execute(sql.raw("UPDATE core.".concat("api_keys SET revoked_at = now()"))); }\n',
            [(at) => new RegExp(`${at}#e: writes a key ended`)]],
        ['SQL\'s || across a word', S + 'export async function e(db: Executor) { return db.execute(sql.raw(`DO $$ BEGIN EXECUTE \'UPDATE core.api\' || \'_keys SET revoked_at = now()\'; END $$`)); }\n',
            [(at) => new RegExp(`${at}#e: writes a key ended`)]],
        ['a fourth body in dollar quotes', S + 'export async function e(db: Executor) { return db.execute(sql.raw(`DO $a$ BEGIN EXECUTE $b$ DO $c$ BEGIN EXECUTE $d$ UPDATE core.api_keys SET revoked_at = now() $d$; END $c$ $b$; END $a$`)); }\n',
            [(at) => new RegExp(`${at}#e: writes a key ended`)]],
        ['util.format', S + 'import { format } from "node:util";\nexport async function e(db: Executor) { return db.execute(sql.raw(format("UPDATE core.%s SET revoked_at = now()", "api_keys"))); }\n',
            [(at) => new RegExp(`${at}#e: a write whose table is built`)]],
        ['an array pushed to', S + 'import type { SQL } from "drizzle-orm";\nexport async function e(db: Executor) {\n    const parts: SQL[] = [];\n    parts.push(sql.raw("UPDATE"));\n    parts.push(sql.raw("core.api_keys SET revoked_at = now()"));\n    return db.execute(sql.join(parts, sql.raw(" ")));\n}\n',
            [(at) => new RegExp(`${at}#e: a write's verb alone`)]],
        // Each layer of the reading held by a form of its own, where another layer would hold the rest.
        ['an upsert whose DO NOTHING is another statement\'s', S + 'import type { SQL } from "drizzle-orm";\nexport async function f(db: Executor, k: string, ends: SQL) { return db.execute(sql`INSERT INTO core.audit_logs (action) VALUES (\'x\') ON CONFLICT DO NOTHING; INSERT INTO core.api_keys SELECT * FROM core.api_keys WHERE key_id = ${k} ${ends}`); }\n',
            [(at) => new RegExp(`${at}#f: writes a key ended`)]],
        ['an alias "on conflict do nothing" after the INSERT', S + 'import type { SQL } from "drizzle-orm";\nexport async function f(db: Executor, k: string, ends: SQL) { return db.execute(sql`INSERT INTO core.api_keys SELECT "on conflict do nothing".* FROM core.api_keys AS "on conflict do nothing" WHERE "on conflict do nothing".key_id = ${k} ${ends}`); }\n',
            [(at) => new RegExp(`${at}#f: writes a key ended`)]],
        ['EXPLAIN ANALYZE before a write whose table is built', S + 'export async function e(db: Executor) { return db.execute(sql.raw(`DO $$ BEGIN EXECUTE \'EXPLAIN ANALYZE UPDATE \' || t || \' SET revoked_at = now()\'; END $$`)); }\n',
            [(at) => new RegExp(`${at}#e: a write whose table is built`)]],
        ['a format whose verb is its argument', S + 'export async function e(db: Executor) { return db.execute(sql.raw(`DO $$ BEGIN EXECUTE format(\'%s core.api_keys SET revoked_at = now()\', \'UPDATE\'); END $$`)); }\n',
            [(at) => new RegExp(`${at}#e: a death's table after a built word`)]],
        ['a write in SQL\'s capitals whose way to SQL the census does not follow, a function\'s return', 'export function statement(table: string): string { return "UPDATE core." + table + " SET revoked_at = now()"; }\n',
            [(at) => new RegExp(`${at}#statement: a write whose table is built`)]],
        ['a write\'s verb alone in SQL\'s capitals, with its keyword', 'export const VERB = "DELETE FROM ";\n',
            [(at) => new RegExp(`${at}#<module>: a write's verb alone`)]],
    ];
    const ordinary: ReadonlyArray<readonly [string, string]> = [
        ['a count of users', 'export function seats(n: number): string { return `${n} users`; }\n'],
        ['a count of projects, a chain', 'export function owned(subject: string, n: number): string { return subject + " owns " + n + " projects"; }\n'],
        ['a count of apps', 'export function summary(n: number): string { return `removed ${n} apps`; }\n'],
        ['a message that starts "Update"', 'export function progress(n: number): string { return `Update ${n} of 10 applied`; }\n'],
        ['a label that starts "Copy"', 'export function copyOf(name: string): string { return `Copy ${name}`; }\n'],
        ['a prefix "Copy "', 'export const COPY_PREFIX = "Copy ";\n'],
        ['"then update"', 'export function hint(what: string): string { return `read it first, then update ${what}`; }\n'],
        ['"(delete from"', 'export function note(list: string): string { return `(delete from ${list} by hand)`; }\n'],
        ['a count of organizations', 'export function belongs(n: number): string { return `member of ${n} organizations`; }\n'],
        ['an HTTP method', 'export const METHODS = ["GET", "POST", "DELETE"];\nexport function removes(m: string): boolean { return m === "DELETE"; }\n'],
        ['a value MERGE', 'export function merges(operation: string): boolean { return operation === "MERGE"; }\n'],
        ['a value a sql template binds, a verb in it', S + 'export async function label(db: Executor) { return db.execute(sql`SELECT ${"update "} AS label`); }\n'],
        ['a read that locks its row, FOR UPDATE at its end', S + 'export async function lockApp(db: Executor, id: string) { return db.execute(sql`SELECT 1 FROM core.apps WHERE app_id = ${id} FOR UPDATE`); }\n'],
    ];
    const pathOf = (i: number) => `services/core/src/repositories/escaped${String(i).padStart(2, '0')}.ts`;
    const changed: Module[] = [
        ...TREE,
        ...forms.map(([, text], i) => ({ path: pathOf(i), text })),
        ...ordinary.map(([, text], i) => ({ path: pathOf(50 + i), text })),
    ];
    const all = faults(census(changed), DECLARED, changed);
    forms.forEach(([name, , whys], i) => {
        const mine = all.filter((line) => line.includes(pathOf(i))).join('\n');
        for (const why of whys) assert.match(mine, why(pathOf(i).replace(/\./g, '\\.')), name);
    });
    ordinary.forEach(([name], i) => assert.deepEqual(all.filter((line) => line.includes(pathOf(50 + i))), [], name));
    // The control in the same run: the tree as it is.
    assert.deepEqual(faults(census(TREE), DECLARED, TREE), []);
});
