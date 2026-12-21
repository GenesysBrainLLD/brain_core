// The real documents' score (lotScore.ts) on documents and page lines planted in memory: each item's outcome and errors, the false
// positives and the doubtful items' letters, the places, the refused pages, the identities within a document, and the lines held to
// their pages. Every name and text here is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { Category } from '../../services/masker/src/categories.ts';
import type { EntityType } from '../../services/masker/src/entities.ts';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pagesOf, readReadings, withReadings, type Lot, type LotDocument, type LotPage } from './lot.ts';
import { documentSpans, lotSummary, pageId, readDocument, scoreLot, type PageLine } from './lotScore.ts';

const tag = (type: string, n: number) => `[${type}_${n.toString(16).padStart(16, '0')}]`;
const tier3 = (type: string, n: number) => `[${type}_${'0'.repeat(15)}1_${n}]`;

type ItemSpec = readonly [surface: string, family: Category, type: EntityType, entity: string, from?: number, row?: number];

/** A document of `text` cut at `cuts`, its items found from `from`, its controls and doubtful items likewise. */
function documentOf(id: string, kind: string, text: string, spec: {
    readonly items?: readonly ItemSpec[]; readonly controls?: readonly string[]; readonly doubtful?: ReadonlyArray<readonly [string, Category, EntityType]>;
    readonly cuts?: readonly number[]; readonly cells?: ReadonlyArray<readonly [number, number]>;
}): LotDocument {
    const at = (surface: string, from = 0) => { const start = text.indexOf(surface, from); assert.ok(start >= 0, surface); return { start, end: start + surface.length, surface }; };
    const bounds = [0, ...(spec.cuts ?? []), text.length];
    const pages: LotPage[] = bounds.slice(0, -1).map((start, k) => ({ start, text: text.slice(start, bounds[k + 1]) }));
    return {
        id, project: `P-${id}`, order: 1, kind, text, pages, cells: spec.cells ?? [],
        entities: (spec.items ?? []).map(([surface, family, type, entity, from, row]) => ({ ...at(surface, from), family, type, entity, ...(row === undefined ? {} : { row, column: 1 }) })),
        controls: (spec.controls ?? []).map((surface) => at(surface)), doubtful: (spec.doubtful ?? []).map(([surface, family, type]) => ({ ...at(surface), family, type, reason: 'open' })),
    };
}

type SpanSpec = readonly [surface: string, tag: string, cats: readonly string[], from?: number];

/** A page's line: its spans found on its own text, each with its readings; or the route's refusal. */
function lineOf(doc: LotDocument, k: number, spans: readonly SpanSpec[], refused: string | null = null): [string, PageLine] {
    const page = doc.pages[k]!;
    const placed = spans.map(([surface, written, cats, from]) => {
        const start = page.text.indexOf(surface, from ?? 0);
        assert.ok(start >= 0, surface);
        return { start, end: start + surface.length, written, cats };
    }).sort((a, b) => a.start - b.start);
    return [pageId(doc.id, k), {
        id: pageId(doc.id, k), sha256: createHash('sha256').update(page.text).digest('hex'), refused, start: page.start, length: page.text.length,
        spans: placed.map((s) => [s.start, s.end, s.written.slice(1).split('_')[0]!, s.written, 'ner'] as const), readings: placed.map((s) => [s.cats[0] ?? null, s.cats] as const),
    }];
}

const lotOf = (documents: readonly LotDocument[], tables: readonly string[] = []): Lot => ({
    documents, projects: documents.map((d) => ({ id: d.project, group: false, documents: [d.id] })), tables: tables.map((document) => ({ document, header: 1, columns: [] })),
});

