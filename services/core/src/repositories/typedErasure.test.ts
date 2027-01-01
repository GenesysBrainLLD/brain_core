// A typed write's value planted only in a record's field, reached by a person's erasure wherever it stands: before its first stage, in
// its held page's request, which the erasure ends as any page masked before it; between its stages, on its document's row beside the
// brief, rewritten, so that its third stage writes the record without her -- her name, and a value its type makes hers in a passage that
// names her not --; after a replacement, in the records of the version that replaced another. The stages run for real on a database
// made from the delivered DDL (testing/stageWorld.ts), the erasure by her tag alone (storeErasure.ts, erasePerson). Every value is
// invented. Needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { REDACTED } from '../../../../packages/gbtag/src/index.ts';
import { renderRecords, type TypedField } from '../../../../packages/masker-wire/src/index.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { runStageThree } from '../ingest/document/stageThree.ts';
import { runStageTwo } from '../ingest/document/stageTwo.ts';
import { sql } from 'drizzle-orm';
import { recordTypes } from '../schema/index.ts';
import { copiedColumn, type CopiedColumn, type CopyReader } from './copiedMaterial.ts';
import { citedIn, erasePerson, erasePersonRows, withoutOccurrences, type ClearFormsRewrite, type GiveAgain } from './storeErasure.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { claimed, embedder, firstPorts, laterDoubles, laterPorts, receive, stageJob, stageWorld, type Received, type StageWorld } from './testing/stageWorld.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

/** She is erased by her tag; no other person is named. */
const HER = `[PERSON_${'a1'.repeat(8)}]`;
const noMasker: ClearFormsRewrite = async () => { throw new Error('the masker is asked nothing: she is erased by her tag'); };

/** A survey's item as an administrator declares it: its berth its key, its status a state, what was found a text. */
const TYPE_ID = `typ_${'5'.repeat(24)}`;
const FIELDS: readonly TypedField[] = [
    { name: 'berth', type: 'string', required: true }, { name: 'status', type: 'string', required: true }, { name: 'finding', type: 'string', required: false },
];

/** The world, its type declared in its catalog. */
async function surveyWorld(): Promise<StageWorld> {
    const w = await stageWorld(s);
    await s.db.insert(recordTypes).values({
        projectId: w.projectId, typeId: TYPE_ID, typeName: 'survey_item', version: 1, origin: 'declared', standard: null, description: 'TEST An item of a survey.',
        fields: FIELDS.map((f) => ({ ...f, description: `TEST The ${f.name}.` })), unitKey: ['berth'], personalValues: [], period: null, succession: 'state',
        subject: [['berth']],
    });
    return w;
}

/** A typed write of one record whose finding names her, its value nowhere else, as the masker answers it: its records and the text they render. */
function surveyed(berth: string, replaces?: Received) {
    const records = [{ berth, status: 'closed', finding: `TEST ${HER} found it silted.` }];
    const rendered = renderRecords('survey_item', records, FIELDS);
    return {
        content: rendered.text, source: 'said' as const, typed: { type: { id: TYPE_ID, version: 1 }, records, at: rendered.starts },
        ...(replaces === undefined ? {} : { replaces: { document: replaces.documentId, version: replaces.version, because: 'changed' as const } }),
    };
}

/** A stage of the write's version run, claimed alone. */
async function stage(w: StageWorld, written: Received, n: 1 | 2 | 3) {
    const [job] = await claimed(s, [stageJob(written, n)]);
    const doubles = laterDoubles([HER]);
    return n === 1 ? runStageOne(firstPorts(w, s.db, embedder()), job!) : n === 2 ? runStageTwo(laterPorts(w, s.db, doubles), job!) : runStageThree(laterPorts(w, s.db, doubles), job!);
}

/** Every row of the write's document's stores, and its jobs' held requests, that holds her tag. */
async function holdingHer(written: Received): Promise<string[]> {
    const rows = await s.sql<Array<{ store: string }>>`
        SELECT 'documents' AS store FROM core.documents WHERE document_id = ${written.documentId} AND (typed_records::text LIKE ${`%${HER}%`} OR brief::text LIKE ${`%${HER}%`})
        UNION ALL SELECT 'passages' FROM core.passages WHERE document_id = ${written.documentId} AND text LIKE ${`%${HER}%`}
        UNION ALL SELECT 'memories' FROM core.memories WHERE document_id = ${written.documentId} AND (extracted_fields::text LIKE ${`%${HER}%`} OR content LIKE ${`%${HER}%`})
        UNION ALL SELECT 'ingest_jobs' FROM core.ingest_jobs WHERE document_id = ${written.documentId} AND request::text LIKE ${`%${HER}%`}`;
    return rows.map((r) => r.store);
}

const erase = (w: StageWorld) => erasePerson(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, noMasker);

// @lesson -- red with a typed write's records in flight left out of the erasure (storeErasure.ts, herRows' documents and documentAfter's
// typedRecords): between its stages her value stood on the document's row, and its third stage wrote the record with her in its field.
test('@lesson a value planted only in a typed record\'s field is reached by her erasure wherever it stands: its page held before its first stage, ended; its record in flight between its stages, of her alone, gone, the third stage writing none of her; the records of a version that replaced another', async () => {
    const w = await surveyWorld();
    // Before its first stage: the held page names her, and the erasure ends it as any page masked before it; nothing of it is written.
    const early = await receive(s, w, surveyed('Berth 1'));
    assert.deepEqual(await holdingHer(early), ['ingest_jobs'], 'the control: her value in the held page\'s request');
    await erase(w);
    await stage(w, early, 1);
    assert.deepEqual(await holdingHer(early), [], 'before stage 1: nothing of her anywhere');
    // Between its stages: her value on the document's row beside the brief, its record of her alone gone; its later stages write none.
    const between = await receive(s, w, surveyed('Berth 2'));
    assert.equal((await stage(w, between, 1)).kind, 'committed');
    assert.deepEqual((await holdingHer(between)).sort(), ['documents', 'passages'], 'the control: her value in flight and in the passage');
    await erase(w);
    assert.deepEqual(await holdingHer(between), [], 'between stages: her value gone wherever it stood');
    assert.equal((await stage(w, between, 2)).kind, 'committed');
    assert.equal((await stage(w, between, 3)).kind, 'committed');
    assert.deepEqual([...await s.sql`SELECT memory_id FROM core.memories WHERE document_id = ${between.documentId}`], [], 'no record of her alone written');
    // After a replacement: a version that replaced another names her in its record's field, and the erasure reaches it there.
    const first = await receive(s, w, surveyed('Berth 3'));
    for (const n of [1, 2, 3] as const) assert.equal((await stage(w, first, n)).kind, 'committed');
    const replacing = await receive(s, w, surveyed('Berth 3', first));
    for (const n of [1, 2, 3] as const) assert.equal((await stage(w, replacing, n)).kind, 'committed');
    assert.deepEqual((await holdingHer(replacing)).sort(), ['memories', 'passages'], 'the control: her value in the replacing version\'s record and passage');
    await erase(w);
    assert.deepEqual([await holdingHer(first), await holdingHer(replacing)], [[], []], 'after a replacement: nothing of her in either');
});

/** A debt's item as an administrator declares it, the amount due its debtor's: a personal value of the type. */
const DEBT_ID = `typ_${'6'.repeat(24)}`;
const DEBT_FIELDS: readonly TypedField[] = [
    { name: 'berth', type: 'string', required: true }, { name: 'debtor', type: 'entity', required: true }, { name: 'surveyor', type: 'entity', required: false },
    { name: 'notes', type: 'string', required: false }, { name: 'due', type: 'amount', required: true },
];
/** Another person the record names, the surveyor: a value of a record of two persons is hers by its type's decision alone. */
const BO = `[PERSON_${'b1'.repeat(8)}]`;
/** A company, a debtor that is no person: a record naming none attributes nothing, and keeps its values. */
const COMPANY = `[ORGANIZATION_${'c1'.repeat(8)}]`;

