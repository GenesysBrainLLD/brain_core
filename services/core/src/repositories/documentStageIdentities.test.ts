// The identities a later stage's derived write names, as the registry holds them (stageTwo.ts, stageThree.ts, derivedWrite.ts), on the
// stages' world (testing/stageWorld.ts):
//   - THE REGISTRY'S TYPES, READ AS SOON AS derived.mask ANSWERS: an identity the masker's answer proposes under another type than the
//     registry holds is the registry's type's (registryWrite.ts, claimIdentities), and every text of the answer, and every tag of the
//     source the generation copied, is retyped by it before anything is computed of it;
//   - THE CLAIM COMPARED WITH THAT READ: a correction committed between the two is a verdict the texts were not retyped by, and the
//     stage reads again, as at a GB002;
//   - ONLY WHAT A STORED ROW NAMES IS CLAIMED, so that the registry learns no name that no row names.
// The persons and the names are invented; a name the masker mints is written in clear by the model double and masked by derived.mask's
// double, as its rule 3 masks a name the source does not show. Needs a server, as the other suites here.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { DerivedMaskAnswer, DerivedMaskRequest } from '../../../../packages/masker-wire/src/index.ts';
import type { ModelCall } from '../model/ports.ts';
import { BRIEF_CALLER } from '../ingest/document/brief.ts';
import { derivedMasker as derivedMaskingPort } from '../ingest/document/derivedWrite.ts';
import { RECORDS_CALLER } from '../ingest/document/records.ts';
import { SCHEMA_CALLER } from '../ingest/document/schemaStep.ts';
import { runStageThree } from '../ingest/document/stageThree.ts';
import { runStageTwo } from '../ingest/document/stageTwo.ts';
import { passagesAsked } from '../ingest/document/testing/doubles.ts';
import { readTypeMap } from './ingestJobs.ts';
import { erasePerson, type ClearFormsRewrite } from './storeErasure.ts';
import { blobUnder, commitmentOf } from './testing/maskedJob.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import {
    WAITS, derivedMasker, laterDoubles, laterPorts, receive, stageWorld, throughStages, type LaterDoubles, type Received, type StageWorld,
} from './testing/stageWorld.ts';
import { UNSET_PROFILE } from '../../../../packages/masker-wire/src/index.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

/** The persons the pages show, by their tags; and the name and the sum the model writes in clear, which derived.mask masks. */
const SHE = `[PERSON_${'3d'.repeat(8)}]`;
const FIRM = `[ORGANIZATION_${'e3'.repeat(8)}]`;
const NAME = 'Jordan Vale';
const SUM = '1,200 euros';

/** An erasure by her tag alone asks the masker nothing. */
const noMasker: ClearFormsRewrite = async () => { throw new Error('the masker is asked nothing: she is erased by her tag'); };

