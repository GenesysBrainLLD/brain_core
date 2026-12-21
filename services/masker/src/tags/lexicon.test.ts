// The lexicon of the canonical, in its English-only form: the lists as they are, and what each Italian item left out
// costs. The Italian words are built at run time here, since the tree carries none (gate 8).
//
// The five articulated prepositions are no surname particles, so a title before one of them goes when a word follows:
// "Mr." and "Mrs." of one such surname fold into one identity -- the price, pinned below; the same word read as an
// English given name is one identity with its title, as English reads it. The Italian company forms are no legal forms:
// their spellings split, and the extension leaves them out, so two Italian companies of one name that the NER cuts
// short fold into the bare name.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pinned } from '../../../../packages/gbtag/src/index.ts';
import { extendNameSpanOfPinned } from './extend.ts';
import { GENERATIONAL_SUFFIXES, LEGAL_FORMS, SURNAME_PARTICLES, TITLES, legalFormPattern } from './lexicon.ts';
import { canonicalName } from './normalize.ts';

/** The five Italian articulated prepositions, which the particles leave out, built here. */
const ITALIAN_PARTICLES = [['del', 'la'], ['del', 'le'], ['del', 'lo'], ['deg', 'li'], ['de', 'i']].map((p) => p.join(''));
const capitalised = (w: string) => w[0].toUpperCase() + w.slice(1);

test('the titles and the generational suffixes are rule 5\'s, lowercase and without a dot', () => {
    assert.deepEqual(TITLES, ['mr', 'mrs', 'ms', 'miss', 'mx', 'dr', 'prof', 'sir', 'dame']);
    assert.deepEqual(GENERATIONAL_SUFFIXES, ['jr', 'sr', 'ii', 'iii', 'iv']);
});

test('the particles of names English text carries, without the five Italian articulated prepositions', () => {
    const design = ['de', 'di', 'da', 'del', ...ITALIAN_PARTICLES, 'des', 'du', 'dos', 'das', 'van', 'von', 'der', 'den', 'ter',
        'ten', 'le', 'la', 'mac', 'mc', 'st', 'ste', 'saint', 'sainte', 'al', 'el', 'bin', 'ibn', 'bint', 'abu', 'ben', 'bat', 'ap',
        'af', 'zu', 'vom', 'zum', 'zur'];
    assert.deepEqual([...SURNAME_PARTICLES].sort(), design.filter((p) => !ITALIAN_PARTICLES.includes(p)).sort());
    assert.equal(SURNAME_PARTICLES.length, 36);
    for (const p of ITALIAN_PARTICLES) assert.ok(!SURNAME_PARTICLES.includes(p));
});

test('every list is lowercase letters, each word once; a form\'s words one space apart', () => {
    for (const list of [TITLES, GENERATIONAL_SUFFIXES, SURNAME_PARTICLES, LEGAL_FORMS.map((f) => f.code)]) {
        assert.equal(new Set(list).size, list.length);
        for (const word of list) assert.match(word, /^[a-z]+$/u);
    }
    const words = LEGAL_FORMS.flatMap((f) => f.words);
    assert.equal(new Set(words).size, words.length);
    for (const word of words) assert.match(word, /^[a-z]+(?: [a-z]+)*$/u);
});

