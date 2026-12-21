// The canonical is the value's, whatever separator the text wrote (services/masker/src/detectors/separators.ts):
// through mask(), on the NER's double, a value written with the ASCII space and with each separator of a pasted text
// gives the same masked text -- the same tag for an IBAN's, a National Insurance number's, an SSN's, a VAT number's
// compact form, a card's last four --, and none of the value stays in clear. In one write, an identifier written with two
// separators is one identity and one tag. A phone, a date of birth and an address are the model's alone: no rule reads them.
//
// @lesson "Call me on 020 7946 0958", its groups split by no-break spaces, is masked as with ASCII spaces: the phone one
// tag, none of it in clear.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mask } from './mask.ts';
import { SPACE } from '../detectors/separators.ts';
import { WINDOW_PLAN } from '../ner/model.ts';
import type { NerPort } from '../ner/port.ts';
import { nerDouble, type DoubleName } from '../ner/testing/nerDouble.ts';
import { detectWindowed } from '../ner/windows.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';

async function masked(text: string, read: readonly DoubleName[] = []): Promise<string> {
    const deps = {
        keys: TEST_KEYS, ner: nerDouble({ names: read }), windowPlan: WINDOW_PLAN, rootGeneration: 0,
        findNames: (port: NerPort, t: string, signal: AbortSignal) => detectWindowed(port, t, WINDOW_PLAN, signal),
        random: (n: number) => new Uint8Array(n).fill(7),
    };
    return (await mask(text, deps, new AbortController().signal)).masked;
}

const ONE = new RegExp(`^${SPACE}$`, 'u');
const SEPARATORS = Array.from({ length: 0x110000 }, (_, c) => c)
    .filter((c) => (c < 0xd800 || c > 0xdfff) && ONE.test(String.fromCodePoint(c)))
    .map((c) => String.fromCodePoint(c));
const nbsp = String.fromCodePoint(0xa0);

/** Each value after its label, written with ASCII spaces; the label keeps its own. */
const VALUES: ReadonlyArray<readonly [label: string, value: string]> = [
    ['IBAN ', 'GB82 WEST 1234 5698 7654 32'],
    ['NI number ', 'QQ 12 34 56 C'], ['social security number ', '123 45 6789'], ['VAT ', 'GB 980 7806 84'], ['Card ', '4111 1111 1111 1111'],
];

