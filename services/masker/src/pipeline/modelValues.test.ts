// The values the model reads (pipeline/modelValues.ts): what holds its kind, and the canonical each is keyed by -- the rule's where a
// rule reads the same value, so that one value a rule reads in one place and the model in another is one identity. The lessons hold it
// against: a phone read out in words dropped as no value; an account number, an IBAN, a national number keyed apart from the rule's
// reading of the same value; a handle's underscore and an IPv6 address's colons trimmed off; a count read in words masked as a phone; two
// phones made one identity by their written digits alone or by a repetition before a written digit dropped.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeMasked, escapeLiterals, parseTags, type ParsedTag } from '../../../../packages/gbtag/src/index.ts';
import { detectIbans, detectNinos, detectRoutingNumbers, detectSsns, detectUkVat } from '../detectors/identifiers.ts';
import type { DetectorSpan } from '../detectors/types.ts';
import { detectAll } from '../detectors/index.ts';
import type { Reading } from '../categories.ts';
import { WINDOW_PLAN } from '../ner/model.ts';
import { nerDouble, type DoubleName } from '../ner/testing/nerDouble.ts';
import { detectWindowed } from '../ner/windows.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { assertLinear } from '../testing/cost.ts';
import { mask } from './mask.ts';
import { holdsItsKind, holdsSpokenNumber, lastFourOf, modelValueCanonical, nationalCanonical, openingAt, spokenDigits } from './modelValues.ts';
import { escapePositions } from './spans.ts';
import { INERT } from '../detectors/separators.ts';
import { Prng } from '../testing/corpus/prng.ts';
import { codePointBefore } from './candidate.ts';
import { asFolded } from './fold.ts';

/** The canonical the rule gives the one span it reads over `value` in `text`. */
function ruleKey(detect: (text: string) => DetectorSpan[], text: string, value: string): string | undefined {
    const at = text.indexOf(value);
    const spans = detect(text).filter((s) => s.start <= at && at < s.end);
    assert.equal(spans.length, 1, `the rule reads ${value} in "${text}"`);
    return spans[0]!.canonical;
}

/** Whether the model's reading of `surface`, at its first place in `text`, holds its kind. */
function holds(reading: Parameters<typeof holdsItsKind>[0], text: string, surface = text): boolean {
    const start = text.indexOf(surface);
    assert.ok(start >= 0, `${surface} in "${text}"`);
    return holdsItsKind(reading, text, { start, end: start + surface.length });
}

test('@lesson a phone read out in words is a value: its digits from its words, one identity with the same phone written in digits', () => {
    for (const [spoken, digits] of [
        ['zero seven seven zero zero nine zero zero four six one', '07700900461'],
        ['oh one six one, four nine six, double oh double oh', '01614960000'],
        ['one eight hundred', '1800'],
    ] as const) {
        assert.equal(spokenDigits(spoken), digits, spoken);
    }
    for (const spoken of ['zero seven seven zero zero nine zero zero four six one', 'oh one six one, four nine six, double oh double oh']) {
        assert.ok(holds('phone', spoken), spoken);
    }
    assert.equal(modelValueCanonical('phone', 'zero seven seven zero zero nine zero zero four six one'), '+447700900461');
    assert.equal(modelValueCanonical('phone', '07700 900461'), '+447700900461', 'the same phone written in digits');
    // A word that is no number's makes no spoken phone: the reading holds no value of its kind.
    for (const none of ['Tel.', 'phone number', 'one way street', 'hundred']) assert.ok(!holds('phone', none), none);
});

test('@lesson a phone read in words alone is one in a spoken number as long as the shortest phone, seven digits: a count or a menu\'s choice is none, a phone read in groups is one in each group', () => {
    // The real model reads "nine" in "Dial nine for an outside line" as a phone, at 0.705, and "nine nine nine" too: neither is one.
    assert.ok(!holds('phone', 'Dial nine for an outside line.', 'nine'));
    assert.ok(!holds('phone', 'For emergencies dial nine nine nine.', 'nine nine nine'));
    assert.ok(!holds('phone', 'one eight hundred'), 'four digits alone');
    // The model reads a phone spoken in groups as a phone each: the spoken number around each is the phone's eleven digits.
    const grouped = 'Phone: one eight hundred, five five five, oh one nine nine.';
    for (const group of ['one eight hundred', 'five five five', 'oh one nine nine']) assert.ok(holds('phone', grouped, group), group);
    assert.ok(holds('phone', 'Mobile: zero seven seven zero zero 900461.', 'zero seven seven zero zero'), 'the digits written beside it count');
});

test('@lesson a phone is keyed by every digit it holds, written or spoken: two phones that share their written digits are two identities', () => {
    // Keyed by their written digits alone, "oh one six one four nine six 0000" and "oh two oh seven nine four six 0000", each a phone the
    // model reads, would be one identity, "noregion:0000", and the round trip would give the first back for the second.
    assert.equal(modelValueCanonical('phone', 'oh one six one four nine six 0000'), '+441614960000');
    assert.equal(modelValueCanonical('phone', 'oh two oh seven nine four six 0000'), '+442079460000');
    assert.notEqual(modelValueCanonical('phone', '07700 900 four six one'), modelValueCanonical('phone', '07700 900 one two three'));
    // The phone rule's canonical only where its one phone holds every digit of the value: an extension is the value's own, a label is not.
    assert.notEqual(modelValueCanonical('phone', '0161 496 0000 ext 123'), modelValueCanonical('phone', '0161 496 0000 ext 456'));
    assert.equal(modelValueCanonical('phone', 'Tel: 0161 496 0000'), modelValueCanonical('phone', '0161 496 0000'));
});

test('@lesson a number of the floor the model reads is keyed as its rule keys the same value, where the rule\'s shape and check hold', () => {
    const cases: Array<[Parameters<typeof modelValueCanonical>[0], string, (text: string) => DetectorSpan[], string, string]> = [
        ['iban', 'GB82-WEST-1234-5698-7654-32', detectIbans, 'IBAN: GB82 WEST 1234 5698 7654 32', 'GB82 WEST 1234 5698 7654 32'],
        ['bank_account', 'GB82 WEST 1234 5698 7654 32', detectIbans, 'IBAN: GB82 WEST 1234 5698 7654 32', 'GB82 WEST 1234 5698 7654 32'],
        ['national_id', 'qq 12 34 56 c', detectNinos, 'NI number: QQ123456C', 'QQ123456C'],
        ['national_id', '123456789', detectSsns, 'SSN: 123-45-6789', '123-45-6789'],
        ['tax_id', 'GB980780684', (t) => detectUkVat(t), 'Supplier GB 980 7806 84', 'GB 980 7806 84'],
        ['bank_code', '021000021', detectRoutingNumbers, 'Routing number 021000021', '021000021'],
    ];
    for (const [reading, surface, detect, text, value] of cases) {
        assert.equal(modelValueCanonical(reading, surface), ruleKey(detect, text, value), `${reading} ${surface}`);
    }
    // The keys of the sort code's and the account's rules, the model's too: a sort code's six digits, an account's -- one identity
    // whichever reads it.
    assert.equal(modelValueCanonical('bank_code', '12 34 56'), 'sortcode:123456');
    assert.equal(modelValueCanonical('bank_account', '3192 6819'), 'account:31926819');
    // Where no rule's shape or check holds, its letters and digits under "id:": an IBAN whose check fails, a passport.
    assert.equal(modelValueCanonical('iban', 'GB82 WEST 1234 5698 7654 33'), 'id:GB82WEST12345698765433');
    assert.equal(modelValueCanonical('passport', 'P1234567'), 'id:P1234567');
});

test('@lesson an IP address the model reads is keyed as the IP rule keys it: one address the model reads in one place and the rule in another is one identity', () => {
    // The IP rule's key (detectors/ip.ts): an address by its octets' or its groups' values; the model's own reading of any other as
    // written, in lowercase.
    assert.equal(modelValueCanonical('ip_address', '192.168.001.010'), 'ip4:192.168.1.10');
    assert.equal(modelValueCanonical('ip_address', '2001:DB8::1'), 'ip6:2001:db8:0:0:0:0:0:1');
    assert.equal(modelValueCanonical('ip_address', '2001:db8:0:0:0:0:0:1'), modelValueCanonical('ip_address', '2001:DB8::1'));
    assert.equal(modelValueCanonical('ip_address', 'Host-7'), 'ip:host-7');
});

test('@lesson the model\'s phone is keyed by its national shape: a trunk digit, an international prefix, a label before it', () => {
    for (const written of ['+44 (0)20 7946 0958', '0044 20 7946 0958', 'Tel: +44 20 7946 0958', '"+44 20 7946 0958"', '020 7946 0958']) {
        assert.equal(modelValueCanonical('phone', written), '+442079460958', written);
    }
    assert.equal(modelValueCanonical('phone', '0039 06 1234 5678'), '+390612345678');
});

