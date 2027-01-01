// A document's plan under an API key is its app's: the
// app the key is of -- the stored credential's `appId`, a credentials file's GB_APP, or GB_APP beside GB_API_KEY -- binds the plan, so
// that a key rotated, a new bearer of the same app, resumes the document where the old key stopped it; another app's key makes a plan of
// its own (tools/clients/documents.test.ts holds that). A key the environment gives with no GB_APP names no app the CLI could know
// without a request: it sends no document, refused before any request, GB_APP named -- a plan is never its token's, which the same key
// named with GB_APP in another run would not find. On the real CLI and core. WHAT THE CORE DOES with the
// old plan's ids under another key of the app (measured below): a key's job is its lineage's (sealedIngestFacts.ts, under an API key),
// so a rotation's heir, which keeps the lineage, finds the job of (lineage, key) and is answered `repeated`, its first job. A key of the
// same app issued on its own is another lineage: after a stop it sends the pages left under its own lineage; after a run killed with no
// word, the page left unrecorded, sent again, is another writer's memory id to the core, 409 memory_id_taken, nothing written twice.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
    PAGES, atMasking, countedJobs, documentsKept, enqueueOrder, equalOrTold, ingestsAnswered, jobsOf, maskerGoneAt, onceEachUnderOneDocument, problemOf,
    type Counted, type DocumentDone,
} from './testing/documents.ts';
import { ok, personMakesAgent } from './testing/person.ts';
import { clientsWorld, type ClientsWorld, type GbOptions } from './testing/world.ts';

function documentFile(world: ClientsWorld): string {
    const path = join(world.workdir, 'doc.json');
    writeFileSync(path, JSON.stringify({ pages: PAGES }));
    return path;
}

async function stoppedAfterPageOne(world: ClientsWorld, document: string, as: GbOptions) {
    const back = maskerGoneAt(world, world.calls.mask + 2);
    const stopped = await world.gb(['--no-retry', 'memories', 'ingest', '--document', document], as);
    back();
    assert.equal(stopped.status, 7, `the masker away at page two: ${stopped.stdout}${stopped.stderr}`);
    const stop = problemOf(stopped).document;
    assert.ok(stop !== undefined);
    assert.deepEqual([stop.page, stop.ingested.map((p) => p.number)], [2, [1]]);
    return stop;
}

/**
 * The run killed (SIGKILL) while page two is with the masker: page one admitted, no stop written; page two as the core took it once the
 * run was gone -- admitted, or not if its request ended with the run --, its answer waited for (the event the boundary records), and the
 * jobs counted then: 1 or 2.
 */
async function killedAtPageTwo(t: TestContext, world: ClientsWorld, projectId: string, document: string, as: GbOptions): Promise<Counted> {
    const both = ingestsAnswered(world, 2);
    const run = world.start(['memories', 'ingest', '--document', document], as);
    const unhook = atMasking(world, world.calls.mask + 2, () => { run.child.kill('SIGKILL'); });
    const killed = await run.done;
    unhook();
    assert.equal(killed.signal, 'SIGKILL', `${killed.stdout}${killed.stderr}`);
    await both;
    const count = await countedJobs(world, projectId);
    t.diagnostic(await enqueueOrder(world, projectId, count));
    assert.ok(count.jobs === 1 || count.jobs === 2, `page one admitted, page two as the core took it: ${count.jobs}`);
    return count;
}

/** The agent's key rotated with no overlap: its heir in the keychain's item of the app, or where the world has none in a file. */
async function rotated(world: ClientsWorld, keyId: string): Promise<GbOptions> {
    const file = join(world.home, 'heir.env');
    ok(await world.gb(['--admin', 'keys', 'create', '--replaces', keyId, '--overlap', '0', '--operations', 'ingest', ...(world.keychain === null ? ['--out', file] : [])]), 'the key rotated');
    return world.keychain === null ? { env: { GB_CREDENTIALS: file } } : {};
}

/** A credentials file's variables, read by the suite that made it. */
const variablesOf = (file: string): Record<string, string> => Object.fromEntries(readFileSync(file, 'utf8').split('\n')
    .map((line) => /^([A-Z_]+)=(.*)$/.exec(line)).filter((m) => m !== null).map((m) => [m[1]!, m[2]!]));

