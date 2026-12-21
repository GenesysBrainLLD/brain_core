// The real documents' score: each due item of a lot against the masking of its document, read with the sets' own scorer
// (services/masker/src/testing/gold/score.ts) on the document's offsets, its pages' spans moved onto them. Counted by family, by kind of
// document and prose and tables apart, and every disagreement a row of its kind: a due item in clear or in part, a clear word masked, a
// wrong type or a wrong family, one span over two due items, one entity under two identities in a document, one identity over two
// entities. A doubtful item counts for nothing, suspended: a span over its letters alone no false positive; an item the lot's readings
// make not due is no item, a span over its letters alone a false positive; the outcome of each by its reason, apart. A page the route
// refused is no masking: its items are counted refused. An address is masked whole while every part is (categories.ts): its parts under
// its one span of the address's type, no other item under it, are no join and no wrong type, each credited by the readings over it, and
// counted apart; a part of another type -- a town, a region, a country -- alone or beside another item under it, a wrong type.

import { createHash } from 'node:crypto';
import { parseTags } from '../../packages/gbtag/src/index.ts';
import { ADDRESS_PARTS } from '../../services/masker/src/categories.ts';
import type { GoldCase } from '../../services/masker/src/testing/gold/gold.ts';
import { outcomeOf, rebuild, tagTypeOf } from '../../services/masker/src/testing/gold/score.ts';
import { pastTheTokens, type LotDocument, type LotItem, type LotPage, type Lot } from './lot.ts';
import { isMistyped } from './score.ts';

/** What MEASURE stores of a page of a lot (run.ts, Line): its text's sha256, offset and length in its document, the route's refusal, its spans and each span's readings. */
export type PageLine = {
    readonly id: string; readonly sha256: string; readonly refused: string | null;
    /** Where the page stands in its document: a page of a lot's, or a table's read whole; a row's none. */
    readonly start?: number; readonly length?: number;
    /** start, end, type, tag, source */
    readonly spans: ReadonlyArray<readonly [number, number, string, string, string]>;
    /** Of each span, what it was read as and every category a masked reading over it is of (pipeline/mask.ts, MaskedSpan). */
    readonly readings?: ReadonlyArray<readonly [string | null, readonly string[]]>;
};

/** A span of a document's masking, on the document's offsets. */
export type DocSpan = { readonly start: number; readonly end: number; readonly type: string; readonly tag: string; readonly category: string | null; readonly cats: readonly string[] };

export const pageId = (document: string, page: number): string => `${document}/p${page + 1}`;
const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

/**
 * A document's pages as its lines name them, each the stretch of its offset and length and sha256, from where the one before ended or past
 * the line's break a client's cut leaves; its spans on the document's offsets, the pages the route refused. Else refused, nothing read.
 */
export function documentSpans(doc: LotDocument, lines: ReadonlyMap<string, PageLine>): {
    readonly pages: readonly LotPage[]; readonly spans: DocSpan[]; readonly refused: Array<{ readonly start: number; readonly end: number; readonly reason: string }>;
} {
    const pages: LotPage[] = [];
    const spans: DocSpan[] = [];
    const refused: Array<{ start: number; end: number; reason: string }> = [];
    let at = 0;
    for (let k = 0; lines.has(pageId(doc.id, k)); k++) {
        const line = lines.get(pageId(doc.id, k))!;
        const { start, length } = line;
        if (!Number.isInteger(start) || !Number.isInteger(length) || start! < 0 || length! < 0 || start! + length! > doc.text.length) throw new Error(`${pageId(doc.id, k)} names no stretch of its document`);
        if (start !== at && !(doc.text[at] === '\n' && start === at + 1)) throw new Error(`${pageId(doc.id, k)} does not start where the page before it ended`);
        const page = { start: start!, text: doc.text.slice(start!, start! + length!) };
        if (sha256(page.text) !== line.sha256) throw new Error(`${pageId(doc.id, k)} was measured as another text`);
        pages.push(page);
        at = page.start + page.text.length;
        if (line.refused !== null) { refused.push({ start: page.start, end: page.start + page.text.length, reason: line.refused }); continue; }
        line.spans.forEach(([s, e, type, tag], i) => {
            const [category, cats] = line.readings?.[i] ?? [null, []];
            spans.push({ start: page.start + s, end: page.start + e, type, tag, category, cats });
        });
    }
    if (pages.length === 0 || at < doc.text.length) throw new Error(`${doc.id} was not measured to its end`);
    return { pages, spans, refused };
}

