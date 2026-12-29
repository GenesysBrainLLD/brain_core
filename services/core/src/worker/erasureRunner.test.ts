// A person's erasure run by its runner (erasureRunner.ts) on the real database, the masker's erasure calls a double: what an administrator
// confirmed -- her two identities, an e-mail seen beside her, a writing of a URL standing for her -- erased, step by step, until no column
// of the schema holds a handle of hers (her tags, her ids, the erasure key of her name left in clear, its piece's key); every other row as it
// was; her class computed again, no kept generation holding a row of hers; the record cleared but its counts. Each step stopped at its first
// try is run again and done once, the record saying so; two erasures of one project run one after the other; one that cannot make the keys of a
// name of hers is never done, touches nothing and holds up no other. Every value is invented. Needs a server.

import { after, before, test, type TestContext } from 'node:test';
import { heldWaits } from '../repositories/testing/waits.ts';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { connectDatabase, type DatabaseHandle } from '../../../../packages/db/src/index.ts';
import type { ErasureIdentity } from '../../../../packages/masker-wire/src/index.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { runStageThree } from '../ingest/document/stageThree.ts';
import { MaskerRefused, MaskerUnavailable } from '../masker/channel.ts';
import { readingBook } from '../masker/testing/readingBook.ts';
import { keptRow } from '../masker/testing/untold.ts';
import { ERASURE_STEPS, stepsBefore, type ErasureStep } from '../repositories/erasureInventory.ts';
import { writeClasses, type ClassesOperation } from '../repositories/identityClasses.ts';
import { ErasureLeaseLost, claimPersonErasure, recordErasureStep, recordSpacesUpkept, releasePersonErasure, type ClaimedErasure } from '../repositories/personErasureRecord.ts';
import { confirmErasure, readErasureProposal, readPersonErasure } from '../repositories/personErasures.ts';
import { askAsMember, type Asked } from '../repositories/personRequests.ts';
import { apiKeyWorld } from '../repositories/testing/apiKeyWorld.ts';
import { askedOnce, sessionProof } from '../repositories/testing/classesWorld.ts';
import { everyRow, standingIn } from '../repositories/testing/columnScan.ts';
import { blobUnder, commitmentOf } from '../repositories/testing/maskedJob.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from '../repositories/testing/scratchDatabase.ts';
import { lexicalText, recordVectorsOfSpace, spaceKeyOf } from '../search/lexical.ts';
import {
    AT, claimed, clusterPast, embedder, firstPorts, laterDoubles, laterPorts, lockWaits, markOf, markTaken, passedUntil, pauseOf, receive, snapshotsGone, stageJob, stageWorld,
    threadOf, throughStages, upkeepServed, watched, type LaterDoubles, type StageWorld, type StageWrite,
} from '../repositories/testing/stageWorld.ts';
import { bounded, createErasureRunner, type ErasureRunner, type ErasureRunnerOptions } from './erasureRunner.ts';
import { UPKEEP_LEASE_MS, createUpkeepRunner } from './upkeepRunner.ts';
import { claimUpkeep, endUpkeep, releaseUpkeep, runUpkeep, type UpkeepClaim, type UpkeepRun } from '../repositories/upkeep.ts';
import { eraseDocument } from '../repositories/storeErasure.ts';
import { deadLeft, heldWereItSampled, itemsHolding, statisticsHolding } from '../repositories/testing/residue.ts';
import { aheadOf, held } from '../repositories/testing/held.ts';
import { searchWorld } from '../repositories/testing/searchWorld.ts';
import { classesDouble } from '../masker/testing/classesDouble.ts';
import { createCoreLogger } from '../log/coreLogger.ts';
import { failingOnce } from '../repositories/testing/held.ts';
import { within } from '../../../../tools/tests/testing/within.ts';
import { TEST_CHANGE_OWNERS } from '../repositories/testing/changeOwners.ts';

/** The masker's computation of the classes, as its double computes it on no state. */
const CLASSES = classesDouble();

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const id = (c: string) => c.repeat(16 / c.length);
const [HER, HER2, MAIL, BO, CARL] = ['a1', 'a5', 'c3', 'b2', 'c4'].map(id) as [string, string, string, string, string];
const tag = (type: string, of: string) => `[${type}_${of}]`;
const HER_KEY = `ek1_${'e5'.repeat(32)}`;
const HER_PIECE = `ec1_${'f6'.repeat(32)}`;
const HER_NEEDLES = [HER, HER2, MAIL, HER_KEY, HER_PIECE];

type Calls = { handles: number; rewrite: number; reseal: number; forget: number };

/**
 * The masker's erasure calls as a double: her keys confirmed, the identities of each confirmation in `confirmed`, her name in clear written
 * [REDACTED], a dictionary sealed anew, sessions ended; `fail` once each named call.
 */
function maskerDouble(fail: ReadonlySet<keyof Calls> = new Set()) {
    const calls: Calls = { handles: 0, rewrite: 0, reseal: 0, forget: 0 };
    const confirmed: Array<readonly ErasureIdentity[]> = [];
    const failed = new Set<keyof Calls>();
    const once = (call: keyof Calls) => {
        calls[call] += 1;
        if (fail.has(call) && !failed.has(call)) {
            failed.add(call);
            throw new MaskerUnavailable();
        }
    };
    const reading = readingBook();
    const masker: ErasureRunnerOptions['masker'] = {
        ...CLASSES,
        async erasureHandles(request) {
            once('handles');
            confirmed.push(request.identities);
            return { identities: request.identities.map((i) => ({ id: i.id, erasureKeys: i.id === HER ? [HER_KEY] : [], pieceKeys: i.id === HER ? [HER_PIECE] : [] })) };
        },
        async erasureRewrite(request) {
            once('rewrite');
            const { texts } = reading.rewriting(request);
            return { texts: texts.map(({ text }) => ({ text: text.replaceAll('Avery Quill', '[REDACTED]'), pieceKeys: [], vocabulary: { entries: [], ids: [] }, uncountedEntries: [] })) };
        },
        erasureOthers: (request) => reading.others(request),
        async erasureReseal(request) {
            once('reseal');
            return { epoch: request.currentEpoch, dictionary: [Buffer.from(blobUnder(request.currentEpoch, 0xcd)).toString('base64url')], given: [] };
        },
        async erasureForget() {
            once('forget');
            return { sessions: 0 };
        },
    };
    return { calls, confirmed, masker };
}

const link = (a: string, b: string): ClassesOperation => ({ kind: 'link', pair: [a, b], type: null });
const veto = (a: string, b: string): ClassesOperation => ({ kind: 'veto', pair: [a, b] });

/**
 * A world where she is planted through the route and the stages, linked to her other identity and vetoed beside Bo, Bo linked to Carl; and
 * `others` documents of her Space that name Carl alone, the ones a user deletes while her erasure runs.
 */
async function planted(others = 0): Promise<{ w: StageWorld; admin: string; others: string[] }> {
    const w = await stageWorld(s);
    const admin = `TEST-admin-${w.projectId}`;
    await apiKeyWorld(s).admin(w.projectId, admin, w.owner);
    const [doubles, carls] = [laterDoubles([tag('PERSON', HER), tag('PERSON', BO)]), laterDoubles([tag('PERSON', CARL)])];
    const writes: Array<{ readonly write: StageWrite; readonly its: LaterDoubles }> = [
        { write: { content: `TEST ${tag('PERSON', HER)} met ${tag('PERSON', BO)}; ${tag('PERSON', HER2)} wrote from ${tag('EMAIL', MAIL)}. Avery Quill signed.`,
            erasureKeys: [HER_KEY], pieceKeys: [HER_PIECE] }, its: doubles },
        { write: { content: `TEST ${tag('PERSON', BO)} met ${tag('PERSON', CARL)}.` }, its: doubles },
        ...Array.from({ length: others }, (_, i) => ({ write: { content: `TEST ${tag('PERSON', CARL)} filed report ${i} of the yard.` }, its: carls })),
    ];
    const written: string[] = [];
    for (const { write, its } of writes) {
        const received = await receive(s, w, write);
        const three = await throughStages(s, w, received, 3, its);
        assert.equal((await runStageThree(laterPorts(w, s.db, its), three)).kind, 'committed');
        await s.sql`DELETE FROM core.ingest_jobs WHERE state = 'queued'`;
        written.push(received.documentId);
    }
    const proof = await sessionProof(s, admin, 'admin', AT.getTime());
    for (const operation of [link(HER, HER2), link(BO, CARL), veto(HER, BO)]) await writeClasses(s.db, CLASSES, proof, w.projectId, operation, askedOnce(), AT.getTime() + 2_000);
    // Her own request of her erasure, a veto asked between her and Bo, and one between Bo and Carl that names nothing of hers.
    const asked = (requestId: string, kind: 'erasure' | 'veto', identity: string, other: string | null) => askAsMember(s.db, proof, {
        projectId: w.projectId, requestId, asked: { kind, identity, other } as Asked, at: AT.getTime() + 2_500,
    });
    for (const [requestId, kind, identity, other] of [[`req_${'d7'.repeat(12)}`, 'erasure', HER, null], [`req_${'d8'.repeat(12)}`, 'veto', HER, BO],
        [`req_${'d9'.repeat(12)}`, 'veto', BO, CARL]] as const) {
        assert.ok((await asked(requestId, kind, identity, other)).made !== null, requestId);
    }
    return { w, admin, others: written.slice(2) };
}

/** An erasure of `of` proposed and the candidates it holds confirmed, or those of them `only` names, with `account` where one is given: the ids confirmed. */
async function confirmed(w: StageWorld, admin: string, of: string, erasureId: string, only?: readonly string[], account?: string): Promise<{ ids: string[] }> {
    const proof = await sessionProof(s, admin, 'admin', AT.getTime());
    const proposal = await readErasureProposal(s.db, proof, w.projectId, of);
    const ids = proposal.candidates.map((c) => c.id).filter((c) => only === undefined || only.includes(c));
    const written = await confirmErasure(s.db, proof, {
        projectId: w.projectId, erasureId, identity: of, generation: proposal.generation, identities: ids, ...(account === undefined ? {} : { account }), at: AT.getTime() + 3_000,
        operation: { keyDigest: erasureId.slice(4).padEnd(64, '0'), fingerprint: 'f'.repeat(64) },
    }, TEST_CHANGE_OWNERS);
    assert.equal(written.created, erasureId);
    return { ids };
}

/** A runner on the suite's client, closed at the end of its lesson: its timer and its pass ended. */
const runner = (t: TestContext, masker: ErasureRunnerOptions['masker'], now = () => AT.getTime() + 10_000) => {
    const made = createErasureRunner({ changeOwners: TEST_CHANGE_OWNERS, database: { db: s.db } as DatabaseHandle, masker, now });
    t.after(() => made.close());
    return made;
};
const recordOf = async (w: StageWorld, erasureId: string) => (await s.sql<{ step: number; attempts: number; last_failure: string | null; finished: boolean; named: boolean; outcome: unknown;
    available_at: Date }[]>`
    SELECT step, attempts, last_failure, finished_at IS NOT NULL AS finished, (identity IS NOT NULL OR identities IS NOT NULL OR request_fingerprint IS NOT NULL OR handles IS NOT NULL OR report IS NOT NULL) AS named, outcome,
        available_at
    FROM core.person_erasures WHERE project_id = ${w.projectId} AND erasure_id = ${erasureId}`)[0]!;

/** Passes of `made` until the erasure ends, a put-off of its step of the Spaces passed again once its upkeep is served (passedUntil): the put-offs. */
const untilEnded = async (t: TestContext, w: StageWorld, erasureId: string, made: ErasureRunner, clock: { at: number }): Promise<number> =>
    (await passedUntil(t, s, w.projectId, [erasureId], () => made.pass(), clock)).putOff;

/** The rows of a table that hold none of `needles`, as their JSON. */
const others = (rows: readonly string[]) => rows.filter((row) => !HER_NEEDLES.some((needle) => row.includes(needle)));

/**
 * Tables whose rows an erasure changes for what they count or derive, never for whom: the mark, the generations, the counts, the vectors, the
 * jobs' state, the identity step it asks, the change rows of the documents it rewrote.
 */
const DERIVED = new Set(['erasure_marks', 'identity_generations', 'vocabulary_counts', 'vocabulary_parts', 'passage_lexicon', 'record_vectors', 'person_erasures',
    'family_tier3_dictionaries', 'identity_steps', 'document_changes']);

