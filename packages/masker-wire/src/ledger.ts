// The read ledger's rule, one pure function the core and the masker both run: what an answer of the memory
// rests on -- the rows its model lists, each the exact row a reply showed, a computation answered in clear by its step; the values its
// text writes; its handles' computations -- and whether it is complete, the reads it rests on that are not whole and the units two
// documents state; and the documents of its first context's list it rests on or names, which its sources take. The core keeps a request's
// reads (services/core/src/answer/reads.ts) and asks it of each answer; the masker asks it of a released answer, whose text the core never
// reads, on the same reads frozen before a value opens, picks among the candidates the core listed (docs/architecture/formats/client.md, "The
// released answer") and tells the core those documents. Nothing here is a value of the user's: tags, handles and rows' ids.

import { oneWriting, parseTags } from '../../gbtag/src/grammar.ts';
import {
    PARTIAL_READ_TOOLS, PARTIAL_READ_WHYS, RESULT_TAG, isUnitStatedTwice, type AgentToolName, type AnswerFrom, type AnswerPartialRead, type AnswerRestingRow,
    type AnswerUnitStatedTwice, type ReleasedFrom,
} from './answer.ts';
import { DOCUMENT_ID, type WrittenRow } from './completion.ts';

/** A row a reply showed, by its address: a passage, a document's brief, a record, a table's line; a version of the catalog its first context lists. */
export type ShownRow =
    | { readonly kind: 'passage'; readonly documentId: string; readonly ordinal: number }
    | { readonly kind: 'brief'; readonly documentId: string }
    | { readonly kind: 'record'; readonly clusterId: string; readonly memoryId: string }
    | { readonly kind: 'line'; readonly documentId: string; readonly tableNo: number; readonly lineNo: number }
    | { readonly kind: 'type'; readonly typeId: string; readonly version: number };

export const shownKey = (row: ShownRow): string => JSON.stringify(Object.values(row));

/**
 * The set of the first context's list of documents (services/core/src/answer/reads.ts, ReadLedger): one read a document it lists, its
 * entry -- its brief, its title and the values it and its kind write --, whole where the list holds every document the reader may read.
 * '#' before no step's number, so that no other read's set -- a step's own, `#n`, or its read and conditions joined by a NUL -- is it.
 */
export const LISTED_SET = '#documents';

/**
 * The set of the first context's catalog (services/core/src/answer/reads.ts, ReadLedger): one read, its rows every version the context lists,
 * whole where it lists every version its reader may list, its partial read's call `{"catalog": true}` (CATALOG_CALL). '#' before no step's
 * number, as LISTED_SET.
 */
export const CATALOG_SET = '#types';

/**
 * The documents an agent's first context lists at most, the reader's by id, beside how many the reader may read (services/core/src/
 * repositories/storeReads.ts, readAgentContext): and so the reads of that list a summary holds at most, which bounds what a release tells.
 */
export const CONTEXT_DOCUMENTS = 40;

/**
 * The catalog's versions an agent's first context lists at most, in their types' names' and numbers' order, beside how many the catalog holds
 * (services/core/src/repositories/storeReads.ts, readAgentContext): and so the rows of that read a summary holds, and the versions a release names.
 */
export const CONTEXT_VERSIONS = 40;

/** A brief's key (shownKey), its document caught. */
const BRIEF_KEY = new RegExp(`^\\["brief","(${DOCUMENT_ID.source.slice(1, -1)})"\\]$`);
/** The document a read of the first context's list shows the entry of; none for any other read. */
const listedBy = (read: LedgerRead): string | null => (read.set === LISTED_SET ? BRIEF_KEY.exec(read.rows[0] ?? '')?.[1] ?? null : null);
/**
 * A document's id as a text writes it, its `_` escaped or not and in any ASCII case, never inside a longer run as written -- an ASCII letter,
 * digit or `_` before it, a hex digit after --: a superscript, a circled or a full-width digit beside it is none, though NFKC would make one.
 */
