// The search's tools: what an agent calls at a step, typed functions of the core with no route of their own, each handed the read its
// caller's gate admitted and reading the stores through storeReads.ts alone. Each returns data, never an answer: the records of a type or
// the lines of every table, an identity's places, the graph around it, a unit's statements, a page of a document, the records nearest a
// question. Each reads its call whole first: a key it does not read, a day that does not exist, a filter of two readings or of no text, a
// document the reader may not read, a cursor no key holds, refused by its key -- a value by its place -- before any row is read. A reply,
// its lists and its envelope, holds within REPLY_CHARACTERS as it is written: a page the rows that fit, the row that would pass them the
// first of the next, and where that starts; a row no reply holds alone comes in parts, the cursor naming where its text resumes; a list of
// context shows what fits and counts the rest. `complete` is said of a set read whole, its rows and its count of one statement, and of no
// set a reader would have to cut. A period's open end reads to the caller's today. A read that names no complete set says so.
import { createHash } from 'node:crypto';
import type { Executor } from '../../../../packages/db/src/index.ts';
import { oneWriting, parseTags } from '../../../../packages/gbtag/src/index.ts';
import { LINES_TYPE, LINE_FILTERS, TYPE_ID, type ToolCatalog } from '../../../../packages/masker-wire/src/index.ts';
import { TOOL_REFUSALS, atPlace, type ToolRefusalCode } from '../../../../packages/surface/src/index.ts';
import { holdsUnstorableCharacter } from '../ingest/contract.ts';
import {
    RECORD_SEARCH_K, SAID_BY_SHOWN, TRAVERSAL_STEPS_MOST, dayAt, readCountedPassages, readCountedRecords, readCountedTableLines, readDocuments, readUnitHistory,
    readNamePairs, readPassagePlaces, readPassages, readRecordPlaces, readRoles, readTableLines, readTraversal, readTypes, readUnitPage, readWrittenAsOne, WALK_US_MOST,
    searchRecords, type Front, type FrontList, type HistoryStatement, type SaidAsked, type SaidIn, type Standing, type UnitStored,
    type CellCondition, type LineFilter, type LineKey, type Page, type PassageKey, type Period, type RecordFilter, type RecordKey,
    type ClassRead,
    type NotReadWhole,
    type StoreRead,
} from '../repositories/storeReads.ts';
import { CLASS_IDENTITIES_MOST } from '../repositories/identityGenerations.ts';
import { ERASURE_KEY, IDENTITY_TAG } from '../schema/columns.ts';
import { creatorOf, dayBefore, dayOf, saidInOf, writtenForModel, writtenOf, type DayFacts, type Fragment, type Writer, type WrittenFacts } from './written.ts';
import { STATE_ITSELF, markedVersions, noLongerHolds, recordFragments, withRoom, type NoLongerHolds } from './rows.ts';

/** The characters a reply holds at most, weighed as written: its JSON text. */
export const REPLY_CHARACTERS = 12_000;
/** The rows a page of records, of table lines, of an identity's records or passages, and of candidates reads at most. */
export const RECORDS_PAGE = 25;
export const LINES_PAGE = 60;
export const PASSAGES_PAGE = 10;
/** The participants a record shows, the others counted. */
export const PARTICIPANTS_SHOWN = 12;
/** The records of one identity a step of the graph follows, after its roles and its period; the steps a graph takes at most. */
export const GRAPH_CAP = 60;
export const GRAPH_DEPTH_MOST = TRAVERSAL_STEPS_MOST;
/** The records the search for the nearest answers with. */
export const RECORD_SEARCH_BEST = RECORD_SEARCH_K;
/** What a reply shows of a list it counts whole: documents, candidates likely the same and weak, forms written as one. */
const PLACES_SHOWN = 20;
const STRONG_SHOWN = 8;
const WEAK_SHOWN = 4;
const FORMS_SHOWN = 8;
/** The identities cut a graph reply lists, each with the record cut after; the rest counted. */
const CUT_SHOWN = 10;
/** The catalog's types a refusal of a type it does not hold names, within a reply's characters; the rest counted. */
const TYPES_NAMED = 200;
/** The rows a tool reads of a store at once where it reads every row of what it asks. */
const WHOLE = 1_000;
/** The bounds of a key's number, an int4 as the columns that hold it. */
const INT4_LEAST = -2_147_483_648;
const INT4_MOST = 2_147_483_647;

// ------------------------------------------------------------------------------------------------------------- replies

/** A record by its Space and its id: a record's id is one within its Space. */
export type Id = readonly [space: string, record: string];
/** A period as a row states it: its first and last day, either open, and how the row names it. */
export type Span = { readonly from: string | null; readonly to: string | null; readonly label: string | null };
export type ParticipantShown = { readonly tag: string; readonly role: string; readonly period?: Span };
/** A call refused, in words a model reads: what the product's own agent reads of a refusal, and no more. */
export type ToolError = { readonly error: string };
/** The same at an opened tool's door (ToolOptions, opened): beside its words, for a program, its code and its next step (packages/surface, TOOL_REFUSALS). */
export type OpenedToolError = ToolError & { readonly code: ToolRefusalCode; readonly nextStep: string };
/** Where the next call starts, as a reply gives it: a row's key, or, inside a row given in parts, its key, where its text resumes and a digest. */
export type Cursor = readonly (string | number)[];
/**
 * A part of a row no reply holds whole: the row's text as written, its JSON, from `from`, of `characters` in all, the parts joined in order
 * (`row`, its key); `restarted` where the row changed since the part before, its parts given again from the first.
 */
export type RowPart = { readonly row: Cursor; readonly from: number; readonly characters: number; readonly text: string; readonly restarted?: true };
/**
 * What a row says of its writing (written.ts): a client's members, its day or on its reader's own row its instant, its place in the day, the
 * source, the speaker, the mark of its own, an agent's app, a host, the version; or, to the model, one label.
 */
export type RowWriting = {
    readonly written_at: string | null; readonly order: number | null; readonly source: string | null; readonly speaker: string | null; readonly mine: boolean;
    readonly app: string | null; readonly host: string | null; readonly version: number | null;
} | { readonly written: string };
/**
 * A unit's value in front, as a records row shows it: the value, the day its latest statement was stated, whether that day is stated or only
 * a bound (a receipt), and who said it -- the records stating it, the newest first, each with its writing --, the rest counted.
 */
export type FrontShown = { readonly value: string; readonly day: string | null; readonly day_is: 'stated' | 'bound';
    readonly said_by: ReadonlyArray<{ readonly id: Id } & Partial<RowWriting>>; readonly said_by_total?: number };
/** A list behind a unit's front: how many statements it holds, and its newest three. */
export type ListShown = { readonly count: number; readonly newest: Id[] };
/** A value that held in the window `held_in` asks, as its statements write it, and a stretch of days of the window it held, the last inclusive. */
export type HeldShown = { readonly value: string; readonly from: string; readonly to: string };
/**
 * A unit, one row: what it is about (its key's words), its front field by field -- one value, or several standing beside each other, the
 * latest stated first --, what held in a window asked, what ended, and the lists behind it; an occurrence's status and count; the day its
 * front next changes.
 */
export type UnitRow = {
    readonly unit: unknown; readonly front: Readonly<Record<string, FrontShown[]>>; readonly undecided?: string[]; readonly not_compared?: string[];
    readonly since?: Readonly<Record<string, string>>; readonly attested_until?: Readonly<Record<string, string>>;
    readonly held_in?: Readonly<Record<string, HeldShown[]>>;
    readonly ended?: ReadonlyArray<{ readonly fields: string[]; readonly day: string | null; readonly undecided?: true }>;
    readonly occurrence?: { readonly status: string; readonly day: string | null; readonly count: readonly [number, number]; readonly challenged?: true;
        readonly said_by: ReadonlyArray<{ readonly id: Id } & Partial<RowWriting>>; readonly said_by_total?: number };
    readonly sources: number; readonly next_change: string | null;
    readonly challenged?: ListShown; readonly earlier?: ListShown; readonly corrected?: ListShown; readonly proposed?: ListShown;
    readonly planned?: ListShown; readonly unplaced?: ListShown;
};
/**
 * The documents within a read's reach that were read only in part for their records, or not at all since a type proposed for them was refused (storeReads.ts,
 * NotReadWhole): how many, the sections they have, those nothing was read of and those read in part, and, where the reply has room to name them, the first
 * of them, those with the most of their sections left first; or, of very many, how many they are at the least.
 */
export type NotReadWholeShown = { readonly documents: number; readonly sections: number; readonly unread: number; readonly in_part: number; readonly first?: readonly string[] }
    | { readonly documents: number; readonly at_least: true };
export type RecordsReply = {
    readonly type: string; readonly total?: number; readonly returned: number; readonly complete: boolean; readonly next_cursor?: Cursor;
    readonly day: string; readonly held_in?: Period; readonly reread?: string;
    readonly undated?: number; readonly no_document_day?: number; readonly no_role_period?: number; readonly period_note?: string;
    readonly mentioned_only?: number; readonly mention_note?: string;
    readonly roles_written?: Array<{ readonly role: string; readonly records: number }>; readonly roles_total?: number; readonly roles_note?: string;
    readonly table_lines_no_record_holds?: Array<{ readonly document: string; readonly lines: number; readonly held: number }>; readonly lines_note?: string;
    readonly key_note?: string;
    readonly documents_not_read_whole?: NotReadWholeShown; readonly unread_note?: string;
    readonly empty?: string; readonly rows: UnitRow[]; readonly part?: RowPart; readonly part_note?: string; readonly part_gone?: Cursor; readonly gone_note?: string;
};
export type TableLinesReply = {
    readonly type: 'table_line'; readonly total: number; readonly returned: number; readonly complete: boolean; readonly next_cursor?: Cursor;
    /** Each table its lines are of, with its first line and its document's writing, which every line of it shares: carried once a table. */
    readonly tables: Array<{ readonly document: string; readonly table: number; readonly first_line: string[] | null } & RowWriting>;
    readonly rows: Array<{ readonly document: string; readonly table: number; readonly line: number; readonly page: number; readonly cells: string[] }>;
    readonly tables_with_no_such_column?: number; readonly their_first_lines?: string[][]; readonly columns_note?: string;
    readonly lines_of_another_shape?: number; readonly shape_note?: string; readonly empty?: string; readonly part?: RowPart; readonly part_note?: string;
    readonly part_gone?: Cursor; readonly gone_note?: string;
};
export type PageReply = {
    readonly document: string; readonly page: number; readonly last_page: number | null; readonly complete: boolean; readonly next_cursor?: Cursor;
    readonly passages: Array<{ readonly passage: number; readonly text?: string; readonly table?: number; readonly lines?: string[] }>;
    readonly part?: RowPart; readonly part_note?: string; readonly part_gone?: Cursor; readonly gone_note?: string;
} & RowWriting;
export type Candidate = { readonly tag: string; readonly shares: string; readonly passages: number; readonly records: number };
export type Form = { readonly tag: string; readonly passages: number; readonly records: number } | { readonly word: string };
export type EntityReply = {
    readonly tag: string; readonly found: boolean; readonly places: Array<{ readonly document: string; readonly passages: number; readonly records: number }>;
    readonly places_total: number; readonly roles: Array<{ readonly role: string; readonly records: number }>; readonly roles_total: number;
    readonly written_as_one_with?: Form[]; readonly written_as_one_with_total?: number;
    readonly likely_same_entity?: Candidate[]; readonly likely_same_entity_total?: number;
    readonly shares_one_word?: Candidate[]; readonly shares_one_word_total?: number; readonly more_candidates?: string;
    readonly empty?: string; readonly note: string;
};
/** Every one of an identity's records, passages or candidates, a page at a time: `rows` under the list's own name. */
type EntityList<L extends string, Row> = {
    readonly tag: string; readonly list: L; readonly total: number; readonly returned: number; readonly complete: boolean; readonly next_cursor?: Cursor;
    readonly part?: RowPart; readonly part_note?: string; readonly part_gone?: Cursor; readonly gone_note?: string;
} & { readonly [M in L]: Row[] };
export type EntityListReply =
    | EntityList<'records', { readonly id: Id; readonly document: string | null; readonly type: string | null; readonly roles: readonly string[]; readonly statement: string | null } & StandingShown & RowWriting>
    | EntityList<'passages', { readonly document: string; readonly passage: number; readonly page: number; readonly text: string } & RowWriting>
    | EntityList<'candidates', { readonly tag: string; readonly shares: string; readonly sign: string }>;
