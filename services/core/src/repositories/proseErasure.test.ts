// A prose write's records and the passages they cite, met by a person's erasure: a value a record of hers gives her goes from the passage the
// record quotes, whatever that passage names, and stays where another's record keeps it, given again; a passage is a piece of no prose
// record; and a value written as nobody's beside her name, which was read as a place's, goes with her where it stands with her alone. The stages
// run for real on a database made from the delivered DDL (testing/stageWorld.ts), the model a double whose records the lessons write. Every
// value is invented. Needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { REDACTED } from '../../../../packages/gbtag/src/index.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { runStageThree } from '../ingest/document/stageThree.ts';
import { runStageTwo } from '../ingest/document/stageTwo.ts';
import { BRIEF_CALLER } from '../ingest/document/brief.ts';
import { RECORDS_CALLER } from '../ingest/document/records.ts';
import { erasePersonRows, type ClearFormsRewrite, type GiveAgain } from './storeErasure.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { claimed, derivedMasker, embedder, firstPorts, generatingModel, laterPorts, receive, stageJob, stageWorld, type LaterDoubles, type Received, type StageWorld } from './testing/stageWorld.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const HER = `[PERSON_${'a1'.repeat(8)}]`;
const BO = `[PERSON_${'b1'.repeat(8)}]`;
const noMasker: ClearFormsRewrite = async () => { throw new Error('no masker'); };
const given: Array<{ namespace: string; tags: readonly string[] }> = [];
const giveAgain: GiveAgain = async (_tx, namespace, tags) => {
    given.push({ namespace, tags });
    return tags.map((tag) => tag.replace(/_([0-9]+)\]$/u, (_all, n: string) => `_${Number(n) + 100}]`));
};

/** The model's double, its records' answer the probe's own, and its brief's where one is given. */
function doubles(records: readonly unknown[], passages: readonly unknown[] = [], brief?: unknown): LaterDoubles {
    const base = generatingModel([HER, BO]);
    return {
        model: { ...base, model: { completeJson: async (call) => (call.caller.startsWith(RECORDS_CALLER) ? { records, passages }
            : brief !== undefined && call.caller.startsWith(BRIEF_CALLER) ? brief : base.model.completeJson(call)) } },
        masker: derivedMasker(), embed: embedder(),
    } as LaterDoubles;
}

async function stage(w: StageWorld, written: Received, n: 1 | 2 | 3, later: LaterDoubles) {
    const [job] = await claimed(s, [stageJob(written, n)]);
    return n === 1 ? runStageOne(firstPorts(w, s.db, embedder()), job!) : n === 2 ? runStageTwo(laterPorts(w, s.db, later), job!) : runStageThree(laterPorts(w, s.db, later), job!);
}

// @lesson -- red with a passage her record cites read only where it names her (storeErasure.ts, hersAmong's citedByHer): her quote's value,
// left in the passage, is given again there under his tag.
test('@lesson her record quoting a passage that names her not -- the tenant --: her erasure takes the value her record gives her there, his alike in his own passage kept under the tag given again', async () => {
    const w = await stageWorld(s);
    const namespace = 'f9'.repeat(8);
    const v = `[AMOUNT_${namespace}_1]`;
    const quoteHers = `TEST The tenant of North owes ${v}.`;
    const quoteHis = `TEST ${BO} of South owes ${v} too.`;
    const content = `TEST ${HER} signed the lease for North.\n\n${quoteHers}\n\n${quoteHis}`;
    const record = (tag: string, statement: string, evidence: string, passage: number) => ({
        type: 'event', fields: { name: 'TEST debt', date: '2024-03-01', end_date: null, location: null, participants: null, outcome: null },
        participants: [{ tag, role: 'debtor' }], statement, evidence, passage, event: { from: null, to: null, label: null },
        attribution: [{ value: v, subjects: [tag] }],
    });
    const later = doubles([record(HER, `TEST ${HER} owes ${v} for North.`, quoteHers, 2), record(BO, `TEST ${BO} owes ${v} for South.`, quoteHis, 3)]);
    const written = await receive(s, w, { content, source: 'document', namespace, tier3Tags: [{ tag: v, personal: true }] });
    for (const n of [1, 2, 3] as const) assert.equal((await stage(w, written, n, later)).kind, 'committed', `stage ${n}`);
    given.length = 0;
    await erasePersonRows(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, noMasker, undefined, { giveAgain });
    const texts = (await s.sql<Array<{ text: string }>>`SELECT text FROM core.passages WHERE document_id = ${written.documentId} ORDER BY ordinal`).map((p) => p.text);
    assert.ok(texts[1]!.includes(REDACTED), `her quote's value gone from the passage her record cites: ${texts[1]}`);
});