/** The registry holding an identity as `type`, as a write before this one claimed it: its id, its class, its commitment. */
async function held(w: StageWorld, id: string, type: 'PERSON' | 'ORGANIZATION', inPart = false): Promise<void> {
    await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment, parts_only)
        VALUES (${w.projectId}, ${id}, 'name', ${type}, ${commitmentOf(id)}, ${inPart})`;
}

/** The registry's type of an identity, and whether its canonical is in the Space: what a claim leaves of it. */
async function registryOf(w: StageWorld, id: string): Promise<{ readonly type: string | null; readonly values: number }> {
    const [row] = await s.sql<Array<{ type: string | null; values: number }>>`SELECT
        (SELECT entity_type FROM core.entity_identity WHERE project_id = ${w.projectId} AND entity_id = ${id}) AS type,
        (SELECT count(*)::int FROM core.entity_values WHERE project_id = ${w.projectId} AND entity_id = ${id}) AS values`;
    return { type: row!.type, values: row!.values };
}

/**
 * derived.mask as a double that mints, as its rule 3 masks a value the source does not show: in each text of a call of `caller`'s, the
 * name in clear written as the identity's tag of `type`, proposed under `type` with its canonical among the write's values, and the sum as
 * a value of the call's own write. Every other text and call as the world's double answers it (testing/stageWorld.ts, derivedMasker).
 */
function minting(script: { readonly caller: string; readonly id: string; readonly type: 'PERSON' | 'ORGANIZATION'; readonly name?: string; readonly inPart?: boolean }): LaterDoubles['masker'] {
    const base = derivedMasker();
    return {
        ...base,
        async derivedMask(request: DerivedMaskRequest): Promise<DerivedMaskAnswer> {
            const answer = await base.derivedMask(request);
            if (!request.call.startsWith(script.caller)) return answer;
            const minted = `[${script.type}_${script.id}]`;
            const masked = (text: string) => (script.name === undefined ? text : text.replaceAll(script.name, minted)).replaceAll(SUM, `[AMOUNT_${answer.namespace}_1]`);
            const derived = answer.derived.map((one) => ('masked' in one ? { ...one, masked: masked(one.masked) } : one));
            const names = derived.some((one) => 'masked' in one && one.masked.includes(`_${script.id}]`));
            const blob = Buffer.from(blobUnder(request.currentEpoch)).toString('base64url');
            return {
                ...answer, derived,
                identities: names ? [{ id: script.id, class: 'name', type: script.type, commitment: commitmentOf(script.id), partsOnly: script.inPart === true }] : [],
                values: names ? [{ id: script.id, blob }] : [],
            };
        },
    };
}

/** The model as a double of the later stages: the brief, the schema step and the records it is given, by its caller; each call kept. */
function answering(answers: { readonly brief?: unknown; readonly schema?: unknown; readonly records?: unknown }) {
    const calls: ModelCall[] = [];
    return {
        callsOf: (caller: string) => calls.filter((call) => call.caller.startsWith(caller)).length,
        model: {
            async completeJson(call: ModelCall): Promise<unknown> {
                calls.push(call);
                const answer = call.caller.startsWith(BRIEF_CALLER) ? answers.brief : call.caller.startsWith(SCHEMA_CALLER) ? answers.schema
                    : call.caller.startsWith(RECORDS_CALLER) ? answers.records : undefined;
                if (answer === undefined) throw new Error(`the model double has no answer for ${call.caller}`);
                return structuredClone(answer);
            },
        },
    };
}

/** A brief of the minutes: its summary the model's, no party, its period the one given or none. */
const brief = (summary: string, period: unknown = null) => ({
    title: 'TEST Minutes', kind: 'minutes', summary, parties: [], defined_terms: [], sections: ['TEST Minutes'], period, attribution: [],
});

/** A record of the base vocabulary's event on the version's first passage: its statement and its participants the model's. */
const meeting = (statement: string, participants: ReadonlyArray<{ readonly tag: string; readonly role: string }> = []) => ({
    type: 'event', fields: { name: 'TEST meeting', date: '2024-03-01', end_date: null, location: null, participants: null, outcome: null },
    participants: participants.map((p) => ({ ...p, from: null, to: null })), statement, evidence: '', passage: 1,
    event: { from: null, to: null, label: null }, attribution: [],
});

/** What a stage came to, or what it threw: its name and the SQLSTATE and constraint it carries. */
async function settled(attempt: Promise<unknown>): Promise<unknown> {
    try {
        return await attempt;
    } catch (error) {
        const { name, code, constraint } = error as { name: string; code?: string; constraint?: string | null };
        return { threw: name, code, constraint };
    }
}

/** The document's brief as its row stores it: its summary, its tags, its values' attribution, and the namespace of its write. */
async function briefOf(written: Received) {
    const [row] = await s.sql<Array<{ stage: number; summary: string | null; tags: string[]; value_subjects: unknown; brief_ns: string | null }>>`SELECT stage,
        brief ->> 'summary' AS summary, tags, value_subjects, brief_ns FROM core.documents WHERE document_id = ${written.documentId}`;
    return row!;
}

/** The version's records as their rows store them, each with its participants' rows in their order. */
async function recordsOf(written: Received) {
    const records = await s.sql<Array<{ memory_id: string; content: string; tags: string[]; value_subjects: unknown; event_period_label: string | null; tier3_ns: string }>>`
        SELECT memory_id, content, tags, value_subjects, event_period_label, tier3_ns FROM core.memories WHERE document_id = ${written.documentId} ORDER BY memory_id`;
    const participants = await s.sql<Array<{ memory_id: string; participant: string; role: string; role_period_label: string | null }>>`
        SELECT memory_id, participant, role, role_period_label FROM core.record_participants
        WHERE memory_id IN ${s.sql(records.length === 0 ? [''] : records.map((r) => r.memory_id))} ORDER BY memory_id, ordinal`;
    return records.map((r) => ({ ...r, participants: participants.filter((p) => p.memory_id === r.memory_id) }));
}

/** The amount the masker wrote of the sum, in the write `ns` names. */
const amountIn = (ns: string | null): string => `[AMOUNT_${ns}_1]`;

// ------------------------------------------------------------------------------------------------------------- the second stage

// The model writes a name in clear beside a sum; derived.mask types the name a person, as its model reads it, and the registry holds it
// an organization. The brief is stored as the registry holds it, and its sum attributed on that: a brief that names no person attributes
// nothing, and the stage commits. @lesson -- the brief's attribution is decided on the types it is stored with, never on the masker's:
// a sum whose subject is an organization's tag is refused by documents_value_subjects_chk.
test('stage 2: a name the masker proposes a person and the registry holds an organization is stored as the registry holds it, the brief\'s sum attributed on that: to no one, and the stage commits', WAITS, async () => {
    const w = await stageWorld(s);
    const doubles = laterDoubles([]);
    const written = await receive(s, w, { content: 'TEST Minutes of the meeting of the board.' });
    const two = await throughStages(s, w, written, 2, doubles);
    const id = '5c'.repeat(8);
    await held(w, id, 'ORGANIZATION');
    const model = answering({ brief: brief(`TEST The board thanked ${NAME}, who paid the fee of ${SUM}.`) });
    const masker = minting({ caller: BRIEF_CALLER, name: NAME, id, type: 'PERSON' });
    assert.deepEqual(await settled(runStageTwo({ ...laterPorts(w, s.db, doubles), model: model.model, masker }, two)), { kind: 'committed', written: 1 }, 'the brief committed');
    const row = await briefOf(written);
    const AS_A_FIRM = `[ORGANIZATION_${id}]`;
    assert.equal(row.summary, `TEST The board thanked ${AS_A_FIRM}, who paid the fee of ${amountIn(row.brief_ns)}.`, 'the brief names the name as the registry holds it');
    assert.deepEqual([row.tags, row.value_subjects], [[AS_A_FIRM], null], 'its tags the registry\'s type\'s, and no attribution: the brief names no person');
    assert.deepEqual(await registryOf(w, id), { type: 'ORGANIZATION', values: 1 }, 'the registry\'s type kept, the canonical written');
});

// @lesson -- red with a type that a card's words alone gave read as the registry's (ingestJobs.ts, readTypeMap's `whole`; derivedWrite.ts): the
// brief, which reads the name in a context, is written by that type, its claim promotes the name under it, and the stage never says what it read.
test('@lesson stage 2: a name that the registry holds in part, a card\'s, is stored by the type that the brief\'s context gives it, which the registry takes; one that the brief too reads in part, as the registry holds it', WAITS, async () => {
    for (const inPart of [false, true]) {
        const w = await stageWorld(s);
        const doubles = laterDoubles([]);
        const written = await receive(s, w, { content: 'TEST Minutes of the meeting of the board.' });
        const two = await throughStages(s, w, written, 2, doubles);
        const id = '6d'.repeat(8);
        await held(w, id, 'PERSON', true);
        const model = answering({ brief: brief(`TEST The board paid ${NAME}.`) });
        const masker = minting({ caller: BRIEF_CALLER, name: NAME, id, type: 'ORGANIZATION', inPart });
        assert.deepEqual(await settled(runStageTwo({ ...laterPorts(w, s.db, doubles), model: model.model, masker }, two)), { kind: 'committed', written: 1 });
        const type = inPart ? 'PERSON' : 'ORGANIZATION', row = await briefOf(written);
        assert.deepEqual([row.summary, row.tags, await registryOf(w, id)], [`TEST The board paid [${type}_${id}].`, [`[${type}_${id}]`], { type, values: 1 }], `read in part: ${inPart}`);
    }
});

// @lesson -- red with stage three asking not which names it reads whole (stageThree.ts), or told the type of one that its claim changes, or not told that
// of one that it reads in part too (ingestJobs.ts, readTypeMap): what it writes of the name, and what it computes of its text, disagree.
test('@lesson stage 3: a name that the registry holds in part is written by the type that the record\'s context gives it, which the registry takes; the types read before a claim leave out such a one, and no other', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: `TEST The board met, and ${SHE} chaired.` });
    const three = await throughStages(s, w, written, 3, laterDoubles([SHE]));
    const id = '5b'.repeat(8), whole = '5c'.repeat(8);
    await held(w, id, 'PERSON', true);
    await held(w, whole, 'PERSON');
    const types = (...read: string[]) => readTypeMap(s.db, w.projectId, [id, whole], read);
    assert.deepEqual([await types(), await types(whole), await types(id), await types(id, whole)], [{ [id]: 'PERSON', [whole]: 'PERSON' }, { [id]: 'PERSON', [whole]: 'PERSON' }, { [whole]: 'PERSON' }, { [whole]: 'PERSON' }]);
    const model = answering({ schema: { use: ['event'], create: [] }, records: { records: [meeting(`TEST ${SHE} chaired; ${NAME} paid the fee of ${SUM}.`, [{ tag: SHE, role: 'chair' }])], passages: [] } });
    const doubles = { ...laterDoubles([]), masker: minting({ caller: RECORDS_CALLER, name: NAME, id, type: 'ORGANIZATION' }) };
    assert.deepEqual(await settled(runStageThree({ ...laterPorts(w, s.db, doubles), model: model.model }, three)), { kind: 'committed', written: 1 });
    const [record] = await recordsOf(written);
    const said = `TEST ${SHE} chaired; [ORGANIZATION_${id}] paid the fee of ${amountIn(record!.tier3_ns)}.`;
    assert.deepEqual([record!.content, await registryOf(w, id)], [said, { type: 'ORGANIZATION', values: 1 }]);
    assert.deepEqual(doubles.embed.asked.map((texts) => texts.map((text) => text.split('\n')[0])), [[said]], 'its vector is of the text that it stores');
});

// @lesson -- red with a claim held to the types that its write read, a name's whose rows may write each of them too (derivedWrite.ts, heldAsRead;
// registryWrite.ts, claimIdentities' `rewritten`): the stage generates its records again to the same end, and gives the version up.
test('@lesson stage 3: two sections that read one name apart, held in part, one in a context and one in a card\'s words, or in two contexts, are written at the first try, each as it was read; the name\'s type is the first context\'s', WAITS, async () => {
    const long = Array.from({ length: 19 }, (_, i) => `TEST Paragraph ${i + 1} ${'p'.repeat(980)}.`).join('\n\n');
    for (const second of [{ type: 'PERSON', inPart: true }, { type: 'PERSON', inPart: false }] as const) {
        const w = await stageWorld(s);
        const three = await throughStages(s, w, await receive(s, w, { content: long }), 3, laterDoubles([]));
        const id = '7a'.repeat(8);
        await held(w, id, 'PERSON', true);
        const reads = [{ type: 'ORGANIZATION', inPart: false } as const, second].map((one) => minting({ caller: RECORDS_CALLER, name: NAME, id, ...one }));
        const sections: string[] = [];
        const masker = { ...reads[0]!, derivedMask: (request: DerivedMaskRequest) => {
            if (!request.call.startsWith(RECORDS_CALLER)) return reads[0]!.derivedMask(request);
            if (!sections.includes(request.family)) sections.push(request.family);
            return reads[sections.indexOf(request.family) % 2]!.derivedMask(request);
        } };
        const paid = answering({ schema: { use: ['event'], create: [] }, records: null });
        // Each section's one record, on its first passage: the second's is the page's last paragraph. Of the first's other parts, none.
        const completeJson = async (call: ModelCall) => await paid.model.completeJson(call) ?? { records: passagesAsked(call.prompt).filter(({ ordinal }) => ordinal === 1 || ordinal === 19)
            .map(({ ordinal }) => ({ ...meeting(`TEST ${NAME} was paid.`), passage: ordinal })), passages: [] };
        assert.deepEqual(await settled(runStageThree({ ...laterPorts(w, s.db, laterDoubles([])), model: { completeJson }, masker }, three)), { kind: 'committed', written: 2 });
        const written = await s.sql<Array<{ content: string }>>`SELECT content FROM core.memories WHERE project_id = ${w.projectId} ORDER BY content`;
        assert.deepEqual([written.map((row) => row.content), await registryOf(w, id), paid.callsOf(RECORDS_CALLER)],
            [[`TEST [ORGANIZATION_${id}] was paid.`, `TEST [PERSON_${id}] was paid.`], { type: 'ORGANIZATION', values: 1 }, 7], `the second read in part: ${second.inPart}`);
    }
});

// The other face: derived.mask types the name an organization, and the registry holds it a person, beside the person the page shows.
// The brief names two persons, and its sum, which nobody attributed, is unowned (subjects.ts: a row of two persons), so that the erasure
// of either takes it. @lesson -- red with the brief's attribution decided on the masker's types (brief.ts, `attribute`): it sees one
// person, hers, and gives her the sum -- value_subjects { [AMOUNT_…_1]: [her tag] } where 'unowned' is asserted --, and the erasure of the
// person the verdict makes leaves the sum in the summary.
test('stage 2: a name the masker proposes an organization and the registry holds a person, beside her, makes the brief one of two persons: the sum nobody attributed unowned, taken by the erasure of the retyped one', WAITS, async () => {
    const w = await stageWorld(s);
    const doubles = laterDoubles([]);
    const written = await receive(s, w, { content: `TEST Minutes of the meeting of the board, which ${SHE} chaired.` });
    const two = await throughStages(s, w, written, 2, doubles);
    const id = '6e'.repeat(8);
    await held(w, id, 'PERSON');
    const model = answering({ brief: brief(`TEST ${SHE} chaired; ${NAME} paid the fee of ${SUM}.`) });
    const masker = minting({ caller: BRIEF_CALLER, name: NAME, id, type: 'ORGANIZATION' });
    assert.deepEqual(await settled(runStageTwo({ ...laterPorts(w, s.db, doubles), model: model.model, masker }, two)), { kind: 'committed', written: 1 }, 'the control: the brief committed');
    const row = await briefOf(written);
    const HIM = `[PERSON_${id}]`;
    const amount = amountIn(row.brief_ns);
    assert.equal(row.summary, `TEST ${SHE} chaired; ${HIM} paid the fee of ${amount}.`, 'the brief names the name as the registry holds it');
    assert.deepEqual([row.tags, row.value_subjects], [[SHE, HIM], { [amount]: 'unowned' }], 'a brief of two persons: the sum nobody attributed, unowned');
    const report = await erasePerson(s.db, { projectId: w.projectId, tags: [HIM], erasureKeys: [], pieceKeys: [] }, noMasker);
    assert.deepEqual(report.valuesUnowned, [amount], 'the sum went with him');
    assert.equal((await briefOf(written)).summary?.includes(amount), false, 'and is no longer in the summary');
});

// A correction committed between the stage's read of the registry's types -- when derived.mask answered -- and its claim: the name the
// registry held a person, as the masker typed it, corrected to an organization just before the stage's transaction. The claim's verdict
// is not the type the brief was retyped and attributed by, so the transaction rolls back and the stage reads again, generating again, and
// commits the brief as the registry holds it now. @lesson -- the claim's verdict is compared with the types the brief was read by (stageTwo.ts).
test('stage 2: a correction between the stage\'s read of the registry\'s types and its claim reads again: the brief stored and attributed as the claim\'s verdict', WAITS, async () => {
    const w = await stageWorld(s);
    const doubles = laterDoubles([]);
    const written = await receive(s, w, { content: 'TEST Minutes of the meeting of the board.' });
    const two = await throughStages(s, w, written, 2, doubles);
    const id = '7a'.repeat(8);
    await held(w, id, 'PERSON');
    const model = answering({ brief: brief(`TEST The board thanked ${NAME}, who paid the fee of ${SUM}.`) });
    const masker = minting({ caller: BRIEF_CALLER, name: NAME, id, type: 'PERSON' });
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
    assert.deepEqual(await settled(runStageTwo({ ...laterPorts(w, db, doubles), model: model.model, masker }, two)), { kind: 'committed', written: 1 }, 'the brief committed');
    assert.equal(model.callsOf(BRIEF_CALLER), 2, 'its brief generated again: the stage read again');
    const row = await briefOf(written);
    const AS_A_FIRM = `[ORGANIZATION_${id}]`;
    assert.equal(row.summary, `TEST The board thanked ${AS_A_FIRM}, who paid the fee of ${amountIn(row.brief_ns)}.`);
    assert.deepEqual([row.tags, row.value_subjects], [[AS_A_FIRM], null], 'stored and attributed as the verdict: no person');
});

// The brief's period, its bounds written the wrong way round, its label naming a name the masker mints: the period is dropped after the
// masker (periods.ts, an end before its start), and no text the brief stores names the name. Its write claims no identity of it, and
// writes no canonical of it in the Space. @lesson -- red with every identity the masker's answer proposes claimed (documentStages.ts,
// saveDerivedWrite, given the write whole by stageTwo.ts): the registry holds the minted name, a person, its canonical written --
// { type: 'PERSON', values: 1 } where { type: null, values: 0 } is asserted --, a name no row names.
test('stage 2: a name the masker mints for a text the brief then drops -- its period\'s label, the period refused -- is claimed by no write: the registry learns no name that no row names', WAITS, async () => {
    const w = await stageWorld(s);
    const doubles = laterDoubles([]);
    const written = await receive(s, w, { content: 'TEST Minutes of the meeting of the board.' });
    const two = await throughStages(s, w, written, 2, doubles);
    const id = '8b'.repeat(8);
    const model = answering({ brief: brief('TEST The board met.', { from: '2024-12-31', to: '2024-01-01', label: `TEST the mandate of ${NAME}` }) });
    const masker = minting({ caller: BRIEF_CALLER, name: NAME, id, type: 'PERSON' });
    assert.deepEqual(await settled(runStageTwo({ ...laterPorts(w, s.db, doubles), model: model.model, masker }, two)), { kind: 'committed', written: 1 }, 'the control: the brief committed');
    const [row] = await s.sql<Array<{ brief: unknown; label: string | null }>>`SELECT brief, document_period_label AS label FROM core.documents WHERE document_id = ${written.documentId}`;
    assert.ok(!JSON.stringify(row).includes(id), 'the control: no text the brief stores names her');
    assert.deepEqual(await registryOf(w, id), { type: null, values: 0 }, 'no identity claimed of her, no canonical written');
});

// ------------------------------------------------------------------------------------------------------------- the third stage

// Her identity, claimed a person at the receipt, corrected to an organization before the third stage; the records' write proposes her a
// person, as its masker masked her, and the record gives her the sum. The record is stored as the registry holds her -- its statement,
// its participant --, and its sum attributed on that: to no one, the record naming no person. @lesson -- a record is attributed on the
// types it is stored with, never on the masker's (memories_value_subjects_chk).
test('stage 3: a record\'s sum attributed to her, whom the registry holds an organization and the masker proposes a person, is attributed as the registry holds her: to no one, and the stage commits', WAITS, async () => {
    const w = await stageWorld(s);
    const HER = `[PERSON_${'c1'.repeat(8)}]`;
    const written = await receive(s, w, { content: `TEST Minutes of the meeting, which ${HER} chaired.` });
    const three = await throughStages(s, w, written, 3, laterDoubles([HER]));
    const id = 'c1'.repeat(8);
    const corrected = await s.sql`UPDATE core.entity_identity SET entity_type = 'ORGANIZATION' WHERE project_id = ${w.projectId} AND entity_id = ${id} RETURNING 1`;
    assert.equal(corrected.length, 1, 'the control: her identity, the route\'s, corrected');
    const model = answering({ schema: { use: ['event'], create: [] }, records: { records: [meeting(`TEST ${HER} paid the fee of ${SUM}.`, [{ tag: HER, role: 'payer' }])], passages: [] } });
    const doubles = { ...laterDoubles([]), masker: minting({ caller: RECORDS_CALLER, id, type: 'PERSON' }) };
    assert.deepEqual(await settled(runStageThree({ ...laterPorts(w, s.db, doubles), model: model.model }, three)), { kind: 'committed', written: 1 }, 'the records committed');
    const [record] = await recordsOf(written);
    const AS_A_FIRM = `[ORGANIZATION_${id}]`;
    assert.equal(record!.content, `TEST ${AS_A_FIRM} paid the fee of ${amountIn(record!.tier3_ns)}.`, 'its statement as the registry holds her');
    assert.deepEqual(record!.participants.map((p) => p.participant), [AS_A_FIRM], 'and its participant');
    assert.deepEqual([record!.tags, record!.value_subjects], [[AS_A_FIRM], null], 'its tags the registry\'s, and no attribution: the record names no person');
});

// The other face at the third stage: the masker types a name an organization, the registry holds it a person, in a record beside her.
// The record names two persons, and its sum, which nobody attributed, is unowned. @lesson -- red with the record attributed on the
// masker's types (records.ts, `attribute`): it sees her alone and gives her the sum -- { [AMOUNT_…_1]: [her tag] } where 'unowned' is
// asserted.
test('stage 3: a name the masker proposes an organization and the registry holds a person, beside her, makes the record one of two persons: the sum nobody attributed unowned', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: `TEST The board met, and ${SHE} chaired.` });
    const three = await throughStages(s, w, written, 3, laterDoubles([SHE]));
    const id = '9d'.repeat(8);
    await held(w, id, 'PERSON');
    const model = answering({ schema: { use: ['event'], create: [] }, records: { records: [meeting(`TEST ${SHE} chaired; ${NAME} paid the fee of ${SUM}.`, [{ tag: SHE, role: 'chair' }])], passages: [] } });
    const doubles = { ...laterDoubles([]), masker: minting({ caller: RECORDS_CALLER, name: NAME, id, type: 'ORGANIZATION' }) };
    assert.deepEqual(await settled(runStageThree({ ...laterPorts(w, s.db, doubles), model: model.model }, three)), { kind: 'committed', written: 1 }, 'the control: the records committed');
    const [record] = await recordsOf(written);
    const HIM = `[PERSON_${id}]`;
    const amount = amountIn(record!.tier3_ns);
    assert.equal(record!.content, `TEST ${SHE} chaired; ${HIM} paid the fee of ${amount}.`, 'the record names the name as the registry holds it');
    assert.deepEqual([record!.tags, record!.value_subjects], [[SHE, HIM], { [amount]: 'unowned' }], 'a record of two persons: the sum nobody attributed, unowned');
});

// A record of the base vocabulary's person_role, its participants holding their role for the record's period, the period's label naming
// a name the masker types an organization and the registry holds a person: each participant's role period is the record's, its label as
// the registry holds the name, and the record's tags hold that tag, never the masker's. @lesson -- every text of a record is retyped
// before it is composed, its participants' role periods' labels among them, and its tags read off them.
test('stage 3: a participant\'s role period, the record\'s, its label naming a name the masker types otherwise than the registry: the label as the registry holds it, and its tag among the record\'s', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: `TEST ${SHE} chairs the board of ${FIRM} since 2021.` });
    const three = await throughStages(s, w, written, 3, laterDoubles([SHE]));
    const id = 'ab'.repeat(8);
    await held(w, id, 'PERSON');
    const role = {
        type: 'person_role', fields: { holder: SHE, role: 'TEST chair', organization: FIRM, start_date: '2021', end_date: null }, participants: [],
        statement: `TEST ${SHE} chairs the board of ${FIRM}.`, evidence: '', passage: 1, event: { from: null, to: null, label: `TEST the term ${NAME} opened` }, attribution: [],
    };
    const model = answering({ schema: { use: ['person_role'], create: [] }, records: { records: [role], passages: [] } });
    const doubles = { ...laterDoubles([]), masker: minting({ caller: RECORDS_CALLER, name: NAME, id, type: 'ORGANIZATION' }) };
    assert.deepEqual(await settled(runStageThree({ ...laterPorts(w, s.db, doubles), model: model.model }, three)), { kind: 'committed', written: 1 }, 'the control: the records committed');
    const [record] = await recordsOf(written);
    const label = `TEST the term [PERSON_${id}] opened`;
    assert.equal(record!.event_period_label, label, 'the record\'s period\'s label as the registry holds the name');
    assert.deepEqual(record!.participants.map((p) => [p.participant, p.role, p.role_period_label]), [[SHE, 'holder', label], [FIRM, 'organization', label]],
        'each participant\'s role period the record\'s, its label as the registry holds the name');
    assert.ok(record!.tags.includes(`[PERSON_${id}]`) && !record!.tags.includes(`[ORGANIZATION_${id}]`), `the tags hold the label's tag as the registry holds it: ${JSON.stringify(record!.tags)}`);
});