test('@lesson a repetition applies to the digit after it, written or spoken, and to the first of a group of written digits: "double 1" is 11, "double 12" 112', () => {
    // A repetition dropped before a group of written digits would read "zero double 1 two" and "zero triple 1 two" both as 012, one
    // identity, the round trip giving the second back as the first.
    const forms: ReadonlyArray<readonly [string, string]> = [
        ['zero double one two', '0112'], ['zero triple one two', '01112'],
        ['zero double 1 two', '0112'], ['zero triple 1 two', '01112'],
        ['zero double oh two', '0002'], ['zero triple nought 2', '00002'],
        ['zero double 12', '0112'], ['zero triple 12', '01112'], ['0 double 1 2', '0112'], ['double 1 two', '112'],
        ['oh one six one, four nine six, double oh double oh', '01614960000'],
    ];
    for (const [surface, digits] of forms) assert.equal(spokenDigits(surface), digits, surface);
    // One value in any of its forms is one identity; two values are two.
    for (const same of ['zero double one two', 'zero double 1 two', 'zero double 12', '0 1 1 2', '0 double 1 2']) {
        assert.equal(modelValueCanonical('phone', same), modelValueCanonical('phone', '0112'), same);
    }
    assert.notEqual(modelValueCanonical('phone', 'zero double 1 two'), modelValueCanonical('phone', 'zero triple 1 two'));
    assert.notEqual(modelValueCanonical('phone', 'zero seven seven zero zero nine zero zero double 1 two'),
        modelValueCanonical('phone', 'zero seven seven zero zero nine zero zero triple 1 two'));
});

test('@lesson a repetition no digit follows -- the reading cut at a window\'s edge, or a word after it -- stays in the key: it never makes two numbers one', () => {
    // The bare word at the end of a reading stands for a digit the reading does not hold. Dropped, "... nine zero zero double" and
    // "... nine zero zero triple" would be one identity, and both the identity of "... nine zero zero" itself.
    const cut = 'zero seven seven zero zero nine zero zero';
    const keys = [cut, `${cut} double`, `${cut} triple`, `${cut} double double`, `${cut} double hundred`, `${cut} triple hundred`]
        .map((surface) => modelValueCanonical('phone', surface));
    assert.equal(new Set(keys).size, keys.length, keys.join(' '));
    assert.equal(spokenDigits(`${cut} double`), '07700900', 'the digits it holds: a repetition word is no digit');
    // A repetition that starts a reading, its digits before the window's cut, is the digit after it repeated.
    assert.equal(spokenDigits('double 1 two'), '112');
});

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

const DIGIT_WORDS: Readonly<Record<string, readonly string[]>> = {
    0: ['zero', 'oh', 'nought'], 1: ['one'], 2: ['two'], 3: ['three'], 4: ['four'], 5: ['five'], 6: ['six'], 7: ['seven'], 8: ['eight'], 9: ['nine'],
};

/** A number as runs of one digit, each one to three long: a run of two or three is what "double" and "triple" say. */
type Run = { readonly digit: string; readonly length: number };
const digitsOfRuns = (runs: readonly Run[]) => runs.map((r) => r.digit.repeat(r.length)).join('');

/**
 * A number read out as a phone is, in mixed forms: each run in digits, in words, or as "double" or "triple" before its digit; written
 * digits glued into groups or apart, so that a repetition stands before a group ("double 12"); zeros after a digit as "hundred" or
 * "thousand"; a label or none. `cutAt` stops it at that run's repetition word, as a window's edge or the model's own reading cuts one.
 */
function spoken(runs: readonly Run[], random: () => number, cutAt?: number): string {
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(random() * xs.length)]!;
    const word = (digit: string) => pick(DIGIT_WORDS[digit]!);
    const parts: Array<{ readonly text: string; readonly written: boolean }> = [];
    let held = 0;
    for (const [i, run] of runs.entries()) {
        const repeated = run.length >= 2 ? (run.length === 2 ? 'double' : 'triple') : undefined;
        if (i === cutAt && repeated !== undefined) {
            parts.push({ text: repeated, written: false });
            break;
        }
        const roll = random();
        if (run.digit === '0' && run.length >= 2 && held > 0 && roll < 0.1) {
            parts.push({ text: run.length === 2 ? 'hundred' : 'thousand', written: false });
        } else if (repeated !== undefined && roll < 0.55) {
            parts.push({ text: repeated, written: false });
            parts.push(random() < 0.6 ? { text: run.digit, written: true } : { text: word(run.digit), written: false });
        } else if (roll < 0.8) {
            parts.push({ text: run.digit.repeat(run.length), written: true });
        } else {
            for (let k = 0; k < run.length; k++) parts.push({ text: word(run.digit), written: false });
        }
        held += run.length;
    }
    let text = pick(['', '', 'Phone: ', 'Tel ', 'Mobile: ']);
    for (const [i, part] of parts.entries()) {
        const glued = i > 0 && part.written && parts[i - 1]!.written && random() < 0.6;
        text += i === 0 || glued ? part.text : `${pick([' ', ' ', ', ', ' - '])}${part.text}`;
    }
    return text;
}

/** The labels a phone's surface opens with, each read as one, and the digit a number word of it would begin a number with. */
const LABELLED_BY: ReadonlyArray<readonly [label: string, digit?: string]> = [
    ['Line two: ', '2'], ['Option three: ', '3'], ['Extension one: ', '1'], ['Call me on '], ['My number is '], ['Fax: '], ['Contact no. '],
    ['Home: '], ['Tel. no. '],
    // A label's index in digits: "Tel 1: 555 0100" is no "1 555 0100".
    ['Tel 1: ', '1'], ['Line 2: ', '2'], ['Phone 2: ', '2'], ['Office 3: ', '3'], ['Mobile 2: ', '2'], ['Home 1: ', '1'],
    // The real model's span of an indexed label, its index and colon without the label's words, and two written digits before a colon, an
    // index or an area code, after a label's words or alone: "1: 555 0100" is no "1 555 0100".
    ['1: ', '1'], ['2: ', '2'], ['two: ', '2'], ['nine: ', '9'], ['12: ', '12'], ['06: ', '06'], ['Tel 06: ', '06'], ['Phone 12: ', '12'],
    ['Tel 1: Line 2: ', '2'], ['0: ', '0'], ['oh: ', '0'], ['Tel 0: ', '0'],
];

test('@lesson two phone numbers are never one identity: generated pairs of different numbers, each in mixed forms, never share a key', () => {
    // The property: a pair of numbers that differ -- a run one longer, a digit changed, a digit more or less -- written each in several
    // mixed forms, the reading sometimes cut at a repetition word; every key the model's phone gets must name one number. Two numbers are
    // the same where the phone rule makes them one: NANP's leading 1, the UK's trunk 0, 00 for "+". A cut reading names the digits it
    // holds and the repetition it was cut at.
    const random = seeded(152);
    const valueOf = (digits: string) => digits.startsWith('00') && digits.length >= 9 ? `+${digits.slice(2)}` : nationalCanonical(digits);
    const numberOf = new Map<string, string>();
    const clash: string[] = [];
    const record = (surface: string, value: string) => {
        const key = modelValueCanonical('phone', surface);
        const seen = numberOf.get(key);
        if (seen === undefined) numberOf.set(key, value);
        else if (seen !== value && clash.length < 5) clash.push(`${JSON.stringify(surface)} (${value}) keyed ${key}, the key of ${seen}`);
    };
    const runsOf = (): Run[] => {
        const runs: Run[] = [];
        for (let total = 0, size = 7 + Math.floor(random() * 6); total < size;) {
            const r = random();
            const length = Math.min(r < 0.55 ? 1 : r < 0.85 ? 2 : 3, size - total);
            runs.push({ digit: String(Math.floor(random() * 10)), length });
            total += length;
        }
        return runs;
    };
    const changed = (runs: readonly Run[]): Run[] => {
        const out = [...runs];
        const i = Math.floor(random() * out.length);
        const r = random();
        if (r < 0.4) out[i] = { ...out[i]!, length: out[i]!.length === 3 ? 2 : out[i]!.length + 1 };
        else if (r < 0.7) out[i] = { ...out[i]!, digit: String((Number(out[i]!.digit) + 1 + Math.floor(random() * 9)) % 10) };
        else if (r < 0.85) out.splice(i, 0, { digit: String(Math.floor(random() * 10)), length: 1 });
        else if (out.length > 1) out.splice(i, 1);
        return out;
    };
    let pairs = 0;
    for (let trial = 0; trial < 1500; trial++) {
        const first = runsOf();
        const second = changed(first);
        if (valueOf(digitsOfRuns(first)) === valueOf(digitsOfRuns(second))) continue;
        pairs++;
        for (const runs of [first, second]) {
            for (let k = 0; k < 3; k++) record(spoken(runs, random), valueOf(digitsOfRuns(runs)));
            const at = runs.findIndex((r, i) => i > 0 && r.length >= 2);
            if (at > 0) record(spoken(runs, random, at), `cut:${digitsOfRuns(runs.slice(0, at))}:${runs[at]!.length}`);
            // Words before the digits: a label read as one names the number after it, whatever number word it holds, and the number that
            // word would begin names another -- "Line two: 555 1234" is no "2555 1234".
            const [word, digit] = LABELLED_BY[Math.floor(random() * LABELLED_BY.length)]!;
            record(`${word}${spoken(runs, random)}`, valueOf(digitsOfRuns(runs)));
            if (digit !== undefined) record(spoken([...[...digit].map((d) => ({ digit: d, length: 1 })), ...runs], random), valueOf(`${digit}${digitsOfRuns(runs)}`));
        }
    }
    assert.ok(pairs > 1000, `${pairs} pairs of different numbers`);
    assert.deepEqual(clash, [], clash.join('\n'));
});

