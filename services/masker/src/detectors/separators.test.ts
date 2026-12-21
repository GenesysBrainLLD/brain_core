// Every detector against every separator of a pasted text (services/masker/src/detectors/separators.ts), on detectAll alone. A text
// whose every ASCII space is written as one separator -- the same throughout, or one after another as a page that mixes them writes it
// -- gives what the text gives: every span at its offsets, with its detector, type, canonical, last four and head. So a value with spaces
// between its groups is taken whole, with the same canonical, whatever separator the text wrote; and what the space keeps apart -- two
// numbers in a row, a year after a phone, an amount after an identifier -- stays apart. The detectors are read from their own list
// (DETECTORS): one added later fails here until its values are written below, or it is listed with the reason it reads no space.
//
// @lesson -- red where a detector reads a space of its own: a phone, an IBAN, a date of birth or a National Insurance number with a
// no-break, thin or narrow no-break space between its groups, or a tab, left whole in clear.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectAll, type DetectorSpan } from './index.ts';
import { DIGIT_ZEROS, isMark, LABEL_BREAKS, readDigits, SPACE } from './separators.ts';
import * as separators from './separators.ts';
import type { SealedMap } from '../sealed.ts';
import { modelView } from '../ner/windows.ts';
import { DETECTOR_CATEGORY, DETECTORS, type DetectorName } from './types.ts';
import { assertBounded, assertLinear } from '../testing/cost.ts';

/** Every character of SPACE, by its code point: the module's own class, read whole. */
const ONE = new RegExp(`^${SPACE}$`, 'u');
const SEPARATORS = Array.from({ length: 0x110000 }, (_, c) => c)
    .filter((c) => (c < 0xd800 || c > 0xdfff) && ONE.test(String.fromCodePoint(c)))
    .map((c) => String.fromCodePoint(c));
const hex = (s: string) => `U+${s.codePointAt(0)!.toString(16).padStart(4, '0')}`;

/** Every field a span carries. */
const said = (s: DetectorSpan) => ({
    start: s.start, end: s.end, type: s.type, detector: s.detector, canonical: s.canonical, last4: s.last4,
});

/**
 * For each detector, texts written with ASCII spaces, each with a value the detector takes whole in it -- and, where its
 * groups must be joined alike, the reason it is not written with several kinds of separator in turn. A detector whose
 * values hold no space says why, and its texts show that a separator ends its value as the space does.
 */
type Samples = { readonly values: ReadonlyArray<readonly [text: string, value: string, alike?: string]>; readonly noSpace?: string };

const SAMPLES: Readonly<Record<DetectorName, Samples>> = {
    email: {
        noSpace: 'an e-mail address holds no space between its parts: a space ends it',
        values: [['Write to jo.smith@example.com today.', 'jo.smith@example.com'], ["Ask o'neil@example.org first.", "o'neil@example.org"]],
    },
    domain: {
        noSpace: 'a hostname holds no space between its labels: a space ends it',
        values: [['See www.example.co.uk for more.', 'www.example.co.uk']],
    },
    ip: {
        noSpace: 'an IP address holds no space between its octets or its groups: a space ends it',
        values: [['Connect to 192.168.1.10 now.', '192.168.1.10'], ['The host is 2001:db8::1 today.', '2001:db8::1']],
    },
    iban: {
        values: [['Pay to IBAN GB82 WEST 1234 5698 7654 32 please.', 'GB82 WEST 1234 5698 7654 32'],
            ['IBAN: DE89 3704 0044 0532 0130 00', 'DE89 3704 0044 0532 0130 00'], ['NO93 8601 1117 947 is the Norwegian one.', 'NO93 8601 1117 947']],
    },
    ssn: {
        values: [['social security number: 123 45 6789', '123 45 6789'], ['His SSN is 123-45-6789.', '123-45-6789'], ['SSN 123456789 on file', '123456789']],
    },
    nino: {
        values: [['Her NI number is QQ 12 34 56 C.', 'QQ 12 34 56 C'], ['NINO AB 12 34 56 D on the form', 'AB 12 34 56 D'], ['nino ab123456c ok', 'ab123456c']],
    },
    vat: {
        values: [['Supplier GB 980 7806 84', 'GB 980 7806 84'], ['VAT Reg No: 123 4567 89', '123 4567 89'],
            ['VAT no. GB 980 7806 84 001', 'GB 980 7806 84 001', "a branch is joined as the groups before it, or it is the next cell's number"]],
    },
    routing: {
        noSpace: 'a routing number is nine digits written whole',
        values: [['Routing number 021000021, account 123456789', '021000021'], ['ABA: 011000015 for wires', '011000015']],
    },
    sortcode: {
        values: [['sort code 12 34 56', '12 34 56'], ['Sort code: 12-34-56, account 12345678', '12-34-56'], ['S/C 123456 at the bank', '123456']],
    },
    bic: {
        noSpace: 'a BIC is eight or eleven capitals and digits written whole: a space ends it',
        values: [['BIC: HALQGB22 for wires', 'HALQGB22'], ['SWIFT/BIC TROVDEFF500 on the form', 'TROVDEFF500']],
    },
    account: {
        values: [['account number: 4417 1234 5678', '4417 1234 5678'], ['a/c no 12345678', '12345678'],
            ['ONLINE TRANSFER TO SAVINGS 27713342719   452.13 USD', '27713342719']],
    },
    card: {
        values: [['My card is 4111 1111 1111 1111.', '4111 1111 1111 1111', "a card's groups are joined by one separator character, the same throughout"],
            ['amex 3782 822463 10005', '3782 822463 10005', "a card's groups are joined by one separator character, the same throughout"]],
    },
    amount: {
        values: [['Paid USD 1250.50 today.', 'USD 1250.50'], ['He paid 300 dollars in cash.', '300 dollars'], ['It cost 500 New Zealand dollars.', '500 New Zealand dollars'],
            ['The rent is $ 2,000 a month.', '$ 2,000'], ['a salary of 85,000 a year', '85,000'], ['$1.5 million was raised', '$1.5 million'],
            ['Order 55210 GBP 19.99', 'GBP 19.99']],
    },
};

/**
 * What the space keeps apart, or refuses, and a separator must too: two values, a value and a number, prose. A "|" is the boundary between two
 * values, written as a space and then as each separator alone, the values' own spaces ASCII. Where the space joins a number to the value before
 * it, a tab there ends a cell (separators.ts, cellsOf): `tab` is what the row gives then, `tabs` what it gives with a tab for every space.
 */