// @lesson -- red with an outcome read on other letters than the item's, a wrong type read from the readings or a wrong family from the
// tag, a family wrong where no reading was given, or a span over two items not joined (lotScore.ts, readDocument).
test('@lesson each due item\'s outcome and errors: masked, in part, in clear; a wrong type by the tag over it, a wrong family by its readings under the right type, none where no reading stands; two items under one span joined', () => {
    const text = 'Ada Lovelace met Grace Hopper of Northgate in Leeds; Ann Bo and Cy Day. Kent.';
    const doc = documentOf('a', 'letter', text, { items: [
        ['Ada Lovelace', 'person', 'PERSON', 'e1'], ['Grace Hopper', 'person', 'PERSON', 'e2'], ['Northgate', 'organization', 'ORGANIZATION', 'e3'],
        ['Leeds', 'city', 'LOCATION', 'e4'], ['Ann Bo', 'person', 'PERSON', 'e5'], ['Cy Day', 'person', 'PERSON', 'e6'], ['Kent', 'region', 'LOCATION', 'e7'],
    ] });
    const lines = new Map([lineOf(doc, 0, [
        ['Ada Lovelace', tag('PERSON', 1), ['person']], ['Grace', tag('PERSON', 2), ['person']], ['Northgate', tag('PERSON', 3), ['person']],
        ['Leeds', tag('LOCATION', 4), ['region']], ['Ann Bo and Cy Day', tag('PERSON', 5), []], ['Kent', tag('LOCATION', 6), ['city', 'region']],
    ])]);
    const read = readDocument(doc, documentSpans(doc, lines), false);
    assert.deepEqual(read.items.map((r) => [r.outcome, r.wrongType, r.wrongFamily, r.joined]), [
        ['masked', false, false, false], ['partial', false, false, false], ['masked', true, false, false], ['masked', false, true, false], ['masked', false, false, true], ['masked', false, false, true],
        ['masked', false, false, false],
    ]);
    assert.deepEqual(read.items.map((r) => r.cats.join('+')), ['person', 'person', 'person', 'region', '', '', 'city+region'], 'every category a reading over an item credits, its own reading\'s beside');
    const clear = readDocument(doc, documentSpans(doc, new Map([lineOf(doc, 0, [])])), false);
    assert.deepEqual(clear.items.map((r) => r.outcome), ['clear', 'clear', 'clear', 'clear', 'clear', 'clear', 'clear']);
});

// @lesson -- red with a span over doubtful letters alone counted a false positive, or one over doubtful and clear letters left out, a
// span over no letter left out, a control counted twice or never, or a span's place read from its type (lotScore.ts, readDocument).
test('@lesson the false positives: a span over no due item, a control masked under a span that also covers a due item once; a span over doubtful letters alone is none, one that runs past them is; each by its place, a table\'s document or a grid\'s cell', () => {
    const text = 'Sent by Ada in May to Kew Gardens desk; the list: Room 4.';
    const doc = documentOf('b', 'email', text, { items: [['Ada', 'person', 'PERSON', 'e1']], controls: ['May', 'desk'], doubtful: [['Kew Gardens', 'site', 'LOCATION']], cells: [[text.indexOf('Room'), text.indexOf('Room') + 6]] });
    const lines = new Map([lineOf(doc, 0, [
        ['Sent', tag('ORGANIZATION', 1), []], ['Ada in May', tag('PERSON', 2), []], ['Kew Gardens', tag('LOCATION', 3), []], ['desk', tag('LOCATION', 4), []],
        ['Room', tag('ORGANIZATION', 5), []], [';', tag('ORGANIZATION', 6), []],
    ])]);
    const read = readDocument(doc, documentSpans(doc, lines), false);
    assert.deepEqual(read.spurious.map((s) => [s.surface, s.what, s.place]), [['Sent', 'span', 'prose'], ['desk', 'span', 'prose'], [';', 'span', 'prose'], ['Room', 'span', 'tables'], ['May', 'control', 'prose']]);
    assert.equal(read.onDoubtful, 1, 'the span over the doubtful item alone');
    assert.deepEqual(read.controls.map((c) => c.outcome), ['masked', 'masked']);
    const runOn = readDocument(doc, documentSpans(doc, new Map([lineOf(doc, 0, [['Kew Gardens desk', tag('LOCATION', 3), []]])])), false);
    assert.deepEqual([runOn.onDoubtful, runOn.spurious.map((s) => s.surface)], [0, ['Kew Gardens desk']], 'past the doubtful letters, a false positive, the control under it once');
    assert.ok(readDocument(doc, documentSpans(doc, lines), true).spurious.every((s) => s.place === 'tables' || s.what === 'control'), 'a table\'s spans are the tables\'');
});

