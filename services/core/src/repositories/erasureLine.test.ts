// The erasures' line (sealedIngestFacts.ts, erasureLine): an erasure waits for the worker's writers that are already committing and for none
// that comes after it, where the mark's row alone, held FOR SHARE, is shared past the move that waits, so that stages overlapping without a
// pause would hold an erasure to its statement's bound again and again. Each lesson holds a stage at its COMMIT, lets an erasure come, then
// another writer -- a later stage of her document, a slice of the identity step kept or published --, and sees it wait behind the erasure,
// which ends while it waits; the writer then finds the mark moved and writes nothing she was in. A keeping of names takes the line as an erasure
// does. A page a request sends takes no place in the line. Waits are provoked and read where the server says them; every id is invented. Needs a server.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { sql } from 'drizzle-orm';
import { REDACTED } from '../../../../packages/gbtag/src/index.ts';
import type { ErasureKeepAnswer, IdentityStepAnswer } from '../../../../packages/masker-wire/src/index.ts';
import { BRIEF_CALLER } from '../ingest/document/brief.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { runStageTwo } from '../ingest/document/stageTwo.ts';
import { classesDouble } from '../masker/testing/classesDouble.ts';
import { keptBy, keptRow, type KeepAsked } from '../masker/testing/untold.ts';
import { INGEST_QUEUE_BATCH } from '../worker/ingestWorker.ts';
import { DELETION_KEPT_MS, purgeSpaceStep } from './deletions.ts';
import { checkKept, type KeepNames } from './erasureMaterial.ts';
import { eraseIdentities } from './identityClasses.ts';
import { claimIdentityStep, readStepInputs, writeSlice } from './identitySteps.ts';
import { erasureMarkHeld } from './sealedIngestFacts.ts';
import { erasePerson, type ClearFormsRewrite } from './storeErasure.ts';
import { blobUnder, commitmentOf } from './testing/maskedJob.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import {
    AT, WAITS, claimed, embedder, firstPorts, laterDoubles, laterPorts, lockWaits, markTaken, reachedBy, receive, relayed, stageJob, stageKey, stageWorld, throughStages,
    type StageWorld,
} from './testing/stageWorld.ts';
import { askStep } from './testing/stepAsk.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const HER_ID = 'a1'.repeat(8);
const HER = `[PERSON_${HER_ID}]`;
const HIM = `[PERSON_${'b2'.repeat(8)}]`;
const noMasker: ClearFormsRewrite = async () => { throw new Error('the masker is asked nothing: she is erased by her tag'); };

/** A first stage of a document that does not name her, at its COMMIT, held there until `release`: in the line, the mark held; its names in clear `erasureKeys`. */
async function committing(t: TestContext, w: StageWorld, erasureKeys: readonly string[] = []) {
    const written = await receive(s, w, { content: `TEST ${HIM} filed the note.`, erasureKeys });
    const [job] = await claimed(s, [stageJob(written, 1)]);
    const { relay, db } = await relayed(t, s, { holdingText: 'commit\0' });
    relay.hold(true);
    const held = relay.nextHeld();
    const stage = runStageOne(firstPorts(w, db, embedder()), job!);
    stage.catch(() => {});
    await reachedBy(held, stage, 'the first stage\'s COMMIT, held at the relay');
    return { stage, release: () => { relay.hold(false); relay.release(); } };
}

/** A writer of the worker's already in line, the mark held as a stage or a slice holds it, until `release`: no other row held, so that a slice waits on none. */
async function inLine(t: TestContext, w: StageWorld) {
    let [reached, release] = [() => {}, () => {}];
    const held = new Promise<void>((resolve) => { reached = resolve; });
    const released = new Promise<void>((resolve) => { release = resolve; });
    t.after(() => release());
    const done = s.db.transaction(async (tx) => {
        await tx.execute(sql`SELECT ${erasureMarkHeld(w.projectId, 'line')} AS mark`);
        reached();
        await released;
    });
    await held;
    return { done, release };
}

/** What a writer that came after an erasure did while it waits in line: `waits`, two backends waiting on a lock; or `went past`, its COMMIT reached or its work ended. */
const comesAfter = (t: TestContext, writer: Promise<unknown>, past: Promise<unknown> = writer): Promise<'waits' | 'went past'> => Promise.race([
    lockWaits(t, s, 2, 'the writer that came after the erasure', writer).then(() => 'waits' as const, () => 'went past' as const),
    past.then(() => 'went past' as const, () => 'went past' as const),
]);

