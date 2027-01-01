// A version that a run of `gb memories ingest --document <path> --whole` left short of its last page (apps/cli/src/commands/memories.ts), on the real CLI and core:
// who may go on with it, and what the CLI says to whoever may not. The key that began it completes it, or the person; another key of the app sends the file anew; a page
// sent alone is refused while it is open, and what `gb` says to do is a line it takes; and where it is over -- a newer edition came, a page sent alone closed it, or a week
// went by --, or its document was deleted, a run again stops at the first page that nobody will read, and the same line sends the file anew (testing/wholeDocuments.ts, as
// wholeDocuments.test.ts). Which versions are over is the core's to say (services/core/src/repositories/documentReceipt.test.ts, documentStageEnds.test.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { endHeldPastHorizon } from '../../services/core/src/repositories/documentStages.ts';
import { sweepIngestJobs } from '../../services/core/src/repositories/ingestJobs.ts';
import { eraseDocument } from '../../services/core/src/repositories/storeErasure.ts';
import { HELD_PAGE_HORIZON_MS } from '../../services/core/src/worker/ingestWorker.ts';
import { generateClientKey } from '../../packages/client/src/index.ts';
import type { Credential } from '../../packages/sdk/src/index.ts';
import { problemOf as problemOfCode } from '../../packages/surface/src/problems.ts';
import { PAGES, atMasking, documentsKept, ingestsAnswered, jobsOf, maskerGoneAt, problemOf, versionsOf, type KeptPlan } from './testing/documents.ts';
import { relayOf } from './testing/lyingCore.ts';
import { ok, personMakesAgent, signedInAgain } from './testing/person.ts';
import { DOCUMENT, LINE, fileOf, linesOf, numbers, pagesConfirmed, planKept, postsFrom, read, received, setting, type WholeDone } from './testing/wholeDocuments.ts';
import { PERSON, clientsWorld, type CliRun, type GbOptions } from './testing/world.ts';