// @lesson -- red with a typed write's records in flight attributed by nobody (storeErasure.ts, inFlightValues): her amount, in a passage that
// names her not, stood on the document's row past her erasure, its third stage writing it, and no report named it for the dictionary's reseal.
test('@lesson between a typed write\'s stages, a value its type makes hers is reached by her erasure in the record in flight, though the passage it stands in names her not: reported hers, the third stage writing [REDACTED]; a record that names her not keeps its own', async () => {
    const w = await stageWorld(s);
    const debt = (projectId: string) => s.db.insert(recordTypes).values({
        projectId, typeId: DEBT_ID, typeName: 'debt_item', version: 1, origin: 'declared', standard: null, description: 'TEST A debt of a berth.',
        fields: DEBT_FIELDS.map((f) => ({ ...f, description: `TEST The ${f.name}.` })), unitKey: ['berth'], personalValues: [{ field: 'due', person: 'debtor' }],
        period: null, succession: 'state', subject: [['berth']],
    });
    // The type's id and version are another project's too, as a catalog's ids are its own: the erasure reads its project's alone.
    await debt(w.projectId);
    await debt((await stageWorld(s)).projectId);
    const namespace = 'b2'.repeat(8);
    const amount = `[AMOUNT_${namespace}_1]`;
    const theirs = `[AMOUNT_${namespace}_2]`;
    // Its notes long enough that the amount due stands in a passage of its own (cut.ts, PASSAGE_UNITS); and a record of a company's debt.
    const records = [{ berth: 'Berth 4', debtor: HER, surveyor: BO, notes: `TEST ${'The survey of the berth went on through the day. '.repeat(24)}`, due: amount },
        { berth: 'Berth 5', debtor: COMPANY, due: theirs }];
    const rendered = renderRecords('debt_item', records, DEBT_FIELDS);
    const written = await receive(s, w, { content: rendered.text, source: 'said', namespace, tier3Tags: [{ tag: amount, personal: true }, { tag: theirs, personal: false }],
        typed: { type: { id: DEBT_ID, version: 1 }, records, at: rendered.starts } });
    assert.equal((await stage(w, written, 1)).kind, 'committed');
    const passages = await s.sql<Array<{ text: string }>>`SELECT text FROM core.passages WHERE document_id = ${written.documentId} ORDER BY ordinal`;
    assert.ok(passages.some((p) => p.text.includes(amount) && !p.text.includes(HER)), `the control: the amount in a passage that names her not: ${JSON.stringify(passages.map((p) => p.text.length))}`);
    const report = await erase(w).catch((error: Error) => assert.fail(`the erasure reads a version of its own project's catalog: ${error.message.slice(0, 200)}`));
    assert.ok(report.valuesHers.includes(amount), `reported hers by the type's decision, for the dictionary's reseal: ${JSON.stringify(report)}`);
    const [inFlight] = await s.sql<Array<{ typed: string }>>`SELECT typed_records::text AS typed FROM core.documents WHERE document_id = ${written.documentId}`;
    assert.ok(!inFlight!.typed.includes(amount) && !inFlight!.typed.includes(HER) && inFlight!.typed.includes(BO) && inFlight!.typed.includes(theirs), inFlight!.typed);
    assert.ok(!report.valuesHers.includes(theirs) && !report.valuesUnowned.includes(theirs), 'the company\'s amount is no value of hers');
    assert.equal((await stage(w, written, 2)).kind, 'committed');
    assert.equal((await stage(w, written, 3)).kind, 'committed');
    const written3 = await s.sql<Array<{ fields: Record<string, string> }>>`SELECT extracted_fields AS fields FROM core.memories WHERE document_id = ${written.documentId}
        ORDER BY extracted_fields ->> 'berth'`;
    assert.deepEqual(written3.map((r) => [r.fields.debtor, r.fields.surveyor ?? null, r.fields.due]), [['[REDACTED]', BO, '[REDACTED]'], [COMPANY, null, theirs]],
        JSON.stringify(written3));
});

// @lesson -- red with a typed record's values told by its text alone (storeErasure.ts, standingWithHer's `byType`), in flight (inFlightValues) or written (herRows): no line of
// the amount names anybody, its type does, and what she owes stays beside her name's [REDACTED]; red with what the type says held back where the record names another place; red with it
// given to her wherever the record names her: another's goes; red with the type read of another version, which gives the amount to the surveyor, or of any project; and red with it told
// of a record whose passage holds another's name in clear.
test('@lesson an amount whose type gives it to her, her name read as a place\'s: her erasure takes it from the record, in flight and written; one it gives to another name stays', async () => {
    const [herAsPlace, otherPlace] = [HER, BO.replace('b1b1', 'd1d1')].map((tag) => tag.replace('PERSON', 'LOCATION')) as [string, string];
    for (const written3 of [false, true]) {
        const w = await stageWorld(s);
        for (const [projectId, version, person] of [[w.projectId, 1, 'debtor'], [w.projectId, 2, 'surveyor'], [(await stageWorld(s)).projectId, 1, 'surveyor']] as const) await s.db.insert(recordTypes).values({
            projectId, typeId: DEBT_ID, typeName: 'debt_item', version, origin: 'declared', standard: null, description: 'TEST A debt of a berth.',
            fields: DEBT_FIELDS.map((f) => ({ ...f, description: `TEST The ${f.name}.` })), unitKey: ['berth'], personalValues: [{ field: 'due', person }],
            period: null, succession: 'state', subject: [['berth']],
        });
        const namespace = 'b7'.repeat(8), [hers, theirs] = [`[AMOUNT_${namespace}_1]`, `[AMOUNT_${namespace}_2]`];
        const records = [{ berth: 'Berth 4', debtor: herAsPlace, surveyor: BO, notes: `TEST Moored beside ${otherPlace}.`, due: hers }, { berth: 'Berth 5', debtor: otherPlace, surveyor: BO, notes: `TEST ${herAsPlace} saw it.`, due: theirs }];
        const rendered = renderRecords('debt_item', records, DEBT_FIELDS);
        const written = await receive(s, w, { content: rendered.text, source: 'said', namespace, tier3Tags: [hers, theirs].map((tag) => ({ tag, personal: false })),
            typed: { type: { id: DEBT_ID, version: 1 }, records, at: rendered.starts } });
        for (const n of [1, 2, 3] as const) if (n === 1 || written3) assert.equal((await stage(w, written, n)).kind, 'committed');
        const report = await erasePersonRows(s.db, { projectId: w.projectId, tags: [HER, herAsPlace], erasureKeys: [], pieceKeys: [] }, noMasker);
        for (const n of [2, 3] as const) if (!written3) assert.equal((await stage(w, written, n)).kind, 'committed');
        const rows = await s.sql<Array<{ fields: Record<string, string> }>>`SELECT extracted_fields AS fields FROM core.memories WHERE document_id = ${written.documentId} ORDER BY extracted_fields ->> 'berth'`;
        assert.deepEqual(rows.map((r) => [r.fields.debtor, r.fields.due]), [[REDACTED, REDACTED], [otherPlace, theirs]], written3 ? 'written' : 'in flight');
        assert.deepEqual(report.valuesHers, [hers], 'reported hers, for the dictionary\'s reseal');
        const passages = (await s.sql<Array<{ text: string }>>`SELECT text FROM core.passages WHERE document_id = ${written.documentId}`).map((p) => p.text).join('\n');
        assert.deepEqual([passages.includes(hers), passages.includes(theirs)], [false, true], 'and from the passage its record cites');
    }
    // In flight, its passage holding another's name in clear: nothing is told, since who else the amount may belong to no tag shows.
    const w = await stageWorld(s), namespace = 'b8'.repeat(8), amount = `[AMOUNT_${namespace}_1]`;
    await s.db.insert(recordTypes).values({
        projectId: w.projectId, typeId: DEBT_ID, typeName: 'debt_item', version: 1, origin: 'declared', standard: null, description: 'TEST A debt of a berth.',
        fields: DEBT_FIELDS.map((f) => ({ ...f, description: `TEST The ${f.name}.` })), unitKey: ['berth'], personalValues: [{ field: 'due', person: 'debtor' }], period: null, succession: 'state', subject: [['berth']],
    });
    const records = [{ berth: 'Berth 4', debtor: herAsPlace, surveyor: BO, notes: 'TEST Cleo saw it.', due: amount }], rendered = renderRecords('debt_item', records, DEBT_FIELDS);
    const written = await receive(s, w, { content: rendered.text, source: 'said', namespace, tier3Tags: [{ tag: amount, personal: false }], erasureKeys: [`ek1_${'6'.repeat(64)}`],
        typed: { type: { id: DEBT_ID, version: 1 }, records, at: rendered.starts } });
    assert.equal((await stage(w, written, 1)).kind, 'committed');
    const report = await erasePersonRows(s.db, { projectId: w.projectId, tags: [HER, herAsPlace], erasureKeys: [], pieceKeys: [] }, noMasker);
    const [inFlight] = await s.sql<Array<{ due: string }>>`SELECT typed_records -> 'records' -> 0 -> 'fields' ->> 'due' AS due FROM core.documents WHERE document_id = ${written.documentId}`;
    assert.deepEqual([report.valuesHers, inFlight?.due], [[], amount], 'another\'s name in clear');
});

/** A pledge, its amount due before its notes: the passage its record cites holds the amount, a later one her name. */
const PLEDGE_ID = `typ_${'7'.repeat(24)}`;
const PLEDGE_FIELDS: readonly TypedField[] = [
    { name: 'berth', type: 'string', required: true }, { name: 'debtor', type: 'entity', required: true }, { name: 'due', type: 'amount', required: true },
    { name: 'notes', type: 'string', required: false },
];

