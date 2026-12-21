// The span's extension: the NER's span widened over the title, the legal form and the generational suffix it left out,
// so that the canonical's rules do not depend on where the NER put its border.
//
// The cases' three span pairs (two identities with the extension, one without), their controls and their findings, each
// held to the extension measured apart where one was (services/masker/src/tags/testing/normalizationCases.ts); the border case of every rule, which with the extension leaves only the two declared rules
// depending on the border; a case for each piece of the rule no control holds alone; the range of a span; and the
// left-hand rule, a backward scan here, against the same rule as a regular expression on random texts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { NameType, Span } from '../entities.ts';
import { pinned } from '../../../../packages/gbtag/src/index.ts';
import { extendNameSpanOfPinned } from './extend.ts';
import { TITLES } from './lexicon.ts';
import { canonicalName } from './normalize.ts';
import { BORDERS, SPAN_CONTROLS, SPAN_PAIRS } from './testing/normalizationCases.ts';

/** The span of `part`, which must occur once in `sentence`. */
function at(sentence: string, part: string): Span {
    const start = sentence.indexOf(part);
    assert.ok(start >= 0 && sentence.indexOf(part, start + 1) < 0, `${JSON.stringify(part)} once in ${JSON.stringify(sentence)}`);
    return { start, end: start + part.length };
}

/** The text the canonical is taken from, once the NER's span of `part` is extended. */
function extended(sentence: string, part: string, type: NameType): string {
    const span = extendNameSpanOfPinned(pinned(sentence), at(sentence, part), type);
    return sentence.slice(span.start, span.end);
}

for (const p of SPAN_PAIRS) {
    test(`span pair ${p.label}: two identities with the extension, one without`, () => {
        const a = extended(p.a.sentence, p.a.ner, p.type);
        const b = extended(p.b.sentence, p.b.ner, p.type);
        assert.deepEqual([a, b], [p.a.extended, p.b.extended]);
        assert.notEqual(canonicalName(a, p.type), canonicalName(b, p.type));
        assert.equal(canonicalName(p.a.ner, p.type), canonicalName(p.b.ner, p.type));
        assert.equal(p.expect, 'two');
    });
}

/** What the extension gives on the findings with no extension measured apart: each a declared limit. */
const FINDINGS_MEASURED_HERE: Readonly<Record<string, string>> = {
    'finding-span-title-lowercase': 'j.r smith',
    'finding-span-form-lowercase': 'acme',
    'finding-span-verb-in-capitals': 'ACME LIMITED',
};

for (const c of SPAN_CONTROLS.filter((x) => !x.finding)) {
    test(`span control ${c.label}: ${JSON.stringify(c.sentence)} gives ${JSON.stringify(c.expectText)}`, () => {
        assert.equal(extended(c.sentence, c.ner, c.type), c.expectText);
        if (c.measured !== null) assert.equal(c.measured, c.expectText);
    });
}

for (const c of SPAN_CONTROLS.filter((x) => x.finding)) {
    const measured = c.measured ?? FINDINGS_MEASURED_HERE[c.label];
    test(`declared limit ${c.label}: ${JSON.stringify(c.sentence)} gives ${JSON.stringify(measured)}, not ${JSON.stringify(c.expectText)}`, () => {
        assert.notEqual(measured, c.expectText);
        assert.equal(extended(c.sentence, c.ner, c.type), measured);
    });
}

test('the span controls are 15 and the findings 5', () => {
    assert.deepEqual([SPAN_CONTROLS.filter((c) => !c.finding).length, SPAN_CONTROLS.filter((c) => c.finding).length], [15, 5]);
    assert.equal(SPAN_PAIRS.length, 3);
});