// @lesson -- red with the erasure's move of the mark out of the line (storeErasure.ts, erasePersonRows), and with a stage's hold of the mark
// out of it (documentStages.ts, #markHeld): the later stage reached its COMMIT past the erasure that waited, which then waited for it too.
test('an erasure waits for the stage already committing and not for one that comes after it: it ends while the later stage waits, which then reads the erased text again and commits nothing of her', WAITS, async (t) => {
    const w = await stageWorld(s);
    const hers = await receive(s, w, { content: `TEST ${HER} and ${HIM} signed the note.` });
    const doubles = laterDoubles([HER, HIM]);
    const two = await throughStages(s, w, hers, 2, doubles);
    const first = await committing(t, w);
    const erasure = erasePerson(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, noMasker);
    erasure.catch(() => {});
    await lockWaits(t, s, 1, 'the erasure, behind the stage already committing', erasure);
    const later = await relayed(t, s, { holdingText: 'commit\0' });
    later.relay.hold(true);
    const past = later.relay.nextHeld();
    const stage = runStageTwo(laterPorts(w, later.db, doubles), two);
    stage.catch(() => {});
    assert.equal(await comesAfter(t, stage, past), 'waits', 'the stage that came after the erasure');
    first.release();
    assert.deepEqual(await first.stage, { kind: 'committed', written: 1 }, 'the stage already committing, waited for');
    assert.equal((await erasure).rewritten.passages, 1, 'the erasure, ended before the later stage\'s COMMIT, held still');
    later.relay.hold(false);
    later.relay.release();
    assert.equal((await stage).kind, 'committed');
    assert.equal(doubles.model.callsOf(BRIEF_CALLER), 2, 'the later stage\'s brief generated again, of the text the erasure left');
    const [row] = await s.sql<{ brief: string; text: string }[]>`SELECT d.brief::text AS brief, p.text FROM core.documents d JOIN core.passages p USING (project_id, document_id)
        WHERE d.project_id = ${w.projectId} AND d.document_id = ${hers.documentId}`;
    assert.deepEqual([row!.text, row!.brief.includes(HER), row!.brief.includes(HIM)], [`TEST ${REDACTED} and ${HIM} signed the note.`, false, true]);
});

// @lesson -- red with the writers' place in the line a whole one (sealedIngestFacts.ts, erasureMarkHeld): a stage waited for every other of
// its project; and with one line for every project: the erasure of another project waited for this one's writers.
test('while a writer holds its place in the line, a stage of the project commits and an erasure of another project ends: the writers share a line, and each project has its own', WAITS, async (t) => {
    const [w, other] = [await stageWorld(s), await stageWorld(s)];
    const first = await inLine(t, w);
    const written = await receive(s, w, { content: `TEST ${HIM} signed another note.` });
    const [job] = await claimed(s, [stageJob(written, 1)]);
    const stage = runStageOne(firstPorts(w, s.db, embedder()), job!);
    const erasure = erasePerson(s.db, { projectId: other.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, noMasker);
    for (const [what, work] of [['the stage', stage], ['the erasure of another project', erasure]] as const) {
        const waited = lockWaits(t, s, 1, what, work).then(() => 'waits', () => 'ended');
        assert.equal(await Promise.race([waited, work.then(() => 'ended')]), 'ended', what);
    }
    assert.deepEqual(await stage, { kind: 'committed', written: 1 });
    first.release();
    await first.done;
});

/** A name a page leaves in clear, its key on the page's rows, and another name's key. */
const NAME_ID = 'c4'.repeat(8);
/** A name kept that no text holds. */
const GONE_ID = 'e6'.repeat(8);
const [NAME_KEY, OTHER_KEY] = [`ek1_${'c4'.repeat(32)}`, `ek1_${'d5'.repeat(32)}`];

/** The kept name `NAME_ID` of `w` and what keeps it, `keeping`: a check it is owed, or a purge of the Space that holds its last value, every purge before it ended. */
async function keepingOf(keeping: 'a purge' | 'a check', w: StageWorld): Promise<(keep: KeepNames) => Promise<unknown>> {
    await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${w.projectId}, ${NAME_ID}, 'name', 'PERSON', ${commitmentOf(NAME_ID)})`;
    if (keeping === 'a check') {
        await s.sql`INSERT INTO core.entity_canonicals (project_id, entity_id, sealed, checked) VALUES (${w.projectId}, ${NAME_ID}, ${Buffer.from(keptRow(NAME_ID), 'base64url')}, 0)`;
        await s.sql`INSERT INTO core.identity_steps AS i (project_id, available_at, deletions, kept_checked) VALUES (${w.projectId}, now(), 1, 0)
            ON CONFLICT (project_id) DO UPDATE SET deletions = 1, kept_checked = 0`;
        return (keep) => checkKept(s.db, keep, { projectId: w.projectId, deletions: '1', attempts: 0 });
    }
    // Its last value in a Space marked deleted, past the time the worker keeps one; a Space of a lesson before, marked earlier, taken first to its end.
    const due = () => Date.now() + DELETION_KEPT_MS + 1_000;
    while (await purgeSpaceStep(s.db, due(), INGEST_QUEUE_BATCH, keptBy(() => ({ identities: [] }))) !== null);
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name, deleted_at) VALUES (${w.projectId}, 'gone', 'TEST Gone', now())`;
    await s.sql`INSERT INTO core.entity_values (project_id, cluster_id, entity_id, ciphertext) VALUES (${w.projectId}, 'gone', ${NAME_ID}, ${Buffer.from(blobUnder(0))})`;
    return (keep) => purgeSpaceStep(s.db, due(), INGEST_QUEUE_BATCH, keep);
}

