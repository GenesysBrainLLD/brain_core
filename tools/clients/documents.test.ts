// A document's pages through `gb memories ingest --document`, on the real core: a document stopped partway is refused as the page it
// stopped at was -- that refusal's code and action on the stdout, the exit status of its class -- with where it stopped, the pages
// admitted and the page to send again; the CLI keeps that stop in its state folder, under a name no reader of the folder can tie to the
// document's bytes, and the same document ingested again resumes from it, every page written once. A document sealed to a key the
// masker no longer holds reads the certificates again once and goes on. The document's plan -- its id, each page's memory id and key --
// is the CLI's before the first page is sent, so that a run killed partway, or two at once, send each page as the first sent it, one job
// a page; the plan is one writer's. Each page's rows are read off the core's own tables: its job, and its passages in the version its
// pages made.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mintTestAnchor } from '../../packages/anchor/src/testing/testAnchor.ts';
import { PAGES, atMasking, documentsKept, jobsOf, maskerGoneAt, onceEachUnderOneDocument, problemOf, stateOf, versionsOf } from './testing/documents.ts';
import { ok, personMakesAgent } from './testing/person.ts';
import { clientsWorld, type ClientsWorld } from './testing/world.ts';

const SECRET_FORMS = /gb[ske]_[A-Za-z0-9_-]{20,}/;
const certificateReads = (world: ClientsWorld) => world.h.answered.filter((a) => a.method === 'GET' && a.path === '/v1/masker/certificates').length;

test('a document stopped at its second page, the masker away: exit 7 with where it stopped; ingested again it resumes, every page written once', async (t) => {
    const world = await clientsWorld(t);
    const { agent, projectId } = await personMakesAgent(world);
    const document = join(world.workdir, 'doc.json');
    writeFileSync(document, JSON.stringify({ pages: ['TEST page one: Ada met Charles.', 'TEST page two: in London.', 'TEST page three: about the engine.'] }));
    const back = maskerGoneAt(world, 2);
    // No retry asked for: one send a page, so that no Retry-After of the core's is waited out in real time.
    const stopped = await world.gb(['--no-retry', 'memories', 'ingest', '--document', document], agent);
    back();
    assert.equal(stopped.status, 7, `a retryable refusal left after the retries: ${stopped.stdout}${stopped.stderr}`);
    const refused = problemOf(stopped);
    assert.deepEqual([refused.code, refused.action, refused.status], ['masker_unavailable', 'retry', 503]);
    assert.ok(refused.document !== undefined, 'where the document stopped, printed');
    assert.equal(refused.document.page, 2);
    assert.match(refused.document.sourceDoc, /^pdf_[a-f0-9]{16}$/);
    assert.deepEqual(refused.document.ingested.map((p) => p.number), [1], 'the page admitted before the stop');
    assert.doesNotMatch(stopped.stderr, /pages confirmed/u, 'each page sent alone is read as it comes: no version to complete within a week');
    // The keys it names for a resumption, each as every reader of a key takes it back: a lowercase UUIDv4, bare.
    const keys = [refused.document.idempotencyKey, ...(refused.document.ingested as ReadonlyArray<{ idempotencyKey?: unknown }>).map((p) => p.idempotencyKey)];
    assert.ok(keys.every((key) => typeof key === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(key)), JSON.stringify(keys));
    assert.equal(await jobsOf(world, projectId), 1);
    // The stop kept for the run again, at 0600, under a name that is no digest of the document's bytes a reader of the folder could test.
    const kept = documentsKept(world);
    assert.equal(kept.length, 1, 'the stop kept');
    assert.equal(statSync(join(stateOf(world, 'documents'), kept[0]!)).mode & 0o777, 0o600);
    assert.doesNotMatch(stopped.stdout + stopped.stderr, SECRET_FORMS);

    const again = await world.gb(['memories', 'ingest', '--document', document], agent);
    assert.equal(again.status, 0, again.stdout + again.stderr);
    assert.match(again.stderr, /resum/, 'a line on the stderr says it resumes');
    const done = JSON.parse(again.stdout) as { sourceDoc: string; pages: Array<{ number: number; jobId: string }> };
    assert.equal(done.sourceDoc, refused.document.sourceDoc, 'the same document');
    assert.deepEqual(done.pages.map((p) => p.number), [1, 2, 3]);
    assert.equal(done.pages[0]!.jobId, refused.document.ingested[0]!.jobId, 'page one\'s job the first run\'s: not sent again');
    assert.equal(await jobsOf(world, projectId), 3, 'one job a page');
    assert.deepEqual(documentsKept(world), [], 'the stop forgotten once the document is whole');
    await onceEachUnderOneDocument(world, t, projectId, done.sourceDoc);
    // The control: the same document, whole, ingested once more is a new run of it, no stop to resume.
    const anew = await world.gb(['memories', 'ingest', '--document', document], agent);
    assert.equal(anew.status, 0, anew.stdout + anew.stderr);
    assert.doesNotMatch(anew.stderr, /resum/);
});

