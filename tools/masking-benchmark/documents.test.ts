import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plantedMasking } from './controls.ts';
import { builderDocument, builderDocuments, plantedDocument, readDocument, structureOf, type DocumentTruth, type PageMasking } from './documents.ts';
import { failedControls } from './controls.ts';
import { documentControls, documentsExit, pagesComplete, readStored, type StoredPage } from './run.ts';
import { measure } from './measure.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { identify } from '../../services/masker/src/tags/identity.ts';
import { deriveTagKeys } from '../../services/masker/src/tags/keys.ts';
import { canonicalName } from '../../services/masker/src/tags/normalize.ts';

const PAGE_ONE = 'This Agreement is governed by the law of England and Wales. Signed by Ada Lovelace.';
const PAGE_TWO = 'The courts of Wales decide. Ms. Lovelace keeps a copy.';
const LOCATION = (id: string) => `[LOCATION_${id}]`;
const PERSON = (id: string) => `[PERSON_${id}]`;

/** A page masked with the spans given, the route's text the same spans under another root's ids. */
function page(text: string, spans: ReadonlyArray<readonly [number, number, string, string]>): PageMasking {
    const mine = plantedMasking(text, spans.map(([s, e, tag]) => [s, e, tag] as const));
    const route = plantedMasking(text, spans.map(([s, e, , routeTag]) => [s, e, routeTag] as const));
    return { text, route: route.masked, masked: mine.masked, spans: mine.spans, model: [] };
}

const at = (text: string, surface: string, from = 0) => [text.indexOf(surface, from), text.indexOf(surface, from) + surface.length] as const;

const DOCUMENT: DocumentTruth = {
    name: 'two-pages', sourceDoc: 'pdf_0000000000000001', pages: [PAGE_ONE, PAGE_TWO], sentinel: 'quibblewick',
    known: [
        { surface: 'Wales', type: 'LOCATION' }, { surface: 'England', type: 'LOCATION' },
        { surface: 'Ada Lovelace', type: 'PERSON', person: 'Ada Lovelace' }, { surface: 'Ms. Lovelace', type: 'PERSON', person: 'Ada Lovelace', title: 'Ms.' },
    ],
};

test('the builder\'s nine documents: each kind at 10, 30 and 100 pages, every value typed, every title named', () => {
    const docs = builderDocuments();
    assert.deepEqual(docs.map((d) => [d.name, d.pages.length]), [['contract-10', 10], ['contract-30', 30], ['contract-100', 100], ['statement-10', 10], ['statement-30', 30], ['statement-100', 100], ['report-10', 10], ['report-30', 30], ['report-100', 100]]);
    for (const d of docs) {
        assert.ok(d.known.every((k) => k.title === undefined || k.surface.startsWith(`${k.title} `)), d.name);
        assert.ok(d.known.some((k) => k.surface === 'Ms. Okonkwo' || k.surface === 'Ms. Vance' || k.surface === 'Ms. Fairweather'), d.name);
        assert.ok(d.pages.some((p) => p.includes(d.sentinel)), `${d.name}: its sentinel is written`);
    }
});

test('two maskings of one page under two roots align: the tags as their types, a Tier 3 tag with its counter; another span does not', () => {
    assert.equal(structureOf('Pay [AMOUNT_0123456789abcdef_2] to [PERSON_0123456789abcdef].'), structureOf('Pay [AMOUNT_fedcba9876543210_2] to [PERSON_fedcba9876543210].'));
    assert.notEqual(structureOf('Pay [AMOUNT_0123456789abcdef_1] to Ada.'), structureOf('Pay [AMOUNT_0123456789abcdef_2] to Ada.'));
    assert.notEqual(structureOf('[PERSON_0123456789abcdef] wrote.'), structureOf('[ORGANIZATION_0123456789abcdef] wrote.'));
});

