// A version that a run of `gb memories ingest --document <path> --whole` left open (apps/cli/src/commands/memories.ts), on the real CLI and core: who may go
// on with it, and what the CLI says to whoever may not. Another key of the app completes it; a page sent alone is refused while it is open, and what `gb` says to do
// is a line it takes; and once it has ended -- a newer version came, its document was deleted, or a week passed -- no run completes it, and none takes for ended one
// that nothing says is (testing/wholeDocuments.ts, as wholeDocuments.test.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { endHeldPastHorizon } from '../../services/core/src/repositories/documentStages.ts';
import { sweepIngestJobs } from '../../services/core/src/repositories/ingestJobs.ts';
import { eraseDocument } from '../../services/core/src/repositories/storeErasure.ts';
import { HELD_PAGE_HORIZON_MS } from '../../services/core/src/worker/ingestWorker.ts';
import { OPEN_VERSION_LASTS_MS } from '../../apps/cli/src/commands/memories.ts';
import { exportClientKey, generateClientKey } from '../../packages/client/src/index.ts';
import { GenesysBrainError } from '../../packages/sdk/src/index.ts';
import { PAGES, atMasking, documentsKept, ingestsAnswered, jobsOf, maskerGoneAt, problemOf, versionsOf, type KeptPlan } from './testing/documents.ts';
import { ok, personMakesAgent } from './testing/person.ts';
import { DOCUMENT, LINE, fileOf, linesOf, numbers, planKept, planWritten, postsFrom, read, received, setting, staysOpen, type WholeDone } from './testing/wholeDocuments.ts';
import { PERSON, clientsWorld, type GbOptions } from './testing/world.ts';

