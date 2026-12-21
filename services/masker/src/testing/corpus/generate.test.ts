// The corpus the masker is measured on: the same seed gives the same bytes, and the frozen v1 is that seed's (its
// sha256 pinned here, so a change to the generator that would move v1 is red); a different seed gives different texts;
// every gold span inside its text, in order and apart, with its core and affixes inside it; the floors (documents,
// half of each kind in each split, the test split's entities, casings and lengths); every phenomenon planted in both
// splits; no text a gate would refuse; the twins of the kind proof1; and the checks the generator holds its own gold to, each
// red on the mistake it is there for.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { scanText } from '../../../../../tools/english/check.ts';
import { DocumentBuilder } from './builder.ts';
import { ENTITY_TYPES, SPLITS, checkCorpus, corpusJsonl, type CorpusDocument } from './corpus.ts';
import { LONG, VERY_LONG, cleanText, generateCorpus, goldMistakes } from './generate.ts';
import { decode } from './names.ts';
import { Prng } from './prng.ts';
import { ibanValid, luhnValid, routingValid } from './values.ts';

/** The seed of the frozen v1, and the sha256 of its JSONL: the bytes the masker's measures are made on. */
const V1_SEED = 'h1-corpus-v1';
const V1_SHA256 = '673b4affc2e637c993d284413a0dee9efa650ed1568ecacab02761801923c162';

const corpus = generateCorpus(V1_SEED);
const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');
const ofSplit = (split: string): CorpusDocument[] => corpus.filter((d) => d.split === split);

test('the same seed gives the same bytes, and the frozen v1 is the bytes of its seed', () => {
    const jsonl = corpusJsonl(corpus);
    assert.equal(corpusJsonl(generateCorpus(V1_SEED)), jsonl);
    assert.equal(sha256(jsonl), V1_SHA256);
});

test('a different seed gives different texts, but for the twins of the kind proof1, which are fixed texts', () => {
    const other = generateCorpus('h1-corpus-another-seed');
    assert.equal(other.length, corpus.length);
    let different = 0;
    corpus.forEach((d, i) => {
        assert.equal(other[i].id, d.id, 'the same documents, by id and in order');
        if (d.kind === 'proof1') assert.equal(other[i].text, d.text, d.id);
        else if (other[i].text !== d.text) different++;
    });
    assert.equal(different, corpus.filter((d) => d.kind !== 'proof1').length, 'every other text differs');
});

test('the PRNG is xoshiro128**, on the SHA-256 of its seed: the published first words of state (1, 2, 3, 4), and the seeding, against an oracle of its own', () => {
    // The algorithm's own known answers (Blackman and Vigna's published implementation, state 1, 2, 3, 4).
    const known = new Prng([1, 2, 3, 4]);
    assert.deepEqual(Array.from({ length: 6 }, () => known.next()), [11520, 0, 5927040, 70819200, 2031721883, 1637235492]);
    // The seeding: SHA-256 of "gb-corpus/1", NUL, "pin", four big-endian words; the words computed by a Python
    // implementation written apart from this module.
    const seeded = new Prng('pin');
    assert.deepEqual(Array.from({ length: 4 }, () => seeded.next()), [3962793762, 1747745563, 2130153337, 3116654269]);
    assert.throws(() => new Prng([0, 0, 0, 0]), /all-zero/);
    const q = new Prng('draws');
    const seen = new Set<number>();
    for (let i = 0; i < 10_000; i++) {
        const n = q.int(7);
        assert.ok(Number.isInteger(n) && n >= 0 && n < 7);
        seen.add(n);
    }
    assert.equal(seen.size, 7);
});

test('every gold span is inside its text, in order and apart, with its core and affixes inside it, and the strict reader takes the corpus', () => {
    assert.deepEqual(checkCorpus(JSON.parse(`[${corpusJsonl(corpus).trim().split('\n').join(',')}]`) as unknown[]), corpus);
    for (const d of corpus) {
        let previousEnd = -1;
        for (const e of d.entities) {
            assert.ok(e.start >= 0 && e.end <= d.text.length && e.start < e.end, `${d.id}: in the text`);
            assert.ok(e.start > previousEnd, `${d.id}: in order, with a character between two entities`);
            previousEnd = e.end;
            assert.ok((ENTITY_TYPES as readonly string[]).includes(e.type));
            const named = e.type === 'PERSON' || e.type === 'ORGANIZATION';
            assert.equal(e.core !== undefined, named, `${d.id}: a core exactly on a name`);
            assert.equal(e.affixes !== undefined, named, `${d.id}: affixes exactly on a name`);
            assert.equal(e.detail !== undefined, e.type === 'IDENTIFIER', `${d.id}: a detail exactly on an identifier`);
            if (e.core !== undefined) {
                const [c0, c1] = e.core;
                assert.ok(c0 >= e.start && c1 <= e.end && c0 < c1, `${d.id}: the core inside`);
                for (const a of e.affixes ?? []) {
                    assert.ok(a.start >= e.start && a.end <= e.end, `${d.id}: the affix inside`);
                    assert.ok(a.end <= c0 || a.start >= c1, `${d.id}: the affix apart from the core`);
                }
            }
        }
        assert.ok(previousEnd < d.text.length, `${d.id}: the text ends after its last entity`);
    }
});

