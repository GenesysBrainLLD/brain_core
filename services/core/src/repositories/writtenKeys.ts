// How a type's rows write their units' key already, read in a typed write's first statement and handed with the write's contract to the masking,
// which writes each value of the key as they do (services/masker/src/pipeline/recordKeys.ts). The project's rows, whoever reads them: a
// unit's key is one in every Space, and no reader is handed one. Their distinct words walked by memories_unit_words_idx, one probe each, then
// the rows of those that hold an identity's tag, which that index reads as a place; WRITTEN_KEYS_BOUND of each at most, in the index's order.
// Read with the version, in no statement more; what no row told, past the bound or written since, the masking reads for itself.

import { and, isNotNull, sql, type SQL } from 'drizzle-orm';
import { QueryBuilder } from 'drizzle-orm/pg-core';
import { KEY_VALUES_MOST, type TypedKey } from '../../../../packages/masker-wire/src/index.ts';
import type { TypeContract } from '../catalog/typeContract.ts';
import { IDENTITY_TAG_ANYWHERE } from '../schema/columns.ts';
import { memories } from '../schema/index.ts';

/** The most distinct keys of a type a write reads, and the most rows of those that hold a tag. */
export const WRITTEN_KEYS_BOUND = 2_048;

/** A key's values as a row stores them, by their fields' names. */
export type WrittenKey = Readonly<Record<string, unknown>>;

const ANY_TAG = sql.raw(`'${IDENTITY_TAG_ANYWHERE}'`);

/**
 * A key's words with each identity tag in them a place, digested as memories_unit_words_idx holds them, the pattern written as the index
 * writes it: what finds the statements of a key that names no identity, whose form (storeReads.ts, unitFormOf) has these words.
 */
export const unitWords = (key: SQL) => sql<string>`pg_catalog.md5(pg_catalog.regexp_replace(((${key}) -> 2)::pg_catalog.text, ${ANY_TAG}, '[]', 'g'))`;

/** A builder of statements with no client of its own: what writtenKeys reads, in the statement that holds it. */
const STATEMENT = new QueryBuilder();

/** The distinct keys of the rows of the type that `type`, an alias of core.record_types, names, `bound` of each at most: a list of WrittenKey. */
export function writtenKeys(type: string, bound = WRITTEN_KEYS_BOUND): SQL {
    const of = sql.raw(type);
    // The rows whose words stand so beside those of `w`; every row of the type with none asked.
    const rows = (asked?: SQL) => STATEMENT.select({ words: unitWords(sql`${memories.unitKey}`).as('words'), key: sql`${memories.unitKey} -> 2`.as('key') }).from(memories)
        .where(and(sql`${memories.projectId} = ${of}.project_id`, sql`${memories.typeId} = ${of}.type_id`, isNotNull(memories.unitKey),
            asked === undefined ? undefined : sql`${unitWords(sql`${memories.unitKey}`)} ${asked}`));
    const next = (asked?: SQL) => rows(asked).orderBy(sql`1`).limit(1);
    const holdsATag = sql`w.key::pg_catalog.text ~ ${ANY_TAG}`;
    return sql`(WITH RECURSIVE w AS (
            SELECT first.words, first.key, 1 AS n FROM ${next()} AS first
            UNION ALL
            SELECT next.words, next.key, w.n + 1 FROM w CROSS JOIN LATERAL ${next(sql`> w.words`)} AS next WHERE w.n < ${bound}::pg_catalog.int4)
        SELECT coalesce(pg_catalog.jsonb_agg(DISTINCT k.key), '[]'::pg_catalog.jsonb) FROM (
            SELECT w.key FROM w WHERE NOT ${holdsATag}
            UNION ALL
            (SELECT held.key FROM w CROSS JOIN LATERAL ${rows(sql`= w.words`)} AS held WHERE ${holdsATag} LIMIT ${bound}::pg_catalog.int4)) AS k)`;
}

const textsOf = (value: unknown): readonly string[] => (typeof value === 'string' ? [value] : Array.isArray(value) ? value.filter((item) => typeof item === 'string') : []);

/**
 * The fields of a type's key that a write's masking writes one way, each with the values its rows store: those its unit's key names and its
 * reference, but for a day's and its period's words, which a key holds as the days they name.
 */
export function keyOf(type: TypeContract, written: readonly WrittenKey[]): readonly TypedKey[] {
    const within = type.period !== null && 'within' in type.period ? type.period.within : null;
    const dayless = new Set(type.fields.filter((field) => field.type !== 'date' && field.name !== within).map((field) => field.name));
    return [...new Set([...type.unitKey, ...(type.reference === null ? [] : [type.reference])])].filter((name) => dayless.has(name))
        .map((field) => ({ field, stored: [...new Set(written.flatMap((key) => textsOf(key[field])))].slice(0, KEY_VALUES_MOST) }));
}
