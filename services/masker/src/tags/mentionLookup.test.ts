// The ml1_ pairs: ml1_ and HMAC-SHA256 under K_lookup of the component and its word, the first word and the last of the
// canonical once its English titles and generational suffixes are left out, a single word both; a component under 3
// characters, or none, the key of none of its own identity, so that every name has two pairs; for every identity of the
// class `name`, whatever its type, none for the other classes; each naming its id.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import type { Tier12Type } from '../entities.ts';
import { identify } from './identity.ts';
import { mentionLookupPairs } from './mentionLookup.ts';
import { canonicalName } from './normalize.ts';
import { TEST_KEYS } from './testing/testKeys.ts';

const keyOf = (component: string, word: string) =>
    `ml1_${createHmac('sha256', TEST_KEYS.lookup).update(`PERSON|${component}|${word}`, 'utf8').digest('hex')}`;
const noneOf = (component: string, id: string) => `ml1_${createHmac('sha256', TEST_KEYS.lookup).update(`NONE|${component}|${id}`, 'utf8').digest('hex')}`;

/** The components of a canonical's pairs, as [component, word] read back through the keys computed apart, `none` for none's. */
function components(canonical: string, type: Tier12Type = 'PERSON'): string[] {
    const identity = identify(TEST_KEYS, type, canonical);
    const pairs = mentionLookupPairs(TEST_KEYS, identity);
    for (const pair of pairs) {
        assert.equal(pair.id, identity.id);
        assert.equal(pair.version, 1);
        assert.match(pair.key, /^ml1_[0-9a-f]{64}$/u);
    }
    return pairs.map((p) => {
        if (p.key === noneOf(p.component, identity.id)) return `${p.component}:none`;
        const word = canonical.split(' ').find((w) => keyOf(p.component, w) === p.key);
        assert.ok(word !== undefined, `the key of ${p.component} is one of the canonical's words`);
        return `${p.component}:${word}`;
    });
}

test('the key is ml1_ and the HMAC under K_lookup of PERSON, the component and the word', () => {
    const identity = identify(TEST_KEYS, 'PERSON', 'alice walker');
    assert.deepEqual(mentionLookupPairs(TEST_KEYS, identity), [
        { key: keyOf('first', 'alice'), id: identity.id, component: 'first', version: 1 },
        { key: keyOf('surname', 'walker'), id: identity.id, component: 'surname', version: 1 },
    ]);
});

test('the first word and the last; a single word is both', () => {
    assert.deepEqual(components('james robert smith'), ['first:james', 'surname:smith']);
    assert.deepEqual(components('mary de luca'), ['first:mary', 'surname:luca']);
    assert.deepEqual(components('madonna'), ['first:madonna', 'surname:madonna']);
});

test('the English titles are left out, so a titled surname or given name is a single word', () => {
    for (const title of ['mr', 'mrs', 'ms', 'miss', 'mx', 'dr', 'prof', 'sir', 'dame']) {
        assert.deepEqual(components(`${title} walker`), ['first:walker', 'surname:walker'], title);
    }
    assert.deepEqual(components('prof dr walker'), ['first:walker', 'surname:walker']);
    assert.deepEqual(components(canonicalName('Mrs. J. Walker', 'PERSON')), ['first:none', 'surname:walker']);
    assert.deepEqual(components(canonicalName('Dame Judi Dench', 'PERSON')), ['first:judi', 'surname:dench']);
});

test('the generational suffixes are left out, so "John Smith Jr." keeps its surname', () => {
    for (const suffix of ['jr', 'sr', 'ii', 'iii', 'iv']) {
        assert.deepEqual(components(`john smith ${suffix}`), ['first:john', 'surname:smith'], suffix);
    }
    assert.deepEqual(components(canonicalName('Dr. Smith Jr.', 'PERSON')), ['first:smith', 'surname:smith']);
});

test('@lesson a component under 3 characters, counted in code points, takes none\'s key: every name two pairs, whatever its words\' lengths', () => {
    // @lesson -- red with a short component left out: a passage's pairs would count a person's name's short words for the core.
    assert.deepEqual(components('al smith'), ['first:none', 'surname:smith']);
    assert.deepEqual(components('jo li'), ['first:none', 'surname:none']);
    assert.deepEqual(components('ann lee'), ['first:ann', 'surname:lee']);
    const twoAstral = String.fromCodePoint(0x20bb7) + String.fromCodePoint(0x20bb8);
    assert.equal(twoAstral.length, 4);
    assert.deepEqual(components(twoAstral), ['first:none', 'surname:none']);
    const threeAstral = twoAstral + String.fromCodePoint(0x20bb9);
    assert.deepEqual(components(threeAstral), [`first:${threeAstral}`, `surname:${threeAstral}`]);
});

test('a canonical that is only a title or a suffix takes none\'s two keys', () => {
    for (const canonical of ['mrs', 'dr prof', 'jr', 'mr iii']) assert.deepEqual(components(canonical), ['first:none', 'surname:none'], canonical);
});

test('@lesson none\'s key is its own identity\'s: two names of one short given name share no key of it, and no word\'s key is one', () => {
    // @lesson -- red with one key for every short component: the persons the core reads together by a shared key would hold every short name.
    const [jo, al] = [identify(TEST_KEYS, 'PERSON', 'jo smith'), identify(TEST_KEYS, 'PERSON', 'jo brown')].map((i) => mentionLookupPairs(TEST_KEYS, i)[0]!);
    assert.notEqual(jo!.key, al!.key);
    const pairs = mentionLookupPairs(TEST_KEYS, identify(TEST_KEYS, 'PERSON', 'jo li'));
    for (const word of ['jo', 'li', pairs[0]!.id, `|${pairs[0]!.id}`]) assert.ok(pairs.every((p) => p.key !== keyOf(p.component, word)), word);
});

test('every identity of the class name has its pairs, whatever its type; the other classes have none', () => {
    assert.deepEqual(components('alice walker', 'ORGANIZATION'), ['first:alice', 'surname:walker']);
    assert.deepEqual(components('acme inc', 'ORGANIZATION'), ['first:acme', 'surname:inc']);
    assert.deepEqual(components('alice walker', 'LOCATION'), ['first:alice', 'surname:walker']);
    for (const type of ['EMAIL', 'PHONE', 'IDENTIFIER', 'DOMAIN'] as const) {
        assert.deepEqual(mentionLookupPairs(TEST_KEYS, identify(TEST_KEYS, type, 'alice walker')), [], type);
    }
});

test('a key is the word\'s, not the identity\'s: two people who share a given name share its key, under their own ids', () => {
    const [alice] = mentionLookupPairs(TEST_KEYS, identify(TEST_KEYS, 'PERSON', 'alice walker'));
    const [other] = mentionLookupPairs(TEST_KEYS, identify(TEST_KEYS, 'PERSON', 'alice smith'));
    assert.equal(alice.key, other.key);
    assert.notEqual(alice.id, other.id);
    const surname = mentionLookupPairs(TEST_KEYS, identify(TEST_KEYS, 'PERSON', 'walker'))[1];
    assert.equal(surname.key, keyOf('surname', 'walker'));
});
