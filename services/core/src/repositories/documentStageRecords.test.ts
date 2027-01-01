// What a version's third stage writes of its records (stageThree.ts; records.ts, recordVectorText), on the stages' world
// (testing/stageWorld.ts), each stage run by its runner, its ports doubles: a record a row of core.memories of its type's version;
// its vector the port's answer for its statement and its fields, read in the order its row holds them; the records' extraction off for the
// project, its tables' coverage written all the same, so that what is lost is read off the version itself; a record's vector its stored text's,
// retyped by the registry before it is embedded; a record's type the version its records were extracted under; and a stage's types
// created within its writer's bound, each naming its writer.
//
// Every value is invented. Needs a server, as the other suites here (testing/scratchDatabase.ts).

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { REDACTED } from '../../../../packages/gbtag/src/index.ts';
import { inClientForm } from '../../../../packages/masker-wire/src/index.ts';
import { BASE_VOCABULARY, TYPES_A_WRITER_CREATES, type TypeContract } from '../catalog/typeContract.ts';
import { EMBEDDING_SPACE_STAMP } from '../embedding/space.ts';
import { BRIEF_CALLER } from '../ingest/document/brief.ts';
import { MAX_RECORDS, RECORDS_CALLER, recordVectorText } from '../ingest/document/records.ts';
import { SCHEMA_CALLER } from '../ingest/document/schemaStep.ts';
import { runStageThree } from '../ingest/document/stageThree.ts';
import { passagesAsked } from '../ingest/document/testing/doubles.ts';
import { EMBEDDING_DIMENSIONS } from '../schema/columns.ts';
import { recordTypes } from '../schema/index.ts';
import { StageTransaction, type StageJob } from './documentStages.ts';
import { eraseDocument, erasePerson } from './storeErasure.ts';
import { held } from './testing/held.ts';
import { readCountedRecords, readUnitHistory } from './storeReads.ts';
import { commitmentOf, enqueueIngestJob } from './testing/maskedJob.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import {
    AT, WAITS, derivedMasker, embedder, laterDoubles, laterPorts, lockWaits, markOf, reachedBy, receive, stageJob, stageWorld, throughStages, vectorOf, type LaterDoubles,
    type Received,
} from './testing/stageWorld.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

/** The persons and the firm the documents name, by their tags: the model double names the persons a call's prompt shows. */
const HER = `[PERSON_${'c1'.repeat(8)}]`;
const HIM = `[PERSON_${'d2'.repeat(8)}]`;
const FIRM = `[ORGANIZATION_${'e3'.repeat(8)}]`;
const PERSONS = [HER, HIM];

/** A document of one page, masked: two passages and a table of two lines, one of figures. */
const MINUTES = `TEST Minutes of the meeting, which ${HER} chaired.\n\nTEST ${HIM} kept the record.\n\nItem | Amount\nRent | 1200`;

/** The document's records: their key, statement and fields as the row stores them, and their vector. */
async function recordsOf(written: Received) {
    return (await s.sql<Array<{ cluster_id: string; memory_id: string; content: string; fields: string; embedding: string | null }>>`
        SELECT m.cluster_id, m.memory_id, m.content, m.extracted_fields::text AS fields, v.embedding::text AS embedding
        FROM core.memories m LEFT JOIN core.record_vectors v USING (project_id, cluster_id, memory_id) WHERE m.document_id = ${written.documentId}
        ORDER BY m.memory_id`).map((r) => ({
        clusterId: r.cluster_id, memoryId: r.memory_id, statement: r.content, fields: r.fields,
        vector: r.embedding === null ? null : JSON.parse(r.embedding) as number[],
    }));
}

/** Stage 3 of a version received and through its stages 1 and 2 on `doubles`, its vectors' port a double of its own: its outcome, and what that port was asked. */
async function stageThree(w: Awaited<ReturnType<typeof stageWorld>>, written: Received, doubles: LaterDoubles, beforeIt: () => Promise<void> = async () => {}) {
    const three = await throughStages(s, w, written, 3, doubles);
    await beforeIt();
    const vectors = embedder();
    const outcome = await runStageThree(laterPorts(w, s.db, { ...doubles, embed: vectors }), three);
    return { outcome, asked: vectors.asked };
}

// The model double's record of the minutes, of the base vocabulary's event: its statement, and its fields `name` and `date`, the others
// null and left out of its text. Its text is written out here, never by the stage's function: the statement, then `date` and `name`,
// jsonb's order, names of one length by their bytes. @lesson -- red with the vectors asked of the statement alone (stageThree.ts;
// records.ts, vectorText).
test('a third stage\'s record: its vector the vectors\' port\'s answer for its statement and its fields, the very text the port was asked', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: MINUTES });
    const { outcome, asked } = await stageThree(w, written, laterDoubles(PERSONS));
    assert.deepEqual(outcome, { kind: 'committed', written: 1 });
    const [record] = await recordsOf(written);
    const statement = `TEST The meeting ${HER} and ${HIM} attended, by the call 1.`;
    assert.equal(record!.statement, statement, 'the control: the record as the model double wrote it');
    const text = `${statement}\ndate: 2024-03-01\nname: TEST meeting 1`;
    assert.deepEqual(asked, [[text]], 'the records\' one call of the vectors\' port: its statement, then its fields, a line each');
    assert.deepEqual(record!.vector, vectorOf(text), 'its vector the port\'s answer for that text');
});

/** A lease's type, as an agent declares one: its landlord, an entity, and its tenants, a list; no unit, no period, no personal value. */
const LEASE = {
    typeName: 'lease', version: 1, origin: 'declared', standard: null, description: 'TEST A lease of a property, by its landlord to its tenants.',
    fields: [{ name: 'landlord', type: 'entity', description: 'TEST Who lets the property.' }, { name: 'tenants', type: 'list', description: 'TEST Who rent it.' }],
    unitKey: [], personalValues: [], period: null,
} as const;

/** The model double, its schema step choosing the lease's type and its records written of it: the firm lets to her and him, the tenants first. */
function leaseModel(base: LaterDoubles): LaterDoubles {
    const inner = base.model.model;
    return {
        ...base,
        model: {
            ...base.model,
            model: {
                async completeJson(call: Parameters<typeof inner.completeJson>[0]) {
                    const answer = await inner.completeJson(call);
                    if (call.caller.startsWith(SCHEMA_CALLER)) return { use: [LEASE.typeName], create: [] };
                    if (!call.caller.startsWith(RECORDS_CALLER)) return answer;
                    const { records } = answer as { records: Array<Record<string, unknown>> };
                    return { ...(answer as object), records: records.map((record) => ({ ...record, type: LEASE.typeName, fields: { tenants: [HER, HIM], landlord: FIRM } })) };
                },
            },
        },
    };
}

// A lease's record, its fields `tenants` and `landlord`: the stage holds them in its masked texts' order, `landlord` first, and the row
// stores them in jsonb's, the shorter name first. @lesson -- red with a record's text taking its fields in the order the object gives them
// (records.ts, recordVectorText, its sort by jsonb's order taken out).
test('the text a third stage embeds of a record is its statement and its fields in the order its row holds them, which is another than the stage\'s', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: `TEST ${FIRM} let the flat to ${HER} and ${HIM} for three years.` });
    const { outcome, asked } = await stageThree(w, written, leaseModel(laterDoubles([...PERSONS, FIRM])), async () => {
        await s.db.insert(recordTypes).values({ ...LEASE, projectId: w.projectId, fields: LEASE.fields.map((f) => ({ ...f, required: false })), unitKey: [], personalValues: [],
            succession: 'each', subject: [] });
    });
    assert.deepEqual(outcome, { kind: 'committed', written: 1 });
    const [record] = await recordsOf(written);
    assert.deepEqual(Object.keys(JSON.parse(record!.fields) as object), ['tenants', 'landlord'], 'the control: the row holds the fields in jsonb\'s order, not in their names\' code points');
    assert.equal(asked.length, 1, 'the records\' one call of the vectors\' port');
    const fields = JSON.parse(record!.fields) as { tenants: string[]; landlord: string };
    assert.deepEqual(asked[0], [`${record!.statement}\ntenants: ${fields.tenants.join(', ')}\nlandlord: ${fields.landlord}`]);
});

// The project's switch of the records' extraction off before the version's third stage: the stage asks no model -- no schema step, no
// records -- and asks the vectors' port nothing, writes no record and saves no derived write, and commits, its row at stage 3 with its
// records' mark and its table's coverage, every line counted, the one of figures among them, none recorded, and its residue every section
// unread. @lesson -- red with the switch ignored (stageThree.ts, `source.recordExtraction`): the schema step and the records asked, and a
// record written, where none is asserted.
test('the records\' extraction off for the project: the third stage asks no model, writes no record, and commits its table\'s coverage, every line unrecorded, and its residue, every section unread', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: MINUTES });
    const doubles = laterDoubles(PERSONS);
    const masked = { brief: 0 };
    const { outcome, asked } = await stageThree(w, written, doubles, async () => {
        masked.brief = doubles.masker.namespaces.length;
        await s.sql`UPDATE core.projects SET record_extraction = false WHERE project_id = ${w.projectId}`;
    });
    assert.deepEqual(outcome, { kind: 'committed', written: 0, unread: UNREAD });
    assert.deepEqual([doubles.model.callsOf(SCHEMA_CALLER), doubles.model.callsOf(RECORDS_CALLER)], [0, 0], 'no schema step, no records asked');
    assert.deepEqual([asked, doubles.masker.namespaces.length], [[], masked.brief], 'no vector asked, nothing masked');
    assert.deepEqual(await recordsOf(written), [], 'no record');
    const [row] = await s.sql<Array<{ stage: number; records_mark: string | null; coverage: unknown; records_residue: unknown }>>`SELECT stage, records_mark, coverage,
        records_residue FROM core.documents WHERE document_id = ${written.documentId}`;
    assert.deepEqual([row!.stage, row!.records_mark, row!.coverage], [3, '0', { 1: { lines: 2, numbered: 1, recorded: 0 } }], 'its table\'s two lines, one of figures, none recorded');
    assert.deepEqual(row!.records_residue, { sections: 1, unread: 1, saturated: 0, beyondBound: 0, refused: 0, tooLong: 0, dropped: 0, typesAtBound: 0, typesRefused: {} },
        'its one section unread, no type refused: no schema step');
});

/** What a third stage tells of a version of one section none of whose text it read, no call having failed. */
const UNREAD = { sections: 1, unread: 1, inPart: 0, failure: null };

/** A name a profile left in clear, which the page shows so and derived.mask keeps, and the keys it hands back for a text that keeps it. */
const KEPT = 'TEST Velmira Norquell';
const KEPT_KEYS = { erasureKeys: [`ek1_${'1'.repeat(64)}`], pieceKeys: [`ec1_${'2'.repeat(64)}`] };

/** A note's later stages: its brief and one of its two records keep her name in clear, the other names no one. */
function namedNote(base: LaterDoubles): LaterDoubles {
    const event = (name: string, statement: string) => ({
        type: 'event', fields: { name, date: '2024-03-01', end_date: null, location: null, participants: null, outcome: null }, participants: [], statement,
        evidence: '', passage: 1, event: { from: null, to: null, label: null }, attribution: [],
    });
    const answer = (caller: string): unknown => {
        if (caller.startsWith(BRIEF_CALLER)) return { title: 'TEST Note', kind: 'note', summary: `${KEPT} TEST signed the note.`, parties: [], defined_terms: [], sections: ['TEST Note'], period: null, attribution: [] };
        if (caller.startsWith(SCHEMA_CALLER)) return { use: ['event'], create: [] };
        if (caller.startsWith(RECORDS_CALLER)) return { records: [event('TEST signing', `${KEPT} TEST signed the note.`), event('TEST filing', 'TEST The note was filed.')], passages: [] };
        throw new Error(`the model double has no answer for ${caller}`);
    };
    return { ...base, masker: derivedMasker({ keys: { [KEPT]: KEPT_KEYS } }), model: { ...base.model, model: { completeJson: async (call) => answer(call.caller) } } };
}

// @lesson -- red with the keys derived.mask hands back dropped (derivedWrite.ts, the port's results): the brief and the record keep her
// name with no key, and her erasure by her keys finds neither; red with every row given the section's keys: the record that names no one
// holds hers too, and goes with her erasure, its only subject.
test('an erasure by her keys reaches the brief and the record that keep her name in clear, derived.mask having handed back its keys; a record naming no one is left as it was', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: `${KEPT} TEST signed the note.` });
    const { outcome } = await stageThree(w, written, namedNote(laterDoubles([])));
    assert.deepEqual(outcome, { kind: 'committed', written: 2 });
    const rows = async () => ({
        brief: (await s.sql<Array<{ summary: string; erasure_keys: string[]; piece_keys: string[] }>>`SELECT brief->>'summary' AS summary, erasure_keys, piece_keys
            FROM core.documents WHERE document_id = ${written.documentId}`)[0]!,
        records: (await s.sql<Array<{ memory_id: string; content: string; erasure_keys: string[]; piece_keys: string[] }>>`SELECT memory_id, content, erasure_keys, piece_keys
            FROM core.memories WHERE document_id = ${written.documentId} ORDER BY content`).map((r) => ({ ...r })),
    });
    const before = await rows();
    assert.deepEqual([before.brief.summary.includes(KEPT), before.brief.erasure_keys, before.brief.piece_keys], [true, KEPT_KEYS.erasureKeys, KEPT_KEYS.pieceKeys],
        'the brief keeps her name, with its keys');
    const signed = before.records.find((r) => r.content.includes(KEPT));
    const filed = before.records.find((r) => !r.content.includes(KEPT));
    assert.deepEqual([signed?.erasure_keys, signed?.piece_keys], [KEPT_KEYS.erasureKeys, KEPT_KEYS.pieceKeys], 'the record that keeps her name, with its keys');
    assert.deepEqual([filed?.content, filed?.erasure_keys, filed?.piece_keys], ['TEST The note was filed.', [], []], 'the record that names no one, with none');
    const erased = await erasePerson(s.db, { projectId: w.projectId, tags: [], ...KEPT_KEYS },
        async (texts) => texts.map(({ text }) => ({ text: text.replaceAll(KEPT, REDACTED), pieceKeys: [], entries: [] })));
    assert.deepEqual([erased.rewritten.documents, erased.deleted.records], [1, 1], 'the brief rewritten, and the record of which she is the only subject gone');
    const after = await rows();
    assert.ok(!after.brief.summary.includes(KEPT) && after.brief.erasure_keys.length === 0, `the brief keeps no name of hers: ${after.brief.summary}`);
    assert.deepEqual(after.records, [filed], 'the record that names no one, as it was');
});

