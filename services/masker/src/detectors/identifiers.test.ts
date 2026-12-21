import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    detectAccountNumbers, detectBics, detectIbans, detectIdentifiers, detectNinos, detectRoutingNumbers, detectSortCodes, detectSsns,
    detectUkVat, IBAN_LENGTHS,
} from './identifiers.ts';
import { abaRoutingValid, ibanValid, luhnValid, ukVatValid } from './checksums.ts';
import { detectAll } from './index.ts';
import { ukNumberAt } from './ukNumber.ts';
import { assertLinear } from '../testing/cost.ts';
import { UNSET_PROFILE } from '../../../../packages/masker-wire/src/index.ts';

type Detect = (text: string) => ReadonlyArray<{ start: number; end: number; canonical?: string }>;
const found = (detect: Detect, text: string) => detect(text).map((s) => [text.slice(s.start, s.end), s.canonical]);

test('an IBAN of any country, its length from the registry and its check digits, compact or in groups', () => {
    assert.deepEqual(found(detectIbans, 'Pay to IBAN GB82 WEST 1234 5698 7654 32 please.'), [['GB82 WEST 1234 5698 7654 32', 'iban:GB82WEST12345698765432']]);
    assert.deepEqual(found(detectIbans, 'DE89370400440532013000'), [['DE89370400440532013000', 'iban:DE89370400440532013000']]);
    assert.deepEqual(found(detectIbans, 'fr14 2004 1010 0505 0001 3m02 606'), [['fr14 2004 1010 0505 0001 3m02 606', 'iban:FR1420041010050500013M02606']]);
    assert.deepEqual(found(detectIbans, 'IE29 AIBK 9311 5212 3456 78, thanks'), [['IE29 AIBK 9311 5212 3456 78', 'iban:IE29AIBK93115212345678']]);
});

test('no IBAN where the check digits fail, the length is not the country\'s, or the run goes on', () => {
    assert.deepEqual(detectIbans('GB82 WEST 1234 5698 7654 33'), [], 'one digit changed');
    assert.deepEqual(detectIbans('GB82 WEST 1234 5698 7654'), [], 'too short for GB');
    assert.deepEqual(detectIbans('GB82WEST12345698765432X'), [], 'a run that goes on');
    assert.deepEqual(detectIbans('XX82 WEST 1234 5698 7654 32'), [], 'no such country');
    assert.ok(Object.keys(IBAN_LENGTHS).length > 80);
});

test('"No." is the accounts\' service prefix, never the IBAN country code of Norway: an IBAN needs its check digits right after its letters', () => {
    assert.deepEqual(found(detectIbans, 'NO93 8601 1117 947'), [['NO93 8601 1117 947', 'iban:NO9386011117947']]);
    assert.deepEqual(detectIbans('Account No. 93860111179'), []);
    assert.deepEqual(found(detectAccountNumbers, 'Account No. 93860111179'), [['93860111179', 'account:93860111179']]);
    assert.deepEqual(found(detectAccountNumbers, 'a/c no 12345678'), [['12345678', 'account:12345678']]);
    assert.deepEqual(found(detectAccountNumbers, 'Acct #: 0012345678'), [['0012345678', 'account:0012345678']]);
    assert.deepEqual(found(detectAccountNumbers, 'account number: 4417 1234 5678'), [['4417 1234 5678', 'account:441712345678']]);
    assert.deepEqual(found(detectAccountNumbers, 'my account is 87654321'), [['87654321', 'account:87654321']]);
});

test('the triggers as statements and reports write them: a field, a savings line, a registration', () => {
    assert.deepEqual(found(detectAccountNumbers, 'ONLINE TRANSFER TO SAVINGS 27713342719   452.13 USD'), [['27713342719', 'account:27713342719']]);
    assert.deepEqual(found(detectAccountNumbers, 'SORT CODE 67-00-99   ACCOUNT NUMBER 76744660'), [['76744660', 'account:76744660']]);
    assert.deepEqual(found(detectUkVat, 'The UK entity is registered for VAT under 977 2335 87, at'), [['977 2335 87', 'vat:GB977233587']]);
    assert.deepEqual(found(detectRoutingNumbers, 'ROUTING NUMBER 021000021   ACCOUNT NUMBER 4938334'), [['021000021', 'routing:021000021']]);
});

test('an account number only after a trigger: a bare run is an order, a reference, a count', () => {
    for (const text of ['Order 12345678 shipped', 'No. 12345678', 'accounts 12345678', 'account for 123456 users', 'ref 0012345678']) {
        assert.deepEqual(detectAccountNumbers(text), [], text);
    }
});

test('the US SSN: hyphenated in its valid ranges alone, spaced or bare after a trigger', () => {
    assert.deepEqual(found(detectSsns, 'His SSN is 123-45-6789.'), [['123-45-6789', 'ssn:123456789']]);
    assert.deepEqual(found(detectSsns, 'Employee 219-09-9999 started'), [['219-09-9999', 'ssn:219099999']]);
    assert.deepEqual(found(detectSsns, 'SSN 123456789'), [['123456789', 'ssn:123456789']]);
    assert.deepEqual(found(detectSsns, 'social security number: 123 45 6789'), [['123 45 6789', 'ssn:123456789']]);
    for (const text of ['000-12-3456', '666-12-3456', '912-34-5678', '123-00-4567', '123-45-0000', 'ref 123456789', 'tel 123 45 6789', '123-45-67890']) {
        assert.deepEqual(detectSsns(text), [], text);
    }
});

