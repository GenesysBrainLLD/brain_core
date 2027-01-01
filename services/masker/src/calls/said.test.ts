// A fact is its speaker's only where it rests on her words alone (said.ts): each condition of the rule, its words read in clear as the
// runtime segments them, in English and in scripts written without spaces. Invented names and values only.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { oneWriting } from '../../../../packages/gbtag/src/index.ts';
import { heldWords, restsOnSaid, spokenWords, wordsOf, type Spoken } from './said.ts';

const PERSON = '[PERSON_0123456789abcdef]';
const AMOUNT = '[AMOUNT_aaaaaaaaaaaaaaaa_1]';
const HELD = heldWords({ forms: [{ id: '0123456789abcdef', form: 'Marlen' }, { id: '0123456789abcdef', form: 'Marlen Corvin' }], values: [{ tag: AMOUNT, value: '127.48 EUR' }] });
const NONE = heldWords({ forms: [], values: [] });
const spoken = (current: string, turns: readonly string[] = [], offers: readonly string[] = [], held = HELD) => spokenWords({ current, turns, offers } satisfies Spoken, held);
const rests = (fact: string, said: readonly string[], on: ReturnType<typeof spoken>, held = HELD) => restsOnSaid(fact, said, on, held);

test('@lesson a word is what the runtime segments as one, in NFC and lower case; a held tag read as its longest form or its value, any other tag one word, a name\'s the same one under each of its types', () => {
    assert.deepEqual(wordsOf(`${PERSON} owes ${AMOUNT} for the KILN.`, HELD), ['marlen', 'corvin', 'owes', '127.48', 'eur', 'for', 'the', 'kiln']);
    assert.deepEqual(wordsOf(`${PERSON} owes ${AMOUNT}.`, NONE), [oneWriting(PERSON), 'owes', AMOUNT], 'a tag the request holds no clear of is one word');
    assert.deepEqual(wordsOf(PERSON.replace('PERSON', 'LOCATION'), NONE), wordsOf(PERSON, NONE));
    assert.deepEqual(wordsOf('Ｆｏｕｒｔｅｅｎ', NONE), ['ｆｏｕｒｔｅｅｎ'], 'a wide letter its own: no compatibility folding, which would read an exponent as a digit');
    assert.deepEqual(wordsOf('我住在北京。', NONE), ['我', '住在', '北京'], 'a script written without spaces segmented by the runtime');
});

// @lesson -- red with a value read in parts or folded (said.ts, wordsOf): a sign, a percent, a date's order, a time's or an exponent changed
// while every digit stays hers; or a sentence's punctuation, a quotation mark or a bracket beside a value read as part of it.
test('@lesson a value is one word whole, its digits with every sign written against them or set apart by spaces alone, its groups of three digits with it: a fact that drops, changes or moves a sign, a percent, a currency, a group, a date\'s or a time\'s parts, or reads an exponent as a digit, is not hers; a sentence\'s punctuation, a quotation mark or a bracket beside it parts nothing', () => {
    const changed = [
        ['It was -18 degrees outside.', 'It was 18 degrees outside.'], ['A glaze of 40% silica.', 'A glaze of 40 silica.'],
        ['Delivered on 03/04/2026.', 'Delivered on 04/03/2026.'], ['The kiln opens at 10:30.', 'The kiln opens at 30:10.'],
        ['A tank of 10\u2076 litres.', 'A tank of 106 litres.'], ['A room of 3\u00b2 metres.', 'A room of 32 metres.'],
        ['A glaze of 40 % silica.', 'A glaze of 40 silica.'], ['Il forno costa \u20ac 1.500.', 'Il forno costa $ 1.500.'], ['It costs 1 500 \u20ac.', 'It costs 500 \u20ac.'],
        ['It was \u2212 18 outside.', 'It was 18 outside.'], ['The dose is < 5 mg a day.', 'The dose is 5 mg a day.'], ['18 000 \u20ac and 500 \u20ac.', '500 000 \u20ac.'],
    ] as const;
    for (const [hers, fact] of changed) {
        const on = spoken(hers);
        assert.equal(rests(fact, [hers], on), false, fact);
        assert.equal(rests(hers, [hers], on), true, `the control: ${hers}`);
    }
    assert.deepEqual(wordsOf('\u201cOn 03/04/2026,\u201d (at 10:30) she paid $9,100.00.', NONE), ['on', '03/04/2026', 'at', '10:30', 'she', 'paid', '$9,100.00']);
    assert.deepEqual(wordsOf('A co-operative wharf.', NONE), ['a', 'co', 'operative', 'wharf'], 'a sign between letters, no value: the words the runtime reads');
    assert.deepEqual(['\u201c40%\u201d silica', '(40%) silica', 'Bay No.5', '40\u00a0% silica'].map((text) => wordsOf(text, NONE)),
        [['40%', 'silica'], ['40%', 'silica'], ['bay', 'no', '5'], ['40%', 'silica']], 'a quotation mark or a bracket against a digit, a point before one, a space of any width');
    assert.deepEqual(['40, % silica', '\u201c40\u201d % silica'].map((text) => wordsOf(text, NONE)), [['40', 'silica'], ['40', 'silica']],
        'a sign parted from its value by more than spaces, no part of it');
    assert.deepEqual(wordsOf('\u8bf7\u8bb0\u4f4f\uff0c\u6211\u67093\u4e2a\u5b69\u5b50\u3002', NONE), ['\u8bf7', '\u8bb0\u4f4f', '\u6211\u67093\u4e2a\u5b69\u5b50'], 'a run written against a digit, in a script without spaces, one word');
});

