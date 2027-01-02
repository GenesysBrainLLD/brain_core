// A document sent in editions, versions sent whole, as their first stages meet a page that does not stand (stageOne.ts, compose: AN EDITION): refused by
// its writer, an erasure since its masking, a veto, the project's profile or its contract, the edition is refused whole, the document stays as it was, and
// each page's job says why. The same rule where a page sent alone after it is the one whose first stage reads it; what an edition closed short leaves as it
// was; and a page sent alone, refused alone, which takes nothing from the write before it. Every id is invented; needs a server, as the other suites here.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { runStageOne, STAGE_RESTARTS } from '../ingest/document/stageOne.ts';
import { finishFirstStage, readStageOneSource } from './documentStages.ts';
import { erasePerson } from './storeErasure.ts';
import { apiKeyWorld } from './testing/apiKeyWorld.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import {
    AT, WAITS, claimed, embedder, firstPorts, keyRevoked, markOf, reachedBy, receive, stageJob, stageKey, stageWorld, type Received, type StageKey, type StageWorld, type StageWrite,
} from './testing/stageWorld.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const hex = (bytes: number) => randomBytes(bytes).toString('hex');
const HER = `[PERSON_${'a1'.repeat(8)}]`, SHE = `[PERSON_${'b2'.repeat(8)}]`, NOBODY = `[PERSON_${'d4'.repeat(8)}]`;
const OTHER = 'c3'.repeat(8);

