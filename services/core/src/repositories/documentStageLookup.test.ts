// The partial names' lookup pairs a page's masked request carries, kept by its version's first stage on each passage whose own text names
// their person, under the winning type, a person (stageOne.ts, fromCut); carried with a page its version does not bring anew, deleted with
// the passages a newer version replaces, and taken out by an erasure of their person (storeErasure.ts, lookupAfter): what the entity
// tool reads a person's candidates by (search/tools.ts, candidatesOf). On the stages' world (testing/stageWorld.ts), every value
// invented. Needs a server, as the other suites here.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { REDACTED } from '../../../../packages/gbtag/src/index.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { erasePerson, type ClearFormsRewrite } from './storeErasure.ts';
import { commitmentOf } from './testing/maskedJob.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { WAITS, claimed, embedder, firstPorts, receive, stageJob, stageWorld, type Received } from './testing/stageWorld.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const hex = (bytes: number): string => randomBytes(bytes).toString('hex');
const HER_ID = '3c'.repeat(8);
const HIM_ID = '4d'.repeat(8);
const HER = `[PERSON_${HER_ID}]`;
const HIM = `[PERSON_${HIM_ID}]`;
/** A partial name's key, of the masker's form: ml1_ and 64 lowercase hex. */
const keyOf = (c: string): string => `ml1_${c.repeat(64)}`;
type RequestPair = { readonly key: string; readonly id: string; readonly component: 'first' | 'surname' };
/** Her first name's pair and her surname's, as a request carries them; his first name's. */
const HERS: readonly RequestPair[] = [{ key: keyOf('1'), id: HER_ID, component: 'first' }, { key: keyOf('2'), id: HER_ID, component: 'surname' }];
const HIS: readonly RequestPair[] = [{ key: keyOf('3'), id: HIM_ID, component: 'first' }];
/** The pairs as a passage keeps them, under its person's tag. */
const kept = (pairs: readonly RequestPair[], anchor: string) => pairs.map(({ key, component }) => ({ key, anchor, component }));

/** The masker an erasure by her tag asks nothing of: each text as it was. */
const asWas: ClearFormsRewrite = async (texts) => texts.map(({ text }) => ({ text, pieceKeys: [], entries: [] }));

/** The document's passages, each its page, its text and its pairs, in their order. */
async function lookupOf(written: Received) {
    return (await s.sql<{ page: number; text: string; mention_lookup: unknown }[]>`SELECT page, text, mention_lookup FROM core.passages
        WHERE document_id = ${written.documentId} ORDER BY ordinal`).map((p) => [p.page, p.text, p.mention_lookup]);
}

// A page of two passages, one naming her and one naming no one, its request carrying her two pairs: after its first stage her pairs are
// on the passage that names her alone. @lesson -- red with the pairs written on no passage (stageOne.ts, fromCut keeping none): every
// passage's pairs empty; and red with the page's pairs on each of its passages: the passage naming no one refused by its CHECK.
test('a page\'s lookup pairs are kept on the passage that names their person, and no other', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: `TEST The minutes, which ${HER} chaired.\n\nTEST The record was kept.`, lookup: HERS });
    const [request] = await s.sql<{ pairs: unknown[] }[]>`SELECT request -> 'source' -> 'mentionLookupV1' AS pairs FROM core.ingest_jobs WHERE job_id = ${written.jobId}`;
    assert.equal(request!.pairs.length, 2, 'the control: the page\'s request carries her two pairs');
    const [job] = await claimed(s, [stageJob(written, 1)]);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), job!), { kind: 'committed', written: 2 });
    assert.deepEqual(await lookupOf(written), [[1, `TEST The minutes, which ${HER} chaired.`, kept(HERS, HER)], [1, 'TEST The record was kept.', []]]);
});

// Her identity held by the registry as an organization -- its winning type -- before her page comes: the page's request still carries
// her pairs, which the contract drops, keeping a person's alone; her passage keeps none, and names her as the organization. @lesson -- red
// with a pair kept whatever its identity's winning type (contract.ts, normalised keeping it): the page refused, its pair's person
// named by none of its anchors.
test('a lookup pair whose identity\'s winning type is no person is not kept', WAITS, async () => {
    const w = await stageWorld(s);
    await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment)
        VALUES (${w.projectId}, ${HER_ID}, 'name', 'ORGANIZATION', ${commitmentOf(HER_ID)})`;
    const written = await receive(s, w, { content: `TEST The minutes, which ${HER} chaired.`, lookup: HERS });
    const [job] = await claimed(s, [stageJob(written, 1)]);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), job!), { kind: 'committed', written: 1 });
    assert.deepEqual(await lookupOf(written), [[1, `TEST The minutes, which [ORGANIZATION_${HER_ID}] chaired.`, []]]);
});

// A version of two pages, page 1 naming her with her pairs; page 2 sent alone, a version that carries page 1: its passage keeps her
// pairs; page 1 sent alone again naming no one, a version that replaces it: her pairs gone with the passage. @lesson -- red with a
// carried passage's pairs dropped (stageOne.ts, carried): page 1's passage carried with none.
test('a carried passage keeps its lookup pairs, and a passage replaced takes them with it', WAITS, async () => {
    const w = await stageWorld(s);
    const sourceDoc = `pdf_${hex(8)}`;
    const version = hex(16);
    await receive(s, w, { content: `TEST Page one, which ${HER} signed.`, page: { sourceDoc, number: 1, version, pages: '1-2' }, lookup: HERS });
    const first = await receive(s, w, { content: 'TEST Page two, the terms.', page: { sourceDoc, number: 2, version, pages: '1-2' } });
    const [one] = await claimed(s, [stageJob(first, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, embedder()), one!)).kind, 'committed');
    const second = await receive(s, w, { content: 'TEST Page two, the terms amended.', page: { sourceDoc, number: 2 } });
    const [, two] = await claimed(s, [stageJob(first, 2), stageJob(second, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, embedder()), two!)).kind, 'committed');
    assert.deepEqual(await lookupOf(second), [[1, `TEST Page one, which ${HER} signed.`, kept(HERS, HER)], [2, 'TEST Page two, the terms amended.', []]],
        'page 1 carried with her pairs');
    const third = await receive(s, w, { content: 'TEST Page one, signed by no one.', page: { sourceDoc, number: 1 } });
    const [, three] = await claimed(s, [stageJob(second, 2), stageJob(third, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, embedder()), three!)).kind, 'committed');
    assert.deepEqual(await lookupOf(third), [[1, 'TEST Page one, signed by no one.', []], [2, 'TEST Page two, the terms amended.', []]],
        'her pairs gone with the passage replaced');
});

// A passage naming her and him, with both's pairs, committed; she is erased: her pairs go and his stay on that passage, which names him
// alone now. @lesson -- red with the erasure leaving the pairs as they were (storeErasure.ts, lookupAfter keeping hers): the passage's
// rewrite refused by its CHECK, her pairs naming a person its tags no longer hold.
test('an erasure takes her lookup pairs out of a passage, and keeps another\'s on it', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: `TEST ${HER} and ${HIM} met.`, lookup: [...HERS, ...HIS] });
    const [job] = await claimed(s, [stageJob(written, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, embedder()), job!)).kind, 'committed');
    assert.deepEqual((await lookupOf(written))[0]![2], [...kept(HERS, HER), ...kept(HIS, HIM)], 'the control: both\'s pairs kept');
    await erasePerson(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, asWas);
    assert.deepEqual(await lookupOf(written), [[1, `TEST ${REDACTED} and ${HIM} met.`, kept(HIS, HIM)]]);
});