export const OUTCOMES = ['masked', 'partial', 'clear', 'refused'] as const;
export type Outcome = (typeof OUTCOMES)[number];
/** The kinds of disagreement, as the measure names them. */
export const ERRORS = ['clear', 'partial', 'masked-clear', 'wrong-type', 'wrong-family', 'joined', 'duplicate', 'merged'] as const;
export type ErrorKind = (typeof ERRORS)[number];
export type Place = 'prose' | 'tables';

/** A due item as the masking left it: its outcome, the types and the readings over it, its tags' ids, and its errors. */
export type ItemRead = {
    readonly outcome: Outcome; readonly types: readonly string[]; readonly cats: readonly string[]; readonly ids: readonly string[];
    readonly joined: boolean; readonly wrongType: boolean; readonly wrongFamily: boolean;
    /** An address's part under the address's one span with another of its parts: the address masked whole, by design. */
    readonly addressWhole: boolean;
};

/** A false positive: a span over no due item's letter or digit, or a control masked; a span over doubtful letters alone is none, kept apart. */
export type Spurious = { readonly start: number; readonly end: number; readonly surface: string; readonly what: 'span' | 'control'; readonly types: readonly string[]; readonly place: Place };

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
/** The offsets of the letters and digits of [start, end): what a mask over the stretch owes (the gold set's scorer's rule). */
function owed(text: string, start: number, end: number): number[] {
    const out: number[] = [];
    for (let i = start; i < end;) {
        const ch = String.fromCodePoint(text.codePointAt(i)!);
        if (LETTER_OR_DIGIT.test(ch)) out.push(i);
        i += ch.length;
    }
    return out;
}

const overlaps = (a: { readonly start: number; readonly end: number }, b: { readonly start: number; readonly end: number }): boolean => a.start < b.end && b.start < a.end;
export const placeOf = (x: { readonly row?: number }): Place => (x.row === undefined ? 'prose' : 'tables');
/** The ids of a span's name tags, Tier 1 or 2: the identities it writes. */
const idsOf = (tag: string): string[] => parseTags(tag).flatMap((t) => (t.kind === 'tier12' ? [t.id] : []));

