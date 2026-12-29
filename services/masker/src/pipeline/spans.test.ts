import { test } from 'node:test';
import assert from 'node:assert/strict';
import { type CopiedSpan, type FinalSpan, resolveSpans, withCopies } from './spans.ts';
import { DEFAULT_PROFILE, profileOf, TAG_TYPE, type Reading } from '../categories.ts';
import { detectAll } from '../detectors/index.ts';
import type { DetectorSpan } from '../detectors/types.ts';
import type { NerSpan } from '../ner/port.ts';
import { canonicalName } from '../tags/normalize.ts';
import { assertLinear } from '../testing/cost.ts';
import { Occupancy } from './occupancy.ts';

const ner = (text: string, surface: string, category: Reading = 'person', from = 0): NerSpan => {
    const start = text.indexOf(surface, from);
    assert.ok(start >= 0, surface);
    return { start, end: start + surface.length, type: TAG_TYPE[category], category, score: 0.9 };
};
const shown = (text: string, spans: ReadonlyArray<{ start: number; end: number; type: string }>) =>
    spans.map((s) => [text.slice(s.start, s.end), s.type]);

test('@lesson a span that will not mask never evicts one that would: the gates run before the precedence', () => {
    // Gated after the precedence, a longer span of the model would win, fall on the sub-word gate, and take the shorter span it evicted
    // with it -- the name in clear. Here it is gated first.
    const text = 'Please contact Alice Walker today.';
    const cutThrough = ner(text, 'ntact Alice Walk');
    const right = ner(text, 'Alice Walker');
    const result = resolveSpans(text, [], [cutThrough, right]);
    assert.deepEqual(shown(text, result.spans), [['Alice Walker', 'PERSON']]);
    assert.equal(result.counts.gated['sub-word'], 1);
});

test('the stages in order on a text: the detectors win, the names propagate, every count is returned', () => {
    const text = 'Alice Walker (alice.walker@example.com) paid $1,250.75 to Bob Stone. Later Alice called Bob on 020 7946 0958.';
    // The phone is the model's, no rule's.
    const result = resolveSpans(text, detectAll(text), [ner(text, 'Alice Walker'), ner(text, 'Bob Stone'), ner(text, 'walker', 'person'), ner(text, '020 7946 0958', 'phone')]);
    assert.deepEqual(shown(text, result.spans), [
        ['Alice Walker', 'PERSON'], ['alice.walker@example.com', 'EMAIL'], ['$1,250.75', 'AMOUNT'], ['Bob Stone', 'PERSON'],
        ['Alice', 'PERSON'], ['Bob', 'PERSON'], ['020 7946 0958', 'PHONE']]);
    assert.equal(result.counts.propagated, 2);
    // The model's "walker" inside the e-mail lost to the e-mail, and the domain inside it too: nothing left uncovered.
    assert.equal(result.counts.residue, 0);
    assert.ok(result.counts.dropped >= 2);
});

test('@lesson a value the model read is a value: never gated, propagated nor extended as a name is; one that holds no character of its kind is dropped and counted', () => {
    const text = 'Alice paid $1,240 to Dr. Ames. Tel. or write: alice@example.org. Visa ending 12. Alice again.';
    const result = resolveSpans(text, [], [
        ner(text, 'Alice'), ner(text, '$1,240', 'amount'), ner(text, 'Ames', 'person'), ner(text, 'Tel.', 'phone'),
        ner(text, 'alice@example.org', 'email'), ner(text, 'Visa ending 12', 'card'),
    ]);
    // The amount, which a name's gate would drop (no letter), stands; the e-mail is not propagated over "Alice", nor "Alice" into it; the
    // person is extended over its title, the e-mail is not; "Tel." no phone (no digit), "Visa ending 12" no card (fewer than four digits).
    assert.deepEqual(shown(text, result.spans), [
        ['Alice', 'PERSON'], ['$1,240', 'AMOUNT'], ['Dr. Ames', 'PERSON'], ['alice@example.org', 'EMAIL'], ['Alice', 'PERSON']]);
    assert.deepEqual([result.counts.valueless, result.counts.propagated, result.counts.extended], [2, 1, 1]);
    assert.deepEqual(Object.values(result.counts.gated).reduce((a, b) => a + b, 0), 0, 'no gate dropped a span');
    // The model's categories ride on its spans, and on the occurrence the propagation found.
    assert.deepEqual(result.spans.map((s) => (s.source === 'detector' ? null : s.category)), ['person', 'amount', 'person', 'email', 'person']);
});

