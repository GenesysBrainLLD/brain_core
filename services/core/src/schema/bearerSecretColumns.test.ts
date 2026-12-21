// A bearer secret is stored as its hash, and the schema says so by name.
// @lesson -- a column made to hold a bearer secret in clear, whose note says a hash should be stored, is held by nothing: its name is.
// The name does not make the first writer derive the hash: a secret of 64 hex characters written into token_hash satisfies its CHECK,
// so the derivation, and the refusal of a stored hash presented as the bearer, are the writer's tests. Held here is what the schema can
// say on its own, for any column, as far as its name and its type tell: a secret under a word the rule does not list, or under one that
// another word follows with nothing between them the rule reads as a break (`TOKENVALUE`, `APIkey`), inside a JSON document, named only
// by its table, or kept in a column of a number is past it.

import assert from 'node:assert/strict';
import test from 'node:test';
import { getTableColumns, is } from 'drizzle-orm';
import { getTableConfig, IndexedColumn, PgDialect, PgTable } from 'drizzle-orm/pg-core';
import { projects } from './core-hierarchy.ts';
import { apiKeys } from './identity-access.ts';
import * as schema from './index.ts';

const dialect = new PgDialect();

/** Each secret: the column holding its hash, the property Drizzle gives it, and a name each must not take, which the rule below does not reach. */
const SECRETS = [
    { table: apiKeys, column: 'token_hash', property: 'tokenHash', was: { column: 'hashed_key', property: 'hashedKey' } },
];

test('each secret is a column of its hash: by its name, by its property, NOT NULL', () => {
    for (const s of SECRETS) {
        const cfg = getTableConfig(s.table);
        const names = cfg.columns.map((c) => c.name);
        assert.ok(names.includes(s.column), `${cfg.name} has no column ${s.column}`);
        assert.ok(!names.includes(s.was.column), `${cfg.name}.${s.was.column} is a column`);
        const column = cfg.columns.find((c) => c.name === s.column);
        assert.equal(column?.notNull, true, `${cfg.name}.${s.column} is NOT NULL`);
        assert.equal(column?.getSQLType(), 'text');

        const properties = Object.keys(getTableColumns(s.table));
        assert.ok(properties.includes(s.property), `${cfg.name} has no property ${s.property}`);
        assert.ok(!properties.includes(s.was.property), `${cfg.name}.${s.was.property} is a property`);
    }
});

test('the unique index of each key is named for the hash it holds, and a project holds no key of its own', () => {
    const indexes = getTableConfig(apiKeys).indexes
        .map((ix) => ({
            name: ix.config.name,
            unique: ix.config.unique,
            columns: ix.config.columns.map((c) => (is(c, IndexedColumn) ? c.name : 'an expression')),
        }))
        .filter((ix) => /token/.test(`${ix.name} ${ix.columns.join(' ')}`));
    assert.deepEqual(indexes, [{ name: 'api_keys_token_hash_uk', unique: true, columns: ['token_hash'] }]);
    // A project holds no key of its own: its keys are the keys' one table's.
    assert.deepEqual(getTableConfig(projects).columns.map((c) => c.name).filter((name) => /api_key/.test(name)), []);
});

test('the CHECK on an API key\'s token is named for its hash, and holds the hash', () => {
    const checks = getTableConfig(apiKeys).checks
        .map((c) => ({ name: c.name, sql: dialect.sqlToQuery(c.value).sql }))
        .filter((c) => /token/.test(`${c.name} ${c.sql}`));
    assert.deepEqual(checks, [{ name: 'api_keys_token_hash_format_chk', sql: "token_hash ~ '^[a-f0-9]{64}$'" }]);
});

/**
 * A word that names a secret a client is given, one or several, in a column's name in snake case: no letter joins it to the next word, an
 * underscore or a digit may, a letter may come before it (`APITOKEN`); a word of two read with its underscore or without; no `capabilities`.
 */
const SECRET_WORD = /(tokens?|secrets?|pass_?words?|passwd|pass_?phrases?|api_?keys?|bearers?|credentials?|capability)(?![a-z])/;

/** A name in lower snake case, so that one written in camelCase, with a run of capitals, or in capitals meets the same words. */
function snakeCase(name: string): string {
    return name.replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2').replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().replace(/[^a-z0-9]+/g, '_');
}

/** A type the rule does not read: a number, a boolean, a time, or a list of one of them, so that a count of tokens is not taken for a secret. */
const NOT_A_SECRET_TYPE = /^(smallint|integer|bigint|real|double precision|numeric|boolean|date|time|timestamp|interval)\b/;

/** A column the rule reaches: a secret's word in its name, and a type a secret can be kept in. */
function reaches(name: string, sqlType: string): boolean {
    return SECRET_WORD.test(snakeCase(name)) && !NOT_A_SECRET_TYPE.test(sqlType);
}

/** A column that would hold a secret in clear: the rule reaches it, and no `_hash`, or `_hashes` for several, at its end. */
function namesASecretInClear(name: string, sqlType = 'text'): boolean {
    return reaches(name, sqlType) && !/_hash(es)?$/.test(snakeCase(name));
}

