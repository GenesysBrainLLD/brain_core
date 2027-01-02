// A document sent whole from the command line, `gb memories ingest --document <path> --whole` (apps/cli/src/commands/memories.ts), on the real
// CLI and core: its pages are one version, which takes the place of the whole document once the last of them has come, and which every run after
// a refusal, a signal or a kill completes, by the plan that held it before the first page went. A plan is followed as it was made, whole or page
// by page, and one whose version does not hold together with the document is refused before any page. What a reader sees is read off the core's
// own tables (testing/wholeDocuments.ts). What becomes of a version that a run left open is openVersions.test.ts's.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PAGES, atMasking, documentsKept, ingestsAnswered, jobsOf, maskerGoneAt, problemOf, stateOf, versionsOf, type KeptPlan } from './testing/documents.ts';
import { loopbackFront, profileThrough } from './testing/front.ts';
import { ok, personMakesAgent } from './testing/person.ts';
import { DOCUMENT, LINE, fileOf, linesOf, numbers, pagesConfirmed, planKept, planWritten, postsFrom, read, received, setting, stagesOf, type WholeDone } from './testing/wholeDocuments.ts';
import { clientsWorld } from './testing/world.ts';

// @lesson -- red with a document's pages sent alone whatever its line asks (apps/cli/src/commands/memories.ts): each is a version of its own, read as
// it comes, and the pages that the file no longer has stay.
test('@lesson a document sent whole is one version: read once its last page has come, the version before read until then, and the pages its file no longer has gone with it; page by page each page is read as it comes, and the pages past a shorter file\'s end stay', async (t) => {
    const s = await setting(t);
    const { world, as, projectId } = s;
    const worker = await world.worker(t);
    const first = await world.gb([...LINE, fileOf(s, PAGES, DOCUMENT), '--whole', '--publish', '--speaker', 'person', '--source', 'document'], as);
    const done = ok<WholeDone>(first, 'gb memories ingest --document --whole');
    assert.deepEqual([done.sourceDoc, done.version?.pages, numbers(first), documentsKept(world)], [DOCUMENT, '1-3', [1, 2, 3], []], first.stdout);
    await worker.settled();
    assert.deepEqual([await received(world, projectId), await read(world, projectId)], [[done.version!.id], { version: 1, pages: [1, 2, 3] }], 'one version, of every page');
    assert.deepEqual(await stagesOf(world, projectId), [[1, 1], [1, 2], [1, 3]], 'one brief');

    // Two pages, one of them changed: held at the second's masking, what a reader reads is the version before.
    const shorter = fileOf(s, [PAGES[0]!, 'TEST page two: in Prague.'], DOCUMENT);
    let go = () => {};
    const held = new Promise<void>((resolve) => { go = resolve; });
    const at = new Promise<void>((resolve) => { atMasking(world, world.calls.mask + 2, resolve); });
    world.holdMasking(world.calls.mask + 2, held);
    const second = world.start([...LINE, shorter, '--whole', '--publish', '--speaker', 'person', '--source', 'document'], as);
    await at;
    await worker.settled();
    assert.deepEqual(await read(world, projectId), { version: 1, pages: [1, 2, 3] }, 'its first page received, and the version before read');
    go();
    const run = await second.done;
    assert.equal(run.status, 0, run.stdout + run.stderr);
    await worker.settled();
    assert.deepEqual(await read(world, projectId), { version: 2, pages: [1, 2] }, 'the page the file no longer has gone');
    assert.equal(await versionsOf(world, projectId), 2);

    // The control: one page sent alone is read as soon as it has come, the page past the file's end with it.
    const alone = await world.gb([...LINE, fileOf(s, ['TEST page one: Ada met Bertrand.'], DOCUMENT), '--publish', '--speaker', 'person', '--source', 'document'], as);
    assert.equal(ok<WholeDone>(alone, 'gb memories ingest --document').version, null);
    await worker.settled();
    assert.deepEqual([await read(world, projectId), (await received(world, projectId)).at(-1)], [{ version: 3, pages: [1, 2] }, null]);
});