test('@lesson a reading that loses keeps what no winner covers, whatever its category: a value as a name does; half a value is still masked', () => {
    // Keeping nothing, a value that loses would leave the account's digits to the company's span, which does not hold them -- in clear.
    // The model reads the company, and the company's last word with the account as one span, shorter. No rule reads a company.
    const text = 'Paid Acme Holdings Ltd account 44718899 today.';
    const company = ner(text, 'Paid Acme Holdings Ltd', 'organization');
    // Read as an account, the shorter span is a value: losing to the company, it keeps what the company leaves of it, its digits with it.
    const asValue = resolveSpans(text, [], [company, ner(text, 'Ltd account 44718899', 'bank_account')]);
    assert.deepEqual(shown(text, asValue.spans), [['Paid Acme Holdings Ltd', 'ORGANIZATION'], ['account 44718899', 'IDENTIFIER']]);
    assert.deepEqual([asValue.counts.remainders, asValue.counts.residue], [1, 0]);
    // Read as a name, it keeps the piece no winner covers, as a name that loses to a name does.
    const asName = resolveSpans(text, [], [company, ner(text, 'Ltd account 44718899', 'organization')]);
    assert.deepEqual(shown(text, asName.spans), [['Paid Acme Holdings Ltd', 'ORGANIZATION'], ['account 44718899', 'ORGANIZATION']]);
    assert.deepEqual([asName.counts.remainders, asName.counts.residue], [1, 0]);
});

// @lesson -- red with a sum of the contract's own, or one that a name no gate lets through cuts, read as somebody's (spans.ts, resolveSpans): a tag
// over a type's name and a record's place, and an amount in a typed write where a page has none.
test('@lesson a sum cut by a reading that runs over a typed write\'s words is an amount: not the type\'s name with the record\'s place, nor one that a name cut through a word reaches', () => {
    const text = 'usd 10\nberth: Harwood\ncargo: 24,500.00\n\n';
    const words = { all: new Occupancy(text.length), between: new Occupancy(text.length) };
    for (const word of ['usd 10\nberth: ', '\ncargo: ', '\n\n']) {
        const at = { start: text.indexOf(word), end: text.indexOf(word) + word.length };
        words.all.add(at);
        words.between.add(at);
    }
    const masked = (surface: string, category: Reading) => shown(text, resolveSpans(text, [], [ner(text, surface, category)], { profile: DEFAULT_PROFILE, knownName: () => undefined, words }).spans);
    assert.deepEqual(masked('Harwood\ncargo: 24', 'organization'), [['Harwood', 'ORGANIZATION'], ['24,500.00', 'AMOUNT']]);
    assert.deepEqual(masked('0\nberth: Harwood', 'phone'), []);
    assert.deepEqual(masked('rwood\ncargo: 24', 'organization'), []);
});

// ---------------------------------------------------------------- the code points read as a name's canonical and its keys read them

const c = (cp: number) => String.fromCodePoint(cp);
const SUPERSCRIPTS = [0x2070, 0xb9, 0xb2, 0xb3, 0x2074, 0x2075, 0x2076, 0x2077, 0x2078, 0x2079];
const superscript = (s: string) => [...s].map((ch) => (/[0-9]/.test(ch) ? c(SUPERSCRIPTS[Number(ch)]!) : ch)).join('');
const wide = (s: string) => [...s].map((ch) => (ch >= '!' && ch <= '~' ? c(ch.codePointAt(0)! + 0xfee0) : ch)).join('');
const circled = (s: string) => [...s].map((ch) => (/[a-z]/.test(ch) ? c(0x24d0 + ch.charCodeAt(0) - 97) : ch)).join('');
const scored = (span: NerSpan, score: number): NerSpan => ({ ...span, score });

