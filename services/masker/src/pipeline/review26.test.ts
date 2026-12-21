// Inputs through mask() on the NER's double, given the readings each test names (what the real model reads of them
// is the gold set's, services/masker/src/testing/gold/pinned.json): what is read is masked and what is not stays as
// written; and the permissions -- a sentence of words left as
// written, a residue the model leaves and nothing reads still in clear, as declared.
//
// @lesson Each input is the model's to read, an amount its rule's: an address across CR LF, with a tab or a P.O. box
// in capitals; an amount with a tab or a no-break space; a named ZIP code; a city after "the city is" or last of a
// list one per line; a street with no number.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTags } from '../../../../packages/gbtag/src/index.ts';
import { mask } from './mask.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { WINDOW_PLAN } from '../ner/model.ts';
import type { NerPort } from '../ner/port.ts';
import { nameOf, nerDouble, type DoubleName } from '../ner/testing/nerDouble.ts';
import { detectWindowed } from '../ner/windows.ts';
import type { NameType } from '../entities.ts';
import { onUnicode18 } from '../tags/testing/unicode18.ts';

const CRLF = '\r\n';
const NBSP = String.fromCodePoint(0xa0);

async function masked(text: string, names: ReadonlyArray<readonly [string, NameType]> = []): Promise<string> {
    const deps = {
        keys: TEST_KEYS, ner: nerDouble({ names: names.map(([surface, type]) => nameOf(surface, type)) }), windowPlan: WINDOW_PLAN, rootGeneration: 0,
        findNames: (port: NerPort, t: string, signal: AbortSignal) => detectWindowed(port, t, WINDOW_PLAN, signal),
        random: (n: number) => new Uint8Array(n).fill(7),
    };
    return (await mask(text, deps, new AbortController().signal)).masked;
}
/** The text with each tag written as its type: what a reader of the masked text sees of it. */
const shape = (text: string) => {
    let out = '';
    let at = 0;
    for (const t of parseTags(text)) {
        out += text.slice(at, t.start) + `[${t.kind === 'card' ? 'CARD' : t.kind === 'pending' ? 'PERSON' : t.type}]`;
        at = t.end;
    }
    return out + text.slice(at);
};

test('@lesson an address is the model\'s to read -- one span where it reads one, as written where it reads none', async () => {
    // Boston and MA given as places: no rule reads an address, and the gold set pins what the real model reads of each.
    const place = [['Boston', 'LOCATION'], ['MA', 'LOCATION']] as const;
    for (const text of [`Apt 4B${CRLF}123 O'Brien Street${CRLF}Boston, MA 02108`, 'PO BOX 123\nBOSTON, MA 02108', "Apt 4B\n123\tO'Brien Street\nBoston, MA 02108"]) {
        assert.equal(shape(await masked(text, place)), text.replace(/Boston|BOSTON/u, '[LOCATION]').replace('MA', '[LOCATION]'), JSON.stringify(text));
        assert.equal(shape(await maskedAs(text, [{ surface: text, category: 'address', score: 0.95 }])), '[ADDRESS]', JSON.stringify(text));
    }
});

test('@lesson amounts with a tab and a no-break space, as the one with a space', async () => {
    for (const text of ['Paid USD 1250.50', 'Paid USD\t1250.50', `Paid $${NBSP}1250.50`]) assert.equal(shape(await masked(text)), 'Paid [AMOUNT]', JSON.stringify(text));
});

test('@lesson a named ZIP code and a named postcode are the model\'s; the amount beside them the amount rule\'s', async () => {
    // No rule reads a ZIP code or a postcode after its name: the model reading none here, each stays as written.
    assert.equal(shape(await masked('My ZIP code is 94110 and I paid 45 dollars.')), 'My ZIP code is 94110 and I paid [AMOUNT].');
    assert.equal(shape(await masked('paid in 2025, house number 27, postcode is ec4m 3jy')), 'paid in 2025, house number 27, postcode is ec4m 3jy');
    // Its negative controls: a five-digit number with no ZIP word, a zip file, an order number.
    for (const text of ['We sold 30301 tickets this year.', 'Send me the zip file with the 2024 photos.', 'Order 94110 was shipped on Monday.']) {
        assert.equal(await masked(text), text);
    }
});

test('@lesson "The city is Mobile." and the last of seven cities one per line are the model\'s to read: no place rule, gate of the words of place or propagation of the lists reads them', async () => {
    // The real model gives the word "city" a LOCATION span and Mobile none; no list of words gates a span and no rule reads a place: what
    // the model reads is masked, and what it reads none of stays as written.
    assert.equal(shape(await masked('The city is Mobile.', [['city', 'LOCATION']])), 'The [LOCATION] is Mobile.');
    // Given six of the seven as places and the last not, nothing masks the last as its list's item: the model's to read, in clear where it
    // reads none.
    const six = [['London', 'LOCATION'], ['Paris', 'LOCATION'], ['Leeds', 'LOCATION'], ['Reading', 'LOCATION'], ['Bath', 'LOCATION'], ['Nice', 'LOCATION']] as const;
    for (const list of ['London\nParis\nLeeds\nReading\nBath\nNice\nMobile', 'london\nparis\nleeds\nreading\nbath\nnice\nmobile']) {
        assert.equal(shape(await masked(list, six)), [...Array(6).fill('[LOCATION]'), list.split('\n')[6]].join('\n'), list);
    }
});