test('the UK National Insurance number: an allocated prefix, six digits, a letter A-D; QQ, the documentation prefix, too', () => {
    assert.deepEqual(found(detectNinos, 'Her NI number is QQ 12 34 56 C.'), [['QQ 12 34 56 C', 'nino:QQ123456C']]);
    assert.deepEqual(found(detectNinos, 'NINO AB123456D'), [['AB123456D', 'nino:AB123456D']]);
    assert.deepEqual(found(detectNinos, 'nino ab123456c'), [['ab123456c', 'nino:AB123456C']]);
    for (const text of ['DA123456A', 'BG123456A', 'GB123456A', 'AO123456A', 'AB123456E', 'at 12 34 56 a', 'AB1234567C']) {
        assert.deepEqual(detectNinos(text), [], text);
    }
});

test('the UK VAT number: GB and nine digits that pass HMRC\'s check alone; otherwise after the word VAT', () => {
    assert.equal(ukVatValid('980780684'), true);
    assert.deepEqual(found(detectUkVat, 'Supplier GB 980 7806 84'), [['GB 980 7806 84', 'vat:GB980780684']]);
    assert.deepEqual(found(detectUkVat, 'GB980780684'), [['GB980780684', 'vat:GB980780684']]);
    assert.deepEqual(found(detectUkVat, 'VAT Reg No: 123 4567 89'), [['123 4567 89', 'vat:GB123456789']], 'after the trigger, the check is not asked');
    assert.deepEqual(found(detectUkVat, 'VAT no. GB 980 7806 84 001'), [['GB 980 7806 84 001', 'vat:GB980780684001']]);
    assert.deepEqual(found(detectUkVat, 'VAT GBGD001'), [['GBGD001', 'vat:GBGD001']]);
    assert.deepEqual(found(detectUkVat, 'GBHA599'), [['GBHA599', 'vat:GBHA599']]);
    assert.deepEqual(detectUkVat('GB 123 4567 89'), [], 'a failing check and no trigger');
    assert.deepEqual(detectUkVat('GBGD599'), [], 'a department number past 499');
    assert.deepEqual(detectUkVat('Order 980 7806 84'), [], 'no GB, no trigger');
});

test('the US routing number and the UK sort code: the shapes of an order number and of a date, so always after a trigger', () => {
    assert.equal(abaRoutingValid('021000021'), true);
    assert.deepEqual(found(detectRoutingNumbers, 'Routing number 021000021, account 123456789'), [['021000021', 'routing:021000021']]);
    assert.deepEqual(found(detectRoutingNumbers, 'ABA: 011000015'), [['011000015', 'routing:011000015']]);
    assert.deepEqual(detectRoutingNumbers('Order 021000021'), [], 'no trigger');
    assert.deepEqual(detectRoutingNumbers('routing 021000022'), [], 'a failing check');
    assert.deepEqual(found(detectSortCodes, 'Sort code: 12-34-56, account 12345678'), [['12-34-56', 'sortcode:123456']]);
    assert.deepEqual(found(detectSortCodes, 'sort-code 12 34 56'), [['12 34 56', 'sortcode:123456']]);
    assert.deepEqual(found(detectSortCodes, 'S/C 123456'), [['123456', 'sortcode:123456']]);
    assert.deepEqual(detectSortCodes('Born 12-03-85'), [], 'a date');
    assert.deepEqual(detectSortCodes('sort code 12-34 56'), [], 'two separators');
    // With their accounts, which the account trigger takes.
    assert.deepEqual(found(detectAccountNumbers, 'Sort code: 12-34-56, account 12345678'), [['12345678', 'account:12345678']]);
});

test('@lesson the groups of an SSN and of a sort code are joined alike, by hyphens or by spaces of any kind', () => {
    // Red with the second separator held to the first, character for character, and a space the ASCII one alone.
    const nb = String.fromCodePoint(0xa0);
    assert.deepEqual(found(detectSsns, `SSN 123${nb}45 6789`), [[`123${nb}45 6789`, 'ssn:123456789']], 'a no-break space, then a space');
    assert.deepEqual(found(detectSsns, 'SSN 123\t45 6789'), [['123\t45 6789', 'ssn:123456789']], 'a tab, then a space');
    assert.deepEqual(detectSsns(`SSN 123-45${nb}6789`), [], 'a hyphen, then a space');
    assert.deepEqual(detectSsns(`ref 123${nb}45${nb}6789`), [], 'spaced, and no trigger');
    assert.deepEqual(found(detectSortCodes, `sort code 12${nb}34 56`), [[`12${nb}34 56`, 'sortcode:123456']]);
    assert.deepEqual(detectSortCodes(`sort code 12-34${nb}56`), [], 'a hyphen, then a space');
    assert.deepEqual(found(detectSortCodes, `sort${nb}code 12-34-56`), [['12-34-56', 'sortcode:123456']], 'the trigger\'s own words');
});

test('@lesson a VAT number\'s branch is joined as its groups before it, and is never the next cell\'s number', () => {
    const nb = String.fromCodePoint(0xa0);
    for (const s of [' ', nb, '\t']) {
        const vat = ['GB', '980', '7806', '84', '001'].join(s);
        assert.deepEqual(found(detectUkVat, `VAT no. ${vat}`), [[vat, 'vat:GB980780684001']], JSON.stringify(s));
    }
    assert.deepEqual(found(detectUkVat, `VAT no. GB 980 7806 84${nb}001`), [['GB 980 7806 84', 'vat:GB980780684']], 'a branch joined otherwise');
    assert.deepEqual(found(detectUkVat, 'VAT GB 980 7806 84\t123 Main St'), [['GB 980 7806 84', 'vat:GB980780684']], "the next cell's house number");
    assert.deepEqual(found(detectUkVat, 'VAT GB 980 7806 84 123-45-6789'), [['GB 980 7806 84', 'vat:GB980780684']], "an SSN's area");
});