test('@lesson a reading\'s digits are read as the fold reads them: an account in superscript digits inside a name\'s reading is a number, decided by score, and a number\'s piece in superscript digits is kept -- each as its NFKC spelling', () => {
    // Read as written a superscript digit is no decimal digit: the account inside the person's reading would go after the name that holds it,
    // one person's tag over the name and the account (an account of the floor under a person's identity), and a piece of an account the
    // person beats would hold no digit and stand in clear.
    for (const number of [superscript('40308669'), '40308669']) {
        const text = `Payee: Quenfeld ${number} (standing order).`;
        const inside = resolveSpans(text, [], [scored(ner(text, `Quenfeld ${number}`), 0.5), scored(ner(text, number, 'bank_account'), 0.95)]);
        assert.deepEqual(shown(text, inside.spans), [['Quenfeld', 'PERSON'], [number, 'IDENTIFIER']], `the account inside the name: ${number}`);
        const piece = resolveSpans(text, [], [scored(ner(text, `Quenfeld ${number}`, 'bank_account'), 0.6), scored(ner(text, 'Quenfeld'), 0.95)]);
        assert.deepEqual(shown(text, piece.spans), [['Quenfeld', 'PERSON'], [number, 'IDENTIFIER']], `the account's piece: ${number}`);
    }
});

test('@lesson the extension reads the code points as the fold reads them: a title before a person and a legal form after an organization in full-width or circled letters join the span and its canonical, as their NFKC spellings do; "Mr" before a separator NFKC keeps is no title', () => {
    // Read as written, "Mr." in full-width letters stands in clear beside the tag, the person "j quenfeld" where "Mr." gives "mr j quenfeld",
    // and "Quenfeld" with a full-width "Ltd" is the bare "quenfeld"; read on the digits' view, "Mr" and the Arabic decimal separator, which NFKC
    // keeps, would join the span as a title the canonical does not see, and a circled title would stand in clear.
    const cases: ReadonlyArray<readonly [string, string, Reading, string, string]> = [
        [`${wide('Mr.')} J. Quenfeld signed.`, 'J. Quenfeld', 'person', `${wide('Mr.')} J. Quenfeld`, 'mr j quenfeld'],
        [`${c(0x24c2)}${c(0x24e1)}. J. Quenfeld signed.`, 'J. Quenfeld', 'person', `${c(0x24c2)}${c(0x24e1)}. J. Quenfeld`, 'mr j quenfeld'],
        // After the numero sign and a ligature, which NFKC writes longer and the view as written: one unit for one, every offset the text's.
        [`Ref ${c(0x2116)}${c(0xfb01)}: ${wide('Mr.')} J. Quenfeld signed.`, 'J. Quenfeld', 'person', `${wide('Mr.')} J. Quenfeld`, 'mr j quenfeld'],
        [`Paid to Quenfeld ${wide('Ltd')} on Monday.`, 'Quenfeld', 'organization', `Quenfeld ${wide('Ltd')}`, 'quenfeld ltd'],
        [`Paid to Quenfeld ${c(0x24c1)}${circled('td')} on Monday.`, 'Quenfeld', 'organization', `Quenfeld ${c(0x24c1)}${circled('td')}`, 'quenfeld ltd'],
    ];
    for (const [written, surface, category, whole, canonical] of cases) {
        for (const [text, extended] of [[written, whole], [written.normalize('NFKC'), whole.normalize('NFKC')]] as const) {
            const result = resolveSpans(text, [], [ner(text, surface, category)]);
            assert.deepEqual(shown(text, result.spans), [[extended, TAG_TYPE[category]]], text);
            assert.equal((result.spans[0] as { readonly canonical?: string }).canonical, canonical, text);
            assert.equal(result.counts.extended, 1, text);
        }
    }
    // The control: the Arabic decimal separator after "Mr", which NFKC keeps: no title, the person's two occurrences one canonical.
    const text = `The lease names Mr${c(0x66b)} Quenfeld Veltra as tenant. Quenfeld Veltra paid the deposit.`;
    const result = resolveSpans(text, [], [ner(text, 'Quenfeld Veltra'), ner(text, 'Quenfeld Veltra', 'person', text.indexOf('Quenfeld Veltra') + 1)]);
    assert.deepEqual(shown(text, result.spans), [['Quenfeld Veltra', 'PERSON'], ['Quenfeld Veltra', 'PERSON']]);
    assert.deepEqual(result.spans.map((s) => (s as { readonly canonical?: string }).canonical), ['quenfeld veltra', 'quenfeld veltra']);
    assert.equal(result.counts.extended, 0);
});