// @lesson -- red with a page's spans left at the page's own offsets, a refused page's items scored as in clear, a line of another text or
// of no page read (lotScore.ts, documentSpans, scoreLot).
test('@lesson a document is read on its own offsets, its pages\' spans moved onto them; a refused page\'s items are refused, never in clear; a page never measured, a line of another text and a line of no page refused', () => {
    const text = 'Pay Ada now.\nPay Bo now.\nPay Cy now.\n';
    const doc = documentOf('c', 'statement', text, { items: [['Ada', 'person', 'PERSON', 'e1'], ['Bo', 'person', 'PERSON', 'e2'], ['Cy', 'person', 'PERSON', 'e3']], cuts: [13, 25] });
    const lines = new Map([lineOf(doc, 0, [['Ada', tag('PERSON', 1), ['person']]]), lineOf(doc, 1, [['Bo', tag('PERSON', 2), ['person']]]), lineOf(doc, 2, [], 'too_many_identities')]);
    const spans = documentSpans(doc, lines);
    assert.deepEqual(spans.spans.map((s) => text.slice(s.start, s.end)), ['Ada', 'Bo']);
    assert.deepEqual(spans.refused, [{ start: 25, end: 37, reason: 'too_many_identities' }]);
    assert.deepEqual(readDocument(doc, spans, false).items.map((r) => r.outcome), ['masked', 'masked', 'refused']);
    const score = scoreLot(lotOf([doc]), lines);
    assert.deepEqual([score.total.due, score.total.masked, score.total.refused, score.total.clear, score.refusedPages], [3, 2, 1, 0, { too_many_identities: 1 }]);
    const without = new Map([...lines].filter(([id]) => id !== pageId('c', 1)));
    assert.throws(() => documentSpans(doc, without), /c was not measured to its end/u);
    const other = new Map([...lines, [pageId('c', 1), { ...lines.get(pageId('c', 1))!, sha256: 'x' }]]);
    assert.throws(() => documentSpans(doc, other), /c\/p2 was measured as another text/u);
    assert.throws(() => scoreLot(lotOf([doc]), new Map([...lines, lineOf(documentOf('z', 'x', 'Zed.', {}), 0, [])])), /1 lines of no page of the lot/u);
});