// @lesson -- red with a job that the core does not show a key taken for one that has ended (apps/cli/src/commands/memories.ts, endedWithoutItsPages):
// another key's of the app is answered so, and the app's own version is refused its last pages.
test('@lesson another key of the app completes the version that the first one left open, by the app\'s plan', async (t) => {
    const world = await clientsWorld(t);
    const { agent, projectId } = await personMakesAgent(world);
    const file = fileOf({ world, next: 0 }, PAGES);
    const back = maskerGoneAt(world, world.calls.mask + 2);
    assert.equal((await world.gb([...LINE, file, '--whole'], agent)).status, 7);
    back();
    const { plan } = planKept(world);
    const second = join(world.home, 'second.env');
    ok(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--out', second]), 'a second key of the app, in a file');
    const again = await world.gb([...LINE, file, '--whole'], { env: { GB_CREDENTIALS: second } });
    assert.deepEqual([ok<WholeDone>(again, 'the second key\'s run').version, numbers(again)], [plan.version, [1, 2, 3]]);
    assert.deepEqual([await received(world, projectId), await jobsOf(world, projectId)], [[plan.version!.id], 3]);
    const worker = await world.worker(t);
    await worker.settled();
    assert.deepEqual(await read(world, projectId, plan.sourceDoc), { version: 1, pages: [1, 2, 3] });
});

// @lesson -- red with a stop at a page that another key sent told as any other (apps/cli/src/commands/memories.ts, sayLeftOpen): to run the line again, which the core refuses
// again, beside the word that only the other key resumes it.
test('@lesson a run stopped at a page that another key of the app sent, and was killed before it kept it, is told to resume with that key, and not to run its line again; that key completes the version', async (t) => {
    const world = await clientsWorld(t);
    const { agent, projectId } = await personMakesAgent(world);
    const file = fileOf({ world, next: 0 }, PAGES);
    const back = maskerGoneAt(world, world.calls.mask + 2);
    assert.equal((await world.gb([...LINE, file, '--whole'], agent)).status, 7);
    back();
    // Killed as page three is masked, page two with the core: the plan's stop stays at page two.
    const killed = world.start([...LINE, file, '--whole'], agent);
    const at = atMasking(world, world.calls.mask + 2, () => { killed.child.kill('SIGKILL'); });
    const taken = ingestsAnswered(world, 1);
    assert.equal((await killed.done).signal, 'SIGKILL');
    at();
    await taken;
    const second = join(world.home, 'second.env');
    ok(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--out', second]), 'a second key of the app, in a file');
    const other = await world.gb([...LINE, file, '--whole'], { env: { GB_CREDENTIALS: second } });
    assert.deepEqual([problemOf(other).code, problemOf(other).document?.page, /resume the document with that key/u.test(other.stderr), other.stderr.includes('stays open')],
        ['memory_id_taken', 2, true, false], other.stderr);
    const again = await world.gb([...LINE, file, '--whole'], agent);
    assert.deepEqual([again.status, numbers(again), await jobsOf(world, projectId)], [0, [1, 2, 3], 3], again.stdout + again.stderr);
});

// @lesson -- red with the core's own step for a version that is open (packages/surface/src/problems.ts, version_open), to name it closed in the page's
// provenance, which a line that sends a file does not take; and with the plan of the pages refused kept (apps/cli/src/commands/memories.ts): the line
// with --whole that the step gives is refused by it.
test('@lesson a page sent alone while a version is open is refused with a line to run: the one that completes the version, or the same with --whole, which takes its place -- under the document\'s id where the file names none -- and each is taken', async (t) => {
    const s = await setting(t);
    const { world, as, projectId } = s;
    const worker = await world.worker(t);
    /** A version of the document left open at its second page. */
    const leftOpen = async (): Promise<string> => {
        const file = fileOf(s, PAGES, DOCUMENT);
        const back = maskerGoneAt(world, world.calls.mask + 2);
        const stopped = await world.gb([...LINE, file, '--whole'], as);
        assert.deepEqual([stopped.status, linesOf(stopped).includes(staysOpen(1, 3))], [7, true], stopped.stderr);
        back();
        return file;
    };
    const open = await leftOpen();
    const kept = readFileSync(planKept(world).path, 'utf8');
    const other = fileOf(s, ['TEST page one: another draft.', 'TEST page two: its end.'], DOCUMENT);
    const refused = await world.gb([...LINE, other], as);
    const step = 'To complete the version that is open, send its last pages, with gb by the line with --whole that left it so, run again on its own file, and then run this line. To send this file in its place, '
        + 'run this line with --whole: the document\'s pages that the file does not have go.';
    const said = JSON.parse(refused.stdout) as { readonly code: string; readonly action: string; readonly nextStep: string; readonly openVersion: string };
    assert.deepEqual([refused.status, said.code, said.action, said.nextStep, refused.stderr.trimEnd().split('\n').at(-1)], [1, 'version_open', 'close_version', step, `gb: next step: ${step}`], refused.stderr);
    assert.equal(said.openVersion, (JSON.parse(kept) as KeptPlan).version!.id);
    assert.equal(readFileSync(planKept(world).path, 'utf8'), kept, 'the plan of the refused pages forgotten, the open version\'s as it was');
    // The first line: the version completed, and then the line that was refused.
    ok(await world.gb([...LINE, open, '--whole'], as), 'the line that completes it');
    const alone = ok<WholeDone>(await world.gb([...LINE, other], as), 'and then the line refused');
    await worker.settled();
    assert.deepEqual([alone.version, await read(world, projectId)], [null, { version: 3, pages: [1, 2, 3] }], 'its two pages, and the third the version left');
    // The second: a newer version in the open one's place.
    await leftOpen();
    assert.equal(problemOf(await world.gb([...LINE, other], as)).code, 'version_open');
    ok(await world.gb([...LINE, other, '--whole'], as), 'the same line with --whole');
    await worker.settled();
    assert.deepEqual([await versionsOf(world, projectId), await read(world, projectId)], [5, { version: 5, pages: [1, 2] }], 'the version left open never read, its pages gone with the third');
});

// @lesson -- red with that step said alike of a file that does not name its document (apps/cli/src/commands/memories.ts, pastOpenVersion): sent
// whole it is a document of its own, the pages admitted before the stop left beside it; with its plan forgotten, which alone holds the id; and with
// its stop kept there: once the open version was complete, the run again sent the pages left alone, and its first page was read no more, exit 0.
test('@lesson a version opened, under its id, on a document whose file names none: the pages left are refused with the id to put in the file, and the plan keeps that id alone, so that a run again sends every page', async (t) => {
    const s = await setting(t);
    const { world, as, projectId } = s;
    const file = fileOf(s, PAGES);
    const back = maskerGoneAt(world, world.calls.mask + 2);
    const stopped = problemOf(await world.gb([...LINE, file], as)).document!;
    back();
    const elsewhere = fileOf(s, ['one', 'two', 'three', 'four'].map((n) => `TEST page ${n}: a lecture.`), stopped.sourceDoc);
    const away = maskerGoneAt(world, world.calls.mask + 2);
    assert.equal((await world.gb([...LINE, elsewhere, '--whole'], as)).status, 7);
    away();
    const refused = await world.gb([...LINE, file], as);
    const said = JSON.parse(refused.stdout) as { readonly code: string; readonly nextStep: string };
    assert.deepEqual([said.code, said.nextStep.includes(`put "sourceDoc": "${stopped.sourceDoc}" in it, or its pages are a new document's, and run this line with --whole: `)], ['version_open', true], said.nextStep);
    assert.equal(documentsKept(world).length, 2, 'its plan kept, beside the open version\'s');
    // The first way: the open version completed, four pages of it, and then this line, whose three pages take their places.
    const worker = await world.worker(t);
    ok(await world.gb([...LINE, elsewhere, '--whole'], as), 'the line that completes it');
    const alone = await world.gb([...LINE, file], as);
    assert.match(alone.stderr, new RegExp(`^gb: resuming ${stopped.sourceDoc} by the plan of `, 'mu'), 'under the id, and from no page');
    assert.deepEqual(ok<WholeDone>(alone, 'and then the line refused').pages.map((page) => page.number), [1, 2, 3]);
    await worker.settled();
    const lecture = await world.h.scratch.sql<Array<{ page: number }>>`SELECT page FROM core.passages WHERE project_id = ${projectId} AND text LIKE '%lecture%'`;
    assert.deepEqual([(await read(world, projectId, stopped.sourceDoc)).pages, lecture.map((row) => row.page)], [[1, 2, 3, 4], [4]], 'every page of the file, and the fourth of the version');
    // The second: another version left open, and the file sent whole in its place, under the id put in it.
    const back2 = maskerGoneAt(world, world.calls.mask + 2);
    assert.equal((await world.gb([...LINE, fileOf(s, [...PAGES, 'TEST page four: another.'], stopped.sourceDoc), '--whole'], as)).status, 7);
    back2();
    writeFileSync(file, JSON.stringify({ sourceDoc: stopped.sourceDoc, pages: PAGES }));
    world.h.clock.advance(30_000);
    const { version } = ok<WholeDone>(await world.gb([...LINE, file, '--whole'], as), 'the line the step gives');
    await worker.settled();
    assert.deepEqual([version?.pages, (await read(world, projectId, stopped.sourceDoc)).pages], ['1-3', [1, 2, 3]]);
});

// @lesson -- red with a version completed by the pages its stop left, whatever became of those before it (apps/cli/src/commands/memories.ts,
// endedWithoutItsPages): past its week the document is read without its first page, exit 0; under a newer version its pages are read by nobody. And red
// with the same of a run killed before it wrote a stop: its line printed the version whole, exit 0, its pages read by nobody, and forgot its plan.
test('@lesson a version whose first pages have ended -- a week passed with none of its own, its jobs kept or no longer, a newer version came, or its document was deleted -- is completed by no run: refused before any page, with what to do, which sends every page as a newer version', async (t) => {
    const s = await setting(t);
    const { world, as, projectId } = s;
    const worker = await world.worker(t);
    const WEEK = 7 * 86_400_000;
    /** A version left open at its second page, of a file that names its document or none. */
    const leftOpen = async (sourceDoc?: string): Promise<string> => {
        const file = fileOf(s, PAGES, sourceDoc);
        const back = maskerGoneAt(world, world.calls.mask + 2);
        assert.equal((await world.gb([...LINE, file, '--whole'], as)).status, 7);
        back();
        return file;
    };
    /** A week and a day with no page of it: its page ended by the queue's own sweep, and the person signed in again. */
    const weekPassed = async (): Promise<void> => {
        world.h.clock.advance(WEEK + 86_400_000);
        assert.equal((await endHeldPastHorizon(world.h.database.db, new Date(world.h.clock.now()), WEEK, 10)).found, 1);
        assert.equal((await world.gb(['auth', 'login'], as)).status, 0);
    };
    const refused = async (file: string, step: string, posts = 0): Promise<void> => {
        const { path, plan } = planKept(world);
        const from = world.h.answered.length;
        const run = await world.gb([...LINE, file, '--whole'], as);
        const said = JSON.parse(run.stdout) as { readonly code: string; readonly detail: string; readonly nextStep: string };
        assert.deepEqual([run.status, said.code, said.nextStep, postsFrom(world, from)], [1, 'document_plan_invalid', step, posts], run.stdout + run.stderr);
        assert.match(said.detail, /a newer version of the document came, the document was deleted, or a week passed with no page of that version/);
        assert.deepEqual(planKept(world).plan, plan, 'the plan as it was');
        rmSync(path);
    };

    // A week: the file names no document, and the plan alone holds its id.
    const unnamed = await leftOpen();
    const { sourceDoc } = planKept(world).plan;
    await weekPassed();
    await refused(unnamed, `Remove that plan, put "sourceDoc": "${sourceDoc}" in the file, or its pages are a new document's, and run the line again: it sends every page of the file, as a newer version of the document.`);
    writeFileSync(unnamed, JSON.stringify({ sourceDoc, pages: PAGES }));
    ok(await world.gb([...LINE, unnamed, '--whole'], as), 'the line the step gives');
    await worker.settled();
    assert.deepEqual(await read(world, projectId, sourceDoc), { version: 2, pages: [1, 2, 3] });

    // A week, and its jobs swept since: a file that names its document.
    const step = 'Remove that plan and run the line again: it sends every page of the file, as a newer version of the document.';
    const named = await leftOpen(DOCUMENT);
    await weekPassed();
    assert.ok(await sweepIngestJobs(world.h.database.db, new Date(world.h.clock.now() + 1), 100) > 0);
    await refused(named, step);

    // A newer version, read before the older one is run again.
    const older = await leftOpen(DOCUMENT);
    ok(await world.gb([...LINE, fileOf(s, ['TEST page one: another draft.', 'TEST page two: its end.'], DOCUMENT), '--whole'], as), 'the newer version');
    await worker.settled();
    assert.deepEqual(await read(world, projectId), { version: 3, pages: [1, 2] });
    await refused(older, step);
    ok(await world.gb([...LINE, older, '--whole'], as), 'the line the step gives');
    await worker.settled();
    assert.deepEqual(await read(world, projectId), { version: 4, pages: [1, 2, 3] });

    // The same of a run killed as its second page is masked, which wrote no stop: its first page, sent again, names the job that tells it.
    const lost = fileOf(s, ['TEST page one: a third draft.', 'TEST page two: longer.', 'TEST page three: its end.'], DOCUMENT);
    const first = ingestsAnswered(world, 1);
    const run = world.start([...LINE, lost, '--whole'], as);
    const unhook = atMasking(world, world.calls.mask + 2, () => { run.child.kill('SIGKILL'); });
    assert.equal((await run.done).signal, 'SIGKILL');
    unhook();
    await first;
    assert.equal(planKept(world).plan.stop, null);
    ok(await world.gb([...LINE, fileOf(s, PAGES.slice(0, 2), DOCUMENT), '--whole'], as), 'the newer version');
    await worker.settled();
    await refused(lost, step, 3);
    ok(await world.gb([...LINE, lost, '--whole'], as), 'the line the step gives');
    await worker.settled();
    assert.deepEqual((await read(world, projectId)).pages, [1, 2, 3]);

    // Its document deleted.
    const deleted = await leftOpen(DOCUMENT);
    const [row] = await world.h.scratch.sql<Array<{ id: string }>>`SELECT document_id AS id FROM core.documents WHERE project_id = ${projectId} AND source_doc = ${DOCUMENT}`;
    assert.deepEqual(await eraseDocument(world.h.database.db, { projectId, documentId: row!.id }), { erased: true });
    await refused(deleted, step);
    ok(await world.gb([...LINE, deleted, '--whole'], as), 'the line the step gives');
    await worker.settled();
    assert.deepEqual(await read(world, projectId), { version: 1, pages: [1, 2, 3] });
});

// @lesson -- red with the core's word alone asked of a version left open (apps/cli/src/commands/memories.ts, OPEN_VERSION_LASTS_MS): a key is told nothing
// of a page ended more than a day before, nor any credential of a version opened by a run killed before it wrote its stop, and either is completed
// without its first pages, exit 0; and with that instant kept as the plan was made, or moved by a stop that no page came before.
test('@lesson a version of which the plan knows no page come for as long as the core keeps one open is completed by no run, whatever the core can still say: a key\'s whose jobs are gone, and one whose run was killed before it wrote its stop; short of that it is completed; and a stop moves that instant only where a page came', async (t) => {
    assert.equal(OPEN_VERSION_LASTS_MS, HELD_PAGE_HORIZON_MS, 'the week the core gives a version');
    const world = await clientsWorld(t);
    const { person, agent } = await personMakesAgent(world);
    const s = { world, next: 0 };
    const quietFor = (ms: number) => (plan: KeptPlan): void => { plan.quietSince = new Date(Date.now() - ms).toISOString(); };
    /** A line that stops at its page `page`, counted from the first it sends. */
    const stoppedAt = async (page: number, file: string, by: GbOptions): Promise<void> => {
        const back = maskerGoneAt(world, world.calls.mask + page);
        assert.equal((await world.gb([...LINE, file, '--whole'], by)).status, 7);
        back();
    };
    for (const [what, by, edit] of [
        ['a key', agent, () => {}],
        ['a run killed before its stop', person, (plan: KeptPlan) => { plan.stop = null; }],
    ] as const) {
        const file = fileOf(s, PAGES);
        await stoppedAt(2, file, by);
        const kept = planKept(world);
        const past = planWritten(world, kept, (plan) => { edit(plan); quietFor(OPEN_VERSION_LASTS_MS)(plan); });
        const from = world.h.answered.length;
        const run = await world.gb([...LINE, file, '--whole'], by);
        assert.deepEqual([run.status, problemOf(run).code, world.h.answered.length - from], [1, 'document_plan_invalid', 0], `${what}: ${run.stdout}${run.stderr}`);
        assert.deepEqual(planKept(world).plan, past, `${what}: the plan as it was`);
        planWritten(world, kept, (plan) => { edit(plan); quietFor(OPEN_VERSION_LASTS_MS - 60_000)(plan); });
        world.h.clock.advance(30_000);
        const completed = await world.gb([...LINE, file, '--whole'], by);
        assert.deepEqual([completed.status, numbers(completed)], [0, [1, 2, 3]], `${what}, a minute short of it: ${completed.stderr}`);
    }

    // The instant: the plan's making; then the stop's, where a page came since the last.
    const file = fileOf(s, PAGES);
    await stoppedAt(2, file, person);
    const hour = (): string => planWritten(world, planKept(world), quietFor(3_600_000)).quietSince!;
    const before = hour();
    await stoppedAt(1, file, person);
    assert.equal(planKept(world).plan.quietSince, before, 'a stop no page came before');
    await stoppedAt(2, file, person);
    const { plan } = planKept(world);
    assert.deepEqual([plan.stop!.page, Date.now() - Date.parse(plan.quietSince!) < 60_000], [3, true], 'a stop past a page');
});

// @lesson -- red with any other answer taken for a version that has ended (apps/cli/src/commands/memories.ts, endedWithoutItsPages): at a stop at the first page, or while the core refused
// the question for a moment, the person was told to remove the plan, and to send again the pages it had. And red with the same asked of pages sent alone: the ones left were refused once
// the first one's job was kept no longer.
test('@lesson a run again goes on wherever nothing says that its version has ended: stopped at its first page, none of it with the core; the job of its first page asked past the person\'s rate; and pages sent alone, the first one\'s job kept no longer, of which nothing is asked', async (t) => {
    const s = await setting(t);
    const { world, projectId } = s;
    // The person's session in a file, for the CLI and for the lesson alike: the core counts the reads of a session and its key together.
    const key = await generateClientKey({ extractable: true });
    const { bearer } = await world.h.signIn(PERSON, { key });
    const as = { env: { GB_CREDENTIALS: join(world.home, 'signed-in.env') } };
    writeFileSync(as.env.GB_CREDENTIALS, `GB_SESSION=${bearer}\nGB_CLIENT_KEY=${await exportClientKey(key)}\nGB_PERSON=${'e'.repeat(64)}\n`, { mode: 0o600 });
    const data = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'data' }, { retries: 0 });
    /** A document stopped at its page `n`, sent to its end by a run again after `meanwhile`: the statuses of the jobs' reads which that run made. */
    const goesOn = async (n: number, flags: readonly string[], meanwhile: (plan: KeptPlan) => Promise<void>): Promise<number[]> => {
        const file = fileOf(s, PAGES);
        const back = maskerGoneAt(world, world.calls.mask + n);
        const stopped = await world.gb([...LINE, file, ...flags], as);
        assert.deepEqual([stopped.status, stopped.stderr.includes('stays open')], [7, n > 1 && flags.includes('--whole')], 'a version is left open where a page of one is with the core');
        back();
        const { plan } = planKept(world);
        await meanwhile(plan);
        const from = world.h.answered.length;
        const again = await world.gb([...LINE, file, ...flags], as);
        assert.deepEqual([ok<WholeDone>(again, `stopped at page ${n}, and run again`).version, numbers(again)], [plan.version ?? null, [1, 2, 3]]);
        return world.h.answered.slice(from).filter((a) => a.method === 'GET' && a.path?.includes('/jobs/') === true).map((a) => a.status);
    };
    assert.deepEqual(await goesOn(1, ['--whole'], async (plan) => { assert.deepEqual(plan.stop?.ingested, []); }), [], 'no page with the core: nothing to ask');
    assert.deepEqual(await goesOn(2, ['--whole'], async (plan) => {
        // The person's reads of the jobs' states spent, which come back with the world's clock: it stands still.
        const read = () => data.getJob({ projectId, jobId: plan.stop!.ingested[0]!.jobId }).then(() => null, (error: unknown) => (error instanceof GenesysBrainError ? error.code : String(error)));
        let refused = await read();
        for (let reads = 1; refused === null && reads < 1_000; reads += 1) refused = await read();
        assert.equal(refused, 'rate_limited');
    }), [429], 'asked once, and refused');
    assert.deepEqual(await goesOn(2, [], async () => {
        await (await world.worker(t)).settled();
        assert.ok(await sweepIngestJobs(world.h.database.db, new Date(world.h.clock.now() + 1), 100) > 0);
    }), [], 'pages sent alone: nothing asked');
});
