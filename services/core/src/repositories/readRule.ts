// The read rule, written once as SQL for every store a reader reads: the kernel's decideMemoryRead (packages/kernel-authorization/src/
// memoryRead.ts) evaluated where the rows are, over the facts a row carries -- its project, its Space, its writer's namespace, its
// publication to its Space and the row the publication names, and, where the store keeps tombstones, its deletion. An authorization rule
// has one copy, the kernel's; this second evaluation, made only where the rows are, is held to the first: storeReadRule.test.ts and the
// suites its head names hold every store's read to the kernel, and every read that uses it decides each row it returns again with the
// kernel. It names no table: a store's facts are handed to it as its columns (`ReadFactColumns`), written beside the statements that read
// the store (storeReads.ts), where the codemap reads them. A record is read by its own row's facts; a document by its own row's, its id
// the one its publication names; a passage, a table line and a form a document writes as one by their document's. Every read under the
// rule runs `checkNames` over every name it binds, before it binds one, and answers `InvalidCandidateQuery`: one copy of the check, here.

import { SQL, and, eq, isNull, or, sql, type SQLWrapper } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import {
    clearsPublished,
    ownSpacesOf,
    publishedSpacesOf,
    readerNamespace,
    type MemoryReader,
    type MemoryReadScope,
} from '../../../../packages/kernel-authorization/src/index.ts';
import { holdsUnstorableCharacter } from '../ingest/contract.ts';
import type { DOCUMENT_SOURCES } from '../schema/core-hierarchy.ts';
import { InvalidCandidateQuery } from './statementFailures.ts';
import { anyOf } from './listParameter.ts';

/**
 * The facts the rule reads, as a store's columns: the kernel's StoredMemoryReadFacts where the rows are. A column, or the SQL that names
 * one where no table symbol does: a Space's partition of the passages' words, read by its name (passageSearch.ts).
 */
type FactColumn = AnyPgColumn | SQL;
export type ReadFactColumns = {
    readonly projectId: FactColumn;
    readonly clusterId: FactColumn;
    readonly ownerKind: FactColumn;
    readonly ownerId: FactColumn;
    readonly spacePublication: FactColumn;
    /** The row's id: the one a publication names. */
    readonly id: FactColumn;
    /** The tombstones of a store that keeps them (core.memories); a store that deletes its rows has none. */
    readonly deletedAt?: FactColumn;
    readonly deletionClaim?: FactColumn;
    /** Its version withheld by a change of the masking profile (core.documents.withheld_at), where the store keeps it: read as a tombstone. */
    readonly withheldAt?: FactColumn;
    /** What its write is, its version's (core.documents.source) or its copy: what a read's `source` narrows to; a store of none is refused one. */
    readonly source?: FactColumn;
};

/**
 * What a reader narrows its read to, beside the rule: the writers whose rows it reads -- `mine`, its own rows as the rule reads them, or apps
 * by id, each app's own namespace's -- and what their writes are. Each only narrows, in the statement the read already makes.
 */
export type ReadFilters = { readonly writers?: readonly string[]; readonly source?: typeof DOCUMENT_SOURCES[number] };

/** A filter's writer that is the reader itself. */
export const MINE = 'mine';

/** A read's filters as a request names them, the wire's grammars already held (masker-wire, isWriters and isSource): none it names none of. */
export function filtersOf(asked: { readonly writers: readonly string[] | null; readonly source: string | null }): ReadFilters {
    return { ...(asked.writers === null ? {} : { writers: asked.writers }), ...(asked.source === null ? {} : { source: asked.source as typeof DOCUMENT_SOURCES[number] }) };
}

/** A name a read binds: refused before it is bound when it is not a string a column can hold. */
export function checkNames(names: readonly unknown[]): void {
    // A name that is not a string is refused before it is bound: a hole in a list, which the type
    // checker cannot see, spreads into undefined here and would reach the statement.
    if (names.some((name) => typeof name !== 'string')) throw new InvalidCandidateQuery('a name is missing');
    // The driver writes an unpaired surrogate as U+FFFD and Postgres refuses a NUL, so the
    // statement would compare another name than the one given, or fail: for the reader and the
    // scope, another than the kernel compares; for the embedding space, another than each row's.
    if ((names as string[]).some(holdsUnstorableCharacter)) {
        throw new InvalidCandidateQuery('a name holds a character a column cannot store');
    }
}