test('the floors: about 800 documents, 50/50 by document in every kind, and in the test split the floors of entities, casings and lengths', () => {
    assert.ok(corpus.length >= 800, String(corpus.length));
    const kinds = new Set(corpus.map((d) => d.kind));
    for (const k of kinds) {
        assert.equal(corpus.filter((d) => d.kind === k && d.split === 'dev').length, corpus.filter((d) => d.kind === k && d.split === 'test').length, k);
    }
    const test = ofSplit('test');
    const count = (type: string): number => test.reduce((n, d) => n + d.entities.filter((e) => e.type === type).length, 0);
    const floors: Record<string, number> = {
        PERSON: 1000, ORGANIZATION: 400, LOCATION: 300, EMAIL: 150, PHONE: 150, AMOUNT: 150, ADDRESS: 150, IDENTIFIER: 150,
        DOMAIN: 100, DOB: 60, CARD: 60,
    };
    for (const [type, floor] of Object.entries(floors)) assert.ok(count(type) >= floor, `${type}: ${count(type)} under ${floor}`);
    const details = new Set(test.flatMap((d) => d.entities.flatMap((e) => (e.detail === undefined ? [] : [e.detail]))));
    assert.deepEqual([...details].sort(), ['account', 'iban', 'nino', 'routing', 'sortcode', 'ssn', 'vat']);
    assert.ok(test.filter((d) => d.text === d.text.toLowerCase() && d.phenomena.includes('lowercase')).length >= 80, 'all-lowercase documents');
    assert.ok(test.filter((d) => d.phenomena.includes('uppercase-lines')).length >= 40, 'documents with uppercase lines');
    assert.ok(test.filter((d) => d.text.split('\n').some((l) => /[A-Z]{3}/.test(l) && l === l.toUpperCase())).length >= 40, 'uppercase lines, read off the text');
    assert.ok(test.filter((d) => d.text.length >= LONG).length >= 20 && test.filter((d) => d.text.length >= VERY_LONG).length >= 10);
    for (const d of corpus) {
        assert.equal(d.phenomena.includes('long'), d.text.length >= LONG, d.id);
        assert.equal(d.phenomena.includes('very-long'), d.text.length >= VERY_LONG, d.id);
    }
});

test('every phenomenon of the corpus is planted, in both splits', () => {
    const required = [
        'title', 'title-glued', 'title-undotted', 'title-case', 'suffix', 'suffix-comma', 'legal-form', 'legal-form-double',
        'legal-form-comma', 'inverted-name', 'partial-first-name', 'partial-surname', 'partial-title-surname', 'possessive',
        'hyphenated-name', 'apostrophe-name', 'diacritics', 'name-also-word', 'name-also-month', 'name-also-place', 'place-also-name',
        'invented-name', 'surname-particle', 'initials', 'lowercase', 'uppercase-lines', 'long', 'very-long', 'multi-line-address',
        'postcode-alone', 'domain-in-url', 'domain-co-uk', 'bare-sum', 'amount-word', 'amount-slang', 'amount-code', 'dob',
        'proof1-T2', 'proof1-T6', 'proof1-T7', 'double-space',
        'neg-year-beside-payment', 'neg-date', 'neg-store-order-number', 'neg-payment-method', 'neg-legal-form-alone', 'neg-job-title',
        'neg-sr-job-title', 'neg-greeting-closing', 'neg-month-weekday-name', 'neg-sentence-start-word', 'neg-word-also-name',
        'neg-title-alone', 'neg-card-last-four', 'neg-quantity',
    ];
    for (const split of SPLITS) {
        const planted = new Set(ofSplit(split).flatMap((d) => d.phenomena));
        for (const p of required) assert.ok(planted.has(p), `${split}: ${p}`);
    }
    const origins = new Set(corpus.flatMap((d) => d.phenomena.filter((p) => p.startsWith('origin-'))));
    assert.ok(origins.size >= 20, `names of ${origins.size} origins`);
});