const ID_AS_WRITTEN = new RegExp(`(?<![0-9a-z_])${DOCUMENT_ID.source.slice(1, -1)}(?![0-9a-f])`, 'g');
/** A document's id in a folded text (folded): one written in full-width forms, say, which NFKC writes in ASCII. */
const ID_FOLDED = new RegExp(`(?<![0-9A-Z_])${DOCUMENT_ID.source.slice(1, -1).toUpperCase()}(?![0-9A-F])`, 'g');
/** A backslash before an ASCII punctuation character: CommonMark's escape, read as the character it escapes. */
const ESCAPED = new RegExp('\\\\([!-/:-@\\[-`{-~])', 'gu');
/** The default ignorable code points, which no reader sees: a soft hyphen, a zero-width joiner or space, a direction mark among them. */
const IGNORABLE = /\p{Default_Ignorable_Code_Point}/gu;
/**
 * A text as a title or an id is sought in it, one form for both in any script, Unicode's caseless match as built: CommonMark's escapes read,
 * the default ignorable code points out (as gbtag's escape.ts leaves them), NFKC, the lower then the upper case maps -- ß, ẞ and SS; ς, σ and
 * Σ joined --, NFKC again, a capital they write decomposed meeting its composed form; a language's own case (Turkic I and ı) none of it.
 */
const folded = (text: string): string => text.replace(ESCAPED, '$1').replace(IGNORABLE, '').normalize('NFKC').toLowerCase().toUpperCase().normalize('NFKC');
/** The same with a name in one writing, whichever of its tags writes it: once folded, since a tag may be written with an escape in it, or in capitals. */
const foldedAsOne = (text: string): string => oneWriting(folded(text).replace(/\[[A-Z]+_[0-9A-F]{16}\]/gu, (tag) => `${tag.slice(0, -17)}${tag.slice(-17).toLowerCase()}`));

/** The units two documents state that a read names, and how many each set of lines counted past those it shows, by that set's key. */
export type LedgerTwice = { readonly units: readonly AnswerUnitStatedTwice[]; readonly more: ReadonlyArray<readonly [string, number]> };

/**
 * A read of the memory as the rule reads it: its step and tool, the key of the set it reads, why it is not whole and whether it is, its
 * call but its cursor, the rows it showed by their keys, the Tier 3 values it held, the units it names, and whether it is a computation
 * answered in clear, which an answer cites by its step; a read of the first context's list, its document's title as the list writes it.
 */
export type LedgerRead = {
    readonly step: number; readonly tool: AgentToolName; readonly set: string; readonly why: AnswerPartialRead['why']; readonly whole: boolean;
    readonly call?: Readonly<Record<string, unknown>>; readonly rows: readonly string[]; readonly values: readonly string[]; readonly twice: LedgerTwice;
    readonly inClear: boolean; readonly title?: string;
};

/** What a computation, or one branch of a choice, computes with: the values and the earlier handles. */
export type LedgerOperands = { readonly values: readonly string[]; readonly handles: readonly string[] };

/** A computation that returned a handle: whether it took lines of tables as rows, what it computes with, a choice's branches, its units. */
export type LedgerComputation = LedgerOperands & {
    readonly handle: string; readonly lines: boolean; readonly branches?: readonly LedgerOperands[]; readonly twice: LedgerTwice;
};

/**
 * A request's reads frozen: each read and each computation; the first search's rows, which an answer cites by their numbers; every row a
 * reply showed or a computation's notice named, which an answer cites by its address.
 */
export type LedgerSummary = {
    readonly reads: readonly LedgerRead[];
    readonly computations: readonly LedgerComputation[];
    readonly first: ReadonlyArray<{ readonly documentId: string; readonly ordinal: number }>;
    readonly shown: readonly ShownRow[];
};

