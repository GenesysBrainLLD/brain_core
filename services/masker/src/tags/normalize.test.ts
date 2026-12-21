// The canonical of a name: which surfaces are one identity and which are two.
//
// Every pair of the cases, in four sets by what each holds -- the 45 of width, order, titles, particles,
// legal forms and marks, the 12 of a title before initials, legal forms and a type, the 25 of initials, full names and
// legal forms written otherwise, the 30 of glued titles, particles, possessives and a canonical's edges -- gives the
// expected outcome, through identify (the class and the canonical under the test key), and the canonical measured
// apart (services/masker/src/tags/testing/normalizationCases.ts). Then a pair for each rule no other pair reaches
// alone (rule 2's two halves, 5.1, 5.3, rule 3's bounds), the 17 forms of six names, and every declared limit,
// each pinned to its declared outcome: a limit that changes is a decision, never a quiet improvement.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { NameType } from '../entities.ts';
import { identify } from './identity.ts';
import { canonicalName, joinedAtLineEnds } from './normalize.ts';
import { TEST_KEYS } from './testing/testKeys.ts';
import { FINDINGS, PAIRS, PROOF3_FORMS, type Outcome } from './testing/normalizationCases.ts';

/** One identity or two: the commitments of the two canonicals, under their types' class, compared. */
function identities(a: string, typeA: NameType, b: string, typeB: NameType): Outcome {
    const x = identify(TEST_KEYS, typeA, canonicalName(a, typeA));
    const y = identify(TEST_KEYS, typeB, canonicalName(b, typeB));
    return x.commitment === y.commitment ? 'one' : 'two';
}

for (const p of PAIRS) {
    test(`pair ${p.label}: ${JSON.stringify(p.a)} (${p.typeA}) and ${JSON.stringify(p.b)} (${p.typeB}) are ${p.expect}`, () => {
        assert.equal(identities(p.a, p.typeA, p.b, p.typeB), p.expect);
    });
}

test('the pairs are 112, in four sets of 45, 12, 25 and 30', () => {
    const count = (set: string) => PAIRS.filter((p) => p.set === set).length;
    assert.deepEqual([PAIRS.length, count('first'), count('second'), count('third'), count('fourth')], [112, 45, 12, 25, 30]);
    assert.equal(new Set(PAIRS.map((p) => p.label)).size, PAIRS.length);
});

test('every pair has the canonicals measured apart', () => {
    const wrong = PAIRS.filter((p) => canonicalName(p.a, p.typeA) !== p.canonicalA || canonicalName(p.b, p.typeB) !== p.canonicalB)
        .map((p) => p.label);
    assert.deepEqual(wrong, []);
});

/** The suite's own pairs: each holds a rule that no pair of the cases holds alone. */
const H1_PAIRS: readonly { label: string; a: string; b: string; typeA: NameType; typeB: NameType; expect: Outcome }[] = [
    // Rule 2's trim: without it the leading space hides the title from rule 5.
    { label: 'h1-rule2-trim-before-title', a: ' Dr. Alice Walker ', b: 'Alice Walker', typeA: 'PERSON', typeB: 'PERSON', expect: 'one' },
    // Rule 2's collapse: a line break inside a name, which rule 3 reads only once it is a space.
    { label: 'h1-rule2-collapse-before-inversion', a: 'Walker, Mary\nAnn', b: 'Mary Ann Walker', typeA: 'PERSON', typeB: 'PERSON', expect: 'one' },
    // Rule 5.1 alone: an abbreviated given name with its dot and a vowel ("Thos." for Thomas) is not a full name.
    { label: 'h1-rule5-1-abbreviated-given-name', a: 'Mr. Thos. Brown', b: 'Mrs. Thos. Brown', typeA: 'PERSON', typeB: 'PERSON', expect: 'two' },
    // Rule 5.3 alone: a single letter with a vowel and no dot.
    { label: 'h1-rule5-3-single-letter', a: 'Mr A Walker', b: 'Mrs A Walker', typeA: 'PERSON', typeB: 'PERSON', expect: 'two' },
    // Rule 3's bound: four words after the comma are not a given name, so nothing is turned around.
    { label: 'h1-rule3-four-words-not-inverted', a: 'Smith, John Paul George Ringo', b: 'John Paul George Ringo Smith', typeA: 'PERSON', typeB: 'PERSON', expect: 'two' },
    // Rule 3's letters: a part with a digit is not a name.
    { label: 'h1-rule3-digit-not-inverted', a: 'Walker 2nd, Alice', b: 'Alice Walker 2nd', typeA: 'PERSON', typeB: 'PERSON', expect: 'two' },
    // Rule 3, the three parts: the suffix stays last.
    { label: 'h1-rule3-three-parts', a: 'Walker, Alice, III', b: 'Alice Walker III', typeA: 'PERSON', typeB: 'PERSON', expect: 'one' },
    // Rule 8 codes every trailing form, one after the other, each in its own spelling.
    { label: 'h1-rule8-stacked-forms-each-spelled', a: 'Acme Company Limited', b: 'Acme Co. Ltd.', typeA: 'ORGANIZATION', typeB: 'ORGANIZATION', expect: 'one' },
];