test('@lesson an account is read around the values of its run, never into a UK number or a date, its groups of any size', () => {
    // Red with a row's next cell, an amount, a card, a date or an SSN taken for the account's last group; with an account in uneven groups
    // dropped by a rule of one size, or a sort code before the account taken for it.
    const accounts = (text: string) => detectAll(text).filter((s) => s.detector === 'account').map((s) => text.slice(s.start, s.end));
    for (const [text, expected] of [
        ['account number: 4417 1234 5678', ['4417 1234 5678']], ['a/c no 1234 5678 90', ['1234 5678 90']], ['account 12-345678', ['12-345678']],
        ['Account number\t31926819\t1,250.00 GBP', ['31926819']], ['Account No.\t31926819\t4111 1111 1111 1111', ['31926819']],
        ['Account number\t31926819\t2024-01-05', ['31926819']], ['Checking\t4417 1234 5678\t123-45-6789', ['4417 1234 5678']],
        ['Account 4417 1234 5678 020 7946 0959', ['4417 1234 5678']],
        ['Account No: 1234 56789', ['1234 56789']], ['Account: 1234 567 890', ['1234 567 890']], ['Account number 3192 6819-9', ['3192 6819-9']],
        ['Acct # 000 123 4567', ['000 123 4567']], ['Account number 1234 5678 90 2024', ['1234 5678 90 2024']], ['Account 20 00 00 31926819', ['20 00 00 31926819']],
        ['Sort code 20-00-00 account 31926819', ['31926819']], ['Routing number 021000021 account 31926819', ['31926819']],
    ] as const) {
        assert.deepEqual(accounts(text), expected, JSON.stringify(text));
    }
});

test('every identifier\'s canonical names its kind, so that two kinds sharing digits are two identities', () => {
    assert.equal(abaRoutingValid('122105155'), true);
    const text = 'SSN 122-10-5155; routing 122105155';
    const canonicals = detectIdentifiers(text).map((s) => s.canonical).sort();
    assert.deepEqual(canonicals, ['routing:122105155', 'ssn:122105155']);
});

test('the checksums, each its standard\'s, with a failing neighbour each', () => {
    assert.equal(luhnValid('4111111111111111'), true);
    assert.equal(luhnValid('4111111111111112'), false);
    assert.equal(ibanValid('GB82WEST12345698765432'), true);
    assert.equal(ibanValid('GB82WEST12345698765433'), false);
    assert.equal(abaRoutingValid('011000015'), true);
    assert.equal(abaRoutingValid('011000016'), false);
    assert.equal(ukVatValid('980780685'), false);
    // The series issued since 2010: the sum and 55 a multiple of 97.
    const digits = (() => {
        for (let n = 100000000; n < 100100000; n++) {
            const d = String(n);
            const sum = [...d.slice(0, 7)].reduce((a, c, i) => a + Number(c) * (8 - i), 0) + Number(d.slice(7));
            if (sum % 97 !== 0 && (sum + 55) % 97 === 0) return d;
        }
        return '';
    })();
    assert.notEqual(digits, '');
    assert.equal(ukVatValid(digits), true);
});

test('the account\'s readings of a row cost the text\'s length: its cells, its label on the line above, a short first cell under a header', () => {
    // Read on the identifiers alone, where a quadratic term is no small part beside the other detectors' work
    // (services/masker/src/testing/cost.ts): each run's line above is read in a window of 200 characters, never from the
    // text's start.
    const fill = (unit: string) => (length: number) => unit.repeat(Math.ceil(length / unit.length)).slice(0, length);
    for (const [name, make] of [
        ['short first cells under their label', fill('Account no.:\n4417\t1234567\n')],
        ['short first cells under a header', (length: number) => `Year\tAccount\n${fill('4417\t1234567\n')(length - 13)}`],
        ['cells of numbers', fill('Account\t31926819\t12345678\t2024\n')],
    ] as const) {
        assertLinear(name, (text: string) => detectIdentifiers(text), make, 18_000, 100);
    }
});

test('@lesson an account after "a/c" in prose is the rule\'s, which the model\'s labels read none of there: the floor holds by the rule', () => {
    // Red with no account rule: the real model leaves "a/c 31926819" in clear, the floor's account.
    const accounts = (text: string) => detectAll(text).filter((s) => s.detector === 'account').map((s) => [text.slice(s.start, s.end), s.canonical]);
    assert.deepEqual(accounts('a/c 31926819'), [['31926819', 'account:31926819']]);
    assert.deepEqual(accounts('A/C 31926819'), [['31926819', 'account:31926819']]);
    assert.deepEqual(accounts('Pay into a/c 5501 2231 by Friday.'), [['5501 2231', 'account:55012231']]);
    assert.deepEqual(accounts('Paid by a/c to the landlord.'), [], 'the control: no run after the trigger');
});

test('@lesson a UK number ends an account where the phone rule read one, with no trigger: written with separators or a mobile bare, whole, by its leading groups or by its first cell', () => {
    // Where an account's run ends, a UK number's reading answers (ukNumber.ts): each case here as a phone rule over the run answers it, a
    // differential on 2,115,359 positions of generated runs giving no other answer.
    for (const [text, opens] of [
        ['020 7946 0959', true], ['02079460959', false], ['07700900123', true], ['07700 900123', true], ['0123 4567 89', true],
        ['0412 345 678', false], ['0044 20 7946 0958', true], ['00 33 1 23 45 67 89', false], ['020 7946 0959\t12', true],
        ['020\t79460958\t12', true], ['01.42.68.53.00', true], ['0161 496 0123 2024', true], ['020-7946-0958-0959', false],
        ['0207 946 0958 x', true], ['12 34 56', false],
    ] as const) {
        assert.equal(ukNumberAt(text, 0), opens, JSON.stringify(text));
    }
    assert.equal(ukNumberAt('Ref 020 7946 0959', 4), true, 'read from the position, whatever stands before it');
});