// Two records of the base vocabulary's product; the second, past its unit key's bound, is refused, and only its statement names a name
// the masker mints. The section's write is saved, its first record kept, and claims no identity of the name: no stored row names it.
// @lesson -- red with every identity the masker's answer proposes claimed (stageThree.ts, the sections' writes saved whole;
// documentStages.ts, saveDerivedWrite): the registry holds the minted name, a person, its canonical written -- { type: 'PERSON', values:
// 1 } where { type: null, values: 0 } is asserted -- though no row names it.
test('stage 3: a name the masker mints for a record the stage then refuses is claimed by no write: the registry learns no name that no kept record names', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: 'TEST The catalogue lists two products of the north workshop.' });
    const three = await throughStages(s, w, written, 3, laterDoubles([]));
    const id = 'f7'.repeat(8);
    const long = `TEST ${'x'.repeat(1_990)}`;
    const product = (name: string, identifier: string | null, statement: string, manufacturer: string | null = null) => ({
        type: 'product', fields: { name, identifier, manufacturer, specifications: null, price: null }, participants: [], statement, evidence: '', passage: 1,
        event: { from: null, to: null, label: null }, attribution: [],
    });
    const model = answering({
        schema: { use: ['product'], create: [] },
        records: { records: [product('TEST lamp', 'TEST-1', 'TEST The workshop makes a lamp.'), product(long, null, `TEST ${NAME} designed the second product.`, long)], passages: [] },
    });
    const doubles = { ...laterDoubles([]), masker: minting({ caller: RECORDS_CALLER, name: NAME, id, type: 'PERSON' }) };
    const outcome = await settled(runStageThree({ ...laterPorts(w, s.db, doubles), model: model.model }, three)) as { kind?: string; written?: number };
    assert.deepEqual([outcome.kind, outcome.written], ['committed', 1], 'the control: one record kept, the other refused at its unit key');
    const records = await recordsOf(written);
    assert.ok(records.length === 1 && !JSON.stringify(records).includes(id), 'the control: the kept record names no minted name');
    assert.deepEqual(await registryOf(w, id), { type: null, values: 0 }, 'no identity claimed of the name, no canonical written');
});