/** A person erased from the world's project, by a tag: the mark moved past every page received so far. */
const erase = (w: StageWorld, tag: string) => erasePerson(s.db, { projectId: w.projectId, tags: [tag], erasureKeys: [], pieceKeys: [] }, async () => { throw new Error('TEST no name in clear'); });
const profileSet = (w: StageWorld, off: readonly string[]) => s.sql`UPDATE core.projects SET masking_off = ${s.sql.array([...off])}::text[], masking_version = masking_version + 1 WHERE project_id = ${w.projectId}`;
/** A veto published since every page received so far: of hers and another identity of the project. */
async function vetoed(w: StageWorld): Promise<void> {
    await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${w.projectId}, ${OTHER}, 'name', 'PERSON', ${OTHER.repeat(4)}) ON CONFLICT DO NOTHING`;
    await s.sql.begin(async (tx) => {
        await tx`INSERT INTO core.identity_generations (project_id, generation, published_at, erasure_mark) VALUES (${w.projectId}, 1, now(), 0)`;
        await tx`INSERT INTO core.identity_vetoes (project_id, entity_id, other_id, vetoed_by, vetoed_at, input_version) VALUES (${w.projectId}, ${'a1'.repeat(8)}, ${OTHER}, 'TEST-admin', now(), 1)`;
    });
}

/** A key of the app of `of`, held by the world's owner: another writer of the same documents. */
async function anotherKey(w: StageWorld, of: StageKey): Promise<StageKey> {
    const key = await apiKeyWorld(s).key({ projectId: w.projectId, appId: of.appId, heldBy: w.owner, spaceIds: [w.clusterId], operations: ['ingest'], createdAt: new Date(AT.getTime() - 1_000) });
    return { keyId: key.keyId, appId: of.appId, proof: key.proof(AT.getTime()) };
}

async function jobOf(jobId: string) {
    const [row] = await s.sql<Array<{ state: string; outcome: unknown; tier3_ns: string }>>`SELECT state, outcome, tier3_ns FROM core.ingest_jobs WHERE job_id = ${jobId}`;
    const reserved = (await s.sql`SELECT 1 FROM core.tier3_namespaces WHERE ns = ${row!.tier3_ns}`).length;
    return { state: row!.state, outcome: row!.outcome, reserved: reserved === 1 };
}
/** What a reader gets of the document: its version and its pages' texts. */
async function readOf(written: Pick<Received, 'documentId'>) {
    const rows = await s.sql<Array<{ version: number; stage: number; page: number | null; text: string | null }>>`SELECT d.version, d.stage, p.page, p.text FROM core.documents d
        LEFT JOIN core.passages p USING (project_id, document_id) WHERE d.document_id = ${written.documentId} ORDER BY p.ordinal`;
    return { version: rows[0]!.version, pages: rows.filter((r) => r.page !== null).map((r) => `${r.page}: ${r.text}`) };
}

/** A document's sends, each page its words: an edition by its id and its list, a page alone by neither. */
function sends(w: StageWorld, key?: StageKey) {
    const sourceDoc = `pdf_${hex(8)}`;
    const by = key === undefined ? {} : { key };
    return {
        edition: async (pages: number, words: string, of: Readonly<Record<number, Partial<StageWrite>>> = {}, between: Readonly<Record<number, () => Promise<unknown>>> = {}, sent = pages) => {
            const version = hex(16), all: Received[] = [];
            for (let n = 1; n <= sent; n += 1) {
                await between[n]?.();
                all.push(await receive(s, w, { content: `TEST ${words}, page ${n}.`, ...by, ...of[n], page: { sourceDoc, number: n, version, pages: pages === 1 ? '1' : `1-${pages}` } }));
            }
            return Object.assign(all, { id: version });
        },
        alone: (number: number, words: string, of: Partial<StageWrite> = {}, closes?: string) =>
            receive(s, w, { content: `TEST ${words}, page ${number}.`, ...by, ...of, page: { sourceDoc, number, ...(closes === undefined ? {} : { closes }) } }),
    };
}
const of = (words: string, ...pages: number[]) => pages.map((n) => `${n}: TEST ${words}, page ${n}.`);
/** A first stage run, as the worker ends one refused. */
async function stageOf(w: StageWorld, job: Awaited<ReturnType<typeof claimed>>[number], embed = embedder()) {
    const came = await runStageOne(firstPorts(w, s.db, embed), job);
    if (came.kind === 'refused') await finishFirstStage(s.db, job, { state: 'refused', outcome: came.outcome as { reason: 'credential_revoked' } }, AT);
    return came;
}

type World = { readonly w: StageWorld; readonly key: StageKey; readonly faulty: StageKey };
/** What makes a page not stand: what its write holds, what comes before the page after it, what comes once every page is received, its refusal, and the one of the pages beside it. */
type Fault = {
    readonly what: string; readonly reason: string; readonly paths?: readonly string[];
    readonly write?: (world: World) => Partial<StageWrite>; readonly then?: (world: World, page: Received) => Promise<unknown>; readonly at?: 'its receipt' | 'the next page\'s receipt';
};
const FAULTS: readonly Fault[] = [
    { what: 'its key revoked', reason: 'credential_revoked', write: ({ faulty }) => ({ key: faulty }), then: ({ faulty }) => keyRevoked(s, faulty) },
    { what: 'masked before an erasure, refused at its receipt', reason: 'masked_before_an_erasure', write: () => ({ mark: 0 }), at: 'its receipt' },
    { what: 'an erasure of the person it names, which ends it held, before the next page\'s receipt', reason: 'masked_before_an_erasure', write: () => ({ content: `TEST ${SHE} signed.` }), at: 'the next page\'s receipt', then: ({ w }) => erase(w, SHE) },
    { what: 'an erasure of another person before the next page\'s receipt', reason: 'masked_before_an_erasure', at: 'the next page\'s receipt', then: ({ w }) => erase(w, NOBODY) },
    { what: 'a veto published since its masking', reason: 'masked_before_a_veto', write: () => ({ content: `TEST ${HER} signed.` }), then: ({ w }) => vetoed(w) },
    { what: 'a category masked again since its masking', reason: 'masked_under_a_weaker_profile', write: () => ({ maskedOff: ['person'] }), then: ({ w }) => profileSet(w, []) },
    { what: 'its contract\'s bound tightened since its receipt', reason: 'invalid_request', paths: ['/source/entityAnchors/0'],
        then: (_, page) => s.sql`UPDATE core.ingest_jobs SET request = pg_catalog.jsonb_set(request, '{source,entityAnchors}', COALESCE(request -> 'source' -> 'entityAnchors', '[]'::pg_catalog.jsonb)
            || pg_catalog.to_jsonb(${`[ORG_${'a'.repeat(251)}]`}::pg_catalog.text)) WHERE job_id = ${page.jobId}` },
];

// @lesson -- red with an edition's pages taken each by itself (stageOne.ts, compose, the editions): the pages that stand beside those of the edition before, or
// with none of them; with a page held no more unseen (editionRefused); with the vectors of a refused edition asked; and with a page beside it that says another
// reason, or a place in a body that is not its own (besideIt).
for (const { what, reason, paths, write, then, at } of FAULTS) {
    test(`@lesson an edition one page of which does not stand, ${what}, is refused whole: the document stays as it was, or is read by nobody, and each page's job says ${reason}`, WAITS, async () => {
        for (const edition of [true, false]) for (const page of [1, 2, 3]) {
            // An erasure between two pages' receipts refuses each page before it: the last has none after it.
            if (at === 'the next page\'s receipt' && page === 3) continue;
            const say = `page ${page} of 3, ${edition ? 'an edition before' : 'none before'}`;
            const w = await stageWorld(s);
            await profileSet(w, ['person']);
            const key = await stageKey(s, w), faulty = await anotherKey(w, key);
            const world = { w, key, faulty };
            const document = sends(w, key);
            const before = edition ? await document.edition(4, 'The edition before') : null;
            const [first] = before === null ? [] : await claimed(s, [stageJob(before[0]!, 1)]);
            if (first !== undefined) assert.equal((await stageOf(w, first)).kind, 'committed', 'the control: the edition before committed');
            if (at === 'its receipt') await erase(w, NOBODY);
            const sent = await document.edition(3, 'The edition refused', { [page]: write?.(world) ?? {} }, at === 'the next page\'s receipt' ? { [page + 1]: () => then!(world, before?.[0] ?? { jobId: '' } as Received) } : {});
            if (at === undefined) await then!(world, sent[page - 1]!);
            const [job] = await claimed(s, [stageJob(sent[0]!, 1), ...(before === null ? [] : [stageJob(before[0]!, 2)])]);
            const embed = embedder();
            const outcome = { reason, ...(paths === undefined ? {} : { paths }) };
            assert.deepEqual(await stageOf(w, job!, embed), { kind: 'refused', outcome }, say);
            // A key's end is read by the commit alone, after the vectors: every other fault with the pages.
            assert.equal(embed.asked.length, reason === 'credential_revoked' ? 1 : 0, `the vectors asked of it: ${say}`);
            assert.deepEqual(await readOf(sent[0]!), before === null ? { version: 0, pages: [] } : { version: 1, pages: of('The edition before', 1, 2, 3, 4) }, `the document as it was: ${say}`);
            const ends = await Promise.all(sent.map(({ jobId }) => jobOf(jobId)));
            assert.deepEqual(ends, sent.map((_, i) => ({ state: 'refused', outcome: i === page - 1 || paths === undefined ? outcome : { reason, paths: [] }, reserved: false })), `each page's job, its write retired: ${say}`);
        }
    });
}

