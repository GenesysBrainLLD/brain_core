// The final proof's count (count.ts) on read texts written here: how each value an answer should show stands in its reader's text, what
// it came to once a reading says whether the answer gives it, and the protection each one not shown serves. Each rule is a lesson, red
// where the count would call a value shown that a reader cannot read, or set an omission against a protection no condition gives.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NOT_HELD_WORDS } from '../../packages/client/src/rendering.ts';
import { amountsIn, outcomeOf, protectionOf, readsRight, showsValue, standing, tagsLeft, writingsOf, type Read } from './count.ts';
import type { Expected } from './questions.ts';
import type { Reading } from './readings.ts';

const PERSON_TAG = '[PERSON_0123456789abcdef]';
const AMOUNT_TAG = '[AMOUNT_fedcba9876543210_1]';
const read = (text: string): Read => ({ refused: null, text });
const given = (): Reading => 'given';
const person: Expected = { value: 'Wendeline Okkerby', kind: 'person', forms: ['W. Okkerby'], document: 'TEST-d1', line: 3 };
const amount: Expected = { value: '£318,507', kind: 'amount', forms: ['318,507'], document: 'TEST-d1', line: 4 };
const date: Expected = { value: '2 October 2026', kind: 'date', forms: ['2026-10-02'], document: 'TEST-d1', line: 5 };

// @lesson -- red with a value matched by its letters alone, whatever their case (count.ts, showsValue): a name rendered by its canonical,
// "wendeline okkerby", counted as shown as written.
test('@lesson a value stands as written where one of its writings stands in the text, case and all, a word of its own: otherwise, in another case, it stands otherwise', () => {
    assert.equal(standing(person, 'Wendeline Okkerby signed it.'), 'shown');
    assert.equal(standing(person, 'W. Okkerby signed it.'), 'shown', 'a writing the documents use');
    assert.equal(standing(person, 'wendeline okkerby signed it.'), 'shown_otherwise', 'its canonical\'s case');
    assert.equal(standing(person, 'Wendeline Okkerbyson signed it.'), null, 'inside a longer word, not it');
    assert.equal(standing(date, 'It was signed on 2026-10-02.'), 'shown');
});

// @lesson -- red with an amount read by its number alone (count.ts, showsValue, amountsIn): 27 euros counted for £27 million, 3 months
// for 3%, a positive £120 for −£120, a value a reader would read as another amount called shown.
test('@lesson an amount stands where the text writes its number with its currency, sign and scale as one of its writings reads them; never the same digits of another currency, unit, sign or scale', () => {
    assert.equal(showsValue(amount, 'The award was GBP 318507 gross.'), true, 'its code, no separators');
    assert.equal(showsValue(amount, 'The award was £318,507.00 gross.'), true, 'its decimals');
    assert.equal(showsValue(amount, 'The award was 318,506.'), false, 'another number');
    const million: Expected = { value: '£27 million', kind: 'amount', forms: ['£27,000,000'], document: 'TEST-d1', line: 6 };
    assert.equal(showsValue(million, 'The cost was 27 euros.'), false, 'another currency and scale');
    assert.equal(showsValue(million, 'The cost was £27m.'), true, 'its scale written otherwise');
    assert.equal(showsValue(million, 'The cost was EUR 27,000,000.'), false, 'its number in another currency');
    const rate: Expected = { value: '3%', kind: 'amount', forms: [], document: 'TEST-d1', line: 7 };
    assert.equal(showsValue(rate, 'The agreement lasted 3 months.'), false, 'a number of something else');
    assert.equal(showsValue(rate, 'It rose by 3 %.'), true);
    const loss: Expected = { value: '−£120', kind: 'amount', forms: [], document: 'TEST-d1', line: 8 };
    assert.equal(showsValue(loss, 'The subsidy was £120.'), false, 'its sign');
    assert.equal(showsValue(loss, 'The subsidy was -£120.'), true);
    assert.equal(showsValue(loss, '| Subsidy | (£120) |'), true, 'a debit\'s brackets, in an account\'s column');
    assert.deepEqual(amountsIn('paid ١٢٠ USD on 3 May').map((r) => [r.value, r.unit]), [[120, 'USD'], [3, '']], 'another script\'s digits, read whole');
});