export type Edge = {
    readonly record: Id; readonly document: string | null; readonly type: string | null; readonly statement: string | null;
    readonly event_period: Span | null; readonly participants: ParticipantShown[]; readonly participants_more?: number; readonly via: string[];
} & StandingShown & RowWriting;
export type GraphReply = {
    readonly start: string; readonly depth: number; readonly complete: boolean; readonly complete_scope: string;
    readonly hops: Array<{ readonly depth: number; readonly from: number; readonly records: number; readonly shown: Edge[]; readonly not_shown?: number }>;
    readonly cut_at?: Array<{ readonly entity: string; readonly records: number; readonly after: Id }>; readonly cut_at_more?: number; readonly cut_note?: string;
    readonly undated?: number; readonly undated_note?: string;
    readonly roles_apply_to?: string; readonly roles_held_by_the_entity_reached_through?: { readonly records: number; readonly of: number };
    readonly written_as_one_with?: Array<{ readonly tag: string; readonly records: number; readonly read_here: number } | { readonly word: string }>;
    readonly written_as_one_note?: string; readonly no_relation?: string; readonly entities_reached: number; readonly how_to_read_the_rest?: string;
};
/**
 * A statement of a unit, a row of its history: what it says, its day -- its source's, or a receipt's or a period's, which only bounds it --,
 * where it stands in the unit at the reply's day, the days it held a value there, the last inclusive, and what closed it.
 */
export type HistoryRow = {
    readonly id: Id; readonly document: string | null; readonly statement: string | null; readonly event_period: Span | null; readonly day: string;
    readonly day_is: 'stated' | 'bound'; readonly standing: string | null; readonly held?: { readonly from: string | null; readonly to: string | null };
    readonly closed_by?: { readonly record: Id | null; readonly document: string | null; readonly day: string | null };
} & BesideShown & RowWriting;
export type HistoryReply = {
    readonly unit: unknown; readonly day: string; readonly total: number; readonly returned: number; readonly complete: boolean; readonly next_cursor?: Cursor;
    readonly unit_changed?: true; readonly changed_note?: string; readonly rows: HistoryRow[];
    readonly part?: RowPart; readonly part_note?: string; readonly part_gone?: Cursor; readonly gone_note?: string;
};
/**
 * Where a record found stands in its unit at the day (storeReads.ts, standingsOf): front, challenged, earlier, corrected, proposed, planned,
 * unplaced, or proof -- a statement that states no value --; none for a record of no type; and, behind, the statement that closed it. To the
 * model alone, what of it no longer holds (rows.ts, noLongerHolds): a record stands in front while one of its fields does.
 */
export type RecordMark = { readonly standing: string | null; readonly closed_by?: { readonly document: string; readonly record: string | null; readonly day: string } } & BesideShown & NoLongerHolds;
/** Where a record of a list or of a path stands in its unit, what stands beside it there, and, to the model alone, what of it no longer holds; a record of no type stands in none. */
export type StandingShown = { readonly standing?: string } & BesideShown & NoLongerHolds;
/**
 * What stands beside a record or a row in its unit, by why (storeReads.ts, BesideEntry): its unit's other values in front, an end no source
 * orders against it (undecided, no value), a challenge.
 */
export type BesideShown = { readonly [why in 'undecided' | 'not_compared' | 'challenged' | 'challenges']?: ReadonlyArray<{ readonly field: string | null;
    readonly value: string | null; readonly document: string; readonly record?: Id; readonly day: string | null }> };
export type RecordSearchReply = {
    readonly best: number; readonly returned: number; readonly complete: false; readonly note: string; readonly not_shown?: number;
    readonly records: Array<{ readonly id: Id; readonly document: string | null; readonly type: string | null; readonly statement: string | null;
        readonly fields: unknown; readonly event_period: Span | null; readonly distance: number; readonly day: string | null; readonly day_is: 'stated' | 'bound' | null }
        & RecordMark & RowWriting>;
};

/** A tool's call, as the model wrote it. */
export type ToolCall = Readonly<Record<string, unknown>>;
/**
 * The set a read reads: the read's name and every condition its call's parser hands the store, as given, the page asked for aside. Two
 * reads of the same conditions read the same rows; the answer's ledger keys a set by them (services/core/src/answer/reads.ts).
 */
export type ReadSet = { readonly read: string; readonly conditions: Readonly<Record<string, unknown>> };
/**
 * What a tool reads beside its call: the clock, epoch milliseconds, `Date.now` unless given, and the day it reads at, an answer's request's,
 * else the clock's; who is told of the set a read hands the store, before the store reads it: a call refused after reads nothing; and, once the
 * reply is written, of each fragment it shows, by where its words are written, which says who wrote them (written.ts, Fragment): what is cut to the reply's
 * room is not told; a row given in parts is told by its first part, and with what of it no longer holds, a line left to its field's name too. And then, apart,
 * of the version of each document whose passages or lines the reply shows, or a statement of which says that a value of a record it shows no longer holds,
 * stands beside it, closed it, or ended a unit it shows or is to: the versions a turn's fact replaces at and a turn asked again reads by (http/turnRoute.ts),
 * fewer than those a reply's words come from.
 */
export type ToolOptions = {
    readonly now?: () => number;
    /** The day an answer's request reads at, in UTC, taken once (answer/tools.ts): its tools read no other, whatever the clock reads by then. */
    readonly day?: string;
    readonly onRead?: (set: ReadSet) => void;
    readonly onVersions?: (versions: ReadonlyArray<readonly [documentId: string, version: number]>) => void;
    readonly onShown?: (fragments: readonly Fragment[]) => void;
    /** The agent's: each row's writing as the model reads it, one label, which names no app, client or instant. */
    readonly forModel?: true;
    /** An opened tool's route asks: a refusal says its code and its next step beside its words, which the agent's own reads alone. */
    readonly opened?: true;
    /** What a filter of what holds may spend on a page's fronts: WALK_US_MOST unless the call gives a smaller bound, a walk of few units a page. */
    readonly walkMost?: number;
};

/** A row's writing as a reply carries it, the client's members or the model's label, written into the row so that its parts hold it too. */
function writingOf(facts: WrittenFacts, options: ToolOptions): RowWriting {
    if (options.forModel === true) return { written: writtenForModel(facts) };
    const w = writtenOf(facts);
    return { written_at: w.writtenAt, order: w.order, source: w.source, speaker: w.speaker, mine: w.mine, app: w.app, host: w.host, version: w.version };
}

/** Whether a read reads where the words it gives come from: where its reply is told of, by its fragments or by its versions, a model's; a client's reads none of it. */
const saidFor = (options: ToolOptions): SaidAsked => (options.onShown === undefined && options.onVersions === undefined ? {} : { saidIn: true });
/** A passage or a line, or a passage's words read for a pair or a form, as a reply that shows it tells where it is written. */
const passageSaidIn = (row: Parameters<typeof saidInOf>[0] & { readonly write: string | null }): SaidIn => saidInOf(row, row.write);

/** Whether a list of records says what of each no longer holds: to a model alone; a client's rows say none of it, and nothing is read for it. */
const movedFor = (options: ToolOptions): { readonly moved?: true } => (options.forModel === true ? { moved: true } : {});
/** A record's writer: its namespace, and its document's declared speaker; none where its document is no row the reader reads. */
const recordWriter = (row: { readonly ownerKind: string; readonly ownerId: string; readonly document: { readonly speaker: string | null } | null }): Writer => ({
    ownerKind: row.ownerKind, ownerId: row.ownerId, speaker: row.document?.speaker ?? null,
});

/** A record's writing: its document's version, beside it in its row, under the document's rule; none where the reader reads no such row. */
function recordWriting(row: { readonly ownerKind: string; readonly ownerId: string; readonly mine: boolean; readonly dayOrder: number | null;
    readonly document: { readonly version: number; readonly versionAt: string | null; readonly speaker: string | null; readonly source: string | null;
        readonly host: string | null } | null }, options: ToolOptions): RowWriting {
    const d = row.document;
    return writingOf({
        versionAt: d?.versionAt ?? null, dayOrder: row.dayOrder, speaker: d?.speaker ?? null, source: d?.source ?? null,
        host: d?.host ?? null, ownerKind: row.ownerKind, ownerId: row.ownerId, version: d?.version ?? null, mine: row.mine,
    }, options);
}
/** A row's day as a tool's reply shows it (written.ts, dayOf): the day its document states, or its receipt's, a bound. */
const dayShown = (facts: DayFacts) => { const { day, dayIs } = dayOf(facts); return { day, day_is: dayIs }; };

/**
 * What stands beside a record in its unit (storeReads.ts, BesideEntry), by why as a search's row says it: the field, the value as stored --
 * none for an end --, the document and record, the day.
 */
function besideMembers(standing: Standing | null): BesideShown {
    const grouped: { -readonly [why in keyof BesideShown]: Array<NonNullable<BesideShown[why]>[number]> } = {};
    for (const [why, field, value, space, record, document, day] of standing?.[7] ?? []) {
        (grouped[why] ??= []).push({ field: field === '' ? STATE_ITSELF : field, value, document, ...(space === null || record === null ? {} : { record: [space, record] }), day });
    }
    return grouped;
}

/** A record's mark: where it stands in its unit, the statement that closed it where one did, and what stands beside it. */
function markOf(standing: Standing | null): RecordMark {
    if (standing === null) return { standing: null };
    const [mark, , , byDocument, byRecord, byDay] = standing;
    return { standing: mark, ...(byDocument === null || byDay === null ? {} : { closed_by: { document: byDocument, record: byRecord, day: byDay } }), ...besideMembers(standing) };
}

/** The caller's today: its request's day, else its clock's in UTC; the last day a period stated with no last day holds, and the day what holds is read on. */
export const todayOf = (options: Pick<ToolOptions, 'now' | 'day'>): string => options.day ?? dayAt((options.now ?? Date.now)());
/** Where a record a list shows stands in its unit at the caller's today, and what stands beside it; a record of no type's unit none. */
const standingOf = (standing: Standing | null): StandingShown => (standing === null ? {} : { standing: standing[0], ...besideMembers(standing) });

// ------------------------------------------------------------------------------------------------------------- reading a call

/** A call that cannot be read whole, or that names what the memory does not hold: the reason names the key or the value it cannot read. */
class Refused extends Error {
    readonly code: ToolRefusalCode;
    constructor(reason: string, code: ToolRefusalCode) {
        super(reason);
        this.code = code;
    }
}
export const refuse = (reason: string, code: ToolRefusalCode = 'invalid_request'): never => { throw new Refused(reason, code); };
export const quoted = (xs: readonly string[]) => xs.map((x) => `"${x}"`).join(', ');
export const isObject = (x: unknown): x is Record<string, unknown> => x !== null && typeof x === 'object' && !Array.isArray(x);

/** The keys a call may carry: any other is refused by its name, never dropped, since a filter dropped in silence answers as if it were read. */
function onlyKeys(call: unknown, keys: readonly string[], what: string): Record<string, unknown> {
    if (!isObject(call)) return refuse(`${what} takes an object of ${quoted(keys)}`);
    const unknown = Object.keys(call).find((key) => !keys.includes(key));
    if (unknown !== undefined) refuse(`unknown key "${unknown}": ${what} takes ${quoted(keys)}`);
    return call;
}

/** A text a key holds: one the stores can hold, never empty -- an empty filter is no "everything". */
export function textOf(value: unknown, key: string): string {
    if (typeof value !== 'string' || value.trim() === '') return refuse(`"${key}" takes a text, and an empty one is no filter: give it, or leave the key out`);
    if (holdsUnstorableCharacter(value)) refuse(`"${key}" holds a character no store holds`);
    return value;
}
/** One text or a list of them, never empty and holding none empty. */
export function textsOf(value: unknown, key: string): string[] {
    const list = typeof value === 'string' ? [value] : Array.isArray(value) ? value : null;
    if (list === null || list.length === 0) return refuse(`"${key}" takes a text or a list of texts, and an empty one is no filter`);
    return list.map((x) => textOf(x, key));
}
const IDENTITY = new RegExp(IDENTITY_TAG.pattern);
const PERSON_KEY = new RegExp(ERASURE_KEY.pattern);
/**
 * An identity as the stores hold it: a tag of a person, an organization, a place or an identifier, or a person's erasure key. Any other text
 * -- a name written in clear, which the memory does not hold under a tag -- is refused with the next step: a search of its words.
 */
