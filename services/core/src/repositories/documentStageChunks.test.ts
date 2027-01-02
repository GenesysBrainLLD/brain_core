// A version's third stage whose records are masked in several derived writes (records.ts, maskedInChunks; stageThree.ts), on the stages'
// world (testing/stageWorld.ts): each write saved with its provenance and named by its records, every one retired with its version and by
// an erasure that takes its last record; what the stage left of its records, by why, on the version's row (records_residue); and the
// stage's bound on its sections, those past it unread, counted, no model asked. And its second stage's brief, held to the same bounds
// (brief.ts): refused, or past its source's budget, it commits with no brief and what it left on the row (brief_residue), and the third
// stage runs. Every value is invented; needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { MAX_SOURCE_WRITES, type DerivedMaskRequest } from '../../../../packages/masker-wire/src/index.ts';
import { BRIEF_CALLER } from '../ingest/document/brief.ts';
import { RECORDS_CALLER } from '../ingest/document/records.ts';
import { SCHEMA_CALLER } from '../ingest/document/schemaStep.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { runStageThree, type StageThreePorts } from '../ingest/document/stageThree.ts';
import { runStageTwo } from '../ingest/document/stageTwo.ts';
import { MaskerRefused } from '../masker/channel.ts';
import { recordTypes } from '../schema/index.ts';
import { DICTIONARY_BLOB_MAX_BYTES, DICTIONARY_PIECES_MAX } from '../schema/masking-registry.ts';
import { erasePerson } from './storeErasure.ts';
import { readSearchSource } from './storeReads.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import {
    WAITS, claimed, firstPorts, laterDoubles, laterPorts, receive, stageJob, stageWorld, throughStages, type LaterDoubles, type Received, type StageWorld,
} from './testing/stageWorld.ts';
import { within } from '../../../../tools/tests/testing/within.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const ONE = `[PERSON_${'a1'.repeat(8)}]`;
const TWO = `[PERSON_${'b2'.repeat(8)}]`;

/** A note's type as an agent declares one: three long texts, no unit, no period, no personal value. */
const NOTE = {
    typeName: 'test_long_note', version: 1, origin: 'declared', standard: null, description: 'TEST A long note.', fields: [
        { name: 'first', type: 'string', description: 'TEST Its first part.' }, { name: 'second', type: 'string', description: 'TEST Its second part.' },
        { name: 'third', type: 'string', description: 'TEST Its third part.' },
    ],
} as const;

/** A note by `who` of some 4,000 UTF-16 units: three fit in a records' write with their context (records.ts, RECORDS_WRITE_UNITS), a fourth goes in another. */
const longNote = (n: number, who: string) => ({
    type: NOTE.typeName, fields: { first: `TEST ${n} ${'f'.repeat(1_300)}`, second: `TEST ${n} ${'s'.repeat(1_300)}`, third: `TEST ${n} ${'t'.repeat(1_300)}` },
    participants: [{ tag: who, role: 'author', from: null, to: null }], statement: `TEST ${who} wrote the note ${n}.`, evidence: '', passage: 1,
    event: { from: null, to: null, label: null }, attribution: [],
});

/** What a third stage tells of its version where it left some of its sections: how many, those unread, those read in part, no call having failed. */
const left = (sections: number, unread: number, inPart = 0) => ({ unread: { sections, unread, inPart, failure: null } });

/**
 * The model double of a third stage: the type given used, the types `create` proposed, and `records` a section's answer, of its call's
 * number and its first passage.
 */
function answering(base: LaterDoubles, use: string, records: (call: number, firstPassage: number) => readonly unknown[], create: readonly unknown[] = []): LaterDoubles {
    const inner = base.model.model;
    let calls = 0;
    return { ...base, model: { ...base.model, model: { async completeJson(call) {
        if (call.caller.startsWith(SCHEMA_CALLER)) return { use: [use], create };
        if (call.caller.startsWith(RECORDS_CALLER)) {
            await inner.completeJson(call);
            return { records: records(++calls, Number(/<passage ordinal="(\d+)"/u.exec(call.prompt)?.[1] ?? 1)), passages: [] };
        }
        if (!call.caller.startsWith(BRIEF_CALLER)) throw new Error(`the model double has no answer for ${call.caller}`);
        return inner.completeJson(call);
    } } } };
}

/** A version of four long notes, three by ONE and one by TWO, through its third stage, its type in the catalog: the world, the write, its doubles. */
async function fourNotes(): Promise<{ readonly w: StageWorld; readonly written: Received; readonly doubles: LaterDoubles }> {
    const w = await stageWorld(s);
    await s.db.insert(recordTypes).values({ ...NOTE, projectId: w.projectId, fields: NOTE.fields.map((f) => ({ ...f, required: false })), unitKey: [], personalValues: [], period: null,
        succession: 'each', subject: [] });
    const written = await receive(s, w, { content: `TEST ${ONE} and ${TWO} wrote the notes.` });
    const doubles = answering(laterDoubles([ONE, TWO]), NOTE.typeName, () => [longNote(1, ONE), longNote(2, ONE), longNote(3, ONE), longNote(4, TWO)]);
    const three = await throughStages(s, w, written, 3, doubles);
    assert.deepEqual(await runStageThree(laterPorts(w, s.db, doubles), three), { kind: 'committed', written: 4 });
    return { w, written, doubles };
}