// @lesson -- red with a record in flight attributed under its document's marks, which a typed write leaves empty, not its cited passage's
// (storeErasure.ts, herRows' marks and inFlightValues): the type gives the amount to a company, nobody's, and the masker's mark that it is a
// person's, which its stage 3 reads, goes unread: it stays, hers, past her erasure.
test('@lesson between a typed write\'s stages, a value the masker marked a person\'s, in the passage the record cites, is hers where the record names her alone, as its third stage reads it: reported hers and written [REDACTED]', async () => {
    const w = await stageWorld(s);
    await s.db.insert(recordTypes).values({
        projectId: w.projectId, typeId: PLEDGE_ID, typeName: 'pledge_item', version: 1, origin: 'declared', standard: null, description: 'TEST A pledge of a berth.',
        fields: PLEDGE_FIELDS.map((f) => ({ ...f, description: `TEST The ${f.name}.` })), unitKey: ['berth'], personalValues: [{ field: 'due', person: 'debtor' }],
        period: null, succession: 'state', subject: [['berth']],
    });
    const namespace = 'b3'.repeat(8);
    const amount = `[AMOUNT_${namespace}_1]`;
    const records = [{ berth: 'Berth 6', debtor: COMPANY, due: amount, notes: `TEST ${'The pledge was read out at the quay. '.repeat(36)}Signed by ${HER}.` }];
    const rendered = renderRecords('pledge_item', records, PLEDGE_FIELDS);
    const written = await receive(s, w, { content: rendered.text, source: 'said', namespace, tier3Tags: [{ tag: amount, personal: true }],
        typed: { type: { id: PLEDGE_ID, version: 1 }, records, at: rendered.starts } });
    assert.equal((await stage(w, written, 1)).kind, 'committed');
    const passages = await s.sql<Array<{ text: string; marks: string[] }>>`SELECT text, personal_tags AS marks FROM core.passages WHERE document_id = ${written.documentId} ORDER BY ordinal`;
    assert.ok(passages[0]!.text.includes(amount) && passages[0]!.marks.includes(amount) && !passages[0]!.text.includes(HER) && passages.at(-1)!.text.includes(HER),
        `the control: the amount marked in the passage the record cites, her name in a later one: ${JSON.stringify(passages.map((p) => [p.text.length, p.marks]))}`);
    const report = await erase(w);
    assert.ok(report.valuesHers.includes(amount), `reported hers by the masker's mark, as its third stage reads it: ${JSON.stringify(report)}`);
    assert.equal((await stage(w, written, 2)).kind, 'committed');
    assert.equal((await stage(w, written, 3)).kind, 'committed');
    const [record] = await s.sql<Array<{ fields: Record<string, string> }>>`SELECT extracted_fields AS fields FROM core.memories WHERE document_id = ${written.documentId}`;
    assert.deepEqual([record?.fields.debtor, record?.fields.due], [COMPANY, '[REDACTED]'], JSON.stringify(record));
});

/** A survey whose field's name holds a word of her name, which its declaration's masking missed: her erasure renames it. */
const NOTED_ID = `typ_${'8'.repeat(24)}`;
const NOTED_FIELDS: readonly TypedField[] = [
    { name: 'berth', type: 'string', required: true }, { name: 'odalys_notes', type: 'string', required: false }, { name: 'finding', type: 'string', required: false },
];
const ODALYS_KEY = `ek1_${'d'.repeat(64)}`;
/** The masker as it rewrites a text holding a word of hers in clear: written [REDACTED]. */
const rewritesOdalys: ClearFormsRewrite = async (texts) => texts.map(({ text }) => ({ text: text.replaceAll(/odalys/giu, '[REDACTED]'), pieceKeys: [], entries: [] }));

// @lesson -- red with the catalog's renames followed by the records written alone (storeErasure.ts, documentsHolding's inFlightOf and the
// followed versions' typed_records), or by their fields' keys alone (linesRenamed, headsRenamed, linesAfter): a record, in flight or written,
// kept the field's name holding hers in its lines, its passage and its table's cells, and the digest of those lines; and red with every record
// of the version voided, or a write it rewrote keeping its change row (renamedWrites): one of no such field lost its proof, followers no news.
test('@lesson a field\'s name her erasure renames in the catalog is renamed in a typed write\'s records, in flight and written, though they name her not: their fields, their lines, their passages and their tables\' cells, each record\'s digest taken and its write\'s change row erased; a record of no such field keeps both', async () => {
    const w = await stageWorld(s);
    await s.db.insert(recordTypes).values({
        projectId: w.projectId, typeId: NOTED_ID, typeName: 'berth_survey', version: 1, origin: 'declared', standard: null, description: 'TEST A survey of a berth.',
        fields: NOTED_FIELDS.map((f) => ({ ...f, description: `TEST The ${f.name.replace('_', ' ')}.` })), unitKey: ['berth'], personalValues: [], period: null,
        succession: 'state', subject: [['berth']],
    });
    const write = (berth: string, notes = true) => {
        const records = [notes ? { berth, odalys_notes: 'TEST quiet | calm | deep', finding: 'TEST silted' } : { berth, finding: 'TEST dredged' }];
        const rendered = renderRecords('berth_survey', records, NOTED_FIELDS);
        return { content: rendered.text, source: 'said' as const, typed: { type: { id: NOTED_ID, version: 1 }, records, at: rendered.starts, macs: [MAC_A] } };
    };
    const written = await receive(s, w, write('Berth 4'));
    for (const n of [1, 2, 3] as const) assert.equal((await stage(w, written, n)).kind, 'committed');
    const plain = await receive(s, w, write('Berth 6', false));
    for (const n of [1, 2, 3] as const) assert.equal((await stage(w, plain, n)).kind, 'committed');
    const between = await receive(s, w, write('Berth 5'));
    assert.equal((await stage(w, between, 1)).kind, 'committed');
    const change = async (doc: Received) => (await s.sql<Array<{ change: string }>>`SELECT change FROM core.document_changes WHERE document_id = ${doc.documentId}`)[0]?.change;
    const report = await erasePerson(s.db, { projectId: w.projectId, tags: [], erasureKeys: [ODALYS_KEY], pieceKeys: [] }, rewritesOdalys);
    assert.deepEqual([await change(written), await change(between), await change(plain)], ['erased', 'erased', 'stage'], 'the writes rewritten told so, the other not');
    const [kept] = await s.sql<Array<{ mac: string; span: string | null }>>`SELECT record_mac AS mac, evidence_span::text AS span FROM core.memories WHERE document_id = ${plain.documentId}`;
    assert.deepEqual([kept!.mac, kept!.span !== null], [`0:${MAC_A}`, true], 'a record of no renamed field keeps its digest and its span');
    assert.deepEqual(report.renamed, { types: [], fields: 1 }, 'the control: the catalog renamed the field');
    const [inFlight] = await s.sql<Array<{ typed: string }>>`SELECT typed_records::text AS typed FROM core.documents WHERE document_id = ${between.documentId}`;
    assert.ok(!/odalys/iu.test(inFlight!.typed) && !inFlight!.typed.includes('"mac"'), inFlight!.typed);
    assert.equal((await stage(w, between, 2)).kind, 'committed');
    assert.equal((await stage(w, between, 3)).kind, 'committed');
    for (const doc of [written, between]) {
        const [record] = await s.sql<Array<{ fields: Record<string, string>; lines: string; mac: string }>>`SELECT extracted_fields AS fields,
            concat_ws(' ', content, evidence) AS lines, record_mac AS mac FROM core.memories WHERE document_id = ${doc.documentId}`;
        const texts = (await s.sql<Array<{ text: string }>>`SELECT text FROM core.passages WHERE document_id = ${doc.documentId}`).map((p) => p.text).join(' ');
        assert.deepEqual([Object.keys(record?.fields ?? {}).sort(), /odalys/iu.test(record!.lines), /odalys/iu.test(texts), record!.mac],
            [['berth', 'finding', 'redacted_1'], false, false, '0:'], JSON.stringify({ record, texts }));
        assert.ok(record!.lines.includes('redacted_1: TEST quiet | calm | deep') && texts.includes('redacted_1: TEST quiet | calm | deep'), 'the line renamed, its value kept');
        const cells = (await s.sql<Array<{ cells: string[] }>>`SELECT cells FROM core.table_lines WHERE document_id = ${doc.documentId}`).map((l) => l.cells);
        assert.deepEqual(cells, [['redacted_1: TEST quiet', 'calm', 'deep']], 'the value read as a row of cells, its first cell renamed');
    }
});

// @lesson -- red with a write in flight of a version locked by the erasure only where a field is renamed (storeErasure.ts, documentsHolding):
// a type whose name alone holds hers kept it in the head of each passage of its writes in flight, and of those its third stage wrote.
test('@lesson a type\'s name her erasure renames in the catalog, no field renamed, is renamed in the head of every passage of its writes, in flight and written, each record\'s digest kept', async () => {
    const w = await stageWorld(s);
    const minutesId = `typ_${'7'.repeat(24)}`;
    const fields: readonly TypedField[] = [{ name: 'berth', type: 'string', required: true }, { name: 'finding', type: 'string', required: false }];
    await s.db.insert(recordTypes).values({
        projectId: w.projectId, typeId: minutesId, typeName: 'odalys_minutes', version: 1, origin: 'declared', standard: null, description: 'TEST Minutes of a berth.',
        fields: fields.map((f) => ({ ...f, description: 'TEST The field.' })), unitKey: ['berth'], personalValues: [], period: null, succession: 'state', subject: [['berth']],
    });
    const write = (berth: string) => {
        const records = [{ berth, finding: 'TEST silted' }];
        const rendered = renderRecords('odalys_minutes', records, fields);
        return { content: rendered.text, source: 'said' as const, typed: { type: { id: minutesId, version: 1 }, records, at: rendered.starts, macs: [MAC_A] } };
    };
    const written = await receive(s, w, write('Berth 4'));
    for (const n of [1, 2, 3] as const) assert.equal((await stage(w, written, n)).kind, 'committed');
    const between = await receive(s, w, write('Berth 5'));
    assert.equal((await stage(w, between, 1)).kind, 'committed');
    const report = await erasePerson(s.db, { projectId: w.projectId, tags: [], erasureKeys: [ODALYS_KEY], pieceKeys: [] }, rewritesOdalys);
    assert.deepEqual(report.renamed, { types: ['redacted_1'], fields: 0 }, 'the control: the catalog renamed the type alone');
    for (const n of [2, 3] as const) assert.equal((await stage(w, between, n)).kind, 'committed');
    for (const doc of [written, between]) {
        const texts = (await s.sql<Array<{ text: string }>>`SELECT text FROM core.passages WHERE document_id = ${doc.documentId} ORDER BY ordinal`).map((p) => p.text);
        const records = await s.sql<Array<{ type: string; mac: string }>>`SELECT memory_type AS type, record_mac AS mac FROM core.memories WHERE document_id = ${doc.documentId}`;
        assert.deepEqual([texts.some((text) => /odalys/iu.test(text)), texts[0]!.startsWith('redacted_1 1\n'), records.map((r) => [r.type, r.mac])],
            [false, true, [['redacted_1', `0:${MAC_A}`]]], JSON.stringify({ texts, records }));
    }
});

