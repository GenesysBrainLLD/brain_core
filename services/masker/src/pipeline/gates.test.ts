import { test } from 'node:test';
import assert from 'node:assert/strict';
import { failedGate, type GateName, gateNames } from './gates.ts';
import type { Candidate } from './candidate.ts';

const c = (cp: number) => String.fromCodePoint(cp);
/** A text's ASCII letters in circled letters: one code point each, a symbol to Unicode, a letter to NFKC. */
const circled = (s: string) => [...s].map((ch) => (/[A-Z]/.test(ch) ? c(0x24b6 + ch.charCodeAt(0) - 65) : /[a-z]/.test(ch) ? c(0x24d0 + ch.charCodeAt(0) - 97) : ch)).join('');

const at = (text: string, surface: string, from = 0) => {
    const start = text.indexOf(surface, from);
    assert.ok(start >= 0, surface);
    return { start, end: start + surface.length };
};

test('a span cut through a word is dropped: the sub-word gate', () => {
    const text = 'Please contact Alice today';
    assert.equal(failedGate(text, at(text, 'ntact Alice')), 'sub-word');
    assert.equal(failedGate(text, at(text, 'contact Ali')), 'sub-word');
    assert.equal(failedGate(text, at(text, 'Alice')), undefined);
});

test('a span with no letter is no name', () => {
    const text = 'Order 12345 shipped';
    assert.equal(failedGate(text, at(text, '12345')), 'no-letter');
});

test('the gates read the model\'s spans alone, and count what each dropped', () => {
    const text = 'Hello Alice, the order 12345 is ready';
    const spans: Candidate[] = [
        { ...at(text, 'Hello'), type: 'PERSON', source: 'ner', score: 0.9 },
        { ...at(text, 'Alice'), type: 'PERSON', source: 'ner', score: 0.9 },
        { ...at(text, '12345'), type: 'ORGANIZATION', source: 'ner', score: 0.9 },
        { ...at(text, 'the'), type: 'ORGANIZATION', source: 'ner', score: 0.9 },
        { ...at(text, '12345'), type: 'IDENTIFIER', source: 'detector', detector: 'routing', canonical: 'routing:12345' },
    ];
    const { kept, dropped } = gateNames(text, spans);
    assert.deepEqual(kept.map((s) => text.slice(s.start, s.end)), ['Hello', 'Alice', 'the', '12345']);
    assert.deepEqual(dropped, { 'sub-word': 0, 'no-letter': 1 });
});

test('@lesson no list of words gates a name: a common word, a word of place, a generational suffix or function words the model reads as a name pass, the model deciding them in their context', () => {
    // No gate drops a span by a word list -- COMMON_WORDS, the words of place, the suffixes, the function words --: the model reads every
    // category with a threshold tuned for each, and a span it gives over such words is its reading.
    for (const [text, surface] of [['x Hello y', 'Hello'], ['x Regards y', 'Regards'], ['x Monday y', 'Monday'], ['x CEO y', 'CEO'], ['The city is Mobile.', 'city'],
        ['the port of Mobile', 'port of'], ['Wendy Hughes, Sr. Director', 'Sr.'], ['x The y', 'The'], ['x The Which y', 'The Which']] as const) {
        assert.equal(failedGate(text, at(text, surface)), undefined, surface);
    }
});

test('the sub-word gate reads the letters beside a span by code points: a styled letter glued to it is a word character', () => {
    const text = '\u{1d400}lice Walker paid. Alice Walker paid.';
    assert.equal(failedGate(text, { start: 2, end: 13 }), 'sub-word', 'glued after a letter outside the BMP');
    assert.equal(failedGate(text, { start: 20, end: 32 }), undefined);
    assert.equal(failedGate(`Alice Walker\u{1d400} paid.`, { start: 0, end: 12 }), 'sub-word', 'glued before one');
});

test('@lesson the no-letter gate reads each code point as the fold reads it: a name in circled or squared letters is a name, as its NFKC spelling is; a number or a sign alone is none', () => {
    // Read as written, a circled letter is a symbol, and a person's name so written would fall on the no-letter gate and stand in clear under
    // the default, where its NFKC spelling is masked.
    const squared = [0x1f140, 0x1f144, 0x1f134, 0x1f13d].map(c).join('');
    for (const written of [circled('Quen Veltra'), squared]) {
        for (const name of [written, written.normalize('NFKC')]) {
            const text = `Signed by ${name} yesterday.`;
            assert.equal(failedGate(text, at(text, name)), undefined, text);
        }
    }
    // The control: no letter as the fold reads it is no name -- a number, circled digits, and a sign NFKC writes with letters,
    // which keeps its place (pipeline/fold.ts, A SIGN KEEPS ITS PLACE): the trade mark sign, the care-of sign.
    for (const value of ['12345', `${c(0x2460)}${c(0x2461)}`, c(0x2122), c(0x2105)]) {
        const text = `Order ${value} shipped`;
        assert.equal(failedGate(text, at(text, value)), 'no-letter', value);
    }
});

