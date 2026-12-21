// The brief's personal marks carried to the records, on the stages' world (testing/stageWorld.ts), each stage run by its runner, its ports
// doubles: a value the brief's derived write mints and marks a person's is saved with the brief (core.documents.personal_tags) with who the
// brief gave it to; a record that copies it gives it to the brief's person where it names her, whatever its model says, and never to
// nobody; an erasure of that person after the third stage takes it from the record and from the brief, its mark with it. Every value is
// invented. Needs a server, as the other suites here (testing/scratchDatabase.ts).

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { REDACTED, tier3Tag } from '../../../../packages/gbtag/src/index.ts';
import { BRIEF_CALLER } from '../ingest/document/brief.ts';
import { RECORDS_CALLER } from '../ingest/document/records.ts';
import { SCHEMA_CALLER } from '../ingest/document/schemaStep.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { runStageThree } from '../ingest/document/stageThree.ts';
import { erasePerson } from './storeErasure.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import {
    WAITS, claimed, derivedMasker, embedder, firstPorts, laterDoubles, laterPorts, receive, stageJob, stageWorld, throughStages, type LaterDoubles,
} from './testing/stageWorld.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const HER = `[PERSON_${'c7'.repeat(8)}]`;
const HIM = `[PERSON_${'d9'.repeat(8)}]`;
const FIRM = `[ORGANIZATION_${'e8'.repeat(8)}]`;
/** The namespace of the brief's derived write, the version's first: the date of birth the brief writes is masked under it. */
const BRIEF_NS = 'b1'.repeat(8);
const BORN = tier3Tag('DOB', BRIEF_NS, 1);

/**
 * A lease's later stages: the brief writes a date of birth, which its own write masks and marks a person's, naming her, or her and him;
 * the schema step uses the base vocabulary's event; the one record copies the value's tag, naming whom `shape` says, its model's word given.
 */
function leaseStages(base: LaterDoubles, shape: { readonly briefWithHim?: boolean; readonly names?: ReadonlyArray<string>; readonly said?: string } = {}): LaterDoubles {
    const names = shape.names ?? [HER];
    const answer = (caller: string): unknown => {
        if (caller.startsWith(BRIEF_CALLER)) {
            const parties = [{ tag: HER, role: 'tenant' }, ...(shape.briefWithHim === true ? [{ tag: HIM, role: 'co-tenant' }] : []), { tag: FIRM, role: 'landlord' }];
            const summary = shape.briefWithHim === true ? `TEST ${HER} and ${HIM} of ${FIRM}; one was born on 14 March 1985.` : `TEST ${HER} of ${FIRM} was born on 14 March 1985.`;
            return { title: 'TEST Lease', kind: 'lease', summary, parties, defined_terms: [], sections: [], period: null, attribution: [] };
        }
        if (caller.startsWith(SCHEMA_CALLER)) return { use: ['event'], create: [] };
        if (caller.startsWith(RECORDS_CALLER)) {
            return { records: [{
                type: 'event', fields: { name: 'TEST lease signed', date: '2024-03-01', end_date: null, location: null, participants: null, outcome: null },
                participants: [...names.map((tag) => ({ tag, role: 'tenant' })), { tag: FIRM, role: 'landlord' }],
                statement: `TEST ${names.join(' and ')}, one born on ${BORN}, signed the lease of ${FIRM}.`,
                evidence: '', passage: 1, event: { from: null, to: null, label: null }, attribution: [{ value: BORN, subjects: [shape.said ?? 'nobody'] }],
            }], passages: [] };
        }
        throw new Error(`the model double has no answer for ${caller}`);
    };
    return {
        ...base,
        masker: derivedMasker({ values: { '14 March 1985': BORN }, personal: [BORN], namespace: (n) => (n === 1 ? BRIEF_NS : randomBytes(8).toString('hex')) }),
        model: { ...base.model, model: { completeJson: async (call) => answer(call.caller) } },
    };
}