// @lesson -- red with a page found by its digest at a line's end alone, or a client's page placed on the line's end its cut leaves on
// neither page (lotScore.ts, documentSpans; lot.ts, pagesOf): a page cut with no line's end, one of lines broken by CR alone, or an empty
// last page, measured and refused; or a cut between a surrogate pair's halves.
test('@lesson each page is read at the offset and length its line names, the pages tiling their document: cuts with no line\'s end, lines broken by CR alone, an empty last page after a line\'s end, a surrogate pair at the bound kept on one page; a page out of its place refused', () => {
    const pair = String.fromCodePoint(0x1f600);
    // Each text, and where the client's cut leaves its second page: past the line's end it drops, never on it.
    const texts: Readonly<Record<string, readonly [string, number]>> = {
        'a line past the bound': ['x'.repeat(20_001), 20_000], 'lines broken by CR alone': ['ab\r'.repeat(7_000), 20_000],
        'a line\'s end at the bound': [`${'y'.repeat(20_000)}\n`, 20_001], 'a pair at the bound': [`${'z'.repeat(19_999)}${pair}tail`, 19_999],
    };
    for (const [name, [text, second]] of Object.entries(texts)) {
        const pages = pagesOf(text);
        assert.deepEqual([pages.length, pages[1]?.start], [2, second], name);
        for (const p of pages) assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(p.text), `${name}: no half of a pair on a page`);
        const doc = { ...documentOf('t', 'ledger', text, {}), pages };
        const lines = new Map(pages.map((p, k) => [pageId('t', k), { id: pageId('t', k), sha256: createHash('sha256').update(p.text).digest('hex'), refused: null, spans: [], readings: [], start: p.start, length: p.text.length }] as const));
        assert.deepEqual(documentSpans(doc, lines).pages.map((p) => [p.start, p.text.length]), pages.map((p) => [p.start, p.text.length]), name);
    }
    const text = 'Pay Ada now.\nPay Bo now.\n';
    const doc = documentOf('u', 'statement', text, { cuts: [13] });
    const lines = new Map([lineOf(doc, 0, []), lineOf(doc, 1, [])]);
    const moved = new Map([...lines, [pageId('u', 1), { ...lines.get(pageId('u', 1))!, start: 14, length: 11 }]]);
    assert.throws(() => documentSpans(doc, moved), /u\/p2 does not start where the page before it ended/u);
    const unplaced = new Map([...lines, [pageId('u', 1), { ...lines.get(pageId('u', 1))!, start: undefined, length: undefined }]]);
    assert.throws(() => documentSpans(doc, unplaced), /u\/p2 names no stretch of its document/u);
});

// @lesson -- red with an entity of one occurrence counted, two ids of one entity read as one, an identity over two entities missed, or a
// place's item counted beside the names (lotScore.ts, scoreLot): the identities within a document, persons and organizations alone.
test('@lesson within a document, a named entity masked twice or more under two identities is split, and an identity over two entities merged; an entity masked once, a value\'s counters and a place under a name\'s tag count for neither', () => {
    const text = 'Ada Lovelace and Lovelace met Bo Day and Cy Day; Kew sent 12 and 12; Eve. Kew again. Zed paid, Zed left. Ely and Ely; Rye.';
    const doc = documentOf('d', 'minutes', text, { items: [
        ['Ada Lovelace', 'person', 'PERSON', 'e1'], ['Lovelace', 'person', 'PERSON', 'e1', 14], ['Bo Day', 'person', 'PERSON', 'e2'], ['Cy Day', 'person', 'PERSON', 'e3'],
        ['Kew', 'organization', 'ORGANIZATION', 'e4'], ['12', 'amount', 'AMOUNT', 'v1'], ['12', 'amount', 'AMOUNT', 'v1', 60], ['Eve', 'person', 'PERSON', 'e5'],
        ['Kew', 'organization', 'ORGANIZATION', 'e4', 70], ['Zed', 'person', 'PERSON', 'e6'], ['Zed', 'person', 'PERSON', 'e6', 90],
        ['Ely', 'city', 'LOCATION', 'c1'], ['Ely', 'city', 'LOCATION', 'c1', 110], ['Rye', 'city', 'LOCATION', 'c2'],
    ] });
    const lines = new Map([lineOf(doc, 0, [
        ['Ada Lovelace', tag('PERSON', 1), ['person']], ['Lovelace', tag('PERSON', 2), ['person'], 14], ['Bo Day', tag('PERSON', 3), ['person']], ['Cy Day', tag('PERSON', 3), ['person']],
        ['Kew', tag('ORGANIZATION', 4), ['organization']], ['12', tier3('AMOUNT', 1), ['amount']], ['12', tier3('AMOUNT', 2), ['amount'], 60], ['Eve', tag('PERSON', 5), ['person']],
        ['Kew', tag('ORGANIZATION', 4), ['organization'], 70], ['Zed', tier3('AMOUNT', 3), ['amount']], ['Zed', tier3('AMOUNT', 4), ['amount'], 90],
        ['Ely', tag('PERSON', 8), ['person']], ['Ely', tag('PERSON', 8), ['person'], 110], ['Rye', tag('PERSON', 5), ['person']],
    ])]);
    const score = scoreLot(lotOf([doc]), lines);
    // Two entities masked twice: one under two identities (split), one under one; two identities over two occurrences: one over two entities
    // (merged). A person under a value's counters writes no identity; a town under a person's tag counts in none, nor makes one recur.
    assert.deepEqual([score.identities.entities, score.identities.split, score.identities.tags, score.identities.merged], [2, 1, 2, 1]);
    assert.deepEqual(score.rows.filter((r) => r.error === 'duplicate' || r.error === 'merged').map((r) => [r.error, r.surface]), [['duplicate', 'Ada Lovelace | Lovelace'], ['merged', 'Bo Day | Cy Day']]);
});