test('@lesson an IBAN is read whatever its grouping -- a blank or a hyphen between any two of its characters --, its country\'s length and its check digits kept', () => {
    // Red with the rule started only on two letters and two digits written together: a valid IBAN with a blank between its country code and
    // its check digits, or with hyphens, read by no rule, and the model masking it in pieces, an account and a bank code, 7 of 20 characters
    // in clear: a value of the floor.
    assert.deepEqual(found(detectIbans, 'Pay AT 61 19043 002 345 732 01 by Friday.'), [['AT 61 19043 002 345 732 01', 'iban:AT611904300234573201']]);
    assert.deepEqual(found(detectIbans, 'IBAN: AT61-1904-3002-3457-3201.'), [['AT61-1904-3002-3457-3201', 'iban:AT611904300234573201']]);
    // The controls: "No" an account's number before its digits, a sentence's "at", one character changed.
    for (const none of ['Account No 93860111179', 'Account No. 93860111179', 'meet at 61 19043 002 345 732 01', 'AT 61 19043 002 345 732 02']) assert.deepEqual(detectIbans(none), [], none);
    assert.deepEqual(found(detectIbans, 'NO 93 8601 1117 947'), [['NO 93 8601 1117 947', 'iban:NO9386011117947']], 'Norway\'s, in capitals');
    // Glued onto a sum's digits, as a bank's line writes it: read; after a letter, none.
    assert.deepEqual(found(detectIbans, 'Paid \u20ac1,250.00DE89370400440532013000 today'), [['DE89370400440532013000', 'iban:DE89370400440532013000']]);
    assert.deepEqual(detectIbans('Ref XDE89370400440532013000'), []);
});

test('@lesson an IBAN is read in the groupings a PDF or a scan writes: two blanks, a line break, a dash of any kind, a soft hyphen, " - "', () => {
    // Red with one blank or a hyphen alone read between two characters: the forms a document's text writes read by no rule.
    for (const written of ['AT61  1904 3002 3457 3201', 'AT61 1904\n3002 3457 3201', 'AT61 1904\r\n3002 3457 3201', `AT61${String.fromCharCode(0x2013)}1904${String.fromCharCode(0x2013)}3002${String.fromCharCode(0x2013)}3457${String.fromCharCode(0x2013)}3201`,
        `AT61${String.fromCharCode(0xad)}1904 3002 3457 3201`, 'AT61 - 1904 - 3002 - 3457 - 3201', `AT61${String.fromCharCode(0xa0, 0xa0)}1904 3002 3457 3201`]) {
        assert.deepEqual(found(detectIbans, `Pay ${written} by Friday.`), [[written, 'iban:AT611904300234573201']], JSON.stringify(written));
    }
    // The bounds: two line breaks, four separators, a dot or a slash between groups are no IBAN's.
    for (const none of ['AT61 1904\n\n3002 3457 3201', 'AT61    1904 3002 3457 3201', 'AT61.1904.3002.3457.3201', 'AT61/1904/3002/3457/3201']) {
        assert.deepEqual(detectIbans(`Pay ${none} by Friday.`), [], JSON.stringify(none));
    }
});

test('@lesson an IBAN\'s reading never takes another IBAN\'s head across a gap, and crosses one line break at most: in a list of IBANs, the line before short of a group, the next IBAN is read whole and masked', async () => {
    // Red with the reading going on over a line break: a short line takes the next line's first group ("CH81"), the glued reading passes the
    // check one time in 97, and the IBAN after it loses its span to the longer one, its account in clear -- on lists one a line, CR LF, a
    // table's rows, two blanks, and one blank on one line.
    const [short, valid] = ['PL56 1568 5769 2452 6963 7977', 'CH81 0023 6016 6620 3532 0'];
    assert.equal(ibanValid(`${short}CH81`.replaceAll(' ', '')), true, 'the glued reading passes the check');
    assert.equal(ibanValid(valid.replaceAll(' ', '')), true);
    const layouts = [`Payees:\n${short}\n${valid}\nTotal 2.`, `Payees:\r\n${short}\r\n${valid}\r\nTotal 2.`, `| ${short} |\n| ${valid} |`, `Accounts: ${short}  ${valid} (two payees).`,
        `Accounts: ${short} ${valid} (two payees).`];
    for (const text of layouts) assert.deepEqual(found(detectIbans, text), [[valid, `iban:${valid.replaceAll(' ', '')}`]], JSON.stringify(text));
    // Through mask(), the model reading the second IBAN or not: its account never in clear.
    const { mask } = await import('../pipeline/mask.ts');
    const { productMaskDeps } = await import('../pipeline/product.ts');
    const { nerDouble } = await import('../ner/testing/nerDouble.ts');
    const { TEST_KEYS } = await import('../tags/testing/testKeys.ts');
    for (const names of [[], [{ surface: valid, category: 'iban' as const, score: 0.98 }]]) {
        const result = await mask(layouts[0]!, productMaskDeps({ keys: TEST_KEYS, ner: nerDouble({ names }), random: (n) => new Uint8Array(n).fill(7), rootGeneration: 0, knownTypes: new Map(), vetoes: { pairs: [], past: false }, profile: UNSET_PROFILE }), new AbortController().signal);
        assert.ok(!result.masked.includes('0023 6016 6620 3532'), result.masked);
    }
    // One line break in the whole reading: an IBAN over three lines is none.
    assert.deepEqual(detectIbans('Pay AT61 1904\n3002\n3457 3201 now'), []);
    assert.deepEqual(found(detectIbans, 'Pay AT61 1904\n3002 3457 3201 now'), [['AT61 1904\n3002 3457 3201', 'iban:AT611904300234573201']]);
});