// @lesson -- red with the brief's marks not saved at its stage (stageTwo.ts, writeBrief), saved and not read at the third stage
// (documentStages.ts, readStageLaterSource; stageThree.ts), or read and not honoured by the records' attribution (records.ts): the record
// takes its model's word, nobody's, and her erasure leaves her date of birth in it.
test('@lesson a value the brief\'s write mints and marks a person\'s keeps its mark in a record that copies it: the record gives it to her as the brief did, never to nobody, and her erasure after the third stage takes it, from the brief too', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: `TEST ${HER} of ${FIRM} signed the lease.` });
    const doubles = leaseStages(laterDoubles([]));
    const three = await throughStages(s, w, written, 3, doubles);
    assert.deepEqual(await runStageThree(laterPorts(w, s.db, { ...doubles, embed: embedder() }), three), { kind: 'committed', written: 1 });
    const brief = async () => (await s.sql<Array<{ summary: string; value_subjects: unknown }>>`SELECT brief->>'summary' AS summary, value_subjects
        FROM core.documents WHERE document_id = ${written.documentId}`)[0]!;
    const marks = async () => (await s.sql<Array<{ personal_tags: string[] }>>`SELECT personal_tags FROM core.documents WHERE document_id = ${written.documentId}`)[0]!.personal_tags;
    const record = async () => (await s.sql<Array<{ content: string; value_subjects: Record<string, unknown> | null }>>`SELECT content, value_subjects
        FROM core.memories WHERE document_id = ${written.documentId}`)[0]!;
    const before = await brief();
    assert.ok(before.summary.includes(BORN), `the control: the brief holds the value its write minted, ${before.summary}`);
    assert.deepEqual(before.value_subjects, { [BORN]: [HER] }, 'the control: the brief attributes it to her, its write\'s mark honoured');
    const copied = await record();
    assert.ok(copied.content.includes(BORN), `the control: the record copies the value, ${copied.content}`);
    assert.deepEqual(copied.value_subjects, before.value_subjects, 'the record attributes it as the brief did, its model\'s nobody passed over');
    assert.deepEqual(await marks(), [BORN], 'the mark the record read, saved with the brief');
    await erasePerson(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, async () => { throw new Error('TEST no name in clear to rewrite'); });
    const left = await record();
    assert.ok(!left.content.includes(BORN) && left.content.includes(REDACTED), `the record, kept for the firm, holds her date of birth no more: ${left.content}`);
    assert.ok(!Object.hasOwn(left.value_subjects ?? {}, BORN), 'nor attributes it');
    assert.deepEqual([(await brief()).summary.includes(BORN), await marks()], [false, []], 'the brief holds it no more, nor its mark');
});

// @lesson -- red with the brief's attribution of its values not read at the third stage (documentStages.ts, readStageLaterSource), or
// read and not honoured first (subjects.ts, attribute): a record naming her and him gives her date of birth to him, its model's word, and
// her erasure would leave it in the record.
test('@lesson a record naming two persons gives the brief\'s personal value to the person the brief gave it to, whatever its model says', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: `TEST ${HER} and ${HIM} of ${FIRM} signed the lease.` });
    const doubles = leaseStages(laterDoubles([]), { names: [HER, HIM], said: HIM });
    const three = await throughStages(s, w, written, 3, doubles);
    assert.deepEqual(await runStageThree(laterPorts(w, s.db, { ...doubles, embed: embedder() }), three), { kind: 'committed', written: 1 });
    const [brief] = await s.sql<Array<{ value_subjects: unknown }>>`SELECT value_subjects FROM core.documents WHERE document_id = ${written.documentId}`;
    assert.deepEqual(brief!.value_subjects, { [BORN]: [HER] }, 'the control: the brief gives her date of birth to her');
    const [record] = await s.sql<Array<{ content: string; value_subjects: Record<string, unknown> | null }>>`SELECT content, value_subjects
        FROM core.memories WHERE document_id = ${written.documentId}`;
    assert.ok(record!.content.includes(BORN) && record!.content.includes(HIM), `the control: the record copies the value and names him, ${record!.content}`);
    assert.deepEqual(record!.value_subjects?.[BORN], [HER], 'the record gives it to her, as the brief did, its model\'s word for him passed over');
});

/** The document's brief's attribution, its record's content and attribution, and the version's stage-3 residue's refused records. */
async function afterStages(documentId: string) {
    const [doc] = await s.sql<Array<{ value_subjects: Record<string, unknown> | null; residue: { refused?: number } | null }>>`SELECT value_subjects,
        records_residue AS residue FROM core.documents WHERE document_id = ${documentId}`;
    const records = await s.sql<Array<{ content: string; value_subjects: Record<string, unknown> | null }>>`SELECT content, value_subjects FROM core.memories
        WHERE document_id = ${documentId}`;
    return { brief: doc!.value_subjects, records };
}