const BOUNDARIES: ReadonlyArray<readonly [text: string, taken: readonly string[], tab?: readonly string[], tabs?: readonly string[]]> = [
    ['Rooms 101 102 are booked for the 2024 retreat.', []],
    ['SSN 123-45-6789|12', ['123-45-6789']],
    ['Ref 1234 5698 7654 32 shipped', []],
    ['VAT Reg No:|GB 980 7806 84|123-45-6789', ['GB 980 7806 84', '123-45-6789']],
    ['Her NI number is QQ 12 34 56 C 1,250.00 GBP', ['QQ 12 34 56 C', '1,250.00 GBP']],
    ['Ref 4111 1111 1111 1111, paid 2024', ['4111 1111 1111 1111']],
    ['VAT no. GB 980 7806 84|500.00 GBP', ['GB 980 7806 84', '500.00 GBP']],
    ['VAT GB 980 7806 84 001-9', ['GB 980 7806 84 001']],
    ['VAT GB 980 7806 84 001/2024', ['GB 980 7806 84 001']],
    ['Ref 2345 6789 01 2345 shipped', []],
    ['VAT Reg No: GB GD 123,3 July 1959.', ['GB GD 123']],
    ['Routing number 021000021|14/03/1985', ['021000021']],
    ['Order 12345678 shipped on Monday.', []],
    ['We met at 12 34 56 a quarter past.', []],
    ['ref 123 45 6789', []],
    ['GB 123 4567 89 is no VAT number', []],
    ['paid 75 to Bob St', []],
    ['Location: Main Office', []],
    ['Bill Pemberton, Company Secretary', []],
    ['Born 12-03-85 in the spring', []],
    // The account's and the sort code's rows: two rules that read a value after its word, and hold the floor, which the model's labels
    // alone do not.
    ['Account number|31926819|1,250.00 GBP', ['31926819', '1,250.00 GBP']],
    ['Account No.|31926819|4111 1111 1111 1111', ['31926819', '4111 1111 1111 1111']],
    ['Account No.|4417 1234 5678|4111 1111 1111 1111', ['4417 1234 5678', '4111 1111 1111 1111']],
    ['Account number|31926819|2024-01-05', ['31926819']],
    ['Checking|4417 1234 5678|123-45-6789', ['4417 1234 5678', '123-45-6789']],
    ['ONLINE TRANSFER TO SAVINGS|27713342719|452.13 USD', ['27713342719', '452.13 USD']],
    ['Account number 3192 6819 GBP', ['3192 6819', '6819 GBP']],
    ['Account 31926819/01/2024', ['31926819']],
    ['Account number 1234 5678 90|2024-01-05', ['1234 5678 90']],
    ['Account number 4417 1234 5678|1,250.00 GBP', ['4417 1234 5678', '1,250.00 GBP']],
    ['Account number 1234 5678 90|2024', ['1234 5678 90 2024'], ['1234 5678 90']],
    ['Account number 4417 1234 5678|14/03/1985', ['4417 1234 5678']],
    ['Account number 1234 5678 90,100', ['1234 5678 90']],
    ['Account No: 1234 56789', ['1234 56789']],
    ['Account 20 00 00 31926819', ['20 00 00 31926819'], undefined, ['20\t00\t00', '31926819']],
    ['Sort code 20-00-00 account 31926819', ['20-00-00', '31926819']],
    ['Account number 1234 5678 90.5', ['1234 5678 90']],
    ['Account 4417 1234 5678|020 7946 0959', ['4417 1234 5678']],
    ['a/c no 27713342719|2024', ['27713342719 2024'], ['27713342719'], ['27713342719']],
    ['sort code 12 34 56 78', ['12 34 56']],
];

const cp = (code: number) => String.fromCodePoint(code);

test('@lesson a card, an IBAN and an NI number with a space, a no-break, thin or narrow no-break space or a tab between their groups, each whole', () => {
    const rows: ReadonlyArray<readonly [(s: string) => string, (s: string) => string, DetectorName, string]> = [
        [(s) => `Card 4111${s}1111${s}1111${s}1111 expires soon.`, (s) => `4111${s}1111${s}1111${s}1111`, 'card', '1111'],
        [(s) => `IBAN GB82${s}WEST${s}1234${s}5698${s}7654${s}32 please.`, (s) => `GB82${s}WEST${s}1234${s}5698${s}7654${s}32`, 'iban', 'iban:GB82WEST12345698765432'],
        [(s) => `SSN 123-45-6789 and NI number QQ${s}12${s}34${s}56${s}C.`, (s) => `QQ${s}12${s}34${s}56${s}C`, 'nino', 'nino:QQ123456C'],
    ];
    for (const s of [' ', cp(0xa0), cp(0x2009), cp(0x202f), '\t']) {
        for (const [text, value, detector, identity] of rows) {
            const t = text(s);
            const span = detectAll(t).find((x) => x.detector === detector);
            assert.ok(span !== undefined, `${detector}, ${hex(s)}: nothing in ${JSON.stringify(t)}`);
            assert.equal(t.slice(span.start, span.end), value(s), `${detector}, ${hex(s)}`);
            assert.equal(span.canonical ?? span.last4 ?? '', identity, `${detector}, ${hex(s)}`);
        }
    }
});

test('every detector of the list is held: values written with spaces, or the reason it reads none', () => {
    for (const name of DETECTORS) {
        const samples = (SAMPLES as Partial<Record<DetectorName, Samples>>)[name];
        assert.ok(samples !== undefined, `${name}: no value written with spaces, and no reason it reads none`);
        assert.ok(samples.values.length > 0, name);
        for (const [text, value] of samples.values) {
            const taken = detectAll(text).filter((s) => s.detector === name).map((s) => text.slice(s.start, s.end));
            assert.ok(taken.includes(value), `${name} takes ${JSON.stringify(value)} in ${JSON.stringify(text)}: ${JSON.stringify(taken)}`);
        }
        const spaced = samples.values.filter(([, value]) => value.includes(' ')).length;
        if (samples.noSpace === undefined) assert.ok(spaced > 0, `${name}: no value with a space between its groups`);
        else assert.equal(spaced, 0, `${name}: ${samples.noSpace}`);
    }
    assert.deepEqual(Object.keys(SAMPLES).sort(), [...DETECTORS].sort(), 'a sample of a detector the list does not hold');
});

test('the separators are the module\'s: the 17 space separators of Unicode 17, the tab, five zero-width and direction marks, the word joiner, the BOM', () => {
    assert.equal(SEPARATORS.length, 25);
    for (const code of [0x20, 0x09, 0xa0, 0x2009, 0x202f, 0x2007, 0x3000, 0x200b, 0x2060, 0xfeff]) {
        assert.ok(SEPARATORS.includes(String.fromCodePoint(code)), code.toString(16));
    }
    for (const code of [0x0a, 0x0d, 0x2028, 0x2029, 0x0b, 0x0c, 0x85, 0xad, 0x2d]) assert.ok(!SEPARATORS.includes(String.fromCodePoint(code)), code.toString(16));
});

test('@lesson each value written with every separator of a pasted text is taken whole, at its offsets, with the same canonical', () => {
    for (const name of DETECTORS) {
        for (const [text, , alike] of SAMPLES[name].values) {
            const expected = detectAll(text).map(said);
            for (const s of SEPARATORS) {
                const written = text.replaceAll(' ', s);
                assert.deepEqual(detectAll(written).map(said), expected, `${name}, ${hex(s)}: ${JSON.stringify(written)}`);
            }
            if (alike !== undefined) continue;
            // In turn, every separator but the tab: a tab among a value's other separators ends a cell (cellsOf).
            const turn = SEPARATORS.filter((x) => x !== '\t');
            let k = 0;
            const mixed = text.replace(/ /g, () => turn[k++ % turn.length]!);
            assert.deepEqual(detectAll(mixed).map(said), expected, `${name}, mixed: ${JSON.stringify(mixed)}`);
        }
    }
});

