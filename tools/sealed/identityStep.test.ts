// The identity step through the product (the core's runner, the masker's step, a judge's double that links two writings of one surname):
// a score reused only under its own key, the model asked nothing for what it judged; a document changed, the rows its old version gave
// stale and gone at the next publication; a document deleted, or a Space by the worker, a step asked by its deletion and the rows that name
// it gone at that step's publication; a name that writes a word short decided past its cap as within it; her erasure proposing the identity the step linked to
// her and erasing it once confirmed alone; and a person's erasure across a step in flight, on two connections, in both orders -- the
// slice's inputs read before the erasure and its write after it, fenced, or its write committed first --: after it nothing of hers in
// the judgments' cache, the key index, the proposals or the generation's state, each row opened with the world's root. Invented names.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { DELETION_KEPT_MS, purgeDeletedSpace } from '../../services/core/src/repositories/deletions.ts';
import type { KeepNames } from '../../services/core/src/repositories/erasureMaterial.ts';
import { RETIRED_AFTER_MS } from '../../services/core/src/repositories/identityGenerations.ts';
import { INGEST_QUEUE_BATCH } from '../../services/core/src/worker/ingestWorker.ts';
import { deadLeft, heldWereItSampled, statisticsHolding } from '../../services/core/src/repositories/testing/residue.ts';
import { reachedBy, upkeepServed } from '../../services/core/src/repositories/testing/stageWorld.ts';
import { IDENTITY_STEPS_CHANNEL } from '../../services/core/src/repositories/stepAsks.ts';
import { eraseDocument } from '../../services/core/src/repositories/storeErasure.ts';
import type { JudgePort } from '../../services/masker/src/judge/port.ts';
import { judgeDouble } from '../../services/masker/src/judge/testing/judgeDouble.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { confirmedErasure } from './testing/erasures.ts';
import { archivesOf, classesOf, heldJudge, naming } from './testing/steps.ts';
import { PROJECT, SPACE, sealedWorld, type SealedWorld } from './testing/world.ts';

const WAITS = { timeout: 120_000 };
const NAMES = ['Mara Quill', 'M. Quill', 'Bo Stone', 'B. Stone'];

/** The judge's double: two names of one surname are one entity, any other two are not; and the calls it answered. */
function surnames() {
    const surname = (text: string, n: 1 | 2) => new RegExp(`^Name ${n}: .*?(\\S+)$`, 'mu').exec(text)?.[1];
    return judgeDouble({ score: (text) => (surname(text, 1) === surname(text, 2) ? 0.9 : 0.1) });
}

async function world(t: TestContext, judge: JudgePort): Promise<SealedWorld> {
    return sealedWorld(t, { ner: nerDouble({ names: NAMES.map((surface) => ({ surface, category: 'person' as const })) }), judge });
}

test('a score is reused only under its own key: the step asked again judges nothing it judged; a document changed leaves no row of its old version', WAITS, async (t) => {
    const judge = surnames();
    const w = await world(t, judge);
    const session = await w.signIn();
    const worker = await w.worker(t);
    const page = (sourceDoc: string, version: string, text: string) => w.ingest(session, text, { provenance: { sourceDoc, pageNumber: '1', docType: 'pdf', pages: '1', version } });
    for (const [doc, text] of [['pdf_00000000000000d1', 'TEST Mara Quill signed the lease with Bo Stone.'], ['pdf_00000000000000d2', 'TEST M. Quill paid the deposit.']] as const) {
        assert.equal((await page(doc, '1'.repeat(32), text)).status, 202);
    }
    await worker.settled();
    const [mara, m] = [w.identityOfName('PERSON', 'Mara Quill'), w.identityOfName('PERSON', 'M. Quill')];
    assert.deepEqual((await classesOf(w)).filter(([e]) => e === mara || e === m).length, 1, 'her two writings in one class');
    const passes = () => judge.calls.filter((c) => c.kind !== 'identity').length;
    const asked = passes();
    await w.h.scratch.sql`UPDATE core.identity_steps SET requested = requested + 1 WHERE project_id = ${PROJECT}`;
    await worker.settled();
    assert.equal(passes(), asked, 'the step computed again, the model asked nothing');
    const before = (await archivesOf(w)).judgments.flatMap((j) => j.sources.map((s) => `${s.document}@${s.version}`));
    assert.ok(before.some((s) => s.endsWith('@1')));
    // The second document sent again as a version of its own, its text another: the rows of its first version are stale at the publication.
    assert.equal((await page('pdf_00000000000000d2', '2'.repeat(32), 'TEST M. Quill paid the rent.')).status, 202);
    await worker.settled();
    const after = await archivesOf(w);
    const [{ id: changed }] = await w.h.scratch.sql<Array<{ id: string }>>`SELECT document_id AS id FROM core.documents WHERE project_id = ${PROJECT} AND version = 2`;
    assert.deepEqual(after.judgments.flatMap((j) => j.sources).filter((s) => s.document === changed && s.version !== 2), [], 'none of its first version');
    assert.ok(after.judgments.some((j) => j.sources.some((s) => s.document === changed && s.version === 2)), 'its new version read');
    assert.deepEqual((await classesOf(w)).filter(([e]) => e === mara || e === m).length, 1, 'her class computed again');
});