// @lesson -- red with a record that names none of the persons the brief gave a personal value to taking it all the same (subjects.ts,
// attribute; records.ts): it gives her date of birth to him, the person it names, and her erasure, which never reads that record, leaves it.
test('@lesson a record that copies the brief\'s personal value and names none of its persons is refused, never giving it to the persons it names; her erasure leaves it nowhere', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: `TEST ${HER} and ${HIM} of ${FIRM} signed the lease.` });
    for (const said of [HIM, 'nobody']) {
        const doubles = leaseStages(laterDoubles([]), { names: [HIM], said });
        const three = await throughStages(s, w, said === HIM ? written : await receive(s, w, { content: `TEST ${HER} and ${HIM} of ${FIRM} signed the lease again.`, memoryId: written.memoryId }), 3, doubles);
        assert.deepEqual(await runStageThree(laterPorts(w, s.db, { ...doubles, embed: embedder() }), three), { kind: 'committed', recordsDropped: 1, written: 0 }, `${said}: the record refused, counted`);
        const after = await afterStages(written.documentId);
        assert.deepEqual(after.brief, { [BORN]: [HER] }, `${said}: the control: the brief gives it to her`);
        assert.equal(after.records.length, 0, `${said}: no record holds her date of birth`);
    }
    await erasePerson(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, async () => { throw new Error('TEST no name in clear to rewrite'); });
    const holding = await s.sql`SELECT 1 FROM core.memories WHERE project_id = ${w.projectId} AND content LIKE ${`%${BORN}%`}`;
    assert.equal(holding.length, 0, 'her erasure leaves her date of birth in no record');
});

// @lesson -- red with a value the brief left unowned taken by the record's model, or kept unowned by a record that names only some of
// the brief's persons, which the erasure of another of them never reads.
test('@lesson a value the brief left unowned stays unowned in a record that names every person of the brief, and a record naming only some of them is refused', WAITS, async () => {
    const w = await stageWorld(s);
    const both = await receive(s, w, { content: `TEST ${HER} and ${HIM} of ${FIRM} signed the lease.` });
    const all = leaseStages(laterDoubles([]), { briefWithHim: true, names: [HER, HIM], said: HIM });
    const three = await throughStages(s, w, both, 3, all);
    assert.deepEqual(await runStageThree(laterPorts(w, s.db, { ...all, embed: embedder() }), three), { kind: 'committed', written: 1 });
    const kept = await afterStages(both.documentId);
    assert.deepEqual(kept.brief, { [BORN]: 'unowned' }, 'the control: the brief, naming both, leaves it unowned');
    assert.deepEqual(kept.records.map((r) => r.value_subjects?.[BORN]), ['unowned'], 'the record naming both keeps it unowned, its model\'s word passed over');
    const v = await stageWorld(s);
    const some = await receive(s, v, { content: `TEST ${HER} and ${HIM} of ${FIRM} signed the deed.` });
    const one = leaseStages(laterDoubles([]), { briefWithHim: true, names: [HIM], said: HIM });
    const third = await throughStages(s, v, some, 3, one);
    assert.deepEqual(await runStageThree(laterPorts(v, s.db, { ...one, embed: embedder() }), third), { kind: 'committed', recordsDropped: 1, written: 0 }, 'a record naming him alone: refused, counted');
});

// @lesson -- red with a version's first stage leaving the brief's marks on the row it moves (documentStages.ts, transitionToFirst): the
// transition that clears the brief keeps marks of values no row holds, which the brief's rule refuses, and the new version is never taken.
test('@lesson a new version\'s first stage takes the brief\'s marks with the brief: none left on the row it moves', WAITS, async () => {
    const w = await stageWorld(s);
    const first = await receive(s, w, { content: `TEST ${HER} of ${FIRM} signed the lease.` });
    await throughStages(s, w, first, 3, leaseStages(laterDoubles([])));
    const row = async () => (await s.sql<Array<{ version: number; brief: unknown; personal_tags: string[] }>>`SELECT version, brief, personal_tags
        FROM core.documents WHERE document_id = ${first.documentId}`)[0]!;
    assert.deepEqual((await row()).personal_tags, [BORN], 'the control: version 1\'s brief and its mark');
    const second = await receive(s, w, { content: `TEST ${HER} of ${FIRM} signed the lease again.`, memoryId: first.memoryId });
    assert.deepEqual([second.documentId, second.version], [first.documentId, 2], 'the control: the document\'s next version');
    const [one] = await claimed(s, [stageJob(second, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, embedder()), one!)).kind, 'committed', 'version 2\'s first stage committed');
    const moved = await row();
    assert.deepEqual([moved.version, moved.brief, moved.personal_tags], [2, null, []], 'no brief, no mark of it');
});
