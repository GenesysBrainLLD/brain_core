// A typed write's change rows: its stages write its document's row as any write's do, its declared type's id reaching the row with the
// records its third stage writes; a person's erasure that rewrites its records in flight or written moves the row `erased`; a follower by
// type meets it by that id. The stages run for real on a database made from the delivered DDL (testing/stageWorld.ts), no model and no
// masker. Every value is invented. Needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { renderRecords, type TypedField } from '../../../../packages/masker-wire/src/index.ts';
import type { MemoryReader } from '../../../../packages/kernel-authorization/src/index.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { runStageThree } from '../ingest/document/stageThree.ts';
import { runStageTwo } from '../ingest/document/stageTwo.ts';
import { recordTypes } from '../schema/index.ts';
import { pageOf, readChanges, type ChangeFilters } from './documentChanges.ts';
import { erasePersonRows, type ClearFormsRewrite } from './storeErasure.ts';
import { TEST_CHANGE_OWNERS } from './testing/changeOwners.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { WAITS, claimed, embedder, firstPorts, laterDoubles, laterPorts, receive, stageJob, stageWorld, type Received, type StageWorld } from './testing/stageWorld.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const HER = `[PERSON_${'a1'.repeat(8)}]`;
const BO = `[PERSON_${'b2'.repeat(8)}]`;
const TYPE_ID = `typ_${'5'.repeat(24)}`;
const FIELDS: readonly TypedField[] = [
    { name: 'berth', type: 'string', required: true }, { name: 'status', type: 'string', required: true }, { name: 'finding', type: 'string', required: false },
];

/** The world, a survey's item declared in its catalog: its berth its key, its status a state. */
async function surveyWorld(): Promise<StageWorld> {
    const w = await stageWorld(s);
    await s.db.insert(recordTypes).values({
        projectId: w.projectId, typeId: TYPE_ID, typeName: 'survey_item', version: 1, origin: 'declared', standard: null, description: 'TEST An item of a survey.',
        fields: FIELDS.map((f) => ({ ...f, description: `TEST The ${f.name}.` })), unitKey: ['berth'], personalValues: [], period: null, succession: 'state',
        subject: [['berth']],
    });
    return w;
}

/** A typed write of one record whose finding names her and him, as the masker answers it: its records and the text they render. */
function surveyed(berth: string) {
    const records = [{ berth, status: 'closed', finding: `TEST ${HER} and ${BO} found it silted.` }];
    const rendered = renderRecords('survey_item', records, FIELDS);
    return { content: rendered.text, source: 'said' as const, typed: { type: { id: TYPE_ID, version: 1 }, records, at: rendered.starts } };
}

/** A stage of the write's version run, claimed alone. */
async function stage(w: StageWorld, written: Received, n: 1 | 2 | 3) {
    const [job] = await claimed(s, [stageJob(written, n)]);
    const doubles = laterDoubles([HER, BO]);
    return n === 1 ? runStageOne(firstPorts(w, s.db, embedder()), job!) : n === 2 ? runStageTwo(laterPorts(w, s.db, doubles), job!) : runStageThree(laterPorts(w, s.db, doubles), job!);
}

/** A document's change row as a follower is told it. */
async function changeOf(documentId: string) {
    const [row] = await s.sql<Array<{ version: number; stage: number; change: string; changes: number; type_ids: string[]; type_ids_ever: string[] }>>`
        SELECT version, stage, change, changes, type_ids, type_ids_ever FROM core.document_changes WHERE document_id = ${documentId}`;
    return row === undefined ? null : { stage: row.stage, change: row.change, changes: row.changes, typeIds: row.type_ids, typeIdsEver: row.type_ids_ever };
}

/** A masker's rewrite that leaves every text as it was: she is erased by her tag. */
const asIs: ClearFormsRewrite = async (texts) => texts.map(({ text }) => ({ text, pieceKeys: [], entries: [] }));
const erase = (w: StageWorld) => erasePersonRows(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, asIs);

// @lesson -- red with a typed write's stages writing no change row, or its third stage's records written under no type id the row reads
// (documentStages.ts, insertRecords and typesNamed; stageThree.ts, typedRows' records under their version).
test('@lesson a typed write\'s stages write its document\'s change row as any write\'s, its declared type\'s id reaching the row with its third stage\'s records', WAITS, async () => {
    const w = await surveyWorld();
    const written = await receive(s, w, surveyed('Berth 1'));
    assert.equal(await changeOf(written.documentId), null, 'a receipt writes none');
    assert.equal((await stage(w, written, 1)).kind, 'committed');
    assert.deepEqual(await changeOf(written.documentId), { stage: 1, change: 'version', changes: 1, typeIds: [], typeIdsEver: [] });
    assert.equal((await stage(w, written, 2)).kind, 'committed');
    assert.deepEqual(await changeOf(written.documentId), { stage: 2, change: 'stage', changes: 2, typeIds: [], typeIdsEver: [] });
    assert.deepEqual(await stage(w, written, 3), { kind: 'committed', written: 1 });
    assert.deepEqual(await changeOf(written.documentId), { stage: 3, change: 'stage', changes: 3, typeIds: [TYPE_ID], typeIdsEver: [TYPE_ID] });
});

