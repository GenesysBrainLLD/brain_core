// A page's keys of the names its masking left in clear and its Tier 3 marks, on its passages (stageOne.ts, fromCut): each passage the
// page's keys, which stand for its passages, and the values the page marked a person's, each attributed by its passage's persons alone;
// kept by a passage carried; read by the second stage and the third, neither ever making such a value nobody's (subjects.ts); and found by
// an erasure by a key, with a record whose evidence is such a passage. On the stages' world (testing/stageWorld.ts), every value invented.
// Needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { REDACTED } from '../../../../packages/gbtag/src/index.ts';
import type { ModelCall } from '../model/ports.ts';
import { BRIEF_CALLER } from '../ingest/document/brief.ts';
import { RECORDS_CALLER } from '../ingest/document/records.ts';
import { SCHEMA_CALLER } from '../ingest/document/schemaStep.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { runStageThree } from '../ingest/document/stageThree.ts';
import { runStageTwo } from '../ingest/document/stageTwo.ts';
import { erasePerson, type ClearFormsRewrite } from './storeErasure.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { WAITS, claimed, embedder, firstPorts, laterDoubles, laterPorts, receive, stageJob, stageWorld, throughStages, type Received } from './testing/stageWorld.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const hex = (bytes: number): string => randomBytes(bytes).toString('hex');
const HER = `[PERSON_${'5e'.repeat(8)}]`;
const HIM = `[PERSON_${'6f'.repeat(8)}]`;
/** The key of a name of hers a profile left in clear, and of one of its words; another person's key. */
const KEY = `ek1_${'5'.repeat(64)}`;
const PIECE = `ec1_${'6'.repeat(64)}`;
const OTHER_KEY = `ek1_${'7'.repeat(64)}`;
/** Her name, as the page holds it in clear. */
const CLEAR = 'Quorrel Vantisk';

/** The masker's rewrite, as a double: her name written [REDACTED], each text it was asked kept. */
function rewriting(asked: string[]): ClearFormsRewrite {
    return async (texts) => texts.map(({ text }) => {
        asked.push(text);
        return { text: text.replaceAll(CLEAR, REDACTED), pieceKeys: [], entries: [] };
    });
}

/** The document's passages as the store holds them, in their order: their text, keys, personal tags and attribution. */
async function passagesOf(written: Pick<Received, 'documentId'>) {
    return [...await s.sql<Array<{ text: string; erasure_keys: string[]; piece_keys: string[]; personal_tags: string[]; value_subjects: unknown }>>`
        SELECT text, erasure_keys, piece_keys, personal_tags, value_subjects FROM core.passages WHERE document_id = ${written.documentId} ORDER BY ordinal`];
}

/** The third stage's model as a double: its schema step the base vocabulary's event, and the records and the passages' attribution given. */
function thirdStage(records: readonly unknown[], passages: readonly unknown[] = []) {
    return {
        async completeJson(call: ModelCall): Promise<unknown> {
            if (call.caller.startsWith(SCHEMA_CALLER)) return { use: ['event'], create: [] };
            if (call.caller.startsWith(RECORDS_CALLER)) return structuredClone({ records, passages });
            throw new Error(`the model double has no answer for ${call.caller}`);
        },
    };
}

/** An event's record on the version's first passage: its statement, its evidence and its attribution the model's. */
const event = (statement: string, evidence: string, attribution: readonly unknown[] = []) => ({
    type: 'event', fields: { name: 'TEST settlement', date: '2024-03-01', end_date: null, location: null, participants: null, outcome: null },
    participants: [], statement, evidence, passage: 1, event: { from: null, to: null, label: null }, attribution,
});

// A page of three passages, its request with a key, a piece's key and three marks: a date of birth, a person's; a fee, not; a date two
// persons share, a person's. @lesson -- red with the page's keys and marks left off its passages (stageOne.ts, fromCut writing none):
// every passage's keys empty, no personal tag, no attribution.
test('a page\'s keys reach each of its passages, and a value it marked a person\'s is the passage\'s person\'s, or unowned between two', WAITS, async () => {
    const w = await stageWorld(s);
    const ns = hex(8);
    const [born, fee, shared] = [`[DOB_${ns}_1]`, `[AMOUNT_${ns}_2]`, `[DOB_${ns}_3]`];
    const texts = [`TEST ${HER} was born on ${born}.`, `TEST The fee was ${fee}.`, `TEST ${HER} and ${HIM} share the date ${shared}.`];
    const written = await receive(s, w, {
        content: texts.join('\n\n'), namespace: ns, erasureKeys: [KEY], pieceKeys: [PIECE],
        tier3Tags: [{ tag: born, personal: true }, { tag: fee, personal: false }, { tag: shared, personal: true }],
    });
    const [job] = await claimed(s, [stageJob(written, 1)]);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), job!), { kind: 'committed', written: 3 });
    const keys = { erasure_keys: [KEY], piece_keys: [PIECE] };
    assert.deepEqual(await passagesOf(written), [
        { text: texts[0], ...keys, personal_tags: [born], value_subjects: { [born]: [HER] } },
        { text: texts[1], ...keys, personal_tags: [], value_subjects: null },
        { text: texts[2], ...keys, personal_tags: [shared], value_subjects: { [shared]: 'unowned' } },
    ]);
});