/** A page of another name in clear in `w`, its first stage done: a keeping that reads the keys without waiting asks the masker before its last lot. */
async function another(w: StageWorld): Promise<void> {
    const before = await receive(s, w, { content: `TEST ${HIM} filed the first note.`, erasureKeys: [OTHER_KEY] });
    const [one] = await claimed(s, [stageJob(before, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, embedder()), one!)).kind, 'committed');
    await s.sql`DELETE FROM core.ingest_jobs WHERE state = 'queued'`;
}

/** The masker's keeping's decision, once an operation's parts are handed: a name kept where a key its parts carried is its key, as it came. */
const keptByKey = (request: KeepAsked): ErasureKeepAnswer => {
    const handed = new Set(request.keys);
    return { identities: request.identities.flatMap((i) => (handed.has(NAME_KEY) ? [{ id: i.id, sealed: 'kept' in i ? i.kept : keptRow(i.id) }] : [])) };
};

// @lesson -- red with a keeping of names that reads the keys of the project's texts out of the erasures' line and before the project's mark (erasureMaterial.ts,
// keptHeld): a stage that commits while the lots are read moves a key of the name from its page's request, read last, to its passages, read first, and the
// name goes as one no text holds; and red with its place in the line a shared one (sealedIngestFacts.ts, erasureMarkHeld): a writer that came after went past it.
test('a purge of the names a project keeps waits in the line for a stage already committing, reads the key of a name its commit writes and keeps the name; a writer that comes after waits behind it', WAITS, async (t) => {
    const w = await stageWorld(s);
    await another(w);
    const run = await keepingOf('a purge', w);
    const first = await committing(t, w, [NAME_KEY]);
    const keep = keptBy(async (request) => {
        // Asked while the stage still waits at its COMMIT, which only a keeping that waits for none is: its commit comes then, after its lots.
        first.release();
        await first.stage;
        return keptByKey(request);
    });
    const kept = run(keep);
    kept.catch(() => {});
    const waited = await lockWaits(t, s, 1, 'a purge, behind the stage already committing', kept).then(() => 'waits', () => 'ended');
    // A writer of the worker's that comes after it, while it waits.
    const later = waited === 'waits' ? s.db.transaction(async (tx) => { await tx.execute(sql`SELECT ${erasureMarkHeld(w.projectId, 'line')} AS mark`); }) : null;
    later?.catch(() => {});
    const after = later === null ? 'none' : await comesAfter(t, later);
    first.release();
    assert.deepEqual(await first.stage, { kind: 'committed', written: 1 }, 'the stage already committing');
    await kept;
    await later;
    const [row] = await s.sql<Array<{ sealed: boolean }>>`SELECT sealed IS NOT NULL AS sealed FROM core.entity_canonicals WHERE project_id = ${w.projectId} AND entity_id = ${NAME_ID}`;
    assert.deepEqual([row?.sealed, waited, after], [true, 'waits', 'waits'], 'the name kept by the key the stage\'s commit wrote, the stage waited for, the writer after it waiting');
});