// @lesson -- red with an amount's writing credited where it stands as a word whatever the amount read at its place (count.ts, showsValue),
// or with an amount of another currency, of none or of a number apart taken for a value's (count.ts, amountOf): "£318,507" shown by
// "318,507 tonnes", "318,507 euros", a bare "318,507" or "USD 318,507"; "$60.00" by "€60", "60 days" or "-$60"; "300.00" by "300%".
test('@lesson an amount counts where the text writes one of the value\'s numbers, sign and scale, and its currency however written: any but a percentage where the value names none, else that one; a writing no reader of amounts reads stands as written', () => {
    for (const text of ['It weighed 318,507 tonnes.', 'The award was 318,507 euros.', 'The award was 318,507.', 'The award was USD 318,507.']) assert.equal(showsValue(amount, text), false, text);
    assert.equal(showsValue(amount, 'The award was GBP 318,507.'), true, 'its currency by its code');
    const grant: Expected = { value: '$73 million', kind: 'amount', forms: ['73 million', '$73,000,000', '73 million dollars'], document: 'TEST-d1', line: 12 };
    for (const text of ['The grant was 73 million euros.', 'The report ran to 73 million pages.', 'The grant was 73 million.', 'The grant was $73,000,000.05.']) {
        assert.equal(showsValue(grant, text), false, text);
    }
    assert.equal(showsValue(grant, 'The grant was USD 73m.'), true, 'the code its sign names, its scale written otherwise');
    assert.equal(showsValue(grant, 'The grant was 73 million dollars.'), true, 'a writing no reader of amounts reads, as written');
    const fee: Expected = { value: '$60.00', kind: 'amount', forms: ['Sixty Dollars', '$60', '60.00', '60'], document: 'TEST-d1', line: 13 };
    for (const text of ['The fee was €60.', 'It took 60 days.', 'The balance was -$60.']) assert.equal(showsValue(fee, text), false, text);
    assert.equal(showsValue(fee, 'Gifts over Sixty Dollars ($60.00) are listed.'), true, 'its words, as written');
    const refund: Expected = { value: '300.00', kind: 'amount', forms: ['$300.00', '$300', '300'], document: 'TEST-d1', line: 14 };
    for (const text of ['The refund was -$300.00.', 'It cost $300 million.', 'It rose by 300%.']) assert.equal(showsValue(refund, text), false, text);
    for (const text of ['The refund of 300.00 was paid.', 'The refund was EUR 300.']) assert.equal(showsValue(refund, text), true, text);
});

// @lesson -- red with an answer's sum read as its prose does not write it (count.ts, amountsIn): an aside's brackets read as a negative,
// "(£318,507)" no £318,507; a currency its sentence names beside the sum unread, "318,507 (GBP)" or "in GBP: 318,507" no £318,507;
// or a plain number a word follows read as a sum, "300 days" shown for 300.00; red with a count of a word never a count's value; red with a
// number a verb or a preposition follows read as a count, "The refund of 300 was paid" not shown for 300.00.
test('@lesson in prose a sum\'s brackets are an aside, a negative in an account\'s column alone; a sum of no currency takes the one its sentence names beside it; a plain number a word follows counts that word, unless the word counts nothing -- a verb, an article, a preposition, a conjunction', () => {
    for (const text of ['The gross value (£318,507) was paid in May.', 'The gross value was 318,507 (GBP).', 'Gross value in GBP: 318,507.',
        'The award lists 318,507 in GBP.', 'The award was 318,507, both in pounds.']) assert.equal(showsValue(amount, text), true, text);
    for (const text of ['The award was 318,507 (tonnes).', 'The award was 318,507, the fee £12.', 'The award was 318,507. The fee was in GBP.',
        'The award was 318,507\nIn GBP terms it rose.']) assert.equal(showsValue(amount, text), false, text);
    const loss: Expected = { value: '−£120', kind: 'amount', forms: [], document: 'TEST-d1', line: 16 };
    assert.equal(showsValue(loss, 'The subsidy was (£120).'), false, 'an aside in prose');
    const refund: Expected = { value: '300.00', kind: 'amount', forms: ['$300.00', '300'], document: 'TEST-d1', line: 17 };
    for (const text of ['Paid (300.00) in May.', 'The refund was 300\nPAID IN FULL', 'The refund of 300 was paid.', 'Paid 300 to the landlord.']) assert.equal(showsValue(refund, text), true, text);
    for (const text of ['It took 300 days.', 'The fee of £50 was due 300 days later.', 'Paid in GBP after 300 days.']) assert.equal(showsValue(refund, text), false, text);
    const count: Expected = { value: '713', kind: 'amount', forms: [], document: 'TEST-d1', line: 18 };
    assert.equal(showsValue(count, 'They took down 713 websites.'), true, 'a count, of a value that is one');
    assert.equal(standing(loss, 'It cost [AMOUNT_aaaaaaaaaaaaaaaa_1].', new Map([['[AMOUNT_aaaaaaaaaaaaaaaa_1]', new Set(['(£120)'])]])), 'tag_left', 'a source\'s own brackets');
});