test('the names a word or a month also is are written in both uses, each its own gold', () => {
    const words = ['Will', 'May', 'June', 'Bill', 'Mark', 'Rose', 'Grace', 'Hope'];
    for (const w of words) {
        const asName = corpus.some((d) => d.entities.some((e) => e.type === 'PERSON' && d.text.slice(...(e.core ?? [e.start, e.end])).split(' ')[0] === w));
        const asWord = corpus.some((d) => new RegExp(`(^|[^\\p{L}])${w}([^\\p{L}]|$)`, 'iu').test(d.text.split('').map((c, i) => (d.entities.some((e) => i >= e.start && i < e.end) ? '#' : c)).join('')));
        assert.ok(asName, `${w} as a name`);
        assert.ok(asWord, `${w} as a word, in no entity`);
    }
});

test('no emitted text carries what gate 8 refuses, and the generator\'s check sees each of it', () => {
    for (const d of corpus) assert.deepEqual(scanText(d.id, d.text), [], d.id);
    // The control: the check is the gate's own, and red on each thing it refuses.
    assert.equal(cleanText('Alice Walker paid $1,250.75.'), true);
    // Each built at run time, since gate 8 reads this file too: two markers, two grave vowels.
    const marker = ['ch', 'e'].join('');
    const marker2 = ['so', 'no'].join('');
    for (const bad of [`the invoice ${marker} was paid`, `${marker2} here`, `caf${String.fromCodePoint(0xe8)}`, `${String.fromCodePoint(0xc0)} bientot`]) {
        assert.equal(cleanText(bad), false, bad);
    }
});

test('the identifiers and cards carry valid check digits, and the diacritics are the decoded marks', () => {
    for (const d of corpus) {
        for (const e of d.entities) {
            const v = d.text.slice(e.start, e.end);
            const digits = v.replace(/[^0-9]/g, '');
            if (e.type === 'CARD') assert.ok(luhnValid(digits), `${d.id}: ${v}`);
            if (e.detail === 'iban') assert.ok(ibanValid(v.replace(/ /g, '').toUpperCase()), `${d.id}: ${v}`);
            if (e.detail === 'routing') assert.ok(routingValid(digits), `${d.id}: ${v}`);
            if (e.detail === 'vat') {
                let sum = 0;
                for (let i = 0; i < 7; i++) sum += Number(digits[i]) * (8 - i);
                assert.equal((sum + Number(digits.slice(7))) % 97, 0, `${d.id}: ${v}`);
            }
        }
    }
    assert.equal(decode("Jos{e'} Mu{n~}oz"), `Jos${String.fromCodePoint(0xe9)} Mu${String.fromCodePoint(0xf1)}oz`);
    // The six diacritics the corpus writes, each in some name of it, in both splits.
    for (const split of SPLITS) {
        const text = ofSplit(split).map((d) => d.text).join('');
        for (const cp of [0xe9, 0xeb, 0xfc, 0xf8, 0xf1, 0xe7]) assert.ok(text.includes(String.fromCodePoint(cp)), `${split}: U+${cp.toString(16)}`);
    }
    assert.ok(corpus.some((d) => d.text.includes('Zorabel Nuvvik') || d.text.includes('zorabel nuvvik')), 'the invented name the windows\' lessons put across a cut');
    assert.throws(() => decode('{e`}'), /no character/);
});

test('the kind proof1\'s texts: T2 and T6 as written, T7 with its first name alone after the full name', () => {
    const twin = (p: string): CorpusDocument => {
        const d = ofSplit('test').find((x) => x.phenomena.includes(p) && !x.phenomena.includes('proof1-variant'));
        assert.ok(d !== undefined, p);
        return d;
    };
    const spans = (d: CorpusDocument): string[] => d.entities.map((e) => `${e.type}:${d.text.slice(e.start, e.end)}`);
    const t2 = twin('proof1-T2');
    assert.equal(t2.text, 'Alice Walker met Bob Stone. Later Alice called Bob about the Paris office.\n');
    assert.deepEqual(spans(t2), ['PERSON:Alice Walker', 'PERSON:Bob Stone', 'PERSON:Alice', 'PERSON:Bob', 'LOCATION:Paris']);
    const t6 = twin('proof1-T6');
    assert.equal(t6.text, 'ALICE WALKER, alice walker and Alice  Walker signed the Acme Corp contract.\n');
    assert.deepEqual(spans(t6), ['PERSON:ALICE WALKER', 'PERSON:alice walker', 'PERSON:Alice  Walker', 'ORGANIZATION:Acme Corp']);
    const t7 = twin('proof1-T7');
    assert.deepEqual(spans(t7), ['PERSON:Maria Bianchi', 'AMOUNT:1,250.75 euros', 'PERSON:Maria', 'ADDRESS:10 Rome Road, London N1 9GU']);
    assert.equal(ofSplit('dev').filter((d) => d.kind === 'proof1').every((d) => d.phenomena.includes('proof1-variant')), true);
});

