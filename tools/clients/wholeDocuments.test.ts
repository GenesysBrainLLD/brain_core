// A document sent whole from the command line, `gb memories ingest --document <path> --whole` (apps/cli/src/commands/memories.ts), on the real
// CLI and core: its pages are one version, which takes the place of the whole document once the last of them has come, and which every run after
// a refusal, a signal or a kill completes, by the plan that held it before the first page went. A plan is followed as it was made, whole or page
// by page, and one whose version does not hold together with the document is refused before any page. Where a version is open, a page sent alone
// is refused, and what `gb` says to do is a line it takes. What a reader sees is read off the core's own tables, as the documents' other suites
// read it (testing/documents.ts).

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { endHeldPastHorizon } from '../../services/core/src/repositories/documentStages.ts';
import { sweepIngestJobs } from '../../services/core/src/repositories/ingestJobs.ts';
import { eraseDocument } from '../../services/core/src/repositories/storeErasure.ts';
import { HELD_PAGE_HORIZON_MS } from '../../services/core/src/worker/ingestWorker.ts';
import { OPEN_VERSION_LASTS_MS, planMac } from '../../apps/cli/src/commands/memories.ts';
import { localSecret } from '../../apps/cli/src/store.ts';
import { exportClientKey, generateClientKey, type DocumentVersion } from '../../packages/client/src/index.ts';
import { GenesysBrainError } from '../../packages/sdk/src/index.ts';
import { PAGES, atMasking, documentsKept, ingestsAnswered, jobsOf, maskerGoneAt, passagesOf, problemOf, stateOf, versionsOf, type DocumentDone, type KeptPlan } from './testing/documents.ts';
import { ok, personMakesAgent, personMakesWorkspace } from './testing/person.ts';
import { PERSON, clientsWorld, type CliRun, type ClientsWorld, type GbOptions } from './testing/world.ts';

const DOCUMENT = 'pdf_0123456789abcdef';
const LINE = ['--no-retry', 'memories', 'ingest', '--document'] as const;

/** What the CLI prints of a document sent whole: its version beside what it prints of any. */
type WholeDone = DocumentDone & { readonly version: DocumentVersion | null };

type Setting = { readonly world: ClientsWorld; readonly as: GbOptions; readonly projectId: string; next: number };

async function setting(t: TestContext): Promise<Setting> {
    const world = await clientsWorld(t);
    const { person, projectId } = await personMakesWorkspace(world);
    return { world, as: person, projectId, next: 0 };
}

/** A file of `pages`, under `sourceDoc` where it names one; the world's clock moved on, a burst's sealed ingests refilled with it. */
function fileOf(s: Pick<Setting, 'world' | 'next'>, pages: readonly string[], sourceDoc?: string): string {
    s.world.h.clock.advance(30_000);
    s.next += 1;
    const path = join(s.world.workdir, `doc-${s.next}.json`);
    writeFileSync(path, JSON.stringify({ ...(sourceDoc === undefined ? {} : { sourceDoc }), pages }));
    return path;
}

/** The one plan the CLI keeps, its path and its JSON. */
function planKept(world: ClientsWorld): { readonly path: string; readonly plan: KeptPlan } {
    const names = documentsKept(world).filter((name) => name.endsWith('.json'));
    assert.equal(names.length, 1, `one plan kept: ${names.join(', ')}`);
    const path = stateOf(world, join('documents', names[0]!));
    return { path, plan: JSON.parse(readFileSync(path, 'utf8')) as KeptPlan };
}

/** The plan kept at `path` written again as `edit` leaves it, its MAC the CLI's own over what it then holds. */
function planWritten(world: ClientsWorld, { path, plan }: ReturnType<typeof planKept>, edit: (plan: KeptPlan) => void): KeptPlan {
    const { mac: _, ...bare } = structuredClone(plan);
    edit(bare as KeptPlan);
    const secret = localSecret(stateOf(world, 'local.secret'), process.platform);
    const written = { ...bare, mac: planMac(secret, basename(path), bare as unknown as Parameters<typeof planMac>[2]) } as KeptPlan;
    writeFileSync(path, JSON.stringify(written));
    return written;
}

/** The versions the core received of the project's documents, in their order: the id of one sent whole, none of a page sent alone. */
const received = async (world: ClientsWorld, projectId: string): Promise<Array<string | null>> => (await world.h.scratch.sql<Array<{ id: string | null }>>`
    SELECT version_id AS id FROM core.document_receipts WHERE project_id = ${projectId} ORDER BY document_id, version`).map(({ id }) => id);