test('@lesson a handle is one identity with the person whatever writes its "@" or its separator -- a full-width commercial at, a full-width low line, a small full stop --, read as NFKC writes them: masked with the person, the usernames switched off', () => {
    // Keyed with the "@" and the separators as written, the handle joins no person, and with the usernames switched off it stands in clear
    // beside the person's tag (the full-width "@" alone in clear ahead of the tag of the name it holds).
    const usernames = { profile: profileOf(['username']), knownName: () => undefined };
    for (const [person, handle] of [['Quillon R', `quillon${c(0xff3f)}r`], ['Quillon R', `quillon${c(0xfe52)}r`], ['Quillonr', `${c(0xff20)}quillonr`],
        ['Quillon R', 'quillon_r'], ['Quillonr', '@quillonr']] as const) {
        const text = `${person} wrote the memo. Reach the author as ${handle} on the forum.`;
        const result = resolveSpans(text, [], [ner(text, person), ner(text, handle, 'username')], usernames);
        assert.deepEqual(shown(text, result.spans), [[person, 'PERSON'], [handle, 'PERSON']], handle);
    }
    // The control: another handle, of no person's name, is released with its category.
    const other = 'Quillon R wrote the memo. Reach the author as orvath_q on the forum.';
    const released = resolveSpans(other, [], [ner(other, 'Quillon R'), ner(other, 'orvath_q', 'username')], usernames);
    assert.deepEqual(shown(other, released.spans), [['Quillon R', 'PERSON']]);
});

test('@lesson a bank\'s name read as an IBAN too, and more surely, is the bank\'s name: no digit, no number; a number read out, a bank\'s code written in letters alone, and a sum, an age or a date in words, stay what they are read', () => {
    // On the real runtime a letterhead's "HSB HARWELL / SAVINGS BANK" read an IBAN at 0.84 and an organization at 0.76.
    const letterhead = 'HSB HARWELL\nSAVINGS BANK\nStatement of account';
    const bank = 'HSB HARWELL\nSAVINGS BANK';
    for (const category of ['iban', 'bank_account', 'bank_code', 'national_id', 'tax_id', 'passport', 'driving_licence', 'ip_address'] as const) {
        const result = resolveSpans(letterhead, [], [scored(ner(letterhead, bank, category), 0.84), scored(ner(letterhead, bank, 'organization'), 0.76)]);
        assert.deepEqual(shown(letterhead, result.spans), [[bank, 'ORGANIZATION']], category);
    }
    const stays: ReadonlyArray<readonly [string, string, Reading, Reading, string]> = [
        // A digit of any script is a digit: the number is the surer's.
        ['Paid to GB33 HARWELL today', 'GB33 HARWELL', 'iban', 'organization', 'IDENTIFIER'],
        [`Paid to ${superscript('33')} HARWELL today`, `${superscript('33')} HARWELL`, 'iban', 'organization', 'IDENTIFIER'],
        // A number read out holds none, as a call's transcript writes it.
        ['My IBAN is DE eighty nine thirty seven zero four, then', 'DE eighty nine thirty seven zero four', 'iban', 'organization', 'IDENTIFIER'],
        // ISO 9362: eight or eleven letters, the fifth and the sixth a country's.
        ['The transfer goes to HARWGBLL today', 'HARWGBLL', 'bank_code', 'organization', 'IDENTIFIER'],
        ['The transfer goes to HARWGBLL today', 'HARWGBLL', 'bank_account', 'organization', 'IDENTIFIER'],
        ['It cost five hundred pounds', 'five hundred pounds', 'amount', 'organization', 'AMOUNT'],
        ['She turned forty-two today', 'forty-two', 'age', 'organization', 'AMOUNT'],
        ['Born on the first of March', 'first of March', 'dob', 'person', 'DOB'],
        // Bermuda's boxes have a postcode of letters alone.
        ['Write to box 300, HM DX', 'HM DX', 'postcode', 'organization', 'ADDRESS'],
        // A handle is no number: it goes by its own rule.
        ['Ask harwell_bank about it', 'harwell_bank', 'username', 'organization', 'IDENTIFIER'],
    ];
    for (const [text, surface, number, named, type] of stays) {
        const result = resolveSpans(text, [], [scored(ner(text, surface, number), 0.84), scored(ner(text, surface, named), 0.76)]);
        assert.deepEqual(shown(text, result.spans), [[surface, type]], `${surface} as ${number}`);
    }
    // No bank's code: no country's letters, a word a form writes in its place, one with another word beside it.
    for (const surface of ['HARWXXLL', 'BENEFICIARY', 'HARWGBLL Bank']) {
        const text = `The transfer goes to ${surface} today`;
        assert.deepEqual(shown(text, resolveSpans(text, [], [scored(ner(text, surface, 'bank_code'), 0.84), scored(ner(text, surface, 'organization'), 0.76)]).spans), [[surface, 'ORGANIZATION']]);
    }
    // A profile that leaves the companies in clear leaves this one masked, for what else its words are read, under that reading's tag.
    const inClear = resolveSpans(letterhead, [], [scored(ner(letterhead, bank, 'iban'), 0.84), scored(ner(letterhead, bank, 'organization'), 0.76)], { profile: profileOf(['organization']), knownName: () => undefined });
    assert.deepEqual(shown(letterhead, inClear.spans), [[bank, 'IDENTIFIER']]);
});

