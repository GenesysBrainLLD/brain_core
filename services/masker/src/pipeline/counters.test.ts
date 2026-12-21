// The Tier 3 counters of a write: a date of birth, an amount and an address take their counter by their surface. The same writing
// twice in one write is one counter and one tag; any other writing -- its digits in another script, another mark, letter, sign or
// separator -- is a counter of its own, which the dictionary holds and gives back as written. A Tier 1 or 2 identity -- a phone, an
// IBAN, an account -- is its canonical, one tag in every script. Through mask(), on the NER's double, and the codec gbc/1.
//
// @lesson A value's digits do not say which value it is, so one counter in every script of them would give one value back for another:
// a separator is the layout's (a sum across a table's two cells is no sentence's), a script carries a calendar (a Nepali date in
// Devanagari digits is the Bikram Sambat's), "€01.234" is 1234 as de-DE pads it and in Arabic-Indic digits the decimal 1.234, and the
// reader's language makes ICU's compact "US$ 1M" a million in Dzongkha, a billion in Javanese.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { decodeMasked, parseTags, type ParsedTag } from '../../../../packages/gbtag/src/index.ts';
import { mask, maskDetailed, type MaskDeps, type MaskResult } from './mask.ts';
import { detectAll } from '../detectors/index.ts';
import { DIGIT_ZEROS, readDigits, SPACE } from '../detectors/separators.ts';
import { openFamilyDictionary, sealFamilyDictionary, shapeOf } from '../codec/gbc1.ts';
import { FAMILY, OTHER_EPOCH_KEY, TEST_EPOCH_KEY } from '../codec/testing/raw.ts';
import type { FamilyDictionary } from '../entities.ts';
import { WINDOW_PLAN } from '../ner/model.ts';
import type { NerPort } from '../ner/port.ts';
import { nerDouble } from '../ner/testing/nerDouble.ts';
import { detectWindowed } from '../ner/windows.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import type { Reading } from '../categories.ts';

const deps = (): MaskDeps => ({
    keys: TEST_KEYS, ner: nerDouble({ names: [] }), windowPlan: WINDOW_PLAN,
    findNames: (port: NerPort, t: string, signal: AbortSignal) => detectWindowed(port, t, WINDOW_PLAN, signal),
    rootGeneration: 0, random: (n: number) => new Uint8Array(n).fill(7),
});
/**
 * A write whose model reads each value given as its category: a date of birth and an address are the model's alone to read, an account
 * the model's beside its rule. The double is given each value as the model reads it, in the digits' view (separators.ts, readDigits),
 * so it finds every writing of the value's digits, as the model does.
 */
const reading = (read: ReadonlyArray<readonly [value: string, category: Reading]>): MaskDeps => ({
    ...deps(), ner: nerDouble({ names: read.map(([value, category]) => ({ surface: readDigits(value), category, score: 0.95 })) }),
});
const masked = (text: string, read: ReadonlyArray<readonly [value: string, category: Reading]> = []) => mask(text, reading(read), new AbortController().signal);
const maskedReading = masked;

/** The text with each ASCII digit written in the script whose zero is `zero`; `zeros` in turn, one digit after another. */
const inDigits = (text: string, zeros: readonly number[]) => {
    let k = 0;
    return text.replace(/[0-9]/g, (d) => String.fromCharCode(zeros[k++ % zeros.length]! + Number(d)));
};
/** Every printable ASCII character but the space as its fullwidth form, and the pound as its fullwidth sign. */
const fullwidth = (text: string) => text.replace(/[!-~]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 0xfee0)).replaceAll('£', '\u{ffe1}');
const hex = (ch: string) => `U+${ch.charCodeAt(0).toString(16)}`;

type Write = readonly [name: string, write: (t: string) => string];
/** Each way of writing a value's digits in other scripts: every script of the BMP alone, two and all in turn. */
const SCRIPTS: readonly Write[] = [
    ...DIGIT_ZEROS.map((zero) => [`digits from U+${zero.toString(16)}`, (t: string) => inDigits(t, [zero])] as const),
    ['Arabic-Indic and fullwidth digits in turn', (t) => inDigits(t, [0x660, 0xff10])],
    ['every script in turn', (t) => inDigits(t, DIGIT_ZEROS)],
];

const ARABIC = (t: string) => inDigits(t, [0x660]);
const PERSIAN = (t: string) => inDigits(t, [0x6f0]);
const DEVANAGARI = (t: string) => inDigits(t, [0x966]);
const FULLWIDTH_DIGITS = (t: string) => inDigits(t, [0xff10]);

const tier3Tags = (text: string) => parseTags(text).filter((t) => t.kind === 'tier3').map((t) => text.slice(t.start, t.end));

/** The rehydration of a masked text with a dictionary: forms by id, Tier 3 values by namespace and counter. */
function decodeWith(result: MaskResult, dictionary: FamilyDictionary = result.dictionary): string {
    return decodeMasked(result.masked, (tag: ParsedTag) => {
        if (tag.kind === 'tier12') return dictionary.forms.find((f) => f.id === tag.id)?.form ?? undefined;
        if (tag.kind === 'tier3' && tag.namespace === result.namespace) {
            return dictionary.tier3.find((v) => v.type === tag.type && v.counter === tag.counter)?.value ?? undefined;
        }
        return undefined;
    });
}

const DATE_OF_BIRTH = 'Date of birth: ';
const AMOUNT = 'Amount: ';

/**
 * Two writings of a value in one write: one counter, `one`, or two. Either way the dictionary holds each counter's
 * surface as written, and the write decodes as its text.
 */
async function counters(label: string, a: string, b: string, one: boolean, why: string): Promise<void> {
    const text = `${label}${a}\n${label}${b}`;
    const result = await masked(text, label === DATE_OF_BIRTH ? [[a, 'dob'], [b, 'dob']] : []);
    const tags = tier3Tags(result.masked);
    assert.equal(tags.length, 2, `${why}: ${result.masked}`);
    if (one) assert.equal(tags[0], tags[1], `${why}: ${result.masked}`);
    else assert.notEqual(tags[0], tags[1], `${why}: ${result.masked}`);
    assert.deepEqual(result.dictionary.tier3.map((v) => v.value), one ? [a] : [a, b], why);
    assert.equal(decodeWith(result), text, why);
}