for (const p of H1_PAIRS) {
    test(`pair ${p.label}: ${JSON.stringify(p.a)} and ${JSON.stringify(p.b)} are ${p.expect}`, () => {
        assert.equal(identities(p.a, p.typeA, p.b, p.typeB), p.expect);
    });
}

test('the 17 forms of six names are 6 identities, the companies and Alice Walker Ltd kept apart', () => {
    assert.equal(PROOF3_FORMS.length, 17);
    const canonicals = new Set(PROOF3_FORMS.map(([surface, type]) => canonicalName(surface, type)));
    assert.deepEqual([...canonicals].sort(), ['acme corp', 'acme inc', 'acme llc', 'alice walker', 'alice walker ltd', 'zoe muller']);
    const ids = new Set(PROOF3_FORMS.map(([surface, type]) => identify(TEST_KEYS, type, canonicalName(surface, type)).id));
    assert.equal(ids.size, 6);
});

for (const f of FINDINGS) {
    test(`declared limit ${f.label}: ${JSON.stringify(f.a)} and ${JSON.stringify(f.b)} fold, as measured`, () => {
        assert.equal(f.conservative, 'two');
        assert.equal(identities(f.a, f.typeA, f.b, f.typeB), f.measured);
        assert.deepEqual([canonicalName(f.a, f.typeA), canonicalName(f.b, f.typeB)], [f.canonicalA, f.canonicalB]);
    });
}

/** The declared limits that no pair above holds, each pinned to its declared outcome. */
const DECLARED: readonly { label: string; a: string; b: string; typeA: NameType; typeB: NameType; expect: Outcome; why: string }[] = [
    { label: 'company-possessive-kept', a: "Acme's", b: 'Acme', typeA: 'ORGANIZATION', typeB: 'ORGANIZATION', expect: 'two',
        why: "rule 6a is a person's: for a company 's is often the name" },
    { label: 'stray-ampersand-at-the-border', a: 'Acme &', b: 'Acme', typeA: 'ORGANIZATION', typeB: 'ORGANIZATION', expect: 'two',
        why: 'rule 7 reads a lone & as and' },
    { label: 'saint-abbreviated', a: 'St. Louis', b: 'Saint Louis', typeA: 'LOCATION', typeB: 'LOCATION', expect: 'two',
        why: 'an abbreviation is not expanded' },
    { label: 'initials-run-together', a: 'JRR', b: 'J.R.R.', typeA: 'PERSON', typeB: 'PERSON', expect: 'two',
        why: 'the dots become spaces, so the letters are three words' },
    { label: 'turkish-capitals', a: 'I' + String.fromCodePoint(0x15e) + 'IK', b: 'I' + String.fromCodePoint(0x15f, 0x131) + 'k',
        typeA: 'PERSON', typeB: 'PERSON', expect: 'two', why: 'the lowercase is locale-independent: the dotless i stays itself' },
    { label: 'invisible-inside-a-name', a: 'Ali' + String.fromCodePoint(0x200b) + 'ce Walker', b: 'Alice Walker',
        typeA: 'PERSON', typeB: 'PERSON', expect: 'two', why: 'a zero-width space is punctuation to rule 9, a space' },
    { label: 'ligature-oe', a: String.fromCodePoint(0x152) + 'uvre Ltd', b: 'Oeuvre Ltd', typeA: 'ORGANIZATION', typeB: 'ORGANIZATION',
        expect: 'two', why: 'NFKC does not decompose the ligature' },
];

