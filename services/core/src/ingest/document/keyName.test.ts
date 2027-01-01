// The name a value of a key gives its thing (keyName.ts), by its form alone: what stands around it taken off, whatever brackets, quotation marks and
// script it is written in, two things that differ staying two and a name written right staying as it is, by hand and over values drawn at random.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { escapeLiterals, tagFormEnd, tier12Tag, tier3Tag } from '../../../../../packages/gbtag/src/index.ts';
import { nameOfThing } from './keyName.ts';

const PERSON = tier12Tag('PERSON', '29589470b07938db');
const AMOUNT = tier3Tag('AMOUNT', 'c0c0c0c0c0c0c0c0', 7);

// @lesson -- red with the value as the passage writes it (nameOfThing as its argument): a ticket an app keys by LB-1042 and a text calls [LB-1042]
// are two units.
test('@lesson a name is read without the pair of brackets or of quotation marks about the whole of it, and without the mark that closes its sentence', () => {
    for (const written of ['LB-1042', '[LB-1042]', '(LB-1042)', '{LB-1042}', '［LB-1042］', '【LB-1042】', '"LB-1042"', "'LB-1042'", '“LB-1042”', '‘LB-1042’', '„LB-1042“', '„LB-1042”', '‚LB-1042‘', '”LB-1042”',
        '«LB-1042»', '« LB-1042 »', '»LB-1042«', '‹LB-1042›', '「LB-1042」', '『LB-1042』', '〝LB-1042〟', 'LB-1042.', 'LB-1042。', 'LB-1042,', 'LB-1042:', 'LB-1042?', '"LB-1042."', '"LB-1042".', '([LB-1042]).', ' LB-1042 ']) {
        assert.equal(nameOfThing(written), 'LB-1042', written);
    }
    assert.equal(nameOfThing('12/A.'), '12/A');
    assert.equal(nameOfThing('A.1.'), 'A.1');
    assert.equal(nameOfThing('(Atlas (second floor))'), 'Atlas (second floor)');
    assert.equal(nameOfThing('Acme (Inc.).'), 'Acme (Inc.)');
});

// @lesson -- red with a stop taken off whatever it follows (beforeTheStop): Rossi S.p.A. loses its own; red with no look at what the pair
// encloses (enclosed): "(a) and (b)" reads as "a) and (b".
test('@lesson what may be the name\'s own stays: two things that differ stay two, an abbreviation keeps its stop, two pairs side by side theirs', () => {
    for (const written of ['12', '12/A', 'A-1', 'A.1', 'C', 'C#', 'C++', '.NET', '#LB-1042', 'lb-1042', '§ 5', '*', '@anna', 'S.p.A.', 'Rossi S.p.A.', 'Acme Inc.', 'Hauptstr.', 'Yahoo!', '5 p.m.', '5p.m.', '12"', '5\'10"', '12...',
        '(a) and (b)', '"a" and "b"', '“a” and “b”', '[a][b]', '((a)', '(a))', '[0, 5)', '\'90s 12"', '’90s 12”', "L'Aquila", "'L'Aquila'", '1,234', '(', '"', '()', '""', '( )', '⟦', '⟦⟦', '']) {
        assert.equal(nameOfThing(written), written, JSON.stringify(written));
    }
});

// @lesson -- red with a tag's bracket read as any other (enclosed, without tagFormEnd): PERSON_29589470b07938db is a word, no identity; red without
// REDACTED: every value the masker hid whole is the one thing REDACTED.
test('@lesson a tag stays as it is, to the character, and so does what begins as one, which the masker reads; what stands around a tag goes', () => {
    const cut = `${PERSON.slice(0, -2)}]`;
    for (const tag of [PERSON, AMOUNT, '[CARD_*1234]', '[REDACTED]', cut, `${PERSON} and ${AMOUNT}`, `${PERSON} S.p.A.`]) assert.equal(nameOfThing(tag), tag);
    for (const [written, tag] of [[`(${PERSON})`, PERSON], [`[${PERSON}]`, PERSON], [`"${AMOUNT}".`, AMOUNT], [`${PERSON}.`, PERSON], ['([REDACTED])', '[REDACTED]'], [`[${PERSON} and ${AMOUNT}]`, `${PERSON} and ${AMOUNT}`]] as const) {
        assert.equal(nameOfThing(written), tag);
    }
    // A reference that reads as a tag's form is written with its bracket escaped in a masked text: the escape stands for the bracket.
    for (const clear of ['[LB_1042]', '［LB_1042］', '[[LB_1042]]', '⟦LB_1042⟧']) {
        assert.notEqual(escapeLiterals(clear), clear, 'the control: the masker escapes it');
        assert.equal(nameOfThing(escapeLiterals(clear)), 'LB_1042', clear);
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

// @lesson -- red with any part of the rule loosened: a name of the drawing is changed, or two things read as one.
test('@lesson of 2,000 values drawn at random, none is changed but by what stands around its name, and no two are one that are not one thing', () => {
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
    const things = new Map<string, string>();
    let around = 0;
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
        assert.equal(nameOfThing(written), name, `${JSON.stringify(written)} names ${JSON.stringify(name)}`);
        assert.equal(nameOfThing(name), name, `${JSON.stringify(name)} is written right`);
        things.set(written, nameOfThing(written));
    }
    assert.ok(around > 1_000 && around < 1_700, `${around} of the 2,000 with something around them: the drawing holds both kinds`);
    assert.ok(things.size > 1_500, `${things.size} writings apart`);
});