test('@lesson a piece of a reading of the URLs\' own text is trimmed as the fold reads each unit: the rest of a name in circled letters it read, beside a span, is masked as its NFKC spelling', () => {
    // Trimmed as written, the circled letters of the piece go as punctuation and stand in clear beside the name the registry knows.
    const persons = { profile: profileOf(['person']), knownName: (canonical: string) => (canonical === 'quist' ? 'PERSON' as const : undefined) };
    for (const first of [circled('velora'), 'velora']) {
        const text = `See https://example.org/people/${first}-quist today.`;
        const fromUrl: NerSpan = { ...ner(text, `${first}-quist`, 'organization'), fromUrl: true };
        const result = resolveSpans(text, detectAll(text), [ner(text, 'quist'), fromUrl], persons);
        assert.deepEqual(shown(text, result.spans).filter(([, type]) => type !== 'DOMAIN'), [[first, 'ORGANIZATION'], ['quist', 'PERSON']], first);
    }
});

// The affixes read through a view of the code points whose offsets map back (pipeline/fold.ts, pointView), as the canonical reads them.

/** A text's ASCII letters in mathematical bold: two UTF-16 units each, a letter to Unicode, its ASCII letter to NFKC. */
const bold = (s: string) => [...s].map((ch) => (/[A-Z]/.test(ch) ? c(0x1d400 + ch.charCodeAt(0) - 65) : /[a-z]/.test(ch) ? c(0x1d41a + ch.charCodeAt(0) - 97) : ch)).join('');

/** The person spans of a title, an initial and a surname the model read without the title, each with its canonical. */
function titled(title: string): Array<readonly [string, string]> {
    const text = `${title} Q. Quenfeld signed.`;
    return resolveSpans(text, [], [ner(text, 'Q. Quenfeld')]).spans.filter((s) => s.type === 'PERSON')
        .map((s) => [text.slice(s.start, s.end), canonicalName(text.slice(s.start, s.end), 'PERSON')] as const);
}

test('a title in ASCII letters before an initial and a surname joins the span, and its canonical keeps it', () => {
    assert.deepEqual(titled('Mr.'), [['Mr. Q. Quenfeld', 'mr q quenfeld']]);
});

test('a title in full-width letters before an initial and a surname joins the span, and its canonical keeps it', () => {
    assert.deepEqual(titled(wide('Mr.')), [[`${wide('Mr.')} Q. Quenfeld`, 'mr q quenfeld']]);
});

test('@lesson a title in mathematical bold letters before an initial and a surname joins the span, read through a view whose offsets map back: one canonical with its ASCII spelling', () => {
    assert.deepEqual(titled(`${bold('Mr')}.`), [[`${bold('Mr')}. Q. Quenfeld`, 'mr q quenfeld']],
        'a view of one unit for one reads a letter outside the BMP as written: the title stands in clear beside the tag, and the canonical is "q quenfeld"');
});

