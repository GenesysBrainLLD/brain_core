// A release's line holds what the wire's admission of a release names (packages/masker-wire, isReleaseAdmitAnswer): a destination's name of
// RELEASE_DESTINATION, and one to RELEASED_TAGS_MOST tags, each once, each a name's of the three types that have one. The schema writes
// its CHECKs from copies of its own, since the DDL's emission reads no module out of this directory (tools/ddl/escapes.ts): the copies are
// held equal here, as projectIdColumns.test.ts holds a project's id, and the DDL's CHECKs to the copies. A line's tag may also be the
// placeholder a person's erasure writes in her tags' place, which no release's admission names.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { REDACTED, TIER12_TYPES, cardTag, tier12Tag, tier3Tag } from '../../../../packages/gbtag/src/index.ts';
import { RELEASE_DESTINATION, RELEASED_TAGS_MOST, isReleaseAdmitAnswer } from '../../../../packages/masker-wire/src/index.ts';
import { NAME_TYPES, REDACTED_PLACEHOLDER } from './columns.ts';
import { RELEASE_AUDIT_TAG, RELEASE_DESTINATION_FORMAT, RELEASE_TAGS_MOST } from './release-audits.ts';

const DDL = readFileSync(join(import.meta.dirname, '..', '..', 'db', 'ddl.sql'), 'utf8');
const HEX = '0123456789abcdef';

/** A release's admission of `tags` toward `destination`, every other member as the wire admits it. */
const admission = (tags: readonly string[], destination = 'eu-model') => ({ tags, marks: tags.map(() => [0]), unused: 0, destination, retentionDays: 30 });

/** Whether a line's CHECK admits `tag` as an element: its pattern, as JavaScript reads it, and its length in the grammar's range. */
function admitted(tag: string): boolean {
    const [min, max] = RELEASE_AUDIT_TAG.lengths.slice(1, -1).split(',').map(Number) as [number, number];
    return new RegExp(RELEASE_AUDIT_TAG.pattern, 'u').test(tag) && tag.length >= min && tag.length <= max;
}

test('a destination\'s name is the wire\'s grammar, and release_audits_destination_chk is written from it', () => {
    assert.equal(RELEASE_DESTINATION_FORMAT, RELEASE_DESTINATION.source);
    assert.equal(RELEASE_DESTINATION.flags, '', 'no flag: the CHECK\'s regular expression reads it as JavaScript does');
    assert.ok(DDL.includes(`CONSTRAINT "release_audits_destination_chk" CHECK (destination ~ '${RELEASE_DESTINATION_FORMAT}')`));
    for (const name of ['m', 'eu-model', 'a.b_c-9', `m${'x'.repeat(63)}`]) assert.equal(isReleaseAdmitAnswer(admission([tier12Tag('PERSON', HEX)], name)), true, name);
    for (const name of ['', '9model', 'EU-model', 'eu model', `m${'x'.repeat(64)}`, 'm\n']) assert.equal(isReleaseAdmitAnswer(admission([tier12Tag('PERSON', HEX)], name)), false, name);
});

test('a line\'s tags are what a release\'s admission names -- one to its most, each once, a name\'s of the three types -- or the placeholder an erasure writes, and the DDL\'s CHECK is written from them', () => {
    assert.equal(RELEASE_TAGS_MOST, RELEASED_TAGS_MOST);
    assert.ok(DDL.includes(`CHECK (pg_catalog.cardinality(tags) BETWEEN 1 AND ${RELEASE_TAGS_MOST} AND core.all_distinct(tags) AND core.all_match(tags, `
        + `'${RELEASE_AUDIT_TAG.pattern}', '${RELEASE_AUDIT_TAG.lengths}'::int4range))`));
    // A tag of each type gbtag mints: the line admits it where a release's admission does, the types that have a name.
    for (const type of TIER12_TYPES) assert.equal(admitted(tier12Tag(type, HEX)), isReleaseAdmitAnswer(admission([tier12Tag(type, HEX)])), type);
    assert.deepEqual(TIER12_TYPES.filter((type) => admitted(tier12Tag(type, HEX))), [...NAME_TYPES]);
    for (const other of [tier3Tag('AMOUNT', HEX, 1), cardTag('1234'), '[PERSON_PENDING_1]', `[PERSON_${HEX.toUpperCase()}]`, `[PERSON_${HEX.slice(1)}]`,
        `[PERSON_${HEX}0]`, `PERSON_${HEX}`, `${tier12Tag('PERSON', HEX)} `, '', '[REDACTED_]']) {
        assert.deepEqual([admitted(other), isReleaseAdmitAnswer(admission([other]))], [false, false], other);
    }
    // The placeholder, the schema's copy of gbtag's: a line's, never an admission's; the range from its length to the longest tag's.
    assert.equal(REDACTED_PLACEHOLDER, REDACTED);
    assert.deepEqual([admitted(REDACTED), isReleaseAdmitAnswer(admission([REDACTED]))], [true, false]);
    assert.equal(RELEASE_AUDIT_TAG.lengths, `[${REDACTED.length},${Math.max(...NAME_TYPES.map((type) => tier12Tag(type as Parameters<typeof tier12Tag>[0], HEX).length))}]`);
    // The most: the admission's, its tags each once.
    const tags = Array.from({ length: RELEASE_TAGS_MOST + 1 }, (_, n) => tier12Tag('PERSON', n.toString(16).padStart(16, '0')));
    assert.deepEqual([isReleaseAdmitAnswer(admission(tags.slice(0, -1))), isReleaseAdmitAnswer(admission(tags)), isReleaseAdmitAnswer(admission([tags[0]!, tags[0]!]))], [true, false, false]);
});
