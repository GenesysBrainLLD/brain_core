// The step of a person's identities (identityClasses.ts, eraseIdentities) against the writers of her rows, each on a connection of its own,
// one waiting while the other commits: held open after it moved the project's erasure mark, the route's claim of a page naming her, a
// first stage's transition and an administrator's link each wait for it, then find her gone -- the claim, masked under the mark before,
// claims nothing; the stage moves no row and refuses its page; the link answers identity_not_found --; and a writer of the classes that
// holds the mark first is waited for by the erasure, which then finds what it wrote. Every id is invented; needs a server.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { ClassesRefused, eraseIdentities, writeClasses } from './identityClasses.ts';
import { markThenLock } from './identityGenerations.ts';
import { apiKeyWorld } from './testing/apiKeyWorld.ts';
import { askedOnce, sessionProof } from './testing/classesWorld.ts';
import { commitmentOf } from './testing/maskedJob.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { AT, claimed, embedder, firstPorts, lockWaits, markOf, receive, stageJob, stageWorld, type StageWorld } from './testing/stageWorld.ts';
import { classesDouble } from '../masker/testing/classesDouble.ts';

/** The masker's computation of the classes, as its double computes it on no state. */
const CLASSES = classesDouble();
/** What an erasure of the stores rewrote, for the archives' rows: none, as no step wrote any. */
const NO_SOURCES = { passages: [], writes: [] };

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const id = (c: string) => c.repeat(16 / c.length);
const [HER, BO, CARL] = [id('a1'), id('b2'), id('c4')];
const person = (of: string) => `[PERSON_${of}]`;

/** A gate a lesson opens, opened too when the lesson is aborted. */
function barrier(t: TestContext) {
    let open!: () => void;
    const opened = new Promise<void>((resolve) => { open = resolve; });
    t.signal.addEventListener('abort', () => open(), { once: true });
    return { opened, open };
}

/** Her identity of the world's project, as a claim leaves it, and no row of the stores holding her. */
const herIdentity = (w: StageWorld) => s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment)
    VALUES (${w.projectId}, ${HER}, 'name', 'PERSON', ${commitmentOf(HER)})`;

/** The step of her identities held open once it has done all it does but commit, the mark moved and held, until `release`. */
async function heldErasure(t: TestContext, w: StageWorld) {
    const reached = barrier(t);
    const gate = barrier(t);
    const done = eraseIdentities(s.db, CLASSES, { projectId: w.projectId, tags: [person(HER)], erasureKeys: [], pieceKeys: [] }, [HER], NO_SOURCES, { keep: async () => {
        reached.open();
        await gate.opened;
    } });
    done.catch(() => {});
    await Promise.race([reached.opened, done.then(() => { throw new Error('the step committed before it was held'); })]);
    return { done, release: () => gate.open() };
}

test('the route\'s claim of a page naming her waits for the step of her identities, then claims nothing: it was masked under the mark before', { timeout: 30_000 }, async (t) => {
    const w = await stageWorld(s);
    await herIdentity(w);
    const mark = await markOf(s, w);
    const held = await heldErasure(t, w);
    const claim = receive(s, w, { content: `TEST A page that names ${person(HER)}.`, mark });
    await lockWaits(t, s, 1, 'the claim on the mark the step holds', claim);
    held.release();
    await held.done;
    const written = await claim;
    const [job] = await s.sql<{ state: string; erasure_mark: string; kept: boolean }[]>`SELECT state, erasure_mark, request IS NOT NULL OR sealed IS NOT NULL AS kept
        FROM core.ingest_jobs WHERE job_id = ${written.jobId}`;
    assert.deepEqual([job!.state, Number(job!.erasure_mark), job!.kept], ['refused', mark, false], 'refused under the mark it was masked under, nothing it carried kept');
    assert.equal((await s.sql`SELECT entity_id FROM core.entity_identity WHERE project_id = ${w.projectId} AND entity_id = ${HER}`).length, 0, 'her identity is not claimed again');
});

test('a first stage\'s transition waits for the step of her identities, then moves no row and refuses its page, masked under the mark before', { timeout: 30_000 }, async (t) => {
    const w = await stageWorld(s);
    await herIdentity(w);
    const written = await receive(s, w, { content: `TEST ${person(BO)} met ${person(CARL)}.` });
    const [one] = await claimed(s, [stageJob(written, 1)]);
    const held = await heldErasure(t, w);
    const stage = runStageOne(firstPorts(w, s.db, embedder()), one!);
    await lockWaits(t, s, 1, 'the transition on the mark the step holds', stage);
    held.release();
    await held.done;
    assert.equal((await stage).kind, 'refused');
    assert.equal((await s.sql`SELECT 1 FROM core.passages WHERE project_id = ${w.projectId}`).length, 0, 'no row of the stage written');
    const [page] = await s.sql<{ state: string; outcome: { reason?: string } }[]>`SELECT state, outcome FROM core.ingest_jobs WHERE job_id = ${written.jobId}`;
    assert.deepEqual([page!.state, page!.outcome.reason], ['refused', 'masked_before_an_erasure']);
});

test('an administrator\'s link of her waits for the step of her identities, then reads its inputs after it: identity_not_found', { timeout: 30_000 }, async (t) => {
    const w = await stageWorld(s);
    const admin = `TEST-admin-${w.projectId}`;
    await apiKeyWorld(s).admin(w.projectId, admin, w.owner);
    await herIdentity(w);
    await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${w.projectId}, ${BO}, 'name', 'PERSON', ${BO.repeat(4)})`;
    const proof = await sessionProof(s, admin, 'admin', AT.getTime());
    const held = await heldErasure(t, w);
    const link = writeClasses(s.db, CLASSES, proof, w.projectId, { kind: 'link', pair: [HER, BO], type: null }, askedOnce(), AT.getTime() + 2_000);
    link.catch(() => {});
    await lockWaits(t, s, 1, 'the link on the mark the step holds', link);
    held.release();
    await held.done;
    await assert.rejects(link, (e: unknown) => e instanceof ClassesRefused && e.code === 'identity_not_found');
    assert.equal((await s.sql`SELECT 1 FROM core.identity_links WHERE project_id = ${w.projectId}`).length, 0, 'no link written');
});

test('a writer of the classes that holds the mark first is waited for by the step of her identities, which then erases what it found', { timeout: 30_000 }, async (t) => {
    const w = await stageWorld(s);
    await herIdentity(w);
    const reached = barrier(t);
    const gate = barrier(t);
    const writer = s.db.transaction(async (tx) => {
        await tx.execute(markThenLock(w.projectId));
        reached.open();
        await gate.opened;
    });
    await reached.opened;
    let recorded = false;
    const step = eraseIdentities(s.db, CLASSES, { projectId: w.projectId, tags: [person(HER)], erasureKeys: [], pieceKeys: [] }, [HER], NO_SOURCES, { keep: async () => { recorded = true; } });
    await lockWaits(t, s, 1, 'the step on the mark the writer holds', step);
    assert.equal(recorded, false, 'nothing of the step written while the writer holds the mark');
    gate.open();
    await writer;
    assert.equal((await step).identities, 1);
    assert.equal(recorded, true);
});