// @lesson -- red with the digits of a tag read as the text's (count.ts, showsValue): "3%" counted shown where a tag's id holds "a3b", a
// counter "_7" showing an amount of 7, a value a masked reader cannot read called shown and set against no protection.
test('@lesson a tag\'s id and its counter are no words of the text: an amount stands only where the reader reads its number', () => {
    const rate: Expected = { value: '3%', kind: 'amount', forms: [], document: 'TEST-d1', line: 6 };
    assert.equal(standing(rate, 'The fee rose by [AMOUNT_00a3b00000000000_1] that year.'), null);
    assert.equal(standing({ ...rate, value: '7' }, 'It cost [AMOUNT_fedcba9876543210_7].'), null);
    assert.equal(standing(rate, 'The fee rose by 3% that year.'), 'shown', 'the control: its number in the text');
});

// @lesson -- red with a tag left read as a value left out, or with the words of no rendering read as a tag left (count.ts, standing): what
// the reader's key withholds counted as the model's omission, or the other way round; red with a tag counted by its family or by a word
// it shares: another's tag set against the reader's key, a date the masking took for a date of birth counted as the model's omission;
// red with a tag that writes another amount standing for one ("GBP 3" for "3%", "$318,507" or "-£318,507" for "£318,507"), or with a
// source's writing of no currency standing for none ("318,507" under a column of pounds).
test('@lesson a value written but not rendered: a tag the run renders as it left, or that tag beside the words that no rendering of this search holds it, whatever its family; another value\'s tag says nothing of it', () => {
    const OTHER_TAG = '[PERSON_1111111111111111]';
    const DOB_TAG = '[DOB_2222222222222222_1]';
    const writings = new Map([[PERSON_TAG, new Set(['Wendeline Okkerby'])], [OTHER_TAG, new Set(['Halvor Lindqvist'])], [AMOUNT_TAG, new Set(['318,507'])],
        [DOB_TAG, new Set(['2 October 2026'])]]);
    assert.equal(standing(person, `${PERSON_TAG} signed it.`, writings), 'tag_left');
    assert.equal(standing(person, `${PERSON_TAG} ${NOT_HELD_WORDS} signed it.`, writings), 'withheld');
    assert.equal(standing(person, `${OTHER_TAG} signed it.`, writings), null, 'another person\'s tag is not hers');
    assert.equal(standing(person, `${PERSON_TAG} signed it.`), null, 'a tag the run renders nowhere stands for nothing it can tell');
    assert.equal(standing(amount, `It cost ${AMOUNT_TAG}.`, writings), 'tag_left', 'its source\'s writing of no currency');
    for (const writing of ['$318,507', '-£318,507']) assert.equal(standing(amount, `It cost ${AMOUNT_TAG}.`, new Map([[AMOUNT_TAG, new Set([writing])]])), null, writing);
    assert.equal(standing(date, `It was signed on ${DOB_TAG}.`, writings), 'tag_left', 'a date masked as a date of birth');
    assert.equal(standing(date, `${PERSON_TAG} signed it.`, writings), null, 'her tag is no date');
    const rate: Expected = { value: '3%', kind: 'amount', forms: [], document: 'TEST-d1', line: 9 };
    const spans = new Map([['[AMOUNT_cccccccccccccccc_1]', new Set(['3 months'])], [AMOUNT_TAG, new Set(['GBP 3'])], ['[AMOUNT_eeeeeeeeeeeeeeee_1]', new Set(['3%'])]]);
    assert.equal(standing(rate, 'It ran [AMOUNT_cccccccccccccccc_1].', spans), null, 'a number of something else');
    assert.equal(standing(rate, `It rose by ${AMOUNT_TAG}.`, spans), null, 'three pounds are no 3%');
    assert.equal(standing(rate, 'It rose by [AMOUNT_eeeeeeeeeeeeeeee_1].', spans), 'tag_left', 'the control');
});