/** A note's later stages whose schema step proposes one type, its description keeping her name in clear: derived.mask keys it where `keyed`. */
function proposingNote(base: LaterDoubles, keyed: boolean): LaterDoubles {
    const proposal = {
        name: 'test_neutral_note', standard: null, description: `TEST A note signed by ${KEPT}.`, fields: [{ name: 'note', type: 'string', description: 'TEST The note.' }],
        succession: 'each', subject: [], unit_key: [], reference: null, personal_values: [], period: null,
    };
    const answer = (caller: string): unknown => {
        if (caller.startsWith(BRIEF_CALLER)) return { title: 'TEST Note', kind: 'note', summary: 'TEST A note was signed.', parties: [], defined_terms: [], sections: ['TEST Note'], period: null, attribution: [] };
        if (caller.startsWith(SCHEMA_CALLER)) return { use: [], create: [proposal] };
        if (caller.startsWith(RECORDS_CALLER)) return { records: [], passages: [] };
        throw new Error(`the model double has no answer for ${caller}`);
    };
    return { ...base, masker: derivedMasker(keyed ? { keys: { [KEPT]: KEPT_KEYS } } : {}), model: { ...base.model, model: { completeJson: async (call) => answer(call.caller) } } };
}

// @lesson -- red with the prose's keys not read (schemaStep.ts, description_clear): the type is created, its description holding her
// name in the catalog that every reader of the project reads.
test('a proposed type whose description keeps her name in clear, which derived.mask keys, is never written to the catalog; unkeyed, the same type is', WAITS, async () => {
    const created: number[] = [];
    for (const keyed of [true, false]) {
        const w = await stageWorld(s);
        const written = await receive(s, w, { content: `${KEPT} TEST signed the note.` });
        const doubles = proposingNote(laterDoubles([]), keyed);
        const three = await throughStages(s, w, written, 3, doubles);
        assert.deepEqual(await runStageThree({ ...laterPorts(w, s.db, doubles) }, three), { kind: 'committed', written: 0, ...(keyed ? { unread: UNREAD } : {}) });
        const rows = await s.sql<Array<{ description: string }>>`SELECT description FROM core.record_types WHERE project_id = ${w.projectId} AND type_name = 'test_neutral_note'`;
        created.push(rows.length);
        if (!keyed) assert.ok(rows[0]?.description.includes(KEPT), 'the control: unkeyed, the type is created, the name in clear with it');
    }
    assert.deepEqual(created, [0, 1], 'keyed, no such type in the catalog; unkeyed, the type');
});

/** A row's type of thirty fields of five hundred characters outside the BMP each: every field within its bound, the thirty past the masker's. */
const WIDE_ROW = {
    name: 'test_wide_row', standard: null, description: 'TEST A row of a wide table of figures.', succession: 'each', subject: [], unit_key: [], reference: null, personal_values: [], period: null,
    fields: Array.from({ length: 30 }, (_, i) => ({ name: `column_${i + 1}`, type: 'string', description: String.fromCodePoint(0x1d4b3).repeat(500) })),
};
/** The same row's type of two fields, well within the masker's bounds. */
const NARROW_ROW = { ...WIDE_ROW, name: 'test_narrow_row', fields: [1, 2].map((n) => ({ name: `column_${n}`, type: 'string', description: `TEST The figure ${n}.` })) };

/** The model of a third stage whose schema step proposes `row` alone, uses no type, and whose records are one of `row`, each field written. */
function proposingRow(row: typeof WIDE_ROW) {
    const calls: string[] = [];
    return {
        callsOf: (caller: string) => calls.filter((one) => one.startsWith(caller)).length,
        model: {
            async completeJson(call: Parameters<LaterDoubles['model']['model']['completeJson']>[0]): Promise<unknown> {
                calls.push(call.caller);
                if (call.caller.startsWith(SCHEMA_CALLER)) return { use: [], create: [row] };
                if (!call.caller.startsWith(RECORDS_CALLER)) throw new Error(`the model double has no answer for ${call.caller}`);
                return {
                    records: [{
                        type: row.name, fields: Object.fromEntries(row.fields.map((f) => [f.name, `TEST the ${f.name}`])), participants: [],
                        statement: 'TEST A row of figures was read.', evidence: '', passage: 1, event: { from: null, to: null, label: null }, attribution: [],
                    }],
                    passages: [],
                };
            },
        },
    };
}

// The schema step's one proposal is past the masker's bounds, refused too_long: no type is left to read the version's section with, and its
// row says so -- the section unread, the refusal counted by why --, no record asked of the model. The same row's type within the bounds is
// created, and the section read. @lesson -- red with the residue blind to the schema step (stageThree.ts, residueOf and the sections left
// unread with no type): the row said nothing unread and nothing refused, as for a document of no facts.
test('a schema step that refuses its only proposal leaves the version\'s sections unread, counted on its row with the refusal by why; a proposal kept reads them', WAITS, async () => {
    const run = async (row: typeof WIDE_ROW) => {
        const w = await stageWorld(s);
        const written = await receive(s, w, { content: 'TEST The figures of the wide table were read in March.' });
        const doubles = laterDoubles([]);
        const three = await throughStages(s, w, written, 3, doubles);
        const rows = proposingRow(row);
        const outcome = await runStageThree({ ...laterPorts(w, s.db, doubles), model: rows.model }, three);
        const [document] = await s.sql<Array<{ residue: unknown }>>`SELECT records_residue AS residue FROM core.documents WHERE document_id = ${written.documentId}`;
        const types = await s.sql`SELECT 1 FROM core.record_types WHERE project_id = ${w.projectId} AND type_name = ${row.name}`;
        return { outcome, residue: document!.residue, created: types.length, asked: rows.callsOf(RECORDS_CALLER) };
    };
    const read = { sections: 1, unread: 0, saturated: 0, beyondBound: 0, refused: 0, tooLong: 0, dropped: 0, typesAtBound: 0, typesRefused: {} };
    assert.deepEqual(await run(WIDE_ROW), { outcome: { kind: 'committed', written: 0, unread: UNREAD }, residue: { ...read, unread: 1, typesRefused: { too_long: 1 } }, created: 0, asked: 0 });
    assert.deepEqual(await run(NARROW_ROW), { outcome: { kind: 'committed', written: 1 }, residue: read, created: 1, asked: 1 }, 'the control: a proposal kept reads the section');
});

// @lesson -- red with a value's subjects the first personal field's (records.ts, byTypeOf): the amount two fields give to two persons
// is the first's alone, and her erasure takes it from the second, who keeps the record; the amount one list field gives both stays.
test('a value two personal fields give to two persons keeps the second after the first\'s erasure, as one list field of both owners does', WAITS, async () => {
    const [first, second] = [`[PERSON_${'1'.repeat(16)}]`, `[PERSON_${'2'.repeat(16)}]`];
    // The page's write's own namespace, which the amount's tag names: a value of a write the core sent as the records' source.
    const namespace = 'ab'.repeat(8);
    const amount = `[AMOUNT_${namespace}_1]`;
    const content = `TEST ${first} and ${second} share a benefit of ${amount}.`;
    const type = {
        typeName: 'test_shared_value', version: 1, origin: 'declared', standard: null, description: 'TEST A value two persons share.', fields: [
            { name: 'first', type: 'entity', description: 'TEST The first owner.' }, { name: 'second', type: 'entity', description: 'TEST The second owner.' },
            { name: 'owners', type: 'list', description: 'TEST Both owners.' }, { name: 'first_amount', type: 'amount', description: 'TEST The first owner\'s value.' },
            { name: 'second_amount', type: 'amount', description: 'TEST The second owner\'s value.' },
        ],
    } as const;
    const cases = [
        ['one list field of both owners', [{ field: 'first_amount', person: 'owners' }]],
        ['two fields, an owner each', [{ field: 'first_amount', person: 'first' }, { field: 'second_amount', person: 'second' }]],
    ] as const;
    for (const [what, personalValues] of cases) {
        const w = await stageWorld(s);
        const memoryId = inClientForm(randomBytes(16).toString('hex'));
        const jobId = `job_${randomBytes(16).toString('hex')}`;
        await enqueueIngestJob(s.db, {
            jobId, projectId: w.projectId, clusterId: w.clusterId, memoryId, subject: w.writer, projectIncarnationId: w.incarnation, sealed: { namespace },
            idempotencyKeyDigest: randomBytes(32).toString('hex'), requestFingerprint: randomBytes(32).toString('hex'),
            request: { source: { type: 'text', content, memoryId, entityAnchors: [first, second], epoch: 0 } },
        }, AT);
        const [page] = await s.sql<Array<{ document_id: string; document_version: number }>>`SELECT document_id, document_version FROM core.ingest_jobs WHERE job_id = ${jobId}`;
        const written: Received = { jobId, memoryId, documentId: page!.document_id, version: page!.document_version };
        await s.db.insert(recordTypes).values({ ...type, projectId: w.projectId, fields: type.fields.map((f) => ({ ...f, required: false })), unitKey: [],
            personalValues: [...personalValues], period: null, succession: 'each', subject: [] });
        const base = laterDoubles([first, second]);
        const inner = base.model.model;
        const attribution = [{ value: amount, subjects: [first, second] }];
        const doubles: LaterDoubles = { ...base, model: { ...base.model, model: { async completeJson(call) {
            if (call.caller.startsWith(SCHEMA_CALLER)) return { use: [type.typeName], create: [] };
            if (!call.caller.startsWith(RECORDS_CALLER)) return inner.completeJson(call);
            return { records: [{ type: type.typeName, fields: { first, second, owners: [first, second], first_amount: amount, second_amount: amount }, participants: [],
                statement: content, evidence: content, passage: 1, event: { from: null, to: null, label: null }, attribution }], passages: [{ passage: 1, attribution }] };
        } } } };
        assert.deepEqual((await stageThree(w, written, doubles)).outcome, { kind: 'committed', written: 1 }, what);
        const [held] = await s.sql<Array<{ value_subjects: unknown }>>`SELECT value_subjects FROM core.memories WHERE document_id = ${written.documentId}`;
        assert.deepEqual(held?.value_subjects, { [amount]: [first, second] }, `${what}: the amount both persons'`);
        await erasePerson(s.db, { projectId: w.projectId, tags: [first], erasureKeys: [], pieceKeys: [] }, async () => { throw new Error('TEST no name in clear to rewrite'); });
        const left = await s.sql<Array<{ value_subjects: unknown; fields: string }>>`SELECT value_subjects, extracted_fields::text AS fields FROM core.memories
            WHERE document_id = ${written.documentId}`;
        assert.equal(left.length, 1, `${what}: the second person keeps the record`);
        assert.ok(left[0]!.fields.includes(amount), `${what}: the amount kept for the second person: ${left[0]!.fields}`);
        assert.deepEqual(left[0]!.value_subjects, { [amount]: [second] }, `${what}: the amount the second person's alone`);
    }
});

// Her identity, as the route claimed it at the receipt a person, its type then corrected in the registry -- an organization -- before
// the third stage; the masker's answer for the records' section proposes her a person, as it masked her. The claim's verdict is the
// registry's, and the record stores her retyped: its vector is that stored text's, asked of the port after the retyping, never the text
// the masker answered. @lesson -- red with the vectors asked before the claim's verdict retyped the records (stageThree.ts): the port
// reads her as `[PERSON_…]` where the record stores `[ORGANIZATION_…]`.
test('a record\'s vector is its stored text\'s: an identity the masker proposes under another type than the registry holds is retyped before the record\'s text is embedded', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: MINUTES });
    const id = 'c1'.repeat(8);
    const AS_A_FIRM = `[ORGANIZATION_${id}]`;
    const base = laterDoubles(PERSONS);
    const doubles: LaterDoubles = {
        ...base,
        masker: { ...base.masker, async derivedMask(request: Parameters<typeof base.masker.derivedMask>[0]) {
            const answer = await base.masker.derivedMask(request);
            // The records' write proposes her as the masker masked her: a person.
            return request.call.startsWith(RECORDS_CALLER) ? { ...answer, identities: [{ id, class: 'name', type: 'PERSON', commitment: commitmentOf(id), partsOnly: false }] } : answer;
        } },
    };
    const { outcome, asked } = await stageThree(w, written, doubles, async () => {
        const corrected = await s.sql`UPDATE core.entity_identity SET entity_type = 'ORGANIZATION' WHERE project_id = ${w.projectId} AND entity_id = ${id} RETURNING 1`;
        assert.equal(corrected.length, 1, 'her identity, the route\'s, corrected');
    });
    assert.equal(outcome.kind, 'committed');
    const [record] = await recordsOf(written);
    // The controls: the model wrote her, and the record stores her retyped.
    assert.ok(record !== undefined && record.statement.includes(AS_A_FIRM) && !record.statement.includes(HER), `the record stores her retyped: ${record?.statement}`);
    const texts = asked.flat();
    assert.deepEqual(texts, [recordVectorText(record!.statement, JSON.parse(record!.fields) as Record<string, unknown>)], 'the text asked of the port is the stored text');
    assert.ok(!texts.some((text) => text.includes(HER)), 'never her as the masker answered her');
    assert.deepEqual(record!.vector, vectorOf(texts[0]!), 'its vector that text\'s');
});