// @lesson -- red with the version minted at a run's own start and not kept in the plan: the run again opens a version of its own, which holds
// the pages left alone or every page anew, the version of the run before left open, its pages written and never read. And red with a stop that says
// nothing of the pages that went (apps/cli/src/commands/memories.ts, sayConfirmed): only the page's own refusal was printed; or that says it of none.
test('@lesson a run of a document sent whole that stops -- refused, by a signal, killed before the core has its page and after -- leaves the plan that holds its version, and the runs after it complete that version, no page sent twice where its stop is known, none lost', async (t) => {
    // By an agent's key, as the others by a person's session: the plan is its writer's either way.
    const world = await clientsWorld(t);
    const { agent, projectId } = await personMakesAgent(world);
    const file = fileOf({ world, next: 0 }, [...PAGES, 'TEST page four: a lecture.', 'TEST page five: its notes.']);
    // Refused at its first page: the plan kept, and no page said confirmed, for none was.
    const masked = maskerGoneAt(world, world.calls.mask + 1);
    const none = await world.gb(['--no-retry', ...LINE, file, '--whole'], agent);
    masked();
    assert.deepEqual([none.status, problemOf(none).document?.ingested, planKept(world).plan.stop?.page], [7, [], 1], none.stdout + none.stderr);
    assert.doesNotMatch(none.stderr, /pages confirmed/u);
    // Refused at page two.
    const back = maskerGoneAt(world, world.calls.mask + 2);
    const refused = await world.gb([...LINE, file, '--whole'], agent);
    back();
    assert.equal(refused.status, 7, refused.stdout + refused.stderr);
    const { plan } = planKept(world);
    assert.deepEqual([plan.version?.pages, plan.stop?.page, plan.stop?.version], ['1-5', 2, plan.version], 'the version, and the stop of it');
    assert.ok(linesOf(refused).includes(pagesConfirmed(1, 5, plan.sourceDoc)), refused.stderr);
    assert.deepEqual(await received(world, projectId), [plan.version!.id]);
    // By a signal while page three is with the masker, its answer not waited for: the page is sent again as it was, whichever the core has.
    const signalled = world.start([...LINE, file, '--whole'], agent);
    const unhook = atMasking(world, world.calls.mask + 2, () => { signalled.child.kill('SIGINT'); });
    const three = ingestsAnswered(world, 2);
    const interrupted = await signalled.done;
    unhook();
    await three;
    assert.deepEqual([interrupted.status, problemOf(interrupted).document?.page], [130, 3], interrupted.stdout + interrupted.stderr);
    assert.ok(linesOf(interrupted).includes(pagesConfirmed(2, 5, plan.sourceDoc)), interrupted.stderr);
    assert.deepEqual([planKept(world).plan.version, planKept(world).plan.stop?.page], [plan.version, 3], 'the same version');
    // Killed as page four is about to be sent, page three with the core: the stop stands at page three, which is sent again as it was.
    const before = world.h.answered.length;
    const killed = world.start([...LINE, file, '--whole'], agent);
    const at = atMasking(world, world.calls.mask + 1, () => { killed.child.kill('SIGKILL'); });
    const taken = ingestsAnswered(world, 1);
    assert.equal((await killed.done).signal, 'SIGKILL');
    at();
    await taken;
    assert.equal(postsFrom(world, before), 1);
    assert.deepEqual([planKept(world).plan.version, planKept(world).plan.stop?.page], [plan.version, 3], 'a kill writes nothing');
    const again = await world.gb([...LINE, file, '--whole'], agent);
    const done = ok<WholeDone>(again, 'gb memories ingest --document --whole, again');
    assert.match(again.stderr, new RegExp(`^gb: resuming ${plan.sourceDoc} at page 3 by the plan of `, 'mu'));
    assert.deepEqual([done.version, numbers(again), documentsKept(world)], [plan.version, [1, 2, 3, 4, 5], []]);
    assert.deepEqual(done.pages.map((page) => page.memoryId), plan.pages.map((page) => page.memoryId), 'each page as the first run sent it');
    assert.deepEqual([await received(world, projectId), await jobsOf(world, projectId)], [[plan.version!.id], 5], 'one version received, one job a page');
    const worker = await world.worker(t);
    await worker.settled();
    assert.deepEqual(await read(world, projectId, plan.sourceDoc), { version: 1, pages: [1, 2, 3, 4, 5] });
});