/** The names the rule binds (`readRuleConditions`): the reader's namespace, the project, the Spaces, a filter's apps and source. Spread, so a hole is read. */
export function ruleNames(reader: MemoryReader, scope: MemoryReadScope, filters: ReadFilters = {}): unknown[] {
    return [readerNamespace(reader).id, scope.projectId, ...scope.clusterIds, ...(filters.writers ?? []), ...(filters.source === undefined ? [] : [filters.source])];
}

/** `column = value`: Drizzle's eq, which binds the value as a column's own where the fact is a column, and as text where it is SQL. */
function equals(column: FactColumn, value: string): SQL {
    return column instanceof SQL ? eq(column, value) : eq(column, value);
}

/** `column = value`, the value bound (equals) or one the statement reads: another row's column, or an expression. */
function sameAs(column: FactColumn, value: string | SQLWrapper): SQL {
    return typeof value === 'string' ? equals(column, value) : sql`${column} = ${value}`;
}

// A character outside the Basic Multilingual Plane: two UTF-16 code units in JavaScript, one
// character to Postgres.
const ASTRAL = '[\\U00010000-\\U0010FFFF]';

/**
 * The kernel's rule for an id of a publication (packages/kernel-authorization/src/memoryRead.ts, publicationId): 1 to 1500
 * UTF-16 code units, which is how zod's v3 form counts a string's length, and no '/'. Evaluated on the
 * row's own column, which the publication must name; a column, never a template that holds one.
 */
function publicationId(column: FactColumn) {
    return sql`(${column} <> '' AND strpos(${column}, '/') = 0
        AND char_length(${column}) + regexp_count(${column}, ${ASTRAL}) <= 1500)`;
}

/** The reader's own rows: the namespace's kind and its id, both (packages/kernel-authorization/src/memoryRead.ts, ownedBy). */
export function ownRows(row: ReadFactColumns, reader: MemoryReader): SQL | undefined {
    const namespace = readerNamespace(reader);
    return ofNamespace(row, namespace.kind, namespace.id);
}

/** The rows of the namespace of `kind` and `id`, both, bound or read by the statement (the kernel's ownedBy). */
function ofNamespace(row: ReadFactColumns, kind: string | SQLWrapper, id: string | SQLWrapper): SQL {
    return and(sameAs(row.ownerKind, kind), sameAs(row.ownerId, id))!;
}

/** The rows of the Spaces of `spaceIds`: a list bound as one (anyOf), or an array the statement reads. */
function inSpaces(row: ReadFactColumns, spaceIds: readonly string[] | SQLWrapper): SQL {
    return Array.isArray(spaceIds) ? anyOf(row.clusterId, spaceIds as readonly string[]) : sql`${row.clusterId} = ANY(${spaceIds as SQLWrapper})`;
}

/** The rows published to their own Space among the Spaces of `spaceIds` (inSpaces, publishedInItsSpace). */
function publishedTo(row: ReadFactColumns, spaceIds: readonly string[] | SQLWrapper): SQL {
    return and(inSpaces(row, spaceIds), publishedInItsSpace(row))!;
}

/**
 * The reader's own rows in the Spaces of `spaceIds` where it reads them (W, the kernel's ownSpacesOf): none where W is empty, every
 * Space's where W is the whole read, so that a person's statement keeps one text whatever the Spaces, as a key's whose write cone covers
 * the read, and otherwise those of W alone, bound as one list.
 */
function ownIn(row: ReadFactColumns, reader: MemoryReader, spaceIds: readonly string[]): SQL | undefined {
    const own = ownSpacesOf(reader, spaceIds);
    if (own.length === 0) return undefined;
    return own.length === spaceIds.length ? ownRows(row, reader) : and(inSpaces(row, own), ownRows(row, reader));
}

/**
 * The clear's predicate: a row is the clear's where the reader reads it as its own (ownIn), or where every published row it reads may be
 * rendered in clear (the kernel's clearsPublished) -- no condition then, for a person, an end user's request, a key of no read cone or
 * one given `on_request`. The kernel's readInClear is its twin, which every statement that builds clear material holds its rows to.
 */
export function clearRows(row: ReadFactColumns, reader: MemoryReader, spaceIds: readonly string[]): SQL | undefined {
    return clearsPublished(reader) ? undefined : ownIn(row, reader, spaceIds) ?? sql`false`;
}

/** The clear's predicate as the column the rows of a statement that builds clear material carry: true where it is no condition. */
export function clearColumn(row: ReadFactColumns, reader: MemoryReader, spaceIds: readonly string[]): SQL<boolean> {
    return sql<boolean>`(${clearRows(row, reader, spaceIds) ?? sql`true`})`;
}