test('the legal forms: the English and international ones, other countries\' forms, no Italian one', () => {
    const codes = LEGAL_FORMS.map((f) => f.code);
    for (const code of ['inc', 'corp', 'ltd', 'llc', 'lp', 'llp', 'co', 'plc', 'gmbh', 'ag', 'kg', 'bv', 'nv', 'sa', 'sas']) {
        assert.ok(codes.includes(code), `an English or international form: ${code}`);
    }
    for (const code of ['lllp', 'pllc', 'cic', 'ulc', 'dac', 'clg', 'pty', 'pte', 'pvt', 'sdn', 'bhd', 'se', 'sarl']) {
        assert.ok(codes.includes(code), `a form of another country: ${code}`);
    }
    for (const code of ['srl', 'spa', 'snc']) assert.ok(!codes.includes(code), `the Italian ${code}`);
    assert.deepEqual(LEGAL_FORMS.filter((f) => f.words.length > 0).map((f) => [f.code, ...f.words]), [
        ['inc', 'incorporated'], ['corp', 'corporation'], ['co', 'company'], ['ltd', 'limited'],
        // The forms in words, a closed list: what each code abbreviates.
        ['llc', 'limited liability company'], ['llp', 'limited liability partnership'], ['lp', 'limited partnership'],
        ['lllp', 'limited liability limited partnership'], ['pllc', 'professional limited liability company'],
        ['plc', 'public limited company'], ['cic', 'community interest company'],
        ['ulc', 'unlimited liability company', 'unlimited liability corporation'], ['dac', 'designated activity company'],
        ['clg', 'company limited by guarantee'],
    ]);
});

test('a form\'s spellings: its words, and its code\'s letters each with an optional dot, never with spaces', () => {
    const llc = new RegExp(`^${legalFormPattern(LEGAL_FORMS.find((f) => f.code === 'llc')!)}$`, 'u');
    for (const spelling of ['llc', 'llc.', 'l.l.c', 'l.l.c.', 'l.lc']) assert.match(spelling, llc);
    for (const spelling of ['l. l. c.', 'll', 'llcc', 'l..l.c']) assert.doesNotMatch(spelling, llc);
    const co = new RegExp(`^${legalFormPattern(LEGAL_FORMS.find((f) => f.code === 'co')!)}$`, 'u');
    for (const spelling of ['co', 'co.', 'company']) assert.match(spelling, co);
    // A form in words: any spaces between them, a line break among them; a word missing or another between, no form.
    const plc = new RegExp(`^${legalFormPattern(LEGAL_FORMS.find((f) => f.code === 'plc')!)}$`, 'u');
    for (const spelling of ['public limited company', 'public  limited\ncompany', 'plc', 'p.l.c.']) assert.match(spelling, plc);
    for (const spelling of ['public limited', 'limited company', 'public limited liability company', 'publiclimited company']) {
        assert.doesNotMatch(spelling, plc);
    }
});

test('what dropping each Italian particle costs: "Mr." and "Mrs." of such a surname fold', () => {
    for (const particle of ITALIAN_PARTICLES) {
        const surname = `${capitalised(particle)} Rovere`;
        assert.equal(canonicalName(`Mr. ${surname}`, 'PERSON'), canonicalName(`Mrs. ${surname}`, 'PERSON'), particle);
    }
    // A particle kept keeps them apart: the rule the five do not reach.
    assert.notEqual(canonicalName('Mr. Del Rovere', 'PERSON'), canonicalName('Mrs. Del Rovere', 'PERSON'));
});

test('what dropping them gains: one of them read as a given name goes with its title, as English reads it', () => {
    const given = capitalised(ITALIAN_PARTICLES[0]);
    assert.equal(canonicalName(`Dr. ${given} Reese`, 'PERSON'), canonicalName(`${given} Reese`, 'PERSON'));
});

test('what dropping the Italian legal forms costs: their spellings split, and the extension leaves them out', () => {
    assert.deepEqual(['Acme S.p.A.', 'Acme SpA', 'Acme S.r.l.', 'Acme Srl', 'Acme S.n.c.', 'Acme Snc'].map((s) => canonicalName(s, 'ORGANIZATION')),
        ['acme s p a', 'acme spa', 'acme s r l', 'acme srl', 'acme s n c', 'acme snc']);
    for (const [sentence, form] of [['Acme S.p.A. signed.', 'S.p.A.'], ['Acme Srl signed.', 'Srl']] as const) {
        const span = extendNameSpanOfPinned(pinned(sentence), { start: 0, end: 4 }, 'ORGANIZATION');
        assert.equal(sentence.slice(span.start, span.end), 'Acme', form);
    }
    // The French S.A.S., kept, codes the Italian spelling of the same letters too.
    assert.equal(canonicalName('Acme S.a.s.', 'ORGANIZATION'), 'acme sas');
});
