// A request's reads of the memory and whether an answer that rests on them is complete (agent.ts, serve.ts). A read is whole in its tool's
// own words: a list read from its first page to a reply that says "complete", its set the conditions its tool handed the store, a graph whose
// reply says so, an identity's summary that leaves out none of its lists, a computation on lines of tables whose reply shows its result
// whole, a search never; the first context's list of documents, each document's entry a point it shows whole, its set where it lists every
// one the reader may read; its catalog, every version, whole. An answer of the memory rests on the reads that showed the rows it lists -- a
// computation answered in clear by its step among them -- and the values its text writes, and on what its handles' computations read. It is
// complete where it rests on a read and on none that is partial, and names each partial one by its set's first read.

import {
    CATALOG_SET, LISTED_SET, SEARCH_BESIDE, handlesIn, memoryReads, restOf, shownKey, valuesIn, type AnswerPartialRead, type AnswerUnitStatedTwice, type LedgerSummary, type LedgerTwice,
    type Resting, type AgentToolName, type ShownRow,
} from '../../../../packages/masker-wire/src/index.ts';
import { askedAlike } from '../repositories/nameTags.ts';
import type { AnswerRows, ReadDocument } from '../repositories/storeReads.ts';
import type { ReadSet } from '../search/tools.ts';
import type { RestingRow } from './contract.ts';
import { numberedRows, type ContextDocument, type ContextVersion, type PromptRow } from './prompts.ts';
import { sortedJsonText } from '../jsonText.ts';

/** A row a reply showed, by its address, and its key: the read ledger's rule's (packages/masker-wire, ledger.ts). */
export { shownKey, type ShownRow, type Resting };

/** What a row an answer rests on rested on, where its showing rested on any (ShownRows): what a chat's thread keeps for a turn asked again. */
export type RestedOn = readonly [row: ShownRow, support: readonly ShownRow[], documents: readonly ReadDocument[]];

/** The call a read of the first context's catalog names, which tells its partial read from the first context's list of documents'. */
export const CATALOG_CALL: Readonly<Record<string, unknown>> = Object.freeze({ catalog: true });

/**
 * Whether the second read still reads a row an answer rests on -- a passage, a line, a record, a document at the version read; a step's and
 * a version of the catalog's always -- with every passage and record its showing rested on (ShownRows, supportOf) and every document, at the
 * version read or, where none was kept, at any (documentsOf).
 */
export const stillReads = (read: Pick<AnswerRows, 'passages' | 'documents' | 'lines' | 'records' | 'supports' | 'briefs'>, shown: Pick<ShownRows, 'supportOf' | 'documentsOf'>) =>
    (row: RestingRow): boolean => {
        const at = restingShown(row);
        if (at === null) return true;
        const own = at.kind === 'passage' ? read.passages.has(`${at.documentId} ${at.ordinal}`)
            : at.kind === 'line' ? read.passages.has(read.lines.get(`${at.documentId} ${at.tableNo} ${at.lineNo}`) ?? '')
                : at.kind === 'record' ? read.records.has(`${at.clusterId} ${at.memoryId}`) : at.kind === 'type' || read.briefs.has(at.documentId);
        return own && shown.supportOf(at).every((s) => (s.kind === 'passage' ? read.passages.has(`${s.documentId} ${s.ordinal}`)
            : s.kind === 'record' && read.supports.has(`${s.clusterId} ${s.memoryId}`)))
            && shown.documentsOf(at).every(([d, version]) => read.documents.has(d) && (version === null || read.documents.get(d) === version));
    };

/** What the showing of each row an answer rests on rested on (ShownRows): the rows' that rested on any, each with it. */
export const restedOnOf = (restsOn: readonly RestingRow[], shown: Pick<ShownRows, 'supportOf' | 'documentsOf'>): RestedOn[] => restsOn.flatMap((row) => {
    const at = restingShown(row);
    if (at === null) return [];
    const [support, documents] = [shown.supportOf(at), shown.documentsOf(at)];
    return support.length + documents.length === 0 ? [] : [[at, support, documents] as const];
});

/** A row shown, its members in the order its kind writes them, which its key reads them in (shownKey). */
const inKeyOrder = (row: ShownRow): ShownRow => (row.kind === 'passage' ? { kind: 'passage', documentId: row.documentId, ordinal: row.ordinal }
    : row.kind === 'record' ? { kind: 'record', clusterId: row.clusterId, memoryId: row.memoryId }
        : row.kind === 'line' ? { kind: 'line', documentId: row.documentId, tableNo: row.tableNo, lineNo: row.lineNo }
            : row.kind === 'type' ? { kind: 'type', typeId: row.typeId, version: row.version } : { kind: 'brief', documentId: row.documentId });