test('@lesson a phone\'s label is read as one, and every other word before the number is the number\'s: a number word in a label is no digit, an exchange\'s name no label', () => {
    // Every word before the first digit read as a label would make the numbers of two exchanges' names one identity; a number word in a
    // label read as a digit would begin the number.
    const key = (surface: string) => modelValueCanonical('phone', surface);
    assert.notEqual(key('PEnnsylvania 6-5000'), key('BUtterfield 6-5000'));
    assert.notEqual(key('PEnnsylvania 6-5000'), key('6-5000'));
    for (const label of ['Line two: ', 'Option three: ', 'Tel ', 'Call me on ', 'My number is ', 'Phone number: ']) {
        assert.equal(key(`${label}555 1234`), key('555 1234'), label);
        assert.equal(key(`${label}five five five one two three four`), key('555 1234'), `${label}, spoken`);
    }
    assert.notEqual(key('Line two: 555 1234'), key('2555 1234'));
    assert.notEqual(key('Line two: five five five one two three four'), key('two five five five one two three four'));
    // An index in digits after a label's words is the label's, the label read up to its colon: the index never begins the number.
    for (const [labelled, alone, begun] of [['Tel 1: 555 0100', '555 0100', '1 555 0100'], ['Line 2: 555 1234', '555 1234', '2555 1234'],
        ['Office 3: 555-0199', '555-0199', '3555-0199'], ['Home 1: 2345 6789', '2345 6789', '12345 6789'], ['Mobile 2: 7946 0958', '7946 0958', '27946 0958']]) {
        assert.equal(key(labelled!), key(alone!), labelled);
        assert.notEqual(key(labelled!), key(begun!), labelled);
    }
    // A colon after words of no label leaves them the number's: a number spoken whole, an exchange's name -- any words before a colon read
    // as a label would make two numbers one.
    assert.notEqual(key('oh two oh: 7946 0958'), key('7946 0958'));
    assert.notEqual(key('zero one two one: 7946 0958'), key('oh two oh: 7946 0958'));
    assert.notEqual(key('five five five: 1234'), key('1234'));
    assert.notEqual(key('PEnnsylvania: 6-5000'), key('BUtterfield: 6-5000'));
    assert.notEqual(key('Ext 12: 555-1234'), key('Ext 1: 2555-1234'));
});

test('@lesson a lone index and its colon are no digit of a phone\'s number, the label\'s words in the span or not; two written digits before a colon stay in the key, apart', () => {
    // The real model's span of "Tel 1: 555 0100" is "1: 555 0100", the index and its colon without the label's word: an index read as the
    // label's only after a label's words would key it as "1 555 0100", two numbers one identity. Two digits before a colon may be an area
    // code: dropped, "Tel 06: 1234 5678" and "Tel 02: 1234 5678" would be one.
    const key = (surface: string) => modelValueCanonical('phone', surface);
    for (const [span, labelled, alone, begun] of [['1: 555 0100', 'Tel 1: 555 0100', '555 0100', '1 555 0100'],
        ['2: 555 1234', 'Line 2: 555 1234', '555 1234', '2555 1234'], ['3: 555-0199', 'Office 3: 555-0199', '555-0199', '3555-0199'],
        ['1: 2345 6789', 'Home 1: 2345 6789', '2345 6789', '12345 6789'], ['two: 555 1234', 'Line two: 555 1234', '555 1234', '2555 1234'],
        ['1: +44 20 7946 0958', 'Tel 1: +44 20 7946 0958', '+44 20 7946 0958', '1 44 20 7946 0958']]) {
        assert.equal(key(span!), key(alone!), span);
        assert.equal(key(span!), key(labelled!), span);
        assert.notEqual(key(span!), key(begun!), span);
    }
    for (const [a, b] of [['06: 1234 5678', '02: 1234 5678'], ['Tel 06: 1234 5678', 'Tel 02: 1234 5678'], ['06: 1234 5678', '1234 5678'],
        ['12: 555 0100', '12 555 0100'], ['12: 555 0100', '555 0100'], ['Tel 1: Line 2: 555 0100', '2 555 0100'], ['1:555 0100', '1 555 0100'],
        ['+1: 555 0100', '555 0100'], ['+1: 555 0100', '+1 555 0100'], ['0: 20 7946 0958', '20 7946 0958'], ['0: 20 7946 0958', '020 7946 0958'],
        ['Tel 0: 20 7946 0958', '20 7946 0958']]) {
        assert.notEqual(key(a!), key(b!), `${a} and ${b}`);
    }
    assert.equal(key('06: 1234 5678'), key('Tel 06: 1234 5678'), 'one key, the label\'s word in the span or not');
    // The spoken area code before a colon stays the number's: its last word follows a number's word, no index.
    assert.equal(key('oh two oh: 7946 0958'), key('020 7946 0958'));
    assertLinear('a phone\'s indexes', (surface: string) => modelValueCanonical('phone', surface), (length: number) => `${'1: '.repeat(Math.floor((length - 8) / 3))}555 0100`, 3_000, 20);
});

test('@lesson an international number drops its trunk "(0)" after "00" as after "+": one number, one identity', () => {
    // Kept after "00", the "(0)" would make "0044 (0)20 7946 0958" another identity than "+44 (0)20 7946 0958".
    const key = (surface: string) => modelValueCanonical('phone', surface);
    for (const written of ['0044 (0)20 7946 0958', '+44 (0)20 7946 0958', '+44 20 7946 0958', '0044 20 7946 0958', 'zero zero four four (0)20 7946 0958', '020 7946 0958']) {
        assert.equal(key(written), '+442079460958', written);
    }
    // Its control: a "(0)" after no country code is the national number's own trunk digit.
    assert.equal(key('(0)20 7946 0958'), '+442079460958');
});

test('@lesson two spoken phones that differ only by their repetition, each read in a window of its own, through mask(): two identities, and the round trip gives each back as it was written', async () => {
    // The second phone stands 3,600 units after the first, so that each is read in a window of its own. With their repetitions dropped,
    // both would be keyed 012, one tag, the second given back as "zero double 1 two". The readings are the phone readings of the real
    // runtime's answer, one score a surface.
    const first = 'Phone: zero seven seven zero zero nine zero zero double 1 two';
    const second = 'Phone: zero seven seven zero zero nine zero zero triple 1 two';
    const text = first + ' '.repeat(3600 - first.length) + second;
    const readings: DoubleName[] = [
        { surface: 'zero seven seven', category: 'phone', score: 0.848787 }, { surface: 'zero zero nine', category: 'phone', score: 0.691732 },
        { surface: 'zero double 1 two', category: 'phone', score: 0.645044 }, { surface: 'zero triple 1 two', category: 'phone', score: 0.696179 },
    ];
    const result = await mask(text, {
        keys: TEST_KEYS, ner: nerDouble({ names: readings }), findNames: (port, t, s) => detectWindowed(port, t, WINDOW_PLAN, s),
        windowPlan: WINDOW_PLAN, rootGeneration: 0, random: (n) => new Uint8Array(n).fill(7),
    }, new AbortController().signal);
    const phones = parseTags(result.masked).filter((t) => t.kind === 'tier12' && t.type === 'PHONE').map((t) => result.masked.slice(t.start, t.end));
    assert.equal(phones.length, 6, result.masked.replace(/ {2,}/g, ' '));
    assert.notEqual(phones[2], phones[5], 'the two numbers that differ by their repetition are two identities');
    assert.deepEqual([phones[0], phones[1]], [phones[3], phones[4]], 'the two groups they share are one identity each');
    const decoded = decodeMasked(result.masked, (tag: ParsedTag) => (tag.kind === 'tier12' ? result.dictionary.forms.find((f) => f.id === tag.id)?.form ?? undefined : undefined));
    assert.equal(decoded, text, 'the round trip, byte for byte');
});