for (const d of DECLARED) {
    test(`declared limit ${d.label}: ${JSON.stringify(d.a)} and ${JSON.stringify(d.b)} are ${d.expect} (${d.why})`, () => {
        assert.equal(identities(d.a, d.typeA, d.b, d.typeB), d.expect);
    });
}

test('"Smith, John Jr." is John Smith Jr.: the suffix of the second part goes at the end, one identity with the other forms', () => {
    // A suffix after a "Last, First" form's given name ends the name, as it ends "John Smith Jr.": rule 3 moves the
    // given name before the surname and leaves the suffix last, one identity with "Smith, John, Jr.".
    const forms = ['Smith, John Jr.', 'John Smith Jr.', 'Smith, John, Jr.', 'Smith, John Jr', 'SMITH, JOHN JR.'];
    assert.deepEqual(forms.map((f) => canonicalName(f, 'PERSON')), Array(forms.length).fill('john smith jr'));
    assert.equal(new Set(forms.map((f) => identify(TEST_KEYS, 'PERSON', canonicalName(f, 'PERSON')).id)).size, 1);
    assert.equal(canonicalName('Smith, John Paul Jr.', 'PERSON'), 'john paul smith jr');
    assert.equal(canonicalName('Walker, Alice III', 'PERSON'), 'alice walker iii');
    // What stays: a suffix alone is no given name, four words are no "Last, First", and a place is never turned.
    assert.equal(canonicalName('Smith, Jr.', 'PERSON'), 'smith jr');
    assert.equal(canonicalName('Smith, John Paul George Jr.', 'PERSON'), 'smith john paul george jr');
    assert.equal(canonicalName('Paris, Texas II', 'LOCATION'), 'paris texas ii');
});

test('a legal form in words is its code, on a closed list: a Limited Liability Company is an LLC, a Public Limited Company a PLC', () => {
    // Written out, a legal form is its code: "halden limited liability co" or "halden public ltd co" would be another
    // identity than "Halden LLC", and the span's extension would take "Halden Limited" alone, a third.
    const one: ReadonlyArray<readonly [string, string, string]> = [
        ['Halden Limited Liability Company', 'Halden LLC', 'halden llc'], ['Halden Public Limited Company', 'Halden PLC', 'halden plc'],
        ['Acme Limited Liability Partnership', 'Acme LLP', 'acme llp'], ['Acme Limited Partnership', 'Acme L.P.', 'acme lp'],
        ['Acme Limited Liability Limited Partnership', 'Acme LLLP', 'acme lllp'],
        ['Acme Professional Limited Liability Company', 'Acme PLLC', 'acme pllc'],
        ['Acme Community Interest Company', 'Acme CIC', 'acme cic'], ['Acme Unlimited Liability Company', 'Acme ULC', 'acme ulc'],
        ['Acme Unlimited Liability Corporation', 'Acme ULC', 'acme ulc'], ['Acme Designated Activity Company', 'Acme DAC', 'acme dac'],
        ['Acme Company Limited by Guarantee', 'Acme CLG', 'acme clg'], ['ACME LIMITED  LIABILITY\nCOMPANY', 'acme llc', 'acme llc'],
    ];
    for (const [words, code, canonical] of one) {
        assert.deepEqual([canonicalName(words, 'ORGANIZATION'), canonicalName(code, 'ORGANIZATION')], [canonical, canonical], words);
    }
    assert.equal(canonicalName('Acme Limited Liability Company, Inc.', 'ORGANIZATION'), 'acme llc inc');
    // Two forms stay two companies, a word alone stays a word, a name of two codes is left out, and only a company's.
    assert.notEqual(canonicalName('Halden Limited Liability Company', 'ORGANIZATION'), canonicalName('Halden Limited', 'ORGANIZATION'));
    assert.deepEqual(['Acme Company', 'Acme Liability', 'Acme Private Limited', 'Liability Company'].map((s) => canonicalName(s, 'ORGANIZATION')),
        ['acme co', 'acme liability', 'acme private ltd', 'liability co']);
    assert.equal(canonicalName('Halden Limited Liability Company', 'PERSON'), 'halden limited liability company');
});