for (const ended of ['a refusal', 'a SIGKILL'] as const) {
    test(`a document stopped by ${ended} after its first page, the key then rotated: the heir resumes the app's plan, one job a page${ended === 'a SIGKILL' ? ', page one the same request to the core' : ''}`, async (t) => {
        const world = await clientsWorld(t);
        const { projectId, keyId, agent } = await personMakesAgent(world);
        const document = documentFile(world);
        if (ended === 'a refusal') {
            await stoppedAfterPageOne(world, document, agent);
            assert.equal(await jobsOf(world, projectId), 1);
        } else {
            await killedAtPageTwo(t, world, projectId, document, agent);
        }
        const heir = await rotated(world, keyId);
        const again = await world.gb(['--no-retry', 'memories', 'ingest', '--document', document], heir);
        assert.equal(again.status, 0, again.stdout + again.stderr);
        assert.match(again.stderr, /resum/, 'the app\'s heir resumes the document by its plan');
        const done = JSON.parse(again.stdout) as DocumentDone;
        assert.deepEqual(done.pages.map((p) => p.number), [1, 2, 3]);
        if (ended === 'a SIGKILL') assert.equal(done.pages[0]!.repeated, true, 'page one answered as the request the killed run sent: the job of (lineage, key)');
        assert.equal(await jobsOf(world, projectId), 3, 'one job a page');
        await onceEachUnderOneDocument(world, t, projectId, done.sourceDoc);
    });
}

test('another key of the same app, issued on its own, after a stop: it resumes the app\'s plan, the pages left under it, one job a page', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, agent } = await personMakesAgent(world);
    const document = documentFile(world);
    const stop = await stoppedAfterPageOne(world, document, agent);
    const file = join(world.home, 'second.env');
    ok(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--out', file]), 'a second key of the app, in a file');
    const again = await world.gb(['--no-retry', 'memories', 'ingest', '--document', document], { env: { GB_CREDENTIALS: file } });
    assert.equal(again.status, 0, again.stdout + again.stderr);
    assert.match(again.stderr, /resum/, 'a key of the same app follows the app\'s plan');
    const done = JSON.parse(again.stdout) as DocumentDone;
    assert.equal(done.pages[0]!.jobId, stop.ingested[0]!.jobId, 'page one the first key\'s, not sent again');
    assert.equal(await jobsOf(world, projectId), 3, 'one job a page');
    await onceEachUnderOneDocument(world, t, projectId, done.sourceDoc);
});

// @lesson -- red with the wait's refusal left as the core says it (apps/cli/src/commands/jobs.ts, notFollowed): the pages had all gone and the plan was
// forgotten, and whoever ran the line again, as a run that fails is run again, made a second document.
test('@lesson a run that sends the pages left after a stop under another key of the app cannot follow the page that the first key sent: its wait ends 5, job_not_found, and says that the whole document was sent, under which id, not to send it again, and by which key its jobs are followed; that line, under that key, follows them', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, agent } = await personMakesAgent(world);
    const document = documentFile(world);
    const stop = await stoppedAfterPageOne(world, document, agent);
    // Once the masker is back: page one's stages ask it too, and one that met it gone would fail.
    const worker = await world.worker(t);
    const file = join(world.home, 'second.env');
    ok(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--out', file]), 'a second key of the app, in a file');
    const first = stop.ingested[0]!.jobId;
    const waited = await world.gb(['--no-retry', 'memories', 'ingest', '--document', document, '--wait'], { env: { GB_CREDENTIALS: file } });
    const [done, refused] = waited.stdout.trim().split(/\n(?=\{)/u).map((text) => JSON.parse(text) as DocumentDone & { readonly code?: string; readonly nextStep?: string });
    assert.deepEqual([waited.status, done?.pages.length, refused?.code], [5, 3, 'job_not_found'], waited.stdout + waited.stderr);
    const said = `The document was sent, all 3 pages of it, as ${stop.sourceDoc}: do not send it again. A page's job is shown to who sent the page, the same key, its heir or the same person, `
        + `until a day after its end: with the key that sent page 1, gb jobs get ${first} --wait follows it.`;
    assert.ok(waited.stderr.includes(said), waited.stderr);
    assert.equal(await jobsOf(world, projectId), 3, 'one job a page');
    assert.deepEqual(documentsKept(world), [], 'the plan is forgotten, since every page went');
    await worker.settled();
    const followed = await world.gb(['jobs', 'get', first, '--wait'], agent);
    assert.equal(ok<{ state: string }>(followed, 'the line it says').state, 'succeeded');
});