/** Whether an answer is complete, its partial reads, its units stated twice and, where they count more than they show, how many. */
export type Resting = {
    readonly complete: boolean; readonly partialReads: readonly AnswerPartialRead[]; readonly unitsStatedTwice: readonly AnswerUnitStatedTwice[];
    readonly unitsStatedTwiceTotal?: number;
    /** Whether its one partial read is the first context's list, on one entry of it: a point the list shows, which no read adds to. */
    readonly point: boolean;
};

const isObject = (x: unknown): x is Readonly<Record<string, unknown>> => x !== null && typeof x === 'object' && !Array.isArray(x);

/** The Tier 3 tags a text writes, each once: the values a reply showed, or a computation took. */
export const valuesIn = (text: string): string[] => [...new Set(parseTags(text).flatMap((tag) => (tag.kind === 'tier3' ? [text.slice(tag.start, tag.end)] : [])))];
/** The tags a text writes whose masked form holds a part of their value, each once: a card's, its last four digits; never an identity's. */
const partsIn = (text: string): string[] => [...new Set(parseTags(text).flatMap((tag) => (tag.kind === 'card' ? [text.slice(tag.start, tag.end)] : [])))];

/** A computation's handle wherever it stands in a text (RESULT_TAG). */
const RESULT_ANYWHERE = new RegExp(RESULT_TAG.source.replace(/^\^/, '').replace(/\$$/, ''), 'g');

/** The handles a text writes, each once, in the order they first stand. */
export const handlesIn = (text: string): string[] => [...new Set([...text.matchAll(RESULT_ANYWHERE)].map((m) => m[0]))];

/** The key of a row an answer rests on, as the row a reply showed is keyed: a document by its id, as its brief is. */
const restingKey = (row: Exclude<AnswerRestingRow, { readonly step: number }>): string => ('ordinal' in row ? shownKey({ kind: 'passage', documentId: row.documentId, ordinal: row.ordinal })
    : 'recordId' in row ? shownKey({ kind: 'record', clusterId: row.spaceId, memoryId: row.recordId })
        : 'line' in row ? shownKey({ kind: 'line', documentId: row.documentId, tableNo: row.table, lineNo: row.line })
            : 'typeId' in row ? shownKey({ kind: 'type', typeId: row.typeId, version: row.version })
                : shownKey({ kind: 'brief', documentId: row.documentId }));

/** A summary's computations by their handles, the first of a handle given twice. */
function byHandle(summary: LedgerSummary): ReadonlyMap<string, LedgerComputation> {
    const computations = new Map<string, LedgerComputation>();
    for (const c of summary.computations) if (!computations.has(c.handle)) computations.set(c.handle, c);
    return computations;
}

/**
 * Whether the computation that returned a handle read the memory: lines of its tables, or a value a read showed or an earlier result that
 * did; a choice where its condition did, or both its branches; the question's own values or numbers the model wrote, none. Each decided
 * once, so that computations naming the same earlier ones cost their number, never their paths; a cycle, which no request writes, none.
 */
export function memoryReads(summary: LedgerSummary): (handle: string) => boolean {
    const computations = byHandle(summary);
    const shown = new Set(summary.reads.flatMap((read) => read.values));
    const decided = new Map<string, boolean>();
    const deciding = new Set<string>();
    const reads = (handle: string): boolean => {
        const known = decided.get(handle);
        if (known !== undefined) return known;
        const computation = computations.get(handle);
        if (computation === undefined || deciding.has(handle)) return false;
        deciding.add(handle);
        const read = (operands: LedgerOperands) => operands.values.some((value) => shown.has(value)) || operands.handles.some(reads);
        const result = computation.lines || read(computation) || (computation.branches !== undefined && computation.branches.every(read));
        deciding.delete(handle);
        decided.set(handle, result);
        return result;
    };
    return reads;
}

/**
 * The reads that showed each row and each value, and each step's answered in clear, by its key ('r' and the row's, 'v' and the value, 's'
 * and the step), indexed once: what an answer rests on looked up, each key once, never every read walked for it.
 */