// @lesson -- red with a run killed before any stop was written that opens a version of its own (apps/cli/src/commands/memories.ts, the version given
// with the pages): the first page, sent again under its key, is another request, refused, or a second version.
test('@lesson a run of a document sent whole killed at its first pages, no stop written: its plan held the version before the first went, and a run again sends every page of it as it was sent; two runs at once send one version', async (t) => {
    const s = await setting(t);
    const { world, as, projectId } = s;
    const file = fileOf(s, PAGES);
    const both = ingestsAnswered(world, 2);
    const run = world.start([...LINE, file, '--whole'], as);
    const unhook = atMasking(world, world.calls.mask + 2, () => { run.child.kill('SIGKILL'); });
    assert.equal((await run.done).signal, 'SIGKILL');
    unhook();
    await both;
    const { plan } = planKept(world);
    assert.deepEqual([plan.stop, plan.version?.pages, await received(world, projectId)], [null, '1-3', [plan.version!.id]], 'the plan, kept before the first page went');
    // At once by construction: no page past the first is masked until both say they follow the plan (documents.test.ts).
    const [one, two] = [world.start([...LINE, file, '--whole'], as), world.start([...LINE, file, '--whole'], as)];
    world.holdMasking(world.calls.mask + 2, Promise.race([Promise.all([one.stderrMatching(/resum/), two.stderrMatching(/resum/)]), one.done, two.done]).catch(() => undefined));
    const ended = await Promise.all([one.done, two.done]);
    assert.deepEqual(ended.map((each) => [each.status, (JSON.parse(each.stdout) as WholeDone).version]), [[0, plan.version], [0, plan.version]], ended.map((each) => each.stderr).join(''));
    assert.deepEqual([await received(world, projectId), await jobsOf(world, projectId), documentsKept(world)], [[plan.version!.id], 3, []], 'one version, one job a page');
});

// @lesson -- red with a plan followed whichever way its line asks (apps/cli/src/commands/memories.ts): the pages left of a version sent alone are
// refused by it, 409 version_open, and the pages left of pages sent alone, sent whole, take the ones before them away.
test('@lesson a plan made with --whole is not followed without it, nor the other way round: refused before any page, with the line to run, the plan as it was; that line resumes it', async (t) => {
    const s = await setting(t);
    const { world, as } = s;
    for (const [made, asked, said] of [
        [['--whole'], [], 'the document\'s plan was made with --whole, and its pages are one version: run it as it was made, with --whole'],
        [[], ['--whole'], 'the document\'s plan was made without --whole, and each of its pages is sent alone: run it as it was made, without --whole'],
    ] as const) {
        const file = fileOf(s, PAGES);
        const back = maskerGoneAt(world, world.calls.mask + 2);
        assert.equal((await world.gb([...LINE, file, ...made], as)).status, 7);
        back();
        const kept = readFileSync(planKept(world).path, 'utf8');
        const from = world.h.answered.length;
        const other = await world.gb([...LINE, file, ...asked], as);
        assert.deepEqual([other.status, problemOf(other).code, problemOf(other).detail, postsFrom(world, from)], [2, 'usage', said, 0], other.stdout);
        assert.equal(readFileSync(planKept(world).path, 'utf8'), kept, 'the plan as it was');
        const again = await world.gb([...LINE, file, ...made], as);
        assert.deepEqual([again.status, numbers(again), postsFrom(world, from)], [0, [1, 2, 3], 2], again.stdout + again.stderr);
    }
});