function identityOf(value: unknown, key: string): string {
    const text = typeof value === 'string' ? value.trim() : value;
    if (typeof text !== 'string' || !(IDENTITY.test(text) || PERSON_KEY.test(text))) {
        refuse(`"${key}" takes one tag of an identity, as the texts write it: a name the memory holds is written by its tag; one written in clear is `
            + 'read by a search of its words ("search")');
    }
    return text as string;
}
/** A whole number from 1, or a list of them. */
export function numbersOf(value: unknown, key: string): number[] {
    const list = Array.isArray(value) ? value : [value];
    if (list.length === 0 || !list.every((n) => Number.isSafeInteger(n) && (n as number) >= 1 && (n as number) <= 2_147_483_647)) {
        refuse(`"${key}" takes a whole number from 1, or a list of them`);
    }
    return list as number[];
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A day of the calendar: "2020-11-31" has the shape of one and is none; read as a date it is the first of December, never taken so. */
const isDay = (text: string): boolean => {
    if (!DAY.test(text) || text < '0001-01-01') return false;
    const day = new Date(`${text}T00:00:00Z`);
    return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === text;
};
/** A period a call asks for: one day, or two, the first not after the second; a day that does not exist refused by its key and place, never as written. */
function periodOf(value: unknown, key: string): Period {
    const days = typeof value === 'string' ? [value, value] : Array.isArray(value) && value.length === 2 ? value : null;
    if (days === null || !days.every((day) => typeof day === 'string' && DAY.test(day))) refuse(`"${key}" takes "YYYY-MM-DD" or ["YYYY-MM-DD", "YYYY-MM-DD"]`);
    const bad = (days as string[]).findIndex((day) => !isDay(day));
    if (bad !== -1) refuse(typeof value === 'string' ? `"${key}" is no day of the calendar` : `"${key}"'s day ${atPlace(bad)}, is no day of the calendar`);
    const [from, to] = days as [string, string];
    if (from > to) refuse(`"${key}" ends before it starts`);
    return { from, to };
}

/** A cursor read back: the key a page resumes after, or, of a row given in parts, the row's key, where its text resumes and its digest. */
type Resume<K> = { readonly key: K; readonly part?: { readonly from: number; readonly digest: string } };
const DIGEST = /^[0-9a-f]{16}$/;

/**
 * The value a reply gave as "next_cursor", read back: a list of texts and whole numbers of the read's shape -- or, inside a row given in
 * parts, that key, where its text resumes and its digest --, or refused.
 */
function cursorOf<K extends readonly unknown[]>(value: unknown, shape: ReadonlyArray<'text' | 'number'>): Resume<K> | undefined {
    if (value === undefined) return undefined;
    const list = Array.isArray(value) ? (value as unknown[]) : [];
    const holds = (at: number, part: 'text' | 'number') => (part === 'text' ? typeof list[at] === 'string' && !holdsUnstorableCharacter(list[at] as string)
        : Number.isSafeInteger(list[at]) && (list[at] as number) >= INT4_LEAST && (list[at] as number) <= INT4_MOST);
    const inParts = list.length === shape.length + 2;
    const fits = Array.isArray(value) && (list.length === shape.length || inParts) && shape.every((part, at) => holds(at, part))
        && (!inParts || (holds(shape.length, 'number') && (list[shape.length] as number) >= 1 && DIGEST.test(String(list[shape.length + 1]))));
    if (!fits) refuse('"cursor" takes the value a reply gave as "next_cursor", as it gave it');
    if (!inParts) return { key: list as unknown as K };
    return { key: list.slice(0, shape.length) as unknown as K, part: { from: list[shape.length] as number, digest: list[shape.length + 1] as string } };
}
/** A cursor of a record's key read back: its Space compared with the read's own, which the statement is handed; one of no Space of the read's refused. */
function recordCursorOf(value: unknown, read: StoreRead): Resume<RecordKey> | undefined {
    const resume = cursorOf<RecordKey>(value, ['text', 'text']);
    if (resume === undefined) return undefined;
    const space = read.scope.clusterIds.find((own) => own === resume.key[0]);
    return space === undefined ? refuse('"cursor" takes the value a reply gave as "next_cursor", as it gave it') : { ...resume, key: [space, resume.key[1]] };
}
/** Where a read of a store starts for a cursor: after its key, or at it, that row first, for a row given in parts. */
const takeOf = <K>(resume: Resume<K> | undefined): { after?: K; at?: K } =>
    (resume === undefined ? {} : resume.part === undefined ? { after: resume.key } : { at: resume.key });

/** What a refusal of a document adds where the read's filters may be why it holds none: the writers and the source the call names. */
const narrowedBy = (read: StoreRead): string => (read.filters?.writers === undefined && read.filters?.source === undefined ? '' : ' with the writers and the source its call names');

/** The documents a call names, each one the reader may read, or refused by the first it may not: no filter of a document the memory does not hold. */
async function documentsOf(db: Executor, read: StoreRead, value: unknown, key: string) {
    const ids = [...new Set(textsOf(value, key))];
    const found = await everyRow((after) => readDocuments(db, { ...read, documentIds: ids, take: { after, rows: WHOLE } }));
    const held = new Set(found.map((row) => row.documentId));
    const missing = ids.find((id) => !held.has(id));
    if (missing !== undefined) refuse(`"${key}" names no document this reader may read${narrowedBy(read)}: give each document's id as a search's row or a tool's reply names it`, 'document_not_found');
    return { ids, rows: found };
}

/** Every row a read gives, page after page, each handed the key the one before ended on: what a tool reads whole to count or to name. */
async function everyRow<T, K>(page: (after: never) => Promise<Page<T, K>>): Promise<T[]> {
    const rows: T[] = [];
    let after: K | undefined;
    for (;;) {
        const got = await page(after as never);
        rows.push(...got.rows);
        if (got.next === null) return rows;
        after = got.next;
    }
}

// ------------------------------------------------------------------------------------------------------------- writing a reply

export const weigh = (reply: unknown) => JSON.stringify(reply).length;

/** The longest head of a list whose reply fits, a longer head never the lighter, found by halving: what a reply shows of a list. */
export function headThatFits<T>(list: readonly T[], fits: (head: readonly T[]) => boolean): T[] {
    if (fits(list)) return [...list];
    let fit = 0;
    let over = list.length;
    while (over - fit > 1) {
        const mid = Math.floor((fit + over) / 2);
        if (fits(list.slice(0, mid))) fit = mid; else over = mid;
    }
    return list.slice(0, fit);
}

/** The characters a reply's lists of context may take where it has rows to show: the rows keep the rest. */
const contextRoom = (rows: number) => (rows === 0 ? REPLY_CHARACTERS : REPLY_CHARACTERS / 2);

const PART_NOTE = 'a row longer than a reply comes in parts: "text" is the row as written from "from", of "characters"; join the parts in order';
const GONE_NOTE = '"part_gone" names the row the cursor resumed inside, which the memory no longer holds as read: drop its parts read so far';
const digestOf = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16);
const sameKey = (a: readonly unknown[], b: readonly unknown[]) => JSON.stringify(a) === JSON.stringify(b);
const isHighSurrogate = (unit: number) => unit >= 0xd800 && unit <= 0xdbff;

/** A page's reply as a tool builds it: the rows it shows whole, whether any is left, where the next call starts, and a row's part. */
type Build<T, R> = (shown: readonly T[], left: boolean, cursor: Cursor | undefined, part?: RowPart) => R;

/**
 * A page's reply within REPLY_CHARACTERS: the most rows that fit whole, the next the first of the next page, `shown` told how many; a row no
 * reply holds alone, or one a cursor resumes inside, in parts, each the most of its text that fits, ending on a whole character, the cursor
 * naming the row, where its text resumes and a digest of the whole, by which a row changed between two parts is given again from its first.
 */
function pageOf<T, R extends object>(rows: readonly T[], more: boolean, keyOf: (row: T) => Cursor, resume: Resume<Cursor> | undefined, built: Build<T, R>,
    shown?: (n: number) => void, end?: Cursor): R {
    const first = rows[0];
    // The row a cursor resumes inside, no longer read: said on every reply of the call, so that its parts read so far are dropped.
    const gone = resume?.part !== undefined && (first === undefined || !sameKey(keyOf(first), resume.key)) ? resume.key : undefined;
    const build: Build<T, R> = (shown, left, cursor, part) => (gone === undefined ? built(shown, left, cursor, part)
        : { ...built(shown, left, cursor, part), part_gone: gone, gone_note: GONE_NOTE });
    const left = (n: number) => n < rows.length || more;
    // Where a page that shows every row it read resumes: `end`, a read that stopped past its last row, or that row.
    const whole = (n: number) => build(rows.slice(0, n), left(n), !left(n) ? undefined : n === rows.length && end !== undefined ? end : keyOf(rows[n - 1]!));
    const told = (n: number, reply: R): R => { shown?.(n); return reply; };
    if (first === undefined) return told(0, build([], more, more ? end : undefined));
    if (resume?.part !== undefined && sameKey(keyOf(first), resume.key)) return told(1, partOf(first, resume.part));
    const fit = headThatFits(rows, (head) => weigh(whole(head.length)) <= REPLY_CHARACTERS);
    return fit.length > 0 ? told(fit.length, whole(fit.length)) : told(1, partOf(first, undefined));

    function partOf(row: T, at: { readonly from: number; readonly digest: string } | undefined): R {
        const text = JSON.stringify(row);
        const digest = digestOf(text);
        const restarted = at !== undefined && at.digest !== digest;
        const from = at === undefined || restarted ? 0 : at.from;
        if (from >= text.length) refuse('"cursor" takes the value a reply gave as "next_cursor", as it gave it');
        const key = keyOf(row);
        const after = left(1);
        const reply = (end: number) => build([], end < text.length || after, end < text.length ? [...key, end, digest] : after ? key : undefined,
            { row: key, from, characters: text.length, text: text.slice(from, end), ...(restarted ? { restarted: true as const } : {}) });
        if (weigh(reply(text.length)) <= REPLY_CHARACTERS) return reply(text.length);
        let fit = from;
        let over = text.length;
        while (over - fit > 1) {
            const mid = Math.floor((fit + over) / 2);
            if (weigh(reply(mid)) <= REPLY_CHARACTERS) fit = mid; else over = mid;
        }
        if (fit - from > 1 && isHighSurrogate(text.charCodeAt(fit - 1))) fit -= 1;
        // The lists of context leave a part room by contextRoom: a reply that holds no character of the row is a defect, never a loop.
        if (fit === from) throw new Error('a reply holds no character of a row given in parts');
        return reply(fit);
    }
}

/** A range of days as Postgres writes it, `[first,day after the last)`, an unbounded end empty, as the days it holds; NULL as none. */
export function spanOf(range: string | null, label: string | null): Span | null {
    if (range === null) return null;
    const match = /^([[(])([^,]*),([^)\]]*)([)\]])$/.exec(range);
    if (match === null) return { from: null, to: null, label };
    const [, open, lower, upper, close] = match;
    const shift = (day: string, by: number) => new Date(Date.parse(`${day}T00:00:00Z`) + by * 86_400_000).toISOString().slice(0, 10);
    return {
        from: lower === '' ? null : open === '[' ? lower! : shift(lower!, 1),
        to: upper === '' ? null : close === ']' ? upper! : shift(upper!, -1),
        label,
    };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const idOf = (row: { clusterId: string; memoryId: string }): Id => [row.clusterId, row.memoryId];
const keyText = (id: Id) => `${id[0]}\u0000${id[1]}`;
/** What a reply says of an open end where a period is asked. */
const openEnd = (today: string) => `a period stated with no last day is read up to today, ${today}, never past it`;

/** A participant as a record shows it: its tag, its role, and the role's period where the record states one. */
function shownOf(p: { readonly participant: string; readonly role: string; readonly rolePeriod: string | null; readonly rolePeriodLabel: string | null }): ParticipantShown {
    const period = spanOf(p.rolePeriod, p.rolePeriodLabel);
    return { tag: p.participant, role: p.role, ...(period === null ? {} : { period }) };
}

const CUT_MARK = '... (cut to a reply\'s characters)';

/** The forms written as one with one, in their order (formsOf); by form, the writers of the documents that write it and where the pairs that lead to it are written. */
type Forms = { readonly forms: readonly string[]; readonly writers: ReadonlyMap<string, readonly Writer[]>; readonly saidIn: ReadonlyMap<string, readonly SaidIn[]> };
/** The forms a reply shows as it tells them: each by the pairs that lead to it; and one that is a word by every writer of it, since a form that is a tag is the masker's. */
const formFragments = ({ forms, writers, saidIn }: Forms, shown: number): Fragment[] =>
    forms.slice(0, shown).flatMap((form) => [...saidIn.get(form) ?? [], ...(form.startsWith('[') ? [] : writers.get(form) ?? [])]);

/** A tool's refusal: its words, cut to fit where they echo more than a reply holds, and at an opened door its code and its next step. */
export function toolRefusal(words: string, code: ToolRefusalCode, opened: boolean | undefined): ToolError | OpenedToolError {
    const said = (error: string) => (opened === true ? { error, code, nextStep: TOOL_REFUSALS[code] } : { error });
    if (weigh(said(words)) <= REPLY_CHARACTERS) return said(words);
    return said(headThatFits([...words], (head) => weigh(said(head.join('') + CUT_MARK)) <= REPLY_CHARACTERS).join('') + CUT_MARK);
}

/** What a tool answers: its reply, or the refusal of a call it cannot read whole. */
export async function answer<R>(run: () => Promise<R>, { opened }: Pick<ToolOptions, 'opened'>): Promise<R | ToolError | OpenedToolError> {
    try {
        return await run();
    } catch (error) {
        if (error instanceof Refused) return toolRefusal(error.message, error.code, opened);
        throw error;
    }
}