/**
 * Whether a value is read whole after its label, as the label's type: an amount by its rule; a date of birth by the model, which reads
 * every writing of its digits (masked), no rule reading one.
 */
const readWhole = (label: string, value: string) => label !== AMOUNT || detectAll(`${label}${value}`)
    .some((s) => s.start === label.length && s.end === label.length + value.length && s.type === 'AMOUNT');

/** Five values each written a second time in other digits: a phone, an amount, a date of birth, an IBAN and an account. */
const SECOND_DIGITS: ReadonlyArray<readonly [id: string, text: string, first: string]> = [
    ['D01P', 'Phone: +44 20 7946 0183\nPhone: +\u{ff14}\u{ff14} \u{ff12}\u{ff10} \u{ff17}\u{ff19}\u{ff14}\u{ff16} \u{ff10}\u{ff11}\u{ff18}\u{ff13}', '+44 20 7946 0183'],
    ['D02P', 'Amount: £257.40\nAmount: £\u{662}\u{665}\u{667}.\u{664}\u{660}', '£257.40'],
    ['D03P', 'Date of birth: 17/06/1988\nDate of birth: \u{ff11}\u{ff17}/\u{ff10}\u{ff16}/\u{ff11}\u{ff19}\u{ff18}\u{ff18}', '17/06/1988'],
    ['D05P', 'IBAN: GB82 WEST 1234 5698 7654 32\nIBAN: GB\u{668}\u{662} WEST \u{661}\u{662}\u{663}\u{664} \u{665}\u{666}\u{669}\u{668} \u{667}\u{666}\u{665}\u{664} \u{663}\u{662}', 'GB82 WEST 1234 5698 7654 32'],
    ['D07P', 'Account number: 48271639\nAccount number: \u{ff14}8\u{662}7\u{967}6\u{ff13}9', '48271639'],
];

test('D02P and D03P, one value in two scripts of its digits, are two counters, each decoded as written; D01P, D05P and D07P, a phone, an IBAN and an account, one identity and one tag', async () => {
    for (const [id, text, first] of SECOND_DIGITS) {
        const result = await masked(text, [['17/06/1988', 'dob'], ['48271639', 'bank_account'], ['+44 20 7946 0183', 'phone']]);
        const tags = parseTags(result.masked).map((t) => result.masked.slice(t.start, t.end));
        assert.equal(tags.length, 2, `${id}: ${result.masked}`);
        const [line1, line2] = text.split('\n');
        const at = line2!.indexOf(': ') + 2;
        assert.notEqual(line2!.slice(at), first, id);
        if (id === 'D02P' || id === 'D03P') {
            assert.notEqual(tags[0], tags[1], `${id}: ${result.masked}`);
            assert.deepEqual(result.dictionary.tier3.map((v) => v.value), [first, line2!.slice(at)], id);
            assert.equal(decodeWith(result), text, id);
            continue;
        }
        // An identity comes back as its first form in the write.
        assert.equal(tags[0], tags[1], `${id}: ${result.masked}`);
        assert.equal(decodeWith(result), `${line1}\n${line2!.slice(0, at)}${first}`, id);
    }
});

/**
 * Texts that write one sum in two scripts of its digits -- in lines, pipe tables, CSV rows and sentences, and a fixed-width table
 * (P05) -- each with its count of sums: read through the digits' view, each sum's two writings would be one counter.
 */
const SUMS_IN_TWO_SCRIPTS: ReadonlyArray<readonly [id: string, text: string, sums: number]> = [
    ['S17', 'Amount: £842.65\nAmount: £\u{668}\u{664}\u{662}.\u{666}\u{665}', 2],
    ['S18', '| Record | Amount | Note |\n| --- | --- | --- |\n| First | €763.28 | confirmed |\n| Second | €\u{6f7}\u{6f6}\u{6f3}.\u{6f2}\u{6f8} | confirmed |', 2],
    ['S19', 'Record,Amount,Note\nFirst,"$521.49",confirmed\nSecond,"$\u{96b}\u{968}\u{967}.\u{96a}\u{96f}",confirmed', 2],
    ['S20', 'The first record gives amount: GBP 936.72; the second record gives amount: GBP \u{9ef}\u{9e9}\u{9ec}.\u{9ed}\u{9e8}.', 2],
    ['S21', 'Amount: EUR 418.36\nAmount: EUR \u{e54}\u{e51}\u{e58}.\u{e53}\u{e56}', 2],
    ['S22', '| Record | Amount | Note |\n| --- | --- | --- |\n| First | USD 627.84 | confirmed |\n| Second | USD \u{ff16}\u{ff12}\u{ff17}.\u{ff18}\u{ff14} | confirmed |', 2],
    ['S23', 'Record,Amount,Note\nFirst,"£285.16",confirmed\nSecond,"£2\u{668}\u{96b}.1\u{6f6}",confirmed', 2],
    ['S26', '| Record | Amount | Note |\n| --- | --- | --- |\n| First | £00124.50 | confirmed |\n| Second | £\u{e50}\u{e50}\u{e51}\u{e52}\u{e54}.\u{e55}\u{e50} | confirmed |', 2],
    ['S32', 'The first record gives amount: EUR 275.48; the second record gives amount: EUR \u{9e8}\u{9ed}\u{9eb}.\u{9ea}\u{9ee}.', 2],
    ['P05', 'Amount: £\u{ff12}\u{ff15}\u{ff17}.\u{ff14}\u{ff10}\nRecord     Amount    Tax\nSecond     £257.40   £5.00', 3],
];