test('@lesson a separator keeps apart what the space keeps apart, and refuses what it refuses: two numbers, a year, an amount, prose', () => {
    // Two values a separator runs together, where the space keeps them apart, are lost: an SSN and the number after it, an account or a
    // VAT number and the next cell of a row across a tab.
    for (const [marked, taken, tab, tabs] of BOUNDARIES) {
        const text = marked.replaceAll('|', ' ');
        const spans = detectAll(text);
        assert.deepEqual(spans.map((s) => text.slice(s.start, s.end)), taken, JSON.stringify(text));
        for (const s of SEPARATORS) {
            for (const written of [text.replaceAll(' ', s), marked.replaceAll('|', s)]) {
                // A tab at the boundary alone, among the values' own spaces, ends a cell where the space would join; a tab for
                // every space, where a cell of seven digits stands after shorter groups.
                const cells = s !== '\t' ? undefined : written === marked.replaceAll('|', s) && tab !== undefined ? tab : written === text.replaceAll(' ', s) ? tabs : undefined;
                if (cells !== undefined) {
                    assert.deepEqual(detectAll(written).map((x) => written.slice(x.start, x.end)), [...cells], `tab, a cell's end: ${JSON.stringify(written)}`);
                    continue;
                }
                assert.deepEqual(detectAll(written).map(said), spans.map(said), `${hex(s)}: ${JSON.stringify(written)}`);
            }
        }
    }
});

test('@lesson a tab that ends a cell of a row keeps two values apart, where a value\'s own groups a tab joins stay one', () => {
    // Read as the ASCII space joins them, "Account number", a tab, "31926819", a tab, "12345678" would be one account, masked whole
    // under another identity than either.
    const rows: ReadonlyArray<readonly [text: string, taken: readonly string[]]> = [
        ['Account number\t31926819\t12345678', ['account:31926819', 'account:12345678']],
        ['Account numbers\t40518832\t40519176', ['account:40518832', 'account:40519176']],
        ['Account number 31926819 12345678', ['account:3192681912345678']],
        ['Account\t20\t00\t00\t31926819', ['account:200000', 'account:31926819']],
        ['Account number\t31926819\t2024', ['account:31926819']],
        // A first cell too short for an account goes on into the next, as the space joins them: the label's value
        // begins there, and its first digits are never left in clear.
        ['Account\t12\t31926819', ['account:1231926819']],
        ['Account no.\t4417\t1234567', ['account:44171234567']],
        // Under a header on the line above, a row's first cell is its own column's: a year and an account.
        ['Year\tAccount\n2021\t52867430\n2022\t30418827', ['account:52867430', 'account:30418827']],
        ['Account No.\t4417\t1234\t5678', ['account:441712345678']],
        // An account's short first cell, its label on the line above, and a year in that cell.
        ['Account no.:\n4417\t1234567', ['account:44171234567']],
        ['Savings account:\n12\t34567890', ['account:1234567890']],
        ['Account\t2023\t31926819', ['account:31926819']],
        // Under a table's header, a row's short first cell is its own column's.
        ['Qty\tAccount\n12\t52867430', ['account:52867430']],
        ['Card\t4111\t1111\t1111\t1111\t2024', ['*1111']],
        ['Amex\t3782\t822463\t10005', ['*0005']],
        ['Qty\t120\t2024\tpage\t35', []],
        ['Order\t55210\t30301', []],
    ];
    for (const [text, taken] of rows) {
        assert.deepEqual(detectAll(text).map((x) => x.canonical ?? `*${x.last4}`), taken, JSON.stringify(text));
    }
    // A piece written as an amount is a cell of its own, whatever its length: a statement's payment number and the sums in the
    // cells after it would be one phone, "+44171800096430", the number's "0044" read as a call's prefix (the detection set's dev part).
    const statement: ReadonlyArray<readonly [text: string, taken: readonly string[]]> = [
        ['FASTER PAYMENT REF 004417\t180.00\t964.30', []],
        // A sum written in full as money, a cell of its own, is read as one (amount.ts, sumsAsCells).
        ['Ref 004417\t1,240.18', ['amount:1,240.18']],
        ['Date\tDescription\tPaid out\tBalance\n06 Oct\tFASTER PAYMENT REF 004417\t180.00\t964.30', ['amount:180.00', 'amount:964.30']],
    ];
    for (const [text, taken] of statement) {
        assert.deepEqual(detectAll(text).map((x) => `${x.detector}:${text.slice(x.start, x.end)}`), taken, JSON.stringify(text));
    }
});

test('@lesson no open rule but the floor\'s: no rule reads a name, a place, an address, a date of birth or a phone, and the detectors are the rules with a check, the account\'s, the sort code\'s and the BIC\'s', () => {
    // No rule reads a company, a place, a speaker, a payee, a merchant, an address, a date of birth or a phone, values read after a
    // word or by a form no check closes: the model reads each with its own label. The account and the sort code, read after a word
    // too, hold the floor, which the model's labels alone do not, and so does the BIC after its label. Each text here is one such a
    // rule would read.
    assert.deepEqual([...DETECTORS], ['email', 'domain', 'iban', 'ssn', 'nino', 'vat', 'routing', 'sortcode', 'bic', 'account', 'card', 'amount', 'ip']);
    for (const text of ['Call me on 020 7946 0958 today.', 'Tel: +44 20 7946 0958', 'We paid Acme Holdings Ltd today.', 'Her home city is San Francisco.', 'Mary Ann: are you in?\nJo: yes\nMary Ann: on my way',
        '01 NOV 2025  STANDING ORDER TO MISS A VERMA   650.00', '21 Oct  CONTACTLESS PIEWORKS SHEFFIELD  3.85',
        'I live at 1600 Pennsylvania Avenue NW, Washington, DC 20500.', 'My ZIP code is 94110.', 'Date of birth: 12 March 1990.']) {
        assert.deepEqual(detectAll(text).filter((x) => x.type !== 'AMOUNT').map((x) => `${x.detector}:${text.slice(x.start, x.end)}`), [], text);
    }
});

test('@lesson every rule\'s span carries its category, the one its rule reads, as the model\'s readings carry theirs', () => {
    // Each rule reads one closed form under one category: the spans detectAll hands on carry it, for the measures and for the profile,
    // which masks by category.
    assert.deepEqual({ ...DETECTOR_CATEGORY }, {
        email: 'email', domain: 'domain', iban: 'iban', ssn: 'national_id', nino: 'national_id', vat: 'tax_id', routing: 'bank_code',
        sortcode: 'bank_code', bic: 'bank_code', account: 'bank_account', card: 'card', amount: 'amount', ip: 'ip_address',
    });
    let read = 0;
    for (const name of DETECTORS) {
        for (const [text] of SAMPLES[name].values) {
            for (const s of detectAll(text)) {
                assert.equal(s.category, DETECTOR_CATEGORY[s.detector], `${s.detector}: ${JSON.stringify(text)}`);
                read++;
            }
        }
    }
    assert.ok(read >= DETECTORS.length, `${read} spans read`);
});