/**
 * Every document of the world gone, no class and no name key of theirs in any generation once the publications before the last deletion's are due to
 * go, the clock moved by hand. @lesson -- red with a deletion's ask not kept as one (stepAsks.ts, its callers), or the runner's pass deleting
 * none (identityRunner.ts, passOnce): the generations that read them stayed for good in a project gone quiet.
 */
async function nothingOfThemKept(w: SealedWorld): Promise<void> {
    const held = async () => (await w.h.scratch.sql<Array<{ n: number }>>`SELECT ((SELECT count(*) FROM core.identity_roots WHERE project_id = ${PROJECT})
        + (SELECT count(*) FROM core.identity_names WHERE project_id = ${PROJECT}))::int AS n`)[0]!.n;
    assert.ok(await held() > 0, 'the control: a generation from before still holds them');
    await w.h.scratch.sql`UPDATE core.identity_generations SET published_at = published_at - ${RETIRED_AFTER_MS + 1_000}::pg_catalog.int8 * '1 millisecond'::pg_catalog.interval WHERE project_id = ${PROJECT}`;
    // Its runner woken as any ask wakes it: its timer stands at the instant before the clock was moved.
    await w.h.scratch.sql`SELECT pg_catalog.pg_notify(${IDENTITY_STEPS_CHANNEL}, '')`;
    for (const end = Date.now() + 10_000; await held() > 0 && Date.now() < end;) await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(await held(), 0);
}

test('a document deleted asks a step in its own write: at its publication no row of the archives names it, and its class is computed again', WAITS, async (t) => {
    const w = await world(t, surnames());
    const session = await w.signIn();
    const worker = await w.worker(t);
    for (const text of ['TEST Mara Quill signed the lease with Bo Stone.', 'TEST M. Quill paid the deposit to B. Stone.']) {
        assert.equal((await w.ingest(session, text)).status, 202);
    }
    await worker.settled();
    const [{ id: deleted }] = await w.h.scratch.sql<Array<{ id: string }>>`SELECT document_id AS id FROM core.documents WHERE project_id = ${PROJECT} ORDER BY document_id LIMIT 1`;
    const naming = (a: Awaited<ReturnType<typeof archivesOf>>) => [...a.judgments.filter((j) => j.sources.some((s) => s.document === deleted)),
        ...a.proposals.filter((p) => p.source.document === deleted)];
    assert.ok(naming(await archivesOf(w)).length > 0, 'the control: rows of the archives name it');
    const asks = async () => (await w.h.scratch.sql<Array<{ requested: number; served: number }>>`SELECT requested::int, served::int FROM core.identity_steps WHERE project_id = ${PROJECT}`)[0]!;
    const before = await asks();
    assert.equal((await eraseDocument(w.h.database.db, { projectId: PROJECT, documentId: deleted })).erased, true);
    assert.equal((await asks()).requested, before.requested + 1, 'a step asked in the deletion\'s write');
    // Its runner told at the deletion's commit: the step served with no pass asked of the runner.
    for (const end = Date.now() + 20_000; (await asks()).served < before.requested + 1 && Date.now() < end;) await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal((await asks()).served, before.requested + 1, 'the runner woken by the deletion');
    await worker.settled();
    assert.deepEqual([naming(await archivesOf(w)), (await asks()).served], [[], before.requested + 1], 'none names it once the step it asked is published');
    const [mara, m] = [w.identityOfName('PERSON', 'Mara Quill'), w.identityOfName('PERSON', 'M. Quill')];
    assert.equal((await classesOf(w)).filter(([e]) => e === mara || e === m).length, 0, 'her writings, on two documents, one left: in no class');
    // The last document deleted too: the step it asks reads no document, publishes no class and leaves no row of the archives.
    const [{ id: last }] = await w.h.scratch.sql<Array<{ id: string }>>`SELECT document_id AS id FROM core.documents WHERE project_id = ${PROJECT}`;
    assert.equal((await eraseDocument(w.h.database.db, { projectId: PROJECT, documentId: last })).erased, true);
    await worker.settled();
    const left = await archivesOf(w);
    assert.deepEqual([left.judgments.length, left.proposals.length, left.nodes.length, (await classesOf(w)).length, (await asks()).served],
        [0, 0, 0, 0, before.requested + 2], 'nothing left of either document once its step is published');
    await nothingOfThemKept(w);
});

