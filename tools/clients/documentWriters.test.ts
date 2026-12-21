// A document's plan is its writer's, not its token's: the person of the session -- the ID token's issuer and subject, which the sign-in
// already received -- binds the plan, so that the same person signed in again resumes the document where it stopped and writes each
// page once, with the document's sourceDoc and without; another person's run makes a plan of its own and never follows the first's. A
// session's file that names no person -- no GB_PERSON, as one written by hand -- sends no document, refused before any request: a plan
// is never its token's. On the real CLI and core, each page's rows read off the core's own tables.
//
// WHAT THE CORE DOES with the old plan's ids under a new session: a page sent again with the memory id and the Idempotency-Key the plan
// gave it finds the job of (subject, key) the first session made, and the fingerprint covers the key, the scope, the operation and the
// payload, not the session: the core answers it as the same request, its first job, `repeated`. A stop names the pages admitted, which
// a resumption sends no more; a run killed with no word sends them again, and that answer holds them to one job a page.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
    PAGES, atMasking, countedJobs, documentsKept, enqueueOrder, equalOrTold, ingestsAnswered, jobsOf, maskerGoneAt, onceEachUnderOneDocument, problemOf,
    type DocumentDone,
} from './testing/documents.ts';
import { ok, personMakesWorkspace } from './testing/person.ts';
import { clientsWorld, type ClientsWorld, type GbOptions } from './testing/world.ts';

/** A document of three pages in the working folder, naming its sourceDoc when `named`. */
function documentFile(world: ClientsWorld, named: boolean): string {
    const path = join(world.workdir, 'doc.json');
    writeFileSync(path, JSON.stringify({ ...(named ? { sourceDoc: 'pdf_0123456789abcdef' } : {}), pages: PAGES }));
    return path;
}

/** The document stopped by a refusal after its first page, the masker away from its second masking: the stop the CLI printed. */
async function stoppedAfterPageOne(world: ClientsWorld, document: string, as: GbOptions) {
    const back = maskerGoneAt(world, world.calls.mask + 2);
    const stopped = await world.gb(['--no-retry', 'memories', 'ingest', '--document', document], as);
    back();
    assert.equal(stopped.status, 7, `the masker away at page two: ${stopped.stdout}${stopped.stderr}`);
    const stop = problemOf(stopped).document;
    assert.ok(stop !== undefined, 'where the document stopped, printed');
    assert.deepEqual([stop.page, stop.ingested.map((p) => p.number)], [2, [1]]);
    return stop;
}

/** The person signed in again: a new session, its bearer and its client key new, in a file of its own. */
async function signedInAgain(world: ClientsWorld): Promise<GbOptions> {
    const file = join(world.home, `session-${randomBytes(4).toString('hex')}.env`);
    ok(await world.gb(['auth', 'login', '--out', file]), 'gb auth login, again');
    return { env: { GB_CREDENTIALS: file } };
}

for (const named of [false, true]) {
    for (const fresh of [false, true]) {
        const session = fresh ? 'a new session of the same person (a new login)' : 'the same session (the control)';
        test(`a document ${named ? 'naming its sourceDoc' : 'naming none'}, stopped after its first page, ingested again under ${session}: it resumes, one job a page, each page written once`, async (t) => {
            const world = await clientsWorld(t);
            const { projectId, person } = await personMakesWorkspace(world);
            const document = documentFile(world, named);
            const stop = await stoppedAfterPageOne(world, document, person);
            assert.equal(await jobsOf(world, projectId), 1);
            const as = fresh ? await signedInAgain(world) : person;
            const again = await world.gb(['--no-retry', 'memories', 'ingest', '--document', document], as);
            assert.equal(again.status, 0, again.stdout + again.stderr);
            assert.match(again.stderr, /resum/, 'the same person resumes the document by its plan');
            const done = JSON.parse(again.stdout) as DocumentDone;
            assert.equal(done.sourceDoc, stop.sourceDoc, 'the same document');
            assert.deepEqual(done.pages.map((p) => p.number), [1, 2, 3]);
            assert.equal(done.pages[0]!.jobId, stop.ingested[0]!.jobId, 'page one\'s job the first run\'s: not sent again');
            assert.equal(await jobsOf(world, projectId), 3, 'one job a page');
            assert.deepEqual(documentsKept(world), [], 'the plan forgotten once the document is whole');
            await onceEachUnderOneDocument(world, t, projectId, stop.sourceDoc);
        });
    }
}

