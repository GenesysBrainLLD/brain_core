// A version's third stage whose sections are read in parts (sectionParts.ts, records.ts, stageThree.ts), on the stages' world (testing/stageWorld.ts):
// its records in the text's order whatever order their calls answered in, as many as a version holds; what becomes of them where a person of two parts is
// erased, where the document is deleted or written again while its parts are read, and where the time ends before they are masked. A fact is a line of
// its page; the model double gives those of the part it is asked for, in their order, as many as it is asked for. Every value is invented; needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { BRIEF_CALLER } from '../ingest/document/brief.ts';
import { PART_RECORDS, RECORDS_CALLER } from '../ingest/document/records.ts';
import { SCHEMA_CALLER } from '../ingest/document/schemaStep.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { AFTER_MASKINGS, MAX_VERSION_RECORDS, recordMemoryId, runStageThree, type StageThreePorts } from '../ingest/document/stageThree.ts';
import { passagesAsked } from '../ingest/document/testing/doubles.ts';
import { eraseDocument, erasePerson } from './storeErasure.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import {
    WAITS, claimed, firstPorts, laterDoubles, laterPorts, receive, stageJob, stageWorld, throughStages, type LaterDoubles, type Received,
} from './testing/stageWorld.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const [HER, HIM] = [`[PERSON_${'a1'.repeat(8)}]`, `[PERSON_${'b2'.repeat(8)}]`];
const NOBODY = async (texts: ReadonlyArray<{ readonly text: string }>) => texts.map(({ text }) => ({ text, pieceKeys: [], entries: [] }));

/** A paragraph of a thousand characters: its lines, each a fact, then a line of no fact; three make a part. */
const paragraph = (facts: readonly string[]) => [...facts, 'p'.repeat(Math.max(1, 985 - facts.join('\n').length))].join('\n');

/** The records' model double: of each part, an event a fact in the order its text states them, at most as many as asked for; `held` waits before it answers. */
function facts(base: LaterDoubles, held: (first: number) => Promise<void> = async () => {}, more = 0) {
    const calls: Array<{ readonly passages: readonly number[]; readonly most: number }> = [];
    const inner = base.model.model;
    const doubles: LaterDoubles = { ...base, model: { ...base.model, model: { async completeJson(call) {
        if (call.caller.startsWith(SCHEMA_CALLER)) return { use: ['event'], create: [] };
        if (call.caller.startsWith(BRIEF_CALLER) || !call.caller.startsWith(RECORDS_CALLER)) return inner.completeJson(call);
        const asked = passagesAsked(call.prompt);
        const most = Number(/at most (\d+):/u.exec(call.prompt)![1]) + more;
        calls.push({ passages: asked.map(({ ordinal }) => ordinal), most });
        await held(asked[0]!.ordinal);
        return { passages: [], records: asked.flatMap(({ ordinal, text }) => text.split('\n').filter((line) => line.startsWith('TEST')).map((line) => ({
            type: 'event', fields: { name: line, date: null, end_date: null, location: null, participants: null, outcome: null },
            participants: [HER, HIM].filter((tag) => line.includes(tag)).map((tag) => ({ tag, role: 'named', from: null, to: null })), statement: line, evidence: line,
            passage: ordinal, event: { from: null, to: null, label: null }, mark: { asserts: 'states', fields: null }, attribution: [],
        }))).slice(0, most) };
    } } } };
    return { doubles, calls };
}

const recordsOf = async (documentId: string) => (await s.sql<Array<{ memory_id: string; content: string; tier3_ns: string }>>`SELECT memory_id, content, tier3_ns FROM core.memories
    WHERE document_id = ${documentId}`).map((r) => ({ ...r }));
const residueOf = async (documentId: string) => (await s.sql<Array<{ residue: Record<string, number> }>>`SELECT records_residue AS residue FROM core.documents WHERE document_id = ${documentId}`)[0]!.residue;