/** One document read: each due item, each control, the false positives, the stretches over doubtful letters alone, each doubtful and not-due item's outcome. */
export function readDocument(doc: LotDocument, masking: Pick<ReturnType<typeof documentSpans>, 'spans' | 'refused'>, table: boolean): {
    readonly items: ItemRead[]; readonly controls: Array<{ readonly outcome: Outcome; readonly types: readonly string[] }>; readonly spurious: Spurious[];
    readonly onDoubtful: number; readonly doubtful: Outcome[]; readonly notDue: Outcome[];
} {
    const { spans, refused } = masking;
    const inRefused = (x: { readonly start: number; readonly end: number }) => refused.some((r) => overlaps(r, x));
    const c: GoldCase = {
        id: doc.id, form: doc.kind, text: doc.text, shapes: [], entities: doc.entities.map(({ start, end, type, surface }) => ({ start, end, type: type as GoldCase['entities'][number]['type'], surface })),
        controls: doc.controls.map(({ start, end, surface }) => ({ start, end, surface })),
    };
    const outcome = outcomeOf(c, { masked: rebuild(doc.text, spans), spans });
    const over = (x: { readonly start: number; readonly end: number }) => spans.filter((s) => owed(doc.text, x.start, x.end).some((i) => s.start <= i && i < s.end));
    // A span over two due items or more joins them, unless each is an address's part and the span is of the address's type: the address whole.
    const joined = new Set<number>();
    const whole = new Set<number>();
    const isPart = (k: number) => ADDRESS_PARTS.has(doc.entities[k]!.family);
    for (const s of spans) {
        const under = doc.entities.flatMap((e, k) => (owed(doc.text, e.start, e.end).some((i) => s.start <= i && i < s.end) ? [k] : []));
        if (under.length < 2) continue;
        for (const k of under) (tagTypeOf(s.tag) === 'ADDRESS' && under.every(isPart) ? whole : joined).add(k);
    }
    const items = doc.entities.map((e, k): ItemRead => {
        const got = outcome.entities[k]!;
        const covering = over(e);
        const cats = [...new Set(covering.flatMap((s) => [...s.cats, ...(s.category === null ? [] : [s.category])]))].sort();
        const result: Outcome = inRefused(e) ? 'refused' : got.outcome;
        const read = result === 'masked' || result === 'partial';
        const asWhole = whole.has(k) && !joined.has(k);
        const wrongType = read && isMistyped(e.type, got.types.filter((t) => !(asWhole && t === 'ADDRESS')));
        return {
            outcome: result, types: got.types, cats, ids: [...new Set(covering.flatMap((s) => idsOf(s.tag)))].sort(), joined: read && joined.has(k),
            wrongType, wrongFamily: read && !wrongType && cats.length > 0 && !cats.includes(e.family), addressWhole: read && asWhole,
        };
    });
    const controls = doc.controls.map((k, i) => ({
        outcome: inRefused(k) ? 'refused' as const : outcome.controls[i]!.outcome,
        types: [...new Set(over(k).map((s) => tagTypeOf(s.tag) ?? 'none'))].sort(),
    }));
    // A span over no due item's letter: a false positive, unless every letter or digit it covers is a doubtful item's.
    const due = new Set(doc.entities.flatMap((e) => owed(doc.text, e.start, e.end)));
    const doubtfulUnits = new Set(doc.doubtful.flatMap((d) => owed(doc.text, d.start, d.end)));
    const spanPlace = (s: { readonly start: number; readonly end: number }): Place => (table || doc.cells.some(([start, end]) => s.start < end && start < s.end) ? 'tables' : 'prose');
    const spurious: Spurious[] = [];
    let onDoubtful = 0;
    const counted: DocSpan[] = [];
    for (const s of spans) {
        const units = owed(doc.text, s.start, s.end);
        if (units.some((i) => due.has(i))) continue;
        if (units.length > 0 && units.every((i) => doubtfulUnits.has(i))) { onDoubtful++; continue; }
        counted.push(s);
        spurious.push({ start: s.start, end: s.end, surface: doc.text.slice(s.start, s.end), what: 'span', types: [tagTypeOf(s.tag) ?? 'none'], place: spanPlace(s) });
    }
    doc.controls.forEach((k, i) => {
        if (controls[i]!.outcome !== 'masked' || counted.some((s) => overlaps(s, k))) return;
        spurious.push({ start: k.start, end: k.end, surface: k.surface, what: 'control', types: controls[i]!.types, place: placeOf(k) });
    });
    const outcomeOfStretch = (d: { readonly start: number; readonly end: number }): Outcome => {
        if (inRefused(d)) return 'refused';
        const units = owed(doc.text, d.start, d.end);
        const covered = units.filter((i) => spans.some((s) => s.start <= i && i < s.end)).length;
        return covered === units.length ? 'masked' : covered === 0 ? 'clear' : 'partial';
    };
    return { items, controls, spurious, onDoubtful, doubtful: doc.doubtful.map(outcomeOfStretch), notDue: (doc.notDue ?? []).map(outcomeOfStretch) };
}

/** A tally of due items: how many, by outcome, and by error. */
export type Tally = { due: number; masked: number; partial: number; clear: number; refused: number; wrongType: number; wrongFamily: number; joined: number; addressWhole: number };
export const tally = (): Tally => ({ due: 0, masked: 0, partial: 0, clear: 0, refused: 0, wrongType: 0, wrongFamily: 0, joined: 0, addressWhole: 0 });
export function addRead(t: Tally, r: ItemRead): void {
    t.due++;
    t[r.outcome]++;
    if (r.wrongType) t.wrongType++;
    if (r.wrongFamily) t.wrongFamily++;
    if (r.joined) t.joined++;
    if (r.addressWhole) t.addressWhole++;
}