// @lesson -- red with the edition's other pages ended by the reason of another page than the first at fault, or each page at fault by one reason (compose).
test('@lesson an edition two pages of which do not stand, for two reasons: each says its own, and the others that of the first of them', WAITS, async () => {
    const w = await stageWorld(s);
    await profileSet(w, ['person']);
    const document = sends(w);
    const sent = await document.edition(4, 'The edition refused', { 2: { content: `TEST ${HER} signed.` }, 4: { maskedOff: ['person'] } });
    await vetoed(w);
    await profileSet(w, []);
    const [job] = await claimed(s, [stageJob(sent[0]!, 1)]);
    assert.deepEqual(await stageOf(w, job!), { kind: 'refused', outcome: { reason: 'masked_before_a_veto' } });
    const ends = await Promise.all(sent.map(async ({ jobId }) => ((await jobOf(jobId)).outcome as { reason: string }).reason));
    assert.deepEqual(ends, ['masked_before_a_veto', 'masked_before_a_veto', 'masked_before_a_veto', 'masked_under_a_weaker_profile']);
});

// @lesson -- red with what a stage reads in its transaction refusing the page alone (takePages, gateWriters, then compose again): a part of the edition committed.
for (const { what, reason, write, comes } of [
    { what: 'a key\'s end', reason: 'credential_revoked', write: ({ faulty }: World) => ({ key: faulty }), comes: ({ faulty }: World) => keyRevoked(s, faulty) },
    { what: 'an erasure', reason: 'masked_before_an_erasure', write: () => ({}), comes: ({ w }: World) => erase(w, NOBODY) },
    { what: 'an erasure of the person a page names', reason: 'masked_before_an_erasure', write: () => ({ content: `TEST ${SHE} signed.` }), comes: ({ w }: World) => erase(w, SHE) },
    { what: 'a veto', reason: 'masked_before_a_veto', write: () => ({ content: `TEST ${HER} signed.` }), comes: ({ w }: World) => vetoed(w) },
    { what: 'a profile that masks more', reason: 'masked_under_a_weaker_profile', write: () => ({ maskedOff: ['person'] }), comes: ({ w }: World) => profileSet(w, []) },
]) {
    test(`@lesson ${what} while an edition's first stage runs, after its read: the stage reads again and refuses the edition whole, ${reason}`, WAITS, async (t) => {
        const w = await stageWorld(s);
        await profileSet(w, ['person']);
        const key = await stageKey(s, w), world = { w, key, faulty: await anotherKey(w, key) };
        const document = sends(w, key);
        const before = await document.edition(2, 'The edition before');
        const [first] = await claimed(s, [stageJob(before[0]!, 1)]);
        assert.equal((await stageOf(w, first!)).kind, 'committed', 'the control: the edition before committed');
        const sent = await document.edition(3, 'The edition refused', { 2: write(world) });
        const [job] = await claimed(s, [stageJob(sent[0]!, 1), stageJob(before[0]!, 2)]);
        const embed = embedder(t);
        const vectors = embed.hold();
        const running = stageOf(w, job!, embed);
        await reachedBy(vectors.reached, running, 'its vectors\' call, after its read');
        await comes(world);
        vectors.release();
        assert.deepEqual(await running, { kind: 'refused', outcome: { reason } });
        assert.equal(embed.asked.length, 1, 'no vector asked again');
        assert.deepEqual(await readOf(sent[0]!), { version: 1, pages: of('The edition before', 1, 2) }, 'the document as it was');
        assert.deepEqual(await Promise.all(sent.map(({ jobId }) => jobOf(jobId))), sent.map(() => ({ state: 'refused', outcome: { reason }, reserved: false })));
    });
}