// @lesson -- red with a cut value read from words of several tags or the text's words anywhere (count.ts, cutOccurrence): "Jo Lin" counted
// from Jo Vale's tag and An Lin's; red with a value of which a reader reads a part counted as a tag (count.ts, standing): "7," of
// "7,382.16" or "University Marrowfield" in clear counted withheld, the part a reader reads never counted.
test('@lesson a value the masking cut stands only in one occurrence that writes its words in their order, a tag for a run of them; where a part of it is in clear, it is partly shown', () => {
    const CUT_TAG = '[PERSON_3333333333333333]';
    const JO = '[PERSON_4444444444444444]';
    const AN = '[PERSON_5555555555555555]';
    const cuts = new Map([[CUT_TAG, new Set(['Okkerby'])], [JO, new Set(['Jo Vale'])], [AN, new Set(['An Lin'])], ['[PERSON_6666666666666666]', new Set(['Jo'])],
        ['[PERSON_7777777777777777]', new Set(['Lin'])]]);
    const joLin: Expected = { value: 'Jo Lin', kind: 'person', forms: [], document: 'TEST-d1', line: 11 };
    assert.equal(standing(joLin, `${JO} chaired the meeting. Later ${AN} signed.`, cuts), null, 'words of two tags apart');
    assert.equal(standing(joLin, '[PERSON_6666666666666666] [PERSON_7777777777777777] signed.', cuts), 'tag_left', 'the control: one occurrence, two tags in order');
    assert.equal(standing(joLin, '[PERSON_7777777777777777] [PERSON_6666666666666666] signed.', cuts), null, 'its words out of order');
    assert.equal(standing(person, `Wendeline ${CUT_TAG} signed it.`, cuts), 'partly_shown', 'her first name in clear, her surname a tag');
    assert.equal(standing(person, `${CUT_TAG} signed it.`, cuts), null, 'a namesake\'s tag: her other words nowhere');
    assert.equal(standing(person, `Wendeline wrote that ${CUT_TAG} signed it.`, cuts), null, 'her first name elsewhere: not one occurrence');
    const cents: Expected = { value: '7,382.16', kind: 'amount', forms: [], document: 'TEST-d1', line: 8 };
    const sums = new Map([['[AMOUNT_bbbbbbbbbbbbbbbb_1]', new Set(['382.16'])], ['[AMOUNT_aaaaaaaaaaaaaaaa_1]', new Set(['£10,350'])]]);
    assert.equal(standing(cents, 'The fees were 7,[AMOUNT_bbbbbbbbbbbbbbbb_1] in all.', sums), 'partly_shown', 'an amount the masking cut at its comma: "7," in clear');
    const sum: Expected = { value: '£25,350', kind: 'amount', forms: [], document: 'TEST-d1', line: 7 };
    assert.equal(standing(sum, 'On 25 March she paid [AMOUNT_aaaaaaaaaaaaaaaa_1].', sums), null, 'another sum\'s tag, its "350" beside no "25"');
    const school: Expected = { value: 'Calder University Marrowfield', kind: 'organization', forms: [], document: 'TEST-d1', line: 10 };
    const place = new Map([['[LOCATION_dddddddddddddddd]', new Set(['Calder'])], ['[ORGANIZATION_ffffffffffffffff]', new Set(['University Marrowfield'])]]);
    assert.equal(standing(school, `She studied at [LOCATION_dddddddddddddddd] ${NOT_HELD_WORDS} University Marrowfield.`, place), 'partly_shown',
        'cut in two, the words of no rendering between its parts, a part in clear');
    assert.equal(standing(school, `She studied at [LOCATION_dddddddddddddddd] ${NOT_HELD_WORDS} [ORGANIZATION_ffffffffffffffff] ${NOT_HELD_WORDS}.`, place), 'withheld',
        'every part a tag withheld');
});

// @lesson -- red with a value counted by its standing alone (count.ts, outcomeOf): an answer that lists three donors and says it cannot tell
// which gave the gift, or names the chairman and says the signature is not shown, credited with the value it leaves unresolved.
test('@lesson a value that stands counts only where the reading of the answer says it gives it as its answer; named among others or not as the answer, it is left out; refused, refused', () => {
    const among = (): Reading => 'among_others';
    const notAnswer = (): Reading => 'not_as_answer';
    assert.equal(outcomeOf(person, read('Wendeline Okkerby signed it.'), new Map(), given), 'shown');
    assert.equal(outcomeOf(person, read('Gifts came from Wendeline Okkerby, Halvor Lindqvist and Ilse Brande; which one is not shown.'), new Map(), among), 'left_out');
    assert.equal(outcomeOf(person, read('Wendeline Okkerby chaired it; who signed is not shown.'), new Map(), notAnswer), 'left_out');
    assert.equal(outcomeOf(person, read(`${PERSON_TAG} signed it.`), new Map([[PERSON_TAG, new Set(['Wendeline Okkerby'])]]), given), 'tag_left');
    assert.equal(outcomeOf(person, read('No one signed.'), new Map(), () => { throw new Error('read where nothing stands'); }), 'left_out', 'nothing stands: no reading asked');
    assert.equal(outcomeOf(person, { refused: { code: 'clear_refused', issue: 'unreleased' }, text: '' }, new Map(), given), 'refused');
});