function heldBy(summary: LedgerSummary): ReadonlyMap<string, readonly LedgerRead[]> {
    const index = new Map<string, LedgerRead[]>();
    const at = (key: string, read: LedgerRead) => { const holders = index.get(key); if (holders === undefined) index.set(key, [read]); else holders.push(read); };
    for (const read of summary.reads) {
        for (const row of new Set(read.rows)) at(`r${row}`, read);
        for (const value of new Set(read.values)) at(`v${value}`, read);
        if (read.inClear) at(`s${read.step}`, read);
    }
    return index;
}

/**
 * What an answer rests on, each once, in the order first reached: the keys of its rows and of the values its text writes (heldBy), and each
 * computation its handles name, then the values and the earlier computations it computes with -- a choice's condition and both its
 * branches, either of which it may give.
 */
function reachedBy(computations: ReadonlyMap<string, LedgerComputation>, answer: { readonly text: string; readonly rows: readonly AnswerRestingRow[] }): Array<string | LedgerComputation> {
    const reached: Array<string | LedgerComputation> = [];
    const keys = new Set<string>();
    const key = (k: string) => { if (!keys.has(k)) { keys.add(k); reached.push(k); } };
    for (const row of answer.rows) key('step' in row ? `s${row.step}` : `r${restingKey(row)}`);
    for (const value of valuesIn(answer.text)) key(`v${value}`);
    const seen = new Set<string>();
    const through = (handle: string) => {
        const computation = computations.get(handle);
        if (computation === undefined || seen.has(handle)) return;
        seen.add(handle);
        reached.push(computation);
        for (const operands of [computation, ...computation.branches ?? []]) {
            for (const value of operands.values) key(`v${value}`);
            for (const earlier of operands.handles) through(earlier);
        }
    };
    for (const handle of handlesIn(answer.text)) through(handle);
    return reached;
}

/**
 * What an answer of the memory, of this text and these rows, rests on says by the reads: its completeness, its partial reads, its units
 * stated twice. Its rows, or the handles of computations that read the memory, are what holds it up: one of neither is never the memory's.
 */
export function restOf(summary: LedgerSummary, answer: { readonly text: string; readonly rows: readonly AnswerRestingRow[] }): Resting {
    const index = heldBy(summary);
    const firstOf = new Map<string, LedgerRead>();
    for (const read of summary.reads) if (!firstOf.has(read.set)) firstOf.set(read.set, read);
    const partial = new Map<string, AnswerPartialRead>();
    // A partial set is named once, by the first read of it: its step and its call.
    const name = (read: LedgerRead) => {
        if (partial.has(read.set)) return;
        const first = firstOf.get(read.set) ?? read;
        partial.set(read.set, { step: first.step, tool: first.tool, why: first.why, ...(first.call === undefined ? {} : { call: first.call }) });
    };
    // The units two documents state, of every read and computation the answer rests on, each once; those counted past the ones shown,
    // once for each set of lines that counted them. Each read's or computation's said once.
    const twice = new Map<string, AnswerUnitStatedTwice>();
    const more = new Map<string, number>();
    const told = new Set<LedgerTwice>();
    const said = (from: LedgerTwice) => {
        if (told.has(from)) return;
        told.add(from);
        for (const unit of from.units) twice.set(JSON.stringify(unit), unit);
        for (const [lines, past] of from.more) more.set(lines, past);
    };
    const reached = reachedBy(byHandle(summary), answer);
    // The first context's list's entries, for what no whole read showed: the list, cut where the reader may read more documents than it holds,
    // is named partial either way, its warning for the set; one entry alone is a point it shows whole, which no read adds to.
    const entries = new Set(reached.flatMap((step) => {
        const holders = typeof step === 'string' ? index.get(step) ?? [] : [];
        return holders.some((read) => read.whole) ? [] : holders.filter((read) => read.set === LISTED_SET);
    }));
    let restsOnARead = false;
    // A row or a value stands in a whole read where one read that showed it is whole; else every read that showed it is named.
    for (const step of reached) {
        if (typeof step !== 'string') {
            said(step.twice);
            if (step.lines) restsOnARead = true;
            continue;
        }
        const holders = index.get(step) ?? [];
        for (const read of holders) said(read.twice);
        if (holders.some((read) => read.whole)) restsOnARead = true;
        else for (const read of holders) name(read);
    }
    const past = [...more.values()].reduce((n, k) => n + k, 0);
    return {
        complete: restsOnARead && partial.size === 0, partialReads: [...partial.values()].sort((a, b) => a.step - b.step), unitsStatedTwice: [...twice.values()],
        ...(past > 0 ? { unitsStatedTwiceTotal: twice.size + past } : {}), point: partial.size === 1 && entries.size === 1,
    };
}