test('@lesson a phone\'s key keeps in its place every word and every numeric character past its label that is no number\'s: two numbers that differ only there are two identities', () => {
    // Such a word -- a vanity number's letters, a tens word, "o" -- or a digit past the BMP, which no detector reads as a digit, passed
    // over would make "1-800-FLOWERS" and "1-800-GOT-JUNK" one identity, noregion:1800, the round trip giving the second back as the
    // first. A word before the number's first token is its label, passed over as the rule passes it; a key that keeps a word names one
    // number -- at worst one of two identities of a number written two ways, never one of two numbers.
    const bold = (digit: number) => String.fromCodePoint(0x1d7ce + digit);
    const apart: ReadonlyArray<readonly [string, string]> = [
        ['1-800-FLOWERS', '1-800-GOT-JUNK'], ['1-800-555-HELP', '1-800-555-CARE'], ['0800ABC', '0800XYZ'],
        ['555 twelve thirty four', '555 thirteen thirty four'], ['twelve thirty four 555', 'thirteen thirty four 555'], ['555 o 123', '555 123'],
        [`020 7946 095${bold(8)}`, `020 7946 095${bold(9)}`], [`${bold(0)}161 496 0000`, `${bold(1)}161 496 0000`],
    ];
    for (const [a, b] of apart) assert.notEqual(modelValueCanonical('phone', a), modelValueCanonical('phone', b), `${a} | ${b}`);
    // A label is passed over, and a letter's case is no part of the number.
    for (const [a, b] of [['Tel: 0161 496 0000', '0161 496 0000'], ['call 0161 496 0000', '0161 496 0000'], ['Mobile: 1-800-FLOWERS', '1-800-flowers']]) {
        assert.equal(modelValueCanonical('phone', a!), modelValueCanonical('phone', b!), `${a} | ${b}`);
    }
    assert.equal(modelValueCanonical('phone', 'Tel: 0161 496 0000'), '+441614960000', 'the rule\'s canonical where its one phone holds every token');
});

test('@lesson an international number is read so after its label too: its "+" before the number\'s first token, its "00", and a trunk "(0)" after its country code dropped', () => {
    // A "+" read at the surface's start alone would key "Tel: +45 three two 12 34 56", a Danish number, as the American "(453) 212-3456";
    // a trunk "(0)" kept, or "00" read as two digits, would make one number two identities.
    assert.equal(modelValueCanonical('phone', 'Tel: +45 three two 12 34 56'), '+4532123456');
    assert.notEqual(modelValueCanonical('phone', 'Tel: +45 three two 12 34 56'), modelValueCanonical('phone', '(453) 212-3456'));
    for (const written of ['+44 (0)161 496 double 0 double 0', '00 44 161 496 double 0 double 0', 'double 0 44 161 496 0000', 'Mobile: +44 161 496 double oh double oh']) {
        assert.equal(modelValueCanonical('phone', written), '+441614960000', written);
    }
});

test('@lesson the "+" of an international number is read whatever stands between it and the number but a letter or a digit, and spoken as "plus": two numbers are never one identity by it', () => {
    // A "+" read only where blanks alone stand between it and the number would let a format character the phone rule reads as a space -- a
    // zero-width space, a mark of direction, a word joiner -- or a bracket make "+45 three two 12 34 56", a Danish number, one identity
    // with the American "(453) 212-3456", the round trip giving the second back as the first. And "plus", the "+" read out, and "naught",
    // a zero, are read as such, no label to pass over.
    const american = modelValueCanonical('phone', '(453) 212-3456');
    for (const mark of [0x200b, 0x200c, 0x200d, 0x200e, 0x200f, 0x2060]) {
        const between = String.fromCodePoint(mark);
        for (const written of [`+${between}45 three two 12 34 56`, `Tel: +${between}45 three two 12 34 56`]) {
            assert.equal(modelValueCanonical('phone', written), '+4532123456', `U+${mark.toString(16)}: ${written.length}`);
        }
    }
    for (const written of ['+(45) three two 12 34 56', 'plus four five three two one two three four five six', 'Mobile plus 45 three two 12 34 56']) {
        assert.equal(modelValueCanonical('phone', written), '+4532123456', written);
        assert.notEqual(modelValueCanonical('phone', written), american, written);
    }
    // A word the key keeps names one number: the extension of a Danish number and of the American one are two.
    assert.notEqual(modelValueCanonical('phone', `+${String.fromCodePoint(0x200b)}45 32 12 34 56 ext 12`), modelValueCanonical('phone', '(453) 212-3456 ext 12'));
    assert.notEqual(modelValueCanonical('phone', 'naught seven seven zero zero nine zero zero one two three'), modelValueCanonical('phone', '770-090-0123'));
    assert.equal(modelValueCanonical('phone', 'naught seven seven zero zero nine zero zero one two three'), modelValueCanonical('phone', 'oh seven seven zero zero nine zero zero one two three'));
});

test('@lesson a Danish number written with a format character after its "+", beside the American number of its digits, through mask(): two identities, and the round trip byte for byte', async () => {
    // Keyed as the American number of its digits, the Danish number would be one identity with "(453) 212-3456", +14532123456, and the
    // round trip would give the American back as the Danish. The readings are the phone readings of the runtime's answer.
    for (const mark of [0x200b, 0x200e, 0x2060]) {
        const danish = `+${String.fromCodePoint(mark)}45 three two 12 34 56`;
        const text = `Tel: ${danish}. Office line in Ohio: (453) 212-3456.`;
        const result = await mask(text, {
            keys: TEST_KEYS,
            ner: nerDouble({ names: [{ surface: danish, category: 'phone', score: 0.9988 }, { surface: '(453) 212-3456', category: 'phone', score: 0.9996 }] }),
            findNames: (port, t, s) => detectWindowed(port, t, WINDOW_PLAN, s), windowPlan: WINDOW_PLAN, rootGeneration: 0, random: (n) => new Uint8Array(n).fill(7),
        }, new AbortController().signal);
        const phones = parseTags(result.masked).filter((t) => t.kind === 'tier12' && t.type === 'PHONE').map((t) => result.masked.slice(t.start, t.end));
        assert.equal(phones.length, 2, result.masked);
        assert.notEqual(phones[0], phones[1], `two identities, U+${mark.toString(16)}`);
        const decoded = decodeMasked(result.masked, (tag: ParsedTag) => (tag.kind === 'tier12' ? result.dictionary.forms.find((f) => f.id === tag.id)?.form ?? undefined : undefined));
        assert.equal(decoded, text, 'the round trip, byte for byte');
    }
});

test('@lesson a username keeps its case unless it is a handle, an "@" before it: two codes that differ by case are two identities', () => {
    // The model reads a case-sensitive code -- a video's id in a link -- as a username, at the label's low threshold: a key that folds its
    // case would make "AbCdEfGhIjK" and "abcdefghijk" one identity, the round trip giving one back for the other. A handle is one whatever
    // its case, as the services that issue handles read them.
    assert.notEqual(modelValueCanonical('username', 'AbCdEfGhIjK'), modelValueCanonical('username', 'abcdefghijk'));
    assert.equal(modelValueCanonical('username', '@Rowan'), 'username:rowan');
    assert.equal(modelValueCanonical('username', '@rowan'), 'username:rowan');
});

test('@lesson two vanity numbers, and two numbers that differ by a digit past the BMP, through mask(): two identities each, and the round trip gives each back as it was written', async () => {
    // The readings are the phone readings of the real runtime's answer on each text, one score a surface.
    const bold = (digit: number) => String.fromCodePoint(0x1d7ce + digit);
    const cases: ReadonlyArray<readonly [string, DoubleName[]]> = [
        ['For flowers, call 1-800-FLOWERS. For junk removal, call 1-800-GOT-JUNK.',
            [{ surface: '1-800-FLOWERS', category: 'phone', score: 0.9985 }, { surface: '1-800-GOT-JUNK', category: 'phone', score: 0.9876 }]],
        [`My numbers are 020 7946 095${bold(8)} and 020 7946 095${bold(9)}.`,
            [{ surface: `020 7946 095${bold(8)}`, category: 'phone', score: 1 }, { surface: `020 7946 095${bold(9)}`, category: 'phone', score: 1 }]],
    ];
    for (const [text, readings] of cases) {
        const result = await mask(text, {
            keys: TEST_KEYS, ner: nerDouble({ names: readings }), findNames: (port, t, s) => detectWindowed(port, t, WINDOW_PLAN, s),
            windowPlan: WINDOW_PLAN, rootGeneration: 0, random: (n) => new Uint8Array(n).fill(7),
        }, new AbortController().signal);
        const phones = parseTags(result.masked).filter((t) => t.kind === 'tier12' && t.type === 'PHONE').map((t) => result.masked.slice(t.start, t.end));
        assert.equal(phones.length, 2, result.masked);
        assert.notEqual(phones[0], phones[1], `two identities: ${text}`);
        const decoded = decodeMasked(result.masked, (tag: ParsedTag) => (tag.kind === 'tier12' ? result.dictionary.forms.find((f) => f.id === tag.id)?.form ?? undefined : undefined));
        assert.equal(decoded, text, 'the round trip, byte for byte');
    }
});

