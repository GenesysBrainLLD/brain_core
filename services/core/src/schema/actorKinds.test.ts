// The actor's kinds are a closed set in one place (columns.ts, ACTOR_KINDS), and an actor's column is known by its name: one that ends in
// _kind or _kinds, read in snake case, is closed by a CHECK of its own that the list writes (actorKindIn), found by the object the list
// returned and froze whole, never read off its text, or is another kind, declared below with why. tools/db/actors.sql holds the installed
// catalog to the same convention with a census of its own, and there Postgres proves each column closed. A kind under a name the convention does
// not reach, or one declared another kind, is in neither census: that file sees it by a CHECK or a DEFAULT that names a kind, else no check does.
// @lesson -- a census that knows the actor's columns by a few names and a CHECK's kinds by patterns lets a new column with no CHECK pass, and a
// CHECK taken out or widened; one that finds the list's own object lets it be widened in place, unless the list freezes what it writes.

import assert from 'node:assert/strict';
import test from 'node:test';
import { is, sql } from 'drizzle-orm';
import { check, getTableConfig, type PgColumnBuilderBase, PgDialect, pgSchema, PgTable, text } from 'drizzle-orm/pg-core';
import { ACTOR_KINDS, actorKindIn, writtenFromActorKinds } from './columns.ts';
import * as schema from './index.ts';

/** The columns the convention reaches that hold another kind than an actor's, by name, each with why. */
const OTHER_KINDS: Readonly<Record<string, string>> = {
    owner_kind: 'a namespace\'s kind -- subject, app or app_end_user --, beside owner_id the namespace a row is written in (packages/kernel-authorization/src/memoryRead.ts)',
    audience_owner_kind: 'a vocabulary\'s unit\'s owner\'s row\'s namespace\'s kind, copied at its insert, beside audience_owner_id (core.vocabulary_units)',
    created_by_kind: 'the kind of the namespace whose write created a type, of the owners\' kinds as owner_kind, beside created_by its id (core.record_types)',
    replace_kind: 'how an API key replaced the key before it: rotation or adoption (core.api_keys)',
    slot_kind: 'what the first write admitted under a memory id named: its memory alone, a page or a connector item (core.memory_ids)',
};

/** A name the convention reaches, read in snake case: an actor's kind, or another kind declared above. */
const KIND = /_kinds?$/;

/**
 * A name in lower snake case, as the canon reads one (tools/db/actors.sql, snake_case) and bearerSecretColumns.test.ts
 * does: one written in camelCase, with a run of capitals, or in capitals meets the convention as one in snake case does.
 */
function snakeCase(name: string): string {
    return name.replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2').replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().replace(/[^a-z0-9]+/g, '_');
}

const dialect = new PgDialect();

/**
 * The census of the given tables, against the other kinds given: each column the convention reaches, an actor column with
 * the kinds the list closes it to -- null when no CHECK of its table is one the list wrote for it --, or
 * another kind; and what disagrees, one line each, an other kind no column of the tables has among them.
 */
function census(tables: readonly PgTable[], otherKinds: Readonly<Record<string, string>> = OTHER_KINDS) {
    const actors: Array<{ readonly column: string; readonly kinds: readonly string[] | null }> = [];
    const others = new Set<string>();
    const problems: string[] = [];
    const isOther = (column: string) => Object.hasOwn(otherKinds, snakeCase(column));
    for (const config of tables.map((table) => getTableConfig(table))) {
        const written = config.checks.map((c) => ({ name: c.name, by: writtenFromActorKinds(c.value) }));
        const names = config.columns.map((c) => c.name);
        for (const { name, by } of written) {
            if (by === undefined) continue;
            if (!names.includes(by.column)) problems.push(`${config.name}.${name}: the list writes it for ${by.column}, which the table does not have`);
            else if (!KIND.test(snakeCase(by.column)) || isOther(by.column)) {
                problems.push(`${config.name}.${by.column}: the list writes its CHECK ${name}, and the convention does not take it for an actor column`);
            }
        }
        for (const column of names.filter((name) => KIND.test(snakeCase(name)))) {
            if (isOther(column)) {
                others.add(snakeCase(column));
                continue;
            }
            const closing = written.filter((w) => w.by?.column === column);
            if (closing.length === 0) {
                problems.push(`${config.name}.${column}: an actor column by its name, and no CHECK of its table is one the list writes for it: write its CHECK from ACTOR_KINDS, or declare it another kind, with why`);
            }
            actors.push({ column: `${config.name}.${column}`, kinds: closing.length === 0 ? null : [...new Set(closing.flatMap((w) => [...w.by!.kinds]))] });
        }
    }
    for (const name of Object.keys(otherKinds).filter((name) => !others.has(name))) {
        problems.push(`${name}: declared another kind, and no column of these tables has the name: take the entry out`);
    }
    return { actors, problems };
}