test('@lesson an affix NFKC writes longer is read as its NFKC spelling: a generational suffix written as one Roman numeral joins the span as "III" does, and the canonical keeps it', () => {
    for (const suffix of [c(0x2162), 'III']) {
        const text = `Riven Quenfeld ${suffix} signed the lease.`;
        const result = resolveSpans(text, [], [ner(text, 'Riven Quenfeld')]);
        assert.deepEqual(shown(text, result.spans), [[`Riven Quenfeld ${suffix}`, 'PERSON']], suffix);
        assert.equal((result.spans[0] as { readonly canonical?: string }).canonical, 'riven quenfeld iii', suffix);
    }
    // The other borders stay where the reading put them: an expansion before the name moves no offset of it.
    const text = `Ref ${c(0xfb01)}${c(0x2162)}: Riven Quenfeld ${c(0x2162)} signed.`;
    const result = resolveSpans(text, [], [ner(text, 'Riven Quenfeld')]);
    assert.deepEqual(shown(text, result.spans), [[`Riven Quenfeld ${c(0x2162)}`, 'PERSON']]);
});

test('@lesson a piece of a reading of the URLs\' own text is trimmed by code points: a symbol outside the BMP at its edge is no letter, and stays out of the piece as a symbol of the BMP does', () => {
    const persons = { profile: profileOf(['person']), knownName: (canonical: string) => (canonical === 'quist' ? 'PERSON' as const : undefined) };
    for (const symbol of [c(0x1f4ce), c(0xa7)]) {
        const text = `See https://example.org/people/${symbol}velora-quist today.`;
        const fromUrl: NerSpan = { ...ner(text, `${symbol}velora-quist`, 'organization'), fromUrl: true };
        const result = resolveSpans(text, detectAll(text), [ner(text, 'quist'), fromUrl], persons);
        assert.deepEqual(shown(text, result.spans).filter(([, type]) => type !== 'DOMAIN'), [['velora', 'ORGANIZATION'], ['quist', 'PERSON']],
            `trimmed one unit at a time, each half of a pair is an edge, and ${symbol.codePointAt(0)!.toString(16)} stays under the piece's tag`);
    }
});

// @lesson -- red with a money column's bare number read as a sum whatever else reads it (detectors/types.ts, guess): a code under a column a
// money word names, in a short row or a full one, takes an amount's tag where the model reads it as a code, and loses its identity.
test('@lesson a bare number a money column reads as a sum is none where the model reads it as a value of another family -- a code, in a short row or a full one, its identity kept --; one no one else reads, one the model reads in the sums\' family, as a place\'s part or inside a name, and one written as money stay sums', () => {
    const sheet = ['Staff no  Name  Grade  Salary', 'E4101    Staff 1    G1    48001', 'E4102    0004120', 'E4103    52731', 'E4104    Staff 4    G4    48004',
        'E4105    3,120.50', 'E4106    Staff 6    G6    61200', 'E4107    Staff 7    G7    48', 'E4108    Staff 8    G8    82000'].join('\n');
    const text = `${sheet}\n\nThe code 0004120 is on file.\n\nAccount\tInvoice\tAmount\n31926819\t100482\t\u00a3220.00\n55779911\t200 913\t\u00a395.10`;
    const at = (value: string, from = 0) => text.indexOf(value, from);
    const readings = [ner(text, '0004120', 'customer_number'), ner(text, '0004120', 'customer_number', at('0004120') + 1), ner(text, '48004', 'customer_number'),
        ner(text, '3,120.50', 'customer_number'), ner(text, '61200', 'postcode'), ner(text, '48', 'age', at('Staff 7')), ner(text, 'Staff 8    G8    82000', 'organization'),
        ner(text, '100482', 'other_reference'), ner(text, '200 913', 'other_reference')];
    const result = resolveSpans(text, detectAll(text), readings);
    const of = (value: string, from = 0) => result.spans.filter((s) => s.start === at(value, from) && s.end === at(value, from) + value.length)
        .map((s) => (s.source === 'detector' ? `${s.type}:${s.detector}` : `${s.type}:${s.category}`));
    // Codes, their groups a space parts or not: the model's identifiers, the same both times the code is written.
    assert.deepEqual([of('0004120'), of('0004120', at('0004120') + 1), of('48004'), of('100482'), of('200 913')],
        [['IDENTIFIER:customer_number'], ['IDENTIFIER:customer_number'], ['IDENTIFIER:customer_number'], ['IDENTIFIER:other_reference'], ['IDENTIFIER:other_reference']]);
    // Sums: read by no one else, in a short row and a full one; written as money, in a short row, read under no label; read as a place's
    // part, as an age, inside a name.
    assert.deepEqual([of('48001'), of('52731'), of('3,120.50'), of('61200'), of('48', at('Staff 7')), of('82000'), of('\u00a3220.00')],
        [['AMOUNT:amount'], ['AMOUNT:amount'], ['AMOUNT:amount'], ['AMOUNT:amount'], ['AMOUNT:amount'], ['AMOUNT:amount'], ['AMOUNT:amount']]);
});

