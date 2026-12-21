// A read's tags placed on the clear text: what stood at each occurrence, white space the cut changed set aside, a literal that looks
// like a tag read as the text it escapes, a value by its write, a card on the shortest stretch, a tag held past its family's cap as a
// card is and counted apart, and every read that cannot rebuild the text unaligned. Every name here is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { AMBIGUOUS, PAST_CAP_AMBIGUOUS, placePage, placeQuestion, readCounts, type Surfaces } from './read.ts';

const A = 'aaaaaaaaaaaaaaaa';
const B = 'bbbbbbbbbbbbbbbb';
const NS = '0123456789abcdef';
const surfaces = (over: Partial<Surfaces> = {}): Surfaces => ({ forms: [], occurrences: [], tier3: [], namespace: NS, ...over });
const at = (clear: string, p: ReturnType<typeof placePage>) => ('placed' in p ? p.placed.map((x) => [clear.slice(x.start, x.end), x.tag]) : p.unaligned);

test('each tag stands where its occurrence\'s surface stood, white space the cut trimmed and joined set aside', () => {
    const clear = '  Dana Whitfield met\n\n  Whitfield at   noon.\nThe end.';
    const d = surfaces({ forms: [{ id: A, form: 'Dana Whitfield' }, { id: A, form: 'Whitfield' }], occurrences: [{ id: A, place: 0 }, { id: A, place: 1 }] });
    const placed = placePage(clear, [`[PERSON_${A}] met`, `[ORGANIZATION_${A}] at noon.`, 'The end.'], d);
    assert.deepEqual(at(clear, placed), [['Dana Whitfield', `[PERSON_${A}]`], ['Whitfield', `[ORGANIZATION_${A}]`]]);
});

test('a literal that looks like a tag is the text its escape stands for, and no tag', () => {
    const clear = `See [PERSON_${B}] for Dana.`;
    const d = surfaces({ forms: [{ id: A, form: 'Dana' }], occurrences: [{ id: A, place: 0 }] });
    assert.deepEqual(at(clear, placePage(clear, [`See ⟦PERSON_${B}] for [PERSON_${A}].`], d)), [['Dana', `[PERSON_${A}]`]]);
});

test('a Tier 3 value stands as its write holds it; a value of another write is no value of the page', () => {
    const clear = 'Dana paid 40 pounds.';
    const d = surfaces({ forms: [{ id: A, form: 'Dana' }], occurrences: [{ id: A, place: 0 }], tier3: [{ type: 'AMOUNT', counter: 1, value: '40 pounds' }] });
    assert.deepEqual(at(clear, placePage(clear, [`[PERSON_${A}] paid [AMOUNT_${NS}_1].`], d)), [['Dana', `[PERSON_${A}]`], ['40 pounds', `[AMOUNT_${NS}_1]`]]);
    assert.equal(at(clear, placePage(clear, [`[PERSON_${A}] paid [AMOUNT_${'f'.repeat(16)}_1].`], d)), 'a value the dictionary does not hold');
});

test('a card, whose value no write keeps, stands on the shortest stretch after which the page still reads as stored', () => {
    const clear = 'Paid with 4111 1111 1111 1234 by Dana, card 9.';
    const d = surfaces({ forms: [{ id: A, form: 'Dana' }], occurrences: [{ id: A, place: 0 }] });
    assert.deepEqual(at(clear, placePage(clear, [`Paid with [CARD_*1234] by [PERSON_${A}], card 9.`], d)),
        [['4111 1111 1111 1234', '[CARD_*1234]'], ['Dana', `[PERSON_${A}]`]]);
});

test('an occurrence the write does not hold, one it holds that the read does not show, or a read that does not rebuild the page: unaligned', () => {
    const clear = 'Dana met Dana.';
    const one = surfaces({ forms: [{ id: A, form: 'Dana' }], occurrences: [{ id: A, place: 0 }] });
    assert.equal(at(clear, placePage(clear, [`[PERSON_${A}] met [PERSON_${A}].`], one)), 'an occurrence the dictionary does not hold');
    const two = surfaces({ forms: [{ id: A, form: 'Dana' }], occurrences: [{ id: A, place: 0 }, { id: A, place: 0 }] });
    assert.equal(at(clear, placePage(clear, [`[PERSON_${A}] met Dana.`], two)), 'occurrences the read does not show');
    assert.equal(at(clear, placePage(clear, [`[PERSON_${A}] met.`], one)), 'the read does not rebuild the clear text');
    assert.equal(at('Dana met Dana. More.', placePage('Dana met Dana. More.', [`[PERSON_${A}] met [PERSON_${A}].`], two)), 'the read does not rebuild the clear text');
});