// @lesson -- red with a file of the CLI's read keeping its byte-order mark (apps/cli/src/commands/memories.ts, the document's bytes and
// readPlan; apps/cli/src/text.ts): a document an editor saved again with one after its run stopped refused as no JSON, or sent anew as a
// document of its own, its plan's name taken of other bytes; and the plan, saved again with one, refused as a plan that does not read.
test('@lesson a document an editor saved again with a byte-order mark after its run stopped, its plan saved with one too, is read whole and resumed by that plan: every page written once', async (t) => {
    const world = await clientsWorld(t);
    const { agent, projectId } = await personMakesAgent(world);
    const document = join(world.workdir, 'doc.json');
    writeFileSync(document, JSON.stringify({ pages: PAGES }));
    const back = maskerGoneAt(world, 2);
    const stopped = await world.gb(['--no-retry', 'memories', 'ingest', '--document', document], agent);
    back();
    assert.equal(stopped.status, 7, `the control: stopped at its second page: ${stopped.stdout}${stopped.stderr}`);
    const stop = problemOf(stopped).document!;
    const [plan] = documentsKept(world);
    for (const path of [document, join(stateOf(world, 'documents'), plan!)]) writeFileSync(path, `\uFEFF${readFileSync(path, 'utf8')}`);
    const again = await world.gb(['memories', 'ingest', '--document', document], agent);
    assert.equal(again.status, 0, again.stdout + again.stderr);
    const done = JSON.parse(again.stdout) as { sourceDoc: string; pages: Array<{ number: number; jobId: string }> };
    assert.deepEqual([done.sourceDoc, done.pages.map((p) => p.number), done.pages[0]!.jobId], [stop.sourceDoc, [1, 2, 3], stop.ingested[0]!.jobId], 'resumed by its plan');
    assert.equal(await jobsOf(world, projectId), 3, 'one job a page');
    assert.deepEqual(documentsKept(world), [], 'its plan forgotten once the document is whole');
});

