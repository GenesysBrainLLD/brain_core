// The tables' prototype, the benchmark's alone and never the product's: a lot's table read row by row, beside the table read whole as
// the product reads it, a page at a time (lot.ts). A table is the comma-separated text a lot's document holds, its records and fields
// read as RFC 4180 writes them, each field's value at its offsets in the document, a quoted field's quotes outside it. Row by row, each
// record after the header is a text of its own, each of its fields that holds a letter or a digit on a line after its column's title
// ("Name: value"), each value read beside its column's words; the header's record and those before it, each alone, as written. A row's
// spans are read back onto the document's offsets field by field; a span over a title alone has no place there and is counted apart.

import { createHash } from 'node:crypto';
import type { Lot, LotDocument, LotTable } from './lot.ts';
import { addRead, documentSpans, pageId, readDocument, tally as emptyTally, type DocSpan, type PageLine, type Tally } from './lotScore.ts';

/** A record of a table: its number from 1, each field's value as a stretch of the document, and the record's own, its quotes in it. */
export type TableRecord = { readonly number: number; readonly fields: ReadonlyArray<readonly [number, number]>; readonly raw: readonly [number, number] };

/** The records of a comma-separated text, each field's value at its offsets: a quoted field's value inside its quotes; CRLF or LF ends a record. */
export function recordsOf(text: string): TableRecord[] {
    const records: TableRecord[] = [];
    let fields: Array<readonly [number, number]> = [];
    let i = 0;
    let from = 0;
    while (i < text.length) {
        if (fields.length === 0) from = i;
        let start = i;
        let end: number;
        if (text[i] === '"') {
            start = i + 1;
            let j = start;
            for (;;) {
                const q = text.indexOf('"', j);
                if (q === -1) throw new Error(`a quoted field from offset ${i} is never closed`);
                if (text[q + 1] === '"') { j = q + 2; continue; }
                end = q;
                i = q + 1;
                break;
            }
        } else {
            let j = i;
            while (j < text.length && text[j] !== ',' && text[j] !== '\n' && text[j] !== '\r') j++;
            end = j;
            i = j;
        }
        fields.push([start, end]);
        if (text[i] === ',') { i++; if (i === text.length) fields.push([i, i]); continue; }
        const to = i;
        if (text[i] === '\r' && text[i + 1] === '\n') i += 2;
        else if (text[i] === '\n' || text[i] === '\r') i++;
        else if (i < text.length) throw new Error(`a quoted field at offset ${start - 1} runs on into its record`);
        records.push({ number: records.length + 1, fields, raw: [from, to] });
        fields = [];
    }
    if (fields.length > 0) records.push({ number: records.length + 1, fields, raw: [from, text.length] });
    return records;
}

/** A row's text and where each of its pieces stands in the document: the text's [at, at + end - start) is the document's [start, end). */
export type RowText = { readonly record: number; readonly text: string; readonly pieces: ReadonlyArray<{ readonly at: number; readonly start: number; readonly end: number }> };

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

/** A table's texts row by row: the header's record and those before it, each as written; every later record, each value after its title. */
export function rowTextsOf(doc: LotDocument, table: LotTable): RowText[] {
    const records = recordsOf(doc.text);
    const header = records[table.header - 1];
    if (header === undefined) throw new Error(`${doc.id}: no record ${table.header}, its header's`);
    const titles = header.fields.map(([start, end]) => doc.text.slice(start, end));
    return records.map((r): RowText => {
        if (r.number <= table.header) {
            // As written: the record's own stretch, its first and last fields' quotes with it.
            const [start, end] = r.raw;
            return { record: r.number, text: doc.text.slice(start, end), pieces: [{ at: 0, start, end }] };
        }
        let text = '';
        const pieces: Array<{ at: number; start: number; end: number }> = [];
        r.fields.forEach(([start, end], k) => {
            if (!LETTER_OR_DIGIT.test(doc.text.slice(start, end))) return;
            text += `${text === '' ? '' : '\n'}${titles[k] ?? `Column ${k + 1}`}: `;
            pieces.push({ at: text.length, start, end });
            text += doc.text.slice(start, end);
        });
        return { record: r.number, text, pieces };
    });
}