// @lesson -- red with a tag held past its family's cap leaving its page unaligned, placed unmarked, a card or a redaction marked, a name
// so placed held to one place by its end alone, or a page in doubt counted by the wrong reason (read.ts, tokensOf, placeTokens): the page
// read nowhere, the tag counted with the others or the others with it, its identity on a stretch guessed, or a loss to the cap uncounted.
test('@lesson a form or a value held past its family\'s cap keeps no surface: its tag stands, marked, on the stretch the rest of the page leaves it, its mark and detected type kept, a card or a redaction never marked; a page that could stand two ways is unaligned by its own reason where such a tag moves with the stretch in doubt, its start or its end, and by the general one where none does', () => {
    const clear = 'Dana paid 40 pounds.';
    const page = [`[PERSON_${A}] paid [AMOUNT_${NS}_1].`];
    const held = (form: string | null, value: string | null) => surfaces({ forms: [{ id: A, form }], occurrences: [{ id: A, place: 0, linked: true, detected: 'PERSON' }], tier3: [{ type: 'AMOUNT', counter: 1, value }] });
    const read = (p: ReturnType<typeof placePage>) => ('placed' in p ? p.placed.map((x) => [clear.slice(x.start, x.end), x.tag, x.linked, x.detected, 'pastCap' in x ? x.pastCap : 'none']) : p.unaligned);
    const name = (pastCap: true | 'none') => ['Dana', `[PERSON_${A}]`, true, 'PERSON', pastCap];
    const sum = (pastCap: true | 'none') => ['40 pounds', `[AMOUNT_${NS}_1]`, null, null, pastCap];
    assert.deepEqual(read(placePage(clear, page, held(null, '40 pounds'))), [name(true), sum('none')]);
    assert.deepEqual(read(placePage(clear, page, held('Dana', null))), [name('none'), sum(true)]);
    assert.deepEqual(read(placePage(clear, page, held(null, null))), [name(true), sum(true)]);
    assert.deepEqual(read(placePage(clear, page, held('Dana', '40 pounds'))), [name('none'), sum('none')], 'the control: both held, no mark');
    const marks = (text: string, p: ReturnType<typeof placePage>) => ('placed' in p ? p.placed.map((x) => [text.slice(x.start, x.end), x.tag, 'pastCap' in x ? x.pastCap : 'none']) : p.unaligned);
    const cards = 'Dana keeps 12 34 5678 here.';
    const dana = surfaces({ forms: [{ id: A, form: 'Dana' }], occurrences: [{ id: A, place: 0 }] });
    assert.deepEqual(marks(cards, placePage(cards, [`[PERSON_${A}] keeps [REDACTED] [CARD_*5678] here.`], dana)),
        [['Dana', `[PERSON_${A}]`, 'none'], ['1', '[REDACTED]', 'none'], ['2 34 5678', '[CARD_*5678]', 'none']], 'no surface held, no mark');
    // A name past its cap beside a redaction could end, or start, anywhere the redaction leaves it: unaligned, by its own reason; held, it
    // stands on its surface.
    const form = (f: string | null) => surfaces({ forms: [{ id: A, form: f }], occurrences: [{ id: A, place: 0 }] });
    const smith = 'Dana Smith 1234 paid.';
    assert.equal(at(smith, placePage(smith, [`[PERSON_${A}] [REDACTED] paid.`], form(null))), PAST_CAP_AMBIGUOUS);
    assert.deepEqual(marks(smith, placePage(smith, [`[PERSON_${A}] [REDACTED] paid.`], form('Dana Smith'))), [['Dana Smith', `[PERSON_${A}]`, 'none'], ['1234', '[REDACTED]', 'none']]);
    const ref = 'Ref 1234 Dana Quorvel';
    assert.equal(at(ref, placePage(ref, [`Ref [REDACTED][PERSON_${A}]`], form(null))), PAST_CAP_AMBIGUOUS, 'its end fixed, its start in doubt');
    assert.deepEqual(at(ref, placePage(ref, [`Ref [REDACTED][PERSON_${A}]`], form('Dana Quorvel'))), [['1234', '[REDACTED]'], ['Dana Quorvel', `[PERSON_${A}]`]]);
    assert.equal(at('x Quorvel Quorvel y', placePage('x Quorvel Quorvel y', [`[REDACTED][PERSON_${A}][REDACTED]`], form(null))), PAST_CAP_AMBIGUOUS);
    // A held name a value past its cap leaves in doubt: by the cap's reason; the same doubt beside a value the page holds in one place: the
    // general one.
    const quorvel = (value: string | null) => surfaces({ forms: [{ id: A, form: 'Quorvel' }], occurrences: [{ id: A, place: 0 }], tier3: [{ type: 'AMOUNT', counter: 1, value }] });
    const twice = '12 Quorvel Quorvel x';
    assert.equal(at(twice, placePage(twice, [`[AMOUNT_${NS}_1] [PERSON_${A}] [REDACTED]`], quorvel(null))), PAST_CAP_AMBIGUOUS);
    assert.deepEqual(at(twice, placePage(twice, [`[AMOUNT_${NS}_1] [PERSON_${A}] [REDACTED]`], quorvel('12'))), [['12', `[AMOUNT_${NS}_1]`], ['Quorvel', `[PERSON_${A}]`], ['Quorvel x', '[REDACTED]']]);
    const apart = 'Paid 12. x Quorvel Quorvel y';
    assert.equal(at(apart, placePage(apart, [`Paid [AMOUNT_${NS}_1]. [REDACTED][PERSON_${A}][REDACTED]`], quorvel(null))), AMBIGUOUS);
});