// @lesson -- red with a prose record's statement read as a typed record's lines (storeErasure.ts, pieceHolder's typed records alone): a passage
// naming nobody that her statement happens to hold is read as a piece of hers, and the fee his record keeps goes with her.
test('@lesson a passage naming nobody whose text her record\'s statement holds is no piece of hers: its value, which his record keeps, stays', async () => {
    const w = await stageWorld(s);
    const namespace = 'fa'.repeat(8);
    const v = `[AMOUNT_${namespace}_1]`;
    const fee = `TEST The fee is ${v}.`;
    const content = `TEST ${HER} and ${BO} agreed the fee.\n\n${fee}`;
    const record = (tag: string, statement: string) => ({
        type: 'event', fields: { name: 'TEST fee', date: '2024-03-01', end_date: null, location: null, participants: null, outcome: null },
        participants: [{ tag, role: 'payer' }], statement, evidence: `TEST ${HER} and ${BO} agreed the fee.`, passage: 1, event: { from: null, to: null, label: null },
        attribution: [{ value: v, subjects: [tag] }],
    });
    const later = doubles([record(HER, `TEST ${HER} agreed the fee. ${fee}`), record(BO, `TEST ${BO} agreed the fee of ${v}.`)]);
    const written = await receive(s, w, { content, source: 'document', namespace, tier3Tags: [{ tag: v, personal: true }] });
    for (const n of [1, 2, 3] as const) assert.equal((await stage(w, written, n, later)).kind, 'committed', `stage ${n}`);
    given.length = 0;
    await erasePersonRows(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, noMasker, undefined, { giveAgain });
    const texts = (await s.sql<Array<{ text: string; subjects: unknown }>>`SELECT text, value_subjects AS subjects FROM core.passages WHERE document_id = ${written.documentId} ORDER BY ordinal`);
    assert.ok(!texts[1]!.text.includes(REDACTED), `a passage naming nobody keeps its value, which his record keeps too: ${texts[1]!.text}`);
});