test('the sentence\'s period after an undotted form is not the identity\'s: "Halden LLC." is "Halden LLC"', () => {
    assert.equal(canonicalName('Halden LLC.', 'ORGANIZATION'), canonicalName('Halden LLC', 'ORGANIZATION'));
    assert.equal(canonicalName('Halden LLC.', 'ORGANIZATION'), 'halden llc');
});

test('a surface with no letter and no digit has the empty canonical, and a name made of digits keeps them', () => {
    assert.equal(canonicalName('...', 'PERSON'), '');
    assert.equal(canonicalName('(,)', 'ORGANIZATION'), '');
    assert.equal(canonicalName('3M', 'ORGANIZATION'), '3m');
    assert.equal(canonicalName('7-Eleven Inc.', 'ORGANIZATION'), '7 eleven inc');
});

test('declared: the canonical is not a fixed point where rule 5 read the word as written, so a canonical is never canonicalized again', () => {
    // Rule 5 judges a given name on its dashes and capitals, which the canonical no longer has: "Walker-Smith" alone
    // after a title, "Jean–P" and "TOM" keep the title, and their canonicals, read again, lose it. Nothing reads a
    // canonical through canonicalName: the registry keeps it, and the ml1_ pairs take it as it is.
    const all = [...PAIRS.flatMap((p) => [[p.a, p.typeA], [p.b, p.typeB]] as const), ...PROOF3_FORMS];
    const moved = [...new Set(all.map(([surface, type]) => [canonicalName(surface, type), type] as const)
        .filter(([canonical, type]) => canonicalName(canonical, type) !== canonical).map(([canonical]) => canonical))].sort();
    assert.deepEqual(moved, ['mr jean p dupont', 'mr tom jones', 'mr walker smith', 'mrs jean p dupont', 'mrs walker smith']);
    assert.equal(canonicalName('mr tom jones', 'PERSON'), 'tom jones');
});

test('rule 5 counts a dashed group\'s letters with its marks aside: "Mr. J" and U+0301 "-Paul Smith" keeps its title, as "Mr. J-Paul Smith" does', () => {
    // @lesson -- a letter with its marks is one letter, as docs/architecture/formats/tags.md's rule 5 counts a group's letters: read as code points,
    // J and U+0301 would be a full given name, the title would go, and the name would take another identity.
    const mark = (cp: number) => String.fromCodePoint(cp);
    assert.equal(canonicalName(`Mr. J${mark(0x301)}-Paul Smith`, 'PERSON'), 'mr j paul smith');
    assert.equal(canonicalName('Mr. J-Paul Smith', 'PERSON'), 'mr j paul smith');
    assert.equal(canonicalName(`Mrs. Q${mark(0x303)}-Anne Smith`, 'PERSON'), 'mrs q anne smith');
    assert.equal(identify(TEST_KEYS, 'PERSON', canonicalName(`Mr. J${mark(0x301)}-Paul Smith`, 'PERSON')).id,
        identify(TEST_KEYS, 'PERSON', canonicalName('Mr. J-Paul Smith', 'PERSON')).id);
});

test('@lesson a soft hyphen goes from the canonical with the line\'s break that follows it, which a reader sees only where a line breaks the word it parts: one name with it and without', () => {
    // @lesson -- red with a soft hyphen read as other punctuation (rule 9): the name it parts takes another canonical, another identity;
    // red with the line's break after it kept: the word it parts at a line's end is two words.
    for (const type of ['PERSON', 'ORGANIZATION', 'LOCATION'] as const) {
        for (const text of ['Zel\u00ADvian Okoro', 'Zel\u00AD\nvian Okoro', 'Zel\u00AD \r\n  vian Okoro']) assert.equal(canonicalName(text, type), canonicalName('Zelvian Okoro', type), `${type} ${JSON.stringify(text)}`);
    }
    assert.equal(canonicalName('Zel-vian Okoro', 'PERSON'), 'zel vian okoro', 'the control: a hyphen a reader sees parts two words');
    assert.equal(canonicalName('Zel\u00AD vian Okoro', 'PERSON'), 'zel vian okoro', 'the control: a space on its line stays');
});

