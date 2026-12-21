// The handles the stores of the ingest by document hold for an erasure to find a row by: the identities a row names, the erasure
// keys of the names it holds in clear, the keys of those names' pieces, and the attribution of its Tier 3 values. Their grammars are
// written where the DDL's emission reads their text (columns.ts, and services/core/db/value_subjects_ok.sql, which the emitter copies),
// beside the grammars they copy: gbtag/1's (packages/gbtag/src/grammar.ts), which mints the tags, and the partial-name lookup key's
// (services/core/src/ingest/contract.ts, MENTION_LOOKUP_KEY), whose shape the erasure key and the piece's key take. So the copies are
// held equal here: a type gbtag adds, or a key's shape changed on one side, is red here before a row of the masker's is refused by a
// store, or a row of another shape admitted.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import {
    REDACTED, TIER12_TYPES, TIER3_TYPES, VOCABULARY_ENTRY_LENGTH, cardTag, isVocabularyEntry, isVocabularyId, parseTags, tier12Tag, tier3Tag,
} from '../../../../packages/gbtag/src/index.ts';
import { MAX_ENTITY_ANCHORS, MAX_TEXT_ENTRIES } from '../../../../packages/masker-wire/src/index.ts';
import { UNIT_MOST_ENTRIES, UNIT_MOST_IDS, VOCABULARY_ENTRY } from './clear-vocabulary.ts';
import { MENTION_LOOKUP_KEY } from '../ingest/contract.ts';
import { RESERVED_MEMORY_ID } from '../../../../packages/masker-wire/src/completion.ts';
import {
    ERASURE_KEY, FACT_ID, IDENTITY_ID, IDENTITY_TAG, IDENTITY_TAG_ANYWHERE, NAME_TAG, PIECE_KEY, REDACTED_PLACEHOLDER, TIER3_TAG, erasableLength, erasableOctets,
    type ElementGrammar,
} from './columns.ts';

/** A grammar's pattern as JavaScript reads it: the patterns here use no construct the two engines read differently. */
const matches = (grammar: ElementGrammar, value: string) => new RegExp(grammar.pattern, 'u').test(value);
/** The bounds of a grammar's lengths, `[min,max]`. */
const bounds = (grammar: ElementGrammar) => grammar.lengths.slice(1, -1).split(',').map(Number) as [number, number];
const within = (grammar: ElementGrammar, value: string) => {
    const [min, max] = bounds(grammar);
    return value.length >= min && value.length <= max;
};
const HEX = '0123456789abcdef';