/** A span over a row's text, read back onto the document: one span a piece it overlaps, on that piece's offsets; none where it covers a title alone. */
export function spansBack<S extends { readonly start: number; readonly end: number }>(row: RowText, spans: readonly S[]): { readonly spans: S[]; readonly titles: number } {
    const out: S[] = [];
    let titles = 0;
    for (const s of spans) {
        const placed = row.pieces.flatMap((p) => {
            const from = Math.max(s.start, p.at);
            const to = Math.min(s.end, p.at + p.end - p.start);
            return from < to ? [{ ...s, start: p.start + from - p.at, end: p.start + to - p.at }] : [];
        });
        if (placed.length === 0) titles++;
        out.push(...placed);
    }
    return { spans: out, titles };
}

/** What the tables' measure stores of a text (run.ts, measureTables): a page of the table read whole, or a row; its repetition; its time. */
export type TableLine = PageLine & {
    readonly repeat: number; readonly table: string; readonly way: 'whole' | 'rows'; readonly index: number; readonly ms: number;
    readonly timings?: Readonly<Record<string, number>> | null;
};

/** A table's reading one way: its due items' tally, its false positives, and the items masked whole the other way that this one leaves. */
type Way = { readonly tally: Tally; readonly falsePositives: number; readonly titles: number; readonly ms: readonly number[]; readonly nerMs: readonly number[]; readonly texts: number };

const median = (xs: readonly number[]): number | null => {
    if (xs.length === 0) return null;
    const s = [...xs].sort((a, b) => a - b);
    return s.length % 2 === 1 ? s[s.length >> 1]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2;
};

/**
 * Each table's items found whole and row by row, on the first repetition's maskings (every repetition's must be the same, else refused),
 * each item's outcome both ways, the items one way masks and the other does not, and the time of every repetition each way.
 */
export function scoreTables(lot: Lot, lines: readonly TableLine[]) {
    const out: Record<string, unknown> = {};
    for (const table of lot.tables) {
        const doc = lot.documents.find((d) => d.id === table.document)!;
        const mine = lines.filter((l) => l.table === doc.id);
        const repeats = [...new Set(mine.map((l) => l.repeat))].sort((a, b) => a - b);
        // Before any sum: each way of each repetition holds its texts exactly, each once and of its digest -- the document's pages whole,
        // its rows that hold a value --, each span with its readings, and every repetition masks as the first.
        const texts: Record<'whole' | 'rows', ReadonlyMap<number, string>> = {
            whole: new Map(doc.pages.map((p, i) => [i, p.text] as const)),
            rows: new Map(rowTextsOf(doc, table).filter((r) => r.text !== '').map((r) => [r.record, r.text] as const)),
        };
        for (const r of repeats) {
            for (const way of ['whole', 'rows'] as const) {
                const of = mine.filter((l) => l.repeat === r && l.way === way);
                const keys = of.map((l) => l.index);
                const expected = [...texts[way].keys()];
                if (keys.length !== new Set(keys).size || keys.length !== expected.length || expected.some((k) => !keys.includes(k))) {
                    throw new Error(`${doc.id} ${way}: repetition ${r} holds other texts than its ${expected.length}, each once`);
                }
                for (const l of of) {
                    if (l.sha256 !== sha256(texts[way].get(l.index)!)) throw new Error(`${doc.id} ${way} ${l.index}: repetition ${r} measured another text`);
                    if (l.refused === null && (l.readings === undefined || l.readings.length !== l.spans.length)) throw new Error(`${doc.id} ${way} ${l.index}: spans without their readings`);
                }
            }
        }
        const masked = (l: TableLine) => JSON.stringify([l.refused, l.spans, l.readings]);
        for (const r of repeats.slice(1)) {
            for (const l of mine.filter((x) => x.repeat === r)) {
                const first = mine.find((x) => x.repeat === repeats[0] && x.way === l.way && x.index === l.index);
                if (first === undefined || masked(first) !== masked(l)) throw new Error(`${doc.id} ${l.way} ${l.index}: repetition ${r} masked otherwise than the first`);
            }
        }
        const at = (way: 'whole' | 'rows') => mine.filter((l) => l.repeat === repeats[0] && l.way === way);
        const whole = readDocument(doc, documentSpans(doc, new Map(at('whole').map((l) => [pageId(doc.id, l.index), l] as const))), true);
        const rows = rowTextsOf(doc, table);
        const back: DocSpan[] = [];
        const refused: Array<{ start: number; end: number; reason: string }> = [];
        let titles = 0;
        for (const l of at('rows')) {
            const row = rows.find((x) => x.record === l.index)!;
            if (l.refused !== null) { for (const p of row.pieces) refused.push({ start: p.start, end: p.end, reason: l.refused }); continue; }
            const spans = l.spans.map(([start, end, type, tag], i) => ({ start, end, type, tag, category: l.readings?.[i]?.[0] ?? null, cats: l.readings?.[i]?.[1] ?? [] }));
            const read = spansBack(row, spans);
            titles += read.titles;
            back.push(...read.spans);
        }
        back.sort((a, b) => a.start - b.start);
        const byRows = readDocument(doc, { spans: back, refused }, true);
        const way = (read: ReturnType<typeof readDocument>, w: 'whole' | 'rows', titled: number): Way => {
            const tally: Tally = emptyTally();
            for (const r of read.items) addRead(tally, r);
            const timed = repeats.map((k) => mine.filter((l) => l.repeat === k && l.way === w));
            return {
                tally, falsePositives: read.spurious.length, titles: titled, texts: timed[0]!.length,
                ms: timed.map((ls) => ls.reduce((n, l) => n + l.ms, 0)), nerMs: timed.map((ls) => Math.round(ls.reduce((n, l) => n + (l.timings?.ner ?? 0), 0))),
            };
        };
        const byFamily: Record<string, { due: number; whole: number; rows: number }> = {};
        const gained: string[] = [];
        const lost: string[] = [];
        doc.entities.forEach((e, k) => {
            const f = (byFamily[e.family] ??= { due: 0, whole: 0, rows: 0 });
            f.due++;
            const [w, r] = [whole.items[k]!.outcome === 'masked', byRows.items[k]!.outcome === 'masked'];
            if (w) f.whole++;
            if (r) f.rows++;
            if (r && !w) gained.push(`${e.family}: ${e.surface}`);
            if (w && !r) lost.push(`${e.family}: ${e.surface}`);
        });
        const [w, r] = [way(whole, 'whole', 0), way(byRows, 'rows', titles)];
        out[doc.id] = {
            items: doc.entities.length, repeats: repeats.length, whole: w, rows: r, byFamily, gained: gained.length, lost: lost.length, gainedItems: gained, lostItems: lost,
            medianMs: { whole: median(w.ms), rows: median(r.ms) }, medianNerMs: { whole: median(w.nerMs), rows: median(r.nerMs) },
        };
    }
    return out;
}