test('the score counts by family, by kind of document and prose and tables apart, each disagreement a row of its kind, and each doubtful item by its reason', () => {
    const text = 'Name\nAda\nBo\n';
    const sheet = documentOf('s', 'people', text, { items: [['Ada', 'person', 'PERSON', 'e1', 0, 2], ['Bo', 'person', 'PERSON', 'e2', 0, 3]], doubtful: [['Name', 'person', 'PERSON']] });
    const prose = documentOf('p', 'letter', 'Dear Cy, Lea Moss', { items: [['Cy', 'person', 'PERSON', 'e3']], doubtful: [['Lea Moss', 'person', 'PERSON']] });
    const lines = new Map([lineOf(sheet, 0, [['Ada', tag('PERSON', 1), ['person']]]), lineOf(prose, 0, [['Lea', tag('PERSON', 2), ['person']]])]);
    const score = scoreLot(lotOf([sheet, prose], ['s']), lines);
    assert.deepEqual([score.byPlace.tables.due, score.byPlace.tables.clear, score.byPlace.prose.due, score.byPlace.prose.clear], [2, 1, 1, 1]);
    assert.deepEqual([score.byFamily.person!.tables.masked, score.byKind.people!.tables.clear, score.byKind.letter!.prose.clear], [1, 1, 1]);
    assert.deepEqual(score.rows.map((r) => [r.document, r.error, r.place, r.surface]), [['s', 'clear', 'tables', 'Bo'], ['p', 'clear', 'prose', 'Cy']]);
    assert.deepEqual(score.doubtful, { open: { masked: 0, partial: 1, clear: 1, refused: 0 } });
});