test('a confirmed erasure runs to its end: no column holds a handle of hers, every other row as it was, her class computed again, the record cleared but its counts', async (t) => {
    const { w, admin } = await planted();
    const erasureId = `era_${'1'.repeat(32)}`;
    const { ids } = await confirmed(w, admin, HER, erasureId);
    assert.deepEqual(ids.sort(), [HER, HER2, MAIL].sort(), 'her class and the e-mail seen beside her');
    assert.ok((await standingIn(s, HER_NEEDLES, w.projectId)).length > 5, 'she stands in the project before');
    const before = await everyRow(s, w.projectId);
    const { calls, masker } = maskerDouble();
    const clock = { at: AT.getTime() + 10_000 };
    const changed = async () => (await s.sql<Array<{ change: string }>>`SELECT change FROM core.document_changes WHERE project_id = ${w.projectId} ORDER BY document_id`).map((r) => r.change);
    assert.deepEqual(await changed(), ['stage', 'stage'], 'the control: her documents\' change rows as their stages left them');
    await untilEnded(t, w, erasureId, runner(t, masker, () => clock.at), clock);
    // @lesson -- red with the runner's record of its stores' step carrying no change rows (erasureRunner.ts, `keep`; personErasureRecord.ts): her
    // documents' rows told no change.
    assert.deepEqual((await changed()).sort(), ['erased', 'stage'], 'the document it rewrote, its change row moved in the statement that keeps its step; Bo\'s and Carl\'s as it was');
    assert.deepEqual(await standingIn(s, HER_NEEDLES, w.projectId), [], 'no column of the schema holds a handle of hers');
    const after = await everyRow(s, w.projectId);
    for (const [table, rows] of before) {
        if (DERIVED.has(table)) continue;
        const kept = new Set(after.get(table));
        assert.deepEqual(others(rows).filter((row) => !kept.has(row)), [], `${table}: a row of another's changed or went`);
    }
    // Her class computed again: the newest generation holds Bo's and Carl's alone; the record ends with its counts, naming nothing of hers.
    const roots = await s.sql`SELECT entity_id, root_id FROM core.identity_roots r WHERE r.project_id = ${w.projectId}
        AND r.generation = (SELECT max(generation) FROM core.identity_generations g WHERE g.project_id = ${w.projectId})`;
    assert.deepEqual(roots.map((r) => [r.entity_id, r.root_id]), [[CARL, BO]]);
    const record = await recordOf(w, erasureId);
    assert.deepEqual([record.step, record.finished, record.named, record.last_failure], [ERASURE_STEPS.length, true, false, null]);
    // Her requests kept, with who asked and their state, naming nothing of hers; another's as it was.
    const requests = await s.sql`SELECT request_id, kind, identity, other, asked_digest IS NOT NULL AS digested, state FROM core.person_requests WHERE project_id = ${w.projectId} ORDER BY request_id`;
    assert.deepEqual(requests.map((r) => [r.kind, r.identity, r.other, r.digested, r.state]),
        [['erasure', null, null, false, 'open'], ['veto', null, BO, false, 'open'], ['veto', BO, CARL, true, 'open']]);
    assert.deepEqual(calls, { handles: 1, rewrite: calls.rewrite, reseal: calls.reseal, forget: 1 });
    assert.ok(calls.rewrite >= 1 && calls.reseal >= 1, 'the masker rewrote her name in clear and sealed her writes again');
});

// @lesson -- red with the erasure's end asking no upkeep (erasureRunner.ts, run): the old row versions of the tables that held her kept her
// rows, until an autovacuum a large table may never see; red with a column of hers sampled (schema/columns.ts, sampledColumn): an
// operator's ANALYZE kept her tags and her name's key, on a Space's partition and on its parent, past her erasure; and red with her Space's
// row gone asking no upkeep of the asks' own table (upkeep.ts, endUpkeep, asks_upkept): its dead versions and index entries kept the key.
test('a person\'s erasure ends asking the upkeep of every table that held her, which leaves no dead row version; no statistic ever holds a handle of hers', async (t) => {
    const { w, admin } = await planted();
    const erasureId = `era_${'9'.repeat(32)}`;
    await confirmed(w, admin, HER, erasureId);
    await s.sql.unsafe('ANALYZE');
    const tags = [tag('PERSON', HER), tag('PERSON', HER2), tag('EMAIL', MAIL)];
    const handles = [...tags, ...tags.map((one) => lexicalText(one).trim()), HER_KEY, HER_PIECE];
    assert.deepEqual(await statisticsHolding(s, handles), [], 'no statistic of core holds a handle of hers, the operator\'s ANALYZE of every table and parent made');
    assert.ok((await heldWereItSampled(s, 'passage_lexicon', 'lexicon', handles)).length > 0, 'the reading\'s control: the parent\'s words sampled would hold her');
    const { masker } = maskerDouble();
    const clock = { at: AT.getTime() + 10_000 };
    await untilEnded(t, w, erasureId, runner(t, masker, () => clock.at), clock);
    const asked = (await s.sql<Array<{ target: string }>>`SELECT target FROM core.upkeep_asks WHERE kind = 'root' AND asked > served ORDER BY target`).map((r) => r.target);
    for (const table of ['passages', 'memories', 'documents', 'entity_identity', 'identity_roots', 'audit_logs', 'person_erasures']) {
        assert.ok(asked.includes(table), `the upkeep of ${table} asked at the erasure's end: ${asked.join(', ')}`);
    }
    const upkeep = createUpkeepRunner({ database: { db: s.db } as DatabaseHandle });
    t.after(() => upkeep.close());
    assert.ok(await upkeep.pass() > 0, 'the upkeep served');
    await s.sql.unsafe('ANALYZE');
    assert.deepEqual(await statisticsHolding(s, handles), [], 'no statistic of core holds a handle of hers');
    const tables = (await s.sql<Array<{ relname: string }>>`SELECT relname FROM pg_catalog.pg_class WHERE relnamespace = 'core'::pg_catalog.regnamespace
        AND relkind = 'r' AND NOT relispartition AND relname <> 'upkeep_asks' ORDER BY relname`).map((r) => r.relname);
    assert.deepEqual(await deadLeft(s, tables), {}, 'no table of core holds a dead row version or a dead item identifier');
    assert.deepEqual(await itemsHolding(s, ['upkeep_asks'], [spaceKeyOf(w.projectId, w.clusterId)]), [], 'no row version or index entry of the upkeep\'s asks names her Space');
});

/** Her handles an administrator confirmed in the lessons of a late page: her two identities and her name's keys, the e-mail seen beside her left. */
const HERS_CONFIRMED = [HER, HER2, HER_KEY, HER_PIECE];

// @lesson -- a page masked before her erasure moved the mark and received once the erasure ended keeps nothing of hers: its job refused
// at once, masked_before_an_erasure, with none of what it carried, so that no column of the schema holds a handle of hers while the
// erasure says it is done; its version's first stage brings nothing. Red with the receipt holding such a page for its first stage: her
// tag in the job's request and in its sealed material, the erasure ended.
test('a page masked before her erasure and received once it ended keeps nothing of hers: no column holds a handle of hers, its job refused at once, its version\'s first stage refusing it', async (t) => {
    const { w, admin } = await planted();
    const before = await markOf(s, w);
    const erasureId = `era_${'b'.repeat(32)}`;
    await confirmed(w, admin, HER, erasureId, [HER, HER2]);
    const clock = { at: AT.getTime() + 10_000 };
    await untilEnded(t, w, erasureId, runner(t, maskerDouble().masker, () => clock.at), clock);
    assert.deepEqual(await standingIn(s, HERS_CONFIRMED, w.projectId), [], 'the control: nothing of hers once it ended');
    const page = await receive(s, w, { content: `TEST A delayed page about ${tag('PERSON', HER)}.`, mark: before });
    assert.deepEqual(await standingIn(s, HERS_CONFIRMED, w.projectId), [], 'no column holds a handle of hers after the late page');
    const [one] = await claimed(s, [stageJob(page, 1)]);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), one!), { kind: 'refused', outcome: { reason: 'masked_before_an_erasure' } });
    assert.deepEqual(await standingIn(s, HERS_CONFIRMED, w.projectId), [], 'nor after its first stage');
});

// A version sent whole after her erasure ended, its second page masked before the erasure moved the mark, its third written twice: its
// first stage takes each page's newest write held -- the first page's, the third's second write --, carries the second as the version a
// reader sees has it, none, and supersedes the third's first write. @lesson -- the stage's choice of a page's write, whatever the receipt
// keeps of the page masked before the erasure: red with the receipt refusing a page masked under the mark, or the stage taking the late one.
test('a version sent whole across her erasure, a page of it masked before the erasure: its first stage takes each other page\'s newest write and carries that one', async (t) => {
    const { w, admin } = await planted();
    const before = await markOf(s, w);
    await confirmed(w, admin, HER, `era_${'c'.repeat(32)}`, [HER, HER2]);
    const clock = { at: AT.getTime() + 10_000 };
    await untilEnded(t, w, `era_${'c'.repeat(32)}`, runner(t, maskerDouble().masker, () => clock.at), clock);
    const sourceDoc = `pdf_${'d'.repeat(16)}`;
    const page = (number: number) => ({ sourceDoc, number, version: '5e'.repeat(16), pages: '1-3' });
    const first = await receive(s, w, { content: 'TEST The ledger, page one.', page: page(1) });
    const late = await receive(s, w, { content: `TEST The ledger, page two, about ${tag('PERSON', HER)}.`, page: page(2), mark: before });
    const draft = await receive(s, w, { content: 'TEST The ledger, page three, a draft.', page: page(3) });
    const third = await receive(s, w, { content: 'TEST The ledger, page three.', page: page(3) });
    const [one] = await claimed(s, [stageJob(third, 1)]);
    const done = await runStageOne(firstPorts(w, s.db, embedder()), one!);
    assert.deepEqual([done.kind, done.kind === 'committed' ? done.written : null], ['committed', 2]);
    const passages = await s.sql<{ page: number; text: string }[]>`SELECT page, text FROM core.passages WHERE project_id = ${w.projectId}
        AND document_id = ${third.documentId} ORDER BY ordinal`;
    assert.deepEqual(passages.map((p) => [p.page, p.text]), [[1, 'TEST The ledger, page one.'], [3, 'TEST The ledger, page three.']]);
    const jobs = await s.sql<{ job_id: string; state: string; outcome: unknown }[]>`SELECT job_id, state, outcome FROM core.ingest_jobs
        WHERE job_id IN ${s.sql([first.jobId, late.jobId, draft.jobId, third.jobId])}`;
    const of = (jobId: string) => { const job = jobs.find((j) => j.job_id === jobId)!; return [job.state, job.outcome]; };
    assert.deepEqual([of(first.jobId), of(late.jobId), of(draft.jobId), of(third.jobId)], [
        ['succeeded', { written: 1 }], ['refused', { reason: 'masked_before_an_erasure' }], ['succeeded', { written: 0, unchanged: 'older_version' }],
        ['succeeded', { written: 1 }],
    ]);
    assert.deepEqual(await standingIn(s, HERS_CONFIRMED, w.projectId), []);
});

for (const step of ['handles', 'rewrite', 'reseal', 'forget'] as const) {
    test(`a step stopped by the masker at its first try (${step}) is run again after its pause, and done once: the record says so`, async (t) => {
        const { w, admin } = await planted();
        const erasureId = `era_${'2'.repeat(31)}${['handles', 'rewrite', 'reseal', 'forget'].indexOf(step)}`;
        await confirmed(w, admin, HER, erasureId);
        const [{ mark }] = await s.sql<{ mark: string }[]>`SELECT mark FROM core.erasure_marks WHERE project_id = ${w.projectId}`;
        const { calls, masker } = maskerDouble(new Set([step]));
        const clock = { at: AT.getTime() + 10_000 };
        const first = runner(t, masker, () => clock.at);
        // Each put-off of the step of the Spaces on the way, a snapshot older than the erasure there, is an attempt of its own.
        const before = (await passedUntil(t, s, w.projectId, [erasureId], () => first.pass(), clock, (r) => r.last_failure === 'masker_unavailable')).putOff;
        const stopped = await recordOf(w, erasureId);
        assert.deepEqual([stopped.finished, stopped.attempts, stopped.last_failure], [false, 1 + before, 'masker_unavailable']);
        assert.equal(await first.pass(), 0, 'not taken again before its pause');
        assert.equal(stopped.available_at.getTime() - clock.at, pauseOf(stopped.attempts), 'let go for its pause, the first doubled at each attempt');
        clock.at = stopped.available_at.getTime();
        const after = await untilEnded(t, w, erasureId, first, clock);
        const done = await recordOf(w, erasureId);
        assert.deepEqual([done.step, done.finished, done.attempts, done.last_failure], [ERASURE_STEPS.length, true, 2 + before + after, null]);
        assert.deepEqual(await standingIn(s, HER_NEEDLES, w.projectId), []);
        // Done once: the forget and the handles once more than their first try at most, the stores' erasure and the identities' each once.
        const [{ moved }] = await s.sql<{ moved: string }[]>`SELECT mark AS moved FROM core.erasure_marks WHERE project_id = ${w.projectId}`;
        assert.equal(Number(moved) - Number(mark), 2, 'the mark moved by the stores\' step and by the identities\' step, once each');
        assert.equal(calls.forget, step === 'forget' ? 2 : 1);
        assert.equal(calls.handles, step === 'handles' ? 2 : 1);
    });
}

