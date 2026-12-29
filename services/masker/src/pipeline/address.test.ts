// An address's gap, read as the fold reads each of its code points (pipeline/address.ts, addressGap), on the resolution with the model's
// readings given: the spans shown as [MASK:type], a schematic of where the tags stand.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TAG_TYPE, type Reading } from '../categories.ts';
import { detectAll } from '../detectors/index.ts';
import type { NerSpan } from '../ner/port.ts';
import { knownRests } from './address.ts';
import { Occupancy } from './occupancy.ts';
import { resolveSpans } from './spans.ts';

const reading = (text: string, surface: string, category: Reading): NerSpan => {
    const start = text.indexOf(surface);
    assert.ok(start >= 0, surface);
    return { start, end: start + surface.length, type: TAG_TYPE[category], category, score: 0.99 };
};

/** The text with each final span written as [MASK:type]. */
function masked(text: string, given: ReadonlyArray<readonly [string, Reading]>): string {
    const { spans } = resolveSpans(text, detectAll(text), given.map(([surface, category]) => reading(text, surface, category)));
    let at = 0;
    let out = '';
    for (const s of spans) {
        out += `${text.slice(at, s.start)}[MASK:${s.type}]`;
        at = s.end;
    }
    return out + text.slice(at);
}

const c = (point: number) => String.fromCodePoint(point);
const STREET_AND_POSTCODE: ReadonlyArray<readonly [string, Reading]> = [['12 Quen Road', 'street'], ['84512', 'postcode']];

test('a street and a postcode with a code of two capitals between them, parted by commas, are one address masked whole', () => {
    assert.equal(masked('12 Quen Road, ZX, 84512', STREET_AND_POSTCODE), '[MASK:ADDRESS]');
});

test('@lesson a full-width comma between an address\'s parts is the comma NFKC writes: the street, the code of capitals between and the postcode are one address, masked whole', () => {
    assert.equal(masked(`12 Quen Road${c(0xff0c)} ZX${c(0xff0c)} 84512`, STREET_AND_POSTCODE), '[MASK:ADDRESS]',
        'a full-width comma read as written parts the street from the postcode, and leaves the code between them, no part, in clear');
    // A small comma is NFKC's comma too; an ideographic comma, which NFKC keeps, parts the two as any other mark does.
    assert.equal(masked(`12 Quen Road${c(0xfe50)} ZX${c(0xfe50)} 84512`, STREET_AND_POSTCODE), '[MASK:ADDRESS]');
    const ideographic = c(0x3001);
    assert.equal(masked(`12 Quen Road${ideographic} ZX${ideographic} 84512`, STREET_AND_POSTCODE), `[MASK:ADDRESS]${ideographic} ZX${ideographic} [MASK:ADDRESS]`);
});

test('@lesson an address\'s gap is read as written as well as on the fold: a capitals\' code written in ligatures of capitals joins the street and the postcode as its capitals do', () => {
    // U+01C4 twice is two capitals as written and four on the fold, past the code's three: read as written, it is a code of capitals' gap.
    assert.equal(masked(`12 Quen Road, ${c(0x1c4)}${c(0x1c4)}, 84512`, STREET_AND_POSTCODE), '[MASK:ADDRESS]');
    assert.equal(masked('12 Quen Road, DZ, 84512', STREET_AND_POSTCODE), '[MASK:ADDRESS]', 'the control, in ASCII capitals');
});

test('@lesson the number of an address read whole is looked for wherever it stands beside a part, but in no word of a contract: a record\'s place in its header', () => {
    const text = 'unit_14 14\nat: 14 Quen Road\nmoved to 14, York';
    const at = text.indexOf('14 Quen Road');
    const parts = [{ start: at, end: at + 12, category: 'address' as const, score: 0.9 }, { start: at + 3, end: at + 12, category: 'street' as const, score: 0.9 }];
    const found = (words?: Occupancy) => knownRests(text, parts, words).map((p) => p.start);
    const moved = text.lastIndexOf('14');
    assert.deepEqual(found(), [5, 8, at, moved], 'the control: a text no contract wrote');
    const words = new Occupancy(text.length);
    words.add({ start: 0, end: at });
    assert.deepEqual(found(words), [at, moved]);
});