// @lesson -- red with the records in the order their calls answered (sectionParts.ts, byPlace): a record's id is its place in its version, and a part that
// answers last has the last ids, another at each reading.
test('@lesson a section of a dense part and a thin one gives each fact once, its records\' ids their places in the text, whatever order the calls answer in, in one derived write', WAITS, async () => {
    const w = await stageWorld(s);
    const dense = Array.from({ length: PART_RECORDS + 7 }, (_, k) => `TEST dense ${String(k).padStart(2, '0')}`);
    const stated = [dense, [], [], ['TEST thin 1'], ['TEST thin 2']];
    const written = await receive(s, w, { content: stated.map(paragraph).join('\n\n') });
    const { doubles, calls } = facts(laterDoubles([]), (first) => new Promise((resolve) => { setTimeout(resolve, first === 1 ? 60 : 1); }));
    const three = await throughStages(s, w, written, 3, doubles);
    assert.deepEqual(await runStageThree(laterPorts(w, s.db, doubles), three), { kind: 'committed', written: dense.length + 2 });
    assert.deepEqual(calls.slice(0, 2).map(({ passages }) => passages), [[1, 2, 3], [4, 5]], 'its two parts');
    assert.ok(calls.length > 2 && calls.length <= 5 && calls.slice(2).every(({ passages, most }) => passages.every((ordinal) => ordinal < 4) && most === PART_RECORDS), 'then what is left of the dense one');
    const order = new Map(stated.flat().map((_, k) => [recordMemoryId(written.documentId, 1, k), k]));
    const records = (await recordsOf(written.documentId)).sort((a, b) => order.get(a.memory_id)! - order.get(b.memory_id)!);
    assert.deepEqual(records.map(({ content }) => content), stated.flat());
    assert.equal(new Set(records.map(({ tier3_ns }) => tier3_ns)).size, 1, 'masked together, as a section read whole is');
});

// @lesson -- red with what the answers give kept whatever they are (stageThree.ts, bounded): a transaction of as many records as its model cares to write; red
// with what is past the bound dropped in silence: the count of a long list is short, and nobody knows it.
test('@lesson a version holds MAX_VERSION_RECORDS records at the most, those of every part\'s start before any part\'s rest; those past it are counted, and the sections they were of told read in part', WAITS, async () => {
    const w = await stageWorld(s);
    // Ten parts of sixty facts each: each asked first for no more than leaves the others room.
    const stated = Array.from({ length: 30 }, (_, k) => Array.from({ length: 20 }, (_, n) => `TEST ${String(k).padStart(2, '0')}.${String(n).padStart(2, '0')}`));
    const run = async (more: number) => {
        const written = await receive(s, w, { content: stated.map(paragraph).join('\n\n') });
        const { doubles, calls } = facts(laterDoubles([]), undefined, more);
        const outcome = await runStageThree(laterPorts(w, s.db, doubles), await throughStages(s, w, written, 3, doubles));
        return { outcome, calls, records: await recordsOf(written.documentId), residue: await residueOf(written.documentId) };
    };
    const asked = await run(0);
    assert.deepEqual(asked.outcome, { kind: 'committed', written: MAX_VERSION_RECORDS, unread: { sections: 2, unread: 0, inPart: 2, failure: null } });
    assert.deepEqual([asked.residue.saturated, asked.residue.beyondBound], [2, 0]);
    for (let part = 0; part < 10; part += 1) assert.ok(asked.records.some(({ content }) => content.startsWith(`TEST ${String(3 * part).padStart(2, '0')}.`)), `part ${part} read`);
    // A model that gives more than it is asked for: what is past the bound is dropped, counted.
    const over = await run(30);
    assert.equal(over.records.length, MAX_VERSION_RECORDS);
    assert.ok(over.residue.beyondBound! > 0 && (over.outcome as { recordsDropped?: number }).recordsDropped === over.residue.beyondBound, JSON.stringify(over.residue));
});

// @lesson -- red with the records of a part named by a write its stage did not save, or a passage's keys left off a record of its second part: her name stays.
test('@lesson an erasure of a person whom two parts of one section name takes every record of hers alone, rewrites the others\', and leaves her tag in no row; the other parts\' records stay as they were', WAITS, async () => {
    const w = await stageWorld(s);
    const stated = [[`TEST ${HER} opened the gate`], ['TEST the mill was closed'], [], [`TEST ${HER} met ${HIM}`, `TEST ${HIM} kept the books`], [], []];
    const written = await receive(s, w, { content: stated.map(paragraph).join('\n\n') });
    const { doubles, calls } = facts(laterDoubles([HER, HIM]));
    assert.deepEqual(await runStageThree(laterPorts(w, s.db, doubles), await throughStages(s, w, written, 3, doubles)), { kind: 'committed', written: 4 });
    assert.equal(calls.length, 2, 'the control: two parts, each naming her');
    await erasePerson(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, NOBODY);
    const left = (await recordsOf(written.documentId)).map(({ content }) => content).sort();
    assert.ok(left.includes(`TEST ${HIM} kept the books`) && left.includes('TEST the mill was closed') && !left.some((text) => text.includes(HER)), JSON.stringify(left));
    const [held] = await s.sql<Array<{ n: number }>>`SELECT (SELECT count(*) FROM core.passages WHERE document_id = ${written.documentId} AND pg_catalog.strpos(text, ${HER}) > 0)::int
        + (SELECT count(*) FROM core.memories m WHERE m.document_id = ${written.documentId} AND pg_catalog.strpos(pg_catalog.to_jsonb(m)::text, ${HER}) > 0)::int
        + (SELECT count(*) FROM core.record_participants WHERE project_id = ${w.projectId} AND participant = ${HER})::int AS n`;
    assert.equal(held!.n, 0, 'her tag in no passage, record or participant');
});

