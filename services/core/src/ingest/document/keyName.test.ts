// What another writing of a key's value is (keyName.ts), by the value's form alone: a reference without what stands around it, whatever brackets, quotation
// marks and script it is written in; of a value that names no reference, or that nothing stands around, none; by hand and over values drawn at random.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { escapeLiterals, tagFormEnd, tier12Tag, tier3Tag } from '../../../../../packages/gbtag/src/index.ts';
import { otherWriting } from './keyName.ts';

const PERSON = tier12Tag('PERSON', '29589470b07938db');
const AMOUNT = tier3Tag('AMOUNT', 'c0c0c0c0c0c0c0c0', 7);

// @lesson -- red with no other writing of any value (otherWriting): a ticket an app keys by LB-1042 and a text calls [LB-1042] are two units, whoever holds which.
test('@lesson a reference is offered without the pair of brackets or of quotation marks about the whole of it, and without the mark that closes its sentence', () => {
    for (const written of ['[LB-1042]', '(LB-1042)', '{LB-1042}', '［LB-1042］', '【LB-1042】', '"LB-1042"', "'LB-1042'", '“LB-1042”', '‘LB-1042’', '„LB-1042“', '„LB-1042”', '‚LB-1042‘', '”LB-1042”',
        '«LB-1042»', '« LB-1042 »', '»LB-1042«', '‹LB-1042›', '「LB-1042」', '『LB-1042』', '〝LB-1042〟', 'LB-1042.', 'LB-1042。', 'LB-1042,', 'LB-1042:', 'LB-1042?', '"LB-1042."', '"LB-1042".', '([LB-1042]).', ' LB-1042 ']) {
        assert.equal(otherWriting(written), 'LB-1042', written);
    }
    assert.equal(otherWriting('[ALL-12]'), 'ALL-12', 'letters that are a currency\'s code too, joined to their number as no sum is');
    assert.equal(otherWriting('(EUR 1,200 refund 7)'), 'EUR 1,200 refund 7');
    assert.equal(otherWriting('(Atlas 2 (second floor))'), 'Atlas 2 (second floor)');
    assert.equal(otherWriting('Acme 3 (Inc.).'), 'Acme 3 (Inc.)');
    assert.equal(otherWriting('「契約27号」'), '契約27号');
    assert.equal(otherWriting('(हिन्दी 7)'), 'हिन्दी 7', 'letters with their marks between them');
});

// @lesson -- red with every name offered (otherWriting, without isReference): a paragraph (2) is article 2 wherever the project holds one, and a sum in
// brackets, a figure owed, the same sum held; red with letters and a number taken for a reference whatever they say (isSum).
test('@lesson a number or a letter alone is a list\'s own mark, an amount in brackets, its tag or its sum, a figure of its own, and a word no reference: none has another writing', () => {
    for (const written of ['(2)', '(a)', '(135)', '(b)', '(3)', '（４）', '2.', 'a)', '(2a)', '[1]', '"7"', '(iv)', '[Boreale]', '"Atlas"', '(Gate)', '(第4)', `(${AMOUNT})`, `[${AMOUNT}].`, '([REDACTED])', '(1,234.50)', '(2.1)', '(٣)',
        '(EUR 1,200)', '(1.200,50 EUR)', '[CHF 1’200]', '(EGP ١٬٢٠٠)', '(US$ 1,200)', '(1,200 CA$).']) {
        assert.equal(otherWriting(written), null, written);
    }
});

// @lesson -- red with a stop taken off whatever it follows (beforeTheStop): Rossi 2 S.p.A. loses its own; red with no look at what the pair
// encloses (enclosed): "(a1) and (b2)" reads as "a1) and (b2".
test('@lesson what may be the name\'s own stays: a name written right has no other writing, an abbreviation keeps its stop, two pairs side by side theirs', () => {
    for (const written of ['LB-1042', '12', '12/A', 'AB-1', 'AB.1', 'C#', '.NET 4', '#LB-1042', 'lb-1042', '§ 5', '*', '@anna7', 'S.p.A.', 'Rossi 2 S.p.A.', 'Acme 3 Inc.', '5 p.m.', '5p.m.', '12"', '5\'10"', '12...',
        '(AB1) and (CD2)', '"AB1" and "CD2"', '“AB1” and “CD2”', '[AB1][CD2]', '((AB1)', '(AB1))', '[0, 5)', '\'90s AB 12"', '’90s AB 12”', "L'Aquila 99", "'L'Aquila 99'", '1,234', '(', '"', '()', '""', '( )', '⟦', '⟦⟦', '']) {
        assert.equal(otherWriting(written), null, JSON.stringify(written));
    }
});

// @lesson -- red with a tag's bracket read as any other (enclosed, without tagFormEnd): PERSON_29589470b07938db is a word, no identity; red without
// REDACTED: every value the masker hid whole is the one thing REDACTED.
test('@lesson a tag stays as it is, to the character, and so does what begins as one, which the masker reads; what stands around an identity\'s tag may go', () => {
    const cut = `${PERSON.slice(0, -2)}]`;
    for (const tag of [PERSON, AMOUNT, '[CARD_*1234]', '[REDACTED]', cut, `${PERSON} and ${AMOUNT}`, `${PERSON} S.p.A.`]) assert.equal(otherWriting(tag), null, tag);
    for (const [written, tag] of [[`(${PERSON})`, PERSON], [`[${PERSON}]`, PERSON], [`${PERSON}.`, PERSON], [`"${PERSON}".`, PERSON], [`[${PERSON} and ${AMOUNT}]`, `${PERSON} and ${AMOUNT}`]] as const) {
        assert.equal(otherWriting(written), tag);
    }
    // A reference that reads as a tag's form is written with its bracket escaped in a masked text: the escape stands for the bracket.
    for (const clear of ['[LB_1042]', '［LB_1042］', '[[LB_1042]]', '⟦LB_1042⟧']) {
        assert.notEqual(escapeLiterals(clear), clear, 'the control: the masker escapes it');
        assert.equal(otherWriting(escapeLiterals(clear)), 'LB_1042', clear);
    }
});