test('one sum written in two scripts of its digits -- in lines, tables, CSV rows and sentences, and the detection set\'s forms -- is a counter for each writing, each decoded as written', async () => {
    for (const [id, text, sums] of SUMS_IN_TWO_SCRIPTS) {
        const result = await masked(text);
        const tags = tier3Tags(result.masked);
        assert.equal(tags.length, sums, `${id}: ${result.masked}`);
        assert.equal(new Set(tags).size, sums, `${id}: ${result.masked}`);
        assert.equal(decodeWith(result), text, id);
    }
    // Two forms of the detection set, a sum's digits in another script and its marks ASCII's (its digit-pos-fd-amount-zip
    // and digit-pos-ar-ascii-punct cases).
    await counters(AMOUNT, '$2,316.40', FULLWIDTH_DIGITS('$2,316.40'), false, 'fullwidth digits, ASCII marks');
    await counters(AMOUNT, '£1,045.20', ARABIC('£1,045.20'), false, 'Arabic-Indic digits, ASCII marks');
});

test('a date of birth or an amount written in another script of its digits, mixing scripts, or in fullwidth forms, is a counter of its own, decoded as written; the same writing twice is one counter', async () => {
    const values: ReadonlyArray<readonly [label: string, value: string]> = [
        [AMOUNT, '£257.40'], [AMOUNT, '£842.65'], [AMOUNT, '$1,250.00'], [AMOUNT, 'GBP 980.00'], [AMOUNT, '2,450.75 EUR'],
        [AMOUNT, '2\u{66c}450\u{66b}75 EUR'], [AMOUNT, '€1\u{66c}257'], [AMOUNT, '300 dollars'], [AMOUNT, '-$45.10'], [AMOUNT, '$1,257,000'],
        [AMOUNT, '$1234.567'], [AMOUNT, '$1.25'], [AMOUNT, '€1.257'], [AMOUNT, '$5 million'],
        [DATE_OF_BIRTH, '17/06/1988'], [DATE_OF_BIRTH, '1988-06-17'], [DATE_OF_BIRTH, '12 March 1990'], [DATE_OF_BIRTH, 'June 17, 1988'],
    ];
    const ways: readonly Write[] = [...SCRIPTS, ['fullwidth forms', fullwidth]];
    for (const [label, value] of values) {
        for (const [way, write] of ways) {
            const other = write(value);
            await counters(label, value, other, false, `${value}, ${way}`);
            await counters(label, other, value, false, `${value}, ${way}, written first`);
            await counters(label, other, other, true, `${value}, ${way}, the same writing twice`);
        }
    }
});

test('"€01.234", 1234 as ICU\'s de-DE pads it, and the decimal 1.234 in Arabic-Indic, fullwidth or Devanagari digits are two counters, each decoded as written', async () => {
    // ICU's own form of the padded integer: if it changes, this says so.
    assert.equal(new Intl.NumberFormat('de-DE', { minimumIntegerDigits: 5 }).format(1234), '01.234');
    // Each pair is one writing in the digits' view (readDigits): the Arabic separators, fullwidth digits and dot, Devanagari digits.
    const four: ReadonlyArray<readonly [a: string, b: string, why: string]> = [
        ['€01.234', `€${ARABIC('01')}\u{66b}${ARABIC('234')}`, 'P01, the Arabic decimal separator'],
        ['€0,125', `€${ARABIC('0')}\u{66c}${ARABIC('125')}`, 'P02, the Arabic thousands separator'],
        ['€01.234', `€${FULLWIDTH_DIGITS('01')}\u{ff0e}${FULLWIDTH_DIGITS('234')}`, 'fullwidth digits and dot'],
        ['€01.234', DEVANAGARI('€01.234'), 'Devanagari digits and an ASCII dot'],
    ];
    for (const [a, b, why] of four) {
        await counters(AMOUNT, a, b, false, why);
        await counters(AMOUNT, b, a, false, `${why}, written first`);
    }
});

test('a sum written with the fullwidth or the Arabic marks keeps its row\'s cells -- a counter of its own, decoded as written -- in a CSV, a TSV, a pipe table and a fixed-width one; and a date of birth with a fullwidth slash in a CSV row', async () => {
    const wide = '\u{ff11}\u{ff0c}\u{ff12}\u{ff13}\u{ff14}\u{ff0e}\u{ff15}\u{ff10}';
    const arabic = `${ARABIC('1')}\u{66c}${ARABIC('234')}\u{66b}${ARABIC('50')}`;
    const fields = (line: string, separator: string) => line.split(separator).length;
    for (const second of [wide, arabic]) {
        const rows: ReadonlyArray<readonly [kind: string, table: string, separator: string | null]> = [
            // The space after the record's comma is the row's.
            ['CSV', `Record,Amount,Note\nSecond, USD ${second},ready`, ','],
            ['TSV', `Record\tAmount\tNote\nSecond\tUSD ${second}\tready`, '\t'],
            ['pipe', `| Record | Amount | Note |\n| --- | --- | --- |\n| Second | USD ${second} | ready |`, '|'],
            ['fixed-width', `Record  Amount            Note\nSecond  USD ${second}  ready`, null],
        ];
        for (const [kind, table, separator] of rows) {
            const text = `Amount: USD 1,234.50\n\n${table}`;
            const result = await masked(text);
            const tags = tier3Tags(result.masked);
            assert.equal(tags.length, 2, `${kind}, ${hex(second[1]!)}: ${result.masked}`);
            assert.notEqual(tags[0], tags[1], `${kind}, ${hex(second[1]!)}: ${result.masked}`);
            const decoded = decodeWith(result);
            assert.equal(decoded, text, `${kind}, ${hex(second[1]!)}`);
            if (separator !== null) assert.equal(fields(decoded.split('\n').at(-1)!, separator), fields(text.split('\n').at(-1)!, separator), kind);
        }
    }
    const text = 'Date of birth: 17/06/1988\n\nName,Date of birth,City\nSecond, DOB 17\u{ff0f}06\u{ff0f}1988,Leeds';
    const result = await masked(text, [['17/06/1988', 'dob']]);
    const tags = tier3Tags(result.masked);
    assert.equal(tags.length, 2, result.masked);
    assert.notEqual(tags[0], tags[1], result.masked);
    assert.equal(decodeWith(result), text);
    assert.equal(decodeWith(result).split('\n').at(-1)!.split(',').length, 3);
});