// @lesson -- red with an address's parts under its one span counted joined or of a wrong type, or with that excuse taken past the
// address: an amount, a part alone, or a part beside a person under an address's span (lotScore.ts, readDocument; categories.ts).
test('@lesson an address masked whole, its parts alone under one span of the address\'s type, is no join and no wrong type, each part credited by its readings and counted apart; an amount, a part alone or a part beside a person under an address\'s span is a wrong type, the person and the part joined', () => {
    const text = 'Ship to 12 Main St, Leeds LS1 4AB. Paid 45678. Ada Lovelace York. Kent.';
    const doc = documentOf('e', 'statement', text, { items: [
        ['12 Main St', 'street', 'ADDRESS', 'a1'], ['Leeds', 'city', 'LOCATION', 'a2'], ['LS1 4AB', 'postcode', 'ADDRESS', 'a3'], ['45678', 'amount', 'AMOUNT', 'v1'],
        ['Ada Lovelace', 'person', 'PERSON', 'e1'], ['York', 'city', 'LOCATION', 'a4'], ['Kent', 'city', 'LOCATION', 'a5'],
    ] });
    const lines = new Map([lineOf(doc, 0, [
        ['12 Main St, Leeds LS1 4AB', tier3('ADDRESS', 1), ['street', 'city', 'postcode']], ['45678', tier3('ADDRESS', 2), ['postcode']], ['Ada Lovelace York', tier3('ADDRESS', 3), ['city']],
        ['Kent', tier3('ADDRESS', 4), ['street']],
    ])]);
    const read = readDocument(doc, documentSpans(doc, lines), false);
    assert.deepEqual(read.items.map((r) => [r.addressWhole, r.joined, r.wrongType, r.wrongFamily]), [
        [true, false, false, false], [true, false, false, false], [true, false, false, false], [false, false, true, false], [false, true, true, false], [false, true, true, false],
        [false, false, true, false],
    ]);
    const score = scoreLot(lotOf([doc]), lines);
    assert.deepEqual([score.total.addressWhole, score.total.joined, score.total.wrongType], [3, 2, 4]);
    // A town under two spans, one of its address's parts and one joining it with a person: joined, so never the address whole.
    const two = documentOf('f', 'statement', 'Ship to 9 Kew Rd York Ada Day.', { items: [['9 Kew Rd', 'street', 'ADDRESS', 'b1'], ['York', 'city', 'LOCATION', 'b2'], ['Ada Day', 'person', 'PERSON', 'e2']] });
    const split = new Map([lineOf(two, 0, [['9 Kew Rd Yo', tier3('ADDRESS', 5), ['street', 'city']], ['rk Ada Day', tag('PERSON', 6), ['person']]])]);
    assert.deepEqual(readDocument(two, documentSpans(two, split), false).items.map((r) => [r.addressWhole, r.joined, r.wrongType]), [[true, false, false], [false, true, true], [false, true, false]]);
});

// @lesson -- red with a client's pages past the model's tokens left uncounted, counted by their units, or their items not apart (lotScore.ts,
// scoreLot; lot.ts, pastTheTokens): the model reads them in its windows, and the score says how many, where, and what became of their items.
test('@lesson the score counts a client\'s pages past the model\'s tokens, by document, and their items apart, and its summary says them beside its totals', () => {
    const line = Array.from({ length: 12 }, (_, k) => `x${k}y z${k}w`).join(' ');
    // A page past the tokens, then a page within them that a client's cut at its units leaves: the second one's item not apart.
    const first = `${Array.from({ length: 190 }, () => line).join('\n')}\nDora Fenwick`;
    const long = `${first}\n${'Eli Marsh wrote. '.repeat(Math.ceil((20_000 - first.length) / 17) + 40)}`;
    const cut = pagesOf(long);
    assert.ok(cut.length === 2 && cut[0]!.text === first, 'the control: two client pages, the first past the tokens');
    const dense = { ...documentOf('dense', 'register', long, { items: [['Dora Fenwick', 'person', 'PERSON', 'e1'], ['Eli Marsh', 'person', 'PERSON', 'e2', first.length]] }), pages: cut };
    const short = documentOf('short', 'letter', 'Dear Cy,', { items: [['Cy', 'person', 'PERSON', 'e1']] });
    const lines = new Map([lineOf(dense, 0, [['Dora Fenwick', tag('PERSON', 2), ['person']]]), lineOf(dense, 1, [['Eli Marsh', tag('PERSON', 3), ['person']]]), lineOf(short, 0, [['Cy', tag('PERSON', 1), ['person']]])]);
    const score = scoreLot(lotOf([dense, short]), lines);
    assert.deepEqual([score.pastTheTokens.documents, score.pastTheTokens.pages, score.pastTheTokens.byDocument], [1, 1, { dense: 1 }]);
    assert.deepEqual([score.pastTheTokens.items.due, score.pastTheTokens.items.masked, score.total.due], [1, 1, 3]);
    const summary = lotSummary(score);
    assert.ok(summary.includes('1 documents hold 1 pages past the model\'s tokens, which the model reads in its windows: dense 1'), summary.slice(0, 600));
    assert.ok(summary.includes('| past the tokens | 1 | 0 ('), summary.slice(0, 900));
    assert.ok(summary.includes(`| **all** | ${score.total.due} | ${score.total.partial + score.total.clear} (`));
});

