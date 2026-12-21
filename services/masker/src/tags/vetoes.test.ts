// The vetoes a masking honours, on canonicals small enough to read: a pair forbids its join in both orders and no other; past its vetoes,
// a call forbids every join of two identities and never a name's with its own; none given, none forbidden. And two persons' full names
// with no word in common, which the identity step reads as not the same: a word in common in any case, accent or hyphen, an initial as
// written, whatever the reading makes of its length, or a name of one word keeps two names from it, on a host of any language; its
// collations held under the bound its comparison states, at a canonical's bound, a checkpoint every PACE_UNITS of them; a name past its cap
// read by its canonical and the places it writes short as its form is. Every name is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { libraryWords } from '../ner/tokens.ts';
import { identify } from './identity.ts';
import { canonicalName } from './normalize.ts';
import { TEST_KEYS } from './testing/testKeys.ts';
import { PACE_UNITS, Units } from '../../../../packages/identity-classes/src/paced.ts';
import { whole } from '../../../../packages/identity-classes/src/testing/whole.ts';
import { fullNamesApartWork, shortPlaces, shortWords, vetoGuard, type VetoName } from './vetoes.ts';

/** The veto's comparison run whole. */
const fullNamesApart = (a: VetoName, b: VetoName): boolean => whole(fullNamesApartWork(a, b, new Units()));

const idOf = (canonical: string) => identify(TEST_KEYS, 'PERSON', canonical).id;
const pair = (a: string, b: string): readonly [string, string] => {
    const [x, y] = [idOf(a), idOf(b)];
    return x < y ? [x, y] : [y, x];
};

test('@lesson a veto forbids the join of its two identities, in both orders and under any name type, and no other join', () => {
    const guard = vetoGuard(TEST_KEYS, { pairs: [pair('merton', 'alice merton')], past: false });
    assert.deepEqual([guard.names('merton', 'alice merton'), guard.names('alice merton', 'merton')], [true, true]);
    assert.equal(guard.nameAndId('merton', identify(TEST_KEYS, 'ORGANIZATION', 'alice merton').id), true, 'a name\'s identity is one under every name type');
    assert.deepEqual([guard.names('walker', 'alice walker'), guard.names('merton', 'merton')], [false, false], 'another pair, and a name with its own');
    assert.equal(guard.none, false);
});

test('@lesson a call past its vetoes forbids every join of two identities, never a name\'s with its own; one of no veto, none', () => {
    const past = vetoGuard(TEST_KEYS, { pairs: [], past: true });
    assert.deepEqual([past.names('walker', 'alice walker'), past.nameAndId('alice walker', idOf('alice walker')), past.none], [true, false, false]);
    for (const none of [vetoGuard(TEST_KEYS, undefined), vetoGuard(TEST_KEYS, { pairs: [], past: false })]) {
        assert.deepEqual([none.names('merton', 'alice merton'), none.none], [false, true]);
    }
});

/** Whether two persons' names, as a page writes them, are kept apart: of their canonicals. */
const apart = (a: string, b: string) => fullNamesApart(canonicalName(a, 'PERSON'), canonicalName(b, 'PERSON'));

test('@lesson two persons\' full names with no word in common are kept apart, either way; a word in common, in any case, accent or hyphen, keeps them from it', () => {
    // Two persons a list names side by side: no word in common between their names, so never one person.
    assert.deepEqual([apart('Kalo Mine', 'Nevo Rumi'), apart('Nevo Rumi', 'Kalo Mine'), apart('Kalo Tavi Mine', 'Nevo Rumi')], [true, true, true]);
    assert.equal(apart('Kalo Mine', 'Nevo MINE'), false, 'a word in common in another case');
    assert.equal(apart('Kálo Mine', 'Kalo Rumi'), false, 'with an accent');
    assert.equal(apart('Nevo Mine-Rumi', 'Tavi Rumi'), false, 'a part of a hyphened word');
    assert.equal(apart('Nevo Mine-Rumi', 'Tavi Minerumi'), false, 'a hyphened word written together');
    assert.equal(apart('Nevo Mine-Tavi-Rumi', 'Kalo Minetavirumi'), false, 'a hyphened word of three parts written together');
    assert.equal(apart('Nevo Mølne-Rumi', 'Tavi Molnerumi'), false, 'a hyphened word written together, read without its accent');
    assert.equal(apart('Kalı Yılo', 'KALI YILO'), false, 'a dotless ı and its capital');
    assert.deepEqual([apart('Søvo Mølne', 'Sovo Molne'), apart('Kalo Młyn', 'Nevo Mlyn'), apart('Nevo Đuric', 'Tavi Duric')], [false, false, false],
        'letters with a stroke, which the canonical keeps');
    assert.equal(apart('Dævo Rumi', 'Daevo Kalo'), false, 'a ligature');
    assert.equal(apart('Kalo Mine Zed', 'Nevo Rumi Zed'), false, 'any word in common, though it names neither');
});

test('@lesson an initial is in common with the words it begins, and a name of one word, its titles and generational suffixes aside, is no full name; the rest are kept apart', () => {
    assert.equal(apart('K Rumi', 'Kalo Mine'), false, 'an initial');
    assert.equal(apart('K. T.', 'Nevo Tavi'), false, 'initials alone');
    assert.equal(apart('K Rumi', 'Nevo Mine'), true, 'an initial that begins none of the other\'s words');
    assert.equal(apart('Ø Rumi', 'Olo Mine'), false, 'an initial read without its accent');
    assert.deepEqual([apart('A. Rumi', 'Ævar Mine'), apart('Æ. Rumi', 'Aevo Kalo')], [false, false], 'an initial beginning a ligature, and a ligature\'s');
    assert.deepEqual([apart('Kal Mine', 'Kalo Rumi'), apart('Ka Mine', 'Kalo Rumi')], [true, true], 'a word that begins another, no initial');
    assert.equal(apart('Dr Rumi', 'Kalo Mine'), false, 'a title and one word');
    assert.equal(apart('Rumi', 'Kalo Mine'), false, 'one word');
    assert.deepEqual([apart('Rumi', 'Kalo Tavi Mine'), apart('Kalo Tavi Mine', 'Rumi')], [false, false], 'one word against three, either way');
    assert.equal(apart('Kalo Mine Jr', 'Nevo Rumi Jr'), true, 'a suffix in common, no word');
    assert.deepEqual([apart('Kalo Mine Jr Sr', 'Nevo Rumi Jr Sr'), apart('Kalo Mine III Jr', 'Nevo Rumi III Jr')], [true, true], 'every suffix in common, one after another');
});