/** The tables' section of a run's summary: each table's items both ways, what one way masks that the other leaves, and the times. */
export function tablesSummary(tables: ReturnType<typeof scoreTables>): string {
    const out = ['## The tables, whole and row by row', '',
        '| Table | Items | Whole: masked, in part, in clear | Rows: masked, in part, in clear | Masked by rows alone | Masked whole alone | False positives whole, rows (titles) | Texts whole, rows | Median ms whole, rows (ratio) | NER ms whole, rows |',
        '|---|---:|---|---|---:|---:|---|---|---|---|'];
    for (const [name, raw] of Object.entries(tables)) {
        const t = raw as { items: number; repeats: number; whole: Way; rows: Way; gained: number; lost: number; medianMs: { whole: number | null; rows: number | null }; medianNerMs: { whole: number | null; rows: number | null } };
        const ratio = t.medianMs.whole === null || t.medianMs.rows === null || t.medianMs.whole === 0 ? '-' : (t.medianMs.rows / t.medianMs.whole).toFixed(2);
        out.push(`| ${name} | ${t.items} | ${t.whole.tally.masked}, ${t.whole.tally.partial}, ${t.whole.tally.clear} | ${t.rows.tally.masked}, ${t.rows.tally.partial}, ${t.rows.tally.clear} | ${t.gained} | ${t.lost} | ${t.whole.falsePositives}, ${t.rows.falsePositives} (${t.rows.titles}) | ${t.whole.texts}, ${t.rows.texts} | ${t.medianMs.whole}, ${t.medianMs.rows} (${ratio}) | ${t.medianNerMs.whole}, ${t.medianNerMs.rows} |`);
    }
    out.push('', 'By family, masked whole and row by row of the due items:', '');
    for (const [name, raw] of Object.entries(tables)) {
        const t = raw as { byFamily: Record<string, { due: number; whole: number; rows: number }> };
        out.push(`- ${name}: ${Object.entries(t.byFamily).map(([f, x]) => `${f} ${x.whole}/${x.rows} of ${x.due}`).join('; ')}`);
    }
    return `${out.join('\n')}\n`;
}