// @lesson -- red with the rule held by an edition's own first stage alone (compose, the editions of the versions before): the page sent alone after it brings in the
// pages that stand; with an edition refused whose list holds all the same: pages 3 and 4 of the edition before retired; and with the page alone refused with it.
test('@lesson an edition that does not stand, read by the first stage of a page sent alone after it: every page of it is refused, its list takes nothing away, and the page alone is written over what a reader has', WAITS, async () => {
    const w = await stageWorld(s);
    const document = sends(w);
    const before = await document.edition(4, 'The edition before');
    const [first] = await claimed(s, [stageJob(before[0]!, 1)]);
    assert.equal((await stageOf(w, first!)).kind, 'committed', 'the control: the edition before committed');
    const sent = await document.edition(2, 'The edition refused', {}, { 2: () => erase(w, NOBODY) });
    const alone = await document.alone(1, 'The page alone');
    const [own, later] = await claimed(s, [stageJob(sent[0]!, 1), stageJob(alone, 1), stageJob(before[0]!, 2)]);
    assert.deepEqual(await stageOf(w, later!), { kind: 'committed', written: 4, pagesRefused: 2 });
    assert.deepEqual(await readOf(alone), { version: 3, pages: [...of('The page alone', 1), ...of('The edition before', 2, 3, 4)] });
    const refused = { state: 'refused', outcome: { reason: 'masked_before_an_erasure' }, reserved: false };
    assert.deepEqual([await jobOf(sent[0]!.jobId), await jobOf(sent[1]!.jobId), (await jobOf(alone.jobId)).state], [refused, refused, 'succeeded']);
    assert.deepEqual(await stageOf(w, own!), { kind: 'left' }, 'its own first stage finds a newer version');
});

// @lesson -- red with a page sent alone refused over an edition that stands taking that edition's own page away, or keeping the edition out (compose, `ground`): the
// edition is what a reader gets, whichever stage comes first.
test('@lesson a page sent alone that does not stand, over an edition that does, its stage first: the edition is written whole, nothing of the one before beside it', WAITS, async () => {
    const w = await stageWorld(s);
    const document = sends(w);
    const before = await document.edition(4, 'The edition before');
    const [first] = await claimed(s, [stageJob(before[0]!, 1)]);
    assert.equal((await stageOf(w, first!)).kind, 'committed', 'the control: the edition before committed');
    await erase(w, NOBODY);
    const older = [await document.alone(2, 'A page alone before it'), await document.alone(5, 'A page alone before it')];
    const sent = await document.edition(3, 'The edition that stands');
    const alone = await document.alone(1, 'The page alone', { mark: 0 });
    const held = await document.alone(2, 'The page alone', { maskedOff: ['person'] });
    const [last, mine] = await claimed(s, [stageJob(held, 1), stageJob(sent[0]!, 1), stageJob(alone, 1), ...older.map((one) => stageJob(one, 1)), stageJob(before[0]!, 2)]);
    assert.deepEqual(await stageOf(w, last!), { kind: 'committed', written: 3, pagesRefused: 1 });
    assert.deepEqual(await readOf(sent[0]!), { version: held.version, pages: of('The edition that stands', 1, 2, 3) }, 'page four, which it does not list, gone with the edition before');
    assert.deepEqual(await jobOf(held.jobId), { state: 'refused', outcome: { reason: 'masked_under_a_weaker_profile' }, reserved: false });
    const ends = await Promise.all([...older, sent[1]!].map(async ({ jobId }) => (await jobOf(jobId)).outcome));
    const superseded = { written: 0, unchanged: 'older_version' };
    assert.deepEqual(ends, [superseded, superseded, { written: 1 }], 'the older pages alone superseded by the edition, one that it does not list too');
    assert.deepEqual(await stageOf(w, mine!), { kind: 'left' });
});

// @lesson -- red with the key of a page that another has taken the place of held to nothing at the commit (compose, `holding`): the edition it refuses is written all
// the same, but for that page; and with a page refused already asked of again there: the stage reads again until its bound, and its attempt fails.
test('@lesson an edition, one page of which was sent again alone and is of a key that has ended, its own stage not run: it is refused by the stage of the page alone, whole, or, closed short, that page', WAITS, async () => {
    const kept = [...of('The page alone', 1), ...of('The edition before', 2, 3, 4, 5)];
    for (const { say, had, pagesRefused, pages } of [
        { say: 'sent whole', had: 3, pagesRefused: 3, pages: kept },
        { say: 'closed short, none of it left', had: 1, pagesRefused: 1, pages: kept },
        { say: 'closed short, another page of it standing', had: 2, pagesRefused: 1, pages: [...of('The page alone', 1), ...of('The edition refused', 2), ...of('The edition before', 3)] },
    ]) {
        const w = await stageWorld(s);
        const key = await stageKey(s, w), faulty = await anotherKey(w, key);
        const document = sends(w, key);
        const before = await document.edition(5, 'The edition before');
        const [first] = await claimed(s, [stageJob(before[0]!, 1)]);
        assert.equal((await stageOf(w, first!)).kind, 'committed', 'the control: the edition before committed');
        const sent = await document.edition(3, 'The edition refused', { 1: { key: faulty } }, {}, had);
        const alone = await document.alone(1, 'The page alone', {}, had < 3 ? sent.id : undefined);
        await keyRevoked(s, faulty);
        const [job] = await claimed(s, [stageJob(alone, 1), ...(had < 3 ? [] : [stageJob(sent[0]!, 1)]), stageJob(before[0]!, 2)]);
        assert.deepEqual(await stageOf(w, job!), { kind: 'committed', written: pages.length, pagesRefused }, say);
        assert.deepEqual((await readOf(alone)).pages, pages, say);
        const ends = await Promise.all(sent.map(async ({ jobId }) => (await jobOf(jobId)).outcome as { reason?: string }));
        assert.deepEqual(ends.map(({ reason }) => reason), sent.map((_, i) => (i < pagesRefused ? 'credential_revoked' : undefined)), say);
    }
});

