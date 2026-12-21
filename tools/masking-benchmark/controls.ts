// The instrument's own controls, run in every run of the benchmark beside the measures and held by its suite: each a planted input
// whose count is known, read by the same functions the measures read, so that every zero the benchmark reports stands beside a count
// its instrument was able to make in that run. A run whose controls are not all as planted writes no result: its instrument is broken,
// and its numbers are not measures.
//
// THE PLANTED INPUTS, in the order they run (the suite holds their number): the scorers; the round trip's comparison; the search's
// occurrences; the INKWELL class, its surfaces, stretches and parts; the round trip's kinds; the documents' alignment; the class cases'
// groups, each count its own, so that no two readings can trade places unseen; the bounds the sets never reach; the excesses, the
// published columns, a first form's kind, the class's causes; the false positives by surface; the corpus's scorer; the documents'
// readings; a class by its parts and the row's values; a name's tag type and the dates; the route's refusals; the held-out part.

import type { CasePage, ClassCase } from './cases.ts';
import { alignmentOf, readDocument, routePageOf, structureOf, type DocumentTruth, type PageMasking } from './documents.ts';
import { beyondOf, groupsOf, spansOverEntities, writtenAgain, type MaskingOf } from './groups.ts';
import { addInkwell, causeOf, emptyInkwell, inkwellOf, partsLeftOf, stretchesOf, surfacesOf, type Cause, type Stages } from './inkwell.ts';
import { occurrencesOf } from './occurrences.ts';
import { calendarFormOf, cyclePartLeft, headerSumOf, overTwoRowsOf, partsOf, rowValuesOf } from './parts.ts';
import { addDates, addTypes, datesOf, emptyDates, emptyTypes, typeRowsOf, type TruthSpan, type Typed } from './types.ts';
import { measure } from './measure.ts';
import { compared, emptyTally, roundTrip, sameBytes, tallyDifferences, type Difference, type DifferenceKind, type FirstFormKind, type RoundTrip } from './roundTrip.ts';
import { MAX_ENTITY_ANCHORS } from '../../packages/masker-wire/src/index.ts';
import { SLOT_MARK_BYTES, capOf } from '../../services/masker/src/codec/content.ts';
import { DEFAULT_CAP_BYTES, FIXED_BYTES, MAX_PIECES } from '../../services/masker/src/codec/gbc1.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import type { NerSpan } from '../../services/masker/src/ner/port.ts';
import type { Candidate } from '../../services/masker/src/pipeline/candidate.ts';
import type { MaskResult } from '../../services/masker/src/pipeline/mask.ts';
import { corpusPredictions, scoreSet } from './score.ts';
import type { CorpusDocument } from '../../services/masker/src/testing/corpus/corpus.ts';
import { score as scoreCorpus } from '../../services/masker/src/testing/corpus/score.ts';
import type { GoldCase } from '../../services/masker/src/testing/gold/gold.ts';
import type { MaskedSpan } from '../../services/masker/src/pipeline/mask.ts';
import { escapeLiterals, type ParsedTag } from '../../packages/gbtag/src/index.ts';

export type Control = { readonly name: string; readonly expected: number; readonly got: number };


const PERSON_TAG = '[PERSON_0123456789abcdef]';
const ORGANIZATION_TAG = '[ORGANIZATION_0123456789abcdef]';

/** A masking of `text` with spans over the stretches given, each with its tag, as maskDetailed gives one. */
export function plantedMasking(text: string, spans: ReadonlyArray<readonly [start: number, end: number, tag: string]>): { readonly masked: string; readonly spans: MaskedSpan[] } {
    const out: MaskedSpan[] = spans.map(([start, end, tag]) => ({ start, end, tag, type: tag === ORGANIZATION_TAG ? 'ORGANIZATION' : 'PERSON', source: 'ner' }));
    let masked = '';
    let at = 0;
    for (const s of out) {
        masked += text.slice(at, s.start) + s.tag;
        at = s.end;
    }
    return { masked: masked + text.slice(at), spans: out };
}

const goldCase = (id: string, text: string, entities: ReadonlyArray<readonly [string, 'PERSON' | 'ORGANIZATION']>, controls: readonly string[] = []): GoldCase => ({
    id, form: '', text, shapes: [],
    entities: entities.map(([surface, type]) => ({ start: text.indexOf(surface), end: text.indexOf(surface) + surface.length, type, surface })),
    controls: controls.map((surface) => ({ start: text.indexOf(surface), end: text.indexOf(surface) + surface.length, surface })),
});

/**
 * A dictionary past the most pieces however its counters are held, planted: dense, a value at every ADDRESS counter of its run, and sparse,
 * its first and last counters alone with one value, the run as long as MAX_PIECES pieces hold slots, so that its values alone pass them.
 * Results whose masked text, namespace and dictionary alone sealDictionary reads.
 */
export function overflowPlants(): { readonly dense: MaskResult; readonly sparse: MaskResult } {
    const counters = Math.ceil((MAX_PIECES * (DEFAULT_CAP_BYTES - FIXED_BYTES)) / (SLOT_MARK_BYTES + capOf('ADDRESS')));
    const plant = (shown: readonly number[], held: readonly number[]) => ({
        masked: shown.map((k) => `[ADDRESS_0123456789abcdef_${k}]`).join(' '), namespace: '0123456789abcdef',
        dictionary: { tier3: held.map((k) => ({ type: 'ADDRESS', counter: k, value: `${k} Main St` })), forms: [] },
    }) as unknown as MaskResult;
    const every = Array.from({ length: counters }, (_, k) => k + 1);
    return { dense: plant(every, every), sparse: plant([1, counters], [1]) };
}

/** An organisation whose first form is past its family's cap, "Northgate" and letters, written again as "Northgate": its round trip. */
export function pastCapFirstForm(): { readonly long: string; readonly trip: RoundTrip } {
    const id = '0123456789abcdef';
    const long = `Northgate ${'H'.repeat(capOf('ORGANIZATION'))}`;
    const text = `${long} signed. Northgate paid.`;
    const at = text.lastIndexOf('Northgate');
    const result = { masked: `${ORGANIZATION_TAG} signed. ${ORGANIZATION_TAG} paid.`, namespace: id, dictionary: { tier3: [], forms: [{ id, form: long }, { id, form: 'Northgate' }],
        occurrences: [{ id, place: 0, linked: false, detected: 'ORGANIZATION' }, { id, place: 1, linked: true, detected: 'ORGANIZATION' }] } } as unknown as MaskResult;
    return { long, trip: roundTrip(text, result, [{ start: 0, end: long.length, type: 'ORGANIZATION', tag: ORGANIZATION_TAG, source: 'ner' },
        { start: at, end: at + 'Northgate'.length, type: 'ORGANIZATION', tag: ORGANIZATION_TAG, source: 'ner' }]) };
}

