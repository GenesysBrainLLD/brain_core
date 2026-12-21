// A column that holds a subject is named for the part the subject plays in its row, never for the identity provider's word for it, so that
// a reader of `cluster_members.subject` knows it holds what `project_admins.subject` holds: `<verb>_by` for the subject who performed
// the act the row records, with that act's own verb, and `subject` for any other subject a row holds. Held here is the half of the rule
// a name can show: no column, property, index or constraint is named for the provider's word, a name run together in capitals
// (`OWNERUID`) past it. The other half, which of the two forms a column takes, is read off its row and its writer.
// @lesson -- a walk of the tables' configuration alone misses the deferred foreign keys, the primary keys the emitter names after their
// tables, the tables' own names, and a plural acronym a snake case splits: the names the emitted DDL quotes are read as well.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { getTableColumns, is } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import * as schema from './index.ts';

/** A name in lower snake case, so that a property written in camelCase meets the same words as a column; a plural acronym, `UIDs`, is one word. */
function snakeCase(name: string): string {
    return name.replace(/([A-Z]{2,})s(?=$|[^a-z])/g, '$1S').replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2').replace(/([a-z0-9])([A-Z])/g, '$1_$2')
        .toLowerCase().replace(/[^a-z0-9]+/g, '_');
}

/** Whether a word of a name starts with the provider's `uid`: no letter before it, which would make it another word. */
function namesAUid(name: string): boolean {
    return /(^|[^a-z])uid/.test(snakeCase(name));
}

/** Every name the schema declares, each with what it names: a column, a property, an index or a constraint. */
function declaredNames(): string[] {
    const names: string[] = [];
    for (const value of Object.values(schema)) {
        if (!value || !is(value, PgTable)) continue;
        const cfg = getTableConfig(value);
        for (const c of cfg.columns) names.push(`column ${cfg.name}.${c.name}`);
        for (const p of Object.keys(getTableColumns(value))) names.push(`property ${cfg.name}.${p}`);
        for (const ix of cfg.indexes) names.push(`index ${ix.config.name ?? `of ${cfg.name} with no name`}`);
        for (const c of cfg.checks) names.push(`constraint ${c.name}`);
        for (const k of cfg.primaryKeys) names.push(`constraint ${k.getName()}`);
        for (const k of cfg.foreignKeys) names.push(`constraint ${k.getName()}`);
        for (const u of cfg.uniqueConstraints) names.push(`constraint ${u.getName()}`);
    }
    return names;
}

/** The name a line of declaredNames() is about: what follows its kind, and its table where it has one. */
const nameOf = (line: string) => line.slice(line.indexOf(' ') + 1).split('.').at(-1) ?? '';

/** Every name services/core/db/ddl.sql quotes outside its comments: the names the schema gives the database, those the emitter makes among them. */
function emittedNames(): string[] {
    const ddl = readFileSync(join(import.meta.dirname, '..', '..', 'db', 'ddl.sql'), 'utf8');
    const code = ddl.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
    return [...new Set([...code.matchAll(/"([^"]+)"/g)].map((m) => m[1]))].sort();
}

test('no column, property, index or constraint of the schema is named for the provider\'s uid', () => {
    const declared = declaredNames();
    assert.deepEqual(declared.filter((line) => namesAUid(nameOf(line))), [],
        'a subject column is named subject, or <verb>_by for who performed the act its row records, never for the provider\'s uid');
    // The walk reads each kind of name it judges, so its silence above is not blindness: a column and a property of a
    // subject, an index, a CHECK, a composite primary key and a foreign key, each as the schema names it today.
    for (const line of ['column users.subject', 'property project_admins.grantedBy', 'index project_admins_subject_idx',
        'constraint apps_created_by_chk', 'constraint clusters_pk', 'constraint project_admins_subject_fk']) {
        assert.ok(declared.includes(line), `the walk does not reach ${line}`);
    }
    // And every name the DDL gives the database, with a name of each kind the walk above does not read: a foreign key
    // deferred-foreign-keys.json adds, a primary key the emitter names after its table, and a table.
    const emitted = emittedNames();
    assert.deepEqual(emitted.filter(namesAUid), [], 'a name the emitted DDL gives the database is never named for the provider\'s uid');
    for (const name of ['documents_brief_ns_fk', 'audit_logs_pk', 'cluster_members', 'subject', 'granted_by']) {
        assert.ok(emitted.includes(name), `the DDL's names do not reach ${name}`);
    }
});

test('the rule reads uid as a word of a name, in snake case or in camel case, and no word it is only a part of', () => {
    for (const name of ['uid', 'uids', 'UID', 'UIDs', 'owner_uid', 'ownerUid', 'OwnerUID', 'ownerUIDs', 'memberUIDs', 'OwnerUIDs', 'actorUid',
        'requested_by_uid', 'requestedByUid', 'status_updated_by_uid', 'uid_hash', 'uid2', 'project_admins_uid_idx', 'cluster_members_uid_idx']) {
        assert.ok(namesAUid(name), name);
    }
    for (const name of ['uuid', 'request_uuid', 'requestUuid', 'guid', 'fluid', 'squid', 'guide', 'liquidity', 'subject', 'subject_id',
        'performed_by', 'client_request_id', 'URLs', 'APIsFor', 'memberIDs']) {
        assert.ok(!namesAUid(name), name);
    }
});