test('with the extension only two rules depend on the border, both declared: a company\'s possessive and a stray &', () => {
    const depends = (narrow: readonly [number, number], wide: readonly [number, number], sentence: string, type: NameType) => {
        const canonical = (s: readonly [number, number]) => {
            const x = extendNameSpanOfPinned(pinned(sentence), { start: s[0], end: s[1] }, type);
            return canonicalName(sentence.slice(x.start, x.end), type);
        };
        return canonical(narrow) !== canonical(wide);
    };
    for (const b of BORDERS) assert.equal(depends(b.narrow, b.wide, b.sentence, b.type), b.dependsWithExtension, b.rule);
    assert.deepEqual(BORDERS.filter((b) => b.dependsWithExtension).map((b) => b.rule), [
        '6 apostrophes: the possessive of a company, not trimmed',
        '7 ampersand: a stray one at the border',
    ]);
});

test('without the extension rules 3, 5 and 8 depend on the border too: what the extension buys', () => {
    const raw = (s: readonly [number, number], sentence: string, type: NameType) => canonicalName(sentence.slice(s[0], s[1]), type);
    for (const b of BORDERS) {
        assert.equal(raw(b.narrow, b.sentence, b.type) !== raw(b.wide, b.sentence, b.type), b.dependsWithoutExtension, b.rule);
    }
    assert.equal(BORDERS.filter((b) => b.dependsWithoutExtension).length, 7);
});

/** The suite's own cases: each a piece of the rule that no control of the cases holds alone. */
const H1_CONTROLS: readonly { label: string; sentence: string; ner: string; type: NameType; expect: string }[] = [
    { label: 'two titles, one after the other', sentence: 'Prof. Dr. Alice Walker paid.', ner: 'Alice Walker', type: 'PERSON', expect: 'Prof. Dr. Alice Walker' },
    { label: 'a title glued to the digits before it is the end of a longer word', sentence: 'TFR 00123MR SMITH', ner: 'SMITH', type: 'PERSON', expect: 'SMITH' },
    { label: 'a form a letter continues is a word', sentence: 'Acme Incubator opened.', ner: 'Acme', type: 'ORGANIZATION', expect: 'Acme' },
    { label: 'a form a dash and a letter continue is a word', sentence: 'Acme Co-op signed.', ner: 'Acme', type: 'ORGANIZATION', expect: 'Acme' },
    { label: 'a location is never extended', sentence: 'Mr. Paris Jr. Inc. arrived.', ner: 'Paris', type: 'LOCATION', expect: 'Paris' },
    { label: 'a roman numeral leaves its sentence\'s dot', sentence: 'I met John Smith II. He paid.', ner: 'John Smith', type: 'PERSON', expect: 'John Smith II' },
    { label: 'a suffix after a comma, before a comma', sentence: 'John Smith, Jr., signed.', ner: 'John Smith', type: 'PERSON', expect: 'John Smith, Jr.' },
    // @lesson -- a suffix after a comma that a line break follows is the name's, at the end of the text too: the last
    // line of a signature keeps its suffix.
    { label: 'a suffix after a comma, at the end of the text past a line break', sentence: 'Regards,\nReggie Langley, Sr\n', ner: 'Reggie Langley', type: 'PERSON', expect: 'Reggie Langley, Sr' },
    { label: 'forms stacked with a comma', sentence: 'Samsung Electronics Co., Ltd. reported.', ner: 'Samsung Electronics', type: 'ORGANIZATION', expect: 'Samsung Electronics Co., Ltd.' },
    { label: 'a form of another English-speaking country', sentence: 'Acme Pty Ltd signed.', ner: 'Acme', type: 'ORGANIZATION', expect: 'Acme Pty Ltd' },
    { label: 'an international form', sentence: 'Acme GmbH signed.', ner: 'Acme', type: 'ORGANIZATION', expect: 'Acme GmbH' },
    { label: 'a suffix in capitals, read in any case', sentence: 'PAID TO JOHN SMITH JR TODAY', ner: 'JOHN SMITH', type: 'PERSON', expect: 'JOHN SMITH JR' },
];