test('@lesson every country\'s IBAN in generated groupings is read whole, one canonical; with one character changed it is refused', () => {
    let a = 1641 >>> 0;
    const random = () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const ALNUM_UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    const separators = [' ', '-', String.fromCharCode(0xa0), String.fromCharCode(0x2009), '  ', ' - ', '\n', '\r\n', String.fromCharCode(0x2013), String.fromCharCode(0xad)];
    /** A valid IBAN of the country: a BBAN of digits and capitals, its check digits by ISO 7064's MOD 97-10. */
    const ibanOf = (country: string, length: number): string => {
        const bban = Array.from({ length: length - 4 }, (_, i) => (i < 2 && random() < 0.3 ? ALNUM_UPPER[Math.floor(random() * 26)] : String(Math.floor(random() * 10)))).join('');
        for (let check = 2; check <= 98; check++) {
            const candidate = `${country}${String(check).padStart(2, '0')}${bban}`;
            if (ibanValid(candidate)) return candidate;
        }
        throw new Error('no check digits');
    };
    const failures: string[] = [];
    let read = 0;
    for (const [country, length] of Object.entries(IBAN_LENGTHS)) {
        for (let trial = 0; trial < 12; trial++) {
            let iban = ibanOf(country, length);
            // A BBAN that opens with another country's code and two digits ends the reading after a gap, by design (never another IBAN's
            // head): drawn again, and the limit declared in the rule's header.
            while (IBAN_LENGTHS[iban.slice(4, 6)] !== undefined && /^[0-9]{2}$/.test(iban.slice(6, 8))) iban = ibanOf(country, length);
            // A separator between any two characters, the head's only in capitals, one line break in the whole IBAN at most.
            let written = '';
            let breaks = 0;
            for (const [i, c] of [...iban].entries()) {
                let gap = i > 0 && random() < 0.35 ? separators[Math.floor(random() * separators.length)]! : '';
                if (/[\r\n]/.test(gap) && breaks++ > 0) gap = ' ';
                written += gap + c;
            }
            if (random() < 0.3 && !/^.[^A-Z0-9]|^..[^0-9]|^...[^0-9]/.test(written)) written = written.toLowerCase();
            const text = `Transfer to ${written}, thank you.`;
            const spans = detectIbans(text);
            if (spans.length !== 1 || text.slice(spans[0]!.start, spans[0]!.end) !== written || spans[0]!.canonical !== `iban:${iban}`) failures.push(`${written}: ${JSON.stringify(found(detectIbans, text))}`);
            else read++;
            // One character of its BBAN changed: the check digits fail.
            const at = 4 + Math.floor(random() * (length - 4));
            const changed = iban.slice(0, at) + (iban[at] === '7' ? '8' : '7') + iban.slice(at + 1);
            if (detectIbans(`Transfer to ${changed}, thank you.`).length !== 0) failures.push(`${changed}: read, one character changed`);
        }
    }
    assert.ok(read >= 12 * Object.keys(IBAN_LENGTHS).length);
    assert.deepEqual(failures, [], failures.slice(0, 5).join('\n'));
});

test('@lesson the BIC after its label is read whole as a bank code, of eight characters or eleven, after every label and gap a bank writes it with', () => {
    // The BIC, a rule of the floor, is read after its label as the routing number and the sort code are (their connectors: a colon,
    // spaces, a tab, "no.", a dash). The codes are invented.
    const bics = (text: string) => detectAll(text).filter((s) => s.detector === 'bic').map((s) => [text.slice(s.start, s.end), s.canonical, s.category]);
    for (const label of ['BIC', 'SWIFT', 'SWIFT/BIC', 'BIC/SWIFT', 'SWIFT code', 'BIC code', 'SWIFT BIC', 'Swift Code (BIC)', 'Bank Identifier Code', 'bic']) {
        for (const gap of [': ', ':', ' ', ':\t', '\t', ' : ', ' - ', ' no. ']) {
            for (const value of ['HALQGB22', 'TROVDEFF500']) {
                const text = `${label}${gap}${value} for the transfer`;
                assert.deepEqual(bics(text), [[value, `bic:${value}`, 'bank_code']], JSON.stringify(text));
            }
        }
    }
});

test('@lesson no BIC without its label, nor after it where the word fails the shape: a word of eight capitals is any word', () => {
    // "BALANCES" has a BIC's shape (BALA, NC, ES), and a statement written in capitals is full of such words: the shape alone reads none.
    const bics = (text: string) => detectAll(text).filter((s) => s.detector === 'bic').map((s) => text.slice(s.start, s.end));
    for (const text of ['HALQGB22 for the transfer', 'TROVDEFF500', 'OPENING BALANCES AND TRANSFERS', 'BALANCES', 'Ref TROVDEFF500', 'IBAN HALQGB22']) {
        assert.deepEqual(bics(text), [], text);
    }
    // After the label, a word in lower or mixed case, a digit among the first six, a length but eight or eleven.
    for (const value of ['halqgb22', 'HalqGB22', 'HAL1GB22', 'HALQG122', 'HALQGB2', 'HALQGB223', 'HALQGB2234', 'HALQGB22345X']) {
        assert.deepEqual(bics(`SWIFT/BIC: ${value} for the transfer`), [], value);
    }
    // The positive control of the same texts: the label and a code of the shape.
    assert.deepEqual(bics('SWIFT/BIC: HALQGB22 for the transfer'), ['HALQGB22']);
});

