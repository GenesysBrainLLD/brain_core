// The strict grammar of the tags: each kind built and parsed back, with its offsets; every form near a tag that is not
// one -- a suffix, a bare counter, a lowercase type, an upper-case id, a counter past six digits or with a leading zero --
// found by nothing; and the builders' refusals, with the values at the edges of the format they must take all the same.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TIER12_TYPES, TIER3_TYPES, cardTag, parseTags, tagAt, tier12Tag, tier3Tag } from './grammar.ts';

const ID = 'c3178abc5bb4c827';
const NS = '051bdf696870ec9e';

test('every kind is built in its one form and parsed back, with where it is', () => {
    const text = `${tier12Tag('PERSON', ID)} paid ${tier3Tag('AMOUNT', NS, 12)} by ${cardTag('1234')} to [PERSON_PENDING_3].`;
    assert.equal(text, `[PERSON_${ID}] paid [AMOUNT_${NS}_12] by [CARD_*1234] to [PERSON_PENDING_3].`);
    const where = (tag: string) => ({ start: text.indexOf(tag), end: text.indexOf(tag) + tag.length });
    assert.deepEqual(parseTags(text), [
        { kind: 'tier12', type: 'PERSON', id: ID, ...where(`[PERSON_${ID}]`) },
        { kind: 'tier3', type: 'AMOUNT', namespace: NS, counter: 12, ...where(`[AMOUNT_${NS}_12]`) },
        { kind: 'card', last4: '1234', ...where('[CARD_*1234]') },
        { kind: 'pending', counter: 3, ...where('[PERSON_PENDING_3]') },
    ]);
    assert.deepEqual(parseTags(text).map((t) => text.slice(t.start, t.end)),
        [`[PERSON_${ID}]`, `[AMOUNT_${NS}_12]`, '[CARD_*1234]', '[PERSON_PENDING_3]']);
});

test('every type of each tier is built and parsed back', () => {
    for (const type of TIER12_TYPES) assert.deepEqual(parseTags(tier12Tag(type, ID)), [{ kind: 'tier12', type, id: ID, start: 0, end: type.length + 19 }]);
    for (const type of TIER3_TYPES) {
        for (const counter of [1, 9, 10, 999_999]) {
            const tag = tier3Tag(type, NS, counter);
            assert.deepEqual(parseTags(tag), [{ kind: 'tier3', type, namespace: NS, counter, start: 0, end: tag.length }]);
        }
    }
});

test('the forms near a tag are not tags: suffixes, bare counters, case, length, leading zeros', () => {
    const near = [
        '[ADDRESS_1:comment]', '[AMOUNT_1]', '[AMOUNT_abcdef_1]', `[PERSON_${ID}:note]`, `[person_${ID}]`,
        `[PERSON_${ID.toUpperCase()}]`, `[PERSON_${ID.slice(1)}]`, `[PERSON_${ID}0]`, `[AMOUNT_${NS}_0]`, `[AMOUNT_${NS}_01]`,
        `[AMOUNT_${NS}_1000000]`, `[AMOUNT_${NS}]`, `[PERSON_${ID}_1]`, '[CARD_*123]', '[CARD_*12345]', '[CARD_1234]',
        '[PERSON_PENDING_0]', '[PERSON_PENDING_1234567]', '[PENDING_1]', `[STRUCTURAL_${ID}]`, `[DOB_${ID}]`, `[EMAIL_${NS}_1]`,
        `[PERSON_${ID}`, `PERSON_${ID}]`, `[ PERSON_${ID}]`, '[CARD_*' + String.fromCodePoint(0x661, 0x662, 0x663, 0x664) + ']',
    ];
    for (const text of near) assert.deepEqual(parseTags(text), [], text);
});

test('a tag is found wherever its bracket is, next to other brackets or text', () => {
    const tag = `[EMAIL_${ID}]`;
    assert.deepEqual(parseTags(`[${tag}]`).map((t) => [t.start, t.end]), [[1, 1 + tag.length]]);
    assert.deepEqual(parseTags(`x${tag}${tag}y`).map((t) => t.start), [1, 1 + tag.length]);
    assert.equal(tagAt(`ab${tag}`, 2)?.kind, 'tier12');
    assert.equal(tagAt(`ab${tag}`, 1), null);
    assert.deepEqual(parseTags('[A_1][B_2][CARD_*1234]').map((t) => t.kind), ['card']);
});

test('the builders refuse what the format does not write', () => {
    assert.throws(() => tier12Tag('AMOUNT' as never, ID), TypeError);
    assert.throws(() => tier12Tag('CARD' as never, ID), TypeError);
    for (const id of [ID.toUpperCase(), ID.slice(1), `${ID}0`, 'g'.repeat(16), '']) assert.throws(() => tier12Tag('PERSON', id), RangeError, id);
    assert.throws(() => tier3Tag('PERSON' as never, NS, 1), TypeError);
    for (const ns of [NS.toUpperCase(), NS.slice(1), `${NS}0`]) assert.throws(() => tier3Tag('AMOUNT', ns, 1), RangeError, ns);
    for (const counter of [0, -1, 1_000_000, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
        assert.throws(() => tier3Tag('AMOUNT', NS, counter), RangeError, String(counter));
    }
    for (const last4 of ['123', '12345', 'abcd', '12 4', String.fromCodePoint(0x661, 0x662, 0x663, 0x664)]) {
        assert.throws(() => cardTag(last4), RangeError, last4);
    }
});

test('the builders take the edges of the format: counter 1 and 999,999, an id of zeros, a card of zeros', () => {
    assert.equal(tier3Tag('DOB', '0000000000000000', 1), '[DOB_0000000000000000_1]');
    assert.equal(tier3Tag('ADDRESS', 'ffffffffffffffff', 999_999), '[ADDRESS_ffffffffffffffff_999999]');
    assert.equal(tier12Tag('DOMAIN', '0000000000000000'), '[DOMAIN_0000000000000000]');
    assert.equal(cardTag('0000'), '[CARD_*0000]');
    assert.equal(parseTags('[PERSON_PENDING_999999]')[0]?.kind, 'pending');
});