// The correction between the stage's read of the registry's types and its claim: her identity corrected to an organization once the
// third stage has read it a person and embedded its record so. The claim's verdict is not the one its vectors were asked of: the
// transaction rolls back, and the stage reads again and commits her retyped, its vector that stored text's. @lesson -- red with
// the claim's verdict not compared with the read (stageThree.ts, TypesCorrected): stored `[ORGANIZATION_…]`, embedded `[PERSON_…]`.
test('a correction between the third stage\'s read of the registry\'s types and its claim reads again: the record stored as the claim\'s verdict, its vector that text\'s', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: MINUTES });
    const id = 'c1'.repeat(8);
    const AS_A_FIRM = `[ORGANIZATION_${id}]`;
    const base = laterDoubles(PERSONS);
    const doubles: LaterDoubles = {
        ...base,
        masker: { ...base.masker, async derivedMask(request: Parameters<typeof base.masker.derivedMask>[0]) {
            const answer = await base.masker.derivedMask(request);
            return request.call.startsWith(RECORDS_CALLER) ? { ...answer, identities: [{ id, class: 'name', type: 'PERSON', commitment: commitmentOf(id), partsOnly: false }] } : answer;
        } },
    };
    const three = await throughStages(s, w, written, 3, doubles);
    // The stage's database: its first transaction preceded by the correction, committed on a connection of the suite's.
    let corrected = false;
    const db = new Proxy(s.db, {
        get(target, property) {
            if (property === 'transaction') {
                return async (...args: Parameters<typeof s.db.transaction>) => {
                    if (!corrected) {
                        corrected = true;
                        await s.sql`UPDATE core.entity_identity SET entity_type = 'ORGANIZATION' WHERE project_id = ${w.projectId} AND entity_id = ${id}`;
                    }
                    return target.transaction(...args);
                };
            }
            const value = Reflect.get(target, property, target) as unknown;
            return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value;
        },
    });
    const vectors = embedder();
    const outcome = await runStageThree(laterPorts(w, db, { ...doubles, embed: vectors }), three);
    assert.equal(outcome.kind, 'committed');
    assert.deepEqual([base.model.callsOf(SCHEMA_CALLER), base.model.callsOf(RECORDS_CALLER)], [1, 1], 'the stage read again, and what the model had answered was asked of it once');
    assert.equal(vectors.asked.length, 2, 'the control: its records shaped and embedded twice');
    const [record] = await recordsOf(written);
    assert.ok(record !== undefined && record.statement.includes(AS_A_FIRM) && !record.statement.includes(HER), `the record stores her retyped: ${record?.statement}`);
    const last = vectors.asked.at(-1)!;
    assert.deepEqual(last, [recordVectorText(record!.statement, JSON.parse(record!.fields) as Record<string, unknown>)], 'its vector asked of the text it stores');
    assert.deepEqual(record!.vector, vectorOf(last[0]!));
});

/**
 * The model of a third stage whose schema step proposes one new type, `site_visit`, of the fields given, and whose records are of the
 * type its call is given, each of that version's fields written; its first records' call held until the lesson lets it go.
 */
function siteVisits(fields: ReadonlyArray<string | readonly [string, string]>, contract: Record<string, unknown> = { succession: 'each', subject: [], unit_key: [] }) {
    const typed = fields.map((f) => (typeof f === 'string' ? [f, 'string'] as const : f));
    const calls: string[] = [];
    let reached!: () => void;
    let release!: () => void;
    const held = { reached: new Promise<void>((resolve) => { reached = resolve; }), gate: new Promise<void>((resolve) => { release = resolve; }) };
    return {
        callsOf: (caller: string) => calls.filter((one) => one.startsWith(caller)).length,
        held: { reached: held.reached, release: () => release() },
        model: {
            async completeJson(call: Parameters<LaterDoubles['model']['model']['completeJson']>[0]): Promise<unknown> {
                calls.push(call.caller);
                if (call.caller.startsWith(SCHEMA_CALLER)) {
                    return {
                        use: [], create: [{
                            name: 'site_visit', standard: null, description: `TEST A visit to a site, by its ${typed.map(([name]) => name).join(' and ')}.`,
                            fields: typed.map(([name, type]) => ({ name, type, description: `TEST The visit's ${name}.` })), reference: null, personal_values: [], period: null,
                            ...contract,
                        }],
                    };
                }
                if (calls.filter((one) => one.startsWith(RECORDS_CALLER)).length === 1) {
                    reached();
                    await held.gate;
                }
                // The fields of the version the call is given: its schema's branch of the type, each field required.
                const branches = (call.schema!.schema as { properties: { records: { items: { anyOf: Array<{ properties: { type: { enum: string[] }; fields: { required: string[] } } }> } } } })
                    .properties.records.items.anyOf;
                const given = branches.find((branch) => branch.properties.type.enum[0] === 'site_visit')!.properties.fields.required;
                return {
                    records: [{
                        type: 'site_visit', fields: Object.fromEntries(given.map((name) => [name, `TEST the ${name} of the visit`])), participants: [],
                        statement: 'TEST A site was visited.', evidence: '', passage: 1, event: { from: null, to: null, label: null }, attribution: [],
                    }],
                    passages: [],
                };
            },
        },
    };
}

// Two documents of one project at their third stages at once, each schema step proposing one new type under one name: each read the
// catalog without it, so each creates the name. The first to commit writes its contract; the other finds the name taken since it read the
// catalog, reads again, joins the type by its name, their contracts agreeing (schemaStep.ts, joins), and writes its records under it,
// those records asked again alone. @lesson -- red with a type a concurrent stage wrote first taken for the stage's own (documentStages.ts,
// insertTypes): its record under another's fields; red with the attempt not kept (stageThree.ts, `moved`): its schema step asked twice.
test('two third stages creating one type\'s name with two agreeing contracts: the second to commit reads again, joins the first\'s by its name, and writes its records under that contract', WAITS, async () => {
    const w = await stageWorld(s);
    const doubles = laterDoubles([]);
    const a = await receive(s, w, { content: 'TEST The inspectors visited the north site in March.' });
    const threeA = await throughStages(s, w, a, 3, doubles);
    const b = await receive(s, w, { content: 'TEST The south site was visited by the auditors.' });
    const threeB = await throughStages(s, w, b, 3, doubles);
    const ofA = siteVisits(['inspector', 'finding']);
    const ofB = siteVisits(['auditor', 'outcome']);
    ofB.held.release();
    const attemptA = runStageThree({ ...laterPorts(w, s.db, doubles), model: ofA.model }, threeA);
    await reachedBy(ofA.held.reached, attemptA, 'document A\'s records, after its schema step read the catalog');
    assert.deepEqual(await runStageThree({ ...laterPorts(w, s.db, doubles), model: ofB.model }, threeB), { kind: 'committed', written: 1 },
        'the control: B created the type and committed first');
    ofA.held.release();
    assert.deepEqual(await attemptA, { kind: 'committed', written: 1 }, 'A committed');
    const catalog = await s.sql<Array<{ version: number; fields: Array<{ name: string }> }>>`SELECT version, fields FROM core.record_types
        WHERE project_id = ${w.projectId} AND type_name = 'site_visit' ORDER BY version`;
    assert.deepEqual(catalog.map((t) => [t.version, t.fields.map((f) => f.name)]), [[1, ['auditor', 'outcome']]], 'the control: one version of the name, B\'s contract');
    const records = await s.sql<Array<{ document_id: string; type_version: number; fields: Record<string, unknown> }>>`SELECT document_id, type_version,
        extracted_fields AS fields FROM core.memories WHERE project_id = ${w.projectId} AND memory_type = 'site_visit'`;
    assert.deepEqual(records.map((r) => [r.document_id === a.documentId ? 'A' : 'B', r.type_version, Object.keys(r.fields).sort()]).sort(),
        [['A', 1, ['auditor', 'outcome']], ['B', 1, ['auditor', 'outcome']]], 'each record of version 1, its fields that version\'s');
    const ids = await s.sql<Array<{ type_id: string | null }>>`SELECT m.type_id FROM core.memories AS m WHERE m.project_id = ${w.projectId} AND m.memory_type = 'site_visit'
        UNION ALL SELECT t.type_id FROM core.record_types AS t WHERE t.project_id = ${w.projectId} AND t.type_name = 'site_visit'`;
    assert.ok(ids.length === 3 && new Set(ids.map((r) => r.type_id)).size === 1 && ids[0]!.type_id !== null, 'A\'s record of the type\'s id, as B\'s');
    assert.deepEqual([ofA.callsOf(SCHEMA_CALLER), ofA.callsOf(RECORDS_CALLER)], [1, 2], 'A read again: its schema step asked once, its records of the name asked again, under B\'s contract');
});