// @lesson -- red with a page's tags placed past their family's cap left uncounted, or a count of them where it holds none (read.ts,
// readCounts): the run's read shows no trace of them, or a key that stands for none.
test('@lesson a page read counts itself, and apart its tags placed past their family\'s cap where it holds any', () => {
    const clear = 'Dana paid 40 pounds.';
    const placed = (form: string | null, value: string | null) => {
        const p = placePage(clear, [`[PERSON_${A}] paid [AMOUNT_${NS}_1].`], surfaces({ forms: [{ id: A, form }], occurrences: [{ id: A, place: 0 }], tier3: [{ type: 'AMOUNT', counter: 1, value }] }));
        assert.ok('placed' in p);
        return p.placed;
    };
    assert.deepEqual(readCounts(placed(null, null)), { 'pages read': 1, 'tags placed past their family\'s cap': 2 });
    assert.deepEqual(readCounts(placed('Dana', '40 pounds')), { 'pages read': 1 });
});

test('a question\'s tag takes whichever form of its identity lets the whole question stand, the write keeping no occurrences', () => {
    const clear = 'Did Dana Whitfield and Dana meet?';
    const placed = placeQuestion(clear, `Did [PERSON_${A}] and [PERSON_${A}] meet?`, { forms: [{ id: A, form: 'Dana' }, { id: A, form: 'Dana Whitfield' }], tier3: [], namespace: NS });
    assert.deepEqual(at(clear, placed), [['Dana Whitfield', `[PERSON_${A}]`], ['Dana', `[PERSON_${A}]`]]);
});

test('a tag of an identity that could stand on another place, the rest of the page still standing as read, leaves the page unaligned', () => {
    const d = surfaces({ forms: [{ id: A, form: 'Quorvel' }], occurrences: [{ id: A, place: 0 }] });
    assert.equal(at('x Quorvel Quorvel y', placePage('x Quorvel Quorvel y', [`[REDACTED][PERSON_${A}][REDACTED]`], d)), AMBIGUOUS);
    const long = `${'X'.repeat(1100)} Quorvel ${'X'.repeat(1100)} Quorvel ${'Y'.repeat(1100)}`;
    assert.equal(at(long, placePage(long, [`[REDACTED][PERSON_${A}][REDACTED]`], d)), AMBIGUOUS);
    const cards = '1234 Quorvel 1234 Quorvel 1234';
    assert.equal(at(cards, placePage(cards, ['[CARD_*1234]' + `[PERSON_${A}]` + '[CARD_*1234]'], d)), AMBIGUOUS);
    // The only place left once the second redaction needs a stretch of its own: the name stands there, and is placed.
    assert.deepEqual(at('x Quorvel Quorvel', placePage('x Quorvel Quorvel', [`[REDACTED][PERSON_${A}][REDACTED]`], d)),
        [['x', '[REDACTED]'], ['Quorvel', `[PERSON_${A}]`], ['Quorvel', '[REDACTED]']]);
});