test('a document read from its pages: each known surface at every occurrence the search finds, a person\'s identities by form, and a surface masked on one page found in clear on another', () => {
    const reading = readDocument(DOCUMENT, [
        page(PAGE_ONE, [[...at(PAGE_ONE, 'England and Wales'), LOCATION('0000000000000001'), LOCATION('1000000000000001')], [...at(PAGE_ONE, 'Ada Lovelace'), PERSON('0000000000000002'), PERSON('1000000000000002')]]),
        page(PAGE_TWO, [[...at(PAGE_TWO, 'Lovelace'), PERSON('0000000000000003'), PERSON('1000000000000003')]]),
    ]);
    assert.deepEqual(reading.unaligned, []);
    const wales = reading.known.find((k) => k.surface === 'Wales')!;
    assert.deepEqual([wales.occurrences, wales.masked, wales.clear], [2, 1, 1], 'masked on page 1 inside its span, in clear on page 2');
    const titled = reading.known.find((k) => k.surface === 'Ms. Lovelace')!;
    assert.deepEqual([titled.occurrences, titled.masked], [1, 1], 'a title is owed nothing');
    assert.deepEqual(reading.persons, [{ person: 'Ada Lovelace', identities: 2, byIdentity: [
        { id: '1000000000000002', type: 'PERSON', forms: ['Ada Lovelace'], pages: 1, first: 1, last: 1 },
        { id: '1000000000000003', type: 'PERSON', forms: ['Ms. Lovelace'], pages: 1, first: 2, last: 2 },
    ] }], 'the route\'s tags, not the benchmark\'s own');
    const across = reading.inkwell.find((s) => s.surface === 'England and Wales');
    assert.equal(across, undefined, 'a surface the search finds once is not the class');
    assert.ok(reading.maskedEverywhere >= 1);
});

test('the INKWELL class across a document\'s pages: "Wales" masked alone on page one, in clear on page two, found by the search and counted', () => {
    const one = 'Governed by the law of Wales.';
    const doc: DocumentTruth = { ...DOCUMENT, pages: [one, PAGE_TWO] };
    const reading = readDocument(doc, [page(one, [[...at(one, 'Wales'), LOCATION('0000000000000001'), LOCATION('1000000000000001')]]), page(PAGE_TWO, [])]);
    const wales = reading.inkwell.find((s) => s.surface === 'Wales');
    assert.ok(wales !== undefined, JSON.stringify(reading.inkwell));
    assert.deepEqual([wales.masked, wales.leftOnItsPage, wales.leftElsewhere, wales.overEntities], [1, 0, 1, 1]);
    assert.deepEqual(wales.rows.map((r) => [r.page, r.written, r.cause]), [[2, 'Wales', 'masked-on-another-page']]);
});

test('a page whose two maskings do not align is said, and none of its occurrences is read', () => {
    const one = 'Governed by the law of Wales.';
    const misaligned: PageMasking = { ...page(one, [[...at(one, 'Wales'), LOCATION('0000000000000001'), LOCATION('1000000000000001')]]), route: one };
    const reading = readDocument({ ...DOCUMENT, pages: [one] }, [misaligned]);
    assert.deepEqual(reading.unaligned, [1]);
    assert.equal(reading.known.find((k) => k.surface === 'Wales')!.occurrences, 0);
});

test('a sum the builder\'s statement writes is known: one left unmasked in a page is counted, in clear and as a leak of the INKWELL class where it was masked on another page', () => {
    const doc = builderDocument('statement', 30);
    const on = (surface: string) => doc.pages.flatMap((p, i) => (p.includes(surface) ? [i] : []));
    const sum = doc.known.find((k) => k.type === 'AMOUNT' && on(k.surface).length > 1);
    assert.ok(sum !== undefined, 'a sum written on two pages');
    const [a, b] = on(sum.surface) as [number, number];
    const tagged = (text: string, masked: boolean) => {
        const at = text.indexOf(sum.surface);
        return page(text, masked ? [[at, at + sum.surface.length, '[AMOUNT_0123456789abcdef_1]', '[AMOUNT_fedcba9876543210_1]']] : []);
    };
    const reading = readDocument({ ...doc, pages: [doc.pages[a]!, doc.pages[b]!] }, [tagged(doc.pages[a]!, true), tagged(doc.pages[b]!, false)]);
    const known = reading.known.find((k) => k.surface === sum.surface)!;
    assert.equal(known.clear, 1, 'in clear on the second page');
    const ink = reading.inkwell.find((s) => s.surface === sum.surface);
    assert.equal(ink?.leaking, 1, 'and a leak of the class, the sum being an entity');
});