/**
 * The documents of the first context's list an answer rests on or names, each once, in the list's order: those whose entries hold its rows or
 * the values it rests on, its text's and its handles' computations', or a tag of a value's part its title writes; those whose ids or titles its
 * text writes, a title as its model read it, each tag `shown` in clear in its name's place, folded with the text and sought by code units.
 */
export function listedIn(summary: LedgerSummary, answer: { readonly text: string; readonly rows: readonly AnswerRestingRow[] },
    shown: ReadonlyArray<{ readonly tag: string; readonly name: string }> = []): string[] {
    const keys = new Set(reachedBy(byHandle(summary), answer).filter((step): step is string => typeof step === 'string'));
    const text = foldedAsOne(answer.text);
    // An id as the text writes it, its neighbours as written, and as the folded text writes it: either names its document.
    const written = answer.text.replaceAll('\\_', '_').replace(/[A-Z]/gu, (letter) => letter.toLowerCase());
    const named = new Set([...written.match(ID_AS_WRITTEN) ?? [], ...(text.match(ID_FOLDED) ?? []).map((id) => id.toLowerCase())]);
    const parts = new Set(partsIn(answer.text));
    // A title that folds to nothing but white space names nothing.
    const writes = (title: string) => {
        const sought = foldedAsOne(shown.reduce((read, { tag, name }) => read.split(tag).join(name), title)).trim();
        return sought !== '' && text.includes(sought);
    };
    return [...new Set(summary.reads.flatMap((read) => {
        const documentId = listedBy(read);
        return documentId !== null && (named.has(documentId) || (read.title !== undefined && (writes(read.title) || partsIn(read.title).some((part) => parts.has(part))))
            || read.rows.some((row) => keys.has(`r${row}`)) || read.values.some((value) => keys.has(`v${value}`))) ? [documentId] : [];
    }))];
}

/** The catalog's versions among the rows an answer rests on, each `typeId:version` once: what its sources take of them, a release telling the core. */
export const restingVersions = (rows: readonly AnswerRestingRow[]): string[] => [...new Set(rows.flatMap((row) => ('typeId' in row ? [`${row.typeId}:${row.version}`] : [])))];

/** What the rows an answer lists are read against: the first search's rows by their numbers, each row a reply showed, each step answered in clear. */
export type ListedAgainst = {
    readonly first: (n: number) => { readonly documentId: string; readonly ordinal: number } | undefined;
    readonly shown: (row: ShownRow) => boolean;
    readonly inClear: (step: number) => boolean;
};

/**
 * The rows an answer's model listed, each held to its form by the masker, as rows the request showed: a number of the first search's, a passage, a
 * record, a table's line, a document by its brief, a version of the catalog, each exactly as shown or a notice named it; a computation a step answered
 * in clear, by that step. Any other dropped; each once, in the order first listed. The one rule the core's agent and a release both read an answer's rows by.
 */
