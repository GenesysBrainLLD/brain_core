// How a type's rows write their units' key already, read in a typed write's first statement and handed with the write's contract to the masking,
// which writes a key by them (services/masker/src/pipeline/recordKeys.ts). The project's rows, whoever reads them: a unit's key is one in
// every Space, and no reader is handed one. Their distinct forms of words walked by memories_unit_words_idx, one probe each, then the rows of
// those that hold an identity's tag, which that index reads as a place: WRITTEN_KEYS_BOUND of each, in the index's order, and one more, which
// says that the walk, or the rows, were not told to the end. Read with the version, in no statement more. And whether a type's rows hold
// a key as a record would write it: what a document's record is keyed by where its text writes marks around a reference (keysHeld).

import { and, eq, isNotNull, sql, type SQL } from 'drizzle-orm';
import { QueryBuilder } from 'drizzle-orm/pg-core';
import { KEY_VALUES_MOST, type TypedKey } from '../../../../packages/masker-wire/src/index.ts';
import type { Executor } from '../../../../packages/db/src/index.ts';
import type { TypeContract } from '../catalog/typeContract.ts';
import { IDENTITY_TAG_ANYWHERE } from '../schema/columns.ts';
import { memories, recordTypes } from '../schema/index.ts';

/** The forms of words of a type's keys that a write is told, and the rows of those that hold a tag: however many keys stand under a tag, one form. */
export const WRITTEN_KEYS_BOUND = 2_048;

/** A key's values as a row stores them, by their fields' names. */
export type WrittenKey = Readonly<Record<string, unknown>>;
/** The keys of a type's rows, each once, and what of them was not told to the end, as the masking is told it (TypedKey). */
export type WrittenKeys = { readonly keys: readonly WrittenKey[]; readonly cut: Exclude<TypedKey['cut'], undefined> | null };

const ANY_TAG = sql.raw(`'${IDENTITY_TAG_ANYWHERE}'`);
/** A word that writes itself what the index puts in a tag's place: its form is that of keys that hold a tag, and the walk may meet it for them. */
const A_PLACE = sql.raw(`'lax $.*[*] ? (@ like_regex "\\\\[\\\\]")'`);

/**
 * A key's words with each identity tag in them a place, digested as memories_unit_words_idx holds them, the pattern written as the index
 * writes it: what finds the statements of a key that names no identity, whose form (storeReads.ts, unitFormOf) has these words.
 */
export const unitWords = (key: SQL) => sql<string>`pg_catalog.md5(pg_catalog.regexp_replace(((${key}) -> 2)::pg_catalog.text, ${ANY_TAG}, '[]', 'g'))`;

/** A builder of statements with no client of its own: what writtenKeys reads, in the statement that holds it. */
const STATEMENT = new QueryBuilder();

/** The keys of the rows of the type that `type`, an alias of core.record_types, names, read to `bound` forms of words and as many rows under a tag: a WrittenKeys. */
export function writtenKeys(type: string, bound = WRITTEN_KEYS_BOUND): SQL {
    const of = sql.raw(type);
    const most = sql`${bound}::pg_catalog.int4`;
    // The rows whose words stand so beside those of `w`; every row of the type with none asked.
    const rows = (asked?: SQL) => STATEMENT.select({ words: unitWords(sql`${memories.unitKey}`).as('words'), key: sql`${memories.unitKey} -> 2`.as('key') }).from(memories)
        .where(and(sql`${memories.projectId} = ${of}.project_id`, sql`${memories.typeId} = ${of}.type_id`, isNotNull(memories.unitKey),
            asked === undefined ? undefined : sql`${unitWords(sql`${memories.unitKey}`)} ${asked}`));
    const next = (asked?: SQL) => rows(asked).orderBy(sql`1`).limit(1);
    const holdsATag = sql`w.key::pg_catalog.text ~ ${ANY_TAG}`;
    return sql`(WITH RECURSIVE w AS (
            SELECT first.words, first.key, 1 AS n FROM ${next()} AS first
            UNION ALL
            SELECT next.words, next.key, w.n + 1 FROM w CROSS JOIN LATERAL ${next(sql`> w.words`)} AS next WHERE w.n <= ${most}),
        tagged AS (SELECT held.key FROM w CROSS JOIN LATERAL ${rows(sql`= w.words`)} AS held WHERE ${holdsATag} LIMIT ${most} + 1)
        SELECT pg_catalog.jsonb_build_object('keys', coalesce(pg_catalog.jsonb_agg(DISTINCT k.key), '[]'::pg_catalog.jsonb),
            'cut', CASE WHEN (SELECT pg_catalog.max(w.n) FROM w) > ${most} THEN 'words' WHEN (SELECT pg_catalog.count(*) FROM tagged) > ${most}
                OR EXISTS (SELECT FROM w WHERE pg_catalog.jsonb_path_exists(w.key, ${A_PLACE})) THEN 'tags' END)
        FROM (SELECT w.key FROM w WHERE NOT ${holdsATag} UNION ALL SELECT tagged.key FROM tagged) AS k)`;
}

