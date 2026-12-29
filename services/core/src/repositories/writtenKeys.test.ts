// How a type's rows write their units' key (writtenKeys.ts), as a typed write's first statement reads it: the distinct keys of the type in
// its project, whatever their Space, those that hold an identity's tag row by row, bounded, a probe of the index a key and never a type's
// rows read whole, and whether a bound cut them; and the fields of a type's key whose value the masking writes one way, each with what the
// rows hold of it. Invented values only. Needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { sql } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import { KEY_VALUES_MOST } from '../../../../packages/masker-wire/src/index.ts';
import { recordsOnDocuments } from '../../../../tools/tests/testing/recordDocument.ts';
import { BASE_VOCABULARY, type TypeContract } from '../catalog/typeContract.ts';
import { recordTypes } from '../schema/index.ts';
import { memoriesRead } from './testing/planRows.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { keyOf, writtenKeys, type WrittenKey, type WrittenKeys } from './writtenKeys.ts';

let s: ScratchDatabase;
const [PROJECT, OTHER, WREN, WRITE] = ['prj-written', 'prj-other', 'wren', 'e'.repeat(16)];
const SPACES = ['space-south', 'space-north'] as const;
const tag = (type: string, n: number) => `[${type}_${n.toString(16).padStart(16, '0')}]`;
const [ROSE, LILAC] = [tag('PERSON', 1), tag('ORGANIZATION', 2)];
let last = 0;

before(async () => {
    s = await createScratchDatabase();
    await s.sql.unsafe('ALTER TABLE core.memories SET (autovacuum_enabled = false)');
    await s.sql`INSERT INTO core.users (subject) VALUES (${WREN})`;
    for (const project of [PROJECT, OTHER]) {
        await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${project}, ${WREN}, 'Written')`;
        for (const space of SPACES) await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${project}, ${space}, 'A Space')`;
        for (const space of SPACES) await s.sql`INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by)
            VALUES (${project}, ${nsOf(space)}, 'family', ${space}, ${space === SPACES[0] ? 'e'.repeat(32) : 'f'.repeat(32)}, 'TEST')`;
        await s.db.insert(recordTypes).values(BASE_VOCABULARY.map((t) => ({ ...t, projectId: project })));
    }
});
after(async () => { await s?.drop(); });

/** The write a Space's records name (memories_tier3_ns_fk). */
const nsOf = (space: string) => (space === SPACES[0] ? WRITE : 'f'.repeat(16));

/** Records of a type of a project, one of each key; none of a unit for null. */
async function write(project: string, space: string, type: string, keys: ReadonlyArray<WrittenKey | null>): Promise<void> {
    const [{ type_id: typeId }] = await s.sql<[{ type_id: string }]>`SELECT type_id FROM core.record_types WHERE project_id = ${project} AND type_name = ${type} AND version = 1`;
    await recordsOnDocuments(s.sql, keys.map((key) => {
        const handles = [...new Set(JSON.stringify(key ?? {}).match(/\[[A-Z]+_[0-9a-f]{16}\]/gu) ?? [])].sort();
        return { project_id: project, cluster_id: space, memory_id: (last += 1).toString(16).padStart(32, '0'), owner_kind: 'subject', owner_id: WREN, memory_type: type, type_version: 1,
            type_id: typeId, content: `A record, ${last}.`, extracted_fields: s.sql.json({ name: `A record ${last}` }), tier3_ns: nsOf(space), tags: handles, entity_anchors: handles,
            unit_key: key === null ? null : s.sql.json([type, handles, key] as never) };
    }));
}

const written = async (db: Executor, project: string, type: string, bound?: number): Promise<WrittenKeys> => {
    const [row] = await db.execute<{ written: WrittenKeys }>(sql`SELECT ${writtenKeys('t', bound)} AS written FROM core.record_types t
        WHERE t.project_id = ${project} AND t.type_name = ${type} AND t.version = 1`);
    return row!.written;
};
const namesOf = ({ keys }: WrittenKeys) => keys.map((key) => JSON.stringify(key.name)).sort();
const all = (...names: unknown[]) => names.map((name) => JSON.stringify(name)).sort();