// ------------------------------------------------------------------------------------------------------------- records

const RECORD_KEYS = ['doc', 'participant', 'mentions', 'role', 'field', 'contains', 'event_in', 'document_in', 'role_in', 'held_in'];
/** The census's filters of lines, as the type `table_line` reads them and the computation's lines as rows too (services/core/src/answer/private.ts). */
export const LINE_KEYS: readonly string[] = LINE_FILTERS;

/**
 * What a refusal of a name the catalog does not hold says, by the member it stands in, never the name, the call's type by its member
 * too: the catalog's types; the type's fields; the filters a read of the type takes. A name a caller wrote is no word of a reply.
 */
const noType = (types: readonly string[]) => {
    const named = types.slice(0, TYPES_NAMED);
    const more = types.length - named.length;
    return `"type" names no type of the catalog: its types are ${quoted([...named, LINES_TYPE])}${more > 0 ? `, and ${plural(more, 'type')} more` : ''}`;
};
const noField = (key: string, type: string, fields: readonly string[]) => (type === LINES_TYPE
    ? `"${key}" names a field, and table lines have none: a read of them takes ${quoted(LINE_KEYS)}`
    : `"${key}" names a field the type "type" names does not have: its fields are ${quoted(fields)}`);
const noFilter = (type: string, fields: readonly string[]) => (type === LINES_TYPE
    ? `"where" names a filter a read of table lines does not take: it takes ${quoted(LINE_KEYS)}`
    : `"where" names a filter a read of the type "type" names does not take: it takes ${quoted(RECORD_KEYS)}, its fields going in "field" or "contains": ${quoted(fields)}`);

/**
 * The refusal of an opened call the masker marked: the members, by their path, that name what the catalog does not hold, and the call's
 * type where the catalog holds it, answered from the catalog the route's first statement read, before any other statement.
 */
export function unknownNames(members: readonly string[], type: unknown, catalog: ToolCatalog): Promise<ToolError | OpenedToolError> {
    return answer(async () => {
        const named = catalog.find((t) => t.type === type);
        if (members.includes('type') || (type !== LINES_TYPE && named === undefined)) return refuse(noType(catalog.map((t) => t.type)), 'type_not_found');
        const fields = named?.fields ?? [];
        return refuse(members.map((member) => (member === 'where' ? noFilter(type as string, fields) : noField(member.slice('where.'.length), type as string, fields))).join('; '));
    }, { opened: true });
}

/** The writers of the versions of the types a reply names: the writes that created them, where any did. */
const creatorsOf = (versions: ReadonlyArray<Parameters<typeof creatorOf>[0]>): Writer[] => versions.flatMap((version) => creatorOf(version) ?? []);

/** A type's fields, each version's, by name: a field any version writes is a field of the type; whether typed writes alone fill it, which each says alike; and the writers of its versions. */
async function typeFields(db: Executor, read: StoreRead, typeName: string): Promise<{ readonly typeId: string; readonly keyFields: readonly string[];
    readonly fields: Map<string, string>; readonly typedWritesOnly: boolean; readonly creators: Writer[] } | null> {
    const versions = await everyRow((after) => readTypes(db, { ...read, typeNames: [typeName], take: { after, rows: WHOLE } }));
    if (versions.length === 0) return null;
    const fields = new Map<string, string>();
    for (const version of versions) {
        for (const field of (Array.isArray(version.fields) ? version.fields : []) as Array<{ name?: unknown; type?: unknown }>) {
            if (typeof field.name === 'string') fields.set(field.name, typeof field.type === 'string' ? field.type : 'string');
        }
    }
    const keyFields = [...new Set(versions.flatMap((v) => (Array.isArray(v.unitKey) ? v.unitKey.filter((f): f is string => typeof f === 'string') : [])))];
    return { typeId: versions[0]!.typeId, keyFields, fields, typedWritesOnly: versions[0]!.typedWritesOnly, creators: creatorsOf(versions) };
}


/** The roles a reply lists as it tells them: each by one record that writes it, and by every writer of one. */
const rolesFragments = (roles: Awaited<ReturnType<typeof readRoles>>['roles'], shown: number): Fragment[] => roles.slice(0, shown).flatMap((r) => [...(r.saidIn === null ? [] : [r.saidIn]), ...r.writers]);

/** The lists behind a unit's front, as its row names them. */
const UNIT_LISTS = ['challenged', 'earlier', 'corrected', 'proposed', 'planned', 'unplaced'] as const;
const UNREAD_NOTE = 'some documents in reach were read only in part for their records, or not at all; nobody knows whether anything of this type is missing, and the '
    + 'counts are of the records there are: look with "search" and "read" before saying that a total is whole';
/** What a reply says of the documents not read whole, where its type is one that texts fill (readUnitPage). */
type UnreadSaid = Pick<RecordsReply, 'documents_not_read_whole' | 'unread_note'>;
/** The same in full -- their counts, the first of them, and what a reader does -- and, for a reply of no such room, by their counts alone. */
function unreadSaid(short: NotReadWhole): readonly [UnreadSaid, UnreadSaid] {
    const counts = 'atLeast' in short ? { documents: short.documents, at_least: true as const }
        : { documents: short.documents, sections: short.sections, unread: short.unread, in_part: short.inPart };
    return [{ documents_not_read_whole: 'atLeast' in short ? counts : { ...counts, first: short.first }, unread_note: UNREAD_NOTE }, { documents_not_read_whole: counts }];
}
const REREAD_NOTE = 'the identities\' classes moved since this cursor, so its units may join or part: read the records again from their first page';

/**
 * A records cursor read back, each element in its place before any statement: a type's id, the digest of the last unit's key, the generation
 * it was read at; whether the id is the read's type's, once the catalog is read.
 */
function unitCursorOf(value: unknown): Resume<readonly [string, string, number]> | undefined {
    const resume = cursorOf<readonly [string, string, number]>(value, ['text', 'text', 'number']);
    if (resume === undefined) return undefined;
    if (!TYPE_ID.test(resume.key[0]) || !/^[0-9a-f]{32}$/.test(resume.key[1])) refuse('"cursor" takes the value a reply gave as "next_cursor", as it gave it');
    return resume;
}

/**
 * What held in a read's window, field by field: each value as its statements write it, over each stretch of the window's days it held, the
 * days of one value that meet or touch one stretch; in time order, then by value. The values the window's filters were tested on, so a row
 * chosen by them shows the days they held.
 */
function heldInWindow(window: NonNullable<Front['window']>): Record<string, HeldShown[]> {
    const fields = new Map<string, Map<string, Array<readonly [number, number]>>>();
    for (const [field, value, first, last] of window) {
        const name = field === '' ? STATE_ITSELF : field;
        if (!fields.has(name)) fields.set(name, new Map());
        const values = fields.get(name)!;
        if (!values.has(value)) values.set(value, []);
        values.get(value)!.push([dayNumberOf(first), dayNumberOf(last)]);
    }
    return Object.fromEntries([...fields].map(([name, values]) => {
        const held: Array<{ value: string; from: number; to: number }> = [];
        for (const [value, days] of values) {
            for (const [from, to] of [...days].sort((x, y) => x[0] - y[0])) {
                const last = held.at(-1);
                if (last !== undefined && last.value === value && from <= last.to + 1) last.to = Math.max(last.to, to);
                else held.push({ value, from, to });
            }
        }
        held.sort((x, y) => x.from - y.from || (x.value < y.value ? -1 : x.value > y.value ? 1 : 0));
        return [name, held.map((h) => ({ value: h.value, from: dayOfNumber(h.from), to: dayOfNumber(h.to) }))];
    }));
}

/** A unit as a row shows it, its front's records with their writing (`saidBy`), its lists' newest by their ids. */
function unitRowOf(unit: UnitStored, saidBy: (id: readonly [string, string]) => { readonly id: Id } & Partial<RowWriting>): UnitRow {
    const f = unit.front;
    const front: Record<string, FrontShown[]> = {};
    const undecided: string[] = [];
    const notCompared: string[] = [];
    const since: Record<string, string> = {};
    const until: Record<string, string> = {};
    for (const field of f.front ?? []) {
        const name = field.field === '' ? STATE_ITSELF : field.field;
        front[name] = field.values.map((v) => ({ value: v.value, day: v.day, day_is: v.bound ? 'bound' : 'stated',
            said_by: v.records.slice(0, SAID_BY_SHOWN).map(saidBy), ...(v.records.length > SAID_BY_SHOWN ? { said_by_total: v.records.length } : {}) }));
        if (field.values.length > 1) undecided.push(name);
        if (field.not_compared) notCompared.push(name);
        if (field.since !== null) since[name] = field.since;
        if (field.attested_until !== null) until[name] = field.attested_until;
    }
    const list = (l: FrontList): ListShown | undefined => (l.count === 0 ? undefined : { count: l.count, newest: l.newest.map((id) => [id[0], id[1]] as Id) });
    const lists = Object.fromEntries(UNIT_LISTS.flatMap((name) => { const shown = list(f[name]); return shown === undefined ? [] : [[name, shown]]; }));
    return {
        unit: unit.words, front, ...(undecided.length > 0 ? { undecided } : {}), ...(notCompared.length > 0 ? { not_compared: notCompared } : {}),
        ...(Object.keys(since).length > 0 ? { since } : {}), ...(Object.keys(until).length > 0 ? { attested_until: until } : {}),
        ...(f.window === undefined ? {} : { held_in: heldInWindow(f.window) }),
        ...(f.ended === null || f.ended === undefined ? {} : { ended: f.ended.map((e) => ({ fields: e.fields.map((n) => (n === '' ? STATE_ITSELF : n)), day: e.day,
            ...(e.undecided ? { undecided: true as const } : {}) })) }),
        ...(f.occurrence === undefined ? {} : { occurrence: { status: f.occurrence.status, day: f.occurrence.day, count: [f.occurrence.least, f.occurrence.most] as const,
            ...(f.occurrence.challenged ? { challenged: true as const } : {}), said_by: (f.stating?.newest ?? []).map(saidBy),
            ...((f.stating?.count ?? 0) > SAID_BY_SHOWN ? { said_by_total: f.stating!.count } : {}) } }),
        sources: f.sources, next_change: f.next_change, ...lists,
    };
}

/**
 * What to do with the rows shown where a field of their key is written more than one way, by its name: a word in some of them and a tag in others,
 * as the masking read it beside other words; or a tag that counts its own write's values, which no other write gives. Which rows those are, the
 * core cannot tell. Of occurrences, none of which replaces another, no later one holds in an earlier's place.
 */
function keyNoteOf(rows: readonly UnitRow[]): string | undefined {
    const held = new Map<string, { rows: number; word: boolean; tag: boolean; counted: boolean }>();
    for (const { unit } of rows) {
        for (const [field, value] of Object.entries(isObject(unit) ? unit : {})) {
            const seen = held.get(field) ?? { rows: 0, word: false, tag: false, counted: false };
            held.set(field, seen);
            seen.rows += 1;
            for (const text of [value].flat()) {
                const tags = parseTags(String(text));
                if (tags.length === 0) seen.word = true; else seen.tag = true;
                if (tags.some((tag) => tag.kind === 'tier3')) seen.counted = true;
            }
        }
    }
    const named = [...held].flatMap(([field, seen]) => (seen.counted || (seen.rows > 1 && seen.word && seen.tag) ? [`"${field}"`] : []));
    const later = rows.some((row) => row.occurrence !== undefined) ? '' : '; the later holds';
    return named.length === 0 ? undefined : `${named.join(', ')}: rows whose key reads alike in clear are one thing${later}`;
}

/**
 * The records of a type of the catalog that pass the filters a call declares, a page at a time in their key's order -- or, of the type
 * `table_line`, the lines of every table (tableLines).
 */