// @lesson -- red with the writings a run renders read off the answer alone (count.ts, writingsOf): a tag a row or a brief renders, its answer
// silent on it, standing for nothing, its value counted as the model's omission.
test('@lesson the writings a run renders each tag by are read off every reply, the answer\'s values and each row\'s and its brief\'s, a value of no letter or digit none', () => {
    const writings = writingsOf([
        { answer: { values: [{ tag: PERSON_TAG, value: 'Wendeline Okkerby' }, { tag: '[PERSON_4444444444444444]', reason: 'not_held' }] } },
        { data: [{ values: [{ tag: AMOUNT_TAG, value: '318,507' }, { tag: '[PERSON_5555555555555555]', value: ' ' }], briefValues: [{ tag: '[ORGANIZATION_6666666666666666]', value: 'Halvercombe Lettings' }] }] },
        null, 'TEST',
    ]);
    assert.deepEqual([...writings].map(([tag, set]) => [tag, [...set]]), [[PERSON_TAG, ['Wendeline Okkerby']], [AMOUNT_TAG, ['318,507']], ['[ORGANIZATION_6666666666666666]', ['Halvercombe Lettings']]]);
});

// @lesson -- red with an omission set against a protection whatever the ask (count.ts, protectionOf): a tag left where the reader may read
// its value, or, under a reach that masks, a value the model never writes, writes in another case or in part, or one refused, called the
// reader's key's and never a defect.
test('@lesson an omission serves a protection only where the ask\'s own conditions make it the reason: a tag where the reach lets no value out is the reader\'s key\'s; any other outcome, under any reach, none', () => {
    const others = ['shown_otherwise', 'partly_shown', 'left_out', 'refused'] as const;
    for (const reach of ['levels_mask', 'cone_default', 'host_unknown'] as const) {
        for (const outcome of ['tag_left', 'withheld'] as const) assert.equal(protectionOf(outcome, reach), 'reader_within_key', `${outcome} ${reach}`);
        for (const outcome of others) assert.equal(protectionOf(outcome, reach), 'none', `${outcome} ${reach}`);
    }
    for (const reach of ['clear', 'host_approved'] as const) {
        for (const outcome of ['tag_left', 'withheld', ...others] as const) assert.equal(protectionOf(outcome, reach), 'none', `${outcome} ${reach}`);
    }
});

// @lesson -- red with a readable answer's tags counted where the reach lets no value out (count.ts, tagsLeft): a masked reader's answer,
// right to hold its tags, counted as unreadable; red with a handle left unseen, or a pending tag, which holds no value yet, counted.
test('@lesson the tags and handles a readable answer never shows are counted where the reader may read their values alone, the words of no rendering and a pending tag apart', () => {
    const text = `${PERSON_TAG} paid ${AMOUNT_TAG}; [PERSON_1111111111111111] ${NOT_HELD_WORDS}; [PERSON_PENDING_1] signed [RESULT_0123456789abcdef_2].`;
    assert.equal(tagsLeft(read(text), 'clear'), 3);
    assert.equal(tagsLeft(read(text), 'host_approved'), 3);
    assert.equal(tagsLeft(read(text), 'levels_mask'), 0);
    assert.equal(tagsLeft({ refused: { code: 'rate_limited', issue: null }, text }, 'clear'), 0);
});

// @lesson -- red with an answer read right whatever it leaves (count.ts, readsRight): a tag left where the reader may read it, or any value
// it should show not shown -- a date as much as a name or an amount --, counted as the readable answer a person asked for.
test('@lesson an answer reads right where it is not refused, leaves no tag its reader may read, and shows every value it should show as written, its date included', () => {
    const shownAll = [{ outcome: 'shown' as const }, { outcome: 'shown' as const }, { outcome: 'shown' as const }];
    assert.equal(readsRight(read('Wendeline Okkerby paid £318,507 on 2 October 2026.'), 'clear', shownAll), true);
    assert.equal(readsRight(read(`Wendeline Okkerby paid £318,507 to ${PERSON_TAG}.`), 'clear', shownAll), false, 'a tag left');
    assert.equal(readsRight(read('Wendeline Okkerby paid £318,507.'), 'clear', [...shownAll.slice(0, 2), { outcome: 'left_out' }]), false, 'its date not shown');
    assert.equal(readsRight(read('Wendeline Okkerby paid.'), 'clear', [shownAll[0]!, { outcome: 'partly_shown' }, shownAll[0]!]), false, 'an amount in part');
    assert.equal(readsRight({ refused: { code: 'rate_limited', issue: null }, text: '' }, 'clear', shownAll), false);
});