/** A disagreement between the masking and the answers: where, of what, and what the masker did. */
export type Disagreement = {
    readonly document: string; readonly kind: string; readonly place: Place; readonly error: ErrorKind; readonly start: number; readonly end: number;
    readonly surface: string; readonly family: string | null; readonly entity: string | null; readonly got: string;
};

/** Names of persons and organizations: the items whose identities a document's tags say. */
const NAMED = new Set(['person', 'organization']);

export type LotScore = {
    documents: number; pages: number; readonly refusedPages: Record<string, number>;
    /** A client's pages past the model's tokens, which the masker reads in pieces, by document (lot.ts, pastTheTokens), and their items apart. */
    readonly pastTheTokens: { documents: number; pages: number; readonly byDocument: Record<string, number>; readonly items: Tally };
    readonly total: Tally; readonly byPlace: Record<Place, Tally>; readonly byFamily: Record<string, Record<Place, Tally>>; readonly byKind: Record<string, Record<Place, Tally>>;
    readonly falsePositives: { total: number; byPlace: Record<Place, number>; byKind: Record<string, number>; byType: Record<string, number>; spans: number; controls: number; controlsMasked: number; onDoubtful: number };
    /** Within each document, of the named entities masked twice or more and the identities over two occurrences or more: those split, those merged. */
    readonly identities: { entities: number; split: number; tags: number; merged: number; byFamily: Record<string, { entities: number; split: number; merged: number }> };
    readonly doubtful: Record<string, Record<Outcome, number>>;
    /** The items the lot's readings make not due, by their reason: masked, a span over one alone a false positive, or in clear. */
    readonly notDue: Record<string, Record<Outcome, number>>;
    readonly rows: Disagreement[];
};

const placed = (): Record<Place, Tally> => ({ prose: tally(), tables: tally() });