// The same, the first's contract occurrences keyed by their site and area, about their site; the second's differing from it in one
// member at a time: on its read again its proposal is refused incompatible_contract, its records dropped, both counted on its row, its
// stage ending well, nothing asked again. @lesson -- red with the contracts' check out of the guard (schemaStep.ts, joins): its record
// written under a contract it was not extracted for.
test('two third stages creating one type\'s name with two contracts that disagree in one member -- a key field, a key field\'s type, the succession, the period\'s form --: the second to commit reads again, its proposal refused incompatible_contract and counted, its records dropped, its stage committed', WAITS, async () => {
    const stored = { succession: 'each', subject: [['site']], unit_key: ['site', 'area'] };
    const differing: ReadonlyArray<readonly [string, ReadonlyArray<string | readonly [string, string]>, Record<string, unknown>]> = [
        ['a key field', ['site', 'area'], { ...stored, unit_key: ['site'] }],
        ['a key field\'s type', ['site', ['area', 'identifier']], stored],
        ['the succession', ['site', 'area'], { ...stored, succession: 'state' }],
        ['the period\'s form', ['site', 'area'], { ...stored, period: { from: null, to: null, within: 'area', at: null, roles: null } }],
    ];
    for (const [member, fields, contract] of differing) {
        const w = await stageWorld(s);
        const doubles = laterDoubles([]);
        const a = await receive(s, w, { content: 'TEST The inspectors visited the north site in March.' });
        const threeA = await throughStages(s, w, a, 3, doubles);
        const b = await receive(s, w, { content: 'TEST The south site was visited by the auditors.' });
        const threeB = await throughStages(s, w, b, 3, doubles);
        const ofA = siteVisits(fields, contract);
        const ofB = siteVisits(['site', 'area'], stored);
        ofB.held.release();
        const attemptA = runStageThree({ ...laterPorts(w, s.db, doubles), model: ofA.model }, threeA);
        await reachedBy(ofA.held.reached, attemptA, `${member}: document A's records, after its schema step read the catalog`);
        assert.deepEqual(await runStageThree({ ...laterPorts(w, s.db, doubles), model: ofB.model }, threeB), { kind: 'committed', written: 1 },
            `${member}: the control, B created the type and committed first`);
        ofA.held.release();
        assert.deepEqual(await attemptA.catch((error: unknown) => error), { kind: 'committed', written: 0, recordsDropped: 1 }, `${member}: A committed, its record dropped`);
        const [row] = await s.sql<Array<{ residue: { typesRefused: Record<string, number>; unread: number; refused: number } }>>`SELECT records_residue AS residue
            FROM core.documents WHERE project_id = ${w.projectId} AND document_id = ${a.documentId}`;
        assert.deepEqual([row!.residue.typesRefused, row!.residue.unread, row!.residue.refused], [{ incompatible_contract: 1 }, 0, 1],
            `${member}: its refusal counted, its section read and its record refused`);
        assert.deepEqual([ofA.callsOf(SCHEMA_CALLER), ofA.callsOf(RECORDS_CALLER)], [1, 1], `${member}: A read again, asking nothing again`);
        const [{ n }] = await s.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.memories WHERE project_id = ${w.projectId} AND document_id = ${a.documentId}`;
        assert.equal(n, 0, member);
    }
});

/** The model of a third stage that uses the base vocabulary's event and creates `site_visit`, a record of each, and proposes `others` beside it. */
function eventAndVisit(base: LaterDoubles, others: readonly string[] = []): LaterDoubles {
    const inner = base.model.model;
    const visit = {
        name: 'site_visit', standard: null, description: 'TEST A visit to a site.', fields: [{ name: 'site', type: 'string', description: 'TEST The site visited.' }],
        succession: 'each', subject: [], unit_key: [], reference: null, personal_values: [], period: null,
    };
    const record = (type: string, fields: Record<string, unknown>) => ({
        type, fields, participants: [], statement: `TEST A record of ${type}.`, evidence: '', passage: 1, event: { from: null, to: null, label: null }, attribution: [],
    });
    return { ...base, model: { ...base.model, model: { async completeJson(call) {
        if (call.caller.startsWith(SCHEMA_CALLER)) return { use: ['event'], create: [visit, ...others.map((name) => ({ ...visit, name }))] };
        if (!call.caller.startsWith(RECORDS_CALLER)) return inner.completeJson(call);
        return { records: [record('event', { name: 'TEST the visit', date: '2024-03-01' }), record('site_visit', { site: 'TEST the north site' })], passages: [] };
    } } } };
}

// Two documents of a new project at their third stages at once, each reading a catalog with no type: the second to start commits first,
// seeding the base vocabulary and creating a type; the first then finds the base types stored and writes its record under the one
// stored. @lesson -- red with the record's type id left out of its insert (documentStages.ts, insertRecords): every record holds none.
test('a third stage\'s records hold their type\'s id with its version: of a base type it seeded, of one another stage seeded first, of a type it created', WAITS, async () => {
    const w = await stageWorld(s);
    const doublesA = laterDoubles([]);
    const a = await receive(s, w, { content: 'TEST The board met in March.' });
    const threeA = await throughStages(s, w, a, 3, doublesA);
    const doublesB = eventAndVisit(laterDoubles([]));
    const b = await receive(s, w, { content: 'TEST The inspectors visited the north site in March.' });
    const threeB = await throughStages(s, w, b, 3, doublesB);
    const held = doublesA.model.hold(RECORDS_CALLER);
    const attemptA = runStageThree({ ...laterPorts(w, s.db, doublesA) }, threeA);
    await reachedBy(held.reached, attemptA, 'document A\'s records, after its schema step read a catalog with no type');
    assert.deepEqual(await runStageThree({ ...laterPorts(w, s.db, doublesB) }, threeB), { kind: 'committed', written: 2 },
        'the control: B seeded and created first');
    held.release();
    assert.deepEqual(await attemptA, { kind: 'committed', written: 1 }, 'A committed');
    const types = new Map((await s.sql<Array<{ type_name: string; type_id: string }>>`SELECT type_name, type_id FROM core.record_types
        WHERE project_id = ${w.projectId} AND version = 1`).map((t) => [t.type_name, t.type_id]));
    const records = await s.sql<Array<{ document_id: string; memory_type: string; type_version: number; type_id: string | null }>>`SELECT document_id, memory_type,
        type_version, type_id FROM core.memories WHERE project_id = ${w.projectId} ORDER BY document_id, memory_type`;
    const byDocument = records.map((r) => [r.document_id === a.documentId ? 'A' : 'B', r.memory_type, r.type_version, r.type_id === types.get(r.memory_type!)]).sort();
    assert.deepEqual(byDocument, [['A', 'event', 1, true], ['B', 'event', 1, true], ['B', 'site_visit', 1, true]],
        'A\'s event under the id B seeded, B\'s under the one it seeded, its visit under the one it created');
    assert.ok([...types.values()].every((id) => /^typ_[a-f0-9]{24}$/u.test(id)) && types.size === 11, 'the ten base types and the one created, each with an id of its form');
});

// A writer at its bound less one, in a catalog that holds another writer's twenty types: its stage reads room for one, creates the first
// type it proposes and refuses the second, bound, counted on the version's row; the type it creates names its writer.
// Its writer's next stage reads its types at their bound: its row marked so, whether or not it proposes a type it could not create.
// @lesson -- red with the room counted over every writer's types (stageThree.ts, own): the stage created none; red with the class read
// of no version (stageThree.ts, writer): the type named a person's agent; red with the mark out of the residue (stageThree.ts, atBound).
test('a third stage creates within its writer\'s bound, counting that writer\'s types alone: past it a proposal is refused bound and counted; the type it creates names its writer\'s namespace, its document and the class its version showed, a base type none; a stage at its bound is marked so', WAITS, async () => {
    const w = await stageWorld(s);
    const typesOf = (prefix: string, n: number, kind: string, id: string, creatorClass: string) => s.sql`INSERT INTO core.record_types (project_id, type_name,
        version, origin, description, fields, unit_key, period, succession, subject, created_by_kind, created_by, created_by_document, created_by_class)
        SELECT ${w.projectId}, ${prefix}::text || n::text, 1, 'auto', 'TEST A type a stage created.',
            '[{"name": "label", "type": "string", "description": "TEST its label", "required": false}]', '[]', NULL, 'each', '[]', ${kind}, ${id},
            ${`doc_${'0'.repeat(32)}`}, ${creatorClass} FROM pg_catalog.generate_series(1, ${n}::int4) AS n`;
    await typesOf('test_own_', TYPES_A_WRITER_CREATES - 1, 'subject', w.writer, 'person');
    await typesOf('test_other_', TYPES_A_WRITER_CREATES, 'app', `app_${'e'.repeat(24)}`, `app_${'e'.repeat(24)}`);
    const b = await receive(s, w, { content: 'TEST The inspectors visited the north site in March.' });
    const { outcome } = await stageThree(w, b, eventAndVisit(laterDoubles([]), ['site_survey']));
    assert.deepEqual(outcome, { kind: 'committed', written: 2 }, 'the event\'s record and the visit\'s');
    const [row] = await s.sql<Array<{ residue: { typesRefused: Record<string, number> } }>>`SELECT records_residue AS residue FROM core.documents
        WHERE project_id = ${w.projectId} AND document_id = ${b.documentId}`;
    assert.deepEqual(row!.residue.typesRefused, { bound: 1 }, 'the second proposal refused at the bound, counted');
    const types = await s.sql<Array<{ type_name: string; origin: string; creator: string[] | null }>>`SELECT type_name, origin,
        CASE WHEN created_by_kind IS NOT NULL THEN ARRAY[created_by_kind, created_by, created_by_document, created_by_class] END AS creator
        FROM core.record_types WHERE project_id = ${w.projectId} AND type_name NOT LIKE 'test%' ORDER BY type_name`;
    assert.deepEqual(types.filter((t) => t.origin === 'auto').map((t) => [t.type_name, t.creator]), [['site_visit', ['subject', w.writer, b.documentId, 'person']]]);
    assert.deepEqual(types.filter((t) => t.origin === 'standard').map((t) => t.creator), new Array(10).fill(null), 'the base types it seeded: no creator');
    const [{ own }] = await s.sql<Array<{ own: number }>>`SELECT count(*)::int AS own FROM core.record_types WHERE project_id = ${w.projectId}
        AND created_by_kind = 'subject' AND created_by = ${w.writer}`;
    assert.equal(own, TYPES_A_WRITER_CREATES);
    const c = await receive(s, w, { content: 'TEST The south site was visited in April.' });
    assert.deepEqual((await stageThree(w, c, eventAndVisit(laterDoubles([])))).outcome, { kind: 'committed', written: 2 }, 'its event, and its visit of the type it joins');
    const marks = await s.sql<Array<{ document_id: string; mark: number; refused: Record<string, number> }>>`SELECT document_id,
        (records_residue ->> 'typesAtBound')::int AS mark, records_residue -> 'typesRefused' AS refused FROM core.documents
        WHERE project_id = ${w.projectId} AND document_id IN ${s.sql([b.documentId, c.documentId])}`;
    assert.deepEqual(Object.fromEntries(marks.map((m) => [m.document_id === b.documentId ? 'first' : 'next', [m.mark, m.refused]])),
        { first: [0, { bound: 1 }], next: [1, {}] }, 'the first read room for one; the next its types at their bound, nothing refused');
});

// A said version, a statement its speaker makes, and a document of the same words: the records' call of the said one alone tells the
// model to key what its speaker says of itself by the word self. @lesson -- red with the stage's version not read as said
// (stageThree.ts, `said`): the rule in neither call; red with every version read as said: in both.
test('a third stage tells its records\' model that what the speaker says of itself is keyed by the word self where its version is said, and only there', WAITS, async () => {
    const w = await stageWorld(s);
    const rule = 'its subject field is the word self';
    const prompts: Record<string, string[]> = {};
    for (const source of ['said', 'document'] as const) {
        const doubles = laterDoubles([]);
        const written = await receive(s, w, { content: 'TEST I prefer mornings for the site visits.', source });
        const { outcome } = await stageThree(w, written, doubles);
        assert.equal(outcome.kind, 'committed', source);
        prompts[source] = doubles.model.calls.filter((call) => call.caller.startsWith(RECORDS_CALLER)).map((call) => call.prompt);
    }
    assert.ok(prompts.said!.length > 0 && prompts.said!.every((prompt) => prompt.includes(rule)), 'the said version\'s calls');
    assert.ok(prompts.document!.length > 0 && prompts.document!.every((prompt) => !prompt.includes(rule)), 'the document\'s calls');
});

/** The model double, its brief stating the day the document says it was issued. */
function issuing(base: LaterDoubles, issued: string): LaterDoubles {
    const inner = base.model.model;
    return { ...base, model: { ...base.model, model: { async completeJson(call: Parameters<typeof inner.completeJson>[0]) {
        const answer = await inner.completeJson(call);
        return call.caller.startsWith(BRIEF_CALLER) ? { ...(answer as object), issued } : answer;
    } } } };
}

// A memory said, a memory declared a document, a PDF's page declared said, all of no day of issue, and a memory declared a document whose
// brief states one, each answered an event of "yesterday": the stage hands the records' call the day its row computes where it is attested.
// @lesson -- red with the stage handing no day (stageThree.ts, `day`): the memory's event no interval and its date words; red with the
// receipt handed for every version, or for every version said: a document's placed too; red with the brief's day kept off its row
// (stageTwo.ts, `issued`): the issued document's event words, its day the receipt's.
test('a third stage places a record\'s relative time on the day its row states where it is attested, a memory said\'s or a document\'s day of issue, and on none for a document its receipt only bounds', WAITS, async () => {
    const w = await stageWorld(s);
    const stored: Record<string, readonly [string | null, string | null, string]> = {};
    const page = { sourceDoc: `pdf_${randomBytes(8).toString('hex')}`, number: 1 };
    for (const [name, written_] of [['said', { source: 'said' }], ['document', { source: 'document' }], ['page said', { source: 'said', page }],
        ['issued', { source: 'document' }]] as const) {
        const doubles = name === 'issued' ? issuing(laterDoubles([]), '2026-03-02') : laterDoubles([]);
        const written = await receive(s, w, { content: 'TEST I visited the depot yesterday.', ...written_ });
        const three = await throughStages(s, w, written, 3, doubles);
        const relative = { completeJson: async (call: Parameters<typeof doubles.model.model.completeJson>[0]) => (!call.caller.startsWith(RECORDS_CALLER)
            ? doubles.model.model.completeJson(call) : { records: [{
                type: 'event', fields: { name: 'TEST the visit', date: '-1 day', end_date: null, location: null, participants: null, outcome: null }, participants: [],
                statement: 'TEST The visit to the depot.', evidence: '', passage: 1, event: { from: '-1 day', to: '-1 day', label: 'yesterday' }, attribution: [],
            }], passages: [] }) };
        assert.equal((await runStageThree({ ...laterPorts(w, s.db, doubles), model: relative }, three)).kind, 'committed', name);
        const [row] = await s.sql<Array<{ period: string | null; date: string | null; day: string }>>`SELECT m.event_period::text AS period, m.extracted_fields ->> 'date' AS date,
            d.stated_day::text AS day FROM core.memories m JOIN core.documents d ON d.project_id = m.project_id AND d.document_id = m.document_id WHERE m.document_id = ${written.documentId}`;
        stored[name] = [row!.period, row!.date, row!.day];
    }
    const [, , day] = stored.said!;
    const before = new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
    assert.deepEqual(stored.said, [`[${before},${day})`, before, day], 'a memory said: its receipt\'s day attested');
    assert.deepEqual(stored.document!.slice(0, 2), [null, '-1 day'], 'a memory declared a document, of no day of issue: words, no interval');
    assert.deepEqual(stored['page said']!.slice(0, 2), [null, '-1 day'], 'a page declared said: a document, words');
    assert.deepEqual(stored.issued, ['[2026-03-01,2026-03-02)', '2026-03-01', '2026-03-02'], 'a document its brief says was issued on a day: that day, attested');
});

// A memory said by a speaker far from UTC, received at an instant whose day there is not its UTC day: its "yesterday" placed on the day
// before its local day, the version's receipt keeping the zone its door read and the first stage copying it onto the document's row, whose
// day it is read in; at UTC+14 and UTC-12 at their days' first and last minutes; with no zone, the UTC day. @lesson -- red with the zone left
// out of the row's day (core-hierarchy.ts, stated_day), or a memory said's receipt or first stage keeping none (maskedIngest.ts, receipt_row;
// stageOne.ts, compose). A page declared said keeps none, by its receipt (documentReceipt.test.ts) or its document, its day a bound in UTC.
test('@lesson a memory said takes the day of its receipt in its speaker\'s zone, on both sides of UTC and at the zones\' edges, its yesterday placed on the local day before; with no zone, the UTC day; a page declared said keeps none, its day a bound in UTC', WAITS, async () => {
    const w = await stageWorld(s);
    const cases: ReadonlyArray<readonly [string, number | undefined, string, string]> = [
        ['UTC+9 at eight in the morning', 540, '2026-12-10T23:00:00Z', '2026-12-11'],
        ['UTC-8 at eight in the evening', -480, '2026-12-11T04:00:00Z', '2026-12-10'],
        ['UTC+14 at its day\'s first minute', 840, '2026-12-10T10:00:00Z', '2026-12-11'],
        ['UTC+14 at its day\'s last minute', 840, '2026-12-10T09:59:00Z', '2026-12-10'],
        ['UTC-12 at its day\'s first minute', -720, '2026-12-11T12:00:00Z', '2026-12-11'],
        ['UTC-12 at its day\'s last minute', -720, '2026-12-11T11:59:00Z', '2026-12-10'],
        ['no zone at eleven in the evening in UTC', undefined, '2026-12-10T23:00:00Z', '2026-12-10'],
    ];
    for (const [name, zone, instant, local] of cases) {
        const doubles = laterDoubles([]);
        const written = await receive(s, w, { content: 'TEST I visited the depot yesterday.', source: 'said', ...(zone === undefined ? {} : { zone }) });
        // The version's receipt is its first stage's job's arrival (documentStages.ts, transitionToFirst): the instant this case is about.
        await s.sql`UPDATE core.ingest_jobs SET enqueued_at = ${instant}::timestamptz WHERE job_id = ${stageJob(written, 1)}`;
        const three = await throughStages(s, w, written, 3, doubles);
        const relative = { completeJson: async (call: Parameters<typeof doubles.model.model.completeJson>[0]) => (!call.caller.startsWith(RECORDS_CALLER)
            ? doubles.model.model.completeJson(call) : { records: [{
                type: 'event', fields: { name: 'TEST the visit', date: '-1 day', end_date: null, location: null, participants: null, outcome: null }, participants: [],
                statement: 'TEST The visit to the depot.', evidence: '', passage: 1, event: { from: '-1 day', to: '-1 day', label: 'yesterday' }, attribution: [],
            }], passages: [] }) };
        assert.equal((await runStageThree({ ...laterPorts(w, s.db, doubles), model: relative }, three)).kind, 'committed', name);
        const [row] = await s.sql<Array<{ period: string; date: string; day: string; zone: number | null; receipt: number | null; at: string }>>`
            SELECT m.event_period::text AS period, m.extracted_fields ->> 'date' AS date, d.stated_day::text AS day, d.zone,
                (SELECT r.zone FROM core.document_receipts r WHERE r.project_id = d.project_id AND r.document_id = d.document_id AND r.version = d.version) AS receipt,
                pg_catalog.to_char(d.version_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at
            FROM core.memories m JOIN core.documents d ON d.project_id = m.project_id AND d.document_id = m.document_id WHERE m.document_id = ${written.documentId}`;
        const before = new Date(Date.parse(`${local}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
        assert.deepEqual(row, { period: `[${before},${local})`, date: before, day: local, zone: zone ?? null, receipt: zone ?? null, at: instant }, name);
    }
    // A document's page sent alone, declared said and naming a zone, its version's receipt written by its own statement: no zone kept, by
    // the receipt or the document, its day the receipt's in UTC, a bound.
    const page = await receive(s, w, { content: 'TEST I visited the depot yesterday.', page: { sourceDoc: `pdf_${randomBytes(8).toString('hex')}`, number: 1 }, source: 'said', zone: 540 });
    await s.sql`UPDATE core.ingest_jobs SET enqueued_at = '2026-12-10T23:00:00Z'::timestamptz WHERE job_id = ${stageJob(page, 1)}`;
    await throughStages(s, w, page, 2, laterDoubles([]));
    const [read] = await s.sql<Array<{ zone: number | null; receipt: number | null; day: string; attested: boolean }>>`SELECT d.zone, d.stated_day::text AS day, d.day_attested AS attested,
        (SELECT r.zone FROM core.document_receipts r WHERE r.project_id = d.project_id AND r.document_id = d.document_id AND r.version = d.version) AS receipt
        FROM core.documents d WHERE d.document_id = ${page.documentId}`;
    assert.deepEqual(read, { zone: null, receipt: null, day: '2026-12-10', attested: false }, 'a page sent alone');
});

// A document whose row states a period of one day and no day of issue: its day stated, never attested. Its record of "yesterday" is
// placed on no day, whatever the day it states; the same document issued on that day places it. @lesson -- red with the stage reading
// the day stated for the day attested (documentStages.ts, documentColumns' `dayAttested`): the first's record placed on the day before.
test('a third stage places no relative time on the one-day period a row states and does not attest, and places it on the day of issue that attests it', WAITS, async () => {
    const w = await stageWorld(s);
    const stored: Record<string, readonly unknown[]> = {};
    for (const [name, issued] of [['stated', null], ['issued', '2039-05-04']] as const) {
        const doubles = laterDoubles([]);
        const written = await receive(s, w, { content: 'TEST The inspection happened yesterday.' });
        const three = await throughStages(s, w, written, 3, doubles);
        await s.sql`UPDATE core.documents SET issued = ${issued}, document_period = '[2039-05-04,2039-05-05)', document_period_label = 'TEST a single day'
            WHERE project_id = ${w.projectId} AND document_id = ${written.documentId}`;
        const model = { completeJson: async (call: Parameters<typeof doubles.model.model.completeJson>[0]) => (!call.caller.startsWith(RECORDS_CALLER)
            ? doubles.model.model.completeJson(call) : { records: [{
                type: 'event', fields: { name: 'TEST inspection', date: '-1 day', end_date: null, location: null, participants: null, outcome: null }, participants: [],
                statement: 'TEST The inspection happened yesterday.', evidence: '', passage: 1, event: { from: '-1 day', to: '-1 day', label: 'yesterday' }, attribution: [],
            }], passages: [] }) };
        assert.equal((await runStageThree({ ...laterPorts(w, s.db, doubles), model }, three)).kind, 'committed', name);
        const [row] = await s.sql<Array<{ period: string | null; date: string | null; day: string; stated: boolean; attested: boolean }>>`SELECT
            m.event_period::text AS period, m.extracted_fields ->> 'date' AS date, d.stated_day::text AS day, d.day_stated AS stated, d.day_attested AS attested
            FROM core.memories m JOIN core.documents d ON d.project_id = m.project_id AND d.document_id = m.document_id WHERE m.document_id = ${written.documentId}`;
        stored[name] = [row!.period, row!.date, row!.day, row!.stated, row!.attested];
    }
    assert.deepEqual(stored.stated, [null, '-1 day', '2039-05-04', true, false], 'a day its one-day period states, not attested: words, no interval');
    assert.deepEqual(stored.issued, ['[2039-05-03,2039-05-04)', '2039-05-03', '2039-05-04', true, true], 'the control: issued that day, attested, placed');
});

/** The model double, its schema step using the base types `types`, and its records `records` whatever the section. */
function recording(base: LaterDoubles, types: readonly string[], records: readonly unknown[]): LaterDoubles {
    const inner = base.model.model;
    return { ...base, model: { ...base.model, model: { async completeJson(call: Parameters<typeof inner.completeJson>[0]) {
        const answer = await inner.completeJson(call);
        return call.caller.startsWith(SCHEMA_CALLER) ? { use: types, create: [] } : call.caller.startsWith(RECORDS_CALLER) ? { records, passages: [] } : answer;
    } } } };
}

/** The model double with the schema step's types chosen and, of each call, those of `records` whose words it asks for, each on the passage that holds them. */
function recordingAsked(base: LaterDoubles, types: readonly string[], records: ReadonlyArray<{ readonly evidence: string }>): LaterDoubles {
    const inner = base.model.model;
    return { ...base, model: { ...base.model, model: { async completeJson(call: Parameters<typeof inner.completeJson>[0]) {
        const answer = await inner.completeJson(call);
        if (call.caller.startsWith(SCHEMA_CALLER)) return { use: types, create: [] };
        if (!call.caller.startsWith(RECORDS_CALLER)) return answer;
        const asked = passagesAsked(call.prompt).flatMap(({ ordinal, text }) => records.filter(({ evidence }) => text.includes(evidence)).map((record) => ({ ...record, passage: ordinal })));
        return { records: asked.slice(0, Number(/at most (\d+):/u.exec(call.prompt)![1])), passages: [] };
    } } } };
}

/**
 * What a text says happened and what began, in a language and a script of their own -- Japanese and Thai write no space between words --,
 * and its words for each of PLACED_TIMES.
 */
const PLACED = [
    ['The harbour master inspected the pontoons and took the chair of the club.', ['last week', 'yesterday', 'last month', 'next week']],
    ['La capitaine du port a inspecté les pontons et a pris la présidence du club.', ['la semaine passée', 'hier', 'le mois dernier', 'la semaine prochaine']],
    ['港長は桟橋を点検し、クラブの会長に就任した。', ['先週', '昨日', '先月', '来週']],
    ['فتّش مدير الميناء الأرصفة وتولّى رئاسة النادي.', ['الأسبوع الماضي', 'أمس', 'الشهر الماضي', 'الأسبوع القادم']],
    ['항만장은 부두를 점검하고 클럽 회장을 맡았다.', ['지난주', '어제', '지난달', '다음 주']],
    ['นายท่าตรวจท่าเทียบเรือและรับตำแหน่งประธานสโมสร', ['สัปดาห์ที่แล้ว', 'เมื่อวาน', 'เดือนที่แล้ว', 'สัปดาห์หน้า']],
] as const;

/** Each time a record writes relative to its text's day, and its period on 2026-12-10, a Thursday, as Postgres writes it: an occurrence's, a state's. */
const PLACED_TIMES = [['-1 week', '[2026-11-30,2026-12-07)', '[2026-11-30,)'], ['-1 day', '[2026-12-09,2026-12-10)', '[2026-12-09,)'],
    ['-1 month', '[2026-11-01,2026-12-01)', '[2026-11-01,)'], ['+1 week', '[2026-12-14,2026-12-21)', '[2026-12-14,)']] as const;

// Two documents of one text in six languages and scripts, the records' answer one: of each time and language, an occurrence -- an event
// whose start alone it gives -- and a state -- a role whose start it gives twice --, the same of an absolute day, then the controls, two
// different bounds and a state's stated end. The first, its brief saying it was issued on 2026-12-10, attests its day; the second none.
// @lesson -- red with the stage's reading blind to the record's kind (records.ts, periodOfKind): the occurrence stored open after its start,
// as if it still held, or the state closed with its time.
test('a third stage stores an occurrence placed in one time, relative or not, closed on both its bounds and a state open after its start, by its type\'s succession, in every language and script, a relative time on the day its row attests; the controls as their bounds say, and on no day attested no relative time placed', WAITS, async () => {
    const w = await stageWorld(s);
    const event = { name: null, date: null, end_date: null, location: null, participants: null, outcome: null };
    const role = { holder: 'TEST the harbour master', role: null, organization: null, start_date: null, end_date: null };
    const answered = (type: string, fields: object, from: string | null, to: string | null, label: string | null, statement: string) => ({
        type, fields, participants: [], statement, evidence: statement, passage: 1, event: { from, to, label }, attribution: [],
    });
    // Each record's statement its place in the text, a line of it, so that the rows read in its order.
    const answer = [...PLACED.flatMap(([text, words], l) => PLACED_TIMES.flatMap(([time], k) => [
        answered('event', { ...event, name: `TEST the inspection ${l}${k}`, date: time }, time, null, words[k], `TEST ${l}${k}a ${text}`),
        answered('person_role', { ...role, role: `TEST chair ${l}${k}`, start_date: time }, time, time, words[k], `TEST ${l}${k}b ${text}`),
    ])),
    answered('event', { ...event, name: 'TEST the absolute day', date: '2026-12-03' }, '2026-12-03', null, null, 'TEST 9a An absolute day.'),
    answered('person_role', { ...role, role: 'TEST the absolute day', start_date: '2026-12-03', end_date: '2026-12-03' }, null, null, null, 'TEST 9b An absolute day.'),
    answered('event', { ...event, name: 'TEST two bounds', date: '-1 month' }, '-1 month', '-1 week', null, 'TEST 9c Two bounds.'),
    answered('person_role', { ...role, role: 'TEST two bounds', start_date: '-1 month', end_date: '-1 week' }, null, null, null, 'TEST 9d Two bounds.'),
    answered('person_role', { ...role, role: 'TEST a stated end', end_date: '-1 week' }, null, null, null, 'TEST 9e A stated end.')];
    const content = answer.map(({ statement }) => statement).join('\n');
    const stored: Record<string, unknown[]> = {};
    for (const [name, doubles] of [['issued', recordingAsked(issuing(laterDoubles([]), '2026-12-10'), ['event', 'person_role'], answer)],
        ['not attested', recordingAsked(laterDoubles([]), ['event', 'person_role'], answer)]] as const) {
        const written = await receive(s, w, { content });
        const { outcome } = await stageThree(w, written, doubles);
        assert.deepEqual(outcome, { kind: 'committed', written: answer.length }, name);
        stored[name] = (await s.sql<Array<{ memory_type: string; period: string | null; label: string | null }>>`SELECT memory_type, event_period::text AS period,
            event_period_label AS label FROM core.memories WHERE project_id = ${w.projectId} AND document_id = ${written.documentId} ORDER BY content COLLATE "C"`)
            .map((r) => [r.memory_type, r.period, r.label]);
    }
    const absolute = [['event', '[2026-12-03,2026-12-04)', '2026-12-03'], ['person_role', '[2026-12-03,)', 'from 2026-12-03']];
    assert.deepEqual(stored.issued, [...PLACED.flatMap(([, words]) => PLACED_TIMES.flatMap(([, closed, open], k) => [
        ['event', closed, words[k]], ['person_role', open, words[k]],
    ])), ...absolute, ['event', '[2026-11-01,2026-12-07)', '2026-11 to -1 week'], ['person_role', '[2026-11-01,2026-12-07)', '2026-11 to -1 week'],
    ['person_role', '(,2026-12-07)', 'until -1 week']], 'its day attested: the occurrence closed, the state open, the controls as their bounds say');
    assert.deepEqual(stored['not attested'], [...answer.slice(0, -5).map((r) => [r.type, null, null]), ...absolute, ['event', null, null], ['person_role', null, null],
        ['person_role', null, null]], 'no day attested: no relative time placed, of either kind');
});

// Two requirements of one document, each said to apply from 2 March: one due by 1 April, one by no day. @lesson -- red with the deadline
// read as when its record holds (records.ts, shape's `deadline`): the second stored from 2 March, open, as if due every day after; red
// with by unread (typePeriodOf): the first stored no period.
test('a third stage stores a requirement\'s deadline as its record\'s period, the day it names labelled by it, the deadline a value among its fields; one stating none, no period', WAITS, async () => {
    const w = await stageWorld(s);
    const answered = (requirement: string, deadline: string | null, statement: string) => ({
        type: 'requirement', fields: { party: 'TEST the tenants', requirement, condition: null, deadline, reference: null }, participants: [], statement, evidence: '',
        passage: 1, event: { from: '2026-03-02', to: null, label: 'TEST from 2 March' }, attribution: [],
    });
    const answer = [answered('TEST file the rent return', '2026-04-01', 'TEST 1 The return is due by 1 April.'),
        answered('TEST keep the depot insured', null, 'TEST 2 The depot is kept insured.')];
    const written = await receive(s, w, { content: 'TEST From 2 March the tenants file the rent return by 1 April and keep the depot insured.' });
    const { outcome } = await stageThree(w, written, recording(laterDoubles([]), ['requirement'], answer));
    assert.deepEqual(outcome, { kind: 'committed', written: answer.length });
    const rows = await s.sql<Array<{ period: string | null; label: string | null; deadline: string | null }>>`SELECT event_period::text AS period,
        event_period_label AS label, extracted_fields ->> 'deadline' AS deadline FROM core.memories WHERE project_id = ${w.projectId}
        AND document_id = ${written.documentId} ORDER BY content COLLATE "C"`;
    assert.deepEqual(rows.map((r) => [r.period, r.label, r.deadline]), [['[2026-04-01,2026-04-02)', '2026-04-01', '2026-04-01'], [null, null, null]]);
});

/** The model double, its records of a section one a mark of `marks`, each its event of the minutes with a statement of its own. */
function marking(base: LaterDoubles, marks: readonly unknown[]): LaterDoubles {
    const inner = base.model.model;
    return { ...base, model: { ...base.model, model: { async completeJson(call: Parameters<typeof inner.completeJson>[0]) {
        const answer = await inner.completeJson(call);
        if (!call.caller.startsWith(RECORDS_CALLER)) return answer;
        const [record] = (answer as { records: Array<Record<string, unknown>> }).records;
        return { ...(answer as object), records: marks.map((mark, i) => ({ ...record, statement: `TEST The review, by the mark ${i + 1}.`, mark })) };
    } } } };
}

// Two documents, their records answered marked: a change and a proposal, which name no fields, then an end of a field and a correction
// with its wrong value. @lesson -- red with a record's row written without its mark (stageThree.ts, recordRow, `asserts` and `markFields`):
// every record states; red with what it asserts alone left out: the change and the proposal state; red with its fields alone left out: the
// end and the correction refused by memories_mark_chk, the stage failing.
test('a third stage writes each record\'s mark as its answer gave it: a change and a proposal naming no fields, an end with the field that ends, a correction with its wrong value', WAITS, async () => {
    const w = await stageWorld(s);
    const marked = async (marks: readonly unknown[]) => {
        const written = await receive(s, w, { content: 'TEST The review moved from 3 March to 5 March.' });
        const { outcome } = await stageThree(w, written, marking(laterDoubles([]), marks)).then((done) => done, (error: unknown) => ({ outcome: String(error) }));
        assert.deepEqual(outcome, { kind: 'committed', written: marks.length });
        return (await s.sql<Array<{ asserts: string; mark_fields: unknown }>>`SELECT asserts, mark_fields FROM core.memories WHERE document_id = ${written.documentId}
            ORDER BY content`).map((r) => [r.asserts, r.mark_fields]);
    };
    assert.deepEqual(await marked([{ asserts: 'changes', fields: null }, { asserts: 'proposes', fields: null }]), [['changes', null], ['proposes', null]]);
    assert.deepEqual(await marked([{ asserts: 'ends', fields: [{ field: 'end_date', wrong: null }] }, { asserts: 'corrects', fields: [{ field: 'date', wrong: '2024-03-03' }] }]),
        [['ends', { end_date: null }], ['corrects', { date: '2024-03-03' }]]);
});

/** The schema step's proposal of a preference its holder states: a state keyed by its holder and its topic, about its holder. */
const PREFERENCE = {
    name: 'test_preference', standard: null, description: 'TEST A preference its holder states.',
    fields: [{ name: 'holder', type: 'string', description: 'TEST whose' }, { name: 'topic', type: 'string', description: 'TEST of what' },
        { name: 'preferred', type: 'string', description: 'TEST what is preferred' }],
    succession: 'state', subject: [['holder']], unit_key: ['holder', 'topic'], reference: null, personal_values: [], period: null,
};

// The word self in any writer's mouth: a unit keyed self is one its writer and speaker say, the word in any case and within what trim()
// removes, read through each statement's unit's history. @lesson -- red with units read by key alone (storeReads.ts, scopeOf): two
// writers' self one unit; red with the word read as written alone: two writers' ` SELF ` one unit; red with the collation's spaces: their
// self before a U+FEFF one unit.
test('a unit keyed self is one its writer\'s: two writers\' self stand apart, one writer\'s in two documents and one document\'s two statements are one unit, and a key of no self joins writers', WAITS, async () => {
    const w = await stageWorld(s);
    let created = false;
    const said = async (writer: string, statements: ReadonlyArray<readonly [string, string, string]>): Promise<string> => {
        const doubles = laterDoubles([]);
        const written = await receive(s, { ...w, writer }, { content: 'TEST What I prefer, said.', source: 'said', publish: true });
        const three = await throughStages(s, { ...w, writer }, written, 3, doubles);
        const model = {
            completeJson: async (call: { readonly caller: string }) => (call.caller.startsWith(SCHEMA_CALLER) ? { use: created ? [PREFERENCE.name] : [], create: created ? [] : [PREFERENCE] } : {
                records: statements.map(([holder, topic, preferred]) => ({
                    type: PREFERENCE.name, fields: { holder, topic, preferred }, participants: [], statement: `TEST ${holder} prefers ${preferred} for ${topic}.`,
                    evidence: '', passage: 1, event: { from: null, to: null, label: null }, attribution: [],
                })),
                passages: [],
            }),
        };
        assert.equal((await runStageThree({ ...laterPorts(w, s.db, doubles), model }, three)).kind, 'committed');
        created = true;
        return written.documentId;
    };
    const one = await said(w.writer, [['self', 'time', 'mornings']]);
    const another = await said(w.member, [['self', 'time', 'evenings']]);
    const later = await said(w.writer, [['self', 'time', 'noon']]);
    const twice = await said(w.writer, [['self', 'place', 'the lake'], ['self', 'place', 'the hills']]);
    const board = await said(w.writer, [['TEST the board', 'time', 'mornings']]);
    const boardAgain = await said(w.member, [['TEST the board', 'time', 'evenings']]);
    const spaced = await said(w.writer, [[' SELF ', 'mood', 'calm']]);
    const spacedAgain = await said(w.member, [[' SELF ', 'mood', 'busy']]);
    const marked = await said(w.writer, [[`self${String.fromCodePoint(0xfeff)}`, 'tone', 'plain']]);
    const markedAgain = await said(w.member, [[`self${String.fromCodePoint(0xfeff)}`, 'tone', 'warm']]);
    const read = { reader: { kind: 'subject', subject: w.owner }, scope: { projectId: w.projectId, clusterIds: [w.clusterId] } } as const;
    const page = await readCountedRecords(s.db, { ...read, typeName: PREFERENCE.name });
    const units = new Map<string, Array<string | null>>();
    for (const row of page.rows) {
        const history = await readUnitHistory(s.db, { ...read, day: '2026-12-11', generation: 0, record: [row.clusterId, row.memoryId], rows: 25 });
        units.set(`${row.documentId} ${(row.fields as Record<string, string>).preferred}`, history.statements.map((r) => r.documentId).sort());
    }
    assert.equal(page.rows.length, 11, 'the control: every statement read');
    assert.deepEqual(Object.fromEntries(units), Object.fromEntries([
        [`${one} mornings`, [one, later].sort()], [`${another} evenings`, [another]], [`${later} noon`, [one, later].sort()],
        [`${twice} the lake`, [twice, twice]], [`${twice} the hills`, [twice, twice]],
        [`${board} mornings`, [board, boardAgain].sort()], [`${boardAgain} evenings`, [board, boardAgain].sort()],
        [`${spaced} calm`, [spaced]], [`${spacedAgain} busy`, [spacedAgain]], [`${marked} plain`, [marked]], [`${markedAgain} warm`, [markedAgain]],
    ]));
});

/** A note's proposal of the schema step, of the name given: occurrences of a label, each standing alone. */
const noteOf = (name: string) => ({
    name, standard: null, description: 'TEST A factual note.', fields: [{ name: 'label', type: 'string', description: 'TEST its label' }],
    succession: 'each', subject: [], unit_key: [], reference: null, personal_values: [], period: null,
});

/** A type a stage of the world's writer created, of the name given: the finding's contract under another name. */
const writersType = (name: string): TypeContract => ({ ...BASE_VOCABULARY.find((t) => t.typeName === 'finding')!, typeName: name, origin: 'auto', standard: null });

/** The writer's types of the world's project created at once, its document an invented one, beside the base vocabulary. */
const writersTypes = (w: Awaited<ReturnType<typeof stageWorld>>, names: readonly string[]) => s.db.transaction((tx) => new StageTransaction(tx, { projectId: w.projectId } as StageJob,
    () => AT).insertTypes(BASE_VOCABULARY, names.map(writersType), { kind: 'subject', id: w.writer, document: `doc_${'f'.repeat(32)}`, class: 'person' }));

/** A record of the base vocabulary's finding, as the records' answer writes one. */
const finding = (text: string) => ({
    type: 'finding', fields: { topic: 'TEST a topic', finding: text, method: null, claimed_by: null }, participants: [], statement: `TEST ${text}.`, evidence: '', passage: 1,
    event: { from: null, to: null, label: null }, attribution: [],
});

// Five stages of one writer at once, its types one short of its bound: each schema step read room for one and proposed one; the first to
// commit creates its type, and each of the others finds the bound reached at its insert, its proposal refused past it and counted, its
// records of the catalog's types written on that commit, nothing asked again. @lesson -- red with a type its insert left past the bound
// making the stage read again (stageThree.ts, `bound`): each of the four asked its schema step, its records and their vectors twice.
test('a writer\'s stages at once near its bound: one creates its type, each other one, past the bound at its insert, refuses its proposal, counted, and writes its other records, asking its schema step, its records and their vectors once', WAITS, async () => {
    const w = await stageWorld(s);
    await writersTypes(w, Array.from({ length: TYPES_A_WRITER_CREATES - 1 }, (_, i) => `test_mine_${i}`));
    const stages: Array<{ readonly written: Received; readonly attempt: ReturnType<typeof runStageThree>; readonly release: () => void }> = [];
    const asked = Array.from({ length: 5 }, () => ({ schema: 0, records: 0, vectors: 0 }));
    // Each stage set up and run to its records' call, held there, before the next: each read its catalog with its writer one short of its bound.
    for (const [i, counted] of asked.entries()) {
        const doubles = laterDoubles([]);
        const written = await receive(s, w, { content: `TEST The note of the fifth day, ${i}.` });
        const three = await throughStages(s, w, written, 3, doubles);
        let release!: () => void;
        let reach!: () => void;
        const gate = new Promise<void>((resolve) => { release = resolve; });
        const reached = new Promise<void>((resolve) => { reach = resolve; });
        const attempt = runStageThree({
            ...laterPorts(w, s.db, doubles),
            model: {
                completeJson: async (call: { readonly caller: string; readonly prompt: string }) => {
                    if (call.caller.startsWith(SCHEMA_CALLER)) {
                        counted.schema += 1;
                        return { use: ['finding'], create: call.prompt.includes('propose no new type') ? [] : [noteOf(`test_note_${i}`)] };
                    }
                    counted.records += 1;
                    reach();
                    await gate;
                    return { records: [finding(`the note ${i}`)], passages: [] };
                },
            },
            embedRecords: async (texts: readonly string[]) => { counted.vectors += 1; return doubles.embed.port(texts); },
        }, three);
        await reachedBy(reached, attempt, `stage ${i}: its records asked, after its schema step read room for one`);
        stages.push({ written, attempt, release });
    }
    const outcomes = [];
    for (const stage of stages) {
        stage.release();
        outcomes.push(await stage.attempt);
    }
    assert.deepEqual(outcomes, stages.map(() => ({ kind: 'committed', written: 1 })), 'each committed, its finding written');
    assert.deepEqual(asked, stages.map(() => ({ schema: 1, records: 1, vectors: 1 })), 'each asked once');
    const refused = await s.sql<Array<{ refused: Record<string, number> }>>`SELECT records_residue -> 'typesRefused' AS refused FROM core.documents
        WHERE project_id = ${w.projectId} AND document_id IN ${s.sql(stages.map((stage) => stage.written.documentId))}`;
    assert.deepEqual(refused.map((row) => JSON.stringify(row.refused)).sort(), ['{"bound":1}', '{"bound":1}', '{"bound":1}', '{"bound":1}', '{}'], 'the first created, four refused past the bound');
    const [{ n }] = await s.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.record_types WHERE project_id = ${w.projectId} AND created_by = ${w.writer}`;
    assert.equal(n, TYPES_A_WRITER_CREATES, 'the writer at its bound');
});

// A stage whose writer creates a type while each of its attempts asks its records -- another of its stages --, its catalog moving every
// time: its insert admits what the bound leaves of its proposals, in their order, refuses the others past it, counted, and writes its
// records on that commit. @lesson -- red with a type its insert left past the bound making the stage read again (stageThree.ts, `bound`):
// its attempts spent, StageKeptMoving, no record written; red with the insert's order reversed (documentStages.ts, insertTypes): the first left.
test('a stage whose writer\'s bound moves under each of its attempts writes its records on its first commit, its proposals past the bound refused and counted', WAITS, async () => {
    const w = await stageWorld(s);
    await writersTypes(w, Array.from({ length: TYPES_A_WRITER_CREATES - 3 }, (_, i) => `test_mine_${i}`));
    const doubles = laterDoubles([]);
    const written = await receive(s, w, { content: 'TEST The facts can be kept as a finding.' });
    const three = await throughStages(s, w, written, 3, doubles);
    const asked = { schema: 0, records: 0, vectors: 0 };
    const outcome = await runStageThree({
        ...laterPorts(w, s.db, doubles),
        model: {
            completeJson: async (call: { readonly caller: string; readonly prompt: string }) => {
                if (call.caller.startsWith(SCHEMA_CALLER)) {
                    asked.schema += 1;
                    const room = Number(/at most (\d+) of them new/u.exec(call.prompt)?.[1] ?? 0);
                    return { use: ['finding'], create: Array.from({ length: room }, (_, k) => noteOf(`test_new_${k}`)) };
                }
                asked.records += 1;
                await writersTypes(w, [`test_meanwhile_${asked.records}`]);
                return { records: [finding('a fact kept')], passages: [] };
            },
        },
        embedRecords: async (texts: readonly string[]) => { asked.vectors += 1; return doubles.embed.port(texts); },
    }, three).catch((error: unknown) => error);
    assert.deepEqual(outcome, { kind: 'committed', written: 1 }, 'committed, its finding written');
    assert.deepEqual(asked, { schema: 1, records: 1, vectors: 1 }, 'asked once');
    const [{ refused }] = await s.sql<Array<{ refused: Record<string, number> }>>`SELECT records_residue -> 'typesRefused' AS refused FROM core.documents
        WHERE project_id = ${w.projectId} AND document_id = ${written.documentId}`;
    assert.deepEqual(refused, { bound: 1 }, 'of its three proposals, two admitted and one refused past the bound');
    const created = await s.sql<Array<{ type_name: string }>>`SELECT type_name FROM core.record_types WHERE project_id = ${w.projectId} AND type_name LIKE 'test_new_%' ORDER BY type_name`;
    assert.deepEqual(created.map((t) => t.type_name), ['test_new_0', 'test_new_1'], 'admitted in their order, the last left');
    const [{ n }] = await s.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.record_types WHERE project_id = ${w.projectId} AND created_by = ${w.writer}`;
    assert.equal(n, TYPES_A_WRITER_CREATES, 'the writer at its bound');
});

// A writer one short of its bound, its stage proposing one type; another of the writer's types created while its records are asked, so
// that its insert finds the bound reached. Its section's answer holds MAX_RECORDS records, one of the type refused: the section stays
// saturated, that record counted once. @lesson -- red with the saturation read of the records the stage kept (stageThree.ts, refusing).
test('a section whose answer reached its bound stays saturated where a type refused past the writer\'s bound takes one of its records, counted once', WAITS, async () => {
    const w = await stageWorld(s);
    await writersTypes(w, Array.from({ length: TYPES_A_WRITER_CREATES - 1 }, (_, i) => `test_mine_${i}`));
    const doubles = laterDoubles([]);
    const written = await receive(s, w, { content: 'TEST The facts can be kept as findings.' });
    const three = await throughStages(s, w, written, 3, doubles);
    const note = { ...finding('a note'), type: 'test_note', fields: { label: 'TEST a label' } };
    const outcome = await runStageThree({
        ...laterPorts(w, s.db, doubles),
        model: {
            completeJson: async (call: { readonly caller: string }) => {
                if (call.caller.startsWith(SCHEMA_CALLER)) return { use: ['finding'], create: [noteOf('test_note')] };
                await writersTypes(w, ['test_meanwhile']);
                return { records: [...Array.from({ length: MAX_RECORDS - 1 }, (_, k) => finding(`fact ${k}`)), note], passages: [] };
            },
        },
    }, three);
    assert.deepEqual(outcome, { kind: 'committed', written: MAX_RECORDS - 1, recordsDropped: 1, unread: { ...UNREAD, unread: 0, inPart: 1 } }, 'its note refused, counted once');
    const [{ residue }] = await s.sql<Array<{ residue: { saturated: number; refused: number; typesRefused: Record<string, number> } }>>`SELECT records_residue AS residue
        FROM core.documents WHERE project_id = ${w.projectId} AND document_id = ${written.documentId}`;
    assert.deepEqual([residue.saturated, residue.refused, residue.typesRefused], [1, 1, { bound: 1 }], 'its section saturated, its note refused past the bound');
});

/** The visit a third stage's schema step proposes: occurrences of a site, each standing alone. */
const VISIT = {
    name: 'site_visit', standard: null, description: 'TEST A visit to a site.', fields: [{ name: 'site', type: 'string', description: 'TEST The site visited.' }],
    succession: 'each', subject: [], unit_key: [], reference: null, personal_values: [], period: null,
};

/** The types a records' call is given, as its answer's schema names them. */
const typesOf = (call: Parameters<LaterDoubles['model']['model']['completeJson']>[0]): string[] =>
    (call.schema!.schema as { properties: { records: { items: { anyOf: Array<{ properties: { type: { enum: string[] } } }> } } } }).properties.records.items.anyOf
        .map((branch) => branch.properties.type.enum[0]!);

/**
 * A third stage's model using the base vocabulary's event and creating VISIT: of a version's first passage and of its nineteenth an event,
 * and of the first a visit, each of a type its call is given, its statement naming its call; of any other passage, nothing. Its calls wait
 * for `release`, `reached` once `waiting` of them wait.
 */
function visiting(waiting: number) {
    const calls: Array<{ readonly passages: readonly number[]; readonly types: readonly string[] }> = [];
    let open!: () => void;
    let reach!: () => void;
    const gate = new Promise<void>((resolve) => { open = resolve; });
    const reached = new Promise<void>((resolve) => { reach = resolve; });
    const asked = { schema: 0 };
    return {
        calls, asked, reached, release: () => open(),
        model: {
            async completeJson(call: Parameters<LaterDoubles['model']['model']['completeJson']>[0]): Promise<unknown> {
                if (call.caller.startsWith(SCHEMA_CALLER)) {
                    asked.schema += 1;
                    return { use: ['event'], create: [VISIT] };
                }
                const types = typesOf(call);
                const passages = passagesAsked(call.prompt).map(({ ordinal }) => ordinal);
                const n = calls.push({ passages, types });
                if (n === waiting) reach();
                await gate;
                const record = (type: string, passage: number, fields: Record<string, unknown>) => ({
                    type, fields, participants: [], statement: `TEST A record of ${type}, by call ${n}.`, evidence: '', passage, event: { from: null, to: null, label: null }, attribution: [],
                });
                const [dated, first] = [passages.find((ordinal) => ordinal === 1 || ordinal === 19), passages.includes(1)];
                return {
                    records: [...(dated !== undefined && types.includes('event') ? [record('event', dated, { name: `TEST the visit of passage ${dated}`, date: '2024-03-01' })] : []),
                        ...(first && types.includes('site_visit') ? [record('site_visit', 1, { site: 'TEST the north site' })] : [])],
                    passages: [],
                };
            },
        },
    };
}

/** A document's records by their type, each its statement. */
const statementsOf = async (documentId: string) => (await s.sql<Array<{ memory_type: string; content: string }>>`SELECT memory_type, content FROM core.memories
    WHERE document_id = ${documentId} ORDER BY memory_type, content`).map((r) => [r.memory_type, r.content]);

/** A page of nineteen paragraphs of a thousand characters: two sections, eighteen passages, read three to a part, and one (records.ts). */
const LONG_PAGE = Array.from({ length: 19 }, (_, i) => `TEST Paragraph ${String(i + 1).padStart(2, '0')} ${'p'.repeat(980)}.`).join('\n\n');

// A stage of two sections, held at its records' calls while another stage creates the visit it creates, agreeing: it reads again for the
// visit alone, of the one part holding one, its events kept as first read. @lesson -- red with every part kept asked again with all
// its types (stageThree.ts, `asked`): twice the records' calls, its events of the later ones.
test('a third stage reading again for a name another stage took asks only the parts holding a record of it, for it alone, the records of every other type kept as read', WAITS, async () => {
    const w = await stageWorld(s);
    const doubles = laterDoubles([]);
    const a = await receive(s, w, { content: LONG_PAGE });
    const threeA = await throughStages(s, w, a, 3, doubles);
    const b = await receive(s, w, { content: 'TEST The south site was visited by the auditors.' });
    const threeB = await throughStages(s, w, b, 3, doubles);
    const ofA = visiting(7);
    const ofB = siteVisits(['site']);
    ofB.held.release();
    const attemptA = runStageThree({ ...laterPorts(w, s.db, doubles), model: ofA.model }, threeA);
    await reachedBy(ofA.reached, attemptA, 'document A\'s records of its two sections, after its schema step read the catalog');
    assert.deepEqual(await runStageThree({ ...laterPorts(w, s.db, doubles), model: ofB.model }, threeB), { kind: 'committed', written: 1 }, 'the control: B created the visit');
    ofA.release();
    assert.deepEqual(await attemptA, { kind: 'committed', written: 3 }, 'A committed its two events and its visit');
    assert.deepEqual(ofA.calls.slice(0, 7).flatMap((call) => call.passages).sort((x, y) => x - y), Array.from({ length: 19 }, (_, k) => k + 1), 'the control: every passage asked once');
    assert.deepEqual(ofA.calls.slice(7), [{ passages: [1, 2, 3], types: ['site_visit'] }], 'asked again: the part of the first passage, for the visit alone');
    assert.deepEqual((await statementsOf(a.documentId)).map(([type, text]) => [type, /by call (\d)/u.exec(text!)![1] === '8']),
        [['event', false], ['event', false], ['site_visit', true]], 'its events as first read, its visit of the reading again');
});

// Two stages creating one name, agreeing, the second held at its records' call while the first commits: it reads again for that name.
// Each reading answers a finding, a visit, a visit of no statement and no record's shape: each drop counted once. @lesson -- red with the
// first reading's counts of the name kept (stageThree.ts, replacing), or the reading again counting what it answered of no name (onlyOf).
test('a section read again for a name another stage took counts what it drops once: the first reading less that name, the reading again of it alone', WAITS, async () => {
    const w = await stageWorld(s);
    const doubles = laterDoubles([]);
    const a = await receive(s, w, { content: 'TEST The inspectors visited the north site in March.' });
    const threeA = await throughStages(s, w, a, 3, doubles);
    const b = await receive(s, w, { content: 'TEST The south site was visited by the auditors.' });
    const threeB = await throughStages(s, w, b, 3, doubles);
    const ofB = siteVisits(['site']);
    ofB.held.release();
    let reach!: () => void;
    let open!: () => void;
    const reached = new Promise<void>((resolve) => { reach = resolve; });
    const gate = new Promise<void>((resolve) => { open = resolve; });
    const visit = (statement: string) => ({ ...finding('a visit'), type: 'site_visit', fields: { site: 'TEST the north site' }, statement });
    const attemptA = runStageThree({
        ...laterPorts(w, s.db, doubles),
        model: {
            completeJson: async (call: { readonly caller: string }) => {
                if (call.caller.startsWith(SCHEMA_CALLER)) return { use: ['finding'], create: [VISIT] };
                reach();
                await gate;
                return { records: [finding('a fact'), visit('TEST A site was visited.'), visit(''), 'TEST no record'], passages: [] };
            },
        },
    }, threeA);
    await reachedBy(reached, attemptA, 'document A\'s records, after its schema step read the catalog');
    assert.deepEqual(await runStageThree({ ...laterPorts(w, s.db, doubles), model: ofB.model }, threeB), { kind: 'committed', written: 1 }, 'the control: B created the visit');
    open();
    assert.deepEqual(await attemptA, { kind: 'committed', written: 2, recordsDropped: 2 }, 'its finding and its visit written, the visit of no statement and the shapeless one dropped once');
    const [{ dropped }] = await s.sql<Array<{ dropped: number }>>`SELECT (records_residue ->> 'dropped')::int AS dropped FROM core.documents WHERE document_id = ${a.documentId}`;
    assert.equal(dropped, 2, 'counted once on its row');
});

// An event a catalog stores as declared under a base type's name; two stages of one writer creating one visit, the first using the event too,
// held at its records' call while the other commits: it reads again for the visit alone, its event kept as first read, under the contract it
// read. @lesson -- red with a read again taking every name a type of another origin holds of the base vocabulary: its event asked again.
test('a third stage reading again for a name another stage took keeps its records of a base name a declared type held when it read the catalog', WAITS, async () => {
    const w = await stageWorld(s);
    const event = BASE_VOCABULARY.find((t) => t.typeName === 'event')!;
    await s.sql`INSERT INTO core.record_types ${s.sql({
        project_id: w.projectId, type_name: 'event', version: 1, origin: 'declared', standard: null, description: 'TEST A type an administrator declared.',
        fields: s.sql.json(event.fields as never), unit_key: s.sql.json(event.unitKey as never), personal_values: s.sql.json(event.personalValues as never),
        period: s.sql.json(event.period as never), succession: event.succession, subject: s.sql.json(event.subject as never), reference: event.reference,
    } as never)}`;
    const doubles = laterDoubles([]);
    const a = await receive(s, w, { content: 'TEST The inspectors visited the north site in March.' });
    const threeA = await throughStages(s, w, a, 3, doubles);
    const b = await receive(s, w, { content: 'TEST The south site was visited by the auditors.' });
    const threeB = await throughStages(s, w, b, 3, doubles);
    const ofA = visiting(1);
    const ofB = siteVisits(['site']);
    ofB.held.release();
    const attemptA = runStageThree({ ...laterPorts(w, s.db, doubles), model: ofA.model }, threeA);
    await reachedBy(ofA.reached, attemptA, 'document A\'s records, after its schema step read the catalog');
    assert.deepEqual(await runStageThree({ ...laterPorts(w, s.db, doubles), model: ofB.model }, threeB), { kind: 'committed', written: 1 }, 'the control: B created the visit');
    ofA.release();
    assert.deepEqual(await attemptA, { kind: 'committed', written: 2 }, 'A committed its event and its visit');
    assert.deepEqual(ofA.calls.map((call) => call.types), [['event', 'site_visit'], ['site_visit']], 'asked again for the visit alone');
    assert.deepEqual((await statementsOf(a.documentId)).map(([type, text]) => [type, /by call (\d)/u.exec(text!)![1]]), [['event', '1'], ['site_visit', '2']]);
});

// A stage held at its records' call while another stage creates the visit it creates and an erasure moves the project's mark: its insert
// finds the name taken, and the mark it read is no longer the project's, so that it keeps nothing it extracted and reads all again.
// @lesson -- red with the attempt kept whatever its mark (stageThree.ts, `kept`): what it masked before the erasure written under the
// mark after it, its schema step asked once.
test('a third stage whose catalog and mark moved both since it read keeps nothing of its attempt: it reads all again, its schema step asked again', WAITS, async () => {
    const w = await stageWorld(s);
    const doubles = laterDoubles([]);
    const a = await receive(s, w, { content: 'TEST The inspectors visited the north site in March.' });
    const threeA = await throughStages(s, w, a, 3, doubles);
    const b = await receive(s, w, { content: 'TEST The south site was visited by the auditors.' });
    const threeB = await throughStages(s, w, b, 3, doubles);
    const ofA = visiting(1);
    const ofB = siteVisits(['site']);
    ofB.held.release();
    const attemptA = runStageThree({ ...laterPorts(w, s.db, doubles), model: ofA.model }, threeA);
    await reachedBy(ofA.reached, attemptA, 'document A\'s records, after its schema step read the catalog');
    assert.deepEqual(await runStageThree({ ...laterPorts(w, s.db, doubles), model: ofB.model }, threeB), { kind: 'committed', written: 1 }, 'the control: B created the visit');
    const before = await markOf(s, w);
    await erasePerson(s.db, { projectId: w.projectId, tags: [`[PERSON_${'ab'.repeat(8)}]`], erasureKeys: [], pieceKeys: [] }, async () => {
        throw new Error('TEST the masker is asked nothing: a person no row names is erased by her tag');
    });
    assert.ok(await markOf(s, w) > before, 'the control: the erasure moved the mark');
    ofA.release();
    assert.deepEqual(await attemptA, { kind: 'committed', written: 2 }, 'A committed');
    assert.deepEqual([ofA.asked.schema, ofA.calls.length], [2, 2], 'read all again: its schema step and its records asked again');
});

// A stage held at its records' call while another stage creates the visit it creates, its version's row then naming another source's
// fingerprint, B's -- written here by hand: no path of the product moves a version's fingerprint under one job --: its insert finds the
// name taken, and the source it read is not the row's, so that it keeps nothing it extracted and reads all again. @lesson -- red
// with the attempt kept whatever its source (stageThree.ts, `kept`): what it read of one source written under another's, its schema step
// asked once and its event of its first call.
test('a third stage whose catalog and source moved both since it read keeps nothing of its attempt: it reads all again, its records of its second calls', WAITS, async () => {
    const w = await stageWorld(s);
    const doubles = laterDoubles([]);
    const a = await receive(s, w, { content: 'TEST The inspectors visited the north site in March.' });
    const threeA = await throughStages(s, w, a, 3, doubles);
    const b = await receive(s, w, { content: 'TEST The south site was visited by the auditors.' });
    const threeB = await throughStages(s, w, b, 3, doubles);
    const ofA = visiting(1);
    const ofB = siteVisits(['site']);
    ofB.held.release();
    const attemptA = runStageThree({ ...laterPorts(w, s.db, doubles), model: ofA.model }, threeA);
    await reachedBy(ofA.reached, attemptA, 'document A\'s records, after its schema step read the catalog');
    assert.deepEqual(await runStageThree({ ...laterPorts(w, s.db, doubles), model: ofB.model }, threeB), { kind: 'committed', written: 1 }, 'the control: B created the visit');
    const sourceOf = async (documentId: string) => (await s.sql<Array<{ source: string }>>`SELECT source_fingerprint AS source FROM core.documents
        WHERE project_id = ${w.projectId} AND document_id = ${documentId}`)[0]!.source;
    const other = await sourceOf(b.documentId);
    assert.notEqual(other, await sourceOf(a.documentId), 'the control: B\'s source is another than the one A\'s stage read');
    assert.equal((await s.sql`UPDATE core.documents SET source_fingerprint = ${other} WHERE project_id = ${w.projectId} AND document_id = ${a.documentId}`).count, 1);
    ofA.release();
    assert.deepEqual(await attemptA, { kind: 'committed', written: 2 }, 'A committed');
    assert.deepEqual([ofA.asked.schema, ofA.calls.length], [2, 2], 'read all again: its schema step and its records asked again');
    assert.deepEqual((await statementsOf(a.documentId)).map(([type, text]) => [type, /by call (\d)/u.exec(text!)![1]]), [['event', '2'], ['site_visit', '2']],
        'its records of its second calls');
});

/** A type of the name given created by another writer of the world's project: the finding's contract under that name. */
const othersType = (w: Awaited<ReturnType<typeof stageWorld>>, name: string) => s.db.transaction((tx) => new StageTransaction(tx, { projectId: w.projectId } as StageJob,
    () => AT).insertTypes([], [writersType(name)], { kind: 'subject', id: w.member, document: `doc_${'e'.repeat(32)}`, class: 'person' }));

/**
 * A third stage's model using `use` and creating `create`, each records' call running `before` -- a lesson's move of the catalog --, then
 * answering `answer` whatever types it is given: each call's types, sorted, in order.
 */
function moving(use: readonly string[], create: readonly object[], answer: readonly unknown[], before: (n: number) => Promise<void>) {
    const calls: string[][] = [];
    const asked = { schema: 0 };
    return {
        calls, asked,
        model: {
            async completeJson(call: Parameters<LaterDoubles['model']['model']['completeJson']>[0]): Promise<unknown> {
                if (call.caller.startsWith(SCHEMA_CALLER)) {
                    asked.schema += 1;
                    return { use, create };
                }
                const n = calls.push(typesOf(call).sort());
                await before(n);
                return { records: answer, passages: [] };
            },
        },
    };
}

/** A record of the type given, a note's, as the records' answer writes one. */
const noteRecord = (type: string) => ({ ...finding(`a ${type}`), type, fields: { label: `TEST a ${type}` } });

// A stage creating two names, another writer creating the first while its records are asked and the second while that name's are asked
// again, each reading answering a record of every name: the second read again alone, each record counted once. @lesson -- red with the
// reading again keeping its counts of names it was not asked (stageThree.ts, onlyOf's filter): the second's record counted twice.
test('a third stage whose catalog moves twice in a row, a name at a time, reads each name again once and counts each record once', WAITS, async () => {
    const w = await stageWorld(s);
    const doubles = laterDoubles([]);
    const written = await receive(s, w, { content: 'TEST The facts can be kept as notes.' });
    const three = await throughStages(s, w, written, 3, doubles);
    const model = moving(['finding'], [noteOf('test_x'), noteOf('test_y')], [finding('a fact'), noteRecord('test_x'), noteRecord('test_y')], async (n) => {
        if (n <= 2) await othersType(w, n === 1 ? 'test_x' : 'test_y');
    });
    assert.deepEqual(await runStageThree({ ...laterPorts(w, s.db, doubles), model: model.model }, three), { kind: 'committed', written: 3 }, 'its three records, none dropped');
    assert.deepEqual(model.calls, [['finding', 'test_x', 'test_y'], ['test_x'], ['test_y']], 'each name taken read again alone');
});

// A stage whose name another writer takes while its records are asked, the project's records' switch turned off meanwhile: it keeps
// nothing it extracted, and its read again asks no model and writes no record. @lesson -- red with an attempt kept whatever the switch
// (stageThree.ts, `kept`): its visit asked again and written.
test('a third stage whose catalog moved and whose project turned its records off meanwhile writes no record', WAITS, async () => {
    const w = await stageWorld(s);
    const doubles = laterDoubles([]);
    const written = await receive(s, w, { content: 'TEST The inspectors visited the north site in March.' });
    const three = await throughStages(s, w, written, 3, doubles);
    const model = moving(['finding'], [VISIT], [finding('a fact'), { ...noteRecord('site_visit'), fields: { site: 'TEST the north site' } }], async () => {
        await othersType(w, 'site_visit');
        await s.sql`UPDATE core.projects SET record_extraction = false WHERE project_id = ${w.projectId}`;
    });
    assert.deepEqual(await runStageThree({ ...laterPorts(w, s.db, doubles), model: model.model }, three), { kind: 'committed', written: 0, unread: UNREAD }, 'committed, no record');
    assert.deepEqual([model.asked.schema, model.calls.length], [1, 1], 'nothing asked again');
    assert.deepEqual(await statementsOf(written.documentId), [], 'no record stored');
});

// A version's third stage, holding a type of a name of its own, held at its records' call while a newer version of its document is
// received and committed at its first stage. Its insert then inserts that type and its transition finds the row of another version: the
// type rolls back, the stage reads again and ends as left. @lesson -- red with the stage ending in that transaction (stageThree.ts,
// unmovedAfterWriting): its type committed beside the job's end.
test('a third stage whose version a newer one overtook commits none of the types it inserted, and ends as left', WAITS, async () => {
    const w = await stageWorld(s);
    const doubles = laterDoubles([]);
    const written = await receive(s, w, { content: 'TEST The note of a day, kept twice.' });
    const three = await throughStages(s, w, written, 3, doubles);
    let release!: () => void;
    let reach!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const reached = new Promise<void>((resolve) => { reach = resolve; });
    const attempt = runStageThree({
        ...laterPorts(w, s.db, doubles),
        model: {
            completeJson: async (call: { readonly caller: string }) => {
                if (call.caller.startsWith(SCHEMA_CALLER)) return { use: ['finding'], create: [noteOf('test_overtaken')] };
                reach();
                await gate;
                return { records: [finding('a fact kept')], passages: [] };
            },
        },
    }, three);
    await reachedBy(reached, attempt, 'its records\' call, after its schema step');
    const newer = await receive(s, w, { content: 'TEST The note of the next day.', memoryId: written.memoryId });
    assert.equal(newer.documentId, written.documentId, 'the control: a newer version of the same document');
    await throughStages(s, w, newer, 2, laterDoubles([]));
    release();
    assert.deepEqual(await attempt, { kind: 'left' });
    const [{ n }] = await s.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.record_types WHERE project_id = ${w.projectId} AND type_name = 'test_overtaken'`;
    assert.equal(n, 0, 'the type it inserted rolled back');
});


/** A third stage's doubles of eventAndVisit, its masker giving each text an entry of each of its words: a created type's unit holds some. */
const visitWithWords = (others: readonly string[] = []): LaterDoubles => ({
    ...eventAndVisit(laterDoubles([]), others),
    masker: derivedMasker({ vocabulary: (text) => [...new Set((text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
        .map((word) => `1${createHash('sha256').update(word).digest('base64url').slice(0, 20)}`))] }),
});
// A writer's two documents, the first creating the visit and the survey, the second joining the visit: the first's deletion withdraws the
// survey, which no record of another document names, with its vocabulary unit, and keeps the visit, without its text; the second's, the visit,
// whose document is gone; each gives the writer its room back. @lesson -- red with no type withdrawn (createdTypes.ts, withdrawUnnamed): the
// survey kept, the writer at its bound; red with only the types a document created taken (createdBy, named): the visit kept; red with a type
// a record names withdrawn (its NOT EXISTS): 23503; red with its text kept (its `kept`), or written over by a deletion that gave it none.
test('a document\'s deletion withdraws each automatic type it leaves with no user, with its vocabulary unit, and gives its writer the room back: one it created, one its records name whose document is gone; one another document\'s record names stays, without the text the document gave it', WAITS, async () => {
    const w = await stageWorld(s);
    await writersTypes(w, Array.from({ length: TYPES_A_WRITER_CREATES - 2 }, (_, i) => `test_mine_${i}`));
    const who = new Map<string, string>();
    const a = await receive(s, w, { content: 'TEST The inspectors visited the north site in March.' });
    who.set(a.documentId, 'A');
    assert.deepEqual((await stageThree(w, a, visitWithWords(['site_survey']))).outcome, { kind: 'committed', written: 2 }, 'the control: A created the visit and the survey');
    const b = await receive(s, w, { content: 'TEST The south site was visited in April.' });
    who.set(b.documentId, 'B');
    assert.deepEqual((await stageThree(w, b, visitWithWords())).outcome, { kind: 'committed', written: 2 }, 'the control: B\'s visit, of the type A created');
    const sites = async () => (await s.sql<Array<{ type_name: string; document: string; unit: boolean }>>`SELECT t.type_name, t.created_by_document AS document,
        EXISTS (SELECT 1 FROM core.vocabulary_units u WHERE u.project_id = t.project_id AND u.type_name = t.type_name AND u.type_version = t.version) AS unit
        FROM core.record_types t WHERE t.project_id = ${w.projectId} AND t.type_name LIKE 'site%' ORDER BY t.type_name`).map((t) => [t.type_name, who.get(t.document) ?? t.document, t.unit]);
    const own = async () => (await s.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.record_types WHERE project_id = ${w.projectId}
        AND created_by_kind = 'subject' AND created_by = ${w.writer}`)[0]!.n;
    const visit = async () => (await s.sql<Array<{ description: string; fields: Array<{ name: string; description: string }> }>>`SELECT description, fields FROM core.record_types
        WHERE project_id = ${w.projectId} AND type_name = 'site_visit'`)[0]!;
    const asked = async () => Number((await s.sql<Array<{ asked: string }>>`SELECT asked::text FROM core.upkeep_asks WHERE kind = 'root' AND target = 'record_types'`)[0]?.asked ?? 0);
    assert.deepEqual([await sites(), await own()], [[['site_survey', 'A', true], ['site_visit', 'A', true]], TYPES_A_WRITER_CREATES], 'the control: both A\'s, each with its unit; the writer at its bound');
    const before = await asked();
    // A third document whose record names the visit, A's still: its deletion gives nothing back and takes nothing of A's.
    const d = await receive(s, w, { content: 'TEST The west site was visited in June.' });
    assert.deepEqual((await stageThree(w, d, visitWithWords())).outcome, { kind: 'committed', written: 2 });
    const written = await visit();
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: d.documentId }), { erased: true });
    assert.deepEqual([await visit(), await sites()], [written, [['site_survey', 'A', true], ['site_visit', 'A', true]]], 'the text another document gave a type, whole');
    assert.ok(written.description !== REDACTED && written.fields.every((f) => f.description !== REDACTED), 'the control: a text of A\'s');
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: a.documentId }), { erased: true });
    assert.deepEqual(await sites(), [['site_visit', 'A', false]], 'the survey withdrawn with its unit; the visit, which B\'s record names, kept without its own');
    assert.deepEqual(await visit(), { description: REDACTED, fields: written.fields.map((f) => ({ ...f, description: REDACTED })) }, 'its contract, and none of the text A gave it');
    assert.deepEqual([await own(), await asked() - before], [TYPES_A_WRITER_CREATES - 1, 1], 'the writer\'s room for one back; the catalog\'s upkeep asked');
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: b.documentId }), { erased: true });
    assert.deepEqual([await sites(), await own()], [[], TYPES_A_WRITER_CREATES - 2], 'the visit withdrawn with B, its document gone: room for two');
    const c = await receive(s, w, { content: 'TEST The east site was visited and surveyed in May.' });
    who.set(c.documentId, 'C');
    assert.deepEqual((await stageThree(w, c, visitWithWords(['site_survey']))).outcome, { kind: 'committed', written: 2 });
    const [mark] = await s.sql<Array<{ mark: number; refused: Record<string, number> }>>`SELECT (records_residue ->> 'typesAtBound')::int AS mark,
        records_residue -> 'typesRefused' AS refused FROM core.documents WHERE project_id = ${w.projectId} AND document_id = ${c.documentId}`;
    assert.deepEqual([await sites(), mark], [[['site_survey', 'C', true], ['site_visit', 'C', true]], { mark: 0, refused: {} }], 'C created both in the room given back, none refused');
});

