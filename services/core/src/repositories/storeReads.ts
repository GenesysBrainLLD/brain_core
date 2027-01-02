// Each store's facts, the columns the read rule reads (readRule.ts), and every read of the stores of the ingest by document under it:
// documents by their own rows' facts; their passages, the lines of their tables and the forms they write as one through the documents'
// rows; records by their own facts, their participants through them. A read checks every name it binds first (`checkNames`), selects
// the facts the rule read and decides every row again with the kernel, failing rather than answering with a row the kernel refuses
// (ReadRuleDisagreement); a count is the rule's too, held to the kernel beside the rows by storeReadRuleCounts.test.ts and storeReadRuleTools.test.ts. A read pages by its
// row's key, never by an offset: a page resumes after the key of its last row, so that a row written or erased between two pages
// neither repeats nor skips another, and holds at most its rows and its characters, its rows weighed as written, the row that would
// pass them the first of the next page, never cut. The search's tools (services/core/src/search/tools.ts) read through these alone;
// the codemap counts the statements and who reaches them (tools/indexer/usage.ts, `document-stores-read-by-their-reads-and-written-by-the-erasure`,
// `search-reached-through-its-doors`).

import { and, asc, desc, eq, exists, inArray, isNotNull, isNull, lte, not, or, sql, type SQL, type SQLWrapper, type Subquery, type WithSubquery } from 'drizzle-orm';
import { CARD_OPENS, oneWriting, parseTags, VALUE_HIDDEN_ANYWHERE } from '../../../../packages/gbtag/src/index.ts';
import { unionAll, type AnyPgColumn } from 'drizzle-orm/pg-core';
import type { Executor } from '../../../../packages/db/src/index.ts';
import { CONTEXT_DOCUMENTS, CONTEXT_VERSIONS, type AnswerRestingRow, type DerivedSourceWrite, type ExitFamily, type SealedResult, type WireWrap } from '../../../../packages/masker-wire/src/index.ts';
import {
    clearsPublished,
    decideMemoryRead,
    readInClear,
    type MemoryReader,
    type MemoryReadScope,
    type StoredMemoryReadFacts,
} from '../../../../packages/kernel-authorization/src/index.ts';
import { InvalidCandidateQuery, ReadRuleDisagreement } from './statementFailures.ts';
import { blobEpochOf } from '../ingest/contract.ts';
import { EMBEDDING_DIMENSIONS, IDENTITY_TAG, IDENTITY_TAG_ANYWHERE, NAME_TYPES, PGVECTOR_SCHEMA, TIER3_TAG, TRIMMED } from '../schema/columns.ts';
import {
    closingGrants, documents, enclaveWraps, familyTier3Dictionaries, memories, passages, recordParticipants, recordTypes, recordsShort, tableLines, tier3Namespaces, vocabularyUnits,
    writtenAsOne,
} from '../schema/index.ts';
import {
    clearMaterialOf, levelsRead, releaseColumn, releaseLineOf, releaseOf, releasedTags, renderingColumn, servedCounts, servedInClear, writingsRead, type ClearMaterial, type ClearRead,
    type ClearRelease,
} from './clearMaterial.ts';
import { catalogColumn, catalogOf } from './catalogNames.ts';
import { instantOf } from './instants.ts';
import { jsonbAsStored } from './jsonbAsStored.ts';
import { anyOf } from './listParameter.ts';
import { asRowsWrite, asShown, inOneWriting, nameIn, tagsOfColumn, tagsOfRow, tagsOfTag } from './nameTags.ts';
import { checkNames, clearColumn, clearRows, readRuleConditions, ruleNames, type ReadFactColumns, type ReadFilters } from './readRule.ts';
import { unitWords } from './writtenKeys.ts';
import { identitiesOf, recordVectorsOfSpace, spaceKeyOf } from '../search/lexical.ts';

/** A record's facts, core.memories' own columns: its own id, the one its publication names; its tombstones. */
export const MEMORY_READ_COLUMNS: ReadFactColumns = {
    projectId: memories.projectId,
    clusterId: memories.clusterId,
    ownerKind: memories.ownerKind,
    ownerId: memories.ownerId,
    spacePublication: memories.spacePublication,
    id: memories.memoryId,
    deletedAt: memories.deletedAt,
    deletionClaim: memories.deletionClaim,
    withheldAt: memories.withheldAt,
    source: memories.source,
};

/** The columns `decideMemoryRead` reads, as the kernel's facts. A tombstone is a fact, never a missing row; so is a version withheld, read as one. */
export function memoryReadFacts(row: {
    projectId: string; clusterId: string; memoryId: string; ownerKind: string; ownerId: string;
    deletedAt: Date | null; deletionClaim: string | null; spacePublication: unknown; withheldAt?: Date | null;
}): StoredMemoryReadFacts {
    return {
        projectId: row.projectId,
        clusterId: row.clusterId,
        memoryId: row.memoryId,
        ownerKind: row.ownerKind,
        ownerId: row.ownerId,
        deleted: row.deletedAt !== null || (row.withheldAt ?? null) !== null,
        deletionClaimed: row.deletionClaim !== null,
        spacePublication: row.spacePublication ?? null,
    };
}

/** The selection `memoryReadFacts` takes. */
export const memoryReadFactColumns = {
    projectId: memories.projectId,
    clusterId: memories.clusterId,
    memoryId: memories.memoryId,
    ownerKind: memories.ownerKind,
    ownerId: memories.ownerId,
    deletedAt: memories.deletedAt,
    deletionClaim: memories.deletionClaim,
    withheldAt: memories.withheldAt,
    spacePublication: jsonbAsStored(memories.spacePublication),
};

/**
 * A document's facts, core.documents' own columns: its own id, the one its publication names; a document is deleted, and its version
 * withheld by a change of the masking profile (core.documents.withheld_at) is the rule's tombstone, which no reader reads.
 */
export const DOCUMENT_READ_COLUMNS: ReadFactColumns = {
    projectId: documents.projectId,
    clusterId: documents.clusterId,
    ownerKind: documents.ownerKind,
    ownerId: documents.ownerId,
    spacePublication: documents.spacePublication,
    id: documents.documentId,
    withheldAt: documents.withheldAt,
    source: documents.source,
};

/** The kernel's facts of a document's row, as `decideMemoryRead` reads them: its own id; its version withheld, the tombstone (DOCUMENT_READ_COLUMNS). */
export function documentReadFacts(row: {
    projectId: string; clusterId: string; documentId: string; ownerKind: string; ownerId: string; spacePublication: unknown; withheldAt?: unknown;
}): StoredMemoryReadFacts {
    return {
        projectId: row.projectId,
        clusterId: row.clusterId,
        memoryId: row.documentId,
        ownerKind: row.ownerKind,
        ownerId: row.ownerId,
        deleted: row.withheldAt !== undefined && row.withheldAt !== null,
        deletionClaimed: false,
        spacePublication: row.spacePublication ?? null,
    };
}

/** The selection `documentReadFacts` takes, selected beside every row read through a document. */
export const documentFacts = {
    projectId: documents.projectId,
    clusterId: documents.clusterId,
    documentId: documents.documentId,
    ownerKind: documents.ownerKind,
    ownerId: documents.ownerId,
    spacePublication: jsonbAsStored(documents.spacePublication),
};

/** The same selections where a common table expression holds them, which names every column it carries. */
const documentFactsAs = { ...documentFacts, spacePublication: jsonbAsStored(documents.spacePublication).as('space_publication') };

/** What a row read through its document says of its version's writing (search/written.ts): its receipt, who spoke, what it is, its host. */
export const documentWritten = { versionAt: instantOf(documents.versionAt).as('version_at'), speaker: documents.speaker, source: documents.source, host: documents.host };

/**
 * Where a version stands among the versions of its day a statement's set holds, from 1, by its receipt then its ticket, the day read in
 * UTC; NULL where its receipt is unknown. A window over the set: the ticket never leaves the statement, and a version's rows share a place.
 */
export const dayOrderOver = (at: SQLWrapper, ticket: SQLWrapper) => sql<number | null>`(CASE WHEN ${at} IS NULL THEN NULL
    ELSE pg_catalog.dense_rank() OVER (PARTITION BY (${at}::pg_catalog.timestamptz AT TIME ZONE 'UTC')::pg_catalog.date ORDER BY ${at}::pg_catalog.timestamptz, ${ticket}) END)::pg_catalog.int4`;

/** The documents of a statement's set, each once, with its version's receipt and ticket: what its day orders are ranked over. */
type DocumentsOfSet = Subquery & { readonly documentId: AnyPgColumn; readonly versionAt: Column; readonly versionTicket: AnyPgColumn };

/**
 * A statement's day orders: each document of its set and its place in its day, ranked once over the set read whole, so that every page of
 * a read agrees; one object by document, an uncorrelated subquery's, which PostgreSQL evaluates once. A row reads its document's by key:
 * a subquery of each row, or a join the planner runs as a nested loop where it estimates a page at a row, would rank the set again for it.
 */
const dayOrderOfSet = (set: DocumentsOfSet) => sql`(SELECT pg_catalog.jsonb_object_agg(o.document_id, o.day_order)
    FROM (SELECT ${set.documentId} AS document_id, ${dayOrderOver(set.versionAt, set.versionTicket)} AS day_order FROM ${set}) AS o)`;
/** A page's row's day order, its document's among the statement's day orders, as the row's own column. */
const dayOrderOf = (orders: SQL, documentId: Column) => sql<number | null>`((${orders}) ->> ${documentId})::pg_catalog.int4`.as('day_order');
const memoryFactsAs = { ...memoryReadFactColumns, spacePublication: jsonbAsStored(memories.spacePublication).as('space_publication') };

/** Who reads, and in which Spaces of which project: the read gate's answer, as each door decided it in its first statement; and what it narrows to. */
export type StoreRead = {
    readonly reader: MemoryReader; readonly scope: MemoryReadScope; readonly filters?: ReadFilters;
    /** Of a request in clear, the families that it may show its reader: by which a name that rows write under two tags is given where neither is of the registry's type (nameTags.ts, asShown). */
    readonly leaves?: readonly ExitFamily[];
};
/** A read by its reader alone, whatever writers or source it names: what holds is read off every statement that its reader reads. */
const unfiltered = ({ reader, scope, leaves }: StoreRead): StoreRead => ({ reader, scope, ...(leaves === undefined ? {} : { leaves }) });

/**
 * Where the words of a thing a read gives are written, and who wrote them: their document, its version as read, the write they were masked in, null where a
 * read knows none, and their writer, its namespace and the speaker its document declares (search/written.ts, Writer). What an answer that gives them falls
 * with (derivedAnswers.ts): a deletion takes a document's versions and its writes; a person's erasure the writes that name them, and the versions before the
 * current one of each document that does (storeErasure.ts). And whether they are an agent's text (written.ts, agentWrote).
 */
export type SaidIn = readonly [documentId: string, version: number, write: string | null, ownerKind: string, ownerId: string, speaker: string | null];
/** Asked where a model's reply shows what a read gives: where its words come from (SaidIn), read by lookups of their own that no client's read makes. */
export type SaidAsked = { readonly saidIn?: true };
/** The write a passage was masked in, by its document's id and its place, each a column named with its table: one lookup by its key. */
const writeOfPassage = (db: Executor, projectId: string, documentId: string, ordinal: string) => db.select({ write: passages.tier3Ns }).from(passages)
    .where(and(eq(passages.projectId, projectId), sql`${passages.documentId} = ${sql.raw(documentId)}`, sql`${passages.ordinal} = ${sql.raw(ordinal)}`));
/** A document's row as a statement names it, `of` its alias, and the columns that say what a SaidIn says of it: a readable document's, or a replacing one's in a chain (replacementsOf). */
const DOCUMENT_SAID = { document: 'document_id', version: 'version', ownerKind: 'owner_kind', ownerId: 'owner_id', speaker: 'speaker' };
const REPLACING_SAID: typeof DOCUMENT_SAID = { document: 'by_document', version: 'by_version', ownerKind: 'by_kind', ownerId: 'by_id', speaker: 'by_speaker' };
/** Where a memory that replaces another is written, of which its reader is told no record (SaidIn): its document, in its first page's write, or in none it is told of (`told`). */
const documentSaidIn = (db: Executor, projectId: string, of: string, columns = DOCUMENT_SAID, told = true): SQL => {
    const first = db.select({ write: passages.tier3Ns }).from(passages).where(and(eq(passages.projectId, projectId), sql`${passages.documentId} = ${sql.raw(`${of}.${columns.document}`)}`))
        .orderBy(asc(passages.ordinal)).limit(1);
    return sql`pg_catalog.jsonb_build_array(${sql.raw(`${of}.${columns.document}, ${of}.${columns.version}`)}, ${told ? sql`(${first})` : sql`NULL::pg_catalog.text`}, ${
        sql.raw([columns.ownerKind, columns.ownerId, columns.speaker].map((column) => `${of}.${column}`).join(', '))})`;
};

/**
 * The rows a read's statement returned, each decided again by the kernel's rule, which must allow it, in the statement's order, each with
 * the mark it was admitted under: `mine` where the kernel reads it as the reader's own, which the instant of its receipt follows.
 */
export function readableRows<T>(rows: readonly T[], facts: (row: T) => StoredMemoryReadFacts, read: StoreRead): Array<T & { readonly mine: boolean }> {
    return rows.map((row) => {
        const decision = decideMemoryRead(facts(row), read.reader, read.scope);
        if (!decision.readable) throw new ReadRuleDisagreement();
        return { ...row, mine: decision.as === 'own' };
    });
}

/**
 * The rows a statement read by their keys before the gate decided its read -- a turn's first statement, the rows its reply showed --,
 * decided by the kernel's rule alone: those it allows now, in their order, each with its mark as readableRows gives it.
 */
export function allowedRows<T>(rows: readonly T[], facts: (row: T) => StoredMemoryReadFacts, read: StoreRead): Array<T & { readonly mine: boolean }> {
    return rows.flatMap((row) => {
        const decision = decideMemoryRead(facts(row), read.reader, read.scope);
        return decision.readable ? [{ ...row, mine: decision.as === 'own' }] : [];
    });
}

/** Whether a row readableRows decided is its reader's in clear (the kernel's readInClear): a source a release's names may tie by. */
export const inClearFor = (row: { readonly mine: boolean }, read: Pick<StoreRead, 'reader'>): boolean => row.mine || clearsPublished(read.reader);

/**
 * The rows a statement that builds clear material returned, each with the clear's mark its predicate wrote (readRule.ts, clearRows), decided
 * again by the kernel, which must allow it and mark it alike (readInClear), in the statement's order, each with its `mine` as readableRows.
 */
export function clearHeldRows<T extends { readonly clear: boolean }>(rows: readonly T[], facts: (row: T) => StoredMemoryReadFacts, read: StoreRead): Array<T & { readonly mine: boolean }> {
    return rows.map((row) => {
        const decision = decideMemoryRead(facts(row), read.reader, read.scope);
        if (!decision.readable || readInClear(decision, read.reader) !== row.clear) throw new ReadRuleDisagreement();
        return { ...row, mine: decision.as === 'own' };
    });
}

// ------------------------------------------------------------------------------------------------------------- pages

/** The rows a page holds where the read names none, the most it may name, and the characters it holds where the read names none. */
export const PAGE_ROWS = 100;
export const PAGE_ROWS_MOST = 1_000;
export const PAGE_CHARACTERS = 200_000;

/**
 * Where a page starts -- after the key of the last row of the page before, at a row's key, that row first, or at the first row -- and
 * what it holds at most.
 */
export type PageAsk<K> = { readonly after?: K | undefined; readonly at?: K | undefined; readonly rows?: number; readonly characters?: number };
/** The key a page starts from, after it or at it. */
const startKey = (take: PageAsk<unknown> | undefined): unknown => take?.after ?? take?.at;
/** A page: its rows in the read's order, and the key of its last row where a row is left after it; null where none is. */
export type Page<T, K> = { readonly rows: T[]; readonly next: K | null };

/** The kinds of a key's columns, as its statement compares them. */
type KeyPart = 'text' | 'int4';

const DOCUMENT_KEY = ['text'] as const;
const PASSAGE_KEY = ['text', 'int4'] as const;
const LINE_KEY = ['text', 'int4', 'int4'] as const;
const FORM_KEY = ['text', 'text', 'text'] as const;
const RECORD_KEY = ['text', 'text'] as const;
const PLACE_KEY = ['text', 'text'] as const;
const TYPE_KEY = ['text', 'int4'] as const;

/** A document by its id; a passage by its document and its place; a line by its document, table and line; and so on, each read's. */
export type DocumentKey = readonly [documentId: string];
export type PassageKey = readonly [documentId: string, ordinal: number];
export type LineKey = readonly [documentId: string, tableNo: number, lineNo: number];
export type FormKey = readonly [documentId: string, longForm: string, shortForm: string];
export type RecordKey = readonly [clusterId: string, memoryId: string];
export type PlaceKey = readonly [tag: string, documentId: string];
export type TypeKey = readonly [typeName: string, version: number];

const INT4_MOST = 2_147_483_647;
const isInt4 = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= -INT4_MOST - 1 && (n as number) <= INT4_MOST;

/** The rows and characters a page holds, refused before any is bound where they are not whole numbers in their bounds. */
function limitsOf(take: PageAsk<unknown> | undefined): { readonly rows: number; readonly characters: number } {
    const rows = take?.rows ?? PAGE_ROWS;
    const characters = take?.characters ?? PAGE_CHARACTERS;
    if (!Number.isSafeInteger(rows) || rows < 1 || rows > PAGE_ROWS_MOST) throw new InvalidCandidateQuery(`a page holds 1 to ${PAGE_ROWS_MOST} rows`);
    if (!Number.isSafeInteger(characters) || characters < 1) throw new InvalidCandidateQuery('a page holds a whole number of characters');
    if (take?.after !== undefined && take.at !== undefined) throw new InvalidCandidateQuery('a page starts after a key or at one, never both');
    return { rows, characters };
}

/** A key a page resumes after, held to its read's shape: the texts it holds, for `checkNames`, or a refusal of a key of another read. */
function keyNames(key: unknown, parts: readonly KeyPart[]): unknown[] {
    if (key === undefined) return [];
    if (!Array.isArray(key) || key.length !== parts.length) throw new InvalidCandidateQuery('a page resumes after a key of its own read');
    parts.forEach((part, at) => {
        if (part === 'int4' ? !isInt4(key[at]) : typeof key[at] !== 'string') throw new InvalidCandidateQuery('a page resumes after a key of its own read');
    });
    return parts.flatMap((part, at) => (part === 'text' ? [key[at]] : []));
}

type Column = AnyPgColumn | SQL | SQL.Aliased;

/** The rows after a key, or from it, in a read's order: the key's columns compared as one row with it, which the order's columns are. */
function afterKey(columns: readonly Column[], take: PageAsk<readonly unknown[]> | undefined, parts: readonly KeyPart[]): SQL | undefined {
    const key = take?.after ?? take?.at;
    if (key === undefined) return undefined;
    const values = parts.map((part, at) => sql`${key[at]}::pg_catalog.${sql.raw(part)}`);
    return sql`(${sql.join(columns.map((column) => sql`${column}`), sql`, `)}) ${sql.raw(take?.after === undefined ? '>=' : '>')} (${sql.join(values, sql`, `)})`;
}

/**
 * A page of the rows a statement returned in its order, one more than the page holds where one is left: the rows that fit its rows and
 * its characters, each weighed as the JSON text of what `weighed` keeps of it, the first always, and where the next page starts.
 */
function paged<T, K>(rows: readonly T[], limits: { readonly rows: number; readonly characters: number }, keyOf: (row: T) => K, weighed: (row: T) => unknown = (row) => row): Page<T, K> {
    const kept: T[] = [];
    let weight = 0;
    for (const row of rows) {
        if (kept.length === limits.rows) break;
        const own = JSON.stringify(weighed(row)).length;
        if (kept.length > 0 && weight + own > limits.characters) break;
        kept.push(row);
        weight += own;
    }
    return { rows: kept, next: kept.length < rows.length ? keyOf(kept[kept.length - 1]!) : null };
}

/** A row as its page weighs it, the write its words were masked in aside, which no reply shows. */
const unwritten = <T extends { readonly write: unknown }>({ write: _, ...row }: T) => row;
/** The same of a row whose version no reply shows either. */
const unversioned = <T extends { readonly write: unknown; readonly version: unknown }>({ write: _, version: _v, ...row }: T) => row;

/** A row's place in a page, from 1, in the page's order: the first row is the one the page's counts are joined to. */
const nthOf = (order: readonly Column[]) =>
    sql<number>`(pg_catalog.row_number() OVER (ORDER BY ${sql.join(order.map((column) => sql`${column}`), sql`, `)}))::pg_catalog.int4`.as('nth');
/** What a page's counts are joined by: its first row's place. */
const FIRST = { one: sql<number>`1::pg_catalog.int4`.as('one') };
/** The fields of a common table expression a statement reads off it, by their keys. */
export function fieldsOf<T extends object, K extends keyof T>(cte: T, keys: readonly K[]): Pick<T, K> {
    return Object.fromEntries(keys.map((key) => [key, cte[key]])) as Pick<T, K>;
}

/**
 * A page read with its counts, the counts joined to its first row alone -- or alone, where it has none -- so that they cross the wire
 * once: its rows in its order without their place, and its counts without their join.
 */
function countedPage<R extends { nth: number | null }, C extends { one: number | null }>(joined: ReadonlyArray<{ numbered: R | null; counts: C | null }>) {
    // A side the full join found no row for is null, or of null fields, as the driver hands a selection named field by field.
    const rows = joined.flatMap(({ numbered }) => (numbered === null || numbered.nth === null ? [] : [(({ nth: _, ...row }) => row)(numbered)]));
    const { one: _, ...counts } = joined.find((row) => row.counts !== null && row.counts.one !== null)!.counts!;
    return { rows, counts };
}

/** Every name a read binds, the rule's and those it is asked for, refused before one is bound (`checkNames`). Spread, so a hole is read. */
function checkRead(read: StoreRead, asked: readonly unknown[]): void {
    checkNames([...ruleNames(read.reader, read.scope, read.filters), ...asked]);
}

/** A list of whole numbers a read compares a column with, refused where one is not an int4. */
function checkNumbers(numbers: readonly unknown[] | undefined, what: string): void {
    if (numbers !== undefined && (!Array.isArray(numbers) || !numbers.every(isInt4))) throw new InvalidCandidateQuery(`${what} are whole numbers`);
}

// ------------------------------------------------------------------------------------------------------------- conditions

/** A period of days, both ends within it, as a read asks for one: an ISO day each. */
export type Period = { readonly from: string; readonly to: string };
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A period's days and the caller's today, which a stored period's open end reaches, refused where one is not of a day's form: whether
 * the day exists is the statement's to refuse, never to move. A read of a period names its today, never the server's clock.
 */
function periodNames(period: Period | undefined, today: string | undefined): unknown[] {
    if (period === undefined) return [];
    if (typeof period !== 'object' || period === null || !DAY.test(String(period.from)) || !DAY.test(String(period.to))) {
        throw new InvalidCandidateQuery('a period is two days, YYYY-MM-DD');
    }
    if (typeof today !== 'string' || !DAY.test(today)) throw new InvalidCandidateQuery('a period is read with the caller\'s today, YYYY-MM-DD');
    return [period.from, period.to, today];
}

/** A stored period as a filter reads it: an open last day reaches today and never past it, a period that starts later none; NULL stays. */
const asRead = (stored: Column, today: string): SQL => sql`(CASE WHEN pg_catalog.upper_inf(${stored})
    THEN ${stored} OPERATOR(pg_catalog.*) pg_catalog.daterange(NULL, ${today}::pg_catalog.date, '[]') ELSE ${stored} END)`;
/** A stored period meets the asked one: true, false, or NULL where none is stored, which is "unknown", never "yes". */
const meets = (stored: Column, period: Period, today: string): SQL =>
    sql`(${asRead(stored, today)} OPERATOR(pg_catalog.&&) pg_catalog.daterange(${period.from}::pg_catalog.date, ${period.to}::pg_catalog.date, '[]'))`;
/** A document's day stated within the asked days: one its row states (day_stated), and among them. */
const statedWithin = (day: Column, stated: Column, period: Period): SQL => sql`(${stated}
    AND pg_catalog.daterange(${period.from}::pg_catalog.date, ${period.to}::pg_catalog.date, '[]') OPERATOR(pg_catalog.@>) ${day})`;
/** A document's day not within them: one its row states and outside, or a receipt, which bounds it, before their first, a day no later than it before them too. */
const statedOutside = (day: Column, stated: Column, period: Period): SQL => sql`(CASE WHEN ${stated}
    THEN NOT pg_catalog.daterange(${period.from}::pg_catalog.date, ${period.to}::pg_catalog.date, '[]') OPERATOR(pg_catalog.@>) ${day}
    ELSE ${day} < ${period.from}::pg_catalog.date END)`;
// A text a filter asks, or one of several, is asked as the rows may write it: a name's tag in it under every type (nameTags.ts, asRowsWrite).
/** A text column one of a list of values, letters' case aside: both sides lowered by Postgres, as sameText lowers them. */
const lowerIn = (column: Column, values: readonly string[]): SQL =>
    sql`(pg_catalog.lower(${column}) = ANY(ARRAY(SELECT pg_catalog.lower(asked.text) FROM pg_catalog.unnest(${sql.param([...values])}::pg_catalog.text[]) AS asked(text))))`;
/** A text column equal to a value, letters' case aside. */
const sameText = (column: Column, value: string): SQL => {
    const written = asRowsWrite(value);
    return written.length > 1 ? lowerIn(column, written) : sql`(pg_catalog.lower(${column}) = pg_catalog.lower(${value}::pg_catalog.text))`;
};
/** A text as it shows itself: what hides a value in it a character that no text asked writes, and of a card the digits alone. */
const shownOf = (text: Column | SQL): SQL => sql`pg_catalog.regexp_replace(pg_catalog.replace(${text}, ${sql.raw(`'${CARD_OPENS}', '*'), '${VALUE_HIDDEN_ANYWHERE}', E'\\x01', 'g'`)})`;
/** Whether a text asked holds a tag, which it looks for in what a row stores; any other is looked for in what the row shows. */
const asksATag = (text: string): boolean => parseTags(text).length > 0;
/** Whether a text holds one asked, letters' case aside, read as it is stored first: few hold it there, and it shows none that it does not store. */
const holds = (held: Column | SQL, asked: SQL, ofATag: SQL): SQL => {
    const writes = (text: Column | SQL) => sql`pg_catalog.strpos(pg_catalog.lower(${text}), pg_catalog.lower(${asked})) > 0`;
    return sql`(CASE WHEN ${writes(held)} THEN ${ofATag} OR ${writes(shownOf(held))} ELSE false END)`;
};
/** The texts asked of a list, each as the rows may write it, and whether it holds a tag: `asked(text, of_a_tag)`. */
const askedTexts = (texts: readonly string[]): SQL => {
    const written = texts.flatMap(asRowsWrite), ofATag = written.map((text) => String(asksATag(text)));
    return sql`ROWS FROM (pg_catalog.unnest(${sql.param(written)}::pg_catalog.text[]), pg_catalog.unnest(${sql.param(ofATag)}::pg_catalog.text[])) AS asked(text, of_a_tag)`;
};
/** Whether a text holds one of `askedTexts`. */
const holdsOneAsked = (held: Column | SQL): SQL => holds(held, sql`asked.text`, sql`asked.of_a_tag = 'true'`);
/** A list of texts one of which holds one of the texts asked, letters' case aside. */
const someHoldsOne = (texts: Column, asked: readonly string[]): SQL =>
    sql`EXISTS (SELECT 1 FROM pg_catalog.unnest(${texts}) AS held(text), ${askedTexts(asked)} WHERE ${holdsOneAsked(sql`held.text`)})`;
/** A text that stores another as it is given, letters' case aside. */
const stores = (held: Column | SQL, text: string): SQL => sql`(pg_catalog.strpos(pg_catalog.lower(${held}), pg_catalog.lower(${text}::pg_catalog.text)) > 0)`;
/** A text holding a text, letters' case aside: a name's tag in it by the name's id first, which few rows hold, then under each type. */
const holdsText = (held: Column | SQL, text: string): SQL => {
    const written = asRowsWrite(text);
    if (written.length > 1) return sql`(${stores(held, nameIn(text)!)} AND (${sql.join(written.map((one) => stores(held, one)), sql` OR `)}))`;
    return asksATag(text) ? stores(held, text) : holds(held, sql`${text}::pg_catalog.text`, sql`false`);
};
/** A list of texts one of which holds a text, letters' case aside. */
const someHolds = (texts: Column, text: string): SQL => sql`EXISTS (SELECT 1 FROM pg_catalog.unnest(${texts}) AS held(text) WHERE ${holdsText(sql`held.text`, text)})`;
/** A list of handles holding one, through the list's GIN index, whose predicate the first term states. */
const holdsTag = (tags: Column, tag: string): SQL => sql`(pg_catalog.cardinality(${tags}) > 0 AND ${tags} OPERATOR(pg_catalog.@>) ARRAY[${tag}::pg_catalog.text])`;
/** A list of handles holding one of a list's, through the same index. */
const holdsOne = (tags: Column | SQL, list: SQL): SQL => sql`(pg_catalog.cardinality(${tags}) > 0 AND ${tags} OPERATOR(pg_catalog.&&) ${list})`;

/** The generation a read of an identity's tag reads its class at, the answer's: 0, none published, and the tag is read as it is. */
export type ClassRead = { readonly generation?: number };

const IDENTITY = new RegExp(IDENTITY_TAG.pattern, 'u');

/**
 * The classes of the tags a statement names, at its read's generation, the CTE `asked_class` it reads once: each tag as it is written,
 * then, where the registry holds its id in its class, every other tag of its identity's and of each other identity's of its class
 * (nameTags.ts), by index; GB013 where the generation is gone, which `held`, read at the statement's top, raises whether its scans find a row or none.
 */
function askedClassCte(db: Executor, projectId: string, generation: number, tags: readonly string[]) {
    const ids = tags.map((tag) => (IDENTITY.test(tag) ? tag.slice(-17, -1) : ''));
    const g = sql`${generation}::pg_catalog.int8`;
    return db.$with('asked_class', { asked: sql<string>`asked`.as('asked'), tags: sql<string[]>`tags`.as('tags') }).as(sql`SELECT a.asked, CASE
        WHEN f.gone THEN ARRAY[core.raise_gb('GB013', NULL)::pg_catalog.text]
        ELSE pg_catalog.array_prepend(a.asked, ARRAY(SELECT t.tag
            FROM (SELECT COALESCE((SELECT r.root_id FROM core.identity_roots r WHERE r.project_id = ${projectId} AND r.generation = ${g} AND r.entity_id = a.id), a.id) AS root) AS k
            CROSS JOIN LATERAL (SELECT k.root AS member UNION ALL SELECT m.entity_id FROM core.identity_roots m
                WHERE m.project_id = ${projectId} AND m.generation = ${g} AND m.root_id = k.root) AS w
            JOIN core.entity_identity e ON e.project_id = ${projectId} AND e.entity_id = w.member
            CROSS JOIN LATERAL pg_catalog.unnest(${tagsOfRow(sql`e.entity_type`, sql`e.entity_id`)}) AS t(tag)
            WHERE t.tag <> a.asked AND EXISTS (SELECT 1 FROM core.entity_identity s WHERE s.project_id = ${projectId} AND s.entity_id = a.id
                AND a.asked = ANY(${tagsOfRow(sql`s.entity_type`, sql`s.entity_id`)}))
            ORDER BY e.entity_id, t.tag)) END AS tags
        FROM (SELECT NOT EXISTS (SELECT 1 FROM core.identity_generations o WHERE o.project_id = ${projectId} AND o.generation = ${g}) AS gone) AS f,
            ROWS FROM (pg_catalog.unnest(${sql.param([...tags])}::pg_catalog.text[]), pg_catalog.unnest(${sql.param(ids)}::pg_catalog.text[])) AS a(asked, id)`);
}

/** A statement's classes: the CTE, the tags of a tag's class, and the guard of its top; at generation 0 no CTE and no guard, each name its own class. */
type AskedClass = { readonly cte: ReturnType<typeof askedClassCte> | null; readonly of: (tag: string) => SQL; readonly held?: SQL };

/**
 * A statement's guard where it forms units at a generation and asks no class: GB013 where the one it forms them at is gone, the read's or
 * the one its own text chose (`chosen`, readUnitHistory's), as askedClass's. None where the read's is 0: its text then chooses one only
 * where it finds it held, else none.
 */
const generationHeld = (read: StoreRead & { readonly generation: number }, chosen: number | SQL = read.generation): SQL | undefined => (read.generation === 0 ? undefined
    : sql`(CASE WHEN EXISTS (SELECT 1 FROM core.identity_generations o WHERE o.project_id = ${read.scope.projectId}::pg_catalog.text
        AND o.generation = ${chosen}::pg_catalog.int8) THEN true ELSE core.raise_gb('GB013', NULL) IS NULL END)`);

/**
 * The classes of `tags` a statement reads at the read's generation, at 0 a name's tags alone (nameTags.ts); none there of tags that name none, or
 * with no tag named, the statement's text as it is.
 */
function askedClass(db: Executor, read: StoreRead & ClassRead, tags: ReadonlyArray<string | undefined>): AskedClass | null {
    const named = [...new Set(tags.filter((tag): tag is string => tag !== undefined))];
    if (named.length === 0) return null;
    if ((read.generation ?? 0) === 0) {
        return named.every((tag) => tagsOfTag(tag).length === 1) ? null : { cte: null, of: (tag) => sql`${sql.param([...tagsOfTag(tag)])}::pg_catalog.text[]` };
    }
    const cte = askedClassCte(db, read.scope.projectId, read.generation!, named);
    return {
        cte, of: (tag) => sql`(SELECT c.tags FROM ${cte} AS c WHERE c.asked = ${tag}::pg_catalog.text)::pg_catalog.text[]`,
        held: sql`(SELECT pg_catalog.bool_and(c.tags IS NOT NULL) FROM ${cte} AS c)`,
    };
}

/** A column one tag, or one of its class's. */
const isTagOf = (column: AnyPgColumn, tag: string, classes: AskedClass | null): SQL => (classes === null ? eq(column, tag) : sql`${column} = ANY(${classes.of(tag)})`);
/** A list of handles holding a tag, or one of its class's. */
const holdsTagOf = (tags: Column, tag: string, classes: AskedClass | null): SQL => (classes === null ? holdsTag(tags, tag) : holdsOne(tags, classes.of(tag)));
/** The CTEs of a statement, its classes' first. */
const withClasses = (classes: AskedClass | null, ...ctes: WithSubquery[]): WithSubquery[] => (classes === null || classes.cte === null ? ctes : [classes.cte, ...ctes]);
/** An integer column one of a list. */
const intIn = (column: Column, values: readonly number[]): SQL => sql`(${column} = ANY(${sql.param([...values])}::pg_catalog.int4[]))`;
/** A field of a record's fields, as text. */
const fieldOf = (fields: Column, name: string): SQL => sql`(${fields} ->> ${name}::pg_catalog.text)`;
/** A text column, the empty text for none: a key's column that holds none. */
/** A count as a JavaScript number. */
const counted = (condition: SQL | undefined) => sql<number>`(pg_catalog.count(*) FILTER (WHERE ${condition ?? sql`true`}))::pg_catalog.int4`;
/** The rows whose key is one of a list of keys, a Space and a memory id each, the two lists read in step: unnest of two lists is a form of FROM. */
const recordIn = (clusterId: Column, memoryId: Column, keys: ReadonlyArray<{ readonly clusterId: string; readonly memoryId: string }>): SQL =>
    sql`(${clusterId}, ${memoryId}) IN (SELECT * FROM unnest(${sql.param(keys.map((k) => k.clusterId))}::pg_catalog.text[],
        ${sql.param(keys.map((k) => k.memoryId))}::pg_catalog.text[]))`;

/** The participant rows of the record whose key these columns hold, under more conditions: a record's participants go with it. */
function participantRows(db: Executor, record: { readonly projectId: AnyPgColumn; readonly clusterId: AnyPgColumn; readonly memoryId: AnyPgColumn },
    conditions: ReadonlyArray<SQL | undefined>) {
    return db.select({ one: sql`1` }).from(recordParticipants).where(and(eq(recordParticipants.projectId, record.projectId),
        eq(recordParticipants.clusterId, record.clusterId), eq(recordParticipants.memoryId, record.memoryId), ...conditions));
}

// ------------------------------------------------------------------------------------------------------------- documents

/** The documents of `documentIds` the reader may read, by id: the version a reader sees, its stage, its brief, its period, its tables' coverage, its last page. */
export async function readDocuments(db: Executor, read: StoreRead & { readonly documentIds: readonly string[]; readonly take?: PageAsk<DocumentKey> }) {
    const limits = limitsOf(read.take);
    checkRead(read, [...read.documentIds, ...keyNames(startKey(read.take), DOCUMENT_KEY)]);
    const rows = await db.select({
        ...documentFacts,
        version: documents.version,
        stage: documents.stage,
        brief: jsonbAsStored(documents.brief),
        documentPeriod: documents.documentPeriod,
        documentPeriodLabel: documents.documentPeriodLabel,
        coverage: jsonbAsStored(documents.coverage),
        lastPage: sql<number | null>`(${db.select({ page: sql`pg_catalog.max(${passages.page})` }).from(passages)
            .where(and(eq(passages.projectId, documents.projectId), eq(passages.documentId, documents.documentId)))})`,
    }).from(documents)
        .where(and(...readRuleConditions(DOCUMENT_READ_COLUMNS, read.reader, read.scope, read.filters), anyOf(documents.documentId, read.documentIds),
            afterKey([documents.documentId], read.take, DOCUMENT_KEY)))
        .orderBy(asc(documents.documentId)).limit(limits.rows + 1);
    return paged(readableRows(rows, documentReadFacts, read), limits, (r): DocumentKey => [r.documentId]);
}

/**
 * The facts a turn's write names as replaced by their ids as its thread lists them kept: each its writer's own memory of the turn's Space,
 * its document's source there `mem_` and the id, which the source's unique index reads.
 */
export type FactsNamed = { readonly spaceId: string; readonly owner: { readonly kind: string; readonly id: string }; readonly ids: readonly string[] };

/**
 * The documents the reader may read that a write replacing one names, by `documentIds` or a turn's facts' ids: its read facts, the version a
 * reader sees, the version its writes received and its source's id, whether it is a memory. A statement of its own, which the write's second
 * statement takes as a common table expression and hands no reader (maskedIngest.ts, `replaced`); its names checked as every read's.
 */
export function replacedDocuments(db: Executor, read: StoreRead & { readonly documentIds: readonly string[]; readonly facts?: FactsNamed }) {
    const { facts } = read;
    checkRead(read, [...read.documentIds, ...(facts === undefined ? [] : [facts.spaceId, facts.owner.kind, facts.owner.id, ...facts.ids])]);
    const named = anyOf(documents.documentId, read.documentIds);
    const listed = facts === undefined || facts.ids.length === 0 ? named : or(named, and(eq(documents.clusterId, facts.spaceId), eq(documents.ownerKind, facts.owner.kind),
        eq(documents.ownerId, facts.owner.id), anyOf(documents.sourceDoc, facts.ids.map((id) => `mem_${id}`))));
    return db.select({ ...documentFactsAs, version: documents.version, receivedVersion: documents.receivedVersion, sourceDoc: documents.sourceDoc }).from(documents)
        .where(and(...readRuleConditions(DOCUMENT_READ_COLUMNS, read.reader, read.scope, read.filters), listed));
}

/** What a read of passages narrows to: documents, pages, places in a document, and a tag the passage names. */
export type PassageFilter = {
    readonly documentIds?: readonly string[];
    readonly pages?: readonly number[];
    readonly ordinals?: readonly number[];
    readonly tag?: string;
};

/** The passages the reader may read, of the documents of the filter or of the scope, by document and in each document's order. */
export async function readPassages(db: Executor, read: StoreRead & PassageFilter & { readonly take?: PageAsk<PassageKey> }) {
    const limits = passagesAsked(read);
    const rows = await passagesOf(db, read, afterKey([passages.documentId, passages.ordinal], read.take, PASSAGE_KEY))
        .orderBy(asc(passages.documentId), asc(passages.ordinal)).limit(limits.rows + 1);
    return paged(readableRows(rows, documentReadFacts, read), limits, (r): PassageKey => [r.documentId, r.ordinal], unwritten);
}

/** A read of passages' bounds and names, refused before any is bound. */
function passagesAsked(read: StoreRead & PassageFilter & { readonly take?: PageAsk<PassageKey> }) {
    const limits = limitsOf(read.take);
    checkNumbers(read.pages, 'pages');
    checkNumbers(read.ordinals, 'places');
    checkRead(read, [...(read.documentIds ?? []), ...(read.tag === undefined ? [] : [read.tag]), ...keyNames(startKey(read.take), PASSAGE_KEY)]);
    return limits;
}

/**
 * The statement of the passages a filter keeps, from where a page starts where `start` names it, unordered; its tag's class where read;
 * beside them `extra`, which a statement reads off them and never answers.
 */
function passagesOf<E extends Record<string, AnyPgColumn> = Record<never, never>>(db: Executor, read: StoreRead & PassageFilter, start: SQL | undefined,
    classes: AskedClass | null = null, extra: E = {} as E) {
    return db.select({
        ...documentFactsAs,
        version: passages.version,
        ordinal: passages.ordinal,
        page: passages.page,
        text: passages.text,
        isTable: passages.isTable,
        tags: passages.tags,
        write: passages.tier3Ns,
        ...documentWritten,
        ...extra,
    }).from(passages).innerJoin(documents, and(eq(documents.projectId, passages.projectId), eq(documents.documentId, passages.documentId)))
        .where(and(...readRuleConditions(DOCUMENT_READ_COLUMNS, read.reader, read.scope, read.filters),
            read.documentIds === undefined ? undefined : anyOf(passages.documentId, read.documentIds),
            read.pages === undefined ? undefined : intIn(passages.page, read.pages),
            read.ordinals === undefined ? undefined : intIn(passages.ordinal, read.ordinals),
            read.tag === undefined ? undefined : holdsTagOf(passages.tags, read.tag, classes),
            start));
}

/**
 * A page of the passages a filter keeps and how many it keeps, in one statement, so of one snapshot: a passage written beside the read
 * is in the page, the count and where the next page starts, or in none of them.
 */
export async function readCountedPassages(db: Executor, read: StoreRead & PassageFilter & ClassRead & { readonly take?: PageAsk<PassageKey> }) {
    const limits = passagesAsked(read);
    const classes = askedClass(db, read, [read.tag]);
    const page = db.$with('page').as(passagesOf(db, read, afterKey([passages.documentId, passages.ordinal], read.take, PASSAGE_KEY), classes)
        .orderBy(asc(passages.documentId), asc(passages.ordinal)).limit(limits.rows + 1));
    // The set the filter keeps, read whole: what it counts, and its documents' receipts, which its day orders are ranked by.
    const matching = db.$with('matching').as(passagesOf(db, read, undefined, classes, { versionTicket: documents.versionTicket }));
    const orders = dayOrderOfSet(db.selectDistinct({ documentId: matching.documentId, versionAt: matching.versionAt, versionTicket: matching.versionTicket })
        .from(matching).as('documents_of_set'));
    const numbered = db.$with('numbered').as(db.select({ ...fieldsOf(page, PASSAGE_FIELDS), dayOrder: dayOrderOf(orders, page.documentId),
        nth: nthOf([page.documentId, page.ordinal]) }).from(page));
    const counts = db.$with('counts').as(db.select({ matching: sql<number>`(pg_catalog.count(*))::pg_catalog.int4`.as('matching'), ...FIRST }).from(matching));
    const { rows, counts: counted } = countedPage(await db.with(...withClasses(classes, page, matching, numbered, counts))
        .select({ counts: fieldsOf(counts, ['matching', 'one'] as const), numbered: fieldsOf(numbered, [...PASSAGE_FIELDS, 'dayOrder', 'nth'] as const) }).from(counts)
        .fullJoin(numbered, eq(numbered.nth, counts.one)).where(classes?.held).orderBy(asc(numbered.documentId), asc(numbered.ordinal)));
    return { ...paged(readableRows(rows, documentReadFacts, read), limits, (r): PassageKey => [r.documentId, r.ordinal], unwritten), counts: counted };
}
const PASSAGE_FIELDS = ['projectId', 'clusterId', 'documentId', 'ownerKind', 'ownerId', 'spacePublication', 'version', 'ordinal', 'page', 'text', 'isTable', 'tags', 'write',
    'versionAt', 'speaker', 'source', 'host'] as const;

/** A condition on one column of a table: the cell under that name in the table's first line holds one of the texts, case aside. */
export type CellCondition = { readonly column: string; readonly texts: readonly string[] };

/** What a read of table lines narrows to: documents, pages, tables, words or tags the line holds -- each, or one --, and its cells. */
export type LineFilter = {
    readonly documentIds?: readonly string[];
    readonly pages?: readonly number[];
    readonly tables?: readonly number[];
    readonly containsAll?: readonly string[];
    readonly containsAny?: readonly string[];
    readonly cells?: readonly CellCondition[];
};

/** Every text a filter of lines binds, held to their forms first: a condition with no text is no condition, refused. */
function lineNames(filter: LineFilter): unknown[] {
    checkNumbers(filter.pages, 'pages');
    checkNumbers(filter.tables, 'tables');
    for (const condition of filter.cells ?? []) {
        if (typeof condition?.column !== 'string' || !Array.isArray(condition.texts) || condition.texts.length === 0) {
            throw new InvalidCandidateQuery('a condition on a column names it and the texts its cell holds');
        }
    }
    if (filter.containsAny !== undefined && filter.containsAny.length === 0) throw new InvalidCandidateQuery('a line holds one of no text');
    return [...(filter.documentIds ?? []), ...(filter.containsAll ?? []), ...(filter.containsAny ?? []),
        ...(filter.cells ?? []).flatMap((condition) => [condition.column, ...condition.texts])];
}

/** Whether a cell of a table's first line, `h.name`, writes one of these names of a column, case and the spaces around it aside. */
const writesOneOf = (names: readonly string[]): SQL => sql`pg_catalog.lower(pg_catalog.btrim(h.name)) = ANY(ARRAY(SELECT pg_catalog.lower(pg_catalog.btrim(n.name))
    FROM pg_catalog.unnest(${sql.param([...names])}::pg_catalog.text[]) AS n(name)))`;
/** Whether it is the column asked: a name's tag in it under any type. */
const isColumn = (column: string): SQL => writesOneOf(asRowsWrite(column));
/** A column's name in a table's first line. */
const namedIn = (head: Column, column: string): SQL => sql`EXISTS (SELECT 1 FROM pg_catalog.unnest(${head}) AS h(name) WHERE ${isColumn(column)})`;
/**
 * A line's cell under a column its table's first line names, holding one of the texts; where two columns share the name, either. A column asked by a name's tag is
 * the one that writes that very tag, where the line has it, else one that writes another of the name's (columnAt).
 */
function cellHolds(head: Column, cells: Column, condition: CellCondition): SQL {
    const under = (column: SQL) => sql`EXISTS (SELECT 1 FROM pg_catalog.unnest(${head})
        WITH ORDINALITY AS h(name, at), ${askedTexts(condition.texts)}
        WHERE ${column} AND ${holdsOneAsked(sql`(${cells})[h.at::pg_catalog.int4]`)})`;
    const found = under(isColumn(condition.column)), own = writesOneOf([condition.column]);
    // Which of the name's columns holds it is looked at of a line found alone, one in many.
    return asRowsWrite(condition.column).length === 1 ? found
        : sql`(CASE WHEN ${found} THEN ${under(own)} OR NOT EXISTS (SELECT 1 FROM pg_catalog.unnest(${head}) AS h(name) WHERE ${own}) ELSE false END)`;
}
/** A line of as many cells as its table's first line, which a column's name reaches. */
const sameShape = (cells: Column, head: Column): SQL => sql`(pg_catalog.cardinality(${cells}) = pg_catalog.cardinality(${head}))`;

/**
 * The lines a filter names before its conditions on cells, each with its table's first line: the line its columns are named by, found
 * by its key beside each line, a line of the line's own document.
 */
function namedLines(db: Executor, read: StoreRead & LineFilter) {
    const lines = db.$with('lines').as(db.select({
        ...documentFactsAs,
        documentDay: sql<string | null>`(CASE WHEN ${documents.dayStated} THEN ${documents.statedDay} END)`.as('document_day'),
        statedDay: documents.statedDay,
        dayStated: documents.dayStated,
        documentPeriod: documents.documentPeriod,
        administered: documents.administered,
        writerKey: documents.writerKey,
        receivedTicket: documents.receivedTicket,
        version: documents.version,
        ...documentWritten,
        versionTicket: documents.versionTicket,
        tableNo: tableLines.tableNo,
        lineNo: tableLines.lineNo,
        page: tableLines.page,
        ordinal: tableLines.ordinal,
        cells: tableLines.cells,
    }).from(tableLines).innerJoin(documents, and(eq(documents.projectId, tableLines.projectId), eq(documents.documentId, tableLines.documentId)))
        .where(and(...readRuleConditions(DOCUMENT_READ_COLUMNS, read.reader, read.scope, read.filters),
            read.documentIds === undefined ? undefined : anyOf(tableLines.documentId, read.documentIds),
            read.pages === undefined ? undefined : intIn(tableLines.page, read.pages),
            read.tables === undefined ? undefined : intIn(tableLines.tableNo, read.tables),
            ...(read.containsAll ?? []).map((text) => someHolds(tableLines.cells, text)),
            read.containsAny === undefined ? undefined : someHoldsOne(tableLines.cells, read.containsAny))));
    const first = db.select({ head: sql<string[]>`${tableLines.cells}`.as('head') }).from(tableLines).where(and(eq(tableLines.projectId, lines.projectId),
        eq(tableLines.documentId, lines.documentId), eq(tableLines.tableNo, lines.tableNo), eq(tableLines.lineNo, 1))).as('first');
    const headed = db.$with('headed').as(db.select({
        projectId: lines.projectId, clusterId: lines.clusterId, documentId: lines.documentId, ownerKind: lines.ownerKind, ownerId: lines.ownerId,
        spacePublication: lines.spacePublication, documentDay: lines.documentDay, statedDay: lines.statedDay, dayStated: lines.dayStated,
        documentPeriod: lines.documentPeriod, administered: lines.administered, writerKey: lines.writerKey, receivedTicket: lines.receivedTicket, version: lines.version,
        versionAt: lines.versionAt, versionTicket: lines.versionTicket, speaker: lines.speaker, source: lines.source, host: lines.host,
        tableNo: lines.tableNo, lineNo: lines.lineNo, page: lines.page, ordinal: lines.ordinal, cells: lines.cells, head: first.head,
    }).from(lines).leftJoinLateral(first, sql`true`));
    const cells = read.cells ?? [];
    const hasColumns = cells.length === 0 ? sql`true` : and(...cells.map((condition) => namedIn(headed.head, condition.column)))!;
    const shaped = sameShape(headed.cells, headed.head);
    const matched = cells.length === 0 ? sql`true` : and(sql`${headed.lineNo} > 1`, shaped, ...cells.map((condition) => cellHolds(headed.head, headed.cells, condition)))!;
    return { lines, headed, hasColumns, shaped, matched };
}

/**
 * The lines of the tables of the documents the reader may read that a filter names, by document, table and line, each with its
 * table's first line, `head`: every line of every table, and every line of running text written as cells.
 */
export async function readTableLines(db: Executor, read: StoreRead & LineFilter & { readonly take?: PageAsk<LineKey> }) {
    const limits = limitsOf(read.take);
    checkRead(read, [...lineNames(read), ...keyNames(startKey(read.take), LINE_KEY)]);
    const named = namedLines(db, read);
    const rows = await linesPage(db.with(named.lines, named.headed), named, read.take, limits.rows);
    return paged(readableRows(rows, documentReadFacts, read), limits, (r): LineKey => [r.documentId, r.tableNo, r.lineNo]);
}

/** The statement of a page of the lines a filter keeps, from where the page starts, by the line's key: one line more than it holds. */
function linesPage(db: Pick<Executor, 'select'>, { headed, matched }: ReturnType<typeof namedLines>, take: PageAsk<LineKey> | undefined, rows: number) {
    return db.select({
        projectId: headed.projectId, clusterId: headed.clusterId, documentId: headed.documentId, ownerKind: headed.ownerKind, ownerId: headed.ownerId,
        spacePublication: headed.spacePublication, version: headed.version, tableNo: headed.tableNo, lineNo: headed.lineNo, page: headed.page, ordinal: headed.ordinal,
        cells: headed.cells, head: headed.head, versionAt: headed.versionAt, speaker: headed.speaker, source: headed.source, host: headed.host,
    }).from(headed)
        .where(and(matched, afterKey([headed.documentId, headed.tableNo, headed.lineNo], take, LINE_KEY)))
        .orderBy(asc(headed.documentId), asc(headed.tableNo), asc(headed.lineNo)).limit(rows + 1);
}

/** Whether the reader may read any line at all: what an empty answer says. */
function anyLineOf(db: Executor, read: StoreRead) {
    return db.$with('any_line').as(db.select({ one: sql`1`.as('one') }).from(tableLines)
        .innerJoin(documents, and(eq(documents.projectId, tableLines.projectId), eq(documents.documentId, tableLines.documentId)))
        .where(and(...readRuleConditions(DOCUMENT_READ_COLUMNS, read.reader, read.scope, read.filters))).limit(1));
}

/** A table's first line a read's counts show, of a table that names no column the read names, with, asked, where it is written. */
export type HeadWithout = { readonly head: string[]; readonly saidIn?: SaidIn };
/** The write a table's first line was masked in, its passage's: the table by its document and its number, columns of `of`. */
const writeOfHead = (db: Pick<Executor, 'select'>, projectId: string, of: string) => db.select({ write: passages.tier3Ns }).from(tableLines)
    .innerJoin(passages, and(eq(passages.projectId, tableLines.projectId), eq(passages.documentId, tableLines.documentId), eq(passages.ordinal, tableLines.ordinal)))
    .where(and(eq(tableLines.projectId, projectId), sql`${tableLines.documentId} = ${sql.raw(`${of}.document_id`)}`, sql`${tableLines.tableNo} = ${sql.raw(`${of}.table_no`)}`, eq(tableLines.lineNo, 1)));

/** The first lines of up to four tables of `headed` that `without` keeps, by document and table, each with, asked, where it is written. */
const headsWithoutOf = (db: Pick<Executor, 'select'>, read: StoreRead & SaidAsked, headed: ReturnType<typeof namedLines>['headed'], without: SQL) => sql<HeadWithout[] | null>`(SELECT pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object('head', w.head${read.saidIn !== true ? sql`` : sql`,
        'saidIn', pg_catalog.jsonb_build_array(w.document_id, w.version, (${writeOfHead(db, read.scope.projectId, 'w')}), w.owner_kind, w.owner_id, w.speaker)`}) ORDER BY w.document_id, w.table_no) FROM (
    SELECT DISTINCT ${headed.documentId} AS document_id, ${headed.tableNo} AS table_no, pg_catalog.to_jsonb(${headed.head}) AS head, ${headed.ownerKind} AS owner_kind,
        ${headed.ownerId} AS owner_id, ${headed.speaker} AS speaker, ${headed.version} AS version
    FROM ${headed} WHERE ${without} ORDER BY 1, 2 LIMIT 4) AS w)`;

/**
 * The statement of a filter of lines' counts, each named, one row, beside `extra`: the lines it names, those its conditions on cells keep,
 * the tables whose first line names no such column -- with up to four of their first lines --, the lines of another number of cells than
 * their table's first, which no column's name reaches, and whether the reader may read any line at all.
 */
function linesCounts<E extends Record<string, SQL.Aliased>>(db: Pick<Executor, 'select'>, read: StoreRead & SaidAsked, { headed, hasColumns, shaped, matched }: ReturnType<typeof namedLines>,
    anyLine: ReturnType<typeof anyLineOf>, extra: E = {} as E) {
    return db.select({
        named: counted(undefined).as('named'),
        matching: counted(matched).as('matching'),
        tablesWithout: sql<number>`(pg_catalog.count(DISTINCT (${headed.documentId}, ${headed.tableNo})) FILTER (WHERE NOT ${hasColumns}))::pg_catalog.int4`.as('tables_without'),
        otherShape: counted(and(hasColumns, sql`${headed.lineNo} > 1`, not(shaped))).as('other_shape'),
        headsWithout: headsWithoutOf(db, read, headed, not(hasColumns)).as('heads_without'),
        anyLine: sql<boolean>`EXISTS (SELECT 1 FROM ${anyLine})`.as('any_line'),
        ...extra,
    }).from(headed);
}

/**
 * A page of the lines a filter keeps and the filter's counts, in one statement, so of one snapshot: a line written beside the read is in
 * the lines, the counts and where the next page starts, or in none of them.
 */
export async function readCountedTableLines(db: Executor, read: StoreRead & LineFilter & SaidAsked & { readonly take?: PageAsk<LineKey> }) {
    const limits = limitsOf(read.take);
    checkRead(read, [...lineNames(read), ...keyNames(startKey(read.take), LINE_KEY)]);
    const named = namedLines(db, read);
    const anyLine = anyLineOf(db, read);
    const page = db.$with('page').as(linesPage(db, named, read.take, limits.rows));
    // Each document's place in its day among the versions the lines the filter keeps hold: the set's, whichever page shows them.
    const orders = dayOrderOfSet(db.selectDistinct({ documentId: named.headed.documentId, versionAt: named.headed.versionAt, versionTicket: named.headed.versionTicket })
        .from(named.headed).where(named.matched).as('documents_of_set'));
    // The write each line's passage was masked in, and its table's first line's: what the words of a row, and of its table's head, come from.
    const written = (write: SQL<string | null>, name: string) => (read.saidIn === true ? write : sql<string | null>`NULL::pg_catalog.text`).as(name);
    const numbered = db.$with('numbered').as(db.select({ ...fieldsOf(page, LINE_FIELDS), dayOrder: dayOrderOf(orders, page.documentId),
        write: written(sql`(${writeOfPassage(db, read.scope.projectId, 'page.document_id', 'page.ordinal')})`, 'line_write'),
        headWrite: written(sql`(${writeOfHead(db, read.scope.projectId, 'page')})`, 'head_write'),
        nth: nthOf([page.documentId, page.tableNo, page.lineNo]) }).from(page));
    const counts = db.$with('counts').as(linesCounts(db, read, named, anyLine, FIRST));
    const { rows, counts: counted } = countedPage(await db.with(named.lines, named.headed, anyLine, page, numbered, counts)
        .select({
            counts: fieldsOf(counts, ['named', 'matching', 'tablesWithout', 'otherShape', 'headsWithout', 'anyLine', 'one'] as const),
            numbered: fieldsOf(numbered, [...LINE_FIELDS, 'dayOrder', 'write', 'headWrite', 'nth'] as const),
        }).from(counts)
        .fullJoin(numbered, eq(numbered.nth, counts.one)).orderBy(asc(numbered.documentId), asc(numbered.tableNo), asc(numbered.lineNo)));
    return { ...paged(readableRows(rows, documentReadFacts, read), limits, (r): LineKey => [r.documentId, r.tableNo, r.lineNo], ({ write: _w, headWrite: _h, ...row }) => row), counts: counted };
}
const LINE_FIELDS = ['projectId', 'clusterId', 'documentId', 'ownerKind', 'ownerId', 'spacePublication', 'version', 'tableNo', 'lineNo', 'page', 'ordinal', 'cells', 'head',
    'versionAt', 'speaker', 'source', 'host'] as const;

// ------------------------------------------------------------------------------------------------------------- table lines as rows

/**
 * A column of a table as a read of table lines names it: by a name its first line may write it with, the first of the list that line
 * writes, case and the spaces around it aside, and of two cells of that name the leftmost; or by its place among the cells after the
 * line's first, 1 the first of them and -1 the last.
 */
export type ColumnRef = { readonly names: readonly string[] } | { readonly position: number };

/**
 * The lines of tables a computation names as its rows (services/core/src/answer/private.ts): a filter of lines; the column their value
 * is read in, none for a count; the columns a reader sees beside each, the line's first cell where none is named or found; the column
 * whose text makes lines one unit, the line the rule of proof takes of each; and the lines by their numbers in their table.
 */
export type LinesAsRows = LineFilter & {
    readonly value?: ColumnRef;
    readonly labels?: readonly ColumnRef[];
    readonly unit?: ColumnRef;
    readonly lines?: readonly number[];
    readonly from?: number;
    readonly to?: number;
    readonly skip?: readonly number[];
};

/** The lines a read of table lines takes at most: past it the read returns one more, so that its caller refuses it, and counts them all. */
export const LINES_AS_ROWS_MOST = 2_000;

/** A column's place, from 1, in a table's first line as a read of table lines names it, or NULL where that line names none such. */
function columnAt(head: Column, ref: ColumnRef): SQL<number | null> {
    if ('names' in ref) {
        // Each name asked as a first line may write it, all its writings at its own place in the list, the one that writes the very tag asked first.
        const written = ref.names.flatMap((name, rank) => asRowsWrite(name).map((one): [string, number] => [one, 2 * rank + Number(one !== name)]));
        return sql`(SELECT h.at::pg_catalog.int4 FROM pg_catalog.unnest(${head}) WITH ORDINALITY AS h(name, at),
            ROWS FROM (pg_catalog.unnest(${sql.param(written.map(([name]) => name))}::pg_catalog.text[]), pg_catalog.unnest(${sql.param(written.map(([, rank]) => rank))}::pg_catalog.int4[])) AS n(name, rank)
            WHERE pg_catalog.lower(pg_catalog.btrim(h.name)) = pg_catalog.lower(pg_catalog.btrim(n.name)) ORDER BY n.rank, h.at LIMIT 1)`;
    }
    const position = sql`${ref.position}::pg_catalog.int4`;
    if (ref.position > 0) return sql`(CASE WHEN pg_catalog.cardinality(${head}) > ${position} THEN ${position} + 1 END)`;
    return sql`(CASE WHEN pg_catalog.cardinality(${head}) + ${position} >= 1 THEN pg_catalog.cardinality(${head}) + ${position} + 1 END)`;
}

/** The texts a reader sees beside a line: its cells under the columns named, in their order, or its first cell where it has none of them. */
function labelsOf(cells: Column, head: Column, labels: readonly ColumnRef[] | undefined): SQL<string[]> {
    if (labels === undefined || labels.length === 0) return sql`ARRAY[(${cells})[1]]`;
    const found = sql`pg_catalog.array_remove(ARRAY[${sql.join(labels.map((ref) => sql`(${cells})[${columnAt(head, ref)}]`), sql`, `)}]::pg_catalog.text[], NULL)`;
    return sql`(CASE WHEN pg_catalog.cardinality(${found}) > 0 THEN ${found} ELSE ARRAY[(${cells})[1]] END)`;
}

/** The lines a read of table lines keeps by their numbers in their table: those listed, those from and to, less those skipped. */
function lineNumbersIn(lineNo: Column, read: LinesAsRows): SQL | undefined {
    return and(
        read.lines === undefined ? undefined : intIn(lineNo, read.lines),
        read.from === undefined ? undefined : sql`${lineNo} >= ${read.from}::pg_catalog.int4`,
        read.to === undefined ? undefined : sql`${lineNo} <= ${read.to}::pg_catalog.int4`,
        read.skip === undefined ? undefined : not(intIn(lineNo, read.skip)),
    );
}

/** Every name a read of table lines binds beside its filter's, its places and its numbers held to their forms first. */
function columnNamesOf(read: LinesAsRows): unknown[] {
    const refs = [read.value, read.unit, ...(read.labels ?? [])].filter((ref): ref is ColumnRef => ref !== undefined);
    for (const ref of refs) {
        if (typeof ref !== 'object' || ref === null) throw new InvalidCandidateQuery('a column is named by its names or its place');
        if ('names' in ref ? !Array.isArray(ref.names) || ref.names.length === 0 : !isInt4(ref.position) || ref.position === 0) {
            throw new InvalidCandidateQuery('a column is named by one name at least, or by a place other than 0');
        }
    }
    checkNumbers(read.lines, 'lines');
    checkNumbers(read.skip, 'lines skipped');
    checkNumbers([read.from, read.to].filter((n) => n !== undefined), 'the first and the last line');
    return refs.flatMap((ref) => ('names' in ref ? [...ref.names] : []));
}

/**
 * The lines a read of table lines takes past their table's first, of its shape, in the order each first stage committed their versions (a version
 * received, not committed, moves none), LINES_AS_ROWS_MOST and one at most; of a unit its one value's latest stated line (unit_front.sql), none of
 * several values; counts naming those units, those of one value under other labels, and four first lines of tables naming no column the read names.
 * Asked, the write of each line whose value it hands on, and of each it shows of a unit; of one it only counts, its document's version alone.
 */
export async function readLinesAsRows(db: Executor, read: StoreRead & LinesAsRows & Pick<HoldsAt, 'day'> & SaidAsked) {
    checkRead(read, [...lineNames(read), ...columnNamesOf(read), read.day]);
    const asked = read.saidIn === true;
    const named = namedLines(db, read);
    const { headed, hasColumns, shaped } = named;
    const valueAt = read.value === undefined ? undefined : columnAt(headed.head, read.value);
    const unitAt = read.unit === undefined ? undefined : columnAt(headed.head, read.unit);
    // A table that names every column the read names: its cells' conditions', its value's and its unit's.
    const namesAll = and(hasColumns, valueAt === undefined ? undefined : sql`${valueAt} IS NOT NULL`, unitAt === undefined ? undefined : sql`${unitAt} IS NOT NULL`)!;
    const numbered = and(sql`${headed.lineNo} > 1`, lineNumbersIn(headed.lineNo, read))!;
    // The rule ranks a unit's lines before their cells' conditions: what holds first, then what the filter keeps of it. A unit none of
    // whose lines the conditions keep gives nothing, so its lines are read for no unit but one of which a line passes them.
    const kept = and(namesAll, numbered, shaped)!;
    const matched = and(...(read.cells ?? []).map((condition) => cellHolds(headed.head, headed.cells, condition))) ?? sql`true`;
    // A unit's text as lines are made one by it, a name's tag in it in one writing; none for a line of no unit, which stands alone.
    const unitKey = unitAt === undefined ? sql<string | null>`NULL::pg_catalog.text`
        : sql<string | null>`NULLIF(pg_catalog.lower(pg_catalog.btrim(${inOneWriting(sql`(${headed.cells})[${unitAt}]`)})), '')`;
    const ofKeptUnit = read.cells === undefined || read.cells.length === 0 ? undefined
        : sql`(${matched} OR ${unitKey} IN (SELECT ${unitKey} FROM ${headed} WHERE ${kept} AND ${matched}))`;
    const candidates = db.$with('candidates').as(db.select({
        projectId: headed.projectId, clusterId: headed.clusterId, documentId: headed.documentId, ownerKind: headed.ownerKind, ownerId: headed.ownerId,
        spacePublication: headed.spacePublication, speaker: headed.speaker, tableNo: headed.tableNo, lineNo: headed.lineNo, page: headed.page, ordinal: headed.ordinal,
        receivedTicket: headed.receivedTicket, versionTicket: headed.versionTicket, version: headed.version,
        value: (valueAt === undefined ? sql<string | null>`NULL::pg_catalog.text` : sql<string | null>`(${headed.cells})[${valueAt}]`).as('value'),
        unit: (unitAt === undefined ? sql<string | null>`NULL::pg_catalog.text` : sql<string | null>`(${headed.cells})[${unitAt}]`).as('unit'),
        labels: labelsOf(headed.cells, headed.head, read.labels).as('labels'),
        unitKey: unitKey.as('unit_key'), documentDay: headed.documentDay, statedDay: headed.statedDay, administered: headed.administered, writerKey: headed.writerKey,
        matched: sql<boolean>`${matched}`.as('matched'),
        attested: sql<boolean>`COALESCE(${headed.dayStated}, false)`.as('attested'), covers: coversOf(sql`${headed.documentPeriod}`).as('covers'),
        writer: sql<string>`${headed.ownerKind} || ':' || ${headed.ownerId}`.as('writer'),
        // A line's place among its unit's, the latest stated first -- its document's day, its receipt, its place in it --: its statement to the kernel.
        stated: (unitAt === undefined ? sql<number>`1` : sql<number>`(pg_catalog.row_number() OVER (PARTITION BY ${unitKey} ORDER BY ${headed.statedDay} DESC,
            ${headed.versionTicket} DESC NULLS LAST, ${headed.receivedTicket} DESC, ${headed.tableNo} DESC, ${headed.lineNo} DESC))::pg_catalog.int4`).as('stated'),
    }).from(headed).where(and(kept, ofKeptUnit)));
    // Each unit's values at the day by the rule of proof, its lines its statements of one field, none of its own period, a count's lines of no
    // value one; a line of a document replaced, or closed by another writer under a closing grant of its Space, as a record's statement is:
    // the front's values, the latest stated first, each with its lines; none where none holds. No unit asked, no line reaches it. A line's
    // value is its cell with the spaces at its ends aside, which a computation reads past (private.ts, cellOperand), and a name's tag in it in one
    // writing; its letters' case kept.
    const grants = grantsOf(db, read);
    const lineGrants = (ofSpace: boolean) => sql`ARRAY(SELECT g.grant_id FROM (${grants}) AS g WHERE g.writers OPERATOR(pg_catalog.&&)
        ARRAY[CASE WHEN c.owner_kind = 'app' THEN c.owner_id END, c.writer_key]${ofSpace ? sql` AND g.cluster_id = c.cluster_id` : sql``})`;
    const fronts = db.$with('fronts', { unit: sql<string>`front_unit`.as('front_unit'), values: sql<unknown>`front_values`.as('front_values') })
        .as(sql`SELECT li.unit_key AS front_unit, ${unitFront((name) => itemsOf('li', sql`li.stated`, name), { day: sql`${read.day}::pg_catalog.date`, heldFrom: sql`NULL::pg_catalog.date`,
            heldTo: sql`NULL::pg_catalog.date`, each: sql`false`, flow: sql`false`, commonOrder: sql`false`, referenced: sql`false`, standings: false })}
            -> 'front' -> 0 -> 'values' AS front_values
        FROM (WITH RECURSIVE ${replacementsOf(readableDocuments(db, read), grants, sql`${replacedAs(sql`c.document_id`, sql`c.version`, sql`c.owner_kind`, sql`c.owner_id`, sql`c.writer_key`, sql`c.cluster_id`)} FROM ${candidates} AS c`,
            sql`NULL::pg_catalog.text`, sql`false`)}
            SELECT c.unit_key, c.stated AS statement, c.stated, 'value'::pg_catalog.text AS field, COALESCE(pg_catalog.btrim(${inOneWriting(sql`c.value`)}), '') AS value,
                NULL::pg_catalog.text AS wrong,
                'states'::pg_catalog.text AS kind, c.document_id AS space, c.stated::pg_catalog.text AS record, c.document_id AS document, c.document_id AS source,
                c.writer, ${lineGrants(false)} AS named, ${lineGrants(true)} AS covered, c.administered, c.stated_day AS day, c.attested, c.covers,
                NULL::pg_catalog.daterange AS period, NULL::pg_catalog.text AS list, NULL::pg_catalog.date AS occurs, p.by_document AS replaced_by,
                p.because AS replaced_because, p.day AS replaced_day, p.writer AS replaced_writer, p.mandated AS replaced_mandated
            FROM ${candidates} AS c LEFT JOIN replaced AS p ON p.of_document = c.document_id
            WHERE ${unitAt === undefined ? sql`false` : sql`c.unit_key IS NOT NULL`}) AS li GROUP BY li.unit_key`);
    // Each line's place: taken (1) alone, or as its unit's one value's latest stated line; beside such a line (2); of a unit of several values
    // (3); of a unit no value of which holds at the day, each holding from a later one (4).
    const placed = db.$with('placed').as(db.select({
        ...fieldsOf(candidates, [...LINE_ROW_FIELDS, 'versionTicket', 'unitKey', 'documentDay', 'stated', 'matched'] as const),
        place: (unitAt === undefined ? sql<number>`1` : sql<number>`(CASE WHEN ${candidates.unitKey} IS NULL THEN 1 WHEN ${fronts.values} IS NULL THEN 4
            WHEN pg_catalog.jsonb_array_length(${fronts.values}) > 1 THEN 3 WHEN (${fronts.values} -> 0 -> 'records' -> 0 ->> 1)::pg_catalog.int4 = ${candidates.stated}
            THEN 1 ELSE 2 END)::pg_catalog.int4`).as('place'),
        // Of a unit of one value, whether a line gives that value, one of its records, or one it superseded: what a line labelled otherwise says.
        superseded: (unitAt === undefined ? sql<boolean>`false` : sql<boolean>`(${fronts.values} IS NOT NULL AND pg_catalog.jsonb_array_length(${fronts.values}) = 1
            AND ${candidates.stated}::pg_catalog.text NOT IN (SELECT e ->> 1 FROM pg_catalog.jsonb_array_elements(${fronts.values} -> 0 -> 'records') AS e))`).as('superseded'),
    }).from(candidates).leftJoin(fronts, eq(fronts.unit, candidates.unitKey)));
    // Of each unit of several values a line of which, in front, the cells' conditions keep, each value's latest stated line, its document's
    // facts and declared speaker beside it, the values in the front's order; the units by their text: no minted id orders what is shown.
    const twice = db.$with('twice', {
        unitKey: sql<string>`unit_key`.as('unit_key'), unit: sql<string>`unit`.as('unit'), line: sql<StatedLine>`line`.as('line'),
        unitNth: sql<number>`unit_nth`.as('unit_nth'), valueNth: sql<number>`value_nth`.as('value_nth'), valuesTotal: sql<number>`values_total`.as('values_total'),
        version: sql<number>`document_version`.as('document_version'),
    }).as(sql`SELECT f.front_unit AS unit_key, c.unit, pg_catalog.jsonb_build_object('projectId', c.project_id, 'clusterId', c.cluster_id, 'documentId', c.document_id,
            'ownerKind', c.owner_kind, 'ownerId', c.owner_id, 'spacePublication', c.space_publication, 'speaker', c.speaker, 'tableNo', c.table_no,
            'lineNo', c.line_no, 'cell', c.value, 'day', c.document_day${asked ? sql`, 'version', c.version, 'ordinal', c.ordinal` : sql``}) AS line,
            (pg_catalog.dense_rank() OVER (ORDER BY f.front_unit))::pg_catalog.int4 AS unit_nth, v.nth::pg_catalog.int4 AS value_nth,
            pg_catalog.jsonb_array_length(f.front_values) AS values_total, c.version AS document_version
        FROM ${fronts} AS f CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(f.front_values) WITH ORDINALITY AS v(value, nth)
        JOIN ${candidates} AS c ON c.unit_key = f.front_unit AND c.stated = (v.value -> 'records' -> 0 ->> 1)::pg_catalog.int4
        WHERE pg_catalog.jsonb_array_length(f.front_values) > 1 AND EXISTS (SELECT 1 FROM ${candidates} AS k WHERE k.unit_key = f.front_unit AND k.matched
            AND k.stated::pg_catalog.text IN (SELECT e ->> 1 FROM pg_catalog.jsonb_path_query(f.front_values, 'lax $[*].records[*]') AS e))`);
    // Each unit's lines of one value or that it took the place of, by their labels, a name in them in one writing, the latest stated first; and the labels that lines
    // write under two of a name's tags, as a reply gives them (nameTags.ts, asShown).
    const labelled = db.$with('labelled', {
        unitKey: sql<string>`unit_key`.as('unit_key'), shown: sql<string>`shown`.as('shown'), written: sql<string>`written`.as('written'), twoWays: sql<boolean>`two_ways`.as('two_ways'),
    }).as(sql`SELECT q.*, pg_catalog.row_number() OVER w AS labels_nth, pg_catalog.min(q.written) OVER g <> pg_catalog.max(q.written) OVER g AS two_ways
        FROM (SELECT o.*, pg_catalog.to_jsonb(o.labels)::pg_catalog.text AS written, ${inOneWriting(sql`pg_catalog.to_jsonb(o.labels)::pg_catalog.text`)} AS shown
            FROM ${placed} AS o WHERE o.place IN (1, 2) AND o.unit_key IS NOT NULL) AS q WINDOW g AS (PARTITION BY q.unit_key, q.shown), w AS (g ORDER BY q.stated)`);
    const renamed = db.$with('renamed', { unitKey: sql<string>`unit_key`.as('unit_key'), shown: sql<string>`shown`.as('shown'), labels: sql<unknown>`labels`.as('labels') })
        .as(sql`SELECT n.unit_key, n.shown, ${asShown(read.scope.projectId, sql`pg_catalog.array_agg(DISTINCT n.written)`, read.leaves)}::pg_catalog.jsonb AS labels FROM ${labelled} AS n WHERE n.two_ways GROUP BY 1, 2`);
    const labelsGiven = (line: string) => sql`COALESCE((SELECT r.labels FROM ${renamed} AS r WHERE r.unit_key = ${sql.raw(line)}.unit_key AND r.shown = ${inOneWriting(sql`pg_catalog.to_jsonb(${sql.raw(line)}.labels)::pg_catalog.text`)}),
        pg_catalog.to_jsonb(${sql.raw(line)}.labels))`;
    // Of each unit of one value a line of which, taken, the cells' conditions keep, where its lines show other labels: each labels' latest stated
    // line, the one taken first, its labels carried, compared here, and what it holds -- taken, the value taken, or a value it superseded.
    const relabelled = db.$with('relabelled', {
        unitKey: sql<string>`unit_key`.as('unit_key'), unit: sql<string>`unit`.as('unit'), line: sql<LabelledLine>`line`.as('line'),
        unitNth: sql<number>`unit_nth`.as('unit_nth'), lineNth: sql<number>`line_nth`.as('line_nth'), linesTotal: sql<number>`lines_total`.as('lines_total'),
    }).as(sql`SELECT g.unit_key, g.unit, g.line, (pg_catalog.dense_rank() OVER (ORDER BY g.unit_key))::pg_catalog.int4 AS unit_nth, g.line_nth, g.lines_total
        FROM (SELECT p.unit_key, p.unit, pg_catalog.jsonb_build_object('projectId', p.project_id, 'clusterId', p.cluster_id, 'documentId', p.document_id,
                'ownerKind', p.owner_kind, 'ownerId', p.owner_id, 'spacePublication', p.space_publication, 'speaker', p.speaker, 'tableNo', p.table_no,
                'lineNo', p.line_no, 'cell', p.value, 'labels', ${labelsGiven('p')}, 'day', p.document_day,
                'holds', CASE WHEN p.place = 1 THEN 'taken' WHEN p.superseded THEN 'superseded' ELSE 'same' END${asked ? sql`, 'version', p.version, 'ordinal', p.ordinal` : sql``}) AS line,
                (pg_catalog.row_number() OVER (PARTITION BY p.unit_key ORDER BY p.stated))::pg_catalog.int4 AS line_nth,
                (pg_catalog.count(*) OVER (PARTITION BY p.unit_key))::pg_catalog.int4 AS lines_total
            FROM ${labelled} AS p WHERE p.labels_nth = 1) AS g
        WHERE g.lines_total > 1 AND EXISTS (SELECT 1 FROM ${placed} AS k WHERE k.unit_key = g.unit_key AND k.place = 1 AND k.matched)`);
    // Every writing of each unit told below, and of each of its values, as they are compared: the line that a value is told by, its latest stated, may write the name by the tag that its reader is not
    // shown it by (nameTags.ts, asShown).
    const compared = (value: SQL) => sql`pg_catalog.btrim(${inOneWriting(value)})`;
    const writings = db.$with('writings', {
        unitKey: sql<string>`unit_key`.as('unit_key'), value: sql<string>`value`.as('value'), values: sql<string[]>`values_written`.as('values_written'), units: sql<string[]>`units_written`.as('units_written'),
    }).as(sql`SELECT c.unit_key, ${compared(sql`c.value`)} AS value, pg_catalog.array_agg(DISTINCT c.value) AS values_written, pg_catalog.array_agg(DISTINCT c.unit) AS units_written
        FROM ${candidates} AS c WHERE c.unit_key IN (SELECT w.unit_key FROM ${twice} AS w WHERE w.unit_nth <= ${TWICE_SHOWN}::pg_catalog.int4
            UNION ALL SELECT r.unit_key FROM ${relabelled} AS r WHERE r.unit_nth <= ${TWICE_SHOWN}::pg_catalog.int4) GROUP BY 1, 2`);
    const unitGiven = (of: string, nth: string) => asShown(read.scope.projectId, sql`pg_catalog.array_agg(${sql.raw(`${of}.unit ORDER BY ${of}.${nth}`)}) || (SELECT pg_catalog.array_agg(x.unit)
        FROM ${writings} AS o CROSS JOIN LATERAL pg_catalog.unnest(o.units_written) AS x(unit) WHERE o.unit_key = pg_catalog.min(${sql.raw(of)}.unit_key))`, read.leaves);
    const valueGiven = sql`pg_catalog.jsonb_build_object('cell', ${asShown(read.scope.projectId, sql`pg_catalog.array_prepend(w.line ->> 'cell', (SELECT o.values_written FROM ${writings} AS o
        WHERE o.unit_key = w.unit_key AND o.value = ${compared(sql`(w.line ->> 'cell')`)}))`, read.leaves)})`;
    // The rows in the order their versions were received, then the census's: what a computation takes, in an order no minted id decides.
    const page = db.$with('page').as(db.select(fieldsOf(placed, [...LINE_ROW_FIELDS, 'versionTicket', 'unitKey'] as const)).from(placed).where(and(eq(placed.place, 1), placed.matched))
        .orderBy(asc(placed.versionTicket), asc(placed.documentId), asc(placed.tableNo), asc(placed.lineNo)).limit(LINES_AS_ROWS_MOST + 1));
    // The write a line's passage was masked in, by its document and its place, columns of a row or members of a line: of a line whose value is handed on, and
    // of one shown. One lookup each by its key, a few thousand at the most; of a line only counted, of which nothing is given but that it is there, none.
    const written = (documentId: string, ordinal: string) => sql`(${writeOfPassage(db, read.scope.projectId, documentId, ordinal)})`;
    const shownLine = (line: string) => (!asked ? sql.raw(line) : sql`${sql.raw(line)} || pg_catalog.jsonb_build_object('write', ${written(`(${line} ->> 'documentId')`, `(${line} ->> 'ordinal')::pg_catalog.int4`)})`);
    const numberedPage = db.$with('numbered').as(db.select({
        ...fieldsOf(page, [...LINE_ROW_FIELDS, 'versionTicket'] as const), nth: nthOf([page.versionTicket, page.documentId, page.tableNo, page.lineNo]),
        ...(unitAt === undefined ? {} : { labels: sql<string[]>`(CASE WHEN ${page.unitKey} IS NULL THEN ${page.labels} ELSE ARRAY(SELECT pg_catalog.jsonb_array_elements_text(${labelsGiven('page')})) END)`.as('labels') }),
        write: (asked && read.value !== undefined ? sql<string | null>`${written('page.document_id', 'page.ordinal')}` : sql<string | null>`NULL::pg_catalog.text`).as('line_write'),
    }).from(page));
    const placedAt = (place: number) => sql<number>`(SELECT pg_catalog.count(*) FROM ${placed} WHERE ${placed.place} = ${sql.raw(String(place))} AND ${placed.matched})::pg_catalog.int4`;
    const counts = db.$with('counts').as(db.select({
        taken: placedAt(1).as('taken'), repeated: placedAt(2).as('repeated'), later: placedAt(4).as('later'),
        tablesWithout: sql<number>`(pg_catalog.count(DISTINCT (${headed.documentId}, ${headed.tableNo})) FILTER (WHERE ${numbered} AND NOT ${namesAll}))::pg_catalog.int4`.as('tables_without'),
        otherShape: counted(and(namesAll, numbered, not(shaped))).as('other_shape'),
        headsWithout: headsWithoutOf(db, read, headed, and(numbered, not(namesAll))!).as('heads_without'),
        statedTwice: sql<StatedTwice[] | null>`(SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('unit', u.unit, 'values', u.shown, 'valuesTotal', u.values_total)
            ORDER BY u.unit_nth) FROM (
            SELECT w.unit_nth, ${unitGiven('w', 'value_nth')} AS unit, pg_catalog.min(w.values_total) AS values_total,
                pg_catalog.jsonb_agg(${shownLine('w.line')} || ${valueGiven} ORDER BY w.value_nth) FILTER (WHERE w.value_nth <= ${TWICE_SHOWN}::pg_catalog.int4) AS shown
            FROM ${twice} AS w WHERE w.unit_nth <= ${TWICE_SHOWN}::pg_catalog.int4 GROUP BY w.unit_nth) AS u)`.as('stated_twice'),
        unitsStatedTwice: sql<number>`(SELECT pg_catalog.count(DISTINCT w.unit_key) FROM ${twice} AS w)::pg_catalog.int4`.as('units_stated_twice'),
        labelledTwice: sql<LabelledTwice[] | null>`(SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('unit', u.unit, 'lines', u.shown, 'linesTotal', u.lines_total)
            ORDER BY u.unit_nth) FROM (
            SELECT r.unit_nth, ${unitGiven('r', 'line_nth')} AS unit, pg_catalog.min(r.lines_total) AS lines_total,
                pg_catalog.jsonb_agg(${shownLine('r.line')} ORDER BY r.line_nth) FILTER (WHERE r.line_nth <= ${TWICE_SHOWN}::pg_catalog.int4) AS shown
            FROM ${relabelled} AS r WHERE r.unit_nth <= ${TWICE_SHOWN}::pg_catalog.int4 GROUP BY r.unit_nth) AS u)`.as('labelled_twice'),
        unitsLabelledTwice: sql<number>`(SELECT pg_catalog.count(DISTINCT r.unit_key) FROM ${relabelled} AS r)::pg_catalog.int4`.as('units_labelled_twice'),
        // Every document a line of the read is of, by the version read: taken or repeating a unit, as the cells' conditions keep it, or a
        // value's of a unit stated twice.
        matched: sql<Array<[string, number]> | null>`(SELECT pg_catalog.jsonb_agg(DISTINCT pg_catalog.jsonb_build_array(x.document_id, x.version)) FROM (
            SELECT c.document_id, c.version FROM ${placed} AS c WHERE c.matched AND c.place IN (1, 2)
            UNION SELECT w.line ->> 'documentId', w.document_version FROM ${twice} AS w) AS x)`.as('matched'),
        // And, asked, the documents of the others its counts are made of, by the version read: of a line of a later day, and of the one taken in the place of a
        // line the cells' conditions keep, which they may leave out.
        beside: (!asked ? sql<Array<[string, number]> | null>`NULL::pg_catalog.jsonb` : sql<Array<[string, number]> | null>`(SELECT pg_catalog.jsonb_agg(DISTINCT pg_catalog.jsonb_build_array(c.document_id, c.version))
            FROM ${placed} AS c WHERE (c.place = 1 AND NOT c.matched) OR (c.place = 4 AND c.matched))`).as('beside_matched'),
        ...FIRST,
    }).from(headed));
    const { rows, counts: tallies } = countedPage(await db.with(named.lines, named.headed, candidates, fronts, placed, twice, labelled, renamed, relabelled, writings, page, numberedPage, counts)
        .select({
            counts: fieldsOf(counts, ['taken', 'repeated', 'later', 'tablesWithout', 'otherShape', 'headsWithout', 'statedTwice', 'unitsStatedTwice', 'labelledTwice',
                'unitsLabelledTwice', 'matched', 'beside', 'one'] as const),
            numbered: fieldsOf(numberedPage, [...LINE_ROW_FIELDS, 'write', 'nth'] as const),
        }).from(counts)
        .fullJoin(numberedPage, eq(numberedPage.nth, counts.one))
        .orderBy(asc(numberedPage.versionTicket), asc(numberedPage.documentId), asc(numberedPage.tableNo), asc(numberedPage.lineNo)));
    // Every line a unit stated twice or labelled otherwise names is a row of a document the statement read under the rule: the kernel decides each again.
    for (const unit of tallies.statedTwice ?? []) readableRows(unit.values, documentReadFacts, read);
    for (const unit of tallies.labelledTwice ?? []) readableRows(unit.lines, documentReadFacts, read);
    return { rows: readableRows(rows, documentReadFacts, read), counts: tallies };
}
/** The units a read shows at most of those stated twice, and of each unit its values: provisional. */
export const TWICE_SHOWN = 4;
/**
 * A line as a unit stated twice names it: its document's facts and declared speaker, its address, its value's cell, a name in it by the tag that its reader is
 * shown it by (nameTags.ts, asShown), its document's day; and, asked, its document's version and its write.
 */
export type StatedLine = {
    readonly projectId: string; readonly clusterId: string; readonly documentId: string; readonly ownerKind: string; readonly ownerId: string;
    readonly spacePublication: unknown; readonly speaker: string | null; readonly tableNo: number; readonly lineNo: number; readonly cell: string | null;
    readonly day: string | null; readonly version?: number; readonly write?: string | null;
};
/** A unit whose lines give values no proof orders at the day: its text, a name in it so too, each value's latest stated line, the latest stated first, how many. */
export type StatedTwice = { readonly unit: string; readonly values: readonly StatedLine[]; readonly valuesTotal: number };
/** A line of a unit labelled otherwise: as a unit stated twice names one, its labels beside it, and whether it is taken, gives the value taken, or one it superseded. */
export type LabelledLine = StatedLine & { readonly labels: readonly string[]; readonly holds: 'taken' | 'same' | 'superseded' };
/** A unit of one value whose lines show other labels: its text, a name in it so too, each labels' latest stated line, the one taken first, how many. */
export type LabelledTwice = { readonly unit: string; readonly lines: readonly LabelledLine[]; readonly linesTotal: number };
const LINE_ROW_FIELDS = ['projectId', 'clusterId', 'documentId', 'ownerKind', 'ownerId', 'spacePublication', 'speaker', 'version', 'tableNo', 'lineNo', 'page', 'ordinal',
    'value', 'unit', 'labels'] as const;

// ------------------------------------------------------------------------------------------------------------- the writes rows name

/**
 * The writes a masker's call reads the Tier 3 values of, as the call carries them, and every wrap that opens their dictionaries; asked in
 * clear, its release and the namespaces of the writes the clear does not take, whose steps the plan's rendering holds back.
 */
export type NamedWrites = {
    readonly writes: readonly DerivedSourceWrite[]; readonly sourceKeys: readonly WireWrap[]; readonly release?: ClearRelease; readonly heldBack?: readonly string[];
};

/** A row that names a namespace, by its own facts: a document, for its passages and its brief, or a record. */
type WitnessKind = 'document' | 'record';
const WITNESS_FIELDS = ['ns', 'kind', 'projectId', 'clusterId', 'id', 'ownerKind', 'ownerId', 'deletedAt', 'deletionClaim', 'spacePublication'] as const;
const MARKED_WITNESS_FIELDS = [...WITNESS_FIELDS, 'clear'] as const;
/** A witness's facts, as `decideMemoryRead` reads them: a document's own, never deleted; a record by its own row's. */
function witnessFacts(row: { kind: WitnessKind; projectId: string; clusterId: string; id: string; ownerKind: string; ownerId: string;
    deletedAt: unknown; deletionClaim: string | null; spacePublication: unknown }): StoredMemoryReadFacts {
    if (row.kind === 'document') return documentReadFacts({ ...row, documentId: row.id });
    return memoryReadFacts({ ...row, memoryId: row.id, deletedAt: row.deletedAt as Date | null });
}

/** A write a statement read for a masker's call: its namespace, family and Space, its pieces in hex in order, and its Space's wraps in service or retired. */
export type NamedWriteRow = {
    readonly ns: string; readonly memoryId: string; readonly space: string; readonly pieces: readonly string[];
    readonly wraps: ReadonlyArray<readonly [number, string, number, string, string]>;
};

/**
 * The dictionaries of the namespaces a condition on their column holds, in a Space of the read, each write's pieces in order, beside the
 * wraps of its Space, in service or retired (namedWritesOf keeps those of its pieces' epochs): the one reading of the writes a source names.
 */
export function dictionariesOf(db: Executor, read: Pick<StoreRead, 'scope'>, named: (ns: AnyPgColumn) => SQL) {
    const dictionaries = db.$with('dictionaries').as(db.select({
        ns: sql<string>`${familyTier3Dictionaries.ns}`.as('dictionary_ns'), memoryId: sql<string>`${familyTier3Dictionaries.memoryId}`.as('memory_id'),
        space: sql<string>`${familyTier3Dictionaries.clusterId}`.as('space'),
        pieces: sql<string[]>`pg_catalog.array_agg(pg_catalog.encode(${familyTier3Dictionaries.ciphertext}, 'hex') ORDER BY ${familyTier3Dictionaries.piece})`.as('pieces'),
    }).from(familyTier3Dictionaries)
        .where(and(eq(familyTier3Dictionaries.projectId, read.scope.projectId), named(familyTier3Dictionaries.ns), anyOf(familyTier3Dictionaries.clusterId, read.scope.clusterIds)))
        .groupBy(familyTier3Dictionaries.ns, familyTier3Dictionaries.memoryId, familyTier3Dictionaries.clusterId));
    const wraps = db.select({
        wraps: sql`coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(${enclaveWraps.purpose}, ${enclaveWraps.clusterId}, ${enclaveWraps.counter}, ${enclaveWraps.keyId},
            pg_catalog.encode(${enclaveWraps.ciphertext}, 'hex')) ORDER BY ${enclaveWraps.counter}, ${enclaveWraps.keyId}), '[]'::pg_catalog.jsonb)`,
    }).from(enclaveWraps).where(and(eq(enclaveWraps.projectId, read.scope.projectId), eq(enclaveWraps.scope, dictionaries.space), sql`${enclaveWraps.purpose} IN (2, 4)`));
    const joined = { memoryId: dictionaries.memoryId, space: dictionaries.space, pieces: dictionaries.pieces, wraps: sql<NamedWriteRow['wraps']>`(${wraps})` };
    return { dictionaries, joined };
}

/**
 * In one statement, the writes of the namespaces asked that a row the reader may read names -- a passage, a brief, a record, one such row
 * decided again by the kernel --, their dictionaries in a Space of the read (dictionariesOf); and for a plan asked in clear (`clear`), the
 * levels read again and its audit line, its release handed back with a write.
 */
export async function readNamedWrites(db: Executor, read: StoreRead & { readonly namespaces: readonly string[] },
    clear?: { readonly read: ClearRead; readonly results: ReadonlyArray<readonly string[]> }): Promise<NamedWrites> {
    checkRead(read, read.namespaces);
    const asked = [...new Set(read.namespaces)];
    const { named, witness } = witnessesOf(db, read, asked);
    const projectId = read.scope.projectId;
    const { dictionaries, joined } = dictionariesOf(db, read, (ns) => anyOf(ns, asked));
    // A masked plan takes its witnesses by the rule alone, as every read does; one asked in clear marks each for the clear.
    if (clear === undefined) {
        const rows = await db.with(named, witness, dictionaries).select({ ...fieldsOf(witness, WITNESS_FIELDS), ...joined })
            .from(witness).innerJoin(dictionaries, eq(dictionaries.ns, witness.ns)).orderBy(asc(witness.ns));
        return namedWritesOf(readableRows(rows, witnessFacts, read));
    }
    const marked = markedWitnesses(db, read, witness);
    const levels = db.$with('levels', { switches: sql<unknown>`switches`.as('switches') }).as(sql`${levelsRead(db, projectId, clear.read, read.scope.clusterIds)}`);
    // The writings and the results let out are the clear's alone: a write the read cone reads under its forbidden level counts none, and
    // a result none that read one, which the masker renders not_held (each result by the namespaces of the writes it read, its own and its inputs').
    const held = clearRows(DOCUMENT_READ_COLUMNS, read.reader, read.scope.clusterIds) !== undefined;
    const places: number[] = [];
    const namespaces: string[] = [];
    clear.results.forEach((writes, at) => { for (const ns of writes) { places.push(at); namespaces.push(ns); } });
    const released = !held ? sql`${String(clear.results.length)}::pg_catalog.text` : sql`(SELECT pg_catalog.count(*) FROM pg_catalog.generate_series(0, ${clear.results.length - 1}) AS h (at)
        WHERE NOT EXISTS (SELECT 1 FROM ROWS FROM (pg_catalog.unnest(${sql.param(places)}::pg_catalog.int4[]), pg_catalog.unnest(${sql.param(namespaces)}::pg_catalog.text[])) AS r (at, ns)
            WHERE r.at = h.at AND NOT EXISTS (SELECT 1 FROM ${marked} w WHERE w.ns = r.ns AND w.clear)))`;
    const audit = db.$with('served_audit', { id: sql<string>`id`.as('id') }).as(sql`${servedInClear(projectId, clear.read, levels,
        servedCounts(sql`0`, sql`(SELECT pg_catalog.count(DISTINCT w.ns) FROM ${marked} w${held ? sql` WHERE w.clear` : sql``})`, released))}`);
    const rows = await db.with(named, witness, marked, dictionaries, levels, audit).select({
        ...fieldsOf(marked, MARKED_WITNESS_FIELDS), ...joined, release: sql<unknown>`(SELECT ${releaseColumn(sql`${audit}`)} FROM ${levels} l)`,
    }).from(marked).innerJoin(dictionaries, eq(dictionaries.ns, marked.ns)).orderBy(asc(marked.ns));
    const readable = clearHeldRows(rows, witnessFacts, read);
    const release = rows[0] === undefined ? undefined : releaseOf(rows[0].release, clear.read);
    return { ...namedWritesOf(readable), ...(release === undefined ? {} : { release }), heldBack: [...new Set(readable.filter((row) => !row.clear).map((row) => row.ns))] };
}

/** The writes of the witnessed rows as the masker's call carries them, and the wraps of the epochs their pieces are under, each once. */
export function namedWritesOf(readable: readonly NamedWriteRow[]): NamedWrites {
    const bytes = (hex: string) => Buffer.from(hex, 'hex');
    const writes = readable.map((row) => ({ memoryId: row.memoryId, namespace: row.ns, space: row.space, dictionary: row.pieces.map((hex) => bytes(hex).toString('base64url')) }));
    // The wraps of the epochs the pieces are under, each once: a Space's epochs are few, and the masker opens the one it holds.
    const epochs = new Set(readable.flatMap((row) => row.pieces.map((hex) => `${row.space}\u0000${blobEpochOf(bytes(hex))}`)));
    const keys = new Map<string, WireWrap>();
    for (const [purpose, space, counter, kid, hex] of readable.flatMap((row) => row.wraps)) {
        if (epochs.has(`${space}\u0000${counter}`)) keys.set(`${purpose}\u0000${space}\u0000${counter}\u0000${kid}`, { purpose: purpose as 2 | 4, space, counter, kid, blob: bytes(hex).toString('base64url') });
    }
    return { writes, sourceKeys: [...keys.values()] };
}

/**
 * The rows the reader may read that name a namespace of `asked` as their own -- a passage its page's write, a document its brief's, a
 * record its own --, each under the read rule; of each namespace the first by its kind, its Space and its id (`witness`), whose facts the
 * kernel decides again (witnessFacts). The one copy of "a readable row names it as its own".
 */
function witnessesOf(db: Executor, read: StoreRead, asked: readonly string[]) {
    // A passage names its page's write, a document its brief's: each by its document's facts, the rule's on the document.
    const byPassages = db.select({
        ns: sql<string>`${passages.tier3Ns}`.as('ns'), kind: sql<WitnessKind>`'document'::pg_catalog.text`.as('kind'),
        projectId: sql<string>`${documents.projectId}`.as('project_id'), clusterId: sql<string>`${documents.clusterId}`.as('cluster_id'),
        id: sql<string>`${documents.documentId}`.as('id'),
        ownerKind: sql<string>`${documents.ownerKind}`.as('owner_kind'), ownerId: sql<string>`${documents.ownerId}`.as('owner_id'),
        deletedAt: sql<unknown>`NULL::pg_catalog.timestamptz`.as('deleted_at'), deletionClaim: sql<string | null>`NULL::pg_catalog.text`.as('deletion_claim'),
        spacePublication: jsonbAsStored(documents.spacePublication).as('space_publication'),
    }).from(passages).innerJoin(documents, and(eq(documents.projectId, passages.projectId), eq(documents.documentId, passages.documentId)))
        .where(and(...readRuleConditions(DOCUMENT_READ_COLUMNS, read.reader, read.scope, read.filters), anyOf(passages.tier3Ns, asked)));
    const byBriefs = db.select({
        ns: sql<string>`${documents.briefNs}`.as('ns'), kind: sql<WitnessKind>`'document'::pg_catalog.text`.as('kind'),
        projectId: sql<string>`${documents.projectId}`.as('project_id'), clusterId: sql<string>`${documents.clusterId}`.as('cluster_id'),
        id: sql<string>`${documents.documentId}`.as('id'),
        ownerKind: sql<string>`${documents.ownerKind}`.as('owner_kind'), ownerId: sql<string>`${documents.ownerId}`.as('owner_id'),
        deletedAt: sql<unknown>`NULL::pg_catalog.timestamptz`.as('deleted_at'), deletionClaim: sql<string | null>`NULL::pg_catalog.text`.as('deletion_claim'),
        spacePublication: jsonbAsStored(documents.spacePublication).as('space_publication'),
    }).from(documents).where(and(...readRuleConditions(DOCUMENT_READ_COLUMNS, read.reader, read.scope, read.filters), anyOf(documents.briefNs, asked)));
    const byRecords = db.select({
        ns: sql<string>`${memories.tier3Ns}`.as('ns'), kind: sql<WitnessKind>`'record'::pg_catalog.text`.as('kind'),
        projectId: sql<string>`${memories.projectId}`.as('project_id'), clusterId: sql<string>`${memories.clusterId}`.as('cluster_id'),
        id: sql<string>`${memories.memoryId}`.as('id'),
        ownerKind: sql<string>`${memories.ownerKind}`.as('owner_kind'), ownerId: sql<string>`${memories.ownerId}`.as('owner_id'),
        deletedAt: sql<unknown>`${memories.deletedAt}`.as('deleted_at'), deletionClaim: sql<string | null>`${memories.deletionClaim}`.as('deletion_claim'),
        spacePublication: jsonbAsStored(memories.spacePublication).as('space_publication'),
    }).from(memories).where(and(...readRuleConditions(MEMORY_READ_COLUMNS, read.reader, read.scope, read.filters), anyOf(memories.tier3Ns, asked)));
    const named = db.$with('named').as(byPassages.unionAll(byBriefs).unionAll(byRecords));
    const witness = db.$with('witness').as(db.selectDistinctOn([named.ns], fieldsOf(named, WITNESS_FIELDS)).from(named)
        .orderBy(asc(named.ns), asc(named.kind), asc(named.clusterId), asc(named.id)));
    return { named, witness };
}

/**
 * The witnesses of a read that builds clear material, each with the clear's mark its predicate writes on the witness's own facts (readRule.ts,
 * clearRows), which the kernel's twin holds after: a masked read reads none.
 */
function markedWitnesses(db: Executor, read: StoreRead, witness: ReturnType<typeof witnessesOf>['witness']) {
    const facts: ReadFactColumns = {
        projectId: sql`${witness.projectId}`, clusterId: sql`${witness.clusterId}`, ownerKind: sql`${witness.ownerKind}`, ownerId: sql`${witness.ownerId}`,
        spacePublication: sql`${witness.spacePublication}`, id: sql`${witness.id}`,
    };
    return db.$with('witness_marked').as(db.select({ ...fieldsOf(witness, WITNESS_FIELDS), clear: clearColumn(facts, read.reader, read.scope.clusterIds).as('clear') }).from(witness));
}

/** A row an answer rests on, as the reply names it: a passage, a record, a table's line, or a computation's step. */
export type CitedRow = AnswerRestingRow;

/** A document by the version its lines were read in; none where no version was read. */
export type ReadDocument = readonly [documentId: string, version: number | null];

/** A handle an answer cites, with the namespaces of the writes and the documents of the table lines its computation read, its results' among them. */
export type CitedResult = { readonly handle: string; readonly writes: readonly string[]; readonly documents: ReadonlyArray<readonly [string, number]> };

/** A result as a chat's thread keeps it: as the masker sealed it, and what its computation read, which a turn asked again hands it on by. */
export type KeptResult = SealedResult & CitedResult;

/**
 * What an answer in clear names: the rows its reply shows, the rows it rests on in its order, its Tier 3 tags' namespaces but the question's,
 * the handles it cites with what each read, the card tags its text holds, and the other documents its member names or its computations read.
 */
export type AnswerNames = {
    readonly shown: ReadonlyArray<{ readonly documentId: string; readonly ordinal: number }>;
    readonly restsOn: readonly CitedRow[];
    readonly namespaces: readonly string[];
    readonly results: readonly CitedResult[];
    readonly cards: readonly string[];
    /** The identities its text names, each by its tag: a record of `supports` that names one is read again, as `beside` is, for the write it is rendered by. */
    readonly identities: readonly string[];
    /** The id of every identity whose tag its reply writes, its rows' among them: of its names, the type each is held under is read where a tag may write another. */
    readonly written: readonly string[];
    readonly documents: readonly ReadDocument[];
    /**
     * The records the rows it shows or rests on rested on -- a link of what displaced a row, what stood beside a row or a record, what closed a
     * record, the others a unit's row named --: whether the reader still reads each, by its Space and id.
     */
    readonly supports?: ReadonlyArray<readonly [space: string, record: string]>;
    /** The version the request's reads saw of each document whose rows they showed, once: a passage of another version is handed on not at all. */
    readonly versions: ReadonlyArray<readonly [documentId: string, version: number]>;
    /** A turn asked again, a history's turns: their own writes, whose values their answers write as their questions did, read though no row witnesses them. */
    readonly own?: readonly string[];
    /** The rows its audit line counts where they are no rows it shows: a history's messages. */
    readonly served?: number;
    /** The records of what stands beside the rows shown, by Space and id: read again for the write each value is rendered by. */
    readonly beside?: ReadonlyArray<{ readonly spaceId: string; readonly recordId: string }>;
};

/**
 * What an answer's rendering read of the rows it names, each a row the reader still reads: by `<document> <place>`, `<document> <table> <line>`,
 * `<Space> <record>`, a document by its id, the records beside its rows, and those its rows rested on that name an identity it does, apart
 * (`beside`); the handles whose every write a row it reads names as its own and every document of lines it still reads at the version read; the
 * card tags such a row holds; the documents it names still read, by version.
 */
export type AnswerRows = {
    readonly passages: ReadonlyMap<string, { readonly space: string; readonly text: string | null; readonly brief: string | null; readonly clear: boolean; readonly version: number }>;
    /** A document an answer rests on by its address, by its id: its brief's write, which renders what the answer read of it. */
    readonly briefs: ReadonlyMap<string, { readonly space: string; readonly writing: string | null; readonly clear: boolean; readonly version: number }>;
    readonly lines: ReadonlyMap<string, string>;
    readonly records: ReadonlyMap<string, { readonly space: string; readonly writing: string | null; readonly clear: boolean }>;
    readonly beside: ReadonlyMap<string, { readonly space: string; readonly writing: string | null; readonly pageWriting: string | null; readonly clear: boolean }>;
    readonly handed: ReadonlySet<string>;
    readonly cards: readonly string[];
    /** Each card tag held, by the rows that hold it, a passage at its version or a record: what a history's answer holds to its own rows. */
    readonly cardRows: ReadonlyMap<string, readonly CardEvidence[]>;
    readonly documents: ReadonlyMap<string, number>;
    /** Each record of its names' `supports` the reader still reads, `<Space> <record>`: that it is read, and nothing of it. */
    readonly supports: ReadonlySet<string>;
};

/** A row that holds a card tag, by its kind: a passage, `<document> <place>`, or a brief, `<document> 0`, of the version read; a record, `<Space> <record>`. */
export type CardEvidence = { readonly kind: 'passage'; readonly key: string; readonly version: number } | { readonly kind: 'record'; readonly key: string };

/** The write of the page a record of the outer statement rests on, its passage's: what values beside a row it may hold are rendered by. */
const pageWritingOf = (db: Executor) => db.select({ ns: passages.tier3Ns }).from(passages)
    .where(and(eq(passages.projectId, memories.projectId), eq(passages.documentId, memories.documentId), eq(passages.ordinal, memories.passageOrdinal)));

/**
 * After an answer's model, before its release, or for a turn asked again, in one statement, what its rendering in clear reads (clearMaterial.ts)
 * as this read still reads it -- passages, lines, records, documents, supports, under the read rule; the writes its tags and handles read where a
 * readable row names each (witnessesOf); wraps, levels, cards --, its audit line, and a release's tags the levels still let out (releasedTags),
 * by the names they are: those of one identity, or of one class at its request's generation, one name, with the identities of its class.
 * Under the rule alone, never the filters a search named: they narrowed the rows it found, and what stands beside a row, displaces it or
 * holds in its place is told whoever wrote it.
 */
export async function readAnswerMaterial(db: Executor, { reader, scope }: StoreRead, names: AnswerNames, clear: ClearRead): Promise<AnswerRows & {
    readonly material: ClearMaterial; readonly releasedTags: readonly string[]; readonly releasedNames: ReadonlyArray<{ readonly tags: readonly string[]; readonly identities: readonly string[] }>;
    readonly releaseLine: string | null;
}> {
    const passageKeys = [...names.shown, ...names.restsOn.flatMap((row) => ('ordinal' in row ? [row] : []))];
    const lineKeys = names.restsOn.flatMap((row) => ('line' in row ? [row] : []));
    const recordKeys = names.restsOn.flatMap((row) => ('recordId' in row ? [row] : []));
    const briefKeys = names.restsOn.flatMap((row) => ('ordinal' in row || 'line' in row || !('documentId' in row) ? [] : [row.documentId]));
    const besideKeys = names.beside ?? [];
    const supportKeys = names.supports ?? [];
    const resultWrites: Array<readonly [string, string]> = [];
    const resultDocuments: Array<readonly [string, string, number]> = [];
    for (const result of names.results) {
        for (const ns of result.writes) resultWrites.push([result.handle, ns]);
        for (const [documentId, version] of result.documents) resultDocuments.push([result.handle, documentId, version]);
    }
    const documentIds = [...new Set([...names.documents.map(([documentId]) => documentId), ...resultDocuments.map(([, documentId]) => documentId)])];
    const read: StoreRead = { reader, scope };
    checkRead(read, [...passageKeys.map((p) => p.documentId), ...lineKeys.map((l) => l.documentId), ...recordKeys.flatMap((r) => [r.spaceId, r.recordId]), ...briefKeys,
        ...besideKeys.flatMap((r) => [r.spaceId, r.recordId]), ...supportKeys.flat(), ...names.namespaces,
        ...names.results.map((r) => r.handle), ...resultWrites.map(([, ns]) => ns), ...names.cards, ...names.identities, ...names.written, ...documentIds, ...names.versions.map(([documentId]) => documentId),
        ...(names.own ?? [])]);
    const projectId = read.scope.projectId;
    const texts = (values: readonly string[]) => sql`${sql.param([...values])}::pg_catalog.text[]`;
    const counts = (values: readonly number[]) => sql`${sql.param([...values])}::pg_catalog.int4[]`;
    const levels = db.$with('levels', { switches: sql<unknown>`switches`.as('switches') }).as(sql`${levelsRead(db, projectId, clear, read.scope.clusterIds)}`);
    const lines = db.$with('answer_lines').as(db.select({ documentId: tableLines.documentId, tableNo: tableLines.tableNo, lineNo: tableLines.lineNo, ordinal: tableLines.ordinal })
        .from(tableLines).where(and(eq(tableLines.projectId, projectId), sql`(${tableLines.documentId}, ${tableLines.tableNo}, ${tableLines.lineNo}) IN (SELECT * FROM ROWS FROM (
            pg_catalog.unnest(${texts(lineKeys.map((l) => l.documentId))}), pg_catalog.unnest(${counts(lineKeys.map((l) => l.table))}), pg_catalog.unnest(${counts(lineKeys.map((l) => l.line))})))`)));
    const pairs = (keys: ReadonlyArray<{ readonly documentId: string; readonly ordinal: number }>) => sql`SELECT * FROM ROWS FROM (pg_catalog.unnest(${texts(keys.map((p) => p.documentId))}),
        pg_catalog.unnest(${counts(keys.map((p) => p.ordinal))}))`;
    const asked = sql`${pairs(passageKeys)} UNION SELECT ${lines.documentId}, ${lines.ordinal} FROM ${lines}`;
    const passagesRead = db.$with('answer_passages').as(db.select({
        ...documentFacts, spacePublication: jsonbAsStored(documents.spacePublication).as('space_publication'), ordinal: passages.ordinal, version: documents.version,
        textNs: passages.tier3Ns, briefNs: documents.briefNs, text: passages.text, briefText: sql<string | null>`${documents.brief}::pg_catalog.text`.as('brief_text'),
        clear: clearColumn(DOCUMENT_READ_COLUMNS, read.reader, read.scope.clusterIds).as('clear'),
    }).from(passages).innerJoin(documents, and(eq(documents.projectId, passages.projectId), eq(documents.documentId, passages.documentId)))
        .where(and(eq(passages.projectId, projectId), ...readRuleConditions(DOCUMENT_READ_COLUMNS, reader, scope),
            sql`(${passages.documentId}, ${passages.ordinal}) IN (${asked})`,
            // Of the version the request's reads saw alone: a page replaced while the model ran hands on nothing of the version read.
            sql`(${documents.documentId}, ${documents.version}) IN (SELECT * FROM ROWS FROM (pg_catalog.unnest(${texts(names.versions.map(([documentId]) => documentId))}),
                pg_catalog.unnest(${counts(names.versions.map(([, version]) => version))})))`)));
    // The documents it rests on by their addresses, each at the version the request's reads saw, as its passages are: its brief's write.
    const briefsRead = db.$with('answer_briefs').as(db.select({
        ...documentFactsAs, version: documents.version, briefNs: documents.briefNs, briefText: sql<string | null>`${documents.brief}::pg_catalog.text`.as('brief_text'),
        clear: clearColumn(DOCUMENT_READ_COLUMNS, read.reader, read.scope.clusterIds).as('clear'),
    }).from(documents).where(and(eq(documents.projectId, projectId), ...readRuleConditions(DOCUMENT_READ_COLUMNS, reader, scope),
        anyOf(documents.documentId, briefKeys),
        sql`(${documents.documentId}, ${documents.version}) IN (SELECT * FROM ROWS FROM (pg_catalog.unnest(${texts(names.versions.map(([documentId]) => documentId))}),
            pg_catalog.unnest(${counts(names.versions.map(([, version]) => version))})))`)));
    const recordsRead = db.$with('answer_records').as(db.select({
        ...memoryReadFactColumns, spacePublication: jsonbAsStored(memories.spacePublication).as('space_publication'), writing: memories.tier3Ns,
        texts: sql<string>`pg_catalog.concat_ws(' ', ${memories.content}, ${memories.evidence}, ${memories.extractedFields}::pg_catalog.text)`.as('record_texts'),
        clear: clearColumn(MEMORY_READ_COLUMNS, read.reader, read.scope.clusterIds).as('clear'),
    }).from(memories).where(and(...readRuleConditions(MEMORY_READ_COLUMNS, reader, scope),
        sql`(${memories.clusterId}, ${memories.memoryId}) IN (SELECT * FROM ROWS FROM (pg_catalog.unnest(${texts(recordKeys.map((r) => r.spaceId))}), pg_catalog.unnest(${texts(recordKeys.map((r) => r.recordId))})))`)));
    // The records of what stands beside the rows shown, and those a row rested on that name an identity the answer does, as what holds now in the
    // place of a value of the row: for the writes each value is rendered by, its own and its page's; no row an answer rests on, no card's evidence.
    const besideRead = db.$with('answer_beside').as(db.select({
        ...memoryReadFactColumns, spacePublication: jsonbAsStored(memories.spacePublication).as('space_publication'), writing: memories.tier3Ns,
        pageWriting: sql<string | null>`(${pageWritingOf(db)})`.as('page_writing'), clear: clearColumn(MEMORY_READ_COLUMNS, read.reader, read.scope.clusterIds).as('clear'),
    }).from(memories).where(and(...readRuleConditions(MEMORY_READ_COLUMNS, read.reader, read.scope),
        sql`(${memories.clusterId}, ${memories.memoryId}) IN (SELECT * FROM ROWS FROM (pg_catalog.unnest(${texts([...besideKeys.map((r) => r.spaceId), ...supportKeys.map(([space]) => space)])}),
            pg_catalog.unnest(${texts([...besideKeys.map((r) => r.recordId), ...supportKeys.map(([, record]) => record)])})))`,
        sql`(${memories.clusterId} || ' ' || ${memories.memoryId} = ANY(${texts(besideKeys.map((r) => `${r.spaceId} ${r.recordId}`))}) OR ${holdsOne(memories.tags, texts(names.identities.flatMap(tagsOfTag)))})`)));
    const documentsRead = db.$with('answer_documents').as(db.select({ ...documentFactsAs, version: documents.version }).from(documents)
        .where(and(eq(documents.projectId, projectId), ...readRuleConditions(DOCUMENT_READ_COLUMNS, read.reader, read.scope), anyOf(documents.documentId, documentIds))));
    // The records what it shows or rests on rested on, under the rule: whether each is read alone, none of their writings or texts.
    const supportsRead = db.$with('answer_supports').as(db.select({ ...memoryReadFactColumns, spacePublication: jsonbAsStored(memories.spacePublication).as('space_publication') })
        .from(memories).where(and(...readRuleConditions(MEMORY_READ_COLUMNS, read.reader, read.scope),
            sql`(${memories.clusterId}, ${memories.memoryId}) IN (SELECT * FROM ROWS FROM (pg_catalog.unnest(${texts(supportKeys.map(([space]) => space))}),
                pg_catalog.unnest(${texts(supportKeys.map(([, record]) => record))})))`)));
    const { named, witness } = witnessesOf(db, read, [...new Set([...names.namespaces, ...resultWrites.map(([, ns]) => ns)])]);
    const marked = markedWitnesses(db, read, witness);
    // The dictionaries of the answer's own Tier 3 tags' writes, never those its handles read: a result is opened from its sealed bytes alone.
    // Every material of the clear's rows alone, where its predicate is a condition: a read-cone row's level of the clear held at the material.
    const held = clearRows(DOCUMENT_READ_COLUMNS, read.reader, read.scope.clusterIds) !== undefined;
    const where = (row: string) => (held ? sql.raw(` WHERE ${row}.clear`) : sql``);
    const also = (row: string) => (held ? sql.raw(` AND ${row}.clear`) : sql``);
    const namespaces = sql`SELECT p.tier3_ns FROM ${passagesRead} p${where('p')} UNION SELECT p.brief_ns FROM ${passagesRead} p${where('p')} UNION SELECT b.brief_ns FROM ${briefsRead} b${where('b')}
        UNION SELECT r.tier3_ns FROM ${recordsRead} r${where('r')}
        UNION SELECT b.tier3_ns FROM ${besideRead} b${where('b')} UNION SELECT b.page_writing FROM ${besideRead} b${where('b')}
        UNION SELECT w.ns FROM ${marked} w WHERE w.ns = ANY(${texts(names.namespaces)})${also('w')} UNION SELECT pg_catalog.unnest(${texts(names.own ?? [])})`;
    const writings = db.$with('writings', { ns: sql<string>`ns`.as('ns') }).as(sql`${writingsRead(projectId, read.scope.clusterIds, namespaces)}`);
    const shown = names.served === undefined ? sql`(SELECT pg_catalog.count(*) FROM ${passagesRead} p WHERE (p.document_id, p.ordinal) IN (${pairs(names.shown)}))`
        : sql`${names.served}::pg_catalog.int8`;
    // A handle handed on where every write it read is still witnessed and every document of its lines still read; the rule held to below.
    const handed = sql`(SELECT pg_catalog.count(*) FROM pg_catalog.unnest(${texts(names.results.map((r) => r.handle))}) AS h (handle) WHERE NOT EXISTS (
        SELECT 1 FROM ROWS FROM (pg_catalog.unnest(${texts(resultWrites.map(([handle]) => handle))}), pg_catalog.unnest(${texts(resultWrites.map(([, ns]) => ns))})) AS r (handle, ns)
        WHERE r.handle = h.handle AND NOT EXISTS (SELECT 1 FROM ${marked} w WHERE w.ns = r.ns${also('w')})) AND NOT EXISTS (
        SELECT 1 FROM ROWS FROM (pg_catalog.unnest(${texts(resultDocuments.map(([handle]) => handle))}), pg_catalog.unnest(${texts(resultDocuments.map(([, d]) => d))}),
            pg_catalog.unnest(${counts(resultDocuments.map(([, , version]) => version))})) AS r (handle, document_id, version)
        WHERE r.handle = h.handle AND NOT EXISTS (SELECT 1 FROM ${documentsRead} d WHERE d.document_id = r.document_id AND d.version = r.version)))`;
    // A release's line, written before a value opens: its tags those the levels still let out, none where none is; the request's line beside
    // it alone, so that a release none of whose tags is let out leaves the request the one line its answer, asked on masked, writes.
    const releaseLine = clear.release === undefined ? null
        : db.$with('release_audit', { id: sql<string>`id`.as('id') }).as(sql`${releaseLineOf(projectId, { ...clear, release: clear.release }, levels)}`);
    const ofRelease = clear.release === undefined || clear.release.generation === 0 ? null : askedClassCte(db, projectId, clear.release.generation, clear.release.tags);
    const audit = db.$with('served_audit', { id: sql<string>`id`.as('id') }).as(sql`${servedInClear(projectId, clear, levels, servedCounts(shown,
        sql`(SELECT pg_catalog.count(*) FROM ${writings})`, handed), releaseLine === null ? undefined : sql`EXISTS (SELECT 1 FROM ${releaseLine})`)}`);
    const aggregate = <T>(cte: WithSubquery, fields: SQL) => sql<T[] | null>`(SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(${fields})) FROM ${cte})`;
    const [row] = await db.with(levels, lines, passagesRead, briefsRead, recordsRead, besideRead, documentsRead, supportsRead, named, witness, marked, writings,
        ...(releaseLine === null ? [] : [releaseLine]), ...(ofRelease === null ? [] : [ofRelease]), audit).select({
        passages: aggregate<[string, string, string, string, string, unknown, number, string | null, string | null, boolean, number]>(passagesRead,
            sql`project_id, cluster_id, document_id, owner_kind, owner_id, space_publication, ordinal, tier3_ns, brief_ns, clear, version`),
        briefs: aggregate<[string, string, string, string, string, unknown, string | null, boolean, number]>(briefsRead,
            sql`project_id, cluster_id, document_id, owner_kind, owner_id, space_publication, brief_ns, clear, version`),
        lines: aggregate<[string, number, number, number]>(lines, sql`document_id, table_no, line_no, ordinal`),
        records: aggregate<[string, string, string, string, string, string | null, string | null, unknown, string | null, boolean]>(recordsRead,
            sql`project_id, cluster_id, memory_id, owner_kind, owner_id, deleted_at, deletion_claim, space_publication, tier3_ns, clear`),
        beside: aggregate<[string, string, string, string, string, string | null, string | null, unknown, string | null, boolean, string | null]>(besideRead,
            sql`project_id, cluster_id, memory_id, owner_kind, owner_id, deleted_at, deletion_claim, space_publication, tier3_ns, clear, page_writing`),
        documents: aggregate<[string, string, string, string, string, unknown, number]>(documentsRead, sql`project_id, cluster_id, document_id, owner_kind, owner_id, space_publication, version`),
        supports: aggregate<[string, string, string, string, string, string | null, string | null, unknown]>(supportsRead,
            sql`project_id, cluster_id, memory_id, owner_kind, owner_id, deleted_at, deletion_claim, space_publication`),
        witnessed: aggregate<[string, WitnessKind, string, string, string, string, string, unknown, string | null, unknown, boolean]>(marked,
            sql`ns, kind, project_id, cluster_id, id, owner_kind, owner_id, deleted_at, deletion_claim, space_publication, clear`),
        cards: sql<Array<[string, string, number | null]> | null>`(SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(c.tag, h.held, h.version) ORDER BY c.tag, h.held)
            FROM pg_catalog.unnest(${texts(names.cards)}) AS c (tag), LATERAL (
                SELECT p.document_id || ' ' || p.ordinal AS held, p.version FROM ${passagesRead} p
                WHERE (pg_catalog.strpos(p.text, c.tag) > 0 OR pg_catalog.strpos(coalesce(p.brief_text, ''), c.tag) > 0)${also('p')}
                UNION SELECT b.document_id || ' 0', b.version FROM ${briefsRead} b WHERE pg_catalog.strpos(coalesce(b.brief_text, ''), c.tag) > 0${also('b')}
                UNION SELECT r.cluster_id || ' ' || r.memory_id, NULL FROM ${recordsRead} r WHERE pg_catalog.strpos(r.record_texts, c.tag) > 0${also('r')}) h)`,
        rendering: renderingColumn(projectId, sql`${writings}`, sql`${audit}`, sql`SELECT pg_catalog.unnest(${texts(names.written)})`, [read.scope.clusterIds[0]!]),
        released: clear.release === undefined ? sql<string[] | null>`NULL` : releasedTags(projectId, { ...clear, release: clear.release }),
        classOf: ofRelease === null ? sql<Record<string, string[]> | null>`NULL` : sql<Record<string, string[]> | null>`(SELECT pg_catalog.jsonb_object_agg(c.asked, pg_catalog.to_jsonb(c.tags)) FROM ${ofRelease} AS c)`,
        releaseLine: releaseLine === null ? sql<string | null>`NULL` : sql<string | null>`(SELECT a.id FROM ${releaseLine} a)`,
    }).from(sql`${levels} AS l`);
    const passagesFound = clearHeldRows((row?.passages ?? []).map(([pid, space, documentId, ownerKind, ownerId, publication, ordinal, textNs, briefNs, isClear, version]) => ({
        projectId: pid, clusterId: space, documentId, ownerKind, ownerId, spacePublication: publication, ordinal, textNs, briefNs, clear: isClear, version,
    })), documentReadFacts, read);
    const briefsFound = clearHeldRows((row?.briefs ?? []).map(([pid, space, documentId, ownerKind, ownerId, publication, briefNs, isClear, version]) => ({
        projectId: pid, clusterId: space, documentId, ownerKind, ownerId, spacePublication: publication, briefNs, clear: isClear, version,
    })), documentReadFacts, read);
    const recordsOf = (rows: ReadonlyArray<readonly [string, string, string, string, string, string | null, string | null, unknown, string | null, boolean, (string | null)?]> | null) =>
        clearHeldRows((rows ?? []).map(([pid, space, memoryId, ownerKind, ownerId, deletedAt, deletionClaim, publication, writing, isClear, pageWriting]) => ({
            projectId: pid, clusterId: space, memoryId, ownerKind, ownerId, deletedAt: deletedAt === null ? null : new Date(deletedAt), deletionClaim,
            spacePublication: publication, writing, pageWriting: pageWriting ?? null, clear: isClear,
        })), memoryReadFacts, read);
    const records = recordsOf(row?.records ?? null);
    const beside = recordsOf(row?.beside ?? null);
    const supports = readableRows((row?.supports ?? []).map(([pid, space, memoryId, ownerKind, ownerId, deletedAt, deletionClaim, publication]) => ({
        projectId: pid, clusterId: space, memoryId, ownerKind, ownerId, deletedAt: deletedAt === null ? null : new Date(deletedAt), deletionClaim, spacePublication: publication,
    })), memoryReadFacts, read);
    // Every witness decided again by the kernel, as every row it names: one it refuses, or marks otherwise for the clear, fails the read.
    const witnessed = clearHeldRows((row?.witnessed ?? []).map(([ns, kind, pid, space, id, ownerKind, ownerId, deletedAt, deletionClaim, publication, isClear]) => ({
        ns, kind, projectId: pid, clusterId: space, id, ownerKind, ownerId, deletedAt, deletionClaim, spacePublication: publication, clear: isClear,
    })), witnessFacts, read);
    // A handle is handed on where every write it read is still witnessed by a row the clear takes.
    const still = new Set(witnessed.filter((w) => w.clear).map((w) => w.ns));
    const documentsStill = new Map<string, number>();
    for (const d of readableRows((row?.documents ?? []).map(([pid, space, documentId, ownerKind, ownerId, publication, version]) => ({
        projectId: pid, clusterId: space, documentId, ownerKind, ownerId, spacePublication: publication, version,
    })), documentReadFacts, read)) documentsStill.set(d.documentId, d.version);
    const passageKey = (documentId: string, ordinal: number) => `${documentId} ${ordinal}`;
    const cardRows = new Map<string, CardEvidence[]>();
    for (const [tag, key, version] of row?.cards ?? []) {
        cardRows.set(tag, [...(cardRows.get(tag) ?? []), version === null ? { kind: 'record', key } : { kind: 'passage', key, version }]);
    }
    // Of the names let out alone: one that the levels keep since its admission stays its tag, which nothing ties to a name.
    const releasedNames = new Map<string, { readonly tags: string[]; readonly identities: readonly string[] }>();
    for (const tag of row?.released ?? []) {
        const identities = identitiesOf([tag, ...row?.classOf?.[tag] ?? []].join(' ')).sort(), key = identities.join(' ');
        (releasedNames.get(key) ?? releasedNames.set(key, { tags: [], identities }).get(key)!).tags.push(tag);
    }
    return {
        passages: new Map(passagesFound.map((p) => [passageKey(p.documentId, p.ordinal), { space: p.clusterId, text: p.textNs, brief: p.briefNs, clear: p.clear, version: p.version }])),
        briefs: new Map(briefsFound.map((b) => [b.documentId, { space: b.clusterId, writing: b.briefNs, clear: b.clear, version: b.version }])),
        lines: new Map((row?.lines ?? []).map(([documentId, table, line, ordinal]) => [`${documentId} ${table} ${line}`, passageKey(documentId, ordinal)])),
        records: new Map(records.map((r) => [`${r.clusterId} ${r.memoryId}`, { space: r.clusterId, writing: r.writing, clear: r.clear }])),
        beside: new Map(beside.map((r) => [`${r.clusterId} ${r.memoryId}`, { space: r.clusterId, writing: r.writing, pageWriting: r.pageWriting, clear: r.clear }])),
        handed: new Set(names.results.filter((r) => r.writes.every((ns) => still.has(ns)) && r.documents.every(([d, v]) => documentsStill.get(d) === v)).map((r) => r.handle)),
        cards: [...cardRows.keys()], cardRows,
        documents: documentsStill,
        supports: new Set(supports.map((r) => `${r.clusterId} ${r.memoryId}`)),
        material: clearMaterialOf(row?.rendering, clear),
        releasedTags: row?.released ?? [],
        releasedNames: [...releasedNames.values()],
        releaseLine: row?.releaseLine ?? null,
    };
}

/** What the cut takes for spaces between a name and its short form (cut.ts, WRITTEN_AS_ONE): JavaScript's own, of which Postgres's leave some out. */
const SPACES = sql.raw("'[\\s\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]+'");
/**
 * The forms the documents the reader may read write as one with a form of `forms` -- with `classOf`, or one of its class -- as the long
 * form or the short, and a step on, those written as one with a form of those pairs, in one statement: by document and pair, with its
 * document's declared speaker, each side said whether it is one asked (`longAsked`, `shortAsked`); its version, and, asked, the write of its first
 * passage that writes the two so, on the first document that writes the pair, by which a reply says where a form comes from. A form that the pairs write
 * under two of a name's tags comes with the one that a reply gives of it (`given`, by its one writing), none with none.
 */
export async function readWrittenAsOne(db: Executor, read: StoreRead & ClassRead & SaidAsked & { readonly forms: readonly string[]; readonly classOf?: string; readonly take?: PageAsk<FormKey> }) {
    const limits = limitsOf(read.take);
    checkRead(read, [...read.forms, ...keyNames(startKey(read.take), FORM_KEY)]);
    const classes = askedClass(db, read, [read.classOf]);
    const asked = (form: AnyPgColumn) => (classes === null ? anyOf(form, read.forms) : sql`(${anyOf(form, read.forms)} OR ${isTagOf(form, read.classOf!, classes)})`);
    const ofDocument = and(eq(documents.projectId, writtenAsOne.projectId), eq(documents.documentId, writtenAsOne.documentId));
    // Both forms of each pair that holds one asked, NULL for none: a pair a step on holds one of them.
    const sides = db.$with('sides').as(db.select({
        forms: sql<string[] | null>`pg_catalog.array_cat(pg_catalog.array_agg(${writtenAsOne.longForm}), pg_catalog.array_agg(${writtenAsOne.shortForm}))`.as('forms'),
    }).from(writtenAsOne).innerJoin(documents, ofDocument).where(and(...readRuleConditions(DOCUMENT_READ_COLUMNS, read.reader, read.scope, read.filters),
        or(asked(writtenAsOne.longForm), asked(writtenAsOne.shortForm)), classes?.held)));
    // Each as the pairs a step on may write it, a name under any of its types.
    const near = sql`ARRAY(SELECT n.tag FROM pg_catalog.unnest((SELECT ${sides.forms} FROM ${sides})) AS f(form) CROSS JOIN LATERAL pg_catalog.unnest(${tagsOfColumn(sql`f.form`)}) AS n(tag))`;
    const pairs = db.$with('pairs').as(db.select({
        ...documentFactsAs,
        speaker: documents.speaker,
        longForm: writtenAsOne.longForm,
        shortForm: writtenAsOne.shortForm,
        longAsked: sql<boolean>`${asked(writtenAsOne.longForm)}`.as('long_asked'),
        shortAsked: sql<boolean>`${asked(writtenAsOne.shortForm)}`.as('short_asked'),
        version: writtenAsOne.version,
        write: (read.saidIn !== true ? sql<string | null>`NULL::pg_catalog.text` : sql<string | null>`(CASE WHEN pg_catalog.row_number() OVER (
            PARTITION BY ${writtenAsOne.longForm}, ${writtenAsOne.shortForm} ORDER BY ${writtenAsOne.documentId}) = 1 THEN (${db.select({ write: passages.tier3Ns }).from(passages)
            .where(and(eq(passages.projectId, writtenAsOne.projectId), eq(passages.documentId, writtenAsOne.documentId), sql`${passages.tags} OPERATOR(pg_catalog.@>) ARRAY[${writtenAsOne.longForm}]`,
                sql`pg_catalog.strpos(pg_catalog.regexp_replace(${passages.text}, ${SPACES}, '', 'g'), ${writtenAsOne.longForm} || '(' || ${writtenAsOne.shortForm} || ')') > 0`))
            .orderBy(asc(passages.ordinal)).limit(1)}) END)`).as('write'),
    }).from(writtenAsOne).innerJoin(documents, ofDocument)
        .where(and(...readRuleConditions(DOCUMENT_READ_COLUMNS, read.reader, read.scope, read.filters),
            or(sql`${writtenAsOne.longForm} = ANY(${near})`, sql`${writtenAsOne.shortForm} = ANY(${near})`), classes?.held,
            afterKey([writtenAsOne.documentId, writtenAsOne.longForm, writtenAsOne.shortForm], read.take, FORM_KEY)))
        .orderBy(asc(writtenAsOne.documentId), asc(writtenAsOne.longForm), asc(writtenAsOne.shortForm)).limit(limits.rows + 1));
    const given = sql<Readonly<Record<string, string>> | null>`(SELECT pg_catalog.jsonb_object_agg(g.one, g.form) FROM (
        SELECT f.one, ${asShown(read.scope.projectId, sql`pg_catalog.array_agg(DISTINCT f.form)`, read.leaves)} AS form
        FROM (SELECT p.form, ${inOneWriting(sql`p.form`)} AS one FROM (SELECT ${pairs.longForm} FROM ${pairs} UNION ALL SELECT ${pairs.shortForm} FROM ${pairs}) AS p(form)) AS f
        GROUP BY 1 HAVING pg_catalog.count(DISTINCT f.form) > 1) AS g)`;
    const rows = await db.with(...withClasses(classes, sides, pairs)).select({
        ...fieldsOf(pairs, ['projectId', 'clusterId', 'documentId', 'ownerKind', 'ownerId', 'spacePublication', 'speaker', 'longForm', 'shortForm', 'longAsked', 'shortAsked', 'version', 'write'] as const), given,
    }).from(pairs).orderBy(asc(pairs.documentId), asc(pairs.longForm), asc(pairs.shortForm));
    return paged(readableRows(rows, documentReadFacts, read), limits, (r): FormKey => [r.documentId, r.longForm, r.shortForm], unversioned);
}

// ------------------------------------------------------------------------------------------------------------- records

/**
 * The versions of the types of the read's project's catalog, of `typeNames` or every one, by name and version: what a record of each
 * writes, whether typed writes alone fill its type, and the write that created it, where one did. The catalog is the project's, read by every
 * reader of it the gate admits; no row of it is a writer's.
 */
export async function readTypes(db: Executor, read: StoreRead & { readonly typeNames?: readonly string[]; readonly take?: PageAsk<TypeKey> }) {
    const limits = limitsOf(read.take);
    checkRead(read, [...(read.typeNames ?? []), ...keyNames(startKey(read.take), TYPE_KEY)]);
    const rows = await db.select({
        typeName: recordTypes.typeName,
        version: recordTypes.version,
        typeId: recordTypes.typeId,
        fields: jsonbAsStored(recordTypes.fields),
        unitKey: jsonbAsStored(recordTypes.unitKey),
        typedWritesOnly: recordTypes.typedWritesOnly,
        createdByKind: recordTypes.createdByKind,
        createdBy: recordTypes.createdBy,
        createdByClass: recordTypes.createdByClass,
    }).from(recordTypes)
        .where(and(eq(recordTypes.projectId, read.scope.projectId),
            read.typeNames === undefined ? undefined : anyOf(recordTypes.typeName, read.typeNames),
            afterKey([recordTypes.typeName, recordTypes.version], read.take, TYPE_KEY)))
        .orderBy(asc(recordTypes.typeName), asc(recordTypes.version)).limit(limits.rows + 1);
    return paged(rows as Array<{ typeName: string; version: number; typeId: string; fields: unknown; unitKey: unknown; typedWritesOnly: boolean; createdByKind: string | null;
        createdBy: string | null; createdByClass: string | null }>,
        limits, (r): TypeKey => [r.typeName, r.version]);
}

/**
 * What a read of records narrows to, each filter optional: a type, documents, a participant the record lists and its role or a role
 * alone, an identity it names anywhere (`mentions`), fields equal to a value or holding a text, case aside, and three periods each
 * "yes", "no" or "unknown": the event's, its document's, a participant's role's, each read with the caller's `today`.
 */
export type RecordFilter = {
    readonly typeName?: string;
    readonly documentIds?: readonly string[];
    readonly participant?: string;
    readonly role?: string;
    readonly mentions?: string;
    readonly fieldEquals?: ReadonlyArray<{ readonly field: string; readonly value: string }>;
    readonly fieldHolds?: ReadonlyArray<{ readonly field: string; readonly text: string }>;
    readonly eventIn?: Period;
    readonly documentIn?: Period;
    readonly roleIn?: Period;
    readonly today?: string;
};

/** Every text a filter of records binds, its periods' days and its today among them. */
function recordNames(filter: RecordFilter): unknown[] {
    return [...(filter.typeName === undefined ? [] : [filter.typeName]), ...(filter.documentIds ?? []),
        ...[filter.participant, filter.role, filter.mentions].filter((name) => name !== undefined),
        ...(filter.fieldEquals ?? []).flatMap((f) => [f?.field, f?.value]), ...(filter.fieldHolds ?? []).flatMap((f) => [f?.field, f?.text]),
        ...periodNames(filter.eventIn, filter.today), ...periodNames(filter.documentIn, filter.today), ...periodNames(filter.roleIn, filter.today)];
}

/** A period filter's three answers on a record: "yes", "unknown" -- nothing stated --, and "no", each a condition. */
type ThreeWay = { readonly yes: SQL; readonly unknown: SQL; readonly no: SQL };

/**
 * A filter of records as conditions on core.memories: its members; and what its counts ask of the rows that hold `bound`, the conditions they all share: the
 * members; for each period, those every other filter keeps, unknown to it and refused by no other; and those that name the participant without listing it. The
 * rule is each statement's own, spread at its head.
 */
function recordConditions(db: Executor, read: StoreRead & RecordFilter, classes: AskedClass | null = null) {
    const record = { projectId: memories.projectId, clusterId: memories.clusterId, memoryId: memories.memoryId };
    // A participant row of the record as the filter names it: the participant, or one of its class, its role, or both.
    const who = [read.participant === undefined ? undefined : isTagOf(recordParticipants.participant, read.participant, classes),
        read.role === undefined ? undefined : sameText(recordParticipants.role, read.role)];
    const others: Array<SQL | undefined> = [
        isNotNull(memories.typeVersion),
        read.typeName === undefined ? undefined : eq(memories.memoryType, read.typeName),
        read.documentIds === undefined ? undefined : anyOf(memories.documentId, read.documentIds),
        read.mentions === undefined ? undefined : holdsTagOf(memories.tags, read.mentions, classes),
        ...(read.fieldEquals ?? []).map((f) => sameText(fieldOf(memories.extractedFields, f.field), f.value)),
        ...(read.fieldHolds ?? []).map((f) => holdsText(fieldOf(memories.extractedFields, f.field), f.text)),
    ];
    const listed = read.participant === undefined && read.role === undefined ? undefined : exists(participantRows(db, record, who));
    const periods: ThreeWay[] = [];
    // Held to a day's form by recordNames, which every read runs first where a period is asked.
    const today = read.today!;
    let event: ThreeWay | undefined;
    if (read.eventIn !== undefined) {
        const yes = meets(memories.eventPeriod, read.eventIn, today);
        event = { yes, unknown: isNull(memories.eventPeriod), no: and(isNotNull(memories.eventPeriod), not(yes))! };
        periods.push(event);
    }
    let document: ThreeWay | undefined;
    if (read.documentIn !== undefined) {
        // The record's document, read under its own rule: a period the reader may not read is no period it is told.
        const ofDocument = (stated: SQL) => exists(db.select({ one: sql`1` }).from(documents).where(and(
            ...readRuleConditions(DOCUMENT_READ_COLUMNS, read.reader, read.scope, read.filters),
            eq(documents.projectId, memories.projectId), eq(documents.documentId, memories.documentId), stated)));
        // Its day where it is stated; where only its receipt bounds it, a receipt before the asked days puts it before them too.
        const yes = ofDocument(statedWithin(documents.statedDay, documents.dayStated, read.documentIn));
        const no = ofDocument(statedOutside(documents.statedDay, documents.dayStated, read.documentIn));
        document = { yes, unknown: and(not(yes), not(no))!, no };
        periods.push(document);
    }
    let role: ThreeWay | undefined;
    if (read.roleIn !== undefined) {
        const yes = exists(participantRows(db, record, [...who, meets(recordParticipants.rolePeriod, read.roleIn, today)]));
        const known = exists(participantRows(db, record, [...who, isNotNull(recordParticipants.rolePeriod)]));
        role = { yes, unknown: not(known), no: and(known, not(yes))! };
        periods.push(role);
    }
    const unknownOf = (period: ThreeWay | undefined) => (period === undefined ? undefined
        : and(listed, period.unknown, ...periods.filter((p) => p !== period).map((p) => not(p.no))));
    const matching = and(listed, ...periods.map((p) => p.yes));
    const mentionedOnly = read.participant === undefined || read.role !== undefined ? undefined
        : and(...periods.map((p) => p.yes), holdsTagOf(memories.tags, read.participant, classes),
            not(exists(participantRows(db, record, [isTagOf(recordParticipants.participant, read.participant, classes)]))));
    // What every one of them holds: a statement of counts reads these rows alone, and asks each count of them the rest.
    const bound = and(...others);
    return { member: and(bound, matching), bound, matching, unknownEvent: unknownOf(event), unknownDocument: unknownOf(document), unknownRole: unknownOf(role), mentionedOnly };
}

/**
 * A record's own columns a tool reads beside its facts: its type, document and passage, statement, fields and event period; and the version of its
 * document it was read off and the write its words were masked in, its own row's, whether or not its reader reads the document.
 */
const recordColumns = {
    ...memoryReadFactColumns,
    memoryType: memories.memoryType,
    documentId: memories.documentId,
    passageOrdinal: memories.passageOrdinal,
    statement: memories.content,
    fields: jsonbAsStored(memories.extractedFields),
    eventPeriod: memories.eventPeriod,
    eventPeriodLabel: memories.eventPeriodLabel,
    recordVersion: memories.documentVersion,
    write: memories.tier3Ns,
};

/** The same columns named, as a common table expression holds them. */
const recordColumnsAs = {
    ...recordColumns,
    ...memoryFactsAs,
    fields: jsonbAsStored(memories.extractedFields).as('extracted_fields'),
};

/** The statement of a page of the records a filter keeps, from where the page starts, by the row's key: one row more than it holds. */
function recordsPage(db: Executor, read: StoreRead & RecordFilter & { readonly take?: PageAsk<RecordKey> }, rows: number, classes: AskedClass | null = null) {
    const { member } = recordConditions(db, read, classes);
    return db.select(recordColumnsAs).from(memories)
        .where(and(...readRuleConditions(MEMORY_READ_COLUMNS, read.reader, read.scope, read.filters), member,
            afterKey([memories.clusterId, memories.memoryId], read.take, RECORD_KEY)))
        .orderBy(asc(memories.clusterId), asc(memories.memoryId)).limit(rows + 1);
}

/**
 * The statement of a filter's counts, each named, one row, beside `extra`: its records; for each period asked, the records it leaves out
 * as unknown that every other filter keeps; and those that name the participant without listing it. It reads the rows the filter's own
 * conditions hold, those every count holds, never the rest of the reader's records.
 */
function recordsCounts<E extends Record<string, SQL.Aliased>>(db: Executor, read: StoreRead & RecordFilter, extra: E = {} as E, classes: AskedClass | null = null) {
    const { bound, matching, unknownEvent, unknownDocument, unknownRole, mentionedOnly } = recordConditions(db, read, classes);
    return db.select({
        matching: counted(matching).as('matching'),
        unknownEvent: counted(unknownEvent ?? sql`false`).as('unknown_event'),
        unknownDocument: counted(unknownDocument ?? sql`false`).as('unknown_document'),
        unknownRole: counted(unknownRole ?? sql`false`).as('unknown_role'),
        mentionedOnly: counted(mentionedOnly ?? sql`false`).as('mentioned_only'),
        setDocuments: sql<string[] | null>`pg_catalog.array_agg(DISTINCT ${memories.documentId}) FILTER (WHERE ${and(matching, isNotNull(memories.documentId))!})`
            .as('set_documents'),
        ...extra,
    }).from(memories).where(and(...readRuleConditions(MEMORY_READ_COLUMNS, read.reader, read.scope, read.filters), bound));
}

/**
 * What a page of records reads beside each of its rows, where asked: the record's first `participants` in their order and how many it
 * has; the roles held by its participants that are `rolesOf`, or one of its class; where it stands in its unit at the day `standingsAt`, and,
 * where a model reads it (`moved`), what of it no longer holds; its document's coverage.
 */
export type RecordsBeside = { readonly participants?: number; readonly rolesOf?: string; readonly standingsAt?: string; readonly moved?: true; readonly documents?: true };
/** A participant a page's row shows, its role's period as Postgres writes a range of days. */
export type ParticipantBeside = { readonly participant: string; readonly role: string; readonly rolePeriod: string | null; readonly rolePeriodLabel: string | null };
/** A row's document, with its facts and its coverage. */
export type DocumentBeside = Parameters<typeof documentReadFacts>[0] & {
    readonly coverage: unknown; readonly version: number; readonly versionAt: string | null; readonly speaker: string | null; readonly source: string | null;
    readonly host: string | null;
};

/** A column of a row of `rows`, a page or a traversal's records, named with them: a read beside the row reads a table whose columns have the same names. */
const ofRow = (rows: 'page' | 'kept', column: string) => sql.raw(`"${rows}"."${column}"`);

/**
 * Whether a unit key, as its text, keys what a writer says of itself: a value of it the word `self`, in any case, within what trim() removes,
 * listed as columns.ts lists it, never the collation's; whose unit such a key is, scopeOf says.
 */
const keysSelf = (key: SQL | SQL.Aliased) =>
    sql<boolean>`pg_catalog.jsonb_path_exists((${key})::pg_catalog.jsonb -> 2, ${sql.raw(`'lax $.*[*] ? (@ like_regex "^[${TRIMMED}]*self[${TRIMMED}]*$" flag "i")'`)})`;

/** The reads beside the rows of `rows`, each a column of the row, NULL where not asked; a row's document read under the rule. */
function besideOf(db: Executor, read: StoreRead & RecordsBeside, classes: AskedClass | null, rows: 'page' | 'kept' = 'page') {
    const ofPage = (column: string) => ofRow(rows, column);
    const ofRecord = and(eq(recordParticipants.projectId, ofPage('project_id')), eq(recordParticipants.clusterId, ofPage('cluster_id')),
        eq(recordParticipants.memoryId, ofPage('memory_id')));
    // Who takes part, as what and when: a name that the record lists under two of its tags once, where the first stands. Two rows of one role in two periods stay two, as an
    // erasure of those a role named may leave them.
    const [one, as, ...when] = [inOneWriting(recordParticipants.participant), inOneWriting(recordParticipants.role), recordParticipants.rolePeriod, recordParticipants.rolePeriodLabel] as const;
    const given = (column: AnyPgColumn, ordinal: AnyPgColumn) => asShown(read.scope.projectId, sql`pg_catalog.array_agg(${column} ORDER BY ${ordinal})`, read.leaves);
    const each = db.select({
        participant: given(recordParticipants.participant, recordParticipants.ordinal).as('participant'), role: given(recordParticipants.role, recordParticipants.ordinal).as('role'),
        period: sql`${recordParticipants.rolePeriod}::pg_catalog.text`.as('period'), label: sql`${recordParticipants.rolePeriodLabel}`.as('label'), ordinal: sql<number>`pg_catalog.min(${recordParticipants.ordinal})`.as('ordinal'),
    }).from(recordParticipants).where(ofRecord).groupBy(one, as, ...when).as('each');
    const shown = (most: number) => db.select(fieldsOf(each, ['participant', 'role', 'period', 'label', 'ordinal'] as const)).from(each).orderBy(asc(each.ordinal)).limit(most);
    const counted = db.select({ n: sql`(pg_catalog.count(*))::pg_catalog.int4` }).from(each);
    const itsRoles = (tag: string) => db.select({ role: given(recordParticipants.role, recordParticipants.ordinal).as('role'), ordinal: sql<number>`pg_catalog.min(${recordParticipants.ordinal})`.as('ordinal') })
        .from(recordParticipants).where(and(ofRecord, isTagOf(recordParticipants.participant, tag, classes))).groupBy(as, ...when);
    const roles = (tag: string) => sql`SELECT pg_catalog.array_agg(r.role ORDER BY r.ordinal) FROM (${itsRoles(tag)}) AS r`;
    const document = db.select({
        document: sql`pg_catalog.jsonb_build_object('projectId', ${documents.projectId}, 'clusterId', ${documents.clusterId}, 'documentId', ${documents.documentId},
            'ownerKind', ${documents.ownerKind}, 'ownerId', ${documents.ownerId}, 'spacePublication', ${documents.spacePublication}, 'coverage', ${documents.coverage},
            'version', ${documents.version}, 'versionAt', ${instantOf(documents.versionAt)}, 'speaker', ${documents.speaker}, 'source', ${documents.source}, 'host', ${documents.host})`,
    }).from(documents).where(and(...readRuleConditions(DOCUMENT_READ_COLUMNS, read.reader, read.scope, read.filters), eq(documents.projectId, ofPage('project_id')),
        eq(documents.documentId, ofPage('document_id'))));
    return {
        participants: (read.participants === undefined ? sql<ParticipantBeside[] | null>`NULL::pg_catalog.jsonb`
            : sql<ParticipantBeside[] | null>`(SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('participant', s.participant, 'role', s.role, 'rolePeriod', s.period,
                'rolePeriodLabel', s.label) ORDER BY s.ordinal) FROM (${shown(read.participants)}) AS s)`).as('participants'),
        participantsOfRecord: (read.participants === undefined ? sql<number | null>`NULL::pg_catalog.int4` : sql<number | null>`(${counted})`).as('participants_of_record'),
        classRoles: (read.rolesOf === undefined ? sql<string[] | null>`NULL::pg_catalog.text[]` : sql<string[] | null>`(${roles(read.rolesOf)})`).as('class_roles'),
        document: (read.documents === undefined ? sql<DocumentBeside | null>`NULL::pg_catalog.jsonb` : sql<DocumentBeside | null>`(${document})`).as('document'),
    };
}
const BESIDE_FIELDS = ['participants', 'participantsOfRecord', 'classRoles', 'document'] as const;

/**
 * A page of the records a filter keeps and the filter's counts, and what it reads beside each row, in one statement, so of one snapshot:
 * a record written beside the read is in the rows, the counts and where the next page starts, or in none of them.
 */
export async function readCountedRecords(db: Executor, read: StoreRead & RecordFilter & ClassRead & RecordsBeside & { readonly take?: PageAsk<RecordKey> }) {
    const limits = limitsOf(read.take);
    checkRead(read, [...recordNames(read), ...(read.rolesOf === undefined ? [] : [read.rolesOf]), ...keyNames(startKey(read.take), RECORD_KEY), ...standingsNames(read.standingsAt)]);
    if (read.participants !== undefined && (!isInt4(read.participants) || read.participants < 1)) throw new InvalidCandidateQuery('a record shows a whole number of participants');
    const classes = askedClass(db, read, [read.participant, read.mentions, read.rolesOf]);
    const page = db.$with('page').as(recordsPage(db, read, limits.rows, classes));
    // Where each of the page's rows stands in its unit, beside the counts: the page's units cross the wire once.
    const counts = db.$with('counts').as(recordsCounts(db, read, { ...FIRST, standings: standingsBeside(db, read, read.standingsAt, page).as('standings') }, classes));
    // Each document of the records the filter keeps, its place in its day among their versions, under its own rule: the set's on every page.
    const orders = dayOrderOfSet(db.select({ documentId: documents.documentId, versionAt: documents.versionAt, versionTicket: documents.versionTicket })
        .from(documents).where(and(...readRuleConditions(DOCUMENT_READ_COLUMNS, read.reader, read.scope, read.filters),
            sql`${documents.documentId} IN (SELECT pg_catalog.unnest(c.set_documents) FROM ${counts} AS c)`)).as('documents_of_set'));
    const numbered = db.$with('numbered').as(db.select({ ...fieldsOf(page, RECORD_FIELDS), ...besideOf(db, read, classes),
        dayOrder: dayOrderOf(orders, page.documentId), nth: nthOf([page.clusterId, page.memoryId]) }).from(page));
    const { rows, counts: { standings, ...counted } } = countedPage(await db.with(...withClasses(classes, page, counts, numbered))
        .select({
            counts: fieldsOf(counts, ['matching', 'unknownEvent', 'unknownDocument', 'unknownRole', 'mentionedOnly', 'standings', 'one'] as const),
            numbered: fieldsOf(numbered, [...RECORD_FIELDS, ...BESIDE_FIELDS, 'dayOrder', 'nth'] as const),
        }).from(counts).fullJoin(numbered, eq(numbered.nth, counts.one)).where(classes?.held)
        .orderBy(asc(numbered.clusterId), asc(numbered.memoryId)));
    const marks = marksBeside(standings, read.moved);
    const readable = readableRows(rows, memoryReadFacts, read).map((row) => markedRow(row, marks, read));
    for (const row of readable) if (row.document !== null) readableRows([row.document], documentReadFacts, read);
    // A row is weighed as the page holds it, the reads beside it and where its words come from aside: a page holds the rows it holds where none is asked.
    const own = readable.map(({ participants, participantsOfRecord, classRoles, standing, moved, named, saidIn, document, recordVersion, write, ...row }) => row);
    const { rows: kept, next } = paged(own, limits, (r): RecordKey => [r.clusterId, r.memoryId]);
    return { rows: readable.slice(0, kept.length), next, counts: counted };
}
const RECORD_FIELDS = Object.keys(recordColumnsAs) as Array<keyof typeof recordColumnsAs>;

/** The most roles a summary of roles lists. */
export const ROLES_LISTED = 30;
/**
 * What a cut of roles keeps first: a role by how many records write it, then by its text; one written by two tags of a name, by the writing of it that comes
 * first so. A list of the writings apart would then hold no role that this one leaves out.
 */
function placeOfRole(role: AnyPgColumn, record: SQL): SQL {
    const by = (written: SQL) => sql`ROW(-pg_catalog.count(DISTINCT ${record}) FILTER (WHERE ${written}), pg_catalog.min(${role}) FILTER (WHERE ${written}))`;
    return sql`CASE WHEN pg_catalog.min(${role}) = pg_catalog.max(${role}) THEN ROW(-pg_catalog.count(DISTINCT ${record}), pg_catalog.min(${role}))
        ELSE LEAST(${sql.join(NAME_TYPES.map((type) => by(sql`pg_catalog.strpos(${role}, ${sql.raw(`'[${type}_'`)}) > 0`)), sql`, `)}) END`;
}

/**
 * The roles the participant rows of the records the reader may read write, of a type and of a participant where named, each with how
 * many records write it, a name in it under any type, most first then by role: at most ROLES_LISTED (placeOfRole), and how many there are. Asked, where one of those records writes it, and
 * every writer of one -- a namespace and its document's declared speaker --, none and null where not.
 */
export async function readRoles(db: Executor, read: StoreRead & ClassRead & SaidAsked & { readonly typeName?: string; readonly participant?: string }) {
    checkRead(read, [read.typeName, read.participant].filter((name) => name !== undefined));
    const classes = askedClass(db, read, [read.participant]);
    const asked = read.saidIn === true;
    const rows = await db.with(...withClasses(classes)).select({
        // The first, since a statement sorts a group's rows once, for the first of its aggregates that takes them in an order: this one takes them all.
        records: sql<number>`(pg_catalog.count(DISTINCT (${recordParticipants.clusterId}, ${recordParticipants.memoryId})))::pg_catalog.int4`,
        // Of a role that names nobody, the one that each writes; of one that does, as its reader is shown the names.
        role: sql<string>`COALESCE(${asShown(read.scope.projectId, sql`pg_catalog.array_agg(DISTINCT ${recordParticipants.role}) FILTER (WHERE pg_catalog.strpos(${recordParticipants.role}, '[') > 0)`, read.leaves)}, pg_catalog.min(${recordParticipants.role}))`,
        roles: sql<number>`(pg_catalog.count(*) OVER ())::pg_catalog.int4`,
        nth: sql<number>`(pg_catalog.row_number() OVER (ORDER BY pg_catalog.count(DISTINCT (${recordParticipants.clusterId}, ${recordParticipants.memoryId})) DESC, pg_catalog.min(${recordParticipants.role})))::pg_catalog.int4`,
        writers: asked ? sql<Array<[string, string, string | null]> | null>`pg_catalog.jsonb_agg(DISTINCT pg_catalog.jsonb_build_array(${memories.ownerKind}, ${memories.ownerId}, ${documents.speaker}))`
            : sql<Array<[string, string, string | null]> | null>`NULL::pg_catalog.jsonb`,
        // One record's, the least by its document: a text list, whose least is found in one pass.
        saidIn: asked ? sql<Array<string | null> | null>`pg_catalog.min(ARRAY[${memories.documentId}, ${memories.documentVersion}::pg_catalog.text, ${memories.tier3Ns}, ${memories.ownerKind}, ${memories.ownerId}, ${documents.speaker}])`
            : sql<Array<string | null> | null>`NULL::pg_catalog.text[]`,
    }).from(recordParticipants).innerJoin(memories, and(eq(memories.projectId, recordParticipants.projectId),
        eq(memories.clusterId, recordParticipants.clusterId), eq(memories.memoryId, recordParticipants.memoryId)))
        .leftJoin(documents, and(eq(documents.projectId, memories.projectId), eq(documents.documentId, memories.documentId)))
        .where(and(...readRuleConditions(MEMORY_READ_COLUMNS, read.reader, read.scope, read.filters), isNotNull(memories.typeVersion),
            read.typeName === undefined ? undefined : eq(memories.memoryType, read.typeName),
            read.participant === undefined ? undefined : isTagOf(recordParticipants.participant, read.participant, classes), classes?.held))
        .groupBy(inOneWriting(recordParticipants.role))
        .orderBy(placeOfRole(recordParticipants.role, sql`(${recordParticipants.clusterId}, ${recordParticipants.memoryId})`)).limit(ROLES_LISTED);
    return {
        roles: rows.sort((a, b) => a.nth - b.nth).map(({ role, records, writers, saidIn }) => ({ role, records, writers: (writers ?? []).map(([ownerKind, ownerId, speaker]) => ({ ownerKind, ownerId, speaker })),
            saidIn: saidIn === null ? null : [saidIn[0]!, Number(saidIn[1]), saidIn[2]!, saidIn[3]!, saidIn[4]!, saidIn[5]!] satisfies SaidIn as SaidIn })),
        total: rows[0]?.roles ?? 0,
    };
}

// ------------------------------------------------------------------------------------------------------------- what holds

/**
 * What a read of what holds reads at: the day it reads -- the caller's today, or the day a turn asks of --, the window `held_in` asks,
 * and the generation its units are formed at, the request's (0: no class published, every participant its own root).
 */
export type HoldsAt = { readonly day: string; readonly heldIn?: Period; readonly generation: number };
/** The generation a statement forms its units at: the read's, or the one its own text chooses (readUnitHistory, a cursor's kept one). */
type FormedAt = { readonly generation: number | SQL };

/** The day an instant falls on, epoch milliseconds, in UTC: a caller's today as a read of what holds reads it. */
export const dayAt = (at: number): string => new Date(at).toISOString().slice(0, 10);

/** A unit as the read forms it: its type's id, its key's words, the roots of its key's participants, a `self` key's speaker. */
export type UnitOf = { readonly key: string; readonly typeId: string; readonly words: unknown; readonly roots: string; readonly scope: string };

/** What the kernel answers of a unit (services/core/db/unit_front.sql): its front field by field, its lists behind, its days. */
export type FrontValue = { readonly value: string; readonly day: string | null; readonly bound: boolean; readonly records: ReadonlyArray<readonly [string, string]> };
export type FrontField = {
    readonly field: string; readonly values: readonly FrontValue[]; readonly not_compared: boolean; readonly since: string | null;
    readonly attested_until: string | null;
};
export type FrontList = { readonly count: number; readonly newest: ReadonlyArray<readonly [string, string]> };
export type Front = {
    readonly front?: readonly FrontField[]; readonly ended?: ReadonlyArray<{ readonly fields: readonly string[]; readonly day: string | null; readonly undecided?: true }> | null;
    readonly occurrence?: { readonly status: string; readonly day: string | null; readonly least: number; readonly most: number; readonly challenged: boolean;
        readonly stated: number };
    readonly stating?: FrontList;
    readonly next_change: string | null; readonly held: boolean; readonly sources: number;
    /** Of a state read over a window: each statement whose value held in it, its field, its value, the first and the last day it held there. */
    readonly window?: ReadonlyArray<readonly [field: string, value: string, first: string, last: string]>;
    readonly challenged: FrontList; readonly earlier: FrontList; readonly corrected: FrontList; readonly proposed: FrontList;
    readonly planned: FrontList; readonly unplaced: FrontList;
    readonly standings?: ReadonlyArray<readonly [string, string, string, string | null, string | null, string | null, string | null, string | null,
        string | null, readonly BesideEntry[]]>;
};
/**
 * What stands beside a statement in its unit, as the kernel says it: why -- another value in front, undecided or not compared, or an end
 * known by its receipt alone that no source orders against it, undecided; what challenges it; what it challenges --, the field, the value
 * (none for an end, or a replacing memory's), the record (none for a replacing memory), its document, its day and its writer (`kind:id`). A
 * challenger found wrong gives the value that took its own's place: to a model, where that one is written, last (frontOfUnit, `stood`).
 */
export type BesideEntry = readonly [why: 'undecided' | 'not_compared' | 'challenged' | 'challenges', field: string | null, value: string | null,
    space: string | null, record: string | null, document: string, day: string | null, writer: string, valueIn?: SaidIn | null];

/** The kernel's items' columns, in its signature's order: one array each. */
const FRONT_ITEMS = ['statement', 'stated', 'field', 'value', 'wrong', 'kind', 'space', 'record', 'document', 'source', 'writer', 'named', 'covered',
    'administered', 'day', 'attested', 'covers', 'period', 'list', 'occurs', 'replaced_by', 'replaced_because', 'replaced_day', 'replaced_writer',
    'replaced_mandated'] as const;
/** The lists of closing grants among them, which the kernel takes each as one text, ids joined by a space (unit_front.sql says why). */
const FRONT_GRANTS: ReadonlySet<string> = new Set(['named', 'covered']);

/** What the kernel reads a unit's items at: the day, the window held_in asks (to its day after), the unit's form, standings asked or not. */
export type FrontAsk = { readonly day: SQL; readonly heldFrom: SQL; readonly heldTo: SQL; readonly each: SQL; readonly flow: SQL; readonly commonOrder: SQL;
    readonly referenced: SQL; readonly standings: boolean };

/**
 * The kernel's answer of a unit, `items` each of its items' columns as an array (itemsOf): by field, the whole state's ends first; an
 * occurrence's by document and list; a field's attested starts first, in time order; then latest stated first.
 */
export function unitFront(items: (name: typeof FRONT_ITEMS[number]) => SQL, ask: FrontAsk): SQL {
    return sql`core.unit_front(${sql.join(FRONT_ITEMS.map(items), sql`, `)}, ${ask.day}, ${ask.heldFrom}, ${ask.heldTo}, ${ask.each}, ${ask.flow}, ${ask.commonOrder},
        ${ask.referenced}, ${ask.standings})`;
}
/**
 * One column of the rows of `items`, an alias whose columns are FRONT_ITEMS (closing grants' ids in text[]), as the kernel is handed it, one array
 * in `order`, which names columns, no bound value, so that every array's is one and the items sort once.
 */
function itemsOf(items: string, order: SQL, name: typeof FRONT_ITEMS[number]): SQL {
    const column = sql.raw(`"${items}"."${name}"`);
    return sql`pg_catalog.array_agg(${FRONT_GRANTS.has(name) ? sql`pg_catalog.array_to_string(${column}, ' ')` : column}
        ORDER BY ${order})`;
}

/** The identities a text of a key's words names, in their order, each its class's root at the generation or its own: the places' fillers. */
const placesOf = (text: SQL, read: StoreRead & FormedAt) => sql`(SELECT COALESCE((SELECT r.root_id FROM core.identity_roots r
        WHERE r.project_id = ${read.scope.projectId}::pg_catalog.text AND r.generation = ${read.generation}::pg_catalog.int8 AND r.entity_id = t.id), t.id) AS root, t.n
    FROM (SELECT pg_catalog.substr(x.m[1], pg_catalog.length(x.m[1]) - 16, 16) AS id, x.n
        FROM pg_catalog.regexp_matches(${text}, ${sql.raw(`'(${IDENTITY_TAG_ANYWHERE})'`)}, 'g') WITH ORDINALITY AS x(m, n)) AS t)`;

/** A key's words outside the lists `lists` names, each identity tag a place, digested: every key of one unit has them, whoever fills it. */
const wordsOutside = (words: SQL, lists: SQL) => sql<string>`pg_catalog.md5(pg_catalog.regexp_replace(((${words}) OPERATOR(pg_catalog.-) ${lists})::pg_catalog.text,
    ${sql.raw(`'${IDENTITY_TAG_ANYWHERE}'`)}, '[]', 'g'))`;

/** Who fills the places of a text of a key's words, in its order, a space between; NULL for a text that names none. */
const rootsIn = (text: SQL, read: StoreRead & FormedAt) => sql`(SELECT pg_catalog.string_agg(p.root, ' ' ORDER BY p.n) FROM ${placesOf(text, read)} AS p)`;

/**
 * A unit's key at the generation, the digest of its words and its roots: field by field, a value's places in its text's order; a list the
 * set of its whole elements once their places are filled, each element's words and roots kept together and in their order, so that two
 * names of one class are one element and two orders of the same names two. Each root by a probe of its own: a join reads the generation's.
 */
const unitFormOf = (key: SQL, read: StoreRead & FormedAt) => sql<string[]>`(SELECT ARRAY[pg_catalog.md5(pg_catalog.regexp_replace(
        COALESCE(pg_catalog.jsonb_object_agg(f.key, f.words), '{}'::pg_catalog.jsonb)::pg_catalog.text, ${sql.raw(`'${IDENTITY_TAG_ANYWHERE}'`)}, '[]', 'g')),
        COALESCE(pg_catalog.string_agg(f.roots, ' ' ORDER BY f.key COLLATE "C"), '')]
    FROM (SELECT w.key, CASE WHEN pg_catalog.jsonb_typeof(w.value) = 'array' THEN COALESCE(l.words, '[]'::pg_catalog.jsonb) ELSE w.value END AS words,
            CASE WHEN pg_catalog.jsonb_typeof(w.value) = 'array' THEN l.roots ELSE ${rootsIn(sql`w.value::pg_catalog.text`, read)} END AS roots
        FROM pg_catalog.jsonb_each((${key}) -> 2) AS w(key, value)
        CROSS JOIN LATERAL (SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(x.words) ORDER BY x.words COLLATE "C", x.roots COLLATE "C") AS words,
                pg_catalog.string_agg(x.roots, ' ' ORDER BY x.words COLLATE "C", x.roots COLLATE "C") AS roots
            FROM (SELECT DISTINCT pg_catalog.regexp_replace(e.v, ${sql.raw(`'${IDENTITY_TAG_ANYWHERE}'`)}, '[]', 'g') AS words, ${rootsIn(sql`e.v`, read)} AS roots
                FROM pg_catalog.jsonb_array_elements_text(CASE WHEN pg_catalog.jsonb_typeof(w.value) = 'array' THEN w.value END) AS e(v)) AS x) AS l) AS f)`;

/**
 * What a `self` key is of: its writer and the speaker its version declares, so that two writers' words of themselves, or a person's and her
 * agent's on one credential, are two units -- a typed record rides on its document, whose version declares one --; '' for a key that names no `self`.
 */
const scopeOf = (key: SQL, ownerKind: SQL, ownerId: SQL, speaker: SQL) => sql<string>`(CASE WHEN ${keysSelf(key)}
    THEN ${ownerKind} || ':' || ${ownerId} || ':' || ${speaker} ELSE '' END)`;

/** A unit's key as the walk orders it: its words' digest, its roots, its scope -- the type's name nowhere, so that a rename keeps a place. */
const unitKeyText = (wordsDigest: SQLWrapper, roots: SQLWrapper, scope: SQLWrapper) => sql<string>`(${wordsDigest} || ' ' || ${roots} || ' ' || ${scope})`;

/** The period a document covers that its plain statements are placed within: one of more than a day; a day's is its stated day, none none. */
const coversOf = (period: SQL) => sql<string | null>`(CASE WHEN pg_catalog.upper(${period}) OPERATOR(pg_catalog.-) pg_catalog.lower(${period}) > 1 THEN ${period} END)`;

/** The records the reader may read, with what a unit's statement reads of them: the rule spread at their head, nothing else. */
const readableRecords = (db: Executor, read: StoreRead) => db.select({
    projectId: memories.projectId, clusterId: memories.clusterId, memoryId: memories.memoryId, ownerKind: memories.ownerKind, ownerId: memories.ownerId,
    deletedAt: memories.deletedAt, deletionClaim: memories.deletionClaim, spacePublication: jsonbAsStored(memories.spacePublication).as('space_publication'),
    typeId: memories.typeId, typeVersion: memories.typeVersion, memoryType: memories.memoryType, documentId: memories.documentId, passageOrdinal: memories.passageOrdinal,
    content: memories.content, extractedFields: jsonbAsStored(memories.extractedFields).as('extracted_fields'), eventPeriod: memories.eventPeriod,
    eventPeriodLabel: memories.eventPeriodLabel, unitKey: jsonbAsStored(memories.unitKey).as('unit_key'), asserts: memories.asserts,
    markFields: jsonbAsStored(memories.markFields).as('mark_fields'), tags: memories.tags, erasureKeys: memories.erasureKeys,
    createdAt: memories.createdAt, tier3Ns: memories.tier3Ns, documentVersion: memories.documentVersion,
}).from(memories).where(and(...readRuleConditions(MEMORY_READ_COLUMNS, read.reader, read.scope, read.filters)));

/** The documents the reader may read, with what a statement's time, its writer and a replacement read of them. */
const readableDocuments = (db: Executor, read: StoreRead) => db.select({
    projectId: documents.projectId, clusterId: documents.clusterId, documentId: documents.documentId, ownerKind: documents.ownerKind,
    ownerId: documents.ownerId, spacePublication: jsonbAsStored(documents.spacePublication).as('space_publication'), version: documents.version, versionAt: documents.versionAt,
    versionTicket: documents.versionTicket, speaker: documents.speaker, source: documents.source, host: documents.host,
    documentPeriod: documents.documentPeriod, statedDay: documents.statedDay, dayStated: documents.dayStated, administered: documents.administered,
    coverage: jsonbAsStored(documents.coverage).as('coverage'),
    writerKey: documents.writerKey, replacesDocument: documents.replacesDocument, replacesVersion: documents.replacesVersion,
    replacesBecause: documents.replacesBecause, sourceDoc: documents.sourceDoc,
}).from(documents).where(and(...readRuleConditions(DOCUMENT_READ_COLUMNS, read.reader, read.scope, read.filters)));

/**
 * The readable records and documents as a statement that names them many times names them: two expressions written once at its head
 * (readableOnce) and read in place wherever they are named, never materialized, so that the rule is written, and read by the server, once each.
 */
const READ_ONCE = { records: sql`SELECT * FROM readable_records`, docs: sql`SELECT * FROM readable_documents` };
const readableOnce = (db: Executor, read: StoreRead) => sql`readable_records AS NOT MATERIALIZED (${readableRecords(db, read)}),
    readable_documents AS NOT MATERIALIZED (${readableDocuments(db, read)})`;

/** The project's closing grants: each its writers, an app by its id or a key by its lineage, and its scope, a type's id or a Space. */
const grantsOf = (db: Executor, read: StoreRead) => db.select({ grantId: closingGrants.grantId, writers: closingGrants.writers,
    typeId: closingGrants.typeId, clusterId: closingGrants.clusterId }).from(closingGrants).where(eq(closingGrants.projectId, read.scope.projectId));

/** What the replacements of a document read of it (replacementsOf): its id, its version, its writer, as a namespace, as an app and by a key, and its Space. */
const replacedAs = (id: SQL, version: SQL, ownerKind: SQL, ownerId: SQL, key: SQL, space: SQL) => sql`SELECT DISTINCT ${id} AS document_id, ${version} AS version, ${ownerKind} || ':' || ${ownerId} AS writer,
        CASE WHEN ${ownerKind} = 'app' THEN ${ownerId} END AS app, ${key} AS key, ${space} AS space`;
/**
 * The replacements that hold over documents (core.replacements_held), `chain` and `replaced`: of the readable `docs`, each replacing one of `of`
 * (replacedAs) at the version seen, or a replacer, with its mandate -- the replaced memory's writer, its document administered,
 * the type's common order, a closing grant naming both writers of the type or of its Space --, from the earlier of its stated day and its receipt's.
 */
const replacementsOf = (docs: SQLWrapper, grants: SQLWrapper, of: SQL, typeId: SQL, commonOrder: SQL) => sql`chain AS (
        SELECT w.document_id AS by_document, w.replaces_document AS of_document, w.replaces_because AS because,
            LEAST(w.stated_day, (w.version_at AT TIME ZONE 'UTC')::pg_catalog.date) AS day,
            w.owner_kind || ':' || w.owner_id AS writer, w.administered, w.writer_key, w.owner_kind AS by_kind, w.owner_id AS by_id, w.speaker AS by_speaker, w.cluster_id AS by_space,
            w.version AS by_version, o.writer AS of_writer, o.app AS of_app, o.key AS of_key, o.space AS of_space
        FROM (${docs}) AS w JOIN (${of}) AS o ON o.document_id = w.replaces_document AND o.version = w.replaces_version
        UNION
        SELECT w.document_id, w.replaces_document, w.replaces_because, LEAST(w.stated_day, (w.version_at AT TIME ZONE 'UTC')::pg_catalog.date),
            w.owner_kind || ':' || w.owner_id, w.administered, w.writer_key,
            w.owner_kind, w.owner_id, w.speaker, w.cluster_id, w.version, c.writer, CASE WHEN c.by_kind = 'app' THEN c.by_id END, c.writer_key, c.by_space
        FROM (${docs}) AS w JOIN chain AS c ON w.replaces_document = c.by_document AND w.replaces_version = c.by_version),
    replaced AS (
        SELECT r.of_document, r.by_document, r.because, r.day, r.writer, r.mandated FROM pg_catalog.jsonb_to_recordset(
            core.replacements_held((SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('by', c.by_document, 'of', c.of_document,
                'because', c.because, 'day', c.day, 'writer', c.writer,
                'mandated', c.writer = c.of_writer OR c.administered OR COALESCE(${commonOrder}, false) OR EXISTS (SELECT 1 FROM (${grants}) AS g
                    WHERE g.writers OPERATOR(pg_catalog.&&) ARRAY[CASE WHEN c.by_kind = 'app' THEN c.by_id END, c.writer_key]
                        AND g.writers OPERATOR(pg_catalog.&&) ARRAY[c.of_app, c.of_key] AND (g.type_id = ${typeId} OR g.cluster_id = c.of_space)))), '[]')
                FROM chain AS c))
        ) AS r(of_document text, by_document text, because text, day date, writer text, mandated boolean))`;

/** The identities a unit's records' keys hold (the candidates' `unit_handles`, a list of each raw key's), a row each. */
const handleTags = (handles: SQL) => sql`(SELECT h.v FROM pg_catalog.jsonb_array_elements(${handles}) AS a(e), pg_catalog.jsonb_array_elements_text(a.e) AS h(v))`;
/** A root's class at a generation: the identities whose root it is, and itself. */
const classOf = (project: SQL, generation: number | SQL, root: SQL) => sql`(ARRAY(SELECT m.entity_id FROM core.identity_roots AS m WHERE m.project_id = ${project}
    AND m.generation = ${generation}::pg_catalog.int8 AND m.root_id = ${root}) || ${root})`;
/** The tags of the registry's row `e` (nameTags.ts), a row each, as `n`. */
const TAGS_OF_E = sql`CROSS JOIN LATERAL pg_catalog.unnest(${tagsOfRow(sql`e.entity_type`, sql`e.entity_id`)}) AS n(tag)`;
/** Whether the record `r` names one of `list` by a tag or by a name it holds in clear: what a unit's front finds its statements by. */
const foundBy = (r: 'r' | 'x', list: SQL) => sql`(${holdsOne(sql.raw(`${r}.tags`), list)} OR ${holdsOne(sql.raw(`${r}.erasure_keys`), list)})`;

/** Where a record is written (SaidIn), a row of the readable records: its document at the version it was read off, its own write, its own namespace, and its document's `speaker`, a column named. */
const recordSaidIn = (of: string, speaker: string): SQL => sql.raw(`pg_catalog.jsonb_build_array(${of}.document_id, ${of}.document_version, ${of}.tier3_ns, ${of}.owner_kind, ${of}.owner_id, ${speaker})`);
/** The same of a statement of a unit, a row of the rule's `st`, its document's speaker beside it. */
const statementSaidIn = (of: string): string => `pg_catalog.jsonb_build_array(${of}.document_id, ${of}.record_version, ${of}.tier3_ns, ${of}.owner_kind, ${of}.owner_id, ${of}.speaker)`;
/** Whether two texts write one thing: the same, a name's tag in them under any type. */
const writesSame = (one: string, other: string): SQL => sql`(${inOneWriting(sql.raw(one))} = ${inOneWriting(sql.raw(other))})`;
/** Whether a statement of the front `f` speaks of an end, a day to come or a value found wrong: of a field (first_spoken), or of the whole state, whose ends are its first items. */
const SPOKEN = sql.raw('(f.first_spoken IS NOT NULL OR f.field[1] IS NULL)');

// One unit's statements and the kernel's answer, a subquery of the unit's row `u`: each readable record of the unit, found by its members
// (its classes' tags, formed here for a unit whose front is read, or the words' index for a key of none), or `byAddress` by the addresses
// the walk formed it of; with its document's time and writer; the readable replacements of their documents, bound to the version visible,
// undone where the replacer is replaced as wrong; the closing grants naming each writer; one item a statement and field, sorted as the
// kernel reads them, its value, and the one a correction finds wrong, in the one text that the unit gives of the thing they name (nameTags.ts, asShown): the
// kernel compares two values letter by letter, and one name under two tags would be two of them, or one that took the other's place. `standings` asks each one's standing; `moved`, what the fields of its statements are read against (toldIn), in a
// statement that names the readable rows once (readableOnce), and, of the statements `moved.of` keeps, their fields; `told`, of a front `told.matches`
// keeps, where the words its row shows come from, beside the records it names, and the documents of those that say an end it tells (ToldOfUnit), or, of a
// `history`, where the day each statement holds from comes from, by its key, where another says it (`begun`). To a model, `stood`: the standings, each
// value a challenger gives in the place of its own with where it is written (BesideEntry); and `over`, where what ends or challenges an occurrence is,
// which its reports' standings name nothing of.
function frontOfUnit(db: Executor, read: StoreRead & Omit<HoldsAt, 'generation'> & FormedAt, standings: boolean, byAddress = false, moved?: { readonly of?: SQL },
    told?: { readonly matches: SQL | undefined } | 'history') {
    const u = (column: string) => (column === 'members' ? sql`(SELECT k.members FROM unit_members AS k)` : sql.raw(`"u"."${column}"`));
    const project = sql`${read.scope.projectId}::pg_catalog.text`;
    const { records, docs } = moved !== undefined ? READ_ONCE : { records: readableRecords(db, read), docs: readableDocuments(db, read) };
    const grants = grantsOf(db, read);
    // Of `moved`, whether the project holds a grant at all is asked once, before each statement's own: one that holds none, as most, asks no more.
    const granted = (list: SQL) => (moved !== undefined ? sql`(CASE WHEN EXISTS (${grants}) THEN ${list} ELSE '{}'::pg_catalog.text[] END)` : list);
    const day = sql`${read.day}::pg_catalog.date`;
    const from = read.heldIn === undefined ? sql`NULL::pg_catalog.date` : sql`${read.heldIn.from}::pg_catalog.date`;
    // A window's last day is in it: the kernel reads a window to its day after.
    const to = read.heldIn === undefined ? sql`NULL::pg_catalog.date` : sql`(${read.heldIn.to}::pg_catalog.date + 1)`;
    const ask: FrontAsk = { day, heldFrom: from, heldTo: to, each: sql`(SELECT x.each FROM shape AS x)`, flow: sql`(SELECT x.flow FROM shape AS x)`,
        commonOrder: sql`(SELECT x.common_order FROM shape AS x)`, referenced: sql`(SELECT x.referenced FROM shape AS x)`, standings };
    const shaped = (of: string) => ({ flow: sql.raw(`${of}.flow`), commonOrder: sql.raw(`${of}.common_order`), referenced: sql.raw(`${of}.referenced`) });
    // The records the answer carries with their facts: with standings, every statement, which a history lists; else those the front names.
    const named = standings ? sql`` : sql`WHERE pg_catalog.jsonb_build_array(s.space, s.record) IN (
            SELECT e FROM pg_catalog.jsonb_path_query(f.front, 'lax $.front[*].values[*].records[*]') AS e
            UNION SELECT e FROM pg_catalog.jsonb_path_query(f.front, 'lax $.*.newest[*]') AS e)`;
    // A statement's columns, of a record the reader may read and its document; a unit's records found by the index their key's words name
    // where it names no identity, else through its members' tags (an identity's words being every subject's), then held to its key whole.
    // A key that names none is its stage's set, in code point order, which is "C"'s: its form's words are the words the index holds.
    const columnsOf = (from: SQL, document: SQL) => sql`m.cluster_id AS space, m.memory_id AS record, m.document_id, m.owner_kind, m.owner_id,
            m.deleted_at, m.deletion_claim, m.space_publication, m.passage_ordinal, m.content, m.extracted_fields, m.event_period, m.event_period_label,
            m.unit_key, m.asserts, m.mark_fields, m.created_at, m.tier3_ns, m.document_version AS record_version, d.version, d.version_ticket, d.version_at, d.speaker, d.source, d.host, d.document_period,
            COALESCE(d.stated_day, (m.created_at AT TIME ZONE 'UTC')::pg_catalog.date) AS day, COALESCE(d.day_stated, false) AS attested,
            COALESCE(d.administered, false) AS administered, d.writer_key, d.space_publication AS document_publication, d.owner_kind AS document_owner_kind,
            d.owner_id AS document_owner_id, d.cluster_id AS document_space, d.coverage${moved !== undefined ? sql`, d.source_doc` : sql``}
        FROM ${from} AS m ${document}`;
    // Each statement's document by its key, fenced: one lookup a statement, never the readable documents read whole beside them.
    const byKey = sql`LEFT JOIN LATERAL (SELECT * FROM (${docs}) AS k WHERE k.document_id = m.document_id OFFSET 0) AS d ON true`;
    // The members' tags alone find a unit's statements, fenced so that no plan reads beside them the words' index, whose entries are every
    // statement of the type.
    const byMembers = sql`(SELECT * FROM (${records}) AS r WHERE ${foundBy('r', u('members'))} OFFSET 0)`;
    const ofKey = sql`m.type_id = ${u('type_id')} AND m.unit_key IS NOT NULL AND ${unitFormOf(sql`m.unit_key`, read)} = ARRAY[${u('words_md5')}, ${u('roots')}]`;
    // A statement of the unit as a told line gives what it says (MovedNow), its value aside.
    const saidBy = (of: 's' | 'o') => sql`pg_catalog.jsonb_build_object('projectId', ${project}, ${sql.raw(`'record', ${of}.record, 'ordinal', ${of}.passage_ordinal, 'clusterId', ${of}.space, 'by', ${of}.document_id, `
        + `'sourceDoc', ${of}.source_doc, 'version', ${of}.version, 'ownerKind', ${of}.owner_kind, 'ownerId', ${of}.owner_id, 'spacePublication', ${of}.space_publication, 'speaker', ${of}.speaker, `
        + `'host', ${of}.host, 'day', ${of}.day, 'bound', NOT ${of}.attested, 'saidIn', ${statementSaidIn(of)}`)})`;
    // What a field's statements are read against (`now`): what stands in front, each value as its reader is told it (MovedNow): one alone by the
    // statement that first gave it, that the day since which it holds, who said so and where be one statement's -- the first of those that state
    // it, else another dated so; of a day none of them gives, as one a correction takes over, by the first, and nothing said of since when --;
    // several, each by its latest, as beside a row.
    const dated = (of: 's' | 'o') => sql.raw(`COALESCE((e ->> 'since')::pg_catalog.date IN (${of}.day, pg_catalog.lower(${of}.event_period), pg_catalog.lower(${of}.document_period)), false)`);
    const now = sql`(SELECT pg_catalog.jsonb_build_object('notCompared', e -> 'not_compared', 'since', CASE WHEN pg_catalog.count(*) = 1 AND pg_catalog.bool_and(p.dated) THEN e -> 'since' END,
            'values', pg_catalog.jsonb_agg(p.said || pg_catalog.jsonb_build_object('value', v.value ->> 'value') ORDER BY v.n))
        FROM pg_catalog.jsonb_array_elements(e -> 'values') WITH ORDINALITY AS v(value, n)
            CROSS JOIN LATERAL (SELECT pg_catalog.jsonb_array_length(e -> 'values') > 1 AS several, v.value -> 'records' -> CASE WHEN pg_catalog.jsonb_array_length(e -> 'values') > 1 THEN 0 ELSE -1 END AS of
                OFFSET 0) AS first
            JOIN st AS s ON s.space = first.of ->> 0 AND s.record = first.of ->> 1
            CROSS JOIN LATERAL (SELECT ${saidBy('s')} AS said, ${dated('s')} AS dated WHERE first.several OR ${dated('s')}
                UNION ALL SELECT ${saidBy('o')}, true FROM st AS o WHERE NOT first.several AND NOT ${dated('s')} AND ${dated('o')}
                    AND v.value -> 'records' @> pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_array(o.space, o.record))
                UNION ALL SELECT ${saidBy('s')}, false WHERE NOT first.several AND NOT ${dated('s')} LIMIT 1) AS p)`;
    // What a statement's fields are read against: the fields that say what the unit is of or when, no value of it (`apart`); and of each field in
    // front, what stands there, or that every statement of it does (`now`, true). None of a unit of one statement that holds, nor of an
    // occurrence, whose statements state no field that follows another.
    const against = sql`CASE WHEN f.front ? 'front' AND (${SPOKEN} OR EXISTS (SELECT 1 FROM st OFFSET 1)) THEN (
            SELECT pg_catalog.jsonb_build_object('apart', pg_catalog.to_jsonb(f.excluded), 'now', pg_catalog.jsonb_object_agg(n.field, COALESCE(n.now, 'true')))
            FROM (SELECT e ->> 'field' AS field, CASE WHEN (SELECT pg_catalog.sum(pg_catalog.jsonb_array_length(x -> 'records')) FROM pg_catalog.jsonb_array_elements(e -> 'values') AS x)
                        < pg_catalog.cardinality(pg_catalog.array_positions(f.field, e ->> 'field')) THEN ${now} END AS now
                FROM pg_catalog.jsonb_array_elements(f.front -> 'front') AS e) AS n) END`;
    // Of the fields a statement speaks so of (SPOKEN), all where it speaks of the whole state, where each statement of them stands in the field, and
    // what closed it there, since a statement stands in the unit while any one of its fields does: the kernel asked again, once, of the ends of the
    // whole, which come first, and of the items from the first of those fields to the last, each item a statement of its own (`again`, its standings in the
    // items' order: the field where a Space stands, and the item's number where a record does, by which one names what closed it). With them
    // the statement each item is of (`items`), the statements in the order of the unit's own standings (`numbers`), and the values no
    // statement of which held on a day, each found wrong or closed by a word said before the day it was to hold from (`nevers`), looked
    // for where a word can make one. The items are the arrays the kernel was handed: no unit reads its statements twice.
    const run = (name: string) => sql.raw(`(CASE WHEN f.field[1] IS NULL THEN f."${name}" ELSE f."${name}"[g.first:g.last] END) AS "${name}"`);
    const again = sql`LEFT JOIN LATERAL (
        SELECT k.again, i.statement AS items, ARRAY(SELECT DISTINCT n.n FROM pg_catalog.unnest(f.statement) AS n(n) ORDER BY n.n) AS numbers, CASE WHEN f.doubted THEN (
                SELECT pg_catalog.jsonb_object_agg(x.field, x.values) FROM (SELECT v.field, pg_catalog.jsonb_agg(v.value) AS values FROM (
                    SELECT s.field, s.value FROM ROWS FROM (pg_catalog.unnest(i.field), pg_catalog.unnest(i.value), pg_catalog.jsonb_array_elements(k.again)) AS s(field, value, e)
                    WHERE s.value IS NOT NULL GROUP BY s.field, s.value
                    HAVING pg_catalog.bool_and(s.e ->> 2 = 'corrected' OR COALESCE(s.e ->> 4 <= s.e ->> 3
                        AND COALESCE(i.day[(s.e ->> 6)::pg_catalog.int4]::pg_catalog.text, s.e ->> 7) < s.e ->> 3, false))
                        FILTER (WHERE s.e ->> 2 NOT IN ('proposed', 'planned', 'unplaced'))) AS v GROUP BY v.field) AS x) END AS nevers
        FROM (SELECT pg_catalog.array_position(f.field, f.first_spoken) AS first,
                pg_catalog.array_position(f.field, f.last_spoken) + pg_catalog.cardinality(pg_catalog.array_positions(f.field, f.last_spoken)) - 1 AS last OFFSET 0) AS g
            CROSS JOIN LATERAL (SELECT ${sql.join(FRONT_ITEMS.filter((name) => name !== 'space' && name !== 'record').map(run), sql`, `)} OFFSET 0) AS i
            CROSS JOIN LATERAL (SELECT ARRAY(SELECT pg_catalog.generate_series(1, pg_catalog.cardinality(i.statement))) AS item OFFSET 0) AS n
            CROSS JOIN LATERAL (SELECT ${unitFront((name) => sql.raw(name === 'statement' ? 'n.item' : name === 'space' ? 'i.field' : name === 'record' ? 'n.item::pg_catalog.text[]' : `i."${name}"`),
                { ...ask, heldFrom: sql`NULL`, heldTo: sql`NULL`, each: sql`false`, ...shaped('f'), standings: true })} -> 'standings' AS again OFFSET 0) AS k
        WHERE f.front ? 'front' AND ${SPOKEN}) AS a ON true`;
    // The statements in their order, the latest stated first; and whether a value holds a tag, whose name another statement may write under another type: then it is
    // the one text of all that write the same thing in its field (`given`), a correction's too, which the kernel compares with theirs.
    const latestFirst = sql.raw('s.day DESC, s.version_ticket DESC NULLS LAST, s.passage_ordinal, s.record');
    const names = (value: string) => sql.raw(`pg_catalog.strpos(${value}, '[') > 0`);
    const givenAs = (value: string) => sql`CASE WHEN ${names(value)} THEN COALESCE((SELECT g.texts FROM given AS g) ->> (i.field || E'\\x01' || ${inOneWriting(sql.raw(value))}), ${sql.raw(value)}) ELSE ${sql.raw(value)} END`;
    // The order the kernel reads a unit's items in, a field's by their starts, then the latest stated first: `stated` counts a field's own in the order of
    // the statements (`latest`), numbered once for all the fields.
    const byField = sql`r.field NULLS FIRST, CASE WHEN r.each THEN r.document END, CASE WHEN r.each THEN r.passage_ordinal END, r.start NULLS LAST, r.stated`;
    // The first and the last of the fields a statement of the unit speaks so of (SPOKEN), and whether one can have kept a value from ever holding.
    const spoken = sql`pg_catalog.min(r.field) FILTER (WHERE r.speaks) AS first_spoken, pg_catalog.max(r.field) FILTER (WHERE r.speaks) AS last_spoken, pg_catalog.bool_or(r.doubts) AS doubted`;
    // The period a statement is of, and the one its document covers, which places it.
    const ownPeriod = sql`CASE WHEN x.each OR x.form IN ('by', 'within') THEN NULL
                WHEN x.form = 'at' AND s.event_period IS NOT NULL AND (s.extracted_fields ? x.at_field
                    OR pg_catalog.upper(s.event_period) OPERATOR(pg_catalog.-) pg_catalog.lower(s.event_period) = 1)
                THEN pg_catalog.daterange(pg_catalog.lower(s.event_period), NULL) ELSE s.event_period END`;
    const covers = coversOf(sql`s.document_period`);
    // Whether a statement speaks of an end, of a day to come when it was made or still, or of a value found wrong; and whether of the last two.
    const speaks = moved !== undefined ? sql`,
            (s.asserts IN ('ends', 'corrects') OR pg_catalog.upper(${ownPeriod}) IS NOT NULL OR p.because IS NOT NULL
                OR GREATEST(pg_catalog.lower(${ownPeriod}), s.day, pg_catalog.lower(${covers})) > LEAST(s.day, ${day})) AS speaks,
            (s.asserts = 'corrects' OR p.because IS NOT NULL OR GREATEST(pg_catalog.lower(${ownPeriod}), pg_catalog.lower(${covers})) > s.day) AS doubts` : sql``;
    // Of a front that tells an end, of a field or of the occurrence (`over`), or the day of one to come (`next`), each document that says it, with its version:
    // a statement of an end, of the whole or of one of those fields by the day, or on that day to come; one whose own period is past, or ends on that day; and a
    // memory that replaced one of a fact as changed, or, of an occurrence that is over, as wrong.
    const endDay = sql`COALESCE(pg_catalog.lower(${ownPeriod}), s.day)`;
    const says = sql`(n.over OR '' = ANY(n.fields) OR s.extracted_fields ?| n.fields)`;
    const endedBy = sql`SELECT e.document, e.version, e.said
        FROM (SELECT ARRAY(SELECT pg_catalog.jsonb_array_elements_text(e -> 'fields') FROM pg_catalog.jsonb_array_elements(NULLIF(f.front -> 'ended', 'null')) AS e) AS fields,
                COALESCE(f.front -> 'occurrence' ->> 'status' = 'ended', false) AS over, (f.front ->> 'next_change')::pg_catalog.date AS next OFFSET 0) AS n
            CROSS JOIN st AS s CROSS JOIN shape AS x LEFT JOIN replaced AS p ON p.of_document = s.document_id
            CROSS JOIN LATERAL (SELECT s.document_id AS document, s.version, ${sql.raw(statementSaidIn('s'))} AS said WHERE NOT COALESCE(p.because = 'wrong' AND p.mandated, false) AND ((s.asserts = 'ends'
                        AND CASE WHEN ${endDay} > ${day} THEN ${endDay} = n.next
                            ELSE n.over OR s.mark_fields ?| n.fields OR (s.mark_fields = '{}' AND pg_catalog.cardinality(n.fields) > 0) END) OR (pg_catalog.upper(${ownPeriod}) <= ${day} AND ${says}) OR pg_catalog.upper(${ownPeriod}) = n.next)
                UNION ALL SELECT p.by_document, b.by_version, ${documentSaidIn(db, read.scope.projectId, 'b', REPLACING_SAID)}
                    FROM (SELECT c.* FROM chain AS c WHERE c.by_document = p.by_document LIMIT 1) AS b
                    WHERE (p.because = 'changed' OR n.over) AND s.asserts NOT IN ('ends', 'proposes') AND p.mandated AND p.day <= ${day} AND ${says}) AS e
        WHERE n.over OR n.next IS NOT NULL OR pg_catalog.cardinality(n.fields) > 0`;
    // What a told row says beside the records it names, each thing by one statement at the least that gives it: the unit's words as they are written; the
    // day a field's value holds since, by a statement that starts it that day, of that value first, since a statement may take the place of a closed one;
    // the day it is attested until, by one whose document covers its value to it; the day the front next changes, and an occurrence's; what each record its
    // lists name is challenged or was closed by (`marking`); and, of a window asked, each value over each stretch of it (`held_by`). A statement's start is
    // its own period's, else its change's or its end's attested day, else the first its document covers, else its claim's day (unit_front.sql); an
    // occurrence's report starts nothing, and gives the day it says; a proposal says when nothing holds. Of two that give a thing alike, one whose memory was
    // replaced as wrong comes last.
    const starts = sql`CASE WHEN x.each OR s.asserts = 'proposes' THEN NULL WHEN ${ownPeriod} IS NOT NULL THEN pg_catalog.lower(${ownPeriod})
                WHEN s.asserts IN ('changes', 'ends') THEN CASE WHEN s.attested THEN s.day END WHEN ${covers} IS NOT NULL THEN pg_catalog.lower(${covers}) WHEN s.attested THEN s.day END`;
    const timed = sql`timed AS MATERIALIZED (
            SELECT s.space, s.record, s.document_id AS document, (pg_catalog.dense_rank() OVER (ORDER BY s.space, s.record))::pg_catalog.int4 AS nth, ${sql.raw(statementSaidIn('s'))} AS said, s.day,
                LEAST(s.day, CASE WHEN ${ownPeriod} IS NOT NULL THEN COALESCE(pg_catalog.lower(${ownPeriod}), '-infinity') END, pg_catalog.lower(${covers})) AS earliest, GREATEST(s.day, pg_catalog.lower(${ownPeriod}), pg_catalog.lower(${covers})) AS latest,
                s.asserts, s.extracted_fields AS fields, s.mark_fields, s.unit_key -> 2 AS words, ${starts} AS starts,
                CASE WHEN NOT x.each AND ${ownPeriod} IS NULL AND s.asserts NOT IN ('changes', 'ends', 'proposes') THEN pg_catalog.upper(${covers}) END AS covered_to,
                CASE WHEN x.each AND s.asserts NOT IN ('ends', 'proposes') THEN pg_catalog.lower(s.event_period) END AS occurs, COALESCE(p.because = 'wrong' AND p.mandated, false) AS wronged
            FROM st AS s CROSS JOIN shape AS x LEFT JOIN replaced AS p ON p.of_document = s.document_id)`;
    const giving = (which: SQL, first?: SQL) => sql`(SELECT t.said FROM timed AS t WHERE ${which} ORDER BY ${first === undefined ? sql`` : sql`${first} DESC, `}t.wronged, t.day DESC, t.space, t.record LIMIT 1)`;
    /** A memory that replaces another and states nothing here, by its document's id so named: where its words are, its first page. */
    const replacing = (document: string) => sql`(SELECT ${documentSaidIn(db, read.scope.projectId, 'c', REPLACING_SAID)}
                        FROM chain AS c WHERE c.by_document = ${sql.raw(document)} LIMIT 1)`;
    const ofRow = told === 'history' ? undefined : told;
    const inWindow = ofRow !== undefined && read.heldIn !== undefined;
    // A state's items, each by itself: the kernel asked again of them, each a statement of its own, at a day past every other, where none stands in front beside
    // another -- what a unit of many values in front costs by their square --, and each says from when to when it held and which item closed it or found it wrong,
    // the statement of each by its place among the unit's (`nth`). Asked where a window is, or where one the row names not may have closed one its lists name.
    const alone = sql`alone AS MATERIALIZED (
        SELECT e.n, f.statement[e.n] AS statement, e.e ->> 2 AS standing, (e.e ->> 3)::pg_catalog.date AS begun, (e.e ->> 4)::pg_catalog.date AS until,
            e.e ->> 5 AS by_document, f.statement[(e.e ->> 6)::pg_catalog.int4] AS by_statement
        FROM (SELECT ${unitFront((name) => sql.raw(name === 'statement' ? 'g.item' : name === 'record' ? 'g.item::pg_catalog.text[]' : `f."${name}"`),
            { ...ask, day: sql`'infinity'::pg_catalog.date`, heldFrom: sql`NULL`, heldTo: sql`NULL`, each: sql`false`, ...shaped('f'), standings: true })} -> 'standings' AS standings
            FROM (SELECT ARRAY(SELECT pg_catalog.generate_series(1, pg_catalog.cardinality(f.statement))) AS item${inWindow ? sql`` : sql` WHERE NOT f.each AND (SELECT h.may FROM hidden AS h) AND (f.front #>> '{earlier,count}')::pg_catalog.int4 + (f.front #>> '{corrected,count}')::pg_catalog.int4 > 0`}) AS g) AS k
            CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(k.standings) WITH ORDINALITY AS e(e, n))`;
    // The window's values, each with the statement that held it and what closed that one (`i`). Of the statements that held one value, those that reach a day none
    // before them did (`w`), and of these where a stretch of it begins and ends (`h`): begun on another day than its own statement's, by the one whose place that
    // one took.
    const heldBy = sql`held_by AS MATERIALIZED (
        SELECT h.*, h.before IS NULL OR h.first > h.before + 1 AS begins, h.after IS NULL OR h.after > h.last + 1 AS ends
        FROM (SELECT w.*, pg_catalog.lag(w.last) OVER v AS before, pg_catalog.lead(w.first) OVER v AS after
            FROM (SELECT i.*, pg_catalog.max(i.last) OVER (PARTITION BY i.field, i.value ORDER BY i.first, i.last DESC, i.n ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS reached
                FROM (SELECT a.n, f.field[a.n] AS field, f.value[a.n] AS value, a.statement, a.by_document, a.by_statement,
                        GREATEST(a.begun, CASE WHEN f.period[a.n] IS NULL AND NOT f.attested[a.n] AND (f.kind[a.n] = 'changes' OR f.covers[a.n] IS NULL) THEN f.day[a.n] END, ${from}) AS first,
                        LEAST(a.until, ${to}) - 1 AS last
                    FROM alone AS a WHERE a.standing = 'earlier') AS i
                WHERE i.first <= i.last) AS w
            WHERE w.reached IS NULL OR w.last > w.reached WINDOW v AS (PARTITION BY w.field, w.value ORDER BY w.first)) AS h)`;
    // What says that an occurrence is over or challenged, by its document and its record: a word that it ended, by the day; and, where a memory took the place of
    // each of its reports by then, those with no mandate, since one that has it closes the report it replaced by name.
    const undoing = sql`SELECT s.document_id AS document, s.record FROM st AS s LEFT JOIN replaced AS p ON p.of_document = s.document_id
                WHERE s.asserts = 'ends' AND s.attested AND s.day <= ${day} AND NOT COALESCE(p.because = 'wrong' AND p.mandated, false)
            UNION ALL SELECT p.by_document, NULL FROM st AS s JOIN replaced AS p ON p.of_document = s.document_id
                WHERE s.asserts NOT IN ('ends', 'proposes') AND NOT p.mandated AND NOT EXISTS (SELECT 1 FROM st AS o LEFT JOIN replaced AS q ON q.of_document = o.document_id AND q.day <= ${day}
                    WHERE o.asserts NOT IN ('ends', 'proposes') AND q.of_document IS NULL)`;
    const listed = (list: string, record: string) => sql.raw(`(f.front #> '{${list},newest}') @> pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_array(${record}))`);
    // The items at the day of the statements `challenged` names and of those that may challenge one: any but a plain claim, which speaks of its own day alone, where
    // its memory takes no other's place and no one corrects a value of its field. The standings at the day set each value in front beside every other, and hundreds
    // of such claims would each stand beside all the rest.
    const contested = sql`(SELECT ${sql.join(FRONT_ITEMS.map((name) => sql.raw(`pg_catalog.array_agg(z."${name === 'stated' ? 'nth' : name}" ORDER BY z.n) AS "${name}"`)), sql`, `)}
            FROM (SELECT y.*, (pg_catalog.row_number() OVER (PARTITION BY y.field ORDER BY y.stated))::pg_catalog.int4 AS nth
                FROM ROWS FROM (${sql.raw(FRONT_ITEMS.map((name) => `pg_catalog.unnest(f."${name}")`).join(', '))}) WITH ORDINALITY AS y(${sql.raw(FRONT_ITEMS.map((name) => `"${name}"`).join(', '))}, n)
                WHERE y.kind <> 'states' OR y.period IS NOT NULL OR y.covers IS NOT NULL OR y.document = ANY (f.replaced_by) OR ${listed('challenged', 'y.space, y.record')}
                    OR y.field IN (SELECT q.field FROM ROWS FROM (pg_catalog.unnest(f.field), pg_catalog.unnest(f.kind)) AS q(field, kind) WHERE q.kind = 'corrects')) AS z)`;
    // Whether one the row names not may have closed, found wrong or challenged a record its lists name: a memory that took another's place; or a statement that speaks
    // of a day no earlier than one of those records does, since what closes a statement, corrects it or challenges it was said no earlier than it was, or holds from
    // after it began to. Else each that did is a record the row names.
    const hidden = sql`hidden AS MATERIALIZED (
        SELECT EXISTS (SELECT 1 FROM replaced) OR COALESCE((SELECT pg_catalog.max(t.latest) FROM timed AS t WHERE t.asserts <> 'proposes' AND pg_catalog.jsonb_build_array(t.space, t.record) NOT IN (
                SELECT e FROM pg_catalog.jsonb_path_query(f.front, ${sql.raw(`'lax $.front[*].values[*].records[0 to ${SAID_BY_SHOWN - 1}]'`)}) AS e
                UNION ALL SELECT e FROM pg_catalog.jsonb_path_query(f.front, 'lax $.*.newest[*]') AS e))
            >= (SELECT pg_catalog.min(t.earliest) FROM timed AS t WHERE ${listed('earlier', 't.space, t.record')} OR ${listed('corrected', 't.space, t.record')} OR ${listed('challenged', 't.space, t.record')}), false) AS may)`;
    // What marks the records a told row's lists name, by the document and the record of each: what closed or found wrong each value of one of `earlier` or
    // `corrected`, by the day or before it was to hold from, an occurrence's report by the memory that took its place; what challenges one of `challenged`; and
    // what challenges an occurrence, whose reports carry no such entry.
    const marking = sql`marking AS (
        SELECT a.by_document AS document, c.record FROM alone AS a JOIN timed AS o ON o.nth = a.statement LEFT JOIN timed AS c ON c.nth = a.by_statement
            WHERE a.by_document IS NOT NULL AND (a.standing = 'corrected' OR a.until <= GREATEST(${day}, a.begun)) AND (${listed('earlier', 'o.space, o.record')} OR ${listed('corrected', 'o.space, o.record')})
        UNION SELECT p.by_document, NULL FROM replaced AS p JOIN timed AS o ON o.document = p.of_document
            WHERE f.each AND p.mandated AND (p.because = 'wrong' OR p.day <= ${day}) AND (${listed('earlier', 'o.space, o.record')} OR ${listed('corrected', 'o.space, o.record')})
        UNION SELECT b.b ->> 5, b.b ->> 4 FROM (SELECT ${unitFront((name) => sql.raw(`c."${name}"`), { ...ask, heldFrom: sql`NULL`, heldTo: sql`NULL`, each: sql`false`, ...shaped('f'), standings: true })} -> 'standings' AS standings
                FROM ${contested} AS c WHERE (f.front #>> '{challenged,count}')::pg_catalog.int4 > 0 AND NOT f.each AND (SELECT h.may FROM hidden AS h) OFFSET 0) AS k
            CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(k.standings) AS e(e) CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(e.e -> 9) AS b(b)
            WHERE b.b ->> 0 = 'challenged' AND ${listed('challenged', 'e.e -> 0, e.e -> 1')}
        UNION SELECT u.document, u.record FROM (${undoing}) AS u WHERE f.front #>> '{occurrence,challenged}' = 'true')`;
    const toldOf = sql`(CASE WHEN ${ofRow?.matches ?? sql`true`} THEN (WITH ${timed},
        ending AS MATERIALIZED (${endedBy}),
        ${hidden},
        ${alone},
        ${marking}${inWindow ? sql`,
        ${heldBy}` : sql``}
        SELECT pg_catalog.jsonb_build_object('ending', (SELECT pg_catalog.jsonb_agg(DISTINCT pg_catalog.jsonb_build_array(e.document, e.version)) FROM ending AS e WHERE e.version IS NOT NULL),
            'saidIn', (SELECT pg_catalog.jsonb_agg(DISTINCT q.said) FROM (
                SELECT e.said FROM ending AS e
                UNION ALL SELECT ${giving(sql`t.words = ${u('words')}`)}
                UNION ALL SELECT ${giving(sql`t.starts = d.day AND (d.field = '' OR t.fields ? d.field OR t.mark_fields ? d.field)`, writesSame("COALESCE(t.fields ->> d.field, '')", 'd.value'))}
                    FROM (SELECT e ->> 'field' AS field, e -> 'values' -> 0 ->> 'value' AS value, (e ->> 'since')::pg_catalog.date AS day FROM pg_catalog.jsonb_array_elements(f.front -> 'front') AS e${inWindow ? sql`
                        UNION ALL SELECT h.field, h.value, h.first FROM held_by AS h JOIN timed AS o ON o.nth = h.statement
                        WHERE h.begins AND h.first > ${from} AND h.first <> COALESCE(o.starts, o.day)` : sql``}) AS d WHERE d.day IS NOT NULL
                UNION ALL SELECT ${giving(sql`t.covered_to = d.day AND EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements_text(d.values) AS x(value) WHERE ${writesSame("COALESCE(t.fields ->> d.field, '')", 'x.value')})`)}
                    FROM (SELECT e ->> 'field' AS field, pg_catalog.jsonb_path_query_array(e, '$.values[*].value') AS values, (e ->> 'attested_until')::pg_catalog.date AS day
                        FROM pg_catalog.jsonb_array_elements(f.front -> 'front') AS e) AS d WHERE d.day IS NOT NULL
                UNION ALL SELECT ${giving(sql`d.day IN (t.starts, t.covered_to, t.occurs)`)}
                    FROM (VALUES ((f.front ->> 'next_change')::pg_catalog.date), ((f.front -> 'occurrence' ->> 'day')::pg_catalog.date)) AS d(day) WHERE d.day IS NOT NULL
                UNION ALL SELECT ${replacing('p.by_document')} FROM replaced AS p WHERE p.mandated AND p.because = 'changed' AND p.day = (f.front ->> 'next_change')::pg_catalog.date
                UNION ALL SELECT COALESCE(t.said, ${replacing('m.document')}) FROM marking AS m LEFT JOIN timed AS t ON t.document = m.document AND t.record = m.record${inWindow ? sql`
                UNION ALL SELECT t.said FROM held_by AS h JOIN timed AS t ON t.nth = h.statement
                UNION ALL SELECT COALESCE(t.said, ${replacing('h.by_document')})
                    FROM held_by AS h LEFT JOIN timed AS t ON t.nth = h.by_statement WHERE h.ends AND h.last < ${to} - 1 AND h.by_document IS NOT NULL` : sql``}) AS q WHERE q.said IS NOT NULL))) END)`;
    // Of a history, the day a statement holds from where its own words do not say it: a correction's, or a memory's that found another wrong, from the start of the
    // one whose place it takes; a covered period's, from the change to its value within it. By a statement of its field that starts that day, of its value first.
    const begun = sql`(WITH ${timed} SELECT pg_catalog.jsonb_object_agg(q.name, q.said) FROM (
            SELECT o.space || ' ' || o.record AS name, pg_catalog.jsonb_agg(DISTINCT g.said) AS said
            FROM pg_catalog.jsonb_array_elements(f.front -> 'standings') AS e(e) JOIN timed AS o ON o.space = e.e ->> 0 AND o.record = e.e ->> 1
                CROSS JOIN LATERAL (SELECT i.field, i.value FROM ROWS FROM (pg_catalog.unnest(f.statement), pg_catalog.unnest(f.field), pg_catalog.unnest(f.value)) AS i(statement, field, value)
                    WHERE i.statement = o.nth) AS i
                CROSS JOIN LATERAL (SELECT ${giving(sql`t.starts = (e.e ->> 3)::pg_catalog.date AND (i.field = '' OR t.fields ? i.field OR t.mark_fields ? i.field)`, writesSame("COALESCE(t.fields ->> i.field, '')", 'i.value'))} AS said) AS g
            WHERE (e.e ->> 3)::pg_catalog.date <> COALESCE(o.starts, o.day) AND g.said IS NOT NULL GROUP BY 1) AS q)`;
    // The value a challenger gives where it was found wrong is that of the statement that took its place: by the one that closed it, of those that give it. No unit
    // that holds no such entry reads its statements for it.
    const challenged = (of: string) => sql.raw(`pg_catalog.jsonb_path_exists(${of} ? (@[0] == "challenged" && @[2] != null && @[4] != null)')`);
    const over = sql`(CASE WHEN f.front #>> '{occurrence,status}' = 'ended' OR f.front #>> '{occurrence,challenged}' = 'true' THEN (WITH ${timed}
            SELECT pg_catalog.jsonb_agg(DISTINCT COALESCE(t.said, ${replacing('m.document')})) FROM (${undoing}) AS m
                LEFT JOIN timed AS t ON t.document = m.document AND t.record = m.record) END)`;
    const stood = sql`(CASE WHEN ${challenged("f.front, 'strict $.standings[*][9][*]")} THEN (WITH ${timed}, stand AS MATERIALIZED (
                SELECT e.e, e.n FROM pg_catalog.jsonb_array_elements(f.front -> 'standings') WITH ORDINALITY AS e(e, n))
            SELECT pg_catalog.jsonb_agg(CASE WHEN ${challenged("h.e, 'strict $[9][*]")} THEN pg_catalog.jsonb_set(h.e, '{9}', (SELECT pg_catalog.jsonb_agg(b.b || CASE WHEN b.b ->> 0 = 'challenged' THEN
                    pg_catalog.jsonb_build_array((SELECT ${giving(sql`t.asserts <> 'proposes' AND ${writesSame("COALESCE(t.fields ->> (b.b ->> 1), '')", '(b.b ->> 2)')}`, sql`(t.document = (SELECT c.e ->> 5 FROM stand AS c WHERE c.e ->> 0 = o.space AND c.e ->> 1 = o.record))`)}
                        FROM timed AS o WHERE o.space = b.b ->> 3 AND o.record = b.b ->> 4 AND NOT ${writesSame("COALESCE(o.fields ->> (b.b ->> 1), '')", '(b.b ->> 2)')})) ELSE '[]' END ORDER BY b.n)
                    FROM pg_catalog.jsonb_array_elements(h.e -> 9) WITH ORDINALITY AS b(b, n))) ELSE h.e END ORDER BY h.n) FROM stand AS h)
        ELSE f.front -> 'standings' END)`;
    // The tags its statements are found by: its records' own handles, and every identity its participants' classes hold, each root's class by
    // a probe of its own (a list of roots compared at once is read by no index); none for a key that names no identity. And its words
    // outside its lists, which a statement those tags find is held to before its places are filled: one naming the identity under other
    // words, of the type, is turned away at the price of a digest.
    return sql`(WITH RECURSIVE unit_members AS MATERIALIZED (
        SELECT CASE WHEN ${u('roots')} = '' THEN NULL ELSE ARRAY(
            SELECT DISTINCT h.v FROM ${handleTags(u('unit_handles'))} AS h(v)
            UNION SELECT n.tag FROM core.entity_identity AS e ${TAGS_OF_E}
            WHERE e.project_id = ${project} AND e.entity_id IN (
                SELECT w.member FROM pg_catalog.unnest(pg_catalog.string_to_array(${u('roots')}, ' ')) AS k(root)
                CROSS JOIN LATERAL pg_catalog.unnest(${classOf(project, read.generation, sql`k.root`)}) AS w(member))) END AS members,
            l.lists, ${wordsOutside(u('words'), sql`l.lists`)} AS outside
        FROM (SELECT ARRAY(SELECT w.key FROM pg_catalog.jsonb_each(${u('words')}) AS w WHERE pg_catalog.jsonb_typeof(w.value) = 'array') AS lists) AS l),
    st AS (${byAddress ? sql`
        SELECT ${columnsOf(sql`(SELECT r.* FROM pg_catalog.unnest(pg_catalog.string_to_array(${u('unit_addresses')}, ',')) AS a(v)
            CROSS JOIN LATERAL (SELECT * FROM (${records}) AS x WHERE x.cluster_id = pg_catalog.split_part(a.v, ' ', 1)
                AND x.memory_id = pg_catalog.split_part(a.v, ' ', 2) OFFSET 0) AS r)`, byKey)}),` : sql`
        SELECT ${columnsOf(sql`(SELECT m.* FROM (${records}) AS m WHERE ${u('alone_space')} IS NULL AND ${u('members')} IS NULL
            AND ${unitWords(sql`m.unit_key`)} = ${u('words_md5')} AND ${ofKey}
        UNION ALL
        SELECT m.* FROM ${byMembers} AS m WHERE ${u('alone_space')} IS NULL AND ${u('members')} IS NOT NULL
            AND ${wordsOutside(sql`m.unit_key -> 2`, sql`(SELECT k.lists FROM unit_members AS k)`)} = (SELECT k.outside FROM unit_members AS k) AND ${ofKey}
        UNION ALL
        -- A record alone by its key, its Space compared not distinct beside the rule's Spaces: a second condition on the Space's index makes it
        -- look as narrow as the key to a planner with no statistics, which then reads the Space whole for each record.
        SELECT m.* FROM (${records}) AS m WHERE ${u('alone_space')} IS NOT NULL AND m.cluster_id IS NOT DISTINCT FROM ${u('alone_space')}
            AND m.memory_id = ${u('alone_record')})`, byKey)}
        WHERE ${u('alone_space')} IS NOT NULL OR ${scopeOf(sql`m.unit_key`, sql`m.owner_kind`, sql`m.owner_id`, sql`d.speaker`)} = ${u('scope')}),`}
    ${replacementsOf(docs, grants, sql`${replacedAs(sql`s.document_id`, sql`s.version`, sql`s.document_owner_kind`, sql`s.document_owner_id`, sql`s.writer_key`, sql`s.document_space`)}
        FROM st AS s`, u('type_id'), sql`(SELECT c.common_order FROM contract AS c)`)},
    contract AS (
        SELECT t.unit_key AS key_fields, t.period, t.succession, t.common_order, t.reference
        FROM core.record_types AS t WHERE t.project_id = ${read.scope.projectId}::pg_catalog.text AND t.type_id = ${u('type_id')}
        ORDER BY t.version DESC LIMIT 1),
    shape AS (
        SELECT c.succession = 'each' AND ${u('alone_space')} IS NULL AS each,
            (c.period ? 'within' AND c.key_fields ? (c.period ->> 'within')) AS flow, c.common_order,
            (c.reference IS NOT NULL AND (${u('words')}) ? c.reference) AS referenced,
            ARRAY(SELECT pg_catalog.jsonb_array_elements_text(c.key_fields)) || ARRAY(SELECT v FROM pg_catalog.jsonb_each_text(c.period - 'roles') AS e(k, v)
                WHERE e.k IN ('from', 'to', 'at', 'within')) AS excluded,
            c.period ->> 'at' AS at_field,
            CASE WHEN c.period ? 'at' THEN 'at' WHEN c.period ? 'by' THEN 'by' WHEN c.period ? 'within' THEN 'within' WHEN c.period IS NULL THEN 'none'
                ELSE 'from' END AS form
        FROM contract AS c),
    statement AS (
        SELECT s.*, (pg_catalog.dense_rank() OVER (ORDER BY s.space, s.record))::pg_catalog.int4 AS nth,
            (pg_catalog.row_number() OVER (ORDER BY ${latestFirst}))::pg_catalog.int4 AS latest, x.each, x.flow, x.common_order, x.referenced,
            (s.extracted_fields OPERATOR(pg_catalog.-) x.excluded) AS vals,
            ${ownPeriod} AS own_period,
            ${covers} AS covers,
            CASE WHEN s.source = 'said' THEN 'said:' || s.owner_kind || ':' || s.owner_id || ':' || s.speaker ELSE s.document_id END AS from_source,
            s.document_id AS own_document,
            s.owner_kind || ':' || s.owner_id AS writer,
            ${granted(sql`ARRAY(SELECT g.grant_id FROM (${grants}) AS g WHERE g.writers OPERATOR(pg_catalog.&&) ARRAY[CASE WHEN s.owner_kind = 'app' THEN s.owner_id END, s.writer_key])`)} AS named,
            ${granted(sql`ARRAY(SELECT g.grant_id FROM (${grants}) AS g WHERE g.writers OPERATOR(pg_catalog.&&) ARRAY[CASE WHEN s.owner_kind = 'app' THEN s.owner_id END, s.writer_key]
                AND (g.type_id = ${u('type_id')} OR g.cluster_id = s.space))`)} AS covered,
            p.by_document, p.because, p.day AS replaced_day, p.writer AS replaced_writer, p.mandated AS replaced_mandated${speaks}
        FROM st AS s CROSS JOIN shape AS x LEFT JOIN replaced AS p ON p.of_document = s.document_id),
    item AS (
        SELECT t.*, f.field, f.value, f.wrong,
            (CASE WHEN t.each THEN NULL WHEN t.own_period IS NOT NULL THEN pg_catalog.lower(t.own_period)
                WHEN t.asserts IN ('changes', 'ends') AND t.attested THEN t.day END) AS start
        FROM statement AS t CROSS JOIN LATERAL (
            SELECT v.key AS field, v.value, CASE WHEN t.asserts = 'corrects' THEN t.mark_fields ->> v.key END AS wrong
            FROM pg_catalog.jsonb_each_text(CASE WHEN t.each OR t.asserts = 'ends' THEN '{}'::pg_catalog.jsonb ELSE t.vals END) AS v
            WHERE v.value IS NOT NULL
            UNION ALL
            SELECT w.key, NULL, w.value FROM pg_catalog.jsonb_each_text(CASE WHEN t.asserts = 'corrects' AND NOT t.each THEN t.mark_fields
                ELSE '{}'::pg_catalog.jsonb END) AS w WHERE NOT (t.vals ? w.key) OR t.vals ->> w.key IS NULL
            UNION ALL
            SELECT e.key, NULL, NULL FROM pg_catalog.jsonb_object_keys(CASE WHEN t.asserts = 'ends' AND NOT t.each THEN t.mark_fields
                ELSE '{}'::pg_catalog.jsonb END) AS e(key)
            UNION ALL
            SELECT CASE WHEN t.each OR t.asserts = 'ends' THEN NULL ELSE '' END, CASE WHEN NOT t.each AND t.asserts <> 'ends' THEN '' END, NULL
            WHERE t.each OR (t.asserts = 'ends' AND t.mark_fields = '{}'::pg_catalog.jsonb)
                OR (t.asserts IN ('states', 'changes', 'proposes') AND NOT EXISTS (SELECT 1 FROM pg_catalog.jsonb_each_text(t.vals) AS n WHERE n.value IS NOT NULL))
        ) AS f),
    given AS (
        SELECT pg_catalog.jsonb_object_agg(v.field || E'\\x01' || v.one, v.text) AS texts FROM (
            SELECT i.field, ${inOneWriting(sql.raw('i.value'))} AS one, ${asShown(read.scope.projectId, sql`(pg_catalog.array_agg(i.value ORDER BY i.latest))[1:1] || pg_catalog.array_agg(DISTINCT i.value)`, read.leaves)} AS text
            FROM item AS i WHERE ${names('i.value')} GROUP BY 1, 2) AS v),
    ranked AS (
        SELECT i.nth AS statement, (pg_catalog.row_number() OVER (PARTITION BY i.field COLLATE "C" ORDER BY i.latest))::pg_catalog.int4 AS stated,
            i.field, ${givenAs('i.value')} AS value, ${givenAs('i.wrong')} AS wrong, i.asserts AS kind, i.space, i.record, i.own_document AS document, i.from_source AS source, i.writer, i.named, i.covered,
            i.administered, i.day, i.attested, i.covers, i.own_period AS period, i.passage_ordinal::pg_catalog.text AS list, pg_catalog.lower(i.event_period) AS occurs,
            i.by_document AS replaced_by, i.because AS replaced_because, i.replaced_day, i.replaced_writer, i.replaced_mandated,
            i.each, i.passage_ordinal, i.start${moved !== undefined ? sql`, i.speaks, i.doubts` : sql``}
        FROM item AS i),
    front AS (${moved === undefined && told === undefined ? sql`
        SELECT ${unitFront((name) => itemsOf('r', byField, name), ask)} AS front
        FROM ranked AS r)` : sql`
        SELECT ${unitFront((name) => sql.raw(`i."${name}"`), { ...ask, each: sql`x.each`, ...shaped('x') })} AS front, i.*, x.each, x.flow, x.common_order, x.referenced, x.excluded
        FROM (SELECT ${sql.join(FRONT_ITEMS.map((name) => sql`${itemsOf('r', byField, name)} AS ${sql.identifier(name)}`), sql`, `)}${moved === undefined ? sql`` : sql`, ${spoken}`} FROM ranked AS r) AS i
            LEFT JOIN shape AS x ON true OFFSET 0)`}
    SELECT f.front, (SELECT pg_catalog.jsonb_object_agg(s.space || ' ' || s.record, pg_catalog.jsonb_build_object('projectId', ${read.scope.projectId}::pg_catalog.text,
            'clusterId', s.space, 'memoryId', s.record, 'ownerKind', s.owner_kind, 'ownerId', s.owner_id, 'deletedAt', s.deleted_at, 'deletionClaim', s.deletion_claim,
            'spacePublication', s.space_publication, 'documentId', s.document_id, 'version', s.version, 'versionAt', ${instantOf(sql`s.version_at`)},
            'speaker', s.speaker, 'source', s.source, 'host', s.host, 'day', s.day, 'attested', s.attested, 'statement', s.content,
            'eventPeriod', s.event_period::pg_catalog.text, 'eventPeriodLabel', s.event_period_label, 'coverage', s.coverage, 'saidIn', ${sql.raw(statementSaidIn('s'))}))
        FROM st AS s ${named}) AS shown${ofRow === undefined ? sql`` : sql`, ${toldOf} AS told`}${told !== 'history' ? sql`` : sql`, ${stood} AS stood, ${over} AS over, ${begun} AS begun`}${moved === undefined ? sql`` : sql`, ${stood} AS stood, ${over} AS over, ${against} AS against, a.again, a.items, a.numbers, a.nevers${moved.of === undefined ? sql`` : sql`,
        (SELECT pg_catalog.jsonb_object_agg(s.space || ' ' || s.record, s.extracted_fields) FROM st AS s WHERE ${moved.of}) AS fields`}`}
    FROM front AS f ${moved === undefined ? sql`` : again})`;
}

/**
 * The keys of the records a read's condition keeps that the reader may read, each with its unit's key at the generation -- a record of no
 * unit key its own, keyed by its address --, its words, the roots of its participants, its handles, a `self` key's scope and how many of the
 * records write it: what units are formed of.
 */
function unitCandidates(db: Executor, read: StoreRead & FormedAt, condition: SQL | undefined, chosen?: SQL, addressed = false) {
    return db.$with('candidates').as(candidatesQuery(db, read, condition, chosen, addressed));
}
/**
 * The candidates of units: the readable records `condition` keeps, of one raw key each (below); `chosen`, where given, whether one of a raw
 * key's records holds it, so that a unit formed of every record `condition` keeps is chosen by what `chosen` asks of some of them; where
 * `addressed`, the addresses of its records, by which the fronts of a walk that asks no key's field read them (frontOfUnit).
 */
function candidatesQuery(db: Executor, read: StoreRead & FormedAt, condition: SQL | undefined, chosen?: SQL, addressed = false) {
    const docs = readableDocuments(db, read);
    // The records of one raw key read as one, its roots and scope formed once however many write it: a `self` key's apart by its writer
    // and document, whose speaker its scope reads, and a record of no key by its address. Fenced, so that no plan forms a key per record.
    const discriminator = sql`(CASE WHEN ${memories.unitKey} IS NULL THEN ${memories.clusterId} || ' ' || ${memories.memoryId}
        WHEN ${keysSelf(sql`${memories.unitKey}`)} THEN ${memories.ownerKind} || ':' || ${memories.ownerId} || ':' || COALESCE(${memories.documentId}, ${memories.memoryId})
        ELSE '' END)`;
    const raw = db.select({
        clusterId: sql<string>`pg_catalog.min(${memories.clusterId})`.as('raw_space'), memoryId: sql<string>`pg_catalog.min(${memories.memoryId})`.as('raw_record'),
        typeId: memories.typeId, unitKey: jsonbAsStored(memories.unitKey).as('unit_key'), ownerKind: sql<string>`pg_catalog.min(${memories.ownerKind})`.as('raw_owner_kind'),
        ownerId: sql<string>`pg_catalog.min(${memories.ownerId})`.as('raw_owner_id'), documentId: sql<string | null>`pg_catalog.min(${memories.documentId})`.as('raw_document'),
        records: sql<number>`pg_catalog.count(*)`.as('raw_records'), chosen: sql<boolean>`pg_catalog.bool_or(${chosen ?? sql`true`})`.as('raw_chosen'),
        addresses: (!addressed ? sql<string | null>`NULL::pg_catalog.text`
            : sql<string | null>`pg_catalog.string_agg(${memories.clusterId} || ' ' || ${memories.memoryId}, ',')`).as('raw_addresses'),
    }).from(memories).where(and(...readRuleConditions(MEMORY_READ_COLUMNS, read.reader, read.scope, read.filters), isNotNull(memories.typeId), condition))
        .groupBy(memories.typeId, memories.unitKey, discriminator).limit(Number.MAX_SAFE_INTEGER).as('raw_keys');
    const key = sql`${raw.unitKey}`;
    const speaker = sql`(SELECT d.speaker FROM (${docs}) AS d WHERE d.document_id = ${raw.documentId})`;
    // Each raw key's words, roots and scope read once: fenced, so that the key, its digest and the units' grouping read them, not again.
    const formed = db.select({
        clusterId: raw.clusterId, memoryId: raw.memoryId, keyed: sql<boolean>`(${raw.unitKey} IS NOT NULL)`.as('keyed'),
        typeId: raw.typeId, records: raw.records, chosen: raw.chosen, addresses: raw.addresses,
        words: sql`(${raw.unitKey}) -> 2`.as('unit_words'), form: unitFormOf(key, read).as('unit_form'),
        handles: sql`COALESCE((${raw.unitKey}) -> 1, '[]'::pg_catalog.jsonb)`.as('unit_handles'),
        scope: scopeOf(key, sql`${raw.ownerKind}`, sql`${raw.ownerId}`, speaker).as('unit_scope'),
    }).from(raw).limit(Number.MAX_SAFE_INTEGER).as('formed');
    const [digest, roots] = [sql<string>`(${formed.form})[1]`, sql<string>`(${formed.form})[2]`];
    return db.select({
        clusterId: formed.clusterId, memoryId: formed.memoryId,
        key: sql<string>`(CASE WHEN ${formed.keyed} THEN ${unitKeyText(digest, roots, formed.scope)}
            ELSE 'record ' || ${formed.clusterId} || ' ' || ${formed.memoryId} END)`.as('unit_key_text'),
        aloneSpace: sql<string | null>`(CASE WHEN NOT ${formed.keyed} THEN ${formed.clusterId} END)`.as('alone_space'),
        aloneRecord: sql<string | null>`(CASE WHEN NOT ${formed.keyed} THEN ${formed.memoryId} END)`.as('alone_record'),
        typeId: formed.typeId, words: formed.words, wordsDigest: digest.as('words_digest'), roots: roots.as('unit_roots'), handles: formed.handles,
        scope: formed.scope, records: formed.records, chosen: formed.chosen, addresses: formed.addresses,
    }).from(formed);
}

/**
 * The units of a set of candidates, each once, a type's own: of its type's id and its key, whose digest orders a type's walk; its words, roots,
 * scope; a record alone's address; its records' handles, which with its participants' classes find its statements (frontOfUnit); how many it
 * holds; whether `chosen` chose it. Two types whose keys say the same words are two units: a reader across types places each record in its own.
 */
function unitsOf(db: Executor, candidates: ReturnType<typeof unitCandidates>) {
    return db.$with('units').as(unitsQuery(db, candidates));
}
function unitsQuery(db: Executor, candidates: ReturnType<typeof unitCandidates> | ReturnType<ReturnType<typeof candidatesQuery>['as']>) {
    return db.select({
        ukey: sql<string>`${candidates.key}`.as('ukey'), digest: sql<string>`pg_catalog.md5(${candidates.key})`.as('key_digest'),
        typeId: sql<string>`${candidates.typeId}`.as('type_id'),
        words: sql`(pg_catalog.array_agg(${candidates.words}))[1]`.as('words'),
        wordsMd5: sql<string>`pg_catalog.min(${candidates.wordsDigest})`.as('words_md5'),
        roots: sql<string>`pg_catalog.min(${candidates.roots})`.as('roots'), scope: sql<string>`pg_catalog.min(${candidates.scope})`.as('scope'),
        aloneSpace: sql<string | null>`pg_catalog.min(${candidates.aloneSpace})`.as('alone_space'),
        aloneRecord: sql<string | null>`pg_catalog.min(${candidates.aloneRecord})`.as('alone_record'),
        handles: sql`pg_catalog.jsonb_agg(${candidates.handles})`.as('unit_handles'),
        statements: sql<number>`pg_catalog.sum(${candidates.records})::pg_catalog.int8`.as('statements'),
        chosen: sql<boolean>`pg_catalog.bool_or(${candidates.chosen})`.as('chosen'),
        addresses: sql<string | null>`pg_catalog.string_agg(${candidates.addresses}, ',')`.as('unit_addresses'),
    }).from(candidates).groupBy(candidates.typeId, candidates.key);
}

/**
 * Where a record stands in its unit's front at the day, and what closed it: its standing, its time, the document, record, day and writer;
 * and what stands beside it (BesideEntry).
 */
export type Standing = readonly [standing: string, from: string | null, until: string | null, byDocument: string | null, byRecord: string | null,
    byDay: string | null, byWriter: string | null, beside: readonly BesideEntry[]];
/**
 * Where each record a condition names stands in its unit's front at the day, each unit formed whole by the rule of proof under the reader's
 * rule: one jsonb of the reader's own statement, {"<Space> <record>": Standing}, the records of no type none. A scalar, so that a reader that
 * lists records -- an identity's, a graph's steps, a search's rows' -- marks each in front or behind with no statement more.
 */
export function standingsOf(db: Executor, read: StoreRead & HoldsAt, condition: SQL) {
    const candidates = candidatesQuery(db, read, condition).as('listed');
    const units = unitsQuery(db, candidates).as('u');
    return sql<Record<string, Standing> | null>`(SELECT pg_catalog.jsonb_object_agg((e ->> 0) || ' ' || (e ->> 1), e - 0 - 0)
        FROM ${units} CROSS JOIN LATERAL ${frontOfUnit(db, read, true)} AS f CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(f.front -> 'standings') AS e)`;
}
/**
 * The units of the records a condition keeps, each read once, for a model told what no longer holds: rows of `n`, the unit's place, `form`, its
 * type's and its key's form's, its statements' standings and what their fields are read against (frontOfUnit); with `of`, a condition on those
 * statements, the fields of each it keeps (`fields`).
 */
function frontsOf(db: Executor, read: StoreRead & HoldsAt, condition: SQL, of?: SQL, round: SQL = sql`''`) {
    const units = unitsQuery(db, candidatesQuery(db, read, condition).as('listed')).as('u');
    return sql`SELECT pg_catalog.md5(u.type_id || ' ' || u.ukey) || ${round} AS n, pg_catalog.md5(u.type_id || ' ' || u.words_md5 || ' ' || u.roots) AS form,
            f.stood AS standings, f.over, f.against, f.again, f.items, f.numbers, f.nevers${of === undefined ? sql`` : sql`, f.fields`}
        FROM ${units} CROSS JOIN LATERAL ${frontOfUnit(db, read, true, false, of === undefined ? {} : { of })} AS f`;
}
/** The statements of the units read (`fronts`, frontsOf), each with where it stands: its Standing, then its unit's place, its form and its own place among them. */
const placed = (join: 'CROSS' | 'LEFT') => sql.raw(`fronts AS f ${join} JOIN LATERAL (SELECT e.e ->> 0 AS space, e.e ->> 1 AS record, (e.e - 0 - 0) || pg_catalog.jsonb_build_array(f.n, f.form, e.place) AS standing
            FROM pg_catalog.jsonb_array_elements(f.standings) WITH ORDINALITY AS e(e, place)) AS p${join === 'LEFT' ? ' ON true' : ''}`);

/**
 * What of the records `given` no longer holds in the units read, by the one rule: `told`, a row a field, and `facts`, what each statement a row
 * rests on is (MovedFrom), and each document `also` names, `[its id]`, read once. A record given has its `id`, its `standing` (placed) and its
 * `fields`; `kept` keeps of a record `g`'s fields `v` those to be told. A row's: the field; `value` as the record states it; `now`, what stands in front in its place, a list of MovedNow,
 * none where nothing does; `since`, the day from which one that stands alone holds; `not_compared`; `never`, whether no statement of the value
 * held; `ended`, where nothing stands in the field, the first day its own did not hold on, none where it held no whole day; and `first` and
 * `last`, the statements that say it ended or never held, each its Space and record, or the document of a memory that replaces another. No row
 * where nothing was closed: its value is one of those in front, as written or by another name of its identity at the read's generation; or the
 * statement is proposed, still to come in the field, a correction placed nowhere, or one of no value, as an end's or a correction's word of
 * another's.
 */
function toldIn(db: Executor, read: StoreRead & HoldsAt, kept?: SQL, also?: SQL): SQL {
    const tag = sql.raw(`'${IDENTITY_TAG_ANYWHERE}'`);
    const [mine, its] = [sql`v.value`, sql`(w.held ->> 'value')`];
    const words = (text: SQL) => sql`pg_catalog.regexp_replace(${text}, ${tag}, '[]', 'g')`;
    // Two values of the same words name the same identities where the roots of the one, then the other's, are one list twice.
    const roots = sql`(SELECT r.ids[1:pg_catalog.cardinality(r.ids) / 2] = r.ids[pg_catalog.cardinality(r.ids) / 2 + 1:]
        FROM (SELECT pg_catalog.string_to_array(${rootsIn(sql`(${mine} || ' ' || ${its})`, read)}, ' ') AS ids) AS r)`;
    // An item of the kernel's second answer (frontOfUnit, `again`), [field, item, standing, from, until, the document that closed it, the item,
    // its day]: whether it is closed, and the item that closed it; and the statement an item is of, [its Space, its record].
    const at = (item: string) => `(f.again -> (${item} - 1))`;
    const closed = (item: string) => `${at(item)} ->> 2 IN ('earlier', 'corrected')`;
    const closerOf = (item: string) => sql.raw(`CASE WHEN ${closed(item)} THEN (${at(item)} ->> 6)::pg_catalog.int4 END`);
    const statementOf = (item: string) => `pg_catalog.jsonb_path_query_array(f.standings -> (pg_catalog.array_position(f.numbers, f.items[${item}]) - 1), '$[0 to 1]')`;
    // What closed a value, and what closed that, to the last: the first is what a day told, or that it never held, comes of; the last, where it
    // does not stand in front, is what left the field as it is. The first of every value (`starts`) is followed to the next of them or to the end
    // (`walk`), and those that met another to that one's end (`ends`): no statement is stepped over twice, however many a history closed in turn.
    return sql`told AS MATERIALIZED (
        SELECT t.* FROM fronts AS f CROSS JOIN LATERAL (WITH RECURSIVE gone AS MATERIALIZED (
                SELECT g.id, v.field, v.value, n.now, n.at, n.never, (n.at ->> 6)::pg_catalog.int4 AS closer
                FROM given AS g CROSS JOIN LATERAL (SELECT pg_catalog.jsonb_object_agg(${sql.raw(at('i.k'))} ->> 0, ${sql.raw(at('i.k'))}) AS own
                        FROM pg_catalog.unnest(pg_catalog.array_positions(f.items, f.numbers[(g.standing ->> 10)::pg_catalog.int4])) AS i(k) WHERE ${sql.raw(at('i.k'))} ->> 0 IS NOT NULL) AS i
                    CROSS JOIN LATERAL (SELECT COALESCE(k.key, '') AS field, COALESCE(k.value, '') AS value FROM (SELECT 1) AS one LEFT JOIN pg_catalog.jsonb_each_text(
                        g.fields OPERATOR(pg_catalog.-) ARRAY(SELECT pg_catalog.jsonb_array_elements_text(f.against -> 'apart'))) AS k ON k.value IS NOT NULL) AS v
                    CROSS JOIN LATERAL (SELECT f.against -> 'now' -> v.field AS now, i.own -> v.field AS at, EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements_text(f.nevers -> v.field) AS x(value) WHERE ${writesSame('x.value', 'v.value')}) AS never OFFSET 0) AS n
                WHERE g.standing ->> 8 = f.n AND g.standing ->> 0 NOT IN ('proposed', 'proof') AND n.now IS DISTINCT FROM 'true' AND COALESCE(n.at ->> 2 IN ('earlier', 'corrected'), true)
                    AND (v.field <> '' OR i.own ? '')
                    AND NOT EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(n.now -> 'values') AS w(held)
                        WHERE ${mine} = ${its} OR CASE WHEN ${mine} ~ ${tag} AND ${words(mine)} = ${words(its)} THEN ${roots} ELSE false END)${kept === undefined ? sql`` : sql` AND ${kept}`}),
            starts AS MATERIALIZED (SELECT DISTINCT g.closer AS item FROM gone AS g WHERE g.closer IS NOT NULL),
            walk (start, item, next) AS (
                SELECT s.item, s.item, ${closerOf('s.item')} FROM starts AS s
                UNION
                SELECT w.start, w.next, ${closerOf('w.next')} FROM walk AS w WHERE w.next IS NOT NULL AND w.next NOT IN (SELECT s.item FROM starts AS s)),
            stops AS MATERIALIZED (SELECT * FROM walk AS w WHERE w.next IS NULL OR w.next IN (SELECT s.item FROM starts AS s)),
            ends (start, item) AS (
                SELECT s.start, s.item FROM stops AS s WHERE s.next IS NULL
                UNION
                SELECT s.start, l.item FROM ends AS l JOIN stops AS s ON s.next = l.start)
            SELECT g.id, g.field, g.value, g.now -> 'values' AS now, g.now ->> 'since' AS since, COALESCE((g.now ->> 'notCompared')::pg_catalog.bool, false) AS not_compared, g.never,
                CASE WHEN g.now IS NULL AND COALESCE(g.at ->> 4 > g.at ->> 3, true) THEN g.at ->> 4 END AS ended,
                CASE WHEN g.closer IS NOT NULL AND (g.now IS NULL OR g.never) AND NOT COALESCE(g.now -> 'values' @> pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('clusterId',
                    ${sql.raw(statementOf('g.closer'))} -> 0, 'record', ${sql.raw(statementOf('g.closer'))} -> 1)), false) THEN ${sql.raw(statementOf('g.closer'))} END AS first,
                CASE WHEN g.closer IS NULL THEN pg_catalog.jsonb_path_query_array(g.at, '$[5] ? (@ != null)') WHEN ${sql.raw(closed('l.item'))} AND ${sql.raw(at('l.item'))} ->> 5 IS NOT NULL
                    THEN pg_catalog.jsonb_build_array(${sql.raw(at('l.item'))} -> 5) WHEN ${sql.raw(at('l.item'))} ->> 2 NOT IN ('front', 'challenged') THEN ${sql.raw(statementOf('l.item'))} END AS last
            FROM gone AS g LEFT JOIN ends AS l ON l.start = g.closer) AS t
        WHERE f.against IS NOT NULL),
    facts AS MATERIALIZED (
        SELECT pg_catalog.jsonb_object_agg(r.of::pg_catalog.text, pg_catalog.jsonb_build_object('by', COALESCE(m.document_id, r.of ->> 0), 'sourceDoc', w.source_doc, 'version', w.version,
            'record', m.memory_id, 'ordinal', m.passage_ordinal, 'projectId', COALESCE(m.project_id, w.project_id), 'clusterId', COALESCE(m.cluster_id, w.cluster_id),
            'ownerKind', COALESCE(m.owner_kind, w.owner_kind), 'ownerId', COALESCE(m.owner_id, w.owner_id),
            'spacePublication', CASE WHEN m.memory_id IS NULL THEN w.space_publication ELSE m.space_publication END, 'speaker', w.speaker, 'host', w.host,
            'saidIn', CASE WHEN m.memory_id IS NOT NULL THEN ${recordSaidIn('m', 'w.speaker')}
                WHEN w.document_id IS NOT NULL THEN ${documentSaidIn(db, read.scope.projectId, 'w')} END)) AS facts
        FROM (SELECT DISTINCT e.of FROM told AS t CROSS JOIN LATERAL (VALUES (t.first), (t.last)) AS e(of) WHERE pg_catalog.jsonb_array_length(e.of) > 0${also === undefined ? sql`` : sql`
                UNION ${also}`}) AS r
            LEFT JOIN LATERAL (SELECT * FROM (${READ_ONCE.records}) AS k WHERE k.cluster_id = r.of ->> 0 AND k.memory_id = r.of ->> 1 OFFSET 0) AS m ON true
            LEFT JOIN LATERAL (SELECT * FROM (${READ_ONCE.docs}) AS k WHERE k.document_id = COALESCE(m.document_id, r.of ->> 0) OFFSET 0) AS w ON true)`;
}
/** A write's own tag, an amount's, an address's or a date of birth's, wherever it stands in a text. */
const TIER3_TAG_ANYWHERE = TIER3_TAG.pattern.replace(/^\^/, '').replace(/\$$/, '');
/** Whether `held` and `mine` are two writes' values, which nobody compared (search/rows.ts, toldForModel): each holds such a tag, `held` one of a write `mine` names not. */
const otherWrites = (held: SQL, mine: SQL) => sql`(${mine} ~ ${sql.raw(`'${TIER3_TAG_ANYWHERE}'`)} AND EXISTS (
        SELECT 1 FROM pg_catalog.regexp_matches(${held}, ${sql.raw(`'(${TIER3_TAG_ANYWHERE})'`)}, 'g') AS t(m) WHERE pg_catalog.strpos(${mine}, '_' || pg_catalog.split_part(t.m[1], '_', 2) || '_') = 0))`;
/** A row of `told`, `t`, as a list or a search's rows hold it (Moved), of a record of `displacing`, `fact` and `saidIn`. */
const movedLine = (displacing: string, fact: string, saidIn: string) => sql.raw(`pg_catalog.jsonb_build_object('displacing', ${displacing}, 'fact', ${fact}, 'saidIn', ${saidIn}, 'field', t.field, 'value', t.value,
                'now', COALESCE(t.now, '[]'::pg_catalog.jsonb), 'since', t.since, 'notCompared', t.not_compared, 'never', t.never, 'ended', t.ended,
                'rests', pg_catalog.jsonb_path_query_array(pg_catalog.jsonb_build_array((SELECT x.facts FROM facts AS x) -> t.first::pg_catalog.text,
                    (SELECT x.facts FROM facts AS x) -> NULLIF(t.last, t.first)::pg_catalog.text), '$[*] ? (@ != null)'))`);
/**
 * What a list of records says of each for a model, by "<Space> <record>": where each stands (Standing), and what of each no longer holds (Moved);
 * the version read of each document that one of them names, which the reply does not say; where each statement that closed one or stands beside
 * one is written, by its record as they are named, else by its document's id, a replacing memory's; and, of an occurrence's report that stands behind
 * or challenged, where what says so is, which its mark names nothing of (`over`).
 */
type Marks = { readonly standings: Record<string, Standing> | null; readonly moved: Record<string, Moved[]> | null; readonly versions: Record<string, number | null> | null;
    readonly saidIn: Record<string, SaidIn | null> | null; readonly over: Record<string, readonly SaidIn[]> | null };
/** Whether a statement stands behind, or challenged, by what its standing does not name: of an occurrence, whose reports go over together (frontOfUnit, `over`). */
const undone = (standing: string) => sql.raw(`(${standing} ->> 0 = 'challenged' OR (${standing} ->> 0 = 'earlier' AND ${standing} ->> 3 IS NULL))`);
/**
 * The marks of the records a condition names, one jsonb (Marks), `of` the same of a unit's statement `s`: their units formed once, and of every
 * statement a unit's front stands, the records asked alone, each with where it stands and its fields read against its own unit.
 */
function marksOf(db: Executor, read: StoreRead & HoldsAt, condition: SQL, of: SQL) {
    return sql<Marks>`(WITH ${readableOnce(db, read)}, fronts AS MATERIALIZED (${frontsOf(db, read, condition, of)}),
        given AS MATERIALIZED (SELECT pg_catalog.row_number() OVER () AS id, p.space || ' ' || p.record AS name, p.standing, f.fields -> (p.space || ' ' || p.record) AS fields,
                CASE WHEN ${undone('p.standing')} THEN f.over END AS over
            FROM ${placed('CROSS')} WHERE f.fields ? (p.space || ' ' || p.record)),
        ${toldIn(db, read, undefined, sql`SELECT d.of FROM given AS g CROSS JOIN LATERAL (
                SELECT COALESCE((SELECT pg_catalog.jsonb_build_array(k.cluster_id, k.memory_id) FROM (SELECT * FROM (${READ_ONCE.records}) AS r
                        WHERE r.document_id = g.standing ->> 3 AND r.memory_id = g.standing ->> 4 OFFSET 0) AS k LIMIT 1), pg_catalog.jsonb_build_array(g.standing -> 3)) AS of
                WHERE g.standing -> 3 <> 'null'
                UNION ALL SELECT CASE WHEN e.e -> 4 = 'null' THEN pg_catalog.jsonb_build_array(e.e -> 5) ELSE pg_catalog.jsonb_build_array(e.e -> 3, e.e -> 4) END
                FROM pg_catalog.jsonb_array_elements(g.standing -> 7) AS e(e)) AS d`)}
        SELECT pg_catalog.jsonb_build_object('versions', (SELECT pg_catalog.jsonb_object_agg(e.value ->> 'by', e.value -> 'version') FROM facts AS x CROSS JOIN LATERAL pg_catalog.jsonb_each(x.facts) AS e),
            'saidIn', (SELECT pg_catalog.jsonb_object_agg(COALESCE((e.value ->> 'record'), (e.value ->> 'by')), e.value -> 'saidIn') FROM facts AS x CROSS JOIN LATERAL pg_catalog.jsonb_each(x.facts) AS e),
            'over', (SELECT pg_catalog.jsonb_object_agg(g.name, g.over) FROM given AS g WHERE g.over IS NOT NULL),
            'standings', (SELECT pg_catalog.jsonb_object_agg(g.name, g.standing - 10 - 9 - 8) FROM given AS g),
            'moved', (SELECT pg_catalog.jsonb_object_agg(q.name, q.moved) FROM (SELECT g.name, pg_catalog.jsonb_agg(${movedLine('false', 'NULL', 'NULL')} ORDER BY t.field) AS moved
                FROM told AS t JOIN given AS g ON g.id = t.id GROUP BY g.name) AS q)))`;
}
/** A statement a line of what no longer holds rests on, as the kernel reads it: its record's facts, else its document's. */
const movedFacts = (from: MovedFrom) => documentReadFacts({ ...from, documentId: from.record ?? from.by });
/** What of a record no longer holds, each value that holds now in its place, and each other statement that says so, decided again by the kernel, with its mark. */
type Decided<T> = ReadonlyArray<T & { readonly mine: boolean }>;
export type DecidedMoved = Omit<Moved, 'now' | 'rests'> & { readonly now: Decided<MovedNow>; readonly rests: Decided<MovedFrom> };
export const decidedMoved = (moved: readonly Moved[], read: StoreRead): DecidedMoved[] => moved.map((m) =>
    ({ ...m, now: readableRows(m.now, movedFacts, read), rests: readableRows(m.rests, movedFacts, read) }));
/**
 * A record's mark: where it stands; and, for a model, what of it no longer holds, its values decided again by the kernel; `named`, the versions
 * of the documents of what closed it and of what stands beside it, at which a turn that gives either is read again; and where each is written.
 */
function markOf(standing: Standing | null, moved: readonly Moved[] | null, marks: Pick<Marks, 'versions' | 'saidIn'> | null, over: readonly SaidIn[] | null, read: StoreRead) {
    const documents = new Set([standing?.[3], ...(standing?.[7] ?? []).map((beside) => beside[5])]);
    const named = [...documents].flatMap((id) => { const version = typeof id === 'string' ? marks?.versions?.[id] ?? null : null; return version === null ? [] : [[id!, version] as const]; });
    const said = (record: string | null, document: string | null): SaidIn[] => { const at = marks?.saidIn?.[record ?? document ?? ''] ?? null; return at === null ? [] : [at]; };
    const saidIn = [...over ?? [], ...(standing === null ? [] : said(standing[4], standing[3])), ...(standing?.[7] ?? []).flatMap((beside) => [...said(beside[4], beside[5]), ...(beside[8] == null ? [] : [beside[8]])])];
    return { standing, moved: decidedMoved(moved ?? [], read), named, saidIn };
}
/** A record of a list with its mark, off the list's marks. */
const markedRow = <T extends { readonly clusterId: string; readonly memoryId: string }>(row: T, marks: Marks | null, read: StoreRead) => ({
    ...row, ...markOf(marks?.standings?.[`${row.clusterId} ${row.memoryId}`] ?? null, marks?.moved?.[`${row.clusterId} ${row.memoryId}`] ?? null, marks, marks?.over?.[`${row.clusterId} ${row.memoryId}`] ?? null, read) });

/** The day a read's rows' standings are read at, held to a day's form: whether it exists is the statement's to refuse. */
function standingsNames(day: string | undefined): unknown[] {
    if (day !== undefined && (typeof day !== 'string' || !DAY.test(day))) throw new InvalidCandidateQuery('standings are read at a day, YYYY-MM-DD');
    return day === undefined ? [] : [day];
}
/**
 * Where each record of `rows`, a page's or a traversal's kept, stands in its unit at `day`, at the read's generation, and, where a model reads
 * them (`moved`), what of each no longer holds, both in one jsonb (Marks); NULL where none is asked. The read's filters narrow the records a
 * model is shown, never what each is judged by, all that its reader may read; a client's list judges them by the statements the filters keep.
 */
function standingsBeside(db: Executor, read: StoreRead & ClassRead & { readonly moved?: true }, day: string | undefined,
    rows: { readonly clusterId: Column; readonly memoryId: Column } & SQLWrapper): SQL<Record<string, Standing> | Marks | null> {
    if (day === undefined) return sql<Record<string, Standing> | null>`NULL::pg_catalog.jsonb`;
    const at = { ...unfiltered(read), day, generation: read.generation ?? 0 };
    const kept = keptIn(rows, memories.clusterId, memories.memoryId);
    return read.moved === true ? marksOf(db, at, kept, keptIn(rows, sql`s.space`, sql`s.record`))
        : standingsOf(db, { ...at, ...(read.filters === undefined ? {} : { filters: read.filters }) }, kept);
}
/** What standingsBeside read, as the marks of its rows. */
const marksBeside = (standings: Record<string, Standing> | Marks | null, moved: true | undefined): Marks | null => (standings === null ? null
    : moved === true ? standings as Marks : { standings: standings as Record<string, Standing>, moved: null, versions: null, saidIn: null, over: null });

/**
 * A statement of what closed a row, as a search's statement reads it: its document and the client's id of it, the record that closed the
 * one before it where a record did, by its Space and id, the day it closed it, its read facts and its writer -- and `now`, the passage it
 * rests on (a replacing memory's first, where it states none of the rows' units), with that passage's writing and whether it is read in clear.
 */
export type DisplacementLink = {
    readonly by: string; readonly sourceDoc: string; readonly version: number; readonly day: string; readonly record: readonly [space: string, record: string] | null;
    readonly projectId: string; readonly clusterId: string; readonly ownerKind: string; readonly ownerId: string; readonly spacePublication: unknown;
    readonly speaker: string | null; readonly host: string | null; readonly now: string; readonly nowOrdinal: number; readonly nowNs: string | null;
    readonly nowEntries: string[] | null; readonly nowClear: boolean;
};
/**
 * What displaces a row: its chain's last link, the statement that holds now, and every link from what closed the row to it, each closing the
 * one before it, the first the row's own closer -- what a later read falls back on where it admits the last no longer.
 */
export type Displacement = DisplacementLink & { readonly links: readonly DisplacementLink[] };
/**
 * What stands beside a row's statement in its unit's front, from the aggregate its unit's front was formed of (BesideEntry): why, the field,
 * the value as stored, the record and its document with the client's id of it, its day, and its writer's read facts, a replacing memory's its
 * document's; the writes its value is rendered by, its record's and the page's it rests on; whether the reader reads it in clear, by those facts;
 * and where it is written, with its value where another statement gives that (BesideEntry), none of one read again by its address.
 */
export type Beside = {
    readonly why: BesideEntry[0]; readonly field: string | null; readonly value: string | null; readonly by: string; readonly sourceDoc: string | null; readonly record: string | null;
    readonly day: string | null; readonly version: number | null; readonly projectId: string; readonly clusterId: string; readonly ownerKind: string;
    readonly ownerId: string; readonly spacePublication: unknown; readonly speaker: string | null; readonly host: string | null; readonly writing: string | null;
    readonly pageWriting: string | null; readonly clear: boolean; readonly saidIn: SaidIn | null; readonly valueIn?: SaidIn | null;
};
/**
 * A statement a line of what no longer holds rests on (frontOfUnit): its document with the client's id of it and its version, none where the
 * reader reads no such document; its record and the passage that rests on, none of a memory that replaces another, whose document says it; its
 * read facts and its writer; and where it is written.
 */
export type MovedFrom = {
    readonly by: string; readonly sourceDoc: string | null; readonly version: number | null; readonly record: string | null; readonly ordinal: number | null;
    readonly projectId: string; readonly clusterId: string; readonly ownerKind: string; readonly ownerId: string; readonly spacePublication: unknown;
    readonly speaker: string | null; readonly host: string | null; readonly saidIn: SaidIn | null;
};
/** A value that holds now in the place of one a record gives: the value as stored, the statement told of it (frontOfUnit, `now`) and its day, `bound` where only a receipt bounds it. */
export type MovedNow = MovedFrom & { readonly value: string; readonly day: string | null; readonly bound: boolean; readonly record: string; readonly ordinal: number };
/**
 * A field of a record that no longer stands in its unit (toldIn): the field, '' the state itself, and the value the record gives, `never` where
 * it held on no day, found wrong or overtaken before its own; what holds now in its place, with the day `since` which it does, more than one,
 * of no such day, where no source proved one over another, `notCompared` where they are two writes' values; else the day that value ended, the
 * first it did not hold on, none where it held no whole day; and `rests`, the other statements that say so: that it ended, or never held. Of a
 * row's: whether the record is of the words that displace the row, what fact it states, its type and its key's words, none stated of a key it
 * leaves out, and where that record is written, whose value a line gives (`saidIn`), as a list's own row says it of itself.
 */
export type Moved = {
    readonly field: string; readonly value: string; readonly now: readonly MovedNow[]; readonly since: string | null; readonly notCompared: boolean;
    readonly never: boolean; readonly ended: string | null; readonly rests: readonly MovedFrom[]; readonly displacing: boolean;
    readonly fact: { readonly type: string; readonly key: Readonly<Record<string, unknown>> | null } | null; readonly saidIn?: SaidIn | null;
};
/** A passage that states what holds now in a row's place, no row found, as a completion's source reads it: its text, its write, its unit's entries. */
export type MovedIn = {
    readonly by: string; readonly ordinal: number; readonly text: string; readonly ns: string | null; readonly entries: readonly string[] | null;
    readonly projectId: string; readonly clusterId: string; readonly ownerKind: string; readonly ownerId: string; readonly spacePublication: unknown;
};
/**
 * What a search's statement reads beside a row: what displaces it, and what stands beside its statement in its unit, or beside the one that
 * displaces it; for a model alone, what of its records no longer holds, and the passages that state what does.
 */
export type Held = { readonly displaced: Displacement | null; readonly beside: readonly Beside[]; readonly moved?: readonly Moved[]; readonly movedIn?: readonly MovedIn[] };

/**
 * What one scalar reads beside each of `rows` (a passage's address, version, owner, speaker, Space and writer's key) at the day by the reader's rule,
 * by "<document> <ordinal>" (Held): what displaces it -- a passage of no record of a type by a readable replacement its writer, the mandate or
 * its Space's grant naming both wrote; else its records all behind (standingsOf); each link to what holds now --, what stands beside it. Of
 * `moved`, asked where a model reads the rows: what of a row's records, and of those of the words that displace it, no longer holds (toldIn),
 * but the value of a field that those words give as the one that holds, unless it never held or is another write's; and, `sourced`, the
 * passages of no row that state what does.
 */
export function displacementsOf(db: Executor, read: StoreRead & HoldsAt, rows: SQL, asked: { readonly moved?: boolean; readonly sourced?: boolean } = {}) {
    const rule = { ...unfiltered(read), day: read.day, generation: read.generation };
    const moved = asked.moved === true;
    const { records, docs } = moved ? READ_ONCE : { records: readableRecords(db, rule), docs: readableDocuments(db, rule) };
    const grants = grantsOf(db, rule);
    const texts = db.select({ documentId: passages.documentId, ordinal: passages.ordinal, page: passages.page, text: passages.text, tier3Ns: passages.tier3Ns })
        .from(passages).where(eq(passages.projectId, read.scope.projectId));
    const units = db.select({ documentId: vocabularyUnits.documentId, page: vocabularyUnits.page,
        entries: sql<string[]>`${vocabularyUnits.entries} || ${vocabularyUnits.uncounted}`.as('unit_entries') })
        .from(vocabularyUnits).where(eq(vocabularyUnits.projectId, read.scope.projectId));
    const ofRows = (rows: SQL) => pairIn(memories.documentId, memories.passageOrdinal, rows);
    const name = recordName(memories.clusterId, memories.memoryId);
    const clear = clearColumn({ projectId: sql`w.project_id`, clusterId: sql`w.cluster_id`, ownerKind: sql`w.owner_kind`, ownerId: sql`w.owner_id`,
        spacePublication: sql`w.space_publication`, id: sql`w.document_id` }, read.reader, read.scope.clusterIds);
    // What stands beside a row in clear: by its record's facts, else its document's, as the kernel reads it (passageSearch.ts, besideFacts).
    const besideClear = clearColumn({ projectId: sql`COALESCE(m.project_id, w.project_id)`, clusterId: sql`COALESCE(m.cluster_id, w.cluster_id)`,
        ownerKind: sql`COALESCE(m.owner_kind, w.owner_kind)`, ownerId: sql`COALESCE(m.owner_id, w.owner_id)`,
        spacePublication: sql`COALESCE(m.space_publication, w.space_publication)`, id: sql`COALESCE(b.e ->> 4, b.e ->> 5)` }, read.reader, read.scope.clusterIds);
    // What stands beside the records of what holds now, beside a displaced row: its closing record's, else a replacing memory's -- of the row's own
    // units alone, of the type and the key's form one of its records holds; all of them beside a row of none.
    const besideCurrent = moved ? sql`SELECT c.document_id, c.ordinal, x.e FROM displacing_records AS c CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(c.standing -> 7) AS x(e)
                WHERE c.by_record = c.memory_id OR (c.by_record IS NULL AND (NOT EXISTS (SELECT 1 FROM own AS o WHERE o.document_id = c.document_id AND o.ordinal = c.ordinal
                        AND o.standing IS NOT NULL)
                    OR EXISTS (SELECT 1 FROM own AS o WHERE o.document_id = c.document_id AND o.ordinal = c.ordinal AND o.standing ->> 9 = c.standing ->> 9)))`
        : sql`SELECT c.document_id, c.ordinal, x.e FROM current AS c
                CROSS JOIN LATERAL (SELECT * FROM (${records}) AS k WHERE k.document_id = c.by_document AND (c.by_record IS NULL OR k.memory_id = c.by_record)
                    OFFSET 0) AS h CROSS JOIN standing AS y
                CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(y.s -> (h.cluster_id || ' ' || h.memory_id) -> 7) AS x(e)
                -- A memory's records beside a row's own units alone, of the type and the key's form one of its records holds; all of them
                -- beside a row of none.
                WHERE c.by_record IS NOT NULL OR NOT EXISTS (SELECT 1 FROM own AS o WHERE o.document_id = c.document_id AND o.ordinal = c.ordinal
                        AND o.standing IS NOT NULL)
                    OR EXISTS (SELECT 1 FROM own AS o JOIN (${records}) AS r ON r.document_id = o.document_id AND r.memory_id = o.record
                        WHERE o.document_id = c.document_id AND o.ordinal = c.ordinal AND o.standing IS NOT NULL AND r.type_id = h.type_id
                            AND ${unitFormOf(sql`r.unit_key`, rule)} = ${unitFormOf(sql`h.unit_key`, rule)})`;
    // What a row's units say of it, read off where their statements stand (`standing`), one map: what displaces it.
    const chain = sql`-- A row's records, each where it stands: a record of a type is in a unit formed at the generation, GB013 where it is gone.
    own AS MATERIALIZED (
        SELECT r.document_id, r.ordinal, m.memory_id AS record, x.s -> (m.cluster_id || ' ' || m.memory_id) AS standing${moved ? sql`, m.extracted_fields, m.unit_key, m.memory_type, ${recordSaidIn('m', 'r.speaker')} AS said` : sql``}
        FROM r JOIN (${records}) AS m ON m.document_id = r.document_id AND m.passage_ordinal = r.ordinal CROSS JOIN standing AS x
        WHERE m.type_id IS NULL OR ${generationHeld(read) ?? sql`true`}),
    closed AS (
        SELECT o.document_id, o.ordinal, (pg_catalog.array_agg(o.standing ORDER BY o.standing ->> 5 DESC, o.record))[1] AS closer
        FROM own AS o GROUP BY o.document_id, o.ordinal
        HAVING pg_catalog.bool_and(COALESCE(o.standing ->> 0 IN ('earlier', 'corrected') AND o.standing ->> 3 IS NOT NULL, false))),
    -- A replacement displaces a row whose passage holds no record of a type; one that holds some stands where its units' fronts place
    -- it, a replacement among their proofs under its type's mandate, as the records tool reads it.
    memory AS (
        SELECT r.document_id, r.ordinal, p.by_document, p.day FROM r JOIN replaced AS p ON p.of_document = r.document_id
        WHERE (p.because = 'wrong' OR p.day <= ${read.day}::pg_catalog.date) AND p.mandated
            AND NOT EXISTS (SELECT 1 FROM own AS o WHERE o.document_id = r.document_id AND o.ordinal = r.ordinal AND o.standing IS NOT NULL)),
    displacing AS (
        SELECT r.document_id, r.ordinal, COALESCE(m.by_document, c.closer ->> 3) AS by_document, COALESCE(m.day, (c.closer ->> 5)::pg_catalog.date) AS day,
            CASE WHEN m.by_document IS NULL THEN c.closer ->> 4 END AS by_record
        FROM r LEFT JOIN memory AS m ON m.document_id = r.document_id AND m.ordinal = r.ordinal
            LEFT JOIN closed AS c ON c.document_id = r.document_id AND c.ordinal = r.ordinal
        WHERE m.by_document IS NOT NULL OR c.closer IS NOT NULL),
    -- What holds now: from what displaced the row, each statement closed since to the one that closed it, to the last, which holds; a
    -- replacing memory steps on where its records of the rows' units all stand behind, by the last of them closed.
    holding (document_id, ordinal, by_document, by_record, day, step, seen) AS (
        SELECT d.document_id, d.ordinal, d.by_document, d.by_record, d.day, 0, ARRAY[COALESCE(d.by_record, d.by_document)] FROM displacing AS d
        UNION ALL
        SELECT h.document_id, h.ordinal, k.st ->> 3, k.st ->> 4, COALESCE((k.st ->> 5)::pg_catalog.date, h.day), h.step + 1,
            h.seen || COALESCE(k.st ->> 4, k.st ->> 3)
        FROM holding AS h CROSS JOIN standing AS x CROSS JOIN LATERAL (
            SELECT (pg_catalog.array_agg(e.st ORDER BY e.st ->> 5 DESC, e.record))[1] AS st
            FROM (SELECT m.memory_id AS record, x.s -> (m.cluster_id || ' ' || m.memory_id) AS st FROM (${records}) AS m
                WHERE m.document_id = h.by_document AND (h.by_record IS NULL OR m.memory_id = h.by_record)) AS e
            WHERE e.st IS NOT NULL
            HAVING pg_catalog.bool_and(e.st ->> 0 IN ('earlier', 'corrected') AND e.st ->> 3 IS NOT NULL)) AS k
        WHERE NOT COALESCE(k.st ->> 4, k.st ->> 3) = ANY(h.seen)),
    -- Each statement of the chain, read as what displaces a row is: its document, its closing record, its day, its writer and its passage.
    link AS (
        SELECT h.document_id, h.ordinal, h.step, pg_catalog.jsonb_build_object('by', w.document_id, 'sourceDoc', w.source_doc, 'version', w.version, 'day', h.day,
            'record', CASE WHEN k.memory_id IS NOT NULL THEN pg_catalog.jsonb_build_array(k.cluster_id, k.memory_id) END,
            'projectId', w.project_id, 'clusterId', w.cluster_id, 'ownerKind', w.owner_kind, 'ownerId', w.owner_id, 'spacePublication', w.space_publication,
            'speaker', w.speaker, 'host', w.host, 'now', t.text, 'nowOrdinal', t.ordinal, 'nowNs', t.tier3_ns,
            'nowEntries', (SELECT u.unit_entries FROM (${units}) AS u WHERE u.document_id = w.document_id AND u.page = t.page), 'nowClear', ${clear}) AS link
        FROM holding AS h JOIN (${docs}) AS w ON w.document_id = h.by_document
            LEFT JOIN LATERAL (SELECT m.cluster_id, m.memory_id, m.passage_ordinal FROM (${records}) AS m
                WHERE m.document_id = w.document_id AND m.memory_id = h.by_record ORDER BY m.cluster_id LIMIT 1) AS k ON true
            JOIN (${texts}) AS t ON t.document_id = w.document_id AND t.ordinal = COALESCE(k.passage_ordinal,
                (SELECT pg_catalog.min(f.ordinal) FROM (${texts}) AS f WHERE f.document_id = w.document_id))),
    -- What holds now, the chain's last link read: its document, and its closing record where it is one.
    current AS (
        SELECT DISTINCT ON (l.document_id, l.ordinal) l.document_id, l.ordinal, l.link ->> 'by' AS by_document, l.link -> 'record' ->> 1 AS by_record${moved
        ? sql`, (l.link ->> 'nowOrdinal')::pg_catalog.int4 AS words, l.link ->> 'speaker' AS speaker` : sql``}
        FROM link AS l ORDER BY l.document_id, l.ordinal, l.step DESC)`;
    // For a model the units are read in two rounds of one recursion, so that the statement plans their reading once: those of the rows' records;
    // then those of the facts the words that displace a row state, which no row may, and which may have moved since. The second round finds
    // those words by the first's standings, and hands on with their units what it read of the rows (`found`): their records (`own`), the
    // statements that displace them (`link`), and the records of what holds now, a closing record's passage's, a replacing memory's (`words`).
    const readTwice = sql`fronts (round, found, n, form, standings, over, against, again, items, numbers, nevers) AS (
        SELECT 0, NULL::pg_catalog.jsonb, NULL::pg_catalog.text, NULL::pg_catalog.text, NULL::pg_catalog.jsonb, NULL::pg_catalog.jsonb, NULL::pg_catalog.jsonb, NULL::pg_catalog.jsonb, NULL::pg_catalog.int4[],
            NULL::pg_catalog.int4[], NULL::pg_catalog.jsonb
        UNION ALL
        SELECT q.round + 1, h.found, f.*
        FROM (SELECT pg_catalog.max(p.round) AS round, pg_catalog.jsonb_object_agg(p.space || ' ' || p.record, p.standing) FILTER (WHERE p.record IS NOT NULL) AS s
                FROM (SELECT f.round, p.* FROM ${placed('LEFT')}) AS p) AS q
            LEFT JOIN LATERAL (WITH RECURSIVE standing AS MATERIALIZED (SELECT q.s),
                ${chain}
                SELECT pg_catalog.jsonb_build_object('own', (SELECT COALESCE(pg_catalog.jsonb_agg(o), '[]'::pg_catalog.jsonb) FROM own AS o),
                    'link', (SELECT COALESCE(pg_catalog.jsonb_agg(l), '[]'::pg_catalog.jsonb) FROM link AS l), 'words', (SELECT COALESCE(pg_catalog.jsonb_agg(w), '[]'::pg_catalog.jsonb) FROM (SELECT c.*, h.cluster_id AS space, h.memory_id, h.passage_ordinal, h.type_id, h.memory_type, h.unit_key, h.extracted_fields, ${recordSaidIn('h', 'c.speaker')} AS said,
                            y.s -> (h.cluster_id || ' ' || h.memory_id) AS standing
                        FROM current AS c CROSS JOIN LATERAL (SELECT * FROM (${records}) AS k WHERE k.document_id = c.by_document AND (c.by_record IS NULL OR k.passage_ordinal = c.words) OFFSET 0) AS h
                            CROSS JOIN standing AS y) AS w)) AS found WHERE q.round = 1) AS h ON true
            LEFT JOIN LATERAL (${frontsOf(db, rule, sql`${ofRows(sql`(SELECT r.document_id, r.ordinal FROM r WHERE q.round = 0
                    UNION ALL SELECT w.by_document, w.words FROM pg_catalog.jsonb_to_recordset(h.found -> 'words') AS w(by_document pg_catalog.text, words pg_catalog.int4))`)}
                AND NOT COALESCE(q.s ? ${name}, false)`, undefined, sql`q.round`)}) AS f ON true
        WHERE q.round < 2),
    found AS (SELECT f.found AS of FROM fronts AS f WHERE f.found IS NOT NULL LIMIT 1),
    own AS (SELECT o.* FROM found AS f CROSS JOIN LATERAL pg_catalog.jsonb_to_recordset(f.of -> 'own') AS o(document_id pg_catalog.text, ordinal pg_catalog.int4, record pg_catalog.text,
        standing pg_catalog.jsonb, extracted_fields pg_catalog.jsonb, unit_key pg_catalog.jsonb, memory_type pg_catalog.text, said pg_catalog.jsonb)),
    link AS (SELECT l.* FROM found AS f CROSS JOIN LATERAL pg_catalog.jsonb_to_recordset(f.of -> 'link') AS l(document_id pg_catalog.text, ordinal pg_catalog.int4, step pg_catalog.int4, link pg_catalog.jsonb)),
    displacing_records AS (SELECT w.* FROM found AS f CROSS JOIN LATERAL pg_catalog.jsonb_to_recordset(f.of -> 'words') AS w(document_id pg_catalog.text, ordinal pg_catalog.int4, by_document pg_catalog.text,
        by_record pg_catalog.text, words pg_catalog.int4, space pg_catalog.text, memory_id pg_catalog.text, passage_ordinal pg_catalog.int4, type_id pg_catalog.text, memory_type pg_catalog.text,
        unit_key pg_catalog.jsonb, extracted_fields pg_catalog.jsonb, said pg_catalog.jsonb, standing pg_catalog.jsonb))`;
    // The records whose values a row gives, each with what fact it states, its type and its key's words, since a passage's text may state others,
    // some of no record: the row's own, and of a row displaced those of the passage whose words displace it. A value those words give as the
    // one that holds is theirs to say, but not that the row's own never did, nor that nobody compared the two, being two writes' values.
    const factOf = (r: 'o' | 'h') => sql.raw(`pg_catalog.jsonb_build_object('type', ${r}.memory_type, 'key', ${r}.unit_key -> 2)`);
    const movedRows = !moved ? sql`` : sql`,
    given AS MATERIALIZED (
        SELECT pg_catalog.row_number() OVER () AS id, g.* FROM (
            SELECT o.document_id, o.ordinal, false AS displacing, o.record, o.extracted_fields AS fields, o.standing, ${factOf('o')} AS fact, o.said
            FROM own AS o WHERE o.standing IS NOT NULL
            UNION ALL
            SELECT h.document_id, h.ordinal, true, h.memory_id, h.extracted_fields, COALESCE(h.standing, y.standing), ${factOf('h')}, h.said
            FROM displacing_records AS h LEFT JOIN (SELECT p.* FROM ${placed('CROSS')} WHERE f.round = 2) AS y ON y.space = h.space AND y.record = h.memory_id
            WHERE h.passage_ordinal = h.words AND COALESCE(h.standing, y.standing) IS NOT NULL) AS g),
    ${toldIn(db, rule, sql`(g.displacing OR n.never OR ${otherWrites(sql`(n.now -> 'values' -> 0 ->> 'value')`, sql`v.value`)} OR COALESCE(pg_catalog.jsonb_array_length(n.now -> 'values'), 0) <> 1 OR NOT EXISTS (SELECT 1 FROM given AS w WHERE w.displacing
                        AND w.document_id = g.document_id AND w.ordinal = g.ordinal AND w.standing ->> 8 = g.standing ->> 8 AND ${writesSame('(w.fields ->> v.field)', "(n.now -> 'values' -> 0 ->> 'value')")}))`)},
    moved AS (
        SELECT g.document_id, g.ordinal, pg_catalog.jsonb_agg(${movedLine('g.displacing', 'g.fact', 'g.said')} ORDER BY g.displacing, g.fact::pg_catalog.text, g.record, t.field) AS entries
        FROM told AS t JOIN given AS g ON g.id = t.id GROUP BY g.document_id, g.ordinal)${asked.sourced !== true ? sql`` : sql`,
    -- The passages that state what holds now and are no row found, each once a row, by its document's own read facts.
    moved_in AS (
        SELECT q.document_id, q.ordinal, pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('by', w.document_id, 'ordinal', t.ordinal, 'text', t.text, 'ns', t.tier3_ns,
                'entries', (SELECT u.unit_entries FROM (${units}) AS u WHERE u.document_id = w.document_id AND u.page = t.page), 'projectId', w.project_id, 'clusterId', w.cluster_id,
                'ownerKind', w.owner_kind, 'ownerId', w.owner_id, 'spacePublication', w.space_publication) ORDER BY w.document_id, t.ordinal) AS passages
        FROM (SELECT DISTINCT g.document_id, g.ordinal, n.now ->> 'by' AS by_document, (n.now ->> 'ordinal')::pg_catalog.int4 AS words
                FROM told AS t JOIN given AS g ON g.id = t.id CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(t.now) AS n(now)
                WHERE NOT EXISTS (SELECT 1 FROM r WHERE r.document_id = n.now ->> 'by' AND r.ordinal = (n.now ->> 'ordinal')::pg_catalog.int4)) AS q
            CROSS JOIN LATERAL (SELECT * FROM (${docs}) AS y WHERE y.document_id = q.by_document OFFSET 0) AS w
            CROSS JOIN LATERAL (SELECT * FROM (${texts}) AS y WHERE y.document_id = q.by_document AND y.ordinal = q.words OFFSET 0) AS t
        GROUP BY q.document_id, q.ordinal)`}`;
    return sql<Record<string, Held> | null>`(WITH RECURSIVE r AS ${rows},${moved ? sql` ${readableOnce(db, rule)},` : sql``}
    ${replacementsOf(docs, grants, sql`${replacedAs(sql`r.document_id`, sql`r.version`, sql`r.owner_kind`, sql`r.owner_id`, sql`r.writer_key`, sql`r.cluster_id`)} FROM r`, sql`NULL::pg_catalog.text`,
        sql`false`)},
    ${moved ? readTwice : sql`standing AS MATERIALIZED (SELECT ${standingsOf(db, rule, ofRows(sql`(SELECT r.document_id, r.ordinal FROM r)`))} AS s),
    ${chain}`},
    -- What displaces a row: its chain's last link, with every link of the chain, the first what closed the row.
    displacement AS (
        SELECT l.document_id, l.ordinal, (pg_catalog.array_agg(l.link ORDER BY l.step DESC))[1]
            || pg_catalog.jsonb_build_object('links', pg_catalog.jsonb_agg(l.link ORDER BY l.step)) AS displaced
        FROM link AS l GROUP BY l.document_id, l.ordinal),
    -- What stands beside a row's records in their units, each entry once, with its writer's read facts: its record's, else its document's;
    -- beside a displaced row, what stands beside the statement that holds now, a memory's records' where that statement is a memory.
    beside AS (
        SELECT b.document_id, b.ordinal, pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('why', b.e ->> 0, 'field', b.e ->> 1, 'value', b.e ->> 2,
                'by', b.e ->> 5, 'sourceDoc', w.source_doc, 'record', b.e ->> 4, 'day', b.e ->> 6, 'version', w.version, 'projectId', COALESCE(m.project_id, w.project_id),
                'clusterId', COALESCE(m.cluster_id, w.cluster_id), 'ownerKind', COALESCE(m.owner_kind, w.owner_kind), 'ownerId', COALESCE(m.owner_id, w.owner_id),
                'spacePublication', COALESCE(m.space_publication, w.space_publication), 'speaker', w.speaker, 'host', w.host, 'writing', m.tier3_ns,
                'pageWriting', (SELECT t.tier3_ns FROM (${texts}) AS t WHERE t.document_id = m.document_id AND t.ordinal = m.passage_ordinal), 'clear', ${besideClear},
                'saidIn', CASE WHEN m.memory_id IS NOT NULL THEN ${recordSaidIn('m', 'w.speaker')} ELSE ${documentSaidIn(db, read.scope.projectId, 'w', DOCUMENT_SAID, moved)} END${moved ? sql`, 'valueIn', b.e -> 8` : sql``})
            ORDER BY b.e ->> 6 DESC NULLS LAST, b.e ->> 5, b.e ->> 4, b.e ->> 0) AS entries
        FROM (SELECT o.document_id, o.ordinal, x.e FROM own AS o CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(o.standing -> 7) AS x(e)
                WHERE o.standing IS NOT NULL
            UNION ${besideCurrent}) AS b
            -- Each entry's record and document by their keys, fenced: one lookup an entry, never the project's records read whole.
            LEFT JOIN LATERAL (SELECT * FROM (${records}) AS x WHERE x.cluster_id = b.e ->> 3 AND x.memory_id = b.e ->> 4 OFFSET 0) AS m ON true
            LEFT JOIN LATERAL (SELECT * FROM (${docs}) AS y WHERE y.document_id = b.e ->> 5 OFFSET 0) AS w ON true
        WHERE m.memory_id IS NOT NULL OR w.document_id IS NOT NULL
        GROUP BY b.document_id, b.ordinal)${movedRows}
    ${moved ? sql`SELECT pg_catalog.jsonb_object_agg(r.document_id || ' ' || r.ordinal, pg_catalog.jsonb_build_object('displaced', d.displaced, 'beside', COALESCE(s.entries, '[]'::pg_catalog.jsonb),
        'moved', COALESCE(q.entries, '[]'::pg_catalog.jsonb)${asked.sourced !== true ? sql`` : sql`, 'movedIn', COALESCE(i.passages, '[]'::pg_catalog.jsonb)`}))
    FROM r LEFT JOIN displacement AS d ON d.document_id = r.document_id AND d.ordinal = r.ordinal LEFT JOIN beside AS s ON s.document_id = r.document_id AND s.ordinal = r.ordinal
        LEFT JOIN moved AS q ON q.document_id = r.document_id AND q.ordinal = r.ordinal${asked.sourced !== true ? sql`` : sql` LEFT JOIN moved_in AS i ON i.document_id = r.document_id AND i.ordinal = r.ordinal`})`
        : sql`SELECT pg_catalog.jsonb_object_agg(COALESCE(d.document_id, s.document_id) || ' ' || COALESCE(d.ordinal, s.ordinal),
        pg_catalog.jsonb_build_object('displaced', d.displaced, 'beside', COALESCE(s.entries, '[]'::pg_catalog.jsonb)))
    FROM displacement AS d FULL JOIN beside AS s ON s.document_id = d.document_id AND s.ordinal = d.ordinal)`}`;
}

/**
 * The record that closed a link of what displaced a turn's shown row, read again by the Space and id its row keeps: its read facts, none
 * where it went. Under no rule: the kernel decides it (passageSearch.ts, allowedFound).
 */
export function recordShownAgain(db: Executor, projectId: SQLWrapper, space: SQL, record: SQL) {
    return db.select({ facts: sql`pg_catalog.jsonb_build_object('projectId', ${memories.projectId}, 'clusterId', ${memories.clusterId}, 'memoryId', ${memories.memoryId},
        'ownerKind', ${memories.ownerKind}, 'ownerId', ${memories.ownerId}, 'deletedAt', ${memories.deletedAt}, 'deletionClaim', ${memories.deletionClaim},
        'spacePublication', ${memories.spacePublication})`.as('record_facts') })
        .from(memories).where(and(sql`${memories.projectId} = ${projectId}`, sql`${memories.clusterId} = ${space}`, sql`${memories.memoryId} = ${record}`)).limit(1);
}

/**
 * What stood beside a turn's shown row, read again by the entries its row keeps (conversationTurns.ts, ShownRow) as a search's row carries it
 * (Beside): each record's value of its field, none of an end's, and its facts, each document's at the version shown, an entry whose record or
 * document went none, its writes and clear none (turnRoute.ts reads them after). Under no rule: the kernel decides each (allowedFound).
 */
export function besideShownAgain(db: Executor, projectId: SQLWrapper, entries: SQL) {
    const record = db.select({ memoryId: memories.memoryId, clusterId: memories.clusterId, ownerKind: memories.ownerKind, ownerId: memories.ownerId,
        spacePublication: jsonbAsStored(memories.spacePublication).as('record_publication'),
        value: sql<string | null>`(CASE WHEN ${memories.asserts} <> 'ends' THEN ${memories.extractedFields} ->> (b.value ->> 1) END)`.as('record_value') })
        .from(memories).where(and(sql`${memories.projectId} = ${projectId}`, sql`${memories.clusterId} = b.value ->> 3`, sql`${memories.memoryId} = b.value ->> 4`)).limit(1).as('r');
    const document = db.select({ documentId: documents.documentId, sourceDoc: documents.sourceDoc, version: documents.version, clusterId: documents.clusterId,
        ownerKind: documents.ownerKind, ownerId: documents.ownerId, spacePublication: jsonbAsStored(documents.spacePublication).as('document_publication'),
        speaker: documents.speaker, host: documents.host })
        .from(documents).where(and(sql`${documents.projectId} = ${projectId}`, sql`${documents.documentId} = b.value ->> 2`,
            sql`${documents.version} IS NOT DISTINCT FROM (b.value ->> 5)::pg_catalog.int4`)).limit(1).as('d');
    return sql<Beside[]>`(SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('why', b.value ->> 0, 'field', b.value ->> 1, 'value', r.record_value,
            'by', d.document_id, 'sourceDoc', d.source_doc, 'record', r.memory_id, 'day', b.value ->> 6, 'version', d.version, 'projectId', ${projectId}::pg_catalog.text,
            'clusterId', COALESCE(r.cluster_id, d.cluster_id), 'ownerKind', COALESCE(r.owner_kind, d.owner_kind), 'ownerId', COALESCE(r.owner_id, d.owner_id),
            'spacePublication', COALESCE(r.record_publication, d.document_publication), 'speaker', d.speaker, 'host', d.host, 'writing', NULL, 'pageWriting', NULL,
            'clear', false, 'saidIn', NULL)
            ORDER BY b.n), '[]'::pg_catalog.jsonb)
        FROM pg_catalog.jsonb_array_elements(${entries}) WITH ORDINALITY AS b (value, n)
            LEFT JOIN LATERAL ${record} ON true JOIN LATERAL ${document} ON true
        WHERE (b.value ->> 4 IS NULL) = (r.memory_id IS NULL))`;
}

/**
 * A filter of what holds, applied to a unit's front: a field's value, a part of it, a window the front held in. Over a window the tests
 * read the values held in it (the kernel's `window`) and pass on one day of it together -- the days each test's values held, intersected
 * --, as each day's front would be tested; an occurrence, whose front states no field, by the statements that chose it.
 */
const frontMatches = (front: SQL, read: RecordFilter & Pick<HoldsAt, 'heldIn'>): SQL | undefined => {
    type Test = { readonly field: string; readonly passes: (value: SQL) => SQL };
    // Each name in one writing, however many a text holds: a front gives a value by the tag that its reader is shown, which the statement that chose the unit need not write.
    const tests: Test[] = [...(read.fieldEquals ?? []).map((f) => ({ field: f.field, passes: (value: SQL) => sameText(inOneWriting(value), oneWriting(f.value)) })),
        ...(read.fieldHolds ?? []).map((f) => ({ field: f.field, passes: (value: SQL) => (asksATag(f.text) ? stores(inOneWriting(value), oneWriting(f.text)) : holdsText(value, f.text)) }))];
    const occurrence = sql`((${front}) -> 'occurrence') IS NOT NULL`;
    const atDay = ({ field, passes }: Test) => sql`(${occurrence} OR EXISTS (SELECT 1
        FROM pg_catalog.jsonb_array_elements((${front}) -> 'front') AS e, pg_catalog.jsonb_array_elements(e -> 'values') AS v
        WHERE e ->> 'field' = ${field}::pg_catalog.text AND ${passes(sql`(v ->> 'value')`)}))`;
    if (read.heldIn === undefined) return and(...tests.map(atDay));
    const days = ({ field, passes }: Test) => sql`(SELECT pg_catalog.range_agg(pg_catalog.daterange((w ->> 2)::pg_catalog.date, (w ->> 3)::pg_catalog.date, '[]'))
        FROM pg_catalog.jsonb_array_elements((${front}) -> 'window') AS w WHERE w ->> 0 = ${field}::pg_catalog.text AND ${passes(sql`(w ->> 1)`)})`;
    const together = tests.length === 0 ? undefined : sql`(${occurrence} OR pg_catalog.isempty(${sql.join(tests.map(days), sql` OPERATOR(pg_catalog.*) `)}) IS FALSE)`;
    return and(sql`(((${front}) ->> 'held')::pg_catalog.bool)`, together);
};

/**
 * A read of a type's units: the filters of what a unit is about and of what holds, its type's id, where its page starts, how many it holds,
 * and what a filter of what holds may spend on the fronts it examines (WALK_US_MOST, the records tool's); and whether typed writes alone fill its
 * type, as its versions say (readTypes): not, where none is said.
 */
export type UnitAsk = RecordFilter & { readonly typeId: string; readonly keyFields: readonly string[]; readonly after?: string; readonly at?: string;
    readonly rows: number; readonly walkMost: number; readonly typedWritesOnly?: boolean };
/** The records of a front value a unit's row names, its newest first; the rest counted (search/tools.ts). */
export const SAID_BY_SHOWN = 3;
/**
 * What a unit's row says that no record it names says, told where a model reads it: the documents that say an end its front tells, or the day of one to
 * come, each with its version; and where every such thing is written, those ends, the unit's words, a value's days, what closed or challenges a record
 * its lists name, and what held in a window asked.
 */
export type ToldOfUnit = { readonly ending: ReadonlyArray<readonly [documentId: string, version: number]> | null; readonly saidIn: readonly SaidIn[] | null };
/** A unit as a page holds it: its key, its words and roots, what the kernel answers, the records it names, each with its facts and its mark; and, asked, ToldOfUnit. */
export type UnitStored = { readonly key: string; readonly digest: string; readonly words: Record<string, unknown>; readonly roots: string; readonly front: Front;
    readonly shown: Record<string, ShownRecord & { readonly mine: boolean }> | null; readonly told: ToldOfUnit | null };
/** A unit's statement as its read shows it: a typed record, on its document, whose version says its receipt, its speaker and its source; and where it is written. */
export type ShownRecord = Parameters<typeof memoryReadFacts>[0] & { readonly documentId: string; readonly version: number;
    readonly versionAt: string; readonly speaker: string; readonly source: string; readonly host: string | null; readonly day: string;
    readonly attested: boolean; readonly statement: string | null; readonly eventPeriod: string | null; readonly eventPeriodLabel: string | null;
    readonly coverage: unknown; readonly saidIn: SaidIn };

/**
 * Whether a filter names what its units are about beyond their type -- a participant, a mention, a role, a document, a period, a key's field
 * --, which bounds what a count of them reads; else a count would read its type whole, and none is made.
 */
const bounded = (read: RecordFilter & { readonly keyFields: readonly string[] }) => read.participant !== undefined || read.mentions !== undefined
    || read.role !== undefined || read.documentIds !== undefined || read.eventIn !== undefined || read.documentIn !== undefined || read.roleIn !== undefined
    || [...(read.fieldEquals ?? []), ...(read.fieldHolds ?? [])].some((f) => read.keyFields.includes(f.field));

/**
 * What a filter of what holds spends on one page's fronts at the most, in microseconds: a unit's front costs FRONT_UNIT_US and FRONT_STATEMENT_US
 * a statement, as measured on the Mac mini at 2.5 million records (200,000 units of 501,999 statements, fronts 66 s; one of 2,000 statements
 * 163 ms more than one of 4). The budget: the pool's 20 s (STATEMENT_POLICY) less the formation of those units, 10 s, and 5 s of margin.
 */
export const FRONT_UNIT_US = 125;
export const FRONT_STATEMENT_US = 82;
/** And FRONT_READ_US a record its identities' tags find, measured so: the fronts of one organization's 400 to 1,600 units 0.91 to 10.48 s, 3.9 a record. */
export const FRONT_READ_US = 4;
export const WALK_US_MOST = 5_000_000;

/**
 * The documents not read whole that a statement counts, at the most -- past them they are said to be that many at the least --, and those of them it names. Each
 * that it meets is held to the rule, some 6 us: 5 ms for a thousand, and 1.2 s for the 200,000 of a Space where every one is so.
 */
export const NOT_WHOLE_COUNTED = 1_000;
export const NOT_WHOLE_NAMED = 5;
/**
 * The documents within a read's reach whose records are short of their text (stageThree.ts, RecordsResidue) -- read only in part, or not at all since a type
 * proposed for them was refused --: how many, the sections they have, those nothing was read of, those read in part, and the first NOT_WHOLE_NAMED of them, those
 * with the most of their sections left first; or, past NOT_WHOLE_COUNTED, that they are that many at the least. Any other that nothing was read of is none of
 * them: no type was chosen for it, as for most of the short memories a project keeps, or its project's records were off, or its every section is past the
 * masker's budget, and its row does not say which. Told of, they would stand on every set for ever, and a document short of its records be lost among them.
 */
export type NotReadWhole = { readonly documents: number; readonly sections: number; readonly unread: number; readonly inPart: number; readonly first: readonly string[] }
    | { readonly documents: number; readonly atLeast: true };
/** The same as its statement gives it, each document it names by its read facts. */
export type NotReadWholeStored = (Omit<Extract<NotReadWhole, { first: unknown }>, 'first'> & { readonly first: ReadonlyArray<Parameters<typeof documentReadFacts>[0]> })
    | Extract<NotReadWhole, { atLeast: true }>;

/**
 * NotReadWhole as one value of a statement, NULL where there is no such document: of each that the rule, the read's filters, the documents it names
 * and the days it asks of a document leave, whatever records came of it, since what was not read may state any. It finds them by
 * documents_not_read_whole_idx, which holds no other, so that it costs nothing where there is none, whatever the Spaces hold. A statement evaluates it
 * where it says it, and nowhere else.
 */
function notReadWhole(db: Executor, read: StoreRead & Pick<RecordFilter, 'documentIds' | 'documentIn'>) {
    const short = db.select({
        ...documentFactsAs,
        sections: sql<number>`(${documents.recordsResidue} ->> 'sections')::pg_catalog.int4`.as('sections'),
        unread: sql<number>`(${documents.recordsResidue} ->> 'unread')::pg_catalog.int4`.as('unread'),
        inPart: sql<number>`(${documents.recordsResidue} ->> 'saturated')::pg_catalog.int4`.as('in_part'),
    }).from(documents).where(and(...readRuleConditions(DOCUMENT_READ_COLUMNS, read.reader, read.scope, read.filters),
        read.documentIds === undefined ? undefined : anyOf(documents.documentId, read.documentIds),
        read.documentIn === undefined ? undefined : not(statedOutside(documents.statedDay, documents.dayStated, read.documentIn)),
        recordsShort(documents.recordsResidue),
    )).limit(NOT_WHOLE_COUNTED + 1);
    const mostLeft = sql`s.unread + s.in_part DESC, s.document_id`;
    return sql<NotReadWholeStored | null>`(WITH short AS MATERIALIZED (${short})
        SELECT CASE WHEN pg_catalog.count(*) > ${NOT_WHOLE_COUNTED}::pg_catalog.int8 THEN pg_catalog.jsonb_build_object('documents', ${NOT_WHOLE_COUNTED}::pg_catalog.int4, 'atLeast', true)
            ELSE pg_catalog.jsonb_build_object('documents', pg_catalog.count(*), 'sections', pg_catalog.sum(d.sections), 'unread', pg_catalog.sum(d.unread), 'inPart', pg_catalog.sum(d.in_part),
                'first', (SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('projectId', s.project_id, 'clusterId', s.cluster_id, 'documentId', s.document_id, 'ownerKind', s.owner_kind,
                    'ownerId', s.owner_id, 'spacePublication', s.space_publication) ORDER BY ${mostLeft})
                    FROM (SELECT * FROM short AS s ORDER BY ${mostLeft} LIMIT ${NOT_WHOLE_NAMED}::pg_catalog.int8) AS s)) END
        FROM short AS d HAVING pg_catalog.count(*) > 0)`;
}

/** NotReadWhole as its statement gave it, each document it names decided again by the kernel, and named by its id. */
export const decidedNotWhole = (stored: NotReadWholeStored | null, read: StoreRead): NotReadWhole | null => (stored === null || 'atLeast' in stored ? stored
    : { ...stored, first: readableRows(stored.first, documentReadFacts, read).map((row) => row.documentId) });

// A page of a type's units in their key's order, each front formed by the rule of proof, in one statement: the units the about-filters
// choose, what holds tested on each front, the units after the cursor's, one more than the page, a filter of what holds examining them
// until its fronts weigh `walkMost`; where a participant, mention, role or document bounds them and nothing that holds is asked, how many
// units match; and the records each period filter could not place. A type-wide read, and a filter of what holds, count no total. Where the
// set starts and where it ends, the documents in its reach not read whole (notReadWhole), which a page between them reads no document for; and none
// does of a type that typed writes alone fill: no document gives a record of it any more, so that nobody is sent to look for one in those left unread.
export async function readUnitPage(db: Executor, read: StoreRead & ClassRead & HoldsAt & UnitAsk & SaidAsked) {
    checkRead(read, [...recordNames(read), read.typeId, read.day, ...read.keyFields, ...[read.after, read.at].filter((k) => k !== undefined),
        ...periodNames(read.heldIn, read.day)]);
    if (read.after !== undefined && read.at !== undefined) throw new InvalidCandidateQuery('a page starts after a unit or at one, never both');
    if (!isInt4(read.rows) || read.rows < 1 || read.rows > PAGE_ROWS_MOST) throw new InvalidCandidateQuery('a page holds a whole number of units');
    if (!Number.isSafeInteger(read.walkMost) || read.walkMost < 1) throw new InvalidCandidateQuery('a walk spends a whole number of microseconds');
    const classes = askedClass(db, read, [read.participant, read.mentions]);
    const { bound, unknownEvent, unknownDocument, unknownRole, mentionedOnly } = recordConditions(db, read, classes);
    // A key's field says what a unit is about, which its statements choose; a value's is what holds, tested on the front: its candidates the
    // units a statement of which states one of the values asked, each value perhaps another statement's.
    const onKey = <F extends { readonly field: string }>(fields: readonly F[] | undefined) => fields?.filter((f) => read.keyFields.includes(f.field));
    const ofFront = <F extends { readonly field: string }>(fields: readonly F[] | undefined) => fields?.filter((f) => !read.keyFields.includes(f.field));
    const { member } = recordConditions(db, { ...read, fieldEquals: onKey(read.fieldEquals), fieldHolds: onKey(read.fieldHolds) }, classes);
    const anyValue = or(...(ofFront(read.fieldEquals) ?? []).map((f) => sameText(fieldOf(memories.extractedFields, f.field), f.value)),
        ...(ofFront(read.fieldHolds) ?? []).map((f) => holdsText(fieldOf(memories.extractedFields, f.field), f.text)));
    const matches = frontMatches(sql`f.front`, { ...read, fieldEquals: ofFront(read.fieldEquals), fieldHolds: ofFront(read.fieldHolds) });
    // A filter of what holds forms its units of every record of the type its key's fields keep, each weighed by all its statements, which its
    // front reads; the about-filters and a value's choose which it examines: a unit one statement of which they keep.
    const keyed = recordConditions(db, { reader: read.reader, scope: read.scope, ...(read.filters === undefined ? {} : { filters: read.filters }),
        ...(read.typeName === undefined ? {} : { typeName: read.typeName }), fieldEquals: onKey(read.fieldEquals), fieldHolds: onKey(read.fieldHolds) }, classes).member;
    // Where no key's field asked names an identity -- none asked, or a word, a date, a number --, a walked unit's candidates are all its readable
    // statements, every one of them stating its key: its front reads them by their addresses alone, no tag's records weighing it. A name asked
    // keeps the candidates of its own writing, its class's other names' found through their tags.
    const keyAsked = [...(onKey(read.fieldEquals) ?? []).map((f) => f.value), ...(onKey(read.fieldHolds) ?? []).map((f) => f.text)];
    const whole = matches !== undefined && keyAsked.every((asked) => !parseTags(asked).some((tag) => tag.kind === 'tier12'));
    const candidates = matches === undefined ? unitCandidates(db, read, and(member, eq(memories.typeId, read.typeId)))
        : unitCandidates(db, read, and(keyed, eq(memories.typeId, read.typeId)), and(member, anyValue), whole);
    const units = unitsOf(db, candidates);
    const after = read.after !== undefined ? sql`u.key_digest > ${read.after}::pg_catalog.text` : read.at !== undefined ? sql`u.key_digest >= ${read.at}::pg_catalog.text` : sql`true`;
    const limit = sql`${read.rows + 1}::pg_catalog.int8`;
    // A filter of what holds walks the units after the cursor in key order and stops at its page's, or once the fronts it formed weigh
    // `walkMost`, the unit that passes it the last examined: what each unit before it costs, in its key's order. A front that finds its
    // statements through its identities' tags reads every record of the reader's they find (frontOfUnit), which the weight counts, each
    // tag's records once among the units their statements alone let the walk reach.
    const least = sql`(${FRONT_UNIT_US}::pg_catalog.int8 + ${FRONT_STATEMENT_US}::pg_catalog.int8 * u.statements)`;
    const reach = db.$with('reach', { digest: sql<string>`key_digest`.as('key_digest'), least: sql<number>`least`.as('least') })
        .as(sql`SELECT u.*, (pg_catalog.sum(${least}) OVER (ORDER BY u.key_digest ROWS UNBOUNDED PRECEDING) - ${least})::pg_catalog.int8 AS least
            FROM ${units} AS u WHERE ${after} AND u.chosen`);
    const tagged = sql`r.least < ${read.walkMost}::pg_catalog.int8 AND r.roots <> '' AND r.alone_space IS NULL`;
    const project = sql`${read.scope.projectId}::pg_catalog.text`;
    const found = db.$with('found', { digest: sql<string>`key_digest`.as('key_digest'), records: sql<number>`records`.as('records') })
        .as(sql`WITH unit_roots AS MATERIALIZED (SELECT r.key_digest, k.root FROM ${reach} AS r
                CROSS JOIN LATERAL pg_catalog.unnest(pg_catalog.string_to_array(r.roots, ' ')) AS k(root) WHERE ${tagged}),
            unit_tags AS MATERIALIZED (SELECT u.key_digest, n.tag FROM unit_roots AS u
                JOIN core.entity_identity AS e ON e.project_id = ${project} AND e.entity_id = ANY(${classOf(project, read.generation, sql`u.root`)}) ${TAGS_OF_E}
                UNION SELECT r.key_digest, h.v FROM ${reach} AS r CROSS JOIN LATERAL ${handleTags(sql`r.unit_handles`)} AS h(v) WHERE ${tagged}),
            tag_records AS (SELECT d.tag, (SELECT pg_catalog.count(*) FROM (${readableRecords(db, read)}) AS x WHERE ${foundBy('x', sql`ARRAY[d.tag]`)}) AS records
                FROM (SELECT DISTINCT t.tag FROM unit_tags AS t) AS d)
            SELECT t.key_digest, pg_catalog.sum(c.records)::pg_catalog.int8 AS records FROM unit_tags AS t JOIN tag_records AS c ON c.tag = t.tag GROUP BY t.key_digest`);
    const weight = whole ? least : sql`(${least} + ${FRONT_READ_US}::pg_catalog.int8 * COALESCE(f.records, 0))`;
    const walked = db.$with('walked', { digest: sql<string>`key_digest`.as('key_digest'), spent: sql<number>`spent`.as('spent') })
        .as(sql`SELECT u.*, (pg_catalog.sum(${weight}) OVER (ORDER BY u.key_digest ROWS UNBOUNDED PRECEDING) - ${weight})::pg_catalog.int8 AS spent
            FROM ${reach} AS u ${whole ? sql`` : sql`LEFT JOIN ${found} AS f ON f.key_digest = u.key_digest`}`);
    const examined = sql`${walked}.spent < ${read.walkMost}::pg_catalog.int8`;
    const page = db.$with('page', {
        key: sql<string>`key`.as('key'), words: sql<Record<string, unknown>>`words`.as('words'), roots: sql<string>`roots`.as('roots'),
        front: sql<Front>`front`.as('front'), shown: sql<Record<string, ShownRecord> | null>`shown`.as('shown'), nth: sql<number>`nth`.as('nth'),
        digest: sql<string>`key_digest`.as('key_digest'), told: sql<UnitStored['told']>`told`.as('told'),
    }).as(sql`SELECT u.ukey AS key, u.key_digest, u.words, u.roots, f.front, f.shown, ${read.saidIn === true ? sql`f.told` : sql`NULL::pg_catalog.jsonb AS told`}, (pg_catalog.row_number() OVER (ORDER BY u.key_digest))::pg_catalog.int4 AS nth
        FROM ${matches === undefined ? sql`(SELECT * FROM ${units} AS u WHERE ${after} ORDER BY u.key_digest LIMIT ${limit})`
            : sql`(SELECT * FROM ${walked} WHERE ${examined} ORDER BY ${walked}.key_digest)`} AS u
        CROSS JOIN LATERAL ${frontOfUnit(db, read, false, whole, undefined, read.saidIn === true ? { matches } : undefined)} AS f ${matches === undefined ? sql`` : sql`WHERE ${matches}`}
        ORDER BY u.key_digest LIMIT ${limit}`);
    // Where a filter's walk stopped: the last unit it examined, and whether a unit is left after it.
    const walkEnd = matches === undefined ? sql<string | null>`NULL::pg_catalog.text` : sql<string | null>`(SELECT pg_catalog.max(${walked}.key_digest) FROM ${walked} WHERE ${examined})`;
    const walkLeft = matches === undefined ? sql<boolean>`false` : sql<boolean>`EXISTS (SELECT 1 FROM ${walked} WHERE NOT ${examined})`;
    // Its counts: a bounded read's units, where nothing that holds is asked; whether the type holds a record the reader may read, the first
    // found; and the records of the filter each period filter, or a mention, could not place, read only where one is asked: no other row is read.
    const total = bounded(read) && matches === undefined ? sql<number | null>`(SELECT pg_catalog.count(*) FROM ${units})::pg_catalog.int4` : sql<number | null>`NULL::pg_catalog.int4`;
    const anyOfType = db.select({ one: sql`1` }).from(memories)
        .where(and(...readRuleConditions(MEMORY_READ_COLUMNS, read.reader, read.scope, read.filters), eq(memories.typeId, read.typeId))).limit(1);
    const placing = or(unknownEvent, unknownDocument, unknownRole, mentionedOnly);
    // The day orders of the documents the page's records are of, ranked over them all: a record a front names placed in its day as a row is.
    const pageDocuments = db.select({ documentId: documents.documentId, versionAt: documents.versionAt, versionTicket: documents.versionTicket })
        .from(documents).where(and(...readRuleConditions(DOCUMENT_READ_COLUMNS, read.reader, read.scope, read.filters),
            sql`${documents.documentId} IN (SELECT r.value ->> 'documentId' FROM ${page} AS p CROSS JOIN LATERAL pg_catalog.jsonb_each(p.shown) AS r)`))
        .as('documents_of_set');
    const ends = sql`((SELECT pg_catalog.count(*) FROM ${page}) <= ${read.rows}::pg_catalog.int8 AND NOT ${walkLeft})`;
    const notWhole = read.typedWritesOnly === true ? sql<NotReadWholeStored | null>`NULL::pg_catalog.jsonb` : notReadWhole(db, read);
    const counts = db.$with('counts').as(db.select({
        notWhole: (read.after === undefined && read.at === undefined ? notWhole : sql<NotReadWholeStored | null>`(CASE WHEN ${ends} THEN ${notWhole} END)`).as('not_whole'),
        total: total.as('total'), dayOrders: sql<Record<string, number> | null>`${dayOrderOfSet(pageDocuments)}`.as('day_orders'),
        anyOfType: sql<boolean>`EXISTS (${anyOfType})`.as('any_of_type'), walkEnd: walkEnd.as('walk_end'), walkLeft: walkLeft.as('walk_left'),
        undated: counted(unknownEvent ?? sql`false`).as('undated'), noDocumentDay: counted(unknownDocument ?? sql`false`).as('no_document_day'),
        noRolePeriod: counted(unknownRole ?? sql`false`).as('no_role_period'), mentionedOnly: counted(mentionedOnly ?? sql`false`).as('mentioned_only'),
        ...FIRST,
    }).from(memories).where(and(...readRuleConditions(MEMORY_READ_COLUMNS, read.reader, read.scope, read.filters), eq(memories.typeId, read.typeId),
        bound, placing ?? sql`false`)));
    const { rows, counts: { walkEnd: end, walkLeft: left, notWhole: short, ...tallies } } = countedPage(await db.with(...withClasses(classes, candidates, units,
        ...(matches === undefined ? [] : [reach, ...(whole ? [] : [found]), walked]), page, counts))
        .select({
            counts: fieldsOf(counts, ['notWhole', 'total', 'dayOrders', 'anyOfType', 'undated', 'noDocumentDay', 'noRolePeriod', 'mentionedOnly', 'walkEnd', 'walkLeft', 'one'] as const),
            numbered: fieldsOf(page, ['key', 'digest', 'words', 'roots', 'front', 'shown', 'told', 'nth'] as const),
        }).from(counts).fullJoin(page, eq(page.nth, counts.one)).where(classes?.held ?? generationHeld(read)).orderBy(asc(page.nth)));
    // Every record a front names is one the rule read: the kernel decides each again, and marks it its reader's own or not.
    const decided: UnitStored[] = rows.map((row) => ({ ...row, shown: row.shown === null ? null : Object.fromEntries(Object.entries(row.shown).map(([at, r]) =>
        [at, readableRows([r], (one) => memoryReadFacts({ ...one, deletedAt: one.deletedAt === null ? null : new Date(one.deletedAt) }), read)[0]!])) }));
    const kept = decided.slice(0, read.rows);
    // The next page starts after the last unit a full page holds, or after the last a filter's walk examined, of fewer or none.
    return {
        units: kept, next: decided.length > read.rows ? kept[kept.length - 1]!.digest : left ? end : null, counts: tallies,
        notWhole: decidedNotWhole(short, read),
    };
}

/** A statement's place in its unit's history: its day, then its record's id, which its document's id mints one in its project (recordMemoryId). */
export type HistoryPlace = readonly [day: string, record: string];
const HISTORY_PLACE = ['text', 'text'] as const;
/** A page of a unit's history: the record that names the unit, where the page starts, how many statements it holds, a cursor's generation. */
export type HistoryAsk = { readonly record: RecordKey; readonly after?: HistoryPlace; readonly at?: HistoryPlace; readonly rows: number; readonly cursorAt?: number };
/**
 * A statement as a history's page holds it: its facts, where it stands, the Space of the record that closed it, its place in its day; and, asked, where
 * what closed it, what stands beside it and the day it holds from are written.
 */
export type HistoryStatement = ShownRecord & { readonly standing: Standing | null; readonly closer: string | null; readonly dayOrder: number | null; readonly marksIn: readonly SaidIn[] | null };

/**
 * A page of the history of the unit `record` names, in one statement: each statement of the unit the reader may read with its standing at
 * the day, the latest stated first, then by record, after the cursor's place, one more than the page; how many the unit holds. Formed at a
 * cursor's generation while the project keeps it, else at the read's, so that a unit stays one between pages; GB013 where the one chosen is gone.
 * Asked, where the record named, whose words the unit's are, is written (`wordsIn`), and what each statement's marks name (HistoryStatement).
 */
export async function readUnitHistory(db: Executor, read: StoreRead & HoldsAt & HistoryAsk & SaidAsked) {
    const place = read.after ?? read.at;
    checkRead(read, [...keyNames(read.record, RECORD_KEY), read.day, ...keyNames(place, HISTORY_PLACE)]);
    if (read.after !== undefined && read.at !== undefined) throw new InvalidCandidateQuery('a page starts after a statement or at one, never both');
    if (!isInt4(read.rows) || read.rows < 1 || read.rows > PAGE_ROWS_MOST) throw new InvalidCandidateQuery('a page holds a whole number of statements');
    if (![read.day, place?.[0] ?? read.day].every((day) => DAY.test(day))) throw new InvalidCandidateQuery('a history is read at a day and resumes at one, YYYY-MM-DD');
    const generation = read.cursorAt === undefined || read.cursorAt === read.generation ? read.generation
        : sql`(CASE WHEN EXISTS (SELECT 1 FROM core.identity_generations AS o WHERE o.project_id = ${read.scope.projectId}::pg_catalog.text
            AND o.generation = ${read.cursorAt}::pg_catalog.int8) THEN ${read.cursorAt}::pg_catalog.int8 ELSE ${read.generation}::pg_catalog.int8 END)`;
    const at = { ...read, generation };
    const candidates = unitCandidates(db, at, and(eq(memories.clusterId, read.record[0]), eq(memories.memoryId, read.record[1])));
    const units = unitsOf(db, candidates);
    // The unit's every statement, by its key, and each one's standing by the same key: the kernel's answer, once.
    const followed = read.saidIn === true;
    const unit = db.$with('unit', { words: sql`words`.as('words'), shown: sql`shown`.as('shown'), standings: sql`standings`.as('standings') })
        .as(sql`SELECT u.words, f.shown, (SELECT pg_catalog.jsonb_object_agg((e ->> 0) || ' ' || (e ->> 1), e - 0 - 0)
            FROM pg_catalog.jsonb_array_elements(${followed ? sql`f.stood` : sql`f.front -> 'standings'`}) AS e) AS standings${followed ? sql`, f.over, f.begun` : sql``}
            FROM ${units} AS u CROSS JOIN LATERAL ${frontOfUnit(db, at, true, false, undefined, followed ? 'history' : undefined)} AS f`);
    const statements = db.$with('statements', { statement: sql`statement`.as('statement') }).as(sql`SELECT s.value AS statement,
        (s.value ->> 'day')::pg_catalog.date AS day, s.value ->> 'memoryId' AS record, n.standings -> s.key AS standing${followed ? sql`, n.over, n.begun -> s.key AS begun` : sql``}
        FROM ${unit} AS n CROSS JOIN LATERAL pg_catalog.jsonb_each(n.shown) AS s`);
    const from = place === undefined ? sql`true` : sql`(t.day < ${place[0]}::pg_catalog.date OR (t.day = ${place[0]}::pg_catalog.date
        AND t.record ${sql.raw(read.after === undefined ? '>=' : '>')} ${place[1]}::pg_catalog.text))`;
    // Each statement's day order among the versions of the unit's documents, ranked over them all, so that every page agrees.
    const orders = dayOrderOfSet(db.select({ documentId: documents.documentId, versionAt: documents.versionAt, versionTicket: documents.versionTicket })
        .from(documents).where(and(...readRuleConditions(DOCUMENT_READ_COLUMNS, read.reader, read.scope, read.filters),
            sql`${documents.documentId} IN (SELECT t.statement ->> 'documentId' FROM ${statements} AS t)`)).as('documents_of_set'));
    // Where each statement is written, by its record, once: a unit of many values in front names each of them beside every other.
    const written = db.$with('written', { record: sql<string>`record`.as('record'), said: sql<SaidIn>`said`.as('said') })
        .as(sql`SELECT DISTINCT ON (t.record) t.record, t.statement -> 'saidIn' AS said FROM ${statements} AS t ORDER BY t.record, t.statement ->> 'clusterId'`);
    // What closed a statement and what stands beside it, each a statement of the unit by its record, else a replacing memory by its document; the value of one
    // that another gives (BesideEntry); the day the statement holds from, where another says it; and what ends or challenges an occurrence (frontOfUnit, `begun`
    // and `over`).
    const marksIn = !followed ? sql`NULL::pg_catalog.jsonb` : sql`(SELECT pg_catalog.jsonb_agg(DISTINCT q.said) FROM (
            SELECT CASE WHEN n.record IS NOT NULL THEN w.said ELSE (SELECT ${documentSaidIn(db, read.scope.projectId, 'd')} FROM (SELECT * FROM (${readableDocuments(db, read)}) AS k
                    WHERE k.document_id = n.document OFFSET 0) AS d) END AS said
            FROM (SELECT p.standing ->> 3 AS document, p.standing ->> 4 AS record UNION SELECT e.e ->> 5, e.e ->> 4 FROM pg_catalog.jsonb_array_elements(p.standing -> 7) AS e(e)) AS n
                LEFT JOIN ${written} AS w ON w.record = n.record
            WHERE n.document IS NOT NULL
            UNION ALL SELECT NULLIF(e.e -> 8, 'null') FROM pg_catalog.jsonb_array_elements(p.standing -> 7) AS e(e)
            UNION ALL SELECT b.said FROM pg_catalog.jsonb_array_elements(p.begun) AS b(said)
            UNION ALL SELECT o.said FROM pg_catalog.jsonb_array_elements(p.over) AS o(said) WHERE ${undone('p.standing')}) AS q WHERE q.said IS NOT NULL)`;
    // The page, the latest stated first; a statement's closer by its Space and id, a record of the unit's.
    const page = db.$with('page', {
        statement: sql<ShownRecord>`statement`.as('statement'), standing: sql<Standing | null>`standing`.as('standing'),
        closer: sql<string | null>`closer`.as('closer'), dayOrder: sql<number | null>`day_order`.as('day_order'), nth: sql<number>`nth`.as('nth'),
        marksIn: sql<HistoryStatement['marksIn']>`marks_in`.as('marks_in'),
    }).as(sql`SELECT p.statement, p.standing, p.closer, ((${orders}) ->> (p.statement ->> 'documentId'))::pg_catalog.int4 AS day_order, p.nth, ${marksIn} AS marks_in
        FROM (SELECT t.statement, t.standing${followed ? sql`, t.over, t.begun` : sql``}, (SELECT c.statement ->> 'clusterId' FROM ${statements} AS c WHERE c.record = t.standing ->> 4
                ORDER BY c.statement ->> 'clusterId' LIMIT 1) AS closer,
            (pg_catalog.row_number() OVER (ORDER BY t.day DESC, t.record))::pg_catalog.int4 AS nth
            FROM ${statements} AS t WHERE ${from} ORDER BY t.day DESC, t.record LIMIT ${read.rows + 1}::pg_catalog.int8) AS p`);
    const counts = db.$with('counts', {
        found: sql<boolean>`found`.as('found'), words: sql<unknown>`words`.as('words'), total: sql<number>`total`.as('total'),
        generation: sql<number>`generation`.as('generation'), one: sql<number>`one`.as('one'), wordsIn: sql<SaidIn | null>`words_in`.as('words_in'),
    }).as(sql`SELECT EXISTS (SELECT 1 FROM ${unit}) AS found, (SELECT n.words FROM ${unit} AS n) AS words, ${read.saidIn !== true ? sql`NULL::pg_catalog.jsonb` : sql`(SELECT c.statement -> 'saidIn'
            FROM ${statements} AS c WHERE c.record = ${read.record[1]}::pg_catalog.text AND c.statement ->> 'clusterId' = ${read.record[0]}::pg_catalog.text)`} AS words_in,
        (SELECT pg_catalog.count(*) FROM ${statements})::pg_catalog.int4 AS total, (${generation})::pg_catalog.int4 AS generation, 1::pg_catalog.int4 AS one`);
    const { rows, counts: held } = countedPage(await db.with(candidates, units, unit, statements, ...followed ? [written] : [], page, counts)
        .select({ counts: fieldsOf(counts, ['found', 'words', 'total', 'generation', 'one', 'wordsIn'] as const),
            numbered: fieldsOf(page, ['statement', 'standing', 'closer', 'dayOrder', 'nth', 'marksIn'] as const) })
        .from(counts).fullJoin(page, eq(page.nth, counts.one)).where(generationHeld(read, generation)).orderBy(asc(page.nth)));
    // Every statement is one the rule read: the kernel decides each again.
    const statementsRead = readableRows(rows.map((row) => ({ ...row.statement, standing: row.standing, closer: row.closer, dayOrder: row.dayOrder, marksIn: row.marksIn })),
        (r) => memoryReadFacts({ ...r, deletedAt: r.deletedAt === null ? null : new Date(r.deletedAt) }), read);
    const kept = statementsRead.slice(0, read.rows);
    const last = kept.at(-1);
    return { ...held, statements: kept, next: statementsRead.length > read.rows && last !== undefined ? [last.day, last.memoryId] as HistoryPlace : null };
}

// ------------------------------------------------------------------------------------------------------------- an identity's places

/**
 * A list of tags as rows, `tag` and the tags it is read as, `held`: what the places of several identities are read against, each once;
 * with a class, `classOf`'s are its class's, every other tag its identity's own.
 */
function askedTags(db: Executor, tags: readonly string[], classOf: string | undefined, classes: AskedClass | null) {
    const own = tagsOfColumn(sql`a.tag`);
    const held = classes === null ? own : sql`CASE WHEN a.tag = ${classOf!}::pg_catalog.text THEN ${classes.of(classOf!)} ELSE ${own} END`;
    return db.$with('asked', { tag: sql<string>`tag`.as('tag'), held: sql<string[]>`held`.as('held') })
        .as(sql`SELECT a.tag, ${held} AS held FROM (SELECT DISTINCT b.tag FROM pg_catalog.unnest(${sql.param([...tags])}::pg_catalog.text[]) AS b(tag)) AS a`);
}
/** A list of handles holding an asked tag, one its identity's own rows may write or, with a class, one of its class's. */
const holdsAsked = (tags: Column, asked: ReturnType<typeof askedTags>) => holdsOne(tags, sql`${asked.held}`);

/** The passages of the documents the reader may read that name each of `tags`, counted by tag and document, the document's facts beside. */
export async function readPassagePlaces(db: Executor, read: StoreRead & ClassRead & { readonly tags: readonly string[]; readonly classOf?: string; readonly take?: PageAsk<PlaceKey> }) {
    const limits = limitsOf(read.take);
    checkRead(read, [...read.tags, ...keyNames(startKey(read.take), PLACE_KEY)]);
    const classes = askedClass(db, read, [read.classOf]);
    const asked = askedTags(db, read.tags, read.classOf, classes);
    const rows = await db.with(...withClasses(classes, asked)).select({
        tag: asked.tag,
        ...documentFacts,
        passages: sql<number>`(pg_catalog.count(*))::pg_catalog.int4`,
    }).from(asked).innerJoin(passages, holdsAsked(passages.tags, asked))
        .innerJoin(documents, and(eq(documents.projectId, passages.projectId), eq(documents.documentId, passages.documentId)))
        .where(and(...readRuleConditions(DOCUMENT_READ_COLUMNS, read.reader, read.scope, read.filters), classes?.held,
            afterKey([asked.tag, documents.documentId], read.take, PLACE_KEY)))
        .groupBy(asked.tag, documents.projectId, documents.clusterId, documents.documentId, documents.ownerKind, documents.ownerId, documents.spacePublication)
        .orderBy(asc(asked.tag), asc(documents.documentId)).limit(limits.rows + 1);
    return paged(readableRows(rows, documentReadFacts, read), limits, (r): PlaceKey => [r.tag, r.documentId]);
}

/**
 * The records of the catalog's types the reader may read that name each of `tags`, counted by tag and by document, which a typed record always
 * has (memories_type_version_chk): counts under the rule, which storeReadRuleTools.test.ts holds to the kernel.
 */
export async function readRecordPlaces(db: Executor, read: StoreRead & ClassRead & { readonly tags: readonly string[]; readonly classOf?: string; readonly take?: PageAsk<PlaceKey> }) {
    const limits = limitsOf(read.take);
    checkRead(read, [...read.tags, ...keyNames(startKey(read.take), PLACE_KEY)]);
    const classes = askedClass(db, read, [read.classOf]);
    const asked = askedTags(db, read.tags, read.classOf, classes);
    const ofDocument = sql<string>`${memories.documentId}`;
    const rows = await db.with(...withClasses(classes, asked)).select({
        tag: asked.tag,
        documentId: ofDocument,
        records: sql<number>`(pg_catalog.count(*))::pg_catalog.int4`,
    }).from(asked).innerJoin(memories, holdsAsked(memories.tags, asked))
        .where(and(...readRuleConditions(MEMORY_READ_COLUMNS, read.reader, read.scope, read.filters), isNotNull(memories.typeVersion), classes?.held,
            afterKey([asked.tag, ofDocument], read.take, PLACE_KEY)))
        .groupBy(asked.tag, ofDocument)
        .orderBy(asc(asked.tag), asc(ofDocument)).limit(limits.rows + 1);
    return paged(rows, limits, (r): PlaceKey => [r.tag, r.documentId]);
}

/** A passage's lookup pairs of a person -- or of one of her class --, or of other persons under one of the keys of hers. */
const pairsOfTag = (tag: string, classes: AskedClass | null) => (classes === null ? sql`(e.value ->> 'anchor') = ${tag}::pg_catalog.text`
    : sql`(e.value ->> 'anchor') = ANY(${classes.of(tag)})`);
/** Of another person under one of her keys -- with a class, of another of it only under a key of her own, as it is a candidate. */
const pairsOfKeys = (keys: SQL, tag: string, classes: AskedClass | null, ownKeys: SQL) => (classes === null
    ? sql`(e.value ->> 'key') = ANY(${keys}) AND (e.value ->> 'anchor') <> ${tag}::pg_catalog.text`
    : sql`(e.value ->> 'key') = ANY(${keys}) AND (e.value ->> 'anchor') <> ${tag}::pg_catalog.text
        AND ((e.value ->> 'anchor') <> ALL(${classes.of(tag)}) OR (e.value ->> 'key') = ANY(${ownKeys}))`);
/** The pairs of a passage's lookup a condition keeps, in their order, or NULL for none. */
const pairsWhere = (lookup: Column, condition: SQL) => sql<Array<{ key: string; anchor: string; component: string }> | null>`(SELECT
    pg_catalog.jsonb_agg(e.value ORDER BY e.at) FROM pg_catalog.jsonb_array_elements(${lookup}) WITH ORDINALITY AS e(value, at) WHERE ${condition})`;

/** A row of a person's name pairs by its step -- 1 hers, 2 another's under her keys --, then its document and place. */
export type NamePairKey = readonly [step: number, documentId: string, ordinal: number];
const NAME_PAIR_KEY = ['int4', 'text', 'int4'] as const;
const NAME_PAIR_FIELDS = ['step', 'projectId', 'clusterId', 'documentId', 'ownerKind', 'ownerId', 'spacePublication', 'ordinal', 'pairs', 'version', 'write', 'speaker'] as const;

/**
 * The partial names' lookup pairs of the passages the reader may read, both steps in one statement: each passage's pairs of `tag`, or of
 * one of its class (`step` 1), then its pairs of another person under one of their keys (`step` 2), read where the first found a key: what
 * the candidates for a person's other forms are read from, each passage with its version, its write and its document's speaker. Only a person has
 * pairs: the masker hands the core no key of another's name.
 */
export async function readNamePairs(db: Executor, read: StoreRead & ClassRead & { readonly tag: string; readonly take?: PageAsk<NamePairKey> }) {
    const limits = limitsOf(read.take);
    checkRead(read, [read.tag, ...keyNames(startKey(read.take), NAME_PAIR_KEY)]);
    const classes = askedClass(db, read, [read.tag]);
    const own = pairsOfTag(read.tag, classes);
    const ofDocument = and(eq(documents.projectId, passages.projectId), eq(documents.documentId, passages.documentId));
    const named = db.$with('named').as(db.select({
        step: sql<number>`1::pg_catalog.int4`.as('step'), ...documentFactsAs, ordinal: passages.ordinal, pairs: pairsWhere(passages.mentionLookup, own).as('pairs'),
        version: passages.version, write: passages.tier3Ns, speaker: documents.speaker,
    }).from(passages).innerJoin(documents, ofDocument).where(and(...readRuleConditions(DOCUMENT_READ_COLUMNS, read.reader, read.scope, read.filters),
        holdsTagOf(passages.tags, read.tag, classes), isNotNull(pairsWhere(passages.mentionLookup, own)), classes?.held)));
    // Her keys and her own pairs' keys, each once, NULL for none: the second step's condition, which reads no passage where it is NULL.
    const keyed = db.$with('name_keys', { keys: sql<string[] | null>`keys`.as('keys'), own: sql<string[] | null>`own`.as('own') }).as(sql`SELECT
        pg_catalog.array_agg(DISTINCT k.value ->> 'key') AS keys,
        pg_catalog.array_agg(DISTINCT k.value ->> 'key') FILTER (WHERE (k.value ->> 'anchor') = ${read.tag}::pg_catalog.text) AS own
        FROM ${named} AS n CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(n.pairs) AS k(value)`);
    const keys = sql`(SELECT ${keyed.keys} FROM ${keyed})::pg_catalog.text[]`;
    const theirs = pairsOfKeys(keys, read.tag, classes, sql`(SELECT ${keyed.own} FROM ${keyed})::pg_catalog.text[]`);
    const sharing = db.select({
        step: sql<number>`2::pg_catalog.int4`.as('step'), ...documentFactsAs, ordinal: passages.ordinal, pairs: pairsWhere(passages.mentionLookup, theirs).as('pairs'),
        version: passages.version, write: passages.tier3Ns, speaker: documents.speaker,
    }).from(passages).innerJoin(documents, ofDocument).where(and(sql`${keys} IS NOT NULL`, ...readRuleConditions(DOCUMENT_READ_COLUMNS, read.reader, read.scope, read.filters),
        isNotNull(pairsWhere(passages.mentionLookup, theirs))));
    const steps = db.$with('steps').as(db.select(fieldsOf(named, NAME_PAIR_FIELDS)).from(named).unionAll(sharing));
    const rows = await db.with(...withClasses(classes, named, keyed, steps)).select(fieldsOf(steps, NAME_PAIR_FIELDS)).from(steps)
        .where(and(classes?.held, afterKey([steps.step, steps.documentId, steps.ordinal], read.take, NAME_PAIR_KEY)))
        .orderBy(asc(steps.step), asc(steps.documentId), asc(steps.ordinal)).limit(limits.rows + 1);
    return paged(readableRows(rows, documentReadFacts, read), limits, (r): NamePairKey => [r.step, r.documentId, r.ordinal], ({ speaker: _, ...row }) => unversioned(row));
}

// ------------------------------------------------------------------------------------------------------------- the graph

/** The steps a traversal of the graph takes at most, each written out in its statement: a recursion holds no step's own cut nor degrees. */
export const TRAVERSAL_STEPS_MOST = 4;

/**
 * A traversal from `start`, up to `depth` steps: the first the records listing it, or one of its class, as a participant, each next those
 * listing an identity the one before reached, a record kept before never read again; of each identity its first `cap` records, each with
 * its first `participants`. Beside it, the records of `forms`, the forms written as one with `start` that are tags, under its filters.
 */
export type TraversalRead = StoreRead & ClassRead & SaidAsked & {
    readonly start: string;
    readonly depth: number;
    readonly forms?: readonly string[];
    readonly roles?: readonly string[];
    readonly at?: Period;
    readonly today?: string;
    readonly cap: number;
    readonly participants: number;
    /** The day each record kept is read in its unit at, its standing beside it; and, where a model reads it (`moved`), what of it no longer holds. */
    readonly standingsAt?: string;
    readonly moved?: true;
};

/**
 * A step as the statement reads it: its CTEs' suffix, the participant rows that reach its records and the identity each is reached through (`via`), its
 * class, the records kept before it.
 */
type Step = { readonly name: string; readonly reaches: SQL; readonly via?: SQL<string>; readonly classOf?: string; readonly seen?: SQL };

/** Whether a record falls in a period: its own event's where it states one, else the role period of the identity it is reached through. */
const inPeriod = (eventPeriod: Column, at: Period, today: string, roleStated: SQL, roleMeets: SQL) => sql<boolean | null>`(CASE
    WHEN ${eventPeriod} IS NOT NULL THEN ${meets(eventPeriod, at, today)} WHEN ${roleStated} THEN ${roleMeets} END)`;

/**
 * A step's records as each identity reaches them, a name under any of its tags, under the rule a statement spreads on them: kept where a
 * participant has one of the read's roles, case aside; `inside` its period -- of none stated, the role period of the identity reached through; of neither, NULL --,
 * read to its today; `ownRole` where that identity holds one of the roles itself. `classes`, the step's class, the start's at the first, which reaches it.
 */
function stepLinks(db: Executor, read: TraversalRead, step: Step, rule: ReadonlyArray<SQL | undefined>, classes: AskedClass | null) {
    const ofClass = (participant: AnyPgColumn) => isTagOf(participant, step.classOf!, classes);
    const link = db.selectDistinct({
        via: (classes === null ? step.via ?? sql<string>`${recordParticipants.participant}`
            : sql<string>`CASE WHEN ${ofClass(recordParticipants.participant)} THEN ${step.classOf!}::pg_catalog.text ELSE ${recordParticipants.participant} END`).as('via'),
        clusterId: recordParticipants.clusterId,
        memoryId: recordParticipants.memoryId,
    }).from(recordParticipants)
        // A link outside the read's Spaces leads to no record the rule reads: left out first, its Space compared in a form no index reads,
        // so that the participant's own index still leads the scan.
        .where(and(eq(recordParticipants.projectId, read.scope.projectId), sql`(CASE WHEN ${anyOf(recordParticipants.clusterId, read.scope.clusterIds)} THEN true ELSE false END)`,
            classes === null ? step.reaches : ofClass(recordParticipants.participant))).as('link');
    // The step's links by identity and Space, the ids of their records one list, which a group's scan reads them by: in their bytes' order,
    // a cheap sort that lowercase hex (memories_memory_id_hex32) keeps under the database's collation, so that the index's scan, which
    // sorts its keys under that collation first, finds them sorted.
    const links = db.$with(`links${step.name}`).as(db.select({
        via: link.via, clusterId: link.clusterId, ids: sql<string[]>`pg_catalog.array_agg(${link.memoryId} ORDER BY ${link.memoryId} COLLATE "C")`.as('ids'),
    }).from(link).groupBy(link.via, link.clusterId));
    const reached = { projectId: memories.projectId, clusterId: memories.clusterId, memoryId: memories.memoryId };
    // The identity a record is reached through holds a role itself: its tag, or of the class read, one of its class's.
    const itself = classes === null ? eq(recordParticipants.participant, links.via)
        : or(eq(recordParticipants.participant, links.via), and(eq(links.via, step.classOf!), ofClass(recordParticipants.participant)));
    const own = (conditions: ReadonlyArray<SQL | undefined>) => exists(participantRows(db, reached, [itself, ...conditions]));
    const { at } = read, roles = read.roles?.flatMap(asRowsWrite);
    // A group's records by their ids, in a subquery the planner keeps apart (OFFSET 0), their Space compared, and the rule and the filters
    // judged, in forms no index reads: so the id's index reads them, one scan a group, whatever the planner estimates of the links or of an
    // owner. A join, the Space read by its index, or an owner's equality read by its own -- an id past the statistics estimated at one row
    // --, reads every record of the Space, or of the owner, again for each group. The rule holds the project.
    const record = db.select({
        ...memoryFactsAs,
        memoryType: memories.memoryType,
        documentId: memories.documentId,
        statement: memories.content,
        eventPeriod: memories.eventPeriod,
        eventPeriodLabel: memories.eventPeriodLabel,
        recordVersion: memories.documentVersion,
        write: memories.tier3Ns,
        // Held to a day's form by traversalNames, which every traversal runs first where a period is asked.
        inside: (at === undefined ? sql<boolean | null>`true` : inPeriod(memories.eventPeriod, at, read.today!, own([isNotNull(recordParticipants.rolePeriod)]),
            own([meets(recordParticipants.rolePeriod, at, read.today!)]))).as('inside'),
        ownRole: (roles === undefined ? sql<boolean>`false` : sql<boolean>`${own([lowerIn(recordParticipants.role, roles)])}`).as('own_role'),
    }).from(memories)
        .where(and(sql`${memories.memoryId} = ANY(${links.ids})`, sql`${memories.clusterId} IS NOT DISTINCT FROM ${links.clusterId}`,
            sql`(CASE WHEN ${and(...rule)} THEN true ELSE false END)`, isNotNull(memories.typeVersion), roles === undefined ? undefined : exists(participantRows(db, reached, [lowerIn(recordParticipants.role, roles)])), step.seen))
        .offset(sql`0` as unknown as number).as(`record${step.name}`);
    const classed = db.$with(`classed${step.name}`).as(db.select({ via: links.via, ...fieldsOf(record, RECORD_OF_LINK) }).from(links).innerJoinLateral(record, sql`true`));
    return { links, classed };
}
const RECORD_OF_LINK = ['projectId', 'clusterId', 'memoryId', 'ownerKind', 'ownerId', 'deletedAt', 'deletionClaim', 'spacePublication', 'memoryType',
    'documentId', 'statement', 'eventPeriod', 'eventPeriodLabel', 'recordVersion', 'write', 'inside', 'ownRole'] as const;

/** Every text a traversal binds, held to its forms first, and its bounds, each a whole number in its own. */
function traversalNames(read: TraversalRead): unknown[] {
    if (!Number.isSafeInteger(read.depth) || read.depth < 1 || read.depth > TRAVERSAL_STEPS_MOST) {
        throw new InvalidCandidateQuery(`a traversal takes 1 to ${TRAVERSAL_STEPS_MOST} steps`);
    }
    if (!isInt4(read.cap) || read.cap < 1) throw new InvalidCandidateQuery('a step keeps a whole number of records an identity');
    if (!isInt4(read.participants) || read.participants < 1) throw new InvalidCandidateQuery('a record shows a whole number of participants');
    return [read.start, ...(read.forms ?? []), ...(read.roles ?? []), ...periodNames(read.at, read.today), ...standingsNames(read.standingsAt)];
}

/** A step's records each identity keeps, ranked in it by the record's key: the place the cap cuts at. */
function rankedOf(db: Executor, classed: ReturnType<typeof stepLinks>['classed'], name: string) {
    return db.$with(`ranked${name}`).as(db.select({
        via: classed.via, projectId: classed.projectId, clusterId: classed.clusterId, memoryId: classed.memoryId,
        ownerKind: classed.ownerKind, ownerId: classed.ownerId, deletedAt: classed.deletedAt, deletionClaim: classed.deletionClaim,
        spacePublication: classed.spacePublication, memoryType: classed.memoryType, documentId: classed.documentId, statement: classed.statement,
        eventPeriod: classed.eventPeriod, eventPeriodLabel: classed.eventPeriodLabel, recordVersion: classed.recordVersion, write: classed.write, ownRole: classed.ownRole,
        place: sql<number>`pg_catalog.row_number() OVER (PARTITION BY ${classed.via} ORDER BY ${classed.clusterId}, ${classed.memoryId})`.as('place'),
    }).from(classed).where(sql`${classed.inside} IS TRUE`));
}

/**
 * A step's counts: by identity, its degree -- every record it reaches that the step keeps, which the cap cuts --; and the keys of the
 * step's records of an unknown period that it keeps through no identity, past a cap or not, which the traversal counts undated.
 */
function stepDegrees(db: Executor, classed: ReturnType<typeof stepLinks>['classed'], name: string) {
    const marked = db.$with(`marked${name}`).as(db.select({
        via: classed.via, clusterId: classed.clusterId, memoryId: classed.memoryId, inside: classed.inside,
        keptAny: sql<boolean>`pg_catalog.bool_or(${classed.inside} IS TRUE) OVER (PARTITION BY ${classed.clusterId}, ${classed.memoryId})`.as('kept_any'),
    }).from(classed));
    const degrees = db.$with(`degrees${name}`).as(db.select({ via: marked.via, degree: counted(sql`${marked.inside} IS TRUE`).as('degree') })
        .from(marked).groupBy(marked.via));
    const undated = db.$with(`undated${name}`).as(db.selectDistinct({ clusterId: marked.clusterId, memoryId: marked.memoryId }).from(marked)
        .where(sql`${marked.inside} IS NULL AND NOT ${marked.keptAny}`));
    return { marked, degrees, undated };
}

/** Of a step, each record its identities keep within the cap, once: the identities it is reached through, in their order, and whether one holds a role. */
function keptOf(db: Executor, ranked: ReturnType<typeof rankedOf>, name: string, cap: number) {
    const record = {
        projectId: ranked.projectId, clusterId: ranked.clusterId, memoryId: ranked.memoryId, ownerKind: ranked.ownerKind,
        ownerId: ranked.ownerId, deletedAt: ranked.deletedAt, deletionClaim: ranked.deletionClaim, spacePublication: ranked.spacePublication,
        memoryType: ranked.memoryType, documentId: ranked.documentId, statement: ranked.statement, eventPeriod: ranked.eventPeriod, eventPeriodLabel: ranked.eventPeriodLabel,
        recordVersion: ranked.recordVersion, write: ranked.write,
    };
    return db.$with(`kept${name}`).as(db.select({
        ...record,
        via: sql<string[]>`pg_catalog.array_agg(${ranked.via} ORDER BY ${ranked.via})`.as('via'),
        ownRole: sql<boolean>`pg_catalog.bool_or(${ranked.ownRole})`.as('own_role'),
    }).from(ranked).where(lte(ranked.place, cap)).groupBy(...Object.values(record)));
}
const KEPT_FIELDS = ['projectId', 'clusterId', 'memoryId', 'ownerKind', 'ownerId', 'deletedAt', 'deletionClaim', 'spacePublication', 'memoryType',
    'documentId', 'statement', 'eventPeriod', 'eventPeriodLabel', 'recordVersion', 'write', 'via', 'ownRole'] as const;

/**
 * A record's key one of the records a CTE holds, the CTE read as a list: IN plans it a hash, as it plans a list parameter, where a join of
 * a CTE the planner estimates at one row would read it again for each row.
 */
const keptIn = (kept: { readonly clusterId: Column; readonly memoryId: Column } & SQLWrapper, clusterId: Column, memoryId: Column) =>
    sql`(${clusterId}, ${memoryId}) IN (SELECT ${kept.clusterId}, ${kept.memoryId} FROM ${kept})`;
/** Two columns' pair one of the pairs a subquery lists. */
const pairIn = (first: Column, second: Column, pairs: SQL) => sql`(${first}, ${second}) IN ${pairs}`;
/** A record as a jsonb of many names it, "<Space> <record>". */
const recordName = (clusterId: Column, memoryId: Column) => sql`(${clusterId} || ' ' || ${memoryId})`;

/** The identities a step's records reach: their participants, none of the start's class nor one `unreached` refuses, reached before, each once, a name by the first of its tags. */
function nextOf(db: Executor, kept: ReturnType<typeof keptOf>, name: string, start: string, classes: AskedClass | null, unreached: SQL | undefined) {
    const one = inOneWriting(recordParticipants.participant);
    return db.$with(`next${name}`).as(db.selectDistinctOn([one], { tag: sql<string>`${recordParticipants.participant}`.as('tag') }).from(recordParticipants)
        .innerJoin(kept, and(eq(recordParticipants.projectId, kept.projectId), eq(recordParticipants.clusterId, kept.clusterId), eq(recordParticipants.memoryId, kept.memoryId)))
        .where(and(not(isTagOf(recordParticipants.participant, start, classes)), unreached)).orderBy(one, asc(recordParticipants.participant)));
}
/** The tags that a row may list by the identities a step reached, `held`. */
const reachedAs = (next: ReturnType<typeof nextOf>): SQL => sql`(SELECT h.held FROM ${next} AS n CROSS JOIN LATERAL pg_catalog.unnest(${tagsOfColumn(sql`n.tag`)}) AS h(held))`;

/** A step of a traversal as its statement holds it: its CTEs, in their order, and those its counts read. */
type TraversalStep = {
    readonly ctes: readonly WithSubquery[];
    readonly ranked: ReturnType<typeof rankedOf>;
    readonly degrees: ReturnType<typeof stepDegrees>['degrees'];
    readonly undated: ReturnType<typeof stepDegrees>['undated'];
    readonly kept: ReturnType<typeof keptOf>;
    readonly next: ReturnType<typeof nextOf>;
};

/** A step's count of its frontier, `from`, and its identities cut, each with its degree and the record it was cut after; and, asked, where that one is written. */
export type TraversalLevel = {
    readonly from: number; readonly cut: ReadonlyArray<{ readonly entity: string; readonly records: number; readonly after: [string, string]; readonly saidIn?: SaidIn }> | null;
};
/** A form's records under the traversal's filters, and of its first `cap` those the traversal kept. */
export type TraversalForm = { readonly tag: string; readonly records: number; readonly readHere: number };

/**
 * A traversal in one statement, so of one snapshot: each step's records, each with its participants, its frontier and its cuts; the
 * records of no date it keeps through no identity at any step, counted; the identities it reaches; its forms' records; and, where it
 * keeps none, the start's passages and records, its class's at the read's generation. Its records by step, then key.
 */
export async function readTraversal(db: Executor, read: TraversalRead) {
    checkRead(read, traversalNames(read));
    const classes = askedClass(db, read, [read.start]);
    const rule = readRuleConditions(MEMORY_READ_COLUMNS, read.reader, read.scope, read.filters);
    const participant = recordParticipants.participant;
    const steps: TraversalStep[] = [];
    for (let level = 1; level <= read.depth; level++) {
        const name = `_${level}`;
        const before = steps.at(-1);
        // The first step reaches the start, and its class; each next the identities the one before reached, a name under any of its tags, each a way of its own, as
        // the records list it: the cap is one of each.
        const reaches = before === undefined ? anyOf(participant, [read.start]) : sql`${participant} = ANY((SELECT pg_catalog.array_agg(r.held) FROM ${reachedAs(before.next)} AS r)::pg_catalog.text[])`;
        const seen = and(...steps.map((s) => not(keptIn(s.kept, memories.clusterId, memories.memoryId))));
        const { links, classed } = stepLinks(db, read, { name, reaches, classOf: read.start, seen }, rule, before === undefined ? classes : null);
        const ranked = rankedOf(db, classed, name);
        const { marked, degrees, undated } = stepDegrees(db, classed, name);
        const kept = keptOf(db, ranked, name, read.cap);
        // An identity reached before, as a list too.
        const unreached = and(...steps.map((s) => not(sql`${participant} IN (SELECT r.held FROM ${reachedAs(s.next)} AS r)`)));
        const next = nextOf(db, kept, name, read.start, classes, unreached);
        steps.push({ ctes: [links, classed, ranked, marked, degrees, undated, kept, next], ranked, degrees, undated, kept, next });
    }
    // The forms' records under the same filters, none seen, no class, a name's under any of its tags: what the reply says of each form, read beside the traversal.
    const formOf = new Map((read.forms ?? []).flatMap((form) => tagsOfTag(form).map((tag): [string, string] => [tag, form])));
    const forms = stepLinks(db, read, { name: '_forms', reaches: anyOf(participant, [...formOf.keys()]), via: sql<string>`(${JSON.stringify(Object.fromEntries(formOf))}::pg_catalog.jsonb ->> ${participant})` }, rule, null);
    const formsRanked = rankedOf(db, forms.classed, '_forms');
    const ofSteps = steps.map((s, at) => db.select({ level: sql<number>`${at + 1}::pg_catalog.int4`.as('level'), ...fieldsOf(s.kept, KEPT_FIELDS) }).from(s.kept));
    const kept = db.$with('kept').as(ofSteps.length === 1 ? ofSteps[0]! : unionAll(ofSteps[0]!, ofSteps[1]!, ...ofSteps.slice(2)));
    const beside = besideOf(db, { ...read, documents: true }, null, 'kept');
    // Each kept record's document, its place in its day among the versions of the records kept, under the document's rule: what its row says
    // of its writing (search/written.ts).
    const orders = dayOrderOfSet(db.select({ documentId: documents.documentId, versionAt: documents.versionAt, versionTicket: documents.versionTicket })
        .from(documents).where(and(...readRuleConditions(DOCUMENT_READ_COLUMNS, read.reader, read.scope, read.filters), sql`${documents.documentId} IN (SELECT ${kept.documentId} FROM ${kept})`))
        .as('documents_of_set'));
    const numbered = db.$with('numbered').as(db.select({
        ...fieldsOf(kept, ['level', ...KEPT_FIELDS] as const), participants: beside.participants, participantsOfRecord: beside.participantsOfRecord,
        document: beside.document, dayOrder: dayOrderOf(orders, kept.documentId), nth: nthOf([kept.level, kept.clusterId, kept.memoryId]),
    }).from(kept));
    const startPassages = db.$with('start_passages').as(passagesOf(db, { reader: read.reader, scope: read.scope, filters: read.filters, tag: read.start }, undefined, classes));
    const startRecords = db.select({ records: sql<number>`(pg_catalog.count(*))::pg_catalog.int4` }).from(memories)
        .where(and(...rule, recordConditions(db, { reader: read.reader, scope: read.scope, mentions: read.start }, classes).member));
    const cap = sql`${read.cap}::pg_catalog.int4`;
    const isKept = (clusterId: Column, memoryId: Column) => keptIn(kept, clusterId, memoryId);
    // Each step's frontier, the start's alone at the first, and its identities past the cap, by identity, each with the record cut after;
    // a column each CTE has is named with its CTE's name, which the other's of one name would make ambiguous.
    const levels = steps.map((s, at) => {
        const [degrees, ranked] = [(column: string) => sql`${s.degrees}.${sql.identifier(column)}`, (column: string) => sql`${s.ranked}.${sql.identifier(column)}`];
        return sql`pg_catalog.jsonb_build_object('from', ${at === 0 ? sql`1` : sql`(SELECT pg_catalog.count(*) FROM ${steps[at - 1]!.next})`},
            'cut', (SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('entity', ${degrees('via')}, 'records', ${degrees('degree')},
                'after', pg_catalog.jsonb_build_array(${ranked('cluster_id')}, ${ranked('memory_id')})${read.saidIn !== true ? sql`` : sql`,
                'saidIn', pg_catalog.jsonb_build_array(${ranked('document_id')}, ${ranked('document_version')}, ${ranked('tier3_ns')}, ${ranked('owner_kind')}, ${ranked('owner_id')},
                    (SELECT d.speaker FROM (${readableDocuments(db, read)}) AS d WHERE d.document_id = ${ranked('document_id')}))`}) ORDER BY ${degrees('via')})
                FROM ${s.degrees} JOIN ${s.ranked} ON ${ranked('via')} = ${degrees('via')} AND ${ranked('place')} = ${cap} WHERE ${degrees('degree')} > ${cap}))`;
    });
    const counts = db.$with('counts').as(db.select({
        levels: sql<TraversalLevel[]>`pg_catalog.jsonb_build_array(${sql.join(levels, sql`, `)})`.as('levels'),
        undated: sql<number>`(SELECT pg_catalog.count(*) FROM (${sql.join(steps.map((s) => sql`SELECT ${s.undated.clusterId}, ${s.undated.memoryId} FROM ${s.undated}`), sql` UNION `)})
            AS u (cluster_id, memory_id) WHERE NOT ${isKept(sql`u.cluster_id`, sql`u.memory_id`)})::pg_catalog.int4`.as('undated'),
        reached: sql<number>`(${sql.join(steps.map((s) => sql`(SELECT pg_catalog.count(*) FROM ${s.next})`), sql` + `)})::pg_catalog.int4`.as('reached'),
        forms: sql<TraversalForm[] | null>`(SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('tag', f.via, 'records', f.records, 'readHere', f.read_here) ORDER BY f.via)
            FROM (SELECT ${formsRanked.via} AS via, (pg_catalog.count(*))::pg_catalog.int4 AS records,
                (pg_catalog.count(*) FILTER (WHERE ${formsRanked.place} <= ${cap} AND ${isKept(formsRanked.clusterId, formsRanked.memoryId)}))::pg_catalog.int4 AS read_here
                FROM ${formsRanked} GROUP BY ${formsRanked.via}) AS f)`.as('forms'),
        // Where it keeps no record, the start's passages and records, which the reply names to read with "entity".
        places: sql<{ passages: number; records: number } | null>`(CASE WHEN EXISTS (SELECT 1 FROM ${kept}) THEN NULL ELSE pg_catalog.jsonb_build_object(
            'passages', (SELECT pg_catalog.count(*) FROM ${startPassages}), 'records', (${startRecords})) END)`.as('places'),
        standings: standingsBeside(db, read, read.standingsAt, kept).as('standings'),
        ...FIRST,
    }).from(sql`(SELECT 1) AS one`));
    const ctes = [...steps.flatMap((s) => s.ctes), forms.links, forms.classed, formsRanked, kept, numbered, startPassages, counts];
    const { rows, counts: tallies } = countedPage(await db.with(...withClasses(classes, ...ctes))
        .select({
            counts: fieldsOf(counts, ['levels', 'undated', 'reached', 'forms', 'places', 'standings', 'one'] as const),
            numbered: fieldsOf(numbered, ['level', ...KEPT_FIELDS, 'participants', 'participantsOfRecord', 'document', 'dayOrder', 'nth'] as const),
        }).from(counts)
        .fullJoin(numbered, eq(numbered.nth, counts.one)).where(classes?.held).orderBy(asc(numbered.level), asc(numbered.clusterId), asc(numbered.memoryId)));
    const { standings, ...counted } = tallies;
    const marks = marksBeside(standings, read.moved);
    return { rows: readableRows(rows, memoryReadFacts, read).map((row) => markedRow(row, marks, read)), counts: counted };
}

// ------------------------------------------------------------------------------------------------------------- the nearest records

/** The records the search for the nearest answers with: its best, never a complete set. */
export const RECORD_SEARCH_K = 12;

/** A search of the nearest records: a read, the question's vector and the embedding space it is in. */
type NearestRead = StoreRead & { readonly vector: readonly number[]; readonly embeddingModel: string };

/**
 * The nearest records' common table expressions: each Space's branch, the HNSW scan of its partition of core.record_vectors joined to
 * its records under the rule for that Space alone, and that Space's exact order where the scan gave fewer than K; then the K nearest of
 * every branch, by distance then key. The question's vector bound once, in an expression every branch reads.
 */
function nearestRecords(db: Executor, read: NearestRead) {
    const width = sql.raw(String(EMBEDDING_DIMENSIONS));
    const pgvector = sql.raw(PGVECTOR_SCHEMA);
    const k = sql.raw(String(RECORD_SEARCH_K));
    const asked = db.$with('question', { v: sql`v`.as('v') }).as(sql`SELECT ${`[${read.vector.join(',')}]`}::${pgvector}.halfvec(${width}) AS v`);
    const distance = sql<number>`(v.embedding::${pgvector}.halfvec(${width})) OPERATOR(${pgvector}.<=>) (SELECT q.v FROM ${asked} AS q)`;
    const branches = [...new Set(read.scope.clusterIds)].map((clusterId, at) => {
        const { partition } = recordVectorsOfSpace(spaceKeyOf(read.scope.projectId, clusterId));
        const vectors = sql`${sql.identifier('core')}.${sql.identifier(partition)} AS v`;
        const ofTheRecord = and(eq(memories.projectId, sql`v.project_id`), eq(memories.clusterId, sql`v.cluster_id`), eq(memories.memoryId, sql`v.memory_id`));
        const where = and(...readRuleConditions(MEMORY_READ_COLUMNS, read.reader, { projectId: read.scope.projectId, clusterIds: [clusterId] }, read.filters),
            isNotNull(memories.typeVersion), sql`v.embedding IS NOT NULL`, sql`v.embedding_model = ${read.embeddingModel}`);
        const index = db.$with(`nearest_index_${at}`).as(db.select({ clusterId: memories.clusterId, memoryId: memories.memoryId, d: distance.as('d') })
            .from(memories).innerJoin(vectors, ofTheRecord).where(where).orderBy(sql`d`).limit(RECORD_SEARCH_K));
        // The exact order: the distance plus zero, which no index orders, read only where the Space's scan gave fewer than K.
        const exact = db.$with(`nearest_exact_${at}`).as(db.select({ clusterId: memories.clusterId, memoryId: memories.memoryId, d: sql<number>`(${distance}) + 0`.as('d') })
            .from(memories).innerJoin(vectors, ofTheRecord).where(and(sql`(SELECT pg_catalog.count(*) FROM ${index}) < ${k}`, where))
            .orderBy(sql`d`, asc(memories.clusterId), asc(memories.memoryId)).limit(RECORD_SEARCH_K));
        const rows = sql`(SELECT cluster_id, memory_id, d FROM ${index} WHERE (SELECT pg_catalog.count(*) FROM ${index}) >= ${k})
            UNION ALL (SELECT cluster_id, memory_id, d FROM ${exact})`;
        return { ctes: [index, exact], rows };
    });
    const near = branches.length === 0
        ? sql`SELECT NULL::pg_catalog.text AS cluster_id, NULL::pg_catalog.text AS memory_id, NULL::pg_catalog.float8 AS d WHERE false`
        : sql.join(branches.map((branch) => branch.rows), sql` UNION ALL `);
    const nearest = db.$with('nearest', {
        clusterId: sql<string>`n_cluster_id`.as('n_cluster_id'), memoryId: sql<string>`n_memory_id`.as('n_memory_id'), d: sql<number>`n_d`.as('n_d'),
    }).as(sql`SELECT cluster_id AS n_cluster_id, memory_id AS n_memory_id, d AS n_d FROM (${near}) AS u ORDER BY d, cluster_id, memory_id LIMIT ${k}`);
    return { ctes: branches.length === 0 ? [] : [asked, ...branches.flatMap((branch) => branch.ctes)], nearest };
}

/**
 * The RECORD_SEARCH_K records of the catalog's types the reader may read nearest a vector in the embedding space named, by cosine
 * distance then key, in one statement: the K nearest of each Space's branch (nearestRecords), each decided again under the rule at the
 * join to its record's row, and by the kernel; each with its document's day and where it stands in its unit at the day (standingsOf), and,
 * where a model reads it (`moved`), what of it no longer holds.
 */
export async function searchRecords(db: Executor, read: NearestRead & HoldsAt & { readonly moved?: true }) {
    checkRead(read, [read.embeddingModel]);
    if (!Array.isArray(read.vector) || read.vector.length !== EMBEDDING_DIMENSIONS || !read.vector.every(Number.isFinite)) {
        throw new InvalidCandidateQuery(`a vector of ${EMBEDDING_DIMENSIONS} finite numbers`);
    }
    const { ctes, nearest } = nearestRecords(db, read);
    // Where each record found stands, under the reader's rule alone: the units of the records found, read once for them all.
    const at = { ...unfiltered(read), day: read.day, generation: read.generation };
    const found = and(inArray(memories.memoryId, sql`(SELECT n.n_memory_id FROM ${nearest} AS n)`), inArray(memories.clusterId, sql`(SELECT n.n_cluster_id FROM ${nearest} AS n)`))!;
    const marks = db.$with('marks', { marks: sql<Marks>`marks`.as('marks') }).as(sql`SELECT ${marksOf(db, at, found, keptIn(nearest, sql`s.space`, sql`s.record`))} AS marks`);
    const name = recordName(memories.clusterId, memories.memoryId);
    // Each record's document, under its own rule, for what the row says of its writing and its day; the day's order among the rows found.
    const rows = await db.with(...ctes, nearest, ...(read.moved === true ? [marks] : [])).select({
        ...recordColumns, distance: nearest.d, documentVersion: documents.version, ...documentWritten, dayOrder: dayOrderOver(documents.versionAt, documents.versionTicket),
        day: documents.statedDay, dayStated: documents.dayStated,
        standing: read.moved === true ? sql<Standing | null>`((SELECT k.marks FROM ${marks} AS k) -> 'standings' -> ${name})`
            : sql<Standing | null>`((${standingsOf(db, at, found)}) -> ${name})`,
        moved: (read.moved === true ? sql<Moved[] | null>`((SELECT k.marks FROM ${marks} AS k) -> 'moved' -> ${name})` : sql<Moved[] | null>`NULL::pg_catalog.jsonb`).as('moved'),
        versions: (read.moved === true ? sql<Marks['versions']>`((SELECT k.marks FROM ${marks} AS k) -> 'versions')` : sql<Marks['versions']>`NULL::pg_catalog.jsonb`).as('versions'),
        saidIn: (read.moved === true ? sql<Marks['saidIn']>`((SELECT k.marks FROM ${marks} AS k) -> 'saidIn')` : sql<Marks['saidIn']>`NULL::pg_catalog.jsonb`).as('said_in'),
        over: (read.moved === true ? sql<readonly SaidIn[] | null>`((SELECT k.marks FROM ${marks} AS k) -> 'over' -> ${name})` : sql<readonly SaidIn[] | null>`NULL::pg_catalog.jsonb`).as('over'),
    }).from(nearest)
        .innerJoin(memories, and(eq(memories.projectId, read.scope.projectId), eq(memories.clusterId, nearest.clusterId), eq(memories.memoryId, nearest.memoryId)))
        .leftJoin(documents, and(eq(documents.projectId, memories.projectId), eq(documents.documentId, memories.documentId),
            ...readRuleConditions(DOCUMENT_READ_COLUMNS, read.reader, read.scope, read.filters)))
        .where(and(...readRuleConditions(MEMORY_READ_COLUMNS, read.reader, read.scope, read.filters), isNotNull(memories.typeVersion), generationHeld(read)))
        .orderBy(asc(nearest.d), asc(nearest.clusterId), asc(nearest.memoryId));
    return readableRows(rows, memoryReadFacts, read).map(({ versions, saidIn, over, ...row }) => ({ ...row, ...markOf(row.standing, row.moved, { versions, saidIn }, over, read) }));
}

// ------------------------------------------------------------------------------------------------------------- an agent's reads

/** A wrap as a statement reads it, its purpose 2 in service or 4 retired, its bytes in hex (sealedIngestFacts.ts, WrapRow). */
type WrapColumns = readonly [2 | 4, string | null, number, string, string];

/** The Space's current epoch, a statement's column: null where the read's project holds no such Space. */
const currentEpochOf = (projectId: string, space: string) => sql<number | null>`(SELECT c.current_epoch FROM core.clusters AS c
    WHERE c.project_id = ${projectId}::pg_catalog.text AND c.cluster_id = ${space}::pg_catalog.text AND c.deleted_at IS NULL)`;

/** The wraps in service of a Space's epoch, one per kid, a statement's column (sealedIngestFacts.ts, carriedParts's epoch keys). */
const epochKeysOf = (projectId: string, space: string, epoch: SQL) => sql<WrapColumns[]>`(SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(w.purpose,
    w.cluster_id, w.counter, w.key_id, pg_catalog.encode(w.ciphertext, 'hex')) ORDER BY w.key_id), '[]'::pg_catalog.jsonb)
    FROM core.enclave_wraps AS w WHERE w.project_id = ${projectId}::pg_catalog.text AND w.scope = ${space}::pg_catalog.text AND w.purpose = 2 AND w.counter = ${epoch})`;

const CONTEXT_FIELDS = ['projectId', 'clusterId', 'documentId', 'ownerKind', 'ownerId', 'spacePublication', 'speaker', 'title', 'kind', 'documentPeriod', 'documentPeriodLabel',
    'stated', 'received', 'lastPage', 'version', 'briefNs'] as const;

/** A document that is no statement said, which an agent's first context lists: a remembered fact is found by the search. */
const unsaid = (source: SQLWrapper): SQL => sql`${source} IS DISTINCT FROM 'said'`;

/** A type's creators as the first context reads them: the write that created each version of it, by its namespace and its class. */
type CreatorColumns = readonly [kind: string, id: string | null, creatorClass: string];

/** A version of the catalog as the first context's list reads it. */
type VersionColumns = readonly [typeId: string, typeName: string, version: number, origin: string, state: string, typedWritesOnly: boolean, creatorClass: string | null, stamp: string];

/**
 * The columns of a version of the catalog its stamp reads: all but the ids of the write that created it, which the deletion of that writer's rows
 * clears; a deletion that strips it, a person's erasure that rewrites it and an administrator who sets its state or who fills its type each move some of them.
 */
const STAMPED = ['type_name', 'origin', 'state', 'typed_writes_only', 'created_by_class', 'description', 'fields', 'standard', 'unit_key', 'subject', 'succession', 'reference',
    'common_order', 'personal_values', 'period'] as const;

/** A version's stamp, its row named `of`: what the first context reads of it and a turn's write compares (maskedIngest.ts, turnHeadPart), one text. */
export const versionStamp = (of: string): SQL<string> => sql<string>`${sql.raw(`pg_catalog.md5(pg_catalog.jsonb_build_array(${STAMPED.map((column) => `${of}.${column}`).join(', ')})::pg_catalog.text)`)}`;

/**
 * An agent's first context, one statement: the documents the reader may read, none said (unsaid), the first CONTEXT_DOCUMENTS by id with their writers, titles, kinds, periods, last pages,
 * versions and briefs' writes, and how many; their lines and each type's records, counted, each type's newest fields, succession, subject, reference and common order; where it may list the
 * catalog (`lists`, listTypes' gate), the first CONTEXT_VERSIONS versions (listed, below) and how many the catalog holds, none where not; the catalog's names (catalogNames.ts); the seal.
 */
export async function readAgentContext(db: Executor, read: StoreRead & { readonly space: string; readonly lists: boolean }) {
    checkRead(read, [read.space]);
    const rule = [...readRuleConditions(DOCUMENT_READ_COLUMNS, read.reader, read.scope, read.filters), unsaid(documents.source)];
    const lastPage = db.select({ page: sql`pg_catalog.max(${passages.page})` }).from(passages)
        .where(and(eq(passages.projectId, documents.projectId), eq(passages.documentId, documents.documentId)));
    const page = db.$with('page').as(db.select({
        ...documentFactsAs,
        speaker: documents.speaker,
        title: sql<string | null>`(${documents.brief} ->> 'title')`.as('title'),
        kind: sql<string | null>`(${documents.brief} ->> 'kind')`.as('kind'),
        documentPeriod: sql<string | null>`${documents.documentPeriod}::pg_catalog.text`.as('document_period'),
        documentPeriodLabel: documents.documentPeriodLabel,
        stated: sql<string | null>`pg_catalog.to_char(CASE WHEN ${documents.dayStated} THEN ${documents.statedDay} END, 'YYYY-MM-DD')`.as('stated'),
        received: sql<string | null>`pg_catalog.to_char(CASE WHEN NOT ${documents.dayStated} THEN ${documents.statedDay} END, 'YYYY-MM-DD')`.as('received'),
        lastPage: sql<number | null>`(${lastPage})`.as('last_page'),
        version: documents.version,
        briefNs: documents.briefNs,
    }).from(documents).where(and(...rule)).orderBy(asc(documents.documentId)).limit(CONTEXT_DOCUMENTS));
    const numbered = db.$with('numbered').as(db.select({ ...fieldsOf(page, CONTEXT_FIELDS), nth: nthOf([page.documentId]) }).from(page));
    const count = sql<number>`(pg_catalog.count(*))::pg_catalog.int4`;
    const listed = db.select({ n: count }).from(documents).where(and(...rule));
    const lines = db.select({ n: count }).from(tableLines)
        .innerJoin(documents, and(eq(documents.projectId, tableLines.projectId), eq(documents.documentId, tableLines.documentId))).where(and(...rule));
    const ofType = db.$with('of_type').as(db.select({ type: sql<string>`${memories.memoryType}`.as('type'), n: count.as('n') }).from(memories)
        .where(and(...readRuleConditions(MEMORY_READ_COLUMNS, read.reader, read.scope, read.filters), isNotNull(memories.typeVersion))).groupBy(memories.memoryType));
    // Each type's name and newest version, beside the writes that created any of its versions: the name a first one's, the fields grown since.
    const newest = db.selectDistinctOn([recordTypes.typeName], {
        typeName: sql<string>`${recordTypes.typeName}`.as('type_name'), description: sql<string>`${recordTypes.description}`.as('description'), fields: sql`${recordTypes.fields}`.as('fields'),
        origin: sql<string>`${recordTypes.origin}`.as('origin'),
        creators: sql<CreatorColumns[] | null>`pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(${recordTypes.createdByKind}, ${recordTypes.createdBy}, ${recordTypes.createdByClass}))
            FILTER (WHERE ${recordTypes.createdByKind} IS NOT NULL) OVER (PARTITION BY ${recordTypes.typeName})`.as('creators'),
        // And the members its reads order by: its succession, its subject's fields, its reference, its common order.
        succession: sql<string>`${recordTypes.succession}`.as('succession'), subject: sql`${recordTypes.subject}`.as('subject'),
        reference: sql<string | null>`${recordTypes.reference}`.as('reference'), commonOrder: sql<boolean>`${recordTypes.commonOrder}`.as('common_order'),
    })
        .from(recordTypes).where(eq(recordTypes.projectId, read.scope.projectId)).orderBy(asc(recordTypes.typeName), desc(recordTypes.version));
    // The versions listed to a reader who may list the catalog, as its list gives each: its type's id, name and number, its origin, its state, whether typed
    // writes alone fill its type, the class of the write that created it and its stamp (versionStamp); of each type it reads a record of and of each no write created, in their
    // names' bytes' and numbers' order, which no host's collation changes, the first CONTEXT_VERSIONS; and how many it holds. None, and no read, for a reader who may not.
    const projectId = read.scope.projectId;
    const versions = read.lists ? sql<VersionColumns[]>`(SELECT coalesce(pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_array(v.type_id, v.type_name, v.version, v.origin, v.state, v.typed_writes_only, v.created_by_class, v.stamp) ORDER BY v.type_name COLLATE "C", v.version), '[]'::pg_catalog.jsonb)
        FROM (SELECT t.type_id, t.type_name, t.version, t.origin, t.state, t.typed_writes_only, t.created_by_class, ${versionStamp('t')} AS stamp FROM core.record_types t
            WHERE t.project_id = ${projectId} AND (t.type_name IN (SELECT c.type FROM ${ofType} c)
                OR t.type_name NOT IN (SELECT w.type_name FROM core.record_types w WHERE w.project_id = ${projectId} AND w.origin = 'auto'))
            ORDER BY t.type_name COLLATE "C", t.version LIMIT ${CONTEXT_VERSIONS}) AS v)` : sql<VersionColumns[]>`'[]'::pg_catalog.jsonb`;
    const versionsHeld = read.lists ? sql<number>`(SELECT pg_catalog.count(*)::pg_catalog.int4 FROM core.record_types t WHERE t.project_id = ${projectId})` : sql<number>`0`;
    const epoch = currentEpochOf(read.scope.projectId, read.space);
    const counts = db.$with('counts').as(db.select({
        documents: sql<number>`(${listed})`.as('documents'),
        lines: sql<number>`(${lines})`.as('lines'),
        records: sql<Record<string, number>>`(SELECT coalesce(pg_catalog.jsonb_object_agg(c.type, c.n), '{}'::pg_catalog.jsonb) FROM ${ofType} AS c)`.as('records'),
        types: sql<Array<[string, unknown, string, CreatorColumns[] | null, string, string, unknown, string | null, boolean]>>`(SELECT coalesce(pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_array(t.type_name, t.fields, t.description, t.creators, t.origin, t.succession, t.subject, t.reference, t.common_order) ORDER BY t.type_name),
            '[]'::pg_catalog.jsonb) FROM (${newest}) AS t)`.as('types'),
        versions: versions.as('versions'),
        versionsHeld: versionsHeld.as('versions_held'),
        currentEpoch: sql<number | null>`${epoch}`.as('current_epoch'),
        epochKeys: sql<WrapColumns[]>`${epochKeysOf(read.scope.projectId, read.space, epoch)}`.as('epoch_keys'),
        catalog: catalogColumn(db, read.scope.projectId).as('catalog'),
        ...FIRST,
    }).from(sql`(SELECT 1) AS one`));
    const { rows, counts: counted } = countedPage(await db.with(page, numbered, ofType, counts)
        .select({
            counts: fieldsOf(counts, ['documents', 'lines', 'records', 'types', 'versions', 'versionsHeld', 'currentEpoch', 'epochKeys', 'catalog', 'one'] as const),
            numbered: fieldsOf(numbered, [...CONTEXT_FIELDS, 'nth'] as const),
        }).from(counts).fullJoin(numbered, eq(numbered.nth, counts.one)).orderBy(asc(numbered.documentId)));
    const documentsRead = readableRows(rows, documentReadFacts, read);
    const types = counted.types.map(([typeName, fields, description, creators, origin, succession, subject, reference, commonOrder]) => ({
        typeName, description, fields, origin, succession, subject, reference, commonOrder, records: counted.records[typeName] ?? 0,
        creators: (creators ?? []).map(([createdByKind, createdBy, createdByClass]) => ({ createdByKind, createdBy, createdByClass })),
    }));
    const listedVersions = counted.versions.map(([typeId, typeName, version, origin, state, typedWritesOnly, createdByClass, stamp]) => ({ typeId, typeName, version, origin, state, typedWritesOnly, createdByClass, stamp }));
    return {
        documents: documentsRead, documentsTotal: counted.documents, lines: counted.lines, types, versions: listedVersions, versionsTotal: counted.versionsHeld,
        sealing: { currentEpoch: counted.currentEpoch, epochKeys: counted.epochKeys.map(wrapOf) },
        catalog: catalogOf(counted.catalog) ?? [],
    };
}

/** A wrap as the channel carries it, its bytes in base64url (sealedIngestFacts.ts, carried). */
const wrapOf = ([purpose, space, counter, kid, hex]: WrapColumns) => ({ purpose, space, counter, kid, blob: Buffer.from(hex, 'hex').toString('base64url') });

/** The rows an agent was shown that its search's source is read of: passages, the lines of a table (its passage), briefs, records. */
export type SourceAsked = {
    readonly passages: ReadonlyArray<{ readonly documentId: string; readonly ordinal: number }>;
    readonly lines: ReadonlyArray<{ readonly documentId: string; readonly tableNo: number; readonly lineNo: number }>;
    readonly briefs: readonly string[];
    readonly records: ReadonlyArray<{ readonly clusterId: string; readonly memoryId: string }>;
};

type SourcePassageRow = {
    project_id: string; cluster_id: string; document_id: string; owner_kind: string; owner_id: string; space_publication: unknown;
    ordinal: number; page: number; text: string; tier3_ns: string | null; entries: string[] | null;
};
type SourceBriefRow = Omit<SourcePassageRow, 'ordinal' | 'page' | 'text' | 'tier3_ns'> & { brief: unknown; brief_ns: string | null; brief_sources: string[] | null };
type SourceRecordRow = {
    project_id: string; cluster_id: string; memory_id: string; owner_kind: string; owner_id: string; deleted_at: string | null;
    deletion_claim: string | null; space_publication: unknown; statement: string | null; fields: unknown; tier3_ns: string | null; tier3_sources: string[] | null;
    entries: string[] | null; record_mac: string | null; type_id: string | null; type_version: number | null;
};

/** A passage's unit's entries, counted and not, its page's; a brief's, its document's page 0: what vouches for a source's text (SourceMacs). */
export function pageUnitEntries(db: Executor) {
    return db.select({ entries: sql`${vocabularyUnits.entries} || ${vocabularyUnits.uncounted}` }).from(vocabularyUnits)
        .where(and(eq(vocabularyUnits.projectId, passages.projectId), eq(vocabularyUnits.documentId, passages.documentId), eq(vocabularyUnits.page, passages.page)));
}
export function briefUnitEntries(db: Executor) {
    return db.select({ entries: sql`${vocabularyUnits.entries} || ${vocabularyUnits.uncounted}` }).from(vocabularyUnits)
        .where(and(eq(vocabularyUnits.projectId, documents.projectId), eq(vocabularyUnits.documentId, documents.documentId), eq(vocabularyUnits.page, 0)));
}
/** A brief's sources, the writes its derived write names (core.tier3_namespaces). */
export function briefSourcesOf(db: Executor) {
    return db.select({ sources: tier3Namespaces.sources }).from(tier3Namespaces)
        .where(and(eq(tier3Namespaces.projectId, documents.projectId), eq(tier3Namespaces.ns, documents.briefNs)));
}

/**
 * The source texts of the rows a request's replies showed (answer/source.ts), in one statement under the rule, each decided again by the
 * kernel: the passages' (a table's line as its table's passage), the briefs, the records' statements and fields, each with its unit's
 * entries, counted and not, its write's namespace, and a brief's or record's sources, the writes whose dictionaries readNamedWrites reads.
 */
export async function readSearchSource(db: Executor, read: StoreRead & SourceAsked) {
    checkRead(read, [...read.passages.flatMap((p) => [p?.documentId]), ...read.lines.flatMap((l) => [l?.documentId]), ...read.briefs,
        ...read.records.flatMap((r) => [r?.clusterId, r?.memoryId])]);
    checkNumbers([...read.passages.map((p) => p.ordinal), ...read.lines.flatMap((l) => [l.tableNo, l.lineNo])], 'places');
    const ofDocument = and(eq(documents.projectId, passages.projectId), eq(documents.documentId, passages.documentId));
    // The lines asked, each with its table's passage, which the passages below read under the rule.
    const askedLines = db.$with('asked_lines').as(db.select({
        documentId: sql<string>`${tableLines.documentId}`.as('document_id'), tableNo: sql<number>`${tableLines.tableNo}`.as('table_no'),
        lineNo: sql<number>`${tableLines.lineNo}`.as('line_no'), ordinal: sql<number>`${tableLines.ordinal}`.as('ordinal'),
    }).from(tableLines).where(and(eq(tableLines.projectId, read.scope.projectId), sql`(${tableLines.documentId}, ${tableLines.tableNo}, ${tableLines.lineNo}) IN (SELECT * FROM unnest(
            ${sql.param(read.lines.map((l) => l.documentId))}::pg_catalog.text[], ${sql.param(read.lines.map((l) => l.tableNo))}::pg_catalog.int4[],
            ${sql.param(read.lines.map((l) => l.lineNo))}::pg_catalog.int4[]))`)));
    // Each text's unit, its entries counted and not: a passage's page's, a brief's page 0, a record's own.
    const pageUnit = pageUnitEntries(db);
    const briefUnit = briefUnitEntries(db);
    const recordUnit = db.select({ entries: sql`${vocabularyUnits.entries} || ${vocabularyUnits.uncounted}` }).from(vocabularyUnits)
        .where(and(eq(vocabularyUnits.projectId, memories.projectId), eq(vocabularyUnits.clusterId, memories.clusterId), eq(vocabularyUnits.memoryId, memories.memoryId)));
    const shownPassages = db.$with('shown_passages').as(db.select({
        ...documentFactsAs,
        ordinal: passages.ordinal,
        page: passages.page,
        text: passages.text,
        tier3Ns: sql<string | null>`${passages.tier3Ns}`.as('tier3_ns'),
        entries: sql<string[] | null>`(${pageUnit})`.as('entries'),
    }).from(passages).innerJoin(documents, ofDocument).where(and(...readRuleConditions(DOCUMENT_READ_COLUMNS, read.reader, read.scope, read.filters), or(
        sql`(${passages.documentId}, ${passages.ordinal}) IN (SELECT * FROM unnest(${sql.param(read.passages.map((p) => p.documentId))}::pg_catalog.text[],
            ${sql.param(read.passages.map((p) => p.ordinal))}::pg_catalog.int4[]))`,
        sql`(${passages.documentId}, ${passages.ordinal}) IN (SELECT a.document_id, a.ordinal FROM ${askedLines} AS a)`))));
    const shownBriefs = db.$with('shown_briefs').as(db.select({
        ...documentFactsAs,
        brief: sql`${documents.brief}`.as('brief'),
        briefNs: sql<string | null>`${documents.briefNs}`.as('brief_ns'),
        briefSources: sql<string[] | null>`(${briefSourcesOf(db)})`.as('brief_sources'),
        entries: sql<string[] | null>`(${briefUnit})`.as('entries'),
    }).from(documents).where(and(...readRuleConditions(DOCUMENT_READ_COLUMNS, read.reader, read.scope, read.filters), anyOf(documents.documentId, read.briefs), isNotNull(documents.brief))));
    const shownRecords = db.$with('shown_records').as(db.select({
        ...memoryFactsAs,
        statement: sql<string | null>`${memories.content}`.as('statement'),
        fields: jsonbAsStored(memories.extractedFields).as('fields'),
        recordMac: sql<string | null>`${memories.recordMac}`.as('record_mac'),
        typeId: sql<string | null>`${memories.typeId}`.as('type_id'),
        typeVersion: sql<number | null>`${memories.typeVersion}`.as('type_version'),
        tier3Ns: sql<string | null>`${memories.tier3Ns}`.as('tier3_ns'),
        tier3Sources: sql<string[] | null>`(SELECT t.sources FROM core.tier3_namespaces AS t WHERE t.project_id = ${memories.projectId} AND t.ns = ${memories.tier3Ns})`.as('tier3_sources'),
        entries: sql<string[] | null>`(${recordUnit})`.as('entries'),
    }).from(memories).where(and(...readRuleConditions(MEMORY_READ_COLUMNS, read.reader, read.scope, read.filters), isNotNull(memories.typeVersion),
        recordIn(memories.clusterId, memories.memoryId, read.records))));
    const [row] = await db.with(askedLines, shownPassages, shownBriefs, shownRecords).select({
        passages: sql<SourcePassageRow[]>`(SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(p) ORDER BY p.document_id, p.ordinal), '[]'::pg_catalog.jsonb) FROM ${shownPassages} AS p)`,
        lines: sql<Array<[string, number, number, number]>>`(SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(a.document_id, a.table_no, a.line_no, a.ordinal)
            ORDER BY a.document_id, a.table_no, a.line_no), '[]'::pg_catalog.jsonb) FROM ${askedLines} AS a
            WHERE (a.document_id, a.ordinal) IN (SELECT p.document_id, p.ordinal FROM ${shownPassages} AS p))`,
        briefs: sql<SourceBriefRow[]>`(SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(b) ORDER BY b.document_id), '[]'::pg_catalog.jsonb) FROM ${shownBriefs} AS b)`,
        records: sql<SourceRecordRow[]>`(SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(r) ORDER BY r.cluster_id, r.memory_id), '[]'::pg_catalog.jsonb) FROM ${shownRecords} AS r)`,
    }).from(sql`(SELECT 1) AS one`);
    const documentFactsOf = (r: SourcePassageRow | SourceBriefRow) => documentReadFacts({ projectId: r.project_id, clusterId: r.cluster_id, documentId: r.document_id,
        ownerKind: r.owner_kind, ownerId: r.owner_id, spacePublication: r.space_publication });
    const recordFactsOf = (r: SourceRecordRow) => memoryReadFacts({ projectId: r.project_id, clusterId: r.cluster_id, memoryId: r.memory_id,
        ownerKind: r.owner_kind, ownerId: r.owner_id, deletedAt: r.deleted_at === null ? null : new Date(r.deleted_at), deletionClaim: r.deletion_claim,
        spacePublication: r.space_publication });
    return {
        passages: readableRows(row!.passages, documentFactsOf, read).map((p) => ({ documentId: p.document_id, ordinal: p.ordinal, page: p.page, text: p.text,
            namespace: p.tier3_ns, entries: p.entries ?? [], clear: inClearFor(p, read) })),
        // Each line asked of a passage read: its table's passage, by its place.
        lines: row!.lines.map(([documentId, tableNo, lineNo, ordinal]) => ({ documentId, tableNo, lineNo, ordinal })),
        briefs: readableRows(row!.briefs, documentFactsOf, read).map((b) => ({ documentId: b.document_id, brief: b.brief, namespace: b.brief_ns, named: b.brief_sources ?? [],
            entries: b.entries ?? [], clear: inClearFor(b, read) })),
        records: readableRows(row!.records, recordFactsOf, read).map((r) => ({ clusterId: r.cluster_id, memoryId: r.memory_id, statement: r.statement, fields: r.fields,
            namespace: r.tier3_ns, named: r.tier3_sources ?? [], entries: r.entries ?? [], clear: inClearFor(r, read), recordMac: r.record_mac,
            version: r.type_id === null || r.type_version === null ? null : `${r.type_id}@${r.type_version}` })),
    };
}