/** A unit's key as a record would have it, [its type's name, its participants, its fields' values], and the version of the type it is of. */
export type KeyAsked = { readonly key: readonly [string, readonly string[], Readonly<Record<string, unknown>>]; readonly version: number };

/**
 * Of each key asked, whether a row of its type in the project writes its words so, each identity in them a place: whoever reads the row, since a unit's key is one in
 * every Space, and the answer is handed to no reader. One statement, one probe of memories_unit_words_idx a key.
 */
export async function keysHeld(db: Executor, projectId: string, asked: readonly KeyAsked[]): Promise<readonly boolean[]> {
    if (asked.length === 0) return [];
    const wanted = sql`(SELECT a.n, a.of -> 'key' AS key, a.of ->> 'version' AS version FROM pg_catalog.jsonb_array_elements(${JSON.stringify(asked)}::pg_catalog.jsonb) WITH ORDINALITY AS a (of, n)) AS a`;
    const rows = await db.select({
        held: sql<boolean>`EXISTS (${db.select({ one: sql`1` }).from(memories).where(and(sql`${memories.projectId} = ${recordTypes.projectId}`, sql`${memories.typeId} = ${recordTypes.typeId}`,
            isNotNull(memories.unitKey), sql`${unitWords(sql`${memories.unitKey}`)} = ${unitWords(sql`a.key`)}`))})`,
    }).from(wanted).leftJoin(recordTypes, and(eq(recordTypes.projectId, projectId), sql`${recordTypes.typeName} = a.key ->> 0`, sql`${recordTypes.version} = a.version::pg_catalog.int4`)).orderBy(sql`a.n`);
    return rows.map((row) => row.held);
}

const textsOf = (value: unknown): readonly string[] => (typeof value === 'string' ? [value] : Array.isArray(value) ? value.filter((item) => typeof item === 'string') : []);

/**
 * The fields of a type's key that a write's masking writes one way, each with the values its rows store: those its unit's key names and its
 * reference, but for a day's and its period's words, which a key holds as the days they name. Of a field past KEY_VALUES_MOST values, a list's
 * items, the first of them, any other not told; nor is what a row states and its unit's key leaves out (records.ts, unitKeyOf): beside its
 * reference, each field but its subject's, and of a subject of several groups, those of the others.
 */
export function keyOf(type: TypeContract, { keys, cut }: WrittenKeys): readonly TypedKey[] {
    const within = type.period !== null && 'within' in type.period ? type.period.within : null;
    const leftOut = (field: string) => keys.some((key) => key[field] === undefined && (type.subject.flat().includes(field) || (type.reference !== null && key[type.reference] !== undefined)));
    const dayless = new Set(type.fields.filter((field) => field.type !== 'date' && field.name !== within).map((field) => field.name));
    return [...new Set([...type.unitKey, ...(type.reference === null ? [] : [type.reference])])].filter((name) => dayless.has(name))
        .map((field): TypedKey => {
            const values = [...new Set(keys.flatMap((key) => textsOf(key[field])))];
            const untold = values.length > KEY_VALUES_MOST || leftOut(field) ? 'words' : cut;
            return { field, stored: values.slice(0, KEY_VALUES_MOST), ...(untold === null ? {} : { cut: untold }) };
        });
}