test('a sum whose value its reader\'s language decides is a counter for each writing: ICU\'s compact "US$ 1M", a million in Dzongkha with a Tibetan digit and a billion in Javanese with an ASCII one (J1), and "$1,234.50", en-AU\'s Australian dollars, against US dollars in Marathi\'s Devanagari digits (J2); the same writing twice is one counter, whatever its readers take it for', async () => {
    const compact = (locale: string, n: number) => new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD', notation: 'compact' }).format(n);
    const money = (locale: string, currency: string) => new Intl.NumberFormat(locale, { style: 'currency', currency }).format(1234.5);
    // ICU's own forms: if they change, this says so.
    const million = compact('dz', 1e6);
    const billion = compact('jv', 1e9);
    assert.equal(million, 'US$\u{a0}\u{f21}M');
    assert.equal(billion, 'US$\u{a0}1M');
    const aud = money('en-AU', 'AUD');
    const usd = money('mr', 'USD');
    assert.equal(aud, '$1,234.50');
    assert.equal(usd, '$\u{967},\u{968}\u{969}\u{96a}.\u{96b}\u{966}');
    for (const [a, b, why] of [[million, billion, 'J1'], [aud, usd, 'J2']] as const) {
        assert.ok(readWhole(AMOUNT, a) && readWhole(AMOUNT, b), why);
        await counters(AMOUNT, a, b, false, why);
        await counters(AMOUNT, b, a, false, `${why}, written first`);
    }
    // One writing, two values to two readers: one counter, the currency or the magnitude the text leaves to its reader.
    assert.equal(money('en-US', 'USD'), aud);
    await counters(AMOUNT, aud, money('en-US', 'USD'), true, 'AUD in en-AU and USD in en-US, one writing');
});

test('a date ICU writes in another calendar than the Gregorian -- in ASCII digits, or by the Gregorian months\' names -- and the Gregorian date of the same digits in other digits are two counters, each decoded as written', async () => {
    const numeric = (locale: string, t: number) => new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'UTC' }).format(t);
    // ICU's own forms: a lunar date (Chinese, Korean), an Ethiopian one with no era written, an Indian national one, the
    // Ethiopian thirteenth month. If they change, this says so. Each against the Gregorian date of the same digits,
    // which ICU writes in fullwidth digits with the fullwidth numbering: month first in en, day first in en-IN.
    const icu: ReadonlyArray<readonly [locale: string, t: number, written: string, gregorian: string, at: number, why: string]> = [
        ['en-u-ca-chinese', Date.UTC(1988, 6, 7), '5/24/1988', 'en-u-nu-fullwide', Date.UTC(1988, 4, 24), 'a Chinese lunar date, 7 July 1988'],
        ['en-u-ca-dangi', Date.UTC(1988, 6, 7), '5/24/1988', 'en-u-nu-fullwide', Date.UTC(1988, 4, 24), 'a Korean lunar date, 7 July 1988'],
        ['am-ET-u-ca-ethiopic', Date.UTC(1988, 5, 17), '10/10/1980', 'en-IN-u-nu-fullwide', Date.UTC(1980, 9, 10), 'an Ethiopian date, 17 June 1988'],
        ['hi-IN-u-ca-indian', Date.UTC(1988, 5, 17), '27/3/1910 \u{936}\u{915}', 'en-IN-u-nu-fullwide', Date.UTC(1910, 2, 27), 'an Indian national date, 17 June 1988'],
        ['en-u-ca-ethiopic', Date.UTC(1980, 8, 8), '13/3/1972 AM', 'en-IN-u-nu-fullwide', Date.UTC(1972, 2, 13), 'the Ethiopian thirteenth month, 8 September 1980'],
    ];
    for (const [locale, t, written, gregorian, at, why] of icu) {
        assert.equal(numeric(locale, t), written, why);
        const read = written.split(' ')[0]!;
        const other = numeric(gregorian, at);
        assert.equal(readDigits(other), read, `${why}: the same digits`);
        await counters(DATE_OF_BIRTH, read, other, false, why);
        await counters(DATE_OF_BIRTH, other, read, false, `${why}, written first`);
    }
    // By the month's name: Malay gives the Korean and Chinese lunar months the Gregorian names English shares -- in
    // ICU's long style 4, 6, 9 and 11 (April, Jun, September, November), in its medium style also 1, 2 and 7 (Jan, Feb,
    // Jul) --, the cyclic year after the date the detector reads; the Buddhist era writes the Gregorian months, its years
    // 1800 to 2099 being CE 1257 to 1556, in ASCII digits or in Thai.
    const styled = (style: 'long' | 'medium', locale: string, t: number) => new Intl.DateTimeFormat(locale, { dateStyle: style, timeZone: 'UTC' }).format(t);
    const named: ReadonlyArray<readonly [style: 'long' | 'medium', locale: string, t: number, written: string, gregorian: string, at: number, why: string]> = [
        ['long', 'ms-u-ca-dangi', Date.UTC(1950, 5, 15), '30 April 1950(geng-yin)', 'en-GB-u-nu-fullwide', Date.UTC(1950, 3, 30), 'a Korean lunar date in Malay, 15 June 1950'],
        ['long', 'ms-u-ca-chinese', Date.UTC(1950, 9, 15), '5 September 1950(geng-yin)', 'en-GB-u-nu-fullwide', Date.UTC(1950, 8, 5), 'a Chinese lunar date in Malay, 15 October 1950'],
        ['medium', 'ms-u-ca-chinese', Date.UTC(1960, 1, 9), '13 Jan 1960', 'en-GB-u-nu-fullwide', Date.UTC(1960, 0, 13), 'a Chinese lunar date in Malay\'s medium style, 9 February 1960'],
        ['long', 'en-u-ca-buddhist', Date.UTC(1452, 3, 15), 'April 6, 1995 BE', 'en-u-nu-fullwide', Date.UTC(1995, 3, 6), 'a Buddhist-era date, 15 April 1452'],
        ['long', 'en-u-ca-buddhist-nu-thai', Date.UTC(1452, 3, 15), 'April \u{e56}, \u{e51}\u{e59}\u{e59}\u{e55} BE', 'en-US', Date.UTC(1995, 3, 6), 'a Buddhist-era date in Thai digits, 15 April 1452'],
    ];
    for (const [style, locale, t, written, gregorian, at, why] of named) {
        assert.equal(styled(style, locale, t), written, why);
        const read = written.replace(/(?:\(.*\)| BE)$/, '');
        const other = styled(style, gregorian, at);
        assert.equal(readDigits(other), readDigits(read), `${why}: the same digits`);
        await counters(DATE_OF_BIRTH, read, other, false, why);
        await counters(DATE_OF_BIRTH, other, read, false, `${why}, written first`);
    }
});