/** A call the masker took and never answers, its node gone after it read it: ended by its signal alone, as the channel ends a call aborted. */
const unanswered = (signal: AbortSignal): Promise<never> => new Promise<never>((_resolve, reject) => {
    if (signal.aborted) reject(new MaskerUnavailable());
    else signal.addEventListener('abort', () => reject(new MaskerUnavailable()), { once: true });
});

// @lesson -- red with a call of the masker that its caller's end alone ends, or that ends at its bound alone, or that carries no budget (erasureRunner.ts,
// bounded): one the masker took and never answers held its attempt for good, a closed runner waited for the bound, the masker kept to no time of the core's.
test('each call of the masker an erasure makes ends at its bound or at its caller\'s end, whichever comes first, and carries its bound as its budget', async () => {
    const asked: Array<readonly [string, number | undefined]> = [];
    const silent = new Proxy({}, { get: (_target, call) => (_request: unknown, signal: AbortSignal, _traceId?: string, budgetMs?: number) => {
        asked.push([String(call), budgetMs]);
        return unanswered(signal);
    } }) as ErasureRunnerOptions['masker'];
    const ended = async (calls: ErasureRunnerOptions['masker'], signal: AbortSignal): Promise<unknown[]> => {
        const outcomes: unknown[] = [];
        for (const ask of Object.values(calls) as Array<(request: unknown, signal: AbortSignal) => Promise<unknown>>) {
            outcomes.push(await within(ask({}, signal).then(() => 'answered', (error: unknown) => (error instanceof MaskerUnavailable ? 'unavailable' : error)), 5_000, 'still waiting'));
        }
        return outcomes;
    };
    const [soon, late] = [bounded(silent, 50), bounded(silent, 60_000)];
    assert.equal(Object.keys(soon).length, 8, 'the control: every call of the runner\'s masker');
    assert.deepEqual(await ended(soon, new AbortController().signal), Object.keys(soon).map(() => 'unavailable'), 'each ended at its bound');
    assert.deepEqual(await ended(late, AbortSignal.abort()), Object.keys(late).map(() => 'unavailable'), 'each ended at its caller\'s end, before its bound');
    assert.deepEqual(asked, [...Object.keys(soon).map((call) => [call, 50]), ...Object.keys(late).map((call) => [call, 60_000])], 'each given its bound as its budget');
});

/** The suite's bound on a call of the masker. */
const CALL_MS = 200;

/**
 * Of an erasure's calls of the masker, in the order an attempt makes them, the step each is made in: all but a classes' call's part, made past a call's bytes
 * alone, and the reading of the other names, made of an administrator's text a reading found alone.
 */
const STOPS: ReadonlyArray<readonly [keyof ErasureRunnerOptions['masker'], ErasureStep]> = [
    ['erasureHandles', 'handles'], ['erasureRewrite', 'stores'], ['identityArchives', 'registry'], ['identityClasses', 'registry'], ['erasureReseal', 'dictionaries'],
    ['erasureForget', 'forget'],
];

// @lesson -- red with a call of the masker that the runner's end alone ends (erasureRunner.ts, bounded, createErasureRunner): a masker that took it and never answers,
// its node gone after it read it, held the pass, the record leased with no failure on it, and each runner after the lease the same way.
test('a masker that takes each call of an erasure once and never answers it ends each attempt at the call\'s bound, masker_unavailable, put off for its pause; answering, the erasure ends', async (t) => {
    const { w, admin } = await planted();
    const erasureId = `era_${'7d'.repeat(16)}`;
    await confirmed(w, admin, HER, erasureId);
    // A row of the identity step's archives, so that the masker is asked which of them are hers.
    await s.sql`INSERT INTO core.identity_judgments (project_id, key, sealed) VALUES (${w.projectId}, ${'3'.repeat(64)}, ${Buffer.alloc(93, 1)})`;
    const { masker } = maskerDouble();
    const heard = new Set<string>();
    const silent = Object.fromEntries(STOPS.map(([call]) => [call, (request: never, signal: AbortSignal) => {
        if (heard.has(call)) return (masker[call] as (request: never, signal: AbortSignal) => Promise<unknown>)(request, signal);
        heard.add(call);
        return unanswered(signal);
    }]));
    const clock = { at: AT.getTime() + 10_000 };
    const made = createErasureRunner({ changeOwners: TEST_CHANGE_OWNERS, database: { db: s.db } as DatabaseHandle, masker: { ...masker, ...silent }, now: () => clock.at, callMs: CALL_MS });
    t.after(() => made.close());
    for (const [call, step] of STOPS) {
        const before = (await recordOf(w, erasureId)).attempts;
        const settled = async (): Promise<number> => {
            const taken = await within(made.pass(), 20_000, null);
            assert.notEqual(taken, null, `the pass settles, the masker silent at ${call}`);
            return taken!;
        };
        await passedUntil(t, s, w.projectId, [erasureId], settled, clock, (r) => r.attempts > before && r.last_failure === 'masker_unavailable');
        const stopped = await recordOf(w, erasureId);
        assert.deepEqual([stopped.step, stopped.finished, heard.has(call)], [stepsBefore(step), false, true], `stopped at ${call}`);
        assert.equal(stopped.available_at.getTime() - clock.at, pauseOf(stopped.attempts), `${call}: let go for its pause, the first doubled at each attempt`);
        assert.equal(await made.pass(), 0, `${call}: not taken again before its pause`);
        clock.at = stopped.available_at.getTime();
    }
    await untilEnded(t, w, erasureId, made, clock);
    assert.deepEqual([(await recordOf(w, erasureId)).finished, await standingIn(s, HER_NEEDLES, w.projectId)], [true, []]);
});

// @lesson -- red with a reading's rewrite taken whatever it answers (erasureRunner.ts, `beside`): a masker answering another number of texts than its operation
// registered had the core write a text by what no call of its own asked.
test('a reading of the other names whose rewrite answers another number of texts than it registered is the masker\'s failure: the erasure put off at its reading, masker_unavailable, the administrator\'s text as it was; once it answers, the erasure ends', async (t) => {
    const { w, admin } = await planted();
    await s.sql`UPDATE core.clusters SET cluster_name = 'TEST Yard of Avery Quill' WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
    // Another name in clear on a passage of the project, which a reading of the project's names hands the masker beside the Space's name.
    await s.sql`UPDATE core.passages SET erasure_keys = ARRAY[${`ek1_${'a2'.repeat(32)}`}] WHERE project_id = ${w.projectId} AND cardinality(erasure_keys) = 0`;
    const erasureId = `era_${'6c'.repeat(16)}`;
    await confirmed(w, admin, HER, erasureId);
    const { masker } = maskerDouble();
    const lying: ErasureRunnerOptions['masker'] = { ...masker, async erasureRewrite(request, ...rest) {
        const { texts } = await masker.erasureRewrite(request, ...rest);
        return { texts: request.staged === null ? texts : [...texts, texts[0]!] };
    } };
    await runner(t, lying).pass();
    const record = await recordOf(w, erasureId);
    assert.deepEqual([record.step, record.last_failure, record.finished], [stepsBefore('texts'), 'masker_unavailable', false]);
    const name = async () => (await s.sql<Array<{ name: string }>>`SELECT cluster_name AS name FROM core.clusters WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`)[0]!.name;
    assert.equal(await name(), 'TEST Yard of Avery Quill');
    const clock = { at: record.available_at.getTime() };
    await untilEnded(t, w, erasureId, runner(t, masker, () => clock.at), clock);
    assert.deepEqual([(await recordOf(w, erasureId)).finished, await name()], [true, 'TEST Yard of [REDACTED]']);
});

// @lesson -- red with a lost book taken for the masker's refusal (erasureMaterial.ts, underOperation; erasureRunner.ts, `beside`): a masker started again during
// her reading, its book of the administrators' texts gone, put her erasure off as masker_refused, its pause doubling; red with the reading begun again under its
// own id: the masker answered a rewrite of parts it never read.
test('a reading of the other names whose book the masker lost is begun again under an operation of its own, every part handed again: the erasure ends, put off for no failure of the masker, the administrator\'s text rewritten', async (t) => {
    const { w, admin } = await planted();
    await s.sql`UPDATE core.clusters SET cluster_name = 'TEST Yard of Avery Quill' WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
    await s.sql`UPDATE core.passages SET erasure_keys = ARRAY[${`ek1_${'a2'.repeat(32)}`}] WHERE project_id = ${w.projectId} AND cardinality(erasure_keys) = 0`;
    const erasureId = `era_${'6d'.repeat(16)}`;
    await confirmed(w, admin, HER, erasureId);
    const { masker } = maskerDouble();
    const parts: Array<readonly [string, number]> = [];
    let lost = 1;
    const losing: ErasureRunnerOptions['masker'] = { ...masker,
        async erasureOthers(request, ...rest) {
            parts.push([request.operation, request.part]);
            return masker.erasureOthers(request, ...rest);
        },
        async erasureRewrite(request, ...rest) {
            if (request.staged !== null && lost > 0) {
                lost -= 1;
                throw new MaskerRefused('step_parts_missing');
            }
            return masker.erasureRewrite(request, ...rest);
        } };
    // Put off, if at all, at the step of the Spaces alone, for its upkeep (passedUntil): never for the book the masker lost.
    const clock = { at: AT.getTime() + 10_000 };
    await untilEnded(t, w, erasureId, runner(t, losing, () => clock.at), clock);
    const operations = [...new Set(parts.map(([operation]) => operation))];
    const of = (operation: string) => parts.flatMap(([one, part]) => (one === operation ? [part] : []));
    assert.deepEqual([(await recordOf(w, erasureId)).finished, lost, operations.length > 1], [true, 0, true], 'ended, its reading begun again under another operation');
    assert.ok(of(operations[0]!).length > 1, 'the control: its texts registered and its keys handed');
    assert.deepEqual(of(operations[1]!), of(operations[0]!), 'every part handed again');
    const [{ name }] = await s.sql<Array<{ name: string }>>`SELECT cluster_name AS name FROM core.clusters WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
    assert.equal(name, 'TEST Yard of [REDACTED]');
});

// @lesson -- red with a rewrite naming her keys, or every identity of hers, for her names (erasureRunner.ts, `names`): the masker's line counted her pieces' keys
// by two a name, or by her e-mail too; and red where her handles compile with no count of her names, which a runner would then make up beside the one it kept.
test('each rewrite of her erasure names as many names as her handles answered keys for, her e-mail none, every attempt reading the count her record keeps; her handles with no count a type error', async (t) => {
    const { w, admin } = await planted();
    const erasureId = `era_${'6e'.repeat(16)}`;
    await confirmed(w, admin, HER, erasureId);
    const { masker } = maskerDouble();
    const named: unknown[] = [];
    let down = true;
    // Two keys a name, as the masker answers them, her other name's with its own; her first rewrite refused, once her handles are kept.
    const keyed: ErasureRunnerOptions['masker'] = { ...masker,
        async erasureHandles(request, ...rest) {
            const answer = await masker.erasureHandles(request, ...rest);
            return { identities: answer.identities.map((i) => (i.id === HER ? { ...i, erasureKeys: [HER_KEY, `ek1_${'e6'.repeat(32)}`] }
                : i.id === HER2 ? { id: i.id, erasureKeys: [`ek1_${'e7'.repeat(32)}`, `ek1_${'e8'.repeat(32)}`], pieceKeys: [`ec1_${'f7'.repeat(32)}`] } : i)) };
        },
        async erasureRewrite(request, ...rest) {
            named.push(request.names);
            if (down) {
                down = false;
                throw new MaskerUnavailable();
            }
            return masker.erasureRewrite(request, ...rest);
        } };
    await runner(t, keyed).pass();
    const [kept] = await s.sql<Array<{ names: number }>>`SELECT (handles ->> 'names')::int AS names FROM core.person_erasures WHERE project_id = ${w.projectId} AND erasure_id = ${erasureId}`;
    assert.deepEqual([kept!.names, named], [2, [2]], 'her two names kept with her handles, her e-mail none, and the rewrite naming them');
    // Her next attempts, past her handles' step, read the count off her record.
    const clock = { at: (await recordOf(w, erasureId)).available_at.getTime() };
    await untilEnded(t, w, erasureId, runner(t, keyed, () => clock.at), clock);
    assert.ok(named.length > 1 && named.every((names) => names === 2), `every rewrite naming her two names: ${JSON.stringify(named)}`);
    assert.equal((await recordOf(w, erasureId)).finished, true);
    // @ts-expect-error -- her handles with no count of her names
    const uncounted: NonNullable<ClaimedErasure['handles']> = { tags: [], erasureKeys: [HER_KEY], pieceKeys: [] };
    assert.deepEqual(uncounted.erasureKeys, [HER_KEY]);
});

test('the stores\' step keeps its report in the transaction of what it did: its lease taken over before its end, nothing of it stays', async (t) => {
    const { w, admin } = await planted();
    const erasureId = `era_${'5'.repeat(32)}`;
    await confirmed(w, admin, HER, erasureId);
    const { masker } = maskerDouble();
    // Another runner takes the lease while the masker reads her name for the stores' step, before its transaction.
    const takenOver: ErasureRunnerOptions['masker'] = {
        ...masker,
        async erasureRewrite(request, signal) {
            await s.sql`UPDATE core.person_erasures SET lease_id = gen_random_uuid() WHERE project_id = ${w.projectId} AND erasure_id = ${erasureId}`;
            return masker.erasureRewrite(request, signal);
        },
    };
    assert.equal(await runner(t, takenOver).pass(), 1);
    const record = await recordOf(w, erasureId);
    assert.deepEqual([record.step, record.finished], [1, false], 'the record says the stores\' step is not done');
    const left = await standingIn(s, HER_NEEDLES, w.projectId);
    assert.ok(left.includes('passages.tags') && left.includes('passages.erasure_keys'), 'and her rows stand as they did: the step wrote nothing');
});

/** `pages` documents of nobody's beside her, each of some 18,000 characters: what a reading of the project's texts asks the masker a call each for. */
async function yards(w: StageWorld, pages: number): Promise<void> {
    for (let i = 0; i < pages; i++) {
        const page = await receive(s, w, { content: Array.from({ length: 16 }, (_, n) => `TEST The yard ${i}.${n}, ${'its gate and its wall '.repeat(50)}`.trim()).join('\n\n') });
        const [one] = await claimed(s, [stageJob(page, 1)]);
        assert.equal((await runStageOne(firstPorts(w, s.db, embedder()), one!)).kind, 'committed');
        await s.sql`DELETE FROM core.ingest_jobs WHERE state = 'queued'`;
    }
}
const LEASE_MS = 60_000;
/** A runner under a lease of LEASE_MS by `clock`, closed at the end of its lesson. */
const leased = (t: TestContext, masker: ErasureRunnerOptions['masker'], clock: { at: number }, db: DatabaseHandle['db'] = s.db) => {
    const made = createErasureRunner({ changeOwners: TEST_CHANGE_OWNERS, database: { db } as DatabaseHandle, masker, now: () => clock.at, leaseMs: LEASE_MS });
    t.after(() => made.close());
    return made;
};

// @lesson -- red with the lease held from its claim alone (erasureRunner.ts, held): a reading of a project longer than one lease is taken by a second runner while the first goes on with
// it, each at its turn, and neither ends; and red with it renewed at a lot's end alone (readTexts), a lot of many calls being longer than a lease.
test('an erasure whose reading of its project lasts many leases ends at its first attempt, a second runner asking for it at each call of the masker and never taking it', async (t) => {
    const { w, admin } = await planted();
    await yards(w, 12);
    const erasureId = `era_${'6a'.repeat(16)}`;
    await confirmed(w, admin, HER, erasureId);
    const start = AT.getTime() + 10_000;
    const clock = { at: start };
    const { masker } = maskerDouble();
    let taken = 0;
    const second = leased(t, masker, clock);
    const first = leased(t, { ...masker, async erasureRewrite(request, signal) {
        // A call of half a lease.
        clock.at += LEASE_MS / 2;
        taken += await second.pass();
        return masker.erasureRewrite(request, signal);
    } }, clock);
    await passedUntil(t, s, w.projectId, [erasureId], () => first.pass(), clock);
    assert.ok(clock.at - start > 5 * LEASE_MS, `the control: ${(clock.at - start) / LEASE_MS} leases long`);
    const done = await recordOf(w, erasureId);
    assert.deepEqual([done.finished, taken], [true, 0]);
    assert.deepEqual(await standingIn(s, HER_NEEDLES, w.projectId), []);
});

// @lesson -- red with the record left to a claim while the transaction of a step lives (personErasureRecord.ts, holdErasure): past the lease a second runner took the erasure, waited for the
// first's mark to its statement's bound, and the first, its lease gone, undid all it had done at its last statement.
test('a step whose one transaction outlasts the lease is taken by no other runner while it lives, and is kept at its end', async (t) => {
    const { w, admin } = await planted();
    const erasureId = `era_${'6b'.repeat(16)}`;
    await confirmed(w, admin, HER, erasureId);
    const clock = { at: AT.getTime() + 10_000 };
    const { masker } = maskerDouble();
    const second = leased(t, masker, clock);
    const asked: number[] = [];
    const long: ErasureRunnerOptions['masker'] = { ...masker, async erasureRewrite(request, signal) {
        if (asked.length === 0 && request.texts.some(({ text }) => text.includes('signed at last'))) {
            assert.ok(await markTaken(s, w.projectId), 'the control: under the mark');
            clock.at += 3 * LEASE_MS;
            asked.push(await second.pass());
        }
        return masker.erasureRewrite(request, signal);
    } };
    // A text that changes once the masker has read it ahead is asked again under the project's mark, where this call lasts three leases.
    const changed = aheadOf(s.db, 2, async () => { await s.sql`UPDATE core.passages SET text = replace(text, 'signed.', 'signed at last.') WHERE project_id = ${w.projectId}`; });
    const first = leased(t, long, clock, changed);
    const mark = await markOf(s, w);
    assert.equal(await first.pass(), 1);
    assert.deepEqual(asked, [0], 'not taken');
    const { step, attempts, last_failure } = await recordOf(w, erasureId);
    assert.ok(step > stepsBefore('stores') && attempts === 1, `past the stores\' step at its first attempt: ${step}, ${last_failure}`);
    assert.ok(Number(await markOf(s, w)) - Number(mark) <= 2, 'the mark moved by each step\'s transaction once');
});

