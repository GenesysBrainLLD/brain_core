// The phone key's map (pipeline/modelValues.ts, phoneKey's header): for each thing the key drops or normalizes, a property over generated
// pairs of two different numbers that differ only where it acts -- never one key --; and the merges a "(0)", a tens word, "TO"/"ON" and a
// mark dropped made, each red without its rule. Two numbers are two keys; one number in two forms may be one key, where the map says
// the two forms are one number. A split costs a tag more; a merge gives one number back for another, and the round trip shows it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DIGIT_ZEROS } from '../detectors/separators.ts';
import { FUNCTION_WORDS } from '../detectors/words.ts';
import { modelValueCanonical } from './modelValues.ts';
import { UNSET_PROFILE } from '../../../../packages/masker-wire/src/index.ts';

const key = (surface: string): string => modelValueCanonical('phone', surface);

/** A deterministic source of numbers (mulberry32), so that a failing pair is the same pair at every run. */
function seeded(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * The value a national number names by the map's row 12, written here from the row, never the key's own reading: the United States' shape
 * under +1, its leading 1 optional, no 0 or 1 opening its area code or exchange; the United Kingdom's under +44, its trunk 0 dropped,
 * never 04 or 06; any other number of no region.
 */
const national = (digits: string): string => {
    if (/^1?[2-9][0-9]{2}[2-9][0-9]{6}$/.test(digits)) return `+1${digits.slice(-10)}`;
    if (/^0[1235789][0-9]{8,9}$/.test(digits)) return `+44${digits.slice(1)}`;
    return `noregion:${digits}`;
};

/** The value a digit string names by the key's own claims (its map, 9 and 12): "00" the international prefix, else the national shape. */
const valueOf = (digits: string): string => (digits.startsWith('00') && digits.length >= 9 ? `+${digits.slice(2)}` : national(digits));

/** Each surface's key under the value it writes: a key of two values is a collision, five reported at most. */
function collisions() {
    const valueOfKey = new Map<string, string>();
    const clash: string[] = [];
    let pairs = 0;
    return {
        clash,
        pair() {
            pairs++;
        },
        get pairs() {
            return pairs;
        },
        record(surface: string, value: string) {
            const k = key(surface);
            const seen = valueOfKey.get(k);
            if (seen === undefined) valueOfKey.set(k, value);
            else if (seen !== value && clash.length < 5) clash.push(`${JSON.stringify(surface)} (${value}) keyed ${k}, the key of ${seen}`);
        },
    };
}

const digitsOf = (random: () => number, length: number, first = '123456789') =>
    first[Math.floor(random() * first.length)]! + Array.from({ length: length - 1 }, () => String(Math.floor(random() * 10))).join('');

/** A digit string changed at one place, to another digit. */
function changed(digits: string, random: () => number, from = 0): string {
    const at = from + Math.floor(random() * (digits.length - from));
    return digits.slice(0, at) + String((Number(digits[at]) + 1 + Math.floor(random() * 9)) % 10) + digits.slice(at + 1);
}

/** A digit string in groups, each joined by one of the marks that group digits. */
function grouped(digits: string, random: () => number, joins: readonly string[] = [' ', ' ', '-', '.']): string {
    let out = '';
    for (let i = 0; i < digits.length;) {
        const size = 2 + Math.floor(random() * 3);
        out += (i === 0 ? '' : joins[Math.floor(random() * joins.length)]) + digits.slice(i, i + size);
        i += size;
    }
    return out;
}

const pick = <T>(random: () => number, xs: readonly T[]): T => xs[Math.floor(random() * xs.length)]!;
const ch = (code: number) => String.fromCharCode(code);

test('@lesson an international number\'s trunk "(0)" is dropped only right after its country code, after "+" or "00" alike: a "(0)" anywhere else is a digit', () => {
    // Red with every "(0)" of an international number dropped: "0049 30 123(0)4567" and "0049 30 1234567" one identity on the real model, the
    // round trip giving one number back for the other; after "+" the same.
    for (const [a, b] of [['0049 30 123(0)4567', '0049 30 1234567'], ['+49 30 123(0)4567', '+49 30 1234567'], ['+44 20 (0)7946 0958', '+44 20 7946 0958'],
        ['0044 20 (0)7946 0958', '0044 20 7946 0958'], ['+442 (0)0 1234 567', '+442 0 1234 567'], ['plus four four two (0)0 1234 567', '+442 0 1234 567']]) {
        assert.notEqual(key(a!), key(b!), `${a} | ${b}`);
    }
    // Right after the country code the "(0)" is the trunk's, one number, written or spoken, after "+", "plus" or "00".
    for (const same of ['+44 (0)20 7946 0958', '0044 (0)20 7946 0958', '+44 20 7946 0958', '+44(0)20 7946 0958', 'zero zero four four (0)20 7946 0958',
        'plus four four (0)20 7946 0958']) {
        assert.equal(key(same), '+442079460958', same);
    }
    assert.equal(key('+353 (0)1 234 5678'), key('+353 1 234 5678'), 'a code of three digits');
    assert.equal(key('+1 (0)212 555 0100'), key('+1 212 555 0100'), 'a code of one');
});

test('@lesson a teen or a tens word before a colon is two digits: it stays in the key, marked as two written digits are, never a label\'s index', () => {
    // Red with a teen or a tens word read as a label's index and dropped to its colon: "twenty: 7946 0101" and "thirty: 7946 0101" one
    // identity on the real model, the second number given back as the first.
    for (const [a, b] of [['twenty: 7946 0101', 'thirty: 7946 0101'], ['sixteen: 1234 5678', 'twenty: 1234 5678'], ['twenty: 7946 0101', '7946 0101'],
        ['Line twelve: 555 1234', 'Line thirteen: 555 1234'], ['Tel twenty: 7946 0101', 'Tel 7946 0101'], ['ten: 555 0100', 'eleven: 555 0100']]) {
        assert.notEqual(key(a!), key(b!), `${a} | ${b}`);
    }
    // Two digits written or spoken are one: "twenty:" is "20:".
    assert.equal(key('twenty: 7946 0101'), key('20: 7946 0101'));
    assert.equal(key('Line twelve: 555 1234'), key('Line 12: 555 1234'));
    // The control: one digit before a colon is a list's index and the label's.
    for (const indexed of ['two: 555 0100', '1: 555 0100', 'Tel 1: 555 0100', 'Line two: 555 0100']) assert.equal(key(indexed), key('555 0100'), indexed);
});

test('@lesson a word before the number is the label\'s only where the text marks it so -- before the label\'s colon, or written as a sentence\'s word --: an exchange\'s name in capitals is the number\'s', () => {
    // Red with "to" and "on", function words, dropped before the number: the real model's spans "TO 6-5000" and "ON 6-5000" of a directory
    // one identity, the round trip giving TO back for ON; and with a label's word that is an exchange's name, "MObile 6-5000", the key of
    // "6-5000".
    for (const [a, b] of [['TO 6-5000', 'ON 6-5000'], ['Telephone: TO 6-5000', 'Telephone: ON 6-5000'], ['MObile 6-5000', '6-5000'], ['MObile 6-5000', 'TO 6-5000'],
        ['PH 6-5000', 'NO 6-5000'], ['AT 6-5000', 'IN 6-5000'], ['TO 6-5000', '6-5000']]) {
        assert.notEqual(key(a!), key(b!), `${a} | ${b}`);
    }
    // The controls: a sentence's words before the number, and a label up to its colon whatever its letters' case, are the label's.
    for (const [labelled, alone] of [['Call me on 555 0100', '555 0100'], ['Tel 555 0100', '555 0100'], ['Phone number: 555 0100', '555 0100'], ['TEL: 555 0100', '555 0100'],
        ['PHONE NUMBER: 555 0100', '555 0100'], ['Mobile 07700 900461', '07700 900461'], ['Telephone: to 6-5000', '6-5000']]) {
        assert.equal(key(labelled!), key(alone!), labelled);
    }
    // Its cost: a label written in capitals with no colon is an identity apart from the same label in a sentence's letters (a split).
    assert.notEqual(key('TEL 555 0100'), key('Tel 555 0100'));
});

test('@lesson a word after a "+" is the number\'s, never the label\'s: "Tel +one: 555 0100" is the key of "Tel +1: 555 0100", never of "555 0100"', () => {
    // "one" is a function word as well as a number's: red with the label reading it, with the "+" before it, as its own -- "Tel +one: 555
    // 0100" and "Line + one: 555 0100" the key of "555 0100", where "Tel +1: 555 0100" is not.
    for (const [spoken, written] of [['Tel +one: 555 0100', 'Tel +1: 555 0100'], ['Line + one: 555 0100', 'Line +1: 555 0100'], ['+one: 555 0100', '+1: 555 0100'],
        ['Phone +two: 555 0100', 'Phone +2: 555 0100']]) {
        assert.equal(key(spoken!), key(written!), spoken);
        assert.notEqual(key(spoken!), key('555 0100'), spoken);
    }
    // A "+" before the label's function word stays in the key with the word: never the key of the number alone.
    assert.notEqual(key('Tel + to 555 0100'), key('Tel 555 0100'));
    // The controls: a label's index with no "+" is the label's; a "+" with a country code is the number's.
    assert.equal(key('Tel 1: 555 0100'), key('555 0100'));
    assert.equal(key('Call me on +44 20 7946 0958'), '+442079460958');
});

test('@lesson a word of the text is never read as a key of an object\'s prototype: "1-800-CONSTRUCTOR" is a vanity number, never a throw, and "CONSTRUCTOR: 6-5000" an exchange\'s', async () => {
    // Red with the number words a plain object: "constructor" finds Object's constructor, and numberWords calls repeat on it -- a TypeError
    // through modelValueCanonical and holdsItsKind that refuses the write; before a colon the word a label's index, "CONSTRUCTOR: 6-5000" the
    // key of "6-5000".
    assert.notEqual(key('1-800-CONSTRUCTOR'), key('1-800-BUILDERS'));
    assert.notEqual(key('CONSTRUCTOR: 6-5000'), key('6-5000'));
    for (const name of Object.getOwnPropertyNames(Object.prototype).map((n) => n.toLowerCase())) {
        for (const surface of [`${name}: 555 0100`, `555 ${name} 0100`, `555 0100 ${name}`, `Tel ${name} 555 0100`]) {
            assert.doesNotThrow(() => key(surface), surface);
            if (/^[a-z]+$/.test(name)) assert.notEqual(key(surface), key('555 0100'), surface);
        }
    }
    // Through mask(), the model reading the vanity number as a phone: masked, given back as written.
    const { mask } = await import('./mask.ts');
    const { productMaskDeps } = await import('./product.ts');
    const { nerDouble } = await import('../ner/testing/nerDouble.ts');
    const { TEST_KEYS } = await import('../tags/testing/testKeys.ts');
    const text = 'Questions? Call 1-800-CONSTRUCTOR today.';
    const ner = nerDouble({ names: [{ surface: '1-800-CONSTRUCTOR', category: 'phone', score: 0.98 }] });
    const result = await mask(text, productMaskDeps({ keys: TEST_KEYS, ner, random: (n) => new Uint8Array(n).fill(7), rootGeneration: 0, knownTypes: new Map(), vetoes: { pairs: [], past: false }, profile: UNSET_PROFILE }), new AbortController().signal);
    assert.ok(!result.masked.includes('CONSTRUCTOR'), result.masked);
});

test('@lesson a "(0)" after the code of a country that keeps its 0 from abroad is the number\'s 0: "+39 (0)342 ..." is the landline "+39 0342 ...", never the mobile "+39 342 ..."', () => {
    // Red with row 8 dropping a "(0)" after any country code: Sondrio's landline in the common notation and a mobile of the same digits one
    // identity, the round trip giving one back for the other; with "0039" too.
    for (const [landline, mobile] of [['+39 (0)342 123 4567', '+39 342 123 4567'], ['0039 (0)331 765 4321', '0039 331 765 4321'], ['+378 (0)549 123 456', '+378 549 123 456'],
        ['plus three nine (0)6 1234 5678', '+39 6 1234 5678']]) {
        assert.notEqual(key(landline!), key(mobile!), landline);
    }
    assert.equal(key('+39 (0)342 123 4567'), key('+39 0342 123 4567'));
    assert.equal(key('0039 (0)342 123 4567'), key('+39 0342 123 4567'));
    // Côte d'Ivoire's numbers keep their 0 since 31 January 2021 (ten digits, +225 07 for a mobile): its "(0)" is the number's, so
    // "+225 (0)7 12 34 56 78" is the valid "+225 07 12 34 56 78", never "+225 7 12 34 56 78", which is none of its numbers: a key that
    // drops it joins the two.
    assert.equal(key('+225 (0)7 12 34 56 78'), key('+225 07 12 34 56 78'));
    assert.notEqual(key('+225 (0)7 12 34 56 78'), key('+225 7 12 34 56 78'));
    assert.equal(key('00225 (0)7 12 34 56 78'), key('+225 07 12 34 56 78'));
    // The control: the United Kingdom's trunk "(0)" is still dropped, after "+" and "00" alike.
    assert.equal(key('+44 (0)20 7946 0958'), key('+44 20 7946 0958'));
    assert.equal(key('0044 (0)20 7946 0958'), key('+44 20 7946 0958'));
});

test('@lesson a line break between two groups is a mark that stays in the key, and at the reading\'s edges none: "555 0100" and "0101" on two lines are never "555 0100 0101"', () => {
    // Red with the grouping marks taking every white space, a line break among them: two groups on two lines -- two values as often as one
    // -- the key of one number of all their digits.
    assert.notEqual(key('555 0100\n0101'), key('555 0100 0101'));
    assert.notEqual(key('555 0100\r\n0101'), key('555 0100 0101'));
    assert.equal(key('\n555 0100\n'), key('555 0100'));
    assert.equal(key('Tel:\n555 0100'), key('Tel: 555 0100'));
    // A word of one letter has no second letter to mark it a name's: "A 6-5000" and "I 6-5000" are the key of "6-5000", a declared limit.
    assert.equal(key('A 6-5000'), key('6-5000'));
});

test('@lesson only the marks that group digits are dropped from a phone\'s key -- a blank or a format character, a dash, a full stop, a bracket, a colon --: any other stays in its place', () => {
    // Red with every mark dropped: a list of two numbers and one number of their digits, or a number with an extension after a hash and the
    // number of all its digits, one identity.
    for (const [a, b] of [['030 123456/7', '030/1234567'], ['030 123456/7', '030 1234567'], ['555 0100,,12', '555 010012'], ['555 0100 #12', '555 010012'],
        ['*67 555 0100', '67 555 0100'], ['020 7946 0958 +1', '020 7946 09581'], ['555 0100; 0101', '555 01000101'], ['555 0100 & 0101', '555 01000101']]) {
        assert.notEqual(key(a!), key(b!), `${a} | ${b}`);
    }
    const [nbsp, enDash, zwsp, fullStop] = [ch(0xa0), ch(0x2013), ch(0x200b), ch(0xff0e)];
    for (const same of ['(020) 7946-0958', '020.7946.0958', `020${nbsp}7946 0958`, `020${enDash}7946${enDash}0958`, `020${zwsp}7946 0958`, 'oh two oh: 7946 0958',
        `020${fullStop}7946${fullStop}0958`, '[020] 7946 0958']) {
        assert.equal(key(same), key('020 7946 0958'), same);
    }
});

test('@lesson the map, its edges: a value loses at its edges only marks that enclose it, never a letter or a digit -- generated pairs of two numbers that differ at an edge never share a key', () => {
    const random = seeded(1601);
    const c = collisions();
    const opening = [' ', '"', '\'', '(', '[', '{', '<', ch(0x201c), ch(0x2018), ch(0xab)];
    const closing = [' ', '"', '\'', ')', ']', '}', '>', '.', ',', ';', '!', '?', ch(0x201d), ch(0x2019), ch(0xbb)];
    const edged = (digits: string) => `${Array.from({ length: Math.floor(random() * 3) }, () => pick(random, opening)).join('')}${grouped(digits, random)}`
        + Array.from({ length: Math.floor(random() * 3) }, () => pick(random, closing)).join('');
    for (let trial = 0; trial < 1200; trial++) {
        const first = digitsOf(random, 7 + Math.floor(random() * 5));
        const second = random() < 0.5 ? changed(first, random, first.length - 1) : `${String((Number(first[0]) % 9) + 1)}${first.slice(1)}`;
        if (valueOf(first) === valueOf(second)) continue;
        c.pair();
        for (const digits of [first, second]) for (let k = 0; k < 3; k++) c.record(edged(digits), valueOf(digits));
    }
    assert.ok(c.pairs > 1000, `${c.pairs} pairs`);
    assert.deepEqual(c.clash, [], c.clash.join('\n'));
});

test('@lesson the map, the scripts: a digit of another script is its digit -- generated pairs of two numbers written in mixed scripts never share a key', () => {
    const random = seeded(1602);
    const c = collisions();
    const zeros = [0x30, ...DIGIT_ZEROS];
    const scripted = (digits: string) => grouped([...digits].map((d) => ch(pick(random, zeros) + Number(d))).join(''), random, [' ', '-']);
    for (let trial = 0; trial < 1200; trial++) {
        const first = digitsOf(random, 7 + Math.floor(random() * 5));
        const second = changed(first, random);
        if (valueOf(first) === valueOf(second)) continue;
        c.pair();
        for (const digits of [first, second]) for (let k = 0; k < 3; k++) c.record(scripted(digits), valueOf(digits));
    }
    assert.ok(c.pairs > 1000, `${c.pairs} pairs`);
    assert.deepEqual(c.clash, [], c.clash.join('\n'));
});

const KEYPAD: Readonly<Record<string, string>> = { A: '2', B: '2', C: '2', D: '3', E: '3', F: '3', G: '4', H: '4', I: '4', J: '5', K: '5', L: '5', M: '6', N: '6', O: '6',
    P: '7', Q: '7', R: '7', S: '7', T: '8', U: '8', V: '8', W: '9', X: '9', Y: '9', Z: '9' };
const LETTERS = Object.keys(KEYPAD);
const SPOKEN_WORDS = new Set(['zero', 'oh', 'nought', 'naught', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'double', 'triple',
    'hundred', 'thousand', 'o', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty',
    'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety', 'plus']);

test('@lesson the map, the letters\' case: inside a number a vanity number\'s letters are its keypad\'s whatever their case -- generated pairs of two vanity numbers never share a key', () => {
    const random = seeded(1603);
    const c = collisions();
    const cased = (word: string) => [...word].map((l) => (random() < 0.5 ? l.toLowerCase() : l)).join('');
    for (let trial = 0; trial < 1200; trial++) {
        const prefix = digitsOf(random, 3 + Math.floor(random() * 3));
        const word = Array.from({ length: 3 + Math.floor(random() * 5) }, () => pick(random, LETTERS)).join('');
        if (SPOKEN_WORDS.has(word.toLowerCase())) continue;
        const at = Math.floor(random() * word.length);
        const other = LETTERS.filter((l) => KEYPAD[l] !== KEYPAD[word[at]!]);
        const second = word.slice(0, at) + pick(random, other) + word.slice(at + 1);
        if (SPOKEN_WORDS.has(second.toLowerCase())) continue;
        c.pair();
        for (const w of [word, second]) {
            const value = `${prefix}${[...w].map((l) => KEYPAD[l]).join('')}`;
            for (let k = 0; k < 3; k++) c.record(`${grouped(prefix, random)}-${cased(w)}`, value);
        }
    }
    assert.ok(c.pairs > 1000, `${c.pairs} pairs`);
    assert.deepEqual(c.clash, [], c.clash.join('\n'));
});

test('@lesson the map, the marks: only the marks that group digits are dropped -- generated pairs of a list or an extension beside the number of all their digits never share a key', () => {
    const random = seeded(1604);
    const c = collisions();
    const kept = ['/', ',', ';', '#', '*', '&', '+', ',,', ' / ', ' # '];
    for (let trial = 0; trial < 1200; trial++) {
        const digits = digitsOf(random, 8 + Math.floor(random() * 4));
        const cut = 3 + Math.floor(random() * (digits.length - 5));
        const [head, tail] = [digits.slice(0, cut), digits.slice(cut)];
        const [m1, m2] = [pick(random, kept), pick(random, kept)];
        c.pair();
        // A number of all its digits, in groups; and the same digits as two parts a mark of no grouping joins, a list or an extension.
        for (let k = 0; k < 3; k++) c.record(grouped(digits, random), valueOf(digits));
        c.record(`${grouped(head, random)}${m1}${grouped(tail, random)}`, `${head}${m1.trim()}${tail}`);
        if (m2.trim() !== m1.trim()) c.record(`${grouped(head, random)}${m2}${grouped(tail, random)}`, `${head}${m2.trim()}${tail}`);
    }
    assert.ok(c.pairs > 1000, `${c.pairs} pairs`);
    assert.deepEqual(c.clash, [], c.clash.join('\n'));
});

/** The words a label is made of, as phoneKey's list names them, and the function words: none of them a number's own word. */
const LABEL_WORDS = ['phone', 'telephone', 'tel', 'ph', 'mobile', 'mob', 'cell', 'fax', 'call', 'ring', 'dial', 'text', 'number', 'no', 'nr', 'num', 'contact',
    'home', 'work', 'office', 'direct', 'line', 'option', 'extension', 'ext'];
const WORDS_BEFORE = [...LABEL_WORDS, ...[...FUNCTION_WORDS].filter((w) => w.length >= 2 && !SPOKEN_WORDS.has(w))];

test('@lesson the map, the words before the number: a label\'s or a function word written in capitals is an exchange\'s name, the number\'s -- generated pairs of two exchanges\' numbers never share a key', () => {
    const random = seeded(1605);
    const c = collisions();
    const exchange = (word: string) => (random() < 0.5 ? word.toUpperCase() : `${word.slice(0, 2).toUpperCase()}${word.slice(2)}`);
    for (let trial = 0; trial < 1500; trial++) {
        const [a, b] = [pick(random, WORDS_BEFORE), pick(random, WORDS_BEFORE)];
        if (a === b) continue;
        const digits = `${1 + Math.floor(random() * 9)}${digitsOf(random, 4, '0123456789')}`;
        const number = `${digits[0]}-${digits.slice(1)}`;
        const before = pick(random, ['', '', 'Telephone: ', 'Phone: ', 'Tel ']);
        c.pair();
        // Two exchanges' names before one number's digits are two numbers, and neither is the number with no name.
        c.record(`${before}${exchange(a)} ${number}`, `${a}|${digits}`);
        c.record(`${before}${exchange(b)} ${number}`, `${b}|${digits}`);
        c.record(number, valueOf(digits));
    }
    assert.ok(c.pairs > 1000, `${c.pairs} pairs`);
    assert.deepEqual(c.clash, [], c.clash.join('\n'));
});

const TEENS_AND_TENS: Readonly<Record<string, string>> = {
    ten: '10', eleven: '11', twelve: '12', thirteen: '13', fourteen: '14', fifteen: '15', sixteen: '16', seventeen: '17', eighteen: '18', nineteen: '19',
    twenty: '20', thirty: '30', forty: '40', fifty: '50', sixty: '60', seventy: '70', eighty: '80', ninety: '90',
};

test('@lesson the map, the index: two digits before a colon, written or spoken, a zero and an index after a mark stay in the key -- generated pairs of numbers that differ only there never share a key', () => {
    const random = seeded(1606);
    const c = collisions();
    const spokenTwo = Object.entries(TEENS_AND_TENS);
    const prefixOf = (): [string, string] => {
        const r = random();
        if (r < 0.35) {
            const two = String(10 + Math.floor(random() * 90)).padStart(2, '0');
            return [`${two}: `, `${two}:`];
        }
        if (r < 0.6) {
            const [word, two] = pick(random, spokenTwo);
            return [`${word}: `, `${two}:`];
        }
        if (r < 0.7) return pick(random, [['0: ', '0:'], ['oh: ', '0:'], ['zero: ', '0:'], ['00: ', '00:']] as const);
        if (r < 0.85) {
            // An index after a "+", written or spoken, a blank or none between: "+1:", "+one:", "+ one:" ("one" is a function word too,
            // which the label takes with its "+").
            const one = 1 + Math.floor(random() * 9);
            // "one" half the time it is spoken: the one number word that is a function word too.
            const spoken = random() < 0.5 ? 1 : one;
            const [digit, written] = random() < 0.5 ? [one, String(one)] : [spoken, ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'][spoken - 1]!];
            return [`${random() < 0.2 ? 'plus ' : `+${random() < 0.3 ? ' ' : ''}`}${written}: `, `+${digit}:`];
        }
        return ['', ''];
    };
    for (let trial = 0; trial < 1500; trial++) {
        const digits = digitsOf(random, 7 + Math.floor(random() * 3));
        const [a, va] = prefixOf();
        const [b, vb] = prefixOf();
        if (va === vb) continue;
        c.pair();
        const label = pick(random, ['', '', 'Tel ', 'Line ']);
        for (const [prefix, value] of [[a, va], [b, vb]] as const) {
            const written = `${label}${prefix}${grouped(digits, random)}`;
            // "00:" is the international prefix only without its colon: with it, an index or an area code, kept as the two digits are.
            c.record(written, value === '' ? valueOf(digits) : `${value}|${digits}`);
        }
    }
    assert.ok(c.pairs > 1000, `${c.pairs} pairs`);
    assert.deepEqual(c.clash, [], c.clash.join('\n'));
});

/** The codes of the countries whose numbers keep their 0 from abroad (the map's row 8), written here from the row. */
const KEPT = new Set(['39', '378', '379', '225']);
const CODES = ['378', '1', '7', '20', '27', '31', '33', '34', '39', '41', '44', '45', '49', '52', '61', '81', '86', '91', '212', '225', '234', '353', '358', '420', '852', '886', '971'];

test('@lesson the map, the trunk "(0)": only right after the country code -- generated pairs of an international number and the same with a "(0)" anywhere else never share a key', () => {
    const random = seeded(1607);
    const c = collisions();
    for (let trial = 0; trial < 1500; trial++) {
        const code = pick(random, CODES);
        const rest = digitsOf(random, 6 + Math.floor(random() * 5), '0123456789');
        const at = 1 + Math.floor(random() * (rest.length - 1));
        const prefix = pick(random, ['+', '+ ', '00', '00 ', 'plus ']);
        const inner = `${rest.slice(0, at)}(0)${rest.slice(at)}`;
        c.pair();
        // The "(0)" past the first digit after the code is a digit: two numbers. Right after the code, the trunk's: the number without it.
        c.record(`${prefix}${code} ${inner}`, `+${code}${rest.slice(0, at)}0${rest.slice(at)}`);
        c.record(`${prefix}${code} ${rest}`, `+${code}${rest}`);
        c.record(`${prefix}${code} (0)${rest}`, KEPT.has(code) ? `+${code}0${rest}` : `+${code}${rest}`);
    }
    assert.ok(c.pairs > 1000, `${c.pairs} pairs`);
    assert.deepEqual(c.clash, [], c.clash.join('\n'));
});

test('@lesson the map, the international prefix: "00" is "+", and no more zeros -- generated pairs of numbers that differ in their leading zeros never share a key', () => {
    const random = seeded(1608);
    const c = collisions();
    for (let trial = 0; trial < 1200; trial++) {
        const digits = digitsOf(random, 9 + Math.floor(random() * 4));
        c.pair();
        for (const zeros of ['', '0', '00', '000']) {
            const written = `${zeros}${digits}`;
            c.record(random() < 0.3 ? `${zeros.replaceAll('0', 'zero ')}${grouped(digits, random)}` : grouped(written, random), valueOf(written));
        }
    }
    assert.ok(c.pairs > 1000, `${c.pairs} pairs`);
    assert.deepEqual(c.clash, [], c.clash.join('\n'));
});

const DIGIT_WORDS: Readonly<Record<string, readonly string[]>> = {
    0: ['zero', 'oh', 'nought', 'naught'], 1: ['one'], 2: ['two'], 3: ['three'], 4: ['four'], 5: ['five'], 6: ['six'], 7: ['seven'], 8: ['eight'], 9: ['nine'],
};

test('@lesson the map, the spoken digits, the repetitions, "hundred" and "thousand": each its digits -- generated pairs of numbers read out that differ in one place never share a key', () => {
    const random = seeded(1609);
    const c = collisions();
    // A number read out: each run of one digit as its words, "double" or "triple" before it, or "hundred" and "thousand" for its zeros.
    const readOut = (runs: ReadonlyArray<readonly [string, number]>) => runs.map(([d, n], i) => {
        if (d === '0' && i > 0 && (n === 2 || n === 3) && random() < 0.3) return n === 2 ? 'hundred' : 'thousand';
        if (n >= 2 && random() < 0.6) return `${n === 2 ? 'double' : 'triple'} ${pick(random, DIGIT_WORDS[d]!)}`;
        return Array.from({ length: n }, () => pick(random, DIGIT_WORDS[d]!)).join(' ');
    }).join(' ');
    const runsOf = (): Array<[string, number]> => Array.from({ length: 5 + Math.floor(random() * 4) }, () => [String(Math.floor(random() * 10)), 1 + Math.floor(random() * 3)]);
    const digitsOfRuns = (runs: ReadonlyArray<readonly [string, number]>) => runs.map(([d, n]) => d.repeat(n)).join('');
    for (let trial = 0; trial < 1500; trial++) {
        const first = runsOf();
        const second = first.map((r) => [...r] as [string, number]);
        const at = Math.floor(random() * second.length);
        if (random() < 0.5) second[at]![1] = (second[at]![1] % 3) + 1;
        else second[at]![0] = String((Number(second[at]![0]) + 1) % 10);
        if (valueOf(digitsOfRuns(first)) === valueOf(digitsOfRuns(second))) continue;
        c.pair();
        for (const runs of [first, second]) for (let k = 0; k < 3; k++) c.record(readOut(runs), valueOf(digitsOfRuns(runs)));
    }
    assert.ok(c.pairs > 1000, `${c.pairs} pairs`);
    assert.deepEqual(c.clash, [], c.clash.join('\n'));
});

test('@lesson the map, a word of no number: it stays in the key in its place -- generated pairs of numbers that differ only in such a word never share a key', () => {
    const random = seeded(1610);
    const c = collisions();
    const word = () => Array.from({ length: 2 + Math.floor(random() * 6) }, () => pick(random, LETTERS)).join('').toLowerCase();
    for (let trial = 0; trial < 1200; trial++) {
        const [head, tail] = [digitsOf(random, 3 + Math.floor(random() * 3)), digitsOf(random, 3 + Math.floor(random() * 3), '0123456789')];
        const [a, b] = [word(), word()];
        if (a === b || SPOKEN_WORDS.has(a) || SPOKEN_WORDS.has(b)) continue;
        c.pair();
        for (const w of [a, b]) for (let k = 0; k < 2; k++) c.record(`${grouped(head, random)} ${random() < 0.5 ? w : w.toUpperCase()} ${grouped(tail, random)}`, `${head}|${w}|${tail}`);
    }
    assert.ok(c.pairs > 1000, `${c.pairs} pairs`);
    assert.deepEqual(c.clash, [], c.clash.join('\n'));
});

test('@lesson the map, the national shape: the United States\' leading 1 and the United Kingdom\'s trunk 0 alone -- generated pairs of two national numbers that differ in a digit never share a key', () => {
    const random = seeded(1611);
    const c = collisions();
    for (let trial = 0; trial < 1500; trial++) {
        const r = random();
        // A British number with its trunk 0, an American one with or without its 1, or another.
        const first = r < 0.35 ? `0${pick(random, ['1', '2', '3', '5', '7', '8', '9'])}${digitsOf(random, 8 + Math.floor(random() * 2), '0123456789')}`
            : r < 0.7 ? `${random() < 0.5 ? '1' : ''}${digitsOf(random, 3, '23456789')}${digitsOf(random, 7, '23456789')}` : digitsOf(random, 7 + Math.floor(random() * 6));
        const second = changed(first, random);
        if (valueOf(first) === valueOf(second)) continue;
        c.pair();
        for (const digits of [first, second]) for (let k = 0; k < 2; k++) c.record(grouped(digits, random), valueOf(digits));
    }
    assert.ok(c.pairs > 1000, `${c.pairs} pairs`);
    assert.deepEqual(c.clash, [], c.clash.join('\n'));
});