test('@lesson the sub-word gate reads the code points beside a span as the fold reads them: a list mark or a bracketed digit glued before a name, a letter with a middle dot, an accent written apart, a circled letter glued after -- each decided as its NFKC spelling; a sign keeps its place', () => {
    // Read as written, the name after U+2488, the digit and full stop, would fall on the gate where "1.Quenfeld" passes: one name in two
    // spellings of one canonical, masked in one and in clear in the other.
    const cases: Array<readonly [string, string, GateName | undefined]> = [
        // The digit and full stop: the span touches a full stop.
        [`Witnesses: ${c(0x2488)}Quenfeld and others.`, 'Quenfeld', undefined],
        // The bracketed digit: a bracket.
        [`Witnesses: ${c(0x2474)}Quenfeld and others.`, 'Quenfeld', undefined],
        // The letter with a middle dot, "l" and the dot: the dot.
        [`The firm Velt${c(0x140)}Quen signed.`, 'Quen', undefined],
        // A letter and its accent written apart, the letter NFKC composes: a letter, the span cut from a word.
        [`The firm Velte${c(0x300)}Quen signed.`, 'Quen', 'sub-word'],
        // A circled letter glued after the span: a letter.
        [`We met Quenfeld${c(0x24d0)} there.`, 'Quenfeld', 'sub-word'],
    ];
    for (const [text, surface, gate] of cases) {
        assert.equal(failedGate(text, at(text, surface)), gate, text);
        const nfkc = text.normalize('NFKC');
        assert.equal(failedGate(nfkc, at(nfkc, surface)), gate, `${text}: its NFKC spelling`);
    }
    // The control: a sign NFKC writes with letters keeps its place, and a reading glued to it passes (clearNames.test.ts, the care-of sign;
    // propagation.test.ts, the trade mark sign); and ASCII.
    for (const [text, surface] of [[`The firm Velt${c(0x2105)}Quen signed.`, 'Quen'], [`We bought Quenfeld${c(0x2122)} gear.`, 'Quenfeld']] as const) {
        assert.equal(failedGate(text, at(text, surface)), undefined, text);
    }
    assert.equal(failedGate('We met Quenfelda there.', at('We met Quenfelda there.', 'Quenfeld')), 'sub-word');
    assert.equal(failedGate('Witnesses: 1.Quenfeld and others.', at('Witnesses: 1.Quenfeld and others.', 'Quenfeld')), undefined);
});

/** A text's letters in the parenthesized small letters (U+249C), the parenthesized capitals (U+1F110) or the outlined capitals (U+1CCD6). */
const lettersFrom = (s: string, first: number, capitals: boolean) => [...s].map((ch) => (/[a-z]/i.test(ch) ? c(first + (capitals ? ch.toUpperCase() : ch.toLowerCase()).charCodeAt(0) - (capitals ? 65 : 97)) : ch)).join('');

test('@lesson the no-letter gate reads a code point NFKC writes as one letter, alone or between brackets, as that letter: a name in parenthesized or outlined letters or in Kangxi radicals is a name, as its NFKC spelling is; a sign NFKC writes with two letters or more, or a letter beside another sign, keeps its place', () => {
    // Kept as signs, these would leave a person's name written in them no letter: it would fall on the no-letter gate and stand in clear
    // under the default, where its NFKC spelling is masked.
    const written = [lettersFrom('quen veltra', 0x249c, false), lettersFrom('QUEN VELTRA', 0x1f110, true), lettersFrom('QUEN VELTRA', 0x1ccd6, true),
        // KANGXI RADICAL MOUNTAIN and FIELD, the ideographs NFKC writes for them; and the tortoise shell bracketed "S".
        `${c(0x2f2d)}${c(0x2f65)}`, c(0x1f12a)];
    for (const name of written) {
        assert.notEqual(name.normalize('NFKC'), name);
        for (const spelling of [name, name.normalize('NFKC')]) {
            const text = `Signed by ${spelling} yesterday.`;
            assert.equal(failedGate(text, at(text, spelling)), undefined, text);
        }
    }
    // The control: a sign NFKC writes with two letters or more, or with a letter beside another sign, keeps its place -- the trade mark,
    // numero, care-of, telephone and limited company signs, the degree Celsius --: alone it is no name, and a reading glued to it, on
    // either side, passes (pipeline/fold.ts, A SIGN KEEPS ITS PLACE).
    for (const sign of [c(0x2122), c(0x2116), c(0x2105), c(0x2121), c(0x32cf), c(0x2103)]) {
        const alone = `Order ${sign} shipped`;
        assert.equal(failedGate(alone, at(alone, sign)), 'no-letter', sign);
        for (const text of [`The firm Velt${sign}Quen signed.`, `The firm Quen${sign}Velt signed.`]) {
            assert.equal(failedGate(text, at(text, 'Quen')), undefined, text);
        }
    }
});

// @lesson -- red with the sub-word gate blind to the runtime's word boundaries or to a cased letter's edge on one of no case (gates.ts,
// wordBoundaries): a Han name inside a Han clause, a Latin name glued to Thai words, dropped as cut through a word and left in clear.
test('@lesson the sub-word gate reads the runtime\'s word boundaries (UAX #29) and a cased letter\'s edge on a letter of no case: a name inside a text of no spaces passes', () => {
    const han = '合同由李明签署。';
    const thai = 'ผู้รับOdalys Brandtมาถึง';
    assert.deepEqual([failedGate(han, at(han, '李明')), failedGate(thai, at(thai, 'Odalys Brandt'))], [undefined, undefined]);
    assert.equal(failedGate('contact Alice', at('contact Alice', 'ntact Alice')), 'sub-word', 'the control: a word of one script cut');
});

test('a person\'s name in ASCII letters passes both gates', () => {
    const text = 'Riven Quenfeld signed.';
    assert.equal(failedGate(text, at(text, 'Riven Quenfeld')), undefined);
});

test('a person\'s name in circled letters passes both gates, as its NFKC spelling does', () => {
    const name = circled('Riven Quenfeld');
    const text = `${name} signed.`;
    assert.equal(failedGate(text, at(text, name)), undefined);
});

test('the gates ask sub-word first: a span cut through a word that holds no letter fails the sub-word gate, and what is masked is the same whichever gate drops it', () => {
    assert.equal(failedGate('A123', { start: 1, end: 4 }), 'sub-word');
    assert.equal(failedGate('A 123', { start: 2, end: 5 }), 'no-letter');
});