test('@lesson under a header whose value no rule reads, no rule reads a cell: a ZIP code, a date of birth, a town are the model\'s', () => {
    // The tables' reader reads each cell after its column's header, "<header>: <cell>", for the rules (the lesson above); a header no
    // rule reads a value after -- an address's ZIP code, a date of birth, a city -- names the cell for none, and the model reads it in
    // its row's context. Each value here is read by no rule in its row alone.
    const headed: ReadonlyArray<readonly [header: string, value: string]> = [['ZIP', '94110'], ['Date of birth', '12/03/1990'], ['City', 'Mobile']];
    for (const [header, value] of headed) {
        const row = `Jo\t${value}\tok`;
        assert.deepEqual(detectAll(row), [], `the row alone: ${JSON.stringify(row)}`);
        for (const text of [`Name\t${header}\tNote\n${row}`, `Name\t${header}:\tNote\r\n${row}`, `| Name | ${header} | Note |\n| --- | --- | --- |\n| Jo | ${value} | ok |`]) {
            assert.deepEqual(detectAll(text).map((x) => text.slice(x.start, x.end)), [], JSON.stringify(text));
        }
    }
});

test('every detector reads 18,000 characters of groups and separators in time linear in them, whatever the separator', () => {
    // A cost, read as the CPU time the process spends and never with the wall clock, which a loaded machine stretches past the bound
    // (services/masker/src/testing/cost.ts): each shape costs at 18,000 characters under 8 times what it costs at 4,500, where a quadratic
    // cost is 16 times, and under 100 ms, each 1 to 15 ms here with every separator, as with the space. A run of one-digit groups costs as
    // much with the space and is left out: the card reads it in 19 candidates a group (about 50 ms here; card.test.ts).
    const n = 18_000;
    const fill = (unit: string) => (length: number) => unit.repeat(Math.ceil(length / unit.length)).slice(0, length);
    const shapes: Readonly<Record<string, (s: string) => (length: number) => string>> = {
        separators: (s) => (length) => s.repeat(length), groups: (s) => fill(`0207${s}`), international: (s) => fill(`+44${s}20${s}`),
        parentheses: (s) => fill(`(415)${s}555${s}`), ibans: (s) => fill(`GB82${s}WEST${s}`), 'NI numbers': (s) => fill(`QQ${s}12${s}34${s}`),
        'SSNs after their trigger': (s) => fill(`ssn${s}123${s}45${s}`), 'sort codes': (s) => fill(`sort${s}code${s}12${s}34${s}`),
        accounts: (s) => fill(`account${s}12${s}34${s}`), 'VAT numbers': (s) => fill(`GB${s}980${s}7806${s}`), cards: (s) => fill(`4111${s}-${s}`),
        births: (s) => fill(`born${s}on${s}12${s}March${s}`), 'legal forms on lines': (s) => fill(`Acme${s}Ltd\n`),
        'forms written out': (s) => fill(`Limited${s}Liability${s}`), 'address words': (s) => fill(`live${s}at${s}`),
        'a form that opens a longer one, then lines of CR LF': (s) => (length) => `Acme${s}Limited${'\r\n'.repeat(Math.floor((length - 13) / 2))}x`,
        'currency names': (s) => fill(`500${s}New${s}Zealand${s}`), 'place labels': (s) => fill(`City:${s}Main${s}Office\n`),
    };
    // Thirty lines first, a text of a length of its own: where the run is read in every way it splits, this one fails in
    // seconds, and the long one never ends.
    for (const s of [' ', cp(0xa0), cp(0x200b), '\t', cp(0x3000)]) {
        assertBounded(`a form that opens a longer one, then thirty lines of CR LF, ${hex(s)}`, detectAll, `Acme${s}Limited${'\r\n'.repeat(30)}x`, 100);
    }
    for (const [name, make] of Object.entries(shapes)) {
        for (const s of [' ', cp(0xa0), cp(0x200b), '\t', cp(0x3000)]) assertLinear(`${name}, ${hex(s)}`, detectAll, make(s), n, 100);
    }
});

test('the detectors\' readings cost the text\'s length: the label\'s reach, a table\'s headers, the digits\' view, a row\'s cells, the frames of places', () => {
    // Read as the separators' shapes are (services/masker/src/testing/cost.ts): at 18,000 characters under 8 times their
    // cost at 4,500 and under 100 ms. The table's cells, read one call a cell at first, cost 256 ms on lines of "Acme", a
    // tab, "Ltd" (the shape above with a tab); the journeys, checked against every place found, 11 times their cost at a
    // quarter of the length.
    const n = 18_000;
    const fill = (unit: string) => (length: number) => unit.repeat(Math.ceil(length / unit.length)).slice(0, length);
    const shapes: Readonly<Record<string, (length: number) => string>> = {
        'labels on the line below': fill('Date of birth:\n12 March 1990\nZIP code:\r\n\r\n94110\nAccount number:\n31926819\nTotal:\u20281,250.00\n'),
        'labels left empty over blank lines': fill('ZIP code:\n\nCountry:\n\n'),
        'a tab table': (length) => `Account\tQty\tPhone\tAmount\tCity\n${fill('31926819\t12\t07700 900019\t45.00\tMobile\n')(length)}`,
        'a Markdown table': (length) => `| Name | City | ZIP |\n| --- | --- | --- |\n${fill('| Jo | Reading | 02108 |\n')(length)}`,
        'digits in other scripts': fill(`${fullwidth('Tel 020 7946 0958, $1,250.00, ')}\u0660\u0662\u0660 \u0667\u0669\u0664\u0666 \u0660\u0669\u0665\u0668 `),
        'cells of numbers': fill('Account\t31926819\t12345678\t2024\n'),
        journeys: fill('drove from reading to bath via swindon. '), moves: fill('She moved to Reading. '),
        'labels written otherwise': fill('City - Bath\nThe city: Wells\nCity/Town: Deal\n'), 'headers with words around': fill('Cities visited:\n- Nice\n- Split\n'),
        // A header is read once for the label it names, each cell after that label alone, never before each of its cells: long
        // headers that name none, and long ones that name theirs at their head and at their end.
        'a long header over a tab table': (length) => `${'H'.repeat(Math.floor(length / 2) - 2)}\tX\n${fill('1\t1\n')(Math.ceil(length / 2))}`,
        'a long header over a Markdown table': (length) => `| ${'H'.repeat(Math.floor(length / 2) - 4)} |\n${fill('| 1 |\n')(Math.ceil(length / 2))}`,
        'the longest headers over short cells': (length) => `${'H'.repeat(40)}\t${'K'.repeat(40)}\n${fill('1\t1\n')(length - 82)}`,
        'a long header naming its label first': (length) => `Date of birth copied from ${fill('the original form ')(Math.floor(length / 2))}\tX\n${fill('01/02/1990\t1\n')(Math.ceil(length / 2) - 26)}`,
        'a long header naming its label last': (length) => `${fill('copied from the original form ')(Math.floor(length / 2))}: date of birth\tX\n${fill('01/02/1990\t1\n')(Math.ceil(length / 2) - 16)}`,
        'a label before a dotted word in a header': (length) => `Account a${'.'.repeat(Math.floor(length / 2))}b\tX\n${fill('1\t1\n')(Math.ceil(length / 2) - 12)}`,
        // A header of dots over two columns: read before each cell, a trim of each line's label costing its square, it
        // would cost the cube of the text.
        'a dotted header over a table': (length) => `a${'.'.repeat(Math.floor(length / 2))}b\tX\n${fill('1\t1\n')(Math.ceil(length / 2) - 4)}`,
        // Headers refused one after the other, each having read the separator lines after it: three Markdown shapes, and
        // pipes around a tab.
        'empty Markdown rows': fill('||\n'), 'empty cells between pipes': fill('| | |\n'), 'an indented separator': fill('| | --- |\n'),
        'pipes around a tab': fill('|\t|\n'), 'empty headers over a long row': (length) => `${fill('| |\n')(Math.floor(length / 2))}| ${'x'.repeat(Math.ceil(length / 2) - 4)} |`,
        'phones after short cells': fill('2024\t020 7946 0958\n'),
        // An area code and its number in two cells, an account under its label, long headers read by their tails.
        'area codes and numbers in cells': fill('0161\t4960123\t2\n'), 'accounts under their label': fill('Account no.:\n4417\t1234567\n'),
        'long headers read by their tail': (length) => `${fill('Second applicant social security number ')(Math.floor(length / 2))}\tX\n${fill('1\t1\n')(Math.ceil(length / 2))}`,
    };
    for (const [name, make] of Object.entries(shapes)) assertLinear(name, detectAll, make, n, 100);
});