/** A name as a page writes it, as the step reads a node: its canonical, the words its form writes as one character, and its form as written. */
const written = (form: string): VetoName => ({ canonical: canonicalName(form, 'PERSON'), initials: new Set<string>(), written: [form] });

/**
 * Each way the reading changes a word's length -- a fold that grows, a letter and its combining mark, a compatibility form, a hyphen --
 * in a pair of names whose one word in common it is: an initial as written and a name it begins, or a word and its parts.
 */
const LENGTHS: ReadonlyArray<readonly [string, string, string]> = [
    ['a fold that grows: ß, two letters through its capitals', 'ß. Neld', 'ßonra Vark'],
    ['the same, its capital, the other written in two letters', 'ẞ. Neld', 'Ssonra Vark'],
    ['a letter and its combining mark', 'E\u0301. Neld', 'Élan Vark'],
    ['the same, no stop after it', 'E\u0301 Neld', 'Élan Vark'],
    ['a capital whose small letter takes a mark', 'İ. Neld', 'Ilona Vark'],
    ['a compatibility form, one character the canonical writes as two letters', 'Ĳ. Neld', 'Ijsbrand Vark'],
    ['the same, of a letter and a mark', 'ǅ. Neld', 'Džemal Vark'],
    ['the same, written with a combining mark of its own', 'ǅ\u0301. Neld', 'Džemal Vark'],
    ['the same, no stop after it', 'ǅ\u0301 Neld', 'Džemal Vark'],
    ['a compatibility form of one letter, in full width', '\uFF29\uFF0E \uFF2E\uFF45\uFF4C\uFF44', 'Ivara Vark'],
    ['a hyphen between two initials', 'J.-P. Neld', 'Jean-Paul Vark'],
    ['a hyphen within a word, the word written together', 'Ivara Neld-Vark', 'Osten Neldvark'],
];

test('@lesson whether a word is an initial is read on it as written, before any fold: every way the reading changes its length, either way, on the host\'s languages', () => {
    // @lesson -- red with an initial read after the fold: a ß is two letters there, and the initial no initial.
    for (const [why, a, b] of LENGTHS) assert.deepEqual([fullNamesApart(written(a), written(b)), fullNamesApart(written(b), written(a))], [false, false], why);
    assert.deepEqual([apart('ß. Neld', 'ßonra Vark'), apart('ẞ. Neld', 'Ssonra Vark')], [false, false], 'the canonical alone, a ß one letter in it');
    // Two letters as written, no dot after them, are no initial, whatever a language reads them as; nor the canonical alone of one character.
    assert.deepEqual([fullNamesApart(written('IJ Neld'), written('Ijsbrand Vark')), apart('Ĳ. Neld', 'Ijsbrand Vark')], [true, true]);
    const vetoes = new URL('./vetoes.ts', import.meta.url).href;
    const normalize = new URL('./normalize.ts', import.meta.url).href;
    const paced = new URL('../../../../packages/identity-classes/src/paced.ts', import.meta.url).href;
    const runner = new URL('../../../../packages/identity-classes/src/testing/whole.ts', import.meta.url).href;
    for (const language of ['tr_TR.UTF-8', 'de_DE.UTF-8', 'C']) {
        const run = spawnSync(process.execPath, ['--input-type=module', '-e', `const { fullNamesApartWork } = await import(${JSON.stringify(vetoes)});`
            + ` const { Units } = await import(${JSON.stringify(paced)}); const { whole } = await import(${JSON.stringify(runner)});`
            + ` const fullNamesApart = (a, b) => whole(fullNamesApartWork(a, b, new Units()));`
            + ` const { canonicalName } = await import(${JSON.stringify(normalize)});`
            + ` const w = (f) => ({ canonical: canonicalName(f, 'PERSON'), initials: new Set(), written: [f] });`
            + ` process.stdout.write(JSON.stringify(${JSON.stringify(LENGTHS)}.map(([, a, b]) => [fullNamesApart(w(a), w(b)), fullNamesApart(w(b), w(a))])));`],
        { encoding: 'utf8', timeout: 60_000, env: { ...process.env, LANG: language, LC_ALL: language } });
        assert.equal(run.status, 0, run.stderr);
        assert.deepEqual(JSON.parse(run.stdout), LENGTHS.map(() => [false, false]), language);
    }
});

test('@lesson a word a full stop follows within a form is short, in common with the words it begins, its apostrophes joining it, each sign read through NFKC as the canonical reads it, either way; a particle or the form\'s end is no such stop', () => {
    // @lesson -- red with a short word read as one character alone, a form's words parted at its apostrophes, or a sign read as written:
    // "Iva. Nel." is no name of "Ivara Neldor", nor "K’A. Vark" of "K’Arvo Neld", whose canonicals are "ka vark" and "karvo neld".
    const both = (a: string, b: string) => [fullNamesApart(written(a), written(b)), fullNamesApart(written(b), written(a))];
    assert.deepEqual(both('Iva. Nel.', 'Ivara Neldor'), [false, false], 'an abbreviation');
    assert.deepEqual(both('Iva\uFF0E Nel\uFF0E', 'Ivara Neldor'), [false, false], 'its full stop in full width');
    assert.deepEqual(both('Iva\u2024 Nel', 'Ivara Neldor'), [false, false], 'a one dot leader');
    assert.deepEqual(both('Iva\u0301. Vark', 'Ivára Neld'), [false, false], 'an abbreviation ending with a combining mark');
    assert.deepEqual(both('K’A. Vark', 'K’Arvo Neld'), [false, false], 'joined by an apostrophe');
    assert.deepEqual(both("K'A. Vark", "K'Arvo Neld"), [false, false], 'a straight apostrophe');
    assert.deepEqual(both('K\uFF07A. Vark', 'K\uFF07Arvo Neld'), [false, false], 'a full-width apostrophe');
    assert.deepEqual(both('Iva Nel', 'Ivara Neldor'), [true, true], 'the control: no stop, two words that begin the other\'s, no initial');
    assert.deepEqual(both('Anna St. Clair', 'Stephen Doyle'), [true, true], 'a particle with its stop is a word of the name');
    assert.deepEqual(both('Osten Vark.', 'Ivara Varkonyi'), [true, true], 'a stop at the form\'s end is its edge');
    for (const end of ['Osten Vark.\u201D', 'Osten Vark.)', 'Osten Vark.\u0301', 'Osten Vark.\u02BC']) {
        assert.deepEqual(both(end, 'Ivara Varkonyi'), [true, true], `the edge before a sign the canonical drops: ${end}`);
    }
    // The canonical's own reading of a word's signs: an apostrophe of rule 6 however Unicode classes it, before the stop or twice, a digit.
    for (const [a, b] of [['Il\u02BC. Vark', 'Ilia Neld'], ['Il’. Vark', 'Ilia Neld'], ['\u0132\u02BC Neld', 'Ijsbrand Vark'], ['O’’N. Vark', 'Onelda Brix'],
        ['K9. Vark', 'K9xen Brix'], ['Iva\u2025 Varc', 'Ivara Vark'], ['Iva\u2026 Varc', 'Ivara Vark'], ['Dé. Varc', 'Dénis Vark']] as const) {
        assert.deepEqual(both(a, b), [false, false], `${a} | ${b}`);
    }
    // The form's end where the canonical sets it: a given name written after its surname is no end of the name.
    assert.deepEqual([both('Varc, Geo.', 'George Vark'), both('Geo. Varc', 'George Vark')], [[false, false], [false, false]], 'Last, First.');
});