for (const c of H1_CONTROLS) {
    test(`span ${c.label}: ${JSON.stringify(c.sentence)} gives ${JSON.stringify(c.expect)}`, () => {
        assert.equal(extended(c.sentence, c.ner, c.type), c.expect);
    });
}

test('a suffix on the next line is the name\'s when it ends that line, and a job title\'s when a longer line begins with it', () => {
    // @lesson -- the suffix's rule reads the line: "Sr. Vice President" below "John Smith" is a job title's Sr., and
    // "John Smith, Jr." keeps its Jr. above a line of prose; a suffix is taken across a line break only when it ends
    // that line, since never taking one there would lose "Jr." alone below a name.
    const at = (sentence: string, ner: string) => {
        const span = extendNameSpanOfPinned(pinned(sentence), { start: 0, end: ner.length }, 'PERSON');
        assert.ok(sentence.startsWith(ner), ner);
        return sentence.slice(span.start, span.end);
    };
    const cases: ReadonlyArray<readonly [string, string, string]> = [
        // [text, the NER's span from its start, what the canonical is taken from]
        ['John Smith\nSr. Vice President', 'John Smith', 'John Smith'],
        ['John Smith\nJr.', 'John Smith', 'John Smith\nJr.'],
        ['John Smith, Jr.\nHe paid.', 'John Smith', 'John Smith, Jr.'],
        ['John Smith\r\nJr.', 'John Smith', 'John Smith\r\nJr.'],
        ['John Smith\r\nSr. Vice President', 'John Smith', 'John Smith'],
        ['John Smith, Jr.\r\nHe paid.', 'John Smith', 'John Smith, Jr.'],
        ['John Smith\nJr', 'John Smith', 'John Smith\nJr'],
        ['John Smith\nIII', 'John Smith', 'John Smith\nIII'],
        ['John Smith\nII. Background', 'John Smith', 'John Smith'],
        ['John Smith,\nJr.', 'John Smith', 'John Smith,\nJr.'],
        ['Robert Brown\nSr.  \nEngineering', 'Robert Brown', 'Robert Brown\nSr.'],
        // The span the model gave over the job title's Sr., as the real model does (score 0.995 on the gold set): cut.
        ['John Smith\nSr. Vice President', 'John Smith\nSr.', 'John Smith'],
        ['Robert Brown\nSr. Engineer', 'Robert Brown\nSr.', 'Robert Brown'],
        ['John Smith\r\nSr. Vice President', 'John Smith\r\nSr.', 'John Smith'],
        ['John Smith\nJr.', 'John Smith\nJr.', 'John Smith\nJr.'],
        // On the name's line: after a comma, not before a capitalised word or a number on the line.
        ['John Smith, Sr. Vice President, approved it.', 'John Smith', 'John Smith'],
        ['John Smith, Jr. He paid.', 'John Smith', 'John Smith'],
        ['John Smith, Jr. 2024', 'John Smith', 'John Smith'],
        ['John Smith, Jr. can help.', 'John Smith', 'John Smith, Jr.'],
        ['John Smith, Jr.; then Mary', 'John Smith', 'John Smith, Jr.'],
        ['John Smith Jr. He paid.', 'John Smith', 'John Smith Jr.'],
    ];
    for (const [sentence, ner, expect] of cases) assert.equal(at(sentence, ner), expect, JSON.stringify(sentence));
    // In a signature block, the suffix alone on its line, and the line after it a company.
    const block = 'Regards,\nJohn Smith\nJr.\nAcme Holdings PLC';
    const span = extendNameSpanOfPinned(pinned(block), { start: 9, end: 19 }, 'PERSON');
    assert.equal(block.slice(span.start, span.end), 'John Smith\nJr.');
});