test('@lesson a fact of her words alone is hers: every word of it in the runs it names, each run standing word by word in her turn, punctuation and case aside', () => {
    const on = spoken(`Please remember: ${PERSON} owes ${AMOUNT} for the kiln.`);
    assert.equal(rests(`${PERSON} owes ${AMOUNT} for the kiln.`, [`${PERSON} owes ${AMOUNT} for the kiln`], on), true);
    assert.equal(rests(`For the kiln, ${PERSON} owes ${AMOUNT}`, [`${PERSON} OWES ${AMOUNT} for the kiln.`], on), true, 'order and case aside: her words');
    assert.equal(rests('我住在北京', ['我住在北京'], spoken('请记住，我住在北京。')), true);
});

test('@lesson a fact that adds a word is not hers: a sum the model works out, a number written in words, a name, a value, a word of its own', () => {
    const on = spoken('What is six plus eight?');
    assert.equal(rests('The sum is fourteen.', ['What is six plus eight?'], on), false, 'a conclusion in words');
    assert.equal(rests('Six plus eight is 14.', ['six plus eight'], on), false, 'a number in digits');
    assert.equal(rests('Six plus eight is fourteen.', ['six plus eight is fourteen'], on), false, 'a run she never said');
    const owes = spoken(`${PERSON} owes money for the kiln.`);
    assert.equal(rests(`${PERSON} owes ${AMOUNT} for the kiln.`, [`${PERSON} owes`, 'for the kiln'], owes), false, 'a value she did not say');
    assert.equal(rests('Ilse owes money for the kiln.', ['owes money for the kiln'], owes), false, 'a name she did not say');
    assert.equal(rests('Marlen owes money for the kiln.', [`${PERSON} owes money for the kiln`], owes), true, 'the control: her name as she said it');
});

test('@lesson a fact names her words or is none of hers: no run, an empty run, a run of no word or none of hers', () => {
    const on = spoken('I grow herbs on the balcony.');
    assert.equal(rests('I grow herbs.', [], on), false, 'no run named');
    assert.equal(rests('I grow herbs.', ['I grow herbs', ''], on), false, 'an empty run');
    assert.equal(rests('I grow herbs.', ['I grow herbs', '...'], on), false, 'a run of no word');
    assert.equal(rests('I grow herbs.', ['I grow roses'], on), false, 'a run not hers');
    assert.equal(rests('...', ['I grow herbs'], on), false, 'a fact of no word');
    assert.equal(rests('I grow herbs.', ['I grow herbs'], on), true, 'the control');
    assert.equal(rests('I grow herbs.', ['grow herbs on', 'I'], on), true, 'two runs');
    assert.equal(rests('herbs grow', ['herbs grow'], on), false, 'a run stands in order, word by word');
});

test('@lesson her earlier turns are hers too; an offer of the reply she answers is hers only beside a run of the turn she says now', () => {
    const earlier = spoken('Remember that.', ['I moved to Tallinn in March.']);
    assert.equal(rests('I moved to Tallinn in March.', ['I moved to Tallinn in March'], earlier), true, 'an earlier turn of hers');
    const offer = 'The sum is fourteen.';
    const adopted = spoken('Yes, keep that.', ['What is six plus eight?'], [offer]);
    assert.equal(rests(offer, [offer, 'Yes, keep that'], adopted), true, 'adopted by her word now');
    assert.equal(rests(offer, [offer], adopted), false, 'an offer alone is not hers');
    assert.equal(rests(offer, [offer, 'What is six plus eight?'], adopted), false, 'an earlier turn adopts nothing: her turn now must');
    assert.equal(rests(offer, [offer, 'Yes, keep that'], spoken('Yes, keep that.', ['What is six plus eight?'], [])), false, 'no offer, no adoption');
});