/**
 * A name past its cap as the step reads it: its canonical, the words the canonical writes as one character, the words at the places its
 * form's marks keep -- the canonical another surface's where the coreference linked it --, and as its one form the canonical, which its
 * page writes in the form's place.
 */
const pastCap = (form: string, canonical = canonicalName(form, 'PERSON')): VetoName =>
    ({ canonical, initials: new Set(shortWords(shortPlaces(form, canonical), canonical)), written: [canonical] });

test('@lesson a name past its cap, read by its canonical and the places its form writes short, is kept apart from a name or not as its form is, either way: every pair of the lessons above on full names, initials, a word\'s length and a full stop, a title, a word written twice, a linked surface', () => {
    // @lesson -- red with marks that read another word than the veto's own reading of the form (tags/vetoes.ts, shortPlaces and shortWords):
    // a word's place counted otherwise, an empty word counted, or a place past the canonical's words read as one.
    const pairs: ReadonlyArray<readonly [string, string]> = [
        ['Kalo Mine', 'Nevo Rumi'], ['Kalo Tavi Mine', 'Nevo Rumi'], ['Kalo Mine', 'Nevo MINE'], ['Kálo Mine', 'Kalo Rumi'], ['Nevo Mine-Rumi', 'Tavi Rumi'],
        ['Nevo Mine-Rumi', 'Tavi Minerumi'], ['Nevo Mine-Tavi-Rumi', 'Kalo Minetavirumi'], ['Nevo Mølne-Rumi', 'Tavi Molnerumi'], ['Kalı Yılo', 'KALI YILO'],
        ['Søvo Mølne', 'Sovo Molne'], ['Kalo Młyn', 'Nevo Mlyn'], ['Nevo Đuric', 'Tavi Duric'], ['Dævo Rumi', 'Daevo Kalo'], ['Kalo Mine Zed', 'Nevo Rumi Zed'],
        ['K Rumi', 'Kalo Mine'], ['K. T.', 'Nevo Tavi'], ['K Rumi', 'Nevo Mine'], ['Ø Rumi', 'Olo Mine'], ['A. Rumi', 'Ævar Mine'], ['Æ. Rumi', 'Aevo Kalo'],
        ['Kal Mine', 'Kalo Rumi'], ['Ka Mine', 'Kalo Rumi'], ['Dr Rumi', 'Kalo Mine'], ['Rumi', 'Kalo Mine'], ['Rumi', 'Kalo Tavi Mine'], ['Kalo Mine Jr', 'Nevo Rumi Jr'],
        ['Kalo Mine Jr Sr', 'Nevo Rumi Jr Sr'], ['Kalo Mine III Jr', 'Nevo Rumi III Jr'],
        ...LENGTHS.map(([, a, b]) => [a, b] as const), ['IJ Neld', 'Ijsbrand Vark'], ['Iva. Nel.', 'Ivara Neldor'], ['Iva． Nel．', 'Ivara Neldor'],
        ['Iva\u2024 Nel', 'Ivara Neldor'], ['Ivá. Vark', 'Ivára Neld'], ['K’A. Vark', 'K’Arvo Neld'], ["K'A. Vark", "K'Arvo Neld"], ['K\uFF07A. Vark', 'K\uFF07Arvo Neld'],
        ['Iva Nel', 'Ivara Neldor'], ['Anna St. Clair', 'Stephen Doyle'],
        ...['Osten Vark.', 'Osten Vark.\u201D', 'Osten Vark.)', 'Osten Vark.\u0301', 'Osten Vark.\u02BC'].map((end) => [end, 'Ivara Varkonyi'] as const),
        ['Il\u02BC. Vark', 'Ilia Neld'], ['Il’. Vark', 'Ilia Neld'], ['\u0132\u02BC Neld', 'Ijsbrand Vark'], ['O’’N. Vark', 'Onelda Brix'], ['K9. Vark', 'K9xen Brix'],
        ['Iva\u2025 Varc', 'Ivara Vark'], ['Iva\u2026 Varc', 'Ivara Vark'], ['Dé. Varc', 'Dénis Vark'], ['Varc, Geo.', 'George Vark'], ['Geo. Varc', 'George Vark'],
        ['Dr. Geo. Varc', 'George Hollis'], ['Geo. Geo Varc', 'George Hollis'], ['Geo Geo. Varc', 'George Hollis'], ['Geo Varc', 'George Hollis'],
        ['Geo. Marguerite Alexandrina Philippa Constantina Leopoldina Rosalind Varc', 'George Hollis'],
    ];
    const apartBoth = (x: VetoName, y: VetoName) => [fullNamesApart(x, y), fullNamesApart(y, x)];
    for (const [a, b] of pairs) {
        assert.deepEqual(apartBoth(pastCap(a), written(b)), apartBoth(written(a), written(b)), `${a} past its cap | ${b}`);
        assert.deepEqual(apartBoth(pastCap(b), written(a)), apartBoth(written(b), written(a)), `${b} past its cap | ${a}`);
    }
    assert.deepEqual([apartBoth(pastCap('Geo. Varc'), written('George Hollis')), apartBoth(pastCap('Geo Varc'), written('George Hollis'))], [[false, false], [true, true]],
        'the control: the stop decides');
    assert.deepEqual([shortPlaces('Geo. Geo Varc', 'geo geo varc'), shortPlaces('Varc, Geo.', 'geo varc'), shortPlaces('Dr. Geo. Varc', 'dr geo varc')], [[0, 1], [0], [0, 1]]);
    // A surface the coreference linked to a longer name keeps the places of that name's canonical, which the step reads.
    assert.deepEqual(shortPlaces('Geo. Varc', 'geo marguerite varc'), [0]);
    assert.deepEqual(apartBoth(pastCap('Geo. Varc', 'geo marguerite varc'), written('George Hollis')), [false, false]);
    // A canonical at its most words, 512 of 1,023 bytes: its last place 511, within the marks; a place past its words reads none.
    const most = Array.from({ length: 512 }, (_, i) => (i === 511 ? 'z' : 'k')).join(' ');
    assert.deepEqual([Buffer.byteLength(most), shortPlaces(`${most.slice(0, -1)}Z.`, most).at(-1)], [1_023, 511]);
    assert.deepEqual(shortWords([0, 2, 7], 'geo marguerite varc'), ['geo', 'varc']);
});