test('the gold read back against its text: a title, a suffix or a legal form left outside its name, and one name split in two, are each caught', () => {
    for (const d of corpus) assert.deepEqual(goldMistakes(d), [], d.id);
    const doc = (write: (b: DocumentBuilder) => void): CorpusDocument => {
        const b = new DocumentBuilder();
        write(b);
        return b.build('x', 'dev', 'probe');
    };
    const person = (b: DocumentBuilder, text: string): void => {
        b.name('PERSON', [{ text, role: 'core' }]);
    };
    assert.match(goldMistakes(doc((b) => { b.text('Prof. '); person(b, 'Wang'); b.text(' said.\n'); }))[0], /title before/);
    assert.match(goldMistakes(doc((b) => { person(b, 'John Smith'); b.text(', Jr. said.\n'); }))[0], /suffix after/);
    assert.match(goldMistakes(doc((b) => { b.name('ORGANIZATION', [{ text: 'Acme', role: 'core' }]); b.text(' Ltd said.\n'); }))[0], /legal form after/);
    assert.match(goldMistakes(doc((b) => { person(b, 'Rose'); b.text(' '); person(b, 'Tran'); b.text(' said.\n'); }))[0], /split in two/);
    // The controls: the job title Sr. VP is no suffix, a postcode's 7DR no title, affixes inside the span no mistake.
    assert.deepEqual(goldMistakes(doc((b) => { person(b, 'Maria Lopez'); b.text(', Sr. VP of Sales\n'); })), []);
    assert.deepEqual(goldMistakes(doc((b) => { b.text('Leeds LS1 7DR. '); person(b, 'Mehta'); b.text(' agreed.\n'); })), []);
    assert.deepEqual(goldMistakes(doc((b) => {
        b.name('PERSON', [{ text: 'Dr.', role: 'title' }, { text: ' ', role: 'gap' }, { text: 'Wang', role: 'core' }, { text: ', ', role: 'gap' }, { text: 'Jr.', role: 'suffix' }]);
        b.text(' said.\n');
    })), []);
});

test('the builder refuses a gold that would be ambiguous to score, each case for its reason, and builds an honest one', () => {
    const build = (write: (b: DocumentBuilder) => void): CorpusDocument => {
        const b = new DocumentBuilder();
        write(b);
        return b.build('x', 'dev', 'probe');
    };
    assert.throws(() => build((b) => { b.entity('EMAIL', 'a@example.com'); b.entity('AMOUNT', '$5'); b.text('.\n'); }), /touches/);
    assert.throws(() => build((b) => { b.text('call '); b.entity('PHONE', '020 7946 0001'); }), /ends inside an entity/);
    assert.throws(() => build((b) => { b.text('x'); b.entity('AMOUNT', '45'); b.text('.\n'); }), /glued to a letter before/);
    assert.throws(() => build((b) => { b.entity('LOCATION', 'Leeds'); b.text('shire\n'); }), /glued to a letter after/);
    assert.throws(() => build((b) => { b.entity('LOCATION', 'Leeds '); b.text('.\n'); }), /whitespace/);
    assert.throws(() => build((b) => { b.entity('LOCATION', 'New\nYork'); b.text('.\n'); }), /line break/);
    assert.throws(() => new DocumentBuilder().name('PERSON', [{ text: 'Jr.', role: 'suffix' }, { text: ' ', role: 'gap' }, { text: 'Smith', role: 'core' }]), /cannot sit there/);
    assert.throws(() => new DocumentBuilder().entity('PERSON', 'Alice'), /parts/);
    const honest = build((b) => { b.text('Write to '); b.entity('EMAIL', 'a@example.com'); b.text(' or call '); b.entity('PHONE', '020 7946 0001'); b.text('.\n'); });
    assert.deepEqual(honest.entities.map((e) => e.type), ['EMAIL', 'PHONE']);
});