test('--document refused by the core: a revoked key exits 3 with its code; the masker away from the first page exits 7, nothing admitted', async (t) => {
    const world = await clientsWorld(t);
    const { agent } = await personMakesAgent(world);
    const document = join(world.workdir, 'doc.json');
    writeFileSync(document, JSON.stringify({ pages: ['TEST page one.', 'TEST page two.'] }));
    world.down = true;
    const away = await world.gb(['--no-retry', 'memories', 'ingest', '--document', document], agent);
    world.down = false;
    assert.equal(away.status, 7, away.stdout + away.stderr);
    assert.deepEqual([problemOf(away).code, problemOf(away).action, problemOf(away).document?.page, problemOf(away).document?.ingested.length], ['masker_unavailable', 'retry', 1, 0]);
    const revokedFile = join(world.home, 'revoked.env');
    const issued = ok<{ keyId: string }>(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--out', revokedFile]), 'a key to revoke');
    ok(await world.gb(['--admin', 'keys', 'revoke', issued.keyId]), 'revoked');
    const other = join(world.workdir, 'other.json');
    writeFileSync(other, JSON.stringify({ pages: ['TEST another page.'] }));
    const revoked = await world.gb(['memories', 'ingest', '--document', other], { env: { GB_CREDENTIALS: revokedFile } });
    assert.equal(revoked.status, 3, revoked.stdout + revoked.stderr);
    assert.deepEqual([problemOf(revoked).code, problemOf(revoked).action], ['unauthorized', 'reauthenticate']);
    for (const run of [away, revoked]) assert.doesNotMatch(run.stdout + run.stderr, SECRET_FORMS);
    // The control: the single ingest's classes are the same.
    world.down = true;
    assert.equal((await world.gb(['--no-retry', 'memories', 'ingest', '--content', 'TEST: the masker is away.'], agent)).status, 7);
    world.down = false;
    assert.equal((await world.gb(['memories', 'ingest', '--content', 'TEST: revoked.'], { env: { GB_CREDENTIALS: revokedFile } })).status, 3);
});

test('kept certificates of a key the masker no longer holds: --document reads them again once and goes on, as a single ingest does', async (t) => {
    const anchor = mintTestAnchor();
    const before = await clientsWorld(t, { anchor });
    const beforeAgent = (await personMakesAgent(before)).agent;
    ok(await before.gb(['memories', 'ingest', '--content', 'TEST: sealed before the rotation.'], beforeAgent), 'sealed before');
    const after = await clientsWorld(t, { anchor });
    const { agent, projectId } = await personMakesAgent(after);
    mkdirSync(join(after.stateHome, 'genesysbrain'), { recursive: true });
    for (const name of ['certificates-default.json', 'anchor-default.json']) copyFileSync(stateOf(before, name), stateOf(after, name));
    const document = join(after.workdir, 'doc.json');
    writeFileSync(document, JSON.stringify({ pages: ['TEST page one: Ada met Charles.', 'TEST page two: in London.'] }));
    const reads = certificateReads(after);
    const run = await after.gb(['memories', 'ingest', '--document', document], agent);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.equal(certificateReads(after) - reads, 1, 'the certificates read again once');
    assert.deepEqual((JSON.parse(run.stdout) as { pages: Array<{ number: number }> }).pages.map((p) => p.number), [1, 2]);
    assert.equal(await jobsOf(after, projectId), 2, 'each page once');
    // The control: the kept file is the core's now, and the next document reads nothing again.
    const next = join(after.workdir, 'next.json');
    writeFileSync(next, JSON.stringify({ pages: ['TEST another page.'] }));
    const quiet = certificateReads(after);
    assert.equal((await after.gb(['memories', 'ingest', '--document', next], agent)).status, 0);
    assert.equal(certificateReads(after), quiet, 'kept, and used');
});

test('a run killed (SIGKILL) while its second page is with the masker: the plan was kept before the first send, and the same command again writes each page once', async (t) => {
    const world = await clientsWorld(t);
    const { agent, projectId } = await personMakesAgent(world);
    const document = join(world.workdir, 'doc.json');
    writeFileSync(document, JSON.stringify({ pages: PAGES }));
    // An agent host's timeout ends a run with no word: SIGKILL, no handler, no stop written.
    const run = world.start(['memories', 'ingest', '--document', document], agent);
    const unhook = atMasking(world, 2, () => { run.child.kill('SIGKILL'); });
    const killed = await run.done;
    unhook();
    assert.equal(killed.signal, 'SIGKILL', `${killed.stdout}${killed.stderr}`);
    assert.equal(documentsKept(world).length, 1, 'the plan, kept before the first page was sent');
    const again = await world.gb(['memories', 'ingest', '--document', document], agent);
    assert.equal(again.status, 0, again.stdout + again.stderr);
    assert.match(again.stderr, /resum/, 'a line on the stderr says it follows the plan');
    const done = JSON.parse(again.stdout) as { sourceDoc: string; pages: Array<{ number: number; repeated: boolean }> };
    assert.deepEqual(done.pages.map((p) => p.number), [1, 2, 3]);
    assert.equal(done.pages[0]!.repeated, true, 'page one answered as the request the killed run sent');
    assert.equal(await jobsOf(world, projectId), 3, 'one job a page');
    assert.deepEqual(documentsKept(world), [], 'the plan forgotten once the document is whole');
    await onceEachUnderOneDocument(world, t, projectId, done.sourceDoc);
});

test('two first runs of one document at once make one plan: each page written once', async (t) => {
    const world = await clientsWorld(t);
    const { agent, projectId } = await personMakesAgent(world);
    const document = join(world.workdir, 'doc.json');
    writeFileSync(document, JSON.stringify({ pages: PAGES }));
    // At once by construction: no page past the second is masked until a run says it follows the plan, so neither finishes and
    // forgets the plan before the other has read it; a run that ends first lets the rest go, and the counts below say so.
    const [first, second] = [world.start(['memories', 'ingest', '--document', document], agent), world.start(['memories', 'ingest', '--document', document], agent)];
    world.holdMasking(3, Promise.race([Promise.any([first.stderrMatching(/resum/), second.stderrMatching(/resum/)]), first.done, second.done]).catch(() => undefined));
    const [one, two] = await Promise.all([first.done, second.done]);
    assert.deepEqual([one.status, two.status], [0, 0], `${one.stdout}${one.stderr}${two.stdout}${two.stderr}`);
    const [a, b] = [one, two].map((run) => JSON.parse(run.stdout) as { sourceDoc: string; pages: Array<{ jobId: string }> });
    assert.equal(a!.sourceDoc, b!.sourceDoc, 'one document');
    assert.deepEqual(a!.pages.map((p) => p.jobId), b!.pages.map((p) => p.jobId), 'the same jobs, each the first time\'s');
    assert.equal(await jobsOf(world, projectId), 3, 'one job a page');
    assert.equal(await versionsOf(world, projectId), 3, 'a version a page, each received once whichever run sent it');
    assert.deepEqual(documentsKept(world), []);
});

test('a stop left, then two runs of the same command at once: both follow the one plan, each page written once', async (t) => {
    const world = await clientsWorld(t);
    const { agent, projectId } = await personMakesAgent(world);
    const document = join(world.workdir, 'doc.json');
    writeFileSync(document, JSON.stringify({ pages: PAGES }));
    const back = maskerGoneAt(world, 2);
    const stopped = await world.gb(['--no-retry', 'memories', 'ingest', '--document', document], agent);
    back();
    assert.equal(stopped.status, 7, stopped.stdout + stopped.stderr);
    assert.equal(await jobsOf(world, projectId), 1);
    // At once by construction, as above: no page past the next is masked until both runs say they follow the plan.
    const [first, second] = [world.start(['memories', 'ingest', '--document', document], agent), world.start(['memories', 'ingest', '--document', document], agent)];
    world.holdMasking(world.calls.mask + 2, Promise.race([Promise.all([first.stderrMatching(/resum/), second.stderrMatching(/resum/)]), first.done, second.done]).catch(() => undefined));
    const [one, two] = await Promise.all([first.done, second.done]);
    assert.deepEqual([one.status, two.status], [0, 0], `${one.stdout}${one.stderr}${two.stdout}${two.stderr}`);
    assert.equal(await jobsOf(world, projectId), 3, 'one job a page');
    assert.equal(await versionsOf(world, projectId), 3, 'a version a page, each received once whichever run sent it');
    assert.deepEqual(documentsKept(world), []);
});

// The mechanism the two barriers above rule out, made to happen: a run that finds no plan -- the other finished and forgot it --
// makes one of its own, and a document already whole, sent again, is a document of its own. Six jobs, the count a lesson at once
// read when its two runs did not overlap.
test('two runs of one document in sequence are two documents: the second finds no plan and makes its own, a job a page each', async (t) => {
    const world = await clientsWorld(t);
    const { agent, projectId } = await personMakesAgent(world);
    const document = join(world.workdir, 'doc.json');
    writeFileSync(document, JSON.stringify({ pages: PAGES }));
    const one = await world.gb(['memories', 'ingest', '--document', document], agent);
    const two = await world.gb(['memories', 'ingest', '--document', document], agent);
    assert.deepEqual([one.status, two.status], [0, 0], `${one.stdout}${one.stderr}${two.stdout}${two.stderr}`);
    assert.doesNotMatch(two.stderr, /resum/, 'no plan left to follow');
    const [a, b] = [one, two].map((run) => JSON.parse(run.stdout) as { sourceDoc: string });
    assert.notEqual(a!.sourceDoc, b!.sourceDoc, 'two documents');
    assert.equal(await jobsOf(world, projectId), 6);
    assert.deepEqual(documentsKept(world), []);
});

test('the control: a document ingested once, whole, is one job a page, its plan made and forgotten, no line of a resumption', async (t) => {
    const world = await clientsWorld(t);
    const { agent, projectId } = await personMakesAgent(world);
    const document = join(world.workdir, 'doc.json');
    writeFileSync(document, JSON.stringify({ pages: PAGES }));
    const run = await world.gb(['memories', 'ingest', '--document', document], agent);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.doesNotMatch(run.stderr, /resum/);
    assert.deepEqual((JSON.parse(run.stdout) as { pages: Array<{ repeated: boolean }> }).pages.map((p) => p.repeated), [false, false, false]);
    assert.equal(await jobsOf(world, projectId), 3);
    assert.deepEqual(documentsKept(world), []);
});

test('a stop left by one app\'s key is no other app\'s: another key starts a document of its own, and the first key resumes its own', async (t) => {
    const world = await clientsWorld(t);
    const { agent, projectId, spaceId } = await personMakesAgent(world);
    const document = join(world.workdir, 'doc.json');
    writeFileSync(document, JSON.stringify({ pages: PAGES }));
    const back = maskerGoneAt(world, 2);
    const stopped = await world.gb(['--no-retry', 'memories', 'ingest', '--document', document], agent);
    back();
    assert.equal(stopped.status, 7, stopped.stdout + stopped.stderr);
    const first = problemOf(stopped).document;
    assert.ok(first !== undefined);
    const { appId } = ok<{ appId: string }>(await world.gb(['--admin', 'apps', 'create', 'TEST-other-agent', '--kind', 'agent', '--project', projectId]), 'another app');
    const other = join(world.home, 'other.env');
    ok(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--app', appId, '--spaces', spaceId, '--project', projectId, '--out', other]), 'its key, in a file');
    const theirs = await world.gb(['memories', 'ingest', '--document', document], { env: { GB_CREDENTIALS: other } });
    assert.equal(theirs.status, 0, theirs.stdout + theirs.stderr);
    assert.doesNotMatch(theirs.stderr, /resum/, 'another writer\'s run resumes no stop of the first\'s');
    const own = JSON.parse(theirs.stdout) as { sourceDoc: string; pages: Array<{ number: number }> };
    assert.notEqual(own.sourceDoc, first.sourceDoc, 'a document of its own');
    assert.deepEqual(own.pages.map((p) => p.number), [1, 2, 3]);
    // Each app's pages' jobs, by the key that wrote them: a version's stages, under the key of the write that completed it, no page.
    const byApp = async () => Object.fromEntries((await world.h.scratch.sql<Array<{ app_id: string; n: string }>>`
        SELECT k.app_id, count(*)::text AS n FROM core.ingest_jobs j JOIN core.api_keys k ON k.key_id = j.key_id WHERE j.project_id = ${projectId} AND j.kind = 'page' GROUP BY 1`).map((r) => [r.app_id, Number(r.n)]));
    assert.equal((await byApp())[appId], 3, 'every page of its own document under its own key');
    // The control: the first key resumes its own stop, its page one not sent again.
    const resumed = await world.gb(['memories', 'ingest', '--document', document], agent);
    assert.equal(resumed.status, 0, resumed.stdout + resumed.stderr);
    assert.match(resumed.stderr, /resum/);
    assert.equal((JSON.parse(resumed.stdout) as { sourceDoc: string }).sourceDoc, first.sourceDoc);
    assert.deepEqual(Object.values(await byApp()).sort(), [3, 3]);
});

test('one send a page (--no-retry) and a clock 10 s ahead of the core\'s: the document seals, the resend after the clock\'s correction none of a page\'s sends', async (t) => {
    const world = await clientsWorld(t);
    const { agent } = await personMakesAgent(world);
    const document = join(world.workdir, 'doc.json');
    writeFileSync(document, JSON.stringify({ pages: PAGES.slice(0, 2) }));
    const ahead = { env: { ...(agent.env ?? {}), GB_NOW: String(world.h.clock.now() + 10_000) } };
    const posts = (from: number) => world.h.answered.slice(from).filter((a) => a.method === 'POST' && a.path?.endsWith('/memories') === true).map((a) => a.status);
    const from = world.h.answered.length;
    const run = await world.gb(['--no-retry', 'memories', 'ingest', '--document', document], ahead);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.deepEqual(posts(from), [400, 202, 202], 'refused once for the clock, then each page accepted');
    // The control: a single ingest on the same clock, under the same flag.
    const single = world.h.answered.length;
    assert.equal((await world.gb(['--no-retry', 'memories', 'ingest', '--content', 'TEST: a single ingest.'], ahead)).status, 0);
    assert.deepEqual(posts(single), [400, 202]);
});

// @lesson -- red with a page that says nothing of those after it, or with a last one that says others follow (packages/client/src/document.ts): each page's
// brief was begun and thrown away as the next one came, or the last one's came five minutes late.
test('@lesson every page of a file but its last says that others follow it, in the run that stops and in the one that goes on, and the last says nothing', async (t) => {
    const world = await clientsWorld(t);
    const { agent, projectId } = await personMakesAgent(world);
    const document = join(world.workdir, 'doc.json');
    writeFileSync(document, JSON.stringify({ pages: PAGES }));
    /** Whether the job of each page, in their order, keeps that others follow it. */
    const said = async () => (await world.h.scratch.sql<Array<{ follows: boolean }>>`SELECT waiting_since IS NOT NULL AS follows FROM core.ingest_jobs
        WHERE project_id = ${projectId} AND kind = 'page' ORDER BY document_version`).map(({ follows }) => follows);
    const back = maskerGoneAt(world, world.calls.mask + 2);
    const stopped = await world.gb(['--no-retry', 'memories', 'ingest', '--document', document], agent);
    back();
    assert.deepEqual([stopped.status, await said()], [7, [true]], stopped.stdout + stopped.stderr);
    ok(await world.gb(['memories', 'ingest', '--document', document], agent), 'run again');
    assert.deepEqual(await said(), [true, true, false]);
});

// @lesson -- red with the document sent without its publication (apps/cli/src/commands/memories.ts, its call of ingestDocument): --publish
// asked it, and no page carried it, the document private; and red with a run that asks another publication than its plan's let through:
// its page went published after a private one, refused at the core once admitted. Its control: a document without --publish, private.
test('@lesson --document --publish publishes the document, every page asking it; a run that asks another publication than its plan\'s is refused before any page; without it, private', async (t) => {
    const world = await clientsWorld(t);
    const { agent, projectId } = await personMakesAgent(world);
    const written = (name: string, pages: readonly string[]) => {
        const path = join(world.workdir, name);
        writeFileSync(path, JSON.stringify({ pages }));
        return path;
    };
    const stoppedDocument = written('private.json', ['TEST page one, private.', 'TEST page two, private.']);
    const back = maskerGoneAt(world, 2);
    const stopped = await world.gb(['--no-retry', 'memories', 'ingest', '--document', stoppedDocument], agent);
    back();
    assert.equal(stopped.status, 7, stopped.stdout + stopped.stderr);
    // The plan was made private: asked again with --publish, it is refused before any page, nothing sent.
    const before = world.h.answered.length;
    const other = await world.gb(['memories', 'ingest', '--document', stoppedDocument, '--publish'], agent);
    assert.equal(other.status, 2, other.stdout + other.stderr);
    assert.deepEqual([problemOf(other).code, world.h.answered.length - before, await jobsOf(world, projectId)], ['usage', 0, 1], 'no page sent');
    assert.match(other.stderr, /made without --publish/);
    const resumed = ok<{ sourceDoc: string }>(await world.gb(['memories', 'ingest', '--document', stoppedDocument], agent), 'the plan run as it was made');
    const published = ok<{ sourceDoc: string }>(await world.gb(['memories', 'ingest', '--document', written('published.json', ['TEST page one, published.', 'TEST page two, published.']), '--publish'], agent), 'published');
    const asked = await world.h.scratch.sql<Array<{ publish: boolean | null; n: string }>>`
        SELECT (request -> 'publishToSpace')::text::boolean AS publish, count(*)::text AS n FROM core.ingest_jobs WHERE project_id = ${projectId} AND kind = 'page' GROUP BY 1 ORDER BY 1`;
    assert.deepEqual(asked.map((row) => [row.publish, row.n]), [[true, '2'], [null, '2']], 'each page of the published document asks it, and no other');
    const endings = await (await world.worker(t)).settled();
    assert.ok(endings.length >= 4 && endings.every((e) => e.state === 'succeeded'), `every stage succeeded: ${JSON.stringify(endings)}`);
    const documents = await world.h.scratch.sql<Array<{ source_doc: string; published: boolean }>>`
        SELECT source_doc, space_publication IS NOT NULL AS published FROM core.documents WHERE project_id = ${projectId}`;
    assert.deepEqual(Object.fromEntries(documents.map((d) => [d.source_doc, d.published])), { [published.sourceDoc]: true, [resumed.sourceDoc]: false });
});