// @lesson -- red with a writer refused at the commit counted among the stage's restarts (stageOne.ts, runStageOne, `refusedWriters`): of as many editions as those, each refused by a key
// of its own, the last ends the attempt, and the page alone, which stands, fails at each.
test('@lesson a page sent alone after as many editions as a stage has restarts, a page of each by a key that has ended: each is refused, and the page alone is written', WAITS, async () => {
    const w = await stageWorld(s), key = await stageKey(s, w), document = sends(w, key);
    const ended: StageKey[] = [], sent: Received[] = [];
    for (let n = 0; n < STAGE_RESTARTS; n += 1) {
        ended.push(await anotherKey(w, key));
        sent.push(...await document.edition(2, `The edition ${n}`, { 2: { key: ended[n]! } }));
    }
    const alone = await document.alone(3, 'The page alone');
    for (const one of ended) await keyRevoked(s, one);
    const [job] = await claimed(s, [stageJob(alone, 1), ...sent.filter((_, i) => i % 2 === 0).map((page) => stageJob(page, 1))]);
    assert.deepEqual(await stageOf(w, job!), { kind: 'committed', written: 1, pagesRefused: 2 * STAGE_RESTARTS });
    assert.deepEqual((await readOf(alone)).pages, of('The page alone', 3));
    const ends = await Promise.all(sent.map(async ({ jobId }) => (await jobOf(jobId)).outcome as { reason?: string }));
    assert.deepEqual(ends.map(({ reason }) => reason), sent.map(() => 'credential_revoked'));
});

// @lesson -- red with a page of an edition whose own first stage is still to come ended by a later version's refusal (stageOne.ts, withItsRefusal): the edition, which
// stands, loses its pages to a page alone whose publication is refused, and its own stage has nothing to write.
test('@lesson a page sent alone refused for its publication leaves the edition before it, still held, to its own first stage', WAITS, async () => {
    const w = await stageWorld(s);
    const document = sends(w);
    const sent = await document.edition(2, 'The edition that stands');
    const alone = await document.alone(1, 'The page alone', { publish: true });
    const [mine, last] = await claimed(s, [stageJob(sent[0]!, 1), stageJob(alone, 1)]);
    assert.deepEqual(await stageOf(w, last!), { kind: 'refused', outcome: { reason: 'publication_changed' } });
    assert.deepEqual([(await jobOf(alone.jobId)).state, (await jobOf(sent[0]!.jobId)).state, (await jobOf(sent[1]!.jobId)).state], ['refused', 'held', 'held']);
    assert.deepEqual(await stageOf(w, mine!), { kind: 'committed', written: 2 });
    assert.deepEqual(await readOf(alone), { version: 1, pages: of('The edition that stands', 1, 2) });
});

// @lesson -- red with the editions read the oldest first, or those a reader already has read again (documentStages.ts, readStageOneSource): the pages of two editions stand
// together, the older one's where the newer lists none.
test('@lesson two editions held, and a page sent alone after them, its stage first: the newest that stands is written whole with that page, and nothing of the other', WAITS, async () => {
    for (const newest of [true, false]) {
        const w = await stageWorld(s);
        const document = sends(w);
        const before = await document.edition(5, 'The edition before');
        const [first] = await claimed(s, [stageJob(before[0]!, 1)]);
        assert.equal((await stageOf(w, first!)).kind, 'committed', 'the control: the edition before committed');
        const older = await document.edition(4, 'The older edition');
        const newer = await document.edition(3, 'The newer edition', newest ? {} : { 2: { content: `TEST ${HER} signed.` } });
        if (!newest) await vetoed(w);
        const alone = await document.alone(1, 'The page alone');
        const read = await readStageOneSource(s.db, { projectId: w.projectId, clusterId: w.clusterId, documentId: alone.documentId, version: alone.version });
        assert.deepEqual(read!.editions, [{ version: 2, pages: '1-4', staged: true }, { version: 3, pages: '1-3', staged: true }], 'none that a reader has');
        const [last] = await claimed(s, [stageJob(alone, 1), stageJob(newer[0]!, 1), stageJob(older[0]!, 1), stageJob(before[0]!, 2)]);
        assert.deepEqual(await stageOf(w, last!), newest ? { kind: 'committed', written: 3 } : { kind: 'committed', written: 4, pagesRefused: 3 });
        assert.deepEqual((await readOf(alone)).pages, [...of('The page alone', 1), ...(newest ? of('The newer edition', 2, 3) : of('The older edition', 2, 3, 4))]);
    }
});