/** The version's records by their statements, with the namespace each names, and the writes' rows those namespaces have. */
async function writesOf(w: StageWorld, written: Received) {
    const records = await s.sql<Array<{ content: string; tier3_ns: string }>>`SELECT content, tier3_ns FROM core.memories WHERE document_id = ${written.documentId}
        ORDER BY content`;
    const namespaces = await s.sql<Array<{ ns: string; sources: string[]; generating_call: string; pieces: number }>>`SELECT n.ns, n.sources, n.generating_call,
        (SELECT count(*) FROM core.family_tier3_dictionaries d WHERE d.project_id = n.project_id AND d.ns = n.ns)::int AS pieces
        FROM core.tier3_namespaces n WHERE n.project_id = ${w.projectId} AND n.generating_call = ${`${RECORDS_CALLER}${written.documentId}`} ORDER BY n.ns`;
    return { records: records.map((r) => ({ ...r })), namespaces: namespaces.map((n) => ({ ...n })) };
}

// @lesson -- red with a section's records masked as one write (records.ts, maskedInChunks): four records of 4,000 units, past a records'
// write together, are one; red with only the first write saved (stageThree.ts, the writes saved): the
// fourth record names a namespace no row of core.tier3_namespaces holds, refused at the commit (memories_tier3_ns_fk); red with an
// agent's read of a brief's or a record's text without the writes its derived write names (storeReads.ts, readSearchSource).
test('a section\'s records in two derived writes: each saved with the section\'s writes as its sources and the records\' call, named by its records, an agent\'s read of a record or the brief naming them in its one statement; an erasure that takes every record of one retires it and keeps the other', WAITS, async () => {
    const { w, written } = await fourNotes();
    const before = await writesOf(w, written);
    const [a, b] = [before.records[0]!.tier3_ns, before.records[3]!.tier3_ns];
    assert.deepEqual(before.records.map((r) => r.tier3_ns), [a, a, a, b], 'three notes in the first write, the fourth in its own');
    assert.notEqual(a, b);
    const [passage] = await s.sql<Array<{ tier3_ns: string }>>`SELECT tier3_ns FROM core.passages WHERE document_id = ${written.documentId}`;
    const [document] = await s.sql<Array<{ brief_ns: string }>>`SELECT brief_ns FROM core.documents WHERE document_id = ${written.documentId}`;
    const provenance = { sources: [passage!.tier3_ns, document!.brief_ns], generating_call: `${RECORDS_CALLER}${written.documentId}`, pieces: 1 };
    assert.deepEqual(before.namespaces, [{ ns: a, ...provenance }, { ns: b, ...provenance }].sort((x, y) => (x.ns < y.ns ? -1 : 1)),
        'each write saved, its sources the section\'s passages\' write and the brief\'s, its dictionary with it');
    const [owner] = await s.sql<Array<{ owner_id: string }>>`SELECT owner_id FROM core.documents WHERE document_id = ${written.documentId}`;
    const [record] = await s.sql<Array<{ memory_id: string }>>`SELECT memory_id FROM core.memories WHERE document_id = ${written.documentId} AND tier3_ns = ${b}`;
    const read = await readSearchSource(s.db, { reader: { kind: 'subject', subject: owner!.owner_id }, scope: { projectId: w.projectId, clusterIds: [w.clusterId] },
        passages: [], lines: [], briefs: [written.documentId], records: [{ clusterId: w.clusterId, memoryId: record!.memory_id }] });
    assert.deepEqual([read.briefs.map((x) => x.named), read.records.map((x) => x.named)], [[[passage!.tier3_ns]], [provenance.sources]], 'the writes each derived write names');
    await erasePerson(s.db, { projectId: w.projectId, tags: [ONE], erasureKeys: [], pieceKeys: [] }, async (texts) => texts.map(({ text }) => ({ text, pieceKeys: [], entries: [] })));
    const after = await writesOf(w, written);
    assert.deepEqual(after.records.map((r) => r.tier3_ns), [b], 'the three notes of which ONE was the only subject gone, the fourth kept');
    assert.deepEqual(after.namespaces, [{ ns: b, ...provenance }], 'their write retired with its dictionary, the fourth\'s kept');
});

test('a second version retires every records write of the version before, with its dictionary', WAITS, async () => {
    const { w, written, doubles } = await fourNotes();
    assert.equal((await writesOf(w, written)).namespaces.length, 2, 'the control: two records writes saved');
    const next = await receive(s, w, { content: 'TEST The notes were withdrawn.', memoryId: written.memoryId });
    const [one] = await claimed(s, [stageJob(next, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, doubles.embed), one!)).kind, 'committed');
    assert.deepEqual(await writesOf(w, written), { records: [], namespaces: [] }, 'no record and no records write of version 1 left');
});

/** A record of the base vocabulary's event, of the version's first passage. */
const event = (n: number, more: Record<string, unknown> = {}) => ({
    type: 'event', fields: { name: `TEST meeting ${n}`, date: '2024-03-01', end_date: null, location: null, participants: null, outcome: null }, participants: [],
    statement: `TEST The meeting ${n} took place.`, evidence: '', passage: 1, event: { from: null, to: null, label: null }, attribution: [], ...more,
});