// @lesson -- red with a plan's version followed as it stands (apps/cli/src/commands/memories.ts, planOf): a list short of a page has the core retire
// it, exit 0, and a stop of another version than the plan's sends the pages left as a version that the pages before are not in.
test('@lesson a plan whose version does not hold together with the document is refused before any page, though its MAC holds: an id or a list of no version\'s form, a list of other pages than the file\'s, a stop of another version or of none, a stop that closes one, a version the plan does not hold; and one holding a member more is a later release\'s', async (t) => {
    const s = await setting(t);
    const { world, as } = s;
    const file = fileOf(s, PAGES);
    const back = maskerGoneAt(world, world.calls.mask + 2);
    assert.equal((await world.gb([...LINE, file, '--whole'], as)).status, 7);
    back();
    const { path, plan } = planKept(world);
    const other = { id: 'f'.repeat(32), pages: '1-3' };
    const [reads, holds, later] = ['it is no plan', 'its stop names another version than its pages are sent as', 'a later release\'s CLI wrote it'];
    const cases: ReadonlyArray<readonly [string, string, (plan: KeptPlan) => void]> = [
        ['its id in another form', reads, (p) => { p.version!.id = 'F'.repeat(32); }],
        ['its id no text, a list of one', reads, (p) => { Object.assign(p.version!, { id: [p.version!.id] }); }],
        ['its list no text', reads, (p) => { Object.assign(p.version!, { pages: 3 }); }],
        ['null for a version', reads, (p) => { Object.assign(p, { version: null }); }],
        ['its list short of a page, the stop\'s too', 'its version is not of every page of the document', (p) => { p.version!.pages = '1-2'; Object.assign(p.stop!, { version: { ...p.version } }); }],
        ['its list a page longer, the stop\'s too', 'its version is not of every page of the document', (p) => { p.version!.pages = '1-4'; Object.assign(p.stop!, { version: { ...p.version } }); }],
        ['its stop of another version', holds, (p) => { p.stop!.version = other; }],
        ['its stop of a list of its own', holds, (p) => { p.stop!.version = { id: p.version!.id, pages: '2-3' }; }],
        ['its stop of none', holds, (p) => { p.stop!.version = null; }],
        ['its stop closing one', holds, (p) => { p.stop!.closes = other.id; }],
        ['the version its stop names not its own', holds, (p) => { delete p.version; }],
        ['a member more in it', later, (p) => { Object.assign(p.version!, { zone: 'TEST-zone' }); }],
    ];
    for (const [what, why, edit] of cases) {
        const edited = planWritten(world, { path, plan }, edit);
        const from = world.h.answered.length;
        // Asked as the plan is made: the plan that lost its version would be a page-by-page one's.
        const run = await world.gb([...LINE, file, ...('version' in edited ? ['--whole'] : [])], as);
        assert.deepEqual([run.status, problemOf(run).code, postsFrom(world, from)], [1, 'document_plan_invalid', 0], `${what}: ${run.stdout}${run.stderr}`);
        assert.ok(problemOf(run).detail?.includes(why), `${what}: ${String(problemOf(run).detail)}`);
    }
    writeFileSync(path, JSON.stringify(plan));
    const control = await world.gb([...LINE, file, '--whole'], as);
    assert.deepEqual([control.status, numbers(control)], [0, [1, 2, 3]], `the control: ${control.stdout}${control.stderr}`);
});

// @lesson -- red with a document sent whole without what its line asks beside it (apps/cli/src/commands/memories.ts, its call of ingestDocument): private though --publish asked for it
// published, its pages declared by nobody, or a page refused sent again and again under --no-retry.
test('@lesson a document sent whole carries what its line asks with every page, those a run again sends as well: its publication and its declaration; and with --no-retry a page is sent once', async (t) => {
    const s = await setting(t);
    const { world, as, projectId } = s;
    const line = [...LINE, fileOf(s, PAGES, DOCUMENT), '--whole', '--publish', '--speaker', 'agent', '--source', 'said'];
    const from = world.h.answered.length;
    const back = maskerGoneAt(world, world.calls.mask + 2);
    assert.equal((await world.gb(line, as)).status, 7);
    back();
    assert.equal(postsFrom(world, from), 2, 'the second page refused, and not sent again');
    ok(await world.gb(line, as), 'the pages left');
    const asked = await world.h.scratch.sql<Array<{ page: number; publish: boolean | null; speaker: string; source: string }>>`
        SELECT page_number AS page, (request -> 'publishToSpace')::text::boolean AS publish, speaker, source FROM core.ingest_jobs WHERE project_id = ${projectId} AND kind = 'page' ORDER BY 1`;
    assert.deepEqual(asked.map((page) => ({ ...page })), [1, 2, 3].map((page) => ({ page, publish: true, speaker: 'agent', source: 'said' })));
    await (await world.worker(t)).settled();
    const [document] = await world.h.scratch.sql<Array<{ version: number; published: boolean }>>`
        SELECT version, space_publication IS NOT NULL AS published FROM core.documents WHERE project_id = ${projectId} AND source_doc = ${DOCUMENT}`;
    assert.deepEqual({ ...document }, { version: 1, published: true }, 'its one version, published');
});