const tablesOf = (source: Record<string, unknown>) => Object.values(source).filter((v): v is PgTable => is(v, PgTable));

test('every column of the schema whose name ends in _kind or _kinds is an actor column, closed by a CHECK the list writes for it, or another kind declared by its name', () => {
    const { actors, problems } = census(tablesOf(schema));
    assert.deepEqual(problems, [], 'every column the convention reaches is an actor\'s, closed by the list, or another kind declared; and every name declared another kind is some column\'s');
    // The actor columns the census finds, as the canon lists them: the list moves with a table added or taken out.
    assert.deepEqual(actors.map((a) => a.column).sort(), [
        'audit_logs.actor_kind', 'conversation_messages.actor_kind', 'conversations.actor_kind', 'deletion_audits.actor_kind', 'ingest_jobs.actor_kind',
        'memory_ids.published_by_kind', 'release_audits.actor_kind',
    ]);
    assert.deepEqual([...new Set(actors.flatMap((a) => a.kinds ?? []))].sort(), [...ACTOR_KINDS].sort(), 'each kind of the list is some column\'s');
});

const probe = pgSchema('actor_kinds_probe');

/** A table of the test, in a schema of its own: data, not a declaration of the repository's schema. */
function declare(name: string, columns: Record<string, PgColumnBuilderBase>, extra?: () => unknown[]): PgTable {
    return extra ? probe.table(name, columns, extra as never) : probe.table(name, columns);
}