// @lesson -- red with the residue left off the stage's transition (stageThree.ts, records_residue): the row of a version at its third stage
// held none, which documents_records_residue_chk refuses; red with a count of the residue summed of the wrong records: the identity with
// the outcome's recordsDropped broken.
test('a third stage writes on its version\'s row what it left of its records, by why: its sections and those unread, the records past the bound, refused at a bound and of no shape -- together the outcome\'s recordsDropped', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: 'TEST The minutes of the meetings.' });
    // Sixty-one answered: one kept, one of no record's shape, one of no type given, one citing no passage, one with no statement, one whose
    // unit key is past its bytes, fifty-four kept, and one past MAX_RECORDS.
    const answer = [event(1), 'TEST not a record', { ...event(2), type: 'test_no_such_type' }, event(3, { passage: 99 }), event(4, { statement: ' ' }),
        event(5, { fields: { ...event(5).fields, name: 'é'.repeat(1_500) } }), ...Array.from({ length: 55 }, (_, i) => event(6 + i))];
    // More than it was asked for, on no words of its section: asked again for what it did not say it read, it has nothing more.
    const doubles = answering(laterDoubles([]), 'event', (n) => (n === 1 ? answer : []));
    const three = await throughStages(s, w, written, 3, doubles);
    const outcome = await runStageThree(laterPorts(w, s.db, doubles), three);
    assert.deepEqual(outcome, { kind: 'committed', written: 55, recordsDropped: 6 });
    const [row] = await s.sql<Array<{ records_residue: Record<string, number> }>>`SELECT records_residue FROM core.documents WHERE document_id = ${written.documentId}`;
    const residue = row!.records_residue;
    assert.deepEqual(residue, { sections: 1, unread: 0, saturated: 0, beyondBound: 1, refused: 1, tooLong: 0, dropped: 4, typesAtBound: 0, typesRefused: {} });
    assert.equal(residue.beyondBound! + residue.refused! + residue.tooLong! + residue.dropped!, 6, 'by why, the outcome\'s recordsDropped');
});

/** The version's sections and those its third stage left unread, as its row's residue counts them. */
async function sectionsRead(written: Received): Promise<{ readonly sections: number; readonly unread: number }> {
    const [row] = await s.sql<Array<{ residue: { sections: number; unread: number } }>>`SELECT records_residue AS residue FROM core.documents WHERE document_id = ${written.documentId}`;
    return { sections: row!.residue.sections, unread: row!.residue.unread };
}

/** A page of nineteen paragraphs of a thousand characters: two sections, eighteen passages and one (records.ts, SECTION_CHARS). */
const LONG_PAGE = Array.from({ length: 19 }, (_, i) => `TEST Paragraph ${String(i + 1).padStart(2, '0')} ${'p'.repeat(980)}.`).join('\n\n');

// @lesson -- red with the stage's limit of sections not held (stageThree.ts, MAX_RECORD_SECTIONS): the second section's records asked of
// the model, in the job's time, where the limit leaves it unread; red with a limit of none: the first section unread too.
test('a third stage extracts at most its limit of sections: those past it unread, counted on the version\'s row, their model never asked, and the stage commits', WAITS, async () => {
    const run = async (sections: number | undefined) => {
        const w = await stageWorld(s);
        const written = await receive(s, w, { content: LONG_PAGE });
        const doubles = answering(laterDoubles([]), 'event', (n, first) => [event(n, { passage: first })]);
        const three = await throughStages(s, w, written, 3, doubles);
        const outcome = await runStageThree(laterPorts(w, s.db, doubles), three, sections === undefined ? {} : { sections });
        return { outcome, asked: doubles.model.callsOf(RECORDS_CALLER), written };
    };
    const limited = await run(1);
    assert.deepEqual([limited.outcome, limited.asked], [{ kind: 'committed', written: 1, ...left(2, 1) }, 1], 'one section read, its records asked once');
    assert.deepEqual(await sectionsRead(limited.written), { sections: 2, unread: 1 }, 'the other unread, counted');
    const within = await run(undefined);
    assert.deepEqual([within.outcome, within.asked, await sectionsRead(within.written)], [{ kind: 'committed', written: 2 }, 2, { sections: 2, unread: 0 }],
        'the control: within the limit, both read');
});

// @lesson -- red with the sections read one after another (sectionParts.ts, PARTS_AT_ONCE at one): an attempt lasting the sum of its sections'
// calls, past its job's deadline on a model that takes minutes a call, every attempt of a long document ended and its records never written.
test('a third stage reads its sections at once: each section\'s records asked before any is answered, so that an attempt lasts as its slowest section, not their sum', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: LONG_PAGE });
    const base = answering(laterDoubles([]), 'event', (n, first) => [event(n, { passage: first })]);
    // Each records' call held until the other section's is asked too: read one after another, the first is never answered.
    const asked = { calls: 0, both: () => {} };
    const both = new Promise<void>((resolve) => { asked.both = resolve; });
    const doubles: LaterDoubles = { ...base, model: { ...base.model, model: { async completeJson(call) {
        if (call.caller.startsWith(RECORDS_CALLER) && ++asked.calls === 2) asked.both();
        if (call.caller.startsWith(RECORDS_CALLER) && await within(both, 2_000, 'alone') === 'alone') throw new Error('TEST a section asked while the other waits for none');
        return base.model.model.completeJson(call);
    } } } };
    const three = await throughStages(s, w, written, 3, doubles);
    const outcome = await runStageThree(laterPorts(w, s.db, doubles), three);
    assert.deepEqual([outcome, asked.calls, await sectionsRead(written)], [{ kind: 'committed', written: 2 }, 2, { sections: 2, unread: 0 }], 'both sections read, at once');
});