/** A row an answer rests on as a reply showed it: a passage, a record, a table's line, a document's brief, a version of the catalog; none for a step's. */
export const restingShown = (row: RestingRow): ShownRow | null => ('ordinal' in row ? { kind: 'passage', documentId: row.documentId, ordinal: row.ordinal }
    : 'recordId' in row ? { kind: 'record', clusterId: row.spaceId, memoryId: row.recordId }
        : 'line' in row ? { kind: 'line', documentId: row.documentId, tableNo: row.table, lineNo: row.line }
            : 'typeId' in row ? { kind: 'type', typeId: row.typeId, version: row.version }
                : 'step' in row ? null : { kind: 'brief', documentId: row.documentId });

const isObject = (x: unknown): x is Record<string, unknown> => x !== null && typeof x === 'object' && !Array.isArray(x);

/**
 * The rows given in parts, each joined from its parts once its last part is read: the row as its list writes it, so that a page's table
 * given in parts shows its lines. A part that starts the row again, or another row's, drops the parts read so far.
 */
export class RowParts {
    readonly #parts = new Map<string, Map<number, string>>();
    /** The row a reply's part completes, joined and read as JSON; null for a reply of no part, a part that is not the last, or a gap. */
    joined(reply: Record<string, unknown>): unknown {
        const part = reply.part;
        if (!isObject(part) || !Array.isArray(part.row) || typeof part.text !== 'string' || !Number.isSafeInteger(part.from) || !Number.isSafeInteger(part.characters)) return null;
        const key = JSON.stringify([reply.document ?? null, reply.type ?? null, reply.list ?? null, part.row]);
        const from = part.from as number;
        if (from === 0 || part.restarted === true) this.#parts.set(key, new Map());
        const pieces = this.#parts.get(key);
        if (pieces === undefined) return null;
        pieces.set(from, part.text);
        if (from + part.text.length !== part.characters) return null;
        let text = '';
        for (let piece = pieces.get(0); piece !== undefined; piece = pieces.get(text.length)) text += piece;
        this.#parts.delete(key);
        if (text.length !== part.characters) return null;
        try { return JSON.parse(text); } catch { return null; }
    }
}

/** The lists behind a unit's front, each with its newest records. */
const UNIT_LISTS = ['challenged', 'earlier', 'corrected', 'proposed', 'planned', 'unplaced'] as const;

/**
 * The rows the request's replies showed, each once, in the order first shown, the newest last: what an answer may rest on and the next search's
 * source, the briefs an agent's first context listed among them (`list`); beside them the lines a computation's notice named, which an answer
 * may rest on and no search reads as its source. What the answer goes with is told apart, by each reply (search/written.ts, Fragment), since a
 * reply gives words no row of these is, a role's or a form's.
 */