test('a question the same: two identities\' forms that could share its text two ways leave it unaligned; one way, it is placed', () => {
    const forms = [{ id: A, form: 'Zan' }, { id: A, form: 'Zand' }, { id: B, form: 'dVo' }, { id: B, form: 'Vo' }];
    assert.equal(at('ZandVo', placeQuestion('ZandVo', `[PERSON_${A}][PERSON_${B}]`, { forms, tier3: [], namespace: NS })), AMBIGUOUS);
    assert.deepEqual(at('Zand Vo', placeQuestion('Zand Vo', `[PERSON_${A}] [PERSON_${B}]`, { forms, tier3: [], namespace: NS })), [['Zand', `[PERSON_${A}]`], ['Vo', `[PERSON_${B}]`]]);
});

test('a card\'s stretch ends with the four digits its tag carries, so a card never takes in what the read lost to place a tag after it', () => {
    const d = surfaces({ forms: [{ id: A, form: 'Quorvel' }], occurrences: [{ id: A, place: 0 }] });
    const lost = 'Card 4111 1111 1111 1234 Quorvel Quorvel';
    assert.equal(at(lost, placePage(lost, [`Card [CARD_*1234] [PERSON_${A}]`], d)), 'the read does not rebuild the clear text');
    const whole = 'Card 4111 1111 1111 1234 Quorvel';
    assert.deepEqual(at(whole, placePage(whole, [`Card [CARD_*1234] [PERSON_${A}]`], d)), [['4111 1111 1111 1234', '[CARD_*1234]'], ['Quorvel', `[PERSON_${A}]`]]);
});

test('a redaction\'s or a card\'s stretch may vary where no tag of an identity moves with it: placed, each on its shortest', () => {
    const d = surfaces({ forms: [{ id: A, form: 'Dana' }], occurrences: [{ id: A, place: 0 }] });
    const clear = 'Dana keeps 12 34 5678 here.';
    assert.deepEqual(at(clear, placePage(clear, [`[PERSON_${A}] keeps [REDACTED] [CARD_*5678] here.`], d)),
        [['Dana', `[PERSON_${A}]`], ['1', '[REDACTED]'], ['2 34 5678', '[CARD_*5678]']]);
});

test('a page of 20,000 units with ten redactions is decided within a second, placed, and so is its twin a repeated name leaves unaligned', () => {
    const names = Array.from({ length: 40 }, (_, i) => ({ id: i.toString(16).padStart(16, '0'), form: `Name${i}` }));
    let clear = '';
    const masked: string[] = [];
    const occurrences: Array<{ id: string; place: number }> = [];
    for (let i = 0; clear.length < 19_900; i++) {
        const n = names[i % names.length]!;
        const secret = i % 40 === 7 && masked.filter((m) => m.includes('[REDACTED]')).length < 10;
        clear += `${n.form} wrote the minutes of sitting ${i}${secret ? ` under seal ${i}x` : ''}. `;
        masked.push(`[PERSON_${n.id}] wrote the minutes of sitting ${i}${secret ? ' under seal [REDACTED]' : ''}.`);
        occurrences.push({ id: n.id, place: 0 });
    }
    const d = surfaces({ forms: names, occurrences });
    assert.ok(clear.length > 19_800 && clear.length <= 20_000 && masked.filter((m) => m.includes('[REDACTED]')).length === 10);
    let t0 = performance.now();
    const p = placePage(clear, masked, d);
    const placedMs = performance.now() - t0;
    assert.ok('placed' in p && p.placed.length === masked.length + 10, JSON.stringify('unaligned' in p ? p : p.placed.length));
    assert.ok(placedMs < 1000, `${placedMs} ms`);
    // The same page, a name written twice between two redactions at its end: the name could be either, so the page is unaligned.
    const twin = `${clear}x Name1 Name1 y`;
    t0 = performance.now();
    const more = surfaces({ forms: names, occurrences: [...occurrences, { id: names[1]!.id, place: 0 }] });
    assert.equal(at(twin, placePage(twin, [...masked, `[REDACTED][PERSON_${names[1]!.id}][REDACTED]`], more)), AMBIGUOUS);
    assert.ok(performance.now() - t0 < 1000);
});