// @lesson -- red with a stage's maskings as many at once as its sections (stageThree.ts, readAll, `masking`): a long document's
// eight maskings meeting the masker together, past what it takes at once and holds waiting, refused busy or past their wait, every attempt
// alike. The most at once this lesson holds: one.
test('a third stage whose sections\' model calls overlap masks their records one at a time, in the order they came', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: LONG_PAGE });
    const base = answering(laterDoubles([]), 'event', (n, first) => [event(n, { passage: first })]);
    // Both records' calls answered together, so that their maskings would meet; each masking held a while, its overlap counted.
    const asked = { calls: 0, both: () => {} };
    const both = new Promise<void>((resolve) => { asked.both = resolve; });
    const held = { now: 0, most: 0, masked: 0 };
    const doubles: LaterDoubles = {
        ...base,
        model: { ...base.model, model: { async completeJson(call) {
            if (call.caller.startsWith(RECORDS_CALLER) && ++asked.calls === 2) asked.both();
            if (call.caller.startsWith(RECORDS_CALLER)) await both;
            return base.model.model.completeJson(call);
        } } },
        masker: { ...base.masker, async derivedMask(request) {
            held.now += 1;
            held.most = Math.max(held.most, held.now);
            try {
                await new Promise((resolve) => { setTimeout(resolve, 50); });
                return await base.masker.derivedMask(request);
            } finally {
                held.now -= 1;
                held.masked += 1;
            }
        } },
    };
    const three = await throughStages(s, w, written, 3, doubles);
    held.masked = 0;
    held.most = 0;
    const outcome = await runStageThree(laterPorts(w, s.db, doubles), three);
    assert.deepEqual([outcome, asked.calls], [{ kind: 'committed', written: 2 }, 2], 'the control: both sections read, their model\'s calls together');
    assert.deepEqual([held.most, held.masked >= 2], [1, true], 'their maskings never two at once');
});

// @lesson -- red with the attempt ended at the failure that ends it (sectionParts.ts, `underWay`): a section's calls outliving their
// attempt, paid while the next one asks them again; red with a later failure taken for it: an attempt ended otherwise than by what ended it.
test('a third stage one of whose sections meets what ends the attempt ends once every section settled, with that failure', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: LONG_PAGE });
    const base = answering(laterDoubles([]), 'event', (n, first) => [event(n, { passage: first })]);
    const ended: string[] = [];
    const doubles: LaterDoubles = { ...base, model: { ...base.model, model: { async completeJson(call) {
        if (!call.caller.startsWith(RECORDS_CALLER)) return base.model.model.completeJson(call);
        if (/<passage ordinal="1"/u.test(call.prompt)) {
            ended.push('first');
            throw new Error('TEST the first section failed');
        }
        await new Promise((resolve) => { setTimeout(resolve, 200); });
        ended.push('second');
        throw new Error('TEST the second section failed');
    } } } };
    const three = await throughStages(s, w, written, 3, doubles);
    await assert.rejects(runStageThree(laterPorts(w, s.db, doubles), three), /TEST the first section failed/u);
    assert.deepEqual(ended, ['first', 'second'], 'the second section settled before the attempt ended');
});

// @lesson -- red with the sections masking on past a failure (stageThree.ts, readAll, `ended`): an attempt already lost sending its
// other sections' records to a masker that refused it busy, which they keep busy for nothing; red with the stop thrown for the failure:
// the attempt ended by a stop of its own making, never by why it failed.
test('a third stage one of whose sections fails masks nothing more of the others, and ends with that failure', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: LONG_PAGE });
    const base = answering(laterDoubles([]), 'event', (n, first) => [event(n, { passage: first })]);
    const refused = { now: () => {} };
    const busy = new Promise<void>((resolve) => { refused.now = resolve; });
    const masked = { first: 0, armed: false };
    const doubles: LaterDoubles = {
        ...base,
        // The first section's records answered once the second's masking was refused, so that its own masking comes after the failure.
        model: { ...base.model, model: { async completeJson(call) {
            if (call.caller.startsWith(RECORDS_CALLER) && /<passage ordinal="1"/u.test(call.prompt)) await busy;
            return base.model.model.completeJson(call);
        } } },
        masker: { ...base.masker, async derivedMask(request) {
            if (!masked.armed) return base.masker.derivedMask(request);
            if (request.source.texts.some((text) => text.includes('Paragraph 01'))) masked.first += 1;
            refused.now();
            throw new MaskerRefused('masker_busy');
        } },
    };
    const three = await throughStages(s, w, written, 3, doubles);
    masked.armed = true;
    await assert.rejects(runStageThree(laterPorts(w, s.db, doubles), three), (error: unknown) => error instanceof MaskerRefused && error.refusal === 'masker_busy',
        'the second section\'s failure, though the first comes first in their order');
    assert.equal(masked.first, 0, 'no masking of the first section asked of the masker once the second failed');
});

// @lesson -- red with a section's failed model call left unsaid to the others (sectionParts.ts, `over`): an
// attempt already lost by a records call that failed masking its other sections' records all the same, for nothing.
test('a third stage one of whose sections fails at its model call masks nothing more of the others, and ends with that failure', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: LONG_PAGE });
    const base = answering(laterDoubles([]), 'event', (n, first) => [event(n, { passage: first })]);
    const failed = { now: () => {} };
    const after = new Promise<void>((resolve) => { failed.now = () => { setTimeout(resolve, 50); }; });
    const masked = { first: 0, armed: false };
    const doubles: LaterDoubles = {
        ...base,
        // The second section's records call fails; the first's is answered once that failure has settled, its masking after it.
        model: { ...base.model, model: { async completeJson(call) {
            if (masked.armed && call.caller.startsWith(RECORDS_CALLER)) {
                if (!/<passage ordinal="1"/u.test(call.prompt)) {
                    failed.now();
                    throw new Error('TEST the records call failed');
                }
                await after;
            }
            return base.model.model.completeJson(call);
        } } },
        masker: { ...base.masker, async derivedMask(request) {
            if (masked.armed && request.source.texts.some((text) => text.includes('Paragraph 01'))) masked.first += 1;
            return base.masker.derivedMask(request);
        } },
    };
    const three = await throughStages(s, w, written, 3, doubles);
    masked.armed = true;
    await assert.rejects(runStageThree(laterPorts(w, s.db, doubles), three), /TEST the records call failed/u, 'the second section\'s failure');
    assert.equal(masked.first, 0, 'no masking of the first section asked of the masker once the second\'s call failed');
});

