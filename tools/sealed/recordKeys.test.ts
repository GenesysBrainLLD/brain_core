// A record's key written one way by every writer of a Space, end to end on the real core, masker, stages and tables, on a model that reads
// a word by what stands beside it: how the type's rows write a key, told to the masking by the write's first statement; the units they
// make; a filter that asks a key in clear; and what a reply says of a key written two ways. Every name and code here is invented. Needs a
// server.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { envelopeProof, generateReplyKey, openReply, type KeyHeld } from '../../packages/client/src/index.ts';
import { toolOperationId, type TypedKey } from '../../packages/masker-wire/src/index.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import type { RecordsReply } from '../../services/core/src/search/tools.ts';
import { alone, beside, modelBeside } from '../../services/masker/src/ner/testing/readBeside.ts';
import { PROJECT, SPACE, sealedWorld, toolTarget, type SealedWorld } from './testing/world.ts';

const WAITS = { timeout: 120_000 };
type Writer = { readonly bearer: string; readonly key: KeyHeld };

const FIELDS = [
    { name: 'slot', type: 'string', description: 'The slot.', required: true }, { name: 'from_day', type: 'date', description: 'The day it is let from.', required: false },
    { name: 'also', type: 'list', description: 'The slots let with it.', required: false }, { name: 'rate', type: 'string', description: 'Its rate.', required: false },
    { name: 'note', type: 'string', description: 'A note on it.', required: false },
];

/** A type of slots keyed by the slot, the day it is let from and those let with it, two apps' keys that write and read the Space, and the stages at work. */
async function slots(t: TestContext) {
    // A code read as a licence where it stands alone, after its field's name or asked by itself, and as nothing in a record; a name read beside its owner's.
    const model = modelBeside([{ surface: 'LB-1042', as: 'driving_licence', where: alone('slot: LB-1042', 'LB-1042') }, { surface: 'Halden', as: 'person', where: beside('Ottoline') },
        { surface: 'Ottoline', as: 'person' }, { surface: 'self', as: 'username' }]);
    const world = await sealedWorld(t, { ner: model });
    const sql = world.h.scratch.sql;
    const [type] = await sql<Array<{ id: string }>>`INSERT INTO core.record_types (project_id, type_name, version, origin, description, fields, unit_key, succession, subject)
        VALUES (${PROJECT}, 'slot_let', 1, 'declared', 'A slot let.', ${sql.json(FIELDS)}, ${sql.json(['slot', 'from_day', 'also'])}, 'each', ${sql.json([['slot']])}) RETURNING type_id AS id`;
    const writer = async () => world.issueKey({ appId: await world.newApp(), spaceIds: [SPACE], readSpaceIds: [SPACE], operations: ['ingest', 'search'] });
    const worker = await world.worker(t);
    const keys: Array<readonly TypedKey[]> = [];
    world.hooks.beforeMask = (request) => { keys.push(request.contract!.key!); return request; };
    let stages = 0;
    /** A write of records, its stages ended: its rows' keys, in the records' order, and what its masking was told of the key. */
    const write = async (by: Writer, records: ReadonlyArray<Readonly<Record<string, unknown>>>) => {
        const reply = await world.ingest(by, '', { typed: { type: { id: type!.id, version: 1 }, records }, publishToSpace: true });
        assert.equal(reply.status, 202, JSON.stringify(reply.body));
        await worker.ended(stages += 3);
        assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
        const rows = await sql<Array<{ key: Record<string, unknown> }>>`SELECT m.unit_key -> 2 AS key FROM core.memories m JOIN core.documents d USING (project_id, document_id)
            WHERE d.source_doc = ${`mem_${reply.memoryId}`} ORDER BY m.passage_ordinal, m.memory_id`;
        return { keys: rows.map((row) => row.key), told: keys.at(-1)! };
    };
    /** The records tool, asked by a writer of the Space. */
    const records = async (by: Writer, where?: Readonly<Record<string, unknown>>): Promise<RecordsReply> => {
        const replyKey = await generateReplyKey();
        const envelope = await world.seal(by.bearer, { type: 'slot_let', spaces: [SPACE], ...(where === undefined ? {} : { where }) }, { operation: 'records', idempotencyKey: undefined, replyKey: replyKey.publicJwk });
        const target = toolTarget('records');
        const proof = await envelopeProof(by.key, envelope, { origin: ORIGIN, target });
        const answer = await world.post({ bearer: by.bearer, envelope, proof, target, idempotencyKey: null });
        assert.equal(answer.status, 200, JSON.stringify(answer.body));
        const reply = await openReply(JSON.stringify(answer.body), { replyKey, operationId: toolOperationId('records'), proof });
        assert.ok(reply.ok, JSON.stringify(reply));
        return (JSON.parse(new TextDecoder().decode(reply.plaintext)) as { readonly data: RecordsReply }).data;
    };
    return { world, model, write, records, one: await writer(), other: await writer(), person: (name: string) => `[PERSON_${world.identityOfName('PERSON', name)}]` };
}
const slotsOf = (rows: ReadonlyArray<{ readonly slot?: unknown }>) => rows.map((row) => row.slot);

