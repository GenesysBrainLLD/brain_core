// A version's third stage whose sections are read on in parts (sectionParts.ts, records.ts, stageThree.ts), on the stages' world (testing/stageWorld.ts):
// its records in the text's order whatever order their calls answered in, as many as a version holds; what becomes of them where a person whom two answers name,
// or whose sum one of them calls nobody's, is erased, where the document is deleted or written again while it is read, and where the time ends before they are
// masked. A fact is a line of its page; the model double gives those of what it is asked for, in their order, as many as
// it is asked for. Every value is invented; needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { ModelCallDeferred, ModelCallRefused, ModelCallRetryable, type ModelCallFailure } from '../../../../packages/model-client/src/index.ts';
import { BRIEF_CALLER } from '../ingest/document/brief.ts';
import { PART_RECORDS, RECORDS_CALLER } from '../ingest/document/records.ts';
import { SCHEMA_CALLER } from '../ingest/document/schemaStep.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { AFTER_MASKINGS, MAX_VERSION_RECORDS, recordMemoryId, runStageThree, type StageThreePorts } from '../ingest/document/stageThree.ts';
import { passagesAsked } from '../ingest/document/testing/doubles.ts';
import type { ModelCall } from '../model/ports.ts';
import { INGEST_JOB_ATTEMPTS } from '../schema/index.ts';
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

/** A paragraph of a thousand characters: its lines, each a fact, then a line of no fact; eighteen make a section. */
const paragraph = (facts: readonly string[]) => [...facts, 'p'.repeat(Math.max(1, 985 - facts.join('\n').length))].join('\n');