test('a person\'s identities are names\' identities: the e-mail tag over a first name inside the person\'s own address is none', () => {
    const text = 'From: Emil Vasquez <emil.vasquez@castellani.example>';
    const doc: DocumentTruth = { name: 'mail', sourceDoc: 'pdf_0000000000000002', pages: [text], sentinel: 'x', known: [
        { surface: 'Emil Vasquez', type: 'PERSON', person: 'Emil Vasquez' }, { surface: 'Emil', type: 'PERSON', person: 'Emil Vasquez' },
        { surface: 'emil.vasquez@castellani.example', type: 'EMAIL' },
    ] };
    const name = [text.indexOf('Emil Vasquez'), text.indexOf('Emil Vasquez') + 12] as const;
    const mail = [text.indexOf('emil.'), text.length - 1] as const;
    const reading = readDocument(doc, [page(text, [[...name, PERSON('0000000000000001'), PERSON('1000000000000001')], [...mail, '[EMAIL_0000000000000002]', '[EMAIL_1000000000000002]']])]);
    assert.deepEqual(reading.persons[0]!.byIdentity.map((b) => [b.type, b.forms]), [['PERSON', ['Emil', 'Emil Vasquez']]]);
});

test('a known form under another type\'s tag is counted by the tag\'s type: "Ms. Lovelace" under an organisation\'s tag is mistyped there', () => {
    const at2 = PAGE_TWO.indexOf('Ms. Lovelace');
    const reading = readDocument(DOCUMENT, [page(PAGE_ONE, []), page(PAGE_TWO, [[at2, at2 + 12, '[ORGANIZATION_0000000000000004]', '[ORGANIZATION_1000000000000004]']])]);
    assert.deepEqual(reading.known.find((k) => k.surface === 'Ms. Lovelace')!.tagTypes, { ORGANIZATION: 1 });
    assert.deepEqual(reading.known.find((k) => k.surface === 'Wales')!.tagTypes, { none: 2 }, 'a form under no tag is under none');
});

test('the documents\' reading is a measure only when the control is found and every page is read: a page not aligned, a document not whole, a page without its round trip, exit 2', () => {
    const good = { missing: [], found: { 'contract-10': ['parties', 'wales'] }, unaligned: [], incomplete: [], withoutRoundTrip: [] };
    assert.equal(documentsExit(good), 0);
    assert.equal(documentsExit({ ...good, unaligned: ['minutes-30 p3'] }), 2, 'a page not aligned');
    assert.equal(documentsExit({ ...good, incomplete: ['contract-30'] }), 2, 'a document not whole');
    assert.equal(documentsExit({ ...good, withoutRoundTrip: ['languages-12: 1 of 12 pages'] }), 2, 'a page without its round trip');
    assert.equal(documentsExit({ ...good, missing: ['contract-10: wales'] }), 2, 'the control not found');
    assert.equal(documentsExit({ ...good, found: {} }), 2, 'no control read at all');
    assert.ok(pagesComplete([1, 2, 3], 3));
    assert.ok(!pagesComplete([1, 2, 4], 3), 'a page missing, another in its place');
    assert.ok(!pagesComplete([1, 2], 3), 'a page missing');
    assert.ok(!pagesComplete([1, 1, 2], 3), 'a page twice');
});

// @lesson -- red with a control dropped, or counting otherwise than planted (run.ts, documentControls, readStored): a page's round trip
// unread, a page without it taken as a measure, the five's counts taken on another document, or a value the route holds past its cap
// read back from the store as a border none proves.
test('@lesson the documents\' own controls count what was planted, every one: the round trip read on every page, a page without it no measure, the five\'s counts on their documents alone, a stored page whose route holds a value past its cap beside a held name read', () => {
    const controls = documentControls();
    assert.deepEqual(failedControls(controls), [], JSON.stringify(controls));
    assert.equal(controls.length, 7);
});