/** The masker's reseal as a double: each value given again under its counter past a hundred, the world's dictionary a stand-in it leaves. */
const given: Array<{ namespace: string; tags: readonly string[] }> = [];
const giveAgain: GiveAgain = async (_tx, namespace, tags) => {
    given.push({ namespace, tags });
    return tags.map((tag) => tag.replace(/_([0-9]+)\]$/u, (_all, n: string) => `_${Number(n) + 100}]`));
};

/** Every row of the write's document that holds `tag`: its passages, its records, its records in flight. */
async function holding(written: Received, tag: string): Promise<string[]> {
    const rows = await s.sql<Array<{ store: string }>>`
        SELECT 'documents' AS store FROM core.documents WHERE document_id = ${written.documentId} AND typed_records::text LIKE ${`%${tag}%`}
        UNION ALL SELECT 'passages' FROM core.passages WHERE document_id = ${written.documentId} AND text LIKE ${`%${tag}%`}
        UNION ALL SELECT 'memories' FROM core.memories WHERE document_id = ${written.documentId} AND (extracted_fields::text LIKE ${`%${tag}%`} OR content LIKE ${`%${tag}%`})`;
    return rows.map((r) => r.store);
}

// @lesson -- red with a typed write's records in flight rewritten by the values of every record that names her (storeErasure.ts, documentAfter,
// each record's own), with a value of hers that another row still holds left in its tag or written [REDACTED] there (givenAgain), or with the
// occurrences of a passage read by its own attribution alone where records cite it (withoutOccurrences): his amount, equal to hers, goes too.
for (const after of [1, 2, 3] as const) test(`@lesson two persons' amounts written alike, one tag, her erasure after stage ${after}: his record keeps the amount under a tag given again, hers goes, her tag stands nowhere; amounts written apart, nothing given again`, async () => {
    for (const shared of [true, false]) {
        const w = await stageWorld(s);
        await s.db.insert(recordTypes).values({
            projectId: w.projectId, typeId: DEBT_ID, typeName: 'debt_item', version: 1, origin: 'declared', standard: null, description: 'TEST A debt.',
            fields: DEBT_FIELDS.map((f) => ({ ...f, description: 'TEST The field.' })), unitKey: ['berth'], personalValues: [{ field: 'due', person: 'debtor' }],
            period: null, succession: 'state', subject: [['berth']],
        });
        const namespace = 'c4'.repeat(8);
        const one = `[AMOUNT_${namespace}_1]`;
        const two = shared ? one : `[AMOUNT_${namespace}_2]`;
        const records = [{ berth: 'North', debtor: HER, due: one }, { berth: 'South', debtor: BO, due: two }];
        const rendered = renderRecords('debt_item', records, DEBT_FIELDS);
        const written = await receive(s, w, {
            content: rendered.text, source: 'said', namespace, tier3Tags: [...new Set([one, two])].map((tag) => ({ tag, personal: false })),
            typed: { type: { id: DEBT_ID, version: 1 }, records, at: rendered.starts },
        });
        for (let n = 1; n <= after; n += 1) assert.equal((await stage(w, written, n as 1 | 2 | 3)).kind, 'committed');
        given.length = 0;
        await erasePersonRows(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, noMasker, undefined, { giveAgain });
        for (let n = after + 1; n <= 3; n += 1) assert.equal((await stage(w, written, n as 1 | 2 | 3)).kind, 'committed');
        const rows = await s.sql<Array<{ fields: { berth: string; due: string } }>>`SELECT extracted_fields AS fields FROM core.memories WHERE document_id = ${written.documentId}`;
        const south = rows.find((r) => r.fields.berth === 'South')?.fields.due;
        const again = `[AMOUNT_${namespace}_101]`;
        // Hers, of her alone, goes at whatever stage the erasure meets it.
        assert.deepEqual([south, rows.filter((r) => r.fields.berth === 'North').map((r) => r.fields.due)], [shared ? again : two, []], `after stage ${after}, shared ${shared}`);
        assert.deepEqual(given, shared ? [{ namespace, tags: [one] }] : [], 'given again only where another holds it');
        assert.deepEqual(await holding(written, one), [], 'her tag stands nowhere');
        assert.deepEqual((await holding(written, shared ? again : two)).sort(), ['memories', 'passages'], 'his amount in his record and his passage');
    }
});

// @lesson -- red with a passage's occurrences of a value read by its own attribution alone where records cite them (storeErasure.ts,
// withoutOccurrences), with a written record's evidence read in UTF-16 units rather than its characters, or a record whose span an earlier
// erasure took placed nowhere (citedIn, onceIn): his occurrence of a value they share goes with her, or hers stays.
test('@lesson a passage two persons\' records cite, one value in both: her occurrence goes, his stays, each by the record whose stretch holds it -- its span, or its evidence found once where its span was taken --; one of no record by the passage\'s own attribution', () => {
    const value = `[AMOUNT_${'d4'.repeat(8)}_1]`;
    const text = `TEST \u{1F4C4} North owes ${value} to ${HER}. South owes ${value} to ${BO}. A third ${value} no record cites.`;
    const p = { documentId: `doc_${'e'.repeat(32)}`, ordinal: 1, text };
    const sentence = (who: string) => { const start = text.indexOf(who === HER ? 'North' : 'South'); return text.slice(start, text.indexOf('.', start) + 1); };
    const at = (part: string) => [...text.slice(0, text.indexOf(part))].length;
    const span = (part: string) => `[${at(part)},${at(part) + [...part].length})`;
    const written = [
        { documentId: p.documentId, passageOrdinal: 1, evidenceSpan: span(sentence(HER)), valueSubjects: { [value]: [HER] }, tags: [HER], erasureKeys: [] },
        { documentId: p.documentId, passageOrdinal: 1, evidenceSpan: span(sentence(BO)), valueSubjects: { [value]: [BO] }, tags: [BO], erasureKeys: [] },
    ];
    const erasure = { projectId: 'prj_test', tags: [HER], erasureKeys: [], pieceKeys: [] };
    const cited = citedIn(p, written, [], erasure);
    assert.equal(withoutOccurrences(text, new Set([value]), cited), text.replace(`owes ${value} to ${HER}`, `owes ${REDACTED} to ${HER}`).replace(`third ${value}`, `third ${REDACTED}`));
    assert.equal(withoutOccurrences(text, new Set(), cited), text.replace(`owes ${value} to ${HER}`, `owes ${REDACTED} to ${HER}`), 'one of no record by the passage\'s own: kept');
    const hers = cited.find((c) => c.goes.size > 0)!;
    assert.equal(withoutOccurrences(text, new Set(), [...cited, { start: hers.start, end: hers.end, goes: new Set<string>() }]), text,
        'a stretch of another record over hers, giving it to no one of hers: the occurrence both hold is kept');
    const unspanned = written.map((r, i) => ({ ...r, evidenceSpan: null, evidence: sentence(i === 0 ? HER : BO) }));
    assert.equal(withoutOccurrences(text, new Set(), citedIn(p, unspanned, [], erasure)), text.replace(`owes ${value} to ${HER}`, `owes ${REDACTED} to ${HER}`),
        'their spans taken: each found again by its evidence, once in the text');
});