// Page 1 with its key, its marked date and a fee it copies of another write, a version of two pages; page 2 sent alone, a version that
// carries page 1: its passage keeps its keys, its personal tag, their attribution and its copy. @lesson -- red with a carried passage's
// personal tags or copies dropped (stageOne.ts, carried), or a page's copies left off its passage (fromCut).
test('@lesson a carried passage keeps its page\'s keys, its personal tags, their attribution and the values it copies', WAITS, async () => {
    const w = await stageWorld(s);
    const [sourceDoc, version, ns] = [`pdf_${hex(8)}`, hex(16), hex(8)];
    const [born, fee, copied] = [`[DOB_${ns}_1]`, `[AMOUNT_${ns}_2]`, `[AMOUNT_${hex(8)}_7]`];
    await receive(s, w, { content: `TEST ${HER} was born on ${born}, paid ${fee}.`, page: { sourceDoc, number: 1, version, pages: '1-2' }, namespace: ns,
        erasureKeys: [KEY], tier3Tags: [{ tag: born, personal: true }, { tag: fee, personal: false, copies: copied }] });
    const copiedOf = async (written: Pick<Received, 'documentId'>) => (await s.sql<Array<{ copied_from: string[]; copied_as: string[] }>>`
        SELECT copied_from, copied_as FROM core.passages WHERE document_id = ${written.documentId} AND ordinal = 1`).map((row) => ({ ...row }));
    const first = await receive(s, w, { content: 'TEST Page two, the terms.', page: { sourceDoc, number: 2, version, pages: '1-2' } });
    const [one] = await claimed(s, [stageJob(first, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, embedder()), one!)).kind, 'committed');
    assert.deepEqual(await copiedOf(first), [{ copied_from: [copied], copied_as: [fee] }], 'the page\'s copy on its passage, beside the value it copies');
    const second = await receive(s, w, { content: 'TEST Page two, the terms amended.', page: { sourceDoc, number: 2 } });
    const [, two] = await claimed(s, [stageJob(first, 2), stageJob(second, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, embedder()), two!)).kind, 'committed');
    assert.deepEqual((await passagesOf(second))[0], {
        text: `TEST ${HER} was born on ${born}, paid ${fee}.`, erasure_keys: [KEY], piece_keys: [], personal_tags: [born], value_subjects: { [born]: [HER] },
    });
    assert.deepEqual(await copiedOf(second), [{ copied_from: [copied], copied_as: [fee] }], 'and carried with it');
});

// A page of two passages, of her key: an erasure by her key finds each, asks the masker to rewrite each, and takes the key out of each.
// @lesson -- red with the page's keys left off its passages (stageOne.ts, fromCut): the erasure finds no passage, the masker asked nothing.
test('an erasure by a key finds every passage of the page that carried it, and the masker rewrites each', WAITS, async () => {
    const w = await stageWorld(s);
    const texts = [`TEST ${CLEAR} chaired the meeting.`, 'TEST The minutes were kept.'];
    const written = await receive(s, w, { content: texts.join('\n\n'), erasureKeys: [KEY] });
    const [job] = await claimed(s, [stageJob(written, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, embedder()), job!)).kind, 'committed');
    const asked: string[] = [];
    const report = await erasePerson(s.db, { projectId: w.projectId, tags: [], erasureKeys: [KEY], pieceKeys: [] }, rewriting(asked));
    assert.deepEqual([asked.sort(), report.rewritten.passages], [[...texts].sort(), 2], 'each passage of the page found by her key, and asked of the masker');
    assert.deepEqual((await passagesOf(written)).map((p) => [p.text, p.erasure_keys]), [[`TEST ${REDACTED} chaired the meeting.`, []], [texts[1], []]]);
});