// @lesson -- red with a version gone on with under another key than the one that began it (apps/cli/src/commands/memories.ts, the plan's key): that key had ended
// when the last page came, its pages were refused, and a reader got those of the edition before among the new ones, exit 0; after a kill the run was refused,
// memory_id_taken, for a page that the first key had sent. And red with a session's plan held to its session (context.ts, Writer): the person who signed in again
// sent every page twice.
test('@lesson a version goes with one key from its first page to its last: another key of the app that runs the line again -- the heir of one that ended, after a refusal; one that lives beside it, after a kill -- sends every page, as a newer version, and says so, and the edition is read whole; the same key, and the person signed in again, go on with the version begun', async (t) => {
    const world = await clientsWorld(t);
    const { agent, projectId, appId, keyId } = await personMakesAgent(world);
    const s = { world, next: 0 };
    const worker = await world.worker(t);
    const edition = (name: string) => ['one', 'two', 'three'].map((n) => `TEST page ${n} of the ${name} edition.`);
    /** What a reader gets of the document `sourceDoc`, its pages' texts in their order. */
    const texts = async (sourceDoc: string) => {
        await worker.settled();
        return (await world.h.scratch.sql<Array<{ text: string }>>`SELECT p.text FROM core.passages p JOIN core.documents d USING (project_id, document_id, version)
            WHERE p.project_id = ${projectId} AND d.source_doc = ${sourceDoc} ORDER BY p.page`).map((row) => row.text);
    };
    /** A key of the app, in a file of its own. */
    const key = async (name: string, ...flags: string[]): Promise<GbOptions> => {
        const file = join(world.home, `${name}.env`);
        ok(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', ...flags, '--out', file]), name);
        return { env: { GB_CREDENTIALS: file } };
    };
    /** A file of an edition, its first page sent `as`, and the version begun: by a run refused at its second page, or killed there before it kept what had gone. */
    const begun = async (name: string, as: GbOptions, how: 'refused' | 'killed' = 'refused', sourceDoc?: string) => {
        const file = fileOf(s, edition(name), sourceDoc);
        if (how === 'refused') {
            const back = maskerGoneAt(world, world.calls.mask + 2);
            assert.equal((await world.gb([...LINE, file, '--whole'], as)).status, 7, name);
            back();
        } else {
            const both = ingestsAnswered(world, 2);
            const run = world.start([...LINE, file, '--whole'], as);
            const unhook = atMasking(world, world.calls.mask + 2, () => { run.child.kill('SIGKILL'); });
            assert.equal((await run.done).signal, 'SIGKILL', name);
            unhook();
            await both;
        }
        const { plan } = planKept(world);
        assert.equal(plan.stop === null, how === 'killed', name);
        return { plan, file, from: world.h.answered.length };
    };
    /** The line run again `as`: the version its pages went as, how many were sent, and whether the run said that it sent them again. */
    const again = async ({ plan, file, from }: Awaited<ReturnType<typeof begun>>, as: GbOptions) => {
        const run = await world.gb([...LINE, file, '--whole'], as);
        const { version } = ok<WholeDone>(run, file);
        const said = `gb: sending ${plan.sourceDoc} again from its first page, as a newer version: another key of app:${appId} began this one, and a version is refused whole where the key of a page ends before its last page comes`;
        assert.deepEqual([numbers(run), documentsKept(world)], [[1, 2, 3], []]);
        return { goesOn: version?.id === plan.version!.id, sent: postsFrom(world, from), says: linesOf(run).includes(said), resumes: run.stderr.includes('gb: resuming') };
    };
    const [GOES_ON, ANEW] = [{ goesOn: true, sent: 2, says: false, resumes: true }, { goesOn: false, sent: 3, says: true, resumes: false }];

    ok(await world.gb([...LINE, fileOf(s, edition('first'), DOCUMENT), '--whole'], agent), 'an edition before');
    assert.deepEqual(await texts(DOCUMENT), edition('first'));
    const second = await begun('second', agent, 'refused', DOCUMENT);
    const heir = await key('heir', '--replaces', keyId, '--overlap', '0');
    assert.deepEqual(await again(second, heir), ANEW, 'the heir of a key that ended');
    assert.deepEqual(await texts(DOCUMENT), edition('second'), 'no page of the edition before');
    assert.deepEqual(await again(await begun('third', heir, 'killed', DOCUMENT), await key('other')), ANEW, 'a key beside the one that began it');
    assert.deepEqual(await texts(DOCUMENT), edition('third'));
    assert.deepEqual(await again(await begun('fourth', heir, 'refused', DOCUMENT), heir), GOES_ON, 'the same key');
    assert.deepEqual(await texts(DOCUMENT), edition('fourth'));
    const theirs = await begun('fifth', await signedInAgain(world));
    assert.deepEqual(await again(theirs, await signedInAgain(world)), GOES_ON, 'the person, signed in again');
    assert.deepEqual(await texts(theirs.plan.sourceDoc), edition('fifth'));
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
        assert.deepEqual([stopped.status, linesOf(stopped).includes(pagesConfirmed(1, 3))], [7, true], stopped.stderr);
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
// whole it is a document of its own, the pages admitted before the stop left beside it; with nothing said of the pages that go again; with its plan
// forgotten, which alone holds the id; and with its stop kept there: once the open version was complete, the run again sent the pages left alone, and
// its first page was read no more, exit 0.
test('@lesson a version opened, under its id, on a document whose file names none: the pages left are refused with the id to put in the file and how many pages go again, and the plan keeps that id alone, so that a run again sends every page', async (t) => {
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
    assert.deepEqual([said.code, said.nextStep.includes(`put "sourceDoc": "${stopped.sourceDoc}" in it, or its pages are a new document's, and run this line with --whole: `),
        said.nextStep.endsWith(' Either way all 3 pages of this file are sent, the 1 that had gone among them.')], ['version_open', true, true], said.nextStep);
    assert.equal(documentsKept(world).length, 2, 'its plan kept, beside the open version\'s');
    // The first way: the open version completed, four pages of it, and then this line, whose three pages take their places.
    const worker = await world.worker(t);
    ok(await world.gb([...LINE, elsewhere, '--whole'], as), 'the line that completes it');
    const alone = await world.gb([...LINE, file], as);
    assert.match(alone.stderr, new RegExp(`^gb: resuming ${stopped.sourceDoc} from its first page by the plan of .*: a page that the core has by it is not written twice$`, 'mu'));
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

/** What the same line does next where its version is over. */
const SENT_ANEW = 'Where this file is the edition to be read, run the same line again: it sends every page of the file, as a newer edition of the document.';

/** Why a version is over, where the core took a page of it into none. */
const ended = (sourceDoc: string) => `a newer edition of ${sourceDoc} came, or this one was ended by a week without its last page, by an erasure or by a page sent alone`;

/** A run of a file of three pages whose version is over, ended at its page `page`: refused, exit 1, in the words that say so, and why. */
function assertOver(run: CliRun, page: number, why: string): void {
    const said = JSON.parse(run.stdout) as { readonly code: string; readonly title: string; readonly detail: string; readonly nextStep: string };
    assert.deepEqual([run.status, said.code, said.title, said.detail, said.nextStep], [1, 'document_incomplete', 'The version of the document that this file had begun is over',
        `${why}: nobody reads this file whole, and no page after page ${page} of 3 was sent`, SENT_ANEW], run.stdout + run.stderr);
    assert.ok(linesOf(run).includes(`gb: next step: ${SENT_ANEW}`) && !run.stderr.includes('pages confirmed'), run.stderr);
}

// @lesson -- red with a run that goes on past a page taken into no version (apps/cli/src/commands/memories.ts, versionOver): each page after it is masked, and paid for, for
// nobody, and the line prints the document whole, exit 0. And red with its plan kept as it was, or forgotten where it alone holds the document's id: the same line is stopped
// again, or makes a second document.
test('@lesson a version that is over -- a week went by, its jobs kept or no longer, a newer edition came, a page sent alone closed it -- ends the run that goes on with it at the first page the core takes into no version, nothing sent after it; the same line, nothing removed by hand, then sends every page as a newer edition of the same document', async (t) => {
    const s = await setting(t);
    const { world, projectId, spaceId } = s;
    let { as } = s;
    const worker = await world.worker(t);
    /** A week and a day with no page of it: its page ended by the queue's own sweep, and the person signed in again. */
    const weekPassed = async (): Promise<void> => {
        world.h.clock.advance(HELD_PAGE_HORIZON_MS + 86_400_000);
        assert.equal((await endHeldPastHorizon(world.h.database.db, new Date(world.h.clock.now()), HELD_PAGE_HORIZON_MS, 10)).found, 1);
        as = await signedInAgain(world);
    };
    const ends: ReadonlyArray<readonly [string, string | undefined, (plan: KeptPlan) => Promise<void>]> = [
        ['a week, of a file that names no document', undefined, weekPassed],
        ['a week, and its jobs swept since', DOCUMENT, async () => {
            await weekPassed();
            assert.ok(await sweepIngestJobs(world.h.database.db, new Date(world.h.clock.now() + 1), 100) > 0);
        }],
        ['a newer edition, read', DOCUMENT, async () => {
            ok(await world.gb([...LINE, fileOf(s, PAGES.slice(0, 2), DOCUMENT), '--whole'], as), 'the newer edition');
            await worker.settled();
            assert.deepEqual((await read(world, projectId)).pages, [1, 2]);
        }],
        ['a page sent alone that closed it', DOCUMENT, async (plan) => {
            const key = await generateClientKey();
            const { bearer } = await world.h.signIn(PERSON, { key });
            const credential: Credential = { kind: 'session', bearer, clientKey: key, use: 'data' };
            await world.sdk(credential).ingestDocument({ projectId, spaceId, sourceDoc: DOCUMENT, closes: plan.version!.id, pages: ['TEST page one: another draft.'] });
        }],
    ];
    for (const [what, sourceDoc, end] of ends) {
        const file = fileOf(s, PAGES, sourceDoc);
        const back = maskerGoneAt(world, world.calls.mask + 2);
        assert.equal((await world.gb([...LINE, file, '--whole'], as)).status, 7, what);
        back();
        const { plan } = planKept(world);
        await end(plan);
        world.h.clock.advance(30_000);
        const from = world.h.answered.length;
        assertOver(await world.gb([...LINE, file, '--whole'], as), 2, ended(plan.sourceDoc));
        assert.equal(postsFrom(world, from), 1, `${what}: page three not sent`);
        if (sourceDoc !== undefined) {
            assert.deepEqual(documentsKept(world), [], `${what}: the plan forgotten, the file naming its document`);
        } else {
            const { plan: left } = planKept(world);
            assert.deepEqual([left.sourceDoc, left.stop, left.version?.pages], [plan.sourceDoc, null, '1-3'], what);
            const named = [plan, left].flatMap((each) => [each.version!.id, ...each.pages.flatMap((page) => [page.memoryId, page.idempotencyKey])]);
            assert.equal(new Set(named).size, named.length, `${what}: the document's id kept, and no other name`);
        }
        const again = await world.gb([...LINE, file, '--whole'], as);
        assert.deepEqual([ok<WholeDone>(again, `${what}: the same line`).sourceDoc, numbers(again), postsFrom(world, from)], [plan.sourceDoc, [1, 2, 3], 4], what);
        await worker.settled();
        assert.deepEqual((await read(world, projectId, plan.sourceDoc)).pages, [1, 2, 3], `${what}: read whole`);
        assert.deepEqual(documentsKept(world), []);
    }

    // Its document deleted: what the core refuses its next page with is the deletion, and the same line makes the document anew.
    const deleted = fileOf(s, PAGES, DOCUMENT);
    const back = maskerGoneAt(world, world.calls.mask + 2);
    assert.equal((await world.gb([...LINE, deleted, '--whole'], as)).status, 7);
    back();
    const [row] = await world.h.scratch.sql<Array<{ id: string }>>`SELECT document_id AS id FROM core.documents WHERE project_id = ${projectId} AND source_doc = ${DOCUMENT}`;
    assert.deepEqual(await eraseDocument(world.h.database.db, { projectId, documentId: row!.id }), { erased: true });
    const from = world.h.answered.length;
    const refused = await world.gb([...LINE, deleted, '--whole'], as);
    assert.deepEqual([refused.status, problemOf(refused).code, postsFrom(world, from), documentsKept(world)], [1, 'document_deleted', 1, []], refused.stdout + refused.stderr);
    ok(await world.gb([...LINE, deleted, '--whole'], as), 'the same line');
    await worker.settled();
    assert.deepEqual(await read(world, projectId), { version: 1, pages: [1, 2, 3] });
});

// @lesson -- red with a page taken into another document read as any other (apps/cli/src/commands/memories.ts, pageForNobody): a version was whole, its last
// answer lost, and its document deleted since; the same line sent the last page alone, exit 0, of a document short of its others for good. And red with an answer
// that names no document, which the 202 may be, read as another's.
test('@lesson a document deleted once it was whole, while its file\'s plan waits for its last answer, ends the run that goes on at the page that the core takes into a new document, and the same line sends the file whole; an answer that names no document ends nothing', async (t) => {
    const s = await setting(t);
    const { world, projectId } = s;
    let { as } = s;
    const worker = await world.worker(t);
    // Before the core, what comes back of a page: as it was given, lost on its way, or naming neither document nor version.
    let back: 'whole' | 'lost' | 'unnamed' = 'whole';
    const relay = await relayOf(t, world.connect, (answer) => {
        if (back === 'whole' || answer.method !== 'POST' || !answer.path.endsWith('/memories')) return answer;
        if (back === 'lost') return { ...answer, status: 503, headers: { ...answer.headers, 'content-type': 'application/problem+json' }, body: JSON.stringify(problemOfCode('masker_unavailable')) };
        const { documentId: _, version: __, ...unnamed } = JSON.parse(answer.body) as Readonly<Record<string, unknown>>;
        return { ...answer, body: JSON.stringify(unnamed) };
    });
    ok(await world.gb([...world.profileArgs().map((arg) => (arg === world.connect ? relay.url : arg)), '--force']), 'gb profile add, through the relay');
    /** A file stopped before its last page, and then run again with that page's answer as `then` leaves it. */
    const lastPage = async (then: 'lost' | 'unnamed'): Promise<{ readonly file: string; readonly run: CliRun }> => {
        const file = fileOf(s, PAGES, DOCUMENT);
        const here = maskerGoneAt(world, world.calls.mask + 3);
        assert.equal((await world.gb([...LINE, file, '--whole'], as)).status, 7);
        here();
        back = then;
        const run = await world.gb([...LINE, file, '--whole'], as);
        back = 'whole';
        await worker.settled();
        assert.deepEqual((await read(world, projectId)).pages, [1, 2, 3], `${then}: read whole`);
        return { file, run };
    };
    const { file, run } = await lastPage('lost');
    assert.deepEqual([run.status, planKept(world).plan.stop?.ingested.length], [7, 2], run.stdout + run.stderr);
    const [row] = await world.h.scratch.sql<Array<{ id: string }>>`SELECT document_id AS id FROM core.documents WHERE project_id = ${projectId} AND source_doc = ${DOCUMENT}`;
    assert.deepEqual(await eraseDocument(world.h.database.db, { projectId, documentId: row!.id }), { erased: true });
    world.h.clock.advance(2 * 86_400_000);
    assert.ok(await sweepIngestJobs(world.h.database.db, new Date(world.h.clock.now() - 86_400_000), 100) > 0, 'the jobs of its pages swept, a day past their end');
    as = await signedInAgain(world);
    const from = world.h.answered.length;
    assertOver(await world.gb([...LINE, file, '--whole'], as), 3, `${DOCUMENT} was deleted, and the pages that had gone with it`);
    assert.deepEqual([postsFrom(world, from), documentsKept(world)], [1, []], 'its last page alone, and the plan forgotten, the file naming its document');
    assert.deepEqual(numbers(await world.gb([...LINE, file, '--whole'], as)), [1, 2, 3], 'the same line');
    await worker.settled();
    assert.deepEqual((await read(world, projectId)).pages, [1, 2, 3], 'read whole');

    const unnamed = (await lastPage('unnamed')).run;
    assert.deepEqual(ok<{ pages: Array<{ documentId?: string }> }>(unnamed, 'an answer that names neither').pages.map((page) => page.documentId === undefined), [false, false, true], unnamed.stdout);
});

// @lesson -- red with the same of a run killed before it wrote a stop (apps/cli/src/commands/memories.ts, versionOver): its first page, asked again, is answered as it was
// received, and the line printed the version whole, exit 0. And red with any page of no version ending a run: of pages sent alone the ones after it were left unsent.
test('@lesson what a page is answered tells its run where its version is over, whenever that came: after a kill, no stop written, past the pages the core has; at the first page of a first run, overtaken while it was masked; and a page sent alone that was overtaken so ends nothing, the others being versions of their own', async (t) => {
    const s = await setting(t);
    const { world, as, projectId } = s;
    const worker = await world.worker(t);
    const newer = async (): Promise<void> => { ok(await world.gb([...LINE, fileOf(s, PAGES.slice(0, 2), DOCUMENT), '--whole'], as), 'the newer edition'); };

    const lost = fileOf(s, PAGES, DOCUMENT);
    const both = ingestsAnswered(world, 2);
    const killed = world.start([...LINE, lost, '--whole'], as);
    const unhook = atMasking(world, world.calls.mask + 2, () => { killed.child.kill('SIGKILL'); });
    assert.equal((await killed.done).signal, 'SIGKILL');
    unhook();
    await both;
    // Page two as the core took it once the run was gone: with it, or not.
    const held = await jobsOf(world, projectId);
    assert.deepEqual([planKept(world).plan.stop, held === 1 || held === 2], [null, true], `page one admitted: ${held}`);
    await newer();
    await worker.settled();
    world.h.clock.advance(30_000);
    const from = world.h.answered.length;
    assertOver(await world.gb([...LINE, lost, '--whole'], as), held + 1, ended(DOCUMENT));
    assert.equal(postsFrom(world, from), held + 1, 'the pages the core has, asked again, and the first it had not');

    /** A line whose first page is overtaken: held at its masking until a newer edition has come. */
    const overtaken = async (flags: readonly string[]): Promise<CliRun> => {
        const channel = world.channel as { ingestMask: typeof world.channel.ingestMask };
        const { ingestMask } = channel;
        let go = () => {};
        const gone = new Promise<void>((resolve) => { go = resolve; });
        const reached = new Promise<void>((resolve) => {
            channel.ingestMask = async (...args) => {
                channel.ingestMask = ingestMask;
                resolve();
                await gone;
                return ingestMask(...args);
            };
        });
        const run = world.start([...LINE, fileOf(s, PAGES, DOCUMENT), ...flags], as);
        await reached;
        await newer();
        go();
        return run.done;
    };
    const before = world.h.answered.length;
    assertOver(await overtaken(['--whole']), 1, ended(DOCUMENT));
    assert.deepEqual([postsFrom(world, before), documentsKept(world)], [3, []], 'its first page, and the two of the newer edition');
    const alone = await overtaken([]);
    assert.deepEqual(ok<{ pages: Array<{ version: number }> }>(alone, 'pages sent alone').pages.map((page) => page.version > 0), [false, true, true], alone.stdout);
    await worker.settled();
    const texts = await world.h.scratch.sql<Array<{ text: string }>>`SELECT p.text FROM core.passages p JOIN core.documents d USING (project_id, document_id, version) WHERE p.project_id = ${projectId} ORDER BY p.page`;
    assert.equal(texts.length, 3, `the newer edition's first page, and the two that came after it: ${JSON.stringify(texts)}`);
});

// @lesson -- red with a job read, or any other question asked, as a document is sent (apps/cli/src/commands/memories.ts): each is a round trip of every upload for what the pages'
// own answers say, and a question refused for a moment told a person to send again the pages that had gone.
test('@lesson a document is sent by its pages alone: a fresh upload sends each page once, whole or page by page, and a run again the pages left, whatever became of the jobs of those that had gone; beside them a run asks for nothing but the masker\'s certificates', async (t) => {
    const s = await setting(t);
    const { world, as, projectId } = s;
    /** What a run asked of the core beside the masker's certificates, in its order: each request's method, and its path past its Space's. */
    const askedBy = async (line: readonly string[], status: number): Promise<readonly string[]> => {
        const from = world.h.answered.length;
        const run = await world.gb(line, as);
        assert.equal(run.status, status, run.stdout + run.stderr);
        return world.h.answered.slice(from).map(({ method, path }) => `${String(method)} ${String(path).replace(/^.*\/spaces\/[^/]+/u, '')}`).filter((asked) => asked !== 'GET /v1/masker/certificates');
    };
    const PAGE = 'POST /memories';
    // The worker, once the first stops are past: a page sent alone has its stages at once, which would meet the masker gone. A version left open has none.
    let worker: Awaited<ReturnType<typeof world.worker>> | null = null;
    for (const flags of [[], ['--whole']]) {
        assert.deepEqual(await askedBy([...LINE, fileOf(s, PAGES), ...flags], 0), [PAGE, PAGE, PAGE], `a fresh upload ${flags.join()}`);
        await worker?.settled();
        // Stopped at its first page, none of it with the core; then at the next, one of them with it, its job ended and swept since.
        const file = fileOf(s, PAGES);
        for (const [stop, sent] of [[1, 1], [2, 2]] as const) {
            const back = maskerGoneAt(world, world.calls.mask + stop);
            assert.deepEqual(await askedBy([...LINE, file, ...flags], 7), Array.from({ length: sent }, () => PAGE), `stopped ${flags.join()}`);
            back();
        }
        worker ??= await world.worker(t);
        await worker.settled();
        await sweepIngestJobs(world.h.database.db, new Date(world.h.clock.now() + 1), 100);
        world.h.clock.advance(30_000);
        assert.deepEqual(await askedBy([...LINE, file, ...flags], 0), [PAGE, PAGE], `run again ${flags.join()}`);
    }
    assert.equal(await versionsOf(world, projectId), 2 + 6, 'one version of each document sent whole, and one of each page sent alone');
});