// @lesson -- red with a record whose span an earlier erasure took placed nowhere (storeErasure.ts, citedIn's onceIn): after the third person's
// erasure, hers takes his amount too.
test('@lesson two erasures in a row on a passage three records cite, a value she shares with him: the third\'s, then hers -- each record found again by its evidence once the first took the spans --: her amount goes, his stays under the tag given again', async () => {
    const w = await stageWorld(s);
    const namespace = 'fb'.repeat(8);
    const v = `[AMOUNT_${namespace}_1]`;
    const CY = `[PERSON_${'c2'.repeat(8)}]`;
    const hers = `TEST ${HER} owes ${v} for North.`;
    const his = `TEST ${BO} owes ${v} for South.`;
    const third = `TEST ${CY} witnessed both.`;
    const content = `${hers} ${his} ${third}`;
    const record = (tag: string, statement: string, evidence: string, value: boolean) => ({
        type: 'event', fields: { name: 'TEST debt', date: '2024-03-01', end_date: null, location: null, participants: null, outcome: null },
        participants: [{ tag, role: 'debtor' }], statement, evidence, passage: 1, event: { from: null, to: null, label: null },
        attribution: value ? [{ value: v, subjects: [tag] }] : [],
    });
    const later = doubles([record(HER, hers, hers, true), record(BO, his, his, true), record(CY, third, third, false)]);
    const written = await receive(s, w, { content, source: 'document', namespace, tier3Tags: [{ tag: v, personal: true }] });
    for (const n of [1, 2, 3] as const) assert.equal((await stage(w, written, n, later)).kind, 'committed', `stage ${n}`);
    given.length = 0;
    await erasePersonRows(s.db, { projectId: w.projectId, tags: [CY], erasureKeys: [], pieceKeys: [] }, noMasker, undefined, { giveAgain });
    await erasePersonRows(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, noMasker, undefined, { giveAgain });
    const end = (await s.sql<Array<{ text: string }>>`SELECT text FROM core.passages WHERE document_id = ${written.documentId}`).map((p) => p.text);
    assert.ok(/owes \[REDACTED\] for North/u.test(end[0]!) && /owes \[AMOUNT_[0-9a-f]{16}_[0-9]+\] for South/u.test(end[0]!), end[0]);
});

/** A debt the records' double writes, of `tag` alone, its value `v`: its statement, and its evidence, which a stage finds in its passage or not. */
const debt = (tag: string, v: string, statement: string, evidence: string) => ({
    type: 'event', fields: { name: 'TEST debt', date: '2024-03-01', end_date: null, location: null, participants: null, outcome: null },
    participants: [{ tag, role: 'debtor' }], statement, evidence, passage: 1, event: { from: null, to: null, label: null }, attribution: [{ value: v, subjects: [tag] }],
});

// @lesson -- red with a value's one occurrence taken where a record of hers, placed nowhere, holds it (storeErasure.ts, withoutOccurrences, a
// value standing more than once): the amount the passage gives to both went whole, his share with it.
test('@lesson one occurrence a passage gives to both, her record placed nowhere -- a paraphrase --: it stays, given again as his; she goes', async () => {
    const w = await stageWorld(s);
    const namespace = 'fc'.repeat(8);
    const v = `[AMOUNT_${namespace}_1]`;
    const later = doubles([debt(HER, v, `TEST ${HER} owes a share of ${v}.`, `TEST ${HER} owes a share.`)], [{ passage: 1, attribution: [{ value: v, subjects: [HER, BO] }] }]);
    const written = await receive(s, w, { content: `TEST ${HER} and ${BO} share ${v} for the berth.`, source: 'said', namespace, tier3Tags: [{ tag: v, personal: true }] });
    for (const n of [1, 2, 3] as const) assert.equal((await stage(w, written, n, later)).kind, 'committed', `stage ${n}`);
    await erasePersonRows(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, noMasker, undefined, { giveAgain });
    const [p] = await s.sql<Array<{ text: string }>>`SELECT text FROM core.passages WHERE document_id = ${written.documentId}`;
    assert.equal(p!.text, `TEST ${REDACTED} and ${BO} share [AMOUNT_${namespace}_101] for the berth.`);
});

// @lesson -- red with a record of hers placed nowhere left out of a passage's occurrences (storeErasure.ts, citedIn's unplaced records): her
// amount, written alike beside his and given to both by the passage, stayed under the tag given again.
test('@lesson a value written twice that a passage gives to both, her record placed nowhere and his by its quote: her occurrence goes, his stays given again', async () => {
    const w = await stageWorld(s);
    const namespace = 'fd'.repeat(8);
    const v = `[AMOUNT_${namespace}_1]`;
    const his = `South: ${BO} owes ${v}.`;
    const later = doubles([debt(HER, v, `TEST ${HER} owes ${v} for North.`, `TEST ${HER} owes for North.`), debt(BO, v, `TEST ${BO} owes ${v} for South.`, his)],
        [{ passage: 1, attribution: [{ value: v, subjects: [HER, BO] }] }]);
    const written = await receive(s, w, { content: `TEST North: ${HER} owes ${v}. ${his}`, source: 'said', namespace, tier3Tags: [{ tag: v, personal: true }] });
    for (const n of [1, 2, 3] as const) assert.equal((await stage(w, written, n, later)).kind, 'committed', `stage ${n}`);
    await erasePersonRows(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, noMasker, undefined, { giveAgain });
    const [p] = await s.sql<Array<{ text: string }>>`SELECT text FROM core.passages WHERE document_id = ${written.documentId}`;
    assert.equal(p!.text, `TEST North: ${REDACTED} owes ${REDACTED}. South: ${BO} owes [AMOUNT_${namespace}_101].`);
});