test('@lesson the rule reads the same on a host of any language: the collation is named, not the host\'s, whose letters may be others', () => {
    // A process of its own for each language, which a collation of no named locale follows: ø, æ, ł and đ letters of their own, y an i.
    const vetoes = new URL('./vetoes.ts', import.meta.url).href;
    const normalize = new URL('./normalize.ts', import.meta.url).href;
    const paced = new URL('../../../../packages/identity-classes/src/paced.ts', import.meta.url).href;
    const runner = new URL('../../../../packages/identity-classes/src/testing/whole.ts', import.meta.url).href;
    const pairs = [['Søvo Mølne', 'Sovo Molne'], ['Dævo Rumi', 'Daevo Kalo'], ['Kalo Młyn', 'Nevo Mlyn'], ['Nevo Đuric', 'Tavi Duric'], ['Nevo Myne', 'Tavi Mine']];
    const expected = [false, false, false, false, true];
    assert.deepEqual(pairs.map(([a, b]) => apart(a!, b!)), expected, 'here');
    for (const language of ['da_DK.UTF-8', 'pl_PL.UTF-8', 'hr_HR.UTF-8', 'lt_LT.UTF-8']) {
        const run = spawnSync(process.execPath, ['--input-type=module', '-e', `const { fullNamesApartWork } = await import(${JSON.stringify(vetoes)});`
            + ` const { Units } = await import(${JSON.stringify(paced)}); const { whole } = await import(${JSON.stringify(runner)});`
            + ` const fullNamesApart = (a, b) => whole(fullNamesApartWork(a, b, new Units()));`
            + ` const { canonicalName } = await import(${JSON.stringify(normalize)}); const c = (n) => canonicalName(n, 'PERSON');`
            + ` process.stdout.write(JSON.stringify(${JSON.stringify(pairs)}.map(([a, b]) => fullNamesApart(c(a), c(b)))));`],
        { encoding: 'utf8', timeout: 60_000, env: { ...process.env, LANG: language, LC_ALL: language } });
        assert.equal(run.status, 0, run.stderr);
        assert.deepEqual(JSON.parse(run.stdout), expected, language);
    }
});

/** A soft hyphen: a sign no reader sees, which a page may hold anywhere in a word, where a line once broke it; the person model ends a word there, the canonical takes it out. */
const SOFT = '\u00AD';
/** The joiners, signs no reader sees that the person model reads within a word: the zero-width non-joiner and joiner. */
const [NONJOINER, JOINER] = ['\u200C', '\u200D'];

/** Whether two persons' names, as their pages write them, are kept apart, either way: as the step reads two nodes. */
const apartAsWritten = (a: string, b: string): boolean[] => [fullNamesApart(written(a), written(b)), fullNamesApart(written(b), written(a))];

/** One full name written twice, each word split at another place by `sign`: their canonicals "kalo var mine tti" and "ka lovar mi netti". */
const splitBy = (sign: string): readonly [string, string] => [`Kalo${sign}var Mine${sign}tti`, `Ka${sign}lovar Mi${sign}netti`];

/**
 * Two writings of one full name split at other places by signs no reader sees, every word, in four scripts: by joiners, one name; by soft
 * hyphens, which the canonical takes out, one canonical. And two persons. Apart or not.
 */
const SPLIT: ReadonlyArray<readonly [string, string, string, boolean]> = [
    ['Latin, zero-width non-joiners', ...splitBy(NONJOINER), false],
    ['Persian, zero-width non-joiners', 'سر\u200Cمین دال\u200Cوکا', 'سرم\u200Cین دا\u200Cلوکا', false],
    ['Devanagari, a joiner after a virama and non-joiners', `वेलान्${JOINER}तो का${NONJOINER}रि`, `वे${NONJOINER}लान्तो कारि`, false],
    ['Cyrillic, zero-width joiners', `Ро${JOINER}виан Леска${JOINER}рев`, `Рови${JOINER}ан Лес${JOINER}карев`, false],
    ['Latin, soft hyphens, one canonical', ...splitBy(SOFT), false],
    ['Cyrillic, soft hyphens, one canonical', `Ро${SOFT}виан Леска${SOFT}рев`, `Рови${SOFT}ан Лес${SOFT}карев`, false],
    ['the control: two persons', `Kalo${NONJOINER}var Mine${NONJOINER}tti`, `Ne${NONJOINER}vorin Ru${NONJOINER}mastel`, true],
];

/**
 * One full name, every word spelt as a language writes a letter otherwise (ü, ä, ö as ue, ae, oe, å as aa, þ as th, ü as y), and persons one
 * language reads alike: apart as the root reads them, but where a name writes both spellings; apart too, what no language reads as one, such
 * words whole and split by hyphens, such an initial. And two persons. Apart or not.
 */