/** A stream of numbers in [0, 1) from a seed (mulberry32): the values are the same at each run. */
function stream(seed: number): () => number {
    let a = seed;
    return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
    };
}

// @lesson -- red with any part of the rule loosened: a name of the drawing has another writing, or one that is not what its sentence writes marks around.
test('@lesson of 2,000 values drawn at random, one has another writing only where marks stand around a reference, and that one is the reference itself, which has none', () => {
    const random = stream(7);
    const one = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)] as T;
    const some = (from: string, least: number, most: number) => Array.from({ length: least + Math.floor(random() * (most - least + 1)) }, () => one([...from])).join('');
    const word = () => one([() => some('ABCDEFGHIJKLMNOPQRSTUVWXYZ', 1, 4), () => some('abcdefghijklmnopqrstuvwxyz', 2, 9), () => some('абвгдежзиклмн', 2, 8), () => some('αβγδεζηθ', 2, 6), () => some('東京都庁第会議', 1, 4), () => some('مشروعقلب', 2, 6), () => some('\u00e0\u00e9\u00ee\u00f5\u00fc\u00df\u00f1\u00e7', 1, 5)])();
    const digits = () => some('0123456789', 1, 6);
    // The names: codes, versions, words, abbreviations with their stops, names with a pair or a mark inside, tags.
    const named: ReadonlyArray<() => string> = [
        () => `${word()}${one(['-', '.', '/', '_', ' ', '#', ''])}${digits()}`, () => `${digits()}${one(['/', '-', '.', ''])}${some('ABC', 1, 1)}`, digits, word,
        () => `${word()} ${word()}`, () => `${word()} S.p.A.`, () => `${word()} ${one(['Inc.', 'Ltd.', 'e.V.', 'Nr.'])}`, () => `${word()} (${word()})`, () => `(${word()}) ${one(['and', '/', ''])} (${digits()})`,
        () => `"${word()}" ${one(['and', '-'])} "${word()}"`, () => `${digits()}"`, () => `${one(['#', '§ ', '@', '.', '*'])}${word()}`, () => `${word()}${one(['+', '++', '#', '!', '%'])}`, () => `${word()}'${word()}`,
        () => tier12Tag(one(['PERSON', 'ORGANIZATION', 'IDENTIFIER']), some('0123456789abcdef', 16, 16)), () => tier3Tag('AMOUNT', some('0123456789abcdef', 16, 16), 1 + Math.floor(random() * 9)),
    ];
    const pairs = ['()', '[]', '{}', '［］', '「」', '【】', '""', "''", '“”', '‘’', '„“', '„”', '‚‘', '«»', '»«', '‹›', '””'].map((pair) => [...pair] as [string, string]);
    let [around, offered] = [0, 0];
    for (let n = 0; n < 2_000; n += 1) {
        // The name, and what its sentence writes around it: up to two pairs, and a stop past them or after a digit. Then the two as the masked text writes
        // them: a literal that reads as a tag's form, as a code between square brackets may, with its bracket escaped; a tag as it is.
        const clear = one(named)();
        const masked = (text: string): string => (tagFormEnd(clear, 0) === clear.length ? text : escapeLiterals(text));
        const name = masked(clear);
        let written = clear;
        for (let k = Math.floor(random() * 3); k > 0; k -= 1) {
            const [open, close] = one(pairs);
            if (/\p{Quotation_Mark}/u.test(open) && (written.includes(open) || written.includes(close))) continue;
            const inside = one(['', '', '', ' ']);
            written = `${open}${inside}${written}${inside}${close}`;
        }
        if ((written !== clear || /\p{N}$/u.test(clear)) && random() < 0.4) written += one(['.', '.', '.', '。', ',', ';', ':']);
        written = masked(written);
        if (written !== name) around += 1;
        // What the rule calls a reference, said apart from it: letters in a row and a number in the clear name, or an identity's tag.
        const reference = name.startsWith('[PERSON_') || name.startsWith('[ORGANIZATION_') || name.startsWith('[IDENTIFIER_') || (!name.startsWith('[AMOUNT_') && /\p{L}\p{M}*\p{L}/u.test(clear) && /\d/u.test(clear));
        const other = otherWriting(written);
        if (other !== null) offered += 1;
        assert.equal(other, written !== name && reference ? name : null, `${JSON.stringify(written)} names ${JSON.stringify(name)}`);
        assert.equal(otherWriting(name), null, `${JSON.stringify(name)} is written right`);
    }
    assert.ok(around > 1_000 && around < 1_700, `${around} of the 2,000 with something around them: the drawing holds both kinds`);
    assert.ok(offered > 200 && offered < around - 200, `${offered} of them a reference`);
});