export class ShownRows {
    readonly #rows = new Map<string, ShownRow>();
    readonly #named = new Map<string, ShownRow>();
    readonly #listed = new Set<string>();
    readonly #support = new Map<string, ShownRow[]>();
    readonly #documents = new Map<string, ReadDocument[]>();
    readonly parts = new RowParts();
    /**
     * A row shown, with what its showing rests on beside it: the passages and records -- what displaced it, the copies its writer's same words
     * fold into it, what closed it, what stands beside it, what holds now in its place, a unit's row's other records -- and the documents, at the
     * versions read or any.
     */
    add(row: ShownRow, support: readonly ShownRow[] = [], documents: readonly ReadDocument[] = []): void {
        const key = shownKey(row);
        if (!this.#rows.has(key)) this.#rows.set(key, row);
        this.#listed.delete(key);
        if (support.length > 0) this.#support.set(key, [...new Map([...this.#support.get(key) ?? [], ...support].map((s) => [shownKey(s), s])).values()]);
        if (documents.length > 0) this.#documents.set(key, [...new Map([...this.#documents.get(key) ?? [], ...documents].map((d) => [d[0], d])).values()]);
    }
    /** A document's brief an agent's first context lists, where no row shown is it: a row an answer may rest on, its source's like any. */
    list(row: ShownRow): void {
        const key = shownKey(row);
        if (this.#rows.has(key)) return;
        this.#rows.set(key, row);
        this.#listed.add(key);
    }
    /** Whether a row is a brief the first context listed and no reply showed. */
    listed(row: ShownRow): boolean {
        return this.#listed.has(shownKey(row));
    }
    /** The passages and records a row's showing rests on, each shown beside it: none for a row shown alone. */
    supportOf(row: ShownRow): readonly ShownRow[] {
        return this.#support.get(shownKey(row)) ?? [];
    }
    /** The documents a row's showing rests on, each at the version read or, where none was kept, at any: none for a row shown alone. */
    documentsOf(row: ShownRow): readonly ReadDocument[] {
        return this.#documents.get(shownKey(row)) ?? [];
    }
    /** A line a notice named: one an answer may rest on, never a search's source. */
    name(row: ShownRow): void {
        this.#named.set(shownKey(row), row);
    }
    has(row: ShownRow): boolean {
        return this.#rows.has(shownKey(row)) || this.#named.has(shownKey(row));
    }
    get rows(): readonly ShownRow[] {
        return [...this.#rows.values()];
    }
    /**
     * The rows an answer rested on, each with what its showing rested on, as a chat's thread keeps them (RestedOn): each row's members in the
     * order its key reads them, whatever order its store gave them back in.
     */
    static of(rested: readonly RestedOn[]): ShownRows {
        const shown = new ShownRows();
        for (const [row, support, documents] of rested) shown.add(inKeyOrder(row), support.map(inKeyOrder), documents);
        return shown;
    }
    /** Every row an answer may rest on by its address: those shown, then the lines a notice named and no reply showed. */
    get citable(): readonly ShownRow[] {
        return [...this.#rows.values(), ...[...this.#named].flatMap(([key, row]) => (this.#rows.has(key) ? [] : [row]))];
    }
}

/** A table's line as a page shows it, "3: a | b", by its number in its table. */
const LINE_NUMBER = /^(\d+): /;

/** A record's id as a reply gives it, [its Space, its id], as a row shown; none for another value. */
const recordShown = (id: unknown): ShownRow[] => (Array.isArray(id) && typeof id[0] === 'string' && typeof id[1] === 'string'
    ? [{ kind: 'record', clusterId: id[0], memoryId: id[1] }] : []);

/** What a record's mark says of what of it no longer holds (search/rows.ts, noLongerHolds): what holds now, or the other statements that say so. */
const saidOf = (r: Readonly<Record<string, unknown>>, member: 'now' | 'proved_by'): Array<Record<string, unknown>> => (Array.isArray(r.no_longer_holds) ? r.no_longer_holds : [])
    .flatMap((m: unknown) => (isObject(m) && Array.isArray(m[member]) ? m[member].filter(isObject) : []));

/**
 * What a record's marks name (search/tools.ts, RecordMark): the document of each statement standing beside it, of the one that closed it and
 * of each that says what of it no longer holds, and the record of each where the reply gives it with its Space -- what its showing rests on.
 */
function marksOf(r: Readonly<Record<string, unknown>>): Pick<Shown, 'support' | 'documents'> {
    const named = [...SEARCH_BESIDE.flatMap((why) => (Array.isArray(r[why]) ? r[why] as unknown[] : [])), r.closed_by, ...saidOf(r, 'now'), ...saidOf(r, 'proved_by')].filter(isObject);
    return { support: named.flatMap((b) => recordShown(b.record)), documents: named.flatMap((b): ReadDocument[] => (typeof b.document === 'string' ? [[b.document, null]] : [])) };
}

/** A row a reply showed, with what its showing rests on: the passages and records it shows beside it, and documents, at the versions read or at any. */
export type Shown = { readonly row: ShownRow; readonly support: readonly ShownRow[]; readonly documents: readonly ReadDocument[] };

/**
 * The rows a tool's reply shows: a search's passages and their briefs, records, a table's lines, a page's passages and its tables' lines, an
 * identity's passages, a graph's records; a row given in parts by the reply that holds its last part, a page's table read in its lines where
 * `parts` joined it.
 */
export function shownBy(reply: unknown, parts?: RowParts): ShownRow[] {
    return shownWith(reply, parts).map((s) => s.row);
}

/**
 * The rows a tool's reply shows (shownBy), each with what its showing rests on: a record with what its marks name, then each record that states
 * what holds now in its place; a record of a unit's row with every other record the row names, the front it shows being formed of them all.
 */
export function shownWith(reply: unknown, parts?: RowParts): Shown[] {
    if (!isObject(reply) || 'error' in reply) return [];
    const shown: Shown[] = [];
    const alone = (row: ShownRow) => shown.push({ row, support: [], documents: [] });
    const record = (id: unknown, marked?: unknown) => {
        for (const row of recordShown(id)) shown.push({ row, ...(isObject(marked) ? marksOf(marked) : { support: [], documents: [] }) });
        if (isObject(marked)) for (const now of saidOf(marked, 'now')) for (const row of recordShown(now.record)) alone(row);
    };
    const line = (documentId: string, tableNo: unknown, lineNo: unknown) => {
        if (Number.isSafeInteger(tableNo) && (tableNo as number) >= 1 && Number.isSafeInteger(lineNo)) alone({ kind: 'line', documentId, tableNo: tableNo as number, lineNo: lineNo as number });
    };
    const passage = (documentId: unknown, ordinal: unknown) => {
        if (typeof documentId === 'string' && Number.isSafeInteger(ordinal)) alone({ kind: 'passage', documentId, ordinal: ordinal as number });
    };
    // A unit's row names its records: each value's of its front and its occurrence's, and the newest of each list behind it.
    const unit = (r: unknown) => {
        if (!isObject(r)) return;
        const named: ShownRow[] = [];
        const saidBy = (v: unknown) => { if (isObject(v) && Array.isArray(v.said_by)) for (const x of v.said_by) if (isObject(x)) named.push(...recordShown(x.id)); };
        for (const values of isObject(r.front) ? Object.values(r.front) : []) for (const v of Array.isArray(values) ? values : []) saidBy(v);
        saidBy(r.occurrence);
        for (const list of UNIT_LISTS) { const l = r[list]; if (isObject(l) && Array.isArray(l.newest)) for (const id of l.newest) named.push(...recordShown(id)); }
        for (const row of named) shown.push({ row, support: named.filter((other) => shownKey(other) !== shownKey(row)), documents: [] });
    };
    const page = typeof reply.document === 'string' ? reply.document : null;
    const pagePassage = (p: unknown) => {
        if (!isObject(p) || page === null) return;
        passage(page, p.passage);
        for (const text of Array.isArray(p.lines) ? p.lines : []) line(page, p.table, Number(LINE_NUMBER.exec(String(text))?.[1]));
    };
    for (const r of Array.isArray(reply.rows) ? reply.rows : []) {
        if (!isObject(r)) continue;
        if (reply.type === 'table_line') {
            if (typeof r.document === 'string') line(r.document, r.table, r.line);
        } else if (typeof r.documentId === 'string' && Number.isSafeInteger(r.ordinal)) {
            passage(r.documentId, r.ordinal);
            if (r.brief !== null && r.brief !== undefined) alone({ kind: 'brief', documentId: r.documentId });
        } else if (isObject(r.front)) unit(r);
        else record(r.id, r);
    }
    if (page !== null && Array.isArray(reply.passages)) for (const p of reply.passages) pagePassage(p);
    if (reply.list === 'passages' && Array.isArray(reply.passages)) for (const p of reply.passages) if (isObject(p)) passage(p.document, p.passage);
    if (Array.isArray(reply.records)) for (const r of reply.records) if (isObject(r)) record(r.id, r);
    if (Array.isArray(reply.hops)) {
        for (const hop of reply.hops) if (isObject(hop) && Array.isArray(hop.shown)) for (const edge of hop.shown) if (isObject(edge)) record(edge.record, edge);
    }
    // A row given in parts is shown once its last part is: by its key, of the shape its list writes it in; a unit's statement, whose key is
    // its place, by the id its row holds, read once its parts are joined.
    const part = reply.part;
    const placed = isObject(part) && Array.isArray(part.row) && typeof part.row[0] === 'number' && page === null && reply.list === undefined;
    // A records row's key: its type's id, its unit's digest and the generation; its records read once its parts are joined.
    const unitKeyed = isObject(part) && Array.isArray(part.row) && part.row.length === 3 && typeof part.row[1] === 'string' && typeof part.row[2] === 'number';
    // An identity's record, keyed by its id: its marks read once its parts are joined.
    const listed = reply.list === 'records';
    if (isObject(part) && Array.isArray(part.row) && typeof part.text === 'string' && Number(part.from) + part.text.length === part.characters) {
        const key = part.row;
        if (reply.type === 'table_line' && typeof key[0] === 'string') line(key[0], key[1], key[2]);
        else if (page !== null) pagePassage(parts?.joined(reply) ?? { passage: key[0] });
        else if (placed) { const row = parts?.joined(reply); record(isObject(row) ? row.id : undefined, row); }
        else if (unitKeyed) unit(parts?.joined(reply));
        else if (reply.list === 'passages') passage(key[0], key[1]);
        else if (listed) record(key, parts?.joined(reply));
        else if (reply.list !== 'candidates') record(key);
    } else if (page !== null || placed || unitKeyed || listed) parts?.joined(reply);
    return shown;
}

/** The lines a computation's notice names, each value's of each unit stated twice: rows an answer may rest on, no search's source. */
export function namedBy(reply: unknown): ShownRow[] {
    if (!isObject(reply) || !isObject(reply.lines)) return [];
    return Object.values(reply.lines).flatMap((said) => (isObject(said) && Array.isArray(said.units_stated_twice) ? said.units_stated_twice : []))
        .flatMap((unit: unknown) => (isObject(unit) && Array.isArray(unit.values) ? unit.values : []))
        .flatMap((at: unknown): ShownRow[] => (isObject(at) && typeof at.document === 'string' && Number.isSafeInteger(at.table) && Number.isSafeInteger(at.line)
            ? [{ kind: 'line', documentId: at.document, tableNo: at.table as number, lineNo: at.line as number }] : []));
}

/** The rows a reply shows kept, each with what its showing rests on, and the lines its notice names. */
export function keepShown(reply: unknown, shown: ShownRows): void {
    for (const { row, support, documents } of shownWith(reply, shown.parts)) shown.add(row, support, documents);
    for (const row of namedBy(reply)) shown.name(row);
}

/**
 * The units stated twice a computation's reply names, and how many more each of its places counted than it shows, by the lines the place
 * read as its tool reads them: two computations, or two places, that read the same lines count their units once.
 */
type Twice = { readonly units: readonly AnswerUnitStatedTwice[]; readonly more: ReadonlyMap<string, number> };
const NO_TWICE: Twice = Object.freeze({ units: Object.freeze([]), more: new Map<string, number>() });

/**
 * The units stated twice a computation's reply names, as the answer member writes them, and those past the ones each place shows, by the
 * lines the place handed the store: a place no set was told of counts apart.
 */
function statedTwiceIn(reply: Record<string, unknown>, lines: ReadSets['lines'], step: number): Twice {
    if (!isObject(reply.lines)) return NO_TWICE;
    const line = (at: unknown) => (isObject(at) ? [{ documentId: String(at.document), table: Number(at.table), line: Number(at.line), value: (at.value ?? null) as string | null,
        day: (at.day ?? null) as string | null }] : []);
    const more = new Map<string, number>();
    const units = Object.entries(reply.lines).flatMap(([place, said]) => {
        if (!isObject(said) || !Array.isArray(said.units_stated_twice)) return [];
        if (typeof said.units_stated_twice_total === 'number' && said.units_stated_twice_total > said.units_stated_twice.length) {
            const set = lines[place];
            more.set(set === undefined ? `#${step}\u0000${place}` : setKeyOf(set), said.units_stated_twice_total - said.units_stated_twice.length);
        }
        return said.units_stated_twice.flatMap((unit: unknown) => {
            if (!isObject(unit) || typeof unit.unit !== 'string' || !Array.isArray(unit.values)) return [];
            return [{ unit: unit.unit, values: unit.values.flatMap(line), ...(typeof unit.values_total === 'number' ? { valuesTotal: unit.values_total } : {}) }];
        });
    });
    return units.length === 0 && more.size === 0 ? NO_TWICE : { units, more };
}

/**
 * Whether a call read the memory -- rows, records, pages, entities; a computation only where it took lines of tables, its reply's "lines" --
 * and the members that hold what it read, never what repeats the call: a type or a tag asked, a graph's start and an edge's way, a
 * document asked, a selection's rows the call listed. A refusal reads nothing.
 */
export function readOf(name: string, reply: unknown): { readonly read: boolean; readonly data: unknown } {
    if (!isObject(reply) || typeof reply.error === 'string') return { read: false, data: null };
    const members = (...keys: string[]) => keys.map((key) => reply[key] ?? null);
    switch (name as AgentToolName) {
        case 'records': return { read: true, data: members('rows', 'tables', 'their_first_lines', 'roles_written', 'part') };
        case 'unit_history': return { read: true, data: members('rows', 'part') };
        case 'entity': return { read: true, data: members('places', 'roles', 'written_as_one_with', 'likely_same_entity', 'shares_one_word', 'records', 'passages', 'candidates', 'part') };
        case 'graph': {
            const hops = Array.isArray(reply.hops) ? reply.hops : [];
            const edges = hops.flatMap((hop) => (isObject(hop) && Array.isArray(hop.shown) ? hop.shown : [])).map((edge) => (isObject(edge) ? { ...edge, via: null } : null));
            return { read: true, data: [edges, reply.written_as_one_with ?? null] };
        }
        case 'read': return { read: true, data: members('passages', 'part') };
        case 'search': return { read: true, data: members('rows') };
        case 'record_search': return { read: true, data: members('records') };
        case 'private': {
            if (!isObject(reply.lines)) return { read: false, data: null };
            const said = Object.values(reply.lines).map((lines) => (isObject(lines) ? [lines.their_first_lines ?? null, lines.first_cells_taken ?? null, lines.units_stated_twice ?? null] : null));
            // A selection's rows are the lines read where the call took its rows from them, and the call's own rows shown back where it listed them.
            const taken = reply.lines.rows !== undefined || reply.lines.left !== undefined ? reply.rows ?? null : null;
            return { read: true, data: [said, taken] };
        }
        default: return { read: false, data: null };
    }
}

/** A read an answer rests on that did not read its set whole, as the answer member names it (packages/masker-wire, answer.ts). */
export type PartialRead = AnswerPartialRead;
type PartialWhy = PartialRead['why'];

/** Whether an answer is complete, and the partial reads it rests on, by their steps. */
export type Completeness = { readonly complete: boolean; readonly partialReads: readonly PartialRead[] };

/** An answer that is not the memory's, and the end of no answer: resting on no read, never complete, no read named. */
export const RESTS_ON_NO_READ: Completeness = Object.freeze({ complete: false, partialReads: Object.freeze([]) });


/** A JSON text whose objects' keys are sorted (jsonText.ts): two values written alike, whatever order their keys came in; one absent, null. */
const canonical = (value: unknown): string => sortedJsonText(value ?? null);

/**
 * Letters A to Z in lower case, and no other: what lower() makes of them where the locale's case data lowers each to its a to z, as the
 * clusters' locales here and in the CI do, so that two texts equal so match alike; a letter the store lowers beyond these keys two sets,
 * never one set read too wide. A locale that lowered I otherwise would read apart two texts the ledger keys as one set.
 */
const lowerAscii = (x: unknown): unknown => (typeof x === 'string' ? x.replace(/[A-Z]/gu, (c) => c.toLowerCase()) : x);
/**
 * A column's name as the store compares it, lower(btrim(name)): btrim takes the spaces at its ends and no other blank. The end's run tried
 * where it begins alone: tried from each of its places, a long run costs its length squared.
 */
const columnName = (x: unknown): unknown => lowerAscii(typeof x === 'string' ? x.replace(/^ +|(?<=[^ ]) +$/gu, '') : x);
const listOf = (x: unknown): readonly unknown[] => (Array.isArray(x) ? x : [x]);
/** A list the store reads as a set -- one of, each of, none of --, each item once, in one order. */
function asSet(items: readonly unknown[]): unknown[] {
    const byKey = new Map(items.map((item) => [canonical(item), item]));
    return [...byKey.keys()].sort().map((key) => byKey.get(key));
}
/** An identity as the store finds it, by its tag's letters: a name under any of its tags. */
const identity = (x: unknown): unknown => (typeof x === 'string' ? askedAlike(x) : x);
/** A text as the store asks it: its names under any of their tags, where it asks them so (repositories/nameTags.ts, asRowsWrite). */
const askedText = (x: unknown): unknown => lowerAscii(identity(x));
const textsAsSet = (x: unknown) => asSet(listOf(x).map(askedText));
const columnRef = (x: unknown) => (isObject(x) && Array.isArray(x.names) ? { ...x, names: x.names.map(columnName) } : x);

/**
 * How the store compares each condition a read hands it (repositories/storeReads.ts), so that spellings it reads alike key one set: an identity,
 * and each text by itself, as the store asks it; a column's names as it lowers and trims them, a name's tag among them as written, since of two columns
 * it reads the one that writes the very tag; the lists it reads as sets; the labels a reader sees beside each line, which change no line read, aside. A
 * condition not named here is keyed as given. Every condition is kept, two on one column among them.
 */
const AS_THE_STORE_READS: Readonly<Record<string, (value: unknown) => unknown>> = {
    participant: identity, mentions: identity, tag: identity, start: identity,
    documentIds: (x) => asSet(listOf(x)), pages: (x) => asSet(listOf(x)), tables: (x) => asSet(listOf(x)), lines: (x) => asSet(listOf(x)),
    skip: (x) => asSet(listOf(x)), containsAll: textsAsSet, containsAny: textsAsSet, roles: textsAsSet, role: askedText,
    fieldEquals: (x) => asSet(listOf(x).map((f) => (isObject(f) ? { ...f, value: askedText(f.value) } : f))),
    fieldHolds: (x) => asSet(listOf(x).map((f) => (isObject(f) ? { ...f, text: askedText(f.text) } : f))),
    cells: (x) => asSet(listOf(x).map((c) => (isObject(c) ? { ...c, column: columnName(c.column), texts: textsAsSet(c.texts) } : c))),
    value: columnRef, unit: columnRef, labels: () => undefined,
};

/** A set's key: its read and every condition its tool handed the store, as the store reads them, whatever order they came in. */
export function setKeyOf(set: ReadSet): string {
    const conditions: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(set.conditions)) {
        const read = Object.hasOwn(AS_THE_STORE_READS, name) ? AS_THE_STORE_READS[name]!(value) : value;
        if (read !== undefined) conditions[name] = read;
    }
    return `${set.read}\u0000${canonical(conditions)}`;
}


/** A page of a list: the cursor its call wrote, none for the first page; the cursor its reply gave; whether it says "complete". */
type Page = { readonly cursor: string | null; readonly next: string | null; readonly complete: boolean };

/**
 * A read of the memory: its step and tool, the set it reads (a list's, its pages one set; a search's or a computation's, its own), whether it
 * is whole and why not, its call but its cursor, the rows it showed, the values it held, the units two documents state it named; a computation
 * answered in clear, which an answer cites by its step; of the first context's list, its document's title.
 */
type Read = {
    readonly step: number; readonly tool: AgentToolName; readonly set: string; readonly why: PartialWhy; readonly call?: Readonly<Record<string, unknown>>;
    readonly whole: () => boolean; readonly rows: ReadonlySet<string>; readonly values: ReadonlySet<string>; readonly twice: Twice; readonly inClear: boolean;
    readonly title?: string;
};

/**
 * The sets a call read, as its tool handed them to the store (search/tools.ts, ReadSet): its own, null where its read is a set of its own --
 * a search, a computation, a refusal --, and the lines each place of a computation on lines of tables read.
 */
export type ReadSets = { readonly set: ReadSet | null; readonly lines: Readonly<Partial<Record<string, ReadSet>>> };

/** What a computation, or one branch of a choice, computes with: the values and the earlier handles. */
type Operands = { readonly values: readonly string[]; readonly handles: readonly string[] };
/** A computation that returned a handle: whether it took lines of tables as rows, what it computes with, and a choice's two branches apart. */
type Computation = Operands & { readonly lines: boolean; readonly branches?: readonly Operands[]; readonly twice: Twice };

/**
 * The members a computation's call computes with, by the grammar its tool reads (private.ts, readCall): its operands -- "values", a listed
 * row's "value", "threshold", "a" and "b" --, the earlier results it takes as rows, and a choice's condition; a choice's two branches apart,
 * one of which it gives. A listed row's "id" and "label" name the row and compute nothing; lines of tables count by the lines it took.
 */
function computedWith(call: Readonly<Record<string, unknown>>): Operands & { readonly branches?: readonly Operands[] } {
    const rows = (input: unknown) => (Array.isArray(input) ? input.map((row) => (isObject(row) ? row.value : null)) : typeof input === 'string' ? input : null);
    const operands = (...members: unknown[]): Operands => {
        const written = JSON.stringify(members);
        return { values: valuesIn(written), handles: handlesIn(written) };
    };
    const branches = call.when_true === undefined && call.when_false === undefined ? {} : { branches: [operands(call.when_true), operands(call.when_false)] };
    return { ...operands(call.values, call.threshold, call.a, call.b, call.condition, rows(call.rows), rows(call.left), rows(call.right)), ...branches };
}

/** Whether an identity's summary leaves a part of one of its lists out: its places, roles, forms or candidates past what it shows. */
function cutSummary(reply: Record<string, unknown>): boolean {
    const all = (list: unknown, total: unknown) => total === undefined || (Array.isArray(list) && list.length === total);
    return !all(reply.places, reply.places_total) || !all(reply.roles, reply.roles_total) || reply.written_as_one_with_total !== undefined
        || reply.likely_same_entity_total !== undefined || reply.shares_one_word_total !== undefined || reply.more_candidates !== undefined;
}

/** Whether a list's pages read it whole: from its first page, each next page by the cursor the one before gave, to a reply that says "complete". */
function wholeList(pages: readonly Page[]): boolean {
    const visited = new Set<string | null>();
    const queue: Array<string | null> = [null];
    while (queue.length > 0) {
        const cursor = queue.shift()!;
        if (visited.has(cursor)) continue;
        visited.add(cursor);
        const at = pages.filter((page) => page.cursor === cursor);
        if (at.some((page) => page.complete)) return true;
        for (const page of at) if (page.next !== null) queue.push(page.next);
    }
    return false;
}

/**
 * A request's reads as its tools returned them, and the computations that returned its handles. At step 0, the request's first search,
 * whose rows the answer may cite by number, its first context's list of documents, and its first context's summary of each entity of the
 * question.
 */
export class ReadLedger {
    readonly #reads: Read[] = [];
    readonly #lists = new Map<string, Page[]>();
    readonly #computations = new Map<string, Computation>();
    readonly #parts = new RowParts();

    /**
     * A request's ledger: the first search's rows, each passage and its document's brief, and the values its prompt writes under their numbers, read
     * off that text (numberedRows), so that none it left out is among them; the first context's list of documents as
     * "records" reads a list, a read of each document's entry -- its brief, its title and what it and its kind write -- of one set, whole where it lists
     * every document the reader may read, else cut; its catalog, one read of its versions, whole or cut as that list; its summaries, each with its set.
     */
    readonly #first: ReadonlyArray<{ readonly documentId: string; readonly ordinal: number }>;

    constructor(rows: readonly PromptRow[], entities: ReadonlyArray<{ readonly tag: string; readonly summary: unknown; readonly set: ReadSet | null }> = [],
        listed?: {
            readonly documents: ReadonlyArray<Pick<ContextDocument, 'documentId' | 'title' | 'kind'>>; readonly documentsTotal: number;
            readonly versions?: ReadonlyArray<Pick<ContextVersion, 'typeId' | 'version'>>; readonly versionsTotal?: number;
        }) {
        this.#first = rows.map((row) => ({ documentId: row.documentId, ordinal: row.ordinal }));
        const shown = rows.flatMap((row): ShownRow[] => [{ kind: 'passage', documentId: row.documentId, ordinal: row.ordinal },
            ...(row.brief === null || row.brief === undefined ? [] : [{ kind: 'brief', documentId: row.documentId } as const])]);
        const values = new Set(valuesIn(numberedRows(rows)));
        this.#reads.push({ step: 0, tool: 'search', set: '#0', why: 'ranked', whole: () => false, rows: new Set(shown.map(shownKey)), values, twice: NO_TWICE, inClear: false });
        if (listed !== undefined) {
            const whole = listed.documents.length === listed.documentsTotal;
            for (const d of listed.documents) {
                this.#reads.push({
                    step: 0, tool: 'records', set: LISTED_SET, why: 'cut', whole: () => whole, twice: NO_TWICE, inClear: false,
                    rows: new Set([shownKey({ kind: 'brief', documentId: d.documentId })]), values: new Set(valuesIn(`${d.title ?? ''}\n${d.kind ?? ''}`)),
                    ...(d.title === null ? {} : { title: d.title }),
                });
            }
            const versions = listed.versions ?? [];
            if (versions.length > 0) {
                const all = versions.length === (listed.versionsTotal ?? versions.length);
                this.#reads.push({
                    step: 0, tool: 'records', set: CATALOG_SET, why: 'cut', call: CATALOG_CALL, whole: () => all, twice: NO_TWICE, inClear: false, values: new Set(),
                    rows: new Set(versions.map((v) => shownKey({ kind: 'type', typeId: v.typeId, version: v.version }))),
                });
            }
        }
        for (const { tag, summary, set } of entities) this.keep(0, 'entity', { tag }, summary, { set, lines: {} });
    }

    get reads(): number {
        return this.#reads.filter((read) => read.step > 0).length;
    }

    /** Whether a step answered a computation in clear on lines of tables: one an answer cites by its step. */
    answeredInClear(step: number): boolean {
        return this.#reads.some((read) => read.inClear && read.step === step);
    }

    /**
     * What holds an answer of the memory up, by the read ledger's rule on the reads frozen once (packages/masker-wire, ledger.ts): the
     * handles it names whose computations read the memory, and, where those or its rows are any, what it rests on.
     */
    heldUp(answer: { readonly text: string; readonly rows: readonly RestingRow[] }, handles: readonly string[]): { readonly holding: readonly string[]; readonly resting: Resting | null } {
        const frozen = this.summary([]);
        const holding = handles.filter(memoryReads(frozen));
        return { holding, resting: answer.rows.length + holding.length > 0 ? restOf(frozen, answer) : null };
    }

    /**
     * A call, its reply and the sets its tool handed the store, kept: a read where it read the memory (readOf), keyed by those sets, never by
     * the call as written; a computation by the handle it answered; what it read, given back.
     */
    keep(step: number, tool: AgentToolName, call: Readonly<Record<string, unknown>>, reply: unknown, sets: ReadSets): { readonly read: boolean; readonly data: unknown } {
        const read = readOf(tool, reply);
        if (!isObject(reply)) return read;
        const twice = tool === 'private' ? statedTwiceIn(reply, sets.lines, step) : NO_TWICE;
        const handled = tool === 'private' && typeof reply.result === 'string';
        if (handled) {
            this.#computations.set(reply.result as string, { lines: isObject(reply.lines), ...computedWith(call), twice });
        }
        const shown = shownBy(reply, this.#parts);
        if (!read.read) return read;
        const rows = new Set([...shown, ...namedBy(reply)].map(shownKey));
        const values = new Set(valuesIn(JSON.stringify(read.data) ?? ''));
        const { cursor: _, ...asked } = call;
        const add = (set: string, why: PartialWhy, whole: () => boolean, called?: Readonly<Record<string, unknown>>) => {
            this.#reads.push({ step, tool, set, why, whole, rows, values, twice, inClear: tool === 'private' && !handled, ...(called === undefined ? {} : { call: called }) });
        };
        const named = sets.set === null ? `#${step}` : setKeyOf(sets.set);
        if (tool === 'search' || tool === 'record_search') add(`#${step}`, 'ranked', () => false);
        else if (tool === 'private') { const cut = reply.rows_total !== undefined; add(`#${step}`, 'cut', () => !cut, asked); }
        else if (tool === 'graph') { const complete = reply.complete === true; add(named, 'not_complete', () => complete, asked); }
        else if (tool === 'entity' && asked.list === undefined) { const cut = cutSummary(reply); add(named, 'cut', () => !cut, asked); }
        else {
            // A list, its pages one set where their tool handed the store the same conditions, each page as it was read.
            const pages = this.#lists.get(named) ?? [];
            this.#lists.set(named, pages);
            pages.push({ cursor: call.cursor === undefined ? null : canonical(call.cursor), next: reply.next_cursor === undefined ? null : canonical(reply.next_cursor), complete: reply.complete === true });
            add(named, 'not_complete', () => wholeList(pages), asked);
        }
        return read;
    }

    /** What an answer of the memory, of this text and these rows, rests on says by the reads so far: the read ledger's rule (packages/masker-wire, ledger.ts). */
    restOf(answer: { readonly text: string; readonly rows: readonly RestingRow[] }): Resting {
        return restOf(this.summary([]), answer);
    }

    /**
     * The reads frozen as the rule reads them: each read, whole or not as its pages say now; each computation by its handle; the first
     * search's rows; and `shown`, the rows a reply showed or a notice named, which an answer cites by its address.
     */
    summary(shown: readonly ShownRow[]): LedgerSummary {
        const twice = (t: Twice): LedgerTwice => ({ units: t.units, more: [...t.more] });
        return {
            reads: this.#reads.map(({ whole, rows, values, twice: named, ...read }) => ({ ...read, whole: whole(), rows: [...rows], values: [...values], twice: twice(named) })),
            computations: [...this.#computations].map(([handle, c]) => ({ handle, lines: c.lines, values: c.values, handles: c.handles,
                ...(c.branches === undefined ? {} : { branches: c.branches }), twice: twice(c.twice) })),
            first: this.#first, shown,
        };
    }
}