const SPELT: ReadonlyArray<readonly [string, string, string, boolean]> = [
    ['ü, ue', 'Ülva Kürsel', 'Uelva Kuersel', true],
    ['ä, ae', 'Märel Säntvik', 'Maerel Saentvik', true],
    ['ö, oe', 'Jöla Höldner', 'Joela Hoeldner', true],
    ['å, aa', 'Åsvo Kårnel', 'Aasvo Kaarnel', true],
    ['þ, th', 'Þóvi Þorlen', 'Thovi Thorlen', true],
    ['ü, y', 'Ülva Kürsel', 'Ylva Kyrsel', true],
    ['one word so spelt', 'Ülva Zeno', 'Uelva Rumi', true],
    ['aa as å and ü as ue, written apart', 'Jürgen Haase', 'Juergen Håse', true],
    ['aa as å, other given names', 'Ralf Haase', 'Niels Håse', true],
    ['ü as y, other surnames', 'Jürgen Keller', 'Jyrgen Faber', true],
    ['one name writes both spellings, the word in common', 'Jürgen Haase-Håse', 'Pål Håse', false],
    ['declared: ø, oe', 'Søvo Mølnar', 'Soevo Moelnar', true],
    ['declared: a long vowel in one form alone', 'ユーコ・サトー', 'ユコ・サト', true],
    ['declared: a long vowel written as a vowel', 'ユーコ・サトー', 'ユウコ・サトウ', true],
    ['declared: small capitals', 'ᴋᴀʟᴏ ᴍɪɴᴇ', 'Kalo Mine', true],
    ['declared: Cyrillic and Latin', 'Нево Руми', 'Nevo Rumi', true],
    ['declared: Greek and Cyrillic', 'Πέτρος Νάκος', 'Пётр Наков', true],
    ['declared: words so spelt, whole and split by hyphens', 'Jöla-Mär Höld-Säntvik', 'Joelamaer Hoeldsaentvik', true],
    ['declared: an initial so spelt', 'Þ. Vark', 'Thora Nelde', true],
    ['the control: two persons', 'Kalo Mine', 'Nevo Rumi', true],
    ['the control: a mark alone after a stop, no word', 'Osten Vark.\u0301', 'Ivara Neld.\u0301', true],
    ['the control: a title written with a mark, no word', 'Dr\u0301. Kalo Mine', 'Dr\u0301. Nevo Rumi', true],
];

test('@lesson two writings of one full name split at other places by joiners, every word, are one name to the veto, in any script, the person model reading a joiner within a word; by soft hyphens, one canonical; declared, two names past their cap, read by their canonicals, stay apart', () => {
    // @lesson -- red with the forms unread, or every sign no reader sees read alike (tags/vetoes.ts, asRead): "kalo var mine tti" and "ka lovar
    // mi netti", no word in common, in Latin, Persian, Devanagari and Cyrillic; or a soft hyphen kept in the canonical, two writings two names.
    for (const [why, a, b, expected] of SPLIT) assert.deepEqual(apartAsWritten(a, b), [expected, expected], why);
    // A page writes the canonical in the place of a form past its cap, whose signs it read as spaces: two such hold no word in common, a
    // declared limit; one within its cap writes each word whole, which a run of the other's pieces writes too.
    const [x, y] = splitBy(NONJOINER);
    assert.deepEqual([fullNamesApart(pastCap(x), pastCap(y)), fullNamesApart(pastCap(y), pastCap(x))], [true, true], 'both past their cap');
    assert.deepEqual([fullNamesApart(pastCap(x), written(y)), fullNamesApart(written(y), pastCap(x))], [false, false], 'one past its cap');
});

// @lesson -- red with a full name counted on its canonical's words alone (tags/vetoes.ts, readingWork): "bron dvik", two words, kept apart
// from every name holding neither, though its form writes one word, which the veto never reads as a full name.
test('@lesson a name its form writes as one word, a joiner within it, is no full name: the veto keeps it apart from none; written with a space or a soft hyphen, which the person model reads as a word\'s end, two words, it is one', () => {
    assert.deepEqual(apartAsWritten(`Brön${NONJOINER}dvik`, 'Kalo Mine'), [false, false]);
    assert.deepEqual(apartAsWritten('Brön dvik', 'Kalo Mine'), [true, true], 'the control: two words');
    assert.deepEqual(apartAsWritten(`Brön${SOFT}dvik`, 'Kalo Mine'), [true, true], 'a soft hyphen ends a word');
    assert.deepEqual([apart(`Brön${NONJOINER}dvik`, 'Kalo Mine'), apart('Kalo Mine', `Brön${NONJOINER}dvik`)], [true, true], 'the control: its canonical alone, two words');
});

/** A node as the step reads it: its canonical a form's that its page writes, and the forms its pages write under its tag beside that one. */
const nodeOf = (form: string, ...under: string[]): VetoName => ({ canonical: canonicalName(form, 'PERSON'), initials: new Set<string>(), written: [form, ...under] });

// @lesson -- red with a name's words counted on every form of its node (tags/vetoes.ts, readingWork): "K. Mine", which the page's
// coreference wrote under the tag of a name written as one word, read as two words of it, and the pair kept from the judge.
test('@lesson a full name is counted on the forms that write it: a surname alone that the page\'s coreference writes under its tag leaves it a full name, kept apart from another, and a form of two words under the tag of one written as one word makes it none', () => {
    assert.deepEqual([fullNamesApart(nodeOf('Kalo Mine', 'Mine'), written('Nevo Rumi')), fullNamesApart(written('Nevo Rumi'), nodeOf('Kalo Mine', 'Mine'))], [true, true]);
    assert.deepEqual([fullNamesApart(nodeOf(`Kalo Mi${SOFT}ne`, 'Mine'), written('Nevo Rumi'))], [true], 'a form split by a sign, beside its surname');
    for (const under of ['K. Mine', 'Kalo M.']) {
        const x = nodeOf(`Kalo${JOINER}Mine`, under);
        assert.deepEqual([fullNamesApart(x, written('Nevo Rumi')), fullNamesApart(written('Nevo Rumi'), x)], [false, false], under);
    }
});

// @lesson -- red with the words of every form of a node read (tags/vetoes.ts, readingWork): the initial of "K. Mine", which the page's
// coreference wrote under the tag of "Kalo Mine", begins "Karl", a word in common, and the judge is asked of two persons.
test('@lesson a form the page\'s coreference writes under a full name\'s tag gives the name no word: its initial marks a word of the canonical short and no more, two persons kept apart', () => {
    for (const [x, y] of [[nodeOf('Kalo Mine', 'K. Mine'), 'Karl Rumi'], [nodeOf('Elena Hart', 'E. Hart'), 'Edgar Stone']] as const) {
        assert.deepEqual([fullNamesApart(x, written(y)), fullNamesApart(written(y), x)], [true, true], y);
    }
    assert.deepEqual(apartAsWritten('K. Mine', 'Karl Rumi'), [false, false], 'the control: a form that writes its canonical, its initial read');
    assert.deepEqual(apartAsWritten('Geo. Varc', 'George Hollis'), [false, false], 'the control: "Geo." read as a word written short, beginning "George"');
});