// @lesson -- red with a masking past its bounds taken for a failure (stageThree.ts, readAll, `mask`): a write the section would cut
// smaller and mask again stopping every other section, the attempt lost for a write the masker asked to be smaller.
test('a third stage one of whose maskings the masker refuses past its bounds cuts it smaller and masks on, the other sections with it', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: LONG_PAGE });
    const doubles = answering(laterDoubles([]), 'event', (n, first) => [event(n, { passage: first })]);
    const three = await throughStages(s, w, written, 3, doubles);
    const masker = doubles.masker;
    const refusals = { left: 1 };
    const ports = laterPorts(w, s.db, { ...doubles, masker: { ...masker, async derivedMask(request) {
        if (refusals.left > 0 && request.source.texts.some((text) => text.includes('Paragraph 01'))) {
            refusals.left -= 1;
            throw new MaskerRefused('content_too_long');
        }
        return masker.derivedMask(request);
    } } });
    assert.deepEqual(await runStageThree(ports, three), { kind: 'committed', written: 2 }, 'both sections\' records, the first masked again smaller');
});

// @lesson -- red with a masking past its time taken for what ends the attempt (stageThree.ts, readAll, `mask`): a masker with much to do costs the document
// every record of it, its model paid again at each try; red with what it had no time for told to one section alone (`units`): each asks it again for as much.
test('@lesson a third stage one of whose maskings the masker had no time for asks for it again in two, and for no more at once of the sections after it, and writes every record', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: LONG_PAGE });
    let refuse = () => {};
    const refused = new Promise<void>((resolve) => { refuse = resolve; });
    const doubles = answering(laterDoubles([]), 'event', (n, first) => Array.from({ length: 6 }, (_, k) => event(10 * n + k, { passage: first })));
    const three = await throughStages(s, w, written, 3, doubles);
    const { masker, model: { model } } = doubles;
    const asked: number[] = [];
    const ports = laterPorts(w, s.db, {
        ...doubles,
        // The second section answers once the masker had no time for the first's records.
        model: { ...doubles.model, model: { completeJson: async (call) => {
            if (call.caller.startsWith(RECORDS_CALLER) && !call.prompt.includes('<passage ordinal="1"')) await refused;
            return model.completeJson(call);
        } } },
        masker: { ...masker, async derivedMask(request) {
            const records = request.derived.filter((one) => 'text' in one && one.text.startsWith('TEST The meeting')).length;
            asked.push(records);
            if (records <= 3) return masker.derivedMask(request);
            refuse();
            throw new MaskerRefused('deadline_passed');
        } },
    });
    assert.deepEqual(await runStageThree(ports, three), { kind: 'committed', written: 12 });
    const masked = asked.filter((n) => n <= 3);
    assert.deepEqual([asked.filter((n) => n > 3), masked.reduce((sum, n) => sum + n, 0)], [[6], 12], 'the first section\'s six records refused once, then both\'s asked for fewer at a time');
});

/** Two pages of nineteen paragraphs of a thousand characters: a version of three sections (records.ts, SECTION_CHARS). */
const THREE_SECTIONS = [0, 19].map((from) => Array.from({ length: 19 }, (_, i) => `TEST Paragraph ${String(from + i + 1).padStart(2, '0')} ${'q'.repeat(980)}.`).join('\n\n'));

/** What an attempt meets, at the seconds from its start it meets it: a section's records answered, its call cut by the transport and sent again, the deadline. */
type Met = { readonly at: number; readonly section?: number; readonly then: 'answered' | 'sent_again' | 'deadline' };

/**
 * A third stage's attempt on a version of `pages`, of `sections` sections, meeting `met` in the order of its seconds, the masker refusing
 * `busy` where given: each section's records call held until answered, aborted by the deadline as the worker's calls are (ingestWorker.ts,
 * `generating`), a masking of `heldMasking` held until the deadline; what the stage did, in order, and how the attempt ended.
 */
