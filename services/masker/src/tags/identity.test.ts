// The identity: the commitment over the schema, the class and the canonical, the id its first 8 bytes. The class is in
// the message, so one string under two classes is two identities (a mutation without it is red here); the fine type is
// not, so a name's three types are one identity, and the homonyms across types fold, a declared limit. The message is
// checked against its own definition, computed apart; what it refuses, with what it must take all the same.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createHmac } from 'node:crypto';
import { TIER12_TYPES, type Tier12Type } from '../entities.ts';
import { identify } from './identity.ts';
import { deriveTagKeys } from './keys.ts';
import { canonicalName } from './normalize.ts';
import { TEST_KEYS } from './testing/testKeys.ts';

/** The message as the format writes it, built apart: each part its UTF-8 length, a colon, its bytes. */
function commitmentOf(key: Uint8Array, schema: string, cls: string, canonical: string): string {
    const part = (s: string) => Buffer.concat([Buffer.from(`${Buffer.byteLength(s, 'utf8')}:`), Buffer.from(s, 'utf8')]);
    return createHmac('sha256', key).update(Buffer.concat([part(schema), part(cls), part(canonical)])).digest('hex');
}

test('the commitment is HMAC-SHA256 under K_tag of the schema, the class and the canonical, each length-prefixed', () => {
    for (const [type, cls] of [['PERSON', 'name'], ['EMAIL', 'email'], ['PHONE', 'phone'], ['IDENTIFIER', 'identifier'], ['DOMAIN', 'domain']] as const) {
        const identity = identify(TEST_KEYS, type, 'alice walker');
        assert.equal(identity.class, cls);
        assert.equal(identity.commitment, commitmentOf(TEST_KEYS.tag, 'gbtag/1', cls, 'alice walker'));
    }
});

test('the id is the commitment\'s first 8 bytes, 16 lowercase hex, and the commitment is 64', () => {
    const identity = identify(TEST_KEYS, 'ORGANIZATION', 'acme inc');
    assert.match(identity.commitment, /^[0-9a-f]{64}$/u);
    assert.equal(identity.id, identity.commitment.slice(0, 16));
    assert.equal(identity.id, Buffer.from(identity.commitment, 'hex').subarray(0, 8).toString('hex'));
    assert.deepEqual({ ...identity, commitment: '', id: '' }, { type: 'ORGANIZATION', class: 'name', canonical: 'acme inc', commitment: '', id: '' });
});

test('the class is in the message: one string under two classes is two identities', () => {
    assert.notEqual(identify(TEST_KEYS, 'ORGANIZATION', 'acme').id, identify(TEST_KEYS, 'DOMAIN', 'acme').id);
    assert.notEqual(identify(TEST_KEYS, 'PHONE', '4155550132').id, identify(TEST_KEYS, 'IDENTIFIER', '4155550132').id);
    const ids = new Set(['PERSON', 'EMAIL', 'PHONE', 'IDENTIFIER', 'DOMAIN'].map((t) => identify(TEST_KEYS, t as Tier12Type, 'x1').id));
    assert.equal(ids.size, 5);
});

test('the fine type is not: a name\'s three types are one identity, whatever the NER called it', () => {
    const ids = new Set(['PERSON', 'ORGANIZATION', 'LOCATION'].map((t) => identify(TEST_KEYS, t as Tier12Type, 'jordan').commitment));
    assert.equal(ids.size, 1);
});

test('declared fusion: the homonyms across types are one identity, "Jordan" and "Washington"', () => {
    for (const name of ['Jordan', 'Washington']) {
        const person = identify(TEST_KEYS, 'PERSON', canonicalName(name, 'PERSON'));
        const place = identify(TEST_KEYS, 'LOCATION', canonicalName(name, 'LOCATION'));
        assert.equal(person.id, place.id, name);
        assert.notEqual(person.type, place.type);
    }
});

test('the commitment is keyed: another workspace\'s root gives another one', () => {
    const other = deriveTagKeys(new Uint8Array(32).fill(7));
    assert.notEqual(identify(other, 'PERSON', 'alice walker').commitment, identify(TEST_KEYS, 'PERSON', 'alice walker').commitment);
});

test('refused: a type with no identity, an empty canonical, a lone surrogate', () => {
    for (const type of ['AMOUNT', 'CARD', 'person', 'NAME']) {
        assert.throws(() => identify(TEST_KEYS, type as Tier12Type, 'acme'), TypeError, type);
    }
    assert.throws(() => identify(TEST_KEYS, 'PERSON', ''), RangeError);
    for (const lone of [0xd800, 0xdbff, 0xdc00, 0xdfff]) {
        assert.throws(() => identify(TEST_KEYS, 'PERSON', `a${String.fromCharCode(lone)}b`), RangeError, lone.toString(16));
    }
});

test('taken all the same: one character, a pair of surrogates, every type, a long canonical, a digit', () => {
    assert.equal(identify(TEST_KEYS, 'PERSON', 'x').canonical, 'x');
    const astral = String.fromCodePoint(0x20bb7) + String.fromCodePoint(0x7530);
    assert.equal(identify(TEST_KEYS, 'PERSON', astral).commitment, commitmentOf(TEST_KEYS.tag, 'gbtag/1', 'name', astral));
    for (const type of TIER12_TYPES) assert.equal(identify(TEST_KEYS, type, 'acme').type, type);
    assert.equal(identify(TEST_KEYS, 'IDENTIFIER', 'a'.repeat(1_000)).id.length, 16);
    assert.equal(identify(TEST_KEYS, 'PHONE', '+14155550132').class, 'phone');
});

// @lesson -- red with any canonical in the message but the one the registry keeps: a name of a script that writes no space between words, written
// with a space in a form's cell, minted under the message as it stood, finds no commitment of its own at its erasure (calls/erasure.ts).
test('the commitment is of the canonical as the registry keeps it, a space between two letters of a script that writes none kept in it', () => {
    const spaced = ['\u738b \u6653\u6885', '\u5c71\u7530 \u592a\u90ce', '\ub0a8\uad81 \ubbfc', '\u0e2a\u0e21\u0e0a\u0e32\u0e22 \u0e43\u0e08\u0e14'];
    for (const canonical of spaced) {
        for (const written of [canonical, canonical.replace(' ', '')]) {
            const identity = identify(TEST_KEYS, 'PERSON', written);
            assert.deepEqual([identity.commitment, identity.canonical], [commitmentOf(TEST_KEYS.tag, 'gbtag/1', 'name', written), written], written);
        }
        assert.notEqual(identify(TEST_KEYS, 'PERSON', canonical).id, identify(TEST_KEYS, 'PERSON', canonical.replace(' ', '')).id, `two writings, two identities: ${canonical}`);
    }
});