// @lesson -- red with the zero-width space dropped, or a name counted on its fewest words (tags/vetoes.ts, asRead, readingWork):
// "Kalo\u200BMine" one word, or "Kalo\u200DMine" beside "Kalo Mine", a name of one word, kept apart from none.
test('@lesson a full name stays full whatever one form writes: a zero-width space splits words, as the canonical and UAX #29 read it, and a form a sign no reader sees writes as one word strips nothing, each name kept apart from another', () => {
    assert.deepEqual(apartAsWritten('Kalo\u200BMine', 'Nevo Rumi'), [true, true], 'its one form split by a zero-width space');
    for (const under of ['Kalo\u200BMine', `Kalo${SOFT}Mine`, 'Kalo\u2060Mine', `Kalo${JOINER}Mine`]) {
        const x = nodeOf('Kalo Mine', under);
        assert.deepEqual([fullNamesApart(x, written('Nevo Rumi')), fullNamesApart(written('Nevo Rumi'), x)], [true, true], under);
    }
});

/**
 * `n` writings of a full name of two words, each one the canonical reads as `first second`: each letter small or capital, in full width
 * or not, which NFKC reads as the letter, and a space or a no-break space between the words; 4^8 * 2 of a name of eight letters.
 */
const writings = (first: string, second: string, n: number): string[] => Array.from({ length: n }, (_, i) => {
    let k = i;
    const letter = (c: string) => {
        const small = c.charCodeAt(0) - 0x61;
        const way = [c, c.toUpperCase(), String.fromCodePoint(0xff41 + small), String.fromCodePoint(0xff21 + small)][k % 4]!;
        k = Math.floor(k / 4);
        return way;
    };
    const words = [[...first].map(letter).join(''), [...second].map(letter).join('')];
    return words.join(k % 2 === 0 ? ' ' : String.fromCodePoint(0xa0));
});

// @lesson -- red with the most words taken by spreading the forms' counts into one call, which throws past some 125,000 arguments.
test('@lesson a name of as many forms as its pages write is read: 130,000 forms of one canonical, against another, kept apart', () => {
    // Measured on the mini, medians of five: 301 ms the comparison.
    const forms = writings('kalo', 'mine', 130_000);
    assert.equal(new Set(forms).size, 130_000, 'the control: as many forms');
    assert.deepEqual([...new Set(forms.filter((_, i) => i % 997 === 0).map((f) => canonicalName(f, 'PERSON')))], ['kalo mine'], 'the control: one canonical');
    const name: VetoName = { canonical: 'kalo mine', initials: new Set<string>(), written: forms };
    assert.doesNotThrow(() => fullNamesApart(name, written('Nevo Rumi')));
    assert.equal(fullNamesApart(name, written('Nevo Rumi')), true);
});

test('@lesson a sign Unicode lists as default ignorable splits a written word where the person model reads a word\'s end, and no other: two writings of one full name split at other places by one it reads within a word are one name to the veto; by any other, two, but the soft hyphen, which the canonical takes out', () => {
    // @lesson -- red with every such sign dropped, or none, or one read otherwise than the model's own words (tags/vetoes.ts, asRead): a word
    // a word joiner splits read as one, or one a joiner holds read as two -- of the 4,174 signs, 3,905 ends and 269 none; red with the soft
    // hyphen kept in the canonical: its two writings two names.
    const boundary = (sign: string) => libraryWords(`kalo${sign}mine`).length > 1;
    const signs: number[] = [];
    for (let c = 0; c <= 0x10ffff; c++) if ((c < 0xd800 || c > 0xdfff) && /^\p{Default_Ignorable_Code_Point}$/u.test(String.fromCodePoint(c))) signs.push(c);
    assert.deepEqual([0xad, 0x200b, 0x200c, 0x200d, 0x2060, 0xfe0f, 0xfeff, 0xe0001, 0x2065].map((c) => boundary(String.fromCodePoint(c))),
        [true, true, false, false, true, false, true, true, true],
        'the control: a soft hyphen, a zero-width space, a word joiner, a byte order mark, a tag and an unassigned code point end a word; the joiners and a variation selector none');
    assert.equal(signs.filter((c) => boundary(String.fromCodePoint(c))).length, 3_905, 'the control: the model\'s ends among the signs');
    const misread = signs.filter((c) => {
        const sign = String.fromCodePoint(c);
        return apartAsWritten(...splitBy(sign)).some((x) => x !== (c !== 0xad && boundary(sign)));
    });
    assert.equal(misread.length, 0, `${misread.length} of ${signs.length} read otherwise than the model: ${misread.slice(0, 12).map((c) => c.toString(16)).join(' ')}`);
});

test('@lesson a word one language spells as another is another word to the veto, as the root reads it: two full names so written apart stay apart, the administrator\'s link alone joining them; a name that writes both spellings holds the word in common with the other', () => {
    // @lesson -- red with a language's reading of every name (tags/vetoes.ts, fullNamesApartWork): "Jürgen Haase" and "Juergen Håse", written
    // apart, read as one through a language's search collation, the veto lifted with no writing of the two.
    for (const [why, a, b, expected] of SPELT) {
        assert.deepEqual(apartAsWritten(a, b), [expected, expected], why);
        assert.deepEqual([apart(a, b), apart(b, a)], [expected, expected], `the control, the canonicals alone: ${why}`);
    }
});