test('@lesson a word a hyphen at a line\'s end breaks is written whole, the white space about the line\'s end with it; a hyphen inside a line, a dash or one no letter follows stays', () => {
    // @lesson -- red with a hyphen read as hyphenation inside a line or before a number, a dash read as one, or the white space after the
    // line's end kept.
    assert.equal(joinedAtLineEnds('Zel-\nvian Okoro'), 'Zelvian Okoro');
    for (const end of ['\r\n', '\u2028', '\n  ', ' \n', '\u2010\n']) assert.equal(joinedAtLineEnds(`Zel${end.startsWith('\u2010') ? '' : '-'}${end}vian`), 'Zelvian', JSON.stringify(end));
    for (const text of ['Zel-vian', 'Zelvian Okoro', 'Zel -\nvian', 'Zel-\n2024', 'Zel\u2014\nvian']) assert.equal(joinedAtLineEnds(text), null, JSON.stringify(text));
});

test('@lesson every hyphen Unicode lists but the non-breaking one, and neither middle dot, in any script, a soft one too, breaks a word at a line\'s end; before a capital after a small letter it is a compound\'s own, in capitals hyphenation', () => {
    // @lesson -- red with the hyphen-minus and the hyphen alone read: an Armenian, a Mongolian, a full-width or a small hyphen at a line's
    // end leaves the word in two; red with the next letter's case unread: "Anna-Maria", a compound broken at its own hyphen, is joined into
    // another name; red with the case read in capitals too: "ZEL-VIAN" stays two words; red with the soft hyphen unread here.
    for (const h of ['\u058A', '\u1806', '\u2E17', '\uFE63', '\uFF0D', '\u00AD']) assert.equal(joinedAtLineEnds(`Zel${h}\nvian Okoro`), 'Zelvian Okoro', JSON.stringify(h));
    assert.equal(joinedAtLineEnds('\u0536\u0565\u056C\u058A\n\u057E\u056B\u0561\u0576'), '\u0536\u0565\u056C\u057E\u056B\u0561\u0576', 'an Armenian word, its next letter in lower case');
    assert.equal(joinedAtLineEnds('\u05E9\u05DE\u05D5-\n\u05D0\u05DC'), '\u05E9\u05DE\u05D5\u05D0\u05DC', 'a script of no cases: every letter may follow');
    for (const text of ['Anna-\nMaria Rossi', 'Kessel-\nMarr', 'Zel\u2011\nvian', 'Zel\u30FB\nvian']) assert.equal(joinedAtLineEnds(text), null, JSON.stringify(text));
    for (const [text, whole] of [['ZEL-\nVIAN OKORO', 'ZELVIAN OKORO'], ['\u0417\u0415\u041B-\n\u0412\u0418\u0410\u041D', '\u0417\u0415\u041B\u0412\u0418\u0410\u041D'],
        ['\u13A0\u13A1-\n\u13A2\u13A3', '\u13A0\u13A1\u13A2\u13A3'], ['ZEL\u01C5-\nVIAN', 'ZEL\u01C5VIAN']] as const) assert.equal(joinedAtLineEnds(text), whole, `in capitals: ${JSON.stringify(text)}`);
    assert.equal(joinedAtLineEnds('Ada-\n\u01C5ana'), null, 'a letter of title case after a small one: a compound\'s');
    assert.equal(joinedAtLineEnds('ZE\u0301-\nVIAN OKORO'), 'ZE\u0301VIAN OKORO', 'in capitals, a capital\'s mark between it and the hyphen');
    assert.equal(joinedAtLineEnds('Zel-\u0085vian'), 'Zelvian', 'the next line, a line\'s end of its own');
});