/** A text with each ASCII digit written in the script whose zero is `zero`; `zeros` in turn, one digit after another. */
const inDigits = (text: string, zeros: readonly number[]) => {
    let k = 0;
    return text.replace(/[0-9]/g, (d) => String.fromCharCode(zeros[k++ % zeros.length]! + Number(d)));
};
/** A text with every printable ASCII character but the space written as its fullwidth form. */
const fullwidth = (text: string) => text.replace(/[!-~]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 0xfee0));

test('the digits\' view: every decimal digit of the Basic Multilingual Plane but ASCII\'s, its fullwidth forms and the Arabic separators, one unit for one', () => {
    // The list is the runtime's own \p{Nd}, read whole: every BMP run of ten, ASCII's left out.
    const zeros: number[] = [];
    for (let c = 0; c < 0x10000; c++) {
        if ((c < 0xd800 || c > 0xdfff) && /\p{Nd}/u.test(String.fromCharCode(c)) && !/\p{Nd}/u.test(String.fromCharCode(c - 1))) zeros.push(c);
    }
    assert.deepEqual(zeros.filter((z) => z !== 0x30), [...DIGIT_ZEROS]);
    for (const zero of DIGIT_ZEROS) assert.equal(readDigits(inDigits('0123456789', [zero])), '0123456789', zero.toString(16));
    assert.equal(readDigits(fullwidth('Tel +44 (0)20-7946.0958, $1,250/yr: GB82 WEST')), 'Tel +44 (0)20-7946.0958, $1,250/yr: GB82 WEST');
    assert.equal(readDigits('\u0661\u066c\u0662\u0665\u0660\u066b\u0660\u0660'), '1,250.00');
    // The fullwidth signs, as their halfwidth forms, so that "￥１２，０００" is an amount.
    assert.equal(readDigits('\uffe0\uffe1\uffe2\uffe3\uffe4\uffe5\uffe6'), '\u00a2\u00a3\u00ac\u00af\u00a6\u00a5\u20a9', 'the fullwidth signs');
    for (const sent of ['I sent \uffe5\uff11\uff12\uff0c\uff10\uff10\uff10 to the landlord.', 'I sent \uffe1\uff11\uff0c\uff12\uff15\uff10\uff0e\uff10\uff10 to the landlord.',
        'I sent \uffe512,000 to the landlord.']) {
        assert.deepEqual(detectAll(sent).map((x) => `${x.detector}:${sent.slice(x.start, x.end)}`), [`amount:${sent.slice(7, sent.indexOf(' to'))}`], sent);
    }
    // Not a digit of another script, nor one outside the BMP: the Arabic comma, a superscript, a circled digit, the
    // mathematical bold one, the fullwidth space (a separator of its own).
    for (const ch of ['\u060c', '\u00b2', '\u2460', '\u{1d7cf}', '\u3000']) assert.equal(readDigits(`a${ch}b`), `a${ch}b`, hex(ch));
    const text = inDigits('Call 020 7946 0958, pay $1,250.00', [0x660, 0xff10]);
    assert.equal(readDigits(text).length, text.length);
});

test('@lesson every value written in another script\'s digits, or in fullwidth forms, is taken as in ASCII: at its offsets, with the same canonical', () => {
    const scripts: ReadonlyArray<readonly [string, (t: string) => string]> = [
        ...DIGIT_ZEROS.map((zero) => [`digits from U+${zero.toString(16)}`, (t: string) => inDigits(t, [zero])] as const),
        ['Arabic-Indic and fullwidth digits in turn', (t) => inDigits(t, [0x660, 0xff10])],
        ['every script in turn', (t) => inDigits(t, DIGIT_ZEROS)],
        ['fullwidth forms', fullwidth],
    ];
    for (const name of DETECTORS) {
        for (const [text] of SAMPLES[name].values) {
            const expected = detectAll(text).map(said);
            for (const [script, write] of scripts) {
                const written = write(text);
                assert.deepEqual(detectAll(written).map(said), expected, `${name}, ${script}: ${JSON.stringify(written)}`);
            }
        }
    }
    // What the space keeps apart stays apart in any script.
    for (const [marked] of BOUNDARIES) {
        const text = marked.replaceAll('|', ' ');
        const expected = detectAll(text).map(said);
        for (const [script, write] of scripts) assert.deepEqual(detectAll(write(text)).map(said), expected, `${script}: ${JSON.stringify(write(text))}`);
    }
});

/**
 * For each detector that reads a label -- a trigger word, a field's name, a word of money or of place --, texts where `^`
 * stands between the label and its value, written as a space on one line; and for each that reads none, the reason.
 */
type Labelled = { readonly values: ReadonlyArray<readonly [text: string, value: string]>; readonly noLabel?: string; readonly window?: string };

const LABELLED: Readonly<Record<DetectorName, Labelled>> = {
    email: { noLabel: 'an e-mail address is read by its form alone', values: [] },
    domain: { noLabel: 'a hostname is read by its form alone', values: [] },
    ip: { noLabel: 'an IP address is read by its octets or its groups alone', values: [] },
    iban: { noLabel: "an IBAN is read by its country's length and its check digits alone", values: [] },
    ssn: { values: [['SSN:^123 45 6789', '123 45 6789'], ['Social security number^123456789', '123456789']] },
    nino: { noLabel: 'a National Insurance number is read by its prefix and its form alone', values: [] },
    vat: { values: [['VAT number:^123 4567 89', '123 4567 89']] },
    routing: { values: [['Routing number:^021000021', '021000021']] },
    sortcode: { values: [['Sort code:^20-00-00', '20-00-00'], ['sort code^123456', '123456']] },
    bic: { values: [['BIC:^HALQGB22', 'HALQGB22'], ['SWIFT code^TROVDEFF500', 'TROVDEFF500']] },
    account: { values: [['Account number:^31926819', '31926819'], ['Account No.^4417 1234 5678', '4417 1234 5678']] },
    card: { noLabel: 'a card is read by its issuer\'s range and the Luhn check alone', values: [] },
    // A sum written in full as money is read as a cell of its own with no label (amount.ts, sumsAsCells): these are sums a label alone reads.
    amount: { values: [['Total:^1250.00', '1250.00'], ['Monthly salary^4750.00', '4750.00'], ['Balance due^642.25', '642.25'], ['Paid out^250.00', '250.00']] },
};