// @lesson -- red with where a reading stands left to the attempt (erasureRunner.ts, readTexts; personErasureRecord.ts, keepProgress): a masker that stops once an hour has a project of two
// hours read again from its start for ever; red with what it found by then left to it: the erasure ends with that text as it was.
test('a reading stopped by the masker goes on at the next attempt from where its record says it stood, with what it had found: no text it had read is read again', async (t) => {
    const { w, admin } = await planted();
    await yards(w, 2);
    const page = await receive(s, w, { content: 'TEST A note of Avery Quill, unread.' });
    const [one] = await claimed(s, [stageJob(page, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, embedder()), one!)).kind, 'committed');
    await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: 'TEST When is the yard swept?', answer: 'TEST In March.' }]);
    const erasureId = `era_${'6c'.repeat(16)}`;
    await confirmed(w, admin, HER, erasureId);
    const clock = { at: AT.getTime() + 10_000 };
    const { masker } = maskerDouble();
    const attempts: string[][] = [];
    let stopped = false;
    const made = leased(t, { ...masker, async erasureRewrite(request, signal) {
        const texts = request.texts.map(({ text }) => text);
        attempts.at(-1)!.push(...texts);
        if (!stopped && texts.includes('TEST When is the yard swept?')) {
            stopped = true;
            throw new MaskerUnavailable();
        }
        return masker.erasureRewrite(request, signal);
    } }, clock);
    attempts.push([]);
    assert.equal(await made.pass(), 1);
    const at = await recordOf(w, erasureId);
    assert.deepEqual([at.step, at.last_failure, attempts[0]!.filter((text) => text.startsWith('TEST The yard')).length], [stepsBefore('texts'), 'masker_unavailable', 32], 'the control: stopped at the threads, every passage read');
    clock.at = at.available_at.getTime();
    attempts.push([]);
    await passedUntil(t, s, w.projectId, [erasureId], () => made.pass(), clock);
    assert.deepEqual(attempts.slice(1).flat().filter((text) => text.startsWith('TEST The yard')), [], 'nothing of the passages again');
    assert.ok(attempts[1]!.includes('TEST When is the yard swept?'), 'the control: the thread it stopped at');
    assert.deepEqual((await s.sql`SELECT text FROM core.passages WHERE project_id = ${w.projectId} AND document_id = ${page.documentId}`).map((row) => row.text), ['TEST A note of [REDACTED], unread.']);
});

// @lesson -- red with a runner whose lease was taken over going on with its reading (personErasureRecord.ts, heldAt): the masker reads a project twice at once, for a place no record keeps.
test('a runner whose lease another took during a call of the masker writes nothing more of that reading: the other ends the erasure', async (t) => {
    const { w, admin } = await planted();
    await yards(w, 3);
    const erasureId = `era_${'6d'.repeat(16)}`;
    await confirmed(w, admin, HER, erasureId);
    const clock = { at: AT.getTime() + 10_000 };
    const { masker } = maskerDouble();
    const second = leased(t, masker, clock);
    let [over, later] = [false, 0];
    const seen: unknown[] = [];
    const first = leased(t, { ...masker, async erasureRewrite(request, signal) {
        if (over) later += 1;
        if (!over && request.texts.some(({ text }) => text.startsWith('TEST The yard'))) {
            over = true;
            clock.at += LEASE_MS;
            assert.equal(await second.pass(), 1, 'the control: past its end, the lease is another\'s');
            seen.push((await recordOf(w, erasureId)).step);
        }
        return masker.erasureRewrite(request, signal);
    } }, clock);
    assert.equal(await first.pass(), 1);
    const record = await recordOf(w, erasureId);
    assert.deepEqual([record.attempts, [record.step], later], [2, seen, 0], 'the second\'s attempt, its record as it left it, and no call of the first\'s after it');
});

// @lesson -- red with the writes sealed again counted by no one (erasureRunner.ts, Resealed): a masker that stopped at a write of a person's thousands had them all sealed again from the first.
test('the writes an attempt sealed again are sealed once: the one after it goes on from the first that was not', async (t) => {
    const { w, admin } = await planted();
    const erasureId = `era_${'6e'.repeat(16)}`;
    await confirmed(w, admin, HER, erasureId);
    const clock = { at: AT.getTime() + 10_000 };
    const { masker } = maskerDouble();
    const sealed: string[] = [];
    const made = leased(t, { ...masker, async erasureReseal(request, signal) {
        sealed.push(request.namespace);
        if (sealed.length === 2) throw new MaskerUnavailable();
        return masker.erasureReseal(request, signal);
    } }, clock);
    assert.equal(await made.pass(), 1);
    const at = await recordOf(w, erasureId);
    assert.deepEqual([at.step, at.last_failure, sealed.length], [stepsBefore('dictionaries'), 'masker_unavailable', 2], 'the control: stopped at its second write');
    clock.at = at.available_at.getTime();
    await passedUntil(t, s, w.projectId, [erasureId], () => made.pass(), clock);
    assert.equal(sealed.filter((ns) => ns === sealed[0]).length, 1, `the first once: ${sealed.join(', ')}`);
    assert.deepEqual(sealed[2], sealed[1], 'the one it stopped at, first at the next attempt');
});

test('two erasures of one project at once: the second waits for the first, both end, and neither takes another\'s row', async (t) => {
    const { w, admin } = await planted();
    await confirmed(w, admin, HER, `era_${'3'.repeat(32)}`);
    await confirmed(w, admin, CARL, `era_${'4'.repeat(32)}`, [CARL]);
    const { masker } = maskerDouble();
    const clock = { at: AT.getTime() + 10_000 };
    const [a, b] = [runner(t, masker, () => clock.at), runner(t, masker, () => clock.at)];
    // Both at once, then each again -- joining a pass its timer started -- until neither takes one: whichever runner takes the second.
    let together = true;
    const both = async () => {
        let taken = together ? (await Promise.all([a.pass(), b.pass()])).reduce((sum, n) => sum + n, 0) : 0;
        together = false;
        for (let more = 1; more > 0; taken += more) more = (await a.pass()) + (await b.pass());
        return taken;
    };
    const { taken, putOff } = await passedUntil(t, s, w.projectId, [`era_${'3'.repeat(32)}`, `era_${'4'.repeat(32)}`], both, clock);
    assert.equal(taken, 2 + putOff, 'each taken once, and once more after each put-off of its step of the Spaces');
    assert.deepEqual(await standingIn(s, [...HER_NEEDLES, CARL], w.projectId), []);
    assert.ok((await standingIn(s, [BO], w.projectId)).includes('passages.tags'), 'Bo, neither of theirs, stays');
});

/** Every erasure a runner may take at AT's ten seconds, claimed one after another for a minute: those of the worlds' projects, in the order taken. */
async function claimedOf(...worlds: readonly StageWorld[]): Promise<ClaimedErasure[]> {
    const all: ClaimedErasure[] = [];
    const next = () => claimPersonErasure(s.db, AT.getTime() + 10_000, randomUUID(), 60_000);
    for (let claim = await next(); claim !== null; claim = await next()) if (worlds.some((w) => w.projectId === claim!.projectId)) all.push(claim);
    return all;
}