// @lesson -- red with every occurrence of a value given again renamed in a passage her rewrite did not read (storeErasure.ts, givenAgain's
// occurrences by the keepers' stretches): her amount, cut into a passage that names her not by her long notes, would read as his.
for (const after of [1, 3] as const) test(`@lesson her amount cut into a passage that names her not, his alike in his own, her erasure after stage ${after}: his keeps it under the tag given again, hers there goes [REDACTED]`, async () => {
    const w = await stageWorld(s);
    await s.db.insert(recordTypes).values({
        projectId: w.projectId, typeId: DEBT_ID, typeName: 'debt_item', version: 1, origin: 'declared', standard: null, description: 'TEST A debt.',
        fields: DEBT_FIELDS.map((f) => ({ ...f, description: 'TEST The field.' })), unitKey: ['berth'], personalValues: [{ field: 'due', person: 'debtor' }],
        period: null, succession: 'state', subject: [['berth']],
    });
    const namespace = 'c5'.repeat(8);
    const one = `[AMOUNT_${namespace}_1]`;
    const records = [{ berth: 'North', debtor: HER, notes: `TEST ${'The survey of the berth went on through the day. '.repeat(24)}`, due: one }, { berth: 'South', debtor: BO, due: one }];
    const rendered = renderRecords('debt_item', records, DEBT_FIELDS);
    const written = await receive(s, w, {
        content: rendered.text, source: 'said', namespace, tier3Tags: [{ tag: one, personal: false }], typed: { type: { id: DEBT_ID, version: 1 }, records, at: rendered.starts },
    });
    for (let n = 1; n <= after; n += 1) assert.equal((await stage(w, written, n as 1 | 2 | 3)).kind, 'committed');
    const apart = await s.sql<Array<{ text: string }>>`SELECT text FROM core.passages WHERE document_id = ${written.documentId} AND text LIKE ${`%${one}%`} AND text NOT LIKE ${`%${HER}%`}
        AND text NOT LIKE ${`%${BO}%`}`;
    assert.equal(apart.length, 1, 'the control: her amount in a passage that names nobody');
    await erasePersonRows(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, noMasker, undefined, { giveAgain });
    for (let n = after + 1; n <= 3; n += 1) assert.equal((await stage(w, written, n as 1 | 2 | 3)).kind, 'committed');
    const again = `[AMOUNT_${namespace}_101]`;
    const texts = (await s.sql<Array<{ text: string }>>`SELECT text FROM core.passages WHERE document_id = ${written.documentId} ORDER BY ordinal`).map((p) => p.text);
    assert.deepEqual(texts.filter((text) => text.includes(again)).map((text) => text.includes(BO)), [true], 'his passage alone holds the tag given again');
    assert.ok(texts.some((text) => !text.includes(BO) && text.includes(`due: ${REDACTED}`)), 'hers there written [REDACTED]');
    assert.deepEqual(await holding(written, one), []);
});

// @lesson -- red with a typed record's digest kept where her erasure rewrote its lines (storeErasure.ts, recordAfter's recordMac, documentAfter's
// macsVoided): a source would bind lines its digest no longer proves, and the masker refuse every answer that read the record.
test('@lesson a typed record whose lines her erasure rewrites keeps its place and no digest, in flight and written; one it does not rewrite keeps both', async () => {
    const w = await surveyWorld();
    const write = (berth: string, finding: string) => {
        const records = [{ berth, status: 'closed', finding }, { berth: `${berth} annex`, status: 'open', finding: 'TEST nothing found.' }];
        const rendered = renderRecords('survey_item', records, FIELDS);
        return { content: rendered.text, source: 'said' as const, typed: { type: { id: TYPE_ID, version: 1 }, records, at: rendered.starts, macs: [MAC_A, MAC_B] } };
    };
    const macs = async (written: Received) => (await s.sql<Array<{ mac: string }>>`SELECT record_mac AS mac FROM core.memories WHERE document_id = ${written.documentId}
        ORDER BY record_mac`).map((r) => r.mac);
    const between = await receive(s, w, write('Berth 7', `TEST ${HER} and ${BO} found it silted.`));
    assert.equal((await stage(w, between, 1)).kind, 'committed');
    await erasePersonRows(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, noMasker, undefined, { giveAgain });
    for (const n of [2, 3] as const) assert.equal((await stage(w, between, n)).kind, 'committed');
    assert.deepEqual(await macs(between), ['0:', `1:${MAC_B}`], 'in flight: the rewritten record its place alone, the other as written');
    const written = await receive(s, w, write('Berth 8', `TEST ${HER} and ${BO} found it dredged.`));
    for (const n of [1, 2, 3] as const) assert.equal((await stage(w, written, n)).kind, 'committed');
    assert.deepEqual(await macs(written), [`0:${MAC_A}`, `1:${MAC_B}`], 'the control: each its digest');
    await erasePersonRows(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, noMasker, undefined, { giveAgain });
    assert.deepEqual(await macs(written), ['0:', `1:${MAC_B}`], 'written: likewise');
});
const MAC_A = 'A'.repeat(43);
const MAC_B = 'B'.repeat(43);
const MAC_C = 'C'.repeat(43);

// @lesson -- red with the subjects of a typed write's records in flight told by their tags' text alone (storeErasure.ts, subjectsAsPlaces): a record of
// hers and of a company's that its write names as a place went between its stages, the company's part with it.
test('@lesson a typed record of hers and of a company that it writes as a place stays at whatever stage her erasure meets it; one beside a place goes', async () => {
    const id = 'd1'.repeat(8);
    const [company, place] = [`[LOCATION_${id}]`, `[LOCATION_${'d4'.repeat(8)}]`];
    const records = [{ berth: 'Quay', status: 'open', finding: `TEST ${HER} and ${company} found it dredged.` }, { berth: 'Annex', status: 'open', finding: `TEST ${HER} found it near ${place}.` }];
    const rendered = renderRecords('survey_item', records, FIELDS);
    for (const met of [1, 3] as const) {
        const w = await surveyWorld();
        const written = await receive(s, w, { content: rendered.text, source: 'said', inPart: [id], typed: { type: { id: TYPE_ID, version: 1 }, records, at: rendered.starts } });
        for (const n of [1, 2, 3] as const) {
            assert.equal((await stage(w, written, n)).kind, 'committed');
            if (n !== met) continue;
            // As a later write that names it a company makes it, its name read whole (registryWrite.ts, promotion).
            await s.sql`UPDATE core.entity_identity SET entity_type = 'ORGANIZATION', type_version = 2, parts_only = false WHERE project_id = ${w.projectId} AND entity_id = ${id}`;
            assert.equal((await erase(w)).deleted.records, 1, `met after stage ${met}: the one beside a place alone`);
        }
        const left = await s.sql<Array<{ finding: string }>>`SELECT extracted_fields ->> 'finding' AS finding FROM core.memories WHERE document_id = ${written.documentId}`;
        assert.deepEqual(left.map((r) => r.finding), [`TEST ${REDACTED} and ${company} found it dredged.`], `met after stage ${met}`);
        assert.deepEqual(await holdingHer(written), []);
    }
});

// @lesson -- red with a record in flight of her alone kept (storeErasure.ts, inFlightValues' `alone`, leftInPlace): its third stage wrote it
// [REDACTED], its key and its state standing, where a written one goes; and red with the records left at their indices, their digests' places lost.
test('@lesson a typed record of her alone goes with her erasure at whatever stage it meets it, as a written one does: the records left at their places, citing their passages, each its digest where its lines stand, reported deleted; a write left with none ends its third stage unchanged, erased', async () => {
    const w = await surveyWorld();
    const write = (berth: string) => {
        const records = [{ berth, status: 'closed', finding: `TEST ${HER} found it silted.` }, { berth: `${berth} annex`, status: 'open', finding: 'TEST nothing found.' },
            { berth: `${berth} quay`, status: 'open', finding: `TEST ${HER} and ${BO} found it dredged.` }];
        const rendered = renderRecords('survey_item', records, FIELDS);
        return { content: rendered.text, source: 'said' as const, typed: { type: { id: TYPE_ID, version: 1 }, records, at: rendered.starts, macs: [MAC_A, MAC_B, MAC_C] } };
    };
    const rows = async (written: Received) => (await s.sql<Array<{ berth: string; mac: string; passage: number }>>`SELECT extracted_fields ->> 'berth' AS berth,
        record_mac AS mac, passage_ordinal AS passage FROM core.memories WHERE document_id = ${written.documentId} ORDER BY record_mac`)
        .map((r) => [r.berth.replace(/^Berth [0-9]+/u, 'Berth'), r.mac, r.passage]);
    const eraseHer = () => erasePersonRows(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, noMasker, undefined, { giveAgain });
    const written = await receive(s, w, write('Berth 4'));
    for (const n of [1, 2, 3] as const) assert.equal((await stage(w, written, n)).kind, 'committed');
    const control = await rows(written);
    assert.deepEqual(control.map(([berth, mac]) => [berth, mac]), [['Berth', `0:${MAC_A}`], ['Berth annex', `1:${MAC_B}`], ['Berth quay', `2:${MAC_C}`]], 'the control');
    assert.equal((await eraseHer()).deleted.records, 1, 'written: her record alone deleted');
    const between = await receive(s, w, write('Berth 5'));
    assert.equal((await stage(w, between, 1)).kind, 'committed');
    assert.equal((await eraseHer()).deleted.records, 1, 'in flight: her record alone counted as a written one');
    for (const n of [2, 3] as const) assert.equal((await stage(w, between, n)).kind, 'committed');
    const left = [['Berth annex', `1:${MAC_B}`, control[1]![2]], ['Berth quay', '2:', control[2]![2]]];
    assert.deepEqual([await rows(written), await rows(between)], [left, left], 'the same records, at the same places, citing the same passages');
    // A write of her alone, met between its stages: nothing left, its third stage says so.
    const alone = await receive(s, w, surveyed('Berth 6'));
    assert.equal((await stage(w, alone, 1)).kind, 'committed');
    await eraseHer();
    for (const n of [2, 3] as const) assert.equal((await stage(w, alone, n)).kind, 'committed');
    assert.deepEqual([...await s.sql`SELECT state, outcome FROM core.ingest_jobs WHERE job_id = ${stageJob(alone, 3)}`],
        [{ state: 'succeeded', outcome: { written: 0, unchanged: 'erased' } }], 'its third stage: nothing written, erased');
    assert.deepEqual(await rows(alone), []);
    // Another person its page names by a key, left in clear: the record is not hers alone, at either stage; it stays, without her.
    const keyed = (berth: string) => ({ ...surveyed(berth), erasureKeys: [`ek1_${'7e'.repeat(32)}`] });
    const findings = async (written: Received) => (await s.sql<Array<{ finding: string }>>`SELECT extracted_fields ->> 'finding' AS finding FROM core.memories
        WHERE document_id = ${written.documentId}`).map((r) => r.finding);
    const writtenKeyed = await receive(s, w, keyed('Berth 7'));
    for (const n of [1, 2, 3] as const) assert.equal((await stage(w, writtenKeyed, n)).kind, 'committed');
    await eraseHer();
    const betweenKeyed = await receive(s, w, keyed('Berth 8'));
    assert.equal((await stage(w, betweenKeyed, 1)).kind, 'committed');
    await eraseHer();
    for (const n of [2, 3] as const) assert.equal((await stage(w, betweenKeyed, n)).kind, 'committed');
    assert.deepEqual([await findings(writtenKeyed), await findings(betweenKeyed)], [[`TEST ${REDACTED} found it silted.`], [`TEST ${REDACTED} found it silted.`]],
        'another person by a key: kept, without her, at either stage');
});