test('@lesson the forms\' signs and spellings read the same on a host of any language: every collation the veto reads is named, never the host\'s', () => {
    // @lesson -- red with the veto reading the host's collation where it names none (tags/vetoes.ts, BASE): the words of a pair read otherwise
    // on a host of another language.
    const pairs = [...SPLIT, ...SPELT];
    const expected = pairs.map(([, , , apartOrNot]) => [apartOrNot, apartOrNot]);
    assert.deepEqual(pairs.map(([, a, b]) => apartAsWritten(a, b)), expected, 'here');
    const vetoes = new URL('./vetoes.ts', import.meta.url).href;
    const normalize = new URL('./normalize.ts', import.meta.url).href;
    const paced = new URL('../../../../packages/identity-classes/src/paced.ts', import.meta.url).href;
    const runner = new URL('../../../../packages/identity-classes/src/testing/whole.ts', import.meta.url).href;
    for (const language of ['tr_TR.UTF-8', 'de_DE.UTF-8', 'da_DK.UTF-8', 'sv_SE.UTF-8', 'C']) {
        const run = spawnSync(process.execPath, ['--input-type=module', '-e', `const { fullNamesApartWork } = await import(${JSON.stringify(vetoes)});`
            + ` const { Units } = await import(${JSON.stringify(paced)}); const { whole } = await import(${JSON.stringify(runner)});`
            + ` const { canonicalName } = await import(${JSON.stringify(normalize)});`
            + ` const w = (f) => ({ canonical: canonicalName(f, 'PERSON'), initials: new Set(), written: [f] });`
            + ` const apart = (a, b) => whole(fullNamesApartWork(w(a), w(b), new Units()));`
            + ` process.stdout.write(JSON.stringify(${JSON.stringify(pairs)}.map(([, a, b]) => [apart(a, b), apart(b, a)])));`],
        { encoding: 'utf8', timeout: 60_000, env: { ...process.env, LANG: language, LC_ALL: language } });
        assert.equal(run.status, 0, run.stderr);
        assert.deepEqual(JSON.parse(run.stdout), expected, language);
    }
});

/** Units that keep their total. */
class Counted extends Units {
    total = 0;

    override count(n: number): void {
        this.total += n;
        super.count(n);
    }

    override spent(n: number): boolean {
        this.total += n;
        return super.spent(n);
    }
}

/** A name of words. */
const of = (words: readonly string[]) => words.join(' ');
const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
const TWO = Array.from({ length: 676 }, (_, i) => `${LETTERS[Math.floor(i / 26)]}${LETTERS[i % 26]}`);
/** The most initials, one-letter words of six alphabets, each compared as an initial: three collations a word of the other's. */
const INITIALS = [0x3b1, 0x430, 0x561, 0x10d0, 0x5d0, 0x628].flatMap((first) => Array.from({ length: 24 }, (_, i) => String.fromCodePoint(first + i))).slice(0, 144);

/**
 * A canonical holds at most 1,024 bytes (docs/architecture/formats/codec.md). Two canonicals' shapes at the bound, and whether the veto keeps them apart: its
 * most words, 512 of one letter each side; a word of the most letters against the most words, each run growing along them, in three
 * kinds; the most distinct words, 338 of two letters each side; the most initials against two words.
 */
const AT_THE_BOUND: ReadonlyArray<readonly [string, string, boolean]> = [
    [of(Array.from({ length: 512 }, () => 'k')), of(Array.from({ length: 512 }, () => 'n')), true],
    [of(['ka'.repeat(508), 'zz']), of(Array.from({ length: 512 }, (_, i) => (i % 2 === 0 ? 'k' : 'a'))).slice(0, 1_023), false],
    [of(['k'.repeat(1_018), 'zz']), of(Array.from({ length: 512 }, () => 'k')).slice(0, 1_023), false],
    [of([`${'k'.repeat(505)}z`, `${'k'.repeat(504)}y`]), of(Array.from({ length: 512 }, () => 'k')).slice(0, 1_023), false],
    [of(TWO.slice(0, 338)), of(TWO.slice(338)), true],
    [of(INITIALS), 'zz zy', true],
];

/**
 * The bound the comparison states, at the root: each distinct word of one against each of the other's, three collations at most, and
 * three for each step of a run from each, a run at most the other's words long: both ways.
 */
const rootBound = (x: readonly string[], y: readonly string[]): number => {
    const bound = (one: readonly string[], other: readonly string[]) => 3 * new Set(one).size * other.length * (1 + other.length);
    return bound(x, y) + bound(y, x);
};

/** The comparison of two names run checkpoint by checkpoint: its answer, its units in all, the most between two checkpoints, its time. */
function measured(a: VetoName, b: VetoName): { readonly apart: boolean; readonly units: number; readonly widest: number; readonly ms: number } {
    const units = new Counted();
    const started = performance.now();
    const work = fullNamesApartWork(a, b, units);
    let [widest, before] = [0, 0];
    for (let step = work.next(); ; step = work.next()) {
        [widest, before] = [Math.max(widest, units.total - before), units.total];
        if (step.done === true) return { apart: step.value, units: units.total, widest, ms: performance.now() - started };
    }
}

test('@lesson the veto compares each word of one name, once, with each of the other\'s and with each run of the other\'s words that begins it: its collations under the bound it states at a canonical\'s bound, a checkpoint every PACE_UNITS of them', () => {
    // Measured on the mini, medians of five: 0.3, 27, 54, 106 and 20 ms, the longest stretch between two checkpoints 0.3 ms, where the
    // identity step yields every YIELD_MS, 10 ms, of its work.
    for (const [a, b, expected] of AT_THE_BOUND) {
        for (const [p, q] of [[a, b], [b, a]] as const) {
            assert.ok(Buffer.byteLength(p) <= 1_024 && Buffer.byteLength(q) <= 1_024, 'the control: at the bound, not past it');
            const run = measured(p, q);
            assert.equal(run.apart, expected);
            assert.ok(run.ms < 1_000, `${Math.round(run.ms)} ms`);
            const [x, y] = [p.split(' '), q.split(' ')];
            assert.ok(run.units <= rootBound(x, y), `${run.units} collations`);
            // Two names apart: each word of one compared with each of the other's at least, the collations counted where they are made.
            if (expected) assert.ok(run.units >= new Set(x).size * y.length + new Set(y).size * x.length, `${run.units} collations at least`);
            // At most PACE_UNITS collations and the two of one step more between two checkpoints it yields at, or after the last.
            assert.ok(run.widest <= PACE_UNITS + 2, `${run.widest} collations between two checkpoints`);
        }
    }
});

/**
 * Every writing of `words` a page may give one full name: each space between two of them kept or a joiner in its place, one space kept at
 * least, so that each writes two words or more: 2^(n-1) - 1 forms.
 */
const segmentations = (words: readonly string[]): string[] => Array.from({ length: 2 ** (words.length - 1) - 1 }, (_, mask) =>
    words.reduce((form, word, at) => (at === 0 ? word : `${form}${(mask >> (at - 1)) & 1 ? NONJOINER : ' '}${word}`), ''));