export function restingRowsOf(written: readonly WrittenRow[], against: ListedAgainst): AnswerRestingRow[] {
    const out = new Map<string, AnswerRestingRow>();
    const push = (row: AnswerRestingRow) => { if (!out.has(JSON.stringify(row))) out.set(JSON.stringify(row), row); };
    for (const row of written) {
        if (typeof row === 'number') {
            const first = Number.isSafeInteger(row) && row >= 1 ? against.first(row) : undefined;
            if (first !== undefined) push({ documentId: first.documentId, ordinal: first.ordinal });
        } else if ('step' in row) {
            if (against.inClear(row.step)) push({ step: row.step });
        } else if ('passage' in row) {
            if (against.shown({ kind: 'passage', documentId: row.document, ordinal: row.passage })) push({ documentId: row.document, ordinal: row.passage });
        } else if ('record' in row) {
            if (against.shown({ kind: 'record', clusterId: row.space, memoryId: row.record })) push({ spaceId: row.space, recordId: row.record });
        } else if ('line' in row) {
            if (against.shown({ kind: 'line', documentId: row.document, tableNo: row.table, lineNo: row.line })) push({ documentId: row.document, table: row.table, line: row.line });
        } else if ('version' in row) {
            if (against.shown({ kind: 'type', typeId: row.type, version: row.version })) push({ typeId: row.type, version: row.version });
        } else if (against.shown({ kind: 'brief', documentId: row.document })) {
            push({ documentId: row.document });
        }
    }
    return [...out.values()];
}

/** The rows an answer's model listed, read against a request's reads frozen (restingRowsOf). */
export function restingRows(summary: LedgerSummary, written: readonly WrittenRow[]): AnswerRestingRow[] {
    const shown = new Set(summary.shown.map(shownKey));
    const inClear = new Set(summary.reads.filter((read) => read.inClear).map((read) => read.step));
    return restingRowsOf(written, { first: (n) => summary.first[n - 1], shown: (row) => shown.has(shownKey(row)), inClear: (step) => inClear.has(step) });
}

/**
 * What a released answer rests on, asked of its text and of its text with every tag and handle `shown` its model -- a model shown a name
 * writes it, and may write a value where a tag stood --: the second only narrows the first, complete where both say so, the partial reads
 * and the units of either, each once.
 */
export function restOfReleased(summary: LedgerSummary, answer: { readonly text: string; readonly rows: readonly AnswerRestingRow[] }, shown: readonly string[]): Omit<Resting, 'point'> {
    const alone = restOf(summary, answer);
    const all = restOf(summary, { text: [answer.text, ...shown].join(' '), rows: answer.rows });
    const partial = new Map([...alone.partialReads, ...all.partialReads].map((read) => [JSON.stringify(read), read]));
    const twice = new Map([...alone.unitsStatedTwice, ...all.unitsStatedTwice].map((unit) => [JSON.stringify(unit), unit]));
    const total = Math.max(alone.unitsStatedTwiceTotal ?? 0, all.unitsStatedTwiceTotal ?? 0);
    return {
        complete: alone.complete && all.complete, partialReads: [...partial.values()].sort((a, b) => a.step - b.step), unitsStatedTwice: [...twice.values()],
        ...(total > twice.size ? { unitsStatedTwiceTotal: total } : {}),
    };
}

/**
 * A released answer as the rule reads it: where it comes from, whether it is complete, what it rests on and the handles its text names of
 * `returned`. The memory's where its rows, or handles of computations that read the memory, hold it up, else none; what its model knows,
 * as written, resting on no row; one that says its model does not know, or a text of no visible character, none (RELEASED_FROM).
 */