test('an identity\'s tag is a Tier 1 or 2 tag of gbtag/1, of every type gbtag mints, and nothing else gbtag writes', () => {
    const types = /^\^\\\[\(([A-Z|]+)\)_/.exec(IDENTITY_TAG.pattern)?.[1]?.split('|');
    assert.deepEqual(types, [...TIER12_TYPES]);
    for (const type of TIER12_TYPES) {
        const tag = tier12Tag(type, HEX);
        assert.ok(matches(IDENTITY_TAG, tag) && within(IDENTITY_TAG, tag), tag);
    }
    // The lengths are the shortest and the longest type's, so that the bound neither refuses a tag nor admits a longer string.
    const lengths = TIER12_TYPES.map((type) => tier12Tag(type, HEX).length);
    assert.deepEqual(bounds(IDENTITY_TAG), [Math.min(...lengths), Math.max(...lengths)]);
    for (const other of [tier3Tag('AMOUNT', HEX, 1), tier3Tag('DOB', HEX, 999999), cardTag('1234'), REDACTED, '[PERSON_PENDING_1]',
        `[PERSON_${HEX.toUpperCase()}]`, `[PERSON_${HEX.slice(1)}]`, `[PERSON_${HEX}0]`, `PERSON_${HEX}`, `${tier12Tag('PERSON', HEX)} `]) {
        assert.ok(!matches(IDENTITY_TAG, other), other);
    }
});

test('an identity\'s tag anywhere in a text, the pattern core.tags_hold is handed, is the identity\'s grammar without its anchors, finds what gbtag/1 parses, and is the one pattern every CHECK passes', () => {
    // A row's tags hold every identity its texts name, read by this pattern, written from IDENTITY_TAG, never a second copy of the types.
    assert.equal(`^${IDENTITY_TAG_ANYWHERE}$`, IDENTITY_TAG.pattern);
    const anywhere = (text: string) => [...text.matchAll(new RegExp(IDENTITY_TAG_ANYWHERE, 'gu'))].map((m) => m[0]);
    const parsed = (text: string) => parseTags(text).filter((tag) => tag.kind === 'tier12').map((tag) => text.slice(tag.start, tag.end));
    const tags = TIER12_TYPES.map((type) => tier12Tag(type, HEX));
    for (const text of [
        tags.join(''), tags.join(' and '), `x${tags[0]}y`, `[${tags[1]}]`, `${tier3Tag('AMOUNT', HEX, 1)}${tags[2]}${cardTag('1234')}`, `${REDACTED}${tags[3]}`,
        '[PERSON_PENDING_1]', `[PERSON_${HEX.toUpperCase()}]`, `[PERSON_${HEX.slice(1)}]`, JSON.stringify({ [tags[4]!]: [tags[5]] }), '',
    ]) {
        assert.deepEqual(anywhere(text), parsed(text), JSON.stringify(text));
    }
    // The four CHECKs of the stores and the thread that call the function, each with the pattern, as the DDL holds them.
    const ddl = readFileSync(join(import.meta.dirname, '../../db/ddl.sql'), 'utf8');
    const passed = [...ddl.matchAll(/CONSTRAINT "(\w+)" CHECK \(.*core\.tags_hold\(tags, ARRAY\[[^\]]*\], '([^']*)'\)/g)].map((m) => [m[1], m[2]]);
    assert.deepEqual(passed.sort(), [['conversation_messages_tags_hold_chk', IDENTITY_TAG_ANYWHERE], ['documents_tags_hold_chk', IDENTITY_TAG_ANYWHERE],
        ['memories_tags_hold_chk', IDENTITY_TAG_ANYWHERE], ['passages_tags_hold_chk', IDENTITY_TAG_ANYWHERE]]);
});

// A passage's personal tags (core.passages.personal_tags), the values the masker marked a person's: a type gbtag adds to Tier 3, or a
// counter's bound moved, is red here before a store refuses a mark the masker wrote.
test('a value\'s tag a passage lists as a person\'s is a Tier 3 tag of gbtag/1, of every type and counter it mints, and nothing else gbtag writes', () => {
    const types = /^\^\\\[\(([A-Z|]+)\)_/.exec(TIER3_TAG.pattern)?.[1]?.split('|');
    assert.deepEqual(types, [...TIER3_TYPES]);
    const minted = TIER3_TYPES.flatMap((type) => [1, 999_999].map((counter) => tier3Tag(type, HEX, counter)));
    for (const tag of minted) assert.ok(matches(TIER3_TAG, tag) && within(TIER3_TAG, tag), tag);
    assert.deepEqual(bounds(TIER3_TAG), [Math.min(...minted.map((t) => t.length)), Math.max(...minted.map((t) => t.length))]);
    for (const other of [tier12Tag('PERSON', HEX), cardTag('1234'), REDACTED, `[AMOUNT_${HEX}_0]`, `[AMOUNT_${HEX}_1000000]`, `[DOB_${HEX.slice(1)}_1]`,
        `[DOB_${HEX.toUpperCase()}_1]`, `${tier3Tag('DOB', HEX, 1)} `]) {
        assert.ok(!(matches(TIER3_TAG, other) && within(TIER3_TAG, other)), other);
    }
    for (const tag of minted) assert.deepEqual(parseTags(tag).map((t) => [t.kind, t.start, t.end]), [['tier3', 0, tag.length]], tag);
});

test('a name\'s tag, the long form of a pair a document writes as one, is an identity\'s tag of the three types that have a name', () => {
    // A person, an organization, a place: a type gbtag adds, or one taken out of the three, is red here before a store refuses a form.
    const types = /^\^\\\[\(([A-Z|]+)\)_/.exec(NAME_TAG.pattern)?.[1]?.split('|');
    assert.deepEqual(types, ['PERSON', 'ORGANIZATION', 'LOCATION']);
    for (const type of TIER12_TYPES) {
        const tag = tier12Tag(type, HEX);
        assert.equal(matches(NAME_TAG, tag) && within(NAME_TAG, tag), types?.includes(type), tag);
        assert.ok(matches(IDENTITY_TAG, tag), tag);
    }
    const lengths = TIER12_TYPES.filter((type) => types?.includes(type)).map((type) => tier12Tag(type, HEX).length);
    assert.deepEqual(bounds(NAME_TAG), [Math.min(...lengths), Math.max(...lengths)]);
});

test('the erasure key and the piece\'s key have the lookup key\'s shape, each a prefix of its own, so that no two kinds of key meet', () => {
    const lookup = /^\^([a-z0-9]+_)\[a-f0-9\]\{64\}\$$/.exec(MENTION_LOOKUP_KEY.source);
    assert.ok(lookup, MENTION_LOOKUP_KEY.source);
    const prefixes = [lookup[1]];
    for (const grammar of [ERASURE_KEY, PIECE_KEY]) {
        const prefix = /^\^([a-z0-9]+_)\[a-f0-9\]\+\$$/.exec(grammar.pattern)?.[1];
        assert.ok(prefix !== undefined, grammar.pattern);
        // The pattern takes any length of hex and the bound fixes it: the prefix and 64 hex, the lookup key's.
        assert.deepEqual(bounds(grammar), [prefix.length + 64, prefix.length + 64]);
        prefixes.push(prefix);
    }
    assert.deepEqual(prefixes, ['ml1_', 'ek1_', 'ec1_']);
    assert.equal(new Set(prefixes).size, 3);
    const key = (prefix: string) => `${prefix}${'a'.repeat(64)}`;
    for (const [grammar, own] of [[ERASURE_KEY, 'ek1_'], [PIECE_KEY, 'ec1_']] as const) {
        for (const prefix of prefixes) assert.equal(matches(grammar, key(prefix)) && within(grammar, key(prefix)), prefix === own, `${own} and ${prefix}`);
        for (const wrong of [`${own}${'a'.repeat(63)}`, `${own}${'a'.repeat(65)}`, `${own}${'A'.repeat(64)}`, `${own.toUpperCase()}${'a'.repeat(64)}`]) {
            assert.ok(!(matches(grammar, wrong) && within(grammar, wrong)), wrong);
        }
    }
});

test('the attribution\'s value is a Tier 3 tag of gbtag/1, of every type, and its subject a person\'s tag or the erasure key of one in clear', () => {
    const sql = readFileSync(join(import.meta.dirname, '../../db/value_subjects_ok.sql'), 'utf8');
    const valuePattern = /value_tag !~ '([^']+)'/.exec(sql)?.[1];
    const subjectPattern = /subject #>> '\{\}' !~ '([^']+)'/.exec(sql)?.[1];
    assert.ok(valuePattern !== undefined && subjectPattern !== undefined, 'the function holds its two patterns');
    assert.deepEqual(/^\^\\\[\(([A-Z|]+)\)_/.exec(valuePattern)?.[1]?.split('|'), [...TIER3_TYPES]);
    const value = new RegExp(valuePattern, 'u');
    for (const type of TIER3_TYPES) for (const counter of [1, 999999]) assert.ok(value.test(tier3Tag(type, HEX, counter)), `${type} ${counter}`);
    for (const other of [tier12Tag('PERSON', HEX), cardTag('1234'), REDACTED, `[AMOUNT_${HEX}_0]`, `[AMOUNT_${HEX}_1000000]`]) {
        assert.ok(!value.test(other), other);
    }
    // A subject: the person's tag, by the identities' grammar, or the erasure key, by its own.
    const subject = new RegExp(subjectPattern, 'u');
    const person = tier12Tag('PERSON', HEX);
    const clear = `ek1_${'c'.repeat(64)}`;
    assert.ok(subject.test(person) && matches(IDENTITY_TAG, person));
    assert.ok(subject.test(clear) && matches(ERASURE_KEY, clear) && within(ERASURE_KEY, clear));
    for (const type of TIER12_TYPES.filter((t) => t !== 'PERSON')) assert.ok(!subject.test(tier12Tag(type, HEX)), type);
    for (const other of [`ec1_${'c'.repeat(64)}`, `ml1_${'c'.repeat(64)}`, `ek1_${'c'.repeat(63)}`, tier3Tag('DOB', HEX, 1), 'Avery Quill']) {
        assert.ok(!subject.test(other), other);
    }
});

// A passage's lookup pair as core.mention_lookup_ok reads it: its key the contract's lookup key, its anchor a person's tag of gbtag/1.
test('a lookup pair\'s key is the contract\'s lookup key, and its anchor a person\'s tag of gbtag/1 and no other identity\'s', () => {
    const sql = readFileSync(join(import.meta.dirname, '../../db/mention_lookup_ok.sql'), 'utf8');
    const keyPattern = /pair ->> 'key' !~ '([^']+)'/.exec(sql)?.[1];
    const anchorPattern = /pair ->> 'anchor' !~ '([^']+)'/.exec(sql)?.[1];
    assert.ok(keyPattern !== undefined && anchorPattern !== undefined, 'the function holds its two patterns');
    assert.equal(keyPattern, MENTION_LOOKUP_KEY.source);
    const anchor = new RegExp(anchorPattern, 'u');
    assert.ok(anchor.test(tier12Tag('PERSON', HEX)));
    for (const type of TIER12_TYPES.filter((t) => t !== 'PERSON')) assert.ok(!anchor.test(tier12Tag(type, HEX)), type);
    for (const other of [REDACTED, `ml1_${'c'.repeat(64)}`, tier3Tag('DOB', HEX, 1), `[PERSON_${HEX.slice(1)}]`]) assert.ok(!anchor.test(other), other);
});