/** A lot's score from its pages' lines: every document read whole, in the lot's order. */
export function scoreLot(lot: Lot, lines: ReadonlyMap<string, PageLine>): LotScore {
    const tables = new Set(lot.tables.map((t) => t.document));
    const s: LotScore = {
        documents: 0, pages: 0, refusedPages: {}, pastTheTokens: { documents: 0, pages: 0, byDocument: {}, items: tally() }, total: tally(), byPlace: placed(), byFamily: {}, byKind: {},
        falsePositives: { total: 0, byPlace: { prose: 0, tables: 0 }, byKind: {}, byType: {}, spans: 0, controls: 0, controlsMasked: 0, onDoubtful: 0 },
        identities: { entities: 0, split: 0, tags: 0, merged: 0, byFamily: {} }, doubtful: {}, notDue: {}, rows: [],
    };
    let measured = 0;
    for (const doc of lot.documents) {
        const masking = documentSpans(doc, lines);
        const read = readDocument(doc, masking, tables.has(doc.id));
        s.documents++;
        s.pages += masking.pages.length;
        measured += masking.pages.length;
        for (const r of masking.refused) s.refusedPages[r.reason] = (s.refusedPages[r.reason] ?? 0) + 1;
        const past = doc.pages.filter((p) => pastTheTokens(p.text));
        if (past.length > 0) [s.pastTheTokens.documents, s.pastTheTokens.pages, s.pastTheTokens.byDocument[doc.id]] = [s.pastTheTokens.documents + 1, s.pastTheTokens.pages + past.length, past.length];
        const onPast = (e: LotItem) => past.some((p) => e.start >= p.start && e.end <= p.start + p.text.length);
        const row = (error: ErrorKind, at: { readonly start: number; readonly end: number; readonly surface: string }, place: Place, family: string | null, entity: string | null, got: string) =>
            s.rows.push({ document: doc.id, kind: doc.kind, place, error, start: at.start, end: at.end, surface: at.surface, family, entity, got });
        doc.entities.forEach((e, k) => {
            const r = read.items[k]!;
            const place = placeOf(e);
            for (const t of [s.total, s.byPlace[place], ((s.byFamily[e.family] ??= placed())[place]), ((s.byKind[doc.kind] ??= placed())[place])]) addRead(t, r);
            if (onPast(e)) addRead(s.pastTheTokens.items, r);
            const got = `${r.types.join('+') || 'none'} ${r.cats.join('+')}`.trim();
            if (r.outcome === 'clear' || r.outcome === 'partial') row(r.outcome, e, place, e.family, e.entity, got);
            if (r.wrongType) row('wrong-type', e, place, e.family, e.entity, got);
            if (r.wrongFamily) row('wrong-family', e, place, e.family, e.entity, got);
            if (r.joined) row('joined', e, place, e.family, e.entity, got);
        });
        const fp = s.falsePositives;
        fp.onDoubtful += read.onDoubtful;
        fp.controls += doc.controls.length;
        fp.controlsMasked += read.controls.filter((c) => c.outcome === 'masked').length;
        for (const x of read.spurious) {
            fp.total++;
            if (x.what === 'span') fp.spans++;
            fp.byPlace[x.place]++;
            fp.byKind[doc.kind] = (fp.byKind[doc.kind] ?? 0) + 1;
            for (const t of x.types) fp.byType[t] = (fp.byType[t] ?? 0) + 1;
            row('masked-clear', x, x.place, null, null, `${x.what} ${x.types.join('+')}`);
        }
        // The identities within the document: an entity's masked occurrences under two ids or more; an id over two entities or more.
        const byEntity = new Map<string, { item: LotItem; ids: Set<string>; n: number }>();
        const byId = new Map<string, Map<string, LotItem>>();
        doc.entities.forEach((e, k) => {
            const r = read.items[k]!;
            if (!NAMED.has(e.family) || r.ids.length === 0) return;
            const at = byEntity.get(e.entity) ?? { item: e, ids: new Set<string>(), n: 0 };
            for (const id of r.ids) at.ids.add(id);
            at.n++;
            byEntity.set(e.entity, at);
            for (const id of r.ids) (byId.get(id) ?? byId.set(id, new Map()).get(id)!).set(e.entity, e);
        });
        for (const [entity, at] of byEntity) {
            if (at.n < 2) continue;
            const f = (s.identities.byFamily[at.item.family] ??= { entities: 0, split: 0, merged: 0 });
            s.identities.entities++;
            f.entities++;
            if (at.ids.size < 2) continue;
            s.identities.split++;
            f.split++;
            const forms = [...new Set(doc.entities.filter((e) => e.entity === entity).map((e) => e.surface))].join(' | ');
            row('duplicate', { start: at.item.start, end: at.item.end, surface: forms }, placeOf(at.item), at.item.family, entity, `${at.ids.size} ids`);
        }
        const occurrences = (id: string) => doc.entities.filter((e, k) => NAMED.has(e.family) && read.items[k]!.ids.includes(id)).length;
        for (const [id, entities] of byId) {
            if (occurrences(id) < 2) continue;
            s.identities.tags++;
            if (entities.size < 2) continue;
            s.identities.merged++;
            const first = [...entities.values()][0]!;
            (s.identities.byFamily[first.family] ??= { entities: 0, split: 0, merged: 0 }).merged++;
            row('merged', { start: first.start, end: first.end, surface: [...entities.values()].map((e) => e.surface).join(' | ') }, placeOf(first), first.family, [...entities.keys()].join(' | '), id);
        }
        (doc.notDue ?? []).forEach((d, k) => {
            const at = (s.notDue[d.reason] ??= { masked: 0, partial: 0, clear: 0, refused: 0 });
            at[read.notDue[k]!]++;
        });
        doc.doubtful.forEach((d, k) => {
            const at = (s.doubtful[d.reason] ??= { masked: 0, partial: 0, clear: 0, refused: 0 });
            at[read.doubtful[k]!]++;
        });
    }
    if (measured !== lines.size) throw new Error(`${lines.size - measured} lines of no page of the lot`);
    return s;
}