/** Every row of a document -- its own, its passages, its records, its table's lines -- whose any column holds `tag`, by its store. */
async function anywhere(written: Received, tag: string): Promise<string[]> {
    const like = `%${tag}%`;
    const rows = await s.sql<Array<{ store: string }>>`
        SELECT 'documents' AS store FROM core.documents x WHERE x.document_id = ${written.documentId} AND x::text LIKE ${like}
        UNION ALL SELECT 'passages' FROM core.passages x WHERE x.document_id = ${written.documentId} AND x::text LIKE ${like}
        UNION ALL SELECT 'memories' FROM core.memories x WHERE x.document_id = ${written.documentId} AND x::text LIKE ${like}`;
    return rows.map((r) => r.store);
}

// @lesson -- red with a copy's records left holding its tag where its source went (storeErasure.ts, copiesTaken): its records, written and
// in flight, kept the copy, which the erasure then gave again under a new tag as another row's (givenAgain), its digest still on them.
test('@lesson a copy of her value in another\'s typed write goes with its source, in flight and written: its records [REDACTED] in every column, their digests taken, none of it given again, its third stage writing none of it', async () => {
    const w = await surveyWorld();
    const hers = `[AMOUNT_${'d5'.repeat(8)}_1]`;
    const own = await receive(s, w, { content: `TEST ${HER} owes ${hers} for Berth 9.`, source: 'said', namespace: 'd5'.repeat(8), tier3Tags: [{ tag: hers, personal: true }] });
    for (const n of [1, 2, 3] as const) assert.equal((await stage(w, own, n)).kind, 'committed');
    const copying = (namespace: string) => {
        const copy = `[AMOUNT_${namespace}_1]`;
        const records = [{ berth: 'Berth 9', status: 'open', finding: `TEST owes ${copy}.` }];
        const rendered = renderRecords('survey_item', records, FIELDS);
        return { copy, write: { content: rendered.text, source: 'said' as const, namespace, tier3Tags: [{ tag: copy, personal: true, copies: hers }],
            typed: { type: { id: TYPE_ID, version: 1 }, records, at: rendered.starts, macs: [MAC_A] } } };
    };
    const flying = copying('e6'.repeat(8));
    const done = copying('f7'.repeat(8));
    const written = await receive(s, w, done.write);
    for (const n of [1, 2, 3] as const) assert.equal((await stage(w, written, n)).kind, 'committed');
    const inFlight = await receive(s, w, flying.write);
    assert.equal((await stage(w, inFlight, 1)).kind, 'committed');
    assert.deepEqual([(await anywhere(inFlight, flying.copy)).sort(), (await anywhere(written, done.copy)).sort()],
        [['documents', 'passages'], ['memories', 'passages']], 'the controls: each copy in its rows, its records in flight or written');
    given.length = 0;
    await erasePersonRows(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, noMasker, undefined, { giveAgain });
    assert.deepEqual(given, [], 'nothing given again');
    assert.deepEqual([await anywhere(inFlight, flying.copy), await anywhere(written, done.copy)], [[], []], 'no column of their rows holds a copy');
    const [record] = await s.sql<Array<{ mac: string | null }>>`SELECT typed_records -> 'records' -> 0 ->> 'mac' AS mac FROM core.documents WHERE document_id = ${inFlight.documentId}`;
    assert.equal(record!.mac, null, 'in flight: its digest taken');
    for (const n of [2, 3] as const) assert.equal((await stage(w, inFlight, n)).kind, 'committed');
    const records = await s.sql<Array<{ finding: string; mac: string }>>`SELECT extracted_fields ->> 'finding' AS finding, record_mac AS mac FROM core.memories
        WHERE document_id IN (${inFlight.documentId}, ${written.documentId})`;
    assert.deepEqual(records.map((r) => [r.finding, r.mac]), [['TEST owes [REDACTED].', '0:'], ['TEST owes [REDACTED].', '0:']], 'written and in flight, each its place alone');
});

// @lesson -- red with a Tier 3 tag's holder found by its namespace alone (copiedMaterial.ts, holderOf): a passage or a brief an erasure
// rewrote, its namespace kept, still names a writing whose dictionary held the value until it was sealed again, and the copy is made.
test('@lesson a Tier 3 tag is copied only from a writing that still holds it: a passage or a brief of its namespace holding it is its holder, one that holds it no more, as an erasure leaves it, none', async () => {
    const w = await surveyWorld();
    const namespace = 'a9'.repeat(8);
    const written = await receive(s, w, { content: `TEST ${HER} owes [AMOUNT_${namespace}_1] for Berth 6.`, source: 'document', namespace, tier3Tags: [{ tag: `[AMOUNT_${namespace}_1]`, personal: true }] });
    for (const n of [1, 2, 3] as const) assert.equal((await stage(w, written, n)).kind, 'committed');
    const [doc] = await s.sql<Array<{ brief_ns: string | null; owner_kind: string; owner_id: string; cluster_id: string }>>`SELECT brief_ns, owner_kind, owner_id, cluster_id
        FROM core.documents WHERE document_id = ${written.documentId}`;
    assert.ok(doc!.brief_ns !== null, 'the control: a document\'s brief, of its own namespace');
    const inBrief = `[AMOUNT_${doc!.brief_ns}_1]`;
    await s.sql`UPDATE core.documents SET brief = pg_catalog.jsonb_set(brief, '{summary}', pg_catalog.to_jsonb(${`TEST The fee was ${inBrief}.`}::pg_catalog.text))
        WHERE document_id = ${written.documentId}`;
    const reader: CopyReader = { kind: 'key', ownerKind: sql`${doc!.owner_kind}::pg_catalog.text`, ownerId: sql`${doc!.owner_id}::pg_catalog.text`,
        spaceIds: sql`ARRAY[${doc!.cluster_id}]::pg_catalog.text[]`, readSpaceIds: sql`ARRAY[]::pg_catalog.text[]`, readClear: sql`'forbidden'::pg_catalog.text` };
    const held = async () => {
        const tags = [`[AMOUNT_${namespace}_1]`, inBrief, `[AMOUNT_${namespace}_2]`];
        const [row] = await s.db.execute<{ copied: CopiedColumn }>(sql`SELECT ${copiedColumn(s.db, sql`${w.projectId}::pg_catalog.text`, reader, tags, sql`SELECT 1 WHERE false`)} AS copied`);
        return row!.copied.holders.map(([tag, holder]) => [tag, holder === null ? null : holder[0]]);
    };
    assert.deepEqual(await held(), [[`[AMOUNT_${namespace}_1]`, namespace], [inBrief, doc!.brief_ns], [`[AMOUNT_${namespace}_2]`, null]], 'the passage, the brief; a tag none holds');
    await s.sql`UPDATE core.passages SET text = pg_catalog.replace(text, ${`[AMOUNT_${namespace}_1]`}, ${REDACTED}) WHERE document_id = ${written.documentId}`;
    await s.sql`UPDATE core.documents SET brief = pg_catalog.jsonb_set(brief, '{summary}', pg_catalog.to_jsonb(${`TEST The fee was ${REDACTED}.`}::pg_catalog.text))
        WHERE document_id = ${written.documentId}`;
    assert.deepEqual(await held(), [[`[AMOUNT_${namespace}_1]`, null], [inBrief, null], [`[AMOUNT_${namespace}_2]`, null]], 'rewritten, their namespaces kept: none');
});