/** The records' model double: of each call, an event a fact of what it is asked for, in their order, but those written already; `held` waits before it answers, and `gives` `more` than asked. */
function facts(base: LaterDoubles, held: (call: number) => Promise<void> = async () => {}, more = 0) {
    const calls: Array<{ readonly passages: readonly number[]; readonly whole: boolean; readonly most: number }> = [];
    const inner = base.model.model;
    const doubles: LaterDoubles = { ...base, model: { ...base.model, model: { async completeJson(call) {
        if (call.caller.startsWith(SCHEMA_CALLER)) return { use: ['event'], create: [] };
        if (call.caller.startsWith(BRIEF_CALLER) || !call.caller.startsWith(RECORDS_CALLER)) return inner.completeJson(call);
        const asked = passagesAsked(call.prompt);
        const most = Number(/at most (\d+):/u.exec(call.prompt)![1]) + more;
        const written = JSON.parse(/^ALREADY WRITTEN .*\n(.*)$/mu.exec(call.prompt)?.[1] ?? '[]') as string[];
        const n = calls.push({ passages: asked.map(({ ordinal }) => ordinal), whole: !call.prompt.includes('<part>'), most });
        await held(n);
        return { passages: [], records: asked.flatMap(({ ordinal, text }) => text.split('\n').filter((line) => line.startsWith('TEST') && !written.includes(line)).map((line) => ({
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

// @lesson -- red with the records in the order their calls answered (records.ts, gather): a record's id is its place in its version, and a part that
// answers last has the last ids, another at each reading.
test('@lesson a dense section gives each fact once, its records\' ids their places in the text, whatever order the calls answer in, in the derived writes of one section', WAITS, async () => {
    const w = await stageWorld(s);
    const stated = Array.from({ length: 6 }, (_, p) => Array.from({ length: 12 }, (_fact, k) => `TEST fact ${p}.${String(k).padStart(2, '0')}`));
    const written = await receive(s, w, { content: stated.map(paragraph).join('\n\n') });
    const { doubles, calls } = facts(laterDoubles([]), (n) => new Promise((resolve) => { setTimeout(resolve, n === 2 ? 60 : 1); }));
    const three = await throughStages(s, w, written, 3, doubles);
    assert.deepEqual(await runStageThree(laterPorts(w, s.db, doubles), three), { kind: 'committed', written: 72 });
    assert.deepEqual(calls.map(({ whole, most }) => [whole, most]), [[true, PART_RECORDS], ...calls.slice(1).map(() => [false, PART_RECORDS])], 'whole, then what it left');
    assert.ok(calls.length >= 4 && calls[1]!.passages.includes(3) && !calls.slice(1).some(({ passages }) => passages.includes(1)), 'from the third paragraph on');
    const order = new Map(stated.flat().map((_, k) => [recordMemoryId(written.documentId, 1, k), k]));
    const records = (await recordsOf(written.documentId)).sort((a, b) => order.get(a.memory_id)! - order.get(b.memory_id)!);
    assert.deepEqual(records.map(({ content }) => content), stated.flat());
    const writes = records.map(({ tier3_ns }) => tier3_ns);
    assert.ok(writes.every((ns, k) => k === 0 || ns === writes[k - 1] || !writes.slice(0, k).includes(ns)), 'each write of records that follow one another');
});

// @lesson -- red with what the answers give kept whatever they are (stageThree.ts, bounded): a transaction of as many records as its model cares to write; red
// with the version's first records kept: the last section has none; red with what is past the bound dropped in silence: the count of a long list is short, and
// nobody knows it.
test('@lesson a version holds MAX_VERSION_RECORDS records at the most, shared by its sections; those past it are counted, and the sections they were of told read in part', WAITS, async () => {
    const w = await stageWorld(s);
    // Three sections: two of four hundred facts, and one of ten.
    const stated = Array.from({ length: 37 }, (_, k) => (k < 36 ? Array.from({ length: k % 18 < 16 ? 25 : 0 }, (_fact, n) => `TEST ${String(k).padStart(2, '0')}.${String(n).padStart(2, '0')}`) : Array.from({ length: 10 }, (_fact, n) => `TEST 36.${n}`)));
    const run = async (more: number) => {
        const written = await receive(s, w, { content: stated.map(paragraph).join('\n\n') });
        const { doubles, calls } = facts(laterDoubles([]), undefined, more);
        const outcome = await runStageThree(laterPorts(w, s.db, doubles), await throughStages(s, w, written, 3, doubles));
        const records = await recordsOf(written.documentId);
        const per = [0, 18, 36].map((from) => records.filter(({ content }) => Number(content.slice(5, 7)) >= from && Number(content.slice(5, 7)) < from + 18).length);
        return { outcome, calls, records, per, residue: await residueOf(written.documentId) };
    };
    const asked = await run(0);
    assert.deepEqual([(asked.outcome as { unread?: unknown }).unread, asked.per[2], asked.residue.saturated], [{ sections: 3, unread: 0, inPart: 2, failure: null }, 10, 2]);
    assert.ok(asked.records.length > MAX_VERSION_RECORDS - 10 && asked.records.length <= MAX_VERSION_RECORDS && asked.per.slice(0, 2).every((n) => n > MAX_VERSION_RECORDS / 3 - 5), `${asked.per.join(', ')} records a section`);
    // A model that gives more than it is asked for: what is past the bound is dropped, counted.
    const over = await run(35);
    assert.deepEqual([over.records.length, over.per[2]], [MAX_VERSION_RECORDS, 10]);
    assert.ok(over.per.every((n) => n === 10 || n >= MAX_VERSION_RECORDS / 3), `${over.per.join(', ')} records a section`);
    assert.ok(over.residue.beyondBound! > 0 && (over.outcome as { recordsDropped?: number }).recordsDropped === over.residue.beyondBound, JSON.stringify(over.residue));
});

// @lesson -- red with a section whose records the version's bound cuts not told (stageThree.ts, bounded): its calls read it to its end, and the count of its facts is short with
// nobody told; red with it taken for one that no call read whole (runStageThree, `short`): a sum its answers call nobody's goes with anybody that its page names.
test('@lesson sections read to their end that state together more than a version holds keep as many records each, and are told read in part, though what they say of a page\'s values is the whole of it', WAITS, async () => {
    const w = await stageWorld(s);
    // Eight sections of a hundred and twenty-six lines: twenty-five facts in the first fifty-five, then forty-six, more than those let expect. The first page names two persons and a sum.
    const states = (n: number) => (n < 55 ? (n * 5) % 11 < 5 : ((n - 55) * 46) % 71 < 46);
    const [ns, blank] = ['e'.repeat(16), Array.from({ length: 7 }, (_, n) => n).find((n) => !states(n))!];
    const sum = `[AMOUNT_${ns}_1]`;
    const line = (at: number, n: number) => (states(n) ? `TEST ${at}.${String(n).padStart(3, '0')} ` : at === 0 && n === blank ? `${HER} ${HIM} ${sum} ` : '').padEnd(139, 'q');
    const content = Array.from({ length: 8 }, (_, at) => Array.from({ length: 18 }, (_p, p) => Array.from({ length: 7 }, (_l, n) => line(at, p * 7 + n)).join('\n')).join('\n\n')).join('\n\n');
    const written = await receive(s, w, { content, namespace: ns, tier3Tags: [{ tag: sum, personal: false }] });
    const { doubles, calls } = facts(laterDoubles([HER, HIM]));
    const inner = doubles.model.model;
    const model = { completeJson: async (call: ModelCall) => {
        const answer = await inner.completeJson(call);
        return call.caller.startsWith(RECORDS_CALLER) ? { ...answer as object, passages: [{ passage: 1, attribution: [{ value: sum, subjects: ['nobody'] }] }] } : answer;
    } };
    const outcome = await runStageThree({ ...laterPorts(w, s.db, doubles), model }, await throughStages(s, w, written, 3, doubles));
    assert.deepEqual([calls.filter(({ whole }) => whole).length, calls.length], [8, 24], 'the control: each section whole, and what is left in two parts, both read to their end');
    assert.deepEqual(outcome, { kind: 'committed', written: MAX_VERSION_RECORDS, recordsDropped: 8 * 71 - MAX_VERSION_RECORDS, unread: { sections: 8, unread: 0, inPart: 8, failure: null } });
    const records = await recordsOf(written.documentId);
    assert.deepEqual(Array.from({ length: 8 }, (_, at) => records.filter(({ content: text }) => text.startsWith(`TEST ${at}.`)).length), Array.from({ length: 8 }, () => MAX_VERSION_RECORDS / 8));
    const [page] = await s.sql<Array<{ subjects: unknown }>>`SELECT value_subjects AS subjects FROM core.passages WHERE document_id = ${written.documentId} AND pg_catalog.strpos(text, ${sum}) > 0`;
    assert.deepEqual(page!.subjects, { [sum]: 'nobody' });
});

// @lesson -- red with the records of a part named by a write its stage did not save, or a passage's keys left off a record of its second part: her name stays.
test('@lesson an erasure of a person whom two answers of one section name takes every record of hers alone, rewrites the others\', and leaves her tag in no row; the other records stay as they were', WAITS, async () => {
    const w = await stageWorld(s);
    const stated = [[`TEST ${HER} opened the gate`, ...Array.from({ length: PART_RECORDS - 2 }, (_, k) => `TEST the mill was closed on day ${k}`)], ['TEST the mill was closed'], [], [`TEST ${HER} met ${HIM}`, `TEST ${HIM} kept the books`], [], []];
    const written = await receive(s, w, { content: stated.map(paragraph).join('\n\n') });
    const { doubles, calls } = facts(laterDoubles([HER, HIM]));
    assert.deepEqual(await runStageThree(laterPorts(w, s.db, doubles), await throughStages(s, w, written, 3, doubles)), { kind: 'committed', written: PART_RECORDS + 2 });
    assert.deepEqual(calls.map(({ whole }) => whole), [true, false], 'the control: two answers, each naming her');
    await erasePerson(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, NOBODY);
    const left = (await recordsOf(written.documentId)).map(({ content }) => content).sort();
    assert.ok(left.includes(`TEST ${HIM} kept the books`) && left.includes('TEST the mill was closed') && !left.some((text) => text.includes(HER)), JSON.stringify(left));
    const [held] = await s.sql<Array<{ n: number }>>`SELECT (SELECT count(*) FROM core.passages WHERE document_id = ${written.documentId} AND pg_catalog.strpos(text, ${HER}) > 0)::int
        + (SELECT count(*) FROM core.memories m WHERE m.document_id = ${written.documentId} AND pg_catalog.strpos(pg_catalog.to_jsonb(m)::text, ${HER}) > 0)::int
        + (SELECT count(*) FROM core.record_participants WHERE project_id = ${w.projectId} AND participant = ${HER})::int AS n`;
    assert.equal(held!.n, 0, 'her tag in no passage, record or participant');
});

/** A third stage held at the calls for what its first answer left while the lesson does something to its document, then let go: what it came to. */
async function meanwhile(act: (written: Received, w: Awaited<ReturnType<typeof stageWorld>>, doubles: LaterDoubles) => Promise<unknown>) {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: Array.from({ length: 5 }, (_, p) => paragraph(Array.from({ length: 12 }, (_fact, k) => `TEST fact ${p}.${k}`))).join('\n\n') });
    let [release, reach] = [() => {}, () => {}];
    const [gate, reached] = [new Promise<void>((resolve) => { release = resolve; }), new Promise<void>((resolve) => { reach = resolve; })];
    const { doubles, calls } = facts(laterDoubles([]), async (n) => {
        if (n === 3) reach();
        if (n > 1) await gate;
    });
    const attempt = runStageThree(laterPorts(w, s.db, doubles), await throughStages(s, w, written, 3, doubles));
    await reached;
    await act(written, w, doubles);
    release();
    return { outcome: await attempt, written, calls };
}

// @lesson -- red with the stage's transition not held to the version its parts were read of: the records of a document that is gone are written.
test('@lesson a document deleted while what its first answer left is read has no record, its stage ended as left, and nothing of it asked again', WAITS, async () => {
    const { outcome, written, calls } = await meanwhile(async ({ documentId }, w) => { assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId }), { erased: true }); });
    assert.deepEqual([outcome, await recordsOf(written.documentId), calls.length], [{ kind: 'left' }, [], 4]);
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
    const { doubles } = facts(laterDoubles([]), (n) => new Promise((resolve) => { setTimeout(resolve, n === 2 ? 1 : 40); }));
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

// @lesson -- red with the attempt's end told to its maskings by a masking alone (stageThree.ts, readAll, `ended`): a quota spent under one section's call leaves the masker
// every other section's records, for an attempt that keeps none.
test('@lesson once a section\'s call meets what ends the attempt, no other section\'s records are masked', WAITS, async () => {
    const w = await stageWorld(s);
    // Three sections of a fact each: two answer at once, and the third's call meets a spent quota while the first's record is masked.
    const written = await receive(s, w, { content: Array.from({ length: 37 }, (_, k) => paragraph(k % 18 === 0 ? [`TEST fact ${k}`] : [])).join('\n\n') });
    const { doubles } = facts(laterDoubles([]));
    const three = await throughStages(s, w, written, 3, doubles);
    let [reach, spend] = [() => {}, () => {}];
    const [masking, spent] = [new Promise<void>((resolve) => { reach = resolve; }), new Promise<void>((resolve) => { spend = resolve; })];
    let [asked, masked] = [0, 0];
    const base = laterPorts(w, s.db, doubles);
    const ports: StageThreePorts = {
        ...base,
        model: { completeJson: async (call) => {
            if (!call.caller.startsWith(RECORDS_CALLER) || (asked += 1) < 3) return base.model.completeJson(call);
            await masking;
            spend();
            throw new ModelCallDeferred({ status: 429, code: 'insufficient_quota' });
        } },
        masker: { ...base.masker, derivedMask: async (...of: Parameters<typeof base.masker.derivedMask>) => {
            masked += 1;
            reach();
            await spent;
            return base.masker.derivedMask(...of);
        } },
    };
    await assert.rejects(runStageThree(ports, three), ModelCallDeferred);
    assert.deepEqual([asked, masked], [3, 1], 'the masking under way alone');
});

// @lesson -- red with the attempt's number not told to the reading (stageThree.ts, `triedAgain`): on the last attempt a document loses all it read for a wait that no queue
// keeps, or on the first every section it read is written short of one that the next would have read.
test('@lesson a wait past the time left ends an attempt that another follows, nothing written, and on the last leaves its section alone unread, told', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: Array.from({ length: 19 }, (_, k) => paragraph([`TEST fact ${String(k).padStart(2, '0')}`])).join('\n\n') });
    const { doubles } = facts(laterDoubles([]));
    const three = await throughStages(s, w, written, 3, doubles);
    const base = laterPorts(w, s.db, doubles);
    const limited = new ModelCallRetryable({ status: 429, code: 'rate_limit_exceeded', retryAfterMs: 3_600_000 });
    const ports: StageThreePorts = { ...base, model: { completeJson: async (call) => {
        if (call.caller.startsWith(RECORDS_CALLER) && passagesAsked(call.prompt).some(({ ordinal }) => ordinal === 19)) throw limited;
        return base.model.completeJson(call);
    } } };
    await assert.rejects(runStageThree(ports, { ...three, attempt: INGEST_JOB_ATTEMPTS - 1 }), limited);
    assert.deepEqual(await recordsOf(written.documentId), []);
    assert.deepEqual(await runStageThree(ports, { ...three, attempt: INGEST_JOB_ATTEMPTS }), { kind: 'committed', written: 18, unread: { sections: 2, unread: 1, inPart: 0, failure: limited } });
});

/** The type a stage proposes, and a record of it: what two stages create at once, so that one of them reads again. */
const VISIT = { name: 'site_visit', standard: null, description: 'TEST A visit to a site.', fields: [{ name: 'site', type: 'string', description: 'TEST the site visited' }], succession: 'each', subject: [], unit_key: [],
    reference: null, personal_values: [], period: null };
const VISITED = { type: 'site_visit', fields: { site: 'TEST Depot' }, participants: [], statement: 'TEST The depot was visited.', evidence: '', passage: 1, event: { from: null, to: null, label: null },
    mark: { asserts: 'states', fields: null }, attribution: [] };

// @lesson -- red with the first answer's word kept of a passage's value (stageThree.ts, subjectsOf): the sum of a payroll's total, which is somebody's pay too, is
// nobody's, and stays in the passage once she is erased; red with a reading again's word left out, or put in the first's place; red with nobody's heard of a
// section that no call read whole (`short`): the line that says the sum is hers may be the one that was not read.
test('@lesson a sum that one answer calls nobody\'s and another somebody\'s is hers, in whatever order they came, in three answers too, beside a stretch no call read and in a reading again: her erasure leaves it nowhere', WAITS, async () => {
    const payroll = ['Total SUM', ...Array.from({ length: 60 }, (_, k) => `TEST entry ${String(k).padStart(2, '0')}`), `${HER} SUM`, `${HIM} kept the books`].join('\n');
    let worlds = 0;
    /** A document of the payroll's page read to its end, its answers' word on the sum by `says`, by the call's number; then her erasure: how many passages and records held the sum, before and after. */
    const erased = async (says: (n: number) => readonly string[] | null, options: { readonly refuses?: number; readonly again?: true } = {}) => {
        const w = await stageWorld(s);
        const ns = (worlds += 1).toString(16).padStart(16, 'd');
        const sum = `[AMOUNT_${ns}_1]`;
        const written = await receive(s, w, { content: options.again ? `TEST Depot visited by ${HER}, paid ${sum}.` : payroll.replaceAll('SUM', sum), namespace: ns, tier3Tags: [{ tag: sum, personal: false }] });
        const { doubles } = facts(laterDoubles([HER, HIM]));
        const three = await throughStages(s, w, written, 3, doubles);
        const other = options.again ? await throughStages(s, w, await receive(s, w, { content: 'TEST Depot.' }), 3, doubles) : null;
        const visiting = { completeJson: async (call: ModelCall) => (call.caller.startsWith(SCHEMA_CALLER) ? { use: [], create: [VISIT] } : { records: [VISITED], passages: [] }) };
        const inner = doubles.model.model;
        let calls = 0;
        const model = { completeJson: async (call: ModelCall) => {
            if (!call.caller.startsWith(RECORDS_CALLER)) return options.again ? visiting.completeJson(call) : inner.completeJson(call);
            const n = calls++;
            // Another document's stage creates the type meanwhile: this one reads again for it.
            if (other !== null && n === 0) assert.equal((await runStageThree({ ...laterPorts(w, s.db, doubles), model: visiting }, other)).kind, 'committed');
            if (n === options.refuses) throw new ModelCallRefused({ status: 400, code: 'content_filter' });
            const answer = (options.again ? await visiting.completeJson(call) : await inner.completeJson(call)) as { readonly records: readonly unknown[] };
            const subjects = says(n);
            return { ...answer, passages: subjects === null ? [] : [{ passage: 1, attribution: [{ value: sum, subjects }] }] };
        } };
        const outcome = await runStageThree({ ...laterPorts(w, s.db, doubles), model }, three);
        assert.equal(outcome.kind, 'committed');
        const held = async () => (await s.sql<Array<{ n: number }>>`SELECT (SELECT count(*) FROM core.passages WHERE document_id = ${written.documentId} AND pg_catalog.strpos(text, ${sum}) > 0)::int
            + (SELECT count(*) FROM core.memories m WHERE m.document_id = ${written.documentId} AND pg_catalog.strpos(pg_catalog.to_jsonb(m)::text, ${sum}) > 0)::int AS n`)[0]!.n;
        const before = await held();
        await erasePerson(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, NOBODY);
        return [calls, before, await held()];
    };
    for (const hers of [0, 1, 2]) assert.deepEqual(await erased((n) => [n === hers ? HER : 'nobody']), [4, 1, 0], `hers by answer ${hers + 1} of four`);
    assert.deepEqual(await erased((n) => (n === 0 ? ['nobody'] : n === 1 ? [HER] : null), { refuses: 3 }), [4, 1, 0], 'beside a stretch no call read');
    assert.deepEqual(await erased((n) => (n === 0 ? null : ['nobody']), { refuses: 1 }), [4, 1, 0], 'nobody\'s by every answer, beside a stretch no call read, which may say whose it is');
    assert.deepEqual(await erased(() => ['nobody']), [4, 1, 1], 'the control: nobody\'s by every answer of a section read whole, it stays');
    assert.deepEqual(await erased((n) => [n === 1 ? HER : 'nobody'], { again: true }), [2, 1, 0], 'hers by the reading again alone');
    assert.deepEqual(await erased((n) => [n === 0 ? HER : 'nobody'], { again: true }), [2, 1, 0], 'and by the first reading alone');
});

// @lesson -- red with what the first reading left in part forgotten once the catalog moved, with a section that the reading again could not read left unsaid, or with the first's
// failure told for the second's (stageThree.ts, runStageThree, `kept`): a document short of records says it is whole, or says another reason.
test('@lesson where another stage creates the type meanwhile, the sections left in part by either reading are told, with what the last one that failed came to', WAITS, async () => {
    // Three sections: the first states five visits more than an answer holds, the others one each.
    const stated = Array.from({ length: 37 }, (_, k) => (k === 0 ? Array.from({ length: PART_RECORDS + 5 }, (_line, n) => `TEST depot ${n + 10} visited`) : k % 18 === 0 ? [`TEST mill ${k} visited`] : []));
    const readAgain = async (refusedAgain: boolean) => {
        const w = await stageWorld(s);
        const { doubles } = facts(laterDoubles([]));
        const three = await throughStages(s, w, await receive(s, w, { content: stated.map(paragraph).join('\n\n') }), 3, doubles);
        const other = await throughStages(s, w, await receive(s, w, { content: 'TEST Depot.' }), 3, doubles);
        const visiting = (records: readonly unknown[]) => ({ completeJson: async (call: ModelCall) => (call.caller.startsWith(SCHEMA_CALLER) ? { use: [], create: [VISIT] } : { records, passages: [] }) });
        const asked = new Map<string, number>();
        const model = { completeJson: async (call: ModelCall) => {
            if (!call.caller.startsWith(RECORDS_CALLER)) return visiting([]).completeJson(call);
            const shown = passagesAsked(call.prompt);
            const what = `${shown[0]!.ordinal}${call.prompt.includes('<part>') ? ' in part' : ''}`;
            const nth = (asked.get(what) ?? 0) + 1;
            asked.set(what, nth);
            if (what === '1' && nth === 1) assert.equal((await runStageThree({ ...laterPorts(w, s.db, doubles), model: visiting([VISITED]) }, other)).kind, 'committed');
            // What the first section's answer leaves, refused at the first reading; the second section, at the reading again.
            if (what === '1 in part' && nth === 1) throw new ModelCallRefused({ status: 400, code: 'first' });
            if (what === '19' && nth === 2 && refusedAgain) throw new ModelCallRefused({ status: 400, code: 'again' });
            const most = Number(/at most (\d+):/u.exec(call.prompt)![1]);
            return { passages: [], records: shown.flatMap(({ ordinal, text }) => text.split('\n').filter((line) => line.startsWith('TEST'))
                .map((line) => ({ ...VISITED, fields: { site: line }, statement: line, evidence: line, passage: ordinal }))).slice(0, most) };
        } };
        const outcome = await runStageThree({ ...laterPorts(w, s.db, doubles), model }, three) as { readonly written: number; readonly unread: { readonly inPart: number; readonly failure: ModelCallFailure } };
        return [[...new Set(asked.values())], outcome.written, { ...outcome.unread, failure: outcome.unread.failure.code }];
    };
    assert.deepEqual(await readAgain(false), [[2], PART_RECORDS + 7, { sections: 3, unread: 0, inPart: 1, failure: 'first' }]);
    assert.deepEqual(await readAgain(true), [[2], PART_RECORDS + 6, { sections: 3, unread: 0, inPart: 2, failure: 'again' }]);
});