export function releasedAnswer(summary: LedgerSummary, answer: { readonly text: string; readonly rows: readonly WrittenRow[]; readonly from: AnswerFrom },
    shown: readonly string[], returned: ReadonlySet<string>): ({ readonly from: ReleasedFrom; readonly restsOn: readonly AnswerRestingRow[]; readonly handles: readonly string[] } & Omit<Resting, 'point'>) | null {
    if (answer.from === 'unknown' || answer.text.replace(/[\s\p{Cf}]/gu, '') === '') return null;
    const handles = handlesIn(answer.text).filter((handle) => returned.has(handle));
    if (answer.from === 'knowledge') return { from: answer.from, complete: false, partialReads: [], unitsStatedTwice: [], restsOn: [], handles };
    const restsOn = restingRows(summary, answer.rows);
    const reads = memoryReads(summary);
    if (restsOn.length + handles.filter(reads).length === 0) return null;
    return { from: 'memory', restsOn, handles, ...restOfReleased(summary, { text: answer.text, rows: restsOn }, shown) };
}

/**
 * What a released answer may rest on and hold, as the frame lists its candidates: every row a reply showed but a brief, read again at a version
 * the sources take of a listed one only once the masker names it (listedIn), and every computation answered in clear by its step; every set not
 * read whole, by its first read, by step; every unit a read or a computation names; the handles of `returned`, as given. Each once.
 */
export function candidatesOf(summary: LedgerSummary, returned: readonly string[]): {
    readonly restsOn: readonly AnswerRestingRow[]; readonly partialReads: readonly AnswerPartialRead[]; readonly unitsStatedTwice: readonly AnswerUnitStatedTwice[];
    readonly handles: readonly string[];
} {
    const rows = new Map<string, AnswerRestingRow>();
    const keep = (row: AnswerRestingRow) => { if (!rows.has(JSON.stringify(row))) rows.set(JSON.stringify(row), row); };
    for (const row of summary.first) keep({ documentId: row.documentId, ordinal: row.ordinal });
    for (const row of summary.shown) {
        if (row.kind === 'passage') keep({ documentId: row.documentId, ordinal: row.ordinal });
        else if (row.kind === 'record') keep({ spaceId: row.clusterId, recordId: row.memoryId });
        else if (row.kind === 'line') keep({ documentId: row.documentId, table: row.tableNo, line: row.lineNo });
        else if (row.kind === 'type') keep({ typeId: row.typeId, version: row.version });
    }
    for (const read of summary.reads) if (read.inClear) keep({ step: read.step });
    const partial = new Map<string, AnswerPartialRead>();
    for (const read of summary.reads) {
        if (read.whole || partial.has(read.set)) continue;
        const first = summary.reads.find((other) => other.set === read.set) ?? read;
        partial.set(read.set, { step: first.step, tool: first.tool, why: first.why, ...(first.call === undefined ? {} : { call: first.call }) });
    }
    const units = new Map<string, AnswerUnitStatedTwice>();
    for (const twice of [...summary.reads.map((read) => read.twice), ...summary.computations.map((c) => c.twice)]) {
        for (const unit of twice.units) units.set(JSON.stringify(unit), unit);
    }
    return { restsOn: [...rows.values()], partialReads: [...partial.values()].sort((a, b) => a.step - b.step), unitsStatedTwice: [...units.values()],
        handles: [...new Set(returned)].filter((h) => RESULT_TAG.test(h)) };
}

/** Whether an object holds exactly these members. */
const holdsExactly = (o: Readonly<Record<string, unknown>>, members: readonly string[]) =>
    members.every((name) => Object.hasOwn(o, name)) && Object.keys(o).every((name) => members.includes(name));
const isText = (x: unknown): x is string => typeof x === 'string';
const isCount = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= 0;

/** A row a reply showed, exactly the members of its kind. */
function isShownRow(row: unknown): boolean {
    if (!isObject(row)) return false;
    if (row.kind === 'passage') return holdsExactly(row, ['kind', 'documentId', 'ordinal']) && isText(row.documentId) && isCount(row.ordinal);
    if (row.kind === 'brief') return holdsExactly(row, ['kind', 'documentId']) && isText(row.documentId);
    if (row.kind === 'record') return holdsExactly(row, ['kind', 'clusterId', 'memoryId']) && isText(row.clusterId) && isText(row.memoryId);
    if (row.kind === 'type') return holdsExactly(row, ['kind', 'typeId', 'version']) && isText(row.typeId) && isCount(row.version) && row.version >= 1;
    return row.kind === 'line' && holdsExactly(row, ['kind', 'documentId', 'tableNo', 'lineNo']) && isText(row.documentId) && isCount(row.tableNo) && isCount(row.lineNo);
}