const SEPARATORS = Array.from({ length: 0x10000 }, (_, c) => c)
    .filter((c) => (c < 0xd800 || c > 0xdfff) && new RegExp(`^${SPACE}$`, 'u').test(String.fromCharCode(c)))
    .map((c) => String.fromCharCode(c));

test('the separators of a pasted text are the layout\'s: a date or an amount written with another of them, or with one more or less, is a counter of its own, decoded as written', async () => {
    assert.equal(SEPARATORS.length, 25);
    for (const [label, value] of [[DATE_OF_BIRTH, '12 March 1990'], [AMOUNT, 'GBP 980.00'], [AMOUNT, '$5 million']] as const) {
        for (const s of SEPARATORS.filter((x) => x !== ' ')) {
            await counters(label, value, value.replaceAll(' ', s), false, `${value}, ${hex(s)}`);
            await counters(label, ARABIC(value), ARABIC(value).replaceAll(' ', s), false, `${value} in Arabic-Indic digits, ${hex(s)}`);
        }
    }
    for (const [a, b] of [['£257.40', '£ 257.40'], ['£ 257.40', '£  257.40'], ['$5m', '$5 m'], ['EUR 99', 'EUR99'], ['GBP 980.00', 'GBP    980.00']]) {
        await counters(AMOUNT, a, b, false, `${a} / ${b}`);
    }
});

test('a sum or a date read across a table\'s cells is a counter of its own, and every row decodes with its cells, whatever separator the sentence before it wrote', async () => {
    // The sentence's sum stands first, the row's after it across the Currency and Amount cells: one counter for both would
    // give the row back as "03/03", "GBP 1,250.50", "1.50", "cleared", Amount the fee.
    const tabs = 'Statement summary: you paid GBP 1,250.50 to the landlord on 3 March.\n\n'
        + 'Date\tCurrency\tAmount\tFee\tStatus\n03/03\tGBP\t1,250.50\t1.50\tcleared\n04/03\tGBP\t80.00\t0.00\tpending';
    for (const text of [tabs, tabs.split('\n\n').reverse().join('\n\n')]) {
        const result = await masked(text);
        assert.equal(decodeWith(result), text, result.masked);
        assert.deepEqual(decodeWith(result).split('\n').filter((l) => l.includes('\t')).map((l) => l.split('\t').length), [5, 5, 5]);
    }
    // A fixed-width table's row read across one space, after the sentence's sum written with another separator -- no-break,
    // zero-width, a word joiner, a direction mark, the ideographic space.
    for (const s of ['\u{a0}', '\u{200b}', '\u{2060}', '\u{200f}', '\u{3000}']) {
        const text = `Paid GBP${s}1,250.50 to the landlord on 3 March.\n\nDate  Cur Amount   Fee  Status\n03/03 GBP 1,250.50 1.50 cleared\n04/03 GBP 80.00    0.00 pending`;
        const result = await masked(text);
        assert.equal(decodeWith(result), text, `${hex(s)}: ${result.masked}`);
    }
    await counters(DATE_OF_BIRTH, '28 May 1948', '28\tMay\t1948', false, 'a date across a table\'s cells');
});

test('two writings of a date or an amount that differ in one character the digits\' view reads otherwise -- a fullwidth letter, mark or sign, an Arabic separator -- are two counters, each decoded as written', async () => {
    // Every code unit of the BMP the view writes otherwise and that is no decimal digit, from the view itself: the
    // fullwidth forms' punctuation, letters and signs, the fullwidth signs, the Arabic decimal and thousands separators.
    const others: string[] = [];
    for (let c = 0; c < 0x10000; c++) {
        const ch = String.fromCharCode(c);
        if ((c < 0xd800 || c > 0xdfff) && readDigits(ch) !== ch && !/\p{Nd}/u.test(ch)) others.push(ch);
    }
    assert.equal(others.length, 93);
    // Values the detectors read whole, every letter of a code, a word or a month among them, in each case.
    const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const hosts: ReadonlyArray<readonly [label: string, value: string]> = [
        [AMOUNT, '$1,250.00'], [AMOUNT, '-$45.10'], [AMOUNT, '£257.40'], [AMOUNT, '¥12,000'], [AMOUNT, '$5 million'], [AMOUNT, '$5k'],
        ...['USD', 'GBP', 'EUR', 'AUD', 'NZD', 'JPY', 'CHF', 'CNY', 'INR', 'HKD', 'SGD', 'SEK', 'NOK', 'DKK', 'ZAR', 'MXN', 'BRL', 'PLN', 'CZK',
            'HUF', 'AED', 'MYR', 'KRW', 'TWD', 'NGN', 'KES', 'EGP', 'PKR'].flatMap((c) => [[AMOUNT, `${c} 980.00`], [AMOUNT, `${c.toLowerCase()} 980.00`]] as const),
        [AMOUNT, '300 dollars'], [AMOUNT, '300 QUID'], [AMOUNT, '300 quid'], [AMOUNT, '300 Bucks'],
        ...months.flatMap((m) => [[DATE_OF_BIRTH, `12 ${m} 1990`], [DATE_OF_BIRTH, `12 ${m.toUpperCase()} 1990`]] as const),
        [DATE_OF_BIRTH, '17/06/1988'], [DATE_OF_BIRTH, '17-06-1988'], [DATE_OF_BIRTH, '17.06.1988'],
    ];
    for (const [label, value] of hosts) assert.ok(readWhole(label, value), value);
    let hosted = 0;
    for (const ch of others) {
        const ascii = readDigits(ch);
        // The first value that holds its ASCII form and is still read whole with the character there.
        for (const [label, value] of hosts) {
            const at = value.indexOf(ascii);
            if (at < 0) continue;
            const other = value.slice(0, at) + ch + value.slice(at + 1);
            if (!readWhole(label, other)) continue;
            await counters(label, value, other, false, `${hex(ch)} in ${value}`);
            // The positive control: the same writing twice, one counter.
            await counters(label, other, other, true, `${hex(ch)} in ${value}, the same writing twice`);
            hosted++;
            break;
        }
    }
    // The 32 others are punctuation no date or amount holds (the fullwidth number sign, percent sign, commercial at...)
    // and the cent, not, macron, broken bar and won signs, which no detector reads.
    assert.equal(hosted, 61);
});