test('@lesson the street with no number in a text of apostrophes, and O\'Brien, which the model leaves there, are the model\'s to read', async () => {
    const text = "O'Brien's assistant met D’Souza at McDonald's on St. Mary's Road.";
    // Given D’Souza and McDonald's, and neither O'Brien nor the street, nothing else reads the two: both stay in clear.
    const out = shape(await masked(text, [['D’Souza', 'PERSON'], ["McDonald's", 'ORGANIZATION']]));
    assert.equal(out, "O'Brien's assistant met [PERSON] at [ORGANIZATION] on St. Mary's Road.");
});

test('the permissions: a sentence of words stays as written, and its places in a sentence are masked', async () => {
    const words = 'Reading is useful. A warm bath is nice. Mobile phones are useful.';
    assert.equal(await masked(words), words, 'the real model gave it nothing, and nothing else reads it');
    const places = [['Reading', 'LOCATION'], ['Bath', 'LOCATION'], ['Nice', 'LOCATION'], ['Mobile', 'LOCATION']] as const;
    assert.equal(shape(await masked('Our offices are in Reading, Bath, Nice and Mobile.', places)), 'Our offices are in [LOCATION], [LOCATION], [LOCATION] and [LOCATION].');
});

/** The write, its model reading each value given as its category: an address is the model's to read. */
async function maskedAs(text: string, read: readonly DoubleName[]): Promise<string> {
    const deps = {
        keys: TEST_KEYS, ner: nerDouble({ names: read }), windowPlan: WINDOW_PLAN, rootGeneration: 0,
        findNames: (port: NerPort, t: string, signal: AbortSignal) => detectWindowed(port, t, WINDOW_PLAN, signal),
        random: (n: number) => new Uint8Array(n).fill(7),
    };
    return (await mask(text, deps, new AbortController().signal)).masked;
}

async function maskedWith(text: string, names: ReadonlyArray<readonly [string, NameType]>) {
    const deps = {
        keys: TEST_KEYS, ner: nerDouble({ names: names.map(([surface, type]) => nameOf(surface, type)) }), windowPlan: WINDOW_PLAN, rootGeneration: 0,
        findNames: (port: NerPort, t: string, signal: AbortSignal) => detectWindowed(port, t, WINDOW_PLAN, signal),
        random: (n: number) => new Uint8Array(n).fill(7),
    };
    return mask(text, deps, new AbortController().signal);
}

test('@lesson through mask(): a legal form written out is one company; a suffix alone on a job\'s line is the model\'s reading', async () => {
    // "Halden Limited Liability Company" is one company, as "Halden LLC" is, never halden ltd and liability co: the model's "Halden",
    // which the tags' extension reads the legal form after; no rule reads a company with no model's span.
    for (const names of [[['Halden', 'ORGANIZATION']]] as const) {
        const result = await maskedWith('We paid Halden Limited Liability Company today.', names);
        assert.equal(shape(result.masked), 'We paid [ORGANIZATION] today.', JSON.stringify(names));
        assert.deepEqual(result.identities.map((i) => i.canonical), ['halden llc']);
    }
    // The model's whole span, and the detector's: no piece "by Guarantee" left over as a company of its own.
    const guarantee = await maskedWith('Acme Company Limited by Guarantee signed.', [['Acme Company Limited by Guarantee', 'ORGANIZATION']]);
    assert.equal(shape(guarantee.masked), '[ORGANIZATION] signed.');
    assert.deepEqual(guarantee.identities.map((i) => i.canonical), ['acme clg']);
    // "Jr." alone on a job title's line, where the model gives it as a name: no list of words gates a span, and the model's reading is
    // masked.
    const signature = await maskedWith('Best regards,\nMairi Robertson\nJr. Developer\nLowther Catering', [['Mairi Robertson', 'PERSON'], ['Jr.', 'PERSON']]);
    assert.equal(shape(signature.masked), 'Best regards,\n[PERSON]\n[PERSON] Developer\nLowther Catering');
    // The permission: a suffix that is the name's stays in its tag.
    const named = await maskedWith('John Smith Jr. signed the deed.', [['John Smith', 'PERSON']]);
    assert.equal(shape(named.masked), '[PERSON] signed the deed.');
    assert.deepEqual(named.identities.map((i) => i.canonical), ['john smith jr']);
});

test('@lesson through mask(): a labelled number and its amount', async () => {
    for (const [text, expected] of [['Room 402 USD 75', 'Room 402 [AMOUNT]'], ['Invoice 7781 USD 450 due Friday.', 'Invoice 7781 [AMOUNT] due Friday.']] as const) {
        assert.equal(shape(await masked(text)), expected, JSON.stringify(text));
    }
});

test('@lesson the detectors read the text as gbtag/1 does, so an e-mail and a domain holding a code point 17.0 does not assign keep their spans and ids on a runtime that assigns it', async () => {
    const unassigned = String.fromCodePoint(0x209d);
    for (const [text, expected] of [[`Mail jo${unassigned}hn.smith@example.com today.`, `Mail jo${unassigned}[EMAIL] today.`],
        [`See www.ex${unassigned}ample.co.uk now.`, `See www.ex${unassigned}[DOMAIN] now.`]] as const) {
        const here = await maskedWith(text, []);
        assert.equal(shape(here.masked), expected);
        const later = await onUnicode18(() => maskedWith(text, []));
        assert.equal(later.masked, here.masked, JSON.stringify(text));
    }
});

test('@lesson through mask(): a price in two currencies', async () => {
    for (const [text, names, expected] of [
        ['Double room 120 USD 110 EUR', [], 'Double room [AMOUNT] [AMOUNT]'],
    ] as const) {
        assert.equal(shape(await masked(text, names)), expected, JSON.stringify(text));
    }
});