test('@lesson a word after SWIFT or BIC is a BIC only where it can be one: a country\'s two letters fifth and sixth, SWIFT naming its code, no word a form writes in its place', () => {
    // Red with the word after its label read whatever it is -- "SWIFT TRANSFER", "BIC: OPTIONAL" --: a bank code of the floor, masked under
    // every profile and looked up inside every released reading.
    const bics = (text: string) => detectAll(text).filter((s) => s.detector === 'bic').map((s) => text.slice(s.start, s.end));
    // SWIFT alone names the network: a word after it is its message, its fee, its transfer, unless a word or a mark names its code.
    for (const text of ['SWIFT TRANSFER', 'INTERNATIONAL SWIFT TRANSFER FEE 25.00', 'VIA SWIFT TRANSFER REF 1234', 'SWIFT PAYMENTS',
        'INCOMING SWIFT PAYMENTS', 'OUTGOING SWIFT MESSAGES ARE LOGGED', 'SWIFT TRANSACTION FEE', 'SWIFT WAS UNAVAILABLE',
        'SWIFT\nPAYMENTS RECEIVED', 'a swift RESPONSE is needed', 'Taylor Swift CONCERTS tonight', 'SWIFT PLATFORM UPGRADE',
        'OUTGOING SWIFT MESSAGES', 'SWIFT TRANSACTION', 'Taylor Swift CONCERTS']) {
        assert.deepEqual(bics(text), [], JSON.stringify(text));
    }
    // A code's fifth and sixth letters are a country's (ISO 3166-1, and XK): OPTIONAL's ON and NOTGIVEN's IV are none, nor ZZ, nor UK.
    for (const text of ['BIC: OPTIONAL', 'SWIFT/BIC: NOTGIVEN', 'BIC: HALQZZ22', 'BIC: HALQUK22', 'SWIFT code: RESPONSE']) {
        assert.deepEqual(bics(text), [], JSON.stringify(text));
    }
    // What a form writes in a code's place, of a code's shape and a country's letters: REQUIRED's IR, VERIFIED's FI.
    for (const text of ['SWIFT CODE REQUIRED', 'SWIFT CODE VERIFIED', 'BIC REQUIRED', 'BIC NO. REQUIRED', 'BIC: PROVIDED', 'SWIFT code: UNAVAILABLE']) {
        assert.deepEqual(bics(text), [], JSON.stringify(text));
    }
    // The controls: a code after the same labels; after SWIFT alone, a code that holds a digit, or one that ends its field.
    assert.deepEqual(bics('BIC: QUIRFRPP for the transfer'), ['QUIRFRPP']);
    assert.deepEqual(bics('BIC QUIRFRPP for the transfer'), ['QUIRFRPP']);
    assert.deepEqual(bics('SWIFT code: QUIRFRPP for the transfer'), ['QUIRFRPP']);
    assert.deepEqual(bics('SWIFT HALQGB22 for the transfer'), ['HALQGB22']);
    assert.deepEqual(bics('IBAN GB82 WEST 1234 5698 7654 32 SWIFT QUIRFRPP\nPayment due on receipt.'), ['QUIRFRPP']);
    assert.deepEqual(bics('SWIFT QUIRFRPP, IBAN GB82 WEST 1234 5698 7654 32'), ['QUIRFRPP']);
    assert.deepEqual(bics('Beneficiary bank: Halq Bank, SWIFT QUIRFRPP'), ['QUIRFRPP']);
    assert.deepEqual(bics('SWIFT/BIC/ABA: QUIRFRPP for the transfer'), ['QUIRFRPP']);
    assert.deepEqual(bics('SWIFTBIC: QUIRFRPP for the transfer'), ['QUIRFRPP']);
    // Declared: after SWIFT alone in title or lower case, a code of letters only with words after it is the network's word to the rule, and
    // the model's; SWIFT in capitals is a line of bank details' label.
    assert.deepEqual(bics('Wire it by Swift QUIRFRPP before Friday.'), []);
    assert.deepEqual(bics('Wire it by SWIFT QUIRFRPP before Friday.'), ['QUIRFRPP']);
});

test('@lesson the BIC after every label a bank writes it with: a bracket or a word after the label, the long names, beside its IBAN, a list of two', () => {
    // Red with these labels reading no BIC: the code in clear with the usernames switched off where the model reads it only as a username.
    // The codes are invented; GB82 WEST... is the IBAN standard's own example.
    const bics = (text: string) => detectAll(text).filter((s) => s.detector === 'bic').map((s) => [text.slice(s.start, s.end), s.canonical, s.category]);
    const iban = 'GB82 WEST 1234 5698 7654 32';
    for (const code of ['HALQGB22', 'TROVDEFF500', 'QUIRFRPP']) {
        const one = [[code, `bic:${code}`, 'bank_code']];
        for (const text of [`BIC (SWIFT code): ${code} for the transfer`, `BIC (SWIFT-Code) ${code} for the transfer`,
            `BIC/SWIFT (code): ${code} for the transfer`, `BIC (Bank Identifier Code): ${code} for the transfer`,
            `Bank Identification Code: ${code} for the transfer`, `SWIFT ID: ${code} for the transfer`, `BIC ID: ${code} for the transfer`,
            `SWIFT address: ${code} for the transfer`, `SWIFT BIC address: ${code} for the transfer`, `BIC of the bank: ${code} for the transfer`,
            `SWIFT code of the beneficiary bank: ${code} for the transfer`, `BIC (8 or 11 characters): ${code} for the transfer`,
            `BIC/SWIFT ${code} for the transfer`, `BIC/IBAN: ${code} / ${iban}`, `BIC & IBAN: ${code}, ${iban}`, `BIC and IBAN: ${code}`,
            `IBAN/BIC: ${iban} / ${code}`, `Bank details (IBAN, BIC): ${iban}, ${code}`]) {
            assert.deepEqual(bics(text), one, JSON.stringify(text));
        }
    }
    // A list of two after one label: both codes.
    assert.deepEqual(bics('BIC: HALQGB22 / TROVDEFF500 for the transfer').map((b) => b[0]), ['HALQGB22', 'TROVDEFF500']);
    assert.deepEqual(bics('SWIFT codes: HALQGB22, QUIRFRPP and TROVDEFF500').map((b) => b[0]), ['HALQGB22', 'QUIRFRPP', 'TROVDEFF500']);
    // The controls: an IBAN's label that names no BIC reads no code after it; a list does not start without a code.
    assert.deepEqual(bics(`IBAN: ${iban} / QUIRFRPP`), []);
    assert.deepEqual(bics('Ref: HALQGB22 / TROVDEFF500'), []);
});