// @lesson -- red with a prose record's statement read as a typed record's lines (storeErasure.ts, pieceHolder's typed records alone): a passage
// naming her, whose text his record's statement holds, is read as a piece of his, and the amount the passage gives her stays.
test('@lesson a passage naming her whose text his prose record\'s statement holds is no piece of his: the amount the passage gives her goes', async () => {
    const w = await stageWorld(s);
    const namespace = 'fe'.repeat(8);
    const v = `[AMOUNT_${namespace}_1]`;
    const hers = `TEST ${HER} owes ${v}.`;
    const his = { ...debt(BO, v, `TEST ${BO} paid, and ${hers}`, `TEST ${BO} paid.`), attribution: [{ value: v, subjects: [BO] }] };
    const later = doubles([his], [{ passage: 2, attribution: [{ value: v, subjects: [HER] }] }]);
    const written = await receive(s, w, { content: `TEST ${BO} paid.\n\n${hers}`, source: 'said', namespace, tier3Tags: [{ tag: v, personal: true }] });
    for (const n of [1, 2, 3] as const) assert.equal((await stage(w, written, n, later)).kind, 'committed', `stage ${n}`);
    await erasePersonRows(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, noMasker, undefined, { giveAgain });
    const texts = (await s.sql<Array<{ text: string }>>`SELECT text FROM core.passages WHERE document_id = ${written.documentId} ORDER BY ordinal`).map((p) => p.text);
    assert.deepEqual(texts, [`TEST ${BO} paid.`, `TEST ${REDACTED} owes ${REDACTED}.`]);
});

/** Her name as a card's words had it read, a place's: the one id a name has whatever its type. And a company, which owns figures of its own. */
const HER_AS_PLACE = HER.replace('PERSON', 'LOCATION');
const COMPANY = `[ORGANIZATION_${'c1'.repeat(8)}]`;
const ERASED = [HER, HER_AS_PLACE, HER.replace('PERSON', 'ORGANIZATION')];

/** A document's passage, its brief's summary and its record's statement, null where it has none. */
async function rowsOf(written: Received) {
    const [row] = await s.sql<Array<{ passage: string; brief: string | null; record: string | null }>>`SELECT p.text AS passage, d.brief ->> 'summary' AS brief, m.content AS record
        FROM core.documents d JOIN core.passages p USING (project_id, document_id) LEFT JOIN core.memories m USING (project_id, document_id) WHERE d.document_id = ${written.documentId}`;
    return { ...row! };
}

/** `text` with each of `tags` written [REDACTED], and every other value under the tag it had: one given again under another is no longer the same text. */
const without = (text: string, tags: readonly string[]): string => tags.reduce((left, tag) => left.replaceAll(tag, REDACTED), text);