async function attemptMeeting(pages: readonly string[], sections: number, met: readonly Met[], options: { readonly busy?: true; readonly heldMasking?: number } = {}) {
    const w = await stageWorld(s);
    const [sourceDoc, version] = [`pdf_${randomBytes(8).toString('hex')}`, randomBytes(16).toString('hex')];
    let written: Received | undefined;
    for (const [at, content] of pages.entries()) {
        written = await receive(s, w, pages.length === 1 ? { content } : { content, page: { sourceDoc, number: at + 1, version, pages: `1-${pages.length}` } });
    }
    const base = answering(laterDoubles([]), 'event', (n, first) => [event(n, { passage: first })]);
    const three = await throughStages(s, w, written!, 3, base);
    // What the stage did, each by its section's first passage, numbered by the sections' order once the attempt has ended.
    const did: Array<readonly [string, number]> = [];
    const deadline = new AbortController();
    const calls = new Map<number, { readonly prompt: string; readonly answer: () => void }>();
    const firsts = () => [...calls.keys()].sort((a, b) => a - b);
    const doubles: LaterDoubles = {
        ...base,
        model: { ...base.model, model: { async completeJson(call) {
            if (!call.caller.startsWith(RECORDS_CALLER)) return base.model.model.completeJson(call);
            const first = Number(/<passage ordinal="(\d+)"/u.exec(call.prompt)?.[1]);
            did.push(['records asked', first]);
            await new Promise<void>((resolve, reject) => {
                const aborted = () => { did.push(['records aborted', first]); reject(deadline.signal.reason); };
                deadline.signal.addEventListener('abort', aborted, { once: true });
                calls.set(first, { prompt: call.prompt, answer: () => { deadline.signal.removeEventListener('abort', aborted); resolve(); } });
            });
            did.push(['records answered', first]);
            return base.model.model.completeJson(call);
        } } },
    };
    const masker: StageThreePorts['masker'] = { async derivedMask(request, signal) {
        // Its section the one whose prompt alone holds one of its texts: the brief's, which every section's prompt holds, tells none.
        const own = (at: number) => request.source.texts.some((text) => text.trim() !== '' && firsts().every((other) => (other === at) === calls.get(other)!.prompt.includes(text)));
        const first = firsts().find(own) ?? 0;
        did.push(['masking asked', first]);
        if (options.busy === true) {
            did.push(['masking refused busy', first]);
            throw new MaskerRefused('masker_busy');
        }
        if (options.heldMasking !== undefined && firsts()[options.heldMasking - 1] === first) {
            await new Promise<void>((_, reject) => { signal.addEventListener('abort', () => { did.push(['masking aborted', first]); reject(signal.reason); }, { once: true }); });
        }
        const answer = await base.masker.derivedMask(request);
        did.push(['masking answered', first]);
        return answer;
    } };
    const ports: StageThreePorts = { ...laterPorts(w, s.db, doubles), masker, signal: deadline.signal };
    let over = false;
    const ended = runStageThree(ports, three).then((outcome) => ({ outcome }), (error: unknown) => ({ error })).finally(() => { over = true; });
    const until = async (holds: () => boolean) => { while (!over && !holds()) await new Promise((resolve) => { setTimeout(resolve, 2); }); };
    // Every section asked, then each second in its order, what it starts settled before the next: a section answered masked or refused.
    await until(() => calls.size === sections);
    for (const { section, then } of [...met].sort((a, b) => a.at - b.at)) {
        if (then === 'deadline') {
            did.push(['deadline', 0]);
            deadline.abort(new Error('TEST the job\'s deadline'));
        } else if (then === 'sent_again') {
            did.push(['records sent again', firsts()[section! - 1]!]);
        } else {
            const first = firsts()[section! - 1]!;
            calls.get(first)!.answer();
            await until(() => did.some(([what, at]) => at === first && (what === 'masking answered' || what === 'masking refused busy' || (what === 'masking asked' && options.heldMasking === section))));
        }
    }
    const end = await ended;
    const trace = did.map(([what, first]) => (what === 'deadline' ? what : `${what.replace(/ (asked|answered|aborted|refused busy|sent again)$/u, '')} ${firsts().indexOf(first) + 1} ${/ (asked|answered|aborted|refused busy|sent again)$/u.exec(what)![1]}`));
    const stored = await s.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.memories WHERE document_id = ${written!.documentId}`;
    return { trace, end, stored: stored[0]!.n };
}

/** The seconds a long document's attempt met its ends at, from its start, on a model that writes a section's records in minutes. */
const LONG_ATTEMPT: readonly Met[] = [
    { at: 188.9, section: 1, then: 'answered' }, { at: 201.3, section: 2, then: 'answered' }, { at: 310.3, section: 3, then: 'sent_again' },
    { at: 600, then: 'deadline' }, { at: 621.5, section: 3, then: 'answered' },
];

// @lesson -- red with an attempt that keeps the sections it has once its deadline is past (sectionParts.ts, endsAll): its
// deadline overrun by a section's call, the records of those answered before it written, the one in flight lost. Whichever of the deadline
// and a masking in flight comes first, the attempt ends with the deadline, nothing written.
test('@lesson a third stage of three sections whose deadline passes while a section\'s call, cut by the transport and sent again, is in flight: the sections answered before it masked one at a time as they came, the one in flight never masked, the attempt ended with the deadline and nothing written; a masking in flight at the deadline the same', WAITS, async () => {
    const inFlight = await attemptMeeting(THREE_SECTIONS, 3, LONG_ATTEMPT);
    assert.deepEqual(inFlight.trace, [
        'records 1 asked', 'records 2 asked', 'records 3 asked', 'records 1 answered', 'masking 1 asked', 'masking 1 answered', 'records 2 answered', 'masking 2 asked',
        'masking 2 answered', 'records 3 sent again', 'deadline', 'records 3 aborted',
    ]);
    assert.deepEqual([(inFlight.end as { error?: Error }).error?.message, inFlight.stored], ['TEST the job\'s deadline', 0], 'the deadline\'s end, nothing written');
    // The third section answered just before the deadline, its masking in flight when the deadline comes.
    const masking = await attemptMeeting(THREE_SECTIONS, 3, [...LONG_ATTEMPT.slice(0, 3), { at: 590, section: 3, then: 'answered' }, { at: 600, then: 'deadline' }], { heldMasking: 3 });
    assert.deepEqual(masking.trace.slice(9), ['records 3 sent again', 'records 3 answered', 'masking 3 asked', 'deadline', 'masking 3 aborted']);
    assert.deepEqual([(masking.end as { error?: Error }).error?.message, masking.stored], ['TEST the job\'s deadline', 0], 'the deadline\'s end, nothing written');
});

// @lesson -- red with a masking the masker refuses busy taken for one past its bounds (derivedWrite.ts, PAST_BOUNDS): the section cut
// smaller and masked again while the masker is busy, within the attempt it refused.
test('@lesson a third stage of one section whose masking the masker refuses busy once its model answered ends with that refusal: its masking asked once, nothing written', WAITS, async () => {
    const busy = await attemptMeeting(['TEST The minutes of the meeting.'], 1, [{ at: 19.9, section: 1, then: 'answered' }], { busy: true });
    assert.deepEqual(busy.trace, ['records 1 asked', 'records 1 answered', 'masking 1 asked', 'masking 1 refused busy']);
    const error = (busy.end as { error?: unknown }).error;
    assert.ok(error instanceof MaskerRefused && error.refusal === 'masker_busy', String(error));
    assert.equal(busy.stored, 0, 'nothing written');
});

/** A gbc/1 blob's shape under epoch 0 as long as a dictionary's piece may be, the cap the masker cuts at, which opens nowhere. */
const FULL_PIECE = (() => {
    const blob = Buffer.alloc(DICTIONARY_BLOB_MAX_BYTES, 0xcd);
    blob[0] = 1;
    blob.writeUInt32BE(0, 1);
    return blob;
})();

/** Every page's write of the version filled to its most pieces, each as long as a piece may be: eight of them pass 2 MiB together. */
async function filled(w: StageWorld, written: Received): Promise<void> {
    const writes = await s.sql<Array<{ ns: string }>>`SELECT DISTINCT tier3_ns AS ns FROM core.passages WHERE document_id = ${written.documentId}`;
    assert.equal(writes.length, 8, 'eight pages, eight writes');
    for (const { ns } of writes) {
        await s.sql.begin(async (tx) => {
            const [first] = await tx<Array<{ cluster_id: string; memory_id: string }>>`UPDATE core.family_tier3_dictionaries SET piece_count = ${DICTIONARY_PIECES_MAX},
                ciphertext = ${FULL_PIECE} WHERE project_id = ${w.projectId} AND ns = ${ns} RETURNING cluster_id, memory_id`;
            for (let piece = 2; piece <= DICTIONARY_PIECES_MAX; piece++) {
                await tx`INSERT INTO core.family_tier3_dictionaries (project_id, ns, piece, piece_count, cluster_id, memory_id, ciphertext)
                    VALUES (${w.projectId}, ${ns}, ${piece}, ${DICTIONARY_PIECES_MAX}, ${first!.cluster_id}, ${first!.memory_id}, ${FULL_PIECE})`;
            }
        });
    }
}

// @lesson -- red with a section's source weighed past its writes' pieces as stored (derivedWrite.ts, withinSourceBudget): eight pages at
// their most are left unread, or one naming MAX_SOURCE_WRITES writes is asked, its records' writes past what a later call carries.
test('a section whose source names more writes than a stage\'s call carries, MAX_SOURCE_WRITES, is unread, counted, its model never asked; eight pages whose dictionaries take the most pieces are read, each weighed as stored', WAITS, async () => {
    const run = async (pages: number, full: boolean) => {
        const w = await stageWorld(s);
        const [sourceDoc, version] = [`pdf_${randomBytes(8).toString('hex')}`, randomBytes(16).toString('hex')];
        let written: Received | undefined;
        for (let n = 1; n <= pages; n++) written = await receive(s, w, { content: `TEST Page ${n} of the ledger.`, page: { sourceDoc, number: n, version, pages: `1-${pages}` } });
        const doubles = answering(laterDoubles([]), 'event', (n, first) => [event(n, { passage: first })]);
        const three = await throughStages(s, w, written!, 3, doubles);
        if (full) await filled(w, written!);
        const outcome = await runStageThree(laterPorts(w, s.db, doubles), three);
        return { outcome, asked: doubles.model.callsOf(RECORDS_CALLER), written: written! };
    };
    const past = await run(MAX_SOURCE_WRITES, false);
    assert.deepEqual([past.outcome, past.asked], [{ kind: 'committed', written: 0, ...left(1, 1) }, 0], 'past the writes: no model asked, no record');
    assert.deepEqual(await sectionsRead(past.written), { sections: 1, unread: 1 }, 'its one section unread, counted');
    const full = await run(8, true);
    assert.deepEqual([full.outcome, full.asked, await sectionsRead(full.written)], [{ kind: 'committed', written: 1 }, 1, { sections: 1, unread: 0 }],
        'eight pages filled to their most: read');
});

/** A type the schema step proposes, of a type's shape: an entry of a ledger, the party it names and its date. */
const LEDGER_ENTRY = {
    name: 'test_ledger_entry', standard: null, description: 'TEST An entry of a ledger, with the party it names and its date.',
    fields: [{ name: 'party', type: 'entity', description: 'TEST who it names' }, { name: 'entry_date', type: 'date', description: 'TEST when it was made' }],
    succession: 'each', subject: [['party']], unit_key: ['party', 'entry_date'], reference: null, personal_values: [],
    period: { from: null, to: null, within: null, at: 'entry_date', roles: null },
};

// @lesson -- red with a stage's source weighed by its own writes alone (derivedWrite.ts, withinSourceBudget; stageThree.ts, the schema
// step's port): at 63 pages a section and the proposed type are masked with the brief and its pages, writes no later call carries beside
// their own; and red with a section whose brief and its pages do not fit beside it left unread (stageThree.ts), where its own pages alone are.
test('@lesson a third stage over pages its brief reads every one of weighs each source with the brief\'s pages: at 62 pages the proposed type and both sections are masked with the brief and every page, 63 writes a call; at 63 pages the type is refused too_long and each section is read without the brief, its own pages alone, the stage committing', WAITS, async () => {
    const run = async (pages: number) => {
        const w = await stageWorld(s);
        const [sourceDoc, version] = [`pdf_${randomBytes(8).toString('hex')}`, randomBytes(16).toString('hex')];
        let written: Received | undefined;
        // Pages of 328 characters: the brief reads every one, the schema step's head the first eighteen, a section fifty-four.
        for (let n = 1; n <= pages; n++) {
            written = await receive(s, w, { content: `TEST Page ${String(n).padStart(2, '0')} of the ledger ${'p'.repeat(300)}.`, page: { sourceDoc, number: n, version, pages: `1-${pages}` } });
        }
        const base = answering(laterDoubles([]), 'event', (n, first) => [event(n, { passage: first })], [LEDGER_ENTRY]);
        const carried: Array<readonly [string, number]> = [];
        const doubles = { ...base, masker: { ...base.masker, async derivedMask(request: DerivedMaskRequest) {
            carried.push([request.call.slice(0, request.call.indexOf('_') + 1), request.source.writes.length]);
            return base.masker.derivedMask(request);
        } } };
        const three = await throughStages(s, w, written!, 3, doubles);
        const outcome = await runStageThree(laterPorts(w, s.db, doubles), three);
        const [row] = await s.sql<Array<{ residue: { sections: number; unread: number; typesRefused: Record<string, number> } }>>`SELECT records_residue AS residue
            FROM core.documents WHERE document_id = ${written!.documentId}`;
        return [outcome, carried, row!.residue.sections, row!.residue.unread, row!.residue.typesRefused];
    };
    assert.deepEqual(await run(MAX_SOURCE_WRITES - 2), [{ kind: 'committed', written: 2 },
        [[BRIEF_CALLER, MAX_SOURCE_WRITES - 2], [SCHEMA_CALLER, MAX_SOURCE_WRITES - 1], [RECORDS_CALLER, MAX_SOURCE_WRITES - 1], [RECORDS_CALLER, MAX_SOURCE_WRITES - 1]], 2, 0, {}]);
    assert.deepEqual(await run(MAX_SOURCE_WRITES - 1), [{ kind: 'committed', written: 2 },
        [[BRIEF_CALLER, MAX_SOURCE_WRITES - 1], [RECORDS_CALLER, 54], [RECORDS_CALLER, MAX_SOURCE_WRITES - 1 - 54]], 2, 0, { too_long: 1 }]);
});

/** What a version's second stage left of its brief, as its row holds it (core.documents.brief_residue). */
async function briefResidue(written: Received): Promise<{ readonly briefed: boolean; readonly residue: unknown }> {
    const [row] = await s.sql<Array<{ briefed: boolean; residue: unknown }>>`SELECT brief IS NOT NULL AS briefed, brief_residue AS residue FROM core.documents
        WHERE document_id = ${written.documentId}`;
    return { briefed: row!.briefed, residue: row!.residue };
}

const NONE_LEFT = { unread: 0, dropped: 0, tooLong: 0, bare: 0, cut: 0, said: 0 };

test('@lesson a brief derived.mask refuses past its bounds at every size: the second stage commits with no brief, what it left on the version\'s row, the model asked once, and the third stage runs', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: 'TEST The minutes of the meeting.' });
    const base = laterDoubles([]);
    const refused: string[] = [];
    const doubles = { ...base, masker: { ...base.masker, async derivedMask(request: DerivedMaskRequest) {
        if (!request.call.startsWith(BRIEF_CALLER)) return base.masker.derivedMask(request);
        refused.push(request.source.context === undefined ? 'bare' : 'with its context');
        throw new MaskerRefused('content_too_long');
    } } };
    const two = await throughStages(s, w, written, 2, doubles);
    assert.deepEqual(await runStageTwo(laterPorts(w, s.db, doubles), two), { kind: 'committed', written: 0 });
    assert.equal(doubles.model.callsOf(BRIEF_CALLER), 1, 'the brief asked of the model once');
    assert.deepEqual(refused.slice(0, 2), ['with its context', 'bare'], 'the control: refused with its context and without it');
    assert.deepEqual(await briefResidue(written), { briefed: false, residue: { ...NONE_LEFT, tooLong: 1 } });
    const [three] = await claimed(s, [stageJob(written, 3)]);
    assert.deepEqual(await runStageThree(laterPorts(w, s.db, doubles), three!), { kind: 'committed', written: 1 }, 'the third stage, with no brief');
});

test('@lesson a brief whose source names more writes than a stage\'s call carries, MAX_SOURCE_WRITES, is never asked of the model: the second stage commits with no brief, unread on its row, and enqueues the third; eight pages at their most are briefed', WAITS, async () => {
    const run = async (pages: number, full: boolean) => {
        const w = await stageWorld(s);
        const [sourceDoc, version] = [`pdf_${randomBytes(8).toString('hex')}`, randomBytes(16).toString('hex')];
        let written: Received | undefined;
        for (let n = 1; n <= pages; n++) written = await receive(s, w, { content: `TEST Page ${n} of the ledger.`, page: { sourceDoc, number: n, version, pages: `1-${pages}` } });
        const doubles = laterDoubles([]);
        const two = await throughStages(s, w, written!, 2, doubles);
        if (full) await filled(w, written!);
        const outcome = await runStageTwo(laterPorts(w, s.db, doubles), two);
        return { outcome, asked: doubles.model.callsOf(BRIEF_CALLER), written: written! };
    };
    const past = await run(MAX_SOURCE_WRITES, false);
    assert.deepEqual([past.outcome, past.asked], [{ kind: 'committed', written: 0 }, 0], 'past the writes: no model asked, no brief');
    assert.deepEqual(await briefResidue(past.written), { briefed: false, residue: { ...NONE_LEFT, unread: 1 } });
    assert.equal((await claimed(s, [stageJob(past.written, 3)])).length, 1, 'the third stage enqueued');
    const within = await run(8, true);
    assert.deepEqual([within.outcome, within.asked], [{ kind: 'committed', written: 1 }, 1], 'eight pages filled to their most: briefed');
    assert.deepEqual(await briefResidue(within.written), { briefed: true, residue: NONE_LEFT });
});