// @lesson -- red with a document's pages taken from the lot's own cut rather than its lines, a line of another text or a document not measured
// to its end read, or a line of no page left unsaid (lotScore.ts, documentSpans, scoreLot): a measure cut otherwise scored on other offsets.
test('@lesson a document\'s pages are the stretches its lines\' sha256 name, in order, so that a measure cut otherwise is scored on its own offsets; a line of another text, a text not measured to its end and a line of no page are refused', () => {
    const text = 'Ada Day wrote.\nCy Bo replied.\nEve Ng signed.';
    const doc = documentOf('d', 'letter', text, { items: [['Ada Day', 'person', 'PERSON', 'e1'], ['Cy Bo', 'person', 'PERSON', 'e2'], ['Eve Ng', 'person', 'PERSON', 'e3']] });
    // Measured in three pages cut at each line's end, the break on the earlier page, where the lot's own cut is one page.
    const cut = documentOf('d', 'letter', text, { cuts: [15, 30] });
    const lines = new Map([lineOf(cut, 0, [['Ada Day', tag('PERSON', 1), ['person']]]), lineOf(cut, 1, []), lineOf(cut, 2, [['Eve Ng', tag('PERSON', 3), ['person']]])]);
    const pagesRead = (named: ReadonlyMap<string, PageLine>) => { try { return documentSpans(doc, named).pages.map((p) => [p.start, p.text.length]); } catch (error) { return String(error); } };
    assert.deepEqual(pagesRead(lines), [[0, 15], [15, 15], [30, 14]]);
    const read = documentSpans(doc, lines);
    assert.deepEqual(read.spans.map((s) => text.slice(s.start, s.end)), ['Ada Day', 'Eve Ng']);
    assert.deepEqual(readDocument(doc, read, false).items.map((r) => r.outcome), ['masked', 'clear', 'masked']);
    // A client's cut drops the break between two pages: read too.
    const client = documentOf('d', 'letter', text, { cuts: [14] });
    const second = { ...client, pages: [client.pages[0]!, { start: 15, text: text.slice(15) }] };
    assert.deepEqual(pagesRead(new Map([lineOf(second, 0, []), lineOf(second, 1, [])])), [[0, 14], [15, text.length - 15]]);
    assert.throws(() => documentSpans(doc, new Map([lineOf(documentOf('d', 'letter', 'Another text.', {}), 0, [])])), /measured as another text/u);
    assert.throws(() => documentSpans(doc, new Map([lineOf(cut, 0, [])])), /not measured to its end/u);
    assert.throws(() => scoreLot(lotOf([doc]), new Map([...lines, [pageId('ghost', 0), lines.get(pageId('d', 0))!]])), /1 lines of no page of the lot/u);
});