/** A reader as its statement reads it, each fact SQL: a subject's namespace; a key's, its two cones and its read's level, as delegatedNamespace makes them. */
export type ReaderColumns =
    | { readonly kind: 'subject'; readonly subject: SQLWrapper }
    | {
        readonly kind: 'key'; readonly ownerKind: SQLWrapper; readonly ownerId: SQLWrapper; readonly spaceIds: SQLWrapper; readonly readSpaceIds: SQLWrapper;
        readonly readClear: SQLWrapper;
    };

/**
 * The rows a reader its statement reads reads in clear, each in its own Space (the kernel's decideMemoryRead, readInClear), by the rule's own arms:
 * a subject's, of a namespace, its own and every published row; a key's own in its write cone, and what is published in its read cone where it is
 * an app's given on_request -- an end user's request, or a cone of no Space, reading no published row.
 */
export function clearReadBy(row: ReadFactColumns, reader: ReaderColumns): SQL {
    if (reader.kind === 'subject') return and(sql`${reader.subject} <> ''`, or(ofNamespace(row, 'subject', reader.subject), publishedInItsSpace(row)))!;
    return or(and(ofNamespace(row, reader.ownerKind, reader.ownerId), inSpaces(row, reader.spaceIds)),
        and(sql`${reader.ownerKind} = 'app'`, sql`${reader.readClear} = 'on_request'`, publishedTo(row, reader.readSpaceIds)))!;
}

/**
 * The publication of a row to its own Space, as `decideMemoryRead` parses it with the kernel's strict schema: exactly its seven keys,
 * the version JavaScript reads as 1, the audience, the four ids naming this row's project, Space, owner and own id under the id rule,
 * and the digest's form.
 */
export function publishedInItsSpace(row: ReadFactColumns): SQL {
    // Inside one CASE, because an AND may be evaluated in any order and the operators below are only defined on an object. The version
    // is a JSON number that JavaScript reads as the nearest double, and so does `float8`; the guard keeps the conversion in range, where
    // JavaScript would read an infinity or a zero and Postgres would raise, and no number outside [0.5, 1.5] is read as 1 anyway.
    return sql`coalesce(CASE WHEN jsonb_typeof(${row.spacePublication}) = 'object' THEN (
            ${row.spacePublication}
                - ARRAY['version', 'audience', 'projectId', 'clusterId', 'ownerId', 'memoryId', 'sourceDigest']::text[] = '{}'::jsonb
            AND CASE WHEN jsonb_typeof(${row.spacePublication} -> 'version') = 'number'
                     THEN CASE WHEN (${row.spacePublication} ->> 'version')::numeric BETWEEN 0.5 AND 1.5
                               THEN (${row.spacePublication} ->> 'version')::float8 = 1 ELSE false END
                     ELSE false END
            AND ${row.spacePublication} -> 'audience' = '"space"'::jsonb
            AND ${row.spacePublication} -> 'projectId' = to_jsonb(${row.projectId})
            AND ${row.spacePublication} -> 'clusterId' = to_jsonb(${row.clusterId})
            AND ${row.spacePublication} -> 'ownerId' = to_jsonb(${row.ownerId})
            AND ${row.spacePublication} -> 'memoryId' = to_jsonb(${row.id})
            AND jsonb_typeof(${row.spacePublication} -> 'sourceDigest') = 'string'
            AND (${row.spacePublication} ->> 'sourceDigest') ~ '^[a-f0-9]{64}$'
            AND ${publicationId(row.projectId)}
            AND ${publicationId(row.clusterId)}
            AND ${publicationId(row.ownerId)}
            AND ${publicationId(row.id)}
        ) ELSE false END, false)`;
}

/** Whether a read reads nothing whatever its stores hold: a reader without a namespace, or a read of no Space. */
export function readsNothing(reader: MemoryReader, scope: MemoryReadScope): boolean {
    return readerNamespace(reader).id.length === 0 || scope.clusterIds.length === 0;
}

/**
 * The rows published to their own Space that `reader` reads, in the Spaces of `spaceIds` where it reads what is published (R, the
 * kernel's publishedSpacesOf): none where R is empty, every Space's where R is the whole read, so that a person's statement and a key's
 * of no read cone keep one text whatever the Spaces, and otherwise those of R alone, bound as one list.
 */