/**
 * Columns the rule reaches that hold no secret a client is given, each with why. An entry the rule does
 * not reach is red, so the list cannot outlive the column.
 */
const NOT_A_CLIENT_SECRET: Record<string, string> = {};

test('a column whose name says it holds a secret holds its hash, save the ones listed with why', () => {
    const reached: string[] = [];
    const inClear: string[] = [];
    for (const value of Object.values(schema)) {
        if (!value || !is(value, PgTable)) continue;
        const cfg = getTableConfig(value);
        for (const c of cfg.columns) {
            const id = `${cfg.name}.${c.name}`;
            if (reaches(c.name, c.getSQLType())) reached.push(id);
            if (namesASecretInClear(c.name, c.getSQLType()) && !(id in NOT_A_CLIENT_SECRET)) inClear.push(id);
        }
    }
    assert.deepEqual(inClear, [], 'a secret is stored as its hash, in a column named *_hash; a column that is no secret is listed with why');
    assert.deepEqual(Object.keys(NOT_A_CLIENT_SECRET).filter((id) => !reached.includes(id)), [], 'the rule reaches no such column any more: delete the entry');
    // The rule reaches the hashes it lets through, so its silence above is not blindness.
    for (const id of ['api_keys.token_hash', 'authentication_sessions.token_hash']) {
        assert.ok(reached.includes(id), `the rule does not reach ${id}`);
    }
});

test('the rule reads a name by its words, in either number and either case, and a column by its type: no letter follows a secret\'s word, and a hash lets it through as the last word alone', () => {
    // @lesson -- red with each word read in the singular and between underscores only: `api_keys`, `secrets`, `oauth_credentials`,
    // `refresh_tokens`, `refreshToken`, `apiKey`, `passPhrase`, `pass_phrase` and `APITOKEN` passed; so did a rule that read no
    // `passwd`, `passphrase` or `apikey`, `bearer` in the singular alone, or a hash anywhere in the name.
    // Each word the rule lists, with its plural where it reads one: passwd has none, and capability the singular alone, since
    // `capabilities` is a map of what a caller may do.
    const words: Array<[word: string, plural?: string]> = [
        ['token', 'tokens'], ['secret', 'secrets'], ['password', 'passwords'], ['passwd'], ['passphrase', 'passphrases'],
        ['api_key', 'api_keys'], ['apikey', 'apikeys'], ['bearer', 'bearers'], ['credential', 'credentials'], ['capability'],
    ];
    for (const [word, plural] of words) {
        for (const name of plural === undefined ? [word] : [word, plural]) {
            for (const written of [name, `client_${name}`, `${name}_blob`, `${name}2`]) assert.ok(namesASecretInClear(written), written);
        }
    }
    for (const name of ['passwds', 'capabilities']) assert.ok(!reaches(name, 'text'), `${name}: the rule reads no plural of passwd or capability`);
    // A capital starts a word, and so does the last capital of a run that a lowercase letter follows, so a secret's word
    // another word follows in camel case is a word of its own. A word of two is read with its underscore or without; and
    // a name run together, as one in capitals with no separator reads, meets the word it ends with.
    for (const name of ['tokenValue', 'apiKeyAdmin', 'TOKENValue', 'pass_word', 'passWord', 'pass_phrase', 'passPhrase', 'pass_phrases', 'APITOKEN', 'apitokens',
        'REFRESHTOKEN', 'clientsecret', 'refresh_token', 'client_secret', 'admin_api_key', 'api_key_admin', 'oauth_credentials', 'refresh_tokens', 'refreshToken',
        'apiKey', 'clientSecret', 'APIKey', 'APIToken', 'clientAPISecret', 'API_KEY', 'oauth2token']) {
        assert.ok(namesASecretInClear(name), name);
    }
    for (const name of ['token_hash', 'refresh_token_hash', 'api_key_admin_hash', 'capability_hash', 'refresh_token_hashes', 'refreshTokenHash']) {
        assert.ok(!namesASecretInClear(name), name);
    }
    // Before the secret's word, inside the name, or joined to another word, a hash says nothing of what the column holds.
    for (const name of ['hashed_token', 'token_hash_input', 'token_nohash']) assert.ok(namesASecretInClear(name), name);
    for (const name of ['hashed_key', 'key_id', 'public_id', 'secretary', 'bearing', 'tokenizer', 'passwordless']) {
        assert.ok(!reaches(name, 'text'), name);
    }
    // A count of tokens, a fencing counter, a flag or an instant holds no secret, whatever its name says.
    const typed: Array<[string, string, boolean]> = [
        ['input_tokens', 'integer', false], ['token', 'bigint', false], ['secret_rotated', 'boolean', false], ['token_expires_at', 'timestamp with time zone', false],
        ['tokens', 'jsonb', true], ['refresh_tokens', 'text[]', true], ['lease_token', 'uuid', true], ['secret', 'bytea', true],
    ];
    for (const [name, sqlType, reached] of typed) assert.equal(reaches(name, sqlType), reached, `${name} ${sqlType}`);
});