/**
 * A summary as the channel's reader holds it: each read, computation and row exactly of its shape, each unit of a unit's, at most CONTEXT_DOCUMENTS
 * reads of the first context's list, and one read of its catalog with CONTEXT_VERSIONS versions shown at most, so that a release names no more listed
 * documents and versions than those lists hold; nothing else.
 */
export function isLedgerSummary(value: unknown): value is LedgerSummary {
    const texts = (list: unknown) => Array.isArray(list) && list.every(isText);
    // A count past those a set shows, as a released answer's frame carries it: a whole number of 32 bits.
    const isTwice = (t: unknown) => isObject(t) && holdsExactly(t, ['units', 'more']) && Array.isArray(t.units) && t.units.every(isUnitStatedTwice) && Array.isArray(t.more)
        && t.more.every((m: unknown) => Array.isArray(m) && m.length === 2 && isText(m[0]) && isCount(m[1]) && m[1] <= 0xffff_ffff);
    const isOperands = (o: Readonly<Record<string, unknown>>) => texts(o.values) && texts(o.handles);
    const isRead = (r: unknown) => isObject(r)
        && holdsExactly(r, ['step', 'tool', 'set', 'why', 'whole', 'rows', 'values', 'twice', 'inClear', ...['call', 'title'].filter((member) => Object.hasOwn(r, member))])
        && isCount(r.step) && (PARTIAL_READ_TOOLS as readonly unknown[]).includes(r.tool) && isText(r.set) && (PARTIAL_READ_WHYS as readonly unknown[]).includes(r.why)
        && typeof r.whole === 'boolean' && (r.call === undefined || isObject(r.call)) && texts(r.rows) && texts(r.values) && isTwice(r.twice) && typeof r.inClear === 'boolean'
        && (r.title === undefined || (isText(r.title) && r.set === LISTED_SET));
    const isComputation = (c: unknown) => isObject(c)
        && holdsExactly(c, ['handle', 'lines', 'values', 'handles', 'twice', ...(Object.hasOwn(c, 'branches') ? ['branches'] : [])])
        && isText(c.handle) && RESULT_TAG.test(c.handle) && typeof c.lines === 'boolean' && isOperands(c) && isTwice(c.twice)
        && (c.branches === undefined || (Array.isArray(c.branches) && c.branches.every((b: unknown) => isObject(b) && holdsExactly(b, ['values', 'handles']) && isOperands(b))));
    return isObject(value) && holdsExactly(value, ['reads', 'computations', 'first', 'shown']) && Array.isArray(value.reads) && value.reads.every(isRead)
        && value.reads.filter((r: { readonly set: string }) => r.set === LISTED_SET).length <= CONTEXT_DOCUMENTS
        && value.reads.filter((r: { readonly set: string }) => r.set === CATALOG_SET).length <= 1
        && value.reads.every((r: { readonly set: string; readonly rows: readonly unknown[] }) => r.set !== CATALOG_SET || r.rows.length <= CONTEXT_VERSIONS)
        && Array.isArray(value.computations) && value.computations.every(isComputation)
        && Array.isArray(value.first) && value.first.every((r: unknown) => isObject(r) && holdsExactly(r, ['documentId', 'ordinal']) && isText(r.documentId) && isCount(r.ordinal))
        && Array.isArray(value.shown) && value.shown.every(isShownRow)
        && value.shown.filter((r: { readonly kind: string }) => r.kind === 'type').length <= CONTEXT_VERSIONS;
}