const KEYPAD: Readonly<Record<string, string>> = { 2: 'ABC', 3: 'DEF', 4: 'GHI', 5: 'JKL', 6: 'MNO', 7: 'PQRS', 8: 'TUV', 9: 'WXYZ' };
const TEENS = ['ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS: Readonly<Record<string, string>> = { 2: 'twenty', 3: 'thirty', 4: 'forty', 5: 'fifty', 6: 'sixty', 7: 'seventy', 8: 'eighty', 9: 'ninety' };
/** The words a spoken number is read in: a keypad word that is one of them would be another number's surface, never written. */
const SPOKEN = new Set([...Object.values(DIGIT_WORDS).flat(), 'double', 'triple', 'hundred', 'thousand', 'o', ...TEENS, ...Object.values(TENS)]);

/**
 * A number written in the forms no detector reads as digits: after its first digit, a vanity number's letters (two at least, never a word
 * a number is spoken in); two digits as a teen or a tens word and its digit, "twelve", "thirty four"; a zero as "o"; a digit past the BMP,
 * in mathematical bold; else a digit written or spoken. Each form says one digit string, so that two numbers' surfaces are never one text.
 */
function writtenWide(digits: string, random: () => number, labelled = true): string {
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(random() * xs.length)]!;
    const parts: string[] = [];
    for (let i = 0; i < digits.length;) {
        const d = digits[i]!;
        const r = random();
        if (i > 0 && r < 0.2 && KEYPAD[d] !== undefined) {
            let word = '';
            let j = i;
            while (j < digits.length && KEYPAD[digits[j]!] !== undefined && j - i < 7) word += pick([...KEYPAD[digits[j++]!]!]);
            if (word.length >= 2 && !SPOKEN.has(word.toLowerCase())) {
                parts.push(word);
                i = j;
                continue;
            }
        }
        const e = digits[i + 1];
        if (r < 0.35 && e !== undefined && d !== '0' && (d === '1' || e !== '0')) {
            parts.push(d === '1' ? TEENS[Number(e)]! : `${TENS[d]!} ${pick(DIGIT_WORDS[e]!)}`);
            i += 2;
        } else if (r < 0.45) {
            parts.push(String.fromCodePoint(0x1d7ce + Number(d)));
            i++;
        } else if (r < 0.5 && d === '0') {
            parts.push('o');
            i++;
        } else {
            parts.push(r < 0.75 ? d : pick(DIGIT_WORDS[d]!));
            i++;
        }
    }
    let text = labelled ? pick(['', '', 'Phone: ', 'Tel ']) : '';
    for (const [k, part] of parts.entries()) text += k === 0 ? part : `${pick([' ', ' ', '-', ', '])}${part}`;
    return text;
}

test('@lesson two phone numbers are never one identity in the forms no detector reads as digits: generated pairs never share a key', () => {
    // The pairs of the property above, written with a vanity number's letters, teens and tens words, "o" and digits past the BMP, each
    // pair of two numbers the rule reads apart.
    const random = seeded(4152);
    const valueOf = (digits: string) => digits.startsWith('00') && digits.length >= 9 ? `+${digits.slice(2)}` : nationalCanonical(digits);
    const numberOf = new Map<string, string>();
    const clash: string[] = [];
    let pairs = 0;
    for (let trial = 0; trial < 1500; trial++) {
        const length = 7 + Math.floor(random() * 6);
        const first = Array.from({ length }, () => String(Math.floor(random() * 10))).join('');
        const at = Math.floor(random() * length);
        const second = first.slice(0, at) + String((Number(first[at]) + 1 + Math.floor(random() * 9)) % 10) + first.slice(at + 1);
        if (valueOf(first) === valueOf(second)) continue;
        pairs++;
        for (const digits of [first, second]) {
            for (let k = 0; k < 3; k++) {
                const surface = writtenWide(digits, random);
                const key = modelValueCanonical('phone', surface);
                const seen = numberOf.get(key);
                if (seen === undefined) numberOf.set(key, valueOf(digits));
                else if (seen !== valueOf(digits) && clash.length < 5) clash.push(`${JSON.stringify(surface)} (${valueOf(digits)}) keyed ${key}, the key of ${seen}`);
            }
        }
    }
    assert.ok(pairs > 1000, `${pairs} pairs of different numbers`);
    assert.deepEqual(clash, [], clash.join('\n'));
});

test('@lesson two phone numbers are never one identity whatever stands between a "+" and the number: one number written international and national, generated, never shares a key', () => {
    // A "+" with a format character or a bracket after it, left unread, would give the international number the key of the national one of
    // its digits. Each pair is one digit string written with its "+" -- whatever of the phone rule's spaces, a bracket, "plus" between
    // them, a label before -- and without it, in the wide forms.
    const random = seeded(6152);
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(random() * xs.length)]!;
    const between = ['', ' ', '(', ...[0x200b, 0x200c, 0x200d, 0x200e, 0x200f, 0x2060, 0xfeff, 0xa0].map((c) => String.fromCodePoint(c))];
    const valueOf = (digits: string) => digits.startsWith('00') && digits.length >= 9 ? `+${digits.slice(2)}` : nationalCanonical(digits);
    const numberOf = new Map<string, string>();
    const clash: string[] = [];
    let pairs = 0;
    for (let trial = 0; trial < 1500; trial++) {
        const digits = String(1 + Math.floor(random() * 9)) + Array.from({ length: 8 + Math.floor(random() * 4) }, () => String(Math.floor(random() * 10))).join('');
        const international = `+${digits}`;
        if (valueOf(digits) === international) continue;
        pairs++;
        for (let k = 0; k < 3; k++) {
            const label = pick(['', 'Tel: ', 'Phone ']);
            const body = writtenWide(digits, random, false);
            const plus = random() < 0.15 ? 'plus ' : `+${pick(between)}`;
            for (const [surface, value] of [[`${label}${plus}${body}`, international], [`${label}${body}`, valueOf(digits)]] as const) {
                const key = modelValueCanonical('phone', surface);
                const seen = numberOf.get(key);
                if (seen === undefined) numberOf.set(key, value);
                else if (seen !== value && clash.length < 5) clash.push(`${JSON.stringify(surface)} (${value}) keyed ${key}, the key of ${seen}`);
            }
        }
    }
    assert.ok(pairs > 1000, `${pairs} pairs`);
    assert.deepEqual(clash, [], clash.join('\n'));
});

test('@lesson a value\'s trailing marks are trimmed in time linear in it: a run of them that does not end the value is read once', () => {
    // Trailing marks trimmed by a pattern anchored at the end alone would be tried again from each mark of a run that does not end the
    // value, as in "A", dots and "Z": the run's square, at a window's width of 3,000 units.
    assert.equal(modelValueCanonical('username', `A${'.'.repeat(10)}Z.`), `username:A${'.'.repeat(10)}Z`);
    assertLinear('a value\'s trailing marks', (surface: string) => modelValueCanonical('username', surface), (length: number) => `A${'.'.repeat(length - 2)}Z`, 3_000, 20);
});

test('@lesson a value loses at its edges only what is not its own: blanks, enclosing quotes and brackets, a sentence\'s closing mark', () => {
    assert.notEqual(modelValueCanonical('username', 'rowan_'), modelValueCanonical('username', 'rowan'), 'a handle\'s underscore is its own');
    assert.equal(modelValueCanonical('username', '@rowan'), 'username:rowan', 'a leading "@" aside');
    assert.equal(modelValueCanonical('username', '"rowan".'), 'username:rowan');
    // An IPv6 address's colons are its own: kept, it parses whole under the IP rule's key.
    assert.equal(modelValueCanonical('ip_address', '::1'), 'ip6:0:0:0:0:0:0:0:1');
    assert.equal(modelValueCanonical('ip_address', '[2001:db8::]'), 'ip6:2001:db8:0:0:0:0:0:0');
    assert.equal(modelValueCanonical('email', '<_jane@example.com>.'), '_jane@example.com');
});