// @lesson -- red with an edition a page sent alone closed held to every page of its list (compose, `staged`): what it had is refused for the pages never sent; and with
// its list held where none of its pages stands, or not held where one does, over a page sent alone before it as over the edition a reader has.
test('@lesson an edition closed short by a page sent alone is written with what it had, each page refused by itself; where none of it stands, its list takes nothing away', WAITS, async () => {
    for (const stands of [true, false]) {
        const w = await stageWorld(s);
        await profileSet(w, ['person']);
        const document = sends(w);
        const before = await document.edition(5, 'The edition before');
        const [first] = await claimed(s, [stageJob(before[0]!, 1)]);
        assert.equal((await stageOf(w, first!)).kind, 'committed', 'the control: the edition before committed');
        const older = await document.alone(5, 'A page alone before it');
        const short = await document.edition(4, 'The edition short', { 1: stands ? {} : { maskedOff: ['person'] }, 2: { maskedOff: ['person'] } }, {}, 2);
        await profileSet(w, []);
        const closing = await document.alone(6, 'The page alone', {}, short.id);
        const [job] = await claimed(s, [stageJob(closing, 1), stageJob(older, 1), stageJob(before[0]!, 2)]);
        assert.deepEqual(await stageOf(w, job!), stands ? { kind: 'committed', written: 5, pagesRefused: 1 } : { kind: 'committed', written: 6, pagesRefused: 2 });
        assert.deepEqual((await readOf(closing)).pages, [
            ...(stands ? [...of('The edition short', 1), ...of('The edition before', 2, 3, 4)] : [...of('The edition before', 1, 2, 3, 4), ...of('A page alone before it', 5)]), ...of('The page alone', 6),
        ], stands ? 'page five, outside its list, gone' : 'the edition before, and the page sent alone since');
        assert.deepEqual((await jobOf(short[1]!.jobId)).outcome, { reason: 'masked_under_a_weaker_profile' });
    }
});

// @lesson -- red with the version's set read off the edition's list and the pages held since (compose, `fell`), always or where an edition older than that one fell, whole or closed
// short: a page refused at its receipt is held by nothing, and what a reader has of it goes with the pages past the list.
test('@lesson a page sent alone and refused at its receipt, after an edition it closes short: the page stays as a reader has it, as where its stage refuses it', WAITS, async () => {
    for (const [refused, older] of [['at its receipt', null], ['by its stage', null], ['at its receipt', 'refused whole'], ['at its receipt', 'closed short, none of it standing']] as const) {
        const w = await stageWorld(s);
        const key = await stageKey(s, w), faulty = await anotherKey(w, key);
        const document = sends(w, key);
        const before = await document.edition(6, 'The edition before');
        const [first] = await claimed(s, [stageJob(before[0]!, 1)]);
        assert.equal((await stageOf(w, first!)).kind, 'committed', 'the control: the edition before committed');
        await erase(w, NOBODY);
        await profileSet(w, ['person']);
        // What its stage reads by itself, as no key's end is: the commit asks of the writers that it takes alone.
        const weaker = { maskedOff: ['person'] };
        const fallen = older === null ? null : await document.edition(4, 'The edition fallen', { 1: weaker }, {}, older === 'refused whole' ? 4 : 1);
        const closer = older === 'closed short, none of it standing' ? await document.alone(1, 'The page that closes it', weaker, fallen!.id) : fallen?.[0];
        const short = await document.edition(3, 'The edition short', {}, {}, 2);
        const closing = await document.alone(5, 'The page alone', refused === 'at its receipt' ? { mark: 0 } : { key: faulty }, short.id);
        await keyRevoked(s, faulty);
        await profileSet(w, []);
        const [job] = await claimed(s, [stageJob(closing, 1), ...(closer === undefined ? [] : [stageJob(closer, 1)]), stageJob(before[0]!, 2)]);
        const gone = older === 'refused whole' ? 4 : refused === 'by its stage' ? 1 : 0, say = `refused ${refused}, an older edition ${older ?? 'never sent'}`;
        assert.deepEqual(await stageOf(w, job!), { kind: 'committed', written: 4, ...(gone === 0 ? {} : { pagesRefused: gone }) }, say);
        assert.deepEqual((await readOf(closing)).pages, [...of('The edition short', 1, 2), ...of('The edition before', 3, 5)], `page five as it was, four and six past the list: ${say}`);
    }
});

// @lesson -- red with the list of an edition that fell still read, as the receipts after it hold it (compose, `fell`, `set`): pages four to six go by a list of three; and with a page
// sent alone past both lists left out of the version (`since`).
test('@lesson an edition of fewer pages that does not stand, sent after one closed short that does: its list takes no page away, of that one or of the one before, and each page sent alone is there', WAITS, async () => {
    for (const fallen of ['refused whole', 'closed short, none of it standing']) {
        const w = await stageWorld(s);
        const key = await stageKey(s, w), faulty = await anotherKey(w, key);
        const document = sends(w, key), whole = fallen === 'refused whole';
        const before = await document.edition(6, 'The edition before');
        const [first] = await claimed(s, [stageJob(before[0]!, 1)]);
        assert.equal((await stageOf(w, first!)).kind, 'committed', 'the control: the edition before committed');
        const short = await document.edition(6, 'The edition short', {}, {}, 4);
        const second = await document.alone(2, 'A page alone', {}, short.id);
        const fewer = await document.edition(3, 'The edition fallen', { 1: { key: faulty } }, {}, whole ? 3 : 1);
        const last = await document.alone(8, 'The last page alone', {}, whole ? undefined : fewer.id);
        await keyRevoked(s, faulty);
        const [job] = await claimed(s, [stageJob(last, 1), stageJob(second, 1), ...(whole ? [stageJob(fewer[0]!, 1)] : []), stageJob(before[0]!, 2)]);
        assert.deepEqual(await stageOf(w, job!), { kind: 'committed', written: 7, pagesRefused: whole ? 3 : 1 }, fallen);
        // Page one is that of the edition closed short, whichever way the edition after it fell: a page refused takes nothing from the write before it.
        assert.deepEqual((await readOf(last)).pages, [...of('The edition short', 1), ...of('A page alone', 2), ...of('The edition short', 3, 4), ...of('The edition before', 5, 6),
            ...of('The last page alone', 8)], fallen);
    }
});