// @lesson -- red with a record of no statement written (records.ts, typedRows): its empty evidence refuses the third stage's transaction
// (memories_evidence_chk), and every record of the write is lost with it.
test('@lesson a typed record of no line, which no masker admits, is written by no third stage: counted, the records beside it written', async () => {
    const w = await surveyWorld();
    const records = [{ berth: 'Berth 2', status: 'open' }, {}];
    const rendered = renderRecords('survey_item', records, FIELDS);
    const written = await receive(s, w, { content: rendered.text, source: 'said', typed: { type: { id: TYPE_ID, version: 1 }, records, at: rendered.starts, macs: [MAC_A, MAC_B] } });
    for (const n of [1, 2, 3] as const) assert.equal((await stage(w, written, n)).kind, 'committed', `stage ${n}`);
    const kept = await s.sql<Array<{ berth: string }>>`SELECT extracted_fields ->> 'berth' AS berth FROM core.memories WHERE document_id = ${written.documentId}`;
    assert.deepEqual(kept.map((r) => r.berth), ['Berth 2']);
});

/** A debt's item as `debtWorld` declares it, a surveyor beside its debtor. */
const SURVEYED_DEBT = DEBT_FIELDS;
const CY = `[PERSON_${'c2'.repeat(8)}]`;

/** A world whose catalog holds the debt's item, the amount due its debtor's, and a typed write of `records` of it run to its third stage. */
async function debtWorld(records: ReadonlyArray<Record<string, string>>, namespace: string) {
    const w = await stageWorld(s);
    await s.db.insert(recordTypes).values({
        projectId: w.projectId, typeId: DEBT_ID, typeName: 'debt_item', version: 1, origin: 'declared', standard: null, description: 'TEST A debt.',
        fields: SURVEYED_DEBT.map((f) => ({ ...f, description: 'TEST The field.' })), unitKey: ['berth'], personalValues: [{ field: 'due', person: 'debtor' }],
        period: null, succession: 'state', subject: [['berth']],
    });
    const rendered = renderRecords('debt_item', records, SURVEYED_DEBT);
    const tags = [...new Set(records.map((r) => r.due!))];
    const written = await receive(s, w, {
        content: rendered.text, source: 'said', namespace, tier3Tags: tags.map((tag) => ({ tag, personal: false })),
        typed: { type: { id: DEBT_ID, version: 1 }, records, at: rendered.starts },
    });
    for (const n of [1, 2, 3] as const) {
        const [job] = await claimed(s, [stageJob(written, n)]);
        const doubles = laterDoubles([HER, BO, CY]);
        const run = n === 1 ? await runStageOne(firstPorts(w, s.db, embedder()), job!) : n === 2 ? await runStageTwo(laterPorts(w, s.db, doubles), job!)
            : await runStageThree(laterPorts(w, s.db, doubles), job!);
        assert.equal(run.kind, 'committed', `stage ${n}`);
    }
    return { w, written };
}

// @lesson -- red with a record's piece read from the passages after its head alone (storeErasure.ts, pieceHolder): her record's head passage,
// which names her not -- her name past its long notes --, kept her amount, given again there as his where his record states it too.
test('@lesson her record\'s head passage, naming her not, her name past its long notes: her erasure takes her amount from it -- his record\'s alike kept under the tag given again --, her tag left nowhere', async () => {
    const w = await stageWorld(s);
    const fields: readonly TypedField[] = [
        { name: 'berth', type: 'string', required: true }, { name: 'due', type: 'amount', required: true }, { name: 'notes', type: 'string', required: false },
        { name: 'debtor', type: 'entity', required: true },
    ];
    await s.db.insert(recordTypes).values({
        projectId: w.projectId, typeId: DEBT_ID, typeName: 'debt_item', version: 1, origin: 'declared', standard: null, description: 'TEST A debt.',
        fields: fields.map((f) => ({ ...f, description: 'TEST The field.' })), unitKey: ['berth'], personalValues: [{ field: 'due', person: 'debtor' }],
        period: null, succession: 'state', subject: [['berth']],
    });
    const namespace = 'c9'.repeat(8);
    const one = `[AMOUNT_${namespace}_1]`;
    const notes = `TEST ${'The survey of the berth went on through the day. '.repeat(30)}`;
    const records = [{ berth: 'North', due: one, notes, debtor: HER }, { berth: 'South', due: one, debtor: BO }];
    const rendered = renderRecords('debt_item', records, fields);
    const written = await receive(s, w, { content: rendered.text, source: 'said', namespace, tier3Tags: [{ tag: one, personal: false }],
        typed: { type: { id: DEBT_ID, version: 1 }, records, at: rendered.starts } });
    for (const n of [1, 2, 3] as const) assert.equal((await stage(w, written, n)).kind, 'committed');
    const heads = async () => (await s.sql<Array<{ text: string }>>`SELECT text FROM core.passages WHERE document_id = ${written.documentId} ORDER BY ordinal`)
        .map((p) => p.text).filter((text) => text.includes('berth: '));
    const before = await heads();
    assert.ok(before.some((text) => text.includes('berth: North') && text.includes(one) && !text.includes(HER)), `the control: her head passage names her not ${JSON.stringify(before)}`);
    await erasePersonRows(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, noMasker, undefined, { giveAgain });
    const after = await heads();
    assert.deepEqual([after.find((text) => text.includes('berth: North'))?.includes(`due: ${REDACTED}`), after.find((text) => text.includes('berth: South'))?.includes(`due: [AMOUNT_${namespace}_101]`),
        after.some((text) => text.includes(one))], [true, true, false], JSON.stringify(after));
});

// @lesson -- red with a record's piece read from the passages after its head alone (storeErasure.ts, pieceHolder): his record's head passage,
// which names her as its surveyor, its own record placed nowhere, gave his amount to her by the passage's own words, and it went.
for (const after of [1, 3] as const) test(`@lesson his record's head passage, naming her as its surveyor, his name past its long notes, her erasure after stage ${after}: his amount stays, no value of hers`, async () => {
    const w = await stageWorld(s);
    const typeId = `typ_${'4'.repeat(24)}`;
    const fields: readonly TypedField[] = [
        { name: 'berth', type: 'string', required: true }, { name: 'surveyor', type: 'entity', required: false }, { name: 'due', type: 'amount', required: true },
        { name: 'notes', type: 'string', required: false }, { name: 'debtor', type: 'entity', required: true },
    ];
    await s.db.insert(recordTypes).values({
        projectId: w.projectId, typeId, typeName: 'surveyed_debt', version: 1, origin: 'declared', standard: null, description: 'TEST A debt.',
        fields: fields.map((f) => ({ ...f, description: 'TEST The field.' })), unitKey: ['berth'], personalValues: [{ field: 'due', person: 'debtor' }],
        period: null, succession: 'state', subject: [['berth']],
    });
    const namespace = (after === 1 ? 'ca' : 'cd').repeat(8);
    const his = `[AMOUNT_${namespace}_1]`;
    const records = [{ berth: 'South', surveyor: HER, due: his, notes: `TEST ${'The survey of the berth went on through the day. '.repeat(30)}`, debtor: BO }];
    const rendered = renderRecords('surveyed_debt', records, fields);
    const written = await receive(s, w, { content: rendered.text, source: 'said', namespace, tier3Tags: [{ tag: his, personal: true }],
        typed: { type: { id: typeId, version: 1 }, records, at: rendered.starts } });
    for (let n = 1; n <= after; n += 1) assert.equal((await stage(w, written, n as 1 | 2 | 3)).kind, 'committed');
    const report = await erasePersonRows(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, noMasker, undefined, { giveAgain });
    for (let n = after + 1; n <= 3; n += 1) assert.equal((await stage(w, written, n as 1 | 2 | 3)).kind, 'committed');
    const [head] = (await s.sql<Array<{ text: string }>>`SELECT text FROM core.passages WHERE document_id = ${written.documentId} ORDER BY ordinal LIMIT 1`).map((p) => p.text);
    assert.deepEqual([head!.includes(`surveyor: ${REDACTED}`), head!.includes(`due: ${his}`), [...report.valuesHers, ...report.valuesUnowned].includes(his)], [true, true, false], head);
});

// @lesson -- red with a record in flight that names her not read as hers (storeErasure.ts, inFlightValues' `named`): the fee a record naming
// no one holds, no person's by its type, went with her as a value nobody owns.
test('@lesson a typed write in flight, one record naming her and one naming no one, each amount no person\'s by its type: her erasure takes her record, the other keeps its fee', async () => {
    const w = await surveyWorld();
    const namespace = 'ce'.repeat(8);
    const records = [{ berth: 'North', status: 'open', finding: `TEST ${HER} owes [AMOUNT_${namespace}_1].` },
        { berth: 'South', status: 'open', finding: `TEST The fee is [AMOUNT_${namespace}_2].` }];
    const rendered = renderRecords('survey_item', records, FIELDS);
    const written = await receive(s, w, { content: rendered.text, source: 'said', namespace,
        tier3Tags: [{ tag: `[AMOUNT_${namespace}_1]`, personal: false }, { tag: `[AMOUNT_${namespace}_2]`, personal: false }],
        typed: { type: { id: TYPE_ID, version: 1 }, records, at: rendered.starts } });
    assert.equal((await stage(w, written, 1)).kind, 'committed');
    await erasePersonRows(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, noMasker, undefined, { giveAgain });
    for (const n of [2, 3] as const) assert.equal((await stage(w, written, n)).kind, 'committed');
    const kept = await s.sql<Array<{ finding: string }>>`SELECT extracted_fields ->> 'finding' AS finding FROM core.memories WHERE document_id = ${written.documentId}`;
    assert.deepEqual(kept.map((r) => r.finding), [`TEST The fee is [AMOUNT_${namespace}_2].`]);
});