/** A third stage held at its parts' calls while the lesson does something to its document, then let go: what it came to. */
async function meanwhile(act: (written: Received, w: Awaited<ReturnType<typeof stageWorld>>, doubles: LaterDoubles) => Promise<unknown>) {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: Array.from({ length: 6 }, (_, k) => paragraph([`TEST fact ${k}`])).join('\n\n') });
    let [release, reach] = [() => {}, () => {}];
    const [gate, reached] = [new Promise<void>((resolve) => { release = resolve; }), new Promise<void>((resolve) => { reach = resolve; })];
    let waiting = 0;
    const { doubles, calls } = facts(laterDoubles([]), async () => {
        if (++waiting === 2) reach();
        await gate;
    });
    const attempt = runStageThree(laterPorts(w, s.db, doubles), await throughStages(s, w, written, 3, doubles));
    await reached;
    await act(written, w, doubles);
    release();
    return { outcome: await attempt, written, calls };
}

// @lesson -- red with the stage's transition not held to the version its parts were read of: the records of a document that is gone are written.
test('@lesson a document deleted while its parts are read has no record, its stage ended as left, and nothing of it asked again', WAITS, async () => {
    const { outcome, written, calls } = await meanwhile(async ({ documentId }, w) => { assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId }), { erased: true }); });
    assert.deepEqual([outcome, await recordsOf(written.documentId), calls.length], [{ kind: 'left' }, [], 2]);
});

test('@lesson a document written again while the parts of its version before are read holds none of their records, that version\'s stage ended as left', WAITS, async () => {
    const { outcome, written } = await meanwhile(async ({ memoryId }, w, doubles) => {
        const again = await receive(s, w, { content: 'TEST another text', memoryId });
        const [one] = await claimed(s, [stageJob(again, 1)]);
        assert.equal((await runStageOne(firstPorts(w, s.db, doubles.embed), one!)).kind, 'committed');
    });
    assert.deepEqual([outcome, await recordsOf(written.documentId)], [{ kind: 'left' }, []]);
});

// @lesson -- red with a masking begun whatever time is left (stageThree.ts, AFTER_MASKINGS): the attempt's deadline comes in the middle of it, and takes the
// records that were masked before; red with the late section left unsaid: a document short of a section says it is whole.
test('@lesson a section whose answers come once no time is left to mask them is unread, told, and the records masked before are written', WAITS, async () => {
    const w = await stageWorld(s);
    // Two sections: eighteen paragraphs, and one.
    const written = await receive(s, w, { content: Array.from({ length: 19 }, (_, k) => paragraph([`TEST fact ${String(k).padStart(2, '0')}`])).join('\n\n') });
    const { doubles } = facts(laterDoubles([]), (first) => new Promise((resolve) => { setTimeout(resolve, first === 19 ? 1 : 40); }));
    const three = await throughStages(s, w, written, 3, doubles);
    let masked = 0;
    const base = laterPorts(w, s.db, doubles);
    const ports: StageThreePorts = {
        ...base,
        masker: { ...base.masker, derivedMask: async (...asked: Parameters<typeof base.masker.derivedMask>) => { masked += 1; return base.masker.derivedMask(...asked); } },
        leftMs: (share) => (share === AFTER_MASKINGS && masked > 0 ? 0 : 500_000),
    };
    assert.deepEqual(await runStageThree(ports, three), { kind: 'committed', written: 1, unread: { sections: 2, unread: 1, inPart: 0, failure: null } });
    assert.deepEqual([(await recordsOf(written.documentId)).map(({ content }) => content), (await residueOf(written.documentId)).unread], [['TEST fact 18'], 1]);
});