test('@lesson each value written with every separator of a pasted text gives the masked text the space gives: the same tag, nothing in clear', async () => {
    assert.equal(SEPARATORS.length, 25);
    for (const [label, value] of VALUES) {
        const expected = await masked(`${label}${value}.`);
        assert.match(expected, new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\[[A-Za-z0-9_*]+\\]\\.$`), `${value}: ${expected}`);
        for (const s of SEPARATORS) {
            assert.equal(await masked(`${label}${value.replaceAll(' ', s)}.`), expected, `${value}, U+${s.codePointAt(0)!.toString(16)}`);
        }
    }
});

test('in one write, an identifier written with two separators is one tag', async () => {
    for (const [label, value] of VALUES) {
        const out = await masked(`${label}${value}. ${label}${value.replaceAll(' ', nbsp)}.`);
        const tags = out.match(/\[[A-Za-z0-9_*]+\]/g) ?? [];
        assert.equal(tags.length, 2, out);
        assert.equal(tags[0], tags[1], out);
    }
});

test('@lesson two values a separator stands between are two tags: a phone after an IBAN', async () => {
    // A separator never joins what the space keeps apart: the IBAN rule stops at it, and the phone after it is the model's alone.
    const phone = [{ surface: '020 7946 0959', category: 'phone', score: 0.95 }] as const;
    assert.match(await masked(`IBAN GB82 WEST 1234 5698 7654 32${nbsp}020 7946 0959`, phone), new RegExp(`^IBAN \\[IDENTIFIER_[0-9a-f]{16}\\]${nbsp}\\[PHONE_[0-9a-f]{16}\\]$`));
});

test('@lesson an account under its column\'s label is one identity on its line, below its label and in a table; a phone of its digits and a count is another, its form its own', async () => {
    // Read whole, "48271639", a tab, "27" under "Account number" and "Parcel count" would be the phone +14827163927: the
    // account under the phone's identity, and the dictionary keeping the two cells as the form of the phone written
    // "(482) 716-3927" further down. The account rule and the tables' reader read the account, which hold the floor; the phone
    // is the model's alone.
    const text = 'Account number: 48271639\nAccount number:\n48271639\n\nAccount number\tParcel count\n48271639\t27\n\nPhone: (482) 716-3927';
    const deps = {
        keys: TEST_KEYS, ner: nerDouble({ names: [{ surface: '48271639', category: 'bank_account', score: 0.95 }, { surface: '(482) 716-3927', category: 'phone', score: 0.95 }] }),
        windowPlan: WINDOW_PLAN, rootGeneration: 0,
        findNames: (port: NerPort, t: string, signal: AbortSignal) => detectWindowed(port, t, WINDOW_PLAN, signal),
        random: (n: number) => new Uint8Array(n).fill(7),
    };
    const result = await mask(text, deps, new AbortController().signal);
    const tags = result.masked.match(/\[[A-Z]+_[0-9a-f]{16}\]/g) ?? [];
    assert.equal(tags.length, 4, result.masked);
    assert.ok(tags.slice(0, 3).every((t) => t === tags[0] && t.startsWith('[IDENTIFIER_')), result.masked);
    assert.ok(tags[3]!.startsWith('[PHONE_'), result.masked);
    assert.match(result.masked, /\n\[IDENTIFIER_[0-9a-f]{16}\]\t27\n/u, 'the count stays the count');
    assert.deepEqual(result.dictionary.forms.map((f) => f.form), ['48271639', '(482) 716-3927']);
});

test('@lesson a phone and an address split by no-break spaces, each one tag, as with ASCII spaces', async () => {
    // The address and the phone are the model's alone: the phone's key reads its digits whatever separates them.
    const read = [{ surface: '1234 Main St\tApt 5B', category: 'address', score: 0.95 }, { surface: `020${nbsp}7946${nbsp}0958`, category: 'phone', score: 0.95 },
        { surface: '020 7946 0958', category: 'phone', score: 0.95 }] as const;
    const b14 = `Call me on 020${nbsp}7946${nbsp}0958, I am at 1234 Main St\tApt 5B.`;
    assert.equal(await masked(b14, read), await masked('Call me on 020 7946 0958, I am at 1234 Main St\tApt 5B.', read));
    assert.match(await masked(b14, read), /^Call me on \[PHONE_[0-9a-f]{16}\], I am at \[ADDRESS_[0-9a-f]{16}_1\]\.$/);
});

test('@lesson a footnote\'s mark glued after a value is masked as the text without it is, the mark left beside the tag: an amount, an IP address, a BIC, a host', async () => {
    for (const [text, tag] of [['He paid 300 dollars{} in cash.', 'AMOUNT'], ['Paid USD 1250.50{} today.', 'AMOUNT'], ['Connect to 192.168.1.10{} now.', 'IDENTIFIER'],
        ['BIC: HALQGB22{} for wires', 'IDENTIFIER'], ['Visit www.example.co.uk{} now.', 'DOMAIN']] as const) {
        for (const mark of ['¹', String.fromCodePoint(0x1d7cf)]) {
            const plain = await masked(text.replace('{}', ''));
            const marked = await masked(text.replace('{}', mark));
            assert.match(plain, new RegExp(`\\[${tag}_[0-9a-f_]+\\]`, 'u'), plain);
            assert.equal(marked, plain.replace(/(\[[A-Z]+_[0-9a-f_]+\])(?![\s\S]*\[[A-Z]+_)/u, `$1${mark}`), JSON.stringify(text.replace('{}', mark)));
        }
    }
});

test('@lesson a footnote\'s mark a model reading holds is no value of its own: where the value\'s rule reads it without the mark, the reading gives way and its mark stays as written beside the tag, as with no such reading', async () => {
    const read = (surface: string, category: string) => [{ surface, category, score: 0.95 }] as unknown as readonly DoubleName[];
    for (const [text, surface, category] of [['Connect to 192.168.1.10¹ now.', '192.168.1.10¹', 'ip_address'], ['BIC: HALQGB22¹ for wires', 'HALQGB22¹', 'bank_code'],
        ['Paid USD 1250.50¹ today.', 'USD 1250.50¹', 'amount'], ['He paid 300 dollars¹ in cash.', '300 dollars¹', 'amount']] as const) {
        assert.equal(await masked(text, read(surface, category)), await masked(text), text);
    }
    // An address's reading too: what the value's rule leaves of it keeps its words, never its mark as an address of its own.
    for (const [text, surface] of [['Office: 4 Harbour Row, Bristol, 192.168.1.10¹ today.', '4 Harbour Row, Bristol, 192.168.1.10¹'],
        ['Rent for 4 Harbour Row USD 1250.50¹ today.', '4 Harbour Row USD 1250.50¹']] as const) {
        assert.match(await masked(text, read(surface, 'address')), /\]¹ today\.$/u, text);
    }
});