test('the census sees what it is for, each red on its own: a new actor column with no CHECK, in snake case or not, the list\'s CHECK taken out or widened, and the list writing for a column the convention does not reach, a declared other kind or none; and what the list writes is not changed in place', () => {
    const red = (table: PgTable, otherKinds: Readonly<Record<string, string>> = {}) =>
        census([table], otherKinds).problems.map((line) => line.slice(0, line.indexOf(':')));
    // Three, each red alone: a delegator_kind beside an app's id; audit_logs' CHECK taken out, its other CHECKs left, which
    // compare the kind with a value; and the same CHECK widened, the list's text inside it.
    assert.deepEqual(red(declare('apps', { appId: text('app_id'), delegatorKind: text('delegator_kind') })), ['apps.delegator_kind']);
    assert.deepEqual(red(declare('audit_logs', { actorKind: text('actor_kind'), keyHeldBy: text('key_held_by') },
        () => [check('audit_logs_key_held_by_chk', sql`(actor_kind = 'api_key') = (key_held_by IS NOT NULL)`)])), ['audit_logs.actor_kind']);
    assert.deepEqual(red(declare('audit_logs', { actorKind: text('actor_kind') },
        () => [check('audit_logs_actor_kind_chk', sql`${actorKindIn('actor_kind', ACTOR_KINDS)} OR 'robot' = actor_kind`)])), ['audit_logs.actor_kind']);
    // A name in camelCase or in capitals is read in snake case, as the canon reads it: the delegator_kind above, under each.
    assert.deepEqual(red(declare('apps', { delegatorKind: text('delegatorKind') })), ['apps.delegatorKind']);
    assert.deepEqual(red(declare('apps', { delegatorKind: text('DELEGATOR_KIND') })), ['apps.DELEGATOR_KIND']);
    assert.deepEqual(red(declare('apps', { delegatorKind: text('delegatorAPIKind') })), ['apps.delegatorAPIKind'], 'a run of capitals is a word');
    // The list's own CHECK widened in place: with Drizzle's append, a chunk pushed, or a property given another value or another
    // prototype. What the list writes is frozen whole, so each throws where it is written, and its text stays the list's.
    const own = actorKindIn('actor_kind', ACTOR_KINDS);
    const widened = sql.raw(" OR 'robot' = actor_kind");
    const chunk = own.queryChunks[0] as unknown as { value: string[] };
    assert.throws(() => own.append(sql` OR 'robot' = actor_kind`), TypeError);
    assert.throws(() => own.queryChunks.push(widened), TypeError);
    assert.throws(() => chunk.value.push(" OR 'robot' = actor_kind"), TypeError);
    assert.throws(() => { chunk.value = ["actor_kind IS NOT NULL"]; }, TypeError);
    assert.throws(() => { (own as unknown as { queryChunks: unknown[] }).queryChunks = [...own.queryChunks, widened]; }, TypeError);
    assert.throws(() => Object.defineProperty(own, 'toQuery', { value: () => ({ sql: '', params: [] }) }), TypeError);
    assert.throws(() => Object.setPrototypeOf(own, null), TypeError);
    assert.equal(dialect.sqlToQuery(own).sql, "actor_kind IN ('subject','api_key','system')");
    // The list's CHECK on a column the convention does not reach: a kind held under another name, which this census names;
    // on a column declared another kind; and on one the table does not have, beside the column's own.
    assert.deepEqual(red(declare('grants', { delegatedBy: text('delegated_by') }, () => [check('grants_delegated_by_chk', actorKindIn('delegated_by', ['subject']))])),
        ['grants.delegated_by']);
    assert.deepEqual(red(declare('memories', { ownerKind: text('owner_kind') }, () => [check('memories_owner_kind_chk', actorKindIn('owner_kind', ['subject']))]),
        { owner_kind: OTHER_KINDS.owner_kind }), ['memories.owner_kind']);
    assert.deepEqual(red(declare('jobs', { actorKind: text('actor_kind') }, () => [
        check('jobs_actor_kind_chk', actorKindIn('actor_kind', ['subject'])), check('jobs_delegator_kind_chk', actorKindIn('delegator_kind', ['subject'])),
    ])), ['jobs.jobs_delegator_kind_chk']);
    // What the convention does not reach, so that it is not taken for held: an actor's kind under another name, and under one declared another kind.
    assert.deepEqual(red(declare('grants', { delegatedBy: text('delegated_by'), principal: text('principal'), delegatorkind: text('delegatorkind') })), []);
    assert.deepEqual(red(declare('memories', { ownerKind: text('owner_kind') }), { owner_kind: OTHER_KINDS.owner_kind }), []);
    // A name declared another kind that no column has: the entry outlives its column.
    assert.deepEqual(red(declare('jobs', { actorKind: text('actor_kind') }, () => [check('jobs_actor_kind_chk', actorKindIn('actor_kind', ['subject']))]),
        { stale_kind: 'a kind no column holds' }), ['stale_kind']);
    // A column of several kinds: the list writes no CHECK for one, so a CHECK written by hand leaves it red.
    assert.deepEqual(red(declare('policies', { actorKinds: text('actor_kinds').array() },
        () => [check('policies_actor_kinds_ck', sql`cardinality(actor_kinds) = 1 AND actor_kinds <@ ARRAY['subject']`)])), ['policies.actor_kinds']);
    // The controls, in the same run: the list's own CHECK, and another kind declared beside, in snake case and in camelCase.
    for (const table of [
        declare('jobs', { actorKind: text('actor_kind'), ownerKind: text('owner_kind') }, () => [check('jobs_actor_kind_chk', actorKindIn('actor_kind', ['subject', 'api_key']))]),
        declare('jobs_camel', { actorKind: text('actorKind'), ownerKind: text('ownerKind') }, () => [check('jobs_camel_actor_kind_chk', actorKindIn('actorKind', ['subject']))]),
    ]) {
        const { name, columns } = getTableConfig(table);
        const declared: Record<string, string> = columns.some((c) => snakeCase(c.name) === 'owner_kind') ? { owner_kind: OTHER_KINDS.owner_kind } : {};
        assert.deepEqual(census([table], declared).problems, [], name);
    }
});

test('actorKindIn writes one kind compared alone, more as a list, in the list\'s order whatever the order given, records what it wrote, and refuses none, a kind twice or outside the list', () => {
    const one = actorKindIn('actor_kind', ['subject']);
    assert.equal(dialect.sqlToQuery(one).sql, "actor_kind = 'subject'");
    assert.deepEqual(writtenFromActorKinds(one), { column: 'actor_kind', kinds: ['subject'] });
    assert.equal(dialect.sqlToQuery(actorKindIn('creator_kind', ACTOR_KINDS)).sql, "creator_kind IN ('subject','api_key','system')");
    assert.equal(dialect.sqlToQuery(actorKindIn('creator_kind', ['system', 'subject'])).sql, "creator_kind IN ('subject','system')");
    assert.equal(writtenFromActorKinds(sql`${one} OR 'robot' = actor_kind`), undefined, 'a CHECK built around the list\'s is none the list wrote');
    assert.throws(() => actorKindIn('actor_kind', []), TypeError);
    assert.throws(() => actorKindIn('actor_kind', ['robot' as never]), TypeError);
    assert.throws(() => actorKindIn('actor_kind', ['subject', 'subject']), TypeError);
});
