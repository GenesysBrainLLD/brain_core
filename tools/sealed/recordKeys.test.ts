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
import { beside, modelBeside } from '../../services/masker/src/ner/testing/readBeside.ts';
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
    // A code read as a licence in a note or asked by itself, and as nothing in a key; two names read beside another's.
    const model = modelBeside([{ surface: 'LB-1042', as: 'driving_licence', where: (text) => text === 'LB-1042' || text.includes('note: LB-1042') },
        ...['Halden', 'Marlow'].map((surface) => ({ surface, as: 'person' as const, where: beside('Ottoline') })), { surface: 'Ottoline', as: 'person' }, { surface: 'self', as: 'username' }]);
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
    return { write, records, one: await writer(), other: await writer(), person: (name: string) => `[PERSON_${world.identityOfName('PERSON', name)}]` };
}
const slotsOf = (rows: ReadonlyArray<{ readonly slot?: unknown }>) => rows.map((row) => row.slot);

// @lesson -- red with the rows' writing of a key not read or not handed to the masking (sealedIngestFacts.ts, writtenKeys; sealedIngestRoute.ts,
// keyOf): a record that reads as nothing a name that every row hides makes a second unit of it; red with the rows' tag given to a name that some
// rows show, too: the filters that ask the word lose the record.
test('@lesson two writers of a Space key one slot one way, whatever else each record holds: a name the rows hold under a tag alone, by it; one they show, as each record reads it; a day as written, a list item by item', WAITS, async (t) => {
    const { write, records, one, other, person } = await slots(t);
    const first = await write(one, [{ slot: 'Halden', note: 'Asked by Ottoline.' }]);
    assert.deepEqual(first.told, [{ field: 'slot', stored: [] }, { field: 'also', stored: [] }], 'the fields of the key but its day, no row yet');
    const second = await write(other, [{ slot: 'Halden', rate: '41' }]);
    assert.deepEqual(second.told[0], { field: 'slot', stored: [person('halden')] });
    assert.deepEqual([first, second].flatMap((w) => slotsOf(w.keys)), [person('halden'), person('halden')], 'another writer\'s, of a record that reads it as nothing');
    // A name that a row shows stays as each record reads it: under its tag where one reads it, in clear in the next.
    const shown = [await write(one, [{ slot: 'Marlow' }]), await write(other, [{ slot: 'Marlow', note: 'Asked by Ottoline.' }]), await write(one, [{ slot: 'Marlow', rate: '9' }])];
    assert.deepEqual(shown.flatMap((w) => slotsOf(w.keys)), ['Marlow', person('marlow'), 'Marlow']);
    // A list item by item, whatever their order, by the rows of its own field; the day as each record writes it.
    const lists = [await write(other, [{ slot: 'Pier 4', from_day: '2027-03-01', also: ['Halden', 'Pier 5'], note: 'Asked by Ottoline.' }]),
        await write(one, [{ slot: 'Pier 4', from_day: '2027-03-01', also: ['Pier 5', 'Halden'] }])];
    const key = { slot: 'Pier 4', from_day: '2027-03-01', also: ['Pier 5', person('halden')] };
    assert.deepEqual(lists.map((w) => w.keys), [[key], [key]]);
    assert.deepEqual(lists[1]!.told[1], { field: 'also', stored: key.also });
    const reply = await records(one);
    assert.deepEqual([reply.returned, reply.complete], [4, true], 'the first name\'s unit, the second\'s two and the list\'s');
});

// @lesson -- red with the word `self` hidden in a key as any other (services/masker/src/calls/ingestMask.ts, wordsOf): under one tag, what two
// writers say of themselves is one unit.
test('@lesson what two writers say of themselves, the word self in a key, is two units, whatever the model reads of the word', WAITS, async (t) => {
    const { write, records, one, other } = await slots(t);
    for (const [by, rate] of [[one, '40'], [other, '41'], [one, '42']] as const) assert.deepEqual((await write(by, [{ slot: 'self', rate }])).keys, [{ slot: 'self' }]);
    const reply = await records(one);
    assert.deepEqual([reply.returned, reply.rows.map((row) => row.sources)], [2, [1, 1]], 'a unit a writer');
});

// @lesson -- red with a filter's value masked as a question of it alone (services/masker/src/calls/toolMask.ts): "LB-1042" asks a tag that another
// record's note holds and no slot does, and "Halden" a word that no row shows; with the entries of the rows' keys not written or not read, the same.
test('@lesson a filter that asks a key in clear finds the rows that hold it, as they write it, a list\'s item too; and a reply whose rows write one field of the key two ways says so by its name', WAITS, async (t) => {
    const { write, records, one, other, person } = await slots(t);
    for (const [by, record] of [[one, { slot: 'LB-1042', rate: '40' }], [other, { slot: 'LB-1042', rate: '41', note: 'Paid by Ottoline.' }], [one, { slot: 'Pier 4', also: ['Pier 5'], note: 'LB-1042' }],
        [one, { slot: 'Halden', note: 'Asked by Ottoline.' }], [other, { slot: 'Halden', rate: '9' }], [one, { slot: 'Marlow' }], [other, { slot: 'Marlow', note: 'Asked by Ottoline.' }],
        [other, { slot: 'Marlow', rate: '9' }]] as const) await write(by, [record]);
    const said = (reply: RecordsReply) => reply.rows.map((row) => [(row.unit as { readonly slot: string }).slot, row.sources]);
    const asked = async (where: Readonly<Record<string, unknown>>) => { const reply = await records(other, where); return [said(reply), reply.key_note]; };
    assert.deepEqual(await asked({ field: { slot: 'LB-1042' } }), [[['LB-1042', 2]], undefined], 'the word that both writers\' rows show, whatever tag another record\'s note gives it');
    assert.deepEqual(await asked({ field: { slot: 'Halden' } }), [[[person('halden'), 2]], undefined], 'the tag that its rows hold');
    assert.deepEqual(await asked({ field: { slot: 'Marlow' } }), [[['Marlow', 2]], undefined], 'shown by some and hidden by others: as a question of it alone');
    assert.deepEqual(await asked({ field: { slot: 'Pier 4' } }), [[['Pier 4', 1]], undefined]);
    assert.deepEqual(await asked({ contains: { also: 'Pier 5' } }), [[['Pier 4', 1]], undefined]);
    const [rows, note] = await asked({});
    assert.equal((rows as unknown[]).length, 5);
    assert.equal(note, '"slot": rows whose key reads alike in clear are one thing; the later holds');
});