// @lesson -- red with every version of a type a deletion keeps written without its text (createdTypes.ts, withdrawUnnamed, kept's documents): the one another
// document gave lost its own; or with the catalog's upkeep asked of the types withdrawn alone: the version before, its text whole, stayed dead in the heap.
test('of a type whose versions two documents gave, both named by a record, the deletion of one takes the text it gave, asks the catalog\'s upkeep and leaves the other\'s whole', WAITS, async () => {
    const w = await stageWorld(s);
    const visited = async (content: string) => {
        const written = await receive(s, w, { content });
        assert.deepEqual((await stageThree(w, written, visitWithWords())).outcome, { kind: 'committed', written: 2 });
        return written;
    };
    const a = await visited('TEST The inspectors visited the north site in March.');
    const b = await visited('TEST The south site was visited in April.');
    await visited('TEST The west site was visited in June.');
    // The type's second version, which the second document gave and its record names; the third's names the first.
    await s.sql`INSERT INTO core.record_types (project_id, type_name, version, type_id, origin, description, fields, unit_key, succession, subject, created_by_kind, created_by, created_by_document, created_by_class)
        SELECT project_id, type_name, 2, type_id, origin, 'TEST A visit, as the second tells it.', fields, unit_key, succession, subject, created_by_kind, created_by, ${b.documentId}, created_by_class
        FROM core.record_types WHERE project_id = ${w.projectId} AND type_name = 'site_visit'`;
    await s.sql`UPDATE core.memories SET type_version = 2 WHERE project_id = ${w.projectId} AND document_id = ${b.documentId} AND memory_type = 'site_visit'`;
    const asked = async () => Number((await s.sql<Array<{ asked: string }>>`SELECT asked::text FROM core.upkeep_asks WHERE kind = 'root' AND target = 'record_types'`)[0]?.asked ?? 0);
    const texts = async () => (await s.sql<Array<{ version: number; description: string }>>`SELECT version, description FROM core.record_types WHERE project_id = ${w.projectId} AND type_name = 'site_visit' ORDER BY version`)
        .map((v) => [v.version, v.description]);
    const before = await asked();
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: a.documentId }), { erased: true });
    assert.deepEqual([await texts(), await asked() - before], [[[1, REDACTED], [2, 'TEST A visit, as the second tells it.']], 1]);
});