test('@lesson a BIC is a whole word in any script, and every country an IBAN is written for writes BICs', () => {
    // A code glued to a letter of another script or a combining mark is no BIC: its word goes on past it. A digit NFKC writes glued after it
    // is a footnote's mark (separators.ts, nfkcDigits): the code is read whole, the mark beside its tag.
    const bics = (text: string) => detectAll(text).filter((s) => s.detector === 'bic').map((s) => text.slice(s.start, s.end));
    for (const glued of [0xe9, 0x416, 0xdf, 0x301]) {
        const text = `SWIFT/BIC: HALQGB22${String.fromCodePoint(glued)} for the transfer`;
        assert.deepEqual(bics(text), [], `U+${glued.toString(16)}`);
    }
    for (const mark of [0xb2, 0x1d7cf]) {
        assert.deepEqual(bics(`SWIFT/BIC: HALQGB22${String.fromCodePoint(mark)} for the transfer`), ['HALQGB22'], `U+${mark.toString(16)}`);
    }
    assert.deepEqual(bics(`SWIFT/BIC: HALQGB22${String.fromCodePoint(0xad)}1 for the transfer`), [], 'a soft hyphen inside the word');
    // The controls: a zero-width space parts two words, as a space does for every rule (separators.ts); the code alone.
    assert.deepEqual(bics(`SWIFT/BIC: HALQGB22${String.fromCodePoint(0x200b)}1 for the transfer`), ['HALQGB22']);
    assert.deepEqual(bics('SWIFT/BIC: HALQGB22 for the transfer'), ['HALQGB22']);
    // Each country of the IBAN registry, fifth and sixth.
    for (const country of Object.keys(IBAN_LENGTHS)) {
        assert.deepEqual(bics(`BIC: HALQ${country}22 for the transfer`), [`HALQ${country}22`], country);
    }
});

test('@lesson a code after SWIFT alone is read in the layouts a bank\'s details are written in: a sentence, a line each, a middle dot, a slash, a bracket, a bank\'s name, "was"', () => {
    // Red with a code of letters alone after SWIFT alone read only before a list's mark and another detail's label, or at its field's end on
    // a line holding a bank's word before it: a period, a middle dot, a slash, the detail on the line above, SWIFT on the line above its
    // code, "(SWIFT)", "Swift" or "was" leaving it unread, a floor value in clear wherever the model reads it not. The codes are invented;
    // GB82 WEST... is the IBAN standard's own example.
    const bics = (text: string) => detectAll(text).filter((s) => s.detector === 'bic').map((s) => text.slice(s.start, s.end));
    const iban = 'GB82 WEST 1234 5698 7654 32';
    const dot = String.fromCodePoint(0xb7);
    for (const text of [`Please pay to IBAN ${iban}, SWIFT QUIRFRPP.`, `Halq Bank AG\nIBAN ${iban}\nSWIFT QUIRFRPP`,
        `Beneficiary: Halq Trading Ltd\nIBAN\n${iban}\nSWIFT\nQUIRFRPP\nReference: INV-2041`,
        `Halq Bank ${dot} IBAN ${iban} ${dot} SWIFT QUIRFRPP ${dot} Frankfurt`, `SWIFT QUIRFRPP / IBAN ${iban}`,
        `Halq Bank, Paris. SWIFT QUIRFRPP. IBAN ${iban}.`, 'Beneficiary bank (SWIFT) QUIRFRPP', `Halq Bank IBAN ${iban} SWIFT QUIRFRPP.`,
        `IBAN ${iban}\nSwift QUIRFRPP\n`, 'Halq Trading Ltd | SWIFT QUIRFRPP | Frankfurt', 'Our SWIFT code was QUIRFRPP until March.',
        // In title case, another detail's label after "and"; an IBAN the rule reads, written with no label, near a code that ends its field.
        `Swift QUIRFRPP and IBAN ${iban}`, `${iban} / Swift QUIRFRPP.`]) {
        assert.deepEqual(bics(text), ['QUIRFRPP'], JSON.stringify(text));
    }
    assert.deepEqual(bics('The BIC was HALQGB22 until March.'), ['HALQGB22']);
    // The controls: SWIFT alone naming the network, a statement's words after it in the same layouts.
    for (const text of ['SWIFT TRANSFER.', `Fees: SWIFT PAYMENTS ${dot} 25.00`, 'via SWIFT\nPAYMENTS RECEIVED', 'Taylor Swift CONCERTS.',
        'OUTGOING SWIFT MESSAGES, ACCOUNT 12345678']) {
        assert.deepEqual(bics(text), [], JSON.stringify(text));
    }
});