// @lesson -- red with the rows' writing of a key not read or not handed to the masking (sealedIngestFacts.ts, writtenKeys; sealedIngestRoute.ts,
// keyOf): each write keys a record by its own reading, and two writers of one Space make two units of one slot.
test('@lesson two writers of a Space key one slot one way, whatever else each record holds: a code its records leave in clear, read alone, from the first; a name from the record that hides it on; a day as written, a list item by item', WAITS, async (t) => {
    const { write, records, one, other, model, person } = await slots(t);
    const code = await write(one, [{ slot: 'LB-1042', rate: '40' }]);
    assert.match(String(code.keys[0]!.slot), /^\[IDENTIFIER_[0-9a-f]{16}\]$/u);
    assert.deepEqual(code.told, [{ field: 'slot', stored: [] }, { field: 'also', stored: [] }], 'the fields of the key but its day, no row yet');
    const asked = model.texts.length;
    const again = await write(other, [{ slot: 'LB-1042', rate: '41', note: 'Paid by Ottoline.' }]);
    assert.deepEqual(again.keys, code.keys, 'another writer\'s');
    assert.deepEqual(again.told[0], { field: 'slot', stored: [code.keys[0]!.slot] });
    assert.ok(!model.texts.slice(asked).includes('slot: LB-1042'), 'not read alone again: the rows tell it');
    // A name no record hides yet stays a word; the record that hides it makes a second unit, and every later one takes its tag.
    const [word, hidden, after] = [await write(one, [{ slot: 'Halden' }]), await write(other, [{ slot: 'Halden', note: 'Asked by Ottoline.' }]), await write(one, [{ slot: 'Halden', rate: '9' }])];
    assert.deepEqual([word, hidden, after].flatMap((w) => slotsOf(w.keys)), ['Halden', person('halden'), person('halden')]);
    // A list item by item, whatever their order, by the rows of its own field; the day as each record writes it.
    const [first, second] = [await write(other, [{ slot: 'Pier 4', from_day: '2027-03-01', also: ['Halden', 'Pier 5'], note: 'Asked by Ottoline.' }]),
        await write(one, [{ slot: 'Pier 4', from_day: '2027-03-01', also: ['Pier 5', 'Halden'] }])];
    assert.deepEqual(first.keys, [{ slot: 'Pier 4', from_day: '2027-03-01', also: ['Pier 5', person('halden')] }]);
    assert.deepEqual(second.keys, first.keys);
    assert.deepEqual(second.told[1], { field: 'also', stored: ['Pier 5', person('halden')] });
    const reply = await records(one);
    assert.deepEqual([reply.returned, reply.complete], [4, true], 'the code\'s unit, the name\'s two and the list\'s');
});

// @lesson -- red with the word `self` hidden in a key as any other (services/masker/src/calls/ingestMask.ts, wordsOf): under one tag, what two
// writers say of themselves is one unit.
test('@lesson what two writers say of themselves, the word self in a key, is two units, whatever the model reads of the word', WAITS, async (t) => {
    const { write, records, one, other } = await slots(t);
    for (const [by, rate] of [[one, '40'], [other, '41'], [one, '42']] as const) assert.deepEqual((await write(by, [{ slot: 'self', rate }])).keys, [{ slot: 'self' }]);
    const reply = await records(one);
    assert.deepEqual([reply.returned, reply.rows.map((row) => row.sources)], [2, [1, 1]], 'a unit a writer');
});

// @lesson -- red with a filter's value masked as a question of it alone (services/masker/src/calls/toolMask.ts): "LB-1042" asked finds it, but
// "Halden" asks a word that the later rows do not hold; with the entries of the rows' keys not written or not read, the same.
test('@lesson a filter that asks a key in clear finds the rows that hold it, as they write it, a list\'s item too; and a reply whose rows write one field of the key two ways says so by its name', WAITS, async (t) => {
    const { write, records, one, other, person } = await slots(t);
    for (const [by, record] of [[one, { slot: 'LB-1042', rate: '40' }], [other, { slot: 'LB-1042', rate: '41', note: 'Paid by Ottoline.' }], [one, { slot: 'Pier 4', also: ['Pier 5'] }],
        [one, { slot: 'Halden' }], [other, { slot: 'Halden', note: 'Asked by Ottoline.' }], [one, { slot: 'Halden', rate: '9' }]] as const) await write(by, [record]);
    const said = (reply: RecordsReply) => reply.rows.map((row) => [(row.unit as { readonly slot: string }).slot, row.sources]);
    const asked = async (where: Readonly<Record<string, unknown>>) => { const reply = await records(other, where); return [said(reply), reply.key_note]; };
    const [[code]] = (await asked({ field: { slot: 'LB-1042' } }))[0] as [[string, number]];
    assert.match(code!, /^\[IDENTIFIER_[0-9a-f]{16}\]$/u, 'both writers\' records, one unit');
    assert.deepEqual(await asked({ field: { slot: 'LB-1042' } }), [[[code, 2]], undefined]);
    assert.deepEqual(await asked({ field: { slot: 'Halden' } }), [[[person('halden'), 2]], undefined], 'the rows that every later record joins');
    assert.deepEqual(await asked({ field: { slot: 'Pier 4' } }), [[['Pier 4', 1]], undefined]);
    assert.deepEqual(await asked({ contains: { also: 'Pier 5' } }), [[['Pier 4', 1]], undefined]);
    const [rows, note] = await asked({});
    assert.equal((rows as unknown[]).length, 4);
    assert.match(String(note), /^in the key, "slot" is a word in some of these rows and a tag in others: one thing may stand in two rows/u);
});