// @lesson -- red with a page sent alone refused with the pages sent beside it (compose): nothing of the document changes for the pages that stand.
test('@lesson pages sent alone are refused alone: the others are written, and the page that does not stand stays as a reader has it', WAITS, async () => {
    const w = await stageWorld(s);
    const document = sends(w);
    const before = await document.edition(3, 'The edition before');
    const [first] = await claimed(s, [stageJob(before[0]!, 1)]);
    assert.equal((await stageOf(w, first!)).kind, 'committed', 'the control: the edition before committed');
    const two = await document.alone(2, 'The page alone');
    await erase(w, NOBODY);
    const [one, three] = [await document.alone(1, 'The page alone'), await document.alone(3, 'The page alone', { mark: await markOf(s, w) })];
    const [last] = await claimed(s, [stageJob(three, 1), stageJob(one, 1), stageJob(two, 1), stageJob(before[0]!, 2)]);
    assert.deepEqual(await stageOf(w, last!), { kind: 'committed', written: 3, pagesRefused: 1 });
    assert.deepEqual((await readOf(three)).pages, [...of('The page alone', 1), ...of('The edition before', 2), ...of('The page alone', 3)]);
    assert.deepEqual((await jobOf(two.jobId)).outcome, { reason: 'masked_before_an_erasure' });
});

/** What a page's job says was done of it: its state and its outcome. */
async function endOf({ jobId }: Received) {
    const { state, outcome } = await jobOf(jobId);
    return { state, outcome };
}
/** Every order of `n` stages, by their places. */
const ordersOf = (n: number): number[][] => (n === 0 ? [[]]
    : ordersOf(n - 1).flatMap((order) => Array.from({ length: n }, (_, place) => [...order.slice(0, place), n - 1, ...order.slice(place)])));

// A page sent alone, with text or empty, and sent again alone, the second not standing, and another page sent alone after them: whichever stage runs first, the older write is the page's,
// for a write refused takes nothing from the one before it. An erasure refuses both, masked before it: there the page is as it was. @lesson -- red with the writes under a page's refused
// newest one left unread (stageOne.ts, compose, the loop over a page's writes) where the other page's stage runs first: the older ends older_version, and what a reader had stays, or it is
// not said refused.
for (const { what, reason, paths, write, then } of FAULTS.filter(({ at, what }) => at === undefined || what.startsWith('an erasure of another person'))) {
    const stands = reason !== 'masked_before_an_erasure', read = stands ? 'the older write is the page\'s, empty or not' : 'the page stays as a reader has it';
    test(`@lesson a page sent alone twice, the newer not standing, ${what}, then another page: in every order of their stages ${read}, and each page's job says so`, WAITS, async () => {
        for (const empty of [false, true]) for (const order of ordersOf(3)) {
            const say = `the older write ${empty ? 'empty' : 'with text'}, the stages in the order ${order.map((i) => i + 1).join(', ')}`;
            const w = await stageWorld(s);
            await profileSet(w, ['person']);
            const key = await stageKey(s, w), faulty = await anotherKey(w, key), world = { w, key, faulty };
            const document = sends(w, key);
            const before = await document.edition(3, 'The edition before');
            const [earlier] = await claimed(s, [stageJob(before[0]!, 1)]);
            assert.equal((await stageOf(w, earlier!)).kind, 'committed', 'the control: the edition before committed');
            const older = await document.alone(1, 'The older page', empty ? { content: '' } : {}), newer = await document.alone(1, 'The newer page', write?.(world) ?? {});
            await then!(world, newer);
            const other = await document.alone(2, 'The other page');
            const stages = await claimed(s, [stageJob(older, 1), stageJob(newer, 1), stageJob(other, 1), stageJob(before[0]!, 2)]);
            for (const i of order) await stageOf(w, stages[i]!);
            const first = !stands ? of('The edition before', 1) : empty ? [] : of('The older page', 1);
            assert.deepEqual((await readOf(other)).pages, [...first, ...of('The other page', 2), ...of('The edition before', 3)], say);
            const written = (passages: number) => ({ state: 'succeeded', outcome: { written: passages } });
            const refused = { state: 'refused', outcome: { reason, ...(paths === undefined ? {} : { paths }) } };
            assert.deepEqual([await endOf(older), await endOf(newer), await endOf(other)], [stands ? written(empty ? 0 : 1) : refused, refused, written(1)], say);
        }
    });
}