test('a legal form written in words is taken whole, any spaces between its words, so the canonical is its code\'s', () => {
    const cases: ReadonlyArray<readonly [string, string, string, string]> = [
        ['We paid Halden Limited Liability Company today.', 'Halden', 'Halden Limited Liability Company', 'halden llc'],
        ['We paid Halden Public Limited Company today.', 'Halden', 'Halden Public Limited Company', 'halden plc'],
        ['Acme Limited  Liability\nCompany signed.', 'Acme', 'Acme Limited  Liability\nCompany', 'acme llc'],
        ['Acme Company Limited by Guarantee signed.', 'Acme', 'Acme Company Limited by Guarantee', 'acme clg'],
        ['Acme Limited liability matters.', 'Acme', 'Acme Limited', 'acme ltd'],
    ];
    for (const [sentence, ner, expect, canonical] of cases) {
        assert.equal(extended(sentence, ner, 'ORGANIZATION'), expect, sentence);
        assert.equal(canonicalName(expect, 'ORGANIZATION'), canonical, sentence);
    }
});

test('a span is a span of its text: [0, length) is taken, and any other range is refused', () => {
    assert.deepEqual(extendNameSpanOfPinned(pinned('Smith'), { start: 0, end: 5 }, 'PERSON'), { start: 0, end: 5 });
    assert.deepEqual(extendNameSpanOfPinned(pinned('Dr. Smith'), { start: 4, end: 9 }, 'PERSON'), { start: 0, end: 9 });
    for (const span of [{ start: -1, end: 3 }, { start: 0, end: 6 }, { start: 3, end: 3 }, { start: 4, end: 2 }, { start: 0.5, end: 3 }]) {
        assert.throws(() => extendNameSpanOfPinned(pinned('Smith'), span, 'PERSON'), RangeError, JSON.stringify(span));
    }
});

/** The left-hand rule as an end-anchored expression over the whole text before the span: the oracle. */
function prototypeStart(text: string, start: number): number {
    let s = start;
    for (;;) {
        const m = /([A-Za-z]+)(?:\.\s*|\s+)$/u.exec(text.slice(0, s));
        if (m === null || !TITLES.includes(m[1].toLowerCase()) || !/^\p{Lu}/u.test(m[1])) break;
        const before = [...text.slice(0, m.index)].pop() ?? '';
        if (/[\p{L}\p{M}\p{N}]/u.test(before)) break;
        s = m.index;
    }
    return s;
}

test('the left-hand rule is the end-anchored expression\'s on 20,000 random texts dense in titles, dots and spaces', () => {
    const pieces = ['Mr', 'Mrs', 'MR', 'mr', 'Dr', 'Prof', 'Sir', 'Dame', 'Mx', 'Ms', 'Miss', 'x', 'Smith', 'and', '.', ' ', '  ',
        '\t', '\n', '1', String.fromCodePoint(0xe9), String.fromCodePoint(0x301), String.fromCodePoint(0x1f600), ',', '-'];
    let seed = 20261027;
    const random = () => {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        return seed / 0x80000000;
    };
    let compared = 0;
    let widened = 0;
    for (let k = 0; k < 20_000; k += 1) {
        let text = '';
        const n = 1 + Math.floor(random() * 12);
        for (let j = 0; j < n; j += 1) text += pieces[Math.floor(random() * pieces.length)];
        if (random() < 0.5) text += ['Mr', 'Dr', 'MRS', 'Prof'][Math.floor(random() * 4)] + ['. ', '.', ' ', '\n'][Math.floor(random() * 4)];
        text += 'Walker';
        const start = text.length - 'Walker'.length;
        const got = extendNameSpanOfPinned(pinned(text), { start, end: text.length }, 'PERSON').start;
        assert.equal(got, prototypeStart(text, start), JSON.stringify(text));
        compared += 1;
        if (got < start) widened += 1;
    }
    assert.equal(compared, 20_000);
    assert.ok(widened > 3_000, `the texts exercised the extension: ${widened} widened`);
});