function publishedIn(row: ReadFactColumns, reader: MemoryReader, spaceIds: readonly string[]): SQL | undefined {
    const read = publishedSpacesOf(reader, spaceIds);
    if (read.length === 0) return undefined;
    return read.length === spaceIds.length ? publishedInItsSpace(row) : publishedTo(row, read);
}

/**
 * The rule's conditions on a row of a store, to spread at the head of a WHERE clause in an and(): the rows `decideMemoryRead` allows `reader`
 * in `scope` -- none to a reader of no namespace or a read of no Space, no tombstone or version withheld, no row outside its project and Spaces; then `or(and(owned,
 * clusterId in W), and(clusterId in R, publishedInItsSpace(row)))`, W and R as ownIn and publishedIn --, then narrowed by the read's filters.
 */
export function readRuleConditions(row: ReadFactColumns, reader: MemoryReader, scope: MemoryReadScope, filters: ReadFilters = {}): Array<SQL | undefined> {
    const { projectId, clusterIds } = scope;
    if (filters.source !== undefined && row.source === undefined) throw new InvalidCandidateQuery('a read of a store that holds no source names one');
    return [
        readsNothing(reader, scope) ? sql`false` : undefined,
        row.deletedAt === undefined ? undefined : isNull(row.deletedAt),
        row.deletionClaim === undefined ? undefined : isNull(row.deletionClaim),
        row.withheldAt === undefined ? undefined : isNull(row.withheldAt),
        equals(row.projectId, projectId),
        anyOf(row.clusterId, clusterIds),
        ...armsOf(row, reader, clusterIds, filters.writers),
        filters.source === undefined ? undefined : equals(row.source!, filters.source),
    ];
}

/**
 * The rule's arms, `or(owned, published)`, under a read's writers, any of them. `mine` alone reads the own arm alone -- the reader's rows
 * where it reads them as its own, never a row of its namespace it reads as published --, so that no row's publication is judged for
 * nothing; an app's rows, its namespace's kind and id both, are read under both arms, as are the own rows of `mine` named beside one.
 */
function armsOf(row: ReadFactColumns, reader: MemoryReader, clusterIds: readonly string[], writers: readonly string[] = []): Array<SQL | undefined> {
    const owned = ownIn(row, reader, clusterIds);
    const mine = writers.includes(MINE) ? owned ?? sql`false` : undefined;
    const apps = writers.filter((writer) => writer !== MINE);
    if (mine !== undefined && apps.length === 0) return [mine];
    const published = publishedIn(row, reader, clusterIds);
    const arms = owned === undefined ? published ?? sql`false` : published === undefined ? owned : or(owned, published);
    return [arms, or(mine, apps.length === 0 ? undefined : and(equals(row.ownerKind, 'app'), anyOf(row.ownerId, apps)))];
}

/** A part of a project's vocabulary counts (core.vocabulary_parts): its kind, its Space and its owner, '' where it has none. */
export type VocabularyPart = {
    readonly kind: 'catalog' | 'space' | 'published' | 'unpublished';
    readonly spaceId: string;
    readonly ownerKind: string;
    readonly ownerId: string;
};

/** The catalog's part, which every reader the gate admits reads: the catalog is the project's (storeReads.ts, readTypes). */
export const CATALOG_PART: VocabularyPart = Object.freeze({ kind: 'catalog', spaceId: '', ownerKind: '', ownerId: '' });

/**
 * The parts of the counts a reader's view sums in the Spaces the gate admitted, as readRuleConditions reads rows: in a Space where it
 * reads what is published (R), every unit published there, its own among them; in a Space where it reads its own rows (W), its own
 * unpublished units, and its own published ones where that Space is not in R; and the catalog's. A reader without a namespace reads none.
 */
export function viewParts(reader: MemoryReader, spaceIds: readonly string[]): VocabularyPart[] {
    const { kind, id } = readerNamespace(reader);
    if (id.length === 0) return [];
    const own = new Set(ownSpacesOf(reader, spaceIds));
    const wider = new Set(publishedSpacesOf(reader, spaceIds));
    return [CATALOG_PART, ...spaceIds.flatMap((spaceId): VocabularyPart[] => {
        const parts: VocabularyPart[] = [];
        if (wider.has(spaceId)) parts.push({ kind: 'space', spaceId, ownerKind: '', ownerId: '' });
        else if (own.has(spaceId)) parts.push({ kind: 'published', spaceId, ownerKind: kind, ownerId: id });
        if (own.has(spaceId)) parts.push({ kind: 'unpublished', spaceId, ownerKind: kind, ownerId: id });
        return parts;
    })];
}