// @lesson -- red with --whole taken beside a write that has no pages, and dropped (apps/cli/src/commands/memories.ts, ingestFlags).
test('@lesson --whole goes with --document alone: beside a text, a file or records it is refused before any request', async (t) => {
    const s = await setting(t);
    const { world, as } = s;
    const text = join(world.workdir, 'TEST.txt');
    writeFileSync(text, 'TEST: a memory.');
    const from = world.h.answered.length;
    for (const given of [['--content', 'TEST: a memory.'], ['--file', text], ['--records', text, '--type', `typ_${'0'.repeat(24)}@1`]]) {
        const run = await world.gb(['memories', 'ingest', ...given, '--whole'], as);
        assert.deepEqual([run.status, problemOf(run).code, problemOf(run).detail], [2, 'usage', '--whole sends the pages of a document as one version: it goes with --document <path>'], given[0]);
    }
    assert.equal(world.h.answered.length, from, 'no request made');
    // The control: the document of no page is the client's refusal, given whole or not, at the first run of it and at the next.
    const none = fileOf(s, []);
    for (const flags of [[], ['--whole']]) {
        for (const time of ['first', 'next']) {
            const run = await world.gb([...LINE, none, ...flags], as);
            assert.deepEqual([run.status, problemOf(run).code, problemOf(run).detail], [2, 'invalid_request', 'a document is one page at least'], `${flags.join()} ${time}: ${run.stdout}`);
        }
        for (const name of documentsKept(world)) writeFileSync(stateOf(world, join('documents', name)), '');
        s.next += 1;
        writeFileSync(none, JSON.stringify({ pages: [], sourceDoc: DOCUMENT }));
    }
});

// @lesson -- red with the plan forgotten once the document is sent, whatever became of it (apps/cli/src/commands/memories.ts, sameLine): the same line, run again, made
// a new document of a file that names none, beside the one refused; and red with a plan that holds the pages' old names: each page's answer its first job's.
test('@lesson a document sent whole and refused whole, a person erased from its project as it came: the line says so, a reader has what was there before, and the same line, run again, sends the whole file as its next version', async (t) => {
    const s = await setting(t);
    const { world, as, projectId } = s;
    const worker = await world.worker(t);
    for (const named of [true, false]) {
        // The first page is masked and received, and the project's mark moves before the second: an erasure committed since.
        const file = fileOf(s, PAGES, named ? DOCUMENT : undefined);
        const before = named ? ok<WholeDone>(await world.gb([...LINE, fileOf(s, [...PAGES, 'The edition before had a fourth page.'], DOCUMENT), '--whole', '--wait'], as), 'the edition before') : null;
        if (before !== null) assert.deepEqual(await read(world, projectId), { version: 1, pages: [1, 2, 3, 4] });
        const moved = atMasking(world, world.calls.mask + 2, () => void world.h.scratch.sql`UPDATE core.erasure_marks SET mark = mark + 1 WHERE project_id = ${projectId}`.execute());
        const refused = await world.gb([...LINE, file, '--whole', '--wait-all'], as);
        moved();
        assert.equal(refused.status, 2, refused.stdout + refused.stderr);
        const { sourceDoc } = JSON.parse(refused.stdout) as WholeDone;
        assert.deepEqual(linesOf(refused).filter((line) => line.includes('refused') || line.includes('next step')), [
            'gb: the document was refused whole (masked_before_an_erasure): none of its 3 pages is written, and a reader has of it what was there before',
            'gb: next step: run this line again: it sends the whole file as a newer version of the document.',
        ]);
        if (before !== null) assert.deepEqual(await read(world, projectId), { version: 1, pages: [1, 2, 3, 4] }, 'the edition before, whole');
        assert.equal(documentsKept(world).filter((name) => name.endsWith('.json')).length, named ? 0 : 1, 'a plan kept where the file names no document');
        const again = ok<WholeDone>(await world.gb([...LINE, file, '--whole', '--wait-all'], as), 'the same line again');
        assert.equal(again.sourceDoc, sourceDoc, 'the same document');
        assert.deepEqual(await read(world, projectId, sourceDoc), { version: named ? 3 : 2, pages: [1, 2, 3] }, 'its next version, whole');
        assert.deepEqual(documentsKept(world).filter((name) => name.endsWith('.json')), [], 'and no plan left');
    }
    await worker.settled();
});