// A page holding her name in clear, of her key; its third stage keeps a record whose evidence is its passage, the record taking the
// passage's keys (records.ts). Another person's erasure leaves the record; hers, by her key, finds it, she its only subject, and deletes
// it. @lesson -- red with the page's keys left off its passages (stageOne.ts, fromCut): the record carries no key, her erasure leaves it.
test('a record whose evidence is a passage of a page of her key is found by her key, and goes with her; another\'s erasure leaves it', WAITS, async () => {
    const w = await stageWorld(s);
    const text = `TEST ${CLEAR} settled the fee of the north office.`;
    const written = await receive(s, w, { content: text, erasureKeys: [KEY] });
    const three = await throughStages(s, w, written, 3, laterDoubles([]));
    const model = thirdStage([event('TEST The fee of the north office was settled.', `${CLEAR} settled the fee`)]);
    assert.deepEqual(await runStageThree({ ...laterPorts(w, s.db, laterDoubles([])), model }, three), { kind: 'committed', written: 1 });
    const records = async () => [...await s.sql<Array<{ erasure_keys: string[] }>>`SELECT erasure_keys FROM core.memories WHERE document_id = ${written.documentId}`];
    assert.deepEqual(await records(), [{ erasure_keys: [KEY] }], 'the record carries the key of its evidence\'s passage');
    const other = await erasePerson(s.db, { projectId: w.projectId, tags: [], erasureKeys: [OTHER_KEY], pieceKeys: [] }, rewriting([]));
    assert.deepEqual([other.deleted.records, (await records()).length], [0, 1], 'the control: another person\'s erasure leaves the record');
    const asked: string[] = [];
    const hers = await erasePerson(s.db, { projectId: w.projectId, tags: [], erasureKeys: [KEY], pieceKeys: [] }, rewriting(asked));
    assert.deepEqual([hers.deleted.records, await records(), asked.includes(text)], [1, [], true], 'her erasure deletes the record, and rewrites the passage');
});

// The third stage's model calls her date of birth, on the passage and on a record that copies it, nobody's, and the fee too: the date,
// which the page marked a person's, stays hers on both; the fee is nobody's. @lesson -- red with the marks left out of the third stage's
// attribution (records.ts, `personal`; subjects.ts, attribute): the date nobody's on the passage and on the record.
test('a value the page marked a person\'s is never nobody\'s: the third stage\'s model calling it so leaves it hers, on the passage and the record', WAITS, async () => {
    const w = await stageWorld(s);
    const ns = hex(8);
    const [born, fee] = [`[DOB_${ns}_1]`, `[AMOUNT_${ns}_2]`];
    const written = await receive(s, w, { content: `TEST ${HER} was born on ${born}; the fee was ${fee}.`, namespace: ns,
        tier3Tags: [{ tag: born, personal: true }, { tag: fee, personal: false }] });
    const three = await throughStages(s, w, written, 3, laterDoubles([HER]));
    const nobody = [{ value: born, subjects: 'nobody' }, { value: fee, subjects: 'nobody' }];
    const model = thirdStage([event(`TEST ${HER} was born on ${born}; the fee was ${fee}.`, '', nobody)], [{ passage: 1, attribution: nobody }]);
    assert.deepEqual(await runStageThree({ ...laterPorts(w, s.db, laterDoubles([])), model }, three), { kind: 'committed', written: 1 });
    const expected = { [born]: [HER], [fee]: 'nobody' };
    assert.deepEqual((await passagesOf(written)).map((p) => p.value_subjects), [expected], 'the passage: the date hers, the fee nobody\'s');
    const [record] = await s.sql<Array<{ value_subjects: unknown }>>`SELECT value_subjects FROM core.memories WHERE document_id = ${written.documentId}`;
    assert.deepEqual(record?.value_subjects, expected, 'the record: the same');
});

// The second stage's model calls her date of birth, which the brief copies, nobody's, and the fee too: the date, which the page marked a
// person's, is hers on the brief; the fee is nobody's. @lesson -- red with the marks left out of the brief's attribution (brief.ts,
// `personal`): the date nobody's on the brief, and an erasure of her would leave it.
test('a value the page marked a person\'s is never nobody\'s on the brief: the second stage\'s model calling it so leaves it hers', WAITS, async () => {
    const w = await stageWorld(s);
    const ns = hex(8);
    const [born, fee] = [`[DOB_${ns}_1]`, `[AMOUNT_${ns}_2]`];
    const text = `TEST ${HER} was born on ${born}; the fee was ${fee}.`;
    const written = await receive(s, w, { content: text, namespace: ns, tier3Tags: [{ tag: born, personal: true }, { tag: fee, personal: false }] });
    const two = await throughStages(s, w, written, 2, laterDoubles([]));
    const model = {
        async completeJson(call: ModelCall): Promise<unknown> {
            if (!call.caller.startsWith(BRIEF_CALLER)) throw new Error(`the model double has no answer for ${call.caller}`);
            return { title: 'TEST Minutes', kind: 'minutes', summary: text, parties: [], defined_terms: [], sections: ['TEST Minutes'], period: null,
                attribution: [{ value: born, subjects: ['nobody'] }, { value: fee, subjects: ['nobody'] }] };
        },
    };
    assert.deepEqual(await runStageTwo({ ...laterPorts(w, s.db, laterDoubles([])), model }, two), { kind: 'committed', written: 1 });
    const [document] = await s.sql<Array<{ brief: { summary: string } | null; value_subjects: unknown }>>`
        SELECT brief, value_subjects FROM core.documents WHERE document_id = ${written.documentId}`;
    assert.equal(document?.brief?.summary, text, 'the control: the brief copies both values');
    assert.deepEqual(document?.value_subjects, { [born]: [HER], [fee]: 'nobody' }, 'the brief: the date hers, the fee nobody\'s');
});