// @lesson -- red with a list read for each form of a name (tags/vetoes.ts, readingWork), or a word read again for each form that holds it:
// the work grows with the forms, 4,095 of a name of thirteen words, past the bound its canonical's lists state.
test('@lesson a name its pages write in many ways is compared on its canonical\'s two lists, as held and as written, its forms giving words alone: two names of eight words and of thirteen, each written in all its ways as a full name, under the bound the comparison states for a name\'s distinct words and the other\'s two lists, a checkpoint every PACE_UNITS', () => {
    // A form writes its canonical's words, some written together where a sign no reader sees joins them: its words are runs of the canonical's
    // as written, a name's distinct words W (W + 1) / 2 at most, and the canonical's two lists hold every run of a form's. Each distinct word
    // of one against each word of the other's two lists, three collations at most, three a step of a run from each; each form read twice, its
    // initials then its words, a unit a code unit. Measured on the mini, medians of five: 7,137 and 316,793 units, 0.9 and 32 ms with 127 and 4,095 forms, most their reading.
    const thirteen = (words: readonly string[], more: readonly string[]) => [...words, ...more];
    for (const [x, y] of [
        [['al', 'be', 'ci', 'do', 'eu', 'fa', 'go', 'hi'], ['ko', 'lu', 'me', 'ni', 'ob', 'pa', 'qu', 'ru']],
        [thirteen(['al', 'be', 'ci', 'do', 'eu', 'fa', 'go', 'hi'], ['id', 'je', 'ka', 'le', 'mo']), thirteen(['ko', 'lu', 'me', 'ni', 'ob', 'pa', 'qu', 'ru'], ['sy', 'tz', 'uv', 'wx', 'yo'])],
    ] as const) {
        const named = (words: readonly string[]): VetoName => ({ canonical: words.join(' '), initials: new Set<string>(), written: segmentations(words) });
        const bound = (one: readonly string[], other: readonly string[]) => 2 * 3 * ((one.length * (one.length + 1)) / 2) * other.length * (1 + other.length);
        const read = (words: readonly string[]) => 2 * segmentations(words).reduce((units, form) => units + form.length, 0);
        assert.equal(segmentations(x).length, 2 ** (x.length - 1) - 1, 'the control: every way');
        const run = measured(named(x), named(y));
        assert.equal(run.apart, true);
        assert.ok(run.units <= bound(x, y) + bound(y, x) + read(x) + read(y), `${run.units} units, ${x.length} words`);
        assert.ok(run.widest <= PACE_UNITS + Math.max(...segmentations(x).map((form) => form.length)), `${run.widest} units between two checkpoints`);
        assert.ok(run.ms < 1_000, `${Math.round(run.ms)} ms`);
    }
});

test('@lesson a form read as its canonical adds two units a code unit, its initials and its words, and no collation: each name written in one form, its canonical the form\'s, compared at a canonical\'s bound and in Greek, two names apart and two not, a checkpoint every PACE_UNITS of them', () => {
    // @lesson -- red with a collation read past the root's for a name's forms (tags/vetoes.ts, fullNamesApartWork): two names of words not of
    // ASCII alone, apart at the root, compared again in each language a collation reads, past each form's units.
    const shapes: ReadonlyArray<readonly [string, string, boolean]> = [...AT_THE_BOUND, ['αβ γδ', 'αβ εζ', false], ['αβ αβ', 'γδ εζ', true]];
    const asWritten = (form: string): VetoName => ({ canonical: canonicalName(form, 'PERSON'), initials: new Set<string>(), written: [form] });
    for (const [a, b, expected] of shapes) {
        for (const [p, q] of [[a, b], [b, a]] as const) {
            assert.ok(Buffer.byteLength(p) <= 1_024 && Buffer.byteLength(q) <= 1_024, 'the control: at the bound, not past it');
            const [alone, read] = [measured(canonicalName(p, 'PERSON'), canonicalName(q, 'PERSON')), measured(asWritten(p), asWritten(q))];
            assert.deepEqual([alone.apart, read.apart], [expected, expected], `${p.slice(0, 12)} | ${q.slice(0, 12)}`);
            assert.ok(read.ms < 1_000, `${Math.round(read.ms)} ms`);
            assert.ok(read.widest <= PACE_UNITS + Math.max(p.length, q.length), `${read.widest} units between two checkpoints`);
            assert.equal(read.units - alone.units, 2 * (p.length + q.length), `${p.slice(0, 12)} | ${q.slice(0, 12)}: each name's one form read twice, a unit a code unit, no collation more`);
        }
    }
});

// @lesson -- red with a name's reading built at each comparison, or its forms read unpaced or uncounted, their initials among them
// (tags/vetoes.ts, readingWork): a node of thousands of forms read again at each pair it is in, in one stretch no question cuts.
test('@lesson a name of thousands of forms is read once however many comparisons read it, its forms twice, for their initials and their words, a unit a code unit and a checkpoint every PACE_UNITS of them: two names of 4,096 forms each, compared, read past each in the units its comparison alone takes, its widest stretch PACE_UNITS and a form', () => {
    // Measured on the mini, medians of five: the first comparison, both names read, 19.6 ms; each one after it, 0.01 ms.
    const [x, y] = [writings('kalo', 'mine', 4_096), writings('nevo', 'rumi', 4_096)];
    const named = (forms: readonly string[]): VetoName => ({ canonical: canonicalName(forms[0]!, 'PERSON'), initials: new Set<string>(), written: forms });
    const [a, b] = [named(x), named(y)];
    assert.deepEqual([new Set(x).size, new Set(y).size], [4_096, 4_096], 'the control: as many forms');
    const [alone, swapped] = [measured('kalo mine', 'nevo rumi'), measured('nevo rumi', 'kalo mine')];
    const first = measured(a, b);
    const again = [measured(a, b), measured(b, a)];
    assert.deepEqual([first.apart, ...again.map((run) => run.apart)], [true, true, true]);
    const read = [...x, ...y].reduce((units, form) => units + form.length, 0);
    assert.equal(first.units, alone.units + 2 * read, 'each form read twice, its initials then its words, a unit a code unit');
    assert.deepEqual(again.map((run) => run.units), [alone.units, swapped.units], 'read once: the comparison alone');
    assert.ok(first.widest <= PACE_UNITS + Math.max(...[...x, ...y].map((form) => form.length)), `${first.widest} units between two checkpoints`);
    assert.ok(first.ms < 1_000, `${Math.round(first.ms)} ms`);
});
