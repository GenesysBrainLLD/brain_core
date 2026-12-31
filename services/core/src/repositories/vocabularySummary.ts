// What a reader's view of a project's clear vocabulary carries to question.mask (packages/masker-wire, VocabularySummary), in one
// statement on one snapshot: the parts of the counts the view sums that the database holds, with their generations; the entries and the
// ids their units show, the counts summed over the parts, in three lists -- the phrases' entries, those of one word first; the typed records'
// keys', those of a value first, in a room of their own and in what the phrases leave of theirs, so that neither pushes the other out; the ids
// --, each the most shown first, then by code unit, and cut at VOCABULARY_MOST_ENTRIES, vocabularyKeysRoom and VOCABULARY_MOST_IDS; beside the
// ids a letter each, the registry's type of every name among them, by which a rare name's tag is asked as a common one's is; and the
// name identities the registry knows whose ids the view's units name, born of parts or whole, the VOCABULARY_NAMES_FIRST it names most, with
// their words: the first names among its letters. An entry and an id are ASCII of one length each, so the order of code units is the bytes' (COLLATE "C"). vocabularyStore.test.ts and
// viewVocabulary.test.ts hold it to the suites' oracle, summaryOf (packages/gbtag/src/testing/summary.ts), over the view's units, each unit
// decided by the kernel's read rule.