test('@lesson an address the model reads is keyed as its rule keys it, whatever it carries: an IP address with its port, its prefix\'s length or its zone, an e-mail written with "at"', () => {
    // Keyed as written, "10.0.0.1:8080", "2001:db8::1/64", "fe80::1%eth0" and "orlena at example.org" would each be one address two
    // identities where the model and the rule meet.
    const key = (reading: Parameters<typeof modelValueCanonical>[0], surface: string) => modelValueCanonical(reading, surface);
    for (const [written, bare] of [['10.0.0.1:8080', '10.0.0.1'], ['2001:db8::1/64', '2001:db8::1'], ['fe80::1%eth0', 'fe80::1'], ['[2001:db8::1]:443', '2001:db8::1'],
        ['192.168.0.0/24', '192.168.0.0'], ['[fe80::1%eth0]:22', 'fe80::1']] as const) {
        assert.equal(key('ip_address', written), key('ip_address', bare), written);
        assert.match(key('ip_address', written), /^ip[46]:/u, written);
    }
    assert.notEqual(key('ip_address', '10.0.0.1:8080'), key('ip_address', '10.0.0.2:8080'), 'two addresses, one port');
    // A zone is dropped as a port is, as the rule, which reads no zone, keys the address: two scoped addresses of one address are one
    // identity.
    assert.equal(key('ip_address', 'fe80::1%eth0'), key('ip_address', 'fe80::1%eth1'));
    assert.equal(key('email', 'orlena at example.org'), 'orlena@example.org');
    assert.equal(key('email', 'Orlena AT Example.org'), key('email', 'orlena@example.org'));
    assert.equal(key('email', 'look at this'), 'look at this', 'no host, no address: as written');
});

test('@lesson a rate is no amount, no tax\'s number and no age, its sign inside the reading or glued to it; a sum or a code beside a rate is one, and so is any other reading of a number with a sign or a percentage\'s word', () => {
    // On the real runtime, "The tax is 6.25% on boats" reads the rate as an amount and, at 0.6, as a tax's number: dropped as the first alone,
    // it is masked as an identifier.
    for (const reading of ['amount', 'tax_id', 'age'] as const)
        for (const [text, surface] of [['The rate rose by 18% over the year.', '18%'], ['The rate rose by 18% over the year.', '18'], ['Un aumento del 6,5 % anual.', '6,5 %'],
            ['A discount of 4 percent.', '4 percent']] as const) assert.ok(!holds(reading, text, surface), `${reading}: ${surface} in ${text}`);
    assert.ok(holds('amount', 'He paid 1,200 at 4.5% of it.', '1,200') && holds('amount', 'He paid $500 at 3%.', '$500') && holds('amount', 'five hundred pounds'));
    assert.ok(holds('tax_id', 'NIF 40918273 % retenido', '40918273') && holds('bank_account', 'Account 12345678% share', '12345678') && holds('phone', '020 7946 0958 % off', '020 7946 0958'));
    // What the model reads in a login, a house's number, a day or a document's number is its own: "faiz" is a first name, and a percentage's word.
    for (const [reading, surface] of [['username', 'faiz786'], ['username', '45 faiz'], ['street', '12 Faiz'], ['address', '12 Faiz'], ['dob', '5/12%'], ['passport', '%100\u00b74483'], ['bank_account', '18%'],
        ['phone', '18%']] as const) assert.ok(holds(reading, surface), `${reading}: ${surface}`);
});

test('@lesson a number read out is known by two of its words in a row, digits, teens and tens; one such word is a name\'s', () => {
    for (const spoken of ['DE eighty nine thirty seven zero four', 'four zero seven', 'Twenty-one', 'double four', 'one hundred', 'seven, seven', 'Oh nine']) assert.ok(holdsSpokenNumber(spoken), spoken);
    for (const name of ['HARWELL SAVINGS BANK', 'Five Rivers Bank', 'Bank One', 'One Harwell Seven', 'Five & Nine', 'Two (Three)', 'First Harwell', '', '40 71 88']) assert.ok(!holdsSpokenNumber(name), name);
});

test('@lesson a value is read as its canonical reads it, after NFKC: a handle in circled letters holds its kind, a phone or a card in superscript, circled or mathematical digits its digits, a phone spoken in circled letters its words -- each kept and keyed as its NFKC spelling; a sign alone is no value', async () => {
    // The digits' view alone reads no superscript, circled or mathematical digit, and a circled letter read as written is no letter: each of
    // these would be dropped as no value of its kind and stand in clear under the default, a card of the floor among them.
    const c = (cp: number) => String.fromCodePoint(cp);
    const circledLetters = (s: string) => [...s].map((ch) => (/[a-z]/.test(ch) ? c(0x24d0 + ch.charCodeAt(0) - 97) : ch)).join('');
    const SUPERSCRIPTS = [0x2070, 0xb9, 0xb2, 0xb3, 0x2074, 0x2075, 0x2076, 0x2077, 0x2078, 0x2079];
    const superscript = (s: string) => [...s].map((ch) => (/[0-9]/.test(ch) ? c(SUPERSCRIPTS[Number(ch)]!) : ch)).join('');
    const circledDigits = (s: string) => [...s].map((ch) => (ch === '0' ? c(0x24ea) : /[1-9]/.test(ch) ? c(0x2460 + Number(ch) - 1) : ch)).join('');
    const bold = (s: string) => [...s].map((ch) => (/[0-9]/.test(ch) ? c(0x1d7ce + Number(ch)) : ch)).join('');
    // A handle: its letters as the fold reads them.
    const handle = circledLetters('quenfeldr');
    assert.equal(holds('username', `Contact on record: ${handle} (verified).`, handle), true);
    // A phone's and a card's digits, a phone's key, a card's last four.
    for (const write of [superscript, circledDigits, bold]) {
        const phone = write('07700 900123');
        assert.equal(holds('phone', `Call ${phone} today.`, phone), true, phone);
        assert.equal(modelValueCanonical('phone', phone), modelValueCanonical('phone', '07700 900123'), phone);
        const card = write('4111 1111 1111 1111');
        assert.equal(holds('card', `Card ${card} on file.`, card), true, card);
        assert.equal(lastFourOf(card), '1111', card);
    }
    // A phone's "+" written as a superscript: the international number NFKC writes, keyed as it is.
    assert.equal(modelValueCanonical('phone', `${c(0x207a)}${superscript('44 7700 900123')}`), modelValueCanonical('phone', '+44 7700 900123'));
    // A phone spoken in circled letters, in a spoken number as long as the shortest phone only with the words on both sides of it: its words,
    // and the run's, as NFKC writes them.
    const spoken = circledLetters('nine zero zero');
    const text = `Dial ${circledLetters('seven seven')} ${spoken} ${circledLetters('one two')} now.`;
    assert.equal(holds('phone', text, spoken), true);
    assert.equal(holds('phone', text.normalize('NFKC'), spoken.normalize('NFKC')), true, 'its NFKC spelling');
    // Through mask(), the default profile: the card of the floor in superscript digits masked as its NFKC spelling, its last four kept.
    for (const card of [superscript('4111 1111 1111 1111'), '4111 1111 1111 1111']) {
        const result = await mask(`Contact on record: ${card} (verified).`, {
            keys: TEST_KEYS, ner: nerDouble({ names: [{ surface: card, category: 'card' }] }), findNames: (port, t, s) => detectWindowed(port, t, WINDOW_PLAN, s),
            windowPlan: WINDOW_PLAN, rootGeneration: 0, random: (n) => new Uint8Array(n).fill(7),
        }, new AbortController().signal);
        assert.equal(result.masked, 'Contact on record: [CARD_*1111] (verified).', card);
    }
    // The control: ASCII, and a sign NFKC writes with letters is no value of its own (pipeline/fold.ts, A SIGN KEEPS ITS PLACE).
    assert.equal(holds('username', 'Contact on record: quenfeldr (verified).', 'quenfeldr'), true);
    assert.equal(holds('username', `Contact on record: ${c(0x2122)} (verified).`, c(0x2122)), false);
    assert.equal(modelValueCanonical('phone', '07700 900123'), '+447700900123');
});

test('@lesson an address or a host the model reads in full-width forms is keyed as the rule keys it, on the detectors\' view: one identity with its ASCII spelling', () => {
    const wide = (s: string) => s.replace(/[!-~]/g, (c) => String.fromCodePoint(c.charCodeAt(0) + 0xfee0));
    const rule = (surface: string, type: string) => detectAll(`Write to ${surface} today.`).filter((s) => s.type === type).map((s) => s.canonical);
    for (const surface of [wide('quen.veltra@example.org'), `quen.veltra${wide('@')}example.org`, `${wide('Quen.Veltra')}@example.org`,
        `quen.veltra@example${wide('.')}org`]) {
        assert.equal(modelValueCanonical('email', surface), 'quen.veltra@example.org', surface);
        assert.deepEqual(rule(surface, 'EMAIL'), ['quen.veltra@example.org'], `${surface}: the rule's key`);
    }
    for (const surface of [wide('example.org'), `example${wide('.')}org`, `${wide('Example')}.org`]) {
        assert.equal(modelValueCanonical('domain', surface), 'example.org', surface);
        assert.deepEqual(rule(surface, 'DOMAIN'), ['example.org'], `${surface}: the rule's key`);
    }
    // Written with "at" for its "@", its local part in full-width forms; and the control, in ASCII: the same identity.
    assert.equal(modelValueCanonical('email', `${wide('quen.veltra')} at example.org`), 'quen.veltra@example.org');
    assert.equal(modelValueCanonical('email', 'Quen.Veltra@Example.org'), 'quen.veltra@example.org');
    assert.equal(modelValueCanonical('domain', 'Example.org'), 'example.org');
});