/** Every control, with what it counted; the held-out part's own where its ids are given, a run that scores that part (run.ts, heldOutPart). */
export async function instrumentControls(heldOut: { readonly dev: readonly string[]; readonly heldOut: readonly string[] } | null): Promise<Control[]> {
    const out: Control[] = [];
    // Leaks: "Ada Lovelace" with its last letter in clear, "Grace Hopper" whole under a span.
    const leakText = 'Ada Lovelace met Grace Hopper.';
    const leak = scoreSet([goldCase('leak', leakText, [['Ada Lovelace', 'PERSON'], ['Grace Hopper', 'PERSON']])],
        new Map([['leak', plantedMasking(leakText, [[0, 11, PERSON_TAG], [17, 29, PERSON_TAG]])]]));
    out.push({ name: 'a leak planted in a prediction is counted, a masked entity is not', expected: 1, got: leak.total.leaked });
    // False positives: the control "May" under a span, a span over "met" which is no entity; a clean case beside them.
    const fpText = 'Ada Lovelace met him in May.';
    const clean = 'Grace Hopper wrote in June.';
    const fp = scoreSet([goldCase('fp', fpText, [['Ada Lovelace', 'PERSON']], ['May']), goldCase('clean', clean, [['Grace Hopper', 'PERSON']], ['June'])],
        new Map([['fp', plantedMasking(fpText, [[0, 12, PERSON_TAG], [13, 16, PERSON_TAG], [24, 27, PERSON_TAG]])], ['clean', plantedMasking(clean, [[0, 12, PERSON_TAG]])]]));
    out.push({ name: 'a false positive planted is counted: a control masked and a span over no entity', expected: 2, got: fp.falsePositives.total });
    const runOn = 'Ada Lovelace May wrote.';
    out.push({ name: 'a control under a span that runs on from an entity is a false positive of its own', expected: 1, got: scoreSet([goldCase('run-on', runOn, [['Ada Lovelace', 'PERSON']], ['May'])],
        new Map([['run-on', plantedMasking(runOn, [[0, 16, PERSON_TAG]])]])).falsePositives.total });
    out.push({ name: 'a person under an organisation\'s tag is mistyped', expected: 1, got: scoreSet([goldCase('typed', leakText, [['Ada Lovelace', 'PERSON']])],
        new Map([['typed', plantedMasking(leakText, [[0, 12, ORGANIZATION_TAG]])]])).total.mistyped });
    // The round trip's comparison: NFD against NFC is a difference of bytes; a text against itself is none.
    const nfd = 'Cafe\u0301 Lumiere';
    out.push({ name: 'a round trip that differs by NFC against NFD is counted', expected: 1, got: [sameBytes(nfd, nfd.normalize('NFC')), sameBytes(nfd, nfd)].filter((same) => !same).length });
    // The same through the round trip's own comparison: a text in NFD decoded as its NFC writing is not given back.
    const trip = compared(nfd, nfd.normalize('NFC'), () => undefined, []);
    out.push({ name: 'a decoding in NFC of a text in NFD is no round trip', expected: 1, got: Number(!trip.identical && trip.differences.length > 0) });
    // Occurrences: not inside a longer word; after punctuation and between brackets, yes.
    out.push({ name: 'an occurrence inside a longer word is none', expected: 0, got: occurrencesOf('Two IBANs, one XIBAN.', 'IBAN').length });
    out.push({ name: 'an occurrence after punctuation and between brackets is one each', expected: 2, got: occurrencesOf('Pay to:IBAN (IBAN)', 'IBAN').length });
    // The INKWELL class: a merchant masked on its first line and in clear on its last; and the same text with both masked.
    const inkText = 'Card payment INKWELL STATIONERS. Later INKWELL STATIONERS sent the bill.';
    const leftOnce = inkwellOf(surfacesOf({ text: inkText, ...plantedMasking(inkText, [[13, 31, ORGANIZATION_TAG]]), model: [] }));
    const maskedTwice = inkwellOf(surfacesOf({ text: inkText, ...plantedMasking(inkText, [[13, 31, ORGANIZATION_TAG], [39, 57, ORGANIZATION_TAG]]), model: [] }));
    out.push({ name: 'a surface masked at one occurrence and in clear at another is the class', expected: 1, got: leftOnce.reduce((n, s) => n + s.left.length, 0) });
    out.push({ name: 'a surface masked at every occurrence is not the class', expected: 0, got: maskedTwice.length });
    // A surface masked with a space and written again with a no-break space is one surface, its second occurrence left.
    const nbspText = `Card payment INKWELL STATIONERS. Later INKWELL${String.fromCharCode(0xa0)}STATIONERS sent the bill.`;
    out.push({ name: 'a surface written again with a no-break space is one surface of the class', expected: 1, got: inkwellOf(surfacesOf({ text: nbspText, ...plantedMasking(nbspText, [[13, 31, ORGANIZATION_TAG]]), model: [] })).reduce((n, s) => n + s.left.length, 0) });
    // Masked once with a space and once with a no-break space, left at a third place: its spans are one surface by their words (keyOf), not
    // two surfaces each leaving the same place.
    const twoGaps = `Card payment INKWELL STATIONERS. Then INKWELL${String.fromCharCode(0xa0)}STATIONERS paid. Later INKWELL STATIONERS sent the bill.`;
    const gapAt = [twoGaps.indexOf('INKWELL'), twoGaps.indexOf('INKWELL', twoGaps.indexOf('INKWELL') + 1)] as const;
    out.push({ name: 'a surface masked with a space and with a no-break space is one surface, its third occurrence left once', expected: 1,
        got: inkwellOf(surfacesOf({ text: twoGaps, ...plantedMasking(twoGaps, gapAt.map((at) => [at, at + 18, ORGANIZATION_TAG] as const)), model: [] })).reduce((n, s) => n + s.left.length, 0) });
    // Two surfaces, one inside the other, each masked somewhere and both left at one place: two occurrences left, one stretch.
    const nested = 'INKWELL paid. INKWELL STATIONERS paid. Later INKWELL STATIONERS sent the bill.';
    const nestedAt = nested.indexOf('INKWELL STATIONERS');
    const nestedLeft = inkwellOf(surfacesOf({ text: nested, ...plantedMasking(nested, [[0, 7, ORGANIZATION_TAG], [nestedAt, nestedAt + 18, ORGANIZATION_TAG]]), model: [] })).flatMap((s) => s.left);
    out.push({ name: 'two surfaces left at one place, one inside the other, are one stretch', expected: 1, got: nestedLeft.length === 2 ? stretchesOf(nestedLeft).length : -1 });
    // A leak of the class typed by the ground truth: "Brightwater" masked under a person's tag and left again, an organisation in the truth.
    const typedText = 'Brightwater wrote. Later Brightwater paid.';
    const typedAt = typedText.lastIndexOf('Brightwater');
    const typed = emptyInkwell();
    addInkwell(typed, surfacesOf({ text: typedText, ...plantedMasking(typedText, [[0, 11, PERSON_TAG]]), model: [] }, [{ start: 0, end: 11, type: 'ORGANIZATION' as const }, { start: typedAt, end: typedAt + 11, type: 'ORGANIZATION' as const }]));
    out.push({ name: 'a leak of the class is typed by the ground truth, not by the masker\'s tag', expected: 1, got: typed.leakingByGoldType.ORGANIZATION ?? 0 });
    // Beside the class: a word of a masked name standing alone is a part; the same word inside the name's own occurrence, left, is the class's.
    const partsText = 'Meridian Security wrote. Re: Meridian Security renewal. Security called.';
    const partsMasking = { text: partsText, ...plantedMasking(partsText, [[0, 17, ORGANIZATION_TAG]]), model: [] };
    out.push({ name: 'a word of a masked name is a part where it stands alone, and none inside the name\'s own occurrence', expected: 1,
        got: partsLeftOf(partsMasking, [], inkwellOf(surfacesOf(partsMasking)).flatMap((s) => s.left)).length });
    // The round trip's kinds, on a planted decoding: "Pay Ada 12.00 to Ada." masked as two tags of Ada and one of the sum.
    const tripText = 'Pay Ada 12.00 to Ada, card 4111 1111 1111 1111.';
    const ada = '[PERSON_0123456789abcdef]';
    const sum = '[AMOUNT_0123456789abcdef_1]';
    const card = '[CARD_*1111]';
    const tripSpans = plantedMasking(tripText, [[4, 7, ada], [8, 13, sum], [17, 20, ada], [27, 46, card]]).spans;
    const resolve = (given: string) => (tag: { readonly kind: string }) => (tag.kind === 'tier12' ? 'Ada' : tag.kind === 'tier3' ? given : undefined);
    const kinds = (masked: string, value: string) => compared(tripText, masked, resolve(value), tripSpans).differences.map((d) => d.kind);
    const masked = plantedMasking(tripText, [[4, 7, ada], [8, 13, sum], [17, 20, ada], [27, 46, card]]).masked;
    out.push({ name: 'a Tier 3 value given back as another is a difference of its kind', expected: 1, got: kinds(masked, '12.50').filter((k) => k === 'tier3-value').length });
    out.push({ name: 'a literal given back otherwise is a difference of its kind', expected: 1, got: kinds(masked.replace('Pay', 'Paid'), '12.00').filter((k) => k === 'literal').length });
    out.push({ name: 'a card is a difference by design, and nothing else differs', expected: 1, got: kinds(masked, '12.00').length });
    const other = compared('Pay Ada Lovelace now.', plantedMasking('Pay Ada Lovelace now.', [[4, 16, ada]]).masked, () => 'Ada', plantedMasking('Pay Ada Lovelace now.', [[4, 16, ada]]).spans);
    out.push({ name: 'a first form given back for another writing is a difference of its kind', expected: 1, got: other.differences.filter((d) => d.kind === 'first-form').length });
    // A span given back in another normalisation form of its own letters: a first form at its span, read byte for byte, not a literal.
    const nfdText = 'Pay Jose\u0301 Lumiere now.';
    const nfdMasking = plantedMasking(nfdText, [[4, 17, ada]]);
    const nfcGiven = compared(nfdText, nfdMasking.masked, () => nfdText.slice(4, 17).normalize('NFC'), nfdMasking.spans);
    out.push({ name: 'a span given back in NFC for its NFD writing is a first form at its span', expected: 1, got: nfcGiven.differences.filter((d) => d.kind === 'first-form' && d.start === 4).length });
    // The escape's difference, on a pair whose inverse does not give the text back: the product's own escape never differs (the literals set).
    const literal = `Note ${PERSON_TAG} stays.`;
    const broken = compared(literal, escapeLiterals(literal), () => undefined, [], [], { escape: escapeLiterals, unescape: (t) => t });
    out.push({ name: 'an escape not given back is a difference of its kind', expected: 1, got: Number(escapeLiterals(literal) !== literal) * broken.differences.filter((d) => d.kind === 'escape').length });
    // The documents' alignment.
    out.push({ name: 'two maskings that differ do not align', expected: 1, got: Number(structureOf('Pay [AMOUNT_0123456789abcdef_1] now.') !== structureOf('Pay [AMOUNT_0123456789abcdef_2] now.')) });
    out.push({ name: 'one masking under two roots aligns', expected: 0, got: Number(structureOf('[PERSON_0123456789abcdef] paid.') !== structureOf('[PERSON_fedcba9876543210] paid.')) });
    // Where two spans touch, no text between them, the structure cannot see their border move: a person's name of two ideographs
    // written against a city of two. The route's own value of each tag proves the border, or the page does not align.
    const person = String.fromCodePoint(0x5f20, 0x4f1f);
    const city = String.fromCodePoint(0x5317, 0x4eac);
    const touching = person + city;
    const touchingPage = (route: ReadonlyArray<readonly [number, number, string]>, routeValues?: ReadonlyArray<string | null>, routePastCap?: readonly number[]): PageMasking => {
        const mine = plantedMasking(touching, [[0, 2, '[PERSON_0000000000000001]'], [2, 4, '[LOCATION_0000000000000002]']]);
        return { text: touching, route: plantedMasking(touching, route).masked, masked: mine.masked, spans: mine.spans, model: [], ...(routeValues === undefined ? {} : { routeValues }),
            ...(routePastCap === undefined ? {} : { routePastCap }) };
    };
    const movedBorder = [[0, 1, '[PERSON_1000000000000001]'], [1, 4, '[LOCATION_1000000000000002]']] as const;
    const sameBorder = [[0, 2, '[PERSON_1000000000000001]'], [2, 4, '[LOCATION_1000000000000002]']] as const;
    const aligned = (m: PageMasking) => Number(alignmentOf(m) === 'aligned');
    out.push({ name: 'two spans that touch do not align on their structure alone, the route\'s values unread', expected: 0, got: aligned(touchingPage(movedBorder)) });
    out.push({ name: 'two spans that touch, the route\'s border moved, do not align: its values are not the text under each span', expected: 0,
        got: aligned(touchingPage(movedBorder, [person.slice(0, 1), person.slice(1) + city])) });
    out.push({ name: 'two spans that touch align where the route\'s own values are the text under each span', expected: 1, got: aligned(touchingPage(sameBorder, [person, city])) });
    out.push({ name: 'two spans that touch, the first one\'s value its text and the second\'s not, do not align', expected: 0, got: aligned(touchingPage(sameBorder, [person, city.slice(0, 1)])) });
    // A value the route holds past its family's cap proves no border: the other side's own value proves it alone, and where neither side
    // holds one the page is read nowhere, counted apart.
    out.push({ name: 'two spans that touch, one held past its family\'s cap, align on the other\'s value', expected: 1, got: aligned(touchingPage(sameBorder, [null, city], [0])) });
    out.push({ name: 'two spans that touch, one held past its family\'s cap, the route\'s border moved, do not align', expected: 0,
        got: aligned(touchingPage(movedBorder, [null, person.slice(1) + city], [0])) });
    const capped = readDocument({ name: 'control-past-cap', sourceDoc: 'pdf_0000000000000002', pages: [touching], known: [], sentinel: 'x' }, [touchingPage(sameBorder, [null, null], [0, 1])]);
    out.push({ name: 'a page of two spans that touch, both held past their family\'s cap, is read nowhere and counted apart', expected: 1,
        got: capped.unaligned.length === 1 ? capped.pastCap.length : -1 });
    // The route's own round trip of a page read back (routePageOf), each span planted as [start, end, the benchmark's tag, the route's]: a
    // value the route holds too_long, null from its resolver, read against the benchmark's own, which holds every value whole.
    const routeTrip = (text: string, spans: ReadonlyArray<readonly [number, number, string, string]>, routeValue: (tag: ParsedTag) => string | null | undefined, dictionary: object) => {
        const own = plantedMasking(text, spans.map(([start, end, tag]) => [start, end, tag] as const));
        const route = plantedMasking(text, spans.map(([start, end, , tag]) => [start, end, tag] as const)).masked;
        const { trip } = routePageOf(text, route, routeValue, { result: { masked: own.masked, namespace: '0123456789abcdef', dictionary } as unknown as MaskResult, spans: own.spans, model: [] });
        const tally = emptyTally();
        tallyDifferences(tally, trip.differences);
        return { aligned: trip.aligned, tally };
    };
    const routeSum = '[AMOUNT_fedcba9876543210_1]';
    const routeName = '[PERSON_fedcba9876543210]';
    const { long: northgate } = pastCapFirstForm();
    const northgateText = `${northgate} signed. Northgate paid.`;
    const firstFormTrip = routeTrip(northgateText, [[0, northgate.length, ORGANIZATION_TAG, '[ORGANIZATION_fedcba9876543210]'], [northgate.length + 9, northgate.length + 18, ORGANIZATION_TAG, '[ORGANIZATION_fedcba9876543210]']],
        () => null, { tier3: [], forms: [{ id: '0123456789abcdef', form: northgate }, { id: '0123456789abcdef', form: 'Northgate' }] });
    out.push({ name: 'the route\'s round trip of a first form it holds past its family\'s cap: that writing apart, a shorter writing the defect the whole form makes', expected: 1,
        got: firstFormTrip.aligned && firstFormTrip.tally.pastCap === 1 && firstFormTrip.tally.byFirstForm['partial-name'] === 1 ? firstFormTrip.tally.defects : -1 });
    const nines = '9'.repeat(capOf('AMOUNT') + 1);
    const besideName = routeTrip(`Paid ${nines}Dana now.`, [[5, 5 + nines.length, sum, routeSum], [5 + nines.length, 9 + nines.length, PERSON_TAG, routeName]],
        (tag) => (tag.kind === 'tier12' ? 'Dana' : tag.kind === 'tier3' ? null : undefined), { tier3: [{ type: 'AMOUNT', counter: 1, value: nines }], forms: [{ id: '0123456789abcdef', form: 'Dana' }] });
    out.push({ name: 'a page whose route holds a value past its family\'s cap touching a held name aligns on the name, its round trip counting the value apart', expected: 1,
        got: besideName.aligned && besideName.tally.defects === 0 ? besideName.tally.pastCap : -1 });
    const longName = `Dana ${'Q'.repeat(capOf('PERSON'))}`;
    const bothPast = routeTrip(`Paid ${nines}${longName} now.`, [[5, 5 + nines.length, sum, routeSum], [5 + nines.length, 5 + nines.length + longName.length, PERSON_TAG, routeName]],
        () => null, { tier3: [{ type: 'AMOUNT', counter: 1, value: nines }], forms: [{ id: '0123456789abcdef', form: longName }] });
    out.push({ name: 'a page whose route holds two touching values past their family\'s cap is unaligned, its round trip counting both apart, no defect', expected: 2,
        got: !bothPast.aligned && bothPast.tally.defects === 0 ? bothPast.tally.pastCap : -1 });
    const apart = 'Ada met Bo.';
    const apartMine = plantedMasking(apart, [[0, 3, PERSON_TAG], [8, 10, PERSON_TAG]]);
    out.push({ name: 'spans with text between them align on their structure alone', expected: 1,
        got: aligned({ text: apart, route: plantedMasking(apart, [[0, 3, '[PERSON_fedcba9876543210]'], [8, 10, '[PERSON_fedcba9876543210]']]).masked, masked: apartMine.masked, spans: apartMine.spans, model: [] }) });
    // The class cases' groups: one case, eight keys -- "v" twice under one tag; "w" twice under two names' tags; "x" twice, one writing under
    // none; "t" twice, one writing masked in part; "u" and "s" each twice under two Tier 3 counters; "y" and "z", two values under one tag.
    const groupsText = 'Ada met Ada; Bo met Bo; Cy met Cy; Di and Ed; 12.00 and 12.00; 9.50 and 9.50; Fay Lee and Fay Lee.';
    const at = (surface: string, from = 0) => groupsText.indexOf(surface, from);
    const again1 = (surface: string) => at(surface) + 1;
    const entity = (surface: string, from: number, same: string) => ({ start: at(surface, from), end: at(surface, from) + surface.length, type: 'PERSON' as const, surface, same });
    const groupsCase: ClassCase = { id: 'groups', class: 'inkwell', layout: 'plain', pages: [{ text: groupsText, controls: [], entities: [
        entity('Ada', 0, 'v'), entity('Ada', again1('Ada'), 'v'), entity('Bo', 0, 'w'), entity('Bo', again1('Bo'), 'w'), entity('Cy', 0, 'x'), entity('Cy', again1('Cy'), 'x'),
        entity('Di', 0, 'y'), entity('Ed', 0, 'z'), entity('12.00', 0, 'u'), entity('12.00', again1('12.00'), 'u'), entity('9.50', 0, 's'), entity('9.50', again1('9.50'), 's'),
        entity('Fay Lee', 0, 't'), entity('Fay Lee', again1('Fay Lee'), 't'),
    ] }] };
    const spanAt = (surface: string, from: number, tag: string, length = surface.length) => [at(surface, from), at(surface, from) + length, tag] as const;
    const groupSpans = plantedMasking(groupsText, [spanAt('Ada', 0, ada), spanAt('Ada', again1('Ada'), ada), spanAt('Bo', 0, '[PERSON_1111111111111111]'), spanAt('Bo', again1('Bo'), '[PERSON_2222222222222222]'),
        spanAt('Cy', 0, '[PERSON_3333333333333333]'), spanAt('Di', 0, '[PERSON_4444444444444444]'), spanAt('Ed', 0, '[PERSON_4444444444444444]'),
        spanAt('12.00', 0, '[AMOUNT_0123456789abcdef_1]'), spanAt('12.00', again1('12.00'), '[AMOUNT_0123456789abcdef_2]'),
        spanAt('9.50', 0, '[AMOUNT_0123456789abcdef_3]'), spanAt('9.50', again1('9.50'), '[AMOUNT_0123456789abcdef_4]'),
        spanAt('Fay Lee', 0, '[PERSON_5555555555555555]'), spanAt('Fay Lee', again1('Fay Lee'), '[PERSON_5555555555555555]', 3)]).spans;
    const read = groupsOf([groupsCase], () => ({ spans: groupSpans, differences: [] }));
    const again = writtenAgain(read.groups);
    out.push({ name: 'a value written again under one tag is one tag', expected: 1, got: again.oneTag });
    out.push({ name: 'a value written again under two names\' tags is name tags', expected: 1, got: again.nameTags });
    out.push({ name: 'values written again under two Tier 3 counters are counters', expected: 2, got: again.counters });
    out.push({ name: 'a value with a writing under no tag or masked in part is not masked whole', expected: 2, got: again.notAllMasked });
    out.push({ name: 'two values under one tag are a join', expected: 1, got: read.joins.length });
    // What the sets hold none of. A text past the content's bound: refused at the admission, the model never asked (the double would
    // answer, and records each call).
    const ner = nerDouble({ names: [] });
    const refused = await measure('x '.repeat(10_001), ner, { id: 'bound' });
    out.push({ name: 'a text past the content\'s bound is refused before the model', expected: 1, got: Number(refused.refused === 'content_too_long' && ner.calls.length === 0) });
    const large = compared('Note: LONG', '[REDACTED]', () => undefined, [{ start: 0, end: 10, type: 'ADDRESS', tag: '[REDACTED]', source: 'detector' }]);
    out.push({ name: 'a value past 1,024 bytes is a difference by design', expected: 1, got: large.differences.filter((d) => d.kind === 'large-value').length });
    // A dictionary past the most pieces, refused by design however its counters are held (overflowPlants): dense and sparse.
    const plants = overflowPlants();
    const tooMany = (planted: MaskResult) => roundTrip('', planted, []).differences.filter((d) => d.kind === 'too-many-pieces').length;
    out.push({ name: 'a dictionary past the most pieces, a value at every counter of its run, is refused by design', expected: 1, got: tooMany(plants.dense) });
    out.push({ name: 'a dictionary past the most pieces, its first and last counters alone and one value, is refused by design', expected: 1, got: tooMany(plants.sparse) });
    // A value past its family's cap, sealed and read back: given back as its tag, too_long, a difference neither column takes in.
    const long = '9'.repeat(capOf('AMOUNT') + 1);
    const pastCap = emptyTally();
    tallyDifferences(pastCap, roundTrip(`Paid ${long}.`, { masked: `Paid ${sum}.`, namespace: '0123456789abcdef', dictionary: { tier3: [{ type: 'AMOUNT', counter: 1, value: long }], forms: [] } } as unknown as MaskResult,
        [{ start: 5, end: 5 + long.length, type: 'AMOUNT', tag: sum, source: 'detector' }]).differences);
    out.push({ name: 'a value past its family\'s cap, sealed and read back, is a difference apart, neither by design nor a defect', expected: 1, got: pastCap.byDesign + pastCap.defects === 0 ? pastCap.pastCap : -1 });
    // A name whose first form is past its cap, written again shorter (pastCapFirstForm): that writing the first form's defect, read
    // against the whole form, its first writing apart.
    const firstForm = emptyTally();
    tallyDifferences(firstForm, pastCapFirstForm().trip.differences);
    out.push({ name: 'a first form past its family\'s cap given back for a shorter writing is a defect of its kind, read against the whole form, its own writing apart', expected: 1,
        got: firstForm.pastCap === 1 && firstForm.byFirstForm['partial-name'] === 1 && firstForm.byDesign === 0 ? firstForm.defects : -1 });
    // --- The excesses, the published columns, a first form's kind and the class's causes, each planted where its count is known. ---
    // The letters a span masks beyond the entities, and the spans over two entities or two persons: "Ada met Bo.", one span over both names.
    const adaBo = 'Ada met Bo.';
    const twoNames: CasePage['entities'] = [{ start: 0, end: 3, type: 'PERSON', surface: 'Ada' }, { start: 8, end: 10, type: 'PERSON', surface: 'Bo' }];
    const pageOf = (text: string, entities: CasePage['entities']) => [{ id: 'control/p1', page: { text, controls: [], entities } }];
    const maskingOf = (text: string, spans: ReadonlyArray<readonly [number, number, string]>): MaskingOf => () => ({ spans: plantedMasking(text, spans).spans, differences: [] });
    const across = beyondOf(pageOf(adaBo, twoNames), maskingOf(adaBo, [[0, 10, PERSON_TAG]]));
    out.push({ name: 'the letters a span masks beyond the entities are counted, span by span: "met" between two names', expected: 3,
        got: across.rows.length === 1 && across.entityUnits === 5 ? across.beyond : -1 });
    out.push({ name: 'a span over its entity alone masks nothing beyond it', expected: 0, got: beyondOf(pageOf(adaBo, twoNames), maskingOf(adaBo, [[0, 3, PERSON_TAG], [8, 10, PERSON_TAG]])).beyond });
    const overBoth = spansOverEntities(pageOf(adaBo, twoNames), maskingOf(adaBo, [[0, 10, PERSON_TAG]]));
    out.push({ name: 'a span over two persons is a span over two entities and over two persons', expected: 2, got: overBoth.overTwo + overBoth.overTwoPersons });
    const adaAcme = 'Ada met Acme.';
    const mixed = spansOverEntities(pageOf(adaAcme, [twoNames[0]!, { start: 8, end: 12, type: 'ORGANIZATION', surface: 'Acme' }]), maskingOf(adaAcme, [[0, 12, PERSON_TAG]]));
    out.push({ name: 'a span over a person and an organisation is over two entities, not over two persons', expected: 0, got: mixed.overTwo === 1 ? mixed.overTwoPersons : -1 });
    out.push({ name: 'spans over one entity each are no span over two', expected: 0, got: spansOverEntities(pageOf(adaBo, twoNames), maskingOf(adaBo, [[0, 3, PERSON_TAG], [8, 10, PERSON_TAG]])).overTwo });
    const dollar = 'Ada $12 paid.';
    out.push({ name: 'a span over an entity\'s symbol alone, none of its letters or digits, is not over that entity', expected: 0,
        got: spansOverEntities(pageOf(dollar, [twoNames[0]!, { start: 4, end: 7, type: 'AMOUNT', surface: '$12' }]), maskingOf(dollar, [[0, 5, PERSON_TAG]])).overTwo });
    // A round trip's differences in the published columns: a first form a defect, a card by design; each first form by what it changed.
    const differenceOf = (kind: DifferenceKind, clear: string, decoded: string): Difference => ({ kind, start: 0, end: clear.length, clear, decoded, clearBytes: Buffer.byteLength(clear), decodedBytes: Buffer.byteLength(decoded) });
    const columns = emptyTally();
    tallyDifferences(columns, [differenceOf('first-form', 'Ada', 'Ada Lovelace'), differenceOf('card', '4111 1111 1111 1111', '[CARD_*1111]')]);
    out.push({ name: 'a first form given back is a defect in the published columns', expected: 1, got: columns.defects });
    out.push({ name: 'a card given back as its tag is a difference by design in the published columns', expected: 1, got: columns.byDesign });
    const otherDefects = emptyTally();
    tallyDifferences(otherDefects, [differenceOf('tier3-value', '12.00', '12.50'), differenceOf('literal', 'Pay', 'Paid'), differenceOf('escape', 'x', 'y')]);
    out.push({ name: 'a Tier 3 value, a literal and an escape given back otherwise are defects in the published columns', expected: 3, got: otherDefects.byDesign === 0 ? otherDefects.defects : -1 });
    const fullwidth = (digits: string) => [...digits].map((d) => (/[0-9]/.test(d) ? String.fromCodePoint(0xff10 + Number(d)) : d)).join('');
    const firstForms: ReadonlyArray<readonly [string, string, FirstFormKind]> = [
        ['ADA LOVELACE', 'Ada Lovelace', 'case'], ['+44 20 7946 0958', '+442079460958', 'separators'], [fullwidth('020 7946'), '020 7946', 'digit-script'],
        [`${String.fromCodePoint(0xff21, 0xff44, 0xff41)} ${String.fromCodePoint(0xff2c, 0xff54, 0xff44)}`, 'Ada Ltd.', 'width'],
        ['Ada', 'Ada Lovelace', 'partial-name'], ['Lovelace', 'Ada', 'another-part-of-the-name'], ['M. Okafor', 'Mme Okafor', 'other'],
    ];
    const byFirstForm = emptyTally();
    tallyDifferences(byFirstForm, firstForms.map(([clear, decoded]) => differenceOf('first-form', clear, decoded)));
    for (const [clear, decoded, kind] of firstForms) {
        out.push({ name: `a first form written "${clear}" and given back "${decoded}" is read as ${kind}`, expected: 1, got: byFirstForm.byFirstForm[kind] ?? 0 });
    }
    // The INKWELL class's causes, each planted on stages of its own (causeOf, in the order it reads them), and one read on the product's own
    // stages: a name the model read with its capitals, written again in lower case.
    const capitals = 'Contact Ada Lovelace. ada lovelace replied.';
    const lower = capitals.indexOf('ada lovelace');
    const nerAt = (start: number, end: number, source: 'ner' | 'propagated' = 'ner'): Candidate => ({ start, end, type: 'PERSON', source, score: 0.99 });
    const surfaceSpan = (start: number, end: number, source: MaskedSpan['source'] = 'ner'): MaskedSpan => ({ start, end, type: 'PERSON', tag: PERSON_TAG, source });
    const causeAt = (text: string, surface: string, at: number, got: 'partial' | 'clear', spans: readonly MaskedSpan[], stages: Stages | null, model: readonly NerSpan[] = []) =>
        causeOf(surface, text.slice(at, at + surface.length), got, { start: at, end: at + surface.length }, { text, masked: '', spans, model }, spans, stages).cause;
    const stages = (kept: readonly Candidate[], candidates: readonly Candidate[] = kept, held = true): Stages => ({ kept: [...kept], candidates: [...candidates], held });
    const lowerTwice = 'Contact ada lovelace. Later ada lovelace replied.';
    const causes: ReadonlyArray<readonly [Cause, string]> = [
        ['escaped', causeAt(capitals, 'Ada Lovelace', lower, 'clear', [surfaceSpan(8, 20)], null)],
        ['unverified', causeAt(capitals, 'Ada Lovelace', lower, 'clear', [surfaceSpan(8, 20)], stages([], [], false))],
        ['partial', causeAt(capitals, 'Ada Lovelace', lower, 'partial', [surfaceSpan(8, 20)], stages([nerAt(8, 20)]))],
        ['gate', causeAt(capitals, 'Ada Lovelace', lower, 'clear', [surfaceSpan(8, 20)], stages([nerAt(8, 20)]), [{ start: lower, end: lower + 12, type: 'PERSON', category: 'person', score: 0.99 }])],
        ['lost-after-propagation', causeAt(capitals, 'Ada Lovelace', lower, 'clear', [surfaceSpan(8, 20)], stages([nerAt(8, 20)], [nerAt(8, 20), nerAt(lower, lower + 12, 'propagated')]))],
        ['detector-only', causeAt(capitals, 'Ada Lovelace', lower, 'clear', [surfaceSpan(8, 20, 'detector')], stages([]))],
        ['lower-case-surface', causeAt(lowerTwice, 'ada lovelace', lowerTwice.lastIndexOf('ada lovelace'), 'clear', [surfaceSpan(8, 20)], stages([nerAt(8, 20)]))],
        ['other-case', causeAt(capitals, 'Ada Lovelace', lower, 'clear', [surfaceSpan(8, 20)], stages([nerAt(8, 20)]))],
        ['not-reached', causeAt('Zorblax wrote. Later Zorblax paid.', 'Zorblax', 21, 'clear', [surfaceSpan(0, 7)], stages([]))],
    ];
    for (const [cause, got] of causes) out.push({ name: `an occurrence left is read as ${cause} where its stages say so`, expected: 1, got: Number(got === cause) });
    const onStages = inkwellOf(surfacesOf({ text: capitals, ...plantedMasking(capitals, [[8, 20, PERSON_TAG]]), model: [{ start: 8, end: 20, type: 'PERSON', category: 'person', score: 0.99 }] }));
    out.push({ name: 'a name the model read with its capitals and written again in lower case is other-case, read on the product\'s stages', expected: 1,
        got: Number(onStages.length === 1 && onStages[0]!.left.length === 1 && onStages[0]!.left[0]!.cause === 'other-case') });
    // A surface masked whole at one occurrence and in part at another is left there, in part, and leaks the entity it stands on.
    const twice = 'Ada Lovelace wrote. Later Ada Lovelace paid.';
    const second = twice.lastIndexOf('Ada Lovelace');
    const inPart = inkwellOf(surfacesOf({ text: twice, ...plantedMasking(twice, [[0, 12, PERSON_TAG], [second, second + 3, PERSON_TAG]]), model: [] },
        [{ start: 0, end: 12, type: 'PERSON' }, { start: second, end: second + 12, type: 'PERSON' }])).flatMap((s) => s.left);
    out.push({ name: 'a surface masked whole once and in part at another occurrence is left there, in part, a leak of its entity', expected: 1,
        got: inPart.filter((l) => l.outcome === 'partial' && l.leak && l.written === 'Ada Lovelace').length });
    // The false positives by the surface each falls on: "VAT" twice under a span, no entity.
    const vat = 'VAT due. VAT paid.';
    out.push({ name: 'the false positives are counted by the surface each falls on', expected: 2,
        got: scoreSet([goldCase('vat', vat, [])], new Map([['vat', plantedMasking(vat, [[0, 3, ORGANIZATION_TAG], [9, 12, ORGANIZATION_TAG]])]])).falsePositives.bySurface.VAT ?? 0 });
    out.push({ name: 'a control under a span that runs on from an entity is counted by its own surface', expected: 1,
        got: scoreSet([goldCase('run-on', runOn, [['Ada Lovelace', 'PERSON']], ['May'])], new Map([['run-on', plantedMasking(runOn, [[0, 16, PERSON_TAG]])]])).falsePositives.bySurface.May ?? 0 });
    // The corpus's own scorer, on predictions typed by their tags: an organisation under a span typed otherwise but tagged its own is exact, and a
    // refused text is a document of its own, failed.
    const corpusText = 'Brightwater paid Ada Lovelace.';
    const corpusDoc = (id: string): CorpusDocument => ({ id, split: 'dev', kind: 'control', phenomena: [], text: corpusText, entities: [
        { start: 0, end: 11, type: 'ORGANIZATION', core: [0, 11], affixes: [] }, { start: 17, end: 29, type: 'PERSON', core: [17, 29], affixes: [] }] });
    const corpusDocs = [corpusDoc('control-corpus-masked'), corpusDoc('control-corpus-refused')];
    const corpus = scoreCorpus(corpusDocs, corpusPredictions(corpusDocs, new Map([
        ['control-corpus-masked', { id: 'control-corpus-masked', refused: null, spans: [[0, 11, 'PERSON', ORGANIZATION_TAG, 'ner'], [17, 29, 'PERSON', PERSON_TAG, 'ner']] as const }],
        ['control-corpus-refused', { id: 'control-corpus-refused', refused: 'content_too_long', spans: [] }],
    ]))).splits.dev!;
    out.push({ name: 'the corpus\'s scorer reads a span\'s type from its tag: an organisation tagged its own is exact', expected: 2,
        got: (corpus.types.ORGANIZATION?.exact.tp ?? 0) + (corpus.types.PERSON?.exact.tp ?? 0) });
    out.push({ name: 'the corpus\'s scorer counts a refused text as a failed document', expected: 1, got: corpus.documents.failed });
    // The documents' readings, on pages read as documents.ts reads the route's: each page's spans under the route's own tags.
    const one = 'This Agreement is governed by the law of England and Wales. Signed by Ada Lovelace.';
    const two = 'The courts of Wales decide. Ms. Lovelace keeps a copy.';
    const routePage = (text: string, spans: ReadonlyArray<readonly [number, number, string, string]>): PageMasking => {
        const mine = plantedMasking(text, spans.map(([start, end, tag]) => [start, end, tag] as const));
        return { text, route: plantedMasking(text, spans.map(([start, end, , route]) => [start, end, route] as const)).masked, masked: mine.masked, spans: mine.spans, model: [] };
    };
    const span = (text: string, surface: string, tag: string, route: string) => [text.indexOf(surface), text.indexOf(surface) + surface.length, tag, route] as const;
    const twoPages: DocumentTruth = { name: 'control-two-pages', sourceDoc: 'pdf_0000000000000008', pages: [one, two], sentinel: 'x', known: [
        { surface: 'Wales', type: 'LOCATION' }, { surface: 'Ada Lovelace', type: 'PERSON', person: 'Ada Lovelace' }, { surface: 'Ms. Lovelace', type: 'PERSON', person: 'Ada Lovelace', title: 'Ms.' }] };
    const reading = readDocument(twoPages, [
        routePage(one, [span(one, 'England and Wales', '[LOCATION_0000000000000001]', '[LOCATION_1000000000000001]'), span(one, 'Ada Lovelace', '[PERSON_0000000000000002]', '[PERSON_1000000000000002]')]),
        routePage(two, [span(two, 'Lovelace', '[ORGANIZATION_0000000000000003]', '[ORGANIZATION_1000000000000003]')]),
    ]);
    const wales = reading.known.find((k) => k.surface === 'Wales')!;
    const titled = reading.known.find((k) => k.surface === 'Ms. Lovelace')!;
    out.push({ name: 'a known surface masked on one page and in clear on another is counted at each occurrence', expected: 1, got: wales.occurrences === 2 && wales.masked === 1 ? wales.clear : -1 });
    out.push({ name: 'a known form\'s title is owed nothing: "Ms. Lovelace" under a span over its surname is masked', expected: 1, got: titled.occurrences === 1 ? titled.masked : -1 });
    out.push({ name: 'a known name under another type\'s tag is counted by the route\'s tag\'s type', expected: 1, got: titled.tagTypes.ORGANIZATION ?? 0 });
    out.push({ name: 'a person\'s identities are the route\'s tags over its forms: two forms, two identities', expected: 2, got: reading.persons.find((p) => p.person === 'Ada Lovelace')?.identities ?? 0 });
    const law = 'Governed by the law of Wales.';
    const acrossPages = readDocument({ ...twoPages, pages: [law, two] }, [routePage(law, [span(law, 'Wales', '[LOCATION_0000000000000001]', '[LOCATION_1000000000000001]')]), routePage(two, [])]).inkwell.find((s) => s.surface === 'Wales');
    out.push({ name: 'a surface masked on one page and in clear on another is the INKWELL class across the pages', expected: 1, got: acrossPages?.masked === 1 ? acrossPages.leftElsewhere : -1 });
    // The INKWELL class's columns across a document: "Brightwater" masked once and left once on its first page, left twice on the second,
    // over no entity of the truth.
    const firstPage = 'Paid Brightwater. Brightwater again.';
    const secondPage = 'Brightwater wrote. Brightwater paid.';
    const columnsDoc: DocumentTruth = { name: 'control-columns', sourceDoc: 'pdf_000000000000000a', pages: [firstPage, secondPage], sentinel: 'x', known: [] };
    const bright = readDocument(columnsDoc, [routePage(firstPage, [span(firstPage, 'Brightwater', '[ORGANIZATION_0000000000000004]', '[ORGANIZATION_1000000000000004]')]), routePage(secondPage, [])])
        .inkwell.find((s) => s.surface === 'Brightwater');
    out.push({ name: 'a surface left on its own page and on another is counted in each column, at every occurrence of every page', expected: 4,
        got: bright?.masked === 1 && bright.leftOnItsPage === 1 && bright.leftElsewhere === 2 ? bright.occurrences : -1 });
    out.push({ name: 'occurrences left over no entity of the truth are no leak, and their causes are summed', expected: 2, got: bright?.leaking === 0 ? bright.causes['masked-on-another-page'] ?? 0 : -1 });
    // A person's identity carried on two pages, its name masked in part on the second.
    const signedOne = 'Signed by Ada Lovelace.';
    const signedTwo = 'Ada Lovelace paid.';
    const personDoc: DocumentTruth = { name: 'control-person', sourceDoc: 'pdf_000000000000000b', pages: [signedOne, signedTwo], sentinel: 'x', known: [{ surface: 'Ada Lovelace', type: 'PERSON', person: 'Ada Lovelace' }] };
    const personRead = readDocument(personDoc, [routePage(signedOne, [span(signedOne, 'Ada Lovelace', '[PERSON_0000000000000005]', '[PERSON_1000000000000005]')]),
        routePage(signedTwo, [[0, 3, '[PERSON_0000000000000005]', '[PERSON_1000000000000005]']])]);
    const byIdentity = personRead.persons.find((p) => p.person === 'Ada Lovelace')?.byIdentity ?? [];
    out.push({ name: 'a person\'s identity carried on two pages is counted on both', expected: 2, got: byIdentity.length === 1 ? byIdentity[0]!.pages : -1 });
    out.push({ name: 'a known form masked in part is counted in part', expected: 1, got: personRead.known[0]?.occurrences === 2 ? personRead.known[0].partial : -1 });
    const report = 'Revenue by region, in thousands of dollars (section 2):\nRegion | Q1 | Q2 | Q3 | Headcount\nLeeds | 12000 | 1340 | 1560 | 45';
    const figure = report.indexOf('12000');
    const revenue = readDocument({ ...twoPages, pages: [report] }, [routePage(report, [[figure, figure + 5, '[AMOUNT_0123456789abcdef_1]', '[AMOUNT_fedcba9876543210_1]']])]).revenue;
    out.push({ name: 'a report\'s revenue figures are read cell by cell, apart from the known surfaces, five digits too: one masked, two in clear', expected: 2,
        got: revenue.rows === 1 && revenue.masked === 1 && revenue.headcountsInClear === 1 ? revenue.clear : -1 });
    // A class read by its parts: a case of the row's own form and a positive control apart, each by type and form; and the row's value of the
    // three classes whose rows hold others (parts.ts).
    const sheet = 'Name,DOB\nJane Roe,17/06/1988';
    const sheetTab = 'Name\tDOB\nJane Roe\t17/06/1988';
    const sheetEntities = (text: string): CasePage['entities'] => [{ start: text.indexOf('Jane Roe'), end: text.indexOf('Jane Roe') + 8, type: 'PERSON', surface: 'Jane Roe' }, { start: text.indexOf('17/06'), end: text.indexOf('17/06') + 10, type: 'DOB', surface: '17/06/1988' }];
    const rowCase: ClassCase = { id: 'parts-row', class: 'sheet-separators', layout: 'plain', form: 'comma', pages: [{ text: sheet, controls: [], entities: sheetEntities(sheet) }] };
    const controlCase: ClassCase = { id: 'parts-control', class: 'sheet-separators', layout: 'tab', role: 'control', form: 'tab', pages: [{ text: sheetTab, controls: [], entities: sheetEntities(sheetTab) }] };
    const partSpans: Record<string, MaskedSpan[]> = {
        'parts-row/p1': plantedMasking(sheet, [[9, 17, PERSON_TAG]]).spans,
        'parts-control/p1': [...plantedMasking(sheetTab, [[9, 17, PERSON_TAG]]).spans, { start: 18, end: 28, type: 'DOB', tag: '[DOB_0123456789abcdef_1]', source: 'detector' }],
    };
    const parts = partsOf([rowCase, controlCase].map((c) => ({ id: `${c.id}/p1`, case: c, page: c.pages[0]! })), (id) => ({ spans: partSpans[id]!, differences: [] }));
    out.push({ name: 'a class is read by its parts: the row\'s own case apart from its positive control', expected: 1, got: parts.row?.pages === 1 ? parts.row.leaked : -1 });
    out.push({ name: 'a positive control is read in its own part, its values masked', expected: 2, got: parts.control?.leaked === 0 ? parts.control.entities : -1 });
    out.push({ name: 'a part is read by the form its cases write', expected: 1, got: parts.row?.byForm.comma?.byType.DOB?.leaked ?? 0 });
    const table = 'Total\t1,250.00\nRent\t500.00';
    const tablePage: CasePage = { text: table, controls: [], entities: [{ start: 6, end: 14, type: 'AMOUNT', surface: '1,250.00' }, { start: 20, end: 26, type: 'AMOUNT', surface: '500.00' }] };
    out.push({ name: 'a tab table\'s first sum after a label is its header\'s sum, the next another sum of the table', expected: 2,
        got: [headerSumOf(tablePage.entities[0]!, tablePage) === 'the header\'s sum', headerSumOf(tablePage.entities[1]!, tablePage) === 'another sum of the table'].filter(Boolean).length });
    out.push({ name: 'a page of one tab line holds no table: its sum is out of the row\'s form', expected: 1,
        got: Number(headerSumOf(tablePage.entities[0]!, { ...tablePage, text: 'Total\t1,250.00 and Rent 500.00' }) === 'out of the row\'s form: no table on the page') });
    out.push({ name: 'a date of birth in a two-digit year with dots is read apart from a four-digit year', expected: 2,
        got: [calendarFormOf({ start: 0, end: 8, type: 'DOB', surface: '12.03.90' }).startsWith('a two-digit year with slashes or dots'), calendarFormOf({ start: 0, end: 10, type: 'DOB', surface: '12.03.1990' }) === 'a four-digit year or a long form'].filter(Boolean).length });
    const cycle = 'Born 12 Rejab 1446 (Ding You).';
    const cycleCase: ClassCase = { id: 'cycle', class: 'malay-cycle-year', layout: 'plain', pages: [{ text: cycle, controls: [], entities: [{ start: 5, end: 29, type: 'DOB', surface: cycle.slice(5, 29) }] }] };
    out.push({ name: 'a Malay lunar date masked before its parentheses leaves the cycle\'s name', expected: 1,
        got: Number(cyclePartLeft({ id: 'cycle/p1', case: cycleCase, page: cycleCase.pages[0]! }, cycleCase.pages[0]!.entities[0]!, [{ start: 5, end: 18, type: 'DOB', tag: '[DOB_0123456789abcdef_1]', source: 'detector' }]) === 'the cycle\'s name') });
    // The parts' other fields, on a case of their own: one span over a person, the word after it and an organisation, under the person's tag;
    // the same case as a comparison, its span over two read in its own part.
    const prose = 'Ada met Acme.';
    const proseCase: ClassCase = { id: 'parts-prose', class: 'cjk-coarse', layout: 'plain', form: 'prose', pages: [{ text: prose, controls: [], entities: [
        { start: 0, end: 3, type: 'PERSON', surface: 'Ada' }, { start: 8, end: 12, type: 'ORGANIZATION', surface: 'Acme' }] }] };
    const proseMasking: MaskingOf = () => ({ spans: plantedMasking(prose, [[0, 12, PERSON_TAG]]).spans, differences: [] });
    const proseRow = partsOf([{ id: 'parts-prose/p1', case: proseCase, page: proseCase.pages[0]! }], proseMasking).row;
    out.push({ name: 'a part counts the letters its spans mask beyond its entities, beside the entities\' own', expected: 3, got: proseRow?.entityUnits === 7 ? proseRow.beyond : -1 });
    out.push({ name: 'a part counts a span over a person and an organisation as over two entities, not over two persons', expected: 1, got: proseRow?.overTwoPersons === 0 ? proseRow.overTwo : -1 });
    out.push({ name: 'a part counts an organisation under a person\'s tag as mistyped, in its total and by its form', expected: 2,
        got: (proseRow?.mistyped ?? 0) + (proseRow?.byForm.prose?.byType.ORGANIZATION?.mistyped ?? 0) });
    const comparisonCase: ClassCase = { ...proseCase, id: 'parts-comparison', role: 'comparison' };
    out.push({ name: 'a span over two entities is read in its case\'s part: one of the row\'s, one of a comparison\'s', expected: 1,
        got: Number(overTwoRowsOf([proseCase, comparisonCase].map((c) => ({ id: `${c.id}/p1`, case: c, page: c.pages[0]! })), proseMasking).map((r) => r.role).join(',') === 'row,comparison') });
    // The row's value through rowValuesOf, on the row's cases alone: a tab table whose first line holds no label, beside a positive control
    // whose header's sum the row's count never holds; another calendar's dates, a two-digit year with hyphens and a date masked in part.
    const noLabel = '1,250.00\tTotal\n500.00\tRent';
    const withLabel = 'Total\t1,250.00\nRent\t500.00';
    const sumsOf = (text: string): CasePage['entities'] => ['1,250.00', '500.00'].map((surface) => ({ start: text.indexOf(surface), end: text.indexOf(surface) + surface.length, type: 'AMOUNT' as const, surface }));
    const tabRow: ClassCase = { id: 'tab-row', class: 'tab-table-header', layout: 'tab', pages: [{ text: noLabel, controls: [], entities: sumsOf(noLabel) }] };
    const tabControl: ClassCase = { id: 'tab-control', class: 'tab-table-header', layout: 'tab', role: 'control', pages: [{ text: withLabel, controls: [], entities: sumsOf(withLabel) }] };
    const tabValues = rowValuesOf('tab-table-header', [tabRow, tabControl].map((c) => ({ id: `${c.id}/p1`, case: c, page: c.pages[0]! })), () => ({ spans: [], differences: [] })) as Record<string, { entities: number; leaked: number }>;
    out.push({ name: 'the row\'s value of a tab table reads a table whose first line holds no label apart, on the row\'s cases alone', expected: 2,
        got: Object.keys(tabValues).length === 1 ? tabValues['out of the row\'s form: a header with no label']?.leaked ?? 0 : -1 });
    const calendar = 'Born 12-03-90. Born 12 March 1990.';
    const calendarCase: ClassCase = { id: 'calendar-row', class: 'dob-other-calendar', layout: 'plain', pages: [{ text: calendar, controls: [],
        entities: ['12-03-90', '12 March 1990'].map((surface) => ({ start: calendar.indexOf(surface), end: calendar.indexOf(surface) + surface.length, type: 'DOB' as const, surface })) }] };
    const calendarValues = rowValuesOf('dob-other-calendar', [{ id: 'calendar-row/p1', case: calendarCase, page: calendarCase.pages[0]! }],
        () => ({ spans: [{ start: 20, end: 28, type: 'DOB', tag: '[DOB_0123456789abcdef_1]', source: 'detector' }], differences: [] })) as Record<string, { entities: number; leaked: number }>;
    out.push({ name: 'the row\'s value of another calendar reads a two-digit year with hyphens apart, and a date of birth masked in part as left', expected: 2,
        got: [calendarValues['a two-digit year with hyphens (another row\'s gap)']?.entities === 1,
            calendarValues['a four-digit year or a long form']?.entities === 1 && calendarValues['a four-digit year or a long form']?.leaked === 1].filter(Boolean).length });
    // A name's tag type and the dates (types.ts). "Jordan" a person, then a place the model read as one in its context, both under the
    // person's tag its canonical's first span gave it, one identity of one type: the second mistyped by its tag -- never by its span's
    // type, which says what the model read --, the model right.
    const jordan = 'Jordan called. We flew to Jordan.';
    const jordanAt = jordan.lastIndexOf('Jordan');
    const jordanTyped = (first: Partial<MaskedSpan> = {}): Typed => ({ text: jordan, spans: [
        { start: 0, end: 6, type: 'PERSON', tag: PERSON_TAG, source: 'ner', ...first }, { start: jordanAt, end: jordanAt + 6, type: 'LOCATION', tag: PERSON_TAG, source: 'ner' }],
        model: [{ start: 0, end: 6, type: 'PERSON', category: 'person', score: 0.9 }, { start: jordanAt, end: jordanAt + 6, type: 'LOCATION', category: 'country', score: 0.9 }] });
    const jordanTruth: TruthSpan[] = [{ start: 0, end: 6, type: 'PERSON' }, { start: jordanAt, end: jordanAt + 6, type: 'LOCATION' }];
    const oneType = emptyTypes();
    addTypes(oneType, typeRowsOf(jordanTyped(), jordanTruth));
    out.push({ name: 'a place the model read as one, under the tag its name\'s first span gave the identity, is mistyped by its tag, the model right', expected: 1,
        got: oneType.mistyped === 1 && oneType.mistypedByOrigin['context:model'] === 1 ? oneType.modelRight : -1 });
    const origins = (t: Typed, registry?: Map<string, string>) => typeRowsOf(t, jordanTruth, registry).map((r) => r.origin).join(',');
    out.push({ name: 'a new name is typed by its first span in context, the model\'s', expected: 1, got: Number(origins(jordanTyped()) === 'context:model,context:model') });
    out.push({ name: 'a name the route\'s registry knows is typed by the registry', expected: 1, got: Number(origins(jordanTyped(), new Map([['0123456789abcdef', 'PERSON']])) === 'registry,registry') });
    const acme = `Acme Ltd paid. ${jordan}`;
    const shift = acme.length - jordan.length;
    const acmeTyped: Typed = { text: acme, model: [], spans: [{ start: 0, end: 8, type: 'ORGANIZATION', tag: ORGANIZATION_TAG, source: 'detector' },
        { start: shift, end: shift + 6, type: 'PERSON', tag: PERSON_TAG, source: 'ner' }, { start: shift + jordanAt, end: shift + jordanAt + 6, type: 'LOCATION', tag: PERSON_TAG, source: 'ner' }] };
    out.push({ name: 'a new name is typed by its own canonical\'s first span, not by the text\'s first span', expected: 1,
        got: Number(typeRowsOf(acmeTyped, jordanTruth.map((e) => ({ ...e, start: e.start + shift, end: e.end + shift }))).map((r) => r.origin).join(',') === 'context:model,context:model') });
    const sterling = 'Sterling Hayes paid.';
    const splitName: Typed = { text: sterling, model: [], spans: [{ start: 0, end: 8, type: 'PERSON', tag: PERSON_TAG, source: 'ner' },
        { start: 9, end: 14, type: 'AMOUNT', tag: '[AMOUNT_0123456789abcdef_1]', source: 'detector' }] };
    out.push({ name: 'a name under a span of its own type and a narrower one of another is read by the other: its origin a value\'s', expected: 1,
        got: Number(typeRowsOf(splitName, [{ start: 0, end: 14, type: 'PERSON' }]).map((r) => r.origin).join(',') === 'detector-value') });
    const widest = emptyTypes();
    addTypes(widest, typeRowsOf({ ...jordanTyped(), model: [{ start: 0, end: 6, type: 'PERSON', category: 'person', score: 0.9 }, { start: jordanAt, end: jordanAt + 6, type: 'LOCATION', category: 'country', score: 0.5 },
        { start: jordanAt, end: jordanAt + 3, type: 'PERSON', category: 'person', score: 0.9 }] }, jordanTruth));
    out.push({ name: 'the model\'s type at a name is its widest span over it, not a narrower one of a higher score', expected: 1, got: widest.mistyped === 1 ? widest.modelRight : -1 });
    const asValue = emptyTypes();
    addTypes(asValue, typeRowsOf({ text: 'Studio 54 paid.', spans: [{ start: 0, end: 9, type: 'PHONE', tag: '[PHONE_0123456789abcdef]', source: 'detector' }], model: [] }, [{ start: 0, end: 9, type: 'ORGANIZATION' }]));
    out.push({ name: 'a name under a value\'s tag is read as that value, a detector\'s', expected: 1, got: asValue.mistyped === 1 ? asValue.asValue.PHONE ?? 0 : -1 });
    // The dates, on the amount rule's spans planted: a date of birth an amount's span took; and the dates read on the product's own rules.
    const paid = 'Born 12.03.1990 paid';
    const taken = emptyDates();
    addDates(taken, datesOf({ text: paid, spans: [{ start: 5, end: 15, type: 'AMOUNT', tag: '[AMOUNT_0123456789abcdef_1]', source: 'detector' }], model: [] }, [{ start: 5, end: 15, type: 'DOB' }], [],
        [{ start: 5, end: 20, type: 'AMOUNT', detector: 'amount' }]));
    out.push({ name: 'a date of birth an amount\'s span took is counted, under the amount\'s tag', expected: 1, got: taken.datesByMasking['DOB: AMOUNT'] === 1 ? taken.underAnAmount : -1 });
    const rent = 'Paid 03.11 EUR 250.00 to the landlord. Due at 14.30.';
    const asSum = datesOf({ text: rent, spans: [{ start: 5, end: 14, type: 'AMOUNT', tag: '[AMOUNT_0123456789abcdef_1]', source: 'detector' },
        { start: 46, end: 51, type: 'AMOUNT', tag: '[AMOUNT_0123456789abcdef_2]', source: 'detector' }], model: [] },
    [{ start: 11, end: 21, type: 'AMOUNT' }], [{ start: 5, end: 10, surface: '03.11' }, { start: 46, end: 51, surface: '14.30' }],
    [{ start: 5, end: 14, type: 'AMOUNT', detector: 'amount' }, { start: 46, end: 51, type: 'AMOUNT', detector: 'amount' }]);
    out.push({ name: 'a date kept in clear, written as its day and month, under an amount\'s span is counted under the amount\'s tag; a time written with a dot is no date', expected: 1,
        got: asSum.filter((d) => d.truth === 'control' && d.masked === 'AMOUNT').length === 1 ? asSum.filter((d) => d.amount === 9).length : -1 });
    const labelled = 'Date of birth: 12/03/1990. Invoice date: 12.03.2024. Due 4 April 2024.';
    const dated = datesOf({ text: labelled, spans: [{ start: 15, end: 25, type: 'DOB', tag: '[DOB_0123456789abcdef_1]', source: 'ner' }], model: [] },
        [{ start: 15, end: 25, type: 'DOB' }], [{ start: 41, end: 51, surface: '12.03.2024' }, { start: 57, end: 69, surface: '4 April 2024' }]);
    out.push({ name: 'the dates are read on the product\'s own rules: a date of birth the model masked, and dates kept in clear, in digits and with a month\'s name, no amount', expected: 3,
        got: dated.filter((d) => d.amount === 0 && ((d.truth === 'DOB' && d.masked === 'DOB') || (d.truth === 'control' && d.masked === 'none'))).length });
    // The route's other refusals, each before a masking is scored: a text that is no UTF-16, more identities than a row holds.
    const lone = await measure(`Ada ${String.fromCharCode(0xd800)} wrote.`, nerDouble({ names: [] }), { id: 'lone' });
    out.push({ name: 'a text that is no well-formed UTF-16 is refused as the route refuses its input', expected: 1, got: Number(lone.refused === 'mask_input_refused') });
    // E-mail addresses, identities with no lookup pair: the anchors' bound alone. A name gives two pairs at most and the pairs' bound is twice the
    // anchors' (packages/masker-wire), so that bound never refuses alone: a change of it alone no input can see.
    const mails = Array.from({ length: MAX_ENTITY_ANCHORS + 1 }, (_, k) => `clerk${k}@example.test`).join(', ');
    out.push({ name: `more identities than a row's anchors hold (${MAX_ENTITY_ANCHORS}) is refused`, expected: 1, got: Number((await measure(mails, nerDouble({ names: [] }), { id: 'mails' })).refused === 'too_many_identities') });
    // The held-out part read as its own: no id of the dev part's.
    if (heldOut === null) return out;
    const dev = new Set(heldOut.dev);
    out.push({ name: 'the held-out part holds cases of its own, none of the dev part\'s', expected: heldOut.heldOut.length, got: heldOut.heldOut.filter((id) => !dev.has(id)).length });
    return out;
}

/** The controls that did not count what was planted. */
export function failedControls(controls: readonly Control[]): Control[] {
    return controls.filter((c) => c.expected !== c.got);
}