export function records(db: Executor, read: StoreRead & ClassRead, call: ToolCall, options: ToolOptions = {}): Promise<RecordsReply | TableLinesReply | ToolError> {
    return answer(async () => {
        const asked = onlyKeys(call, ['type', 'where', 'cursor'], 'a read of records');
        const type = textOf(asked.type, 'type');
        if (asked.where !== undefined && !isObject(asked.where)) refuse('"where" takes {a filter: its value}');
        const where = (asked.where ?? {}) as Record<string, unknown>;
        if (type === LINES_TYPE) return tableLines(db, read, where, asked.cursor, options);
        const resume = unitCursorOf(asked.cursor);
        const typed = await typeFields(db, read, type);
        if (typed === null) {
            const versions = await everyRow((after) => readTypes(db, { ...read, take: { after, rows: WHOLE } }));
            options.onShown?.(creatorsOf(versions));
            return refuse(noType([...new Set(versions.map((row) => row.typeName))]), 'type_not_found');
        }
        const { fields } = typed;
        // A refusal that lists the type's fields shows what its creators wrote.
        const refuseListing = (reason: string): never => { options.onShown?.(typed.creators); return refuse(reason); };
        // A field written as a filter of its own is a filter this read does not know: said by its place, with where it goes.
        for (const [place, key] of Object.keys(where).entries()) {
            if (RECORD_KEYS.includes(key)) continue;
            if (fields.has(key)) {
                refuse(`"where"'s member ${atPlace(place)}, is a field of the type "type" names, no filter: write {"field":{the field: its value}} or {"contains":{the field: a `
                    + `part of it}}${IDENTITY.test(String(where[key])) ? `; for the records an identity takes part in, {"participant": its tag}` : ''}`);
            }
            refuseListing(noFilter(type, [...fields.keys()]));
        }
        const filter: { -readonly [K in keyof RecordFilter]: RecordFilter[K] } = { typeName: type };
        if (where.doc !== undefined) filter.documentIds = (await documentsOf(db, read, where.doc, 'doc')).ids;
        if (where.participant !== undefined) filter.participant = identityOf(where.participant, 'participant');
        if (where.mentions !== undefined) filter.mentions = identityOf(where.mentions, 'mentions');
        if (where.role !== undefined) {
            filter.role = textOf(where.role, 'role').trim();
            // A type with a field named "role": the role alone reads two ways, which give two sets.
            if (filter.participant === undefined && fields.has('role')) {
                refuse(`"role" reads two ways on the type "type" names, which has a field named "role": for that field write {"field":{"role": ...}}; for the role a `
                    + 'participant has in the record write {"participant": its tag, "role": ...}');
            }
        }
        for (const [key, into] of [['field', 'fieldEquals'], ['contains', 'fieldHolds']] as const) {
            if (where[key] === undefined) continue;
            const named = where[key];
            if (!isObject(named) || Object.keys(named).length === 0) refuse(`"${key}" takes {a field: ${key === 'field' ? 'its value' : 'a part of it'}}, one at least`);
            const list: Array<{ field: string; value: string; text: string }> = [];
            for (const [place, [name, value]] of Object.entries(named as Record<string, unknown>).entries()) {
                if (!fields.has(name)) refuseListing(noField(key, type, [...fields.keys()]));
                if (fields.get(name) === 'amount') refuse(`"${key}"'s member ${atPlace(place)}, is an amount: its tag does not show its value, and no read of records filters it`);
                const text = textOf(typeof value === 'number' ? String(value) : value, key);
                list.push({ field: name, value: text, text });
            }
            if (into === 'fieldEquals') filter.fieldEquals = list.map(({ field, value }) => ({ field, value }));
            else filter.fieldHolds = list.map(({ field, text }) => ({ field, text }));
        }
        if (where.event_in !== undefined) filter.eventIn = periodOf(where.event_in, 'event_in');
        if (where.document_in !== undefined) filter.documentIn = periodOf(where.document_in, 'document_in');
        if (where.role_in !== undefined) filter.roleIn = periodOf(where.role_in, 'role_in');
        const heldIn = where.held_in === undefined ? undefined : periodOf(where.held_in, 'held_in');
        const dated = filter.eventIn !== undefined || filter.documentIn !== undefined || filter.roleIn !== undefined;
        const today = todayOf(options);
        if (dated || heldIn !== undefined) filter.today = today;
        const generation = read.generation ?? 0;
        if (resume !== undefined && resume.key[0] !== typed.typeId) refuse('"cursor" takes the value a reply gave as "next_cursor", as it gave it');
        options.onRead?.({ read: 'records', conditions: { ...filter, ...(heldIn === undefined ? {} : { heldIn }) } });
        // A cursor of another generation reads units the classes have since joined or parted: read again from the first page.
        if (resume !== undefined && resume.key[2] !== generation) {
            return { type, returned: 0, complete: false, day: today, reread: REREAD_NOTE, rows: [] } satisfies RecordsReply;
        }
        // The page of units, each front formed by the rule of proof, its counts and whether a unit is left after it, of one statement.
        const page = await readUnitPage(db, { ...read, ...filter, generation, day: today, typeId: typed.typeId, keyFields: typed.keyFields, typedWritesOnly: typed.typedWritesOnly, rows: RECORDS_PAGE,
            walkMost: options.walkMost ?? WALK_US_MOST, ...saidFor(options),
            ...(heldIn === undefined ? {} : { heldIn }),
            ...(resume === undefined ? {} : resume.part === undefined ? { after: resume.key[1] } : { at: resume.key[1] }) });
        const counts = page.counts;
        const roles = filter.role === undefined ? null : await readRoles(db, { ...read, ...saidFor(options), typeName: type, ...(filter.participant === undefined ? {} : { participant: filter.participant }) });
        const listed = (roles?.roles ?? []).map(({ role, records }) => ({ role, records }));
        // Each row's fragments: every record it names, and what it says that none of them does.
        const fragments: Fragment[][] = [];
        // What no record of the documents a unit names holds of their tables' lines: the census is the complete set.
        const coverage = new Map(page.units.flatMap((unit) => Object.values(unit.shown ?? {})).flatMap((r) => {
            const tables = Object.values((r.coverage ?? {}) as Record<string, { lines: number; recorded: number }>);
            return [[r.documentId, { lines: tables.reduce((n, t) => n + t.lines, 0), held: tables.reduce((n, t) => n + t.recorded, 0) }] as const];
        }));
        const unitDocuments = new Map<UnitRow, string[]>();
        const rows: UnitRow[] = page.units.map((unit) => {
            // The records the page names, each decided and marked by the store's read (readUnitPage).
            const shown = new Map(Object.values(unit.shown ?? {}).map((r) => [keyText([r.clusterId, r.memoryId]), r] as const));
            const named = new Map<string, SaidIn>();
            const saidBy = (id: readonly [string, string]) => {
                const r = shown.get(keyText(id as Id));
                if (r === undefined) return { id: id as Id };
                named.set(keyText(id as Id), r.saidIn);
                return { id: id as Id, ...writingOf({ versionAt: r.versionAt, dayOrder: counts.dayOrders?.[r.documentId] ?? null,
                    speaker: r.speaker, source: r.source, host: r.host, ownerKind: r.ownerKind,
                    ownerId: r.ownerId, version: r.version, mine: r.mine }, options) };
            };
            const row = unitRowOf(unit, saidBy);
            for (const list of UNIT_LISTS) for (const id of row[list]?.newest ?? []) { const r = shown.get(keyText(id)); if (r !== undefined) named.set(keyText(id), r.saidIn); }
            fragments.push([...named.values(), ...unit.told?.saidIn ?? []]);
            unitDocuments.set(row, [...new Set([...shown.values()].map((r) => r.documentId))]);
            return row;
        });
        const reply = (some: readonly UnitRow[], left: boolean, cursor: Cursor | undefined, part: RowPart | undefined,
            written: ReadonlyArray<{ role: string; records: number }>, unread?: UnreadSaid): RecordsReply => {
            const notHeld = [...new Set(some.flatMap((row) => unitDocuments.get(row) ?? []))]
                .flatMap((document) => { const c = coverage.get(document); return c !== undefined && c.held < c.lines ? [{ document, ...c }] : []; });
            const keyNote = keyNoteOf(some);
            return {
            type, ...(counts.total === null ? {} : { total: counts.total }), returned: some.length, complete: !left, ...(cursor === undefined ? {} : { next_cursor: cursor }),
            day: today, ...(heldIn === undefined ? {} : { held_in: heldIn }),
            ...(filter.eventIn === undefined ? {} : { undated: counts.undated }),
            ...(filter.documentIn === undefined ? {} : { no_document_day: counts.noDocumentDay }),
            ...(filter.roleIn === undefined ? {} : { no_role_period: counts.noRolePeriod }),
            ...(!dated ? {} : { period_note: `a record whose period, or whose document's day, is unknown is counted apart, never inside: the set may be incomplete by that many; ${openEnd(today)}` }),
            ...(counts.mentionedOnly > 0 ? { mentioned_only: counts.mentionedOnly,
                mention_note: 'records that name this identity in a text without listing it as a participant: not in this result; read them with "mentions"' } : {}),
            ...(roles === null ? {} : { roles_written: [...written], roles_total: roles.total,
                roles_note: 'a role is matched as written, case aside: these are the roles the records write, the most written first; another spelling is another role' }),
            ...(notHeld.length > 0 ? { table_lines_no_record_holds: notHeld,
                lines_note: 'the records hold a part of these documents\' table lines: the type "table_line" reads every line' } : {}),
            ...(keyNote === undefined ? {} : { key_note: keyNote }),
            ...unread,
            ...(some.length === 0 && !left ? { empty: counts.anyOfType ? 'no unit of this type matches' : 'the memory holds no record of this type' } : {}),
            rows: [...some], ...(part === undefined ? {} : { part, part_note: PART_NOTE }),
        };
        };
        const forms = page.notWhole === null ? [] : unreadSaid(page.notWhole);
        // The roles the records write, as many as leave the rows their room; how many there are, counted whole.
        const written = roles === null ? [] : headThatFits(listed, (head) => weigh(reply([], true, undefined, undefined, head, forms[0])) <= contextRoom(rows.length));
        const keys = new Map(rows.map((row, n): [UnitRow, Cursor] => [row, [typed.typeId, page.units[n]!.digest, generation]]));
        // What was not read whole is told in full, unless its words take a row's room: the page's every row, or its first, given whole beside the counts alone.
        const beside = (n: number) => (form: UnreadSaid) => weigh(reply(rows.slice(0, n), n < rows.length || page.next !== null,
            n < rows.length || page.next !== null ? keys.get(rows[n - 1]!) : undefined, undefined, written, form)) <= REPLY_CHARACTERS;
        const unread = forms.find(beside(rows.length)) ?? forms.find(beside(1)) ?? forms[0];
        // A filter's walk that stopped before its page was full resumes after the last unit it examined, a row of the page or none.
        return pageOf(rows, page.next !== null, (row) => keys.get(row)!, resume, (some, left, cursor, part) => reply(some, left, cursor, part, written, unread),
            (n) => {
                options.onShown?.([...fragments.slice(0, n).flat(), ...rolesFragments(roles?.roles ?? [], written.length)]);
                options.onVersions?.(page.units.slice(0, n).flatMap((unit) => unit.told?.ending ?? []));
            },
            page.next === null ? undefined : [typed.typeId, page.next, generation]);
    }, options);
}

/**
 * The census's filter of lines as a call writes it, each of LINE_KEYS read or refused by its name -- a document the reader may not read
 * among them --; a key of another name is its caller's to refuse.
 */
export async function lineFilterOf(db: Executor, read: StoreRead, where: Record<string, unknown>): Promise<LineFilter> {
    const filter: { -readonly [K in keyof LineFilter]: LineFilter[K] } = {};
    if (where.doc !== undefined) filter.documentIds = (await documentsOf(db, read, where.doc, 'doc')).ids;
    if (where.page !== undefined) filter.pages = numbersOf(where.page, 'page');
    if (where.table !== undefined) filter.tables = numbersOf(where.table, 'table');
    if (where.contains !== undefined) filter.containsAll = textsOf(where.contains, 'contains');
    if (where.contains_any !== undefined) filter.containsAny = textsOf(where.contains_any, 'contains_any');
    if (where.cell !== undefined) {
        if (!isObject(where.cell) || Object.keys(where.cell).length === 0) refuse('"cell" takes {a column\'s name: the text its cell holds, or a list of texts}');
        filter.cells = Object.entries(where.cell as Record<string, unknown>).map(([column, texts]): CellCondition => ({
            column: textOf(column, 'cell'), texts: textsOf(typeof texts === 'number' ? String(texts) : texts, 'cell'),
        }));
    }
    return filter;
}