test('a stored document read whole: its round trip page by page, its differences in the published columns; one page without it, the document no measure', () => {
    const text = 'Signed by Ada Lovelace. Ada keeps a copy.';
    const doc: DocumentTruth = { name: 'contract-2', sourceDoc: 'pdf_0000000000000003', pages: [text, text], sentinel: 'x', known: [{ surface: 'Ada Lovelace', type: 'PERSON', person: 'Ada Lovelace' }] };
    const spans: StoredPage['spans'] = [[10, 22, 'PERSON', '[PERSON_0123456789abcdef]', 'ner'], [24, 27, 'PERSON', '[PERSON_0123456789abcdef]', 'ner']];
    const route = 'Signed by [PERSON_fedcba9876543210]. [PERSON_fedcba9876543210] keeps a copy.';
    const masked = 'Signed by [PERSON_0123456789abcdef]. [PERSON_0123456789abcdef] keeps a copy.';
    const trip = { escape: true, pieces: 1, identical: false, aligned: true, differences: [{ kind: 'first-form' as const, start: 24, end: 27, clear: 'Ada', decoded: 'Ada Lovelace', clearBytes: 3, decodedBytes: 12 }] };
    const page = (n: number, withTrip: boolean): StoredPage => ({ document: doc.name, page: n, route, masked, spans, model: [], ...(withTrip ? { routeRoundTrip: trip } : {}) });
    const whole = readStored([doc], [page(2, true), page(1, true)], false);
    assert.deepEqual(whole.withoutRoundTrip, []);
    const read = whole.readings[doc.name] as { routeRoundTrip: { pages: number; byKind: Record<string, number>; byFirstForm: Record<string, number>; defects: number; byDesign: number } };
    assert.deepEqual([read.routeRoundTrip.pages, read.routeRoundTrip.byKind, read.routeRoundTrip.byFirstForm, read.routeRoundTrip.defects, read.routeRoundTrip.byDesign],
        [2, { 'first-form': 2 }, { 'partial-name': 2 }, 2, 0]);
    const one = readStored([doc], [page(1, true), page(2, false)], false);
    assert.deepEqual(one.withoutRoundTrip, ['contract-2: 1 of 2 pages']);
    assert.equal(documentsExit({ ...one, found: { 'contract-2': ['parties', 'wales'] } }), 2, 'the reading is no measure');
});

test('a person\'s name and a city written together, the route\'s border after the first ideograph, is not aligned and none of it is read; the route\'s own values prove the border', () => {
    const person = String.fromCodePoint(0x5f20, 0x4f1f);
    const city = String.fromCodePoint(0x5317, 0x4eac);
    const text = person + city;
    const own = plantedMasking(text, [[0, 2, '[PERSON_0000000000000001]'], [2, 4, '[LOCATION_0000000000000002]']]);
    const route = plantedMasking(text, [[0, 1, '[PERSON_0000000000000001]'], [1, 4, '[LOCATION_0000000000000002]']]);
    const doc: DocumentTruth = { name: 'adjacent-boundaries', sourceDoc: 'pdf_0000000000000001', pages: [text], sentinel: 'x', known: [{ surface: person, type: 'PERSON', person }, { surface: city, type: 'LOCATION' }] };
    assert.equal(structureOf(own.masked), structureOf(route.masked), 'the structure alone cannot tell them apart');
    const reading = readDocument(doc, [{ text, route: route.masked, masked: own.masked, spans: own.spans, model: [] }]);
    assert.deepEqual(reading.unaligned, [1]);
    assert.equal(reading.known.find((k) => k.surface === person)!.occurrences, 0, 'none of its occurrences read');
    const proven = readDocument(doc, [{ text, route: plantedMasking(text, [[0, 2, '[PERSON_1000000000000001]'], [2, 4, '[LOCATION_1000000000000002]']]).masked, masked: own.masked, spans: own.spans, model: [], routeValues: [person, city] }]);
    assert.deepEqual(proven.unaligned, [], 'the route\'s own values prove the border');
});