test('another key of the same app after a run killed at page two: page one, sent again, is another writer\'s at the core (409, another lineage), nothing written twice; the first key finishes the document', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, agent } = await personMakesAgent(world);
    const document = documentFile(world);
    const before = await killedAtPageTwo(t, world, projectId, document, agent);
    const file = join(world.home, 'second.env');
    ok(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--out', file]), 'a second key of the app, in a file');
    const refused = await world.gb(['memories', 'ingest', '--document', document], { env: { GB_CREDENTIALS: file } });
    assert.match(refused.stderr, /resum/, 'a key of the same app follows the app\'s plan');
    assert.deepEqual([problemOf(refused).code, problemOf(refused).status, problemOf(refused).document?.page], ['memory_id_taken', 409, 1],
        'what the core does: a key\'s write is its lineage\'s, and page one\'s memory id another lineage\'s');
    assert.match(refused.stderr, /that key, or its heir/, 'the CLI says which run resumes it, and why no new memory id');
    await equalOrTold(world, projectId, before, await jobsOf(world, projectId), before.jobs, 'nothing admitted again');
    // The first key resumes from the stop the refused run left: page one the same request to the core, the document whole.
    const again = await world.gb(['memories', 'ingest', '--document', document], agent);
    assert.equal(again.status, 0, again.stdout + again.stderr);
    const done = JSON.parse(again.stdout) as DocumentDone;
    await equalOrTold(world, projectId, before, done.pages.map((p) => [p.number, p.repeated]), [[1, true], [2, before.jobs === 2], [3, false]],
        'each page the killed run had admitted the same request');
    assert.equal(await jobsOf(world, projectId), 3, 'one job a page');
    await onceEachUnderOneDocument(world, t, projectId, done.sourceDoc);
});

test('a key the environment gives: with GB_APP its heir resumes the app\'s plan; with none it sends no document, refused before any request, GB_APP named', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, appId } = await personMakesAgent(world);
    const document = documentFile(world);
    const issue = async (name: string, replaces?: string) => {
        const file = join(world.home, name);
        const { keyId } = ok<{ keyId: string }>(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', ...(replaces === undefined ? [] : ['--replaces', replaces, '--overlap', '0']), '--out', file]), name);
        const v = variablesOf(file);
        return { keyId, env: { GB_API_KEY: v.GB_API_KEY!, GB_CLIENT_KEY: v.GB_CLIENT_KEY! } };
    };
    // With GB_APP: the app named, the plan the app's.
    const one = await issue('one.env');
    await stoppedAfterPageOne(world, document, { env: { ...one.env, GB_APP: appId } });
    const heir = await issue('one-heir.env', one.keyId);
    const resumed = await world.gb(['--no-retry', 'memories', 'ingest', '--document', document], { env: { ...heir.env, GB_APP: appId } });
    assert.equal(resumed.status, 0, resumed.stdout + resumed.stderr);
    assert.match(resumed.stderr, /resum/, 'GB_APP names the app: the heir follows its plan');
    assert.ok(resumed.stderr.includes(`by the plan of app:${appId}`), `the line names whose plan it follows: ${resumed.stderr}`);
    assert.equal(await jobsOf(world, projectId), 3);
    // With none: no writer named, no document sent -- refused before any request, nothing kept --, so that the same key named with GB_APP
    // in a run before or after finds the one plan there is, the app's.
    const other = join(world.workdir, 'other.json');
    writeFileSync(other, JSON.stringify({ pages: ['TEST another page one.', 'TEST another page two.', 'TEST another page three.'] }));
    const two = await issue('two.env');
    const before = { answered: world.h.answered.length, kept: documentsKept(world) };
    const refused = await world.gb(['--no-retry', 'memories', 'ingest', '--document', other], { env: two.env });
    assert.equal(refused.status, 2, refused.stdout + refused.stderr);
    assert.equal((JSON.parse(refused.stdout) as { code: string }).code, 'usage');
    assert.match(refused.stderr, /GB_APP/, 'what names the app');
    assert.equal(world.h.answered.length, before.answered, 'refused before any request');
    assert.deepEqual(documentsKept(world), before.kept, 'no plan made');
    // The control: the same key with GB_APP sends it, its plan the app's.
    const sent = await world.gb(['--no-retry', 'memories', 'ingest', '--document', other], { env: { ...two.env, GB_APP: appId } });
    assert.equal(sent.status, 0, sent.stdout + sent.stderr);
    assert.equal(await jobsOf(world, projectId), 3 + 3, 'the document sent once, under the app\'s plan');
});