/** The lines of every table the documents write, as written, that a filter keeps, a page at a time in the census's order. */
async function tableLines(db: Executor, read: StoreRead, where: Record<string, unknown>, cursor: unknown, options: ToolOptions): Promise<TableLinesReply> {
    if (Object.keys(where).some((key) => !LINE_KEYS.includes(key))) refuse(noFilter(LINES_TYPE, []));
    const filter = await lineFilterOf(db, read, where);
    const after = cursorOf<LineKey>(cursor, ['text', 'number', 'number']);
    options.onRead?.({ read: LINES_TYPE, conditions: { ...filter } });
    // The page, its counts and whether a line is left after it, of one statement.
    const page = await readCountedTableLines(db, { ...read, ...filter, ...saidFor(options), take: { ...takeOf(after), rows: LINES_PAGE } });
    const counts = page.counts;
    const rows = page.rows.map((row) => ({ document: row.documentId, table: row.tableNo, line: row.lineNo, page: row.page, cells: row.cells }));
    const heads = new Map(page.rows.map((row) => [`${row.documentId}\u0000${row.tableNo}`,
        { document: row.documentId, table: row.tableNo, first_line: row.head, ...writingOf(row, options) }]));
    const reply = (some: readonly (typeof rows)[number][], left: boolean, next: Cursor | undefined, part: RowPart | undefined,
        firstLines: readonly string[][]): TableLinesReply => ({
        type: 'table_line', total: counts.matching, returned: some.length, complete: !left, ...(next === undefined ? {} : { next_cursor: next }),
        ...(counts.tablesWithout > 0 ? { tables_with_no_such_column: counts.tablesWithout, their_first_lines: [...firstLines],
            columns_note: 'the lines of these tables are not in the result: their first line names no column as "cell" names it' } : {}),
        ...(counts.otherShape > 0 ? { lines_of_another_shape: counts.otherShape,
            shape_note: 'these lines have another number of cells than their table\'s first line: no column\'s name reaches them, and they are not in the result' } : {}),
        ...(counts.matching === 0 ? { empty: !counts.anyLine ? 'the memory holds no table line'
            : filter.cells !== undefined && counts.named > 0 ? `no table line matches; ${plural(counts.named, 'line')} match the filters other than "cell"`
                : 'no table line matches the filters' } : {}),
        tables: [...new Set(some.map((row) => `${row.document}\u0000${row.table}`))].map((key) => heads.get(key)!),
        rows: [...some], ...(part === undefined ? {} : { part, part_note: PART_NOTE }),
    });
    // The first lines of the tables that name no such column, as many as leave the lines their room.
    const without = counts.headsWithout ?? [];
    const firstLines = headThatFits(without.map((h) => h.head), (head) => weigh(reply([], true, undefined, undefined, head)) <= contextRoom(rows.length));
    return pageOf(rows, page.next !== null, (row) => [row.document, row.table, row.line], after, (some, left, next, part) => reply(some, left, next, part, firstLines),
        // Each line shown, its table's first line with it, which `tables` carries once; and each first line of a table that names no such column.
        (n) => {
            const shown = page.rows.slice(0, n);
            options.onShown?.([...shown.flatMap((row) => [passageSaidIn(row), saidInOf(row, row.headWrite)]), ...without.slice(0, firstLines.length).flatMap((h) => (h.saidIn === undefined ? [] : [h.saidIn]))]);
            options.onVersions?.(shown.map((row) => [row.documentId, row.version] as const));
        });
}

// ------------------------------------------------------------------------------------------------------------- read a page

/** A page of a document whole, in its order: a table line by line, each line with its number in its table; a long page in parts. */
export function readPage(db: Executor, read: StoreRead, call: ToolCall, options: ToolOptions = {}): Promise<PageReply | ToolError> {
    return answer(async () => {
        const asked = onlyKeys(call, ['doc', 'page', 'passage', 'cursor'], 'a read of a page');
        const document = textOf(asked.doc, 'doc');
        if ((asked.page === undefined) === (asked.passage === undefined)) refuse('a read of a page takes "page", a page\'s number, or "passage", a passage\'s: one of them');
        const [row] = (await readDocuments(db, { ...read, documentIds: [document] })).rows;
        if (row === undefined) return refuse(`"doc" names no document this reader may read${narrowedBy(read)}: give a document's id as a search's row or a tool's reply names it`, 'document_not_found');
        let page = asked.page === undefined ? null : numbersOf(asked.page, 'page');
        if (page !== null && page.length !== 1) refuse('"page" takes one page\'s number');
        if (asked.passage !== undefined) {
            const passage = numbersOf(asked.passage, 'passage');
            const [held] = (await readPassages(db, { ...read, documentIds: [document], ordinals: passage })).rows;
            if (held === undefined || passage.length !== 1) return refuse('"passage" takes one passage\'s number of the document "doc" names: give one as a search\'s row or a tool\'s reply names it');
            page = [held.page];
        }
        const after = cursorOf<readonly [number]>(asked.cursor, ['number']);
        options.onRead?.({ read: 'page', conditions: { documentIds: [document], pages: page! } });
        const passages = await everyRow((at) => readPassages(db, { ...read, documentIds: [document], pages: page!, take: { after: at, rows: WHOLE } }));
        const from = after === undefined ? passages : passages.filter((p) => (after.part === undefined ? p.ordinal > after.key[0] : p.ordinal >= after.key[0]));
        if (passages.length === 0) refuse(`"page" takes a page of the document "doc" names that holds a passage: give one from 1 to ${row.lastPage ?? 0}`);
        const lines = await everyRow((at) => readTableLines(db, { ...read, documentIds: [document], pages: page!, take: { after: at, rows: WHOLE } }));
        const shown = from.map((p) => {
            if (!p.isTable) return { passage: p.ordinal, text: p.text };
            const own = lines.filter((line) => line.ordinal === p.ordinal);
            return { passage: p.ordinal, table: own[0]?.tableNo ?? 0, lines: own.map((line) => `${line.lineNo}: ${line.cells.join(' | ')}`) };
        });
        // The document's writing, of the version its passages were read at: one version the read holds, first of its day.
        const writing = writingOf({ ...passages[0]!, dayOrder: 1 }, options);
        return pageOf(shown, false, (p) => [p.passage], after, (some, left, next, part): PageReply => ({
            document, page: page![0]!, last_page: row.lastPage, complete: !left, ...(next === undefined ? {} : { next_cursor: next }),
            passages: [...some], ...(part === undefined ? {} : { part, part_note: PART_NOTE }), ...writing,
        }), (n) => {
            const some = from.slice(0, n);
            options.onShown?.(some.map(passageSaidIn));
            // A reply of no passage, past the page's last, still gives the document's writing, its day among it.
            options.onVersions?.([...some, passages[0]!, ...lines.filter((line) => some.some((p) => p.ordinal === line.ordinal))].map((p) => [p.documentId, p.version] as const));
        });
    }, options);
}

// ------------------------------------------------------------------------------------------------------------- an identity

/** Where each of some tags stands: the passages and records that name it, by document; `classOf`'s, those that name one of its class. */
async function placesOf(db: Executor, read: StoreRead & ClassRead, tags: readonly string[], classOf?: string) {
    const asked = classOf === undefined ? {} : { classOf };
    const places = new Map<string, Map<string, { passages: number; records: number }>>();
    if (tags.length === 0) return places;
    const of = (tag: string, document: string) => {
        const byDocument = places.get(tag) ?? new Map<string, { passages: number; records: number }>();
        places.set(tag, byDocument);
        const entry = byDocument.get(document) ?? { passages: 0, records: 0 };
        byDocument.set(document, entry);
        return entry;
    };
    for (const row of await everyRow((after) => readPassagePlaces(db, { ...read, tags, ...asked, take: { after, rows: WHOLE } }))) of(row.tag, row.documentId).passages += row.passages;
    for (const row of await everyRow((after) => readRecordPlaces(db, { ...read, tags, ...asked, take: { after, rows: WHOLE } }))) of(row.tag, row.documentId).records += row.records;
    return places;
}
const totalsOf = (places: ReadonlyMap<string, { passages: number; records: number }> | undefined) => {
    const all = [...(places?.values() ?? [])];
    return { passages: all.reduce((n, p) => n + p.passages, 0), records: all.reduce((n, p) => n + p.records, 0) };
};

/**
 * The forms the documents write as one with a form, and a step on, each once, the form itself aside, in order; with a class, after them
 * those written with another of it and a step on, never another of it but as a form of the form's own is named, so that a class names no
 * fewer forms and a reply shows the form's own first; both steps of one read, the pairs a step on with them. A name that the pairs write under
 * two of its tags is one form, by the one that the read gives of it (`given`), and the form asked is itself under any. Each form with every writer of it, and with where
 * the pairs that lead to it are written, the first that does: its own, and before it the one a step on starts from.
 */
async function formsOf(db: Executor, read: StoreRead & ClassRead, form: string, options: ToolOptions): Promise<Forms> {
    const rows = await everyRow((after) => readWrittenAsOne(db, { ...read, ...saidFor(options), forms: [form], classOf: form, take: { after, rows: WHOLE } }));
    const givenAs = (text: string, given: (typeof rows)[number]['given']) => (oneWriting(text) === oneWriting(form) ? form : given?.[oneWriting(text)] ?? text);
    // Each form as it is given, by the least of its writings, which is its place in the list: a list cut leaves out no form that one of them would put in it.
    const least = new Map<string, string>();
    const written = (text: string, row: (typeof rows)[number]) => { const one = givenAs(text, row.given), was = least.get(one); if (was === undefined || text < was) least.set(one, text); return one; };
    const pairs = rows.map((row) => ({ ...row, longForm: written(row.longForm, row), shortForm: written(row.shortForm, row) }));
    const writers = new Map<string, Writer[]>();
    for (const pair of pairs) for (const f of [pair.longForm, pair.shortForm]) writers.set(f, [...writers.get(f) ?? [], pair]);
    const saidIn = new Map<string, readonly SaidIn[]>();
    const leads = (to: string, pair: (typeof pairs)[number], before: readonly SaidIn[] = []) => { if (!saidIn.has(to)) saidIn.set(to, [...before, passageSaidIn(pair)]); };
    const first = pairs.filter((pair) => pair.longAsked || pair.shortAsked);
    const own = new Set(first.flatMap((pair) => (pair.longForm === form ? [pair.shortForm] : pair.shortForm === form ? [pair.longForm] : [])));
    const members = new Set(first.flatMap((pair) => [...(pair.longAsked ? [pair.longForm] : []), ...(pair.shortAsked ? [pair.shortForm] : [])]));
    const ofClass = new Set(first.flatMap((pair) => (pair.longAsked === pair.shortAsked ? [] : [pair.longAsked ? pair.shortForm : pair.longForm])));
    for (const pair of first) for (const f of [pair.longForm, pair.shortForm]) leads(f, pair);
    const asked = new Set([...own, ...ofClass].filter((f) => f !== form));
    if (asked.size === 0) return { forms: [], writers, saidIn };
    const [mine, theirs] = [new Set(own), new Set(ofClass)];
    for (const pair of pairs.filter((p) => asked.has(p.longForm) || asked.has(p.shortForm))) {
        for (const [one, other] of [[pair.longForm, pair.shortForm], [pair.shortForm, pair.longForm]] as const) {
            if (own.has(one)) mine.add(other);
            else if (ofClass.has(one) && !members.has(other)) theirs.add(other);
            else continue;
            leads(other, pair, saidIn.get(one));
        }
    }
    const sorted = (forms: ReadonlySet<string>) => [...forms].filter((f) => f !== form).sort((a, b) => (least.get(a)! < least.get(b)! ? -1 : 1));
    return { forms: [...sorted(mine), ...sorted(theirs).filter((f) => !mine.has(f))], writers, saidIn };
}

/**
 * The persons whose names share a word with a person's, by the masker's keys of the words: a shared surname is the sign of the same
 * person, any other shared word a weak one; with a class, also with another of it, and another of it only as with the person's own
 * name. Every one, counted whole; never merged with the person asked for. Each with where the words it shares are written: of each, a passage
 * that names the person by it and one that names the candidate.
 */
async function candidatesOf(db: Executor, read: StoreRead & ClassRead, tag: string) {
    if (!tag.startsWith('[PERSON_')) return [];
    const [mine, own, members] = [new Map<string, Set<string>>(), new Map<string, Set<string>>(), new Set<string>()];
    const add = (to: Map<string, Set<string>>, key: string, component: string) => (to.get(key) ?? to.set(key, new Set()).get(key)!).add(component);
    // By a word's key, the first passage that names her, or one of her class, by it; and the first that names her by it, with whom one of her class shares it.
    const [herWords, ownWords] = [new Map<string, SaidIn>(), new Map<string, SaidIn>()];
    // Her pairs and those of other persons under her keys, of one read: step 1, then step 2.
    const rows = await everyRow((after) => readNamePairs(db, { ...read, tag, take: { after, rows: WHOLE } }));
    for (const row of rows.filter((r) => r.step === 1)) {
        for (const pair of row.pairs ?? []) {
            add(mine, pair.key, pair.component);
            for (const words of pair.anchor === tag ? [herWords, ownWords] : [herWords]) if (!words.has(pair.key)) words.set(pair.key, passageSaidIn(row));
            if (pair.anchor === tag) add(own, pair.key, pair.component);
            else members.add(pair.anchor);
        }
    }
    if (mine.size === 0) return [];
    const theirs = new Map<string, Set<string>>();
    const theirWords = new Map<string, Map<string, SaidIn>>();
    for (const row of rows.filter((r) => r.step === 2)) {
        for (const pair of row.pairs ?? []) {
            const shared = (members.has(pair.anchor) ? own : mine).get(pair.key);
            if (shared === undefined) continue;
            const words = theirs.get(pair.anchor) ?? new Set<string>();
            theirs.set(pair.anchor, words);
            words.add(shared.has(pair.component) ? pair.component : 'word');
            const written = theirWords.get(pair.anchor) ?? theirWords.set(pair.anchor, new Map()).get(pair.anchor)!;
            // By the word and what it is of the candidate's name, which "shares" says.
            const word = `${pair.key} ${pair.component}`;
            if (!written.has(word)) written.set(word, passageSaidIn(row));
        }
    }
    return [...theirs].map(([other, words]) => ({
        tag: other, strong: words.has('surname'),
        shares: words.has('surname') && words.has('first') ? 'first name and surname' : words.has('surname') ? 'surname' : words.has('first') ? 'first name' : 'a word of the name',
        saidIn: [...theirWords.get(other) ?? []].flatMap(([word, said]) => [said, (members.has(other) ? ownWords : herWords).get(word.slice(0, word.lastIndexOf(' ')))!]),
    })).sort((a, b) => Number(b.strong) - Number(a.strong) || (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));
}