/** For each detector that reads a label, a column's header and a value under it; one that reads none has no header. */
const HEADED: Readonly<Partial<Record<DetectorName, readonly [header: string, value: string]>>> = {
    ssn: ['SSN', '123 45 6789'], vat: ['VAT number', '123 4567 89'], routing: ['Routing number', '021000021'], sortcode: ['Sort code', '20-00-00'], bic: ['SWIFT/BIC', 'HALQGB22'],
    account: ['Account', '31926819'], amount: ['Amount', '1250.00'],
};

test('@lesson every detector that reads a label reads a table\'s column header as its label, in a tab table and a Markdown one, and nothing under a header that names none', () => {
    // A label read only right before its value would leave an account under "Account" in clear: the tables' reader reads a
    // column's header as the label of each cell under it.
    for (const name of DETECTORS) {
        const headed = HEADED[name];
        if (LABELLED[name].noLabel !== undefined) {
            assert.equal(headed, undefined, name);
            continue;
        }
        assert.ok(headed !== undefined, `${name}: a label read, and no column header of it`);
        const [header, value] = headed;
        const tables = [
            `Name\t${header}\tNote\nJo\t${value}\tok`, `Name\t${header}:\tNote\r\nJo\t${value}\tok`,
            `| Name | ${header} | Note |\n| --- | --- | --- |\n| Jo | ${value} | ok |`,
        ];
        for (const text of tables) {
            const taken = detectAll(text).filter((x) => x.detector === name).map((x) => text.slice(x.start, x.end));
            assert.deepEqual(taken, [value], `${name}: ${JSON.stringify(text)}`);
        }
        const none = `Item\tQty\tNote\n${value}\t2\tok`;
        assert.deepEqual(detectAll(none).filter((x) => x.detector === name).map((x) => none.slice(x.start, x.end)), [], `${name}: ${JSON.stringify(none)}`);
    }
});

/** One line break of each kind Unicode's line breaking holds mandatory: CR LF one of them. */
const BREAKS = ['\n', '\r\n', '\r', '\u2028', '\u2029', '\u000b', '\u000c', '\u0085'];
const named = (b: string) => [...b].map(hex).join(' ');

test('@lesson every detector that reads a label reads its value on the line below as on its line, across a blank line, and no further', () => {
    for (const name of DETECTORS) {
        const samples = LABELLED[name];
        if (samples.noLabel !== undefined) {
            assert.equal(samples.values.length, 0, name);
            continue;
        }
        assert.ok(samples.values.length > 0, `${name}: no value after its label, and no reason it reads none`);
        for (const [marked, value] of samples.values) {
            const on = (gap: string) => {
                const text = marked.replace('^', gap);
                return detectAll(text).filter((x) => x.detector === name).map((x) => [text.slice(x.start, x.end), x.canonical ?? '']);
            };
            const sameLine = on(' ');
            assert.deepEqual(sameLine.map(([v]) => v), [value], `${name}: ${JSON.stringify(marked)} on one line`);
            const within = [...BREAKS, ...BREAKS.map((b) => ` ${b}  `), '\n\n', '\r\n\r\n', '\n \t\n', '\u2028\u2028', '\u2029\u2029', '\r\n\u2029'];
            for (const gap of within) assert.deepEqual(on(gap), sameLine, `${name}, ${named(gap)}: ${JSON.stringify(marked)}`);
            // Past the label's reach, the value is no longer read as the label's; a trigger read in a window of characters
            // reads past it while the window holds it, and no further.
            for (const gap of ['\n'.repeat(LABEL_BREAKS + 1), '\r\n \r\n \r\n', '\u2029\n\u2028']) {
                assert.deepEqual(on(gap), samples.window === undefined ? [] : sameLine, `${name}, ${named(gap)}: ${JSON.stringify(marked)}`);
            }
            if (samples.window !== undefined) assert.deepEqual(on(`\n${' '.repeat(31)}`), [], `${name}, past its window: ${JSON.stringify(marked)}`);
        }
    }
    assert.equal(LABEL_BREAKS, 2);
    assert.deepEqual(Object.keys(LABELLED).sort(), [...DETECTORS].sort(), 'a detector the list does not hold');
});

test('a label whose next line holds another label, or a value of another class, takes nothing from it', () => {
    const cases: ReadonlyArray<readonly [text: string, taken: readonly string[]]> = [
        ['Date of birth:\n94110 is the ZIP', []],
        ['Account number:\n12 March 1990', []],
        ['Total:\nDate: 12/03/2026', []],
        ['SSN:\nOrder 123 45 6789 shipped', []],
        ['Sort code:\nRoom 12-34-56', []],
        ['Date of birth:\nName: John Smith', []],
        ['The city is\nclosed on Sundays.', []],
        ['Date of birth:\n\n\n12 March 1990', []],
        ['Event booking\n\nZIP/Postal code:\n\nCountry:\n\nNumber of tickets: 4', []],
    ];
    for (const [text, taken] of cases) {
        assert.deepEqual(detectAll(text).map((x) => `${x.detector}:${text.slice(x.start, x.end)}`), taken, JSON.stringify(text));
    }
});


// The detectors' own digits (separators.ts, nfkcDigits): every code point NFKC writes as one ASCII digit read as that digit, the spans on
// the text's offsets; the model's view keeps them as written.

const SUPERSCRIPT_DIGITS = [0x2070, 0xb9, 0xb2, 0xb3, 0x2074, 0x2075, 0x2076, 0x2077, 0x2078, 0x2079];
const CIRCLED_DIGITS = [0x24ea, 0x2460, 0x2461, 0x2462, 0x2463, 0x2464, 0x2465, 0x2466, 0x2467, 0x2468];
/** A text with each ASCII digit written as the code point `of` gives it. */
const digitsAs = (text: string, of: (digit: number) => number) => text.replace(/[0-9]/g, (d) => String.fromCodePoint(of(Number(d))));
const NFKC_WRITINGS: ReadonlyArray<readonly [string, (digit: number) => number]> = [
    ['superscript', (d) => SUPERSCRIPT_DIGITS[d]!], ['subscript', (d) => 0x2080 + d], ['circled', (d) => CIRCLED_DIGITS[d]!],
    ['mathematical bold, outside the BMP', (d) => 0x1d7ce + d], ['segmented, outside the BMP', (d) => 0x1fbf0 + d],
];
/** A span as the written text holds it: its detector, the characters it covers, its canonical and its last four. */
const read = (text: string) => (s: DetectorSpan) => ({ detector: s.detector, written: text.slice(s.start, s.end), canonical: s.canonical, last4: s.last4 });