// The derived masking port hands on each identifier's two verdicts as derived.mask answers them -- whether it holds masked material,
// whether it holds a name the masking keeps in clear (packages/masker-wire, DerivedMaskAnswer) --, which the schema step refuses a type
// by (schemaStep.ts). @lesson -- red with the port handing on holdsMasked alone: holdsClear reads false where the masker answers true.
test('the derived masking port hands on an identifier\'s two verdicts as the masker answered them', async () => {
    const answered: DerivedMaskAnswer = {
        derived: [{ identifiers: [{ holdsMasked: false, holdsClear: true }, { holdsMasked: true, holdsClear: false }], erasureKeys: [], pieceKeys: [], vocabulary: { entries: [], ids: [] }, keptEntries: [] }],
        namespace: 'c3'.repeat(8), anchors: [], identities: [], tier3Tags: [], dictionary: [Buffer.from(blobUnder(1)).toString('base64url')],
        values: [], epoch: 1, maskedBy: '{"schema":"gbtag/1","suite":true}', provenance: { call: 'TEST-call', sources: [] }, redactedLarge: 0,
    };
    const port = derivedMaskingPort({ derivedMask: async () => answered }, { projectId: 'TEST-project', clusterId: 'TEST-space' },
        { currentEpoch: 1, roots: [], epochKeys: [], sourceKeys: [], known: [], vetoes: { pairs: [], past: false }, registryGeneration: 0, profile: UNSET_PROFILE, writes: new Map() }, new AbortController().signal, async () => ({}));
    const { results } = await port('TEST-family', 'TEST-call', [{ identifiers: ['quenvale_terms', 'rent_review'] }], { texts: [], writes: [], macs: [] });
    assert.deepEqual(results, [{ identifiers: [{ holdsMasked: false, holdsClear: true }, { holdsMasked: true, holdsClear: false }], erasureKeys: [], pieceKeys: [], vocabulary: [], kept: [] }]);
});