// @lesson -- red with a project's erasures by identity taken side by side (personErasureRecord.ts, WAITS_FOR_AN_OLDER): two rewrote its rows and its classes
// at once; and red with one held past the older's identities' step, behind whatever that one waits for then.
test('a project\'s erasure is taken only once every older one of it has taken her rows and her identities: the next claim takes another project\'s, never its second; then its second', async () => {
    const [one, other] = [await planted(), await planted()];
    const ids = { first: `era_${'6'.repeat(32)}`, second: `era_${'7'.repeat(32)}`, others: `era_${'8'.repeat(32)}` };
    await confirmed(one.w, one.admin, HER, ids.first);
    await confirmed(one.w, one.admin, CARL, ids.second, [CARL]);
    await confirmed(other.w, other.admin, HER, ids.others);
    const taken = async () => (await claimedOf(one.w, other.w)).map((claim) => claim.erasureId);
    const done = (step: ErasureStep) => s.sql`UPDATE core.person_erasures SET step = ${stepsBefore(step)} WHERE project_id = ${one.w.projectId} AND erasure_id = ${ids.first}`;
    assert.deepEqual(await taken(), [ids.first, ids.others], 'the second of the first project waits for the first');
    await done('registry');
    assert.deepEqual(await taken(), [], 'her rows taken, her identities not yet');
    await done('dictionaries');
    assert.deepEqual(await taken(), [ids.second], 'her identities gone: the second no more behind it');
});

// @lesson -- two erasures of one project, the first let go with a pause: the second waits for it, and the runner's timer is armed for the
// first's instant, so that while none can be taken it sends no query -- one claim that takes none and one read of the next instant, then
// nothing over the window. Red with the next instant read of every erasure not ended: the second's, already past, read again and again.
test('while a project\'s second erasure waits for its first, put off, the runner sends one claim and one read of the next instant, then no query', async (t) => {
    const { w, admin } = await planted();
    await confirmed(w, admin, HER, `era_${'d'.repeat(32)}`, [HER]);
    await confirmed(w, admin, CARL, `era_${'e'.repeat(32)}`, [CARL]);
    const now = AT.getTime() + 10_000;
    const first = await claimPersonErasure(s.db, now, randomUUID(), 60_000);
    assert.equal(first?.erasureId, `era_${'d'.repeat(32)}`, 'the control: the project\'s first taken');
    await releasePersonErasure(s.db, first!, 'statement', now + 60_000);
    t.after(async () => { await s.sql`DELETE FROM core.person_erasures WHERE project_id = ${w.projectId}`; });
    const client = watched(s.db);
    const waiting = createErasureRunner({ changeOwners: TEST_CHANGE_OWNERS, database: { db: client.db } as DatabaseHandle, masker: maskerDouble().masker, now: () => now });
    t.after(() => waiting.close());
    assert.equal(await waiting.pass(), 0, 'none taken: the first put off, the second after it');
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    assert.deepEqual(client.sent, ['UPDATE', 'SELECT'], 'one claim and one read of the next instant, then none over the window');
});