// Page one sent alone seven times, then page two, whose stage runs first: of page one the third write is refused by the profile, the fourth by a veto, and the last ones by keys that have
// ended, as many as the stage has restarts, each of which its commit alone tells. @lesson -- red with the loop over a page's writes ended at the first refused, or at the second
// (stageOne.ts, compose); with a write taken that does not stand, or the one under it; and with a writer refused at the commit counted among the restarts (runStageOne, `refusedWriters`).
test('@lesson of a page\'s writes the newest that stands is the page\'s: those above it are refused, each by its own reason, and the one under it superseded', WAITS, async () => {
    for (const over of ['the edition a reader has', 'an edition still held'] as const) for (const stands of [true, false]) {
        const say = `over ${over}, ${stands ? 'the second standing' : 'none standing'}`;
        const w = await stageWorld(s);
        await profileSet(w, ['person']);
        const key = await stageKey(s, w), document = sends(w, key), weaker = { maskedOff: ['person'] };
        const before = await document.edition(3, 'The edition before');
        const [first] = await claimed(s, [stageJob(before[0]!, 1)]);
        if (over === 'the edition a reader has') assert.equal((await stageOf(w, first!)).kind, 'committed', 'the control: the edition before committed');
        const ended: StageKey[] = [], writes: Received[] = [], good = stands ? {} : weaker;
        for (const write of [good, good, weaker, { content: `TEST ${HER} signed.` }]) writes.push(await document.alone(1, `The write ${writes.length + 1}`, write));
        for (let n = 0; n < STAGE_RESTARTS; n += 1) {
            ended.push(await anotherKey(w, key));
            writes.push(await document.alone(1, `The write ${writes.length + 1}`, { key: ended[n]! }));
        }
        const other = await document.alone(2, 'The other page');
        await vetoed(w);
        await profileSet(w, []);
        for (const one of ended) await keyRevoked(s, one);
        const queued = over === 'the edition a reader has' ? [stageJob(before[0]!, 2)] : [];
        const [last, ...olders] = await claimed(s, [stageJob(other, 1), ...writes.map((one) => stageJob(one, 1)), ...queued]);
        const embed = embedder();
        assert.deepEqual(await stageOf(w, last!, embed), { kind: 'committed', written: 3, pagesRefused: writes.length - (stands ? 2 : 0) }, say);
        assert.equal(embed.asked.flat().length, new Set(embed.asked.flat()).size, `no vector asked again: ${say}`);
        const pages = [...of(stands ? 'The write 2' : 'The edition before', 1), ...of('The other page', 2), ...of('The edition before', 3)];
        assert.deepEqual(await readOf(other), { version: other.version, pages }, say);
        const refused = (reason: string) => ({ state: 'refused', outcome: { reason } }), fell = refused('masked_under_a_weaker_profile');
        assert.deepEqual(await Promise.all(writes.map(endOf)), [
            ...(stands ? [{ state: 'succeeded', outcome: { written: 0, unchanged: 'older_version' } }, { state: 'succeeded', outcome: { written: 1 } }] : [fell, fell]),
            fell, refused('masked_before_a_veto'), ...ended.map(() => refused('credential_revoked')),
        ], say);
        // Their own stages find the row past them: nothing of theirs is written over it.
        for (const older of olders.slice(0, 4)) assert.deepEqual(await stageOf(w, older), { kind: 'left' }, say);
    }
});

// @lesson -- red with what the version is written for read off each page's newest write alone (stageOne.ts, compose, `holding`): where the page that closes the edition short is one of its
// own and does not stand, and nothing else does, the edition's page, which has no stage of its own, is refused with it; and with a page's writes under its refused newest one left unread.
test('@lesson an edition closed short by a page sent alone that does not stand, one of its own pages: the edition\'s is written, by the stage of the page alone', WAITS, async () => {
    for (const how of ['its key revoked', 'a category masked again since its masking'] as const) for (const had of [1, 2]) {
        const w = await stageWorld(s);
        await profileSet(w, ['person']);
        const key = await stageKey(s, w), faulty = await anotherKey(w, key), document = sends(w, key), say = `${how}, ${had} of its pages received`;
        const before = await document.edition(4, 'The edition before');
        const [first] = await claimed(s, [stageJob(before[0]!, 1)]);
        assert.equal((await stageOf(w, first!)).kind, 'committed', 'the control: the edition before committed');
        const short = await document.edition(3, 'The edition short', {}, {}, had);
        const closing = await document.alone(1, 'The page alone', how === 'its key revoked' ? { key: faulty } : { maskedOff: ['person'] }, short.id);
        if (how === 'its key revoked') await keyRevoked(s, faulty);
        else await profileSet(w, []);
        const [job] = await claimed(s, [stageJob(closing, 1), stageJob(before[0]!, 2)]);
        assert.deepEqual(await stageOf(w, job!), { kind: 'committed', written: 3, pagesRefused: 1 }, say);
        const pages = [...of('The edition short', 1), ...of(had === 1 ? 'The edition before' : 'The edition short', 2), ...of('The edition before', 3)];
        assert.deepEqual(await readOf(closing), { version: closing.version, pages }, say);
        assert.deepEqual((await endOf(closing)).outcome, { reason: how === 'its key revoked' ? 'credential_revoked' : 'masked_under_a_weaker_profile' }, say);
        assert.deepEqual(await Promise.all(short.map(endOf)), short.map(() => ({ state: 'succeeded', outcome: { written: 1 } })), say);
    }
});