test('a test card in ASCII digits is read as a card, its last four kept', () => {
    const text = 'TEST card 4111 1111 1111 1111.';
    assert.deepEqual(detectAll(text).map(said), [{ start: 10, end: 29, type: 'CARD', detector: 'card', canonical: undefined, last4: '1111' }]);
});

test('@lesson a test card in superscript digits is read as its ASCII digits are: the same card, at its offsets, its last four in ASCII', () => {
    const text = `TEST card ${digitsAs('4111 1111 1111 1111', (d) => SUPERSCRIPT_DIGITS[d]!)}.`;
    assert.deepEqual(detectAll(text).map(said), [{ start: 10, end: 29, type: 'CARD', detector: 'card', canonical: undefined, last4: '1111' }],
        'a detector that reads its digits as written finds no digit in a superscript card, which stays in clear');
});

test('@lesson every value of every detector written in digits NFKC writes as ASCII digits -- superscript, subscript, circled, mathematical, segmented -- is taken as in ASCII: over the same characters, with the same canonical and last four', () => {
    for (const name of DETECTORS) {
        for (const [text] of SAMPLES[name].values) {
            const expected = detectAll(text).map(read(text)).map((s) => ({ ...s, written: undefined }));
            for (const [writing, of] of NFKC_WRITINGS) {
                const written = digitsAs(text, of);
                const got = detectAll(written).map(read(written));
                assert.deepEqual(got.map((s) => ({ ...s, written: undefined })), expected, `${name}, ${writing}: ${JSON.stringify(written)}`);
                assert.deepEqual(got.map((s) => s.written.normalize('NFKC')), detectAll(text).map((s) => text.slice(s.start, s.end)),
                    `${name}, ${writing}: the spans stand over the written digits`);
            }
        }
    }
});

test('the model reads the digits NFKC writes as ASCII ones as they are written: its view keeps every one of them', () => {
    for (const [writing, of] of NFKC_WRITINGS) {
        const text = `TEST card ${digitsAs('4111 1111 1111 1111', of)}.`;
        assert.equal(modelView(text), text, writing);
    }
});

test('@lesson the detectors\' digits are every code point NFKC writes as one ASCII digit that the digits\' view leaves as written, each with its digit', () => {
    const expected = new Map<string, string>();
    for (let code = 0x80; code <= 0x10ffff; code++) {
        if (code >= 0xd800 && code <= 0xdfff) continue;
        const ch = String.fromCodePoint(code);
        const nfkc = ch.normalize('NFKC');
        if (/^[0-9]$/u.test(nfkc) && readDigits(ch) === ch) expected.set(ch, nfkc);
    }
    const digits: SealedMap<string, string> | undefined = (separators as { readonly NFKC_DIGITS?: SealedMap<string, string> }).NFKC_DIGITS;
    assert.ok(digits !== undefined, 'the detectors read no list of the digits NFKC writes');
    assert.deepEqual([...digits].sort(), [...expected].sort());
    assert.equal(digits.size, 100);
});

test('@lesson a footnote\'s mark NFKC writes as a digit, right after a value or after a space, is a mark: every value an e-mail, IBAN, SSN, NINO, VAT, routing, sort code, account or card rule reads stands over the same characters with the same identity', () => {
    const MARKS = [0xb9, 0xb2, 0x2081, 0x2460, 0x1d7cf, 0x1fbf1].map((code) => String.fromCodePoint(code));
    const held = (text: string, value: string) => detectAll(text).filter((s) => text.slice(s.start, s.end).includes(value))
        .map((s) => `${s.detector}:${s.canonical ?? ''}:${s.last4 ?? ''}`).sort();
    for (const name of ['email', 'iban', 'ssn', 'nino', 'vat', 'routing', 'sortcode', 'account', 'card'] as const) {
        for (const [text, value] of SAMPLES[name].values) {
            const at = text.indexOf(value) + value.length;
            const alone = held(text, value);
            assert.ok(alone.length > 0, `${name}: ${text}`);
            for (const mark of MARKS) {
                for (const marked of [text.slice(0, at) + mark + text.slice(at), `${text.slice(0, at)} ${mark}${text.slice(at)}`]) {
                    assert.deepEqual(held(marked, value), alone, `${name}: ${JSON.stringify(marked)}`);
                }
                // Glued before an address, the view reads the mark into its local part: the written reading's span stands, with its identity.
                if (name !== 'email') continue;
                const before = text.slice(0, at - value.length) + mark + text.slice(at - value.length);
                assert.deepEqual(held(before, value).filter((s) => s.startsWith('email:')), alone.filter((s) => s.startsWith('email:')), JSON.stringify(before));
            }
        }
    }
});

test('@lesson a run of digits NFKC writes that a number touches is a mark, never read into the number: a footnoted address or account keeps no other value\'s identity', () => {
    const one = String.fromCodePoint(0xb9);
    for (const [text, other] of [[`Then 192.168.1.10${one} failed.`, 'ip4:192.168.1.101'], [`a/c no ${one}12345678`, 'account:112345678']] as const) {
        assert.ok(!detectAll(text).some((s) => s.canonical === other), text);
    }
});

/** A value of each rule a footnote's mark took from: after a number or after a word. */
const FOOTNOTED = ['He paid 300 dollars{} in cash.', 'a salary of 85,000{} a year', 'Paid USD 1250.50{} today.', 'Connect to 192.168.1.10{} now.',
    'The host is 2001:db8::1{} today.', 'BIC: HALQGB22{} for wires', 'The rent is $ 2,000{} a month.', 'Visit www.example.co.uk{} now.',
    'It cost $10{} now'];
const FOOTNOTE_MARKS = [0xb9, 0xb2, 0x2081, 0x2460, 0x1d7cf, 0x1fbf1, 0x2079].map((code) => String.fromCodePoint(code));

test('@lesson a footnote\'s mark NFKC writes as a digit, glued after an amount, an IP address, a BIC or a host, takes nothing from it: the value is read whole, over the characters and with the identity it has without the mark', () => {
    for (const text of FOOTNOTED) {
        const plain = text.replace('{}', '');
        const expected = detectAll(plain).map(read(plain));
        assert.ok(expected.length > 0, plain);
        for (const mark of FOOTNOTE_MARKS) {
            const marked = text.replace('{}', mark);
            assert.deepEqual(detectAll(marked).map(read(marked)), expected, JSON.stringify(marked));
        }
    }
});

test('@lesson a mark\'s digits never join a number\'s, and an exponent stays an exponent: the mark stands outside every span, and no value is read with it', () => {
    const marks = new RegExp(`[${FOOTNOTE_MARKS.join('')}]`, 'u');
    for (const text of [...FOOTNOTED.map((t) => t.replace('{}', '¹')), 'Room 10² is free', 'an area of 50 m² and 3 m³', 'It cost $10² now', '85,000²³ in total']) {
        for (const s of detectAll(text)) assert.ok(!marks.test(text.slice(s.start, s.end)), `${JSON.stringify(text)}: ${text.slice(s.start, s.end)}`);
    }
    assert.deepEqual(detectAll('Room 10² is free'), []);
    assert.deepEqual(detectAll('an area of 50 m² and 3 m³'), []);
    // A run with a letter or a digit glued after it is inside a value, no mark.
    assert.deepEqual(detectAll(`Write to jo.sm${String.fromCodePoint(0x1d7cf)}ith@example.com today.`).map((s) => s.detector), ['email', 'domain']);
    assert.deepEqual(detectAll('Paid USD 1¹250.50 today.'), []);
});

