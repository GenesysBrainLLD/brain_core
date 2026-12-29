// The pinned model has one source of truth in two copies, the TypeScript one the masker reads and the JSON one the
// runtime reads (services/masker/ner-runtime/model.json): they are equal field for field, and the window plan keeps
// the constraints it was chosen under.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CATEGORIES, isNameReading, isReading, TAG_TYPE } from '../categories.ts';
import { configurationOf, NER_CONFIGURATION, NER_MODEL, saysItsLabel, spanConfiguration, WINDOW_PLAN, type NerDescription } from './model.ts';

/** The longest PERSON, ORGANIZATION or LOCATION of the English corpus v1, in UTF-16 units. */
const LONGEST_NAME_MEASURED = 39;

test('@lesson the runtime\'s manifest is the masker\'s pinned model, field for field, its labels in one order', () => {
    const manifest = JSON.parse(readFileSync(join(import.meta.dirname, '../../ner-runtime/model.json'), 'utf8')) as NerDescription;
    // The labels are a list, which deepEqual reads in its order, as the model reads them.
    assert.deepEqual(manifest, JSON.parse(JSON.stringify(NER_MODEL)));
    assert.deepEqual(manifest.labels.map((l) => l[0]), NER_MODEL.labels.map((l) => l[0]));
});

test('every file is pinned by a sha256, the revision is a commit, and each label is a phrase, the category it reads and its own threshold, the lowest the manifest\'s', () => {
    assert.match(NER_MODEL.revision, /^[0-9a-f]{40}$/);
    assert.ok(NER_MODEL.files.length > 0);
    for (const f of NER_MODEL.files) {
        assert.match(f.sha256, /^[0-9a-f]{64}$/, f.path);
        assert.ok(Number.isInteger(f.bytes) && f.bytes > 0, f.path);
    }
    const asked = NER_MODEL.labels.map(([label]) => label);
    assert.equal(new Set(asked).size, asked.length, 'no label asked twice');
    for (const [label, reading, threshold] of NER_MODEL.labels) {
        assert.ok(isReading(reading), `${label}: ${reading} is a category or a postal address whole`);
        assert.ok(threshold > 0 && threshold < 1, label);
    }
    assert.equal(NER_MODEL.threshold, Math.min(...NER_MODEL.labels.map(([, , t]) => t)), 'the library is called at the lowest');
    // The 26 labels: 25 readings, the bank account asked in two phrasings, the whole address beside the categories; no label for a
    // personal date nor for the reference numbers.
    assert.equal(NER_MODEL.labels.length, 26);
    const readings: ReadonlySet<string> = new Set(NER_MODEL.labels.map(([, reading]) => reading));
    assert.equal(readings.size, 25);
    assert.deepEqual(CATEGORIES.filter((c) => !readings.has(c)), ['personal_date', 'case_number', 'invoice_number', 'customer_number', 'cheque_number', 'other_reference']);
    for (const reading of readings) assert.ok(TAG_TYPE[reading as keyof typeof TAG_TYPE] !== undefined, reading);
});

test('the window plan fits the runtime and takes the longest name measured whole across a cut', () => {
    assert.ok(WINDOW_PLAN.width <= NER_MODEL.limits.maxChars, 'every window is read whole');
    assert.ok(2 * WINDOW_PLAN.overlap + 2 <= WINDOW_PLAN.width, 'the windows advance');
    assert.ok(WINDOW_PLAN.overlap >= 2 * LONGEST_NAME_MEASURED, 'the overlap is at least twice the longest name');
    // In the model's tokens: the densest window of the corpus's dev split at 3,000 units holds 2,300 as the masker counts them (2,245 to the
    // model), its densest overlap 289, so that no window of it is cut by its tokens and no threshold tuned on it moves; and the windows
    // advance by their tokens too.
    assert.deepEqual([WINDOW_PLAN.widthTokens, WINDOW_PLAN.overlapTokens], [2304, 384]);
    assert.ok(WINDOW_PLAN.widthTokens >= 2_300 && WINDOW_PLAN.overlapTokens >= 289, 'every window and overlap of the dev split whole');
    assert.ok(2 * WINDOW_PLAN.overlapTokens < WINDOW_PLAN.widthTokens, 'the windows advance by their tokens');
});