test('@lesson no word after a code or an IBAN is read as a code: a list goes on after a label that names one, or with a code that holds a digit; an IBAN\'s code after a label that names both; no word a form writes in a code\'s place', () => {
    // Red with the next word of a code's shape and a country's letters read after a code or an IBAN -- half of the English words of eight
    // letters pass them --: a counterparty written in capitals after a code a bank code of the floor, masked under every profile; and with
    // words a form or a statement writes in a code's place read after the label.
    const bics = (text: string) => detectAll(text).filter((s) => s.detector === 'bic').map((s) => text.slice(s.start, s.end));
    const iban = 'GB82 WEST 1234 5698 7654 32';
    for (const [text, read] of [['BIC: QUIRFRPP, LOVELACE A', ['QUIRFRPP']], ['BIC: QUIRFRPP, QUENNELL B', ['QUIRFRPP']],
        ['BIC QUIRFRPP AND LOVELACE 4711', ['QUIRFRPP']], ['SWIFT CODE QUIRFRPP OR LOVELACE', ['QUIRFRPP']],
        ['BIC: QUIRFRPP, BENEFICIARY: HALQ GMBH', ['QUIRFRPP']], ['BIC: QUIRFRPP, CUSTOMER NO. 12345', ['QUIRFRPP']],
        [`SWIFT TRANSFER TO IBAN ${iban} LOVELACE REF 123`, []], [`SWIFT CREDIT IBAN ${iban} QUENNELL B`, []]] as const) {
        assert.deepEqual(bics(text), read, text);
    }
    for (const text of ['BIC: UNSPECIFIED', 'BIC: UNDISCLOSED', 'BIC: UNCONFIRMED', 'BIC: SUPPLIED', 'BIC: ASSIGNED', 'BIC: RESOLVED', 'BIC MISMATCH',
        'SWIFT CODE SUPPLIED', '02/11 | BANK FEE | SWIFT TRANSACTION | 25.00', 'BANK CHARGES SWIFT TRANSACTION, EUR 25.00', 'SWIFT MESSAGES, ACCOUNT 12345678']) {
        assert.deepEqual(bics(text), [], text);
    }
    // The controls: a list after a label that names one, a second code that holds a digit, an IBAN's code under a label naming both.
    assert.deepEqual(bics('BICs: QUIRFRPP, TROVDEFF'), ['QUIRFRPP', 'TROVDEFF']);
    assert.deepEqual(bics('BIC: QUIRFRPP, HALQGB22'), ['QUIRFRPP', 'HALQGB22']);
    assert.deepEqual(bics(`IBAN/BIC: ${iban} QUIRFRPP`), ['QUIRFRPP']);
});

test('@lesson an IBAN\'s code after a label that names both is read across a line break, and a list after its plural label', () => {
    // Red with spaces alone read between the IBAN and its code: a form writing each value of "IBAN/BIC:" on a line of its own leaves the code
    // in clear; and with "BICs", a list's label, read as no label.
    const bics = (text: string) => detectAll(text).filter((s) => s.detector === 'bic').map((s) => text.slice(s.start, s.end));
    const iban = 'GB82 WEST 1234 5698 7654 32';
    for (const text of [`IBAN/BIC:\n${iban}\nQUIRFRPP`, `IBAN / BIC: ${iban}\nQUIRFRPP`, `IBAN, BIC:\n${iban}\nQUIRFRPP`,
        `IBAN/BIC:\r\n${iban}\r\nQUIRFRPP`]) {
        assert.deepEqual(bics(text), ['QUIRFRPP'], JSON.stringify(text));
    }
    assert.deepEqual(bics('Our correspondent BICs: QUIRFRPP, TROVDEFF'), ['QUIRFRPP', 'TROVDEFF']);
    assert.deepEqual(bics('SWIFT-BICs: QUIRFRPP and TROVDEFF'), ['QUIRFRPP', 'TROVDEFF']);
    // The control: the IBAN's label alone reads no code on the line after it.
    assert.deepEqual(bics(`IBAN:\n${iban}\nQUIRFRPP`), []);
});

/**
 * The work a call does, counted as the scan's lessons count it (pipeline/scan.test.ts): at the builtins the BIC rule goes through, a
 * string a call makes counted by its length -- what a slice copies is its work --, a pattern's run once. A count, never a clock.
 */
function work(f: () => unknown): number {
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
    for (const name of ['slice', 'toLowerCase']) wrap(String.prototype, name);
    for (const name of ['exec', 'test']) wrap(RegExp.prototype, name);
    try {
        f();
    } finally {
        for (const [owner, name, original] of wrapped) Object.defineProperty(owner, name, { value: original, writable: true, configurable: true });
    }
    return count;
}

test('@lesson the BIC rule\'s work is its text\'s length: a run of spaces after a code or an IBAN is read once, never again for each word after it', () => {
    // Red with the whole stretch from the last code, or the IBAN, read to each later word of a code's shape: a square of the text where a
    // long run of spaces stands after one, 32,004,000 units at 34,013 characters.
    const iban = 'GB82 WEST 1234 5698 7654 32';
    for (const head of ['BIC: QUIRFRPP', `IBAN/BIC: ${iban}`]) {
        const cost = (n: number) => {
            const text = `${head}${' '.repeat(n)}${' TROVDEFF'.repeat(n / 8)}`;
            const ibans = detectIbans(text);
            return work(() => detectBics(text, ibans));
        };
        const [small, large] = [cost(4_000), cost(16_000)];
        assert.ok(large <= 5 * small, `${head}: ${small} at 4,000, ${large} at 16,000, ${(large / small).toFixed(2)} times`);
    }
});