test('a value its text\'s convention decides -- a date\'s calendar and order, a sum\'s one mark, a zero first -- is a counter for each writing, decoded as written, one counter in its own writing alone', async () => {
    // A US form and an Indian passport, a Nepali citizenship certificate (the Bikram Sambat runs 56 years ahead) and a
    // passport, a Dutch invoice and a Japanese quote, a Phnom Penh office's total in Khmer digits, the Arabic separators.
    const apart: ReadonlyArray<readonly [label: string, a: string, b: string, why: string]> = [
        [DATE_OF_BIRTH, '2020-05-15', DEVANAGARI('2020-05-15'), 'a Bikram Sambat date, year first'], [DATE_OF_BIRTH, '25/08/2015', DEVANAGARI('25/08/2015'), 'a Bikram Sambat date, day first'],
        [DATE_OF_BIRTH, '06/07/1988', DEVANAGARI('06/07/1988'), 'day and month, Devanagari'], [DATE_OF_BIRTH, '06/07/1988', ARABIC('06/07/1988'), 'day and month, Arabic-Indic'],
        [DATE_OF_BIRTH, '06.07.1988', FULLWIDTH_DIGITS('06.07.1988'), 'day and month with dots, fullwidth'], [DATE_OF_BIRTH, '06-07-1988', fullwidth('06-07-1988'), 'day and month with hyphens, fullwidth'],
        [DATE_OF_BIRTH, '06/12/1988', FULLWIDTH_DIGITS('06/12/1988'), 'a twelve'], [DATE_OF_BIRTH, '17/06/88', fullwidth('17/06/88'), 'a two-digit year, fullwidth'],
        [DATE_OF_BIRTH, '6/07/88', FULLWIDTH_DIGITS('6/07/88'), 'a two-digit year after a one-digit day'],
        [DATE_OF_BIRTH, '05/05/1988', inDigits('05/05/1988', [0x30, 0xff10]), 'the same number twice, ASCII and fullwidth in turn'],
        [DATE_OF_BIRTH, '6th of June 1988', FULLWIDTH_DIGITS('6th of June 1988'), 'an ordinal and the month by name, fullwidth digits'], [DATE_OF_BIRTH, '06-Jun-1988', inDigits('06-Jun-1988', DIGIT_ZEROS), 'the month abbreviated, every script in turn'],
        [AMOUNT, '€1.257', '€\u{ff11}\u{ff0e}\u{ff12}\u{ff15}\u{ff17}', 'a dot, fullwidth'], [AMOUNT, '€1,257', '€\u{ff11}\u{ff0c}\u{ff12}\u{ff15}\u{ff17}', 'a comma, fullwidth'],
        [AMOUNT, '$1.257', '$\u{17e1}.\u{17e2}\u{17e5}\u{17e7}', 'a dot, Khmer'], [AMOUNT, '$1.257', '$\u{ed1}.\u{ed2}\u{ed5}\u{ed7}', 'a dot, Lao'],
        [AMOUNT, '$12.345', ARABIC('$12.345'), 'two digits before the mark'], [AMOUNT, '$123,456', ARABIC('$123,456'), 'three digits before the mark'],
        [AMOUNT, '1.257 EUR', DEVANAGARI('1.257 EUR'), 'a code after'],
        [AMOUNT, '€0.257', DEVANAGARI('€0.257'), 'a zero before a dot'], [AMOUNT, '€0,257', ARABIC('€0,257'), 'a zero before a comma'],
        [AMOUNT, '€1.257', `€${ARABIC('1')}\u{66b}${ARABIC('257')}`, 'an ASCII dot and the Arabic decimal separator'],
        [AMOUNT, '€1,257', `€${ARABIC('1')}\u{66c}${ARABIC('257')}`, 'an ASCII comma and the Arabic thousands separator'],
        [AMOUNT, `€${ARABIC('1')}\u{66c}${ARABIC('257')}`, `€${PERSIAN('1')}\u{66c}${PERSIAN('257')}`, 'the Arabic thousands separator, Arabic-Indic and Persian digits'],
    ];
    for (const [label, a, b, why] of apart) {
        await counters(label, a, b, false, why);
        await counters(label, b, a, false, `${why}, written first`);
    }
    for (const [label, value] of [[DATE_OF_BIRTH, DEVANAGARI('2020-05-15')], [DATE_OF_BIRTH, '06/07/1988'], [DATE_OF_BIRTH, FULLWIDTH_DIGITS('17/06/1988')],
        [AMOUNT, '€1.257'], [AMOUNT, '€01.234'], [AMOUNT, DEVANAGARI('1.257 EUR')]] as const) {
        await counters(label, value, value, true, `${value}, the same writing`);
    }
});