const ENTITY_NOTE = 'written_as_one_with: forms a document writes beside this one as a name and its short form, the same identity under another form; '
    + 'likely_same_entity and shares_one_word: other identities whose names share a word with this one, candidates only, never the same one until their lines say so';

/**
 * Where the memory holds a tag, or one of its class at the answer's generation, outside any ranking: its passages and records by document
 * and its roles, the forms written as one with it, and the persons whose names share a word with it; or, with "list", every one of its
 * records, passages or candidates, a page at a time.
 */
export function entity(db: Executor, read: StoreRead & ClassRead, call: ToolCall, options: ToolOptions = {}): Promise<EntityReply | EntityListReply | ToolError> {
    return answer(async () => {
        const asked = onlyKeys(call, ['tag', 'list', 'cursor'], 'entity');
        const tag = identityOf(asked.tag, 'tag');
        if (asked.list !== undefined && !['records', 'passages', 'candidates'].includes(asked.list as string)) refuse('"list" takes "records", "passages" or "candidates"');
        // Candidates are persons whose names share a word: another tag has none, and a call that could read nothing is refused, never answered empty.
        if (asked.list === 'candidates' && !tag.startsWith('[PERSON_')) refuse('"list": "candidates" takes a person\'s tag: candidates are the persons whose names share a word with it');
        const parted = (part: RowPart | undefined) => (part === undefined ? {} : { part, part_note: PART_NOTE });
        const told = () => options.onRead?.({ read: 'entity', conditions: { tag, ...(asked.list === undefined ? {} : { list: asked.list }) } });
        if (asked.list === 'records') {
            const after = recordCursorOf(asked.cursor, read);
            told();
            // The page and its total of one statement, each row's roles of the tag's class and where it stands in its unit read beside it.
            const page = await readCountedRecords(db, { ...read, mentions: tag, rolesOf: tag, standingsAt: todayOf(options), ...movedFor(options), documents: true,
                take: { ...takeOf(after), rows: RECORDS_PAGE } });
            const total = page.counts.matching;
            const rows = page.rows.map((row) => ({
                id: idOf(row), document: row.documentId, type: row.memoryType, roles: row.classRoles ?? [], statement: row.statement, ...standingOf(row.standing),
                ...noLongerHolds(row.moved, 'document'), ...recordWriting(row, options),
            }));
            const built = (some: ReadonlyArray<(typeof rows)[number]>, left: boolean, next?: Cursor, part?: RowPart): EntityListReply => ({
                tag, list: 'records', total, returned: some.length, complete: !left, ...(next === undefined ? {} : { next_cursor: next }), records: [...some], ...parted(part),
            });
            // A record is given in parts for its own length alone, never for what of it no longer holds: as much of that as a reply of its own holds.
            const fitting = rows.map((row) => withRoom([row], (some) => weigh(built(some, true, row.id)) <= REPLY_CHARACTERS)[0] ?? row);
            return pageOf(fitting, page.next !== null, (row) => row.id, after, built, (n) => {
                const shown = page.rows.slice(0, n);
                options.onShown?.(shown.flatMap((row) => recordFragments(row, recordWriter(row))));
                options.onVersions?.(markedVersions(shown));
            });
        }
        if (asked.list === 'passages') {
            const after = cursorOf<PassageKey>(asked.cursor, ['text', 'number']);
            told();
            // The page and its total of one statement.
            const page = await readCountedPassages(db, { ...read, tag, take: { ...takeOf(after), rows: PASSAGES_PAGE } });
            const total = page.counts.matching;
            const rows = page.rows.map((row) => ({ document: row.documentId, passage: row.ordinal, page: row.page, text: row.text, ...writingOf(row, options) }));
            return pageOf(rows, page.next !== null, (row) => [row.document, row.passage], after, (some, left, next, part): EntityListReply => ({
                tag, list: 'passages', total, returned: some.length, complete: !left, ...(next === undefined ? {} : { next_cursor: next }), passages: [...some], ...parted(part),
            }), (n) => {
                const shown = page.rows.slice(0, n);
                options.onShown?.(shown.map(passageSaidIn));
                options.onVersions?.(shown.map((row) => [row.documentId, row.version] as const));
            });
        }
        told();
        const candidates = await candidatesOf(db, read, tag);
        if (asked.list === 'candidates') {
            // By the list's key, its class (0 the strong, 1 the weak) then its tag: a candidate gone between two pages moves none of the rest.
            const after = cursorOf<readonly [number, string]>(asked.cursor, ['number', 'text']);
            if (after !== undefined && after.key[0] !== 0 && after.key[0] !== 1) refuse('"cursor" takes the value a reply gave as "next_cursor", as it gave it');
            const rank = (c: { strong: boolean }) => (c.strong ? 0 : 1);
            const later = after === undefined ? candidates : candidates.filter((c) => rank(c) > after.key[0]
                || (rank(c) === after.key[0] && (after.part === undefined ? c.tag > after.key[1] : c.tag >= after.key[1])));
            const rows = later.slice(0, RECORDS_PAGE).map((c) => ({ tag: c.tag, shares: c.shares, sign: c.strong ? 'likely the same entity' : 'weak' }));
            return pageOf(rows, later.length > rows.length, (c) => [c.sign === 'weak' ? 1 : 0, c.tag], after, (some, left, next, part): EntityListReply => ({
                tag, list: 'candidates', total: candidates.length, returned: some.length, complete: !left, ...(next === undefined ? {} : { next_cursor: next }),
                candidates: [...some], ...parted(part),
            }), (n) => options.onShown?.(later.slice(0, n).flatMap((c) => c.saidIn)));
        }
        const written = await formsOf(db, read, tag, options);
        const { forms } = written;
        const strong = candidates.filter((c) => c.strong);
        const weak = candidates.filter((c) => !c.strong);
        const shownCandidates = [...strong.slice(0, STRONG_SHOWN), ...weak.slice(0, WEAK_SHOWN)];
        const places = await placesOf(db, read, [tag, ...forms.filter((f) => f.startsWith('[')).slice(0, FORMS_SHOWN), ...shownCandidates.map((c) => c.tag)], tag);
        const own = [...(places.get(tag) ?? new Map<string, { passages: number; records: number }>())]
            .map(([document, counts]) => ({ document, ...counts }))
            .sort((a, b) => (a.document < b.document ? -1 : a.document > b.document ? 1 : 0));
        const roles = await readRoles(db, { ...read, ...saidFor(options), participant: tag });
        const listed = roles.roles.map(({ role, records }) => ({ role, records }));
        const candidate = (c: { tag: string; shares: string }): Candidate => ({ tag: c.tag, shares: c.shares, ...totalsOf(places.get(c.tag)) });
        const found = own.length > 0;
        const summary = (shownRoles: ReadonlyArray<{ role: string; records: number }>) => ({
            tag, found, places: own.slice(0, PLACES_SHOWN), places_total: own.length, roles: [...shownRoles], roles_total: roles.total,
            ...(forms.length > 0 ? { written_as_one_with: forms.slice(0, FORMS_SHOWN).map((f): Form => (f.startsWith('[') ? { tag: f, ...totalsOf(places.get(f)) } : { word: f })),
                ...(forms.length > FORMS_SHOWN ? { written_as_one_with_total: forms.length } : {}) } : {}),
            ...(strong.length > 0 ? { likely_same_entity: strong.slice(0, STRONG_SHOWN).map(candidate), ...(strong.length > STRONG_SHOWN ? { likely_same_entity_total: strong.length } : {}) } : {}),
            ...(weak.length > 0 ? { shares_one_word: weak.slice(0, WEAK_SHOWN).map(candidate), ...(weak.length > WEAK_SHOWN ? { shares_one_word_total: weak.length } : {}) } : {}),
            ...(strong.length > STRONG_SHOWN || weak.length > WEAK_SHOWN ? { more_candidates: 'every candidate, a page at a time: {"tag": the tag, "list": "candidates"}' } : {}),
            ...(found ? {} : { empty: 'the memory holds this tag in no passage and no record: it may stand under another form' }),
            note: ENTITY_NOTE,
        } satisfies EntityReply);
        // Its roles, the most written first, as many as the reply holds beside the rest, which is bounded; how many there are, counted whole.
        const shownRoles = headThatFits(listed, (head) => weigh(summary(head)) <= REPLY_CHARACTERS);
        options.onShown?.([...rolesFragments(roles.roles, shownRoles.length), ...formFragments(written, FORMS_SHOWN), ...shownCandidates.flatMap((c) => c.saidIn)]);
        return summary(shownRoles);
    }, options);
}

// ------------------------------------------------------------------------------------------------------------- the graph

const COMPLETE_SCOPE = "the start's class at the answer's generation -- its tag and each identity of its class, at most "
    + `${CLASS_IDENTITIES_MOST}, read through it -- and the identities reached from it, each by its tag: never the other forms written as one with it (written_as_one_with)`;
const ROLES_SCOPE = 'a record is kept where any participant has one of these roles, the identity it is reached through or another';

/**
 * The records an identity takes part in, wherever the records list it, each with its participants, their roles and its dates; then the
 * same for the identities reached, up to GRAPH_DEPTH_MOST steps. The roles and the period apply before the cut of GRAPH_CAP; a record is
 * counted once whatever the roles an identity has in it, and of no date it is counted apart, neither kept nor followed.
 */
