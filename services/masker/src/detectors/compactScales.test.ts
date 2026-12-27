import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMPACT_SCALES, LIST_CONJUNCTIONS, PERCENT_WORDS_AFTER, PERCENT_WORDS_BEFORE } from './cldrTables.ts';
import { listConjunctions, MORE_LOCALES, percentWords, pluralSamples, runtimeLanguages, scalesOf } from './compactScales.ts';

const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
const CAPITALS = LETTERS.toUpperCase();

/** The script and regional locales of the runtime's languages that it holds number formats of their own for, not its language's. */
function localesOfTheirOwn(): string[] {
    const scripts = new Intl.DisplayNames(['en'], { type: 'script', fallback: 'none' });
    const regions = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
    const subtags: string[] = [];
    for (const a of CAPITALS) for (const b of LETTERS) for (const c of LETTERS) for (const d of LETTERS) if (scripts.of(a + b + c + d) !== undefined) subtags.push(a + b + c + d);
    for (const a of CAPITALS) for (const b of CAPITALS) if (regions.of(a + b) !== undefined) subtags.push(a + b);
    return runtimeLanguages().flatMap((language) => subtags.map((subtag) => `${language}-${subtag}`))
        .filter((tag) => new Intl.NumberFormat(tag, { localeMatcher: 'lookup' }).resolvedOptions().locale === tag);
}

const writingsOf = (locales: readonly string[]): Set<string> => new Set(locales.flatMap(scalesOf));

// @lesson -- red with a script or regional locale left out of MORE_LOCALES whose compact scales add a writing to its language's, or with one
// there that adds none (compactScales.ts): "5 L" in Hindi's Latin script read as no scale; a locale read for nothing.
test('@lesson the extra locales are those of the runtime\'s own script and regional locales whose compact scales add a writing: every writing any of them gives is in the languages\' and theirs, and each adds one the others do not', () => {
    const own = localesOfTheirOwn();
    assert.ok(own.length > 0);
    for (const locale of MORE_LOCALES) assert.ok(own.includes(locale), locale);
    const held = writingsOf([...runtimeLanguages(), ...MORE_LOCALES]);
    for (const locale of own) for (const writing of writingsOf([locale])) assert.ok(held.has(writing), `${locale}: ${writing}`);
    for (const locale of MORE_LOCALES) {
        const without = writingsOf([...runtimeLanguages(), ...MORE_LOCALES.filter((other) => other !== locale)]);
        assert.ok([...writingsOf([locale])].some((writing) => !without.has(writing)), locale);
    }
});

// @lesson -- red with the languages a three-letter code names left unread (compactScales.ts, runtimeLanguages), with a plural form unasked
// (pluralSamples): "€2 miliony" and "2 мільёны" read as no scale, the reader taking 2; or with a writing's joiner kept, the Kannada trillion
// never found where a text drops it. The forms expected are the runtime's own for every number to thirty and three halves, read apart.
test('@lesson every compact scale the runtime\'s languages, of two letters or three, and the extra locales write, in every plural form, is held once, without its joiners', () => {
    const locales = [...runtimeLanguages(), ...MORE_LOCALES];
    assert.deepEqual(COMPACT_SCALES, [...writingsOf(locales)].sort(), 'cldrTables.ts as the runtime reads it: ./tools/node tools/cldr/tables.ts writes it again');
    const values = [...Array.from({ length: 31 }, (_, n) => n), 0.5, 1.5, 2.5];
    const written = new Set<string>();
    for (const locale of locales) for (const compactDisplay of ['short', 'long'] as const) {
        const format = new Intl.NumberFormat(locale, { notation: 'compact', compactDisplay, maximumFractionDigits: 1, useGrouping: false, numberingSystem: 'latn' });
        // Up to the quadrillions' thousands, as far as the compact forms asked go.
        for (let power = 3; power <= 15; power++) for (const value of values.filter((v) => v * 10 ** power < 10 ** 16)) {
            const writing = format.formatToParts(value * 10 ** power).filter((p) => p.type === 'compact').map((p) => p.value).join('').replace(/\p{Cf}/gu, '').trim();
            if (writing !== '') written.add(writing);
        }
    }
    assert.deepEqual([...written].filter((writing) => !COMPACT_SCALES.includes(writing)), [], 'every form the runtime writes of them');
    for (const writing of COMPACT_SCALES) assert.ok(!/\p{Cf}/u.test(writing) && writing === writing.trim() && writing !== '', writing);
    for (const writing of ['libo', 'Milliarde', 'Milliarden', 'millón', 'miliardo', 'milhão', 'mil', 'млн', 'Cr', 'miliony', 'milionů', 'мільёны', '\u0915\u0947',
        'ಟ್ರಿಲಿಯನ್']) assert.ok(COMPACT_SCALES.includes(writing), writing);
});