// A's deletion held after it locked the visit, the type A created, which B's records name: B's commit waits for that lock; the deletion,
// on a snapshot that reads no record of B's, withdraws the visit and commits; B's commit then finds its type gone, 23503 on its records'
// key, and the stage reads its catalog again, creates the visit anew and commits its records under it. @lesson -- red with that failure
// not read again (stageThree.ts, 23503): B's stage failed, its records never written.
test('a third stage whose records name a type a document\'s deletion withdraws while it commits reads its catalog again, creates the type anew and commits its records under it', WAITS, async (t) => {
    const w = await stageWorld(s);
    const a = await receive(s, w, { content: 'TEST The inspectors visited the north site in March.' });
    assert.deepEqual((await stageThree(w, a, eventAndVisit(laterDoubles([])))).outcome, { kind: 'committed', written: 2 }, 'the control: A created the visit');
    const b = await receive(s, w, { content: 'TEST The south site was visited in April.' });
    const doublesB = eventAndVisit(laterDoubles([]));
    const threeB = await throughStages(s, w, b, 3, doublesB);
    // A's deletion held in its document's cascade, the visit locked: one of A's records, which the lesson holds.
    const letGo = await held(t, s.sql, (q) => q`SELECT 1 FROM core.memories WHERE project_id = ${w.projectId} AND document_id = ${a.documentId} LIMIT 1 FOR KEY SHARE`);
    const erasing = eraseDocument(s.db, { projectId: w.projectId, documentId: a.documentId });
    await lockWaits(t, s, 1, 'A\'s deletion, in its document\'s cascade', erasing);
    const attemptB = runStageThree(laterPorts(w, s.db, doublesB), threeB);
    await lockWaits(t, s, 2, 'B\'s commit, on the visit A\'s deletion holds', attemptB);
    await letGo();
    assert.deepEqual(await erasing, { erased: true }, 'A deleted');
    assert.deepEqual(await attemptB, { kind: 'committed', written: 2 }, 'B read its catalog again and committed');
    const visits = await s.sql<Array<{ document: string; named: boolean }>>`SELECT t.created_by_document AS document,
        EXISTS (SELECT 1 FROM core.memories m WHERE m.project_id = t.project_id AND m.type_id = t.type_id AND m.document_id = ${b.documentId}) AS named
        FROM core.record_types t WHERE t.project_id = ${w.projectId} AND t.type_name = 'site_visit'`;
    assert.deepEqual(visits.map((v) => [v.document === b.documentId ? 'B' : v.document, v.named]), [['B', true]], 'the visit created anew by B, its record under it');
});