// @lesson -- red with the guess given up to any other family's reading over the number (pipeline/spans.ts, resolveSpans): a card's reading
// writes the sum's last four digits in its tag, a family the profile leaves in clear shows the sum, a reading across two cells takes a salary
// out of the sums; red with a sum written as money read as a guess (detectors/index.ts), or with a code's groups that a space the number
// reader reads parts read as no number written bare (amount.ts, aBareNumber).
test('@lesson a money column\'s bare number gives way only to the model\'s reading of it whole, of a family whose tag hides it and the profile masks: not to a card\'s, whose tag shows its last digits, nor to a family the profile leaves in clear, nor to a reading across two cells; a sum written as money no other rule reads stays the column\'s, and a code\'s groups any space parts are written bare', () => {
    const sheet = ['Staff no  Name  Grade  Salary', 'E4101    Staff 1    G1    48001', 'E4102    Staff 2    G2    48004', 'E4103    52731', 'E4104    82000',
        'E4105    3120.50'].join('\n');
    const text = `${sheet}\n\nAccount\tInvoice\tAmount\n31926819\t200\u00a0913\t\u00a3220.00\n55779911\t300\u2007914\t\u00a395.10`;
    const at = (value: string) => text.indexOf(value);
    const readings = [ner(text, '48004', 'card'), ner(text, '52731', 'username'), ner(text, 'E4104    82000', 'customer_number'), ner(text, '3120.50', 'customer_number'),
        ner(text, '200\u00a0913', 'other_reference'), ner(text, '300\u2007914', 'other_reference')];
    const result = resolveSpans(text, detectAll(text), readings, { profile: profileOf(['username']), knownName: () => undefined });
    const of = (value: string) => result.spans.filter((s) => s.start === at(value) && s.end === at(value) + value.length)
        .map((s) => (s.source === 'detector' ? `${s.type}:${s.detector}` : `${s.type}:${s.category}`));
    assert.deepEqual([of('48004'), of('52731'), of('82000'), of('3120.50')], [['AMOUNT:amount'], ['AMOUNT:amount'], ['AMOUNT:amount'], ['AMOUNT:amount']]);
    assert.deepEqual([of('200\u00a0913'), of('300\u2007914')], [['IDENTIFIER:other_reference'], ['IDENTIFIER:other_reference']]);
    // The control: under the default profile the username's reading takes its number.
    assert.deepEqual(resolveSpans(text, detectAll(text), readings).spans.filter((s) => s.start === at('52731')).map((s) => s.type), ['IDENTIFIER']);
    // A sum beside a cell of one capital, a tab between: the guess is the number, which the model's code reads whole.
    const sexes = 'Name\tSalary\tSex\nAnn Lee\t48001\tF\nBo Chan\t52731\tM';
    const coded = resolveSpans(sexes, detectAll(sexes), [ner(sexes, '52731', 'customer_number')]).spans.filter((s) => s.start === sexes.indexOf('52731'));
    assert.deepEqual(coded.map((s) => [sexes.slice(s.start, s.end), s.type]), [['52731', 'IDENTIFIER']]);
});