// @lesson -- red with the values written as nobody's left as they are (storeErasure.ts, standingWithHer): what she owes stays beside [REDACTED] in the passage, the brief and the
// record, and in a passage no record cites; with every one of the row taken: the company's turnover and the marquee's cost, whose line names nobody, go too; with a value taken
// where the row names her by a person's tag as well, which the model saw; and with one taken where the row holds another's name in clear, which its text shows to nobody.
test('@lesson a value the model called nobody\'s, beside her name read as a place\'s: her erasure takes it where it stands with her alone, in the passage, the brief and the record, and leaves his, a company\'s and a figure of no name', async () => {
    for (const [say, hers, clear, recorded, goes] of [
        ['her name a place\'s', HER_AS_PLACE, false, true, true], ['no record of the passage', HER_AS_PLACE, false, false, true],
        ['her name a person\'s, which the model saw', HER, false, true, false], ['another\'s name in clear in the same rows', HER_AS_PLACE, true, true, false],
    ] as const) {
        const w = await stageWorld(s);
        const namespace = 'e9'.repeat(8);
        const values = Object.fromEntries(['due', 'his', 'turnover', 'marquee'].map((name, i) => [name, `[AMOUNT_${namespace}_${i + 1}]`])) as Record<'due' | 'his' | 'turnover' | 'marquee', string>;
        const text = `TEST CARD ${hers} owes ${values.due} at the gate. ${BO} owes ${values.his}. ${COMPANY} turned over ${values.turnover}, ${hers} said.\nThe marquee cost ${values.marquee}.`;
        const attribution = [{ value: values.due, subjects: ['nobody'] }, { value: values.his, subjects: [BO] }, { value: values.turnover, subjects: ['nobody'] }, { value: values.marquee, subjects: ['nobody'] }];
        const record = {
            type: 'event', fields: { name: 'TEST dues', date: '2024-03-01', end_date: null, location: null, participants: null, outcome: null }, participants: [{ tag: BO, role: 'debtor' }],
            statement: text, evidence: '', passage: 1, event: { from: null, to: null, label: null }, attribution,
        };
        const later = doubles(recorded ? [record] : [], [{ passage: 1, attribution }], { title: 'TEST Dues', kind: 'minutes', summary: text, parties: [], defined_terms: [], sections: [], period: null, attribution });
        const written = await receive(s, w, { content: text, source: 'document', namespace, tier3Tags: Object.values(values).map((tag) => ({ tag, personal: false })) });
        for (const n of [1, 2, 3] as const) assert.equal((await stage(w, written, n, later)).kind, 'committed', `stage ${n}`);
        assert.deepEqual(await rowsOf(written), { passage: text, brief: text, record: recorded ? text : null }, `the control: every value stands in each row: ${say}`);
        if (clear) for (const table of ['passages', 'documents', 'memories']) {
            await s.sql`UPDATE core.${s.sql(table)} SET erasure_keys = ${[`ek1_${'5'.repeat(64)}`]} WHERE document_id = ${written.documentId}`;
        }
        const report = await erasePersonRows(s.db, { projectId: w.projectId, tags: ERASED, erasureKeys: [], pieceKeys: [] }, noMasker, undefined, { giveAgain });
        const left = without(text, [hers, ...(goes ? [values.due] : [])]);
        assert.deepEqual(await rowsOf(written), { passage: left, brief: left, record: recorded ? left : null }, say);
        assert.deepEqual([report.valuesHers, report.valuesUnowned], [goes ? [values.due] : [], []], `reported hers, for the dictionary's reseal: ${say}`);
    }
});