test('a page of 20,000 units whose names are held past their cap is decided within a second: every name so held, one before a run of white space, placed; one between two runs after a redaction of one letter, unaligned', () => {
    const long = 'Dana Whitfield-Arbuthnot-Montgomery-Llewellyn-Fairweather-Ashcombe';
    const timed = (clear: string, masked: readonly string[], d: Surfaces) => {
        const t0 = performance.now();
        const p = placePage(clear, masked, d);
        const ms = performance.now() - t0;
        assert.ok(ms < 1000, `${ms} ms`);
        return p;
    };
    const names = Array.from({ length: 40 }, (_, i) => ({ id: i.toString(16).padStart(16, '0'), form: `Name${i} ${'Q'.repeat(60)}` }));
    let dense = '';
    const masked: string[] = [];
    const occurrences: Array<{ id: string; place: number }> = [];
    for (let i = 0; dense.length < 19_900; i++) {
        dense += `${names[i % names.length]!.form} wrote ${i}. `;
        masked.push(`[PERSON_${names[i % names.length]!.id}] wrote ${i}.`);
        occurrences.push({ id: names[i % names.length]!.id, place: 0 });
    }
    const p = timed(dense, masked, surfaces({ forms: names.map((n) => ({ ...n, form: null })), occurrences }));
    assert.ok('placed' in p && p.placed.length === masked.length && p.placed.every((x) => x.pastCap === true));
    const one = surfaces({ forms: [{ id: A, form: null }], occurrences: [{ id: A, place: 0 }] });
    const after = `Paid ${long}${'\n'.repeat(19_900 - long.length)}paid.`;
    assert.deepEqual(at(after, timed(after, [`Paid [PERSON_${A}] paid.`], one)), [[long, `[PERSON_${A}]`]]);
    const half = '\n'.repeat(9_900 - long.length);
    const between = `Paid x${half}${long}${half}paid.`;
    assert.equal(at(between, timed(between, [`Paid [REDACTED] [PERSON_${A}] paid.`], one)), PAST_CAP_AMBIGUOUS);
});

test('each tag carries the coreference\'s mark and the type its reading detected there, as its occurrence holds them; a value\'s and a question\'s tag no type', () => {
    const clear = '  Dana Whitfield met\n\n  Whitfield at noon, dana@whitfield.example, for 40 pounds.';
    const d = surfaces({
        forms: [{ id: A, form: 'Dana Whitfield' }, { id: A, form: 'Whitfield' }, { id: B, form: 'dana@whitfield.example' }],
        occurrences: [{ id: A, place: 0, detected: 'PERSON' }, { id: A, place: 1, linked: true, detected: 'LOCATION' }, { id: B, place: 0, detected: null }],
        tier3: [{ type: 'AMOUNT', counter: 1, value: '40 pounds' }],
    });
    const p = placePage(clear, [`[PERSON_${A}] met`, `[PERSON_${A}] at noon, [EMAIL_${B}], for [AMOUNT_${NS}_1].`], d);
    assert.ok('placed' in p);
    assert.deepEqual(p.placed.map((x) => [clear.slice(x.start, x.end), x.linked, x.detected]),
        [['Dana Whitfield', false, 'PERSON'], ['Whitfield', true, 'LOCATION'], ['dana@whitfield.example', false, null], ['40 pounds', null, null]]);
    const q = placeQuestion('Did Dana meet?', `Did [PERSON_${A}] meet?`, { forms: [{ id: A, form: 'Dana' }], tier3: [], namespace: NS });
    assert.ok('placed' in q);
    assert.deepEqual(q.placed.map((x) => [x.linked, x.detected]), [[null, null]]);
});