// @lesson -- red with the failure of a later page's read told alone (apps/cli/src/commands/jobs.ts, sayKnown): the first page is read refused, and nobody is told; and with a
// signal that cuts a read told as the command line's own failure, to be run again (readJob).
test('@lesson a document sent whole whose first page is read refused and whose second cannot be read, by the transport or for a signal: the line says so before that failure, the page, what is not known, the line that follows it and what to do then; the stdout holds the ingest\'s answer and the failure', async (t) => {
    const s = await setting(t);
    const { world, as, projectId } = s;
    const front = await loopbackFront(t, world.connect);
    ok(await world.gb([...profileThrough(world, 'default', front.url), '--force']), 'gb profile add, through the front');
    await world.worker(t);
    for (const [flag, signalled, exit, code] of [['--wait', false, 7, 'transport_failed'], ['--wait-all', true, 130, 'interrupted']] as const) {
        const moved = atMasking(world, world.calls.mask + 2, () => void world.h.scratch.sql`UPDATE core.erasure_marks SET mark = mark + 1 WHERE project_id = ${projectId}`.execute());
        const started = world.start([...LINE, fileOf(s, PAGES, DOCUMENT), '--whole', flag], as);
        const asked = new Set<string>();
        const second = (method: string, path: string) => method === 'GET' && path.includes('/jobs/') && asked.add(path).size === 2;
        front.arm(second, { drop: true, ...(signalled ? { before: async () => { started.child.kill('SIGINT'); await started.done; } } : {}) });
        const run = await started.done;
        moved();
        const [done, failure] = run.stdout.trim().split(/\n(?=\{)/u).map((text) => JSON.parse(text) as WholeDone & { readonly code?: string });
        assert.deepEqual([run.status, failure?.code], [exit, code], run.stdout + run.stderr);
        const [first, next] = done!.pages;
        assert.deepEqual(linesOf(run).slice(0, 4).map((line) => line.replace(/^(gb: (?:transport_failed|interrupted)): .*$/u, '$1')), [
            `gb: page 1's job ${first!.jobId} ended refused (masked_before_an_erasure): nothing of it is written, and no later stage follows it`,
            `gb: the document is not written as it was sent, and what became of its pages 2-3 is not known: gb jobs get ${next!.jobId} --wait follows page 2's job, `
                + 'for whoever sent the page, until a day after its end, and the ingest\'s answer holds the jobId of each',
            'gb: next step: see what became of every page; where this file is still the edition to be read, put right what its outcome names, '
                + `then send the document again with --whole, and "sourceDoc": "${DOCUMENT}" in its file, or its pages are a new document's.`,
            `gb: ${code}`,
        ]);
        assert.equal(ok<{ readonly state: string }>(await world.gb(['jobs', 'get', next!.jobId, '--wait'], as), 'the line it says').state, 'refused');
    }
});

// @lesson -- red with a document's pages sent alone whatever its line asks (apps/cli/src/commands/memories.ts): each is a version of its own, and its wait
// ends with the last one's stages, those of the others begun for nothing.
test('@lesson --wait and --wait-all follow a document sent whole as they follow one sent page by page: to the end of its version\'s first stage, and of its last, one version with each stage once', async (t) => {
    const s = await setting(t);
    const { world, as, projectId } = s;
    const worker = await world.worker(t);
    const waited = await world.gb([...LINE, fileOf(s, PAGES, DOCUMENT), '--whole', '--wait-all'], as);
    const done = ok<WholeDone>(waited, 'gb memories ingest --document --whole --wait-all');
    assert.equal(done.version?.pages, '1-3');
    assert.match(waited.stderr, /its last stage has ended\n$/u);
    assert.deepEqual([await versionsOf(world, projectId), await stagesOf(world, projectId)], [1, [[1, 1], [1, 2], [1, 3]]], 'one version, each stage of it once');
    const ends = await world.gb([...LINE, fileOf(s, PAGES, DOCUMENT), '--whole', '--wait'], as);
    assert.equal(ends.status, 0, ends.stdout + ends.stderr);
    assert.match(ends.stderr, new RegExp(`^gb: the write's job has succeeded, and its brief and its records may go on: gb jobs get ${(JSON.parse(ends.stdout) as WholeDone).pages[2]!.jobId} --wait-all `, 'mu'));
});