// @lesson -- red with the rows of one Space alone read, another project's or type's read too, or the keys of one form of words told by one row
// alone (writtenKeys.ts): "[PERSON_1]" and "[ORGANIZATION_2]" have one form, and a key the second names is written anew.
test('@lesson the keys a type\'s rows write are its project\'s, in every Space, each once: words, a list, and each tag of a form of words; none of another type, another project or a record of no unit', async () => {
    await write(PROJECT, SPACES[0], 'event', [{ name: 'rose' }, { name: 'rose' }, { name: ROSE }, { name: ROSE }, { name: ['rose', LILAC] }, null]);
    await write(PROJECT, SPACES[1], 'event', [{ name: 'lilac' }, { name: LILAC }, { name: `lamp ${ROSE}` }, { name: `lamp ${LILAC}` }]);
    await write(PROJECT, SPACES[0], 'agreement', [{ object: 'a mill' }]);
    await write(OTHER, SPACES[0], 'event', [{ name: 'fern' }]);
    assert.deepEqual(namesOf(await written(s.db, PROJECT, 'event')), all('rose', ROSE, ['rose', LILAC], 'lilac', LILAC, `lamp ${ROSE}`, `lamp ${LILAC}`));
    assert.deepEqual(await written(s.db, PROJECT, 'agreement'), { keys: [{ object: 'a mill' }], cut: null });
    assert.deepEqual(await written(s.db, PROJECT, 'finding'), { keys: [], cut: null }, 'a type of no record');
});

// @lesson -- red with the walk or the tagged rows read past their bound, or with the type's rows read whole for their keys: a write's first
// statement would read each record of its type.
test('@lesson at most `bound` forms of words are walked and as many tagged rows read; and of a type of many rows under few keys, a row a probe, before and after ANALYZE', async () => {
    const { keys: forms } = await written(s.db, PROJECT, 'event', 2);
    assert.ok(forms.length >= 1 && forms.length <= 6, `three forms of words, the tagged rows of at most three: ${JSON.stringify(forms)}`);
    await write(PROJECT, SPACES[1], 'measurement', Array.from({ length: 12 }, (_, n) => ({ topic: tag('PERSON', 0x100 + n) })));
    assert.equal((await written(s.db, PROJECT, 'measurement', 5)).keys.length, 6, 'one form of words, its rows bounded');
    assert.equal((await written(s.db, PROJECT, 'measurement')).keys.length, 12);
    await write(PROJECT, SPACES[0], 'requirement', Array.from({ length: 3_000 }, (_, n) => ({ topic: n % 2 === 0 ? 'the weir' : 'the lock' })));
    for (const analyzed of [false, true]) {
        if (analyzed) await s.sql`ANALYZE core.memories`;
        const { answer, read } = await memoriesRead(s, (db) => written(db, PROJECT, 'requirement'));
        assert.deepEqual(answer.keys.map((key) => key.topic).sort(), ['the lock', 'the weir']);
        assert.ok(read <= 10, `${read} rows read, analyzed ${analyzed}`);
    }
});

// @lesson -- red with a bound that cuts in silence (writtenKeys.ts), or that says it of rows told to the end: the masking would take a key that a row
// shows for one that none does, and write a second unit of it.
test('@lesson keys that a bound cut say what may be missing: past the forms of words walked, any; past the rows under a tag, those that hold one; and nothing of keys that end at the bound', async () => {
    // Five forms of words, two of them in clear alone, and six rows under a tag; and one form of words, its twelve rows each under a tag.
    for (const [type, bound, cut] of [['event', 4, 'words'], ['event', 5, 'tags'], ['event', 6, null], ['measurement', 11, 'tags'], ['measurement', 12, null], ['measurement', 1, 'tags']] as const) {
        assert.equal((await written(s.db, PROJECT, type, bound)).cut, cut, `${type}, ${bound}`);
    }
});

// @lesson -- red with the word `[]`, which the index reads as a tag's place, met by the walk for the keys under a tag, and nothing said of these: the
// masking would take a key whose tag they hold for a new one. Not an empty list, of which no key under a tag has the form.
test('@lesson a key that writes `[]` to the letter, alone or in a list, where others hold a tag says that some of those may be missing; an empty list says nothing', async () => {
    for (const [type, keys, told, cut] of [
        ['product', [{ name: '[]' }, { name: ROSE }], all('[]'), 'tags'], ['person_role', [{ name: ['[]', 'a mill'] }], all(['[]', 'a mill']), 'tags'],
        ['contact_point', [{ name: [] }, { name: ROSE }], all([], ROSE), null], ['financial_item', [{ name: ROSE }, { name: '[]' }], all('[]', ROSE), null],
    ] as const) {
        await write(PROJECT, SPACES[0], type, keys);
        const read = await written(s.db, PROJECT, type);
        assert.deepEqual([namesOf(read), read.cut], [told, cut], type);
    }
});