test('@lesson a value written wholly in digits NFKC writes is read as its ASCII spelling where a value the text reads as written takes a word of it: the sum after "2 GBP", an address whose domain the text reads', () => {
    for (const [before, value, after] of [['Qty 2 GBP ', '19.99', ' each'], ['Line 7 GBP ', '1,250.00', ' due'], ['Balance 120 USD ', '45.10', ' now'],
        ['Write to ', '4155550100', '@example.com today.']] as const) {
        // A span another holds -- an address's domain -- is the resolution's to drop: the spans compared are those no other holds.
        const outer = (spans: DetectorSpan[]) => spans.filter((s) => !spans.some((o) => o !== s && o.start <= s.start && s.end <= o.end));
        const ascii = `${before}${value}${after}`;
        const expected = outer(detectAll(ascii)).map(read(ascii));
        for (const [writing, of] of NFKC_WRITINGS) {
            const text = `${before}${digitsAs(value, of)}${after}`;
            const got = outer(detectAll(text)).map(read(text));
            assert.deepEqual(got.map((s) => ({ ...s, written: s.written.normalize('NFKC') })), expected, `${writing}: ${JSON.stringify(text)}`);
        }
    }
});

test('@lesson a sum glued after its code, a number before the code in the same digits or in ASCII ones, is read as its ASCII spelling is: never the number and the code', () => {
    const outer = (spans: DetectorSpan[]) => spans.filter((s) => !spans.some((o) => o !== s && o.start <= s.start && s.end <= o.end));
    for (const [before, qty, code, sum, after] of [['Qty ', '2', ' GBP', '19.99', ' each'], ['Room ', '402', ' USD', '75', ' night'],
        ['Line ', '7', ' EUR', '1,250.00', ' due']] as const) {
        const ascii = `${before}${qty}${code}${sum}${after}`;
        const expected = outer(detectAll(ascii)).map(read(ascii));
        assert.ok(expected.length > 0, ascii);
        for (const [writing, of] of NFKC_WRITINGS) {
            for (const text of [`${before}${digitsAs(qty, of)}${code}${digitsAs(sum, of)}${after}`, `${before}${qty}${code}${digitsAs(sum, of)}${after}`]) {
                const got = outer(detectAll(text)).map(read(text));
                assert.deepEqual(got.map((s) => ({ ...s, written: s.written.normalize('NFKC') })), expected, `${writing}: ${JSON.stringify(text)}`);
            }
        }
    }
});

test('@lesson a value written in two kinds of the digits NFKC writes is one run of them, read whole as its ASCII spelling is: no mark inside a value', () => {
    const outer = (spans: DetectorSpan[]) => spans.filter((s) => !spans.some((o) => o !== s && o.start <= s.start && s.end <= o.end));
    const sup = (text: string) => digitsAs(text, (d) => SUPERSCRIPT_DIGITS[d]!);
    const bold = (text: string) => digitsAs(text, (d) => 0x1d7ce + d);
    const sub = (text: string) => digitsAs(text, (d) => 0x2080 + d);
    for (const text of [`Pay to IBAN GB${bold('33')} BUKB ${bold('2020')} ${bold('15')}${sup('55')} ${sup('5555')} ${sup('55')} please.`,
        `His SSN is ${sub('219')}-${sub('0')}${sup('9')}-${sup('9999')}.`, `He paid ${sup('4')}${bold('20')} dollars`, `Paid USD ${sup('147')}${bold('5.25')} now`,
        `The host is ${sup('200')}${bold('1')}:db${bold('8')}::${bold('7')} now`, `Connect to ${bold('1')}${sup('10.20.30.40')} now.`]) {
        const ascii = text.normalize('NFKC');
        const expected = outer(detectAll(ascii)).map(read(ascii));
        assert.ok(expected.length > 0, ascii);
        const got = outer(detectAll(text)).map(read(text));
        assert.deepEqual(got.map((s) => ({ ...s, written: s.written.normalize('NFKC') })), expected, JSON.stringify(text));
    }
});

test('@lesson a mark is a run of the digits NFKC writes glued after a letter, or after a number written otherwise, and closing it', () => {
    const at = (text: string, mark: string) => isMark(text, text.indexOf(mark), text.indexOf(mark) + mark.length);
    assert.equal(at('Connect to 192.168.1.10¹ now.', '¹'), true);
    assert.equal(at('He paid 300 dollars¹, in cash.', '¹'), true);
    assert.equal(at(`Visit www.example.co.uk${String.fromCodePoint(0x1d7cf)}/x now.`, String.fromCodePoint(0x1d7cf)), true);
    assert.equal(at('Total 19.99²³ due', '²³'), true);
    assert.equal(at(`Total ${digitsAs('19.99', (d) => 0x1d7ce + d)}¹ due`, '¹'), false, 'glued after digits NFKC writes: one run with them');
    assert.equal(at(`jo.sm${String.fromCodePoint(0x1d7cf)}ith@example.com`, String.fromCodePoint(0x1d7cf)), false, 'a letter after it: inside a word');
    assert.equal(at('Paid USD 1¹250.50 today.', '¹'), false, 'a digit after it: inside a number');
    assert.equal(at('a/c no ¹12345678', '¹'), false, 'after a space: glued to nothing');
    assert.equal(at('Total ¹⁹.⁹⁹ due', '⁹⁹'), false, 'glued after a full stop, a value of its own');
    assert.equal(at('Connect to 192.168.1.10 now.', '10'), false, 'digits of no NFKC writing');
});

test('@lesson a view\'s spans find those read before that they overlap in steps near-linear in the spans, whatever their lengths: a long sum before many short ones and a footnote\'s mark, counted; with no mark, no search', () => {
    // A sum of n digits, n short sums after it, a last one with a mark glued after it: the digits' view reads every sum again, and each of
    // its spans is searched among those read as written.
    const family = (n: number, mark: string) => `$${'1'.repeat(n)} ${'$2 '.repeat(n)}$3${mark}`;
    const steps = (n: number, mark: string) => {
        const work = { steps: 0 };
        const spans = detectAll(family(n, mark), work);
        assert.equal(spans.length, n + 2, `${n}: every sum read, the last whole with its mark beside it`);
        return work.steps;
    };
    for (const n of [256, 1_024]) {
        const [small, large] = [steps(n, '¹'), steps(4 * n, '¹')];
        assert.ok(small > 0 && large <= 5 * small, `${small} steps at ${n} sums, ${large} at ${4 * n}, ${(large / small).toFixed(2)} times: a square is 16`);
    }
    // The control: with no mark there is no view, and nothing is searched.
    for (const n of [256, 1_024, 4_096]) assert.equal(steps(n, ''), 0);
});