// @lesson -- red with each guess asking every model value (pipeline/spans.ts, readByAnother): a sheet of n bare sums and n staff numbers the
// model reads costs n² searches, a long payroll the masking's minutes.
test('@lesson a money column\'s guesses ask the model\'s values by halves: a sheet\'s guesses and the model\'s readings beside them cost the masking a time linear in the sheet', () => {
    const sheet = (length: number) => {
        const rows = ['Staff no\tSalary'];
        for (let k = 0; rows.join('\n').length < length; k++) rows.push(`E${10000 + k}\t${40000 + k}`);
        const text = rows.join('\n');
        const readings: NerSpan[] = [...text.matchAll(/E[0-9]{5}/g)].map((m) => ({ start: m.index, end: m.index + m[0].length, type: TAG_TYPE.customer_number, category: 'customer_number', score: 0.9 }));
        return { text, detected: detectAll(text), readings };
    };
    assertLinear('guesses', ({ text, detected, readings }: ReturnType<typeof sheet>) => resolveSpans(text, detected, readings), sheet, 60_000, 4_000);
});

const COPIES_CONTEXT = { profile: DEFAULT_PROFILE, knownName: () => undefined };

// @lesson -- red with a span that only touches a copied value taken as one across it, or with one alone of the spans it holds replaced
// (spans.ts, withCopies): an address glued before the value would leave it in clear, and a name inside it would stand beside its tag; red with
// a value read past once a later one is placed, or with the spans of one that a rule's value crosses lost or out of the text's order.
test('@lesson a copied value is one span over every reading it holds, whatever the order the values come in, and the spans that touch it at either side stay as they were read', () => {
    const text = 'ann@acme.exampleRosa Vela, Ulm12.50 EUR, Bo Chan';
    const at = (surface: string) => ({ start: text.indexOf(surface), end: text.indexOf(surface) + surface.length });
    const name = (surface: string, type: 'PERSON' | 'LOCATION', category: Reading) => ({ ...at(surface), type, source: 'ner', score: 0.9, category }) as FinalSpan;
    const spans: FinalSpan[] = [{ ...at('ann@acme.example'), type: 'EMAIL', source: 'detector', detector: 'email' }, name('Rosa Vela', 'PERSON', 'person'), name('Ulm', 'LOCATION', 'city'),
        { ...at('12.50 EUR'), type: 'AMOUNT', source: 'detector', detector: 'amount' }, name('Bo Chan', 'PERSON', 'person')];
    const copied = (...values: string[]) => shown(text, withCopies(text, spans, values.map((value) => ({ ...at(value), type: 'ORGANIZATION' as const })), COPIES_CONTEXT));
    assert.deepEqual(copied('Rosa Vela, Ulm'), [['ann@acme.example', 'EMAIL'], ['Rosa Vela, Ulm', 'ORGANIZATION'], ['12.50 EUR', 'AMOUNT'], ['Bo Chan', 'PERSON']]);
    const both = [['ann@acme.example', 'EMAIL'], ['Rosa Vela, Ulm', 'ORGANIZATION'], ['12.50 EUR', 'AMOUNT'], ['Bo Chan', 'ORGANIZATION']];
    assert.deepEqual([copied('Rosa Vela, Ulm', 'Bo Chan'), copied('Bo Chan', 'Rosa Vela, Ulm')], [both, both]);
    assert.deepEqual(copied('Rosa Vela, Ulm12'), shown(text, spans), 'the sum goes on past the value: no copy, and every span as it was');
});

// @lesson -- red with each copied value asking every span of the text (spans.ts, withCopies): a write whose records repeat a value of their
// key, as many copies as it has words, holds the masking's one thread for half a second and more.
test('@lesson the copied values of a text are placed among its spans in one walk of it, a time linear in the text', () => {
    const write = (length: number) => {
        const text = 'Rosa LB-7 '.repeat(length / 10);
        const spans: FinalSpan[] = [], copies: CopiedSpan[] = [];
        for (let i = 0; i < text.length; i += 10) {
            spans.push({ start: i, end: i + 4, type: 'PERSON', source: 'ner', score: 0.9, category: 'person' } as FinalSpan);
            copies.push({ start: i + 5, end: i + 9, type: 'IDENTIFIER', category: 'other_reference' });
        }
        return { text, spans, copies };
    };
    assertLinear('copies', ({ text, spans, copies }: ReturnType<typeof write>) => withCopies(text, spans, copies, COPIES_CONTEXT), write, 60_000, 1_000);
});