/** What a reader sees of the document: its version, and the pages that hold a passage in it. */
async function read(world: ClientsWorld, projectId: string, sourceDoc = DOCUMENT): Promise<{ readonly version: number; readonly pages: readonly number[] }> {
    const rows = (await passagesOf(world, projectId)).filter((row) => row.source_doc === sourceDoc);
    assert.equal(new Set(rows.map((row) => row.version)).size, 1, `one version read: ${JSON.stringify(rows)}`);
    return { version: rows[0]!.version, pages: rows.map((row) => row.page) };
}

/** The stages of the project's documents, each its version's and its number, in their order: what the worker was asked to run. */
const stagesOf = async (world: ClientsWorld, projectId: string): Promise<Array<readonly [number, number]>> => (await world.h.scratch.sql<Array<{ version: number; stage: number }>>`
    SELECT document_version AS version, stage FROM core.ingest_jobs WHERE project_id = ${projectId} AND kind = 'stage' ORDER BY 1, 2`).map(({ version, stage }) => [version, stage]);

/** The requests of an ingest the core answered from `from` on. */
const postsFrom = (world: ClientsWorld, from: number) => world.h.answered.slice(from).filter((a) => a.method === 'POST' && a.path?.endsWith('/memories') === true).length;

const numbers = (run: CliRun) => (JSON.parse(run.stdout) as WholeDone).pages.map((page) => page.number);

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

/** What a run stopped with `sent` of its `pages` pages in says of the version it leaves open, as a line of its stderr; without `sourceDoc` where the file names its document. */
const staysOpen = (sent: number, pages: number, sourceDoc?: string): string => `gb: the version stays open, ${sent} of its ${pages} pages sent: run this line again to complete it. `
    + `A corrected file, sent the same way, takes its place${sourceDoc === undefined ? '' : ` if it holds "sourceDoc": "${sourceDoc}"; else its pages are a new document's`}`;
const linesOf = (run: CliRun): readonly string[] => run.stderr.split('\n');

// @lesson -- red with the version minted at a run's own start and not kept in the plan: the run again opens a version of its own, which holds
// the pages left alone or every page anew, the version of the run before left open, its pages written and never read. And red with a stop that says
// nothing of the version it leaves open (apps/cli/src/commands/memories.ts, sayLeftOpen): only the page's own refusal was printed.
test('@lesson a run of a document sent whole that stops -- refused, by a signal, killed before the core has its page and after -- leaves the plan that holds its version, and the runs after it complete that version, no page sent twice where its stop is known, none lost', async (t) => {
    // By an agent's key, as the others by a person's session: the plan is its writer's either way.
    const world = await clientsWorld(t);
    const { agent, projectId } = await personMakesAgent(world);
    const file = fileOf({ world, next: 0 }, [...PAGES, 'TEST page four: a lecture.', 'TEST page five: its notes.']);
    // Refused at page two.
    const back = maskerGoneAt(world, world.calls.mask + 2);
    const refused = await world.gb([...LINE, file, '--whole'], agent);
    back();
    assert.equal(refused.status, 7, refused.stdout + refused.stderr);
    const { plan } = planKept(world);
    assert.deepEqual([plan.version?.pages, plan.stop?.page, plan.stop?.version], ['1-5', 2, plan.version], 'the version, and the stop of it');
    assert.ok(linesOf(refused).includes(staysOpen(1, 5, plan.sourceDoc)), refused.stderr);
    assert.deepEqual(await received(world, projectId), [plan.version!.id]);
    // By a signal while page three is with the masker, its answer not waited for: the page is sent again as it was, whichever the core has.
    const signalled = world.start([...LINE, file, '--whole'], agent);
    const unhook = atMasking(world, world.calls.mask + 2, () => { signalled.child.kill('SIGINT'); });
    const three = ingestsAnswered(world, 2);
    const interrupted = await signalled.done;
    unhook();
    await three;
    assert.deepEqual([interrupted.status, problemOf(interrupted).document?.page], [130, 3], interrupted.stdout + interrupted.stderr);
    assert.ok(linesOf(interrupted).includes(staysOpen(2, 5, plan.sourceDoc)), interrupted.stderr);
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
        ['the version its stop names not its own', holds, (p) => { delete p.version; delete p.quietSince; }],
        ['no instant since when it is quiet', reads, (p) => { delete p.quietSince; }],
        ['that instant no date', reads, (p) => { p.quietSince = 'TEST-yesterday'; }],
        ['that instant in a plan with no version', reads, (p) => { delete p.version; p.stop!.version = null; }],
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

// @lesson -- red with the core's own step for a version that is open (packages/surface/src/problems.ts, version_open), the version closed by the
// page, which no line of the CLI's does; and with the plan of the pages refused kept (apps/cli/src/commands/memories.ts): the line with --whole that
// the step gives is refused by it.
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
    // Her session in a file, for the CLI and for the lesson alike: the core counts the reads of a session and its key together.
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
        // Her reads of the jobs' states spent, which come back with the world's clock: it stands still.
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