import { and, desc, eq, isNotNull, lt, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import {
    VOCABULARY_ENTRY_LENGTH, VOCABULARY_KEY_ENTRY, VOCABULARY_MOST_ENTRIES, VOCABULARY_MOST_IDS, VOCABULARY_NAMES_FIRST, VOCABULARY_NAME_LETTERS, VOCABULARY_NO_NAME,
    vocabularyKeysRoom,
} from '../../../../packages/gbtag/src/index.ts';
import type { VocabularySummary } from '../../../../packages/masker-wire/src/index.ts';
import { entityIdentity, vocabularyCounts, vocabularyParts } from '../schema/index.ts';
import { failureCode } from './postgresError.ts';
import type { VocabularyPart } from './readRule.ts';
import { knownOfRow } from './sealedIngestFacts.ts';
import { VocabularySummaryFailure } from './statementFailures.ts';

/** A part of a view the database holds, and its generation as the statement read it (int8, as text). */
export type HeldPart = VocabularyPart & { readonly generation: string };

/** A name identity of the view, as question.mask is handed it: its id and the registry's saved type. */
export type ViewIdentity = { readonly id: string; readonly type: 'PERSON' | 'ORGANIZATION' | 'LOCATION'; readonly words?: readonly string[] };

/** What the statement read for a view: its parts held, its summary, its known identities. */
export type ViewVocabulary = { readonly parts: readonly HeldPart[]; readonly summary: VocabularySummary; readonly known: readonly ViewIdentity[] };

/** The step between two places of the entries' order: more than any entry's count, int4s summed over a view's parts. */
const PLACE_STEP = 2 ** 48;

type Row = {
    parts: Array<[VocabularyPart['kind'], string, string, string, string]>;
    entries: string[];
    keys: string[];
    ids: string[];
    types: string;
    known: Array<[string, ViewIdentity['type'], string[]]>;
};

/** The letter of a name's type, a column of a statement; that of no name where it is null. */
const letterOf = (type: SQLWrapper): SQL => sql`CASE ${type} ${sql.join(Object.entries(VOCABULARY_NAME_LETTERS).map(([name, letter]) =>
    sql`WHEN ${sql.raw(`'${name}'`)} THEN ${sql.raw(`'${letter}'`)}`), sql` `)} ELSE ${sql.raw(`'${VOCABULARY_NO_NAME}'`)} END`;

/**
 * The view of `parts` in the project: their summed counts' phrases' entries above zero, one-word first, then the most shown, then by code
 * unit; their keys' entries, those of a value first, then so; their ids, the most shown, then by code unit, each with its letter; the registry's
 * names among those ids, the most shown, then by code unit, to their bound; the parts held, with their generations.
 */
export async function readViewVocabulary(db: Executor, projectId: string, parts: readonly VocabularyPart[]): Promise<ViewVocabulary> {
    const column = (pick: (part: VocabularyPart) => string) => sql`pg_catalog.unnest(${sql.param(parts.map(pick))}::pg_catalog.text[])`;
    const asked = sql`ROWS FROM (${column((p) => p.kind)}, ${column((p) => p.spaceId)}, ${column((p) => p.ownerKind)}, ${column((p) => p.ownerId)})
        AS asked (kind, space_id, owner_kind, owner_id)`;
    const held = db.$with('held').as(db.select({
        kind: vocabularyParts.kind, spaceId: vocabularyParts.spaceId, ownerKind: vocabularyParts.ownerKind, ownerId: vocabularyParts.ownerId,
        generation: sql<string>`${vocabularyParts.generation}::pg_catalog.text`.as('generation'),
    }).from(vocabularyParts).innerJoin(asked, and(eq(vocabularyParts.projectId, projectId), sql`${vocabularyParts.kind} = asked.kind`,
        sql`${vocabularyParts.spaceId} = asked.space_id`, sql`${vocabularyParts.ownerKind} = asked.owner_kind`, sql`${vocabularyParts.ownerId} = asked.owner_id`)));
    // Which list a value is of, read once each: a one-word phrase's entry 0, a longer one's 1, a key's of a value 2, a key's of none 3, an id 4.
    const list = sql<number>`CASE WHEN pg_catalog.length(${vocabularyCounts.value}) <> ${sql.raw(`${VOCABULARY_ENTRY_LENGTH}`)} THEN 4
        WHEN ${vocabularyCounts.value} COLLATE "C" < '2' THEN 0 WHEN ${vocabularyCounts.value} !~ ${sql.raw(`'${VOCABULARY_KEY_ENTRY}'`)} THEN 1
        WHEN ${vocabularyCounts.value} COLLATE "C" < '3' THEN 2 ELSE 3 END`;
    const summed = db.$with('summed').as(db.select({ value: vocabularyCounts.value, units: sql<number>`pg_catalog.sum(${vocabularyCounts.units})`.as('units'), list: list.as('list') })
        .from(vocabularyCounts).innerJoin(held, and(eq(vocabularyCounts.projectId, projectId), eq(vocabularyCounts.kind, held.kind), eq(vocabularyCounts.spaceId, held.spaceId),
            eq(vocabularyCounts.ownerKind, held.ownerKind), eq(vocabularyCounts.ownerId, held.ownerId)))
        .groupBy(vocabularyCounts.value));
    const byCodeUnit = sql`${summed.value} COLLATE "C"`;
    // An entry's list and its count in one number, sorted in less time than the two: a one-word phrase's, then a longer one's; a key's of a value, then
    // one's of none; each the most shown first. The keys' cut is read off the phrases' count, VOCABULARY_MOST_ENTRIES of them at most.
    const rank = sql<string>`(${summed.list} * ${sql.raw(`${PLACE_STEP}`)} - ${summed.units})`;
    const ranked = (of: SQL) => db.select({ value: summed.value, rank: rank.as('rank') }).from(summed).where(of).orderBy(rank, byCodeUnit);
    const entries = ranked(lt(summed.list, 2)).limit(VOCABULARY_MOST_ENTRIES).as('e');
    const keysRoom = sql`(SELECT ${sql.raw(`${vocabularyKeysRoom(0)}`)} - least(pg_catalog.count(*), ${sql.raw(`${VOCABULARY_MOST_ENTRIES}`)}) FROM summed p WHERE p.list < 2)`;
    const keys = sql`(${ranked(sql`${summed.list} IN (2, 3)`)} LIMIT ${keysRoom}) y`;
    // The ids with the registry's type of each that is a name's, read once for their letters and for the names: the names' words are read of those handed
    // alone. Whatever the mark of a name born of its parts, and cut by the view's own counts as its ids are, a tie by id: the mark and the registry's
    // first claim are any write's, one in a Space the reader may not read too, and the view's names would move with them.
    const named = db.$with('named').as(db.select({ id: sql<string>`${summed.value}`.as('id'), units: sql<number>`${summed.units}`.as('shown'), type: entityIdentity.entityType }).from(summed)
        .leftJoin(entityIdentity, and(eq(entityIdentity.projectId, projectId), eq(entityIdentity.entityId, summed.value), eq(entityIdentity.entityClass, 'name'))).where(eq(summed.list, 4)));
    const mostShown = [desc(named.units), sql`${named.id} COLLATE "C"`];
    const ids = db.$with('ids').as(db.select({ id: named.id, units: named.units, type: named.type }).from(named).orderBy(...mostShown).limit(VOCABULARY_MOST_IDS));
    const first = db.select({ id: named.id, units: named.units }).from(named).where(isNotNull(named.type)).orderBy(...mostShown).limit(VOCABULARY_NAMES_FIRST).as('f');
    const known = db.select({ id: entityIdentity.entityId, type: entityIdentity.entityType, words: entityIdentity.wordKeys, units: first.units }).from(first)
        .innerJoin(entityIdentity, and(eq(entityIdentity.projectId, projectId), eq(entityIdentity.entityId, first.id))).as('k');
    // Each list aggregated in the order its subquery cut it by, written again: a subquery's order is no aggregate's.
    let rows: Row[];
    try {
        rows = await db.with(held, summed, named, ids).select({
            parts: sql<Row['parts']>`(SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(h.kind, h.space_id, h.owner_kind, h.owner_id, h.generation)
                ORDER BY h.kind, h.space_id, h.owner_kind, h.owner_id), '[]'::pg_catalog.jsonb) FROM held h)`,
            entries: sql<string[]>`(SELECT coalesce(pg_catalog.array_agg(e.value ORDER BY e.rank, e.value COLLATE "C"), '{}'::pg_catalog.text[]) FROM ${entries})`,
            keys: sql<string[]>`(SELECT coalesce(pg_catalog.array_agg(y.value ORDER BY y.rank, y.value COLLATE "C"), '{}'::pg_catalog.text[]) FROM ${keys})`,
            ids: sql<string[]>`(SELECT coalesce(pg_catalog.array_agg(i.id ORDER BY i.shown DESC, i.id COLLATE "C"), '{}'::pg_catalog.text[]) FROM ${ids} AS i)`,
            types: sql<string>`(SELECT coalesce(pg_catalog.string_agg(${letterOf(sql`i.entity_type`)}, '' ORDER BY i.shown DESC, i.id COLLATE "C"), '') FROM ${ids} AS i)`,
            known: sql<Row['known']>`(SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(k.entity_id, k.entity_type, k.word_keys)
                ORDER BY k.shown DESC, k.entity_id COLLATE "C"), '[]'::pg_catalog.jsonb) FROM ${known})`,
        }).from(sql`(SELECT 1) AS one`) as Row[];
    } catch (error) {
        throw new VocabularySummaryFailure(failureCode(error));
    }
    const [row] = rows;
    return {
        parts: (row?.parts ?? []).map(([kind, spaceId, ownerKind, ownerId, generation]) => ({ kind, spaceId, ownerKind, ownerId, generation })),
        summary: { entries: row?.entries ?? [], keys: row?.keys ?? [], ids: row?.ids ?? [], types: row?.types ?? '' },
        known: (row?.known ?? []).map(knownOfRow),
    };
}