// @lesson -- red with a day or a period's words handed as a field the masking writes one way (keyOf): the key holds the days they name, and the
// word would be told as no row writes it; red with the reference left out, by which an occurrence of its own identifier is keyed.
test('@lesson the fields of a key the masking writes one way are its unit\'s and its reference, but a date\'s and the period\'s words; each with its values in the rows, a list\'s item by item, each once', () => {
    const type = {
        typeName: 'visit', unitKey: ['place', 'guests', 'day', 'season'], subject: [['place']], reference: 'ticket', period: { within: 'season' },
        fields: [['place', 'string'], ['guests', 'list'], ['day', 'date'], ['season', 'string'], ['ticket', 'identifier'], ['note', 'string']].map(([name, type]) => ({ name, type, description: 'A field.', required: false })),
    } as unknown as TypeContract;
    const rows = [{ place: 'rose', guests: ['ada', ROSE], day: '2027-01-01', season: '[2027-01-01,2027-04-01)', participants: [ROSE] }, { place: ROSE, guests: [], ticket: 'TK-7' }, { place: 'rose', guests: ['ada'], note: 'kept out' }];
    const told = [{ field: 'place', stored: ['rose', ROSE] }, { field: 'guests', stored: ['ada', ROSE] }, { field: 'ticket', stored: ['TK-7'] }];
    assert.deepEqual(keyOf(type, { keys: rows, cut: null }), told);
    for (const cut of ['tags', 'words'] as const) assert.deepEqual(keyOf(type, { keys: rows, cut }), told.map((key) => ({ ...key, cut })));
    assert.deepEqual(keyOf({ ...type, reference: null, period: null }, { keys: [], cut: null }).map((k) => k.field), ['place', 'guests', 'season'], 'words of no period are words');
});

// @lesson -- red with a field's values cut at their bound told as all of them (writtenKeys.ts, keyOf): a value past it would be written as one that
// no row holds.
test('@lesson a field of a key with more values than are told says that any may be missing, whatever the rows\' own bounds; and its neighbour does not', () => {
    const type = { typeName: 'visit', unitKey: ['place', 'guest'], subject: [['place']], reference: null, period: null,
        fields: ['place', 'guest'].map((name) => ({ name, type: 'string', description: 'A field.', required: false })) } as unknown as TypeContract;
    const berths = (n: number) => Array.from({ length: n }, (_, i) => ({ place: `berth ${i}`, guest: 'ada' }));
    for (const [n, cut, place, guest] of [[KEY_VALUES_MOST, null, undefined, undefined], [KEY_VALUES_MOST + 1, null, 'words', undefined], [KEY_VALUES_MOST + 1, 'tags', 'words', 'tags']] as const) {
        const [berth, by] = keyOf(type, { keys: berths(n), cut });
        assert.deepEqual([berth!.stored.length, berth!.cut, by!.stored, by!.cut], [KEY_VALUES_MOST, place, ['ada'], guest], `${n}, ${cut}`);
    }
});

// @lesson -- red with what a row states and its unit's key leaves out not told (writtenKeys.ts, keyOf): a value that the rows show would be written
// as one that none does, and a filter by it lose them.
test('@lesson a field that some row\'s unit\'s key leaves out, though the row may state it, says that any value may be missing: beside a reference, all but its subject\'s; of a subject of several groups, those of the others', () => {
    const type = { typeName: 'order', unitKey: ['buyer', 'item'], subject: [['buyer']], reference: 'number', period: null,
        fields: ['buyer', 'item', 'number'].map((name) => ({ name, type: 'string', description: 'A field.', required: false })) } as unknown as TypeContract;
    const cuts = (of: TypeContract, ...keys: WrittenKey[]) => Object.fromEntries(keyOf(of, { keys, cut: null }).map(({ field, cut }) => [field, cut]));
    const [whole, alone] = [{ buyer: 'quay', item: 'rose' }, { buyer: 'quay' }];
    assert.deepEqual(cuts(type, whole, alone), { buyer: undefined, item: undefined, number: undefined }, 'no reference: a row of no item states none');
    assert.deepEqual(cuts(type, whole, { buyer: 'quay', number: 'N-1' }), { buyer: undefined, item: 'words', number: undefined });
    assert.deepEqual(cuts({ ...type, reference: null, subject: [['buyer'], ['item']] }, whole, alone), { buyer: undefined, item: 'words' });
});