/** A typed write's passages, as each states its berth and its amount due: berth, the amount, by berth. */
async function duesOf(written: Received): Promise<Record<string, string>> {
    const texts = await s.sql<Array<{ text: string }>>`SELECT text FROM core.passages WHERE document_id = ${written.documentId} ORDER BY ordinal`;
    return Object.fromEntries(texts.flatMap((p) => [...p.text.matchAll(/berth: ([^\n¶]*)(?:¶\.)?\n(?:[^\n]*\n)*?due: ([^\n]*)/gu)].map((m) => [m[1]!.trim(), m[2]!])));
}

// @lesson -- red with an occurrence no record's stretch holds left to its passage's own attribution (storeErasure.ts, citedIn's records placed
// nowhere, withoutOccurrences): her record's quote lost, the passage giving the value to both, her occurrence stays and is given again.
test('@lesson a record of hers that stands nowhere in its passage -- its quote lost -- takes the occurrences no stretch holds there of the value it gives her, though the passage gives it to two: hers [REDACTED], his record and passage keeping it under the tag given again', async () => {
    const namespace = 'c8'.repeat(8);
    const one = `[AMOUNT_${namespace}_1]`;
    const { w, written } = await debtWorld([{ berth: 'North', debtor: HER, surveyor: BO, due: one }, { berth: 'South', debtor: BO, due: one }], namespace);
    await s.sql`UPDATE core.passages SET value_subjects = ${s.sql.json({ [one]: [BO, HER].sort() })} WHERE document_id = ${written.documentId} AND text LIKE '%North%'`;
    await s.sql`UPDATE core.memories SET evidence = NULL, evidence_span = NULL WHERE document_id = ${written.documentId} AND extracted_fields ->> 'berth' = 'North'`;
    given.length = 0;
    await erasePersonRows(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, noMasker, undefined, { giveAgain });
    const again = `[AMOUNT_${namespace}_101]`;
    const records = await s.sql<Array<{ berth: string; due: string }>>`SELECT extracted_fields ->> 'berth' AS berth, extracted_fields ->> 'due' AS due FROM core.memories
        WHERE document_id = ${written.documentId} ORDER BY 1`;
    assert.deepEqual([await duesOf(written), records.map((r) => [r.berth, r.due])], [{ North: REDACTED, South: again }, [['North', REDACTED], ['South', again]]]);
    assert.deepEqual(given, [{ namespace, tags: [one] }], 'given again for him alone');
});

// @lesson -- red with a value nobody attributed taken from a row that names her not (storeErasure.ts, reattributed's `names`), or with a record's
// lines its passage's cut trims (packages/masker-wire, escapedLines' GUARD): his passage lost his amount to her erasure, or to the next one.
test('@lesson three persons\' amounts written alike, one tag, erased one after another: the passage of the one left keeps his amount, renamed each time it is given again, never [REDACTED] -- his berth\'s value ending in a space or not -- and his record with it', async () => {
    for (const south of ['South', 'South ']) {
        const namespace = (south === 'South' ? 'c9' : 'ca').repeat(8);
        const one = `[AMOUNT_${namespace}_1]`;
        const { w, written } = await debtWorld([{ berth: 'North', debtor: HER, due: one }, { berth: south, debtor: BO, due: one }, { berth: 'West', debtor: CY, due: one }], namespace);
        const [{ span }] = await s.sql<Array<{ span: string | null }>>`SELECT evidence_span::text AS span FROM core.memories
            WHERE document_id = ${written.documentId} AND extracted_fields ->> 'berth' = ${south}`;
        assert.ok(span !== null, `his record cites its lines: ${JSON.stringify(south)}`);
        await erasePersonRows(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, noMasker, undefined, { giveAgain });
        await erasePersonRows(s.db, { projectId: w.projectId, tags: [CY], erasureKeys: [], pieceKeys: [] }, noMasker, undefined, { giveAgain });
        const twice = `[AMOUNT_${namespace}_201]`;
        const [his] = await s.sql<Array<{ due: string }>>`SELECT extracted_fields ->> 'due' AS due FROM core.memories WHERE document_id = ${written.documentId}
            AND extracted_fields ->> 'berth' = ${south}`;
        assert.deepEqual([await duesOf(written), his!.due], [{ North: REDACTED, South: twice, West: REDACTED }, twice], `his berth ${JSON.stringify(south)}`);
    }
});

// @lesson -- red with a copy taken whatever its source's keepers (storeErasure.ts, keepersOf before copiesTaken, sourceWent), or kept among her
// values: a copy of a value another person keeps goes with her, though the value stands in his rows, given again, or its write is sealed without it.
test('@lesson a copy of a value she shares with another, who keeps it, stays: its tag as it was, its source named by the tag given again, nothing of it taken; a copy of a value hers alone goes', async () => {
    const namespace = 'cb'.repeat(8);
    const one = `[AMOUNT_${namespace}_1]`;
    const { w } = await debtWorld([{ berth: 'North', debtor: HER, due: one }, { berth: 'South', debtor: BO, due: one }], namespace);
    const copied = (into: string, source: string) => {
        const copy = `[AMOUNT_${into}_1]`;
        const records = [{ berth: 'Berth 9', status: 'open', finding: `TEST ${BO} owes ${copy}.` }];
        const rendered = renderRecords('survey_item', records, FIELDS);
        return { copy, write: { content: rendered.text, source: 'said' as const, namespace: into, tier3Tags: [{ tag: copy, personal: true, copies: source }],
            typed: { type: { id: TYPE_ID, version: 1 }, records, at: rendered.starts, macs: [MAC_A] } } };
    };
    await s.db.insert(recordTypes).values({
        projectId: w.projectId, typeId: TYPE_ID, typeName: 'survey_item', version: 1, origin: 'declared', standard: null, description: 'TEST An item of a survey.',
        fields: FIELDS.map((f) => ({ ...f, description: `TEST The ${f.name}.` })), unitKey: ['berth'], personalValues: [], period: null, succession: 'state', subject: [['berth']],
    });
    const shared = copied('cc'.repeat(8), one);
    const copy = await receive(s, w, shared.write);
    for (const n of [1, 2, 3] as const) assert.equal((await stage(w, copy, n)).kind, 'committed');
    given.length = 0;
    const report = await erasePersonRows(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, noMasker, undefined, { giveAgain });
    assert.ok(![...report.valuesHers, ...report.valuesUnowned].includes(shared.copy), 'the copy kept, none of its write\'s values to seal again without it');
    const [p] = await s.sql<Array<{ text: string; from: string[]; as: string[] }>>`SELECT text, copied_from AS from, copied_as AS as FROM core.passages
        WHERE document_id = ${copy.documentId}`;
    assert.deepEqual([p!.text.includes(shared.copy), p!.from, p!.as], [true, [`[AMOUNT_${namespace}_101]`], [shared.copy]], 'the copy stays, its source named anew');
    assert.deepEqual(given, [{ namespace, tags: [one] }], 'her value given again for him, the copy\'s own tag not');
    assert.deepEqual((await anywhere(copy, shared.copy)).sort(), ['memories', 'passages'], 'its record keeps it too');
});

// @lesson -- red with a copy's own tag among the values her erasure gives again (storeErasure.ts, keepersOf on her values before her copies join
// them): a copy in flight, taken, is sealed again under a new tag no row names, her value kept in its write's dictionary.
test('@lesson a typed write in flight naming her in one record and copying her value in another that names her not: the copy taken, and nothing given again', async () => {
    const w = await surveyWorld();
    const hers = `[AMOUNT_${'cd'.repeat(8)}_1]`;
    const own = await receive(s, w, { content: `TEST ${HER} owes ${hers} for Berth 9.`, source: 'said', namespace: 'cd'.repeat(8), tier3Tags: [{ tag: hers, personal: true }] });
    for (const n of [1, 2, 3] as const) assert.equal((await stage(w, own, n)).kind, 'committed');
    const namespace = 'ce'.repeat(8);
    const copy = `[AMOUNT_${namespace}_1]`;
    const records = [{ berth: 'Berth 4', status: 'open', finding: `TEST ${HER} found it.` }, { berth: 'Berth 5', status: 'open', finding: `TEST owes ${copy}.` }];
    const rendered = renderRecords('survey_item', records, FIELDS);
    const flying = await receive(s, w, { content: rendered.text, source: 'said', namespace, tier3Tags: [{ tag: copy, personal: true, copies: hers }],
        typed: { type: { id: TYPE_ID, version: 1 }, records, at: rendered.starts, macs: [MAC_A, MAC_B] } });
    assert.equal((await stage(w, flying, 1)).kind, 'committed');
    given.length = 0;
    await erasePersonRows(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, noMasker, undefined, { giveAgain });
    assert.deepEqual([given, await anywhere(flying, copy)], [[], []], 'nothing given again; the copy in no row');
});