test('a run killed (SIGKILL) while its second page is with the masker, then a new login: page one sent again with the plan\'s id and key is the same request to the core, one job a page', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, person } = await personMakesWorkspace(world);
    const document = documentFile(world, false);
    // Page two is with the masker when the run is killed: the core takes it or not once the run is gone, and its answer is waited for.
    const both = ingestsAnswered(world, 2);
    const run = world.start(['memories', 'ingest', '--document', document], person);
    const unhook = atMasking(world, world.calls.mask + 2, () => { run.child.kill('SIGKILL'); });
    const killed = await run.done;
    unhook();
    assert.equal(killed.signal, 'SIGKILL', `${killed.stdout}${killed.stderr}`);
    await both;
    const before = await countedJobs(world, projectId);
    t.diagnostic(await enqueueOrder(world, projectId, before));
    assert.ok(before.jobs === 1 || before.jobs === 2, `page one admitted before the kill, no stop written; page two as the core took it: ${before.jobs}`);
    const again = await world.gb(['memories', 'ingest', '--document', document], await signedInAgain(world));
    assert.equal(again.status, 0, again.stdout + again.stderr);
    assert.match(again.stderr, /resum/);
    const done = JSON.parse(again.stdout) as DocumentDone;
    await equalOrTold(world, projectId, before, done.pages.map((p) => [p.number, p.repeated]), [[1, true], [2, before.jobs === 2], [3, false]],
        'each page the killed run had admitted answered as the request it sent, under the new session: the job of (subject, key)');
    assert.equal(await jobsOf(world, projectId), 3, 'one job a page');
    await onceEachUnderOneDocument(world, t, projectId, done.sourceDoc);
});

test('another person on the same profile makes a plan of their own: their run follows no stop of the first person\'s, and the first person resumes their own', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, person } = await personMakesWorkspace(world);
    const document = documentFile(world, false);
    const stop = await stoppedAfterPageOne(world, document, person);
    // A second person the provider knows, signed in through their own browser (its own cookie jar), and an administrator of the project,
    // as the core's facts read one (core.users, core.project_admins): the session may write in the Space.
    const password = `TEST${randomBytes(12).toString('hex')}`;
    world.provider.person('person-two', password);
    const file = join(world.home, 'person-two.env');
    const browser = { GB_TEST_BROWSER_USER: 'person-two', GB_TEST_BROWSER_PASSWORD: password, GB_TEST_BROWSER_JAR: join(world.home, 'person-two.jar') };
    ok(await world.gb(['auth', 'login', '--out', file], { env: browser }), 'the second person signs in');
    await world.h.scratch.sql`INSERT INTO core.users (subject) VALUES ('person-two') ON CONFLICT DO NOTHING`;
    await world.h.scratch.sql`INSERT INTO core.project_admins (project_id, subject, granted_by) VALUES (${projectId}, 'person-two', 'person')`;
    const two = { env: { GB_CREDENTIALS: file } };
    const theirs = await world.gb(['memories', 'ingest', '--document', document], two);
    assert.equal(theirs.status, 0, theirs.stdout + theirs.stderr);
    assert.doesNotMatch(theirs.stderr, /resum/, 'another person\'s run resumes no stop of the first person\'s');
    const own = JSON.parse(theirs.stdout) as DocumentDone;
    assert.notEqual(own.sourceDoc, stop.sourceDoc, 'a document of their own');
    assert.deepEqual(own.pages.map((p) => [p.number, p.repeated]), [[1, false], [2, false], [3, false]]);
    assert.equal(await jobsOf(world, projectId), 4, 'the first person\'s page one, and the second person\'s three');
    // The control: the first person resumes their own stop, which the second person's run left as it was.
    const resumed = await world.gb(['memories', 'ingest', '--document', document], person);
    assert.equal(resumed.status, 0, resumed.stdout + resumed.stderr);
    assert.match(resumed.stderr, /resum/);
    const first = JSON.parse(resumed.stdout) as DocumentDone;
    assert.equal(first.sourceDoc, stop.sourceDoc);
    assert.equal(first.pages[0]!.jobId, stop.ingested[0]!.jobId);
    assert.equal(await jobsOf(world, projectId), 6, 'each person\'s three pages, once');
});

test('a session\'s file that names no person sends no document: refused before any request, GB_PERSON named; the file gb auth login wrote sends it', async (t) => {
    const world = await clientsWorld(t);
    const { projectId } = await personMakesWorkspace(world);
    const document = documentFile(world, false);
    const signed = await signedInAgain(world);
    const file = signed.env!.GB_CREDENTIALS!;
    const bare = join(world.home, 'TEST-session-no-person.env');
    writeFileSync(bare, readFileSync(file, 'utf8').split('\n').filter((line) => !line.startsWith('GB_PERSON=')).join('\n'), { mode: 0o600 });
    const before = { answered: world.h.answered.length, kept: documentsKept(world) };
    const refused = await world.gb(['--no-retry', 'memories', 'ingest', '--document', document], { env: { GB_CREDENTIALS: bare } });
    assert.equal(refused.status, 2, refused.stdout + refused.stderr);
    assert.equal(problemOf(refused).code, 'usage');
    assert.match(refused.stderr, /GB_PERSON/, 'what names the person');
    assert.equal(world.h.answered.length, before.answered, 'refused before any request');
    assert.deepEqual(documentsKept(world), before.kept, 'no plan made');
    // The control: the file as gb auth login wrote it, GB_PERSON in it, sends the document.
    const sent = await world.gb(['--no-retry', 'memories', 'ingest', '--document', document], signed);
    assert.equal(sent.status, 0, sent.stdout + sent.stderr);
    assert.equal(await jobsOf(world, projectId), 3);
});