/** Two values a write may hold: each pair two counters, whatever script either is written in. */
const TWO_VALUES: ReadonlyArray<readonly [label: string, a: string, b: string, why: string]> = [
    [DATE_OF_BIRTH, '17/06/1988', '18/06/1988', 'the day'], [DATE_OF_BIRTH, '17/06/1988', '17/07/1988', 'the month'],
    [DATE_OF_BIRTH, '17/06/1988', '17/06/1989', 'the year'], [DATE_OF_BIRTH, '06/07/1988', '07/06/1988', 'the fields in another order'],
    [DATE_OF_BIRTH, '1988-06-07', '1988-07-06', 'the fields in another order, the year first'],
    [DATE_OF_BIRTH, '12 March 1990', '13 March 1990', 'the day, the month by name'], [DATE_OF_BIRTH, '12 March 1990', '12 April 1990', 'the month by name'],
    [DATE_OF_BIRTH, '12 March 1990', '12 March 1991', 'the year, the month by name'],
    [DATE_OF_BIRTH, '1/11/1988', '11/1/1988', 'the same digits, read in their order, two dates'],
    [AMOUNT, '£257.40', '€257.40', 'two currencies'], [AMOUNT, '£257.40', '$257.40', 'two currencies'],
    [AMOUNT, '€257.40', '$257.40', 'two currencies'], [AMOUNT, 'GBP 257.40', 'EUR 257.40', 'two codes'],
    [AMOUNT, '£257.40', '-£257.40', 'a sign and none'], [AMOUNT, 'GBP 257.40', 'GBP -257.40', 'a sign and none, after a code'],
    [AMOUNT, '£257.40', '£2257.40', 'a digit more'], [AMOUNT, '£257.40', '£25.40', 'a digit less'],
    [AMOUNT, '€1.257', '€1,257', 'two readings of the separators'], [AMOUNT, '£257.40', '£25,740', 'the same digits, another sum'],
    [AMOUNT, '$1,250.00', '$125,000', 'the same digits, another sum'], [AMOUNT, '$5 million', '$5 billion', 'two magnitudes'],
];

test('the permission: two values are two counters, in each script and across scripts', async () => {
    const ways: ReadonlyArray<readonly [name: string, a: (t: string) => string, b: (t: string) => string]> = [
        ['ASCII', (t) => t, (t) => t], ['Arabic-Indic', ARABIC, ARABIC], ['fullwidth digits', FULLWIDTH_DIGITS, FULLWIDTH_DIGITS],
        ['fullwidth forms', fullwidth, fullwidth], ['ASCII, then Arabic-Indic', (t) => t, ARABIC], ['Arabic-Indic, then ASCII', ARABIC, (t) => t],
        ['fullwidth forms, then ASCII', fullwidth, (t) => t], ['every script in turn, then ASCII', (t) => inDigits(t, DIGIT_ZEROS), (t) => t],
    ];
    for (const [label, a, b, why] of TWO_VALUES) {
        for (const [way, writeA, writeB] of ways) await counters(label, writeA(a), writeB(b), false, `${why}, ${way}`);
    }
});

test('every other writing of one value is a counter of its own: a numeric date\'s separator or order, a month written otherwise, a currency written otherwise, grouping, a trailing zero, a magnitude\'s case', async () => {
    const apart: ReadonlyArray<readonly [label: string, a: string, b: string]> = [
        [DATE_OF_BIRTH, '17/06/1988', '17-06-1988'], [DATE_OF_BIRTH, '17/06/1988', '17.06.1988'], [DATE_OF_BIRTH, '17/06/1988', '1988-06-17'],
        [DATE_OF_BIRTH, '17/06/1988', '06/17/1988'], [DATE_OF_BIRTH, '17/06/1988', '17 June 1988'], [DATE_OF_BIRTH, '17 June 1988', 'June 17, 1988'],
        [DATE_OF_BIRTH, '12 March 1990', '12 MARCH 1990'], [DATE_OF_BIRTH, '12 March 1990', '12 Mar 1990'], [DATE_OF_BIRTH, '12 March 1990', '12th March 1990'],
        [DATE_OF_BIRTH, '17/06/1988', '17/06/88'], [DATE_OF_BIRTH, '7/6/1988', '07/06/1988'],
        [AMOUNT, '£257.40', 'GBP 257.40'], [AMOUNT, 'GBP 257.40', '257.40 GBP'], [AMOUNT, '€99', 'EUR 99'], [AMOUNT, 'GBP 257.40', 'gbp 257.40'],
        [AMOUNT, '£1,257.40', '£1257.40'], [AMOUNT, '£257.40', '£257.4'], [AMOUNT, '£257', '£257.00'], [AMOUNT, '$5m', '$5M'],
        [AMOUNT, '$258', '258 dollars'],
    ];
    for (const [label, a, b] of apart) await counters(label, a, b, false, `${a} / ${b}`);
});