/** A page as documents.real.ts stores it, from a page's two maskings: aligned, its round trip identical. */
const storedOf = (document: string, n: number, m: PageMasking): StoredPage => ({
    document, page: n, route: m.route, masked: m.masked, spans: m.spans.map((s) => [s.start, s.end, s.type, s.tag, s.source] as const), model: [],
    routeRoundTrip: { escape: true, pieces: 1, identical: true, aligned: true, differences: [] },
});

// @lesson -- red with a control a defect of the masker's holds, which a fix of the masker takes away so that the reading says "not
// found" whatever the masker does, or with a reading blind to the class taken as a measure (documents.ts, plantedDocument; run.ts).
test('@lesson the documents\' reading finds its control in a document it plants, in no defect of the masker\'s: "apple" and "reading" masked on the first page and left on the second', () => {
    const doc = plantedDocument();
    const [one, two] = doc.pages as [string, string];
    const where = (text: string, surface: string, from = 0) => [text.indexOf(surface, from), text.indexOf(surface, from) + surface.length] as const;
    const apples = [where(one, 'Apple Inc.'), where(one, 'Apple', where(one, 'Apple Inc.')[1])];
    const towns = [where(one, 'Reading'), where(one, 'Reading', where(one, 'Reading')[1])];
    const masked = page(one, [
        [...apples[0]!, '[ORGANIZATION_0000000000000001]', '[ORGANIZATION_1000000000000001]'], [...apples[1]!, '[ORGANIZATION_0000000000000002]', '[ORGANIZATION_1000000000000002]'],
        [...towns[0]!, LOCATION('0000000000000003'), LOCATION('1000000000000003')], [...towns[1]!, LOCATION('0000000000000003'), LOCATION('1000000000000003')],
    ]);
    const read = readStored([doc], [storedOf(doc.name, 1, masked), storedOf(doc.name, 2, page(two, []))], false);
    assert.deepEqual(read.found, { 'planted-case': ['apple', 'reading'] });
    // Its class rows are homonyms, no entity's: no known surface counted, no leak (a known "Apple" would count the fruit as the company in
    // clear, two leaks of no entity in every reading).
    const planted = (read.readings as Record<string, { known: readonly unknown[]; inkwell: ReadonlyArray<{ overEntities: number; leaking: number }> }>)['planted-case']!;
    assert.deepEqual([planted.known.length, planted.inkwell.map((s) => [s.overEntities, s.leaking])], [0, [[0, 0], [0, 0]]]);
    assert.deepEqual([read.missing, documentsExit(read)], [[], 0], 'the control found: the reading is a measure');
    // A reading that cannot see the class -- the same document where the masker left nothing of it -- is no measure.
    const blind = readStored([doc], [storedOf(doc.name, 1, page(one, [])), storedOf(doc.name, 2, page(two, []))], false);
    assert.deepEqual([blind.missing, documentsExit(blind)], [['planted-case: apple', 'planted-case: reading'], 2]);
});

// @lesson -- red with the benchmark's own masking of a page made alone, knowing nothing the route knew (measure.ts, knownTypes): a payee
// the model reads an organization where the route, knowing the person from the pages before, types a person, so that the two maskings
// differ in their tags' types alone and the page does not align.
test('@lesson the benchmark\'s own masking of a page knows the identities the route knew: a name the registry typed a person is a person there too, as on the route', async () => {
    const keys = deriveTagKeys(new Uint8Array(32).fill(43));
    const text = 'Paid to Imogen Hartley on 3 May.';
    const ner = nerDouble({ names: [{ surface: 'Imogen Hartley', category: 'organization', score: 0.9 }] });
    const alone = await measure(text, ner, { id: 'page/alone', keys });
    const known = new Map([[identify(keys, 'PERSON', canonicalName('Imogen Hartley', 'PERSON')).id, 'PERSON' as const]]);
    const knowing = await measure(text, ner, { id: 'page/knowing', keys, knownTypes: known });
    assert.match(alone.result!.masked, /\[ORGANIZATION_[0-9a-f]{16}\]/u, 'the page alone: the model\'s reading');
    assert.match(knowing.result!.masked, /\[PERSON_[0-9a-f]{16}\]/u, 'knowing the route\'s identity: the route\'s type');
});