export function graph(db: Executor, read: StoreRead & ClassRead, call: ToolCall, options: ToolOptions = {}): Promise<GraphReply | ToolError> {
    return answer(async () => {
        const asked = onlyKeys(call, ['start', 'depth', 'roles', 'at'], 'graph');
        const start = identityOf(asked.start, 'start');
        const depth = asked.depth === undefined ? 1 : asked.depth;
        if (!Number.isSafeInteger(depth) || (depth as number) < 1 || (depth as number) > GRAPH_DEPTH_MOST) refuse(`"depth" takes a whole number from 1 to ${GRAPH_DEPTH_MOST}`);
        const roles = asked.roles === undefined ? undefined : textsOf(asked.roles, 'roles').map((role) => role.trim());
        const at = asked.at === undefined ? undefined : periodOf(asked.at, 'at');
        const today = todayOf(options);
        const filters = { ...(roles === undefined ? {} : { roles }), ...(at === undefined ? {} : { at, today }) };
        options.onRead?.({ read: 'graph', conditions: { start, depth, ...filters } });
        // The forms written as one with the start; then, of one statement, the steps, each record with its participants, the cuts, the records
        // of the forms that are tags under the same roles and period, and the start's places where no record is kept: "complete" is the start's.
        const written = await formsOf(db, read, start, options);
        const { forms } = written;
        const formTags = forms.filter((f) => f.startsWith('['));
        const { rows, counts } = await readTraversal(db, { ...read, start, depth: depth as number, forms: formTags, ...filters, cap: GRAPH_CAP, participants: PARTICIPANTS_SHOWN,
            standingsAt: today, ...movedFor(options), ...saidFor(options) });
        // The record of each edge a hop may show.
        const recordsOf = new Map<Edge, (typeof rows)[number]>();
        const edgeOf = (row: (typeof rows)[number]): Edge => {
            const edge: Edge = {
                record: idOf(row), document: row.documentId, type: row.memoryType, statement: row.statement, ...standingOf(row.standing), ...noLongerHolds(row.moved, 'document'),
                event_period: spanOf(row.eventPeriod, row.eventPeriodLabel), participants: (row.participants ?? []).map(shownOf),
                ...((row.participantsOfRecord ?? 0) > PARTICIPANTS_SHOWN ? { participants_more: row.participantsOfRecord! - PARTICIPANTS_SHOWN } : {}), via: [...row.via],
                ...recordWriting(row, options),
            };
            recordsOf.set(edge, row);
            return edge;
        };
        // A step of no frontier is never taken: the one before reached no identity.
        const steps = counts.levels.flatMap((level, at) => (level.from === 0 ? [] : [{ depth: at + 1, from: level.from, edges: rows.filter((row) => row.level === at + 1).map(edgeOf) }]));
        const cuts = counts.levels.flatMap((level) => level.cut ?? []);
        const cut = cuts.map((c) => ({ entity: c.entity, records: c.records, after: [c.after[0], c.after[1]] as Id }));
        const ownRole = rows.filter((row) => row.ownRole).length;
        const unread = formTags.map((tag) => {
            const form = counts.forms?.find((f) => f.tag === tag);
            return { tag, records: form?.records ?? 0, read_here: form?.readHere ?? 0 };
        });
        const notRead = unread.reduce((n, f) => n + (f.records - f.read_here), 0);
        const places = counts.places;
        const noRelation = places === null ? undefined : `no record ${roles !== undefined || at !== undefined ? 'under these roles and dates ' : ''}lists this entity as a participant; the memory `
            + `holds its tag in ${plural(places.records, 'record')} and ${plural(places.passages, 'passage')}: read them with "entity"`;
        const envelope = (hops: GraphReply['hops'], hidden: boolean): GraphReply => ({
            start, depth: depth as number, complete: cut.length === 0 && !hidden, complete_scope: COMPLETE_SCOPE,
            ...(noRelation === undefined ? {} : { no_relation: noRelation }),
            ...(cut.length > 0 ? { cut_at: cut.slice(0, CUT_SHOWN), ...(cut.length > CUT_SHOWN ? { cut_at_more: cut.length - CUT_SHOWN } : {}),
                cut_note: `an identity in more than ${GRAPH_CAP} records${roles !== undefined || at !== undefined ? ' under these roles and dates' : ''} is followed `
                    + `through its first ${GRAPH_CAP}: read the rest with "entity" ({"tag": the identity, "list": "records", "cursor": the record cut after}), `
                    + `every record that names it${roles !== undefined || at !== undefined ? ', whatever its roles and dates' : ''}` } : {}),
            ...(at === undefined ? {} : { undated: counts.undated,
                undated_note: `records of no date, neither of their event nor of the role: counted apart, neither kept nor followed; ${openEnd(today)}` }),
            ...(roles === undefined ? {} : { roles_apply_to: ROLES_SCOPE, roles_held_by_the_entity_reached_through: { records: ownRole, of: rows.length } }),
            ...(forms.length === 0 ? {} : {
                written_as_one_with: forms.slice(0, FORMS_SHOWN).map((f) => (f.startsWith('[') ? unread.find((u) => u.tag === f)! : { word: f })),
                ...(notRead > 0 ? { written_as_one_note: `the documents write these forms as one with the start: ${plural(notRead, 'record')} of them were not read `
                    + 'here -- start a graph from each form whose records were not all read' } : {}),
            }),
            ...(hidden || cut.length > 0 ? { how_to_read_the_rest: 'narrow with "at" or "roles", start from an identity in fewer records, or read one '
                + 'identity\'s records a page at a time with "entity" ({"tag": the identity, "list": "records"})' } : {}),
            entities_reached: counts.reached, hops,
        });
        // A hop shows, in its order, the records that fit what is left of the reply, each with the values of it that no longer hold the reply has room for
        // (withRoom), none past it, a longer one left out rather than the rest with it; how many it leaves out is said, and how to read them.
        const room = REPLY_CHARACTERS - JSON.stringify(envelope(steps.map((s) => ({ depth: s.depth, from: s.from, records: s.edges.length, shown: [], not_shown: s.edges.length })), true)).length;
        const fitting = withRoom(steps.flatMap((s) => s.edges), (some) => some.reduce((n, edge) => n + JSON.stringify(edge).length + 1, 0) <= room);
        let hidden = false;
        const hops = steps.map((s) => {
            const shown = fitting.splice(0, s.edges.length).flatMap((edge, at) => {
                if (edge === null) return [];
                recordsOf.set(edge, recordsOf.get(s.edges[at]!)!);
                return [edge];
            });
            if (shown.length < s.edges.length) hidden = true;
            return { depth: s.depth, from: s.from, records: s.edges.length, shown, ...(shown.length < s.edges.length ? { not_shown: s.edges.length - shown.length } : {}) };
        });
        const shown = hops.flatMap((hop) => hop.shown.map((edge) => recordsOf.get(edge)!));
        // An identity cut is named with the record it is cut after, which lists it.
        options.onShown?.([...shown.flatMap((row) => recordFragments(row, recordWriter(row))), ...formFragments(written, FORMS_SHOWN),
            ...cuts.slice(0, CUT_SHOWN).flatMap((c) => (c.saidIn === undefined ? [] : [c.saidIn]))]);
        options.onVersions?.(markedVersions(shown));
        return envelope(hops, hidden);
    }, options);
}

// ------------------------------------------------------------------------------------------------------------- a unit's history

/** The standings in which a statement holds a value, in front or behind it in time: they say the days it held. */
const HELD = new Set(['front', 'challenged', 'earlier', 'planned']);
/** A record's id, as the stores hold it (memories_memory_id_hex32). */
const RECORD_ID = /^[0-9a-f]{32}$/;
/** A cursor's day as its number of days from 1970-01-01, a whole number the cursors' forms hold, within the calendar's years 1 to 9999. */
const DAY_MS = 86_400_000;
const dayNumberOf = (day: string): number => Date.parse(`${day}T00:00:00Z`) / DAY_MS;
const dayOfNumber = (n: number): string => new Date(n * DAY_MS).toISOString().slice(0, 10);
const [FIRST_DAY, LAST_DAY] = [dayNumberOf('0001-01-01'), dayNumberOf('9999-12-31')];
const CHANGED_NOTE = 'the identities\' classes moved and this cursor\'s are no longer kept: the unit was read again from the cursor\'s place, and a statement '
    + 'that joined it before that place is not on this pass: read the history again from its first page for it';

/** A record a call names, by its id as a reply gives it, [its Space, its id], its Space one of the read's; any other refused. */
function recordOf(value: unknown, read: StoreRead): RecordKey {
    const id = Array.isArray(value) && value.length === 2 && value.every((x) => typeof x === 'string') ? value as [string, string] : null;
    const space = id === null ? undefined : read.scope.clusterIds.find((own) => own === id[0]);
    if (id === null || space === undefined || !RECORD_ID.test(id[1])) return refuse('"record" takes a record\'s id as a reply gives it: [its Space, its id]');
    return [space, id[1]];
}

/** A history's cursor read back: its place, a day's number and a record's id, and the generation it was read at; refused unless of that form. */
function historyCursorOf(value: unknown): Resume<readonly [number, string, number]> | undefined {
    const resume = cursorOf<readonly [number, string, number]>(value, ['number', 'text', 'number']);
    if (resume === undefined) return undefined;
    const [day, record, generation] = resume.key;
    if (day < FIRST_DAY || day > LAST_DAY || !RECORD_ID.test(record) || generation < 0) refuse('"cursor" takes the value a reply gave as "next_cursor", as it gave it');
    return resume;
}

/** A statement as its history's row shows it: its day, its standing, the days it held, the last the day before it stopped, what closed it. */
function historyRowOf(s: HistoryStatement & { readonly mine: boolean }, options: ToolOptions): HistoryRow {
    const [standing, from, until, byDocument, byRecord, byDay] = s.standing ?? [null, null, null, null, null, null];
    return {
        id: [s.clusterId, s.memoryId], document: s.documentId, statement: s.statement, event_period: spanOf(s.eventPeriod, s.eventPeriodLabel), day: s.day,
        day_is: s.attested ? 'stated' : 'bound', standing, ...(standing !== null && HELD.has(standing) ? { held: { from, to: until === null ? null : dayBefore(until) } } : {}),
        ...(byRecord === null && byDocument === null ? {} : { closed_by: { record: byRecord === null || s.closer === null ? null : [s.closer, byRecord], document: byDocument, day: byDay } }),
        ...besideMembers(s.standing),
        ...writingOf({ versionAt: s.versionAt, dayOrder: s.dayOrder, speaker: s.speaker, source: s.source, host: s.host, ownerKind: s.ownerKind, ownerId: s.ownerId,
            version: s.version, mine: s.mine }, options),
    };
}

/**
 * The history of a unit, named by one of its records: each of its statements the reader may read, a row each, the latest stated first, with
 * where it stands in the unit at the caller's today; a page at a time, the cursor a statement's place and the generation it was read at, so
 * that a unit stays one between pages while the project keeps that generation; a statement longer than a reply in parts.
 */
export function unitHistory(db: Executor, read: StoreRead & ClassRead, call: ToolCall, options: ToolOptions = {}): Promise<HistoryReply | ToolError> {
    return answer(async () => {
        const asked = onlyKeys(call, ['record', 'cursor'], 'unit_history');
        const record = recordOf(asked.record, read);
        const resume = historyCursorOf(asked.cursor);
        const today = todayOf(options);
        options.onRead?.({ read: 'unit_history', conditions: { record } });
        const at = resume === undefined ? undefined : [dayOfNumber(resume.key[0]), resume.key[1]] as const;
        const place = at === undefined ? {} : resume?.part === undefined ? { after: at } : { at };
        const page = await readUnitHistory(db, { ...read, ...saidFor(options), day: today, generation: read.generation ?? 0, record, rows: RECORDS_PAGE, ...place,
            ...(resume === undefined ? {} : { cursorAt: resume.key[2] }) });
        if (!page.found) return refuse('"record" names no record of a type this reader may read: give a record\'s id as a reply gives it, [its Space, its id]', 'record_not_found');
        const rows = page.statements.map((s) => historyRowOf(s, options));
        const keys = new Map(rows.map((row, n): [HistoryRow, Cursor] => [row, [dayNumberOf(page.statements[n]!.day), page.statements[n]!.memoryId, page.generation]]));
        // A cursor whose generation is gone reads on at the request's from its place, and says so: its place is where the page resumes.
        const changed = resume !== undefined && resume.key[2] !== page.generation;
        const resumed = resume === undefined ? undefined : { ...resume, key: [resume.key[0], resume.key[1], page.generation] as Cursor };
        return pageOf(rows, page.next !== null, (row) => keys.get(row)!, resumed, (some, left, cursor, part): HistoryReply => ({
            unit: page.words, day: today, total: page.total, returned: some.length, complete: !left, ...(cursor === undefined ? {} : { next_cursor: cursor }),
            ...(changed ? { unit_changed: true as const, changed_note: CHANGED_NOTE } : {}), rows: [...some], ...(part === undefined ? {} : { part, part_note: PART_NOTE }),
        }), (n) => options.onShown?.([...(page.wordsIn === null ? [] : [page.wordsIn]), ...page.statements.slice(0, n).flatMap((s) => [s.saidIn, ...s.marksIn ?? []])]));
    }, options);
}

// ------------------------------------------------------------------------------------------------------------- the nearest records

/** The vector of a question the caller masked and embedded, in the embedding space named: what the search for the nearest records takes. */
export type RecordSearchCall = { readonly vector: readonly number[]; readonly embeddingModel: string };

/** The records of any type nearest a question by meaning: the best RECORD_SEARCH_BEST, said to be no complete set. */
export function recordSearch(db: Executor, read: StoreRead & ClassRead, call: RecordSearchCall | ToolCall, options: ToolOptions = {}): Promise<RecordSearchReply | ToolError> {
    return answer(async () => {
        const asked = onlyKeys(call, ['vector', 'embeddingModel'], 'record_search');
        const embeddingModel = textOf(asked.embeddingModel, 'embeddingModel');
        if (!Array.isArray(asked.vector) || !asked.vector.every((x) => typeof x === 'number' && Number.isFinite(x))) refuse('"vector" takes the question\'s vector, its numbers');
        const rows = await searchRecords(db, { ...read, vector: asked.vector as number[], embeddingModel, day: todayOf(options), generation: read.generation ?? 0, ...movedFor(options) });
        const found = rows.map((row) => ({
            id: idOf(row), document: row.documentId, type: row.memoryType, statement: row.statement, fields: row.fields,
            event_period: spanOf(row.eventPeriod, row.eventPeriodLabel), distance: Number(row.distance), ...dayShown(row), ...markOf(row.standing), ...noLongerHolds(row.moved, 'document'),
            ...writingOf({ ...row, version: row.documentVersion ?? null }, options),
        }));
        const reply = (some: readonly (typeof found)[number][]): RecordSearchReply => ({
            best: RECORD_SEARCH_BEST, returned: some.length, complete: false,
            note: 'the records nearest the question by meaning, the best only: not a complete set -- "records" reads a type whole',
            ...(some.length < found.length ? { not_shown: found.length - some.length } : {}), records: [...some],
        });
        // The nearest that fit, in their order, each with the values of it that no longer hold the reply has room for (withRoom), none past the cap: a
        // record longer than what is left is counted among those not shown.
        const fitting = withRoom(found, (some) => weigh(reply(some)) <= REPLY_CHARACTERS);
        const shown = rows.filter((_, at) => fitting[at] !== null);
        options.onShown?.(shown.flatMap((row) => recordFragments(row, row)));
        options.onVersions?.(markedVersions(shown));
        return reply(fitting.filter((record) => record !== null));
    }, options);
}

/** The tools by the names an agent calls them by. */
export const TOOLS = { records, entity, graph, unit_history: unitHistory, read: readPage, record_search: recordSearch } as const;