test('the permission: an address is its surface, in two scripts or with two separators two counters; a phone, an IBAN, an account one identity', async () => {
    for (const [a, b] of [['94107', DEVANAGARI('94107')], ['12 Mill Close, Leeds LS1 4AB', ARABIC('12 Mill Close, Leeds LS1 4AB')],
        ['12 Mill Close, Leeds LS1 4AB', '12\u{a0}Mill Close, Leeds LS1 4AB']]) {
        const label = /^\d+$/.test(a) ? 'ZIP code: ' : 'Address: ';
        const text = `${label}${a}\n${label}${b}`;
        const category = label === 'ZIP code: ' ? 'postcode' : 'address';
        const result = await masked(text, [[a, category], [b, category]]);
        const tags = tier3Tags(result.masked);
        assert.equal(tags.length, 2, result.masked);
        assert.ok(tags.every((t) => t.startsWith('[ADDRESS_')), result.masked);
        assert.notEqual(tags[0], tags[1], result.masked);
        assert.deepEqual(result.dictionary.tier3.map((v) => v.value), [a, b]);
        assert.equal(decodeWith(result), text);
    }
    // In one write the second writing finds the first's identity by its canonical; in two writes each mints its own
    // from its canonical, so the tag is the same only where the canonical is (a mutation minting it from the surface
    // is red in two writes alone). The fullwidth forms too: an identity is its canonical.
    for (const [label, value] of [['Phone: ', '+44 20 7946 0183'], ['IBAN: ', 'GB82 WEST 1234 5698 7654 32'], ['Account number: ', '48271639']]) {
        const read: Array<[string, Reading]> = label === 'Account number: ' ? [[value, 'bank_account']] : label === 'Phone: ' ? [[value, 'phone']] : [];
        const masked = (text: string) => maskedReading(text, read);
        const alone = (await masked(`${label}${value}`)).masked;
        assert.match(alone, /^[^[]*\[(?:PHONE|IDENTIFIER)_[0-9a-f]{16}\]$/, alone);
        for (const [script, write] of [...SCRIPTS, ['fullwidth forms', fullwidth] as const]) {
            const out = (await masked(`${label}${value}\n${label}${write(value)}`)).masked;
            const tags = parseTags(out).map((t) => out.slice(t.start, t.end));
            assert.equal(tags.length, 2, `${value}, ${script}: ${out}`);
            assert.equal(tags[0], tags[1], `${value}, ${script}: ${out}`);
            assert.equal((await masked(`${label}${write(value)}`)).masked, alone, `${value}, ${script}, in a write of its own`);
        }
    }
});

test('the round trip through the codec gbc/1: a write holding dates, sums and a phone in two scripts and a table gives back each Tier 3 value as written and the phone as its first form, every span at the text\'s own offsets', async () => {
    // Two astral symbols, the escape's own character -- two units once escaped -- and a counter's tag written by hand
    // before the values, CR LF and a blank line between them, so that a unit counted wrongly moves every offset after it;
    // dates and sums in two scripts; a sum with a no-break space; and a table's row with a sum across two cells, after the
    // same sum in a sentence.
    const devanagari = DEVANAGARI('06/07/1988');
    const text = '\u{1f4c4}\u{1f4de} \u{27e6} [AMOUNT_1] Date of birth: 17/06/1988\r\n\r\nPaid £257.40 on 3 May 2001, phone +44 20 7946 0183.\n'
        + `Date of birth: ${fullwidth('17/06/1988')}; paid £${ARABIC('257.40')}; phone ${FULLWIDTH_DIGITS('+44 20 7946 0183')}.\n`
        + `DOB 12 March ${ARABIC('1990')}, again £\u{a0}257.40 and €257.40; DOB 06/07/1988 and DOB ${devanagari}; DOB 12 March 1990.\n`
        + 'Paid GBP 1,250.50.\n\nDate\tCurrency\tAmount\n03/03\tGBP\t1,250.50';
    // The dates of birth are the model's: the double reads each date given in every writing of its digits.
    const { result, spans } = await maskDetailed(text, reading([['17/06/1988', 'dob'], ['12 March 1990', 'dob'], ['06/07/1988', 'dob'], ['+44 20 7946 0183', 'phone']]), new AbortController().signal);
    // The spans are on the text's own offsets: each covers what its detector read there.
    assert.deepEqual(spans.map((s) => [s.type, text.slice(s.start, s.end)]), [
        ['DOB', '17/06/1988'], ['AMOUNT', '£257.40'], ['PHONE', '+44 20 7946 0183'],
        ['DOB', fullwidth('17/06/1988')], ['AMOUNT', `£${ARABIC('257.40')}`], ['PHONE', FULLWIDTH_DIGITS('+44 20 7946 0183')],
        ['DOB', `12 March ${ARABIC('1990')}`], ['AMOUNT', '£\u{a0}257.40'], ['AMOUNT', '€257.40'], ['DOB', '06/07/1988'], ['DOB', devanagari], ['DOB', '12 March 1990'],
        ['AMOUNT', 'GBP 1,250.50'], ['AMOUNT', 'GBP\t1,250.50'],
    ]);
    // A date the model does not read, after "on", stays as written. Each Tier 3 writing is a counter of its own,
    // in the order it first stands, and the dictionary holds it as written.
    assert.deepEqual(result.dictionary.tier3.map((v) => [v.type, v.counter, v.value]), [
        ['DOB', 1, '17/06/1988'], ['AMOUNT', 1, '£257.40'], ['DOB', 2, fullwidth('17/06/1988')], ['AMOUNT', 2, `£${ARABIC('257.40')}`],
        ['DOB', 3, `12 March ${ARABIC('1990')}`], ['AMOUNT', 3, '£\u{a0}257.40'], ['AMOUNT', 4, '€257.40'], ['DOB', 4, '06/07/1988'], ['DOB', 5, devanagari],
        ['DOB', 6, '12 March 1990'], ['AMOUNT', 5, 'GBP 1,250.50'], ['AMOUNT', 6, 'GBP\t1,250.50'],
    ]);
    // Each span's tag names its counter or its identity, whose value is the first surface of the spans that took it.
    const first = new Map<string, string>();
    for (const s of spans) if (!first.has(s.tag)) first.set(s.tag, text.slice(s.start, s.end));
    let expected = '';
    let at = 0;
    for (const s of spans) {
        expected += text.slice(at, s.start) + first.get(s.tag)!;
        at = s.end;
    }
    expected += text.slice(at);
    const context = { ...FAMILY, namespace: result.namespace };
    const shape = shapeOf([result.masked], result.namespace, true);
    const opened = openFamilyDictionary(TEST_EPOCH_KEY, context, sealFamilyDictionary(TEST_EPOCH_KEY, 1, context, result.dictionary, shape, randomBytes));
    // The codec writes the values by type, then by counter: the same dictionary, in its own order.
    const ordered = (d: FamilyDictionary) => ({
        tier3: [...d.tier3].sort((x, y) => x.type.localeCompare(y.type) || x.counter - y.counter),
        forms: [...d.forms].sort((x, y) => x.id.localeCompare(y.id)),
    });
    assert.deepEqual(ordered(opened), ordered(result.dictionary));
    assert.equal(decodeWith(result, opened), expected);
    // Every Tier 3 value comes back as written; the phone written again in fullwidth digits as its first form.
    assert.equal(expected, text.replace(FULLWIDTH_DIGITS('+44 20 7946 0183'), '+44 20 7946 0183'));
    // The positive controls: another epoch's key opens nothing, and a write's tags without its dictionary stay tags.
    assert.throws(() => openFamilyDictionary(OTHER_EPOCH_KEY, context, sealFamilyDictionary(TEST_EPOCH_KEY, 1, context, result.dictionary, shape, randomBytes)));
    assert.notEqual(decodeWith(result, { tier3: [], forms: [] }), expected);
});