// @lesson -- red with the documents whose typed records in flight an erasure rewrites left out of its change rows (storeErasure.ts, herRows'
// documents, changesErased): between the stages her value goes and no follower learns that the document changed.
test('@lesson a person\'s erasure moves the change row of a typed write it rewrites to `erased`: its records in flight between the stages, its records once written', WAITS, async () => {
    const w = await surveyWorld();
    const between = await receive(s, w, surveyed('Berth 2'));
    assert.equal((await stage(w, between, 1)).kind, 'committed');
    await erase(w);
    assert.deepEqual(await changeOf(between.documentId), { stage: 1, change: 'erased', changes: 2, typeIds: [], typeIdsEver: [] }, 'in flight: no record yet, no type');
    assert.equal((await stage(w, between, 2)).kind, 'committed');
    assert.equal((await stage(w, between, 3)).kind, 'committed');
    assert.deepEqual(await changeOf(between.documentId), { stage: 3, change: 'stage', changes: 4, typeIds: [TYPE_ID], typeIdsEver: [TYPE_ID] });
    const written = await receive(s, w, surveyed('Berth 3'));
    for (const n of [1, 2, 3] as const) assert.equal((await stage(w, written, n)).kind, 'committed');
    await erase(w);
    assert.deepEqual(await changeOf(written.documentId), { stage: 3, change: 'erased', changes: 4, typeIds: [TYPE_ID], typeIdsEver: [TYPE_ID] }, 'its record kept, his');
});

// @lesson -- red with the documents of the copies an erasure takes left out of its change rows (storeErasure.ts, changesErased's `copying`): a
// copy of her value went from another write, and no follower learnt that the write changed.
test('@lesson a person\'s erasure that takes a copy of her value from another write moves that write\'s change row to `erased`', WAITS, async () => {
    const w = await surveyWorld();
    const hers = `[AMOUNT_${'d6'.repeat(8)}_1]`;
    const own = await receive(s, w, { content: `TEST ${HER} owes ${hers} for Berth 9.`, source: 'said', namespace: 'd6'.repeat(8), tier3Tags: [{ tag: hers, personal: true }] });
    for (const n of [1, 2, 3] as const) assert.equal((await stage(w, own, n)).kind, 'committed');
    const copy = `[AMOUNT_${'e7'.repeat(8)}_1]`;
    const copying = await receive(s, w, { content: `TEST The quay's notes say ${copy} for Berth 9.`, source: 'said', namespace: 'e7'.repeat(8),
        tier3Tags: [{ tag: copy, personal: true, copies: hers }] });
    for (const n of [1, 2, 3] as const) assert.equal((await stage(w, copying, n)).kind, 'committed');
    const before = (await changeOf(copying.documentId))?.change;
    await erase(w);
    assert.deepEqual([before, (await changeOf(copying.documentId))?.change], ['stage', 'erased'], 'the copy\'s write changed, its row says so');
});

/** Every change `reader` reads of the project's Space, from the start to the head. */
async function followed(w: StageWorld, reader: MemoryReader, filters: ChangeFilters) {
    let after = 0;
    const delivered: string[] = [];
    for (;;) {
        const page = pageOf(await readChanges(s.db, { reader, scope: { projectId: w.projectId, clusterIds: [w.clusterId] }, filters, after, owners: TEST_CHANGE_OWNERS }), after);
        delivered.push(...page.items.map((item) => item.documentId));
        after = page.ticket;
        if (page.head) return delivered;
    }
}

// @lesson -- red with a typed record's type id kept off its document's change row (documentChanges.ts, changeWritten's types now): a follower by
// the declared type meets none of its writes.
test('@lesson a follower by a declared type meets a typed write of it once its records are written, and a follower by another type does not', WAITS, async () => {
    const w = await surveyWorld();
    const typed = await receive(s, w, surveyed('Berth 4'));
    for (const n of [1, 2, 3] as const) assert.equal((await stage(w, typed, n)).kind, 'committed');
    const prose = await receive(s, w, { content: `TEST ${BO} surveyed the quay.` });
    for (const n of [1, 2, 3] as const) assert.equal((await stage(w, prose, n)).kind, 'committed');
    const writer: MemoryReader = { kind: 'subject', subject: w.writer };
    assert.deepEqual(await followed(w, writer, { typeIds: [TYPE_ID] }), [typed.documentId]);
    assert.deepEqual(await followed(w, writer, { typeIds: [`typ_${'6'.repeat(24)}`] }), []);
    assert.deepEqual((await followed(w, writer, {})).sort(), [typed.documentId, prose.documentId].sort(), 'the control: both, by no type');
});