test('the runtime\'s manifest has the pinned configuration, and every number of it is one Python\'s json writes alike', () => {
    const text = readFileSync(join(import.meta.dirname, '../../ner-runtime/model.json'), 'utf8');
    const manifest = JSON.parse(text) as NerDescription;
    assert.equal(configurationOf(manifest), NER_CONFIGURATION);
    assert.match(NER_CONFIGURATION, /^[0-9a-f]{64}$/);
    // The runtime digests the manifest's text with Python's json (services/masker/ner-runtime/server.py,
    // configuration_of), which writes a number as the text gave it: "5.0" stays 5.0 where JavaScript writes 5. So every
    // number of the manifest is written as both write it: an integer with no point and no exponent, or a decimal from
    // 1e-4 to 1e16 with no exponent.
    const numbers: Array<{ readonly value: number; readonly source: string }> = [];
    JSON.parse(text, (_key, value: unknown, context?: { source?: string }) => {
        if (typeof value === 'number') numbers.push({ value, source: context!.source! });
        return value;
    });
    assert.ok(numbers.length > 5, `${numbers.length} numbers`);
    for (const { value, source } of numbers) {
        assert.ok(Number.isSafeInteger(value) ? /^-?\d+$/.test(source) : /^-?\d+\.\d+$/.test(source) && value >= 1e-4 && value < 1e16, source);
        assert.equal(String(value), source, `${source} is written as JavaScript writes it`);
    }
});

test('@lesson a surface says its label where it is the words a value\'s label asks by, one or many, whatever their case and what parts them; never where it is one word of them, another label\'s, a name\'s, or holds a digit or a sign that parts no words', () => {
    // Every value's label whole, as the manifest writes it, with spaces, and with a capital: a label added is read by the same rule. No name's:
    // a person is called Park, a company Merchants, a hotel Landmark, and the model reads each as a name by its label's own word.
    for (const [label, reading] of NER_MODEL.labels) {
        const written = [label, label.replaceAll('_', ' '), label.toUpperCase()];
        assert.ok(isReading(reading));
        if (isNameReading(reading)) for (const words of [...written, ...label.split(/_|, | or /)]) assert.ok(!saysItsLabel(reading, words), words);
        else for (const words of written) assert.ok(saysItsLabel(reading, words), words);
    }
    const asked: ReadonlyArray<readonly [string, readonly string[]]> = [
        // What a label lists, each alone and in the plural.
        ['domain', ['website', 'Domains', 'websites']], ['amount', ['money', 'Amount', 'amounts']], ['address', ['addresses']],
        // What an "of" parts, each side alone, an article after it or not.
        ['age', ['age', 'person', 'Persons']],
        // However it is written: a blank, a break, an underscore, a hyphen or an apostrophe between its words, or none; full width.
        ['iban', ['IBANs', String.fromCodePoint(0xff29, 0xff22, 0xff21, 0xff2e)]],
        ['email', ['E-mail', 'emails', `e${String.fromCodePoint(0x2011)}mail`]], ['username', ['user name', 'user_name', 'Usernames']], ['ip_address', ['IP-addresses']],
        ['passport', [`passport${String.fromCodePoint(0xa0)}number`, 'passport\n  number', 'PassportNumber']],
        ['driving_licence', ['Driver\'s license number', `driver${String.fromCodePoint(0x2019)}s license number`]],
        // Two labels of one reading.
        ['bank_account', ['account number', 'bank accounts']],
    ];
    for (const [reading, surfaces] of asked) for (const surface of surfaces) assert.ok(saysItsLabel(reading, surface), `${reading}: ${surface}`);
    const none: ReadonlyArray<readonly [string, readonly string[]]> = [
        // A name's reading; one word of a label of two; a value that holds the word; another label's words.
        ['person', ['Person', 'Name']], ['region', ['State', 'OR']], ['site', ['Park', 'Landmark']], ['city', ['City', '']], ['organization', ['Merchants', 'company']],
        ['street', ['Street']], ['iban', ['IBAN GB82', 'account number', 'I.B.A.N.', `IBAN${String.fromCodePoint(0x200b)}`]], ['domain', ['or', 'website.example']],
        // Somebody's value that holds the label's letters: a handle's sign, a dot, a digit of any script, a sign at an edge or two between words.
        ['username', ['@username', 'user.name', 'username72', `username${String.fromCodePoint(0x667, 0x662)}`, 'user2name', '_username', 'username-', 'user__name', 'user/name']],
        ['email', ['e.mail', '#email']], ['amount', ['amount!', '1 amount']],
        // The label's words in another language are no words of the label.
        ['username', ['Benutzername']], ['a reading of no label', ['city']],
    ];
    for (const [reading, surfaces] of none) for (const surface of surfaces) assert.ok(!saysItsLabel(reading, surface), `${reading}: ${surface}`);
});