// @lesson -- red with the worker's deletion of a Space asking no step (deletions.ts, purgeDeletedSpace, askedStep): the archives kept the
// judgments and the proposals of its documents, and the classes their writings, until another write asked one.
test('a Space deleted by the worker asks a step in its write: at its publication no row of the archives names a document of it, and no key and no class is left', WAITS, async (t) => {
    const w = await world(t, surnames());
    const session = await w.signIn();
    const worker = await w.worker(t);
    for (const text of ['TEST Mara Quill signed the lease with Bo Stone.', 'TEST M. Quill paid the deposit to B. Stone.']) {
        assert.equal((await w.ingest(session, text)).status, 202);
    }
    await worker.settled();
    const documents = (await w.h.scratch.sql<Array<{ id: string }>>`SELECT document_id AS id FROM core.documents WHERE project_id = ${PROJECT}`).map((d) => d.id);
    const naming = (a: Awaited<ReturnType<typeof archivesOf>>) => [...a.judgments.filter((j) => j.sources.some((s) => documents.includes(s.document))),
        ...a.proposals.filter((p) => documents.includes(p.source.document))];
    assert.ok(naming(await archivesOf(w)).length > 0, 'the control: rows of the archives name its documents');
    assert.ok((await classesOf(w)).length > 0, 'the control: a class of its writings');
    const asks = async () => (await w.h.scratch.sql<Array<{ requested: number; served: number }>>`SELECT requested::int, served::int FROM core.identity_steps WHERE project_id = ${PROJECT}`)[0]!;
    const before = await asks();
    await w.h.scratch.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${PROJECT} AND cluster_id = ${SPACE}`;
    const keep: KeepNames = { part: (request) => w.channel.erasureKeepPart(request, new AbortController().signal), kept: (request) => w.channel.erasureKeep(request, new AbortController().signal) };
    assert.deepEqual(await purgeDeletedSpace(w.h.database.db, Date.now() + DELETION_KEPT_MS + 1_000, INGEST_QUEUE_BATCH, keep), { projectId: PROJECT, spaceId: SPACE }, 'the control: the worker deleted it');
    assert.equal((await asks()).requested, before.requested + 1, 'a step asked in the deletion\'s write');
    for (const end = Date.now() + 20_000; (await asks()).served < before.requested + 1 && Date.now() < end;) await new Promise((resolve) => setTimeout(resolve, 50));
    await worker.settled();
    const left = await archivesOf(w);
    assert.deepEqual([naming(left), left.nodes.length, (await classesOf(w)).length, (await asks()).served], [[], 0, 0, before.requested + 1],
        'none names its documents once the step it asked is published, and no key and no class is left');
    await nothingOfThemKept(w);
});

/** The keys of the step's archives, by table. */
async function archiveKeys(w: SealedWorld): Promise<Map<string, string[]>> {
    const keys = new Map<string, string[]>();
    for (const table of ['identity_judgments', 'identity_proposals', 'identity_keys']) {
        keys.set(table, (await w.h.scratch.sql.unsafe<Array<{ key: string }>>(`SELECT key FROM core.${table} WHERE project_id = $1 ORDER BY key`, [PROJECT])).map((r) => r.key));
    }
    return keys;
}

// @lesson -- red with a step's publication asking no upkeep of the archives it deleted rows of (services/core/src/repositories/identitySteps.ts,
// ARCHIVES): the judgments and the keys a deleted document's writings gave left the archives at the publication, their dead versions kept
// until an autovacuum a large table may never see; and red with a key sampled (schema/columns.ts): an operator's ANALYZE kept the keys.
test('a document deleted, the step it asks publishes and asks the archives\' upkeep: no statistic holds a key it took out, no dead row is left in the archives', WAITS, async (t) => {
    const w = await world(t, surnames());
    const session = await w.signIn();
    const worker = await w.worker(t);
    for (const text of ['TEST Mara Quill signed the lease with Bo Stone.', 'TEST M. Quill paid the deposit to B. Stone.']) {
        assert.equal((await w.ingest(session, text)).status, 202);
    }
    await worker.settled();
    const asks = async () => (await w.h.scratch.sql<Array<{ requested: number; served: number }>>`SELECT requested::int, served::int FROM core.identity_steps WHERE project_id = ${PROJECT}`)[0]!;
    for (const end = Date.now() + 20_000; (await asks()).served < (await asks()).requested && Date.now() < end;) await new Promise((resolve) => setTimeout(resolve, 50));
    await worker.settled();
    await w.h.scratch.sql.unsafe('ANALYZE');
    const before = await archiveKeys(w);
    assert.deepEqual(await statisticsHolding(w.h.scratch, [...before.values()].flat()), [], 'no statistic holds a key of the archives');
    assert.ok((await heldWereItSampled(w.h.scratch, 'identity_keys', 'key', [...before.values()].flat())).length > 0, 'the reading\'s control: the keys sampled would be held');
    const asked = await asks();
    const [{ id }] = await w.h.scratch.sql<Array<{ id: string }>>`SELECT document_id AS id FROM core.documents WHERE project_id = ${PROJECT} ORDER BY document_id LIMIT 1`;
    assert.equal((await eraseDocument(w.h.database.db, { projectId: PROJECT, documentId: id })).erased, true);
    for (const end = Date.now() + 20_000; (await asks()).served < asked.requested + 1 && Date.now() < end;) await new Promise((resolve) => setTimeout(resolve, 50));
    await worker.settled();
    const after = await archiveKeys(w);
    const gone = [...before].flatMap(([table, keys]) => keys.filter((key) => !after.get(table)!.includes(key)));
    assert.ok(gone.length > 0, 'the control: its step took rows out of the archives');
    assert.ok(await upkeepServed(t, w.h.scratch, w.h.database.db) > 0, 'the upkeep served');
    await w.h.scratch.sql.unsafe('ANALYZE');
    assert.deepEqual(await statisticsHolding(w.h.scratch, gone), [], 'no statistic holds a key the step took out');
    assert.deepEqual(await deadLeft(w.h.scratch, ['identity_judgments', 'identity_proposals', 'identity_keys']), {}, 'no dead row version or dead item in the archives');
});

test('a project whose inputs pass a part is stepped, its inputs handed over in parts; a deleted document\'s rows leave with its publication', WAITS, async (t) => {
    const w = await world(t, surnames());
    const session = await w.signIn();
    const worker = await w.worker(t, { stepPartBytes: 4_096 });
    for (const text of ['TEST Mara Quill signed the lease with Bo Stone.', 'TEST M. Quill paid the deposit to B. Stone.', 'TEST Bo Stone wrote to Mara Quill.']) {
        assert.equal((await w.ingest(session, text)).status, 202);
    }
    await worker.settled();
    const staged = () => w.maskerLines.map((text) => JSON.parse(text) as Record<string, unknown>).filter((line) => line.call === 'identity_stage' && line.status === 200).length;
    assert.ok(staged() > 0, 'its inputs handed over in parts');
    const [mara, m] = [w.identityOfName('PERSON', 'Mara Quill'), w.identityOfName('PERSON', 'M. Quill')];
    assert.equal((await classesOf(w)).filter(([e]) => e === mara || e === m).length, 1, 'its step published, her two writings one class');
    const [{ id: deleted }] = await w.h.scratch.sql<Array<{ id: string }>>`SELECT document_id AS id FROM core.documents WHERE project_id = ${PROJECT} ORDER BY document_id LIMIT 1`;
    const named = (a: Awaited<ReturnType<typeof archivesOf>>) => [...a.judgments.filter((j) => j.sources.some((s) => s.document === deleted)),
        ...a.proposals.filter((p) => p.source.document === deleted)];
    assert.ok(named(await archivesOf(w)).length > 0, 'the control: rows of the archives name it');
    const before = staged();
    assert.equal((await eraseDocument(w.h.database.db, { projectId: PROJECT, documentId: deleted })).erased, true);
    await worker.settled();
    assert.ok(staged() > before, 'the step its deletion asked handed over in parts too');
    assert.deepEqual(named(await archivesOf(w)), [], 'none names it once that step is published');
});

/** Her name abbreviated, at 9 and 41 bytes within a person's cap and at 73 past it: "Geo." a word written short, which begins "George". */
const ABBREVIATED = ['Geo. Varc', 'Geo. Marguerite Alexandrina Philippa Varc', 'Geo. Marguerite Alexandrina Philippa Constantina Leopoldina Rosalind Varc'] as const;

/** One page naming `name` and George Hollis, the judge joining every pair it reads: what the step decided, counted once it is published. */
async function decided(t: TestContext, name: string) {
    const judge = judgeDouble({ score: () => 0.9, reply: () => '{"groups": [[1, 2]]}' });
    const w = await sealedWorld(t, { ner: nerDouble({ names: [name, 'George Hollis'].map((surface) => ({ surface, category: 'person' as const })) }), judge });
    const session = await w.signIn();
    const worker = await w.worker(t);
    assert.equal((await w.ingest(session, `TEST ${name} met George Hollis at the depot.`)).status, 202);
    await worker.settled();
    const archives = await archivesOf(w);
    return {
        keys: archives.nodes.length, judgments: archives.judgments.length, proposals: archives.proposals.length, roots: (await classesOf(w)).length,
        scores: judge.calls.filter((c) => c.kind === 'score').length, apart: archives.states.at(-1)?.apart.length,
    };
}

// @lesson -- red with a form past its cap sealed without the words it writes short (pipeline/mask.ts, codec/content.ts), or the veto reading
// such a form by its canonical alone (identity/pages.ts, nodes.ts, step.ts): past a person's cap "Geo." is the full word "geo", the pair held
// apart and never judged, no root.
test('@lesson a name past a person\'s cap that writes a word short is decided as one within it: "Geo." at 9, 41 and 73 bytes, as many keys, judgments, proposals, roots and score calls, no pair apart; past the cap without its stop, held apart', WAITS, async (t) => {
    assert.deepEqual(ABBREVIATED.map((name) => Buffer.byteLength(name) > 64), [false, false, true], 'the last past a person\'s cap');
    // A world at a time, each closed with its own test, so that one lesson holds no more of the server's connections than one world takes.
    for (const name of ABBREVIATED) {
        await t.test(`${Buffer.byteLength(name)} bytes: two keys, two judgments, one proposal, one root, two score calls, no pair apart`, async (one) => {
            assert.deepEqual(await decided(one, name), { keys: 2, judgments: 2, proposals: 1, roots: 1, scores: 2, apart: 0 });
        });
    }
    const bare = ABBREVIATED[2].replace('Geo.', 'Geo');
    // Held apart, the page's one pair is no pair open: its proposer is never asked, and the pair never judged nor counted apart.
    await t.test(`the control, ${Buffer.byteLength(bare)} bytes with no stop: no judgment, no root, no score call, the pair apart`, async (one) => {
        assert.ok(Buffer.byteLength(bare) > 64);
        assert.deepEqual(await decided(one, bare), { keys: 2, judgments: 0, proposals: 0, roots: 0, scores: 0, apart: 0 });
    });
});

for (const confirmed of ['hers alone', 'hers and the step\'s link'] as const) {
    test(`her erasure proposes as the step's the identity it linked to her, and another's never; ${confirmed} confirmed, that alone erased`, WAITS, async (t) => {
        const w = await world(t, surnames());
        const session = await w.signIn();
        const worker = await w.worker(t);
        for (const page of ['TEST Mara Quill signed the lease with Bo Stone.', 'TEST M. Quill paid the deposit to B. Stone.']) {
            assert.equal((await w.ingest(session, page)).status, 202);
        }
        await worker.settled();
        const [mara, m, stone, b] = ['Mara Quill', 'M. Quill', 'Bo Stone', 'B. Stone'].map((name) => w.identityOfName('PERSON', name)!);
        const { runner, candidates, linked, proposed } = await confirmedErasure(t, w, confirmed === 'hers alone' ? [mara] : [mara, m]);
        assert.deepEqual([candidates, linked], [[mara], [m]], 'her administrators\' links reach her alone, and the step\'s link stands beside them');
        assert.deepEqual(proposed.filter((id) => id === stone || id === b), [], 'another\'s identity never proposed');
        assert.equal(await runner.pass(), 1);
        await worker.settled();
        const left = await w.h.scratch.sql<Array<{ id: string }>>`SELECT entity_id AS id FROM core.entity_identity WHERE project_id = ${PROJECT}
            AND entity_id IN ${w.h.scratch.sql([mara, m, stone, b])} ORDER BY entity_id`;
        const expected = (confirmed === 'hers alone' ? [m, stone, b] : [stone, b]).sort();
        assert.deepEqual(left.map((r) => r.id), expected, 'what was confirmed erased, and nothing unconfirmed');
    });
}

for (const order of ['the erasure first, the slice\'s write after it', 'the slice\'s write first, the erasure after it'] as const) {
    test(`a person's erasure across a step in flight, on two connections, ${order}: nothing of hers in the cache, the index or the state`, WAITS, async (t) => {
        const gated = heldJudge(surnames());
        const w = await world(t, gated.port);
        const session = await w.signIn();
        // Its slice's call held across her erasure: the core's bound of it at the lesson's own, past the hold, so that a slow machine times out nothing it means.
        const worker = await w.worker(t, { stepCallMs: WAITS.timeout });
        for (const page of ['TEST Mara Quill signed the lease with Bo Stone.', 'TEST M. Quill paid the deposit to B. Stone.']) {
            assert.equal((await w.ingest(session, page)).status, 202);
        }
        await worker.settled();
        // Her writing the erasure confirms: the proposal's class holds what an administrator's links reach, and the step's links are none of them.
        const hers = [w.identityOfName('PERSON', 'Mara Quill')];
        assert.ok((await naming(w, hers)).length > 0, 'the control: the step\'s rows name her');
        const { runner, candidates } = await confirmedErasure(t, w, hers);
        assert.deepEqual(candidates, hers);
        // A step asked by hand, its cache of judgments emptied so that it asks the model, its slice held at its first pass: its inputs read
        // before anything of the erasure.
        gated.hold();
        await w.h.scratch.sql`DELETE FROM core.identity_judgments WHERE project_id = ${PROJECT}`;
        await w.h.scratch.sql`UPDATE core.identity_steps SET requested = requested + 1 WHERE project_id = ${PROJECT}`;
        const stepping = worker.settled();
        await reachedBy(gated.asked, stepping, 'the judge\'s pass');
        if (order === 'the erasure first, the slice\'s write after it') {
            assert.equal(await runner.pass(), 1);
            gated.release();
        } else {
            gated.release();
            await stepping;
            assert.equal(await runner.pass(), 1);
        }
        await stepping;
        await worker.settled();
        assert.deepEqual(await naming(w, hers), [], 'nothing of hers in the archives or the state');
        assert.deepEqual((await classesOf(w)).filter(([e, r]) => hers.includes(e) || hers.includes(r)), [], 'nor in the classes');
        const [stone, b] = [w.identityOfName('PERSON', 'Bo Stone'), w.identityOfName('PERSON', 'B. Stone')];
        assert.equal((await classesOf(w)).filter(([e]) => e === stone || e === b).length, 1, 'another\'s class computed again, whole');
    });
}