// @lesson -- red with the record that cites a passage read there by what it was written with (storeErasure.ts, citing's attribution): her record's own line loses what she owes,
// and the passage it quotes, which names nobody, keeps it.
test('@lesson a value the model called nobody\'s, in her record alone, her name read as a place\'s: her erasure takes it from the passage the record quotes too, which names nobody', async () => {
    const w = await stageWorld(s);
    const namespace = 'fa'.repeat(8), due = `[AMOUNT_${namespace}_1]`, quote = `TEST The tenant of North owes ${due}.`;
    const record = { type: 'event', fields: { name: 'TEST debt', date: '2024-03-01', end_date: null, location: null, participants: null, outcome: null }, participants: [{ tag: BO, role: 'clerk' }],
        statement: `TEST ${HER_AS_PLACE} owes ${due} for North. ${BO} wrote it down.`, evidence: quote, passage: 2, event: { from: null, to: null, label: null }, attribution: [{ value: due, subjects: ['nobody'] }] };
    const written = await receive(s, w, { content: `TEST ${HER_AS_PLACE} signed the lease for North. ${BO} saw it.\n\n${quote}`, source: 'document', namespace, tier3Tags: [{ tag: due, personal: false }] });
    for (const n of [1, 2, 3] as const) assert.equal((await stage(w, written, n, doubles([record]))).kind, 'committed', `stage ${n}`);
    await erasePersonRows(s.db, { projectId: w.projectId, tags: ERASED, erasureKeys: [], pieceKeys: [] }, noMasker, undefined, { giveAgain });
    const passages = await s.sql<Array<{ text: string }>>`SELECT text FROM core.passages WHERE document_id = ${written.documentId} ORDER BY ordinal`;
    const [left] = await s.sql<Array<{ content: string }>>`SELECT content FROM core.memories WHERE document_id = ${written.documentId}`;
    assert.deepEqual([...passages.map((p) => p.text), left?.content], [`TEST ${REDACTED} signed the lease for North. ${BO} saw it.`, `TEST The tenant of North owes ${REDACTED}.`,
        `TEST ${REDACTED} owes ${REDACTED} for North. ${BO} wrote it down.`]);
});

// @lesson -- red with a value no rule gives an owner given to the row's one person (subjects.ts, attribute), in the passage as it is first written and as its third stage writes it, in the
// brief, or in the record, whether or not the brief gave it first: her date of birth is his, and her erasure leaves it; and red with his made unowned beside hers: her erasure takes it.
test('@lesson a date of birth, which is never nobody\'s, beside her name read as a place\'s, one person in the row: her erasure takes hers and leaves his, whether it comes after the first stage or the third', async () => {
    for (const [stages, subjects, inBrief] of [[1, null, false], [3, [HER_AS_PLACE], true], [3, ['nobody'], true], [3, ['nobody'], false]] as const) {
        const w = await stageWorld(s);
        const namespace = 'ea'.repeat(8), [hers, his] = [`[DOB_${namespace}_1]`, `[DOB_${namespace}_2]`];
        const text = `TEST CARD ${HER_AS_PLACE}, born ${hers}. ${BO}, born ${his}.`, other = 'TEST The cards of two guests.', attribution = subjects === null ? [] : [{ value: hers, subjects: [...subjects] }, { value: his, subjects: [BO] }];
        const record = { type: 'event', fields: { name: 'TEST cards', date: '2024-03-01', end_date: null, location: null, participants: null, outcome: null }, participants: [{ tag: BO, role: 'guest' }],
            statement: text, evidence: '', passage: 1, event: { from: null, to: null, label: null }, attribution };
        const later = doubles([record], [{ passage: 1, attribution }], { title: 'TEST Cards', kind: 'minutes', summary: inBrief ? text : other, parties: [], defined_terms: [], sections: [],
            period: null, attribution });
        const written = await receive(s, w, { content: text, source: 'document', namespace, tier3Tags: [hers, his].map((tag) => ({ tag, personal: true })) });
        const erased = () => erasePersonRows(s.db, { projectId: w.projectId, tags: ERASED, erasureKeys: [], pieceKeys: [] }, noMasker, undefined, { giveAgain });
        for (const n of [1, 2, 3] as const) if (n <= stages) assert.equal((await stage(w, written, n, later)).kind, 'committed', `stage ${n}`);
        await erased();
        const left = without(text, [HER_AS_PLACE, hers]);
        assert.deepEqual(await rowsOf(written), { passage: left, brief: stages === 1 ? null : inBrief ? left : other, record: stages === 1 ? null : left },
            `after stage ${stages}, the model saying ${subjects ?? 'nothing yet'}, the brief ${inBrief ? 'holding them' : 'without them'}`);
    }
});