// @lesson -- red with an item the lot's readings make not due counted for nothing, as a doubtful one, or a doubtful item no reading names
// counted otherwise (lot.ts, withReadings; lotScore.ts, readDocument): a not-due item masked alone no false positive, its penalty gone.
test('@lesson the readings: an item read as not due, due or doubtful, is no item -- masked alone a false positive, beside a due item none --, its outcome by its reason; a doubtful item read as due a due item of its family and entity; one no reading names suspended; a reading of no item, of a due item as due, or over another due item refuses them all', () => {
    const text = 'Ada Day filed act 12-3 for the R party; see slug acme-co; vendor Zeta Labs; paid Kay 12-4 now.';
    const doc = documentOf('r', 'notice', text, {
        items: [['Ada Day', 'person', 'PERSON', 'e1'], ['12-3', 'other_reference', 'IDENTIFIER', 'e2'], ['Kay', 'person', 'PERSON', 'e3'], ['12-4', 'other_reference', 'IDENTIFIER', 'e4']],
        doubtful: [['R', 'organization', 'ORGANIZATION'], ['acme-co', 'other_reference', 'IDENTIFIER'], ['Zeta Labs', 'organization', 'ORGANIZATION']],
    });
    const lines = new Map([lineOf(doc, 0, [['Ada Day', tag('PERSON', 1), ['person']], ['12-3', tag('IDENTIFIER', 2), ['other_reference']], ['R', tag('LOCATION', 2), ['region']],
        ['acme-co', tag('IDENTIFIER', 3), ['username']], ['Zeta Labs', tag('ORGANIZATION', 4), ['organization']], ['Kay 12-4', tag('PERSON', 5), ['person']]])]);
    const at = (surface: string) => ({ document: 'r', start: text.indexOf(surface), end: text.indexOf(surface) + surface.length });
    const readings = [{ ...at('12-3'), due: false as const, reason: 'a public act' }, { ...at('R'), due: true as const, family: 'organization' as const, entity: 'party-r' },
        { ...at('Zeta Labs'), due: false as const, reason: 'a product named for its vendor' }, { ...at('12-4'), due: false as const, reason: 'a public act' }];
    const written = scoreLot(lotOf([doc]), lines);
    const read = scoreLot(withReadings(lotOf([doc]), readings), lines);
    assert.deepEqual([written.total.due, written.total.masked, written.falsePositives.total, written.falsePositives.onDoubtful], [4, 4, 0, 3]);
    assert.deepEqual([read.total.due, read.total.masked, read.total.clear, read.total.wrongType], [3, 3, 0, 1], 'the acts no items, the party due and masked, of another type');
    assert.deepEqual([read.falsePositives.total, read.falsePositives.onDoubtful], [2, 1], 'the act and the product masked alone two false positives, the act beside a due name none, the slug suspended');
    assert.deepEqual(read.notDue, { 'a public act': { masked: 2, partial: 0, clear: 0, refused: 0 }, 'a product named for its vendor': { masked: 1, partial: 0, clear: 0, refused: 0 } });
    assert.deepEqual(read.doubtful, { open: { masked: 1, partial: 0, clear: 0, refused: 0 } }, 'the slug no reading names, suspended');
    assert.deepEqual(read.byFamily.organization?.prose.due, 1);
    assert.throws(() => withReadings(lotOf([doc]), [{ ...at('Day'), due: false }]), /a reading of no item/u);
    assert.throws(() => withReadings(lotOf([doc]), [{ ...at('Ada Day'), due: true, family: 'person', entity: 'x' }]), /a due item read as due/u);
    const over = documentOf('o', 'notice', 'Mr Ada Day.', { items: [['Ada Day', 'person', 'PERSON', 'e1']], doubtful: [['Ada', 'person', 'PERSON']] });
    assert.throws(() => withReadings(lotOf([over]), [{ document: 'o', start: 3, end: 6, due: true, family: 'person', entity: 'x' }]), /lays a due item over another/u);
    const folder = mkdtempSync(join(tmpdir(), 'readings-'));
    try {
        writeFileSync(join(folder, 'r.json'), JSON.stringify(readings));
        assert.deepEqual(readReadings(join(folder, 'r.json')), readings);
        writeFileSync(join(folder, 'bad.json'), JSON.stringify([{ document: 'r', start: 0, end: 3, due: true, family: 'planet', entity: 'x' }, { start: 0 }, { document: 'r', start: 0, end: 3, due: false, reason: 7 }]));
        assert.throws(() => readReadings(join(folder, 'bad.json')), /reading 0: due with no family of the profile or no entity\nreading 1: no document, offsets or due\nreading 2: a reason that is no text/u);
    } finally {
        rmSync(folder, { recursive: true, force: true });
    }
});
