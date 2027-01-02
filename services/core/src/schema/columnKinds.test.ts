// Every column of the schema whose values may be what someone wrote -- text, JSON, bytes, a list, a range, a vector -- declares what it
// holds (columns.ts, holds): ANALYZE samples none of what a person, a client or a model wrote or what stands for one, and samples the
// product's own ids, sets, digests, keys and counts. A number, an instant, a flag or a uuid is the product's count, stamp or draw. And a
// written text is one a person's erasure takes her names out of, or one declared with what it is, where no person's name is written.

import assert from 'node:assert/strict';
import test from 'node:test';
import { is } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { kindOf, SAMPLED_KINDS, sampledColumn, UNSAMPLED_KINDS, WRITER_KINDS, type ColumnKind } from './columns.ts';
import { columnsHolding } from './declared.ts';
import * as schema from './index.ts';
import { ERASURE_INVENTORY } from '../repositories/erasureInventory.ts';

/** The types whose values are the product's own whatever their column. */
const SCALARS = new Set(['PgSmallInt', 'PgInteger', 'PgBigInt53', 'PgBigInt64', 'PgBoolean', 'PgTimestamp', 'PgUUID']);

// @lesson -- red with a column of text added without its kind: ANALYZE sampled its values, which no deletion of their rows takes out of
// the statistics, and every reader of the table read them there.
test('every column of a type that may hold what someone wrote declares what it holds, one kind of the two closed sets', () => {
    const undeclared: string[] = [];
    const kinds = new Set<string>();
    for (const value of Object.values(schema)) {
        if (!is(value, PgTable)) continue;
        const cfg = getTableConfig(value as PgTable);
        for (const c of cfg.columns) {
            const kind = kindOf(c);
            if (kind === undefined && !SCALARS.has(c.columnType)) undeclared.push(`${cfg.name}.${c.name} (${c.getSQLType()})`);
            if (kind !== undefined) kinds.add(kind);
        }
    }
    assert.deepEqual(undeclared, [], 'each such column declares what it holds');
    assert.deepEqual([...kinds].sort(), [...SAMPLED_KINDS, ...UNSAMPLED_KINDS].sort(), 'every kind declared by some column, and none other');
    assert.deepEqual(SAMPLED_KINDS.filter((k) => (UNSAMPLED_KINDS as readonly string[]).includes(k)), [], 'no kind both sampled and not');
});

test('a column is sampled where it holds a kind of the product\'s own or none declared, never where it holds one of the others', () => {
    for (const value of Object.values(schema)) {
        if (!is(value, PgTable)) continue;
        for (const c of getTableConfig(value as PgTable).columns) {
            const kind = kindOf(c);
            assert.equal(sampledColumn(c), kind === undefined || (SAMPLED_KINDS as readonly string[]).includes(kind), c.name);
        }
    }
});

// @lesson -- red with a column left out of its kind's, the second of its table declared so among them (declared.ts): the indexes that read it would keep whoever
// wrote the rows past the deletion that took them.
test('the columns that hold a kind are read across the whole schema, every one of a table that has several', () => {
    const byKind = new Map<ColumnKind, string[]>();
    for (const value of Object.values(schema)) {
        if (!is(value, PgTable)) continue;
        const cfg = getTableConfig(value as PgTable);
        for (const c of cfg.columns) {
            const kind = kindOf(c);
            if (kind !== undefined) byKind.set(kind, [...byKind.get(kind) ?? [], `${cfg.name}.${c.name}`]);
        }
    }
    const read = (kinds: readonly ColumnKind[]) => columnsHolding(kinds).map(({ table, column }) => `${table}.${column}`).sort();
    for (const [kind, columns] of byKind) assert.deepEqual(read([kind]), columns.sort(), kind);
    for (const kinds of Object.values(WRITER_KINDS)) assert.deepEqual(read(kinds), kinds.flatMap((kind) => byKind.get(kind)!).sort(), kinds.join(', '));
    assert.ok(['conversations.actor_id', 'conversations.owner_id'].every((column) => read(WRITER_KINDS.account).includes(column)), 'the control: two of one table');
});

/**
 * The columns the schema marks as a written text (columns.ts, holds) in which no name of a person a project's memories name is written,
 * each with what it is: a period's bounds, a type's name of a closed vocabulary, a client's key or URL, or a client's name in a sign-in of no project.
 */
const WRITTEN_OF_NO_PERSON: Readonly<Record<string, string>> = {
    'documents.document_period': 'a period, its bounds dates', 'documents.issued': 'a day, a date', 'documents.stated_day': 'a day, a date',
    'memories.event_period': 'a period, its bounds dates',
    'record_participants.role_period': 'a period, its bounds dates',
    'api_keys.client_key_jwk': 'a client\'s public key, a P-256 JWK and nothing else (api_keys_client_key_jwk_chk)',
    'authentication_sessions.client_key_jwk': 'the public key a session is bound to, a P-256 JWK',
    'authentication_sessions.previous_key_jwk': 'the key a rotation moved a session from, a P-256 JWK',
    'apps.mcp_client_id': 'an MCP client\'s id, the https URL of its Client ID Metadata Document, which the authorization server reads it by',
    'oauth_authorizations.client_id': 'a client\'s id, the URL of its metadata document, in a sign-in no project holds',
    'oauth_authorizations.client_name': 'a client\'s name as its metadata document gives it, in a sign-in no project holds, deleted past its end',
    'oauth_authorizations.redirect_uri': 'a redirect a client\'s metadata document names, in a sign-in no project holds',
    'oauth_codes.client_id': 'a client\'s id, the URL of its metadata document, in a sign-in no project holds',
    'oauth_codes.redirect_uri': 'a redirect a client\'s metadata document names, in a sign-in no project holds',
    'oauth_refresh_families.client_id': 'a client\'s id, the URL of its metadata document, in a sign-in no project holds',
};

// @lesson -- red with a column the schema marks as a written text that a person's erasure's inventory names as holding no person, and that is declared
// nothing of (services/core/src/repositories/erasureInventory.ts): a Space's name and its description, which no masking reads, kept her name past her erasure.
test('every column the schema marks as a written text is one a person\'s erasure names as holding her, or is declared with what it is where it holds none', () => {
    const holding = new Set(ERASURE_INVENTORY.flatMap((a) => (a.columns ?? []).map((column) => `${a.archive.replace(/^core\./, '')}.${column}`)));
    const written = Object.values(schema).filter((value) => is(value, PgTable)).flatMap((value) => {
        const cfg = getTableConfig(value as PgTable);
        return cfg.columns.filter((c) => kindOf(c) === 'written').map((c) => `${cfg.name}.${c.name}`);
    });
    assert.ok(written.includes('clusters.cluster_name') && written.length > 40, `the control: ${written.length} written texts`);
    assert.deepEqual(written.filter((c) => !holding.has(c) && !(c in WRITTEN_OF_NO_PERSON)).sort(), [], 'a written text named as holding no person, and not declared');
    assert.deepEqual(Object.keys(WRITTEN_OF_NO_PERSON).filter((c) => holding.has(c) || !written.includes(c)), [], 'each declared one a written text that holds no person');
});