test('@lesson an e-mail the model reads written with "at" for its "@" reads its host\'s digits as the detectors read them: a host in superscript or mathematical digits is keyed as its ASCII spelling, the host the domain rule reads', () => {
    const digits = (s: string, zero: number) => s.replace(/[0-9]/g, (d) => String.fromCodePoint(zero + Number(d)));
    const superscript = (s: string) => s.replace(/[0-9]/g, (d) => String.fromCodePoint([0x2070, 0xb9, 0xb2, 0xb3, 0x2074, 0x2075, 0x2076, 0x2077, 0x2078, 0x2079][Number(d)]!));
    const ascii = modelValueCanonical('email', 'orlena at example42.org');
    assert.equal(ascii, 'orlena@example42.org');
    for (const host of [superscript('example42.org'), digits('example42.org', 0x1d7ce)]) {
        const surface = `orlena at ${host}`;
        assert.equal(modelValueCanonical('email', surface), ascii, `${surface}: a host whose digits the domain rule reads as written is no host, and the key is the form as written`);
        const text = `Write to ${surface} today.`;
        assert.deepEqual(detectAll(text).filter((s) => s.detector === 'domain').map((s) => s.canonical), ['example42.org'], `${surface}: the domain rule's host`);
    }
});

test('@lesson a host or an e-mail the model reads with a footnote\'s mark glued after a digit in it is keyed as it is without the mark: no sign of no value in its key', () => {
    for (const [reading, marked, plain] of [['domain', 'web42¹.example.com', 'web42.example.com'], ['domain', `web42${String.fromCodePoint(0x1d7d0)}.example.com`, 'web42.example.com'],
        ['email', 'jo2¹@example.com', 'jo2@example.com'], ['email', 'jo2²@example.com', 'jo2@example.com']] as const) {
        assert.equal(modelValueCanonical(reading, marked), modelValueCanonical(reading, plain), marked);
    }
});

test('@lesson a value\'s piece opens at the furthest sign before it its own reader reads as the value\'s start: a phone\'s "+" or a handle\'s "@" its key reads, a currency\'s sign or a minus the amount rule reads; a sign its key keeps, a bracket, a hash or slashes its reader leaves aside, a sign NFKC writes with letters, and a name, open at a letter or digit', () => {
    const opened = (reading: Reading, text: string, piece: string, floor = 0) => {
        const start = text.indexOf(piece);
        return text.slice(openingAt(reading, text, floor, start, start + piece.length), start + piece.length);
    };
    for (const [reading, text, piece, expected] of [
        ['phone', '+1 555 0100', '1 555 0100', '+1 555 0100'], ['phone', '(+1 555 0100', '1 555 0100', '+1 555 0100'], ['phone', '+ 1 555 0100', '1 555 0100', '+ 1 555 0100'],
        ['phone', '(555) 0100', '555) 0100', '555) 0100'], ['phone', '-1 555 0100', '1 555 0100', '1 555 0100'],
        ['amount', '$ 2,000', '2,000', '$ 2,000'], ['amount', '($2,000', '2,000', '$2,000'], ['amount', '-$5', '5', '-$5'], ['amount', '#2,000', '2,000', '2,000'],
        ['username', '@quillonr', 'quillonr', 'quillonr'], ['username', '@Quillonr', 'Quillonr', '@Quillonr'], ['username', 'Zelra.Q', 'Q', 'Q'],
        ['username', 'Zelra._-Quillonr', 'Quillonr', 'Quillonr'], ['username', 'Zelra. Q', 'Q', 'Q'], ['username', 'Zelra. Q', 'Q', 'Q'], ['username', 'Zelra.\nQ', 'Q', 'Q'],
        ['username', 'Zelra, Quillonr', 'Quillonr', 'Quillonr'], ['username', 'Zelra @ Quillonr', 'Quillonr', 'Quillonr'],
        ['phone', 'Zelra, 555 0100', '555 0100', '555 0100'], ['phone', 'Zelra; 555 0100', '555 0100', '555 0100'], ['phone', 'Zelra, +44 20 7946 0958', '44 20 7946 0958', '+44 20 7946 0958'],
        ['phone', `+${' '.repeat(9)}1 555 0100`, '1 555 0100', `+${' '.repeat(9)}1 555 0100`],
        ['phone', 'Zelra\uff0c555 0100', '555 0100', '555 0100'], ['phone', 'Zelra\uff03555 0100', '555 0100', '555 0100'], ['phone', 'Zelra\ufe50555 0100', '555 0100', '555 0100'],
        ['username', 'Zelra\uff0eQuillonr', 'Quillonr', 'Quillonr'],
        ['passport', 'Zelra № 123456789', '123456789', '123456789'], ['other_reference', '#12345', '12345', '12345'], ['domain', '//example.com', 'example.com', 'example.com'],
        // A sign a key keeps marked, a spacing accent or an Arabic separator, is no mark of its: the value opens at its digit or letter.
        ['phone', 'Zelra \u00b41 555 0100', '1 555 0100', '1 555 0100'], ['username', 'Zelra \u066bQuillonr', 'Quillonr', 'Quillonr'],
        // A "+" its key keeps marked, as it keeps a sign of no value in its place, no number after it: no start of the value either.
        ['phone', 'Line +FLOWERS', 'FLOWERS', 'FLOWERS'],
        // A rule's own start however far: nine underscores before an address, eight zero-width spaces between a sum's sign and its digits.
        ['email', `Zelra ${'_'.repeat(9)}quillonr@example.com`, 'quillonr@example.com', `${'_'.repeat(9)}quillonr@example.com`],
        ['amount', `Fee $${'\u200b'.repeat(8)}2,000`, '2,000', `$${'\u200b'.repeat(8)}2,000`],
        // However long the run between a phone's "+" and its digits, in ASCII or full-width forms: the number from its "+".
        ...[7, 8, 100].flatMap((n) => [['phone', `+${'('.repeat(n)}1 555 0100`, '1 555 0100', `+${'('.repeat(n)}1 555 0100`],
            ['phone', `\uff0b${'\uff08'.repeat(n)}1 555 0100`, '1 555 0100', `\uff0b${'\uff08'.repeat(n)}1 555 0100`]] as const),
        // Two "+" with nothing the key keeps between them: from the furthest, where the key reads the number's "+".
        ['phone', 'Zelra ++1 555 0100', '1 555 0100', '++1 555 0100'], ['phone', 'Zelra +(+1 555 0100', '1 555 0100', '+(+1 555 0100'],
        // The rule asked on the run and the piece alone, the words before them cut: a sign it reads no sum from there, after a comma or
        // another sign, stays text, where the rule's reading of the whole text masks the sum whole.
        ['amount', 'Fee,£ 2,000', '2,000', '2,000'], ['amount', 'Zelra $$1250', '1250', '1250'],
        ['ip_address', '[2001:db8::1', '2001:db8::1', '2001:db8::1'], ['person', '-Zelra', 'Zelra', 'Zelra'], ['card', '#4111 1111 1111 1111', '4111 1111 1111 1111', '4111 1111 1111 1111'],
    ] as const) assert.equal(opened(reading, text, piece), expected, `${reading}: ${text}`);
    // Never past what the piece was cut from: a winner's end before the sign.
    assert.equal(opened('phone', '+1 555 0100', '1 555 0100', 1), '1 555 0100');
});