// @lesson -- red with a plural category's smallest number missed, or a number no compact form writes taken (compactScales.ts, SAMPLES):
// Arabic's and Maltese's "many" from eleven, Welsh's from six, never asked; Arabic's "zero" asked at 0, which a compact form writes as no scale.
test('@lesson each plural category the runtime\'s rules give a language is asked at its smallest integer from 1, and once at a half where a fraction\'s is apart', () => {
    assert.deepEqual(['ar', 'mt', 'cy', 'pl', 'en'].map(pluralSamples), [[1, 2, 3, 11, 100, 1.5], [1, 2, 3, 11, 20, 1.5], [1, 2, 3, 4, 6, 1.5], [1, 2, 5, 1.5], [1, 2, 1.5]]);
});

// @lesson -- red with the table's conjunctions other than the runtime writes them (cldrTables.ts, tools/cldr/tables.ts): two names a list's
// conjunction parts in a language read as one, or a word parting two that no list writes.
test('@lesson the conjunctions the masker reads are those the runtime writes between a list\'s two items in every language of its numbers, each once', () => {
    assert.deepEqual(LIST_CONJUNCTIONS, listConjunctions(), 'cldrTables.ts as the runtime reads it: ./tools/node tools/cldr/tables.ts writes it again');
    assert.ok(LIST_CONJUNCTIONS.includes('y') && LIST_CONJUNCTIONS.includes('and') && LIST_CONJUNCTIONS.includes('und'), 'the control: Spanish, English, German');
});

// @lesson -- red with the table's words other than the runtime writes them (cldrTables.ts, tools/cldr/tables.ts), with a plural form unasked
// -- "5 процентов" read as no percentage beside "1 процент" --, or with a word off its side of the number or without its language's space: a
// login "faiz45" or a house "Faiz 12" read as a percentage, which Azerbaijani writes "12 faiz".
test('@lesson the words of a percentage the masker reads are those the runtime writes in every language of its numbers, in every plural form, each once, on its side of the number and with its space', () => {
    assert.deepEqual({ after: PERCENT_WORDS_AFTER, before: PERCENT_WORDS_BEFORE }, percentWords(), 'cldrTables.ts as the runtime reads it: ./tools/node tools/cldr/tables.ts writes it again');
    for (const word of [' percent', ' per cent', ' por ciento', ' pour cent', ' prozent', ' процент', ' процента', ' процентов', ' faiz', 'শতাংশ']) assert.ok(PERCENT_WORDS_AFTER.includes(word), word);
    for (const word of ['yüzde ', 'ehuneko ']) assert.ok(PERCENT_WORDS_BEFORE.includes(word) && !PERCENT_WORDS_AFTER.some((after) => after.trim() === word.trim()), word);
    for (const word of [...PERCENT_WORDS_AFTER, ...PERCENT_WORDS_BEFORE]) assert.ok(/\p{L}/u.test(word) && !/ {2}|(?! )\s/u.test(word) && word === word.toLowerCase(), word);
    for (const word of PERCENT_WORDS_AFTER) assert.ok(!word.endsWith(' '), word);
    for (const word of PERCENT_WORDS_BEFORE) assert.ok(!word.startsWith(' '), word);
});