// @lesson -- red with the account's step passed where identities are named too (erasureRunner.ts, afterIdentities): the erasure ended, erased, with every document,
// job and memory id she wrote still there.
test('an erasure by her identities and her account takes what names her and what she wrote: it waits for the requests begun before, and its end names the generation published at its first try', async (t) => {
    const { w, admin } = await planted();
    const erasureId = `era_${'ab'.repeat(16)}`;
    await receive(s, w, { content: `TEST ${tag('PERSON', CARL)} heard what I said of myself.` });
    await confirmed(w, admin, HER, erasureId, undefined, w.writer);
    const clock = { at: AT.getTime() + 10_000 };
    const derived = async () => (await s.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.document_changes WHERE project_id = ${w.projectId}
        AND owner_id = ${TEST_CHANGE_OWNERS({ kind: 'subject', id: w.writer })}`)[0]!.n;
    assert.equal(await derived(), 2, 'the control: her documents\' change rows under the owner derived of her');
    const made = runner(t, maskerDouble().masker, () => clock.at);
    assert.equal(await made.pass(), 1);
    const waiting = await recordOf(w, erasureId);
    assert.deepEqual([waiting.step, waiting.last_failure], [stepsBefore('account'), 'requests_in_flight']);
    assert.deepEqual(await standingIn(s, HER_NEEDLES, w.projectId), ['person_erasures.handles', 'person_erasures.identities', 'person_erasures.identity', 'person_erasures.report'],
        'what names her gone but on the record');
    const hers = async () => (await s.sql<Array<{ n: number[] }>>`SELECT ARRAY[(SELECT count(*)::int FROM core.documents WHERE project_id = ${w.projectId} AND owner_id = ${w.writer}),
        (SELECT count(*)::int FROM core.ingest_jobs WHERE project_id = ${w.projectId} AND owner_id = ${w.writer}), (SELECT count(*)::int FROM core.memory_ids WHERE project_id = ${w.projectId} AND owner_id = ${w.writer})] AS n`)[0]!.n;
    assert.deepEqual(await hers(), [0, 0, 0], 'what she wrote taken');
    // @lesson -- red with her account's writer named by her subject (erasureRunner.ts, eraseByAccount, writerOf): her tombstones kept under her owner.
    assert.equal(await derived(), 0, 'no change row under the owner derived of her');
    const [published] = await s.sql<Array<{ generation: number }>>`SELECT max(generation)::int AS generation FROM core.identity_generations WHERE project_id = ${w.projectId}`;
    clock.at = waiting.available_at.getTime();
    await untilEnded(t, w, erasureId, made, clock);
    const { generation, accountDocuments, identities } = (await recordOf(w, erasureId)).outcome as Record<string, unknown>;
    assert.deepEqual([generation, accountDocuments, (identities as number) > 1], [published!.generation, 3, true]);
});

// @lesson -- red with an instant due already armed at once (schedule.ts, arm): the claim skips the row the other transaction holds, the next
// instant read is that row's, past already, and the runner claims and reads again and again while it is held; red with the claim waiting on
// the row (personErasureRecord.ts, claimPersonErasure, SKIP LOCKED): no other erasure is taken meanwhile.
test('an erasure due whose row another transaction holds is neither waited for nor looked at again at once: one claim and one read of the next instant, then no query; its row let go, the next pass takes it', async (t) => {
    const { w, admin } = await planted();
    const erasureId = `era_${'b'.repeat(32)}`;
    await confirmed(w, admin, HER, erasureId, [HER]);
    const holder = await s.sql.reserve();
    t.after(async () => { await holder`ROLLBACK`.catch(() => {}); holder.release(); });
    await holder`BEGIN`;
    await holder`SELECT 1 FROM core.person_erasures WHERE project_id = ${w.projectId} FOR UPDATE`;
    const client = watched(s.db);
    const clock = { at: AT.getTime() + 10_000 };
    const waiting = createErasureRunner({ changeOwners: TEST_CHANGE_OWNERS, database: { db: client.db } as DatabaseHandle, masker: maskerDouble().masker, now: () => clock.at });
    t.after(() => waiting.close());
    const passing = waiting.pass();
    const waited = lockWaits(t, s, 1, 'the claim, on the row held', passing).then(() => 'waits' as const, () => 'ended' as const);
    assert.equal(await Promise.race([waited, passing.then(() => 'ended' as const)]), 'ended', 'the claim skips the row held');
    assert.equal(await passing, 0, 'none taken');
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    assert.deepEqual(client.sent, ['UPDATE', 'SELECT'], 'one claim and one read of the next instant, then none over the window');
    await holder`COMMIT`;
    assert.equal(await waiting.pass(), 1, 'its row let go, taken');
    await untilEnded(t, w, erasureId, waiting, clock);
});

/** Her values taken out of every Space of the project, as a purge that kept nothing leaves her identity: those of `ids`. */
const valueless = (w: StageWorld, ...ids: readonly string[]) => s.sql`DELETE FROM core.entity_values WHERE project_id = ${w.projectId} AND entity_id = ANY(${[...ids]})`;

// @lesson -- red with an erasure that goes on without the keys of a name of hers (erasureRunner.ts, eraseByIdentities, ErasureHandlesMissing): it ended,
// her name in clear where it stood, its key on its row; red with its handles recorded without that name's, which its next tries went by.
test('a name of hers with no sealed canonical left, in a Space or kept, stops her erasure before it touches a row: not done, handles_missing where its state is read, tried again after its pause; once a page names her anew it goes to its end', async (t) => {
    const { w, admin } = await planted();
    const erasureId = `era_${'13'.repeat(16)}`;
    await confirmed(w, admin, HER, erasureId);
    await valueless(w, HER);
    const rows = async () => { const all = await everyRow(s, w.projectId); all.delete('person_erasures'); return all; };
    const before = await rows();
    const { calls, confirmed: asked, masker } = maskerDouble();
    const clock = { at: AT.getTime() + 10_000 };
    const made = runner(t, masker, () => clock.at);
    for (let attempts = 1; attempts <= 2; attempts += 1) {
        assert.equal(await made.pass(), 1);
        const record = await recordOf(w, erasureId);
        assert.deepEqual([record.step, record.finished, record.attempts, record.last_failure, record.available_at.getTime() - clock.at], [0, false, attempts, 'handles_missing', pauseOf(attempts)]);
        assert.deepEqual(await rows(), before, 'no row of the stores nor of the registry touched');
        clock.at = record.available_at.getTime();
    }
    assert.deepEqual([calls, (await s.sql`SELECT 1 FROM core.person_erasures WHERE erasure_id = ${erasureId} AND handles IS NULL`).length], [{ handles: 0, rewrite: 0, reseal: 0, forget: 0 }, 1],
        'the masker asked nothing, and no handle recorded');
    const read = await readPersonErasure(s.db, await sessionProof(s, admin, 'admin', AT.getTime()), w.projectId, erasureId);
    assert.deepEqual([read.erasure?.lastFailure, read.erasure?.finishedAt], ['handles_missing', null], 'what an administrator reads of it');
    await namingHerAgain(w, 'signed again');
    await untilEnded(t, w, erasureId, made, clock);
    assert.deepEqual([asked.length, await standingIn(s, HER_NEEDLES, w.projectId)], [1, []]);
});

// @lesson -- red with a name kept keyless taken for one whose canonical is missing (erasureRunner.ts, eraseByIdentities, keyless): her erasure
// waited for good, handles_missing, for the key of a name no text of the project held a key of when its canonical went; red with that row read as
// none (erasureMaterial.ts, readHandleMaterial, keyless).
test('a name of hers kept keyless -- its canonical gone for want of a text that keys it -- stops nothing: her erasure goes past her handles, the masker asked for her other identities alone, and the row goes with her identity', async (t) => {
    const { w, admin } = await planted();
    const erasureId = `era_${'1c'.repeat(16)}`;
    await confirmed(w, admin, HER, erasureId);
    await valueless(w, HER);
    await s.sql`INSERT INTO core.entity_canonicals (project_id, entity_id, sealed, checked) VALUES (${w.projectId}, ${HER}, NULL, 0)`;
    const { confirmed: asked, masker } = maskerDouble();
    const clock = { at: AT.getTime() + 10_000 };
    const made = runner(t, masker, () => clock.at);
    assert.equal(await made.pass(), 1);
    const first = await recordOf(w, erasureId);
    assert.deepEqual([first.step > 0, first.last_failure === 'handles_missing'], [true, false], 'past her handles, no name of hers missing');
    await untilEnded(t, w, erasureId, made, clock);
    assert.deepEqual(asked.map((identities) => identities.map(({ id: one }) => one)), [[HER2, MAIL]]);
    assert.deepEqual([await standingIn(s, [HER, HER2, MAIL], w.projectId), (await s.sql`SELECT 1 FROM core.entity_canonicals WHERE project_id = ${w.projectId}`).length], [[], 0]);
});

// @lesson -- red with an erasure's rewriting counted among no deletion of its project's texts as it is made (storeErasure.ts, erasePersonRows' walk,
// `counted`): a name kept past its Space whose last key her rewriting took stays sealed while her erasure waits for its Spaces' upkeep, no check owed;
// and red with its end counting one more (personErasureRecord.ts, endPersonErasure): it takes no text, and owes a check for none.
test('an erasure counts one deletion of its project\'s texts at its stores\' step, which a check of the names the project keeps past their Spaces goes by, and none at its end', async (t) => {
    const { w, admin } = await planted();
    const erasureId = `era_${'1d'.repeat(16)}`;
    await confirmed(w, admin, HER, erasureId);
    const counted = async () => Number((await s.sql<Array<{ deletions: string }>>`SELECT deletions FROM core.identity_steps WHERE project_id = ${w.projectId}`)[0]!.deletions);
    const before = await counted();
    const { masker } = maskerDouble();
    const clock = { at: AT.getTime() + 10_000 };
    const made = runner(t, masker, () => clock.at);
    assert.equal(await made.pass(), 1);
    const waiting = await recordOf(w, erasureId);
    assert.deepEqual([waiting.finished, waiting.last_failure, await counted()], [false, 'upkeep_pending', before + 1], 'counted as her rows were rewritten, its Spaces\' upkeep still owed');
    await untilEnded(t, w, erasureId, made, clock);
    assert.deepEqual([(await recordOf(w, erasureId)).finished, await counted()], [true, before + 1]);
});

// @lesson -- red with an erasure stopped for an identity of hers the registry does not hold, or for an e-mail's with no value (erasureRunner.ts,
// eraseByIdentities; erasureMaterial.ts, readHandleMaterial, `name`): no key is made of either, a tag is all that finds them, and it waited for good.
test('an e-mail of hers with no value left, and an identity of hers an older erasure took, stop nothing: her erasure ends, the masker asked for the name left alone', async (t) => {
    const { w, admin } = await planted();
    const erasureId = `era_${'14'.repeat(16)}`;
    await confirmed(w, admin, HER, erasureId);
    await valueless(w, MAIL);
    await s.sql`DELETE FROM core.entity_identity WHERE project_id = ${w.projectId} AND entity_id = ${HER2}`;
    const { confirmed: asked, masker } = maskerDouble();
    const clock = { at: AT.getTime() + 10_000 };
    await untilEnded(t, w, erasureId, runner(t, masker, () => clock.at), clock);
    assert.deepEqual([asked.map((identities) => identities.map(({ id: one }) => one)), await standingIn(s, HER_NEEDLES.filter((needle) => needle !== HER2), w.projectId)], [[[HER]], []]);
});

// @lesson -- red with what a purge kept never read (erasureMaterial.ts, readHandleMaterial): her erasure never ends; red with it read before a value a
// Space holds, whose wraps are the ones in service.
test('a name of hers no Space holds is confirmed from the canonical a purge kept, one a Space holds from its value, kept or not; both go with her identities', async (t) => {
    const { w, admin } = await planted();
    const erasureId = `era_${'15'.repeat(16)}`;
    await confirmed(w, admin, HER, erasureId);
    await valueless(w, HER);
    for (const one of [HER, HER2, BO]) {
        await s.sql`INSERT INTO core.entity_canonicals (project_id, entity_id, sealed, checked) VALUES (${w.projectId}, ${one}, ${Buffer.from(keptRow(one), 'base64url')}, 0)`;
    }
    const { confirmed: asked, masker } = maskerDouble();
    const clock = { at: AT.getTime() + 10_000 };
    await untilEnded(t, w, erasureId, runner(t, masker, () => clock.at), clock);
    const value = Buffer.from(blobUnder(0)).toString('base64url');
    assert.deepEqual(asked, [[{ id: HER, type: 'PERSON', commitment: commitmentOf(HER), kept: keptRow(HER) },
        { id: HER2, type: 'PERSON', commitment: commitmentOf(HER2), space: w.clusterId, value, wraps: [] }, { id: MAIL, type: 'EMAIL', commitment: commitmentOf(MAIL), space: w.clusterId, value, wraps: [] }]]);
    assert.deepEqual((await s.sql<{ entity_id: string }[]>`SELECT entity_id FROM core.entity_canonicals WHERE project_id = ${w.projectId}`).map((row) => row.entity_id), [BO], 'another\'s stays');
});

// @lesson -- red with the value a held page carries never read (erasureMaterial.ts, readHandleMaterial): one named by a page of a version not whole alone
// waited for its first stage, which may never come, her name in that page meanwhile; and red with it read before the registry's own.
test('a name of hers that only a page held for its version carries a value of is confirmed from that one, one a Space holds from the Space\'s: the page ends with her erasure', async (t) => {
    const { w, admin } = await planted();
    const erasureId = `era_${'1b'.repeat(16)}`;
    const annex: StageWorld = { ...w, clusterId: 'annex' };
    await searchWorld(s).space(w.projectId, annex.clusterId);
    await searchWorld(s).member(w.projectId, annex.clusterId, w.writer);
    const page = await receive(s, annex, { content: `TEST ${tag('PERSON', HER)} met ${tag('PERSON', HER2)}.`, page: { sourceDoc: `pdf_${'7'.repeat(16)}`, number: 1, version: '7e'.repeat(16), pages: '1-2' } });
    await confirmed(w, admin, HER, erasureId);
    await valueless(w, HER);
    const { confirmed: asked, masker } = maskerDouble();
    const clock = { at: AT.getTime() + 10_000 };
    await untilEnded(t, w, erasureId, runner(t, masker, () => clock.at), clock);
    const from = (one: string, type: string, space: string) => ({ id: one, type, commitment: commitmentOf(one), space, value: Buffer.from(blobUnder(0)).toString('base64url'), wraps: [] });
    assert.deepEqual(asked, [[from(HER, 'PERSON', annex.clusterId), from(HER2, 'PERSON', w.clusterId), from(MAIL, 'EMAIL', w.clusterId)]]);
    assert.deepEqual((await s.sql`SELECT state, sealed FROM core.ingest_jobs WHERE job_id = ${page.jobId}`).map((job) => [job.state, job.sealed]), [['refused', null]]);
    assert.deepEqual(await standingIn(s, HER_NEEDLES, w.projectId), []);
});

// @lesson -- red with an erasure put off for a name with no sealed canonical left holding up the others of its project (personErasureRecord.ts,
// WAITS_FOR_AN_OLDER): what it waits for may never come, and no person of the project is erased after it.
test('an erasure put off for a name with no sealed canonical left holds up no other of its project: a younger one is taken and ends; the older goes on in its turn once a page names her anew', async (t) => {
    const { w, admin } = await planted();
    const [older, younger] = [`era_${'16'.repeat(16)}`, `era_${'17'.repeat(16)}`];
    await confirmed(w, admin, HER, older, [HER]);
    await confirmed(w, admin, CARL, younger, [CARL]);
    await valueless(w, HER);
    const { masker } = maskerDouble();
    const clock = { at: AT.getTime() + 10_000 };
    const made = runner(t, masker, () => clock.at);
    assert.equal(await made.pass(), 2, 'both taken in one pass');
    assert.deepEqual([(await recordOf(w, older)).last_failure, (await recordOf(w, younger)).step >= stepsBefore('dictionaries')], ['handles_missing', true]);
    await namingHerAgain(w, 'came back');
    clock.at = (await recordOf(w, older)).available_at.getTime();
    await passedUntil(t, s, w.projectId, [older, younger], () => made.pass(), clock);
    assert.deepEqual(await standingIn(s, [HER, CARL], w.projectId), []);
});

// @lesson -- red with an erasure put off for a name taken at its age's turn (personErasureRecord.ts, WAITS_FOR_AN_OLDER, putOffForAName): named anew, it
// rewrote its project's rows beside a younger one at work; and red with it holding none while a runner has it, the same from the other side.
test('an erasure put off for a name with no sealed canonical left and another of its project are never at work at once: it waits for every one not so put off, and once a runner has it the others wait for it', async () => {
    const { w, admin } = await planted();
    const [older, younger, youngest] = ['18', '19', '1a'].map((two) => `era_${two.repeat(16)}`) as [string, string, string];
    await confirmed(w, admin, HER, older, [HER]);
    await confirmed(w, admin, CARL, younger, [CARL]);
    const taken = async () => (await claimedOf(w)).map((claim) => claim.erasureId);
    const [first] = await claimedOf(w);
    assert.equal(first?.erasureId, older, 'the control: the older taken first, the younger after it');
    await releasePersonErasure(s.db, first!, 'handles_missing', AT.getTime());
    assert.deepEqual(await taken(), [younger], 'the younger at work, the older, due, behind it');
    await s.sql`UPDATE core.person_erasures SET step = ${stepsBefore('dictionaries')} WHERE erasure_id = ${younger}`;
    const [again] = await claimedOf(w);
    assert.equal(again?.erasureId, older, 'its turn once no other is at those steps');
    await confirmed(w, admin, BO, youngest, [BO]);
    assert.deepEqual(await taken(), [], 'one confirmed meanwhile waits for it while a runner has it');
    await releasePersonErasure(s.db, again!, 'handles_missing', AT.getTime());
    assert.deepEqual(await taken(), [youngest]);
});

// @lesson -- red with two erasures put off for a name holding none of each other (personErasureRecord.ts, WAITS_FOR_AN_OLDER): two claims side by side took
// both, which a page naming them anew sets to rewrite the project's rows and classes at once; red with them taken by age alone: the later due waited.
test('of two erasures of a project put off for a name, two claims side by side take the first due alone, the other waiting before its lease commits; once that one is put off again the other is taken', async () => {
    const { w, admin } = await planted();
    const [older, younger] = ['1c', '1d'].map((two) => `era_${two.repeat(16)}`) as [string, string];
    await confirmed(w, admin, HER, older, [HER]);
    await confirmed(w, admin, CARL, younger, [CARL]);
    for (const one of [older, younger]) {
        const [taken] = await claimedOf(w);
        assert.equal(taken?.erasureId, one, 'the control: each taken in its turn');
        await releasePersonErasure(s.db, taken!, 'handles_missing', AT.getTime());
    }
    const claim = (db: Parameters<typeof claimPersonErasure>[0]) => claimPersonErasure(db, AT.getTime() + 10_000, randomUUID(), 60_000);
    const [first, second] = await s.db.transaction(async (tx) => [await claim(tx), await claim(s.db)]);
    assert.deepEqual([first?.erasureId, second], [older, null], 'the first due taken, the other waiting for it though its lease is not committed');
    await releasePersonErasure(s.db, first!, 'handles_missing', AT.getTime() + 20_000);
    assert.deepEqual((await claimedOf(w)).map((one) => one.erasureId), [younger], 'the other taken, the first put off again behind it');
});

/** The ask of the upkeep of `w`'s Space as its row stands: whether it waits, and what put it off last; null where none is, or once served. */
const spaceAsk = async (w: StageWorld) => (await s.sql<{ due: boolean; last_failure: string | null }[]>`SELECT asked > served AS due, last_failure
    FROM core.upkeep_asks WHERE kind = 'space' AND target = ${spaceKeyOf(w.projectId, w.clusterId)}`).map((r) => ({ due: r.due, last_failure: r.last_failure }))[0] ?? null;

/** A document that names her, masked under the mark and the registry's generation as they stand, received and written by its first stage: its id. */
async function namingHerAgain(w: StageWorld, text: string): Promise<string> {
    const [{ generation }] = await s.sql<Array<{ generation: number }>>`SELECT max(generation)::int AS generation FROM core.identity_generations WHERE project_id = ${w.projectId}`;
    const received = await receive(s, w, { content: `TEST ${tag('PERSON', HER)} ${text}.`, generation });
    const [job] = await claimed(s, [stageJob(received, 1)]);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), job!), { kind: 'committed', written: 1 });
    await s.sql`DELETE FROM core.ingest_jobs WHERE state = 'queued'`;
    return received.documentId;
}

// @lesson -- red with her identities' step after the wait for her Spaces' upkeep (erasureInventory.ts, ERASURE_STEPS): each document committed during that
// wait, of up to ten minutes, sends the erasure back to the stores and to a new wait, and a person named about once a wait is never erased.
test('a document that names her committed while her erasure waits for its Spaces sends it back no more: her identities are gone by then, and it ends at its next try', async (t) => {
    const { w, admin } = await planted();
    const erasureId = `era_${'a7'.repeat(16)}`;
    await confirmed(w, admin, HER, erasureId);
    const clock = { at: AT.getTime() + 10_000 };
    const made = runner(t, maskerDouble().masker, () => clock.at);
    const holder = await held(t, s.sql, async (q) => { await q`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ`; await q`SELECT pg_catalog.count(*) FROM core.passages`; });
    assert.equal(await made.pass(), 1);
    const waiting = await recordOf(w, erasureId);
    assert.deepEqual([waiting.step, waiting.last_failure, (await s.sql`SELECT 1 FROM core.entity_identity WHERE project_id = ${w.projectId} AND entity_id = ${HER}`).length],
        [stepsBefore('lexicons'), 'upkeep_pending', 0], 'waiting, her identities gone');
    const after = await namingHerAgain(w, 'called in the meantime');
    await holder();
    await upkeepServed(t, s);
    clock.at = waiting.available_at.getTime();
    assert.equal(await untilEnded(t, w, erasureId, made, clock), 0, 'ended at its next try');
    assert.equal((await s.sql`SELECT 1 FROM core.passages WHERE document_id = ${after}`).length, 1, 'a document sent since, which names her again, is not its to take');
});

// @lesson -- red with the report of the stores' first pass dropped when the erasure is sent back to them (personErasureRecord.ts, rewindPersonErasure; storeErasure.ts,
// reportsMerged): the writes that pass took rows of keep her forms in their dictionaries, and the identity step's archives what was computed from its passages;
// red with the second pass's Spaces alone waited for (erasureRunner.ts, erasureUpkeep): the erasure ends, her words in the first's indexes still.
test('a document that names her committed between the stores\' step and her identities\' sends the erasure back once: what both passes took is sealed again and counted together, and the generation published without her named at its end', async (t) => {
    const { w, admin } = await planted();
    const erasureId = `era_${'b7'.repeat(16)}`;
    await confirmed(w, admin, HER, erasureId);
    // A row of the identity step's archives, so that the masker is asked which of them are hers.
    await s.sql`INSERT INTO core.identity_judgments (project_id, key, sealed) VALUES (${w.projectId}, ${'1'.repeat(64)}, ${Buffer.alloc(93, 1)})`;
    const { calls, masker } = maskerDouble();
    const rewritten = async () => Number((await s.sql`SELECT count(*)::int AS n FROM core.passages WHERE project_id = ${w.projectId} AND (tags && ARRAY[${tag('PERSON', HER)}] OR erasure_keys && ARRAY[${HER_KEY}])`)[0]!.n);
    const before = await rewritten();
    const sources: Array<{ readonly passages: number; readonly writes: number }> = [];
    let waitsFor: string[] = [];
    const watching = { ...masker, identityArchives: async (...args: Parameters<typeof masker.identityArchives>) => {
        sources.push({ passages: args[0].passages.length, writes: args[0].writes.length });
        waitsFor = (await s.sql<Array<{ target: string }>>`SELECT x.value ->> 'target' AS target FROM core.person_erasures e, jsonb_array_elements(e.report -> 'spacesAsked') x
            WHERE e.project_id = ${w.projectId} AND e.erasure_id = ${erasureId} ORDER BY 1`).map((row) => row.target);
        return masker.identityArchives(...args);
    } };
    // Another Space of the project, none of whose rows held her at the first pass.
    const annex: StageWorld = { ...w, clusterId: 'annex' };
    await searchWorld(s).space(w.projectId, annex.clusterId);
    await searchWorld(s).member(w.projectId, annex.clusterId, w.writer);
    const clock = { at: AT.getTime() + 10_000 };
    // Its third transaction her identities': the first reads ahead of the erasure, the second is its stores' step's.
    const made = createErasureRunner({ changeOwners: TEST_CHANGE_OWNERS, database: { db: aheadOf(s.db, 3, async () => { await namingHerAgain(annex, 'called between the two'); }) } as DatabaseHandle, masker: watching, now: () => clock.at });
    t.after(() => made.close());
    const putOff = await untilEnded(t, w, erasureId, made, clock);
    const done = await recordOf(w, erasureId);
    assert.deepEqual([done.finished, done.attempts], [true, 1 + putOff], 'sent back within its first try');
    const outcome = done.outcome as { readonly rewritten: { readonly passages: number }; readonly writesResealed: number; readonly generation: number | null };
    assert.equal(outcome.rewritten.passages, before + 1, 'the passages of both passes');
    assert.equal(calls.reseal, outcome.writesResealed, 'each write of either pass sealed again');
    assert.ok(sources.length > 0 && sources.every((source) => source.passages === before + 1), 'the archives asked of the passages of both');
    assert.deepEqual(waitsFor, [w, annex].map((of) => spaceKeyOf(of.projectId, of.clusterId)).sort(), 'the upkeep of both passes\' Spaces waited for');
    const [newest] = await s.sql<Array<{ generation: number }>>`SELECT max(generation)::int AS generation FROM core.identity_generations WHERE project_id = ${w.projectId}`;
    assert.equal(outcome.generation, newest!.generation, 'the generation published without her, whichever try ended the erasure');
    assert.deepEqual(await standingIn(s, HER_NEEDLES, w.projectId), []);
});

// @lesson -- red with the step of the Spaces written done whatever the upkeep's asks (personErasureRecord.ts, recordSpacesUpkept,
// upkeepOwed): the erasure went past it, and ended, while a snapshot older than it held the upkeep of her Space, her words and her
// vectors still in its indexes; and red with no upkeep asked in the stores' step (erasureRunner.ts, run, recordErasureStep's upkeep).
test('the step of the Spaces waits for the upkeep the stores\' step asked: put off, upkeep_pending, while a snapshot older than the erasure holds that upkeep, and taken again from its record; once the snapshot ends and the upkeep is served, the erasure ends', async (t) => {
    const { w, admin } = await planted();
    const erasureId = `era_${'9'.repeat(32)}`;
    await confirmed(w, admin, HER, erasureId);
    const { masker } = maskerDouble();
    const holder = await s.sql.reserve();
    t.after(async () => { await holder`ROLLBACK`.catch(() => {}); holder.release(); });
    await holder`BEGIN ISOLATION LEVEL REPEATABLE READ`;
    await holder`SELECT pg_catalog.count(*) FROM core.passages`;
    assert.equal(await runner(t, masker).pass(), 1);
    const held = await recordOf(w, erasureId);
    assert.deepEqual([held.step, held.last_failure, held.finished], [stepsBefore('lexicons'), 'upkeep_pending', false], 'not done while its Space waits for its upkeep');
    assert.deepEqual(await spaceAsk(w), { due: true, last_failure: null }, 'its Space asked of the upkeep in the stores\' step');
    // The upkeep put off by the older snapshot; the erasure taken again from its record, by another runner, put off again.
    const upkeep = createUpkeepRunner({ database: { db: s.db } as DatabaseHandle });
    t.after(() => upkeep.close());
    await upkeep.pass();
    assert.deepEqual(await spaceAsk(w), { due: true, last_failure: 'snapshot_held' }, 'the upkeep put off while the older snapshot reads her rows');
    assert.equal(await runner(t, masker, () => held.available_at.getTime()).pass(), 1);
    const again = await recordOf(w, erasureId);
    assert.deepEqual([again.step, again.last_failure, again.attempts], [stepsBefore('lexicons'), 'upkeep_pending', 2], 'put off again, its upkeep still owed');
    await holder`COMMIT`;
    const clock = { at: again.available_at.getTime() };
    await untilEnded(t, w, erasureId, runner(t, masker, () => clock.at), clock);
    const done = await recordOf(w, erasureId);
    assert.deepEqual([done.step, done.last_failure, done.finished], [ERASURE_STEPS.length, null, true], 'run again once its upkeep was served');
    assert.equal(await spaceAsk(w), null, 'its Space\'s ask served, and its row gone');
});

// @lesson -- a Space where her records alone name her: its upkeep asked all the same, so that a snapshot older than the erasure, held
// open, holds the step of the Spaces -- not done, the erasure not ended, the snapshot still reading her vector and the index keeping its
// element --; once it ends and the upkeep is served, the erasure ends, and a search at her old vector by the index, of one candidate,
// finds the record left. Red with the Spaces of her vectors alone left out of the ask (storeErasure.ts, erasureUpkeep): it ended at once.
test('a snapshot older than her erasure holds the step of a Space her records alone name: not done while it reads her vector; once it ends, done, and the index finds the record left at her old vector', async (t) => {
    const { w, admin } = await planted();
    // Her passages and her document name her no more: her records alone do.
    await s.sql`UPDATE core.passages SET text = 'TEST Surviving source text.', tags = '{}', erasure_keys = '{}', piece_keys = '{}' WHERE project_id = ${w.projectId}`;
    await s.sql`UPDATE core.documents SET tags = ARRAY(SELECT DISTINCT replace(replace(x, ${HER}, ${BO}), ${HER2}, ${BO}) FROM unnest(tags) AS x), erasure_keys = '{}',
        piece_keys = '{}', brief = replace(replace(brief::text, ${HER}, ${BO}), ${HER2}, ${BO})::jsonb WHERE project_id = ${w.projectId}`;
    const [target] = await s.sql<{ memory_id: string; vector: string }[]>`SELECT v.memory_id, v.embedding::text AS vector FROM core.record_vectors v
        JOIN core.memories m USING (project_id, cluster_id, memory_id) WHERE v.project_id = ${w.projectId} AND v.embedding IS NOT NULL AND m.tags @> ARRAY[${tag('PERSON', HER)}] LIMIT 1`;
    assert.ok(target !== undefined, 'the control: a record of hers with its vector');
    const erasureId = `era_${'f1'.repeat(16)}`;
    await confirmed(w, admin, HER, erasureId, [HER, HER2]);
    const holder = await s.sql.reserve();
    t.after(async () => { await holder`ROLLBACK`.catch(() => {}); holder.release(); });
    await holder`BEGIN ISOLATION LEVEL REPEATABLE READ`;
    await holder`SELECT pg_catalog.count(*) FROM core.record_vectors`;
    const { partition } = recordVectorsOfSpace(spaceKeyOf(w.projectId, w.clusterId));
    const nearest = () => s.sql.begin(async (tx) => {
        for (const setting of ['hnsw.iterative_scan = off', 'hnsw.ef_search = 1', 'enable_seqscan = off']) await tx.unsafe(`SET LOCAL ${setting}`);
        return tx`SELECT memory_id FROM ${tx('core')}.${tx(partition)} WHERE embedding IS NOT NULL
            ORDER BY (embedding::extensions.halfvec(1536)) OPERATOR(extensions.<=>) (${target!.vector}::extensions.halfvec(1536)) LIMIT 1`;
    });
    assert.equal(await runner(t, maskerDouble().masker).pass(), 1);
    const upkeep = createUpkeepRunner({ database: { db: s.db } as DatabaseHandle });
    t.after(() => upkeep.close());
    await upkeep.pass();
    const held = await recordOf(w, erasureId);
    assert.deepEqual([held.step, held.last_failure, held.finished], [stepsBefore('lexicons'), 'upkeep_pending', false], 'not done while a snapshot older than the erasure holds its upkeep');
    assert.deepEqual(await spaceAsk(w), { due: true, last_failure: 'snapshot_held' }, 'the upkeep of the Space of her records put off');
    const [old] = await holder<{ read: boolean }[]>`SELECT embedding IS NOT NULL AS read FROM core.record_vectors WHERE project_id = ${w.projectId} AND memory_id = ${target!.memory_id}`;
    assert.equal(old?.read, true, 'the control: the old snapshot reads her vector');
    assert.equal((await nearest()).length, 0, 'the control: her vector\'s element is the index\'s one candidate, and holds no live row');
    await holder`COMMIT`;
    const clock = { at: held.available_at.getTime() };
    await untilEnded(t, w, erasureId, runner(t, maskerDouble().masker, () => clock.at), clock);
    const done = await recordOf(w, erasureId);
    assert.deepEqual([done.step, done.last_failure, done.finished], [ERASURE_STEPS.length, null, true], 'run again once its upkeep was served');
    assert.equal((await nearest()).length, 1, 'her element gone: the index\'s candidate is the record left');
});

// @lesson -- red with the step of the Spaces written done whatever its lease (personErasureRecord.ts, recordSpacesUpkept, done): its
// runner went on to the step after it, her writes sealed again under a lease another runner held.
test('the step of the Spaces under a lease another runner took writes nothing: the lease lost, the record at the stores\' step', async (t) => {
    const { w, admin } = await planted();
    const erasureId = `era_${'d4'.repeat(16)}`;
    await confirmed(w, admin, HER, erasureId);
    t.after(async () => { await s.sql`DELETE FROM core.person_erasures WHERE project_id = ${w.projectId}`; });
    const claim = await claimPersonErasure(s.db, AT.getTime() + 10_000, randomUUID(), 60_000);
    assert.equal(claim?.erasureId, erasureId, 'the control: the lesson\'s erasure claimed');
    await recordErasureStep(s.db, claim!, 0, stepsBefore('lexicons'), { handles: { tags: [], erasureKeys: [], pieceKeys: [] } });
    await s.sql`UPDATE core.person_erasures SET lease_id = gen_random_uuid() WHERE project_id = ${w.projectId} AND erasure_id = ${erasureId}`;
    await assert.rejects(recordSpacesUpkept(s.db, claim!), ErasureLeaseLost);
    assert.equal((await recordOf(w, erasureId)).step, stepsBefore('lexicons'), 'nothing written');
});

// @lesson -- red with the stores' step's ask telling the upkeep nothing (personErasureRecord.ts, recordErasureStep, told): the upkeep's
// runner, listening, never serves her Space, which waits for another ask's commit, and her erasure is put off at every try.
test('the stores\' step tells the upkeep\'s runner at its commit: listening, it serves her Space, woken by nothing else, and her erasure ends with no put-off', async (t) => {
    const { w, admin } = await planted();
    const erasureId = `era_${'e6'.repeat(16)}`;
    await confirmed(w, admin, HER, erasureId);
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const handle = connectDatabase(url.toString(), { max: 2 });
    t.after(() => handle.close());
    const upkeep = createUpkeepRunner({ database: handle });
    t.after(() => upkeep.close());
    await upkeep.start();
    await upkeep.pass();
    const { masker } = maskerDouble();
    // Served while her erasure is held before its first call after that commit: no other writer tells the upkeep's runner anything.
    const resealing = { ...masker, async erasureReseal(request: Parameters<typeof masker.erasureReseal>[0], signal: AbortSignal) {
        for (const until = Date.now() + 10_000; await spaceAsk(w) !== null && Date.now() < until;) await new Promise((resolve) => setTimeout(resolve, 20));
        assert.equal(await spaceAsk(w), null, 'her Space served by the listening runner, its row gone');
        return masker.erasureReseal(request, signal);
    } };
    assert.equal(await runner(t, resealing).pass(), 1);
    assert.deepEqual([(await recordOf(w, erasureId)).last_failure, (await recordOf(w, erasureId)).finished], [null, true], 'ended at its first try, put off at no step');
});

/**
 * Her Space's upkeep run once as its runner runs it, the targets due before it served on the way and a target another runner holds left to
 * it: `during` called between the claim and the run, as a deletion that commits while the rebuild runs. A run an older snapshot puts off is
 * let go and taken again once none is left, `during` called again at that claim, so that a run served had it called while it ran.
 */
async function spaceRun(t: TestContext, w: StageWorld, during: () => Promise<void>): Promise<void> {
    const key = spaceKeyOf(w.projectId, w.clusterId);
    for (;;) {
        const claim = await claimUpkeep(s.db, Date.now(), randomUUID(), UPKEEP_LEASE_MS);
        assert.ok(claim !== null, 'the control: her Space due');
        const hers = claim.kind === 'space' && claim.target === key;
        if (hers) await during();
        const run = await runUpkeep(s.db, claim);
        if (run === 'served') {
            await endUpkeep(s.db, claim, Date.now());
            if (hers) return;
        } else {
            assert.equal(run, 'snapshot_held', `${claim.kind}:${claim.target}: put off by a snapshot older than its asks alone`);
            await releaseUpkeep(s.db, claim, run, Date.now());
            await snapshotsGone(t, s, claim.horizon);
        }
    }
}

/** The next document of `queue`, of `w`'s Space, deleted by a user's request. */
async function deletedNext(w: StageWorld, queue: string[]): Promise<void> {
    const document = queue.shift();
    assert.ok(document !== undefined, 'the control: a document of her Space left to delete');
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: document }), { erased: true });
}

// @lesson -- red with the step of the Spaces waiting for every ask of her Spaces, whoever made it (upkeep.ts, upkeepOwed, the row served
// below her own ask's count): a document of her Space deleted while each run of its upkeep lasts keeps the Space due, and her erasure is
// held at the step of the Spaces at every try, her identities left in the registry.
test('her erasure passes the step of the Spaces once the upkeep served her own ask: a document of her Space deleted during each run of its upkeep keeps the Space due, and she ends at her first try after its first run', async (t) => {
    const { w, admin, others } = await planted(4);
    const erasureId = `era_${'a7'.repeat(16)}`;
    await confirmed(w, admin, HER, erasureId);
    const { masker } = maskerDouble();
    let clock = AT.getTime() + 10_000;
    const made = runner(t, masker, () => clock);
    assert.equal(await made.pass(), 1);
    const held = await recordOf(w, erasureId);
    assert.deepEqual([held.step, held.last_failure], [stepsBefore('lexicons'), 'upkeep_pending'], 'the control: put off at the step of the Spaces, her Space asked');
    const tries: unknown[] = [];
    for (let run = 1; run <= 2; run += 1) {
        await spaceRun(t, w, () => deletedNext(w, others));
        const due = (await spaceAsk(w))?.due ?? false;
        const was = await recordOf(w, erasureId);
        if (!was.finished) {
            clock = Math.max(clock, was.available_at.getTime());
            assert.equal(await made.pass(), 1);
        }
        const record = await recordOf(w, erasureId);
        tries.push({ run, due, step: record.step, finished: record.finished });
    }
    assert.deepEqual(tries, [{ run: 1, due: true, step: ERASURE_STEPS.length, finished: true }, { run: 2, due: true, step: ERASURE_STEPS.length, finished: true }],
        'her Space due after each run, for the document deleted while it ran, and her erasure ended at its first try');
    assert.deepEqual(await standingIn(s, HER_NEEDLES, w.projectId), [], 'nothing of hers left, her identities among it');
});

// @lesson -- red with an ask read against whatever row its Space has (upkeep.ts, upkeepOwed, the row's making): her Space's row, served
// whole and gone, is made again by a document's deletion, its count from 1, and holds her erasure, whose own ask the row that went served.
test('her Space\'s row served whole and gone, then made again by a document\'s deletion: her erasure, whose own ask the row that went served, ends at its next try, the new row due', async (t) => {
    const { w, admin, others } = await planted(1);
    const erasureId = `era_${'b8'.repeat(16)}`;
    await confirmed(w, admin, HER, erasureId);
    const { masker } = maskerDouble();
    const clock = { at: AT.getTime() + 10_000 };
    const made = runner(t, masker, () => clock.at);
    assert.equal(await made.pass(), 1);
    const held = await recordOf(w, erasureId);
    assert.deepEqual([held.step, held.last_failure], [stepsBefore('lexicons'), 'upkeep_pending'], 'the control: put off at the step of the Spaces');
    await spaceRun(t, w, async () => {});
    assert.equal(await spaceAsk(w), null, 'the control: her Space served whole, its row gone');
    await deletedNext(w, others);
    assert.deepEqual(await spaceAsk(w), { due: true, last_failure: null }, 'the control: her Space asked again, its row made anew');
    clock.at = held.available_at.getTime();
    assert.equal(await made.pass(), 1);
    const done = await recordOf(w, erasureId);
    assert.deepEqual([done.step, done.finished, (await spaceAsk(w))?.due], [ERASURE_STEPS.length, true, true], 'ended at its next try, the new row of her Space due');
});

/**
 * Her Space's upkeep claimed once, as its runner claims it: each target due before it run on the way, one put off let go and due behind
 * every other; hers run by `run`, ended or let go as it came to. What it came to, and its claim.
 */
async function herSpaceRun(w: StageWorld, run: (claim: UpkeepClaim) => Promise<UpkeepRun>): Promise<{ readonly claim: UpkeepClaim; readonly came: UpkeepRun }> {
    const key = spaceKeyOf(w.projectId, w.clusterId);
    for (let claims = 0; claims < 200; claims += 1) {
        const claim = await claimUpkeep(s.db, Date.now(), randomUUID(), UPKEEP_LEASE_MS);
        assert.ok(claim !== null, 'the control: her Space due');
        const hers = claim.kind === 'space' && claim.target === key;
        const came = hers ? await run(claim) : await runUpkeep(s.db, claim);
        if (came === 'served') await endUpkeep(s.db, claim, Date.now()); else await releaseUpkeep(s.db, claim, came, Date.now());
        if (hers) return { claim, came };
    }
    return assert.fail('the control: her Space claimed');
}

/** Whether `running` waits on a lock of the lesson's database before it settles, read where the server says it: a rebuild waiting for a reader. */
async function waitsOnALock(running: Promise<unknown>): Promise<boolean> {
    let settled = false;
    running.then(() => { settled = true; }, () => { settled = true; });
    for (;;) {
        if (settled) return false;
        if (await heldWaits(s.sql, s.name) > 0) return true;
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
}

// @lesson -- red with a run put off claimed again at its row's newest ask (upkeep.ts, claimUpkeep, run_horizon), or let go of its asks by
// its put-off (releaseUpkeep): a document of her Space deleted at each try, a reader begun after her ask open across it, put her Space's
// upkeep off at every try and held her erasure at the step of the Spaces, no snapshot older than any ask its run first read left.
test('her erasure passes the step of the Spaces once no reader older than the asks her Space\'s run first read is left: a deletion in her Space at each try, a reader begun after her ask open across it, holds it no more', async (t) => {
    const { w, admin, others } = await planted(4);
    const erasureId = `era_${'c9'.repeat(16)}`;
    await confirmed(w, admin, HER, erasureId);
    const { masker } = maskerDouble();
    let clock = AT.getTime() + 10_000;
    const made = runner(t, masker, () => clock);
    assert.equal(await made.pass(), 1);
    const first = await recordOf(w, erasureId);
    assert.deepEqual([first.step, first.last_failure], [stepsBefore('lexicons'), 'upkeep_pending'], 'the control: her erasure at the step of the Spaces, her Space asked');
    const [{ horizon }] = await s.sql<Array<{ horizon: string }>>`SELECT horizon::text AS horizon FROM core.upkeep_asks WHERE kind = 'space' AND target = ${spaceKeyOf(w.projectId, w.clusterId)}`;
    let older = horizon;
    const tries: unknown[] = [];
    for (let attempt = 1; attempt <= 2; attempt += 1) {
        // A reader -- a search, a report -- whose snapshot is taken once nothing older than her ask, then than the asks her Space's run read, is left.
        await snapshotsGone(t, s, older);
        await clusterPast(s, older);
        const letGo = await held(t, s.sql, async (q) => { await q`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ`; await q`SELECT 1`; });
        // A user deletes a document of her Space while it reads: its ask of her Space commits after the reader's snapshot.
        await deletedNext(w, others);
        const { claim, came } = await herSpaceRun(w, async (hers) => {
            const running = runUpkeep(s.db, hers);
            // A run not put off rebuilds her Space's index, which waits for the reader's end.
            if (await waitsOnALock(running)) await letGo();
            return running;
        });
        await letGo();
        older = claim.horizon;
        const was = await recordOf(w, erasureId);
        clock = Math.max(clock, was.available_at.getTime());
        assert.equal(await made.pass(), 1);
        const record = await recordOf(w, erasureId);
        tries.push({ attempt, asked: claim.asked, came, step: record.step, finished: record.finished });
    }
    assert.deepEqual(tries, [{ attempt: 1, asked: 2, came: 'snapshot_held', step: stepsBefore('lexicons'), finished: false }, { attempt: 2, asked: 2, came: 'served', step: ERASURE_STEPS.length, finished: true }],
        'put off while the reader older than its run\'s asks -- hers and the first deletion\'s -- read; served at its next try, the second deletion left to its next run, and her erasure ended');
    assert.deepEqual(await standingIn(s, HER_NEEDLES, w.projectId), [], 'nothing of hers left, her identities among it');
});

// @lesson -- red with a failed pass of the erasures' runner that writes no line (worker/erasureRunner.ts, failed, work_pass_failed): its
// client failed at its claim, and nothing said so.
test('a pass of the erasures\' runner that fails writes one line, work_pass_failed: its work, its failure, the passes failed in a row and its pause', async (t) => {
    const next = { fail: false };
    const lines: Array<Record<string, unknown>> = [];
    const logger = createCoreLogger({ sink: { write: (text: string) => { lines.push(JSON.parse(text) as Record<string, unknown>); } } });
    const made = createErasureRunner({ changeOwners: TEST_CHANGE_OWNERS, database: { db: failingOnce(s.db, 'execute', next) } as DatabaseHandle, masker: maskerDouble().masker, logger });
    t.after(() => made.close());
    for (let pass = 0; pass < 2; pass += 1) {
        next.fail = true;
        await assert.rejects(made.pass(), (error: unknown) => error instanceof Error && error.name === 'PersonErasureFailure', 'the control: the pass failed at its claim');
    }
    const line = { severity: 'WARNING', message: 'work_pass_failed', work: 'erasures', failure: 'PersonErasureFailure', codeClass: 'none', transient: false };
    assert.deepEqual(lines.map(({ timestamp, ...rest }) => { void timestamp; return rest; }), [{ ...line, failedPasses: 1, pauseMs: 5_000 }, { ...line, failedPasses: 2, pauseMs: 10_000 }],
        'one line a pass that failed, its pause doubling in a row, nothing of what it works on');
});

// @lesson -- red with her rows taken under the registry's type of each of her names alone (erasureRunner.ts, handles; nameTags.ts, tagsOfIdentity): a line that
// wrote her under another, before a context gave her type, keeps her tag past her erasure.
test('@lesson an erasure takes the rows that name her under each type a name takes, whichever the registry holds', async (t) => {
    const { w, admin } = await planted();
    // A context gave her type after her rows were written, off a card's line: the registry's, another than theirs (registryWrite.ts, promotion).
    await s.sql`UPDATE core.entity_identity SET entity_type = 'LOCATION', type_version = 2 WHERE project_id = ${w.projectId} AND entity_id = ${HER}`;
    const erasureId = `era_${'2'.repeat(32)}`;
    await confirmed(w, admin, HER, erasureId);
    assert.ok((await standingIn(s, [tag('PERSON', HER)], w.projectId)).length > 0, 'the control: rows under another type than the registry\'s');
    const clock = { at: AT.getTime() + 10_000 };
    await untilEnded(t, w, erasureId, runner(t, maskerDouble().masker, () => clock.at), clock);
    assert.deepEqual(await standingIn(s, HER_NEEDLES, w.projectId), [], 'no column of the schema holds a handle of hers');
});