test('a key\'s opening read once is the opening every mark of the run asked over the whole value: runs of signs of many kinds before invented values', () => {
    // The definition: the furthest sign NFKC writes as the key's mark that opens the piece glued to it and from which the key reads the
    // whole value as it reads it glued.
    const word = (sign: string) => /[\p{L}\p{N}]/u.test(sign);
    const marks: Readonly<Record<string, string>> = { phone: '+', username: '@' };
    const gluedKey = (reading: Reading, sign: string, piece: string) => {
        if (word(sign.normalize('NFKC'))) return null;
        const read = modelValueCanonical(reading, sign + piece);
        if (read === '' || read === modelValueCanonical(reading, piece)) return null;
        return read === modelValueCanonical(reading, INERT + piece).replace(INERT, () => sign.normalize('NFKC')) ? null : read;
    };
    const everySign = (reading: Reading, text: string, start: number, end: number) => {
        let opening = start;
        for (let at = start; at > 0;) {
            const sign = codePointBefore(text, at);
            if (word(asFolded(sign))) break;
            at -= sign.length;
            if (word(sign.normalize('NFKC'))) break;
            const glued = sign.normalize('NFKC') !== marks[reading] ? null : gluedKey(reading, sign, text.slice(start, end));
            if (glued !== null && modelValueCanonical(reading, text.slice(at, end)) === glued) opening = at;
        }
        return opening;
    };
    const prng = new Prng('a key opening read once against every sign asked');
    const below = (n: number) => prng.next() % n;
    const signs = ['+', '\uff0b', '\u207a', '\ufe62', '(', ')', '\uff08', '[', '{', '<', '-', '\u2212', ',', '\uff0c', ';', ':', '.', '/', '#', '*', '@',
        '\uff20', '\ufe6b', '\ufb29', '\u208a', '$', '\u00b7', '\u27e6', '\u2116', "'", '"', '\u201c', ' ', '\u00a0', '\t', '\n', '\u00b4', '\u00a8', '\u066b', '\u066c',
        '\u0f73', '\u0301', '\u200b', '\ufe0f'];
    const values: ReadonlyArray<readonly [Reading, string]> = [['phone', '1 555 0100'], ['phone', '44 20 7946 0958'], ['phone', '0207 946 0958'],
        ['phone', 'one five five'], ['username', 'Quillonr'], ['username', 'quillonr'], ['ip_address', '192.0.2.10'], ['passport', 'K1234567']];
    let opened = 0;
    for (let round = 0; round < 4_000; round++) {
        const [reading, piece] = values[below(values.length)]!;
        let run = '';
        for (let k = 0, n = below(15); k < n; k++) run += signs[below(signs.length)];
        const text = `Zelra ${run}${piece} today.`;
        const start = text.lastIndexOf(piece);
        const got = openingAt(reading, text, 0, start, start + piece.length);
        assert.equal(got, everySign(reading, text, start, start + piece.length), JSON.stringify(text));
        if (got < start) opened += 1;
    }
    assert.ok(opened > 300, `the runs opened values: ${opened}`);
});

test('@lesson an escape the masker writes is never opened between its two code points: its code is a sign every key keeps and no rule reads a value from, before a phone, a handle, a sum and an address', () => {
    // The characters whose escape is two units: the escape character itself, anywhere; and the brackets a tag form may open with but "[",
    // escaped before a tag form alone, so written before one -- a piece the form begins.
    const escaped = ['\u27e6', '\uff3b', '\u3014', '\ufe47', '\ufe5d', '\ufe39'];
    const values: ReadonlyArray<readonly [Reading, string, string]> = [['phone', '+1 555 0100', '1 555 0100'], ['username', '@Quillonr', 'Quillonr'],
        ['amount', '$2,000', '2,000'], ['ip_address', '192.0.2.10', '192.0.2.10']];
    const forms: ReadonlyArray<readonly [Reading, string]> = [['phone', 'TEL_1 555 0100'], ['username', 'TEL_Quillonr'], ['amount', 'USD_2,000'],
        ['ip_address', 'FE80_1'], ['passport', 'TEL_1234567']];
    let opened = 0;
    for (const c of escaped) for (const before of ['', '+', '(', '$', '@', ' ', '\uff0b', '-']) {
        const written = c === '\u27e6' ? values.flatMap(([reading, value, piece]) => ['', '(', ' '].map((after) => [reading, `${c}${after}${value}`, piece] as const))
            : forms.map(([reading, form]) => [reading, `${c}${form}`, form] as const);
        for (const [reading, value, piece] of written) {
            const text = escapeLiterals(`Zelra ${before}${value} today.`);
            const { interior } = escapePositions(text);
            assert.ok(interior.size > 0, `an escape of two units: ${JSON.stringify(text)}`);
            const start = text.lastIndexOf(piece);
            const opening = openingAt(reading, text, 0, start, start + piece.length);
            assert.ok(!interior.has(opening), JSON.stringify(text));
            if (opening < start) opened += 1;
        }
    }
    assert.ok(opened > 50, `the values' own signs still open them: ${opened}`);
});

/**
 * The operations a call makes, counted at the builtins a run of signs goes through -- a string's slice and its fold, a pattern's run, a map's
 * and a set's look-up -- each wrapped for the call and given back after it, a string a call makes counted by its length. A count, never a
 * clock: a load on the machine moves no count.
 */
function operations(f: () => unknown): number {
    let count = 0;
    const wrapped: Array<readonly [object, string, unknown]> = [];
    const wrap = (owner: object, name: string) => {
        const original = (owner as Record<string, unknown>)[name] as (...a: unknown[]) => unknown;
        wrapped.push([owner, name, original]);
        Object.defineProperty(owner, name, {
            value: function (this: unknown, ...a: unknown[]) {
                const out = original.apply(this, a);
                count += 1 + (typeof out === 'string' ? out.length : 0);
                return out;
            },
            writable: true, configurable: true,
        });
    };
    for (const name of ['slice', 'normalize', 'toLowerCase', 'replace', 'indexOf', 'codePointAt', 'charCodeAt']) wrap(String.prototype, name);
    for (const name of ['get', 'has', 'set']) wrap(Map.prototype, name);
    for (const name of ['has', 'add', 'delete']) wrap(Set.prototype, name);
    wrap(Array.prototype, 'push');
    for (const name of ['exec', 'test']) wrap(RegExp.prototype, name);
    try {
        f();
    } finally {
        for (const [owner, name, original] of wrapped) Object.defineProperty(owner, name, { value: original, writable: true, configurable: true });
    }
    return count;
}

test('@lesson a value\'s piece reads the run of signs before it once, whatever its length, its signs and the piece\'s length: a rule in one call, a key\'s own mark alone, counted', () => {
    const kinds = '()[],;:./#*&!?~^=_-';
    // As many signs of distinct kinds, each a private use code point: no letter, no digit, no mark of a key.
    const distinct = (n: number) => Array.from({ length: n }, (_, k) => String.fromCodePoint(0xe000 + k)).join('');
    const shapes: ReadonlyArray<readonly [string, Reading, (n: number) => readonly [string, string]]> = [
        ['brackets between a phone\'s "+" and its digits', 'phone', (n) => [`Call +${'('.repeat(n)}1 555 0100`, '1 555 0100']],
        ['commas before a phone', 'phone', (n) => [`Zelra${','.repeat(n)}1 555 0100`, '1 555 0100']],
        ['blanks before a phone\'s "+"', 'phone', (n) => [`Zelra${' '.repeat(n)}+1 555 0100`, '1 555 0100']],
        ['a "+" and a bracket in turn before a phone', 'phone', (n) => [`Zelra${'+('.repeat(n / 2)}1 555 0100`, '1 555 0100']],
        ['"+" signs before a phone', 'phone', (n) => [`Zelra${'+'.repeat(n)}1 555 0100`, '1 555 0100']],
        ['signs of many kinds in turn before a phone', 'phone', (n) => [`Zelra${Array.from({ length: n }, (_, k) => kinds[k % kinds.length]).join('')}+1 555 0100`, '1 555 0100']],
        ['signs of distinct kinds between a phone\'s "+" and as many digits', 'phone', (n) => [`Call +${distinct(n)}1${'5'.repeat(n - 1)}`, `1${'5'.repeat(n - 1)}`]],
        ['"@" signs before a handle', 'username', (n) => [`Zelra${'@'.repeat(n)}Quillonr`, 'Quillonr']],
        ['full stops before a handle', 'username', (n) => [`Zelra${'.'.repeat(n)}Quillonr`, 'Quillonr']],
        ['signs of distinct kinds between a handle\'s "@" and as many letters', 'username', (n) => [`Zelra @${distinct(n)}Q${'q'.repeat(n - 1)}`, `Q${'q'.repeat(n - 1)}`]],
        ['brackets before a sum', 'amount', (n) => [`Fee ${'('.repeat(n)}$2,000`, '2,000']],
        ['signs of distinct kinds before a sum', 'amount', (n) => [`Fee $${distinct(n)}2${'0'.repeat(n - 1)}`, `2${'0'.repeat(n - 1)}`]],
    ];
    for (const [name, reading, make] of shapes) {
        const cost = (n: number) => {
            const [text, piece] = make(n);
            return operations(() => openingAt(reading, text, 0, text.lastIndexOf(piece), text.length));
        };
        const [small, large] = [cost(1_000), cost(4_000)];
        assert.ok(large <= 5 * small, `${name}: ${small} operations at 1,000 signs, ${large} at 4,000, ${(large / small).toFixed(2)} times: a square is 16`);
    }
    // And read whole: the phone's "+" past four thousand brackets, the sum's sign past as many.
    const phone = `Call +${'('.repeat(4_000)}1 555 0100`;
    assert.equal(openingAt('phone', phone, 0, phone.indexOf('1 555'), phone.length), phone.indexOf('+'));
    const sum = `Fee ${'('.repeat(4_000)}$2,000`;
    assert.equal(openingAt('amount', sum, 0, sum.indexOf('2,000'), sum.length), sum.indexOf('$'));
});