// @lesson -- red with a check of the names kept that lets a name go on what its reading under no hold found (erasureMaterial.ts, checkKept): it let go, with
// no writer waiting, a name no text held; and red with that reading under the mark (keptHeld): the stage already committing waited for the check, which waited for it.
test('a check of the names a project keeps reads under no hold, a stage already committing committing meanwhile, keeps the name its page keys, then holds the mark to let go the one no text holds, a writer that comes then waiting behind it', WAITS, async (t) => {
    const w = await stageWorld(s);
    await another(w);
    const run = await keepingOf('a check', w);
    // A second name kept, held by no text.
    await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${w.projectId}, ${GONE_ID}, 'name', 'PERSON', ${commitmentOf(GONE_ID)})`;
    await s.sql`INSERT INTO core.entity_canonicals (project_id, entity_id, sealed, checked) VALUES (${w.projectId}, ${GONE_ID}, ${Buffer.from(keptRow(GONE_ID), 'base64url')}, 0)`;
    const first = await committing(t, w, [NAME_KEY]);
    // Let go past a few seconds, should a reading under the mark wait for it.
    const timer = setTimeout(() => first.release(), 5_000);
    t.after(() => clearTimeout(timer));
    const held: boolean[] = [];
    let after = 'none';
    const keep = keptBy(async (request) => {
        held.push(await markTaken(s, w.projectId));
        first.release();
        await first.stage;
        if (held.at(-1) === true && after === 'none') {
            // A writer of the worker's that comes while the check holds the mark to let a name go.
            const later = s.db.transaction(async (tx) => { await tx.execute(sql`SELECT ${erasureMarkHeld(w.projectId, 'line')} AS mark`); });
            later.catch(() => {});
            after = await Promise.race([lockWaits(t, s, 1, 'a writer that comes while the check lets a name go', later).then(() => 'waits', () => 'went past'),
                later.then(() => 'went past', () => 'went past')]);
        }
        const handed = new Set(request.keys);
        return { identities: request.identities.flatMap((i) => (i.id === NAME_ID && handed.has(NAME_KEY) ? [{ id: i.id, sealed: 'kept' in i ? i.kept : keptRow(i.id) }] : [])) };
    });
    assert.deepEqual(await run(keep), { checked: 2, gone: 1 }, 'both checked, one gone');
    assert.deepEqual(await first.stage, { kind: 'committed', written: 1 }, 'the stage already committing');
    const rows = await s.sql<Array<{ entity_id: string; sealed: boolean }>>`SELECT entity_id, sealed IS NOT NULL AS sealed FROM core.entity_canonicals WHERE project_id = ${w.projectId}
        ORDER BY entity_id`;
    assert.deepEqual([rows.map((row) => [row.entity_id, row.sealed]), held, after], [[[NAME_ID, true], [GONE_ID, false]].sort(), [false, true], 'waits'],
        'the name the stage\'s page keys kept by a reading under no hold, the other let go under the mark, a writer then waiting');
});

// @lesson -- red with a check of the names kept that holds the project's mark while it reads names the texts all hold (erasureMaterial.ts, checkKept, keptHeld):
// a page sent while the masker is asked waits for the check.
test('a check of names the project\'s texts all hold holds nothing: a page sent while the masker reads its texts is written at once, and the name stamped checked', WAITS, async (t) => {
    const w = await stageWorld(s);
    const run = await keepingOf('a check', w);
    const { appId } = await stageKey(s, w);
    await s.sql`UPDATE core.apps SET name = ${`TEST The agent of ${IN_CLEAR}`} WHERE app_id = ${appId}`;
    let sent = 'not asked';
    let page: Promise<unknown> = Promise.resolve();
    const keep = keptBy(async (request) => {
        if (sent === 'not asked') {
            page = receive(s, w, { content: `TEST ${HIM} sent a page.` });
            page.catch(() => {});
            sent = await Promise.race([lockWaits(t, s, 1, 'a page sent while the masker reads the texts', page).then(() => 'waits', () => 'went past'),
                page.then(() => 'went past', () => 'went past')]);
        }
        const held = request.texts.some((text) => text.includes(IN_CLEAR));
        return { identities: request.identities.flatMap((i) => (held ? [{ id: i.id, sealed: 'kept' in i ? i.kept : keptRow(i.id) }] : [])) };
    });
    assert.deepEqual(await run(keep), { checked: 1, gone: 0 });
    await page;
    const [row] = await s.sql<Array<{ sealed: boolean; checked: string }>>`SELECT sealed IS NOT NULL AS sealed, checked::text AS checked FROM core.entity_canonicals
        WHERE project_id = ${w.projectId} AND entity_id = ${NAME_ID}`;
    assert.deepEqual([sent, row?.sealed, row?.checked], ['went past', true, '1'], 'the page written while the masker read, the name kept and checked as of the deletions');
});

/** A name in clear an administrator writes, which no key says: a keeping reads it in the texts it is handed. */
const IN_CLEAR = 'Zelvian Corvaux';

const SEALED = Buffer.alloc(93, 7).toString('base64url');
/** A slice's answer, invented: one row of each archive, its publication where the slice ends the step. */
const answerOf = (published: boolean): IdentityStepAnswer => {
    const row = (n: number) => ({ key: n.toString(16).padStart(64, '0'), sealed: SEALED });
    return {
        fingerprint: 'f'.repeat(64), keys: [row(1)], judgments: [row(2)], proposals: [row(3)], stale: { keys: [], judgments: [], proposals: [] },
        publication: published ? { links: [], state: SEALED, names: [] } : null,
        counts: { pages: 0, nodes: 0, candidates: 0, proposed: 0, pairs: 0, closure: 0, rounds: 1, passes: 0, cached: 0, modelMs: 0, pagesUnread: 0 },
    };
};

// @lesson -- red with the move of the mark of her identities' erasure out of the line (identityClasses.ts, eraseIdentities), and with a
// slice's hold of it out of it (identitySteps.ts, writeSlice), a slice kept or one that publishes: its rows written past the erasure.
for (const published of [false, true]) {
    test(`a slice of the identity step, ${published ? 'its publication' : 'kept past its budget'}, that comes after the erasure of her identities waits for it, then writes nothing it read before`, WAITS, async (t) => {
        const w = await stageWorld(s);
        await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${w.projectId}, ${HER_ID}, 'name', 'PERSON', ${commitmentOf(HER_ID)})`;
        // The project's step asked alone, its inputs read before the erasure.
        await s.sql`DELETE FROM core.identity_steps`;
        await askStep(s.db, w.projectId, AT.getTime());
        const claim = (await claimIdentityStep(s.db, AT.getTime() + 1_000, 60_000))!;
        const read = await readStepInputs(s.db, w.projectId);
        const first = await inLine(t, w);
        const erasure = eraseIdentities(s.db, classesDouble(), { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, [HER_ID], { passages: [], writes: [] }, { keep: async () => {} });
        erasure.catch(() => {});
        await lockWaits(t, s, 1, 'the erasure, behind the writer already in line', erasure);
        const slice = writeSlice(s.db, claim, read, answerOf(published), AT.getTime() + 2_000);
        slice.catch(() => {});
        assert.equal(await comesAfter(t, slice), 'waits', 'the slice that came after the erasure');
        first.release();
        await first.done;
        assert.equal((await erasure).identities, 1);
        assert.deepEqual(await slice, { outcome: 'fenced' }, 'its inputs read before the erasure: nothing of them kept');
    });
}

// @lesson -- red with the route's statement in the line (maskedIngest.ts): a page sent while an erasure waits for a stage waited with it.
test('a page a request sends while an erasure waits in line for a stage waits for neither: no request takes a place in the line', WAITS, async (t) => {
    const w = await stageWorld(s);
    const first = await committing(t, w);
    const erasure = erasePerson(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, noMasker);
    erasure.catch(() => {});
    await lockWaits(t, s, 1, 'the erasure, behind the stage already committing', erasure);
    const page = receive(s, w, { content: `TEST ${HIM} sent a page.` });
    page.catch(() => {});
    assert.equal(await comesAfter(t, page), 'went past', 'the page sent meanwhile, admitted at once');
    assert.equal((await page).version, 1);
    first.release();
    await Promise.all([first.stage, erasure]);
});