// @lesson -- every bound on a text an erasure rewrites counts the placeholder as one character (columns.ts, erasableLength), so that a
// label at its bound, 200 characters, holding a name of two, is still erased, though [REDACTED] in its place is eight characters longer;
// and the schema's copy of the placeholder is gbtag/1's.
test('the placeholder the schema\'s measure counts as one is gbtag/1\'s, and no two of it overlap, so that each written is counted', () => {
    assert.equal(REDACTED_PLACEHOLDER, REDACTED);
    // No part of it that is also its beginning: replace() counts every one written, side by side or not.
    for (let n = 1; n < REDACTED.length; n += 1) assert.notEqual(REDACTED.slice(-n), REDACTED.slice(0, n), `${n} characters`);
    // The measure as the DDL writes it: the placeholder, quoted, replaced by one character, in the column it is given.
    assert.equal(erasableLength('label'), `pg_catalog.char_length(pg_catalog.replace(label, '${REDACTED}', '_'))`);
    assert.equal(erasableOctets('key::text'), `pg_catalog.octet_length(pg_catalog.replace(key::text, '${REDACTED}', '_'))`);
});

// @lesson -- a unit's entries written to a grammar of their own here, beside gbtag's: an entry gbtag admits that the store refused would
// fail a stage at its commit, and one the store admitted that gbtag refuses would reach a question's summary the masker refuses whole.
test('@lesson a unit\'s entry is gbtag\'s vocabulary entry and its id a Tier 1 or 2 tag\'s id, one length each; a unit\'s bounds are what one text holds and a write names', () => {
    const entries = ['1AAAAAAAAAAAAAAAAAAAA', '3zzzzzzzzzzzzzzzzzzz-', '2abcdefghij_klmnop9Q8'];
    const wrong = ['0AAAAAAAAAAAAAAAAAAAA', '4AAAAAAAAAAAAAAAAAAAA', '1AAAAAAAAAAAAAAAAAAA', '1AAAAAAAAAAAAAAAAAAAAA', '1AAAAAAAAAAAAAAAAAAA=', '1AAAAAAAAAAAAAAAAAAA/', HEX];
    for (const e of entries) assert.ok(isVocabularyEntry(e) && matches(VOCABULARY_ENTRY, e) && within(VOCABULARY_ENTRY, e), e);
    for (const e of wrong) assert.equal(matches(VOCABULARY_ENTRY, e) && within(VOCABULARY_ENTRY, e), isVocabularyEntry(e), e);
    assert.deepEqual(bounds(VOCABULARY_ENTRY), [VOCABULARY_ENTRY_LENGTH, VOCABULARY_ENTRY_LENGTH]);
    for (const id of [HEX, 'f'.repeat(16)]) assert.ok(isVocabularyId(id) && matches(IDENTITY_ID, id) && within(IDENTITY_ID, id), id);
    for (const id of [HEX.toUpperCase(), HEX.slice(1), `${HEX}0`]) assert.ok(!isVocabularyId(id) && !(matches(IDENTITY_ID, id) && within(IDENTITY_ID, id)), id);
    assert.deepEqual([UNIT_MOST_ENTRIES, UNIT_MOST_IDS], [MAX_TEXT_ENTRIES, MAX_ENTITY_ANCHORS]);
    // The counts' value: an entry or an id, by the one pattern their CHECK writes.
    const value = /CHECK \(value ~ '([^']+)'\)/.exec(readFileSync(join(import.meta.dirname, '..', '..', 'db', 'ddl.sql'), 'utf8'))?.[1];
    assert.ok(value !== undefined, 'the counts\' CHECK in the DDL');
    for (const v of [...entries, ...wrong, HEX, HEX.toUpperCase()]) assert.equal(new RegExp(value).test(v), isVocabularyEntry(v) || isVocabularyId(v), v);
});

// @lesson -- a fact's id written to a grammar of its own here, beside the masker's: an id it mints that the store refused would fail a turn's
// write, and one the store admitted that it never mints would name no fact a deletion takes.
test('@lesson a fact\'s id an answer names among its sources is the reserved memory id the masker and the core mint, and nothing else', () => {
    for (const id of [`8${HEX}${HEX.slice(1)}`, 'f'.repeat(32), `9${'0'.repeat(31)}`]) assert.ok(RESERVED_MEMORY_ID.test(id) && matches(FACT_ID, id) && within(FACT_ID, id), id);
    for (const id of [`7${'0'.repeat(31)}`, `8${HEX}${HEX}`, `8${HEX.slice(1)}`, `8${HEX.toUpperCase()}${HEX.slice(1)}`, `doc_${HEX}${HEX}`]) {
        assert.equal(matches(FACT_ID, id) && within(FACT_ID, id), RESERVED_MEMORY_ID.test(id), id);
    }
});