const percent = (n: number, d: number): string => (d === 0 ? '-' : `${((100 * n) / d).toFixed(1)}%`);
const tallyRow = (name: string, t: Tally): string =>
    `| ${name} | ${t.due} | ${t.partial + t.clear} (${percent(t.partial + t.clear, t.due - t.refused)}) | ${t.partial} | ${t.clear} | ${t.refused} | ${t.wrongType} | ${t.wrongFamily} | ${t.joined} | ${t.addressWhole} |`;
const HEAD = ['| | Due | In clear or in part | In part | In clear | Refused | Wrong type | Wrong family | Joined | Address whole |', '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|'];

/** The lot's section of a run's summary: the counts above as tables, prose and tables apart, and the disagreements by kind. */
export function lotSummary(s: LotScore, read = false): string {
    const byPlace = (record: Record<string, Record<Place, Tally>>) => Object.keys(record).sort().flatMap((k) => [tallyRow(`${k}, prose`, record[k]!.prose), tallyRow(`${k}, tables`, record[k]!.tables)])
        .filter((row) => !/\| 0 \| 0 \(-\)/u.test(row));
    const errors: Record<string, number> = {};
    for (const r of s.rows) errors[`${r.error}, ${r.place}`] = (errors[`${r.error}, ${r.place}`] ?? 0) + 1;
    const list = (r: Record<string, number>) => Object.entries(r).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k} ${v}`).join('; ') || 'none';
    const outcomes = (by: Record<string, Record<Outcome, number>>) => Object.entries(by).sort(([, a], [, b]) => (b.masked + b.partial + b.clear) - (a.masked + a.partial + a.clear))
        .map(([reason, o]) => `- ${o.masked}, ${o.partial}, ${o.clear}${o.refused > 0 ? ` (refused ${o.refused})` : ''}: ${reason}`);
    const fp = s.falsePositives;
    const id = s.identities;
    return [
        read ? '## The real documents, with their readings' : '## The real documents', '',
        `${s.documents} documents, ${s.pages} pages; pages refused: ${list(s.refusedPages)}. A rate is over the due items not refused. Cut at line ends by units `
            + `alone, the bound a client holds a page to, ${s.pastTheTokens.documents} documents hold ${s.pastTheTokens.pages} pages past the model's tokens, which the model reads in its windows: ${list(s.pastTheTokens.byDocument)}; their items apart:`, '',
        ...HEAD, tallyRow('past the tokens', s.pastTheTokens.items), '',
        ...HEAD, tallyRow('**all**', s.total), tallyRow('prose', s.byPlace.prose), tallyRow('tables', s.byPlace.tables), '',
        '### By family', '', ...HEAD, ...byPlace(s.byFamily), '',
        '### By kind of document', '', ...HEAD, ...byPlace(s.byKind), '',
        `False positives: ${fp.total} (prose ${fp.byPlace.prose}, tables ${fp.byPlace.tables}): spans over no due item ${fp.spans}, controls masked under a span not counted itself, one that also covers a due item or one over doubtful letters alone, ${fp.total - fp.spans} (controls masked ${fp.controlsMasked} of ${fp.controls}); by type ${list(fp.byType)}; by kind of document ${list(fp.byKind)}. Spans over doubtful letters alone, unscored: ${fp.onDoubtful}.`, '',
        `Identities within a document: of ${id.entities} named entities masked twice or more, ${id.split} under two identities or more; of ${id.tags} identities over two occurrences or more, ${id.merged} over two entities or more; by family ${Object.entries(id.byFamily).map(([f, x]) => `${f} ${x.split}/${x.entities} split, ${x.merged} merged`).join('; ')}.`, '',
        `The disagreements, by kind and place: ${list(errors)}.`, '',
        '### The doubtful items, suspended, by their reason: masked, in part, in clear', '',
        ...outcomes(s.doubtful), '',
        ...(Object.keys(s.notDue).length === 0 ? [] : ['### The items read as not due, by their reason: masked, in part, in clear (a span over one alone a false positive above)', '', ...outcomes(s.notDue), '']),
    ].join('\n');
}
